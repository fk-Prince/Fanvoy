#!/usr/bin/env bash
# Goes back to the version before: sudo bash rollback.sh [name of a folder in releases]
# Only the code goes back. The database keeps its new tables, so this is for a version whose tables still fit.
source "$(dirname "$0")/lib.sh"
need_root
read_settings
take_turn release
now=$(readlink -f "$ROOT/current")
if [[ -n ${1:-} ]]; then
  [[ $1 =~ ^[0-9]{8}-[0-9]{6}$ ]] || die "\"$1\" is not the name of a version. There are: $(ls "$ROOT/releases" | tr '\n' ' ')"
  to=$ROOT/releases/$1
else
  to=$(cat "$STATE/release-before" 2>/dev/null || true)
fi
[[ -n $to && -f $to/fanvoy-server/artisan ]] || die "there is no such version. There are: $(ls "$ROOT/releases" | tr '\n' ' ')"
[[ $to != "$now" ]] || die 'that version is already in use.'
ln -sfn "$to" "$ROOT/current.new"
mv -Tf "$ROOT/current.new" "$ROOT/current"
FANVOY_IN_RELEASE=yes bash "$to/fanvoy-server/deploy/apply-settings.sh"
( cd "$to/fanvoy-server" && as_app php artisan up )
printf '%s\n' "$now" > "$STATE/release-before"
say "Version $(basename "$to") is in use again."
sleep 5
bash "$to/fanvoy-server/deploy/health-check.sh" --show || true
