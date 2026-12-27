import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import { LAVAE_CONFIG as CONFIG } from '../../prefab/src/generated/lavae.schema';
import { LAVAE_MOVE_FX_CONFIG } from '../../prefab/src/generated/lavae_move_fx.schema';
import type { LavaeInstance as Inst } from '../../prefab/src/lavae';
import type { EntityTask } from '../../prefab/src/prefabInstance';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { PlayFootstep } from '../../prefab/src/worldtiledefs';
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

/**
 * stategraphs/SGlavae.lua for the lavae. Not ported, as only prefabs/lavae_pet.lua's lavae_pet reaches them: the hungry,
 * peckish, idle_hop, idle_spin, eat, pickup and nuzzle states (Lua 356-518), the EAT, NUZZLE and PICKUP handlers (Lua
 * 22-24) and idle's hunger (Lua 85-95).
 */
export type LavaeStateName =
  | 'idle'
  | 'attack'
  | 'gohome'
  | 'taunt'
  | 'hit'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'death'
  | 'frozen'
  | 'thaw'
  | 'thaw_break'
  | 'sleep'
  | 'sleeping'
  | 'wake';
type Name = LavaeStateName;

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface LavaeSpec {
  mem: {
    // sg.statemem
    task: EntityTask;
    // sg.statemem of commonstates.lua
    thawing: boolean;
    // sg.mem
    recentfx: number[];
    lastspawnmovefx: number;
    // sg.mem of commonstates.lua, which nothing sets here
    noelectrocute: boolean;
  };
  data: { death: unknown; thaw_break: unknown };
  action: import('./bufferedaction').BufferedAction;
}

export type LavaeStateGraph = StateGraphInstance<Inst, Name, LavaeSpec>;
type Callback = (inst: Inst) => void;
const { clips } = CONFIG;

const Frame = (frame: number, fn: Callback) => TimeEvent<Inst, Name, LavaeSpec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Callback) => EventHandler<Inst, Name, E, LavaeSpec>(name, fn);
const animover = (state: 'idle' | 'walk') => Event('animover', inst => inst.sg.goToState(state));

/** inst.SoundEmitter:PlaySound("dontstarve/creatures/together/lavae/" .. event). */
type LavaeSound =
  | 'jump'
  | 'attack'
  | 'land'
  | 'taunt'
  | 'move'
  | 'sizzle_snow'
  | 'death'
  | 'frozen'
  | 'shatter'
  | 'sleep';
const PlaySound = (inst: Inst, event: LavaeSound) =>
  inst.SoundEmitter.PlaySound(`dontstarve/creatures/together/lavae/${event}`);

// Lua 4-9. Lavae doesn't want to change his target to attackers.
const onattackedfn = luaFunction('onattackedfn', (inst: Inst): void => {
  if (!inst.components.health.IsDead() && (!inst.sg.hasStateTag('busy') || inst.sg.hasStateTag('frozen'))) {
    inst.sg.goToState('hit');
  }
});

// Lua 11-17
const ondeathfn = luaFunction('ondeathfn', (inst: Inst, data: unknown): void => {
  if (inst.sg.hasStateTag('frozen') || inst.sg.hasStateTag('thawing')) {
    inst.sg.goToState('thaw_break', data);
  } else {
    inst.sg.goToState('death', data);
  }
});

// Lua 37-42
const NUM_FX_VARIATIONS = LAVAE_MOVE_FX_CONFIG.variations;
const MAX_RECENT_FX = 4;
const MOVE_FX_INTERVAL = 3 * FRAMES;
const { minScale: MIN_FX_SCALE, maxScale: MAX_FX_SCALE } = LAVAE_MOVE_FX_CONFIG.ranges.lavae_move_fx;
const FX_RAND_SCALE = Math.sqrt(MAX_FX_SCALE - MIN_FX_SCALE);

// Lua 44-69
const SpawnMoveFx = luaFunction('SpawnMoveFx', (inst: Inst): void => {
  if (inst.random() < 0.4) {
    const fx = inst.SpawnMoveFx(inst.getPosition());
    const recentfx = (inst.sg.mem.recentfx ??= []);
    const recentcount = recentfx.length;
    let rand = 1 + Math.floor(inst.random() * (NUM_FX_VARIATIONS - recentcount));
    if (recentcount > 0) {
      while (recentfx.includes(rand)) {
        rand++;
      }
      if (recentcount >= MAX_RECENT_FX) {
        recentfx.shift();
      }
    }
    recentfx.push(rand);
    const basescale = inst.scale.x;
    const randscale = inst.random() * FX_RAND_SCALE;
    fx.SetVariation(fx, rand, basescale * (MAX_FX_SCALE - randscale * randscale));
  }
  inst.sg.mem.lastspawnmovefx = GetTime();
});

/** gohome's and taunt's onenter and timeline, Lua 150-165 and 177-192. */
const tauntonenter: Callback = inst => {
  inst.components.locomotor.StopMoving();
  inst.physics.Stop();
  inst.AnimState.PlayAnimation(clips.taunt.name);
};
const taunttimeline = [
  Frame(6, inst => {
    PlaySound(inst, 'jump');
    PlaySound(inst, 'taunt');
  }),
  Frame(17, inst => PlaySound(inst, 'land')),
];
/** A frozen lavae dies as it thaws, Lua 312 and 335. */
const unfreeze = Event('unfreeze', inst => inst.components.health.Kill());

const states: StateDefinition<Inst, Name, LavaeSpec>[] = [
  // Lua 73-100
  State<Inst, Name, LavaeSpec>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.idle.name, true);
      inst.sg.setTimeout(2 + Math.floor(inst.random() * 3)); // math.random(2, 4)
    },
    // Not ported (Lua 85-95): hunger, which only lavae_pet has.
    ontimeout: inst => inst.sg.goToState('idle'),
  }),

  // Lua 102-144
  State<Inst, Name, LavaeSpec>({
    name: 'attack',
    tags: ['attack', 'canrotate', 'busy', 'jumping'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.components.locomotor.EnableGroundSpeedMultiplier(false);

      inst.components.combat.StartAttack();
      inst.AnimState.PlayAnimation(clips.atk_pre.name);
      // Lua gives no loop; atk_pst follows it either way.
      inst.AnimState.PushAnimation(clips.atk.name, false);
      inst.AnimState.PushAnimation(clips.atk_pst.name, false);
    },
    onexit: inst => {
      inst.components.locomotor.Stop();
      inst.components.locomotor.EnableGroundSpeedMultiplier(true);
    },
    timeline: [
      Frame(16, inst => {
        PlaySound(inst, 'jump');
        inst.physics.SetMotorVelOverride(dstUnitsToWorld(20), 0, 0);
      }),
      Frame(21, inst => {
        PlaySound(inst, 'attack');
        inst.components.combat.DoAttack();
      }),
      Frame(23, inst => {
        inst.physics.ClearMotorVelOverride();
        inst.components.locomotor.Stop();
        PlaySound(inst, 'land');
        PlayFootstep(inst);
      }),
    ],
    events: [Event('animqueueover', inst => inst.sg.goToState('taunt'))],
  }),

  // Lua 146-171
  State<Inst, Name, LavaeSpec>({
    name: 'gohome',
    tags: ['busy'],
    onenter: tauntonenter,
    timeline: taunttimeline,
    events: [
      Event('animover', inst => {
        inst.PerformBufferedAction();
      }),
    ],
  }),

  // Lua 173-199
  State<Inst, Name, LavaeSpec>({
    name: 'taunt',
    tags: ['busy'],
    onenter: tauntonenter,
    timeline: taunttimeline,
    events: [animover('idle')],
  }),

  // Lua 201-214
  State<Inst, Name, LavaeSpec>({
    name: 'hit',
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.hit.name);
      inst.physics.Stop();
      PlaySound(inst, 'land');
    },
    events: [animover('idle')],
  }),

  // Lua 216-229
  State<Inst, Name, LavaeSpec>({
    name: 'walk_start',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.walk_pre.name);
      inst.components.locomotor.WalkForward();
    },
    events: [animover('walk')],
  }),

  // Lua 231-257
  State<Inst, Name, LavaeSpec>({
    name: 'walk',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation(clips.walk_loop.name);

      // Not ported (Lua 239): move_small, for the smallcreature tag only lavae_pet has.
      PlaySound(inst, 'move');
      if (inst.snowlevel.value > 0.15 || inst.wetness.value > 15) {
        PlaySound(inst, 'sizzle_snow');
      }

      const elapsed = GetTime() - (inst.sg.mem.lastspawnmovefx ?? 0);
      inst.sg.statemem.task = inst.DoPeriodicTask(
        MOVE_FX_INTERVAL,
        SpawnMoveFx,
        Math.max(0, MOVE_FX_INTERVAL - elapsed),
      );
    },
    events: [animover('walk')],
    onexit: inst => inst.sg.statemem.task!.Cancel(),
  }),

  // Lua 259-274
  State<Inst, Name, LavaeSpec>({
    name: 'walk_stop',
    tags: ['canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.walk_pst.name);
    },
    events: [animover('idle')],
  }),

  // Lua 276-291
  State<Inst, Name, LavaeSpec>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.death.name);
      // Lua 284: NormalLootTable is lavae_pet's.
      inst.components.lootdropper.SetChanceLootTable('lavae_lava');
      inst.components.lootdropper.DropLoot(inst.getPosition());
      PlaySound(inst, 'death');

      RemovePhysicsColliders(inst);
    },
  }),

  // Lua 293-315
  State<Inst, Name, LavaeSpec>({
    name: 'frozen',
    tags: ['busy', 'frozen'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.frozen.name);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezecreature');
      PlaySound(inst, 'frozen');
      PlaySound(inst, 'sizzle_snow');
      // Not ported (Lua 306): inst.replica.health:SetIsDead(true), which only tells clients not to target it.
      inst.PushEvent('inevitabledeath'); // Death is inescapable.
    },
    events: [unfreeze, Event('onthaw', inst => inst.sg.goToState('thaw'))],
  }),

  // Lua 317-337
  State<Inst, Name, LavaeSpec>({
    name: 'thaw',
    tags: ['busy', 'thawing'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.frozen_loop_pst.name, true);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezethaw', 'thawing');
    },
    onexit: inst => inst.SoundEmitter.KillSound('thawing'),
    events: [unfreeze],
  }),

  // Lua 339-354
  State<Inst, Name, LavaeSpec>({
    name: 'thaw_break',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.shatter.name);
      // Lua 349: FrozenLootTable is lavae_pet's.
      inst.components.lootdropper.SetChanceLootTable('lavae_frozen');
      inst.components.lootdropper.DropLoot(inst.getPosition());
      PlaySound(inst, 'shatter');
    },
  }),
];

// Lua 521-527
CommonStates.AddSleepStates<Inst, Name, LavaeSpec>(states, {
  starttimeline: [Frame(13, inst => PlaySound(inst, 'sleep'))],
});

/** StateGraph("lavae", states, events, "idle", actionhandlers), Lua 529. */
export function LavaeStateGraph(inst: Inst): LavaeStateGraph {
  // Lua 19-25
  const sg = new StateGraphInstance<Inst, Name, LavaeSpec>(inst, states, [
    ActionHandler<Inst, Name, LavaeSpec>('GOHOME', 'gohome'),
  ]);
  // Lua 27-35
  const locomote = CommonHandlers.OnLocomote<Inst, Name, LavaeSpec>(false, true);
  sg.listenForEvent(locomote.name, locomote.fn);
  sg.listenForEvent('attacked', onattackedfn);
  sg.listenForEvent('death', ondeathfn);
  for (const event of [
    CommonHandlers.OnSleep<Inst, Name, LavaeSpec>(),
    CommonHandlers.OnFreeze<Inst, Name, LavaeSpec>(),
    CommonHandlers.OnAttack<Inst, Name, LavaeSpec>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('idle');
  return sg;
}
