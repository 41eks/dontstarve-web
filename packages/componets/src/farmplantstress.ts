import { shuffleArray } from '../../prefab/src/util';
import type { LuaFn } from './luaFn';
import { GetString, type SpeakerInst } from './stringutil';

/** constants.lua FARM_PLANT_STRESS. */
export const FARM_PLANT_STRESS = { NONE: 1, LOW: 2, MODERATE: 3, HIGH: 4 } as const;
export type FarmPlantStressState = (typeof FARM_PLANT_STRESS)[keyof typeof FARM_PLANT_STRESS];

export interface FarmPlantStressInst {
  addTag(tag: string): void;
  readonly components: { readonly burnable?: { IsSmoldering(): boolean } };
}

/** testfn(inst, currentstress, apply): whether the category stresses the plant now. */
export type StressTestFn<Inst> = LuaFn<[inst: Inst, currentstress: boolean | undefined, apply: boolean], boolean>;
/** onchangefn(inst, stressed, doer). */
export type StressChangeFn<Inst> = LuaFn<[inst: Inst, stressed: boolean, doer: unknown]>;

/** FarmPlantStress:OnSave's record. */
export interface FarmPlantStressSaveData {
  final_stress_state?: FarmPlantStressState;
  stress_points: number;
  stressors: Record<string, boolean>;
}

/** Lua 3-15: components/farmplantstress.lua `FarmPlantStress`. */
export class FarmPlantStress<Inst extends FarmPlantStressInst = FarmPlantStressInst> {
  readonly inst: Inst;
  /** Whether each category failed since the last checkpoint. */
  readonly stressors: Record<string, boolean> = {};
  readonly stressors_testfns: Record<string, StressTestFn<Inst>> = {};
  readonly stressor_fns: Record<string, StressChangeFn<Inst> | undefined> = {};
  stress_points = 0;
  num_stressors = 0;
  final_stress_state: FarmPlantStressState | undefined;
  /** The points of the last checkpoint, and the most every checkpoint so far could have given; neither is saved. */
  checkpoint_stress_points: number | undefined;
  max_stress_points: number | undefined;
  oninteractwithfn?: LuaFn<[inst: Inst, doer: unknown], boolean>;

  constructor(inst: Inst) {
    // Lua 4
    this.inst = inst;
    // Lua 14
    inst.addTag('farmplantstress');
  }

  /** Lua 17-22. */
  AddStressCategory(name: string, testfn: StressTestFn<Inst>, onchangefn?: StressChangeFn<Inst>): void {
    // Lua 18
    this.stressors[name] = true;
    // Lua 19
    this.stressors_testfns[name] = testfn;
    // Lua 20
    this.stressor_fns[name] = onchangefn;
    // Lua 21
    this.num_stressors = this.num_stressors + 1;
  }

  /** Lua 24-26. */
  CopyFrom(rhs: Pick<FarmPlantStress, 'OnSave'>): void {
    // Lua 25
    this.OnLoad(rhs.OnSave());
  }

  /** Lua 28-35. */
  Reset(): void {
    // Lua 29-31
    for (const stressor of Object.keys(this.stressors)) {
      this.stressors[stressor] = true;
    }
    // Lua 33
    this.stress_points = 0;
    // Lua 34
    this.final_stress_state = undefined;
  }

  /** Lua 37-45. */
  SetStressed(name: string, stressed: boolean, doer?: unknown): void {
    // Lua 38
    const prev = this.stressors[name];
    // Lua 39
    if (prev !== undefined) {
      // Lua 40
      this.stressors[name] = stressed;
      // Lua 41-43
      if (stressed !== prev) {
        this.stressor_fns[name]?.(this.inst, stressed, doer);
      }
    }
  }

  /** Lua 47-70. */
  MakeCheckpoint(): void {
    // Not ported (Lua 48-53): the print for the console's selected entity, `c_sel() == self.inst`.
    // Lua 55
    let stress = 0;
    // Lua 56-62
    for (const [stressor, stressed] of Object.entries(this.stressors)) {
      if (stressed) {
        stress = stress + 1;
      } else {
        this.stressors[stressor] = true;
      }
    }
    // Lua 65
    this.stress_points = this.stress_points + stress;
    // Lua 68
    this.checkpoint_stress_points = stress;
    // Lua 69
    this.max_stress_points = (this.max_stress_points ?? 0) + this.num_stressors;
  }

  /** Lua 72-80. */
  CalcFinalStressState(): FarmPlantStressState {
    // Lua 73
    const stress = this.stress_points;
    // Lua 74-77: one mistake is allowed; one and a half categories can fail; almost three can.
    this.final_stress_state =
      stress <= 1
        ? FARM_PLANT_STRESS.NONE
        : stress <= 6
          ? FARM_PLANT_STRESS.LOW
          : stress <= 11
            ? FARM_PLANT_STRESS.MODERATE
            : FARM_PLANT_STRESS.HIGH;
    // Lua 79
    return this.final_stress_state;
  }

  /** Lua 82-84. */
  GetFinalStressState(): FarmPlantStressState | undefined {
    // Lua 83
    return this.final_stress_state;
  }

  /** Lua 86-88. */
  OnInteractWith(doer: unknown): boolean {
    // Lua 87
    return this.oninteractwithfn !== undefined && this.oninteractwithfn(this.inst, doer);
  }

  /** Lua 90-118. */
  GetStressDescription(
    viewer: SpeakerInst & { readonly components?: { readonly inventory?: { EquipHasTag?(tag: string): boolean } } },
  ): string | undefined {
    // Lua 91-92
    if ((this.inst as unknown) === viewer) {
      return undefined;
    }
    // Not ported (Lua 93-94): CanEntitySeeTarget's DESCRIBE_TOODARK, whose light query inspectable.ts lacks as well.
    // Lua 95-97
    if (this.inst.components.burnable?.IsSmoldering()) {
      return GetString(viewer, 'DESCRIBE_SMOLDERING');
    }
    // Lua 99-104
    const stressors: string[] = [];
    for (const [stressor, testfn] of Object.entries(this.stressors_testfns)) {
      if (testfn(this.inst, this.stressors[stressor], false)) {
        stressors.push(stressor);
      }
    }
    // Lua 106-107
    if (stressors.length === 0) {
      return GetString(viewer, 'DESCRIBE_PLANTHAPPY');
    }
    // Lua 108-110
    if (viewer.hasTag('plantkin') || viewer.components?.inventory?.EquipHasTag?.('detailedplanthappiness')) {
      const stressor = shuffleArray(stressors)[0]!;
      return GetString(viewer, `DESCRIBE_PLANTSTRESSOR${stressor.toUpperCase()}`);
    }
    // Lua 112-116
    return GetString(viewer, stressors.length >= 5 ? 'DESCRIBE_PLANTVERYSTRESSED' : 'DESCRIBE_PLANTSTRESSED');
  }

  /** Lua 120-126. */
  OnSave(): FarmPlantStressSaveData {
    // Lua 121-125
    return {
      ...(this.final_stress_state === undefined ? {} : { final_stress_state: this.final_stress_state }),
      stress_points: this.stress_points,
      stressors: { ...this.stressors },
    };
  }

  /** Lua 128-136. */
  OnLoad(data: FarmPlantStressSaveData | undefined): void {
    // Lua 129
    if (data !== undefined) {
      // Lua 130
      this.final_stress_state = data.final_stress_state;
      // Lua 131
      this.stress_points = data.stress_points;
      // Lua 132-134: a category the record lacks is dropped, as assigning nil does.
      for (const k of Object.keys(this.stressors)) {
        const stressed = data.stressors[k];
        if (stressed === undefined) {
          delete this.stressors[k];
        } else {
          this.stressors[k] = stressed;
        }
      }
    }
  }

  /** Lua 138-147. */
  GetDebugString(): string {
    // Lua 139
    const final_stress =
      this.final_stress_state === undefined
        ? ''
        : `, Final: ${Object.entries(FARM_PLANT_STRESS).find(([, state]) => state === this.final_stress_state)?.[0]}`;
    // Lua 140
    let str = `${this.stress_points}/${this.max_stress_points ?? 0} Prev Checkpoint:${this.checkpoint_stress_points}${final_stress}`;
    // Lua 142-144
    for (const [stressor, testfn] of Object.entries(this.stressors_testfns)) {
      str += `\n  ${stressor}:${testfn(this.inst, this.stressors[stressor], false) ? 'stressed' : 'calm'}`;
    }
    // Lua 146
    return str;
  }
}
