import { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { AmphibiousCreature } from '../../componets/src/amphibiouscreature';
import type { CombatInst } from '../../componets/src/combat';
import type { EventData } from '../../componets/src/entityEvents';
import { luaFunction } from '../../componets/src/luaTrace';
import type { SpiderMutator } from '../../componets/src/spidermutator';
import type { BufferedActionObject } from './bufferedaction';
import type { Timer } from '../../componets/src/timer';
import { SPIDER_WATER_CONFIG as CONFIG } from '../../prefab/src/generated/spider_water.schema';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { hasSoundEvent, type SoundEventPath } from '../../prefab/src/sound';
import type { SpiderInstance } from '../../prefab/src/spider';
import type { SpiderGraph } from './SGspider';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { CommonHandlers, CommonStates, oncorpsedeathanimover } from './commonstates';
import {
  ActionHandler,
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type DefaultStateGraphSpec,
  type StateDefinition,
} from './stategraph';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/**
 * stategraphs/SGspider_water.lua. Not ported: CommonHandlers.OnCorpseChomped (Lua 74) with the corpse prefab's states, and
 * AddLunarPreRiftMutationStates (Lua 575-612; no lunar rift mutation).
 */
export type SpiderWaterStateName =
  | 'init'
  | 'idle'
  | 'death'
  | 'premoving'
  | 'moving'
  | 'eat'
  | 'eat_loop'
  | 'taunt'
  | 'investigate'
  | 'attack'
  | 'hit'
  | 'dropper_enter'
  | 'trapped'
  | 'mutate'
  | 'mutate_pst'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'knockback'
  | 'knockbacklanded'
  | 'hop_pre'
  | 'hop_pst'
  | 'hop_antic'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'corpse';
type Name = SpiderWaterStateName;

/** The water spider: create_water adds amphibiouscreature and timer to what create_common gives every spider. */
type Inst = SpiderInstance & {
  readonly sg: SpiderWaterGraph;
  readonly components: SpiderInstance['components'] & {
    amphibiouscreature: AmphibiousCreature;
    timer: Timer;
  };
};

export type SpiderWaterGraph = StateGraphInstance<Inst, Name>;

/** The ocean fish SGspider_water's eat state reads: components/oceanfishable.lua, on fish this project has not ported. */
interface OceanFishableTarget {
  readonly components: {
    oceanfishable?: {
      GetRod(): { readonly components: { readonly oceanfishingrod: { readonly fisher?: CombatInst } } } | undefined;
    };
  };
}

const { clips, timelineFrames, timeouts, locomotor } = CONFIG;

/** The EAT target as the action handler reads it: a mutator item's spidermutator. */
type MutatorTarget = BufferedActionObject & {
  readonly components: { readonly spidermutator?: SpiderMutator };
};

// Lua 5-18
const actionhandlers = [
  ActionHandler<Inst, Name>('EAT', (inst, action) => {
    // An EAT target tagged spidermutator is a mutator item, which has the component (spider_mutators.lua 47, 67).
    const target = action.target as MutatorTarget;
    if (target.hasTag('spidermutator') && target.components.spidermutator!.CanMutate(inst)) {
      target.components.spidermutator!.Mutate(inst, true);
      return 'mutate';
    } else {
      return 'eat';
    }
  }),
  ActionHandler<Inst, Name>('GOHOME', 'investigate'),
  ActionHandler<Inst, Name>('INVESTIGATE', 'investigate'),
];

// Lua 29-38
const onattacked = luaFunction('SGspider_water.attacked', (inst: Inst, data: unknown) => {
  //V2C: health check since corpse shares this SG
  if (inst.components.health && !inst.components.health.IsDead()) {
    if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as never)) {
      return;
    } else if (!inst.sg.hasAnyStateTag('electrocute', 'knockback') || inst.sg.hasStateTag('caninterrupt')) {
      inst.sg.goToState('hit'); // can still attack
    }
  }
});

/** combat.lua TryAttack pushes doattack with its target, an entity. */
type DoAttackData = { target: CombatInst & PrefabInstance };

// Lua 40-45
const ondoattack = luaFunction('SGspider_water.doattack', (inst: Inst, data: DoAttackData) => {
  if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
    //target CAN go invalid because SG events are buffered
    inst.sg.goToState('attack', data.target);
  }
});

// Lua 47-59
const onlocomote = luaFunction('SGspider_water.locomote', (inst: Inst) => {
  if (!inst.sg.hasStateTag('busy')) {
    const is_moving = inst.sg.hasStateTag('moving');
    const wants_to_move = inst.components.locomotor.WantsToMoveForward();
    if (!inst.sg.hasStateTag('attack') && is_moving !== wants_to_move) {
      if (wants_to_move) {
        inst.sg.goToState('premoving');
      } else {
        inst.sg.goToState('idle', clips.walk_pst.name);
      }
    }
  }
});

// Lua 61-65
const ontrapped = (inst: Inst) => {
  if (!inst.sg.hasStateTag('busy')) {
    inst.sg.goToState('trapped');
  }
};

// Lua 67-71
const onmutate = (inst: Inst) => {
  if (!inst.sg.hasStateTag('mutating')) {
    inst.sg.goToState('mutate');
  }
};

/** Lua 77-79. */
export function SoundPath(event: string): SoundEventPath {
  const path = CONFIG.soundPath + event;
  if (!hasSoundEvent(path)) {
    throw new Error(`No sound event ${path}`);
  }
  return path;
}

/** Lua 81-83. */
export function go_to_idle(inst: Inst): void {
  inst.sg.goToState('idle');
}

/** Lua 85-106. */
export const do_mutate = luaFunction('do_mutate', (inst: Inst): void => {
  inst.components.inventory.DropEverything();

  const new_spider = SpawnPrefab(inst.mutation_target!, inst.position.clone());
  if (new_spider) {
    // SpawnPrefab's position is the spider's: Transform:SetPosition(x, y, z). mutation_target names a spider that
    // SGspider drives, as spidermutator.lua's targets all are.
    const spider = new_spider as SpiderInstance;

    const leader = inst.components.follower && inst.components.follower.GetLeader();
    if (leader) {
      spider.components.follower.SetLeader(leader);
    }

    if (inst.components.combat.HasTarget()) {
      spider.components.combat.SetTarget(inst.components.combat.target);
    }

    (spider.sg as SpiderGraph).goToState('mutate_pst');

    inst.remove();
  }
});

/** A sound played only on land or only in the water, as the moving and premoving timelines check in_water. */
const landSound = (frame: number, event: string) =>
  TimeEvent<Inst, Name>(frame * FRAMES, inst => {
    if (!inst.components.amphibiouscreature.in_water) {
      inst.SoundEmitter.PlaySound(SoundPath(event));
    }
  });

/** easing.lua inQuad(t, b, c, d). */
const inQuad = (t: number, b: number, c: number, d: number) => {
  t = t / d;
  return c * t ** 2 + b;
};

const DEGREES = Math.PI / 180;

const states: StateDefinition<Inst, Name>[] = [
  // Lua 110-132
  State<Inst, Name>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, start_anim) => {
      inst.physics.Stop();

      if (start_anim) {
        inst.AnimState.PlayAnimation(start_anim as string);
        inst.AnimState.PushAnimation(clips.idle.name, true);
      } else {
        inst.AnimState.PlayAnimation(clips.idle.name, true);
      }

      if (Math.random() < timeouts.idle.chance) {
        inst.sg.setTimeout(Math.random() * timeouts.idle.random + timeouts.idle.base);
      }
    },
    ontimeout: inst => {
      inst.sg.goToState('taunt');
    },
  }),
  // Lua 134-151
  State<Inst, Name>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.SoundEmitter.PlaySound(SoundPath('die'));
      inst.AnimState.PlayAnimation(clips.death.name);
      inst.AnimState.PushAnimation(clips.death_idle.name, true);
      inst.physics.Stop();
      RemovePhysicsColliders(inst);
      inst.DropDeathLoot();
    },
    // CommonHandlers.OnCorpseDeathAnimOver()
    events: [EventHandler('animover', inst => oncorpsedeathanimover(inst))],
  }),
  // Lua 153-182
  State<Inst, Name>({
    name: 'premoving',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      if (inst.components.amphibiouscreature.in_water) {
        inst.physics.Stop();
      } else {
        inst.components.locomotor.WalkForward();
      }
      inst.AnimState.PlayAnimation(clips.walk_pre.name);
    },
    timeline: [landSound(timelineFrames.premoving[0], 'walk_spider')],
    events: [EventHandler('animover', inst => inst.sg.goToState('moving'))],
  }),
  // Lua 183-287
  State<Inst, Name>({
    name: 'moving',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      if (inst.components.amphibiouscreature.in_water) {
        inst.components.locomotor.runspeed = dstUnitsToWorld(locomotor.oceanFloatSpeed);
        inst.components.locomotor.RunForward();

        inst.SoundEmitter.PlaySound(SoundPath('walk_water'));
      } else {
        inst.components.locomotor.WalkForward();
      }

      inst.AnimState.PushAnimation(clips.walk_loop.name);
    },
    timeline: [
      // ON LAND TIME EVENTS
      landSound(timelineFrames.moving[0], 'walk_spider'),
      landSound(timelineFrames.moving[1], 'walk_spider'),
      landSound(timelineFrames.moving[2], 'walk_spider'),
      landSound(timelineFrames.moving[4], 'walk_spider'),
      // IN WATER TIME EVENTS
      TimeEvent<Inst, Name>(timelineFrames.moving[3] * FRAMES, inst => {
        if (inst.components.amphibiouscreature.in_water) {
          inst.SoundEmitter.PlaySound(SoundPath('walk_water'));
        }
      }),
      TimeEvent<Inst, Name>(timelineFrames.moving[5] * FRAMES, inst => {
        if (inst.components.amphibiouscreature.in_water) {
          inst.components.locomotor.runspeed = dstUnitsToWorld(locomotor.oceanDashSpeed);
          inst.components.locomotor.RunForward();
          inst.SoundEmitter.PlaySound('turnoftides/common/together/water/swim/walk_water_med');
          // Spawn a wake opposite of our movement direction
          const rotation = inst.rotation - 180;
          const reverse_rot = rotation - Math.floor(rotation / 360) * 360;
          const theta = reverse_rot * DEGREES;
          const pos = inst
            .getPosition()
            .clone()
            .add(new Vector3(Math.cos(theta), 0, -Math.sin(theta)).multiplyScalar(dstUnitsToWorld(0.5)));
          // spider.lua 1002-1084: PushWaterFx takes an entity of boat_water_fx's art at 0.7 scale from a pool of its own;
          // here world fx draws it.
          const fx = SpawnPrefab('boat_water_fx', pos);
          fx?.setRotation(reverse_rot - 90);
          fx?.AnimState.SetScale(0.7, 0.7);
        }
      }),
    ],
    onupdate: (inst, dt) => {
      if (inst.components.amphibiouscreature.in_water) {
        const [current_speed] = inst.physics.GetMotorVel();
        if (current_speed > dstUnitsToWorld(locomotor.oceanFloatSpeed)) {
          inst.sg.statemem._dashtime = ((inst.sg.statemem._dashtime as number | undefined) ?? 0) + dt;
          const new_speed =
            -1 *
            inQuad(
              inst.sg.statemem._dashtime as number,
              -locomotor.oceanDashSpeed,
              locomotor.oceanDashSpeed - locomotor.oceanFloatSpeed,
              timeouts.dashFrames * FRAMES,
            );
          // Locomotor only updates its speed when RunForward is called,
          // but we shouldn't need to call that constantly. Might as well
          // keep runspeed updated though.
          inst.physics.SetMotorVel(dstUnitsToWorld(new_speed), 0, 0);
          inst.components.locomotor.runspeed = dstUnitsToWorld(new_speed);
        }
      }
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('moving'))],
    onexit: inst => {
      if (inst.components.amphibiouscreature.in_water) {
        inst.components.locomotor.runspeed = dstUnitsToWorld(locomotor.runspeed);
      }
    },
  }),
  // Lua 288-354
  State<Inst, Name>({
    name: 'eat',
    tags: ['busy'],
    onenter: (inst, forced) => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.eat.name);
      inst.sg.statemem.forced = forced as boolean | undefined;
    },
    timeline: [
      TimeEvent<Inst, Name>(timelineFrames.eat[0] * FRAMES, inst => {
        if (inst.components.amphibiouscreature.in_water) {
          SpawnPrefab('ocean_splash_small1', inst.position);
        }
        inst.SoundEmitter.PlaySound(SoundPath('eat'), 'eating');
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        inst.sg.statemem._eating = false;
        const action = inst.GetBufferedAction();
        const target = action?.target as (PrefabInstance & OceanFishableTarget) | undefined;
        if (action && target && target.isValid()) {
          // If somebody is fishing this fish, consider it an attack on you and go after them.
          if (target.components.oceanfishable) {
            const rod = target.components.oceanfishable.GetRod();
            if (rod) {
              // The Lua's data has the attacker and no damage, which combat.lua's GetAttacked always sends.
              inst.PushEvent('attacked', { attacker: rod.components.oceanfishingrod.fisher } as EventData<'attacked'>);
            }
            // Easier for oceanfishable things for us to just remove them
            // instead of trying to "really" eat them
            target.remove();
            inst.sg.statemem._eating = true;
            inst.ClearBufferedAction();
          } else {
            inst.sg.statemem._eating = inst.PerformBufferedAction();
          }
        }
        // If we ate something, do our chewing loop. Otherwise go straight to idle.
        if (inst.sg.statemem._eating) {
          inst.components.timer.StartTimer('eat_cooldown', CONFIG.eatCooldown);
          inst.sg.goToState('eat_loop');
        } else {
          inst.sg.goToState('idle');
        }
      }),
    ],
    onexit: inst => {
      inst.ClearBufferedAction();
      if (!inst.sg.statemem._eating) {
        inst.SoundEmitter.KillSound('eating');
      }
    },
  }),
  // Lua 355-373
  State<Inst, Name>({
    name: 'eat_loop',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.eat_loop.name, true);
      inst.sg.setTimeout(timeouts.eatLoop.base + Math.random() * timeouts.eatLoop.random);
    },
    ontimeout: inst => {
      inst.sg.goToState('idle', clips.eat_pst.name);
    },
    onexit: inst => {
      inst.SoundEmitter.KillSound('eating');
    },
  }),
  // Lua 374-389
  State<Inst, Name>({
    name: 'taunt',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.taunt.name);
      inst.SoundEmitter.PlaySound(SoundPath('scream'));
    },
    events: [EventHandler('animover', go_to_idle)],
  }),
  // Lua 390-408
  State<Inst, Name>({
    name: 'investigate',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.taunt.name);
      inst.SoundEmitter.PlaySound(SoundPath('scream'));
    },
    events: [
      EventHandler('animover', inst => {
        inst.PerformBufferedAction();
        inst.sg.goToState('idle');
      }),
    ],
  }),
  // Lua 409-436
  State<Inst, Name>({
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => {
      inst.physics.Stop();
      inst.components.combat.StartAttack();
      inst.AnimState.PlayAnimation(clips.atk.name);
      inst.sg.statemem.target = target as CombatInst | undefined;
    },
    timeline: [
      TimeEvent<Inst, Name>(timelineFrames.attack[0] * FRAMES, inst => {
        inst.SoundEmitter.PlaySound(SoundPath('Attack'));
        inst.SoundEmitter.PlaySound(SoundPath('attack_grunt'));
      }),
      TimeEvent<Inst, Name>(timelineFrames.attack[1] * FRAMES, inst => {
        inst.components.combat.DoAttack(inst.sg.statemem.target as CombatInst | undefined);
      }),
    ],
    events: [EventHandler('animover', go_to_idle)],
  }),
  // Lua 437-450
  State<Inst, Name>({
    name: 'hit',
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.hit.name);
      inst.physics.Stop();
    },
    events: [EventHandler('animover', go_to_idle)],
  }),
  // Lua 451-466
  State<Inst, Name>({
    name: 'dropper_enter',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.enter.name);
      inst.SoundEmitter.PlaySound('dontstarve/creatures/spider/descend');
    },
    events: [EventHandler('animqueueover', go_to_idle)],
  }),
  // Lua 467-484
  State<Inst, Name>({
    name: 'trapped',
    tags: ['busy', 'trapped', 'noelectrocute', 'noknockback'],
    onenter: inst => {
      inst.physics.Stop();
      inst.ClearBufferedAction();
      inst.AnimState.PlayAnimation(clips.cower.name);
      inst.AnimState.PushAnimation(clips.cower_loop.name, true);
      inst.sg.setTimeout(timeouts.trapped);
    },
    ontimeout: go_to_idle,
  }),
  // Lua 485-507
  State<Inst, Name>({
    name: 'mutate',
    tags: ['busy', 'mutating', 'noelectrocute', 'noknockback'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.mutate_pre.name);
      inst.SoundEmitter.PlaySound('webber2/common/mutate');
    },
    events: [
      EventHandler('animover', inst => {
        SpawnPrefab('spider_mutate_fx', inst.position);
        inst.DoTaskInTime(timeouts.mutate, do_mutate);
      }),
    ],
  }),
  // Lua 508-522
  State<Inst, Name>({
    name: 'mutate_pst',
    tags: ['busy', 'mutating', 'noelectrocute', 'noknockback'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.mutate_pst.name);
    },
    events: [EventHandler('animqueueover', go_to_idle)],
  }),
];

// Lua 524-536
CommonStates.AddSleepExStates(states, {
  starttimeline: [TimeEvent<Inst, Name>(0 * FRAMES, inst => inst.SoundEmitter.PlaySound(SoundPath('fallAsleep')))],
  sleeptimeline: [TimeEvent<Inst, Name>(35 * FRAMES, inst => inst.SoundEmitter.PlaySound(SoundPath('sleeping')))],
  waketimeline: [TimeEvent<Inst, Name>(0 * FRAMES, inst => inst.SoundEmitter.PlaySound(SoundPath('wakeUp')))],
});
CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(states);
CommonStates.AddKnockbackStates(states);
// Lua 539-567
CommonStates.AddAmphibiousCreatureHopStates(
  states,
  {
    // config
    swimming_clear_collision_frame: timelineFrames.hopPre[1] * FRAMES,
  },
  undefined,
  {
    // timelines
    hop_pre: [
      TimeEvent<Inst, Name>(timelineFrames.hopPre[0] * FRAMES, inst => {
        if (inst.hasTag('swimming')) {
          SpawnPrefab('splash_green', inst.position);
        }
      }),
    ],
    hop_pst: [
      TimeEvent<Inst, Name>(timelineFrames.hopPst[0] * FRAMES, inst => {
        if (inst.hasTag('swimming')) {
          inst.components.locomotor.Stop();
          SpawnPrefab('splash_green', inst.position);
        }
      }),
      TimeEvent<Inst, Name>(timelineFrames.hopPst[1] * FRAMES, inst => {
        if (!inst.hasTag('swimming')) {
          inst.components.locomotor.StopMoving();
        }
      }),
    ],
  },
);
// Lua 568
CommonStates.AddWalkStates(states);
// Lua 570-573
CommonStates.AddCorpseStates(states, {
  corpse: () => [clips.death_idle.name, true],
});
// Not ported (Lua 575-612): AddLunarPreRiftMutationStates; no lunar rift mutation is ported.
// Lua 613
CommonStates.AddInitState(states, 'idle');

/** Lua 614: StateGraph("spider_water", states, events, "init", actionhandlers). */
export function SpiderWaterStateGraph(inst: SpiderInstance): SpiderWaterGraph {
  const sg = new StateGraphInstance<Inst, Name>(inst as Inst, states, actionhandlers);
  // Lua 20-75
  for (const event of [
    CommonHandlers.OnSleepEx<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnFreeze<Inst, Name>(),
    CommonHandlers.OnElectrocute<Inst, Name>(),
    CommonHandlers.OnHop<Inst, Name>(),
    CommonHandlers.OnDeath<Inst, Name>(),
    CommonHandlers.OnKnockback<Inst, Name>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('attacked', onattacked);
  sg.listenForEvent('doattack', (inst, data) => ondoattack(inst, data as DoAttackData));
  sg.listenForEvent('locomote', onlocomote);
  sg.listenForEvent('trapped', ontrapped);
  sg.listenForEvent('mutate', onmutate);
  // Not ported (Lua 74): CommonHandlers.OnCorpseChomped, which only a corpse prefab's chomper sends.
  sg.goToState('init');
  return sg;
}
