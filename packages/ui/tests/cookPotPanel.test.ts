import { createSignal } from '@dontstarve-web/signals';
import { buildingContainerDefinition } from '@dontstarve-web/prefab/containers';
import { afterEach, expect, it, vi } from 'vitest';
import type { SlotItem } from '../src/slot/slot-model';
import type { ContainerButtonRequestDetail } from '../src/cook-pot-panel';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('enables the cook button from the bound container slots and dispatches the active container ID', async () => {
  const button = new (class extends EventTarget {
    readonly style = { setProperty: vi.fn() };
    disabled = false;
    hidden = false;
    textContent = '';
  })();
  vi.stubGlobal(
    'HTMLElement',
    class extends EventTarget {
      readonly isConnected = true;
      readonly shadowRoot = { querySelector: () => button };
      attachShadow() {}
    },
  );
  vi.stubGlobal('document', { createElement: () => button });

  const { DstChestPanelElement } = await import('../src/chest-panel');
  const { DstCookPotPanelElement } = await import('../src/cook-pot-panel');
  vi.spyOn(DstChestPanelElement.prototype as unknown as { render(): void }, 'render').mockImplementation(() => {});
  const panel = new (class extends DstCookPotPanelElement {
    constructor() {
      super();
      this.buildPanel({ append() {} } as unknown as HTMLElement);
    }
  })();
  const containerId = 'world:cookpot:pot';
  const ingredient = { id: 'berries', name: '浆果', count: 1, maxStack: 40, icon: 'berries.tex' };
  const slots = Array.from({ length: 4 }, () => ({ entity: createSignal<SlotItem | null>(null) }));
  const request = vi.fn<(event: CustomEvent<ContainerButtonRequestDetail>) => void>();
  panel.addEventListener('game:container-button', request);

  panel.open({ containerId, slotCount: slots.length, button: buildingContainerDefinition('cookpot').button });
  panel.bindContainer(slots, item => item);
  expect(button.textContent).toBe('烹饪');
  for (const slot of slots.slice(0, 3)) {
    slot.entity.set(ingredient);
  }
  expect(button.disabled).toBe(true);
  button.dispatchEvent(new Event('click'));
  expect(request).not.toHaveBeenCalled();

  slots[3].entity.set(ingredient);
  expect(button.disabled).toBe(false);
  button.dispatchEvent(new Event('click'));
  expect(request).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ detail: { containerId } }));

  slots[0].entity.set(null);
  expect(button.disabled).toBe(true);
  panel.close();
  expect(button.hidden).toBe(true);
});
