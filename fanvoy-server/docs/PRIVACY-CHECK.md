# Privacy check

Every endpoint of `API.md`, read against the routes, rules and views in the code on 27 December 2026. The rows and notes about account deletion, reactions, pins, photos and videos (notes I to K) were added on 28 December 2026, by reading the code. Repeat this when an endpoint or a view changes.
Gaps marked **tried** were reproduced with real requests in a throwaway test; the others were found by reading. The admin pages are not part of this check.

**Who:** *public* = anyone · *account* = signed in and not suspended · *profile* = account with a finished profile. Checked by `RequireAccount` and `RequireProfile`.

**What one person sees of another** always comes from `PublicUserView`:

- *Card*: id, display name, photo address (if shown).
- *Public profile*: card, home city and country (if shown), languages, bio, concert style, verification, favorite artist names (if shown).
- Never: email, birth date, age, gender, settings, plan.

## Endpoints

| Endpoint | Who may call it | Personal data in the answer |
|---|---|---|
| POST `/auth/email-code` | public, limited per network and address | A random challenge, nothing about a person. Same answer for known, unknown and suspended addresses. Over the limit, the seconds to wait: these show that a code was asked for recently, not whether there is an account |
| POST `/auth/sign-in` | public, limited per network | `email_code_required` for an address Google cannot vouch for, the same with and without an account. `credentials_wrong` for an unknown address, an account without a password and a wrong password, after the same work and with the same limits. Otherwise own token, id, sign-in method, whether a profile exists. Suspended: only that. While account deletion is on, also a 15-minute token that can do nothing but delete the account. All of this only after a correct password or provider sign-in |
| POST `/auth/sign-up` | public, with a code from an email to the address, limited per network | Own token, id, sign-in method, whether a profile exists. `account_exists` when the address has an account with a password. All of this only after a correct code |
| POST `/auth/password/reset` | public, with a code from an email to the address, limited per network | As `/auth/sign-up`, or `no_account`. Only after a correct code |
| PUT `/auth/password` | account, only itself, with the current password if there is one | None |
| GET `/auth/methods` | public | None |
| GET `/auth/session` | account | Own id, sign-in method, whether a profile and a password exist |
| GET `/auth/sessions` | account, only itself | Own phones: the name each gave, when it signed in and was last used. No IP address or place |
| DELETE `/auth/sessions` | account, only itself | None |
| POST `/auth/sign-out` | account | None |
| DELETE `/auth/account` | account, only itself, and only with the reason `underage` while deletion is off (note I). Suspended: nobody while it is off, otherwise with the deletion token | None. Reports: see gap 7. Suspended: see note E |
| GET, PUT `/profile` | account, only itself | Own full profile with birth date and gender. No email |
| POST `/profile/photo` | account, only itself | Address of own photo |
| DELETE `/profile/photo` | account, only itself | None |
| GET `/users/{id}` | profile. `not_found` for a block either way, suspended, no profile | Public profile |
| GET `/artists` | public | None. Names that only come from unchecked or removed concerts are left out |
| POST `/profile/verification` | profile, only itself | Address of the provider's page |
| GET `/concerts`, `/concerts/{id}` | public | No people, only two counts (gap 6). `addedByMe` only for the fan who added it |
| GET `/concerts/places` | public | None |
| POST `/concerts` | profile | As `/concerts/{id}` |
| PUT `/concerts/{id}` | profile, only the fan who added it | As `/concerts/{id}` |
| GET, PUT `/concerts/{id}/plan` | profile, only own plan | Own plan: budget, travel city, room choice, age limits |
| DELETE `/concerts/{id}/plan` | profile, only own plan | None |
| GET `/trips` | profile, only own trips | Own plans; own and asked groups as `/groups/{id}`, without groups hidden by a block |
| GET `/concerts/{id}/suggestions` | profile with an active plan | Public profile of members of at most 50 groups, a score, up to three reasons that repeat the viewer's own answers (gaps 1 and 2) |
| POST `/concerts/{id}/groups` | profile with an active plan | As `/groups/{id}` |
| GET `/groups/{id}` | profile. `not_found` when a block either way with any member, or an age limit, hides it | Public profile of every member and when they joined (gap 5). Meeting point: members only. Requests with note and public profile: organizer only |
| PUT `/groups/{id}` | organizer | As `/groups/{id}` |
| POST `/groups/{id}/request` | profile with an active plan | As `/groups/{id}` (gap 1) |
| DELETE `/groups/{id}/request` | the person who asked | As `/groups/{id}`, or `null` when a block hides the group |
| POST `/groups/{id}/requests/{membershipId}` | organizer | As `/groups/{id}`. `blocked` for both a block and an age limit |
| POST `/groups/{id}/leave` | member | None |
| DELETE `/groups/{id}/members/{userId}` | organizer | As `/groups/{id}` |
| POST `/groups/{id}/organizer` | organizer | As `/groups/{id}` |
| GET `/chats` | profile, only own groups | Last message with the card of its sender, without blocked senders |
| GET `/groups/{id}/messages` | member right now | Messages with the card of each sender, without blocked senders (note A). With each: the id, name and emoji of everyone who reacted, without blocked people, and addresses of its photo or video that work only for this viewer (note J) |
| POST `/groups/{id}/messages`, `/groups/{id}/media` | member right now | Own message |
| PUT `/groups/{id}/messages/{message}/reaction`, `…/pin` | member right now. `not_found` for a message of another group or of someone in a block with the viewer | That message, as in the list (note K) |
| GET `/groups/{id}/pinned` | member right now | Pinned messages, as in the list, without blocked senders. Not who pinned them (note K) |
| POST `/groups/{id}/read` | member right now | None |
| PUT `/groups/{id}/meeting-point` | member right now | The meeting point and the id of who set it |
| DELETE `/groups/{id}/meeting-point` | member right now | None |
| GET `/blocks` | profile, only own blocks | Id and the name from the moment of blocking, or a neutral label. Never a photo. Someone who deleted the account stays listed for up to 60 days, longer while suspended (note E) |
| PUT, DELETE `/blocks/{userId}` | profile | None. Same answer for hidden and unknown ids |
| POST `/reports` | profile. A message only by someone who could read it | None. Same answer for hidden and unknown ids |
| GET, PUT `/settings` | account, only itself | Own settings |
| PUT `/push-tokens` | account | None |
| POST `/broadcasting/auth` | account, only the own channel | None. Events carry topics, no content |

In the code but not in the tables of `API.md`:

| Endpoint | Who may call it | Personal data in the answer |
|---|---|---|
| GET `/photos/{user}/{version}` | anyone with the signed address, up to 7 days | The photo. Stops when it is replaced, removed or hidden, or its owner is suspended (note B) |
| GET `/media/{message}/{viewer}/{file}` | whoever has the signed address, up to 2 days, and only while the person it was made for is a member of the group, not suspended and not in a block with the sender | The photo, the video or its still picture (note J) |
| POST `/identity/webhook` | the identity provider; its adapter must check the sender | None |

## Gaps

Most serious first. All of them were fixed afterwards, as far as described under *Now*.

1. **Fixed, down to a step of ages.** **Exact age can be worked out (tried).** Someone changes the age limits of their own plan and looks at the suggestions again. For a group of one, 7 changes gave the exact age. `POST /groups/{id}/request` also gives it away: `not_found` for a group that `GET /groups/{id}` just showed can hardly mean anything but an age limit. The same rules are in the app. Possible answers: a smallest width for the age range (such as 10 years) together with few changes a day.
   *Now:* age limits come in fixed steps, so trying every range there is tells one of these at best: 18–24, 25–29, 30–34 and so on to 95–99 (tested for every age with every possible range). Limits can change 3 times a day and 4 times in 30 days over all concerts. Groups that do not fit by age are `not_found` everywhere.
   *Still possible:* finding that step of five years (seven for 18–24). Four or five tries are enough for that, so within a day or two. Someone who looks every day for years could notice the birthday on which a member moves to the next step. A group that is `not_found` while its known members still have a profile hints at an age limit.
   *Second check:* the same was possible by changing one's **birth date** (tried), which was not counted. Now once a day and twice in 30 days. In a group with others, a date that changes the age is refused, always with the same answer, so nobody can join with one age and then change it, or read the others' limits from the refusal. Open requests that no longer fit are cancelled.
2. **Budget fixed, down to a step; gender only made slow.** **Gender and budget can be worked out (tried).** For a member who needs a room, changing one's own gender with "same gender only" shows or hides the group, which tells the member's gender. The score peaks near a member's budget: with six tries, 40,000 scored highest for a real 43,210. Possible answers: few changes of gender and budget a day, and a rough score (such as steps of 10) for others' groups.
   *Now:* budgets are compared in steps, each about 1.5 times the one before, taken in the member's own currency. Trying amounts in many currencies tells the step at best, such as "330 to 470 euros" (tested with 60 amounts in 6 currencies). Scores come in steps of 10, and the order within a step uses only free places and the group's age. Budget can change 3 times a day and 6 times in 30 days, the room choice 5 and 15 times, gender 2 and 3 times.
   *Still possible:* finding that step. And asking for "same gender only" shows groups where someone who shares a room has one's own stated gender. That is what the choice is for, and one try with a false answer uses it.
   **Ticket section and travel city (tried, second check).** The reasons "same section" and "same city" confirmed a guess about one certain member.
   *Now:* the section counts only when at least two members of a group of three or more share it. In every other case the answer is the same as for an open question, also in the score. A travel city or country counts only when it is the home city or country on the member's public profile. Each can change 3 times a day and 6 times in 30 days.
   *Still possible:* learning that two of the members sit in a section, though not which two. In a group where someone has a second account with the right guess, it confirms the guess for one of the others. And the reason "same city" tells that a member whose profile says Lisbon also travels from there.
3. **Fixed.** **Blocking back shows someone who is hidden (tried).** A person who was blocked can block the other by id. `GET /blocks` then lists the current name and photo of someone `GET /users/{id}` calls `not_found`. Possible answer: leave out the photo and keep the name from the moment of blocking.
   *Now:* the list never has a photo, and every name in it is the one from the moment of blocking, or a neutral label when the person was already hidden.
4. **Fixed.** **Blocking and reporting tell whether a hidden person exists (tried).** They give 204 for someone who blocked the viewer, and by reading also for someone suspended, but `not_found` for an unknown id. Compared with `GET /users/{id}`, that shows somebody is hiding. Needs the id. Reporting after a block must keep working, so the answer could be 204 for every well-formed id.
   *Now:* 204 for every well-formed id of a person, group or message. A block of an unknown id is listed like one of a hidden person.
5. **Fixed.** **Suspended members stay visible in groups (tried).** `GET /users/{id}` hides them, but `GET /groups/{id}` and suggestions still give their name and bio.
   *Now:* they keep their place as "Fanvoy member" without anything else about them. Their id stays, because the organizer needs it to remove them. Their earlier chat messages stay, with the same neutral name and no photo.
6. **The number of open groups includes hidden ones (tried).** A concert says "1 open group" while the only group is hidden by a block, an age limit or a room choice.
   *Now:* it counts only groups the person may open, in the same single query for a whole list. Guests get `null`, or signing out would show the difference.
   *Still possible:* a second account, or a friend's, sees another number. A group that is counted but not suggested does not fit by room.
7. **Fixed.** **Reports keep text of deleted people (bio tried, messages by reading).** After an account is deleted, a report about the person keeps the bio, which may hold a phone number. A report about a message keeps the author's name and the messages around it, also other people's. `API.md` promises only that the id goes. The owner should decide how long this is needed and say so in the privacy notice.
   *Now:* the owner decided on 60 days. Names and ids go at once from all evidence, the words 60 days after the deletion. The privacy notice must say this number. What other people wrote about the person stays.

## Notes for the owner

- **A.** A new member can read what was written in the chat before they joined.
- **B.** A photo address that was already handed out works until it runs out, also for someone blocked since then.
- **C.** Suggestions treat a hidden home city or hidden favorite artists as not answered, so neither reasons nor score show them. The city someone travels from is hidden along with the home city, because the plan form fills in the home city, and also when it is another city than the one on the profile.
- **D.** Logs: the calls found in the code write error kinds, status codes and SQL without values. No real log file was read.
- **E.** Someone who deletes the account while suspended, blocked by someone or with an open report leaves one-way fingerprints of the email address and of the Google and Apple ids, the date of the deletion and of the suspension, and a random label. Without them, deleting and signing up again would end every block and escape a suspension. Nobody can read an address from them, but whoever has the database **and** `SUSPENSION_KEY` can test whether a known address is in it, so they still count as personal data.
  - *How long:* 60 days after the deletion. For suspended people until a moderator allows a new account; no end date is decided for that yet. The question does not come up while account deletion is off, because suspended people then keep their account, unless one is deleted by hand (note I).
  - *Blocks* against the deleted person are kept for the same time, with the old id and the name from the moment of blocking, because the blocker still sees both in the list. So this name outlives the account.
  - *Coming back:* the fingerprint is then linked to the new account until it is erased. A moderator can suspend a deleted person from a report, and that reaches the new account. The report page does not show that account.
  - People with no suspension, block or open report leave nothing. The privacy notice must mention all this.
- **F.** Limits remember a network or an email address only as a keyed hash (HMAC with `APP_KEY`), for a day at most. Expired ones are removed every hour, those of a deleted account at once, except where the cache is not the database.
- **G.** After an answer under 18, the account keeps only the time until which a profile is refused, not the date. An account without a profile is deleted 30 days after the last sign-in. A pending identity check keeps the birth date it was started with until it is decided.
- **H.** Limits that are still running when someone deletes the account are kept, so that signing up again does not start them anew: the wait after an answer under 18, the times of what counts per day or per 30 days (such as "changed gender", never the answer itself), and per group how often they asked and were declined or removed, with the group's id. They are stored in `kept_limits` under one-way fingerprints of the email address and of the Google and Apple ids (`SUSPENSION_KEY`), which differ from those of note E. They still count as personal data, and someone with the database and the key could see which groups a known address asked. Each is erased when it ends: after 30 days at most, for groups when the concert is over. When nothing is running, nothing is kept. The privacy notice must mention this.
- **I.** Account deletion is switched off by the owner's choice (`ACCOUNT_DELETION`, see "Deleting an account" in `API.md`). So nobody can erase their own data in the app, and a request has to be handled by hand, see section 9 of `GOING-LIVE.md`. This conflicts with the rules of both app stores and probably with the right to erasure in laws such as the GDPR. Two ways stay open: the app removes someone who enters a birth date under 18, and accounts without a finished profile go after 30 days. The server cannot check the first one, so someone who knows how can use it to delete their account. Signing up again with the same email, Google or Apple sign-in works, but any birth date is refused for 24 hours, as after a first profile under 18. For that the server keeps the end of the wait under fingerprints (note H), so every removal for this reason leaves a trace for 24 hours. With another sign-in there is no wait. Limits, blocks and open reports follow them as in notes E and H. If `SUSPENSION_KEY` is missing, the removal goes ahead without this wait, and the server log says so. A suspended person cannot use it.
- **J.** Photos and videos in chats:
  - *Where:* files with random names in `storage/app/private/chat` on the server. They are not encrypted there, so whoever can read the disk or a backup can open them. A web address of this server never shows the name of the file.
  - *With Supabase on* (off by default), these files and profile photos move about a minute later to a private bucket in the owner's Supabase project, and are deleted here. Supabase and whoever has its key can open them. This server still checks each request as before, and then sends the phone or a moderator's browser to an address at Supabase. That address shows the random name of the file, not whose it is. It works for ten minutes for anyone who has it, also when the viewer is blocked or leaves the group in that time. Supabase sees the network address of whoever opens it. Deleting removes the file here at once and there within moments, or up to a day or so later when Supabase does not answer. That only holds while versions of files ("object versioning") are off for the bucket. This server cannot see whether they are. The server moves nothing to a bucket that is public.
  - *Who can open them:* members of the group right now, also those who joined later. The address names the person it was made for, and the server looks again at each request whether that person is still a member, not suspended and not in a block with the sender. If someone passes their address on, others can open it for up to two days, as long as the person it was made for may. What a phone has already loaded can stay on that phone, also after a block or after leaving.
  - *Hidden data in photos:* gone. The server makes a new picture from the pixels.
  - *Hidden data in videos:* the server blanks everything that is not needed to play it: place, phone model, time of recording, and tracks such as the route of the camera. The picture and the sound themselves are not changed or looked at, so a face, a voice, a street sign or a ticket stays. A video it does not understand is refused.
  - *Reported ones* stay with the report, also when the message is gone. So does the still picture of a reported video, because the sender's app chooses it and it can show something else. Moderators open both on the pages at `/admin`. There is no copy: a file goes when neither a message nor a report names it any more. When the sender's account is deleted, the report lets go of its files 60 days later.
  - *How long:* chats of past concerts and their photos and videos are never deleted automatically. The owner has not decided yet how long to keep them.
- **K.** Everyone in the chat sees who reacted with what, except people in a block with that person. A suspended person's reaction has the neutral name. Who pinned a message is stored but not told to anyone. The limit of 20 pins counts for the whole group, so `too_many_pins` with fewer than 20 in view tells that a pinned message is hidden from the viewer. Reactions and pins send no notification.
- **L.** Passwords are stored only as a bcrypt hash in `users.password`, and no answer, log or email holds the password or the hash. The row and the hash go together when the account is deleted. Whoever holds a stolen copy of the database can still try to guess weak ones, which is why common passwords are refused. Someone with an unlocked phone of a person who signed in with Google or Apple can set a first password there; the owner gets an email about it. A reset signs out every phone, but a Google or Apple account that is linked stays linked.
