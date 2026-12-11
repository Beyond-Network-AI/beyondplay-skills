// The template's onPlayerAvatarChange (template/src/beyondplay-avatar.ts): the latest look asked for wins. A look that
// finishes loading after a newer one was asked for is released and never passed on, so a game that swaps on it never
// shows an older look over a newer one; nothing is passed on once the game stops listening.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ change: null, pending: new Map(), released: [] }));

const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

vi.mock('../../../template/src/avatar-kit.ts', () => ({
  AVATAR_FORMAT: 1,
  AvatarKit: {
    load: vi.fn(async () => ({
      build: vi.fn(async (spec) => {
        const gate = h.pending.get(spec.look) ?? deferred();
        h.pending.set(spec.look, gate);
        await gate.promise;
        return { root: { name: spec.look }, bones: new Map(), moveSet: spec.body, clips: async () => ({}), release: () => h.released.push(spec.look) };
      }),
    })),
  },
}));
vi.mock('../../../template/src/beyondplay-characters.ts', () => ({ loadCharacter: vi.fn(), clipsFor: vi.fn(async () => ({})), openLibrary: vi.fn() }));
vi.mock('../../../template/src/beyondplay-platform.ts', () => ({
  onAvatarChange: vi.fn((cb) => { h.change = cb; return () => { h.change = null; }; }),
  request: vi.fn(),
}));

const { onPlayerAvatarChange } = await import('../../../template/src/beyondplay-avatar.ts');

const look = (name) => ({ kit: 'ape', id: 'ape', look: { preset: name }, source: 'own', model: null, avatarKit: { body: 'ape', look: name } });
const gate = (name) => { const g = h.pending.get(name) ?? deferred(); h.pending.set(name, g); return g; };
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => { h.change = null; h.pending = new Map(); h.released = []; });

describe('onPlayerAvatarChange: the latest look asked for wins', () => {
  it('drops and releases an older look that finishes after a newer one was asked for', async () => {
    const shown = [];
    onPlayerAvatarChange((next) => shown.push(next.character.id));
    h.change(look('slow'), {});
    h.change(look('fast'), {});
    gate('fast').resolve();
    await settle();
    gate('slow').resolve();
    await settle();
    expect(shown).toEqual(['ape/fast']);
    expect(h.released).toEqual(['slow']);
  });

  it('passes each look on in turn when each finishes before the next is asked for', async () => {
    const shown = [];
    onPlayerAvatarChange((next) => shown.push(next.character.id));
    h.change(look('one'), {});
    gate('one').resolve();
    await settle();
    h.change(look('two'), {});
    gate('two').resolve();
    await settle();
    expect(shown).toEqual(['ape/one', 'ape/two']);
    expect(h.released).toEqual([]);
  });

  it('passes nothing on once unsubscribed, and releases what was still loading', async () => {
    const shown = [];
    const stop = onPlayerAvatarChange((next) => shown.push(next.character.id));
    const change = h.change;
    change(look('late'), {});
    stop();
    gate('late').resolve();
    await settle();
    expect(shown).toEqual([]);
    expect(h.released).toEqual(['late']);
  });

  it('leaves a look in another kit to that kit, and a cleared look alone', async () => {
    const shown = [];
    onPlayerAvatarChange((next) => shown.push(next.character.id), { kit: 'bull' });
    h.change(look('ape-look'), { kit: 'ape' });
    h.change(null, {});
    gate('ape-look').resolve();
    await settle();
    expect(shown).toEqual([]);
    expect(h.pending.has('ape-look')).toBe(true); // asked for by no one: never built
  });
});
