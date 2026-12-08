import type { PrefabInstance } from './prefabInstance';
import type { Worker } from '../../componets/src/workable';

/** physics.lua COLLAPSIBLE_WORK_ACTIONS. */
const COLLAPSIBLE_WORK_ACTIONS: ReadonlySet<string> = new Set(['CHOP', 'DIG', 'HAMMER', 'MINE']);

/**
 * physics.lua DestroyEntity(ent, destroyer, kill_all_creatures, remove_entity_as_fallback): a collapsible workable is
 * worked to the end (a stump is then removed), a pickable picked for the world, a creature killed, and otherwise the
 * entity removed when asked. proxy_destroy_entity is not ported. Pickable:Pick(TheWorld) has no doer here, so its
 * loot stays where it falls.
 */
export function DestroyEntity(
  ent: PrefabInstance,
  destroyer: Worker,
  kill_all_creatures: boolean,
  remove_entity_as_fallback: boolean,
): void {
  if (!ent.isValid()) {
    return;
  }
  const { workable, pickable, health, combat, locomotor } = ent.components as PrefabInstance['components'] & {
    readonly locomotor?: unknown;
  };
  let isworkable = false;
  if (workable !== undefined) {
    const work_action = workable.GetWorkAction();
    // V2C: nil action for NPC_workable (e.g. campfires)
    isworkable =
      (work_action === undefined && ent.hasTag('NPC_workable')) ||
      (work_action !== undefined && workable.CanBeWorked() && COLLAPSIBLE_WORK_ACTIONS.has(work_action));
  }
  if (isworkable) {
    workable!.Destroy(destroyer);
    if (ent.isValid() && ent.hasTag('stump')) {
      ent.remove();
    }
  } else if (pickable !== undefined && pickable.canBePicked && !ent.hasTag('intense')) {
    pickable.Pick();
  } else if (kill_all_creatures && health !== undefined) {
    if (!health.IsDead()) {
      health.Kill();
    }
  } else if (combat !== undefined && health !== undefined && !health.IsDead()) {
    if (locomotor === undefined) {
      health.Kill();
    }
  } else if (remove_entity_as_fallback) {
    ent.remove();
  }
}
