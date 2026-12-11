# Status

What changed in the kit, newest first.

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
