import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { ItemEntity } from '@dontstarve-web/inventory';
import type { Vector3 } from 'three';
import { FOODTYPE } from '../../../componets/src/eater';
import { Timer } from '../../../componets/src/timer';
import { addComponent } from '../components';
import type { EntityTask, NewEnts, PrefabInstance } from '../prefabInstance';
import { TheSim } from '../TheSim';
import { TheWorld } from '../TheWorld';
import { SpawnPrefab } from '../SpawnPrefab';

const TRAP_NO_TAGS = ['INLIMBO', 'untrappable'];
const INLIMBO_TAGS = ['INLIMBO'];
const BAIT_TAGS = ['molebait', ...Object.values(FOODTYPE).map(type => `edible_${type}`)];
const FOOD_SPOIL = 'foodspoil';

export interface TrapSave {
  sprung?: true;
  isset?: true;
  bait?: string;
  loot?: string[] | string;
  souls?: number;
  starvedsouls?: number;
  starvedloot?: string[] | string;
  lootdata?: { beardlingtime?: number };
}

export interface TrapDoer {
  readonly components: { inventory?: { GiveItem(item: ItemEntity, position?: Vector3): boolean } };
}

export interface TrapHost extends ItemEntity {
  readonly components: ItemEntity['components'] & { timer: Timer };
  sg?: NonNullable<ItemEntity['sg']> & { goToState(name: 'empty'): void };
}

/** Lua 3–9. Called after updates to bait or isset. */
function oncanbait(self: Trap): void {
  if (self.AcceptingBait()) {
    self.inst.addTag('canbait');
  } else {
    self.inst.removeTag('canbait');
  }
}

/** Lua 11–17. */
function onissprung(self: Trap, issprung: boolean): void {
  if (issprung) {
    self.inst.addTag('trapsprung');
  } else {
    self.inst.removeTag('trapsprung');
  }
}

/** Lua 180–182. */
function CheckTrappable(guy: PrefabInstance): boolean {
  return !guy.components.health?.IsDead();
}

/** Lua 184–188. */
function CanTargetBeTrapped(target: PrefabInstance): boolean {
  return target.components.inventoryitem?.trappable === true || target.components.lootdropper?.trappable === true;
}

/** Lua 154–156. This shared callback keeps the active checkperiod when the entity sleeps. */
function _OnUpdate(_inst: PrefabInstance, self: Trap): void {
  self.OnUpdate(self.checkperiod);
}

interface TrapOptions {
  range: number;
  period: number;
  starvationTime: number;
}

type Loot = PrefabInstance & {
  restoredatafromtrap?(lootdata?: TrapSave['lootdata']): void;
};
type Target = PrefabInstance & {
  settrapdata?(inst: PrefabInstance): TrapSave['lootdata'];
};

/** Lua 33–59. */
export class Trap {
  readonly inst: TrapHost;
  readonly checkperiod: number;
  targettag = 'smallcreature';
  baitsortorder?: number;
  lootprefabs?: string[];
  private bait?: ItemEntity;
  private isset = false;
  private issprung = false;
  private target?: Target;
  private lootdata?: TrapSave['lootdata'];
  private numsouls?: number;
  private starvednumsouls?: number;
  private starvedlootprefabs?: string[];
  private onharvest?: (inst: ItemEntity) => void;
  private onbaited?: (inst: ItemEntity, bait: ItemEntity) => void;
  private onspring?: (inst: ItemEntity, target: Target, bait?: ItemEntity) => void;
  private task?: EntityTask;
  private readonly stops: readonly (() => void)[];
  private readonly options: Omit<TrapOptions, 'period'>;

  constructor(inst: ItemEntity, options: TrapOptions) {
    if (!inst.components.timer) {
      addComponent(inst, 'timer', Timer);
    }
    this.inst = inst as TrapHost;
    const { period, ...detection } = options;
    this.checkperiod = period;
    this.options = detection;
    this.stops = [
      inst.ListenForEvent('timerdone', (_inst, data) => {
        if (data.name === FOOD_SPOIL) {
          this.OnTrappedStarve();
        }
      }),
      inst.ListenForEvent('ondropped', () => this.Set()),
      inst.ListenForEvent('onpickup', () => this.Reset()),
    ];
  }

  /** Lua 61–69. Keep cached catch data until Harvest returns, including when the final use removes its owner. */
  OnRemoveFromEntity(): void {
    this.StopUpdating();
    this.stops.forEach(stop => stop());
    this.RemoveBait();
    this.inst.removeTag('canbait');
    this.inst.removeTag('trapsprung');
  }

  /** Lua 71–77. */
  SetOnHarvestFn(fn: (inst: ItemEntity) => void): void {
    this.onharvest = fn;
  }

  SetOnSpringFn(fn: NonNullable<Trap['onspring']>): void {
    this.onspring = fn;
  }

  /** Lua 110–124. */
  SetOnBaitedFn(fn: NonNullable<Trap['onbaited']>): void {
    this.onbaited = fn;
  }

  IsFree(): boolean {
    return this.bait === undefined;
  }

  IsBaited(): boolean {
    return this.isset && !this.issprung && this.bait !== undefined;
  }

  HasLoot(): boolean {
    return this.lootprefabs !== undefined;
  }

  /** Lua 126–137. */
  Reset(sprung = false): void {
    this.StopUpdating();
    this.isset = false;
    oncanbait(this);
    this.issprung = sprung === true;
    onissprung(this, this.issprung);
    this.lootprefabs = undefined;
    this.lootdata = undefined;
    this.numsouls = undefined;
    this.starvednumsouls = undefined;
    this.RemoveBait();
    this.target = undefined;
    this.StopStarvation();
  }

  /** Lua 142–178. */
  Set(): void {
    this.Reset();
    this.isset = true;
    oncanbait(this);
    this.StartUpdate();
  }

  StopUpdating(): void {
    this.task?.Cancel();
    this.task = undefined;
  }

  StartUpdate(): void {
    if (!this.task) {
      const period = this.checkperiod;
      this.task = this.inst.DoPeriodicTask(
        period,
        () => _OnUpdate(this.inst, this),
        (0.5 + Math.random() * 0.5) * period,
      );
    }
  }

  OnEntitySleep(): void {
    if (this.task) {
      this.StopUpdating();
      const period = this.checkperiod;
      this.task = this.inst.DoPeriodicTask(period * 10, () => _OnUpdate(this.inst, this));
    }
  }

  OnEntityWake(): void {
    if (this.task) {
      this.StopUpdating();
      this.StartUpdate();
    }
  }

  /** Lua 189–201. */
  DoTriggerOn(target: Target): void {
    const canbetrapped = CanTargetBeTrapped(target);
    if (canbetrapped) {
      this.target = target;
    }
    this.StopUpdating();
    this.inst.PushEvent('springtrap');
    if (canbetrapped) {
      target.PushEvent('trapped', { trap: this.inst });
    } else {
      target.PushEvent('safelydisarmedtrap', { trap: this.inst });
    }
  }

  /** Lua 204–211. */
  OnUpdate(_dt: number): void {
    if (this.isset) {
      const inst = this.inst;
      const target = TheSim.FindEntities(
        inst.position.x,
        inst.position.y,
        inst.position.z,
        dstUnitsToWorld(this.options.range),
        [this.targettag],
        TRAP_NO_TAGS,
      ).find(candidate => candidate !== inst && candidate.IsVisible() && CheckTrappable(candidate));
      if (target) {
        this.DoTriggerOn(target);
      }
    }
  }

  /** Lua 213–243. */
  OnTrappedStarve(): void {
    if (this.issprung) {
      this.inst.PushEvent('harvesttrap', { sprung: true });
      this.onharvest?.(this.inst);
      const timeintrap = this.inst.components.timer.GetTimeElapsed(FOOD_SPOIL) ?? this.options.starvationTime;
      if (this.starvedlootprefabs) {
        const position = this.inst.getPosition().clone();
        for (const prefab of this.starvedlootprefabs) {
          const loot = this.SpawnLoot(prefab, position);
          loot?.components.perishable?.LongUpdate(timeintrap);
        }
      }
      const numsouls = this.starvednumsouls ?? this.numsouls;
      if (numsouls !== undefined) {
        TheWorld.PushEvent('starvedtrapsouls', { numsouls, trap: this.inst });
      }
      this.Reset(true);
      this.inst.sg?.goToState('empty');
    }
  }

  /** Lua 245–262. */
  StartStarvation(): void {
    const target = this.target;
    if (!target) {
      return;
    }
    const perishTime = target.components.perishable?.OnSave()?.time ?? this.options.starvationTime;
    this.starvedlootprefabs = target.components.lootdropper?.GenerateLoot() ?? ['spoiled_food'];
    this.inst.components.timer.StartTimer(FOOD_SPOIL, perishTime);
  }

  StopStarvation(): void {
    this.inst.components.timer.StopTimer(FOOD_SPOIL);
    this.starvedlootprefabs = undefined;
  }

  /** Lua 270–344. */
  DoSpring(): void {
    this.StopUpdating();
    const target = this.target;
    if (target && !target.isValid()) {
      return;
    }

    if (target && !target.inlimbo && CheckTrappable(target)) {
      this.onspring?.(this.inst, target, this.bait);
      if (target.components.inventoryitem?.trappable) {
        this.lootprefabs = [target.prefab];
        this.lootdata = target.settrapdata?.(target);
        this.numsouls = undefined;
        // Not ported (Lua 286): live targets' Wortox soul classification and soul drops are outside this port.
        // self.starvednumsouls = wortox_soul_common.HasSoul(self.target) and wortox_soul_common.GetNumSouls(self.target) or nil
        this.starvednumsouls = undefined;
      } else if (target.components.lootdropper?.trappable) {
        this.lootprefabs = target.components.lootdropper.GenerateLoot();
        this.lootdata = undefined;
        // Not ported (Lua 290): live targets' Wortox soul classification and soul drops are outside this port.
        // self.numsouls = wortox_soul_common.HasSoul(self.target) and wortox_soul_common.GetNumSouls(self.target) or nil
        this.numsouls = undefined;
        this.starvednumsouls = undefined;
      } else {
        this.lootprefabs = undefined;
        this.lootdata = undefined;
        this.numsouls = undefined;
        this.starvednumsouls = undefined;
      }
      this.StartStarvation();
      if (this.lootprefabs) {
        target.PushEvent('ontrapped', { trapper: this.inst, bait: this.bait });
        // Not ported (Lua 303): the profile statistics service is absent.
        // ProfileStatsAdd("trapped_"..self.target.prefab)
        target.remove();
      }
    } else {
      this.lootprefabs = undefined;
      this.lootdata = undefined;
      this.numsouls = undefined;
      this.starvednumsouls = undefined;
    }

    if (this.bait?.isValid()) {
      if (target?.components.inventory && target.hasTag('baitstealer')) {
        target.components.inventory.GiveItem(this.bait);
        this.RemoveBait();
      } else {
        this.bait.remove();
      }
    } else if (target) {
      const ismole = target.hasTag('mole');
      const nearby = TheSim.FindEntities(
        this.inst.position.x,
        this.inst.position.y,
        this.inst.position.z,
        dstUnitsToWorld(2),
        undefined,
        INLIMBO_TAGS,
        BAIT_TAGS,
      );
      for (const item of nearby) {
        if (
          item instanceof ItemEntity &&
          item.components.bait &&
          ((ismole && item.hasTag('molebait')) || target.components.eater?.CanEat(item))
        ) {
          if (target.components.inventory && target.hasTag('baitstealer')) {
            target.components.inventory.GiveItem(item);
          } else {
            item.remove();
          }
          break;
        }
      }
    }

    this.target = undefined;
    this.RemoveBait();
    this.isset = false;
    oncanbait(this);
    this.issprung = true;
    onissprung(this, true);
  }

  /** Lua 346–348. */
  IsSprung(): boolean {
    return this.issprung;
  }

  /** Lua 350–398. */
  Harvest(doer?: TrapDoer): void {
    if (this.issprung) {
      const pos = this.inst.getPosition().clone();
      const timeintrap = this.inst.components.timer.GetTimeElapsed(FOOD_SPOIL) ?? 0;
      this.inst.PushEvent('harvesttrap', { doer });
      this.onharvest?.(this.inst);

      const inventory = doer?.components.inventory;
      if (this.lootprefabs) {
        for (const prefab of this.lootprefabs) {
          const loot = this.SpawnLoot(prefab, pos);
          if (loot) {
            loot.restoredatafromtrap?.(this.lootdata);
            if (inventory && loot instanceof ItemEntity) {
              inventory.GiveItem(loot, pos);
            }
            loot.components.perishable?.LongUpdate(timeintrap);
          }
        }
      }

      if (this.numsouls !== undefined) {
        // Not ported (Lua 383–385): the Wortox player does not handle harvesttrapsouls yet.
        // doer:PushEvent("harvesttrapsouls", { numsouls = self.numsouls, pos = pos })
        if (!doer) {
          TheWorld.PushEvent('starvedtrapsouls', { numsouls: this.numsouls, trap: this.inst });
        }
      }

      if (this.inst.isValid()) {
        if (!this.inst.components.finiteuses || this.inst.components.finiteuses.GetUses() > 0) {
          this.Set();
        } else {
          this.Reset();
        }
      }
    }
  }

  private SpawnLoot(prefab: string, position: Vector3): Loot | undefined {
    return SpawnPrefab(prefab, position);
  }

  /** Lua 400–425. Bait is a separate world entity with its own save reference. */
  RemoveBait(): void {
    const bait = this.bait;
    if (bait) {
      if (this.baitsortorder !== undefined && bait.isValid()) {
        bait.sprite.setDepthOffset(false);
      }
      if (bait.components.bait) {
        bait.components.bait.trap = undefined;
      }
      this.bait = undefined;
      oncanbait(this);
    }
  }

  SetBait(bait?: ItemEntity): void {
    this.RemoveBait();
    if (bait?.components.bait) {
      this.bait = bait;
      oncanbait(this);
      if (this.baitsortorder !== undefined) {
        bait.sprite.setDepthOffset(this.baitsortorder > 0);
      }
      bait.components.bait.trap = this;
      const { x, y, z } = this.inst.position;
      bait.setPosition(x, y, z);
      this.onbaited?.(this.inst, bait);
    }
  }

  /** Lua 427–437. */
  BaitTaken(target?: PrefabInstance): void {
    if (target && (target.hasTag(this.targettag) || target.hasTag('baitstealer'))) {
      this.DoTriggerOn(target);
    } else {
      this.RemoveBait();
    }
  }

  AcceptingBait(): boolean {
    return this.isset && this.bait === undefined;
  }

  /** Lua 439–454. */
  OnSave(): TrapSave {
    return {
      ...(this.issprung ? { sprung: true } : {}),
      ...(this.isset ? { isset: true } : {}),
      ...(this.bait ? { bait: this.bait.id } : {}),
      ...(this.lootprefabs === undefined ? {} : { loot: [...this.lootprefabs] }),
      ...(this.numsouls === undefined ? {} : { souls: this.numsouls }),
      ...(this.starvednumsouls === undefined ? {} : { starvedsouls: this.starvednumsouls }),
      ...(this.starvedlootprefabs === undefined ? {} : { starvedloot: [...this.starvedlootprefabs] }),
      ...(this.lootdata === undefined ? {} : { lootdata: this.lootdata }),
    };
  }

  /** Lua 456–481. */
  OnLoad(data: TrapSave): void {
    this.issprung = data.sprung === true;
    onissprung(this, this.issprung);
    this.isset = data.isset === true;
    oncanbait(this);
    this.lootprefabs = typeof data.loot === 'string' ? [data.loot] : data.loot;
    this.numsouls = data.souls;
    this.starvednumsouls = data.starvedsouls;
    this.starvedlootprefabs =
      typeof data.starvedloot === 'string' ? [data.starvedloot] : (data.starvedloot ?? ['spoiled_food']);
    this.lootdata = data.lootdata;
    if (this.isset) {
      this.StartUpdate();
    } else if (this.issprung) {
      this.inst.PushEvent('springtrap', { loading: true });
    }
  }

  /** Lua 483–490. */
  LoadPostPass(newents: NewEnts, savedata: TrapSave): void {
    if (savedata.bait !== undefined) {
      const bait = newents(savedata.bait);
      if (bait instanceof ItemEntity) {
        this.SetBait(bait);
      }
    }
  }
}
