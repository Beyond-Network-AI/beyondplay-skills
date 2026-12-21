// src/beyondplay.config.ts: the one file a game edits. We bundle it with the
// kit (exactly as scripts/emit-manifest.mjs and scripts/conformance.mjs
// do), evaluate it against a stub window.BeyondPlay, and check the declaration
// and the manifest it produces.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import vm from 'node:vm';
import { DOCS, GAME_STORE, GAME_TUNABLES } from './limits.js';

export const CONFIG_REL = 'src/beyondplay.config.ts';
const KIT_REL = 'src/beyondplay-kit.ts';
const INSTANCE_KINDS = ['static', 'daily', 'random', 'rotating'];

const ENTRY = "export * from './src/beyondplay.config.ts';\nexport { buildManifest as __bpBuildManifest } from './src/beyondplay-kit.ts';\n";

const firstLine = (err) => String(err && err.message ? err.message : err).split('\n')[0].slice(0, 300);

/** Returns the manifest the config declares (as emit-manifest would write it), or null when it could not be built. */
export async function checkConfig(gameDir, report) {
  if (!existsSync(join(gameDir, CONFIG_REL))) {
    report.error('GAME_CONFIG_MISSING', CONFIG_REL, `${CONFIG_REL} is missing; it is the only config file a game has and the build emits beyondplay.json from it.`, 'Create it from the template: export `challenge = defineChallenge({ metricLabel, lowerIsBetter, seed, minValue, maxValue })` and `game = defineSoloGame({ challenge })`.', { docs: DOCS.contract });
    return null;
  }
  if (!existsSync(join(gameDir, KIT_REL))) return null; // the template check already reported it

  let code;
  try {
    const { build } = await import('esbuild');
    const result = await build({ stdin: { contents: ENTRY, resolveDir: gameDir, loader: 'ts', sourcefile: 'bp-check-entry.ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' });
    code = result.outputFiles[0].text;
  } catch (err) {
    report.error('GAME_CONFIG_BUILD_FAILED', CONFIG_REL, `${CONFIG_REL} does not build: ${firstLine(err)}`, 'Fix the error; the build would otherwise emit a single-player FALLBACK manifest and the game would not be challenge-ready.', { docs: DOCS.contract });
    return null;
  }

  const boards = [];
  const fakeWindow = {
    BeyondPlay: { gameOver: (o) => boards.push(o && o.board), progress() {}, ready() {}, on() {}, haptic() {}, match: null },
    BeyondPlayMatch: null,
    location: { search: '' },
    addEventListener() {},
    removeEventListener() {},
  };
  const quiet = { log() {}, warn() {}, error() {}, debug() {}, info() {} };
  const sandbox = { module: { exports: {} }, exports: {}, window: fakeWindow, console: quiet, require: createRequire(gameDir + '/'), process: { env: {} } };
  sandbox.exports = sandbox.module.exports;
  sandbox.globalThis = sandbox;
  try {
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'bp-check-bundle.cjs', timeout: 5000 });
  } catch (err) {
    report.error('GAME_CONFIG_BUILD_FAILED', CONFIG_REL, `${CONFIG_REL} throws when evaluated: ${firstLine(err)}`, 'The config must only call the kit\'s define* functions at import time; move game code and DOM access out of it.', { docs: DOCS.contract });
    return null;
  }

  // The tunables the config declared with defineTunables (src/beyondplay-tune.ts records them on the bundle's global).
  checkTunables(sandbox.__bpTunables, report);

  const exported = sandbox.module.exports || {};
  let manifest;
  try {
    manifest = exported.__bpBuildManifest();
  } catch (err) {
    report.error('GAME_CONFIG_BUILD_FAILED', CONFIG_REL, `buildManifest() threw: ${firstLine(err)}`, 'Restore src/beyondplay-kit.ts from the template.', { docs: DOCS.contract });
    return null;
  }
  const isChallenge = (v) => v && typeof v.submit === 'function' && v.__decl;
  const handle = Object.values(exported).find(isChallenge);
  if (!handle) {
    const solo = Object.values(exported).find((v) => v && typeof v.endRun === 'function' && !isChallenge(v));
    if (manifest && manifest.playerMode === 'single' && solo) {
      // Solo, score-only games are allowed (founder decision 2026-10-24); one run report on the default board.
      solo.endRun(1234);
      if (boards.length !== 1) {
        report.error('GAME_CONFIG_BOARD_MISMATCH', CONFIG_REL, `game.endRun(1234) posted to ${boards.length} boards (${JSON.stringify(boards)}); a solo game reports one run on the default board.`, 'Do not wrap endRun(); restore src/beyondplay-kit.ts from the template.', { docs: DOCS.smoke });
      } else {
        report.info('GAME_CONFIG_SOLO', CONFIG_REL, 'Solo declaration (defineSoloGame without a challenge): the game publishes score-only, with no duel.', 'Allowed. To make it duel-able later, export `challenge = defineChallenge({ metricLabel, ... })` and pass it to defineSoloGame.', { docs: DOCS.contract });
      }
    } else if (manifest && manifest.playerMode === 'single') {
      report.error('GAME_CONFIG_INVALID', CONFIG_REL, 'Neither a challenge handle nor a solo game handle is exported.', 'Export `game = defineSoloGame({})` for a score-only game, or `challenge = defineChallenge({...})` for a duel-able one.', { docs: DOCS.contract });
    } else {
      report.error('GAME_CONFIG_INVALID', CONFIG_REL, 'defineChallenge() was called but its handle is not exported.', 'Export it: `export const challenge = defineChallenge({...})` so the game (and the conformance check) can reach submit().', { docs: DOCS.contract });
    }
    return manifest;
  }

  const d = handle.__decl;
  const bad = (what, fix) => report.error('GAME_CONFIG_INVALID', CONFIG_REL, `defineChallenge: ${what}.`, fix, { docs: DOCS.contract });
  if (typeof d.metricLabel !== 'string' || !d.metricLabel.trim()) bad('metricLabel must be a non-empty string ("Score", "Time", "Strokes")', 'Set metricLabel to what the number means on the card.');
  if (d.lowerIsBetter !== undefined && typeof d.lowerIsBetter !== 'boolean') bad('lowerIsBetter must be a boolean', 'true when the lowest value wins (time, strokes), false or omitted otherwise.');
  if (d.seed !== undefined && typeof d.seed !== 'boolean') bad('seed must be a boolean', 'true when content varies per play so both duelists get the same seed.');
  if (d.instanceKind !== undefined && !INSTANCE_KINDS.includes(d.instanceKind)) bad(`instanceKind must be one of ${INSTANCE_KINDS.join(', ')}`, 'Omit it (defaults to random when seed is true, else static) or pick a listed kind.');
  for (const k of ['minValue', 'maxValue']) {
    if (d[k] !== undefined && !Number.isFinite(d[k])) bad(`${k} must be a finite number`, 'Set sane score bounds or omit them.');
  }
  if (Number.isFinite(d.minValue) && Number.isFinite(d.maxValue) && d.minValue > d.maxValue) bad('minValue is greater than maxValue', 'Swap or fix the bounds.');
  // The bound on the winning side: the server rejects a value past it, so a bug that lets a score run free never reaches the board.
  const winning = d.lowerIsBetter === true ? 'minValue' : 'maxValue';
  if (!Number.isFinite(d[winning])) {
    report.warning('GAME_SCORE_UNBOUNDED', CONFIG_REL, `defineChallenge declares no ${winning}: the server accepts any ${d.lowerIsBetter === true ? 'low' : 'high'} value, so a bug that lets a score run free reaches the board.`, `Set ${winning} just ${d.lowerIsBetter === true ? 'below' : 'above'} the best an honest run can reach, from the game's own numbers.`, { docs: DOCS.contract });
  }

  const unit = Array.isArray(manifest && manifest.challenge) ? manifest.challenge[0] : null;
  if (!unit || manifest.playerMode !== 'duel') {
    bad(`the manifest is not a duel declaration (${JSON.stringify(manifest)})`, 'Restore src/beyondplay-kit.ts from the template; the kit maps defineChallenge() to one challenge unit.');
    return manifest;
  }
  if (unit.instanceKind === 'random' && !unit.needsSeed) bad('procedural content (instanceKind random) requires seed: true so both duelists share the course', 'Set seed: true and derive the run from getMatch()?.seed.');
  handle.submit(1234);
  if (boards.length !== 1 || boards[0] !== unit.boardId) {
    report.error('GAME_CONFIG_BOARD_MISMATCH', CONFIG_REL, `submit() scored boards ${JSON.stringify(boards)} but the manifest declares '${unit.boardId}'.`, 'Do not wrap or re-implement submit(); restore src/beyondplay-kit.ts from the template.', { docs: DOCS.smoke });
  }
  return manifest;
}

const TUNE_KEY = new RegExp(GAME_TUNABLES.keyPattern);

/**
 * The tunables the config declares with defineTunables, against their limits. A tunable that breaks one still plays
 * its declared value; the preview leaves out its slider, so each is a warning here (GAME_TUNABLES_INVALID).
 * Returns the keys that pass (the `tunables` fact).
 */
export function checkTunables(decls, report) {
  if (decls === undefined || decls === null) return [];
  const bad = (what, fix) => report.warning('GAME_TUNABLES_INVALID', CONFIG_REL, `defineTunables: ${what}.`, fix, { docs: DOCS.tunables });
  if (typeof decls !== 'object' || Array.isArray(decls)) { bad('the declaration is not an object of tunables', "defineTunables({ speed: { value: 8, min: 5, max: 12, step: 0.5, label: 'Speed' } })."); return []; }
  const keys = Object.keys(decls);
  if (keys.length > GAME_TUNABLES.maxTunables) bad(`${keys.length} tunables; a game declares at most ${GAME_TUNABLES.maxTunables}`, 'Keep the main numbers a creator tunes (speed, spawn rate, cooldowns, counts); the preview shows the first 12.');
  const good = [];
  for (const key of keys) {
    const d = decls[key];
    let ok = true;
    const fail = (what, fix) => { ok = false; bad(what, fix); };
    if (!TUNE_KEY.test(key)) fail(`'${key}' needs a camelCase key of letters and digits, starting with a lower-case letter, at most 32 characters`, "Name it like 'speed' or 'spawnGap'.");
    if (!d || typeof d !== 'object') { fail(`'${key}' is not { value, min, max }`, '{ value: 8, min: 5, max: 12, step: 0.5 }.'); continue; }
    const num = (v) => typeof v === 'number' && Number.isFinite(v);
    if (!num(d.value) || !num(d.min) || !num(d.max)) fail(`'${key}' needs finite numbers for value, min and max`, 'Write them as plain numbers: { value: 8, min: 5, max: 12 }.');
    else if (!(d.min < d.max)) fail(`'${key}' has min ${d.min} not below max ${d.max}`, 'min is the slider\'s left end, max its right.');
    else if (d.value < d.min || d.value > d.max) fail(`'${key}' has the value ${d.value} outside ${d.min} to ${d.max}`, 'Widen the range or change the value.');
    if (d.step !== undefined && (!num(d.step) || d.step <= 0 || (num(d.min) && num(d.max) && d.step > d.max - d.min))) fail(`'${key}' has the step ${JSON.stringify(d.step)}; a step is a positive number no larger than the range`, 'A count takes step: 1; a speed step: 0.5.');
    if (d.label !== undefined && (typeof d.label !== 'string' || !d.label.trim() || d.label.trim().length > GAME_TUNABLES.maxLabel)) fail(`'${key}' needs a label of at most ${GAME_TUNABLES.maxLabel} characters`, 'Say what the slider changes, as the creator reads it: "Speed", "Spawn every".');
    if (d.unit !== undefined && (typeof d.unit !== 'string' || d.unit.length > GAME_TUNABLES.maxUnit)) fail(`'${key}' needs a unit of at most ${GAME_TUNABLES.maxUnit} characters`, "'m/s', 's', 'x'.");
    if (ok && good.length < GAME_TUNABLES.maxTunables) good.push(key);
  }
  report.fact('tunables', good);
  return good;
}

const STORE_ID = new RegExp(GAME_STORE.idPattern);
const STORE_IMAGE = new RegExp(GAME_STORE.imagePattern, 'i');

/**
 * The items the config declares with defineStore, against the store's limits. The platform applies
 * the same limits at publish and leaves out an item that breaks one, so each is an error here.
 * Returns the ids of the items that pass.
 */
export function checkStore(gameDir, manifest, report) {
  const store = manifest && manifest.store;
  if (!store) return [];
  const bad = (what, fix) => report.error('GAME_STORE_ITEMS_INVALID', CONFIG_REL, `defineStore: ${what}.`, fix, { docs: DOCS.store });
  if (!Array.isArray(store.items)) { bad('items must be a list', 'defineStore({ items: [{ id, name, price }] }).'); return []; }
  if (store.items.length > GAME_STORE.maxItems) bad(`${store.items.length} items; a game offers at most ${GAME_STORE.maxItems}`, 'Offer fewer items; the platform leaves out the ones past the limit.');
  const good = [];
  const seen = new Set();
  for (const item of store.items) {
    if (!item || typeof item !== 'object') { bad('an entry is not an item', 'Each item is { id, name, price } with an optional blurb and image.'); continue; }
    const id = typeof item.id === 'string' ? item.id : '';
    const at = id ? `'${id}'` : 'an item';
    let ok = true;
    const fail = (what, fix) => { ok = false; bad(what, fix); };
    if (!STORE_ID.test(id)) fail(`${at} needs an id of lower-case letters, digits and dashes, 2 to 40 characters`, "Name it like 'trail-neon'.");
    else if (seen.has(id)) fail(`the id ${at} is used twice`, 'Give each item its own id.');
    seen.add(id);
    if (typeof item.name !== 'string' || !item.name.trim() || item.name.trim().length > GAME_STORE.maxName) fail(`${at} needs a name of at most ${GAME_STORE.maxName} characters`, 'Name the item as the player will read it in the sheet.');
    if (!Number.isInteger(item.price) || item.price < GAME_STORE.minPrice || item.price > GAME_STORE.maxPrice) fail(`${at} has the price ${JSON.stringify(item.price)}; a price is a whole number of B-Bucks from ${GAME_STORE.minPrice} to ${GAME_STORE.maxPrice}`, '100 B-Bucks is about one US dollar.');
    if (item.blurb !== undefined && (typeof item.blurb !== 'string' || item.blurb.trim().length > GAME_STORE.maxBlurb)) fail(`${at} has a blurb longer than ${GAME_STORE.maxBlurb} characters`, 'One short line about the item.');
    if (item.image !== undefined) {
      const image = typeof item.image === 'string' ? item.image : '';
      if (!STORE_IMAGE.test(image) || image.includes('..') || image.includes('//')) fail(`${at} has the picture ${JSON.stringify(item.image)}; a picture is a png, webp or jpg inside the game`, "Put the file under public/ and name its path: image: 'assets/items/trail-neon.png'.");
      else if (!existsSync(join(gameDir, 'public', image.replace(/^\//, '')))) fail(`${at} names the picture ${image}, which is not in public/`, `Add public/${image.replace(/^\//, '')}, a picture of the item as it looks in the game.`);
    }
    if (ok) good.push(id);
  }
  report.fact('storeItems', good);
  return good;
}
