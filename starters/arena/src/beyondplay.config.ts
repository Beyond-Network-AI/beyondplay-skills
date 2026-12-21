// The only file the platform reads to learn what this game is. The build emits
// dist/beyondplay.json from it. Keep it to the define* calls: no DOM, no game
// code, nothing that runs at import time beyond these declarations.
import { defineChallenge, defineDisplay, defineSoloGame } from './beyondplay-kit';
import { defineTunables } from './beyondplay-tune';

// The run's main numbers: read by src/game.ts, shown as live sliders in the preview, played as declared once
// published. One per line: the preview saves a slider into `value` here.
export const tune = defineTunables({
  speed: { value: 5.4, min: 4, max: 7, step: 0.1, label: 'Speed', unit: 'm/s' },
  dashCooldown: { value: 1.25, min: 0.6, max: 2.5, step: 0.05, label: 'Dash cooldown', unit: 's' },
  lives: { value: 3, min: 1, max: 5, step: 1, label: 'Lives' },
});

export const challenge = defineChallenge({
  metricLabel: 'Score',     // ten a gem plus two for every second survived
  lowerIsBetter: false,
  seed: true,               // the hazards and the gem schedule are drawn from the match seed
  instanceKind: 'random',
  minValue: 0,
  // Just above the best a run can reach: gems come on a fixed schedule (three at the start, one every
  // 1.5 s while fewer than four are out), so at most 62 gems in ninety seconds, 620 points, plus 180 for
  // surviving all ninety: 800, whatever the tunables say. Change it whenever the clock, the gem schedule or the
  // scoring changes; the server rejects values outside the bounds, so a bug that lets a score run free cannot
  // reach the board.
  maxValue: 820,
});

// `uses` names the platform capabilities the game asks for through
// src/beyondplay-platform.ts: request('share') on the end card, player.stats for
// the best on the end card, and the player's avatar in every avatar kit, so they
// play as whatever look they chose (src/scene.ts loads it with loadPlayerAvatar).
export const game = defineSoloGame({
  challenge,
  uses: ['share', 'player.stats', 'player.avatar:beyonder', 'player.avatar:ape', 'player.avatar:bull', 'player.avatar:bear'],
});

// Phone and desktop (docs/display.md): the stick and the dash button on a phone,
// the keys below on a desktop (src/App.tsx binds them). The camera follows the
// screen's shape: upright it follows the player, wide it shows the whole arena.
export const display = defineDisplay({
  orientation: 'any',
  input: ['touch', 'mouse', 'keyboard'],
  keys: { move: 'wasd|arrows', dash: 'space|shift' },
});
