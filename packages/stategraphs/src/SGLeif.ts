import type { CombatInst } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import { LEIF_CONFIG as CONFIG } from '../../prefab/src/generated/leif.schema';
import type { LeifInstance as Inst } from '../../prefab/src/leif';
import type { SoundEventPath } from '../../prefab/src/sound';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { CommonHandlers, CommonStates, onstep, type FallMem } from './commonstates';
import { FRAMES, State, StateGraphInstance, TimeEvent, EventHandler, type StateDefinition } from './stategraph';

/**
 * stategraphs/SGLeif.lua. Not ported: the tree state (Lua 53-58), which nothing enters and whose clip the bank lacks;
 * spawn_from_wintertree and idle_nofaced (Lua 150-219), which only winter_tree.lua 587 enters.
 */
export type LeifStateName =
  | 'idle'
  | 'death'
  | 'panic'
  | 'attack'
  | 'hit'
  | 'sleeping'
  | 'spawn'
  | 'wake'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'sink'
  | 'washed_ashore';
type Name = LeifStateName;

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface LeifSpec {
  mem: {
    // sg.statemem
    target: CombatInst | undefined;
    // sg.statemem of commonstates.lua
    thawing: boolean;
    data: unknown;
    fx: unknown;
    not_interrupted: boolean;
    // sg.mem of commonstates.lua
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  } & Required<FallMem>;
  data: {
    idle: string | undefined;
    attack: CombatInst | undefined;
  };
  action: import('./bufferedaction').BufferedAction;
}

export type LeifStateGraph = StateGraphInstance<Inst, Name, LeifSpec>;
type Callback = (inst: Inst) => void;
const { clips, tuning } = CONFIG;

const time = (frame: number, fn: Callback) => TimeEvent<Inst, Name, LeifSpec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, LeifSpec>>[1]) =>
  EventHandler<Inst, Name, E, LeifSpec>(name, fn);
const play = (frame: number, path: SoundEventPath) => time(frame, inst => inst.SoundEmitter.PlaySound(path));
const foley = (frame: number) => play(frame, 'dontstarve/creatures/leif/foley');
const toIdle = Event('animover', inst => inst.sg.goToState('idle'));

// Lua 11-22
const onattacked = luaFunction(
  'SGLeif.attacked',
  (inst: Inst, data: Parameters<typeof CommonHandlers.TryElectrocuteOnAttacked>[1]): void => {
    if (!inst.components.health.IsDead()) {
      if (CommonHandlers.TryElectrocuteOnAttacked(inst, data)) {
        return;
      } else if (
        !CommonHandlers.HitRecoveryDelay(inst, tuning.LEIF_HIT_RECOVERY) &&
        !inst.sg.hasAnyStateTag('attack', 'waking', 'sleeping') &&
        (!inst.sg.hasStateTag('busy') || inst.sg.hasStateTag('frozen'))
      ) {
        inst.sg.goToState('hit');
      }
    }
  },
);

// Lua 25-31
const ondoattack = luaFunction('SGLeif.doattack', (inst: Inst, data: { target?: CombatInst }): void => {
  if (
    !inst.components.health.IsDead() &&
    ((inst.sg.hasStateTag('hit') && !inst.sg.hasStateTag('electrocute')) || !inst.sg.hasStateTag('busy'))
  ) {
    inst.sg.goToState('attack', data.target);
  }
});

const states: StateDefinition<Inst, Name, LeifSpec>[] = [
  // Lua 39-51
  State<Inst, Name, LeifSpec, 'death'>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.death.name);
      inst.physics.Stop();
      RemovePhysicsColliders(inst);
      inst.SoundEmitter.PlaySound('dontstarve/forest/treeFall');
      inst.components.lootdropper.DropLoot(inst.getPosition());
    },
  }),

  // Not ported (Lua 53-58): tree.

  // Lua 60-75
  State<Inst, Name, LeifSpec, 'panic'>({
    name: 'panic',
    tags: ['busy'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.panic_pre.name);
      inst.AnimState.PushAnimation(clips.panic_loop.name, true);
    },
    onupdate: inst => {
      if (inst.components.burnable && !inst.components.burnable.IsBurning() && inst.sg.timeInState > 0.3) {
        inst.sg.goToState('idle', clips.panic_post.name);
      }
    },
  }),

  // Lua 77-103
  State<Inst, Name, LeifSpec, 'attack'>({
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => {
      inst.physics.Stop();
      inst.components.combat.StartAttack();
      inst.AnimState.PlayAnimation(clips.atk.name);
      inst.sg.statemem.target = target;
    },
    timeline: [
      time(25, inst => inst.components.combat.DoAttack(inst.sg.statemem.target)),
      time(26, inst => inst.sg.removeStateTag('attack')),

      foley(0),
      play(5, 'dontstarve/creatures/leif/attack_VO'),
      play(12, 'dontstarve/creatures/leif/swipe'),
      foley(22),
    ],
    events: [toIdle],
  }),

  // Lua 105-126
  State<Inst, Name, LeifSpec, 'hit'>({
    name: 'hit',
    tags: ['hit', 'busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.hit.name);
      inst.SoundEmitter.PlaySound('dontstarve/creatures/leif/hurt_VO');
      CommonHandlers.UpdateHitRecoveryDelay(inst);
    },
    events: [toIdle],
    timeline: [foley(5)],
  }),

  // Lua 128-148
  State<Inst, Name, LeifSpec, 'sleeping'>({
    name: 'sleeping',
    tags: ['sleeping', 'busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.transform_tree.name, false);
      inst.SoundEmitter.PlaySound('dontstarve/creatures/leif/transform_VO');
    },
    events: [
      Event('attacked', inst => {
        if (!inst.components.health.IsDead()) {
          inst.sg.goToState('wake');
        }
      }),
    ],
    timeline: [foley(10), foley(25)],
  }),

  // Not ported (Lua 150-219): spawn_from_wintertree and idle_nofaced.

  // Lua 221-243
  State<Inst, Name, LeifSpec, 'spawn'>({
    name: 'spawn',
    tags: ['waking', 'busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.transform_ent.name);
      inst.SoundEmitter.PlaySound('dontstarve/creatures/leif/transform_VO');
    },
    events: [toIdle],
    timeline: [foley(10), foley(20), foley(35)],
  }),

  // Lua 245-267
  State<Inst, Name, LeifSpec, 'wake'>({
    name: 'wake',
    tags: ['waking', 'busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.transform_ent_mad.name);
      inst.SoundEmitter.PlaySound('dontstarve/creatures/leif/transform_VO');
    },
    events: [toIdle],
    timeline: [foley(10), foley(20), foley(35)],
  }),
];

CommonStates.AddWalkStates(states, {
  starttimeline: [
    time(0, inst => inst.physics.Stop()),
    time(11, inst => inst.components.locomotor.WalkForward()),
    foley(11),
    time(17, inst => inst.physics.Stop()),
  ],
  walktimeline: [
    play(10, 'dontstarve/creatures/leif/walk_vo'),
    foley(18),
    play(19, 'dontstarve/creatures/leif/footstep'),
    foley(52),
    play(53, 'dontstarve/creatures/leif/footstep'),
  ],
  endtimeline: [foley(2)],
});

// CommonStates.AddIdle(states) without a funny idle: the idle state follows itself.
CommonStates.AddIdle(states, 'idle', clips.idle_loop.name, () => Math.random());
CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(states);
CommonStates.AddSinkAndWashAshoreStates(states, { washashore: 'transform_ent_mad' });

/** StateGraph("leif", states, events, "idle"). */
export function LeifStateGraph(inst: Inst): LeifStateGraph {
  const sg = new StateGraphInstance<Inst, Name, LeifSpec>(inst, states, []);
  for (const event of [
    Event('step', inst => onstep(inst)),
    CommonHandlers.OnLocomote<Inst, Name, LeifSpec>(false, true),
    CommonHandlers.OnFreeze<Inst, Name, LeifSpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, LeifSpec>(),
    CommonHandlers.OnSink<Inst, Name, LeifSpec>(),
    CommonHandlers.OnFallInVoid<Inst, Name, LeifSpec>(),
    Event('attacked', (inst, data) => onattacked(inst, data as never)),
    // The source registers this handler twice; the table keyed by name keeps one.
    Event('death', inst => inst.sg.goToState('death')),
    Event('doattack', (inst, data) => ondoattack(inst, data as never)),
    Event('gotosleep', inst => inst.sg.goToState('sleeping')),
    Event('onwakeup', inst => inst.sg.goToState('wake')),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('idle');
  return sg;
}
