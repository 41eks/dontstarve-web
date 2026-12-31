import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { POPULATING, type EntityTask, type PrefabInstance } from '../../prefab/src/prefabInstance';
import type { EventData } from './entityEvents';
import type { LuaFn } from './luaFn';
import { TheWorld } from '../../prefab/src/TheWorld';
import { AllPlayers } from '../../prefab/src/AllPlayers';

export interface FollowerMemorySaveData {
  readonly id: string;
  readonly char?: string;
  /** The leader was followed when saved, so the load loses it. */
  readonly lost?: boolean;
}

type ReuniteLeaderFn = LuaFn<[inst: PrefabInstance, player: PrefabInstance]>;
type LeaderLostFn = LuaFn<[inst: PrefabInstance]>;

const userid = (ent: unknown): string | undefined => (ent as { userid?: string } | undefined)?.userid;

/** Lua 82-90. */
function OnAttacked(inst: PrefabInstance, data: EventData<'attacked'>): void {
  // Lua 83
  const attackerid = data && data.attacker && userid(data.attacker);
  // Lua 84
  if (attackerid) {
    // Lua 85
    const self = (inst.components as { followermemory?: FollowerMemory }).followermemory!;
    // Lua 86-88
    if (attackerid === self.leaderid) {
      self.ForgetLeader();
    }
  }
}

/** Lua 106-114. */
function CheckPlayer(inst: PrefabInstance, self: FollowerMemory, player: PrefabInstance): void {
  void inst;
  // Lua 107-108
  if (player.prefab !== self.leaderchar) {
    self.ForgetLeader();
    // Lua 109-110
  } else if (!player.isValid()) {
    self.StopTrackingPlayer();
    // Lua 111-112
  } else if (self.onreuniteleaderfn && self.inst.IsNear(player, self.reuniterange)) {
    self.onreuniteleaderfn(self.inst, player);
  }
}

/** Lua 1-10: components/followermemory.lua. */
export class FollowerMemory {
  readonly inst: PrefabInstance;
  /** World units; 40 DST units by default. */
  reuniterange: number;
  onreuniteleaderfn?: ReuniteLeaderFn;
  onleaderlostfn?: LeaderLostFn;
  leaderid?: string;
  leaderchar?: string;
  /** self.watching: RemoveEventCallback for the ms_playerjoined listener on TheWorld. */
  private watching?: () => void;
  /** self.task, with its `player` field. */
  private task?: { readonly task: EntityTask; readonly player: PrefabInstance };
  private _loading_lost_leader?: boolean;

  constructor(inst: PrefabInstance) {
    // Lua 2-3. The other fields start as nil (Lua 4-9).
    this.inst = inst;
    this.reuniterange = dstUnitsToWorld(40);
  }

  // Not ported (Lua 15-17): SetReuniteRange; no ported prefab changes the range.
  // SetReuniteRange(dist: number): void {
  //   // Lua 16: self.reuniterange = dist
  // }

  /** Lua 21-23. It's up to the fn whether to actually set the leader or not. */
  SetOnReuniteLeaderFn(fn: ReuniteLeaderFn): void {
    // Lua 22
    this.onreuniteleaderfn = fn;
  }

  /** Lua 27-29. If the leader was already lost when saving, then it will not trigger again on load. */
  SetOnLeaderLostFn(fn: LeaderLostFn): void {
    // Lua 28
    this.onleaderlostfn = fn;
  }

  /** Lua 31-40. */
  RememberAndSetLeader(player: PrefabInstance): void {
    // Lua 32
    this.SetLeaderMem(userid(player), player.prefab);
    // Lua 33-34
    const follower = this.follower();
    if (follower) {
      follower.SetLeader(player);
      // Lua 35-36
    } else if (this.leaderid) {
      this.StartWatchingForLeader();
    } else {
      // Lua 38
      this.StopWatchingForLeader();
    }
  }

  /** Lua 42-54. For a leader who is not there to follow; one already followed is only remembered if it is them. */
  RememberLeaderDetails(id: string, prefab: string | undefined): void {
    // Lua 43
    const leader = this.follower()?.GetLeader();
    // Lua 44
    if (leader === undefined) {
      // Lua 45
      this.SetLeaderMem(id, prefab);
      // Lua 46-50
      if (this.leaderid) {
        this.StartWatchingForLeader();
      } else {
        this.StopWatchingForLeader();
      }
      // Lua 51-52
    } else if (userid(leader) === id && leader.prefab === prefab) {
      this.SetLeaderMem(id, prefab);
    }
  }

  /** Lua 56-59. */
  ForgetLeader(): void {
    // Lua 57
    this.SetLeaderMem(undefined);
    // Lua 58
    this.StopWatchingForLeader();
  }

  /** Lua 61-63. */
  HasRememberedLeader(): boolean {
    // Lua 62
    return this.leaderid !== undefined;
  }

  /** Lua 65-67. */
  IsRememberedLeader(target: PrefabInstance): boolean {
    // Lua 66
    return this.leaderid !== undefined && userid(target) === this.leaderid && target.prefab === this.leaderchar;
  }

  /** Lua 69-71. */
  GetTrackingPlayer(): PrefabInstance | undefined {
    // Lua 70
    return this.task && this.task.player;
  }

  // Lua 80: FollowerMemory.OnRemoveFromEntity = FollowerMemory.ForgetLeader
  OnRemoveFromEntity(): void {
    this.ForgetLeader();
  }

  /** Lua 92-104. */
  SetLeaderMem(id: string | undefined, prefab?: string): void {
    // Lua 93
    if (id) {
      // Lua 94-95
      if (this.leaderid === undefined) {
        this.inst.ListenForEvent('attacked', OnAttacked);
      }
      // Lua 97-98
      this.leaderid = id;
      this.leaderchar = prefab;
      // Lua 99
    } else if (this.leaderid) {
      // Lua 100-102
      this.leaderid = undefined;
      this.leaderchar = undefined;
      this.inst.RemoveEventCallback('attacked', OnAttacked);
    }
  }

  /** Lua 116-125. */
  StartTrackingPlayer(player: PrefabInstance): void {
    // Lua 117
    if (this.task) {
      // Lua 118-119
      if (this.task.player === player) {
        return;
      }
      // Lua 121
      this.task.task.Cancel();
    }
    // Lua 123-124
    this.task = { task: this.inst.DoPeriodicTask(3, inst => CheckPlayer(inst, this, player), 0), player };
  }

  /** Lua 127-132. */
  StopTrackingPlayer(): void {
    // Lua 128-130
    if (this.task) {
      this.task.task.Cancel();
      this.task = undefined;
    }
  }

  /** Lua 134-150. */
  StartWatchingForLeader(): void {
    // Lua 135
    if (this.watching === undefined) {
      // Lua 136-145
      const watching = (player: PrefabInstance): void => {
        if (userid(player) === this.leaderid) {
          if (player.prefab !== this.leaderchar) {
            this.ForgetLeader();
          } else if (!this.inst.IsAsleep()) {
            this.StartTrackingPlayer(player);
          }
        }
      };
      const stop = TheWorld.ListenForEvent('ms_playerjoined', watching);
      this.watching = () => stop?.();
    }
    // Lua 147-148
    if (!this.inst.IsAsleep()) {
      this.OnEntityWake();
    }
  }

  /** Lua 152-158. */
  StopWatchingForLeader(): void {
    // Lua 153-156
    if (this.watching) {
      this.StopTrackingPlayer();
      this.watching();
      this.watching = undefined;
    }
  }

  // Lua 160: FollowerMemory.OnEntitySleep = FollowerMemory.StopTrackingPlayer
  OnEntitySleep(): void {
    this.StopTrackingPlayer();
  }

  /** Lua 162-175. */
  OnEntityWake(): void {
    // Lua 163
    if (this.watching) {
      // Lua 164
      for (const v of AllPlayers) {
        // Lua 165-171
        if (userid(v) === this.leaderid) {
          if (v.prefab === this.leaderchar) {
            this.StartTrackingPlayer(v);
          } else {
            this.ForgetLeader();
          }
          break;
        }
      }
    }
  }

  /** Lua 178-192. Called by the follower component as well. */
  OnChangedLeader(leader: unknown): void {
    // Lua 179
    if (leader) {
      // Lua 180-182
      if (userid(leader) !== this.leaderid || (leader as { prefab?: string }).prefab !== this.leaderchar) {
        this.SetLeaderMem(undefined);
      }
      // Lua 183
      this.StopWatchingForLeader();
      // Lua 184
    } else if (this.leaderid) {
      // Lua 185-187
      if (this.onleaderlostfn && (!POPULATING || this._loading_lost_leader)) {
        this.onleaderlostfn(this.inst);
      }
      // Lua 188
      this.StartWatchingForLeader();
    } else {
      // Lua 190
      this.StopWatchingForLeader();
    }
  }

  /** Lua 194-202. */
  OnSave(): FollowerMemorySaveData | undefined {
    // Lua 195-201: the leader will be lost when we reload.
    const leader = this.follower()?.GetLeader();
    return this.leaderid === undefined
      ? undefined
      : {
          id: this.leaderid,
          ...(this.leaderchar === undefined ? {} : { char: this.leaderchar }),
          ...(leader === undefined ? {} : { lost: true }),
        };
  }

  /** Lua 204-210. */
  OnLoad(data: FollowerMemorySaveData): void {
    // Lua 205
    this.SetLeaderMem(data.id, data.char);
    // Lua 207-209
    this._loading_lost_leader = data.lost;
    this.OnChangedLeader(this.follower()?.GetLeader());
    this._loading_lost_leader = undefined;
  }

  // Not ported (Lua 212-216): LoadPostPass clears the follower's cached player leader; follower.lua's
  // CachePlayerLeader is not ported, so there is none.
  // LoadPostPass(): void {
  //   // Lua 213-214: self.inst.components.follower:ClearCachedPlayerLeader()
  // }

  // Not ported (Lua 218-220): GetDebugString; the project has no debug entity panel.

  private follower(): import('./follower').Follower<PrefabInstance> | undefined {
    return (this.inst.components as { follower?: import('./follower').Follower<PrefabInstance> }).follower;
  }
}
