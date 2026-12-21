// BeyondPlay game-kit — challenge-unit declaration + wiring (platform-owned; do not edit).
// You declare your duel in src/beyondplay.config.ts via these; the kit handles board submission,
// the shared seed, and emitting beyondplay.json. Never call db.leaderboard() for the duel board and
// never hand-edit beyondplay.json.
//
// The DUEL UI (you-vs-opponent, score-to-beat, the win/lose result) is drawn by the BeyondPlay app
// as a minimal native strip over your game — you don't build it. These are BUILDING BLOCKS: if you
// WANT richer in-game duel UI, read getMatch() for the opponent's score-to-beat + metric, call
// challenge.progress(score) on the way up to animate it, and subscribe with onMatchResult(cb) for
// the outcome. All optional — a game that only calls submit(score) still gets the native strip.
//
// Display: defineDisplay() declares orientation, input and keys (docs/display.md).
// Hero: a 3D game whose hero is its own mascot or a vehicle, not the player's avatar, says so with
// defineSoloGame({ hero }) or declareHero() (see "The hero" below).

import type { CapabilityName } from './beyondplay-platform';

/** Which kit this is. 6: the game lifecycle (src/beyondplay-lifecycle.ts), the first-play cue, the end card that
 *  reads the platform's best and takes Enter, the HUD that fits a phone, the scrolling Panel, registerTestHook, the
 *  camera presets (src/beyondplay-camera.ts) and the tunables (src/beyondplay-tune.ts).
 *  The platform reads it to know what a game was built with, and to upgrade an older one. */
export const BP_KIT_VERSION = 6;

/** One entry of `uses`: a capability name, player.items with the one collection the game asks
 *  for ('player.items:cobi'), or player.avatar with one avatar kit it shows ('player.avatar:ape';
 *  one entry per kit). The manifest carries the entries verbatim. */
export type UsesEntry = CapabilityName | `player.items:${string}` | `player.avatar:${string}`;

export type SortableSeed = boolean;
export type InstanceKind = 'static' | 'daily' | 'random' | 'rotating';
/** Forward-compat: v1 ships 'score_duel'. The match object + kit are mode-discriminated so
 *  turn-based / live multiplayer reuse the same surface later. */
export type MatchMode = 'score_duel' | 'turn_based' | 'live';

export interface ChallengeDecl {
  /** What the number means on the card ("Score", "Time", "Strokes"). */
  metricLabel: string;
  /** true = lowest wins (time/strokes/moves); false/omitted = highest wins (points/distance). */
  lowerIsBetter?: boolean;
  /** Set true if content varies per play (procedural/daily/random) — the platform mints a shared
   *  seed and seeds Math.random so both players get identical content. Read it via getMatch().seed. */
  seed?: SortableSeed;
  /** Optional mode label for a multi-mode game ("Speed Run"). Defaults to metricLabel. */
  modeLabel?: string;
  /** How the content rotates. Defaults to 'random' when seed is true, else 'static'. */
  instanceKind?: InstanceKind;
  /** Optional sane score bounds for a reaction/timing game (rejects impossible values server-side). */
  minValue?: number;
  maxValue?: number;
  /** @internal — the platform assigns the board; one game = one board (no free-form ids). */
  id?: string;
}
/** @deprecated alias kept for back-compat — use ChallengeDecl. */
export type ChallengeBoardDecl = ChallengeDecl;

/** The duel outcome for THIS player, delivered to onMatchResult once the duel resolves. */
export interface MatchResult {
  outcome: 'win' | 'loss' | 'draw' | 'pending';
  yourScore: number | null;
  opponentScore: number | null;
}

export interface ChallengeHandle {
  readonly id: string;
  /** Report a FINISHED run. The kit submits to the platform board with the DECLARED direction —
   *  the only sanctioned way to score a duel. */
  submit(score: number): void;
  /** Optional live score on the way up — animates the native strip's "you" marker (no-op outside a
   *  duel). Call submit() once at game-over regardless. */
  progress(score: number): void;
  /** @internal — the raw declaration (read by the manifest emitter). */
  readonly __decl: ChallengeDecl;
}
/** @deprecated alias kept for back-compat — use ChallengeHandle. */
export type ChallengeBoardHandle = ChallengeHandle;

export interface BeyondPlayMatch {
  seed: string;
  challengeId: string;
  /** v1 = 'score_duel'. */
  mode?: MatchMode;
  /** The score to beat — the opponent's current best (null until they've played). BUILDING BLOCK. */
  opponentScore?: number | null;
  /** The opponent's display name, for an in-game "vs Alex". BUILDING BLOCK. */
  opponentName?: string | null;
  /** Human metric label ("Score" | "Time" | "Strokes"). BUILDING BLOCK. */
  metricLabel?: string | null;
  /** Win direction for the duel — lowest wins when true. BUILDING BLOCK. */
  lowerIsBetter?: boolean;
}

/** The platform-canonical board every solo + duel run lands on (no free-form board ids). */
const DEFAULT_BOARD = 'highscores';

// Module-level registry the manifest emitter reads after importing beyondplay.config.ts (Node).
// define* only RECORDS here (pure) — nothing touches window at import time.
const __registry: { challenge: ChallengeDecl | null; playerMode: 'single' | 'duel'; uses: string[]; display: DisplayDecl | null; hero: HeroDecl | null } = {
  challenge: null,
  playerMode: 'single',
  uses: [],
  display: null,
  hero: null,
};

/** Declare the platform capabilities this game asks for through src/beyondplay-platform.ts
 *  (request('share'), request('player.profile'), ...). The manifest carries them as `uses`, so the
 *  reviewer and the player can see what the game asks for; the validator checks that every
 *  request() in the source is declared. player.items names its collection in the entry
 *  ('player.items:cobi'); a bare 'player.items' declares nothing. defineSoloGame({ uses }) calls
 *  this for you. */
export function declareUses(names: ReadonlyArray<UsesEntry>): void {
  const seen = new Set(__registry.uses);
  for (const n of names) {
    if (typeof n !== 'string' || !n || seen.has(n)) continue;
    seen.add(n);
    __registry.uses.push(n);
  }
}

function bp(): any {
  return (typeof window !== 'undefined' ? (window as any).BeyondPlay : undefined) ?? undefined;
}

/** Declare HOW this game is dueled. The platform owns the board, direction, seed, reporting, and the
 *  duel UI — your only choices are what the number means, which way wins, and whether content varies.
 *  Returns a handle whose submit() scores the duel. */
export function defineChallenge(decl: ChallengeDecl): ChallengeHandle {
  __registry.challenge = decl;
  __registry.playerMode = 'duel';
  const board = decl.id ?? DEFAULT_BOARD;
  const sortOrder = decl.lowerIsBetter ? 'asc' : 'desc';
  return {
    id: board,
    __decl: decl,
    submit(score: number) {
      const api = bp();
      if (api?.gameOver) api.gameOver({ score, board, sortOrder });
    },
    progress(score: number) {
      const api = bp();
      if (api?.progress) api.progress({ score, board });
    },
  };
}

/** @deprecated — use defineChallenge({ metricLabel, lowerIsBetter, seed }). The free-form board id is
 *  ignored (the platform assigns one board per game). Kept so older configs keep building. */
export function defineChallengeBoard(decl: ChallengeDecl): ChallengeHandle {
  return defineChallenge(decl);
}

/** Declare a solo score game. Pass a defineChallenge() result to make it duel-able, or null
 *  (or omit) for a non-duel game. `uses` names the platform capabilities the game asks for
 *  (see src/beyondplay-platform.ts): defineSoloGame({ challenge, uses: ['share'] }); a game that
 *  shows the player's items names the collection: uses: ['share', 'player.items:cobi']. `hero`
 *  declares a 3D hero that is the game's own mascot or a vehicle, not the player's avatar (declareHero). */
export function defineSoloGame(opts?: { challenge?: ChallengeHandle | null; lowerIsBetter?: boolean; uses?: ReadonlyArray<UsesEntry>; hero?: HeroDecl }) {
  const ch = opts?.challenge ?? null;
  if (!ch) __registry.playerMode = 'single';
  if (opts?.uses) declareUses(opts.uses);
  if (opts?.hero) declareHero(opts.hero);
  return {
    /** Report a finished run (to the duel board if declared, else the default solo board). */
    endRun(score: number) {
      if (ch) {
        ch.submit(score);
      } else {
        const api = bp();
        if (api?.gameOver) api.gameOver({ score, board: DEFAULT_BOARD, sortOrder: opts?.lowerIsBetter ? 'asc' : 'desc' });
      }
    },
    /** The shared seeded instance for this play (null for a normal play). */
    get match(): BeyondPlayMatch | null {
      return getMatch();
    },
  };
}

// ── Display: how the game wants to be shown and played on a big screen ───────────────────────────
// Portrait first on a phone, and every listed game plays on a desktop too: 'keyboard' in input with the
// keys that play it (the validator's DISPLAY_PHONE_ONLY otherwise; a phone-only game publishes unlisted).
// The defaults (portrait, ['touch', 'mouse']) are that phone-only game. The manifest carries the result
// as `display`; the platform's hosts read it (the stage shape on a large screen, the input chips, the
// key hint). Records only; nothing touches window.

/** 'portrait' (default): a phone game. 'any': the view adapts to a wide screen too (one simulation, a
 *  view per orientation). 'landscape': cannot play in portrait (the phone feed letterboxes it). */
export type Orientation = 'portrait' | 'landscape' | 'any';
/** Pointer events make every game touch- and mouse-playable, so both are always listed; add 'keyboard'
 *  when keys drive the game. 'gamepad' is reserved. */
export type InputKind = 'touch' | 'mouse' | 'keyboard' | 'gamepad';
/** The declaration; every field optional. */
export interface DisplayDecl {
  orientation?: Orientation;
  input?: InputKind[];
  /** verb -> key spec: { move: 'arrows|wasd', jump: 'space' }. Grammar: docs/display.md. */
  keys?: Record<string, string>;
}
/** The declaration with the defaults filled: what the manifest carries as `display`. */
export interface GameDisplay {
  orientation: Orientation;
  input: InputKind[];
  keys: Record<string, string>;
}
export const DEFAULT_DISPLAY: Readonly<GameDisplay> = { orientation: 'portrait', input: ['touch', 'mouse'], keys: {} };

/** Defaults filled, input deduped; declared values otherwise kept as they are, so the validator can name a bad one. */
function filledDisplay(decl: DisplayDecl | null): GameDisplay {
  const d = decl ?? {};
  return {
    orientation: d.orientation ?? DEFAULT_DISPLAY.orientation,
    input: Array.isArray(d.input) ? [...new Set(d.input)] : [...DEFAULT_DISPLAY.input],
    keys: d.keys && typeof d.keys === 'object' ? { ...d.keys } : {},
  };
}

/** Declare how the game is shown and played (src/beyondplay.config.ts):
 *    export const display = defineDisplay({ orientation: 'any', input: ['touch', 'mouse', 'keyboard'],
 *                                           keys: { move: 'arrows|wasd', jump: 'space' } });
 *  Returns the filled declaration for the shell (bindKeys(display.keys, ...) in src/keys.ts). */
export function defineDisplay(decl: DisplayDecl = {}): GameDisplay {
  __registry.display = decl;
  return filledDisplay(decl);
}

/** Every manifest carries `display` (the defaults when the config declares nothing). */
function withDisplay<T extends object>(manifest: T): T & { display: GameDisplay } {
  return { ...manifest, display: filledDisplay(__registry.display) };
}

// ── The hero: who the player plays as ────────────────────────────────────────────────────────────
// In a 3D game where the player controls a person or an animal, the hero is the player, as their own
// avatar: loadPlayerAvatar() from src/beyondplay-avatar.ts, with every avatar kit declared in uses
// ('player.avatar:beyonder', ':ape', ':bull', ':bear'). Nothing to declare here for that. A game whose
// hero is its own mascot (a penguin, a fox: the character is the game) or a vehicle (a bike, a ship, a
// board) keeps it and declares so, with a few words why; the manifest carries it as `hero`, so the
// reviewer and the checks (GAME_HERO_NOT_AVATAR) see that the game chose its own hero. Enemies, other
// characters and crowds need nothing. Records only; nothing touches window.

/** A hero that is not the player's avatar: the game's own character ('mascot') or what the player drives ('vehicle'). */
export type HeroKind = 'mascot' | 'vehicle';
export interface HeroDecl {
  kind: HeroKind;
  /** Why, in a few words (at most 140 characters): 'Pip the penguin is the game'. Required. */
  reason: string;
}

/** Declare that the game's hero is its own mascot or a vehicle, not the player's avatar:
 *    defineSoloGame({ challenge, uses: ['share'], hero: { kind: 'mascot', reason: 'Pip the penguin is the game' } });
 *  (or declareHero({ kind: 'vehicle', reason: 'You ride the bike' }) beside another define*). Kept verbatim. */
export function declareHero(decl: HeroDecl): void {
  __registry.hero = decl;
}

/** The hero the config declared (declareHero / defineSoloGame({ hero })), when it declared one. */
function withHero<T extends object>(manifest: T): T & { hero?: HeroDecl } {
  const h = __registry.hero;
  return h && typeof h === 'object' ? { ...manifest, hero: { ...h } } : manifest;
}

/** The shared seeded duel instance for this play — seed your RNG from match.seed so both players get
 *  identical content, and read match.opponentScore / match.metricLabel to render your own duel UI.
 *  Returns null for a normal (non-duel) play. */
export function getMatch(): BeyondPlayMatch | null {
  if (typeof window === 'undefined') return null;
  return ((window as any).BeyondPlay?.match ?? (window as any).BeyondPlayMatch ?? null) as BeyondPlayMatch | null;
}

/** BUILDING BLOCK — subscribe to the duel outcome (win/loss/draw) once it resolves, to render your
 *  own in-game result UI. Optional; the native strip shows the result regardless. Returns an
 *  unsubscribe fn. No-op outside a duel. */
export function onMatchResult(cb: (result: MatchResult) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (e: MessageEvent) => {
    const data = (e && (e as any).data) || {};
    if (data && data.type === 'bp_match_result' && data.result) {
      try { cb(data.result as MatchResult); } catch {}
    }
  };
  window.addEventListener('message', handler);
  return () => window.removeEventListener('message', handler);
}

/** Build the beyondplay.json manifest from the declared kit calls. Called by scripts/emit-manifest.mjs
 *  at build (in Node) after importing beyondplay.config.ts. Maps the declaration to a ChallengeUnit. */
export function buildManifest() {
  return withHero(withStore(withUses(withDisplay(buildDuelManifest()))));
}

/** The store the config declared with defineStore (src/beyondplay-store.ts), when it declared one:
 *  the items, and the 'store' capability with them. */
function withStore<T extends { uses?: string[] }>(manifest: T): T & { store?: { items: unknown[] } } {
  const decl = (globalThis as any).__bpStore;
  if (!decl || !Array.isArray(decl.items)) return manifest;
  const uses = (manifest.uses ?? []).includes('store') ? manifest.uses : [...(manifest.uses ?? []), 'store'];
  return { ...manifest, uses, store: { items: decl.items.map((i: object) => ({ ...i })) } };
}

/** The capabilities the config declared (declareUses / defineSoloGame({ uses })), when any. */
function withUses<T extends object>(manifest: T): T & { uses?: string[] } {
  return __registry.uses.length ? { ...manifest, uses: __registry.uses.slice() } : manifest;
}

function buildDuelManifest() {
  const ch = __registry.challenge;
  if (!ch) return { playerMode: 'single', challenge: null, defaultUnitId: null };
  const boardId = ch.id ?? DEFAULT_BOARD;
  const sortOrder = ch.lowerIsBetter ? 'lower-wins' : 'higher-wins';
  const instanceKind: InstanceKind = ch.instanceKind ?? (ch.seed ? 'random' : 'static');
  const needsSeed = !!ch.seed || instanceKind !== 'static';
  const unit: Record<string, unknown> = {
    id: boardId,
    boardId: boardId,
    mode: 'score_duel',
    modeLabel: ch.modeLabel ?? ch.metricLabel,
    metricLabel: ch.metricLabel,
    valueFormat: 'INTEGER',
    sortOrder,
    aggregation: 'best',
    instanceKind,
    needsSeed,
    fairnessTier: typeof ch.minValue === 'number' || typeof ch.maxValue === 'number' ? 'bounded' : 'deterministic',
  };
  if (typeof ch.minValue === 'number') unit.minValue = ch.minValue;
  if (typeof ch.maxValue === 'number') unit.maxValue = ch.maxValue;
  return { playerMode: 'duel', challenge: [unit], defaultUnitId: boardId };
}
