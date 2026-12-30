import { IsEntityDeadOrGhost } from '../../componets/src/componentutil';
import { Debuffable, type DebuffSpawner } from '../../componets/src/debuffable';
import { addComponent } from './components';
import type { PrefabInstance } from './prefabInstance';
import type { HeldEntityRecord } from './saveRecord';
import { BEDAZZLE_BUFF_ID, bedazzleBuff, SPIDER_SUMMONED_BUFF_ID, spiderSummonedBuff } from './spider_buffs';
import { FOOD_BUFF_PREFABS } from './foodbuffs';
import { TILLWEEDSALVE_BUFF_ID, tillweedsalveBuff } from './tillweedsalve_buff';
import {
  HEALINGSALVE_ACIDBUFF_ID,
  HEALINGSALVE_FUMAROLEBUFF_ID,
  healingsalveAcidbuff,
  healingsalveFumarolebuff,
} from './healingsalve_buffs';

/** A debuffable entity's debuffable, holding buff entities whose records the save keeps. */
export type EntityDebuffable = Debuffable<PrefabInstance, HeldEntityRecord, PrefabInstance>;

/** The buff prefabs SpawnPrefab makes for a debuffable: the ported ones. */
const DEBUFF_PREFABS: Readonly<Record<string, () => PrefabInstance>> = {
  [TILLWEEDSALVE_BUFF_ID]: tillweedsalveBuff,
  [HEALINGSALVE_ACIDBUFF_ID]: healingsalveAcidbuff,
  [HEALINGSALVE_FUMAROLEBUFF_ID]: healingsalveFumarolebuff,
  [BEDAZZLE_BUFF_ID]: bedazzleBuff,
  [SPIDER_SUMMONED_BUFF_ID]: spiderSummonedBuff,
  ...FOOD_BUFF_PREFABS,
};

/** SpawnPrefab and SpawnSaveRecord of the buff prefabs, in the inst's own world. */
export function debuffSpawner(inst: PrefabInstance): DebuffSpawner<PrefabInstance, HeldEntityRecord> {
  const spawn = (prefab: string): PrefabInstance | undefined => {
    const fn = DEBUFF_PREFABS[prefab];
    if (!fn) {
      throw new Error(`${inst.prefab} cannot spawn the debuff ${prefab}`);
    }
    return fn();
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

/** inst:AddComponent("debuffable"). */
export function AddDebuffable(inst: PrefabInstance): EntityDebuffable {
  return addComponent(
    inst,
    'debuffable',
    Debuffable<PrefabInstance, HeldEntityRecord, PrefabInstance>,
    debuffSpawner(inst),
  );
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
  const debuffable = inst.components.debuffable ?? AddDebuffable(inst);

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
