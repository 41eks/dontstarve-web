import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { GetTime } from '@dontstarve-web/signals';
import { DEGREES } from '../../behaviours/src/simutil';
import { isValidInst, type CombatInst } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import { COLLISION } from '../../componets/src/physicsState';
import { DiffAngle } from '../../prefab/src/simutil';
import { SHADOWTHRALL_HANDS_CONFIG as CONFIG } from '../../prefab/src/generated/shadowthrall_hands.schema';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { ShadowThrallHandsInstance as Inst } from '../../prefab/src/shadowthrall_hands';
import type { ShadowThrallTeammate } from '../../prefab/src/shadowthrall_horns';
import {
  RemovePhysicsColliders,
  ToggleOffCharacterCollisions,
  ToggleOnCharacterCollisions,
  type PassThroughMem,
} from '../../prefab/src/standardcomponents';
import { CommonHandlers, CommonStates, type FallMem } from './commonstates';
import { EventHandler, FRAMES, State, StateGraphInstance, TimeEvent, type StateDefinition } from './stategraph';
import { TheSim } from '../../prefab/src/TheSim';

/**
 * stategraphs/SGshadowthrall_hands.lua.
 */
export type ShadowThrallHandsStateName =
  | 'idle'
  | 'spawndelay'
  | 'spawn'
  | 'death'
  | 'hit'
  | 'run_start'
  | 'run'
  | 'run_stop'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'abyss_fall'
  | 'abyss_drop';
type Name = ShadowThrallHandsStateName;

/** The doattack event's data, as ChooseAttack reads it. */
type DoAttackData = { readonly target?: CombatInst } | undefined;
/** What run_start hands to the first run: whether the locomotor has stopped or walks. */
interface RunData {
  readonly stop: boolean | undefined;
  readonly walk: boolean | undefined;
}

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface Spec {
  mem: PassThroughMem &
    Required<FallMem> & {
      // sg.statemem
      spawning: boolean;
      doattack: DoAttackData;
      stop: boolean;
      walk: boolean;
      running: boolean;
      loops: number;
      targets: Set<PrefabInstance>;
      targethit: boolean;
      /** Only a horns devours: the teammates read each other's graphs alike. */
      devoured: CombatInst;
      // sg.statemem of commonstates.lua
      thawing: boolean;
      data: unknown;
      fx: unknown;
      not_interrupted: boolean;
      // sg.mem
      lastattack: number;
      lastfootstep: number;
      nextwalkvocal: number;
      // sg.mem of commonstates.lua
      burn_on_electrocute: boolean;
      noelectrocute: boolean;
      nocorpse: boolean;
    };
  data: {
    spawndelay: number | undefined;
    /** The first loop's stop and walk, or the count of the loops before a repeated one. */
    run: RunData | number;
    /** Whether the run reached its hits. */
    run_stop: boolean;
  };
  action: import('./bufferedaction').BufferedAction;
}

export type ShadowThrallHandsStateGraph = StateGraphInstance<Inst, Name, Spec>;
type Callback = (inst: Inst) => void;
const { clips } = CONFIG;

/** FrameEvent(frame, fn). */
const FrameEvent = (frame: number, fn: Callback) => TimeEvent<Inst, Name, Spec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, Spec>>[1]) =>
  EventHandler<Inst, Name, E, Spec>(name, fn);

// Lua 3-21
export const ChooseAttack = luaFunction('ChooseAttack', (inst: Inst, data: DoAttackData): boolean => {
  const horns = inst.components.entitytracker.GetEntity('horns');
  if (horns !== undefined && horns.sg !== undefined && horns.sg.hasStateTag('attack')) {
    return false;
  }
  const wings = inst.components.entitytracker.GetEntity('wings');
  if (wings !== undefined && wings.sg !== undefined && wings.sg.hasStateTag('attack')) {
    return false;
  }

  if (data !== undefined && data.target !== undefined && isValidInst(data.target)) {
    if (!inst.sg.hasStateTag('running')) {
      inst.FacePoint(data.target.getPosition());
      inst.sg.goToState('run_start');
      return true;
    }
  }
  return false;
});

// Lua 25-29
const ondoattack = (inst: Inst, data: unknown): void => {
  if (!inst.sg.hasStateTag('busy')) {
    ChooseAttack(inst, data as DoAttackData);
  }
};

// Lua 30-49
const onlocomote = (inst: Inst): void => {
  const is_moving = inst.sg.hasStateTag('moving');
  const is_running = inst.sg.hasStateTag('running');
  const is_idling = inst.sg.hasStateTag('idle');
  const can_walk = true;
  const can_run = is_running;

  const should_move = inst.components.locomotor.WantsToMoveForward();
  const should_run = inst.components.locomotor.WantsToRun();

  if (is_moving && !should_move) {
    // GoToState("run_stop") passes no data: the run is not known to have attacked.
    if (is_running) {
      inst.sg.goToState('run_stop', false);
    } else {
      inst.sg.goToState('walk_stop');
    }
  } else if (
    (is_idling && should_move) ||
    (is_moving && should_move && is_running !== should_run && can_run && can_walk)
  ) {
    if (can_run && (should_run || !can_walk)) {
      inst.sg.goToState('run_start');
    } else if (can_walk) {
      inst.sg.goToState('walk_start');
    }
  }
};

// Lua 55-57
const AOE_RANGE_PADDING = 3;
const AOE_TARGET_MUSTHAVE_TAGS = ['_combat'];
const AOE_TARGET_CANT_TAGS = ['INLIMBO', 'flight', 'invisible', 'notarget', 'noattack', 'shadowthrall'];

/**
 * Lua 59-97. `dist` and `radius` are in DST units. Returns whether the combat target was hit. Its `heavymult`, `mult`
 * and `forcelanded` parameters are left out: every caller passes nil, so the branches that read them never run.
 */
export const DoAOEAttack = luaFunction(
  'DoAOEAttack',
  (inst: Inst, dist: number, radius: number, targets: Set<PrefabInstance> | undefined): boolean => {
    inst.components.combat.ignorehitrange = true;
    const target = inst.components.combat.target;
    let targethit = false;
    const position = inst.getPosition().clone();
    if (dist !== 0) {
      const rot = inst.rotation * DEGREES;
      position.x += dstUnitsToWorld(dist) * Math.cos(rot);
      position.z -= dstUnitsToWorld(dist) * Math.sin(rot);
    }
    for (const v of TheSim.FindEntities(
      position.x,
      position.y,
      position.z,
      dstUnitsToWorld(radius + AOE_RANGE_PADDING),
      AOE_TARGET_MUSTHAVE_TAGS,
      AOE_TARGET_CANT_TAGS,
    )) {
      if (
        (v as unknown) !== inst &&
        !(targets !== undefined && targets.has(v)) &&
        v.isValid() &&
        !v.inlimbo &&
        !(v.components.health !== undefined && v.components.health.IsDead())
      ) {
        const range = dstUnitsToWorld(radius) + v.getPhysicsRadius(0);
        const dsq = v.GetDistanceSqToPoint(position);
        if (dsq < range * range && inst.components.combat.CanTarget(v as CombatInst)) {
          if (target === (v as CombatInst)) {
            targethit = true;
          }
          if (targets) {
            targets.add(v);
            // Not ported (Lua 83-85): every caller passes a nil mult.
            //   if mult and v.components.rider and v.components.rider.mount then
            //     targets[v.components.rider.mount] = true
            //   end
          }
          inst.components.combat.DoAttack(v as CombatInst);
          // Not ported (Lua 88-91): every caller passes a nil mult.
          //   if mult ~= nil then
          //     local strengthmult = (v.components.inventory ~= nil and v.components.inventory:ArmorHasTag("heavyarmor") or v:HasTag("heavybody")) and heavymult or mult
          //     v:PushEvent("knockback", { knocker = inst, radius = radius + dist + 3, strengthmult = strengthmult, forcelanded = forcelanded })
          //   end
        }
      }
    }
    inst.components.combat.ignorehitrange = false;
    return targethit;
  },
);

// Lua 99-105
const SetShadowScale = (inst: Inst, scale: number): void => {
  inst.DynamicShadow.SetSize(2 * scale, scale);
};
const SetSpawnShadowScale = (inst: Inst, scale: number): void => {
  inst.DynamicShadow.SetSize(1.5 * scale, scale);
};

// Lua 107
const TEAM_ATTACK_COOLDOWN = 1;

// Lua 108-154
export const SetTeamAttackCooldown = luaFunction('SetTeamAttackCooldown', (inst: Inst, isstart?: boolean): void => {
  if (isstart) {
    inst.sg.mem.lastattack = GetTime();
    inst.components.combat.StartAttack();
  } else {
    inst.components.combat.RestartCooldown();
  }
  const target = inst.components.combat.target as PrefabInstance | undefined;
  const horns = inst.components.entitytracker.GetEntity('horns');
  if (horns !== undefined && horns.components.combat !== undefined) {
    horns.components.combat.OverrideCooldown(Math.max(TEAM_ATTACK_COOLDOWN, horns.components.combat.GetCooldown()));
    if (target !== undefined) {
      horns.components.combat.SetTarget(target);
    }
  }
  const wings = inst.components.entitytracker.GetEntity('wings');
  if (wings !== undefined && wings.components.combat !== undefined) {
    wings.components.combat.OverrideCooldown(Math.max(TEAM_ATTACK_COOLDOWN, wings.components.combat.GetCooldown()));
    if (target !== undefined) {
      wings.components.combat.SetTarget(target);
    }
  }
  if (target !== undefined && (horns !== undefined || wings !== undefined)) {
    inst.formation = target.GetAngleToPoint(inst.getPosition());
    if (horns !== undefined && wings !== undefined) {
      const f1 = inst.formation + 120;
      const f2 = inst.formation - 120;
      const horns_dir = target.GetAngleToPoint(horns.getPosition());
      const wings_dir = target.GetAngleToPoint(wings.getPosition());
      const horns_diff1 = DiffAngle(horns_dir, f1);
      const horns_diff2 = DiffAngle(horns_dir, f2);
      const wings_diff1 = DiffAngle(wings_dir, f1);
      const wings_diff2 = DiffAngle(wings_dir, f2);
      if (horns_diff1 + wings_diff2 < horns_diff2 + wings_diff1) {
        horns.formation = f1;
        wings.formation = f2;
      } else {
        horns.formation = f2;
        wings.formation = f1;
      }
    } else {
      ((horns ?? wings) as ShadowThrallTeammate).formation = inst.formation + 180;
    }
  } else {
    inst.formation = undefined;
  }
});

const RUN_COLLISIONS = COLLISION.OBSTACLES | COLLISION.SMALLOBSTACLES;

const toIdle = Event('animover', inst => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('idle');
  }
});

// Lua 350-352, 440-442: a hit does not interrupt the run.
const ignoreAttacked = Event('attacked', () => true);

/** Lua 353-366, 443-456: run_start and run note what the locomotor wants until their clip ends. */
const noteLocomote = Event('locomote', inst => {
  const { statemem } = inst.sg;
  if (inst.components.locomotor.WantsToMoveForward()) {
    if (statemem.stop) {
      statemem.stop = false;
      inst.sg.addStateTag('canrotate');
    }
    statemem.walk = !inst.components.locomotor.WantsToRun();
  } else if (!statemem.stop) {
    statemem.stop = true;
    statemem.walk = false;
    inst.sg.removeStateTag('canrotate');
  }
  return true;
});

/** Lua 420-434: the hits of frames 11-13 share their targets, so each is hit once a loop. */
function runAttack(inst: Inst, dist: number, radius: number): void {
  if (DoAOEAttack(inst, dist, radius, inst.sg.statemem.targets)) {
    inst.sg.statemem.targethit = true;
  }
}

const states: StateDefinition<Inst, Name, Spec>[] = [
  // Lua 158-166
  State<Inst, Name, Spec, 'idle'>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.idle.name, true);
    },
  }),

  // Lua 168-194
  State<Inst, Name, Spec, 'spawndelay'>({
    name: 'spawndelay',
    tags: ['busy', 'noattack', 'temp_invincible', 'invisible'],
    onenter: (inst, delay) => {
      inst.components.locomotor.Stop();
      inst.DynamicShadow.Enable(false);
      inst.physics.SetActive(false);
      inst.Hide();
      inst.addTag('NOCLICK');
      inst.sg.setTimeout(delay ?? 0);
    },
    ontimeout: inst => {
      inst.sg.statemem.spawning = true;
      inst.sg.goToState('spawn');
    },
    onexit: inst => {
      if (!inst.sg.statemem.spawning) {
        inst.DynamicShadow.Enable(true);
      }
      inst.physics.SetActive(true);
      inst.Show();
      inst.removeTag('NOCLICK');
    },
  }),

  // Lua 196-249.
  State<Inst, Name, Spec, 'spawn'>({
    name: 'spawn',
    tags: ['appearing', 'busy', 'noattack', 'temp_invincible'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.appear.name);
      inst.SoundEmitter.PlaySound('rifts2/thrall_generic/appear_cloth');
      inst.DynamicShadow.Enable(false);
      ToggleOffCharacterCollisions(inst);
      inst.sg.mem.lastattack = GetTime();
    },
    timeline: [
      FrameEvent(7, inst => {
        SetSpawnShadowScale(inst, 0.25);
        inst.DynamicShadow.Enable(true);
      }),
      FrameEvent(8, inst => SetSpawnShadowScale(inst, 0.5)),
      FrameEvent(9, inst => SetSpawnShadowScale(inst, 0.75)),
      FrameEvent(10, inst => SetSpawnShadowScale(inst, 1)),
      FrameEvent(40, inst => SetSpawnShadowScale(inst, 0.93)),
      FrameEvent(42, inst => SetSpawnShadowScale(inst, 0.9)),
      FrameEvent(44, inst => SetShadowScale(inst, 0.9)),
      FrameEvent(45, inst => inst.SoundEmitter.PlaySound('rifts2/thrall_hands/appear')),
      FrameEvent(46, inst => {
        inst.sg.removeStateTag('temp_invincible');
        inst.sg.removeStateTag('noattack');
        inst.sg.removeStateTag('appearing');
        SetShadowScale(inst, 0.95);
      }),
      FrameEvent(47, ToggleOnCharacterCollisions),
      FrameEvent(48, inst => SetShadowScale(inst, 1)),
      FrameEvent(51, inst => {
        inst.sg.addStateTag('caninterrupt');
      }),
    ],
    events: [toIdle],
    onexit: inst => {
      SetShadowScale(inst, 1);
      inst.DynamicShadow.Enable(true);
      ToggleOnCharacterCollisions(inst);
    },
  }),

  // Lua 251-291.
  State<Inst, Name, Spec, 'death'>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.death.name);
      inst.SoundEmitter.PlaySound('rifts2/thrall_generic/vocalization_death');
      inst.SoundEmitter.PlaySound('rifts2/thrall_generic/death_cloth');
    },
    timeline: [
      FrameEvent(18, inst => inst.DynamicShadow.SetSize(1.7, 1)),
      FrameEvent(19, RemovePhysicsColliders),
      FrameEvent(20, inst => SetSpawnShadowScale(inst, 1)),
      FrameEvent(46, inst => {
        SetSpawnShadowScale(inst, 0.75);
        inst.SoundEmitter.PlaySound('rifts2/thrall_generic/death_pop');
      }),
      FrameEvent(48, inst => SetSpawnShadowScale(inst, 0.5)),
      FrameEvent(50, inst => SetSpawnShadowScale(inst, 0.25)),
      FrameEvent(51, inst => inst.DynamicShadow.Enable(false)),
      FrameEvent(53, inst => {
        const pos = inst.getPosition().clone();
        pos.y = dstUnitsToWorld(3);
        inst.components.lootdropper.DropLoot(pos);
        inst.addTag('NOCLICK');
        inst.persists = false;
      }),
    ],
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.remove();
        }
      }),
    ],
  }),

  // Lua 293-336
  State<Inst, Name, Spec, 'hit'>({
    name: 'hit',
    tags: ['hit', 'busy'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.hit.name);
      inst.SoundEmitter.PlaySound('rifts2/thrall_generic/vocalization_hit');
    },
    timeline: [
      FrameEvent(12, inst => {
        if (inst.sg.statemem.doattack === undefined) {
          inst.sg.addStateTag('caninterrupt');
        }
      }),
      FrameEvent(14, inst => {
        if (inst.sg.statemem.doattack !== undefined) {
          if (ChooseAttack(inst, inst.sg.statemem.doattack)) {
            return;
          }
          inst.sg.statemem.doattack = undefined;
        }
        inst.sg.removeStateTag('busy');
      }),
    ],
    events: [
      Event('doattack', (inst, data) => {
        if (inst.sg.hasStateTag('busy')) {
          inst.sg.statemem.doattack = data as DoAttackData;
          inst.sg.removeStateTag('caninterrupt');
          return true;
        }
        return undefined;
      }),
      toIdle,
    ],
  }),

  // Lua 338-383
  State<Inst, Name, Spec, 'run_start'>({
    name: 'run_start',
    tags: ['attack', 'moving', 'running', 'canrotate', 'softstop'],
    onenter: inst => {
      inst.components.combat.SetRange(0);
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.run_pre.name);
    },
    events: [
      ignoreAttacked,
      noteLocomote,
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.statemem.running = true;
          inst.sg.goToState('run', {
            stop: inst.sg.statemem.stop,
            walk: inst.sg.statemem.walk,
          });
        }
      }),
    ],
    onexit: inst => {
      if (!inst.sg.statemem.running) {
        inst.components.combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
      }
    },
  }),

  // Lua 385-492
  State<Inst, Name, Spec, 'run'>({
    name: 'run',
    tags: ['attack', 'moving', 'running', /*'canrotate',*/ 'softstop'],
    onenter: (inst, data) => {
      inst.components.combat.SetRange(0);
      inst.components.locomotor.RunForward();
      inst.AnimState.PlayAnimation(clips.run_loop.name);
      inst.SoundEmitter.PlaySound('rifts2/thrall_generic/vocalization_big');
      if (!inst.SoundEmitter.PlayingSound('running')) {
        inst.SoundEmitter.PlaySound('rifts2/thrall_hands/running_wind_lp', 'running');
      }
      if (typeof data === 'object') {
        inst.SoundEmitter.PlaySound('rifts2/thrall_hands/footstep_run', null, 0.6);
        if (data.stop) {
          inst.sg.statemem.stop = data.stop;
          inst.sg.removeStateTag('canrotate');
        } else {
          inst.sg.statemem.walk = data.walk;
        }
        inst.AnimState.Hide('fx');
        inst.physics.ClearCollidesWith(RUN_COLLISIONS);
        SetTeamAttackCooldown(inst, true);
      } else {
        inst.sg.statemem.loops = data;
        SetTeamAttackCooldown(inst);
      }
    },
    timeline: [
      FrameEvent(8, inst => inst.SoundEmitter.PlaySound('rifts2/thrall_hands/footstep_run')),
      FrameEvent(11, inst => {
        inst.sg.statemem.targets = new Set();
        runAttack(inst, 1.5, 1.2);
      }),
      FrameEvent(12, inst => runAttack(inst, 1.5, 1.2)),
      FrameEvent(13, inst => runAttack(inst, 0.5, 1.8)),
    ],
    events: [
      ignoreAttacked,
      noteLocomote,
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          const { statemem } = inst.sg;
          if (statemem.stop) {
            inst.sg.goToState('run_stop', statemem.targets !== undefined);
          } else if (statemem.walk) {
            inst.sg.goToState('walk_start');
          } else if (
            statemem.targethit &&
            (inst.components.entitytracker.GetEntity('horns') !== undefined ||
              inst.components.entitytracker.GetEntity('wings') !== undefined)
          ) {
            inst.sg.goToState('run_stop', statemem.targets !== undefined);
          } else {
            const loops = (statemem.loops ?? 0) + 1;
            if (loops < 4) {
              statemem.running = true;
              inst.sg.goToState('run', loops);
            } else {
              inst.sg.goToState('run_stop', statemem.targets !== undefined);
            }
          }
        }
      }),
    ],
    onexit: inst => {
      inst.AnimState.Show('fx');
      if (!inst.sg.statemem.running) {
        inst.SoundEmitter.KillSound('running');
        inst.components.combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
        inst.physics.CollidesWith(RUN_COLLISIONS);
      }
    },
  }),

  // Lua 494-518
  State<Inst, Name, Spec, 'run_stop'>({
    name: 'run_stop',
    tags: ['canrotate'],
    onenter: (inst, attacking) => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.run_pst.name);
      if (!attacking) {
        inst.AnimState.Hide('fx');
      }
    },
    events: [toIdle],
    onexit: inst => {
      inst.AnimState.Show('fx');
    },
  }),
];

// Lua 521-552
CommonStates.AddWalkStates<Inst, Name, Spec>(states, {
  starttimeline: [
    FrameEvent(0, inst => {
      inst.sg.mem.lastfootstep = GetTime();
      inst.SoundEmitter.PlaySound('rifts2/thrall_hands/footstep', null, 0.4);
    }),
  ],
  walktimeline: [
    FrameEvent(0, inst => {
      const t = GetTime();
      if (t > (inst.sg.mem.nextwalkvocal ?? 0)) {
        inst.SoundEmitter.PlaySound('rifts2/thrall_generic/vocalization_small');
        inst.sg.mem.nextwalkvocal = t + 0.5 + inst.random();
      }
    }),
    FrameEvent(6, inst => {
      inst.sg.mem.lastfootstep = GetTime();
      inst.SoundEmitter.PlaySound('rifts2/thrall_hands/footstep');
    }),
  ],
  endtimeline: [
    FrameEvent(0, inst => {
      if (inst.sg.mem.lastfootstep! + 0.2 <= GetTime()) {
        inst.SoundEmitter.PlaySound('rifts2/thrall_hands/footstep', null, 0.6);
      }
    }),
  ],
});
// Lua 660
CommonStates.AddVoidFallStates<Inst, Name, Spec>(states, { voiddrop: clips.hit.name });

/** StateGraph("shadowthrall_hands", states, events, "idle"), Lua 555. */
export function ShadowThrallHandsStateGraph(inst: Inst): ShadowThrallHandsStateGraph {
  const sg = new StateGraphInstance<Inst, Name, Spec>(inst, states, []);
  // Lua 23-53
  sg.listenForEvent('doattack', ondoattack);
  sg.listenForEvent('locomote', onlocomote);
  for (const event of [
    CommonHandlers.OnFallInVoid<Inst, Name, Spec>(),
    CommonHandlers.OnAttacked<Inst, Name, Spec>(),
    CommonHandlers.OnDeath<Inst, Name, Spec>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('idle');
  return sg;
}
