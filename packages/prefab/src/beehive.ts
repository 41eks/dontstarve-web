import { SpriteState } from '@dontstarve-web/display';
import {
  createRenderEffect,
  untrack,
  WorldContentKey,
  type ReadonlySignal,
  type SeasonState,
} from '@dontstarve-web/signals';
import { ChildSpawner, ChildSpawnerPreLoad, type ChildSpawnerTimerName } from '../../componets/src/childspawner';
import { Combat } from '../../componets/src/combat';
import type { Freezable } from '../../componets/src/freezable';
import { Hauntable } from '../../componets/src/hauntable';
import type { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { WorldSettingsTimer } from '../../componets/src/worldsettingstimer';
import { addComponent, removeComponent } from './components';
import { BEEHIVE_CONFIG as CONFIG } from './generated/beehive.schema';
import type * as Lua from './generated/beehive.schema';
import {
  addHiveBurnable,
  addHiveHealth,
  addHivePropagator,
  configureHiveRelease,
  findHiveHauntTarget,
  type HiveBody,
  type HiveChild,
  type HiveWorld,
} from './hive';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { type EntityPersistData, structureHealth } from './saveRecord';
import {
  DefaultBurnFn,
  MakeMediumFreezableCharacter,
  MakeObstaclePhysics,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  RemovePhysicsColliders,
  SetLunarHailBuildupAmountSmall,
} from './standardcomponents';
import { spawnStructureLoot } from './structureLoot';
import type { WorldPhase } from '@dontstarve-web/signals';

export type { HiveWorld } from './hive';
export const BEEHIVE_ID = 'beehive' as const;
export const BEEHIVE_ARCHIVES = [CONFIG.archive, `${CONFIG.snow.build}.zip`, `${CONFIG.frozen.build}.zip`];
export const BEEHIVE_MAX_BEES = Math.ceil(CONFIG.childSpawner.maxChildren * CONFIG.tuning.SPRING_COMBAT_MOD);
export const BEEHIVE_HEALTH = CONFIG.health;

export class BeehiveInstance extends PrefabInstance {
  declare readonly components: HiveBody<BeehiveInstance>['components'] & {
    health: Health;
    lootdropper: LootDropper;
    freezable: Freezable;
    combat: Combat;
    hauntable: Hauntable;
    inspectable: Inspectable;
  };
  scrapbook_anim = CONFIG.idleAnimation;
  declare season?: ReadonlySignal<SeasonState>;
  declare cycle?: ReadonlySignal<WorldPhase>;
}

/** Preserve the structure record's health shape for the hive family. */
export function saveHiveHealth(
  inst: PrefabInstance & { components: { health: Health } },
  data: EntityPersistData,
): void {
  const { health } = inst.components;
  data.health = { current: health.currenthealth, maximum: health.maxhealth };
}

export function loadHiveHealth(
  inst: PrefabInstance & { components: { health: Health } },
  data: EntityPersistData,
): void {
  const saved = structureHealth(data);
  if (saved) {
    inst.components.health.OnLoad({ health: saved.current, maxhealth: saved.maximum });
  }
}

const OnEntityWake: Lua.OnEntityWake = inst => {
  const { event, handle } = CONFIG.sounds.bee_hive_LP;
  inst.SoundEmitter?.PlaySound(event, handle);
};

const OnEntitySleep: Lua.OnEntitySleep = inst => {
  inst.SoundEmitter?.KillSound(CONFIG.sounds.bee_hive_LP.handle);
};

const StartSpawning: Lua.StartSpawning = inst => {
  if (inst.season?.value.season !== 'winter' && !inst.components.freezable.IsFrozen()) {
    inst.components.childspawner?.StartSpawning();
  }
};

const StopSpawning: Lua.StopSpawning = inst => {
  inst.components.childspawner?.StopSpawning();
};

const OnIsDay: Lua.OnIsDay = (inst, isday) => {
  if (isday) {
    StartSpawning(inst);
  } else {
    StopSpawning(inst);
  }
};

const OnIgnite: Lua.OnIgnite = inst => {
  inst.components.childspawner?.ReleaseAllChildren();
  OnEntitySleep(inst);
  DefaultBurnFn(inst);
};

const OnFreeze: Lua.OnFreeze = inst => {
  inst.SoundEmitter?.PlaySound(CONFIG.sounds.freezecreature.event);
  inst.AnimState.PlayAnimation(CONFIG.clips.frozen.name, true);
  const { symbol, build, source } = CONFIG.frozen;
  inst.sprite.setSymbolOverride(symbol, `${build}.zip`, source);
  StopSpawning(inst);
};

const OnThaw: Lua.OnThaw = inst => {
  inst.AnimState.PlayAnimation(CONFIG.clips.frozen_loop_pst.name, true);
  const { event, handle } = CONFIG.sounds.freezethaw;
  inst.SoundEmitter?.PlaySound(event, handle);
  const { symbol, build, source } = CONFIG.frozen;
  inst.sprite.setSymbolOverride(symbol, `${build}.zip`, source);
};

const OnUnFreeze: Lua.OnUnFreeze = inst => {
  inst.AnimState.PlayAnimation(CONFIG.clips.cocoon_small.name, true);
  inst.SoundEmitter?.KillSound(CONFIG.sounds.freezethaw.handle);
  inst.sprite.setSymbolOverride(CONFIG.frozen.symbol);
  StartSpawning(inst);
};

const OnKilled: Lua.OnKilled = inst => {
  removeComponent(inst, 'childspawner');
  inst.AnimState.PlayAnimation(CONFIG.clips.cocoon_dead.name, true);
  RemovePhysicsColliders(inst);
  OnEntitySleep(inst);
  inst.SoundEmitter?.PlaySound(CONFIG.sounds.beehive_destroy.event);
  inst.components.lootdropper.DropLoot(inst.position);
};

const OnHit: Lua.OnHit = (inst, attacker) => {
  inst.components.childspawner?.ReleaseAllChildren(attacker, 'killerbee');
  if (!inst.components.health.IsDead()) {
    inst.SoundEmitter?.PlaySound(CONFIG.sounds.beehive_hit.event);
    inst.AnimState.PlayAnimation(CONFIG.clips.cocoon_small_hit.name, false);
    inst.AnimState.PushAnimation(CONFIG.clips.cocoon_small.name, true);
  }
};

const SeasonalSpawnChanges: Lua.SeasonalSpawnChanges = (inst, season) => {
  const childspawner = inst.components.childspawner;
  if (!childspawner) {
    return;
  }
  const spring = season === 'spring';
  const rate = spring ? CONFIG.tuning.SPRING_COMBAT_MOD : 1;
  childspawner.SetRegenPeriod(CONFIG.childSpawner.regenPeriod / rate);
  childspawner.SetSpawnPeriod(CONFIG.childSpawner.spawnPeriod / rate);
  childspawner.SetMaxChildren(spring ? BEEHIVE_MAX_BEES : CONFIG.childSpawner.maxChildren);
};

const OnHaunt: Lua.OnHaunt = inst => {
  if (!inst.components.childspawner?.CanSpawn() || Math.random() > CONFIG.tuning.HAUNT_CHANCE_HALF) {
    return false;
  }
  const target = findHiveHauntTarget(inst, CONFIG.hauntTarget);
  if (target) {
    OnHit(inst, target, 0);
    return true;
  }
  return false;
};

const OnInit: Lua.OnInit = inst => {
  const { cycle } = inst;
  let wasDay = cycle?.value === 'day';
  if (cycle) {
    inst.onRemove(
      createRenderEffect(() => {
        const isDay = cycle.get() === 'day';
        if (isDay !== wasDay) {
          wasDay = isDay;
          untrack(() => OnIsDay(inst, isDay));
        }
      }),
    );
  }
  OnIsDay(inst, wasDay);
};

const OnPreLoad: Lua.OnPreLoad = (_inst, data) => {
  if (data.worldsettingstimer === undefined) {
    const timers = ChildSpawnerPreLoad(
      data.childspawner,
      CONFIG.tuning.BEEHIVE_RELEASE_TIME,
      CONFIG.tuning.BEEHIVE_REGEN_TIME,
    );
    if (timers) {
      data.worldsettingstimer = timers;
    }
  }
};

function fn(world: HiveWorld): ReturnType<Lua.fn> {
  const { scheduler } = world;
  const inst = new BeehiveInstance(
    BEEHIVE_ID,
    new SpriteState({ name: CONFIG.clips.cocoon_small.name, billboard: true }),
  );
  inst.BindWorld({
    scheduler,
    getWatchWorldContent: world.getWatchWorldContent,
    fx: world.fx,
    fire: world.fire,
    spawnGroundItem: world.spawnGroundItem,
  });
  inst.AddSoundEmitter();
  inst.AnimState.PlayAnimation(CONFIG.clips.cocoon_small.name, true);
  for (const tag of CONFIG.tags) {
    if (tag !== 'SnowCovered') {
      inst.addTag(tag);
    }
  }
  MakeSnowCoveredPristine(inst);

  addHiveHealth(inst, world, CONFIG.health);
  const spawner = addComponent(inst, 'childspawner', ChildSpawner<BeehiveInstance, HiveChild>, scheduler);
  const child = CONFIG.childSpawner;
  spawner.childname = child.child;
  inst.season = world.getWatchWorldContent?.(WorldContentKey.Season, stop => inst.onRemove(stop));
  let season = inst.season?.value.season;
  SeasonalSpawnChanges(inst, season);
  if (inst.season) {
    const watch = inst.season;
    inst.onRemove(
      createRenderEffect(() => {
        const next = watch.get().season;
        if (next !== season) {
          season = next;
          untrack(() => SeasonalSpawnChanges(inst, next));
        }
      }),
    );
  }
  spawner.emergencychildname = child.emergencyChild;
  spawner.emergencychildrenperplayer = child.emergencyPerPlayer;
  spawner.canemergencyspawn = child.emergencyEnabled;
  spawner.SetMaxEmergencyChildren(child.maxEmergencyChildren);
  spawner.SetEmergencyRadius(child.emergencyRadius);
  configureHiveRelease(inst, spawner, world);
  spawner.UseExternalTimers(
    addComponent(inst, 'worldsettingstimer', WorldSettingsTimer<ChildSpawnerTimerName>, scheduler),
    CONFIG.timers.ChildSpawner_SpawnPeriod,
    CONFIG.timers.ChildSpawner_RegenPeriod,
  );
  if (!child.emergencyEnabled) {
    spawner.childreninside = 0;
  }
  inst.cycle = world.getWatchWorldContent?.(WorldContentKey.Cycle, stop => inst.onRemove(stop));
  inst.DoTaskInTime(0, OnInit);

  addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst)).SetLoot([...CONFIG.loot]);
  addHiveBurnable(inst, world, CONFIG.burnable).SetOnIgniteFn(() => OnIgnite(inst));
  MakeMediumFreezableCharacter(inst);
  inst.ListenForEvent('freeze', OnFreeze);
  inst.ListenForEvent('onthaw', OnThaw);
  inst.ListenForEvent('unfreeze', OnUnFreeze);
  addComponent(inst, 'combat', Combat).SetOnHit((_owner, attacker, damage) =>
    OnHit(inst, attacker instanceof PrefabInstance ? attacker : undefined, damage),
  );
  inst.ListenForEvent('death', OnKilled);
  addHivePropagator(inst, world, CONFIG.propagator);
  MakeSnowCovered(inst);
  SetLunarHailBuildupAmountSmall(inst);

  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.SetHauntValue(CONFIG.hauntValue);
  hauntable.SetOnHauntFn(() => OnHaunt(inst));
  inst.OnPreLoad = OnPreLoad;
  addComponent(inst, 'inspectable', Inspectable);
  inst.OnEntitySleep = OnEntitySleep;
  inst.OnEntityWake = OnEntityWake;
  inst.OnSave = saveHiveHealth;
  return inst;
}

export function beehivePrefabs(
  world: HiveWorld,
): Readonly<Record<typeof BEEHIVE_ID, PrefabEntityDefinition<BeehiveInstance>>> {
  return {
    [BEEHIVE_ID]: {
      fn: () => fn(world),
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: BEEHIVE_ARCHIVES,
        bank: CONFIG.bank,
        hiddenLayers: [CONFIG.snow.layer],
      },
      assetOptions: {
        instancedAnimations: [
          CONFIG.clips.cocoon_small.name,
          CONFIG.clips.cocoon_dead.name,
          CONFIG.clips.frozen.name,
          CONFIG.clips.frozen_loop_pst.name,
        ],
      },
      physics: { make: MakeObstaclePhysics, radius: CONFIG.physics.radius, height: CONFIG.physics.height },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const beehiveRegistration = {
  create: beehivePrefabs,
  families: { beehives: definePrefabIds([BEEHIVE_ID], true) },
};
