// The template's loadAvatar (template/src/beyondplay-avatar.ts) with a holder's own COBI bull: the platform answers it
// as a collection and its traits (never a token id); the avatar kit builds it as minted, and anything it cannot build
// (another collection, no traits left, a build that throws) shows the platform bull the answer also names.
// And loadPlayerAvatar's chain when no host answers: the game's fallback, then the kit's own default (KIT_DEFAULTS), then
// the pink Beyonder, each tried when the one before cannot load (a game's fallback that names a kit, `bull`, instead of
// a library character left the stand-in on screen: 18 December 2026).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  builds: [],
  fail: false,
  loaded: [],
  missing: new Set(),
}));

vi.mock('../../../template/src/avatar-kit.ts', () => ({
  AVATAR_FORMAT: 1,
  AvatarKit: {
    load: vi.fn(async () => ({
      build: vi.fn(async (spec) => {
        h.builds.push(spec);
        if (h.fail) throw new Error('no such bull');
        return { root: { name: 'kit-root' }, bones: new Map([['mixamorigHips', { name: 'hips' }]]), moveSet: 'bull', clips: async () => ({}) };
      }),
    })),
  },
}));
vi.mock('../../../template/src/beyondplay-characters.ts', () => ({
  loadCharacter: vi.fn(async (id) => {
    h.loaded.push(id);
    if (h.missing.has(id) || h.missing.has('*')) throw new Error(`library: no character ${id}`);
    return { id, root: { name: id }, bones: {}, meta: { character: id } };
  }),
  clipsFor: vi.fn(async () => ({})),
  openLibrary: vi.fn(async () => ({ characters: new Map() })),
}));
vi.mock('../../../template/src/beyondplay-platform.ts', () => ({ onAvatarChange: vi.fn(), request: vi.fn() }));

const { DEFAULT_AVATAR, KIT_DEFAULTS, isCollectible, loadAvatar, loadPlayerAvatar } = await import('../../../template/src/beyondplay-avatar.ts');
const { request } = await import('../../../template/src/beyondplay-platform.ts');

const TRAITS = { Fur: 'Brown', Eyes: 'Heart', Horns: 'Gold Cap' };
const answer = (avatarKit) => ({ kit: 'bull', id: 'bull-01', look: { preset: 'bull-01' }, source: 'own', model: null, avatarKit });

beforeEach(() => {
  h.builds = [];
  h.fail = false;
  h.loaded = [];
  h.missing = new Set();
  // No host: the ask is refused at once.
  vi.mocked(request).mockRejectedValue(new Error('no host'));
});

describe('loadAvatar and a holder\'s own bull', () => {
  it('builds the bull as minted, from its traits, with the bull\'s moves', async () => {
    const loaded = await loadAvatar(answer({ collection: 'cobi', traits: TRAITS, wear: ['bag-01', 7] }));
    expect(h.builds).toEqual([{ collection: 'cobi', traits: TRAITS, wear: ['bag-01'] }]);
    expect(loaded.character.meta).toEqual({ avatarKit: true, collection: 'cobi' });
    expect(loaded.character.id).toBe('cobi/collectible');
    expect(loaded.moves).toBe('bull');
    expect(loaded.kitAvatar).toBeDefined();
    expect(h.loaded).toEqual([]);
  });

  it('drops empty or non-text traits, and shows the platform bull when none are left', async () => {
    await loadAvatar(answer({ collection: 'cobi', traits: { ...TRAITS, Mouth: '', Clothes: 3 } }));
    expect(h.builds[0].traits).toEqual(TRAITS);
    const loaded = await loadAvatar(answer({ collection: 'cobi', traits: { Mouth: '' } }));
    expect(h.builds).toHaveLength(1);
    expect(h.loaded).toEqual(['bull-01']);
    expect(loaded.kitAvatar).toBeUndefined();
  });

  it('shows the platform bull for a collection the avatar kit does not build, and when the build fails', async () => {
    await loadAvatar(answer({ collection: 'barbearians', traits: TRAITS }));
    expect(h.builds).toEqual([]);
    h.fail = true;
    await loadAvatar(answer({ collection: 'cobi', traits: TRAITS }));
    expect(h.loaded).toEqual(['bull-01', 'bull-01']);
  });

  it('still builds a platform look by body and look', async () => {
    const loaded = await loadAvatar(answer({ body: 'bull', look: 'bull-03' }));
    expect(h.builds).toEqual([{ body: 'bull', look: 'bull-03' }]);
    expect(loaded.character.meta).toEqual({ avatarKit: true, body: 'bull', look: 'bull-03' });
  });

  it('tells a collectible from a platform look', () => {
    expect(isCollectible({ collection: 'cobi', traits: TRAITS })).toBe(true);
    expect(isCollectible({ body: 'bull', look: 'bull-01' })).toBe(false);
    expect(isCollectible(undefined)).toBe(false);
  });
});

describe('loadPlayerAvatar with no host', () => {
  const BROKEN = { kit: 'bull', id: 'bull', source: 'default', look: { preset: 'default' }, model: null };

  it("shows the kit's own default when the game's fallback names a kit instead of a character", async () => {
    h.missing = new Set(['bull']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const loaded = await loadPlayerAvatar({ kit: 'bull', fallback: BROKEN });
    expect(h.loaded).toEqual(['bull']);
    expect(h.builds).toEqual([{ body: 'bull', look: 'bull-01' }]);
    expect(loaded.avatar).toBe(KIT_DEFAULTS.bull);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/bull could not load .*showing bull-01/));
    warn.mockRestore();
  });

  it("shows the kit's free default when the game names no fallback: Street Teddy for a bear, not the pink Beyonder", async () => {
    const loaded = await loadPlayerAvatar({ kit: 'bear' });
    expect(loaded.avatar).toBe(KIT_DEFAULTS.bear);
    expect(h.builds).toEqual([{ body: 'bear', look: 'street-teddy' }]);
  });

  it("shows the avatar kit's pink Beyonder for a game that asks for no kit (the starters' LOCAL), and every kit default is its free look", async () => {
    const loaded = await loadPlayerAvatar();
    expect(loaded.avatar).toBe(KIT_DEFAULTS.beyonder);
    expect(h.builds).toEqual([{ body: 'beyonder-f', look: 'pink' }]);
    // the library's pink Beyonder, last, where the avatar kit cannot build
    h.fail = true;
    h.missing = new Set();
    expect((await loadPlayerAvatar()).character.id).toBe('beyonder-pink');
    expect(KIT_DEFAULTS.beyonder).toMatchObject(DEFAULT_AVATAR);
    expect(Object.fromEntries(Object.entries(KIT_DEFAULTS).map(([k, a]) => [k, [a.id, a.avatarKit]]))).toEqual({
      beyonder: ['beyonder-pink', { body: 'beyonder-f', look: 'pink' }],
      bull: ['bull-01', { body: 'bull', look: 'bull-01' }],
      bear: ['bear-street-teddy', { body: 'bear', look: 'street-teddy' }],
      ape: ['ape-01', { body: 'ape', look: 'ape-01' }],
    });
  });

  it("falls to the kit default's library character when the avatar kit cannot build, and rejects only when nothing loads", async () => {
    h.missing = new Set(['bull']);
    h.fail = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const loaded = await loadPlayerAvatar({ kit: 'bull', fallback: BROKEN });
    expect(loaded.character.id).toBe('bull-01');
    h.missing = new Set(['*']);
    await expect(loadPlayerAvatar({ kit: 'bull', fallback: BROKEN })).rejects.toThrow(/no character/);
    warn.mockRestore();
  });
});
