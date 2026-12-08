# Relay Rescue

An asynchronous cooperative catching game for Reddit, built with Devvit Web, Phaser, Hono and TypeScript.

Catch what someone sent. Give the next person a fair chance. Every day the community passes real parcels from player to player inside one daily post. You catch the parcel the previous player launched, then choose how it flies to the next player. Every completed handoff adds a verified stamp to the same parcel, and the twelfth safe hand delivers it.

## How it plays

- **Catch.** Drag the gold handle (or use the arrow keys) to place the catcher, pick a tension from soft to firm (the slider, or `[` and `]`), then press Ready (Space). You can keep steering while the parcel flies.
- **The tradeoff.** A soft net needs room to stop a parcel and can bottom out on the floor. A firm net stops it fast but can jolt it harder than the parcel can take. Catch near the middle so it does not slide off the side. Each failure names one cause and one hint: _Move left_, _Try softer_, _Give the net more room_ or _Catch closer to the center_.
- **Care score.** A safe catch scores 50–100 from how gentle the stop was, how much room was left and how centred it landed. A failure has no score, only its cause.
- **Send it on.** A safe catch is saved but is not yet a stamp. Choose one of nine certified launches (three angles × three powers); that is exactly how the next receiver's parcel will fly. Sending commits the catch and the launch together.
- **Come back.** Your journey shows, from server evidence only, whether the next receiver is pending, has it reserved, caught it, or whether the day closed first. Twelve safe hands deliver the parcel.
- **Fair play.** One reservation per account per day, three tries on the same parcel, a three-minute lease and a 45-second ticket per try. Training parcels and practice are unlimited and never count.

The day runs on UTC: a new manifest opens at 00:00 UTC (05:30 IST), and new reservations stop 90 seconds before the reset.

## Features

- One canonical daily post with an inline feed card, posted by a publication outbox after a moderator turns daily posting on
- A real persisted relay: oldest-first queue, conditional claims, leases that never extend, staged catches and atomic catch-and-send commits
- A deterministic 120 Hz catch engine shared by client and server; the server replays every official input log and never trusts a client score
- Fourteen certified daily manifests (padded, porcelain and heavy parcels; wind, narrow-net and express days) with three still-catcher witnesses for every launch
- An animated postal workshop: themed rooms, a pneumatic launcher, a catcher cart with a cloth net, stamped parcels, arc previews and spring catch animations
- Truthful receiver status with 30-second polling while the journey is open, a twelve-slot journey tag, a seven-day passport and a dismissible yesterday recap
- Tutorial with a ghost catcher, training parcels, practice on today's parcel and "Try the catch again"
- Old posts become frozen final reports that never join a live queue
- Report, delete-my-contribution and delete-all-my-data flows; moderator withdrawal of a whole chain with replacement allowances
- A picture-first interface: parcel badges with a fragility meter, try pips, a draining reservation ring, a twelve-stamp road to delivery and illustrated how-it-works steps; the full rules live behind Help
- Full keyboard and touch play, reduced motion, high contrast, 44px targets, mute, and icons plus text on every status
- Synthesized sound only; no audio files, no external services, no LLM

## How it is built

| Folder                | What it holds                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------- |
| `src/shared/core`     | The engine: constants, rounding, fixed-tick flight, contact, bounded absorber, score, replay |
| `src/shared/content`  | Authored training parcels                                                                    |
| `src/server/content`  | Authored templates, the certification search and the shipped `catalog.json`                  |
| `src/server/core`     | Days, reservations and tickets, hops, journeys, posts outbox, privacy, metrics               |
| `src/server/routes`   | `api.ts` (player and moderator endpoints) and `internal.ts` (scheduler, triggers, menu)      |
| `src/client/board`    | The Phaser room: painted backdrop, catcher, parcel, arcs and outcome animations              |
| `src/client/ui`       | DOM screens in vanilla TypeScript: home, play, journey, panels                               |
| `src/client/splash.*` | The lightweight inline feed card                                                             |
| `public/assets`       | Hand-authored SVG art: emblem, three parcels, seven stamps and illustrations                 |

All numbers live in `src/shared/core/constants.ts` under `ENGINE_VERSION`. State is quantized to 10⁻⁶ after every authoritative calculation, so the client's real-time run and the server's replay agree exactly; the unit tests check this with an uneven frame rate. Phaser only draws what the engine decided.

Content is certified offline: a search over still catcher configurations, run with the production engine, finds at least three solutions with 10% clearance on shock, compression and side limits for each of the nine launches. The server only replays those witnesses before freezing a day's manifest, and falls back to the authored standard if anything fails. Changing a number means a new engine or content version; a stored manifest never changes.

Persistence uses Devvit Redis with WATCH/MULTI/EXEC transactions for every claim and commit (three retries with jitter, then `BUSY_RETRY` with no side effects), sorted sets for queues and leases, and indexed keys so cleanup and deletion never need a SCAN. Mutations carry idempotency keys: the same key and payload return the same result, a different payload returns `IDEMPOTENCY_CONFLICT`.

## Commands

Node 24 or newer.

```sh
npm install
npm run build        # build the client and server
npm run test:types   # type-check
npm run lint
npm run test:unit    # engine, scoring, certification, relay rules and end-to-end tests
npm run dev          # devvit playtest
npm run deploy       # run every check, then devvit upload
```

The unit tests include the specification's checked scoring example (care score 78), the full acceptance list that can run without a Reddit client (solo first player, real handoffs, three tries, lost tickets, input validation, slew, concurrent claims, double sends, changed payloads, abandoned drafts, expiry races, midnight rollover, old posts, duplicate schedulers, unknown post outcomes, removed posts, deletion, forged admin calls, twelve-hop delivery, a three-day community and bounded storage).

## Moderator tools

- **Relay Rescue: Daily post setup** (subreddit menu) turns the 00:00 UTC post on or off, pauses posting, or pauses official play. Installing the app never posts on its own.
- **Relay Rescue: Post today's parcel** runs the same publisher the scheduler uses; it cannot create a second post for a day.
- **Relay Rescue: Today's status** shows posting state, the manifest and certification id, the outbox and recent operations, and applies an outbox recovery: look again, confirm no post exists so a retry may run, or bind a specific post as canonical.
- In the game, moderators also get a **Moderator console**: the same switches, a publish button, recovery actions, withdrawing a journey by id, retiring the day's content from future days, reports and today's counters.
- A scheduler task runs every five minutes (open today, close and archive earlier days, publish if enabled, release stale leases, prune old days); another freezes tomorrow's manifest at 23:50 UTC. Every gameplay cutoff is also enforced from the clock, so a late scheduler never extends a day.

## Platform notes and gaps

- Posting uses `reddit.submitCustomPost`; an uncertain result moves to `NEEDS_REVIEW` and is reconciled against recent app posts by exact title. A Redis lock is not exactly-once posting, so the app never reposts blindly.
- `onPostDelete` and `onModAction` (`removelink`, `spamlink`) mark a post removed, purge its copied title and block gameplay from it.
- Realtime is not used. Journeys poll at most every 30 seconds while visible.
- The specification suggests a React shell and Canvas 2D; this build uses vanilla TypeScript DOM screens and Phaser 4, keeping every rule, number, endpoint and data shape.
- Platform Redis exposes no memory statistic, so the 50 MB storage budget is enforced by design (compact records, raw input logs discarded after verification, 7–30 day retention on every key) rather than measured at runtime.
- `/internal/*` endpoints are reached only by the platform; menu and form handlers also re-check that the caller moderates the subreddit.
- Supported clients: current Reddit web and the Reddit mobile apps that run Devvit Web interactive posts. Other clients get the text fallback with the day key.

## License

[BSD-3-Clause](https://github.com/nk-droid/RelayRescue/blob/main/LICENSE)
