# The BeyondPlay creator MCP

Server address: `https://app.beyondplay.xyz/api/mcp` (Streamable HTTP, OAuth 2.1
sign-in). Your BeyondPlay account needs creator access and, during the private beta,
a place on the allowlist; ask the team.

## Connect

Claude Code:

```bash
claude mcp add --transport http beyondplay https://app.beyondplay.xyz/api/mcp
```

Then `/mcp`, pick **beyondplay** and sign in. A browser window opens on BeyondPlay's
login; sign in with the account you create games with. The window closes and the tools
appear. The plugin in this repository registers the same server:

```
/plugin marketplace add Beyond-Network-AI/beyondplay-skills
/plugin install beyondplay-game@beyondplay
```

Antigravity: paste this, with your idea in the brackets. The agent adds the server and
tells you where to sign in ([the steps it follows](ANTIGRAVITY.md)).

```
Make me a BeyondPlay game: [your idea]. Read https://raw.githubusercontent.com/Beyond-Network-AI/beyondplay-skills/main/docs/ANTIGRAVITY.md and follow it.
```

Claude.ai, ChatGPT and Cursor take the same address as a custom connector or MCP
server; each asks you to sign in the first time.

## The tools

| Tool | What it does |
|---|---|
| `whoami` | The account the agent acts as, and its access. |
| `get_contract` | The rules, what refuses a build and the path, as one page; `since` for what changed, `include: ["rules"]` for the full rule table and the budgets. |
| `check_concept` | The creator's idea and intended features against the rules: a verdict per feature with the alternative, before anything is built. |
| `get_template` | The commands that download a starter game and set it up (the platform-owned shell and Tap Timing by default, or a genre starter), and which files are yours, for an agent without this kit; `files` returns the ones you name, `inline: true` all of them. |
| `list_projects`, `get_project` | Your projects and one project's state (build, publish, review). |
| `create_project` | A new project; send an `idempotencyKey` so a retry returns the same one. |
| `request_upload_url` | A short-lived URL to PUT one tar.gz of the game source. |
| `check_source` | The static rules over an upload, in seconds; fix every error before building. |
| `start_build`, `get_build` | The hosted build and checks on an upload; the report lists issues with codes, tiers and fixes. |
| `set_metadata` | Tagline, description, tags. |
| `test_game`, `get_test_results` | The platform plays the last passed build: `checks` for what is broken on a phone and a desktop, `playtest` for what a new player makes of it (three a day). Answers with screenshots, so an agent with no browser sees the game. |
| `get_art` | The icon, the game's picture and its poster, what is wrong with them in words for the creator, and small copies to look at. |
| `make_pictures`, `choose_picture` | Before the first publish: three pictures of the game to choose from, free; then the creator's choice. |
| `change_picture`, `make_icon` | Another picture (from the creator's words, beside the one there is until they choose) or another icon. A game's first five are free, then each image costs B-Bucks. |
| `request_icon_upload_url`, `set_icon` | Only for a picture the creator gives you: an icon (512 x 512), a banner (1920 x 1080) or a poster (1600 x 1200). Without one the platform draws them; an upload is never replaced. |
| `publish_unlisted` | Publish a passed build at `https://<slug>.beyondplay.xyz`, absent from the feed. |
| `reset_leaderboard` | Wipe a published game's scores, every board or one, for a fresh start after a balance change. Cannot be undone. |
| `search_assets` | Search the asset library for ready, licensed parts: sprites, tiles, UI pieces, sound effects, music loops, effects, 3D character kits, rigged characters and their moves. Search here before drawing, generating or leaving a game silent. |
| `add_asset` | For one search result: the file's address, where it goes in the game (`public/assets/library/...`), how to use it and the exact `CREDITS.md` line. Small files are copied; 3D (kits, characters, moves) is loaded from the asset host, never copied: the answer has a loader snippet and the characters a move plays on. |
| `search_moves`, `add_move` | A character move the library lacks, from Meshy's animation library, fitted to the avatar skeleton. Free when another game made it, else B-Bucks once delivered. |
| `generate_sound`, `generate_music` | A sound effect (0.5 to 5 s) or a music loop (15 to 90 s) made for the game, on a library miss: a download link, the `CREDITS.md` line and the lines that play it. B-Bucks, only once it is made: tell the creator the price in the tool's description and get their yes first. The same call again collects the same file, free. |
| `use_my_bull`, `use_library_character` | A hero the creator names, in the game: their own COBI bull by its number, checked against their wallet, or a ready character. Answers `src/game-hero.ts` and how the scene loads it. |
| `submit_for_review`, `withdraw_submission`, `get_review_status` | The review gate. Submitting runs one more hosted build over the live archive; a reviewer approves once it passes, and approval lists the game. |

The archive: `npm run pack -- games/<slug>` writes `out/<slug>.tar.gz` with `src/`,
`public/`, `smoke.driver.mjs`, `CREDITS.md` and `publish.config.json`, and nothing else.
The platform keeps its own copies of the platform-owned files (`src/main.tsx`,
`src/beyondplay-kit.ts`) and notes it in the report. `src/beyondplay-platform.ts`
travels with the game; the report records the capabilities the game requests
(`facts.uses`, with the collection for `player.items:cobi`), and `get_contract` serves
the capability table.

The manifest's `display` (`docs/display.md`) is how hosts lay the game out: the stage
shape on a large screen, the input kinds and the key hint. The report records it,
normalized, as `facts.display`. Every listed game plays on a phone and on a desktop:
a game without `'keyboard'` and its keys is phone-only (`DISPLAY_PHONE_ONLY`, listing
tier): it publishes unlisted and is not listed. `get_contract`'s Display section says
whether the hosted build accepts `defineDisplay`, and lists the `DISPLAY_*` rules with
their tiers.

## The capabilities

What a game may ask the platform for through `request(name, params)` from
`src/beyondplay-platform.ts`, declared in `uses` on `defineSoloGame`; `get_contract`
serves the live table with `since` and, for `player.items`, each offered collection
and its default item (`capabilities[].default`).

| Name | Params | Returns |
|---|---|---|
| `capabilities` | | `string[]`, the names this host offers. |
| `host` | | `{ surface, locale, reducedMotion, authenticated, apiVersion }`. |
| `player.profile` | | `{ displayName, handle, avatar }` or `null` when signed out. |
| `share` | `{ score?, text? }` | `{ outcome }`; the host opens its own share sheet. |
| `player.items` | `{ collection }` | `PlayerItem[]` in the one declared collection (`uses: ['player.items:cobi']`), `null` when signed out, no wallet, opted out or not allowed, `[]` when the wallet holds nothing. Look and sound only. |
| `player.stats` | | `{ best, plays, lastPlayedAt }` for this game, or `null`. |
| `player.friends` | | `[{ displayName, avatar, best }]` for friends who played this game, or `null`. |
| `player.save` | `{ op: 'get' }` or `{ op: 'set', data }` | The player's saved progress in this game: `{ data, updatedAt }`, `{ ok, updatedAt }` for a write, or `null` signed out. At most 16 KB. |
| `player.avatar` | `{ kit }`; `{ room }` / `{ challenge }`; `{ looks: true }`; `{ unlock: { kit, preset } }` | The player's avatar in the declared kit (`uses: ['player.avatar:ape']`): `{ kit, id, look, source, model }`, the same look in every game, signed out too. With `{ room }` everyone in the live room (`{ players: [{ playerId, seat, you, avatar }] }`), with `{ challenge }` the duel's opponent (`{ opponent }`): signed in only, platform looks only. With `{ looks: true }` the shop window (`{ owned, locked }` cards, signed in only); with `{ unlock }` the platform's own sheet sells a locked look in the game (25% to its creator; `loadLooks()` and `unlockLook()` in `src/beyondplay-avatar.ts`). |
| `store` | `{ op: 'items' }` or `{ op: 'buy', item, wait? }` | The game's own items for B-Bucks (looks, sounds and advantages for solo play, never in a match): what is on sale and owned, and the platform's purchase sheet. Declared with `defineStore`; the platform takes the B-Bucks and keeps who owns what. |

Limits: 50 MB and 1,500 files per archive, 10 MB per file; one build at a time, 100 a
day, 10 in five minutes; 60 requests a minute.

The full path, step by step, with what each failure means:
`skills/beyondplay-game/references/submit.md`.

## The tiers

Every rule has a tier. `publish`: refused mechanically by the validator, `check_source` and
the hosted build. `listing`: allowed unlisted, refused at listing; the reviewer's approve waits
until the submission check carries none. `review`: the reviewer's eye. The server also sends
its rules in the MCP handshake, serves the contract, the rules and the template as resources
(`beyondplay://contract`, `beyondplay://rules`, `beyondplay://template/<path>`), and registers a
`new-game` prompt for chat clients.

## If sign-in fails

- "private beta": your account is not on the list yet.
- "no creator access": join the creator waitlist in the app first.
- A scope error names the scope; disconnect and connect again to re-authorize.
