// Render smoke: the built game draws real pixels, plays the driver's run inside
// an embedding iframe (the platform shape), emits bp_game_over to the parent
// exactly once, and logs zero page errors. Prints RENDER-OK on success.
//
// It runs once per viewport the game's display declares (dist/beyondplay.json
// > display.orientation): portrait 390x844, landscape 1280x720, 'any' both.
//
//   npm run smoke:render -- games/<slug>          (or games/<slug>/dist)
import { startServer } from './serve-dist.mjs';
import { launch, loadDriver, readDisplay, resolveGame, run, staleDisplay, unexpectedFailures, viewportsFor } from './smoke-driver.mjs';

const { gameDir, dist, slug } = resolveGame(process.argv[2]);
let where = '';
const fail = (msg) => { console.error(`RENDER-FAIL:${where ? ` [${where}]` : ''}`, msg); process.exit(1); };
const stale = staleDisplay(gameDir, dist);
if (stale) fail(stale);
const driver = await loadDriver(gameDir);
const viewports = viewportsFor(readDisplay(dist));

const { port, close } = await startServer(dist);
const browser = await launch();

for (const { name, width: w, height: h } of viewports) {
  where = `${name} ${w}x${h}`;
  const log = (msg) => console.log(`[${where}] ${msg}`);
  const page = await browser.newPage({ viewport: { width: w + 20, height: h + 20 } });

  const pageErrors = [];
  const notFounds = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') pageErrors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) notFounds.push(`${r.status()} ${r.url()}`); });
  page.on('requestfailed', (r) => notFounds.push(`${r.failure()?.errorText ?? 'failed'} ${r.url()}`));

  const msgs = [];
  await page.exposeFunction('__hostGotMessage', (data) => msgs.push(data));

  // Embed the game in an iframe so the parent postMessage path is exercised.
  await page.setContent(`
    <body style="margin:0">
      <iframe id="game" src="http://127.0.0.1:${port}/?bp_test=1&bp_seed=render-seed&bp_match=smoke"
              style="width:${w}px;height:${h}px;border:0"></iframe>
      <script>
        window.addEventListener('message', (e) => {
          if (e.data && (e.data.type === 'bp_game_over' || e.data.type === 'bp_progress' || e.data.type === 'bp_ready')) window.__hostGotMessage(e.data);
        });
      </script>
    </body>`);

  const frame = page.frames().find((f) => f.url().includes('127.0.0.1'));
  if (!frame) fail('game iframe not found');
  await frame.waitForFunction(() => window.__bpTest !== undefined, undefined, { timeout: 20000 }).catch(() => fail('__bpTest hook never appeared (is it exposed under ?bp_test=1?)'));

  // Let a few real frames draw, then check the canvas has non-blank pixels.
  // The copy through a 2D canvas works for 2D and WebGL canvases alike.
  await page.waitForTimeout(driver.settleMs ?? 800);
  const minColors = driver.minColors ?? 3;
  const pixels = await frame.evaluate(([min, cw, ch]) => {
    const c = document.querySelector('canvas');
    if (!c) return { ok: false, reason: 'no canvas' };
    if (!c.width || !c.height) return { ok: false, reason: 'zero-size canvas' };
    const copy = document.createElement('canvas'); copy.width = cw; copy.height = ch;
    const cctx = copy.getContext('2d'); cctx.drawImage(c, 0, 0, cw, ch);
    const data = cctx.getImageData(0, 0, cw, ch).data; const colors = new Set();
    for (let i = 0; i < data.length; i += 512) colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
    return { ok: colors.size >= min, reason: `distinct sampled colors: ${colors.size} (need ${min})`, w: c.width, h: c.height };
  }, [minColors, Math.round(w / 2), Math.round(h / 2)]);
  if (!pixels.ok) fail(`canvas blank check failed (${pixels.reason})`);
  log(`canvas OK: ${pixels.w}x${pixels.h}, ${pixels.reason}`);
  if (!msgs.some((m) => m.type === 'bp_ready')) log('note: no bp_ready seen by the parent yet (on the kit\'s lifecycle it comes at Ready, once the hero has loaded or at the loading timeout; an older shell calls BeyondPlay.ready() after the first draw)');

  // The driver's run to game over.
  const result = await run(frame, driver.play, { seed: 'render-seed' });
  if (!result || result.phase !== 'gameover') fail(`the run did not reach gameover (phase=${result && result.phase})${driver.generic ? ': an idle run does not finish this game; add games/' + slug + '/smoke.driver.mjs (copy template/smoke.driver.mjs)' : ''}`);
  if (!driver.allowZero && !(result.score > 0)) fail('the run scored 0; the driver should play, not idle');
  log(`run finished: score=${result.score} hash=${result.hash}`);

  // bp_game_over must reach the parent exactly once, with the run's score.
  let overs = [];
  for (let i = 0; i < 30; i++) { await page.waitForTimeout(100); overs = msgs.filter((m) => m.type === 'bp_game_over'); if (overs.length) break; }
  await page.waitForTimeout(300);
  overs = msgs.filter((m) => m.type === 'bp_game_over');
  if (overs.length !== 1) fail(`bp_game_over received ${overs.length} times (expected exactly 1)`);
  if (overs[0].score !== result.score) fail(`bp_game_over score ${overs[0].score} != run score ${result.score}`);
  log(`bp_game_over received by parent exactly once: score=${overs[0].score} board=${overs[0].board}`);

  // Expected-benign failures (smoke-driver.mjs): the SDK's dev-proof probe, a favicon probe,
  // the template's Google Fonts on a machine without network, and the score submit's soft-fail.
  const { badResponses, realErrors } = unexpectedFailures(pageErrors, notFounds);
  if (badResponses.length) fail(`unexpected non-2xx responses: ${badResponses.slice(0, 3).join(' | ')}`);
  if (realErrors.length) fail(`page errors: ${realErrors.slice(0, 3).join(' | ')}`);
  await page.close();
}

await browser.close();
close();
console.log(`RENDER-OK (${viewports.map((v) => v.name).join(', ')})`);
