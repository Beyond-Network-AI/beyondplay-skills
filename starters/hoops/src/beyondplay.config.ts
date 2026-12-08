// The only file the platform reads to learn what this game is. The build emits
// dist/beyondplay.json from it. Keep it to the define* calls: no DOM, no game
// code, nothing that runs at import time beyond these declarations.
import { defineChallenge, defineDisplay, defineSoloGame } from './beyondplay-kit';

export const challenge = defineChallenge({
  metricLabel: 'Points',    // two a make, three a swish, times the streak's multiplier
  lowerIsBetter: false,
  seed: true,               // the hoop's spots are drawn from the match seed
  instanceKind: 'random',
  minValue: 0,
  // Just above the best an honest run can reach. A shot takes at least 184 steps from one ball
  // leaving the hands to the next (src/game.ts: the flight to the rim, REARM, then WINDUP), so at
  // most 40 shots start inside the sixty seconds. Every one a swish, the streak's multiplier
  // climbing to x4 from the ninth make on: 2 x 3 + 3 x 6 + 3 x 9 + 32 x 12 = 435, what the checks'
  // perfect driver scores. Change it whenever the clock, the shot's timing or the scoring changes;
  // the server rejects values outside the bounds, so a bug that lets a score run free cannot reach
  // the board.
  maxValue: 450,
});

// `uses` names the platform capabilities the game asks for through
// src/beyondplay-platform.ts: request('share') on the end card, the player's
// best from player.stats for the end card, and the player's avatar in every
// avatar kit, so they shoot as whatever look they chose (src/scene.ts loads it
// with loadPlayerAvatar).
export const game = defineSoloGame({
  challenge,
  uses: ['share', 'player.stats', 'player.avatar:beyonder', 'player.avatar:ape', 'player.avatar:bull', 'player.avatar:bear'],
});

// Phone and desktop (docs/display.md): a swipe up on a phone (or a drag and
// release with a mouse), the keys below on a desktop (src/App.tsx binds them):
// hold and release Space to shoot, the arrows or A and D to aim. The camera
// follows the screen's shape, so the view adapts to a wide screen too.
export const display = defineDisplay({
  orientation: 'any',
  input: ['touch', 'mouse', 'keyboard'],
  keys: { shoot: 'space', aim: 'left/right|a/d' },
});
