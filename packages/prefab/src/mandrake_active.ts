import { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import {
  createEffect,
  createMemo,
  createRenderEffect,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
  type WorldPhase,
} from '@dontstarve-web/signals';
import type { BrainEntity, BrainWorld } from '../../behaviours/src/types';
import { MandrakeBrain } from '../../brains/src/mandrakebrain';
import { AnimState } from '../../componets/src/animstate';
import { Burnable } from '../../componets/src/burnable';
import { Combat } from '../../componets/src/combat';
import type { ComponentUpdates } from '../../componets/src/componentUpdates';
import type { Freezable } from '../../componets/src/freezable';
import { Follower } from '../../componets/src/follower';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { LocoMotor } from '../../componets/src/locomotor';
import { luaFunction } from '../../componets/src/luaTrace';
import { Propagator, PROPAGATOR_CANT_TAGS } from '../../componets/src/propagator';
import { MandrakeStateGraph, type MandrakeStateInst } from '../../stategraphs/src/SGMandrake';
import { addComponent } from './components';
import {
  MANDRAKE_ACTIVE_CONFIG as CONFIG,
  type CheckDay as CheckDayFn,
  type FindNewLeader as FindNewLeaderFn,
  type StartFindLeaderTask as StartFindLeaderTaskFn,
  type StopFindLeaderTask as StopFindLeaderTaskFn,
  type canplant as CanPlantFn,
  type oncooked as OnCookedFn,
  type ondeath as OnDeathFn,
  type onpicked as OnPickedFn,
  type replant as ReplantFn,
} from './generated/mandrake_active.schema';
import { MANDRAKE_ID } from './mandrake';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { MakeCharacterPhysics, MakeTinyFreezableCharacter } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

export const MANDRAKE_ACTIVE_ID = CONFIG.prefab;

/** TheWorld, AllPlayers and SpawnPrefab as mandrake_active.lua and its brain reach them. */
export type MandrakeActiveWorld = Pick<PrefabWorldContext, 'scheduler' | 'physics' | 'pathfinder'> & {
  getWatchWorldContent: GetWatchWorldContent;
  componentUpdates?: ComponentUpdates;
  fx?: Pick<import('./world_fx').WorldFx, 'shatter'>;
  /** AllPlayers. */
  getPlayers(): readonly PrefabInstance[];
  /** Map:IsAboveGroundAtPoint, for the brain's Wander. */
  isWalkable(position: Vector3): boolean;
  /** SpawnPrefab, for the mandrake item ondeath leaves. */
  spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance | undefined;
};

const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
/** Lua 10-14: Asset("ANIM", "anim/mandrake.zip"), and frozen.zip for the frozen states' swap_frozen symbol. */
export const MANDRAKE_ACTIVE_ART = {
  animationArchive: CONFIG.archive,
  buildArchives: [CONFIG.archive, 'frozen.zip'],
  bank: CONFIG.bank,
};

type MandrakeActiveComponents = PrefabInstance['components'] & {
  inspectable: Inspectable;
  combat: Combat;
  health: Health;
  locomotor: LocoMotor;
  follower: Follower<PrefabInstance>;
  burnable: Burnable;
  propagator: Propagator;
  freezable: Freezable;
};

/**
 * mandrake_active.lua's inst: the fields fn keeps on it, and the engine's AnimState clock its stategraph waits on. Not
 * ported: DynamicShadow.
 */
export class MandrakeActiveInstance extends PrefabInstance implements MandrakeStateInst {
  declare readonly components: MandrakeActiveComponents;
  declare sg: ReturnType<typeof MandrakeStateGraph>;
  declare brain: MandrakeBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimState;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  /** TheWorld.state.isday. */
  cycle?: ReadonlySignal<WorldPhase>;
  getPlayers!: MandrakeActiveWorld['getPlayers'];
  spawnPrefab!: MandrakeActiveWorld['spawnPrefab'];
  _findleadertask?: EntityTask;
  onpicked!: OnPickedFn;
  ondeath!: OnDeathFn;
  oncooked!: OnCookedFn;

  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return this.GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot; the mandrake has no lootdropper, so it drops nothing.
  DropDeathLoot(): void {}

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }

  // conventions-allow instance-method: Transform:SetNoFaced, which SGMandrake's death state calls on inst.
  SetNoFaced(): void {
    this.sprite.setFacing(0);
  }

  // conventions-allow instance-method: Transform:SetFourFaced, which SGMandrake's death.onexit calls on inst.
  SetFourFaced(): void {
    this.sprite.setFacingRotation(this.transform.rotation, CONFIG.facings);
  }

  // conventions-allow instance-method: Transform:SetRotation drives the source's four facings.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

/** mandrake_active.lua DEATH_TIMER. */
const DEATH_TIMER = 5;

/** Lua 23-30: `local function CheckDay`. */
export const CheckDay: CheckDayFn = luaFunction('CheckDay', (inst: MandrakeActiveInstance): void => {
  if (inst.cycle?.value === 'day') {
    if (inst.components.freezable && inst.components.freezable.IsFrozen()) {
      inst.components.freezable.Unfreeze();
    }
    inst.components.health.Kill();
  }
});

// Lua 36-60: `local function doareasleep`, the same function as mandrake_inactive.lua's; mandrake.ts ports it.
// Not ported (Lua 94-104 calls it): the cooked mandrake, see oncooked.

/** Lua 62-64: `local function canplant`. */
export const canplant: CanPlantFn = luaFunction(
  'canplant',
  (inst: MandrakeActiveInstance): boolean =>
    !inst.components.freezable.IsFrozen() && !inst.components.burnable.IsBurning(),
);

/**
 * Lua 67-82: `local function replant`. Not ported (Lua 72-74): mandrake_planted has no TS prefab, so the active
 * mandrake that can plant stays walking; the burning or frozen retries and CheckDay are ported.
 */
export const replant: ReplantFn = luaFunction(
  'replant',
  (inst: MandrakeActiveInstance, retries: number | undefined): void => {
    retries = retries ?? 1;

    if (canplant(inst)) {
      // Not ported (Lua 72-76):
      // local planted = SpawnPrefab("mandrake_planted")
      // planted.Transform:SetPosition(inst.Transform:GetWorldPosition())
      // planted:replant(inst)
      // inst:Remove()
    } else if (retries > DEATH_TIMER) {
      CheckDay(inst);
    } else {
      const next = retries + 1;
      inst.DoTaskInTime(CONFIG.replant.retryDelay, inst => replant(inst, next));
    }
  },
);

/** Lua 84-92: `local function ondeath`. */
export const ondeath: OnDeathFn = luaFunction('ondeath', (inst: MandrakeActiveInstance): void => {
  const mandrake = inst.spawnPrefab(MANDRAKE_ID, inst.position);
  if (mandrake !== undefined) {
    // Lua 88-89: PlayAnimation("death") then SetTime(GetCurrentAnimationLength()): the clip held at its last frame.
    mandrake.AnimState.SetPercent(CONFIG.death.clip, 1);
  }
  inst.remove();
});

/**
 * Lua 94-104: `local function oncooked`. Not ported (Lua 95-101): cookedmandrake has no TS prefab, so a mandrake that
 * dies burning leaves nothing and puts nothing to sleep.
 */
export const oncooked: OnCookedFn = luaFunction('oncooked', (inst: MandrakeActiveInstance): void => {
  // Not ported (Lua 95-101):
  // local mandrake = SpawnPrefab("cookedmandrake")
  // Launch2(mandrake, inst, 1, 1, 0.2, 0, 4)
  // mandrake:DoTaskInTime(0.5, function()
  //     doareasleep(mandrake, TUNING.MANDRAKE_SLEEP_RANGE, TUNING.MANDRAKE_SLEEP_TIME)
  // end)
  inst.remove();
});

/** Lua 106-111: `local function FindNewLeader`. */
export const FindNewLeader: FindNewLeaderFn = luaFunction('FindNewLeader', (inst: MandrakeActiveInstance): void => {
  const player = FindClosestPlayerToInst(inst, dstUnitsToWorld(CONFIG.findLeader.range), true);
  if (player !== undefined) {
    inst.components.follower.SetLeader(player);
  }
});

/** simutil.lua FindClosestPlayerToInst(inst, range, isalive) over AllPlayers. */
function FindClosestPlayerToInst(
  inst: MandrakeActiveInstance,
  range: number,
  isalive?: boolean,
): PrefabInstance | undefined {
  let closest: PrefabInstance | undefined,
    rangesq = range * range;
  for (const v of inst.getPlayers()) {
    const dead = v.hasTag('playerghost') || v.components.health?.IsDead() === true;
    if ((isalive === undefined || isalive !== dead) && v.IsVisible()) {
      const distsq = v.position.distanceToSquared(inst.position);
      if (distsq < rangesq) {
        rangesq = distsq;
        closest = v;
      }
    }
  }
  return closest;
}

/** Lua 113-117: `local function StartFindLeaderTask`. */
export const StartFindLeaderTask: StartFindLeaderTaskFn = luaFunction(
  'StartFindLeaderTask',
  (inst: MandrakeActiveInstance): void => {
    if (inst._findleadertask === undefined) {
      inst._findleadertask = inst.DoPeriodicTask(CONFIG.findLeader.period, FindNewLeader);
    }
  },
);

/** Lua 119-124: `local function StopFindLeaderTask`. */
export const StopFindLeaderTask: StopFindLeaderTaskFn = luaFunction(
  'StopFindLeaderTask',
  (inst: MandrakeActiveInstance): void => {
    if (inst._findleadertask !== undefined) {
      inst._findleadertask.Cancel();
      inst._findleadertask = undefined;
    }
  },
);

/** Lua 126-134: `local function onpicked`. */
export const onpicked: OnPickedFn = luaFunction('onpicked', (inst: MandrakeActiveInstance): void => {
  inst.sg.goToState('picked');

  FindNewLeader(inst);

  inst.DoTaskInTime(CONFIG.checkDayDelay, CheckDay);
});

/** WatchWorldState("startday", fn): fn(inst) each time the day begins, until inst is removed. */
function WatchStartDay(inst: MandrakeActiveInstance, fn: (inst: MandrakeActiveInstance) => void): void {
  const phase = inst.cycle;
  if (!phase) {
    return;
  }
  const isday = createMemo(() => phase.get() === 'day');
  let wasday = isday.value;
  const stop = createEffect(() => {
    const day = isday.get();
    if (day !== wasday) {
      wasday = day;
      if (day) {
        untrack(() => fn(inst));
      }
    }
  });
  inst.onRemove(() => {
    stop();
    isday.dispose();
  });
}

/** The brain's TheWorld: simutil.lua FindEntity and GetClosestInstWithTag over TheSim, and the walkable ground. */
function CreateBrainWorld(inst: MandrakeActiveInstance, world: MandrakeActiveWorld): BrainWorld {
  const origin = new Vector3();
  const at = (from: BrainEntity) => {
    const { x, y, z } = from.getPosition();
    return origin.set(x, y, z);
  };
  return {
    get isDay() {
      return inst.cycle ? inst.cycle.value === 'day' : true;
    },
    findEntity: (from, radius, fn, must, cant, oneOf) =>
      inst.TheSim.FindEntities(at(from), radius, must, cant, oneOf).find(
        entity => entity !== from && entity.IsVisible() && !entity.inlimbo && (!fn || fn(entity, from)),
      ),
    getClosestInstWithTag: (tags, from, radius) => {
      const [first, second] = inst.TheSim.FindEntities(at(from), radius, tags);
      return first !== from ? first : second;
    },
    isAboveGroundAtPoint: (x, y, z) => world.isWalkable(new Vector3(x, y, z)),
  };
}

/** Each frame while awake: the brain and the locomotor; the physics binding moves the mandrake with its body. */
function OnUpdate(inst: MandrakeActiveInstance, dt: number): void {
  if (inst.status.value !== 'active' || inst.components.health.IsDead()) {
    return;
  }
  inst.brain?.tick(inst.GetTime());
  inst.components.locomotor.update(dt);
}

/** Lua 136-195: `local function fn` on the master sim, in its order. */
function fn(world: MandrakeActiveWorld, position: ReadonlyVector3, sprites: { readonly archives: unknown }) {
  const { scheduler } = world;
  if (!scheduler) {
    throw new Error('mandrake_active needs the world scheduler');
  }
  const inst = new MandrakeActiveInstance(
    MANDRAKE_ACTIVE_ID,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true }),
  );
  inst.setPosition(position.x, 0, position.z);
  inst.BindScheduler(scheduler);
  // Lua 141. DynamicShadow:SetSize (Lua 147) is not ported. MakeCharacterPhysics (Lua 145) is the definition's
  // physics; SetBank / SetBuild (Lua 149-150) are its assets.
  inst.AddSoundEmitter();
  // Lua 146: Transform:SetFourFaced.
  inst.setRotation(0);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives as Parameters<SpriteState['setAnimState']>[1]);
  inst.animstate = new AnimState(scheduler, LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  // Lua 151.
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name);

  // Lua 153-155.
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  inst.getPlayers = world.getPlayers;
  inst.spawnPrefab = world.spawnPrefab;
  inst.cycle = world.getWatchWorldContent(WorldContentKey.Cycle, stop => inst.onRemove(stop));
  inst.world = CreateBrainWorld(inst, world);

  // Lua 163-170.
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'combat', Combat);
  const health = addComponent(inst, 'health', Health, undefined, scheduler);
  health.SetMaxHealth(CONFIG.health);
  health.nofadeout = true;
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    arriveDistance: dstUnitsToWorld(0.15),
    pathfinder: world.pathfinder,
  });
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkspeed);
  addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) => inst.IsNear(leader, distance));

  // Lua 172: MakeSmallBurnableCharacter(inst, "swap_fire") and its MakeSmallPropagator; the burning character fx is
  // not ported, so the burnable spawns none.
  const burnable = addComponent(inst, 'burnable', Burnable, scheduler);
  burnable.SetFXLevel(CONFIG.burnable.fxLevel);
  burnable.SetBurnTime(6);
  burnable.canlight = false;
  // No offset: with a symbol, Vector3(0, 0, 0.1).
  burnable.AddBurnFX('character', { x: 0, y: 0, z: 0.1 }, CONFIG.burnable.symbol);
  addComponent(
    inst,
    'propagator',
    Propagator,
    'small',
    range => inst.TheSim.FindEntities(inst.position, range, undefined, PROPAGATOR_CANT_TAGS),
    dstUnitsToWorld(1),
    scheduler,
    world.getWatchWorldContent,
  ).acceptsheat = false;
  // Not ported (Lua 173): burnable.nocharring; the ported burnable does not char what burns.
  // Lua 174-175.
  burnable.SetBurnTime(CONFIG.burnable.burnTime);
  health.fire_damage_scale = CONFIG.fireDamageScale;

  // Lua 177.
  MakeTinyFreezableCharacter(inst, { scheduler, fx: world.fx }, CONFIG.freezable.symbol);

  // Lua 179-182.
  inst.SetStateGraph(entity => MandrakeStateGraph(entity, scheduler));
  inst.sg.mem.burn_on_electrocute = CONFIG.burnOnElectrocute;
  inst.SetBrain(entity => new MandrakeBrain(entity));

  // Lua 184.
  inst.onpicked = onpicked;

  // Lua 187-190.
  WatchStartDay(inst, inst => replant(inst, undefined));
  inst.ListenForEvent('startfollowing', inst => StopFindLeaderTask(inst));
  inst.ListenForEvent('stopfollowing', inst => StartFindLeaderTask(inst));
  StartFindLeaderTask(inst);
  // Lua 191-192.
  inst.ondeath = ondeath;
  inst.oncooked = oncooked;

  let shownStatus = inst.status.value;
  inst.onRemove(
    createRenderEffect(() => {
      const status = inst.status.get();
      if (status === shownStatus) {
        return;
      }
      shownStatus = status;
      untrack(() => {
        if (status === 'asleep') {
          inst.sg.pause();
          inst.animstate.pause();
        } else if (status === 'active') {
          inst.sg.resume();
          inst.animstate.resume();
        }
      });
    }),
  );
  if (world.componentUpdates) {
    inst.onRemove(world.componentUpdates.register({ OnUpdate: dt => OnUpdate(inst, dt) }));
  }
  return inst;
}

/** Prefab("mandrake_active", fn, assets, prefabs). */
export function mandrakeActivePrefabs(
  world: MandrakeActiveWorld,
): Record<typeof MANDRAKE_ACTIVE_ID, PrefabEntityDefinition<MandrakeActiveInstance>> {
  return {
    [MANDRAKE_ACTIVE_ID]: {
      fn: (position, sprites) => fn(world, position, sprites),
      assets: MANDRAKE_ACTIVE_ART,
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
  };
}

export const mandrakeActiveRegistration = {
  create: mandrakeActivePrefabs,
  families: { mandrakes: definePrefabIds([MANDRAKE_ACTIVE_ID], true) },
};
