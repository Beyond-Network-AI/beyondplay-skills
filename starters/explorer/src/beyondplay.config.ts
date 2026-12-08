// The only file the platform reads to learn what this game is. The build emits
// dist/beyondplay.json from it. Keep it to the define* calls: no DOM, no game
// code, nothing that runs at import time beyond these declarations.
import { defineChallenge, defineDisplay, defineSoloGame } from './beyondplay-kit';

export const challenge = defineChallenge({
  metricLabel: 'Score',     // a point a coin, ten a star, twenty-five a bonus star
  lowerIsBetter: false,
  seed: true,               // the coins, the stars and the bonus stars' places are drawn from the match seed
  instanceKind: 'random',
  minValue: 0,
  // Just above the best an honest run can reach: every pickup is drawn once, so the most is all of them,
  // 80 coins + 10 stars x 10 + 3 bonus stars x 25 = 255 (MAX_SCORE in src/game.ts). Change it whenever the
  // counts, the points or the run length change; the server rejects values outside the bounds, so a bug that
  // lets a score run free cannot reach the board.
  maxValue: 260,
});

// `uses` names the platform capabilities the game asks for through
// src/beyondplay-platform.ts: request('share') on the end card, the player's
// best for the end card (player.stats), and the player's avatar in every avatar
// kit, so they play as whatever look they chose (src/scene.ts loads it with
// loadPlayerAvatar).
export const game = defineSoloGame({
  challenge,
  uses: ['share', 'player.stats', 'player.avatar:beyonder', 'player.avatar:ape', 'player.avatar:bull', 'player.avatar:bear'],
});

// Phone and desktop (docs/display.md): the stick and the jump button on a
// phone, the keys below on a desktop (src/App.tsx binds them). The camera
// follows the screen's shape, so the view adapts to a wide screen too.
export const display = defineDisplay({
  orientation: 'any',
  input: ['touch', 'mouse', 'keyboard'],
  keys: { move: 'wasd|arrows', jump: 'space' },
});
