// Idle smoke: a feed card that nobody touches must not reach game over.
//
// The feed autoplays cards as they scroll into view. If a game's loss condition
// can fire with zero input, the viewer meets a game-over screen before they
// have decided to play. Rule: an untouched run is still playing after GRACE
// seconds (default 12, the kit's safe opening: SAFE_OPENING_MS in
// template/src/beyondplay-lifecycle.ts). A runner may still end on a real
// collision later, but the first run cannot end before the first input or 12 s.
//
// A game on the kit's lifecycle (kit 6: <html data-bp-phase>) is timed from
// Ready, when its run can first move, and must reach Ready within the loading
// timeout (8 s after load, plus a little); an older game is timed from load.
// Prints IDLE-OK on success.
//   npm run smoke:idle -- games/<slug> [--grace 12]
import { startServer } from './serve-dist.mjs';
import { launch, resolveGame } from './smoke-driver.mjs';

const args = process.argv.slice(2);
const gi = args.indexOf('--grace');
const GRACE = gi >= 0 ? Number(args[gi + 1]) : 12;
const graceValue = gi >= 0 ? args[gi + 1] : null;
const { dist, slug } = resolveGame(args.find((a) => !a.startsWith('--') && a !== graceValue));
const fail = (msg) => { console.error('IDLE-FAIL:', msg); process.exit(1); };
// A game-over card is the replay control; every game ships one.
const OVER = /\b(again|retry|play again|too many|game over)\b/i;
// The kit's loading timeout is 8 s after the first frame; the page and its first frame get a little more.
const READY_WITHIN_MS = 10000;

const { port, close } = await startServer(dist);
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
try {
  const loaded = Date.now();
  await page.goto(`http://127.0.0.1:${port}/`, { timeout: 15000 });
  // The lifecycle's phase, when the game runs on it: the grace starts at Ready, which must come within the timeout.
  const phase = () => page.evaluate(() => document.documentElement.getAttribute('data-bp-phase'));
  if (await phase()) {
    while ((await phase()) === 'preload' && Date.now() - loaded < READY_WITHIN_MS) await page.waitForTimeout(100);
    const at = await phase();
    if (at === 'preload') fail(`${slug}: still loading after ${READY_WITHIN_MS / 1000} s; the lifecycle's loading timeout (8 s) should have made it Ready`);
    console.log(`${slug}: Ready after ${((Date.now() - loaded) / 1000).toFixed(1)} s (${at})`);
  }
  const t0 = Date.now();
  let dead = null;
  while (Date.now() - t0 < GRACE * 1000 && !dead) {
    await page.waitForTimeout(200);
    const text = await page.evaluate(() => document.body.innerText);
    if (OVER.test(text)) dead = { s: ((Date.now() - t0) / 1000).toFixed(1), text: text.replace(/\n+/g, ' | ').slice(0, 60) };
  }
  if (dead) fail(`${slug}: the untouched run ended after ${dead.s} s (${JSON.stringify(dead.text)})`);
  if ((await phase()) === 'over') fail(`${slug}: the lifecycle reports game over within ${GRACE} s with no input`);
  console.log(`${slug}: still playing after ${GRACE} s with no input`);
} catch (e) {
  fail(`${slug}: ${String(e).slice(0, 160)}`);
} finally {
  await browser.close();
  close();
}
console.log('IDLE-OK');
