import { SpriteState } from '@dontstarve-web/display';
import { Vector3 } from 'three';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Inspectable } from '../../componets/src/inspectable';
import { SanityAura } from '../../componets/src/sanityaura';
import { STRINGS } from '../../componets/src/stringutil';
import { addComponent } from './components';
import {
  NIGHTMAREGROWTH_CONFIG as CONFIG,
  type crackfn as CrackFn,
  type grow as GrowFn,
  type OnLoad as OnLoadFn,
  type OnRemove as OnRemoveFn,
  type OnSave as OnSaveFn,
  type PlayGrowSound as PlayGrowSoundFn,
  type rune_AdvanceStory as RuneAdvanceStory,
  type rune_getdescription as RuneGetDescription,
  type rune_getstatus as RuneGetStatus,
  type SpawnCrack as SpawnCrackFn,
} from './generated/nightmaregrowth.schema';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import { MakeObstaclePhysics, WORLD_SCALE } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { WorldFx } from './world_fx';

export const NIGHTMAREGROWTH_ID = CONFIG.prefab;
export const NIGHTMAREGROWTH_CRACK_ID = CONFIG.crack.prefab;
/** NUM_STORY_LINES. */
export const NIGHTMAREGROWTH_STORY_LINES = CONFIG.storyLines;
const CLIPS = CONFIG.clips;
/** LAYER_BACKGROUND with this sort order. */
const BACKGROUND_MESH_ORDER = -0.5 + (CONFIG.crack.sortOrder - 3) * 0.01;

/** nightmaregrowth.lua OnSave: `crack_rotation` in degrees and the assigned story line. */
export interface NightmareGrowthSaveState {
  crackRotation?: number;
  storyprogress?: number;
}

/** Who reads the runes: only a viewer wearing an ancient_reader sees the text. */
export interface NightmareGrowthViewer {
  readonly components?: { readonly inventory?: { EquipHasTag(tag: string): boolean } };
}

export interface NightmareGrowthWorld {
  scheduler: GameTimeScheduler;
  /** SpawnPrefab("nightmaregrowth_crack"). */
  spawnPrefab(prefab: typeof NIGHTMAREGROWTH_CRACK_ID, position: Vector3): NightmareGrowthCrackInstance;
  /** SpawnPrefab("collapse_small") where SpawnCrack destroys something. */
  fx: Pick<WorldFx, 'collapse'>;
  random?: () => number;
}

export class NightmareGrowthInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { inspectable: Inspectable; sanityaura: SanityAura };
  declare SoundEmitter: SoundEmitter;
  /** inst.growfn */
  declare growfn: GrowFn;
  declare world: NightmareGrowthWorld;
  _crack?: NightmareGrowthCrackInstance;
  _crack_rotation?: number;
  storyprogress?: number;
}

export class NightmareGrowthCrackInstance extends PrefabInstance {
  private degrees = 0;
  /** Transform:SetRotation / GetRotation, in degrees as the source keeps them. */
  // conventions-allow instance-method: the engine's Transform:SetRotation.
  SetRotation(degrees: number): void {
    this.degrees = degrees;
    this.transform.setRotation(degrees);
  }
  // conventions-allow instance-method: the engine's Transform:GetRotation.
  GetRotation(): number {
    return this.degrees;
  }
}

/** The file's `local _storyprogress`: the story line last handed out, shared by every growth. */
let _storyprogress = 0;

const rune_AdvanceStory: RuneAdvanceStory = inst => {
  if (inst.storyprogress === undefined) {
    _storyprogress = (_storyprogress % CONFIG.storyLines) + 1;
    inst.storyprogress = _storyprogress;
  }
};

const rune_getstatus: RuneGetStatus = inst => {
  rune_AdvanceStory(inst);
  return undefined;
};

const rune_getdescription: RuneGetDescription = (inst, viewer) => {
  if (!viewer.components?.inventory?.EquipHasTag('ancient_reader')) {
    return undefined;
  }
  rune_AdvanceStory(inst);
  return (STRINGS.NIGHTMARE_OVERGROWTH as Readonly<Record<string, string>>)[`LINE_${inst.storyprogress}`];
};

const SpawnCrack: SpawnCrackFn = inst => {
  const { world } = inst;
  const found = inst.TheSim.FindEntities(
    inst.position,
    CONFIG.destroy.radius * WORLD_SCALE,
    [],
    [],
    CONFIG.destroy.oneOf,
  );
  for (const entity of found) {
    const { workable } = entity.components;
    if (entity.isValid() && workable?.CanBeWorked()) {
      world.fx.collapse('small', entity.position);
      workable.Destroy(inst);
    }
  }
  if (!inst._crack?.isValid()) {
    // Not parented: the crack is its own unsaved entity, which OnRemove removes.
    const crack = (inst._crack = world.spawnPrefab(
      NIGHTMAREGROWTH_CRACK_ID,
      new Vector3(inst.position.x, 0, inst.position.z),
    ));
    if (inst._crack_rotation !== undefined) {
      crack.SetRotation(inst._crack_rotation);
      inst._crack_rotation = undefined;
    }
  }
};

const PlayGrowSound: PlayGrowSoundFn = inst => {
  inst.SoundEmitter.PlaySound(CONFIG.sounds.grow);
};

const grow: GrowFn = inst => {
  inst.AnimState.PlayAnimation(CLIPS.grow.name);
  inst.AnimState.PushAnimation(CLIPS.idle.name, false);

  SpawnCrack(inst);

  inst._crack!.AnimState.PlayAnimation(CLIPS.crack.name);
  inst._crack!.AnimState.PushAnimation(CLIPS.crack_idle.name, false);

  inst.SoundEmitter.PlaySound(CONFIG.sounds.crack);
  inst.DoTaskInTime(CONFIG.growSoundDelay, PlayGrowSound);
};

const OnRemove: OnRemoveFn = inst => {
  if (inst._crack?.isValid()) {
    inst._crack.remove();
  }
};

/** A growth saved before its pending SpawnCrack keeps the rotation OnLoad read. */
const OnSave: OnSaveFn = (inst, data) => {
  const rotation = inst._crack?.isValid() ? inst._crack.GetRotation() : inst._crack_rotation;
  const saved: NightmareGrowthSaveState = {
    ...(rotation === undefined ? {} : { crackRotation: rotation }),
    ...(inst.storyprogress === undefined ? {} : { storyprogress: inst.storyprogress }),
  };
  if (Object.keys(saved).length) {
    data.nightmareGrowth = saved;
  }
};

const OnLoad: OnLoadFn = (inst, data) => {
  const saved = data.nightmareGrowth;
  if (saved?.crackRotation !== undefined) {
    inst._crack_rotation = saved.crackRotation;
  }
  if (saved?.storyprogress !== undefined) {
    inst.storyprogress = saved.storyprogress;
    _storyprogress = Math.max(_storyprogress, saved.storyprogress);
  }
};

/** nightmaregrowth.lua fn; the world's services come in as an argument. */
function fn(world: NightmareGrowthWorld, position: ReadonlyVector3): NightmareGrowthInstance {
  const inst = new NightmareGrowthInstance(
    NIGHTMAREGROWTH_ID,
    new SpriteState({ name: CLIPS[CONFIG.initialClip].name, held: true, billboard: true }),
  );
  inst.world = world;
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  inst.setPosition(position.x, 0, position.z);
  // AddTag("ancient_text"), then MakeObstaclePhysics' blocker.
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // PlayAnimation("idle") without a loop argument: played once.
  inst.AnimState.PlayAnimation(CLIPS[CONFIG.initialClip].name);

  addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.aura;

  const inspectable = addComponent(inst, 'inspectable', Inspectable);
  inspectable.getstatus = () => rune_getstatus(inst);
  inspectable.descriptionfn = (viewer: NightmareGrowthViewer) => rune_getdescription(inst, viewer);

  inst.growfn = grow;
  inst.DoTaskInTime(0, SpawnCrack);
  inst.OnRemoveEntity = () => OnRemove(inst);
  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;
  return inst;
}

/** nightmaregrowth.lua crackfn. */
function MakeCrack(position: ReadonlyVector3, random: () => number): ReturnType<CrackFn> {
  const inst = new NightmareGrowthCrackInstance(
    NIGHTMAREGROWTH_CRACK_ID,
    new SpriteState({ name: CLIPS[CONFIG.crack.initialClip].name, held: true }),
  );
  inst.setPosition(position.x, 0, position.z);
  inst.AnimState.PlayAnimation(CLIPS[CONFIG.crack.initialClip].name, false);
  // OnGround, LAYER_BACKGROUND.
  inst.sprite.setGround(0);
  inst.sprite.setMeshOrder(BACKGROUND_MESH_ORDER);
  for (const tag of CONFIG.crack.tags) {
    inst.addTag(tag);
  }
  inst.persists = CONFIG.crack.persists;
  inst.SetRotation(random() * CONFIG.crack.rotation.maxExclusive);
  return inst;
}

const ASSETS = { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank };

/** The nightmaregrowth and nightmaregrowth_crack Prefabs nightmaregrowth.lua returns; the spawners are not ported. */
export function nightmareGrowthPrefabs(
  world: NightmareGrowthWorld,
): Readonly<
  Record<typeof NIGHTMAREGROWTH_ID, PrefabEntityDefinition<NightmareGrowthInstance>> &
    Record<typeof NIGHTMAREGROWTH_CRACK_ID, PrefabEntityDefinition<NightmareGrowthCrackInstance>>
> {
  const random = world.random ?? Math.random;
  return {
    [NIGHTMAREGROWTH_ID]: {
      fn: position => fn(world, position),
      assets: ASSETS,
      physics: { make: MakeObstaclePhysics, radius: CONFIG.physicsRadius },
      minimapIcon: CONFIG.minimapIcon,
    },
    [NIGHTMAREGROWTH_CRACK_ID]: {
      fn: position => MakeCrack(position, random),
      assets: ASSETS,
      targetable: false,
    },
  };
}

export const nightmareGrowthRegistration = {
  create: nightmareGrowthPrefabs,
  families: { nightmareGrowths: definePrefabIds([NIGHTMAREGROWTH_ID], true) },
};
