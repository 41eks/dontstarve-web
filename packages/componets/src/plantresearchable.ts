import type { EventDataArgs } from './entityEvents';
import type { LuaFn } from './luaFn';

declare module './entityEvents' {
  interface EntityEventData {
    /** plantresearchable.lua LearnPlant, at the doer: the plant registry's key and its one-based stage. */
    learnplantstage: { readonly plant: string; readonly stage: number };
  }
}

export interface PlantResearchableInst {
  addTag(tag: string): void;
}

/** Who learns the plant. */
export interface PlantResearcher {
  PushEvent(event: 'learnplantstage', ...data: EventDataArgs<'learnplantstage'>): void;
}

/** What a research fn returns: `plant, stage`; a random seed has no plant. */
export type PlantResearchInfo = readonly [plant?: string, stage?: number];

/** Lua 1-5: components/plantresearchable.lua `PlantResearchable`. */
export class PlantResearchable<Inst extends PlantResearchableInst = PlantResearchableInst> {
  readonly inst: Inst;
  /** The source's spelling. */
  reasearchinfofn?: LuaFn<[inst: Inst], PlantResearchInfo>;

  constructor(inst: Inst) {
    // Lua 2
    this.inst = inst;
    // Lua 4
    this.inst.addTag('plantresearchable');
  }

  /** Lua 7-9. */
  SetResearchFn(fn: LuaFn<[inst: Inst], PlantResearchInfo> | undefined): void {
    // Lua 8
    this.reasearchinfofn = fn;
  }

  /** Lua 11-15. */
  GetResearchInfo(): PlantResearchInfo {
    // Lua 12
    if (this.reasearchinfofn) {
      // Lua 13
      return this.reasearchinfofn(this.inst);
    }
    return [];
  }

  /** Lua 17-20. */
  IsRandomSeed(): boolean {
    // Lua 18
    const [plant] = this.GetResearchInfo();
    // Lua 19
    return plant === undefined;
  }

  /** Lua 22-27. */
  LearnPlant(doer: PlantResearcher): void {
    // Lua 23
    const [plant, stage] = this.GetResearchInfo();
    // Lua 24
    if (plant !== undefined && stage !== undefined) {
      // Lua 25
      doer.PushEvent('learnplantstage', { plant, stage });
    }
  }
}
