import {
  KillUIAnimsWithin,
  LobbyScreen,
  Profile,
  widgetStyles,
  type CharacterTunings,
  type FrontEnd,
  type LobbyCallback,
  type PopupDialogScreen,
} from '@dontstarve-web/widget';
import { CHARACTERS } from '@dontstarve-web/prefab/characters';
import { INVENTORY_ITEM_DISPLAY_SPECS } from './inventory-items';

/** TUNING.<CHARACTER>_HEALTH, _HUNGER, _SANITY and GAMEMODE_STARTING_ITEMS.DEFAULT, with each item's image. */
const tuning: CharacterTunings = Object.fromEntries(
  Object.entries(CHARACTERS).map(([id, character]) => [
    id,
    {
      ...character.stats,
      starting_items: ('startingItems' in character ? character.startingItems : []).map(item => {
        const { icon, atlas } = INVENTORY_ITEM_DISPLAY_SPECS[item];
        return { item, atlas: atlas ?? 'images/inventoryimages.xml', image: icon };
      }),
    },
  ]),
);

/** An open lobby screen, and how to pop it. */
export interface OpenLobbyScreen {
  readonly screen: LobbyScreen;
  /** TheFrontEnd:PopScreen(screen); popping a popped screen does nothing. */
  close(): void;
}

/**
 * mainfunctions.lua's `TheFrontEnd:PushScreen(LobbyScreen(Profile, OnUserPickedCharacter, false))`: mounts the lobby
 * over the world, in its own shadow root, with the UI scaled to the window as the front end's 1280x720 layout. The host
 * updates the screen every frame through `screen.OnUpdate`. The dialogs the lobby pushes go above it in the same root.
 */
export function openLobbyScreen(cb: LobbyCallback): OpenLobbyScreen {
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = widgetStyles;
  const listeners = new AbortController();
  /** TheFrontEnd's screens above the lobby, the top one last. */
  const dialogs: PopupDialogScreen[] = [];
  const frontend: FrontEnd = {
    PushScreen(dialog) {
      dialogs.push(dialog);
      root.append(dialog.element);
    },
    PopScreen(dialog) {
      const index = dialog === undefined ? dialogs.length - 1 : dialogs.indexOf(dialog);
      if (index >= 0) {
        dialogs.splice(index, 1)[0].element.remove();
      }
    },
  };
  const screen = new LobbyScreen(Profile, cb, tuning, frontend);
  screen.element.setAttribute('role', 'dialog');
  screen.element.setAttribute('aria-label', '选择角色');
  const resize = (): void => {
    // The lobby and its dialogs inherit the scale from the host.
    host.style.setProperty('--ui-scale', String(Math.min(window.innerWidth / 1280, window.innerHeight / 720)));
  };
  window.addEventListener('resize', resize, { signal: listeners.signal });
  resize();
  // The top screen takes the control: LobbyScreen:OnControl goes back on CONTROL_CANCEL.
  window.addEventListener(
    'keydown',
    event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        const dialog = dialogs.at(-1);
        if (dialog) {
          dialog.OnControl('cancel', false);
        } else {
          screen.OnControlCancel();
        }
      }
    },
    { signal: listeners.signal },
  );
  root.append(style, screen.element);
  document.body.append(host);
  screen.OnBecomeActive();
  let open = true;
  return {
    screen,
    close() {
      if (!open) {
        return;
      }
      open = false;
      listeners.abort();
      for (const dialog of dialogs.splice(0)) {
        dialog.element.remove();
      }
      KillUIAnimsWithin(screen.element);
      screen.OnDestroy();
      host.remove();
    },
  };
}
