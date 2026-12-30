# Fanvoy API v1

The contract between the app (`../fanvoy-client/src/services/types.ts`, `../fanvoy-client/src/domain/models.ts`) and this server.
Field names, null rules and limits of every JSON body are those of the TypeScript models with the same name. If this file and the
models disagree, the models win, except where this file says "server only".

The admin website has an API of its own: `docs/ADMIN-API.md`.

## Basics

- Base path `/api/v1`. JSON in and out, camelCase. `Authorization: Bearer <token>` (Laravel Sanctum).
- A body is the value itself, not wrapped in `data`: `Concert.search` returns `[ConcertView, …]`. "Nothing" is `204` with no body. A nullable result is the JSON `null` with `200`.
- Ids are UUID strings. Instants are `YYYY-MM-DDTHH:MM:SS.sssZ` (UTC). Dates are `YYYY-MM-DD`. Money is `{minor, currency}`.
- Errors: `{"error": {"code": "<ErrorCode>"}}`. Codes are those of `ErrorCode` in the app, plus `code_wrong`, `code_expired`, `too_many_attempts`, `account_suspended`, `method_unavailable`, `email_code_required`, `account_exists`, `credentials_wrong`, `no_account`, `password_weak`, `too_many_changes`, `leave_group_first`, `too_many_plans`, `too_many_pins`, `media_too_large`.
  HTTP status is only for tools; the app reads `code`:
  401 `not_signed_in` · 403 `not_allowed`, `profile_required`, `account_suspended` · 404 `not_found`, `no_account` · 422 `invalid`, `underage`, `code_wrong`, `code_expired`, `credentials_wrong`, `password_weak` · 429 `too_many_attempts` · 409 everything else · 500 `unknown`.
- An answer must not reveal a hidden reason. A block in either direction, an age limit, or an id that does not exist all give the same `not_found` (reading, asking) or `blocked` (organizer accepting).
- Every endpoint needs a signed-in, not suspended user **with a profile**, except those marked `public` or `account` (signed in, profile not needed).
- `ConcertView` works for guests: `addedByMe` and `openGroupCount` are null. For everyone else `openGroupCount` counts only groups they may see (server only). Nobody ever receives `addedBy`.

## Accounts

| | | |
|---|---|---|
| POST `/auth/email-code` public | `{email}` | `{challenge}`, 64 hex characters, and a 6-digit code is sent. Over the limit: `too_many_attempts` with the seconds to wait, see below. The same for known, unknown and suspended addresses |
| POST `/auth/sign-up` public | `{email, password, challenge, code, deviceName?}` | `{token, session: Session}`. An account from Google or Apple that has no password yet gets this one. One that has a password: `account_exists` |
| POST `/auth/sign-in` public | `{method:'password', email, password, deviceName?}` or `{method:'google'\|'apple', idToken, deviceName?, challenge?, code?}` | `{token, session: Session}` |
| POST `/auth/password/reset` public | `{email, password, challenge, code, deviceName?}` | `{token, session: Session}`. Signs out every other phone and forgets all push tokens. No account with this address: `no_account` |
| PUT `/auth/password` account | `{currentPassword?, newPassword, pushToken?}` | 204. Signs out every other phone. This one stays signed in; send its push token to keep that too |
| GET `/auth/methods` public | | `{methods: SignInMethod[]}` only those configured on this server |
| GET `/auth/session` account | | `Session` and `hasPassword: boolean` |
| GET `/auth/sessions` account | | `{id, name, createdAt, lastUsedAt, isCurrent}[]`, newest first. `name` is the `deviceName` of the sign-in, `lastUsedAt` can be null. No place or IP address |
| DELETE `/auth/sessions` account | `{keepCurrent?: boolean, pushToken?: string}` | 204. Signs out every phone and forgets all push tokens. With `keepCurrent: true` this phone stays signed in; send its push token to keep that too |
| POST `/auth/sign-out` account | `{pushToken?: string}` | 204, revokes this token and forgets this device's push token |
| DELETE `/auth/account` account | `{reason?: 'underage'}` | Off by default: `method_unavailable`, except with `reason: 'underage'`, then 204. See "Deleting an account" |

`Session = {userId, method, hasProfile}`, where `method` is `password`, `google` or `apple`. Tokens expire after 90 days. After every sign-in, except the one that makes the account, the owner gets an email that names the device.

**Passwords.** 8 to 72 bytes (a letter with an accent or an emoji is more than one), any characters except the zero byte, and never trimmed. `password_weak`: too short or too long, on the server's own list of common passwords (`resources/common-passwords.txt`), or the same as the address or the part before the @. No outside service is asked. A missing or empty password is `invalid`. A weak password is refused before the code is looked at, so the same code still works with a better one. Every other answer to a right code uses it up, also `account_exists` and `no_account`.
An unknown address, an account without a password and a wrong password are the same `credentials_wrong`, after the same work. `account_exists` and `no_account` are only told to someone who proved the address with a code. The emailed code alone no longer signs in: `method: 'email'` is `method_unavailable`. Accounts from that time have no password; both sign-up and reset give them one. Phones that signed in that way stay signed in, with the method `password` and `hasPassword: false`.
For `PUT /auth/password`, `currentPassword` is needed when the account has a password: missing is `invalid`, wrong is `credentials_wrong`. An account without an email address cannot have a password: `method_unavailable`. After every new password, the owner gets an email about it.
Linking Google or Apple to an account neither changes nor removes its password.

**Limits for passwords.** They count before the password is looked at, and only wrong ones count: 5 a minute per address and network, 20 a minute per network, 60 a minute per block of networks, and 20 in ten minutes per address from everywhere. When those are used up, a block that has not tried this address in the last ten minutes still gets one, up to 60. For the current password in `PUT /auth/password`: 5 a minute and 20 an hour per person. All answer `too_many_attempts` with `retryAfter`, whether or not there is an account. A reset is not held up by them, so whoever can read the email always gets in.

**Codes and challenges.** A code only works together with the `challenge` of the same request and the same address, for 10 minutes and 5 wrong tries, once. So codes that a stranger asks for or guesses never use up someone's own. Several codes can be valid at once; keep the challenge of the newest email. A wrong challenge is `code_expired`, one that is not 64 hex characters is `invalid`. Limits for asking: once a minute and 5 an hour per address and network, 15 an hour per address, 10 emails a minute per block of networks (IPv4 /24, IPv6 /48), 60 a minute for the whole server (`SIGN_IN_EMAILS_PER_MINUTE`), and 30 requests a minute per network for `/auth/email-code`, `/auth/sign-up`, `/auth/sign-in` and `/auth/password/reset` together. When the 15 are used up, a block that has not asked for that address in the last hour still gets one, up to 40 an hour. A refused request does not count. After 50 wrong guesses for an address in a day, each new code allows one try. For limits, `name+anything@` is the same address as `name@`, and an IPv6 network is its first 64 bits.

**Google, Apple and other addresses.** Google only vouches for addresses it hosts (`@gmail.com`, or a token with `hd`), and Apple for `@icloud.com`, `@me.com`, `@mac.com` and `@privaterelay.appleid.com`. For any other address, the first sign-in with that Google or Apple account answers 409 `email_code_required`, whether or not there is an account here. Then ask for a code for that address with `/auth/email-code` and send the same Google or Apple request again with `challenge` and `code`. Later sign-ins with that account need no code. When the `idToken` ran out meanwhile, the answer is `invalid`: start that sign-in again.

**Waiting.** Asking for a code too often, too many wrong passwords, and too many requests from one network to these addresses, answers 429 `{"error": {"code": "too_many_attempts", "retryAfter": 42}}`. `retryAfter` is in whole seconds; asking again after that time works. No email was sent, but a code sent earlier stays valid. It only tells that someone tried recently, not whether there is an account.
`too_many_attempts` **without** `retryAfter` means that this code was guessed wrong too often: ask for a new one.

**Suspended.** After a correct password, a reset with a correct code, or a valid Google or Apple sign-in, a suspended person gets 403 `{"error": {"code": "account_suspended"}}`. Only while account deletion is switched on, `error` also has a `deletionToken`. This token is valid for 15 minutes and works only for `DELETE /auth/account`; everywhere else it is `not_signed_in` (public addresses answer as to a guest). It is not a session: do not store it. A new sign-in replaces it. A reset by someone suspended does not change the password, and signing up with an address that has a password is `account_exists` for them too.
While deletion is on, `account_suspended` without `deletionToken` means that someone suspended has already deleted the account and may not make a new one. There is nothing left to delete. While it is off, it says only that the person is suspended, and a `deletionToken` from before is `not_signed_in` everywhere. Suspended with an ordinary token: `account_suspended` everywhere, also for the deletion. A new group, join request, plan, concert, block, report or push token that was on its way at the moment of the suspension gets the same answer, and nothing of it is stored.

## Profile

| | | |
|---|---|---|
| GET `/profile` account | | `User` or `null` |
| PUT `/profile` account | `ProfileInput` without `photoUri` | `User`. A `displayName` with a web address or an @handle is `invalid`, as for group names. Under 18: `underage`, see below. A changed gender or birth date can give `too_many_changes`, see Plans, and a new age `leave_group_first`, see below |
| POST `/profile/photo` account | multipart `photo` (jpeg/png/webp, 5 MB) | `{photoUri}`. Works before the profile exists. Re-encoded, max 1024 px, all metadata removed. More than 16.8 million pixels, or an unusual kind of JPEG (arithmetic, lossless, more than 30 scans): `invalid`, so make it smaller and save it as an ordinary JPEG first. 5 a minute and 30 a day, or when the server is busy: `too_many_attempts` with `retryAfter`. `underage` during the wait below, without a profile |
| DELETE `/profile/photo` account | | 204 |
| GET `/users/{id}` | | `PublicUser` |
| GET `/artists` public | | `Artist[]` |
| POST `/profile/verification` | | `{url}` of the provider's page, or `method_unavailable` when no provider is set up |

**Under 18.** After `underage`, nothing of the form is stored, a photo uploaded before the profile existed is deleted, and every `PUT /profile` answers `underage` for 24 hours, also with another date. Trying again does not make it longer. Someone who has a profile keeps it as it was.

**A new birth date.** While someone is in a group with others for a concert that is not over, a date that changes their age today gives `leave_group_first` and nothing is stored. It is the same whether the others' age limits allow the new age or not, so it tells nothing about them. A date that keeps the age is fine. When a date is stored, open requests to groups that no longer fit are cancelled, as if the person had withdrawn them.

An account without a profile is deleted 30 days after the last sign-in.

`photoUri` from the server is an absolute, signed, expiring URL (7 days, stable within a day so that pictures cache). It answers with the picture or with a redirect, see "Redirects" under Chat. `verification` is `none` or `provider`; the server never answers `demo`.
Only the owner ever gets `birthDate`, `gender` or email. Email is not in `User`.

## Concerts

| | | |
|---|---|---|
| GET `/concerts` public | `query, placeType, placeValue, from, to, kind` (all optional) | `ConcertView[]`, soonest first |
| GET `/concerts/places` public | | `{cities, countries}` |
| GET `/concerts/{id}` public | | `ConcertView` |
| POST `/concerts` | `ConcertInput` | `{concert, isNew}` |
| PUT `/concerts/{id}` | `ConcertInput` | `ConcertView` |

Rules: `fanConcerts.ts`, `concerts.ts` and `views.ts` in `../fanvoy-client/src/services/sample`. The server works out the time zone from the pin.
Server only: a search answers with the 300 soonest matches, and `cities` has at most 1000 entries (those with the most concerts). Adding a show that moderators removed as fake gives `concert_exists`. A country is two Latin letters, stored in capitals.
A concert that was removed, or is under review after reports, has `officialUrl: null` and an empty `venue.name` wherever a `ConcertView` appears (also in trips, groups and suggestions). While it is under review, only the fan who added it still gets both. Three reports put a concert that a fan added under review, also when a moderator has confirmed it before. Reports never close a concert that Fanvoy added itself. Artist, city and date stay, so that people know which show it is.
Unseen characters are taken out of artist, venue and city. `officialUrl` comes back with its host in plain letters (`xn--…` for others); a host that mixes alphabets to look like another one is `invalid`. A name that only looks like that of a removed or reported show counts as the same show. Artist, venue and city with a web address or an @name are `invalid`, as in group names. Once moderators answered someone's report about a concert, further reports from that person are kept but no longer help to close it, until its fan changes it.

## Plans

| | | |
|---|---|---|
| GET `/concerts/{id}/plan` | | `Plan` or `null` |
| PUT `/concerts/{id}/plan` | `PlanInput` | `Plan`, or `too_many_changes`, or `too_many_plans` |
| DELETE `/concerts/{id}/plan` | | 204 |
| GET `/trips` | | `TripView[]` |

Server only, so that nobody can work out others' age, gender, budget, ticket section or travel city by trying: `ageRange` comes in steps, otherwise `invalid`: `min` is 18, 25, 30, 35 … 90, `max` is 24, 29, 34 … 94 or 99, and the range covers at least ten ages (`max - min + 1 >= 10`), such as 18–29, 25–34 or 90–99. One person may change these answers only so often, over all concerts together, in 24 hours / in 30 days: age limits 3 / 4, budget 3 / 6, room choice 5 / 15, gender 2 / 3, birth date 1 / 2, ticket section 3 / 6, travel city or country 3 / 6. After that `too_many_changes`, and nothing of that save is stored; saving with the old value of that answer still works. The first profile and the first plan are free, and so are the first budget, room choice, ticket section and travel city for each concert. Age limits for a new concert that differ from those in all own plans count as a change. Withdrawing a plan resets nothing.

Server only: one person has at most 30 active plans for concerts that are still to come (not over, cancelled or removed). One more gives `too_many_plans`; changing a plan that is active always works.

## Groups

| | | |
|---|---|---|
| GET `/concerts/{id}/suggestions` | | `MatchSuggestion[]`, best first, at most 50. `score` comes in steps of 10, rounded down; within a step the order is fewest free places, then oldest group. What a member hides (home city, favorite artists) counts as not answered: no reason, and the points of an open question. So does a travel city or country that differs from the home city or country on the member's profile. `same_section` needs a group of three or more in which at least two members have the viewer's section; otherwise the section counts as not answered. A concert with more than 500 groups that fit: 500 of them are compared, others every day. More than 15 calls a minute: `too_many_attempts` |
| POST `/concerts/{id}/groups` | `{name, maximumMembers}` | `GroupView` |
| GET `/groups/{id}` | | `GroupView` |
| PUT `/groups/{id}` | `{name, maximumMembers}` | `GroupView` |
| POST `/groups/{id}/request` | `{note}` | `GroupView` |
| DELETE `/groups/{id}/request` | | `GroupView`, or `null` when the group can no longer be shown |
| POST `/groups/{id}/requests/{membershipId}` | `{accept: boolean}` | `GroupView` |
| POST `/groups/{id}/leave` | | 204 |
| DELETE `/groups/{id}/members/{userId}` | | `GroupView` |
| POST `/groups/{id}/organizer` | `{userId}` | `GroupView` |

Server only, so that one account cannot bother many people (numbers in `config/fanvoy.php`):

- Asking to join: 10 requests in 24 hours over all groups, then `too_many_attempts` with `retryAfter` in seconds. After the organizer declined, the same group can be asked again after 7 days; until then `too_many_attempts` with `retryAfter`, which can be more than a day. After the second decline, or after three requests to the same group in total, `removed_before`. Cancelling gives nothing back.
- Requests to groups that a block now hides do not count towards the three open ones.
- New groups: 5 in 24 hours, then `too_many_attempts` with `retryAfter`.
- A group name with a web address or an @name is `invalid`, for a new group and for a change.
- `requests` holds at most the 50 that have waited longest. The next ones move up when these are answered.
- A meeting point goes away when the person who set it is removed or suspended, is blocked by a member of the group, or leaves because of their own block. This also counts when they left the group before. When someone simply leaves, it stays.

Budgets are compared in steps, in the app and here alike. Each budget is first rounded **down**, in minor units of its own currency and before any conversion, to the largest `step × 10^n` that is not above it (`n` = 0, 1, 2 …; steps 10, 15, 22, 33, 47, 68). Below 10 minor units it stays as it is. So 330.00 to 469.99 euros all count as 330.00. Everything after that is as before: convert to dollars when the currencies differ, difference divided by the larger, full points up to 15%, none from 60%.

Server only: a group whose age limits (of any member, or of the viewer's own plan) do not fit is `not_found` everywhere, as after a block, unless the viewer is a member or has a request waiting there. A suspended member keeps their place in `members` with their id and the neutral name "Fanvoy member"; every other field is empty. `sender` of their earlier messages has the same name and no photo; the text stays.

## Chat

| | | |
|---|---|---|
| GET `/chats` | | `ChatPreview[]` |
| GET `/groups/{id}/messages` | `before` (message id, optional) | `MessageView[]`, oldest first, the newest 200 (before that message) |
| POST `/groups/{id}/messages` | `{clientId: uuid, text}` | `MessageView`, whose `id` is `clientId`. Same id again: the stored one |
| POST `/groups/{id}/media` | multipart `clientId`, `text` (may be empty), `media` (photo or video), `poster` (optional still picture of a video) | `MessageView`, as for a text message |
| PUT `/groups/{id}/messages/{message}/reaction` | `{emoji}` one of `REACTIONS`, or null to take it back | `MessageView` |
| PUT `/groups/{id}/messages/{message}/pin` | `{pinned: boolean}` | `MessageView`. Over 20 pins: `too_many_pins` |
| GET `/groups/{id}/pinned` | | `MessageView[]`, pinned last comes first |
| GET `/media/{message}/{viewer}/{file}` signed address, no token | | the photo or video itself, see below |
| POST `/groups/{id}/read` | | 204 |
| PUT `/groups/{id}/meeting-point` | `MeetingPointInput` | `MeetingPoint` |
| DELETE `/groups/{id}/meeting-point` | | 204 |

**Sending photos and videos.** The bytes decide what a file is, never its name or the type the phone gives.
- *Photo:* jpeg, png or webp, up to 10 MB and 16.8 million pixels. It is made anew as a JPEG with a longest side of 1600, turned the right way, without any metadata. Anything else, also HEIC, is `invalid`.
- *Video:* mp4 or mov, up to 50 MB, otherwise `media_too_large`. The place, phone model, times of recording and every track that is neither picture nor sound (iPhones and action cameras note the place there) are emptied inside the file; picture and sound are not changed. A file in fragments, one that takes its data from elsewhere, or a broken one is `invalid`. `width`, `height` (as shown, already turned) and `durationMs` (null when unknown) come from the file, not from the phone.
- *`poster`:* made anew like a photo, longest side 800. One that cannot be read is left out, and `posterUri` is null.
- 20 a minute and 150 a day per person, also counting tries that failed, then `too_many_attempts` with `retryAfter`. The same when many photos are being worked on at once. With less than 1 GB left on the server's disk: `unknown`, with the reason in the server log.
- Sending the same `clientId` again answers with the stored message and keeps no second file.

**Addresses of media.** `uri` and `posterUri` are absolute, signed and made for one viewer. They end in `photo.jpg`, `video.mp4`, `video.mov` or `poster.jpg`, stay the same during a day (UTC) so that phones can cache, and work for one to two days: ask for the messages again after that. The signature alone is not enough. Every request checks that this viewer is a member right now, is not suspended, and has no block with the sender in either direction. Otherwise, and for anything unknown, `not_found`. `Range` works (206, 416), with `ETag` and `If-Range`. Each viewer can ask 1200 times a minute, apart from all other calls; without a valid signature it is 240 a minute per network.

**Redirects.** With Supabase switched on, a file that has moved there (about a minute after it arrived) answers `302` instead, after the same checks. `Location` is an address at Supabase that works for ten minutes for whoever has it, also for `Range`. The redirect may be kept for five minutes at most. Always start from the address of this server, never store the one in `Location`, and send no token along. The address at Supabase only works with `GET`, not with `HEAD`. Whether the file is really there is only known at Supabase, so a missing one gives an error there and not `not_found`. The same goes for profile photos (`photoUri`) and for reported media, where the redirect may not be kept at all.

Reactions and pins: any member may react to any message they can see, their own too, and pin or unpin it for the whole group. Repeating either is no error and changes nothing: a message pinned twice keeps its first `pinnedAt`, and someone who changes their emoji keeps their place in `reactions`. A message of another group or of someone in a block with the viewer is `not_found`, as is an id that is not a UUID. A closed group or concert gives `group_closed` or `concert_closed`, also for taking back or unpinning; reading goes on.
`reactions` is oldest first, leaves out everyone in a block with the viewer, and gives a suspended person the neutral name. In `GET /chats` it is always empty (server only). Nobody is told who pinned a message. The 20 pins are counted for the group, so they include those of people the viewer has blocked.
Neither makes anything unread or sends a push. The topic is `chat`, for the members who can see the message, and for a reaction only those who can also see who reacted.

## Safety and settings

| | | |
|---|---|---|
| GET `/blocks` | | `{id, displayName, photoUri}[]` |
| PUT `/blocks/{userId}` · DELETE `/blocks/{userId}` | | 204 |
| POST `/reports` | `ReportInput` | 204 |
| GET `/settings` account · PUT `/settings` account | `{notifications, privacy}` (server only shape; language, currency and theme stay on the device) | same |
| PUT `/push-tokens` account | `{token: 'ExponentPushToken[…]', platform: 'ios'\|'android'}` | 204 |

`GET /blocks` answers the same way about everyone in it: `photoUri` is always null, and `displayName` is the name from the moment of blocking, or "Someone you blocked" when the viewer could not see that person then. So it never shows who blocked back or was suspended. Someone who deleted the account stays in the list as long as the block would come back with them (see "Deleting an account"), with the same id, name and place. That stays so when they do come back: the list never gives the id of the new account.
`PUT /blocks/{userId}` gives 204 for every well-formed id except one's own (`invalid`), also when nobody has that id; it is then listed like the others. Anything that is not a UUID is `not_found`.
`POST /reports` gives 204 for every well-formed id of a user, group or message, so the answer never tells whether something hidden exists. A report is only stored when the target exists and, for a message, the reporter could read it. A block does not matter. Concerts are public: an unknown one is `not_found`.

## Live updates

Reverb (Pusher protocol). One private channel per person: `private-user.{userId}`, authorized at `POST /api/v1/broadcasting/auth` with the bearer token.
One event, `changed`, with `{"topics": ["chat"|"groups"|"concerts"|"profile"|"safety"]}`. It carries **no content**: the app asks the API again, which checks every permission again. So a removed or blocked person can never receive something over a socket that was opened earlier.

The same goes for someone who signed out, was suspended or deleted the account while a socket was open: it only ever says "ask again", and the API refuses.
Sent during the request, right after the commit; to more than 300 people by the queue worker. Phones cannot send events. Fetch again after every reconnect: hints sent while the connection was down are not repeated.

## Push

Sent by a queued job through Expo, only when `EXPO_PUSH_ENABLED=true`. Follows the person's `notifications` settings. Never contains message text, a place or a time: only a general sentence, and `data: {type, groupId}` for opening the right screen. Nobody is notified about someone they blocked or who blocked them.
`type` is `request_received`, `request_accepted`, `request_declined`, `message` or `concert_changed`. A concert change is `{type, groupId, concertId}`: only the id, and `groupId` is null when the person has no group there. At most one `message` per group and person every 5 minutes until they read. Needs a running queue worker.

## Deleting an account

**Switched off.** The owner decided that people cannot delete their own account. With `ACCOUNT_DELETION=false` in `.env` (the default, `account_deletion` in `config/fanvoy.php`):

- `DELETE /auth/account` answers 409 `method_unavailable`.
- With the body `{"reason": "underage"}` it removes the account at once, as below. The app sends this when someone changes their birth date to one under 18: a person under 18 must not stay. The server takes the app's word for it. A new account with the same email, Google or Apple sign-in then has to wait: every `PUT /profile` answers `underage` for 24 hours after the removal, also with another birth date. A wait that was already running ends when it would have. This is the same while deletion is on. Any other reason is `invalid`.
- A suspended person gets no `deletionToken`, and `account_suspended` for every reason.
- Accounts without a profile are still deleted 30 days after the last sign-in.

**To switch it on,** set `ACCOUNT_DELETION=true` on the server **and** `EXPO_PUBLIC_ACCOUNT_DELETION=true` in the app's `.env`, then restart the server and make a new build or update of the app. Then everyone can delete their account with or without a reason, and a suspended person with the `deletionToken` of the refused sign-in. Both app stores ask for this, see section 9 of `GOING-LIVE.md`.

Photos and videos in the deleted messages can no longer be opened from that moment. The hourly cleanup removes the files once they are a day old, except those that a report still names. A report about a video names its still picture (`poster`) too.

The rest of this section describes what happens whenever an account is deleted, whatever the way. While deletion is off, suspended people keep their account. So what is said here about suspended people who deleted theirs, and how long that is remembered, only matters for accounts deleted while it was on, or by hand.

As `removeAccount` in `sample/auth.ts`: leaves groups (passing on the role), deletes profile, photo, plans, memberships, messages, blocks, tokens, push tokens, meeting points they set; empties groups nobody is left in; fan-added concerts others need stay without the link; reports stay without the person's id.

In reports, the person's id and name are replaced at once, by a random label and "Deleted account". What they wrote there (profile text, group name, chat messages, also those that are only around someone else's reported message, a concert they added, and the details of reports they sent) is erased 60 days after the deletion, whether the report is open or closed. The number is `safety.keep_deleted_text_days` in `config/fanvoy.php`. An hourly job does it, so `php artisan schedule:run` must run every minute on the server. The report itself (type, reason, dates, decisions) and other people's words stay. A reported photo or video, with the still picture of the video, goes with the words of its author: the report then no longer names the files, and the cleanup removes them.
**Coming back.** Deleting the account and signing up again ends neither a suspension nor a block, and does not escape an open report. Only for people who were suspended, blocked by someone or had an open report at that moment, the server keeps a fingerprint (HMAC-SHA-256 with `SUSPENSION_KEY`) of the email address, written as sign-in writes it (trimmed, lower case), and of the id at Google and at Apple, with the date of the deletion, that of the suspension and the random label. The address and ids themselves are not kept.
- *Blocked:* the blocks are kept too, with the blocker, the deleted person's old id and their name from the moment of blocking. At a new sign-up, or a new Google or Apple link, that matches, they become blocks of that account, and the two leave any group they share. The blocker is told nothing, and can also end the block while the account is gone.
- *Reported:* a moderator can suspend the deleted person from the report. For a group that is whoever organized it when that report came in. That also suspends an account they have made since.
- *Suspended:* a new sign-up or link that matches is refused with `account_suspended`, without an end date. A moderator can allow a new account under "Suspended people", which is written in the log. That counts for all accounts that share a sign-in with this one; the page shows them as one person. It deletes the fingerprints, or keeps them for another 60 days when there are blocks to bring back.

- *Limits:* what is still running at the deletion goes on after a matching sign-up or link: the wait after `underage`, new groups, requests to join and added concerts of the last 24 hours, changed answers of the last 30 days, photos of the day and reports of the hour, and per group how often the person asked, was declined or was removed. For this the server keeps, under other fingerprints made with the same key, the kind of limit with its times or counts, and for groups the group's id. Each is erased when it ends, at the latest after 30 days, for groups when the concert is over. When nothing is running, nothing is kept.

Fingerprints of people who are not suspended, and their kept blocks, are erased 60 days after the deletion (`safety.keep_deleted_identity_days`, hourly job `safety:erase-fingerprints`). They stop counting on that day even when the job does not run. An address or id that the deleted account did not have is not recognized. A block or report made after the deletion does not bring a fingerprint back.

`SUSPENSION_KEY` is separate from `APP_KEY`, which may be changed. It must never change: old fingerprints would stop matching. When it is missing, someone suspended, blocked or reported, or with a limit still running, cannot delete the account, not even with `reason: 'underage'`, and once fingerprints exist nobody new can sign up (both `unknown`, with the reason in the server log), so that a suspension is never lost unnoticed.
A group's name counts as written by whoever was its organizer when it was reported.
