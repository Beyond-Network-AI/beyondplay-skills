import { useEffect, useRef, useState } from 'react';
import { ArenaGame, DT, HAZARD_KINDS, RUN_SECONDS, tileAt, type HitCause } from './game';
import { ArenaScene } from './scene';
import { challenge, display, tune } from './beyondplay.config';
import { getMatch } from './beyondplay-kit';
import { haptic } from './haptics';
import { can, onCapabilities, request } from './beyondplay-platform';
import { Callout, centreOf, CUES, EndCard, FirstPlayCue, Hearts, Hud, HudButton, HudRow, Stat, Stick, Timer, type Tone } from './beyondplay-hud';
import { lifecycle, registerTestHook } from './beyondplay-lifecycle';
import { isMuted, loadSounds, play, setMuted, startMusic } from './beyondplay-audio';
import { bindKeys } from './keys';

// The shell of the arena starter: one canvas, the HUD kit over it, an end card.
// It turns real time into whole engine steps, shows what the engine reports
// (scene, sound, haptics) and never decides gameplay. The stick (or a drag
// anywhere on the arena) moves, the dash button (or a quick tap) dashes; WASD or
// the arrows and Space or Shift do the same on a keyboard. Keep the loop, the lifecycle calls,
// the single submit, the replay paths and the test hook.
const DT_MS = DT * 1000;
const DEAD = 0.14;        // stick travel that counts as none
const DRAG = 56;          // pixels of drag on the arena for a full stick
const TAP_MS = 220;       // a touch on the arena this short, that barely moved, is a tap: a dash

// The direction each movement key pushes: x to the right of the screen, z toward the camera.
const KEY_DIR: Record<string, [number, number]> = {
  w: [0, -1], arrowup: [0, -1], s: [0, 1], arrowdown: [0, 1], a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0],
};

/** What ended a run, by the last hit (the end card's reason line). */
const HIT_REASON: Record<HitCause, string> = { laser: 'A laser caught you', drone: 'A drone caught you', floor: 'The floor gave way' };

interface Over { score: number; gems: number; seconds: number; wave: number; finished: boolean; best: number | null; reason: string }

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const resetRef = useRef<() => void>(() => {});
  const stickRef = useRef<(x: number, y: number) => void>(() => {});
  const dashRef = useRef<() => void>(() => {});
  const bestRef = useRef<number | null>(null); // the player's best (player.stats), raised here when a run beats it
  const [score, setScore] = useState(0);
  const [gems, setGems] = useState(0);
  const [lives, setLives] = useState(tune.lives);
  const [left, setLeft] = useState(RUN_SECONDS);
  const [dashCd, setDashCd] = useState(0);
  const [muted, setMutedState] = useState(isMuted());
  const [callout, setCallout] = useState<null | { text: string; tone: Tone }>(null);
  const [over, setOver] = useState<Over | null>(null);
  // canShare is can('share'), kept current by onCapabilities; EndCard gets onShare only when it is true.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => onCapabilities(() => setCanShare(can('share'))), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Test mode, only under ?bp_test=1: the loop draws but never steps; the checks step the engine.
    const testMode = new URLSearchParams(window.location.search).get('bp_test') === '1';
    const scene = new ArenaScene(canvas, testMode);
    const flash = () => flashRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 480, easing: 'ease-out' });
    let streak = 0;        // gems in quick succession raise the pickup's pitch (look and sound only)
    let lastGem = -1e9;

    const g = new ArenaGame(getMatch()?.seed ?? null, {
      onScoreChange: (s) => { setScore(s); challenge.progress(s); },
      onGem: (n, x, z) => {
        lifecycle.success(); // the first gem clears the first-play cue
        streak = g.step - lastGem < 2 / DT ? Math.min(6, streak + 1) : 0;
        lastGem = g.step;
        setGems(n);
        scene.event('gem', x, z);
        play('gem', { volume: 0.55, rate: 1 + streak * 0.06 });
        haptic('selection');
      },
      onGemLost: (x, z) => scene.event('gem-lost', x, z),
      onDash: () => { scene.event('dash', g.x, g.z); play('dash', { volume: 0.5 }); haptic('impact-light'); },
      onLand: () => { scene.event('land', g.x, g.z); play('land', { volume: 0.25 }); },
      onHit: (n, _cause, x, z) => {
        setLives(n);
        scene.event('hit', x, z);
        flash();
        play('hit', { volume: 0.9 });
        haptic('impact-heavy');
        if (n === 1) setCallout({ text: 'Last life', tone: 'danger' });
      },
      onWarn: (kind) => play(kind === 'laser' ? 'charge' : kind === 'tiles' ? 'glow' : 'drone', { volume: kind === 'drones' ? 0.3 : 0.38 }),
      onLive: (kind) => {
        if (kind === 'laser') { scene.event('fire'); play('fire', { volume: 0.45 }); }
        else if (kind === 'tiles') { scene.event('drop'); play('drop', { volume: 0.35 }); }
      },
      onDronePop: (x, z) => { scene.event('drone-pop', x, z); play('pop', { volume: 0.45 }); },
      onWave: (n) => { scene.event('wave'); play('wave', { volume: 0.5 }); setCallout({ text: `Wave ${n}`, tone: 'lit' }); },
      onGameOver: (s, finished) => {
        const best = bestRef.current;
        const record = best !== null && s > best;
        bestRef.current = best === null ? s : Math.max(best, s);
        scene.event(finished ? 'win' : 'down', g.x, g.z);
        play(record ? 'record' : finished ? 'win' : 'lose', { volume: 0.8 });
        haptic(finished || record ? 'success' : 'error');
        setCallout(null);
        setOver({ score: s, gems: g.gems, seconds: Math.floor(g.step * DT), wave: g.wave + 1, finished, best, reason: finished ? 'You outlasted the arena' : HIT_REASON[g.lastHit ?? 'laser'] });
        challenge.submit(s); // exactly once per run, through the kit
      },
    });

    // The stick and the keys: one move at a time, the latest wins. Applied by the engine on its next step.
    const held = new Map<string, [number, number]>(); // physical key -> its direction, while down
    let stick: [number, number] = [0, 0];
    let fromKeys = false;
    const sendMove = () => {
      let x = stick[0], z = stick[1];
      if (fromKeys) {
        x = 0; z = 0;
        for (const [dx, dz] of held.values()) { x += dx; z += dz; }
        const m = Math.hypot(x, z);
        if (m > 0) { x /= m; z /= m; }
      }
      if (g.phase !== 'playing' || !lifecycle.running()) return;
      if (x || z) lifecycle.input();
      g.move(x, z);
    };
    const moveStick = (x: number, y: number) => {
      const m = Math.hypot(x, y);
      stick = m < DEAD ? [0, 0] : [x * Math.min(1, (m - DEAD) / (1 - DEAD)) / m, y * Math.min(1, (m - DEAD) / (1 - DEAD)) / m];
      fromKeys = false;
      sendMove();
    };
    const dash = () => { if (g.phase === 'playing' && lifecycle.running()) { lifecycle.input(); g.dash(); } };
    stickRef.current = moveStick;
    dashRef.current = dash;

    const reset = () => { setOver(null); setGems(0); setLives(tune.lives); setLeft(RUN_SECONDS); setDashCd(0); setCallout(null); streak = 0; g.reset(); scene.event('reset'); sendMove(); };
    resetRef.current = reset;
    (window as any).BeyondPlay?.on?.('play_again', reset);

    // The test hook: the checks step the engine through tick(n) and play it through the verbs.
    if (testMode) {
      registerTestHook({
        moveAtStep: (step: number, x: number, z: number) => g.moveAtStep(step, x, z),
        dashAtStep: (step: number) => g.dashAtStep(step),
        tick: (n: number) => { for (let i = 0; i < n; i++) g.stepOnce(); },
        /** The tile under a point (centimetres): its index in state().tiles, -1 off the arena. */
        tileAt: (x: number, z: number) => tileAt(x / 100, z / 100),
        state: () => ({
          phase: g.phase,
          score: g.score,
          step: g.step,
          hash: g.hash,
          lives: g.lives,
          gems: g.gems,
          wave: g.wave + 1,
          x: Math.round(g.x * 100),          // centimetres
          z: Math.round(g.z * 100),
          vx: Math.round(g.vx * 100),        // centimetres a second
          vz: Math.round(g.vz * 100),
          dashCd: g.dashCd,                  // steps until the next dash
          hop: g.dashT,                      // steps of hop left
          safe: g.safe,
          tiles: g.tiles.map((t) => t.state), // 0 solid, 1 glowing, 2 down, 3 rising
          gemsAt: g.gemList.map((m) => [Math.round(m.x * 100), Math.round(m.z * 100)]),
          drones: g.drones.map((d) => [Math.round(d.x * 100), Math.round(d.z * 100), d.live ? 1 : 0]),
          // Each beam: live, sweep (0) or slide (1), its normal (thousandths), offset (cm), spin (mrad/s), speed (cm/s).
          lasers: g.lasers.map((l) => [l.live ? 1 : 0, l.kind === 'sweep' ? 0 : 1, Math.round(l.nx * 1000), Math.round(l.nz * 1000), Math.round(l.d * 100), Math.round(l.spin * 1000), Math.round(l.speed * 100)]),
          plan: g.plan.map((h) => [h.at, HAZARD_KINDS.indexOf(h.kind), Math.round(h.a * 1000), h.dir, h.count]),
        }),
        perf: () => scene.perf(),
        setScore: (n: number) => g.forceScore(n), // the checks show a five-digit score on a phone
        endRun: () => g.endNow(),                 // and reach the end card
        reset,
      });
    }

    // The pre-boot hold (the feed boots neighbour cards early) lives in the lifecycle now: nothing steps or acts
    // before Ready, while the card waits below the fold, or while the page is hidden (lifecycle.running()).

    // Input: pointer events first. A drag anywhere on the arena is a stick from where the thumb landed; a quick tap
    // is a dash (a second thumb can tap while the first one steers). The HUD's stick and button take their own touches.
    let drag: { id: number; x: number; y: number; at: number; moved: boolean } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      if (!drag) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, moved: false };
      else dash();
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = (e.clientX - drag.x) / DRAG, dy = (e.clientY - drag.y) / DRAG;
      if (!drag.moved && Math.hypot(dx, dy) * DRAG < 10) return;
      drag.moved = true;
      const m = Math.hypot(dx, dy);
      moveStick(m > 1 ? dx / m : dx, m > 1 ? dy / m : dy);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      if (!drag.moved && e.timeStamp - drag.at < TAP_MS) dash();
      if (drag.moved) moveStick(0, 0);
      drag = null;
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    // Keys on a desktop: the verbs declared in src/beyondplay.config.ts (display.keys), an addition to touch.
    const unbindKeys = bindKeys(display.keys, {
      move: (down, e) => {
        if (!e) held.clear();
        else if (down) held.set(e.code || e.key, KEY_DIR[e.key.toLowerCase()] ?? [0, 0]);
        else held.delete(e.code || e.key);
        fromKeys = true;
        sendMove();
      },
      dash: (down) => { if (down) dash(); },
    });

    const resize = () => scene.resize(window.innerWidth, window.innerHeight);
    resize();
    window.addEventListener('resize', resize);

    // Accumulator loop: real time in, whole steps out. Test mode never steps here.
    let last = performance.now(); // render clock only; the engine counts steps
    let acc = 0;
    let raf = 0;
    let firstDrawn = false;
    let shownCd = 0;
    let shownLeft = RUN_SECONDS;
    const frame = (now: number) => {
      const dtSec = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!testMode && lifecycle.running()) {
        acc += dtSec * 1000;
        while (acc >= DT_MS) { g.stepOnce(); acc -= DT_MS; }
      }
      scene.draw(g, dtSec);
      // The HUD follows the engine: the dash ring and the clock (ticking through the last five seconds).
      const cd = Math.ceil(g.dashCharge * 30) / 30;
      if (cd !== shownCd) { shownCd = cd; setDashCd(cd); }
      const secs = Math.max(0, Math.ceil(g.timeLeft));
      if (secs !== shownLeft) {
        if (secs < shownLeft && secs <= 5 && secs > 0 && g.phase === 'playing') play('tick', { volume: 0.45 });
        shownLeft = secs; setLeft(secs);
      }
      if (!firstDrawn) {
        firstDrawn = true;
        lifecycle.firstFrame(); // after the first real draw: the kit says bp_ready once the avatar is in, or at its timeout
        // Everything heavier loads after the first frame; only the avatar holds play, and only up to the timeout.
        lifecycle.need('avatar', scene.loadCharacter(), () => scene.showFallback()); // play waits for it, up to the timeout
        request('player.stats').then((stats) => {
          if (stats && typeof stats.best === 'number') bestRef.current = Math.max(bestRef.current ?? stats.best, stats.best);
        }).catch(() => { /* signed out, or no host: no best to show */ });
        const sfx = '/assets/library/sfx-modern/';
        const music = '/assets/library/music-modern/';
        void loadSounds({
          gem: `${sfx}rewards/gem-1.ogg`,
          dash: `${sfx}movement/dash-1.ogg`,
          land: `${sfx}movement/land-1.ogg`,
          hit: `${sfx}combat/player-hurt-1.ogg`,
          pop: `${sfx}combat/enemy-defeat-1.ogg`,
          drop: `${sfx}combat/hammer-smash-1.ogg`,
          charge: `${sfx}weapons/energy-charge-1.ogg`,
          fire: `${sfx}weapons/laser-rifle-1.ogg`,
          glow: `${sfx}flow/timer-warning-1.ogg`,
          wave: `${sfx}flow/combo-up-1.ogg`,
          tick: `${sfx}flow/countdown-tick-1.ogg`,
          drone: `${sfx}vehicles/spaceship-flyby-2.ogg`,
          win: `${music}stinger/win-1.ogg`,
          lose: `${music}stinger/lose-1.ogg`,
          record: `${music}stinger/new-record-1.ogg`,
        });
        startMusic(`${music}loop/synthwave-drive.ogg`, { volume: 0.35 });
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      unbindKeys();
      window.removeEventListener('resize', resize);
      scene.dispose();
    };
  }, []);

  const lines = over ? [`${over.gems} gems`, over.finished ? `All ${RUN_SECONDS} s` : `${over.seconds} s`, `Wave ${over.wave}`] : [];
  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', touchAction: 'none', background: '#07041a' }}>
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none' }} />
      {/* A red edge for a moment on a hit. */}
      <div ref={flashRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', opacity: 0, background: 'radial-gradient(ellipse at center, rgba(255, 40, 90, 0) 42%, rgba(255, 40, 90, 0.5) 100%)' }} />
      <Hud>
        <HudRow
          at="top"
          left={<><Stat value={score} large /><Hearts value={lives} max={Math.max(lives, tune.lives)} /></>}
          center={<Timer seconds={left} />}
          right={<>
            <HudButton icon={muted ? 'mute' : 'sound'} label="Sound" onPress={() => { setMuted(!muted); setMutedState(!muted); }} />
            <Stat icon="gem" value={gems} />
          </>}
        />
        <HudRow
          at="bottom"
          left={<Stick onMove={(x, y) => stickRef.current(x, y)} keys="wasd" />}
          right={<HudButton icon="dash" label="Dash" size={64} lit cooldown={dashCd} keyHint="Space" onPress={() => dashRef.current()} />}
        />
        <Callout text={callout?.text ?? null} tone={callout?.tone ?? 'lit'} />
        <FirstPlayCue {...CUES.racer({ at: () => centreOf('[data-bp="stick"]'), words: 'Move', keyHint: 'WASD' })} />
      </Hud>
      {over && (
        <EndCard
          score={over.score}
          title={over.finished ? 'Survived' : 'Score'}
          reason={over.reason}
          best={over.best}
          lines={lines}
          onPlayAgain={() => resetRef.current()}
          onShare={canShare ? () => { request('share', { score: over.score }).catch(() => {}); } : undefined}
        />
      )}
    </div>
  );
}
