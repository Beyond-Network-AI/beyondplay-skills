// How the platform's checks play this game. Both functions run INSIDE the page
// with `t = window.__bpTest`; they must be self-contained (no imports, no
// closures over this file). The render smoke calls play() once and expects a
// finished run with a score above zero; the seed smoke runs script() against
// two seeds and expects identical hashes for the same seed.
export default {
  // The engine steps at 1/120 s; the performance smoke replays the run at this rate.
  stepsPerSecond: 120,
  // A collector: head for the bonus star while one is out, else the nearest
  // pickup still there (low ones first), steering with the stick relative to
  // the heading the engine reads it against; jump at something high and close,
  // or when stuck, and give up on a pickup it cannot reach.
  play(t) {
    const plan = t.state().plan;
    let target = -1, stuck = 0, sinceJump = 0, lastX = null, lastZ = null;
    const skip = {};
    for (let guard = 0; guard < 4000; guard++) {
      const s = t.state();
      if (s.phase !== 'playing') break;
      let goal = null;
      if (s.bonus && !skip[`b${s.bonus.join(',')}`]) goal = { key: `b${s.bonus.join(',')}`, x: s.bonus[0], y: s.bonus[1], z: s.bonus[2] };
      else {
        if (target < 0 || s.taken[target] || skip[target]) {
          target = -1;
          let best = Infinity;
          for (let i = 0; i < s.taken.length; i++) {
            if (s.taken[i] || skip[i]) continue;
            const p = plan[i], dx = p[1] - s.x, dz = p[3] - s.z, up = Math.max(0, p[2] - s.y - 200);
            const d = dx * dx + dz * dz + up * up * 40;
            if (d < best) { best = d; target = i; }
          }
        }
        if (target >= 0) goal = { key: target, x: plan[target][1], y: plan[target][2], z: plan[target][3] };
      }
      if (!goal) { t.tick(12); continue; }
      const dx = goal.x - s.x, dz = goal.z - s.z, d = Math.sqrt(dx * dx + dz * dz) || 1;
      // The stick for a heading: forward is the heading (hx, hz), right is (-hz, hx); the stick's y is down.
      const stick = (h) => { const hx = h[0] / 1000, hz = h[1] / 1000; return [(dx * -hz + dz * hx) / d, -(dx * hx + dz * hz) / d]; };
      // A held stick is read against the heading it latched; turned more than 20° it reads the camera afresh.
      const kept = stick(s.ref);
      const latched = (kept[0] * s.hold[0] + kept[1] * s.hold[1]) / 1000 > 0.96;
      const m = latched ? kept : stick(s.view);
      t.moveAtStep(s.step + 1, m[0], m[1]);
      const moved = lastX === null ? 100 : Math.sqrt((s.x - lastX) * (s.x - lastX) + (s.z - lastZ) * (s.z - lastZ));
      lastX = s.x; lastZ = s.z;
      stuck = moved < 6 ? stuck + 1 : 0;
      sinceJump += 1;
      if (s.grounded && sinceJump > 8 && ((goal.y - s.y > 190 && d < 300) || stuck >= 2)) { t.jumpAtStep(s.step + 2); sinceJump = 0; }
      if (stuck > 14) { skip[goal.key] = 1; target = -1; stuck = 0; }
      t.tick(6);
    }
    return t.state();
  },
  // A fixed input schedule, the same for every seed: a turn of the stick and a
  // jump every second until the run ends (the full sixty seconds).
  script(t) {
    const moves = [[0, -1], [0.7, -0.7], [1, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7]];
    for (let i = 0; i < 70; i++) {
      const s = t.state();
      if (s.phase !== 'playing') break;
      const m = moves[i % moves.length];
      t.moveAtStep(s.step + 1, m[0], m[1]);
      t.jumpAtStep(s.step + 40);
      t.tick(120);
    }
    return t.state();
  },
};
