// The template's save helper (template/src/beyondplay-save.ts): the platform's save and the device copy, which wins on
// load, and when the platform is written. Above all: never more progress replaced with less. A page that could not read
// the platform's save writes nothing to it, and a copy it started from nothing never replaces a save the platform has.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'bp-save';
const T0 = Date.parse('2026-11-30T10:00:00.000Z');
const at = (ms) => new Date(ms).toISOString();

// The device's storage and the host's bridge, shared by every "page" (a fresh import of the module).
const h = vi.hoisted(() => ({ storage: new Map(), caps: [], gets: [], sets: [], getAnswer: null, setAnswer: null }));

globalThis.window = {
  localStorage: {
    getItem: (k) => (h.storage.has(k) ? h.storage.get(k) : null),
    setItem: (k, v) => { h.storage.set(k, String(v)); },
  },
  BeyondPlay: {
    get capabilities() { return h.caps; },
    onCapabilities: () => () => {},
    request: vi.fn(async (name, params) => {
      if (name !== 'player.save') throw Object.assign(new Error('unsupported'), { code: 'unsupported' });
      if (params.op === 'get') {
        h.gets.push(params);
        const a = h.getAnswer;
        if (a instanceof Error) throw a;
        return a;
      }
      h.sets.push(params.data);
      return h.setAnswer ?? { ok: true, updatedAt: at(Date.now()) };
    }),
  },
};

/** A new page of the game: the helper's module afresh, the device and the platform as they are. */
async function page() {
  vi.resetModules();
  return import('../../../template/src/beyondplay-save.ts');
}
const device = () => JSON.parse(h.storage.get(KEY) ?? 'null');
const offline = () => Object.assign(new Error('the host did not answer'), { code: 'unavailable', reason: 'timeout' });
const remote = (data, ms) => ({ data, updatedAt: at(ms) });
const settle = () => vi.advanceTimersByTimeAsync(6000);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  h.storage.clear();
  h.caps = ['capabilities', 'host', 'player.save'];
  h.gets = [];
  h.sets = [];
  h.getAnswer = null;
  h.setAnswer = null;
});
afterEach(() => { vi.useRealTimers(); });

describe('loadSave and writeSave', () => {
  it('reads the platform save, keeps a copy on the device, and sends changes up within five seconds', async () => {
    h.getAnswer = remote({ gems: 40 }, T0 - 60_000);
    const { loadSave, writeSave } = await page();
    expect(await loadSave({ gems: 0, unlocked: [] })).toEqual({ gems: 40, unlocked: [] });
    expect(device()).toEqual({ data: { gems: 40 }, at: T0 - 60_000 });
    writeSave({ gems: 41 });
    await settle();
    expect(h.sets).toEqual([{ gems: 41 }]);
  });

  it('a device copy ahead of the platform wins and is sent up, as before', async () => {
    h.storage.set(KEY, JSON.stringify({ data: { gems: 50 }, at: T0 - 1_000 }));
    h.getAnswer = remote({ gems: 40 }, T0 - 60_000);
    const { loadSave } = await page();
    expect(await loadSave({ gems: 0 })).toEqual({ gems: 50 });
    await settle();
    expect(h.sets).toEqual([{ gems: 50 }]);
  });
});

describe('never more progress replaced with less', () => {
  it('a read that fails: the game starts from the fallback, and nothing it saves goes up in that page', async () => {
    h.getAnswer = offline();
    const { loadSave, writeSave, flushSave } = await page();
    expect(await loadSave({ gems: 0 })).toEqual({ gems: 0 });
    writeSave({ gems: 3 });
    flushSave();
    await settle();
    expect(h.sets).toEqual([]);
    expect(device()).toMatchObject({ data: { gems: 3 }, blind: true });
  });

  it('the next page reads the platform save: it wins over that copy, however new the copy is', async () => {
    h.getAnswer = offline();
    let save = await page();
    await save.loadSave({ gems: 0 });
    save.writeSave({ gems: 3 });
    vi.setSystemTime(T0 + 3_600_000);
    h.getAnswer = remote({ gems: 900 }, T0 - 86_400_000);
    save = await page();
    expect(await save.loadSave({ gems: 0 })).toEqual({ gems: 900 });
    expect(device()).toEqual({ data: { gems: 900 }, at: T0 - 86_400_000 });
    await settle();
    expect(h.sets).toEqual([]);
  });

  it('where the platform has no save, that copy becomes the save, and is no longer marked', async () => {
    h.getAnswer = offline();
    let save = await page();
    await save.loadSave({ gems: 0 });
    save.writeSave({ gems: 3 });
    h.getAnswer = { data: null, updatedAt: null };
    save = await page();
    expect(await save.loadSave({ gems: 0 })).toEqual({ gems: 3 });
    await settle();
    expect(h.sets).toEqual([{ gems: 3 }]);
    expect(device().blind).toBeUndefined();
  });

  it('a read that fails over a copy the device already had: play goes on from it, unmarked, sent up next time', async () => {
    h.storage.set(KEY, JSON.stringify({ data: { gems: 40 }, at: T0 - 60_000 }));
    h.getAnswer = offline();
    let save = await page();
    expect(await save.loadSave({ gems: 0 })).toEqual({ gems: 40 });
    save.writeSave({ gems: 45 });
    await settle();
    expect(h.sets).toEqual([]);
    expect(device()).toEqual({ data: { gems: 45 }, at: T0 });
    h.getAnswer = remote({ gems: 40 }, T0 - 60_000);
    save = await page();
    expect(await save.loadSave({ gems: 0 })).toEqual({ gems: 45 });
    await settle();
    expect(h.sets).toEqual([{ gems: 45 }]);
  });

  it('signed out (the host answers null): nothing goes up, and a fresh start never replaces the account save later', async () => {
    h.getAnswer = null;
    let save = await page();
    expect(await save.loadSave({ gems: 0 })).toEqual({ gems: 0 });
    save.writeSave({ gems: 2 });
    await settle();
    expect(h.sets).toEqual([]);
    vi.setSystemTime(T0 + 60_000);
    h.getAnswer = remote({ gems: 900 }, T0 - 86_400_000);
    save = await page();
    expect(await save.loadSave({ gems: 0 })).toEqual({ gems: 900 });
  });

  it('a host that says hello late: the page never read, so its writes stay on the device', async () => {
    h.caps = [];
    const { loadSave, writeSave } = await page();
    const loaded = loadSave({ gems: 0 });
    await vi.advanceTimersByTimeAsync(1500);
    expect(await loaded).toEqual({ gems: 0 });
    h.caps = ['capabilities', 'host', 'player.save'];
    writeSave({ gems: 1 });
    await settle();
    expect(h.sets).toEqual([]);
    expect(h.gets).toEqual([]);
  });

  it('a write before loadSave in the same page counts as a fresh start: the platform save still wins', async () => {
    h.getAnswer = remote({ gems: 900 }, T0 - 86_400_000);
    const { loadSave, writeSave } = await page();
    writeSave({ gems: 0 });
    expect(await loadSave({ gems: 0 })).toEqual({ gems: 900 });
    await settle();
    expect(h.sets).toEqual([]);
  });

  it('a device copy from before this change (no mark) keeps the old rule: the newer wins', async () => {
    h.storage.set(KEY, JSON.stringify({ data: { gems: 12 }, at: T0 - 1_000 }));
    h.getAnswer = remote({ gems: 900 }, T0 - 86_400_000);
    const { loadSave } = await page();
    expect(await loadSave({ gems: 0 })).toEqual({ gems: 12 });
  });
});
