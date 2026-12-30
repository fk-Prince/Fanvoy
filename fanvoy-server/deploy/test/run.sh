#!/usr/bin/env bash
# Checks these scripts on any computer with Bash and PostgreSQL, also in Git Bash on Windows. No server is needed.
#   PGHOST=127.0.0.1 PGPORT=5544 PGUSER=fanvoy PGPASSWORD=... bash deploy/test/run.sh fanvoy_test_s4
# The database must start with "fanvoy_test_" and have Fanvoy's tables. It is emptied and brought back from its backup.
# What it cannot check: nginx, systemd, the certificate, the firewall, and the real restic. For those you need the server.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
database=${1:-}
[[ $database =~ ^fanvoy_test_[a-z0-9_]+$ ]] || { echo 'Name a database that starts with fanvoy_test_.' >&2; exit 1; }
box=$(mktemp -d)
box=$(cd "$box" && pwd -P)
trap 'rm -rf -- "$box"' EXIT
passed=0
ok() { passed=$((passed + 1)); echo "passed: $1"; }
fail() { echo "FAILED: $1" >&2; exit 1; }
same() { [[ $2 == "$3" ]] || fail "$1 (expected \"$2\", got \"$3\")"; ok "$1"; }

root=$box/fanvoy
export FANVOY_TEST_ENV=$box/env
cat > "$FANVOY_TEST_ENV" <<END
APP_URL=https://api.fanvoy.test
ADMIN_SITE_URL="https://admin.fanvoy.test"   # with quotes and a remark
REVERB_SERVER_PORT=8090
DB_DATABASE=$database
DB_USERNAME=$PGUSER
DB_PORT=$PGPORT
DEPLOY_FOLDER=$root
DEPLOY_ADMIN_NETWORKS="203.0.113.7, 2001:db8::/64"
BAD_NETWORKS=203.0.113.7, 10.0.0.1
DEPLOY_ADMIN_SITE_NETWORKS=
BACKUP_TARGET=$box/elsewhere
BACKUP_KEY=0123456789012345678901234567890123456789
BACKUP_KEEP_DAYS=30
ALERT_URL=
QUOTED='a # b \$HOME'
REMARK=short # a remark
EMPTY=   # nothing
TWICE=1
TWICE=2
RUNS=\$(touch $box/ran)
REFERS=\${APP_URL}/x
WINDOWS=yes$(printf '\r')
END

echo '-- .env is read as data'
source "$here/../lib.sh"
set +E
same 'quotes and a remark' 'https://admin.fanvoy.test' "$(env_value ADMIN_SITE_URL)"
same 'single quotes keep everything' 'a # b $HOME' "$(env_value QUOTED)"
same 'a remark without quotes' short "$(env_value REMARK)"
same 'empty with a default' other "$(env_value EMPTY other)"
same 'missing with a default' other "$(env_value NOT_THERE other)"
same 'Windows line ends' yes "$(env_value WINDOWS)"
(env_value TWICE) > /dev/null 2>&1 && fail 'a name that is there twice was read' || ok 'a name that is there twice is refused'
(env_value REFERS) > /dev/null 2>&1 && fail 'a value with ${...} was read' || ok 'a value that refers to another one is refused'
(env_value RUNS) > /dev/null 2>&1 || true
[[ ! -e $box/ran ]] || fail 'a command in .env was run'
ok 'a command in .env is never run'
set_value "$FANVOY_TEST_ENV" REMARK 'x&y\n/z'
same 'a changed value is kept as it is' 'x&y\n/z' "$(env_value REMARK)"
set_value "$FANVOY_TEST_ENV" ADDED new
same 'a new line is added' new "$(env_value ADDED)"
read_settings

echo '-- templates'
ADMIN_ALLOW=$(allow_lines DEPLOY_ADMIN_NETWORKS nobody)
same 'only the named networks' 'allow 203.0.113.7; allow 2001:db8::/64; deny all;' "$ADMIN_ALLOW"
ADMIN_SITE_ALLOW=$(allow_lines DEPLOY_ADMIN_SITE_NETWORKS everybody)
same 'an empty list closes /admin' 'deny all;' "$(allow_lines DEPLOY_ADMIN_SITE_NETWORKS nobody)"
(allow_lines BAD_NETWORKS everybody) > /dev/null 2>&1 && fail 'a list that cannot be read opened the website' || ok 'a list that cannot be read opens nothing'
HSTS_SECONDS=300 CONNECTIONS=60 PHP_PROCESSES=10 ADMIN_PORT=3000
for file in "$here"/../nginx/* "$here"/../systemd/* "$here"/../php/pool.conf; do
  render "$file" "$box/made"
  if grep -qE '@[A-Z_]+@' "$box/made"; then fail "$(basename "$file") still has an open place"; fi
  if [[ $(tr -cd '{' < "$box/made" | wc -c) != "$(tr -cd '}' < "$box/made" | wc -c)" ]]; then fail "$(basename "$file") has a brace too many or too few"; fi
done
ok 'every template is filled in'

echo '-- backup and restore'
export PATH="$here:$PATH"
fingerprint() {
  local table
  for table in $(sql -d "$database" -c "select quote_ident(tablename) from pg_tables where schemaname = 'public' order by 1" | tr -d '\r'); do
    printf '%s %s\n' "$table" "$(sql -d "$database" -c "select count(*) || ' ' || coalesce(md5(string_agg(t::text, '|' order by t::text)), '-') from public.$table t" | tr -d '\r')"
  done
  # PostgreSQL writes a check a little differently after a restore, with the same meaning. So of those only the name counts.
  sql -d "$database" -c "select conrelid::regclass, conname, contype, case when contype <> 'c' then pg_get_constraintdef(oid) end from pg_constraint where connamespace = 'public'::regnamespace order by 1::text, 2; select indexdef from pg_indexes where schemaname = 'public' order by 1; select sequencename, last_value from pg_sequences where schemaname = 'public' order by 1" | tr -d '\r'
}
mkdir -p "$FILES/chat" "$WORK" "$STATE"
head -c 300000 /dev/urandom > "$FILES/chat/one.jpg"
files_before=$(cd "$FILES" && find . -type f -exec sha256sum {} + | sort)
before=$(fingerprint)
[[ $before == *users* ]] || fail "$database has no tables of Fanvoy"
(bash "$here/../backup.sh") > /dev/null 2>&1 && fail 'a storage that is not there was accepted' || ok 'a storage that is not there is noticed'
bash "$here/../backup.sh" --first-time > "$box/log" 2>&1 || { cat "$box/log"; fail 'backup.sh'; }
[[ -s $STATE/last-backup && ! -e $WORK/fanvoy.dump ]] || fail 'backup.sh left its copy behind or did not note the time'
if grep -rqF "$(env_value BACKUP_KEY)" "$box/elsewhere"; then fail 'the key is in the backup'; fi
ok 'backup, without its own key in it'
bash "$here/../restore.sh" --database "$database" --files "$box/back" > "$box/log" 2>&1 && fail 'it restored over a full database' || ok 'a full database is never written over'
same 'and it is unchanged' "$before" "$(fingerprint)"
rm -rf -- "$box/back"
sql -d "$database" -c 'set client_min_messages = warning; drop schema public cascade; create schema public;'
bash "$here/../restore.sh" --database "$database" --files "$box/back" > "$box/log" 2>&1 || { cat "$box/log"; fail 'restore.sh'; }
[[ $before == "$(fingerprint)" ]] || { diff <(echo "$before") <(fingerprint) | head -20; fail 'the restored database is different'; }
ok "the restored database is the same: $(grep -cE '^[a-z_]+ [0-9]+ ' <<< "$before") tables"
same 'the restored photos are the same' "$files_before" "$(cd "$box/back" && find . -type f -exec sha256sum {} + | sort)"
bash "$here/../restore.sh" --database "$database" --files "$box/back" > /dev/null 2>&1 && fail 'it restored into a full folder' || ok 'a full folder is never written over'
echo "All $passed checks passed."
