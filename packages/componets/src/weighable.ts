/** components/weighable.lua OnSave. */
export interface WeighableSaveData {
  weight?: number;
  owner_userid?: string;
  owner_name?: string;
  prefab_override_owner?: string;
}

/** The inst whose `weighable_<type>` tag the component keeps. */
interface WeighableInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

/** Lua 1-8. */
function ontype(self: Weighable, type: string | undefined, old_type: string | undefined): void {
  // Lua 2-4
  if (old_type !== undefined) {
    self.inst.removeTag(`weighable_${old_type}`);
  }
  // Lua 5-7
  if (type !== undefined) {
    self.inst.addTag(`weighable_${type}`);
  }
}

/** Lua 10-12. */
function onweight(self: Weighable): void {
  const { min_weight, max_weight } = self;
  // Lua 11
  self.weight_percent =
    min_weight !== undefined && max_weight !== undefined
      ? Math.min(1, Math.max(0, ((self.weight ?? 0) - min_weight) / (max_weight - min_weight)))
      : 0.5;
}

/** Lua 14-31: components/weighable.lua `Weighable`, what a trophy scale weighs. */
export class Weighable {
  readonly inst: WeighableInst;
  private typeValue?: string;
  private weightValue?: number;
  weight_percent?: number;
  owner_userid?: string;
  owner_name?: string;
  /** Set when a mob drops the trophy, which then counts as its catch. */
  prefab_override_owner?: string;
  min_weight?: number;
  max_weight?: number;

  constructor(inst: WeighableInst) {
    // Lua 15
    this.inst = inst;
    // Lua 18: assigning weight runs onweight.
    this.weight = undefined;
  }

  get type(): string | undefined {
    return this.typeValue;
  }
  set type(type: string | undefined) {
    const old_type = this.typeValue;
    this.typeValue = type;
    ontype(this, type, old_type);
  }

  get weight(): number | undefined {
    return this.weightValue;
  }
  set weight(weight: number | undefined) {
    this.weightValue = weight;
    onweight(this);
  }

  /** Lua 33-37. */
  OnRemoveFromEntity(): void {
    // Lua 34-36
    if (this.type !== undefined) {
      this.inst.removeTag(`weighable_${this.type}`);
    }
  }

  // Not ported (Lua 39-43): CopyWeighable; its callers are the fish and trophy scale prefabs.
  //   if src_weighable ~= nil then self:OnLoad(src_weighable:OnSave()) end

  /** Lua 45-47. */
  GetWeight(): number | undefined {
    // Lua 46
    return this.weight;
  }

  /** Lua 49-51. */
  GetWeightPercent(): number | undefined {
    // Lua 50
    return this.weight_percent;
  }

  /** Lua 53-56. */
  Initialize(min_weight: number, max_weight: number): void {
    // Lua 54-55
    this.min_weight = min_weight;
    this.max_weight = max_weight;
  }

  /** Lua 58-60. */
  SetWeight(weight: number): void {
    // Lua 59
    this.weight = Math.floor(weight * 100) / 100;
  }

  // Not ported (Lua 62-72): SetPlayerAsOwner; its callers are the ocean fishing rod and the trophy scales.
  //   self.prefab_override_owner = nil
  //   self.owner_userid, self.owner_name = owner and owner.userid, owner and owner.name

  /** Lua 74-81. */
  OnSave(): WeighableSaveData {
    // Lua 75-80
    const { weight, owner_userid, owner_name, prefab_override_owner } = this;
    return {
      ...(weight === undefined ? {} : { weight }),
      ...(owner_userid === undefined ? {} : { owner_userid }),
      ...(owner_name === undefined ? {} : { owner_name }),
      ...(prefab_override_owner === undefined ? {} : { prefab_override_owner }),
    };
  }

  /** Lua 83-90. */
  OnLoad(data: WeighableSaveData | undefined): void {
    // Lua 84-89
    if (data !== undefined) {
      this.weight = data.weight;
      this.owner_userid = data.owner_userid;
      this.owner_name = data.owner_name;
      this.prefab_override_owner = data.prefab_override_owner;
    }
  }

  // Not ported (Lua 92-94): GetDebugString; the port has no debug overlay for it.
  //   return string.format("weight %.5f (%.02f%%), owner_userid %s, override owner: %s", ...)
}
