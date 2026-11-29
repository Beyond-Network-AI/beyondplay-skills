// The template's shop window (template/src/beyondplay-avatar.ts loadLooks, unlockLook; template/src/beyondplay-platform.ts
// lookCards, askLookUnlock): the looks a player may wear and may still unlock, read from the host's player.avatar
// { looks: true }, and an unlock that asks again while the platform's sheet is open.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ answers: [], asked: [] }));

vi.mock('../../../template/src/avatar-kit.ts', () => ({ AVATAR_FORMAT: 1, AvatarKit: { load: vi.fn() } }));
vi.mock('../../../template/src/beyondplay-characters.ts', () => ({ loadCharacter: vi.fn(), clipsFor: vi.fn(), openLibrary: vi.fn() }));
vi.mock('../../../template/src/crowd-copy.ts', () => ({ crowdCopyOf: vi.fn() }));

// The bridge the host injects: every request is recorded and answered from h.answers in order.
globalThis.window = {
  BeyondPlay: {
    request: vi.fn(async (name, params) => {
      h.asked.push({ name, params });
      const next = h.answers.shift();
      if (next instanceof Error) throw next;
      return next;
    }),
  },
};

const { loadLooks, unlockLook } = await import('../../../template/src/beyondplay-avatar.ts');

const avatar = (preset) => ({ kit: 'ape', id: `ape/${preset}`, look: { preset }, source: 'own', model: null });
const card = (preset, price) => ({ kit: 'ape', preset, name: `Beyond Apes, look ${preset}`, picture: `https://app.beyondplay.xyz/${preset}.webp`, avatar: avatar(preset), ...(price ? { price } : {}) });
const cancelled = () => Object.assign(new Error('closed'), { code: 'cancelled' });

beforeEach(() => {
  h.answers = [];
  h.asked = [];
});

describe('loadLooks', () => {
  it('asks player.avatar for the looks with the catalogue format, and keeps only well-formed cards', async () => {
    h.answers.push({ owned: [card('ape-01'), { kit: 'ape' }], locked: [card('ape-13', 500), null] });
    const looks = await loadLooks({ kit: 'ape' });
    expect(h.asked).toEqual([{ name: 'player.avatar', params: { looks: true, kit: 'ape', format: 1 } }]);
    expect(looks.owned.map((c) => c.preset)).toEqual(['ape-01']);
    expect(looks.locked.map((c) => [c.preset, c.price])).toEqual([['ape-13', 500]]);
  });

  it('is null signed out, from a host that answers something else, and when the host refuses', async () => {
    h.answers.push(null);
    expect(await loadLooks()).toBeNull();
    h.answers.push({ kit: 'ape', id: 'ape-01' });
    expect(await loadLooks()).toBeNull();
    h.answers.push(Object.assign(new Error('denied'), { code: 'denied' }));
    expect(await loadLooks()).toBeNull();
  });
});

describe('unlockLook', () => {
  it('asks the platform to unlock the look in its sheet, again while the sheet is open, until the player has it', async () => {
    h.answers.push({ outcome: 'pending' }, { outcome: 'pending' }, { outcome: 'unlocked' });
    expect(await unlockLook(card('ape-13', 500))).toEqual({ outcome: 'unlocked' });
    expect(h.asked).toHaveLength(3);
    expect(h.asked[0]).toEqual({ name: 'player.avatar', params: { unlock: { kit: 'ape', preset: 'ape-13' }, wait: true } });
  });

  it('answers a look the player owns already, and sends only the look, never the rest of the card', async () => {
    h.answers.push({ outcome: 'owned' });
    expect(await unlockLook(card('ape-13', 500))).toEqual({ outcome: 'owned' });
    expect(Object.keys(h.asked[0].params.unlock)).toEqual(['kit', 'preset']);
  });

  it('rejects with cancelled when the player closes the sheet, and unavailable for any other answer', async () => {
    h.answers.push(cancelled());
    await expect(unlockLook(card('ape-13', 500))).rejects.toMatchObject({ code: 'cancelled' });
    h.answers.push({ outcome: 'bought' });
    await expect(unlockLook(card('ape-13', 500))).rejects.toMatchObject({ code: 'unavailable' });
    h.answers.push(null);
    await expect(unlockLook(card('ape-13', 500))).rejects.toMatchObject({ code: 'unavailable' });
  });
});
