#!/usr/bin/env bash
# Installs a new version: sudo bash release.sh fanvoy-<date>.tar.gz [--maintenance] [--despite-problems]
#   --maintenance        closes the server while the database changes. Use it when the old version cannot work with the new tables.
#   --despite-problems   keeps the new version although fanvoy:production-check found problems
# If the new version does not work, the old one comes back by itself. The database is not turned back.
source "$(dirname "$0")/lib.sh"
need_root
PACKED=''; MAINTENANCE=no; DESPITE=no
for word in "$@"; do
  case $word in
    --maintenance) MAINTENANCE=yes ;;
    --despite-problems) DESPITE=yes ;;
    -*) die "unknown option $word" ;;
    *) PACKED=$word ;;
  esac
done
[[ -f $PACKED ]] || die 'name the packed file, such as: sudo bash release.sh fanvoy-2026-12-30.tar.gz'
PACKED=$(readlink -f "$PACKED")
read_settings
[[ -f $SHARED/server.env ]] || die 'this server is not prepared yet. Run setup.sh first.'
take_turn release

step 'Looking at the packed file'
list=$(tar -tzf "$PACKED")
grep -qE '^(\./)?fanvoy-server/artisan$' <<< "$list" || die 'there is no fanvoy-server in it. Make it with pack.cmd.'
grep -qE '^(\./)?fanvoy-admin/package-lock\.json$' <<< "$list" || die 'there is no fanvoy-admin in it. Make it with pack.cmd.'
if grep -E '(^|/)\.env(\.[^/]*)?$' <<< "$list" | grep -vqE '/\.env\.example$'; then die 'there is a .env in it. Secrets do not travel with the code.'; fi
if grep -qE '(^/|(^|/)\.\.(/|$))' <<< "$list"; then die 'it holds paths that lead outside its folder.'; fi

NAME=$(date -u +%Y%m%d-%H%M%S)
NEW=$ROOT/releases/$NAME
OLD=$(readlink -f "$ROOT/current" 2>/dev/null || true)
step "Unpacking and building $NAME"
install -d -m 755 -o "$BUILD_USER" -g "$BUILD_USER" "$NEW"
switched=no
undo() {
  local code=$?
  trap - ERR EXIT
  (( code )) || return 0
  if [[ $switched == yes && -n $OLD && -d $OLD ]]; then
    say 'The new version does not work. Going back to the one before.'
    point_to "$OLD"
    FANVOY_IN_RELEASE=yes bash "$OLD/fanvoy-server/deploy/apply-settings.sh" || say 'Going back did not work completely. Look at the lines above.'
    ( cd "$OLD/fanvoy-server" && as_app php artisan up ) || true
  elif [[ $switched == no ]]; then
    [[ -z $OLD ]] || ( cd "$OLD/fanvoy-server" && as_app php artisan up ) > /dev/null 2>&1 || true
    rm -rf -- "$NEW"
    say 'Nothing was changed for the people who use Fanvoy.'
  fi
  exit "$code"
}
point_to() { ln -sfn "$1" "$ROOT/current.new"; mv -Tf "$ROOT/current.new" "$ROOT/current"; }
trap undo EXIT

as_build() { ( cd "$1" && shift && as_user "$BUILD_USER" env HOME=/var/lib/fanvoy-build "$@" ); }
as_build "$NEW" tar -xzf - --no-same-owner < "$PACKED"
rm -rf -- "$NEW/fanvoy-server/storage"
as_build "$NEW/fanvoy-server" composer install --no-dev --optimize-autoloader --no-interaction --no-progress
as_build "$NEW/fanvoy-admin" npm ci --no-audit --no-fund
as_build "$NEW/fanvoy-admin" npm run build
[[ -f $NEW/fanvoy-admin/.output/server/index.mjs ]] || die 'the admin website was not built.'
rm -rf -- "$NEW/fanvoy-admin/node_modules" "$NEW/fanvoy-admin/.nuxt"

step 'Rights: the running programs can read the code but not change it'
ln -s "$SHARED/storage" "$NEW/fanvoy-server/storage"
ln -s "$SHARED/server.env" "$NEW/fanvoy-server/.env"
chown -R -h "root:$APP_USER" "$NEW"
chmod -R u=rwX,g=rX,o= "$NEW"
# nginx reads only public/.
chmod o=x "$NEW" "$NEW/fanvoy-server"
chmod -R o=rX "$NEW/fanvoy-server/public"

step 'Preparing Laravel'
cd "$NEW/fanvoy-server"
rm -f bootstrap/cache/{config,routes-v7,events}.php
php artisan config:cache
php artisan event:cache
php artisan route:cache
php artisan view:cache
chown "root:$APP_USER" bootstrap/cache/*.php
chmod 640 bootstrap/cache/*.php
chown -R "$APP_USER:$APP_USER" "$SHARED/storage/logs" "$SHARED/storage/framework/views"
as_app php artisan about --only=environment

step 'The database'
if [[ -n $OLD ]]; then
  # For a mistake in a migration. It holds everything about everybody, so it does not stay long.
  dump_database "$WORK/before-$NAME.dump"
  find "$WORK" -maxdepth 1 -name 'before-*.dump' -mtime +7 -delete
  [[ $MAINTENANCE == no ]] || as_app php artisan down --retry=60
fi
as_app php artisan migrate --force --no-interaction

step 'Switching over'
point_to "$NEW"
switched=yes
FANVOY_IN_RELEASE=yes bash "$NEW/fanvoy-server/deploy/apply-settings.sh"
as_app php artisan up

step 'Looking whether it works'
# The scheduler reports once a minute, and the check below wants to have heard from it.
works=no
for _ in {1..20}; do
  sleep 5
  if [[ $(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$API_DOMAIN/up") == 200 ]] \
    && inside=$(as_app timeout 40 php deploy/health.php 2>/dev/null) && [[ $inside == *ASKED* ]] \
    && ! grep -qE '^(database|live updates|scheduler):' <<< "$inside"; then works=yes; break; fi
done
bash "$NEW/fanvoy-server/deploy/health-check.sh" --show || true
[[ $works == yes ]] || die 'the server, the database, live updates or the scheduler does not answer. Look at: journalctl -u "fanvoy-*" -n 100'

step 'Is it ready for real people?'
# As root, because the running programs may not write into bootstrap/cache, and that is right.
ready=yes
php artisan fanvoy:production-check || ready=no
chown -R "$APP_USER:$APP_USER" "$SHARED/storage/logs"
say '(The advice about proxies does not count here: nginx hands requests to PHP directly, so PHP sees each visitor itself.)'
if [[ $ready == no && $DESPITE == no ]]; then
  if [[ -n $OLD ]]; then
    die 'fanvoy:production-check found problems, see the lines above. Solve them in .env, then run release.sh again, or add --despite-problems.'
  fi
  trap - EXIT
  die 'Fanvoy runs, but it is NOT ready for real people: see the problems above. Solve them in .env, then run: sudo bash '"$ROOT"'/current/fanvoy-server/deploy/apply-settings.sh and sudo bash '"$ROOT"'/current/fanvoy-server/deploy/artisan.sh fanvoy:production-check'
fi
trap - EXIT

# Old versions: the newest five stay, and always the one in use and the one before.
find "$ROOT/releases" -mindepth 1 -maxdepth 1 -type d | sort -r | tail -n +6 | while IFS= read -r folder; do
  [[ $folder == "$NEW" || $folder == "$OLD" ]] || rm -rf -- "$folder"
done
printf '%s\n' "$OLD" > "$STATE/release-before"
say "Version $NAME is in use."
