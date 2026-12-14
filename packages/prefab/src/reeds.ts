import { plantWorldServices } from './worldContext';
import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { SpriteState } from '@dontstarve-web/display';
import { Pickable } from './components/pickable';
import { Inspectable } from '../../componets/src/inspectable';
import { Fuel } from '../../componets/src/fuel';
import { Hauntable } from '../../componets/src/hauntable';
import { BurnableBinding } from './treeFire';
import { DefaultBurnFn, DefaultExtinguishFn, DefaultBurntFn, MakeNoGrowInWinter } from './standardcomponents';
import type { PlantPrefabWorld } from './worldContext';
import type { Propagator } from '../../componets/src/propagator';
import type { Burnable } from '../../componets/src/burnable';
import { REEDS_CONFIG as CONFIG } from './generated/reeds.schema';

export const REEDS_ID = CONFIG.prefab;
/** Asset("ANIM", ...): SetBank("grass")'s archive and SetBuild("reeds")'s. */
export const REEDS_ANIM_ARCHIVE = CONFIG.archive;
export const REEDS_BUILD_ARCHIVE = CONFIG.buildArchive;
/** tuning.lua REEDS_REGROW_TIME: total_day_time * 3. */
export const REEDS_REGROW_TIME = CONFIG.regrowTime;
const { clips } = CONFIG;

/** reeds.lua MakeReeds fn. */
export class ReedsInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    pickable: Pickable;
    inspectable: Inspectable;
    fuel: Fuel;
    burnable: Burnable;
    propagator: Propagator;
    hauntable: Hauntable;
  };
}

/** pickable.onpickedfn: the pickup sound, then picking -> picked. */
function onpickedfn(inst: ReedsInstance): void {
  inst.SoundEmitter!.PlaySound(CONFIG.pickable.picksound);
  inst.AnimState.PlayAnimation(clips.picking.name);
  inst.AnimState.PushAnimation(clips.picked.name);
}

/** pickable.onregenfn: grow -> looping idle. */
function onregenfn(inst: ReedsInstance): void {
  inst.AnimState.PlayAnimation(clips.grow.name);
  inst.AnimState.PushAnimation(clips.idle.name, true);
}

/** pickable.makeemptyfn: what a picked reed loads (and empties) into. */
function makeemptyfn(inst: ReedsInstance): void {
  inst.AnimState.PlayAnimation(clips.picked.name);
}

/**
 * reeds.lua MakeReeds("reeds", "reeds", "reeds.png") fn, for loading, drawing and saving. Not ported:
 * AddToRegrowthManager's onremove / despawnedfromhaunt listeners, and MakeHauntableIgnite's SetOnHauntFn (a released
 * no-op that returns false).
 */
function fn(world: PlantPrefabWorld): ReedsInstance {
  // SetBank("grass"), SetBuild("reeds"), PlayAnimation("idle", true).
  const inst = new ReedsInstance(REEDS_ID, new SpriteState({ name: clips[CONFIG.initialClip].name, billboard: true }));
  inst.AddSoundEmitter();
  inst.BindWorld(plantWorldServices(world));
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  inst.sprite.setFrameAt(Math.random());
  const colour = CONFIG.colour.base + Math.random() * CONFIG.colour.spread;
  inst.AnimState.SetMultColour(colour, colour, colour, 1);

  const pickable = addComponent(
    inst,
    'pickable',
    Pickable,
    undefined,
    undefined,
    1,
    () => onpickedfn(inst),
    () => onregenfn(inst),
    undefined,
    {
      scheduler: world.scheduler,
      onEmpty: () => makeemptyfn(inst),
    },
  );
  pickable.picksound = CONFIG.pickable.picksound;
  pickable.SetUp(CONFIG.pickable.product, CONFIG.regrowTime);

  addComponent(inst, 'inspectable', Inspectable);

  addComponent(inst, 'fuel', Fuel).fuelvalue = CONFIG.fuel;

  // MakeSmallBurnable(inst, TUNING.SMALL_FUEL) + MakeSmallPropagator(inst).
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
  MakeNoGrowInWinter(inst);
  // MakeHauntableIgnite(inst), without SetOnHauntFn.
  addComponent(inst, 'hauntable', Hauntable, world.scheduler).SetCooldown(CONFIG.hauntable.cooldown);
  return inst;
}

/** The reeds Prefab reeds.lua returns. */
export function reedsPrefabs(
  world: PlantPrefabWorld,
): Readonly<Record<typeof REEDS_ID, PrefabEntityDefinition<ReedsInstance>>> {
  return {
    [REEDS_ID]: {
      fn: () => fn(world),
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.buildArchive],
        bank: CONFIG.bank,
      },
      // The idle loop instanced, each reed keeping its own frame; SetMultColour needs the batch's colour attribute.
      assetOptions: { instancedAnimations: 'all', staticBillboard: true, colour: [1, 1, 1] },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const reedsRegistration = {
  create: reedsPrefabs,
  families: { reeds: definePrefabIds([REEDS_ID], true) },
};
