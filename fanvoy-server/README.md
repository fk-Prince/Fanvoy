# Fanvoy server

This is the part of Fanvoy that runs on a computer instead of the phone. It keeps accounts, concerts, plans, groups, chats and reports, and it enforces every safety rule itself. The app is in the folder `fanvoy-client`, next to this one.

It is made with Laravel 13 (PHP 8.3) and PostgreSQL.

## Start and stop

1. Double-click `scripts\start.cmd`. It also starts Fanvoy's database.
2. The window shows three lines that begin with `EXPO_PUBLIC_`. Put them in the file `.env` in the app folder, instead of the ones that are there. Then restart Expo with `npx expo start -c`.
3. To sign up or to replace a forgotten password, ask for a code in the app and double-click `scripts\last-code.cmd`. No email is sent yet. After that, logging in needs only the email address and the password.
4. When you are done, double-click `scripts\stop.cmd`.

Good to know:

- The phone must be on the same network as this computer.
- Windows Firewall may ask for permission. Allow **private networks only**. The scripts never change the firewall.
- If the computer gets another network address, stop and start again, and copy the three lines again.
- "Module curl is already loaded" is a harmless message.
- If a port is already in use, the script says which program uses it and stops. To use other ports, change `WEB_PORT` and `REVERB_PORT` in `.env`.
- If it picks the wrong address: `scripts\start.cmd -Address 192.168.1.20`.
- To leave the database running: `scripts\stop.cmd -KeepDatabase`.
- Changes in the code work at once for normal requests. After changing `.env`, or code for live updates or background work, stop and start again.
- If something fails, look in `storage\logs`: `web`, `live`, `worker`, `scheduler`, and `laravel-<date>.log`.

## First time on a new computer

This computer is already set up. On another one:

1. Install PHP 8.3, Composer and PostgreSQL. PHP needs the extension `pdo_pgsql`.
2. Choose where Fanvoy keeps its database. In step 5 you write that into `.env`.
3. In PowerShell, make a database folder for Fanvoy alone. Use your own paths. It asks you to choose a database password.

   ```powershell
   D:\POSTGRES\bin\initdb.exe -D D:\fanvoy-tools\pgdata -U fanvoy -A scram-sha-256 -W -E UTF8 --no-locale
   Add-Content D:\fanvoy-tools\pgdata\postgresql.conf "port = 5544"
   ```

4. In this folder, install the server and make your settings file:

   ```powershell
   $env:PHP_INI_SCAN_DIR = "$PWD\php"
   composer install
   Copy-Item .env.example .env
   php artisan key:generate
   ```

5. Open `.env`. Fill in `POSTGRES_PROGRAMS` and `POSTGRES_DATA` with your own paths, and `DB_PASSWORD` with the password from step 3. Fill in `REVERB_APP_KEY` and `REVERB_APP_SECRET` with two different random texts, and `SUSPENSION_KEY` with a third one that you never change again. This command makes one each time: `php -r "echo bin2hex(random_bytes(20));"`
6. Start the database and create the two databases:

   ```powershell
   Start-Process D:\POSTGRES\bin\pg_ctl.exe "start -D D:\fanvoy-tools\pgdata -l D:\fanvoy-tools\pg.log" -WindowStyle Hidden
   D:\POSTGRES\bin\createdb.exe -h 127.0.0.1 -p 5544 -U fanvoy fanvoy
   D:\POSTGRES\bin\createdb.exe -h 127.0.0.1 -p 5544 -U fanvoy fanvoy_test
   ```

7. Double-click `scripts\start.cmd`. It creates the tables.

## Commands

Open PowerShell in this folder. The database must be running.

| What | Command |
|---|---|
| Make a sign-up link for the admin website | Double-click `scripts\invite-admin.cmd`. It asks for the email address and prints a link that works once, for 7 days. By hand: `php artisan fanvoy:invite-admin you@example.com` (add `--role=moderator` for someone who may not manage other admins) |
| Give an admin who forgot the password a new one | Double-click `scripts\reset-admin-password.cmd`. It asks for the email address and the new password, and logs that admin out everywhere. By hand: `php artisan fanvoy:reset-admin-password you@example.com` |
| Create a moderator for the pages at `/admin` | `php artisan fanvoy:admin you@example.com "Your name"` (it asks for a password of at least 12 characters) |
| Add made-up concerts for testing | `php artisan db:seed` |
| Run the tests (they use `fanvoy_test`, never your data) | `composer test` |
| Check the code style | `composer lint` |
| Check whether photos can be kept in Supabase | `php artisan fanvoy:storage-check` |
| Bring all photos back from Supabase | `php artisan fanvoy:storage-back` |

There is no default moderator and no default password.

### Try the whole server with invented people

This starts a server of its own on ports 8003 and 8093, lets invented phones use it as real ones would, and stops it again. It needs Node, and a database that is **emptied every time**. It never uses your data or sends email.

```powershell
# Only the first time:
D:\POSTGRES\bin\createdb.exe -h 127.0.0.1 -p 5544 -U fanvoy fanvoy_test_e2e

node tests/e2e/two-people.mjs
```

Every step should say `passed`. Run it only once at a time.

### If you start the web server by hand

Use `php artisan serve --no-reload`. Without `--no-reload`, it ignores settings you typed in the window, such as `DB_DATABASE`, and uses the real database from `.env`. `start.cmd` does not have this problem.

## Where things are

| Folder | Holds |
|---|---|
| `routes/api` | The addresses the app calls, one file per topic |
| `routes/admin-api.php` | The addresses the admin website calls |
| `app/Http` | Receives requests and answers them |
| `app/Domain` | The rules, by topic: accounts, concerts, groups, chat, safety, push |
| `app/Views` | What other people may see |
| `config/fanvoy.php` | Limits and numbers. The app has the same ones: change both |
| `database/migrations` | The tables |
| `lang/en` | Text for emails, notifications and the moderation pages |
| `php` | Extra PHP settings for this project only. `php/web` makes the web server of `start.cmd` faster |
| `scripts` | Start, stop, the newest code, an invitation for the admin website, and a new password for an admin |
| `storage` | Logs, profile photos, and the photos and videos from chats (`storage\app\private`). They can take a lot of space. With Supabase on, only the newest ones |
| `tests` | Automatic checks |
| `docs/API.md` | The agreement between the app and the server |
| `docs/ADMIN-API.md` | The agreement between the admin website and the server |
| `docs/CONVENTIONS.md` | How the code is written |
| `docs/GOING-LIVE.md` | What to decide before real people use it |

## Photos in Supabase

Photos and videos are kept on this computer. If you like, Fanvoy can keep them in Supabase instead, a storage service on the internet. You can switch it on at any time: photos that are already here move there by themselves.

**What the free plan holds** (look at supabase.com/pricing, it can change): 1 GB in total, which is about 20 of the longest videos or a few thousand photos, and files of up to 50 MB. Supabase pauses a free project after about a week without use. Then photos that are only there cannot be seen until you open the project on supabase.com and press "Restore project". New ones wait on this computer, and nothing is lost.

**Switch it on:**

1. Go to supabase.com and make a free account.
2. Press "New project". Choose a name and a strong database password (Fanvoy does not need that password). As region, choose one near the people who use Fanvoy. It cannot be changed later. Wait until the project is ready.
3. On the left, open "Storage". Press "New bucket" and name it `fanvoy`. Leave "Public bucket" **off**, so that the bucket is private. If there is a switch for versions of files ("versioning"), leave it off too: with it, Supabase would keep photos that Fanvoy deletes. Set no limits on kinds of files. Save.
4. Still under "Storage", open the settings for "S3". Switch on the connection via the S3 protocol. The page shows an "Endpoint" and a "Region". Leave it open.
5. On the same page, press "New access key". It shows an "Access key ID" and a "Secret access key". The secret is shown only this once.
6. Double-click `scripts\connect-supabase.cmd`. It asks for these values one by one, saves them in `.env` on this computer and tries everything with a tiny file. If something is wrong, it says in one sentence what to do.
7. Double-click `scripts\stop.cmd`, then `scripts\start.cmd`.
8. Double-click `scripts\connect-supabase.cmd` once more after a few minutes. It then only checks, and tells you when a file could not be moved. A programmer can run `php artisan fanvoy:storage-check` instead.

Fanvoy puts a small file `owner.txt` into the bucket. It says which database the bucket belongs to. Leave it there, and never use the same bucket for a second Fanvoy server: each would delete the photos of the other.

The key opens every photo. Never send it to anyone, and never put it in the app.

**How it works:** every photo and video is saved on this computer first. About a minute later it moves to Supabase. If Supabase does not answer, files wait here and are tried again. A phone asks this server first, which checks who may see the photo and then gives out an address that works for ten minutes.

**Switch it off again:** the order matters, because without the key nobody can reach what is in Supabase. The same goes for changing to another bucket or project: bring everything back first. If you emptied the lines too early, nothing is lost: fill them in again and start with step 1.

1. Run `php artisan fanvoy:storage-back`. It brings everything back to this computer and tells you when it is done. Changed your mind? `php artisan fanvoy:storage-back --undo`
2. Empty the five lines in `.env`, then use `stop.cmd` and `start.cmd`.
3. Look at a few photos in the app. Only then delete the bucket in Supabase.

## Deleting accounts is switched off

People cannot delete their own account. That was decided by the owner, and the code for it is still there. Someone who enters a birth date under 18 is still removed, and so are accounts without a finished profile, 30 days after the last sign-in.

To switch it on, change both, then restart the server and the app:

1. `ACCOUNT_DELETION=true` in `.env` of this server
2. `EXPO_PUBLIC_ACCOUNT_DELETION=true` in `.env` of the app

The app stores and privacy laws ask for it. Read "App stores" in `docs/GOING-LIVE.md` before a release.

## Secrets

Passwords and secret keys are only in the file `.env`. Never send it to anyone, put it in a chat or add it to Git. `.env.example` has the same names without the secrets.

`REVERB_APP_KEY` is the one value from `.env` that the app also gets. It is public. `REVERB_APP_SECRET` is not.

`storage\logs\mail.log` holds codes, emails about new sign-ins and passwords (never the password itself) and email addresses while you test. `start.cmd` empties it each time.

## Not set up yet

- Emails. Codes only go to a file on this computer.
- Sign-in with Google and Apple.
- Push notifications.
- The age and identity check.
- Hosting on the internet, backups and error alerts.

`docs/GOING-LIVE.md` lists them all. `start.cmd` is for testing at home and must not be used as a real server.
