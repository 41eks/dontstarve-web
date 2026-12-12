import { SpriteState } from '@dontstarve-web/display';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { Herd, type HerdMemberEntity } from '../../componets/src/herd';
import type { HerdSpawn } from '../../componets/src/herdmember';
import { addComponent } from './components';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { PrefabInstance, type PrefabComponents, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';

export const BEEFALOHERD_ID = 'beefaloherd' as const;
export const LIGHTNINGGOATHERD_ID = 'lightninggoatherd' as const;
export const GRASSGEKKOHERD_ID = 'grassgekkoherd' as const;
export type HerdPrefabId = typeof BEEFALOHERD_ID | typeof LIGHTNINGGOATHERD_ID | typeof GRASSGEKKOHERD_ID;

/** TUNING.BEEFALOHERD_RANGE. */
const BEEFALOHERD_RANGE = 40;
/** TUNING.LIGHTNINGGOATHERD_MAX_SIZE. */
const LIGHTNINGGOATHERD_MAX_SIZE = 6;

export interface HerdWorld {
  scheduler: GameTimeScheduler;
  /** math.random. */
  random?: () => number;
}

/** A herd prefab: a non-networked transform with the herd component. */
export class HerdInstance extends PrefabInstance {
  declare readonly components: PrefabComponents & { herd: Herd };

  constructor(prefab: HerdPrefabId, world: HerdWorld, position: ReadonlyVector3) {
    super(prefab, new SpriteState({ name: '', billboard: false }));
    this.BindScheduler(world.scheduler);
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

/** The Prefabs beefaloherd.lua, lightninggoatherd.lua and grassgekkoherd.lua return: no assets, a transform only. */
export function herdPrefabs(world: HerdWorld): Readonly<Record<HerdPrefabId, PrefabEntityDefinition<HerdInstance>>> {
  const definition = (fn: (world: HerdWorld, position: ReadonlyVector3) => HerdInstance) => ({
    fn: (position: ReadonlyVector3) => fn(world, position),
    targetable: false,
    // Herds run their update task wherever they are, as non-networked entities do.
    alwaysActive: true,
  });
  return {
    [BEEFALOHERD_ID]: definition(beefaloherd),
    [LIGHTNINGGOATHERD_ID]: definition(lightninggoatherd),
    [GRASSGEKKOHERD_ID]: definition(grassgekkoherd),
  };
}

export const herdRegistration = {
  create: herdPrefabs,
  families: { herds: definePrefabIds([BEEFALOHERD_ID, LIGHTNINGGOATHERD_ID, GRASSGEKKOHERD_ID], true) },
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
