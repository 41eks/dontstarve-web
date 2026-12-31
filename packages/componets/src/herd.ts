import { Vector3, type Vector3Like } from 'three';
import { dstUnitsToWorld } from '../../animation/src/units';
import { TheSim } from '../../prefab/src/TheSim';

/** What herd.lua reads from a member: its herd location, herdmember, health and combat target. */
export interface HerdMemberEntity {
  readonly entityId?: string;
  isValid(): boolean;
  PushEvent(event: string, data?: unknown): void;
  hasTag(tag: string): boolean;
  getPosition(): Vector3;
  readonly components: {
    knownlocations?: {
      RememberLocation(name: string, position: Vector3Like | undefined): void;
      GetLocation(name: string): Vector3Like | undefined;
    };
    herdmember?: { SetHerd(herd: HerdInst | undefined): void };
    health?: { IsDead(): boolean };
    combat?: { readonly target?: unknown };
  };
}

/** The herd entity: its transform, TheSim's search, its tasks and listeners on its members. */
export interface HerdInst {
  getPosition(): Vector3;
  setPosition(x: number, y: number, z: number): void;
  IsNear(other: HerdMemberEntity, dist: number): boolean;
  isValid(): boolean;
  remove(): void;
  DoPeriodicTask(period: number, fn: () => void): { Cancel(): void };
  ListenForEvent(
    event: 'onremove' | 'death',
    fn: (member: HerdMemberEntity) => void,
    source: HerdMemberEntity,
  ): () => void;
  readonly components: { herd?: Herd };
}

/** herd.lua OnSave: the members' entity IDs, which LoadPostPass resolves. */
export interface HerdSave {
  members?: string[];
}

export type HerdFn = (inst: HerdInst) => void;
export type HerdMemberFn = (inst: HerdInst, member: HerdMemberEntity) => void;
export type HerdUpdatePosFn = (inst: HerdInst, pos: Vector3 | undefined) => Vector3;

const HERD_TAGS = ['herd'];

/**
 * components/herd.lua: the members a herd entity gathers by tag, merges from small nearby herds and leads by its
 * position, which follows the members out of combat and which each member remembers as its "herd" location.
 * Distances are DST units, as the prefabs pass them.
 */
export class Herd {
  readonly inst: HerdInst;
  maxsize = 12;
  /** The members in the order they joined, each with its onremove/death listeners. */
  readonly members = new Map<HerdMemberEntity, () => void>();
  membercount = 0;
  membertag?: string;
  membersearchtags?: readonly string[];
  gatherrange?: number;
  updaterange?: number;
  nomerging = false;
  onempty?: HerdFn;
  onfull?: HerdFn;
  addmember?: HerdMemberFn;
  removemember?: HerdMemberFn;
  updatepos = true;
  updateposincombat = false;
  updateposfn?: HerdUpdatePosFn;
  private readonly task: { Cancel(): void };
  private readonly onmemberkilled = (member: HerdMemberEntity) => this.RemoveMember(member);

  constructor(inst: HerdInst, random: () => number = Math.random) {
    this.inst = inst;
    // NOTES(JBK): Keep this smaller than herdmember sample rate! Search string: HERDSAMPLER823
    this.task = inst.DoPeriodicTask(random() * 2 + 6, () => this.OnUpdate());
  }

  OnRemoveFromEntity(): void {
    this.task.Cancel();
    for (const stop of this.members.values()) {
      stop();
    }
  }

  /** inst:Remove() runs OnRemoveEntity: every member leaves. */
  OnRemoveEntity(): void {
    for (const member of [...this.members.keys()]) {
      this.RemoveMember(member);
    }
  }

  SetMemberTag(tag: string | undefined): void {
    this.membertag = tag;
    this.membersearchtags = tag === undefined ? undefined : ['herdmember', tag];
  }

  SetGatherRange(range: number): void {
    this.gatherrange = range;
  }

  SetUpdateRange(range: number): void {
    this.updaterange = range;
  }

  SetMaxSize(size: number): void {
    this.maxsize = size;
  }

  SetOnEmptyFn(fn: HerdFn | undefined): void {
    this.onempty = fn;
  }

  SetOnFullFn(fn: HerdFn | undefined): void {
    this.onfull = fn;
  }

  SetAddMemberFn(fn: HerdMemberFn | undefined): void {
    this.addmember = fn;
  }

  SetRemoveMemberFn(fn: HerdMemberFn | undefined): void {
    this.removemember = fn;
  }

  IsFull(): boolean {
    return this.membercount >= this.maxsize;
  }

  AddMember(inst: HerdMemberEntity): void {
    if (this.members.has(inst)) {
      return;
    }
    this.membercount++;
    const stopRemove = this.inst.ListenForEvent('onremove', this.onmemberkilled, inst);
    const stopDeath = this.inst.ListenForEvent('death', this.onmemberkilled, inst);
    this.members.set(inst, () => {
      stopRemove();
      stopDeath();
    });
    inst.components.knownlocations?.RememberLocation('herd', this.inst.getPosition());
    inst.components.herdmember?.SetHerd(this.inst);
    this.addmember?.(this.inst, inst);
    if (this.onfull !== undefined && this.membercount === this.maxsize) {
      this.onfull(this.inst);
    }
  }

  RemoveMember(inst: HerdMemberEntity): void {
    const stop = this.members.get(inst);
    if (stop === undefined) {
      return;
    }
    this.removemember?.(this.inst, inst);
    stop();
    inst.components.knownlocations?.RememberLocation('herd', undefined);
    inst.components.herdmember?.SetHerd(undefined);
    this.membercount--;
    this.members.delete(inst);
    if (this.onempty !== undefined && this.members.size === 0) {
      this.onempty(this.inst);
    }
  }

  GatherNearbyMembers(): void {
    if (this.gatherrange === undefined || this.IsFull()) {
      return;
    }
    const { x, y, z } = this.inst.getPosition();
    const ents = TheSim.FindEntities<HerdMemberEntity>(
      x,
      y,
      z,
      dstUnitsToWorld(this.gatherrange),
      this.membersearchtags,
    );
    for (const v of ents) {
      if (
        !this.members.has(v) &&
        v.components.herdmember !== undefined &&
        !v.components.knownlocations?.GetLocation('herd') &&
        !(v.components.health?.IsDead() ?? false)
      ) {
        this.AddMember(v);
        if (this.IsFull()) {
          break;
        }
      }
    }
  }

  MergeNearbyHerds(): void {
    if (this.nomerging || this.gatherrange === undefined || this.IsFull()) {
      return;
    }
    const { x, y, z } = this.inst.getPosition();
    const ents = TheSim.FindEntities<HerdMemberEntity>(x, y, z, dstUnitsToWorld(this.gatherrange), HERD_TAGS);
    for (const v of ents as readonly (HerdMemberEntity & Partial<HerdInst>)[]) {
      const other = v.components.herd as Herd | undefined;
      if (
        v !== (this.inst as unknown) &&
        other !== undefined &&
        other.membertag === this.membertag &&
        other.membercount < 4 &&
        this.membercount + other.membercount <= this.maxsize
      ) {
        for (const member of [...other.members.keys()]) {
          this.AddMember(member);
        }
        other.inst.remove();
      }
    }
  }

  OnUpdate(): void {
    this.GatherNearbyMembers();
    this.MergeNearbyHerds();
    if (this.membercount <= 0) {
      return;
    }
    if (this.updaterange !== undefined) {
      let updatedPos: Vector3 | undefined;
      let validMembers = 0;
      const toremove: HerdMemberEntity[] = [];
      for (const k of this.members.keys()) {
        if (k.components.herdmember === undefined || (this.membertag !== undefined && !k.hasTag(this.membertag))) {
          toremove.push(k);
        } else if (
          this.updatepos &&
          ((k.components.combat !== undefined && k.components.combat.target === undefined) || this.updateposincombat) &&
          this.inst.IsNear(k, dstUnitsToWorld(this.updaterange))
        ) {
          updatedPos = updatedPos === undefined ? k.getPosition().clone() : updatedPos.add(k.getPosition());
          validMembers++;
        }
      }
      for (const v of toremove) {
        this.RemoveMember(v);
      }
      let pos = this.inst.getPosition();
      if (this.updateposfn !== undefined) {
        pos = this.updateposfn(
          this.inst,
          updatedPos && new Vector3(updatedPos.x / validMembers, 0, updatedPos.z / validMembers),
        );
      } else if (updatedPos !== undefined) {
        pos = new Vector3(updatedPos.x / validMembers, 0, updatedPos.z / validMembers);
      }
      this.inst.setPosition(pos.x, pos.y, pos.z);
    }
    if (this.membercount > 0) {
      const herdPos = this.inst.getPosition();
      for (const k of this.members.keys()) {
        k.components.knownlocations?.RememberLocation('herd', herdPos);
      }
    }
  }

  OnSave(): HerdSave | undefined {
    const members = [...this.members.keys()].flatMap(member =>
      member.entityId === undefined ? [] : [member.entityId],
    );
    return members.length > 0 ? { members } : undefined;
  }

  LoadPostPass(newents: (id: string) => unknown, savedata: HerdSave): void {
    for (const id of savedata.members ?? []) {
      const member = newents(id) as HerdMemberEntity | undefined;
      if (member !== undefined) {
        this.AddMember(member);
      }
    }
  }
}
