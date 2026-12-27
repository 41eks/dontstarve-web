import type { ReadonlyVector3 } from '@dontstarve-web/animation/transformRoot';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import {
  createMemo,
  createRenderEffect,
  GetTime,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
  type SeasonState,
} from '@dontstarve-web/signals';
import type { Burnable } from '../../componets/src/burnable';
import type { FarmingManager } from '../../componets/src/farming_manager';
import { FARM_PLANT_STRESS, FarmPlantStress } from '../../componets/src/farmplantstress';
import { FarmPlantTendable } from '../../componets/src/farmplanttendable';
import { FarmSoilDrinker } from '../../componets/src/farmsoildrinker';
import { Growable, type GrowthStage } from '../../componets/src/growable';
import { Hauntable } from '../../componets/src/hauntable';
import { HerdMember } from '../../componets/src/herdmember';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LootDropper, type LootSpawn } from '../../componets/src/lootdropper';
import { PlantResearchable } from '../../componets/src/plantresearchable';
import { GetDescription, STRINGS } from '../../componets/src/stringutil';
import { Workable } from '../../componets/src/workable';
import { animationTiming } from './animationTimings';
import { addComponent, removeComponent } from './components';
import { Pickable } from './components/pickable';
import { FARM_PLANTS_CONFIG as CONFIG } from './generated/farm_plants.schema';
import type * as Lua from './generated/farm_plants.schema';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import type { SpawnGroundItem } from './groundPrefab';
import { herdSpawn } from './herds';
import {
  GetTaskRemaining,
  POPULATING,
  PrefabInstance,
  type EntityTask,
  type PrefabEntityDefinition,
} from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import type { SoundEventPath } from './sound';
import { MakeSmallBurnable, MakeSmallPropagator } from './standardcomponents';
import type { FireFxHost } from './treeFire';
import { WORLD_TILES } from './turfMap';
import { GetRandomMinMax, weighted_random_choice } from './util';
import { SEED_WEIGHTS } from './veggies';
declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** farm_plants.lua randomseed_become_identified, at the doer. */
    idplantseed: undefined;
  }
}

import type { WeedPlantInstance } from './weed_plants';
import type { PrefabWorldContext, WorldEventEmitter } from './worldContext';
import type { WorldFx } from './world_fx';

const { tuning } = CONFIG;

export type FarmPlantId = keyof typeof CONFIG.plants;
export const FARM_PLANT_IDS = Object.keys(CONFIG.plants) as FarmPlantId[];
export const FARM_PLANT_RANDOMSEED_ID = CONFIG.plants.farm_plant_randomseed.prefab;

type Season = SeasonState['season'];
type TimeRange = readonly [number, number];

/** farm_plant_defs.lua's PLANT_DEFS entry MakePlant builds a prefab from. */
export interface FarmPlantDef {
  readonly prefab: FarmPlantId;
  readonly bank: keyof typeof CONFIG.banks;
  readonly build: string;
  readonly plantTypeTag: string;
  readonly isRandomseed?: boolean;
  readonly fireproof?: boolean;
  readonly product?: string;
  readonly productOversized?: string;
  readonly seed: string;
  readonly goodSeasons: Readonly<Partial<Record<Season, boolean>>>;
  readonly growTime: Readonly<
    Record<'seed' | 'sprout' | 'small' | 'med' | 'regrow', TimeRange> & Record<'full' | 'oversized', number>
  >;
  readonly moisture: { readonly drinkRate: number; readonly minPercent: number };
  readonly nutrientConsumption: readonly [number, number, number];
  readonly maxKilljoysTolerance: number;
  readonly familyMinCount: number;
  readonly familyCheckDist?: number;
  readonly lootOversizedRot?: readonly string[];
  readonly sounds?: Readonly<Partial<Record<string, SoundEventPath>>>;
  readonly archives: readonly string[];
}
export const PLANT_DEFS: Readonly<Record<FarmPlantId, FarmPlantDef>> = CONFIG.plants;

/** A stage of GROWTH_STAGES: growable.lua's fields and the prefab's own. */
export interface FarmPlantGrowthStage extends GrowthStage {
  readonly name: string;
  readonly dig_fx: 'dirt_puff';
  readonly inspect_str: string;
  readonly tendable: boolean;
  readonly night_grow?: true;
}

/** farm_plants.lua OnSave's own fields; components save under their names. */
export interface FarmPlantSaveState {
  is_oversized?: true;
  no_oversized?: true;
  long_life?: true;
  scale?: number;
  identified_plant_type?: string;
  magicgrowthtime?: number;
  magic_tending?: true;
}

/** What the scene injects into every farm plant. */
export interface FarmPlantWorld {
  getWatchWorldContent: GetWatchWorldContent;
  farming_manager?: FarmingManager;
  worldEvents: WorldEventEmitter;
  groundMap?: PrefabWorldContext['groundMap'];
  fx?: WorldFx;
  fire?: FireFxHost;
  spawnGroundItem?: SpawnGroundItem;
  /** lootdropper's SpawnPrefab: an item or, as the oversized produce, a world prefab. */
  spawnLoot: LootSpawn;
  spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance | undefined;
  /** TheWorld.Map:GetEntitiesOnTileAtPoint. */
  GetEntitiesOnTileAtPoint(position: ReadonlyVector3): readonly PrefabInstance[];
  /**
   * weed_defs.lua weighted_seed_table. A world without the weed prefabs gives none, and every unknown seed then grows a
   * crop.
   */
  weighted_seed_table?: Readonly<Record<string, number>>;
}

/** prefabs/farm_plants.lua MakePlant's fn: the components and fields of a plant. */
export class FarmPlantInstance extends PrefabInstance {
  declare SoundEmitter: SoundEmitter;
  declare readonly components: Omit<PrefabInstance['components'], 'pickable'> & {
    inspectable: Inspectable;
    plantresearchable: PlantResearchable<FarmPlantInstance>;
    farmplantstress: FarmPlantStress<FarmPlantInstance>;
    farmsoildrinker: FarmSoilDrinker<FarmPlantInstance>;
    farmplanttendable: FarmPlantTendable<FarmPlantInstance>;
    hauntable: Hauntable;
    lootdropper: LootDropper;
    growable: Growable;
    pickable?: Pickable;
    workable: Workable<FarmPlantInstance>;
    knownlocations: KnownLocations;
    herdmember: HerdMember;
    burnable?: Burnable;
  };
  world!: FarmPlantWorld;
  plant_def!: FarmPlantDef;
  /** TheWorld.state's fields the plant reads. */
  state!: { readonly isnight: ReadonlySignal<boolean>; readonly season: ReadonlySignal<SeasonState> };
  /** inst._research_stage, a net_tinybyte: the zero-based stage of the plant registry. */
  _research_stage = 0;
  plantregistrykey?: string;
  nighttask?: EntityTask;
  is_oversized?: boolean;
  no_oversized?: boolean;
  /** Set by whoever wants the plant oversized whatever its stress. */
  force_oversized?: boolean;
  long_life?: boolean;
  /** inst.scale, saved as `scale`; the name is the transform's here. */
  plant_scale?: number;
  /** Not saved: the plant that regrows from a rotten one sprouts from its remains. */
  _grow_from_rotten?: boolean;
  /** A random seed's plant, once known. */
  _identified_plant_type?: string;
  /** The plant that replaced a random seed. */
  grew_into?: FarmPlantInstance | WeedPlantInstance;
  _magicgrowthtask?: EntityTask;
  /** What a book sets before growable:DoMagicGrowth: seconds before it works, and whether it tends the plant. */
  magic_growth_delay?: number;
  magic_tending?: boolean;
  scrapbook_anim?: string;
  GetPlantRegistryKey!: () => ReturnType<Lua.GetPlantRegistryKey>;
  GetResearchStage!: () => ReturnType<Lua.GetResearchStage>;
  UpdateResearchStage!: (stage: number) => void;
  _activatefn?: Lua.PushFruitFlySpawnerEvent;
  BeIdentified?: (doer: unknown) => string;
}

/** tuning.lua FARMPLANT_SPAWN_FRUITFLY_ON_WEED_CHANCE. */
const FARMPLANT_SPAWN_FRUITFLY_ON_WEED_CHANCE = 0.05;
// Lua 30
const CANGROW_TAGS = ['daylight', 'lightsource'];

/** GetDescription(viewer, ...) and PushEvent on what the untyped callbacks receive. */
const asEntity = (value: unknown): PrefabInstance | undefined => (value instanceof PrefabInstance ? value : undefined);

// Lua 10-15
const PlaySound: Lua.PlaySound = (inst, sound) => {
  // Lua 11-14
  const event = inst.plant_def.sounds?.[sound];
  if (event !== undefined) {
    inst.SoundEmitter.PlaySound(event);
  }
};

// Lua 17-28
const call_for_reinforcements: Lua.call_for_reinforcements = (inst, target) => {
  // Lua 18
  const entity = asEntity(target);
  if (entity !== undefined && !entity.hasTag('plantkin')) {
    // Lua 19-20
    const defenders = inst.TheSim.FindEntities(
      inst.getPosition(),
      dstUnitsToWorld(tuning.FARM_PLANT_DEFENDER_SEARCH_DIST),
      ['farm_plant_defender'],
    );
    // Lua 21-26
    for (const defender of defenders) {
      if (defender.components.burnable === undefined || !defender.components.burnable.IsBurning()) {
        defender.PushEvent('defend_farm_plant', { source: inst, target: entity });
        break;
      }
    }
  }
};

// Lua 31-43
const IsTooDarkToGrow: Lua.IsTooDarkToGrow = inst => {
  // Lua 32
  if (inst.state.isnight.value && !GetStageData(inst)?.night_grow) {
    // Lua 33-39
    const position = inst.getPosition();
    const range = dstUnitsToWorld(tuning.DAYLIGHT_SEARCH_RANGE);
    for (const v of inst.TheSim.FindEntities(position, range, CANGROW_TAGS)) {
      // Light:GetCalculatedRadius is the engine's; the declared radius stands in for it, as in crop.ts.
      const lightrad = (v.light.peek()?.radius ?? 0) * 0.7;
      if (v.GetDistanceSqToPoint(position) < lightrad * lightrad) {
        return false;
      }
    }
    // Lua 40
    return true;
  }
  // Lua 42
  return false;
};

/** inst.components.growable:GetCurrentStageData(), with this prefab's fields. */
function GetStageData(inst: FarmPlantInstance): FarmPlantGrowthStage | undefined {
  return inst.components.growable.GetCurrentStageData() as FarmPlantGrowthStage | undefined;
}

// Lua 45-51
const UpdateGrowing: Lua.UpdateGrowing = inst => {
  // Lua 46-50
  if (!inst.components.burnable?.IsBurning() && !IsTooDarkToGrow(inst)) {
    inst.components.growable.Resume();
  } else {
    inst.components.growable.Pause();
  }
};

// Lua 53-65
const OnIsDark: Lua.OnIsDark = inst => {
  // Lua 54
  UpdateGrowing(inst);
  // Lua 55-64
  if (inst.state.isnight.value) {
    inst.nighttask ??= inst.DoPeriodicTask(5, UpdateGrowing, Math.random() * 5);
  } else if (inst.nighttask !== undefined) {
    inst.nighttask.Cancel();
    inst.nighttask = undefined;
  }
};

// Lua 67-82
const dig_up: Lua.dig_up = (inst, worker) => {
  // Lua 68-70
  inst.components.lootdropper.DropLoot();
  // Lua 72
  call_for_reinforcements(inst, worker);
  // Lua 74-79
  const stage_data = GetStageData(inst);
  if (stage_data !== undefined) {
    inst.world.fx?.spawn(stage_data.dig_fx, inst.getPosition());
  }
  // Lua 81
  inst.remove();
};

// Lua 84-91
const onburnt: Lua.onburnt = inst => {
  // Lua 85
  inst.world.spawnGroundItem?.({ ...GROUND_ITEM_DEFINITIONS.ash, itemId: 'ash', count: 1 }, inst.getPosition());
  // Lua 86-88
  inst.components.lootdropper.DropLoot();
  // Lua 90
  inst.remove();
};

// Lua 93-102
const onignite: Lua.onignite = (inst, source, doer) => {
  // Lua 94
  inst.components.farmplantstress.SetStressed('happiness', true, doer ?? source);
  // Lua 97
  UpdateGrowing(inst);
  // Lua 98-100
  inst.components.farmplanttendable.SetTendable(GetStageData(inst)?.tendable);
};

// Lua 104-106
const onextinguish: Lua.onextinguish = inst => {
  UpdateGrowing(inst);
};

// Lua 108-113
const on_happiness_changed: Lua.on_happiness_changed = (inst, stressed) => {
  inst.DoTaskInTime(0.5 + Math.random() * 0.5, () => {
    inst.world.fx?.spawn(stressed ? 'farm_plant_unhappy' : 'farm_plant_happy', inst.getPosition());
  });
};

// Lua 115-119
const ontendto: Lua.ontendto = (inst, doer) => {
  // Lua 116
  inst.components.farmplantstress.SetStressed('happiness', false, doer);
  // Lua 118
  return true;
};

// Lua 121-123
const GetDrinkRate: Lua.GetDrinkRate = inst =>
  inst.components.growable.IsGrowing() ? inst.plant_def.moisture.drinkRate : 0;

// Lua 125-127
const OnSoilMoistureStateChange: Lua.OnSoilMoistureStateChange = (inst, is_soil_moist, was_soil_moist) => {
  inst.components.farmsoildrinker.UpdateMoistureTime(is_soil_moist, was_soil_moist);
};

/**
 * Lua 134-149. pickfarmplant() reads TheWorld, which `inst` carries here. Lua 148's `return "weed_forgetmelots"` follows
 * two returning branches and cannot run.
 */
const pickfarmplant = (inst: FarmPlantInstance): ReturnType<Lua.pickfarmplant> => {
  const { weighted_seed_table } = inst.world;
  // Lua 135-136
  if (Math.random() < tuning.FARM_PLANT_RANDOMSEED_WEED_CHANCE && weighted_seed_table !== undefined) {
    return weighted_random_choice(weighted_seed_table);
  }
  // Lua 138-144
  const { season } = inst.state.season.value;
  const weights: Record<string, number> = {};
  for (const [k, seed_weight] of Object.entries(SEED_WEIGHTS)) {
    const plant_def = PLANT_DEFS[`farm_plant_${k}` as FarmPlantId] as FarmPlantDef | undefined;
    weights[k] = seed_weight * (plant_def?.goodSeasons[season] ? tuning.SEED_WEIGHT_SEASON_MOD : 1);
  }
  // Lua 146
  return `farm_plant_${weighted_random_choice(weights)}`;
};

// Lua 151-167
const ReplaceWithPlant: Lua.ReplaceWithPlant = inst => {
  // Lua 152-154
  const plant_prefab = inst._identified_plant_type ?? pickfarmplant(inst);
  const plant = inst.world.spawnPrefab(plant_prefab, inst.getPosition());
  // Lua 156-163: only this file's plants have a plant_def.
  if (plant instanceof FarmPlantInstance) {
    plant.no_oversized = true;
    plant.long_life = inst.long_life;
    plant.components.farmsoildrinker.CopyFrom(inst.components.farmsoildrinker);
    plant.components.farmplantstress.CopyFrom(inst.components.farmplantstress);
    plant.components.growable.DoGrowth();
    const { symbol, build, sourceSymbol } = CONFIG.seedOverride;
    plant.sprite.setSymbolOverride(symbol, `${build}.zip`, sourceSymbol);
  }
  // Lua 165: pickfarmplant draws from this file's plants and weed_defs.lua's.
  inst.grew_into = plant as FarmPlantInstance | WeedPlantInstance;
  // Lua 166
  inst.remove();
};

// Lua 169-171
const KILLJOY_PLANT_MUST_TAGS = ['farm_plant_killjoy'];
const POLLEN_SOURCE_NOT_TAGS = ['farm_plant_killjoy'];

// Lua 173-176
const KillJoyStressTest: Lua.KillJoyStressTest = inst =>
  inst.TheSim.FindEntities(
    inst.getPosition(),
    dstUnitsToWorld(tuning.FARM_PLANT_KILLJOY_RADIUS),
    KILLJOY_PLANT_MUST_TAGS,
  ).length > inst.plant_def.maxKilljoysTolerance;

// Lua 178-182
const FamilyStressTest: Lua.FamilyStressTest = inst => {
  const { familyMinCount, familyCheckDist = 0, plantTypeTag } = inst.plant_def;
  // Lua 180
  const num_plants =
    familyMinCount > 0
      ? inst.TheSim.FindEntities(
          inst.getPosition(),
          dstUnitsToWorld(familyCheckDist),
          [plantTypeTag],
          POLLEN_SOURCE_NOT_TAGS,
        ).length
      : 0;
  // Lua 181
  return num_plants < familyMinCount;
};

// Lua 184-197
const OvercrowdingStressTest: Lua.OvercrowdingStressTest = inst => {
  // Lua 185-196
  let count = 0;
  for (const ent of inst.world.GetEntitiesOnTileAtPoint(inst.getPosition())) {
    if (ent.hasTag('farm_plant')) {
      count = count + 1;
      if (count > tuning.FARM_PANT_OVERCROWDING_MAX_PLANTS) {
        return true;
      }
    }
  }
  return false;
};

// Lua 199-201
const SeasonStressTest: Lua.SeasonStressTest = inst => !inst.plant_def.goodSeasons[inst.state.season.value.season];

// Lua 203-209
const MoistureStressTest: Lua.MoistureStressTest = inst =>
  inst.components.farmsoildrinker.CalcPercentTimeHydrated() < inst.plant_def.moisture.minPercent;

// Lua 211-217
const NutrientsStressTest: Lua.NutrientsStressTest = (inst, _currentstress, apply) => {
  const { farming_manager } = inst.world;
  // Lua 213-215: farm_plant_defs.lua 126-131 derives nutrient_restoration as the unconsumed ones.
  if (farming_manager !== undefined) {
    const { nutrientConsumption } = inst.plant_def;
    return farming_manager.CycleNutrientsAtPoint(
      inst.getPosition(),
      nutrientConsumption,
      nutrientConsumption.map(consumed => consumed === 0),
      !apply,
    );
  }
  // Lua 216
  return true;
};

// Lua 219-221
const HappinessStressTest: Lua.HappinessStressTest = (_inst, currentstress) => currentstress === true;

// Lua 223-258
const MakeStressCheckpoint: Lua.MakeStressCheckpoint = (inst, is_final_stage) => {
  const { farmplantstress, farmsoildrinker: moisture } = inst.components;
  // Lua 227
  farmplantstress.SetStressed('killjoys', KillJoyStressTest(inst, undefined, true));
  // Lua 230
  farmplantstress.SetStressed('family', FamilyStressTest(inst, undefined, true));
  // Lua 233
  farmplantstress.SetStressed('overcrowding', OvercrowdingStressTest(inst, undefined, true));
  // Lua 236
  farmplantstress.SetStressed('season', SeasonStressTest(inst, undefined, true));
  // Lua 239-243
  farmplantstress.SetStressed('moisture', MoistureStressTest(inst, undefined, true));
  moisture.Reset();
  // Lua 246
  farmplantstress.SetStressed('nutrients', NutrientsStressTest(inst, undefined, true));
  // Lua 251
  farmplantstress.MakeCheckpoint();
  // Lua 252-254
  if (is_final_stage) {
    farmplantstress.CalcFinalStressState();
  }
  // Lua 256
  inst.plant_scale =
    Math.random() * 0.07 +
    (farmplantstress.checkpoint_stress_points! <= 0.5 * farmplantstress.num_stressors ? 0.93 : 0.86);
};

// Lua 260-269
const PlaySowAnim: Lua.PlaySowAnim = inst => {
  const { sow, sow_idle } = CONFIG.banks.farm_soil.clips;
  if (POPULATING || inst.IsAsleep()) {
    // Lua 262
    inst.AnimState.PlayAnimation(sow_idle.name, true);
  } else {
    // Lua 264-267
    inst.AnimState.PlayAnimation(sow.name, false);
    inst.AnimState.PushAnimation(sow_idle.name, true);
    PlaySound(inst, 'sow');
  }
};

// Lua 271-285
const PlayStageAnim: Lua.PlayStageAnim = (inst, anim, pre_override) => {
  if (POPULATING || inst.IsAsleep()) {
    // Lua 273-274
    inst.AnimState.PlayAnimation(`crop_${anim}`, true);
    // AnimState:SetTime(10 + math.random() * 2): the loop's phase after that long.
    const { bank } = inst.plant_def;
    const { frames, frameRate } = animationTiming(`${bank}.zip`, `crop_${anim}`);
    const loops = ((10 + Math.random() * 2) * frameRate) / frames;
    inst.sprite.setFrameAt(loops % 1);
  } else {
    // Lua 276-280
    const grow_anim = pre_override ?? `grow_${anim}`;
    inst.AnimState.PlayAnimation(grow_anim, false);
    inst.AnimState.PushAnimation(`crop_${anim}`, true);
    PlaySound(inst, grow_anim);
  }
  // Lua 283-284
  const scale = inst.plant_scale ?? 1;
  inst.setScale(scale, scale, scale);
};

// Lua 287-301
const OnPicked: Lua.OnPicked = (inst, doer) => {
  // Lua 288-293
  const position = inst.getPosition();
  const { groundMap } = inst.world;
  if (groundMap?.tileIdAtCell(...groundMap.tileCoordsAtPoint(position)) === WORLD_TILES.FARMING_SOIL) {
    const soil = inst.world.spawnPrefab('farm_soil', position);
    soil?.PushEvent('breaksoil');
  }
  // Lua 295-298: TryLuckRoll is the plain chance, as there is no luck stat.
  if (
    !inst.is_oversized &&
    inst.hasTag('farm_plant_killjoy') &&
    Math.random() < FARMPLANT_SPAWN_FRUITFLY_ON_WEED_CHANCE
  ) {
    inst.world.spawnPrefab('fruitfly', position);
  }
  // Lua 300
  call_for_reinforcements(inst, doer);
};

// Lua 303-322
const MakePickable: Lua.MakePickable = (inst, enable, product) => {
  if (!enable) {
    // Lua 305-306
    inst.removeTag('fruitflyspawner');
    if (inst.components.pickable !== undefined) {
      removeComponent(inst, 'pickable');
    }
  } else {
    // Lua 308-312: pickable.lua's remove_when_picked removes the entity.
    if (inst.components.pickable === undefined) {
      const added = addComponent(
        inst,
        'pickable',
        Pickable,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { onRemove: () => inst.remove() },
      );
      added.onpickedfn = (_inst, picker) => OnPicked(inst, picker);
      added.remove_when_picked = true;
    }
    const pickable = inst.components.pickable!;
    // Lua 313-315
    pickable.SetUp(undefined);
    pickable.use_lootdropper_for_product = true;
    pickable.picksound =
      product === 'spoiled_food' ? 'dontstarve/wilson/harvest_berries' : 'dontstarve/wilson/pickup_plants';
    // Lua 316-320
    if (!inst.hasTag('farm_plant_killjoy')) {
      inst.addTag('fruitflyspawner');
    } else {
      inst.removeTag('fruitflyspawner');
    }
  }
};

// Lua 324-332
const MakeRotten: Lua.MakeRotten = (inst, rotten) => {
  if (rotten) {
    inst.addTag('farm_plant_killjoy');
    inst.addTag('pickable_harvest_str');
  } else {
    inst.removeTag('farm_plant_killjoy');
    inst.removeTag('pickable_harvest_str');
  }
};

// Lua 334-340
const MakePlantedSeed: Lua.MakePlantedSeed = (inst, seed_state) => {
  if (seed_state) {
    inst.addTag('planted_seed');
  } else {
    inst.removeTag('planted_seed');
  }
};

// Lua 342
const spoiled_food_loot = ['spoiled_food'];

// Lua 344-362
const SetupLoot: Lua.SetupLoot = lootdropper => {
  // Lua 345
  const inst = lootdropper.inst as unknown as FarmPlantInstance;
  const { product, productOversized, seed, lootOversizedRot } = inst.plant_def;
  // Lua 347-348
  if (inst.hasTag('farm_plant_killjoy')) {
    lootdropper.SetLoot(inst.is_oversized ? lootOversizedRot : spoiled_food_loot);
  } else if (inst.components.pickable !== undefined) {
    // Lua 349-350
    const plant_stress = inst.components.farmplantstress.GetFinalStressState() ?? FARM_PLANT_STRESS.HIGH;
    // Lua 352-360
    if (inst.is_oversized) {
      lootdropper.SetLoot([productOversized!]);
    } else if (plant_stress === FARM_PLANT_STRESS.LOW || plant_stress === FARM_PLANT_STRESS.NONE) {
      lootdropper.SetLoot([product!, seed, seed]);
    } else if (plant_stress === FARM_PLANT_STRESS.MODERATE) {
      lootdropper.SetLoot([product!, seed]);
    } else {
      lootdropper.SetLoot([product!]);
    }
  }
};

/** inst.plant_def.good_seasons[TheWorld.state.season]. */
const IsGoodSeason = (inst: FarmPlantInstance) => inst.plant_def.goodSeasons[inst.state.season.value.season] === true;

// Lua 364-368
const GetGerminationTime: Lua.GetGerminationTime = inst => {
  const is_good_season = IsGoodSeason(inst);
  const grow_time = inst.plant_def.growTime.seed;
  return GetRandomMinMax(grow_time[0], grow_time[1]) * (is_good_season ? 0.5 : 1);
};

// Lua 370-375
const CalcGrowTime: Lua.CalcGrowTime = (step, num_steps, min_time, max_time) => {
  const max_var = max_time - min_time;
  const var_per_point = max_var / num_steps;
  return min_time + step * var_per_point + Math.random() * var_per_point;
};

// Lua 377-384
const GetGrowTime: Lua.GetGrowTime = (inst, _stage_num, stage_data) => {
  // Lua 378-379
  const grow_time = inst.plant_def.growTime[stage_data.name as 'sprout' | 'small' | 'med'] as TimeRange | undefined;
  const is_good_season = IsGoodSeason(inst);
  const { checkpoint_stress_points, num_stressors } = inst.components.farmplantstress;
  // Lua 381-383
  if (grow_time !== undefined) {
    return (
      CalcGrowTime(checkpoint_stress_points!, num_stressors + 1, grow_time[0], grow_time[1]) *
      (is_good_season ? 0.5 : 1)
    );
  }
  return undefined;
};

// Lua 386-388
const GetSpoilTime: Lua.GetSpoilTime = inst =>
  (inst.is_oversized ? inst.plant_def.growTime.oversized : inst.plant_def.growTime.full) *
  (inst.long_life ? tuning.FARM_PLANT_LONG_LIFE_MULT : 1);

// Lua 390-392
const GetSelfRegrowTime: Lua.GetSelfRegrowTime = inst =>
  !inst.is_oversized
    ? GetRandomMinMax(inst.plant_def.growTime.regrow[0], inst.plant_def.growTime.regrow[1])
    : undefined;

// Lua 394-402
const UpdateResearchStage: Lua.UpdateResearchStage = (inst, stage) => {
  // Lua 395-399
  if (stage === 5 && inst.is_oversized) {
    stage = 6;
  } else if (stage === 6) {
    stage = inst.is_oversized ? 8 : 7;
  }
  // Lua 401
  inst._research_stage = stage - 1;
};

// Lua 404-406
const GetResearchStage: Lua.GetResearchStage = inst => inst._research_stage + 1;

// Lua 408-410
const GetPlantRegistryKey: Lua.GetPlantRegistryKey = inst => inst.plantregistrykey;

/** What every growing stage of GROWTH_STAGES (sprout, small, med) shares, Lua 456-515: its clip and first clip differ. */
const growingStage = (
  inst: FarmPlantInstance,
  name: 'sprout' | 'small' | 'med',
  pre_override: () => string | undefined = () => undefined,
): FarmPlantGrowthStage => ({
  name,
  time: (_inst, stage_num, stage_data) => GetGrowTime(inst, stage_num, stage_data as FarmPlantGrowthStage),
  pregrowfn: () => MakeStressCheckpoint(inst, undefined),
  fn: (_inst, stage, stage_data) => {
    MakePlantedSeed(inst, false);
    MakeRotten(inst, false);
    MakePickable(inst, false, undefined);
    inst.components.farmplanttendable.SetTendable((stage_data as FarmPlantGrowthStage).tendable);
    inst.UpdateResearchStage(stage);
    PlayStageAnim(inst, name, pre_override());
  },
  dig_fx: 'dirt_puff',
  inspect_str: 'GROWING',
  tendable: true,
});

// Lua 412-436
const GROWTH_STAGES_RANDOMSEED = (inst: FarmPlantInstance): readonly FarmPlantGrowthStage[] => [
  {
    name: 'seed',
    time: (_inst, stage_num, stage_data) => GetGerminationTime(inst, stage_num, stage_data as FarmPlantGrowthStage),
    fn: (_inst, _stage, stage_data) => {
      MakePlantedSeed(inst, true);
      inst.components.farmplanttendable.SetTendable((stage_data as FarmPlantGrowthStage).tendable);
      PlaySowAnim(inst);
    },
    dig_fx: 'dirt_puff',
    inspect_str: 'SEED',
    tendable: true,
  },
  {
    name: 'sprout',
    time: (_inst, stage_num, stage_data) => GetGrowTime(inst, stage_num, stage_data as FarmPlantGrowthStage),
    fn: () => ReplaceWithPlant(inst),
    dig_fx: 'dirt_puff',
    inspect_str: 'GROWING',
    tendable: true,
  },
];

// Lua 438-567
const GROWTH_STAGES = (inst: FarmPlantInstance): readonly FarmPlantGrowthStage[] => [
  {
    name: 'seed',
    time: (_inst, stage_num, stage_data) => GetGerminationTime(inst, stage_num, stage_data as FarmPlantGrowthStage),
    fn: (_inst, stage, stage_data) => {
      MakePlantedSeed(inst, true);
      MakeRotten(inst, false);
      MakePickable(inst, false, undefined);
      inst.components.farmplanttendable.SetTendable((stage_data as FarmPlantGrowthStage).tendable);
      inst.UpdateResearchStage(stage);
      PlayStageAnim(inst, 'seed', undefined);
    },
    dig_fx: 'dirt_puff',
    inspect_str: 'SEED',
    tendable: true,
  },
  growingStage(inst, 'sprout', () => (inst._grow_from_rotten ? 'rot_to_sprout' : undefined)),
  growingStage(inst, 'small'),
  growingStage(inst, 'med'),
  {
    name: 'full',
    time: () => GetSpoilTime(inst),
    pregrowfn: () => {
      MakeStressCheckpoint(inst, true);
      inst.is_oversized =
        inst.force_oversized ||
        (!inst.no_oversized && inst.components.farmplantstress.GetFinalStressState() === FARM_PLANT_STRESS.NONE);
    },
    fn: (_inst, stage, stage_data) => {
      MakePlantedSeed(inst, false);
      MakeRotten(inst, false);
      MakePickable(inst, true, undefined);
      inst.components.farmplanttendable.SetTendable((stage_data as FarmPlantGrowthStage).tendable);
      inst.world.worldEvents.emit('ms_fruitflyspawneractive', { plant: inst, check_others: true });
      inst.UpdateResearchStage(stage);
      PlayStageAnim(inst, inst.is_oversized ? 'oversized' : 'full', undefined);
    },
    dig_fx: 'dirt_puff',
    inspect_str: 'FULL',
    tendable: false,
    night_grow: true,
  },
  {
    name: 'rotten',
    time: () => GetSelfRegrowTime(inst),
    pregrowfn: () => {
      MakeStressCheckpoint(inst, undefined);
      inst.components.farmplantstress.Reset();
      inst.world.worldEvents.emit('ms_oncroprotted', inst);
    },
    fn: (_inst, stage, stage_data) => {
      MakeRotten(inst, true);
      MakePickable(inst, true, undefined);
      MakePlantedSeed(inst, false);
      inst.components.farmplanttendable.SetTendable((stage_data as FarmPlantGrowthStage).tendable);
      if (inst.is_oversized) {
        // oversized plants will not self-sow after rotting
        inst.components.growable.StopGrowing();
      } else {
        // normal sized plants will self-sow after rotting, but the new plant will never be achieve oversized veggies
        inst.no_oversized = true;
        inst._grow_from_rotten = true; // this is not saved so be careful if you want to use it
      }
      inst.UpdateResearchStage(stage);
      PlayStageAnim(inst, inst.is_oversized ? 'rot_oversized' : 'rot', undefined);
    },
    dig_fx: 'dirt_puff',
    inspect_str: 'ROTTEN',
    tendable: false,
  },
];

// Lua 569-574
/** The grown seed may be a weed, whose own DoMagicGrowth runs. */
const RepeatMagicGrowth = (inst: Parameters<Lua.RepeatMagicGrowth>[0] | WeedPlantInstance): void => {
  inst._magicgrowthtask = undefined;
  inst.components.growable.DoMagicGrowth();
};

// Lua 576-632
const domagicgrowthfn: Lua.domagicgrowthfn = inst => {
  // Lua 577-580
  if (inst._magicgrowthtask !== undefined) {
    inst._magicgrowthtask.Cancel();
    inst._magicgrowthtask = undefined;
  }
  // Lua 582-587
  if (inst.magic_growth_delay !== undefined) {
    inst.addTag('magicgrowth');
    inst._magicgrowthtask = inst.DoTaskInTime(inst.magic_growth_delay, RepeatMagicGrowth);
    inst.magic_growth_delay = undefined;
    return true;
  }
  // Lua 589-593
  if (!inst.components.burnable?.IsBurning()) {
    inst.components.growable.Resume();
  }
  // Lua 595
  if (inst.components.growable.IsGrowing()) {
    // Lua 596
    inst.no_oversized = true;
    // Lua 598-604
    const timer = inst.components.growable.timer.value;
    const remaining_time = timer.status === 'scheduled' ? timer.targettime - GetTime() : 0;
    const drink = remaining_time * inst.components.farmsoildrinker.GetMoistureRate();
    inst.world.farming_manager?.AddSoilMoistureAtPoint(inst.getPosition(), drink);
    // Lua 606
    const magic_tending = inst.magic_tending;
    // Lua 608-611
    inst.components.growable.DoGrowth();
    const plant = inst.grew_into ?? inst;
    // Lua 613-616
    if (magic_tending && plant.components.farmplanttendable !== undefined) {
      plant.components.farmplanttendable.TendTo();
      plant.magic_tending = true;
    }
    // Lua 618-624
    if (plant.components.pickable === undefined) {
      plant.addTag('magicgrowth');
      plant._magicgrowthtask = plant.DoTaskInTime(3 + Math.random(), () => RepeatMagicGrowth(plant));
    } else {
      plant.removeTag('magicgrowth');
      plant.magic_tending = undefined;
    }
    // Lua 626
    return true;
  }
  // Lua 629-631
  inst.removeTag('magicgrowth');
  inst.magic_tending = undefined;
  return false;
};

// Lua 634-646
const GetStatus: Lua.GetStatus = inst => {
  // Lua 635-637
  if (inst.components.burnable?.IsBurning()) {
    return 'BURNING';
  }
  // Lua 639-645
  let str = GetStageData(inst)?.inspect_str;
  if (inst.is_oversized) {
    str = `${str}_OVERSIZED`;
  }
  return str;
};

// Not ported (Lua 648-674): GetDisplayName needs ThePlantRegistry, which decides whether the player knows the plant, and
// the entities' display names (inst.displaynamefn); the project has neither.
// const GetDisplayName: Lua.GetDisplayName = inst => {
//   // Lua 649: local plantregistryinfo = inst.plant_def.plantregistryinfo
//   // Lua 650-652: if plantregistryinfo == nil then return nil end
//   // Lua 653: local research_stage = inst:GetResearchStage()
//   // Lua 654: local research_stage_info = plantregistryinfo[research_stage]
//   // Lua 655: local registry_key = inst:GetPlantRegistryKey()
//   // Lua 657-659: if research_stage_info == nil then return nil end
//   // Lua 661: local player_is_farmplantidentifier = (ThePlayer ~= nil and ThePlayer:HasTag("farmplantidentifier"))
//   // Lua 663-669: learnseed: subfmt(STRINGS.NAMES.FARM_PLANT_SEED, {seed = STRINGS.NAMES[seed_name]})
//   // Lua 671-673: STRINGS.NAMES.FARM_PLANT_ROTTEN, FARM_PLANT_UNKNOWN or nil
// };

// Lua 676-678
const plantresearchfn: Lua.plantresearchfn = inst => [inst.GetPlantRegistryKey(), inst.GetResearchStage()];

// Lua 680-684. Only components/lordfruitflytrigger.lua calls it, which no prefab of the source adds.
const PushFruitFlySpawnerEvent: Lua.PushFruitFlySpawnerEvent = inst => {
  if (inst.hasTag('fruitflyspawner')) {
    inst.world.worldEvents.emit('ms_fruitflyspawneractive', { plant: inst, check_others: false });
  }
};

// Lua 686-691
const OnLootPrefabSpawned: Lua.OnLootPrefabSpawned = (_inst, { loot }) => {
  if (loot) {
    (loot as { from_plant?: boolean }).from_plant = true;
  }
};

// Lua 693-697
const on_planted: Lua.on_planted = (inst, data) => {
  if (asEntity(data?.doer)?.hasTag('plantkin')) {
    inst.long_life = true;
  }
};

// Lua 700-707
const randomseed_become_identified: Lua.randomseed_become_identified = (inst, doer) => {
  // Lua 701
  inst._identified_plant_type ??= pickfarmplant(inst);
  // Lua 703-704
  asEntity(doer)?.PushEvent('idplantseed');
  inst.removeTag('israndomseed');
  // Lua 706
  return inst._identified_plant_type;
};

// Lua 709-717
const RandomSeedDescriptionFn: Lua.RandomSeedDescriptionFn = (inst, viewer) => {
  const speaker = asEntity(viewer);
  // Lua 710-712
  if (!speaker?.hasTag('farmplantidentifier')) {
    return undefined;
  }
  // Lua 714-716
  const plant_type = inst._identified_plant_type ?? inst.BeIdentified!(speaker);
  const description = GetDescription(speaker, inst, inst.components.inspectable.GetStatus(speaker));
  return `${description} ${(STRINGS.NAMES as Readonly<Record<string, string>>)[plant_type.toUpperCase()]}`;
};

// Lua 721-732
const OnSave: Lua.OnSave = (inst, data) => {
  const saved: FarmPlantSaveState = {
    // Lua 722-726
    ...(inst.is_oversized ? { is_oversized: true } : {}),
    ...(inst.no_oversized ? { no_oversized: true } : {}),
    ...(inst.long_life ? { long_life: true } : {}),
    ...(inst.plant_scale === undefined ? {} : { scale: inst.plant_scale }),
    ...(inst._identified_plant_type === undefined ? {} : { identified_plant_type: inst._identified_plant_type }),
    // Lua 728-731
    ...(inst._magicgrowthtask === undefined
      ? {}
      : {
          magicgrowthtime: Math.max(0, GetTaskRemaining(inst._magicgrowthtask)),
          ...(inst.magic_tending ? { magic_tending: true } : {}),
        }),
  };
  if (Object.keys(saved).length > 0) {
    data.farmPlant = saved;
  }
};

// Lua 734-741
const OnPreLoad: Lua.OnPreLoad = (inst, data) => {
  const saved = data.farmPlant;
  if (saved !== undefined) {
    inst.is_oversized = saved.is_oversized;
    inst.no_oversized = saved.no_oversized;
    inst.plant_scale = saved.scale;
    inst.long_life = saved.long_life;
  }
};

// Lua 743-759
const OnLoad: Lua.OnLoad = (inst, data) => {
  const saved = data.farmPlant;
  if (saved !== undefined) {
    // Lua 745-752
    if (saved.magicgrowthtime !== undefined) {
      inst._magicgrowthtask?.Cancel();
      inst._magicgrowthtask = inst.DoTaskInTime(saved.magicgrowthtime, RepeatMagicGrowth);
      inst.magic_tending = saved.magic_tending;
      inst.addTag('magicgrowth');
    }
    // Lua 754-757
    if (saved.identified_plant_type !== undefined) {
      inst._identified_plant_type = saved.identified_plant_type;
      inst.removeTag('israndomseed');
    }
  }
};

// Lua 761-765
const OnLoadPostPass: Lua.OnLoadPostPass = inst => {
  inst.components.growable.Pause();
};

/** inst:WatchWorldState("isnight", OnIsDark). */
function WatchIsNight(inst: FarmPlantInstance): void {
  const { isnight } = inst.state;
  let last = isnight.value;
  inst.onRemove(
    createRenderEffect(() => {
      const next = isnight.get();
      if (next !== last) {
        last = next;
        untrack(() => OnIsDark(inst));
      }
    }),
  );
}

/** Lua 767-927: MakePlant(plant_def)'s fn (Lua 792-924). */
const MakePlant =
  (plant_def: FarmPlantDef) =>
  (world: FarmPlantWorld): ReturnType<Lua.fn> => {
    // Lua 793-801: the bank and build are the definition's assets.
    const inst = new FarmPlantInstance(plant_def.prefab, new SpriteState({ name: '', billboard: true }));
    inst.world = world;
    inst.BindWorld({
      getWatchWorldContent: world.getWatchWorldContent,
      farming_manager: world.farming_manager,
      worldEvents: world.worldEvents,
      groundMap: world.groundMap,
      fx: world.fx,
      fire: world.fire,
      spawnGroundItem: world.spawnGroundItem,
    });
    const cycle = world.getWatchWorldContent(WorldContentKey.Cycle, stop => inst.onRemove(stop));
    const isnight = createMemo(() => cycle.get() === 'night');
    inst.onRemove(() => isnight.dispose());
    inst.state = {
      isnight,
      season: world.getWatchWorldContent(WorldContentKey.Season, stop => inst.onRemove(stop)),
    };
    inst.AddSoundEmitter();

    // Lua 802
    const { symbol, build, sourceSymbol } = CONFIG.soilOverride;
    inst.sprite.setSymbolOverride(symbol, `${build}.zip`, sourceSymbol);

    // Lua 804-805
    inst.deploySmartRadius = dstUnitsToWorld(CONFIG.deploySmartRadius);
    inst.physicsRadiusOverride = CONFIG.physicsRadiusOverride;

    // Lua 807-819
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    inst.addTag(plant_def.plantTypeTag);
    if (plant_def.isRandomseed) {
      inst.addTag('israndomseed');
    }

    // Lua 821-824
    inst.plantregistrykey = plant_def.product;
    inst.GetPlantRegistryKey = () => GetPlantRegistryKey(inst);
    inst.GetResearchStage = () => GetResearchStage(inst);
    // Not ported (Lua 826): inst.displaynamefn = GetDisplayName, above.
    // Lua 828
    inst.plant_def = plant_def;

    // Lua 837
    inst.scrapbook_anim = plant_def.isRandomseed ? 'sow_idle' : 'crop_full';
    // Lua 839
    inst._activatefn = PushFruitFlySpawnerEvent;
    // Lua 841
    inst.UpdateResearchStage = stage => UpdateResearchStage(inst, stage);

    // Lua 843-849
    const inspectable = addComponent(inst, 'inspectable', Inspectable);
    inspectable.getstatus = () => GetStatus(inst);
    inspectable.nameoverride = CONFIG.nameoverride;
    if (plant_def.isRandomseed) {
      inspectable.descriptionfn = (viewer: unknown) => RandomSeedDescriptionFn(inst, viewer);
    }

    // Lua 851-852
    addComponent(inst, 'plantresearchable', PlantResearchable<FarmPlantInstance>).SetResearchFn(plantresearchfn);

    // Lua 854-861
    const farmplantstress = addComponent(inst, 'farmplantstress', FarmPlantStress<FarmPlantInstance>);
    farmplantstress.AddStressCategory('nutrients', NutrientsStressTest);
    farmplantstress.AddStressCategory('moisture', MoistureStressTest);
    farmplantstress.AddStressCategory('killjoys', KillJoyStressTest);
    farmplantstress.AddStressCategory('family', FamilyStressTest);
    farmplantstress.AddStressCategory('overcrowding', OvercrowdingStressTest);
    farmplantstress.AddStressCategory('season', SeasonStressTest);
    farmplantstress.AddStressCategory('happiness', HappinessStressTest, on_happiness_changed);

    // Lua 863-865
    const farmsoildrinker = addComponent(inst, 'farmsoildrinker', FarmSoilDrinker<FarmPlantInstance>);
    farmsoildrinker.getdrinkratefn = GetDrinkRate;
    farmsoildrinker.onsoilmoisturestatechangefn = OnSoilMoistureStateChange;

    // Lua 867-868
    addComponent(inst, 'farmplanttendable', FarmPlantTendable<FarmPlantInstance>).ontendtofn = ontendto;

    // Lua 870-871
    addComponent(inst, 'hauntable', Hauntable).SetHauntValue(CONFIG.hauntable.hauntValue);

    // Lua 873-874
    addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetLootSetupFn(SetupLoot);

    // Lua 876-885
    const growable = addComponent(inst, 'growable', Growable, world.getWatchWorldContent);
    growable.growoffscreen = true;
    growable.stages = (plant_def.isRandomseed ? GROWTH_STAGES_RANDOMSEED : GROWTH_STAGES)(inst);
    growable.SetStage(1);
    growable.loopstages = true;
    growable.loopstages_start = 2;
    growable.domagicgrowthfn = () => domagicgrowthfn(inst);
    growable.magicgrowable = true;
    growable.StartGrowing();
    growable.Pause();

    // Lua 887-890
    const workable = addComponent(inst, 'workable', Workable<FarmPlantInstance>);
    workable.SetWorkAction(CONFIG.workable.action);
    workable.SetWorkLeft(CONFIG.workable.workLeft);
    workable.SetOnFinishCallback(dig_up);

    // Lua 892-894
    addComponent(inst, 'knownlocations', KnownLocations);
    addComponent(inst, 'herdmember', HerdMember, herdSpawn(world.spawnPrefab)).SetHerdPrefab(CONFIG.herdPrefab);

    // Lua 896-902
    if (!plant_def.fireproof) {
      const burnable = MakeSmallBurnable(inst);
      MakeSmallPropagator(inst);
      burnable.SetOnBurntFn(() => onburnt(inst));
      burnable.SetOnIgniteFn((_inst, source, doer) => onignite(inst, source, doer));
      burnable.SetOnExtinguishFn(() => onextinguish(inst));
    }

    // Lua 906-908
    if (plant_def.isRandomseed) {
      inst.BeIdentified = doer => randomseed_become_identified(inst, doer);
    }

    // Not ported (Lua 910): MakeWaxablePlant(inst); the waxable component and its waxed plants do not exist.

    // Lua 912-913
    WatchIsNight(inst);
    inst.DoTaskInTime(0, OnIsDark);

    // Lua 915-916
    inst.ListenForEvent('loot_prefab_spawned', (_inst, data) => OnLootPrefabSpawned(inst, data));
    inst.ListenForEvent('on_planted', (_inst, data) => on_planted(inst, data));

    // Lua 918-921
    inst.OnSave = OnSave;
    inst.OnPreLoad = OnPreLoad;
    inst.OnLoad = OnLoad;
    inst.OnLoadPostPass = OnLoadPostPass;

    // Lua 923
    return inst;
  };

/** The Prefabs farm_plants.lua returns: one per PLANT_DEFS entry (Lua 930-937). */
export function farmPlantPrefabs(
  world: FarmPlantWorld,
): Readonly<Record<FarmPlantId, PrefabEntityDefinition<FarmPlantInstance>>> {
  const definition = (plant_def: FarmPlantDef): PrefabEntityDefinition<FarmPlantInstance> => {
    const fn = MakePlant(plant_def);
    return {
      fn: () => fn(world),
      assets: {
        animationArchive: `${plant_def.bank}.zip`,
        buildArchives: [...new Set([`${plant_def.build}.zip`, ...plant_def.archives])],
        bank: plant_def.bank,
      },
    };
  };
  return Object.fromEntries(FARM_PLANT_IDS.map(id => [id, definition(PLANT_DEFS[id])])) as Record<
    FarmPlantId,
    PrefabEntityDefinition<FarmPlantInstance>
  >;
}

export const farmPlantRegistration = {
  create: farmPlantPrefabs,
  families: { farmPlants: definePrefabIds(FARM_PLANT_IDS, true) },
};
