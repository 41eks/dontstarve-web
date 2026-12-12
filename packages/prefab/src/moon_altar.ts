import { smallHash } from '@dontstarve-web/animation/animationAssets';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { createSignal, type GameTimeScheduler } from '@dontstarve-web/signals';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { AnimState } from '../../componets/src/animstate';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, type LootSpawn } from '../../componets/src/lootdropper';
import {
  LunarHailBuildup,
  LUNARHAIL_BUILDUP_DECAY_RATE,
  LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
} from '../../componets/src/lunarhailbuildup';
import { MoonAltarLinkTarget, type MoonAltarLinkWorld } from '../../componets/src/moonaltarlinktarget';
import { Prototyper } from '../../componets/src/prototyper';
import { Repairable } from '../../componets/src/repairable';
import { Workable } from '../../componets/src/workable';
import { Vector3 } from 'three';
import { newItemEntityId } from '../../inventory/src/entityId';
import { animationTiming } from './animationTimings';
import { addComponent, removeComponent } from './components';
import * as Schema from './generated/moon_altar.schema';
import {
  createArchiveEntity,
  POPULATING,
  PrefabInstance,
  type EntityTask,
  type PrefabEntityDefinition,
} from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import {
  declareLunarHailBuildup,
  LUNARHAIL_SNOW_SYMBOLS,
  MakeObstaclePhysics,
  MakeSnowCovered,
  WORLD_SCALE,
} from './standardcomponents';
import type { WorldEventEmitter } from './worldContext';
import type { SoundEmitter } from './soundEmitter';
import { MoonAltarPiece } from './moon_altar_pieces';

export { MOON_ALTAR_CONFIG } from './generated/moon_altar.schema';

const CONFIG = Schema.MOON_ALTAR_CONFIG;
export const MOON_ALTAR_ID = 'moon_altar';
const LINK_SPAWNER_ID = 'moon_altar_link_fx_spawner';
const LINK_FX_ID = 'moon_altar_link_fx';
const SHOCK_ID = 'moonstorm_spark_shock_fx';
const SHOCK_ARCHIVE = 'shock_fx.zip';
const SHOCK_BANK = 'shock_fx';
const SHOCK_CLIP = 'weremoose_shock';
const LOOP_SOUND = 'prototyper_loop';
const READY_STAGE = CONFIG.stages[2].stage;
const STAGE_PIECES: Readonly<Partial<Record<number, string>>> = { 1: 'moon_altar_seed', 2: 'moon_altar_idol' };
const CLIP_LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
const ALWAYS = createSignal(true);

export interface MoonAltarSaveState {
  readonly stage?: number;
  readonly force_on?: boolean;
}

export interface MoonAltarWorld {
  readonly scheduler: GameTimeScheduler;
  readonly worldEvents?: WorldEventEmitter;
  readonly linkWorld?: MoonAltarLinkWorld;
  readonly worldmeteorshower?: {
    moonrockshell_chance_additionalodds: {
      SetModifier(source: PrefabInstance, chance: number, name: string): void;
    };
  };
  spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance;
  spawnLoot: LootSpawn;
}

export class MoonAltarInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    lootdropper: LootDropper;
    workable: Workable<MoonAltarInstance>;
    moonaltarlinktarget: MoonAltarLinkTarget<MoonAltarInstance>;
    lunarhailbuildup: LunarHailBuildup;
    hauntable: Hauntable;
    repairable?: Repairable;
    prototyper?: Prototyper<MoonAltarInstance>;
  };
  declare readonly SoundEmitter: SoundEmitter;
  declare world: MoonAltarWorld;
  declare art: SpriteResources;
  declare _stage: number;
  declare _force_on: boolean;
  _activetask?: EntityTask;
  _flickertask?: EntityTask;
  declare set_stage_fn: AltarCallback<Schema.set_stage>;
}

type AltarCallback<T> = T extends (inst: PrefabInstance, ...args: infer Args) => infer Result
  ? (inst: MoonAltarInstance, ...args: Args) => Result
  : never;

const OnUpdateFlicker: AltarCallback<Schema.OnUpdateFlicker> = (inst, starttime) => {
  const time = (inst.GetTime() - starttime) * 15;
  const flicker = (1 + Math.sin(time * 0.7 + Math.sin(time * 6.28))) * 0.5;
  const light = inst.light.peek();
  if (light) {
    inst.light.set({ ...light, intensity: CONFIG.light.intensity + 0.05 * flicker });
  }
};

function GetStageAnim(inst: MoonAltarInstance, anim: 'idle' | 'place' | 'hit'): string {
  return CONFIG.clips[CONFIG.stages[inst._stage - 1]![anim]].name;
}

/** Lua cancels the pending activation sound when replacing it, playing it or taking a hit. */
function CancelActiveTask(inst: MoonAltarInstance): void {
  inst._activetask?.Cancel();
  inst._activetask = undefined;
}

const StartPrototyperSound: AltarCallback<Schema.StartPrototyperSound> = inst => {
  if (!inst.components.moonaltarlinktarget.link) {
    inst.SoundEmitter.PlaySound(CONFIG.sounds.prototyper_on);
  }
  inst.SoundEmitter.PlaySound(CONFIG.sounds.prototyper_loop, LOOP_SOUND);
  CancelActiveTask(inst);
};

const onturnon: AltarCallback<Schema.onturnon> = inst => {
  if (inst._force_on || inst._stage !== READY_STAGE) {
    return;
  }
  const anim = inst.AnimState;
  const { link } = inst.components.moonaltarlinktarget;
  const pre = CONFIG.clips.proximity_pre.name;
  const loop = CONFIG.clips.proximity_loop.name;
  if (
    anim.IsCurrentAnimation(pre) ||
    anim.IsCurrentAnimation(loop) ||
    anim.IsCurrentAnimation(GetStageAnim(inst, 'place'))
  ) {
    if (!link) {
      anim.PushAnimation(pre, false);
    }
    CancelActiveTask(inst);
    inst._activetask = inst.DoTaskInTime(
      anim.GetCurrentAnimationLength() - anim.GetCurrentAnimationTime(),
      StartPrototyperSound,
    );
  } else {
    anim.PlayAnimation(pre, false);
    StartPrototyperSound(inst);
  }
  if (!link || !anim.IsCurrentAnimation(loop)) {
    anim.PushAnimation(loop, true);
  }
};

const onturnoff: AltarCallback<Schema.onturnoff> = inst => {
  if (inst._force_on) {
    return;
  }
  const { link } = inst.components.moonaltarlinktarget;
  if (inst._stage === READY_STAGE && !link) {
    inst.AnimState.PlayAnimation(CONFIG.clips.proximity_pst.name, false);
    inst.AnimState.PushAnimation(GetStageAnim(inst, 'idle'), false);
  }
  inst.SoundEmitter.KillSound(LOOP_SOUND);
  if (!link) {
    inst.SoundEmitter.PlaySound(CONFIG.sounds.prototyper_off);
  }
};

const onactivate: AltarCallback<Schema.onactivate> = inst => {
  inst.AnimState.PlayAnimation(CONFIG.clips.use.name, false);
  inst.AnimState.PushAnimation(CONFIG.clips.proximity_loop.name, true);
  inst.SoundEmitter.PlaySound(CONFIG.sounds.prototyper_use);
};

const addprototyper: AltarCallback<Schema.addprototyper> = inst => {
  const prototyper =
    inst.components.prototyper ?? addComponent(inst, 'prototyper', Prototyper<MoonAltarInstance>, 4 * WORLD_SCALE);
  prototyper.onturnon = onturnon;
  prototyper.onturnoff = onturnoff;
  prototyper.trees = CONFIG.technology;
  prototyper.onactivate = onactivate;
};

const set_stage: AltarCallback<Schema.set_stage> = (inst, stage = CONFIG.initialStage) => {
  const config = CONFIG.stages[stage - 1];
  if (!config) {
    throw new RangeError(`Invalid moon_altar stage ${stage}`);
  }
  if (stage > CONFIG.initialStage) {
    if (inst._stage === stage - 1) {
      inst.AnimState.PlayAnimation(CONFIG.clips[config.place].name, false);
      inst.AnimState.PushAnimation(CONFIG.clips[config.idle].name, false);
    } else {
      inst.AnimState.PlayAnimation(CONFIG.clips[config.idle].name, false);
    }
    if (stage === READY_STAGE) {
      addprototyper(inst);
    }
    inst.components.lootdropper.SetLoot(config.loot);
    if (stage === READY_STAGE) {
      removeComponent(inst, 'repairable');
      inst.world.worldmeteorshower?.moonrockshell_chance_additionalodds.SetModifier(
        inst,
        CONFIG.tuning.MOONROCKSHELL_CHANCE,
        'celestial_altar',
      );
      if (!POPULATING) {
        inst.components.moonaltarlinktarget.TryEstablishLink();
      }
    }
  }
  inst._stage = stage;
  inst.SoundEmitter.PlaySound(CONFIG.sounds.place[config.stage - 1]!);
};

const on_piece_slotted: AltarCallback<Schema.on_piece_slotted> = inst => {
  set_stage(inst, inst._stage + 1);
};

const check_piece: AltarCallback<Schema.check_piece> = (inst, piece) =>
  piece.prefab === STAGE_PIECES[inst._stage] ? true : [false, CONFIG.repairable.wrongPiece];

const AddRepairable: AltarCallback<Schema.AddRepairable> = inst => {
  if (!inst.components.repairable) {
    const repairable = addComponent(
      inst,
      'repairable',
      Repairable,
      inst.components.workable,
      CONFIG.repairable.material,
    );
    repairable.onrepaired = (slotter, item) => {
      if (item instanceof MoonAltarPiece) {
        on_piece_slotted(inst, slotter, item);
      }
    };
    repairable.checkmaterialfn = item =>
      item instanceof MoonAltarPiece ? check_piece(inst, item) : [false, CONFIG.repairable.wrongPiece];
    repairable.noannounce = CONFIG.repairable.noAnnounce;
  }
};

const spawn_loot_apart: AltarCallback<Schema.spawn_loot_apart> = inst => {
  const here = inst.getPosition();
  const loot = inst.components.lootdropper;
  for (const prefab of loot.GenerateLoot()) {
    // Lua 5.1 truncates the bounds of math.random(-1.5, 1.5) toward zero.
    const dx = Math.floor(Math.random() * 3) - 1;
    const dz = Math.floor(Math.random() * 3) - 1;
    loot.SpawnLootPrefab(prefab, new Vector3(here.x + dx * WORLD_SCALE, here.y, here.z + dz * WORLD_SCALE));
  }
};

const onhammered: AltarCallback<Schema.onhammered> = inst => {
  const here = inst.getPosition();
  inst.world.spawnPrefab('collapse_small', here);
  inst.world.spawnPrefab('moon_fissure', here);
  spawn_loot_apart(inst, undefined);
  inst.remove();
};

function spawnShock(inst: MoonAltarInstance): void {
  const source = inst.art.archive({
    animationArchive: SHOCK_ARCHIVE,
    buildArchives: [SHOCK_ARCHIVE],
    bank: SHOCK_BANK,
  });
  const { instance, display } = createArchiveEntity(
    SHOCK_ID,
    source,
    { name: SHOCK_CLIP, billboard: true },
    SHOCK_ID,
    shock => {
      shock.persists = false;
      shock.addTag('FX');
      shock.sprite.setFacingRotation(inst.transform.rotation);
      shock.AnimState.PlayAnimation(SHOCK_CLIP, false);
      shock.AddSoundEmitter();
    },
    inst.status,
  );
  inst.AddChild(instance);
  const key = newItemEntityId();
  inst.sprite.attachFx(key, { sprite: instance.sprite, display, active: ALWAYS, sortLayer: 2 });
  instance.onRemove(() => inst.sprite.detachFx(key));
  instance.BindScheduler(inst.world.scheduler);
  instance.DoTaskInTime(0, child => child.SoundEmitter?.PlaySound('moonstorm/common/moonstorm/spark_attack'));
  const timing = animationTiming(SHOCK_ARCHIVE, SHOCK_CLIP, smallHash(SHOCK_BANK));
  instance.DoTaskInTime(timing.frames / timing.frameRate, child => child.remove());
}

const onhit: AltarCallback<Schema.onhit> = (inst, hitter, work_left, work_done) => {
  const { workable, moonaltarlinktarget, prototyper } = inst.components;
  if (inst._force_on || moonaltarlinktarget.link) {
    workable.WriteWorkLeft(Math.min(workable.maxwork.value, workable.workleft.value + Math.ceil(work_done)));
    if (!hitter.components?.inventory?.IsInsulated?.()) {
      hitter.components?.combat?.GetAttacked(inst, CONFIG.tuning.LIGHTNING_DAMAGE, undefined, 'electric');
    }
    spawnShock(inst);
  } else if (work_left > 0) {
    if (prototyper?.on) {
      inst.AnimState.PlayAnimation(CONFIG.clips.hit_proximity.name, false);
      inst.AnimState.PushAnimation(CONFIG.clips.proximity_loop.name, true);
    } else {
      inst.AnimState.PlayAnimation(GetStageAnim(inst, 'hit'), false);
      inst.AnimState.PushAnimation(GetStageAnim(inst, 'idle'), false);
    }
    CancelActiveTask(inst);
  }
};

const moon_altar_getstatus: AltarCallback<Schema.moon_altar_getstatus> = inst =>
  inst._stage < READY_STAGE ? 'MOON_ALTAR_WIP' : undefined;

const OnFissureSocket: AltarCallback<Schema.OnFissureSocket> = inst => {
  inst.AnimState.PlayAnimation(GetStageAnim(inst, 'place'), false);
  inst.AnimState.PushAnimation(GetStageAnim(inst, 'idle'), false);
  inst.SoundEmitter.PlaySound(CONFIG.sounds.place[0]);
};

const OnLink: AltarCallback<Schema.OnLink> = inst => {
  inst._force_on = true;
  const anim = inst.AnimState;
  const pre = CONFIG.clips.proximity_pre.name;
  const loop = CONFIG.clips.proximity_loop.name;
  if (anim.IsCurrentAnimation(CONFIG.clips.hit_proximity.name) || anim.IsCurrentAnimation(CONFIG.clips.place3.name)) {
    anim.PushAnimation(pre, false);
    anim.PushAnimation(loop, true);
  } else if (anim.IsCurrentAnimation(pre) || anim.IsCurrentAnimation(CONFIG.clips.use.name)) {
    anim.PushAnimation(loop, true);
  } else if (!anim.IsCurrentAnimation(loop)) {
    anim.PlayAnimation(pre, false);
    anim.PushAnimation(loop, true);
  }
};

const OnLinkBroken: AltarCallback<Schema.OnLinkBroken> = inst => {
  if (!inst._force_on) {
    if (inst.components.prototyper && !inst.components.prototyper.on) {
      inst.AnimState.PushAnimation(CONFIG.clips.proximity_pst.name, false);
    }
    inst.AnimState.PushAnimation(GetStageAnim(inst, 'idle'), false);
  }
};

class LinkFxSpawnerInstance extends PrefabInstance {
  declare world: MoonAltarWorld;
  declare _target_position: Vector3;
  declare _set_target_position_fn: typeof LinkFxSpawnerSetTargetPosition;
}

function LinkFxSpawnerMoveAndSpawn(inst: LinkFxSpawnerInstance): void {
  const here = inst.getPosition();
  const to = inst._target_position;
  if (here.distanceToSquared(to) <= (2 * WORLD_SCALE) ** 2) {
    inst.remove();
    return;
  }
  const next = new Vector3()
    .subVectors(to, here)
    .setLength(3 * WORLD_SCALE)
    .add(here);
  inst.setPosition(next.x, next.y, next.z);
  inst.world.spawnPrefab(LINK_FX_ID, next);
}

function LinkFxSpawnerSetTargetPosition(inst: LinkFxSpawnerInstance, position: Vector3): void {
  inst._target_position = position.clone();
  inst.DoPeriodicTask(0.2, LinkFxSpawnerMoveAndSpawn);
}

function link_fx_spawner_fn(world: MoonAltarWorld): LinkFxSpawnerInstance {
  const inst = new LinkFxSpawnerInstance(LINK_SPAWNER_ID, new SpriteState({ name: '', none: true }));
  inst.persists = false;
  inst.world = world;
  inst.BindScheduler(world.scheduler);
  inst._set_target_position_fn = LinkFxSpawnerSetTargetPosition;
  return inst;
}

const OnFoundOtherAltar: AltarCallback<Schema.OnFoundOtherAltar> = (inst, other_altar) => {
  if (other_altar?.isValid()) {
    const spawner = inst.world.spawnPrefab(LINK_SPAWNER_ID, inst.getPosition());
    if (!(spawner instanceof LinkFxSpawnerInstance)) {
      throw new Error(`Expected ${LINK_SPAWNER_ID}`);
    }
    spawner._set_target_position_fn(spawner, other_altar.getPosition());
  }
};

const MoonAltarCanBeLinked: AltarCallback<Schema.MoonAltarCanBeLinked> = inst =>
  !inst.components.moonaltarlinktarget.link && inst._stage === READY_STAGE;

const OnEntitySleep: AltarCallback<Schema.OnEntitySleep> = inst => {
  inst._flickertask?.Cancel();
  inst._flickertask = undefined;
};

const OnEntityWake: AltarCallback<Schema.OnEntityWake> = inst => {
  if (!inst._flickertask) {
    const start = inst.GetTime();
    inst._flickertask = inst.DoPeriodicTask(
      CONFIG.light.flickerPeriod,
      t => OnUpdateFlicker(t, start),
      CONFIG.light.flickerInitialDelay,
    );
  }
};

const moon_altar_on_save: AltarCallback<Schema.moon_altar_on_save> = (inst, data) => {
  data.moonAltar = { stage: inst._stage, force_on: inst._force_on };
};

const moon_altar_on_load: AltarCallback<Schema.moon_altar_on_load> = (inst, data) => {
  const saved = data?.moonAltar;
  if (saved?.stage !== undefined) {
    set_stage(inst, saved.stage);
  }
  if (saved?.force_on) {
    inst._force_on = true;
  }
};

const OnLoadPostPass: AltarCallback<Schema.OnLoadPostPass> = inst => {
  if (inst._force_on) {
    const nearby = inst.TheSim.FindEntities(
      inst.getPosition(),
      CONFIG.link.postPassRadius * WORLD_SCALE,
      undefined,
      undefined,
      CONFIG.link.postPassTags,
    );
    if (nearby.length === 0) {
      inst._force_on = false;
      return;
    }
    onturnon(inst);
    inst.AnimState.PlayAnimation(CONFIG.clips.proximity_loop.name, true);
  }
};

function moon_altar_master_postinit(inst: MoonAltarInstance): void {
  inst._stage = CONFIG.initialStage;
  inst.components.lootdropper.SetLoot(CONFIG.stages[0].loot);
  inst.components.inspectable.getstatus = viewed =>
    viewed instanceof MoonAltarInstance ? moon_altar_getstatus(viewed) : undefined;
  inst.components.workable.WriteWorkLeft(CONFIG.workable.workLeft);
  AddRepairable(inst);
  inst.components.moonaltarlinktarget.canbelinkedfn = MoonAltarCanBeLinked;
  inst.OnSave = moon_altar_on_save;
  inst.OnLoad = moon_altar_on_load;
}

function fn(world: MoonAltarWorld, art: SpriteResources): MoonAltarInstance {
  const inst = new MoonAltarInstance(MOON_ALTAR_ID, new SpriteState({ name: '', none: true, billboard: true }));
  inst.world = world;
  inst.art = art;
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  inst.minimap.SetPriority(CONFIG.minimap.priority);
  inst.light.set({
    falloff: CONFIG.light.falloff,
    radius: CONFIG.light.radius * WORLD_SCALE,
    intensity: CONFIG.light.intensity,
    colour: CONFIG.light.colour,
  });
  OnEntityWake(inst);

  const playback = new AnimState(world.scheduler, CLIP_LENGTHS, () => {});
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.idleAnimation].name, CONFIG.loop);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  inst.sprite.setSymbolOverride(CONFIG.snow.override[0], `${CONFIG.snow.override[1]}.zip`, CONFIG.snow.override[2]);
  inst.sprite.setSnowCovered();
  inst.sprite.hideLayer(CONFIG.snow.layer);

  inst._force_on = CONFIG.initialForceOn;
  inst.set_stage_fn = set_stage;
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot);

  const workable = addComponent(inst, 'workable', Workable<MoonAltarInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetMaxWork(CONFIG.workable.maxWork);
  workable.WriteWorkLeft(CONFIG.workable.maxWork);
  workable.SetOnFinishCallback(onhammered);
  workable.SetOnWorkCallback(onhit);
  workable.savestate = CONFIG.workable.saveState;

  const link = addComponent(
    inst,
    'moonaltarlinktarget',
    MoonAltarLinkTarget<MoonAltarInstance>,
    CONFIG.link.radius,
    WORLD_SCALE,
    world.linkWorld,
  );
  link.onlinkfn = OnLink;
  link.onlinkbrokenfn = OnLinkBroken;
  link.onfoundotheraltarfn = OnFoundOtherAltar;
  MakeSnowCovered(inst);
  const hail = addComponent(
    inst,
    'lunarhailbuildup',
    LunarHailBuildup,
    world.scheduler,
    LUNARHAIL_BUILDUP_DECAY_TICK_TIME,
    LUNARHAIL_BUILDUP_DECAY_RATE,
  );
  declareLunarHailBuildup(inst, LUNARHAIL_SNOW_SYMBOLS, hail);
  addComponent(inst, 'hauntable', Hauntable, world.scheduler).SetHauntValue(CONFIG.haunt);

  inst.OnEntitySleep = OnEntitySleep;
  inst.OnEntityWake = OnEntityWake;
  inst.OnLoadPostPass = OnLoadPostPass;
  inst.ListenForEvent('on_fissure_socket', OnFissureSocket);
  if (world.worldEvents) {
    inst.onRemove(world.worldEvents.on('calling_moon_relics', data => data.caller.RegisterDevice(inst)));
  }
  moon_altar_master_postinit(inst);
  return inst;
}

function linkTrail(world: MoonAltarWorld): PrefabEntityDefinition<PrefabInstance> {
  const archive = 'moon_altar_link_fx.zip';
  return {
    assets: { animationArchive: archive, buildArchives: [archive], bank: LINK_FX_ID },
    targetable: false,
    fn: () => {
      const roll = Math.random();
      const clip = roll < 0.33 ? 'fx2' : roll < 0.67 ? 'fx3' : 'fx1';
      const inst = new PrefabInstance(LINK_FX_ID, new SpriteState({ name: clip, billboard: true }));
      inst.persists = false;
      inst.addTag('FX');
      inst.sprite.setFacingRotation(0, 4);
      inst.AnimState.PlayAnimation(clip, false);
      inst.BindScheduler(world.scheduler);
      const timing = animationTiming(archive, clip, smallHash(LINK_FX_ID));
      inst.DoTaskInTime(timing.frames / timing.frameRate, fx => fx.remove());
      return inst;
    },
  };
}

export function moonAltarPrefabs(world: MoonAltarWorld) {
  return {
    [MOON_ALTAR_ID]: {
      fn: (_position, art) => fn(world, art),
      physics: { make: MakeObstaclePhysics, ...CONFIG.physics },
      assets: {
        animationArchive: CONFIG.archive,
        extraAnimationArchives: CONFIG.archives.filter(archive => archive !== CONFIG.archive),
        buildArchives: [CONFIG.archive, `${CONFIG.snow.override[1]}.zip`],
        bank: CONFIG.bank,
        hiddenLayers: [CONFIG.snow.layer],
      },
      minimapIcon: CONFIG.minimap.icon,
    } satisfies PrefabEntityDefinition<MoonAltarInstance>,
    [LINK_SPAWNER_ID]: {
      fn: () => link_fx_spawner_fn(world),
      targetable: false,
    } satisfies PrefabEntityDefinition<LinkFxSpawnerInstance>,
    [LINK_FX_ID]: linkTrail(world),
  };
}

export const moonAltarRegistration = {
  create: moonAltarPrefabs,
  families: { moonAltars: definePrefabIds([MOON_ALTAR_ID], [MOON_ALTAR_ID, LINK_SPAWNER_ID, LINK_FX_ID]) },
};
