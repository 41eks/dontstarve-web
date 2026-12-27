import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { GetTime } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import type { Burnable } from '../../componets/src/burnable';
import { FarmPlantTendable } from '../../componets/src/farmplanttendable';
import { FarmSoilDrinker } from '../../componets/src/farmsoildrinker';
import { Growable, type GrowthStage } from '../../componets/src/growable';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { PlantResearchable } from '../../componets/src/plantresearchable';
import type { Propagator } from '../../componets/src/propagator';
import { Timer } from '../../componets/src/timer';
import { Workable } from '../../componets/src/workable';
import { addComponent, removeComponent } from './components';
import { Pickable } from './components/pickable';
import type { FarmWorld } from './farm_plow';
import { WEED_FORGETMELOTS_CONFIG as CONFIG } from './generated/weed_forgetmelots.schema';
import type * as Lua from './generated/weed_forgetmelots.schema';
import { instLootSpawner } from './groundPrefab';
import {
  GetTaskRemaining,
  POPULATING,
  PrefabInstance,
  type EntityTask,
  type PrefabEntityDefinition,
} from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { MakeSmallBurnable, MakeSmallPropagator } from './standardcomponents';
import { WORLD_TILES } from './turfMap';
import { GetRandomMinMax, LuaMath } from './util';
import { WEED_DEFS, type WeedDef } from './weed_defs';
import type { PrefabWorldContext } from './worldContext';

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** weed_plants.lua and farm_plants.lua, at the defender they call. */
    defend_farm_plant: { readonly source: PrefabInstance; readonly target: unknown };
  }
}

export const WEED_FORGETMELOTS_ID = CONFIG.prefab;
export const WEED_FORGETMELOTS_ART = {
  animationArchive: CONFIG.archive,
  buildArchives: [CONFIG.archive, CONFIG.soilArchive],
  bank: CONFIG.bank,
};

/** TheWorld as weed_plants.lua, weed_defs.lua and forgetmelots.lua's respawner reach it. */
export interface WeedWorld
  extends Pick<FarmWorld, 'map' | 'spawnPrefab'>,
    Required<Pick<PrefabWorldContext, 'fire' | 'fx' | 'spawnGroundItem' | 'groundMap' | 'farming_manager'>>,
    Pick<PrefabWorldContext, 'worldEvents' | 'getWatchWorldContent' | 'tickingarea' | 'physics' | 'isOcean'> {}

/** The fields weed_plants.lua puts on a stage besides growable.lua's. */
export interface WeedGrowthStage extends GrowthStage {
  readonly name: 'small' | 'med' | 'full' | 'bolting';
  readonly dig_fx: 'dirt_puff';
  readonly inspect_str: 'GROWING' | 'FULL_WEED';
}

/** The fields MakeWeed's fn puts on its inst. */
export class WeedPlantInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    plantresearchable: PlantResearchable<WeedPlantInstance>;
    timer: Timer;
    farmsoildrinker: FarmSoilDrinker<WeedPlantInstance>;
    farmplanttendable: FarmPlantTendable<WeedPlantInstance>;
    growable: Growable;
    hauntable: Hauntable;
    lootdropper: LootDropper;
    workable: Workable;
    burnable: Burnable;
    propagator: Propagator;
    pickable?: Pickable;
  };
  readonly weedWorld: WeedWorld;
  readonly weed_def: WeedDef;
  /** inst._research_stage: 0 based. There is one simulation, so the net_tinybyte is a field. */
  _research_stage = 0;
  readonly plantregistrykey: string;
  declare GetPlantRegistryKey: () => string;
  declare GetResearchStage: () => number;
  declare UpdateResearchStage: (stage: number) => void;
  scrapbook_anim?: string;
  from_seed?: boolean;
  /** It has been full once: stage 1 is the picked plant from then on. */
  mature?: boolean;
  _magicgrowthtask?: EntityTask;
  magic_growth_delay?: number;
  magic_tending?: boolean;

  constructor(weed_def: WeedDef, world: WeedWorld) {
    super(weed_def.prefab, new SpriteState({ name: CONFIG.initialClip, billboard: true }));
    this.weed_def = weed_def;
    this.plantregistrykey = weed_def.prefab;
    this.weedWorld = world;
  }
}

const currentStage = (inst: WeedPlantInstance): WeedGrowthStage | undefined =>
  GROWTH_STAGES[inst.components.growable.stage - 1];

/** Lua 3-9 */
const ontendto: Lua.ontendto = (inst, _doer) => {
  // Lua 4-7
  inst.DoTaskInTime(0.5 + Math.random() * 0.5, () => {
    inst.weedWorld.fx.spawn('farm_plant_happy', inst.getPosition());
  });
  // Lua 8
  return true;
};

/** Lua 11-22 */
const call_for_reinforcements: Lua.call_for_reinforcements = (inst, target) => {
  // Lua 12
  inst.removeTag('farm_plant_defender');
  // Lua 14-15
  const defenders = inst.TheSim.FindEntities(inst.getPosition(), dstUnitsToWorld(CONFIG.defenderSearchDist), [
    'farm_plant_defender',
  ]);
  // Lua 16-21
  for (const defender of defenders) {
    if (defender.components.burnable === undefined || !defender.components.burnable.burning.value) {
      defender.PushEvent('defend_farm_plant', { source: inst, target });
      break;
    }
  }
};

/** Lua 24-30 */
const UpdateResearchStage: Lua.UpdateResearchStage = (inst, stage) => {
  // Lua 25-27: stage 3 + mature = picked state
  if (stage === 1 && inst.mature) {
    stage = inst.weed_def.plantregistryinfo.length;
  }
  // Lua 29: to make it a 0 a based range
  inst._research_stage = stage - 1;
};

/** Lua 32-34 */
const GetResearchStage: Lua.GetResearchStage = inst => inst._research_stage + 1;

/** Lua 36-38 */
const GetPlantRegistryKey: Lua.GetPlantRegistryKey = inst => inst.plantregistrykey;

/** Lua 40-45. Lua 41: this world always has its farming_manager. */
const ConsumeNutrients: Lua.ConsumeNutrients = inst => {
  // Lua 42-43
  inst.weedWorld.farming_manager.CycleNutrientsAtPoint(
    inst.getPosition(),
    inst.weed_def.nutrient_consumption,
    undefined,
  );
};

/** Lua 47-51 */
const TryGrowResume: Lua.TryGrowResume = inst => {
  // Lua 48
  if (
    inst.components.growable !== undefined &&
    (inst.components.burnable === undefined || !inst.components.burnable.IsBurning())
  ) {
    // Lua 49
    inst.components.growable.Resume();
  }
};

/** Lua 53-79 */
const dig_up: Lua.dig_up = (inst, worker) => {
  // Lua 54-56
  if (inst.components.lootdropper !== undefined) {
    inst.components.lootdropper.DropLoot();
  }
  // Lua 58
  call_for_reinforcements(inst, worker);
  // Lua 60
  const pos = inst.getPosition().clone();
  // Lua 61-66
  if (inst.components.growable !== undefined) {
    const stage_data = currentStage(inst);
    if (stage_data !== undefined && stage_data.dig_fx !== undefined) {
      inst.weedWorld.fx.spawn(stage_data.dig_fx, pos);
    }
  }
  // Lua 68: TheWorld.Map:GetTileAtPoint(x, y, z)
  const { groundMap } = inst.weedWorld;
  if (groundMap.tileIdAtCell(...groundMap.tileCoordsAtPoint(pos)) === WORLD_TILES.FARMING_SOIL) {
    // Lua 69-71
    const soil = inst.weedWorld.spawnPrefab('farm_soil', pos);
    soil.PushEvent('breaksoil');
  }
  // Lua 74-76
  if (inst.weed_def.ondigup !== undefined) {
    inst.weed_def.ondigup(inst, worker);
  }
  // Lua 78
  inst.remove();
};

/** Lua 81-88 */
const onburnt: Lua.onburnt = inst => {
  // Lua 82
  instLootSpawner(inst)('ash', inst.getPosition());
  // Lua 83-85
  if (inst.components.lootdropper !== undefined) {
    inst.components.lootdropper.DropLoot();
  }
  // Lua 87
  inst.remove();
};

/** Lua 90-94 */
const onignite: Lua.onignite = (inst, _source, _doer) => {
  // Lua 91-93
  if (inst.components.growable !== undefined) {
    inst.components.growable.Pause();
  }
};

/** Lua 96-98 */
const onextinguish: Lua.onextinguish = inst => {
  TryGrowResume(inst);
};

/** Lua 100-102 */
const GetDrinkRate: Lua.GetDrinkRate = inst => inst.weed_def.moisture.drink_rate;

/** Lua 104-109. The closure in MakeWeed's fn gives it lootdropper.inst (Lua 105). */
const SetupLoot =
  (inst: WeedPlantInstance): Lua.SetupLoot =>
  lootdropper => {
    // Lua 106-108
    if (inst.components.pickable !== undefined) {
      lootdropper.SetLoot(inst.weed_def.product === undefined ? [] : [inst.weed_def.product]);
    }
  };

/** Lua 111-122 */
const PlayStageAnim: Lua.PlayStageAnim = (inst, anim, custom_pre) => {
  // Lua 112
  if (POPULATING || inst.IsAsleep()) {
    // Lua 113
    inst.AnimState.PlayAnimation(`crop_${anim}`, true);
    // Lua 114: GetCurrentAnimationNumFrames is the recorded bank's, so it needs no loaded art.
    const { frames } = CONFIG.clips[`crop_${anim}` as keyof typeof CONFIG.clips];
    inst.sprite.setFrame(LuaMath.random(frames) - 1);
  } else if (custom_pre !== undefined) {
    // Lua 115-117
    inst.AnimState.PlayAnimation(custom_pre, false);
    inst.AnimState.PushAnimation(`crop_${anim}`, true);
  } else {
    // Lua 119-120
    inst.AnimState.PlayAnimation(`grow_${anim}`, false);
    inst.AnimState.PushAnimation(`crop_${anim}`, true);
  }
};

/** Lua 124-131 */
const OnPickablePicked: Lua.OnPickablePicked = (inst, doer) => {
  // Lua 125
  call_for_reinforcements(inst, doer);
  // Lua 127-130
  if (inst.components.growable !== undefined) {
    inst.components.growable.SetStage(1);
    inst.components.growable.StartGrowing();
  }
};

/** Lua 133-145 */
const MakePickable: Lua.MakePickable = (inst, enable) => {
  // Lua 134-135
  if (!enable) {
    removeComponent(inst, 'pickable');
  } else {
    // Lua 137-139
    const pickable = inst.components.pickable ?? addComponent(inst, 'pickable', Pickable, undefined, undefined);
    // Lua 140
    pickable.onpickedfn = (_inst, picker) => OnPickablePicked(inst, picker);
    // Lua 141
    pickable.SetUp(undefined);
    // Lua 142
    pickable.use_lootdropper_for_product = true;
    // Lua 143
    pickable.picksound = CONFIG.pickable.picksound;
  }
};

/** Lua 147-152 */
const GetGrowTime: Lua.GetGrowTime = (inst, _stage_num, stage_data) => {
  // Lua 148
  const grow_time = stage_data.name === 'bolting' ? undefined : inst.weed_def.grow_time[stage_data.name];
  // Lua 149-151
  if (grow_time !== undefined) {
    return GetRandomMinMax(grow_time[0], grow_time[1]);
  }
  return undefined;
};

/** Lua 154-162 */
const MakePlantedSeed: Lua.MakePlantedSeed = (inst, seed_state) => {
  if (seed_state) {
    // Lua 156-157
    inst.addTag('planted_seed');
    inst.removeTag('farm_plant_killjoy');
  } else {
    // Lua 159-160
    inst.removeTag('planted_seed');
    inst.addTag('farm_plant_killjoy');
  }
};

/** Lua 164-172 */
const UpdateSpreading: Lua.UpdateSpreading = (inst, stage_data) => {
  const { spread } = inst.weed_def;
  // Lua 165
  if (spread !== undefined) {
    if (spread.stage !== stage_data.name) {
      // Lua 167
      inst.components.timer.StopTimer('spread');
    } else if (!inst.components.timer.TimerExists('spread')) {
      // Lua 169
      inst.components.timer.StartTimer('spread', spread.time_min + Math.random() * spread.time_var);
    }
  }
};

// Not ported (Lua 174-178): weed_forgetmelots' def has no OnMakeFullFn; the ivy and the fire nettle have.
// /** Lua 174-178 */
// const MakeFull: Lua.MakeFull = (inst, is_full) => {
//   if inst.weed_def.OnMakeFullFn ~= nil then
//     inst.weed_def.OnMakeFullFn(inst, is_full)
//   end
// };

/** Lua 180-279. MakeFull(inst, ...) (Lua 193, 218, 237, 264) is not ported: see above. */
const GROWTH_STAGES: readonly WeedGrowthStage[] = [
  {
    name: 'small',
    time: GetGrowTime,
    // Lua 185-189
    pregrowfn(inst: WeedPlantInstance) {
      if (!inst.mature) {
        ConsumeNutrients(inst);
      }
    },
    // Lua 190-205
    fn(inst: WeedPlantInstance, stage, stage_data: WeedGrowthStage) {
      MakePlantedSeed(inst, false);
      MakePickable(inst, false);
      UpdateSpreading(inst, stage_data);
      inst.components.farmplanttendable.SetTendable(true);
      inst.components.growable.magicgrowable = true;

      inst.UpdateResearchStage(stage);

      if (inst.mature) {
        PlayStageAnim(inst, 'picked', undefined);
      } else {
        PlayStageAnim(inst, 'small', undefined);
      }
    },
    dig_fx: 'dirt_puff',
    inspect_str: 'GROWING',
  },
  {
    name: 'med',
    time: GetGrowTime,
    // Lua 212-214
    pregrowfn(inst: WeedPlantInstance) {
      ConsumeNutrients(inst);
    },
    // Lua 215-225
    fn(inst: WeedPlantInstance, stage, stage_data: WeedGrowthStage) {
      MakePlantedSeed(inst, false);
      MakePickable(inst, false);
      UpdateSpreading(inst, stage_data);
      inst.components.farmplanttendable.SetTendable(true);
      inst.components.growable.magicgrowable = true;

      inst.UpdateResearchStage(stage);
      PlayStageAnim(inst, 'med', inst.mature ? CONFIG.clips.picked_to_med.name : undefined);
    },
    dig_fx: 'dirt_puff',
    inspect_str: 'GROWING',
  },
  {
    name: 'full',
    time: GetGrowTime,
    // Lua 232-234
    pregrowfn(inst: WeedPlantInstance) {
      ConsumeNutrients(inst);
    },
    // Lua 235-253
    fn(inst: WeedPlantInstance, stage, stage_data: WeedGrowthStage) {
      MakePickable(inst, inst.weed_def.product !== undefined);
      UpdateSpreading(inst, stage_data);
      inst.components.farmplanttendable.SetTendable(false);

      inst.UpdateResearchStage(stage);

      if (!inst.weed_def.grow_time.full) {
        inst.components.growable.StopGrowing();
        inst.components.growable.magicgrowable = false;
      } else {
        inst.components.growable.magicgrowable = true;
      }

      PlayStageAnim(inst, 'full', undefined);

      inst.mature = true;
    },
    dig_fx: 'dirt_puff',
    inspect_str: 'FULL_WEED',
  },
  {
    name: 'bolting',
    // Lua 259-261
    pregrowfn(inst: WeedPlantInstance) {
      ConsumeNutrients(inst);
    },
    // Lua 262-275
    fn(inst: WeedPlantInstance, stage, stage_data: WeedGrowthStage) {
      MakePickable(inst, false);
      UpdateSpreading(inst, stage_data);
      inst.components.farmplanttendable.SetTendable(false);

      inst.UpdateResearchStage(stage);

      inst.components.growable.StopGrowing();
      inst.components.growable.magicgrowable = false;
      PlayStageAnim(inst, 'bloomed', undefined);

      inst.mature = true;
    },
    dig_fx: 'dirt_puff',
    inspect_str: 'FULL_WEED',
  },
];

// Lua 281
const FIND_SOIL_TAG = ['soil'];

/** Lua 283-334 */
const OnTrySpread: Lua.OnTrySpread = inst => {
  // Lua 284-285
  let min_delay_mult = 1;
  const spread = inst.weed_def.spread!;
  const { map } = inst.weedWorld;
  const tooclose_dist = dstUnitsToWorld(spread.tooclose_dist);
  /** #TheSim:FindEntities(_x, 0, _z, spread.tooclose_dist, inst.weed_def.sameweedtags) == 0 */
  const noSameWeed = (point: Vector3) =>
    inst.TheSim.FindEntities(point, tooclose_dist, inst.weed_def.sameweedtags).length === 0;

  // Lua 287-288
  const pos = inst.getPosition().clone();
  const soils = inst.TheSim.FindEntities(pos, dstUnitsToWorld(spread.tilled_dist), FIND_SOIL_TAG);

  // Lua 290-292
  let spawn: Vector3 | undefined;
  let in_soil = false;
  // Lua 293
  if (soils.length > 0) {
    // Lua 294-295
    const offset = LuaMath.random(soils.length);
    const MAX_TRIES = 3;
    // Lua 296
    for (let i = 1; i <= Math.min(soils.length, MAX_TRIES); i++) {
      // Lua 297-298: `_i` counts from 1 in Lua.
      const soil = soils[(i + offset) % soils.length]!;
      const soil_pos = soil.getPosition().clone();
      // Lua 300
      if (pos.distanceToSquared(soil_pos) > tooclose_dist * tooclose_dist && noSameWeed(soil_pos)) {
        // Lua 301-304
        spawn = soil_pos;
        soil.remove();
        in_soil = true;
        break;
      }
    }
  }
  // Lua 308
  if (spawn === undefined) {
    // Lua 309-310
    let t = LuaMath.random() * 360;
    const MAX_TRIES = 3;
    // Lua 311
    for (let i = 1; i <= MAX_TRIES; i++) {
      // Lua 312-313
      const r = dstUnitsToWorld(spread.ground_dist + Math.sqrt(LuaMath.random()) * spread.ground_dist_var);
      t = t + 360 / MAX_TRIES;
      // Lua 314: the source gives math.cos and math.sin its degrees.
      const point = new Vector3(pos.x + r * Math.cos(t), 0, pos.z + r * Math.sin(t));
      // Lua 316
      if (map.CanTillSoilAtPoint(point) && noSameWeed(point)) {
        // Lua 317-319
        spawn = point;
        map.CollapseSoilAtPoint(spawn);
        break;
      }
    }
  }
  // Lua 324
  if (spawn !== undefined) {
    // Lua 325-327
    const new_weed = inst.weedWorld.spawnPrefab(inst.prefab, spawn);
    new_weed.PushEvent('on_planted', { in_soil, doer: inst });
    // Lua 329
    min_delay_mult = 2;
  }
  // Lua 332
  return spread.time_min * min_delay_mult + Math.random() * spread.time_var;
};

/** Lua 336-347 */
const timerdone: Lua.timerdone = (inst, data) => {
  // Lua 338-341: OnTrySpread always returns its retry time.
  if (data.name === 'spread') {
    const retry_time = OnTrySpread(inst);
    inst.components.timer.StartTimer('spread', retry_time);
  }
  // Not ported (Lua 343-345): weed_forgetmelots' def has no OnTimerDoneFn.
  //   if inst.weed_def.OnTimerDoneFn ~= nil then
  //     inst.weed_def.OnTimerDoneFn(inst, data)
  //   end
};

/** Lua 349-353 */
const on_planted: Lua.on_planted = (inst, data) => {
  if (data !== undefined && !data.in_soil) {
    // Lua 351
    PlayStageAnim(inst, 'small', CONFIG.clips.seedless_to_small.name);
  }
};

/** Lua 355-401 */
const domagicgrowthfn: Lua.domagicgrowthfn = inst => {
  // Lua 356-359
  if (inst._magicgrowthtask !== undefined) {
    inst._magicgrowthtask.Cancel();
    inst._magicgrowthtask = undefined;
  }
  // Lua 361-366
  if (inst.magic_growth_delay !== undefined) {
    inst.addTag('magicgrowth');
    inst._magicgrowthtask = inst.DoTaskInTime(inst.magic_growth_delay, domagicgrowthfn);
    inst.magic_growth_delay = undefined;
    return true;
  }
  // Lua 368
  TryGrowResume(inst);

  const { growable } = inst.components;
  const timer = growable.timer.value;
  // Lua 370: growable:IsGrowing(), whose targettime Lua 372 reads.
  if (timer.status === 'scheduled') {
    // Lua 371-377
    if (inst.components.farmsoildrinker !== undefined) {
      const remaining_time = timer.targettime - GetTime();
      const drink = remaining_time * inst.components.farmsoildrinker.GetMoistureRate();
      inst.weedWorld.farming_manager.AddSoilMoistureAtPoint(inst.getPosition(), drink);
    }
    // Lua 379
    const magic_tending = inst.magic_tending;
    // Lua 381
    growable.DoGrowth();
    // Lua 382-385
    if (magic_tending && inst.components.farmplanttendable) {
      inst.components.farmplanttendable.TendTo();
      inst.magic_tending = true;
    }
    if (inst.components.pickable === undefined) {
      // Lua 388-389
      inst.addTag('magicgrowth');
      inst._magicgrowthtask = inst.DoTaskInTime(3 + Math.random(), domagicgrowthfn);
    } else {
      // Lua 391-392
      inst.removeTag('magicgrowth');
      inst.magic_tending = undefined;
    }
    // Lua 395
    return true;
  }
  // Lua 398-400
  inst.removeTag('magicgrowth');
  inst.magic_tending = undefined;
  return false;
};

/** Lua 403-410 */
const GetStatus: Lua.GetStatus = inst => {
  // Lua 404-406
  if (inst.components.burnable !== undefined && inst.components.burnable.IsBurning()) {
    return 'BURNING';
  }
  // Lua 408-409
  const stage_data = currentStage(inst);
  return stage_data !== undefined ? stage_data.inspect_str : undefined;
};

// Not ported (Lua 412-425): there is no ThePlantRegistry to know a plant's name.
// /** Lua 412-425 */
// const GetDisplayName: Lua.GetDisplayName = inst => {
//   local plantregistryinfo = inst.weed_def.plantregistryinfo
//   if plantregistryinfo == nil then
//     return nil
//   end
//   local registry_key = inst:GetPlantRegistryKey()
//   local research_stage = inst:GetResearchStage()
//
//   local player_is_farmplantidentifier = (ThePlayer ~= nil and ThePlayer:HasTag("farmplantidentifier"))
//   local knows_plant_name = (player_is_farmplantidentifier or ThePlantRegistry:KnowsPlantName(registry_key, plantregistryinfo, research_stage))
//
//   return (not knows_plant_name and STRINGS.NAMES.FARM_PLANT_UNKNOWN)
//     or nil
// };

/** Lua 427-429 */
const plantresearchfn: Lua.plantresearchfn = inst => [inst.GetPlantRegistryKey(), inst.GetResearchStage()];

/** Lua 431-439 */
const OnSave: Lua.OnSave = (inst, data) => {
  // Lua 432-433: a nil field leaves no key.
  if (inst.from_seed !== undefined) {
    data.from_seed = inst.from_seed;
  }
  if (inst.mature !== undefined) {
    data.mature = inst.mature;
  }
  // Lua 435-438
  if (inst._magicgrowthtask !== undefined) {
    data.magicgrowthtime = GetTaskRemaining(inst._magicgrowthtask);
    if (inst.magic_tending !== undefined) {
      data.magic_tending = inst.magic_tending;
    }
  }
};

/** Lua 441-446 */
const OnPreLoad: Lua.OnPreLoad = (inst, data) => {
  if (data !== undefined) {
    inst.from_seed = data.from_seed;
    inst.mature = data.mature;
  }
};

/** Lua 448-457 */
const OnLoad: Lua.OnLoad = (inst, data) => {
  if (data !== undefined && data.magicgrowthtime !== undefined) {
    // Lua 450-452
    if (inst._magicgrowthtask !== undefined) {
      inst._magicgrowthtask.Cancel();
    }
    // Lua 453-455
    inst._magicgrowthtask = inst.DoTaskInTime(data.magicgrowthtime, domagicgrowthfn);
    inst.magic_tending = data.magic_tending;
    inst.addTag('magicgrowth');
  }
};

/** Lua 459-600: MakeWeed(weed_def)'s Prefab fn. */
const MakeWeed =
  (weed_def: WeedDef) =>
  (world: WeedWorld): WeedPlantInstance => {
    // Lua 489-498: the bank, the build and soil01 are the definition's assets.
    const inst = new WeedPlantInstance(weed_def, world);
    inst.BindWorld({
      fire: world.fire,
      fx: world.fx,
      worldEvents: world.worldEvents,
      farming_manager: world.farming_manager,
      groundMap: world.groundMap,
      getWatchWorldContent: world.getWatchWorldContent,
      tickingarea: world.tickingarea,
      physics: world.physics,
      spawnGroundItem: world.spawnGroundItem,
      isOcean: world.isOcean,
    });

    // Lua 500: match visuals, seeds use CUSTOM spacing
    inst.deploySmartRadius = dstUnitsToWorld(CONFIG.deploySmartRadius);
    // Lua 501
    inst.physicsRadiusOverride = CONFIG.physicsRadiusOverride;

    // Lua 503-519. Not ported (Lua 512-516): weed_forgetmelots' def has no extra_tags.
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }

    // Lua 521-522, 528: _research_stage, plantregistrykey and weed_def are the instance's fields.
    // Lua 523-524. Not ported (Lua 526): see GetDisplayName.
    inst.GetPlantRegistryKey = () => GetPlantRegistryKey(inst);
    inst.GetResearchStage = () => GetResearchStage(inst);
    // Not ported (Lua 530-534): SetPristine and the client return; there is one simulation.

    // Lua 536-537: the overridden soil is the definition's.
    inst.scrapbook_anim = CONFIG.scrapbookAnim;

    // Lua 539
    inst.UpdateResearchStage = stage => UpdateResearchStage(inst, stage);

    // Lua 541-543
    const inspectable = addComponent(inst, 'inspectable', Inspectable);
    inspectable.getstatus = () => GetStatus(inst);
    inspectable.nameoverride = CONFIG.nameoverride;

    // Lua 545-546
    addComponent(inst, 'plantresearchable', PlantResearchable<WeedPlantInstance>).SetResearchFn(plantresearchfn);

    // Lua 548-549
    addComponent(inst, 'timer', Timer);
    inst.ListenForEvent('timerdone', timerdone);

    // Lua 551-552
    addComponent(inst, 'farmsoildrinker', FarmSoilDrinker<WeedPlantInstance>).getdrinkratefn = GetDrinkRate;

    // Lua 554-555
    addComponent(inst, 'farmplanttendable', FarmPlantTendable<WeedPlantInstance>).ontendtofn = ontendto;

    // Lua 557-563
    const growable = addComponent(inst, 'growable', Growable, world.getWatchWorldContent);
    growable.growoffscreen = true;
    growable.stages = GROWTH_STAGES;
    growable.SetStage(1);
    growable.StartGrowing();
    growable.domagicgrowthfn = () => domagicgrowthfn(inst);
    growable.magicgrowable = true;

    // Lua 565-566
    addComponent(inst, 'hauntable', Hauntable).SetHauntValue(CONFIG.hauntable.hauntValue);

    // Lua 568-569
    addComponent(inst, 'lootdropper', LootDropper, instLootSpawner(inst)).SetLootSetupFn(SetupLoot(inst));

    // Lua 571-574
    const workable = addComponent(inst, 'workable', Workable<WeedPlantInstance>);
    workable.SetWorkAction(CONFIG.workable.action);
    workable.SetWorkLeft(CONFIG.workable.workLeft);
    workable.SetOnFinishCallback(dig_up);

    // Lua 576-582: weed_forgetmelots' def is not fireproof.
    MakeSmallBurnable(inst);
    MakeSmallPropagator(inst);
    inst.components.burnable.SetOnBurntFn(() => onburnt(inst));
    inst.components.burnable.SetOnIgniteFn((_inst, source, doer) => onignite(inst, source, doer));
    inst.components.burnable.SetOnExtinguishFn(() => onextinguish(inst));

    // Not ported (Lua 584): MakeWaxablePlant(inst): the weed_forgetmelots_waxed it becomes is not ported.

    // Lua 586-588
    inst.OnSave = OnSave;
    inst.OnPreLoad = OnPreLoad;
    inst.OnLoad = OnLoad;

    // Not ported (Lua 590-592): weed_forgetmelots' def has no masterpostinit.
    //   if weed_def.masterpostinit ~= nil then
    //     weed_def.masterpostinit(inst)
    //   end

    // Lua 594
    inst.ListenForEvent('on_planted', on_planted);

    // Lua 596
    return inst;
  };

/** Lua 603-610: the prefabs of WEED_DEFS. */
export function weedPlantPrefabs(
  world: WeedWorld,
): Readonly<Record<typeof WEED_FORGETMELOTS_ID, PrefabEntityDefinition<WeedPlantInstance>>> {
  const { symbol, sourceSymbol } = CONFIG.soilOverride;
  return {
    [WEED_FORGETMELOTS_ID]: {
      fn: () => MakeWeed(WEED_DEFS.weed_forgetmelots)(world),
      assets: {
        ...WEED_FORGETMELOTS_ART,
        symbolOverrides: { [symbol]: { archive: CONFIG.soilArchive, symbol: sourceSymbol } },
      },
    },
  };
}

export const weedPlantRegistration = {
  create: weedPlantPrefabs,
  families: { weedPlants: definePrefabIds([WEED_FORGETMELOTS_ID], true) },
};
