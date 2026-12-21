// The game lifecycle (template/src/beyondplay-lifecycle.ts): Preload until what the game declared has loaded or the
// loading timeout gives it a fallback, Ready (bp_ready), a safe opening that no idle first run can end, active play,
// game over and replay; the messages the host reads; the first-play cue's rules; and the end card's best, which comes
// from the platform when the run started, so a game that saves its best late never shows a wrong "New best".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CUE_IDLE_MS, LOADING_TIMEOUT_MS, READY_BY_MS, SAFE_OPENING_MS, bootFromSearch, createLifecycle } from '../../../template/src/beyondplay-lifecycle.ts';

let clock = 0;
const flush = async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); };
async function advance(ms) {
  // Real time and the fake timers move together, in steps no longer than the kit's own tick.
  for (let left = ms; left > 0; left -= 100) {
    const step = Math.min(100, left);
    clock += step;
    vi.advanceTimersByTime(step);
  }
  await flush();
}

function make({ test = false, search = '', best = () => Promise.resolve(undefined) } = {}) {
  const posts = [];
  const warns = [];
  const env = { test, search, now: () => clock, post: (m) => posts.push(m), ready: vi.fn(), best: vi.fn(best), warn: (m) => warns.push(m) };
  const life = createLifecycle(env);
  const types = (type) => posts.filter((m) => m.type === type);
  const phases = () => types('bp_lifecycle').map((m) => m.phase);
  return { life, env, posts, warns, types, phases };
}

/** Loaded, shown, in view: the first run's safe opening. */
async function opened(opts) {
  const h = make(opts);
  h.life.setView(true);
  h.life.firstFrame();
  await flush();
  return h;
}

beforeEach(() => { clock = 1000; vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }); });
afterEach(() => { vi.useRealTimers(); });

describe('the lifecycle: preload and ready', () => {
  it('starts in preload and says so, and is ready only once the first frame is drawn and every need has loaded', async () => {
    const h = make();
    expect(h.life.phase).toBe('preload');
    expect(h.phases()).toEqual(['preload']);
    let loaded;
    h.life.need('avatar', new Promise((r) => { loaded = r; }));
    h.life.setView(true);
    expect(h.life.running()).toBe(false);
    h.life.firstFrame();
    await flush();
    expect(h.life.phase).toBe('preload');
    loaded();
    await flush();
    expect(h.phases()).toEqual(['preload', 'ready', 'opening']);
    expect(h.env.ready).toHaveBeenCalledTimes(1);
    expect(h.life.running()).toBe(true);
    expect(h.life.timedOut).toBe(false);
  });

  it('counts a need declared in the same frame, just after firstFrame()', async () => {
    const h = make();
    h.life.firstFrame();
    let loaded;
    h.life.need('level', new Promise((r) => { loaded = r; }));
    await flush();
    expect(h.life.phase).toBe('preload');
    loaded();
    await flush();
    expect(h.life.phase).toBe('ready');
  });

  it('goes on at the loading timeout with each late need\'s fallback, and keeps the late load from holding play', async () => {
    const h = make();
    const fallback = vi.fn();
    h.life.need('avatar', new Promise(() => {}), fallback);
    h.life.firstFrame();
    await advance(LOADING_TIMEOUT_MS - 200);
    expect(h.life.phase).toBe('preload');
    expect(fallback).not.toHaveBeenCalled();
    await advance(300);
    expect(h.life.phase).toBe('ready');
    expect(h.life.timedOut).toBe(true);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(h.env.ready).toHaveBeenCalledTimes(1);
  });

  it('is Ready 12 s after navigation at the latest, however late the first frame was (the feed lifts its poster at 15 s)', async () => {
    clock = 9000;
    const h = make();
    const fallback = vi.fn();
    h.life.need('avatar', new Promise(() => {}), fallback);
    h.life.firstFrame();
    await advance(READY_BY_MS - 9000 - 200);
    expect(h.life.phase).toBe('preload');
    await advance(300);
    expect(h.life.phase).toBe('ready');
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('gives a failed need its fallback at once and does not wait for the timeout', async () => {
    const h = make();
    const fallback = vi.fn();
    h.life.need('avatar', Promise.reject(new Error('offline')), fallback);
    h.life.firstFrame();
    await flush();
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(h.life.phase).toBe('ready');
    expect(h.life.timedOut).toBe(false);
  });

  it('holds a card that is ready but out of view (the feed\'s pre-boot), and plays once it is in view', async () => {
    const h = make();
    h.life.firstFrame();
    await flush();
    expect(h.life.phase).toBe('ready');
    expect(h.life.running()).toBe(false);
    h.life.setView(true);
    expect(h.life.phase).toBe('opening');
    expect(h.life.running()).toBe(true);
    h.life.setVisible(false);
    expect(h.life.running()).toBe(false);
  });
});

describe('the lifecycle: the safe opening and the run', () => {
  it('opens safe until the first meaningful input, which it reports once per run', async () => {
    const h = await opened();
    expect(h.life.safe()).toBe(true);
    h.life.input();
    expect(h.life.phase).toBe('active');
    expect(h.life.safe()).toBe(false);
    h.life.input();
    expect(h.types('bp_first_input')).toHaveLength(1);
    expect(typeof h.types('bp_first_input')[0].at).toBe('number');
  });

  it('opens safe for 12 s of play with no input, not counting the time the page was hidden', async () => {
    const h = await opened();
    await advance(SAFE_OPENING_MS - 2000);
    h.life.setVisible(false);
    await advance(5000);
    expect(h.life.phase).toBe('opening');
    h.life.setVisible(true);
    await advance(2200);
    expect(h.life.phase).toBe('active');
    expect(h.types('bp_first_input')).toHaveLength(0);
  });

  it('notes a first run that ended inside its safe opening', async () => {
    const h = await opened();
    h.life.over();
    expect(h.life.phase).toBe('over');
    expect(h.life.state().endedInOpening).toBe(true);
    expect(h.warns.length).toBe(1);
  });

  it('plays again from game over: a replay run, its own first input, and one replay for the end card and the game both', async () => {
    const h = await opened();
    h.life.input();
    h.life.over();
    expect(h.life.running()).toBe(false);
    h.life.replay();
    h.life.replay(); // the game's own reset asking for the same run
    expect(h.life.phase).toBe('replay');
    expect(h.life.run).toBe(1);
    expect(h.life.running()).toBe(true);
    expect(h.life.safe()).toBe(false);
    h.life.input();
    expect(h.types('bp_first_input')).toHaveLength(2);
    expect(h.phases()).toEqual(['preload', 'ready', 'opening', 'active', 'over', 'replay']);
    h.life.over();
    h.life.replay();
    expect(h.life.run).toBe(2);
    expect(h.phases().slice(-2)).toEqual(['over', 'replay']);
  });

  it('ignores input, success and game over before Ready', () => {
    const h = make();
    h.life.input();
    h.life.success();
    h.life.over();
    h.life.replay();
    expect(h.life.phase).toBe('preload');
    expect(h.posts.filter((m) => m.type !== 'bp_lifecycle')).toEqual([]);
  });

  it('under ?bp_test=1: always running, no safe opening, so a scripted run plays the same on every load', async () => {
    const h = make({ test: true });
    expect(h.life.running()).toBe(true);
    h.life.firstFrame();
    await flush();
    expect(h.life.phase).toBe('active');
    expect(h.life.safe()).toBe(false);
    expect(h.env.best).not.toHaveBeenCalled();
  });
});

describe('the lifecycle: the first-play cue', () => {
  it('reads the boot context from the URL, and the URL wins over the host\'s later message', async () => {
    expect(bootFromSearch('?bp_first=1&bp_cue=1')).toEqual({ firstPlay: true, cue: true, from: 'url' });
    expect(bootFromSearch('?bp_first=1')).toEqual({ firstPlay: true, cue: false, from: 'url' });
    expect(bootFromSearch('?bp_seed=x')).toEqual({ firstPlay: false, cue: false, from: 'none' });
    const h = await opened({ search: '?bp_first=1' });
    h.life.setBoot({ firstPlay: true, cue: true });
    expect(h.life.cueVisible()).toBe(false);
    const m = await opened();
    m.life.setBoot({ firstPlay: true, cue: true });
    expect(m.life.boot).toEqual({ firstPlay: true, cue: true, from: 'message' });
    expect(m.life.cueVisible()).toBe(true);
  });

  it('shows only on a first play in the cue\'s arm, never in preload or below the fold', async () => {
    const h = make({ search: '?bp_first=1&bp_cue=1' });
    expect(h.life.cueVisible()).toBe(false);
    h.life.firstFrame();
    await flush();
    expect(h.life.phase).toBe('ready');
    expect(h.life.cueVisible()).toBe(false);
    h.life.setView(true);
    expect(h.life.cueVisible()).toBe(true);
    for (const search of ['?bp_first=1', '?bp_cue=1', '']) {
      const other = await opened({ search });
      expect(other.life.cueVisible()).toBe(false);
    }
  });

  it('clears only on the first success, not on input, and returns once after an idle spell', async () => {
    const h = await opened({ search: '?bp_first=1&bp_cue=1' });
    h.life.input();
    expect(h.life.cueVisible()).toBe(true);
    h.life.success();
    expect(h.life.cueVisible()).toBe(false);
    expect(h.types('bp_first_success')).toHaveLength(1);
    await advance(CUE_IDLE_MS - 500);
    h.life.input(); // still playing: the idle spell starts again
    await advance(CUE_IDLE_MS - 500);
    expect(h.life.cueVisible()).toBe(false);
    await advance(800);
    expect(h.life.cueVisible()).toBe(true);
    h.life.input();
    expect(h.life.cueVisible()).toBe(true);
    h.life.success();
    expect(h.life.cueVisible()).toBe(false);
    await advance(CUE_IDLE_MS * 3);
    expect(h.life.cueVisible()).toBe(false);
    expect(h.types('bp_first_success')).toHaveLength(1);
  });

  it('hides at game over and shows again on a replay when the first success has not come', async () => {
    const h = await opened({ search: '?bp_first=1&bp_cue=1' });
    h.life.input();
    h.life.over();
    expect(h.life.cueVisible()).toBe(false);
    h.life.replay();
    expect(h.life.cueVisible()).toBe(true);
  });
});

describe('the lifecycle: the end card\'s best', () => {
  it('compares with the platform\'s best from when the run started, not the best the game passes', async () => {
    const h = await opened({ best: () => Promise.resolve(500) });
    await flush();
    expect(h.life.result(400, { best: 100 })).toEqual({ previousBest: 500, record: false });
    const g = await opened({ best: () => Promise.resolve(500) });
    await flush();
    // A game that saved this run as its best before the card showed passes 900: the platform still knows 500.
    expect(g.life.result(900, { best: 900 })).toEqual({ previousBest: 500, record: true });
  });

  it('falls back to the game\'s own best where the platform does not answer, and counts earlier runs of the visit', async () => {
    const h = await opened({ best: () => Promise.reject(new Error('signed out')) });
    await flush();
    expect(h.life.result(300, { best: 250 })).toEqual({ previousBest: 250, record: true });
    h.life.over();
    h.life.replay();
    await flush();
    // The game passes no best at all now: the first run's 300 is still the one to beat.
    expect(h.life.result(280, {})).toEqual({ previousBest: 300, record: false });
    h.life.over();
    h.life.replay();
    await flush();
    expect(h.life.result(310, {})).toEqual({ previousBest: 300, record: true });
  });

  it('shows no New best on a first run with nothing to beat, and reads the board\'s direction', async () => {
    const h = await opened({ best: () => Promise.resolve(null) });
    await flush();
    expect(h.life.result(120, {})).toEqual({ previousBest: null, record: false });
    h.life.over();
    h.life.replay();
    await flush();
    expect(h.life.result(90, { lowerIsBetter: true })).toEqual({ previousBest: 120, record: true });
  });

  it('keeps one answer per run however often the card renders', async () => {
    const h = await opened({ best: () => Promise.resolve(200) });
    await flush();
    const first = h.life.result(260, {});
    expect(h.life.result(260, {})).toEqual(first);
    expect(first).toEqual({ previousBest: 200, record: true });
  });

  it('drops a platform answer that comes only after the run ended (it may hold that run\'s score)', async () => {
    let answer;
    const h = make({ best: () => new Promise((r) => { answer = r; }) });
    h.life.setView(true);
    h.life.firstFrame();
    await flush();
    h.life.input();
    expect(h.life.result(700, { best: 650 })).toEqual({ previousBest: 650, record: true });
    answer(700);
    await flush();
    h.life.over();
    h.life.replay();
    expect(h.life.result(690, {})).toEqual({ previousBest: 700, record: false });
  });
});
