import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { CombatInst } from './combat';

/** leader.lua OnSave: the followers' entity IDs. */
export interface LeaderSave {
  followers: (string | number)[];
}

/** `follower.combat` as IsTargetedByFollowers reads it: entities keep theirs in `components`, so it finds none. */
type WithCombatField = { readonly combat?: { TargetIs(target: unknown): boolean } };

// Lua 3-5
function OnNewCombatTarget(inst: PrefabInstance, data: { readonly target?: CombatInst }): void {
  inst.components.leader!.OnNewTarget(data.target);
}

// Lua 7-9
function OnAttacked(inst: PrefabInstance, data: { readonly attacker?: CombatInst }): void {
  inst.components.leader!.OnAttacked(data.attacker);
}

// Lua 11-13
function OnDeath(inst: PrefabInstance): void {
  inst.components.leader!.RemoveAllFollowersOnDeath();
}

/**
 * components/leader.lua: who follows the leader. Not ported, as nothing ported reaches it: minigame_participator
 * (Lua 51, 169), petleash (IsTargetPet, Lua 146-161), the roll call (Lua 103-118), HaveFollowersCachePlayerLeader and
 * the achievements of a player's followers (Lua 215, 227-234).
 */
export class Leader {
  readonly inst: PrefabInstance;
  /** Lua 17: followers[guy] = true. */
  readonly followers = new Set<PrefabInstance>();
  numfollowers = 0;
  /** Lua 19: virtual followers that treat this leader as theirs; not saved. */
  readonly itemfollowers = new Set<PrefabInstance>();
  numitemfollowers = 0;
  forceleash?: boolean;
  onfolloweradded?: (inst: PrefabInstance, follower: PrefabInstance) => void;
  onremovefollower?: (inst: PrefabInstance, follower: PrefabInstance) => void;
  private readonly _onfollowerdied: (follower: PrefabInstance) => void;
  private readonly _onfollowerremoved: (follower: PrefabInstance) => void;

  // Lua 15-30
  constructor(inst: PrefabInstance) {
    this.inst = inst;

    inst.ListenForEvent('newcombattarget', OnNewCombatTarget);
    inst.ListenForEvent('attacked', OnAttacked);
    inst.ListenForEvent('death', OnDeath);

    this._onfollowerdied = follower => this.RemoveFollower(follower);
    this._onfollowerremoved = follower => this.RemoveFollower(follower, true);
  }

  // Lua 32-40
  OnRemoveFromEntity(): void {
    this.inst.RemoveEventCallback('newcombattarget', OnNewCombatTarget);
    this.inst.RemoveEventCallback('attacked', OnAttacked);
    this.inst.RemoveEventCallback('death', OnDeath);
    this.RemoveAllFollowers();
  }

  // Lua 42-44
  SetForceLeash(): void {
    this.forceleash = true;
  }

  // Lua 46-48
  IsFollower(guy: object): boolean {
    return this.followers.has(guy as PrefabInstance) || this.itemfollowers.has(guy as PrefabInstance);
  }

  // Lua 50-63
  OnAttacked(attacker: CombatInst | undefined): void {
    if (attacker !== undefined && !this.IsFollower(attacker) && (this.inst as unknown) !== attacker) {
      for (const k of [...this.followers, ...this.itemfollowers]) {
        if (k.components.combat !== undefined && k.components.follower?.canaccepttarget) {
          k.components.combat.SuggestTarget(attacker);
        }
      }
    }
  }

  // Lua 65-67
  GetNumFollowers(): number {
    return this.numfollowers;
  }

  // Lua 69-86
  CountFollowers(tag?: string): number {
    if (tag === undefined) {
      return this.numfollowers;
    }
    return this.GetFollowersByTag(tag).length;
  }

  // Lua 88-106
  GetFollowersByTag(tag: string): PrefabInstance[] {
    return [...this.followers, ...this.itemfollowers].filter(k => k.hasTag(tag));
  }

  // Lua 124-135
  IsTargetedByFollowers(target: unknown): boolean | undefined {
    for (const follower of [...this.followers, ...this.itemfollowers] as WithCombatField[]) {
      if (follower.combat !== undefined && follower.combat.TargetIs(target)) {
        return true;
      }
    }
    return undefined;
  }

  // Lua 164-181
  OnNewTarget(target: CombatInst | undefined): void {
    for (const k of [...this.followers, ...this.itemfollowers]) {
      if (k.components.combat !== undefined && k.components.follower?.canaccepttarget && k.isValid()) {
        k.components.combat.SuggestTarget(target);
      }
    }
  }

  // Lua 183-200
  RemoveFollower(follower: PrefabInstance, invalid?: boolean): void {
    if (this.followers.delete(follower)) {
      this.numfollowers = this.numfollowers - 1;

      this.inst.RemoveEventCallback('death', this._onfollowerdied, follower);
      this.inst.RemoveEventCallback('onremove', this._onfollowerremoved, follower);

      this.onremovefollower?.(this.inst, follower);

      if (!invalid) {
        follower.PushEvent('stopfollowing', { leader: this.inst });
        follower.components.follower!.SetLeader(undefined);
      }
    }
  }

  // Lua 202-236
  AddFollower(follower: PrefabInstance): void {
    if (!this.followers.has(follower) && follower.components.follower !== undefined) {
      this.followers.add(follower);
      this.numfollowers = this.numfollowers + 1;
      follower.components.follower.SetLeader(this.inst);
      follower.PushEvent('startfollowing', { leader: this.inst });

      this.onfolloweradded?.(this.inst, follower);

      if (!follower.components.follower.keepdeadleader) {
        this.inst.ListenForEvent('death', this._onfollowerdied, follower);
      }

      this.inst.ListenForEvent('onremove', this._onfollowerremoved, follower);
    }
  }

  // Lua 238-243
  AddItemFollower(itemfollower: PrefabInstance): void {
    if (!this.itemfollowers.has(itemfollower)) {
      this.itemfollowers.add(itemfollower);
      this.numitemfollowers = this.numitemfollowers + 1;
    }
  }

  // Lua 245-250
  RemoveItemFollower(itemfollower: PrefabInstance): void {
    if (this.itemfollowers.delete(itemfollower)) {
      this.numitemfollowers = this.numitemfollowers - 1;
    }
  }

  // Lua 252-258
  RemoveFollowersByTag(tag: string, validateremovefn?: (follower: PrefabInstance) => boolean): void {
    for (const k of [...this.followers]) {
      if (k.hasTag(tag) && (validateremovefn === undefined || validateremovefn(k))) {
        this.RemoveFollower(k);
      }
    }
  }

  // Lua 260-264
  RemoveAllFollowers(): void {
    for (const k of [...this.followers]) {
      this.RemoveFollower(k);
    }
  }

  // Lua 266-272
  RemoveAllFollowersOnDeath(): void {
    for (const k of [...this.followers]) {
      if (!k.components.follower?.keepdeadleader) {
        this.RemoveFollower(k);
      }
    }
  }

  // Lua 282-294
  IsBeingFollowedBy(prefabName: string): boolean {
    return [...this.followers, ...this.itemfollowers].some(k => k.prefab === prefabName);
  }

  // Lua 296-309
  OnSave(): LeaderSave | undefined {
    if (this.inst.hasTag('player')) {
      return undefined;
    }
    const followers = [...this.followers].flatMap(k => (k.entityId !== undefined && k.persists ? [k.entityId] : []));
    return followers.length > 0 ? { followers } : undefined;
  }

  // Lua 311-324
  LoadPostPass(newents: (id: string) => PrefabInstance | undefined, savedata: LeaderSave): void {
    if (this.inst.hasTag('player')) {
      return;
    }
    for (const v of savedata.followers) {
      const targ = newents(String(v));
      if (targ !== undefined && targ.components.follower !== undefined) {
        this.AddFollower(targ);
      }
    }
  }

  // Lua 326: Leader.OnRemoveEntity = Leader.RemoveAllFollowers
  OnRemoveEntity(): void {
    this.RemoveAllFollowers();
  }
}
