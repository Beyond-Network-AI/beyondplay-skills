// Arena starter engine: a round neon arena, ninety seconds, three hearts. Move,
// dash, collect gems; dodge sweeping lasers, floor tiles that glow then drop,
// and drones that chase. Make it your own game: change the hazards, the waves,
// the scoring. Keep its shape: it is the deterministic core the platform's
// checks rely on.
//
// Determinism contract (duel fairness):
//   - The whole run plan (which hazard comes when, its angle, its speed, the
//     gem schedule) is drawn up front from the match seed. Never Math.random
//     after start, never the wall clock.
//   - Time is a step counter at a fixed 1/120 s. The shell converts real time
//     into whole steps; the engine never reads a clock.
//   - Inputs are applied at exact steps (moveAtStep, dashAtStep), so the same
//     seed and the same inputs give the same run, hash and score anywhere.
//     The stick is kept in whole hundredths, so a replayed input is exact.
//   - Angles go through dsin, dcos and datan2 below, made of + - * / only:
//     Math.sin and its kin may differ in the last bit between browsers, and a
//     duel must play the same on both phones.
//   - The engine knows nothing about meshes, clips or sound: the shell listens
//     to its events and shows them.
//
// A run must end, and no score is free:
//   - It ends by the clock (RUN_STEPS) or the third hit. The plan covers the
//     whole clock, and the waves get harder to the end; if you make it endless,
//     keep planning waves ahead of the clock and keep them rising.
//   - Gems come on a fixed schedule (GEM_EVERY, at most GEM_MAX at once), so
//     the best possible score is known: (GEM_START + gems spawned) * GEM_POINTS
//     + the survival bonus. Set maxValue in src/beyondplay.config.ts from it.

import { tune } from './beyondplay.config';

export const DT = 1 / 120;
export const RUN_SECONDS = 90;
export const RUN_STEPS = Math.round(RUN_SECONDS / DT);
export const WAVE_STEPS = Math.round(15 / DT);   // a new wave every fifteen seconds
export const WAVES = 6;

// ── The arena ────────────────────────────────────────────────────────────────
// A disc of tiles in rings: a centre disc that never drops, then rings of
// 6, 12, 18 and 24 tiles, each 1.8 m deep. Odd rings are turned half a tile.
export const RING_EDGES = [0, 1.8, 3.6, 5.4, 7.2, 9] as const;
export const RING_TILES = [1, 6, 12, 18, 24] as const;
export const ARENA_R = RING_EDGES[RING_EDGES.length - 1];
export const PLAYER_R = 0.32;   // the player's body, for every hit test (the same for every avatar)
const RIM = ARENA_R - 0.4;      // the player's centre stays inside this

// ── Movement ─────────────────────────────────────────────────────────────────
// The speed at full stick, the dash cooldown (from the start of one dash to the next) and the lives are tunables
// (src/beyondplay.config.ts): read where they are used, so the preview's sliders apply at once.
const moveSpeed = () => tune.speed;                                  // metres a second at full stick
const dashCooldown = () => Math.round(tune.dashCooldown / DT);       // steps
const ACCEL = 16;                         // how fast the velocity follows the stick (1/s)
export const DASH_SPEED = 12.5;
export const DASH_STEPS = Math.round(0.36 / DT);   // the hop: 4.5 m, clear of every hazard while it lasts
export const HOP_HEIGHT = 0.55;           // metres at the top of the hop (look and hit test agree)
const SAFE_STEPS = Math.round(1.6 / DT);  // no second hit this soon after one
const STUN_STEPS = Math.round(0.42 / DT); // knocked: no control for a moment
const KNOCK = 6.5;                        // knockback speed, metres a second

// ── Hazards ──────────────────────────────────────────────────────────────────
export const BEAM_HALF = 0.16;            // a laser's half width
const TILE_HOLE = Math.round(3 / DT);     // a dropped tile stays down this long
export const TILE_RISE = Math.round(0.5 / DT);
const DRONE_WARN = Math.round(1 / DT);
const DRONE_R = 0.45;
const DRONE_STEER = 2.2;                  // how fast a drone turns toward the player (1/s): it overshoots a dodge
const DRONES_MAX = 6;
const DRONE_GAP = 1.3;                     // drones keep this far apart

// ── Gems and score ───────────────────────────────────────────────────────────
export const GEM_POINTS = 10;
export const SECOND_POINTS = 2;           // survival bonus for every whole second
export const GEM_START = 3;               // on the floor at the start
export const GEM_EVERY = Math.round(1.5 / DT);
export const GEM_MAX = 4;                 // at most this many at once; a spawn is skipped when full
const GEM_REACH = 0.9;

/** The difficulty of each wave: gaps between hazards, warning times and speeds. */
const WAVE = [
  //  gap s  laser warn s  spin rad/s  slide m/s  tile warn s  drones  drone m/s  drone life s
  { gap: 3.6, warn: 1.4, spin: 0.75, slide: 2.8, tileWarn: 1.6, drones: 1, droneSpeed: 2.3, droneLife: 6.5 },
  { gap: 2.8, warn: 1.15, spin: 0.85, slide: 3.4, tileWarn: 1.4, drones: 1, droneSpeed: 2.6, droneLife: 7.5 },
  { gap: 2.5, warn: 1.05, spin: 0.95, slide: 3.8, tileWarn: 1.3, drones: 2, droneSpeed: 2.8, droneLife: 8 },
  { gap: 2.2, warn: 1.0, spin: 1.05, slide: 4.2, tileWarn: 1.2, drones: 2, droneSpeed: 3.0, droneLife: 8.5 },
  { gap: 1.9, warn: 0.95, spin: 1.15, slide: 4.6, tileWarn: 1.15, drones: 3, droneSpeed: 3.2, droneLife: 9 },
  { gap: 1.6, warn: 0.9, spin: 1.25, slide: 5.0, tileWarn: 1.1, drones: 3, droneSpeed: 3.4, droneLife: 9 },
] as const;

/** sweep: a beam across the arena turning about the centre; cross: two at right angles; slide: a beam moving
 *  across; double: two parallel beams 2.6 m apart; tiles: a pattern glows, then drops; drones: they chase. */
export type HazardKind = 'sweep' | 'cross' | 'slide' | 'double' | 'tiles' | 'drones';
export const HAZARD_KINDS: readonly HazardKind[] = ['sweep', 'cross', 'slide', 'double', 'tiles', 'drones'];
/** Tile patterns: an outer ring, scattered tiles, the tiles around the player, a wedge, alternate wedges. */
export type TilePattern = 'ring' | 'scatter' | 'chase' | 'wedge' | 'spokes';
const PATTERNS: readonly TilePattern[] = ['ring', 'scatter', 'chase', 'wedge', 'spokes'];

/** One planned hazard. `at` is the step its warning starts. */
export interface Hazard { at: number; kind: HazardKind; wave: number; a: number; dir: 1 | -1; pattern: TilePattern; count: number }

export interface Laser {
  kind: 'sweep' | 'slide';
  warnAt: number; liveAt: number; endAt: number;
  a: number; spin: number; d0: number; speed: number;
  /** The beam now: the line { p : p.n = d }, n = (nx, nz). */
  nx: number; nz: number; d: number;
  live: boolean;
}
export interface Drone { x: number; z: number; vx: number; vz: number; liveAt: number; endAt: number; speed: number; live: boolean }
export interface Gem { x: number; z: number; tile: number; id: number }
/** A tile: 0 solid, 1 armed (glowing, about to drop), 2 down, 3 rising. `t` is the steps left in that state, `of` its length. */
export interface Tile { state: 0 | 1 | 2 | 3; t: number; of: number }
export type HitCause = 'laser' | 'drone' | 'floor';

export interface GameEvents {
  onScoreChange?: (score: number) => void;
  onGem?: (gems: number, x: number, z: number) => void;
  onGemLost?: (x: number, z: number) => void;
  onDash?: () => void;
  onLand?: () => void;
  onHit?: (lives: number, cause: HitCause, x: number, z: number) => void;
  /** A hazard's warning starts (the laser charges, the tiles glow, a drone's gate opens). */
  onWarn?: (kind: 'laser' | 'tiles' | 'drones') => void;
  /** It goes live (the laser fires, the tiles drop, the drones arrive). */
  onLive?: (kind: 'laser' | 'tiles' | 'drones') => void;
  onDronePop?: (x: number, z: number) => void;
  onWave?: (wave: number) => void;
  onGameOver?: (score: number, finished: boolean) => void;
}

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

// ── Angles that play the same in every browser (+ - * / and sqrt only) ──────
const PI = 3.141592653589793;
const TAU = 2 * PI;
/** sin(x), within 1e-7. */
export function dsin(x: number): number {
  x -= TAU * Math.round(x / TAU);           // [-pi, pi]
  if (x > PI / 2) x = PI - x; else if (x < -PI / 2) x = -PI - x;
  const x2 = x * x;
  return x * (1 - x2 / 6 * (1 - x2 / 20 * (1 - x2 / 42 * (1 - x2 / 72 * (1 - x2 / 110 * (1 - x2 / 156))))));
}
export function dcos(x: number): number { return dsin(x + PI / 2); }
/** atan(t) for |t| <= 1, within 1e-7. */
function datan1(t: number): number {
  const neg = t < 0; if (neg) t = -t;
  let base = 0;
  if (t > 0.2679491924311227) { base = PI / 6; t = (t * 1.7320508075688772 - 1) / (t + 1.7320508075688772); }
  const t2 = t * t;
  const r = base + t * (1 - t2 * (1 / 3 - t2 * (1 / 5 - t2 * (1 / 7 - t2 * (1 / 9 - t2 / 11)))));
  return neg ? -r : r;
}
/** atan2(y, x) in [-pi, pi]. */
export function datan2(y: number, x: number): number {
  if (x === 0 && y === 0) return 0;
  const ax = Math.abs(x), ay = Math.abs(y);
  let a = ay <= ax ? datan1(ay / ax) : PI / 2 - datan1(ax / ay);
  if (x < 0) a = PI - a;
  return y < 0 ? -a : a;
}

// ── The tiles, laid out once ─────────────────────────────────────────────────
export interface TileShape { ring: number; a0: number; a1: number; r0: number; r1: number; cx: number; cz: number }
const RING_BASE: number[] = [];
const RING_OFFSET: number[] = [];
export const TILES: TileShape[] = [];
for (let r = 0; r < RING_TILES.length; r++) {
  RING_BASE.push(TILES.length);
  const n = RING_TILES[r];
  const off = r % 2 === 1 ? PI / n : 0;
  RING_OFFSET.push(off);
  for (let s = 0; s < n; s++) {
    const a0 = off + (s * TAU) / n, a1 = off + ((s + 1) * TAU) / n;
    const mid = (RING_EDGES[r] + RING_EDGES[r + 1]) / 2;
    const am = (a0 + a1) / 2;
    TILES.push({ ring: r, a0, a1, r0: RING_EDGES[r], r1: RING_EDGES[r + 1], cx: r === 0 ? 0 : mid * dcos(am), cz: r === 0 ? 0 : mid * dsin(am) });
  }
}

/** The tile under a point, or -1 off the arena. */
export function tileAt(x: number, z: number): number {
  const rr = Math.sqrt(x * x + z * z);
  if (rr >= ARENA_R) return -1;
  if (rr < RING_EDGES[1]) return 0;
  let ring = 1;
  while (ring < RING_TILES.length - 1 && rr >= RING_EDGES[ring + 1]) ring++;
  const n = RING_TILES[ring];
  let a = datan2(z, x) - RING_OFFSET[ring];
  a -= TAU * Math.floor(a / TAU);
  return RING_BASE[ring] + Math.min(n - 1, Math.floor((a * n) / TAU));
}

export class ArenaGame {
  phase: 'playing' | 'gameover' = 'playing';
  finished = false;   // true when the run reached the full ninety seconds
  score = 0;
  step = 0;
  hash = 2166136261;  // FNV-1a fold of the visible state, per step
  wave = 0;
  lives = tune.lives;
  gems = 0;
  // The player: position, velocity, the way they face (a unit vector).
  x = 0; z = 0; vx = 0; vz = 0; fx = 0; fz = 1;
  dashT = 0;          // steps of the hop left
  dashCd = 0;         // steps until the next dash
  safe = 0;           // steps of protection left after a hit
  stun = 0;           // steps without control left after a hit
  lastHit: HitCause | null = null;
  plan: Hazard[] = [];
  lasers: Laser[] = [];
  drones: Drone[] = [];
  gemList: Gem[] = [];
  tiles: Tile[] = TILES.map(() => ({ state: 0, t: 0, of: 0 }));
  private mx = 0;     // the stick, whole hundredths, -100..100
  private mz = 0;
  private dx = 0;     // the hop's direction
  private dz = 0;
  private nextHazard = 0;
  private gemRng = mulberry32(0);   // where each gem lands: its own stream of the seed (reset() draws it)
  private tileRng = mulberry32(0);  // which tiles a pattern picks
  private gemId = 0;
  private queue = new Map<number, Array<['move', number, number] | ['dash']>>();
  private readonly cosmetic = mulberry32(0x9e3779b9); // never touches gameplay

  constructor(private readonly seed: string | null, private readonly ev: GameEvents = {}) {
    this.reset();
  }

  /** The whole run, drawn up front from the seed: six waves, each harder than the last. */
  private planRun(): Hazard[] {
    const rng = mulberry32(xmur3(`${this.seed ?? 'solo-fallback-seed'}:plan`)());
    const out: Hazard[] = [];
    let sweepBusy = 0; // a second sweep never overlaps one still turning: the dash could not answer both
    for (let w = 0; w < WAVES; w++) {
      const P = WAVE[w];
      let t = w === 0 ? 2 : w * 15 + 0.6;
      // The first wave shows each hazard once, gently; later waves draw from a growing mix.
      const intro: HazardKind[] = ['tiles', 'slide', 'tiles', 'drones'];
      let i = 0;
      while (t < (w + 1) * 15 - 0.8) {
        let kind: HazardKind;
        if (w === 0) kind = intro[i % intro.length];
        else {
          // How likely each kind is this wave: crossed sweeps from wave 5, double slides from wave 4.
          const weights: Record<HazardKind, number> = { sweep: 3, cross: w >= 4 ? 2 : 0, slide: 2, double: w >= 3 ? 2 : 0, tiles: 3, drones: 2 };
          let total = 0;
          for (const k of HAZARD_KINDS) total += weights[k];
          let p = rng() * total;
          kind = 'tiles';
          for (const k of HAZARD_KINDS) { p -= weights[k]; if (p < 0) { kind = k; break; } }
        }
        const at = Math.round(t / DT);
        if ((kind === 'sweep' || kind === 'cross') && at < sweepBusy) kind = 'slide';
        const a = rng() * TAU;
        const dir: 1 | -1 = rng() < 0.5 ? 1 : -1;
        const pattern = w === 0 ? (i === 0 ? 'ring' : 'chase') : PATTERNS[Math.floor(rng() * (w >= 2 ? 5 : 3))];
        const count = kind === 'drones' ? Math.max(1, P.drones - (rng() < 0.4 ? 1 : 0)) : kind === 'tiles' ? 5 + 2 * w : 1;
        out.push({ at, kind, wave: w, a, dir, pattern, count });
        if (kind === 'sweep' || kind === 'cross') {
          const turn = kind === 'cross' ? PI / 2 : w >= 3 ? 1.5 * PI : PI;
          sweepBusy = at + Math.round((P.warn + turn / P.spin) / DT) + 30;
        }
        t += P.gap * (0.85 + 0.3 * rng());
        i++;
      }
    }
    return out;
  }

  reset(): void {
    this.plan = this.planRun();
    this.gemRng = mulberry32(xmur3(`${this.seed ?? 'solo-fallback-seed'}:gems`)());
    this.tileRng = mulberry32(xmur3(`${this.seed ?? 'solo-fallback-seed'}:tiles`)());
    this.phase = 'playing';
    this.finished = false;
    this.score = 0; this.step = 0; this.hash = 2166136261; this.wave = 0;
    this.lives = tune.lives; this.gems = 0;
    this.x = 0; this.z = 0; this.vx = 0; this.vz = 0; this.fx = 0; this.fz = 1;
    this.dashT = 0; this.dashCd = 0; this.safe = 0; this.stun = 0; this.lastHit = null;
    this.mx = 0; this.mz = 0; this.dx = 0; this.dz = 0;
    this.lasers = []; this.drones = []; this.gemList = []; this.gemId = 0;
    for (const t of this.tiles) { t.state = 0; t.t = 0; t.of = 0; }
    this.nextHazard = 0;
    this.queue.clear();
    for (let i = 0; i < GEM_START; i++) this.spawnGem();
    this.ev.onScoreChange?.(0);
  }

  /** Cosmetic randomness for particles and shake; never feeds the simulation. */
  cosmeticRng(): number { return this.cosmetic(); }

  // Live input: applied on the next step.
  /** The stick: x to the right, z toward the camera, each -1..1. */
  move(x: number, z: number): void { this.moveAtStep(this.step + 1, x, z); }
  dash(): void { this.dashAtStep(this.step + 1); }

  /** Schedule an input at an exact step (the checks use these). */
  moveAtStep(step: number, x: number, z: number): void { this.inputAt(step, ['move', Math.round(clamp(x, -1, 1) * 100), Math.round(clamp(z, -1, 1) * 100)]); }
  dashAtStep(step: number): void { this.inputAt(step, ['dash']); }
  private inputAt(step: number, input: ['move', number, number] | ['dash']): void {
    const at = Math.max(step, this.step + 1);
    const list = this.queue.get(at);
    if (list) list.push(input); else this.queue.set(at, [input]);
  }

  /** The dash cooldown as the HUD shows it: 1 just used, 0 ready. */
  get dashCharge(): number { return Math.min(1, this.dashCd / dashCooldown()); }
  /** Height of the hop, metres (0 on the ground). */
  get hop(): number { const u = 1 - this.dashT / DASH_STEPS; return this.dashT > 0 ? 4 * HOP_HEIGHT * u * (1 - u) : 0; }
  /** Seconds left on the clock. */
  get timeLeft(): number { return (RUN_STEPS - this.step) * DT; }

  private apply(input: ['move', number, number] | ['dash']): void {
    if (input[0] === 'move') {
      let mx = input[1], mz = input[2];
      const m = mx * mx + mz * mz;
      if (m > 10000) { const k = 100 / Math.sqrt(m); mx = Math.round(mx * k); mz = Math.round(mz * k); }
      this.mx = mx; this.mz = mz;
      return;
    }
    if (this.dashCd > 0 || this.stun > 0) return;
    const m = Math.sqrt(this.mx * this.mx + this.mz * this.mz);
    if (m > 25) { this.dx = this.mx / m; this.dz = this.mz / m; } else { this.dx = this.fx; this.dz = this.fz; }
    this.dashT = DASH_STEPS;
    this.dashCd = dashCooldown();
    this.ev.onDash?.();
  }

  private hit(cause: HitCause, awayX: number, awayZ: number): void {
    this.lives -= 1;
    this.safe = SAFE_STEPS;
    this.stun = STUN_STEPS;
    this.lastHit = cause;
    const m = Math.sqrt(awayX * awayX + awayZ * awayZ);
    if (m > 1e-6) { this.vx = (awayX / m) * KNOCK; this.vz = (awayZ / m) * KNOCK; }
    this.ev.onHit?.(this.lives, cause, this.x, this.z);
    if (this.lives <= 0) this.end(false);
  }

  private end(finished: boolean): void {
    this.phase = 'gameover';
    this.finished = finished;
    this.ev.onGameOver?.(this.score, finished);
  }

  // ── Hazards ────────────────────────────────────────────────────────────────
  private start(h: Hazard): void {
    const P = WAVE[h.wave];
    const warn = Math.round(P.warn / DT);
    if (h.kind === 'sweep' || h.kind === 'cross') {
      const turn = h.kind === 'cross' ? PI / 2 : h.wave >= 3 ? 1.5 * PI : PI;
      const spin = P.spin * h.dir;
      const live = Math.round((turn / P.spin) / DT);
      for (let k = 0; k < (h.kind === 'cross' ? 2 : 1); k++) {
        this.lasers.push({ kind: 'sweep', warnAt: h.at, liveAt: h.at + warn, endAt: h.at + warn + live, a: h.a + (k * PI) / 2, spin, d0: 0, speed: 0, nx: 0, nz: 0, d: 0, live: false });
      }
      this.ev.onWarn?.('laser');
    } else if (h.kind === 'slide' || h.kind === 'double') {
      const d0 = -0.85 * ARENA_R;
      const live = Math.round(((ARENA_R + 0.6 - d0) / P.slide) / DT);
      for (let k = 0; k < (h.kind === 'double' ? 2 : 1); k++) {
        const back = k * 2.6; // the second beam follows 2.6 m behind: one long dash clears both
        this.lasers.push({ kind: 'slide', warnAt: h.at, liveAt: h.at + warn, endAt: h.at + warn + live + Math.round(back / P.slide / DT), a: h.a, spin: 0, d0: d0 - back, speed: P.slide, nx: 0, nz: 0, d: 0, live: false });
      }
      this.ev.onWarn?.('laser');
    } else if (h.kind === 'tiles') {
      const armed = this.pickTiles(h);
      const steps = Math.round(P.tileWarn / DT);
      for (const i of armed) { const t = this.tiles[i]; t.state = 1; t.t = steps; t.of = steps; }
      if (armed.length) this.ev.onWarn?.('tiles');
    } else {
      let made = 0;
      for (let k = 0; k < h.count && this.drones.length < DRONES_MAX; k++) {
        const a = h.a + (k * TAU) / h.count;
        const r = ARENA_R - 0.9;
        this.drones.push({ x: r * dcos(a), z: r * dsin(a), vx: 0, vz: 0, liveAt: h.at + DRONE_WARN, endAt: h.at + DRONE_WARN + Math.round(P.droneLife / DT), speed: P.droneSpeed, live: false });
        made++;
      }
      if (made) this.ev.onWarn?.('drones');
    }
  }

  /** The tiles a pattern arms: never the centre, never a tile that is already moving. */
  private pickTiles(h: Hazard): number[] {
    const out: number[] = [];
    const free = (i: number) => i > 0 && this.tiles[i].state === 0;
    const angleIn = (i: number, from: number, width: number) => {
      const s = TILES[i];
      let a = (s.a0 + s.a1) / 2 - from;
      a -= TAU * Math.floor(a / TAU);
      return a < width;
    };
    if (h.pattern === 'ring') {
      const ring = RING_TILES.length - 1 - (h.wave >= 2 ? Math.floor(this.tileRng() * 2) : 0);
      for (let i = RING_BASE[ring]; i < RING_BASE[ring] + RING_TILES[ring]; i++) if (free(i)) out.push(i);
    } else if (h.pattern === 'scatter') {
      for (let n = 0; n < h.count * 3 && out.length < h.count; n++) {
        const i = 1 + Math.floor(this.tileRng() * (TILES.length - 1));
        if (free(i) && !out.includes(i)) out.push(i);
      }
    } else if (h.pattern === 'chase') {
      // The tiles around the player now: the only pattern that follows them.
      for (let i = 1; i < TILES.length; i++) {
        const dx = TILES[i].cx - this.x, dz = TILES[i].cz - this.z;
        if (dx * dx + dz * dz < 2.7 * 2.7 && free(i)) out.push(i);
      }
    } else if (h.pattern === 'wedge') {
      const width = (h.wave >= 3 ? 150 : 120) * (PI / 180);
      for (let i = RING_BASE[2]; i < TILES.length; i++) if (free(i) && angleIn(i, h.a, width)) out.push(i);
    } else {
      const spoke = PI / 4;
      for (let i = RING_BASE[1]; i < TILES.length; i++) {
        const s = TILES[i];
        let a = (s.a0 + s.a1) / 2 - h.a;
        a -= TAU * Math.floor(a / TAU);
        if (Math.floor(a / spoke) % 2 === 0 && free(i)) out.push(i);
      }
    }
    return out;
  }

  private spawnGem(): void {
    if (this.gemList.length >= GEM_MAX) return;
    for (let tries = 0; tries < 8; tries++) {
      const i = 1 + Math.floor(this.gemRng() * (TILES.length - 1));
      const a = this.gemRng() * TAU;
      const r = this.gemRng() * 0.45;
      const x = TILES[i].cx + r * dcos(a), z = TILES[i].cz + r * dsin(a);
      if (this.tiles[i].state !== 0) continue;
      if ((x - this.x) * (x - this.x) + (z - this.z) * (z - this.z) < 2.2 * 2.2) continue;
      if (this.gemList.some((g) => (g.x - x) * (g.x - x) + (g.z - z) * (g.z - z) < 2.5 * 2.5)) continue;
      this.gemList.push({ x, z, tile: i, id: this.gemId++ });
      return;
    }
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
    this.end(false);
  }

  stepOnce(): void {
    if (this.phase !== 'playing') return;
    this.step += 1;
    const inputs = this.queue.get(this.step);
    if (inputs) { this.queue.delete(this.step); for (const i of inputs) this.apply(i); }

    const w = Math.min(WAVES - 1, Math.floor(this.step / WAVE_STEPS));
    if (w !== this.wave) { this.wave = w; this.ev.onWave?.(w + 1); }
    while (this.nextHazard < this.plan.length && this.plan[this.nextHazard].at <= this.step) this.start(this.plan[this.nextHazard++]);
    if (this.step % GEM_EVERY === 0) this.spawnGem();

    // ── The player ──
    if (this.dashT > 0) {
      this.vx = this.dx * DASH_SPEED; this.vz = this.dz * DASH_SPEED;
      this.dashT -= 1;
      if (this.dashT === 0) {
        const s = Math.sqrt(this.vx * this.vx + this.vz * this.vz);
        const top = moveSpeed();
        if (s > top) { this.vx *= top / s; this.vz *= top / s; }
        this.ev.onLand?.();
      }
    } else {
      const k = Math.min(1, (this.stun > 0 ? 4 : ACCEL) * DT);
      const tx = this.stun > 0 ? 0 : (this.mx / 100) * moveSpeed();
      const tz = this.stun > 0 ? 0 : (this.mz / 100) * moveSpeed();
      this.vx += (tx - this.vx) * k; this.vz += (tz - this.vz) * k;
    }
    this.x += this.vx * DT; this.z += this.vz * DT;
    const r = Math.sqrt(this.x * this.x + this.z * this.z);
    if (r > RIM) {
      // The rim holds the player in: keep the sliding part of the velocity.
      const nx = this.x / r, nz = this.z / r;
      this.x = nx * RIM; this.z = nz * RIM;
      const out = this.vx * nx + this.vz * nz;
      if (out > 0) { this.vx -= out * nx; this.vz -= out * nz; }
    }
    const speed = Math.sqrt(this.vx * this.vx + this.vz * this.vz);
    if (speed > 0.6 && this.stun === 0) { this.fx = this.vx / speed; this.fz = this.vz / speed; }
    if (this.dashCd > 0) this.dashCd -= 1;
    if (this.safe > 0) this.safe -= 1;
    if (this.stun > 0) this.stun -= 1;
    const airborne = this.dashT > 0;

    // ── Tiles ──
    let dropped = false;
    for (const t of this.tiles) {
      if (t.state === 0 || --t.t > 0) continue;
      if (t.state === 1) { t.state = 2; t.t = TILE_HOLE; t.of = TILE_HOLE; dropped = true; }
      else if (t.state === 2) { t.state = 3; t.t = TILE_RISE; t.of = TILE_RISE; }
      else { t.state = 0; t.t = 0; t.of = 0; }
    }
    if (dropped) {
      this.ev.onLive?.('tiles');
      // A gem on a tile that drops falls with it.
      for (let i = this.gemList.length - 1; i >= 0; i--) {
        const g = this.gemList[i];
        if (this.tiles[g.tile].state >= 2) { this.gemList.splice(i, 1); this.ev.onGemLost?.(g.x, g.z); }
      }
    }
    const under = tileAt(this.x, this.z);
    if (!airborne && under >= 0 && this.tiles[under].state >= 2) {
      // Over a hole: back onto the nearest solid tile, a hit unless just hit.
      const back = this.nearestSolid();
      const awayX = TILES[back].cx - this.x, awayZ = TILES[back].cz - this.z;
      this.x = TILES[back].cx; this.z = TILES[back].cz;
      if (this.safe === 0) this.hit('floor', awayX, awayZ);
      else { this.vx = 0; this.vz = 0; }
      if (this.phase !== 'playing') return;
    }

    // ── Lasers ──
    let fired = false;
    for (let i = this.lasers.length - 1; i >= 0; i--) {
      const L = this.lasers[i];
      if (this.step >= L.endAt) { this.lasers.splice(i, 1); continue; }
      const wasLive = L.live;
      L.live = this.step >= L.liveAt;
      const s = L.live ? (this.step - L.liveAt) * DT : 0;
      const a = L.kind === 'sweep' ? L.a + L.spin * s : L.a;
      L.nx = dcos(a); L.nz = dsin(a);
      L.d = L.kind === 'sweep' ? 0 : L.d0 + L.speed * s;
      if (L.live && !wasLive && !fired) { fired = true; this.ev.onLive?.('laser'); }
      if (!L.live || !this.open()) continue;
      const side = this.x * L.nx + this.z * L.nz - L.d;
      if (Math.abs(side) < BEAM_HALF + PLAYER_R && Math.abs(L.d) < ARENA_R) {
        const away = side >= 0 ? 1 : -1;
        this.hit('laser', L.nx * away, L.nz * away);
        if (this.phase !== 'playing') return;
        break;
      }
    }

    // ── Drones ──
    let arrived = false;
    for (let i = this.drones.length - 1; i >= 0; i--) {
      const d = this.drones[i];
      if (this.step >= d.endAt) { this.drones.splice(i, 1); this.ev.onDronePop?.(d.x, d.z); continue; }
      if (this.step < d.liveAt) continue;
      if (!d.live) { d.live = true; if (!arrived) { arrived = true; this.ev.onLive?.('drones'); } }
      const tx = this.x - d.x, tz = this.z - d.z;
      const m = Math.sqrt(tx * tx + tz * tz);
      const wx = m > 1e-6 ? (tx / m) * d.speed : 0, wz = m > 1e-6 ? (tz / m) * d.speed : 0;
      const k = Math.min(1, DRONE_STEER * DT);
      d.vx += (wx - d.vx) * k; d.vz += (wz - d.vz) * k;
      // Drones keep apart, so two never stack into one.
      for (const o of this.drones) {
        if (o === d || !o.live) continue;
        const ox = d.x - o.x, oz = d.z - o.z;
        const om = ox * ox + oz * oz;
        if (om < DRONE_GAP * DRONE_GAP && om > 1e-6) { const om1 = Math.sqrt(om); const p = ((DRONE_GAP - om1) / om1) * 8 * DT; d.vx += ox * p; d.vz += oz * p; }
      }
      d.x += d.vx * DT; d.z += d.vz * DT;
      if (m < DRONE_R + PLAYER_R && this.open()) {
        this.drones.splice(i, 1);
        this.ev.onDronePop?.(d.x, d.z);
        this.hit('drone', -tx, -tz);
        if (this.phase !== 'playing') return;
      }
    }

    // ── Gems ──
    for (let i = this.gemList.length - 1; i >= 0; i--) {
      const g = this.gemList[i];
      const gx = g.x - this.x, gz = g.z - this.z;
      if (gx * gx + gz * gz < GEM_REACH * GEM_REACH) {
        this.gemList.splice(i, 1);
        this.gems += 1;
        this.ev.onGem?.(this.gems, g.x, g.z);
      }
    }

    const score = this.gems * GEM_POINTS + Math.floor(this.step / Math.round(1 / DT)) * SECOND_POINTS;
    if (score !== this.score) { this.score = score; this.ev.onScoreChange?.(score); }

    // Fold the visible state into the trajectory hash.
    let h = this.hash;
    const fold = (n: number) => { h ^= n & 0xffff; h = Math.imul(h, 16777619); };
    fold(Math.round(this.x * 100)); fold(Math.round(this.z * 100)); fold(this.score); fold(this.lives); fold(this.dashT); fold(this.gemList.length);
    for (const d of this.drones) { fold(Math.round(d.x * 100)); fold(Math.round(d.z * 100)); }
    this.hash = h >>> 0;

    if (this.step >= RUN_STEPS) this.end(true);
  }

  /** Whether a hazard can hurt the player now: not in the hop, not just hit. */
  private open(): boolean { return this.safe === 0 && this.dashT === 0; }

  /** The nearest tile to stand on: solid and not about to drop (the centre always is). */
  private nearestSolid(): number {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < TILES.length; i++) {
      if (this.tiles[i].state !== 0) continue;
      const dx = TILES[i].cx - this.x, dz = TILES[i].cz - this.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }
}

function clamp(v: number, lo: number, hi: number): number { return v < lo ? lo : v > hi ? hi : v; }
