#!/usr/bin/env bash
# Runs a command of the server as the right user. Example: sudo bash artisan.sh fanvoy:invite-admin you@your-domain.com
source "$(dirname "$0")/lib.sh"
need_root
(( $# )) || die 'write the command after it, such as: sudo bash artisan.sh fanvoy:storage-check'
case $1 in
  config:clear|optimize:clear|config:cache|optimize) die 'use apply-settings.sh instead. Only root can read .env here.' ;;
  migrate:fresh|migrate:refresh|migrate:reset|db:wipe|db:seed) die "$1 is not for a real server: it removes or invents data." ;;
esac
cd "$SERVER_DIR"
if [[ $1 == fanvoy:production-check ]]; then
  # As root: it looks whether bootstrap/cache can be written, and here only root can. That is on purpose.
  code=0
  php artisan "$@" || code=$?
  read_settings
  chown -R "$APP_USER:$APP_USER" "$SHARED/storage/logs"
  exit "$code"
fi
as_app php artisan "$@"
