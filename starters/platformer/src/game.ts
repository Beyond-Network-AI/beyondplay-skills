// Platformer starter engine ("Sky Climb"): the player runs and jumps up a
// course of floating platforms drawn from the match seed. Gaps to clear,
// platforms that swing side to side, springs that launch, stars to collect and
// checkpoints. Falling off drops the player back to the last checkpoint after a
// short wait; the clock keeps running. A run is sixty seconds. Make it your own
// game: change the course, the jump, the scoring. Keep its shape: it is the
// deterministic core the platform's checks rely on.
//
// Determinism contract (duel fairness):
//   - The course is drawn from the match seed, a chunk at a time, each chunk
//     its own stream of the seed. Never Math.random after start, never the
//     wall clock.
//   - Time is a step counter at a fixed 1/120 s. The shell converts real time
//     into whole steps; the engine never reads a clock.
//   - Inputs are applied at exact steps (moveAtStep, jumpAtStep), so the same
//     seed and the same inputs give the same run, hash and score anywhere.
//     A move is a direction in the world (x, z), not on the screen: the shell
//     turns the stick by the camera before it hands it over, so the camera,
//     which is look only, never reaches the simulation.
//   - Only + - * / and Math.sqrt, Math.floor, Math.round, Math.min, Math.max in
//     the simulation: they give the same bits in every browser. Math.sin, cos,
//     atan2 and hypot may differ in the last bit between engines, which is
//     enough to split two runs of a duel; the course's directions come from a
//     table and the moving platforms swing on a polynomial.
//   - The engine knows nothing about meshes, clips or sound: the shell listens
//     to its events and shows them.
//
// A run must end, and no score is free:
//   - The run ends by the clock (RUN_STEPS). The course never runs out: it is
//     planned a chunk ahead of the player (planChunk), so a run that climbs
//     faster than you expected still meets platforms, never a free fall upward.
//   - The score is the height of the highest platform landed on plus a bonus a
//     star. Set maxValue in src/beyondplay.config.ts from these numbers: just
//     above the best an honest run can reach.

import { tune } from './beyondplay.config';

export const DT = 1 / 120;
export const RUN_STEPS = Math.round(60 / DT); // a 60 second run
export const STAR_BONUS = 3;                  // points a star

// The player: one fixed hitbox for every avatar (a 0.35 m radius, 1.7 m tall, feet at y).
export const RADIUS = 0.35;
export const HEIGHT = 1.7;
// The running speed is a tunable (src/beyondplay.config.ts: tune.speed, 6.5 m/s as shipped), read every step.
const ACCEL_GROUND = 55;        // metres a second, a second
const DECEL_GROUND = 70;
const ACCEL_AIR = 34;
const DECEL_AIR = 5;
const GRAVITY = 26;
const JUMP_SPEED = 9.6;         // 1.77 m at the top, 0.74 s back to the same height
const SPRING_SPEED = 17.5;      // 5.9 m at the top
const MAX_FALL = 28;
const COYOTE_STEPS = Math.round(0.1 / DT);   // a jump still works this long after stepping off an edge
const BUFFER_STEPS = Math.round(0.14 / DT);  // a jump pressed this long before landing still happens
const LAND_GRACE = 0.18;        // the feet may stand this far past a platform's edge
const FALL_DEPTH = 7;           // metres under the last platform stood on: fallen off
const RESPAWN_STEPS = Math.round(0.7 / DT);  // the penalty: frozen this long, then back at the checkpoint
const STAR_REACH = 1.15;        // from the star to the middle of the body
const BODY_MID = 0.9;

// The course.
const CHUNK = 12;               // platforms planned at a time
const PLAN_LEAD = 10;           // plan the next chunk when the player is this close to the end of the plan
const CHECKPOINT_EVERY = 6;     // every sixth platform is a checkpoint
const NEAR_BELOW = 12;          // platforms under the player that can still be landed on
const NEAR_ABOVE = 6;

/** What a platform is. */
export const STATIC = 0;
export const MOVING = 1;     // swings side to side across the course
export const SPRING = 2;     // launches whoever lands on it
export const CHECKPOINT = 3; // a fall brings the player back here
export type Kind = typeof STATIC | typeof MOVING | typeof SPRING | typeof CHECKPOINT;

export interface Platform {
  i: number;
  kind: Kind;
  cx: number; cz: number;   // the middle of its swing (where a static platform is)
  y: number;                // its top
  r: number;                // its radius
  ax: number; az: number;   // a moving platform's half swing (metres, across the course)
  period: number;           // steps for one swing there and back
  phase: number;            // 0 to 1
  x: number; z: number;     // where it is now
  dx: number; dz: number;   // how far it moved this step
}
export interface Star { x: number; y: number; z: number; from: number; taken: boolean }
export type Input = { verb: 'move'; x: number; z: number } | { verb: 'jump' };

export interface GameEvents {
  onScoreChange?: (score: number) => void;
  onJump?: () => void;
  onLand?: (impact: number, p: Platform) => void;
  onSpring?: (p: Platform) => void;
  onStar?: (stars: number, star: Star) => void;
  onCheckpoint?: (p: Platform) => void;
  onFall?: () => void;
  onRespawn?: (p: Platform) => void;
  onGameOver?: (score: number) => void;
}

// Course directions in ten degree steps, -60 to +60 around +Z: [x, z]. A table, not Math.sin.
const DIRS: ReadonlyArray<readonly [number, number]> = [
  [-0.8660254038, 0.5], [-0.7660444431, 0.6427876097], [-0.6427876097, 0.7660444431], [-0.5, 0.8660254038],
  [-0.3420201433, 0.9396926208], [-0.1736481777, 0.984807753], [0, 1], [0.1736481777, 0.984807753],
  [0.3420201433, 0.9396926208], [0.5, 0.8660254038], [0.6427876097, 0.7660444431], [0.7660444431, 0.6427876097],
  [0.8660254038, 0.5],
];

// ── Seeded PRNG (same construction as the platform seed bootstrap) ──────────
function xmur3(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}
function mulberry32(a: number): () => number {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A smooth swing from -1 to 1 and back as u goes 0 to 1, close to a sine, from + and * only. */
function swing(u: number): number {
  const f = u - Math.floor(u);
  const tri = f < 0.5 ? 4 * f - 1 : 3 - 4 * f;
  return tri * (1.5 - 0.5 * tri * tri);
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export class ClimbGame {
  phase: 'playing' | 'gameover' = 'playing';
  score = 0;
  step = 0;
  hash = 2166136261;  // FNV-1a fold of the visible state, per step
  x = 0; y = 0; z = 0;
  vx = 0; vy = 0; vz = 0;
  grounded = true;
  on = 0;             // the platform stood on now, or last
  groundY = 0;        // the top of that platform
  height = 0;         // the highest top landed on (metres)
  stars = 0;
  falls = 0;
  checkpoint = 0;     // the platform a fall brings the player back to
  respawn = 0;        // steps until the player is back (0: playing)
  moveX = 0; moveZ = 0; // the move held now, a world direction of length 0 to 1
  platforms: Platform[] = [];
  starList: Star[] = [];
  private coyote = 0;
  private buffer = 0;
  private heading = 0; // the course's direction, in ten degree steps
  private chunk = 0;
  private queue = new Map<number, Input[]>();
  private readonly cosmetic = mulberry32(0x9e3779b9); // never touches gameplay

  constructor(private readonly seed: string | null, private readonly ev: GameEvents = {}) {
    this.reset();
  }

  /** Seconds left in the run. */
  get timeLeft(): number { return Math.max(0, (RUN_STEPS - this.step) * DT); }

  /** Plan the next chunk of platforms: each chunk its own stream of the seed, so the course is the same for both
   *  players however far a run climbs, and there is always more of it. */
  private planChunk(): void {
    const rng = mulberry32(xmur3(`${this.seed ?? 'solo-fallback-seed'}:climb:${this.chunk}`)());
    for (let n = 0; n < CHUNK; n++) {
      const i = this.platforms.length;
      if (i === 0) { this.add({ i, kind: STATIC, cx: 0, cz: 0, y: 0, r: 2.4 }); continue; }
      const prev = this.platforms[i - 1];
      const ramp = Math.min(1, i / 45); // 0 at the start, 1 from the 45th platform on
      let kind: Kind = STATIC;
      if (i % CHECKPOINT_EVERY === 0) kind = CHECKPOINT;
      else if (i >= 3) {
        const p = rng();
        const spring = 0.09 + 0.05 * ramp;
        if (p < spring && prev.kind !== SPRING) kind = SPRING;
        else if (p < spring + 0.12 + 0.26 * ramp) kind = MOVING;
      }
      // The heading drifts in ten degree steps and leans back toward straight up the course.
      const turn = Math.floor(rng() * 5) - 2 - (rng() < 0.35 ? Math.sign(this.heading) : 0);
      this.heading = clamp(this.heading + turn, -6, 6);
      const [sx, sz] = DIRS[this.heading + 6];
      const r = kind === CHECKPOINT ? 1.9 : kind === SPRING ? 1.15 : kind === MOVING ? 1.1 + rng() * 0.25 : 1.05 + rng() * 0.55 - 0.2 * ramp;
      const afterSpring = prev.kind === SPRING;
      const easy = i <= 2;
      const gap = afterSpring ? 0.6 + rng() * 0.8 : easy ? 0.8 + rng() * 0.5 : 0.9 + rng() * (0.7 + 0.8 * ramp); // edge to edge
      const rise = afterSpring ? 4.0 + rng() * 0.8 : easy ? 0.5 + rng() * 0.3 : 0.45 + rng() * (0.55 + 0.45 * ramp);
      const d = prev.r + gap + r;
      const amp = kind === MOVING ? 1.0 + rng() * 0.9 : 0;
      const next = this.add({
        i, kind, cx: prev.cx + sx * d, cz: prev.cz + sz * d, y: prev.y + rise, r,
        ax: sz * amp, az: -sx * amp, period: Math.round((3.2 + rng() * 1.2) / DT), phase: rng(),
      });
      // Stars: one over some of the gaps, on the jump's arc, and two up the column a spring launches through.
      if (kind === SPRING) {
        this.starList.push({ x: next.cx, y: next.y + 3.1, z: next.cz, from: i, taken: false });
        this.starList.push({ x: next.cx, y: next.y + 5.2, z: next.cz, from: i, taken: false });
      } else if (!afterSpring && !easy && rng() < 0.4) {
        const m = prev.r + gap / 2;
        this.starList.push({ x: prev.cx + sx * m, y: Math.max(prev.y, next.y) + 1.15 + BODY_MID, z: prev.cz + sz * m, from: i, taken: false });
      }
    }
    this.chunk += 1;
  }

  private add(p: Partial<Platform> & Pick<Platform, 'i' | 'kind' | 'cx' | 'cz' | 'y' | 'r'>): Platform {
    const full: Platform = { ax: 0, az: 0, period: 1, phase: 0, ...p, x: p.cx, z: p.cz, dx: 0, dz: 0 };
    this.place(full);
    full.dx = 0; full.dz = 0;
    this.platforms.push(full);
    return full;
  }

  /** Where a platform is at this step. */
  private place(p: Platform): void {
    if (p.kind !== MOVING) return;
    const s = swing(this.step / p.period + p.phase);
    const x = p.cx + p.ax * s;
    const z = p.cz + p.az * s;
    p.dx = x - p.x; p.dz = z - p.z;
    p.x = x; p.z = z;
  }

  reset(): void {
    this.platforms = [];
    this.starList = [];
    this.chunk = 0;
    this.heading = 0;
    this.step = 0;
    this.planChunk();
    this.phase = 'playing';
    this.score = 0; this.hash = 2166136261;
    // The course is part of the trajectory: two seeds never share a hash, even for a player who never moves.
    for (const p of this.platforms) { this.fold(Math.round(p.cx * 100)); this.fold(Math.round(p.y * 100)); this.fold(Math.round(p.cz * 100)); this.fold(Math.round(p.r * 100)); }
    this.x = 0; this.y = 0; this.z = 0; this.vx = 0; this.vy = 0; this.vz = 0;
    this.grounded = true; this.on = 0; this.groundY = 0; this.height = 0;
    this.stars = 0; this.falls = 0; this.checkpoint = 0; this.respawn = 0;
    this.moveX = 0; this.moveZ = 0; this.coyote = 0; this.buffer = 0;
    this.queue.clear();
    this.ev.onScoreChange?.(0);
  }

  /** Cosmetic randomness for particles and shake; never feeds the simulation. */
  cosmeticRng(): number { return this.cosmetic(); }

  // Live input: applied on the next step.
  move(x: number, z: number): void { this.inputAtStep(this.step + 1, { verb: 'move', x, z }); }
  jump(): void { this.inputAtStep(this.step + 1, { verb: 'jump' }); }

  /** Schedule an input at an exact step (the checks use this). */
  inputAtStep(step: number, input: Input): void {
    const at = Math.max(step, this.step + 1);
    const list = this.queue.get(at);
    if (list) list.push(input); else this.queue.set(at, [input]);
  }

  private apply(input: Input): void {
    if (input.verb === 'jump') { this.buffer = BUFFER_STEPS; return; }
    // Two decimals, at most length 1: the same numbers reach every replay of the run.
    let x = Math.round(clamp(Number(input.x) || 0, -1, 1) * 100) / 100;
    let z = Math.round(clamp(Number(input.z) || 0, -1, 1) * 100) / 100;
    const len = Math.sqrt(x * x + z * z);
    if (len > 1) { x /= len; z /= len; }
    this.moveX = x; this.moveZ = z;
  }

  private land(p: Platform, impact: number): void {
    this.y = p.y; this.vy = 0; this.grounded = true; this.coyote = 0;
    this.on = p.i; this.groundY = p.y;
    if (p.y > this.height) this.height = p.y;
    this.ev.onLand?.(impact, p);
    if (p.kind === CHECKPOINT && p.i > this.checkpoint) { this.checkpoint = p.i; this.ev.onCheckpoint?.(p); }
    if (p.kind === SPRING) {
      this.vy = SPRING_SPEED; this.grounded = false;
      this.ev.onSpring?.(p);
    }
  }

  private fall(): void {
    this.falls += 1;
    this.respawn = RESPAWN_STEPS;
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.buffer = 0;
    this.ev.onFall?.();
  }

  private comeBack(): void {
    const p = this.platforms[this.checkpoint];
    this.x = p.x; this.z = p.z; this.y = p.y;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.grounded = true; this.on = p.i; this.groundY = p.y; this.coyote = 0; this.buffer = 0;
    this.ev.onRespawn?.(p);
  }

  private end(): void {
    this.phase = 'gameover';
    this.ev.onGameOver?.(this.score);
  }

  /** The test hook's setScore: show this score as the run's until the next step (the checks force a five-digit
   *  score on a phone to look for overlap). Never called in play. */
  forceScore(score: number): void {
    this.score = Math.max(0, Math.round(score));
    this.ev.onScoreChange?.(this.score);
  }

  /** The test hook's endRun: end the run now, as a loss would, with the score it has (the checks reach the end card).
   *  Never called in play. */
  endNow(): void {
    if (this.phase !== 'playing') return;
    this.end();
  }

  stepOnce(): void {
    if (this.phase !== 'playing') return;
    this.step += 1;
    const inputs = this.queue.get(this.step);
    if (inputs) { this.queue.delete(this.step); for (const input of inputs) this.apply(input); }
    while (this.on + PLAN_LEAD > this.platforms.length) this.planChunk(); // the course never runs out
    const lo = Math.max(0, this.on - NEAR_BELOW);
    for (let i = lo; i < this.platforms.length; i++) this.place(this.platforms[i]);

    if (this.respawn > 0) {
      this.respawn -= 1;
      if (this.respawn === 0) this.comeBack();
    } else {
      this.run();
    }

    const score = Math.floor(this.height + 1e-6) + this.stars * STAR_BONUS;
    if (score !== this.score) { this.score = score; this.ev.onScoreChange?.(score); }

    // Fold the visible state into the trajectory hash.
    this.fold(Math.round(this.x * 100)); this.fold(Math.round(this.y * 100)); this.fold(Math.round(this.z * 100));
    this.fold(this.score); this.fold(this.on); this.fold(this.grounded ? 1 : 0); this.fold(this.respawn);

    if (this.step >= RUN_STEPS) this.end();
  }

  /** FNV-1a: one number (its low 16 bits) into the hash. */
  private fold(n: number): void {
    this.hash = Math.imul(this.hash ^ (n & 0xffff), 16777619) >>> 0;
  }

  /** Off a platform: keep the speed it was carrying the player at, so a jump from a swinging one goes with it. */
  private leave(p: Platform): void {
    this.vx += p.dx / DT;
    this.vz += p.dz / DT;
  }

  /** One step of the player: ride, run, jump, fall, land, collect. */
  private run(): void {
    // A platform carries whoever stands on it.
    if (this.grounded) { const p = this.platforms[this.on]; this.x += p.dx; this.z += p.dz; }

    // Run toward the held direction; quicker on the ground than in the air.
    const tx = this.moveX * tune.speed;
    const tz = this.moveZ * tune.speed;
    const held = this.moveX !== 0 || this.moveZ !== 0;
    const accel = this.grounded ? (held ? ACCEL_GROUND : DECEL_GROUND) : (held ? ACCEL_AIR : DECEL_AIR);
    let dvx = tx - this.vx;
    let dvz = tz - this.vz;
    const dv = Math.sqrt(dvx * dvx + dvz * dvz);
    const most = accel * DT;
    if (dv > most) { dvx *= most / dv; dvz *= most / dv; }
    this.vx += dvx; this.vz += dvz;
    this.x += this.vx * DT; this.z += this.vz * DT;

    // Jump: on the ground, a moment after stepping off (coyote), or pressed a moment early (buffer).
    if (this.buffer > 0 && (this.grounded || this.coyote > 0)) {
      if (this.grounded) this.leave(this.platforms[this.on]);
      this.vy = JUMP_SPEED; this.grounded = false; this.coyote = 0; this.buffer = 0;
      this.ev.onJump?.();
    }
    if (this.buffer > 0) this.buffer -= 1;

    if (this.grounded) {
      const p = this.platforms[this.on];
      const ox = this.x - p.x, oz = this.z - p.z;
      if (Math.sqrt(ox * ox + oz * oz) > p.r + LAND_GRACE) { this.leave(p); this.grounded = false; this.coyote = COYOTE_STEPS; }
    }
    if (!this.grounded) {
      if (this.coyote > 0) this.coyote -= 1;
      const fromY = this.y;
      const impact = -this.vy;
      this.vy = Math.max(this.vy - GRAVITY * DT, -MAX_FALL);
      this.y += this.vy * DT;
      // Platforms are passed from below and landed on from above: the feet crossed a top this step, inside its edge.
      if (this.vy <= 0) {
        let hit: Platform | null = null;
        const hi = Math.min(this.platforms.length - 1, this.on + NEAR_ABOVE);
        for (let i = Math.max(0, this.on - NEAR_BELOW); i <= hi; i++) {
          const p = this.platforms[i];
          if (fromY < p.y - 1e-9 || this.y > p.y) continue;
          const ox = this.x - p.x, oz = this.z - p.z;
          if (Math.sqrt(ox * ox + oz * oz) > p.r + LAND_GRACE) continue;
          if (!hit || p.y > hit.y) hit = p;
        }
        if (hit) this.land(hit, Math.max(impact, -this.vy));
        else if (this.y < this.groundY - FALL_DEPTH) { this.fall(); return; }
      }
    }

    // Stars near the player's part of the course.
    const mx = this.x, my = this.y + BODY_MID, mz = this.z;
    for (const s of this.starList) {
      if (s.taken || s.from < this.on - 3 || s.from > this.on + 3) continue;
      const ox = s.x - mx, oy = s.y - my, oz = s.z - mz;
      if (ox * ox + oy * oy + oz * oz > STAR_REACH * STAR_REACH) continue;
      s.taken = true;
      this.stars += 1;
      this.ev.onStar?.(this.stars, s);
    }
  }
}
