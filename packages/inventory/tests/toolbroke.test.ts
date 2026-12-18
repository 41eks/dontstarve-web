import { expect, it, vi } from 'vitest';
import { playerEntity } from './playerEntity';
import { inventorySlotAddress } from '../src';
import { Tool } from '../../componets/src/tool';
import { fns_OnItemRanOut } from '../../prefab/src/player_common';
import { inventorySlot, testInventoryStore } from './testItems';

const specs = { bugnet: { name: '捕虫网', icon: 'bugnet.tex', maxStack: 1 } };

it('pushes toolbroke to the player once, before the depleted tool is removed', () => {
  const inventory = testInventoryStore(
    [
      {
        address: inventorySlotAddress(0),
        slot: inventorySlot({ itemId: 'bugnet', count: 1 }, specs),
      },
    ],
    specs,
  );
  const events: [string, unknown][] = [];
  const player = playerEntity();
  player.ListenForEvent('toolbroke', (_inst, data) => {
    events.push(['toolbroke', data]);
  });
  inventory.bindActor(player);
  try {
    const net = inventory.getEntity(inventorySlotAddress(0))!;
    net.components.finiteuses.setMaxUses(2);
    net.components.tool = net.component('tool', () => new Tool(net));
    expect(net.components.finiteuses.use()).toBe(true);
    expect(events).toEqual([]);
    expect(net.components.finiteuses.use()).toBe(true);
    expect(events).toEqual([['toolbroke', { tool: net }]]);
    expect(net.isRemoved).toBe(true);
  } finally {
    inventory.dispose();
  }
});

it('equips another item of the same prefab only when the slot is empty', () => {
  const item = { prefab: 'axe', components: { equippable: { equipslot: 'hand' } } };
  const equip = vi.fn(() => true);
  const inventory = (equipped: unknown) => ({
    GetEquippedItem: () => equipped as never,
    FindItem: (test: (i: never) => boolean) => (test(item as never) ? (item as never) : null),
    EquipFromInventory: equip,
  });
  const ranOut = (equipped: unknown, prefab: string) =>
    fns_OnItemRanOut({ components: { inventory: inventory(equipped) } }, { prefab, equipslot: 'hand' });
  ranOut({}, 'axe');
  ranOut(null, 'pickaxe');
  expect(equip).not.toHaveBeenCalled();
  ranOut(null, 'axe');
  expect(equip).toHaveBeenCalledExactlyOnceWith(item);
});
