import { SpriteState } from '@dontstarve-web/display';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { Herd, type HerdMemberEntity } from '../../componets/src/herd';
import type { HerdSpawn } from '../../componets/src/herdmember';
import { addComponent } from './components';
import { PrefabInstance, type PrefabComponents, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { FARM_PLANTS_CONFIG } from './generated/farm_plants.schema';
import { ROCKY_CONFIG } from './generated/rocky.schema';
import { SpringGrowthMod } from './simutil';
import type { RockyInstance } from './rocky';
import { PeriodicSpawner } from '../../componets/src/periodicspawner';
import { luaFunction } from '../../componets/src/luaTrace';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createRenderEffect, untrack, WorldContentKey, type GetWatchWorldContent } from '@dontstarve-web/signals';
import { TheSim } from './TheSim';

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
  /** TheWorld.state.season, and SpawnPrefab for the herd that breeds. */
  getWatchWorldContent: GetWatchWorldContent;
  spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance | undefined;
}

/** A herd prefab: a non-networked transform with the herd component. */
export class HerdInstance extends PrefabInstance {
  declare readonly components: PrefabComponents & { herd: Herd; periodicspawner?: PeriodicSpawner };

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

/**
 * beefaloherd.lua fn: the herd of beefalo. Its mood (the mating season), periodicspawner of babybeefalo and the YOTC
 * carrat are not ported: babybeefalo and mood are not.
 */
function beefaloherd(world: HerdWorld, position: ReadonlyVector3): HerdInstance {
  const inst = new HerdInstance(BEEFALOHERD_ID, world, position);
  const { herd } = inst.components;
  herd.SetMemberTag(inst.hasTag('migratory') ? 'beefalo_migratory' : 'beefalo');
  herd.SetGatherRange(BEEFALOHERD_RANGE);
  herd.SetUpdateRange(20);
  herd.SetOnEmptyFn(() => inst.remove());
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
      const newent = world.spawnPrefab('rocky', inst.getPosition());
      if (newent === undefined) {
        return { spawned: false };
      }
      OnSpawned(inst, newent as RockyInstance);
      return { spawned: true };
    },
    world.random,
    () =>
      TheSim.FindEntities(...inst.getPosition().toArray(), range, undefined, ['INLIMBO'])
        // conventions-allow prefab-id-branch: periodicspawner.lua counts the entities of the prefab it spawns.
        .filter(entity => entity.prefab === 'rocky')
        .map(entity => entity.getPosition()),
  );
  periodicspawner.SetSpawnTestFn(() => CanSpawn(inst));
  periodicspawner.SetDensityInRange(range, ROCKY_TUNING.ROCKYHERD_SPAWNER_DENSITY);
  periodicspawner.Start();
  periodicspawner.SetOnlySpawnOffscreen(true);

  // rockyherd.lua 30-33, 60-61: SeasonalSpawningChanges, now and as the season changes.
  const growthMod = SpringGrowthMod(inst, world.getWatchWorldContent);
  const SeasonalSpawningChanges = () =>
    periodicspawner.SetRandomTimes(growthMod(ROCKY_TUNING.ROCKY_SPAWN_DELAY), ROCKY_TUNING.ROCKY_SPAWN_VAR);
  SeasonalSpawningChanges();
  const season = world.getWatchWorldContent(WorldContentKey.Season, stop => inst.onRemove(stop));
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

/** herdmember's SpawnPrefab(herdprefab) through the world's SpawnPrefab, which makes a herd prefab's HerdInstance. */
export function herdSpawn(
  spawnPrefab: (prefab: string, position: ReadonlyVector3) => PrefabInstance | undefined,
): HerdSpawn {
  return (prefab, position) => {
    const herd = spawnPrefab(prefab, position);
    if (herd !== undefined && !(herd instanceof HerdInstance)) {
      throw new Error(`${prefab} is not a herd prefab`);
    }
    return herd;
  };
}

export type { HerdMemberEntity };
