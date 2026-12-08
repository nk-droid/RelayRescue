# Relay Rescue development

The player guides are in the [Reddit README](../README.md) and [GitHub README](../.github/README.md).

## README destinations

GitHub displays `.github/README.md`, with centred HTML media and relative image links. Devvit uploads the root `README.md`, which uses plain Markdown and absolute public media URLs. Keep gameplay descriptions in both consistent.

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

- **Relay Rescue: Daily post setup** (subreddit menu) turns the 00:00 UTC post on or off, pauses posting, or pauses official play. Daily posting defaults to on for a new installation. Install and upgrade triggers prepare today and invoke the publisher, which respects stored posting and pause settings.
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
