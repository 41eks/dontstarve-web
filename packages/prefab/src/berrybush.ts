import { plantWorldServices } from './worldContext';
import { definePrefabIds } from './prefabRegistration';
import { addComponent } from './components';
import { PrefabInstance, POPULATING, type PrefabEntityDefinition } from './prefabInstance';
import { SpriteState } from '@dontstarve-web/display';
import { Workable } from '../../componets/src/workable';
import { Witherable } from '../../componets/src/witherable';
import { LootDropper } from '../../componets/src/lootdropper';
import { Pickable } from './components/pickable';
import { BurnableBinding } from './treeFire';
import {
  DefaultBurnFn,
  DefaultBurntFn,
  DefaultExtinguishFn,
  MakeNoGrowInWinter,
  MakeSmallObstaclePhysics,
  MakeSnowCovered,
  SetLunarHailBuildupAmountSmall,
} from './standardcomponents';
import { groundLootSpawner } from './groundPrefab';
import { SpringGrowthMod } from './simutil';
import type { PlantPrefabWorld } from './worldContext';
import type { Propagator } from '../../componets/src/propagator';
import type { Burnable } from '../../componets/src/burnable';

export const BERRYBUSH_ID = 'berrybush' as const;
export const BERRYBUSH_ARCHIVE = 'berrybush.zip';
export const BERRYBUSH_REGROW_TIME = 3 * 480;
// Maximum before the fifth (final) transplanted pick: 3 days + 4 half-days + 2 days variance.
export const BERRYBUSH_MAX_REGROW_TIME = BERRYBUSH_REGROW_TIME + 4 * 240 + 960;
export const BERRYBUSH_SKINS = ['berrybush_cawnival', 'berrybush_mystical', 'berrybush_swamp'] as const;
const BERRY_TYPES = ['berries', 'berriesmore', 'berriesmost'] as const;

/** berrybush.lua getregentimefn_normal: evaluate randomness only when starting a new regrowth task. */
export function berrybushRegrowTime(pickable: Pickable): number {
  const maximum = pickable.maximumCycles!;
  return BERRYBUSH_REGROW_TIME + 240 * Math.max(0, maximum - (pickable.cyclesLeft ?? maximum)) + 960 * Math.random();
}

/** berrybush.lua's inst, with the components its fn adds. */
export class BerrybushInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    pickable: Pickable;
    burnable: Burnable;
    propagator: Propagator;
    lootdropper: LootDropper;
    witherable: Witherable;
  };
}

function setberries(inst: BerrybushInstance, pct?: number): void {
  const berries = pct === undefined ? undefined : pct >= 0.9 ? 'berriesmost' : pct >= 0.33 ? 'berriesmore' : 'berries';
  for (const berry_type of BERRY_TYPES) {
    if (berry_type === berries) {
      inst.sprite.showLayer(berry_type);
    } else {
      inst.sprite.hideLayer(berry_type);
    }
  }
}

function makeemptyfn(inst: BerrybushInstance): void {
  if (POPULATING) {
    inst.AnimState.PlayAnimation('idle', true);
    inst.sprite.setFrameAt(Math.random());
  } else if (inst.hasTag('withered') || inst.sprite.currentAnimation === 'dead') {
    inst.AnimState.PlayAnimation('dead_to_idle');
    inst.AnimState.PushAnimation('idle', false);
  } else {
    inst.AnimState.PlayAnimation('idle', true);
  }
  setberries(inst);
}

/**
 * cancelsetberriesonanimover hides the berries a pending setberriesonanimover would have. Every source path that
 * shows berries before this also plays a clip, so hiding them here keeps the same result.
 */
function makebarrenfn(inst: BerrybushInstance): void {
  if (!POPULATING && (inst.hasTag('withered') || inst.sprite.currentAnimation === 'idle')) {
    inst.AnimState.PlayAnimation('idle_to_dead');
    inst.AnimState.PushAnimation('dead', false);
  } else {
    inst.AnimState.PlayAnimation('dead');
  }
  setberries(inst);
}

/** The perd spawn is not ported. */
function onpickedfn(inst: BerrybushInstance): void {
  if (inst.components.pickable.IsBarren()) {
    inst.AnimState.PlayAnimation('idle_to_dead');
    inst.AnimState.PushAnimation('dead', false);
    setberries(inst);
  } else {
    // setberriesonanimover: the picked clip's animover hides the berries. A clip replacing it never sends that
    // animover, as setberries' RemoveEventCallback cancels it.
    inst.sprite.playOnce('picked', () => setberries(inst));
    inst.AnimState.PushAnimation('idle', false);
  }
}

function makefullfn(inst: BerrybushInstance): void {
  const { pickable } = inst.components;
  let anim = 'idle',
    berries: number | undefined;
  if (pickable.canBePicked) {
    berries = pickable.cyclesLeft !== undefined ? pickable.cyclesLeft / pickable.maximumCycles! : 1;
  } else if (pickable.IsBarren()) {
    anim = 'dead';
  }
  if (anim !== 'idle') {
    inst.AnimState.PlayAnimation(anim);
  } else if (POPULATING) {
    inst.AnimState.PlayAnimation('idle', true);
    inst.sprite.setFrameAt(Math.random());
  } else {
    inst.AnimState.PlayAnimation('grow');
    inst.AnimState.PushAnimation('idle', true);
  }
  setberries(inst, berries);
}

function dig_up_normal(inst: BerrybushInstance): void {
  const { pickable, witherable } = inst.components,
    lootdropper = inst.components.lootdropper!;
  if (witherable?.IsWithered() || pickable.IsBarren()) {
    lootdropper.SpawnLootPrefab('twigs', inst.position);
    lootdropper.SpawnLootPrefab('twigs', inst.position);
  } else {
    if (pickable.canBePicked) {
      lootdropper.SpawnLootPrefab(pickable.product!, inst.position);
    }
    lootdropper.SpawnLootPrefab(`dug_${inst.prefab}`, inst.position, inst.skinId ? `dug_${inst.skinId}` : undefined);
  }
  inst.remove();
}

function ontransplantfn(inst: BerrybushInstance): void {
  inst.AnimState.PlayAnimation('dead');
  setberries(inst);
  inst.components.pickable.MakeBarren();
}

/**
 * berrybush.lua createbush(name, ...) fn with normal_postinit. Not ported: the perd and its shake, hauntables,
 * MakeWaxablePlant, lunar hail buildup and the lunarthrall herd save.
 */
function fn(world: PlantPrefabWorld): BerrybushInstance {
  const inst = new BerrybushInstance(BERRYBUSH_ID, new SpriteState({ name: 'idle', billboard: true }));
  inst.BindWorld(plantWorldServices(world));
  inst.deploySmartRadius = 3;
  // MakeSmallObstaclePhysics(inst, .1) is the prefab's `physics`; it adds the blocker tag.
  inst.addTag('blocker');
  inst.addTag('bush');
  inst.addTag('plant');
  inst.addTag('renewable');
  inst.addTag('lunarplant_target');
  inst.addTag('witherable');

  setberries(inst, 1);
  inst.sprite.setFrameAt(Math.random());

  const pickable = addComponent(
    inst,
    'pickable',
    Pickable,
    'berries',
    BERRYBUSH_REGROW_TIME,
    1,
    () => onpickedfn(inst),
    undefined,
    undefined,
    {
      scheduler: world.scheduler,
      growthDuration: SpringGrowthMod(inst, world.getWatchWorldContent),
      getRegenTime: berrybushRegrowTime,
      maxCycles: 4 + Math.floor(Math.random() * 2),
      onEmpty: () => makeemptyfn(inst),
      onBarren: () => makebarrenfn(inst),
      onTransplant: () => ontransplantfn(inst),
    },
  );
  pickable.picksound = 'dontstarve/wilson/harvest_berries';
  pickable.makefullfn = () => makefullfn(inst);

  addComponent(
    inst,
    'witherable',
    Witherable,
    pickable,
    world.scheduler,
    () => world.getLocalTemperature?.(inst.position) ?? 20,
    world.rain,
  );

  // MakeLargeBurnable + MakeMediumPropagator.
  const burn = new BurnableBinding(
    inst,
    {
      propagator: 'medium',
      burnTime: 30,
      fxLevel: 4,
      onIgnite: () => DefaultBurnFn(inst),
      onExtinguish: () => DefaultExtinguishFn(inst),
      onBurnt: () => DefaultBurntFn(inst, world),
    },
    world,
  );
  inst.onRemove(() => burn.dispose());

  addComponent(inst, 'lootdropper', LootDropper, groundLootSpawner(world));
  const workable = addComponent(inst, 'workable', Workable);
  workable.SetWorkAction('DIG');
  workable.SetWorkLeft(1);

  MakeSnowCovered(inst);
  SetLunarHailBuildupAmountSmall(inst);
  MakeNoGrowInWinter(inst);

  // normal_postinit
  workable.SetOnFinishCallback(dig_up_normal);

  return inst;
}

/** berrybush.lua's createbush("berrybush", ...); berrybush2 and the juicy bush are separate source prefabs. */
export function berrybushPrefabs(
  world: PlantPrefabWorld,
): Readonly<Record<typeof BERRYBUSH_ID, PrefabEntityDefinition<BerrybushInstance>>> {
  return {
    [BERRYBUSH_ID]: {
      fn: () => fn(world),
      assets: {
        animationArchive: BERRYBUSH_ARCHIVE,
        buildArchives: [BERRYBUSH_ARCHIVE, 'snow.zip'],
        bank: 'berrybush',
        hiddenLayers: ['snow'],
      },
      assetOptions: { instancedAnimations: 'all', staticBillboard: true },
      skins: Object.fromEntries(BERRYBUSH_SKINS.map(skin => [skin, `dynamic/${skin}.zip`])),
      physics: { make: MakeSmallObstaclePhysics, radius: 0.1 },
      minimapIcon: 'berrybush.png',
    },
  };
}

export const berrybushRegistration = {
  create: berrybushPrefabs,
  families: { berrybushes: definePrefabIds([BERRYBUSH_ID], true) },
};
