// The only file the platform reads to learn what this game is. The build emits
// dist/beyondplay.json from it. Keep it to the define* calls: no DOM, no game
// code, nothing that runs at import time beyond these declarations.
import { defineChallenge, defineDisplay, defineSoloGame } from './beyondplay-kit';
import { defineTunables } from './beyondplay-tune';

// The run's main numbers: read by src/game.ts, shown as live sliders in the preview, played as declared once
// published. One per line: the preview saves a slider into `value` here.
export const tune = defineTunables({
  speed: { value: 6.5, min: 5, max: 7, step: 0.1, label: 'Speed', unit: 'm/s' },
});

export const challenge = defineChallenge({
  metricLabel: 'Score',     // metres climbed plus three a star
  lowerIsBetter: false,
  seed: true,               // the course is drawn from the match seed
  instanceKind: 'random',
  minValue: 0,
  // Just above the best an honest run can reach. A perfect climb (full speed on every link, no waiting for a swinging
  // platform, no fall, every star) reaches at most about 120 m and 290 points on the best of a thousand courses, 240 on
  // an average one, at the declared speed; the tunable's top speed (7 m/s, 8% faster) adds at most about 25. The smoke
  // driver's best over two hundred courses is about 205. Change it whenever the jump, the course, the run length, the
  // scoring or the speed's range changes; the server rejects values outside the bounds, so a bug that lets a score run
  // free cannot reach the board.
  maxValue: 350,
});

// `uses` names the platform capabilities the game asks for through
// src/beyondplay-platform.ts: request('share') on the end card, the player's best
// (player.stats) for the end card, and the player's avatar in every avatar kit,
// so they climb as whatever look they chose (src/scene.ts loads it with
// loadPlayerAvatar).
export const game = defineSoloGame({
  challenge,
  uses: ['share', 'player.stats', 'player.avatar:beyonder', 'player.avatar:ape', 'player.avatar:bull', 'player.avatar:bear'],
});

// Phone and desktop (docs/display.md): the stick and the jump button on a phone,
// the keys below on a desktop (src/App.tsx binds them). The camera follows the
// screen's shape, so the view adapts to a wide screen too.
export const display = defineDisplay({
  orientation: 'any',
  input: ['touch', 'mouse', 'keyboard'],
  keys: { move: 'wasd|arrows', jump: 'space' },
});
