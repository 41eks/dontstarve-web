import { LobbyScreen, widgetStyles, type CharacterInfo } from '@dontstarve-web/widget';
import { INVENTORY_ITEM_DISPLAY_SPECS } from './inventory-items';
import { CHARACTERS, type CharacterId } from '@dontstarve-web/prefab/characters';

// STRINGS.CHARACTER_TITLES, CHARACTER_DESCRIPTIONS, CHARACTER_SURVIVABILITY.
const survivors: CharacterInfo<CharacterId>[] = [
  {
    id: 'wilson',
    name: '威尔逊',
    title: '绅士科学家',
    description: '*长出一把宏伟的胡子',
    survivability: '渺茫',
    stats: CHARACTERS.wilson.stats,
  },
  {
    id: 'wortox',
    name: '沃拓克斯',
    title: '噬魂者',
    description: '*是一位恶魔\n*可以跳跃时空\n*从食物获得较少的饱腹感',
    survivability: '严峻',
    stats: CHARACTERS.wortox.stats,
    startingItems: [...new Set(CHARACTERS.wortox.startingItems)].map(id => {
      const { icon, atlas } = INVENTORY_ITEM_DISPLAY_SPECS[id];
      return { icon, atlas: atlas ?? 'images/inventoryimages.xml' };
    }),
  },
];

export function openCharacterSelection(startGame: (prefab: CharacterId) => void) {
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent =
    widgetStyles +
    `
    dialog{background:#11100e;width:100%;height:100%;max-width:none;max-height:none;padding:0;border:0;overflow:hidden}
    dialog::backdrop{background:#11100e}`;
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-label', '选择角色');
  const lobby = new LobbyScreen(survivors, startGame);
  const listeners = new AbortController();
  const { signal } = listeners;
  dialog.addEventListener(
    'cancel',
    event => {
      event.preventDefault();
      lobby.ToNextPanel(-1);
    },
    { signal },
  );
  const resize = () => lobby.SetScale(Math.min(window.innerWidth / 1080, window.innerHeight / 700));
  window.addEventListener('resize', resize, { signal });
  resize();
  dialog.append(lobby.element);
  root.append(style, dialog);
  document.body.append(host);
  dialog.showModal();
  lobby.character_scroll_list.RefocusCharacter('wilson');
  return () => {
    listeners.abort();
    lobby.dispose();
    dialog.close();
    host.remove();
  };
}
