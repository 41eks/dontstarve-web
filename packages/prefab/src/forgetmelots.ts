import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { Vector3 } from 'three';
import { FindWalkableOffset, PI2 } from '../../behaviours/src/simutil';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';
import { PERISH_SUPERFAST } from '../../componets/src/perishable';
import type { EventData } from '../../componets/src/entityEvents';
import { Timer } from '../../componets/src/timer';
import { bindBurnableItem } from './burnableItems';
import { SANITY_SUPERTINY, TINY_FUEL, type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';
import { addComponent } from './components';
import { IsPointNearHole } from './mapEntities';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { WeedWorld } from './weed_plants';
import { SpawnPrefab } from './SpawnPrefab';

/**
 * prefabs/forgetmelots.lua. Ported: the forgetmelots item (Lua 13-71, 194) and
 * weed_forgetmelots_respawner (Lua 73-127, 196). The sweettea_buff debuff (Lua 129-192, 195) is not ported, as sweettea is not.
 */
export const WEED_FORGETMELOTS_RESPAWNER_ID = 'weed_forgetmelots_respawner';
/** tuning.lua FORGETMELOTS_RESPAWNER_MIN and _VAR: total_day_time * 2 and * 3. */
const FORGETMELOTS_RESPAWNER_MIN = 960;
const FORGETMELOTS_RESPAWNER_VAR = 1440;
/** The longest the regenover timer runs. */
export const FORGETMELOTS_RESPAWNER_MAX = FORGETMELOTS_RESPAWNER_MIN + FORGETMELOTS_RESPAWNER_VAR;

export type WeedForgetmelotsRespawnerWorld = Pick<WeedWorld, 'map'>;

export class WeedForgetmelotsRespawnerInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { timer: Timer };
  readonly weedWorld: WeedForgetmelotsRespawnerWorld;
  constructor(world: WeedForgetmelotsRespawnerWorld) {
    // The Lua adds no AnimState: nothing is drawn.
    super(WEED_FORGETMELOTS_RESPAWNER_ID, new SpriteState({ name: '', none: true, billboard: true }));
    this.weedWorld = world;
  }
}

export const FORGETMELOTS_PERISH: FoodPerish = { perishTime: PERISH_SUPERFAST, replacement: 'spoiled_food' };

/** Lua 13-71: `local function fn`. The catalog holds its art; the item spec and tradable.ts the inventory components. */
function fn(inst: ItemEntity): void {
  // Lua 28-29. Not ported (Lua 43): the vasedecoration component.
  inst.addTag('cattoy');
  inst.addTag('vasedecoration');
  // Lua 45-49
  const edible = addComponent(inst, 'edible', Edible);
  edible.healthvalue = 0;
  edible.hungervalue = 0;
  edible.sanityvalue = SANITY_SUPERTINY;
  edible.foodtype = 'VEGGIE';
  // Lua 51-54
  inst.components.perishable.SetPerishTime(FORGETMELOTS_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = FORGETMELOTS_PERISH.replacement;
  // Not ported (Lua 56-60): the dryable component; there are no drying racks.
  //   inst.components.dryable:SetProduct("forgetmelots_dried")
  //   inst.components.dryable:SetDryTime(TUNING.DRY_FAST)
  // Lua 65-66
  addComponent(inst, 'fuel', Fuel).fuelvalue = TINY_FUEL;
  // Lua 68
  MakeHauntableLaunchAndPerish(inst);
}

/** Lua 194. */
export function forgetmelotsItemPrefabs(world: ItemPrefabWorld): Record<'forgetmelots', ItemPrefabDefinition> {
  // Lua 62-63
  return { forgetmelots: constructedItemPrefab('forgetmelots', world, fn, inst => bindBurnableItem(inst, world)) };
}

/** Lua 73-75. `inst` reaches TheWorld, a global in the Lua. */
const respawner_test_point =
  (inst: WeedForgetmelotsRespawnerInstance) =>
  (pt: { readonly x: number; readonly y: number; readonly z: number }): boolean => {
    // Lua 74
    const point = new Vector3(pt.x, pt.y, pt.z);
    return !IsPointNearHole(point) && inst.weedWorld.map.CanTillSoilAtPoint(point);
  };

/** Lua 77-103 */
function respawner_OnTimerDone(inst: WeedForgetmelotsRespawnerInstance, data: EventData<'timerdone'>): void {
  // Lua 78
  if (data.name === 'regenover') {
    const { map } = inst.weedWorld;
    // Lua 79
    let pos: Vector3 | undefined = inst.getPosition().clone();
    // Lua 81
    if (!map.CanTillSoilAtPoint(pos)) {
      // Lua 82-83
      const pt = pos;
      const angle = Math.random() * PI2;
      // Lua 85-86: check_los and ignore_walls (true, true) are not modelled by FindWalkableOffset.
      const test = respawner_test_point(inst);
      const found =
        FindWalkableOffset(pt, angle, dstUnitsToWorld(2), 8, test, false) ??
        FindWalkableOffset(pt, angle, dstUnitsToWorld(3), 8, test, false);
      // Lua 87-93
      pos = found === undefined ? undefined : pt.clone().add(found.offset);
    }
    // Lua 96
    if (pos !== undefined) {
      // Lua 97-98
      map.CollapseSoilAtPoint(pos);
      SpawnPrefab('weed_forgetmelots', pos);
    }
    // Lua 101
    inst.remove();
  }
}

/** Lua 105-127 */
function respawner_fn(world: WeedForgetmelotsRespawnerWorld): WeedForgetmelotsRespawnerInstance {
  // Lua 106, 115. Not ported (Lua 108-113): the client's removal; there is one simulation.
  const inst = new WeedForgetmelotsRespawnerInstance(world);
  // Lua 118-120
  inst.addTag('NOBLOCK');
  inst.addTag('CLASSIFIED');
  inst.addTag(WEED_FORGETMELOTS_RESPAWNER_ID);
  // Lua 122-124
  addComponent(inst, 'timer', Timer);
  inst.components.timer.StartTimer(
    'regenover',
    FORGETMELOTS_RESPAWNER_MIN + Math.random() * FORGETMELOTS_RESPAWNER_VAR,
  );
  inst.ListenForEvent('timerdone', respawner_OnTimerDone);
  // Lua 126
  return inst;
}

export function forgetmelotsPrefabs(
  world: WeedForgetmelotsRespawnerWorld,
): Readonly<Record<typeof WEED_FORGETMELOTS_RESPAWNER_ID, PrefabEntityDefinition<WeedForgetmelotsRespawnerInstance>>> {
  return { [WEED_FORGETMELOTS_RESPAWNER_ID]: { fn: () => respawner_fn(world) } };
}

export const forgetmelotsRegistration = {
  create: forgetmelotsPrefabs,
  families: { weedRespawners: definePrefabIds([WEED_FORGETMELOTS_RESPAWNER_ID], true) },
};
