import { Debuffable, type DebuffSpawner } from '../../componets/src/debuffable';
import { addComponent } from './components';
import type { PrefabInstance } from './prefabInstance';
import type { HeldEntityRecord } from './saveRecord';
import { TILLWEEDSALVE_BUFF_ID, tillweedsalveBuff } from './tillweedsalve_buff';
import {
  HEALINGSALVE_ACIDBUFF_ID,
  HEALINGSALVE_FUMAROLEBUFF_ID,
  healingsalveAcidbuff,
  healingsalveFumarolebuff,
} from './healingsalve_buffs';

/** A debuffable entity\x27s debuffable, holding buff entities whose records the save keeps. */
export type EntityDebuffable = Debuffable<PrefabInstance, HeldEntityRecord, PrefabInstance>;

/** The buff prefabs SpawnPrefab makes for a debuffable: the ported ones, on the inst\x27s world scheduler. */
const DEBUFF_PREFABS: Readonly<
  Record<string, (scheduler: import('../../componets/src/gameTimeScheduler').GameTimeScheduler) => PrefabInstance>
> = {
  [TILLWEEDSALVE_BUFF_ID]: tillweedsalveBuff,
  [HEALINGSALVE_ACIDBUFF_ID]: healingsalveAcidbuff,
  [HEALINGSALVE_FUMAROLEBUFF_ID]: healingsalveFumarolebuff,
};

/** SpawnPrefab and SpawnSaveRecord of the buff prefabs, in the inst\x27s own world. */
export function debuffSpawner(
  inst: PrefabInstance,
  worldScheduler?: import('../../componets/src/gameTimeScheduler').GameTimeScheduler,
): DebuffSpawner<PrefabInstance, HeldEntityRecord> {
  const spawn = (prefab: string): PrefabInstance | undefined => {
    const scheduler = inst.worldServices?.scheduler ?? worldScheduler;
    const fn = DEBUFF_PREFABS[prefab];
    if (!scheduler || !fn) {
      throw new Error(`${inst.prefab} cannot spawn the debuff ${prefab}`);
    }
    return fn(scheduler);
  };
  return {
    SpawnPrefab: spawn,
    SpawnSaveRecord: record => {
      const ent = spawn(record.prefab);
      ent?.SetPersistData(record.components ?? {});
      return ent;
    },
  };
}

/** componentutil.lua IsEntityDeadOrGhost. */
function IsEntityDeadOrGhost(inst: PrefabInstance): boolean {
  if (inst.hasTag('playerghost')) {
    return true;
  }
  return (inst.components.health as { IsDead(): boolean } | undefined)?.IsDead() ?? false;
}

/** EntityScript:DebuffsEnabled. */
export function DebuffsEnabled(inst: PrefabInstance): boolean {
  return inst.components.debuffable === undefined || inst.components.debuffable.IsEnabled();
}

/** EntityScript:HasDebuff. */
export function HasDebuff(inst: PrefabInstance, name: string): boolean {
  return inst.components.debuffable?.HasDebuff(name) ?? false;
}

/** EntityScript:GetDebuff. */
export function GetDebuff(inst: PrefabInstance, name: string): PrefabInstance | undefined {
  return inst.components.debuffable?.GetDebuff(name);
}

/**
 * EntityScript:AddDebuff: an inst without a debuffable gets one; a living, non-ghost inst whose debuffs are enabled (or
 * any, with skip_test) gets the debuff.
 */
export function AddDebuff(
  inst: PrefabInstance,
  name: string,
  prefab: string,
  data?: unknown,
  skip_test?: boolean,
  pre_buff_fn?: () => void,
  buffer?: unknown,
): boolean {
  const debuffable =
    inst.components.debuffable ??
    addComponent(inst, 'debuffable', Debuffable<PrefabInstance, HeldEntityRecord, PrefabInstance>, debuffSpawner(inst));

  if (skip_test || (DebuffsEnabled(inst) && !IsEntityDeadOrGhost(inst))) {
    pre_buff_fn?.();
    debuffable.AddDebuff(name, prefab, data, buffer);
    return true;
  }

  return false;
}

/** EntityScript:RemoveDebuff. */
export function RemoveDebuff(inst: PrefabInstance, name: string): void {
  inst.components.debuffable?.RemoveDebuff(name);
}
