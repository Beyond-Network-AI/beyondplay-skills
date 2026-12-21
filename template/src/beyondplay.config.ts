// The only file the platform reads to learn what this game is. The build emits
// dist/beyondplay.json from it. Keep it to the define* calls: no DOM, no game
// code, nothing that runs at import time beyond these declarations.
import { defineChallenge, defineDisplay, defineSoloGame } from './beyondplay-kit';
import { defineTunables } from './beyondplay-tune';

// The game's main numbers (speed, spawn rate, cooldowns, counts), each with its range: the game reads them where it
// uses them (src/game.ts: tune.sweep), the platform's preview shows each as a slider that applies live, and a
// published game plays the values here. One per line, so the preview can save a slider into `value`. At most 12.
export const tune = defineTunables({
  sweep: { value: 1, min: 0.5, max: 2, step: 0.05, label: 'Sweep speed', unit: 'x' },
  zone: { value: 1, min: 0.6, max: 1.6, step: 0.05, label: 'Zone size', unit: 'x' },
});

export const challenge = defineChallenge({
  metricLabel: 'Score',     // what the number means on the card: "Score", "Time", "Strokes"
  lowerIsBetter: false,     // true for time, strokes, moves
  seed: true,               // true when content varies per play (then derive it from the seed)
  instanceKind: 'random',   // 'static' when every play is identical
  minValue: 0,
  maxValue: 1500,           // the server rejects values outside the bounds (set it from the tunables' extremes)
});

// For a score-only game with no duel: `export const game = defineSoloGame({ uses: [...] });`
// `uses` names the platform capabilities the game asks for through
// src/beyondplay-platform.ts: request('share') on the end card, the player's
// best (player.stats: the kit's end card reads it to say "New best" right), and
// the player's avatar in every avatar kit, so the hero (src/scene.ts,
// loadPlayerAvatar) is whatever look they chose: a Beyonder, an ape, a bull or a bear.
// A game that shows the player's bulls declares the collection with the capability
// (docs/player-items.md): 'player.items:cobi'.
// A 2D game with no hero takes the four player.avatar entries out (and src/scene.ts,
// see its header). A character the game names (a ninja, a cat) is the player's
// avatar in that role, with a name, and at most small props on its head, back or
// hand attachment points; its face and body stay recognisable as the player's own
// avatar, with nothing covering the face or body and no tail or other piece that
// makes it look like a different character. Only a 3D game about one established
// character of its own (a brand's mascot), or whose hero is a vehicle the player
// controls, keeps it and says why, in a few words:
// defineSoloGame({ challenge, uses: ['share'], hero: { kind: 'mascot', reason: 'Pip the penguin is the game' } }).
export const game = defineSoloGame({
  challenge,
  uses: ['share', 'player.stats', 'player.avatar:beyonder', 'player.avatar:ape', 'player.avatar:bull', 'player.avatar:bear'],
});

// Phone and desktop (docs/display.md). Every listed game plays on both: one thumb
// on a phone, keys on a desktop. A phone-only game publishes unlisted but is not
// listed (DISPLAY_PHONE_ONLY). This one is portrait, so a desktop shows it in a
// 9:16 box, and Space or Enter taps. A game whose view adapts to a wide
// screen declares orientation: 'any' (src/viewport.ts); bind each verb's keys
// with bindKeys from src/keys.ts, and npm run smoke:keys proves them.
export const display = defineDisplay({
  input: ['touch', 'mouse', 'keyboard'],   // touch and mouse always; 'keyboard' for the desktop
  keys: { tap: 'space|enter' },            // verb -> keys, as the host's key hint reads them
});
