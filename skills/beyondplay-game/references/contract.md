# Contract: config, manifest, SDK

Derived from `template/` in this kit (`index.html`, `src/main.tsx`,
`src/beyondplay-kit.ts`, `src/haptics.ts`, `vite.config.ts`), from
`scripts/emit-manifest.mjs`, `scripts/new-game.mjs` and
`scripts/conformance.mjs`. Where this file and the template disagree, the
template wins; re-read it.

## 1. What a game folder contains

After `npm run new-game -- <slug> "Display Name"`:

| Path | Owner | Notes |
|---|---|---|
| `index.html` | platform | Seed bootstrap, capability bridge and touch guard. Only `<title>` may change. |
| `src/main.tsx` | platform | `window.BeyondPlay` shell, parent auth listener, WebKit image hardening, React mount of `./App`. |
| `src/beyondplay-kit.ts` | platform | `defineChallenge`, `defineSoloGame`, `declareUses`, `declareHero`, `defineDisplay`, `DEFAULT_DISPLAY`, `getMatch`, `onMatchResult`, `buildManifest`, `BP_KIT_VERSION` (6). |
| `src/beyondplay-lifecycle.ts` | platform | `lifecycle` (`need`, `firstFrame`, `running`, `safe`, `input`, `success`, `over`, `replay`, `boot`), `registerTestHook`, `isTestMode`, `LOADING_TIMEOUT_MS`, `SAFE_OPENING_MS`: the game lifecycle (section 4a) and the test hook (section 6). Import it; do not edit it. |
| `src/beyondplay-camera.ts` | platform | `createCamera`, `CAMERAS`, `CAMERA_PRESETS`, `fitDistance`, `framingOf`: four named camera framings for a three.js game (`followBehind`, `side`, `top`, `wide`), each fitted to the screen's shape, with a smooth follow (section 5g). Import it; do not edit it. |
| `src/beyondplay-tune.ts` | platform | `defineTunables`, `onTune`, `tunables`, `tuneValues`, `setTune`, `canTune`: the game's main numbers, declared in the config and tuned live from the preview (section 5h). Import it; do not edit it. |
| `src/beyondplay-platform.ts` | platform | `request`, `capabilities`, `can`, `onCapabilities`, `onAvatarChange`: the platform capabilities (section 9). Import it; do not edit it. |
| `src/haptics.ts` | platform | `haptic(kind)` helper. Import it; do not edit it (an edited copy is scanned as the game's own code). |
| `src/beyondplay-audio.ts` | platform | `loadSound`, `play`, `startMusic`, `setMuted`: sound effects and a music loop (section 5a). Import it; do not edit it. |
| `src/beyondplay-hud.tsx` | platform | `Hud`, `HudRow`, `HudGroup`, `Stat`, `Timer`, `Hearts`, `Meter`, `Callout`, `HudButton`, `Stick`, `Price`, `EndCard`, `Panel`, `FirstPlayCue`, `CUES`, `centreOf`, `LoadingMark`, `setHudTheme`: what shows over the play (section 5b). Import it; do not edit it. |
| `src/cobi-kit.ts` | platform | `CobiKit`: builds the shared bull from the kit on the asset host (section 9). Import it; do not edit it. |
| `src/beyondplay-anim.ts` | platform | `loadClips`, `Animator`: clip packs for the shared bull kit and cross-faded animation states (section 5c). Import it; do not edit it. |
| `src/beyondplay-characters.ts` | platform | `loadCharacter`, `loadClip`, `clipsFor`, `loadDance`: the library's rigged characters and their moves, from the asset host (section 5c). Import it; do not edit it. |
| `src/beyondplay-avatar.ts` | platform | `loadPlayerAvatar`, `loadAvatar`, `DEFAULT_AVATAR`, `fallbackAvatar` (the kit's neutral figure, built from code, for a late or failed avatar): the player's avatar in any kit the game declared, loaded with its moves; a look saved mid-game arrives on `onAvatarChange` (`src/beyondplay-platform.ts`), loaded with `loadAvatar` under a ticket per look (section 5c, The hero); `onPlayerAvatarChange` does the load for a game that only swaps looks (the latest look asked for wins, an older one is released); `loadRoomAvatars`, `loadOpponentAvatar`: the other players' (section 5c), with `crowd: true` each in one draw call. Import it; do not edit it. |
| `src/avatar-kit.ts` | platform | `AvatarKit`, `Avatar`: every BeyondPlay avatar (the two Beyonders, the ape, the platform bull and bear) in its own whole looks (the Beyonders by colour only), and a holder's COBI bull as minted with its collection's wearables, on one skeleton with shared moves and four attachment points (section 5c). Synced from the games repository; import it, do not edit it. |
| `src/crowd-copy.ts` | platform | `crowdCopyOf(root)`: an avatar drawn in ONE draw call, its parts merged into one mesh and one material on the same bones (section 5c). Used by `loadRoomAvatars({ crowd: true })`. Synced from the games repository; import it, do not edit it. |
| `src/beyondplay-save.ts` | platform | `loadSave`, `writeSave`, `flushSave`: progress that follows the player (section 5e). Import it; do not edit it. |
| `src/webkit-image-hardening.ts` | platform | Heals blank `drawImage` on WKWebView. Installed by `main.tsx`. |
| `src/index.css` | platform | Reset, dark background, no text selection, no tap highlight. |
| `tsconfig.json`, `vite.config.ts` | platform | Strict TypeScript; shared Vite settings. |
| `publish.config.json` | game | Listing text (section 8). |
| `CREDITS.md` | game | Every asset and track with author, source and licence. |
| `assets/icon-source.html`, `assets/banner-source.html` | game | Canvas sources for the icon and banner. |
| `src/beyondplay.config.ts` | game | The one config file. The scaffold declares a duel. |
| `src/App.tsx` | game | Mount, HUD, overlays. The scaffold's is the Tap Timing shell, with the hero's lines marked `hero`. |
| `src/scene.ts` | game | The hero: the player's own avatar, drawn in 3D on a see-through canvas over the 2D game (section 5c, The hero). A genre starter replaces it with its own scene; a 2D game with no hero deletes it, with the lines marked `hero` in `src/App.tsx` and the four `player.avatar` entries in the config. |
| `src/game.ts` | game | Deterministic engine. The scaffold's is the Tap Timing engine. |
| `smoke.driver.mjs` | game | How the checks play the game. |
| `src/viewport.ts` | game | Starter helper: `readViewport`, `fitDesign` (one design space, or one per orientation), `watchViewport`, `useViewport`. The scaffold's shell uses it. Edit or delete it. |
| `src/keys.ts` | game | Starter helper: `bindKeys(display.keys, handlers)` and `keysOf(spec)`. Binds keys only; the host prints the key hints. Edit or delete it. |
| `src/vite-env.d.ts` | game | Add `/// <reference types="vite/client" />` when importing images. |

`scripts/emit-manifest.mjs` is shared by every game; `npm run build` calls it
with the game directory after the Vite build.

## 2. `src/beyondplay.config.ts`

Import from `./beyondplay-kit` and export the handles. Edit only the `define*`
arguments. The conformance check imports this file, takes the first export
that has a `submit` function and a `__decl`, and asserts that its submission
lands on the declared board.

```ts
import { defineChallenge, defineSoloGame } from './beyondplay-kit';
import { defineTunables } from './beyondplay-tune';
export const challenge = defineChallenge({ /* fields below */ });
export const game = defineSoloGame({ challenge });
// the game's main numbers, one per line (section 5h):
export const tune = defineTunables({ speed: { value: 8, min: 5, max: 12, step: 0.5, label: 'Speed', unit: 'm/s' } });
// optional, when the view adapts to a wide screen or keys play the game (add defineDisplay
// to the import; see the hosted-build note under defineDisplay below):
// export const display = defineDisplay({ orientation: 'any', input: ['touch', 'mouse', 'keyboard'],
//                                        keys: { move: 'arrows|wasd', jump: 'space' } });
```

### `defineChallenge(decl)` fields

| Field | Type | Meaning | Default |
|---|---|---|---|
| `metricLabel` | string | What the number means on the card: "Score", "Time", "Strokes". | required |
| `lowerIsBetter` | boolean | `true` when the lowest value wins (time, strokes, moves). | `false` |
| `seed` | boolean | `true` when content varies per play. The platform mints a shared seed. | `false` |
| `modeLabel` | string | Label for a multi-mode game ("Speed Run"). | `metricLabel` |
| `instanceKind` | `'static' \| 'daily' \| 'random' \| 'rotating'` | How content rotates. | `'random'` when `seed` is true, else `'static'` |
| `minValue` | number | Lowest accepted value; the server rejects values outside the bounds. | none |
| `maxValue` | number | Highest accepted value. | none |
| `id` | string | Internal. The platform assigns one board per game; do not set. | `'highscores'` |

`defineChallengeBoard` is a deprecated alias of `defineChallenge`.

### Handles and helpers

- `challenge.submit(score)`: report a finished run. The kit calls
  `window.BeyondPlay.gameOver({ score, board, sortOrder })` with the declared
  direction. Call it exactly once per run.
- `challenge.progress(score)`: optional live score on the way up. It animates
  the native duel strip and is a no-op outside a duel.
- `defineSoloGame({ challenge, uses })` returns `{ endRun(score), match }`.
  `endRun` forwards to `challenge.submit` when a challenge is passed, else to
  `gameOver` on the default board. Omit `challenge` (or pass `null`) for a
  game that is not duel-able; the manifest then says `playerMode: 'single'`.
  `uses` names the platform capabilities the game asks for (section 9); the
  manifest carries them as `uses`.
- `declareUses(names)`: the same declaration without `defineSoloGame`.
- `defineDisplay(decl)`: how the game is shown and played on a large screen.
  Every field is optional: `orientation` (`'portrait'`, the default; `'any'`
  when the view adapts to a wide screen too; `'landscape'` when it cannot
  play in portrait), `input` (default `['touch', 'mouse']`, which always
  stay; add `'keyboard'` when keys drive the game; `'gamepad'` is reserved)
  and `keys` (verb to key spec, `{ move: 'arrows|wasd', jump: 'space' }`; the
  grammar is in `docs/display.md`). It only records the declaration for
  `buildManifest()` and returns it with the defaults filled (`GameDisplay`),
  so the shell can `import { display } from './beyondplay.config'` and
  `bindKeys(display.keys, ...)` from `src/keys.ts`. Nothing touches `window`.
  A game that declares nothing gets `DEFAULT_DISPLAY`, a phone-only game:
  every listed game plays on a phone and on a desktop, so it declares
  `'keyboard'` with the keys that play it (`DISPLAY_PHONE_ONLY`, listing tier,
  otherwise), as the template does. The hosted build keeps the platform's own
  copy of the kit: `get_contract`'s Display section says when it accepts
  `defineDisplay`.
- `getMatch()`: the shared duel instance or `null` for a normal play. Fields:
  `seed`, `challengeId`, `mode` (`'score_duel'` in v1), `opponentScore`,
  `opponentName`, `metricLabel`, `lowerIsBetter`.
- `onMatchResult(cb)`: subscribes to `bp_match_result` messages; `cb`
  receives `{ outcome: 'win' | 'loss' | 'draw' | 'pending', yourScore,
  opponentScore }`. Optional; the native strip shows the result regardless.
  Returns an unsubscribe function.

### Worked declarations

Highest score wins on a procedural course (flick-hoops, coil):

```ts
defineChallenge({ metricLabel: 'Score', lowerIsBetter: false, seed: true,
                  instanceKind: 'random', minValue: 0, maxValue: 8000 });
```

Lowest time wins on a fixed course:

```ts
defineChallenge({ metricLabel: 'Time', lowerIsBetter: true, seed: false,
                  instanceKind: 'static', minValue: 1, maxValue: 600 });
```

Set `maxValue` just above the best an honest run can reach, worked out from the game's own numbers
(run length, top speed, points per pickup), and change it whenever they change; the shipped games
use 8000 (ten baskets) and 4000 (a sixty second runner). A challenge with no bound on its winning
side is `GAME_SCORE_UNBOUNDED` (review tier): the server rejects a value past the bound, so a bug
that lets a score run free never reaches the board.

**A run always ends, and no score is free** (`GAME_RUN_NEVER_ENDS`, review tier). Two ways a game
breaks this, both seen in a shipped runner whose best run reached 109,000 for nothing:

- The content runs out. A course planned once to a fixed length ends somewhere, and past its end
  there is nothing to hit. End the run by the clock, or plan the content a chunk at a time ahead of
  the player, each chunk its own stream of the seed, so there is always more and both duelists
  still get the same course.
- The difficulty goes flat. In an endless game keep one thing rising for as long as a run can last
  (the speed, how little room an obstacle leaves) until nobody gets through.

Try the game with a driver that never misses: its run must still end.

## 3. `dist/beyondplay.json`

`node scripts/emit-manifest.mjs games/<slug>` bundles
`src/beyondplay.config.ts` with esbuild, runs it in Node, and writes the
result of `buildManifest()`. `npm run build -- games/<slug>` runs it after
`vite build`.

Duel game:

```json
{
  "playerMode": "duel",
  "challenge": [{
    "id": "highscores",
    "boardId": "highscores",
    "mode": "score_duel",
    "modeLabel": "Score",
    "metricLabel": "Score",
    "valueFormat": "INTEGER",
    "sortOrder": "higher-wins",
    "aggregation": "best",
    "instanceKind": "random",
    "needsSeed": true,
    "fairnessTier": "bounded",
    "minValue": 0,
    "maxValue": 8000
  }],
  "defaultUnitId": "highscores",
  "display": { "orientation": "portrait", "input": ["touch", "mouse"], "keys": {} }
}
```

Derivation:

| Manifest field | From |
|---|---|
| `id`, `boardId`, `defaultUnitId` | `decl.id`, else `'highscores'` |
| `sortOrder` | `'lower-wins'` when `lowerIsBetter`, else `'higher-wins'` |
| `instanceKind` | `decl.instanceKind`, else `'random'` when `seed`, else `'static'` |
| `needsSeed` | `true` when `seed` is true or `instanceKind` is not `'static'` |
| `fairnessTier` | `'bounded'` when `minValue` or `maxValue` is a number, else `'deterministic'` |
| `minValue`, `maxValue` | copied when numbers |
| `valueFormat`, `aggregation`, `mode` | fixed: `INTEGER`, `best`, `score_duel` |

Solo game with no challenge:
`{ "playerMode": "single", "challenge": null, "defaultUnitId": null, "display": { ... } }`.

Every manifest carries `display`, after `defaultUnitId` and before `uses`
(key order: `playerMode`, `challenge`, `defaultUnitId`, `display`, `uses`),
with the defaults filled when the config declares nothing. A game declaring
`defineDisplay({ orientation: 'any', input: ['touch', 'mouse', 'keyboard'],
keys: { move: 'arrows|wasd', jump: 'space' } })` emits:

```json
"display": { "orientation": "any", "input": ["touch", "mouse", "keyboard"], "keys": { "move": "arrows|wasd", "jump": "space" } }
```

| `display` field | From |
|---|---|
| `orientation` | `decl.orientation`, else `'portrait'` |
| `input` | `decl.input` with duplicates removed, else `['touch', 'mouse']` |
| `keys` | `decl.keys` (a copy), else `{}` |

The kit fills defaults and nothing else: a declared value of the right type
stays in the manifest as written, so the validator can name a bad one
(`DISPLAY_*`, `docs/display.md` section 8); a missing field, or one of the
wrong type (an `input` that is not a list, `keys` that are not an object, a
null `orientation`), gets its default. Hosts
read it through `normalizeDisplay` (`tools/beyondplay-check/src/game-display.js`;
the semantics and vectors are in `docs/display.md` section 5), and the report
records the result as `facts.display`.

If the config fails to build, the emitter writes the solo manifest, with the
default `display`, plus an `emitError` string and prints a boxed
`MANIFEST EMIT FAILED` error.
`check-build`, `conformance` and the hosted check all fail on `emitError`.
Conformance also fails when `instanceKind` is `random` and `needsSeed` is
`false`, and when the file on disk differs from what the config declares.

A config that declares `uses` adds `"uses": ["share"]` to either shape; a
config that declares nothing omits the field. A config that calls `defineStore`
adds `"store": { "items": [{ "id", "name", "blurb", "image", "price" }] }` and
`"store"` to `uses` (section 5f).

## 4. The runtime SDK: `window.BeyondPlay`

Installed by `src/main.tsx` before the game mounts.

| Member | Effect |
|---|---|
| `match` | `window.BeyondPlayMatch` or `null`. |
| `ready()` | Posts `{ type: 'bp_ready' }`. The kit's lifecycle calls it at Ready (section 4a); a game calls `lifecycle.firstFrame()` instead, and a game's own `ready()` call is taken as its first frame. |
| `gameOver({ score, board?, sortOrder? })` | Posts `{ type: 'bp_game_over', score, board }`, then writes the leaderboard (the published shell does this through the platform's data SDK; the kit's local copy only posts `bp_score_submitted`). Non-finite scores are ignored. |
| `progress({ score, board? })` | Posts `{ type: 'bp_progress', score, board }`. |
| `haptic(kind)` | Posts `{ type: 'bp_haptic', kind }`. Kinds: `impact-light`, `impact-medium`, `impact-heavy`, `success`, `warning`, `error`, `selection`. |
| `on('play_again', cb)` | Runs `cb` when the parent posts `{ type: 'bp_play_again' }`. |
| `request(name, params)`, `capabilities`, `can(name)`, `onCapabilities(cb)`, `apiVersion` | The capability bridge, installed by `index.html` before the shell (section 9). Use `src/beyondplay-platform.ts` rather than these directly. |

Every post goes to `window.ReactNativeWebView.postMessage` (the app) and to
`window.parent.postMessage(message, '*')` (the feed). Outside an embedding
parent nothing is posted, which is why the smokes embed the game in an
iframe.

Messages the game receives from the parent:

| Type | Meaning |
|---|---|
| `bp_play_again` | Restart in place (the lifecycle moves to `replay`). |
| `bp_boot` | `{ firstPlay, cue }`: the boot context when the host could not put it in the URL (`bp_first`, `bp_cue`); the URL wins. Read by the lifecycle. |
| `bp_match_result` | `{ result: MatchResult }` once a duel resolves. |
| `bp_tune` | `{ values?: { [key]: number } }`: the preview changes tunables live (section 5h); honoured only in a dev build or under `bp_test=1`, answered with `bp_tunables`. An empty one is a question. |
| `accelerate:auth` | Auth proof from an allowed parent origin (the platform's origins and their subdomains); handled by `main.tsx`, never by the game. |

Messages the game sends: `bp_ready`, `bp_game_over`, `bp_progress`,
`bp_haptic`, `bp_score_submitted` (after the leaderboard write), and from the
lifecycle (section 4a) `bp_lifecycle` `{ phase, at }` once per phase change,
`bp_first_input` `{ at }` on the first meaningful input of each run and
`bp_first_success` `{ at }` on the first successful interaction of the load
(`at`: ms since the page's time origin), and from the tunables (section 5h)
`bp_tunables` `{ tunables, values }` once at boot and in answer to every
`bp_tune`, in a dev build or under `bp_test=1` only.

### URL parameters read by the shell

| Parameter | Effect |
|---|---|
| `bp_seed` | The duel seed. With `bp_match`, builds `window.BeyondPlayMatch`. Also seeds `Math.random` and `crypto.getRandomValues` through the bootstrap in `index.html`. |
| `bp_match` | The challenge id. |
| `bp_mode` | Match mode; defaults to `score_duel`. |
| `bp_opp_score`, `bp_opp`, `bp_metric`, `bp_lower` | Opponent score and name, metric label, `1` when lower wins. |
| `bp_test` | `1` enables the test hook (section 6). Smokes load `/?bp_test=1&bp_seed=<seed>&bp_match=smoke`. |
| `bp_first` | `1` when this is the player's first play of the game (per account; per device for a guest). Read by the lifecycle. |
| `bp_cue` | `1` when the player is in the first-play cue's arm of the experiment (absent: no cue). The cue shows only with both. |
| `bp_tune` | `speed:10,lives:2`: tunables' values at boot (section 5h), in a dev build or under `bp_test=1` only; a published build ignores it. |

The seed bootstrap is a safety net that the platform injects before every
published bundle; the template keeps a byte-identical copy. Do not rely on the
seeded `Math.random` for gameplay: derive a local PRNG from
`getMatch()?.seed`, salted with a game-specific string, so a restart
re-derives the same course (the global stream would have advanced).

## 4a. The lifecycle

`src/beyondplay-lifecycle.ts` owns one lifecycle for every game:
Preload, Ready, Safe opening, Active play, Game over, Replay.

```ts
import { lifecycle, registerTestHook } from './beyondplay-lifecycle';

lifecycle.need('avatar', scene.loadCharacter(), () => scene.showFallback()); // the first screen waits for it
lifecycle.firstFrame();               // in the first frame, after the first real draw
if (lifecycle.running()) step();      // the loop, and every input
lifecycle.input();                    // a meaningful input (not a scroll, not the sound button)
lifecycle.success();                  // the first thing that went right: a coin, a tower, a hit
if (lifecycle.safe()) forgive();      // the first run's safe opening
```

| Phase | When | What the game does |
|---|---|---|
| `preload` | From boot until every `need()` has loaded, or the loading timeout (`LOADING_TIMEOUT_MS`, 8 s after the first frame; 12 s after navigation at the latest). At the timeout each late need gets its fallback. | Draws; nothing scores, damages or ticks (`running()` is false). The HUD kit shows its loading mark. |
| `ready` | Loaded. The kit calls `BeyondPlay.ready()`: `bp_ready` means the hero is on screen. | Waits while the card is below the fold or the page is hidden. |
| `opening` | The first run of the load, in view, until the first `input()` or 12 s of play (`SAFE_OPENING_MS`). | Plays and forgives: `safe()` is true, so no damage and no loss. Count it in engine steps (a duel replays the same). |
| `active` | The first run after its opening. | Plays. |
| `over` | The end card is up (the kit's `EndCard` calls `over()`). | Stops stepping. |
| `replay` | Every later run (the end card's Play again and `bp_play_again` call `replay()`). | Plays; no safe opening. |

`running()` is also false while the page is hidden and while a framed card is
scrolled fully out of view; it is the pre-boot hold. Under `?bp_test=1` it is
always true and there is no safe opening. The 52 and 64 px `HudButton`s and the
`Stick` call `input()` for you. `<html>` carries `data-bp-phase` and
`data-bp-kit`. `lifecycle.boot` is the host's boot context (`bp_first`,
`bp_cue`). The kit reads the player's best (`player.stats`) when each run
starts, for the end card: declare `'player.stats'` in `uses`.

## 5. The haptics helper

`import { haptic } from './haptics'` and call `haptic('success')` on discrete
player-caused moments from `App.tsx` event callbacks, never from `game.ts`
and never per frame. The shell owns routing, the user preference and the
throttle (at least 50 ms spacing plus a per-second burst cap); a dropped
haptic is correct behaviour. Never call `navigator.vibrate` or a Telegram
haptics API directly.

## 5a. Sound, music and the asset library

A game should have sound: a small set of effects (tap, hit, pickup, win, lose) and one music loop.
Take them from the platform's asset library before making your own:

- On the creator MCP, `search_assets` finds ready, licensed parts (sound effects, music loops by
  mood, sprites, tiles, UI pieces, the bull kit, rigged characters and their moves) and `add_asset`
  gives, for one result, the file's address, where it goes in the game
  (`public/assets/library/<pack>/...`), how to use it and the exact line for `CREDITS.md`. Search
  first; draw, generate or record only when nothing fits. On a miss, `generate_sound` and
  `generate_music` make one for the game (paid in B-Bucks once made), and `search_moves` and
  `add_move` a character move.
- Small files (art, sound, music) are copied into the game. 3D (the bull kit, the characters and
  their moves) is loaded from `assets.beyondplay.xyz` at run time and never copied, so the game stays
  inside the weight limits: `add_asset` answers with the address, a loader snippet and, for a move,
  the characters it plays on.
- Every file under `public/assets/library/` needs its line in `CREDITS.md`, tagged
  `[library: <id>]` (`GAME_LIBRARY_CREDIT_MISSING`, listing tier). Assets that are not from the
  library keep the existing rule: owned, CC0 or commercially licensed, and named in `CREDITS.md`.

Play audio through `src/beyondplay-audio.ts`, which keeps the rules for you:

```ts
import { loadSounds, play, startMusic, setMuted } from './beyondplay-audio';

// after the first frame
loadSounds({ coin: '/assets/library/sfx-core/coin/coin-01.ogg', hit: '/assets/library/sfx-core/hit/impact-01.ogg' });
startMusic('/assets/library/music-modern/loop/electro-runner.ogg', { volume: 0.4 });

play('coin');            // on the event, in src/App.tsx, never in src/game.ts
setMuted(true);          // the game's mute control
```

Nothing sounds before the player's first touch (music waits for it); audio loads after the first
frame and never blocks play; the game goes quiet when its card scrolls away; the checks run silent
under `?bp_test=1`. Budgets: a sound set under 1 MB, a music loop under 1.5 MB. Sound is look and
feel only: the simulation never reads it.

## 5b. The HUD kit

Build everything that shows over the play from `src/beyondplay-hud.tsx`: it is sized for a thumb,
readable over a dark or a bright scene, clear of the notch and the home bar, and it adapts to a
large screen and a keyboard without any work in the game.

```tsx
import { Hud, HudRow, HudGroup, Stat, Timer, Hearts, Meter, Callout, HudButton, Stick, EndCard, setHudTheme } from './beyondplay-hud';

<Hud>
  <HudRow at="top"
    left={<><Stat value={score} large /><Hearts value={lives} max={4} /></>}
    center={<Timer seconds={left} />}
    right={<><HudButton icon={muted ? 'mute' : 'sound'} label="Sound" onPress={toggleMute} /><Stat icon="gem" value={gems} /></>}
    wide={<Meter value={xp} max={xpToNext} label="Level 1" />} />
  <Callout text={event} />
  <HudRow at="bottom"
    left={<Stick onMove={(x, y) => input.set(x, y)} keys="wasd" />}
    right={<HudGroup gap={12}>
      <HudButton icon="shield" label="Shield" size={52} cooldown={shieldCd} keyHint="E" onPress={shield} />
      <HudButton icon="dash" label="Dash" size={64} lit keyHint="Space" onPress={dash} />
    </HudGroup>} />
</Hud>
{over && <EndCard score={over.score} title="Victory" reason="The Bear Storm caught you" lines={['52 streak']} onPlayAgain={restart} onShare={canShare ? share : undefined} />}
```

The layout, on every screen:

- **Top row is status** (what the player has): the score top left, time top centre, sound top
  right. At most five pieces, and one line across the full width (`wide`) for a level or boss bar.
  On a phone a third of the width is about one `Stat`: a second one in the same cell goes in a
  `HudGroup`, which wraps it onto a second line.
- **A `Stat` is a number and at most one short word** (`<Stat value={pairsLeft} label="Pairs" />`),
  never words in `value` or a phrase in `label`: a longer pill crowds its neighbours.
- **`Timer` counts down** and turns to the danger colour for the last seconds; time spent is
  `<Timer seconds={elapsed} up />`, which never warns.
- **A `Stat` fits its cell:** a long number shrinks (to 12 px at the least) so 99,999 never runs
  into its neighbours on a 390 px phone, and the middle cell takes at most 46% of the row.
- **The end card gets the basics right:** the title and a "New best" badge side by side; the best
  it compares with is the platform's (`player.stats`, read when the run started), with `best` as
  the fallback where the platform does not answer, so a game that saves its best late never shows
  a wrong "New best"; `reason` says in a few words what ended the run; a tap, Enter or Space press
  Play again (the keys from 600 ms after it shows). Pass `lowerIsBetter` when the challenge
  declares it (moves, seconds, strokes), so "New best" shows for a lower score.
- **A panel is the kit's `Panel`:** `<Panel title="Garage" onClose={close}>...</Panel>` scrolls by
  touch and wheel inside a page that never scrolls, keeps Back pinned and closes on Back, Escape or
  a tap outside.
- **Bottom row is controls** (what the player does): movement under the left thumb, one 64 px
  action and at most one 52 px second action under the right. A one-thumb game needs no controls
  at all: the whole screen is the button.
- **The middle stays empty**, except a `Callout` of one or two words for a moment.
- **One lit element at a time** (`lit`, or `tone="lit"`): the thing that matters right now.
- Nothing in the kit starts or pauses a game, and nothing explains it in front of play; the game
  adds none of those. One first-play cue teaches the first action while the player does it:

  ```tsx
  <FirstPlayCue {...CUES.towerDefence({ at: () => ringOnScreen(0) })} />           // a ring pulses, a hand taps
  <FirstPlayCue {...CUES.runner({ at: playerOnScreen, toward: firstCoinOnScreen })} /> // a swipe toward the coin
  ```

  `at` is a screen point in CSS pixels, a function that answers one every frame, or an element
  (`centreOf('[aria-label="Jump"]')`). Presets: `runner` (swipe toward the first collectible),
  `towerDefence` (the first build ring pulses), `shooter` (the first target ringed), `racer`
  (steer side to side), `platformer` (one safe jump), `tap`. It shows only with `bp_first=1` and
  `bp_cue=1`, only in play (never in Preload or below the fold), at most three words, under 15% of
  the screen, out of the HUD rows, a key cap instead of the hand for a keyboard player; it clears
  only on `lifecycle.success()` and comes back once after an idle spell. In-play cues: `lit` on the
  control that matters, one `Callout` word at the moment it matters.
- While the game preloads, `<Hud>` shows the kit's loading mark (a small ring, no words) over the
  scene. It is the only loading state a game has.
- The platform's checks find the pieces by `data-bp`: `hud`, `hud-row`, `stat`, `timer`, `hearts`,
  `meter`, `callout`, `hud-button`, `stick`, `price`, `endcard`, `play-again`, `panel`,
  `panel-back`, `cue`, `loading`.
- A control fires on touch-down and never moves the player itself: it records an input the
  engine reads at its next step.

On a desktop and in full screen (where the platform plays the game on a landscape stage):

- The HUD **grows with the stage**, from 1 at phone size to 1.5 at 720 px and taller, and stays
  in the corners; it never stretches across a wide screen and nothing is re-laid out by the game.
- **Keys replace thumbs.** A `HudButton` with `keyHint` shows its key cap while the player uses a
  keyboard, and a `Stick` with `keys` gives way to its keys, which fade after the first press. A
  touch brings the stick back. The game reads the keyboard itself and declares the keys.
- **The host owns the frame**: Full screen, Esc, the key hint line under the title, and the
  result card with Play again (`R`) on the desktop. A game draws no full-screen button, no title
  and no key instructions of its own.
- Keep the play itself inside the centre 4:3 of a wide stage, so nothing the player must see sits
  under the corners' HUD at any aspect from 9:19.5 to 21:9.

`setHudTheme({ lit: '#35e0c8' })` changes the kit's colours for one game (ink, lit, open, danger,
smoke, line, font); call it once before the first render. The file itself is platform-owned: an
edited copy is `GAME_TEMPLATE_FILE_MODIFIED`. A game that draws its own HUD is noted for the
reviewer (`GAME_HUD_NOT_KIT`, review tier). Ask the platform for a piece the kit lacks.

## 5c. Character animation

A character that snaps from one pose to the next reads as cheap. Play the shared bull (the COBI kit,
`src/cobi-kit.ts`) through `src/beyondplay-anim.ts`, which blends every change of state:

```ts
import { Animator, loadClips } from './beyondplay-anim';

const clips = await loadClips('runner');           // a platform pack, or the address of a .glb of your own
const anim = new Animator(bull.root, clips, {
  run:   { clip: 'run' },
  jump:  { clip: 'run-jump', loop: false },        // holds its last pose until the game says it landed
  slide: { clip: 'run-slide', loop: false, then: 'run' },
  hit:   { clip: 'hit-react', loop: false, then: 'run' },
  down:  { clip: 'knockout', loop: false },
});
anim.play('run');
anim.play('jump');                                 // on the engine's event, in the shell
anim.setSpeed('run', speed / 8.5); anim.update(dt); // every frame, on the render clock
```

- Every change of state cross-fades (0.18 s unless the state says otherwise). A one-shot state
  (`loop: false`) holds its last pose, or moves on to its `then` state by itself.
- Clips play in place: the engine alone decides where the character is. Animation is look only:
  it runs on the render clock and the simulation never reads it.
- Give every character at least: a loop for moving, one for each thing the player does (jump,
  slide, attack), a reaction to being hit, an end for losing and one for winning.
- The packs are loaded from the asset host at run time, after the first frame, and are never
  copied into the game: `runner` (idle-neutral, run, run-jump, run-slide, hit-react, knockout,
  victory; 479 KB). Never hold the first frame for them, and never draw a placeholder shape in a
  character's place: leave it out until it is in, and declare the hero with `lifecycle.need`.

### The hero: the player's own avatar

In a 3D game where the player controls a person or an animal, the hero is the player, as the look they
chose in the app; never build the hero from shapes. People and animals come from the library; creatures
it lacks (aliens, slimes, drones), vehicles, props and scenery may be built from shapes. The template's
`src/scene.ts` and every genre starter (section 5d) already play the player's avatar; build yours the
same way.

- Declare every avatar kit, so the player shows as whatever they chose: `uses: ['player.avatar:beyonder',
  'player.avatar:ape', 'player.avatar:bull', 'player.avatar:bear']` on `defineSoloGame`. Without it the
  platform answers nothing and every player gets the pink Beyonder.
- `loadPlayerAvatar()` (`src/beyondplay-avatar.ts`), after the first frame, declared with
  `lifecycle.need('avatar', scene.loadCharacter(), () => scene.showFallback())`. Its place stays
  empty until it is in: never a capsule, a box or any other placeholder shape, which every player
  reads as a broken character. Play waits for it up to the loading timeout, and the platform keeps
  the game's cover up meanwhile; a load still going then, or one that fails, shows the kit's
  neutral figure (`fallbackAvatar()`), and the player's own swaps in when it arrives. Never draw your own loading screen for it. A look the
  player saves while the game runs arrives through `onAvatarChange` (`src/beyondplay-platform.ts`):
  load it with `loadAvatar` and give every look a ticket when it is asked for, so a slow load that
  finishes after a newer one is dropped. Swap in one step, and release a look (`kitAvatar?.release()`)
  once its replacement is on screen and when the hero goes. Where no host answers (a local run, a
  draft opened on its own), it shows a default: the kit's own free look for a game that asks for one
  kit (`loadPlayerAvatar({ kit: 'bull' })` shows `bull-01`; `KIT_DEFAULTS` lists them), the pink
  Beyonder otherwise.
- Leave `fallback` out: the default is already right. If a game names one, its `id` is a library
  character (`bull-01`, `ape-07`, `bear-street-teddy`, `beyonder-pink`), never a kit's name: `bull`,
  `bear` and `beyonder` are not characters. One that cannot load gives way to the kit's default.

```ts
let asked = 0, shown = 0;
const show = (next: LoadedAvatar, ticket: number) => {
  if (ticket < shown) { next.kitAvatar?.release(); return; }   // an older look that finished late
  // take the old look off, put next.character.root on, release the old look
  shown = ticket;
};
onAvatarChange((avatar) => {
  if (!avatar) return;
  const ticket = ++asked;
  void loadAvatar(avatar).then((next) => show(next, ticket)).catch(() => {});
});
const ticket = ++asked;
loadPlayerAvatar().then((me) => show(me, ticket)).catch(() => show(fallbackAvatar(), 0)); // never a placeholder shape
```

- A character the creator names (a ninja, a cat, a knight, a robot) is not a mascot: the player's
  avatar plays that role, with a name, and at most small props on its head, back or hand attachment
  points (a cap, small horns, a badge, a held item, a cape that hangs behind and does not cover the
  body). Its face and body stay recognisable as the player's own avatar: nothing that covers the face
  or head (no hood, mask or helmet), nothing worn over the body (no suit, armour or shell), never a
  body-covering mesh or a replacement body, and no tail or other piece that makes it look like a
  different character. Never hide, recolour, rescale or swap any part of the avatar's look to play the
  role. If the creator asks for a full costume, keep the avatar visible and offer small props instead
  (or a mascot only if they insist the hero must not be the player's avatar). `kind: 'mascot'` is only
  for a game about one specific established character of its own (a brand's mascot, like the penguin or
  the fox), or when the creator insists the hero must not be the player's avatar; `kind: 'vehicle'` only
  when the player controls a vehicle (a bike, a board, a ship), not a character. Either keeps its own
  hero and says so in the config, with a reason of at most 140 characters:
  `defineSoloGame({ ..., hero: { kind: 'mascot', reason: 'Pip the penguin is the game' } })` (or
  `kind: 'vehicle'`; `declareHero({ kind, reason })` in a config with no `defineSoloGame`). Write it as a
  literal (a const is read too). The manifest carries it as `hero`, and the checks show the reviewer its
  kind and reason (`GAME_HERO_DECLARED`, an info line). This config `hero` is not the listing art's hero:
  the creator MCP's `set_game_hero` picks the picture on the game's card, a different thing. A 3D game whose hero is a character but not the player's avatar, and
  that declares no such hero, is refused at listing (`GAME_HERO_NOT_AVATAR`); so is one that loads the
  avatar but declares no avatar kit. The check looks at the hero only: enemies, other characters and
  crowds are the game's own, and a 2D game is never looked at.
- The game owns the hitbox: one fixed capsule or box for every avatar, never sized from the model. Every
  avatar is about 1.75 to 2 m tall, feet at y = 0, facing +Z; moves play in place.
- Which looks a game shows (`GAME_AVATAR_LOOKS_GIVEN`, review tier): the player as the look they chose, and a
  holder may pick among the COBI bulls they hold (`player.items:cobi`, built as minted). The platform's other
  looks are unlocked in the app's avatar locker or in a game's shop window, so a game never hands them out. The
  game's own characters (its mascots, its rivals, its guides) are its own to give.
- The shop window (`src/beyondplay-avatar.ts`): `const looks = await loadLooks()` is the platform's looks in the
  kits the game declared, `owned` (the player may wear them) and `locked` (they may still unlock them; each with
  its `price` in B-Bucks), every card with its `name`, its `picture` and its `avatar` (`loadAvatar(card.avatar)`
  builds it). Null signed out and outside a published game: show nothing then. Let the player play as an owned
  look in your game (keep their choice with `player.save` if you like); show a locked one only on a stand or in a
  picture, never played in. On a press on a locked look, `await unlockLook(card)`: the platform opens its own
  sheet over the game and sells it there (the game's creator earns 25% of the sale), and it resolves with
  `outcome: 'unlocked'` (or `'owned'`) once the look is theirs; it rejects with code `'cancelled'` when they close
  the sheet (signed out, it asks them to sign in first) and `'unavailable'` where the look is not sold: until a
  reviewer approves the game (the locked looks are listed, so you can build and test it), and in a live room.
  Catch both and carry on. The sheet offers "Wear it now":
  then `onAvatarChange` brings the new look. Call `loadLooks()` again afterwards for the cards. Never open
  it by itself, at a game over or in the middle of a run.
- The avatar is look only: whatever the player wears (a platform look, a holder's own COBI) never changes how a
  run plays. Abilities belong to the game's own characters, open to every player, or to store items (section 5f).
- Budget: with every character loaded, the scene stays inside the 3D budget (at most 60 draw calls and
  300k triangles; `npm run smoke:perf` measures it). A character costs 2 to 10 draw calls and about
  15,000 to 60,000 triangles (a Beyonder is the lightest, a dressed ape the heaviest): give the world
  at most 30 draw calls and 150k triangles, and the characters the rest, the hero and one or two others.
- Other players are their own avatars too. In a live room, `await loadRoomAvatars()` is everyone else
  in it, in seat order, each with the room's `playerId` and `seat` (the ones `match.live.players`
  carries) and `loaded`, the look they chose; in a duel, `await loadOpponentAvatar()` is the opponent's,
  once both players accepted it. Both are empty or null in a bot match, signed out, outside a published
  game and when the host does not answer in time, and a look that fails to load is left out: draw a
  library character for any seat not listed, and bots always, never a placeholder shape. Shown whole, each costs what the hero does, so pass
  `crowd: true` for everyone but the hero: each other player is then its one-draw crowd copy
  (`src/crowd-copy.ts`), every part merged into one mesh with one material on the same bones, so it costs
  ONE draw call (instead of 2 to 12) with the same triangles, colours, shine and glow, the same root, bones,
  clips and points (some texture detail and soft see-through edges are lost). Release it with the avatar
  (`loaded.crowd?.release()`); a look that cannot be copied stays whole (`crowd` absent). `max` still caps how
  many load. A holder's own token is never another player's traits in your game: it arrives as the
  platform's bull.

### Characters and moves from the library

The library holds rigged characters and a set of moves for each, on the asset host; search it first
(`search_assets` with `kind: "character"` or `kind: "animation"`, and `playsOn` for one character's
moves). `src/beyondplay-characters.ts` loads them, and the `Animator` above plays them:

```ts
import { clipsFor, loadCharacter } from './beyondplay-characters';
import { Animator } from './beyondplay-anim';

const ape = await loadCharacter('ape');            // 1.75 m, feet at y = 0, faces +Z
scene.add(ape.root);
const clips = await clipsFor(ape, ['idle', 'walk', 'sit', 'wave', 'fall', 'dance-ymca']);
const anim = new Animator(ape.root, clips, {
  idle: { clip: 'idle' },
  walk: { clip: 'walk' },
  wave: { clip: 'wave', loop: false, then: 'idle' },
});
// the player's own avatar, in any kit the game declared (uses: ['player.avatar:beyonder', 'player.avatar:bull', ...]):
//   const me = await loadPlayerAvatar();  scene.add(me.character.root);  const myClips = await me.clips(['idle', 'walk']);
//   onAvatarChange((a) => { if (a) void loadAvatar(a).then(swap); });  // take a ticket per look: section 5c, The hero
// the kit bull plays the bull's moves the same way:
const bullClips = await clipsFor({ id: 'bull', root: bull.root }, ['idle', 'sit', 'wave']);
```

- Characters: `ape`, `beyonder-pink`, `beyonder-green`; the five bears (`bear-karate-panda`,
  `bear-street-teddy`, `bear-lava-beach`, `bear-caveman-brute`, `bear-zombie-pirate`); the eighteen
  dressed apes (`ape-01` to `ape-18`); the five bulls (`bull-01` to `bull-05`); and `bull` (its body is
  the kit, `src/cobi-kit.ts`). The Beyonders, dressed apes, bulls and bears also come as a light version
  for crowds (`<id>-lite`: the same bones and moves, fewer triangles).
- Moves, the same names for every character:
  - everyday: idle, walk, run, jump, sit, sit-down, stand-up, fall, land, glide, wave, point, clap, cheer;
  - played once: die (falls backwards and stays down), hit, stunned (falls down dazed and stays down),
    get-up, punch, kick, slash, throw, cast, block, dodge, roll, slide, pick-up;
  - loops: crouch, crouch-walk, walk-back, strafe-left, strafe-right, push, carry.

  There is no shooting move. Each character has its own file for each; a move plays on the character it
  was made for. A bear, a dressed ape or a bull plays its family's set (the catalogue lists them under
  `bear`, `ape-kit` and `bull`, its `meta.movesFrom`), and `clipsFor` finds it through the character:
  pass the loaded character itself, never a hand-made `{ id }` for a library character. Dances that play
  on any of them: backflip, victory, dance-hiphop, dance-samba, dance-slide, dance-ymca.
- Moves play in place, except: the two sit transitions travel by a distance in the move's record
  (`meta.travel`), so the game can move the character with it; die and get-up keep their own travel
  (`meta.inPlace` false).
- The loader finds the files through the library's index, so a character or move added to the library
  is there for every game with no change to the template.

### Avatars: bodies, outfits and collectibles

`src/avatar-kit.ts` builds the platform's avatars on one skeleton (the bull's 65 bones), from the
avatar catalogue on the asset host. Two kinds, never mixed:

- **BeyondPlay avatars**, by `body`: `beyonder`, `beyonder-f`, `ape`, `bull`, `bear`, each worn in one
  of its own looks (`avatars.looks(body)`), whole, the way players get them: fur and outfit together.
  The ape's looks are the eighteen dressed apes players have (`ape-01` to `ape-18`), each with its own
  fur; the bull's and the bear's include the five bulls and the five bears players have (`bull-01` to
  `bull-05`; `karate-panda`, `street-teddy`, `gold-boss`, `neon-raver`, `silver-ops`), each on
  the same bones, worn whole (it takes no item, fur or other look: build another avatar). The
  Beyonders are the worlds' two originals, each one model with its clothes painted on: their looks are
  colours of it (`pink`, `gold`, `sky`, `black` on `beyonder-f`; `green`, `orange`, `red`, `navy` on
  `beyonder`), and they take no item, ever. Their screens show their face. Under the ape's, the bull's
  and the bear's outfits the skin is not drawn, and the body is one draw call whatever it wears.
- **Collectibles**, by `collection`: a holder's COBI bull from the traits of its `player.items`
  item, exactly as minted (built by `src/cobi-kit.ts`), wearing only its collection's wearables
  (`avatars.wearables('cobi')`: the back pieces and the Pumpkin Head). No BeyondPlay item goes on a
  collectible and no collectible wearable on a BeyondPlay avatar.

```ts
import { AvatarKit } from './avatar-kit';
import { Animator } from './beyondplay-anim';

const avatars = await AvatarKit.load();
const me = await avatars.build({ body: 'beyonder-f', look: 'pink' });   // a whole look; an ape: { body: 'ape', look: 'ape-07' }
scene.add(me.root);                                                      // about 1.75 to 2 m, feet at y = 0, faces +Z
const clips = await me.clips(['idle', 'walk', 'run', 'jump', 'wave', 'dance-ymca']);
const anim = new Animator(me.root, clips, { idle: { clip: 'idle' }, run: { clip: 'run' } });
await me.wearLook('gold');                // another whole look (hers: a colour; an ape's brings its fur)
me.point('rightHand').add(torch);         // 'head', 'back', 'rightHand', 'leftHand': metres, moving with the bone
const bull = await avatars.build({ collection: 'cobi', traits: item.traits, wear: ['quester'] });
// on game over, for each: scene.remove(a.root); a.release();
```

- Every body plays the same move names (above), each in its own style: the ape and the Beyonders
  their own moves, the bull, the bear and the collectibles the library's bull moves (hip travel
  scaled to the body's height); the dances are shared, retargeted onto each body (`me.moveSet`
  names the set). `me.fit(clips)` fits clips made for the kit bull (`loadClips('runner')`) to any
  body, so a game's own moves play on every avatar. Ask for clips before the first move plays.
- `build()` and `wearLook()` reject a look the body does not have; of two quick changes, the later
  is what shows. Single items (`wear`, `takeOff`, `dress`, `setFur`) exist for assets sold on their
  own later, never for a Beyonder; a player's avatar is shown in its whole look, never re-dressed
  piece by piece.
- Look only, like every item: an outfit or a wearable never changes how a run plays.
- The player's own avatar: `loadPlayerAvatar()` (`src/beyondplay-avatar.ts`) builds it here when the platform names
  its look in the avatar kit (`avatarKit` in the `player.avatar` answer); `me.kitAvatar` is then this kit's avatar.
  A holder who chose their own COBI bull is answered as `avatarKit: { collection: 'cobi', traits }` and built as
  minted (`build({ collection, traits })`, the bull's moves); `id` names the platform's `bull-01` for a game that
  cannot build it. Never a token id or a wallet.
- Versions: the avatar kit reads one catalogue format (`AVATAR_FORMAT` in `src/avatar-kit.ts`, the catalogue at
  `library/manifests/avatars.v1.json`) and refuses any other, and every ask from `src/beyondplay-avatar.ts` carries
  it (`format`). The platform never names a look in a newer format, so a game you publish keeps drawing what it can
  when the avatar standard changes; a look it cannot build shows the library character `id` names. Nothing to write
  in your game: the platform files do it (a game made before 28 November gets it when you re-sync them with
  get_template). A game that calls `AvatarKit.load()` itself gets a rejected promise for a catalogue in another
  format, and shows its own fallback.

## 5d. Genre starters

`npm run new-game -- <slug> "Name" --starter <name>` lays a genre starter over the template: a
complete game of that genre that passes the ladder as scaffolded, with its engine
(`src/game.ts`), its scene (`src/scene.ts`), the shell, the check driver, a sound set and a music
loop from the asset library (credited in `CREDITS.md`), the HUD kit and the player's own avatar,
animated. Start from the starter that is nearest your idea and change it; keep its shape.

- `runner`: three lanes, obstacles to dodge, jump or slide under, coins, sixty seconds or three
  hits. The camera is the kit's `followBehind` (section 5g); the tunables are the speed, the room between rows and
  the lives. The runner is the player's own avatar (`loadPlayerAvatar`, every avatar kit declared), playing
  the runner's sprint, jump, slide, hit and knockout made for the bull, fitted to its body with
  `me.kitAvatar.fit(...)`. three.js; measured with five looks, 8 to 16 draw calls and 18,000 to 42,000
  triangles (the heaviest dressed apes add about 20,000 more).
- `platformer`: a sixty-second climb up floating platforms drawn from the seed (gaps, swinging
  platforms, springs, stars, checkpoints); a fall returns the player to the last checkpoint. Tunable: the speed. A
  camera-relative stick and one jump button. The player's own avatar with its shared idle, run,
  jump, fall, land and victory. three.js; measured with nine looks, 11 to 20 draw calls and 40,000 to
  64,000 triangles.
- `arena`: a round neon arena, ninety seconds or three hits, a stick and one dash that hops clear of
  hazards; seeded waves of sweeping and sliding lasers, dropping tiles and chasing drones; gems. Tunables: the speed,
  the dash cooldown and the lives. The
  player's own avatar with its shared idle, run, jump, fall and victory. three.js; measured with five
  looks, 22 to 32 draw calls and 23,000 to 48,000 triangles.
- `hoops`: sixty seconds of street basketball: swipe up to shoot (or hold and release Space), the ball
  on a real arc with rim and board bounces, a streak multiplier, and a hoop that moves or slides
  every three makes (seeded). Tunables: the aim help and the makes per spot. The player's own avatar playing a jump shot, cheer and victory.
  three.js; measured with nineteen looks, 29 to 38 draw calls and 24,000 to 55,000 triangles.
- `dance`: a rhythm game on a club stage: notes in four lanes to one music loop at a fixed tempo,
  Perfect, Good or Miss, a combo multiplier, a chart drawn from the seed. Tunable: the timing window. The player's own avatar
  dances while the combo holds (hip-hop, samba, slide, YMCA, a backflip on a big combo) and stumbles
  on a miss. three.js; measured with three looks, 31 to 45 draw calls and 19,000 to 46,000
  triangles.
- `explorer`: sixty seconds in a small night park: coins and stars from the seed, a bonus star every
  fifteen seconds, blocks, ramps and hover pads to jump onto. Tunables: the speed and the jump. The park's layout is plain data in
  the engine, so it reshapes into any collect-things-in-a-world game. The player's own avatar with
  its shared idle, walk, run, jump, land, wave and cheer. three.js; measured with seven looks, 24 to
  27 draw calls and 38,000 to 62,000 triangles.

## 5e. Saved progress

A game's progress follows the player: unlocks, settings, a collection, how far they got. Save it
through `src/beyondplay-save.ts` and declare `player.save`:

```ts
import { loadSave, writeSave, flushSave } from './beyondplay-save';

const save = await loadSave({ gems: 0, unlocked: [] as string[] });   // after the first frame
save.gems += 5;
writeSave(save);        // whenever it changes: the device at once, the platform shortly after
flushSave();            // at the end of a run
```

```ts
export const game = defineSoloGame({ challenge, uses: ['share', 'player.save'] });
```

- For a signed-in player the platform keeps the save, so it is there on their next phone, in the
  app and on the web. A copy is always kept on the device, which is all a signed-out player has;
  on load the newer of the two wins.
- Never more progress replaced with less: the platform is written only once its save has been read
  in that page. Where it could not be read (signed out, offline, no answer) and the device held
  nothing, the game starts from the fallback, and what it saves then stays on the device: it never
  replaces a save the platform has, and becomes the save only where the platform has none.
- One JSON value of at most 16 KB. A field added later gets its default from the fallback you pass.
- Never hold play for it: load after the first frame, and treat no answer as "nothing saved".
- A save holds no personal data, and nobody but its player ever reads it.
- **In a duel a run plays the same for both players whatever either has saved**
  (`GAME_SAVE_CHANGES_A_DUEL`, review tier). What a save unlocks is looks, sounds and solo play;
  when `getMatch()` answers a match, start both players from the same loadout.
- Importing the helper without declaring `player.save` is `GAME_CAPABILITY_UNDECLARED`: the
  platform would answer denied and the save would stay on the device.

## 5f. The store

A game may sell items for B-Bucks, the platform's currency (100 B-Bucks is about one US dollar): a
skin, a trail, a sound pack and, as in Roblox games, an advantage for solo play (a power-up, a
stronger weapon, an extra life, a score boost). The platform sells them: it shows its own sheet with
the item, the price and the player's balance, takes the B-Bucks when the player confirms, remembers
who owns what on every device, and pays the creator 80% of the B-Bucks spent on their items. The
game declares the items, shows what they are and what they do, and gives them to a player who owns
them.

Declare the items in the config (at most 30, each from 50 to 2,000 B-Bucks). Declaring a store
declares the `store` capability for you:

```ts
import { defineStore } from './beyondplay-store';

defineStore({ items: [
  { id: 'trail-neon', name: 'Neon trail', blurb: 'A glowing trail behind your runner.', image: 'assets/items/trail-neon.png', price: 150 },
  { id: 'skin-gold', name: 'Gold skin', image: 'assets/items/skin-gold.png', price: 400 },
] });
```

Use them through `src/beyondplay-store.ts`:

```ts
import { storeItems, owns, buy } from './beyondplay-store';
import { Price } from './beyondplay-hud';

const items = await storeItems();                    // after the first frame; [] where no host answers
if (owns('trail-neon')) renderer.setTrail('neon');   // a look: draw it
// an advantage: solo runs only. In a match (getMatch() answers one) every player starts from the same loadout.
// Ask when each run starts, never once at load: in a live room the match arrives just after the page loads.
function startRun() {
  const boosts = getMatch() ? [] : ['magnet', 'shield'].filter(owns);
  game.start({ seed, boosts });
}

// on a locked item, on the end card or behind a small control (never before the first run)
<Price amount={150} label="Neon trail" onPress={() => buy('trail-neon').then(() => renderer.setTrail('neon')).catch(() => {})} />
```

- `storeItems()` answers each declared item with `onSale` and `owned`. An item is on sale once a
  reviewer has approved it and the game; until then show it without a price, or not at all.
- `buy(id)` opens the platform's sheet and resolves once the player owns the item. A rejection is
  normal (the player closed the sheet, is signed out, or this host does not sell): catch it.
  Always buy through `buy(id)`, never a bare `request('store', ...)`: a player takes their time in
  the sheet, and the helper keeps asking the host while it is open (a bare request gives up after
  ten seconds and never hears that the player bought).
- The host may show its own game-over card over the game's end card. Offer items where the player
  will see them: on the end card and, if the game has room for one, behind a small control.
- A picture is a png, webp or jpg under `public/`, showing the item as it looks in the game.
- A changed name, picture or price is reviewed again, and the item is off sale until it is; an
  item the build no longer declares stops selling, and the players who own it keep it.
- A game never sees a balance and cannot confirm a purchase.

The rules a store is held to:

| Rule | Code | Tier |
|---|---|---|
| An item may change how a solo run plays (a power-up, a weapon, a life, a score boost), and a solo run's score counts on the game's leaderboard. In a match (`getMatch()` answers one: a duel, a live room, a contest) every player plays the same whatever they bought: start them all from the same loadout. Read `getMatch()` when each run starts, never once at load. | `GAME_STORE_CHANGES_A_DUEL` | review |
| Every purchase goes through the platform's sheet: no price in money, no payment screen, no payment provider. | `GAME_OWN_PAYMENT` | listing |
| The declared items keep the limits above. | `GAME_STORE_ITEMS_INVALID` | listing |
| A player always sees exactly what they buy: no loot boxes, mystery items or paid draws, no item that expires, no countdown on a purchase. | `GAME_STORE_RANDOM` | review |
| The game is fully playable without buying: every mode, level and board is open to every player. An item adds to the game; it never walls part of it off. | `GAME_STORE_GATES_PLAY` | review |
| An item's name and picture show what the player gets, and an advantage says what it does. | `GAME_STORE_ITEM_MISLEADING` | review |
| A game sells its own designs, never a collection's traits or wearables (a COBI bull's coat, horns, outfit, eyes or chain): those are the holders', worn as minted. | `GAME_STORE_COLLECTION_TRAIT` | review |

The platform holds its side of the match rule: every duel of a game that sells items is a match the
game sees (`getMatch()` answers, with a shared seed, even when the game declared no seed), only a
run of that duel counts, and a duel never starts from a score made in a solo run.

A game's own currency (gems, coins) is earned by playing and never sold. Nothing is sold in a
test run: with no host, `storeItems()` answers `[]`. What a player holds is never an advantage:
the avatar they wear and their items (section 9) change only how a run looks and sounds.

## 5g. Camera presets

`src/beyondplay-camera.ts` gives a three.js game four named framings, so the camera is one word, not a round of
"too close" and "the camera is in front of him so we can't see the obstacles":

```ts
import { createCamera } from './beyondplay-camera';

const rig = createCamera('followBehind', { target: () => hero.position, heading: () => hero.rotation.y });
rig.resize(width, height);    // every resize: the distance is fitted to the screen's shape
rig.snap();                   // the first frame and a new run: in place at once
rig.update(dt);               // every frame, before rendering, on the render clock
renderer.render(scene, rig.camera);
rig.use('side');              // another framing, eased in half a second
rig.set({ zoom: 1.2 });       // further out; { see: 24 } further ahead; { room: 4 } wider either side
rig.shake(0.3);               // a hit
```

| Framing | Use it for | What it keeps in view (the hero's frame) |
|---|---|---|
| `followBehind` | runners, racers, flyers: the player moves away from the screen | the hero low in the middle, 2.4 m either side, the way ahead to the horizon |
| `side` | platformers, side-scrollers (`around: -90` runs to the left) | the hero, a jump above it, 5.5 m ahead and 2 m behind |
| `top` | top-down arenas, mazes, twin-stick shooters, tower defence | a ring of ground 3.5 m around the hero, more ahead than behind |
| `wide` | a whole arena or board on one screen; set `room` to its radius | 7 m around the point followed, drifting after it |

Each framing names the points that must stay on screen (the hero's feet and the top of a jump, `room` either side,
`see` ahead, `back` behind) and a safe box clear of the HUD's rows (the top 15-16% and the bottom 12-14%). On every
resize the camera stands back exactly as far as that screen shape needs: a tall phone needs the room either side, a
desktop the feet and the jump, so one framing fits a 390 x 844 phone, a 9:16 phone and a 16:9 desktop. It follows
tight along the heading and softer across it and up (`follow`), takes part of a jump (`rise`: 0 keeps the camera
still), turns with the heading, and eases between framings. Every number in `CAMERAS` is a default; pass any of them
in the options or to `set()`. A camera that must not pass through scenery (a chase camera in a park) keeps its own
code: the starters `platformer` and `explorer` do. Look only: the engine never reads the camera.

## 5h. Tunables

The game's main numbers (speed, spawn rate, cooldowns, counts) are declared once in `src/beyondplay.config.ts` with
`defineTunables` (`src/beyondplay-tune.ts`), read by the game where it uses them, and changed from the platform's
preview without a rebuild: a creator moves a slider instead of asking for "a bit slower".

```ts
// src/beyondplay.config.ts: one tunable per line (the preview saves a slider into `value` there)
export const tune = defineTunables({
  speed:    { value: 8,   min: 5,   max: 12, step: 0.5, label: 'Speed', unit: 'm/s' },
  spawnGap: { value: 1.2, min: 0.4, max: 3,  step: 0.1, label: 'Spawn every', unit: 's' },
  lives:    { value: 3,   min: 1,   max: 5,  step: 1,   label: 'Lives' },
});

// src/game.ts: read where the number is used, never copied into a constant at import
import { tune } from './beyondplay.config';
this.speed = tune.speed;   // each step: a slider applies at once
this.lives = tune.lives;   // in reset(): it applies from the next run
```

- Where the values come from: the declared `value`, except in the preview (a Vite dev build) and under the checks
  (`?bp_test=1`), where the host may change them: `?bp_tune=speed:10,lives:2` in the URL at boot, or
  `{ type: 'bp_tune', values: { speed: 10 } }` from the embedding page (only `window.parent`, or the app). The game
  answers each `bp_tune` (an empty one is a question) and announces once at boot with
  `{ type: 'bp_tunables', tunables: [{ key, value, default, min, max, step, label, unit }], values }`. A value is
  clamped to its range and snapped to its step. `onTune(cb)` hears each change.
- A published build always plays the declared values, so nothing a URL or a message says changes a run anyone
  scores, and a duel stays the same for both players.
- At most 12; a key is camelCase (`speed`, `spawnGap`); `min < max` with the value between; a positive `step` no
  larger than the range (a count takes 1); a `label` of at most 24 characters and a `unit` of at most 8. The
  validator names a broken one (`GAME_TUNABLES_INVALID`, review tier); it still plays its declared value, with no
  slider.
- Set `maxValue` from the tunables' extremes: the best an honest run can reach with every slider at its most
  generous.

## 6. The test hook

Required when `?bp_test=1` is present. Register it with the kit, which sets
`window.__bpTest` only in test mode and adds its own `kit` and `lifecycle()`:

```ts
registerTestHook({
  tick(n: number): void;                  // n fixed steps, synchronous
  <verb>AtStep(step: number, ...): void;  // schedule an input at an exact sim step
  state(): { phase: string; score: number; hash: number; plan?: unknown };
  reset(): void;
  setScore(n: number): void;              // show this score in the run (the checks force 99,999 on a phone)
  endRun(): void;                         // end the run now, as a loss: the end card shows
  perf?(): { calls: number; triangles: number };   // 3D games
  plan?(): unknown;                                 // when state() does not carry it
});
```

`setScore` and `endRun` are what the platform's instrumented checks and
`npm run smoke:hud` use to look at a five-digit score on a phone and to press
Enter on the end card. A hand-written `window.__bpTest = {...}` under
`bp_test=1` still counts.

`state()` must include a trajectory or state hash folded per step. In test
mode the rAF loop draws but does not step. The seed check runs the same
scripted schedule twice and compares `hash`, `score` and `plan`. Reference
implementation: `template/src/App.tsx` and `template/src/game.ts`.

`perf()` is optional and game-owned, so it needs no change to a
platform-owned file. A three.js game returns the last drawn frame's numbers
from its own renderer, which it already holds in `App.tsx`:

```ts
// with @react-three/fiber, inside the Canvas: const gl = useThree((s) => s.gl)
perf: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
```

`renderer.info` resets at the start of each render by default, so read it
between frames, as the hook does when the smoke calls it. A game that draws
in several passes per frame (a post effect, a second scene) sets
`renderer.info.autoReset = false` and calls `renderer.info.reset()` at the
top of its frame. The template's hook reports its hero's renderer
(`src/scene.ts`); a 2D game that drops the hero leaves `perf` out.

## 6a. Performance

Measured by `npm run smoke:perf` and, when its build image has a browser, by
the hosted check, on a mid-range phone stand-in: a 390 x 844 portrait
viewport at one device pixel per CSS pixel, the CPU throttled four times
through the Chrome DevTools Protocol, the game embedded in a parent page and
played through `smoke.driver.mjs` in real time (the recorded run replayed at
the driver's `stepsPerSecond`, default 60).

| Measure | Budget | Code (tier) |
|---|---|---|
| Time to first frame: `bp_ready` at the parent or the first drawn canvas, from navigation | 5 s | `GAME_SLOW_FIRST_FRAME` (listing) |
| 95th percentile frame time over ten seconds of driven play | 33 ms (a 30 fps floor; 60 fps is the target) | `GAME_FRAME_TIME` (listing). A game that draws with WebGL is not judged on this where the check machine has no graphics card (`GAME_FRAME_TIME_NOT_JUDGED`, an info line): its budget is draw calls and triangles. |
| Draw calls per frame, the most seen, from `__bpTest.perf()` | 60 | `GAME_DRAW_CALLS` (listing) |
| Triangles per frame, the most seen, from `__bpTest.perf()` | 300,000 | `GAME_TRIANGLES` (listing) |
| JavaScript heap after a minute of play | informational | `GAME_HEAP` (review, info) |

Listing tier: the game may publish unlisted with a finding; the reviewer's
approve waits until the submission check carries none. Draw calls and
triangles are judged only for a game whose hook exposes `perf()`. The
numbers, the thresholds and each finding's fix live in
`tools/beyondplay-check/src/perf.js`; the hosted check copies that file.

## 7. Build configuration

`vite.config.ts` (each game carries the template's copy):

- `base: './'` (overridable with `VITE_BASE`), so the bundle serves from any path.
- `resolve.dedupe: ['react', 'react-dom']`: one React copy.
- `build.assetsInlineLimit: 2048`: assets under 2 KB become `data:` URLs. The
  production CSP refuses `fetch()` of a `data:` URL, so decode such assets in
  place (`atob`) or keep them above 2 KB.
- `build.chunkSizeWarningLimit: 2000`.
- Dev server on port 5173 with `host: true`.

`tsconfig.json`: ES2020, strict, `jsx: react-jsx`, `include: ["src"]`. Check
with `npm run typecheck -- games/<slug>`.

Dependencies: the template relies on `react` and `react-dom`. The kit's root
`package.json` also declares `three`, `@react-three/fiber`,
`@react-three/drei`, `matter-js`, `howler`, `zzfx`, `framer-motion`,
`lucide-react`, `clsx` and `tailwind-merge`, which is exactly the set the
hosted build installs. Import only those; a package the hosted build does not
have fails the build there even when it builds locally, and every addition
grows every player's download.

Production CSP: `default-src 'self'; script-src 'self'
'unsafe-inline' 'unsafe-eval' blob:; worker-src 'self' blob:; style-src
'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data:
https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src
'self' blob: https:; media-src 'self' blob: https:`. This CSP permits
outbound HTTPS, so the no-external-calls rule is a policy rule that reviewers
check in the network log, not something the CSP enforces.

## 8. `publish.config.json`

```json
{
  "slug": "flick-hoops",
  "name": "Flick Hoops",
  "tagline": "Flick. Swish. Repeat.",
  "description": "Ten balls, one hoop, pure touch. ... same course for both players in a duel.",
  "tags": ["arcade", "sports", "basketball"],
  "ageRating": "9+",
  "visibility": "unlisted"
}
```

The file is the listing text. `slug` must match `^[a-z0-9][a-z0-9-]{2,40}$`
and equal the folder name; `name` is required; `tagline`, `description` and
`tags` are what the submit step passes to `set_metadata`; `ageRating`
defaults to `9+`; `visibility` stays `unlisted` (listing is the reviewer's
decision through `submit_for_review`). The owner is the signed-in creator.

## 9. Capabilities: what a game may ask the platform

One door, `request(name, params)` from `src/beyondplay-platform.ts`, returns a
promise the host answers. The host (the feed, the game page, the app) decides
what it offers; `capabilities()` and `can(name)` say what, once the host has
said hello, and `onCapabilities(cb)` fires when that list arrives. A rejected
promise is normal: `err.code` is `denied` (the player said no or is signed
out), `cancelled` (the player dismissed a sheet), `unsupported` (this host
does not offer it) or `unavailable` (no host, or no answer within ten
seconds); `err.reason` may say more (`signed_out`, `timeout`, `no_host`).

Three rules: never gate play on an answer; never feed an answer into the
seeded simulation (a duel must replay the same for both players); show a
control that depends on a capability only when `can(name)` is true.

Declare what the game uses in the config, so the reviewer and the player can
see it and the validator can check it:

```ts
export const game = defineSoloGame({ challenge, uses: ['share', 'player.profile'] });
```

`GAME_CAPABILITY_UNDECLARED` (listing) fires for a `request()` the config
does not declare; `GAME_CAPABILITY_UNKNOWN` (listing) for a name the table
does not list.

| Name | Tier | Params | Returns |
|---|---|---|---|
| `capabilities` | open | | `string[]`, the names this host offers. |
| `host` | open | | `{ surface, locale, reducedMotion, authenticated, apiVersion }`; `surface` is `feed`, `page`, `app`, `telegram`, `desktop` or `unknown`. |
| `player.profile` | open | | `{ displayName, handle, avatar }`, or `null` when signed out. Never an email, a wallet or an id. |
| `share` | open | `{ score?, text? }` | `{ outcome: 'shared' \| 'copied' }`. The host opens its own share sheet with the game page and the score card; rejects with `cancelled` when the player dismisses it. |
| `player.items` | open | `{ collection }` | `PlayerItem[]`, the player's items in the one collection the game declared; `null` when signed out, no wallet is linked, the player opted out or the game is not allowed to ask; `[]` when the wallet holds nothing in it. Declared as `player.items:<collection>` in `uses`. See Player items below. |
| `player.stats` | open | | `{ best, plays, lastPlayedAt }` for this game, or `null` when signed out; what the leaderboard already shows. |
| `player.friends` | open | | `[{ displayName, avatar, best }]` for friends who played this game, or `null` when signed out. No ids, no items, no lookup by player. |
| `player.save` | open | `{ op: 'get' }` or `{ op: 'set', data }` | `{ data, updatedAt }` for a read, `{ ok, updatedAt }` for a write, or `null` when signed out. One JSON value per player per game, at most 16 KB, private to that player. Use `src/beyondplay-save.ts` (section 5e). |
| `player.avatar` | open | `{ kit, format? }`; `{ room, kit?, format? }` or `{ challenge, kit?, format? }` for other players (`format`: the avatar catalogue format the game reads, which `src/beyondplay-avatar.ts` sends) | With `{ room }` (`match.live.roomId`): `{ players: [{ playerId, seat, you, avatar }] }`, everyone in the live room the game is in, in seat order, by the room's own ids (bots are not in it); with `{ challenge }` (`match.challengeId`): `{ opponent }`, the duel's opponent once both accepted it. Both signed in only, `null` otherwise (outside that room or duel, or an older host); each `avatar` is the answer below, in a creator's game always a platform look; `loadRoomAvatars` and `loadOpponentAvatar` load them. Otherwise `{ kit, id, look, source, model, avatarKit? }`: the player's avatar in the kit declared as `player.avatar:<kit>` (`uses: ['player.avatar:ape']`), the same look in every game, answered signed out too with the platform's pick. `id` is the library character (`ape-07`): load it with `loadCharacter(id)` from `src/beyondplay-characters.ts`, or `model.url`. `avatarKit` is the same look in `src/avatar-kit.ts`: `{ body, look, format }` for a platform look, `{ collection, traits, format }` for a holder's own token (a COBI bull, built as minted; `id`, `look` and `model` then name `bull-01` for a game that cannot build it), `format` being the avatar catalogue format the look is in (never newer than the game asked with); `loadPlayerAvatar()` builds whichever applies. Look only; never a token id. |
| `store` | open | `{ op: 'items' }` or `{ op: 'buy', item, wait? }` | For `items`: `[{ id, name, blurb, image, price, onSale, owned }]`, the items declared with `defineStore`. For `buy`: `{ outcome: 'bought' \| 'owned' }` once the player owns the item; rejects with `cancelled` when the player closes the platform's sheet. Use `src/beyondplay-store.ts` (section 5f). |

Tiers: `open` is answered without asking the player, which covers
everything offered (phase one and, since 6 November 2026, phase two:
`player.items`, `player.stats`, `player.friends`); `platform`
(`platform.season`) is run by the platform, the game only reports; `consent`
is reserved for something that would leave the platform or identify the
account, which nothing offered does. A game runs inside the platform with no
network of its own, so what it is handed stays on the platform's screens; the
listing discloses what a game uses, and the platform can switch a capability
off for one game. Names not yet offered answer `unsupported`. `get_contract`
on the creator MCP serves the live table.

### Player items

The platform hands a game the items a player holds in one collection, as
items: never a wallet address, a chain, a contract or a balance. The shape,
from `src/beyondplay-platform.ts` (`PlayerItem`, `ItemModel`):

```ts
interface PlayerItem {
  id: string;                        // 'cobi:5759'
  collection: string;                // 'cobi'
  tokenId: string;                   // '5759'
  name: string;                      // 'Cobi #5759'
  image: string;                     // on assets.beyondplay.xyz
  traits: Record<string, string>;    // { Fur: 'Gold', Horns: 'Fire', ... }
  model?: { kind: 'kit'; kit; base; clips; clipNames; skeleton; height; facing; feetAt }
        | { kind: 'baked'; url: string };
  borrowed: boolean;                 // lent by the platform; looks the same
  until?: string;                    // when a borrowed item goes back
  quantity?: number;                 // ERC-1155 collections
}
```

The declaration names the collection with the capability, and the request
names the same slug, in `src/App.tsx`, never in `src/game.ts`:

```ts
export const game = defineSoloGame({ challenge, uses: ['share', 'player.items:cobi'] });

const items = await request('player.items', { collection: 'cobi' }).catch(() => null);
```

Three rules on top of the three above:

1. Items a player holds change how a run looks and sounds, never how it plays
   (what they buy in the store is section 5f). A trait may
   pick the model, a trail, a sound, a greeting, the name on the end card; no
   stats, lives, loadouts, unlocks, starts or multipliers from an item or a
   trait, and nothing the simulation reads (`GAME_ITEM_GATING`, review tier;
   `GAME_ITEM_IN_SIMULATION`, listing tier, when `player.items` or
   `PlayerItem` appears in `src/game.ts`).
2. Every player gets a bull. The answer is `null` for most plays; the game
   falls back to the collection's default item silently. The default is
   served by `get_contract` as `capabilities[].default` for the collection.
   No copy about linking a wallet, and nothing that invites buying, linking
   or renting, anywhere in a game.
3. One declared collection. A bare `'player.items'` in `uses` declares none
   (`GAME_CAPABILITY_UNDECLARED`); the host answers `denied` for a collection
   the manifest does not declare. A game cannot read holdings across
   collections.

Borrowed items carry `borrowed: true` and `until`; nothing else changes and no
payment is visible to a game. A kit model is assembled by
`src/cobi-kit.ts` (platform-owned, ships with the template):
`CobiKit.load(item.model.base, { tokens: false, kit: item.model.kit })`, then
`kit.build(item.traits)`, clips from `item.model.clips` through an
`AnimationMixer`, `release()` on game over; or, with the shared moves, the
attachment points and the collection's wearables, `avatars.build({ collection:
'cobi', traits: item.traits })` from `src/avatar-kit.ts` (section 5c). A 2D game
uses `item.image` as an avatar. The recipe: `docs/player-items.md` in the kit.

CSP: a game that declares any `player.*` capability is served with an
enumerated policy and can only reach the platform's hosts
(`*.beyondplay.xyz`, including `assets.beyondplay.xyz`); no chain RPC and no
third-party host, whatever the source says.

The starter game shows the pattern: a Share control on the end card, rendered
only when `can('share')`, calling `request('share', { score })` and ignoring
the rejection.

```ts
import { can, onCapabilities, request } from './beyondplay-platform';

onCapabilities(() => setCanShare(can('share')));
request('share', { score }).catch(() => { /* dismissed, or not offered here */ });

const who = await request('player.profile').catch(() => null);
if (who?.displayName) greet(who.displayName);
```

## Open questions for the platform team

- Accepted `ageRating` values are not documented beyond the `9+` default.
- `instanceKind` values `daily` and `rotating` exist in the type but no
  published game uses them; their platform behaviour is not documented here.
- Whether the parent's `bp_match_result` is sent to unlisted games is not
  stated.
