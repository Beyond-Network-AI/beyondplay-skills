// How the platform's checks play this game. Both functions run INSIDE the page
// with `t = window.__bpTest`; they must be self-contained (no imports, no
// closures over this file). The render smoke calls play() once and expects a
// finished run with a score above zero; the seed smoke runs script() against
// two seeds and expects identical hashes for the same seed.
export default {
  // The engine steps at 1/120 s; the performance smoke replays the run at this rate.
  stepsPerSecond: 120,
  // A perfect dancer: every note of the chart tapped on the step nearest its time, then the song plays out.
  play(t) {
    const s = t.state();
    for (const [step, lane] of s.plan) t.tapAtStep(step, lane);
    for (let guard = 0; guard < 200 && t.state().phase === 'playing'; guard++) t.tick(60);
    return t.state();
  },
  // A fixed input schedule, the same for every seed: a tap every eighth note or so, the lanes in turn, until the
  // song ends. It hits some notes and strays on others, differently for each chart.
  script(t) {
    for (let i = 0; i < 260; i++) t.tapAtStep(28 * i + 8, i % 4);
    for (let guard = 0; guard < 200 && t.state().phase === 'playing'; guard++) t.tick(60);
    return t.state();
  },
  // How smoke:keys presses each lane's key: from a reset, the engine is ticked to just before the first note of
  // that lane, so the press (after `settle` steps) lands on it. Each setup names its own lane.
  keys: {
    settle: 30,
    ticks: 20,
    verbs: {
      'step left': { setup(t) { const s = t.state(); const n = s.plan.find((p) => p[1] === 0 && p[0] > s.step + 60); t.tick(n[0] - s.step - 31); } },
      'step down': { setup(t) { const s = t.state(); const n = s.plan.find((p) => p[1] === 1 && p[0] > s.step + 60); t.tick(n[0] - s.step - 31); } },
      'step up': { setup(t) { const s = t.state(); const n = s.plan.find((p) => p[1] === 2 && p[0] > s.step + 60); t.tick(n[0] - s.step - 31); } },
      'step right': { setup(t) { const s = t.state(); const n = s.plan.find((p) => p[1] === 3 && p[0] > s.step + 60); t.tick(n[0] - s.step - 31); } },
    },
  },
};
