import { TheWorld } from '../../prefab/src/TheWorld';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import { DEGREES, PI2 } from '../../behaviours/src/simutil';
import { luaFunction } from '../../componets/src/luaTrace';
import { COLLISION } from '../../componets/src/physicsState';
import { SHADOW_LEECH_CONFIG as CONFIG } from '../../prefab/src/generated/shadow_leech.schema';
import { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { ShadowLeechDaywalker, ShadowLeechInstance as Inst } from '../../prefab/src/shadow_leech';
import { GetRandomMinMax, LuaMath } from '../../prefab/src/util';
import type { BufferedAction } from './bufferedaction';
import { CommonHandlers, CommonStates } from './commonstates';
import { EventHandler, FRAMES, State, StateGraphInstance, TimeEvent, type StateDefinition } from './stategraph';

/** stategraphs/SGshadow_leech.lua's states, with the run states CommonStates.AddRunStates adds (Lua 381-398). */
export type ShadowLeechStateName =
  | 'idle'
  | 'spawn_delay'
  | 'spawn'
  | 'hit'
  | 'appear'
  | 'death'
  | 'jump_pre'
  | 'jump'
  | 'flail'
  | 'flail_pst'
  | 'attached'
  | 'flung'
  | 'run_start'
  | 'run'
  | 'run_stop';
type Name = ShadowLeechStateName;

/** The graph's statemem fields, and the data its states are entered with. */
interface Spec {
  mem: {
    // sg.statemem
    target: ShadowLeechDaywalker;
    targetpos: Vector3;
    speed: number;
  };
  data: {
    spawn_delay: number | undefined;
    jump_pre: ShadowLeechDaywalker | undefined;
    /** jump_pre's statemem.target or statemem.targetpos (Lua 217): an entity, a point or nil. */
    jump: ShadowLeechDaywalker | Vector3 | undefined;
    flung: number | undefined;
  };
  action: BufferedAction;
}

export type ShadowLeechGraph = StateGraphInstance<Inst, Name, Spec>;
type Callback = (inst: Inst) => void;
const { clips } = CONFIG;

/** FrameEvent(frame, fn). */
const FrameEvent = (frame: number, fn: Callback) => TimeEvent<Inst, Name, Spec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, Spec>>[1]) =>
  EventHandler<Inst, Name, E, Spec>(name, fn);

// Lua 21-25
export const TryAttach = luaFunction('TryAttach', (inst: Inst, target: ShadowLeechDaywalker | undefined): void => {
  if (
    target !== undefined &&
    target.AttachLeech !== undefined &&
    target.isValid() &&
    inst.IsNear(target, dstUnitsToWorld(CONFIG.attachDistance))
  ) {
    target.AttachLeech(target, inst);
  }
});

const states: StateDefinition<Inst, Name, Spec>[] = [
  // Lua 29-37
  State<Inst, Name, Spec>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.idle.name, true);
    },
  }),

  // Lua 39-60
  State<Inst, Name, Spec, 'spawn_delay'>({
    name: 'spawn_delay',
    tags: ['busy', 'noattack', 'temp_invincible', 'invisible'],
    onenter: (inst, delay) => {
      inst.components.locomotor.Stop();
      inst.Hide();
      inst.sg.setTimeout(delay ?? LuaMath.random());
    },
    ontimeout: inst => {
      const target = inst.components.entitytracker.GetEntity('daywalker');
      if (target !== undefined) {
        inst.ForceFacePoint(target.getPosition());
      }
      inst.sg.goToState('spawn');
    },
    onexit: inst => {
      inst.Show();
    },
  }),

  // Lua 62-87
  State<Inst, Name, Spec>({
    name: 'spawn',
    tags: ['busy', 'noattack', 'temp_invincible'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.spawn.name);
    },
    timeline: [
      FrameEvent(35, inst => {
        inst.sg.removeStateTag('noattack');
        inst.sg.removeStateTag('temp_invincible');
      }),
    ],
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),

  // Lua 89-128
  State<Inst, Name, Spec>({
    name: 'hit',
    tags: ['busy', 'hit', 'temp_invincible'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.disappear.name);
      inst.SoundEmitter.PlaySound('daywalker/leech/die');
      //inst.SoundEmitter:PlaySound("dontstarve/sanity/death_pop")
    },
    timeline: [
      FrameEvent(12, inst => {
        inst.sg.addStateTag('noattack');
      }),
    ],
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          const { x: x0, y: y0, z: z0 } = inst.getPosition();
          const daywalker = inst.components.entitytracker.GetEntity('daywalker');
          const dir0 = daywalker !== undefined ? daywalker.GetAngleToPoint(x0, y0, z0) : undefined;
          const { tries, maxRadius, spreadDegrees } = CONFIG.hitTeleport;
          for (let k = 1; k <= tries; k++) {
            const radius = dstUnitsToWorld(GetRandomMinMax(4 - k, maxRadius));
            const angle =
              dir0 !== undefined
                ? (dir0 + LuaMath.random() * (spreadDegrees * 2) - spreadDegrees) * DEGREES
                : LuaMath.random() * PI2;
            const x = x0 + Math.cos(angle) * radius;
            const z = z0 - Math.sin(angle) * radius;
            if (TheWorld.Map.IsPassableAtPoint(x, 0, z)) {
              inst.setPosition(x, 0, z);
              inst.physics.Teleport();
              break;
            }
          }
          inst.sg.goToState('appear');
        }
      }),
    ],
  }),

  // Lua 130-154
  State<Inst, Name, Spec>({
    name: 'appear',
    tags: ['busy', 'temp_invincible'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.appear.name);
    },
    timeline: [
      FrameEvent(17, inst => {
        inst.sg.removeStateTag('temp_invincible');
      }),
    ],
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),

  // Lua 156-185
  State<Inst, Name, Spec>({
    name: 'death',
    tags: ['busy', 'noattack'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.disappear.name);
      inst.SoundEmitter.PlaySound('daywalker/leech/die');
      inst.SoundEmitter.PlaySound('dontstarve/sanity/death_pop');
      const pt = inst.getPosition().clone();
      pt.y = dstUnitsToWorld(CONFIG.deathLootHeight);
      inst.components.lootdropper.DropLoot(pt);
      inst.addTag('NOCLICK');
      inst.persists = false;
    },
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.remove();
        }
      }),
    ],
    onexit: inst => {
      //Shouldn't reach here!
      inst.removeTag('NOCLICK');
    },
  }),

  // Lua 187-221
  State<Inst, Name, Spec, 'jump_pre'>({
    name: 'jump_pre',
    tags: ['busy'],
    onenter: (inst, target) => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.jump_pre.name);
      inst.SoundEmitter.PlaySound('daywalker/leech/leap');
      if (target !== undefined && target.isValid()) {
        inst.sg.statemem.target = target;
        inst.sg.statemem.targetpos = target.getPosition().clone();
      }
    },
    onupdate: inst => {
      if (inst.sg.statemem.target !== undefined) {
        if (inst.sg.statemem.target.isValid()) {
          const pos = inst.sg.statemem.targetpos!;
          pos.copy(inst.sg.statemem.target.getPosition());
          inst.ForceFacePoint(pos);
        } else {
          inst.sg.statemem.target = undefined;
        }
      }
    },
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('jump', inst.sg.statemem.target ?? inst.sg.statemem.targetpos);
        }
      }),
    ],
  }),

  // Lua 223-279
  State<Inst, Name, Spec, 'jump'>({
    name: 'jump',
    tags: ['busy', 'jumping', 'noattack'],
    onenter: (inst, data) => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.jump.name);
      inst.SoundEmitter.PlaySound('daywalker/leech/vocalization');
      let target: ShadowLeechDaywalker | Vector3 | undefined = data;
      let dist: number | undefined;
      if (target === undefined) {
        dist = CONFIG.jump.forwardDistance;
        const theta = inst.rotation * DEGREES;
        target = inst.getPosition().clone();
        target.x = target.x + Math.cos(theta) * dstUnitsToWorld(dist);
        target.z = target.z - Math.sin(theta) * dstUnitsToWorld(dist);
      } else if (target instanceof PrefabInstance && target.isValid()) {
        inst.sg.statemem.target = target;
        target = target.getPosition();
        dist = Math.sqrt(inst.GetDistanceSqToPoint(target)) / dstUnitsToWorld(1);
      }
      if (target instanceof PrefabInstance) {
        // An entity that is no longer valid stays an entity: Lua 243's GetAngleToPoint calls target:Get(), which no
        // entity has, and the source raises there.
        throw new Error('SGshadow_leech.lua:243: attempt to call method Get (a nil value)');
      }
      inst.ForceFacePoint(target);
      if (dist === undefined) {
        // Lua 244 does arithmetic on the nil dist of a point target (jump_pre's target left while it played): the
        // source raises "attempt to perform arithmetic on a nil value" here.
        throw new Error('SGshadow_leech.lua:244: attempt to perform arithmetic on a nil value (local dist)');
      }
      inst.sg.statemem.speed = Math.min(CONFIG.jump.maxSpeed, dist / (CONFIG.jump.speedFrames * FRAMES));
      inst.physics.SetMotorVelOverride(dstUnitsToWorld(inst.sg.statemem.speed), 0, 0);
      inst.physics.ClearCollidesWith(COLLISION.SANITY);
    },
    timeline: [
      FrameEvent(11, inst => {
        TryAttach(inst, inst.sg.statemem.target);
      }),
      FrameEvent(12, inst => {
        TryAttach(inst, inst.sg.statemem.target);
      }),
      FrameEvent(15, inst => {
        inst.sg.removeStateTag('noattack');
        inst.physics.SetMotorVelOverride(dstUnitsToWorld(inst.sg.statemem.speed! * CONFIG.jump.landSpeedMult), 0, 0);
        inst.physics.CollidesWith(COLLISION.SANITY);
        inst.SoundEmitter.PlaySound('daywalker/leech/vocalization');
      }),
    ],
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('flail');
        }
      }),
    ],
    onexit: inst => {
      inst.physics.ClearMotorVelOverride();
      inst.physics.Stop();
      inst.physics.CollidesWith(COLLISION.SANITY);
    },
  }),

  // Lua 281-294
  State<Inst, Name, Spec>({
    name: 'flail',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.flail_loop.name, true);
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength() * CONFIG.flailLoops);
    },
    ontimeout: inst => {
      inst.sg.goToState('flail_pst');
    },
  }),

  // Lua 296-312
  State<Inst, Name, Spec>({
    name: 'flail_pst',
    tags: ['busy'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.flail_pst.name);
    },
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),

  // Lua 314-338
  State<Inst, Name, Spec>({
    name: 'attached',
    tags: ['busy', 'noattack', 'temp_invincible'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.attach_loop.name, true);
      inst.physics.SetActive(false);
      inst.addTag('notarget');
      inst.ToggleBrain(inst, false);
      inst.SoundEmitter.PlaySound('daywalker/leech/suck', 'suckloop');
    },
    onexit: inst => {
      inst.Follower?.StopFollowing();
      inst.physics.SetActive(true);
      inst.removeTag('notarget');
      inst.ToggleBrain(inst, true);
      inst.SoundEmitter.KillSound('suckloop');
      const daywalker = inst.components.entitytracker.GetEntity('daywalker');
      if (daywalker !== undefined) {
        daywalker.OnAttachmentInterrupted!(daywalker, inst);
      }
    },
  }),

  // Lua 340-378
  State<Inst, Name, Spec, 'flung'>({
    name: 'flung',
    tags: ['busy', 'jumping', 'noattack', 'temp_invincible'],
    onenter: (inst, speedmult) => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.toss.name);
      inst.SoundEmitter.PlaySound('daywalker/leech/fall_off');
      inst.sg.statemem.speed = CONFIG.flungSpeed * (speedmult ?? 1);
      inst.physics.SetMotorVelOverride(dstUnitsToWorld(inst.sg.statemem.speed), 0, 0);
      inst.physics.ClearCollidesWith(COLLISION.SANITY);
    },
    timeline: [
      FrameEvent(18, inst => {
        inst.sg.removeStateTag('noattack');
        inst.sg.removeStateTag('temp_invincible');
        inst.physics.SetMotorVelOverride(dstUnitsToWorld(inst.sg.statemem.speed! * CONFIG.jump.landSpeedMult), 0, 0);
        inst.physics.CollidesWith(COLLISION.SANITY);
        inst.SoundEmitter.PlaySound('daywalker/leech/vocalization');
      }),
    ],
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('flail');
        }
      }),
    ],
    onexit: inst => {
      inst.physics.ClearMotorVelOverride();
      inst.physics.Stop();
      inst.physics.CollidesWith(COLLISION.SANITY);
    },
  }),
];

// Lua 381-398
CommonStates.AddRunStates<Inst, Name, Spec>(
  states,
  {
    starttimeline: [
      FrameEvent(6, inst => {
        inst.components.locomotor.RunForward();
      }),
    ],
  },
  undefined,
  undefined,
  true /*delaystart*/,
  {
    runonenter: inst => {
      inst.SoundEmitter.PlaySound('daywalker/leech/walk', 'walkloop');
    },
    runonexit: inst => {
      inst.SoundEmitter.KillSound('walkloop');
    },
  },
);

/** StateGraph("shadow_leech", states, events, "idle"), Lua 400. */
export function ShadowLeechStateGraph(inst: Inst): ShadowLeechGraph {
  const sg = new StateGraphInstance<Inst, Name, Spec>(inst, states, []);
  // Lua 3-19
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, Spec>(true, false),
    Event('jump', (host, target) => {
      if (!host.sg.hasStateTag('busy')) {
        host.sg.goToState('jump_pre', target);
      }
    }),
    Event('attacked', host => {
      if (
        !(host.sg.hasStateTag('noattack') || host.sg.hasStateTag('temp_invincible') || host.components.health.IsDead())
      ) {
        host.sg.goToState('hit');
      }
    }),
    Event('death', host => {
      host.sg.goToState('death');
    }),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('idle');
  return sg;
}
