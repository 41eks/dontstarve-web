import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CharacterButton, CharacterSelect } from '../src/characterselect';
import type { CharacterTunings } from '../src/characterutil';
import type { LoadoutSelect } from '../src/loadoutselect';
import { LobbyScreen } from '../src/lobbyscreen';
import { PlayerProfile } from '../src/playerprofile';
import type { FrontEnd, PopupDialogScreen } from '../src/popupdialog';
import type { ImageButton } from '../src/imagebutton';
import { SetUIAnimRoot } from '../src/uianim';
import { ElementStub } from './elementStub';

vi.mock('../src/scrollbar', () => ({ createScrollbar: () => ({ refresh: vi.fn(), dispose: vi.fn() }) }));
vi.mock('@dontstarve-web/animation/atlasImage', () => ({
  createAtlasImage: () => document.createElement('span'),
  getAtlasImage: () => new Promise(() => {}),
  hasImageAtlas: (path: string) => path.startsWith('bigportraits/') || path.startsWith('images/names_gold'),
}));
// The display draws the AnimStates the widgets declare; these tests read the declarations.
vi.mock('@dontstarve-web/display/uiDisplay', () => ({
  UiDisplay: class {
    update(): void {}
    dispose(): void {}
  },
}));

const tuning: CharacterTunings = {
  wilson: { health: 150, hunger: 150, sanity: 200, starting_items: [] },
  wortox: {
    health: 200,
    hunger: 175,
    sanity: 150,
    starting_items: [{ item: 'wortox_soul', atlas: 'images/inventoryimages.xml', image: 'wortox_soul.tex' }],
  },
};

/** TheFrontEnd's screens above the lobby, the top one last. */
function frontend(): FrontEnd & { readonly screens: PopupDialogScreen[] } {
  const screens: PopupDialogScreen[] = [];
  return {
    screens,
    PushScreen: screen => void screens.push(screen),
    PopScreen: screen => void screens.splice(screen === undefined ? -1 : screens.indexOf(screen), 1),
  };
}

function storage(): Storage {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  } as Storage;
}

beforeEach(() => {
  vi.stubGlobal('document', { createElement: (tag: string) => new ElementStub(tag) });
  SetUIAnimRoot('anim');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The grid button labelled with a character's name. */
function face(lobby: LobbyScreen, name: string): ElementStub {
  const walk = (el: ElementStub): ElementStub | undefined => {
    if (el.getAttribute('aria-label') === name && !el.hidden) {
      return el;
    }
    for (const child of el.children) {
      const found = walk(child);
      if (found) {
        return found;
      }
    }
    return undefined;
  };
  return walk(lobby.element as unknown as ElementStub)!;
}

const characters = (lobby: LobbyScreen) =>
  (lobby.panel as unknown as { character_scroll_list: CharacterSelect }).character_scroll_list;
const loadout = (lobby: LobbyScreen) => (lobby.panel as unknown as { loadout: LoadoutSelect }).loadout;

it('picks a character, dresses it on the loadout panel and starts in its clothes', () => {
  const profile = new PlayerProfile(storage());
  profile.SetSkinsForCharacter('wortox', { base: 'wortox_survivor', body: 'body_buttons_blue_sky' });
  const cb = vi.fn();
  const lobby = new LobbyScreen(profile, cb, tuning, frontend());
  // The first panel shows on the next update, with Wilson focused.
  expect(lobby.panel!.element.hidden).toBe(true);
  lobby.OnUpdate(0);
  expect(lobby.panel!.element.hidden).toBe(false);
  expect(lobby.panel_title.GetString()).toBe('选择冒险家');
  expect(lobby.back_button.element.hidden).toBe(true);
  expect(characters(lobby).GetCharacter()).toBe('wilson');

  // Clicking a character goes on to its loadout.
  const wortox = face(lobby, '沃拓克斯');
  wortox.dispatchEvent(new Event('pointerenter'));
  expect(characters(lobby).GetCharacter()).toBe('wortox');
  wortox.dispatchEvent(new Event('click'));
  lobby.OnUpdate(0);
  expect(lobby.panel_title.GetString()).toBe('衣柜');
  expect(lobby.back_button.element.hidden).toBe(false);
  expect(loadout(lobby).currentcharacter).toBe('wortox');
  expect(loadout(lobby).selected_skins).toEqual({ base: 'wortox_survivor', body: 'body_buttons_blue_sky' });

  // Cancel goes back to the characters, with Wortox focused again.
  expect(lobby.OnControlCancel()).toBe(true);
  lobby.OnUpdate(0);
  expect(lobby.panel_title.GetString()).toBe('选择冒险家');
  expect(characters(lobby).GetCharacter()).toBe('wortox');

  lobby.next_button.onclick!();
  lobby.OnUpdate(0);
  lobby.next_button.onclick!();
  expect(cb.mock.calls).toEqual([
    ['wortox', 'wortox_survivor', 'body_buttons_blue_sky', undefined, undefined, undefined],
  ]);
  lobby.OnDestroy();
});

it('starts a random character in one of its base skins without saving a loadout', () => {
  const profile = new PlayerProfile(storage());
  const cb = vi.fn();
  const saved = profile.GetSkinsForCharacter('wortox');
  const lobby = new LobbyScreen(profile, cb, tuning, frontend());
  lobby.OnUpdate(0);
  face(lobby, '随机').dispatchEvent(new Event('pointerenter'));
  lobby.next_button.onclick!();
  lobby.OnUpdate(0);
  expect(loadout(lobby).currentcharacter).toBe('random');
  vi.spyOn(Math, 'random').mockReturnValue(0.99);
  lobby.next_button.onclick!();
  const [char, base] = cb.mock.calls[0];
  expect(char).toBe('wortox');
  expect(profile.GetSkinsForPrefab('wortox')).toContain(base);
  expect(profile.GetSkinsForCharacter('wortox')).toEqual(saved);
  lobby.OnDestroy();
});

it('animates every character head in its default build, locks those without a player and holds random still', () => {
  const lobby = new LobbyScreen(new PlayerProfile(storage()), vi.fn(), tuning, frontend());
  lobby.OnUpdate(0);
  const buttons = lobbyButtons(lobby);
  expect(buttons.map(button => button.herocharacter)).toEqual([
    'wilson',
    'willow',
    'wolfgang',
    'wendy',
    'wx78',
    'wickerbottom',
    'woodie',
    'wes',
    'waxwell',
    'wathgrithr',
    'webber',
    'winona',
    'warly',
    'wortox',
    'wormwood',
    'wurt',
    'walter',
    'wanda',
    'random',
  ]);
  const head = (hero: string) => {
    const button = buttons.find(b => b.herocharacter === hero)!;
    const { art, paused, look } = button.head_animstate;
    return [art.value.bank, art.value.build, paused, button.lock_img.element.hidden, look.value.tint];
  };
  expect(head('wilson')).toEqual(['wilson', 'dynamic/wilson.zip', false, true, [1, 1, 1]]);
  expect(head('wortox')).toEqual(['wilson', 'dynamic/wortox.zip', false, true, [1, 1, 1]]);
  expect(head('willow')).toEqual(['wilson', 'dynamic/willow.zip', false, false, [0.5, 0.5, 0.5]]);
  expect(head('random')).toEqual(['wilson', 'dynamic/random.zip', true, true, [1, 1, 1]]);
  lobby.OnDestroy();
});

it('tells the player on the loadout panel that they do not own the character, and does not start it', () => {
  const cb = vi.fn();
  const front = frontend();
  const lobby = new LobbyScreen(new PlayerProfile(storage()), cb, tuning, front);
  lobby.OnUpdate(0);
  const willow = face(lobby, '薇洛');
  willow.dispatchEvent(new Event('pointerenter'));
  willow.dispatchEvent(new Event('click'));
  lobby.OnUpdate(0);
  expect(loadout(lobby).currentcharacter).toBe('willow');
  // The dialog waits a frame after the panel shows.
  expect(front.screens).toHaveLength(0);
  lobby.OnUpdate(0);
  expect(front.screens).toHaveLength(1);
  const [popup] = front.screens;
  expect(popup.element.getAttribute('aria-label')).toBe('未拥有角色');
  expect(popup.dialog.body!.GetString()).toBe('你还没有解锁薇洛。\n你你需要连接到服务器来解锁这个人物。');
  // Its only button is not bound to cancel, so Esc leaves it open.
  expect(popup.OnControl('cancel', false)).toBe(false);
  expect(popup.dialog.actions!.items).toHaveLength(1);
  const ok = popup.dialog.actions!.items[0] as ImageButton;
  expect(ok.text.GetString()).toBe('好的');
  ok.onclick!();
  expect(front.screens).toHaveLength(0);
  lobby.next_button.onclick!();
  expect(front.screens).toHaveLength(1);
  expect(cb).not.toHaveBeenCalled();
  lobby.OnDestroy();
});

/** The character buttons of the grid's cells that hold a character. */
function lobbyButtons(lobby: LobbyScreen): CharacterButton[] {
  const cells = (characters(lobby) as unknown as { cells: Map<unknown, { face: CharacterButton; data?: string }> })
    .cells;
  return [...cells.values()].filter(cell => cell.data !== undefined).map(cell => cell.face);
}
