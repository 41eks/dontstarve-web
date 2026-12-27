import type { LuaFn } from './luaFn';

export interface RecallMarkInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  readonly components: { readonly recallmark?: RecallMark };
}

/** recallmark.lua OnSave. Positions are in world units, as every saved position. */
export interface RecallMarkSaveData {
  recall_x?: number;
  recall_y?: number;
  recall_z?: number;
  recall_worldid?: string;
}
export interface RecallMarkPosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
export type OnMarkPositionFn<Inst> = LuaFn<
  [inst: Inst, recall_x?: number, recall_y?: number, recall_z?: number, recall_worldid?: string]
>;

/** Lua 1-5: components/recallmark.lua `RecallMark`. `GetShardId` is TheShard:GetShardId(). */
export class RecallMark<Inst extends RecallMarkInst = RecallMarkInst> {
  readonly inst: Inst;
  private readonly GetShardId: () => string;
  recall_x?: number;
  recall_y?: number;
  recall_z?: number;
  recall_worldid?: string;
  onMarkPosition?: OnMarkPositionFn<Inst>;

  constructor(inst: Inst, GetShardId: () => string) {
    this.inst = inst;
    this.GetShardId = GetShardId;
    // Lua 4
    inst.addTag('recall_unmarked');
  }

  /** Lua 7-26. */
  MarkPosition(recall_x?: number, recall_y?: number, recall_z?: number, recall_worldid?: string): boolean {
    // Lua 8
    if (recall_x !== undefined) {
      // Lua 9
      recall_y ??= 0;
      recall_z ??= 0;
      // Not ported (Lua 10-13): no vault or wagpunk arena is ported, so teleporting is always permitted.
      //   if not IsTeleportingPermittedFromPointToPoint(recall_x, recall_y, recall_z, recall_x, recall_y, recall_z) then
      //     return false, "NO_TELEPORT_ZONE"
      //   end
      // Lua 14-17
      this.recall_x = recall_x;
      this.recall_y = recall_y;
      this.recall_z = recall_z;
      this.inst.removeTag('recall_unmarked');
      // Lua 19
      this.recall_worldid = recall_worldid ?? this.GetShardId();
    }
    // Lua 22-24
    this.onMarkPosition?.(this.inst, recall_x, recall_y, recall_z, recall_worldid);
    return true;
  }

  /** Lua 28-33. */
  Copy(rhs: { readonly components: { readonly recallmark?: RecallMark } } | undefined): void {
    const mark = rhs?.components.recallmark;
    // Lua 30-32
    if (mark) {
      this.MarkPosition(mark.recall_x, mark.recall_y, mark.recall_z, mark.recall_worldid);
    }
  }

  /** Lua 35-37. */
  IsMarked(): boolean {
    return this.recall_worldid !== undefined;
  }

  /** Lua 39-41. */
  IsMarkedForSameShard(): boolean {
    return this.recall_worldid === this.GetShardId();
  }

  /** Lua 43-49. */
  GetMarkedPosition(): RecallMarkPosition | undefined {
    // Lua 44-46
    if (this.recall_worldid !== undefined && this.recall_worldid === this.GetShardId()) {
      return { x: this.recall_x!, y: this.recall_y!, z: this.recall_z! };
    }
    return undefined;
  }

  /** Lua 51-58. */
  OnSave(): RecallMarkSaveData | undefined {
    return this.recall_worldid === undefined
      ? undefined
      : {
          recall_x: this.recall_x,
          recall_y: this.recall_y,
          recall_z: this.recall_z,
          recall_worldid: this.recall_worldid,
        };
  }

  /** Lua 60-64. */
  OnLoad(data: RecallMarkSaveData | undefined): void {
    if (data?.recall_worldid !== undefined) {
      this.MarkPosition(data.recall_x, data.recall_y, data.recall_z, data.recall_worldid);
    }
  }
}
