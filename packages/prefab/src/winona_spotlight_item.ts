import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { ItemEntity } from '@dontstarve-web/inventory';
import type * as THREE from 'three';
import { Deployable, type Deployer } from '../../componets/src/deployable';
import { Hauntable } from '../../componets/src/hauntable';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { WINONA_SPOTLIGHT_CONFIG } from './generated/winona_spotlight.schema';
import { WINONA_SPOTLIGHT_ITEM_CONFIG as CONFIG } from './generated/winona_spotlight_item.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import type { PrefabInstance } from './prefabInstance';
import { SpawnPrefab } from './SpawnPrefab';
import { PreventCharacterCollisionsWithPlacedObjects } from './standardcomponents';
import { DoBuiltOrDeployed, spotlightItemLinkedSkin, WinonaSpotlightInstance } from './winona_spotlight';

export const WINONA_SPOTLIGHT_ITEM_ID = CONFIG.prefab;

/** standardcomponents.lua MakeObstaclePhysics's height when it is given none. */
const OBSTACLE_HEIGHT = 2;

/** prefabs/winona_spotlight.lua 1326-1336: `local function OnDeploy`. */
function OnDeploy(inst: ItemEntity, pt: THREE.Vector3, deployer: Deployer): void {
  // Lua 1327-1331. Spawned at the point, its body needs no Physics:Teleport.
  const obj = SpawnPrefab(CONFIG.deployable.prefab, pt, spotlightItemLinkedSkin(inst.skinId));
  if (obj instanceof WinonaSpotlightInstance) {
    // Lua 1332-1333
    DoBuiltOrDeployed(obj, deployer as unknown as PrefabInstance, 22, 'meta4/winona_spotlight/deploy');
    PreventCharacterCollisionsWithPlacedObjects(obj, OBSTACLE_HEIGHT);
  }
  // Lua 1335
  inst.remove();
}

/** The tags and deployable of Lua 1353-1367. The art and inventoryitem are the catalog's. */
export function configureWinonaSpotlightItemEntity(inst: ItemEntity): void {
  if (inst.components.deployable) {
    return;
  }
  // Lua 1353; `deployable` is the component's own tag.
  for (const tag of [...CONFIG.tags, 'deployable']) {
    inst.addTag(tag);
  }
  // Lua 1348: ChangeToItem plays the collapse on it.
  inst.AddSoundEmitter();
  // Lua 1364-1367. Its placer is WINONA_SPOTLIGHT_PLACER.
  const deployable = addComponent(
    inst,
    'deployable',
    Deployable,
    (pt: THREE.Vector3, deployer: Deployer) => OnDeploy(inst, pt, deployer),
    // DEPLOYSPACING_RADIUS[DEPLOYSPACING.PLACER_DEFAULT], half of which is the spotlight's SetDeploySmartRadius.
    { mode: 'DEFAULT', spacing: dstUnitsToWorld(WINONA_SPOTLIGHT_CONFIG.deployRadius * 2) },
  );
  deployable.restrictedtag = CONFIG.deployable.restrictedtag;
}

/** prefabs/winona_spotlight.lua 1338-1372: `local function itemfn`. */
export function winonaSpotlightItemPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return {
    fn: () => {
      const inst = world.newItem(CONFIG.prefab);
      const clip = CONFIG.clips[CONFIG.idle].name;
      // Lua 1348-1350
      inst.sprite.resetPresentation({ name: clip, held: !CONFIG.loop, billboard: true });
      inst.AnimState.SetBank(CONFIG.bank);
      inst.AnimState.SetBuild(CONFIG.build);
      inst.AnimState.PlayAnimation(clip, CONFIG.loop);
      // Lua 1346, 1355-1356: MakeInventoryPhysics and MakeInventoryFloatable
      bindItemWorld(inst, world, { floater: CONFIG.floater, effects: [] });
      configureWinonaSpotlightItemEntity(inst);
      return inst;
    },
    assets: GROUND_ITEM_DEFINITIONS[CONFIG.prefab],
    onSpawned(inst) {
      world.configureItem(inst);
      // Lua 1369-1370
      addComponent(inst, 'hauntable', Hauntable).SetHauntValue(CONFIG.hauntValue);
      // Lua 1372-1373
      bindBurnableItem(inst);
    },
  };
}
