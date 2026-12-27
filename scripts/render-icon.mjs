// Only for a creator who wants an icon of their own: the platform draws one from
// the game otherwise. Screenshots the 512 x 512 #icon element in
// games/<slug>/assets/icon-source.html to games/<slug>/assets/icon.png, the
// file set_icon uploads (kind "icon"). Starts a blank canvas when there is none.
//   npm run render-icon -- games/<slug>
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { artSourceStarted, startArtSource } from './art-source.mjs';
import { resolveGame } from './kit.mjs';
import { launch } from './smoke-driver.mjs';

const { gameDir } = resolveGame(process.argv[2], { usage: 'usage: npm run render-icon -- games/<slug>' });
const src = join(gameDir, 'assets', 'icon-source.html');
if (startArtSource(src, { id: 'icon', width: 512, height: 512, label: 'App icon (512 x 512)' })) {
  console.log(artSourceStarted(src, 'icon'));
  process.exit(0);
}
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
await page.goto(pathToFileURL(src).href);
await page.waitForTimeout(250);
const out = join(gameDir, 'assets', 'icon.png');
await page.locator('#icon').screenshot({ path: out, type: 'png' });
await browser.close();
console.log(`wrote ${out}`);
