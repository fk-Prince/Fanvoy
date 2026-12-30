---
name: fanvoy-app
description: Use when building, extending, fixing or planning Fanvoy, the worldwide Expo app for Android and iOS that groups concert fans and plans their trip, hotel and shared costs.
---

# Build Fanvoy

Fanvoy (fan + convoy) is one Expo app for Android and iOS. Fans say which concert they are going to, get matched into a small group, and plan the trip together: travel, hotel, shared costs, the show and getting home.

What sets it apart is the combination of group matching, a shared hotel, cost splitting and replanning when someone cancels. Finding a buddy alone is not unique.

## Read the right file first

| Before working on | Read |
|---|---|
| Any screen or navigation | `references/screens.md` |
| Data, matching, groups or sample data | `references/data-and-matching.md` |
| Hotels, costs, cancellations, or stages 3 and 4 | `references/trip-planning.md` |
| Anything visible | `references/design.md`, then `references/design-quality.md` |

Images are in `assets/`. Use them as they are; never redraw the logo.

## How to work

1. Look at the existing project before changing it. If there is none, start at milestone 1.
2. Build one milestone at a time, in order. Do not start the next until the current one meets its "done when" line.
3. After each milestone, run the type check, linter and tests, start the app, and say what works, what does not, and how to try it.
4. Design every screen with Impeccable, following `references/design-quality.md`. A screen that works but looks generic is not finished.
5. Never claim something works on a platform you did not run it on. Say "not tested on iOS" when that is true.
6. Check the current official docs before choosing a package version or using a platform API. Use the installer that Expo recommends so versions match the SDK.
7. If a detail is missing, pick the simplest option that fits these files, note it under "Assumptions" in the project README, and continue. Ask only when the choice is costly to undo or affects safety, money or privacy.

## Technology

- Expo with React Native and strict TypeScript, one codebase for both platforms
- Expo Router for navigation
- A server-state library for loading and caching, and small local state for the rest
- Schema validation on every form and every API response
- Secure device storage for login tokens, never plain storage
- A translation library from the first screen, with English as the first language
- Unit tests for matching, cost splitting and permissions; component tests for the main flow

**Data access:** screens never read sample data directly. Put every read and write behind service interfaces with two implementations: sample data now, real API later. Switching must not require changing a screen.

**Backend, from milestone 6:** the default is NestJS with PostgreSQL, because it shares TypeScript with the app. Confirm with the owner before starting it, since Laravel is also an option.

## Milestones

### 1. Foundation
Create the project, navigation, theme, translations, service interfaces, sample data, and the app icon and splash screen. Set up Impeccable and copy `PRODUCT.md` and `DESIGN.md` from `assets/project/` to the project root.
**Done when** the app opens on Android with the right icon and moves between empty tabs, the iOS configuration is complete, and the design setup is in place or its failure is reported.

### 2. Concerts
Concert list, search, filters and concert page.
**Done when** a user can find a concert by artist, city or date and see it in the venue's local time.

### 3. Profile and plan
Welcome, profile setup, "I'm going" and the plan form, with simulated sign-in.
**Done when** a new user can set up a profile, join a concert and edit or withdraw their plan, and it survives an app restart.

### 4. Matching and groups
Suggested groups with reasons, creating a group, asking to join, accepting, declining and leaving.
**Done when** the matching tests pass and a user can go from a concert to being a group member.

### 5. Chat and safety
Group chat, pinned meeting point, report, block, privacy settings and account deletion.
**Done when** the whole main flow works with sample data, and a blocked person disappears from matches, groups and chat.

**Stop here and hand the owner a demo. Stage 1 must be approved before milestone 6.**

### 6. Real backend
Accounts, database, live chat, push notifications, moderation tools and age or identity verification through a specialist provider.
**Done when** two people on different phones can complete the main flow, and the server enforces every permission.

### 7. Trip planning
Hotels, votes, cost splitting, room assignment, waitlist and replanning.
**Done when** the cost tests pass and a cancellation produces a correct new plan that the group must confirm.

### 8. At and after the concert
Opt-in group map, offline plan, SOS, home check, shared album, trust score and suggestions. Leave phone-to-phone Bluetooth messaging out unless the owner asks for it.

**Every milestone with screens** also needs a design critique and a native audit with no P0 or P1 findings left, checked on real screenshots in light mode, dark mode and large text.

## Safety rules that code must enforce

- The app is for adults, 18 and over. Ask for a birth date and never show it to other users.
- Groups are the default. Do not add one-on-one matching or private messages to strangers.
- Show other users a city, never an address or exact location.
- Hotel and meeting details are visible only to confirmed members.
- Room sharing requires both people to be verified and to agree. A private room is always possible.
- Location sharing is off by default, limited to the group, clearly shown while on, and ends automatically.
- Report and block are reachable from every profile, group and chat message.
- Blocking works both ways and takes effect immediately.
- No ticket sales between users.
- The app records who paid but does not hold or move money.
- Simulated verification must be labeled as a demo. Never show a real "verified" badge that nothing checked.
- With a backend, the server enforces every rule above. Hiding a button is not enough.

## Worldwide rules

- Store times in UTC with the venue's time zone name. Show venue time, and the user's time when it differs.
- Store money as whole minor units with a currency code. Handle currencies with no decimals. Show the original amount beside any conversion and label the conversion as an estimate.
- Keep all visible text in translation files. Allow for long words, large text sizes and right-to-left layouts.
- Do not assume a first and last name, a postcode or a national phone format.

## Android and iOS

- Support the system back gesture and button on Android and the edge swipe on iOS.
- Respect safe areas, notches, the keyboard and larger text sizes on both.
- Ask for a permission only when the user starts a feature that needs it, explain why first, and keep the app usable if they refuse.
- If Google sign-in is offered, check Apple's current rule on also offering Sign in with Apple.
- Check both stores' current rules on user content, account deletion and privacy details before release.

## Do not

- Put secrets or API keys in the app or repository.
- Use real artists' photos, logos or real people in sample data.
- Scrape booking, ticket or social sites.
- Copy another app's design.
- Show made-up user counts, reviews or prices as if they were real.
- Publish to a store, buy a service or send messages to real people without the owner's approval.

## Tell the owner

The name has not had a trademark check, and a sports travel app called FanVoyage is very similar. Keep the name, app identifier and links in one configuration place so that a rename is easy. Do not submit to a store until the owner confirms the name and app identifier.
