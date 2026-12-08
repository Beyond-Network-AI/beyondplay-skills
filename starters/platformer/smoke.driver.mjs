// How the platform's checks play this game. Both functions run INSIDE the page
// with `t = window.__bpTest`; they must be self-contained (no imports, no
// closures over this file). The render smoke calls play() once and expects a
// finished run with a score above zero; the seed smoke runs script() against
// two seeds and expects identical hashes for the same seed. The keys smoke
// holds each declared key (move: D, jump: Space) for 30 steps with no tuning.
export default {
  // The engine steps at 1/120 s; the performance smoke replays the run at this rate.
  stepsPerSecond: 120,
  // A competent climb: run at the next platform, jump from the near edge, steer
  // in the air, wait for a swinging platform to come close, and ride springs up.
  play(t) {
    const go = (s, dx, dz) => {
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < 0.05) t.moveAtStep(s.step + 1, 0, 0);
      else t.moveAtStep(s.step + 1, dx / d, dz / d);
    };
    for (let guard = 0; guard < 8000; guard++) {
      const s = t.state();
      if (s.phase !== 'playing') break;
      if (s.respawn > 0) { t.tick(4); continue; }
      const cur = s.near[0];
      const next = s.near[1];
      const px = s.x / 100, pz = s.z / 100;
      const dx = next[2] / 100 - px, dz = next[4] / 100 - pz;
      const dist = Math.sqrt(dx * dx + dz * dz);
      const r = next[5] / 100;
      if (s.grounded) {
        const ownR = cur[5] / 100;
        const ox = px - cur[2] / 100, oz = pz - cur[4] / 100;
        const edge = dist - r;                    // metres to the next platform's near edge
        const rise = (next[3] - cur[3]) / 100;
        let reach = 2.1 - Math.max(0, rise - 1) * 0.6;
        if (next[1] === 1) {
          // A swinging platform: wait a step back from this edge until it comes round. The closest it
          // comes is its edge seen from the middle of its swing.
          const sx = next[6] / 100 - px, sz = next[7] / 100 - pz;
          const sd = Math.sqrt(sx * sx + sz * sz) || 1;
          reach = Math.max(reach, sd - r + 0.25);
          if (edge > reach) {
            const ahead = (ox * sx + oz * sz) / sd; // how far toward it the player already stands
            if (ahead < ownR - 1.0) go(s, sx, sz); else t.moveAtStep(s.step + 1, 0, 0);
            t.tick(3);
            continue;
          }
        }
        go(s, dx, dz);
        const toward = (s.vx * dx + s.vz * dz) / Math.max(dist, 0.01) / 100; // metres a second toward it
        const ahead = (ox * dx + oz * dz) / Math.max(dist, 0.01); // how far toward it the player stands
        if ((edge < reach && toward > 3) || ahead > ownR - 0.25) t.jumpAtStep(s.step + 1);
      } else if (dist < 0.35) {
        t.moveAtStep(s.step + 1, 0, 0);           // over the middle: drop straight down
      } else {
        go(s, dx, dz);                            // steer for the middle of the next platform
      }
      t.tick(3);
    }
    return t.state();
  },
  // A fixed input schedule, the same for every seed: run up the course (+Z),
  // jump, stop, and again, until the sixty seconds run out. It reaches a
  // platform or two on some courses and falls on others; either way the same
  // seed gives the same run.
  script(t) {
    for (let i = 0; i < 120; i++) {
      const s = t.state();
      if (s.phase !== 'playing') break;
      t.moveAtStep(s.step + 1, 0, 1);
      t.jumpAtStep(s.step + 30);
      t.moveAtStep(s.step + 71, 0, 0);
      t.tick(80);
    }
    return t.state();
  },
};
