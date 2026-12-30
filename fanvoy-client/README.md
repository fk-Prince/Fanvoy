# Fanvoy

Fanvoy helps concert fans find a small group for a show and plan the trip together. One Expo app for Android and iOS.

Without a server it is a demo: it runs on made-up concerts and people stored on the phone. "Use it with the server" below connects it to the real one. In the demo, no account, plan, group or message leaves the device. Only the map uses the internet: it loads map pictures from OpenStreetMap and sends the words of a place search, or the pinned spot, to Photon.

## Run it

You need Node 22.13 or newer.

```sh
npm install
npx expo start
```

Open it with **Expo Go for SDK 58**:

- **Android phone:** scan the QR code from Expo Go. The phone and computer must be on the same network.
- **Android emulator:** press `a`. The emulator needs about 8 GB of free disk space.
- **iPhone:** scan the QR code with the Camera app.

Expo Go shows its own icon and splash screen. The Fanvoy icon and splash screen only appear in a development or store build.

## Check it

```sh
npm run typecheck
npm run lint
npm test
```

## Use it with the server

The server is the separate project `fanvoy-server`. Its README says how to start it.

1. Start the server. Its window shows the lines for step 2.
2. Copy `.env.example` to `.env` in this folder, if there is no `.env` yet, and fill in its first three lines:

   ```sh
   EXPO_PUBLIC_API_URL=http://<computer address>:8000
   EXPO_PUBLIC_LIVE_URL=ws://<computer address>:8090
   EXPO_PUBLIC_LIVE_KEY=<REVERB_APP_KEY from the server's .env>
   ```

   Use the computer's address on your network, such as `192.168.1.20`. A phone can't reach `localhost`. None of these three is a secret: everyone who has the app can read them, so never put a real secret in a name that starts with `EXPO_PUBLIC_`.
3. Start again with `npx expo start -c`. A reload in the app is not enough.

Without `EXPO_PUBLIC_API_URL` the app is the demo again. The two `LIVE` lines are optional: without them, an open chat asks for new messages every 15 seconds.

- Outside development the app only accepts `https` and `wss` addresses, and stops at the start with anything else.
- Photos load from the address in `APP_URL` on the server, so that must be the computer's address too.
- People sign up with an email address, a password and a 6-digit code from an email. After that they log in with the address and password. "Signing up and logging in" below has the details. The Google and Apple buttons are hidden, because their sign-in on the phone is not set up yet.
- Notifications need an Expo project ("Make builds" below) and, on Android, a development build instead of Expo Go. Until then the app never asks for permission, and the Notifications page says that this version doesn't receive any.
- The identity check says "Not available yet" until the server has a provider.
- A chat shows its newest 200 messages. The list of pinned messages also shows older ones.

## Try the main flow

This is the demo without a server.

1. On Welcome, create an account, log in, or browse without an account. Any email address and any password work, because it is simulated. Don't type a password you really use.
2. Open a concert and choose "I'm going".
3. Set up a profile if asked, then fill in the plan.
4. Ask to join a group. A made-up organizer answers after about 4 seconds.
5. Open the chat and send a message, a photo or a video. Press and hold a message to react to it or pin it.
6. Set a meeting point from the chat. "Choose on the map" adds a pin: search, or tap the map and drag.
7. Profile → Safety and settings → Theme switches between light, dark and the phone's own setting.

Profile → Safety and settings → Demo tools can fail requests, slow them down, send a join request to your own group, or reset everything.

## Where things are

| Folder | Holds |
|---|---|
| `src/app` | Routes only |
| `src/features` | Screens, by topic |
| `src/components/ui` | Shared controls |
| `src/hooks/queries.ts` | Every read and write a screen can make |
| `src/services/types.ts` | The service interfaces |
| `src/services/sample` | The sample-data implementation |
| `src/services/api` | The implementation for the server |
| `src/domain` | Matching, group rules, money and time |
| `src/config` | App name, identifier, links, matching weights and limits |
| `src/i18n/locales` | All visible text |
| `docs/spec` | The build instructions |

`src/services/index.ts` picks the sample data or the server. Screens do not know which one it is. The server's side of the agreement is `docs/API.md` in its project. The age steps and other limits in `src/config` are also in its `config/fanvoy.php`: change both. The same goes for the chat's emojis and limits, which are in `src/domain/models.ts` and `src/services/types.ts`.

After updating `leaflet`, run `node scripts/build-map-assets.mjs` to rebuild the map page.

To rename the app, edit `src/config/app.json`. Addresses, links and switches are in `.env`, which `.env.example` explains.

## Make builds

Nothing has been built yet, and there is no Expo project, store account or signing key. `eas.json` has three kinds of build:

| Profile | For | Its settings |
|---|---|---|
| `development` | Trying notifications and other things Expo Go can't do | Anything goes |
| `preview` | Showing the app to a few people | May be the demo. A server must use `https` and `wss` |
| `production` | The stores | Everything must be real |

Before the first build:

1. Confirm `name` and `identifier` in `src/config/app.json`. The identifier can hardly be changed after the first upload to a store.
2. Make an Expo account, then run `npx eas-cli@latest login` and `npx eas-cli@latest init`. Put the project id it shows in `easProjectId` in `src/config/app.json`. It is not a secret.
3. On expo.dev, open "Environment variables" of the project. Set every name from `.env.example` for each environment you use, with the visibility "plain text". `.env` stays on this computer and is never used for these builds.
4. For notifications on Android, add the file from Firebase there as `GOOGLE_SERVICES_JSON`, a secret file.
5. For a development build, first run `npx @expo/agent-cli install expo-dev-client`.

Then: `npx eas-cli@latest build --profile production --platform android` (or `ios`).

- A build stops with a list of what is wrong when it would be the demo by mistake, has an address without encryption, an `example.com` link, no live key or the test name for the maps. The rules are in `app.config.ts`. A preview only has to have complete settings and encrypted addresses.
- Expo counts the build numbers. The version people see is `version` in `src/config/app.json`: raise it for each release.
- `eas submit` puts an Android build in the internal test track as a draft. Nobody gets it until you release it in the Play Console.
- The iPhone version also runs on iPads, so Apple wants pictures of it on an iPad and tests it there.

## When a screen fails

`src/components/CrashScreen.tsx` takes the place of a screen that stops with an error, with a button to try again. The tabs and the way back stay. Errors are not sent anywhere: error monitoring is still to be chosen.

## Signing up and logging in

- **Password rule:** 8 to 72 bytes in UTF-8, any characters, never trimmed. The phone checks the length (`src/domain/password.ts`). The server decides, and also refuses common passwords and the person's own address.
- **Forgot password** asks for a code from an email and a new password. It signs out every other phone, and so does changing the password in Settings.
- **An account without a password**, made with Google, Apple or the older sign-in by code, sees "Set a password" in Settings. Signing up again with the same address also gives it one.
- **The password is kept nowhere.** It is only in the memory of the open page: while signing up until the code is sent along, otherwise until the server answers and lets the person in. It is not in storage, in an address or in the cache of React Query (`useSecretChange` in `src/hooks/queries.ts`). If the phone closes the app while someone reads the email, they start again.
- **Password managers** fill in and suggest passwords. For iPhones to save one for Fanvoy, the app needs a website that names it (associated domains). That has to wait for the final name and domain.

## The group chat

- **Reactions:** press and hold a message and choose one of six emojis. Everyone has one reaction per message, also on their own messages. Tapping the reactions shows who reacted.
- **Pinned messages:** any member can pin or unpin a message for the whole group, up to 20. A bar at the top of the chat opens the list.
- **Photos and videos:** chosen in the phone's own picker, so the app needs no permission for the camera or microphone. You can choose up to 5 at a time. Each becomes its own message, and the text goes with the first. A video can be up to 50 MB.
- Reactions and pins never count as unread messages.
- Someone who blocked you, or whom you blocked, disappears from the chat with their messages, pins, photos and reactions.
- After a concert is cancelled the chat can only be read.

With the server, photos are made smaller on the phone first (longest side 1600), which also removes where they were taken. In the demo they are only shown on this phone.

## Deleting accounts is switched off

By the owner's choice, people cannot delete their own account. Settings has no row for it, and a suspended person is not offered it. The code and its tests are still there. Someone who changes their birth date to one under 18 is still removed.

To switch it on, change both projects:

1. Here: `EXPO_PUBLIC_ACCOUNT_DELETION=true` in `.env`. Start again with `npx expo start -c`. Phones that have the app need a new build or update.
2. In `fanvoy-server`: `ACCOUNT_DELETION=true` in `.env`. Then restart the server.

With only the first, the app offers a deletion that the server refuses. The demo needs only the first.

## Concerts that fans add

Signed-in fans can add a concert that is missing. Everyone sees it at once. The limits are in `src/config/concerts.ts`.

- It is labeled "Added by a fan, not checked yet" until someone from Fanvoy confirms it (`checked` on the concert). The demo has no screen for confirming: that belongs to the real backend.
- A secure (`https`) link to the official page is required. The app does not open or check it. The concert page shows which site it goes to.
- The same artist on the same date in the same city, or within 50 km, counts as the same concert. The existing one is shown instead.
- One person can add 3 new concerts in 24 hours.
- Anyone else who is signed in can report it. After reports from 3 different people it leaves the list, and nobody can join until it is checked. The fan who added it does not count.
- The fan who added it can edit it until someone else has a plan, a request or a place in a group for it.

Assumptions:

- The map pin decides the time zone. Close to a border it can be the neighbor's.
- Nobody is asked for the end, so a concert is taken to last 3 hours.
- A concert can be at most 2 years away. Fans add single concerts, not festivals.
- Nobody can see who added a concert. When an account is deleted, the concerts nobody else needs go with it, and the others lose the link to the person.
- Real dates do not move forward each day like the sample concerts do.

## Before any store release

- **Decide about account deletion.** Apple and Google Play require that people who can create an account in an app can also delete it in the app. It is switched off now, so expect both stores to refuse the app. See "Deleting accounts is switched off" above, and "App stores" in `docs/GOING-LIVE.md` of the server.
- Someone must confirm fan-added concerts and answer the reports about them.
- The name has had no trademark check, and a sports travel app called FanVoyage is very similar.
- The identifier `app.fanvoy.mobile` in `src/config/app.json` and the links in `.env` are placeholders.
- Terms and privacy pages do not exist yet. The privacy page must name the two map services above.
- The map stays free, by the owner's choice: OpenStreetMap pictures and the Photon search, with no key or account. Both are run for light use and can slow down or block a very busy app. If that happens, move to another free service or host the map yourself, and change the `EXPO_PUBLIC_MAP_` lines in `.env`.
- `EXPO_PUBLIC_MAP_CLIENT` in that file is the name the app gives to those services. Replace the neutral demo name with the real one: apps that do not name themselves are blocked.

## Assumptions

- Milestones 2 to 5 were built in parallel at the owner's request and checked in order.
- Conversions use fixed demo rates dated 1 December 2026, and are used only to compare budgets.
- Gender is optional, is never shown to others, and is used only for "same gender only" rooms.
- A meeting point pin is chosen by hand. The app never reads the phone's location, and only members see the pin.
- Two sample meeting points are pinned at the city's coordinates, because the venues are invented.
- A postponed concert can still be joined. A cancelled or past one cannot.
- Welcome opens first until someone signs in or chooses to browse. A link to a concert or group skips it. Resetting the demo or deleting an account brings it back.
- Sample concert dates move forward each day, so the demo always has upcoming shows.
