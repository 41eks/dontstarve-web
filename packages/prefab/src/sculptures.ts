import * as THREE from 'three';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { createEffect, createMemo, WorldContentKey, type GetWatchWorldContent } from '@dontstarve-web/signals';
import { FindValidPositionByFan, PI2 } from '../../behaviours/src/simutil';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { Repairable } from '../../componets/src/repairable';
import { Workable } from '../../componets/src/workable';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent, removeComponent } from './components';
import {
  SCULPTURE_KNIGHTBODY_CONFIG as CONFIG,
  type checkpiece as CheckPieceSignature,
  type CheckMorph as CheckMorphSignature,
  type DoStruggle as DoStruggleSignature,
  type getstatus as GetStatusSignature,
  type MakeBroken as MakeBrokenSignature,
  type MakeFixed as MakeFixedSignature,
  type onshadowchessroar as OnShadowChessRoarSignature,
  type onworked as OnWorkedSignature,
  type onworkfinished as OnWorkFinishedSignature,
  type onworkload as OnWorkLoadSignature,
  type Reanimate as ReanimateSignature,
  type StartStruggle as StartStruggleSignature,
  type StopStruggle as StopStruggleSignature,
} from './generated/sculpture_knightbody.schema';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { MakeObstaclePhysics, RemovePhysicsColliders, WORLD_SCALE } from './standardcomponents';

export { SCULPTURE_KNIGHTBODY_CONFIG } from './generated/sculpture_knightbody.schema';
export const SCULPTURE_KNIGHTBODY_ID = 'sculpture_knightbody' as const;

/** TUNING.SCULPTURE_COVERED_WORK: at or below it the sculpture is still under its marble cover. */
const COVERED_WORK = CONFIG.coveredWork;
/** inst.prefab without its "body" suffix: the prefix of the piece that repairs it. */
const PIECE_BASENAME = SCULPTURE_KNIGHTBODY_ID.slice(0, -'body'.length);

export interface SculptureWorld {
  readonly scheduler: GameTimeScheduler;
  /** lootdropper:SpawnLootPrefab; prefabs the project has no ground art for (the knight sketch) spawn nothing. */
  readonly spawnLoot: LootSpawn;
  /** TheWorld.state.isfullmoon and isnewmoon. Standalone contexts without world content never see a moon. */
  readonly getWatchWorldContent?: GetWatchWorldContent;
  /**
   * SpawnPrefab for the head piece and the reanimated creature. Neither sculpture_knighthead nor knight / shadow_knight
   * is registered in the project, so the scene's spawner returns undefined for them.
   */
  readonly spawnPrefab?: (prefab: string, position: THREE.Vector3) => PrefabInstance | undefined;
  /** TheWorld.Map:IsAboveGroundAtPoint for FindWalkableOffset, at a scene position; without it every candidate passes. */
  readonly isAboveGroundAtPoint?: (point: THREE.Vector3) => boolean;
}

export class SculptureInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    lootdropper: LootDropper;
    workable: Workable<SculptureInstance>;
    hauntable: Hauntable;
    repairable?: Repairable;
  };
  /** inst._task: the pending DoStruggle. */
  _task?: EntityTask;
  /** inst._reanimatetask: DoTaskInTime(2, ErodeAway) once Reanimate ran. */
  _reanimatetask?: ErodeAway;
  /** TheWorld.state.isfullmoon or isnewmoon. */
  ismoon?: () => boolean;
  /** TheWorld.state.isnewmoon. */
  isnewmoon?: () => boolean;
  declare world: SculptureWorld;
}

SetSharedLootTable(
  'sculptures_loot',
  CONFIG.lootTable.map(({ prefab, chance }) => [prefab, chance]),
);

const onworked: OnWorkedSignature = (inst, _worker, workleft) => {
  if (inst._task) {
    Reanimate(inst, undefined);
  } else if (workleft <= COVERED_WORK) {
    // workable.workleft = 0, a field write without SetWorkLeft's clamp.
    inst.components.workable.WriteWorkLeft(0);
  }
};

const DoStruggle: DoStruggleSignature = (inst, count) => {
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.struggle.clip].name, false);
  inst.SoundEmitter!.PlaySound(CONFIG.sounds.shake);
  const length = inst.AnimState.GetCurrentAnimationLength();
  if (count > 1) {
    inst._task = inst.DoTaskInTime(length, () => DoStruggle(inst, count - 1));
  } else {
    // math.max(1, math.random(3) - 1).
    const next = Math.max(1, Math.floor(Math.random() * CONFIG.struggle.runCounts));
    inst._task = inst.DoTaskInTime(
      length + Math.random() * CONFIG.struggle.randomDelay + CONFIG.struggle.extraDelay,
      () => DoStruggle(inst, next),
    );
  }
};

const StartStruggle: StartStruggleSignature = inst => {
  if (!inst._task) {
    inst._task = inst.DoTaskInTime(Math.random(), () => DoStruggle(inst, 1));
  }
};

const StopStruggle: StopStruggleSignature = inst => {
  if (inst._task) {
    inst._task.Cancel();
    inst._task = undefined;
  }
};

const CheckMorph: CheckMorphSignature = inst => {
  if (
    !inst.components.repairable &&
    inst.components.workable.workleft.value > COVERED_WORK &&
    inst.ismoon?.() &&
    !inst.IsAsleep() &&
    !inst._reanimatetask
  ) {
    StartStruggle(inst);
  } else {
    StopStruggle(inst);
  }
};

const MakeFixed: MakeFixedSignature = inst => {
  inst.minimap.SetIcon(`${inst.prefab}_fixed.png`);
  inst.components.workable.SetOnWorkCallback(onworked);
  if (inst.components.repairable) {
    removeComponent(inst, 'repairable');
    inst.SoundEmitter!.PlaySound(CONFIG.sounds.shake);
    inst.AnimState.PlayAnimation(CONFIG.clips.jiggle.name, false);
    inst.AnimState.PushAnimation(CONFIG.clips.fixed.name, false);
  } else {
    inst.AnimState.PlayAnimation(CONFIG.clips.fixed.name, false);
  }
  inst.components.lootdropper.SetChanceLootTable(undefined);
  CheckMorph(inst);
};

const checkpiece: CheckPieceSignature = (_inst, piece) =>
  piece.prefab?.startsWith(PIECE_BASENAME) ? [true] : [false, 'WRONGPIECE'];

const MakeBroken: MakeBrokenSignature = inst => {
  inst.AnimState.PlayAnimation(CONFIG.clips.med.name, false);
  inst.components.workable.SetOnWorkCallback(undefined);
  if (!inst.components.repairable) {
    const repairable = addComponent(inst, 'repairable', Repairable, inst.components.workable, CONFIG.repairMaterial);
    repairable.onrepaired = () => MakeFixed(inst);
    repairable.checkmaterialfn = item => checkpiece(inst, item);
    repairable.noannounce = true;
  }
  StopStruggle(inst);
};

const getstatus: GetStatusSignature = inst =>
  inst._task
    ? 'READY'
    : inst.components.repairable
      ? 'UNCOVERED'
      : inst.components.workable.workleft.value > COVERED_WORK
        ? 'FINISHED'
        : 'COVERED';

/**
 * onworkfinished. The worker's talker announcement of the UNCOVERED description is not ported (no talker Say on the
 * player). The head piece's walkable search has no IsPointNearHole (NoHoles); sculpture_knighthead itself is not
 * registered, so nothing spawns there yet.
 */
const onworkfinished: OnWorkFinishedSignature = inst => {
  inst.SoundEmitter!.PlaySound(CONFIG.sounds.break);
  MakeBroken(inst);
  if (inst.components.lootdropper.chanceloottable !== undefined) {
    inst.components.lootdropper.DropLoot(inst.getPosition());
    return;
  }
  const pos = inst.getPosition();
  const ground = inst.world.isAboveGroundAtPoint;
  // FindWalkableOffset(pos, math.random() * TWOPI, inst:GetPhysicsRadius(1) + 0.1, 60, false, false, NoHoles), in
  // scene units.
  const radius = ((inst.physicsRadiusOverride ?? 1) + CONFIG.pieceSearch.extraRadius) * WORLD_SCALE;
  const found = FindValidPositionByFan(Math.random() * PI2, radius, CONFIG.pieceSearch.attempts, offset =>
    ground ? ground(new THREE.Vector3(pos.x + offset.x, pos.y + offset.y, pos.z + offset.z)) : true,
  );
  const offset = found
    ? new THREE.Vector3(found.offset.x, found.offset.y, found.offset.z)
    : new THREE.Vector3(...CONFIG.pieceSearch.fallbackOffset).multiplyScalar(WORLD_SCALE);
  inst.world.spawnPrefab?.(CONFIG.piece, offset.add(pos));
};

const onworkload: OnWorkLoadSignature = inst => {
  const workleft = inst.components.workable.workleft.value;
  if (workleft > COVERED_WORK) {
    MakeFixed(inst);
  } else if (workleft <= 0) {
    MakeBroken(inst);
  }
};

const onshadowchessroar: OnShadowChessRoarSignature = inst => {
  if (!inst.components.repairable && inst.components.workable.workleft.value > COVERED_WORK) {
    // inst:Reanimate(inst, true): the method call passes inst again, so forceshadow is the inst.
    Reanimate(inst, inst);
  }
};

/**
 * makesculpture's Reanimate. ms_unlockchesspiece has no listener in the project, and the knight sketch has no ground
 * art, so neither appears. knight / shadow_knight are not registered: when the spawner returns nothing, its taunt
 * state and the nearest player's combat target are skipped.
 */
const Reanimate: ReanimateSignature = (inst, forceshadow) => {
  if (inst._reanimatetask) {
    return;
  }
  StopStruggle(inst);
  const { lootdropper, workable } = inst.components;
  lootdropper.SpawnLootPrefab(CONFIG.reanimate.sketch);
  workable.SetOnWorkCallback(undefined);
  workable.SetOnFinishCallback(undefined);
  workable.SetWorkable(false);

  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.reanimate.clip].name, false);
  inst.SoundEmitter!.PlaySound(CONFIG.sounds.break);
  RemovePhysicsColliders(inst);
  inst.addTag('NOCLICK');
  inst.persists = false;
  const erode = new ErodeAway(
    inst.world.scheduler,
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
  );
  inst.onRemove(() => erode.dispose());
  erode.start(CONFIG.reanimate.erodeDelay);
  inst._reanimatetask = erode;

  let creaturename: string = CONFIG.reanimate.creature;
  if (inst.isnewmoon?.() || forceshadow) {
    creaturename = CONFIG.reanimate.shadowCreature;
    for (const gear of CONFIG.reanimate.shadowLoot) {
      lootdropper.SpawnLootPrefab(gear);
    }
  }
  const creature = inst.world.spawnPrefab?.(creaturename, inst.getPosition());
  creature?.setRotation(inst.rotation);
};

/** WatchWorldState("isfullmoon") and ("isnewmoon"), each running CheckMorph when it changes: night and the moon phase. */
function watchMoon(inst: SculptureInstance): void {
  const watch = inst.world.getWatchWorldContent;
  if (!watch) {
    return;
  }
  const moon = watch(WorldContentKey.Moon, stop => inst.onRemove(stop));
  const cycle = watch(WorldContentKey.Cycle, stop => inst.onRemove(stop));
  const isfullmoon = createMemo(() => cycle.get() === 'night' && moon.get().phase === 'full');
  const isnewmoon = createMemo(() => cycle.get() === 'night' && moon.get().phase === 'new');
  inst.ismoon = () => isfullmoon.value || isnewmoon.value;
  inst.isnewmoon = () => isnewmoon.value;
  let previous = [isfullmoon.value, isnewmoon.value];
  const stop = createEffect(() => {
    const next = [isfullmoon.get(), isnewmoon.get()];
    if (next[0] !== previous[0] || next[1] !== previous[1]) {
      previous = next;
      CheckMorph(inst);
    }
  });
  inst.onRemove(() => {
    stop();
    isfullmoon.dispose();
    isnewmoon.dispose();
  });
}

/**
 * makesculpture("knight", KNIGHT_VOLUME, KNIGHT_SCALE, nil, 170)'s fn. It takes the world and the sprite resources
 * besides the source's none: GetCurrentAnimationLength reads the knight bank's clips from the declared archive. The
 * client-only pointofinterest marker and the scrapbook fields are not ported; onloadpostpass belongs to the
 * two-piece sculpture_knight only.
 */
function fn(world: SculptureWorld, sprites: SpriteResources): SculptureInstance {
  if (!world.scheduler) {
    throw new Error('sculpture_knightbody needs the world scheduler for its struggle and hauntable');
  }
  const inst = new SculptureInstance(
    SCULPTURE_KNIGHTBODY_ID,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, held: true, billboard: true }),
  );
  inst.world = world;
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  // statue, sculpture, chess_moonevent, antlion_sinkhole_blocker, then MakeObstaclePhysics' blocker.
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.physicsRadiusOverride = CONFIG.physicsRadius;
  // Transform:SetFourFaced at rotation 0; SetScale(1, 1, 1) leaves the size.
  inst.sprite.setFacingRotation(0, CONFIG.facings);
  inst.AnimState.DeclareAnimationAssets([CONFIG.archive], sprites.archives);
  inst.AnimState.SetBank(CONFIG.bank);
  inst.AnimState.SetBuild(CONFIG.archive);
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name, false);
  // SetFinalOffset(1): in front of the other entities at the same foot.
  inst.sprite.setDepthOffset(CONFIG.finalOffset > 0);
  inst.minimap.SetIcon(CONFIG.minimapIcon);

  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetChanceLootTable('sculptures_loot');
  addComponent(inst, 'inspectable', Inspectable).getstatus = viewed =>
    viewed instanceof SculptureInstance ? getstatus(viewed) : undefined;

  const workable = addComponent(inst, 'workable', Workable<SculptureInstance>);
  workable.SetWorkAction(CONFIG.workAction);
  workable.SetMaxWork(CONFIG.maxWork);
  workable.SetWorkLeft(CONFIG.coveredWork);
  workable.SetOnFinishCallback(onworkfinished);
  workable.SetOnLoadFn(onworkload);
  workable.savestate = true;

  // MakeHauntableWork: its work attempt is commented out (#HAUNTFIX), so the haunt returns false.
  const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
  hauntable.SetCooldown(CONFIG.hauntCooldown);
  hauntable.SetOnHauntFn(() => false);

  inst.OnEntityWake = CheckMorph;
  inst.OnEntitySleep = CheckMorph;
  watchMoon(inst);
  inst.ListenForEvent('shadowchessroar', () => onshadowchessroar(inst));
  return inst;
}

/** The Prefab sculptures.lua's makesculpture("knight", ...) returns for sculpture_knightbody. */
export function sculpturePrefabs(
  world: SculptureWorld,
): Readonly<Record<typeof SCULPTURE_KNIGHTBODY_ID, PrefabEntityDefinition<SculptureInstance>>> {
  return {
    [SCULPTURE_KNIGHTBODY_ID]: {
      fn: (_position, sprites) => fn(world, sprites),
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      physics: { make: MakeObstaclePhysics, radius: CONFIG.physicsRadius },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const sculptureRegistration = {
  create: sculpturePrefabs,
  families: { sculptures: definePrefabIds([SCULPTURE_KNIGHTBODY_ID], true) },
};
