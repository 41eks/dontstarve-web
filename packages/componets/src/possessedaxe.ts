import type { ItemEntity } from '@dontstarve-web/inventory';
import type { PlayerInstance } from '../../prefab/src/player_common';
import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';
import type { WorldFxPrefab } from '../../prefab/src/world_fx';
import { spawnWorldItem } from '../../prefab/src/worldContext';
import { Vector3 } from 'three';
import { GetTime } from './gameTimeScheduler';
import { TOTAL_DAY_TIME } from './perishable';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/** tuning.lua LUCY_REVERT_TIME = TOTAL_DAY_TIME * 0.5. */
const LUCY_REVERT_TIME = TOTAL_DAY_TIME * 0.5;

/** possessedaxe.lua OnSave. */
export interface PossessedAxeSaveData {
  prefab?: string;
  uses?: number;
  userid?: string;
  waittimeremaining?: number;
}

/** An owner that carries an inventory: only players do here. */
type InventoryOwner = PrefabInstance & Pick<PlayerInstance, 'components'>;

/** Lua 1-3. */
function IsValidOwner(owner: { hasTag(tag: string): boolean }): boolean {
  return owner.hasTag('woodcutter');
}

/** Lua 5-14. */
function OwnerAlreadyHasPossessedAxe(inst: ItemEntity, owner: InventoryOwner): ItemEntity | undefined {
  const inventory = owner.components.inventory!;
  const equip = inventory.GetEquippedItem('hand');
  if (equip && equip !== inst && equip.components.possessedaxe !== undefined) {
    return equip;
  }
  return inventory.FindItem(item => item.components.possessedaxe !== undefined && item !== inst) ?? undefined;
}

/** Lua 16-34. */
function OnCheckOwner(inst: ItemEntity, self: PossessedAxe): void {
  self.checkownertask = undefined;
  const owner = inst.components.inventoryitem.GetGrandOwner() as InventoryOwner | null | undefined;
  if (!owner?.components.inventory) {
    return;
  }
  if (!IsValidOwner(owner)) {
    self.Drop();
    // Not ported (Lua 24): "axerejectedowner", which only sentientaxe hears.
  } else if (OwnerAlreadyHasPossessedAxe(inst, owner) !== undefined) {
    self.Drop();
    // Not ported (Lua 29): "axerejectedotheraxe", which only sentientaxe hears.
  } else if (owner.hasTag('player')) {
    self.LinkToPlayer(owner as unknown as PlayerInstance);
  }
}

/** Lua 36-68. */
function OnChangeOwner(inst: ItemEntity, owner: PrefabInstance | undefined): void {
  const self = inst.components.possessedaxe!;
  if (self.currentowner === owner) {
    return;
  }
  if (self.currentowner !== undefined && self.oncontainerpickedup !== undefined) {
    inst.RemoveEventCallback('onputininventory', self.oncontainerpickedup, self.currentowner);
    self.oncontainerpickedup = undefined;
  }
  self.checkownertask?.Cancel();
  self.checkownertask = undefined;
  self.currentowner = owner;
  if (owner === undefined) {
    return;
  }
  if ('inventoryitem' in owner.components) {
    self.oncontainerpickedup = () => {
      self.checkownertask?.Cancel();
      self.checkownertask = inst.DoTaskInTime(0, () => OnCheckOwner(inst, self));
    };
    inst.ListenForEvent('onputininventory', self.oncontainerpickedup, owner);
  }
  self.checkownertask = inst.DoTaskInTime(0, () => OnCheckOwner(inst, self));
}

/**
 * Lua 70-107: components/possessedaxe.lua `PossessedAxe`. Not ported: "ms_playerjoined" (Lua 88-97, 119-124), as the
 * only player is there for as long as its world, so an axe that waits for one always reverts in the end.
 */
export class PossessedAxe {
  readonly inst: ItemEntity;
  revert_prefab = 'axe';
  revert_uses?: number;
  revert_fx?: WorldFxPrefab;
  revert_time = LUCY_REVERT_TIME;
  transform_fx?: WorldFxPrefab;
  /** Player link even if the item is dropped. */
  player?: PlayerInstance;
  /** userid even if the player link disconnects. */
  userid?: string;
  /** inventoryitem owner. */
  currentowner?: PrefabInstance;
  oncontainerpickedup?: () => void;
  checkownertask?: EntityTask;
  private waittask?: EntityTask;
  private waittotime?: number;
  private readonly onplayerremoved = () => this.WaitForPlayer(this.userid);
  private readonly onplayerpossessedaxe = () => {
    this.Revert();
  };

  constructor(inst: ItemEntity) {
    this.inst = inst;
    // Lua 105-106
    inst.ListenForEvent('onputininventory', (inst, owner) =>
      OnChangeOwner(inst, (owner as PrefabInstance | null | undefined) ?? undefined),
    );
    inst.ListenForEvent('ondropped', inst => OnChangeOwner(inst, undefined));
  }

  /** Lua 115-131. */
  WaitForPlayer(userid?: string, delay = this.revert_time): void {
    this.LinkToPlayer(undefined);
    this.userid = userid;
    this.waittask?.Cancel();
    // Lua 109-113: OnEndWait
    this.waittask = this.inst.DoTaskInTime(delay, () => {
      this.waittask = undefined;
      this.waittotime = undefined;
      this.Revert();
    });
    this.waittotime = GetTime() + delay;
  }

  /** Lua 133-145. */
  StopWaitingForPlayer(): void {
    if (this.waittask === undefined) {
      return;
    }
    this.waittask.Cancel();
    this.waittask = undefined;
    this.waittotime = undefined;
    this.userid = undefined;
  }

  /** Lua 147-171. Not ported: "axepossessedbyplayer", which only sentientaxe hears. */
  LinkToPlayer(player: PlayerInstance | undefined): void {
    this.StopWaitingForPlayer();
    if (this.player === player) {
      return;
    }
    if (this.player !== undefined) {
      this.inst.RemoveEventCallback('onremove', this.onplayerremoved, this.player);
      this.inst.RemoveEventCallback('possessedaxe', this.onplayerpossessedaxe, this.player);
    }
    this.player = player;
    if (player === undefined) {
      this.userid = undefined;
      return;
    }
    this.userid = player.userid;
    player.PushEvent('possessedaxe', this.inst);
    this.inst.ListenForEvent('onremove', this.onplayerremoved, player);
    this.inst.ListenForEvent('possessedaxe', this.onplayerpossessedaxe, player);
  }

  /** Lua 173-178. */
  Drop(): void {
    const owner = this.inst.components.inventoryitem.GetGrandOwner() as InventoryOwner | null | undefined;
    owner?.components.inventory?.DropItem(this.inst, true, true);
  }

  /** Lua 180-219. */
  Revert(): ItemEntity {
    const { inst } = this;
    const axe = spawnWorldItem(inst, {
      itemId: this.revert_prefab,
      count: 1,
      ...(this.revert_uses === undefined ? {} : { remainingUses: Math.max(1, this.revert_uses) }),
    });
    const { equippable, inventoryitem } = inst.components;
    const { slot } = inventoryitem;
    if (!slot) {
      // Lua 189-199
      const position = new Vector3().copy(inst.getPosition());
      const drop = inst.worldServices?.dropItem;
      inst.remove();
      axe.transform.setPosition(position.x, position.y, position.z);
      drop?.(axe, position);
      if (this.revert_fx !== undefined) {
        SpawnPrefab(this.revert_fx, position);
      }
    } else if (equippable?.IsEquipped()) {
      // Lua 200-209
      const owner = inventoryitem.owner as InventoryOwner;
      inst.remove();
      owner.components.inventory!.Equip(axe);
      if (this.revert_fx !== undefined) {
        SpawnPrefab(this.revert_fx, owner.getPosition())?.AddFollower().FollowSymbol(owner, 'swap_object', 50, -25, 0);
      }
    } else {
      // Lua 210-214
      inst.remove();
      slot.GiveItem?.(axe, slot.address);
    }
    return axe;
  }

  /** Lua 221-230. */
  OnSave(): PossessedAxeSaveData | undefined {
    const data: PossessedAxeSaveData = {
      ...(this.revert_prefab === 'axe' ? {} : { prefab: this.revert_prefab }),
      ...(this.revert_uses === undefined ? {} : { uses: this.revert_uses }),
      ...(this.userid === undefined ? {} : { userid: this.userid }),
      ...(this.waittotime === undefined ? {} : { waittimeremaining: this.waittotime - GetTime() }),
    };
    return Object.keys(data).length > 0 ? data : undefined;
  }

  /** Lua 232-244. */
  OnLoad(data?: PossessedAxeSaveData): void {
    if (data === undefined) {
      return;
    }
    this.revert_prefab = data.prefab ?? this.revert_prefab;
    this.revert_uses = data.uses ?? this.revert_uses;
    if (
      this.player === undefined &&
      (data.waittimeremaining !== undefined || (data.userid !== undefined && data.userid !== this.userid))
    ) {
      this.LinkToPlayer(undefined);
      this.WaitForPlayer(
        data.userid,
        data.waittimeremaining === undefined ? undefined : Math.max(0, data.waittimeremaining),
      );
    }
  }
}

declare module './entityEvents' {
  interface EntityEventData {
    /** possessedaxe.lua LinkToPlayer, on the player: the axe that is now theirs. */
    possessedaxe: ItemEntity;
  }
}
