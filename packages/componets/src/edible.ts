import type { PerishStage } from './perishable';

// tuning.lua
const STALE_FOOD_HUNGER = 0.667;
const SPOILED_FOOD_HUNGER = 0.5;
const STALE_FOOD_HEALTH = 0.333;
const SPOILED_FOOD_HEALTH = 0;
const SANITY_SMALL = 10;

interface EdibleInstance {
  readonly isRemoved: boolean;
  readonly components: { stackable?: { Consume(): boolean } };
  remove(): boolean | void;
  PushEvent(name: string, data: unknown): void;
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

/** components/edible.lua value getters for an eater without eater-specific spoilage rules. */
export class Edible {
  private readonly inst?: EdibleInstance;
  private type = 'GENERIC';
  private secondaryType?: string;
  healthvalue = 10;
  hungervalue = 10;
  sanityvalue = 0;
  degrades_with_spoilage = true;
  stale_hunger = STALE_FOOD_HUNGER;
  stale_health = STALE_FOOD_HEALTH;
  spoiled_hunger = SPOILED_FOOD_HUNGER;
  spoiled_health = SPOILED_FOOD_HEALTH;
  private readonly perishStage: () => PerishStage | undefined;

  /** The stage reads the inst's perishable component at eating time, if it has one. */
  constructor(inst: EdibleInstance | undefined, perishStage: () => PerishStage | undefined = () => undefined) {
    this.perishStage = perishStage;
    this.inst = inst;
    inst?.addTag(`edible_${this.type}`);
  }

  /** FOODTYPE; edible.lua onfoodtype replaces the inst's `edible_<type>` tag, which eaters and actions read. */
  get foodtype(): string {
    return this.type;
  }
  set foodtype(value: string) {
    if (value === this.secondaryType) {
      throw new Error('The primary and secondary food types must differ');
    }
    this.inst?.removeTag(`edible_${this.type}`);
    this.type = value;
    this.inst?.addTag(`edible_${value}`);
  }

  get secondaryfoodtype(): string | undefined {
    return this.secondaryType;
  }
  set secondaryfoodtype(value: string | undefined) {
    if (value === this.type) {
      throw new Error('The primary and secondary food types must differ');
    }
    if (this.secondaryType !== undefined) {
      this.inst?.removeTag(`edible_${this.secondaryType}`);
    }
    this.secondaryType = value;
    if (value !== undefined) {
      this.inst?.addTag(`edible_${value}`);
    }
  }

  OnEaten(eater: unknown): void {
    this.inst?.PushEvent('oneaten', { eater });
  }

  /** edible.lua HandleEatRemove: OnEaten may already have removed the food. */
  HandleEatRemove(): boolean {
    if (!this.inst) {
      return false;
    }
    if (this.inst.isRemoved) {
      return true;
    }
    return this.inst.components.stackable?.Consume() ?? this.inst.remove() ?? this.inst.isRemoved;
  }

  GetSanity(): number {
    const sanityvalue = this.sanityvalue;
    if (this.degrades_with_spoilage && sanityvalue >= 0) {
      const stage = this.perishStage();
      if (stage === 'stale') {
        if (sanityvalue > 0) {
          return 0;
        }
      } else if (stage === 'spoiled') {
        return -SANITY_SMALL;
      }
    }
    return sanityvalue;
  }

  GetHunger(): number {
    return this.hungervalue * this.spoilageMultiplier(this.hungervalue, this.stale_hunger, this.spoiled_hunger);
  }

  GetHealth(): number {
    return this.healthvalue * this.spoilageMultiplier(this.healthvalue, this.stale_health, this.spoiled_health);
  }

  private spoilageMultiplier(value: number, stale: number, spoiled: number): number {
    // Negative values ignore spoilage.
    if (!this.degrades_with_spoilage || value < 0) {
      return 1;
    }
    const stage = this.perishStage();
    return stage === 'stale' ? stale : stage === 'spoiled' ? spoiled : 1;
  }
}
