/** constants.lua UPGRADETYPES, the values the ported prefabs set. */
export const UPGRADETYPES = { DEFAULT: 'default', SPIDER: 'spider', MAST: 'mast', WATERPLANT: 'waterplant' } as const;

/** upgradeable.lua OnSave. */
export interface UpgradeableSave {
  numupgrades: number;
  stage?: number;
}

export interface UpgradeableInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

/** Upgradeable:CanUpgrade: whether the stage can be upgraded, and the canupgradefn refusal reason. */
export type CanUpgradeResult = readonly [can: boolean, reason?: string];

/** The item Upgradeable:Upgrade reads and consumes: its upgrader value, then one off its stack or itself. */
export interface UpgradeItem {
  components: {
    upgrader: { upgradevalue: number };
    stackable?: { Consume(): unknown };
  };
  remove(): unknown;
}

export type UpgradeFn<Inst, Performer, Item> = (inst: Inst, performer: Performer | undefined, obj: Item) => void;
export type StageAdvanceFn<Inst> = (inst: Inst) => unknown;
export type CanUpgradeFn<Inst> = (inst: Inst) => CanUpgradeResult;

/** Lua 17-33: components/upgradeable.lua `Upgradeable`; its property setters keep the <upgradetype>_upgradeable tag. */
export class Upgradeable<
  Inst extends UpgradeableInst = UpgradeableInst,
  Performer = unknown,
  Item extends UpgradeItem = UpgradeItem,
> {
  private readonly inst: Inst;
  private type?: string;
  private stageValue?: number;
  private numstagesValue?: number;
  onstageadvancefn?: StageAdvanceFn<Inst>;
  onupgradefn?: UpgradeFn<Inst, Performer, Item>;
  private canupgradefn?: CanUpgradeFn<Inst>;
  upgradesperstage = 5;
  numupgrades = 0;

  constructor(inst: Inst) {
    this.inst = inst;
    this.upgradetype = UPGRADETYPES.DEFAULT;
    this.stage = 1;
    this.numstages = 3;
  }

  /** Lua 2-11, onupgradetype: the tag moves to the new type while the stage can still be upgraded. */
  get upgradetype(): string | undefined {
    return this.type;
  }
  set upgradetype(value: string | undefined) {
    const old = this.type;
    this.type = value;
    if (this.CanUpgrade()[0]) {
      if (old !== undefined) {
        this.inst.removeTag(`${old}_upgradeable`);
      }
      if (value !== undefined) {
        this.inst.addTag(`${value}_upgradeable`);
      }
    }
  }

  get stage(): number | undefined {
    return this.stageValue;
  }
  set stage(value: number | undefined) {
    this.stageValue = value;
    this.onstage();
  }
  get numstages(): number | undefined {
    return this.numstagesValue;
  }
  set numstages(value: number | undefined) {
    this.numstagesValue = value;
    this.onstage();
  }

  /** Lua 13-15, onstage: AddOrRemoveTag(upgradetype.."_upgradeable", CanUpgrade()). */
  private onstage(): void {
    const tag = `${this.type}_upgradeable`;
    if (this.CanUpgrade()[0]) {
      this.inst.addTag(tag);
    } else {
      this.inst.removeTag(tag);
    }
  }

  /** Lua 35-37. */
  SetOnUpgradeFn(fn: UpgradeFn<Inst, Performer, Item> | undefined): void {
    this.onupgradefn = fn;
  }

  /** Lua 39-41. */
  SetCanUpgradeFn(fn: CanUpgradeFn<Inst> | undefined): void {
    this.canupgradefn = fn;
  }

  /** Lua 43-45. */
  GetStage(): number | undefined {
    return this.stage;
  }

  /** Lua 47-49. */
  SetStage(num: number | undefined): void {
    this.stage = num;
  }

  /** Lua 51-58: the next stage with its upgrade count reset, returning the onstageadvancefn result. */
  AdvanceStage(): unknown {
    this.stage = (this.stage ?? 0) + 1;
    this.numupgrades = 0;

    if (this.onstageadvancefn !== undefined) {
      return this.onstageadvancefn(this.inst);
    }
    return undefined;
  }

  /** Lua 60-73: below numstages, and the canupgradefn verdict and refusal reason when one is set. */
  CanUpgrade(): CanUpgradeResult {
    const not_at_max =
      this.stageValue !== undefined && this.numstagesValue !== undefined && this.stageValue < this.numstagesValue;

    if (this.canupgradefn !== undefined) {
      const [can_upgrade, reason] = this.canupgradefn(this.inst);
      if (can_upgrade) {
        return [not_at_max];
      }

      return [false, reason];
    }

    return [not_at_max];
  }

  /** Lua 75-93: counts the upgrader value, consumes one of the item, runs onupgradefn and advances a full stage. */
  Upgrade(obj: Item, upgrade_performer?: Performer): true {
    this.numupgrades = this.numupgrades + obj.components.upgrader.upgradevalue;

    if (obj.components.stackable !== undefined) {
      // stackable:Get(1):Remove()
      obj.components.stackable.Consume();
    } else {
      obj.remove();
    }

    if (this.onupgradefn !== undefined) {
      this.onupgradefn(this.inst, upgrade_performer, obj);
    }

    if (this.numupgrades >= this.upgradesperstage) {
      this.AdvanceStage();
    }

    return true;
  }

  /** Lua 96-101. */
  OnSave(): UpgradeableSave {
    return { numupgrades: this.numupgrades, ...(this.stage === undefined ? {} : { stage: this.stage }) };
  }
  /** Lua 103-106. */
  OnLoad(data: UpgradeableSave): void {
    this.numupgrades = data.numupgrades;
    this.stage = data.stage;
  }

  // /** Lua 109-130: GetDebugString; the project has no component debug view. */
  // GetDebugString(): unknown {
  //   // Lua 110: local str = ""
  //   TODO<void>(110);
  //   if (
  //     // Lua 112: self.upgradetype
  //     TODO<boolean>(112)
  //   ) {
  //     // Lua 113: str = str..string.format("Upgrade type: %s; ", self.upgradetype)
  //     TODO<void>(113);
  //   }
  //   if (
  //     // Lua 116: self.stage
  //     TODO<boolean>(116)
  //   ) {
  //     // Lua 117: str = str..string.format("Current stage: %d", self.stage)
  //     TODO<void>(117);
  //     if (
  //       // Lua 118: self.numstages
  //       TODO<boolean>(118)
  //     ) {
  //       // Lua 119: str = str..string.format(" / %d; ", self.numstages)
  //       TODO<void>(119);
  //     } else {
  //       // Lua 121: str = str.."; "
  //       TODO<void>(121);
  //     }
  //   }
  //   if (
  //     // Lua 125: self.numupgrades and self.upgradesperstage
  //     TODO<boolean>(125)
  //   ) {
  //     // Lua 126: str = str..string.format("Upgrade Count: %d / %d", self.numupgrades, self.upgradesperstage)
  //     TODO<void>(126);
  //   }
  //   // Lua 129: return str
  //   return TODO<unknown>(129);
  // }
}
