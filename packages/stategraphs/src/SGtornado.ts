import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { luaFunction } from '../../componets/src/luaTrace';
import type { WorkAction } from '../../componets/src/workable';
import { TORNADO_CONFIG as CONFIG } from '../../prefab/src/generated/tornado.schema';
import type { TornadoInstance as Inst } from '../../prefab/src/tornado';
import {
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
  type StateEvent,
} from './stategraph';
import { TheSim } from '../../prefab/src/TheSim';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/** stategraphs/SGtornado.lua. */
export type TornadoStateName =
  | 'empty'
  | 'idle'
  | 'spawn'
  | 'walk'
  | 'despawn'
  | 'walk_start'
  | 'walk_stop'
  | 'run_start'
  | 'run'
  | 'run_stop';
type Name = TornadoStateName;
export type TornadoStateGraph = StateGraphInstance<Inst, Name>;
const { clips } = CONFIG;

// Lua 47-58
const WORK_ACTIONS: Partial<Record<WorkAction, true>> = {
  CHOP: true,
  DIG: true,
  HAMMER: true,
  MINE: true,
};
const TARGET_TAGS = ['_combat', ...Object.keys(WORK_ACTIONS).map(action => `${action}_workable`)];
const TARGET_IGNORE_TAGS = ['INLIMBO', 'tornado_immune'];
const DESTROY_RADIUS = dstUnitsToWorld(3);
const PLAYER_TAGS = ['player', 'possessedbody'];

// Lua 60-96
const destroystuff = luaFunction('destroystuff', (inst: Inst): void => {
  const { x, y, z } = inst.getPosition();
  const ents = TheSim.FindEntities(x, y, z, DESTROY_RADIUS, undefined, TARGET_IGNORE_TAGS, TARGET_TAGS);
  for (const v of ents) {
    // Lua 64: stuff might become invalid as we work or damage during iteration
    if (v !== inst.WINDSTAFF_CASTER && v.isValid()) {
      const { health, combat, workable } = v.components;
      if (
        health !== undefined &&
        !health.IsDead() &&
        combat !== undefined &&
        combat.CanBeAttacked() &&
        // Lua 70: TheNet:GetPVPEnabled() is false in single player.
        !(inst.WINDSTAFF_CASTER_ISPLAYER === true && v.HasOneOfTags(PLAYER_TAGS))
      ) {
        // Not ported (Lua 71-74): a player hit by a player's tornado takes TORNADO_DAMAGE * PVP_DAMAGE_MOD, which Lua 70
        // lets through only with PvP.
        const damage = CONFIG.damage;
        combat.GetAttacked(inst, damage, undefined, 'wind');
        // Lua 77-83: the components are read again, as the attack may have removed them.
        const { health: health_after, combat: combat_after, follower } = v.components;
        if (
          v.isValid() &&
          inst.WINDSTAFF_CASTER !== undefined &&
          inst.WINDSTAFF_CASTER.isValid() &&
          combat_after !== undefined &&
          !(health_after !== undefined && health_after.IsDead()) &&
          !(
            follower !== undefined &&
            follower.keepleaderonattacked &&
            Object.is(follower.GetLeader(), inst.WINDSTAFF_CASTER)
          )
        ) {
          combat_after.SuggestTarget(inst.WINDSTAFF_CASTER);
        }
      } else if (workable !== undefined && workable.CanBeWorked()) {
        // Lua 86-89
        const action = workable.GetWorkAction();
        if (action !== undefined && WORK_ACTIONS[action]) {
          SpawnPrefab('collapse_small', v.getPosition());
          workable.WorkedBy(inst, 2);
        }
      }
    }
  }
});

/** Lua 3-45: `local events`. */
const events: StateEvent<Inst, Name>[] = [
  // Lua 5-29: EventHandler("locomote", function(inst)
  EventHandler<Inst, Name>('locomote', inst => {
    // Lua 6: local is_moving = inst.sg:HasStateTag("moving")
    let is_moving = inst.sg.hasStateTag('moving');
    // Lua 7: local is_running = inst.sg:HasStateTag("running")
    let is_running = inst.sg.hasStateTag('running');
    // Lua 8: local is_idling = inst.sg:HasStateTag("idle")
    let is_idling = inst.sg.hasStateTag('idle');
    // Lua 10: local should_move = inst.components.locomotor:WantsToMoveForward()
    let should_move = inst.components.locomotor.WantsToMoveForward();
    // Lua 11: local should_run = inst.components.locomotor:WantsToRun()
    let should_run = inst.components.locomotor.WantsToRun();
    if (
      // Lua 12: is_moving and not should_move
      is_moving &&
      !should_move
    ) {
      if (
        // Lua 13: is_running
        is_running
      ) {
        // Lua 14: inst.sg:GoToState("run_stop")
        inst.sg.goToState('run_stop');
      } else {
        // Lua 16: inst.sg:GoToState("walk_stop")
        inst.sg.goToState('walk_stop');
      }
    } else if (
      // Lua 18: (is_idling and should_move) or (is_moving and should_move and is_running ~= should_run)
      (is_idling && should_move) ||
      (is_moving && should_move && is_running !== should_run)
    ) {
      if (
        // Lua 19: should_run
        should_run
      ) {
        if (
          // Lua 20: inst.sg:HasStateTag("empty")
          inst.sg.hasStateTag('empty')
        ) {
          // Lua 21: inst.sg:GoToState("spawn")
          inst.sg.goToState('spawn');
        } else {
          // Lua 23: inst.sg:GoToState("run_start")
          inst.sg.goToState('run_start');
        }
      } else {
        // Lua 26: inst.sg:GoToState("walk_start")
        inst.sg.goToState('walk_start');
      }
    }
  }),
];

/** Lua 98-268: `local states`. */
const states: StateDefinition<Inst, Name>[] = [
  // Lua 100-108: State "empty"
  State<Inst, Name>({
    name: 'empty',
    tags: ['idle', 'empty'],
    // Lua 104-107: onenter = function(inst)
    onenter: inst => {
      // Lua 105: inst.Physics:Stop()
      inst.physics.Stop();
      // Lua 106: inst.AnimState:PlayAnimation("empty")
      inst.AnimState.PlayAnimation(clips.empty.name);
    },
  }),
  // Lua 110-126: State "idle"
  State<Inst, Name>({
    name: 'idle',
    tags: ['idle'],
    // Lua 114-118: onenter = function(inst)
    onenter: inst => {
      // Lua 115: inst.Physics:Stop()
      inst.physics.Stop();
      // Lua 116: inst.AnimState:PushAnimation("tornado_loop", false)
      inst.AnimState.PushAnimation(clips.tornado_loop.name, false);
      // Lua 117: destroystuff(inst)
      destroystuff(inst);
    },
    events: [
      // Lua 122-124: EventHandler("animqueueover", function(inst)
      EventHandler<Inst, Name>('animqueueover', inst => {
        // Lua 123: inst.sg:GoToState("idle")
        inst.sg.goToState('idle');
      }),
    ],
  }),
  // Lua 128-143: State "spawn"
  State<Inst, Name>({
    name: 'spawn',
    tags: ['moving', 'canrotate'],
    // Lua 132-135: onenter = function(inst)
    onenter: inst => {
      // Lua 133: inst.components.locomotor:RunForward()
      inst.components.locomotor.RunForward();
      // Lua 134: inst.AnimState:PlayAnimation("tornado_pre")
      inst.AnimState.PlayAnimation(clips.tornado_pre.name);
    },
    events: [
      // Lua 139-141: EventHandler("animover", function(inst)
      EventHandler<Inst, Name>('animover', inst => {
        // Lua 140: inst.sg:GoToState("walk")
        inst.sg.goToState('walk');
      }),
    ],
  }),
  // Lua 145-160: State "despawn"
  State<Inst, Name>({
    name: 'despawn',
    tags: ['busy'],
    // Lua 149-152: onenter = function(inst)
    onenter: inst => {
      // Lua 150: inst.Physics:Stop()
      inst.physics.Stop();
      // Lua 151: inst.AnimState:PlayAnimation("tornado_pst")
      inst.AnimState.PlayAnimation(clips.tornado_pst.name);
    },
    events: [
      // Lua 156-158: EventHandler("animover", function(inst)
      EventHandler<Inst, Name>('animover', inst => {
        // Lua 157: inst:Remove()
        inst.remove();
      }),
    ],
  }),
  // Lua 162-169: State "walk_start"
  State<Inst, Name>({
    name: 'walk_start',
    tags: ['moving', 'canrotate'],
    // Lua 166-168: onenter = function(inst)
    onenter: inst => {
      // Lua 167: inst.sg:GoToState("walk")
      inst.sg.goToState('walk');
    },
  }),
  // Lua 171-192: State "walk"
  State<Inst, Name>({
    name: 'walk',
    tags: ['moving', 'canrotate'],
    // Lua 175-179: onenter = function(inst)
    onenter: inst => {
      // Lua 176: inst.components.locomotor:WalkForward()
      inst.components.locomotor.WalkForward();
      // Lua 177: inst.AnimState:PushAnimation("tornado_loop", false)
      inst.AnimState.PushAnimation(clips.tornado_loop.name, false);
      // Lua 178: destroystuff(inst)
      destroystuff(inst);
    },
    timeline: [
      // Lua 183: TimeEvent(5*FRAMES, destroystuff)
      TimeEvent<Inst, Name>(5 * FRAMES, destroystuff),
    ],
    events: [
      // Lua 188-190: EventHandler("animqueueover", function(inst)
      EventHandler<Inst, Name>('animqueueover', inst => {
        // Lua 189: inst.sg:GoToState("walk")
        inst.sg.goToState('walk');
      }),
    ],
  }),
  // Lua 194-201: State "walk_stop"
  State<Inst, Name>({
    name: 'walk_stop',
    tags: ['canrotate'],
    // Lua 198-200: onenter = function(inst)
    onenter: inst => {
      // Lua 199: inst.sg:GoToState("idle")
      inst.sg.goToState('idle');
    },
  }),
  // Lua 203-223: State "run_start"
  State<Inst, Name>({
    name: 'run_start',
    tags: ['moving', 'running', 'canrotate'],
    // Lua 207-210: onenter = function(inst)
    onenter: inst => {
      // Lua 208: inst.components.locomotor:RunForward()
      inst.components.locomotor.RunForward();
      // Lua 209: inst.AnimState:PushAnimation("tornado_loop", false)
      inst.AnimState.PushAnimation(clips.tornado_loop.name, false);
    },
    timeline: [
      // Lua 214: TimeEvent(5*FRAMES, destroystuff)
      TimeEvent<Inst, Name>(5 * FRAMES, destroystuff),
    ],
    events: [
      // Lua 219-221: EventHandler("animqueueover", function(inst)
      EventHandler<Inst, Name>('animqueueover', inst => {
        // Lua 220: inst.sg:GoToState("run")
        inst.sg.goToState('run');
      }),
    ],
  }),
  // Lua 225-245: State "run"
  State<Inst, Name>({
    name: 'run',
    tags: ['moving', 'running', 'canrotate'],
    // Lua 229-232: onenter = function(inst)
    onenter: inst => {
      // Lua 230: inst.components.locomotor:RunForward()
      inst.components.locomotor.RunForward();
      // Lua 231: inst.AnimState:PushAnimation("tornado_loop", false)
      inst.AnimState.PushAnimation(clips.tornado_loop.name, false);
    },
    timeline: [
      // Lua 236: TimeEvent(5*FRAMES, destroystuff)
      TimeEvent<Inst, Name>(5 * FRAMES, destroystuff),
    ],
    events: [
      // Lua 241-243: EventHandler("animqueueover", function(inst)
      EventHandler<Inst, Name>('animqueueover', inst => {
        // Lua 242: inst.sg:GoToState("run")
        inst.sg.goToState('run');
      }),
    ],
  }),
  // Lua 247-267: State "run_stop"
  State<Inst, Name>({
    name: 'run_stop',
    tags: ['idle'],
    // Lua 251-254: onenter = function(inst)
    onenter: inst => {
      // Lua 252: inst.components.locomotor:StopMoving()
      inst.components.locomotor.StopMoving();
      // Lua 253: inst.AnimState:PushAnimation("tornado_loop", false)
      inst.AnimState.PushAnimation(clips.tornado_loop.name, false);
    },
    timeline: [
      // Lua 258: TimeEvent(5*FRAMES, destroystuff)
      TimeEvent<Inst, Name>(5 * FRAMES, destroystuff),
    ],
    events: [
      // Lua 263-265: EventHandler("animqueueover", function(inst)
      EventHandler<Inst, Name>('animqueueover', inst => {
        // Lua 264: inst.sg:GoToState("idle")
        inst.sg.goToState('idle');
      }),
    ],
  }),
];

/** Lua 270: `return StateGraph("tornado", states, events, "empty")`. */
export function TornadoStateGraph(inst: Inst): TornadoStateGraph {
  const sg: TornadoStateGraph = new StateGraphInstance<Inst, Name>(inst, states, []);
  for (const event of events) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('empty');
  return sg;
}
