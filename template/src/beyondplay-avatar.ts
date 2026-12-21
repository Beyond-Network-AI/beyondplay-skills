// The player's avatar, loaded and ready to play, for any kit the game declared (uses: ['player.avatar:<kit>'], one
// entry per kit). Platform-owned: import it, do not edit it.
//
//   let asked = 0, shown = 0;                             // a ticket per look, taken when it is asked for
//   const show = (next: LoadedAvatar, ticket: number) => {
//     if (ticket < shown) { next.kitAvatar?.release(); return; }   // an older look that finished late
//     swap(next); shown = ticket;                          // on in one step; release the old look's kitAvatar
//   };
//   onAvatarChange((a) => { if (a) { const t = ++asked; void loadAvatar(a).then((n) => show(n, t)); } });  // a new look
//   const first = ++asked;
//   void loadPlayerAvatar().then((me) => show(me, first));  // the player's look in a kit the game supports
//
// onAvatarChange comes from src/beyondplay-platform.ts. A game that only swaps looks may use
// onPlayerAvatarChange(cb): the latest look asked for wins there, and an older one that finishes later is released,
// never shown; the ticket above is still what keeps a slow first load from replacing a look saved while it loaded.
//
// It asks the host for player.avatar (the avatar rule: their main avatar where the game supports its kit, else their
// pick in a supported kit, else the platform's pick: the pink Beyonder), loads that library character with its own
// move set (a dressed ape plays 'ape-kit', a bull 'bull', a bear its own), and falls back to the pink Beyonder when no
// host answers (a local run) or the answer is late. `lite: true` takes the character's lighter copy where the library
// has one, for a game that draws many at once.
//
// Avatar Everywhere: where the platform names the same look in the avatar kit (`avatar.avatarKit`, for the players it
// has switched to the new avatars), the player is built there instead (src/avatar-kit.ts: the shared skeleton, the
// whole look as they have it, an ape with its fur), and `kitAvatar` is that avatar (its attachment points, its other
// looks). The same `character.root`, `clips(names)` and moves; release it with `kitAvatar.release()` when done. Should
// the avatar kit fail to load, the library character below is shown as before.
//
// Other players: loadRoomAvatars() is everyone else in the live room the game is playing (each their own look, by the
// room's player id and seat), loadOpponentAvatar() a duel's opponent. Bots are not players: draw them your own way.
//
//   const others = await loadRoomAvatars();   // [] in a bot match, signed out, or outside a room
//   for (const p of others) seatAt(p.seat).add(p.loaded.character.root);
//
// With `crowd: true` each other player is drawn as its one-draw crowd copy (src/crowd-copy.ts): every part merged into
// one mesh with one material on the same bones, so a player costs ONE draw call instead of 2 to 12, with every triangle,
// its colours, its shine and its glow kept (some texture detail and soft see-through edges are lost). The same root,
// bones, clips and points; release the copy with the avatar (`loaded.crowd?.release()`). Use it for every player who is
// not the hero: a room of four players in rich looks is otherwise about 40 draw calls of the 60.
//
// NFT avatars: a holder who chose their own token (a COBI bull) is answered as its collection and traits
// (`avatar.avatarKit = { collection: 'cobi', traits }`), and built here exactly as minted by the collection's own kit,
// playing the bull's moves; `character.meta.collection` names it. A game built before the avatar kit, or one where the
// collectible fails to build, shows the platform's bull the answer also names (`avatar.id`).
//
// The shop window: loadLooks() is the platform's looks in the kits the game declared, those the player may wear (`owned`)
// and those they may still unlock (`locked`, with the price). A game may let the player play as an owned one in this
// game (loadAvatar(card.avatar); keep the choice with player.save if you like), and may show a locked one on a stand
// (loadAvatar(card.avatar) too, never played in). unlockLook(card) opens the platform's own sheet over the game for a
// locked one, from a press on it: the platform sells it there, once a reviewer approved the game, and the game's creator
// earns a share of the sale. Never hand a platform look out yourself.
//
//   const looks = await loadLooks();                       // null signed out or outside a published game
//   const outcome = await unlockLook(looks.locked[0]);     // rejects with code 'cancelled' when they close the sheet
//
// Versions: every ask carries the avatar catalogue format this game's src/avatar-kit.ts reads (`format`,
// AVATAR_FORMAT), and the host never names a look in a newer format, so a published game keeps drawing what it can
// when the avatar standard changes. A look the answer marks newer anyway (`avatarKit.format`) is not built: the game
// shows the library character `avatar.id` names.
//
// The fallback: fallbackAvatar() is a neutral figure built here from code, with no network, playing the shared moves
// by name (idle, walk, run, jump, fall, land, slide, hit, knockout, cheer, victory, wave, clap, the dances). It is what
// a game shows when the player's own avatar is late (the lifecycle's loading timeout, src/beyondplay-lifecycle.ts) or
// cannot load at all, so play never starts on a grey capsule. The player's own still swaps in when it arrives.
//
//   lifecycle.need('avatar', hero.loadCharacter(), () => hero.showFallback());   // showFallback: show(fallbackAvatar())

import * as THREE from 'three';

import { AVATAR_FORMAT, AvatarKit, type Avatar } from './avatar-kit';
import { clipsFor, loadCharacter, openLibrary, type LibraryCharacter } from './beyondplay-characters';
import { crowdCopyOf, type CrowdMesh } from './crowd-copy';
import {
  askLookUnlock, lookCards, onAvatarChange, opponentAvatar, request, roomAvatars,
  type CapabilityError, type LookCard, type LookUnlockResult, type PlayerAvatar, type PlayerAvatarCollectible, type PlayerAvatarLook, type ShopWindow,
} from './beyondplay-platform';

export type { LookCard, LookUnlockResult, ShopWindow };

// ---------------------------------------------------------------- the fallback figure

/** The answer the fallback figure stands for: no kit look, no library character, no network. */
export const FALLBACK_AVATAR: PlayerAvatar = { kit: 'beyonder', id: 'fallback', look: { preset: 'fallback' }, source: 'default', model: null };

const FB = { body: 'bp-fallback-body', torso: 'bp-fallback-torso', head: 'bp-fallback-head', armL: 'bp-fallback-arm-l', armR: 'bp-fallback-arm-r', legL: 'bp-fallback-leg-l', legR: 'bp-fallback-leg-r' } as const;
type Part = keyof typeof FB;
/** A pose: each part's rotation (x, y, z, radians) and the body's lift, sampled at a time in seconds. */
type Key = { t: number; lift?: number; rot?: Partial<Record<Part, [number, number, number]>> };

let fallbackParts: { body: THREE.Material; accent: THREE.Material; limb: THREE.BufferGeometry; arm: THREE.BufferGeometry; torso: THREE.BufferGeometry; head: THREE.BufferGeometry; visor: THREE.BufferGeometry } | null = null;
function parts() {
  // Shared by every fallback figure on the page: built once.
  fallbackParts ??= {
    body: new THREE.MeshStandardMaterial({ color: 0xd8d1c4, roughness: 0.55 }),
    accent: new THREE.MeshStandardMaterial({ color: 0x35e0c8, emissive: 0x35e0c8, emissiveIntensity: 0.6, roughness: 0.3 }),
    limb: new THREE.CapsuleGeometry(0.09, 0.66, 4, 10).translate(0, -0.42, 0),
    arm: new THREE.CapsuleGeometry(0.065, 0.48, 4, 10).translate(0, -0.3, 0),
    torso: new THREE.CapsuleGeometry(0.19, 0.3, 4, 12).translate(0, 0.3, 0),
    head: new THREE.SphereGeometry(0.16, 16, 12),
    visor: new THREE.BoxGeometry(0.22, 0.07, 0.06),
  };
  return fallbackParts;
}

/** Keyframes to a clip: a quaternion track per part that moves, the body's lift as its position. */
function clipOf(name: string, keys: Key[]): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  const duration = keys[keys.length - 1].t;
  const times = keys.map((k) => k.t);
  if (keys.some((k) => k.lift)) tracks.push(new THREE.VectorKeyframeTrack(`${FB.body}.position`, times, keys.flatMap((k) => [0, k.lift ?? 0, 0])));
  const e = new THREE.Euler();
  const q = new THREE.Quaternion();
  for (const part of Object.keys(FB) as Part[]) {
    if (!keys.some((k) => k.rot?.[part])) continue;
    const values = keys.flatMap((k) => {
      const [x, y, z] = k.rot?.[part] ?? [0, 0, 0];
      return q.setFromEuler(e.set(x, y, z)).toArray() as number[];
    });
    tracks.push(new THREE.QuaternionKeyframeTrack(`${FB[part]}.quaternion`, times, values));
  }
  return new THREE.AnimationClip(name, duration, tracks);
}

/** Arms hang a little out from the body at rest. */
const ARMS = (l = 0.12, r = -0.12, x = 0): Partial<Record<Part, [number, number, number]>> => ({ armL: [x, 0, l], armR: [x, 0, r] });
const stride = (legs: number, arms: number, lean: number, lift: number, period: number): Key[] => [
  { t: 0, rot: { legL: [legs, 0, 0], legR: [-legs, 0, 0], armL: [-arms, 0, 0.1], armR: [arms, 0, -0.1], torso: [lean, 0, 0] } },
  { t: period / 4, lift, rot: { legL: [0, 0, 0], legR: [0, 0, 0], armL: [0, 0, 0.1], armR: [0, 0, -0.1], torso: [lean, 0, 0] } },
  { t: period / 2, rot: { legL: [-legs, 0, 0], legR: [legs, 0, 0], armL: [arms, 0, 0.1], armR: [-arms, 0, -0.1], torso: [lean, 0, 0] } },
  { t: (3 * period) / 4, lift, rot: { legL: [0, 0, 0], legR: [0, 0, 0], armL: [0, 0, 0.1], armR: [0, 0, -0.1], torso: [lean, 0, 0] } },
  { t: period, rot: { legL: [legs, 0, 0], legR: [-legs, 0, 0], armL: [-arms, 0, 0.1], armR: [arms, 0, -0.1], torso: [lean, 0, 0] } },
];
const UP = 2.6; // arms raised over the head
const sway = (name: string, hips: number, arms: (i: number) => [number, number], period: number): THREE.AnimationClip =>
  clipOf(name, [0, 1, 2, 3, 4].map((i) => {
    const s = i % 2 === 0 ? 1 : -1;
    const [l, r] = arms(i);
    return { t: (i * period) / 4, lift: i % 2 ? 0.04 : 0, rot: { body: [0, 0, s * hips], armL: [0, 0, l], armR: [0, 0, r], head: [0, 0, -s * hips] } };
  }));

/** Every move the fallback plays, by the shared names (and the runner pack's, where a game asks for those). */
function fallbackClips(): Record<string, THREE.AnimationClip> {
  const clips: Record<string, THREE.AnimationClip> = {
    idle: clipOf('idle', [{ t: 0, rot: ARMS() }, { t: 1, lift: 0.015, rot: ARMS(0.16, -0.16) }, { t: 2, rot: ARMS() }]),
    walk: clipOf('walk', stride(0.45, 0.35, 0.04, 0.03, 1)),
    run: clipOf('run', stride(0.9, 0.8, 0.18, 0.06, 0.6)),
    jump: clipOf('jump', [
      { t: 0, rot: ARMS() }, { t: 0.1, lift: -0.08, rot: { ...ARMS(0.3, -0.3, 0.4), legL: [-0.3, 0, 0], legR: [-0.3, 0, 0] } },
      { t: 0.35, rot: { ...ARMS(UP, -UP), legL: [0.5, 0, 0], legR: [-0.2, 0, 0] } }, { t: 0.7, rot: ARMS() },
    ]),
    fall: clipOf('fall', [{ t: 0, rot: { ...ARMS(2.2, -2.2), legL: [0.2, 0, 0], legR: [-0.2, 0, 0] } }, { t: 0.4, rot: { ...ARMS(2.0, -2.0), legL: [-0.2, 0, 0], legR: [0.2, 0, 0] } }, { t: 0.8, rot: { ...ARMS(2.2, -2.2), legL: [0.2, 0, 0], legR: [-0.2, 0, 0] } }]),
    land: clipOf('land', [{ t: 0, lift: -0.1, rot: { ...ARMS(0.4, -0.4), torso: [0.25, 0, 0] } }, { t: 0.3, rot: ARMS() }]),
    slide: clipOf('slide', [{ t: 0, lift: -0.35, rot: { torso: [-0.6, 0, 0], legL: [-1.2, 0, 0], legR: [-1.1, 0, 0], ...ARMS(0.5, -0.5, -0.4) } }, { t: 0.75, lift: -0.35, rot: { torso: [-0.6, 0, 0], legL: [-1.2, 0, 0], legR: [-1.1, 0, 0], ...ARMS(0.5, -0.5, -0.4) } }]),
    hit: clipOf('hit', [{ t: 0, rot: ARMS() }, { t: 0.12, rot: { torso: [-0.45, 0, 0], head: [-0.3, 0, 0], ...ARMS(0.8, -0.8) } }, { t: 0.4, rot: ARMS() }]),
    knockout: clipOf('knockout', [{ t: 0, rot: ARMS() }, { t: 0.5, lift: 0.1, rot: { body: [-1.0, 0, 0], ...ARMS(1.2, -1.2) } }, { t: 1, lift: 0.12, rot: { body: [-1.45, 0, 0], ...ARMS(1.5, -1.5) } }]),
    cheer: clipOf('cheer', [{ t: 0, rot: ARMS(UP, -UP) }, { t: 0.25, lift: 0.08, rot: ARMS(2.2, -2.2) }, { t: 0.5, rot: ARMS(UP, -UP) }, { t: 0.75, lift: 0.08, rot: ARMS(2.2, -2.2) }, { t: 1, rot: ARMS(UP, -UP) }]),
    victory: clipOf('victory', [{ t: 0, rot: ARMS(0.3, -0.3) }, { t: 0.3, lift: 0.12, rot: ARMS(UP, -UP) }, { t: 0.6, rot: ARMS(2.3, -2.3) }, { t: 0.9, lift: 0.12, rot: ARMS(UP, -UP) }, { t: 1.2, rot: ARMS(2.3, -2.3) }]),
    wave: clipOf('wave', [{ t: 0, rot: ARMS(0.12, -2.3) }, { t: 0.25, rot: ARMS(0.12, -2.8) }, { t: 0.5, rot: ARMS(0.12, -2.3) }, { t: 0.75, rot: ARMS(0.12, -2.8) }, { t: 1, rot: ARMS(0.12, -2.3) }]),
    clap: clipOf('clap', [{ t: 0, rot: { armL: [-1.2, 0, -0.2], armR: [-1.2, 0, 0.2] } }, { t: 0.15, rot: { armL: [-1.2, 0, -0.45], armR: [-1.2, 0, 0.45] } }, { t: 0.3, rot: { armL: [-1.2, 0, -0.2], armR: [-1.2, 0, 0.2] } }]),
    'dance-hiphop': sway('dance-hiphop', 0.12, (i) => (i % 2 ? [1.4, -0.3] : [0.3, -1.4]), 1),
    'dance-samba': sway('dance-samba', 0.18, (i) => (i % 2 ? [0.9, -0.9] : [1.6, -1.6]), 0.8),
    'dance-slide': sway('dance-slide', 0.08, () => [0.5, -0.5], 1.2),
    'dance-ymca': sway('dance-ymca', 0.06, (i) => [[2.7, -2.7], [2.2, -1.0], [1.0, -2.2], [2.5, -2.5], [2.7, -2.7]][i] as [number, number], 1.6),
    backflip: clipOf('backflip', [0, 1, 2, 3, 4].map((i) => ({ t: i * 0.25, lift: i === 0 || i === 4 ? 0 : 0.5, rot: { body: [(-i * Math.PI) / 2, 0, 0], ...ARMS(UP, -UP) } }))),
  };
  // The runner pack's names, and the other shared spellings, point at the same moves.
  for (const [alias, name] of [['idle-neutral', 'idle'], ['run-jump', 'jump'], ['run-slide', 'slide'], ['hit-react', 'hit'], ['dance', 'dance-hiphop']] as const) clips[alias] = clips[name].clone();
  for (const [alias, clip] of Object.entries(clips)) clip.name = alias;
  return clips;
}

/**
 * The kit's neutral figure: a person-shaped stand-in (a head with a lit visor, a body, two arms, two legs), 1.8 m, feet
 * at y = 0, facing +Z, built from code with no network. Show it when the player's own avatar is late or cannot load
 * (the lifecycle's timeout calls a need's fallback); it plays the shared moves by name through clips(), like any
 * loaded avatar. A fresh figure every call; nothing to release.
 */
export function fallbackAvatar(): LoadedAvatar {
  const p = parts();
  const root = new THREE.Group();
  root.name = 'bp-fallback';
  const group = (name: string, x: number, y: number, z: number, parent: THREE.Object3D) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };
  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(0, y, z);
    parent.add(m);
    return m;
  };
  const body = group(FB.body, 0, 0, 0, root);
  const legL = group(FB.legL, -0.11, 0.86, 0, body);
  const legR = group(FB.legR, 0.11, 0.86, 0, body);
  const torso = group(FB.torso, 0, 0.86, 0, body);
  const armL = group(FB.armL, -0.27, 0.56, 0, torso);
  const armR = group(FB.armR, 0.27, 0.56, 0, torso);
  const head = group(FB.head, 0, 0.78, 0, torso);
  mesh(p.limb, p.body, legL);
  mesh(p.limb, p.body, legR);
  mesh(p.torso, p.body, torso);
  mesh(p.arm, p.body, armL);
  mesh(p.arm, p.body, armR);
  mesh(p.head, p.body, head);
  mesh(p.visor, p.accent, head, 0.02, 0.135);
  armL.rotation.z = 0.12;
  armR.rotation.z = -0.12;
  const all = fallbackClips();
  const character: LibraryCharacter = { id: 'fallback', root, bones: {}, meta: { fallback: true } };
  return {
    avatar: FALLBACK_AVATAR,
    character,
    moves: 'fallback',
    clips: async (names) => Object.fromEntries(names.filter((n) => all[n]).map((n) => [n, all[n]])),
  };
}

/** The look every player has until they choose, and the one a game shows when no host answers. */
export const DEFAULT_AVATAR: PlayerAvatar = { kit: 'beyonder', id: 'beyonder-pink', look: { preset: 'pink' }, source: 'default', model: null };

/**
 * Each kit's own default: the look the platform gives a player who has not chosen one in that kit (its free look), as
 * the avatar kit builds it, with its library character behind it (shown where the avatar kit cannot build). A game
 * that asks for one kit (`loadPlayerAvatar({ kit: 'bull' })`) shows this one when no host answers and it names no
 * fallback, and when the fallback it names cannot load. Leave `fallback` out and the right one is shown.
 */
export const KIT_DEFAULTS: Readonly<Record<string, PlayerAvatar>> = {
  beyonder: { ...DEFAULT_AVATAR, avatarKit: { body: 'beyonder-f', look: 'pink' } },
  bull: { kit: 'bull', id: 'bull-01', look: { preset: 'bull-01' }, source: 'default', model: null, avatarKit: { body: 'bull', look: 'bull-01' } },
  bear: { kit: 'bear', id: 'bear-street-teddy', look: { preset: 'street-teddy' }, source: 'default', model: null, avatarKit: { body: 'bear', look: 'street-teddy' } },
  ape: { kit: 'ape', id: 'ape-01', look: { preset: 'ape-01' }, source: 'default', model: null, avatarKit: { body: 'ape', look: 'ape-01' } },
};

export interface LoadedAvatar {
  /** The host's answer (or the default look). */
  avatar: PlayerAvatar;
  /** The character: add `character.root` to the scene. 1.6–1.9 m, feet at y = 0, faces +Z. */
  character: LibraryCharacter;
  /** The library move set it plays ('beyonder-pink', 'ape-kit', 'bull', 'bear-karate-panda'). */
  moves: string;
  /** Its named clips for the Animator (beyondplay-anim.ts): moves as they are, dances retargeted; unknown names left out. */
  clips(names: string[]): Promise<Record<string, THREE.AnimationClip>>;
  /** The avatar kit's avatar, when the platform named the look there (`avatar.avatarKit`): `point('rightHand')`,
   *  `wearLook(id)`, `release()`. Absent for a library character. */
  kitAvatar?: Avatar;
  /** Its one-draw crowd copy (src/crowd-copy.ts), when it was loaded with `crowd: true` and could be copied: already in
   *  `character.root` in place of its parts. `release()` it when the avatar leaves the game (and `kitAvatar.release()`
   *  as always). It shows the look as it was when copied: a later `wearLook` or `setFur` does not reach it. */
  crowd?: CrowdMesh;
}

export interface LoadAvatarOptions {
  /** One kit the game declared ('bull'); without it, the avatar rule over every kit it declared. */
  kit?: string;
  /** The character's lighter copy where the library has one (crowds). */
  lite?: boolean;
  /** How long to wait for the host before showing the default look (ms). */
  timeoutMs?: number;
  /** The look to show when no host answers. Leave it out: the kit asked for shows its own default (KIT_DEFAULTS), and a
   *  game that asks for no kit the pink Beyonder. If given, `id` is a library character ('bull-01', 'ape-07',
   *  'bear-street-teddy', 'beyonder-pink'), never a kit's name ('bull', 'bear' and 'beyonder' are not characters); one
   *  that cannot load gives way to the kit's default. */
  fallback?: PlayerAvatar;
}

const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** The host's player.avatar answer, or null when none comes in time. */
async function ask(opts: LoadAvatarOptions): Promise<PlayerAvatar | null> {
  // The catalogue format src/avatar-kit.ts reads goes with every ask: the host never names a look in a newer one.
  const params = { ...(opts.kit ? { kit: opts.kit } : {}), format: AVATAR_FORMAT } as { kit: string; format: number };
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), opts.timeoutMs ?? 1500));
  return Promise.race([request('player.avatar', params).catch(() => null), late]);
}

/** The id to load: the lighter copy when asked for and the library holds one. */
async function idFor(id: string, lite: boolean): Promise<string> {
  if (!lite) return id;
  const characters = (await openLibrary()).characters;
  const lighter = text(characters.get(id)?.meta.lite);
  return lighter && characters.has(lighter) ? lighter : id;
}

/** The avatar kit's catalogue, read once (and again after a failed read). */
let kit: Promise<AvatarKit> | null = null;
function avatarKit(): Promise<AvatarKit> {
  if (!kit) { kit = AvatarKit.load(); kit.catch(() => { kit = null; }); }
  return kit;
}

/** Whether an answer's avatar-kit look is a holder's own token (a collection and its traits), not a platform look. */
export function isCollectible(want: PlayerAvatar['avatarKit']): want is PlayerAvatarCollectible {
  return !!want && typeof (want as PlayerAvatarCollectible).collection === 'string';
}

/** The traits as the collection's kit takes them: string values only, none empty (null when nothing is left). */
function traitsOf(want: PlayerAvatarCollectible): Record<string, string> | null {
  const traits: Record<string, string> = {};
  for (const [k, v] of Object.entries(want.traits ?? {})) if (typeof v === 'string' && v) traits[k] = v;
  return Object.keys(traits).length ? traits : null;
}

/** An answer's look in the avatar kit, built (null when it names none, or the avatar kit fails). */
async function fromAvatarKit(avatar: PlayerAvatar): Promise<LoadedAvatar | null> {
  const want = avatar.avatarKit;
  if (!want) return null;
  // A look in a newer catalogue format than this avatar kit reads would be drawn wrongly: the library character instead.
  const format = (want as { format?: unknown }).format;
  if (typeof format === 'number' && format > AVATAR_FORMAT) return null;
  try {
    const avatars = await avatarKit();
    let a: Avatar;
    let id: string;
    let meta: LibraryCharacter['meta'];
    if (isCollectible(want)) {
      // A holder's own token, as minted (only COBI bulls today: the avatar kit names the collections it builds).
      const traits = traitsOf(want);
      if (want.collection !== 'cobi' || !traits) return null;
      a = await avatars.build({ collection: 'cobi', traits, wear: want.wear?.filter((w) => typeof w === 'string') });
      id = `${want.collection}/collectible`;
      meta = { avatarKit: true, collection: want.collection };
    } else {
      const look = want as PlayerAvatarLook;
      a = await avatars.build({ body: look.body, look: look.look });
      id = `${look.body}/${look.look}`;
      meta = { avatarKit: true, body: look.body, look: look.look };
    }
    const bones: Record<string, THREE.Bone> = {};
    for (const [name, bone] of a.bones) bones[name.replace(/^mixamorig:?/, '')] = bone;
    const character: LibraryCharacter = { id, root: a.root, bones, meta };
    return { avatar, character, moves: a.moveSet, clips: (names) => a.clips(names), kitAvatar: a };
  } catch {
    return null;
  }
}

/** Loads an avatar answer: its look in the avatar kit when the answer names one, else its library character and the
 *  move set it plays. */
export async function loadAvatar(avatar: PlayerAvatar, opts: { lite?: boolean } = {}): Promise<LoadedAvatar> {
  const fromKit = await fromAvatarKit(avatar);
  if (fromKit) return fromKit;
  const character = await loadCharacter(await idFor(avatar.id, opts.lite ?? false));
  const moves = text(character.meta.movesFrom) ?? text(character.meta.liteOf) ?? text(avatar.model?.moves) ?? text(character.meta.character) ?? avatar.id;
  return { avatar, character, moves, clips: (names) => clipsFor({ id: moves, root: character.root }, names) };
}

/** The player's avatar, loaded: the host's answer, else the game's fallback, else the kit's own default, else the pink
 *  Beyonder; each tried in turn when the one before it cannot load. Rejects only when none can (the library is out of
 *  reach): keep the stand-in then. */
export async function loadPlayerAvatar(opts: LoadAvatarOptions = {}): Promise<LoadedAvatar> {
  const answer = await ask(opts);
  const kit = opts.kit ?? opts.fallback?.kit ?? answer?.kit ?? 'beyonder';
  const chain: PlayerAvatar[] = [];
  for (const a of [answer, opts.fallback, KIT_DEFAULTS[kit], DEFAULT_AVATAR]) {
    if (a && !chain.includes(a)) chain.push(a);
  }
  let last: unknown = null;
  for (const [i, avatar] of chain.entries()) {
    try {
      const loaded = await loadAvatar(avatar, opts);
      // Falling back to the game's own fallback is what it asked for; past it, say why (a draft shows it in the console).
      if (i > 0 && avatar !== opts.fallback) console.warn(`beyondplay-avatar: ${chain[i - 1].id} could not load (${String(last)}); showing ${avatar.id}.`);
      return loaded;
    } catch (error) {
      last = error;
    }
  }
  throw last;
}

/** Called with the player's new avatar, loaded, when they save another look while the game runs (in `kit` when
 *  given). The latest look asked for wins: a look that finishes loading after a newer one was asked for is released
 *  (`kitAvatar.release()`) and never passed on, and nothing is passed on once unsubscribed. Returns an unsubscribe
 *  function. Older hosts never call it. A game's own first load (loadPlayerAvatar) is not one of its asks: take a
 *  ticket for both, as the header shows, so a slow first load never replaces a look saved while it loaded. */
export function onPlayerAvatarChange(cb: (next: LoadedAvatar) => void, opts: { kit?: string; lite?: boolean } = {}): () => void {
  let asked = 0;
  let stopped = false;
  const stop = onAvatarChange((avatar, params) => {
    if (!avatar || (opts.kit && params?.kit && params.kit !== opts.kit)) return;
    const ticket = ++asked;
    void loadAvatar(avatar, opts).then((next) => {
      if (stopped || ticket !== asked) { next.kitAvatar?.release(); return; } // superseded, or no one listening
      cb(next);
    }).catch(() => undefined);
  });
  return () => { stopped = true; stop(); };
}

/** Another player in the live room, loaded: the room's player id and seat (as `match.live.players` has them). */
export interface LoadedRoomPlayer {
  playerId: string;
  seat: number;
  /** This player (listed only with `withYou`). */
  you: boolean;
  loaded: LoadedAvatar;
}

export interface LoadOthersOptions {
  /** One kit the game declared; without it, the avatar rule over every kit it declared (each player's own look). */
  kit?: string;
  /** The library characters' lighter copies where the library has them (a look built in the avatar kit has none). */
  lite?: boolean;
  /** How long to wait for the host (ms); after it, nothing (draw the seats your own way). */
  timeoutMs?: number;
  /** Draw each one as its one-draw crowd copy (one draw call instead of one per part; `loaded.crowd`). A look that
   *  cannot be copied stays whole (`crowd` absent). */
  crowd?: boolean;
}

/** The running play's match, as the host gave it (null outside a host). */
function currentMatch(): { challengeId?: unknown; live?: { roomId?: unknown } | null } | null {
  return typeof window === 'undefined' ? null : ((window as any).BeyondPlay?.match ?? null);
}

/** The host's answer, or null when none comes in time. */
function inTime<T>(asked: Promise<T | null>, timeoutMs = 4000): Promise<T | null> {
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
  return Promise.race([asked.catch(() => null), late]);
}

/** One answer loaded (as its crowd copy with `crowd`, where it can be copied), or null when it fails to load (the game
 *  draws its own stand-in for that player). */
async function loadOrNull(avatar: PlayerAvatar, opts: { lite?: boolean; crowd?: boolean }): Promise<LoadedAvatar | null> {
  let loaded: LoadedAvatar;
  try {
    loaded = await loadAvatar(avatar, opts);
  } catch {
    return null;
  }
  if (opts.crowd) {
    // (a look that cannot be copied, or a copy that fails, stays whole: crowdCopyOf changes nothing until it succeeds)
    const copy = await crowdCopyOf(loaded.character.root).catch(() => null);
    if (copy) loaded.crowd = copy;
  }
  return loaded;
}

/** Everyone else in the live room the game is playing (`match.live.roomId`), loaded, in seat order: each the look they
 *  chose, as their own game shows it (in a creator's game a holder's own token arrives as the platform's bull). Empty in
 *  a bot match, outside a room, signed out, from a host that predates it, or when it does not answer in time. Bots are
 *  never in it, and a player whose look fails to load is left out: draw a stand-in for any seat not listed. `max`
 *  loads only the first that many in seat order (the 3D budget: each costs what the hero does, one draw call each with
 *  `crowd`); `withYou` lists this player too (`you: true`); `roomId` names the room yourself. */
export async function loadRoomAvatars(opts: LoadOthersOptions & { withYou?: boolean; roomId?: string; max?: number } = {}): Promise<LoadedRoomPlayer[]> {
  const roomId = opts.roomId ?? text(currentMatch()?.live?.roomId);
  if (!roomId) return [];
  const players = await inTime(roomAvatars(roomId, opts.kit, AVATAR_FORMAT), opts.timeoutMs);
  if (!players) return [];
  const wanted = players.filter((p) => opts.withYou || !p.you);
  const loaded = await Promise.all(
    wanted
      .slice(0, opts.max === undefined ? wanted.length : Math.max(0, Math.floor(opts.max)))
      .map(async (p) => {
        const avatar = await loadOrNull(p.avatar, opts);
        return avatar ? { playerId: p.playerId, seat: p.seat, you: p.you, loaded: avatar } : null;
      }),
  );
  return loaded.filter((p): p is LoadedRoomPlayer => p !== null);
}

/** A duel's opponent (`match.challengeId`), loaded: the look they chose, always a platform look. Null outside a duel,
 *  before both players accepted it, signed out, from a host that predates it, when it does not answer in time or when
 *  the look fails to load. `challengeId` names the duel yourself. */
export async function loadOpponentAvatar(opts: LoadOthersOptions & { challengeId?: string } = {}): Promise<LoadedAvatar | null> {
  const challengeId = opts.challengeId ?? text(currentMatch()?.challengeId);
  if (!challengeId) return null;
  const avatar = await inTime(opponentAvatar(challengeId, opts.kit, AVATAR_FORMAT), opts.timeoutMs);
  return avatar ? loadOrNull(avatar, opts) : null;
}

/** The shop window: in the kits the game declared (`kit`: one of them), the platform's looks the player may wear
 *  (`owned`: let them play as one in this game with loadAvatar(card.avatar)) and those they may still unlock (`locked`,
 *  with the price: show one on a stand with loadAvatar(card.avatar), never played in, and unlockLook(card) on a press).
 *  Null signed out, outside a published game, from a host that predates it, or when it does not answer in time. */
export async function loadLooks(opts: { kit?: string; timeoutMs?: number } = {}): Promise<ShopWindow | null> {
  return inTime(lookCards(opts.kit, AVATAR_FORMAT), opts.timeoutMs);
}

/** How long unlockLook waits on the platform's sheet before it gives up (a sheet left open). */
const UNLOCK_WAIT_MS = 10 * 60 * 1000;

function unlockError(code: CapabilityError['code'], reason: string, message: string): CapabilityError {
  const err = new Error(message) as CapabilityError;
  err.code = code;
  err.reason = reason;
  return err;
}

/** Ask the platform to unlock a locked look of the shop window (a card of loadLooks().locked). The platform opens its own
 *  sheet over the game and sells the look there; the promise resolves once the look is the player's ('unlocked', or
 *  'owned' already) and rejects with a CapabilityError otherwise: 'cancelled' when the player closed the sheet (signed
 *  out, the sheet asks them to sign in first) or it could not open just then, 'unavailable' where the look is not sold
 *  here (a game no reviewer has approved yet, a live room, a host that predates the shop window). Call it from a press
 *  on the look, never by itself. A player who wears it at once ("Wear it now") reaches the game through
 *  onPlayerAvatarChange; read loadLooks() again for the cards. */
export async function unlockLook(card: Pick<LookCard, 'kit' | 'preset'>): Promise<LookUnlockResult> {
  const started = Date.now();
  for (;;) {
    const answer = await askLookUnlock(card);
    if (answer && answer.outcome === 'pending') {
      if (Date.now() - started > UNLOCK_WAIT_MS) throw unlockError('unavailable', 'timeout', 'the look sheet was left open');
      continue; // the sheet is still open: ask again
    }
    if (answer && (answer.outcome === 'unlocked' || answer.outcome === 'owned')) return { outcome: answer.outcome };
    throw unlockError('unavailable', 'no_answer', 'the look could not be unlocked here');
  }
}
