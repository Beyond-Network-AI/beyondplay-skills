// Only for a creator who wants a banner of their own: the platform draws one
// from the game otherwise. Screenshots the 1920 x 1080 #banner element in
// games/<slug>/assets/banner-source.html to games/<slug>/assets/banner.jpg,
// the file set_icon uploads (kind "banner"). Starts a blank canvas when there
// is none.
//   npm run render-banner -- games/<slug>
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { artSourceStarted, startArtSource } from './art-source.mjs';
import { resolveGame } from './kit.mjs';
import { launch } from './smoke-driver.mjs';

const { gameDir } = resolveGame(process.argv[2], { usage: 'usage: npm run render-banner -- games/<slug>' });
const src = join(gameDir, 'assets', 'banner-source.html');
if (startArtSource(src, { id: 'banner', width: 1920, height: 1080, label: 'Banner (1920 x 1080)' })) {
  console.log(artSourceStarted(src, 'banner'));
  process.exit(0);
}
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto(pathToFileURL(src).href);
await page.waitForTimeout(250);
const out = join(gameDir, 'assets', 'banner.jpg');
await page.locator('#banner').screenshot({ path: out, type: 'jpeg', quality: 90 });
await browser.close();
console.log(`wrote ${out}`);
