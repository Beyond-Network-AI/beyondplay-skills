// The only file the platform reads to learn what this game is. The build emits
// dist/beyondplay.json from it. Keep it to the define* calls: no DOM, no game
// code, nothing that runs at import time beyond these declarations.
import { defineChallenge, defineDisplay, defineSoloGame } from './beyondplay-kit';
import { defineTunables } from './beyondplay-tune';

// The run's main numbers: read by src/game.ts, shown as live sliders in the preview, played as declared once
// published. One per line: the preview saves a slider into `value` here.
export const tune = defineTunables({
  timing: { value: 1, min: 0.6, max: 1.6, step: 0.05, label: 'Timing window', unit: 'x' },  // wider is easier
});

export const challenge = defineChallenge({
  metricLabel: 'Score',     // points: 100 a Perfect, 50 a Good, times the combo's multiplier (x1 to x4)
  lowerIsBetter: false,
  seed: true,               // the chart is drawn from the match seed (and the music's fixed tempo)
  instanceKind: 'random',
  minValue: 0,
  // Just above the best an honest run can reach: every note Perfect, the multiplier at x4 from the 31st on. A chart
  // holds at most 213 notes (src/game.ts MAX_NOTES; most hold 160 to 185), so the best is 100 x (10 + 20 + 30 +
  // 4 x 183) = 79,200. Change it whenever the chart, the run length or the scoring changes; the server rejects
  // values outside the bounds, so a bug that lets a score run free cannot reach the board.
  maxValue: 80000,
});

// `uses` names the platform capabilities the game asks for through
// src/beyondplay-platform.ts: request('share') and the player's best
// (player.stats) on the end card, and the player's avatar in every avatar kit,
// so they dance as whatever look they chose (src/scene.ts loads it with
// loadPlayerAvatar).
export const game = defineSoloGame({
  challenge,
  uses: ['share', 'player.stats', 'player.avatar:beyonder', 'player.avatar:ape', 'player.avatar:bull', 'player.avatar:bear'],
});

// Phone and desktop (docs/display.md): a tap on a lane on a phone (two fingers
// for a two-lane step), a lane's key on a desktop (src/App.tsx binds them). The
// camera fits the stage to the screen's shape, so a wide screen sees the whole
// club.
export const display = defineDisplay({
  orientation: 'any',
  input: ['touch', 'mouse', 'keyboard'],
  keys: { 'step left': 'd|left', 'step down': 'f|down', 'step up': 'j|up', 'step right': 'k|right' },
});
