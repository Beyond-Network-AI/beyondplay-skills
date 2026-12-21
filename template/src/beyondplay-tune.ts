// BeyondPlay tunables: a game's main numbers (speed, spawn rate, cooldowns, counts), declared once in
// src/beyondplay.config.ts, read by the game where it uses them, and changed from the platform's preview without a
// rebuild, so a creator moves a slider instead of asking the agent for "a bit slower".
//
//   // src/beyondplay.config.ts
//   import { defineTunables } from './beyondplay-tune';
//   export const tune = defineTunables({
//     speed:    { value: 8,   min: 5,   max: 12, step: 0.5, label: 'Speed', unit: 'm/s' },
//     spawnGap: { value: 1.2, min: 0.4, max: 3,  step: 0.1, label: 'Spawn every', unit: 's' },
//     lives:    { value: 3,   min: 1,   max: 5,  step: 1,   label: 'Lives' },
//   });
//
//   // src/game.ts (or anywhere): read it where the number is used, not once at import
//   import { tune } from './beyondplay.config';
//   this.speed = tune.speed;                  // every step: a slider moves it at once
//   this.lives = tune.lives;                  // at reset(): it applies from the next run
//   onTune(() => g.reset());                  // optional: restart the run when a value changes
//
// Where the values come from: the declared `value`, unless the page runs in the preview (a Vite dev build, the
// platform's Create preview) or under the checks (?bp_test=1). There the host may change them:
//   - in the frame's URL, read once at boot:   ?bp_tune=speed:10,lives:2
//   - in a message from the embedding page:     { type: 'bp_tune', values: { speed: 10 } }
//     the game answers every bp_tune (an empty one is a question) with
//     { type: 'bp_tunables', tunables: [{ key, value, default, min, max, step, label, unit }], values }
//     and posts the same once at boot, so the preview can draw a slider per tunable.
// A value is clamped to its min and max and snapped to its step. A published game always plays its declared values:
// nothing a URL or a message says changes a run anyone can score, so a duel stays the same for both players.
//
// Saving a value: the preview writes it into `value` in src/beyondplay.config.ts (the arcade's
// lib/kit/tunables.ts), so the next build plays it. Keep each declaration on its own line, as above.
//
// Rules: at most 12 tunables; a key is a short camelCase name (speed, spawnGap, lives); min < max; the value inside
// them; a label of at most 24 characters and a unit of at most 8. Set the challenge's maxValue from the tunables'
// extremes: the best an honest run can reach with every slider at its most generous.
//
// PLATFORM-OWNED. Do not edit: the validator compares this file with the template.

/** One tunable: its value as declared, its range, its step, and how the preview names it. */
export interface TunableDecl {
  value: number;
  min: number;
  max: number;
  /** The slider's step (a whole-number count takes 1). Default: a hundredth of the range. */
  step?: number;
  /** What the slider says, at most 24 characters ('Speed'). Default: the key. */
  label?: string;
  /** The value's unit, at most 8 characters ('m/s', 's'). */
  unit?: string;
}

/** What a game reads: one number per declared key. */
export type Tuned<T extends Record<string, TunableDecl>> = { readonly [K in keyof T]: number };

/** One tunable as the preview shows it. */
export interface TunableInfo {
  key: string;
  value: number;
  default: number;
  min: number;
  max: number;
  step: number;
  label: string;
  unit?: string;
}

/** The limits the validator holds a declaration to (GAME_TUNABLES_INVALID). */
export const TUNE_LIMITS = { maxTunables: 12, keyPattern: '^[a-z][A-Za-z0-9]{0,31}$', maxLabel: 24, maxUnit: 8 } as const;

const KEY = new RegExp(TUNE_LIMITS.keyPattern);
const browser = typeof window !== 'undefined' && typeof document !== 'undefined';
const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Where the tunables run: the page by default; the kit's own tests pass a fake one. */
export interface TuneEnv {
  /** Whether the host may change the values: the preview (a dev build) or the checks (?bp_test=1). */
  canTune: () => boolean;
  /** The frame's URL query, for bp_tune. */
  search: string;
  /** Post to the embedding page and the app's WebView. */
  post: (message: Record<string, unknown>) => void;
  /** Run something once the page has finished declaring. */
  later: (fn: () => void) => void;
}

/** One page's tunables. The game uses the page's (defineTunables below); the kit's tests make their own. */
export interface Tuner {
  define<T extends Record<string, TunableDecl>>(decls: T): Tuned<T>;
  /** Change values; unknown keys and non-numbers are ignored. Returns the keys that changed. Nothing changes unless
   *  canTune() (the preview, the checks) or `force`. */
  set(values: Record<string, unknown>, opts?: { force?: boolean }): string[];
  values(): Record<string, number>;
  list(): TunableInfo[];
  onTune(cb: (values: Record<string, number>, changed: string[]) => void): () => void;
  /** A bp_tune message from the host: apply its values (if any) and answer with bp_tunables. */
  receive(data: { values?: unknown }): void;
  canTune(): boolean;
}

type Entry = { decl: Required<Omit<TunableDecl, 'unit'>> & { unit?: string }; value: number };

/** The values in a bp_tune URL parameter: 'speed:10,lives:2'. */
export function parseTuneParam(param: string | null): Record<string, number> {
  const out: Record<string, number> = {};
  if (!param) return out;
  for (const part of param.split(',')) {
    const [k, v] = part.split(':');
    const n = Number(v);
    if (k && KEY.test(k.trim()) && v !== undefined && v.trim() !== '' && Number.isFinite(n)) out[k.trim()] = n;
  }
  return out;
}

/** A value inside a tunable's range, on its step. */
function settle(e: Entry, n: number): number {
  const { min, max, step } = e.decl;
  let x = Math.min(max, Math.max(min, n));
  if (step > 0) x = Math.min(max, Math.max(min, min + Math.round((x - min) / step) * step));
  return round(x);
}

export function createTuner(env: TuneEnv): Tuner {
  const entries = new Map<string, Entry>();
  const listeners = new Set<(values: Record<string, number>, changed: string[]) => void>();
  let announced = false;

  const values = (): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const [k, e] of entries) out[k] = e.value;
    return out;
  };
  const list = (): TunableInfo[] => [...entries].map(([key, e]) => ({
    key, value: e.value, default: e.decl.value, min: e.decl.min, max: e.decl.max, step: e.decl.step, label: e.decl.label,
    ...(e.decl.unit ? { unit: e.decl.unit } : {}),
  }));
  const announce = () => env.post({ type: 'bp_tunables', tunables: list(), values: values() });

  const tuner: Tuner = {
    canTune: () => env.canTune(),
    values,
    list,

    set(next, opts = {}) {
      const changed: string[] = [];
      if (!opts.force && !env.canTune()) return changed;
      if (!next || typeof next !== 'object') return changed;
      for (const [k, raw] of Object.entries(next)) {
        const e = entries.get(k);
        const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
        if (!e || !Number.isFinite(n)) continue;
        const v = settle(e, n);
        if (v !== e.value) { e.value = v; changed.push(k); }
      }
      if (changed.length) {
        const now = values();
        for (const cb of [...listeners]) { try { cb(now, changed); } catch { /* a listener must not stop the others */ } }
      }
      return changed;
    },

    onTune(cb) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },

    receive(data) {
      if (!env.canTune()) return;
      if (data && data.values && typeof data.values === 'object') tuner.set(data.values as Record<string, unknown>);
      announce();
    },

    define<T extends Record<string, TunableDecl>>(decls: T): Tuned<T> {
      const record: Record<string, TunableDecl> = {};
      const out = {} as Record<string, number>;
      for (const [key, d] of Object.entries(decls ?? {})) {
        if (!d || typeof d !== 'object') continue;
        record[key] = { ...d };
        const value = Number(d.value);
        const min = Number.isFinite(d.min) ? d.min : value;
        const max = Number.isFinite(d.max) ? d.max : value;
        const step = typeof d.step === 'number' && d.step > 0 ? d.step : round((max - min) / 100);
        const label = typeof d.label === 'string' && d.label.trim() ? d.label.trim() : key;
        const wellFormed = KEY.test(key) && Number.isFinite(value) && min < max && value >= min && value <= max;
        const entry: Entry = { decl: { value, min, max, step, label, ...(typeof d.unit === 'string' && d.unit ? { unit: d.unit } : {}) }, value };
        if (wellFormed && (entries.has(key) || entries.size < TUNE_LIMITS.maxTunables)) entries.set(key, entry);
        Object.defineProperty(out, key, { enumerable: true, get: () => (wellFormed ? entries.get(key)?.value ?? value : value) });
      }
      // Recorded for the build and the validator, the way defineStore records its items.
      (globalThis as any).__bpTunables = record;
      // The URL's values, at boot; then tell the preview what can be tuned, once the page has finished declaring.
      // (Only where it may tune: the build and the checks evaluate this file with no URL and no timers.)
      if (env.canTune()) {
        tuner.set(parseTuneParam(new URLSearchParams(env.search).get('bp_tune')));
        if (!announced) { announced = true; env.later(announce); }
      }
      return out as Tuned<T>;
    },
  };
  return tuner;
}

// ---------------------------------------------------------------- the page's tunables

/** A Vite dev build: true in the preview's dev server, replaced by false in every published build. */
function devBuild(): boolean {
  // Written out in full (no ?.) so Vite replaces it at build time; a bundle without Vite has no import.meta.env.
  try { return (import.meta as unknown as { env: { DEV?: boolean } }).env.DEV === true; } catch { return false; }
}

function pageCanTune(): boolean {
  if (!browser) return false;
  try { if (new URLSearchParams(window.location.search).get('bp_test') === '1') return true; } catch { /* no location */ }
  return devBuild();
}

/** Posted the way the shell posts bp_ready: to the app's WebView and to the embedding page. */
function post(message: Record<string, unknown>): void {
  if (!browser) return;
  try { (window as any).ReactNativeWebView?.postMessage(JSON.stringify(message)); } catch { /* not in the app */ }
  try { if (window.parent && window.parent !== window) window.parent.postMessage(message, '*'); } catch { /* no embedding page */ }
}

const page = createTuner({
  canTune: pageCanTune,
  search: browser ? window.location.search : '',
  post,
  later: (fn) => { setTimeout(fn, 0); },
});

if (browser) {
  let framed = false;
  try { framed = window.parent !== window; } catch { framed = true; }
  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object' || data.type !== 'bp_tune') return;
    // Only the embedding page (or, in the app's WebView, the app, whose events have no source) tunes the game.
    if (framed ? event.source !== window.parent : event.source && event.source !== window) return;
    page.receive(data);
  });
}

/** Declare the game's tunables, in src/beyondplay.config.ts. Returns an object with one number per key: the declared
 *  value, or the preview's while it is tuning. A malformed entry plays as declared and gets no slider; the validator
 *  names it (GAME_TUNABLES_INVALID). */
export function defineTunables<T extends Record<string, TunableDecl>>(decls: T): Tuned<T> {
  return page.define(decls);
}

/** Whether the host may change the values here: the preview (a dev build) or the checks (?bp_test=1). */
export const canTune = (): boolean => page.canTune();
/** Every value now, by key. */
export const tuneValues = (): Record<string, number> => page.values();
/** Every tunable, as the preview's sliders show them. */
export const tunables = (): TunableInfo[] => page.list();
/** Change values (the host's bp_tune and the URL do; so may a game's own settings). Returns the keys that changed. */
export const setTune = (values: Record<string, unknown>, opts?: { force?: boolean }): string[] => page.set(values, opts);
/** Called when a value changes (the preview's slider). Returns an unsubscribe function. */
export const onTune = (cb: (values: Record<string, number>, changed: string[]) => void): (() => void) => page.onTune(cb);
