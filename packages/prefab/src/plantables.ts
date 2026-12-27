import type { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Deployable, type DeployMap, type Deployer, type DeployPlacerArt } from '../../componets/src/deployable';
import { Fuel } from '../../componets/src/fuel';
import { bindBurnableItem, configureBurnableItemEntity } from './burnableItems';
import { addComponent } from './components';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndIgnite } from './standardcomponents';

/** tuning.lua LARGE_FUEL: seg_time * 6. */
const LARGE_FUEL = 30 * 6;
/** constants.lua DEPLOYSPACING_RADIUS[DEFAULT] and [MEDIUM], in DST units. */
const DEPLOYSPACING_RADIUS = { DEFAULT: 2, MEDIUM: 1 } as const;

/** One entry of plantables.lua's `plantables` table. */
interface PlantableData {
  readonly name: string;
  readonly bank?: string;
  readonly build?: string;
  readonly anim?: string;
  readonly inspectoverride?: string;
  readonly mediumspacing?: boolean;
  readonly halloweenmoonmutable_settings?: { readonly prefab: string };
}

/**
 * Lua 118-181: `local plantables`, for the dug items whose planted prefab is ported. The ground item import gives each
 * its MakeInventoryFloatable floater (data.floater, Lua 55-59), and STACK_SIZE_LARGEITEM (Lua 84) comes from the shared
 * item spec. Not ported: berrybush2, berrybush_juicy, marsh_bush and bananabush, whose planted prefabs have no TS port.
 */
const plantables: readonly PlantableData[] = [
  { name: 'berrybush', anim: 'dead' },
  { name: 'sapling', mediumspacing: true, halloweenmoonmutable_settings: { prefab: 'dug_sapling_moon' } },
  { name: 'sapling_moon', mediumspacing: true, inspectoverride: 'dug_sapling' },
  { name: 'grass', build: 'grass1', mediumspacing: true },
  {
    name: 'rock_avocado_bush',
    inspectoverride: 'rock_avocado_bush',
    bank: 'rock_avocado',
    build: 'rock_avocado_build',
    anim: 'dead1',
  },
  { name: 'monkeytail', bank: 'grass', build: 'reeds_monkeytails', mediumspacing: true },
];

/** Lua 115: Prefab("dug_"..data.name, fn, assets) for each entry, by the dug item's ID. */
const PLANTABLE_BY_ID: ReadonlyMap<string, PlantableData> = new Map(plantables.map(data => [`dug_${data.name}`, data]));

/** The dug items plantables.lua registers and the port plants. */
export const PLANTABLE_IDS: readonly string[] = [...PLANTABLE_BY_ID.keys()];

/**
 * Lua 187: MakePlacer("dug_"..data.name.."_placer", data.bank or data.name, data.build or data.name, data.anim or
 * "idle").
 */
function placer(data: PlantableData): DeployPlacerArt {
  return { bank: data.bank ?? data.name, build: data.build ?? data.name, animation: data.anim ?? 'idle' };
}

/**
 * Lua 17-36: `local function ondeploy`, which closes over make_plantable's `data`. The Lua returns nothing; here it
 * returns false when the world could not spawn the plant, so ACTIONS.DEPLOY gives the item back instead of losing it.
 */
export function ondeploy(
  inst: ItemEntity,
  data: PlantableData,
  pt: Vector3,
  deployer: Deployer | undefined,
  map: DeployMap,
): boolean {
  // Lua 18, 20: SpawnPrefab(data.name, inst.linked_skinname, inst.skin_id), then tree.Transform:SetPosition(pt:Get()).
  // A dug item's skin dug_<skin> links to the plant's <skin>.
  const tree = map.SpawnPrefab(data.name, pt, inst.skinId?.replace(/^dug_/, ''));
  if (tree !== undefined) {
    // Lua 21: inst.components.stackable:Get():Remove()
    inst.components.stackable.Consume();
    if (tree.components.pickable !== undefined) {
      // Lua 23.
      tree.components.pickable.OnTransplant();
    }
    if (deployer !== undefined && deployer.SoundEmitter !== undefined) {
      // Lua 29.
      deployer.SoundEmitter.PlaySound('dontstarve/common/plant');
    }
    // Not ported (Lua 32-34): lunarthrall_plantspawner has no TS port.
    // if TheWorld.components.lunarthrall_plantspawner and tree:HasTag("lunarplant_target") then
    //     TheWorld.components.lunarthrall_plantspawner:setHerdsOnPlantable(tree)
    // end
  }
  return tree !== undefined;
}

/**
 * Lua 38-113: `local function fn`, the master half the inventory entity takes. MakeInventoryPhysics and the bank, build
 * and "dropped" clip (Lua 46, 50-52) are the ground item's art; scrapbook_anim and scrapbook_specialinfo (Lua 53,
 * 61-75) have no scrapbook to read them; inventoryitem (Lua 88) is the shared item's own. MakeMediumBurnable and
 * MakeSmallPropagator (Lua 93-94) come from BURNABLE_ITEM_DEFINITIONS, MakeHauntableLaunchAndIgnite (Lua 96) from the
 * ground prefab, plantablePrefabs.
 */
export function configurePlantableEntity(inst: ItemEntity): void {
  const data = PLANTABLE_BY_ID.get(inst.prefab);
  if (data === undefined || inst.components.deployable) {
    return;
  }
  configureBurnableItemEntity(inst);
  // Lua 48.
  inst.addTag('deployedplant');
  // Lua 87.
  inst.components.inspectable?.SetNameOverride(data.inspectoverride ?? `dug_${data.name}`);
  // Lua 90-91.
  addComponent(inst, 'fuel', Fuel).fuelvalue = LARGE_FUEL;
  // Lua 98-104: deployable with ondeploy in DEPLOYMODE.PLANT, at DEPLOYSPACING.MEDIUM when data.mediumspacing.
  addComponent(inst, 'deployable', Deployable, (point, deployer, map) => ondeploy(inst, data, point, deployer, map), {
    mode: 'PLANT',
    spacing: dstUnitsToWorld(data.mediumspacing ? DEPLOYSPACING_RADIUS.MEDIUM : DEPLOYSPACING_RADIUS.DEFAULT),
    placer: placer(data),
  });
  // Not ported (Lua 106-109): halloweenmoonmutable has no TS port.
  // if data.halloweenmoonmutable_settings ~= nil then
  //     inst:AddComponent("halloweenmoonmutable")
  //     inst.components.halloweenmoonmutable:SetPrefabMutated(data.halloweenmoonmutable_settings.prefab)
  // end
}

/** Lua 38-113 `fn` in the world: the ground item with its burnable and MakeHauntableLaunchAndIgnite (Lua 96). */
export function plantablePrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return Object.fromEntries(
    PLANTABLE_IDS.map(id => [
      id,
      groundItemPrefab(id, world, {
        configure: inst => {
          bindBurnableItem(inst, world);
          MakeHauntableLaunchAndIgnite(inst);
        },
      }),
    ]),
  );
}
