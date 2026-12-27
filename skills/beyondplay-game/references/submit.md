# Submitting a game

Sources: the BeyondPlay creator MCP (`https://app.beyondplay.xyz/api/mcp`),
its `get_contract` tool, the creator terms, and the review gate at
`app.beyondplay.xyz/admin/reviews`.

Nothing is published from your machine and no secrets are involved. The
creator MCP signs your agent in as you (OAuth, a browser window on
BeyondPlay's login), takes the source archive, builds and checks it on the
platform, publishes it unlisted under your account and submits it for
review. Approval is what lists the game.

## The ladder

```
npm run ladder                           LADDER-OK locally (see smoke-ladder.md)
  -> CREDITS.md complete
  -> npm run pack                        out/<slug>.tar.gz
  -> create_project                      one project per game
  -> request_upload_url + PUT            the archive
  -> start_build, get_build              the hosted build and checks pass
  -> test_game, get_test_results         the platform plays it and shows you the screens
  -> set_metadata                        listing text
  -> make_pictures, choose_picture       three pictures; the creator chooses (set_icon only for one they give you)
  -> publish_unlisted                    playable by link, absent from the feed and store
  -> get_project                         until publish.state is "published"
  -> a human plays it live               on a phone, by the link
  -> submit_for_review                   one more hosted build over the live archive, then the queue
  -> a reviewer approves                 once the check passed; approval lists the game
  -> the feed picks it up                on the platform's next rankings run
```

## Connecting

Your BeyondPlay account needs creator access (join the creator waitlist in
the app) and, during the beta, a place on the allowlist (ask the team).

Claude Code:

```bash
claude mcp add --transport http beyondplay https://app.beyondplay.xyz/api/mcp
```

Then `/mcp`, pick **beyondplay** and sign in. The plugin in this repository
(`/plugin marketplace add Beyond-Network-AI/beyondplay-skills`) registers the
same server. Other clients (Claude.ai, ChatGPT, Cursor) take the same address
as a custom connector or MCP server. Start with `whoami`: it names the account
the agent is acting as. If it is not yours, disconnect and sign in again.

## Before uploading

1. `npm run ladder -- games/<slug>` prints `LADDER-OK` on the current source.
2. Pictures: nothing to make. The platform draws the icon and the picture from the game, free.
   Only for a creator who brings their own: an icon (512 x 512) and a banner (1920 x 1080), as
   files.
3. `publish.config.json` complete: `slug`, `name`, `tagline`, `description`
   (with the fan disclaimer where required), up to four `tags`, `ageRating`,
   `visibility: "unlisted"`.
4. `CREDITS.md` names every asset and track with author, source and licence.
   You attest to that list when you submit, under the creator terms.
5. Screenshots inspected by a person.
6. `npm run pack -- games/<slug>` wrote `out/<slug>.tar.gz` (source only:
   `src/`, `public/`, `smoke.driver.mjs`, `CREDITS.md`,
   `publish.config.json`; never `node_modules` or `dist`).

## The tools, in order

1. `get_contract` once per session: the rules, what refuses a build and the
   path, as one page; pass `since` with a version you hold to get only what
   changed, or `include: ["rules"]` for the full rule table and the limits.
   Then `check_concept` with the creator's idea and the features you intend,
   and relay the verdicts before building.
   Without this kit checked out, `get_template` returns the commands that
   download a starter and set it up, and which files are yours; run them
   rather than asking for the files inline. The kit's checks still need the
   kit.
2. `create_project` with `name` and an `idempotencyKey` (any stable string;
   a retry returns the same project). Keep the `projectId`.
3. `request_upload_url` for the project, then PUT `out/<slug>.tar.gz` to the
   returned URL with the returned headers, within five minutes:

   ```bash
   curl -X PUT -H "content-type: application/gzip" --data-binary @out/<slug>.tar.gz "<url>"
   ```

4. `check_source` with the `uploadId`: the static rules in seconds, no
   sandbox. Fix every error (publish tier), re-upload, check again; the
   hosted build fails on the same findings. Listing-tier findings allow an
   unlisted publish but hold the listing; fix them before step 9.
5. `start_build` with the `uploadId`, then `get_build` every 15 to 20 seconds
   until `state` is `passed` or `failed` (allow up to ten minutes; the first
   build wakes a sandbox). A failed report lists issues with codes, paths and
   fixes: fix the source, run the ladder, pack and upload again. The hosted
   check runs the build, the manifest, the bundle limits and conformance; it
   does not yet run the browser checks.
   Then `test_game` with `what: "checks"` and, two minutes later,
   `get_test_results`: what is broken on a phone and a desktop, with
   screenshots. Fix it and build again.
6. `set_metadata` with `tagline`, `description` and `tags` from
   `publish.config.json`.
7. The pictures. `make_pictures` draws three of the game; `get_art` shows
   them (a minute or two). Show the creator all three and call
   `choose_picture` with the one they like; the icon is drawn from it. Only
   for a picture the creator gives you: `request_icon_upload_url` with kind
   `icon` (or `banner`), PUT the file, then `set_icon` with the `uploadId`.
   An upload is theirs from then on: the platform never replaces it.
8. `publish_unlisted` with the slug. Then `get_project` every 20 seconds
   until `publish.state` is `published` (allow up to six minutes). The game
   is played first: one that throws while it loads, or shows nothing, is not
   published, and `get_test_results` says why. Tell the creator what
   `artProblems` says is wrong with the icon or the picture, and offer
   `make_icon` or `change_picture`. The game is playable at `https://<slug>.beyondplay.xyz` and
   `https://app.beyondplay.xyz/game/<slug>`; the leaderboard works at once;
   the feed and the duel picker do not show it yet.
9. Play it on a phone. Fix, rebuild, re-upload and republish as needed; the
   slug stays yours.
10. `submit_for_review`. The platform runs one more hosted build over the
   archive that is live (the submission check); `get_review_status` shows
   its state and issues, and a reviewer can approve once it passes. If you
   built again after publishing, submit refuses with `REPUBLISH_REQUIRED`:
   publish first, so the game under review is the game that is live.
   `get_review_status` says what blocks in `blockedBy` (a running or failed
   check, listing rules still broken, waiting on the reviewer, changes
   requested with notes, rejected) and a notification carries the result.
   `withdraw_submission` pulls a pending submission.

Limits: 50 MB and 1,500 files per archive, 10 MB per file; one build at a
time, 100 a day, 10 in five minutes; 60 requests a minute. Slugs match
`^[a-z0-9][a-z0-9-]{2,40}$` and are first come, first served.

## Republishing and changes

- Republish by uploading a new archive, building and calling
  `publish_unlisted` again with the same slug; the live files update. An
  approved game stays listed on republish; a game under review is re-checked.
- Renaming a slug is a new publish; ask the team to hide the old one.
- Fixed filenames under `public/` can serve stale from the edge cache for up
  to seven days; content-hashed imports from `src/` do not.

## The review ladder and what reviewers reject

The gate is the hosted checks plus a human look, in two stages: stage one on
metadata and assets, stage two in-game on a phone. Every update is re-checked.

Automatable rejections: a failing check; a fallback manifest; bundle size or
file count over budget; dev artefacts or forbidden assets in the build; wrong
manifest or SDK use; external requests; profanity in title, description or
tags; a missing icon; a secret in the bundle.

Human rejections seen so far:

- Instruction text, a title screen, a splash or tap-to-start gate, a loading
  screen of the game's own, or an idle card that dies before 12 s. (The kit's
  first-play cue and its loading mark are not these.)
- A run that scores or ticks while the hero is still loading (the lifecycle's
  `running()` not used), a capsule or other placeholder shape where the hero
  belongs, at any moment, a panel that cannot
  scroll or close.
- Art that does not match the game, or does not hold together as one style.
- Third-party brands, characters or IP without an agreement; a missing fan
  disclaimer.
- Thumbnails not true to gameplay; real photographs of people.
- A character that does not look like the licensed character; a run clip
  played so fast that the running style looks wrong.
- Cluttered HUD text; a character picker where nobody chooses.
- Game over reported on the crash frame in a swipe game, so the reflex swipe
  pages the feed and the player loses the game.
- Earnings language inside the game, a price in money, a payment screen, or a
  purchase that does not go through the platform's store (contract section 5f).
- Audio or art with no source and licence in `CREDITS.md`, or under a licence
  that excludes games or monetised use.

## If something fails

- Sign-in says "private beta": your account is not on the list yet.
- Sign-in says "no creator access": join the creator waitlist in the app.
- A scope error names the scope: disconnect and connect again to re-authorize.
- `start_build` returns `SANDBOX_IMAGE_UNAVAILABLE`: the platform is waking its
  build image; try again in a few minutes.
- `publish_unlisted` returns `METADATA_REQUIRED`: step 6 above.
  `ICON_REQUIRED` (a game published before, with no icon): `make_icon`.
- A slug is taken: pick another; slugs are not transferable.
