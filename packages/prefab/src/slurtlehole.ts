import { SpriteState } from '@dontstarve-web/display';
import { Burnable } from '../../componets/src/burnable';
import { ChildSpawner, type ChildSpawnerChild, type ChildSpawnerTimerName } from '../../componets/src/childspawner';
import { Combat } from '../../componets/src/combat';
import { Explosive } from '../../componets/src/explosive';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import type { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { WorldSettingsTimer } from '../../componets/src/worldsettingstimer';
import { SLURTLEHOLE_CONFIG as CONFIG } from './generated/slurtlehole.schema';
import type * as Lua from './generated/slurtlehole.schema';
import { addComponent, removeComponent } from './components';
import { addHiveHealth } from './hive';
import { loadHiveHealth, saveHiveHealth } from './beehive';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { DefaultBurnFn, DefaultExtinguishFn, MakeObstaclePhysics, RemovePhysicsColliders } from './standardcomponents';
import { spawnStructureLoot } from './structureLoot';
import { WORLD_SCALE } from './tile';
import type { FireFxHost } from './treeFire';
import type { WorldEventEmitter } from './worldContext';
import {
  WorldSettings_ChildSpawner_PreLoad,
  WorldSettings_ChildSpawner_RegenPeriod,
  WorldSettings_ChildSpawner_SpawnPeriod,
} from './worldsettingsutil';

export const SLURTLEHOLE_ID = 'slurtlehole' as const;
export const SLURTLEHOLE_ARCHIVES = [CONFIG.archive];
export const SLURTLEHOLE_HEALTH = CONFIG.health;
export const SLURTLEHOLE_MAX_CHILDREN = CONFIG.tuning.SLURTLEHOLE_CHILDREN.max;

/** slurtlehole.lua SetSharedLootTable. The items are ported ground items. */
SetSharedLootTable(CONFIG.loot.chanceLootTable, [
  ['slurtleslime', 1],
  ['slurtleslime', 1],
  ['slurtleslime', 1],
  ['slurtle_shellpieces', 1],
]);

type SlurtleholeChild = ChildSpawnerChild<SlurtleholeInstance>;

/** What the scene injects into every slurtle hole. */
export interface SlurtleholeWorld {
  scheduler: GameTimeScheduler;
  /** TheWorld.net's endquake event, which starts the spawner after a quake. */
  worldEvents?: WorldEventEmitter;
  /** SpawnPrefab of the burning mound's fire effect. */
  fire?: FireFxHost;
  /** math.random for the maximum child count and the rare-child chance. */
  random?: () => number;
}

/** slurtlehole.lua fn: a cave mound that shelters slurtles and explodes when burnt. */
export class SlurtleholeInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    childspawner: ChildSpawner<SlurtleholeInstance, SlurtleholeChild>;
    worldsettingstimer: WorldSettingsTimer<ChildSpawnerTimerName>;
    lootdropper: LootDropper;
    health: Health;
    combat: Combat;
    inspectable: Inspectable;
    burnable: Burnable;
    explosive: Explosive;
    hauntable: Hauntable;
  };
  scrapbook_anim = CONFIG.initialClip;
}

const OnEntityWake: Lua.OnEntityWake = inst => {
  const { event, handle } = CONFIG.sounds.mound_LP;
  inst.SoundEmitter?.PlaySound(event, handle);
};

const OnEntitySleep: Lua.OnEntitySleep = inst => {
  inst.SoundEmitter?.KillSound(CONFIG.sounds.mound_LP.handle);
};

const OnHit: Lua.OnHit = (inst, attacker) => {
  inst.components.childspawner?.SpawnChild(attacker);
  if (!inst.components.health.IsDead()) {
    inst.AnimState.PlayAnimation(CONFIG.clips.hit.name, false);
    inst.AnimState.PushAnimation(CONFIG.clips.idle.name, true);
  }
};

const OnDoKilled: Lua.OnDoKilled = inst => {
  inst.components.lootdropper.DropLoot(inst.position);
  inst.SoundEmitter?.PlaySound(CONFIG.sounds.mound_explode.event);
};

const OnKilled: Lua.OnKilled = inst => {
  removeComponent(inst, 'childspawner');
  inst.AnimState.PlayAnimation(CONFIG.clips.break.name, false);
  inst.AnimState.PushAnimation(CONFIG.clips.idle_broken.name, false);
  RemovePhysicsColliders(inst);
  inst.DoTaskInTime(0.66, OnDoKilled);
};

const OnPostEndQuake: Lua.OnPostEndQuake = inst => {
  inst.components.childspawner?.StopSpawning();
};

const OnIgniteFn: Lua.OnIgniteFn = inst => {
  inst.AnimState.PlayAnimation(CONFIG.clips.shake.name, true);
  const { event, handle } = CONFIG.sounds.blackpowder_fuse_LP;
  inst.SoundEmitter?.PlaySound(event, handle);
  inst.components.childspawner?.ReleaseAllChildren();
  DefaultBurnFn(inst);
};

const OnExtinguishFn: Lua.OnExtinguishFn = inst => {
  inst.SoundEmitter?.KillSound(CONFIG.sounds.blackpowder_fuse_LP.handle);
  DefaultExtinguishFn(inst);
};

const OnExplodeFn: Lua.OnExplodeFn = inst => {
  inst.SoundEmitter?.KillSound(CONFIG.sounds.blackpowder_fuse_LP.handle);
  // Not ported (Lua 79): SpawnPrefab("explode_small_slurtlehole").Transform:SetPosition(inst.Transform:GetWorldPosition())
  // The explosion FX prefab is outside slurtlehole.lua and is not in the ported FX catalog.
};

const OnPreLoad: Lua.OnPreLoad = (inst, data) => {
  WorldSettings_ChildSpawner_PreLoad(
    inst,
    data,
    CONFIG.tuning.SLURTLEHOLE_SPAWN_PERIOD,
    CONFIG.tuning.SLURTLEHOLE_REGEN_PERIOD,
  );
};

function fn(world: SlurtleholeWorld): ReturnType<Lua.fn> {
  const { scheduler } = world;
  const random = world.random ?? Math.random;
  const inst = new SlurtleholeInstance(SLURTLEHOLE_ID, new SpriteState({ name: CONFIG.initialClip, billboard: true }));
  inst.BindScheduler(scheduler);
  inst.AddSoundEmitter();
  inst.AnimState.PlayAnimation(CONFIG.initialClip, CONFIG.loop);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.minimap.SetIcon(CONFIG.minimapIcon);

  addHiveHealth(inst, world, CONFIG.health);

  const spawner = addComponent(inst, 'childspawner', ChildSpawner<SlurtleholeInstance, SlurtleholeChild>, scheduler);
  spawner.SetRegenPeriod(CONFIG.tuning.SLURTLEHOLE_REGEN_PERIOD);
  spawner.SetSpawnPeriod(CONFIG.tuning.SLURTLEHOLE_SPAWN_PERIOD);
  const { min, max } = CONFIG.tuning.SLURTLEHOLE_CHILDREN;
  const maximumChildren: number = max;
  if (maximumChildren === 0) {
    spawner.SetMaxChildren(0);
  } else {
    spawner.SetMaxChildren(min + Math.floor(random() * (max - min + 1)));
  }
  WorldSettings_ChildSpawner_SpawnPeriod(
    inst,
    CONFIG.timers.ChildSpawner_SpawnPeriod.duration,
    CONFIG.timers.ChildSpawner_SpawnPeriod.enabled,
  );
  WorldSettings_ChildSpawner_RegenPeriod(
    inst,
    CONFIG.timers.ChildSpawner_RegenPeriod.duration,
    CONFIG.timers.ChildSpawner_RegenPeriod.enabled,
  );
  if (!CONFIG.tuning.SLURTLEHOLE_ENABLED) {
    spawner.childreninside = 0;
  }
  spawner.StartRegen();
  spawner.childname = CONFIG.childSpawner.child;
  spawner.SetRareChild(CONFIG.childSpawner.rareChild, CONFIG.tuning.SLURTLEHOLE_RARECHILD_CHANCE);

  addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst)).SetChanceLootTable(
    CONFIG.loot.chanceLootTable,
  );
  addComponent(inst, 'combat', Combat).SetOnHit((_owner, attacker, damage) =>
    OnHit(inst, attacker instanceof PrefabInstance ? attacker : undefined, damage),
  );
  inst.ListenForEvent('death', OnKilled);
  world.worldEvents?.on('endquake', () => {
    if (inst.components.childspawner !== undefined) {
      inst.components.childspawner.StartSpawning();
      inst.DoTaskInTime(15, OnPostEndQuake);
    }
  });
  addComponent(inst, 'inspectable', Inspectable);

  const burnable = addComponent(inst, 'burnable', Burnable, scheduler);
  burnable.SetFXLevel(CONFIG.burnable.level);
  burnable.SetBurnTime(CONFIG.burnable.time);
  const [x, y, z] = CONFIG.burnable.fxOffset;
  burnable.AddBurnFX(CONFIG.burnable.fxPrefab, { x, y, z });
  burnable.SetFXSpawner(() => world.fire?.spawn(inst));
  burnable.SetSmokeSpawner(data => world.fire?.spawnSmoke(inst, data));
  burnable.SetOnIgniteFn(() => OnIgniteFn(inst));
  burnable.SetOnExtinguishFn(() => OnExtinguishFn(inst));
  burnable.SetOnBurntFn(undefined);

  const explosive = addComponent(
    inst,
    'explosive',
    Explosive,
    (center, radius) => inst.TheSim.FindEntities(center, radius, [], ['INLIMBO', 'notarget']),
    WORLD_SCALE,
  );
  explosive.SetOnExplodeFn(() => OnExplodeFn(inst));
  explosive.explosivedamage = CONFIG.explosive.explosivedamage;
  explosive.buildingdamage = CONFIG.explosive.buildingdamage;
  explosive.lightonexplode = CONFIG.explosive.lightonexplode;

  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.SetCooldown(CONFIG.hauntable.cooldown);
  // MakeHauntableIgnite's #HAUNTFIX leaves the callback returning false.
  hauntable.SetOnHauntFn(() => false);

  inst.OnEntitySleep = OnEntitySleep;
  inst.OnEntityWake = OnEntityWake;
  inst.OnPreLoad = OnPreLoad;
  inst.OnSave = saveHiveHealth;
  inst.OnLoad = loadHiveHealth;
  return inst;
}

export function slurtleholePrefabs(
  world: SlurtleholeWorld,
): Readonly<Record<typeof SLURTLEHOLE_ID, PrefabEntityDefinition<SlurtleholeInstance>>> {
  return {
    [SLURTLEHOLE_ID]: {
      fn: () => fn(world),
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.archive],
        bank: CONFIG.bank,
      },
      assetOptions: { instancedAnimations: [CONFIG.clips.idle.name, CONFIG.clips.idle_broken.name] },
      physics: { make: MakeObstaclePhysics, radius: CONFIG.physics.radius, height: CONFIG.physics.height },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const slurtleholeRegistration = {
  create: slurtleholePrefabs,
  families: { slurtleholes: definePrefabIds([SLURTLEHOLE_ID], true) },
};
