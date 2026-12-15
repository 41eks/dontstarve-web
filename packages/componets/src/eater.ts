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
};

export interface EaterInstance {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  PushEvent(name: string, data: unknown): void;
  readonly components: { health?: Health; hunger?: Hunger; sanity?: Sanity };
}

export interface EaterFood {
  readonly prefab: string;
  readonly components?: { edible?: Edible };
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
  private readonly clock?: () => number;
  constructor(inst: EaterInstance, clock?: () => number) {
    this.clock = clock;
    this.inst = inst;
    this.SetDiet(['OMNI']);
  }
  TimeSinceLastEating() {
    return this.lasteattime !== undefined && this.clock ? this.clock() - this.lasteattime : undefined;
  }
  OnSave() {
    const time_since_eat = this.TimeSinceLastEating();
    return time_since_eat === undefined ? undefined : { time_since_eat };
  }
  OnLoad(data: { time_since_eat: number }) {
    if (this.clock && data?.time_since_eat !== undefined) {
      this.lasteattime = this.clock() - data.time_since_eat;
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
  SetDiet(types: readonly string[]): void {
    for (const type of this.diet) {
      this.inst.removeTag(`${type}_eater`);
    }
    this.diet = types;
    for (const type of types) {
      this.inst.addTag(`${type}_eater`);
    }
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
    const health = edible.GetHealth(),
      hunger = edible.GetHunger(),
      sanity = edible.GetSanity();
    if (health !== 0 && (health >= 0 || this.DoFoodEffects(food))) {
      this.inst.components.health?.DoDelta(health, false, food.prefab);
    }
    if (hunger !== 0) {
      this.inst.components.hunger?.DoDelta(hunger);
    }
    if (sanity !== 0 && (sanity >= 0 || this.DoFoodEffects(food))) {
      this.inst.components.sanity?.DoDelta(sanity);
    }
    this.inst.PushEvent('oneat', { food, feeder });
    this.oneat?.(this.inst, food, feeder);
    edible.OnEaten(this.inst);
    edible.HandleEatRemove();
    this.lasteattime = this.clock?.();
    return true;
  }
  dispose(): void {
    this.SetStrongStomach(false);
    this.SetDiet([]);
    this.oneat = undefined;
  }
}
