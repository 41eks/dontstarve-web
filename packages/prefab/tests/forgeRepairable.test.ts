import { expect, it, vi } from 'vitest';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { testItem } from '../../inventory/tests/testItems';
import { Armor } from '../../componets/src/armor';
import { ForgeRepair } from '../../componets/src/forgerepair';
import { Fueled } from '../../componets/src/fueled';
import { addComponent, removeComponent } from '../src/components';
import { MakeForgeRepairable } from '../src/standardcomponents';

const MATERIAL = 'voidcloth';
const TAG = `forgerepairable_${MATERIAL}`;

function repairKit(count: number): ItemEntity {
  const kit = testItem({ itemId: 'voidcloth_kit', count });
  addComponent(kit, 'forgerepair', ForgeRepair<ItemEntity>).SetRepairMaterial(MATERIAL);
  return kit;
}

function armorItem() {
  const inst = testItem({ itemId: 'armor_voidcloth', count: 1 });
  const armor = addComponent(inst, 'armor', Armor);
  armor.InitCondition(100, 0.8);
  return { inst, wear: () => armor.TakeDamage(40), finish: () => armor.TakeDamage(100), component: armor };
}

function fueledItem() {
  const inst = testItem({ itemId: 'voidcloth_umbrella', count: 1 });
  const fueled = addComponent(inst, 'fueled', Fueled<ItemEntity>);
  fueled.fueltype = 'MAGIC';
  fueled.InitializeFuelLevel(100);
  return { inst, wear: () => fueled.DoDelta(-40), finish: () => fueled.MakeEmpty(), component: fueled };
}

it.each([
  ['armor', armorItem],
  ['fueled', fueledItem],
])('breaks instead of being removed and is forge-repaired through its %s', (_name, make) => {
  const { inst, wear, finish, component } = make();
  const onbroken = vi.fn();
  const onrepaired = vi.fn();
  MakeForgeRepairable(inst, MATERIAL, onbroken, onrepaired);
  const forgerepairable = inst.components.forgerepairable!;
  const kit = repairKit(3);
  const doer = { PushEvent: vi.fn() };

  // Full: no tag, and no kit is spent.
  expect(inst.hasTag(TAG)).toBe(false);
  expect(forgerepairable.Repair(doer, kit)).toBe(false);

  wear();
  expect(inst.hasTag(TAG)).toBe(true);
  expect(onbroken).not.toHaveBeenCalled();
  kit.components.forgerepair!.SetRepairMaterial('lunarplant');
  expect(forgerepairable.Repair(doer, kit)).toBe(false);
  kit.components.forgerepair!.SetRepairMaterial(MATERIAL);
  expect(kit.components.stackable.stacksize).toBe(3);

  finish();
  expect(onbroken).toHaveBeenCalledExactlyOnceWith(inst);
  expect(inst.isRemoved).toBe(false);
  expect(forgerepairable.Repair(doer, kit)).toBe(true);
  expect(component.GetPercent()).toBe(1);
  expect(inst.hasTag(TAG)).toBe(false);
  expect(kit.components.stackable.stacksize).toBe(2);
  expect(onrepaired).toHaveBeenCalledExactlyOnceWith(inst, doer, kit);

  // RemoveComponent takes the tag with it.
  wear();
  expect(inst.hasTag(TAG)).toBe(true);
  removeComponent(inst, 'forgerepairable');
  expect(inst.hasTag(TAG)).toBe(false);
});
