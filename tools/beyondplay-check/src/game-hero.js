// The hero (GAME_HERO_NOT_AVATAR, listing tier). In a 3D game where the player controls a person or an animal,
// the hero is the player, as their own avatar: loaded through the avatar kit (loadPlayerAvatar or loadAvatar from
// src/beyondplay-avatar.ts, or the player.avatar capability asked directly), on the shared skeleton, with the avatar
// kits declared in uses ('player.avatar:<kit>'; all four bodies unless the game is single-kit by design). A game whose
// hero is its own mascot or a vehicle declares so in the config (defineSoloGame({ hero: { kind, reason } }) or
// declareHero(); the manifest carries it as `hero`), and the rule leaves it alone.
//
// The scan is conservative: when it cannot tell that the hero is a character, it says nothing. It reads only the
// game's own source (never the platform-owned files, which load characters for everyone), skips comments, and
// takes as the hero:
//   - the older player helpers from the games library (characters/player-bull, characters/apes: playerApe,
//     platformApe, askOwnBull, libraryBull), which exist only to build the player's own character;
//   - the COBI bull kit (CobiKit.load, where the call does not name a bear kit): it builds the players' own bulls;
//   - a library character (loadCharacter), an avatar-kit body (AvatarKit ... .build) or a skinned GLTF model (GLTFLoader
//     with a skeleton or a mixer) only when the same line names the player ('player', 'hero', 'me'; never 'players'),
//     or a skinned GLTF model in a class named Player or Hero (or PlayerCharacter, HeroModel; never HeroScene).
// Enemies, other characters and crowds (loadCharacter('ape') for a guide, loadRoomAvatars, crowd copies, a bear kit)
// never count. A game with no three.js import is not 3D and is never looked at.
import { readFileSync } from 'node:fs';
import { CONFIG_REL } from './game-config.js';
import { DOCS } from './limits.js';
import { textFiles } from './game-scan.js';

/** The four bodies a player may wear (`player.avatar:<kit>`). */
export const AVATAR_KITS = ['beyonder', 'ape', 'bull', 'bear'];
/** The heroes a game may keep instead of the player's avatar. */
export const HERO_KINDS = ['mascot', 'vehicle'];
export const HERO_REASON_MAX = 140;

const COMMENT_LINE = /^\s*(?:\/\/|\/?\*|<!--|#)/;
const THREE_IMPORT = /\bfrom\s+['"]three(?:\/[^'"]*)?['"]|\bimport\s*\(\s*['"]three['"]\s*\)|\brequire\s*\(\s*['"]three['"]\s*\)/;
/** The player's avatar, loaded: the avatar loader, or the capability asked directly. */
const AVATAR_LOAD = /\b(?:loadPlayerAvatar|loadAvatar)\s*\(|\brequest\s*\(\s*['"]player\.avatar['"]/;
/** The games library's older helpers for the player's own bull or ape. */
const LEGACY_HELPER = /characters\/(?:player-bull|apes)(?:\.[jt]s)?['"]|\b(?:playerApe|platformApe|askOwnBull|libraryBull)\s*\(/;
const COBI_KIT = /\bCobiKit\.load\s*\(/;
const BEAR_KIT = /bear/i;
/** A name for the player's own character on the same line: player, hero, me (never players or heroes). */
const PLAYER_WORD = /\b(?:[Pp]layer|PLAYER)(?!s\b|S\b)\w*|\b(?:[Hh]ero|HERO)(?!es\b|ES\b)\w*|\bme\b/;
/** The library's loadCharacter(id), called as a function: a scene's own loadCharacter() method (scene.loadCharacter()) is
 *  how the template and the starters load the avatar, and never counts. */
const LOAD_CHARACTER = /(?<![.\w$])loadCharacter\s*\(\s*[^)\s]/;
const KIT_BUILD = /\.build\s*\(/;
const GLTF = /\bGLTFLoader\b/;
const SKINNED = /\bSkinnedMesh\b|\bAnimationMixer\b|\bSkeletonUtils\b|\bisSkinnedMesh\b|\bnew\s+Animator\s*\(/;
const GLTF_LOAD = /\.(?:load|loadAsync|parse|parseAsync)\s*\(/;
/** A class for the player's character (Player, Hero, PlayerCharacter, HeroModel); never a scene or a controller
 *  (HeroScene, PlayerInput). */
const HERO_CLASS = /\bclass\s+(?:Player|Hero)(?:Character|Avatar|Model|Mesh|Rig|Body)?\b/;

const KIT_USE = /['"]player\.avatar:([a-z0-9][a-z0-9-]*)['"]/g;
const HERO_OBJECT = /\b(?:hero\s*:|declareHero\s*\()\s*\{([^{}]*)\}/;

/** The config's text without its comments, so an example in a comment never reads as a declaration. */
export function withoutComments(text) {
  return (text ?? '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
}

/** The first line in `text` that `test` accepts, as { line, text }, or null. Comment lines are skipped and a trailing
 *  comment is cut off first ("// not the player" never names the player). */
function firstLine(text, test) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (COMMENT_LINE.test(lines[i])) continue;
    const code = lines[i].replace(/(^|\s)\/\/.*$/, '$1');
    if (test(code)) return { line: i + 1, text: code.trim() };
  }
  return null;
}

/** Where the source shows a character as the player's hero, as { rel, line, what }, or null. */
export function findCharacterHero(sources) {
  for (const s of sources) {
    const at = (hit, what) => (hit ? { rel: s.rel, line: hit.line, what } : null);
    const legacy = at(firstLine(s.text, (l) => LEGACY_HELPER.test(l)), "the games library's older player helper (player-bull or apes)");
    if (legacy) return legacy;
    const cobi = at(firstLine(s.text, (l) => COBI_KIT.test(l) && !BEAR_KIT.test(l)), 'the COBI bull kit (CobiKit.load)');
    if (cobi) return cobi;
    const named = at(firstLine(s.text, (l) => LOAD_CHARACTER.test(l) && PLAYER_WORD.test(l)), 'a library character loaded as the player (loadCharacter)');
    if (named) return named;
    if (/\bAvatarKit\b/.test(s.text)) {
      const built = at(firstLine(s.text, (l) => KIT_BUILD.test(l) && PLAYER_WORD.test(l)), 'an avatar-kit body built for the player (AvatarKit ... build)');
      if (built) return built;
    }
    if (GLTF.test(s.text) && SKINNED.test(s.text)) {
      const model = at(firstLine(s.text, (l) => GLTF_LOAD.test(l) && PLAYER_WORD.test(l)) ?? firstLine(s.text, (l) => HERO_CLASS.test(l)), 'a rigged model loaded as the player (GLTFLoader with a skeleton)');
      if (model) return model;
    }
  }
  return null;
}

/** The hero the config declares: from the manifest when the config was evaluated, else read from its text. */
export function declaredHero(manifest, configText) {
  if (manifest) return manifest.hero === undefined ? null : manifest.hero;
  const m = HERO_OBJECT.exec(configText ?? '');
  if (!m) return null;
  const body = m[1];
  const kind = /\bkind\s*:\s*(['"`])([^'"`]*)\1/.exec(body)?.[2];
  const reason = /\breason\s*:\s*(['"`])((?:(?!\1)[^\\]|\\.)*)\1/.exec(body)?.[2];
  return { ...(kind !== undefined ? { kind } : {}), ...(reason !== undefined ? { reason } : {}) };
}

/** What is wrong with a hero declaration, or null when it is a valid opt-out. */
export function heroProblem(hero) {
  if (!hero || typeof hero !== 'object') return 'is not an object';
  if (!HERO_KINDS.includes(hero.kind)) return `has kind ${JSON.stringify(hero.kind)}; a hero the game keeps is 'mascot' or 'vehicle'`;
  const reason = typeof hero.reason === 'string' ? hero.reason.trim() : '';
  if (!reason) return 'has no reason; say why in a few words';
  if (reason.length > HERO_REASON_MAX) return `has a reason of ${reason.length} characters; at most ${HERO_REASON_MAX}`;
  return null;
}

/** The avatar kits the config declares in uses (from the manifest, else from its text). */
export function declaredKits(manifest, configText) {
  const entries = manifest ? (Array.isArray(manifest.uses) ? manifest.uses : []) : [...(configText ?? '').matchAll(KIT_USE)].map((m) => `player.avatar:${m[1]}`);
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
 * some of the four bodies gets an info line for the reviewer (single-kit games, such as bull-only ones, are fine).
 */
export function checkHero(gameDir, files, templateOwned, manifest, report) {
  const sources = textFiles(files, templateOwned).filter((f) => /\.(?:[cm]?[jt]sx?)$/.test(f.rel)).map((f) => ({ rel: f.rel, text: readFileSync(f.abs, 'utf8') }));
  const configText = withoutComments(sources.find((s) => s.rel === CONFIG_REL)?.text ?? '');
  const code = sources.filter((s) => s.rel !== CONFIG_REL);

  const hero = declaredHero(manifest, configText);
  if (hero !== null) {
    const problem = heroProblem(hero);
    if (problem) {
      report.error('GAME_HERO_NOT_AVATAR', CONFIG_REL, `The config declares a hero of the game's own, but it ${problem}; it is not an opt-out until it is well formed.`, "hero: { kind: 'mascot', reason: 'Pip the penguin is the game' } (or kind 'vehicle'), the reason at most 140 characters; or drop it and make the hero the player's own avatar.", { docs: DOCS.hero });
    } else {
      report.fact('hero', { kind: hero.kind, reason: hero.reason.trim() });
      return; // the game keeps its own mascot or vehicle
    }
  }

  const threeD = code.find((s) => THREE_IMPORT.test(s.text));
  if (!threeD) return; // a 2D game: no 3D hero

  const avatar = code.map((s) => ({ s, hit: firstLine(s.text, (l) => AVATAR_LOAD.test(l)) })).find((x) => x.hit);
  const character = findCharacterHero(code);
  if (!avatar) {
    if (!character) return; // no character as the hero that the scan can see: not flagged
    report.error('GAME_HERO_NOT_AVATAR', character.rel, `The hero is a character (${character.what}), but the game never loads the player's own avatar: every player plays as the same character instead of the look they chose.`, "Load the hero with loadPlayerAvatar() from src/beyondplay-avatar.ts (a stand-in until it arrives, swapped on onAvatarChange), as the template's src/scene.ts and every starter do, and declare uses: ['player.avatar:beyonder', 'player.avatar:ape', 'player.avatar:bull', 'player.avatar:bear']. A mascot or vehicle hero keeps its own and says so: defineSoloGame({ ..., hero: { kind: 'mascot', reason: '...' } }).", { line: character.line, docs: DOCS.hero });
    return;
  }
  const kits = declaredKits(manifest, configText);
  if (!kits.length) {
    report.error('GAME_HERO_NOT_AVATAR', avatar.s.rel, "The game loads the player's avatar but the config declares no avatar kit: the platform answers nothing, so every player gets the default look instead of their own.", "Declare every avatar kit in src/beyondplay.config.ts: uses: ['player.avatar:beyonder', 'player.avatar:ape', 'player.avatar:bull', 'player.avatar:bear'] (only the ones the game can show, when it is single-kit by design).", { line: avatar.hit.line, docs: DOCS.hero });
    return;
  }
  const missing = AVATAR_KITS.filter((k) => !kits.includes(k));
  if (missing.length) {
    report.info('GAME_HERO_NOT_AVATAR', CONFIG_REL, `The hero is the player's avatar in ${kits.map((k) => `player.avatar:${k}`).join(', ')} only: a player whose avatar is a ${missing.join(', a ')} plays as the platform's pick in a declared kit. Fine when the game is single-kit by design.`, `Declare ${missing.map((k) => `'player.avatar:${k}'`).join(', ')} too unless the game can only show ${kits.length === 1 ? `the ${kits[0]}` : 'those bodies'}.`, { docs: DOCS.hero });
  }
}
