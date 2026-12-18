import { batch, createMemo, createSignal, readonlySignal } from '@dontstarve-web/signals';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { ComponentTimer } from '../../componets/src/timer';
import type { InventoryStore } from '@dontstarve-web/inventory';
import type { EntityPersistData } from './saveRecord';
import { MakePlayerCharacter, type PlayerInstance } from './player_common';

export interface WortoxSave {
  freehops: number;
  soulhopcost: number;
}
export const WORTOX_FREEHOP_TIMELIMIT = 5;
export const WORTOX_FREEHOP_HOPSPERSOUL = 2;

/** wortox.lua's unupgraded portal-hop accounting. Soul-count admission is intentionally bypassed. */
export class Wortox {
  private readonly counter = createSignal(0);
  private readonly cost = createSignal(0);
  readonly freeHops = readonlySignal(this.counter);
  readonly soulHopCost = readonlySignal(this.cost);
  private readonly echo = createMemo(() => this.counter.get() > 0);
  readonly hasSoulEcho = readonlySignal(this.echo);
  private readonly finishTimer: ComponentTimer;
  readonly echoTimer;
  private disposed = false;

  private readonly inventory: Pick<InventoryStore, 'ConsumeByName'>;
  constructor(scheduler: GameTimeScheduler, inventory: Pick<InventoryStore, 'ConsumeByName'>) {
    this.inventory = inventory;
    this.finishTimer = new ComponentTimer(scheduler, () => this.FinishPortalHop());
    this.echoTimer = this.finishTimer.snapshot;
  }

  TryToPortalHop(consumeall = false): boolean {
    if (this.disposed) {
      return false;
    }
    batch(() => {
      this.counter.set(this.counter.value + 1);
      this.cost.set(this.cost.value + 1);
      if (!consumeall && this.counter.value < WORTOX_FREEHOP_HOPSPERSOUL) {
        this.cost.set(this.cost.value - 1);
        this.finishTimer.start(WORTOX_FREEHOP_TIMELIMIT);
      } else {
        this.FinishPortalHop();
      }
    });
    return true;
  }

  FinishPortalHop(): void {
    if (this.finishTimer.snapshot.value.status === 'scheduled') {
      this.finishTimer.stop();
    }
    if (this.counter.value > 0) {
      this.inventory.ConsumeByName('wortox_soul', Math.max(Math.ceil(this.cost.value), 1));
      batch(() => {
        this.counter.set(0);
        this.cost.set(0);
      });
    }
  }

  /** Restoring the counters cancels the transient finishportalhoptask. */
  restoreCounters(freehops: number, soulhopcost: number): void {
    if (this.disposed) {
      return;
    }
    this.finishTimer.stop();
    batch(() => {
      this.counter.set(freehops);
      this.cost.set(soulhopcost);
    });
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.finishTimer.stop();
    this.echo.dispose();
  }
}

// tuning.lua WORTOX_HEALTH / WORTOX_HUNGER / WORTOX_SANITY
// Lua 33-40, tuning.lua 3450 (default game mode).
export const WORTOX_STARTING_INVENTORY = Array<string>(6).fill('wortox_soul');
export const WORTOX_STATS = { health: 200, hunger: 175, sanity: 150 } as const;

/** wortox.lua common_postinit: the soul eater's tags. */
function common_postinit(inst: PlayerInstance): void {
  inst.addTag('playermonster');
  inst.addTag('monster');
  inst.addTag('soulstealer');
  // souleater (from the souleater component) added to pristine state for optimization.
  inst.addTag('souleater');
}

/** Lua 723-726: `local function OnSave`. */
function OnSave(inst: PlayerInstance, data: EntityPersistData): void {
  // Lua 724-725
  data.freehops = inst.wortox!.freeHops.value;
  data.soulhopcost = inst.wortox!.soulHopCost.value;
}

/** Lua 728-736: `local function OnLoad`. */
function OnLoad(inst: PlayerInstance, data: EntityPersistData): void {
  // Lua 729-731
  if (data === undefined) {
    return;
  }
  // Lua 733-734
  inst.wortox!.restoreCounters(data.freehops ?? 0, data.soulhopcost ?? 0);
  // Not ported (Lua 735-735): local UI reads the signals directly.
  //   inst:DoTaskInTime(0, SetNetvar)
}

/** wortox.lua master_postinit: the character supplies its callbacks before player_common captures them. */
function master_postinit(inst: PlayerInstance): void {
  // Lua 750-752. Only a player with a game clock can hop.
  if (inst.scheduler) {
    const wortox = new Wortox(inst.scheduler, {
      ConsumeByName: (prefab, amount) => inst.components.inventory?.ConsumeByName(prefab, amount),
    });
    inst.wortox = wortox;
    inst.onRemove(() => wortox.dispose());
    inst.OnSave = OnSave;
    inst.OnLoad = OnLoad;
  }
  // Lua 753-755. SGwilson reaches the hop operations through the character's counters.
  // Not ported (Lua 756-759): soul cooldown upgrades and overload checks.
  //   inst.GetSoulEchoCooldownTime = GetSoulEchoCooldownTime
  //   inst.DoCheckSoulsAdded = DoCheckSoulsAdded
  //   inst.GetSouls = GetSouls
  //   inst.CheckForOverload = CheckForOverload
  // Lua 761
  inst.starting_inventory = WORTOX_STARTING_INVENTORY;
  // Lua 765-768
  inst.stats.health.SetMaxHealth(WORTOX_STATS.health);
  inst.stats.hunger.SetMax(WORTOX_STATS.hunger);
  inst.stats.sanity.SetMax(WORTOX_STATS.sanity);
  inst.stats.sanity.neg_aura_mult = 0.5;
}

/** wortox.lua: MakePlayerCharacter("wortox", prefabs, assets, common_postinit, master_postinit), with its ported ANIM assets. */
export const wortox = MakePlayerCharacter('wortox', undefined, ['wortox_portal.zip'], common_postinit, master_postinit);
