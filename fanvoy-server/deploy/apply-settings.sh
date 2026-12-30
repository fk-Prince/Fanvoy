#!/usr/bin/env bash
# Makes the settings of nginx, PHP, systemd and the admin website from .env, and restarts what uses them.
# Run it after every change in .env: sudo bash apply-settings.sh
source "$(dirname "$0")/lib.sh"
need_root
read_settings
[[ -L $ROOT/current ]] || die 'there is no release yet. Start with release.sh.'
[[ $SERVER_DIR == "$(readlink -f "$ROOT/current")/fanvoy-server" ]] || die "use the one in use: sudo bash $ROOT/current/fanvoy-server/deploy/apply-settings.sh"
[[ ${FANVOY_IN_RELEASE:-} == yes ]] || take_turn release

HSTS_SECONDS=$(need DEPLOY_HSTS_SECONDS "$NUMBER" 'a number of seconds: 300 to begin with, 31536000 when everything works')
CONNECTIONS=$(need DEPLOY_CONNECTIONS_PER_VISITOR "$NUMBER" 'a number such as 60')
PHP_PROCESSES=$(need DEPLOY_PHP_PROCESSES '[0-9]{1,3}' 'a number such as 10')
(( PHP_PROCESSES >= 4 )) || die 'DEPLOY_PHP_PROCESSES in .env must be 4 or more.'
ADMIN_ALLOW=$(allow_lines DEPLOY_ADMIN_NETWORKS nobody)
ADMIN_SITE_ALLOW=$(allow_lines DEPLOY_ADMIN_SITE_NETWORKS everybody)
SITE_KEY=$(need ADMIN_SITE_KEY '[A-Za-z0-9]{32,}' 'at least 32 letters and digits')

step 'The .env of the admin website'
ADMIN_ENV=$SHARED/admin.env
if [[ ! -e $ADMIN_ENV ]]; then
  ( umask 077; printf 'PORT=3000\nNUXT_LONGEST_BODY=20000\nNUXT_APP_SECRET=%s\n' "$(random_text)" > "$ADMIN_ENV" )
fi
# These always follow the .env of the server.
set_value "$ADMIN_ENV" NODE_ENV production
set_value "$ADMIN_ENV" HOST 127.0.0.1
set_value "$ADMIN_ENV" NUXT_LOCAL_ONLY false
set_value "$ADMIN_ENV" NUXT_SITE_ORIGIN "https://$ADMIN_DOMAIN"
set_value "$ADMIN_ENV" NUXT_TRUSTED_PROXY 127.0.0.1
set_value "$ADMIN_ENV" NUXT_API_URL "http://127.0.0.1:$INTERNAL_PORT"
set_value "$ADMIN_ENV" NUXT_ADMIN_SITE_KEY "$SITE_KEY"
chown root:root "$ADMIN_ENV"
chmod 600 "$ADMIN_ENV"
ADMIN_PORT=$(ENV_FILE=$ADMIN_ENV need PORT "$NUMBER" 'a port such as 3000')

step 'Reading .env into the server'
# Only here. PHP itself cannot open .env, so the keys of the backups stay out of its reach.
( cd "$SERVER_DIR" && php artisan config:cache )
chown root:"$APP_USER" "$SERVER_DIR"/bootstrap/cache/*.php
chmod 640 "$SERVER_DIR"/bootstrap/cache/*.php
chown -R "$APP_USER:$APP_USER" "$SHARED/storage/logs"

step 'PHP'
for kind in fpm cli; do install -m 644 "$DEPLOY_DIR/php/fanvoy.ini" "/etc/php/$PHP_VERSION/$kind/conf.d/99-fanvoy.ini"; done
render "$DEPLOY_DIR/php/pool.conf" "/etc/php/$PHP_VERSION/fpm/pool.d/fanvoy.conf"
# The pool that Ubuntu brings along is not used.
[[ ! -e /etc/php/$PHP_VERSION/fpm/pool.d/www.conf ]] || mv "/etc/php/$PHP_VERSION/fpm/pool.d/www.conf" "/etc/php/$PHP_VERSION/fpm/pool.d/www.conf.off"
"php-fpm$PHP_VERSION" -t

step 'Programs that never stop'
for file in "$DEPLOY_DIR"/systemd/*; do render "$file" "/etc/systemd/system/$(basename "$file")"; done
systemctl daemon-reload
systemctl enable "php$PHP_VERSION-fpm" "${SERVICES[@]}"
systemctl reload-or-restart "php$PHP_VERSION-fpm"
systemctl restart "${SERVICES[@]}"

step 'nginx'
for name in fanvoy-php fanvoy-tls; do render "$DEPLOY_DIR/nginx/$name.conf" "/etc/nginx/snippets/$name.conf"; done
render "$DEPLOY_DIR/nginx/fanvoy-http.conf" /etc/nginx/sites-available/fanvoy-http
render "$DEPLOY_DIR/nginx/fanvoy-https.conf" /etc/nginx/sites-available/fanvoy-https
ln -sfn /etc/nginx/sites-available/fanvoy-https /etc/nginx/sites-enabled/fanvoy-https
# With a mistake in it nginx goes on with the old settings.
nginx -t || die 'nginx refuses the new settings and still uses the old ones. The reason is above.'
systemctl reload nginx

step 'Timers'
systemctl enable --now fanvoy-health.timer
if [[ -n $(env_value BACKUP_TARGET) ]]; then
  systemctl enable --now fanvoy-backup.timer fanvoy-restore-drill.timer
else
  systemctl disable --now fanvoy-backup.timer fanvoy-restore-drill.timer 2>/dev/null || true
  say 'WARNING: BACKUP_TARGET is empty in .env, so nothing is backed up.'
fi
say 'The settings of .env are in use.'
