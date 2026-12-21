import { useEffect, useRef, useState } from 'react';
import { RunnerGame, DT, type Verb } from './game';
import { RunnerScene } from './scene';
import { challenge, tune } from './beyondplay.config';
import { getMatch } from './beyondplay-kit';
import { haptic } from './haptics';
import { can, onCapabilities, request } from './beyondplay-platform';
import { Callout, CUES, EndCard, FirstPlayCue, Hearts, Hud, HudButton, HudRow, Stat } from './beyondplay-hud';
import { lifecycle, registerTestHook } from './beyondplay-lifecycle';
import { isMuted, loadSounds, play, setMuted, startMusic } from './beyondplay-audio';

// The shell of the runner starter: one canvas, the HUD kit over it, an end card.
// It turns real time into whole engine steps, shows what the engine reports
// (scene, sound, haptics) and never decides gameplay. Swipe left or right to
// change lane, up (or tap) to jump, down to slide; arrows, WASD and Space do the
// same on a keyboard. Keep the loop, the lifecycle calls, the single
// submit, the replay paths and the test hook.
const DT_MS = DT * 1000;
const SWIPE = 24; // pixels before a drag counts as a swipe

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const resetRef = useRef<() => void>(() => {});
  // The first-play cue: a swipe from the road ahead of the runner (clear of the avatar) toward the first coin.
  const cueRef = useRef<{ at: () => { x: number; y: number } | null; coin: () => { x: number; y: number } | null }>({ at: () => null, coin: () => null });
  const [score, setScore] = useState(0);
  const [coins, setCoins] = useState(0);
  const [lives, setLives] = useState(tune.lives);
  const [muted, setMutedState] = useState(isMuted());
  const [callout, setCallout] = useState<string | null>(null);
  const [over, setOver] = useState<null | { score: number; coins: number; metres: number; finished: boolean; reason: string }>(null);
  // canShare is can('share'), kept current by onCapabilities; EndCard gets onShare only when it is true.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => onCapabilities(() => setCanShare(can('share'))), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Test mode, only under ?bp_test=1: the loop draws but never steps; the checks step the engine.
    const testMode = new URLSearchParams(window.location.search).get('bp_test') === '1';
    const scene = new RunnerScene(canvas, testMode);

    const g = new RunnerGame(getMatch()?.seed ?? null, {
      onScoreChange: (s) => { setScore(s); challenge.progress(s); },
      onCoin: (n) => { lifecycle.success(); setCoins(n); play('coin', { volume: 0.5 }); haptic('selection'); }, // the first coin clears the cue
      onMove: (verb) => {
        if (verb === 'jump') { scene.event('jump'); play('jump', { volume: 0.5 }); }
        else if (verb === 'slide') { scene.event('slide'); play('slide', { volume: 0.4 }); }
        haptic('impact-light');
      },
      onLand: () => scene.event('land'),
      onHit: (left) => { setLives(left); scene.event('hit'); play('hit'); haptic('impact-heavy'); },
      onGameOver: (s, finished) => {
        scene.event(finished ? 'win' : 'down');
        play(finished ? 'win' : 'lose');
        haptic(finished ? 'success' : 'error');
        setCallout(null);
        setOver({ score: s, coins: g.coins, metres: Math.floor(g.z), finished, reason: finished ? 'You ran the whole minute' : 'Out of lives' });
        challenge.submit(s); // exactly once per run, through the kit
      },
    });
    const reset = () => { setOver(null); setCoins(0); setCallout(null); g.reset(); setLives(g.lives); scene.event('run'); };
    resetRef.current = reset;
    (window as any).BeyondPlay?.on?.('play_again', reset);

    // The test hook: the checks step the engine through tick(n) and play it through the verbs.
    if (testMode) {
      const at = (verb: Verb) => (step: number) => g.inputAtStep(step, verb);
      registerTestHook({
        leftAtStep: at('left'),
        rightAtStep: at('right'),
        jumpAtStep: at('jump'),
        slideAtStep: at('slide'),
        tick: (n: number) => { for (let i = 0; i < n; i++) g.stepOnce(); },
        state: () => ({
          phase: g.phase,
          score: g.score,
          step: g.step,
          hash: g.hash,
          z: Math.round(g.z * 100),          // centimetres
          lane: g.lane,
          y: Math.round(g.y * 100),
          sliding: g.sliding,
          speed: Math.round(g.speed * 100),  // centimetres a second
          lives: g.lives,
          plan: g.rows.map((r) => [Math.round(r.z * 100), r.cells[0], r.cells[1], r.cells[2]]),
        }),
        perf: () => scene.perf(),
        setScore: (n: number) => g.forceScore(n), // the checks show a five-digit score on a phone
        endRun: () => g.endNow(),                 // and reach the end card
        reset,
      });
    }

    // The pre-boot hold (the feed boots neighbour cards early) lives in the lifecycle now: nothing steps or acts
    // before Ready, while the card waits below the fold, or while the page is hidden (lifecycle.running()).

    // Input: pointer events first (a swipe or a tap), keys as an addition. Every
    // input is recorded and applied by the engine on its next step.
    const act = (verb: Verb) => { if (g.phase === 'playing' && lifecycle.running()) { lifecycle.input(); g[verb](); } };
    let down: { id: number; x: number; y: number; used: boolean } | null = null;
    const onPointerDown = (e: PointerEvent) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, used: false };
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!down || down.id !== e.pointerId || down.used) return;
      const dx = e.clientX - down.x;
      const dy = e.clientY - down.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE) return;
      down.used = true;
      if (Math.abs(dx) > Math.abs(dy)) act(dx < 0 ? 'left' : 'right');
      else act(dy < 0 ? 'jump' : 'slide');
    };
    const onPointerUp = (e: PointerEvent) => {
      if (down && down.id === e.pointerId && !down.used) act('jump'); // a tap jumps
      down = null;
    };
    const KEYS: Record<string, Verb> = { arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', arrowup: 'jump', w: 'jump', ' ': 'jump', arrowdown: 'slide', s: 'slide' };
    const onKeyDown = (e: KeyboardEvent) => {
      const verb = KEYS[e.key.toLowerCase()];
      if (!verb || e.repeat) return;
      e.preventDefault();
      act(verb);
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('keydown', onKeyDown);

    cueRef.current = {
      at: () => (g.phase === 'playing' ? scene.laneOnScreen(g.lane, 0.2, g.z + 9) : null),
      coin: () => {
        const next = g.coinList.find((c) => !c.taken && c.z > g.z + 2);
        return next ? scene.laneOnScreen(next.lane, 0.8, next.z) : null;
      },
    };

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
        void loadSounds({
          coin: '/assets/library/sfx-core/coin/sfx-coin-cluster2.ogg',
          jump: '/assets/library/sfx-core/jump/sfx-jump-38.ogg',
          slide: '/assets/library/sfx-core/jump/sfx-jump-04.ogg',
          hit: '/assets/library/sfx-core/hit/sfx-sounds-impact10.ogg',
          lose: '/assets/library/sfx-core/lose/sfx-sounds-error10.ogg',
          win: '/assets/library/music-core/stinger/win-jingle.ogg',
        });
        startMusic('/assets/library/music-core/loop/chase-level-2.ogg', { volume: 0.35 });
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
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', resize);
      scene.dispose();
    };
  }, []);

  // One word when the last life is left; the kit shows it for a moment.
  useEffect(() => { if (lives === 1 && !over) setCallout('Last life'); }, [lives, over]);

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', touchAction: 'none' }}>
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none' }} />
      <Hud>
        <HudRow
          at="top"
          left={<><Stat value={score} large /><Hearts value={lives} max={Math.max(lives, tune.lives)} /></>}
          right={<>
            <HudButton icon={muted ? 'mute' : 'sound'} label="Sound" onPress={() => { setMuted(!muted); setMutedState(!muted); }} />
            <Stat icon="coin" value={coins} />
          </>}
        />
        <Callout text={callout} tone="danger" />
        <FirstPlayCue {...CUES.runner({ at: () => cueRef.current.at(), toward: () => cueRef.current.coin() ?? cueRef.current.at(), keyHint: '\u2190 \u2192' })} />
      </Hud>
      {over && (
        <EndCard
          score={over.score}
          title={over.finished ? 'Finished' : 'Score'}
          reason={over.reason}
          lines={[`${over.metres} m`, `${over.coins} coins`]}
          onPlayAgain={() => resetRef.current()}
          onShare={canShare ? () => { request('share', { score: over.score }).catch(() => {}); } : undefined}
        />
      )}
    </div>
  );
}
