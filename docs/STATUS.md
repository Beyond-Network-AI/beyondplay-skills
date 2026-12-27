# Status

What changed in the kit, newest first.

## 27 December 2026: the fonts no longer hold up the first frame

- `template/index.html` (platform-owned) loads Google Fonts without blocking the page. As a plain stylesheet it held
  back the first frame, and every script after it, until Google answered: over 12 seconds on a network that never
  does. Now the game starts at its normal time and the text is in the phone's own font until Geist arrives.
- A game made from an earlier template needs nothing at once: the hosted check puts the current `index.html` in place
  of an older copy. For your own checkout, copy the file over and keep your `<title>`.
- `references/style.md` says what this asks of a game that draws text into a canvas once.

## 23 December 2026: never a placeholder where the hero belongs

- The template and the six starters no longer draw a capsule while the player's avatar loads. The hero's place stays
  empty until the avatar is in; play already waits for it (`lifecycle.need`), and a late or failed load still gets the
  kit's neutral figure (`fallbackAvatar()`). Players read the capsule as a broken game.
- The skill, the contract, the mobile rules, the submit list and the fix line of `GAME_HERO_NOT_AVATAR` say the same.
  Codes, tiers and what the checks flag are unchanged, and so are the kit files (`BP_KIT_VERSION` stays 6).
- Published games need nothing: the platform keeps a game's own cover up, its clock still, until the avatar is in.

## 13 December 2026: a named character keeps the avatar recognisable

- A character the creator names (a ninja, a cat, a knight, a robot) is the player's avatar in that role, with a
  name, and at most small props on its head, back or hand attachment points; its face and body stay recognisable as
  the player's own avatar, with nothing covering the face or body and no tail or other piece that makes it look like
  a different character. No hood, mask or helmet, no suit, armour or shell, never a body-covering mesh or a
  replacement body. The kit used to say a named character may wear "a costume", and a game covered the player's
  avatar with a full hood and a tail on that wording.
- Said in the same words by the rule `GAME_HERO_NOT_AVATAR` (its rule and its fix line), the rule
  `GAME_HERO_DECLARED` (its fix line and the info line for a declared mascot), the concept rule `own_hero`, the
  skill and its checklist, the contract (section 5c, "The hero"), and the template's `src/scene.ts` and
  `src/beyondplay.config.ts`. Codes, tiers, matching and the `hero: { kind, reason }` declaration for a mascot or a
  vehicle are unchanged.

## 11 December 2026: the hero is the player's own avatar

- The template's hero is the player, as their own avatar (`template/src/scene.ts`, game-owned): a stand-in from the
  first frame, `loadPlayerAvatar()` after it (never holding `bp_ready`), a look saved mid-game swapped in on
  `onAvatarChange` with a ticket per look, the same pattern as every genre starter. It draws in 3D on a see-through
  canvas over the 2D Tap Timing game; a 2D game deletes `src/scene.ts`, the lines marked `hero` in `src/App.tsx`
  and the four `player.avatar` entries. The config declares all four avatar kits.
- `src/beyondplay-kit.ts` (platform-owned): a game whose hero is its own mascot or a vehicle declares it,
  `defineSoloGame({ ..., hero: { kind: 'mascot' | 'vehicle', reason } })` or `declareHero()`; the manifest carries
  it as `hero`.
- The validator: `GAME_HERO_NOT_AVATAR` (listing tier) for a 3D game whose character hero is not the player's
  avatar, an avatar loaded with no kit declared, or a malformed hero declaration; an info line for fewer than the
  four kits; the concept rule `own_hero`. Enemies, other characters, crowds and 2D games never count.
- The skill and the contract (section 5c, "The hero") say so, and show the `onAvatarChange` pattern.
- After review: the scan reads source as code (comments blanked, strings known, wrapped calls whole), counts the
  avatar only as imported from `src/beyondplay-avatar.ts`, reads the player where a call is assigned, notes an
  untied COBI kit instead of refusing it, reads a const or an unusual reason in the declaration, and sees React
  Three Fiber. A declaration shows the reviewer its kind and reason (`GAME_HERO_DECLARED`). A named character is
  the player's avatar in the role; `mascot` is only for a game about one established character of its own.
  `onPlayerAvatarChange` lets the latest look asked for win and releases older ones. The template's hero renderer
  skips antialiasing at a device pixel ratio of 2 or more.

## 14 November 2026: characters and moves from the library

- `template/src/beyondplay-characters.ts` (platform-owned): `loadCharacter`, `loadClip`, `clipsFor` and `loadDance`
  load the library's rigged characters (ape, pink and green Beyonders; the bull through `cobi-kit.ts`) and their moves
  (idle, walk, run, jump, sit, sit-down, stand-up, fall, land, glide, wave, point, clap, cheer) and six dances from the
  asset host, through the library's index. It is a synced copy (`npm run sync-characters`); the `Animator` in
  `beyondplay-anim.ts` plays what it loads.
- The validator lists it as a platform-owned file a game may ship without, and its tests lock in that the library's
  characters and moves on the asset host are not external requests.
- The skill and the contract (section 5c, "Characters and moves from the library") say to search the library first
  and never copy 3D into the game.
