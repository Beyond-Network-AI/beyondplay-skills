import { useEffect, useRef, useState } from 'react';
import { BAR_STEPS, BARS, BEATS_PER_BAR, DanceGame, DT, MISS, PERFECT, multiplier } from './game';
import { DanceScene } from './scene';
import { challenge, display } from './beyondplay.config';
import { getMatch } from './beyondplay-kit';
import { haptic } from './haptics';
import { can, onCapabilities, request } from './beyondplay-platform';
import { Callout, CUES, EndCard, FirstPlayCue, Hud, HudButton, HudRow, Meter, setHudTheme, Stat } from './beyondplay-hud';
import { lifecycle, registerTestHook } from './beyondplay-lifecycle';
import { isMuted, loadSounds, play, setMuted, startMusic, stopMusic } from './beyondplay-audio';
import { bindKeys } from './keys';

// The shell of the dance starter: one canvas, the HUD kit over it, an end card.
// It turns real time into whole engine steps, shows what the engine reports
// (scene, sound, haptics) and never decides gameplay. A tap on a lane (anywhere
// above it, on a phone each lane is a quarter of the screen; two fingers for a
// two-lane step) or its key on a keyboard (D F J K, or the arrows) plays it.
// Keep the loop, the lifecycle calls, the single submit, the replay paths
// and the test hook.
//
// The music keeps time. The loop starts from its top on a bar line of the
// engine's clock, so its beats fall on the chart's (a run is shorter than the
// loop, so it never wraps mid-run); while it plays, the shell steps the engine
// to the loop's own time since it started, so a slow frame never pulls the
// notes off the beat. Until the first touch (no sound may play before it),
// while the loop loads, with the page hidden, or whenever the two part, the
// engine runs on the frame clock like any game. Muted, the loop still plays
// silently and keeps the time. The engine never reads either clock: it only
// counts steps.
//
// A start must sound on the very frame its bar line comes, so the loop has to
// be decoded by then. The first touch asks the audio module for it and stops
// it at once, before it can sound: the module fetches and decodes it in the
// background and keeps it, and a start after that is immediate. The shell
// depends on nothing inside src/beyondplay-audio.ts for this: it watches the
// loop's file being fetched (Resource Timing), allows DECODE_MS after the
// fetch, then waits for a bar line. A start that has to fetch the file again
// (a decode slower than that, or a module that one day no longer keeps the
// loop) would sound late: it is stopped before it can, and tried again later;
// after TRIES the run goes on without music, still in time and with no error.
setHudTheme({ lit: '#ff4fd8', open: '#2fe7ff', smoke: 'rgba(18, 6, 36, 0.66)' });

const DT_MS = DT * 1000;
const MUSIC = '/assets/library/music-modern/loop/electro-runner.ogg';
/** The lanes' verbs, left to right, as src/beyondplay.config.ts declares their keys. */
const LANE_VERBS = ['step left', 'step down', 'step up', 'step right'];
const MUSIC_VOLUME = 0.6;
const CATCH_UP = Math.round(0.5 / DT);     // the most the engine runs in one frame to keep up with the music
const SETTLE = Math.round(0.3 / DT);       // the least time before a start (the audio wakes from a hidden page)
const DECODE_MS = 2000;                    // after the loop's file is fetched, time for the module to decode it
const UNSEEN_MS = 6000;                    // no fetch seen (no Resource Timing here): start after this long anyway
const TRIES = 4;                           // starts that had to fetch again before the run goes on without music
const rankOf = (accuracy: number) => (accuracy >= 0.95 ? 'S' : accuracy >= 0.85 ? 'A' : accuracy >= 0.7 ? 'B' : accuracy >= 0.5 ? 'C' : 'D');

interface Over { score: number; best: number | null; rank: string; accuracy: number; bestCombo: number; perfects: number; goods: number }

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const resetRef = useRef<() => void>(() => {});
  const cueRef = useRef<() => { x: number; y: number } | null>(() => null); // the next note's lane on the hit line
  const bestRef = useRef<number | null>(null);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [beats, setBeats] = useState(0);
  const [muted, setMutedState] = useState(isMuted());
  const [callout, setCallout] = useState<string | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  // canShare is can('share'), kept current by onCapabilities; EndCard gets onShare only when it is true.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => onCapabilities(() => setCanShare(can('share'))), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Test mode, only under ?bp_test=1: the loop draws but never steps; the checks step the engine.
    const testMode = new URLSearchParams(window.location.search).get('bp_test') === '1';
    const scene = new DanceScene(canvas, testMode);
    // The player has tapped this run: before that, misses pass quietly (a card nobody has touched yet in the feed).
    const engaged = { current: false };
    let sayTimer = 0;
    const say = (text: string) => {
      setCallout(text);
      clearTimeout(sayTimer);
      sayTimer = window.setTimeout(() => setCallout(null), 1600);
    };
    const rng = () => g.cosmeticRng();
    // A miss or a stray: the dancer stumbles; the combo it ended buzzes when it was big, and the crowd groans.
    const broken = (broke: number) => {
      if (!engaged.current) return;
      play('miss', { volume: 0.35 });
      scene.event('stumble');
      if (broke >= 10) haptic('warning');
      if (broke >= 20) play('aww', { volume: 0.5 });
    };

    const g = new DanceGame(getMatch()?.seed ?? null, {
      onScoreChange: (s) => { setScore(s); challenge.progress(s); },
      onJudge: (note, kind, now, broke) => {
        if (kind !== MISS) lifecycle.success(); // the first note hit clears the first-play cue
        setCombo(now);
        if (kind === MISS) {
          if (engaged.current) scene.judge(note.lane, MISS, rng);
          broken(broke);
          return;
        }
        scene.judge(note.lane, kind, rng);
        play(kind === PERFECT ? 'perfect' : 'good', { volume: kind === PERFECT ? 0.5 : 0.4 });
        haptic('impact-light');
        if (now % 50 === 0) { scene.event('flip'); play('cheer', { volume: 0.6 }); haptic('success'); say(`${now} combo`); }
        else if (now > 1 && multiplier(now) > multiplier(now - 1)) { play('combo', { volume: 0.6 }); haptic('success'); say(`Combo x${multiplier(now)}`); }
      },
      onTap: (lane, reached, broke) => {
        scene.press(lane);
        if (reached !== 'stray') return;
        scene.judge(lane, MISS, rng);
        setCombo(0);
        broken(broke);
      },
      onGameOver: (s) => {
        const best = bestRef.current;
        scene.event('end');
        play(best !== null && s > best ? 'record' : 'win', { volume: 0.7 });
        play('cheer', { volume: 0.5 });
        haptic('success');
        clearTimeout(sayTimer);
        setCallout(null);
        setOver({ score: s, best, rank: rankOf(g.accuracy), accuracy: Math.round(g.accuracy * 100), bestCombo: g.bestCombo, perfects: g.perfects, goods: g.goods });
        bestRef.current = best === null ? s : Math.max(best, s); // the next run's card measures against this one too
        challenge.submit(s); // exactly once per run, through the kit
      },
    });

    // The music: 'off' until the first touch, 'loading' until it is decoded, 'waiting' for a bar line, 'on' while it
    // keeps time, 'none' when it could not be started in time (the run goes on without it).
    const music = {
      state: 'off' as 'off' | 'loading' | 'waiting' | 'on' | 'none',
      ready: -1,     // loading: the render time it is decoded by (-1: from the next frame on)
      from: 0,       // waiting: it starts on the first bar line at or after this step
      step: 0,       // on: the engine step its top played on
      at: 0,         // on: the time its top played at (performance.now, the timeline frames and events share)
      fetches: 0,    // fetches of its file seen so far
      started: 0,    // `fetches` when it last started: one more means that start had to fetch, so it would sound late
      tries: 0,
      restart: false,
    };
    let watch: PerformanceObserver | null = null;
    try {
      watch = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.name.endsWith(MUSIC)) continue;
          music.fetches += 1;
          const done = (entry as PerformanceResourceTiming).responseEnd || entry.startTime + entry.duration;
          if (music.state === 'on' && music.fetches > music.started) {
            // That start is still decoding: stop it before it sounds late, and try again once the module has it.
            stopMusic();
            music.tries += 1;
            music.state = music.tries >= TRIES ? 'none' : 'loading';
          }
          if (music.state === 'loading') music.ready = done + DECODE_MS * (1 + music.tries);
        }
      });
      watch.observe({ type: 'resource' });
    } catch { watch = null; }
    const reset = () => {
      setOver(null); setScore(0); setCombo(0); setBeats(0); setCallout(null);
      g.reset();
      scene.event('run');
      music.restart = true; // the loop starts again from its top with the run, on the next frame
    };
    resetRef.current = reset;
    (window as any).BeyondPlay?.on?.('play_again', reset);

    // The test hook: the checks step the engine through tick(n) and play it through tapAtStep(step, lane).
    if (testMode) {
      registerTestHook({
        tapAtStep: (step: number, lane: number) => g.tapAtStep(step, lane),
        tick: (n: number) => { for (let i = 0; i < n; i++) g.stepOnce(); },
        state: () => ({
          phase: g.phase,
          score: g.score,
          step: g.step,
          hash: g.hash,
          combo: g.combo,
          bestCombo: g.bestCombo,
          perfects: g.perfects,
          goods: g.goods,
          misses: g.misses,
          strays: g.strays,
          plan: g.notes.map((n) => [Math.round(n.step), n.lane]), // each note: the step nearest its time, its lane
        }),
        perf: () => scene.perf(),
        setScore: (n: number) => g.forceScore(n), // the checks show a five-digit score on a phone
        endRun: () => g.endNow(),                 // and reach the end card
        reset,
      });
    }

    // The pre-boot hold (the feed boots neighbour cards early) lives in the lifecycle now: nothing steps or acts
    // before Ready, while the card waits below the fold, or while the page is hidden (lifecycle.running()).

    // Where the engine's clock stood at the last frame, so a touch is played at the step it happened on (its event
    // time), not at the next frame's: on a slow phone that is most of a Perfect window.
    const clock = { now: NaN, step: 0, acc: 0 };
    const stepAt = (time: number): number => {
      const next = g.step + 1;
      if (testMode || !Number.isFinite(time) || !Number.isFinite(clock.now)) return next;
      const ms = music.state === 'on' ? music.step * DT_MS + (time - music.at) : clock.step * DT_MS + clock.acc + (time - clock.now);
      const step = Math.round(ms / DT_MS);
      return step > next + 12 ? next : Math.max(next, step); // a time from another clock: the next step
    };

    // Input: pointer events first (a tap on a lane; each finger its own), keys as an addition. Every input is
    // recorded and applied by the engine at its step.
    const act = (lane: number, time: number) => {
      if (g.phase !== 'playing' || !lifecycle.running()) return;
      lifecycle.input();
      engaged.current = true;
      g.tapAtStep(stepAt(time), lane);
    };
    const onPointerDown = (e: PointerEvent) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const rect = canvas.getBoundingClientRect();
      act(scene.laneAt(e.clientX - rect.left), e.timeStamp);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    // Keys on a desktop: the verbs declared in src/beyondplay.config.ts (display.keys), an addition to touch.
    const unbindKeys = bindKeys(display.keys, Object.fromEntries(LANE_VERBS.map((verb, lane) => [verb, (down: boolean, e?: KeyboardEvent) => { if (down) act(lane, e?.timeStamp ?? NaN); }])));
    // The first touch wakes the audio (src/beyondplay-audio.ts listens for it first): ask for the loop and stop it at
    // once, so it loads and decodes without a sound, ready to start on a bar line.
    const onFirstTouch = () => {
      if (music.state !== 'off' || testMode) return;
      startMusic(MUSIC, { volume: MUSIC_VOLUME });
      stopMusic();
      music.state = 'loading';
    };
    window.addEventListener('pointerdown', onFirstTouch, true);
    window.addEventListener('keydown', onFirstTouch, true);

    // The first-play cue taps the lane of the next note still to come, on the hit line.
    cueRef.current = () => {
      const next = g.notes[g.open];
      return next && g.phase === 'playing' ? scene.laneOnScreen(next.lane) : null;
    };

    const resize = () => scene.resize(window.innerWidth, window.innerHeight);
    resize();
    window.addEventListener('resize', resize);

    // The loop: the music's time or the frame clock in, whole steps out. Test mode never steps here.
    const startLoop = () => {
      stopMusic();
      music.started = music.fetches;
      startMusic(MUSIC, { volume: MUSIC_VOLUME }); // decoded already, so it sounds now (the watch checks)
      music.state = 'on'; music.step = g.step;
      music.at = performance.now(); // the moment it sounds (audio timing, never the engine's): the frame began earlier
    };
    let last = NaN; // render clock only; the engine counts steps
    let acc = 0;
    let raf = 0;
    let firstDrawn = false;
    let shownBeat = 0;
    const frame = (now: number) => {
      const dtSec = Number.isFinite(last) ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      if (!testMode && lifecycle.running()) {
        if (music.state === 'loading') {
          if (music.ready < 0) music.ready = now + (watch ? UNSEEN_MS : 2 * DECODE_MS);
          if (now >= music.ready) { music.state = 'waiting'; music.from = g.step + SETTLE; }
        }
        if (music.restart) { music.restart = false; acc = 0; if (music.state === 'on' || music.state === 'waiting') startLoop(); }
        if (music.state === 'on') {
          // The music's clock: step to the loop's own time since it started on music.step.
          const behind = music.step + Math.floor((now - music.at) / DT_MS) - g.step;
          if (g.phase === 'playing' && Math.abs(behind) > CATCH_UP) {
            // The two have parted (the page was hidden, a long stall): start the loop again on a coming bar line.
            stopMusic();
            music.state = 'waiting';
            music.from = g.step + SETTLE;
            acc = 0;
          } else {
            for (let i = 0; i < behind && g.phase === 'playing'; i++) g.stepOnce();
          }
        }
        if (music.state !== 'on') {
          // The frame clock: real time in, whole steps out, a slow frame clamped.
          acc += dtSec * 1000;
          while (acc >= DT_MS && g.phase === 'playing') {
            if (music.state === 'waiting' && g.step >= music.from && g.step % BAR_STEPS === 0) { startLoop(); acc = 0; break; }
            g.stepOnce();
            acc -= DT_MS;
          }
        }
      }
      clock.now = now; clock.step = g.step; clock.acc = acc;
      const beat = Math.max(0, Math.floor(g.beat));
      if (beat !== shownBeat) { shownBeat = beat; setBeats(beat); } // the progress bar moves once a beat
      scene.draw(g, dtSec);
      if (!firstDrawn) {
        firstDrawn = true;
        lifecycle.firstFrame(); // after the first real draw: the kit says bp_ready once the avatar is in, or at its timeout
        // Everything heavier loads after the first frame; only the avatar holds play, and only up to the timeout.
        lifecycle.need('avatar', scene.loadCharacter(), () => scene.showFallback()); // play waits for it, up to the timeout
        void loadSounds({
          perfect: '/assets/library/sfx-modern/ui/tap-bubble-1.ogg',
          good: '/assets/library/sfx-modern/ui/tap-2.ogg',
          miss: '/assets/library/sfx-modern/ui/error-1.ogg',
          combo: '/assets/library/sfx-modern/flow/combo-up-1.ogg',
          cheer: '/assets/library/sfx-modern/world/crowd-cheer-1.ogg',
          aww: '/assets/library/sfx-modern/world/crowd-aww-1.ogg',
          win: '/assets/library/sfx-modern/flow/win-1.ogg',
          record: '/assets/library/sfx-modern/flow/high-score-1.ogg',
        });
        // The player's best in this game, for the end card (null for a first run, or signed out).
        request('player.stats').then((stats) => {
          const best = stats?.best ?? null;
          if (best !== null) bestRef.current = Math.max(best, bestRef.current ?? best);
        }).catch(() => {});
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(sayTimer);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('pointerdown', onFirstTouch, true);
      window.removeEventListener('keydown', onFirstTouch, true);
      window.removeEventListener('resize', resize);
      watch?.disconnect();
      unbindKeys();
      stopMusic();
      scene.dispose();
    };
  }, []);

  const mult = multiplier(combo);
  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', touchAction: 'none' }}>
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none' }} />
      <Hud>
        <HudRow
          at="top"
          left={<Stat value={score} large />}
          center={<Stat icon="flame" value={combo} label={mult > 1 ? `x${mult}` : undefined} tone={mult > 1 ? 'lit' : 'plain'} />}
          right={<HudButton icon={muted ? 'mute' : 'sound'} label="Sound" onPress={() => { setMuted(!muted); setMutedState(!muted); }} />}
          wide={<Meter value={beats} max={BARS * BEATS_PER_BAR} tone="open" width={200} />}
        />
        <Callout text={callout} tone="lit" />
        {/* The first-play cue: taps the lane of the next note, on the hit line. */}
        <FirstPlayCue {...CUES.tap({ at: () => cueRef.current(), words: 'Tap the beat' })} />
      </Hud>
      {over && (
        <EndCard
          score={over.score}
          title={`Rank ${over.rank}`}
          reason="The song is over"
          best={over.best}
          lines={[`${over.accuracy}% accuracy`, `Best combo ${over.bestCombo}`, `${over.perfects} perfect · ${over.goods} good`]}
          onPlayAgain={() => resetRef.current()}
          onShare={canShare ? () => { request('share', { score: over.score }).catch(() => {}); } : undefined}
        />
      )}
    </div>
  );
}
