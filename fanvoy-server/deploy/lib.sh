# Shared by the scripts in this folder. Bash on Ubuntu 24.04. Load it, do not run it.
# Every setting comes from one file: the .env of this server. It is read as data and never run as a script.

set -Eeuo pipefail
# A failure inside $( ) counts too. Without this, a list that cannot be read would count as an empty one.
shopt -s inherit_errexit
export LC_ALL=C.UTF-8

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
SERVER_DIR="$(dirname "$DEPLOY_DIR")"
# Another file only in deploy/test/run.sh.
ENV_FILE="${FANVOY_TEST_ENV:-$SERVER_DIR/.env}"

APP_USER=fanvoy          # runs the server and the admin website
BUILD_USER=fanvoy-build  # installs packages, and can read no secret and no photo
PHP_VERSION=8.3
POSTGRES_VERSION=17
INTERNAL_PORT=8001       # only for the admin website, only on this computer
SERVICES=(fanvoy-live fanvoy-worker fanvoy-scheduler fanvoy-admin)

say() { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
die() { printf 'Stopped: %s\n' "$*" >&2; exit 1; }

is_test() { [[ -n "${FANVOY_TEST_ENV:-}" ]]; }
need_root() { is_test || [[ $EUID -eq 0 ]] || die "run this with sudo."; }

as_user() { local user=$1; shift; if is_test; then "$@"; else runuser -u "$user" -- "$@"; fi; }
as_app() { as_user "$APP_USER" "$@"; }
as_postgres() { as_user postgres "$@"; }

# One at a time, for scripts that must not run twice at once.
take_turn() {
  is_test && return 0
  mkdir -p /run/lock
  exec {TURN}>"/run/lock/fanvoy-$1.lock"
  flock -n "$TURN" || die "another \"$1\" is still running."
}

# ---------- .env ----------

# env_value NAME [value when missing or empty]. Fails on what this simple reader and Laravel could read differently.
env_value() {
  local name=$1 count line value
  [[ $name =~ ^[A-Z][A-Z0-9_]*$ ]] || die "\"$name\" is not a name for .env."
  [[ -r $ENV_FILE ]] || die "cannot read $ENV_FILE."
  count=$(grep -cE "^[[:space:]]*(export[[:space:]]+)?$name[[:space:]]*=" "$ENV_FILE" || true)
  (( count <= 1 )) || die "$name is in .env $count times. Keep one line."
  line=$(grep -E "^[[:space:]]*(export[[:space:]]+)?$name[[:space:]]*=" "$ENV_FILE" || true)
  value=${line#*=}
  value=${value%$'\r'}
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  if [[ $value =~ ^\'([^\']*)\'([[:space:]]+#.*)?$ ]]; then
    value=${BASH_REMATCH[1]}
  else
    if [[ $value =~ ^\"([^\"\\]*)\"([[:space:]]+#.*)?$ ]]; then
      value=${BASH_REMATCH[1]}
    elif [[ $value == [\"\']* ]]; then
      die "$name in .env has quotes that are not closed, or a backslash inside them."
    else
      [[ $value == \#* ]] && value=''
      value=${value%%[[:space:]]#*}
      value="${value%"${value##*[![:space:]]}"}"
      [[ ! $value =~ [[:space:]] ]] || die "$name in .env has a space in it. Put the value in quotes."
    fi
    [[ $value != *'${'* ]] || die "$name in .env uses \${...}. Write the value itself."
  fi
  printf '%s' "${value:-${2:-}}"
}

# need NAME PATTERN "what it should be". Values end up in settings of nginx and systemd, so only known shapes pass.
need() {
  local value
  value=$(env_value "$1") || exit 1
  [[ -n $value ]] || die "$1 is empty in .env. It must be $3."
  [[ $value =~ ^($2)$ ]] || die "$1 in .env must be $3."
  printf '%s' "$value"
}

# set_value FILE NAME VALUE: changes that line, or adds it.
set_value() {
  local file=$1 changed
  changed=$(mktemp "$file.XXXXXX")
  chmod 600 "$changed"
  NAME=$2 VALUE=$3 awk '
    BEGIN { name = ENVIRON["NAME"]; value = ENVIRON["VALUE"] }
    index($0, name "=") == 1 { if (!done) print name "=" value; done = 1; next }
    { print }
    END { if (!done) print name "=" value }' "$file" > "$changed"
  mv -f "$changed" "$file"
}

random_text() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }

NUMBER='[0-9]{1,9}'
DOMAIN='https://([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}'

# Everything the server parts need. Call it once at the start.
read_settings() {
  local parts value
  parts=$(need DEPLOY_FOLDER '(/[A-Za-z0-9._-]+)+' 'a folder such as /srv/fanvoy'); ROOT=$parts
  [[ $ROOT != *..* ]] || die 'DEPLOY_FOLDER must not contain "..".'
  value=$(need APP_URL "$DOMAIN" 'the address of the server, such as https://api.your-domain.com, in small letters and without a slash at the end')
  API_DOMAIN=${value#https://}
  value=$(need ADMIN_SITE_URL "$DOMAIN" 'the address of the admin website, such as https://admin.your-domain.com, in small letters and without a slash at the end')
  ADMIN_DOMAIN=${value#https://}
  [[ $API_DOMAIN != "$ADMIN_DOMAIN" ]] || die 'APP_URL and ADMIN_SITE_URL must be two different addresses.'
  LIVE_PORT=$(need REVERB_SERVER_PORT "$NUMBER" 'a port such as 8090')
  DB_NAME=$(need DB_DATABASE '[a-z][a-z0-9_]*' 'a name such as fanvoy')
  DB_USER=$(need DB_USERNAME '[a-z][a-z0-9_]*' 'a name such as fanvoy')
  DB_PORT=$(need DB_PORT "$NUMBER" 'a port such as 5432')
  SHARED=$ROOT/shared
  FILES=$SHARED/storage/app/private
  STATE=$ROOT/state
  WORK=$ROOT/backup-work
}

# "allow ...;" lines for nginx from a list with commas. $2 is what an empty list means: "nobody" or "everybody".
allow_lines() {
  local list part lines=''
  list=$(env_value "$1") || exit 1
  if [[ -z ${list//[[:space:],]/} ]]; then
    if [[ $2 == everybody ]]; then printf '# open to everybody'; else printf 'deny all;'; fi
    return
  fi
  for part in ${list//,/ }; do
    [[ $part =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}(/[0-9]{1,2})?$ || ( $part == *:* && $part =~ ^[0-9A-Fa-f:]+(/[0-9]{1,3})?$ ) ]] \
      || die "$1 in .env must hold addresses such as 203.0.113.7 or 2001:db8::/64, with commas."
    lines+="allow $part; "
  done
  printf '%sdeny all;' "$lines"
}

# render TEMPLATE TARGET: fills in @NAME@ from the variables of this script. An unknown name stops everything.
render() {
  local text name
  text=$(<"$1")
  for name in $(grep -oE '@[A-Z][A-Z_]+@' "$1" | sort -u); do
    name=${name//@/}
    [[ -v $name ]] || die "$1 asks for $name, which nothing sets."
    text=${text//"@$name@"/"${!name}"}
  done
  printf '%s\n' "$text" > "$2.new"
  mv -f "$2.new" "$2"
}

# ---------- Database ----------

sql() { PGPORT=$DB_PORT as_postgres psql -X -q -At -v ON_ERROR_STOP=1 "$@"; }

# dump_database FILE: a copy that was read back once, or a failure.
dump_database() {
  ( umask 077; PGPORT=$DB_PORT as_postgres pg_dump --format=custom --no-owner --no-privileges "$DB_NAME" > "$1" )
  local inside
  inside=$(pg_restore --list "$1")
  [[ $inside == *'TABLE DATA public users '* ]] || die "the copy of the database is not complete: $1"
}

# load_database FILE NAME: only into a database without any table.
load_database() {
  local tables
  tables=$(sql -d "$2" -c "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r','p','v','m','S') and n.nspname not in ('pg_catalog','information_schema','pg_toast')")
  [[ $tables == 0 ]] || die "the database $2 is not empty. Nothing was changed."
  PGPORT=$DB_PORT as_postgres pg_restore --no-owner --no-privileges --role="$DB_USER" --exit-on-error --single-transaction -d "$2" < "$1"
}

# ---------- Backup ----------

open_backup() {
  export RESTIC_REPOSITORY RESTIC_PASSWORD AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY RESTIC_CACHE_DIR=/var/cache/fanvoy-restic
  RESTIC_REPOSITORY=$(env_value BACKUP_TARGET)
  RESTIC_PASSWORD=$(env_value BACKUP_KEY)
  AWS_ACCESS_KEY_ID=$(env_value BACKUP_TARGET_ID)
  AWS_SECRET_ACCESS_KEY=$(env_value BACKUP_TARGET_SECRET)
  [[ -n $RESTIC_REPOSITORY ]] || die 'BACKUP_TARGET is empty in .env, so there is no backup.'
  [[ $RESTIC_REPOSITORY =~ ^(s3|sftp|rest|b2|azure|gs|swift|rclone): ]] || is_test || die 'BACKUP_TARGET in .env must be another place than this server, such as s3:https://...'
  (( ${#RESTIC_PASSWORD} >= 32 )) || die 'BACKUP_KEY in .env must have at least 32 characters.'
}

# ---------- Alerts ----------

# Goes to a service outside, so never put a name, an address of a person or a message in it.
alert() {
  local url
  say "ALERT: $1"
  url=$(env_value ALERT_URL)
  [[ -n $url ]] || return 0
  curl -fsS -m 15 --retry 2 -H 'Title: Fanvoy' --data-raw "$1" "$url" > /dev/null || say 'The alert could not be sent.'
}
