import { SpriteState } from '@dontstarve-web/display';
import type { Burnable } from '../../componets/src/burnable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import type { Propagator } from '../../componets/src/propagator';
import { SanityAura } from '../../componets/src/sanityaura';
import { addComponent } from './components';
import { Pickable } from './components/pickable';
import {
  FLOWER_EVIL_CONFIG as CONFIG,
  type onload as OnLoadFn,
  type onpickedfn as OnPickedFn,
  type onsave as OnSaveFn,
} from './generated/flower_evil.schema';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { MakeHauntableIgnite, MakeSmallBurnable, MakeSmallPropagator } from './standardcomponents';
import { plantWorldServices, type PlantPrefabWorld } from './worldContext';

export const FLOWER_EVIL_ID = CONFIG.prefab;
export const FLOWER_EVIL_ARCHIVE = CONFIG.archive;
/** flower_evil.lua `names`. */
export const FLOWER_EVIL_ANIMATIONS = CONFIG.names;
export const FLOWER_EVIL_REGROW_TIME = CONFIG.pickable.regrowTime;

/** The fields flower_evil.lua puts on its inst. */
export class FlowerEvilInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    sanityaura: SanityAura;
    pickable: Pickable;
    burnable: Burnable;
    propagator: Propagator;
    hauntable: Hauntable;
  };
  /** inst.animname: the clip fn drew or onload restored, which onsave writes. */
  animname!: string;
  pickupsound?: string;
  scrapbook_anim?: string;
  scrapbook_removedeps?: readonly string[];
}

/** Lua 14-16. */
const onsave: OnSaveFn = (inst, data) => {
  data.variant = { anim: inst.animname };
};

/** Lua 18-23. */
const onload: OnLoadFn = (inst, data) => {
  if (data?.variant?.anim !== undefined) {
    inst.animname = data.variant.anim;
    inst.AnimState.PlayAnimation(inst.animname);
  }
};

/** Lua 25-33. */
const onpickedfn: OnPickedFn = (_inst, picker) => {
  if (picker?.components.sanity) {
    if (picker.components.skilltreeupdater?.IsActivated(CONFIG.pickSanity.skill)) {
      picker.components.sanity.DoDelta(CONFIG.pickSanity.skillDelta);
    } else {
      picker.components.sanity.DoDelta(CONFIG.pickSanity.delta);
    }
  }
};

/** Lua 35-88. The client returns at the pristine boundary (Lua 54-56); the port builds the MasterSim instance. */
function fn(world: PlantPrefabWorld): FlowerEvilInstance {
  // Lua 42-43: the bank and build are the definition's assets. No clip plays until Lua 61.
  const inst = new FlowerEvilInstance(
    FLOWER_EVIL_ID,
    new SpriteState({ name: CONFIG.names[0], none: true, billboard: true }),
  );
  inst.BindWorld(plantWorldServices(world));
  inst.scrapbook_anim = CONFIG.scrapbook.anim;
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.pickupsound = CONFIG.pickupSound;
  inst.scrapbook_removedeps = CONFIG.scrapbook.removedeps;

  // Lua 60-61: names[math.random(#names)]
  inst.animname = CONFIG.names[Math.floor(Math.random() * CONFIG.names.length)];
  inst.AnimState.PlayAnimation(inst.animname);

  addComponent(inst, 'inspectable', Inspectable);

  addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.sanityAura;

  const pickable = addComponent(
    inst,
    'pickable',
    Pickable,
    undefined,
    undefined,
    1,
    // pickable.onpickedfn(inst, picker): the picking entity, not the inventory adapter Pick receives.
    doer => onpickedfn(inst, doer?.picker),
    undefined,
    undefined,
    { onRemove: () => inst.remove() },
  );
  pickable.picksound = CONFIG.pickable.picksound;
  pickable.SetUp(CONFIG.pickable.product, CONFIG.pickable.regrowTime);
  pickable.remove_when_picked = CONFIG.pickable.removeWhenPicked;
  pickable.quickpick = CONFIG.pickable.quickpick;
  pickable.wildfirestarter = CONFIG.pickable.wildfirestarter;

  // Lua 78-81
  MakeSmallBurnable(inst);
  MakeSmallPropagator(inst);
  MakeHauntableIgnite(inst);

  inst.OnSave = onsave;
  inst.OnLoad = onload;
  return inst;
}

/** The Prefab flower_evil.lua returns. */
export function flowerEvilPrefabs(
  world: PlantPrefabWorld,
): Readonly<Record<typeof FLOWER_EVIL_ID, PrefabEntityDefinition<FlowerEvilInstance>>> {
  return {
    [FLOWER_EVIL_ID]: {
      fn: () => fn(world),
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      assetOptions: { instancedAnimations: 'all', staticBillboard: true },
      rayTestOnBB: CONFIG.rayTestOnBB,
    },
  };
}

export const flowerEvilRegistration = {
  create: flowerEvilPrefabs,
  families: { evilFlowers: definePrefabIds([FLOWER_EVIL_ID], true) },
};
