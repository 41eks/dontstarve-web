import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { FindEntity } from '../../behaviours/src/simutil';
import { ChildSpawner } from '../../componets/src/childspawner';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { Hauntable } from '../../componets/src/hauntable';
import type { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { loadHiveHealth, saveHiveHealth } from './beehive';
import { addComponent } from './components';
import { HOUNDMOUND_CONFIG as CONFIG } from './generated/houndmound.schema';
import type * as Lua from './generated/houndmound.schema';
import { addHiveHealth, configureHiveRelease, type HiveBody, type HiveChildSpawner } from './hive';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import {
  MakeObstaclePhysics,
  MakeSnowCovered,
  MakeSnowCoveredPristine,
  RemovePhysicsColliders,
} from './standardcomponents';
import { TheWorld } from './TheWorld';
import { LuaMath } from './util';
import { WatchWorldState } from './watchWorldState';
import {
  WorldSettings_ChildSpawner_PreLoad,
  WorldSettings_ChildSpawner_RegenPeriod,
  WorldSettings_ChildSpawner_SpawnPeriod,
} from './worldsettingsutil';

// prefabs/houndmound.lua: the den hounds come from, and go back to at night.

export const HOUNDMOUND_ID = CONFIG.prefab;
export const HOUNDMOUND_ARCHIVES = [CONFIG.archive, `${CONFIG.snow.build}.zip`];
export const HOUNDMOUND_HEALTH = CONFIG.health;

const { tuning: TUNING } = CONFIG;

// Lua 19-28
SetSharedLootTable(CONFIG.loot.chanceLootTable, [
  ['houndstooth', 1],
  ['houndstooth', 1],
  ['houndstooth', 1],
  ['boneshard', 1],
  ['boneshard', 1],
  ['redgem', 0.01],
  ['bluegem', 0.01],
]);

export class HoundmoundInstance extends PrefabInstance {
  declare readonly components: HiveBody<HoundmoundInstance>['components'] & {
    childspawner: HiveChildSpawner<HoundmoundInstance>;
    health: Health;
    lootdropper: LootDropper;
    combat: Combat;
    hauntable: Hauntable;
    inspectable: Inspectable;
  };
}

// Lua 30-40
const GetSpecialHoundChance: Lua.GetSpecialHoundChance = () => {
  const day = TheWorld.state.cycles.value;
  let chance = 0;
  for (const v of TUNING.HOUND_SPECIAL_CHANCE) {
    if (day <= v.minday) {
      return chance;
    }
    chance = v.chance;
  }
  return chance;
};

// Lua 42-53. TryLuckRoll is the plain chance: the project has no luck stat.
const SpawnGuardHound: Lua.SpawnGuardHound = (inst, attacker) => {
  const do_seasonal_spawn = Math.random() <= GetSpecialHoundChance();
  const prefab =
    (!do_seasonal_spawn && 'hound') ||
    ((TheWorld.state.iswinter.value || TheWorld.state.isspring.value) && 'icehound') ||
    'firehound';
  const defender = inst.components.childspawner.SpawnChild(attacker, prefab) as unknown as PrefabInstance | undefined;
  if (defender !== undefined && attacker !== undefined && defender.components.combat !== undefined) {
    defender.components.combat.SetTarget(attacker as CombatInst);
    defender.components.combat.BlankOutAttacks(1.5 + Math.random() * 2);
  }
};

// Not ported (Lua 55-62): SpawnGuards, which nothing calls.
// const SpawnGuards: Lua.SpawnGuards = inst => {
//   if (!inst.components.health.IsDead() && inst.components.childspawner !== undefined) {
//     const num_to_release = Math.min(3, inst.components.childspawner.childreninside);
//     for (let k = 1; k <= num_to_release; k++) {
//       SpawnGuardHound(inst, undefined);
//     }
//   }
// };

// Lua 64-73
const SpawnAllGuards: Lua.SpawnAllGuards = (inst, attacker) => {
  if (!inst.components.health.IsDead() && inst.components.childspawner !== undefined) {
    inst.AnimState.PlayAnimation(CONFIG.clips.hit.name);
    inst.AnimState.PushAnimation(CONFIG.clips.idle.name, false);
    const num_to_release = inst.components.childspawner.childreninside;
    for (let k = 1; k <= num_to_release; k++) {
      SpawnGuardHound(inst, attacker);
    }
  }
};

// Lua 75-85
const OnKilled: Lua.OnKilled = inst => {
  if (inst.components.childspawner !== undefined) {
    inst.components.childspawner.ReleaseAllChildren();
  }
  RemovePhysicsColliders(inst);

  inst.AnimState.PlayAnimation(CONFIG.clips.death.name, false);
  inst.SoundEmitter!.KillSound(CONFIG.sounds.mound_LP.handle);
  inst.components.lootdropper.DropLoot(inst.getPosition());
};

// Lua 87-99: SEASON_PREFABS and SEASON_CHANCE are CONFIG.rareChild's winter and summer.
const OnSeasonChange: Lua.OnSeasonChange = (inst, season) => {
  const rare = CONFIG.rareChild[season];
  if (!('prefab' in rare)) {
    inst.components.childspawner.SetRareChild(inst.components.childspawner.rarechild, 0);
    return;
  }
  inst.components.childspawner.SetRareChild(rare.prefab, rare.chance);
};

// Lua 104-126
const OnHaunt: Lua.OnHaunt = inst => {
  if (
    inst.components.childspawner === undefined ||
    !inst.components.childspawner.CanSpawn() ||
    Math.random() > TUNING.HAUNT_CHANCE_HALF
  ) {
    return false;
  }

  const target = FindEntity(
    inst as never,
    dstUnitsToWorld(CONFIG.hauntTarget.radius),
    guy => inst.components.combat.CanTarget(guy as unknown as CombatInst),
    CONFIG.hauntTarget.must,
    CONFIG.hauntTarget.cant,
  );

  if (target !== undefined) {
    SpawnAllGuards(inst, target as unknown as PrefabInstance);
    return true;
  }
  return false;
};

// Lua 128-131
const OnEntityWake: Lua.OnEntityWake = inst => {
  inst.components.childspawner.StartSpawning();
  inst.SoundEmitter!.PlaySound(CONFIG.sounds.mound_LP.event, CONFIG.sounds.mound_LP.handle);
};

// Lua 133-135
const OnEntitySleep: Lua.OnEntitySleep = inst => {
  inst.SoundEmitter!.KillSound(CONFIG.sounds.mound_LP.handle);
};

// Lua 137-139
const OnPreLoad: Lua.OnPreLoad = (inst, data) => {
  WorldSettings_ChildSpawner_PreLoad(inst, data, TUNING.HOUNDMOUND_RELEASE_TIME, TUNING.HOUNDMOUND_REGEN_TIME);
};

// Lua 141-211
const fn: Lua.fn = () => {
  const inst = new HoundmoundInstance(HOUNDMOUND_ID, new SpriteState({ name: CONFIG.initialClip, billboard: true }));
  inst.AddSoundEmitter();

  inst.minimap.SetIcon(CONFIG.minimapIcon);

  inst.AnimState.PlayAnimation(CONFIG.initialClip, CONFIG.loop);

  for (const tag of CONFIG.tags) {
    if (tag !== 'SnowCovered') {
      inst.addTag(tag);
    }
  }

  MakeSnowCoveredPristine(inst);

  addHiveHealth(inst, CONFIG.health);
  inst.ListenForEvent('death', OnKilled);

  const childspawner = addComponent(
    inst,
    'childspawner',
    ChildSpawner,
  ) as HoundmoundInstance['components']['childspawner'];
  childspawner.childname = CONFIG.childSpawner.child;
  configureHiveRelease(inst, childspawner, CONFIG.physics.radius);
  childspawner.SetRegenPeriod(CONFIG.childSpawner.regenPeriod);
  childspawner.SetSpawnPeriod(CONFIG.childSpawner.spawnPeriod);
  childspawner.SetMaxChildren(LuaMath.random(TUNING.HOUNDMOUND_HOUNDS_MIN, TUNING.HOUNDMOUND_HOUNDS_MAX));

  // Lua 182-183 swap the two periods.
  const { ChildSpawner_SpawnPeriod: spawn, ChildSpawner_RegenPeriod: regen } = CONFIG.timers;
  WorldSettings_ChildSpawner_SpawnPeriod(inst, spawn.duration, spawn.enabled);
  WorldSettings_ChildSpawner_RegenPeriod(inst, regen.duration, regen.enabled);
  if (!TUNING.HOUNDMOUND_ENABLED) {
    childspawner.childreninside = 0;
  }

  WatchWorldState(inst, TheWorld.state.season, season => OnSeasonChange(inst, season));
  OnSeasonChange(inst, TheWorld.state.season.value);

  addComponent(inst, 'lootdropper', LootDropper).SetChanceLootTable(CONFIG.loot.chanceLootTable);

  addComponent(inst, 'combat', Combat).SetOnHit((_inst, attacker) =>
    SpawnAllGuards(inst, attacker instanceof PrefabInstance ? attacker : undefined),
  );

  const hauntable = addComponent(inst, 'hauntable', Hauntable);
  hauntable.SetHauntValue(CONFIG.hauntValue);
  hauntable.SetOnHauntFn(() => OnHaunt(inst));

  addComponent(inst, 'inspectable', Inspectable);
  inst.OnEntitySleep = OnEntitySleep;
  inst.OnEntityWake = OnEntityWake;
  MakeSnowCovered(inst);

  inst.OnPreLoad = OnPreLoad;
  inst.OnSave = saveHiveHealth;
  inst.OnLoad = loadHiveHealth;

  return inst;
};

export function houndmoundPrefabs(): Readonly<
  Record<typeof HOUNDMOUND_ID, PrefabEntityDefinition<HoundmoundInstance>>
> {
  return {
    [HOUNDMOUND_ID]: {
      fn: () => fn(),
      assets: {
        animationArchive: CONFIG.archive,
        buildArchives: HOUNDMOUND_ARCHIVES,
        bank: CONFIG.bank,
        hiddenLayers: [CONFIG.snow.layer],
      },
      assetOptions: { instancedAnimations: [CONFIG.clips.idle.name] },
      physics: { make: MakeObstaclePhysics, radius: CONFIG.physics.radius, height: CONFIG.physics.height },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const houndmoundRegistration = {
  create: houndmoundPrefabs,
  families: { houndmounds: definePrefabIds([HOUNDMOUND_ID], true) },
};
