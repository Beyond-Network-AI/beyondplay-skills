// Platform-owned files: a game must carry the template's copies unchanged.
// The platform contract names index.html (only <title> may change),
// src/main.tsx, src/beyondplay-kit.ts and src/cobi-kit.ts (the COBI loader,
// synced from the games repository by scripts/sync-cobi-kit.mjs; a game
// scaffolded before it existed may lack it, which is drift, not an error, but
// an edited copy is). The other files the template ships (vite.config.ts,
// tsconfig.json, src/haptics.ts, src/index.css, src/webkit-image-hardening.ts,
// src/cobi-kit.SOURCE.json, src/avatar-kit.SOURCE.json, src/crowd-copy.SOURCE.json) are not protected by the contract, so a
// difference there is a warning (drift), not an error. src/beyondplay-audio.ts
// src/beyondplay-hud.tsx (the HUD kit), src/beyondplay-lifecycle.ts (the game
// lifecycle the HUD kit follows), src/beyondplay-camera.ts (the camera
// presets), src/beyondplay-tune.ts (the tunables), src/beyondplay-anim.ts (character
// animation), src/avatar-kit.ts (the avatars, synced like the loader by
// scripts/sync-avatar-kit.mjs), src/crowd-copy.ts (an avatar in one draw call, synced the same way by
// scripts/sync-crowd-copy.mjs) and src/beyondplay-save.ts (saved progress) are contract files a
// game may ship without, like the loader. Starter files are the game's from the
// first commit and never compared: the Tap Timing game (src/App.tsx,
// src/game.ts) and its 3D hero (src/scene.ts, which every genre starter
// replaces with its own), the config, the smoke driver, and the viewport and
// keyboard helpers (src/viewport.ts, src/keys.ts), which a game may edit or
// delete and which games scaffolded before them do not have.
//
// Only a copy that matches the template is "owned" and skipped by the source
// scan. A copy that differs is the creator's code, whatever its name: it is
// scanned like any other source file, so an edited helper cannot carry a
// network call, a wallet prompt or an identity prompt past the checks.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256, walk } from './files.js';
import { DOCS } from './limits.js';

export const CONTRACT_FILES = ['index.html', 'src/main.tsx', 'src/beyondplay-kit.ts', 'src/cobi-kit.ts', 'src/beyondplay-audio.ts', 'src/beyondplay-hud.tsx', 'src/beyondplay-lifecycle.ts', 'src/beyondplay-camera.ts', 'src/beyondplay-tune.ts', 'src/beyondplay-anim.ts', 'src/beyondplay-characters.ts', 'src/beyondplay-avatar.ts', 'src/avatar-kit.ts', 'src/crowd-copy.ts', 'src/beyondplay-save.ts', 'src/beyondplay-store.ts'];
/** Contract files a game may ship without: added after the first games were scaffolded, so absence is drift, not an error. */
export const OPTIONAL_CONTRACT_FILES = new Set(['src/cobi-kit.ts', 'src/beyondplay-audio.ts', 'src/beyondplay-hud.tsx', 'src/beyondplay-lifecycle.ts', 'src/beyondplay-camera.ts', 'src/beyondplay-tune.ts', 'src/beyondplay-anim.ts', 'src/beyondplay-characters.ts', 'src/beyondplay-avatar.ts', 'src/avatar-kit.ts', 'src/crowd-copy.ts', 'src/beyondplay-save.ts', 'src/beyondplay-store.ts']);
/** Starter files the template ships for the game to replace; never compared. */
export const STARTER_FILES = new Set(['src/App.tsx', 'src/game.ts', 'src/scene.ts', 'src/beyondplay.config.ts', 'smoke.driver.mjs', 'src/viewport.ts', 'src/keys.ts']);

const TITLE = /<title>[^<]*<\/title>/;
const normalise = (rel, buf) => (rel === 'index.html' ? Buffer.from(buf.toString('utf8').replace(TITLE, '<title></title>')) : buf);

/** Find the template to compare against: --template, $BEYONDPLAY_TEMPLATE, a `template/` in an ancestor of the game, or this repo's. */
export function resolveTemplateDir(gameDir, explicit) {
  const candidates = [];
  if (explicit) candidates.push(resolve(explicit));
  if (process.env.BEYONDPLAY_TEMPLATE) candidates.push(resolve(process.env.BEYONDPLAY_TEMPLATE));
  let dir = resolve(gameDir);
  for (let i = 0; i < 6; i += 1) {
    candidates.push(join(dir, 'template'));
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const here = dirname(fileURLToPath(import.meta.url));
  candidates.push(resolve(here, '../../../template'), resolve(here, '../../../skills/beyondplay-game/template'));
  return candidates.find((c) => existsSync(join(c, 'src', 'main.tsx')) && existsSync(join(c, 'index.html'))) ?? null;
}

/** The first line where the game's copy departs from the template's, with a short excerpt. */
function firstDifference(want, have) {
  const a = want.split('\n');
  const b = have.split('\n');
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    if (a[i] === b[i]) continue;
    const text = b[i] === undefined ? `(missing) template has: ${a[i].trim()}` : b[i].trim() || '(blank line)';
    return { line: i + 1, text: text.length > 90 ? `${text.slice(0, 87)}...` : text };
  }
  return { line: n, text: '(line endings or trailing whitespace)' };
}

/**
 * Compare the game's copies of the template files with the template by content hash.
 * Returns the set of template-owned paths (relative), so the source scan can skip them.
 */
export function checkTemplate(gameDir, templateDir, report) {
  const owned = new Set(CONTRACT_FILES);
  if (!templateDir) {
    report.warning('GAME_TEMPLATE_UNAVAILABLE', '.', 'No template/ folder found to compare the platform-owned files against.', 'Run inside the kit, or pass --template <dir> (or set BEYONDPLAY_TEMPLATE).', { docs: DOCS.contract });
    for (const rel of CONTRACT_FILES) {
      if (!existsSync(join(gameDir, rel)) && !OPTIONAL_CONTRACT_FILES.has(rel)) report.error('GAME_TEMPLATE_FILE_MISSING', rel, `${rel} is missing; it is platform-owned and every game ships it.`, `Copy it from template/${rel}.`, { docs: DOCS.contract });
    }
    return owned;
  }
  const templateFiles = walk(templateDir).filter((f) => !f.rel.startsWith('scripts/') && !STARTER_FILES.has(f.rel));
  for (const t of templateFiles) {
    owned.add(t.rel);
    const contract = CONTRACT_FILES.includes(t.rel);
    const gameAbs = join(gameDir, t.rel);
    if (!existsSync(gameAbs)) {
      if (contract && !OPTIONAL_CONTRACT_FILES.has(t.rel)) report.error('GAME_TEMPLATE_FILE_MISSING', t.rel, `${t.rel} is missing; it is platform-owned and every game ships it.`, `Copy it from template/${t.rel}.`, { docs: DOCS.contract });
      else report.warning('GAME_TEMPLATE_FILE_DRIFT', t.rel, `${t.rel} is missing; the template ships it.`, `Copy it from template/${t.rel} unless the game replaced it on purpose.`, { docs: DOCS.contract });
      continue;
    }
    const wantBuf = normalise(t.rel, readFileSync(t.abs));
    const haveBuf = normalise(t.rel, readFileSync(gameAbs));
    const want = sha256(wantBuf);
    const have = sha256(haveBuf);
    if (want === have) continue;
    const diff = firstDifference(wantBuf.toString('utf8'), haveBuf.toString('utf8'));
    const where = `sha256 ${have.slice(0, 12)} vs ${want.slice(0, 12)}; first difference at line ${diff.line}: ${diff.text}`;
    if (contract) {
      const only = t.rel === 'index.html' ? ' beyond <title>' : '';
      report.error('GAME_TEMPLATE_FILE_MODIFIED', t.rel, `${t.rel} differs from template/${t.rel}${only} (${where}): either edited, or an older template copy.`, `Copy template/${t.rel} over it${t.rel === 'index.html' ? ' and change only <title>' : ''}; platform-owned files must match so the game behaves like a platform-published one.`, { line: diff.line, docs: DOCS.contract });
    } else {
      report.warning('GAME_TEMPLATE_FILE_DRIFT', t.rel, `${t.rel} differs from template/${t.rel} (${where}).`, 'Fine if the game changed it on purpose (colours, build options); otherwise re-copy it from the template.', { line: diff.line, docs: DOCS.contract });
    }
    // The game's copy is not the template's: scan it as the creator's own code.
    owned.delete(t.rel);
  }
  return owned;
}
