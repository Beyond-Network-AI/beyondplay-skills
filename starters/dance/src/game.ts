// Dance Off starter engine: four lanes, notes on the beat of one music loop, a
// tap as each note reaches the line, judged Perfect, Good or Miss. A combo
// multiplies the points. One run is the loop's first 32 bars at 128 BPM:
// sixty seconds. Make it your own game: change the chart, the windows, the
// scoring. Keep its shape: it is the deterministic core the platform's checks
// rely on.
//
// Determinism contract (duel fairness):
//   - The whole chart (every note's beat and lane) is drawn up front from the
//     match seed and the tempo. Never Math.random after start, never the wall
//     clock, never the audio clock.
//   - Time is a step counter at a fixed 1/120 s. The shell converts real time
//     into whole steps (from the music's own clock while it plays, from the
//     frame clock when it does not: muted is fine, no sound yet is fine); the
//     engine never reads a clock.
//   - Inputs are applied at exact steps (tapAtStep), so the same seed and the
//     same inputs give the same run, hash and score anywhere.
//   - The engine knows nothing about meshes, clips or sound: the shell listens
//     to its events and shows them.
//
// A run must end, and no score is free:
//   - The run ends by the clock (RUN_STEPS), 32 bars of the music; the chart
//     covers all of it and gets denser bar by bar.
//   - A note is worth points once. A tap that reaches a note too early is its
//     Miss, and a tap that reaches no note breaks the combo and costs a little,
//     so tapping every lane all the time scores nothing.
//   - Set maxValue in src/beyondplay.config.ts from these numbers (maxScore()
//     below is the most one chart can give; MAX_NOTES bounds every chart).

import { tune } from './beyondplay.config';

export const DT = 1 / 120;

// The music: library music-modern/loop/electro-runner exactly as the asset host serves it, a 40-bar loop (75.1 s).
// Tempo and first beat measured on that file with ffmpeg: the kick's attack on beats 1 and 4 of every bar sits on a
// 128.00 BPM grid whose first beat is 0.071 s into the file, the same to within a millisecond in every 15 s of it.
// The shell starts the loop from its top on a bar line of the engine's clock, and a run (BARS) is shorter than the
// loop (LOOP_BARS), so the loop never wraps during a run and its beats stay on the chart's. Another track: measure
// its BPM and first beat the same way, set these, LOOP_BARS to the bars it holds, and BARS to at most that.
export const BPM = 128;
export const BEAT_OFFSET = 0.071;  // seconds from the start of the music file to its first beat
export const LOOP_BARS = 40;       // the bars the music file holds before it loops
export const BARS = 32;            // the run: the loop's first 32 bars
export const BEATS_PER_BAR = 4;
export const BEAT = 60 / BPM;      // seconds a beat (0.46875 s)
export const BEAT_STEPS = BEAT / DT;                      // 56.25 steps a beat
export const BAR_STEPS = Math.round(BEATS_PER_BAR * BEAT_STEPS); // 225 steps a bar: the music starts on a bar line
export const RUN_STEPS = BARS * BAR_STEPS;               // 7200 steps, sixty seconds
export const LANES = 4;

// Timing windows, seconds either side of the note. A tap earlier than GOOD but within EARLY of a note is that
// note's Miss; a note nobody taps within GOOD after its time is a Miss too.
export const PERFECT_WINDOW = 0.05;
export const GOOD_WINDOW = 0.11;
export const EARLY_WINDOW = 0.18;
// The windows scale with a tunable (src/beyondplay.config.ts: tune.timing, 1 as shipped), read on every tap.
const perfectSteps = () => (PERFECT_WINDOW * tune.timing) / DT;
const goodSteps = () => (GOOD_WINDOW * tune.timing) / DT;
const earlySteps = () => (EARLY_WINDOW * tune.timing) / DT;

export const POINTS_PERFECT = 100;
export const POINTS_GOOD = 50;
export const MULT_EVERY = 10;   // the multiplier goes up every ten notes in a row: x1, x2, x3, x4
export const MULT_MAX = 4;
// A tap that reaches no note (a wrong lane, far too early, a mash on every lane) is a stray: it breaks the combo and
// costs STRAY_COST points (never below zero), so mashing every lane scores nothing. A second tap on a lane just
// after it hit a note is the same finger bouncing and is let go.
export const STRAY_COST = 20;
const BOUNCE_STEPS = Math.round(0.15 / DT);

// How long a note is on the highway before its time: the notes come faster as the run goes on.
const APPROACH_START = 1.6;
const APPROACH_END = 1.15;

/** How a note was judged. */
export const OPEN = 0;
export const PERFECT = 1;
export const GOOD = 2;
export const MISS = 3;
export type Judgement = typeof OPEN | typeof PERFECT | typeof GOOD | typeof MISS;

export interface Note {
  /** Its time in steps (not whole: a beat is 56.25 steps). */
  step: number;
  /** Its time in beats from the music's first beat. */
  beat: number;
  lane: number;
  /** One of two notes at the same time (a two-lane step). */
  chord: boolean;
  /** Seconds it is on the highway before its time (look only; the same for every player). */
  approach: number;
  judged: Judgement;
  /** Signed ms from its time to the tap that judged it (negative: early). */
  err: number;
}

export interface GameEvents {
  onScoreChange?: (score: number) => void;
  /** A note was judged: Perfect, Good or Miss. `broke` is the combo a Miss ended (0 when there was none). */
  onJudge?: (note: Note, judged: Judgement, combo: number, broke: number) => void;
  /** Every tap, and what it reached: a note (judged in onJudge), nothing (a stray: `broke` is the combo it ended),
   *  or nothing just after a hit on its lane (a bounce, let go). */
  onTap?: (lane: number, reached: 'note' | 'stray' | 'bounce', broke: number) => void;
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

// ── The chart ───────────────────────────────────────────────────────────────
// A bar is eight eighth notes; 'x' is a note. Each phrase of the song draws its bars from its own list, so the run
// starts gentle and ends dense: bar 0 is empty (the viewer watches the first notes come), the intro is half and
// quarter notes, the drop adds eighths, the last phrase is mostly eighths with two-lane steps.
interface Phrase { from: number; to: number; bars: string[]; chord: number; chord3: number; flow: number }
const PHRASES: Phrase[] = [
  { from: 1, to: 3, bars: ['x...x...', 'x.x.x...', 'x...x.x.'], chord: 0, chord3: 0, flow: 0 },
  { from: 4, to: 7, bars: ['x.x.x.x.', 'x.x.x.x.', 'x.x.x...'], chord: 0, chord3: 0, flow: 0.2 },
  { from: 8, to: 15, bars: ['x.x.x.x.', 'x.xxx.x.', 'x.x.x.xx', 'x.x.xxx.', 'xxx.x.x.'], chord: 0.15, chord3: 0, flow: 0.5 },
  { from: 16, to: 23, bars: ['x.xxx.xx', 'xxx.xxx.', 'x.xxxxx.', 'xx.xx.x.', 'x.xx.xx.'], chord: 0.3, chord3: 0.1, flow: 0.6 },
  { from: 24, to: 30, bars: ['xxxxx.xx', 'x.xxxxxx', 'xxx.xxxx', 'xx.xxxx.', 'xxxxxxxx'], chord: 0.45, chord3: 0.25, flow: 0.7 },
];
const FINALE = 'xxxxx...'; // bar 31: a run into a two-lane step on beat 3, then the song's last bar rings out

/** The most notes any chart can hold (every bar its densest, every possible chord): the bound for maxValue. */
export const MAX_NOTES = PHRASES.reduce((sum, p) => {
  const densest = Math.max(...p.bars.map((b) => [...b].filter((c) => c === 'x').length));
  return sum + (p.to - p.from + 1) * (densest + (p.chord > 0 ? 1 : 0) + (p.chord3 > 0 ? 1 : 0));
}, 0) + [...FINALE].filter((c) => c === 'x').length + 1;

/** Points for an all-Perfect run of `notes` notes: the multiplier climbs to MULT_MAX on the way. */
export function perfectScore(notes: number): number {
  let total = 0;
  for (let combo = 1; combo <= notes; combo++) total += POINTS_PERFECT * multiplier(combo);
  return total;
}

/** The multiplier for the note that makes the combo `combo` (1 for the first note of a combo). */
export function multiplier(combo: number): number {
  return combo <= 0 ? 1 : Math.min(MULT_MAX, 1 + Math.floor((combo - 1) / MULT_EVERY));
}

/** Draw the chart from the seed: the same notes for both players of a duel. */
export function planChart(seed: string | null): Note[] {
  const rng = mulberry32(xmur3(`${seed ?? 'solo-fallback-seed'}:chart`)());
  const notes: Note[] = [];
  const lastBeat = [-9, -9, -9, -9]; // the beat each lane was last used on
  let prev = Math.floor(rng() * LANES);
  let dir = rng() < 0.5 ? -1 : 1;
  const totalBeats = BARS * BEATS_PER_BAR;
  const add = (beat: number, lane: number, chord: boolean) => {
    const t = BEAT_OFFSET + beat * BEAT;
    notes.push({ step: t / DT, beat, lane, chord, approach: APPROACH_START + (APPROACH_END - APPROACH_START) * (beat / totalBeats), judged: OPEN, err: 0 });
    lastBeat[lane] = beat;
  };
  // A lane may take a note a beat after its last one, never sooner: no fast taps on one lane, and an early tap never
  // reaches back to the note before it.
  const free = (beat: number, not: number[] = []) => [0, 1, 2, 3].filter((l) => beat - lastBeat[l] >= 1 - 1e-9 && !not.includes(l));
  for (let bar = 1; bar < BARS; bar++) {
    const phrase = PHRASES.find((p) => bar >= p.from && bar <= p.to);
    const pattern = phrase ? phrase.bars[Math.floor(rng() * phrase.bars.length)] : FINALE;
    // How this bar moves across the lanes: a roll (each note the lane beside the last), or free steps.
    const roll = phrase ? rng() < phrase.flow : true;
    if (roll && rng() < 0.4) dir = -dir;
    for (let slot = 0; slot < 8; slot++) {
      if (pattern[slot] !== 'x') continue;
      const beat = bar * BEATS_PER_BAR + slot / 2;
      const options = free(beat, [prev]);
      const pool = options.length ? options : free(beat);
      if (roll && !pool.includes(prev + dir) && pool.includes(prev - dir)) dir = -dir; // a roll turns at the edge
      const lane = roll && pool.includes(prev + dir) ? prev + dir : pool[Math.floor(rng() * pool.length)];
      add(beat, lane, false);
      // A two-lane step on the bar's first beat (and, late in the run, its third); always on the finale's last note.
      const chordHere = phrase ? (slot === 0 && rng() < phrase.chord) || (slot === 4 && rng() < phrase.chord3) : slot === 4;
      if (chordHere) {
        const partners = free(beat, [lane]);
        if (partners.length) {
          const other = partners[Math.floor(rng() * partners.length)];
          notes[notes.length - 1].chord = true;
          add(beat, other, true);
        }
      }
      prev = lane;
    }
  }
  return notes;
}

export class DanceGame {
  phase: 'playing' | 'gameover' = 'playing';
  score = 0;
  step = 0;
  hash = 2166136261;  // FNV-1a fold of the visible state, per step
  combo = 0;
  bestCombo = 0;
  perfects = 0;
  goods = 0;
  misses = 0;
  taps = 0;
  strays = 0;
  notes: Note[] = [];
  /** The first note not yet judged (every note before it is). */
  open = 0;
  private lastHit = [-1e9, -1e9, -1e9, -1e9]; // the step each lane last hit a note at
  private queue = new Map<number, number[]>();
  private readonly cosmetic = mulberry32(0x9e3779b9); // never touches gameplay

  constructor(private readonly seed: string | null, private readonly ev: GameEvents = {}) {
    this.reset();
  }

  reset(): void {
    this.notes = planChart(this.seed);
    this.phase = 'playing';
    this.score = 0; this.step = 0; this.hash = 2166136261;
    this.combo = 0; this.bestCombo = 0;
    this.perfects = 0; this.goods = 0; this.misses = 0; this.taps = 0; this.strays = 0;
    this.open = 0;
    this.lastHit.fill(-1e9);
    this.queue.clear();
    this.ev.onScoreChange?.(0);
  }

  /** Cosmetic randomness for particles and shake; never feeds the simulation. */
  cosmeticRng(): number { return this.cosmetic(); }

  /** The music's position in beats at this step (negative before its first beat). Look only. */
  get beat(): number { return (this.step * DT - BEAT_OFFSET) / BEAT; }
  /** The multiplier the next hit scores at. */
  get mult(): number { return multiplier(this.combo + 1); }
  /** Share of the notes judged so far that were hit, weighted: Perfect 1, Good half. */
  get accuracy(): number {
    const judged = this.perfects + this.goods + this.misses;
    return judged ? (this.perfects + this.goods * 0.5) / judged : 0;
  }
  /** The most this chart can score (every note Perfect). */
  maxScore(): number { return perfectScore(this.notes.length); }

  // Live input: applied on the next step.
  tap(lane: number): void { this.tapAtStep(this.step + 1, lane); }

  /** Schedule a tap at an exact step (the shell uses it with the step the touch happened at; the checks use it too). */
  tapAtStep(step: number, lane: number): void {
    if (!(lane >= 0 && lane < LANES)) return;
    const at = Math.max(Math.round(step), this.step + 1);
    const list = this.queue.get(at);
    if (list) list.push(lane | 0); else this.queue.set(at, [lane | 0]);
  }

  private judge(note: Note, judged: Judgement, err: number): void {
    note.judged = judged;
    note.err = Math.round(err);
    let broke = 0;
    if (judged === MISS) {
      this.misses += 1;
      broke = this.combo;
      this.combo = 0;
    } else {
      this.combo += 1;
      if (this.combo > this.bestCombo) this.bestCombo = this.combo;
      if (judged === PERFECT) this.perfects += 1; else this.goods += 1;
      this.score += (judged === PERFECT ? POINTS_PERFECT : POINTS_GOOD) * multiplier(this.combo);
      this.ev.onScoreChange?.(this.score);
    }
    this.ev.onJudge?.(note, judged, this.combo, broke);
  }

  /** A tap at this step: the earliest open note of the lane within reach, judged by how far off it is. */
  private press(lane: number): void {
    this.taps += 1;
    const now = this.step;
    for (let i = this.open; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.step - earlySteps() > now) break; // sorted by time: nothing later is in reach
      if (n.judged !== OPEN || n.lane !== lane || now - n.step > goodSteps()) continue;
      const off = now - n.step;
      const kind = Math.abs(off) <= perfectSteps() ? PERFECT : Math.abs(off) <= goodSteps() ? GOOD : MISS;
      this.judge(n, kind, off * DT * 1000);
      if (kind !== MISS) this.lastHit[lane] = now;
      this.ev.onTap?.(lane, 'note', 0);
      return;
    }
    // A stray, unless it is the same finger bouncing just after a hit on this lane: the combo ends, and it costs.
    if (now - this.lastHit[lane] <= BOUNCE_STEPS) { this.ev.onTap?.(lane, 'bounce', 0); return; }
    const broke = this.combo;
    this.combo = 0;
    this.strays += 1;
    if (this.score > 0) { this.score = Math.max(0, this.score - STRAY_COST); this.ev.onScoreChange?.(this.score); }
    this.ev.onTap?.(lane, 'stray', broke);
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
    const taps = this.queue.get(this.step);
    if (taps) { this.queue.delete(this.step); for (const lane of taps) this.press(lane); }

    // Notes whose window has closed untapped are missed.
    while (this.open < this.notes.length) {
      const n = this.notes[this.open];
      if (n.judged === OPEN) {
        if (this.step - n.step <= goodSteps()) break;
        this.judge(n, MISS, GOOD_WINDOW * tune.timing * 1000);
      }
      this.open += 1;
    }

    // Fold the visible state into the trajectory hash.
    let h = this.hash;
    for (const n of [this.score & 0xffff, this.score >>> 16, this.combo, this.perfects, this.goods, this.misses, this.taps]) {
      h ^= n & 0xffff; h = Math.imul(h, 16777619);
    }
    this.hash = h >>> 0;

    if (this.step >= RUN_STEPS) this.end();
  }
}
