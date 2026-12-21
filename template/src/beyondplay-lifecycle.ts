// The BeyondPlay game lifecycle: one way for every game to load, start, play, end and play again, so the feed, the
// game page and the app can count on what a game is doing (the platform's first-play funnel reads it).
//
//   Preload -> Ready -> Safe opening -> Active play -> Game over -> Replay -> Game over -> Replay ...
//
//   import { lifecycle, registerTestHook } from './beyondplay-lifecycle';
//
//   lifecycle.need('avatar', hero.loadCharacter(), () => hero.showFallback()); // what the first screen waits for
//   lifecycle.firstFrame();                  // in the first frame, after the first real draw (it says bp_ready later)
//   if (lifecycle.running()) engine.step();  // the loop: nothing scores, hurts or ticks before Ready, or while hidden
//   lifecycle.input();                       // a meaningful input: a tap on the play, a swipe, a move key
//   lifecycle.success();                     // the first thing that went right: a coin, a tower built, a target hit
//   if (lifecycle.safe()) forgive();         // the first run's safe opening: nothing may end the run yet
//   // lifecycle.over() and lifecycle.replay(): the kit's EndCard, Play again and the host's bp_play_again call them.
//
// Why it exists: a game used to be "ready" on its first frame, so a run scored and its clock ran while the hero was
// still a grey capsule, and a feed card nobody had touched could reach game over before anyone saw it. The phases:
//
// - Preload, from boot until what the game declared with need() has loaded (the hero, the player's avatar, the
//   first screen's assets), or until the loading timeout (8 s after the first frame by default). The scene draws; the
//   HUD kit shows its own small loading mark over it (never a title or a loading screen). On the timeout, each need
//   still loading gets its fallback (the kit's neutral avatar, src/beyondplay-avatar.ts fallbackAvatar), so a slow
//   avatar never blocks play; it still swaps in when it arrives. Ready comes 12 s after navigation at the latest,
//   well inside the 15 s after which the feed lifts its poster anyway.
// - Ready: the moment play can begin. The kit sends bp_ready here (window.BeyondPlay.ready()), so the feed lifts its
//   poster on a game that is really there. A feed card pre-booted below the fold stays Ready, frozen, until it is in
//   view: the pre-boot hold lives here now, with the same rule as before (40% in view, or 1.5 s when the page is
//   on its own).
// - Safe opening: the first run of every load (a first play of the game or not), from Ready in view until the first
//   meaningful input or 12 s of play, whichever comes first. The world keeps moving; the game forgives (no damage, no loss), so a first play never ends
//   before the player has done anything. safe() is true for it.
// - Active play: the first run after its safe opening.
// - Game over: the end card is up. The loop stops stepping.
// - Replay: every run after the first (it starts with the player's own Play again, so it needs no safe opening).
//
// Progress stops while the page is hidden, and while a framed card is scrolled fully out of view; running() says
// so. Under ?bp_test=1 the checks step the engine through the test hook: running() is always true there and there is
// no safe opening, so a scripted run plays the same on every load.
//
// The host learns each change, posted to the embedding page and to the app's WebView the same way bp_ready is:
//   { type: 'bp_lifecycle', phase, at }   once per phase change (at: ms since the page's time origin)
//   { type: 'bp_first_input', at }        the first meaningful input of each run
//   { type: 'bp_first_success', at }      the first successful interaction of the load (it clears the first-play cue)
// <html> carries data-bp-phase and data-bp-kit too, so a check that cannot read messages can still see the phase.
//
// The boot context: the host says when this is the player's first play of the game (bp_first=1, per account, per
// device for a guest) and when the player is in the first-play cue's arm of the experiment (bp_cue=1), in the frame's
// URL, or later in a { type: 'bp_boot', firstPlay, cue } message; the URL wins. The HUD kit's FirstPlayCue reads it.
//
// The end card's best: the kit asks the platform for the player's best (player.stats) when each run starts, so the
// end card compares a run with what the board held before it, never with a best the game saved late (result()).
//
// PLATFORM-OWNED. Do not edit: the validator compares this file with the template.
import { BP_KIT_VERSION } from './beyondplay-kit';
import { request } from './beyondplay-platform';

export type Phase = 'preload' | 'ready' | 'opening' | 'active' | 'over' | 'replay';
/** The phases a run is played in: the loop steps, input counts, the cue may show. */
export const PLAY_PHASES: ReadonlyArray<Phase> = ['opening', 'active', 'replay'];

/** How long play waits for what the game declared, after the first frame, before it goes on with the fallbacks. */
export const LOADING_TIMEOUT_MS = 8000;
/** Ready never comes later than this after the page's navigation began, however late the first frame was: the feed
 *  keeps a lifecycle game's poster up until bp_ready, and lifts it anyway at 15 s. */
export const READY_BY_MS = 12000;
/** The first run's safe opening: no loss before the first meaningful input or this much play, whichever is first.
 *  The idle smoke (scripts/smoke-idle.mjs) checks the same 12 s. */
export const SAFE_OPENING_MS = 12000;
/** How long without input, after the first success, before the first-play cue comes back (once). */
export const CUE_IDLE_MS = 8000;
/** A page on its own (no embedding feed) starts this long after load even if no view report comes. */
const ON_ITS_OWN_MS = 1500;
/** A replay asked for again this soon, before any input, is the same Play again (the end card and the game both). */
const SAME_REPLAY_MS = 800;
/** How often the kit looks at the clock while it has something to time (the safe opening, the cue's idle return). */
const TICK_MS = 200;

/** What the host said about this play. */
export interface BootContext {
  /** The player's first play of this game. */
  firstPlay: boolean;
  /** The player is in the first-play cue's arm (absent: the control arm, no cue). */
  cue: boolean;
  /** Where it came from: the frame's URL, the host's bp_boot message, or nowhere yet. */
  from: 'url' | 'message' | 'none';
}

/** What the end card shows about a run: the best before it, and whether the run beat it. */
export interface RunResult {
  previousBest: number | null;
  record: boolean;
}

/** A snapshot for the checks (the test hook's lifecycle(), and data the instrumented checks read). */
export interface LifecycleState {
  kit: number;
  phase: Phase;
  history: Array<{ phase: Phase; at: number }>;
  run: number;
  running: boolean;
  safe: boolean;
  live: boolean;
  timedOut: boolean;
  boot: BootContext;
  cue: boolean;
  firstInputAt: number | null;
  firstSuccessAt: number | null;
  endedInOpening: boolean;
  needs: Array<{ name: string; settled: boolean }>;
}

export interface LifecycleOptions {
  /** Loading timeout after the first frame (default 8000 ms). */
  timeoutMs?: number;
  /** The safe opening (default 12000 ms). */
  graceMs?: number;
  /** Idle time before the first-play cue returns once (default 8000 ms). */
  idleCueMs?: number;
}

/** Where the lifecycle runs: the page by default; the kit's own tests pass a fake one. */
export interface LifecycleEnv {
  test: boolean;
  search: string;
  now: () => number;
  post: (message: Record<string, unknown>) => void;
  /** Tell the shell the game is ready (window.BeyondPlay.ready(), which posts bp_ready). */
  ready: () => void;
  /** The player's best in this game from the platform: a number, null (no best yet), or undefined (no answer). */
  best: () => Promise<number | null | undefined>;
  setAttribute?: (name: string, value: string) => void;
  warn?: (message: string) => void;
  /** The first frame was reported (the page wraps the shell's ready() here, in case it had not yet). */
  drawn?: () => void;
}

export interface Lifecycle {
  /** The phase now. */
  readonly phase: Phase;
  /** What the host said about this play (first play, the cue's arm). */
  readonly boot: BootContext;
  /** True once Ready came from the loading timeout: something the game declared got its fallback. */
  readonly timedOut: boolean;
  /** The run now: 0 for the first, one more on each replay. */
  readonly run: number;
  /** Bumped on every change; the HUD kit re-renders on it. */
  readonly version: number;
  /** Change the timings (before the first frame). */
  configure(opts: LifecycleOptions): void;
  /** Something the first screen waits for. `fallback` runs if it fails, or is still loading at the timeout. */
  need(name: string, what: Promise<unknown> | (() => Promise<unknown>), fallback?: () => void): Promise<void>;
  /** The first real frame is drawn: loading may end now. Call it once, where BeyondPlay.ready() used to be. */
  firstFrame(): void;
  /** Whether the simulation may step and input may act: Ready, in view, a run in play (always under ?bp_test=1). */
  running(): boolean;
  /** Whether the page is in view and visible (always under ?bp_test=1). */
  live(): boolean;
  /** The first run's safe opening: the game forgives and nothing ends the run. */
  safe(): boolean;
  /** A meaningful input (not a scroll, not the sound button). */
  input(): void;
  /** A successful interaction: the first one clears the first-play cue. */
  success(): void;
  /** The run ended (the kit's EndCard calls it when it shows). */
  over(): void;
  /** A new run after game over (the end card's Play again and the host's bp_play_again call it). */
  replay(): void;
  /** Whether the first-play cue shows now. */
  cueVisible(): boolean;
  /** The end card's comparison for this run's score: the best before the run, and whether the run beat it. */
  result(score: number, opts?: { best?: number | null; lowerIsBetter?: boolean }): RunResult;
  /** The host's boot context arrived after the URL (the bp_boot message). */
  setBoot(context: { firstPlay?: unknown; cue?: unknown }): void;
  /** The page came into view or left it; the page was shown or hidden. */
  setView(inView: boolean): void;
  setVisible(visible: boolean): void;
  /** Called on every change; returns an unsubscribe function. */
  on(cb: () => void): () => void;
  state(): LifecycleState;
}

const isPlay = (p: Phase) => PLAY_PHASES.includes(p);
const better = (a: number | null, b: number | null, lowerIsBetter: boolean): number | null => {
  if (a === null) return b;
  if (b === null) return a;
  return lowerIsBetter ? Math.min(a, b) : Math.max(a, b);
};

/** The boot context in a URL query: present when either parameter is there (then the URL decides both). */
export function bootFromSearch(search: string): BootContext {
  const q = new URLSearchParams(search);
  if (!q.has('bp_first') && !q.has('bp_cue')) return { firstPlay: false, cue: false, from: 'none' };
  return { firstPlay: q.get('bp_first') === '1', cue: q.get('bp_cue') === '1', from: 'url' };
}

/** A lifecycle over an environment. The game uses the one below (`lifecycle`); the kit's tests make their own. */
export function createLifecycle(env: LifecycleEnv): Lifecycle {
  let timeoutMs = LOADING_TIMEOUT_MS;
  let graceMs = SAFE_OPENING_MS;
  let idleCueMs = CUE_IDLE_MS;

  let phase: Phase = 'preload';
  const history: Array<{ phase: Phase; at: number }> = [];
  const needs: Array<{ name: string; settled: boolean; fallback?: () => void }> = [];
  let boot = bootFromSearch(env.search);
  let drawn = false;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inView = env.test;
  let visible = true;
  let run = 0;
  let runStartedAt = 0;
  let runInput = false;
  let firstInputAt: number | null = null;
  let firstSuccessAt: number | null = null;
  let endedInOpening = false;
  let openingMs = 0;     // play time in the safe opening, counted only while live
  let idleMs = 0;        // play time since the last input, counted only while live
  let cueReturn: 'unused' | 'showing' | 'used' = 'unused';
  let ticker: ReturnType<typeof setInterval> | null = null;
  let lastTick = 0;
  let version = 0;
  const listeners = new Set<() => void>();
  // The end card's bests: the platform's when each run started (answered before the run ended), and each run's score.
  const platformBest = new Map<number, number | null>();
  const scores = new Map<number, number>();
  const results = new Map<number, number | null>();

  const notify = () => {
    version += 1;
    for (const cb of [...listeners]) { try { cb(); } catch { /* a listener must not break the lifecycle */ } }
  };
  const at = () => Math.round(env.now());
  const live = () => env.test || (inView && visible);
  const cueArm = () => boot.firstPlay && boot.cue;

  const setPhase = (next: Phase) => {
    if (next === phase) return;
    phase = next;
    const when = at();
    history.push({ phase, at: when });
    env.setAttribute?.('data-bp-phase', phase);
    env.post({ type: 'bp_lifecycle', phase, at: when });
    timing();
    notify();
  };

  const askBest = (forRun: number) => {
    if (env.test) return; // the checks have no host to answer
    env.best().then((best) => {
      // An answer that comes after the run ended may already hold that run's score: the end card cannot use it.
      if (best !== undefined && !scores.has(forRun)) platformBest.set(forRun, best);
    }).catch(() => { /* signed out, or no host: the end card falls back to the game's own best */ });
  };

  const startRun = (next: Phase) => {
    runStartedAt = env.now();
    runInput = false;
    idleMs = 0;
    setPhase(next);
    askBest(run);
  };

  const advance = () => {
    if (phase === 'ready' && live()) {
      openingMs = 0;
      // The checks play scripted runs: no safe opening there, so a run replays the same on every load.
      setPhase(env.test ? 'active' : 'opening');
    }
  };

  const becomeReady = () => {
    if (phase !== 'preload') return;
    if (timer) { clearTimeout(timer); timer = null; }
    runStartedAt = env.now();
    setPhase('ready');
    try { env.ready(); } catch { /* no shell: nothing to tell */ }
    askBest(0);
    advance();
  };

  const checkNeeds = () => {
    if (phase === 'preload' && drawn && needs.every((n) => n.settled)) becomeReady();
  };

  const tick = () => {
    const now = env.now();
    const dt = Math.min(1000, Math.max(0, now - lastTick)); // a throttled timer never counts a long gap as play
    lastTick = now;
    if (!live()) return;
    if (phase === 'opening') {
      openingMs += dt;
      if (openingMs >= graceMs) setPhase('active');
    }
    if (isPlay(phase) && cueArm() && firstSuccessAt !== null && cueReturn === 'unused') {
      idleMs += dt;
      if (idleMs >= idleCueMs) { cueReturn = 'showing'; notify(); }
    }
    timing();
  };

  // The clock runs only while there is something to time.
  function timing() {
    const wanted = phase === 'opening' || (cueArm() && cueReturn === 'unused' && firstSuccessAt !== null && isPlay(phase));
    if (wanted && !ticker) { lastTick = env.now(); ticker = setInterval(tick, TICK_MS); }
    if (!wanted && ticker) { clearInterval(ticker); ticker = null; }
  }

  history.push({ phase, at: at() });
  env.setAttribute?.('data-bp-kit', String(BP_KIT_VERSION));
  env.setAttribute?.('data-bp-phase', phase);
  env.post({ type: 'bp_lifecycle', phase, at: at() });

  const api: Lifecycle = {
    get phase() { return phase; },
    get boot() { return { ...boot }; },
    get timedOut() { return timedOut; },
    get run() { return run; },
    get version() { return version; },

    configure(opts) {
      if (typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0) timeoutMs = opts.timeoutMs;
      if (typeof opts.graceMs === 'number' && opts.graceMs >= 0) graceMs = opts.graceMs;
      if (typeof opts.idleCueMs === 'number' && opts.idleCueMs > 0) idleCueMs = opts.idleCueMs;
    },

    need(name, what, fallback) {
      let promise: Promise<unknown>;
      try { promise = Promise.resolve(typeof what === 'function' ? what() : what); } catch (e) { promise = Promise.reject(e); }
      // Declared after Ready: it no longer holds play, but a failure still gets its fallback.
      if (phase !== 'preload') return promise.then(() => undefined, () => { fallback?.(); });
      const entry = { name, settled: false, fallback };
      needs.push(entry);
      return promise.then(
        () => { entry.settled = true; checkNeeds(); },
        () => { entry.settled = true; if (phase === 'preload') fallback?.(); checkNeeds(); },
      );
    },

    firstFrame() {
      if (drawn) return;
      drawn = true;
      env.drawn?.();
      const wait = Math.max(0, Math.min(timeoutMs, READY_BY_MS - env.now()));
      timer = setTimeout(() => {
        if (phase !== 'preload') return;
        timedOut = true;
        for (const n of needs) if (!n.settled) { try { n.fallback?.(); } catch { /* a fallback must not hold play */ } }
        becomeReady();
      }, wait);
      // Needs declared in the same frame, just after this call, still count.
      void Promise.resolve().then(checkNeeds);
    },

    running: () => env.test || (live() && isPlay(phase)),
    live,
    safe: () => !env.test && phase === 'opening',

    input() {
      if (!isPlay(phase)) return;
      idleMs = 0;
      let changed = false;
      if (!runInput) {
        runInput = true;
        const when = at();
        if (firstInputAt === null) firstInputAt = when;
        env.post({ type: 'bp_first_input', at: when });
        changed = true;
      }
      if (phase === 'opening') setPhase('active');
      else if (changed) notify();
    },

    success() {
      if (!isPlay(phase)) return;
      if (firstSuccessAt === null) {
        firstSuccessAt = at();
        idleMs = 0;
        env.post({ type: 'bp_first_success', at: firstSuccessAt });
        timing();
        notify();
      } else if (cueReturn === 'showing') {
        cueReturn = 'used';
        timing();
        notify();
      }
    },

    over() {
      if (!isPlay(phase)) return;
      if (phase === 'opening' && !env.test) {
        endedInOpening = true;
        env.warn?.('beyondplay-lifecycle: the first run ended in its safe opening, before any input was reported; forgive the player while lifecycle.safe() is true.');
      }
      if (cueReturn === 'showing') cueReturn = 'used';
      setPhase('over');
    },

    replay() {
      if (phase === 'preload' || phase === 'ready') return;
      // The end card's Play again and a game's own reset may both ask for the same new run.
      if (phase === 'replay' && !runInput && env.now() - runStartedAt < SAME_REPLAY_MS) return;
      run += 1;
      if (phase === 'replay') { runStartedAt = env.now(); runInput = false; idleMs = 0; askBest(run); notify(); return; }
      startRun('replay');
    },

    cueVisible() {
      if (!cueArm() || !live() || !isPlay(phase)) return false;
      return firstSuccessAt === null || cueReturn === 'showing';
    },

    result(score, opts = {}) {
      const lowerIsBetter = opts.lowerIsBetter === true;
      if (!results.has(run)) {
        // The platform's best when the run started, else the game's own; then every earlier run of this load.
        let base: number | null = platformBest.has(run) ? platformBest.get(run)! : (typeof opts.best === 'number' && Number.isFinite(opts.best) ? opts.best : null);
        for (const [r, s] of scores) if (r < run) base = better(base, s, lowerIsBetter);
        results.set(run, base);
      }
      if (Number.isFinite(score)) scores.set(run, score);
      const previousBest = results.get(run) ?? null;
      return { previousBest, record: previousBest !== null && Number.isFinite(score) && (lowerIsBetter ? score < previousBest : score > previousBest) };
    },

    setBoot(context) {
      if (boot.from === 'url') return; // the URL wins at boot
      boot = { firstPlay: context.firstPlay === true, cue: context.cue === true, from: 'message' };
      timing();
      notify();
    },

    setView(next) {
      if (env.test || next === inView) return;
      inView = next;
      lastTick = env.now();
      advance();
      notify();
    },

    setVisible(next) {
      if (next === visible) return;
      visible = next;
      lastTick = env.now();
      advance();
      notify();
    },

    on(cb) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },

    state() {
      return {
        kit: BP_KIT_VERSION, phase, history: history.slice(), run, running: api.running(), safe: api.safe(), live: live(), timedOut,
        boot: { ...boot }, cue: api.cueVisible(), firstInputAt, firstSuccessAt, endedInOpening,
        needs: needs.map((n) => ({ name: n.name, settled: n.settled })),
      };
    },
  };
  return api;
}

// ---------------------------------------------------------------- the page's lifecycle

const browser = typeof window !== 'undefined' && typeof document !== 'undefined';

/** Posted the way the shell posts bp_ready: to the app's WebView and to the embedding page. */
function post(message: Record<string, unknown>): void {
  if (!browser) return;
  try { (window as any).ReactNativeWebView?.postMessage(JSON.stringify(message)); } catch { /* not in the app */ }
  try { if (window.parent && window.parent !== window) window.parent.postMessage(message, '*'); } catch { /* no embedding page */ }
}

function onItsOwn(): boolean {
  try { return window.self === window.top; } catch { return false; }
}

// The shell's ready(), kept aside: the kit calls it at Ready. A game's own BeyondPlay.ready() call (a shell written
// before the lifecycle, or one that still calls it) is taken as its first frame, so bp_ready never comes before what
// the game waits for, and an older game whose kit files were upgraded gets the lifecycle with no change to its code.
let shellReady: (() => void) | null = null;
function takeShellReady(): void {
  const bp = browser ? (window as any).BeyondPlay : undefined;
  if (!bp || typeof bp.ready !== 'function' || bp.__bpLifecycle) return;
  try {
    shellReady = bp.ready.bind(bp);
    bp.ready = () => lifecycle.firstFrame();
    bp.__bpLifecycle = true;
  } catch { shellReady = null; /* a shell that cannot be wrapped: the kit calls its ready() at Ready as it is */ }
}

/** The game's lifecycle. One per page. */
export const lifecycle: Lifecycle = createLifecycle({
  test: browser && new URLSearchParams(window.location.search).get('bp_test') === '1',
  search: browser ? window.location.search : '',
  now: () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  post,
  ready: () => {
    takeShellReady();
    if (shellReady) shellReady();
    else if (!(window as any).BeyondPlay?.__bpLifecycle) (window as any).BeyondPlay?.ready?.();
  },
  best: async () => {
    const stats = await request('player.stats');
    if (!stats || typeof stats !== 'object') return undefined; // signed out: no board to compare with
    return typeof stats.best === 'number' && Number.isFinite(stats.best) ? stats.best : null;
  },
  setAttribute: (name, value) => { if (browser) document.documentElement.setAttribute(name, value); },
  warn: (message) => { console.warn(message); },
  drawn: () => takeShellReady(),
});

if (browser) {
  // window.BeyondPlay is installed by src/main.tsx just after the modules load: wrap its ready() then.
  void Promise.resolve().then(takeShellReady);
  // The pre-boot hold: the feed boots neighbour cards early, below the fold. A framed card plays once 40% of it is in
  // view and stops when it has left the view entirely; a page on its own plays at once (or after 1.5 s at the latest).
  const own = onItsOwn();
  try {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting && e.intersectionRatio >= 0.4) lifecycle.setView(true);
        else if (!e.isIntersecting && !own) lifecycle.setView(false);
      }
    }, { threshold: [0, 0.4, 1] });
    io.observe(document.documentElement);
  } catch {
    lifecycle.setView(true);
  }
  if (own) setTimeout(() => lifecycle.setView(true), ON_ITS_OWN_MS);
  lifecycle.setVisible(document.visibilityState !== 'hidden');
  document.addEventListener('visibilitychange', () => lifecycle.setVisible(document.visibilityState !== 'hidden'));
  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    // The host's Play again starts a new run (the game's own play_again handler resets it).
    if (data.type === 'bp_play_again') lifecycle.replay();
    // The boot context, when the host could not put it in the URL. Only the embedding page may send it.
    if (data.type === 'bp_boot' && event.source === window.parent && window.parent !== window) lifecycle.setBoot(data);
  });
}

// ---------------------------------------------------------------- the test hook

/** What a game hands the checks under ?bp_test=1 (contract section 6). */
export interface TestHook {
  /** Advance n fixed steps, synchronously. */
  tick(n: number): void;
  /** At least { phase, score, hash }: phase 'playing' during a run and 'gameover' after it. */
  state(): { phase: string; score: number; hash?: number | string; [key: string]: unknown };
  /** A fresh run, as Play again starts it. */
  reset(): void;
  /** Show this score in the run as the HUD draws it (the checks force 99,999 to look for overlap on a phone). */
  setScore?(score: number): void;
  /** End the run now, as a loss would: the end card shows (the checks press Enter on it). */
  endRun?(): void;
  /** Draw calls and triangles of the last frame (a three.js game). */
  perf?(): { calls: number; triangles: number };
  /** The game's input verbs, scheduled at exact steps: tapAtStep(step), moveAtStep(step, x, y). */
  [verb: string]: unknown;
}

/** Whether the page runs under the checks (?bp_test=1). */
export function isTestMode(): boolean {
  return browser && new URLSearchParams(window.location.search).get('bp_test') === '1';
}

/** Expose the game's test hook as window.__bpTest under ?bp_test=1, with the kit's own reading of the lifecycle
 *  beside it (kit, lifecycle()). Does nothing in play. Returns whether it registered. */
export function registerTestHook(hook: TestHook): boolean {
  if (!isTestMode()) return false;
  (window as any).__bpTest = { ...hook, kit: BP_KIT_VERSION, lifecycle: () => lifecycle.state() };
  return true;
}
