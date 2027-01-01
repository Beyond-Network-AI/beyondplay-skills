---
name: beyondplay-game
description: Build, check, or submit a BeyondPlay mini-game. Use when asked to make a game for BeyondPlay (a mobile-first social arcade that runs each game in an iframe on its own beyondplay.xyz subdomain), to port an existing web game into it, to check whether a game folder passes the platform's checks (validator, build, render, seed determinism, conformance, idle), or to publish a game unlisted and submit it for review through the BeyondPlay creator MCP. Covers the starter game, the single config file, the emitted manifest, the test hook the checks drive, mobile and feed rules, asset and audio licensing, wording rules, and the submit path.
license: MIT
---

# BeyondPlay game

## What a game is on this platform

A BeyondPlay game is one folder, `games/<slug>/`, inside a checkout of the
`beyondplay-skills` kit (https://github.com/Beyond-Network-AI/beyondplay-skills).
The folder is a copy of `template/` plus your code. It builds with Vite,
React 18 and TypeScript into a static `dist/`. The platform serves that
`dist/` inside an iframe: in the swipe feed, on the game page, in Telegram and
in the iOS app's WebView, at `https://<slug>.beyondplay.xyz` and
`https://app.beyondplay.xyz/game/<slug>`.

Facts that shape every decision:

- One config file: `src/beyondplay.config.ts`. The build emits
  `dist/beyondplay.json` from it. Nothing else declares the game to the platform.
- Mobile first, portrait first, one thumb. Runs last 30 to 90 seconds, restart
  is instant, and there is one clear score.
- Phone and desktop, always. Every listed game also plays on a desktop: keys
  that really play it (and a wide view when it adapts), declared with
  `defineDisplay` (`docs/display.md`). A phone-only game publishes unlisted but
  is not listed (`DISPLAY_PHONE_ONLY`). Build both from the start; never ask
  whether to. The template already declares Space or Enter to tap.
- The feed is a swipe surface: the card is already playing when it scrolls in.
  No title screen, no tap-to-start, no instruction text. A game with more than
  one control teaches through play: one kit first-play cue (a gesture and at
  most three words on the first action, gone after the first success) and
  in-play cues (light what to touch, a word at the moment it matters).
- Every game runs on the kit's lifecycle (`src/beyondplay-lifecycle.ts`):
  Preload, Ready, a safe opening, active play, game over, replay. Nothing
  scores, hurts or ticks before Ready (the hero and the first screen loaded, or
  the loading timeout with the kit's neutral avatar), and a first run cannot
  end before the first input or 12 seconds. The kit's small loading mark is the
  only loading state; a game draws none of its own.
- Duels: the platform hands both players the same seed. Same seed plus same
  inputs must reproduce the identical run.
- Platform-owned files in the folder are never edited: `index.html` (except
  `<title>`), `src/main.tsx`, `src/beyondplay-kit.ts`, `src/cobi-kit.ts` and the
  `src/beyondplay-*` helpers (audio, hud, lifecycle, camera, tune, anim,
  characters, save, store). This is kit 6 (`BP_KIT_VERSION` in `src/beyondplay-kit.ts`). The
  hosted build installs the platform's own copies anyway; the validator fails a
  changed one.
- Nothing is published from your machine. The creator MCP uploads the source,
  builds and checks it on the platform, publishes it unlisted and submits it
  for review. See `references/submit.md`.

Read `references/contract.md`, `references/mobile-rules.md` and
`references/smoke-ladder.md` before writing code. The other references cover
assets, style and submission.

Every rule has a tier. **publish**: refused mechanically, by the validator, by
the MCP's `check_source` and by the hosted build; no judgment. **listing**:
allowed unlisted (the playground), refused at listing; the reviewer's approve
waits until the submission check carries none. **review**: the reviewer's eye.
The validator prints the tier on every issue; `tools/beyondplay-check/src/rules.js`
is the table, with the platform's alternative for each rule.

### 0. Before writing code: tell the creator what is possible

With the creator MCP connected, call `get_contract` and then `check_concept`
with the creator's idea and the features you intend to build. It returns a
verdict per feature: allowed, conditional or not, each with the platform's
alternative. Relay the verdicts to the creator and agree the idea before you
scaffold. Without the MCP, apply the hard rules below yourself and say so.

Name the hero when you agree the idea. In a 3D game where the player controls
a person or an animal, the hero is the player, as their own avatar: the look
they chose in the app (a Beyonder, an ape, a bull or a bear), loaded with
`loadPlayerAvatar()` from `src/beyondplay-avatar.ts` with every avatar kit
declared in `uses` (`player.avatar:beyonder`, `player.avatar:ape`,
`player.avatar:bull`, `player.avatar:bear`). The template and every genre
starter already play it (`src/scene.ts`): nothing in the hero's place until the
avatar is in (never a capsule or another placeholder shape; play waits for it),
and a look the player saves mid-game swapped in on `onAvatarChange`. A character the creator names (a ninja, a cat, a knight, a
robot) is not a mascot: the player's avatar plays that role, with a name, and
at most small props on its head, back or hand attachment points (a cap, small
horns, a badge, a held item, a cape that hangs behind and does not cover the
body). Its face and body stay recognisable as the player's own avatar: nothing
that covers the face or head (no hood, mask or helmet), nothing worn over the
body (no suit, armour or shell), never a body-covering mesh or a replacement
body, and no tail or other piece that makes it look like a different
character. Never hide, recolour, rescale or swap any part of the avatar's look
to play the role. If the creator asks for a full costume, keep the avatar
visible and offer small props instead (or a mascot only if they insist the hero
must not be the player's avatar). `kind: 'mascot'` is only for a game about one
specific established character of its own (a brand's mascot, like the penguin
or the fox), or when the creator insists the hero must not be the player's
avatar; `kind: 'vehicle'` only when the player controls a vehicle, not a
character. Either keeps its own hero and says so in the config, with a
reason: `defineSoloGame({ ..., hero: { kind: 'mascot', reason: 'Pip the
penguin is the game' } })`; a character hero that is neither is refused at
listing (`GAME_HERO_NOT_AVATAR`), and a declaration shows the reviewer its
kind and reason (`GAME_HERO_DECLARED`). Never build the hero
from shapes; creatures the library lacks may be (contract section 5c).
Enemies, other characters and crowds are the game's own. Other players are
their own avatars too: everyone in a
live room with `loadRoomAvatars({ crowd: true })` (each other player in one
draw call), a duel's opponent with `loadOpponentAvatar()`; bots are drawn the
game's own way. Never hand out the platform's other looks: a game may show
them through the shop window (`loadLooks()`, `unlockLook()`: the platform's
own sheet sells a locked look and the game's creator earns 25% of the sale).

## Steps

### Set up the kit (once)

```bash
git clone https://github.com/Beyond-Network-AI/beyondplay-skills
cd beyondplay-skills
npm install
npm run browser                               # Playwright's Chromium for the checks
```

Node 20 or newer. The checks on a machine without that browser can point
`CHROME_PATH` at any Chrome or Chromium binary.

### 1. Scaffold

```bash
npm run new-game -- <slug> "Display Name"      # slug: ^[a-z0-9][a-z0-9-]{2,40}$
npm run new-game -- <slug> "Display Name" --starter runner   # or platformer, arena, hoops, dance, explorer (contract section 5d)
```

The scaffold copies the template, sets `<title>`, writes
`publish.config.json` (visibility `unlisted`) and `CREDITS.md`.

The scaffold is a complete, playable game (Tap Timing): `src/game.ts` is the
engine, `src/App.tsx` the shell, `src/scene.ts` the hero (the player's own
avatar, drawn in 3D on a see-through canvas over the 2D game),
`src/beyondplay.config.ts` the declaration and `smoke.driver.mjs` tells the
checks how to play it. It builds and passes the whole ladder as scaffolded.
Replace the engine and the shell with your game; keep their shape. A 2D game
with no hero drops it: delete `src/scene.ts`, the lines marked `hero` in
`src/App.tsx` and the four `player.avatar` entries in the config. `npm run dev -- games/<slug>` serves it on
http://localhost:5173 while you work.

### 2. Declare the game

`src/beyondplay.config.ts` is the only place the platform reads. A game with
a score that two players can compare declares a challenge (preferred, it
enters duels):

```ts
import { defineChallenge, defineSoloGame } from './beyondplay-kit';

export const challenge = defineChallenge({
  metricLabel: 'Score',     // what the number means: "Score", "Time", "Strokes"
  lowerIsBetter: false,     // true for time, strokes, moves
  seed: true,               // true if content varies per play
  instanceKind: 'random',   // 'static' when every play is identical
  minValue: 0,
  maxValue: 8000,           // the server rejects values outside the bounds
});

export const game = defineSoloGame({ challenge });
```

The game's main numbers (speed, spawn rate, cooldowns, counts) are tunables,
declared here one per line and read where the game uses them (`tune.speed`),
so the creator tunes them with sliders in the preview instead of a new turn
(contract section 5h). Set `maxValue` from their most generous values:

```ts
import { defineTunables } from './beyondplay-tune';

export const tune = defineTunables({
  speed: { value: 8, min: 5, max: 12, step: 0.5, label: 'Speed', unit: 'm/s' },
  lives: { value: 3, min: 1, max: 5, step: 1, label: 'Lives' },
});
```

A score-only game with no duel declares itself solo and reports runs with
`game.endRun(score)`; the manifest then says `playerMode: 'single'`:

```ts
import { defineSoloGame } from './beyondplay-kit';

export const game = defineSoloGame({ lowerIsBetter: false });
```

Solo games pass the same checks and publish the same way; they do not appear
in the duel picker.

### 3. Write the engine (`src/game.ts`)

Plain TypeScript, no DOM. Seed a local PRNG (xmur3 + mulberry32) from
`getMatch()?.seed`, with a fallback string when there is no match. Fixed
timestep of 1/120 s driven by a step counter, never the wall clock. Draw all
run-plan randomness up front at run start. Keep a separate RNG for cosmetics.
Queue inputs at exact steps (`<verb>AtStep(step, ...)`) and apply the
immediate form on the next step. Fold a trajectory hash every step. Expose
`phase`, `score` and `reset()`.

### 4. Write the shell (`src/App.tsx`)

React mounts one canvas, the HUD and the end card; nothing else. Pointer events
only, with `setPointerCapture`. An accumulator loop over `requestAnimationFrame`
steps the engine in fixed steps. The kit's lifecycle runs the rest
(`src/beyondplay-lifecycle.ts`, contract section 4a):

```ts
import { lifecycle, registerTestHook } from './beyondplay-lifecycle';

lifecycle.need('avatar', scene.loadCharacter(), () => scene.showFallback()); // what the first screen waits for
lifecycle.firstFrame();               // after the first real draw, in place of BeyondPlay.ready()
if (lifecycle.running()) step();      // the loop and every input: nothing moves before Ready or off screen
lifecycle.input();                    // on a meaningful input
lifecycle.success();                  // on the first thing that went right (clears the first-play cue)
if (lifecycle.safe()) forgive();      // the first run's safe opening: nothing ends the run yet
```

The kit sends `bp_ready` at Ready and holds the feed's pre-boot hold for you.
At game over call `challenge.submit(score)` exactly once. Listen for
`window.BeyondPlay?.on('play_again', reset)`; the kit's `EndCard` is the
in-page replay (a tap, Enter or Space). Place one `FirstPlayCue` with the
genre's `CUES` preset in the HUD (contract section 5b). Fire haptics from
event callbacks, never from the loop. A three.js game frames its camera with a
kit preset, `createCamera('followBehind' | 'side' | 'top' | 'wide', { target })`
from `src/beyondplay-camera.ts` (contract section 5g): fitted to every screen
shape, the hero and what lies ahead always in view; `rig.set({ zoom })` or
`{ see }` answers "too close" or "can't see what's coming".

### 5. Expose the test hook

Register it with the kit; it exists only when `?bp_test=1` is in the URL:

```ts
registerTestHook({
  tick(n),                         // advance n fixed steps synchronously
  <verb>AtStep(step, ...args),     // your input verb, scheduled at an exact sim step
  state(),                         // { phase, score, hash, plan, ... }
  reset(),
  setScore(n),                     // show this score (the checks force 99,999 on a phone)
  endRun(),                        // end the run now (the checks reach the end card)
});
```

It becomes `window.__bpTest`. In test mode the loop draws but never steps;
stepping happens only through `tick`. The checks, and any agent debugging a
live game, drive this hook.

Then teach the checks to play your game in `smoke.driver.mjs` at the game
root: `play(t)` reaches game over with a score through your verb, and
`script(t)` is a fixed input schedule for the seed check. Both run inside the
page and must be self-contained. The template's driver shows the shape.

### 6. Build and run the ladder

```bash
npm run ladder -- games/<slug>          # everything below, in order, stopping at the first failure
```

or step by step:

```bash
npm run check -- game games/<slug>      # -> PASS          static validator
npm run check-build -- games/<slug>     # -> BUILD-OK      vite build + manifest, bundle shape
npm run smoke:render -- games/<slug>    # -> RENDER-OK     pixels, a played run, one bp_game_over, per declared orientation
npm run smoke:seed -- games/<slug>      # -> DETERMINISTIC same seed, same run
npm run conformance -- games/<slug>     # -> CONFORMANT    declaration matches behaviour and dist
npm run smoke:idle -- games/<slug>      # -> IDLE-OK       Ready within the timeout, then an untouched run survives 12 s
npm run smoke:keys -- games/<slug>      # -> KEYS-OK       each declared key moves the run (passes at once without keyboard)
npm run smoke:hud -- games/<slug>       # -> HUD-OK        99,999 fits a phone, Enter plays again, the cue's size
npm run smoke:perf -- games/<slug>      # -> PERF-OK       first frame, frame time, draw calls, heap on a throttled phone
npm run typecheck -- games/<slug>       # -> TYPECHECK-OK  strict TypeScript
```

`npm run check` is static: it compares the platform-owned files with the
template by hash, evaluates `src/beyondplay.config.ts`, scans the source for
the test hook, the game-over call, wallet code and external hosts, and
measures `dist/`. Each issue has a code, a path, a line and a fix; `--json`
gives the same as one object. Fix every error before the smokes; warnings
need a human decision. The hosted check runs the same rules.

The checks take the game folder and play it through its `smoke.driver.mjs`.
Never bend the game to fit a check; teach the driver instead.
`references/smoke-ladder.md` says what each check asserts and how to read a
failure.

### 7. Pictures, credits and metadata

Do not make an icon or a banner. The platform draws both from the game being
played, free, in the look every listing shares: `make_pictures` before the first
publish, three for the creator to choose from, or the first publish by itself.
It takes none from you: `set_icon` answers `ART_UPLOAD_CLOSED`. Take any step
that draws or uploads them out of your own scripts. A creator who has a picture
of their own adds it themselves in the BeyondPlay app (Create, the game, Edit
details). A game that is out already with art you made: offer the creator
`change_picture`, then `make_icon`.

Fill `publish.config.json`: `name`, `tagline`, `description`, `tags`,
`ageRating`. Keep `visibility: "unlisted"`. List every asset and track in
`CREDITS.md` with author, source and licence; the scaffold ships none.

### 8. Done, then submit

Done means all of: `npm run ladder` prints `LADDER-OK`; the game boots into
play with no gate and no instruction text, and with `?bp_first=1&bp_cue=1`
its first-play cue points at the first action; you have looked at portrait
screenshots (390 x 780) of the intro, two mid-run moments and the end card
and fixed what looked wrong; `publish.config.json` and
`CREDITS.md` are complete.

Then `npm run pack -- games/<slug>` writes `out/<slug>.tar.gz`, and the
creator MCP takes it from there (`references/submit.md`): upload,
`check_source` (the static rules in seconds; fix every error before building),
hosted build and checks, listing text and pictures, publish unlisted, submit for
review. Approval is what lists the game.

## Hard rules

Breaking any of these ships a broken game or a rejected one.

- Report a finished run exactly once through the kit: `challenge.submit(score)`
  or `game.endRun(score)`. Never call the leaderboard yourself and never
  hand-edit `beyondplay.json`.
- Derive all procedural content from the match seed. Never `Date.now()`,
  `performance.now()` or unseeded entropy in the simulation.
- No network calls except the platform's own. No CDNs, no ads, no fonts beyond
  the template's, no localStorage abuse. Strip them when porting.
- A game never asks for a name, an email or any identity: the player is signed
  in; `request('player.profile')` from `src/beyondplay-platform.ts` gives the
  display name and avatar for a greeting. A game never links out (no
  marketplaces, no social sites) and never shares on its own (no X cards, no
  clipboard writes); a share control may only call `request('share', { score })`,
  which opens the platform's sheet. Declare every capability the game requests
  in `uses` on `defineSoloGame`, and show such a control only when
  `can(name)` is true (`references/contract.md` section 9).
- Rewards, currencies and unlocks inside a game are local; a game's own
  currency (gems, coins) is earned by playing and never sold, and there is no
  earnings or token language. Seasons, prizes and tokens are the platform's.
- Selling is the platform's too: a game may sell items for B-Bucks through
  the platform's store (`defineStore`, `src/beyondplay-store.ts`, contract
  section 5f): looks, sounds and, as in Roblox games, advantages for solo play.
  In a match (`getMatch()` answers one; ask when each run starts, never once
  at load) every player plays the same whatever they bought. No prices in money, no payment screens, no loot boxes, never a
  collection's traits, and the game stays fully playable without buying.
- No wallet, token or NFT gating. Holding an asset unlocks nothing; wallet
  operations belong to the host shell. Character traits and the player's
  avatar are look only. Show the player as the look they chose; never hand out
  the platform's other looks (contract section 5c, "Which looks a game shows").
- The player's own items come through the platform, never a wallet: declare
  the one collection with the capability (`uses: ['share', 'player.items:cobi']`)
  and ask for it in `src/App.tsx` with
  `request('player.items', { collection: 'cobi' })`. The answer is `null` for
  most plays (signed out, no wallet, opted out, not allowed) and `[]` when the
  player holds nothing: fall back to the collection's default item silently,
  with no copy about linking anything. Items and traits change how a run looks
  and sounds (the model, a trail, a sound, a greeting, the name on the end
  card), never how it plays; `player.items` never appears in `src/game.ts`.
  `src/cobi-kit.ts` (platform-owned, ships with the template) builds a kit
  bull from `item.model` and `item.traits`; a 2D game draws `item.image`.
  The recipe is `docs/player-items.md`; the contract is
  `references/contract.md` section 9.
- No third-party brand names, characters or logos without a written partner
  agreement. A fan game made under such an agreement ends its description
  with the disclaimer the agreement prescribes, in the form "not affiliated
  with <the rights holder>"; see `references/style.md`.
- Every asset is one the creator has the right to put in a commercial game:
  their own work, public domain (CC0), or under a licence that allows games
  that earn money. Music follows the same rule. Name every track and clip in
  `CREDITS.md` with its source and licence; the creator attests to it on
  submission and carries the liability. CC0 is the default to reach for,
  because it needs no paperwork. Procedural sound first, before any recorded
  clip.
- Pointer events only, `touch-action: none` kept, no `100vh`, canvas scaled to
  the viewport with `devicePixelRatio` capped at 2.
- No title screen or instruction text in the UI ("tap to", "swipe to", "hold
  to", "drag to", "how to play"), no Play or Start button, no splash, no
  "created by" card, no loading screen of the game's own, no picker before the
  first run: restart lives on the end card, a picker behind a small settings
  control or after game over, in the kit's `Panel`. A game with more than one
  control teaches its first action with one kit first-play cue (`FirstPlayCue`
  with a `CUES` preset: a gesture and at most three words, shown only on a
  player's first play, gone after `lifecycle.success()`) and in-play cues (a
  `lit` control, a `Callout` word at the moment it matters). The kit's own
  loading mark is allowed. No emoji in UI text unless asked.
- Run on the lifecycle: `lifecycle.need()` the hero, `firstFrame()` after the
  first draw, step and take input only while `running()`, forgive while
  `safe()`, report `input()` and `success()`. A first run never ends before the
  first input or 12 seconds.
- The main numbers are tunables (`defineTunables` in the config, read where
  used); a three.js camera is a kit preset (`createCamera`) unless it must
  steer round scenery.
- Do not edit platform-owned files or `template/`.
- Import only packages the kit's root `package.json` declares; the hosted
  build has exactly those and nothing else. Every addition grows every
  player's download.

## Budgets

| Item | Limit | Checked by |
|---|---|---|
| Bundle | well under 1 MB gzipped (the scaffold ships about 51 KB) | `npm run check` warns above it |
| First frame | within 5 s on a phone stand-in (four times CPU throttling) | `npm run smoke:perf`, the hosted check |
| Frame rate | 60 fps on a mid-range iPhone; the 95th percentile frame at or under 33 ms on the stand-in; one canvas; no per-frame allocations | `npm run smoke:perf`, the hosted check, reviewers on a phone |
| 3D scene | at most 60 draw calls and 300k triangles with the character loaded | `npm run smoke:perf` through `__bpTest.perf()`, the hosted check |
| Ready | the hero and the first screen loaded within 8 s of the first frame (then the fallback), 12 s after navigation at the latest | the lifecycle; `npm run smoke:idle` |
| Idle | an untouched first run is still playing 12 s after Ready | `npm run smoke:idle` |
| HUD | a 99,999 score overlaps nothing on a 390 px phone; the first-play cue under 15% of the screen, out of the HUD rows | `npm run smoke:hud` |
| Haptics | at most 400 `bp_haptic` messages in one run | reviewers |
| Initial download | at most 20 MB on phones | `npm run check`, the hosted check |
| Time to gameplay | at most 20 s, target 10 s | reviewers |
| Source archive | at most 1,500 files, 50 MB, 10 MB per file | `npm run check`, the hosted build |

## Checklist before submitting

- [ ] `npm run ladder -- games/<slug>` prints `LADDER-OK`
- [ ] `dist/beyondplay.json` has no `emitError`
- [ ] `challenge.submit()` runs once per run; restart works from the in-page button and from `bp_play_again`
- [ ] Boots into play on the lifecycle (`need`, `firstFrame`, `running`, `safe`, `input`, `success`); `bp_ready` comes from the kit at Ready; no how-to text; idle survives 12 s
- [ ] One `FirstPlayCue` on the first action (a `CUES` preset), checked with `?bp_first=1&bp_cue=1`; `lifecycle.success()` on the first thing that went right
- [ ] The end card is the kit's, with a `reason` when the run can be lost; the test hook has `setScore` and `endRun` (`registerTestHook`); `npm run smoke:hud` prints `HUD-OK`
- [ ] Portrait screenshots inspected; text readable at phone size; canvas fills the viewport
- [ ] If the game declares `any`: screenshots at 1280 x 720 inspected too
- [ ] The score, timer, lives, buttons and the end card come from the HUD kit (`src/beyondplay-hud.tsx`, contract section 5b); status on top, controls at the bottom, the middle empty
- [ ] No external requests in the network log beyond the platform and the template's font
- [ ] No brand names or third-party IP; fan disclaimer present where required; no emoji
- [ ] The asset library was searched first (`search_assets`, `add_asset` on the creator MCP); the game has a sound set and a music loop, played through `src/beyondplay-audio.ts`
- [ ] A 3D game with a character hero plays it as the player's own avatar (`loadPlayerAvatar`, every avatar kit declared in `uses`, no placeholder shape while it loads, a new look swapped in on `onAvatarChange`, one fixed hitbox), or, only for a game about one established character of its own or a vehicle the player controls, declares it with a reason (`hero: { kind, reason }`); a character the creator named is the avatar in that role (a name, and at most small props on its head, back or hand attachment points; its face and body stay recognisable as the player's own avatar, with nothing covering the face or body and no tail or other piece that makes it look like a different character)
- [ ] 3D characters and their moves come from the library (`src/beyondplay-characters.ts`, contract section 5c), loaded from the asset host; no model or clip of the library is copied into the game
- [ ] A BeyondPlay avatar (a Beyonder in one of its colours, the ape, the platform bull or bear, each in one of its whole looks) or a holder's COBI bull with its wearables comes from `src/avatar-kit.ts` (contract section 5c), never assembled by hand; clothes go only on the body whose wardrobe holds them, and never on a Beyonder.
- [ ] Every asset and track is owned, CC0 or commercially licensed, and named in `CREDITS.md`; audio unlocks on a gesture
- [ ] No icon or banner of your making, and no script that draws one: the platform draws them
- [ ] `publish.config.json` complete; `visibility` is `unlisted`
- [ ] `npm run pack` done; then the MCP path in `references/submit.md`

## References

- `references/contract.md`: config fields, manifest fields, the `window.BeyondPlay` SDK, messages, URL parameters, build config, `publish.config.json`, the capabilities a game may request, player items.
- `references/mobile-rules.md`: touch, viewport, orientation and devices, the feed contract, preboot hold, performance, haptics, known iOS and CSP traps.
- `references/smoke-ladder.md`: the static validator, the checks, what each asserts, how to read a failure.
- `references/assets-and-audio.md`: free libraries, procedural audio, the music and licence rule, 3D pipeline notes.
- `references/style.md`: visual direction, palettes, motion, wording rules, store metadata.
- `references/submit.md`: the creator MCP, publish unlisted first, the review ladder, what reviewers reject.
