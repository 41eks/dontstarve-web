import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { GetTime } from '@dontstarve-web/signals';
import { luaFunction } from '../../componets/src/luaTrace';
import type { ToolAction } from '../../componets/src/tool';
import type { MermInstance as Inst } from '../../prefab/src/merm';
import { MERM_CONFIG as CONFIG } from '../../prefab/src/generated/merm.schema';
import { PrefabInstance } from '../../prefab/src/prefabInstance';
import { FindClosestPlayerToInst } from '../../prefab/src/simutil';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { TheWorld } from '../../prefab/src/TheWorld';
import { PlayFootstep } from '../../prefab/src/worldtiledefs';
import { CommonHandlers, CommonStates, PlayMiningFX } from './commonstates';
import {
  ActionHandler,
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
} from './stategraph';

export type MermStateName =
  | 'init'
  | 'idle'
  | 'funnyidle'
  | 'idle_sit'
  | 'sitdown'
  | 'getup'
  | 'transform_to_king'
  | 'chop'
  | 'mine'
  | 'hammer'
  | 'buff'
  | 'debuff'
  | 'eat'
  | 'cheer'
  | 'disapproval'
  | 'win_yotb'
  | 'use_tool'
  | 'use_building'
  | 'attack'
  | 'hit'
  | 'death'
  | 'hn_walk_start'
  | 'hn_walk'
  | 'hn_walk_stop'
  | 'hn_run_start'
  | 'hn_run'
  | 'hn_attack'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'run_start'
  | 'run'
  | 'run_stop'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'gohome'
  | 'refuse'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'knockback'
  | 'knockbacklanded'
  | 'pickup'
  | 'corpse';
type Name = MermStateName;
export type MermGraph = StateGraphInstance<Inst, Name>;

/** The building a merm takes its tool from, merm_toolshed.lua's OnSupply. */
export interface MermSupplyBuilding extends PrefabInstance {
  OnSupply?(inst: PrefabInstance): void;
}

const { clips, tuning } = CONFIG;

// Lua 7-28. Not ported (Lua 14-25): the guard's `debuff` as it waits for help, which only mermguard has.
const GetIdleAnim = luaFunction('GetIdleAnim', (inst: Inst) => {
  if (inst.mummy) {
    return clips.halloween_idle_loop.name;
  }
  return clips.idle_loop.name;
});

// Lua 30-34
const tool_or_chop = luaFunction('tool_or_chop', (inst: Inst): Name => {
  const hand_item = inst.components.inventory.GetEquippedItem('hand');
  return hand_item?.components.tool !== undefined ? 'use_tool' : 'chop';
});

// Lua 36-40
const tool_or_mine = luaFunction('tool_or_mine', (inst: Inst): Name => {
  const hand_item = inst.components.inventory.GetEquippedItem('hand');
  return hand_item?.components.tool !== undefined ? 'use_tool' : 'mine';
});

// Lua 42-53. Not ported (Lua 52): TILL, which needs a merm_tool's farmtiller.
const actionhandlers = [
  ActionHandler<Inst, Name>('GOHOME', 'gohome'),
  ActionHandler<Inst, Name>('EAT', 'eat'),
  ActionHandler<Inst, Name>('CHOP', inst => tool_or_chop(inst)),
  ActionHandler<Inst, Name>('MINE', inst => tool_or_mine(inst)),
  ActionHandler<Inst, Name>('DIG', inst => tool_or_chop(inst)),
  ActionHandler<Inst, Name>('HAMMER', 'hammer'),
  ActionHandler<Inst, Name>('MARK', 'chop'),
  ActionHandler<Inst, Name>('PICKUP', 'pickup'),
];

// Lua 55-59. Not ported (Lua 57): tri_attack, which only mermguard's CanTripleAttack allows.
const GetAttackState = luaFunction('GetAttackState', (inst: Inst): Name => (inst.mummy ? 'hn_attack' : 'attack'));

// Lua 61-63. Not ported: hit_shadow, of merm_shadow.
const GetHitState = luaFunction('GetHitState', (_inst: Inst): Name => 'hit');

// Lua 196-198
const go_to_idle = luaFunction('go_to_idle', (inst: Inst): void => {
  inst.sg.goToState('idle');
});

// Lua 200-204
const DoMummyIdleSound = luaFunction('DoMummyIdleSound', (inst: Inst): void => {
  if ((inst.sg.mem.mummy_idle_sound_delay as number) < GetTime()) {
    inst.SoundEmitter.PlaySound('dontstarve/creatures/merm/mermummy_idle');
  }
});

/** TimeEvent(at * FRAMES, fn), and FrameEvent(at, fn). */
const frame = (at: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name>(at * FRAMES, fn);
const idleOnAnimOver = [EventHandler<Inst, Name, 'animover'>('animover', go_to_idle)];
const idleWhenDone = (inst: Inst) => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('idle');
  }
};
/** The state idle leaves for once its clip is over (Lua 236, 243). */
const nextIdle = (inst: Inst): Name => (!inst.mummy && Math.random() < 0.1 ? 'funnyidle' : 'idle');
/** hn_attack's motor velocity override, in DST units a second scaled by how far the target stands. */
const lunge = (inst: Inst, speed: number) =>
  inst.physics.SetMotorVelOverride(dstUnitsToWorld(speed * (inst.sg.statemem.speedmult as number)), 0, 0);
/** math.random(a, b). */
const randomInt = (from: number, to: number) => from + Math.floor(Math.random() * (to - from + 1));

const states: StateDefinition<Inst, Name>[] = [
  // Lua 208-248
  State<Inst, Name>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, pushanim) => {
      inst.components.locomotor.StopMoving();

      const anim = GetIdleAnim(inst);

      //pushanim could be bool or string?
      if (pushanim) {
        if (typeof pushanim === 'string') {
          inst.AnimState.PlayAnimation(pushanim);
        }
        inst.AnimState.PushAnimation(anim, true);
      } else {
        if (!inst.AnimState.IsCurrentAnimation(anim)) {
          inst.AnimState.PlayAnimation(anim, true);
        }
        if (inst.mummy) {
          DoMummyIdleSound(inst);
        }
        inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
      }
    },
    ontimeout: inst => {
      inst.sg.goToState(nextIdle(inst));
    },
    events: [
      EventHandler('animqueueover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState(nextIdle(inst));
        }
      }),
    ],
  }),
  // Lua 250-276. Not ported (Lua 262-263): the guard's idle_angry.
  State<Inst, Name>({
    name: 'funnyidle',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();

      const { follower } = inst.components;
      // NOTES(JBK): Making merms less expressive than other followers but keeping core information expressed.
      if (
        follower.GetLeader() !== undefined &&
        follower.GetLoyaltyPercent() < tuning.MERM_LOW_LOYALTY_WARNING_PERCENT &&
        !follower.neverexpire
      ) {
        inst.AnimState.PlayAnimation(clips.hungry.name);
        inst.SoundEmitter.PlaySound('dontstarve/wilson/hungry');
      } else if (inst.components.combat.HasTarget()) {
        inst.AnimState.PlayAnimation(clips.idle_angry.name);
      } else {
        inst.sg.goToState('idle'); // Not a comedian.
      }
    },
    events: idleOnAnimOver,
  }),
  // Lua 278-293
  State<Inst, Name>({
    name: 'idle_sit',
    tags: ['idle', 'sitting'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.sit_idle.name);
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('idle_sit'))],
  }),
  // Lua 295-314
  State<Inst, Name>({
    name: 'sitdown',
    tags: ['idle', 'sitting'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.sit.name);
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('idle_sit'))],
    timeline: [frame(0, inst => inst.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_splat', undefined, 0.5))],
  }),
  // Lua 316-336
  State<Inst, Name>({
    name: 'getup',
    tags: ['busy', 'gettingup', 'nospellcasting'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.getup.name);
    },
    events: [
      EventHandler('animover', inst => {
        if (TheWorld.components.mermkingmanager?.ShouldTransform(inst)) {
          inst.sg.goToState('transform_to_king');
        } else {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  // Lua 338-365
  State<Inst, Name>({
    name: 'transform_to_king',
    tags: ['busy', 'transforming', 'nospellcasting', 'noelectrocute', 'noknockback'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.transform_to_king_pre.name);
    },
    timeline: [
      frame(9, inst => inst.SoundEmitter.PlaySound('dontstarve/creatures/merm/attack')),
      frame(30, inst => inst.SoundEmitter.PlaySound('dontstarve/characters/wurt/merm/transform_pre')),
    ],
    events: [EventHandler('animover', inst => TheWorld.PushEvent('oncandidatekingarrived', { candidate: inst }))],
  }),
  // Lua 367-387
  State<Inst, Name>({
    name: 'chop',
    tags: ['chopping'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.atk.name);
    },
    timeline: [
      frame(13, inst => {
        inst.PerformBufferedAction();
      }),
    ],
    events: idleOnAnimOver,
  }),
  // Lua 389-412
  State<Inst, Name>({
    name: 'mine',
    tags: ['mining'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.atk.name);
    },
    timeline: [
      frame(13, inst => {
        if (inst.bufferedaction !== undefined) {
          PlayMiningFX(inst, inst.bufferedaction.target as PrefabInstance | undefined);
        }
        inst.PerformBufferedAction();
      }),
    ],
    events: idleOnAnimOver,
  }),
  // Lua 414-434
  State<Inst, Name>({
    name: 'hammer',
    tags: ['hammering'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.atk.name);
    },
    timeline: [
      frame(13, inst => {
        inst.PerformBufferedAction();
      }),
    ],
    events: idleOnAnimOver,
  }),
  // Lua 436-464. Not ported (Lua 443-444): the guard's transform_pre.
  State<Inst, Name>({
    name: 'buff',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.buff.name);
      inst.SoundEmitter.PlaySound('dontstarve/characters/wurt/merm/buff');
      SpawnPrefab('merm_splash', inst.getPosition());
    },
    timeline: [frame(9, inst => inst.SoundEmitter.PlaySound(inst.sounds.buff))],
    events: idleOnAnimOver,
  }),
  // Lua 465-478
  State<Inst, Name>({
    name: 'debuff',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.debuff.name);
    },
    events: idleOnAnimOver,
  }),
  // Lua 480-516
  State<Inst, Name>({
    name: 'eat',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.eat.name);
    },
    timeline: [
      frame(2, inst => inst.SoundEmitter.PlaySound('dontstarve/creatures/merm/eat')),
      frame(10, inst => {
        inst.PerformBufferedAction();
        // Not ported (Lua 503-505): TestForLunarMutation(item), the skill tree's lunar mutation by a moonglass piece.
      }),
      frame(11, inst => inst.SoundEmitter.PlaySound('dontstarve/beefalo/chew')),
      frame(21, inst => inst.SoundEmitter.PlaySound('dontstarve/beefalo/chew')),
    ],
    events: [EventHandler('animover', idleWhenDone)],
  }),
  // Lua 518-531
  State<Inst, Name>({
    name: 'cheer',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.buff.name);
    },
    events: idleOnAnimOver,
  }),
  // Lua 533-546
  State<Inst, Name>({
    name: 'disapproval',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.idle_scared.name);
    },
    events: idleOnAnimOver,
  }),
  // Lua 548-561
  State<Inst, Name>({
    name: 'win_yotb',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.win.name);
    },
    events: idleOnAnimOver,
  }),
  // Not ported (Lua 563-578): revive_lunar, of merm_lunar.
  // Lua 580-627. Not ported (Lua 608-610): TILL's sound, as its action handler.
  State<Inst, Name>({
    name: 'use_tool',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.work.name);
    },
    timeline: [
      frame(14, inst => {
        // Lua indexes the action without a check, so the frame needs one.
        const act = inst.bufferedaction!;
        const target = act.target as PrefabInstance | undefined;
        const tool = inst.components.inventory.GetEquippedItem('hand');
        const action = act.action as ToolAction;

        if (tool !== null && target !== undefined && target.isValid() && target.components.workable?.CanBeWorked()) {
          target.components.workable.WorkedBy(inst, tool.components.tool!.GetEffectiveness(action));
          tool.components.finiteuses?.OnUsedAsItem(action, inst, target);
        }

        if (target !== undefined && action === 'MINE') {
          PlayMiningFX(inst, target);
        }

        if (target?.hasTag('farm_debris') && action === 'DIG') {
          inst.SoundEmitter.PlaySound('dontstarve/wilson/dig');
        }

        if (target?.hasTag('stump') && action === 'DIG') {
          inst.SoundEmitter.PlaySound('dontstarve/wilson/use_axe_tree');
        }

        inst.PerformBufferedAction();
      }),
    ],
    events: idleOnAnimOver,
  }),
  // Lua 629-653
  State<Inst, Name>({
    name: 'use_building',
    tags: ['busy'],
    onenter: (inst, data) => {
      const { target } = data as { target: MermSupplyBuilding };
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.pig_take.name);
      inst.sg.statemem.target = target;

      inst.ForceFacePoint(target.getPosition());
    },
    timeline: [
      frame(13, inst => {
        const target = inst.sg.statemem.target as MermSupplyBuilding | undefined;
        if (target?.isValid()) {
          target.OnSupply?.(inst);
        }
      }),
    ],
    events: idleOnAnimOver,
  }),
  // Not ported (Lua 655-745, 846-930): shadow_spawn, shadow_loyaltyover, hit_shadow and appear, of merm_shadow.
  // Not ported (Lua 747-844): tri_attack, of mermguard, and dodge_attack, which the skill tree's crown buff starts.
  // Not ported (Lua 933-1030): lunar_transform and lunar_revert, of the skill tree's lunar merms.
  // Lua 1032-1066
  State<Inst, Name>({
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.atk.name);
      inst.components.combat.StartAttack();

      //V2C: Cached to force the target to be the same one later in the timeline
      //     e.g. combat:DoAttack(inst.sg.statemem.target)
      inst.sg.statemem.target = target;
    },
    timeline: [
      frame(0, inst => {
        inst.SoundEmitter.PlaySound(inst.sounds.attack);
        inst.SoundEmitter.PlaySound('dontstarve/wilson/attack_whoosh');
      }),
      frame(13, inst => {
        inst.components.combat.DoAttack();
      }),
    ],
    events: [EventHandler('animover', idleWhenDone)],
  }),
  // Lua 1068-1099. Not ported (Lua 1084-1086): the lunar merm's DoThorns.
  State<Inst, Name>({
    name: 'hit',
    tags: ['hit', 'busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();

      inst.AnimState.PlayAnimation(clips.hit.name);

      inst._last_hitreact_time = GetTime();
    },
    timeline: [frame(0, inst => inst.SoundEmitter.PlaySound(inst.sounds.hit))],
    events: [EventHandler('animover', idleWhenDone)],
  }),
  // Lua 1101-1138. Not ported (Lua 1111, 1120-1121): the death of a shadow parasite's host.
  State<Inst, Name>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.death.name);

      RemovePhysicsColliders(inst);
      inst.DropDeathLoot();
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('corpse');
        }
      }),
    ],
    timeline: [
      frame(0, inst => {
        // Not ported (Lua 1131): TestForShadowDeath(), the skill tree's shadow merm.
        inst.SoundEmitter.PlaySound(inst.sounds.death);
      }),
    ],
  }),

  // hallowed nights 2026

  // Lua 1142-1165
  State<Inst, Name>({
    name: 'hn_walk_start',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation(clips.halloween_walk_pre.name);
    },
    timeline: [frame(6, PlayFootstep)],
    events: [
      EventHandler('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('hn_walk');
        }
      }),
    ],
  }),
  // Lua 1167-1193
  State<Inst, Name>({
    name: 'hn_walk',
    tags: ['moving', 'canrotate'],
    onenter: (inst, t0) => {
      inst.components.locomotor.WalkForward();
      if (!inst.AnimState.IsCurrentAnimation(clips.halloween_walk_loop.name)) {
        inst.AnimState.PlayAnimation(clips.halloween_walk_loop.name, true);
      }
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());

      if (inst.components.combat.HasTarget()) {
        inst.sg.statemem.hn_walk_t0 = t0 ?? GetTime();
      }
    },
    timeline: [frame(0, DoMummyIdleSound), frame(27, PlayFootstep), frame(55, PlayFootstep)],
    ontimeout: inst => {
      inst.sg.goToState('hn_walk', inst.sg.statemem.hn_walk_t0);
    },
  }),
  // Lua 1195-1217
  State<Inst, Name>({
    name: 'hn_walk_stop',
    tags: ['canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.halloween_walk_pst.name);
    },
    timeline: [frame(0, PlayFootstep)],
    events: [EventHandler('animover', idleWhenDone)],
  }),
  // Lua 1219-1249
  State<Inst, Name>({
    name: 'hn_run_start',
    tags: ['moving', 'running', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.runspeed = dstUnitsToWorld(tuning.HN_MONSTER_WALKSPEED);
      inst.components.locomotor.RunForward();
      inst.AnimState.PlayAnimation(clips.halloween_run_pre.name);
      if (inst.sg.lasttags?.has('moving')) {
        PlayFootstep(inst);
      }
    },
    timeline: [
      frame(0, DoMummyIdleSound),
      frame(11, inst => {
        inst.components.locomotor.runspeed =
          inst.components.locomotor.runspeed * 0.75 + dstUnitsToWorld(tuning.HN_MONSTER_RUNSPEED) * 0.25;
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('hn_run', randomInt(2, 3));
        }
      }),
    ],
  }),
  // Lua 1251-1280
  State<Inst, Name>({
    name: 'hn_run',
    tags: ['moving', 'running', 'canrotate'],
    onenter: (inst, sounddelay) => {
      inst.components.locomotor.runspeed =
        (inst.components.locomotor.runspeed + dstUnitsToWorld(tuning.HN_MONSTER_RUNSPEED)) * 0.5;
      inst.components.locomotor.RunForward();
      if (!inst.AnimState.IsCurrentAnimation(clips.were_run_loop.name)) {
        inst.AnimState.PlayAnimation(clips.were_run_loop.name, true);
      }
      inst.sg.statemem.sounddelay = sounddelay ?? 0;
      if ((inst.sg.statemem.sounddelay as number) <= 0) {
        DoMummyIdleSound(inst);
        inst.sg.statemem.sounddelay = randomInt(3, 4);
      }
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    timeline: [frame(0, PlayFootstep), frame(10, PlayFootstep)],
    ontimeout: inst => {
      inst.sg.goToState('hn_run', (inst.sg.statemem.sounddelay as number) - 1);
    },
  }),
  // Lua 1282-1358
  State<Inst, Name>({
    name: 'hn_attack',
    tags: ['attack', 'busy', 'jumping'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.components.locomotor.Clear();
      inst.ClearBufferedAction();
      inst.components.combat.StartAttack();
      inst.AnimState.PlayAnimation(clips.were_atk_pre.name); //15 frames
      inst.AnimState.SetFrame(4);
      // Lua omits the loop here; the queued halloween_atk_pst ends it.
      inst.AnimState.PushAnimation(clips.were_atk.name, false); //7 frames
      inst.AnimState.PushAnimation(clips.halloween_atk_pst.name, false);

      const target = inst.components.combat.target as PrefabInstance | undefined;
      if (target !== undefined && target.components.locomotor === undefined) {
        // GetDistanceSqToInst in DST units: the Lua clamps the squared distance itself.
        const dist1 = inst.GetDistanceSqToInst(target) / (WORLD_SCALE * WORLD_SCALE);
        const dist = 1.883;
        inst.sg.statemem.speedmult = dist1 > 0 ? Math.min(dist1, dist) / dist : 0;
      } else {
        inst.sg.statemem.speedmult = 1;
      }
      lunge(inst, 3);
    },
    timeline: [
      frame(0, inst => {
        PlayFootstep(inst);
        inst.SoundEmitter.PlaySound('dontstarve/creatures/merm/mermummy_idle');
        inst.sg.mem.mummy_idle_sound_delay = GetTime() + 1.5;
      }),
      frame(10 - 4, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/bearger/swhoosh', undefined, 0.7)),
      frame(15 - 4, inst => {
        inst.SoundEmitter.PlaySound('dontstarve/creatures/merm/mermummy_attack');
        lunge(inst, 8);
      }),
      frame(16 - 4, inst => {
        PlayFootstep(inst);
        inst.components.combat.DoAttack();
      }),
      frame(17 - 4, inst => lunge(inst, 4)),
      frame(18 - 4, inst => lunge(inst, 2)),
      frame(19 - 4, inst => lunge(inst, 1)),
      frame(20 - 4, inst => lunge(inst, 0.5)),
      frame(21 - 4, inst => {
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
        inst.sg.removeStateTag('jumping');
      }),
      frame(15 - 4 + 7 + 4, inst => inst.sg.addStateTag('caninterrupt')),
    ],
    events: [EventHandler('animqueueover', idleWhenDone)],
    onexit: inst => {
      if (inst.sg.hasStateTag('jumping')) {
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
      }
    },
  }),
];

// Lua 1361-1383
CommonStates.AddWalkStates(states, { walktimeline: [frame(0, PlayFootstep), frame(12, PlayFootstep)] });
CommonStates.AddRunStates(states, { runtimeline: [frame(0, PlayFootstep), frame(10, PlayFootstep)] });

CommonStates.AddSleepStates(states, {
  sleeptimeline: [frame(35, inst => inst.SoundEmitter.PlaySound('dontstarve/creatures/merm/sleep'))],
});

CommonStates.AddSimpleActionState(states, 'gohome', clips.pig_pickup.name, 4 * FRAMES, ['busy']);
CommonStates.AddSimpleState(states, 'refuse', clips.pig_reject.name, ['busy']);
CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(states);
CommonStates.AddKnockbackStates(states, undefined, { knockback: clips.smacked.name });
// Not ported (Lua 1389-1391): AddHopStates; a creature's locomotor finds no platform to hop to, so none enters them.
//   AddSinkAndWashAshoreStates and AddVoidFallStates; no drownable component is ported.
CommonStates.AddSimpleActionState(states, 'pickup', clips.pig_pickup.name, 10 * FRAMES, ['busy']);
// Not ported (Lua 1393): AddParasiteReviveState; no shadowparasitemanager revives its host.
CommonStates.AddCorpseStates(states, undefined, undefined, 'mermcorpse');
// Not ported (Lua 1396-1425): AddLunarPreRiftMutationStates, of the corpse.
CommonStates.AddInitState(states, 'idle');

const isDead = (inst: Inst) => inst.components.health.IsDead();
/** `if not (inst.sg:HasStateTag("busy") or inst.components.health:IsDead())`. */
const isFree = (inst: Inst) => !(inst.sg.hasStateTag('busy') || isDead(inst));

/** StateGraph("merm", states, events, "init", actionhandlers). */
export function MermStateGraph(inst: Inst): MermGraph {
  const sg: MermGraph = new StateGraphInstance<Inst, Name>(inst, states, actionhandlers);
  // Lua 67-74. Not ported (Lua 73-74): OnSink and OnFallInVoid, as their states.
  for (const event of [
    CommonHandlers.OnSleep<Inst, Name>(),
    CommonHandlers.OnFreeze<Inst, Name>(),
    CommonHandlers.OnElectrocute<Inst, Name>(),
    CommonHandlers.OnKnockback<Inst, Name>(),
    CommonHandlers.OnDeath<Inst, Name>(),
    // Lua 72 CommonHandlers.OnHop is not listed: without hop states its handler has no state to go to.
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }

  // Lua 76-84
  sg.listenForEvent('doattack', inst => {
    if (
      !isDead(inst) &&
      (!inst.sg.hasStateTag('busy') ||
        (inst.sg.hasStateTag('hit') && !inst.sg.hasAnyStateTag('electrocute', 'shadow_hit')))
    ) {
      inst.sg.goToState(GetAttackState(inst));
    }
  });
  // Lua 85-106
  sg.listenForEvent('locomote', inst => {
    const is_moving = inst.sg.hasStateTag('moving');
    const is_running = inst.sg.hasStateTag('running');
    const is_idling = inst.sg.hasStateTag('idle');

    const should_move = inst.components.locomotor.WantsToMoveForward();
    const should_run = inst.components.locomotor.WantsToRun();

    if (is_moving && !should_move) {
      inst.sg.goToState(inst.mummy ? 'hn_walk_stop' : is_running ? 'run_stop' : 'walk_stop');
    } else if ((is_idling && should_move) || (is_moving && should_move && is_running !== should_run)) {
      if (inst.mummy) {
        inst.sg.goToState(should_run ? 'hn_run_start' : 'hn_walk_start');
      } else {
        inst.sg.goToState(should_run ? 'run_start' : 'walk_start');
      }
    }
  });
  // Lua 107-120
  sg.listenForEvent('attacked', (inst, data) => {
    if (!isDead(inst)) {
      if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as never)) {
        return;
      } else if (
        !CommonHandlers.HitRecoveryDelay(inst, undefined, tuning.MERM_MAX_STUN_LOCKS) &&
        (!inst.sg.hasStateTag('busy') || inst.sg.hasAnyStateTag('caninterrupt', 'frozen'))
      ) {
        inst.sg.goToState(GetHitState(inst));
      }
    }
  });
  // Not ported (Lua 121-125): attackdodged, pushed only by the skill tree's crown buff.

  // Lua 127-152
  sg.listenForEvent('onarrivedatthrone', inst => {
    if (isDead(inst)) {
      return;
    }

    const player_close = FindClosestPlayerToInst(inst, dstUnitsToWorld(5), true);
    if (player_close) {
      inst.ForceFacePoint(player_close.getPosition());
    }

    if (!inst.sg.hasStateTag('transforming')) {
      if (TheWorld.components.mermkingmanager?.ShouldTransform(inst)) {
        if (inst.sg.hasStateTag('sitting')) {
          inst.sg.goToState('getup');
        } else if (!inst.sg.hasStateTag('gettingup')) {
          inst.sg.goToState('transform_to_king');
        }
      } else if (!inst.sg.hasStateTag('sitting') && player_close === undefined) {
        inst.sg.goToState('sitdown');
      } else if (player_close && inst.sg.hasStateTag('sitting')) {
        inst.sg.goToState('getup');
      }
    }
  });
  // Lua 154-156
  sg.listenForEvent('getup', inst => inst.sg.goToState('getup'));
  // Not ported (Lua 158-163, 183-187, 195-197): mutated, demutated, merm_lunar_revive and shadowmerm_spawn, of the
  // skill tree's merms.
  // Lua 165-170
  sg.listenForEvent('onmermkingcreated_anywhere', inst => inst.sg.goToState('buff'));
  sg.listenForEvent('onmermkingdestroyed_anywhere', inst => inst.sg.goToState('debuff'));
  // Lua 171-180
  sg.listenForEvent('cheer', inst => {
    if (isFree(inst)) {
      inst.sg.goToState('cheer');
    }
  });
  sg.listenForEvent('win_yotb', inst => {
    if (isFree(inst)) {
      inst.sg.goToState('win_yotb');
    }
  });
  // Lua 189-193
  sg.listenForEvent('merm_use_building', (inst, data) => {
    if (isFree(inst)) {
      inst.sg.goToState('use_building', data);
    }
  });
  // Not ported (Lua 200): CommonHandlers.OnCorpseChomped; nothing chomps a merm's corpse.
  sg.goToState('init');
  return sg;
}
