// Explorer starter engine (Star Park): a free-roam collector on a small island
// park. The player walks and runs with a stick (camera-relative), jumps onto
// blocks, ramps and hover pads, and picks up the coins and stars scattered from
// the match seed; a big bonus star appears every fifteen seconds somewhere new.
// Sixty seconds a run. Make it your own game: change the park (PARK), what lies
// in it (plan), the scoring and the run length. Keep its shape: it is the
// deterministic core the platform's checks rely on.
//
// Determinism contract (duel fairness):
//   - Everything a run can pick up (coins, stars, the bonus stars' places) is
//     drawn up front from the match seed. Never Math.random after start, never
//     the wall clock.
//   - Time is a step counter at a fixed 1/120 s. The shell converts real time
//     into whole steps; the engine never reads a clock.
//   - Inputs are applied at exact steps (moveAtStep, jumpAtStep), so the same
//     seed and the same inputs give the same run, hash and score anywhere.
//   - The stick is camera-relative, so the camera's heading (`view`) lives here:
//     the same stick input means the same move in every replay. The scene only
//     puts the camera there. While the stick holds its direction it keeps the
//     heading it was pressed with (`ref`), so the camera can swing behind the
//     run without bending it; move the stick and it reads the camera afresh.
//   - No Math.sin, cos or atan2 in the simulation: they may differ in the last
//     bit between browsers. Directions are unit vectors; dsin/dcos below use
//     only + - * /, which every browser rounds the same way.
//   - The engine knows nothing about meshes, clips or sound: the shell listens
//     to its events and shows them.
//
// A run must end, and no score is free:
//   - The run ends by the clock (RUN_STEPS). Every pickup is drawn once, so the
//     best an honest run can reach is all of them: COINS + STARS * STAR_POINTS +
//     BONUSES * BONUS_POINTS (255 as shipped). Set maxValue in
//     src/beyondplay.config.ts just above it whenever these numbers change.

import { tune } from './beyondplay.config';

export const DT = 1 / 120;
export const RUN_STEPS = Math.round(60 / DT); // a 60 second run
export const BONUS_EVERY = Math.round(15 / DT); // a bonus star every 15 seconds
export const COINS = 80;
export const STARS = 10;
export const BONUSES = Math.floor((RUN_STEPS - 1) / BONUS_EVERY); // at 15, 30 and 45 s
export const COIN_POINTS = 1;
export const STAR_POINTS = 10;
export const BONUS_POINTS = 25;
export const MAX_SCORE = COINS * COIN_POINTS + STARS * STAR_POINTS + BONUSES * BONUS_POINTS;

// The speed with the stick pushed all the way and the jump are tunables (src/beyondplay.config.ts): read where they
// are used, so the preview's sliders apply at once.
/** Metres a second, the stick pushed all the way (tune.speed, 6.8 as shipped). */
export const runSpeed = () => tune.speed;
const ACCEL = 40;               // m/s² toward the stick's speed on the ground
const ACCEL_AIR = 16;
const TURN = 14;                // rad/s the body turns toward where it moves
const VIEW_RATE = 1.4;          // rad/s the camera's heading swings behind a sideways run at full speed
const LATCH = 0.94;             // the stick keeps the heading it was pressed with while it stays within 20° of its direction
const GRAVITY = 24;
const FALL_GRAVITY = 1.35;      // falling is a little faster than rising: snappier jumps
const COYOTE = Math.round(0.1 / DT);   // a jump still counts this long after walking off an edge
const BUFFER = Math.round(0.12 / DT);  // a jump pressed this long before landing still happens
export const RADIUS = 0.38;     // the body's one fixed hitbox, the same for every avatar
export const BODY_H = 1.8;
const STEP = 0.35;              // walks up anything this much higher without a jump
const SNAP = 0.25;              // stays on a ramp going down instead of hopping
const FOOT = 0.2;               // stands on an edge this far past it
const DEAD = 0.12;              // stick dead zone

// ── Deterministic maths ─────────────────────────────────────────────────────
const TAU = Math.PI * 2;
/** sin from + - * / only, the same to the last bit in every browser. */
export function dsin(a: number): number {
  a -= TAU * Math.round(a / TAU);
  if (a > Math.PI / 2) a = Math.PI - a;
  else if (a < -Math.PI / 2) a = -Math.PI - a;
  const a2 = a * a;
  return a * (1 - (a2 / 6) * (1 - (a2 / 20) * (1 - (a2 / 42) * (1 - (a2 / 72) * (1 - (a2 / 110) * (1 - (a2 / 156) * (1 - a2 / 210)))))));
}
export function dcos(a: number): number { return dsin(a + Math.PI / 2); }
function r1(n: number): number { return Math.round(n * 10) / 10; }
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

// ── The park ────────────────────────────────────────────────────────────────
// Metres, y up, the fountain at the origin, the player starting south of it
// looking north (+z). The scene builds every mesh from this, and the engine
// collides with it, so changing a number here moves both.

/** A box: footprint centred on (x, z), w along x, d along z, solid from y0 (0, the ground) up to h. */
export interface Box { x: number; z: number; w: number; d: number; h: number; y0?: number }
/** A ramp: a wedge on a w x d footprint rising from the ground to h toward `up`. */
export interface Ramp { x: number; z: number; w: number; d: number; h: number; up: '+x' | '-x' | '+z' | '-z' }
/** A round pad: radius r, solid from y0 up to h (a hover pad floats when y0 > 0). */
export interface Pad { x: number; z: number; r: number; h: number; y0?: number }
/** A tree (s scales it): its trunk blocks the player; the camera passes through it. */
export interface Tree { x: number; z: number; s: number }
export interface Lamp { x: number; z: number }
export interface Park {
  radius: number;                          // how far from the centre the player can walk
  spawn: { x: number; z: number };
  ring: number;                            // radius of the ring path; spokes run from the fountain to the shore
  spokes: number;
  fountain: { r: number; h: number; pillarR: number; pillarH: number };
  boxes: Box[];
  ramps: Ramp[];
  pads: Pad[];
  trees: Tree[];
  lamps: Lamp[];
}

export const PARK: Park = {
  radius: 23.6,
  spawn: { x: 0, z: -11 },
  ring: 12.5,
  spokes: 4,
  fountain: { r: 2.8, h: 0.55, pillarR: 0.55, pillarH: 1.9 },
  boxes: [
    // North-east: three steps up.
    { x: 7.5, z: 17.0, w: 3.6, d: 3.6, h: 1.1 },
    { x: 10.8, z: 17.4, w: 3.0, d: 3.0, h: 2.1 },
    { x: 14.6, z: 14.4, w: 3.0, d: 3.0, h: 3.1 },
    // North-west: the deck at the top of the ramp, and a tower a jump away.
    { x: -8.5, z: 18.5, w: 3.4, d: 3.0, h: 1.8 },
    { x: -13.4, z: 16.6, w: 2.8, d: 2.8, h: 2.9 },
    // South-east: the stage and the block past the kicker.
    { x: 5.5, z: -19.0, w: 4.0, d: 2.6, h: 0.6 },
    { x: 14.6, z: -15.0, w: 2.6, d: 3.0, h: 1.9 },
    // Two flower beds inside the ring, low enough to walk onto.
    { x: 7.0, z: 3.5, w: 2.2, d: 2.2, h: 0.32 },
    { x: -7.0, z: -3.5, w: 2.2, d: 2.2, h: 0.32 },
  ],
  ramps: [
    { x: -8.5, z: 15.0, w: 2.6, d: 4.0, h: 1.8, up: '+z' },
    { x: 10.0, z: -15.5, w: 4.0, d: 3.0, h: 1.3, up: '+x' },
  ],
  pads: [
    // South-west: hover pads, each a jump higher than the last; the last one floats over your head.
    { x: -7.5, z: -15.5, r: 1.7, h: 1.0, y0: 0.55 },
    { x: -11.2, z: -16.4, r: 1.6, h: 2.0, y0: 1.55 },
    { x: -14.6, z: -13.8, r: 1.6, h: 3.0, y0: 2.55 },
  ],
  trees: [
    { x: 5.5, z: 7.5, s: 1.0 }, { x: -6.0, z: 6.5, s: 0.9 }, { x: 6.5, z: -6.5, s: 0.95 }, { x: -5.0, z: -8.0, s: 0.9 },
    { x: 18.5, z: 3.5, s: 1.15 }, { x: 19.5, z: -5.5, s: 1.0 }, { x: 16.0, z: 9.0, s: 0.9 }, { x: 15.5, z: -8.5, s: 1.0 },
    { x: -18.5, z: 4.0, s: 1.1 }, { x: -19.0, z: -5.0, s: 1.0 }, { x: -16.5, z: 10.0, s: 0.95 }, { x: -9.0, z: -20.5, s: 1.0 },
    { x: 4.5, z: 20.5, s: 1.0 }, { x: -3.5, z: 20.0, s: 0.9 }, { x: -3.8, z: -19.0, s: 1.0 }, { x: 20.0, z: 9.5, s: 0.85 },
  ],
  lamps: [
    // Eight around the ring path, four around the fountain.
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ x: r1(14.3 * dsin((k + 0.5) * Math.PI / 4)), z: r1(14.3 * dcos((k + 0.5) * Math.PI / 4)) })),
    ...[0, 1, 2, 3].map((k) => ({ x: r1(4.6 * dsin((k + 0.5) * Math.PI / 2)), z: r1(4.6 * dcos((k + 0.5) * Math.PI / 2)) })),
  ],
};

/** Tree sizes, in metres times the tree's scale. */
export const TREE = { trunkR: 0.32, trunkH: 2.6, canopyY: 3.3, canopyR: 1.55 };
export const LAMP = { r: 0.14, h: 3.3 };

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

// ── Solids: the park flattened into what the player collides with ───────────
// Shape 0 is a box, 1 a ramp, 2 a disc. `wall` marks a post (a trunk, a lamp):
// nothing is placed on it, and the camera passes it by.
interface Solid {
  shape: 0 | 1 | 2;
  minX: number; maxX: number; minZ: number; maxZ: number;
  cx: number; cz: number; r: number; br: number;   // centre, disc radius, bounding radius
  y0: number; h: number;
  up: 0 | 1 | 2 | 3;                               // a ramp rises toward +x, -x, +z, -z
  wall: boolean;
}
function boxSolid(x: number, z: number, w: number, d: number, h: number, y0 = 0, shape: 0 | 1 = 0, up: Solid['up'] = 0): Solid {
  return { shape, minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, cx: x, cz: z, r: 0, br: Math.sqrt(w * w + d * d) / 2, y0, h, up, wall: false };
}
function discSolid(x: number, z: number, r: number, h: number, y0 = 0, wall = false): Solid {
  return { shape: 2, minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, cx: x, cz: z, r, br: r, y0, h, up: 0, wall };
}
const UP = { '+x': 0, '-x': 1, '+z': 2, '-z': 3 } as const;
export const SOLIDS: Solid[] = [
  discSolid(0, 0, PARK.fountain.r, PARK.fountain.h),
  discSolid(0, 0, PARK.fountain.pillarR, PARK.fountain.pillarH),
  ...PARK.boxes.map((b) => boxSolid(b.x, b.z, b.w, b.d, b.h, b.y0 ?? 0)),
  ...PARK.ramps.map((r) => boxSolid(r.x, r.z, r.w, r.d, r.h, 0, 1, UP[r.up])),
  ...PARK.pads.map((p) => discSolid(p.x, p.z, p.r, p.h, p.y0 ?? 0)),
  ...PARK.trees.map((t) => discSolid(t.x, t.z, TREE.trunkR * t.s, TREE.trunkH * t.s, 0, true)),
  ...PARK.lamps.map((l) => discSolid(l.x, l.z, LAMP.r, LAMP.h, 0, true)),
];

/** The solid's top at a point of its footprint (a ramp's slope; flat for the rest). */
function topAt(s: Solid, x: number, z: number): number {
  if (s.shape !== 1) return s.h;
  const t = s.up === 0 ? (x - s.minX) / (s.maxX - s.minX)
    : s.up === 1 ? (s.maxX - x) / (s.maxX - s.minX)
    : s.up === 2 ? (z - s.minZ) / (s.maxZ - s.minZ)
    : (s.maxZ - z) / (s.maxZ - s.minZ);
  return s.h * clamp(t, 0, 1);
}
/** Whether (x, z) is on the solid's footprint grown by `pad`. */
function onFoot(s: Solid, x: number, z: number, pad: number): boolean {
  if (s.shape === 2) { const dx = x - s.cx, dz = z - s.cz, r = s.r + pad; return dx * dx + dz * dz <= r * r; }
  return x >= s.minX - pad && x <= s.maxX + pad && z >= s.minZ - pad && z <= s.maxZ + pad;
}
/** The highest top a body with its feet at y can stand on at (x, z): the ground, or a solid no more than a step up. */
export function floorAt(x: number, z: number, y: number): number {
  let best = 0;
  for (const s of SOLIDS) {
    if (s.wall || !onFoot(s, x, z, FOOT)) continue;
    const top = topAt(s, clamp(x, s.minX, s.maxX), clamp(z, s.minZ, s.maxZ));
    if (top <= y + STEP && top > best) best = top;
  }
  return best;
}
/** The highest surface at (x, z) whatever its height (where a pickup sits); -1 inside a post. */
function surfaceAt(x: number, z: number): number {
  let best = 0;
  for (const s of SOLIDS) {
    if (!onFoot(s, x, z, s.wall ? 0.75 : 0)) continue;
    if (s.wall) return -1;
    best = Math.max(best, topAt(s, x, z));
  }
  return best;
}
/** Whether a point is inside a block, a ramp, a pad or the fountain, and with `posts` a trunk or a lamp too (the
 *  camera's test: while running, a post only hides the hero for a moment, and pulling in for each would make the
 *  camera pump). */
function occupied(x: number, y: number, z: number, posts: boolean): boolean {
  if (y < 0.1) return true;
  for (const s of SOLIDS) if ((posts || !s.wall) && y >= s.y0 && onFoot(s, x, z, 0.25) && y <= topAt(s, x, z) + 0.25) return true;
  return false;
}
/**
 * How far a ray from (ox, oy, oz) along the unit (dx, dy, dz) travels before it enters scenery, up to `max`.
 * The scene's camera uses it to rise or pull in instead of clipping through a block or a pad. Look only.
 */
export function rayDistance(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, posts = false): number {
  const stepLen = 0.2;
  for (let t = stepLen; t <= max; t += stepLen) if (occupied(ox + dx * t, oy + dy * t, oz + dz * t, posts)) return t - stepLen;
  return max;
}

// ── The run ─────────────────────────────────────────────────────────────────
export const COIN = 0;
export const STAR = 1;
export interface Pickup { kind: typeof COIN | typeof STAR; x: number; y: number; z: number; taken: number } // taken: the step, 0 while it is there
export interface Bonus { x: number; y: number; z: number; since: number; taken: number }
export type Input = { kind: 'move'; x: number; y: number } | { kind: 'jump' };

export interface GameEvents {
  onScoreChange?: (score: number) => void;
  /** A pickup was taken; `streak` counts coins taken in quick succession. */
  onPickup?: (kind: 'coin' | 'star' | 'bonus', x: number, y: number, z: number, streak: number) => void;
  /** A bonus star appeared (replacing one not taken in time). */
  onBonus?: (x: number, y: number, z: number) => void;
  onJump?: () => void;
  /** Feet back on something; `speed` is how fast they came down (m/s). */
  onLand?: (speed: number) => void;
  /** A footfall while walking or running. */
  onStep?: (x: number, y: number, z: number, speed: number) => void;
  onGameOver?: (score: number) => void;
}

export class ParkGame {
  phase: 'playing' | 'gameover' = 'playing';
  score = 0;
  step = 0;
  hash = 2166136261;   // FNV-1a fold of the plan, then of the visible state per step
  x = 0; y = 0; z = 0; // the feet
  vx = 0; vy = 0; vz = 0;
  fx = 0; fz = 1;      // facing, a unit vector (0, 1) is +z
  viewX = 0; viewZ = 1; // the camera's heading, a unit vector
  refX = 0; refZ = 1;   // the heading the stick is read against, latched while it holds its direction
  holdX = 0; holdY = 0; // the stick's direction when it latched (a unit vector), 0, 0 when let go
  grounded = true;
  floor = 0;           // the height under the feet (the shadow sits there)
  coins = 0;
  stars = 0;
  bonuses = 0;
  streak = 0;
  pickups: Pickup[] = [];
  bonusSpots: Bonus[] = [];
  /** The bonus star out now (an index into bonusSpots), or -1. */
  bonus = -1;
  private stickX = 0; private stickY = 0;
  private coyote = 0; private buffer = 0;
  private stepAcc = 0;
  private lastCoin = -1000;
  private queue = new Map<number, Input[]>();
  private readonly cosmetic = mulberry32(0x9e3779b9); // never touches gameplay

  constructor(private readonly seed: string | null, private readonly ev: GameEvents = {}) {
    this.reset();
  }

  /** Cosmetic randomness for particles and shake; never feeds the simulation. */
  cosmeticRng(): number { return this.cosmetic(); }

  /** Seconds left in the run. */
  get timeLeft(): number { return Math.max(0, (RUN_STEPS - this.step) * DT); }
  /** Horizontal speed, m/s. */
  get speed(): number { return Math.sqrt(this.vx * this.vx + this.vz * this.vz); }

  /**
   * Draw the run from the seed: the coins in trails, lines, arcs and rings over the park, the stars on its high
   * places (and a few in the air, a jump up), and where each bonus star will appear.
   */
  private plan(): void {
    const rng = mulberry32(xmur3(this.seed ?? 'solo-fallback-seed')());
    const rand = (lo: number, hi: number) => lo + rng() * (hi - lo);
    const placed: { x: number; y: number; z: number }[] = [];
    const clear = (x: number, y: number, z: number, room: number) =>
      placed.every((p) => (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y) + (p.z - z) * (p.z - z) >= room * room);
    const inPark = (x: number, z: number, edge: number) => x * x + z * z <= (PARK.radius - edge) * (PARK.radius - edge);

    // Stars: the top of every block and pad, the fountain's pillar, and some in the air over open ground.
    const spots: { x: number; y: number; z: number }[] = [];
    for (const b of PARK.boxes) spots.push({ x: b.x, y: b.h + 1.0, z: b.z });
    for (const p of PARK.pads) spots.push({ x: p.x, y: p.h + 1.0, z: p.z });
    spots.push({ x: 0, y: PARK.fountain.pillarH + 1.0, z: 0 });
    for (let i = 0; i < 6; i++) {
      for (let tries = 0; tries < 20; tries++) {
        const a = rand(0, TAU), r = Math.sqrt(rand(0.05, 1)) * (PARK.radius - 3);
        const x = r * dsin(a), z = r * dcos(a), top = surfaceAt(x, z);
        if (top < 0 || !inPark(x, z, 3)) continue;
        spots.push({ x, y: top + 2.3, z });
        break;
      }
    }
    for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = spots[i]; spots[i] = spots[j]; spots[j] = t; }
    const stars: Pickup[] = [];
    for (const s of spots) {
      if (stars.length >= STARS) break;
      if (!clear(s.x, s.y, s.z, 4)) continue;
      stars.push({ kind: STAR, x: s.x, y: s.y, z: s.z, taken: 0 });
      placed.push(s);
    }

    // Coins: a welcome line from the start toward the fountain, then shapes drawn from the seed until all are out.
    const coins: Pickup[] = [];
    const tryShape = (points: { x: number; z: number; lift: number }[]) => {
      const ok: { x: number; y: number; z: number }[] = [];
      for (const p of points) {
        if (!inPark(p.x, p.z, 1.6)) continue;
        const top = surfaceAt(p.x, p.z);
        if (top < 0) continue;
        const y = top + 0.85 + p.lift;
        if (!clear(p.x, y, p.z, 1.05)) continue;
        ok.push({ x: p.x, y, z: p.z });
      }
      if (ok.length < 4) return;
      for (const p of ok) {
        if (coins.length >= COINS) break;
        coins.push({ kind: COIN, x: p.x, y: p.y, z: p.z, taken: 0 });
        placed.push(p);
      }
    };
    const s0 = PARK.spawn;
    const bend = rand(-0.12, 0.12);
    tryShape([0, 1, 2, 3, 4].map((i) => ({ x: s0.x + bend * i * i, z: s0.z + 2.4 + i * 1.5, lift: 0 })));
    for (let tries = 0; coins.length < COINS && tries < 600; tries++) {
      const kind = rng();
      const a = rand(0, TAU), r = Math.sqrt(rand(0.02, 1)) * (PARK.radius - 2);
      const cx = r * dsin(a), cz = r * dcos(a);
      const pts: { x: number; z: number; lift: number }[] = [];
      if (kind < 0.42) {
        // A straight line.
        const h = rand(0, TAU), n = 5 + Math.floor(rng() * 3);
        for (let i = 0; i < n; i++) pts.push({ x: cx + dsin(h) * i * 1.5, z: cz + dcos(h) * i * 1.5, lift: 0 });
      } else if (kind < 0.62) {
        // An arc.
        const rad = rand(2.2, 3.6), start = rand(0, TAU), n = 6 + Math.floor(rng() * 3), span = rand(2.4, 4.2);
        for (let i = 0; i < n; i++) { const t = start + (span * i) / (n - 1); pts.push({ x: cx + dsin(t) * rad, z: cz + dcos(t) * rad, lift: 0 }); }
      } else if (kind < 0.8) {
        // A ring around a tree, a lamp or a pad.
        const around = rng() < 0.6 ? PARK.trees[Math.floor(rng() * PARK.trees.length)] : PARK.lamps[Math.floor(rng() * PARK.lamps.length)];
        const start = rand(0, TAU);
        for (let i = 0; i < 8; i++) { const t = start + (TAU * i) / 8; pts.push({ x: around.x + dsin(t) * 1.7, z: around.z + dcos(t) * 1.7, lift: 0 }); }
      } else {
        // An arch over the ground: the middle needs a jump.
        const h = rand(0, TAU);
        const lifts = [0, 0.8, 1.35, 0.8, 0];
        for (let i = 0; i < 5; i++) pts.push({ x: cx + dsin(h) * i * 1.3, z: cz + dcos(h) * i * 1.3, lift: lifts[i] });
      }
      tryShape(pts);
    }
    // Should the park ever be too full for every coin, the rest go in a line along the ring path.
    for (let i = 0; coins.length < COINS && i < 720; i++) {
      const t = i * 0.37, x = (PARK.ring - 0.4) * dsin(t), z = (PARK.ring - 0.4) * dcos(t), top = surfaceAt(x, z);
      if (top < 0 || !clear(x, top + 0.85, z, 1.05)) continue;
      coins.push({ kind: COIN, x, y: top + 0.85, z, taken: 0 });
      placed.push({ x, y: top + 0.85, z });
    }
    this.pickups = [...coins, ...stars];

    // Bonus stars: one of twelve places around the shore or on the highest tops, each far from the last.
    const shore: { x: number; z: number }[] = [];
    for (let k = 0; k < 12; k++) { const t = (k + rand(-0.3, 0.3)) * (TAU / 12); shore.push({ x: 19.5 * dsin(t), z: 19.5 * dcos(t) }); }
    shore.push({ x: PARK.boxes[2].x, z: PARK.boxes[2].z }, { x: PARK.boxes[4].x, z: PARK.boxes[4].z }, { x: PARK.pads[2].x, z: PARK.pads[2].z });
    this.bonusSpots = [];
    let prev = { x: PARK.spawn.x, z: PARK.spawn.z };
    for (let n = 0; n < BONUSES; n++) {
      let pick = shore[0];
      for (let tries = 0; tries < 40; tries++) {
        const c = shore[Math.floor(rng() * shore.length)];
        const top = surfaceAt(c.x, c.z);
        if (top < 0) continue;
        pick = c;
        if ((c.x - prev.x) * (c.x - prev.x) + (c.z - prev.z) * (c.z - prev.z) >= 15 * 15) break;
      }
      const top = Math.max(0, surfaceAt(pick.x, pick.z));
      this.bonusSpots.push({ x: pick.x, y: top + 1.4, z: pick.z, since: 0, taken: 0 });
      prev = pick;
    }
  }

  reset(): void {
    this.plan();
    this.phase = 'playing';
    this.score = 0; this.step = 0;
    this.x = PARK.spawn.x; this.y = 0; this.z = PARK.spawn.z;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.fx = 0; this.fz = 1; this.viewX = 0; this.viewZ = 1; this.refX = 0; this.refZ = 1; this.holdX = 0; this.holdY = 0;
    this.grounded = true; this.floor = 0;
    this.coins = 0; this.stars = 0; this.bonuses = 0; this.streak = 0; this.bonus = -1;
    this.stickX = 0; this.stickY = 0; this.coyote = 0; this.buffer = 0; this.stepAcc = 0; this.lastCoin = -1000;
    this.queue.clear();
    // The hash starts from the plan, so two seeds never share a trajectory hash.
    let h = 2166136261;
    for (const p of this.planList().flat()) { h ^= p & 0xffff; h = Math.imul(h, 16777619); }
    this.hash = h >>> 0;
    this.ev.onScoreChange?.(0);
  }

  /** The plan as whole centimetres: [kind, x, y, z] for each pickup, kind 2 for each bonus place. */
  planList(): number[][] {
    const cm = (n: number) => Math.round(n * 100);
    return [
      ...this.pickups.map((p) => [p.kind, cm(p.x), cm(p.y), cm(p.z)]),
      ...this.bonusSpots.map((b) => [2, cm(b.x), cm(b.y), cm(b.z)]),
    ];
  }

  // Live input: applied on the next step.
  /** The stick, as the HUD's Stick reports it: x right, y down, each -1 to 1. Held until the next move. */
  move(x: number, y: number): void { this.moveAtStep(this.step + 1, x, y); }
  jump(): void { this.jumpAtStep(this.step + 1); }

  /** Schedule an input at an exact step (the checks use these). */
  moveAtStep(step: number, x: number, y: number): void {
    // Quantised to 1/64 so a replay carries the same numbers a live run used.
    this.inputAtStep(step, { kind: 'move', x: Math.round(clamp(x, -1, 1) * 64) / 64, y: Math.round(clamp(y, -1, 1) * 64) / 64 });
  }
  jumpAtStep(step: number): void { this.inputAtStep(step, { kind: 'jump' }); }
  private inputAtStep(step: number, input: Input): void {
    const at = Math.max(step, this.step + 1);
    const list = this.queue.get(at);
    if (list) list.push(input); else this.queue.set(at, [input]);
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
    if (inputs) {
      this.queue.delete(this.step);
      for (const i of inputs) {
        if (i.kind === 'move') { this.stickX = i.x; this.stickY = i.y; }
        else this.buffer = BUFFER;
      }
    }

    // The stick, camera-relative: up on the stick runs where the camera looked when the stick took this direction.
    let sx = this.stickX, sy = this.stickY;
    let m = Math.sqrt(sx * sx + sy * sy);
    let wantX = 0, wantZ = 0;
    if (m > DEAD) {
      sx /= m; sy /= m;
      m = Math.min(1, (m - DEAD) / (1 - DEAD));
      if (this.holdX * sx + this.holdY * sy < LATCH) { this.refX = this.viewX; this.refZ = this.viewZ; this.holdX = sx; this.holdY = sy; }
      // forward = ref, right = (-refZ, refX): the camera looks along it with +y up.
      const dx = this.refX * -sy + -this.refZ * sx;
      const dz = this.refZ * -sy + this.refX * sx;
      const n = Math.sqrt(dx * dx + dz * dz) || 1;
      wantX = (dx / n) * m * runSpeed();
      wantZ = (dz / n) * m * runSpeed();
      const f = rotateToward(this.fx, this.fz, dx / n, dz / n, TURN_COS, TURN_SIN);
      this.fx = f[0]; this.fz = f[1];
    } else { this.holdX = 0; this.holdY = 0; }
    const accel = (this.grounded ? ACCEL : ACCEL_AIR) * DT;
    let ax = wantX - this.vx, az = wantZ - this.vz;
    const al = Math.sqrt(ax * ax + az * az);
    if (al > accel) { ax *= accel / al; az *= accel / al; }
    this.vx += ax; this.vz += az;

    // The camera's heading swings round behind the run, so the player sees where they are going without steering it:
    // gently as it settles behind a forward run, fastest behind a sideways one, at half that behind a run back at it.
    const sp = this.speed;
    if (sp > 0.5) {
      const mx = this.vx / sp, mz = this.vz / sp;
      const c = mx * this.viewX + mz * this.viewZ;          // the cosine of the run's angle off the heading
      const w = c >= 0 ? Math.min(1, (1 - c) * 1.5) : 1 + c * 0.5;
      const turn = VIEW_RATE * (sp / runSpeed()) * w * DT;
      if (turn > 0) {
        const v = rotateToward(this.viewX, this.viewZ, mx, mz, dcos(turn), dsin(turn));
        this.viewX = v[0]; this.viewZ = v[1];
      }
    }

    this.moveFlat();
    this.moveUp();

    // Footfalls, for the dust and the sound.
    if (this.grounded && sp > 0.8) {
      this.stepAcc += sp * DT;
      const stride = 0.6 + 0.22 * sp;
      if (this.stepAcc >= stride) { this.stepAcc -= stride; this.ev.onStep?.(this.x, this.y, this.z, sp); }
    } else if (this.grounded) this.stepAcc = 0;

    this.collect();

    // A bonus star every BONUS_EVERY steps, somewhere new; one not taken in time moves on.
    if (this.step % BONUS_EVERY === 0 && this.step < RUN_STEPS) {
      const n = this.step / BONUS_EVERY - 1;
      if (n >= 0 && n < this.bonusSpots.length) {
        this.bonus = n;
        const b = this.bonusSpots[n];
        b.since = this.step;
        this.ev.onBonus?.(b.x, b.y, b.z);
      }
    }

    const score = this.coins * COIN_POINTS + this.stars * STAR_POINTS + this.bonuses * BONUS_POINTS;
    if (score !== this.score) { this.score = score; this.ev.onScoreChange?.(score); }

    // Fold the visible state into the trajectory hash.
    let h = this.hash;
    for (const n of [Math.round(this.x * 100), Math.round(this.y * 100), Math.round(this.z * 100), this.score, Math.round(this.fx * 1000), Math.round(this.viewX * 1000)]) {
      h ^= n & 0xffff; h = Math.imul(h, 16777619);
    }
    this.hash = h >>> 0;

    if (this.step >= RUN_STEPS) this.end();
  }

  /** Move across the ground: walls push the body out, anything a step high is walked onto, the shore stops it. */
  private moveFlat(): void {
    let nx = this.x + this.vx * DT;
    let nz = this.z + this.vz * DT;
    for (let pass = 0; pass < 2; pass++) {
      for (const s of SOLIDS) {
        const bx = nx - s.cx, bz = nz - s.cz, reach = s.br + RADIUS + 0.1;
        if (bx * bx + bz * bz > reach * reach) continue;
        if (s.y0 >= this.y + BODY_H - 0.05) continue;     // it floats over the head
        let px: number, pz: number;
        if (s.shape === 2) {
          const d = Math.sqrt(bx * bx + bz * bz);
          const k = d > s.r ? s.r / d : 1;
          px = s.cx + bx * k; pz = s.cz + bz * k;
          if (d <= s.r) {
            // Inside the disc: out along the radius.
            if (topAt(s, nx, nz) <= this.y + STEP) continue;
            const ux = d > 1e-6 ? bx / d : 0, uz = d > 1e-6 ? bz / d : 1;
            nx = s.cx + ux * (s.r + RADIUS); nz = s.cz + uz * (s.r + RADIUS);
            this.slide(ux, uz);
            continue;
          }
        } else {
          px = clamp(nx, s.minX, s.maxX); pz = clamp(nz, s.minZ, s.maxZ);
          if (px === nx && pz === nz) {
            // Inside the footprint: out across the nearest edge.
            if (topAt(s, nx, nz) <= this.y + STEP) continue;
            const dl = nx - s.minX, dr = s.maxX - nx, db = nz - s.minZ, df = s.maxZ - nz;
            const m = Math.min(dl, dr, db, df);
            if (m === dl) { nx = s.minX - RADIUS; this.slide(-1, 0); }
            else if (m === dr) { nx = s.maxX + RADIUS; this.slide(1, 0); }
            else if (m === db) { nz = s.minZ - RADIUS; this.slide(0, -1); }
            else { nz = s.maxZ + RADIUS; this.slide(0, 1); }
            continue;
          }
        }
        if (topAt(s, px, pz) <= this.y + STEP) continue;  // low enough to walk onto
        const dx = nx - px, dz = nz - pz, d2 = dx * dx + dz * dz;
        if (d2 >= RADIUS * RADIUS) continue;
        const d = Math.sqrt(d2);
        nx = px + (dx / d) * RADIUS; nz = pz + (dz / d) * RADIUS;
        this.slide(dx / d, dz / d);
      }
    }
    // The shore.
    const r2 = nx * nx + nz * nz;
    if (r2 > PARK.radius * PARK.radius) {
      const r = Math.sqrt(r2);
      nx *= PARK.radius / r; nz *= PARK.radius / r;
      this.slide(-nx / PARK.radius, -nz / PARK.radius);
    }
    this.x = nx; this.z = nz;
  }

  /** Take away the part of the velocity that runs into a surface whose outward normal is (ux, uz). */
  private slide(ux: number, uz: number): void {
    const vn = this.vx * ux + this.vz * uz;
    if (vn < 0) { this.vx -= ux * vn; this.vz -= uz * vn; }
  }

  /** Jump, fall, land, and keep to the ground on the way down a ramp. */
  private moveUp(): void {
    if (this.buffer > 0) this.buffer -= 1;
    if (this.buffer > 0 && (this.grounded || this.coyote > 0)) {
      this.buffer = 0; this.coyote = 0;
      this.grounded = false;
      this.vy = tune.jump; // 8.6 as shipped: 1.54 m at the top, 0.67 s in the air on flat ground
      this.ev.onJump?.();
    }
    const floor = floorAt(this.x, this.z, this.y);
    this.floor = floor;
    if (this.grounded) {
      if (this.y - floor > SNAP) { this.grounded = false; this.coyote = COYOTE; }
      else { this.y = floor; this.vy = 0; return; }
    }
    if (this.coyote > 0) this.coyote -= 1;
    this.vy -= GRAVITY * (this.vy < 0 ? FALL_GRAVITY : 1) * DT;
    if (this.vy < -30) this.vy = -30;
    let ny = this.y + this.vy * DT;
    // A head under a floating pad stops rising.
    if (this.vy > 0) {
      for (const s of SOLIDS) {
        if (s.y0 <= 0 || !onFoot(s, this.x, this.z, -RADIUS * 0.3)) continue;
        if (this.y + BODY_H <= s.y0 + 0.01 && ny + BODY_H > s.y0) { ny = s.y0 - BODY_H; this.vy = 0; }
      }
    }
    if (ny <= floor) {
      const speed = -this.vy;
      this.y = floor; this.vy = 0; this.grounded = true; this.coyote = 0;
      this.ev.onLand?.(speed);
    } else this.y = ny;
  }

  private collect(): void {
    const bodyLow = this.y - 0.4, bodyHigh = this.y + BODY_H + 0.3;
    for (const p of this.pickups) {
      if (p.taken || p.y < bodyLow || p.y > bodyHigh) continue;
      const dx = p.x - this.x, dz = p.z - this.z, reach = p.kind === STAR ? 1.05 : 0.95;
      if (dx * dx + dz * dz > reach * reach) continue;
      p.taken = this.step;
      if (p.kind === STAR) { this.stars += 1; this.ev.onPickup?.('star', p.x, p.y, p.z, 0); }
      else {
        this.streak = this.step - this.lastCoin < Math.round(0.7 / DT) ? this.streak + 1 : 0;
        this.lastCoin = this.step;
        this.coins += 1;
        this.ev.onPickup?.('coin', p.x, p.y, p.z, this.streak);
      }
    }
    if (this.bonus >= 0) {
      const b = this.bonusSpots[this.bonus];
      const dx = b.x - this.x, dz = b.z - this.z;
      if (!b.taken && b.y >= bodyLow - 0.3 && b.y <= bodyHigh + 0.3 && dx * dx + dz * dz <= 1.4 * 1.4) {
        b.taken = this.step;
        this.bonuses += 1;
        this.bonus = -1;
        this.ev.onPickup?.('bonus', b.x, b.y, b.z, 0);
      }
    }
  }
}

const TURN_COS = dcos(TURN * DT);
const TURN_SIN = dsin(TURN * DT);

/** Turn the unit vector (ax, az) toward the unit (tx, tz) by the angle whose cosine and sine are given, or onto it. */
function rotateToward(ax: number, az: number, tx: number, tz: number, cos: number, sin: number): [number, number] {
  if (ax * tx + az * tz >= cos) return [tx, tz];
  // About y by b: x' = x cos b + z sin b, z' = z cos b - x sin b; b > 0 carries +z toward +x.
  const b = ax * tz - az * tx >= 0 ? -sin : sin;
  const rx = ax * cos + az * b, rz = az * cos - ax * b;
  const n = Math.sqrt(rx * rx + rz * rz);
  return [rx / n, rz / n];
}
