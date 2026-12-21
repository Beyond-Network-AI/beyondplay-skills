import { useEffect, useRef, useState } from 'react';
import { AIM_MAX, D_MAX, D_MIN, FLIGHT_STEPS, HoopsGame, DT, WINDUP, type Input } from './game';
import { StreetScene } from './scene';
import { challenge, display } from './beyondplay.config';
import { getMatch } from './beyondplay-kit';
import { haptic } from './haptics';
import { bindKeys } from './keys';
import { can, onCapabilities, request } from './beyondplay-platform';
import { Callout, CUES, EndCard, FirstPlayCue, Hud, HudButton, HudRow, setHudTheme, Stat, Timer, type Tone } from './beyondplay-hud';
import { lifecycle, registerTestHook } from './beyondplay-lifecycle';
import { isMuted, loadSounds, play, setMuted, startMusic } from './beyondplay-audio';

// The shell of the Street Hoops starter: one canvas, the HUD kit over it, an end
// card. It turns real time into whole engine steps, shows what the engine
// reports (scene, sound, haptics) and never decides gameplay. A swipe up shoots:
// how far up is the power, the slant is the aim, and the trajectory hint follows
// the thumb until it lets go; a drag and release with a mouse does the same. On
// a keyboard, Space held charges the power and its release shoots, the arrows or
// A and D aim. Keep the loop, the lifecycle calls, the single submit, the
// replay paths and the test hook.
const DT_MS = DT * 1000;
const SWIPE = 22;       // pixels up before a drag shoots on release
const AIM_GAIN = 0.9;   // the aim for a swipe that slants one pixel sideways per pixel up
setHudTheme({ lit: '#ff4fa3', open: '#46f0ff' });

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

interface Over { score: number; best: number | null; makes: number; shots: number; swishes: number; bestStreak: number }

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const resetRef = useRef<() => void>(() => {});
  const bestRef = useRef<number | null>(null); // the player's best (player.stats), raised here when a run beats it
  const [score, setScore] = useState(0);
  const [seconds, setSeconds] = useState(60);
  const [streak, setStreak] = useState(0);
  const [mult, setMult] = useState(1);
  const [muted, setMutedState] = useState(isMuted());
  const [callout, setCallout] = useState<{ id: number; text: string; tone: Tone } | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  // canShare is can('share'), kept current by onCapabilities; EndCard gets onShare only when it is true.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => onCapabilities(() => setCanShare(can('share'))), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Test mode, only under ?bp_test=1: the loop draws but never steps; the checks step the engine.
    const testMode = new URLSearchParams(window.location.search).get('bp_test') === '1';
    const scene = new StreetScene(canvas, testMode);
    let calls = 0;
    const say = (text: string, tone: Tone = 'lit') => setCallout({ id: ++calls, text, tone });

    const g: HoopsGame = new HoopsGame(getMatch()?.seed ?? null, {
      onScoreChange: (s) => { setScore(s); challenge.progress(s); },
      onShoot: () => { scene.event('shoot'); haptic('impact-light'); },
      onRelease: () => play('shoot', { volume: 0.45 }),
      onRim: (v) => {
        scene.event('rim', v);
        play('rim', { volume: clamp(v / 6, 0.2, 0.7), rate: 1.2 });
        if (v > 2) haptic('impact-light');
      },
      onBoard: (v) => { scene.event('board', v); play('board', { volume: clamp(v / 7, 0.25, 0.8) }); },
      onBounce: (v) => play('bounce', { volume: clamp(v / 9, 0.08, 0.45) }),
      onMake: (m) => {
        lifecycle.success(); // the first basket clears the first-play cue
        scene.made(g, m);
        play('net', { volume: 0.8 });
        play(m.swish ? 'swish' : 'score', { volume: 0.6 });
        haptic(m.swish ? 'success' : 'impact-medium');
        setStreak(m.streak);
        setMult(m.mult);
        if (m.multUp) {
          say(`Streak x${m.mult}`);
          play('combo', { volume: 0.6 });
          if (m.mult >= 3) play('cheer', { volume: 0.45 });
        }
      },
      onMiss: (lost) => {
        setStreak(0);
        setMult(1);
        if (lost >= 3) play('aww', { volume: 0.4 });
      },
      onReady: () => scene.event('ready'),
      onHoopMove: (sliding) => {
        scene.event('move');
        play('move', { volume: 0.4 });
        if (sliding) say('Moving', 'open');
      },
      onSecond: (left) => {
        setSeconds(left);
        if (left > 0 && left <= 5) play('tick', { volume: 0.5 });
      },
      onGameOver: (s) => {
        const best = bestRef.current;
        const record = best !== null && s > best;
        if (s > 0 && (best === null || s > best)) bestRef.current = s;
        scene.event('win');
        play(record ? 'record' : 'end');
        haptic('success');
        setCallout(null);
        setOver({ score: s, best, makes: g.makes, shots: g.shots, swishes: g.swishes, bestStreak: g.bestStreak });
        challenge.submit(s); // exactly once per run, through the kit
      },
    });
    const reset = () => {
      setOver(null); setStreak(0); setMult(1); setSeconds(60); setCallout(null);
      g.reset();
      scene.event('reset');
    };
    resetRef.current = reset;
    (window as any).BeyondPlay?.on?.('play_again', reset);

    // The test hook: the checks step the engine through tick(n) and play it through the verbs.
    if (testMode) {
      const at = (step: number, input: Input) => g.inputAtStep(step, input);
      registerTestHook({
        shootAtStep: (step: number, aim: number, power: number) => at(step, { kind: 'shoot', aim, power }),
        aimAtStep: (step: number, aim: number, power: number) => at(step, { kind: 'aim', aim, power }),
        steerAtStep: (step: number, dir: number) => at(step, { kind: 'steer', dir }),
        chargeAtStep: (step: number) => at(step, { kind: 'charge' }),
        releaseAtStep: (step: number) => at(step, { kind: 'release' }),
        tick: (n: number) => { for (let i = 0; i < n; i++) g.stepOnce(); },
        /** The hoop's centre at a step of its current spot, in centimetres: [x, z]. */
        hoopAt: (step: number) => { const h = g.hoopAt(step); return [Math.round(h.x * 100), Math.round(h.z * 100)]; },
        state: () => {
          const live = g.balls.find((b) => b.live);
          return {
            phase: g.phase,
            score: g.score,
            step: g.step,
            hash: g.hash,
            shooter: g.shooter,
            ready: g.shooter === 'ready',
            shots: g.shots,
            makes: g.makes,
            swishes: g.swishes,
            streak: g.streak,
            mult: g.mult,
            aim: Math.round(g.aim * 1000),     // thousandths
            power: Math.round(g.power * 1000), // thousandths
            hoop: [Math.round(g.hx * 100), Math.round(g.hz * 100)], // centimetres
            spot: g.spot,
            ball: live ? [Math.round(live.x * 100), Math.round(live.y * 100), Math.round(live.z * 100)] : null,
            plan: g.spots.map((s) => [Math.round(s.x * 100), Math.round(s.z * 100), Math.round(s.amp * 100), s.period]),
            // The shot's constants, for a driver that aims: steps of windup and of flight, the depths of power 0 and 1 (cm).
            windup: WINDUP,
            flight: FLIGHT_STEPS,
            dMin: D_MIN * 100,
            dMax: D_MAX * 100,
          };
        },
        perf: () => scene.perf(),
        setScore: (n: number) => g.forceScore(n), // the checks show a five-digit score on a phone
        endRun: () => g.endNow(),                 // and reach the end card
        reset,
      });
    }

    // The pre-boot hold (the feed boots neighbour cards early) lives in the lifecycle now: nothing steps or acts
    // before Ready, while the card waits below the fold, or while the page is hidden (lifecycle.running()).

    // Input: pointer events first (a swipe, or a drag and release), keys as an
    // addition. Every input is recorded and applied by the engine on its next step.
    const act = (fn: () => void) => { if (g.phase === 'playing' && lifecycle.running()) { lifecycle.input(); fn(); } };
    // Full power is a swipe up half the screen's height: a thumb's reach in portrait.
    const reach = () => Math.max(150, window.innerHeight * 0.5);
    let drag: { id: number; x: number; y: number; aiming: boolean } | null = null;
    const read = (e: PointerEvent) => {
      const up = drag ? drag.y - e.clientY : 0;
      const dx = drag ? e.clientX - drag.x : 0;
      return { up, power: clamp(up / reach(), 0, 1), aim: clamp((dx / Math.max(up, 60)) * AIM_GAIN, -AIM_MAX, AIM_MAX) };
    };
    const onPointerDown = (e: PointerEvent) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, aiming: false };
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const r = read(e);
      if (r.up < 8 && !drag.aiming) return;
      drag.aiming = true;
      act(() => g.aimTo(r.aim, r.power));
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const r = read(e);
      if (r.up >= SWIPE) act(() => g.shoot(r.aim, r.power));
      else if (drag.aiming) act(() => g.cancel());
      drag = null;
    };
    const onPointerCancel = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      if (drag.aiming) act(() => g.cancel());
      drag = null;
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    // Keys (display.keys): Space held charges the power, its release shoots; the arrows or A and D steer the aim.
    const held = { left: false, right: false };
    const unbindKeys = bindKeys(display.keys, {
      shoot: (down) => act(() => (down ? g.charge() : g.release())),
      aim: (down, e) => {
        const key = e?.key.toLowerCase();
        if (!key) { held.left = false; held.right = false; } // the window lost focus: every key is up
        else if (key === 'arrowleft' || key === 'a') held.left = down;
        else held.right = down;
        act(() => g.steer((held.right ? 1 : 0) - (held.left ? 1 : 0)));
      },
    });

    const resize = () => scene.resize(window.innerWidth, window.innerHeight);
    resize();
    window.addEventListener('resize', resize);

    // Accumulator loop: real time in, whole steps out. Test mode never steps here.
    let last = performance.now(); // render clock only; the engine counts steps
    let acc = 0;
    let raf = 0;
    let firstDrawn = false;
    const frame = (now: number) => {
      const dtSec = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!testMode && lifecycle.running()) {
        acc += dtSec * 1000;
        while (acc >= DT_MS) { g.stepOnce(); acc -= DT_MS; }
      }
      scene.draw(g, dtSec);
      if (!firstDrawn) {
        firstDrawn = true;
        lifecycle.firstFrame(); // after the first real draw: the kit says bp_ready once the avatar is in, or at its timeout
        // Everything heavier loads after the first frame; only the avatar holds play, and only up to the timeout.
        lifecycle.need('avatar', scene.loadCharacter(), () => scene.showFallback()); // play waits for it, up to the timeout
        request('player.stats')
          .then((stats) => { if (stats && typeof stats.best === 'number') bestRef.current = Math.max(bestRef.current ?? stats.best, stats.best); })
          .catch(() => { /* signed out, or no host: no best until a run sets one */ });
        void loadSounds({
          shoot: '/assets/library/sfx-modern/movement/jump-2.ogg',
          net: '/assets/library/sfx-modern/ui/swipe-1.ogg',
          score: '/assets/library/sfx-modern/rewards/coin-1.ogg',
          swish: '/assets/library/sfx-modern/rewards/star-1.ogg',
          rim: '/assets/library/sfx-modern/combat/armour-hit-1.ogg',
          board: '/assets/library/sfx-modern/combat/shield-block-1.ogg',
          bounce: '/assets/library/sfx-modern/movement/land-1.ogg',
          combo: '/assets/library/sfx-modern/flow/combo-up-1.ogg',
          move: '/assets/library/sfx-modern/flow/power-up-on-1.ogg',
          cheer: '/assets/library/sfx-modern/world/crowd-cheer-1.ogg',
          aww: '/assets/library/sfx-modern/world/crowd-aww-1.ogg',
          tick: '/assets/library/sfx-modern/flow/timer-tick-1.ogg',
          end: '/assets/library/music-modern/stinger/win-1.ogg',
          record: '/assets/library/music-modern/stinger/new-record-1.ogg',
        });
        startMusic('/assets/library/music-modern/loop/hiphop-arena.ogg', { volume: 0.32 });
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      unbindKeys();
      window.removeEventListener('resize', resize);
      scene.dispose();
    };
  }, []);

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', touchAction: 'none', background: '#05030c' }}>
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none' }} />
      <Hud>
        <HudRow
          at="top"
          left={<Stat value={score} large />}
          center={<Timer seconds={seconds} warnAt={10} />}
          right={<>
            <HudButton icon={muted ? 'mute' : 'sound'} label="Sound" onPress={() => { setMuted(!muted); setMutedState(!muted); }} />
            <Stat icon="flame" value={streak} label={mult > 1 ? `x${mult}` : undefined} tone={mult > 1 ? 'lit' : 'plain'} />
          </>}
        />
        {callout && <Callout key={callout.id} text={callout.text} tone={callout.tone} />}
        {/* The first-play cue: a swipe up from under the ball, toward the hoop. */}
        <FirstPlayCue {...CUES.runner({ at: () => ({ x: window.innerWidth / 2, y: window.innerHeight * 0.74 }), toward: 'up', words: 'Swipe up', keyHint: 'Space' })} />
      </Hud>
      {over && (
        <EndCard
          score={over.score}
          best={over.best}
          title="Final"
          reason="The buzzer went"
          lines={[`${over.makes} of ${over.shots} made`, `Best streak ${over.bestStreak}`, `${over.swishes} swish${over.swishes === 1 ? '' : 'es'}`]}
          onPlayAgain={() => resetRef.current()}
          onShare={canShare ? () => { request('share', { score: over.score }).catch(() => {}); } : undefined}
        />
      )}
    </div>
  );
}
