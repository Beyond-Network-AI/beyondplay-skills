import { useEffect, useRef, useState } from 'react';
import { ParkGame, DT } from './game';
import { ParkScene } from './scene';
import { challenge, display } from './beyondplay.config';
import { getMatch } from './beyondplay-kit';
import { haptic } from './haptics';
import { bindKeys } from './keys';
import { can, onCapabilities, request } from './beyondplay-platform';
import { Callout, centreOf, CUES, EndCard, FirstPlayCue, HUD, Hud, HudButton, HudRow, hudScaleFor, Icon, Stat, Stick, Timer } from './beyondplay-hud';
import { lifecycle, registerTestHook } from './beyondplay-lifecycle';
import { isMuted, loadSounds, play, setMuted, startMusic } from './beyondplay-audio';

// The shell of the explorer starter: one canvas, the HUD kit over it, an end
// card. It turns real time into whole engine steps, shows what the engine
// reports (scene, sound, haptics) and never decides gameplay. The stick moves
// the avatar (camera-relative), the button jumps; WASD or the arrows and Space
// do the same on a keyboard. Keep the loop, the lifecycle calls, the
// single submit, the replay paths and the test hook.
const DT_MS = DT * 1000;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Keys to stick directions: x right, y down, as the HUD's Stick reports them. */
const DIRS: Record<string, [number, number]> = {
  w: [0, -1], arrowup: [0, -1], s: [0, 1], arrowdown: [0, 1],
  a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0],
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const arrowRef = useRef<HTMLDivElement>(null);
  const arrowTurnRef = useRef<HTMLDivElement>(null);
  const resetRef = useRef<() => void>(() => {});
  const stickRef = useRef<(x: number, y: number) => void>(() => {});
  const jumpRef = useRef<() => void>(() => {});
  const [score, setScore] = useState(0);
  const [stars, setStars] = useState(0);
  const [left, setLeft] = useState(60);
  const [muted, setMutedState] = useState(isMuted());
  const [callout, setCallout] = useState<string | null>(null);
  const [over, setOver] = useState<null | { score: number; coins: number; stars: number; bonuses: number; best: number | null }>(null);
  // canShare is can('share'), kept current by onCapabilities; EndCard gets onShare only when it is true.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => onCapabilities(() => setCanShare(can('share'))), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Test mode, only under ?bp_test=1: the loop draws but never steps; the checks step the engine.
    const testMode = new URLSearchParams(window.location.search).get('bp_test') === '1';
    const scene = new ParkScene(canvas, testMode);
    // The player's best from the platform (null for a first run or signed out), raised here when a run beats it.
    const best = { current: null as number | null };
    let calloutTimer = 0;
    const say = (text: string) => {
      setCallout(text);
      window.clearTimeout(calloutTimer);
      calloutTimer = window.setTimeout(() => setCallout(null), 1700);
    };

    const g = new ParkGame(getMatch()?.seed ?? null, {
      onScoreChange: (s) => { setScore(s); challenge.progress(s); },
      onPickup: (kind, x, y, z, streak) => {
        lifecycle.success(); // the first pickup clears the first-play cue
        scene.pop(kind, x, y, z, () => g.cosmeticRng());
        if (kind === 'coin') { play('coin', { volume: 0.45, rate: 1 + Math.min(streak, 10) * 0.04 }); haptic('selection'); }
        else if (kind === 'star') { setStars(g.stars); play('star', { volume: 0.7 }); haptic('impact-medium'); }
        else { play('bonus', { volume: 0.8 }); haptic('success'); say('+25'); }
      },
      onBonus: () => { say('Bonus star'); play('appear', { volume: 0.6 }); haptic('impact-light'); },
      onJump: () => { scene.event('jump', g); play('jump', { volume: 0.4 }); },
      onLand: (speed) => {
        scene.event('land', g, speed);
        if (speed > 6) { play('land', { volume: Math.min(0.6, speed * 0.05) }); if (speed > 11) haptic('impact-light'); }
      },
      onStep: (x, y, z, speed) => { scene.footstep(x, y, z, speed, () => g.cosmeticRng()); play('step', { volume: 0.12, rate: 0.9 + g.cosmeticRng() * 0.25 }); },
      onGameOver: (s) => {
        const before = best.current;
        const record = before !== null && s > before;
        scene.event(record ? 'record' : 'end');
        play(record ? 'record' : 'win');
        haptic('success');
        window.clearTimeout(calloutTimer);
        setCallout(null);
        setOver({ score: s, coins: g.coins, stars: g.stars, bonuses: g.bonuses, best: before });
        best.current = before === null ? s : Math.max(before, s);
        challenge.submit(s); // exactly once per run, through the kit
      },
    });

    // The pre-boot hold (the feed boots neighbour cards early) lives in the lifecycle now: nothing steps or acts
    // before Ready, while the card waits below the fold, or while the page is hidden (lifecycle.running()).

    // Input: the HUD's stick and keys, merged into one stick the engine reads at its next step (keys win while held).
    const stick = { x: 0, y: 0 };
    const held = new Set<string>();
    let sent = { x: 0, y: 0 };
    const steer = () => {
      let x = stick.x, y = stick.y;
      if (held.size) {
        x = 0; y = 0;
        for (const k of held) { const d = DIRS[k]; if (d) { x += d[0]; y += d[1]; } }
        const n = Math.sqrt(x * x + y * y);
        if (n > 0) { x /= n; y /= n; }
      }
      if (x === sent.x && y === sent.y) return;
      sent = { x, y };
      if (g.phase !== 'playing' || !lifecycle.running()) return;
      if (x || y) lifecycle.input();
      g.move(x, y);
    };
    const jump = () => { if (g.phase === 'playing' && lifecycle.running()) { lifecycle.input(); g.jump(); } };
    stickRef.current = (x, y) => { stick.x = x; stick.y = y; steer(); };
    jumpRef.current = jump;
    const unbindKeys = bindKeys(display.keys, {
      move: (down, e) => {
        if (!e) held.clear();
        else if (down) held.add(e.key.toLowerCase());
        else held.delete(e.key.toLowerCase());
        steer();
      },
      jump: (down) => { if (down) jump(); },
    });
    const onPointerDown = (e: PointerEvent) => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); };
    canvas.addEventListener('pointerdown', onPointerDown);

    const reset = () => {
      setOver(null); setStars(0); setCallout(null); setLeft(60);
      g.reset();
      scene.event('start');
      // A stick or a key still held carries into the new run.
      sent = { x: 0, y: 0 };
      steer();
    };
    resetRef.current = reset;
    (window as any).BeyondPlay?.on?.('play_again', reset);

    // The test hook: the checks step the engine through tick(n) and play it through the verbs.
    if (testMode) {
      const cm = (n: number) => Math.round(n * 100);
      registerTestHook({
        // The stick at an exact step: x right, y down, each -1 to 1, held until the next move.
        moveAtStep: (step: number, x: number, y: number) => g.moveAtStep(step, x, y),
        jumpAtStep: (step: number) => g.jumpAtStep(step),
        tick: (n: number) => { for (let i = 0; i < n; i++) g.stepOnce(); },
        state: () => ({
          phase: g.phase,
          score: g.score,
          step: g.step,
          hash: g.hash,
          x: cm(g.x), y: cm(g.y), z: cm(g.z),      // centimetres, the feet
          grounded: g.grounded,
          view: [Math.round(g.viewX * 1000), Math.round(g.viewZ * 1000)], // the camera's heading, a unit vector x 1000
          ref: [Math.round(g.refX * 1000), Math.round(g.refZ * 1000)],    // the heading the held stick is read against
          hold: [Math.round(g.holdX * 1000), Math.round(g.holdY * 1000)], // the held stick's direction (0, 0: let go)
          coins: g.coins, stars: g.stars, bonuses: g.bonuses,
          left: Math.ceil(g.timeLeft),
          taken: g.pickups.map((p) => (p.taken ? 1 : 0)),
          bonus: g.bonus >= 0 ? [cm(g.bonusSpots[g.bonus].x), cm(g.bonusSpots[g.bonus].y), cm(g.bonusSpots[g.bonus].z)] : null,
          plan: g.planList(),                       // [kind, x, y, z] per pickup (0 coin, 1 star), [2, x, y, z] per bonus place
        }),
        perf: () => scene.perf(),
        setScore: (n: number) => g.forceScore(n), // the checks show a five-digit score on a phone
        endRun: () => g.endNow(),                 // and reach the end card
        reset,
      });
    }

    let width = window.innerWidth, height = window.innerHeight;
    const resize = () => { width = window.innerWidth; height = window.innerHeight; scene.resize(width, height); };
    resize();
    window.addEventListener('resize', resize);

    // Accumulator loop: real time in, whole steps out. Test mode never steps here.
    let last = performance.now(); // render clock only; the engine counts steps
    let acc = 0;
    let raf = 0;
    let firstDrawn = false;
    let shownLeft = 60;
    const frame = (now: number) => {
      const dtSec = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!testMode && lifecycle.running()) {
        acc += dtSec * 1000;
        while (acc >= DT_MS) { g.stepOnce(); acc -= DT_MS; }
      }
      scene.draw(g, dtSec);
      // The clock, once a second; the last five tick.
      const s = Math.ceil(g.timeLeft);
      if (s !== shownLeft) {
        shownLeft = s;
        setLeft(s);
        if (s <= 5 && s > 0 && g.phase === 'playing') play('tick', { volume: 0.5 });
      }
      // The pointer toward the bonus star, at the edge of the screen while it is out of view.
      const arrow = arrowRef.current, turn = arrowTurnRef.current;
      if (arrow && turn) {
        const k = hudScaleFor(width, height);
        const p = scene.pointer(g, width, height, [86 * k, 34 * k, 196 * k, 34 * k]);
        if (p) {
          arrow.style.display = 'block';
          arrow.style.transform = `translate(${p.x - 22}px, ${p.y - 22}px)`;
          turn.style.transform = `rotate(${p.angle}rad)`;
        } else arrow.style.display = 'none';
      }
      if (!firstDrawn) {
        firstDrawn = true;
        lifecycle.firstFrame(); // after the first real draw: the kit says bp_ready once the avatar is in, or at its timeout
        // Everything heavier loads after the first frame; only the avatar holds play, and only up to the timeout.
        lifecycle.need('avatar', scene.loadCharacter(), () => scene.showFallback()); // play waits for it, up to the timeout
        request('player.stats').then((stats) => { if (stats && typeof stats.best === 'number') best.current = Math.max(best.current ?? 0, stats.best); }).catch(() => {});
        void loadSounds({
          coin: '/assets/library/sfx-modern/rewards/coin-1.ogg',
          star: '/assets/library/sfx-modern/rewards/star-1.ogg',
          bonus: '/assets/library/sfx-modern/rewards/coin-burst-1.ogg',
          appear: '/assets/library/sfx-modern/flow/power-up-on-1.ogg',
          jump: '/assets/library/sfx-modern/movement/jump-1.ogg',
          land: '/assets/library/sfx-modern/movement/land-1.ogg',
          step: '/assets/library/sfx-modern/movement/footstep-grass-1.ogg',
          tick: '/assets/library/sfx-modern/flow/timer-tick-1.ogg',
          win: '/assets/library/music-modern/stinger/win-1.ogg',
          record: '/assets/library/music-modern/stinger/new-record-1.ogg',
        });
        startMusic('/assets/library/music-modern/loop/synthwave-drive.ogg', { volume: 0.3 });
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(calloutTimer);
      canvas.removeEventListener('pointerdown', onPointerDown);
      unbindKeys();
      window.removeEventListener('resize', resize);
      scene.dispose();
    };
  }, []);

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', touchAction: 'none' }}>
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none' }} />
      {/* Toward the bonus star while it is off screen: a star, and a chevron on the side it lies. */}
      <div ref={arrowRef} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, width: 44, height: 44, display: 'none', pointerEvents: 'none', willChange: 'transform' }}>
        <div style={{ position: 'absolute', inset: 6, borderRadius: 16, background: HUD.smoke, border: `1px solid ${HUD.lit}`, display: 'grid', placeItems: 'center' }}>
          <Icon name="star" size={18} color={HUD.lit} filled />
        </div>
        <div ref={arrowTurnRef} style={{ position: 'absolute', inset: 0 }}>
          <svg width="12" height="16" viewBox="0 0 12 16" style={{ position: 'absolute', right: -9, top: 14 }}>
            <path d="M2 2l8 6-8 6" fill="none" stroke={HUD.lit} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </div>
      <Hud>
        <HudRow
          at="top"
          left={<Stat value={score} large />}
          center={<Timer seconds={left} />}
          right={<>
            <HudButton icon={muted ? 'mute' : 'sound'} label="Sound" onPress={() => { setMuted(!muted); setMutedState(!muted); }} />
            <Stat icon="star" value={stars} />
          </>}
        />
        <Callout text={callout} />
        <HudRow
          at="bottom"
          left={<Stick onMove={(x, y) => stickRef.current(x, y)} keys="wasd" />}
          right={<HudButton icon="jump" label="Jump" size={64} keyHint="Space" onPress={() => jumpRef.current()} />}
        />
        <FirstPlayCue {...CUES.racer({ at: () => centreOf('[data-bp="stick"]'), words: 'Move', keyHint: 'WASD' })} />
      </Hud>
      {over && (
        <EndCard
          score={over.score}
          best={over.best}
          reason="Time's up"
          lines={[plural(over.coins, 'coin', 'coins'), plural(over.stars, 'star', 'stars'), plural(over.bonuses, 'bonus star', 'bonus stars')]}
          onPlayAgain={() => resetRef.current()}
          onShare={canShare ? () => { request('share', { score: over.score }).catch(() => {}); } : undefined}
        />
      )}
    </div>
  );
}
