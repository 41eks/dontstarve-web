import type { LuaFn } from './luaFn';
import type { Vector3 } from 'three';
import type { Burnable } from './burnable';
import type { Workable, WorkInst, Worker } from './workable';
import type { Combat, CombatActor, CombatInst } from './combat';
import type { DamageTypeBonus } from './damagetypebonus';
import type { ExplosiveResist } from './explosiveresist';
import type { PlanarDamage } from './planardamage';
import { ApplyMult, CollectSpDamage } from './spdamageutil';

/** tuning.lua EXPLOSIVE_MAX_WORKABLE_INVENTORYITEMS: workable inventory items one explosion may work. */
export const EXPLOSIVE_MAX_WORKABLE_INVENTORYITEMS = 20;

export interface ExplosiveTarget extends WorkInst {
  getPosition(): Vector3;
  readonly components: {
    workable?: Workable;
    burnable?: Burnable;
    inventoryitem?: unknown;
    stackable?: { readonly stacksize: number };
    fueled?: unknown;
    combat?: Combat;
    explosiveresist?: ExplosiveResist;
    health?: { IsDead(): boolean };
  };
}

/** The explosive inst, which is also the worker of what it works. */
export type ExplosiveInst = ExplosiveTarget &
  CombatActor &
  Worker & {
    readonly components: NonNullable<Worker['components']> & {
      readonly planardamage?: PlanarDamage;
      readonly damagetypebonus?: DamageTypeBonus;
    };
    /** EntityScript:Remove; callers ignore its result. */
    remove(): void;
  };
export type ExplosiveOnExplodeFn = LuaFn<[inst: ExplosiveInst]>;

/**
 * The work, ignition, combat damage and `explosion` event branches of components/explosive.lua.
 * Not ported: skip_camera_flash and the players' ScreenFlash and ShakeCamera (Lua 28-38), DamageDockAtPoint (Lua 49-52)
 * and the world's `explosion` event (Lua 123-125), whose only listener is quaker.lua, which is not ported.
 */
export class Explosive {
  /** Lua units; `unitsPerMeter` converts them to world units. */
  explosiverange = 3;
  buildingdamage = 10;
  explosivedamage = 200;
  lightonexplode = true;
  private onexplodefn?: ExplosiveOnExplodeFn;
  /** Who set it off: what it hits is suggested this target. */
  attacker?: CombatInst;
  /** As attacker, and the blast spares the other players. */
  pvpattacker?: CombatInst;
  readonly inst: ExplosiveInst;
  private readonly find: (center: Vector3, radius: number) => readonly ExplosiveTarget[];
  private readonly unitsPerMeter: number;
  private exploded = false;

  constructor(
    inst: ExplosiveInst,
    find: (center: Vector3, radius: number) => readonly ExplosiveTarget[],
    unitsPerMeter = 1,
  ) {
    this.inst = inst;
    this.find = find;
    this.unitsPerMeter = unitsPerMeter;
  }

  SetOnExplodeFn(fn: ExplosiveOnExplodeFn | undefined): void {
    this.onexplodefn = fn;
  }

  /** Lua 18-20 */
  SetAttacker(attacker: CombatInst | undefined): void {
    this.attacker = attacker;
  }

  /** Lua 22-24 */
  SetPvpAttacker(attacker: CombatInst | undefined): void {
    this.pvpattacker = attacker;
  }

  /** The whole stack explodes at once and the inst removes itself, as in Lua. */
  OnBurnt(): void {
    if (this.exploded || this.inst.isRemoved) {
      return;
    }
    this.exploded = true;
    this.onexplodefn?.(this.inst);
    const stacksize = this.inst.components.stackable?.stacksize ?? 1;
    // The explosive inst is the worker of every target it works; `working` and `explosion` events name it.
    // Lua 54
    let attacker = this.attacker ?? this.pvpattacker;
    let workablecount = EXPLOSIVE_MAX_WORKABLE_INVENTORYITEMS;
    for (const target of this.find(this.inst.getPosition(), this.explosiverange * this.unitsPerMeter)) {
      if (target === this.inst || target.isRemoved || target.hasTag('INLIMBO')) {
        continue;
      }
      // Lua 60: a player's explosion hits no other player.
      if (this.pvpattacker !== undefined && (target as object) !== this.pvpattacker && target.hasTag('player')) {
        continue;
      }
      // Lua 62
      const damagetypemult = this.inst.components.damagetypebonus?.GetBonus(target) ?? 1;
      const workable = target.components.workable;
      if (workable?.CanBeWorked()) {
        let workdamage = this.buildingdamage * stacksize * damagetypemult;
        let dowork = true;
        if (target.components.inventoryitem !== undefined) {
          if (workablecount > 0) {
            workablecount--;
            workdamage *= target.components.stackable?.stacksize ?? 1;
          } else {
            dowork = false;
          }
        }
        if (dowork) {
          workable.WorkedBy(this.inst, workdamage);
        }
      }
      // Recheck validity after work.
      if (target.isRemoved || target.hasTag('INLIMBO')) {
        continue;
      }
      const burnable = target.components.burnable;
      if (
        this.lightonexplode &&
        target.components.fueled === undefined &&
        burnable &&
        !burnable.IsBurning() &&
        !target.hasTag('burnt')
      ) {
        burnable.Ignite();
      }
      const { combat, explosiveresist, health } = target.components;
      // Lua 91
      if (!health?.IsDead() && combat?.CanBeAttacked()) {
        const damage =
          this.explosivedamage * stacksize * damagetypemult * (1 - (explosiveresist?.GetResistance() ?? 0));
        explosiveresist?.OnExplosiveDamage(damage);
        // Lua 100
        let spdmg = CollectSpDamage(this.inst);
        // Lua 101
        if (spdmg !== undefined && damagetypemult !== 1) {
          // Lua 102
          spdmg = ApplyMult(spdmg, damagetypemult);
        }
        // Lua 107: the explosive inst, not the attacker, whose damage modifiers do not count.
        combat.GetAttacked(this.inst, damage, undefined, undefined, spdmg);
        // Lua 109: GetAttacked's callbacks may have removed the target's combat.
        if (
          attacker !== undefined &&
          target.components.combat !== undefined &&
          !target.components.health?.IsDead() &&
          !target.isRemoved
        ) {
          // Lua 110
          if (!attacker.isRemoved) {
            // Lua 111
            target.components.combat.SuggestTarget(attacker);
          } else {
            // Lua 113
            attacker = undefined;
          }
        }
      }
      target.PushEvent?.('explosion', { explosive: this.inst });
    }
    if (this.inst.components.health !== undefined) {
      // Not ported (Lua 129): world:PushEvent("entity_death", { inst = self.inst, explosive = true, }).
      this.inst.PushEvent?.('death');
    }
    this.inst.remove();
  }

  dispose(): void {
    this.onexplodefn = undefined;
  }
}
