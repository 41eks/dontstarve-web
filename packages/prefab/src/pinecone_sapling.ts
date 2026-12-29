import { SpriteState } from '@dontstarve-web/display';
import type { ItemEntity } from '@dontstarve-web/inventory';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { Deployable } from '../../componets/src/deployable';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import { Hauntable } from '../../componets/src/hauntable';
import { LootDropper } from '../../componets/src/lootdropper';
import { Waxable } from '../../componets/src/oceantreeSignatures';
import { Timer } from '../../componets/src/timer';
import { Workable } from '../../componets/src/workable';
import { addComponent } from './components';
import type { EvergreenInstance } from './evergreens';
import {
  PINECONE_SAPLING_CONFIG as CONFIG,
  type digup as DigUp,
  type fn as Fn,
  type growtree as GrowTree,
  type ontimerdone as OnTimerDone,
  type startgrowing as StartGrowing,
  type stopgrowing as StopGrowing,
} from './generated/pinecone_sapling.schema';
import { LEIF_CONFIG } from './generated/leif.schema';
import type { LeifInstance } from './leif';
import type { SpawnGroundItem } from './groundPrefab';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { EntityPersistData } from './saveRecord';
import { DefaultBurnFn, DefaultBurntFn, DefaultExtinguishFn, WORLD_SCALE } from './standardcomponents';
import { CanMouseThroughWithoutActions } from './mouseThrough';
import { BurnableBinding, type FireFxHost } from './treeFire';
import { TheSim } from './TheSim';

const clip = CONFIG.clips[CONFIG.initialClip].name;
export const PINECONE_SAPLING_ARCHIVES = [CONFIG.archive] as const;
export const PINECONE_SAPLING_GROWTH = CONFIG.growth;

export interface PineconeSaplingWorld {
  fire: FireFxHost;
  spawnPrefab(prefab: typeof CONFIG.growPrefab, position: ReadonlyVector3): EvergreenInstance | undefined;
  spawnGroundItem: SpawnGroundItem;
  dropLoot(items: readonly { itemId: string; count: number }[], position: ReadonlyVector3): void;
  isOcean(position: ReadonlyVector3): boolean;
}

export class PineconeSaplingInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    timer: Timer;
    lootdropper: LootDropper;
    waxable: Waxable;
  };
  declare StartGrowing: () => void;
  readonly world: PineconeSaplingWorld;

  constructor(world: PineconeSaplingWorld) {
    super(CONFIG.prefab, new SpriteState({ name: clip, billboard: true }));
    this.world = world;
  }
}

const growtree: GrowTree = inst => {
  const tree = inst.world.spawnPrefab(CONFIG.growPrefab, inst.position);
  if (tree) {
    tree.growfromseed();
    inst.remove();
  }
};

const stopgrowing: StopGrowing = inst => {
  inst.components.timer.StopTimer(CONFIG.growth.timer);
};

const startgrowing: StartGrowing = inst => {
  const { timer, base, random } = CONFIG.growth;
  if (!inst.components.timer.TimerExists(timer)) {
    inst.components.timer.StartTimer(timer, base + (Math.random() * 2 - 1) * random);
  }
};

const ontimerdone: OnTimerDone = (inst, data) => {
  if (data.name === CONFIG.growth.timer) {
    growtree(inst);
  }
};

const digup: DigUp = inst => {
  inst.components.lootdropper.DropLoot();
  inst.remove();
};

function onsave(_inst: PineconeSaplingInstance, data: EntityPersistData): void {
  data.saplingTimer = data.timer ?? { timers: {} };
  delete data.timer;
}

function onload(inst: PineconeSaplingInstance, data: EntityPersistData): void {
  inst.components.timer.OnLoad(data.saplingTimer);
}

const LEIF_TAGS = ['leif'];
/** pinecone.lua 17-39: tell any nearby leifs to chill out. TryLuckRoll is the plain chance: there is no luck stat. */
function chillLeifs(sapling: PineconeSaplingInstance): void {
  const { tuning } = LEIF_CONFIG;
  const pt = sapling.position;
  const ents = TheSim.FindEntities(pt.x, pt.y, pt.z, tuning.LEIF_PINECONE_CHILL_RADIUS * WORLD_SCALE, LEIF_TAGS);

  let played_sound = false;
  for (const v of ents as LeifInstance[]) {
    const chill_chance =
      v.GetDistanceSqToPoint(pt) < (tuning.LEIF_PINECONE_CHILL_CLOSE_RADIUS * WORLD_SCALE) ** 2
        ? tuning.LEIF_PINECONE_CHILL_CHANCE_CLOSE
        : tuning.LEIF_PINECONE_CHILL_CHANCE_FAR;

    if (Math.random() <= chill_chance) {
      // Not ported (Lua 31): AwardPlayerAchievement("pacify_forest"); there are no achievements.
      v.components.sleeper?.GoToSleep(1000);
    } else if (!played_sound) {
      v.SoundEmitter.PlaySound('dontstarve/creatures/leif/taunt_VO');
      played_sound = true;
    }
  }
}

/** pinecone.lua ondeploy gets one item from the stack; ACTIONS.DEPLOY supplies that item here. */
export function configurePineconeEntity(inst: ItemEntity): void {
  if (inst.prefab !== 'pinecone' || inst.components.deployable) {
    return;
  }
  addComponent(
    inst,
    'deployable',
    Deployable,
    (point, _deployer, map) => {
      const sapling = map.SpawnPrefab(CONFIG.prefab, point);
      if (!(sapling instanceof PineconeSaplingInstance)) {
        return false;
      }
      sapling.StartGrowing();
      sapling.SoundEmitter!.PlaySound('dontstarve/wilson/plant_tree');
      chillLeifs(sapling);
      inst.remove();
      return true;
    },
    {
      mode: 'PLANT',
      spacing: CONFIG.deployRadius * 2 * WORLD_SCALE,
      placer: { bank: CONFIG.bank, build: CONFIG.build, animationArchive: CONFIG.archive, animation: clip },
    },
  );
}

export function pineconeSaplingPrefabs(
  world: PineconeSaplingWorld,
): Readonly<Record<typeof CONFIG.prefab, PrefabEntityDefinition<PineconeSaplingInstance>>> {
  const fn: Fn = () => {
    const inst = new PineconeSaplingInstance(world);
    inst.AddSoundEmitter();
    inst.deploySmartRadius = CONFIG.deployRadius * WORLD_SCALE;
    if (CONFIG.loop) {
      inst.sprite.start(clip);
    } else {
      inst.sprite.playOnce(clip);
    }
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }

    inst.StartGrowing = () => startgrowing(inst);
    addComponent(inst, 'timer', Timer, [CONFIG.growth.timer]);
    inst.ListenForEvent(CONFIG.growth.event, ontimerdone);
    startgrowing(inst);

    addComponent(inst, 'inspectable', Inspectable);
    inst.addTag('inspectable');

    addComponent(inst, 'lootdropper', LootDropper, (prefab, position) => {
      world.dropLoot([{ itemId: prefab, count: 1 }], position);
      return undefined;
    }).SetLoot(CONFIG.loot);
    const workable = addComponent(inst, 'workable', Workable<PineconeSaplingInstance>);
    workable.SetWorkAction(CONFIG.workable.action);
    workable.SetOnFinishCallback(digup);
    workable.SetWorkLeft(CONFIG.workable.workLeft);

    new BurnableBinding(
      inst,
      {
        ...CONFIG.burnable,
        onIgnite: () => DefaultBurnFn(inst),
        onExtinguish: () => DefaultExtinguishFn(inst),
        onBurnt: () => DefaultBurntFn(inst, world),
      },
      world,
    );
    inst.ListenForEvent(CONFIG.burnable.onIgnite, stopgrowing);
    inst.ListenForEvent(CONFIG.burnable.onExtinguish, startgrowing);

    const hauntable = addComponent(inst, 'hauntable', Hauntable);
    hauntable.SetCooldown(CONFIG.haunt.cooldown);
    hauntable.SetOnHauntFn(() => false); // MakeHauntableIgnite has its ignite branch disabled.
    addComponent(inst, 'waxable', Waxable, CONFIG.waxable);

    inst.OnSave = onsave;
    inst.OnLoad = onload;
    return inst;
  };
  return {
    [CONFIG.prefab]: {
      fn,
      assets: { animationArchive: CONFIG.archive, buildArchives: PINECONE_SAPLING_ARCHIVES, bank: CONFIG.bank },
      assetOptions: { instancedAnimations: 'all', staticBillboard: true },
      onSpawned: inst => {
        inst.CanMouseThrough = CanMouseThroughWithoutActions;
      },
    },
  };
}

export const pineconeSaplingRegistration = {
  create: pineconeSaplingPrefabs,
  families: { pineconeSaplings: definePrefabIds([CONFIG.prefab], true) },
};
