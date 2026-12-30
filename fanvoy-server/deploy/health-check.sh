#!/usr/bin/env bash
# Looks whether everything runs. A timer runs it every minute. It sends one alert when something new is wrong, again every
# 6 hours while it stays wrong, and one when all is well again.
# By hand: sudo bash health-check.sh --show   (only shows, sends nothing)
source "$(dirname "$0")/lib.sh"
need_root
read_settings
SHOW=${1:-}
[[ $SHOW == --show ]] || take_turn health
REMIND_SECONDS=21600
problems=()

running() { systemctl is-active --quiet "$1" || problems+=("$2: the program $1 does not run"); }
running nginx 'web'
running "php$PHP_VERSION-fpm" 'web'
running postgresql 'database'
running fanvoy-live 'live updates'
running fanvoy-worker 'worker'
running fanvoy-scheduler 'scheduler'
running fanvoy-admin 'admin website'

# The same way as a phone: name, certificate, nginx and PHP.
status() { curl -s -o /dev/null -m 15 -w '%{http_code}' "$@" || true; }
[[ $(status "https://$API_DOMAIN/up") == 200 ]] || problems+=('web: the app cannot reach the server')
key=$(env_value REVERB_APP_KEY)
# 101 means that the live connection was opened. curl then waits until its time is up.
answer=$(status -m 4 --http1.1 -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
  -H 'Sec-WebSocket-Key: ZmFudm95LWhlYWx0aC0wMQ==' "https://$API_DOMAIN/app/$key?protocol=7&client=health&version=1.0")
[[ $answer == 101 ]] || problems+=('live updates: phones cannot connect')
ADMIN_PORT=$(ENV_FILE=$SHARED/admin.env env_value PORT 3000)
[[ $(status "http://127.0.0.1:$ADMIN_PORT/healthz") == 200 ]] || problems+=('admin website: does not answer')

if inside=$(cd "$SERVER_DIR" && as_app timeout 40 php deploy/health.php 2>/dev/null) && [[ $inside == *ASKED* ]]; then
  while IFS= read -r line; do [[ -z $line ]] || problems+=("$line"); done <<< "${inside#*ASKED}"
else
  problems+=('server: it could not be asked how it is')
fi

used=$(df --output=pcent "$ROOT" | tail -1 | tr -dc 0-9)
(( used < 85 )) || problems+=('disk: more than 85% is used')
certificate=/etc/letsencrypt/live/fanvoy/fullchain.pem
openssl x509 -checkend $((14 * 86400)) -noout -in "$certificate" > /dev/null 2>&1 || problems+=('certificate: ends within 14 days or is missing')
if [[ -z $(env_value BACKUP_TARGET) ]]; then
  problems+=('backup: BACKUP_TARGET is empty in .env, so there is none')
elif [[ -z $(find "$STATE/last-backup" -mmin -2160 2>/dev/null) ]]; then
  problems+=('backup: none worked in the last 36 hours')
fi
today="$SHARED/storage/logs/laravel-$(date -u +%F).log"
if [[ -r $today ]]; then
  for words in 'The Supabase bucket is PUBLIC' 'could not be moved to Supabase' 'is almost full' 'belongs to another Fanvoy database' 'limit of sign-in emails'; do
    if grep -qF "$words" "$today"; then problems+=("log of today: \"$words\""); fi
  done
fi

if [[ $SHOW == --show ]]; then
  if (( ${#problems[@]} )); then printf '%s\n' "${problems[@]}"; exit 1; fi
  say 'All is well.'
  exit 0
fi

mkdir -p "$STATE"
before=$(cat "$STATE/problems" 2>/dev/null || true)
now=''
if (( ${#problems[@]} )); then now=$(printf '%s\n' "${problems[@]}" | sort -u); fi
# Something can be away for a few seconds during a release, so a problem counts from the second look on.
seen=$(cat "$STATE/seen" 2>/dev/null || true)
printf '%s' "$now" > "$STATE/seen"
lasting=$(comm -12 <(printf '%s\n' "$now" | sed '/^$/d') <(printf '%s\n' "$seen" | sed '/^$/d'))
last=$(stat -c %Y "$STATE/problems" 2>/dev/null || echo 0)
if [[ -n $lasting ]]; then
  fresh=$(comm -23 <(printf '%s\n' "$lasting") <(printf '%s\n' "$before"))
  if [[ -n $fresh ]] || (( $(date +%s) - last > REMIND_SECONDS )); then
    alert "Fanvoy needs attention:
$lasting"
    printf '%s' "$lasting" > "$STATE/problems"
  fi
elif [[ -n $before && -z $now ]]; then
  alert 'Fanvoy: all is well again.'
  : > "$STATE/problems"
fi

# A server that is off cannot send an alert. This tells a service outside that it is alive: that one warns when it hears nothing.
alive=$(env_value ALERT_ALIVE_URL)
[[ -z $alive ]] || curl -fsS -m 10 -o /dev/null "$alive" || say 'ALERT_ALIVE_URL did not answer.'
