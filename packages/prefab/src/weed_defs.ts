import { WEED_FORGETMELOTS_CONFIG } from './generated/weed_forgetmelots.schema';
import type { Nutrients } from '../../componets/src/farming_manager';
import { WORLD_SCALE } from './tile';
import type { WeedPlantInstance } from './weed_plants';
import { TheSim } from './TheSim';
import { SpawnPrefab } from './SpawnPrefab';

/** weed_plants.lua's `weed_def`: the WEED_DEFS entry MakeWeed builds a prefab from. */
export interface WeedDef {
  readonly prefab: string;
  readonly bank: string;
  readonly build: string;
  /** MakeGrowTimes(full_grow_min, full_grow_max, bolting): each stage's `{min, max}` seconds; `full` only when bolting. */
  readonly grow_time: Readonly<Partial<Record<'small' | 'med' | 'full', readonly [number, number]>>>;
  readonly spread?: {
    readonly stage: string;
    readonly time_min: number;
    readonly time_var: number;
    readonly tilled_dist: number;
    readonly ground_dist: number;
    readonly ground_dist_var: number;
    readonly tooclose_dist: number;
  };
  readonly seed_weight: number;
  readonly product?: string;
  readonly nutrient_consumption: Readonly<Nutrients>;
  readonly moisture: { readonly drink_rate: number };
  readonly sameweedtags: readonly string[];
  /** #plantregistryinfo: the stage a mature stage 1 reports to the plant registry. */
  readonly plantregistryinfo: { readonly length: number };
  readonly ondigup?: (inst: WeedPlantInstance, worker: unknown) => void;
}

const { def } = WEED_FORGETMELOTS_CONFIG;

/** Lua 88: TheSim:CountEntities' tags. */
const WEED_FORGETMELOTS_RESPAWNER_TAG = ['weed_forgetmelots_respawner', 'CLASSIFIED'];
/** Lua 93: CountEntities' radius, in DST units. */
const RESPAWNER_COUNT_RADIUS = 12;

/**
 * prefabs/weed_defs.lua WEED_DEFS. Only weed_forgetmelots is ported: weed_tillweed, weed_firenettle and weed_ivy, with
 * their OnMakeFullFn, OnTimerDoneFn, extra_tags, prefab_deps and masterpostinit (Lua 8-10, 13-15, 34-36, 39-41, 44-46,
 * 49-51, 57-59, 66-68, 74-77, 103-270), are other prefabs.
 */
export const WEED_DEFS = {
  // Lua 7, 12, 33, 38, 43, 48, 56, 65; the values the schema recorded from MakeWeed's weed_def.
  weed_forgetmelots: {
    prefab: WEED_FORGETMELOTS_CONFIG.prefab,
    bank: WEED_FORGETMELOTS_CONFIG.bank,
    build: WEED_FORGETMELOTS_CONFIG.build,
    grow_time: def.growTime,
    spread: def.spread,
    seed_weight: def.seedWeight,
    product: def.product,
    nutrient_consumption: def.nutrientConsumption,
    moisture: { drink_rate: def.drinkRate },
    sameweedtags: def.sameweedtags,
    plantregistryinfo: { length: def.researchStages },
    /** Lua 89-99. */
    ondigup(inst, worker) {
      void worker;
      // Lua 90: local stage_data = inst.components.growable ~= nil and inst.components.growable:GetCurrentStageData()
      const stage_data = inst.components.growable !== undefined && inst.components.growable.GetCurrentStageData();
      // Lua 91
      if (stage_data && stage_data.name === 'bolting') {
        // Lua 92: local x, y, z = inst.Transform:GetWorldPosition()
        const pos = inst.getPosition();
        // Lua 93: TheSim:CountEntities(x, y, z, 12, WEED_FORGETMELOTS_RESPAWNER_TAG)
        const num_respawners = TheSim.FindEntities(
          pos.x,
          pos.y,
          pos.z,
          RESPAWNER_COUNT_RADIUS * WORLD_SCALE,
          WEED_FORGETMELOTS_RESPAWNER_TAG,
        ).length;
        // Lua 94
        const chance = 1 - (num_respawners + 1) / 4;
        // Lua 95: TryLuckRoll(worker, chance, ForgetMeLotsSpreadChanceMult) is the plain chance: this project has no
        // luck stat, so GetEntityLuckChance returns the chance and ForgetMeLotsSpreadChanceMult (Lua 83-87) never runs.
        if (chance > 0 && Math.random() <= chance) {
          // Lua 96: SpawnPrefab("weed_forgetmelots_respawner").Transform:SetPosition(x, y, z)
          SpawnPrefab('weed_forgetmelots_respawner', pos.clone());
        }
      }
    },
  },
} as const satisfies Record<string, WeedDef>;

/** prefabs/weed_defs.lua weighted_seed_table (Lua 336-339): the ported weeds by their seed_weight. */
export const weighted_seed_table: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(WEED_DEFS).map(([k, v]) => [k, v.seed_weight]),
);
