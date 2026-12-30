#!/usr/bin/env bash
# Brings a backup back, only into an EMPTY database and an EMPTY folder. It never writes over anything.
#   sudo bash restore.sh --list
#   sudo bash restore.sh --database fanvoy --files /srv/fanvoy/shared/storage/app/private [--version latest] [--from-folder /srv/fanvoy]
# --from-folder: DEPLOY_FOLDER of the server that made the backup, when it was another one.
source "$(dirname "$0")/lib.sh"
need_root
read_settings
DATABASE=''; INTO=''; VERSION=latest; FROM=$ROOT
while (( $# )); do
  case $1 in
    --list) open_backup; restic snapshots --tag fanvoy; exit 0 ;;
    --database) DATABASE=${2:-}; shift 2 ;;
    --files) INTO=${2:-}; shift 2 ;;
    --version) VERSION=${2:-}; shift 2 ;;
    --from-folder) FROM=${2:-}; shift 2 ;;
    *) die "unknown option $1" ;;
  esac
done
[[ $DATABASE =~ ^[a-z][a-z0-9_]*$ && $INTO == /* ]] || die 'name both: --database NAME --files /FOLDER'
[[ $VERSION =~ ^(latest|[0-9a-f]{8,64})$ ]] || die '--version is "latest" or an id from --list.'
take_turn backup
open_backup
[[ -z $(find "$INTO" -mindepth 1 ! -name .gitignore ! -name mover.lock -type f -print -quit 2>/dev/null) ]] || die "the folder $INTO is not empty. Nothing was changed."
exists=$(sql -d postgres -c "select count(*) from pg_database where datname = '$DATABASE'")
if [[ $exists == 0 ]]; then PGPORT=$DB_PORT as_postgres createdb --owner="$DB_USER" --encoding=UTF8 --template=template0 "$DATABASE"; fi

dump=$WORK/restore.dump
trap 'rm -f -- "$dump"' EXIT
step 'Getting the database'
( umask 077; restic dump --tag fanvoy "$VERSION" "$FROM/backup-work/fanvoy.dump" > "$dump" )
load_database "$dump" "$DATABASE"
step 'Getting the photos and videos'
mkdir -p "$INTO"
restic restore --tag fanvoy "$VERSION:$FROM/shared/storage/app/private" --target "$INTO"
is_test || chown -R "$APP_USER:$APP_USER" "$INTO"
say "Done. People in it: $(sql -d "$DATABASE" -c 'select count(*) from users'). Files: $(find "$INTO" -type f | wc -l)."
say 'Whoever deleted the account after this backup was made is back. Delete those accounts again, see README.md.'
