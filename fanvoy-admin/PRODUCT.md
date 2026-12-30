# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Nuxt 4 with strict TypeScript and Tailwind 4, chosen by the owner. The browser talks only to Nuxt's own server, which talks to the Fanvoy server (Laravel).

## Users

One to three people who look after Fanvoy: the owner, who does not write code, and perhaps one or two moderators. They sit at a laptop once or twice a day, and sometimes check from a phone when something is urgent. They are not trained moderators, they read English as a second language, and what they read here can be unpleasant.

## Product Purpose

Follow how Fanvoy is doing, and decide what happens when somebody reports a person, a message, a group or a concert. Success means nothing urgent waits unseen, every decision has a written reason, and nobody is suspended by a machine.

## Positioning

A person decides. Fanvoy never suspends anybody by itself; this website shows what was reported, says exactly what each decision will do, and keeps who decided and why.

## Operating Context

- Opens on the question "is there something I must decide now?". The numbers come after that.
- Runs on the owner's own Windows computer beside the Fanvoy server for now. No hosting has been chosen.
- Replaces the older pages at `/admin` on the server once the owner has approved it.

## Capabilities and Constraints

- Log in with email and password. Sign up only from an invitation link.
- Two roles: owner (everything, plus the team) and moderator.
- Every change needs a written reason. If someone else decided first, or the thing looks different by now, the change is refused and the page asks to look again.
- Admins never see birth dates, passwords, private plan notes, meeting points, or chat that nobody reported.
- The words for people, reports and decisions are the ones the server uses: New, In review, Closed; Active, Suspended, Profile not finished.
- Undecided: where it will be hosted, and whether a second login step is wanted.

## Brand Commitments

- Name: Fanvoy. This part is called "Fanvoy admin".
- The logo files are used as supplied and never redrawn or recolored.
- Colors: pink #FF5C9E, plum #2E0719, pale pink #FFE0EC, white. Never white on pink or pink text on white.
- Outfit for titles only.
- Voice: plain, short and calm. No jokes, no exclamation marks, no blame.

## Evidence on Hand

None. All data in the development copy is made up and says so. Do not invent real people, artists or numbers.

## Product Principles

- What needs a decision comes before what is nice to know.
- Say what will happen before it happens, and say who decided afterwards.
- Never let a person look guilty because they were reported.
- Unpleasant content is hidden until the moderator asks for it.
- If a part of the server is down, the rest of the page still works and says what is missing.

## Accessibility & Inclusion

WCAG 2.2 AA in light and dark, complete keyboard use, screen reader support, reduced motion, 200% zoom, and names in any script.
