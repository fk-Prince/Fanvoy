#!/usr/bin/env bash
# Prepares an empty Ubuntu 24.04 server. Run it in the unpacked folder: sudo bash fanvoy-server/deploy/setup.sh
# The first time it only makes .env and stops, so that you can fill in the open lines. Then run it again.
# It is safe to run more than once: it never replaces a secret, a database or a file of people.
source "$(dirname "$0")/lib.sh"
need_root
. /etc/os-release
[[ ${ID:-} == ubuntu && ${VERSION_ID:-} == 24.04 ]] || die "this was made for Ubuntu 24.04, and this is ${PRETTY_NAME:-something else}."

if [[ ! -e $ENV_FILE ]]; then
  step 'Making .env with new secrets'
  ( umask 077; tr -d '\r' < "$SERVER_DIR/.env.example" > "$ENV_FILE" )
  put() { set_value "$ENV_FILE" "$1" "$2"; }
  put APP_ENV production
  put APP_DEBUG false
  put APP_KEY "base64:$(head -c 32 /dev/urandom | base64 -w 0)"
  put APP_URL ''
  put ADMIN_SITE_URL ''
  # nginx hands requests to PHP directly (FastCGI), so PHP sees the visitor's own address. There is no proxy to trust.
  put TRUSTED_PROXIES ''
  put DB_HOST 127.0.0.1
  put DB_PORT 5432
  put DB_DATABASE fanvoy
  put DB_USERNAME fanvoy
  put DB_PASSWORD "$(random_text)"
  put SESSION_SECURE_COOKIE true
  put REVERB_APP_KEY "$(random_text)"
  put REVERB_APP_SECRET "$(random_text)"
  put REVERB_HOST 127.0.0.1
  put REVERB_PORT 8090
  put REVERB_SCHEME http
  put REVERB_SERVER_HOST 127.0.0.1
  put REVERB_SERVER_PORT 8090
  put SUSPENSION_KEY "$(random_text)"
  put ADMIN_SITE_KEY "$(random_text)"
  put MAIL_FROM_ADDRESS ''
  put BACKUP_KEY "$(random_text)"
  [[ -n $(env_value DEPLOY_FOLDER) ]] || put DEPLOY_FOLDER /srv/fanvoy
  say "Made $ENV_FILE. Open it with: sudo nano $ENV_FILE"
  say 'Fill in at least: APP_URL, ADMIN_SITE_URL, the MAIL_ lines, DEPLOY_ADMIN_NETWORKS, the BACKUP_ lines and the ALERT_ lines.'
  say 'Copy SUSPENSION_KEY, BACKUP_KEY and APP_KEY into your password manager NOW. Without BACKUP_KEY nobody can open a backup.'
  say 'Then run this script again.'
  exit 0
fi

read_settings
[[ $(env_value DB_HOST) == 127.0.0.1 ]] || die 'DB_HOST in .env must be 127.0.0.1: this kit keeps the database on this server.'
DB_PASSWORD=$(need DB_PASSWORD '[A-Za-z0-9]{16,}' 'at least 16 letters and digits')
take_turn setup

step 'Installing programs'
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -qy ca-certificates curl gnupg postgresql-common unattended-upgrades
/usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/nodesource.gpg
say 'deb [signed-by=/usr/share/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main' > /etc/apt/sources.list.d/nodesource.list
apt-get update -q
apt-get install -qy nginx certbot restic composer unzip ufw nodejs "postgresql-$POSTGRES_VERSION" \
  "php$PHP_VERSION-"{fpm,cli,pgsql,curl,gd,intl,mbstring,xml,zip,bcmath}

step 'Making the users and folders'
id "$APP_USER" > /dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/fanvoy --shell /usr/sbin/nologin "$APP_USER"
id "$BUILD_USER" > /dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/fanvoy-build --shell /usr/sbin/nologin "$BUILD_USER"
install -d -m 755 -o root -g root "$ROOT" "$ROOT/releases" "$SHARED" /var/www/letsencrypt
install -d -m 700 -o root -g root "$STATE" "$WORK"
for folder in '' /app /app/private /app/public /logs /framework /framework/cache /framework/cache/data /framework/sessions /framework/views; do
  install -d -m 750 -o "$APP_USER" -g "$APP_USER" "$SHARED/storage$folder"
done
# From now on .env lives beside the releases. Every release gets a link to it. Only root can read it.
if [[ ! -L $ENV_FILE ]]; then
  [[ ! -e $SHARED/server.env ]] || die "there are two .env files: $ENV_FILE and $SHARED/server.env. Keep the second and remove the first."
  mv "$ENV_FILE" "$SHARED/server.env"
  ln -s "$SHARED/server.env" "$SERVER_DIR/.env"
fi
chown root:root "$SHARED/server.env"
chmod 600 "$SHARED/server.env"

step 'Making the database'
cluster_port=$(pg_lsclusters -h | awk -v v="$POSTGRES_VERSION" '$1 == v && $2 == "main" { print $3 }')
[[ $cluster_port == "$DB_PORT" ]] || die "PostgreSQL $POSTGRES_VERSION listens on port ${cluster_port:-(none)}, but DB_PORT in .env is $DB_PORT. Make them the same."
systemctl enable --now postgresql
export DB_USER DB_NAME DB_PASSWORD
PGPORT=$DB_PORT as_postgres psql -X -q -v ON_ERROR_STOP=1 -d postgres <<'SQL'
\getenv person DB_USER
\getenv name DB_NAME
\getenv password DB_PASSWORD
SELECT format('CREATE ROLE %I LOGIN', :'person') WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'person') \gexec
SET password_encryption = 'scram-sha-256';
ALTER ROLE :"person" PASSWORD :'password';
SELECT format('CREATE DATABASE %I OWNER %I ENCODING ''UTF8'' TEMPLATE template0', :'name', :'person') WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = :'name') \gexec
SQL

step 'Closing the firewall except for SSH and the web'
ports=$(sshd -T | awk '$1 == "port" { print $2 }')
[[ -n $ports ]] || die 'no SSH port was found. The firewall stays off, so that you are not locked out.'
for port in $ports 80 443; do ufw allow "$port/tcp"; done
ufw --force enable

step 'Starting nginx for the certificate'
rm -f /etc/nginx/sites-enabled/default
render "$DEPLOY_DIR/nginx/fanvoy-http.conf" /etc/nginx/sites-available/fanvoy-http
ln -sfn /etc/nginx/sites-available/fanvoy-http /etc/nginx/sites-enabled/fanvoy-http
nginx -t
systemctl enable nginx
systemctl reload-or-restart nginx

if [[ ! -e /etc/letsencrypt/live/fanvoy/fullchain.pem ]]; then
  step 'Getting the certificate'
  say 'Certbot asks for an email address and whether you accept the terms of Let'"'"'s Encrypt. That is for the owner to answer.'
  certbot certonly --webroot -w /var/www/letsencrypt --cert-name fanvoy -d "$API_DOMAIN" -d "$ADMIN_DOMAIN" \
    || die 'there is no certificate. Do both addresses point to this server already? Then run this script again.'
fi
install -d /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nsystemctl reload nginx\n' > /etc/letsencrypt/renewal-hooks/deploy/fanvoy-nginx.sh
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/fanvoy-nginx.sh

step 'The server is prepared'
say "Next: sudo bash $DEPLOY_DIR/release.sh <the packed file>"
