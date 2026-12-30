#!/usr/bin/env bash
# Tries whether the newest backup can really be brought back, and throws the result away. A timer runs it once a month.
# The database is restored completely. Of the photos and videos a tenth is read back and checked.
source "$(dirname "$0")/lib.sh"
need_root
read_settings
take_turn backup
DRILL=fanvoy_restore_drill
dump=$WORK/drill.dump
clean() {
  local code=$?
  rm -f -- "$dump"
  PGPORT=$DB_PORT as_postgres dropdb --if-exists "$DRILL" || true
  (( code == 0 )) || alert 'Fanvoy: the newest backup could NOT be restored in the monthly try. Look at: journalctl -u fanvoy-restore-drill'
  exit "$code"
}
trap clean EXIT
[[ $DB_NAME != "$DRILL" ]] || die "$DRILL is the name of the real database."
open_backup
PGPORT=$DB_PORT as_postgres dropdb --if-exists "$DRILL"
PGPORT=$DB_PORT as_postgres createdb --owner="$DB_USER" --encoding=UTF8 --template=template0 "$DRILL"
( umask 077; restic dump --tag fanvoy latest "$ROOT/backup-work/fanvoy.dump" > "$dump" )
load_database "$dump" "$DRILL"
for table in migrations users groups messages; do
  say "$table: $(sql -d "$DRILL" -c "select count(*) from $table") in the backup, $(sql -d "$DB_NAME" -c "select count(*) from $table") now"
done
[[ $(sql -d "$DRILL" -c 'select count(*) from migrations') -gt 0 ]] || die 'the restored database is empty.'
restic check --read-data-subset=10%
say 'The newest backup can be restored.'
