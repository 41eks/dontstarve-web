import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import { addComponent } from './components';
import { Inspectable } from '../../componets/src/inspectable';
import { Leader } from '../../componets/src/leader';
import { luaFunction } from '../../componets/src/luaTrace';
import { FindWalkableOffset } from '../../behaviours/src/simutil';
import { HUTCH_FISHBOWL_CONFIG as CONFIG } from './generated/hutch_fishbowl.schema';
import type * as Lua from './generated/hutch_fishbowl.schema';
import catalog from './groundItems.json' with { type: 'json' };
import { bindItemWorld, GROUND_ART_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { HutchInstance } from './hutch';
import { IsPointNearHole } from './mapEntities';
import { PrefabInstance, type EntityQuery, type EntityTask } from './prefabInstance';
import { MakeHauntableLaunch, MakeInventoryPhysics } from './standardcomponents';

export { HUTCH_FISHBOWL_CONFIG } from './generated/hutch_fishbowl.schema';
export const HUTCH_FISHBOWL_ID = CONFIG.prefab;
/** The skins' archives, from the catalog's skinprefabs.lua scan. */
const ART = GROUND_ART_DEFINITIONS[HUTCH_FISHBOWL_ID];
/** The assets' INV_IMAGE hutch_fishbowl and hutch_fishbowl_dead, and each skin's, with the atlas each is in. */
const IMAGES: Readonly<Record<string, { readonly icon: string; readonly atlas: string }>> =
  catalog.items.hutch_fishbowl.inventoryImageVariants;
const skins: Readonly<Record<string, { readonly linked: string }>> = CONFIG.skins;

/** hutch_fishbowl.lua fn's inst: Hutch's leader. */
export class HutchFishbowlInstance extends ItemEntity {
  declare readonly components: ItemEntity['components'] & {
    leader: Leader;
    inspectable: Inspectable;
  };
  /** inst.fishAlive / fishDead: the inventory image of each state. */
  fishAlive: string = CONFIG.fish.alive;
  fishDead: string = CONFIG.fish.dead;
  /** inst.isFishAlive: true, or nil once the fish dies. */
  isFishAlive?: boolean;
  /** inst.currentIcon: the image FishAlive and FishDead last chose, nil before either runs. */
  currentIcon?: string;
  /** inst.respawntask / respawntime: the pending RespawnHutch and when it runs. */
  respawntask?: EntityTask;
  respawntime?: number;
  /** inst.fishalivetask: the revive FixHutch schedules on the ground while a respawn waits. */
  fishalivetask?: EntityTask;
  /** inst.fixtask: the 1 s FixHutch task fn and OnPutInInventory start. */
  fixtask?: EntityTask;
  /** inst.linked_skinname: the skin's build, the skin SpawnHutch gives Hutch (prefabskin.lua hutch_fishbowl_init_fn). */
  linked_skinname?: string;
  scrapbook_specialinfo?: string;
  RefreshFishBowlIcon?: Lua.RefreshFishBowlIcon;
  /** TheWorld as fn received it: SpawnPrefab, TheSim:FindFirstEntityWithTag and TheWorld.Map. */
  fishbowlWorld!: ItemPrefabWorld;
}

registerItemEntityClass(HUTCH_FISHBOWL_ID, (...args) => new HutchFishbowlInstance(...args));

/** TheSim: the world query the bowl is in, else its holder's, as no world query holds an item in an inventory. */
function TheSim(inst: HutchFishbowlInstance): EntityQuery {
  const owner = inst.components.inventoryitem.owner;
  const sim = inst.boundSim ?? (owner instanceof PrefabInstance ? owner.boundSim : undefined);
  if (sim === undefined) {
    throw new Error(`${HUTCH_FISHBOWL_ID} needs TheSim: it is in no world and has no holder in one`);
  }
  return sim;
}

/** Lua 10-17. */
export const RefreshFishBowlIcon: Lua.RefreshFishBowlIcon = luaFunction('RefreshFishBowlIcon', inst => {
  // Lua 11
  let icon = inst.currentIcon ?? inst.fishAlive;
  // Lua 12
  const skin_name = inst.skinId;
  // Lua 13
  if (skin_name !== undefined) {
    // Lua 14: string.gsub replaces every match; the image names hold one.
    icon = icon.replaceAll(CONFIG.fish.alive, skin_name);
  }
  // Lua 16: the atlas is the one the image is in.
  const image = IMAGES[`${icon}.tex`];
  inst.components.inventoryitem.ChangeImageName(image.icon, image.atlas);
});

/** Lua 19-31. */
export const FishAlive: Lua.FishAlive = luaFunction('FishAlive', (inst, instant) => {
  // Lua 20
  if (!inst.isFishAlive) {
    // Lua 21
    inst.isFishAlive = true;
    // Lua 22
    inst.currentIcon = inst.fishAlive;
    // Lua 23
    RefreshFishBowlIcon(inst);
    // Lua 24
    if (instant) {
      // Lua 25
      inst.AnimState.PlayAnimation(CONFIG.clips.idle_loop.name, true);
    } else {
      // Lua 27
      inst.AnimState.PlayAnimation(CONFIG.clips.revive.name);
      // Lua 28
      inst.AnimState.PushAnimation(CONFIG.clips.idle_loop.name, true);
    }
  }
});

/** Lua 33-45. */
export const FishDead: Lua.FishDead = luaFunction('FishDead', (inst, instant) => {
  // Lua 34
  if (inst.isFishAlive) {
    // Lua 35
    inst.isFishAlive = undefined;
    // Lua 36
    inst.currentIcon = inst.fishDead;
    // Lua 37
    RefreshFishBowlIcon(inst);
    // Lua 38
    if (instant) {
      // Lua 39
      inst.AnimState.PlayAnimation(CONFIG.clips.dead.name, true);
    } else {
      // Lua 41
      inst.AnimState.PlayAnimation(CONFIG.clips.die.name);
      // Lua 42
      inst.AnimState.PushAnimation(CONFIG.clips.dead.name, true);
    }
  }
});

/** Lua 47-49. `sim` answers for TheWorld.Map's entity search, a global in the Lua. */
const NoHoles =
  (sim: EntityQuery): Lua.NoHoles =>
  pt =>
    // Lua 48
    !IsPointNearHole(sim, pt);

/** Lua 51-58. `inst` stands for the Lua globals TheWorld.Map and TheSim, which the bowl's world answers. */
const GetSpawnPoint =
  (inst: HutchFishbowlInstance): Lua.GetSpawnPoint =>
  pt => {
    const map = inst.fishbowlWorld.actionMap;
    if (!map) {
      throw new Error(`${HUTCH_FISHBOWL_ID} needs TheWorld.Map`);
    }
    // Lua 52: FindWalkableOffset(pt, math.random() * TWOPI, SPAWN_DIST, 12, true, true, NoHoles). allow_water and
    // allow_boats are nil, so a point is walkable only on the ground. check_los is not modelled (simutil.ts).
    const offset = FindWalkableOffset(
      { isAboveGroundAtPoint: (x, y, z) => map.isAboveGroundAtPoint(new Vector3(x, y, z), false) },
      pt,
      Math.random() * 2 * Math.PI,
      dstUnitsToWorld(CONFIG.spawn.distance),
      CONFIG.spawn.attempts,
      point => NoHoles(TheSim(inst))(new Vector3(point.x, point.y, point.z)),
    )?.offset;
    // Lua 53
    if (offset !== undefined) {
      // Lua 54-56
      return new Vector3(offset.x + pt.x, offset.y, offset.z + pt.z);
    }
    return undefined;
  };

/** Lua 60-75. */
export const SpawnHutch: Lua.SpawnHutch = luaFunction('SpawnHutch', inst => {
  // Lua 61
  const pt = inst.getPosition().clone();
  // Lua 62
  const spawn_pt = GetSpawnPoint(inst)(pt);
  // Lua 63
  if (spawn_pt !== undefined) {
    // Lua 64: SpawnPrefab("hutch", inst.linked_skinname, inst.skin_id); the skin is set on the spawned Hutch.
    const hutch = inst.fishbowlWorld.spawnPrefab?.('hutch', spawn_pt);
    // Lua 65
    if (hutch instanceof HutchInstance) {
      if (inst.linked_skinname !== undefined) {
        hutch.skinId = inst.linked_skinname;
      }
      // Lua 66
      hutch.setPosition(spawn_pt.x, spawn_pt.y, spawn_pt.z);
      hutch.physics.Teleport();
      // Lua 67
      hutch.FacePoint(pt);
      // Lua 69
      return hutch;
    }
  }
  return undefined;
});

/** Lua 79-89. */
export const StopRespawn: Lua.StopRespawn = luaFunction('StopRespawn', inst => {
  // Lua 80
  if (inst.respawntask !== undefined) {
    // Lua 81-83
    inst.respawntask.Cancel();
    inst.respawntask = undefined;
    inst.respawntime = undefined;
  }
  // Lua 85
  if (inst.fishalivetask !== undefined) {
    // Lua 86-87
    inst.fishalivetask.Cancel();
    inst.fishalivetask = undefined;
  }
});

/** TheSim:FindFirstEntityWithTag("hutch"): hutch is the one prefab with the tag. */
function FindHutch(inst: HutchFishbowlInstance): HutchInstance | undefined {
  const found = inst.fishbowlWorld.findPrefab?.('hutch');
  return found instanceof HutchInstance ? found : undefined;
}

/** Lua 91-102. */
export const RebindHutch: Lua.RebindHutch = luaFunction('RebindHutch', (inst, hutch) => {
  // Lua 92
  hutch = hutch ?? FindHutch(inst);
  // Lua 93
  if (hutch !== undefined) {
    // Lua 94
    FishAlive(inst, undefined);
    // Lua 95
    inst.ListenForEvent('death', () => StartRespawn(inst, CONFIG.respawnTime), hutch);
    // Lua 97: getting the leader directly, as the source does.
    if (hutch.components.follower.leader !== inst) {
      // Lua 98
      hutch.components.follower.SetLeader(inst);
    }
    // Lua 100
    return true;
  }
  return undefined;
});

/** Lua 104-107. */
export const RespawnHutch: Lua.RespawnHutch = luaFunction('RespawnHutch', inst => {
  // Lua 105
  StopRespawn(inst);
  // Lua 106
  RebindHutch(inst, FindHutch(inst) ?? SpawnHutch(inst));
});

/** Lua 109-118. */
const StartRespawn = luaFunction('StartRespawn', (inst: HutchFishbowlInstance, time: number | undefined): void => {
  // Lua 110
  StopRespawn(inst);
  // Lua 112
  time = time ?? 0;
  // Lua 113
  inst.respawntask = inst.DoTaskInTime(time, () => RespawnHutch(inst));
  // Lua 114
  inst.respawntime = GetTime() + time;
  // Lua 115
  if (time > 0) {
    // Lua 116
    FishDead(inst, undefined);
  }
});

/** Lua 120-123. */
export const Onfishalivetask: Lua.Onfishalivetask = luaFunction('Onfishalivetask', inst => {
  // Lua 121
  inst.fishalivetask = undefined;
  // Lua 122
  FishAlive(inst, undefined);
});

/** Lua 125-140. */
export const FixHutch: Lua.FixHutch = luaFunction('FixHutch', inst => {
  // Lua 126
  inst.fixtask = undefined;
  // Lua 128: take an existing hutch if there is one.
  if (!RebindHutch(inst, undefined)) {
    // Lua 129
    const time_remaining = inst.respawntime !== undefined ? Math.max(0, inst.respawntime - GetTime()) : 0;
    // Lua 130
    if (inst.components.inventoryitem.owner !== null) {
      // Lua 131
      StartRespawn(inst, time_remaining);
    } else if (time_remaining > 0) {
      // Lua 133
      FishDead(inst, undefined);
      // Lua 134-136
      if (inst.fishalivetask !== undefined) {
        inst.fishalivetask.Cancel();
      }
      // Lua 137
      inst.fishalivetask = inst.DoTaskInTime(time_remaining, () => Onfishalivetask(inst));
    }
  }
});

/** Lua 142-146. */
export const OnPutInInventory: Lua.OnPutInInventory = luaFunction('OnPutInInventory', inst => {
  // Lua 143
  if (inst.fixtask === undefined) {
    // Lua 144
    inst.fixtask = inst.DoTaskInTime(CONFIG.fixDelay, () => FixHutch(inst));
  }
});

/** Lua 148-155. */
export const OnSave: Lua.OnSave = luaFunction('OnSave', (inst, data) => {
  // Lua 149
  if (inst.respawntime !== undefined) {
    // Lua 150
    const time = GetTime();
    // Lua 151
    if (inst.respawntime > time) {
      // Lua 152
      data.respawntimeremaining = inst.respawntime - time;
    }
  }
});

/** Lua 157-168. */
export const OnLoad: Lua.OnLoad = luaFunction('OnLoad', (inst, data) => {
  // Lua 158
  if (data === undefined) {
    // Lua 159
    return;
  }
  // Lua 162
  if (data.respawntimeremaining !== undefined) {
    // Lua 163
    inst.respawntime = data.respawntimeremaining + GetTime();
    // Lua 164
    if (data.respawntimeremaining > 0) {
      // Lua 165
      FishDead(inst, true);
    }
  }
});

/** Lua 170-172. */
export const GetStatus: Lua.GetStatus = luaFunction('GetStatus', inst =>
  // Lua 171
  !inst.isFishAlive ? CONFIG.status.waiting : undefined,
);

/** prefabskin.lua hutch_fishbowl_init_fn, after basic_init_fn's SetSkin (the bowl's skinId). */
function hutch_fishbowl_init_fn(inst: HutchFishbowlInstance, build_name: string): void {
  inst.RefreshFishBowlIcon?.(inst);
  inst.linked_skinname = build_name;
}

/** prefabskin.lua hutch_fishbowl_clear_fn, after basic_clear_fn. */
function hutch_fishbowl_clear_fn(inst: HutchFishbowlInstance): void {
  inst.RefreshFishBowlIcon?.(inst);
  inst.linked_skinname = undefined;
}

/** Lua 174-228. `world` is TheWorld, a global in the Lua. */
export const fn = (world: ItemPrefabWorld): HutchFishbowlInstance => {
  // Lua 175-180: CreateEntity, Transform, AnimState, MiniMapEntity and Network are the item registry's inst and the
  // definition's minimap icon.
  const inst = world.newItem(HUTCH_FISHBOWL_ID, (...args) => new HutchFishbowlInstance(...args));
  inst.fishbowlWorld = world;
  // Lua 182: MakeInventoryPhysics(inst) is the definition's physics.
  // Lua 184: the definition's minimapIcon.
  // Lua 185
  inst.minimap.SetPriority(CONFIG.minimapPriority);
  // Lua 187-189
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 191-192: the definition's bank and build.
  // Lua 193
  inst.sprite.resetPresentation({ name: CONFIG.initialClip, billboard: true });
  inst.AnimState.PlayAnimation(CONFIG.initialClip, CONFIG.loop);
  // Lua 195
  inst.scrapbook_specialinfo = CONFIG.scrapbookSpecialInfo;
  // Floating, sinking and the item's world: the catalog's MakeInventoryFloatable and SetSinks.
  bindItemWorld(inst, world);
  // Lua 197-201: SetPristine and the client return.

  // Lua 203-205
  inst.fishAlive = CONFIG.fish.alive;
  inst.fishDead = CONFIG.fish.dead;
  inst.isFishAlive = true;

  // Lua 207: inventoryitem is the ItemEntity's.
  // Lua 208
  inst.components.inventoryitem.SetOnPutInInventoryFn(() => OnPutInInventory(inst));
  // Lua 209
  const image = IMAGES[`${inst.fishAlive}.tex`];
  inst.components.inventoryitem.ChangeImageName(image.icon, image.atlas);
  // Lua 210
  inst.components.inventoryitem.SetSinks(CONFIG.inventoryitem.sinks);

  // Lua 212-213
  const inspectable = addComponent(inst, 'inspectable', Inspectable);
  inspectable.getstatus = () => GetStatus(inst);
  // Not ported (Lua 214): inst.components.inspectable:RecordViews(), which fills the scrapbook's recorded views.

  // Lua 216
  addComponent(inst, 'leader', Leader);

  // Lua 218
  MakeHauntableLaunch(inst);

  // Lua 220-221
  inst.OnLoad = OnLoad;
  inst.OnSave = OnSave;

  // Lua 223
  inst.RefreshFishBowlIcon = RefreshFishBowlIcon;

  // Lua 225
  inst.fixtask = inst.DoTaskInTime(CONFIG.fixDelay, () => FixHutch(inst));

  // prefabskin.lua hutch_fishbowl_init_fn / clear_fn, which run when the skin is set after fn (and clear before a
  // reskin): a render effect, as the engine applies the skin within SpawnPrefab, before a save's OnLoad.
  let skin: string | undefined;
  inst.onRemove(
    createRenderEffect(() => {
      const next = inst.sprite.skinId.get();
      if (next === skin) {
        return;
      }
      untrack(() => {
        if (skin !== undefined) {
          hutch_fishbowl_clear_fn(inst);
        }
        skin = next;
        if (next !== undefined) {
          hutch_fishbowl_init_fn(inst, skins[next].linked);
        }
      });
    }),
  );

  // Lua 227
  return inst;
};

/** hutch_fishbowl.lua's Prefab("hutch_fishbowl", fn, assets). */
export function hutchFishbowlPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    [HUTCH_FISHBOWL_ID]: {
      fn: () => fn(world),
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      skins: ART.skinArchives,
      // Lua 182: MakeInventoryPhysics(inst)
      physics: {
        make: (inst, radius) => MakeInventoryPhysics(inst, undefined, radius),
        radius: CONFIG.physics.radius,
      },
      // Lua 184
      minimapIcon: CONFIG.minimapIcon,
      onSpawned(inst) {
        world.configureItem(inst);
      },
    },
  };
}
