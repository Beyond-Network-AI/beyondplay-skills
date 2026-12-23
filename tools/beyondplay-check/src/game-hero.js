// The hero (GAME_HERO_NOT_AVATAR, listing tier). In a 3D game where the player controls a person or an animal,
// the hero is the player, as their own avatar: loaded through the avatar kit (loadPlayerAvatar, or loadAvatar with
// the look onAvatarChange brings, imported from src/beyondplay-avatar.ts; or the player.avatar capability asked
// directly), on the shared skeleton, with the avatar kits declared in uses ('player.avatar:<kit>'; all four bodies
// unless the game is single-kit by design). A character the creator names (a ninja, a cat, a knight, a robot) is not
// a mascot: it is the player's avatar in that role, with a name, and at most small props on its head, back or hand
// attachment points; its face and body stay recognisable as the player's own avatar, with nothing covering the face or
// body and no tail or other piece that makes it look like a different character. A game about one established
// character of its own (a brand's mascot) or whose hero is a vehicle declares so in the config
// (defineSoloGame({ hero: { kind, reason } }) or declareHero(); the manifest carries it as `hero`), and the rule leaves
// it alone, with an info line (GAME_HERO_DECLARED) that carries the kind and the reason to the reviewer.
//
// The scan is conservative: when it cannot tell that the hero is a character, it says nothing. It reads only the
// game's own source (never the platform-owned files, which load characters for everyone), with its comments blanked
// and its string literals known (scanSource), so a comment or a string is never read as code. It takes as the hero:
//   - the older player helpers from the games library (characters/player-bull, characters/apes: playerApe,
//     platformApe, askOwnBull, libraryBull), which exist only to build the player's own character;
//   - the COBI bull kit (CobiKit.load, where the call does not name a bear kit) when it is assigned to the player
//     ('player', 'hero', 'me') or the same file asks for the player's items; otherwise the kit may be enemies or a
//     crowd, and the reviewer gets an info line instead;
//   - a library character (loadCharacter) or an avatar-kit body (AvatarKit ... .build) only when the call is assigned
//     to the player (the name left of its `=`, or its property name; never 'players' or 'heroes'), and a skinned GLTF
//     model (GLTFLoader with a skeleton or a mixer) when its load is assigned to the player or its first argument
//     names them, or when it sits in a class named Player or Hero (or PlayerCharacter, HeroModel; never HeroScene).
// A call a formatter wrapped over several lines is read whole. Enemies, other characters and crowds (loadCharacter
// ('ape') for a guide, loadRoomAvatars, crowd copies, a bear kit) never count. A game with no three.js (or React
// Three Fiber) import is not 3D and is never looked at.
import { readFileSync } from 'node:fs';
import { CONFIG_REL } from './game-config.js';
import { DOCS } from './limits.js';
import { textFiles } from './game-scan.js';

/** The four bodies a player may wear (`player.avatar:<kit>`). */
export const AVATAR_KITS = ['beyonder', 'ape', 'bull', 'bear'];
/** The heroes a game may keep instead of the player's avatar. */
export const HERO_KINDS = ['mascot', 'vehicle'];
export const HERO_REASON_MAX = 140;

/** A 3D game: three.js or React Three Fiber (and its kin), any subpath, imported statically, dynamically or required.
 *  The platform's in-app default reads the same (beyondplay-arcade lib/agent/tools/avatar-default.ts THREE_IMPORT). */
export const THREE_IMPORT = /\b(?:from|import)\s*['"](?:three|@react-three\/[\w.-]+)(?:\/[^'"\s]*)?['"]|\b(?:import|require)\s*\(\s*['"](?:three|@react-three\/[\w.-]+)(?:\/[^'"\s]*)?['"]\s*\)/;
const THREE_IMPORT_ALL = new RegExp(THREE_IMPORT.source, 'g');
/** The player's avatar asked for directly. */
const AVATAR_REQUEST = /\brequest\s*\(\s*['"]player\.avatar['"]/g;
/** The look the player saves while the game runs (src/beyondplay-platform.ts, src/beyondplay-avatar.ts). */
const AVATAR_CHANGE = /(?<![\w$.])on(?:Player)?AvatarChange\s*\(/g;
/** The avatar loader as a module specifier: './beyondplay-avatar', '../beyondplay-avatar.ts'. */
const AVATAR_MODULE = String.raw`['"](?:\.{1,2}\/)+(?:[\w.-]+\/)*beyondplay-avatar(?:\.[cm]?[jt]sx?)?['"]`;
const AVATAR_IMPORT = new RegExp(String.raw`\bimport\s+(?!type\s)([^;'"]*?)\s*\bfrom\s*${AVATAR_MODULE}`, 'g');
const AVATAR_DYNAMIC = new RegExp(String.raw`\bimport\s*\(\s*${AVATAR_MODULE}\s*\)`, 'g');
/** The games library's older helpers for the player's own bull or ape. */
const LEGACY_HELPER = /\b(?:from|import|require)\s*\(?\s*['"][^'"\n]*characters\/(?:player-bull|apes)(?:\.[jt]s)?['"]|(?<![\w$.])(?:playerApe|platformApe|askOwnBull|libraryBull)\s*\(/g;
const COBI_KIT = /\bCobiKit\s*\.\s*load\s*\(/g;
const BEAR_KIT = /bear/i;
const PLAYER_ITEMS = /\brequest\s*\(\s*['"]player\.items['"]/;
/** A name for the player's own character: player, hero, me (never players or heroes). */
const PLAYER_WORD = /\b(?:[Pp]layer|PLAYER)(?!s\b|S\b)\w*|\b(?:[Hh]ero|HERO)(?!es\b|ES\b)\w*|\bme\b/;
/** The library's loadCharacter(id), called as a function: a scene's own loadCharacter() method (scene.loadCharacter()) is
 *  how the template and the starters load the avatar, and never counts. */
const LOAD_CHARACTER = /(?<![.\w$])loadCharacter\s*\(\s*[^)\s]/g;
const KIT_BUILD = /\.\s*build\s*\(/g;
const GLTF = /\bGLTFLoader\b/;
const SKINNED = /\bSkinnedMesh\b|\bAnimationMixer\b|\bSkeletonUtils\b|\bisSkinnedMesh\b|\bnew\s+Animator\s*\(/;
const GLTF_LOAD = /\.\s*(?:load|loadAsync|parse|parseAsync)\s*\(/g;
/** A class for the player's character (Player, Hero, PlayerCharacter, HeroModel); never a scene or a controller
 *  (HeroScene, PlayerInput). */
const HERO_CLASS = /\bclass\s+(?:Player|Hero)(?:Character|Avatar|Model|Mesh|Rig|Body)?\b/g;

const KIT_USE = /['"]player\.avatar:([a-z0-9][a-z0-9-]*)['"]/g;

// ── Reading source as code ────────────────────────────────────────────────────────────────────────────────────────

/** Where a slash starts a regex literal rather than a division: after these, or after these words. */
const REGEX_AFTER = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '~', '^', '>']);
const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);
const WORD_CHAR = /[\w$]/;

/**
 * The source with its comments blanked (every character but a line break turned into a space, so lines and offsets
 * stay) and a mask of where its string literals are (quotes, template text and regex literals: 1; code: 0). A quote
 * that is never closed ends at its line, so an apostrophe in JSX text costs at most that line.
 */
export function scanSource(text) {
  const src = text ?? '';
  const n = src.length;
  const out = src.split('');
  const inString = new Uint8Array(n);
  const templates = []; // the brace depth at each open ${
  let depth = 0;
  let prev = ''; // the last significant character outside comments ('w' after a word, 'v' after a literal)
  let word = '';
  let i = 0;
  const blank = (from, to) => { for (let k = from; k < to; k += 1) if (src[k] !== '\n') out[k] = ' '; };
  // The text of a template literal from i to its closing backtick, or to its next ${ (code until the matching }).
  const templateText = () => {
    const start = i;
    while (i < n) {
      if (src[i] === '\\') { i += 2; continue; }
      if (src[i] === '`') { i += 1; inString.fill(1, start, i); prev = 'v'; word = ''; return; }
      if (src[i] === '$' && src[i + 1] === '{') { i += 2; inString.fill(1, start, i); templates.push(depth); depth += 1; prev = '{'; word = ''; return; }
      i += 1;
    }
    inString.fill(1, start, n);
  };
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') { const end = src.indexOf('\n', i); const stop = end < 0 ? n : end; blank(i, stop); i = stop; continue; }
    if (c === '/' && d === '*') { const end = src.indexOf('*/', i + 2); const stop = end < 0 ? n : end + 2; blank(i, stop); i = stop; continue; }
    if (c === "'" || c === '"') {
      const start = i;
      i += 1;
      while (i < n && src[i] !== c && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1;
      if (src[i] === c) i += 1;
      inString.fill(1, start, i);
      prev = 'v'; word = '';
      continue;
    }
    if (c === '`') { inString[i] = 1; i += 1; templateText(); continue; }
    if (c === '}' && templates.length && depth - 1 === templates[templates.length - 1]) {
      templates.pop(); depth -= 1; inString[i] = 1; i += 1; templateText(); continue;
    }
    if (c === '/' && d !== '>' && (REGEX_AFTER.has(prev) || (prev === 'w' && REGEX_AFTER_WORD.has(word)))) { // never JSX's />
      const start = i;
      let cls = false;
      i += 1;
      while (i < n && src[i] !== '\n') {
        const r = src[i];
        if (r === '\\') { i += 2; continue; }
        i += 1;
        if (r === '[') cls = true;
        else if (r === ']') cls = false;
        else if (r === '/' && !cls) break;
      }
      while (i < n && /[a-z]/i.test(src[i])) i += 1; // its flags
      inString.fill(1, start, i);
      prev = 'v'; word = '';
      continue;
    }
    if (WORD_CHAR.test(c)) {
      const start = i;
      while (i < n && WORD_CHAR.test(src[i])) i += 1;
      word = src.slice(start, i); prev = 'w';
      continue;
    }
    if (c === '{') depth += 1;
    else if (c === '}') depth = Math.max(0, depth - 1);
    if (!/\s/.test(c)) { prev = c; word = ''; }
    i += 1;
  }
  const code = out.join('');
  let bare = '';
  for (let k = 0; k < n; k += 1) bare += inString[k] && code[k] !== '\n' && code[k] !== "'" && code[k] !== '"' && code[k] !== '`' ? ' ' : code[k];
  return { code, bare, inString };
}

/** The config's text without its comments (blanked, lines kept), so an example in a comment never reads as a
 *  declaration. Strings are left as they are: a `//` inside a reason is not a comment. */
export function withoutComments(text) {
  return scanSource(text).code;
}

/** A source file, read for the scan: its comments blanked, its strings known, its lines counted. */
function readable(rel, text) {
  const { code, bare, inString } = scanSource(text);
  const starts = [0];
  for (let k = 0; k < code.length; k += 1) if (code[k] === '\n') starts.push(k + 1);
  const lineOf = (at) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= at) lo = mid; else hi = mid - 1; }
    return lo + 1;
  };
  return { rel, text, code, bare, inString, lineOf };
}

/** Every match of a global regex in the code (comments blanked) that starts outside a string literal. */
function* codeMatches(s, regex) {
  regex.lastIndex = 0;
  for (const m of s.code.matchAll(regex)) if (!s.inString[m.index]) yield m;
}

/** The index of the bracket that closes the one at `open` (strings skipped), or the end of the text. */
function closing(s, open) {
  let depth = 0;
  for (let k = open; k < s.bare.length; k += 1) {
    if (s.inString[k]) continue;
    const c = s.bare[k];
    if (c === '(' || c === '[' || c === '{') depth += 1;
    else if (c === ')' || c === ']' || c === '}') { depth -= 1; if (depth === 0) return k; }
  }
  return s.bare.length;
}

/** The first argument of the call whose opening bracket is at `open`, as written (strings kept). */
function firstArgument(s, open) {
  let depth = 0;
  for (let k = open + 1; k < s.bare.length; k += 1) {
    if (s.inString[k]) continue;
    const c = s.bare[k];
    if (c === '(' || c === '[' || c === '{') depth += 1;
    else if (c === ')' || c === ']' || c === '}') { if (depth === 0) return s.code.slice(open + 1, k); depth -= 1; }
    else if (c === ',' && depth === 0) return s.code.slice(open + 1, k);
  }
  return s.code.slice(open + 1);
}

/** Whether the `=` at `k` of `text` is an assignment (not ==, ===, !=, <=, >= or =>). */
function isAssignment(text, k) {
  const before = text[k - 1];
  const after = text[k + 1];
  return after !== '=' && after !== '>' && before !== '=' && before !== '!' && before !== '<' && before !== '>';
}

/** A character that carries a statement on to the next line (a line ending in it never ends the statement). */
const CONTINUES = new Set(['=', '(', ',', '.', '?', ':', '&', '|', '+', '-', '*', '/', '{', '[', '!', '<', '>']);

/**
 * What the call starting at `at` is assigned to, strings blanked: the name left of its `=` (`const me`, `this.hero`,
 * `[hero, guide]`; a type annotation dropped) or the property name before its `:`, within its statement (back to a
 * `;`, an open `{`, or a line break that does not carry the statement on). '' when the call is not assigned (an
 * argument, a return, a push).
 */
function targetOf(s, at) {
  const bare = s.bare;
  let depth = 0;
  let eq = -1;
  let k = at - 1;
  for (; k >= 0; k -= 1) {
    if (s.inString[k]) continue;
    const c = bare[k];
    if (c === ')' || c === ']' || c === '}') depth += 1;
    else if (c === '(' || c === '[') { if (depth > 0) depth -= 1; }
    else if (c === '{') { if (depth > 0) depth -= 1; else break; }
    else if (depth === 0) {
      if (c === ';') break;
      if (c === '=' && eq < 0 && isAssignment(bare, k)) eq = k;
      if (c === '\n') {
        let p = k - 1;
        while (p >= 0 && (bare[p] === ' ' || bare[p] === '\t' || bare[p] === '\r')) p -= 1;
        let q = k + 1;
        while (q < at && /\s/.test(bare[q])) q += 1;
        if (!(p >= 0 && CONTINUES.has(bare[p])) && !(q < at && /[.?)\]]/.test(bare[q]))) break;
      }
    }
  }
  if (eq < 0) return /([\w$]+)\s*:\s*(?:await\s+)?$/.exec(bare.slice(k + 1, at))?.[1] ?? '';
  const left = bare.slice(k + 1, eq).replace(/[|&?+\-*/%]+$/, '').trimEnd(); // a compound assignment (??=, ||=)
  const declared = /\b(?:const|let|var)\s+([\w$]+|\{[^{}]*\}|\[[^[\]]*\])\s*(?::[\s\S]*)?$/.exec(left);
  if (declared) return declared[1];
  return /[\w$.[\]?!]+$/.exec(left)?.[0] ?? '';
}

const namesPlayer = (text) => PLAYER_WORD.test(text);

// ── The hero in the source ────────────────────────────────────────────────────────────────────────────────────────

/** Where the source shows a character as the player's hero, as { rel, line, what }, or null. With `notes`, a COBI
 *  bull kit the scan cannot tie to the player is pushed there ({ rel, line }) for the reviewer instead. */
export function findCharacterHero(sources, notes = []) {
  for (const raw of sources) {
    const s = raw.code !== undefined ? raw : readable(raw.rel, raw.text);
    const at = (index, what) => ({ rel: s.rel, line: s.lineOf(index), what });
    const legacy = codeMatches(s, LEGACY_HELPER).next().value;
    if (legacy) return at(legacy.index, "the games library's older player helper (player-bull or apes)");
    for (const m of codeMatches(s, COBI_KIT)) {
      const open = m.index + m[0].length - 1;
      const target = targetOf(s, m.index);
      if (BEAR_KIT.test(s.code.slice(open, closing(s, open) + 1)) || BEAR_KIT.test(target)) continue; // a bear kit
      if (namesPlayer(target) || PLAYER_ITEMS.test(s.code)) return at(m.index, 'the COBI bull kit (CobiKit.load) as the player');
      notes.push({ rel: s.rel, line: s.lineOf(m.index) });
    }
    for (const m of codeMatches(s, LOAD_CHARACTER)) {
      if (namesPlayer(targetOf(s, m.index))) return at(m.index, 'a library character loaded as the player (loadCharacter)');
    }
    if (/\bAvatarKit\b/.test(s.bare)) {
      for (const m of codeMatches(s, KIT_BUILD)) {
        if (namesPlayer(targetOf(s, m.index))) return at(m.index, 'an avatar-kit body built for the player (AvatarKit ... build)');
      }
    }
    if (GLTF.test(s.bare) && SKINNED.test(s.bare)) {
      for (const m of codeMatches(s, GLTF_LOAD)) {
        const open = m.index + m[0].length - 1;
        if (namesPlayer(targetOf(s, m.index)) || namesPlayer(firstArgument(s, open))) return at(m.index, 'a rigged model loaded as the player (GLTFLoader with a skeleton)');
      }
      const model = codeMatches(s, HERO_CLASS).next().value;
      if (model) return at(model.index, 'a rigged model loaded as the player (GLTFLoader with a skeleton)');
    }
  }
  return null;
}

/** The local names a file gives the avatar loader's loadPlayerAvatar and loadAvatar (an import from
 *  src/beyondplay-avatar.ts, aliases and a namespace included). A function of the game's own with the same name is not
 *  the avatar kit. */
function avatarNames(s) {
  const names = { player: new Set(), look: new Set(), spaces: new Set() };
  for (const m of codeMatches(s, AVATAR_IMPORT)) {
    const clause = m[1];
    const space = /\*\s*as\s+([\w$]+)/.exec(clause);
    if (space) names.spaces.add(space[1]);
    const named = /\{([^}]*)\}/.exec(clause);
    for (const part of named ? named[1].split(',') : []) {
      const p = /^\s*(type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?\s*$/.exec(part);
      if (!p || p[1]) continue;
      if (p[2] === 'loadPlayerAvatar') names.player.add(p[3] ?? p[2]);
      if (p[2] === 'loadAvatar') names.look.add(p[3] ?? p[2]);
    }
  }
  if (!codeMatches(s, AVATAR_DYNAMIC).next().done) {
    names.player.add('loadPlayerAvatar');
    names.look.add('loadAvatar');
  }
  return names;
}

const escapeRe = (t) => t.replace(/[$.*+?()[\]{}|^\\]/g, '\\$&');

/** The first call, in the code, of one of `locals` (or `<space>.<exported>`), never a declaration of one. */
function firstCall(s, locals, spaces, exported) {
  const hits = [];
  for (const name of locals) {
    for (const m of codeMatches(s, new RegExp(String.raw`(?<![\w$.])${escapeRe(name)}\s*\(`, 'g'))) {
      if (/\bfunction\s*\*?\s*$/.test(s.bare.slice(Math.max(0, m.index - 40), m.index))) continue;
      hits.push(m.index);
      break;
    }
  }
  for (const space of spaces) {
    const m = codeMatches(s, new RegExp(String.raw`(?<![\w$.])${escapeRe(space)}\s*\.\s*${exported}\s*\(`, 'g')).next().value;
    if (m) hits.push(m.index);
  }
  return hits.length ? Math.min(...hits) : null;
}

/**
 * Where the game loads the player's own avatar, as { rel, line }, or null: loadPlayerAvatar from the avatar loader;
 * the player.avatar capability asked directly; or loadAvatar from the avatar loader in a game that listens for the
 * look the player saves (onAvatarChange, onPlayerAvatarChange), the look it then loads. A shop-window stand alone
 * (loadAvatar(card.avatar)) is not the player's avatar.
 */
export function findAvatarLoad(sources) {
  const files = sources.map((raw) => (raw.code !== undefined ? raw : readable(raw.rel, raw.text)));
  const listens = files.some((s) => !codeMatches(s, AVATAR_CHANGE).next().done);
  let look = null;
  for (const s of files) {
    const names = avatarNames(s);
    const asked = codeMatches(s, AVATAR_REQUEST).next().value;
    const player = firstCall(s, names.player, names.spaces, 'loadPlayerAvatar');
    const first = [asked?.index, player].filter((x) => x !== undefined && x !== null);
    if (first.length) return { rel: s.rel, line: s.lineOf(Math.min(...first)) };
    if (!look && listens) {
      const loaded = firstCall(s, names.look, names.spaces, 'loadAvatar');
      if (loaded !== null) look = { rel: s.rel, line: s.lineOf(loaded) };
    }
  }
  return look;
}

// ── The declaration ───────────────────────────────────────────────────────────────────────────────────────────────

/** A string literal's value (simple escapes), from its opening quote at `at`; null when there is none there. */
function literalAt(s, at) {
  const q = s.code[at];
  if (q !== "'" && q !== '"' && q !== '`') return null;
  let end = at + 1;
  while (end < s.code.length && s.inString[end] && s.code[end] !== q) end += s.code[end] === '\\' ? 2 : 1;
  const body = s.code.slice(at + 1, end);
  if (q === '`' && body.includes('${')) return null;
  return { value: body.replace(/\\(.)/g, (_, ch) => ({ n: '\n', t: '\t' })[ch] ?? ch), end: end + 1 };
}

const skipSpace = (s, k) => { while (k < s.code.length && /\s/.test(s.code[k])) k += 1; return k; };

/** The value written at `at`: a string literal, or a const the config gives a string or an object (`kind: KIND`,
 *  `hero: HERO`). { value } or { unreadable: true }. */
function valueAt(s, at, hops = 0) {
  const lit = literalAt(s, at);
  if (lit) return { value: lit.value };
  if (s.code[at] === '{' && !s.inString[at]) return objectAt(s, at, hops);
  const id = /^[\w$]+/.exec(s.code.slice(at))?.[0];
  if (!id || hops > 2) return { unreadable: true };
  const decl = codeMatches(s, new RegExp(String.raw`\b(?:const|let|var)\s+${escapeRe(id)}\s*(?::[^=]+)?=\s*`, 'g')).next().value;
  if (!decl) return { unreadable: true };
  return valueAt(s, decl.index + decl[0].length, hops + 1);
}

/** An object literal at `at`, read as { value: { key: string } }; a key whose value it cannot read is listed in
 *  `unreadable`. Nested values are skipped. */
function objectAt(s, at, hops) {
  const value = {};
  const unreadable = [];
  const end = closing(s, at);
  let k = at + 1;
  while (k < end) {
    k = skipSpace(s, k);
    if (s.code[k] === ',') { k += 1; continue; }
    if (k >= end) break;
    let key;
    const lit = literalAt(s, k);
    if (lit) { key = lit.value; k = lit.end; }
    else {
      key = /^[\w$]+/.exec(s.code.slice(k))?.[0];
      if (!key) { k += 1; continue; }
      k += key.length;
    }
    k = skipSpace(s, k);
    let read;
    if (s.code[k] === ':') read = valueAt(s, skipSpace(s, k + 1), hops);
    else read = valueAt(s, k - key.length, hops); // a shorthand: `{ kind }` with const kind = 'mascot'
    if (read.unreadable) unreadable.push(key);
    else if (typeof read.value === 'string') value[key] = read.value;
    else unreadable.push(key);
    // On to the next top-level comma.
    let depth = 0;
    for (; k < end; k += 1) {
      if (s.inString[k]) continue;
      const c = s.bare[k];
      if (c === '(' || c === '[' || c === '{') depth += 1;
      else if (c === ')' || c === ']' || c === '}') depth -= 1;
      else if (c === ',' && depth === 0) break;
    }
  }
  return { value, ...(unreadable.length ? { unreadableKeys: unreadable } : {}) };
}

/**
 * The hero the config declares, read from its text: { kind, reason } as written (a const resolved), { unreadable }
 * when a declaration is there but not as a literal the check can read, or null when there is none. Comments and
 * strings never count: a `hero: {...}` in a comment or inside a string is not a declaration.
 */
export function heroInConfig(configText) {
  const s = readable(CONFIG_REL, configText ?? '');
  const sites = [];
  for (const m of codeMatches(s, /\bdeclareHero\s*\(\s*/g)) sites.push(m.index + m[0].length);
  for (const m of codeMatches(s, /(?<![\w$.])hero\s*:\s*/g)) {
    // never a type annotation (const hero: HeroDecl) or a parameter (hero: HeroDecl)
    if (/\b(?:const|let|var)\s+$|\(\s*$/.test(s.bare.slice(Math.max(0, m.index - 12), m.index))) continue;
    sites.push(m.index + m[0].length);
  }
  for (const m of codeMatches(s, /[{,]\s*hero\s*(?=[,}])/g)) sites.push(m.index + m[0].lastIndexOf('hero')); // shorthand
  if (!sites.length) return null;
  const read = valueAt(s, Math.min(...sites));
  if (read.unreadable || typeof read.value !== 'object' || read.value === null) return { unreadable: ['hero'] };
  const hero = {};
  if (typeof read.value.kind === 'string') hero.kind = read.value.kind;
  if (typeof read.value.reason === 'string') hero.reason = read.value.reason;
  const unreadable = (read.unreadableKeys ?? []).filter((k) => k === 'kind' || k === 'reason');
  return unreadable.length ? { ...hero, unreadable } : hero;
}

/** The hero the config declares: from the manifest when the config was evaluated and the manifest carries one, else
 *  read from its text (the hosted check, or a kit that drops the field from the manifest). */
export function declaredHero(manifest, configText) {
  if (manifest && manifest.hero !== undefined) return manifest.hero;
  return heroInConfig(configText);
}

/** What is wrong with a hero declaration, or null when it is a valid opt-out. */
export function heroProblem(hero) {
  if (!hero || typeof hero !== 'object') return 'is not an object';
  if (Array.isArray(hero.unreadable)) return `is not written as a literal the check can read (${hero.unreadable.join(', ')}); write it out: hero: { kind: 'mascot', reason: 'Pip the penguin is the game' }`;
  if (!HERO_KINDS.includes(hero.kind)) return `has kind ${JSON.stringify(hero.kind)}; a hero the game keeps is 'mascot' or 'vehicle'`;
  const reason = typeof hero.reason === 'string' ? hero.reason.trim() : '';
  if (!reason) return 'has no reason; say why in a few words';
  if (reason.length > HERO_REASON_MAX) return `has a reason of ${reason.length} characters; at most ${HERO_REASON_MAX}`;
  return null;
}

/** The avatar kits the config declares in uses (from the manifest, else from its text, comments blanked). */
export function declaredKits(manifest, configText) {
  const entries = manifest ? (Array.isArray(manifest.uses) ? manifest.uses : []) : [...withoutComments(configText).matchAll(KIT_USE)].map((m) => `player.avatar:${m[1]}`);
  const kits = [];
  for (const e of entries) {
    if (typeof e !== 'string' || !e.startsWith('player.avatar:')) continue;
    const kit = e.slice('player.avatar:'.length);
    if (kit && !kits.includes(kit)) kits.push(kit);
  }
  return kits;
}

/**
 * GAME_HERO_NOT_AVATAR. `manifest` is the evaluated config (null under the hosted check, which reads the config's
 * text instead). Errors are listing tier: allowed unlisted, refused at listing. A game that loads the avatar in only
 * some of the four bodies gets an info line for the reviewer (single-kit games, such as bull-only ones, are fine), as
 * does a COBI bull kit the scan cannot tie to the player. A declared hero gets GAME_HERO_DECLARED, an info line with
 * its kind and reason.
 */
export function checkHero(gameDir, files, templateOwned, manifest, report) {
  const sources = textFiles(files, templateOwned).filter((f) => /\.(?:[cm]?[jt]sx?)$/.test(f.rel)).map((f) => ({ rel: f.rel, text: readFileSync(f.abs, 'utf8') }));
  const configText = sources.find((s) => s.rel === CONFIG_REL)?.text ?? '';
  const code = sources.filter((s) => s.rel !== CONFIG_REL).map((s) => readable(s.rel, s.text));

  const hero = declaredHero(manifest, configText);
  if (hero !== null) {
    const problem = heroProblem(hero);
    if (problem) {
      report.error('GAME_HERO_NOT_AVATAR', CONFIG_REL, `The config declares a hero of the game's own, but it ${problem}; it is not an opt-out until it is well formed.`, "hero: { kind: 'mascot', reason: 'Pip the penguin is the game' } (or kind 'vehicle'), written out as a literal, the reason at most 140 characters; or drop it and make the hero the player's own avatar.", { docs: DOCS.hero });
    } else {
      const reason = hero.reason.trim();
      report.fact('hero', { kind: hero.kind, reason });
      report.info('GAME_HERO_DECLARED', CONFIG_REL, `The hero is the game's own ${hero.kind}, not the player's avatar (hero: { kind: '${hero.kind}', reason: ${JSON.stringify(reason)} }).`, hero.kind === 'mascot' ? "Fine when the game is about this one established character of its own. A character the creator named (a ninja, a cat, a knight) is the player's avatar in that role, with a name, and at most small props on its head, back or hand attachment points; its face and body stay recognisable as the player's own avatar, with nothing covering the face or body and no tail or other piece that makes it look like a different character: drop the declaration and load it with loadPlayerAvatar()." : 'Fine when the player controls a vehicle, not a character. A character on foot is the player\'s avatar: drop the declaration and load it with loadPlayerAvatar().', { docs: DOCS.hero });
      return; // the game keeps its own mascot or vehicle
    }
  }

  if (!code.some((s) => !codeMatches(s, THREE_IMPORT_ALL).next().done)) return; // a 2D game: no 3D hero

  const avatar = findAvatarLoad(code);
  const cobi = [];
  const character = findCharacterHero(code, cobi);
  if (!avatar) {
    if (character) {
      report.error('GAME_HERO_NOT_AVATAR', character.rel, `The hero is a character (${character.what}), but the game never loads the player's own avatar: every player plays as the same character instead of the look they chose.`, "Load the hero with loadPlayerAvatar() from src/beyondplay-avatar.ts (nothing drawn in its place until it arrives, swapped on onAvatarChange), as the template's src/scene.ts and every starter do, and declare uses: ['player.avatar:beyonder', 'player.avatar:ape', 'player.avatar:bull', 'player.avatar:bear']. Only a game about one established character of its own, or whose hero is a vehicle, keeps its own and says so: defineSoloGame({ ..., hero: { kind: 'mascot', reason: '...' } }).", { line: character.line, docs: DOCS.hero });
    } else if (cobi.length) {
      report.info('GAME_HERO_NOT_AVATAR', cobi[0].rel, "The game builds COBI bulls (CobiKit.load) and never loads the player's own avatar. Fine when the bulls are enemies or a crowd; if a bull is the hero the player controls, it is the player's avatar.", "For a bull hero: loadPlayerAvatar() from src/beyondplay-avatar.ts with uses: ['player.avatar:beyonder', 'player.avatar:ape', 'player.avatar:bull', 'player.avatar:bear'] (or only 'player.avatar:bull' when the game is bull-only by design).", { line: cobi[0].line, docs: DOCS.hero });
    }
    return; // no character as the hero that the scan can see: not flagged
  }
  const kits = declaredKits(manifest, configText);
  if (!kits.length) {
    report.error('GAME_HERO_NOT_AVATAR', avatar.rel, "The game loads the player's avatar but the config declares no avatar kit: the platform answers nothing, so every player gets the default look instead of their own.", "Declare every avatar kit in src/beyondplay.config.ts: uses: ['player.avatar:beyonder', 'player.avatar:ape', 'player.avatar:bull', 'player.avatar:bear'] (only the ones the game can show, when it is single-kit by design).", { line: avatar.line, docs: DOCS.hero });
    return;
  }
  const missing = AVATAR_KITS.filter((k) => !kits.includes(k));
  if (missing.length) {
    report.info('GAME_HERO_NOT_AVATAR', CONFIG_REL, `The hero is the player's avatar in ${kits.map((k) => `player.avatar:${k}`).join(', ')} only: a player whose avatar is a ${missing.join(', a ')} plays as the platform's pick in a declared kit. Fine when the game is single-kit by design.`, `Declare ${missing.map((k) => `'player.avatar:${k}'`).join(', ')} too unless the game can only show ${kits.length === 1 ? `the ${kits[0]}` : 'those bodies'}.`, { docs: DOCS.hero });
  }
}
