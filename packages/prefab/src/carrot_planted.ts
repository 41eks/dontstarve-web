import { SpriteState } from '@dontstarve-web/display';
import { addComponent } from './components';
import { Pickable } from './components/pickable';
import type { Burnable } from '../../componets/src/burnable';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import type { Propagator } from '../../componets/src/propagator';
import { CARROT_PLANTED_CONFIG as CONFIG } from './generated/carrot_planted.schema';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { DefaultBurnFn, DefaultBurntFn, DefaultExtinguishFn } from './standardcomponents';
import { BurnableBinding } from './treeFire';
import type { PlantPrefabWorld } from './worldContext';

export const CARROT_PLANTED_ID = CONFIG.prefab;
export const CARROT_PLANTED_ARCHIVE = CONFIG.archive;
export const CARROT_PLANTED_REGROW_TIME = CONFIG.pickable.regrowTime;
const { clips } = CONFIG;

/** carrot.lua fn: the planted carrot, picked for one carrot and then removed. */
export class CarrotPlantedInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    pickable: Pickable;
    inspectable: Inspectable;
    burnable: Burnable;
    propagator: Propagator;
    hauntable: Hauntable;
  };
  /** inst.scrapbook_anim: the clip the scrapbook shows. */
  scrapbook_anim?: string;
}

/**
 * carrot.lua fn. The client returns at the pristine boundary; the port builds the MasterSim instance. Not ported:
 * AddToRegrowthManager (standardcomponents.lua:1843, the regrowthmanager world component) and the
 * halloweenmoonmutable component (Lua 46-47, mutated into "carrat_planted" during the Halloween event).
 */
function fn(world: PlantPrefabWorld): CarrotPlantedInstance {
  const inst = new CarrotPlantedInstance(
    CARROT_PLANTED_ID,
    new SpriteState({ name: clips[CONFIG.initialClip].name, billboard: true, held: true }),
  );
  inst.AddSoundEmitter();
  inst.BindScheduler(world.scheduler);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.scrapbook_anim = CONFIG.scrapbookAnim;

  // pickable:SetUp(product, 10); remove_when_picked removes the plant after the pick, which runs the
  // onremove listener AddToRegrowthManager would have registered.
  const pickable = addComponent(
    inst,
    'pickable',
    Pickable,
    CONFIG.pickable.product,
    CONFIG.pickable.regrowTime,
    1,
    undefined,
    undefined,
    undefined,
    { scheduler: world.scheduler, onRemove: () => inst.remove() },
  );
  pickable.picksound = CONFIG.pickable.picksound;
  pickable.remove_when_picked = CONFIG.pickable.removeWhenPicked;
  pickable.quickpick = CONFIG.pickable.quickpick;

  addComponent(inst, 'inspectable', Inspectable);

  // MakeSmallBurnable + MakeSmallPropagator.
  const burn = new BurnableBinding(
    inst,
    {
      propagator: CONFIG.propagator,
      burnTime: CONFIG.burnable.burnTime,
      fxLevel: CONFIG.burnable.fxLevel,
      onIgnite: () => DefaultBurnFn(inst),
      onExtinguish: () => DefaultExtinguishFn(inst),
      onBurnt: () => DefaultBurntFn(inst, world),
    },
    world,
  );
  inst.onRemove(() => burn.dispose());

  addComponent(inst, 'hauntable', Hauntable, world.scheduler).SetHauntValue(CONFIG.hauntable.hauntValue);
  return inst;
}

/** The carrot_planted Prefab carrot.lua returns. */
export function carrotPlantedPrefabs(
  world: PlantPrefabWorld,
): Readonly<Record<typeof CARROT_PLANTED_ID, PrefabEntityDefinition<CarrotPlantedInstance>>> {
  return {
    [CARROT_PLANTED_ID]: {
      fn: () => fn(world),
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      assetOptions: { instancedAnimations: 'all', staticBillboard: true },
      rayTestOnBB: true,
    },
  };
}

export const carrotPlantedRegistration = {
  create: carrotPlantedPrefabs,
  families: { carrotPlants: definePrefabIds([CARROT_PLANTED_ID], true) },
};
