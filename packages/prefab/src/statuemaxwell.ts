import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { RoseInspectable } from '../../componets/src/pandoraschestSignatures';
import { Workable, type Worker } from '../../componets/src/workable';
import { addComponent } from './components';
import {
  STATUEMAXWELL_CONFIG as CONFIG,
  type doCharlieTest as DoCharlieTestSignature,
  type invokecharliesanger as InvokeCharliesAngerSignature,
  type OnLoad as OnLoadSignature,
  type OnSave as OnSaveSignature,
  type OnWork as OnWorkSignature,
} from './generated/statuemaxwell.schema';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { PlaySound } from './sound';
import { MakeObstaclePhysics } from './standardcomponents';

export { STATUEMAXWELL_CONFIG } from './generated/statuemaxwell.schema';
export const STATUEMAXWELL_ID = 'statuemaxwell' as const;

/** rock_break_fx.lua has no art: its local proxy only plays this sound. */
const ROCK_BREAK_SOUND = 'dontstarve/wilson/rock_break';
/** doCharlieTest's WorkedBy(TheWorld, work): the world as the worker, with no tags, events or inventory. */
const THE_WORLD: Worker = {};

/** statuemaxwell.lua OnSave: each field only when true. */
export interface StatueMaxwellSaveState {
  charlies_work?: true;
  charlie_test?: true;
}

export interface StatueMaxwellWorld {
  readonly scheduler: GameTimeScheduler;
  /** lootdropper:SpawnLootPrefab; prefabs the project has no ground art for (the formal sketch) spawn nothing. */
  readonly spawnLoot: LootSpawn;
}

export class StatueMaxwellInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    lootdropper: LootDropper;
    workable: Workable<StatueMaxwellInstance>;
    hauntable: Hauntable;
    roseinspectable: RoseInspectable;
  };
  /** inst.charlie_test: the vine test has run. */
  charlie_test?: boolean;
  /** inst.charlies_work: the vines grew on the statue. */
  charlies_work?: boolean;
}

SetSharedLootTable(
  'statue_maxwell',
  CONFIG.lootTable.map(({ prefab, chance }) => [prefab, chance]),
);

const invokecharliesanger: InvokeCharliesAngerSignature = inst => {
  inst.AnimState.AddOverrideBuild(CONFIG.vineBuild);
};

const doCharlieTest: DoCharlieTestSignature = inst => {
  if (inst.charlie_test) {
    return;
  }
  inst.charlie_test = true;
  if (Math.random() < CONFIG.charlieChance) {
    inst.charlies_work = true;
    invokecharliesanger(inst);
    if (Math.random() < CONFIG.charlieChance && inst.components.workable.workleft.value === CONFIG.workLeft) {
      const [min, max] = CONFIG.charlieWorkRange;
      const work = min + Math.floor(Math.random() * (max - min + 1));
      inst.components.workable.WorkedBy(THE_WORLD, work);
    }
  }
};

/**
 * OnWork. PushAnimation has no loop argument, which loops the idle pose. The last strike's ms_unlockchesspiece has no
 * listener in the project (the chess sketches and the sculpting wheel are not ported), so the unlock is not pushed.
 */
const OnWork: OnWorkSignature = (inst, _worker, workleft) => {
  if (workleft <= 0) {
    const pos = inst.getPosition();
    PlaySound(ROCK_BREAK_SOUND, pos);
    inst.components.lootdropper.DropLoot(pos);
    inst.remove();
    return;
  }
  const { low, med } = CONFIG.poseFractions;
  const [hit, idle] =
    workleft < CONFIG.workLeft * low
      ? [CONFIG.clips.hit_low, CONFIG.clips.idle_low]
      : workleft < CONFIG.workLeft * med
        ? [CONFIG.clips.hit_med, CONFIG.clips.idle_med]
        : [CONFIG.clips.hit_full, CONFIG.clips.idle_full];
  inst.AnimState.PlayAnimation(hit.name, false);
  inst.AnimState.PushAnimation(idle.name, true);
};

const OnSave: OnSaveSignature = (inst, data) => {
  if (inst.charlies_work || inst.charlie_test) {
    data.statueMaxwell = {
      ...(inst.charlies_work ? { charlies_work: true } : {}),
      ...(inst.charlie_test ? { charlie_test: true } : {}),
    };
  }
};

/**
 * OnLoad. The source copies charlie_test only when the saved value is falsy, so a saved test is dropped and the test
 * runs again from fn's task; WorkedBy then only acts on a statue still at full work.
 */
const OnLoad: OnLoadSignature = (inst, data) => {
  const saved = data.statueMaxwell;
  if (!saved?.charlie_test) {
    inst.charlie_test = saved?.charlie_test;
  }
  if (saved?.charlies_work) {
    inst.charlies_work = saved.charlies_work;
    invokecharliesanger(inst);
  }
};

/** fn. It takes the world and the sprite resources: the display reads the vine override build from the archive cache. */
function fn(world: StatueMaxwellWorld, sprites: SpriteResources): StatueMaxwellInstance {
  if (!world.scheduler) {
    throw new Error('statuemaxwell needs the world scheduler for its charlie test and hauntable');
  }
  const inst = new StatueMaxwellInstance(
    STATUEMAXWELL_ID,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, held: true, billboard: true }),
  );
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  // MakeObstaclePhysics(inst, .66) adds blocker after maxwell and statue; the definition's physics builds the body.
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.minimap.SetIcon(CONFIG.minimapIcon);
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name, false);

  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  lootdropper.SetChanceLootTable('statue_maxwell');
  addComponent(inst, 'inspectable', Inspectable);
  const workable = addComponent(inst, 'workable', Workable<StatueMaxwellInstance>);
  workable.SetWorkAction(CONFIG.workAction);
  workable.SetWorkLeft(CONFIG.workLeft);
  workable.SetOnWorkCallback(OnWork);

  inst.DoTaskInTime(CONFIG.charlieDelay, doCharlieTest);

  inst.OnLoad = OnLoad;
  inst.OnSave = OnSave;

  // MakeHauntableWork: its work attempt is commented out (#HAUNTFIX), so the haunt returns false.
  const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
  hauntable.SetCooldown(CONFIG.hauntCooldown);
  hauntable.SetOnHauntFn(() => false);

  // MakeRoseTarget_CreateFuel: roseinspectable waits for Winona's roseglasses.
  addComponent(inst, 'roseinspectable', RoseInspectable);
  return inst;
}

/** The Prefab statuemaxwell.lua returns. */
export function statueMaxwellPrefabs(
  world: StatueMaxwellWorld,
): Readonly<Record<typeof STATUEMAXWELL_ID, PrefabEntityDefinition<StatueMaxwellInstance>>> {
  return {
    [STATUEMAXWELL_ID]: {
      fn: (_position, sprites) => fn(world, sprites),
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.build, CONFIG.vineBuild], bank: CONFIG.bank },
      physics: { make: MakeObstaclePhysics, radius: CONFIG.physicsRadius },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const statueMaxwellRegistration = {
  create: statueMaxwellPrefabs,
  families: { statueMaxwells: definePrefabIds([STATUEMAXWELL_ID], true) },
};
