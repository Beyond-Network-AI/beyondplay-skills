// GAME_HERO_NOT_AVATAR: in a 3D game where the player controls a character, the hero is the player's own avatar
// (src/game-hero.js). The template and every genre starter pass; a character hero that is not the avatar is flagged;
// a declared mascot or vehicle, a 2D game, and a game with no character are left alone; enemies, other characters
// and crowds never count.
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkGame } from '../src/game.js';
import { declaredHero, findCharacterHero, heroProblem, withoutComments } from '../src/game-hero.js';
import { checkConcept, ruleFor } from '../src/rules.js';
import { REPO, TEMPLATE, copyGame, issue, tmp, write } from './helpers.js';

const CODE = 'GAME_HERO_NOT_AVATAR';
const STARTERS = join(REPO, 'starters');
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
});

describe('GAME_HERO_NOT_AVATAR: what passes', () => {
  it('passes the template, with the config evaluated and read as text (the hosted check)', async () => {
    const report = await run(TEMPLATE);
    expect(heroIssues(report)).toEqual([]);
    expect(report.ok).toBe(true);
    const hosted = await run(TEMPLATE, { skipConfig: true });
    expect(heroIssues(hosted)).toEqual([]);
    expect(hosted.facts.hero).toBeUndefined(); // the commented example in the config is not a declaration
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
    ['the COBI bull kit', "import { CobiKit } from './cobi-kit';\nexport const kit = () => CobiKit.load('https://assets.beyondplay.xyz/cobi/kit/v2/phone/', { tokens: false });", 'COBI bull kit', 3],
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
      ownScene(dir, "import { CobiKit } from './cobi-kit';\nexport const kit = () => CobiKit.load('/bulls/');");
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
    expect(declaredHero({ playerMode: 'single' }, 'hero: { kind: "mascot", reason: "x" }')).toBeNull(); // the manifest wins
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
