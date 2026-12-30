import { SpawnPrefab } from './SpawnPrefab';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { plantWorldServices } from './worldContext';
import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { SpriteState } from '@dontstarve-web/display';
import { Pickable } from './components/pickable';
import { BurnableBinding } from './treeFire';
import { DefaultBurnFn, DefaultExtinguishFn, DefaultBurntFn, MakeObstaclePhysics } from './standardcomponents';
import { WorldContentKey, type SeasonState, type WorldContentSignal } from '@dontstarve-web/signals';
import type { PickActor } from '@dontstarve-web/stategraphs/pick';
import type { PlantPrefabWorld } from './worldContext';
import type { Propagator } from '../../componets/src/propagator';
import type { Burnable } from '../../componets/src/burnable';
import { TheWorld } from './TheWorld';

export const CACTUS_ID = 'cactus' as const;
export const OASIS_CACTUS_ID = 'oasis_cactus' as const;
export const CACTUS_IDS = [CACTUS_ID, OASIS_CACTUS_ID] as const;
export type CactusId = (typeof CACTUS_IDS)[number];
export const CACTUS_FLOWER_ID = 'cactus_flower';
/** tuning.lua CACTUS_DAMAGE = wilson_health * .04. */
export const CACTUS_DAMAGE = 150 * 0.04;
/** tuning.lua CACTUS_REGROW_TIME = total_day_time * 4. */
export const CACTUS_REGROW_TIME = 4 * 480;

/** cactus.lua's fields on the inst. */
export class CactusInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    pickable: Pickable;
    burnable: Burnable;
    propagator: Propagator;
  };
  /** inst.has_flower: not saved; OnEntityWake sets it from the season. */
  has_flower = false;
  /** TheWorld.state.season, as this cactus's callbacks read it. */
  season?: WorldContentSignal<SeasonState>;
  /** SpawnPrefab and DoDropPhysics for the flower. */
  world!: PlantPrefabWorld;
}

const issummer = (inst: CactusInstance) => inst.season?.value.season === 'summer';

function ontransplantfn(inst: CactusInstance): void {
  inst.components.pickable.MakeEmpty();
}

function onpickedfn(inst: CactusInstance, picker?: PickActor): void {
  inst.physics.SetActive(false);
  inst.AnimState.PlayAnimation(inst.has_flower ? 'picked_flower' : 'picked');
  inst.AnimState.PushAnimation('empty', true);
  if (picker) {
    const { combat, inventory } = picker.components;
    if (combat && !inventory?.EquipHasTag('bramble_resistant') && !picker.hasTag('shadowminion')) {
      combat.GetAttacked(inst, CACTUS_DAMAGE);
      picker.PushEvent?.('thorns');
    }
    if (inst.has_flower) {
      // You get a cactus flower, yay.
      const loot = SpawnPrefab(CACTUS_FLOWER_ID) as ItemEntity;
      if (loot) {
        if (inventory?.GiveItem) {
          inventory.GiveItem(loot, inst.position.clone());
        } else {
          // Lua 36-37
          const { x, y, z } = inst.position;
          loot.components.inventoryitem.DoDropPhysics(x, y, z, true);
        }
      }
    }
  }
  inst.has_flower = false;
}

function onregenfn(inst: CactusInstance): void {
  if (issummer(inst)) {
    inst.AnimState.PlayAnimation('grow_flower');
    inst.AnimState.PushAnimation('idle_flower', true);
    inst.has_flower = true;
  } else {
    inst.AnimState.PlayAnimation('grow');
    inst.AnimState.PushAnimation('idle', true);
    inst.has_flower = false;
  }
  inst.physics.SetActive(true);
}

function makeemptyfn(inst: CactusInstance): void {
  inst.physics.SetActive(false);
  inst.AnimState.PlayAnimation('empty', true);
  inst.has_flower = false;
}

function OnEntityWake(inst: CactusInstance): void {
  if (inst.components.pickable.canbepicked) {
    inst.has_flower = issummer(inst);
    inst.AnimState.PlayAnimation(inst.has_flower ? 'idle_flower' : 'idle', true);
  } else {
    inst.AnimState.PlayAnimation('empty', true);
    inst.has_flower = false;
  }
}

/**
 * cactus.lua MakeCactus(name) cactusfn: picking hurts a picker without bramble_resistant equipment, and a summer cactus
 * also gives its flower. MakeObstaclePhysics(.3) is the prefab's `physics`. Not ported: AddToRegrowthManager and
 * MakeHauntableIgnite.
 */
function cactusfn(prefab: CactusId, world: PlantPrefabWorld): CactusInstance {
  const inst = new CactusInstance(prefab, new SpriteState({ name: 'idle', billboard: true }));
  inst.world = world;
  inst.BindWorld(plantWorldServices(world));
  inst.season = TheWorld.state.watch(WorldContentKey.Season, stop => inst.onRemove(stop));
  inst.addTag('plant');
  inst.addTag('thorny');

  inst.sprite.setFrameAt(Math.random());

  const pickable = addComponent(inst, 'pickable', Pickable);
  pickable.picksound = 'dontstarve/wilson/harvest_sticks';
  pickable.SetUp('cactus_meat', CACTUS_REGROW_TIME);
  pickable.onregenfn = () => onregenfn(inst);
  pickable.onpickedfn = (_inst, picker) => onpickedfn(inst, picker);
  pickable.makeemptyfn = () => makeemptyfn(inst);
  pickable.ontransplantfn = () => ontransplantfn(inst);

  // MakeLargeBurnable + MakeMediumPropagator.
  const burn = new BurnableBinding(
    inst,
    {
      propagator: 'medium',
      burnTime: 30,
      fxLevel: 4,
      onIgnite: () => DefaultBurnFn(inst),
      onExtinguish: () => DefaultExtinguishFn(inst),
      onBurnt: () => DefaultBurntFn(inst),
    },
    world,
  );
  inst.onRemove(() => burn.dispose());
  return inst;
}

/** cactus.lua: MakeCactus("cactus") and MakeCactus("oasis_cactus"); bank and build share the name. */
export function cactusPrefabs(
  world: PlantPrefabWorld,
): Readonly<Record<CactusId, PrefabEntityDefinition<CactusInstance>>> {
  const prefab = (id: CactusId): PrefabEntityDefinition<CactusInstance> => ({
    fn: () => cactusfn(id, world),
    assets: { animationArchive: `${id}.zip`, buildArchives: [`${id}.zip`], bank: id },
    assetOptions: { instancedAnimations: 'all', staticBillboard: true },
    physics: { make: MakeObstaclePhysics, radius: 0.3 },
    minimapIcon: `${id}.png`,
    // inst.OnEntityWake: a spawned or loaded cactus wakes with the season's flower.
    onSpawned: OnEntityWake,
  });
  return { cactus: prefab(CACTUS_ID), oasis_cactus: prefab(OASIS_CACTUS_ID) };
}

export const cactusRegistration = {
  create: cactusPrefabs,
  families: { cacti: definePrefabIds(CACTUS_IDS, true) },
};
