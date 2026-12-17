import { createMemo, createSignal, readonlySignal } from '@dontstarve-web/signals';
import type { DstCraftingUiElement } from '@dontstarve-web/ui';
import type { PlayerController } from '@dontstarve-web/stategraphs';

const movementKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'] as const;
const supportedKeys = new Set<string>([...movementKeys, 'ShiftLeft', 'Space']);
const isKey = (code: string): code is Key => supportedKeys.has(code);

export class InputManager {
  private readonly keysState = createSignal<ReadonlySet<Key>>(new Set());
  readonly keys = readonlySignal(this.keysState);
  isPressed = (code: Key) => this.keys.get().has(code);
  readonly isManualMovement = createMemo(() => {
    const keys = this.keys.get();
    return movementKeys.some(key => keys.has(key));
  });
  readonly isActionInterrupting = createMemo(() => this.isManualMovement.get() || this.isPressed('Space'));
  private blocked = false;
  private disposed = false;
  private readonly target = window;

  constructor() {
    this.target.addEventListener('keydown', this.handleKeyDown);
    this.target.addEventListener('keyup', this.handleKeyUp);
    this.target.addEventListener('blur', this.clearKeys);
  }

  isBlocked(): boolean {
    return this.blocked;
  }

  setBlocked(blocked: boolean): void {
    if (this.disposed) {
      return;
    }
    this.blocked = blocked;
    this.clearKeys();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.target.removeEventListener('keydown', this.handleKeyDown);
    this.target.removeEventListener('keyup', this.handleKeyUp);
    this.target.removeEventListener('blur', this.clearKeys);
    this.clearKeys();
    this.isActionInterrupting.dispose();
    this.isManualMovement.dispose();
  }

  private readonly handleKeyDown = (event: KeyboardEvent) => {
    const key = event.code;
    if (this.blocked || !isKey(key) || event.composedPath().some(isTextInput)) {
      return;
    }
    const keys = this.keysState.value;
    if (keys.has(key)) {
      return;
    }
    this.keysState.set(new Set([...keys, key]));
  };

  private readonly handleKeyUp = (event: KeyboardEvent) => {
    const key = event.code;
    const keys = this.keysState.value;
    if (!isKey(key) || !keys.has(key)) {
      return;
    }
    const next = new Set(keys);
    next.delete(key);
    this.keysState.set(next);
  };

  private readonly clearKeys = () => {
    if (this.keysState.value.size) {
      this.keysState.set(new Set());
    }
  };
}

export const input = new InputManager();

/** Browser shortcut handling shares the same logical controls as pointer input. */
export function bindWorldKeys(target: Window, controller: Pick<PlayerController, 'OnControl'>): () => void {
  const keyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.composedPath().some(isTextInput)) {
      return;
    }
    const forceAttack = controller.OnControl('FORCE_ATTACK', event.ctrlKey);
    if (event.code === 'Escape' && !event.repeat) {
      controller.OnControl('CANCEL', true);
    } else if (event.code === 'KeyF') {
      if (forceAttack) {
        event.preventDefault();
      }
      if (!event.repeat) {
        controller.OnControl('ATTACK', true);
      }
    }
  };
  const keyUp = (event: KeyboardEvent): void => {
    controller.OnControl('FORCE_ATTACK', event.ctrlKey);
    if (event.code === 'KeyF') {
      controller.OnControl('ATTACK', false);
    }
  };
  const release = (): void => {
    controller.OnControl('ATTACK', false);
    controller.OnControl('FORCE_ATTACK', false);
  };
  target.addEventListener('keydown', keyDown);
  target.addEventListener('keyup', keyUp);
  target.addEventListener('blur', release);
  return () => {
    target.removeEventListener('keydown', keyDown);
    target.removeEventListener('keyup', keyUp);
    target.removeEventListener('blur', release);
    release();
  };
}

/** UI elements receive their own DOM events. Only an unconsumed canvas press goes to the world. */
export function bindWorldControls(
  canvas: HTMLCanvasElement,
  controller: Pick<PlayerController, 'OnControl'>,
): () => void {
  let primaryPointer: number | undefined;
  const releasePrimary = (): void => {
    if (primaryPointer !== undefined) {
      primaryPointer = undefined;
      controller.OnControl('PRIMARY', false);
    }
  };
  const pointerDown = (event: PointerEvent): void => {
    if (event.defaultPrevented || input.isBlocked() || (event.button !== 0 && event.button !== 2)) {
      return;
    }
    const { button, clientX, clientY, altKey } = event;
    if (controller.OnControl(button === 0 ? 'PRIMARY' : 'SECONDARY', true, { clientX, clientY, altKey })) {
      if (button === 0) {
        primaryPointer = event.pointerId;
      }
      event.preventDefault();
    }
  };
  const pointerEnd = (event: PointerEvent): void => {
    if (event.pointerId === primaryPointer) {
      releasePrimary();
    }
  };
  const pointerMove = (event: PointerEvent): void => {
    // A mouse can release the primary button while a secondary button is still down.
    if (event.pointerType === 'mouse' && (event.buttons & 1) === 0) {
      pointerEnd(event);
    }
  };
  const pointerOut = (event: PointerEvent): void => {
    if (event.relatedTarget === null && event.pointerType === 'mouse') {
      pointerEnd(event);
    }
  };
  canvas.addEventListener('pointerdown', pointerDown);
  window.addEventListener('pointerup', pointerEnd, true);
  window.addEventListener('pointercancel', pointerEnd, true);
  window.addEventListener('pointermove', pointerMove, true);
  window.addEventListener('pointerout', pointerOut, true);
  window.addEventListener('blur', releasePrimary);
  return () => {
    canvas.removeEventListener('pointerdown', pointerDown);
    window.removeEventListener('pointerup', pointerEnd, true);
    window.removeEventListener('pointercancel', pointerEnd, true);
    window.removeEventListener('pointermove', pointerMove, true);
    window.removeEventListener('pointerout', pointerOut, true);
    window.removeEventListener('blur', releasePrimary);
    releasePrimary();
  };
}

export type Key = 'KeyW' | 'KeyA' | 'KeyS' | 'KeyD' | 'ShiftLeft' | 'Space';

function isTextInput(target: EventTarget | null): boolean {
  return (
    typeof HTMLElement !== 'undefined' &&
    (target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLElement && target.isContentEditable))
  );
}

// playerhud.lua 1601-1615 and input.lua 301-315, 339-372. Use the standard Gamepad mapping
// for the classic control scheme. The web crafting modifier is Shift.
type PinInput = Pick<DstCraftingUiElement, 'OnPinControl' | 'SelectPin' | 'cancelPinInput'>;
type PinControl = Parameters<PinInput['OnPinControl']>[0];
const pinButtons: readonly [number, PinControl][] = [
  [6, 'OPEN_CRAFTING'],
  [0, 'ACCEPT'],
  [1, 'CANCEL'],
  [2, 'MENU_MISC_1'],
  [13, 'INV_ACTION_DOWN'],
  [14, 'INV_ACTION_LEFT'],
  [15, 'INV_ACTION_RIGHT'],
];

export function bindPinControls(
  crafting: PinInput,
  register: (update: () => void) => () => void,
  enabled: () => boolean,
): () => void {
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  window.addEventListener(
    'keydown',
    event => {
      if (
        !enabled() ||
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        !event.shiftKey ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.composedPath().some(isTextInput)
      ) {
        return;
      }
      const match = /^Digit([1-9])$/.exec(event.code);
      if (match) {
        event.preventDefault();
        crafting.SelectPin(Number(match[1]));
      }
    },
    options,
  );
  let stop: (() => void) | undefined;
  const pressed = new Set<PinControl>();
  const change = (control: PinControl, down: boolean) => {
    if (pressed.has(control) !== down) {
      if (down) {
        pressed.add(control);
      } else {
        pressed.delete(control);
      }
      crafting.OnPinControl(control, down);
    }
  };
  const getController = () => {
    // The browser may deny access to the Gamepad API in an embedded document.
    try {
      return navigator.getGamepads?.().find(p => p?.mapping === 'standard' && p.connected);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'SecurityError')) {
        throw error;
      }
      return undefined;
    }
  };
  const poll = () => {
    const pad = getController();
    if (!pad || !enabled() || !document.hasFocus()) {
      if (!pad || pressed.size) {
        crafting.cancelPinInput();
        pressed.clear();
      }
      if (!pad) {
        stop?.();
        stop = undefined;
      }
      return;
    }
    for (const [index, control] of pinButtons) {
      change(control, !!pad.buttons[index]?.pressed);
    }
    change('INVENTORY_UP', pad.axes[3] < -0.5);
    change('INVENTORY_DOWN', pad.axes[3] > 0.5);
    change('INVENTORY_LEFT', pad.axes[2] < -0.5);
    change('INVENTORY_RIGHT', pad.axes[2] > 0.5);
  };
  const start = () => {
    stop ??= register(poll);
  };
  window.addEventListener('gamepadconnected', start, options);
  if (getController()) {
    start();
  }
  return () => {
    listeners.abort();
    stop?.();
    crafting.cancelPinInput();
  };
}
