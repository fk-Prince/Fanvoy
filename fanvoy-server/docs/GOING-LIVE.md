# Before real people use Fanvoy

A checklist for the owner. Nothing here has been bought, ordered or signed up for. "Check" means: this was not confirmed, or it can change, so look it up at the source first.

**Owner** = you decide or buy. **Developer** = work on the app or server after that.

**Where to start:** the folder `deploy` holds everything for one rented Ubuntu server, step by step in `deploy/README.md`. It has not been tried on a real server yet. `php artisan fanvoy:production-check` looks at most settings below and says what is still wrong. Run it on the real server after every update: it must report 0 problems.

## 1. Decide first

- [ ] **Owner:** In which countries does Fanvoy open first? Laws, languages and age rules depend on it.
- [ ] **Owner:** Who is responsible for Fanvoy, a person or a company? The stores and the privacy page need a name and contact details.
- [ ] **Owner:** Is the name free? Check trademarks, both app stores and web addresses in those countries. Do the same for the logo. Do this before paying for anything that carries the name.
- [ ] **Owner:** Where do real concerts come from? The server only has made-up ones for testing, plus those that fans add.

## 2. Server on the internet

- [ ] **Owner:** Choose hosting and a web address. It must run PHP 8.3, PostgreSQL and programs that never stop: live updates, the queue worker and the scheduler.
- [ ] **Developer:** Use HTTPS for the server and WSS for live updates. A store build of the app refuses anything else.
- [ ] **Developer:** Live updates accept 900 connections at once (`REVERB_APP_MAX_CONNECTIONS`), about one per open app, and end a connection that sends more than 60 messages a minute. For more people, install the PHP `uv` extension, raise the limit of open files, then raise that number. Also limit connections per visitor in the proxy in front: the server does not, so one visitor could take them all.
- [ ] **Developer:** Use a real web server that answers several requests at once. `scripts\start.cmd` is only for testing at home: its web server handles one request at a time, so while one person sends or loads a video, everyone else waits.
- [ ] **Developer:** Tell the server which proxy it may trust, if the host puts one in front: its exact addresses in `TRUSTED_PROXIES`. With `deploy/` it stays empty, because nginx hands requests to PHP directly. Without the right value, limits per visitor and photo links can go wrong.
- [ ] **Developer:** Set `APP_ENV=production`, keep `APP_DEBUG=false`, and make new secrets, also `SUSPENSION_KEY` (at least 32 random characters). Never reuse those of the test server. `SUSPENSION_KEY` must never change afterwards: suspended people whose account was deleted could then sign up again, and blocks against people who come back would be lost.
- [ ] **Developer:** Set `SESSION_SECURE_COOKIE=true`, so that the cookies of `/admin` only travel over HTTPS. Let the web server send `Strict-Transport-Security: max-age=31536000` (HSTS) on every HTTPS answer. Start with a short time: browsers refuse plain HTTP until it is over.
- [ ] **Developer:** Keep the database closed to the internet.
- [ ] **Developer:** Limit who can reach `/admin` and the admin website (`DEPLOY_ADMIN_NETWORKS`, `DEPLOY_ADMIN_SITE_NETWORKS`). Admins sign in with a password only, and one stolen password opens emails, reports and suspensions. A second step does not exist yet: build it before the launch, or open both only to your own network.
- [ ] **Developer:** Set `ADMIN_SITE_URL` to the address of the admin website, with HTTPS, and `ADMIN_SITE_KEY` to a new random text of at least 32 characters, the same in the `.env` of that website. Without the key all its visitors share one limit for signing in, so one stranger can keep every moderator out for a while.
- [ ] **Developer:** Only the server of the admin website calls `/api/admin/v1`. Let the web server or the firewall refuse everyone else. Keep addresses under `/api/admin/v1/invitations/` out of the access logs: they hold the code of an invitation.
- [ ] **Owner and developer:** Plan disk space for photos and videos from chats. They are files in `storage/app/private/chat` on the server, not in the database. A photo is made smaller (longest side 1600 pixels), a video stays as it is, up to 50 MB. One person can send at most 150 a day, so 7.5 GB at worst. They are never deleted automatically (section 6), so the space only grows. With less than 1 GB free, the server refuses new ones and writes "the disk of storage/app/private is almost full" in the log. Send an alert long before that. With Supabase on (next point), files stay here only until they have moved.
- [ ] **Owner and developer:** Decide whether photos and videos go to Supabase (`README.md`, "Photos in Supabase"). The free plan is for testing: 1 GB in total, 50 MB for one file, no backups, and the project is paused after about a week without use. Check the prices for storage and for traffic: every photo or video opened counts. Set the largest file size there to at least 50 MB. Run `php artisan fanvoy:storage-check` on the real server, and again after every change in Supabase. The bucket must stay private: Fanvoy looks once an hour while files are moving, moves nothing to a public one, and writes "The Supabase bucket is PUBLIC" in the log. Send an alert on that line and on "could not be moved to Supabase". Leave versions of files ("object versioning") off for this bucket. With them, Supabase keeps what Fanvoy deletes, also photos of people under 18 and of deleted accounts.
- [ ] **Developer:** One bucket belongs to one database. Never use the keys of the real bucket on a test server: its cleanup deletes every file that its own database does not name. As a safety net, the first database that uses a bucket leaves its mark there in `owner.txt`, and any other one then moves and cleans up nothing and logs "The Supabase bucket belongs to another Fanvoy database". After moving or restoring the database on another PostgreSQL server the mark is different too: make sure that nothing else uses the bucket, delete `owner.txt` in Supabase and run `php artisan fanvoy:storage-check`.
- [ ] **Developer:** The web server, the queue worker and the scheduler must share one folder `storage/app/private`, also with Supabase on. New files wait there until the scheduler moves them, and a lock file in it makes sure that only one program does. With several servers, that needs a shared disk that supports file locks. Without the scheduler nothing moves, and without the queue worker deleted files stay in Supabase until the cleanup finds them, a day later.
- [ ] **Developer:** Let the web server and the proxy in front accept a request body of at least 62 MB: a video of 50 MB, its still picture of up to 10 MB and the text. They have a limit of their own, often far smaller (nginx: `client_max_body_size`). PHP needs the values of `php/fanvoy.ini` (`upload_max_filesize`, `post_max_size`, `memory_limit`). Otherwise videos fail with an error that is hard to understand.
- [ ] **Developer:** Keep the part after `?` of addresses out of the access logs of the web server and the proxy. In the addresses of photos and videos it is the signature, and whoever reads the log could open them for up to two days (profile photos: seven).
- [ ] **Developer:** Never make `storage/app/private` reachable from the internet. The server checks each time who may open a photo or video, and that only works when nobody can go around it.
- [ ] **Developer:** Try it with many people at once: `tests/load/load.mjs`, on a test server like the real one. So far it only ran on a home computer, which says nothing about the real one. Suggestions took about 1 second there with 500 groups for one concert.

## 3. Sign-in

- [ ] **Owner:** Choose a mail service for the codes that people need to sign up and to choose a new password, and an address to send from. With `APP_ENV=production` and no mail service, no codes are sent: nobody can sign up or replace a forgotten password, and only signing in with an existing password works.
- [ ] **Developer:** Set up SPF, DKIM and DMARC for that address, so that codes do not end up in spam. Test with several mail providers.
- [ ] **Developer:** The server sends at most 60 sign-in codes a minute (`SIGN_IN_EMAILS_PER_MINUTE`), so that nobody can use it to flood others or run up the mail bill. Set it to what the mail service allows, and watch the log for "The limit of sign-in emails". People also get an email about each new sign-in and each new password; those are not counted in it.
- [ ] **Developer:** Checking a password is slow on purpose. Measure it on the real server and set `BCRYPT_ROUNDS` in `.env` so that one takes about a quarter of a second (12 if you are not sure). Set it before the first person signs up.
- [ ] **Owner:** Create the Google and Apple sign-in client ids. **Developer:** put them in `GOOGLE_CLIENT_IDS` and `APPLE_CLIENT_IDS`. Without them these buttons cannot work. First the server must record who accepted the terms: these buttons skip the checkbox of the sign-up form.
- [ ] **Owner:** Check Apple's current rule on offering Apple sign-in next to Google sign-in.

## 4. App and notifications

- [ ] **Owner:** Open an Expo account and project, an Apple developer account and a Google Play account. Check their current costs and conditions.
- [ ] **Developer:** Make real builds. Expo Go is only for testing.
- [ ] **Developer:** Set up push for Android and iPhone in the Expo project, then set `EXPO_PUSH_ENABLED=true` and `EXPO_ACCESS_TOKEN`. Test on real phones.
- [ ] **Developer:** Confirm the app identifier in `src/config/app.json` before the first store upload. Check: it can hardly be changed afterwards.

## 5. Safety

People meet strangers through this app. Do not open without this part.

- [ ] **Owner:** Choose a company for the age and identity check. Until then, age is only what a person types in, and nobody can become verified. Check which countries and documents it covers, and what it stores.
- [ ] **Developer:** Connect that company (`app/Domain/Accounts/Identity`).
- [ ] **Owner:** Decide how you handle photos and videos that are against the law or hurt someone. Nothing checks them automatically: they are only seen when someone reports them. Moderators can then open the reported photo or video at `/admin`, also after the message is gone. For a video they also see the still picture from the chat: the sender's app chooses it, so it can show something else. Deleting the message does not delete these files while a report names them. Get legal advice on what you must keep, remove or pass on to the police.
- [ ] **Owner:** Decide who reads reports, on which days and hours, and who steps in when they are away.
- [ ] **Owner:** Promise a response time you can keep, with a shorter one for danger. Write down what leads to a warning, a removal or a suspension.
- [ ] **Owner:** Write down what to do in an emergency or when the police ask for data. Get legal advice.
- [ ] **Developer:** Create each moderator their own account. See "Commands" in `README.md`.
- [ ] **Owner and developer:** Go through the open gaps in `docs/PRIVACY-CHECK.md`. The first ones let a person work out someone's exact age, gender or budget.

## 6. Privacy and legal pages

- [ ] **Owner:** Have terms, a privacy notice and community rules written or checked by someone who knows the law in your countries. Drafts are in `docs/legal`; fill in every `[OWNER: ...]`.
- [ ] **Owner:** Say in the privacy notice what happens with chats: messages, reactions, pins, photos and videos are stored on the server, the members of the group can see them, new members see older ones too, and moderators see what is reported. Name how long they are kept.
- [ ] **Owner:** With Supabase on, the privacy notice must name Supabase as the company that stores profile photos and the photos and videos from chats, and the region (country) you chose. Supabase can open these files: they are not encrypted with a key of ours. Accept its data processing agreement, and ask the legal adviser what else is needed when that region is outside the countries of your users.
- [ ] **Owner:** Say in the privacy notice how people can have their account deleted. Today they cannot do it themselves, see section 9.
- [ ] **Owner:** The privacy notice must say: whose account is deleted while suspended, blocked by someone or with an open report leaves an unreadable fingerprint of the email address and of the Google or Apple sign-in. It is only used to keep the suspension or the block when they come back. It must name how long (60 days, or until the suspension is lifted), that people who blocked them keep seeing the old name for that time, and how to object. Ask the legal adviser whether this is allowed in your countries. It must also name the 60 days for reports, and say that limits still running at the deletion (such as the wait after an answer under 18, or a group that declined) are kept in the same way until they end: 30 days at most, for groups until the concert is over.
- [ ] **Developer:** Put them online and replace the `example.com` links in the app's `.env`. The support address there is also only an example.
- [ ] **Owner:** List every company that receives data: hosting, mail, Expo, Google, Apple, the identity check and the map services. Check which agreements you need with them.
- [ ] **Owner:** Decide how long to keep each of these:

  | Data | Today |
  |---|---|
  | Reports, with copies of messages or a bio | Kept. What a person wrote is erased 60 days after they delete their account |
  | Fingerprints of suspended people who deleted their account | Does not come up while account deletion is off: suspended people then keep their account, unless you delete one by hand. Once deletion is on: kept until a moderator allows a new account, and you decide whether they should end after some years |
  | Fingerprints of deleted people who were blocked or had open reports | Erased 60 days after the deletion, unless a moderator suspends them in that time |
  | Blocks against deleted people (old id, name from the moment of blocking) | Erased together with the fingerprints. When the person comes back they become ordinary blocks |
  | Moderation log | Never deleted automatically |
  | Chats of past concerts, with their reactions and pins | **Not decided yet.** Never deleted automatically. Whoever is still a member can go on reading them |
  | Photos and videos in chats | **Not decided yet.** Never deleted automatically, just like their chats. They go when a moderator deletes the message or the sender's account is deleted: nobody can open them from then on, and the hourly task removes the file once it is a day old |
  | Photos and videos in reports, with the still pictures of videos | Kept with the report, also when the message is gone. Removed 60 days after the sender's account is deleted |
  | Server logs | The daily `laravel` file: 14 days. Check the logs of the host |
  | Limits still running when someone deletes the account, under fingerprints | Erased when each ends: 30 days at most, for groups when the concert is over |
  | Accounts without a finished profile | Deleted 30 days after the last sign-in, unless suspended |
  | Passwords, stored only as a hash | Removed together with the account |
  | Expired codes and unused photos | Removed by an hourly task. Photos and videos only when a day old |
  | Backups | Do not exist yet. Deleted accounts stay in them until they expire |

- [ ] **Developer:** Build the automatic deletion you decide on, and describe it in the privacy notice.
- [ ] **Owner:** Decide how you answer someone who asks for a copy of their data. The app has no button for it.

## 7. Backups and problems

- [ ] **Developer:** Back up the database and the folder `storage/app/private` every day, encrypted, in another place than the server (`deploy/backup.sh` does this once `BACKUP_TARGET` is filled in). That folder holds the profile photos and the photos and videos from chats, so the backups need much more space than the database alone. Without it, old messages and reports show no picture after a restore. With Supabase on, most of these files are only there, and a backup of the folder does not hold them. Supabase's own backups cover its database, not the files (check this), so copy the bucket to another place every day too. Keep the secrets of `.env` safe in a password manager.
- [ ] **Developer:** Restore a backup on an empty computer and check that it works. Repeat this regularly. A backup that was never restored does not count.
- [ ] **Owner:** Choose error monitoring. **Developer:** make sure it never receives emails, names, messages, passwords, codes, places or birth dates.
- [ ] **Developer:** Send an alert when the server, live updates, the worker or the scheduler stops.
- [ ] **Owner:** Decide who gets that alert, and who installs security updates.

## 8. Map

The map uses free public services: pictures from OpenStreetMap and place search from Photon. They are meant for light use, promise nothing and can block an app that uses too much.

- [ ] **Owner:** Read their current usage rules, and check that a public app is allowed.
- [ ] **Developer:** Replace the test name `ConcertTripDemo/1.0` in the app's `.env` with the real app name and a contact. Keep the OpenStreetMap credit visible.
- [ ] **Owner:** Decide what happens when Fanvoy grows. Both use open data and can run on your own server, without a paid map.

## 9. App stores

- [ ] **Owner:** Read Apple's and Google's current rules for apps where people post and meet. Check at least: agreeing to rules, reporting, blocking, removing bad content quickly, and a way to contact you.
- [ ] **Owner:** Check whether the stores expect an automatic filter for bad words or pictures.
- [ ] **Owner:** Fill in the privacy answers of both stores (App Privacy and Data safety). They must match what the app and the server really do. Proposed answers are in `docs/STORE-LISTING.md`.
- [ ] **Owner:** Set the age rating. Fanvoy is for people of 18 and older.
- [ ] **Owner:** **Decide about account deletion before any release.** It is built, but switched off by your choice: nobody can delete their own account. Apple (guideline 5.1.1(v)) and Google Play require that people who can create an account in an app can also delete it there. Without it, expect the stores to refuse the app. Privacy laws such as the GDPR also give people a right to have their data erased. So switch it on, or arrange it another way and get legal advice on whether that is enough. Check the current rules of both stores.
- [ ] **Developer:** To switch it on, set `ACCOUNT_DELETION=true` in the server's `.env` **and** `EXPO_PUBLIC_ACCOUNT_DELETION=true` in the app's `.env`. Restart the server and make a new build or update of the app. Change both, or the button leads nowhere.
- [ ] **Developer:** Check whether Google also wants a web page where people can ask for the deletion of their account.

  Until deletion is switched on, handle a request by hand like this:

  1. Decide who reads the support address, and answer in time. Check the limit: the GDPR says one month at most.
  2. Make sure the request comes from the owner of the account. Write to the email address of the account and wait for the answer from there. Do not ask for a passport or other papers. Who signed in with Google or Apple may have no address on the server; then ask for legal advice on how to prove it.
  3. A developer deletes the account in PowerShell, in the server folder, with that address. This cannot be undone:

     ```powershell
     php artisan tinker --execute="app(App\Domain\Accounts\AccountDeletion::class)->delete(App\Models\User::where('email', 'person@example.com')->sole()->id);"
     ```

     It does the same as the button in the app would: see "Deleting an account" in `API.md` for what goes and what stays. Never delete rows in the database yourself: photos and reports would be left as they were, and a suspension or a block would be lost.
  4. Tell the person that it is done and what is kept for how long (section 6). Write down the date of the request and of the deletion, without copying the person's data.
- [ ] **Developer:** Give the store reviewers an account with an email address and a password. Signing in needs no code, so they do not have to receive an email.

## 10. The last week

- [ ] **Developer:** Remove test accounts and made-up concerts. Better: begin with an empty database.
- [ ] **Everyone:** Try the whole way on a real Android phone and a real iPhone: sign up, log out, log in, replace a forgotten password, join, chat, send a photo and a video, react, pin, report, block. Also delete the account, if you switched that on.
- [ ] **Owner:** Start with a small group of people you know, and with someone reading reports every day.
