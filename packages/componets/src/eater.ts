import { GetTime } from './gameTimeScheduler';
import type { LuaFn } from './luaFn';
import type { Health } from './health';
import type { Edible } from './edible';
import type { Hunger } from './hunger';
import type { Sanity } from './sanity';

/** constants.lua FOODTYPE. */
export const FOODTYPE = [
  'GENERIC',
  'MEAT',
  'VEGGIE',
  'ELEMENTAL',
  'GEARS',
  'HORRIBLE',
  'INSECT',
  'SEEDS',
  'BERRY',
  'RAW',
  'BURNT',
  'NITRE',
  'ROUGHAGE',
  'WOOD',
  'GOODIES',
  'MONSTER',
  'LUNAR_SHARDS',
  'CORPSE',
  'MIASMA',
] as const;
/** constants.lua FOODGROUP, for the groups a ported eater's diet uses. */
export const FOODGROUP: Readonly<Record<string, { readonly name: string; readonly types: readonly string[] }>> = {
  OMNI: { name: 'OMNI', types: ['MEAT', 'VEGGIE', 'INSECT', 'SEEDS', 'GENERIC', 'GOODIES'] },
  VEGETARIAN: { name: 'VEGETARIAN', types: ['VEGGIE', 'SEEDS', 'GENERIC', 'GOODIES'] },
};

export interface EaterInstance {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  PushEvent(name: string, data: unknown): void;
  readonly components: { health?: Health; hunger?: Hunger; sanity?: Sanity };
}

export interface EaterFood {
  readonly prefab: string;
  readonly components?: { edible?: Edible; spidermutator?: import('./spidermutator').SpiderMutator };
  readonly isRemoved?: boolean;
  flush?(): void;
  hasTag(tag: string): boolean;
}
export type EaterOnEatFn = LuaFn<[inst: EaterInstance, food: EaterFood, feeder: unknown]>;

/** eater.lua: validate the food, read its edible values, apply stats and consume one. */
export class Eater {
  private readonly inst: EaterInstance;
  private diet: readonly string[] = [];
  private oneat?: EaterOnEatFn;
  private lasteattime?: number;
  constructor(inst: EaterInstance) {
    this.inst = inst;
    this.SetDiet(['OMNI']);
  }
  TimeSinceLastEating() {
    return this.lasteattime !== undefined ? GetTime() - this.lasteattime : undefined;
  }
  OnSave() {
    const time_since_eat = this.TimeSinceLastEating();
    return time_since_eat === undefined ? undefined : { time_since_eat };
  }
  OnLoad(data: { time_since_eat: number }) {
    if (data?.time_since_eat !== undefined) {
      this.lasteattime = GetTime() - data.time_since_eat;
    }
  }
  private strongstomach = false;
  // Lua 129-137
  SetStrongStomach(is_strong: boolean): void {
    if (is_strong) {
      this.inst.addTag('strongstomach');
      this.strongstomach = true;
    } else if (this.strongstomach) {
      this.inst.removeTag('strongstomach');
      this.strongstomach = false;
    }
  }
  // Lua 202-206. Raw meat and food affinity use separate abilities.
  DoFoodEffects(food: EaterFood): boolean {
    return !(this.strongstomach && food.hasTag('monstermeat'));
  }
  /** Eater:SetDiet(caneat, preferseating): caneat's setter tags each type; preferseating defaults to caneat. */
  SetDiet(types: readonly string[], preferseating?: readonly string[]): void {
    for (const type of this.diet) {
      this.inst.removeTag(`${type}_eater`);
    }
    this.diet = types;
    for (const type of types) {
      this.inst.addTag(`${type}_eater`);
    }
    this.preferseating = preferseating ?? types;
  }
  private preferseating: readonly string[] = [];
  /** GetEdibleTags' cache, kept across later diet changes as in Lua. */
  private cacheedibletags?: readonly string[];
  // Lua 85-89. table.insert into caneat runs no setter, so only the HORRIBLE tag is added.
  SetCanEatHorrible(): void {
    this.preferseating = [...this.preferseating, 'HORRIBLE'];
    this.diet = [...this.diet, 'HORRIBLE'];
    this.inst.addTag('HORRIBLE_eater');
  }
  // Lua 115-119
  SetCanEatRaw(): void {
    this.preferseating = [...this.preferseating, 'RAW'];
    this.diet = [...this.diet, 'RAW'];
    this.inst.addTag('RAW_eater');
  }
  private eatsrawmeat = false;
  // Lua 139-147
  SetCanEatRawMeat(can_eat: boolean): void {
    if (can_eat) {
      this.inst.addTag('eatsrawmeat');
      this.eatsrawmeat = true;
    } else if (this.eatsrawmeat) {
      this.inst.removeTag('eatsrawmeat');
      this.eatsrawmeat = false;
    }
  }
  // Lua 208-228
  GetEdibleTags(): readonly string[] {
    if (this.cacheedibletags) {
      return this.cacheedibletags;
    }
    const tags: string[] = [];
    for (const v of this.diet) {
      const group = FOODGROUP[v];
      if (group) {
        for (const v2 of group.types) {
          tags.push(`edible_${v2}`);
        }
      } else {
        tags.push(`edible_${v}`);
      }
    }
    this.cacheedibletags = tags;
    return tags;
  }
  SetOnEatFn(fn: EaterOnEatFn | undefined): void {
    this.oneat = fn;
  }
  CanEat(food: EaterFood): boolean {
    return (
      !food.isRemoved &&
      !!food.components?.edible &&
      this.diet.some(type => (FOODGROUP[type]?.types ?? [type]).some(type => food.hasTag(`edible_${type}`)))
    );
  }
  Eat(food: EaterFood, feeder: unknown = this.inst): boolean {
    food.flush?.();
    const edible = food.components?.edible;
    if (!edible || !this.CanEat(food)) {
      return false;
    }
    const { health, hunger, sanity } = this.inst.components;
    // Lua 239-241
    let health_delta = 0;
    let hunger_delta = 0;
    let sanity_delta = 0;
    // Not ported (Lua 236-237, 245, 256, 267): eatwholestack, foodmemory and the absorptions; every multiplier is 1.
    // Lua 243-245: the food's plain healthvalue decides, not what its gethealthfn gives this eater.
    if (health !== undefined && (edible.healthvalue >= 0 || this.DoFoodEffects(food))) {
      health_delta = edible.GetHealth(this.inst);
    }
    // Lua 255-256
    if (hunger !== undefined) {
      hunger_delta = edible.GetHunger(this.inst);
    }
    // Lua 265-267
    if (sanity !== undefined && (edible.sanityvalue >= 0 || this.DoFoodEffects(food))) {
      sanity_delta = edible.GetSanity(this.inst);
    }
    // Not ported (Lua 276-278): custom_stats_mod_fn; no ported eater sets one.
    // Lua 280-288
    if (health_delta !== 0) {
      health!.DoDelta(health_delta, false, food.prefab);
    }
    if (hunger_delta !== 0) {
      hunger!.DoDelta(hunger_delta);
    }
    if (sanity_delta !== 0) {
      sanity!.DoDelta(sanity_delta);
    }
    this.inst.PushEvent('oneat', { food, feeder });
    this.oneat?.(this.inst, food, feeder);
    edible.OnEaten(this.inst);
    edible.HandleEatRemove();
    this.lasteattime = GetTime();
    return true;
  }
  dispose(): void {
    this.SetStrongStomach(false);
    this.SetDiet([]);
    this.oneat = undefined;
  }
}
