import { removeComponent } from '../../prefab/src/components';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { Follower } from './follower';
import { SourceModifierList } from './sourcemodifierlist';

/** tuning.lua 9436-9437: clockworks a player can lead, per type. */
const CLOCKWORK_MAX_FOLLOWING = 2;
const CLOCKWORK_MAX_FOLLOWING_CHESSFRIEND = 3;

const CHESS_TYPES = ['rook', 'knight', 'bishop'] as const;
export type ChessType = (typeof CHESS_TYPES)[number];

interface ClockworkEnts {
  num: number;
  readonly ents: Set<PrefabInstance>;
}

/** Lua 1-20: components/clockworktracker.lua, the clockworks a player leads. The event YOTH is not active. */
export class ClockworkTracker {
  readonly inst: PrefabInstance;
  // Lua 3-8
  private readonly ents: Readonly<Record<ChessType, ClockworkEnts>> = {
    rook: { num: 0, ents: new Set() },
    knight: { num: 0, ents: new Set() },
    bishop: { num: 0, ents: new Set() },
  };
  /** Lua 10: bonus slots are shared between types, but are distributed evenly. */
  readonly bonus = new SourceModifierList(0, (a, b) => a + b);

  constructor(inst: PrefabInstance) {
    // Lua 2
    this.inst = inst;
  }

  // Lua 14
  private readonly _onclockworkremoved = (ent: PrefabInstance): void => this.RemoveClockwork(ent);
  // Lua 15-19
  private readonly _onclockworkleaderchanged = (ent: PrefabInstance, data: unknown): void => {
    if ((data as { new?: unknown } | undefined)?.new !== this.inst) {
      this.RemoveClockwork(ent);
    }
  };

  /** Lua 22-29. */
  OnRemoveFromEntity(): void {
    // Lua 23-28
    for (const chesstype of CHESS_TYPES) {
      for (const ent of this.ents[chesstype].ents) {
        this.inst.RemoveEventCallback('onremove', this._onclockworkremoved, ent);
        this.inst.RemoveEventCallback('leaderchanged', this._onclockworkleaderchanged, ent);
      }
    }
  }

  /** Lua 31-37. */
  GetChessType(ent: { hasTag(tag: string): boolean }): ChessType | undefined {
    // Lua 32-36
    return CHESS_TYPES.find(chesstype => ent.hasTag(chesstype));
  }

  // Not ported (Lua 39-63, 140-158): OverrideMaxFollowersForType, SetBonus and their RevalidateFollowers; only the
  // YOTH knight hats and shrine, which are not ported, change the limits.
  // OverrideMaxFollowersForType(chesstype, max): void {
  //   // Lua 40-51: v.max = max, RevalidateFollowers when it is lower, TryRemoveComponentIfClear when it is nil
  // }
  // SetBonus(source, bonus, key): void {
  //   // Lua 55-62: self.bonus:SetModifier(source, bonus, key), RevalidateFollowers when it is lower
  // }
  // RevalidateFollowers(): void {
  //   // Lua 141-157: follower:SetLeader(nil) for each clockwork over its type's limit, bishops first
  // }

  /** Lua 65-68. */
  GetCountForType(chesstype: ChessType | undefined): number {
    // Lua 66-67
    return chesstype === undefined ? 0 : this.ents[chesstype].num;
  }

  /** Lua 70-76. */
  GetMaxForType(chesstype: ChessType | undefined): number {
    // Not ported (Lua 71-73): SPECIAL_EVENTS.YOTH, during which knights have no limit.
    // Lua 74-75. Not ported: v.max, which only OverrideMaxFollowersForType sets.
    if (chesstype === undefined) {
      return 0;
    }
    return this.inst.hasTag('chessfriend') ? CLOCKWORK_MAX_FOLLOWING_CHESSFRIEND : CLOCKWORK_MAX_FOLLOWING;
  }

  /** Lua 78-85. */
  GetBonusForType(chesstype: ChessType | undefined): number {
    // Lua 79-80
    if (chesstype === undefined) {
      return 0;
    }
    // Not ported (Lua 81-82): SPECIAL_EVENTS.YOTH, during which knights take no bonus and the rest half each.
    // Lua 84
    return Math.ceil(this.bonus.Get() / 3);
  }

  /** Lua 87-108. */
  CanAddClockwork(ent: PrefabInstance): boolean {
    // Lua 88-90
    const chesstype = this.GetChessType(ent);
    const count = this.GetCountForType(chesstype);
    let max = this.GetMaxForType(chesstype);
    // Lua 91-92
    if (count < max) {
      return true;
      // Lua 93
    } else if (count < max + this.GetBonusForType(chesstype)) {
      // Lua 95-104: see if we've used up all our bonus slots yet
      let bonuscount = 0;
      for (const type of CHESS_TYPES) {
        const { num } = this.ents[type];
        max = this.GetMaxForType(type);
        if (num > max) {
          bonuscount += num - max;
          if (bonuscount >= this.bonus.Get()) {
            return false;
          }
        }
      }
      // Lua 105
      return true;
    }
    // Lua 107
    return false;
  }

  /** Lua 110-121. */
  AddClockwork(ent: PrefabInstance): void {
    // Lua 111-112
    const chesstype = this.GetChessType(ent);
    if (chesstype) {
      // Lua 113-118
      const v = this.ents[chesstype];
      if (!v.ents.has(ent)) {
        v.ents.add(ent);
        v.num += 1;
        this.inst.ListenForEvent('onremove', this._onclockworkremoved, ent);
        this.inst.ListenForEvent('leaderchanged', this._onclockworkleaderchanged, ent);
      }
    }
  }

  /** Lua 123-138. */
  RemoveClockwork(ent: PrefabInstance): void {
    // Lua 124-125
    const chesstype = this.GetChessType(ent);
    if (chesstype) {
      // Lua 126-131
      const v = this.ents[chesstype];
      if (v.ents.has(ent)) {
        v.ents.delete(ent);
        v.num -= 1;
        this.inst.RemoveEventCallback('onremove', this._onclockworkremoved, ent);
        this.inst.RemoveEventCallback('leaderchanged', this._onclockworkleaderchanged, ent);
        // Lua 133-134
        if (v.num <= 0) {
          this.TryRemoveComponentIfClear();
        }
      }
    }
  }

  /** Lua 160-173. */
  TryRemoveComponentIfClear(): boolean {
    // Lua 161-162: self.bonus:HasAnyModifiers()
    if (!this.bonus.IsEmpty()) {
      return false;
    }
    // Lua 165-169. Not ported: v.max.
    if (CHESS_TYPES.some(chesstype => this.ents[chesstype].num > 0)) {
      return false;
    }
    // Lua 171-172
    removeComponent(this.inst as ClockworkLeader, 'clockworktracker');
    return true;
  }
}

/** A player with the tracker TryBefriendChess gives it. */
export type ClockworkLeader = PrefabInstance & {
  readonly components: PrefabInstance['components'] & {
    clockworktracker?: ClockworkTracker;
    follower?: Follower<PrefabInstance>;
  };
};
