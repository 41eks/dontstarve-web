import { SpriteState } from '@dontstarve-web/display';
import type { NutrientsOverlay } from '../../componets/src/farming_manager';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';

export const NUTRIENTS_OVERLAY_ID = 'nutrients_overlay';
const ARCHIVE = 'farm_soil_moisture.zip';

/** Lua 39: the least amount of each nutrient level, 1 to 5. */
const nutrients_count = [0, 1, 25, 50, 100] as const;

// Not ported (Lua 10-37, 57-85): the nutrients_overlay_visual child, which shows `nutrientlevels` to a player who wears
// nutrientsgoggles; nutrients_visual_manager and the goggles are not ported.
// local function OnNutrientLevelsDirty(inst)
//     if inst.visual then
//         local nutrientlevels = inst.nutrientlevels:value()
//         local nutrients = {
//             bit.band(nutrientlevels, 7),
//             bit.band(bit.rshift(nutrientlevels, 3), 7),
//             bit.band(bit.rshift(nutrientlevels, 6), 7),
//         }
//         ...

/** nutrients_overlay.lua: the moisture art over a farming soil tile, owned by the farming_manager. */
export class NutrientsOverlayInstance extends PrefabInstance implements NutrientsOverlay {
  /** Three bits per nutrient: its level in nutrients_count. */
  nutrientlevels = 0;
  UpdateOverlay = UpdateOverlay;
  UpdateMoisture = UpdateMoisture;
}

/** Lua 40-51 */
function UpdateOverlay(inst: NutrientsOverlayInstance, _n1: number, _n2: number, _n3: number): void {
  // Lua 41
  let nutrientlevels = 0;
  // Lua 42
  [_n1, _n2, _n3].forEach((nutrient, num) => {
    // Lua 43
    for (let i = nutrients_count.length; i >= 1; i--) {
      // Lua 44
      if (nutrient >= nutrients_count[i - 1]!) {
        // Lua 45
        nutrientlevels = nutrientlevels + (i << (num * 3));
        // Lua 46
        break;
      }
    }
  });
  // Lua 50
  inst.nutrientlevels = nutrientlevels;
}

/** Lua 53-55. The farming_manager passes the moisture before it limits it to 0..100; the engine holds an end frame then. */
function UpdateMoisture(inst: NutrientsOverlayInstance, percent: number): void {
  // Lua 54
  inst.AnimState.SetPercent('anim', Math.min(Math.max(percent, 0), 1));
}

/** Over all LAYER_BACKGROUND art (-0.5 and its sort orders) and under LAYER_WORLD. */
const LAYER_WORLD_BACKGROUND_MESH_ORDER = -0.4;

/** Lua 87-140 */
function fn(position: ReadonlyVector3): NutrientsOverlayInstance {
  // Lua 88
  const inst = new NutrientsOverlayInstance(NUTRIENTS_OVERLAY_ID, new SpriteState({ name: 'anim', held: true }));
  inst.copyPosition(position);
  // Lua 94-95: SetBuild and SetBank are the definition's assets.
  // Lua 96
  inst.AnimState.SetPercent('anim', 0);
  // Lua 97
  inst.sprite.setGround(0);
  // Lua 98
  inst.sprite.setMeshOrder(LAYER_WORLD_BACKGROUND_MESH_ORDER);
  // Lua 100
  inst.setRotation(90 * Math.floor(Math.random() * 4));
  // Lua 102-103
  inst.addTag('DECOR');
  inst.addTag('NOCLICK');
  // Not ported (Lua 106-126): the net variable and nutrients_overlay_visual, as above.
  // inst.visual = inst:SpawnChild("nutrients_overlay_visual")
  // inst:ListenForEvent("nutrientlevelsdirty", OnNutrientLevelsDirty)
  // Lua 134-135: UpdateOverlay and UpdateMoisture are the class's.
  // Lua 137
  inst.persists = false;
  // Lua 139
  return inst;
}

/** Spawned and removed by the farming_manager alone; it has no save family. */
export const NUTRIENTS_OVERLAY_PREFABS: Readonly<
  Record<typeof NUTRIENTS_OVERLAY_ID, PrefabEntityDefinition<NutrientsOverlayInstance>>
> = {
  [NUTRIENTS_OVERLAY_ID]: {
    fn,
    assets: { animationArchive: ARCHIVE, buildArchives: [ARCHIVE], bank: 'farm_soil_moisture' },
    targetable: false,
  },
};
