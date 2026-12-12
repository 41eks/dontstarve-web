import { SpriteState } from '@dontstarve-web/display';
import { ChildSpawner, ChildSpawnerPreLoad, type ChildSpawnerTimerName } from '../../componets/src/childspawner';
import { Combat } from '../../componets/src/combat';
import { Hauntable } from '../../componets/src/hauntable';
import type { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper } from '../../componets/src/lootdropper';
import { PlayerProx } from '../../componets/src/playerprox';
import { WorldSettingsTimer } from '../../componets/src/worldsettingstimer';
import { saveHiveHealth } from './beehive';
import { addComponent, removeComponent } from './components';
import { WASPHIVE_CONFIG as CONFIG } from './generated/wasphive.schema';
import type * as Lua from './generated/wasphive.schema';
import {
  addHiveBurnable,
  addHiveHail,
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
import {
  DefaultBurnFn,
  MakeObstaclePhysics,
  MakeSnowCoveredPristine,
  RemovePhysicsColliders,
} from './standardcomponents';
import { spawnStructureLoot } from './structureLoot';
import { WORLD_SCALE } from './tile';

export const WASPHIVE_ID = 'wasphive' as const;
export const WASPHIVE_ARCHIVES = [CONFIG.archive, `${CONFIG.snow.build}.zip`];
export const WASPHIVE_WASPS = CONFIG.childSpawner.maxChildren;
export const WASPHIVE_HEALTH = CONFIG.health;

export class WasphiveInstance extends PrefabInstance {
  declare readonly components: HiveBody<WasphiveInstance>['components'] & {
    health: Health;
    lootdropper: LootDropper;
    playerprox: PlayerProx<WasphiveInstance, PrefabInstance>;
    combat: Combat;
    inspectable: Inspectable;
    hauntable: Hauntable;
  };
  scrapbook_anim = CONFIG.idleAnimation;
}

const OnIgnite: Lua.OnIgnite = inst => {
  inst.components.childspawner?.ReleaseAllChildren(undefined, CONFIG.childSpawner.emergencyChild);
  OnEntitySleep(inst);
  DefaultBurnFn(inst);
};

const OnKilled: Lua.OnKilled = inst => {
  removeComponent(inst, 'childspawner');
  inst.AnimState.PlayAnimation(CONFIG.clips.cocoon_dead.name, true);
  RemovePhysicsColliders(inst);
  OnEntitySleep(inst);
  inst.SoundEmitter?.PlaySound(CONFIG.sounds.beehive_destroy.event);
  inst.components.lootdropper.DropLoot(inst.position);
};

const onnear: Lua.onnear = (inst, target) => {
  if (!target?.components.skilltreeupdater?.IsActivated(CONFIG.exemptSkill)) {
    inst.components.childspawner?.ReleaseAllChildren(target, CONFIG.childSpawner.emergencyChild);
  }
};

const onhitbyplayer: Lua.onhitbyplayer = (inst, attacker) => {
  inst.components.childspawner?.ReleaseAllChildren(attacker, CONFIG.childSpawner.emergencyChild);
  if (!inst.components.health.IsDead()) {
    inst.SoundEmitter?.PlaySound(CONFIG.sounds.beehive_hit.event);
    inst.AnimState.PlayAnimation(CONFIG.clips.cocoon_small_hit.name, false);
    inst.AnimState.PushAnimation(CONFIG.clips.cocoon_small.name, true);
  }
};

const OnEntityWake: Lua.OnEntityWake = inst => {
  const { event, handle } = CONFIG.sounds.killerbee_hive_LP;
  inst.SoundEmitter?.PlaySound(event, handle);
};

const OnEntitySleep: Lua.OnEntitySleep = inst => {
  inst.SoundEmitter?.KillSound(CONFIG.sounds.killerbee_hive_LP.handle);
};

const OnHaunt: Lua.OnHaunt = inst => {
  if (!inst.components.childspawner?.CanSpawn() || Math.random() > CONFIG.tuning.HAUNT_CHANCE_HALF) {
    return false;
  }
  const target = findHiveHauntTarget(inst, CONFIG.hauntTarget);
  if (target) {
    onhitbyplayer(inst, target, 0);
    return true;
  }
  return false;
};

const OnPreLoad: Lua.OnPreLoad = (_inst, data) => {
  if (data.worldsettingstimer === undefined) {
    const timers = ChildSpawnerPreLoad(
      data.childspawner,
      CONFIG.tuning.WASPHIVE_RELEASE_TIME,
      CONFIG.tuning.WASPHIVE_REGEN_TIME,
    );
    if (timers) {
      data.worldsettingstimer = timers;
    }
  }
};

function fn(world: HiveWorld): ReturnType<Lua.fn> {
  const { scheduler } = world;
  const inst = new WasphiveInstance(
    WASPHIVE_ID,
    new SpriteState({ name: CONFIG.clips.cocoon_small.name, billboard: true }),
  );
  inst.BindScheduler(scheduler);
  inst.AddSoundEmitter();
  inst.AnimState.PlayAnimation(CONFIG.clips.cocoon_small.name, true);
  for (const tag of CONFIG.tags) {
    if (tag !== 'SnowCovered') {
      inst.addTag(tag);
    }
  }
  MakeSnowCoveredPristine(inst);

  addHiveHealth(inst, world, CONFIG.health);
  const spawner = addComponent(inst, 'childspawner', ChildSpawner<WasphiveInstance, HiveChild>, scheduler);
  const child = CONFIG.childSpawner;
  // wasphive.lua writes childspawner.childspawner. SpawnChild reads childname, which defaults to the empty string.
  spawner.childname = '';
  spawner.SetRegenPeriod(child.regenPeriod);
  spawner.SetSpawnPeriod(child.spawnPeriod);
  spawner.SetMaxChildren(child.maxChildren);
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
  addComponent(inst, 'lootdropper', LootDropper, spawnStructureLoot(inst)).SetLoot([...CONFIG.loot]);
  addHiveBurnable(inst, world, CONFIG.burnable).SetOnIgniteFn(() => OnIgnite(inst));

  const playerprox = addComponent(
    inst,
    'playerprox',
    PlayerProx<WasphiveInstance, PrefabInstance>,
    world.getWatchWorldContent,
  );
  const [near, far] = CONFIG.proximity;
  playerprox.SetDist(near * WORLD_SCALE, far * WORLD_SCALE);
  playerprox.SetOnPlayerNear(onnear);
  playerprox.SetPlayerAliveMode(CONFIG.aliveMode);
  playerprox.SetPlayerSearch(radius => inst.TheSim.FindEntities(inst.position, radius, ['player'], ['INLIMBO']));
  addComponent(inst, 'combat', Combat, () => scheduler.now).SetOnHit((_owner, attacker, damage) =>
    onhitbyplayer(inst, attacker instanceof PrefabInstance ? attacker : undefined, damage),
  );
  inst.ListenForEvent('death', OnKilled);

  addHivePropagator(inst, world, CONFIG.propagator);
  addHiveHail(inst, world);
  addComponent(inst, 'inspectable', Inspectable);
  inst.OnEntitySleep = OnEntitySleep;
  inst.OnEntityWake = OnEntityWake;
  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.SetHauntValue(CONFIG.hauntValue);
  hauntable.SetOnHauntFn(() => OnHaunt(inst));
  inst.OnPreLoad = OnPreLoad;
  inst.OnSave = saveHiveHealth;
  return inst;
}

export function wasphivePrefabs(
  world: HiveWorld,
): Readonly<Record<typeof WASPHIVE_ID, PrefabEntityDefinition<WasphiveInstance>>> {
  return {
    [WASPHIVE_ID]: {
      fn: () => fn(world),
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: WASPHIVE_ARCHIVES,
        bank: CONFIG.bank,
        hiddenLayers: [CONFIG.snow.layer],
      },
      assetOptions: { instancedAnimations: [CONFIG.clips.cocoon_small.name, CONFIG.clips.cocoon_dead.name] },
      physics: { make: MakeObstaclePhysics, radius: CONFIG.physics.radius, height: CONFIG.physics.height },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const wasphiveRegistration = {
  create: wasphivePrefabs,
  families: { wasphives: definePrefabIds([WASPHIVE_ID], true) },
};
