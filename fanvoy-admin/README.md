# Fanvoy admin

The website where the people who look after Fanvoy log in. It shows how Fanvoy is doing and what was reported. A person decides everything; nothing is suspended by itself.

## Every day

1. Start the Fanvoy server: double-click `scripts\start.cmd` in the folder `fanvoy-server`.
2. Start this website: double-click `scripts\start.cmd` in this folder. It opens at http://localhost:3000.
3. To stop it, double-click `scripts\stop.cmd`. That closes only this website.

You can close the black window after starting. The website keeps running until you stop it or turn the computer off.

If it says that port 3000 is already used, another program has that place. Nothing was closed. Close that program yourself, or put another number after `PORT=` in the file `.env`. Then start again.

## The first time

- You need Node.js, version 24 or 26, from nodejs.org.
- The first start takes a few minutes. It gets what the website needs and makes a file `.env` with two secret texts. Keep that file to yourself.
- One of those texts (`ADMIN_SITE_KEY`) must also be in the `.env` of `fanvoy-server`. The start adds it there when it is missing and never changes one that is there. When it says it added the line, stop and start the Fanvoy server once. Without the key everything works, but all visitors share one limit for login tries.
- To make your own account, double-click `scripts\invite-admin.cmd` in `fanvoy-server` and type your email address. Open the link it shows. You choose your name and password there. The link works once, for 7 days.
- Later you invite others on the page Team.

## Good to know

- **Only this computer can open the website.** To use it from a phone or another place it needs hosting with a secure address (https). That is not chosen yet.
- **A forgotten password:** double-click `scripts\reset-admin-password.cmd` in `fanvoy-server` and type the email address, then a new password. That person is logged out everywhere and logs in with the new one.
- After a change to the files, the next start prepares the website again by itself.
- If something does not work, the reason is in the folder `logs`.

## What is here

Logging in, joining with an invitation, Overview, Reports, People, Groups, Concerts, Suspended, Log, Health, Team and My account. The older pages at `/admin` on the Fanvoy server still work too.

## For developers

Nuxt 4, Tailwind 4, strict TypeScript. The browser only talks to Nuxt's server, which passes a fixed list of addresses on to the Laravel server and keeps the admin's token in a sealed cookie.

```
npm ci
npm run fake         # a made-up Fanvoy server on port 8010, accounts are at the top of fake/server.ts
npm run dev          # needs NUXT_API_URL=http://127.0.0.1:8010 in .env
npm run typecheck
npm run lint
npm test             # rules and components
npm run build
npm run test:site    # the built website with the made-up server behind it
```

- `docs/BUILDING-PAGES.md`: how to add a page, with an example. `DESIGN.md`: how things look. `PRODUCT.md`: for whom and why.
- `shared/types/admin-api.ts` is a copy of `fanvoy-server/docs/admin-api.ts`. Copy it again when that one changes.
- `.env.example` explains the settings.

### On the internet

Build it with `npm ci` and `npm run build`, then run `node .output/server/index.mjs` as a service that starts again by itself. It does not read `.env` on its own: give it the settings as environment variables, or add `--env-file=.env` after `node`. `scripts\start.cmd` is only for one computer.

It refuses to start, and says why, unless all of this is right:

- `NODE_ENV=production` is set too, and `HOST=127.0.0.1` when the proxy is on the same computer.
- `NUXT_SITE_ORIGIN`: the https address people type, without a path.
- `NUXT_APP_SECRET` and `NUXT_ADMIN_SITE_KEY`: two different new random texts of at least 32 characters. The second is also `ADMIN_SITE_KEY` on the Fanvoy server.
- `NUXT_API_URL`: https, unless the Fanvoy server is on the same computer.
- `NUXT_LOCAL_ONLY=false`. With `true`, which `scripts\start.cmd` needs, it allows http and only runs with `HOST=127.0.0.1`.
- `NUXT_LONGEST_BODY`: the most bytes a form may send, 20000 if you are not sure.

Then:

- Put a proxy with https in front, and make it the only way in. It must pass the `Host` on and add the visitor's address at the end of `X-Forwarded-For` (nginx: `$proxy_add_x_forwarded_for`).
- Set `NUXT_TRUSTED_PROXY` to the address of that proxy. The website cannot check this by itself: while it is empty, all visitors share one limit for login tries, and one stranger can use it up. Never put in a range that visitors can come from.
- Let the monitor ask `GET /healthz`. It answers `{"status":"ok"}` while this website runs. The Fanvoy server has its own address for that, `/up`.
