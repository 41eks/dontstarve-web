import type { Combat, CombatInst } from './combat';
import { GetTime } from './gameTimeScheduler';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/** What SetLeader reaches on the leader: its leader component, and its removal. */
export interface FollowerLeader {
  readonly components?: { readonly leader?: Pick<import('./leader').Leader, 'AddFollower' | 'RemoveFollower'> };
  ListenForEvent?(name: string, fn: () => void): () => void;
}

/**
 * components/follower.lua: whom the inst follows. Not ported: leashing (StartLeashing with its teleport to a player or
 * item leader), the player leader cached across a save with the loyalty time OnSave keeps for it, item owners and
 * roll calls (Lua 205-211, a leader's leaderrollcall).
 */
export class Follower<Target> {
  leader?: Target;
  /** Lua 30: leader.lua passes its new targets on to the inst. */
  canaccepttarget = true;
  /** leader.lua: the inst keeps following when it or its leader dies. */
  keepdeadleader?: boolean;
  /** Read by others, as SGtornado.lua does; KeepLeaderOnAttacked and LoseLeaderOnAttacked write it. */
  keepleaderonattacked?: boolean;
  /** Lua 31: the loyalty never wears off, and more is not counted. */
  neverexpire?: boolean;
  /** Lua 201-203: whether a leader's roll call may summon the inst. */
  canberollcalledfn?: (inst: Follower<Target>['inst'], leader: Target) => boolean;
  private stopLeader?: () => void;
  private stopAttacked?: () => void;
  private readonly inst: {
    PushEvent(name: string, data?: unknown): void;
    /** What SetLeader calls on the inst's other components when the leader changes. */
    readonly components?: {
      readonly followermemory?: { OnChangedLeader(leader: unknown): void };
      readonly combat?: Pick<Combat, 'target' | 'CanBeAlly' | 'DropTarget'>;
    };
  };

  private readonly isNear?: (target: Target, distance: number) => boolean;

  constructor(inst: Follower<Target>['inst'], isNear?: (target: Target, distance: number) => boolean) {
    this.inst = inst;
    this.isNear = isNear;
    this.ListenForAttacked();
  }

  /** Lua 1-7 onattacked: an attack by the leader loses it. */
  private ListenForAttacked(): void {
    this.stopAttacked = (this.inst as Partial<PrefabInstance>).ListenForEvent?.('attacked', (_, data) => {
      if (this.leader !== undefined && (this.leader as unknown) === data.attacker) {
        this.SetLeader(undefined);
      }
    });
  }

  // Lua 461-473
  KeepLeaderOnAttacked(): void {
    if (!this.keepleaderonattacked) {
      this.keepleaderonattacked = true;
      this.stopAttacked?.();
      this.stopAttacked = undefined;
    }
  }
  LoseLeaderOnAttacked(): void {
    if (this.keepleaderonattacked) {
      this.keepleaderonattacked = undefined;
      this.ListenForAttacked();
    }
  }

  // Lua 201-203
  SetCanBeRollCalledFn(fn: Follower<Target>['canberollcalledfn']): void {
    this.canberollcalledfn = fn;
  }

  /** The end of the loyalty task, and the most loyalty AddLoyaltyTime gives. */
  targettime?: number;
  maxfollowtime?: number;
  private task?: { Cancel(): void };
  // Lua 353-359
  GetLoyaltyPercent(): number {
    if (this.targettime !== undefined && this.maxfollowtime !== undefined) {
      const timeLeft = Math.max(0, this.targettime - GetTime());
      return timeLeft / this.maxfollowtime;
    }
    return 0;
  }
  // Lua 365-389. Not ported (Lua 370-373): leader.loyaltyeffectiveness, which nothing ported sets.
  AddLoyaltyTime(time: number): void {
    if (this.neverexpire) {
      return;
    }
    const inst = this.inst as unknown as PrefabInstance;
    const current_time = GetTime();
    const maxfollowtime = this.maxfollowtime ?? 0;
    if (this.targettime !== undefined) {
      this.targettime = Math.min(
        Math.max(Math.max(current_time, this.targettime) + time, current_time),
        current_time + maxfollowtime,
      );
    } else {
      this.targettime = current_time + Math.min(Math.max(time, 0), maxfollowtime);
    }

    this.inst.PushEvent('gainloyalty', { leader: this.leader });

    this.task?.Cancel();
    this.task = inst.DoTaskInTime(this.targettime - current_time, () => this.StopFollowing());
  }
  // Lua 391-397
  CancelLoyaltyTask(): void {
    this.targettime = undefined;
    this.task?.Cancel();
    this.task = undefined;
  }
  GetLeader(): Target | undefined {
    return this.leader;
  }

  IsNearLeader(distance: number): boolean {
    return this.leader !== undefined && this.isNear?.(this.leader, distance) === true;
  }

  /** Follower.OnChangedLeader(inst, new_leader, prev_leader), a prefab's callback when the leader changes. */
  OnChangedLeader?: (
    inst: Follower<Target>['inst'],
    new_leader: Target | undefined,
    prev_leader: Target | undefined,
  ) => void;
  // Lua 289-351. A leader with a leader component sends startfollowing and stopfollowing itself; for one
  // without, the follower sends them in its place.
  SetLeader(new_leader?: Target): void {
    const inst = this.inst as unknown as PrefabInstance;
    const prev_leader = this.leader;
    const changed_leader = prev_leader !== new_leader;

    if (prev_leader !== undefined && changed_leader) {
      const { leader } = (prev_leader as FollowerLeader).components ?? {};
      if (leader !== undefined) {
        leader.RemoveFollower(inst);
      }

      this.stopLeader?.();
      this.stopLeader = undefined;

      this.CancelLoyaltyTask();

      this.leader = undefined;
      if (leader === undefined) {
        this.inst.PushEvent('stopfollowing', { leader: prev_leader });
      }
    }

    if (new_leader !== undefined && this.leader !== new_leader) {
      this.leader = new_leader;

      const { leader } = (new_leader as FollowerLeader).components ?? {};
      if (leader !== undefined) {
        leader.AddFollower(inst);
      } else {
        this.inst.PushEvent('startfollowing', { leader: new_leader });
      }

      this.stopLeader = (new_leader as FollowerLeader).ListenForEvent?.('onremove', () => this.SetLeader(undefined));
    }

    if (changed_leader) {
      this.inst.components?.followermemory?.OnChangedLeader(new_leader);
      if (this.OnChangedLeader) {
        this.OnChangedLeader(this.inst, new_leader, prev_leader);
      }
      const combat = this.inst.components?.combat;
      const target: CombatInst | undefined = combat?.target;
      if (combat && target && combat.CanBeAlly(target)) {
        combat.DropTarget();
      }
      this.inst.PushEvent('leaderchanged', { new: new_leader, old: prev_leader });
    }
  }
  // Lua 448-459
  IsLeaderSame(guy: { readonly components: { follower?: { GetLeader(): unknown } } }): boolean {
    const leader = this.GetLeader();
    if (leader === undefined) {
      return false;
    }
    const otherfollower = guy.components.follower;
    if (otherfollower === undefined) {
      return false;
    }
    return leader === otherfollower.GetLeader();
  }
  // Lua 401-412
  StopFollowing(): void {
    if (this.neverexpire) {
      return;
    }
    if ((this.inst as { isValid?(): boolean }).isValid?.() ?? true) {
      this.targettime = undefined;
      this.inst.PushEvent('loseloyalty', { leader: this.leader });
      this.SetLeader(undefined);
    }
  }
  // Lua 495-519. The leader drops a removed follower itself, on its onremove.
  OnRemoveFromEntity(): void {
    this.task?.Cancel();
    this.task = undefined;
    this.stopAttacked?.();
    this.stopAttacked = undefined;
    this.stopLeader?.();
    this.stopLeader = undefined;
  }
}
