# Design quality with Impeccable

Impeccable is an open-source design skill by Paul Bakaus (Apache 2.0): https://github.com/pbakaus/impeccable
Use it on every screen so that Fanvoy does not look like a generic AI-made app.

This page was written against version 4.13.21. If the current version differs, follow its own instructions for commands, and this page for what Fanvoy needs.

## Set up, once, in milestone 1

1. Check whether Impeccable is already installed in the project or for the user. If so, skip to step 3.
2. From the project root, run `npx impeccable install`, choosing this project only. It installs a skill and may offer a hook that checks edited files. Tell the owner what it adds and let them answer its questions. If the tool cannot be installed, say so and use "Without Impeccable" below.
3. Copy `assets/project/PRODUCT.md` and `assets/project/DESIGN.md` to the project root before running any Impeccable command. They tell it that this is a native app for both platforms and what the brand is. If either file already exists, merge the two instead of overwriting.
4. Ask the owner to reload the coding tool if the commands do not appear.

## For each screen

| Step | Command | Purpose |
|---|---|---|
| Before building | `/impeccable shape <screen>` | Plan the task, content and states |
| After building | `/impeccable critique <screen>` | Find weak hierarchy and generic patterns |
| Fix | the one or two commands it recommends, such as `layout`, `typeset`, `clarify` or `quieter` | Make specific repairs |
| Before the milestone ends | `/impeccable harden <flow>` | Errors, long text, translations, offline |
| Before the milestone ends | `/impeccable audit` | Accessibility, performance and platform fit |
| Last | `/impeccable polish <screen>` | Final pass |

Also use `onboard` for Welcome, profile setup and empty states. On Codex, commands start with `$` instead of `/`.

Work on one screen at a time. Fix every P0 and P1 finding before a milestone counts as done, and list anything left over for the owner.

## Limits to know

- Fanvoy is a native app. Impeccable's automatic slop detector and its `live` browser mode are made for web pages, so a clean result from the detector proves nothing here. Rely on `critique`, the native `audit` and real screenshots.
- Take screenshots from an Android emulator, an iOS simulator or a phone, not from a browser. Look at them in light mode, dark mode and large text.
- Skip `overdrive`, and use `bolder` only if the owner asks. People use this app to coordinate a trip, so clarity comes first.

## Who wins when instructions disagree

1. The safety rules in `SKILL.md`
2. Android and iOS platform behavior and accessibility
3. The Fanvoy brand in `design.md`
4. Impeccable's suggestions

Impeccable must not replace the name, logo, brand colors or facts. If it suggests that, decline and continue.

## What generic looks like in Fanvoy

Reject these even when nothing flags them:

- Every concert, group and setting in the same rounded card with a shadow. Use plain lists with dividers for things people scan, and save cards for things that stand apart.
- Cards inside cards.
- An icon in a tinted square above every heading.
- Pink on everything. If three things on a screen are pink, none of them is the main action.
- Gradients, glass blur and glowing shadows as decoration.
- Tiny capital-letter labels above headings.
- Big number tiles that nobody needs, such as "12 trips, 48 friends".
- Emoji used as icons.
- Empty states with a stock illustration and "Nothing here yet". Say what to do next.
- Copy like "Unlock unforgettable experiences". Say what the button does.
- The same screen with the same controls forced onto both platforms.

## What should make it feel like Fanvoy

- The concert leads: artist, city and date are the largest things on a concert page.
- Match reasons are written as short human sentences, not percentages or badges.
- The pick shape appears where it means something, such as a meeting point on the map, not as wallpaper.
- One memorable moment: being accepted into a group. Keep every other animation quiet.
- Plain, confident words that translate well.

## Without Impeccable

Check each screen against the two lists above, then answer these with a screenshot in front of you:

- Can a new user name the main action within three seconds?
- Is there one clear order of importance, made with size, weight and spacing before color?
- Is related content close together, and unrelated content clearly apart?
- Do loading, empty, error, offline and long-text versions look designed?
- Would a regular Android user and a regular iPhone user both feel at home?
- If the logo were hidden, would anything still say Fanvoy?

Fix every "no" and check again.
