export interface FollowerLeader {
  ListenForEvent?(name: string, fn: () => void): () => void;
}

/** follower.lua's non-loyalty membership branch, used by formationleader. */
export class Follower<Target> {
  leader?: Target;
  private stopLeader?: () => void;
  private readonly inst: { PushEvent(name: string, data?: unknown): void };

  private readonly isNear?: (target: Target, distance: number) => boolean;

  constructor(inst: Follower<Target>['inst'], isNear?: (target: Target, distance: number) => boolean) {
    this.inst = inst;
    this.isNear = isNear;
  }

  GetLeader(): Target | undefined {
    return this.leader;
  }

  IsNearLeader(distance: number): boolean {
    return this.leader !== undefined && this.isNear?.(this.leader, distance) === true;
  }

  SetLeader(leader?: Target): void {
    if (leader === this.leader) {
      return;
    }
    const old = this.leader;
    this.stopLeader?.();
    this.stopLeader = undefined;
    this.leader = leader;
    this.stopLeader = (leader as FollowerLeader | undefined)?.ListenForEvent?.('onremove', () => this.StopFollowing());
    if (old !== undefined) {
      this.inst.PushEvent('stopfollowing', { leader: old });
    }
    if (leader !== undefined) {
      this.inst.PushEvent('startfollowing', { leader });
    }
    this.inst.PushEvent('leaderchanged', { new: leader, old });
  }
  StopFollowing(): void {
    this.SetLeader();
  }
  dispose(): void {
    this.StopFollowing();
  }
}
