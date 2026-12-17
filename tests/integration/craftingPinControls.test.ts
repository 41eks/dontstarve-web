import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

it('routes numbered pins outside text input, releases a held controller action on interruption and disposes both', async () => {
  const target = new EventTarget();
  const pad = { mapping: 'standard', connected: true, buttons: [{ pressed: false }], axes: [0, 0, 0, 0] };
  const hasFocus = vi.fn(() => true);
  vi.stubGlobal('window', target);
  vi.stubGlobal('document', { hasFocus });
  vi.stubGlobal('navigator', { getGamepads: () => [null, pad] });
  class Element extends EventTarget {}
  class Input extends Element {}
  vi.stubGlobal('HTMLElement', Element);
  vi.stubGlobal('HTMLInputElement', Input);
  vi.stubGlobal('HTMLTextAreaElement', class extends Element {});
  const { input, bindPinControls } = await import('../../src/InputManager');
  const crafting = { SelectPin: vi.fn(), OnPinControl: vi.fn(), cancelPinInput: vi.fn() };
  const stop = vi.fn();
  const register = vi.fn((_update: () => void) => stop);
  const enabled = vi.fn(() => true);
  const dispose = bindPinControls(crafting, register, enabled);
  const poll = register.mock.calls[0][0];
  function pressKey(editing = false) {
    class Key extends Event {
      code = 'Digit9';
      shiftKey = true;
      override composedPath() {
        return editing ? [new Input(), target] : [target];
      }
    }
    return target.dispatchEvent(new Key('keydown', { cancelable: true }));
  }
  expect(pressKey(true)).toBe(true);
  enabled.mockReturnValue(false);
  expect(pressKey()).toBe(true);
  enabled.mockReturnValue(true);
  expect(pressKey()).toBe(false);
  expect(crafting.SelectPin.mock.calls).toEqual([[9]]);

  pad.buttons[0].pressed = true;
  poll();
  poll();
  hasFocus.mockReturnValue(false);
  poll();
  pad.buttons[0].pressed = false;
  hasFocus.mockReturnValue(true);
  poll();
  expect(crafting.OnPinControl.mock.calls).toEqual([['ACCEPT', true]]);
  expect(crafting.cancelPinInput).toHaveBeenCalledOnce();
  dispose();
  expect(stop).toHaveBeenCalledOnce();
  expect(pressKey()).toBe(true);
  target.dispatchEvent(new Event('gamepadconnected'));
  expect(register).toHaveBeenCalledOnce();
  input.dispose();
});
