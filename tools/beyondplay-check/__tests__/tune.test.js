// Tunables (template/src/beyondplay-tune.ts): declared values read through getters; the preview (a dev build) and the
// checks (?bp_test=1) may change them through the URL and the bp_tune message, clamped and stepped; a published build
// never does; the game answers bp_tune with bp_tunables for the preview's sliders.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TUNE_LIMITS, createTuner, parseTuneParam } from '../../../template/src/beyondplay-tune.ts';
import { GAME_TUNABLES } from '../src/limits.js';

const DECLS = {
  speed: { value: 8, min: 5, max: 12, step: 0.5, label: 'Speed', unit: 'm/s' },
  lives: { value: 3, min: 1, max: 5, step: 1, label: 'Lives' },
};

function make({ canTune = true, search = '' } = {}) {
  const posted = [];
  const later = [];
  const tuner = createTuner({ canTune: () => canTune, search, post: (m) => posted.push(m), later: (fn) => later.push(fn) });
  return { tuner, posted, flush: () => { while (later.length) later.shift()(); } };
}

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe('tunables', () => {
  it('a published build plays the declared values, whatever the URL or a message says', () => {
    const { tuner, posted, flush } = make({ canTune: false, search: '?bp_tune=speed:11' });
    const tune = tuner.define(DECLS);
    expect(tune.speed).toBe(8);
    expect(tune.lives).toBe(3);
    tuner.receive({ values: { speed: 6 } });
    expect(tuner.set({ speed: 6 })).toEqual([]);
    flush();
    expect(tune.speed).toBe(8);
    expect(posted).toEqual([]);
    expect(globalThis.__bpTunables).toEqual(DECLS);
    // A game's own settings screen may still set one on purpose.
    expect(tuner.set({ lives: 4 }, { force: true })).toEqual(['lives']);
    expect(tune.lives).toBe(4);
  });

  it('the preview reads the URL at boot, clamps and steps it, and announces the sliders once declared', () => {
    const { tuner, posted, flush } = make({ search: '?bp_tune=speed:11.3,lives:9,nope:1' });
    const tune = tuner.define(DECLS);
    expect(tune.speed).toBe(11.5);
    expect(tune.lives).toBe(5);
    expect(posted).toEqual([]);
    flush();
    expect(posted).toEqual([{
      type: 'bp_tunables',
      tunables: [
        { key: 'speed', value: 11.5, default: 8, min: 5, max: 12, step: 0.5, label: 'Speed', unit: 'm/s' },
        { key: 'lives', value: 5, default: 3, min: 1, max: 5, step: 1, label: 'Lives' },
      ],
      values: { speed: 11.5, lives: 5 },
    }]);
  });

  it('bp_tune changes values live, tells onTune, and is answered with bp_tunables; a question changes nothing', () => {
    const { tuner, posted } = make();
    const tune = tuner.define(DECLS);
    const seen = [];
    const off = tuner.onTune((values, changed) => seen.push({ values, changed }));
    tuner.receive({ values: { speed: '9', lives: 2, other: 4 } });
    expect(tune.speed).toBe(9);
    expect(tune.lives).toBe(2);
    expect(seen).toEqual([{ values: { speed: 9, lives: 2 }, changed: ['speed', 'lives'] }]);
    expect(posted.at(-1)).toMatchObject({ type: 'bp_tunables', values: { speed: 9, lives: 2 } });
    tuner.receive({});
    expect(posted.at(-1)).toMatchObject({ type: 'bp_tunables', values: { speed: 9, lives: 2 } });
    expect(seen).toHaveLength(1);
    off();
    tuner.receive({ values: { speed: 5 } });
    expect(tune.speed).toBe(5);
    expect(seen).toHaveLength(1);
  });

  it('keeps a malformed entry at its declared value, with no slider', () => {
    const { tuner } = make();
    const tune = tuner.define({ Bad: { value: 2, min: 1, max: 3 }, upside: { value: 2, min: 3, max: 1 }, fine: { value: 0.5, min: 0, max: 1 } });
    expect(tuner.list().map((t) => t.key)).toEqual(['fine']);
    expect(tuner.list()[0].step).toBe(0.01); // a hundredth of the range by default
    tuner.receive({ values: { Bad: 3, upside: 3, fine: 0.333 } });
    expect(tune.Bad).toBe(2);
    expect(tune.upside).toBe(2);
    expect(tune.fine).toBe(0.33);
  });

  it('parses the URL form', () => {
    expect(parseTuneParam('speed:10,lives:2')).toEqual({ speed: 10, lives: 2 });
    expect(parseTuneParam('speed:,x:1,Bad:2,ok:nope')).toEqual({ x: 1 });
    expect(parseTuneParam(null)).toEqual({});
  });

  it('on the page, only the embedding page tunes it, and only under the checks or in the preview', async () => {
    const listeners = [];
    const parent = { posted: [], postMessage(m) { this.posted.push(m); } };
    vi.stubGlobal('window', { location: { search: '?bp_test=1' }, parent, addEventListener: (t, fn) => { if (t === 'message') listeners.push(fn); } });
    vi.stubGlobal('document', {});
    vi.resetModules();
    const mod = await import('../../../template/src/beyondplay-tune.ts');
    const tune = mod.defineTunables(DECLS);
    const send = (data, source) => { for (const fn of listeners) fn({ data, source }); };
    send({ type: 'bp_tune', values: { speed: 10 } }, { postMessage() {} }); // another frame
    expect(tune.speed).toBe(8);
    send({ type: 'bp_tune', values: { speed: 10 } }, parent);
    expect(tune.speed).toBe(10);
    expect(parent.posted.at(-1)).toMatchObject({ type: 'bp_tunables', values: { speed: 10, lives: 3 } });
    expect(mod.tuneValues()).toEqual({ speed: 10, lives: 3 });
  });

  it('agrees with the validator on the limits', () => {
    expect(TUNE_LIMITS).toEqual({ maxTunables: GAME_TUNABLES.maxTunables, keyPattern: GAME_TUNABLES.keyPattern, maxLabel: GAME_TUNABLES.maxLabel, maxUnit: GAME_TUNABLES.maxUnit });
  });
});
