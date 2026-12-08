# Relay Rescue

**Catch what someone sent. Give the next person a fair chance.**

Relay Rescue is a daily cooperative catching game that runs inside Reddit posts. Catch a parcel, choose its next flight, and leave it for another player. Your launch becomes their actual incoming catch. Every completed handoff adds a stamp to the same parcel; twelve safe hands deliver it.

<p align="center">
  <img src="../docs/media/overview.gif" width="800" alt="Relay Rescue training gameplay: adjust the cloth catcher, soften the net and cushion a flying parcel safely" />
</p>

<p align="center">
  <img alt="Built on Reddit Devvit Web" src="https://img.shields.io/badge/Reddit-Devvit%20Web-FF4500?logo=reddit&amp;logoColor=white" />
  <img alt="Phaser 4" src="https://img.shields.io/badge/Phaser-4-8A2BE2" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&amp;logoColor=white" />
  <img alt="License: BSD-3-Clause" src="https://img.shields.io/badge/license-BSD--3--Clause-blue" />
</p>

<p align="center">
  <b>12 safe hands</b> · <b>9 outgoing launches</b> · <b>98 daily templates</b> · <b>3 parcel types</b> · <b>7 collectible stamp designs</b> · <b>unlimited practice</b>
</p>

[Play today's parcel](https://www.reddit.com/r/relay_rescue_dev/new/) · [Reddit app](https://developers.reddit.com/apps/relay-rescue) · [Community](https://www.reddit.com/r/relay_rescue_dev/)

---

## Catch. Care. Pass it on.

1. **Place the net.** Drag the catcher's round handle beneath the incoming arc. A ghost hint helps you learn the first catch.
2. **Find the right tension.** A soft net cushions the parcel but needs room to stop. A firm net stops quickly but can jolt a fragile delivery. Press **Ready**, then keep steering while it flies.
3. **Choose the next flight.** A safe catch is saved, but it is not yet a stamp. Pick one of three angles and three powers, then press **Send**. That exact launch goes to the next receiver.
4. **Follow its journey.** Come back to see the parcel's progress. Players take turns asynchronously; you do not have to be online together.

If nobody has sent an eligible parcel yet, a starter parcel lets the first player begin a chain. You cannot receive your own outgoing handoff.

## Every parcel needs a different touch

| Parcel        | The catch                                                                              |
| ------------- | -------------------------------------------------------------------------------------- |
| **Padded**    | A friendly starting point for learning placement and tension.                          |
| **Porcelain** | More sensitive to shock. A hard stop can break an otherwise accurate catch.            |
| **Heavy**     | More weight to absorb. Leave enough space and choose enough tension to stop it safely. |

Wind nudges the flight sideways, narrower catchers demand better centring, and express days send flatter, faster arcs. Moving the net changes both where you meet the parcel and how much room it has to stop.

**Care scores** range from 50 to 100 for a safe catch. The result explains three things: how gentle the stop was, how much room remained and how centrally the parcel landed. A failed catch gives a cause and a useful hint, such as **Try softer**, **Move left** or **Give the net more room**.

<p align="center">
  <img src="../docs/media/care-score.jpg" width="800" alt="A successful training catch with a 71 care score, broken down into gentle stop, room to spare and centring" />
</p>

## One parcel, twelve safe hands

The journey belongs to the parcel. Each committed catch-and-send leaves a verified stamp on its twelve-slot trail. The twelfth safe hand completes delivery.

Receiver status reflects what has actually happened: **pending**, **reserved**, **caught**, or **the day closed first**. A waiting parcel stays visibly pending. Check its journey later for the next receiver's progress.

<p align="center">
  <img src="../docs/media/journey.jpg" width="800" alt="A saved parcel journey with one of twelve safe hands and the next receiver still pending" />
</p>

| Mode                  | What to expect                                                                                                                            |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Official daily**    | One reservation per Reddit account per day, with three attempts on the same parcel. A completed catch-and-send advances the shared relay. |
| **Training**          | Learn placement, tension and catching with a ghost hint. Unlimited; uses no official attempt and adds no stamps.                          |
| **Replay / practice** | Try today's catch again or practise an older day's challenge. Results stay out of the official relay.                                     |

An official reservation lasts **three minutes**, with a **45-second ticket per attempt** inside that lease. Leaving an issued attempt unfinished still consumes that try. Practice is there whenever you want another go without risking a community turn.

## A new delivery every day

A new daily opens at **00:00 UTC / 05:30 IST**, with its own Reddit post, parcel, workshop theme and flight conditions. The rotation has **98 template entries**, built around padded, porcelain and heavy parcels with standard, fragile, heavy, breeze, narrow, express and celebration variations.

The day's challenge stays fixed once it opens. New reservations stop **90 seconds before reset**. When the day closes, the dated post becomes a final report with practice access; it never silently joins tomorrow's queue. Use the community's **New** feed to find the current open relay.

<p align="center">
  <img src="../docs/media/daily-post.jpg" width="800" alt="The express route daily parcel card inside a dated Reddit post" />
</p>

## Collect your stamps

Your **seven-day passport** records your daily participation, and yesterday's recap lets you check the community's progress. Completed sends unlock new stamp designs in **Settings**:

| Design                 | Unlock                   |
| ---------------------- | ------------------------ |
| Swallow · Heart · Star | Available from the start |
| Leaf                   | 1 completed send         |
| Anchor                 | 3 completed sends        |
| Moon                   | 5 completed sends        |
| Crown                  | 10 completed sends       |

Stamp designs are cosmetic. They do not change the catch or make a launch easier. Stamps are anonymous by default; **Name on my stamps** lets you choose whether to show your name.

## Built for Reddit

- **A shared daily post.** Preview the parcel in the feed, launch the game and discuss the day's catch in the same thread.
- **A relay between visits.** A real saved parcel connects players arriving at different times, with a common delivery goal instead of a live lobby.
- **Share your delivery.** Choose **Share** to post a delivery snapshot to the daily thread. The game avoids duplicate shares from the same account on that day.
- **Community progress.** Track handoffs, deliveries and the longest chain, then return to your own parcel's journey.

## Controls and comfort

| Action                     | Touch / mouse                           | Keyboard                               |
| -------------------------- | --------------------------------------- | -------------------------------------- |
| Place or steer the catcher | Drag the round handle                   | Arrow keys                             |
| Set net tension            | Soft–firm slider                        | `[` and `]`                            |
| Launch the incoming parcel | **Ready**                               | `Space`                                |
| Select an outgoing flight  | Angle and power controls, then **Send** | Tab between controls and activate them |

**Settings** includes sound, motion (**Device**, **Reduced**, **Full**), high contrast, stamp design and name visibility. Sound is synthesized and never the only cue. **Help** explains the rules; **My data** explains retention and offers contribution or account-data deletion. Removing a contribution withdraws the affected parcel journeys rather than changing their history silently.

## Fair play

The client and server share one deterministic catch engine. Official attempts are replayed on the server; a client-submitted score cannot create a stamp. Certified outgoing options have checked catch solutions, and a saved catch becomes a handoff only when sending commits successfully.

## For moderators

Install the app on your community, then use **Relay Rescue: Daily post setup** in the subreddit menu or the in-game **Moderator console**. Daily posting defaults to on for a new installation; installation prepares today's parcel and publishes it when posting is enabled. Existing settings are respected on upgrades.

You can pause future posting, pause official play while keeping practice open, inspect today's publication and recover a failed outbox. Reports, journey withdrawal and retiring content from future days are available in the console. The scheduler checks operations every five minutes and prepares tomorrow's manifest at 23:50 UTC.

## Development

Built with **Devvit Web, Phaser 4, TypeScript, Hono, Vite and Devvit Redis**. Requires **Node.js 24+**.

```sh
npm ci
npm run build
npm run test:types
npm run lint
npm run test:unit
npm run dev          # Devvit playtest on your configured test subreddit
```

`npm run deploy` runs the type, lint and unit checks before uploading. See [Development and operations](../docs/DEVELOPMENT.md) for architecture, content certification, moderation and platform details.

## License

[BSD-3-Clause](../LICENSE)
