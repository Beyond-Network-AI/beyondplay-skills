// GAME_HERO_NOT_AVATAR: in a 3D game where the player controls a character, the hero is the player's own avatar
// (src/game-hero.js). The template and every genre starter pass; a character hero that is not the avatar is flagged;
// a declared mascot or vehicle, a 2D game, and a game with no character are left alone; enemies, other characters
// and crowds never count.
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkGame } from '../src/game.js';
import { THREE_IMPORT, declaredHero, findAvatarLoad, findCharacterHero, heroInConfig, heroProblem, scanSource, withoutComments } from '../src/game-hero.js';
import { checkConcept, ruleFor } from '../src/rules.js';
import { REPO, TEMPLATE, copyGame, issue, tmp, write } from './helpers.js';

const CODE = 'GAME_HERO_NOT_AVATAR';
const STARTERS = join(REPO, 'starters');

/** A named character's rule in full, as the rule row, check_concept, the skill and the contract say it. */
const NAMED_CHARACTER_RULE = "A character the creator names (a ninja, a cat, a knight, a robot) is not a mascot: the player's avatar plays that role, with a name, and at most small props on its head, back or hand attachment points (a cap, small horns, a badge, a held item, a cape that hangs behind and does not cover the body). Its face and body stay recognisable as the player's own avatar: nothing that covers the face or head (no hood, mask or helmet), nothing worn over the body (no suit, armour or shell), never a body-covering mesh or a replacement body, and no tail or other piece that makes it look like a different character. Never hide, recolour, rescale or swap any part of the avatar's look to play the role. If the creator asks for a full costume, keep the avatar visible and offer small props instead (or a mascot only if they insist the hero must not be the player's avatar).";
/** The rule in short, for a fix line, a checklist or a comment. */
const NAMED_CHARACTER_SHORT = "a name, and at most small props on its head, back or hand attachment points; its face and body stay recognisable as the player's own avatar, with nothing covering the face or body and no tail or other piece that makes it look like a different character";
/** What GAME_HERO_DECLARED tells a game that declared a named character as its mascot. */
const DROP_DECLARATION = `is the player's avatar in that role, with ${NAMED_CHARACTER_SHORT}: drop the declaration and load it with loadPlayerAvatar().`;
const RECOGNISABLE = /face and body stay recognisable as the player's own avatar/;
/** The permissive wordings the rule replaced ("a full costume", what a creator may ask for, stays). */
const PERMISSIVE = /\b(?:with|in|wears?|wearing) a costume\b|\bcostume, props\b|\bprops (?:and|or) a name\b|\bprops, a name\b|\bdress(?:ed)? (?:it|the avatar) for (?:it|the role)\b|\bdressed for the role\b|\bdress it, keep it\b/i;
const dirs = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true }); });

function game() {
  const dir = copyGame(join(tmp('bp-hero-'), 'hero-game'));
  dirs.push(dir);
  return dir;
}
const heroIssues = (report) => report.issues.filter((i) => i.code === CODE);
const run = (dir, opts = {}) => checkGame(dir, { template: TEMPLATE, ...opts });

/** The template's config with `uses` (and an optional hero declaration) swapped in. */
function config(dir, { uses, hero } = {}) {
  const abs = join(dir, 'src/beyondplay.config.ts');
  let text = readFileSync(abs, 'utf8');
  text = text.replace(/^  uses: \[[^\]]*\],/m, `  uses: ${JSON.stringify(uses ?? ['share'])},${hero ? ` hero: ${hero},` : ''}`);
  writeFileSync(abs, text);
}

/** A scene of the game's own that draws a character hero some way, and never loads the player's avatar. */
function ownScene(dir, body) {
  write(join(dir, 'src/scene.ts'), `import * as THREE from 'three';\n${body}\nexport class HeroScene {\n  constructor(_c: HTMLCanvasElement, _t = false) {}\n  resize(_w: number, _h: number) {}\n  async loadCharacter() {}\n  event(_n: string) {}\n  draw(_dt: number) {}\n  perf() { return { calls: 0, triangles: 0 }; }\n  dispose() {}\n}\n`);
}

/** The documented way to drop the hero for a 2D game: delete src/scene.ts, the lines marked hero in src/App.tsx and
 *  the player.avatar entries in the config. */
function dropHero(dir) {
  rmSync(join(dir, 'src/scene.ts'));
  const app = join(dir, 'src/App.tsx');
  writeFileSync(app, readFileSync(app, 'utf8').split('\n').filter((l) => !/hero/i.test(l)).join('\n'));
  config(dir, { uses: ['share'] });
}

describe('GAME_HERO_NOT_AVATAR: the rule', () => {
  it('is listing tier and points at the avatar loader, the four kits, the playbook and the opt-out', () => {
    const rule = ruleFor(CODE);
    expect(rule.tier).toBe('listing');
    for (const word of ['loadPlayerAvatar', 'player.avatar:beyonder', 'player.avatar:bear', 'avatars playbook', "kind: 'mascot'"]) expect(rule.instead).toContain(word);
  });

  it('answers a mascot or vehicle concept as conditional on the declaration', () => {
    const r = checkConcept({ description: 'A 3D slalom where you play as a penguin, the mascot of the game' });
    const v = r.verdicts.find((x) => x.feature === 'own_hero');
    expect(v).toMatchObject({ allowed: 'conditional', code: CODE, tier: 'listing' });
    expect(v.instead).toContain('hero: {');
    expect(checkConcept({ description: 'a puzzle about stacking blocks' }).verdicts.some((x) => x.feature === 'own_hero')).toBe(false);
  });

  it('says a character the creator names is the player\'s avatar in the role, never a mascot (A5)', () => {
    const v = checkConcept({ description: 'A 3D runner where you play as a ninja' }).verdicts.find((x) => x.feature === 'own_hero');
    expect(v).toMatchObject({ allowed: 'conditional', code: CODE, tier: 'listing' });
    for (const word of ['ninja', 'established', 'insists', 'vehicle', "hero: { kind: 'mascot'"]) expect(`${v.verdict} ${v.instead}`).toContain(word);
    expect(v.verdict).toContain(NAMED_CHARACTER_RULE);
    expect(v.verdict).toMatch(RECOGNISABLE);
    expect(v.instead).toContain(`; a named character is that avatar, with ${NAMED_CHARACTER_SHORT}.`);
    expect(`${v.verdict} ${v.instead}`).not.toMatch(PERMISSIVE);
    expect(checkConcept({ description: 'you ride a bike through the city' }).verdicts.some((x) => x.feature === 'own_hero')).toBe(true);
  });

  it('never reads a board game as a vehicle hero (K9)', () => {
    expect(checkConcept({ description: 'A 2D game where the player controls the board and swaps gems' }).verdicts.some((x) => x.feature === 'own_hero')).toBe(false);
    expect(checkConcept({ description: 'you ride a skateboard down the hill' }).verdicts.some((x) => x.feature === 'own_hero')).toBe(true);
  });

  it('pins the declaration note for the reviewer (GAME_HERO_DECLARED) at review tier', () => {
    expect(ruleFor('GAME_HERO_DECLARED')).toMatchObject({ tier: 'review' });
  });
});

describe("a named character's role dressing: small props only, the avatar stays recognisable", () => {
  // A generated game covered the player's avatar with a full hood and a tail because the kit said a named character
  // may wear "a costume". A named character is the player's avatar in that role, with a name and at most small props
  // on its attachment points; its face and body stay recognisable. Every source says it in the same words.
  const read = (rel) => readFileSync(join(REPO, rel), 'utf8');
  const flat = (text) => text.replace(/\s+/g, ' ');
  /** A comment block read as one line: each `// ` line break becomes a space. */
  const comment = (text) => text.replace(/\n\/\/ /g, ' ');
  const NAMED = /a ninja, a cat, a knight,? (?:or )?a robot/g;
  const MASCOT = "`kind: 'mascot'` is only for a game about one specific established character of its own (a brand's mascot, like the penguin or the fox), or when the creator insists the hero must not be the player's avatar; `kind: 'vehicle'` only when the player controls a vehicle";
  const SKILL = () => read('skills/beyondplay-game/SKILL.md');
  const CONTRACT = () => read('skills/beyondplay-game/references/contract.md');
  const SCENE = () => read('template/src/scene.ts');
  const CONFIG = () => read('template/src/beyondplay.config.ts');

  it('catches every permissive wording it replaced, and not "a full costume"', () => {
    for (const old of [
      "is the player's avatar in that role (a costume, props and a name are fine), never a mascot.",
      'is that avatar in the role: a costume, props and a name are fine, and it is not a mascot.',
      "the player's avatar plays that role, with a costume, props and a name if you like.",
      "the player's avatar plays that role, with a costume, props or a name.",
      'A named character is that avatar, dressed for the role.',
      'with every avatar kit declared in uses, and dress it for the role.',
      "is the player's avatar in that role: dress it, keep it.",
    ]) expect(old).toMatch(PERMISSIVE);
    expect(NAMED_CHARACTER_RULE).toContain('asks for a full costume');
    expect(NAMED_CHARACTER_RULE).not.toMatch(PERMISSIVE);
  });

  it('is the GAME_HERO_NOT_AVATAR rule and its fix line, with the opt-out kept', () => {
    const rule = ruleFor(CODE);
    expect(rule).toMatchObject({ code: CODE, tier: 'listing' });
    expect(rule.rule).toContain(NAMED_CHARACTER_RULE);
    expect(rule.instead).toContain(`A named character is that avatar, with ${NAMED_CHARACTER_SHORT}.`);
    expect(`${rule.rule} ${rule.instead}`).not.toMatch(PERMISSIVE);
    expect(rule.rule).toContain("or whose creator insists the hero must not be the player's avatar, declares a mascot; only a game where the player controls a vehicle, not a character, declares a vehicle; both with a reason.");
    expect(rule.instead).toContain("A mascot or vehicle hero keeps its own and says why: defineSoloGame({ ..., hero: { kind: 'mascot', reason: 'Pip the penguin is the game' } }).");
  });

  it('is the GAME_HERO_DECLARED fix line for a named character declared as a mascot', () => {
    expect(ruleFor('GAME_HERO_DECLARED').instead).toContain(`A character the creator named ${DROP_DECLARATION}`);
  });

  it('is in the skill, its checklist and the contract, in full, after the names', () => {
    for (const [name, raw] of [['SKILL.md', SKILL()], ['contract.md', CONTRACT()]]) {
      const text = flat(raw);
      expect(text, name).toContain(NAMED_CHARACTER_RULE);
      expect(text, name).toContain(MASCOT);
      expect(text, name).not.toMatch(PERMISSIVE);
      const at = [...text.matchAll(NAMED)].map((m) => m.index);
      expect(at.length, name).toBeGreaterThan(0);
      for (const i of at) expect(text.slice(i, i + 1000), `${name} at ${i}`).toContain(NAMED_CHARACTER_SHORT.slice(0, NAMED_CHARACTER_SHORT.indexOf(';')));
    }
    const check = SKILL().split('\n').find((l) => l.startsWith('- [ ] A 3D game with a character hero plays it as the player\'s own avatar'));
    expect(check).toContain(`a character the creator named is the avatar in that role (${NAMED_CHARACTER_SHORT})`);
  });

  it("is in the template's src/scene.ts and config comments", () => {
    expect(comment(SCENE())).toContain(`A character the game names (a ninja, a cat, a knight) is the player's avatar in that role, with ${NAMED_CHARACTER_SHORT}.`);
    expect(comment(CONFIG())).toContain(`A character the game names (a ninja, a cat) is the player's avatar in that role, with ${NAMED_CHARACTER_SHORT}.`);
    for (const text of [SCENE(), CONFIG()]) {
      expect(text).not.toMatch(PERMISSIVE);
      expect(text).toContain("hero: { kind: 'mascot', reason: 'Pip the penguin is the game' }");
    }
  });

  // Every text file an agent or a creator reads: the skill, the template, the starters, the docs and the validator.
  // This file quotes the old wordings as fixtures; it is outside these roots, and skipped by name should they take it in.
  const ROOTS = ['skills', 'template', 'starters', 'docs', 'tools/beyondplay-check/src'];
  const SELF = 'tools/beyondplay-check/__tests__/hero.test.js';
  const TEXT = /\.(?:md|[cm]?[jt]sx?|json|html|css|txt|ya?ml)$/;
  const walk = (rel) => readdirSync(join(REPO, rel), { withFileTypes: true }).flatMap((d) => {
    const child = `${rel}/${d.name}`;
    if (d.isDirectory()) return d.name === 'node_modules' || d.name === 'dist' ? [] : walk(child);
    return TEXT.test(d.name) && child !== SELF ? [child] : [];
  });
  const FILES = () => ROOTS.flatMap(walk);
  /** Lines read as prose: each line's indent and comment marker dropped, the lines joined, whitespace flattened. */
  const prose = (lines) => lines.map((l) => l.replace(/^\s*(?:\/\/+|\/\*+|\*+)?\s*/, '')).join(' ').replace(/\s+/g, ' ');
  /** A file's paragraphs and comment blocks, each read as prose. A blank line, a markdown list item or heading, or a
   *  change between comment and code starts a new one; every line of code is one of its own. */
  function blocks(rel, text) {
    const md = rel.endsWith('.md');
    const out = [];
    let kind = null;
    for (const line of text.split('\n')) {
      const now = !line.trim() ? null : md ? 'md' : /^\s*(?:\/\/|\/\*|\*)/.test(line) ? 'comment' : 'code';
      if (now && (now !== kind || now === 'code' || (md && /^\s*(?:[-*+]|\d+\.|#+)\s/.test(line)))) out.push([]);
      if (now) out.at(-1).push(line);
      kind = now;
    }
    return out.map(prose);
  }
  /** History: what the kit said before, quoted or kept as it was written in docs/STATUS.md. */
  const HISTORY = {
    costume: [['docs/STATUS.md', 'The kit used to say a named character may wear "a costume"']], // 13 December 2026
    role: [['docs/STATUS.md', "A named character is the player's avatar in the role; `mascot` is only for a game about one established character of its own."]], // 11 December 2026
  };
  const isHistory = (list, rel, text, at) => list.some(([file, quote]) => {
    if (file !== rel) return false;
    for (let i = text.indexOf(quote); i !== -1; i = text.indexOf(quote, i + 1)) if (i <= at && at < i + quote.length) return true;
    return false;
  });
  const around = (text, at) => text.slice(Math.max(0, at - 60), at + 60);

  it('walks every text file under the skill, the template, the starters, the docs and the validator', () => {
    expect(FILES()).toEqual(expect.arrayContaining([
      'skills/beyondplay-game/SKILL.md', 'skills/beyondplay-game/references/contract.md', 'template/src/scene.ts',
      'template/src/crowd-copy.ts', 'starters/runner/src/scene.ts', 'starters/runner/smoke.driver.mjs', 'docs/STATUS.md',
      'tools/beyondplay-check/src/rules.js', 'tools/beyondplay-check/src/game-hero.js',
    ]));
  });

  it('has no permissive wording in any of them', () => {
    const bad = FILES().flatMap((rel) => {
      const m = prose(read(rel).split('\n')).match(PERMISSIVE);
      return m ? [`${rel}: ${m[0]}`] : [];
    });
    expect(bad).toEqual([]);
  });

  it('says "costume" only as "a full costume", what a creator may ask for', () => {
    const bad = FILES().flatMap((rel) => {
      const text = prose(read(rel).split('\n'));
      return [...text.matchAll(/costume/gi)]
        .filter((m) => text.slice(Math.max(0, m.index - 7), m.index).toLowerCase() !== 'a full ' && !isHistory(HISTORY.costume, rel, text, m.index))
        .map((m) => `${rel}: ${around(text, m.index)}`);
    });
    expect(bad).toEqual([]);
  });

  it('follows every "avatar in that role" with "at most small props", in the same paragraph or comment block', () => {
    const bad = FILES().flatMap((rel) => blocks(rel, read(rel)).flatMap((block) => [...block.matchAll(/avatar in (?:that|the) role/gi)]
      .filter((m) => !block.slice(m.index).includes('at most small props') && !isHistory(HISTORY.role, rel, block, m.index))
      .map((m) => `${rel}: ${around(block, m.index)}`)));
    expect(bad).toEqual([]);
  });
});

describe('GAME_HERO_NOT_AVATAR: what passes', () => {
  it('passes the template, with the config evaluated and read as text (the hosted check)', async () => {
    const report = await run(TEMPLATE);
    expect(heroIssues(report)).toEqual([]);
    expect(report.ok).toBe(true);
    const hosted = await run(TEMPLATE, { skipConfig: true });
    expect(heroIssues(hosted)).toEqual([]);
    expect(hosted.facts.hero).toBeUndefined(); // the commented example in the config is not a declaration
    expect(issue(hosted, 'GAME_HERO_DECLARED')).toBeUndefined();
  });

  const starters = existsSync(STARTERS) ? readdirSync(STARTERS).filter((n) => existsSync(join(STARTERS, n, 'starter.json'))) : [];
  it.each(starters)('passes the %s starter laid over the template', async (name) => {
    const dir = game();
    cpSync(join(STARTERS, name), dir, { recursive: true, filter: (src) => !src.endsWith('starter.json') && !src.endsWith('CREDITS.library.md') });
    expect(heroIssues(await run(dir))).toEqual([]);
    expect(heroIssues(await run(dir, { skipConfig: true }))).toEqual([]);
  });

  it('passes a declared mascot hero, and carries the declaration as the fact hero', async () => {
    const dir = game();
    ownScene(dir, "import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';\nconst loader = new GLTFLoader();\nexport const mixer = new THREE.AnimationMixer(new THREE.Object3D());\nexport const load = () => loader.loadAsync('/penguin.glb').then((g) => { const player = g.scene; return player; });\nexport const again = (playerUrl: string) => loader.load(playerUrl, () => {});");
    config(dir, { uses: ['share'], hero: "{ kind: 'mascot', reason: 'Pip the penguin is the game' }" });
    for (const opts of [{}, { skipConfig: true }]) {
      const report = await run(dir, opts);
      expect(heroIssues(report)).toEqual([]);
      expect(report.facts.hero).toEqual({ kind: 'mascot', reason: 'Pip the penguin is the game' });
      // The reviewer sees the declaration, its kind and its reason, as an info line (A6).
      const note = issue(report, 'GAME_HERO_DECLARED');
      expect(note).toMatchObject({ severity: 'info', path: 'src/beyondplay.config.ts' });
      expect(note.message).toContain("kind: 'mascot'");
      expect(note.message).toContain('Pip the penguin is the game');
      expect(note.remediation).toContain(`A character the creator named (a ninja, a cat, a knight) ${DROP_DECLARATION}`);
      expect(report.ok).toBe(true);
    }
  });

  it('passes a 2D game: the hero dropped as the template says', async () => {
    const dir = game();
    dropHero(dir);
    expect(readFileSync(join(dir, 'src/App.tsx'), 'utf8')).not.toMatch(/scene|three/);
    const report = await run(dir);
    expect(heroIssues(report)).toEqual([]);
    expect(report.issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('never looks at a 2D game, whatever it names its character', async () => {
    const dir = game();
    dropHero(dir);
    write(join(dir, 'src/sprites.ts'), "import { loadCharacter } from './beyondplay-characters';\nexport const hero = loadCharacter('ape');\n");
    expect(heroIssues(await run(dir))).toEqual([]);
  });

  it('passes a 3D game with no character: an abstract hero, a vehicle with no skeleton', async () => {
    const dir = game();
    ownScene(dir, "import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';\nconst loader = new GLTFLoader();\nexport const player = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5), new THREE.MeshStandardMaterial());\nexport const car = () => loader.loadAsync('/player-car.glb');\nexport const playerCar = (playerUrl: string) => loader.load(playerUrl, () => {});");
    config(dir, { uses: ['share'] });
    expect(heroIssues(await run(dir))).toEqual([]);
  });

  it('never counts enemies, other characters or crowds', async () => {
    const dir = game();
    ownScene(dir, [
      "import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';",
      "import { loadCharacter } from './beyondplay-characters';",
      "import { loadRoomAvatars } from './beyondplay-avatar';",
      "import { CobiKit } from './cobi-kit';",
      'const loader = new GLTFLoader();',
      'export const mixer = new THREE.AnimationMixer(new THREE.Object3D());',
      "export const guide = () => loadCharacter('ape');                       // a character who is not the player",
      'export const crowd = () => loadRoomAvatars({ crowd: true });          // the other players',
      "export const bears = () => CobiKit.load('https://assets.beyondplay.xyz/barbearian/kit/'); // the bear kit: the enemies",
      "export const enemy = () => loader.loadAsync('/zombie.glb');           // a rigged enemy",
      "export const players = () => loader.load('/fans.glb', () => {});      // the players in the stands",
      "// const player = await loadCharacter('ape');                          (a comment is not code)",
    ].join('\n'));
    config(dir, { uses: ['share'] });
    expect(heroIssues(await run(dir))).toEqual([]);
  });
});

describe('GAME_HERO_NOT_AVATAR: what is flagged', () => {
  const cases = [
    ['a library character as the player', "import { loadCharacter } from './beyondplay-characters';\nexport async function load(self: { hero: unknown }) {\n  self.hero = await loadCharacter('ape');\n}", 'loadCharacter', 4],
    ['the COBI bull kit as the player', "import { CobiKit } from './cobi-kit';\nexport async function load(self: { player: unknown }) {\n  self.player = await CobiKit.load('https://assets.beyondplay.xyz/cobi/kit/v2/phone/', { tokens: false });\n}", 'COBI bull kit', 4],
    ['the COBI bull kit beside the player\'s items', "import { CobiKit } from './cobi-kit';\nimport { request } from './beyondplay-platform';\nexport const kit = () => CobiKit.load('/bulls/', { tokens: false });\nexport const mine = () => request('player.items', { collection: 'cobi' });", 'COBI bull kit', 4],
    ["the games library's player-bull helper", "import { askOwnBull } from '../../../library/characters/player-bull';\nexport const own = askOwnBull;", 'player-bull', 2],
    ['a rigged model loaded as the player', "import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';\nconst loader = new GLTFLoader();\nexport const mixer = new THREE.AnimationMixer(new THREE.Object3D());\nexport const load = (playerUrl: string) => loader.load(playerUrl, () => {});", 'rigged model', 5],
    ['an avatar-kit body built for the player', "import { AvatarKit } from './avatar-kit';\nexport async function load() {\n  const kit = await AvatarKit.load();\n  const hero = await kit.build({ body: 'bull', look: 'classic' });\n  return hero;\n}", 'avatar-kit body', 5],
  ];
  it.each(cases)('flags %s with no avatar, at the line, at listing', async (_name, body, what, line) => {
    const dir = game();
    ownScene(dir, body);
    config(dir, { uses: ['share'] });
    for (const opts of [{}, { skipConfig: true }]) {
      const report = await run(dir, opts);
      const found = issue(report, CODE);
      expect(found).toMatchObject({ severity: 'error', tier: 'listing', path: 'src/scene.ts', line });
      expect(found.message).toContain(what);
      expect(found.remediation).toContain('loadPlayerAvatar');
      expect(found.docs).toContain('avatars');
      expect(report.ok).toBe(false);
    }
  });

  it('flags a game that loads the avatar but declares no avatar kit', async () => {
    const dir = game();
    config(dir, { uses: ['share'] });
    for (const opts of [{}, { skipConfig: true }]) {
      const found = issue(await run(dir, opts), CODE);
      expect(found).toMatchObject({ severity: 'error', path: 'src/scene.ts' });
      expect(found.message).toContain('declares no avatar kit');
    }
  });

  it('notes a single-kit game for the reviewer without blocking it', async () => {
    const dir = game();
    config(dir, { uses: ['share', 'player.avatar:bull'] });
    const report = await run(dir);
    expect(heroIssues(report)).toEqual([expect.objectContaining({ severity: 'info', path: 'src/beyondplay.config.ts' })]);
    expect(issue(report, CODE).message).toContain('player.avatar:bull only');
    expect(report.ok).toBe(true);
  });

  it('flags a hero declaration with no reason or a kind it does not know, and does not take it as an opt-out', async () => {
    for (const hero of ["{ kind: 'mascot', reason: '' }", "{ kind: 'pet', reason: 'a cat' }"]) {
      const dir = game();
      ownScene(dir, "import { CobiKit } from './cobi-kit';\nexport async function load(self: { hero: unknown }) {\n  self.hero = await CobiKit.load('/bulls/');\n}");
      config(dir, { uses: ['share'], hero });
      for (const opts of [{}, { skipConfig: true }]) {
        const found = heroIssues(await run(dir, opts));
        expect(found.map((i) => i.path)).toEqual(['src/beyondplay.config.ts', 'src/scene.ts']);
        expect(found[0].message).toMatch(/no reason|kind/);
      }
    }
  });
});

describe('GAME_HERO_NOT_AVATAR: the pieces', () => {
  it('reads a hero declaration from the config text, comments ignored', () => {
    const text = "// hero: { kind: 'vehicle', reason: 'an example' }\nexport const game = defineSoloGame({ challenge, hero: { reason: \"You ride the bull's bike\", kind: 'vehicle' } });";
    expect(declaredHero(null, withoutComments(text))).toEqual({ kind: 'vehicle', reason: "You ride the bull's bike" });
    expect(declaredHero(null, withoutComments("declareHero({ kind: 'mascot', reason: 'Fox' });"))).toEqual({ kind: 'mascot', reason: 'Fox' });
    expect(declaredHero(null, withoutComments("// declareHero({ kind: 'mascot', reason: 'Fox' });"))).toBeNull();
    // The manifest wins when it carries a hero; one that does not (a kit that drops the field, as the hosted build's
    // older kit does) leaves the config's own text to say it.
    expect(declaredHero({ hero: { kind: 'vehicle', reason: 'm' } }, 'hero: { kind: "mascot", reason: "x" }')).toEqual({ kind: 'vehicle', reason: 'm' });
    expect(declaredHero({ playerMode: 'single' }, 'hero: { kind: "mascot", reason: "x" }')).toEqual({ kind: 'mascot', reason: 'x' });
    expect(declaredHero({ playerMode: 'single' }, '')).toBeNull();
  });

  it('holds the declaration to a known kind and a short reason', () => {
    expect(heroProblem({ kind: 'mascot', reason: 'Pip is the game' })).toBeNull();
    expect(heroProblem({ kind: 'vehicle', reason: ' ' })).toMatch(/no reason/);
    expect(heroProblem({ kind: 'vehicle', reason: 'x'.repeat(141) })).toMatch(/141 characters/);
    expect(heroProblem({ kind: 'avatar', reason: 'x' })).toMatch(/'mascot' or 'vehicle'/);
  });

  it('finds the player only where the line names them', () => {
    const find = (text) => findCharacterHero([{ rel: 'src/a.ts', text }]);
    expect(find("const me = await loadCharacter('ape');")).toMatchObject({ line: 1 });
    expect(find("const players = await loadCharacter('ape');")).toBeNull();
    expect(find("const heroes = [await loadCharacter('ape')];")).toBeNull();
    expect(find("const PLAYER_MODEL = await loadCharacter('ape');")).toMatchObject({ line: 1 });
    expect(find("const guide = await loadCharacter('ape'); // not the player")).toBeNull();
    expect(find('void scene.loadCharacter(); // the hero')).toBeNull();
    const rigged = "import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';\nconst mixer = new THREE.AnimationMixer(root);\n";
    expect(find(`${rigged}export class Player {\n  load() { return new GLTFLoader().loadAsync('/bull.glb'); }\n}`)).toMatchObject({ line: 3 });
    expect(find(`${rigged}export class HeroScene {\n  load() { return new GLTFLoader().loadAsync('/zombie.glb'); }\n}`)).toBeNull();
  });
});

// Fable round 1: each case the review reproduced, as a test.
describe('GAME_HERO_NOT_AVATAR: comments and strings are never code (K1)', () => {
  const find = (text) => findCharacterHero([{ rel: 'src/a.ts', text }]);

  it('blanks comments, keeps lines, and knows where strings are', () => {
    const text = "const a = 1; /* one\n two */ const b = '// not a comment';\nconst c = `x ${loadCharacter('ape')} y`; // gone\n";
    const { code, inString } = scanSource(text);
    expect(code.split('\n')).toHaveLength(text.split('\n').length);
    expect(code).not.toContain('one');
    expect(code).not.toContain('gone');
    expect(code).toContain("'// not a comment'");
    expect(inString[code.indexOf('// not')]).toBe(1);
    expect(inString[code.indexOf('loadCharacter')]).toBe(0); // a template's ${} is code
    expect(inString[code.indexOf(' y`')]).toBe(1);
  });

  it('never flags a line inside a block comment', () => {
    expect(find("/*\n  old: const player = loadCharacter('ape')\n*/\nexport const x = 1;")).toBeNull();
  });

  it('flags a private field as the player: # is not a comment', () => {
    expect(find("class Game {\n  #player = loadCharacter('knight');\n}")).toMatchObject({ line: 2 });
  });

  it('never takes a loader named in a comment or a string as the avatar loaded', async () => {
    for (const body of [
      "import { playerApe } from './apes';\nexport const a = playerApe(); /* loadPlayerAvatar() */",
      "import { playerApe } from './apes';\nexport const a = playerApe();\nexport const hint = 'loadAvatar(' + \"loadPlayerAvatar()\";",
    ]) {
      const dir = game();
      ownScene(dir, body);
      config(dir, { uses: ['share', 'player.avatar:ape'] });
      for (const opts of [{}, { skipConfig: true }]) {
        const found = issue(await run(dir, opts), CODE);
        expect(found).toMatchObject({ severity: 'error', path: 'src/scene.ts', line: 3 });
        expect(found.message).toContain('older player helper');
      }
    }
  });
});

describe('GAME_HERO_NOT_AVATAR: the avatar loaded is the avatar kit (K2)', () => {
  it("does not take a game's own loadAvatar(url) as the player's avatar", async () => {
    const dir = game();
    ownScene(dir, "export function loadAvatar(url: string) { return new THREE.TextureLoader().load(url); }\nexport const picture = loadAvatar('/profile.png');");
    config(dir, { uses: ['share'] });
    const report = await run(dir);
    expect(heroIssues(report)).toEqual([]); // not "loads the player's avatar but declares no avatar kit"
    expect(findAvatarLoad([{ rel: 'src/scene.ts', text: "function loadAvatar(u) {}\nloadAvatar('/p.png');" }])).toBeNull();
  });

  it("does not let a shop-window stand (loadAvatar(card.avatar)) clear an older player helper", async () => {
    const dir = game();
    ownScene(dir, [
      "import { askOwnBull } from '../../../library/characters/player-bull';",
      "import { loadAvatar, loadLooks } from './beyondplay-avatar';",
      'export const own = askOwnBull;',
      'export async function stand() { const looks = await loadLooks(); if (looks?.locked[0]) return loadAvatar(looks.locked[0].avatar); return null; }',
    ].join('\n'));
    config(dir, { uses: ['share', 'player.avatar:bull'] });
    expect(issue(await run(dir), CODE)).toMatchObject({ severity: 'error', line: 2 });
  });

  it('reads the loader under an alias, a namespace or a dynamic import, and loadAvatar with the look onAvatarChange brings', () => {
    const at = (text) => findAvatarLoad([{ rel: 'src/a.ts', text }]);
    expect(at("import { loadPlayerAvatar as mine } from './beyondplay-avatar';\nconst me = await mine();")).toEqual({ rel: 'src/a.ts', line: 2 });
    expect(at("import * as bp from '../beyondplay-avatar.ts';\n\nconst me = await bp.loadPlayerAvatar();")).toMatchObject({ line: 3 });
    expect(at("const { loadPlayerAvatar } = await import('./beyondplay-avatar');\nawait loadPlayerAvatar();")).toMatchObject({ line: 2 });
    expect(at("import type { LoadedAvatar } from './beyondplay-avatar';\nconst loadPlayerAvatar = () => null;\nloadPlayerAvatar();")).toBeNull();
    expect(at("request('player.avatar', { format: 1 });")).toMatchObject({ line: 1 });
    const swap = "import { loadAvatar } from './beyondplay-avatar';\nimport { onAvatarChange } from './beyondplay-platform';\nonAvatarChange((a) => { if (a) void loadAvatar(a); });";
    expect(at(swap)).toMatchObject({ line: 3 });
    expect(at("import { loadAvatar } from './beyondplay-avatar';\nloadAvatar(card.avatar);")).toBeNull(); // a stand, no look asked for
  });
});

describe('GAME_HERO_NOT_AVATAR: the declaration as the hosted check reads it (K3)', () => {
  const hosted = async (dir) => run(dir, { skipConfig: true });
  const declares = async (configText, body = "import { CobiKit } from './cobi-kit';\nexport async function load(self: { hero: unknown }) {\n  self.hero = await CobiKit.load('/bulls/');\n}") => {
    const dir = game();
    ownScene(dir, body);
    const abs = join(dir, 'src/beyondplay.config.ts');
    writeFileSync(abs, configText(readFileSync(abs, 'utf8')));
    return dir;
  };
  const swapGame = (extra, before = '') => (text) => text.replace(/^export const game = defineSoloGame\(\{[\s\S]*?\}\);/m, `${before}export const game = defineSoloGame({\n  challenge,\n  uses: ['share'],\n  ${extra}\n});`);

  it.each([
    ['a const', swapGame('hero: HERO,', "const HERO = { kind: 'mascot', reason: 'Pip the penguin is the game' } as const;\n"), { kind: 'mascot', reason: 'Pip the penguin is the game' }],
    ['a reason with //', swapGame("hero: { kind: 'vehicle', reason: 'fast // furious penguin' },"), { kind: 'vehicle', reason: 'fast // furious penguin' }],
    ['a reason with braces', swapGame("hero: { kind: 'mascot', reason: 'Pip {the penguin} is the game' },"), { kind: 'mascot', reason: 'Pip {the penguin} is the game' }],
    ['kind from a const', swapGame("hero: { kind: KIND, reason: 'You ride the bike' },", "const KIND = 'vehicle';\n"), { kind: 'vehicle', reason: 'You ride the bike' }],
    ['a shorthand hero', swapGame('hero,', "const hero = { kind: 'mascot' as const, reason: 'Fox is the game' };\n"), { kind: 'mascot', reason: 'Fox is the game' }],
  ])('reads %s the same evaluated and hosted', async (_name, edit, want) => {
    const dir = await declares(edit);
    for (const report of [await run(dir), await hosted(dir)]) {
      expect(heroIssues(report)).toEqual([]);
      expect(report.facts.hero).toEqual(want);
      expect(issue(report, 'GAME_HERO_DECLARED').message).toContain(want.reason);
    }
  });

  it('never takes a hero declaration inside a string as an opt-out', async () => {
    const dir = await declares(swapGame("hero: undefined,", "export const note = \"hero: { kind: 'mascot', reason: 'x' }\";\n"));
    expect(heroInConfig("export const note = \"hero: { kind: 'mascot', reason: 'x' }\";")).toBeNull();
    const found = heroIssues(await hosted(dir));
    expect(found.some((i) => i.severity === 'error' && i.path === 'src/scene.ts')).toBe(true);
  });

  it('asks for a literal when a declaration is there but cannot be read, rather than calling it absent', async () => {
    expect(heroInConfig("defineSoloGame({ hero: makeHero() });")).toEqual({ unreadable: ['hero'] });
    expect(heroInConfig("defineSoloGame({ hero: { kind: pick(), reason: 'x' } });")).toEqual({ reason: 'x', unreadable: ['kind'] });
    expect(heroProblem({ unreadable: ['hero'] })).toMatch(/literal/);
    const dir = await declares(swapGame('hero: makeHero(),', "function makeHero() { return { kind: 'mascot' as const, reason: 'Pip' }; }\n"));
    const found = heroIssues(await hosted(dir));
    expect(found[0]).toMatchObject({ severity: 'error', path: 'src/beyondplay.config.ts' });
    expect(found[0].message).toContain('literal');
  });

  it('never reads a type annotation or a declareHero import as a declaration', () => {
    expect(heroInConfig("import { declareHero, type HeroDecl } from './beyondplay-kit';\nconst hero: HeroDecl | null = null;")).toBeNull();
    expect(heroInConfig("declareHero({ kind: 'vehicle', reason: 'You ride the bike' });")).toEqual({ kind: 'vehicle', reason: 'You ride the bike' });
  });
});

describe('GAME_HERO_NOT_AVATAR: the COBI bull kit (K4)', () => {
  it('notes a COBI kit it cannot tie to the player for the reviewer, without blocking', async () => {
    const dir = game();
    ownScene(dir, "import { CobiKit } from './cobi-kit';\nexport async function crowd() {\n  const crowdKit = await CobiKit.load('/bulls/', { tokens: false });\n  return crowdKit;\n}");
    config(dir, { uses: ['share'] });
    for (const opts of [{}, { skipConfig: true }]) {
      const report = await run(dir, opts);
      expect(heroIssues(report)).toEqual([expect.objectContaining({ severity: 'info', path: 'src/scene.ts', line: 4 })]);
      expect(report.ok).toBe(true);
    }
  });

  it('never notes a bear kit', async () => {
    const dir = game();
    ownScene(dir, "import { CobiKit } from './cobi-kit';\nconst BEAR_KIT = '/barbearian/kit/';\nexport const foes = () => CobiKit.load(BEAR_KIT);\nexport const more = async () => { const bears = await CobiKit.load(\n  '/kit/', { tokens: false },\n); return bears; };");
    config(dir, { uses: ['share'] });
    expect(heroIssues(await run(dir))).toEqual([]);
  });
});

describe('GAME_HERO_NOT_AVATAR: the player named where it is assigned (K6)', () => {
  const find = (text) => findCharacterHero([{ rel: 'src/a.ts', text }]);

  it('reads the name left of the =, not the rest of the line', () => {
    expect(find("const foe = await loadCharacter('orc'); foe.target = player;")).toBeNull();
    expect(find("const foe = spawn(loadCharacter('orc'), player);")).toBeNull();
    expect(find("guide.follow(player, loadCharacter('ape'));")).toBeNull();
    expect(find("this.player ??= await loadCharacter('ape');")).toMatchObject({ line: 1 });
    expect(find("const roster = { player: await loadCharacter('ape') };")).toMatchObject({ line: 1 });
    expect(find("const guide: PlayerLike = await loadCharacter('ape');")).toBeNull(); // the type is not the name
    expect(find("if (ready) { setup(); }\nconst knight = await loadCharacter('knight');\nplayer.lookAt(knight);")).toBeNull();
  });

  it('reads a call a formatter wrapped over several lines', () => {
    expect(find("export async function load(self: { player: unknown }) {\n  self.player = await loadCharacter(\n    'knight',\n  );\n}")).toMatchObject({ line: 2 });
    expect(find("const hero =\n  await loadCharacter('knight');")).toMatchObject({ line: 2 });
  });

  it("never takes an avatar-kit guide who looks at me as the player", () => {
    const kit = "import { AvatarKit } from './avatar-kit';\nconst avatars = await AvatarKit.load();\n";
    expect(find(`${kit}const guide = await avatars.build({ body: 'ape', look: 'classic' }); guide.lookAt(me);`)).toBeNull();
    expect(find(`${kit}const me = await avatars.build({\n  body: 'ape',\n  look: 'classic',\n});`)).toMatchObject({ line: 3 });
  });
});

describe('GAME_HERO_NOT_AVATAR: what reads as 3D (K7)', () => {
  it('sees React Three Fiber and three.js subpaths imported dynamically, the same test as the in-app default', () => {
    for (const line of ["import { Canvas } from '@react-three/fiber';", "const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');", "import * as THREE from 'three';", "const T = require('three');"]) expect(THREE_IMPORT.test(line)).toBe(true);
    for (const line of ["import { three } from './three-ish';", "const s = 'three';"]) expect(THREE_IMPORT.test(line)).toBe(false);
  });

  it('looks at a React Three Fiber game', async () => {
    const dir = game();
    rmSync(join(dir, 'src/scene.ts'));
    write(join(dir, 'src/world.tsx'), "import { Canvas } from '@react-three/fiber';\nimport { askOwnBull } from '../../../library/characters/player-bull';\nexport const World = () => null;\nexport const own = askOwnBull;\n");
    const app = join(dir, 'src/App.tsx');
    writeFileSync(app, readFileSync(app, 'utf8').split('\n').filter((l) => !/hero/i.test(l)).join('\n'));
    config(dir, { uses: ['share'] });
    expect(issue(await run(dir), CODE)).toMatchObject({ severity: 'error', path: 'src/world.tsx', line: 2 });
  });
});

describe("the template's hero renderer (K8)", () => {
  it('turns antialiasing off on a dense screen, where it costs the most and shows the least', () => {
    const scene = readFileSync(join(TEMPLATE, 'src/scene.ts'), 'utf8');
    expect(scene).toMatch(/antialias:\s*\(window\.devicePixelRatio \|\| 1\) < 2/);
  });
});
