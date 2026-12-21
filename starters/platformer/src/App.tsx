import { useEffect, useRef, useState } from 'react';
import { ClimbGame, DT, RUN_STEPS } from './game';
import { ClimbScene } from './scene';
import { challenge, display } from './beyondplay.config';
import { getMatch } from './beyondplay-kit';
import { haptic } from './haptics';
import { bindKeys } from './keys';
import { can, onCapabilities, request } from './beyondplay-platform';
import { Callout, centreOf, CUES, EndCard, FirstPlayCue, Hud, HudButton, HudRow, setHudTheme, Stat, Stick, Timer } from './beyondplay-hud';
import { lifecycle, registerTestHook } from './beyondplay-lifecycle';
import { isMuted, loadSounds, play, setMuted, startMusic } from './beyondplay-audio';

// The shell of the platformer starter: one canvas, the HUD kit over it, an end
// card. It turns real time into whole engine steps, turns the stick (or the
// keys) by the camera into a direction in the world for the engine, shows what
// the engine reports (scene, sound, haptics) and never decides gameplay. The
// stick moves, the button jumps; WASD or the arrows and Space do the same on a
// keyboard. Keep the loop, the lifecycle calls, the single submit, the
// replay paths and the test hook.
const DT_MS = DT * 1000;
const DEAD = 0.18;      // a stick this close to its middle is let go
const MILESTONE = 25;   // a callout every 25 metres of height
const CARD_DELAY = 1100; // ms of the finish (the camera comes round, the victory move) before the end card

// The neon look of the HUD: one lit colour (star gold), cyan for open, a hot pink for danger.
setHudTheme({ lit: '#ffd23a', open: '#35e8ff', danger: '#ff3d6e', smoke: 'rgba(12, 6, 34, 0.66)', line: 'rgba(190, 170, 255, 0.22)' });

type Over = { score: number; metres: number; stars: number; falls: number; best: number | null };

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const resetRef = useRef<() => void>(() => {});
  const jumpRef = useRef<() => void>(() => {});
  const stickRef = useRef<(x: number, y: number) => void>(() => {});
  const bestRef = useRef<number | null>(null);
  const [score, setScore] = useState(0);
  const [stars, setStars] = useState(0);
  const [left, setLeft] = useState(RUN_STEPS * DT);
  const [muted, setMutedState] = useState(isMuted());
  const [callout, setCallout] = useState<{ text: string; tone: 'lit' | 'open' | 'danger' } | null>(null);
  const [flash, setFlash] = useState(0);
  const [ended, setEnded] = useState(false);
  const [over, setOver] = useState<Over | null>(null);
  // canShare is can('share'), kept current by onCapabilities; EndCard gets onShare only when it is true.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => onCapabilities(() => setCanShare(can('share'))), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Test mode, only under ?bp_test=1: the loop draws but never steps; the checks step the engine.
    const testMode = new URLSearchParams(window.location.search).get('bp_test') === '1';
    const scene = new ClimbScene(canvas, testMode);

    let milestone = MILESTONE;
    let streak = 0;        // stars in a row without touching the ground, for a rising chime
    let tick = 6;          // the last whole second the countdown sounded
    let card = 0;          // the timer that brings the end card in
    const say = (text: string, tone: 'lit' | 'open' | 'danger' = 'lit') => setCallout({ text, tone });
    const g: ClimbGame = new ClimbGame(getMatch()?.seed ?? null, {
      onScoreChange: (s) => { setScore(s); challenge.progress(s); },
      onJump: () => { scene.event('jump', g); play('jump', { volume: 0.45, rate: 0.94 + g.cosmeticRng() * 0.12 }); haptic('impact-light'); },
      onLand: (impact, p) => {
        scene.event('land', g, p, impact);
        streak = 0;
        if (impact > 4) play('land', { volume: Math.min(0.8, 0.25 + impact / 25) });
        if (g.height >= milestone) { say(`${Math.floor(g.height / MILESTONE) * MILESTONE} m`, 'open'); play('milestone', { volume: 0.6 }); milestone = (Math.floor(g.height / MILESTONE) + 1) * MILESTONE; }
      },
      onSpring: (p) => { scene.event('spring', g, p); play('spring', { volume: 0.7 }); haptic('impact-medium'); },
      onStar: (n, star) => {
        lifecycle.success(); // the first star clears the first-play cue
        setStars(n);
        scene.event('star', g, star);
        play('star', { volume: 0.55, rate: Math.min(1.5, 1 + streak * 0.08) });
        streak += 1;
        haptic('selection');
      },
      onCheckpoint: (p) => { scene.event('checkpoint', g, p); play('checkpoint', { volume: 0.6 }); haptic('success'); },
      onFall: () => { scene.event('fall', g); play('fall', { volume: 0.6 }); haptic('warning'); setFlash((f) => f + 1); },
      onRespawn: (p) => { scene.event('respawn', g, p); play('respawn', { volume: 0.4 }); },
      onGameOver: (s) => {
        const best = bestRef.current;
        const record = best !== null && s > best;
        scene.event('win', g);
        play(record ? 'record' : 'win', { volume: 0.8 });
        haptic('success');
        setCallout(null);
        setEnded(true);
        const result = { score: s, metres: Math.floor(g.height), stars: g.stars, falls: g.falls, best };
        card = window.setTimeout(() => setOver(result), CARD_DELAY);
        // Raise the best locally once a run beats it (or sets the first): the next end card compares with it.
        if (best === null || s > best) bestRef.current = s;
        challenge.submit(s); // exactly once per run, through the kit
      },
    });
    scene.useRandom(() => g.cosmeticRng());

    // Input: the stick and the keys give a direction on the screen (x right, y forward); turned by the camera it
    // becomes a direction in the world, which the engine applies on its next step. It is sent again whenever the
    // camera turns under a held stick, and only when it changes.
    const stick = { x: 0, y: 0 };
    const held = new Set<string>();
    let sent = { x: 0, z: 0 };
    const steer = () => {
      if (g.phase !== 'playing' || !lifecycle.running()) return;
      let sx = 0, sy = 0;
      if (stick.x * stick.x + stick.y * stick.y > DEAD * DEAD) { sx = stick.x; sy = -stick.y; }
      else {
        sx = (held.has('d') || held.has('arrowright') ? 1 : 0) - (held.has('a') || held.has('arrowleft') ? 1 : 0);
        sy = (held.has('w') || held.has('arrowup') ? 1 : 0) - (held.has('s') || held.has('arrowdown') ? 1 : 0);
      }
      const len = Math.sqrt(sx * sx + sy * sy);
      if (len > 1) { sx /= len; sy /= len; }
      // Forward is where the camera looks; right is to its right (the camera looks along +Z, where +X is on the left).
      const yaw = scene.cameraYaw();
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const x = Math.round((fx * sy - fz * sx) * 100) / 100;
      const z = Math.round((fz * sy + fx * sx) * 100) / 100;
      if (x === sent.x && z === sent.z) return;
      sent = { x, z };
      if (x || z) lifecycle.input();
      g.move(x, z);
    };
    const jump = () => { if (g.phase === 'playing' && lifecycle.running()) { lifecycle.input(); g.jump(); } };
    jumpRef.current = jump;
    stickRef.current = (x, y) => { stick.x = x; stick.y = y; steer(); };

    const reset = () => {
      window.clearTimeout(card);
      setOver(null); setEnded(false); setStars(0); setCallout(null); setLeft(RUN_STEPS * DT);
      milestone = MILESTONE; streak = 0; tick = 6;
      sent = { x: 0, z: 0 };
      g.reset();
      scene.event('reset', g);
      steer(); // a stick or a key still held carries on into the new run
    };
    resetRef.current = reset;
    (window as any).BeyondPlay?.on?.('play_again', reset);

    // The test hook: the checks step the engine through tick(n) and play it through the verbs.
    if (testMode) {
      const cm = (v: number) => Math.round(v * 100);
      registerTestHook({
        moveAtStep: (step: number, x: number, z: number) => g.inputAtStep(step, { verb: 'move', x, z }),
        jumpAtStep: (step: number) => g.inputAtStep(step, { verb: 'jump' }),
        tick: (n: number) => { for (let i = 0; i < n; i++) g.stepOnce(); },
        state: () => ({
          phase: g.phase,
          score: g.score,
          step: g.step,
          hash: g.hash,
          x: cm(g.x), y: cm(g.y), z: cm(g.z),           // centimetres
          vx: cm(g.vx), vy: cm(g.vy), vz: cm(g.vz),     // centimetres a second
          grounded: g.grounded ? 1 : 0,
          on: g.on,
          respawn: g.respawn,
          height: cm(g.height),
          stars: g.stars,
          falls: g.falls,
          // the platform stood on and the next two, where they are now: [index, kind, x, y, z, r, swing middle x, z]
          near: [g.on, g.on + 1, g.on + 2].map((i) => { const p = g.platforms[i]; return [p.i, p.kind, cm(p.x), cm(p.y), cm(p.z), cm(p.r), cm(p.cx), cm(p.cz)]; }),
          // the course planned so far: [kind, x, y, z, r]
          plan: g.platforms.map((p) => [p.kind, cm(p.cx), cm(p.y), cm(p.cz), cm(p.r)]),
        }),
        perf: () => scene.perf(),
        setScore: (n: number) => g.forceScore(n), // the checks show a five-digit score on a phone
        endRun: () => g.endNow(),                 // and reach the end card
        reset,
      });
    }

    // A stick held while the card waited below the fold steers as soon as play may begin.
    const unsteer = lifecycle.on(() => { if (lifecycle.running()) steer(); });
    // The pre-boot hold (the feed boots neighbour cards early) lives in the lifecycle now: nothing steps or acts
    // before Ready, while the card waits below the fold, or while the page is hidden (lifecycle.running()).

    // Keys, as declared in src/beyondplay.config.ts: the move keys are held, Space jumps.
    const unbind = bindKeys(display.keys, {
      move: (down, e) => {
        if (!e) held.clear();
        else { const k = e.key.toLowerCase(); if (down) held.add(k); else held.delete(k); }
        steer();
      },
      jump: (down) => { if (down) jump(); },
    });

    const resize = () => scene.resize(window.innerWidth, window.innerHeight);
    resize();
    window.addEventListener('resize', resize);

    // Accumulator loop: real time in, whole steps out. Test mode never steps here.
    let last = performance.now(); // render clock only; the engine counts steps
    let acc = 0;
    let raf = 0;
    let firstDrawn = false;
    let shownSecs = -1;
    const frame = (now: number) => {
      const dtSec = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!testMode && lifecycle.running()) {
        acc += dtSec * 1000;
        while (acc >= DT_MS) { g.stepOnce(); acc -= DT_MS; }
      }
      steer(); // the camera turned under a held stick: the same push on the screen is a new direction in the world
      scene.draw(g, dtSec);
      // The countdown: the HUD changes once a second, and the last five tick.
      const secs = Math.ceil(g.timeLeft);
      if (secs !== shownSecs) { shownSecs = secs; setLeft(secs); }
      if (g.phase === 'playing' && secs <= 5 && secs < tick && secs > 0) { tick = secs; play('tick', { volume: 0.5 }); }
      if (!firstDrawn) {
        firstDrawn = true;
        lifecycle.firstFrame(); // after the first real draw: the kit says bp_ready once the avatar is in, or at its timeout
        // Everything heavier loads after the first frame; only the avatar holds play, and only up to the timeout.
        lifecycle.need('avatar', scene.loadCharacter(), () => scene.showFallback()); // play waits for it, up to the timeout
        request('player.stats')
          .then((stats) => { const b = stats?.best; if (typeof b === 'number' && (bestRef.current === null || b > bestRef.current)) bestRef.current = b; })
          .catch(() => { /* signed out, or no host: no best yet */ });
        void loadSounds({
          jump: '/assets/library/sfx-modern/movement/jump-1.ogg',
          land: '/assets/library/sfx-modern/movement/land-1.ogg',
          spring: '/assets/library/sfx-modern/movement/spring-bounce-1.ogg',
          star: '/assets/library/sfx-modern/rewards/star-2.ogg',
          checkpoint: '/assets/library/sfx-modern/rewards/unlock-1.ogg',
          milestone: '/assets/library/sfx-modern/flow/combo-up-1.ogg',
          fall: '/assets/library/sfx-modern/movement/dash-1.ogg',
          respawn: '/assets/library/sfx-modern/world/portal-enter-1.ogg',
          tick: '/assets/library/sfx-modern/flow/timer-tick-1.ogg',
          win: '/assets/library/music-modern/stinger/win-1.ogg',
          record: '/assets/library/music-modern/stinger/new-record-1.ogg',
        });
        startMusic('/assets/library/music-modern/loop/synthwave-drive.ogg', { volume: 0.32 });
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      unsteer();
      cancelAnimationFrame(raf);
      window.clearTimeout(card);
      unbind();
      window.removeEventListener('resize', resize);
      scene.dispose();
    };
  }, []);

  // A fall flashes the edges of the screen for a moment.
  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(0), 450);
    return () => clearTimeout(id);
  }, [flash]);

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', touchAction: 'none' }}>
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none' }} />
      <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', boxShadow: 'inset 0 0 90px 30px rgba(255, 61, 139, 0.55)', opacity: flash ? 1 : 0, transition: flash ? 'none' : 'opacity 420ms ease-out' }} />
      <Hud>
        <HudRow
          at="top"
          left={<Stat value={score} large />}
          center={<Timer seconds={left} warnAt={10} />}
          right={<>
            <HudButton icon={muted ? 'mute' : 'sound'} label="Sound" onPress={() => { setMuted(!muted); setMutedState(!muted); }} />
            <Stat icon="star" value={stars} />
          </>}
        />
        <Callout text={callout?.text ?? null} tone={callout?.tone} />
        {!ended && (
          <HudRow
            at="bottom"
            left={<Stick keys="wasd" onMove={(x, y) => stickRef.current(x, y)} />}
            right={<HudButton icon="jump" label="Jump" size={64} lit keyHint="Space" onPress={() => jumpRef.current()} />}
          />
        )}
        <FirstPlayCue {...CUES.platformer({ at: () => centreOf('[aria-label="Jump"]'), keyHint: 'Space' })} />
      </Hud>
      {over && (
        <EndCard
          score={over.score}
          title="Score"
          reason="Time's up"
          best={over.best}
          lines={[`${over.metres} m high`, `${over.stars} stars`, over.falls ? `${over.falls} ${over.falls === 1 ? 'fall' : 'falls'}` : 'No falls']}
          onPlayAgain={() => resetRef.current()}
          onShare={canShare ? () => { request('share', { score: over.score }).catch(() => {}); } : undefined}
        />
      )}
    </div>
  );
}
