import { useEffect, useRef, useState } from 'react';
import { TapTimingGame, DESIGN_W, DESIGN_H, DT, ROUNDS, ROUND_STEPS } from './game';
import { challenge, display } from './beyondplay.config';
import { getMatch } from './beyondplay-kit';
import { haptic } from './haptics';
import { can, onCapabilities, request } from './beyondplay-platform';
import { CUES, EndCard, FirstPlayCue, Hud, HudRow, Meter, Stat, type CuePoint } from './beyondplay-hud';
import { SAFE_OPENING_MS, lifecycle, registerTestHook } from './beyondplay-lifecycle';
import { fitDesign, watchViewport } from './viewport';
import { bindKeys } from './keys';
import { HeroScene } from './scene'; // hero

// The shell: one canvas, the hero over it, a HUD, an end card. It converts real
// time into whole engine steps and draws; it never decides gameplay. Replace the
// drawing with your game's and build what shows over it from the HUD kit
// (./beyondplay-hud); keep the loop, the lifecycle calls, the single submit,
// the replay paths and the test hook. The hero (src/scene.ts) is the player's own
// avatar, drawn in 3D on its own canvas; a 2D game with no hero deletes the lines
// marked `hero`, src/scene.ts and the player.avatar entries in the config.
//
// The lifecycle (src/beyondplay-lifecycle.ts) in five calls: need() what the first
// screen waits for (the hero), firstFrame() after the first draw, step only while
// running(), input() on a tap that plays, success() on the first hit. The kit's
// end card marks the run over and its Play again starts the next one. The
// first-play cue rings the gold zone until the first hit.
const DT_MS = DT * 1000;
const SAFE_STEPS = Math.round(SAFE_OPENING_MS / 1000 / DT); // the safe opening, in engine steps

interface Spark { x: number; y: number; vx: number; vy: number; life: number }

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const heroRef = useRef<HTMLCanvasElement>(null); // hero
  const resetRef = useRef<() => void>(() => {});
  const zoneRef = useRef<() => CuePoint | null>(() => null); // where the gold zone is on screen, for the cue
  const [score, setScore] = useState(0);
  const [round, setRound] = useState(0);
  const [over, setOver] = useState<null | { score: number; hits: number; perfects: number }>(null);
  // canShare is can('share'), kept current by onCapabilities; EndCard gets onShare only when it is true.
  // Share only through request('share'): never a share card or a link of the game's own.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => onCapabilities(() => setCanShare(can('share'))), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // Test hook, only under ?bp_test=1. In test mode the loop draws but never
    // steps; the checks step the engine through tick(n).
    const testMode = new URLSearchParams(window.location.search).get('bp_test') === '1';
    // The hero, look only: a device without WebGL plays the game without it.
    let hero: HeroScene | null = null; // hero
    try { hero = heroRef.current ? new HeroScene(heroRef.current, testMode) : null; } catch { hero = null; } // hero

    const sparks: Spark[] = [];
    let flash = 0;
    let shake = 0;
    const g = new TapTimingGame(getMatch()?.seed ?? null, {
      onScoreChange: (s) => { setScore(s); challenge.progress(s); },
      onRoundChange: (r) => setRound(r),
      onHit: (_points, perfect) => {
        lifecycle.success(); // the first hit clears the first-play cue
        flash = 1;
        hero?.event(perfect ? 'perfect' : 'hit'); // hero
        haptic(perfect ? 'success' : 'impact-light');
        for (let i = 0; i < 24; i++) {
          const a = g.cosmeticRng() * Math.PI * 2;
          const sp = 80 + g.cosmeticRng() * 220;
          sparks.push({ x: DESIGN_W / 2, y: DESIGN_H * 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.6 + g.cosmeticRng() * 0.4 });
        }
      },
      onMiss: () => { shake = 6; haptic('warning'); },
      onGameOver: (s) => {
        hero?.event('end'); // hero
        setOver({ score: s, hits: g.hits, perfects: g.perfects });
        challenge.submit(s);            // exactly once per run, through the kit
      },
    });

    const reset = () => {
      setOver(null);
      g.reset();
      hero?.event('reset'); // hero
    };
    resetRef.current = reset;
    (window as any).BeyondPlay?.on?.('play_again', reset);

    // The test hook, only under ?bp_test=1 (registerTestHook does nothing in play). setScore and endRun let the
    // platform's checks show a five-digit score on a phone and reach the end card.
    registerTestHook({
      tapAtStep: (step: number) => g.tapAtStep(step),
      tick: (n: number) => { for (let i = 0; i < n; i++) g.stepOnce(); },
      setScore: (n: number) => g.forceScore(n),
      endRun: () => g.endNow(),
      state: () => ({
        phase: g.phase,
        score: g.score,
        round: g.round,
        step: g.step,
        roundStep: g.roundStep,
        roundSteps: ROUND_STEPS,
        hash: g.hash,
        plan: g.rounds.map((r) => [Math.round(r.zoneStart * 1000), Math.round(r.zoneWidth * 1000), Math.round(r.speed * 10)]),
      }),
      perf: () => hero?.perf() ?? { calls: 0, triangles: 0 }, // hero: its draw calls and triangles, for the performance check
      reset,
    });

    // Input: pointer events only, captured, applied on the next step. Nothing acts before Ready, while the feed card
    // waits below the fold, or while the page is hidden (lifecycle.running(): the pre-boot hold lives there).
    const tap = () => {
      if (g.phase !== 'playing' || !lifecycle.running()) return;
      lifecycle.input();
      g.tap();
    };
    const onPointerDown = (e: PointerEvent) => {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      tap();
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    // Keys on a desktop: the verbs declared in src/beyondplay.config.ts (display.keys), an addition to touch.
    const unbindKeys = bindKeys(display.keys, { tap: (down) => { if (down) tap(); } });

    // Fit the design space to the viewport (letterboxed), device pixel ratio capped at 2 (src/viewport.ts).
    const view = { scale: 1, offX: 0, offY: 0, dpr: 1 }; // the fit, in canvas pixels (CSS pixels times dpr)
    const unwatchViewport = watchViewport((v) => {
      canvas.width = Math.round(v.w * v.dpr);
      canvas.height = Math.round(v.h * v.dpr);
      canvas.style.width = `${v.w}px`;
      canvas.style.height = `${v.h}px`;
      const fit = fitDesign(v, { w: DESIGN_W, h: DESIGN_H });
      view.scale = fit.scale;
      view.offX = fit.offX;
      view.offY = fit.offY;
      view.dpr = v.dpr;
      hero?.resize(v.w, v.h); // hero
    });

    // The gold zone's centre on screen, in CSS pixels: the first-play cue points at it.
    const barX0 = 36, barX1 = DESIGN_W - 36;
    zoneRef.current = () => {
      if (g.phase !== 'playing') return null;
      const r = g.rounds[Math.min(g.round, ROUNDS - 1)];
      const x = view.offX + (barX0 + (barX1 - barX0) * (r.zoneStart + r.zoneWidth / 2)) * view.scale;
      const y = view.offY + DESIGN_H * 0.5 * view.scale;
      return { x: x / view.dpr, y: y / view.dpr };
    };

    const draw = (dtSec: number) => {
      // Backdrop: one gradient over the whole canvas, the bands beside or above the design space
      // included, so a window of any shape shows no seam where the design space ends.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
      grad.addColorStop(0, '#15204a');
      grad.addColorStop(1, '#0b1020');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const jitter = shake > 0 ? (g.cosmeticRng() - 0.5) * shake : 0;
      ctx.setTransform(view.scale, 0, 0, view.scale, view.offX + jitter, view.offY);
      shake = Math.max(0, shake - dtSec * 30);
      flash = Math.max(0, flash - dtSec * 3);

      // The bar, the zone, the marker
      const barY = DESIGN_H * 0.5;
      const r = g.rounds[Math.min(g.round, ROUNDS - 1)];
      ctx.lineCap = 'round';
      ctx.lineWidth = 18;
      ctx.strokeStyle = '#273363';
      ctx.beginPath(); ctx.moveTo(barX0, barY); ctx.lineTo(barX1, barY); ctx.stroke();
      ctx.strokeStyle = flash > 0 ? `rgba(255, 220, 120, ${0.6 + flash * 0.4})` : '#f5b942';
      ctx.beginPath();
      ctx.moveTo(barX0 + (barX1 - barX0) * r.zoneStart, barY);
      ctx.lineTo(barX0 + (barX1 - barX0) * (r.zoneStart + r.zoneWidth), barY);
      ctx.stroke();
      const pos = g.phase === 'playing' ? g.markerAt(g.roundStep) : 0;
      const mx = barX0 + (barX1 - barX0) * pos;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(mx, barY, 14, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7ad7ff';
      ctx.beginPath(); ctx.arc(mx, barY, 7, 0, Math.PI * 2); ctx.fill();

      // Round pips
      for (let i = 0; i < ROUNDS; i++) {
        ctx.fillStyle = i < g.round ? '#f5b942' : i === g.round ? '#ffffff' : '#273363';
        ctx.beginPath(); ctx.arc(DESIGN_W / 2 + (i - (ROUNDS - 1) / 2) * 22, barY + 56, 5, 0, Math.PI * 2); ctx.fill();
      }

      // Sparks (cosmetic)
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life -= dtSec; s.x += s.vx * dtSec; s.y += s.vy * dtSec; s.vy += 300 * dtSec;
        if (s.life <= 0) { sparks.splice(i, 1); continue; }
        ctx.globalAlpha = Math.max(0, s.life);
        ctx.fillStyle = '#ffd98a';
        ctx.fillRect(s.x - 2, s.y - 2, 4, 4);
      }
      ctx.globalAlpha = 1;
    };

    // Accumulator loop: real time in, whole steps out. Test mode never steps here. Nothing steps before Ready (no
    // score, no clock while the hero loads), while the card waits below the fold, or while the page is hidden.
    let last = performance.now(); // render clock only; the engine counts steps
    let acc = 0;
    let raf = 0;
    let firstDrawn = false;
    const frame = (now: number) => {
      const dtSec = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!testMode && lifecycle.running()) {
        // The first run of a load opens safe: its first round waits for the first tap (src/game.ts).
        if (g.step === 0) g.safeSteps = lifecycle.safe() ? SAFE_STEPS : 0;
        acc += dtSec * 1000;
        while (acc >= DT_MS) { g.stepOnce(); acc -= DT_MS; }
      }
      draw(dtSec);
      hero?.draw(dtSec); // hero
      if (!firstDrawn) {
        firstDrawn = true;
        // hero: the avatar loads after the first frame; play waits for it, up to the loading timeout, then the
        // kit's neutral figure stands in. A device without WebGL has no hero and nothing to wait for.
        if (hero) lifecycle.need('avatar', hero.loadCharacter(), () => hero?.showFallback());
        lifecycle.firstFrame(); // after the first real draw: the kit says bp_ready once what it needs has loaded
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onPointerDown);
      unwatchViewport();
      unbindKeys();
      hero?.dispose(); // hero
    };
  }, []);

  return (
    <div style={{ position: 'fixed', inset: 0, overflow: 'hidden', touchAction: 'none' }}>
      <canvas ref={canvasRef} style={{ display: 'block', touchAction: 'none' }} />
      {/* hero: the player's avatar, drawn over the game; touches go through to the game's canvas */}
      <canvas ref={heroRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
      <Hud>
        <HudRow
          at="top"
          center={<Stat value={score} large />}
          wide={<Meter value={Math.min(round + 1, ROUNDS)} max={ROUNDS} label={`${Math.min(round + 1, ROUNDS)} / ${ROUNDS}`} width={160} />}
        />
        {/* The first-play cue: rings the gold zone and taps it until the first hit (first plays in the cue's arm only). */}
        <FirstPlayCue {...CUES.tap({ at: () => zoneRef.current(), words: 'Hit the gold', keyHint: 'Space', ring: 64 })} />
      </Hud>
      {over && (
        <EndCard
          score={over.score}
          reason={`All ${ROUNDS} rounds played`}
          lines={[`${over.hits} hits`, `${over.perfects} perfect`]}
          onPlayAgain={() => resetRef.current()}
          // EndCard: Play again; onShare only when can('share'). A rejected request('share') is ignored.
          onShare={canShare ? () => { request('share', { score: over.score }).catch(() => {}); } : undefined}
        />
      )}
    </div>
  );
}
