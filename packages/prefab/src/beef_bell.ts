import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { Vector3 } from 'three';
import { Leader } from '../../componets/src/leader';
import { MigrationPetOwner } from '../../componets/src/migrationpetowner';
import {
  UseableTargetedItem,
  type UseableTargetedItemOnUseFn,
  type UseableTargetedItemResult,
} from '../../componets/src/useabletargeteditem';
import { addComponent } from './components';
import {
  BEEF_BELL_CONFIG as CONFIG,
  type CleanUpBell as LuaCleanUpBell,
  type GetAliveBeefalo as LuaGetAliveBeefalo,
  type GetBeefalo as LuaGetBeefalo,
  type HasBeefalo as LuaHasBeefalo,
  type OnLoad as LuaOnLoad,
  type OnPlayerDespawned as LuaOnPlayerDespawned,
  type OnRemoveFollower as LuaOnRemoveFollower,
  type OnSave as LuaOnSave,
  type OnStopUsing as LuaOnStopUsing,
  type RegularFn as LuaRegularFn,
} from './generated/beef_bell.schema';
import { bindItemWorld, GROUND_ART_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { itemSkinBuild } from './itemSkinBuild';
import type { PrefabInstance } from './prefabInstance';
import { SpawnPrefab } from './SpawnPrefab';

export const BEEF_BELL_ID = CONFIG.prefab;

const ART = GROUND_ART_DEFINITIONS[BEEF_BELL_ID];
if (ART.atlas === undefined) {
  throw new Error(`${BEEF_BELL_ID} needs an inventory atlas`);
}
/** ChangeImageName(basename.."_linked") of the bell and of each of its skins. */
const LINKED_IMAGES: ReadonlyMap<string | undefined, { readonly icon: string; readonly atlas: string }> = new Map(
  [
    [undefined, CONFIG.linked.image] as const,
    ...Object.entries(CONFIG.skins).map(([skin, { linkedImage }]) => [skin, linkedImage] as const),
  ].map(([skin, image]) => [skin, Object.freeze({ icon: `${image}.tex`, atlas: ART.atlas! })]),
);

/** The beefalo a bell leads: what beefalo.lua gives its inst for the bell. */
export interface BellBeefalo extends PrefabInstance {
  readonly components: PrefabInstance['components'] & {
    readonly health: { IsDead(): boolean; SetInvincible(invincible: boolean): void };
  };
  _marked_for_despawn?: boolean;
  SetBeefBellOwner(bell: BeefBellInstance, bell_user: object | undefined): readonly [boolean, string?];
}

/** beef_bell.lua's inst fields and callbacks. */
export class BeefBellInstance extends ItemEntity {
  declare readonly components: ItemEntity['components'] & {
    leader: Leader;
    useabletargeteditem: UseableTargetedItem<BeefBellInstance, PrefabInstance, BellUser>;
    migrationpetowner: MigrationPetOwner<BeefBellInstance>;
  };
  _IsLinkedBell!: (item: PrefabInstance) => boolean;
  OnPlayerDespawned!: LuaOnPlayerDespawned;
  CleanUpBell!: LuaCleanUpBell;
  HasBeefalo!: LuaHasBeefalo;
  GetBeefalo!: LuaGetBeefalo;
  OnStopUsing!: LuaOnStopUsing;
}
registerItemEntityClass(BEEF_BELL_ID, (...args) => new BeefBellInstance(...args));

type Holder = Parameters<NonNullable<ItemEntity['components']['inventoryitem']['onputininventoryfn']>>[1];
/** A holder's inventory or container, as GetOtherPlayerLinkedBell searches it. */
interface BellHolder {
  hasTag(tag: string): boolean;
  readonly components: {
    readonly inventory?: {
      FindItem(fn: (item: ItemEntity) => boolean): ItemEntity | null | undefined;
      DropItem(item: ItemEntity, wholestack?: boolean, randomdir?: boolean): unknown;
    };
    readonly container?: {
      FindItem(fn: (item: ItemEntity) => boolean): ItemEntity | null | undefined;
      DropItem(item: ItemEntity): unknown;
    };
    readonly inventoryitem?: { GetGrandOwner(): object | null };
  };
}
type BellUser = BellHolder;

/** Lua 31-67 */
const OnPlayerDespawned: LuaOnPlayerDespawned = inst => {
  // Lua 32
  const beefalo = inst.GetBeefalo(inst);

  // Lua 34-36
  if (beefalo === undefined) {
    return;
  }

  // Lua 38
  if (!beefalo.components.health.IsDead()) {
    // Lua 39: Used inside beefalo prefab.
    beefalo._marked_for_despawn = true;

    // Not ported (Lua 23-29, 41-54): rideable and rider; no beefalo is ridden, so none has to be dismounted first.

    // Lua 56-58
    beefalo.components.health.SetInvincible(true);

    // Lua 60-62
    beefalo.PushEvent('despawn');
  }
  // Not ported (Lua 64-66): the shadowbell's dead beefalo.
};

/** Lua 69-71 */
function IsLinkedBell(item: PrefabInstance, inst: BeefBellInstance): boolean {
  return item !== inst && item.hasTag('bell') && item instanceof BeefBellInstance && item.HasBeefalo(item);
}

/** Lua 73-79 */
function GetOtherPlayerLinkedBell(inst: BeefBellInstance, other: BellHolder): ItemEntity | undefined {
  const container = other.components.inventory ?? other.components.container;

  return container?.FindItem(inst._IsLinkedBell) ?? undefined;
}

/** Lua 81-97. The inventory image (Lua 84) follows the clip and the skin: SetImageFromSprite in RegularFn. */
const CleanUpBell: LuaCleanUpBell = inst => {
  // Lua 82
  inst.removeTag(CONFIG.linked.tag);

  // Lua 86
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.idle.clip].name, CONFIG.idle.loop);
  // Lua 87
  inst.components.inventoryitem.nobounce = false;
  // Lua 88
  inst.components.floater!.splash = true;

  // Not ported (Lua 90-96): isbonded of the shadow_beef_bell.
};

/** Lua 99-106 */
const OnRemoveFollower: LuaOnRemoveFollower = (inst, beef) => {
  // Lua 100
  inst.components.useabletargeteditem.StopUsingItem();

  // Lua 102-105: For when the bell is removed.
  if (beef !== undefined) {
    inst.OnStopUsing(inst, beef);
  }
};

/** Lua 108-110 */
const HasBeefalo: LuaHasBeefalo = inst =>
  inst.components.leader !== undefined && inst.components.leader.CountFollowers() > 0;

/** Lua 112-118 */
const GetBeefalo: LuaGetBeefalo = inst => {
  for (const beef of inst.components.leader.followers) {
    return beef as BellBeefalo;
  }
  return undefined;
};

/** Lua 120-124 */
const GetAliveBeefalo: LuaGetAliveBeefalo = inst => {
  const beefalo = inst.GetBeefalo(inst);

  return beefalo !== undefined && !beefalo.components.health.IsDead() ? beefalo : undefined;
};

/** Lua 128-149 */
function OnPutInInventory(inst: BeefBellInstance, holder: Holder): void {
  // Lua 129-131
  if (!holder || !inst.HasBeefalo(inst)) {
    return;
  }

  // Lua 133
  let owner = holder as BellHolder;
  owner = (owner.components.inventoryitem?.GetGrandOwner() as BellHolder | null | undefined) ?? owner;

  // Lua 135-136
  // If the bell being picked up has a beefalo look for another bell in the picking up player's inventory and drop it.
  const other_bell = GetOtherPlayerLinkedBell(inst, owner);

  // Lua 138
  if (other_bell !== undefined) {
    // Lua 139
    if (owner.components.inventory !== undefined) {
      // Lua 140-142
      if (owner.hasTag('player')) {
        owner.components.inventory.DropItem(other_bell, true, true);
      }
      // Lua 144
    } else if (owner.components.container !== undefined && owner.components.inventoryitem !== undefined) {
      // Lua 145-146: Backpacks can be picked up, so don't allow multiple bells.
      owner.components.container.DropItem(other_bell);
    }
  }
}

function isBellBeefalo(target: PrefabInstance): target is BellBeefalo {
  return 'SetBeefBellOwner' in target;
}

/** Lua 153-189 */
const OnUsedOnBeefalo: UseableTargetedItemOnUseFn<BeefBellInstance, PrefabInstance, BellUser> = (
  inst,
  target,
  user,
): UseableTargetedItemResult => {
  // Lua 154-156
  if (!isBellBeefalo(target)) {
    return [false, CONFIG.failures.invalidTarget];
  }

  // Lua 158-160
  if (user !== undefined && target.components.health.IsDead()) {
    return [false]; // Not loading.
  }

  // Lua 162-165: This may run with a nil user on load.
  if (user !== undefined && GetOtherPlayerLinkedBell(inst, user) !== undefined) {
    return [false, CONFIG.failures.hasBeefAlready];
  }

  // Lua 167
  const [successful, failreason] = target.SetBeefBellOwner(inst, user);

  // Lua 169
  if (successful) {
    // Lua 170
    inst.addTag(CONFIG.linked.tag);

    // Lua 172-174: the linked image follows the clip and the skin, as in CleanUpBell.
    inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.linked.clip].name, CONFIG.linked.loop);

    // Not ported (Lua 176-185): isbonded of the shadow_beef_bell.
  }

  // Lua 188
  return [successful, failreason === undefined ? undefined : `BEEF_BELL_${failreason}`];
};

/** Lua 191-242 */
const OnStopUsing: LuaOnStopUsing = inst => {
  // Not ported (Lua 192-196): beefalo:UnSkin() takes its clothing off; skinner_beefalo is not ported.

  // Lua 198
  inst.components.leader.RemoveAllFollowers();
  // Lua 199
  inst.CleanUpBell(inst);

  // Not ported (Lua 201-241): the shadowbell's dead beefalo erodes away.
};

/** Lua 246-255 */
const OnSave: LuaOnSave = (inst, data) => {
  // Lua 247
  const beefalo = inst.GetBeefalo(inst);

  // Lua 249
  if (beefalo !== undefined) {
    // Not ported (Lua 250-252): data.clothing, of skinner_beefalo.
    // Lua 253
    const { x, z } = beefalo.position;
    data.beef_record = { ...beefalo.GetSaveRecord(), x, z };
  }
};

/** Lua 257-269 */
const OnLoad: LuaOnLoad = (inst, data) => {
  // Lua 258
  if (data?.beef_record !== undefined) {
    // Lua 259: SpawnSaveRecord(data.beef_record)
    const { prefab, x, z, components } = data.beef_record;
    const beef = SpawnPrefab(prefab, new Vector3(x, 0, z));

    // Lua 261
    if (beef !== undefined) {
      beef.SetPersistData(components);
      // Lua 262
      inst.components.useabletargeteditem.StartUsingItem(beef);

      // Not ported (Lua 264-266): reloadclothing of skinner_beefalo.
    }
  }
};

/** Lua 307-376: CommonFn with RegularFn's bank, build and sound. */
function RegularFn(world: ItemPrefabWorld): ReturnType<LuaRegularFn> {
  const inst = world.newItem(BEEF_BELL_ID, (...args) => new BeefBellInstance(...args));

  // Lua 316-318
  inst.sprite.resetPresentation({ name: CONFIG.clips[CONFIG.idle.clip].name, billboard: true });
  inst.sprite.setAnimState(inst.AnimState.json, world.sprites.archives);
  inst.AnimState.SetBank(CONFIG.bank);
  inst.AnimState.SetBuild(CONFIG.build);
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.idle.clip].name, CONFIG.idle.loop);

  // Lua 314, 320: MakeInventoryPhysics and MakeInventoryFloatable
  bindItemWorld(inst, world, { floater: CONFIG.floater });

  // Lua 322-323
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 325
  inst._sound = CONFIG.sound;
  inst.GetSkinBuild = () => itemSkinBuild(inst);

  // Lua 337-343. Not ported: _OnPlayerDesmounted (Lua 338), as no beefalo is ridden.
  inst._IsLinkedBell = item => IsLinkedBell(item, inst);
  inst.OnPlayerDespawned = OnPlayerDespawned;
  inst.CleanUpBell = CleanUpBell;
  inst.HasBeefalo = HasBeefalo;
  inst.GetBeefalo = GetBeefalo;
  inst.OnStopUsing = OnStopUsing;

  // Lua 345: every item inst has inspectable.

  // Lua 347-348
  inst.components.inventoryitem.SetOnPutInInventoryFn((_, owner) => OnPutInInventory(inst, owner));
  // ChangeImageName (Lua 84, 172-173) and prefabskin.lua FixBeefBellInvIcon: linked while the linked clip plays.
  inst.components.inventoryitem.SetImageFromSprite(({ clip, skinId }) =>
    clip.name === CONFIG.clips[CONFIG.linked.clip].name ? LINKED_IMAGES.get(skinId) : undefined,
  );

  // Lua 350-354
  const useabletargeteditem = addComponent(
    inst,
    'useabletargeteditem',
    UseableTargetedItem<BeefBellInstance, PrefabInstance, BellUser>,
  );
  useabletargeteditem.SetTargetPrefab(CONFIG.targetPrefab);
  useabletargeteditem.SetOnUseFn(OnUsedOnBeefalo);
  useabletargeteditem.SetOnStopUseFn(bell => bell.OnStopUsing(bell, undefined));
  useabletargeteditem.SetInventoryDisable(true);

  // Lua 356-357
  addComponent(inst, 'leader', Leader).onremovefollower = (_, beef) => OnRemoveFollower(inst, beef as BellBeefalo);

  // Lua 359-360
  addComponent(inst, 'migrationpetowner', MigrationPetOwner<BeefBellInstance>).SetPetFn(GetAliveBeefalo);

  // Lua 362-363
  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;

  // Lua 365
  inst.ListenForEvent('player_despawn', () => inst.OnPlayerDespawned(inst));

  return inst;
}

/** beef_bell.lua's beef_bell Prefab. */
export function beefBellPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return {
    fn: () => RegularFn(world),
    assets: ART,
    assetOptions: { instancedAnimations: 'all' },
    skins: ART.skinArchives,
    onSpawned: inst => world.configureItem(inst),
  };
}
