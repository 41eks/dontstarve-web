import type { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { luaFunction } from '../../componets/src/luaTrace';
import type { SpiderMutator } from '../../componets/src/spidermutator';
import type { BufferedActionObject } from './bufferedaction';
import { isValidInst, type CombatInst } from '../../componets/src/combat';
import type { SpiderInstance } from '../../prefab/src/spider';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { SPIDER_CONFIG as CONFIG } from '../../prefab/src/generated/spider.schema';
import { SPIDER_WARRIOR_CONFIG as WARRIOR } from '../../prefab/src/generated/spider_warrior.schema';
import { SPIDER_HEALER_CONFIG as HEALER } from '../../prefab/src/generated/spider_healer.schema';
import { SPIDER_DROPPER_CONFIG as DROPPER } from '../../prefab/src/generated/spider_dropper.schema';
import { SPIDER_SPITTER_CONFIG as SPITTER } from '../../prefab/src/generated/spider_spitter.schema';
import { SPIDER_HIDER_CONFIG as HIDER } from '../../prefab/src/generated/spider_hider.schema';
import { SPIDER_MOON_CONFIG as MOON } from '../../prefab/src/generated/spider_moon.schema';
import { GetTime } from '../../signals/src/gameTimeScheduler';
import { hasSoundEvent } from '../../prefab/src/sound';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { CommonHandlers, CommonStates } from './commonstates';
import {
  ActionHandler,
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
} from './stategraph';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/**
 * stategraphs/SGspider.lua, for the spider, the spider warrior, the spider dropper, the spider healer, the spider
 * spitter, the spider hider and the moon spider. Not ported: the parasite_revive state and its branches;
 * CommonHandlers.OnHop with AddHopStates (no common hop states), OnCorpseChomped and the corpse prefab's states, and
 * AddLunarPreRiftMutationStates (no lunar rift mutation).
 */
export type SpiderStateName =
  | 'death'
  | 'premoving'
  | 'moving'
  | 'idle'
  | 'eat'
  | 'eat_loop'
  | 'born'
  | 'taunt'
  | 'investigate'
  | 'attack'
  | 'warrior_attack'
  | 'spitter_attack'
  | 'spike_attack'
  | 'spike_attack_pst'
  | 'heal'
  | 'hit'
  | 'hit_stunlock'
  | 'shield'
  | 'shield_end'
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
  | 'sink'
  | 'washed_ashore'
  | 'abyss_fall'
  | 'abyss_drop'
  | 'corpse';
type Name = SpiderStateName;

/** A spider whose create_common took SGspider, the stategraph of every spider but the water spider. */
type Inst = SpiderInstance & { readonly sg: SpiderGraph };

export type SpiderGraph = StateGraphInstance<Inst, Name>;
const clips = CONFIG.clips;
const { timeouts, timelineFrames } = CONFIG;
/** warrior_attack's frames: attack_grunt, Jump, the leap's SetMotorVelOverride, Attack, DoAttack, its end. */
const warriorFrames = WARRIOR.timelineFrames.warriorAttack;
/** heal's frames: the heal sound and DoHeal. */
const healFrames = HEALER.timelineFrames.heal;
/** spitter_attack's frames: spit_web, then DoAttack and spit_voice. */
const spitterFrames = SPITTER.timelineFrames.spitterAttack;
/** spike_attack's frames: Attack, attack_grunt, then DoSpikeAttack. */
const spikeFrames = MOON.timelineFrames.spikeAttack;

// Lua 118-120. spider.lua's SoundPath builds the event name; a name the FMOD project lacks plays nothing.
const PlaySpiderSound = (inst: Inst, event: string, name?: string) => {
  const path = inst.SoundPath(inst, event);
  if (hasSoundEvent(path)) {
    inst.SoundEmitter.PlaySound(path, name);
  }
};
const sound = (frame: number, event: string) =>
  TimeEvent<Inst, Name>(frame * FRAMES, inst => PlaySpiderSound(inst, event));

/** The EAT target as the action handler reads it: a mutator item's spidermutator. */
type MutatorTarget = BufferedActionObject & {
  readonly components: { readonly spidermutator?: SpiderMutator };
};

// Lua 3-17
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
  ActionHandler<Inst, Name>('GOHOME', 'eat'),
  ActionHandler<Inst, Name>('INVESTIGATE', 'investigate'),
];

// Lua 29-44
const onattacked = luaFunction('SGspider.attacked', (inst: Inst, data: unknown) => {
  //V2C: health check since corpse shares this SG
  if (inst.components.health && !inst.components.health.IsDead()) {
    if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as never)) {
      return;
    } else if (!inst.sg.hasStateTag('electrocute')) {
      if (['spider_warrior', 'spider_spitter', 'spider_moon'].some(tag => inst.hasTag(tag))) {
        if (!inst.sg.hasAnyStateTag('attack', 'moving', 'knockback') || inst.sg.hasStateTag('caninterrupt')) {
          // don't interrupt attack, exit shield or moviment
          inst.sg.goToState('hit'); // can still attack
        }
      } else if (!inst.sg.hasAnyStateTag('shield', 'knockback') || inst.sg.hasStateTag('caninterrupt')) {
        inst.sg.goToState('hit_stunlock'); // can't attack during hit reaction
      }
    }
  }
});

/** combat.lua TryAttack pushes doattack with its target, an entity. */
type DoAttackData = { target: CombatInst & PrefabInstance };

// Lua 45-83
const ondoattack = luaFunction('SGspider.doattack', (inst: Inst, data: DoAttackData) => {
  if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
    //target CAN go invalid because SG events are buffered
    if (inst.hasTag('spider_warrior')) {
      inst.sg.goToState(
        isValidInst(data.target) && !inst.IsNear(data.target, dstUnitsToWorld(WARRIOR.combat.meleeRange))
          ? 'warrior_attack' //Do leap attack
          : 'attack',
        data.target,
      );
    } else if (inst.hasTag('spider_spitter')) {
      inst.sg.goToState(
        isValidInst(data.target) && !inst.IsNear(data.target, dstUnitsToWorld(SPITTER.combat.meleeRange))
          ? 'spitter_attack' //Do spit attack
          : 'attack',
        data.target,
      );
    } else if (inst.hasTag('spider_moon')) {
      inst.sg.goToState(
        isValidInst(data.target) && !inst.IsNear(data.target, dstUnitsToWorld(MOON.combat.meleeRange))
          ? 'spike_attack'
          : 'attack',
        data.target,
      );
    } else if (inst.hasTag('spider_healer')) {
      if (
        isValidInst(data.target) &&
        (inst.healtime === undefined || GetTime() - inst.healtime >= HEALER.heal.cooldown)
      ) {
        inst.sg.goToState('heal', data.target);
      } else {
        inst.sg.goToState('attack', data.target);
      }
    } else {
      inst.sg.goToState('attack', data.target);
    }
  }
});

// Lua 85-97
const onlocomote = luaFunction('SGspider.locomote', (inst: Inst) => {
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

// Lua 111
const onentershield = luaFunction('SGspider.entershield', (inst: Inst) => {
  inst.sg.goToState('shield');
});

// Lua 112
const onexitshield = luaFunction('SGspider.exitshield', (inst: Inst) => {
  inst.sg.goToState('shield_end');
});

// Lua 99-103
const ontrapped = (inst: Inst) => {
  if (!inst.sg.hasStateTag('busy')) {
    inst.sg.goToState('trapped');
  }
};

// Lua 104-108
const onmutate = (inst: Inst) => {
  if (!inst.sg.hasStateTag('mutating')) {
    inst.sg.goToState('mutate');
  }
};

const states: StateDefinition<Inst, Name>[] = [
  // Lua 124-149
  State<Inst, Name>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      PlaySpiderSound(inst, 'die');
      inst.AnimState.PlayAnimation(clips.death.name);
      inst.physics.Stop();
      // Not ported (Lua 133, 142-143): shadowthrall_parasite_hosted_death and the shadowparasitemanager.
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
  }),
  // Lua 151-169
  State<Inst, Name>({
    name: 'premoving',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation(clips.walk_pre.name);
    },
    timeline: [sound(timelineFrames.premoving[0], 'walk_spider')],
    events: [EventHandler('animover', inst => inst.sg.goToState('moving'))],
  }),
  // Lua 171-192
  State<Inst, Name>({
    name: 'moving',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.RunForward();
      inst.AnimState.PushAnimation(clips.walk_loop.name);
    },
    timeline: timelineFrames.moving.map(frame => sound(frame, 'walk_spider')),
    events: [EventHandler('animover', inst => inst.sg.goToState('moving'))],
  }),
  // Lua 194-219
  State<Inst, Name>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    ontimeout: inst => {
      inst.sg.goToState('taunt');
    },
    onenter: (inst, start_anim) => {
      inst.physics.Stop();
      // Lua 204: local animname = "idle", which nothing reads.
      if (Math.random() < timeouts.idle.chance) {
        inst.sg.setTimeout(Math.random() * timeouts.idle.random + timeouts.idle.base);
      }
      if (
        inst.IsLightGreaterThan(CONFIG.cowerLight) &&
        !inst.bedazzled &&
        !(inst.components.follower && inst.components.follower.GetLeader())
      ) {
        inst.AnimState.PlayAnimation(clips.cower.name);
        inst.AnimState.PushAnimation(clips.cower_loop.name, true);
      } else if (start_anim) {
        inst.AnimState.PlayAnimation(start_anim as string);
        inst.AnimState.PushAnimation(clips.idle.name, true);
      } else {
        inst.AnimState.PlayAnimation(clips.idle.name, true);
      }
    },
  }),
  // Lua 221-242
  State<Inst, Name>({
    name: 'eat',
    tags: ['busy'],
    onenter: (inst, forced) => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.eat.name);
      inst.sg.statemem.forced = forced as boolean | undefined;
      PlaySpiderSound(inst, 'eat', 'eating');
    },
    events: [
      EventHandler('animover', inst => {
        const state = inst.PerformBufferedAction() || inst.sg.statemem.forced ? 'eat_loop' : 'idle';
        if (state === 'idle') {
          inst.SoundEmitter.KillSound('eating');
        }
        inst.sg.goToState(state);
      }),
    ],
  }),
  // Lua 244-258
  State<Inst, Name>({
    name: 'eat_loop',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.eat_loop.name, true);
      inst.sg.setTimeout(timeouts.eatLoop.base + Math.random() * timeouts.eatLoop.random);
    },
    ontimeout: inst => {
      inst.SoundEmitter.KillSound('eating');
      inst.sg.goToState('idle', clips.eat_pst.name);
    },
  }),
  // Lua 260-272
  State<Inst, Name>({
    name: 'born',
    tags: ['busy'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.taunt.name);
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('idle'))],
  }),
  // Lua 275-289
  State<Inst, Name>({
    name: 'taunt',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.taunt.name);
      PlaySpiderSound(inst, 'scream');
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('idle'))],
  }),
  // Lua 291-308
  State<Inst, Name>({
    name: 'investigate',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.taunt.name);
      PlaySpiderSound(inst, 'scream');
    },
    events: [
      EventHandler('animover', inst => {
        inst.PerformBufferedAction();
        inst.sg.goToState('idle');
      }),
    ],
  }),
  // Lua 310-332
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
      sound(timelineFrames.attack[0], 'Attack'),
      sound(timelineFrames.attack[1], 'attack_grunt'),
      TimeEvent<Inst, Name>(timelineFrames.attack[2] * FRAMES, inst =>
        inst.components.combat.DoAttack(inst.sg.statemem.target as CombatInst | undefined),
      ),
    ],
    events: [EventHandler('animover', inst => inst.sg.goToState('idle'))],
  }),
  // Lua 334-372
  State<Inst, Name>({
    name: 'warrior_attack',
    tags: ['attack', 'canrotate', 'busy', 'jumping'],
    onenter: (inst, target) => {
      inst.components.locomotor.Stop();
      inst.components.locomotor.EnableGroundSpeedMultiplier(false);

      inst.components.combat.StartAttack();
      inst.AnimState.PlayAnimation(WARRIOR.clips.warrior_atk.name);
      inst.sg.statemem.target = target as CombatInst | undefined;
    },
    onexit: inst => {
      inst.components.locomotor.Stop();
      inst.components.locomotor.EnableGroundSpeedMultiplier(true);
      inst.physics.ClearMotorVelOverride();
    },
    timeline: [
      sound(warriorFrames[0], 'attack_grunt'),
      sound(warriorFrames[1], 'Jump'),
      TimeEvent<Inst, Name>(warriorFrames[2] * FRAMES, inst =>
        inst.physics.SetMotorVelOverride(dstUnitsToWorld(WARRIOR.leapSpeed), 0, 0),
      ),
      sound(warriorFrames[3], 'Attack'),
      TimeEvent<Inst, Name>(warriorFrames[4] * FRAMES, inst =>
        inst.components.combat.DoAttack(inst.sg.statemem.target as CombatInst | undefined),
      ),
      TimeEvent<Inst, Name>(warriorFrames[5] * FRAMES, inst => {
        inst.physics.ClearMotorVelOverride();
        inst.components.locomotor.Stop();
      }),
    ],
    events: [EventHandler('animover', inst => inst.sg.goToState('taunt'))],
  }),
  // Lua 373-430
  State<Inst, Name>({
    name: 'spitter_attack',
    tags: ['attack', 'busy', 'spitting'],
    onenter: (inst, target) => {
      if (inst.weapon !== undefined && inst.components.inventory !== undefined) {
        inst.components.inventory.Equip(inst.weapon);
      }

      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(SPITTER.clips.spit.name);

      const spit = target as (CombatInst & PrefabInstance) | undefined;
      if (spit !== undefined && isValidInst(spit)) {
        inst.sg.statemem.target = spit;
        // target:GetPosition() is a new Vector3, which onupdate overwrites in place.
        inst.sg.statemem.targetpos = spit.getPosition().clone();
        inst.ForceFacePoint(inst.sg.statemem.targetpos as Vector3);
      }
    },
    onupdate: inst => {
      const target = inst.sg.statemem.target as (CombatInst & PrefabInstance) | undefined;
      if (target !== undefined) {
        if (isValidInst(target)) {
          const pos = inst.sg.statemem.targetpos as Vector3;

          pos.copy(target.getPosition());
        } else {
          inst.sg.statemem.target = undefined;
        }
      }

      inst.ForceFacePoint(inst.sg.statemem.targetpos as Vector3);
    },
    onexit: inst => {
      if (inst.components.inventory !== undefined) {
        inst.components.inventory.Unequip('hand');
      }
    },
    timeline: [
      sound(spitterFrames[0], 'spit_web'),
      TimeEvent<Inst, Name>(spitterFrames[1] * FRAMES, inst => {
        if (inst.sg.statemem.target !== undefined) {
          inst.components.combat.DoAttack(inst.sg.statemem.target as CombatInst);
          PlaySpiderSound(inst, 'spit_voice');
        }
      }),
    ],
    events: [EventHandler('animover', inst => inst.sg.goToState('taunt'))],
  }),
  // Lua 432-455
  State<Inst, Name>({
    name: 'spike_attack',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => {
      inst.physics.Stop();
      inst.components.combat.StartAttack();
      inst.AnimState.PlayAnimation(MOON.clips.hide.name);

      inst.sg.statemem.target = (target as PrefabInstance).getPosition().clone();
    },
    timeline: [
      sound(spikeFrames[0], 'Attack'),
      sound(spikeFrames[1], 'attack_grunt'),
      TimeEvent<Inst, Name>(spikeFrames[2] * FRAMES, inst =>
        inst.DoSpikeAttack!(inst, inst.sg.statemem.target as Vector3),
      ),
    ],
    events: [EventHandler('animover', inst => inst.sg.goToState('spike_attack_pst'))],
  }),
  // Lua 457-475
  State<Inst, Name>({
    name: 'spike_attack_pst',
    tags: ['attack', 'busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(MOON.clips.hit_shield.name);
      inst.AnimState.PushAnimation(MOON.clips.unhide.name, false);
    },
    timeline: [],
    events: [EventHandler('animqueueover', inst => inst.sg.goToState('idle'))],
  }),
  // Lua 477-496
  State<Inst, Name>({
    name: 'heal',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => {
      void target;
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(HEALER.clips.heal.name);
    },
    timeline: [sound(healFrames[0], 'heal'), TimeEvent<Inst, Name>(healFrames[1] * FRAMES, inst => inst.DoHeal!(inst))],
    events: [EventHandler('animover', inst => inst.sg.goToState('idle'))],
  }),
  // Lua 498-510 (hit), 512-526 (hit_stunlock)
  State<Inst, Name>({
    name: 'hit',
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.hit.name);
      inst.physics.Stop();
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('idle'))],
  }),
  State<Inst, Name>({
    name: 'hit_stunlock',
    tags: ['busy'],
    onenter: inst => {
      PlaySpiderSound(inst, 'hit_response');
      inst.AnimState.PlayAnimation(clips.hit.name);
      inst.physics.Stop();
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('idle'))],
  }),
  // Lua 528-543. behaviours/useshield.lua's entershield enters it.
  State<Inst, Name>({
    name: 'shield',
    tags: ['busy', 'shield'],
    onenter: inst => {
      //If taking fire damage, spawn fire effect.
      inst.components.health.SetAbsorptionAmount(HIDER.shellAbsorb);
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(HIDER.clips.hide.name);
      inst.AnimState.PushAnimation(HIDER.clips.hide_loop.name);
    },
    onexit: inst => {
      inst.components.health.SetAbsorptionAmount(0);
    },
  }),
  // Lua 545-557
  State<Inst, Name>({
    name: 'shield_end',
    tags: ['busy', 'shield'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(HIDER.clips.unhide.name);
    },
    events: [EventHandler('animqueueover', inst => inst.sg.goToState('idle'))],
  }),
  // Lua 559-573. dropperweb.lua, oceanvine_cocoon.lua and chest_openfunctions.lua enter it with GoToState.
  State<Inst, Name>({
    name: 'dropper_enter',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(DROPPER.clips.enter.name);
      inst.SoundEmitter.PlaySound(DROPPER.enterSound);
    },
    events: [EventHandler('animqueueover', inst => inst.sg.goToState('taunt'))],
  }),
  // Lua 575-590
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
    ontimeout: inst => {
      inst.sg.goToState('idle');
    },
  }),
  // Lua 592-645
  State<Inst, Name>({
    name: 'mutate',
    tags: ['busy', 'mutating', 'noelectrocute', 'noknockback'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.mutate_pre.name);
      PlaySpiderSound(inst, 'eat', 'eating');
    },
    timeline: [
      TimeEvent<Inst, Name>(15 * FRAMES, inst => {
        inst.SoundEmitter.KillSound('eating');
        inst.SoundEmitter.PlaySound('webber2/common/mutate');
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        // SpawnPrefab("spider_mutate_fx") at Transform:GetWorldPosition().
        SpawnPrefab('spider_mutate_fx', inst.position);

        inst.DoTaskInTime(0.25, () => {
          inst.components.inventory.DropEverything();

          // SpawnPrefab's position is the spider's: Transform:SetPosition(x, y, z). mutation_target names a spider
          // that SGspider or SGspider_water drives, as spidermutator.lua's targets all are.
          const new_spider = SpawnPrefab(inst.mutation_target!, inst.position.clone()) as SpiderInstance | undefined;
          if (new_spider) {
            const leader = inst.components.follower && inst.components.follower.GetLeader();
            if (leader) {
              new_spider.components.follower.SetLeader(leader);
            } else if (inst.mutator_giver !== undefined) {
              new_spider.components.follower.SetLeader(inst.mutator_giver);
            }

            if (inst.components.combat.HasTarget()) {
              new_spider.components.combat.SetTarget(inst.components.combat.target);
            }

            (new_spider.sg as SpiderGraph).goToState('mutate_pst');

            inst.remove();
          }
        });
      }),
    ],
  }),
  // Lua 647-660. The mutate states of SGspider and SGspider_water enter it on the spider the mutator makes.
  State<Inst, Name>({
    name: 'mutate_pst',
    tags: ['busy', 'mutating', 'noelectrocute', 'noknockback'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.mutate_pst.name);
    },
    events: [EventHandler('animqueueover', inst => inst.sg.goToState('idle'))],
  }),
];

// Lua 688-700
CommonStates.AddSleepStates(states, {
  starttimeline: [sound(0, 'fallAsleep')],
  sleeptimeline: [sound(35, 'sleeping')],
  waketimeline: [sound(0, 'wakeUp')],
});
CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(states);
CommonStates.AddKnockbackStates(states);
// Not ported (Lua 704): CommonStates.AddHopStates(states, true, { pre = "boat_jump_pre", ... }).
// Lua 705-706
CommonStates.AddSinkAndWashAshoreStates(states);
CommonStates.AddVoidFallStates(states);
// Lua 708
CommonStates.AddCorpseStates(states, undefined, undefined, 'spidercorpse');

export function SpiderStateGraph(inst: SpiderInstance): SpiderGraph {
  const sg = new StateGraphInstance<Inst, Name>(inst as Inst, states, actionhandlers);
  // Lua 19-116
  for (const event of [
    CommonHandlers.OnSleep<Inst, Name>(),
    CommonHandlers.OnFreeze<Inst, Name>(),
    CommonHandlers.OnElectrocute<Inst, Name>(),
    CommonHandlers.OnSink<Inst, Name>(),
    CommonHandlers.OnFallInVoid<Inst, Name>(),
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
  sg.listenForEvent('entershield', onentershield);
  sg.listenForEvent('exitshield', onexitshield);
  sg.goToState('idle');
  return sg;
}
