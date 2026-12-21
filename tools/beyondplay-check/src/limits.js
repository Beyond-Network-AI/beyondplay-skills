// Every numeric limit the validator enforces, with where it comes from. The
// hosted check (the creator MCP's start_build) enforces the same numbers;
// get_contract on the MCP serves them live.
export const MB = 1024 * 1024;

const DESIGN = 'the platform limits (get_contract on the creator MCP)';

/** The source archive a creator uploads (uncompressed here; the design caps the tar.gz at 50 MB, so an uncompressed pass is a compressed pass). */
export const GAME_SOURCE = { maxFiles: 1500, maxTotalBytes: 50 * MB, maxFileBytes: 10 * MB, docs: `${DESIGN} (source archive)` };

/** The published bundle (dist/), as the arcade's extractor enforces it. */
export const GAME_BUNDLE = { maxFiles: 500, maxTotalBytes: 100 * MB, maxFileBytes: 10 * MB, docs: `${DESIGN} (published bundle)` };

/** Above this a published game gets a review-tier warning (GAME_PUBLISHED_WEIGHT_HEAVY): the reviewer sees the size and the largest files; it does not block listing. */
export const GAME_PUBLISHED_WEIGHT_WARN = { maxBytes: 25 * MB, docs: `${DESIGN} (published weight, review tier)` };
/** Above this a published game cannot be listed (GAME_PUBLISHED_WEIGHT_TOO_HEAVY, listing tier); it still publishes unlisted up to the 100 MB hard cap. */
export const GAME_PUBLISHED_WEIGHT_MAX = { maxBytes: 50 * MB, docs: `${DESIGN} (published weight, listing tier)` };

/** What a phone downloads before the first frame: index.html plus what it references synchronously. */
export const GAME_INITIAL_DOWNLOAD = { maxBytes: 20 * MB, docs: `${DESIGN} (initial download, phones)` };

/** The platform's target for the same set, gzipped: well under about 1 MB (confirmed 2026-10-24). */
export const GAME_BUNDLE_GZIP_TARGET = { maxBytes: 1 * MB, docs: 'beyondplay-skills skills/beyondplay-game/references/mobile-rules.md > Performance' };

/** The platform store: what a game may offer for B-Bucks. The platform enforces the same numbers at publish and leaves out an item that breaks one. */
export const GAME_STORE = { maxItems: 30, minPrice: 50, maxPrice: 2000, idPattern: '^[a-z0-9][a-z0-9-]{1,39}$', maxName: 40, maxBlurb: 120, imagePattern: '^/?\\w[\\w./-]*\\.(png|webp|jpg|jpeg)$', docs: `${DESIGN} (store)` };

/** Tunables (defineTunables in the config, src/beyondplay-tune.ts TUNE_LIMITS): the preview shows a slider for each one that passes. */
export const GAME_TUNABLES = { maxTunables: 12, keyPattern: '^[a-z][A-Za-z0-9]{0,31}$', maxLabel: 24, maxUnit: 8, docs: 'beyondplay-skills skills/beyondplay-game/references/contract.md > 5h. Tunables' };

export const DOCS = {
  contract: 'beyondplay-skills skills/beyondplay-game/references/contract.md',
  capabilities: 'beyondplay-skills skills/beyondplay-game/references/contract.md > 9. Capabilities',
  store: 'beyondplay-skills skills/beyondplay-game/references/contract.md > 5f. The store',
  tunables: 'beyondplay-skills skills/beyondplay-game/references/contract.md > 5h. Tunables',
  playerItems: 'beyondplay-skills skills/beyondplay-game/references/contract.md > 9. Capabilities > Player items; docs/player-items.md',
  testHook: 'beyondplay-skills skills/beyondplay-game/references/contract.md > 6. The test hook',
  mobile: 'beyondplay-skills skills/beyondplay-game/references/mobile-rules.md',
  publishing: 'beyondplay-skills skills/beyondplay-game/references/submit.md',
  porting: 'beyondplay-skills skills/beyondplay-game/SKILL.md > Hard rules',
  playbookPublishing: 'beyondplay-skills skills/beyondplay-game/references/style.md > Store metadata',
  playbookAudio: 'beyondplay-skills skills/beyondplay-game/references/assets-and-audio.md',
  smoke: 'beyondplay-skills skills/beyondplay-game/references/smoke-ladder.md',
  display: 'beyondplay-skills docs/display.md; skills/beyondplay-game/references/contract.md > 3. dist/beyondplay.json',
  hero: "beyondplay-skills skills/beyondplay-game/references/contract.md > The hero: the player's own avatar; the avatars playbook (.beyondplay/playbooks/avatars.md)",
};
