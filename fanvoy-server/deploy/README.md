# Putting Fanvoy on the internet

This folder prepares **one rented server with Ubuntu 24.04 LTS** for the Fanvoy server, the live updates, the database and the admin website. No host has been chosen yet, so this is an assumption. With another system or a ready-made platform, these files are only an example.

> **Not tried on a real server yet.** It was made on Windows. Checked there: the scripts for backup, restore and packing, reading `.env`, the health questions, the load test, and Laravel with all its caches on. **Not checked, because that needs the server:** nginx, systemd, PHP-FPM, the firewall, the certificate, `setup.sh`, `release.sh`, `rollback.sh` and the real backup program (restic). Plan a day for a developer to try everything on an empty server before real people use it.

**Owner** = you can do it. **Developer** = needs someone who knows Linux servers.

## All settings are in one file

Everything is in the `.env` of the server: addresses, secrets, backups, alerts. `.env.example` explains each name; the ones for this folder begin with `DEPLOY_`, `BACKUP_` and `ALERT_`. The settings of nginx, systemd and the admin website are made from it. Never change those by hand.

On the server that file is `/srv/fanvoy/shared/server.env`. Only root can open it, so a break-in through the app does not reach the keys of your backups. After every change in it:

```sh
sudo bash /srv/fanvoy/current/fanvoy-server/deploy/apply-settings.sh
```

Without that command a change does nothing.

## Before you start

1. **Owner:** Rent a server with Ubuntu 24.04. To begin with: 2 processors, 4 GB of memory, 80 GB of disk. Videos need the most room, see `docs/GOING-LIVE.md`, section 2.
2. **Owner:** Get a domain, when the name is certain. Make two addresses that point to the server: one for the app (such as `api.`) and one for the admin website (such as `admin.`). Live updates use the first one too.
3. **Owner:** Choose a mail service, and a place for backups at **another** company than the server. It must offer S3 storage. If it can keep files from being deleted for some time ("object lock"), ask the developer to use that.
4. **Owner:** Choose who gets the alerts and how. `ALERT_URL` can be any service that takes a text by web request. `ALERT_ALIVE_URL` is for a second kind of service, which warns when it hears nothing: a server that is off cannot send an alert itself.

## The first time

1. **Owner:** On your computer, double-click `deploy\pack.cmd`. It makes `fanvoy-<date>.tar.gz` beside the project folders, without secrets and photos.
2. **Developer:** Copy that file to the server and unpack it there: `mkdir first && tar -xzf fanvoy-*.tar.gz -C first && cd first`
3. **Developer:** `sudo bash fanvoy-server/deploy/setup.sh` makes `.env` with new secrets and stops.
4. **Owner:** Put `SUSPENSION_KEY`, `BACKUP_KEY` and `APP_KEY` in a password manager, now. **Without `BACKUP_KEY` nobody can ever open a backup.** `SUSPENSION_KEY` must never change.
5. **Developer:** Fill in the open lines of `.env`. `DEPLOY_ADMIN_NETWORKS` says from which addresses the old pages at `/admin` open; empty means nobody. Values with a space need quotes.
6. **Developer:** Run `setup.sh` again. It installs the programs, makes the database, closes the firewall and asks for the certificate. **Owner:** the terms of Let's Encrypt are for you to accept.
7. **Developer:** `sudo bash fanvoy-server/deploy/release.sh ../fanvoy-<date>.tar.gz`. It builds and starts everything, waits until the scheduler and live updates run, and then asks `fanvoy:production-check`. The first time it probably ends with "NOT ready for real people" and says why. Solve that in `.env`, then use `apply-settings.sh` and ask again:

   ```sh
   cd /srv/fanvoy/current/fanvoy-server/deploy
   sudo bash apply-settings.sh
   sudo bash artisan.sh fanvoy:production-check
   ```

   Its advice about proxies does not count here, see "Good to know".
8. **Developer:** Make the backup storage and the first backup, and try it at once:

   ```sh
   sudo bash backup.sh --first-time
   sudo bash restore-drill.sh
   ```

9. **Owner:** Make your admin account: `sudo bash artisan.sh fanvoy:invite-admin you@your-domain.com`. Open the link.
10. **Developer:** Test the alerts: `sudo systemctl stop fanvoy-worker`, wait for the message (2 to 3 minutes), then `sudo systemctl start fanvoy-worker`.
11. **Developer:** Check from outside that `https://<api>/api/admin/v1/me`, `https://<api>/admin` (from another network) and `https://<api>/index.php/api/admin/v1/me` do not open, and that a video of 50 MB can be sent.
12. **Developer:** When https has worked for some days, change `DEPLOY_HSTS_SECONDS` from 300 to 31536000. After that, browsers refuse plain http for a year.

For the app, set `EXPO_PUBLIC_API_URL=https://<api>`, `EXPO_PUBLIC_LIVE_URL=wss://<api>` and `EXPO_PUBLIC_LIVE_KEY` to `REVERB_APP_KEY`.

## A new version

`pack.cmd` on your computer, copy the file, then on the server:

```sh
sudo bash /srv/fanvoy/current/fanvoy-server/deploy/release.sh fanvoy-<date>.tar.gz
```

- If the new version does not start, or `fanvoy:production-check` finds a problem, the old one comes back by itself and the message says why.
- The database is **not** turned back. So new tables must also work with the version before. If they cannot, add `--maintenance`: people then see an error for a minute.
- To go back later: `sudo bash rollback.sh`.
- Before each change a copy of the database stays in `/srv/fanvoy/backup-work` until a release after more than 7 days.

## Every day

- `sudo bash health-check.sh --show` says what is wrong. The timer looks every minute, and sends one alert, then a reminder every 6 hours.
- `journalctl -u "fanvoy-*" -n 100` shows why a program stopped.
- `sudo bash artisan.sh <command>` runs any command from `README.md` of the server.
- **Developer, once a month:** `sudo apt update && sudo apt upgrade`. Ubuntu installs its own security updates by itself, but not those of Node and PostgreSQL.

## Backups

Every night the database and the folder with photos and videos go to `BACKUP_TARGET`, encrypted before they leave the server. Copies older than `BACKUP_KEEP_DAYS` are deleted. Name that number in the privacy notice: deleted accounts stay in the backups that long.

- **`.env` is not in the backup**, because it holds the key that opens it. That is why its secrets must be in a password manager.
- **With Supabase on**, photos that moved there are **not** in this backup. A developer has to copy that bucket to another place too, every day.
- Once a month `restore-drill.sh` restores the newest backup into a database of its own, compares it and removes it.

**When the server is lost (developer):** follow "The first time" on a new one up to step 6, but with the old `APP_KEY`, `SUSPENSION_KEY`, `BACKUP_KEY` and `BACKUP_TARGET` lines in `.env`. Then, before the first release:

```sh
sudo bash fanvoy-server/deploy/restore.sh --database fanvoy --files /srv/fanvoy/shared/storage/app/private
```

It refuses a database or folder that is not empty. To look at an old state on a server that still works, name a new database and a new folder. Afterwards delete the accounts again that were deleted since that backup.

## Load test

`node tests/load/load.mjs --test-server=http://...` takes about a minute. It only reads, but it keeps the server busy: never use the address that real people use. It needs a server with some concerts. What it shows on a Windows computer at home says nothing about the real one.

## Good to know

- **`TRUSTED_PROXIES` stays empty.** nginx hands requests to PHP directly (FastCGI), so PHP sees the visitor's own address and knows that it was https. That changes when something else comes in front, such as Cloudflare: then nginx itself has to learn the visitor's address (`real_ip`), or all visitors share the limits.
- The admin website is different: nginx is a real proxy there. `apply-settings.sh` sets `NUXT_TRUSTED_PROXY=127.0.0.1` for it.
- The admin website reaches the server through port 8001, which only this computer can open. From outside `/api/admin` does not exist.
- The logs of nginx hold addresses of visitors, for 14 days. They never hold what comes after `?`, nor addresses of invitations. Name them in the privacy notice.
- `DEPLOY_CONNECTIONS_PER_VISITOR` counts for a whole home or mobile network with one address. With many people behind one address, such as at a concert, raise it.
- More than 900 phones at once need the PHP extension `uv`, see `docs/GOING-LIVE.md`.

## For developers

| File | Does |
|---|---|
| `lib.sh` | Shared functions. Reads `.env` as data, never as a script |
| `setup.sh`, `release.sh`, `apply-settings.sh`, `rollback.sh` | See above |
| `backup.sh`, `restore.sh`, `restore-drill.sh` | See above |
| `health-check.sh`, `health.php` | The health check, and the part that asks Laravel |
| `nginx/`, `php/`, `systemd/` | Templates. `@NAME@` is filled in by `apply-settings.sh` |
| `test/run.sh` | Checks these scripts with a test database, also in Git Bash on Windows. How to start it is at its top |

Folders on the server: `/srv/fanvoy/releases/<time>` holds each version, `current` points to the one in use, `shared` holds `.env` and `storage`. Programs run as `fanvoy` and cannot change the code. Packages are built as `fanvoy-build`, which cannot read secrets or photos.
