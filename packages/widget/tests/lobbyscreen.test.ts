import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { LobbyScreen } from '../src/lobbyscreen';
import { ElementStub } from './elementStub';
vi.mock('../src/scrollbar', () => ({ createScrollbar: () => ({ refresh: vi.fn(), dispose: vi.fn() }) }));
vi.mock('@dontstarve-web/animation/atlasImage', () => ({ createAtlasImage: () => document.createElement('span') }));
beforeEach(() => {
  vi.stubGlobal('document', { createElement: (tag: string) => new ElementStub(tag) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('previews, returns from loadout with focus, and commits only once after a failed handoff', () => {
  const start = vi.fn().mockImplementationOnce(() => {
    throw new Error('storage full');
  });
  const lobby = new LobbyScreen(
    ['wilson', 'wortox'].map(id => ({ id, name: id, title: id, description: '', survivability: '' })),
    start,
  );
  const root = lobby.element as unknown as ElementStub;
  const grid = root.querySelector('.widget-scroll-content')!;
  const next = root.querySelector('.character-next')!;
  const back = root.querySelector('.character-back')!;
  const face = grid.children[1].querySelector('button')!;
  face.dispatchEvent(new Event('pointerenter'));
  expect(lobby.character_scroll_list.GetCharacter().id).toBe('wortox');
  face.dispatchEvent(new Event('click'));
  expect(start).not.toHaveBeenCalled();
  back.dispatchEvent(new Event('click'));
  expect(ElementStub.active).toBe(face);
  grid.children[2].querySelector('button')!.dispatchEvent(new Event('click'));
  expect(lobby.character_scroll_list.GetCharacter().id).toBe('random');
  vi.spyOn(Math, 'random').mockReturnValue(0.9);
  next.dispatchEvent(new Event('click'));
  next.dispatchEvent(new Event('click'));
  next.dispatchEvent(new Event('click'));
  expect(start.mock.calls).toEqual([['wortox'], ['wortox']]);
  lobby.dispose();
});
