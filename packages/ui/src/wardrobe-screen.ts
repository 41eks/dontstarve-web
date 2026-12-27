import {
  GridWardrobePopupScreen,
  Profile,
  widgetStyles,
  type WardrobeClientTable,
  type WardrobeOwner,
} from '@dontstarve-web/widget';

/** What the open wardrobe needs from the game: the pause and the camera's screen offset. */
export interface WardrobeScreenHost {
  SetAutopaused(autopause: boolean): void;
  PushScreenHOffset(screen: GridWardrobePopupScreen, offset: number): void;
  /** The screen was popped and destroyed. */
  onClosed(): void;
}

/** An open wardrobe screen, and how to pop it. */
export interface OpenWardrobeScreen {
  readonly screen: GridWardrobePopupScreen;
  /** TheFrontEnd:PopScreen(screen); popping a popped screen does nothing. */
  close(): void;
}

/**
 * playerhud.lua OpenWardrobeScreen's OpenScreenUnderPause: mounts GridWardrobePopupScreen over the world, in its own
 * shadow root, with the UI scaled to the window as the front end's 1280x720 layout.
 */
export function openWardrobeScreen(
  owner: WardrobeOwner,
  client_table: WardrobeClientTable | undefined,
  host: WardrobeScreenHost,
): OpenWardrobeScreen {
  const element = document.createElement('div');
  const root = element.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = widgetStyles;
  const listeners = new AbortController();
  let open = true;
  const close = (): void => {
    if (!open) {
      return;
    }
    open = false;
    listeners.abort();
    screen.OnDestroy();
    element.remove();
    host.onClosed();
  };
  const screen = new GridWardrobePopupScreen(owner, Profile, client_table, {
    PopScreen: close,
    SetAutopaused: autopause => host.SetAutopaused(autopause),
    PushScreenHOffset: (popup, offset) => host.PushScreenHOffset(popup, offset),
  });
  screen.element.setAttribute('role', 'dialog');
  screen.element.setAttribute('aria-label', '衣柜');
  const resize = (): void => {
    screen.element.style.setProperty(
      '--ui-scale',
      String(Math.min(window.innerWidth / 1280, window.innerHeight / 720)),
    );
  };
  window.addEventListener('resize', resize, { signal: listeners.signal });
  resize();
  // wardrobepopupgridloadout.lua OnControl: CONTROL_CANCEL cancels.
  window.addEventListener(
    'keydown',
    event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        screen.OnControlCancel();
      }
    },
    { signal: listeners.signal },
  );
  root.append(style, screen.element);
  document.body.append(element);
  return { screen, close };
}
