// The BeyondPlay HUD kit: the on-screen pieces of a game, already sized for a
// thumb and readable over any scene. Smoke modules, cream ink, one lit colour.
//
//   <Hud>
//     <HudRow at="top" left={<Stat icon="gem" value={gems} />} center={<Timer seconds={left} />}
//             right={<HudButton icon={muted ? 'mute' : 'sound'} label="Sound" onPress={toggle} />} />
//     <HudRow at="bottom" left={<Stick onMove={move} />}
//             right={<HudButton icon="dash" label="Dash" size={64} lit cooldown={cd} onPress={dash} />} />
//   </Hud>
//   <Price amount={150} label="Neon trail" onPress={() => buy('trail-neon')} />   // on a locked item
//   <FirstPlayCue {...CUES.towerDefence({ at: () => ringOnScreen(0) })} />        // teaches the first action
//   <Panel open={garage} title="Garage" onClose={() => setGarage(false)}>...</Panel> // a panel that scrolls
//
// Rules it keeps for you: nothing here starts or pauses a game (the feed card is
// already playing), and nothing explains it in front of play: the one first-play
// cue teaches the first action through doing it (a gesture and at most three
// words, gone after the first success); every control is 44 px or larger; the
// top row clears the notch and the bottom row clears the home bar; a number
// shrinks to fit its cell; motion stops under "reduce motion". Give it at most
// one lit element at a time.
//
// It follows the game's lifecycle (src/beyondplay-lifecycle.ts): a small loading
// mark over the scene while the game preloads, the cue only in play, the end card
// marks the run over and Play again starts the next one, and the 52 and 64 px
// controls and the stick count as the player's input.
//
// Layout: status at the top (what the player has), controls at the bottom (what
// the player does): movement under the left thumb, one 64 px action and at most
// one 52 px second action under the right. Keep the middle of the screen empty.
//
// On a large screen (a landscape or full-screen stage on a desktop) the same HUD
// grows with the stage, up to one and a half times, and stays in the corners. When
// the player uses a keyboard, a control that names its key shows a key cap and the
// stick gives way to its keys, which fade once the player has used them. The host
// owns Full screen, Esc and the key hint line; a game draws none of those.
//
// The platform's checks find the pieces by their data-bp attribute: hud, hud-row,
// stat, timer, hearts, meter, callout, hud-button, stick, price, endcard,
// play-again, panel, panel-back, cue, loading.
//
// PLATFORM-OWNED. Do not edit: the validator compares this file with the template.
// Change its colours with setHudTheme(); ask the platform for a piece it lacks.
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { lifecycle } from './beyondplay-lifecycle';

export interface HudTheme {
  ink: string; lit: string; open: string; danger: string; smoke: string; line: string; font: string;
}
export const HUD: HudTheme = {
  ink: '#f6f2ea',
  lit: '#f2b134',
  open: '#35e0c8',
  danger: '#ff453a',
  smoke: 'rgba(16, 14, 12, 0.62)',
  line: 'rgba(246, 242, 234, 0.16)',
  font: "'Geist', system-ui, -apple-system, sans-serif",
};
/** Change the kit's colours for one game (a partial theme); call once, before the first render. */
export function setHudTheme(theme: Partial<HudTheme>): void { Object.assign(HUD, theme); }

export type Tone = 'plain' | 'lit' | 'open' | 'danger';
const toneColor = (tone: Tone = 'plain') => (tone === 'lit' ? HUD.lit : tone === 'open' ? HUD.open : tone === 'danger' ? HUD.danger : HUD.ink);

const CSS = `
@keyframes bp-hud-pop { 0% { transform: scale(1.28); } 100% { transform: scale(1); } }
@keyframes bp-hud-callout { 0% { opacity: 0; transform: translateY(8px) scale(0.92); } 12% { opacity: 1; transform: none; } 80% { opacity: 1; } 100% { opacity: 0; transform: translateY(-6px); } }
@keyframes bp-hud-rise { 0% { opacity: 0; transform: translateY(16px) scale(0.96); } 100% { opacity: 1; transform: none; } }
@keyframes bp-hud-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
@keyframes bp-hud-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes bp-hud-spin { to { transform: rotate(360deg); } }
@keyframes bp-cue-tap { 0%, 100% { transform: translate(0, 0) scale(1); } 40% { transform: translate(0, 3px) scale(0.86); } 60% { transform: translate(0, 3px) scale(0.86); } }
@keyframes bp-cue-hold { 0% { transform: scale(1); } 25%, 85% { transform: translate(0, 3px) scale(0.86); } 100% { transform: scale(1); } }
@keyframes bp-cue-swipe { 0% { transform: translate(0, 0); opacity: 0; } 15% { opacity: 1; } 70% { transform: translate(var(--bp-cue-dx), var(--bp-cue-dy)); opacity: 1; } 100% { transform: translate(var(--bp-cue-dx), var(--bp-cue-dy)); opacity: 0; } }
@keyframes bp-cue-drag { 0%, 100% { transform: translateX(-34px); } 50% { transform: translateX(34px); } }
@keyframes bp-cue-ring { 0% { transform: scale(0.82); opacity: 0.95; } 100% { transform: scale(1.18); opacity: 0.25; } }
.bp-hud-pop { display: inline-block; animation: bp-hud-pop 150ms cubic-bezier(0.2, 0, 0, 1); }
.bp-hud-press { transition: transform 100ms cubic-bezier(0.2, 0, 0, 1); }
.bp-hud-press:active { transform: scale(0.92); }
@media (hover: hover) { .bp-hud-press:hover { filter: brightness(1.18); } }
[data-bp="cue"][data-bp-flip="1"] [data-bp-hand] { transform: rotate(180deg); }
[data-bp="panel-body"] { scrollbar-width: thin; scrollbar-color: rgba(246, 242, 234, 0.3) transparent; }
@media (prefers-reduced-motion: reduce) { .bp-hud-pop, .bp-hud-callout, .bp-hud-rise, .bp-hud-pulse, .bp-cue-move, .bp-cue-ring, .bp-hud-spin { animation: none !important; } .bp-hud-press { transition: none; } }
`;
// ---------------------------------------------------------------- screen and input
/** How much larger the HUD draws: 1 on a phone, up to 1.5 on a large stage. */
export function hudScaleFor(width: number, height: number): number {
  return Math.max(1, Math.min(1.5, Math.min(width, height) / 480));
}
function useHudScale(): number {
  const [scale, setScale] = useState(() => hudScaleFor(window.innerWidth, window.innerHeight));
  useEffect(() => {
    const on = () => setScale(hudScaleFor(window.innerWidth, window.innerHeight));
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return scale;
}

/** What the player is holding: 'touch' (and a mouse on its own) or 'keys' once a key is pressed. */
export type InputMode = 'touch' | 'keys';
function useInputMode(): InputMode {
  const [mode, setMode] = useState<InputMode>(() => (window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'keys'));
  useEffect(() => {
    const keys = () => setMode('keys');
    const touch = (e: PointerEvent) => { if (e.pointerType === 'touch') setMode('touch'); };
    window.addEventListener('keydown', keys);
    window.addEventListener('pointerdown', touch, true);
    return () => { window.removeEventListener('keydown', keys); window.removeEventListener('pointerdown', touch, true); };
  }, []);
  return mode;
}
const HudContext = createContext<{ scale: number; mode: InputMode }>({ scale: 1, mode: 'touch' });

/** Re-render on every change of the game's lifecycle (a phase, the first success, the boot context). */
function useLifecycle(): typeof lifecycle {
  useSyncExternalStore(lifecycle.on, () => lifecycle.version, () => 0);
  return lifecycle;
}

/** A key as the player sees it on the keyboard. */
function KeyCap({ children, lit }: { children: ReactNode; lit?: boolean }) {
  return (
    <span style={{ minWidth: 22, height: 22, padding: '0 6px', borderRadius: 6, background: lit ? HUD.lit : HUD.ink, color: '#1a1300', fontFamily: HUD.font, fontSize: 12, fontWeight: 700, lineHeight: '22px', textAlign: 'center', boxSizing: 'border-box', boxShadow: '0 2px 0 rgba(0, 0, 0, 0.45)', display: 'inline-block', whiteSpace: 'nowrap' }}>{children}</span>
  );
}

function useHudStyle(): void {
  useEffect(() => {
    if (document.getElementById('bp-hud-style')) return;
    const el = document.createElement('style');
    el.id = 'bp-hud-style';
    el.textContent = CSS;
    document.head.appendChild(el);
  }, []);
}

const module = (height: number): CSSProperties => ({
  height, minWidth: height, borderRadius: height / 2, background: HUD.smoke, border: `1px solid ${HUD.line}`,
  color: HUD.ink, fontFamily: HUD.font, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box',
});

// ---------------------------------------------------------------- icons
// Stroke 2 on a 24 box, the same family as the platform's own glyphs.
const PATHS: Record<string, ReactNode> = {
  heart: <path d="M12 20.5s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 8a4.3 4.3 0 0 1 7.5 2.5c0 5.4-7.5 10-7.5 10z" />,
  gem: <><path d="M6.5 4h11L21 9.5 12 20.5 3 9.5z" /><path d="M3 9.5h18M9 4 7.5 9.5 12 20.5l4.5-11L15 4" /></>,
  coin: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5v9M9.5 9.8c0-1 1-1.8 2.5-1.8s2.5.8 2.5 1.8c0 2.4-5 1.6-5 4.2 0 1 1 2 2.5 2s2.5-.9 2.5-2" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  bolt: <path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z" />,
  star: <path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z" />,
  shield: <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z" />,
  skull: <><path d="M12 3a8 8 0 0 0-5 14.2V20a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-2.8A8 8 0 0 0 12 3z" /><circle cx="9" cy="12" r="1.4" /><circle cx="15" cy="12" r="1.4" /><path d="M10.5 21v-2.5M13.5 21v-2.5" /></>,
  sound: <><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" /><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" /></>,
  mute: <><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" /><path d="m16 9.5 5 5M21 9.5l-5 5" /></>,
  dash: <path d="M4 12h6M4 7.5h3M4 16.5h3M12 6l6 6-6 6M17 6l6 6-6 6" />,
  jump: <path d="M12 20V5M5.5 11.5 12 5l6.5 6.5" />,
  sword: <path d="M19.5 4.5 9 15M19.5 4.5h-5M19.5 4.5v5M6 12l6 6M4.5 19.5l3-3M8.5 17.5l-2 2" />,
  target: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3.5" /><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" /></>,
  flame: <path d="M12 21.5c-3.6 0-6.5-2.7-6.5-6.3 0-3 2-4.7 3-7.2.6 1.5 1.5 2.3 2.5 2.8C11 7.5 12 5 14.5 2.5c.3 3.5 4 5.7 4 10.7 0 4.6-2.9 8.3-6.5 8.3z" />,
  share: <path d="M12 15V3.5M7.5 8 12 3.5 16.5 8M5 13v6a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-6" />,
  replay: <path d="M4 12a8 8 0 1 0 2.6-5.9M4 4.5v4.5h4.5" />,
  back: <path d="M14.5 5.5 8 12l6.5 6.5" />,
};
export type IconName = 'heart' | 'gem' | 'coin' | 'clock' | 'bolt' | 'star' | 'shield' | 'skull' | 'sound' | 'mute' | 'dash' | 'jump' | 'sword' | 'target' | 'flame' | 'share' | 'replay' | 'back';

export function Icon({ name, size = 20, color, filled }: { name: IconName; size?: number; color?: string; filled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? (color ?? 'currentColor') : 'none'} stroke={color ?? 'currentColor'} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none', display: 'block' }}>
      {PATHS[name]}
    </svg>
  );
}

// ---------------------------------------------------------------- layout
/** The overlay. Put it after the canvas; it never takes a touch itself. While the game preloads it shows the kit's
 *  small loading mark (LoadingMark) over the scene. */
export function Hud({ children }: { children?: ReactNode }) {
  useHudStyle();
  const scale = useHudScale();
  const mode = useInputMode();
  // `zoom` scales the layout, not a picture of it: the rows stay on the stage's edges at any size.
  return (
    <HudContext.Provider value={{ scale, mode }}>
      <div data-bp="hud" data-bp-hud="" data-bp-hud-mode={mode} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', fontFamily: HUD.font, color: HUD.ink, WebkitFontSmoothing: 'antialiased', zoom: scale }}>
        {children}
        <LoadingMark />
      </div>
    </HudContext.Provider>
  );
}

/**
 * The kit's own loading state: a small turning ring in the middle of the screen while the game preloads (its hero,
 * the player's avatar, its first screen). Not a loading screen and not a title: no words, nothing hides the scene,
 * it fades in only if loading takes a moment, and it goes the instant the game is ready. <Hud> shows it for you; a
 * game without a Hud may place it itself.
 */
export function LoadingMark() {
  useHudStyle();
  const life = useLifecycle();
  if (life.phase !== 'preload') return null;
  return (
    <div data-bp="loading" role="progressbar" aria-label="Loading" style={{ position: 'absolute', left: '50%', top: '50%', width: 40, height: 40, margin: -20, borderRadius: 20, background: HUD.smoke, border: `1px solid ${HUD.line}`, display: 'grid', placeItems: 'center', opacity: 0, animation: 'bp-hud-fade 300ms 250ms cubic-bezier(0.2, 0, 0, 1) forwards', pointerEvents: 'none' }}>
      <svg className="bp-hud-spin" width={22} height={22} viewBox="0 0 24 24" aria-hidden="true" style={{ animation: 'bp-hud-spin 900ms linear infinite' }}>
        <circle cx="12" cy="12" r="9" fill="none" stroke={HUD.line} strokeWidth={3} />
        <path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke={HUD.lit} strokeWidth={3} strokeLinecap="round" />
      </svg>
    </div>
  );
}

/**
 * A row pinned to the top (status) or the bottom (controls), clear of the notch and the home bar.
 * `wide` is one more line across the full width, toward the middle of the screen: a level bar, a boss bar.
 */
export function HudRow({ at, left, center, right, wide }: { at: 'top' | 'bottom'; left?: ReactNode; center?: ReactNode; right?: ReactNode; wide?: ReactNode }) {
  const edge: CSSProperties = at === 'top'
    ? { top: 'max(12px, env(safe-area-inset-top))', alignItems: 'flex-start' }
    : { bottom: 'max(20px, calc(env(safe-area-inset-bottom) + 12px))', alignItems: 'flex-end' };
  const cell = (justify: string): CSSProperties => ({ display: 'flex', flexDirection: 'column', gap: 8, alignItems: justify, minWidth: 0 });
  // The middle cell takes at most 46% of the row, so a long number there can never push its neighbours off the
  // phone; each cell's Stat shrinks its number to fit the cell it is given.
  return (
    <div data-bp="hud-row" data-bp-at={at} style={{ position: 'absolute', left: 'max(12px, env(safe-area-inset-left))', right: 'max(12px, env(safe-area-inset-right))', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) fit-content(46%) minmax(0, 1fr)', gap: 8, ...edge }}>
      <div data-bp-cell="left" style={cell('flex-start')}>{left}</div>
      <div data-bp-cell="center" style={cell('center')}>{center}</div>
      <div data-bp-cell="right" style={cell('flex-end')}>{right}</div>
      {wide && <div style={{ gridColumn: '1 / -1', gridRow: at === 'top' ? 2 : 1, display: 'flex', justifyContent: 'center' }}>{wide}</div>}
    </div>
  );
}

/** Several pieces side by side inside one cell of a row; they wrap onto a second line rather than run into the
 *  next cell on a narrow phone (a second Stat goes to its own line when the two do not fit side by side). */
export function HudGroup({ children, gap = 8 }: { children?: ReactNode; gap?: number }) {
  return <div data-bp="hud-group" style={{ display: 'flex', flexWrap: 'wrap', gap, alignItems: 'center', maxWidth: '100%', minWidth: 0 }}>{children}</div>;
}

// ---------------------------------------------------------------- status
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/** The smallest a Stat's number is drawn to fit its cell, in px: the kit's minimum text size. */
const FIT_MIN = 12;

/**
 * Shrink a number to the room its pill has: measured at its full size, then drawn just small enough that the pill
 * (at most its cell's width) holds it. Measured again when the number, the cell or the window changes.
 */
function useFitText(text: string, base: number): { box: RefObject<HTMLDivElement>; number: RefObject<HTMLSpanElement>; size: number } {
  const box = useRef<HTMLDivElement>(null);
  const number = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState(base);
  useLayoutEffect(() => {
    const el = box.current;
    const span = number.current;
    if (!el || !span) return;
    const fit = () => {
      span.style.fontSize = `${base}px`;
      const over = el.scrollWidth - el.clientWidth;
      const width = span.offsetWidth;
      const next = over > 0 && width > 0 ? Math.max(FIT_MIN, Math.floor((base * Math.max(0, width - over - 1)) / width)) : base;
      span.style.fontSize = `${next}px`;
      setSize(next);
    };
    fit();
    // The cell changes width when the window does, and when what sits beside it changes.
    const cell = el.closest('[data-bp-cell]') ?? el.parentElement;
    let ro: ResizeObserver | null = null;
    try { ro = new ResizeObserver(fit); if (cell) ro.observe(cell); } catch { /* an old browser: the window's resize still refits */ }
    window.addEventListener('resize', fit);
    return () => { ro?.disconnect(); window.removeEventListener('resize', fit); };
  }, [text, base]);
  return { box, number, size };
}

/** A number the player has: score, gems, a streak. It pops when it changes, and shrinks to fit its cell (99,999 on a
 *  390 px phone never runs into its neighbours). */
export function Stat({ icon, value, label, tone = 'plain', large }: { icon?: IconName; value: number | string; label?: string; tone?: Tone; large?: boolean }) {
  const text = typeof value === 'number' ? fmt(value) : value;
  const { box, number, size } = useFitText(text, large ? 24 : 18);
  return (
    <div ref={box} data-bp="stat" style={{ ...module(44), justifyContent: 'flex-start', maxWidth: '100%', overflow: 'hidden', whiteSpace: 'nowrap', padding: icon ? '0 16px 0 12px' : '0 16px', gap: 6 }}>
      {icon && <Icon name={icon} size={20} color={tone === 'plain' ? HUD.lit : toneColor(tone)} filled={icon === 'heart' || icon === 'gem' || icon === 'star' || icon === 'bolt' || icon === 'flame'} />}
      <span ref={number} key={text} className="bp-hud-pop" data-bp-fit="" style={{ fontSize: size, fontWeight: 700, letterSpacing: -0.4, fontVariantNumeric: 'tabular-nums', color: toneColor(tone), flex: 'none' }}>{text}</span>
      {label && <span style={{ fontSize: 12, fontWeight: 500, letterSpacing: 0.4, opacity: 0.7, textTransform: 'uppercase', flex: 'none' }}>{label}</span>}
    </div>
  );
}

/** Time left, m:ss. Turns to the danger colour and pulses for the last seconds. With `up`, time spent
 *  instead (a clock that counts up from 0:00 and never warns). */
export function Timer({ seconds, warnAt = 10, up = false }: { seconds: number; warnAt?: number; up?: boolean }) {
  const s = Math.max(0, up ? Math.floor(seconds) : Math.ceil(seconds));
  const warn = !up && s <= warnAt;
  return (
    <div data-bp="timer" style={{ ...module(44), padding: '0 16px', gap: 6, borderColor: warn ? HUD.danger : HUD.line }}>
      <span className={warn ? 'bp-hud-pulse' : undefined} style={{ fontSize: 20, fontWeight: 700, letterSpacing: -0.4, fontVariantNumeric: 'tabular-nums', color: warn ? HUD.danger : HUD.ink, animation: warn ? 'bp-hud-pulse 700ms ease-in-out infinite' : undefined }}>
        {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
      </span>
    </div>
  );
}

/** Lives as hearts: filled for what is left, hollow for what is lost. Up to about six. */
export function Hearts({ value, max }: { value: number; max: number }) {
  return (
    <div role="img" data-bp="hearts" aria-label={`${value} of ${max} lives`} style={{ ...module(44), padding: '0 14px', gap: 4 }}>
      {Array.from({ length: max }, (_, i) => (
        <Icon key={i} name="heart" size={18} color={i < value ? HUD.danger : 'rgba(246, 242, 234, 0.3)'} filled={i < value} />
      ))}
    </div>
  );
}

/** A bar for anything with a full and an empty: level progress, a boss, a charge. */
export function Meter({ value, max, label, tone = 'lit', width = 220 }: { value: number; max: number; label?: string; tone?: Tone; width?: number }) {
  const part = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div data-bp="meter" style={{ ...module(28), padding: '0 10px', gap: 8, width, maxWidth: '100%' }}>
      {label && <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: 0.4, textTransform: 'uppercase', flex: 'none' }}>{label}</span>}
      <div style={{ flex: 1, height: 6, borderRadius: 3, background: 'rgba(246, 242, 234, 0.18)', overflow: 'hidden' }}>
        <div style={{ width: `${part * 100}%`, height: '100%', borderRadius: 3, background: toneColor(tone), transition: 'width 200ms cubic-bezier(0.2, 0, 0, 1)' }} />
      </div>
    </div>
  );
}

/** A short word in the middle of the screen for a moment: "Boss", "Combo x4", or the word that matters right now
 *  ("Duck!"), an in-play cue. One at a time; never a sentence of instructions. */
export function Callout({ text, tone = 'lit' }: { text: string | null; tone?: Tone }) {
  if (!text) return null;
  return (
    <div data-bp="callout" style={{ position: 'absolute', left: 0, right: 0, top: '22%', display: 'flex', justifyContent: 'center' }}>
      <div key={text} className="bp-hud-callout" style={{ ...module(44), padding: '0 20px', fontSize: 17, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', color: toneColor(tone), animation: 'bp-hud-callout 1600ms cubic-bezier(0.2, 0, 0, 1) forwards' }}>
        {text}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- controls
/**
 * A round control: 44 for the top row, 52 for a second action, 64 for the main one.
 * It fires on touch-down, so an action is never a frame late. `cooldown` (1 just used,
 * 0 ready) draws the ring; `lit` marks the one control that matters right now (glow
 * what to touch: the in-play cue for a control). A 52 or 64 px action counts as the
 * player's input for the lifecycle; a 44 px top-row control (sound) does not.
 */
export function HudButton({ icon, label, onPress, size = 44, lit, cooldown = 0, disabled, keyHint }: { icon: IconName; label: string; onPress: () => void; size?: 44 | 52 | 64; lit?: boolean; cooldown?: number; disabled?: boolean; /** The key that does the same, as printed on it: "Space", "Shift", "E". Shown while the player uses a keyboard. */ keyHint?: string }) {
  const { mode } = useContext(HudContext);
  const ready = cooldown <= 0 && !disabled;
  const r = size / 2 - 3;
  const round = 2 * Math.PI * r;
  return (
    <button
      type="button"
      aria-label={label}
      className="bp-hud-press"
      data-bp="hud-button"
      onPointerDown={(e) => { e.stopPropagation(); if (!ready) return; if (size >= 52) lifecycle.input(); onPress(); }}
      style={{ ...module(size), position: 'relative', padding: 0, pointerEvents: 'auto', touchAction: 'none', cursor: 'pointer', opacity: disabled ? 0.4 : 1, borderColor: lit && ready ? HUD.lit : HUD.line, boxShadow: lit && ready ? `0 0 0 3px ${HUD.lit}59` : 'none', color: lit && ready ? HUD.lit : HUD.ink }}
    >
      <Icon name={icon} size={size >= 64 ? 28 : 24} />
      {cooldown > 0 && (
        <svg width={size} height={size} style={{ position: 'absolute', inset: -1, transform: 'rotate(-90deg)' }} aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={HUD.lit} strokeWidth={3} strokeLinecap="round" strokeDasharray={round} strokeDashoffset={round * Math.min(1, cooldown)} />
        </svg>
      )}
      {keyHint && mode === 'keys' && (
        <span style={{ position: 'absolute', left: '50%', bottom: -10, transform: 'translateX(-50%)' }}><KeyCap lit={lit && ready}>{keyHint}</KeyCap></span>
      )}
    </button>
  );
}

/** The platform's coin: the one mark that means B-Bucks. */
function Coin({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={{ flex: 'none', display: 'block' }}>
      <defs>
        <radialGradient id="bp-hud-coin" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#0441ff" /><stop offset="1" stopColor="#1da5ff" />
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="32" fill="url(#bp-hud-coin)" />
      <path d="M37.3 32.82L49.08 42.71M37.3 32.82L37.88 43.88M37.3 32.82L20.9 48.94M37.3 32.82L25.96 32.03M37.3 32.82L20.13 15.65M37.3 32.82L36.74 20.01M37.3 32.82L48.67 20.42M37.3 32.82L49.04 31.9" fill="none" stroke="#fff" strokeWidth={6.4} strokeLinecap="round" />
    </svg>
  );
}

/**
 * The price of a locked item, in B-Bucks: the platform's coin and the amount. Put it on the item
 * (after game over, or behind a small control: never before the first run) and call buy(id) from
 * ./beyondplay-store in `onPress`; the platform's own sheet does the rest. An item the player owns
 * shows "Owned" and takes no press. Never write a price in money and never draw a payment screen.
 */
export function Price({ amount, owned, onPress, label }: { amount: number; owned?: boolean; onPress?: () => void; /** What the press buys, for a screen reader: "Neon trail". */ label?: string }) {
  const text = owned ? 'Owned' : fmt(amount);
  return (
    <button
      type="button"
      data-bp="price"
      aria-label={owned ? `${label ?? 'Item'}: owned` : `${label ?? 'Item'}: ${fmt(amount)} B-Bucks`}
      className={owned ? undefined : 'bp-hud-press'}
      disabled={owned}
      onPointerDown={(e) => { e.stopPropagation(); if (!owned && onPress) onPress(); }}
      style={{ ...module(44), padding: owned ? '0 16px' : '0 16px 0 12px', gap: 6, pointerEvents: 'auto', touchAction: 'none', cursor: owned ? 'default' : 'pointer', color: owned ? HUD.open : HUD.ink }}
    >
      {!owned && <Coin size={20} />}
      <span style={{ fontSize: 16, fontWeight: 700, letterSpacing: -0.2, fontVariantNumeric: 'tabular-nums' }}>{text}</span>
    </button>
  );
}

/**
 * A thumb stick: touch anywhere in its pad and drag. `onMove` gets x and y from -1 to 1
 * (y up is negative) on every change and (0, 0) on release. Feed the value to the engine
 * at the next step; never move the player from here. Name the keys that move the player
 * (`keys`) and, while the player uses a keyboard, the stick gives way to those keys, which
 * fade after the first press. The game reads the keys itself (and reports them with lifecycle.input());
 * a touch on the stick counts as the player's input for the lifecycle.
 */
export function Stick({ onMove, size = 132, keys }: { onMove: (x: number, y: number) => void; size?: number; keys?: 'wasd' | 'arrows' }) {
  const { scale, mode } = useContext(HudContext);
  const [knob, setKnob] = useState({ x: 0, y: 0, held: false });
  const origin = useRef<{ id: number; x: number; y: number } | null>(null);
  const reach = size / 2 - 26;
  const move = (cx: number, cy: number) => {
    const o = origin.current;
    if (!o) return;
    let dx = (cx - o.x) / scale;
    let dy = (cy - o.y) / scale;
    const d = Math.hypot(dx, dy);
    if (d > reach) { dx = (dx / d) * reach; dy = (dy / d) * reach; }
    setKnob({ x: dx, y: dy, held: true });
    onMove(dx / reach, dy / reach);
  };
  const end = () => { origin.current = null; setKnob({ x: 0, y: 0, held: false }); onMove(0, 0); };
  if (keys && mode === 'keys') return <MoveKeys keys={keys} />;
  return (
    <div
      role="application"
      aria-label="Move"
      data-bp="stick"
      onPointerDown={(e) => {
        e.stopPropagation();
        lifecycle.input();
        // The stick starts where the thumb lands: no need to find its centre.
        origin.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => { if (origin.current?.id === e.pointerId) move(e.clientX, e.clientY); }}
      onPointerUp={end}
      onPointerCancel={end}
      style={{ width: size, height: size, borderRadius: size / 2, background: 'rgba(16, 14, 12, 0.34)', border: `1px solid ${HUD.line}`, position: 'relative', pointerEvents: 'auto', touchAction: 'none', boxSizing: 'border-box' }}
    >
      <div style={{ position: 'absolute', left: '50%', top: '50%', width: 52, height: 52, margin: -26, borderRadius: 26, background: knob.held ? HUD.lit : HUD.ink, opacity: knob.held ? 1 : 0.85, transform: `translate(${knob.x}px, ${knob.y}px)`, boxShadow: knob.held ? `0 0 0 3px ${HUD.lit}59` : '0 2px 8px rgba(0, 0, 0, 0.35)' }} />
    </div>
  );
}

const MOVE_KEYS: Record<'wasd' | 'arrows', { caps: [string, string, string, string]; keys: string[] }> = {
  wasd: { caps: ['W', 'A', 'S', 'D'], keys: ['w', 'a', 's', 'd'] },
  arrows: { caps: ['\u2191', '\u2190', '\u2193', '\u2192'], keys: ['arrowup', 'arrowleft', 'arrowdown', 'arrowright'] },
};
/** The movement keys, drawn as the player finds them on the keyboard; gone once one is pressed. */
function MoveKeys({ keys }: { keys: 'wasd' | 'arrows' }) {
  const [used, setUsed] = useState(false);
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (MOVE_KEYS[keys].keys.includes(e.key.toLowerCase())) setUsed(true); };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [keys]);
  const [up, left, down, right] = MOVE_KEYS[keys].caps;
  return (
    <div aria-hidden="true" data-bp="stick" style={{ ...module(44), height: 'auto', borderRadius: 16, padding: 10, display: 'grid', gridTemplateColumns: 'repeat(3, 22px)', gap: 4, opacity: used ? 0 : 1, transition: 'opacity 600ms cubic-bezier(0.2, 0, 0, 1)' }}>
      <span /><KeyCap>{up}</KeyCap><span />
      <KeyCap>{left}</KeyCap><KeyCap>{down}</KeyCap><KeyCap>{right}</KeyCap>
    </div>
  );
}

// ---------------------------------------------------------------- end card
/** How long after the end card shows before Enter or Space press Play again: the key that ended the run (a jump
 *  held as the player fell) must not start the next one at once. */
export const END_CARD_KEY_GUARD_MS = 600;

/** A key pressed in a text field is the field's. */
const inField = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * The end of a run: the title and, when the run beat the best, a "New best" badge beside it; the score; the best
 * before this run; an optional `reason` line (what ended the run: "The Bear Storm caught you"); up to three short
 * lines; then Play again, which a tap, Enter or Space presses (the keys from 600 ms after the card shows). Pass
 * `onShare` only when can('share') is true. Pass `lowerIsBetter` when fewer wins (moves, seconds, strokes), as the
 * challenge declares it, so "New best" shows for a lower score.
 *
 * The best it compares with is the platform's (player.stats, read by the kit when the run started), so a game that
 * saves its best late can never show a wrong "New best"; `best` is the fallback where the platform does not answer
 * (signed out, a local run), and earlier runs of this visit count too. Showing the card marks the run over for the
 * lifecycle, and Play again starts the next run (the game's onPlayAgain still resets it).
 */
export function EndCard({ score, title = 'Score', best, lines = [], reason, lowerIsBetter = false, onPlayAgain, onShare, children }: { score: number; title?: string; best?: number | null; lines?: string[]; /** What ended the run, in a few words: "The Bear Storm caught you". */ reason?: string; lowerIsBetter?: boolean; onPlayAgain: () => void; onShare?: () => void; children?: ReactNode }) {
  useHudStyle();
  const scale = useHudScale();
  const mode = useInputMode();
  const { previousBest, record } = useMemo(() => lifecycle.result(score, { best, lowerIsBetter }), [score, best, lowerIsBetter]);
  const again = useRef(onPlayAgain);
  again.current = onPlayAgain;
  const pressed = useRef(false);
  const playAgain = () => {
    if (pressed.current) return;
    pressed.current = true;
    lifecycle.replay();
    again.current();
  };
  useEffect(() => {
    pressed.current = false;
    lifecycle.over();
    const shownAt = performance.now();
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || inField(e.target) || !(e.key === 'Enter' || e.key === ' ' || e.code === 'Space')) return;
      // The card has the keyboard while it shows: the key never reaches the game's own handlers.
      e.preventDefault();
      e.stopImmediatePropagation();
      if (performance.now() - shownAt < END_CARD_KEY_GUARD_MS) return;
      playAgain();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pill = (primary: boolean): CSSProperties => ({
    height: 52, padding: '0 28px', borderRadius: 26, border: primary ? 0 : `1px solid ${HUD.line}`, background: primary ? HUD.lit : 'transparent',
    color: primary ? '#1a1300' : HUD.ink, fontFamily: HUD.font, fontSize: 17, fontWeight: 700, letterSpacing: -0.2, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, touchAction: 'manipulation', cursor: 'pointer', width: '100%', position: 'relative',
  });
  return (
    <div data-bp="endcard" data-bp-record={record ? '1' : '0'} style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(0, 0, 0, 0.78)', fontFamily: HUD.font, color: HUD.ink, pointerEvents: 'auto', padding: 24 }}>
      <div className="bp-hud-rise" style={{ zoom: scale, width: '100%', maxWidth: 320, textAlign: 'center', padding: '28px 24px 24px', borderRadius: 28, background: 'rgba(24, 22, 20, 0.96)', border: `1px solid ${HUD.line}`, animation: 'bp-hud-rise 340ms cubic-bezier(0.2, 0, 0, 1)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'wrap', minHeight: 22 }}>
          <span data-bp="endcard-title" style={{ fontSize: 12, fontWeight: 600, letterSpacing: 1.6, textTransform: 'uppercase', color: 'rgba(246, 242, 234, 0.6)' }}>{title}</span>
          {record && <span data-bp="endcard-best" style={{ height: 22, padding: '0 9px', borderRadius: 11, background: HUD.lit, color: '#1a1300', fontSize: 11, fontWeight: 700, letterSpacing: 1.2, textTransform: 'uppercase', display: 'inline-flex', alignItems: 'center' }}>New best</span>}
        </div>
        <div style={{ fontSize: 56, lineHeight: '60px', fontWeight: 700, letterSpacing: -2, fontVariantNumeric: 'tabular-nums', marginTop: 4, color: record ? HUD.lit : HUD.ink }}>{fmt(score)}</div>
        {previousBest !== null && !record && <div style={{ fontSize: 14, opacity: 0.6, marginTop: 2 }}>Best {fmt(previousBest)}</div>}
        {reason && <div data-bp="endcard-reason" style={{ fontSize: 15, fontWeight: 600, marginTop: 10, color: HUD.ink, opacity: 0.88 }}>{reason}</div>}
        {lines.length > 0 && (
          <div style={{ marginTop: 16, paddingTop: 14, borderTop: `1px solid ${HUD.line}`, display: 'grid', gap: 6 }}>
            {lines.slice(0, 3).map((line) => <div key={line} style={{ fontSize: 15, opacity: 0.8 }}>{line}</div>)}
          </div>
        )}
        {children}
        <div style={{ display: 'grid', gap: 10, marginTop: 22 }}>
          <button type="button" data-bp="play-again" className="bp-hud-press" onPointerUp={playAgain} style={pill(true)}>
            <Icon name="replay" size={20} />Play again
            {mode === 'keys' && <span style={{ position: 'absolute', right: 14 }}><KeyCap>Enter</KeyCap></span>}
          </button>
          {onShare && <button type="button" className="bp-hud-press" onPointerUp={onShare} style={pill(false)}><Icon name="share" size={20} />Share</button>}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- panel
/**
 * A panel over the play (a garage, settings, a picker after game over): it scrolls on its own by touch and wheel
 * inside the page that never scrolls, keeps Back pinned at its top, and closes three ways: Back, Escape, and a tap
 * outside it (it leaves a band above and below it on a phone for that tap). Render it only while it is open (or pass `open`). It never pauses the game by itself.
 *
 *   {garage && <Panel title="Garage" onClose={() => setGarage(false)}>{looks.map(...)}</Panel>}
 */
export function Panel({ open = true, title, onClose, backLabel = 'Back', maxWidth = 420, children }: { open?: boolean; title?: string; onClose: () => void; backLabel?: string; maxWidth?: number; children?: ReactNode }) {
  useHudStyle();
  const close = useRef(onClose);
  close.current = onClose;
  const body = useRef<HTMLDivElement>(null);
  const downOutside = useRef(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close.current();
    };
    window.addEventListener('keydown', onKey, true);
    // The page blocks scrolling (touch-action and the feed's touch guard); the panel's own list scrolls natively, and
    // its touches and wheel turns stop here so no game handler cancels them.
    const el = body.current;
    const stop = (e: Event) => e.stopPropagation();
    el?.addEventListener('touchmove', stop, { passive: true });
    el?.addEventListener('wheel', stop, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKey, true);
      el?.removeEventListener('touchmove', stop);
      el?.removeEventListener('wheel', stop);
    };
  }, [open]);
  if (!open) return null;
  return (
    <div
      data-bp="panel-backdrop"
      onPointerDown={(e) => { e.stopPropagation(); downOutside.current = e.target === e.currentTarget; }}
      onPointerUp={(e) => { e.stopPropagation(); if (downOutside.current && e.target === e.currentTarget) close.current(); downOutside.current = false; }}
      style={{ position: 'absolute', inset: 0, zIndex: 10, background: 'rgba(0, 0, 0, 0.62)', pointerEvents: 'auto', touchAction: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box', padding: 'max(48px, calc(env(safe-area-inset-top) + 24px)) max(16px, env(safe-area-inset-right)) max(48px, calc(env(safe-area-inset-bottom) + 24px)) max(16px, env(safe-area-inset-left))', fontFamily: HUD.font, color: HUD.ink }}
    >
      <div data-bp="panel" role="dialog" aria-modal="true" aria-label={title ?? backLabel} style={{ width: '100%', maxWidth, maxHeight: '100%', display: 'flex', flexDirection: 'column', borderRadius: 24, background: 'rgba(24, 22, 20, 0.97)', border: `1px solid ${HUD.line}`, overflow: 'hidden', boxSizing: 'border-box' }}>
        <div style={{ flex: 'none', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderBottom: `1px solid ${HUD.line}` }}>
          <button type="button" data-bp="panel-back" className="bp-hud-press" aria-label={backLabel} onPointerUp={(e) => { e.stopPropagation(); close.current(); }} style={{ ...module(44), padding: '0 16px 0 10px', gap: 4, pointerEvents: 'auto', touchAction: 'manipulation', cursor: 'pointer', fontSize: 15, fontWeight: 600 }}>
            <Icon name="back" size={20} />{backLabel}
          </button>
          {title && <div style={{ flex: 1, minWidth: 0, fontSize: 17, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>}
        </div>
        <div ref={body} data-bp="panel-body" style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', touchAction: 'pan-y', WebkitOverflowScrolling: 'touch', padding: 16, boxSizing: 'border-box' } as CSSProperties}>
          {children}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- first-play cue
/** A point on the screen in CSS pixels, from the top left of the window. */
export interface CuePoint { x: number; y: number }
/** Where a cue points: a point, a function that answers one every frame (a moving target projected from the scene;
 *  null hides the cue for that frame), or an element (its centre). */
export type CueTarget = CuePoint | (() => CuePoint | null | undefined) | RefObject<Element | null>;
/** What the hand shows: a tap, a press held, a swipe toward a direction or a point, a drag from side to side (steer). */
export type CueGesture = 'tap' | 'hold' | 'swipe' | 'drag';
export interface CueProps {
  at: CueTarget;
  gesture?: CueGesture;
  /** For a swipe: the direction, or the point the swipe goes toward (the first collectible). Default 'up'. */
  toward?: 'left' | 'right' | 'up' | 'down' | CueTarget;
  /** At most three words ("Build here"); more are cut to the first three. */
  words?: string;
  /** For a keyboard player, the key cap shown in place of the hand ("Space", "\u2190 \u2192"). */
  keyHint?: string;
  /** A ring that pulses around the target (a build ring, a target), its diameter in px. */
  ring?: number;
  /** Ticks across the ring: a target to hit. */
  target?: boolean;
}

/** The centre of an element on the screen, for a cue's `at`: centreOf('[data-bp="stick"]') points at the stick,
 *  centreOf('[aria-label="Jump"]') at the Jump button. Null while it is not drawn. */
export function centreOf(target: string | Element | null): CuePoint | null {
  const el = typeof target === 'string' ? (typeof document === 'undefined' ? null : document.querySelector(target)) : target;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width || r.height ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
}

/** At most three words. */
export const cueWords = (words?: string) => (words ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 3).join(' ');
/** The share of the screen a cue may cover at most. */
export const CUE_MAX_SHARE = 0.15;

const DIRS = { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, up: { x: 0, y: -1 }, down: { x: 0, y: 1 } } as const;
function pointOf(t: CueTarget | undefined): CuePoint | null {
  if (!t) return null;
  if (typeof t === 'function') { const p = t(); return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null; }
  if ('current' in t) {
    const el = t.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width || r.height ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }
  return t;
}
const intersects = (a: DOMRect | { left: number; top: number; right: number; bottom: number }, b: { left: number; top: number; right: number; bottom: number }) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** The hand: a pointing finger, its fingertip at (14, 2) of its 44 px box. */
function Hand() {
  return (
    <svg width={44} height={44} viewBox="0 0 44 44" aria-hidden="true" style={{ display: 'block', filter: 'drop-shadow(0 2px 6px rgba(0, 0, 0, 0.5))' }}>
      <path d="M14 3.5c-2 0-3.5 1.6-3.5 3.6v17.2l-2.6-2.4c-1.5-1.4-3.8-1.3-5.1.2-1.2 1.4-1.1 3.4.1 4.7l9.4 10.2c1.8 2 4.4 3.1 7.1 3.1h8.3c5 0 9-4 9-9V21.5c0-1.9-1.5-3.4-3.4-3.4s-3.4 1.5-3.4 3.4v-1.2c0-1.9-1.5-3.4-3.4-3.4s-3.4 1.5-3.4 3.4v-1c0-1.9-1.5-3.4-3.4-3.4-.6 0-1.1.1-1.6.4V7.1c0-2-1.5-3.6-3.5-3.6z" fill={HUD.ink} stroke="#1a1300" strokeWidth={1.6} strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The first-play cue: an animated hand (or, for a keyboard player, the key) and at most three words, anchored to the
 * screen point or element the game names (the first build ring, the first coin). It teaches the first action by
 * doing it, never in front of play, and it shows only when the platform says this is the player's first play and the
 * player is in the cue's arm (bp_first=1 and bp_cue=1), only while a run is in play (never while the game preloads,
 * never while a feed card waits below the fold), and only until the first success (lifecycle.success(): a tap
 * elsewhere does not clear it). It comes back once if the player then stops for a while. It covers under 15% of the
 * screen and keeps out of the HUD rows. One per game: put it inside <Hud>. The genre presets are CUES.
 */
export function FirstPlayCue(props: CueProps) {
  useHudStyle();
  const life = useLifecycle();
  if (!life.cueVisible() || typeof document === 'undefined') return null;
  return createPortal(<CueMark {...props} />, document.body);
}

function CueMark({ at, gesture = 'tap', toward = 'up', words, keyHint, ring, target }: CueProps) {
  const { scale, mode } = useContext(HudContext);
  const box = useRef<HTMLDivElement>(null);
  const hand = useRef<HTMLDivElement>(null);
  const ringEl = useRef<HTMLDivElement>(null);
  const spec = useRef({ at, toward });
  spec.current = { at, toward };
  const text = cueWords(words);
  const keys = mode === 'keys' && !!keyHint;
  useEffect(() => {
    let raf = 0;
    const place = () => {
      raf = requestAnimationFrame(place);
      const el = box.current;
      if (!el) return;
      const p = pointOf(spec.current.at);
      if (!p) { el.style.opacity = '0'; if (ringEl.current) ringEl.current.style.opacity = '0'; return; }
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      // Under 15% of the screen at any size: the hand and its words, the path the hand travels and the ring.
      const travel = gesture === 'swipe' ? 64 * 44 : gesture === 'drag' ? 68 * 44 : 0;
      const area = w * h + travel + (ring ?? 0) * (ring ?? 0);
      const fit = Math.min(scale, area > 0 ? Math.sqrt((CUE_MAX_SHARE * 0.9 * vw * vh) / area) : scale);
      const ringD = (ring ?? 0) * fit;
      // Which way a swipe goes, toward a direction or a point.
      const dir = gesture !== 'swipe' ? null : typeof spec.current.toward === 'string' ? DIRS[spec.current.toward] : (() => {
        const q = pointOf(spec.current.toward);
        if (!q) return DIRS.up;
        const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1;
        return { x: dx / d, y: dy / d };
      })();
      // Low on the screen the cue stands above its point, the hand pointing down; elsewhere below it. A swipe keeps
      // its words on the side it moves away from, so the hand never crosses them.
      const flip = dir ? dir.y > 0.3 : p.y > vh * 0.62;
      el.style.flexDirection = flip ? 'column-reverse' : 'column';
      el.dataset.bpFlip = flip ? '1' : '0';
      const tipX = keys ? w / 2 : w / 2 - 22 + (flip ? 30 : 14);
      const tipY = flip ? h - 2 : 2;
      let left = p.x - tipX * fit;
      let top = p.y - tipY * fit;
      const rect = () => ({ left, top, right: left + w * fit, bottom: top + h * fit });
      // Out of the HUD rows: below the top row, above the bottom row.
      for (const row of Array.from(document.querySelectorAll<HTMLElement>('[data-bp="hud-row"]'))) {
        const r = row.getBoundingClientRect();
        if (!r.width || !r.height || !intersects(rect(), r)) continue;
        if (row.dataset.bpAt === 'top') top = r.bottom + 6;
        else top = r.top - h * fit - 6;
      }
      left = Math.max(8, Math.min(vw - w * fit - 8, left));
      top = Math.max(8, Math.min(vh - h * fit - 8, top));
      el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px) scale(${fit})`;
      el.style.opacity = '1';
      if (ringEl.current) {
        ringEl.current.style.width = ringEl.current.style.height = `${ringD}px`;
        ringEl.current.style.transform = `translate(${Math.round(p.x - ringD / 2)}px, ${Math.round(p.y - ringD / 2)}px)`;
        ringEl.current.style.opacity = '1';
      }
      if (hand.current && dir) {
        const reach = 64;
        hand.current.style.setProperty('--bp-cue-dx', `${Math.round(dir.x * reach)}px`);
        hand.current.style.setProperty('--bp-cue-dy', `${Math.round(dir.y * reach)}px`);
      }
    };
    raf = requestAnimationFrame(place);
    return () => cancelAnimationFrame(raf);
  }, [gesture, ring, scale, keys]);
  const motion = keys ? 'bp-hud-pulse 1100ms ease-in-out infinite'
    : gesture === 'swipe' ? 'bp-cue-swipe 1400ms cubic-bezier(0.2, 0, 0, 1) infinite'
    : gesture === 'drag' ? 'bp-cue-drag 1600ms ease-in-out infinite'
    : gesture === 'hold' ? 'bp-cue-hold 1800ms ease-in-out infinite'
    : 'bp-cue-tap 1100ms ease-in-out infinite';
  return (
    <div aria-hidden="true" style={{ position: 'fixed', left: 0, top: 0, width: 0, height: 0, zIndex: 20, pointerEvents: 'none', fontFamily: HUD.font, color: HUD.ink }}>
      {ring ? (
        <div ref={ringEl} data-bp="cue-ring" style={{ position: 'absolute', left: 0, top: 0, opacity: 0 }}>
          <div className="bp-cue-ring" style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: `3px solid ${HUD.lit}`, boxShadow: `0 0 16px ${HUD.lit}80`, animation: 'bp-cue-ring 1100ms cubic-bezier(0.2, 0, 0, 1) infinite alternate' }} />
          {target && <svg viewBox="0 0 24 24" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}><path d="M12 0v5M12 19v5M0 12h5M19 12h5" stroke={HUD.lit} strokeWidth={1.6} /></svg>}
        </div>
      ) : null}
      <div ref={box} data-bp="cue" data-bp-gesture={keys ? 'key' : gesture} style={{ position: 'absolute', left: 0, top: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, opacity: 0, transformOrigin: '0 0', willChange: 'transform' }}>
        <div ref={hand} className="bp-cue-move" style={{ animation: motion }}>
          {keys ? <KeyCap lit>{keyHint}</KeyCap> : <div data-bp-hand=""><Hand /></div>}
        </div>
        {text && <div data-bp="cue-words" style={{ ...module(32), padding: '0 14px', fontSize: 15, fontWeight: 700, letterSpacing: 0.2, whiteSpace: 'nowrap', color: HUD.lit }}>{text}</div>}
      </div>
    </div>
  );
}

/** What a preset needs: where the cue points, and the words or key to change. */
export interface CueSpec { at: CueTarget; toward?: CueProps['toward']; words?: string; keyHint?: string; ring?: number }

/**
 * The first-play cue for each kind of game, from the playtests: the first meaningful action, shown on the thing it
 * acts on. Spread one into the cue: <FirstPlayCue {...CUES.runner({ at: playerOnScreen, toward: firstCoinOnScreen })} />.
 * The game does its half: a racer opens on a forgiving stretch while the cue shows the steering; a platformer offers
 * one safe jump before any hazard; every game calls lifecycle.success() on the action going right.
 */
export const CUES = {
  /** A runner: a swipe from the player toward the first collectible. */
  runner: ({ at, toward = 'up', words = 'Grab it', keyHint }: CueSpec): CueProps => ({ at, toward, words, keyHint, gesture: 'swipe' }),
  /** A tower defence: the first build ring pulses under a tapping hand until a tower is built there. */
  towerDefence: ({ at, words = 'Build here', keyHint, ring = 72 }: CueSpec): CueProps => ({ at, words, keyHint, ring, gesture: 'tap' }),
  /** A shooter: the first target is ringed and marked, the hand taps it. */
  shooter: ({ at, words = 'Hit it', keyHint, ring = 60 }: CueSpec): CueProps => ({ at, words, keyHint, ring, target: true, gesture: 'tap' }),
  /** A racer: the hand steers from side to side over the road ahead. */
  racer: ({ at, words = 'Steer', keyHint }: CueSpec): CueProps => ({ at, words, keyHint, gesture: 'drag' }),
  /** A platformer: a tap for the one safe jump before any hazard. */
  platformer: ({ at, words = 'Jump', keyHint }: CueSpec): CueProps => ({ at, words, keyHint, gesture: 'tap' }),
  /** A one-tap game: tap at the right moment, on the thing that matters. */
  tap: ({ at, words = 'Tap now', keyHint, ring }: CueSpec): CueProps => ({ at, words, keyHint, ring, gesture: 'tap' }),
} as const;
