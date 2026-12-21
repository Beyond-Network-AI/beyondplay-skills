// The only file the platform reads to learn what this game is. The build emits
// dist/beyondplay.json from it. Keep it to the define* calls: no DOM, no game
// code, nothing that runs at import time beyond these declarations.
import { defineChallenge, defineDisplay, defineSoloGame } from './beyondplay-kit';
import { defineTunables } from './beyondplay-tune';

// The run's main numbers. The game reads them (src/game.ts) and the preview shows each as a slider that applies live;
// a published game plays these values. Keep each on its own line: the preview saves a slider into `value` here.
export const tune = defineTunables({
  speed: { value: 8, min: 5, max: 11, step: 0.5, label: 'Speed', unit: 'm/s' },   // at the start; six more by the end
  gap: { value: 14, min: 10, max: 24, step: 1, label: 'Row spacing', unit: 'm' },  // the least room between two rows
  lives: { value: 3, min: 1, max: 5, step: 1, label: 'Lives' },
});

export const challenge = defineChallenge({
  metricLabel: 'Score',     // metres run plus ten a coin
  lowerIsBetter: false,
  seed: true,               // the course is drawn from the match seed
  instanceKind: 'random',
  minValue: 0,
  // Just above the best an honest run can reach with the tunables at their most generous: at a
  // speed of 11 (840 m in sixty seconds) and rows every 10 m (about 62 rows, five coins each, ten
  // a coin) about 3,940; at the declared values about 660 m plus ten a coin, 2,500. Change it
  // whenever the speed, the run length, the scoring or a tunable's range changes; the server
  // rejects values outside the bounds, so a bug that lets a score run free cannot reach the board.
  maxValue: 4000,
});

// `uses` names the platform capabilities the game asks for through
// src/beyondplay-platform.ts: request('share') on the end card, and the player's
// avatar in every avatar kit, so they run as whatever look they chose
// (src/scene.ts loads it with loadPlayerAvatar).
export const game = defineSoloGame({
  challenge,
  uses: ['share', 'player.avatar:beyonder', 'player.avatar:ape', 'player.avatar:bull', 'player.avatar:bear'],
});

// Phone and desktop (docs/display.md): a swipe or a tap on a phone, the keys
// below on a desktop (src/App.tsx binds them). The camera follows the screen's
// shape, so the view adapts to a wide screen too.
export const display = defineDisplay({
  orientation: 'any',
  input: ['touch', 'mouse', 'keyboard'],
  keys: { move: 'left/right|a/d', jump: 'up|w|space', slide: 'down|s' },
});
