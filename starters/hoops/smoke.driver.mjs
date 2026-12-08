// How the platform's checks play this game. Both functions run INSIDE the page
// with `t = window.__bpTest`; they must be self-contained (no imports, no
// closures over this file). The render smoke calls play() once and expects a
// finished run with a score above zero; the seed smoke runs script() against
// two seeds and expects identical hashes for the same seed.
export default {
  // The engine steps at 1/120 s; the performance smoke replays the run at this rate.
  stepsPerSecond: 120,
  // A competent run: with a ball in hand, find where the hoop will be when the
  // shot comes down (a sliding hoop is led) and shoot there: the depth sets the
  // power, the side the aim.
  play(t) {
    for (let guard = 0; guard < 6000; guard++) {
      const s = t.state();
      if (s.phase !== 'playing') break;
      if (s.ready) {
        const [x, z] = t.hoopAt(s.step + s.windup + s.flight - 1);
        t.shootAtStep(s.step + 1, x / z, (z - s.dMin) / (s.dMax - s.dMin));
        t.tick(s.windup + 2);
        continue;
      }
      t.tick(4);
    }
    return t.state();
  },
  // A fixed input schedule, the same for every seed: a shot every 1.6 seconds,
  // cycling through a few aims and powers, until the buzzer; then the last
  // ball lands and the run ends.
  script(t) {
    const aims = [0, 0.06, -0.05, 0.12, -0.1, 0.02, 0.2, -0.18];
    const powers = [0.34, 0.31, 0.38, 0.29, 0.45, 0.36, 0.52, 0.24];
    for (let i = 0; i < 80; i++) {
      const s = t.state();
      if (s.phase !== 'playing') break;
      t.shootAtStep(s.step + 1, aims[i % aims.length], powers[i % powers.length]);
      t.tick(192);
    }
    for (let i = 0; i < 100 && t.state().phase === 'playing'; i++) t.tick(120);
    return t.state();
  },
};
