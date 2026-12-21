// Street Hoops starter engine: sixty seconds of jump shots at one hoop. Each make scores, a streak
// multiplies it, and every few makes the hoop moves to a new spot or starts sliding. Make it your
// own game: change the spots, the scoring, the clock. Keep its shape: it is the deterministic core
// the platform's checks rely on.
//
// Court space, in metres: the shooter stands at the origin facing +z, the hoop is ahead of them at
// (hx, RIM_Y, hz). x runs to the shooter's right, which is the right of the screen.
//
// Determinism contract (duel fairness):
//   - The hoop's spots are drawn from the match seed, a spot at a time, each its own stream of the
//     seed (planSpot). Never Math.random after start, never the wall clock.
//   - Time is a step counter at a fixed 1/120 s. The shell converts real time into whole steps; the
//     engine never reads a clock.
//   - Inputs are applied at exact steps (shootAtStep, aimAtStep, ...), so the same seed and the
//     same inputs give the same run, hash and score anywhere.
//   - The ball flies here, in fixed steps, and nowhere else: the scene draws where it is. The maths
//     is +, -, *, / and sqrt only (no sin or cos, which may round differently between browsers).
//   - The engine knows nothing about meshes, clips or sound: the shell listens to its events and
//     shows them.
//
// A shot: the player sets an aim (sideways, metres per metre of depth) and a power (0 to 1, how
// deep the ball lands), by a swipe or by keys. The ball leaves the hands WINDUP steps later on an
// arc that tops out APEX metres over the rim and comes down at rim height at the aimed spot after
// FLIGHT_T seconds, whatever the distance. A shot close to the hoop is drawn in a little (assist),
// then the ball flies for real: the rim, the board and the floor bounce it, and it counts when its
// centre drops through the ring.
//
// A run must end, and no score is free: the clock ends it (RUN_STEPS; a ball already in the air at
// the buzzer still counts). Set maxValue in src/beyondplay.config.ts from these numbers: just above
// the best an honest run can reach.

import { tune } from './beyondplay.config';

export const DT = 1 / 120;
export const RUN_STEPS = Math.round(60 / DT); // a 60 second run

export const RIM_Y = 3.05;      // the rim's height
export const RIM_R = 0.26;      // the ring's radius, to the middle of its tube
export const TUBE_R = 0.02;     // the ring's tube
export const BALL_R = 0.12;
export const BOARD_GAP = 0.14;  // from the back of the ring to the board's face
export const BOARD_W = 1.8;
export const BOARD_BOTTOM = 2.9;
export const BOARD_TOP = 3.95;
export const NET_DEPTH = 0.45;
/** Where the ball leaves the hands: over the shooter's head at the top of the jump. */
export const RELEASE = { x: 0, y: 2.45, z: 0.35 } as const;
const GRAVITY = 11;
const APEX = 1.35;              // every shot tops out this high over the rim
export const D_MIN = 3;         // power 0 lands the ball this deep, at rim height
export const D_MAX = 9;         // power 1 this deep
export const AIM_MAX = 0.55;    // the widest aim, metres sideways per metre of depth
// How close to the hoop sideways a shot is drawn in, and how many makes before the hoop moves, are tunables
// (src/beyondplay.config.ts: tune.aimHelp, 0.5 m, and tune.hoopMoves, 3, as shipped), read where they are used.
const ASSIST_DEPTH = 1;         // and this close in depth
export const WINDUP = 18;       // steps from the shot to the ball leaving the hands
const REARM = 36;               // steps from a shot's end (a make or a miss) to the next ball in hand
const CHARGE_STEPS = Math.round(1.5 / DT); // a held key charges from nothing to full in 1.5 s, then back down
const STEER = 0.45;             // aim per second while a steering key is held
const MOVE_STEPS = 66;          // the hoop's glide to its next spot
const LIVE_STEPS = Math.round(3.5 / DT); // a ball still in play after this is a miss
/** Steps a finished ball stays on court (it drops through the net or bounces away), then goes. */
export const DEAD_STEPS = Math.round(1.9 / DT);
const SPOTS_AHEAD = 3;          // spots planned past the current one

const VY0 = Math.sqrt(2 * GRAVITY * (RIM_Y + APEX - RELEASE.y));
/** Seconds from the release to the ball coming down through rim height, for every shot. */
export const FLIGHT_T = VY0 / GRAVITY + Math.sqrt((2 * APEX) / GRAVITY);
export const FLIGHT_STEPS = Math.round(FLIGHT_T / DT);

export type Shooter = 'ready' | 'windup' | 'flight' | 'rearm';
const SHOOTER_CODE: Record<Shooter, number> = { ready: 0, windup: 1, flight: 2, rearm: 3 };

export interface Ball {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** The shot in play: it can still score. */
  live: boolean;
  /** It went through the ring. */
  made: boolean;
  /** What it touched: 1 the rim, 2 the board. */
  touched: number;
  /** Steps since it left the hands. */
  age: number;
  /** Its age when it stopped counting (a make or a miss); -1 while it is in play. */
  done: number;
}

/** One spot of the hoop: its centre, and a slide across it (amp 0: it stands still). */
export interface Spot { x: number; z: number; amp: number; period: number }

export interface Make {
  points: number;
  swish: boolean;   // nothing but net
  bank: boolean;    // off the board
  streak: number;   // makes in a row, this one included
  mult: number;     // the streak's multiplier
  multUp: boolean;  // this make raised it
}

export type Input =
  | { kind: 'shoot'; aim: number; power: number }
  | { kind: 'aim'; aim: number; power: number }
  | { kind: 'cancel' }
  | { kind: 'steer'; dir: number }
  | { kind: 'charge' }
  | { kind: 'release' };

export interface GameEvents {
  onScoreChange?: (score: number) => void;
  onShoot?: () => void;                    // the jump starts
  onRelease?: () => void;                  // the ball leaves the hands
  onRim?: (speed: number) => void;
  onBoard?: (speed: number) => void;
  onBounce?: (speed: number) => void;      // a ball meets the floor
  onMake?: (make: Make) => void;
  onMiss?: (lostStreak: number) => void;
  onReady?: () => void;                    // the next ball is in hand
  onHoopMove?: (sliding: boolean) => void;
  onSecond?: (left: number) => void;       // whole seconds left on the clock
  onGameOver?: (score: number) => void;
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

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const cm = (v: number) => Math.round(v * 100) / 100;
/** A smooth back-and-forth with no trigonometry: 0 at 0, 1 at 0.25, 0 at 0.5, -1 at 0.75. */
function swing(u: number): number {
  const w = u < 0.25 ? 4 * u : u < 0.75 ? 2 - 4 * u : 4 * u - 4;
  return (w * (3 - w * w)) / 2;
}
/** Pull an offset toward zero when it is inside `reach`: the closer, the stronger. */
function assist(o: number, reach: number): number {
  const a = Math.abs(o);
  return a < reach ? (o * a) / reach : o;
}

/** How deep a power lands the ball (metres from the shooter, at rim height). */
export function depthOf(power: number): number { return D_MIN + clamp(power, 0, 1) * (D_MAX - D_MIN); }

/**
 * Where a shot with this aim and power is `t` seconds after the release, before anything touches
 * it (no assist): the trajectory hint the scene draws. Pure, so the hint is the engine's own arc.
 */
export function arcPoint(aim: number, power: number, t: number, out: { x: number; y: number; z: number }): void {
  const d = depthOf(power);
  out.x = RELEASE.x + ((clamp(aim, -AIM_MAX, AIM_MAX) * d - RELEASE.x) / FLIGHT_T) * t;
  out.z = RELEASE.z + ((d - RELEASE.z) / FLIGHT_T) * t;
  out.y = RELEASE.y + VY0 * t - 0.5 * GRAVITY * t * t;
}

export class HoopsGame {
  phase: 'playing' | 'gameover' = 'playing';
  score = 0;
  step = 0;
  hash = 2166136261;       // FNV-1a fold of the visible state, per step
  shooter: Shooter = 'ready';
  shooterT = 0;            // steps left in windup or rearm
  aim = 0;                 // the current aim (what the hint shows)
  power = 0.4;
  aiming = false;          // a swipe or a charge is under way
  charging = false;
  hx = 0;                  // the hoop's centre now
  hz = 5;
  spot = 0;                // the current spot
  spots: Spot[] = [];
  balls: Ball[] = [];      // the shot in play and the finished ones still rolling
  shots = 0;
  makes = 0;
  swishes = 0;
  streak = 0;
  bestStreak = 0;
  mult = 1;
  private makesHere = 0;
  private moveDue = false;
  private spotStart = 0;   // the step the current spot's slide starts
  private moveStart = 0;
  private fromX = 0;
  private fromZ = 5;
  private steerDir = 0;
  private chargeT = 0;
  private shotAim = 0;
  private shotPower = 0;
  private buffered: { aim: number; power: number } | null = null;
  private second = 0;
  private queue = new Map<number, Input[]>();
  private readonly at = { x: 0, z: 0 }; // scratch for hoopAt
  private readonly cosmetic = mulberry32(0x9e3779b9); // never touches gameplay

  constructor(private readonly seed: string | null, private readonly ev: GameEvents = {}) {
    this.reset();
  }

  /**
   * Plan one spot of the hoop. Each spot is its own stream of the seed, so the hoop goes to the same
   * places for both players however many shots they take. The first spot stands still near the
   * middle; later spots spread out, and more and more of them slide, wider and faster.
   */
  private planSpot(k: number): Spot {
    const rng = mulberry32(xmur3(`${this.seed ?? 'solo-fallback-seed'}:spot:${k}`)());
    if (k === 0) return { x: cm((rng() - 0.5) * 0.8), z: cm(4.9 + rng() * 0.6), amp: 0, period: 0 };
    const level = Math.min(k, 8);
    const slides = k >= 2 && rng() < (k < 4 ? 0.45 : 0.8);
    const amp = slides ? cm(Math.min(1.8, 0.6 + rng() * 0.5 + 0.12 * level)) : 0;
    const period = slides ? Math.round((3.6 - 0.16 * level + rng() * 0.6) / DT) : 0;
    const prev = this.spots[k - 1];
    const reachX = Math.min(1.7, 2.3 - amp);
    let x = 0;
    let z = 0;
    // A new spot is somewhere else: draw again (a few times at most) while it is close to the last one.
    for (let tries = 0; tries < 4; tries++) {
      x = cm((rng() * 2 - 1) * reachX);
      z = cm(4.4 + rng() * ((slides ? 6.4 : 7.4) - 4.4));
      if (!prev || Math.abs(x - prev.x) + Math.abs(z - prev.z) > 1.2) break;
    }
    return { x, z, amp, period };
  }

  private planAhead(): void {
    while (this.spots.length <= this.spot + SPOTS_AHEAD) this.spots.push(this.planSpot(this.spots.length));
  }

  reset(): void {
    this.spots = [];
    this.spot = 0;
    this.planAhead();
    this.phase = 'playing';
    this.score = 0; this.step = 0; this.hash = 2166136261;
    this.shooter = 'ready'; this.shooterT = 0;
    this.aim = 0; this.power = 0.4; this.aiming = false; this.charging = false;
    this.steerDir = 0; this.chargeT = 0; this.buffered = null;
    this.balls = [];
    this.shots = 0; this.makes = 0; this.swishes = 0; this.streak = 0; this.bestStreak = 0; this.mult = 1;
    this.makesHere = 0; this.moveDue = false;
    this.spotStart = 0; this.moveStart = 0;
    this.fromX = this.spots[0].x; this.fromZ = this.spots[0].z;
    this.hx = this.spots[0].x; this.hz = this.spots[0].z;
    this.second = Math.ceil(RUN_STEPS * DT);
    this.queue.clear();
    this.ev.onScoreChange?.(0);
  }

  /** Cosmetic randomness for particles and shake; never feeds the simulation. */
  cosmeticRng(): number { return this.cosmetic(); }

  /** Seconds left on the clock. */
  get clock(): number { return Math.max(0, RUN_STEPS - this.step) * DT; }

  /** Where the hoop's centre will be at a step of the current spot (the glide to it included). */
  hoopAt(step: number, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
    const s = this.spots[this.spot];
    if (step < this.spotStart) {
      const u = clamp((step - this.moveStart) / MOVE_STEPS, 0, 1);
      const e = u * u * (3 - 2 * u);
      out.x = this.fromX + (s.x - this.fromX) * e;
      out.z = this.fromZ + (s.z - this.fromZ) * e;
    } else {
      out.x = s.amp === 0 ? s.x : s.x + s.amp * swing(((step - this.spotStart) % s.period) / s.period);
      out.z = s.z;
    }
    return out;
  }

  // Live input: applied on the next step.
  shoot(aim: number, power: number): void { this.inputAtStep(this.step + 1, { kind: 'shoot', aim, power }); }
  aimTo(aim: number, power: number): void { this.inputAtStep(this.step + 1, { kind: 'aim', aim, power }); }
  cancel(): void { this.inputAtStep(this.step + 1, { kind: 'cancel' }); }
  steer(dir: number): void { this.inputAtStep(this.step + 1, { kind: 'steer', dir }); }
  charge(): void { this.inputAtStep(this.step + 1, { kind: 'charge' }); }
  release(): void { this.inputAtStep(this.step + 1, { kind: 'release' }); }

  /** Schedule an input at an exact step (the checks use this). */
  inputAtStep(step: number, input: Input): void {
    const at = Math.max(step, this.step + 1);
    const list = this.queue.get(at);
    if (list) list.push(input); else this.queue.set(at, [input]);
  }

  private apply(input: Input): void {
    switch (input.kind) {
      case 'aim':
        this.aim = clamp(input.aim, -AIM_MAX, AIM_MAX); this.power = clamp(input.power, 0, 1);
        this.aiming = true; this.charging = false;
        break;
      case 'shoot':
        this.aim = clamp(input.aim, -AIM_MAX, AIM_MAX); this.power = clamp(input.power, 0, 1);
        this.aiming = false; this.charging = false;
        this.tryShoot();
        break;
      case 'cancel':
        this.aiming = false; this.charging = false;
        break;
      case 'steer':
        this.steerDir = input.dir > 0 ? 1 : input.dir < 0 ? -1 : 0;
        break;
      case 'charge':
        if (!this.charging) { this.charging = true; this.aiming = true; this.chargeT = 0; this.power = 0; }
        break;
      case 'release':
        if (this.charging) { this.charging = false; this.aiming = false; this.tryShoot(); }
        break;
    }
  }

  /** Take the shot now if a ball is in hand; keep it for the next ball if one is on its way. */
  private tryShoot(): void {
    if (this.step >= RUN_STEPS) return; // the buzzer went: no new shots
    if (this.shooter === 'ready') this.startShot(this.aim, this.power);
    else if (this.shooter === 'rearm') this.buffered = { aim: this.aim, power: this.power };
  }

  private startShot(aim: number, power: number): void {
    this.shooter = 'windup';
    this.shooterT = WINDUP;
    this.shotAim = aim;
    this.shotPower = power;
    this.shots += 1;
    this.ev.onShoot?.();
  }

  /** The ball leaves the hands, aimed (with the assist) at where the hoop will be when it comes down. */
  private launch(): void {
    const d = depthOf(this.shotPower);
    // The ball is at FLIGHT_T after FLIGHT_STEPS - 1 more steps (it takes its first step now).
    const hoop = this.hoopAt(this.step + FLIGHT_STEPS - 1, this.at);
    const tx = hoop.x + assist(this.shotAim * d - hoop.x, tune.aimHelp);
    const tz = hoop.z + assist(d - hoop.z, ASSIST_DEPTH);
    this.balls.push({
      x: RELEASE.x, y: RELEASE.y, z: RELEASE.z,
      vx: (tx - RELEASE.x) / FLIGHT_T, vy: VY0, vz: (tz - RELEASE.z) / FLIGHT_T,
      live: true, made: false, touched: 0, age: 0, done: -1,
    });
    this.shooter = 'flight';
    this.ev.onRelease?.();
  }

  private ready(): void {
    this.shooter = 'ready';
    if (this.moveDue) {
      // The hoop glides to its next spot as the next ball comes into the hands.
      this.moveDue = false;
      this.makesHere = 0;
      this.fromX = this.hx; this.fromZ = this.hz;
      this.spot += 1;
      this.planAhead();
      this.moveStart = this.step;
      this.spotStart = this.step + MOVE_STEPS;
      this.ev.onHoopMove?.(this.spots[this.spot].amp > 0);
    }
    this.ev.onReady?.();
    const b = this.buffered;
    this.buffered = null;
    if (b && this.step < RUN_STEPS) this.startShot(b.aim, b.power);
  }

  private made(ball: Ball): void {
    ball.live = false;
    ball.done = ball.age;
    ball.made = true;
    const swish = ball.touched === 0;
    this.makes += 1;
    if (swish) this.swishes += 1;
    this.streak += 1;
    this.bestStreak = Math.max(this.bestStreak, this.streak);
    const mult = this.streak >= 9 ? 4 : this.streak >= 6 ? 3 : this.streak >= 3 ? 2 : 1;
    const multUp = mult > this.mult;
    this.mult = mult;
    const points = (swish ? 3 : 2) * mult;
    this.score += points;
    this.makesHere += 1;
    if (this.makesHere >= tune.hoopMoves) this.moveDue = true;
    this.shooter = 'rearm';
    this.shooterT = REARM;
    this.ev.onScoreChange?.(this.score);
    this.ev.onMake?.({ points, swish, bank: (ball.touched & 2) !== 0, streak: this.streak, mult, multUp });
  }

  private missed(ball: Ball): void {
    ball.live = false;
    ball.done = ball.age;
    const lost = this.streak;
    this.streak = 0;
    this.mult = 1;
    this.shooter = 'rearm';
    this.shooterT = REARM;
    this.ev.onMiss?.(lost);
  }

  /** One step of one ball: gravity (exact for a constant pull), then the rim, the board, the net and the floor. */
  private fly(b: Ball): void {
    b.age += 1;
    const py = b.y;
    const pz = b.z;
    b.x += b.vx * DT;
    b.z += b.vz * DT;
    b.y += b.vy * DT - 0.5 * GRAVITY * DT * DT;
    b.vy -= GRAVITY * DT;

    if (b.live) {
      // The rim: the nearest point of the ring, and a bounce off it.
      const qx = b.x - this.hx;
      const qz = b.z - this.hz;
      const q = Math.sqrt(qx * qx + qz * qz);
      const kx = q > 1e-6 ? this.hx + (qx / q) * RIM_R : this.hx + RIM_R;
      const kz = q > 1e-6 ? this.hz + (qz / q) * RIM_R : this.hz;
      const dx = b.x - kx;
      const dy = b.y - RIM_Y;
      const dz = b.z - kz;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const reach = BALL_R + TUBE_R;
      if (dist < reach && dist > 1e-6) {
        const nx = dx / dist, ny = dy / dist, nz = dz / dist;
        b.x = kx + nx * reach; b.y = RIM_Y + ny * reach; b.z = kz + nz * reach;
        const vn = b.vx * nx + b.vy * ny + b.vz * nz;
        if (vn < 0) {
          // Lose most of the speed into the iron, keep most of the roll along it.
          const tx = b.vx - vn * nx, ty = b.vy - vn * ny, tz = b.vz - vn * nz;
          b.vx = tx * 0.82 - vn * nx * 0.5;
          b.vy = ty * 0.82 - vn * ny * 0.5;
          b.vz = tz * 0.82 - vn * nz * 0.5;
          b.touched |= 1;
          if (-vn > 0.6) this.ev.onRim?.(-vn);
        }
      }
      // The board's face, between its edges.
      const face = this.hz + RIM_R + BOARD_GAP;
      if (b.vz > 0 && b.z + BALL_R > face && pz + BALL_R <= face + 0.06 &&
          Math.abs(b.x - this.hx) < BOARD_W / 2 + BALL_R * 0.5 && b.y > BOARD_BOTTOM - BALL_R * 0.5 && b.y < BOARD_TOP + BALL_R * 0.5) {
        const speed = b.vz;
        b.z = face - BALL_R;
        b.vz = -b.vz * 0.55;
        b.vx *= 0.8;
        b.vy *= 0.9;
        b.touched |= 2;
        this.ev.onBoard?.(speed);
      }
      // Through the ring, going down: a make.
      if (py >= RIM_Y && b.y < RIM_Y && b.vy < 0) {
        const rx = b.x - this.hx, rz = b.z - this.hz;
        if (rx * rx + rz * rz < RIM_R * RIM_R) this.made(b);
      }
      if (b.live && ((b.y < RIM_Y - 0.35 && b.vy < 0) || b.age > LIVE_STEPS)) this.missed(b);
    } else if (b.made && b.y < RIM_Y && b.y > RIM_Y - NET_DEPTH) {
      // The net holds a made ball for a moment and lets it drop out straight.
      b.vx = b.vx * 0.9 + (this.hx - b.x) * 0.6;
      b.vz = b.vz * 0.9 + (this.hz - b.z) * 0.6;
      b.vy *= 0.975;
    }

    // The floor.
    if (b.y < BALL_R) {
      b.y = BALL_R;
      if (b.vy < 0) {
        const speed = -b.vy;
        b.vy = speed > 0.8 ? speed * 0.62 : 0;
        b.vx *= 0.86;
        b.vz *= 0.86;
        if (speed > 1.2) this.ev.onBounce?.(speed);
      }
      if (b.vy === 0) { b.vx *= 0.985; b.vz *= 0.985; } // rolling
    }
  }

  private fold(n: number): void {
    this.hash = Math.imul((this.hash ^ (n & 0xffff)) >>> 0, 16777619) >>> 0;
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
    this.phase = 'gameover';
    this.ev.onGameOver?.(this.score);
  }

  stepOnce(): void {
    if (this.phase !== 'playing') return;
    this.step += 1;
    const inputs = this.queue.get(this.step);
    if (inputs) { this.queue.delete(this.step); for (const input of inputs) this.apply(input); }

    if (this.steerDir !== 0) this.aim = clamp(this.aim + this.steerDir * STEER * DT, -AIM_MAX, AIM_MAX);
    if (this.charging) {
      this.chargeT += 1;
      const u = this.chargeT % (2 * CHARGE_STEPS);
      this.power = u <= CHARGE_STEPS ? u / CHARGE_STEPS : 2 - u / CHARGE_STEPS;
    }

    this.hoopAt(this.step, this.at);
    this.hx = this.at.x;
    this.hz = this.at.z;

    if (this.shooter === 'windup' && --this.shooterT <= 0) this.launch();
    else if (this.shooter === 'rearm' && --this.shooterT <= 0) this.ready();

    let live: Ball | null = null;
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      this.fly(b);
      if (b.live) live = b;
      // A finished ball rolls a while, then goes; at most three are ever on court.
      else if (b.age - b.done > DEAD_STEPS || i < this.balls.length - 3) this.balls.splice(i, 1);
    }

    const second = Math.ceil(Math.max(0, RUN_STEPS - this.step) * DT);
    if (second !== this.second) { this.second = second; this.ev.onSecond?.(second); }

    // Fold the visible state into the trajectory hash.
    this.fold(SHOOTER_CODE[this.shooter]); this.fold(Math.round(this.aim * 1000)); this.fold(Math.round(this.power * 1000));
    this.fold(this.charging ? 1 : 0); this.fold(Math.round(this.hx * 100)); this.fold(Math.round(this.hz * 100));
    this.fold(this.score); this.fold(this.streak);
    this.fold(live ? Math.round(live.x * 100) : 0); this.fold(live ? Math.round(live.y * 100) : 0); this.fold(live ? Math.round(live.z * 100) : 0);

    // The buzzer: no new shots after it; the run ends once the ball in the air (if any) has landed.
    if (this.step >= RUN_STEPS && this.shooter !== 'windup' && this.shooter !== 'flight') {
      this.phase = 'gameover';
      this.ev.onGameOver?.(this.score);
    }
  }
}
