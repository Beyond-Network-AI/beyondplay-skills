// How the platform's checks play this game. Both functions run INSIDE the page
// with `t = window.__bpTest`; they must be self-contained (no imports, no
// closures over this file). The render smoke calls play() once and expects a
// finished run with a score above zero; the seed smoke runs script() against
// two seeds and expects identical hashes for the same seed.
export default {
  // The engine steps at 1/120 s; the performance smoke replays the run at this rate.
  stepsPerSecond: 120,
  // A competent run: head for the nearest gem around glowing and missing tiles,
  // keep away from drones, and dash through a laser just before it arrives.
  play(t) {
    const solid = (s, x, z) => { const i = t.tileAt(x, z); return i < 0 || s.tiles[i] === 0; };
    for (let guard = 0; guard < 6000; guard++) {
      const s = t.state();
      if (s.phase !== 'playing') break;
      const x = s.x / 100, z = s.z / 100, vx = s.vx / 100, vz = s.vz / 100;
      // Lasers first: dash through a beam that is about to touch.
      let dashed = false;
      if (s.dashCd === 0 && s.hop === 0) {
        for (const [live, kind, nx1000, nz1000, dcm, spin1000, speedcm] of s.lasers) {
          if (!live) continue;
          const nx = nx1000 / 1000, nz = nz1000 / 1000, d = dcm / 100;
          const side = x * nx + z * nz - d;
          let rate = vx * nx + vz * nz;
          if (kind === 0) rate += (spin1000 / 1000) * (-x * nz + z * nx); else rate -= speedcm / 100;
          if (side * rate >= 0) continue;
          if ((Math.abs(side) - 0.5) / Math.abs(rate) < 0.12) {
            const way = side >= 0 ? -1 : 1;
            t.moveAtStep(s.step + 1, nx * way, nz * way);
            t.dashAtStep(s.step + 1);
            dashed = true;
            break;
          }
        }
        if (!dashed) for (const [dx, dz, live] of s.drones) {
          if (live && Math.hypot(x - dx / 100, z - dz / 100) < 1.1) { t.dashAtStep(s.step + 1); dashed = true; break; }
        }
      }
      if (!dashed) {
        // The nearest gem on solid floor, else the centre.
        let tx = -x, tz = -z, best = Infinity;
        for (const [gx, gz] of s.gemsAt) {
          const dd = (gx / 100 - x) ** 2 + (gz / 100 - z) ** 2;
          if (dd < best && solid(s, gx, gz)) { best = dd; tx = gx / 100 - x; tz = gz / 100 - z; }
        }
        let m = Math.hypot(tx, tz) || 1;
        let ux = tx / m, uz = tz / m;
        const clear = (ax, az) => [50, 100, 160].every((k) => solid(s, (x + ax * k / 100) * 100, (z + az * k / 100) * 100));
        if (!solid(s, s.x, s.z)) {
          // On a glowing tile: off it, to the nearest one that holds.
          let bx = 0, bz = 0, bd = Infinity;
          for (let a = 0; a < 16; a++) for (const r of [1, 2, 3]) {
            const px = x + Math.cos(a * 0.3927) * r, pz = z + Math.sin(a * 0.3927) * r;
            if (Math.hypot(px, pz) < 8.5 && solid(s, px * 100, pz * 100) && r < bd) { bd = r; bx = px - x; bz = pz - z; }
          }
          m = Math.hypot(bx, bz) || 1; ux = bx / m; uz = bz / m;
        } else if (!clear(ux, uz)) {
          let found = false;
          for (const a of [0.6, -0.6, 1.2, -1.2, 2, -2, 3]) {
            const c = Math.cos(a), sn = Math.sin(a), ax = ux * c - uz * sn, az = ux * sn + uz * c;
            if (clear(ax, az)) { ux = ax; uz = az; found = true; break; }
          }
          if (!found) { ux = 0; uz = 0; }
        }
        // Away from a drone that is close.
        for (const [dx, dz, live] of s.drones) {
          if (!live) continue;
          const ax = x - dx / 100, az = z - dz / 100, dd = Math.hypot(ax, az);
          if (dd < 2.5 && dd > 0) { ux += (ax / dd) * (2.5 - dd); uz += (az / dd) * (2.5 - dd); }
        }
        m = Math.hypot(ux, uz);
        if (m > 1) { ux /= m; uz /= m; }
        t.moveAtStep(s.step + 1, ux, uz);
      }
      t.tick(3);
    }
    return t.state();
  },
  // A fixed input schedule, the same for every seed: turn a little and dash every
  // second until the run ends (three hits, or the full ninety seconds).
  script(t) {
    for (let i = 0; i < 100; i++) {
      const s = t.state();
      if (s.phase !== 'playing') break;
      t.moveAtStep(s.step + 1, Math.cos(i * 1.3), Math.sin(i * 1.3));
      t.dashAtStep(s.step + 60);
      t.tick(120);
    }
    return t.state();
  },
  // smoke:keys holds D (move) and Space (dash) for 30 steps each from a fresh run: both move the player at once.
};
