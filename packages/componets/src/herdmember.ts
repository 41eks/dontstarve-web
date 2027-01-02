import type { Vector3 } from 'three';

/** The herd entity a member belongs to, as far as herdmember.lua asks it. */
export interface HerdMemberHerd {
  isValid(): boolean;
  getPosition(): Vector3;
  readonly components: { herd?: { RemoveMember(member: never): void; GatherNearbyMembers(): void } };
}

export interface HerdMemberInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  getPosition(): Vector3;
  DoTaskInTime(time: number, fn: () => void): { Cancel(): void };
  readonly components: { health?: { IsDead(): boolean } };
}

/** SpawnPrefab(herdprefab) at a position, in the member's world. */
export type HerdSpawn = (prefab: string, position: Vector3) => HerdMemberHerd | undefined;

/**
 * components/herdmember.lua: the `herdmember` tag that follows `enabled`, the herd prefab and the herd the member belongs
 * to. Unless it joined one first, a member makes its own herd 8.1 seconds after it is made, which gathers the members
 * around it; one that leaves or is enabled again without a herd makes one 5 seconds later.
 */
export class HerdMember<Herd extends HerdMemberHerd = HerdMemberHerd> {
  herd?: Herd;
  herdprefab = 'beefaloherd';
  task?: { Cancel(): void };
  private enabledState = true;
  private readonly inst: HerdMemberInst;
  private readonly spawn: HerdSpawn;

  constructor(inst: HerdMemberInst, spawn: HerdSpawn) {
    this.inst = inst;
    this.spawn = spawn;
    //V2C: Recommended to explicitly add tag to prefab pristine state
    inst.addTag('herdmember');
    // NOTES(JBK): Keep this larger than herd component sample rate! Search string: HERDSAMPLER823
    this.task = inst.DoTaskInTime(8.1, () => this.OnInit());
  }

  get enabled(): boolean {
    return this.enabledState;
  }
  set enabled(enabled: boolean) {
    this.enabledState = enabled;
    if (enabled) {
      this.inst.addTag('herdmember');
    } else {
      this.inst.removeTag('herdmember');
    }
  }

  OnRemoveFromEntity(): void {
    this.task?.Cancel();
    this.task = undefined;
    this.inst.removeTag('herdmember');
  }

  SetHerd(herd: Herd | undefined): void {
    this.herd = herd;
  }
  SetHerdPrefab(prefab: string): void {
    this.herdprefab = prefab;
  }
  GetHerd(): Herd | undefined {
    return this.herd;
  }

  CreateHerd(): void {
    if (
      this.enabled &&
      (this.herd === undefined || !this.herd.isValid()) &&
      !(this.inst.components.health?.IsDead() ?? false)
    ) {
      const herd = this.spawn(this.herdprefab, this.inst.getPosition());
      herd?.components.herd?.GatherNearbyMembers();
    }
  }

  Leave(): void {
    if (this.herd?.isValid()) {
      this.herd.components.herd?.RemoveMember(this.inst as never);
    }
    if (this.enabled) {
      this.task = this.inst.DoTaskInTime(5, () => this.OnInit());
    }
  }

  Enable(enabled: boolean): void {
    if (!enabled && this.herd?.isValid()) {
      this.herd.components.herd?.RemoveMember(this.inst as never);
    } else if (enabled && !this.herd?.isValid()) {
      this.task = this.inst.DoTaskInTime(5, () => this.OnInit());
    }
    this.enabled = enabled;
  }

  private OnInit(): void {
    this.task = undefined;
    this.CreateHerd();
  }
}
