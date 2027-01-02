import { SpriteState } from '@dontstarve-web/display';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { Herd, type HerdMemberEntity } from '../../componets/src/herd';
import type { HerdSpawn } from '../../componets/src/herdmember';
import { Mood } from '../../componets/src/mood';
import { addComponent } from './components';
import { PrefabInstance, type PrefabComponents, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { BEEFALO_CONFIG } from './generated/beefalo.schema';
import { FARM_PLANTS_CONFIG } from './generated/farm_plants.schema';
import { ROCKY_CONFIG } from './generated/rocky.schema';
import { SpringGrowthMod } from './simutil';
import type { RockyInstance } from './rocky';
import { PeriodicSpawner } from '../../componets/src/periodicspawner';
import { luaFunction } from '../../componets/src/luaTrace';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createRenderEffect, untrack, WorldContentKey } from '@dontstarve-web/signals';
import { TheSim } from './TheSim';
import { TheWorld } from './TheWorld';
import { SpawnPrefab } from './SpawnPrefab';

export const BEEFALOHERD_ID = 'beefaloherd' as const;
export const LIGHTNINGGOATHERD_ID = 'lightninggoatherd' as const;
export const GRASSGEKKOHERD_ID = 'grassgekkoherd' as const;
export const ROCKYHERD_ID = ROCKY_CONFIG.herdprefab;
/** domesticplantherd.lua: the farm plants' herd. */
export const DOMESTICPLANTHERD_ID = FARM_PLANTS_CONFIG.herdPrefab;
export type HerdPrefabId =
  | typeof DOMESTICPLANTHERD_ID
  | typeof BEEFALOHERD_ID
  | typeof LIGHTNINGGOATHERD_ID
  | typeof GRASSGEKKOHERD_ID
  | typeof ROCKYHERD_ID;

/** TUNING.BEEFALOHERD_RANGE. */
const BEEFALOHERD_RANGE = 40;
/** TUNING.LIGHTNINGGOATHERD_MAX_SIZE. */
const LIGHTNINGGOATHERD_MAX_SIZE = 6;

/** TUNING.DOMESTICPLANTHERD_RANGE. */
const DOMESTICPLANTHERD_RANGE = 40;

export interface HerdWorld {
  /** math.random. */
  random?: () => number;
  /** Seconds from game time `now` to the world's next day boundary, which the beefalo herd's mood counts. */
  secondsUntilNextDay(now: number): number;
}

/** A herd prefab: a non-networked transform with the herd component. */
export class HerdInstance extends PrefabInstance {
  declare readonly components: PrefabComponents & { herd: Herd; mood?: Mood; periodicspawner?: PeriodicSpawner };

  constructor(prefab: HerdPrefabId, world: HerdWorld, position: ReadonlyVector3) {
    super(prefab, new SpriteState({ name: '', billboard: false }));
    this.setPosition(position.x, 0, position.z);
    this.addTag('herd');
    //V2C: Don't use CLASSIFIED because herds use FindEntities on "herd" tag
    this.addTag('NOBLOCK');
    this.addTag('NOCLICK');
    addComponent(this, 'herd', Herd, world.random);
  }
}

// beefaloherd.lua 6-28. Not ported: spawncarrat, of the YOTC event.

// beefaloherd.lua 30-39
const InMood = luaFunction('InMood', (inst: HerdInstance): void => {
  // Not ported (Lua 31-33): inst.components.periodicspawner:SafeStart(); babybeefalo is not ported.
  if (inst.components.herd !== undefined) {
    for (const k of [...inst.components.herd.members.keys()]) {
      k.PushEvent('entermood');
    }
  }
});

// beefaloherd.lua 41-51
const LeaveMood = luaFunction('LeaveMood', (inst: HerdInstance): void => {
  // Not ported (Lua 42-44): inst.components.periodicspawner:Stop(); babybeefalo is not ported.
  if (inst.components.herd !== undefined) {
    for (const k of [...inst.components.herd.members.keys()]) {
      k.PushEvent('leavemood');
    }
  }
  inst.components.mood!.CheckForMoodChange();
});

// beefaloherd.lua 53-57
const AddMember = luaFunction('AddMember', (inst: HerdInstance, member: HerdMemberEntity): void => {
  if (inst.components.mood !== undefined) {
    member.PushEvent(inst.components.mood.IsInMood() ? 'entermood' : 'leavemood');
  }
});

// Not ported (beefaloherd.lua 59-96): SpawnableParent, CanSpawn and OnSpawned, of the periodicspawner of babybeefalo.

// beefaloherd.lua 98-100
const OnInit = luaFunction('OnInit', (inst: HerdInstance): void => {
  inst.components.mood!.ValidateMood();
});

/** beefaloherd.lua fn: the herd of beefalo, in the mood for the mating season. */
function beefaloherd(world: HerdWorld, position: ReadonlyVector3): HerdInstance {
  const inst = new HerdInstance(BEEFALOHERD_ID, world, position);
  const { herd } = inst.components;
  herd.SetMemberTag(inst.hasTag('migratory') ? 'beefalo_migratory' : 'beefalo');
  herd.SetGatherRange(BEEFALOHERD_RANGE);
  herd.SetUpdateRange(20);
  herd.SetOnEmptyFn(() => inst.remove());
  herd.SetAddMemberFn((_, member) => AddMember(inst, member));

  const { length, wait, enabled } = BEEFALO_CONFIG.matingSeason;
  const mood = addComponent(inst, 'mood', Mood, { secondsUntilNextDay: now => world.secondsUntilNextDay(now) });
  // TUNING.BEEFALO_MATING_ALWAYS is false.
  mood.SetMoodTimeInDays(length, wait, false, length, wait, enabled);
  mood.SetMoodSeason('spring');
  mood.SetInMoodFn(() => InMood(inst));
  mood.SetLeaveMoodFn(() => LeaveMood(inst));
  mood.CheckForMoodChange();
  inst.DoTaskInTime(0, () => OnInit(inst));

  // Not ported (Lua 132-142): the periodicspawner of babybeefalo, and the YOTC carrat.
  return inst;
}

/** lightninggoatherd.lua fn. Its periodicspawner of lightninggoats in the mating season is not ported. */
function lightninggoatherd(world: HerdWorld, position: ReadonlyVector3): HerdInstance {
  const inst = new HerdInstance(LIGHTNINGGOATHERD_ID, world, position);
  const { herd } = inst.components;
  herd.SetMemberTag('lightninggoat');
  herd.SetMaxSize(LIGHTNINGGOATHERD_MAX_SIZE);
  herd.SetGatherRange(40);
  herd.SetUpdateRange(20);
  herd.SetOnEmptyFn(() => inst.remove());
  herd.nomerging = true;
  return inst;
}

/** grassgekkoherd.lua fn: its periodicspawner is commented out in the source. */
function grassgekkoherd(world: HerdWorld, position: ReadonlyVector3): HerdInstance {
  const inst = new HerdInstance(GRASSGEKKOHERD_ID, world, position);
  const { herd } = inst.components;
  herd.SetMemberTag('grassgekko');
  herd.SetGatherRange(40);
  herd.SetUpdateRange(20);
  herd.SetOnEmptyFn(() => inst.remove());
  return inst;
}

const ROCKY_CANT = ['shadowthrall_parasite_hosted'];
const { tuning: ROCKY_TUNING } = ROCKY_CONFIG;

// rockyherd.lua 8-17
const CanSpawn = luaFunction('CanSpawn', (inst: HerdInstance): boolean => {
  // Note that there are other conditions inside periodic spawner governing this as well.

  if (inst.components.herd === undefined || inst.components.herd.IsFull()) {
    return false;
  }

  const { x, y, z } = inst.getPosition();
  return (
    TheSim.FindEntities(x, y, z, dstUnitsToWorld(ROCKY_TUNING.ROCKYHERD_RANGE), ['herdmember', 'rocky'], ROCKY_CANT)
      .length < ROCKY_TUNING.ROCKYHERD_MAX_IN_RANGE
  );
});

// rockyherd.lua 19-24
const OnSpawned = luaFunction('OnSpawned', (inst: HerdInstance, newent: RockyInstance): void => {
  if (inst.components.herd !== undefined) {
    inst.components.herd.AddMember(newent);
    newent.components.scaler.SetScale(ROCKY_TUNING.ROCKY_MIN_SCALE);
  }
});

/** rockyherd.lua fn: the herd of rockies, which breeds one offscreen every ROCKY_SPAWN_DELAY. */
function rockyherd(world: HerdWorld, position: ReadonlyVector3): HerdInstance {
  const inst = new HerdInstance(ROCKYHERD_ID, world, position);
  const { herd } = inst.components;
  herd.SetMemberTag('rocky');
  herd.SetGatherRange(ROCKY_TUNING.ROCKYHERD_RANGE);
  herd.SetUpdateRange(20);
  herd.SetOnEmptyFn(() => inst.remove());
  herd.SetMaxSize(6);

  const range = dstUnitsToWorld(ROCKY_TUNING.ROCKYHERD_SPAWNER_RANGE);
  const periodicspawner = addComponent(
    inst,
    'periodicspawner',
    PeriodicSpawner,
    () => {
      const newent = SpawnPrefab('rocky', inst.getPosition());
      if (newent === undefined) {
        return { spawned: false };
      }
      OnSpawned(inst, newent as RockyInstance);
      return { spawned: true };
    },
    world.random,
  );
  periodicspawner.prefab = 'rocky';
  periodicspawner.SetSpawnTestFn(() => CanSpawn(inst));
  periodicspawner.SetDensityInRange(range, ROCKY_TUNING.ROCKYHERD_SPAWNER_DENSITY);
  periodicspawner.Start();
  periodicspawner.SetOnlySpawnOffscreen(true);

  // rockyherd.lua 30-33, 60-61: SeasonalSpawningChanges, now and as the season changes.
  const growthMod = SpringGrowthMod(inst);
  const SeasonalSpawningChanges = () =>
    periodicspawner.SetRandomTimes(growthMod(ROCKY_TUNING.ROCKY_SPAWN_DELAY), ROCKY_TUNING.ROCKY_SPAWN_VAR);
  SeasonalSpawningChanges();
  const season = TheWorld.state.watch(WorldContentKey.Season, stop => inst.onRemove(stop));
  let last = season.value.season;
  inst.onRemove(
    createRenderEffect(() => {
      const { season: current } = season.get();
      if (current !== last) {
        last = current;
        untrack(SeasonalSpawningChanges);
      }
    }),
  );
  return inst;
}

/**
 * domesticplantherd.lua fn: the farm plants, by lunarplant_target. Not ported: RegisterWithWorld's plantherdspawned event
 * (Lua 10-12), which only the lunar thrall spawner listens to; OnInit (Lua 6-8) is never called in the source.
 */
function domesticplantherd(world: HerdWorld, position: ReadonlyVector3): HerdInstance {
  const inst = new HerdInstance(DOMESTICPLANTHERD_ID, world, position);
  const { herd } = inst.components;
  herd.SetGatherRange(DOMESTICPLANTHERD_RANGE);
  herd.SetUpdateRange(20);
  herd.SetOnEmptyFn(() => inst.remove());
  herd.SetMemberTag('lunarplant_target');
  herd.SetMaxSize(36);
  return inst;
}

/** The Prefabs domesticplantherd.lua, beefaloherd.lua, lightninggoatherd.lua, grassgekkoherd.lua and rockyherd.lua return: no assets, a transform only. */
export function herdPrefabs(world: HerdWorld): Readonly<Record<HerdPrefabId, PrefabEntityDefinition<HerdInstance>>> {
  const definition = (fn: (world: HerdWorld, position: ReadonlyVector3) => HerdInstance) => ({
    fn: (position: ReadonlyVector3) => fn(world, position),
    targetable: false,
    // Herds run their update task wherever they are, as non-networked entities do.
    alwaysActive: true,
  });
  return {
    [DOMESTICPLANTHERD_ID]: definition(domesticplantherd),
    [BEEFALOHERD_ID]: definition(beefaloherd),
    [LIGHTNINGGOATHERD_ID]: definition(lightninggoatherd),
    [GRASSGEKKOHERD_ID]: definition(grassgekkoherd),
    // Its tasks run on the scheduler asleep or not, and its spawner asks IsAsleep, so its tile puts it to sleep.
    [ROCKYHERD_ID]: { ...definition(rockyherd), alwaysActive: false },
  };
}

export const herdRegistration = {
  create: herdPrefabs,
  families: {
    herds: definePrefabIds(
      [DOMESTICPLANTHERD_ID, BEEFALOHERD_ID, LIGHTNINGGOATHERD_ID, GRASSGEKKOHERD_ID, ROCKYHERD_ID],
      true,
    ),
  },
};

/** herdmember's SpawnPrefab(herdprefab), which makes a herd prefab's HerdInstance. */
export const herdSpawn: HerdSpawn = (prefab, position) => {
  const herd = SpawnPrefab(prefab, position);
  if (herd !== undefined && !(herd instanceof HerdInstance)) {
    throw new Error(`${prefab} is not a herd prefab`);
  }
  return herd;
};

export type { HerdMemberEntity };
