import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { Workable } from '../../componets/src/workable';
import { addComponent } from './components';
import {
  STATUE_MARBLE_CONFIG as CONFIG,
  type GetStatus as GetStatusSignature,
  type LootSetFn as LootSetFnSignature,
  type OnLoad as OnLoadSignature,
  type OnSave as OnSaveSignature,
  type OnWorked as OnWorkedSignature,
  type OnWorkLoad as OnWorkLoadSignature,
  type SetStatueType as SetStatueTypeSignature,
} from './generated/statue_marble.schema';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { PlaySound } from './sound';
import { MakeObstaclePhysics } from './standardcomponents';

export { STATUE_MARBLE_CONFIG } from './generated/statue_marble.schema';
export type StatueMarbleTypeId = (typeof CONFIG.typeIds)[number];
export type StatueMarbleId = keyof typeof CONFIG.prefabs;
export const STATUE_MARBLE_IDS = Object.keys(CONFIG.prefabs) as readonly StatueMarbleId[];

/** rock_break_fx.lua has no art: its local proxy only plays this sound. */
const ROCK_BREAK_SOUND = 'dontstarve/wilson/rock_break';

export interface StatueMarbleWorld {
  readonly scheduler: GameTimeScheduler;
  /** lootdropper:SpawnLootPrefab; prefabs the project has no ground art for (the chess sketches) spawn nothing. */
  readonly spawnLoot: LootSpawn;
}

export class StatueMarbleInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    lootdropper: LootDropper;
    workable: Workable<StatueMarbleInstance>;
    hauntable: Hauntable;
  };
  /** inst.typeid: which swap_statue build the statue draws. */
  typeid: StatueMarbleTypeId | undefined;
}

SetSharedLootTable(
  'statue_marble',
  CONFIG.lootTable.map(({ prefab, chance }) => [prefab, chance]),
);

/**
 * OnWorked. The last strike's ms_unlockchesspiece has no listener in the project (the chess sketches and the sculpting
 * wheel are not ported), so the sketch unlock is not pushed.
 */
const OnWorked: OnWorkedSignature = (inst, _worker, workleft) => {
  if (workleft <= 0) {
    const pos = inst.getPosition();
    PlaySound(ROCK_BREAK_SOUND, pos);
    inst.components.lootdropper.DropLoot(pos);
    inst.remove();
  } else {
    const { low, med } = CONFIG.poseFractions;
    const clip =
      workleft < CONFIG.workLeft * low
        ? CONFIG.clips.low.name
        : workleft < CONFIG.workLeft * med
          ? CONFIG.clips.med.name
          : CONFIG.clips.full.name;
    // PlayAnimation without a loop argument.
    inst.AnimState.PlayAnimation(clip, false);
  }
};

const OnWorkLoad: OnWorkLoadSignature = inst => {
  OnWorked(inst, undefined, inst.components.workable.workleft.value);
};

const randomTypeId = (): StatueMarbleTypeId => CONFIG.typeIds[Math.floor(Math.random() * CONFIG.typeIds.length)]!;

const SetStatueType: SetStatueTypeSignature = (inst, typeid) => {
  typeid ??= randomTypeId();
  if (typeid !== inst.typeid) {
    inst.typeid = typeid;
    inst.AnimState.OverrideSymbol(CONFIG.swapSymbol, CONFIG.typeBuilds[typeid], CONFIG.swapSymbol);
  }
};

const GetStatus: GetStatusSignature = inst => `TYPE${inst.typeid}`;

const LootSetFn: LootSetFnSignature = lootdropper => {
  const inst = lootdropper.inst;
  if (!(inst instanceof StatueMarbleInstance) || inst.typeid === undefined) {
    return;
  }
  const chesspiecename = CONFIG.sketches[inst.typeid];
  if (chesspiecename !== '') {
    lootdropper.SetLoot([`chesspiece_${chesspiecename}_sketch`]);
  }
};

const OnSave: OnSaveSignature = (inst, data) => {
  data.typeid = inst.typeid;
};

/**
 * OnLoad. SetPrefabName(SPECIFIC_STATUES[typeid]) is not applied: the instance keeps the ID it was spawned with, so a
 * statue_marble that drew typeid 1 or 4 saves as statue_marble with that typeid, which the source renames on its
 * next load. Its art, status, loot and unlock follow the typeid either way.
 */
const OnLoad: OnLoadSignature = (inst, data) => {
  if (data.typeid !== undefined) {
    SetStatueType(inst, data.typeid);
  }
};

/**
 * GenericFn. It takes the world, the sprite resources and the prefab ID besides the source's none: the three Prefabs
 * share it, and the display reads the AnimState overrides from the shared archive cache.
 */
function GenericFn(world: StatueMarbleWorld, sprites: SpriteResources, prefab: StatueMarbleId): StatueMarbleInstance {
  if (!world.scheduler) {
    throw new Error(`${prefab} needs the world scheduler for hauntable`);
  }
  const inst = new StatueMarbleInstance(
    prefab,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, held: true, billboard: true }),
  );
  inst.AddSoundEmitter();
  // The swap_statue override is declared on inst.AnimState, which the display applies to the drawn sprite.
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  // MakeObstaclePhysics(inst, 0.66): the definition's physics builds the body; its blocker tag comes first below.
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.AnimState.OverrideSymbol(CONFIG.swapSymbol, CONFIG.typeBuilds[CONFIG.defaultTypeId], CONFIG.swapSymbol);
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name, false);
  inst.minimap.SetIcon(CONFIG.minimapIcon);

  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);
  lootdropper.SetChanceLootTable('statue_marble');
  lootdropper.SetLootSetupFn(LootSetFn);

  addComponent(inst, 'inspectable', Inspectable).getstatus = viewed =>
    viewed instanceof StatueMarbleInstance ? GetStatus(viewed) : undefined;

  const workable = addComponent(inst, 'workable', Workable<StatueMarbleInstance>);
  workable.SetWorkAction(CONFIG.workAction);
  workable.SetWorkLeft(CONFIG.workLeft);
  workable.SetOnWorkCallback(OnWorked);
  workable.SetOnLoadFn(OnWorkLoad);
  workable.savestate = true;

  inst.typeid = CONFIG.defaultTypeId;
  SetStatueType(inst, undefined);

  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;

  // MakeHauntableWork: its work attempt is commented out (#HAUNTFIX), so the haunt returns false.
  const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
  hauntable.SetCooldown(CONFIG.hauntCooldown);
  hauntable.SetOnHauntFn(() => false);
  return inst;
}

/** SpecificFn(id): GenericFn, then SetStatueType(id). The scrapbook fields are not ported. */
function SpecificFn(world: StatueMarbleWorld, sprites: SpriteResources, prefab: StatueMarbleId): StatueMarbleInstance {
  const inst = GenericFn(world, sprites, prefab);
  const typeid = CONFIG.prefabs[prefab].typeid;
  if (typeid !== null) {
    SetStatueType(inst, typeid);
  }
  return inst;
}

/** The Prefabs statue_marble.lua returns: statue_marble (GenericFn), statue_marble_muse and statue_marble_pawn. */
export function statueMarblePrefabs(
  world: StatueMarbleWorld,
): Readonly<Record<StatueMarbleId, PrefabEntityDefinition<StatueMarbleInstance>>> {
  const definition = (prefab: StatueMarbleId): PrefabEntityDefinition<StatueMarbleInstance> => ({
    fn: (_position, sprites) => SpecificFn(world, sprites, prefab),
    // Every type build is an Asset of the prefab; OverrideSymbol draws swap_statue from one of them.
    assets: {
      animationArchive: CONFIG.archive,
      buildArchives: [CONFIG.archive, ...CONFIG.typeIds.map(typeid => CONFIG.typeBuilds[typeid])],
      bank: CONFIG.bank,
    },
    physics: { make: MakeObstaclePhysics, radius: CONFIG.physicsRadius },
    minimapIcon: CONFIG.minimapIcon,
  });
  return Object.fromEntries(STATUE_MARBLE_IDS.map(id => [id, definition(id)])) as Record<
    StatueMarbleId,
    PrefabEntityDefinition<StatueMarbleInstance>
  >;
}

export const statueMarbleRegistration = {
  create: statueMarblePrefabs,
  families: { statueMarbles: definePrefabIds(STATUE_MARBLE_IDS, true) },
};
