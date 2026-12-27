import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import type { CombatInst } from '../../componets/src/combat';
import type { EventData } from '../../componets/src/entityEvents';
import { luaFunction } from '../../componets/src/luaTrace';
import type { BeeGuardInstance } from '../../prefab/src/beeguard';
import type { BeeQueenInstance as Inst } from '../../prefab/src/beequeen';
import { BEEQUEEN_CONFIG as CONFIG } from '../../prefab/src/generated/beequeen.schema';
import { LandFlyingCreature, RaiseFlyingCreature } from '../../prefab/src/ocean_util';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { CommonHandlers, CommonStates, oncorpsedeathanimover, type HitReactSkipCooldownFn } from './commonstates';
import { EventHandler, FRAMES, State, StateGraphInstance, TimeEvent, type StateDefinition } from './stategraph';

/**
 * stategraphs/SGbeequeen.lua. Not ported: CommonHandlers.OnCorpseChomped (Lua 127) and the corpse prefab's states of
 * AddCorpseStates, as no beequeencorpse is made; DynamicShadow (Lua 285, 324); Transform:SetNoFaced and SetSixFaced
 * around emerge (Lua 229, 263), as its one clip draws every facing alike.
 */
export type BeeQueenStateName =
  | 'init'
  | 'idle'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'emerge'
  | 'flyaway'
  | 'hit'
  | 'death'
  | 'screech'
  | 'attack'
  | 'spawnguards'
  | 'focustarget'
  | 'focustarget_loop'
  | 'focustarget_loop2'
  | 'focustarget_pst'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'corpse';
type Name = BeeQueenStateName;

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface BeeQueenSpec {
  mem: {
    // sg.statemem
    vel: Vector3;
    doattack: boolean;
    target: CombatInst;
    variation: number;
    ended: boolean;
    // sg.statemem of commonstates.lua
    continuesleeping: boolean;
    exitingSleep: boolean;
    thawing: boolean;
    data: unknown;
    fx: unknown;
    not_interrupted: boolean;
    // sg.mem
    wantstoscreech: boolean;
    wantstoflyaway: boolean;
    wantstospawnguards: boolean;
    wantstofocustarget: boolean;
    wantstododge: boolean;
    wantstoalert: boolean;
    focuscount: number;
    focustargets: PrefabInstance[];
    is_corpse: boolean;
    // sg.mem of commonstates.lua
    sleeping: boolean;
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  };
  data: { death: EventData<'death'> | undefined };
  action: import('./bufferedaction').BufferedAction;
}

export type BeeQueenStateGraph = StateGraphInstance<Inst, Name, BeeQueenSpec>;
type Callback = (inst: Inst) => void;
const { clips, tuning: TUNING } = CONFIG;

/** TimeEvent(frame * FRAMES, fn). */
const Frame = (frame: number, fn: Callback) => TimeEvent<Inst, Name, BeeQueenSpec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, BeeQueenSpec>>[1]) =>
  EventHandler<Inst, Name, E, BeeQueenSpec>(name, fn);
/** CommonHandlers.OnNoSleepTimeEvent(frame * FRAMES, fn). */
const NoSleepFrame = (frame: number, fn: Callback) =>
  CommonHandlers.OnNoSleepTimeEvent<Inst, Name, BeeQueenSpec>(frame * FRAMES, fn);
const NoSleepAnimOver = (next: Name) => CommonHandlers.OnNoSleepAnimOver<Inst, Name, BeeQueenSpec>(next);
/** EventHandler("animover", ...) to `next` once AnimDone. */
const animover = (next: Name) =>
  Event('animover', inst => {
    if (inst.AnimState.AnimDone()) {
      inst.sg.goToState(next);
    }
  });

type BeeQueenSound = 'attack' | 'attack_pre' | 'breath' | 'enter' | 'hit' | 'sleep' | 'spawn' | 'taunt';
/** inst.SoundEmitter:PlaySound("dontstarve/creatures/together/bee_queen/" .. event). */
const sound =
  (event: BeeQueenSound): Callback =>
  inst =>
    inst.SoundEmitter.PlaySound(`dontstarve/creatures/together/bee_queen/${event}`);

const SHAKE_DIST = dstUnitsToWorld(30);
const FOCUSTARGET_RANGE = dstUnitsToWorld(TUNING.BEEQUEEN_FOCUSTARGET_RANGE);
const GUARD_RANGE = dstUnitsToWorld(TUNING.BEEGUARD_GUARD_RANGE);
const DEGREES = Math.PI / 180;

// Lua 4-5
const FOCUSTARGET_MUST_TAGS = ['_combat', '_health'];
const FOCUSTARGET_CANT_TAGS = ['INLIMBO', 'player', 'bee', 'notarget', 'invisible', 'flight'];

// Lua 7-9
const ShakeIfClose = luaFunction('ShakeIfClose', (inst: Inst): void => {
  inst.shakeCamera?.(inst.getPosition(), 0.5, 0.02, 0.15, SHAKE_DIST);
});

// Lua 11-13
const StartFlapping = luaFunction('StartFlapping', (inst: Inst): void => {
  inst.SoundEmitter.PlaySound(...CONFIG.flyingSound);
});

// Lua 15-19
const RestoreFlapping = luaFunction('RestoreFlapping', (inst: Inst): void => {
  if (!inst.SoundEmitter.PlayingSound('flying')) {
    StartFlapping(inst);
  }
});

// Lua 21-23
const StopFlapping = luaFunction('StopFlapping', (inst: Inst): void => {
  inst.SoundEmitter.KillSound('flying');
});

// Lua 25-28
const DoScreech = luaFunction('DoScreech', (inst: Inst): void => {
  inst.shakeCamera?.(inst.getPosition(), 1, 0.015, 0.3, SHAKE_DIST);
  sound('taunt')(inst);
});

// Lua 30-33
const DoScreechAlert = luaFunction('DoScreechAlert', (inst: Inst): void => {
  inst.components.epicscare.Scare(5);
  inst.components.commander.AlertAllSoldiers();
});

// Lua 37-40
const ChooseAttack = luaFunction('ChooseAttack', (inst: Inst): boolean => {
  inst.sg.goToState('attack');
  return true;
});

// Lua 42-68
const FaceTarget = luaFunction('FaceTarget', (inst: Inst): void => {
  let target = inst.components.combat.target as PrefabInstance | undefined;
  const { focustargets } = inst.sg.mem;
  if (focustargets !== undefined) {
    let mindistsq = Infinity;
    for (let i = focustargets.length - 1; i >= 0; i--) {
      const v = focustargets[i];
      const { health } = v.components as { health?: { IsDead(): boolean } };
      if (v.isValid() && health !== undefined && !health.IsDead() && !v.hasTag('playerghost')) {
        const distsq = inst.GetDistanceSqToInst(v);
        if (distsq < mindistsq) {
          mindistsq = distsq;
          target = v;
        }
      } else {
        focustargets.splice(i, 1);
        if (focustargets.length <= 0) {
          inst.sg.mem.focustargets = undefined;
          break;
        }
      }
    }
  }
  if (target !== undefined && target.isValid()) {
    inst.ForceFacePoint(target.getPosition());
  }
});

// Lua 72-77. No skipping when it is dodging (hit_recovery increased).
const hit_recovery_skip_cooldown_fn: HitReactSkipCooldownFn = luaFunction(
  'hit_recovery_skip_cooldown_fn',
  (inst: Parameters<HitReactSkipCooldownFn>[0]): boolean =>
    inst.hit_recovery === TUNING.BEEQUEEN_HIT_RECOVERY &&
    inst.components.combat!.InCooldown() &&
    inst.sg.hasStateTag('idle'),
);

/** The loops over commander:GetAllSoldiers() that call v:FocusTarget(target). */
const focusSoldiers = (inst: Inst, target: PrefabInstance | undefined): void => {
  for (const v of inst.components.commander.GetAllSoldiers() as BeeGuardInstance[]) {
    v.FocusTarget(v, target);
  }
};
/** The timelines' end of a "nosleep" and "nofreeze" stretch. */
const interruptible = (frame: number) =>
  NoSleepFrame(frame, inst => {
    inst.sg.removeStateTag('busy');
    inst.sg.removeStateTag('nosleep');
    inst.sg.removeStateTag('nofreeze');
  });
const caninterrupt = (frame: number) =>
  NoSleepFrame(frame, inst => {
    inst.sg.addStateTag('caninterrupt');
    inst.sg.removeStateTag('nosleep');
    inst.sg.removeStateTag('nofreeze');
  });
/** The end of focustarget_pst, at frame 23 or interrupted before it. */
const endFocus: Callback = inst => {
  inst.components.sanityaura.aura = 0;
  focusSoldiers(inst, undefined);
  inst.BoostCommanderRange(inst, false);
};

// Lua 480-531: spawnguards' frame 16.
const spawnGuards = luaFunction('spawnguards.timeline', (inst: Inst): void => {
  inst.sg.mem.wantstospawnguards = undefined;
  if (inst.spawnguards_chain < inst.spawnguards_maxchain) {
    inst.spawnguards_chain = inst.spawnguards_chain + 1;
  } else {
    inst.spawnguards_chain = 0;
    inst.components.timer.StartTimer('spawnguards_cd', inst.spawnguards_cd);
  }

  const { commander } = inst.components;
  const oldnum = commander.GetNumSoldiers();
  const { x, z } = inst.getPosition();
  const rot = inst.rotation;
  const { BEEQUEEN_MIN_GUARDS_PER_SPAWN: min, BEEQUEEN_MAX_GUARDS_PER_SPAWN: max } = TUNING;
  let num = inst.randomInt(min, max);
  if (num + oldnum > TUNING.BEEQUEEN_TOTAL_GUARDS) {
    num = Math.max(min, TUNING.BEEQUEEN_TOTAL_GUARDS - oldnum);
  }
  let drot = 360 / num;
  for (let i = 1; i <= num; i++) {
    const minion = inst.SpawnGuard(inst.getPosition());
    let angle = rot + i * drot;
    const radius = minion.getPhysicsRadius(0);
    minion.setRotation(angle);
    angle = -angle * DEGREES;
    minion.setPosition(x + radius * Math.cos(angle), 0, z + radius * Math.sin(angle));
    minion.OnSpawnedGuard(minion, inst);
  }

  if (oldnum > 0) {
    const soldiers = commander.GetAllSoldiers() as BeeGuardInstance[];
    num = soldiers.length;
    drot = 360 / num;
    for (let i = 1; i <= num; i++) {
      const angle = -(rot + i * drot) * DEGREES;
      const xoffs = GUARD_RANGE * Math.cos(angle);
      const zoffs = GUARD_RANGE * Math.sin(angle);
      let mindistsq = Infinity;
      let closest = 0;
      for (const [i2, v] of soldiers.entries()) {
        const offset = v.components.knownlocations.GetLocation('queenoffset');
        if (offset !== undefined) {
          const distsq = (xoffs - offset.x) ** 2 + (zoffs - offset.z) ** 2;
          if (distsq < mindistsq) {
            mindistsq = distsq;
            closest = i2;
          }
        }
      }
      soldiers
        .splice(closest, 1)[0]
        .components.knownlocations.RememberLocation('queenoffset', new Vector3(xoffs, 0, zoffs), false);
    }
  }
});

// Lua 580-659: focustarget's frame 18.
const focusTarget = luaFunction('focustarget.timeline', (inst: Inst): void => {
  const { commander, timer, grouptargeter, combat } = inst.components;
  inst.sg.mem.wantstofocustarget = undefined;
  inst.sg.mem.focuscount = 0;
  inst.sg.mem.focustargets = undefined;
  timer.StartTimer('focustarget_cd', inst.focustarget_cd);

  const soldiers = commander.GetAllSoldiers() as BeeGuardInstance[];
  if (soldiers.length > 0) {
    const players: PrefabInstance[] = [];
    for (const k of grouptargeter.GetTargets().keys()) {
      if (inst.IsNear(k, FOCUSTARGET_RANGE)) {
        players.push(k);
      }
    }
    const maxtargets = Math.max(1, Math.floor(soldiers.length / TUNING.BEEGUARD_SQUAD_SIZE));
    const targets: PrefabInstance[] = [];
    for (let i = 1; i <= maxtargets; i++) {
      if (players.length > 0) {
        targets.push(players.splice(inst.randomInt(1, players.length) - 1, 1)[0]);
      } else {
        const target = combat.target as PrefabInstance | undefined;
        if (target !== undefined && !target.hasTag('player')) {
          targets.push(target);
        }
        break;
      }
    }
    if (targets.length < maxtargets) {
      for (const v of inst.TheSim.FindEntities(
        inst.getPosition(),
        FOCUSTARGET_RANGE,
        FOCUSTARGET_MUST_TAGS,
        FOCUSTARGET_CANT_TAGS,
      )) {
        const { combat: theirs, health } = (v as unknown as CombatInst).components;
        if ((theirs!.target as unknown) === inst && !health!.IsDead()) {
          targets.push(v as PrefabInstance);
          if (targets.length >= maxtargets) {
            break;
          }
        }
      }
    }
    if (targets.length > 1) {
      const sorted = soldiers.map(v => {
        const dists = targets.map(v1 => v.GetDistanceSqToInst(v1));
        const totaldist = dists.reduce((sum, distsq) => sum + distsq, 0);
        return { inst: v, scores: dists.map(distsq => distsq / totaldist) };
      });
      for (const [i, v] of targets.entries()) {
        sorted.sort((a, b) => a.scores[i] - b.scores[i]);
        const squadsize = Math.max(sorted.length / (targets.length - i));
        for (let i1 = 1; i1 <= squadsize; i1++) {
          const { inst: guard } = sorted.shift()!;
          guard.FocusTarget(guard, v);
        }
      }
      inst.sg.mem.focustargets = targets;
      inst.BoostCommanderRange(inst, true);
    } else if (targets.length > 0) {
      for (const v of soldiers) {
        v.FocusTarget(v, targets[0]);
      }
      inst.sg.mem.focustargets = targets;
      inst.BoostCommanderRange(inst, true);
    }
  }
});

const states: StateDefinition<Inst, Name, BeeQueenSpec>[] = [
  // Lua 133-171
  State<Inst, Name, BeeQueenSpec>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      const { mem } = inst.sg;
      if (mem.wantstoscreech) {
        inst.sg.goToState('screech');
      } else if (mem.wantstoflyaway) {
        inst.sg.goToState('flyaway');
      } else if (mem.sleeping) {
        inst.sg.goToState('sleep');
      } else if (mem.focuscount !== undefined) {
        inst.sg.goToState('focustarget_loop');
      } else if (mem.wantstospawnguards) {
        inst.sg.goToState('spawnguards');
      } else if (mem.wantstofocustarget) {
        inst.sg.goToState('focustarget');
      } else {
        inst.physics.Stop();
        inst.AnimState.PlayAnimation(clips.idle_loop.name);
      }
    },
    timeline: [Frame(0, sound('breath'))],
    events: [animover('idle')],
  }),

  // Lua 173-190
  State<Inst, Name, BeeQueenSpec>({
    name: 'walk_start',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation(clips.walk_pre.name);
    },
    events: [animover('walk')],
  }),

  // Lua 192-216
  State<Inst, Name, BeeQueenSpec>({
    name: 'walk',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation(clips.walk_loop.name);
    },
    timeline: [Frame(0, sound('breath'))],
    events: [animover('walk')],
  }),

  // Lua 218-235
  State<Inst, Name, BeeQueenSpec>({
    name: 'walk_stop',
    tags: ['canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.walk_pst.name);
    },
    events: [animover('idle')],
  }),

  // Lua 237-276
  State<Inst, Name, BeeQueenSpec>({
    name: 'emerge',
    tags: ['busy', 'nosleep', 'nofreeze', 'noattack', 'noelectrocute'],
    onenter: inst => {
      StopFlapping(inst);
      inst.components.locomotor.StopMoving();
      inst.components.health.SetInvincible(true);
      inst.AnimState.PlayAnimation(clips.enter.name);
      sound('enter')(inst);
      inst.sg.mem.wantstoscreech = true;
    },
    timeline: [
      Frame(4, ShakeIfClose),
      Frame(31, DoScreech),
      Frame(32, DoScreechAlert),
      Frame(35, StartFlapping),
      NoSleepFrame(54, inst => {
        for (const tag of ['busy', 'nosleep', 'nofreeze', 'noattack', 'noelectrocute']) {
          inst.sg.removeStateTag(tag);
        }
      }),
    ],
    events: [NoSleepAnimOver('screech')],
    onexit: inst => {
      RestoreFlapping(inst);
      inst.components.health.SetInvincible(false);
    },
  }),

  // Lua 278-327
  State<Inst, Name, BeeQueenSpec>({
    name: 'flyaway',
    tags: ['busy', 'nosleep', 'nofreeze', 'flight', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.components.health.SetInvincible(true);
      inst.AnimState.PlayAnimation(clips.walk_pre.name);
      inst.AnimState.PushAnimation(clips.walk_loop.name);
      inst.StopHoney(inst);
      const x = inst.random() * 4;
      inst.sg.statemem.vel = new Vector3(x, 7 + inst.random() * 2, 0);
    },
    onupdate: inst => {
      const { x, y, z } = inst.sg.statemem.vel!;
      inst.physics.SetMotorVel(dstUnitsToWorld(x), dstUnitsToWorld(y), dstUnitsToWorld(z));
    },
    timeline: [
      TimeEvent<Inst, Name, BeeQueenSpec>(0.3, inst => {
        if (inst.sg.mem.focuscount !== undefined) {
          inst.sg.mem.focuscount = undefined;
          inst.sg.mem.focustargets = undefined;
          endFocus(inst);
        }
        inst.components.commander.PushEventToAllSoldiers('flee');
      }),
      TimeEvent<Inst, Name, BeeQueenSpec>(3.5, inst => inst.remove()),
    ],
    onexit: inst => {
      //Should NOT happen!
      if (inst.sg.mem.focuscount !== undefined) {
        inst.components.sanityaura.aura = -TUNING.SANITYAURA_HUGE;
      }
      inst.components.health.SetInvincible(false);
      inst.StartHoney(inst);
    },
  }),

  // Lua 329-372
  State<Inst, Name, BeeQueenSpec>({
    name: 'hit',
    tags: ['hit', 'busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.hit.name);
      sound('hit')(inst);
      CommonHandlers.UpdateHitRecoveryDelay(inst);
    },
    timeline: [
      Frame(10, inst => {
        if (inst.sg.statemem.doattack) {
          if (!inst.components.health.IsDead() && ChooseAttack(inst)) {
            return;
          }
          inst.sg.statemem.doattack = undefined;
        }
        inst.sg.removeStateTag('busy');
      }),
    ],
    events: [
      Event('doattack', inst => {
        inst.sg.statemem.doattack = true;
      }),
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          if (inst.sg.statemem.doattack && ChooseAttack(inst)) {
            return;
          }
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),

  // Lua 374-430
  State<Inst, Name, BeeQueenSpec, 'death'>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      // Not ported (Lua 379): sg.mem.is_corpse, as no beequeencorpse is made.
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.death.name);
      inst.addTag('NOCLICK');
      StopFlapping(inst);
      inst.StopHoney(inst);
    },
    events: [Event('animover', inst => oncorpsedeathanimover(inst))],
    timeline: [
      Frame(14, DoScreech),
      Frame(15, DoScreechAlert),
      Frame(28, inst => {
        LandFlyingCreature(inst);
        inst.components.sanityaura.aura = 0;
        inst.SoundEmitter.PlaySound('dontstarve/bee/beehive_hit');
        ShakeIfClose(inst);
        if (inst.persists) {
          inst.persists = false;
          inst.DropDeathLoot();
          // Not ported (Lua 400-402): hivebase.queenkilled, as the beequeenhive base is missing.
          // if inst.hivebase ~= nil then
          //     inst.hivebase.queenkilled = true
          // end
        }
      }),
      TimeEvent<Inst, Name, BeeQueenSpec>(3, inst => {
        if (inst.sg.mem.focuscount !== undefined) {
          inst.sg.mem.focuscount = undefined;
          inst.sg.mem.focustargets = undefined;
          focusSoldiers(inst, undefined);
          inst.BoostCommanderRange(inst, false);
        }
      }),
      TimeEvent<Inst, Name, BeeQueenSpec>(5, inst => {
        inst.erosion.start();
        RaiseFlyingCreature(inst);
      }),
    ],
    onexit: inst => {
      //Should NOT happen!
      if (inst.sg.mem.focuscount !== undefined) {
        inst.components.sanityaura.aura = -TUNING.SANITYAURA_HUGE;
      }
      inst.removeTag('NOCLICK');
      StartFlapping(inst);
      inst.StartHoney(inst);
    },
  }),

  // Lua 432-460
  State<Inst, Name, BeeQueenSpec>({
    name: 'screech',
    tags: ['screech', 'busy', 'nosleep', 'nofreeze'],
    onenter: inst => {
      FaceTarget(inst);
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.screech.name);
      inst.sg.mem.wantstoscreech = undefined;
    },
    timeline: [
      Frame(8, DoScreech),
      Frame(9, DoScreechAlert),
      Frame(33, DoScreech),
      Frame(34, DoScreechAlert),
      interruptible(57),
    ],
    events: [NoSleepAnimOver('idle')],
  }),

  // Lua 462-493
  State<Inst, Name, BeeQueenSpec>({
    name: 'attack',
    tags: ['attack', 'busy', 'nosleep', 'nofreeze'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.atk.name);
      inst.components.combat.StartAttack();
      inst.sg.statemem.target = inst.components.combat.target;
    },
    timeline: [
      Frame(0, sound('attack_pre')),
      Frame(14, inst => {
        sound('attack')(inst);
        inst.components.combat.DoAttack(inst.sg.statemem.target);
      }),
      interruptible(23),
    ],
    events: [NoSleepAnimOver('idle')],
  }),

  // Lua 495-567
  State<Inst, Name, BeeQueenSpec>({
    name: 'spawnguards',
    tags: ['spawnguards', 'busy', 'nosleep', 'nofreeze'],
    onenter: inst => {
      FaceTarget(inst);
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.spawn.name);
      sound('spawn')(inst);
    },
    timeline: [Frame(16, spawnGuards), interruptible(32)],
    events: [NoSleepAnimOver('idle')],
  }),

  // Lua 569-677
  State<Inst, Name, BeeQueenSpec>({
    name: 'focustarget',
    tags: ['focustarget', 'busy', 'nosleep', 'nofreeze'],
    onenter: inst => {
      FaceTarget(inst);
      inst.components.sanityaura.aura = -TUNING.SANITYAURA_HUGE;
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.command2.name);
    },
    timeline: [
      Frame(8, DoScreech),
      Frame(9, DoScreechAlert),
      Frame(11, sound('attack_pre')),
      Frame(18, focusTarget),
      caninterrupt(25),
    ],
    events: [NoSleepAnimOver('focustarget_loop')],
    onexit: inst => {
      if (inst.sg.mem.focuscount === undefined) {
        inst.components.sanityaura.aura = 0;
      }
    },
  }),

  // Lua 679-726
  State<Inst, Name, BeeQueenSpec>({
    name: 'focustarget_loop',
    tags: ['focustarget', 'busy', 'nosleep', 'nofreeze'],
    onenter: inst => {
      FaceTarget(inst);
      inst.components.sanityaura.aura = -TUNING.SANITYAURA_HUGE;
      const focuscount = inst.sg.mem.focuscount!;
      if (
        focuscount >= 3 ||
        inst.sg.mem.focustargets === undefined ||
        inst.components.commander.GetNumSoldiers() <= 0
      ) {
        inst.sg.goToState('focustarget_pst');
      } else {
        inst.sg.statemem.variation = (focuscount % 2) + 1;
        inst.sg.mem.focuscount = focuscount + 1;
        inst.components.locomotor.StopMoving();
        if (inst.sg.statemem.variation > 1) {
          inst.sg.goToState('focustarget_loop2');
        } else {
          inst.AnimState.PlayAnimation(clips.command1.name);
        }
      }
    },
    timeline: [
      Frame(6, sound('attack_pre')),
      Frame(7, DoScreech),
      Frame(8, DoScreechAlert),
      Frame(20, sound('attack_pre')),
      Frame(22, DoScreech),
      Frame(23, DoScreechAlert),
      caninterrupt(35),
    ],
    events: [NoSleepAnimOver('focustarget_loop')],
  }),

  // Lua 728-755
  State<Inst, Name, BeeQueenSpec>({
    name: 'focustarget_loop2',
    tags: ['focustarget', 'busy', 'nosleep', 'nofreeze'],
    onenter: inst => inst.AnimState.PlayAnimation(clips.command2.name),
    timeline: [Frame(8, DoScreech), Frame(9, DoScreechAlert), Frame(11, sound('attack_pre')), caninterrupt(25)],
    events: [NoSleepAnimOver('focustarget_loop')],
  }),

  // Lua 757-808
  State<Inst, Name, BeeQueenSpec>({
    name: 'focustarget_pst',
    tags: ['focustarget', 'busy', 'nosleep', 'nofreeze'],
    onenter: inst => {
      inst.sg.mem.focuscount = undefined;
      inst.sg.mem.focustargets = undefined;
      if (inst.components.commander.GetNumSoldiers() <= 0) {
        inst.sg.statemem.ended = true;
        inst.components.sanityaura.aura = 0;
        inst.BoostCommanderRange(inst, false);
        inst.sg.goToState('idle');
      } else {
        inst.components.locomotor.StopMoving();
        inst.AnimState.PlayAnimation(clips.command3.name);
      }
    },
    timeline: [
      Frame(8, DoScreech),
      Frame(9, DoScreechAlert),
      Frame(19, sound('attack_pre')),
      Frame(23, inst => {
        inst.sg.statemem.ended = true;
        endFocus(inst);
      }),
      interruptible(32),
    ],
    events: [NoSleepAnimOver('idle')],
    onexit: inst => {
      if (!inst.sg.statemem.ended) {
        endFocus(inst);
      }
    },
  }),
];

// Lua 811-817
const CleanupIfSleepInterrupted = luaFunction('CleanupIfSleepInterrupted', (inst: Inst): void => {
  if (!inst.sg.statemem.continuesleeping) {
    RestoreFlapping(inst);
    inst.StartHoney(inst);
  }
  RaiseFlyingCreature(inst);
});
// Lua 818-861
CommonStates.AddSleepExStates<Inst, Name, BeeQueenSpec>(
  states,
  {
    starttimeline: [
      Frame(8, StopFlapping),
      Frame(28, inst => {
        inst.sg.removeStateTag('caninterrupt');
        inst.components.sanityaura.aura = 0;
        LandFlyingCreature(inst);
      }),
      Frame(31, inst => {
        inst.SoundEmitter.PlaySound('dontstarve/bee/beehive_hit');
        inst.StopHoney(inst);
        ShakeIfClose(inst);
      }),
    ],
    waketimeline: [
      Frame(19, StartFlapping),
      NoSleepFrame(24, inst => {
        inst.sg.removeStateTag('busy');
        inst.sg.removeStateTag('nosleep');
        RaiseFlyingCreature(inst);
      }),
    ],
  },
  {
    onsleep: inst => {
      inst.sg.addStateTag('caninterrupt');
      inst.sg.mem.wantstododge = true;
      inst.sg.mem.wantstoalert = true;
    },
    onexitsleep: CleanupIfSleepInterrupted,
    onsleeping: inst => {
      sound('sleep')(inst);
      LandFlyingCreature(inst);
    },
    onexitsleeping: CleanupIfSleepInterrupted,
    onwake: inst => {
      StopFlapping(inst);
      inst.StartHoney(inst);
      LandFlyingCreature(inst);
    },
    onexitwake: inst => {
      RestoreFlapping(inst);
      RaiseFlyingCreature(inst);
    },
  },
);

// Lua 863-870
const OnOverrideFrozenSymbols = luaFunction('OnOverrideFrozenSymbols', (inst: Inst): void => {
  inst.components.sanityaura.aura = 0;
  StopFlapping(inst);
  inst.StopHoney(inst);
  inst.sg.mem.wantstododge = true;
  inst.sg.mem.wantstoalert = true;
  LandFlyingCreature(inst);
});
// Lua 871-875
const OnClearFrozenSymbols = luaFunction('OnClearFrozenSymbols', (inst: Inst): void => {
  StartFlapping(inst);
  inst.StartHoney(inst);
  RaiseFlyingCreature(inst);
});
// Lua 876-880
CommonStates.AddFrozenStates<Inst, Name, BeeQueenSpec>(states, OnOverrideFrozenSymbols, OnClearFrozenSymbols);
CommonStates.AddElectrocuteStates<Inst, Name, BeeQueenSpec>(states);
CommonStates.AddInitState<Inst, Name, BeeQueenSpec>(states, 'idle');
CommonStates.AddCorpseStates<Inst, Name, BeeQueenSpec>(states);

/** The screech, spawnguards and focustarget handlers: now, or from idle when it is busy with something else. */
const wants = (
  name: 'screech' | 'spawnguards' | 'focustarget',
  key: 'wantstoscreech' | 'wantstospawnguards' | 'wantstofocustarget',
) =>
  Event(name, inst => {
    if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
      inst.sg.goToState(name);
    } else if (!inst.sg.hasStateTag(name)) {
      inst.sg.mem[key] = true;
    }
  });

/** StateGraph("beequeen", states, events, "init"), Lua 79-128 and 882. */
export function BeeQueenStateGraph(inst: Inst): BeeQueenStateGraph {
  const sg = new StateGraphInstance<Inst, Name, BeeQueenSpec>(inst, states, []);
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, BeeQueenSpec>(false, true),
    CommonHandlers.OnDeath<Inst, Name, BeeQueenSpec>(),
    CommonHandlers.OnFreeze<Inst, Name, BeeQueenSpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, BeeQueenSpec>(),
    CommonHandlers.OnSleepEx<Inst, Name, BeeQueenSpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, BeeQueenSpec>(),
    Event('doattack', inst => {
      if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
        ChooseAttack(inst);
      }
    }),
    Event('attacked', (inst, data) => {
      if (inst.components.health && !inst.components.health.IsDead()) {
        if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as never)) {
          return;
        } else if (
          (!inst.sg.hasStateTag('busy') || inst.sg.hasStateTag('caninterrupt')) &&
          !CommonHandlers.HitRecoveryDelay(
            inst,
            undefined,
            TUNING.BEEQUEEN_MAX_STUN_LOCKS,
            hit_recovery_skip_cooldown_fn,
          )
        ) {
          inst.sg.goToState('hit');
        }
      }
    }),
    wants('screech', 'wantstoscreech'),
    wants('spawnguards', 'wantstospawnguards'),
    wants('focustarget', 'wantstofocustarget'),
    Event('flee', inst => {
      if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
        inst.sg.goToState('flyaway');
      } else {
        inst.sg.mem.wantstoflyaway = true;
      }
    }),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('init');
  return sg;
}
