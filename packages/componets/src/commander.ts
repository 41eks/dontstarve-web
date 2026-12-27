import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';
import type { CombatInst } from './combat';
import { luaFunction } from './luaTrace';

declare module './entityEvents' {
  interface EntityEventData {
    /** commander.lua, at the commander itself. */
    soldierschanged: undefined;
    /** commander.lua AddSoldier and RemoveSoldier, at the soldier. */
    gotcommander: { readonly commander: PrefabInstance };
    lostcommander: { readonly commander: PrefabInstance };
  }
}

/** The components of a soldier the commander reads. */
interface SoldierComponents {
  readonly combat?: { SuggestTarget(target: CombatInst | undefined): unknown; SetTarget(target?: CombatInst): void };
  readonly health?: { IsDead(): boolean };
  readonly sleeper?: { IsAsleep(): boolean; WakeUp(): void };
  readonly freezable?: { IsFrozen(): boolean; Unfreeze(): void };
}
const componentsOf = (ent: PrefabInstance) => ent.components as SoldierComponents;

// Lua 138-148
const CheckDistance = luaFunction('CheckDistance', (inst: PrefabInstance, self: Commander): void => {
  const toremove: PrefabInstance[] = [];
  for (const k of self.soldiers) {
    if (!k.IsNear(inst, self.trackingdist) || k.IsAsleep()) {
      toremove.push(k);
    }
  }
  for (const v of toremove) {
    self.RemoveSoldier(v);
  }
});

/**
 * components/commander.lua, with trackingdist in world units. Not ported: ForEachSoldier (Lua 58-62) and GetDebugString
 * (Lua 169-177), which nothing ported calls.
 */
export class Commander {
  readonly soldiers = new Set<PrefabInstance>();
  trackingdist = 0;
  trackingperiod = 3;
  private _task?: EntityTask;
  private readonly _onremove: (ent: PrefabInstance) => void;
  private readonly inst: PrefabInstance;

  /** Lua 1-12. */
  constructor(inst: PrefabInstance) {
    this.inst = inst;
    this._onremove = ent => this.RemoveSoldier(ent);
  }

  /** Lua 14-20. */
  OnRemoveFromEntity(): void {
    for (const k of [...this.soldiers]) {
      this.RemoveSoldier(k);
    }
    // The entity itself is going: nothing is left to track.
    this.StopTrackingDistance();
  }

  /** Lua 22-33. */
  GetNumSoldiers(prefab?: string): number {
    return prefab === undefined ? this.soldiers.size : this.GetAllSoldiers(prefab).length;
  }

  /** Lua 35-41. */
  CollectSoldiers(tbl: PrefabInstance[], prefab?: string): void {
    for (const k of this.soldiers) {
      if (prefab === undefined || k.prefab === prefab) {
        tbl.push(k);
      }
    }
  }

  /** Lua 43-47. */
  GetAllSoldiers(prefab?: string): PrefabInstance[] {
    const soldiers: PrefabInstance[] = [];
    this.CollectSoldiers(soldiers, prefab);
    return soldiers;
  }

  /** Lua 49-51. */
  IsSoldier(ent: unknown): boolean {
    return this.soldiers.has(ent as PrefabInstance);
  }

  /** Lua 59-65. */
  ShareTargetToAllSoldiers(target: CombatInst | undefined): void {
    for (const k of this.soldiers) {
      componentsOf(k).combat?.SuggestTarget(target);
    }
  }

  /** Lua 67-73. */
  DropAllSoldierTargets(): void {
    for (const k of this.soldiers) {
      componentsOf(k).combat?.SetTarget(undefined);
    }
  }

  /** Lua 75-82. */
  IsAnySoldierNotAlert(): boolean {
    for (const k of this.soldiers) {
      const { sleeper, freezable } = componentsOf(k);
      if (sleeper?.IsAsleep() || freezable?.IsFrozen()) {
        return true;
      }
    }
    return false;
  }

  /** Lua 84-93. */
  AlertAllSoldiers(): void {
    for (const k of this.soldiers) {
      const { sleeper, freezable } = componentsOf(k);
      if (freezable?.IsFrozen()) {
        freezable.Unfreeze();
      }
      if (sleeper?.IsAsleep()) {
        sleeper.WakeUp();
      }
    }
  }

  /** Lua 95-99. */
  PushEventToAllSoldiers(ev: string, data?: unknown): void {
    for (const k of this.soldiers) {
      k.PushEvent(ev as never, data as never);
    }
  }

  /** Lua 101-111. */
  AddSoldier(ent: PrefabInstance): void {
    if (!componentsOf(ent).health?.IsDead() && !this.soldiers.has(ent)) {
      this.soldiers.add(ent);
      this.inst.ListenForEvent('onremove', this._onremove, ent);
      this.inst.ListenForEvent('death', this._onremove, ent);
      this.StartTrackingDistance();
      this.inst.PushEvent('soldierschanged');
      ent.PushEvent('gotcommander', { commander: this.inst });
    }
  }

  /** Lua 113-125. */
  RemoveSoldier(ent: PrefabInstance): void {
    if (this.soldiers.delete(ent)) {
      this.inst.RemoveEventCallback('onremove', this._onremove, ent);
      this.inst.RemoveEventCallback('death', this._onremove, ent);
      if (this.soldiers.size <= 0) {
        this.StopTrackingDistance();
      }
      this.inst.PushEvent('soldierschanged');
      ent.PushEvent('lostcommander', { commander: this.inst });
    }
  }

  /** Lua 127-136. */
  SetTrackingDistance(dist: number): void {
    if (this.trackingdist !== dist) {
      this.trackingdist = dist;
      if (dist > 0) {
        this.StartTrackingDistance();
      } else {
        this.StopTrackingDistance();
      }
    }
  }

  /** Lua 150-154. */
  StartTrackingDistance(): void {
    if (this.trackingdist > 0 && this.soldiers.size > 0 && this._task === undefined && !this.inst.IsAsleep()) {
      this._task = this.inst.DoPeriodicTask(this.trackingperiod, () => CheckDistance(this.inst, this));
    }
  }

  /** Lua 156-161. */
  StopTrackingDistance(): void {
    this._task?.Cancel();
    this._task = undefined;
  }

  /** Lua 163. */
  OnEntityWake(): void {
    this.StartTrackingDistance();
  }

  /** Lua 164. */
  OnEntitySleep(): void {
    this.StopTrackingDistance();
  }
}
