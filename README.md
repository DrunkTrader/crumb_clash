Crumb Clash
============

Private community arenas for a browser game: eat, grow, split, and stay out of reach of bigger cells.
A host creates an arena, shares its link, and the members meet there. Each arena has its own weekly board.

- Everybody can play in the public arena as a guest.
- A private arena is joined with `/?arena=<id>`. The id is unguessable, so the link is the invitation.
- Signing in with Pi gives a player their Pi name and lets them host. A new arena costs 0.5 Pi, once.
- A running arena is filled to 8 players with bots, shown as `Bot <name>`.
- No chat, stakes, prizes or payouts.

## How to play

- **Touch:** put a finger on the field and drag. Your cell heads from the middle of the screen towards your finger.
- **Touch buttons:** Split and Eject work with the other thumb while you keep steering.
- **Mouse and keys:** point to steer (or use the arrows), Space splits, W ejects.
- Eat dots and smaller cells to grow. Bigger cells are slower. Spiky burrs break large cells apart.
- A player is removed after 5 s of silence (for example, switching apps) or 2 minutes without steering,
  and can rejoin with one tap.

## Setup

Needs Node.js 22.

```
npm install
npm start                 # lint, tests, build, then serve on http://localhost:3000
```

Or without the watcher:

```
npx gulp build
PORT=3101 node bin/server/server.js
node --env-file=.env bin/server/server.js     # with a .env file, see .env.example
```

The server does not read `.env` by itself.

### Try it without Pi (development)

```
DEV_MOCK_PI=true PORT=3101 node bin/server/server.js
```

The page shows **DEV MODE**. "Sign in (pretend)" gives a made-up name, and creating an arena asks you to
confirm a pretend payment. The server's payment checks are the same as in real use. Mock mode also enables
`POST /api/dev/arenas` (`{"name":"My club"}`, no authentication; such arenas are removed after an hour
unused). It is refused when `NODE_ENV=production`, but **any other public host with `DEV_MOCK_PI=true` is
wide open**.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PI_API_KEY` | empty | Server API key. Empty disables Pi sign-in and hosting; guests still play. Never sent to the browser or logged. |
| `PI_SANDBOX` | `true` | Passed to `Pi.init`. Any value but `false` means sandbox. |
| `DEV_MOCK_PI` | off | `true` fakes sign-in and payments. Ignored in production. |
| `PI_API_BASE` | `https://api.minepi.com` | Pi API address, for tests. Whoever sets it receives the key. |
| `NODE_ENV` | unset | `production` disables the mock and requires `TRUST_PROXY`. |
| `TRUST_PROXY` | unset | `true` or `false`. See below. |
| `PORT`, `IP` | `3000`, `0.0.0.0` | Listen address. |
| `DATA_DIR` | `./data` | Where `store.json` is kept. |
| `BOTS` | `8` | Players a running arena is filled to; `0` turns bots off. |
| `IDLE_LIMIT_MS` | `120000` | Remove a player whose steering has not changed for this long. |
| `MAX_PLAYERS_PER_ADDRESS` | `10` | Living players from one client address. |
| `MAX_ARENAS_PER_ADDRESS` | `3` | Private arenas one address may play in at once. |
| `SIGN_IN_BURST` | `20` | Sign-in attempts one address may make at once, then one every 5 s. |
| `UNUSED_ARENA_TTL_MS` | `3600000` | Lifetime of unused development arenas. Paid arenas never expire. |

The arena price (`arenaFee`) and the other limits are in `config.js`.

## Behind a reverse proxy (read this before deploying)

Pi apps need HTTPS, so there is usually a TLS proxy in front. Every player then arrives from the proxy's
address, and the per-address limits would cap **the whole game at 10 players**.

- Set `TRUST_PROXY=true` behind exactly one proxy that appends the client's address to `X-Forwarded-For`
  (address only, no port). With two proxies in a row, players are grouped by the first proxy.
- Set `TRUST_PROXY=false` when players connect to the server directly. With `true` and no proxy, clients can
  fake their address.
- With `NODE_ENV=production` the server **refuses to start** until one of the two is set. Otherwise it logs a
  warning the first time it sees `X-Forwarded-For` while the setting is off.
- The proxy must forward the websocket `Upgrade`; the client uses websocket only.

People behind one router or carrier NAT share an address. Raise the limits if your members do.

## Docker

```
docker build -t crumb-clash .
docker run -p 3000:3000 -e TRUST_PROXY=false -v crumb-data:/usr/src/app/data crumb-clash
```

`TRUST_PROXY=true docker compose up` does the same behind a proxy. The image sets `NODE_ENV=production`.

## Pi integration

Server requests, in order of a purchase:

| Request | Authorization | Used for |
|---|---|---|
| `GET /v2/me` | `Bearer <access token>` | Who is signing in |
| `GET /v2/payments/{id}` | `Key <PI_API_KEY>` | Read a payment before approving |
| `POST /v2/payments/{id}/approve` | `Key <PI_API_KEY>` | After the checks |
| `POST /v2/payments/{id}/complete`, body `{txid}` | `Key <PI_API_KEY>` | After the arena is saved |

> **Nothing here has called the real Pi API.** The `GET /payments/{payment_id}` path matches Pi's
> `pi-apps/pi-platform-docs` reference (`platform_API.md`). The code lives in `src/server/pi/pi-client.js`;
> the base address is set with `PI_API_BASE`.
>
> Two fields the checks depend on are also unconfirmed against real responses: `direction` being the string
> `user_to_app`, and `amount` being a JSON number (`1`, not `"1"`). If either differs, every real payment
> is refused at approval, before the user pays.

A payment is approved only if Pi reports the configured amount, the signed-in user's `uid`, direction
`user_to_app`, `metadata.purpose` of `create_arena`, an allowed `metadata.arenaName`, and no cancellation.
It is completed only if Pi also reports it approved with a verified transaction matching the `txid`.
Each payment id makes at most one arena, and that is saved to disk before Pi is told the payment is complete.

If Pi's confirmation is lost, the host sees the arena as pending (no link). Every time their arenas are listed,
which includes signing in, the server asks Pi again and finishes it once Pi confirms.

An approved, unpaid payment holds an arena place for 15 minutes, one per user. It is released sooner when the
browser reports a cancellation and Pi agrees. A replaced or expired payment that is paid anyway still gets its
arena, so the arena cap can be exceeded by paid arenas. One user can have 5 new payments approved at once,
returning over 15 minutes (a restart resets this).

### Checklist before going live

1. Register the app in the Pi Developer Portal and set its URL (HTTPS).
2. Put the server API key in `PI_API_KEY`, in the host's secret settings, never in the repository.
3. Set `NODE_ENV=production` and `TRUST_PROXY` (above). Leave `DEV_MOCK_PI` and `PI_API_BASE` unset.
4. Check the `GET /v2/payments/{id}` path against the Platform API reference.
5. In the sandbox (`PI_SANDBOX=true`), inside Pi Browser: sign in, pay the fee, open the arena, share the
   link, cancel a payment, and close the app mid-payment to see it recovered at the next sign-in.
   Also approve a payment, close the wallet without signing, then try to host again. The server only
   reports such a payment as unpaid; if Pi blocks a new one while it is open, a cancel step is needed.
6. Check that live play (websocket) works inside Pi Browser. It is untested there.
7. Complete the portal's domain verification if it asks for a validation file in `src/client/`.
8. Switch to `PI_SANDBOX=false` for the live app.
9. Keep `DATA_DIR` on a volume and back it up: it holds who owns which arena.

The server sends `Content-Security-Policy: frame-ancestors 'self' https://*.pinet.com https://*.minepi.com`
and no `X-Frame-Options`, so Pi can show the app in a frame. Pi has no identity-check flag, and this app
never presents a player as verified.

## Data

`data/store.json` holds private arenas, payment records and weekly boards (ISO week, UTC). Signed-in players
are ranked by Pi account and marked "Pi"; guests are ranked by name. `/privacy` lists everything stored.
If the file is unreadable at start it is moved aside: restore it, or paid arenas are gone and their payments
cannot be used again.

## Tests

```
npm test                  # lint and unit tests; Pi is faked
npx gulp build
npm run test:pi           # starts the server itself against a fake Pi API (port 3101, or PORT)
```

Hostile input and arena checks need a running server, with the per-address caps raised because all test
clients share one address:

```
MAX_PLAYERS_PER_ADDRESS=1000 PORT=3101 node bin/server/server.js
npm run test:hostile      # in another terminal

DEV_MOCK_PI=true MAX_PLAYERS_PER_ADDRESS=1000 MAX_ARENAS_PER_ADDRESS=1000 PORT=3101 node bin/server/server.js
npm run test:arenas       # in another terminal
```

`npm audit --omit=dev` reports no vulnerabilities at the time of writing.

## Credits and licence

Built on an open source game by **Huy Tran** and contributors (listed in `package.json`).
MIT licence, Copyright (c) 2015, Huy Tran. See `LICENSE`.
