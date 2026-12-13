import { SpriteState } from '@dontstarve-web/display';
import { peekWorldContent, WorldContentKey, type GetWatchWorldContent } from '@dontstarve-web/signals';
import type { InventoryItemSpec, InventoryStack, ItemEntity } from '@dontstarve-web/inventory';
import { Activatable } from '../../componets/src/activatable';
import type { Burnable } from '../../componets/src/burnable';
import { ChildSpawner, ChildSpawnerPreLoad, type ChildSpawnerChild } from '../../componets/src/childspawner';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import type { Propagator } from '../../componets/src/propagator';
import { Workable } from '../../componets/src/workable';
import { WorldSettingsTimer } from '../../componets/src/worldsettingstimer';
import { CreatureInventory } from '../../inventory/src/creatureInventory';
import { addComponent } from './components';
import { CATCOONDEN_CONFIG as CONFIG } from './generated/catcoonden.schema';
import { groundLootSpawner, type SpawnGroundItem } from './groundPrefab';
import { POPULATING, PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { EntityPersistData } from './saveRecord';
import {
  DefaultBurnFn,
  DefaultBurntFn,
  DefaultExtinguishFn,
  MakeSmallObstaclePhysics,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
} from './standardcomponents';
import { BurnableBinding } from './treeFire';
import type { ReadonlyVector3 } from './transform';

export const CATCOONDEN_ID = CONFIG.prefab;
export const CATCOONDEN_ARCHIVE = CONFIG.archive;
export const CATCOONDEN_CONFIG = CONFIG;
const { clips } = CONFIG;

// catcoonden.lua SetSharedLootTable("catcoonden", ...).
SetSharedLootTable(CONFIG.loot.table, CONFIG.loot.entries);

/** The child spawner's timer names, as worldsettingsutil.lua registers them. */
type ChildSpawnerTimerName = 'ChildSpawner_SpawnPeriod' | 'ChildSpawner_RegenPeriod';

/** A spawned catcoon, as catcoonden.lua reads the children outside: they follow and fight. catcoon is not ported yet. */
export interface CatcoonChild extends ChildSpawnerChild<CatcoonDenInstance> {
  IsNear(other: unknown, distance: number): boolean;
  readonly components: {
    follower?: { GetLeader(): unknown; StopFollowing(): void };
    combat?: { SuggestTarget(target: unknown): void };
  };
}

export interface CatcoonDenWorld {
  scheduler: GameTimeScheduler;
  getWatchWorldContent?: GetWatchWorldContent;
  spawnGroundItem: SpawnGroundItem;
  fire: import('./treeFire').FireFxHost;
  /** SpawnPrefab of the den's children; undefined while catcoon is not ported, as a missing prefab spawns nothing. */
  spawnCatcoon?: () => CatcoonChild | undefined;
  /** SpawnPrefab of an inventory item, for the den's slots. */
  spawnItem?: (state: InventoryStack) => ItemEntity;
  /** inventory:DropItem: the item lands in the world. Without it the item announces its own drop. */
  dropItem?: (item: ItemEntity, position: ReadonlyVector3) => void;
  /** The item specs of the den inventory slots. */
  itemSpecs?: Readonly<Record<string, Pick<InventoryItemSpec, 'maxStack'>>>;
  /** SpawnSaveRecord of a cached inventory item, for the inventory's OnLoad. */
  restoreItem?: (record: import('./saveRecord').HeldEntityRecord) => ItemEntity;
}

/** catcoonden.lua inst. */
export class CatcoonDenInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    workable: Workable<CatcoonDenInstance>;
    childspawner: ChildSpawner<CatcoonDenInstance, CatcoonChild>;
    inventory: CreatureInventory;
    worldsettingstimer: WorldSettingsTimer<ChildSpawnerTimerName>;
    lootdropper: LootDropper;
    activatable: Activatable<CatcoonDenInstance, unknown>;
    burnable: Burnable;
    propagator: Propagator;
    inspectable: Inspectable;
    hauntable: Hauntable;
  };
  /** inst.lives_left: remaining lives; 0 means empty until the repair delay passes. */
  lives_left = 0;
  /** inst.delay_end: the game time an empty den repopulates at. */
  delay_end = 0;
  /** inst.playing_dead_anim. */
  playing_dead_anim?: boolean;
  /** inst._inv_age: the world age each cached slot's item arrived at. */
  _inv_age: Record<number, number> = {};
  /** inst.CacheItemsAtHome, called by a catcoon bringing its inventory home. */
  CacheItemsAtHome!: (inst: CatcoonDenInstance, catcoon: unknown) => void;
  /** inst.GetActivateVerb, read by the activation action. */
  GetActivateVerb!: (inst: CatcoonDenInstance) => string;
  /** The entity id, as components that key their state by it read it. */
  get id(): string {
    return String(this.entityId);
  }
}

/**
 * catcoonden.lua onhammered: release the children, drop the loot and the cached items, collapse and remove. The
 * collapse_small fx is not wired: no world spawns it yet.
 */
function onhammered(inst: CatcoonDenInstance): void {
  inst.components.childspawner?.ReleaseAllChildren();
  inst.components.lootdropper.DropLoot();
  inst.components.inventory.DropEverything(false, true);
  // Not ported (Lua 36-38): SpawnPrefab("collapse_small"), its position and SetMaterial("wood").
  inst.remove();
}

/** catcoonden.lua onhit: the hit animation, unless the dead animation plays. */
function onhit(inst: CatcoonDenInstance): void {
  if (!inst.playing_dead_anim) {
    inst.AnimState.PlayAnimation(clips.hit.name, false);
  }
}

/**
 * catcoonden.lua OnEntityWake: an empty den past its repair delay comes back with one child; otherwise it shows the
 * dead animation, or returns from it. A dead den empties its inventory.
 */
function OnEntityWake(inst: CatcoonDenInstance): void {
  if (inst.lives_left <= 0 && inst.delay_end <= inst.GetTime()) {
    inst.lives_left = CONFIG.maxLives;
    inst.components.activatable.inactive = true;
    const spawner = inst.components.childspawner;
    spawner.SetMaxChildren(1);
    spawner.StartRegen();
    spawner.StartSpawning();
    inst.components.inventory.ForEachItem(v => v.remove());
  }
  if (inst.playing_dead_anim) {
    if (inst.lives_left > 0) {
      inst.playing_dead_anim = undefined;
      inst.AnimState.PlayAnimation(clips.idle.name);
    }
  } else if (inst.lives_left <= 0) {
    inst.playing_dead_anim = true;
    inst.AnimState.PlayAnimation(clips.dead.name, true);
    inst.components.inventory.ForEachItem(v => v.remove());
    inst.components.activatable.inactive = false;
  }
}

/** catcoonden.lua OnEntitySleep. */
function OnEntitySleep(inst: CatcoonDenInstance): void {
  if (inst.lives_left <= 0) {
    inst.components.inventory.ForEachItem(v => v.remove());
  }
}

/**
 * catcoonden.lua OnChildKilled: one life fewer; at zero the spawner stops and the repair delay is drawn (longer
 * outside summer).
 */
function OnChildKilled(inst: CatcoonDenInstance, _child: CatcoonChild): void {
  inst.lives_left -= 1;
  if (inst.lives_left <= 0) {
    const spawner = inst.components.childspawner;
    spawner.StopRegen();
    spawner.StopSpawning();
    spawner.SetMaxChildren(0);
    const summer = peekWorldContent(WorldContentKey.Season)?.season === 'summer';
    inst.delay_end = inst.GetTime() + CONFIG.repair.time + (summer ? 0 : Math.random() * CONFIG.repair.variance);
  }
}

/**
 * catcoonden.lua OnInventoryFull: a leftover replaces the oldest cached slot's item. The game time stands in for
 * TheWorld.components.worldstate:GetWorldAge().
 */
function OnInventoryFull(inst: CatcoonDenInstance, leftovers: ItemEntity | undefined): void {
  if (leftovers === undefined) {
    return;
  }
  let target_slot: number | undefined,
    target_age = inst.GetTime() + 1;
  for (const [slot, age] of Object.entries(inst._inv_age)) {
    if (age < target_age) {
      target_age = age;
      target_slot = Number(slot);
    }
  }
  if (target_slot !== undefined) {
    const inv = inst.components.inventory;
    const old_item = inv.RemoveItemBySlot(target_slot);
    old_item?.remove();
    inv.GiveItem(leftovers);
  }
}

/** catcoonden.lua OnCachedItemAtHome: a slot's cache time is the world age it arrived at. */
function OnCachedItemAtHome(inst: CatcoonDenInstance, data: { slot?: number } | undefined): void {
  if (data?.slot !== undefined && !POPULATING) {
    inst._inv_age[data.slot] = inst.GetTime();
  }
}

/** catcoonden.lua CacheItemsAtHome: the catcoon hands its inventory to the den. */
function CacheItemsAtHome(inst: CatcoonDenInstance, catcoon: unknown): void {
  (catcoon as { components: { inventory: CreatureInventory } }).components.inventory.TransferInventory(inst);
}

/**
 * catcoonden.lua OnRansacked: activation releases the children (near ones stop following the doer and target it) and
 * drops one cached item; an empty den answers EMPTY_CATCOONDEN.
 */
function OnRansacked(inst: CatcoonDenInstance, doer: unknown): true | { readonly ok: false; readonly msg: string } {
  inst.components.activatable.inactive = true;
  if (doer !== undefined) {
    for (const child of inst.components.childspawner.childrenoutside) {
      if (child.IsNear(inst, CONFIG.childspawn.leash)) {
        const follower = child.components.follower;
        if (follower?.GetLeader() === doer) {
          follower.StopFollowing();
        }
        child.components.combat?.SuggestTarget(doer);
      }
    }
  }
  inst.components.childspawner.ReleaseAllChildren(doer as never);
  for (let i = 1; i <= CONFIG.childspawn.inventorySlots; i++) {
    const item = inst.components.inventory.GetItemInSlot(i);
    if (item !== undefined) {
      inst.components.inventory.DropItem(item, true, true);
      inst._inv_age[i] = 0;
      return true;
    }
  }
  return { ok: false, msg: 'EMPTY_CATCOONDEN' };
}

/** catcoonden.lua onsave: the lives left, or the repair delay, and the cached slots' ages. */
function onsave(inst: CatcoonDenInstance, data: EntityPersistData): void {
  if (inst.lives_left > 0) {
    data.lives_left = inst.lives_left;
  } else if (inst.delay_end > inst.GetTime()) {
    data.delay_remaining = inst.delay_end - inst.GetTime();
  }
  data._inv_age = inst._inv_age;
}

/** catcoonden.lua onload: the cached ages, then the lives; a dead den stops its spawner and keeps the delay. */
function onload(inst: CatcoonDenInstance, data: EntityPersistData): void {
  if (data === undefined) {
    return;
  }
  if (data._inv_age !== undefined) {
    for (let i = 1; i <= CONFIG.childspawn.inventorySlots; i++) {
      inst._inv_age[i] = data._inv_age[i] ?? 0;
    }
  }
  inst.lives_left = data.lives_left ?? 0;
  if (inst.lives_left <= 0) {
    const spawner = inst.components.childspawner;
    spawner.StopRegen();
    spawner.StopSpawning();
    spawner.SetMaxChildren(0);
    inst.delay_end = inst.GetTime() + (data.delay_remaining ?? 0);
  }
}

/** catcoonden.lua getstatus: an empty den inspects as EMPTY. */
function getstatus(inst: CatcoonDenInstance): string | undefined {
  return inst.lives_left <= 0 ? 'EMPTY' : undefined;
}

/**
 * catcoonden.lua canspawn: no catcoon while it rains, unless the den is rain immune. The rain is the world's
 * precipitation type.
 */
function canspawn(inst: CatcoonDenInstance): boolean {
  const rainimmunity = (inst.components as { rainimmunity?: unknown }).rainimmunity;
  return !(peekWorldContent(WorldContentKey.PrecipType) === 'rain' && rainimmunity === undefined);
}

/** catcoonden.lua OnPreLoad: an older save carries the child spawner's timers in its spawner record. */
function OnPreLoad(inst: CatcoonDenInstance, data: EntityPersistData): void {
  const timers = ChildSpawnerPreLoad(data.childspawner, CONFIG.childspawn.releaseTime, CONFIG.childspawn.regenTime);
  if (timers !== undefined && data.worldsettingstimer === undefined) {
    inst.components.worldsettingstimer.OnLoad(timers);
  }
}

/** The tail of inventory.lua DropItem: the item lands at the position and announces the drop. */
function dropItemFromDen(item: ItemEntity, position: ReadonlyVector3): void {
  item.transform.setPosition(position.x, 0, position.z);
  item.components.inventoryitem.OnDropped();
}

/** catcoonden.lua GetActivateVerb. */
function GetActivateVerb(): string {
  return 'RANSACK';
}

/**
 * catcoonden.lua fn: a hammerable structure with a catcoon child spawner, a twenty-slot cached inventory and nine
 * lives that repair on a timer.
 */
function fn(world: CatcoonDenWorld): CatcoonDenInstance {
  const inst = new CatcoonDenInstance(
    CATCOONDEN_ID,
    new SpriteState({ name: clips[CONFIG.initialClip].name, held: true, billboard: true }),
  );
  inst.BindWorld(world);
  inst.AddSoundEmitter();
  // MakeSmallObstaclePhysics(inst, .5) is the prefab's `physics`; it adds the blocker tag.
  inst.addTag('blocker');
  inst.minimap.SetIcon(CONFIG.minimapIcon);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.GetActivateVerb = GetActivateVerb;
  MakeSnowCoveredPristine(inst);

  const workable = addComponent(inst, 'workable', Workable<CatcoonDenInstance>);
  workable.SetWorkAction('HAMMER');
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnFinishCallback(onhammered);
  workable.SetOnWorkCallback(onhit);

  const spawner = addComponent(inst, 'childspawner', ChildSpawner<CatcoonDenInstance, CatcoonChild>, world.scheduler);
  spawner.childname = 'catcoon';
  spawner.SetRegenPeriod(CONFIG.childspawn.regenTime);
  spawner.SetSpawnPeriod(CONFIG.childspawn.releaseTime);
  spawner.SetMaxChildren(CONFIG.childspawn.maxChildren);
  const timers = addComponent(inst, 'worldsettingstimer', WorldSettingsTimer<ChildSpawnerTimerName>, world.scheduler);
  spawner.UseExternalTimers(
    timers,
    { duration: CONFIG.childspawn.releaseTime, enabled: CONFIG.childspawn.enabled },
    { duration: CONFIG.childspawn.regenTime, enabled: CONFIG.childspawn.enabled },
  );
  if (!CONFIG.childspawn.enabled) {
    spawner.childreninside = 0;
  }

  const inventory = addComponent(
    inst,
    'inventory',
    CreatureInventory,
    CONFIG.childspawn.inventorySlots,
    (item: ItemEntity, position: ReadonlyVector3) => (world.dropItem ?? dropItemFromDen)(item, position),
    world.itemSpecs,
    world.spawnItem,
  );
  inventory.HandleLeftoversFn = leftovers => OnInventoryFull(inst, leftovers);
  inst.CacheItemsAtHome = CacheItemsAtHome;
  inst._inv_age = {};
  for (let i = 1; i <= CONFIG.childspawn.inventorySlots; i++) {
    inst._inv_age[i] = 0;
  }
  inst.ListenForEvent('gotnewitem', data => OnCachedItemAtHome(inst, data as { slot?: number }));

  spawner.ConfigureRelease({
    valid: () => canspawn(inst),
    nearbyPlayers: () => 0,
    spawn: () => undefined,
    resolve: () => undefined,
  });
  // catcoon is not ported: SpawnPrefab answers nil, as the childspawner's release does for a missing child.
  spawner.ConfigureSpawning(() => world.spawnCatcoon?.(), CONFIG.childspawn.releaseTime);
  spawner.StartSpawning();

  inst.playing_dead_anim = undefined;
  inst.delay_end = 0;
  inst.lives_left = CONFIG.maxLives;
  spawner.onchildkilled = child => OnChildKilled(inst, child);

  addComponent(inst, 'lootdropper', LootDropper, groundLootSpawner(world)).SetChanceLootTable(CONFIG.loot.table);

  const activatable = addComponent(inst, 'activatable', Activatable<CatcoonDenInstance, unknown>);
  activatable.OnActivate = (den, doer) => OnRansacked(den, doer);
  activatable.inactive = true;

  const burn = new BurnableBinding(
    inst,
    {
      propagator: 'small',
      burnTime: 20,
      fxLevel: 3,
      onIgnite: () => DefaultBurnFn(inst),
      onExtinguish: () => DefaultExtinguishFn(inst),
      onBurnt: () => DefaultBurntFn(inst, world),
    },
    world,
  );
  inst.onRemove(() => burn.dispose());
  // Not ported (Lua 281): AddToRegrowthManager(inst).

  const inspectable = addComponent(inst, 'inspectable', Inspectable);
  inspectable.getstatus = (den, _viewer) => getstatus(den as CatcoonDenInstance);

  MakeSnowCovered(inst);
  // Not ported (Lua 289): SetLunarHailBuildupAmountSmall(inst) - the lunar hail component's look and save.

  inst.OnEntityWake = OnEntityWake;
  inst.OnEntitySleep = OnEntitySleep;

  inst.OnSave = onsave;
  inst.OnLoad = onload;

  addComponent(inst, 'hauntable', Hauntable, world.scheduler).SetCooldown(5);

  inst.OnPreLoad = OnPreLoad;

  return inst;
}

/** The catcoonden Prefab catcoonden.lua returns. */
export function catcoondenPrefabs(
  world: CatcoonDenWorld,
): Readonly<Record<typeof CATCOONDEN_ID, PrefabEntityDefinition<CatcoonDenInstance>>> {
  return {
    [CATCOONDEN_ID]: {
      fn: () => fn(world),
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.archive, `${CONFIG.snow.build}.zip`],
        bank: CONFIG.bank,
        hiddenLayers: [CONFIG.snow.layer],
      },
      physics: { make: MakeSmallObstaclePhysics, radius: 0.5 },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const catcoondenRegistration = {
  create: catcoondenPrefabs,
  families: { catcoonDens: definePrefabIds([CATCOONDEN_ID], true) },
};
