import { Vector3, MathUtils } from 'three';
import type { ChesterInstance, ChesterSwirl } from '../../prefab/src/chester';
import type { HutchInstance } from '../../prefab/src/hutch';
import { HUTCH_CONFIG } from '../../prefab/src/generated/hutch.schema';
import { luaFunction } from '../../componets/src/luaTrace';
import { CHESTER_CONFIG as CONFIG } from '../../prefab/src/generated/chester.schema';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { WORLD_SCALE } from '../../prefab/src/tile';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { EventData } from '../../componets/src/entityEvents';
import { COLLISION } from '../../componets/src/physicsState';
import {
  idleonanimover,
  onentersleeping,
  onstep,
  onwakeup,
  sleeponanimover,
  walkonanimover,
  walkontimeout,
} from './commonstates';
import { EventHandler, FRAMES, StateGraphInstance, TimeEvent, type StateDefinition } from './stategraph';

type Companion = ChesterInstance | HutchInstance;
type Name = keyof typeof CONFIG.stateTags;
type Clip = keyof typeof CONFIG.clips & keyof typeof HUTCH_CONFIG.clips;
type MorphFn = (inst: Companion) => void;
type Knockback = { knocker?: PrefabInstance; radius?: number; strengthmult?: number };
type Devoured = { attacker: PrefabInstance };
type Spitout = { spitter?: PrefabInstance; rot?: number; radius?: number; strengthmult?: number };

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    morph: { morphfn?: MorphFn };
    knockback: Knockback | undefined;
    devoured: Devoured | undefined;
    spitout: Spitout | undefined;
    electrocute: { duration?: number } | undefined;
  }
}

interface Spec {
  action: import('./bufferedaction').BufferedAction;
  data: {
    open_idle: ChesterSwirl | undefined;
    morph: MorphFn | undefined;
    knockbacklanded: Knockback | undefined;
    devoured: Devoured | undefined;
    electrocute: { duration?: number } | undefined;
  };
  mem: {
    open: boolean;
    closing: boolean;
    swirl: ChesterSwirl;
    light: ReturnType<ChesterInstance['SpawnTransitionLight']>;
    morphfn: MorphFn;
    speed: number;
    dspeed: number;
    reverse: boolean;
    safepos: Vector3;
    landed: boolean;
    restoremass: number;
    attacker: PrefabInstance;
    isphysicstoggle: boolean;
    not_interrupted: boolean;
    muffled: boolean;
    slimein: boolean;
    slimeout: boolean;
    /** SGchester's memory shared across states. */
    pant_ducking: number;
    isshadow: boolean;
    recentfx: number[];
    lastspawnlandingmovefx: number;
  };
}

export class ChesterGraph extends StateGraphInstance<Companion, Name, Spec> {}
type Definition<N extends Name = Name> = StateDefinition<Companion, Name, Spec, N>;
const Event = <E extends string>(event: E, handler: (inst: Companion, data: EventData<E>) => void) =>
  EventHandler<Companion, Name, E, Spec>(event, (sg, data) => handler(sg.context, data));
type TimedState = keyof typeof CONFIG.timelineFrames;
function Timeline(name: TimedState, ...callbacks: Array<((inst: Companion) => void) | undefined>) {
  return callbacks.flatMap((callback, i) =>
    callback
      ? [TimeEvent<Companion, Name, Spec>(CONFIG.timelineFrames[name][i] * FRAMES, sg => callback(sg.context))]
      : [],
  );
}

function play(inst: Companion, clip: Clip, loop = false): void {
  inst.AnimState.PlayAnimation(('leave_slime' in inst ? HUTCH_CONFIG.clips[clip] : CONFIG.clips[clip]).name, loop);
}
function push(inst: Companion, clip: Clip, loop = false): void {
  inst.AnimState.PushAnimation(('leave_slime' in inst ? HUTCH_CONFIG.clips[clip] : CONFIG.clips[clip]).name, loop);
}

/** SGchester.lua:8. */
function ToggleOffPhysics(inst: Companion): void {
  inst.sg.statemem.isphysicstoggle = true;
  inst.physics.SetCollisionMask(COLLISION.GROUND);
}

/** SGchester.lua:13. */
function ToggleOnPhysics(inst: Companion): void {
  inst.sg.statemem.isphysicstoggle = undefined;
  inst.physics.SetCollisionMask(
    COLLISION.WORLD,
    COLLISION.OBSTACLES,
    COLLISION.SMALLOBSTACLES,
    COLLISION.CHARACTERS,
    COLLISION.GIANTS,
  );
}

/** Chester has no freezable component in its constructor. */
function ClearStatusAilments(inst: Companion): void {
  const freezable = inst.components.freezable;
  if (freezable?.IsFrozen()) {
    freezable.Unfreeze();
  }
}

/** SGchester.lua:52, called from the death, morph and electrocute states. */
const SetContainerCanBeOpened = luaFunction(
  'SetContainerCanBeOpened',
  (inst: Companion, canbeopened: boolean): void => {
    const { container, container_proxy } = inst.components;
    if (canbeopened) {
      if (container) {
        container.canbeopened = true;
      } else if (container_proxy?.GetMaster()) {
        container_proxy.SetCanBeOpened(true);
      }
    } else if (container) {
      container.Close();
      container.canbeopened = false;
    } else {
      container_proxy?.Close();
      container_proxy?.SetCanBeOpened(false);
    }
  },
);

function OnIdle(inst: Companion, _pushanim: unknown): void {
  inst.physics.Stop();
  play(inst, 'idle_loop');
  if (!inst.sg.mem.pant_ducking || inst.sg.InNewState()) {
    inst.sg.mem.pant_ducking = 1;
  }
}

function Pant(inst: Companion): void {
  const value = inst.sg.mem.pant_ducking || 1;
  inst.SoundEmitter.PlaySound(inst.sounds.pant, undefined, value);
  inst.sg.mem.pant_ducking = value > 0.35 ? value - 0.05 : value;
}

function OnDeath(inst: Companion): void {
  SetContainerCanBeOpened(inst, false);
  inst.components.container?.DropEverything(inst.getPosition());
  inst.SoundEmitter.PlaySound(inst.sounds.death);
  play(inst, 'death');
  inst.physics.Stop();
  RemovePhysicsColliders(inst);
}

function OnOpen(inst: Companion): void {
  inst.physics.Stop();
  inst.components.sleeper.WakeUp();
  play(inst, 'open');
  if (inst.SoundEmitter.PlayingSound('hutchMusic')) {
    inst.SoundEmitter.SetParameter('hutchMusic', 'intensity', 1);
  }
  if ('SpawnSwirl' in inst && inst.sg.mem.isshadow) {
    inst.sg.statemem.swirl = inst.SpawnSwirl(inst);
    inst.SoundEmitter.PlaySound('maxwell_rework/shadow_magic/storage_void_LP', 'loop');
  }
}

function OnOpenIdle(inst: Companion, swirl: ChesterSwirl | undefined): void {
  play(inst, 'idle_loop_open');
  if (!inst.sg.mem.pant_ducking || inst.sg.InNewState()) {
    inst.sg.mem.pant_ducking = 1;
  }
  inst.sg.statemem.swirl = swirl;
}

function OnOpenAnimationOver(inst: Companion): void {
  if (inst.AnimState.AnimDone()) {
    inst.sg.statemem.open = true;
    inst.sg.goToState('open_idle', inst.sg.statemem.swirl);
  }
}

function OnOpenExit(inst: Companion): void {
  const { open, swirl, closing } = inst.sg.statemem;
  if (!open && swirl) {
    swirl.ReleaseSwirl(swirl);
    if (!closing) {
      inst.SoundEmitter.KillSound('loop');
    }
  }
}

function OnTransition(inst: Companion): void {
  inst.physics.Stop();
  SetContainerCanBeOpened(inst, false);
  if ('SpawnTransitionLight' in inst) {
    inst.sg.statemem.light = inst.SpawnTransitionLight(inst);
  }
  inst.SoundEmitter.PlaySound('dontstarve/creatures/chester/raise');
  play(inst, 'idle_loop');
  push(inst, 'idle_loop');
  push(inst, 'idle_loop');
  push(inst, 'transition', false);
}

function OnTransitionExit(inst: Companion): void {
  SetContainerCanBeOpened(inst, true);
  inst.sg.statemem.light?.TurnOff();
}

function OnTransitionMorphFrame(inst: Companion): void {
  inst.SoundEmitter.PlaySound(inst.sounds.pop);
  if ('MorphChester' in inst && inst.MorphChester) {
    inst.MorphChester(inst);
    SetContainerCanBeOpened(inst, false);
  }
}

function OnMorph(inst: Companion, morphfn: MorphFn | undefined): void {
  inst.physics.Stop();
  inst.SoundEmitter.PlaySound('dontstarve/creatures/chester/raise');
  play(inst, 'transition', false);
  SetContainerCanBeOpened(inst, false);
  inst.sg.statemem.morphfn = morphfn;
}

function OnMorphFrame(inst: Companion): void {
  const { morphfn } = inst.sg.statemem;
  if (morphfn) {
    inst.sg.statemem.morphfn = undefined;
    morphfn(inst);
    SetContainerCanBeOpened(inst, false);
  }
  inst.SoundEmitter.PlaySound(inst.sounds.pop);
}

function OnMorphExit(inst: Companion): void {
  const { morphfn } = inst.sg.statemem;
  if (morphfn) {
    inst.sg.statemem.morphfn = undefined;
    morphfn(inst);
  }
  SetContainerCanBeOpened(inst, true);
}

function OnKnockbackLanded(inst: Companion, data: Knockback | undefined): void {
  ClearStatusAilments(inst);
  inst.components.locomotor.Stop();
  inst.ClearBufferedAction();
  play(inst, 'idle_loop');
  const mem = inst.sg.statemem;
  const knocker = data?.knocker;
  if (data?.radius !== undefined && knocker?.isValid()) {
    const point = knocker.getPosition();
    const distance = inst.GetDistanceSqToPoint(point);
    const range = (data.radius * WORLD_SCALE) ** 2;
    const angle = distance > 0 ? inst.GetAngleToPoint(point) : knocker.rotation + 180;
    const delta = Math.abs(MathUtils.euclideanModulo(inst.rotation - angle + 180, 360) - 180);
    mem.speed = (data.strengthmult ?? 1) * 8 * (distance < range ? (0.3 * distance) / range - 1 : -0.7);
    mem.dspeed = 0;
    mem.reverse = delta > 90;
    inst.setRotation(angle + (mem.reverse ? 180 : 0));
    inst.physics.SetMotorVel((mem.reverse ? -mem.speed : mem.speed) * WORLD_SCALE);
  }
  const at = inst.getPosition();
  if (CompanionIsPassable(inst, at)) {
    mem.safepos = at.clone();
  } else if (knocker?.isValid()) {
    const center = knocker.getPosition();
    if (CompanionIsPassable(inst, center)) {
      const radius = knocker.getPhysicsRadius(0) - inst.getPhysicsRadius(0);
      const candidate = at.clone().sub(center);
      if (radius > 0 && candidate.lengthSq() > 0) {
        candidate.setLength(radius).add(center);
      }
      mem.safepos = (radius > 0 && CompanionIsPassable(inst, candidate) ? candidate : center).clone();
    }
  }
  inst.sg.setTimeout(11 * FRAMES);
}

function OnKnockbackUpdate(inst: Companion): void {
  const mem = inst.sg.statemem;
  if (mem.speed !== undefined) {
    mem.speed += mem.dspeed ?? 0;
    if (mem.speed < 0) {
      mem.dspeed = (mem.dspeed ?? 0) + 0.075;
      inst.physics.SetMotorVel((mem.reverse ? -mem.speed : mem.speed) * WORLD_SCALE);
    } else {
      mem.speed = undefined;
      mem.dspeed = undefined;
      inst.physics.Stop();
    }
  }
  if (mem.safepos) {
    const at = inst.getPosition();
    if (CompanionIsPassable(inst, at)) {
      mem.safepos.copy(at);
    } else if (mem.landed) {
      const mass = inst.physics.GetMass();
      if (mass > 0) {
        mem.restoremass = mass;
        inst.physics.SetMass(99999);
      }
      inst.copyPosition(mem.safepos);
      inst.physics.Teleport();
      mem.safepos = undefined;
    }
  }
}

function OnKnockbackExit(inst: Companion): void {
  const { restoremass, speed } = inst.sg.statemem;
  if (restoremass !== undefined) {
    inst.physics.SetMass(restoremass);
  }
  if (speed !== undefined) {
    inst.physics.Stop();
  }
}

function OnDevoured(inst: Companion, data: Devoured | undefined): void {
  if (!data) {
    return;
  }
  const { attacker } = data;
  ClearStatusAilments(inst);
  inst.components.locomotor.Stop();
  inst.ClearBufferedAction();
  // The SG plays "empty", an engine placeholder with no entry in Chester's bank.
  inst.animstate.stop();
  inst.sprite.clearAnimation();
  inst.StopBrain('SGchester_devoured');
  inst.Hide();
  ToggleOffPhysics(inst);
  if (attacker.isValid()) {
    inst.sg.statemem.attacker = attacker;
    inst.setRotation(attacker.rotation + 180);
  }
}

function OnDevouredUpdate(inst: Companion): void {
  const { attacker } = inst.sg.statemem;
  if (attacker?.isValid()) {
    inst.copyPosition(attacker.getPosition());
    inst.setRotation(attacker.rotation + 180);
  } else {
    inst.sg.goToState('idle');
  }
}

function OnSpitout(inst: Companion, data: Spitout | undefined): void {
  const attacker = data?.spitter ?? inst.sg.statemem.attacker;
  if (attacker?.isValid()) {
    const rot = data?.rot ?? attacker.rotation + 180;
    inst.setRotation(rot);
    const radius = attacker.getPhysicsRadius(0);
    if (radius > 0) {
      const at = inst.getPosition();
      const radians = MathUtils.degToRad(rot);
      inst.setPosition(at.x + Math.cos(radians) * radius, 0, at.z - Math.sin(radians) * radius);
      inst.physics.Teleport();
    }
    inst.PushEventImmediate('knockback', {
      knocker: attacker,
      radius: data?.radius ?? radius / WORLD_SCALE + 1,
      strengthmult: data?.strengthmult,
    });
  } else {
    inst.PushEventImmediate('knockback', undefined);
  }
}

function OnDevouredExit(inst: Companion): void {
  const { attacker } = inst.sg.statemem;
  if (inst.components.health.IsDead() && attacker?.isValid()) {
    inst.setRotation(attacker.rotation + 180);
    const radius = attacker.getPhysicsRadius(0);
    if (radius > 0) {
      const radians = MathUtils.degToRad(attacker.rotation);
      const from = inst.getPosition();
      const at = new Vector3(from.x + Math.cos(radians) * radius, 0, from.z - Math.sin(radians) * radius);
      if (CompanionIsPassable(inst, at)) {
        inst.copyPosition(at);
        inst.physics.Teleport();
      }
    }
  }
  inst.RestartBrain('SGchester_devoured');
  inst.Show();
  if (inst.sg.statemem.isphysicstoggle) {
    ToggleOnPhysics(inst);
  }
  inst.entityParent?.RemoveChild(inst);
}

function OnWalkStart(inst: Companion): void {
  inst.components.locomotor.WalkForward();
  play(inst, 'walk_pre');
}

function OnWalk(inst: Companion): void {
  inst.components.locomotor.WalkForward();
  play(inst, 'walk_loop', true);
  inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
}

function OnWalkStop(inst: Companion): void {
  inst.components.locomotor.StopMoving();
  push(inst, 'walk_pst', false);
}

function OnLocomote(inst: Companion): void {
  const isMoving = inst.sg.hasStateTag('moving');
  const wantsToMove = inst.components.locomotor.WantsToMoveForward();
  if (isMoving && !wantsToMove) {
    inst.sg.goToState('walk_stop');
  } else if (inst.sg.hasStateTag('idle') && wantsToMove) {
    inst.sg.goToState('walk_start');
  }
}

function OnSleep(inst: Companion): void {
  if (!inst.components.health.IsDead() && !inst.sg.hasStateTag('electrocute')) {
    inst.sg.goToState(inst.sg.hasStateTag('sleeping') ? 'sleeping' : 'sleep');
  }
}

function OnSleepEnter(inst: Companion): void {
  inst.components.locomotor.StopMoving();
  play(inst, 'sleep_pre');
}

function OnWakeEnter(inst: Companion): void {
  inst.components.locomotor.StopMoving();
  play(inst, 'sleep_pst');
  if (inst.components.sleeper.IsAsleep()) {
    inst.components.sleeper.WakeUp();
  }
}

function OnElectrocute(inst: Companion, data: { duration?: number } | undefined): void {
  if (!inst.components.health.IsDead() && !inst.sg.hasStateTag('noelectrocute')) {
    inst.sg.goToState('electrocute', data);
  }
}

function OnElectrocuteEnter(inst: Companion, data: { duration?: number } | undefined): void {
  ClearStatusAilments(inst);
  inst.components.sleeper.WakeUp();
  inst.components.locomotor.StopMoving();
  play(inst, 'shock_loop', true);
  inst.sg.setTimeout(data?.duration ?? 0.8);
  SetContainerCanBeOpened(inst, false);
  inst.PushEvent('startelectrocute');
}

function OnElectrocuteTimeout(inst: Companion): void {
  inst.components.sleeper.WakeUp();
  inst.sg.statemem.not_interrupted = true;
  inst.sg.goToState('electrocute_pst');
}

function OnElectrocuteExit(inst: Companion): void {
  if (!inst.sg.statemem.not_interrupted) {
    SetContainerCanBeOpened(inst, true);
  }
}

function OnAttacked(inst: Companion, data: EventData<'attacked'>): void {
  if (inst.components.health.IsDead() || inst.sg.hasStateTag('devoured')) {
    return;
  }
  if (data?.stimuli === 'electric' && !inst.sg.hasStateTag('noelectrocute')) {
    OnElectrocute(inst, undefined);
    inst.SoundEmitter.PlaySound(inst.sounds.hurt);
  } else if (!inst.sg.hasStateTag('electrocute')) {
    inst.sg.goToState('hit');
    inst.SoundEmitter.PlaySound(inst.sounds.hurt);
  }
}

function State<N extends Name>(
  name: N,
  definition: Omit<Definition<N>, 'name' | 'tags' | 'onenter'>,
  enter: (inst: Companion, data: Parameters<NonNullable<Definition<N>['onenter']>>[1]) => void,
): Definition<N> {
  return { name, tags: CONFIG.stateTags[name], ...definition, onenter: (sg, data) => enter(sg.context, data) };
}

const idle = (inst: Companion) => inst.sg.goToState('idle');
const closeSound = (inst: Companion) => inst.SoundEmitter.PlaySound(inst.sounds.close);
const openSound = (inst: Companion) => inst.SoundEmitter.PlaySound(inst.sounds.open);
function OnCloseExit(inst: Companion): void {
  if (!inst.sg.statemem.muffled && inst.SoundEmitter.PlayingSound('hutchMusic')) {
    inst.SoundEmitter.SetParameter('hutchMusic', 'intensity', 0);
  }
  inst.SoundEmitter.KillSound('loop');
}

function OnCloseMuffleFrame(inst: Companion): void {
  if (inst.SoundEmitter.PlayingSound('hutchMusic')) {
    inst.sg.statemem.muffled = true;
    inst.SoundEmitter.SetParameter('hutchMusic', 'intensity', 0);
  }
  inst.SoundEmitter.KillSound('loop');
}

function CompanionIsPassable(inst: Companion, point: Vector3): boolean {
  return ('hutchWorld' in inst ? inst.hutchWorld : inst.chesterWorld).isPassable(point);
}

const SpawnMoveFx = luaFunction('SpawnMoveFx', (inst: HutchInstance, scale: number): void => {
  const fx = inst.SpawnMoveFx(inst);
  const recent = (inst.sg.mem.recentfx ??= []);
  let variation = 1 + Math.floor(inst.random() * (7 - recent.length));
  while (recent.includes(variation)) {
    variation++;
  }
  if (recent.length >= 4) {
    recent.shift();
  }
  recent.push(variation);
  fx.SetVariation(variation, fx._min_scale + (fx._max_scale - fx._min_scale) * scale);
  fx.copyPosition(inst.getPosition());
});

function OnWalkLaunchFrame(inst: Companion): void {
  inst.SoundEmitter.PlaySound(inst.sounds.boing);
  inst.components.locomotor.RunForward();
  if ('leave_slime' in inst && inst.leave_slime) {
    inst.sg.statemem.slimein = true;
    const last = inst.sg.mem.lastspawnlandingmovefx;
    if (last !== undefined && last + 2 > inst.GetTime()) {
      inst.sg.statemem.slimeout = true;
      SpawnMoveFx(inst, 0.45 + inst.random() * 0.1);
    }
  }
}

function OnWalkSlimeFrame2(inst: Companion): void {
  if ('leave_slime' in inst && inst.sg.statemem.slimeout) {
    SpawnMoveFx(inst, 0.2 + inst.random() * 0.1);
  }
}

function OnWalkSlimeFrame4(inst: Companion): void {
  if ('leave_slime' in inst && inst.sg.statemem.slimeout && inst.random() < 0.7) {
    SpawnMoveFx(inst, 0.1 + inst.random() * 0.1);
  }
}

function OnWalkSlimeFrame7(inst: Companion): void {
  if ('leave_slime' in inst && inst.sg.statemem.slimeout && inst.random() < 0.3) {
    SpawnMoveFx(inst, 0);
  }
}

function OnWalkSlimeFrame10(inst: Companion): void {
  if ('leave_slime' in inst && inst.sg.statemem.slimein && inst.random() < 0.6) {
    SpawnMoveFx(inst, 0.05 + inst.random() * 0.1);
  }
}

function OnWalkSlimeFrame12(inst: Companion): void {
  if ('leave_slime' in inst && inst.sg.statemem.slimein) {
    SpawnMoveFx(inst, 0.25 + inst.random() * 0.1);
  }
}

function OnWalkLandFrame(inst: Companion): void {
  if ('leave_slime' in inst && inst.sg.statemem.slimein) {
    inst.SoundEmitter.PlaySound(inst.sounds.land);
    SpawnMoveFx(inst, 0.8 + inst.random() * 0.2);
    inst.sg.mem.lastspawnlandingmovefx = inst.GetTime();
  }
}

function OnWalkStopLandFrame(inst: Companion): void {
  if ('leave_slime' in inst && inst.sg.statemem.slimein) {
    inst.SoundEmitter.PlaySound(inst.sounds.land);
    SpawnMoveFx(inst, 0.4 + inst.random() * 0.2);
    inst.sg.mem.lastspawnlandingmovefx = inst.GetTime();
  }
}
const transformFx = (inst: Companion) => inst.SpawnTransformFx();
const clap = (inst: Companion) => inst.SoundEmitter.PlaySound('dontstarve/creatures/together/hutch/clap');
const sleepEvents = [Event('animover', sleeponanimover), Event('onwakeup', onwakeup)];

const states: Definition[] = [
  State('init', {}, idle),
  State('idle', { events: [Event('animover', idle)], timeline: Timeline('idle', Pant) }, OnIdle),
  State('death', {}, OnDeath),
  State(
    'open',
    {
      events: [Event('animover', OnOpenAnimationOver)],
      timeline: Timeline('open', openSound),
      onexit: sg => OnOpenExit(sg.context),
    },
    OnOpen,
  ),
  State(
    'open_idle',
    {
      events: [Event('animover', OnOpenAnimationOver)],
      timeline: Timeline('open_idle', Pant),
      onexit: sg => OnOpenExit(sg.context),
    },
    OnOpenIdle,
  ),
  State(
    'close',
    {
      onexit: sg => OnCloseExit(sg.context),
      events: [Event('animover', idle)],
      timeline: Timeline('close', closeSound, OnCloseMuffleFrame),
    },
    inst => play(inst, 'closed'),
  ),
  State(
    'transition',
    {
      onexit: sg => OnTransitionExit(sg.context),
      timeline: Timeline('transition', transformFx, OnTransitionMorphFrame),
      events: [Event('animqueueover', idle)],
    },
    OnTransition,
  ),
  State(
    'morph',
    {
      onexit: sg => OnMorphExit(sg.context),
      timeline: Timeline(
        'morph',
        inst => inst.SoundEmitter.PlaySound('dontstarve/creatures/together/hutch/bounce'),
        clap,
        clap,
        clap,
        transformFx,
        clap,
        OnMorphFrame,
      ),
      events: [Event('animover', idle)],
    },
    OnMorph,
  ),
  State(
    'knockbacklanded',
    {
      onupdate: sg => OnKnockbackUpdate(sg.context),
      onexit: sg => OnKnockbackExit(sg.context),
      timeline: Timeline(
        'knockbacklanded',
        inst => inst.SoundEmitter.PlaySound('dontstarve/movement/bodyfall_dirt'),
        inst => {
          inst.sg.statemem.landed = true;
          inst.sg.removeStateTag('nointerrupt');
          inst.sg.removeStateTag('jumping');
        },
      ),
      ontimeout: sg => sg.goToState('idle', true),
    },
    OnKnockbackLanded,
  ),
  State(
    'devoured',
    {
      onupdate: sg => OnDevouredUpdate(sg.context),
      onexit: sg => OnDevouredExit(sg.context),
      events: [Event('spitout', OnSpitout)],
    },
    OnDevoured,
  ),
  State('walk_start', { events: [Event('animover', walkonanimover)] }, OnWalkStart),
  State(
    'walk',
    {
      timeline: Timeline(
        'walk',
        OnWalkLaunchFrame,
        OnWalkSlimeFrame2,
        OnWalkSlimeFrame4,
        OnWalkSlimeFrame7,
        OnWalkSlimeFrame10,
        OnWalkSlimeFrame12,
        OnWalkLandFrame,
        inst => {
          inst.PlayFootstep();
          inst.components.locomotor.WalkForward();
        },
      ),
      ontimeout: sg => walkontimeout(sg.context),
    },
    OnWalk,
  ),
  State(
    'walk_stop',
    { events: [Event('animqueueover', idleonanimover)], timeline: Timeline('walk_stop', OnWalkStopLandFrame) },
    OnWalkStop,
  ),
  State('sleep', { events: sleepEvents, timeline: Timeline('sleep', closeSound) }, OnSleepEnter),
  State('sleeping', { events: sleepEvents }, onentersleeping),
  State('wake', { events: [Event('animover', idleonanimover)], timeline: Timeline('wake', openSound) }, OnWakeEnter),
  State('hit', { events: [Event('animover', idleonanimover)] }, inst => {
    inst.components.locomotor.StopMoving();
    play(inst, 'hit');
  }),
  State(
    'electrocute',
    {
      ontimeout: sg => OnElectrocuteTimeout(sg.context),
      onexit: sg => OnElectrocuteExit(sg.context),
    },
    OnElectrocuteEnter,
  ),
  State(
    'electrocute_pst',
    {
      onexit: sg => SetContainerCanBeOpened(sg.context, true),
      events: [Event('animover', idleonanimover)],
    },
    inst => {
      inst.components.locomotor.StopMoving();
      play(inst, 'shock_pst');
    },
  ),
];

export function CreateChesterGraph(inst: Companion, scheduler: GameTimeScheduler): ChesterGraph {
  const sg = new ChesterGraph(inst, states, [], scheduler);
  sg.listenForEvent('step', () => onstep(inst));
  sg.listenForEvent('locomote', () => OnLocomote(inst));
  sg.listenForEvent('gotosleep', () => OnSleep(inst));
  sg.listenForEvent('electrocute', data => OnElectrocute(inst, data));
  sg.listenForEvent('attacked', data => OnAttacked(inst, data));
  sg.listenForEvent('morph', data => sg.goToState('morph', data.morphfn));
  sg.listenForEvent('knockback', data => {
    if (!inst.components.health.IsDead()) {
      sg.goToState('knockbacklanded', data);
    }
  });
  sg.listenForEvent('devoured', data => {
    if (!inst.components.health.IsDead() && data?.attacker.isValid()) {
      sg.goToState('devoured', data);
    }
  });
  sg.listenForEvent('death', () => {
    if (!sg.hasStateTag('dead') && sg.stateName !== 'death') {
      sg.goToState('death');
    }
  });
  return sg;
}
