import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POPUPS } from '../../componets/src/popupmanager';
import { PlayerProfile } from '../src/playerprofile';
import { GetPortraitNameForItem } from '../src/skinsutils';
import { SetUIAnimRoot, UpdateUIAnims } from '../src/uianim';
import { GridWardrobePopupScreen, type WardrobeFrontEnd, type WardrobeOwner } from '../src/wardrobepopupgridloadout';
import { ElementStub } from './elementStub';

vi.mock('../src/scrollbar', () => ({ createScrollbar: () => ({ refresh: vi.fn(), dispose: vi.fn() }) }));
vi.mock('@dontstarve-web/animation/atlasImage', () => ({
  createAtlasImage: () => document.createElement('span'),
  getAtlasImage: () => new Promise(() => {}),
  hasImageAtlas: (path: string) => path === 'bigportraits/wortox_none.xml' || path.startsWith('images/names_gold'),
}));
// The display draws the AnimStates the widgets declare; these tests read the declarations.
vi.mock('@dontstarve-web/display/uiDisplay', () => ({
  UiDisplay: class {
    update(): void {}
    dispose(): void {}
  },
}));

beforeEach(() => {
  vi.stubGlobal('document', { createElement: (tag: string) => new ElementStub(tag) });
  SetUIAnimRoot('anim');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function openWardrobe(storage: Storage) {
  const owner: WardrobeOwner = {
    prefab: 'wortox',
    AnimState: { GetBuild: () => 'wortox_none' },
    PushEvent: vi.fn(),
  };
  const frontend: WardrobeFrontEnd = {
    PopScreen: vi.fn(screen => screen.OnDestroy()),
    SetAutopaused: vi.fn(),
    PushScreenHOffset: vi.fn(),
  };
  const profile = new PlayerProfile(storage);
  profile.SetSkinsForCharacter('wortox', { base: 'wortox_none', body: 'body_default1' });
  const screen = new GridWardrobePopupScreen(
    owner,
    profile,
    { base_skin: 'wortox_none', body_skin: '', hand_skin: '', legs_skin: '', feet_skin: '' },
    frontend,
  );
  return { owner, frontend, profile, screen };
}

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
  } as Storage;
}

function click(element: HTMLElement): void {
  element.dispatchEvent(new Event('click'));
}

it('dresses the puppet in a clicked item and sets it on the player when SET is pressed', () => {
  const { owner, frontend, profile, screen } = openWardrobe(memoryStorage());
  expect(frontend.SetAutopaused).toHaveBeenCalledWith(true);
  const loadout = screen.loadout;
  // SetDefaultMenuOption shows the base skins; the body button shows the body items.
  expect(loadout.explorer_panels!.base!.element.hidden).toBe(false);
  click(loadout.button_body!.element);
  const body = loadout.explorer_panels!.body!;
  expect(body.element.hidden).toBe(false);
  expect(loadout.explorer_panels!.base!.element.hidden).toBe(true);

  // The survivor filter is off, so every body item is listed, the defaults first.
  const items = body.picker.scroll_list!.items.map(item => item.item_key);
  expect(items[0]).toBe('body_default1');
  const widget = body.picker.GetListWidgets()[1];
  const item_key = widget.data.item_key!;
  click(widget.element);
  expect(loadout.selected_skins.body).toBe(item_key);
  // The puppet wears the item: its torso is drawn from the item's build.
  const archives = [...loadout.puppet!.animstate.json.value.overrides.values()].flatMap(o =>
    o.sources.map(source => source.archive),
  );
  expect(archives).toContain(`dynamic/${item_key}.zip`);
  // Opening queued the base change emote; it plays once its delay has passed.
  loadout.OnUpdate(0.6);
  expect(loadout.puppet!.animstate.IsCurrentAnimation('emote_hat')).toBe(true);
  UpdateUIAnims(0.1);

  // SET closes the popup with the chosen clothes; the player's previous defaults are put back in the profile.
  click(screen.menu.items[1].element);
  expect(owner.PushEvent).toHaveBeenCalledWith('ms_closepopup', {
    popup: POPUPS.WARDROBE,
    args: ['wortox_none', item_key, '', '', ''],
  });
  expect(frontend.PopScreen).toHaveBeenCalledWith(screen);
  expect(frontend.SetAutopaused).toHaveBeenLastCalledWith(false);
  expect(profile.GetSkinsForCharacter('wortox')).toEqual({ base: 'wortox_none', body: 'body_default1' });
});

it('cancel closes with the clothes the player wore', () => {
  const { owner, screen } = openWardrobe(memoryStorage());
  click(screen.loadout.button_body!.element);
  click(screen.loadout.explorer_panels!.body!.picker.GetListWidgets()[2].element);
  click(screen.menu.items[0].element);
  expect(owner.PushEvent).toHaveBeenCalledWith('ms_closepopup', {
    popup: POPUPS.WARDROBE,
    args: ['wortox_none', '', '', '', ''],
  });
});

it('names the big portrait a skin shows', () => {
  expect(GetPortraitNameForItem('wortox_none')).toBe('wortox_none');
  expect(GetPortraitNameForItem('wortox_ancient')).toBe('wortox_ancient');
  // A skin's variants and some skins of another character share one portrait.
  expect(GetPortraitNameForItem('wortox_noeyeddeer_p')).toBe('wortox_noeyeddeer');
  expect(GetPortraitNameForItem('wortox_hazard')).toBe('wilson_hazard');
});
