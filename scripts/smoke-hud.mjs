// HUD smoke: the kit's promises on a phone, checked through the test hook the way the platform's instrumented checks
// do. At 390 x 844 under ?bp_test=1:
//
//   - a five-digit score: setScore(99999), then no two pieces of a HUD row overlap and each stays on the screen
//     (the kit's Stat shrinks its number to fit its cell);
//   - the end card: endRun() shows it, with its title; Enter 150 ms after it shows does nothing (the key that ended
//     the run must not start the next), and Enter a moment later plays again: the card goes and a new run starts at 0;
//   - the first-play cue, when the game has one: with bp_first=1&bp_cue=1 it shows, covers under 15% of the screen
//     and keeps out of the HUD rows.
//
// It needs the kit 6 test hook (registerTestHook with setScore and endRun, src/beyondplay-lifecycle.ts); a game
// whose hook has neither passes at once with a note, as the keys smoke does for a game without keyboard. Page errors
// fail it. Prints HUD-OK or HUD-FAIL.
//
//   npm run smoke:hud -- games/<slug>          (or games/<slug>/dist)
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from './serve-dist.mjs';
import { launch, resolveGame, unexpectedFailures } from './smoke-driver.mjs';

const { dist, slug } = resolveGame(process.argv[2]);
const fail = (msg) => { console.error('HUD-FAIL:', msg); process.exit(1); };
if (!existsSync(join(dist, 'index.html'))) fail(`${dist} has no index.html: build the game first`);

const VIEW = { width: 390, height: 844 };
const KEY_GUARD_MS = 600; // END_CARD_KEY_GUARD_MS in template/src/beyondplay-hud.tsx
const READY_WITHIN_MS = 10000;
const { port, close } = await startServer(dist);
const browser = await launch();
const notes = [];

async function open(query) {
  // A phone: touch, so the HUD and the cue show what a thumb sees.
  const page = await browser.newPage({ viewport: VIEW, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const errors = [];
  const failed = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  page.on('requestfailed', (r) => failed.push(`${r.failure()?.errorText ?? 'failed'} ${r.url()}`));
  await page.goto(`http://127.0.0.1:${port}/?bp_test=1&bp_seed=hud-seed&bp_match=smoke${query}`);
  await page.waitForFunction(() => window.__bpTest !== undefined, undefined, { timeout: 20000 }).catch(() => fail('__bpTest hook never appeared (is it registered under ?bp_test=1?)'));
  const errorsLeft = () => {
    const { badResponses, realErrors } = unexpectedFailures(errors, failed);
    if (badResponses.length) fail(`unexpected non-2xx responses: ${badResponses.slice(0, 3).join(' | ')}`);
    if (realErrors.length) fail(`page errors: ${realErrors.slice(0, 3).join(' | ')}`);
  };
  return { page, errorsLeft };
}

/** Two frames, so React and the kit's fit have drawn what the hook changed. */
const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

// ---------------------------------------------------------------- a five-digit score, then the end card
const { page, errorsLeft } = await open('');
const verbs = await page.evaluate(() => ({ setScore: typeof window.__bpTest.setScore === 'function', endRun: typeof window.__bpTest.endRun === 'function', kit: window.__bpTest.kit ?? null }));
if (!verbs.setScore && !verbs.endRun) {
  console.log(`HUD-OK: the test hook has no setScore or endRun (kit 6 games register them with registerTestHook)`);
  await browser.close();
  close();
  process.exit(0);
}

if (verbs.setScore) {
  await page.evaluate(() => window.__bpTest.setScore(99999));
  await frames(page);
  await page.waitForTimeout(250); // the pop animation settles
  const fit = await page.evaluate(({ width, height }) => {
    const pieces = [];
    for (const row of document.querySelectorAll('[data-bp="hud-row"]')) {
      for (const el of row.querySelectorAll('[data-bp="stat"], [data-bp="timer"], [data-bp="hearts"], [data-bp="meter"], [data-bp="hud-button"], [data-bp="stick"], [data-bp="price"]')) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        pieces.push({ what: el.getAttribute('data-bp'), text: el.textContent.trim().slice(0, 16), left: r.left, top: r.top, right: r.right, bottom: r.bottom, clipped: el.scrollWidth > el.clientWidth + 1 });
      }
    }
    const problems = [];
    for (const p of pieces) {
      if (p.left < -1 || p.top < -1 || p.right > width + 1 || p.bottom > height + 1) problems.push(`${p.what} "${p.text}" runs off the screen`);
      if (p.clipped && p.what === 'stat') problems.push(`stat "${p.text}" is cut off: its number does not fit even at the smallest size`);
    }
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) {
        const a = pieces[i], b = pieces[j];
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (x > 1 && y > 1) problems.push(`${a.what} "${a.text}" overlaps ${b.what} "${b.text}"`);
      }
    }
    const shown = [...document.querySelectorAll('[data-bp="stat"]')].map((e) => e.textContent.trim());
    return { problems, count: pieces.length, shown };
  }, VIEW);
  if (!fit.shown.some((t) => t.includes('99,999') || t.includes('99999'))) notes.push(`no Stat showed 99,999 after setScore (stats: ${fit.shown.join(', ') || 'none'})`);
  if (fit.problems.length) fail(`at a score of 99,999 on a 390 px screen: ${fit.problems.slice(0, 3).join('; ')}`);
  console.log(`${slug}: 99,999 fits: ${fit.count} HUD pieces, none overlapping, all on the screen`);
}

if (verbs.endRun) {
  // End the run and, in the page, press Enter 150 ms after the card is up: a busy machine would deliver a key sent
  // from here too late to test the guard.
  const early = await page.evaluate(() => new Promise((resolve) => {
    window.__bpTest.endRun();
    const t0 = performance.now();
    const look = () => {
      if (!document.querySelector('[data-bp="endcard"]')) {
        if (performance.now() - t0 > 3000) resolve({ shown: false });
        else requestAnimationFrame(look);
        return;
      }
      setTimeout(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        requestAnimationFrame(() => requestAnimationFrame(() => resolve({ shown: true, kept: !!document.querySelector('[data-bp="endcard"]') })));
      }, 150);
    };
    look();
  }));
  if (!early.shown) fail('endRun() did not bring up the kit\'s end card ([data-bp="endcard"])');
  if (!early.kept) fail(`Enter 150 ms after the end card showed restarted the run: the card must ignore keys for its first ${KEY_GUARD_MS} ms`);
  const card = await page.evaluate(() => ({ title: document.querySelector('[data-bp="endcard-title"]')?.textContent ?? null, again: !!document.querySelector('[data-bp="play-again"]') }));
  if (!card.title) fail('the end card shows no title');
  if (!card.again) fail('the end card has no Play again');
  await page.waitForTimeout(KEY_GUARD_MS);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('[data-bp="endcard"]'), undefined, { timeout: 2000 }).catch(() => fail('Enter did not press Play again on the end card'));
  const after = await page.evaluate(() => window.__bpTest.state());
  if (after.phase !== 'playing' || after.score !== 0) fail(`Play again by Enter did not start a fresh run (phase ${after.phase}, score ${after.score})`);
  console.log(`${slug}: end card "${card.title}": Enter ignored at 150 ms, then played again into a fresh run`);
}
errorsLeft();
await page.close();

// ---------------------------------------------------------------- the first-play cue
const cue = await open('&bp_first=1&bp_cue=1');
const seen = await cue.page.waitForSelector('[data-bp="cue"]', { timeout: READY_WITHIN_MS, state: 'attached' }).then(() => true).catch(() => false);
if (!seen) {
  notes.push('no first-play cue showed with bp_first=1&bp_cue=1 (a game with more than one control should have one: FirstPlayCue)');
} else {
  await cue.page.waitForFunction(() => getComputedStyle(document.querySelector('[data-bp="cue"]')).opacity === '1', undefined, { timeout: 3000 }).catch(() => {});
  const m = await cue.page.evaluate(({ width, height }) => {
    const box = document.querySelector('[data-bp="cue"]').getBoundingClientRect();
    const ring = document.querySelector('[data-bp="cue-ring"]')?.getBoundingClientRect();
    const area = box.width * box.height + (ring ? ring.width * ring.height : 0);
    const rows = [...document.querySelectorAll('[data-bp="hud-row"]')].map((r) => r.getBoundingClientRect()).filter((r) => r.width && r.height);
    const inRow = rows.some((r) => box.left < r.right && box.right > r.left && box.top < r.bottom && box.bottom > r.top);
    return { share: area / (width * height), inRow, words: document.querySelector('[data-bp="cue-words"]')?.textContent.trim() ?? '' };
  }, VIEW);
  if (m.share >= 0.15) fail(`the first-play cue covers ${(m.share * 100).toFixed(1)}% of the screen (under 15%)`);
  if (m.inRow) fail('the first-play cue sits over a HUD row');
  if (m.words.split(/\s+/).filter(Boolean).length > 3) fail(`the first-play cue says more than three words ("${m.words}")`);
  console.log(`${slug}: first-play cue "${m.words}" covers ${(m.share * 100).toFixed(1)}% of the screen, clear of the HUD rows`);
}
cue.errorsLeft();

await browser.close();
close();
for (const n of notes) console.log(`note: ${n}`);
console.log('HUD-OK');
