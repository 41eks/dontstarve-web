import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { ItemEntity } from '@dontstarve-web/inventory';
import type * as THREE from 'three';
import { Deployable, type Deployer, type DeployMap } from '../../componets/src/deployable';
import { Fuel } from '../../componets/src/fuel';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { OCEAN_TRAWLER_CONFIG } from './generated/ocean_trawler.schema';
import { OCEAN_TRAWLER_KIT_CONFIG as CONFIG } from './generated/ocean_trawler_kit.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, recordedFloatEffects, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch } from './standardcomponents';

export { OCEAN_TRAWLER_KIT_CONFIG } from './generated/ocean_trawler_kit.schema';

/** ocean_trawler_kit_init_fn's inst.linked_skinname: the skin of the trawler a skinned kit deploys. */
function linked_skinname(inst: ItemEntity): string | undefined {
  if (inst.skinId === undefined) {
    return undefined;
  }
  const linked = (CONFIG.linkedSkins as Readonly<Record<string, string>>)[inst.skinId];
  if (linked === undefined) {
    throw new Error(`Unsupported ${CONFIG.prefab} skin: ${inst.skinId}`);
  }
  return linked;
}

/** prefabutil.lua 66-73: `local function deployablekititem_ondeploy`. */
function deployablekititem_ondeploy(
  inst: ItemEntity,
  pt: THREE.Vector3,
  deployer: Deployer,
  rot: number,
  map: DeployMap,
): boolean {
  // prefabutil.lua 67-69: SpawnPrefab(inst._prefab_to_deploy, inst.linked_skinname, inst.skin_id) at the point
  const structure = map.SpawnPrefab(CONFIG.deployable.prefab, pt, linked_skinname(inst));
  if (structure === undefined) {
    return false;
  }
  // prefabutil.lua 70-71
  structure.PushEvent(CONFIG.deployable.event, { builder: deployer, pos: pt, rot, deployable: inst });
  inst.remove();
  return true;
}

/**
 * prefabutil.lua MakeDeployableKitItem's tags, deployable and fuel. The art and inventoryitem are the catalog's; the
 * floater, burnable, propagator and hauntable are the ground prefab's.
 */
export function configureOceanTrawlerKitEntity(inst: ItemEntity): void {
  if (inst.components.deployable) {
    return;
  }
  // prefabutil.lua 93-105; `deployable` is the component's own tag.
  for (const tag of [...CONFIG.tags, 'deployable']) {
    inst.addTag(tag);
  }
  // prefabutil.lua 137-150
  addComponent(
    inst,
    'deployable',
    Deployable,
    (pt, deployer, map, rot) => deployablekititem_ondeploy(inst, pt, deployer, rot, map),
    {
      mode: CONFIG.deployable.mode,
      spacing: dstUnitsToWorld(CONFIG.deployable.spacing),
      // ocean_trawler.lua 191: MakePlacer("ocean_trawler_kit_placer", "ocean_trawler", "ocean_trawler", "idle").
      placer: {
        bank: OCEAN_TRAWLER_CONFIG.bank,
        build: OCEAN_TRAWLER_CONFIG.build,
        animation: OCEAN_TRAWLER_CONFIG.clips.idle.name,
        // ocean_trawler_init_fn: OverrideSymbol("water_shadow", "ocean_trawler", "water_shadow").
        baseSymbols: OCEAN_TRAWLER_CONFIG.skinSymbols.map(({ symbol }) => symbol),
      },
    },
  );
  // prefabutil.lua 158-161
  const fuel = addComponent(inst, 'fuel', Fuel);
  fuel.fuelvalue = CONFIG.fuel;
  fuel.fueltype = 'BURNABLE';
}

const floating = { floater: CONFIG.floater, effects: recordedFloatEffects(CONFIG.effects) };

/** ocean_trawler.lua 190: the kit on the ground or afloat. */
export function oceanTrawlerKitPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return {
    fn: () => {
      const inst = world.newItem(CONFIG.prefab);
      const clip = CONFIG.clips[CONFIG.idle].name;
      inst.sprite.resetPresentation({ name: clip, held: !CONFIG.loop, billboard: true });
      inst.AnimState.SetBank(CONFIG.bank);
      inst.AnimState.SetBuild(CONFIG.build);
      inst.AnimState.PlayAnimation(clip, CONFIG.loop);
      bindItemWorld(inst, world, floating);
      configureOceanTrawlerKitEntity(inst);
      return inst;
    },
    assets: GROUND_ITEM_DEFINITIONS[CONFIG.prefab],
    onSpawned(inst) {
      world.configureItem(inst);
      // prefabutil.lua 113-116
      bindBurnableItem(inst, world);
      // prefabutil.lua 167
      MakeHauntableLaunch(inst);
    },
  };
}
