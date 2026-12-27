// The canvas a creator's own icon or banner is drawn on. The platform draws both
// from the game itself, so a new game has none; render-icon and render-banner
// start one here for a creator who asked to bring their own.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Writes a blank canvas at `src` when there is none. True when it wrote one. */
export function startArtSource(src, { id, width, height, label }) {
  if (existsSync(src)) return false;
  mkdirSync(dirname(src), { recursive: true });
  writeFileSync(src, `<!doctype html>
<html><head><meta charset="UTF-8"><style>*{margin:0;padding:0}body{width:${width}px;height:${height}px}
#${id}{position:relative;width:${width}px;height:${height}px;background:#0b0f1a;overflow:hidden}</style></head>
<body><div id="${id}"><canvas width="${width}" height="${height}"></canvas></div>
<!-- ${label}: draw on the canvas, then run the same command again. -->
</body></html>
`);
  return true;
}

/** What the command says after it starts one, instead of rendering a blank picture. */
export function artSourceStarted(src, kind) {
  return `The platform draws the ${kind} from the game, free: you do not need this file.
To bring your own ${kind}, draw it in ${src} (a blank canvas is there now), then run this again.
Once uploaded it counts as yours: the platform never replaces it.`;
}
