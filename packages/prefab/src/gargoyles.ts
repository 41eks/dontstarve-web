import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import type { EntityTracker } from '../../componets/src/entitytracker';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { Named } from '../../componets/src/named';
import { SavedRotation } from '../../componets/src/savedrotation';
import { Workable } from '../../componets/src/workable';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from './components';
import { GARGOYLE_HOUNDATK_CONFIG } from './generated/gargoyle_houndatk.schema';
import { GARGOYLE_HOUNDDEATH_CONFIG } from './generated/gargoyle_hounddeath.schema';
import { GARGOYLE_WEREPIGATK_CONFIG } from './generated/gargoyle_werepigatk.schema';
import { GARGOYLE_WEREPIGDEATH_CONFIG } from './generated/gargoyle_werepigdeath.schema';
import { GARGOYLE_WEREPIGHOWL_CONFIG } from './generated/gargoyle_werepighowl.schema';
import type * as Lua from './generated/gargoyle_werepigdeath.schema';
import type { HoundInstance } from './hound';
import type { PigmanInstance } from './pigman';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { ErodeAway } from './simutil';
import { SpawnPrefab } from './SpawnPrefab';
import { MakeHauntableWork, MakeObstaclePhysics, RemovePhysicsColliders } from './standardcomponents';

/** The rows of Lua 281-342's `data`, by the prefab each makes. */
export const GARGOYLE_CONFIGS = {
  gargoyle_houndatk: GARGOYLE_HOUNDATK_CONFIG,
  gargoyle_hounddeath: GARGOYLE_HOUNDDEATH_CONFIG,
  gargoyle_werepigatk: GARGOYLE_WEREPIGATK_CONFIG,
  gargoyle_werepigdeath: GARGOYLE_WEREPIGDEATH_CONFIG,
  gargoyle_werepighowl: GARGOYLE_WEREPIGHOWL_CONFIG,
} as const;
export type GargoyleId = keyof typeof GARGOYLE_CONFIGS;
export const GARGOYLE_IDS = Object.keys(GARGOYLE_CONFIGS) as GargoyleId[];

/** gargoyles.lua makegargoyle's inst. */
export class GargoyleInstance extends PrefabInstance {
  declare readonly prefab: GargoyleId;
  declare readonly components: PrefabInstance['components'] & {
    /** The pigs' alone. */
    named?: Named;
    lootdropper: LootDropper;
    inspectable: Inspectable;
    workable: Workable<GargoyleInstance>;
    savedrotation: SavedRotation;
  };
  declare SoundEmitter: ReturnType<PrefabInstance['AddSoundEmitter']>;
  /** SetPrefabNameOverride. */
  nameoverride?: string;
  /** What is left of turning to stone. */
  _petrifytask?: EntityTask;
  /** The next struggle, or the erosion of a statue that is over. */
  _reanimatetask?: EntityTask;
  /** The creature's pose turns to stone, or is a statue at once where it is asleep. */
  Petrify!: () => void;
  /** It struggles out of the stone, for the moonbase that starts to charge. */
  Reanimate!: (moonbase?: PrefabInstance) => void;
}

/** The `data` makegargoyle's functions close over. */
const dataOf = (inst: GargoyleInstance) => GARGOYLE_CONFIGS[inst.prefab];

// Lua 1-18
for (const { loot, brokenLoot } of [GARGOYLE_HOUNDATK_CONFIG, GARGOYLE_WEREPIGATK_CONFIG]) {
  for (const { table, entries } of [loot, brokenLoot]) {
    SetSharedLootTable(
      table,
      entries.map(({ prefab, chance }) => [prefab, chance]),
    );
  }
}

// Lua 34-49
const crumble: Lua.crumble = inst => {
  const data = dataOf(inst);
  if (inst._petrifytask !== undefined) {
    inst._petrifytask.Cancel();
    inst._petrifytask = undefined;
  }
  if (inst._reanimatetask !== undefined) {
    inst._reanimatetask.Cancel();
  }
  inst.AnimState.PlayAnimation(data.clip.crumble);
  inst.SoundEmitter.PlaySound(data.sounds.break);
  inst.components.lootdropper.DropLoot(inst.getPosition());
  RemovePhysicsColliders(inst);
  inst.addTag('NOCLICK');
  inst.persists = false;
  inst._reanimatetask = inst.DoTaskInTime(data.erodeDelay, ErodeAway);
};

// Lua 51-57
const onwork: Lua.onwork = (inst, _worker, workleft) => {
  const data = dataOf(inst);
  if (workleft <= 0) {
    crumble(inst);
  } else {
    inst.AnimState.PlayAnimation(workleft > data.work.low ? data.initialClip : data.clip.low);
  }
};

// Lua 59-61
const onworkload: Lua.onworkload = inst => {
  const data = dataOf(inst);
  inst.AnimState.PlayAnimation(
    inst.components.workable.workleft.value > data.work.low ? data.initialClip : data.clip.low,
  );
};

// Lua 63-66
const OnSettled: Lua.OnSettled = inst => {
  inst._petrifytask = undefined;
  inst.components.workable.SetWorkable(true);
};

// Lua 68-76
const OnPetrified: Lua.OnPetrified = inst => {
  const data = dataOf(inst);
  const fx = SpawnPrefab(data.fx.prefab, inst.getPosition());
  fx?.setRotation(inst.rotation);
  inst.AnimState.SetBank(data.bank);
  inst.AnimState.SetBuild(`${data.build}.zip`);
  inst.AnimState.PlayAnimation(data.clip.pre);
  inst._petrifytask = inst.DoTaskInTime(inst.AnimState.GetCurrentAnimationLength(), OnSettled);
};

// Lua 78-95
const Petrify: Lua.Petrify = inst => {
  const data = dataOf(inst);
  if (inst.IsAsleep()) {
    if (inst._petrifytask !== undefined) {
      inst._petrifytask.Cancel();
      inst._petrifytask = undefined;
    }
    inst.components.workable.SetWorkable(true);
    inst.AnimState.SetBank(data.bank);
    inst.AnimState.SetBuild(`${data.build}.zip`);
    inst.AnimState.PlayAnimation(data.initialClip);
  } else if (inst._petrifytask === undefined) {
    inst.components.workable.SetWorkable(false);
    inst.AnimState.SetBank(data.petrify.bank);
    inst.AnimState.SetBuild(`${data.petrify.build}.zip`);
    inst.AnimState.PlayAnimation(data.petrify.clip);
    inst._petrifytask = inst.DoTaskInTime(data.petrify.seconds, OnPetrified);
  }
};

/** What OnReanimate does with a moonhound or a moonpig: both have a `reanimate` state that takes the statue's pose. */
type Creature = (HoundInstance | PigmanInstance) & {
  readonly components: { readonly named?: Named; readonly entitytracker?: EntityTracker<PrefabInstance> };
  readonly sg: {
    goToState(state: 'reanimate', data: (typeof GARGOYLE_CONFIGS)[GargoyleId]['reanimate']['data']): void;
  };
};

// Lua 97-119
const OnReanimate: Lua.OnReanimate = (inst, moonbase) => {
  const data = dataOf(inst);
  inst.AnimState.PlayAnimation(data.clip.transform);
  inst.SoundEmitter.PlaySound(data.sounds.break);
  RemovePhysicsColliders(inst);
  inst.addTag('NOCLICK');
  inst.persists = false;
  inst._reanimatetask = inst.DoTaskInTime(data.erodeDelay, ErodeAway);

  const creature = SpawnPrefab(data.reanimate.prefab, inst.getPosition()) as Creature;
  if (data.named) {
    creature.components.named!.SetName(inst.components.named!.name);
  }
  creature.setRotation(inst.rotation);
  if (moonbase !== undefined && moonbase.isValid()) {
    creature.components.entitytracker!.TrackEntity('moonbase', moonbase);
  }
  creature.sg.goToState(data.reanimate.state, data.reanimate.data);
  if (data.reanimate.data.dead) {
    creature.components.health.Kill();
  }
};

// Lua 121-131
const Struggle: Lua.Struggle = (inst, moonbase, count) => {
  const { clip, sounds, reanimate } = dataOf(inst);
  inst.AnimState.PlayAnimation(clip.pre);
  inst.SoundEmitter.PlaySound(sounds.shake);
  if (count === undefined) {
    const { base, span } = reanimate.struggleDelay;
    const delay = Math.random() * span + base;
    const more = Math.floor(Math.random() * reanimate.struggles) + 1;
    inst._reanimatetask = inst.DoTaskInTime(delay, () => Struggle(inst, moonbase, more));
  } else if (count > 1) {
    inst._reanimatetask = inst.DoTaskInTime(inst.AnimState.GetCurrentAnimationLength(), () =>
      Struggle(inst, moonbase, count - 1),
    );
  } else {
    inst._reanimatetask = inst.DoTaskInTime(
      inst.AnimState.GetCurrentAnimationLength() - reanimate.leadFrames * FRAMES,
      () => OnReanimate(inst, moonbase),
    );
  }
};

// Lua 133-147
const Reanimate: Lua.Reanimate = (inst, moonbase) => {
  const data = dataOf(inst);
  if (inst._petrifytask !== undefined) {
    inst._petrifytask.Cancel();
    inst._petrifytask = undefined;
  }
  if (inst._reanimatetask === undefined) {
    if (inst.components.workable.workleft.value > data.work.low) {
      inst.components.workable.SetWorkable(false);
      const { base, span } = data.reanimate.firstDelay;
      inst._reanimatetask = inst.DoTaskInTime(Math.random() * span + base, () => Struggle(inst, moonbase, undefined));
    } else {
      inst.components.lootdropper.SetChanceLootTable(data.brokenLoot.table);
      crumble(inst);
    }
  }
};

/** Lua 149-214. The body is the definition's physics; the scrapbook fields (Lua 175, 183) are not ported. */
function fn(prefab: GargoyleId, sprites: SpriteResources): GargoyleInstance {
  const data = GARGOYLE_CONFIGS[prefab];
  const inst = new GargoyleInstance(prefab, new SpriteState({ name: data.initialClip, held: true, billboard: true }));
  inst.AddSoundEmitter();

  for (const tag of data.tags) {
    inst.addTag(tag);
  }

  inst.SetFourFaced();

  // The creature's own art is that of Petrify.
  inst.AnimState.DeclareAnimationAssets([data.archives[0], data.petrify.archive], sprites.archives);
  inst.AnimState.SetBank(data.bank);
  inst.AnimState.SetBuild(`${data.build}.zip`);
  inst.AnimState.PlayAnimation(data.initialClip);
  // SetFinalOffset(1)
  inst.sprite.setDepthOffset(data.finalOffset > 0);

  inst.nameoverride = data.nameOverride;

  if (data.named) {
    addComponent(inst, 'named', Named);
  }

  addComponent(inst, 'lootdropper', LootDropper).SetChanceLootTable(data.loot.table);

  addComponent(inst, 'inspectable', Inspectable);

  const workable = addComponent(inst, 'workable', Workable<GargoyleInstance>);
  workable.SetWorkAction(data.work.action);
  workable.SetWorkLeft(data.work.left);
  workable.SetOnWorkCallback(onwork);
  workable.SetOnLoadFn(onworkload);
  workable.savestate = true;

  MakeHauntableWork(inst);

  addComponent(inst, 'savedrotation', SavedRotation);

  inst.Petrify = () => Petrify(inst);
  inst.Reanimate = moonbase => Reanimate(inst, moonbase);
  return inst;
}

/** The statues of Lua 344-350; makefx's effects are in world_fx.ts. */
export function gargoylePrefabs(): Readonly<Record<GargoyleId, PrefabEntityDefinition<GargoyleInstance>>> {
  return Object.fromEntries(
    GARGOYLE_IDS.map((prefab): [GargoyleId, PrefabEntityDefinition<GargoyleInstance>] => {
      const { archives, bank, build, physics } = GARGOYLE_CONFIGS[prefab];
      return [
        prefab,
        {
          fn: (_position, sprites) => fn(prefab, sprites),
          assets: { animationArchive: archives[0], buildArchives: [`${build}.zip`], bank },
          physics: { make: MakeObstaclePhysics, radius: physics.radius, height: physics.height },
        },
      ];
    }),
  ) as Record<GargoyleId, PrefabEntityDefinition<GargoyleInstance>>;
}

export const gargoyleRegistration = {
  create: gargoylePrefabs,
  families: { gargoyles: definePrefabIds(GARGOYLE_IDS, true) },
};
