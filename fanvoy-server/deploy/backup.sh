#!/usr/bin/env bash
# Copies the database and the photos and videos, encrypted, to the place in BACKUP_TARGET. A timer runs it every night.
# The first time, by hand: sudo bash backup.sh --first-time   (makes the empty storage there)
# .env is NOT in the backup, because it holds the key that opens it. Keep its secrets in a password manager.
source "$(dirname "$0")/lib.sh"
need_root
read_settings
take_turn backup
failed() {
  local code=$?
  rm -f -- "$WORK/fanvoy.dump"
  (( code == 0 )) || alert 'Fanvoy: the backup did NOT work. Look at: journalctl -u fanvoy-backup'
  exit "$code"
}
trap failed EXIT
open_backup
KEEP_DAYS=$(need BACKUP_KEEP_DAYS '[1-9][0-9]{0,3}' 'a number of days such as 30')

if [[ ${1:-} == --first-time ]]; then
  restic init
  say 'The storage is ready. Is BACKUP_KEY in your password manager? Without it nobody can ever open the backups.'
fi
# Not made by itself: an empty storage where a full one should be must be noticed.
restic cat config > /dev/null || die 'the storage in BACKUP_TARGET does not open. The first time: backup.sh --first-time'

# The database first. Every photo it names is still there a moment later, because files go last.
dump_database "$WORK/fanvoy.dump"
code=0
restic backup --tag fanvoy --host fanvoy --exclude mover.lock "$WORK/fanvoy.dump" "$FILES" || code=$?
if (( code == 3 )); then
  alert 'Fanvoy: the backup worked, but some photos or videos could not be read. Look at: journalctl -u fanvoy-backup'
elif (( code )); then
  exit "$code"
fi
rm -f -- "$WORK/fanvoy.dump"
# Whoever deleted an account is gone from the backups too after this many days.
restic forget --tag fanvoy --host fanvoy --group-by host,tags --keep-within "${KEEP_DAYS}d" --prune
mkdir -p "$STATE"
date -u +%FT%TZ > "$STATE/last-backup"

if [[ -n $(env_value SUPABASE_S3_KEY) ]]; then
  say 'NOTE: Supabase is on. Photos that moved there are NOT in this backup. Copy that bucket to another place too, see README.md.'
fi
say 'The backup worked.'
