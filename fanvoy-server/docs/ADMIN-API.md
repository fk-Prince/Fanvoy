# Admin API v1

For the admin website (`../fanvoy-admin`). The types of every answer are in [`admin-api.ts`](admin-api.ts); copy that file. When this text and the types disagree, the types win.

## Basics

- Base path `/api/admin/v1`. JSON in and out, camelCase. Times are UTC: `2026-12-28T09:30:00.000Z`. Send `Accept: application/json`.
- **Only the website's server calls this API, never the browser.** There are no CORS headers. The website keeps the token in an httpOnly cookie of its own.
- `Authorization: Bearer <admin token>`. A token is valid for 12 hours and ends after 2 hours without use. A phone's token does not work here, and an admin's token does not work at `/api/v1`.
- Roles: `owner` can do everything. `moderator` can do everything except admins and invitations (`not_allowed`).
- "Nothing" is `204` without a body.
- Every answer has `Cache-Control: no-store`.

### The visitor's address

The website's server calls from one address, so without help all its visitors would share one limit. The website therefore sends two headers with **every** request:

```
X-Fanvoy-Site-Key: <ADMIN_SITE_KEY>
X-Fanvoy-Visitor: 203.0.113.7
```

`ADMIN_SITE_KEY` is a random text of at least 32 characters, the same in the `.env` of the server and of the website. When the key is missing, shorter or wrong, the visitor's address is ignored and the address of the connection counts. `X-Forwarded-For` is always ignored. The website must take the visitor's address from its own connection or from a proxy it trusts, never from what the browser says. The address is only used for limits and never stored.

### Errors

```json
{"error": {"code": "invalid", "fields": {"note": "too_short"}}}
```

| Status | Code | |
|---|---|---|
| 401 | `not_signed_in` | No token, an old one, or the admin was deactivated. Go to the sign-in page |
| 403 | `not_allowed` | Only for owners, or not for yourself |
| 404 | `not_found` | |
| 422 | `invalid` | `fields` has a code for each wrong field: `required`, `too_short`, `too_long`, `not_valid`, `taken`, `too_common` |
| 422 | `credentials_wrong` | |
| 429 | `too_many_attempts` | `retryAfter` in seconds |
| 409 | `too_late` | Someone else decided already, or it no longer applies. Nothing was changed |
| 409 | `changed` | It is not what the moderator saw. Nothing was changed: load it again |
| 500 | `unknown` | |

### Lists

`{"items": [], "page": 1, "pages": 1, "total": 0}` with `?page=` from 1 and 20 per page. A page after the last one has no items. An unknown filter, a search of more than 80 characters or text that is not UTF-8 is `invalid`.

### Actions

Every action takes a `note` of 3 to 500 characters and is written to the log. Nothing suspends a person by itself.

## Signing in

| | | |
|---|---|---|
| POST `/sign-in` public | `{email, password}` | `SignedIn` |
| POST `/sign-out` | | 204 |
| GET `/me` | | `Me` |
| PUT `/me/password` | `{currentPassword, newPassword}` | 204. Every other session of this admin ends, this one stays |

```json
{
  "token": "fva_5f0c…",
  "expiresAt": "2026-12-28T21:30:00.000Z",
  "admin": {"id": "0193f1c2-7a1e-7c55-9d5c-0b8a4f1e2d3c", "name": "Mo Derator", "email": "mo@example.com", "role": "owner"}
}
```

An unknown address, a wrong password and a deactivated admin all give `credentials_wrong`, after the same amount of work. Limits: 5 tries a minute for one address from one network, 20 a minute from one network, 20 in ten minutes for one address from everywhere together. The last one does not count for a network from which this admin signed in or signed up during the last 90 days, so that strangers cannot lock an admin out. That only works with the two headers above.

Passwords of admins have 12 to 72 **bytes**. They are never trimmed.

A forgotten password can only be replaced on the server: `php artisan fanvoy:reset-admin-password you@example.com`, or double-click `scripts\reset-admin-password.cmd`. Every session of that admin ends.

## Invitations

Nobody can sign up without one. An invitation is for one address, works once and lasts 7 days. Only a hash of its code is stored.

The link is `<ADMIN_SITE_URL>/sign-up#<code>`. **The code stands after `#`**: browsers do not send that part to any server, so it is not in access logs or in the address that other sites see. The page reads it in the browser, sends it to the website's server in the **body** of a POST, and removes it from the address bar.

| | | |
|---|---|---|
| GET `/invitations/{code}` public | | `OpenInvitation`, or `not_found` when it is wrong, used, withdrawn or too old |
| POST `/invitations/{code}/accept` public | `{name, password}` | `SignedIn`. The name has 1 to 80 characters |
| GET `/invitations` owner | | `List<Invitation>`, only those that can still be used |
| POST `/invitations` owner | `{email, role, note?}` | `NewInvitation`. Withdraws an earlier one for the same address. `fields.email` is `taken` when there is already an admin with it, also a deactivated one |
| DELETE `/invitations/{id}` owner | `{note?}` | 204 |

```json
{"role": "moderator", "email": "nia@example.com", "expiresAt": "2027-01-04T09:30:00.000Z"}
```
```json
{"id": "0193f1c2-…", "email": "nia@example.com", "role": "moderator", "expiresAt": "2027-01-04T09:30:00.000Z", "code": "9b1d…64 hex characters"}
```

The code is in the path of the first two addresses. Keep the access log of the server private, or leave `/api/admin/v1/invitations/` out of it.

The first owner has nobody to invite them. On the server: `php artisan fanvoy:invite-admin you@example.com`, or double-click `scripts\invite-admin.cmd`. Both print the link.

## Admins (owner)

| | | |
|---|---|---|
| GET `/admins` | | `List<AdminRow>` |
| POST `/admins/{id}/deactivate` | `{note}` | 204. All their sessions end at once and their open invitations are withdrawn. Yourself, or the last active owner: `not_allowed` |
| POST `/admins/{id}/activate` | `{note}` | 204. They sign in again with their old password |

```json
{"items": [{"id": "0193f1c2-…", "name": "Mo Derator", "email": "mo@example.com", "role": "owner", "createdAt": "2026-12-01T08:00:00.000Z", "lastSeenAt": "2026-12-28T09:29:00.000Z", "isActive": true}], "page": 1, "pages": 1, "total": 1}
```

## Overview

GET `/overview` → `Overview`. The numbers are at most a minute old; a decision made here refreshes them.

```json
{
  "counts": {"people": 1204, "newPeople7d": 58, "activePeople7d": 611, "suspended": 3, "concertsUpcoming": 87, "concertsUnderReview": 1, "concertsUnchecked": 12, "groupsActive": 140, "messages7d": 5321},
  "reports": {"received": 4, "reviewing": 1, "closed": 32, "oldestOpenAt": "2026-12-26T18:02:11.000Z"},
  "days": [{"date": "2026-11-29", "newPeople": 7, "newGroups": 3, "messages": 410, "reports": 1}],
  "latestReports": [{"type": "user", "id": "0193…", "name": "Ana", "status": "received", "total": 3, "people": 2, "reasons": ["scam", "spam"], "newestAt": "2026-12-28T09:12:00.000Z", "erasedOn": null}],
  "health": {"database": true, "live": true, "queue": {"waiting": 0, "failed": 0}, "scheduler": {"lastRunAt": "2026-12-28T09:29:00.000Z", "ok": true}, "storage": {"mode": "local", "ok": true, "waitingFiles": 0, "freeBytes": 48318382080}, "errors24h": 0}
}
```

GET `/health` → `Health`, the same object as above. It is at most ten seconds old. A part that cannot be read says so (`false`, `null`) and never makes the answer fail.

## Reports

| | | |
|---|---|---|
| GET `/reports?status=received\|reviewing\|closed&page=` | | `ReportList`. Without `status`: `received` |
| GET `/reports/{type}/{id}?page=` | | `ReportDetail`. Only what someone reported can be opened. The app itself is `/reports/app/all` |
| POST `/reports/{type}/{id}/{action}` | `ReportDecision` | 204 |
| GET `/report-media/{reportId}` | | The photo or video. `Range` works |
| GET `/report-media/{reportId}/still` | | The still picture of a video |

```json
{
  "type": "message", "id": "0193…", "name": "Ana", "status": "received",
  "people": [{"id": "0193…", "name": "Ana", "isDeleted": false, "isSuspended": false, "action": "suspend", "hasReports": true}],
  "photo": null,
  "actions": ["review", "close", "delete_message"],
  "decisions": [{"id": "0193…", "admin": {"id": "0193…", "name": "Mo Derator"}, "action": "review", "target": {"type": "message", "id": "0193…"}, "name": "Ana", "note": "Looking at it", "at": "2026-12-28T09:20:00.000Z", "hasReports": true}],
  "seenAt": "2026-12-28T09:12:00.000Z",
  "reports": {
    "items": [{
      "id": "0193…", "reason": "scam", "details": "Wants money first", "detailsErased": false, "status": "received",
      "createdAt": "2026-12-28T09:12:00.000Z", "erasedOn": null, "personId": "0193…",
      "evidence": {
        "isErased": false, "name": "Ana", "about": null, "age": null, "city": null, "country": null, "groupName": "Front row friends",
        "organizer": null, "members": null, "concert": null, "venue": null, "startsAt": null, "link": null,
        "messages": [{"from": "Ana", "text": "Pay me first", "at": "2026-12-28T09:10:00.000Z", "isReported": true, "media": "photo", "isErased": false}]
      },
      "evidenceUnreadable": false,
      "media": {"kind": "photo", "hasFile": true, "hasStill": false}
    }],
    "page": 1, "pages": 1, "total": 1
  }
}
```

- **`seenAt`** is the newest report the moderator saw. Send it back unchanged: `close` leaves reports that came in later open.
- **`personId`** is required to suspend, and must be the person whose name the moderator was shown. When that person no longer fits (they deleted the account meanwhile), the answer is `changed`. When they are suspended already: `too_late`.
- `suspend` is for an account, `suspend_deleted` for someone who deleted it (`isDeleted`).
- **Media** can be disturbing: load it only after a click. The answer is the bytes, or a `302` to an address that works for 10 minutes. Pass the `Range` header on, and do not send the `Authorization` header to the address of the 302.
- `photo` is an address on the server that works by itself for some days. Do not put it in logs.

## Concerts

| | | |
|---|---|---|
| GET `/concerts?q=&filter=waiting\|upcoming\|past\|cancelled\|all&page=` | | `List<ConcertItem>`. Without `filter`: `waiting` |
| GET `/concerts/{id}` | | `ConcertDetail` |
| POST `/concerts/{id}/{action}` | `ConcertDecision` | 204 |

`q` looks in the title, artists, venue and city. `waiting`: added by a fan and not checked, or under review; reported ones first. `cancelled` also has those removed as fake. `past` and `upcoming` do not have cancelled ones.

```json
{"id": "0193…", "name": "The Paper Comets", "artists": ["The Paper Comets"], "venue": "Harbor Hall", "city": "Lisbon", "country": "PT", "timeZone": "Europe/Lisbon", "startsAt": "2027-01-27T20:00:00.000Z", "endsAt": "2027-01-27T23:00:00.000Z", "status": "scheduled", "kind": "single", "isChecked": false, "isFromFan": true, "isUnderReview": false, "removedAt": null, "openReports": 1}
```

`GET /concerts/{id}` adds:

```json
{"latitude": 38.7223, "longitude": -9.1393, "officialUrl": "https://example.com/show", "officialUrlText": "https://example.com/show", "counts": {"plans": 12, "groups": 3, "reports": 1, "openReports": 1}, "actions": ["confirm", "clear", "remove", "postpone", "cancel"], "shown": "64 hex characters", "seenAt": "2026-12-28T09:12:00.000Z", "decisions": []}
```

`shown` stands for what the concert said when the moderator looked. When the fan changed it since, `confirm`, `clear` and `remove` answer `changed`.

## People

| | | |
|---|---|---|
| GET `/people?q=&status=all\|active\|suspended\|unfinished&page=` | | `List<PersonItem>`, newest first. `q` is a part of the name, or a whole email address |
| GET `/people/{id}` | | `PersonDetail` |
| POST `/people/{id}/suspend` | `{note}` | 204. They are signed out everywhere and leave their groups |
| POST `/people/{id}/lift` | `{note}` | 204 |
| GET `/suspended?page=&deleted=` | | `Suspended` |
| POST `/suspended/deleted/{label}/lift` | `{note}` | 204 |

```json
{"id": "0193…", "name": "Ana", "city": "Lisbon", "country": "PT", "joinedAt": "2026-12-01T08:00:00.000Z", "lastActiveAt": "2026-12-28T09:00:00.000Z", "status": "active", "openReports": 0}
```

`GET /people/{id}` adds:

```json
{
  "suspendedAt": null, "email": "ana@example.com", "signInMethods": ["password"], "verified": false, "photo": null, "bio": "Loud guitars",
  "groups": [{"id": "0193…", "name": "Front row friends", "status": "open", "concert": "The Paper Comets", "role": "organizer", "membership": "member", "joinedAt": "2026-12-20T10:00:00.000Z"}],
  "upcomingConcerts": [{"id": "0193…", "name": "The Paper Comets", "city": "Lisbon", "country": "PT", "startsAt": "2027-01-27T20:00:00.000Z", "timeZone": "Europe/Lisbon", "status": "scheduled"}],
  "counts": {"groups": 1, "plans": 1, "messages": 42},
  "reports": [], "decisions": [], "action": "suspend"
}
```

```json
{"people": {"items": [{"id": "0193…", "name": "Ben", "suspendedAt": "2026-12-27T12:00:00.000Z"}], "page": 1, "pages": 1, "total": 1}, "deleted": {"items": [{"label": "deleted-user-a1b2c3d4e5f6", "labels": ["deleted-user-a1b2c3d4e5f6"], "suspendedAt": "2026-12-20T12:00:00.000Z"}], "page": 1, "pages": 1, "total": 1}}
```

## Groups

| | | |
|---|---|---|
| GET `/groups?q=&status=all\|forming\|open\|full\|closed&page=` | | `List<GroupItem>`, newest first. `q` is a part of the name |
| GET `/groups/{id}` | | `GroupDetail` |

```json
{"id": "0193…", "name": "Front row friends", "status": "open", "concert": {"id": "0193…", "name": "The Paper Comets", "startsAt": "2027-01-27T20:00:00.000Z", "timeZone": "Europe/Lisbon"}, "members": 4, "maximumMembers": 6, "createdAt": "2026-12-20T10:00:00.000Z", "openReports": 0}
```

`GET /groups/{id}` has the same fields, but `members` is the list of people:

```json
{
  "members": [{"id": "0193…", "name": "Ana", "role": "organizer", "status": "member", "joinedAt": "2026-12-20T10:00:00.000Z", "isSuspended": false}],
  "memberCount": 4,
  "counts": {"messages": 310, "photos": 12, "videos": 2, "pins": 1},
  "reports": []
}
```

Say on this page: private chats cannot be read here. Only a message that someone reported can be seen, in its report.

## Log

GET `/log?admin=<id>&action=<action>&page=` → `Log`, newest first. The fields of a decision are in the example of a report.

```json
{"items": [], "page": 1, "pages": 1, "total": 0, "admins": [{"id": "0193…", "name": "Mo Derator"}], "actions": ["review", "close"]}
```

`admins` has everyone, also deactivated ones, and `actions` everything that can be filtered by. The address of an invitation is only shown to owners.

## What this API never gives

Birth dates (an age only in a report about age), passwords, tokens, sign-in codes, meeting points, the notes people send with a join request, and chat text or media that nobody reported. In a report about a message, up to three messages before and after it are shown, as they were on the older pages at `/admin`. Who reported something is never named, and no message is marked as theirs. `tests/Feature/AdminApi/PrivacyTest.php` checks all this for every GET address.
