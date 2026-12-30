import type { ItemEntity } from '@dontstarve-web/inventory';
import type { EventData } from '../../componets/src/entityEvents';
import { Launch } from './physics';
import { SpawnPrefab } from './SpawnPrefab';

const LAUNCH_SPEED_SMALL = 3;

/**
 * The body meats.lua (105-129), petals.lua (19-51) and mushrooms.lua (275-295) repeat: a haunted item becomes `prefab`,
 * which keeps its stack, moisture and freshness.
 */
export function morphHauntedItem(inst: ItemEntity, prefab: string, haunter: object): void {
  const position = inst.getPosition();
  SpawnPrefab('small_puff', position);
  const _new = SpawnPrefab(prefab, position) as ItemEntity | undefined;
  if (_new === undefined) {
    return;
  }
  if (inst.components.stackable.IsStack()) {
    _new.components.stackable.SetStackSize(inst.components.stackable.StackSize());
  }
  // Whether it is wet is all an item keeps of its moisture.
  _new.setWet(inst.GetIsWet());
  _new.components.perishable.SetPercent(inst.components.perishable.GetPercent());
  _new.PushEvent('spawnedfromhaunt', { haunter, oldPrefab: inst });
  inst.PushEvent('despawnedfromhaunt', { haunter, newPrefab: _new });
  inst.persists = false;
  inst.Hide();
  inst.DoTaskInTime(0, () => inst.remove());
}

/** meats.lua 137-139, petals_evil.lua 13-15 and mushrooms.lua: `local function OnSpawnedFromHaunt`. */
export function OnSpawnedFromHaunt(inst: ItemEntity, data: EventData<'spawnedfromhaunt'>): void {
  Launch(inst, data.haunter as Parameters<typeof Launch>[1], LAUNCH_SPEED_SMALL);
}
