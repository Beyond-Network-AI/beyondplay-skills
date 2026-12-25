# Mobile and feed rules

Sources: the platform's feed-ready and haptics playbooks, the runtime
gotchas met by the published games, `docs/display.md`,
`scripts/smoke-idle.mjs`, `scripts/smoke-keys.mjs`,
`template/src/viewport.ts`, `template/src/keys.ts` and
`template/src/webkit-image-hardening.ts` in this kit.

Games live or die on phones. Every rule below has broken a shipped game once.

## Touch

- Pointer events only: `pointerdown`, `pointermove`, `pointerup`,
  `pointercancel`, with `setPointerCapture(e.pointerId)` on down and
  `releasePointerCapture` on up. Never pair mouse and touch events.
- The template's touch guard sets `touch-action: none` and
  `overscroll-behavior: none` on `html, body`. Keep it: in-game swipes must
  never scroll the embedding feed.
- iOS WebKit has been seen to let mid-run swipes page the feed despite
  `touch-action`. A game played with vertical swipes adds a non-passive
  `touchmove` listener that calls `preventDefault()` (not `touchstart`, which
  would cost the end card its taps).
- Generous hit targets, one thumb, portrait first.
- Instant response: apply a flick on the next simulation step.

## Viewport, orientation and devices

- Design to a fixed logical space, 9:16 for a portrait game (the template's
  starter uses 360 x 640), and scale it
  uniformly to `window.innerWidth` x `window.innerHeight`, centred, with the
  backing store multiplied by `devicePixelRatio` capped at 2.
  `template/src/viewport.ts` does this: `fitDesign(readViewport(), { w, h })`.
- Full-bleed: the canvas CSS size equals the window, and the background is
  painted out to the edges beyond the logical space, so no bars show. Check
  that the canvas bounds match the viewport within 2 px at 393 x 852 and at
  1100 x 800.
- Heights are `100%` or `100dvh`, never `100vh` (the iOS URL bar jumps).
- HUD placement respects `env(safe-area-inset-*)`, for example
  `top: max(14px, env(safe-area-inset-top))`.
- The template CSS disables text selection, tap highlights and zoom. Do not
  undo it.
- Text at phone size: minimum 12 px; the score is readable at arm's length.
- Portrait first on a phone, and every game plays on a desktop too. Declare
  how it is shown and played there in `src/beyondplay.config.ts`:
  `export const display = defineDisplay({ orientation, input, keys })`, with
  `'keyboard'` and the keys that play it. A game that declares nothing is
  phone-only (`portrait`, `['touch', 'mouse']`, no keys): it publishes
  unlisted but is not listed (`DISPLAY_PHONE_ONLY`). The manifest always
  carries `display` and the hosts read it to lay the game out
  (`docs/display.md`): a portrait game shows in a 9:16 box on a
  desktop, an `any` game on a wide stage.
- `portrait` when the logical space is portrait. `any` only when the view
  adapts (camera or field of view per aspect, HUD per aspect; a three.js game
  gets both from a kit camera preset, `createCamera` in
  `src/beyondplay-camera.ts`, contract section 5g) and the render
  smoke passes at 1280 x 720 as well as 390 x 844. `landscape` only when the
  game cannot play in portrait (a warning: the feed letterboxes it).
- The `any` rule: one simulation, one view space per orientation
  (`fitDesign(v, { portrait, landscape })`). Fill every aspect between 9:19.5
  and 21:9, painted to the edges; letterbox beyond that. HUD anchored to the
  edges with `env(safe-area-inset-*)`. The simulation never reads the
  viewport: a player on a phone and one on a large screen duel on the same
  world.
- Keys are an addition, never a replacement: pointer events stay the input on
  every device. Add `'keyboard'` to `input` only when keys really drive the
  game, and map each verb to its keys (`keys: { move: 'arrows|wasd', jump:
  'space' }`; the grammar is in `docs/display.md`). Bind them with
  `bindKeys(display.keys, ...)` from `src/keys.ts`. Never print a key hint in
  the game; the host prints it. Esc and Tab belong to the host.

## The feed contract

The feed is a swipe surface: when a card scrolls into view the player is
already playing.

1. Boot straight into a playable state. No title screen, no tap-to-start, no
   mode gate before the game exists. A short intro fly-in is fine when touch
   skips it and it runs on the same clock as the game.
2. No title screen and no instruction text: not "tap to", "swipe to", "hold
   to", "drag to", "flick to", "how to play", "instructions", never a text
   screen. A game with more than one control teaches through play instead:
   one kit first-play cue (`FirstPlayCue` with the genre's `CUES` preset, in
   `src/beyondplay-hud.tsx`: an animated hand or key and at most three words
   on the first action, shown only on a player's first play of the game in
   the cue's arm, `bp_first=1` and `bp_cue=1`, and gone after the first
   success) and in-play cues (light what to touch with `lit`, one `Callout`
   word at the moment it matters). If a mechanic still needs explaining,
   redesign it.
3. Run on the kit's lifecycle (`src/beyondplay-lifecycle.ts`). Declare what
   the first screen needs with `lifecycle.need()` (the hero, the player's
   avatar, first-screen assets) and call `lifecycle.firstFrame()` from inside
   the first `requestAnimationFrame` callback after the first real draw, in
   place of `BeyondPlay.ready()`. The kit sends `bp_ready` at Ready: when the
   needs have loaded, or 8 s after the first frame with each late need's
   fallback (12 s after navigation at the latest).
4. Preboot hold: the feed pre-boots neighbour cards below the fold. The
   lifecycle holds them: `lifecycle.running()` stays false until the iframe
   is 40% in the top-level viewport (1.5 s on a page of its own), and again
   while the page is hidden or a card has scrolled fully away. Step the
   simulation and take input only while it is true. Test mode (`bp_test=1`)
   is exempt. Do not fire haptics or start music before it is.
5. Idle survival: the first run of a load opens safe. Until the first
   meaningful input or 12 s of play, whichever comes first,
   `lifecycle.safe()` is true: the world moves but the game forgives (no
   damage, no loss). An untouched run must still be playing 12 s after Ready.
   A runner may still end on a real collision later, but the first hazard
   sits far enough out that a viewer sees the game first. Count the safe
   opening in engine steps so a duel replays the same.
6. Restart both ways: an in-page replay button on the end card and the
   parent's `bp_play_again` message both start a fresh run with score 0.
7. Swipe games report late: on `bp_game_over` the feed covers the game with
   its own overlay, which pages the feed on a vertical swipe. A game
   controlled by vertical swipes reports when its own end card has come in
   (about 1.1 s after the crash in BullRun) and sends the report at once on
   restart, page hide or unmount so no score is lost. Tap and drag games
   report at game over.
8. The game must also work when opened deliberately on its own page.

## Loading

- Keep the first-playable bundle small; draw the first frame from code, then
  load what the first screen needs and declare it with `lifecycle.need()`;
  stream everything else after Ready.
- Never show a loading screen of your own. The scene draws from the first
  frame; the HUD kit shows its small loading mark over it while the game
  preloads, and the platform cross-fades its poster on `bp_ready`.
- A slow avatar never blocks play: at the loading timeout the hero shows the
  kit's neutral figure (`fallbackAvatar()`, `showFallback()` in the starters'
  scenes) and the player's own swaps in when it arrives. Until then the
  hero's place is empty: no capsule or other placeholder shape is ever drawn.
- Feed smokes expect the running HUD within about 4 to 5 s of a plain load on
  a device with a GPU.

## Performance

- One canvas. No per-frame allocations in the hot loop, no layout thrash, no
  React state updates per frame (HUD updates at most 10 Hz). Stop stepping
  behind the end card.
- Target 60 fps on a mid-range iPhone. Bundle well under 1 MB gzipped
  (the scaffold: about 51 KB).
- 3D (three.js): at most 60 draw calls and 300k triangles with the character
  loaded. The 3D reference caps the pixel ratio at 1.5. Compile shaders and
  upload textures at load, not during play; build heavy scenes in slices so
  no boot task blocks for more than about a second; aim for a median of
  45 fps under 4x CPU throttle in headless Chromium where a GPU exists.
- Prefer Canvas 2D. Add a framework or a dependency only when truly needed.
- `npm run smoke:perf` measures the first frame, the frame time, draw calls,
  triangles and the heap on a throttled phone stand-in (`smoke-ladder.md`,
  section 7); a three.js game exposes its numbers through `__bpTest.perf()`.

## Determinism on the main thread

- Fixed timestep (1/120 s) consumed from an accumulator over
  `requestAnimationFrame`; clamp the frame delta (flick-hoops clamps at
  250 ms) so a backgrounded tab does not flush a whole run at once.
- Simulation time is a step counter. Cosmetic clocks (`renderT`) are separate
  and never feed back into the simulation.
- Any effect that keys off a wall-clock window can be dropped by a slow
  frame; key it off simulation steps.

## Audio on phones

- No `AudioContext` before a user gesture. A finger counts when it lifts
  (`pointerup`, `touchend`), a mouse and a key as they go down: ask on all of
  them until the context is `running`, never once on `pointerdown`. Decode
  clips at boot, start cues once it runs.
- Phones reproduce little below about 150 Hz; judge weight above that band.
- Assets under 2 KB are inlined as `data:` URLs by the shared Vite config and
  the production CSP refuses `fetch()` of them; decode them in place.

## Known iOS and CSP traps

- WKWebView can decode an `<img>` as blank while reporting success;
  `main.tsx` installs `installWebKitImageHardening()`, which re-decodes on a
  blank probe. Do not remove the call.
- glTF textures loaded through blob URLs render grey on iPhone and under a
  strict CSP; register a `createImageBitmap`-based `EXT_texture_webp` loader
  plugin for any GLB with embedded textures.
- Draco decoding runs in a blob worker that strict CSPs block; pre-decode and
  use meshopt instead. Meshopt's wasm needs `'unsafe-eval'`, which the
  production CSP grants.
- Avoid `window.prompt` and other dialogs; they freeze automation.
- Local storage, when used at all, is for small conveniences only; the
  porting guidance names "localStorage abuse" as something to strip.

## Haptics

- Seven kinds only: `impact-light`, `impact-medium`, `impact-heavy`,
  `success`, `warning`, `error`, `selection`. Unknown kinds are ignored.
- Discrete player-caused moments only; never per frame, never inside the
  physics loop; buzz on the outcome, not on the tap.
- Call sites live in `App.tsx` event callbacks, not in `game.ts`, so the
  engine stays deterministic.
- The haptics smoke fails a run with no haptics, with malformed messages,
  with unknown kinds, or with more than 400 messages.
- Never gate gameplay on a haptic; plain iOS Safari has no vibration API.

## Open questions for the platform team

- Whether iOS WebKit pages the feed on mid-run swipes is unconfirmed by the
  platform; the `touchmove` guard is a game-side workaround.
- Swipes that start on the feed's own chrome (the rim beside the game, the
  action row under it) still page the feed; no game can prevent that.
- Landscape (resolved): a game declares it with `defineDisplay`. `portrait`
  (the default) is letterboxed or painted out on a wide screen; `any` adapts
  its view; `landscape` is for a game that cannot play in portrait, and the
  feed letterboxes it on a phone. Portrait stays the surface the feed and the
  app use.
- Whether a game may use `localStorage` for a remembered preference (one
  shipped game remembers a character pick) is practice, not a written rule.
