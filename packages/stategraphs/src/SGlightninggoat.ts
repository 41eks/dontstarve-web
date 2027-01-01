import type { EventData } from '../../componets/src/entityEvents';
import { luaFunction } from '../../componets/src/luaTrace';
import { LIGHTNINGGOAT_CONFIG as CONFIG } from '../../prefab/src/generated/lightninggoat.schema';
import type { LightningGoatInstance } from '../../prefab/src/lightninggoat';
import { CommonHandlers, CommonStates } from './commonstates';
import { EventHandler, FRAMES, StateGraphInstance, TimeEvent, type StateDefinition } from './stategraph';

/**
 * stategraphs/SGlightninggoat.lua. Not ported: CommonHandlers.OnCorpseChomped (Lua 27) and the states of
 * lightninggoatcorpse, a prefab that is not.
 */
export type LightningGoatStateName =
  | 'init'
  | 'idle'
  | 'bleet'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'taunt'
  | 'discharge'
  | 'electrocute'
  | 'shocked'
  | 'hit'
  | 'attack'
  | 'death'
  | 'frozen'
  | 'thaw'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'corpse';
type Name = LightningGoatStateName;

interface LightningGoatSpec {
  mem: {
    // sg.statemem of commonstates.lua
    target: import('../../componets/src/combat').CombatInst;
    thawing: boolean;
    deathtimeelapsed: number;
    // sg.mem of commonstates.lua
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  };
  data: object;
  action: never;
}
export type LightningGoatStateGraph = StateGraphInstance<LightningGoatInstance, Name, LightningGoatSpec>;
type SG = LightningGoatStateGraph;
type Definition = StateDefinition<LightningGoatInstance, Name, LightningGoatSpec>;
const Event = <E extends string>(name: E, fn: (inst: SG['inst']) => void) =>
  EventHandler<LightningGoatInstance, Name, E, LightningGoatSpec>(name, fn);
const Time = TimeEvent<LightningGoatInstance, Name, LightningGoatSpec>;
const goToIdle = (inst: SG['inst']) => inst.sg.goToState('idle');
const hornIfCharged = (inst: SG['inst']) => {
  if (inst.charged) {
    inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/jacobshorn');
  }
};

/** GetRandomWithVariance(baseval, randomval): evaluated once, as the source's timeline table is built at load. */
const withVariance = (base: number, variance: number) => base + (Math.random() * 2 * variance - variance);
const IDLE_CHEW_FRAMES = [withVariance(8, 3), withVariance(33, 3)];

const states: Definition[] = [
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation('idle_loop', true);
      inst.sg.setTimeout(inst.random() * 4 + 2);
      hornIfCharged(inst);
      inst.jacobsladdersfxtask = inst.DoPeriodicTask(44 * FRAMES, () => hornIfCharged(inst));
    },
    ontimeout: inst => inst.sg.goToState('bleet'),
    onexit: inst => {
      inst.jacobsladdersfxtask?.Cancel();
      inst.jacobsladdersfxtask = undefined;
    },
    timeline: IDLE_CHEW_FRAMES.map(frames =>
      Time(frames * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/chew')),
    ),
  },
  {
    name: 'walk_start',
    tags: ['moving', 'canrotate'],
    onenter: inst => inst.AnimState.PlayAnimation('walk_pre'),
    events: [Event('animover', inst => inst.sg.goToState('walk'))],
  },
  {
    name: 'walk',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation('walk');
      inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/jump');
      hornIfCharged(inst);
    },
    timeline: [
      Time(2 * FRAMES, inst => inst.components.locomotor.RunForward()),
      Time(14 * FRAMES, inst => inst.components.locomotor.WalkForward()),
    ],
    events: [Event('animover', inst => inst.sg.goToState('walk'))],
  },
  {
    name: 'walk_stop',
    tags: ['canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('walk_pst', false);
    },
    events: [Event('animover', goToIdle)],
  },
  {
    name: 'taunt',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation('taunt_pre');
      inst.AnimState.PushAnimation('taunt');
      inst.AnimState.PushAnimation('taunt_pst', false);
    },
    timeline: [
      Time(5 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/taunt')),
      Time(17 * FRAMES, hornIfCharged),
      Time(27 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/hoof')),
      Time(44 * FRAMES, hornIfCharged),
      Time(53 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/hoof')),
      Time(71 * FRAMES, hornIfCharged),
      Time(79 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/hoof')),
    ],
    events: [Event('animqueueover', goToIdle)],
  },
  {
    name: 'bleet',
    tags: ['idle'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation('bleet');
    },
    timeline: [
      Time(1 * FRAMES, hornIfCharged),
      Time(10 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/bleet')),
    ],
    events: [Event('animover', goToIdle)],
  },
  {
    name: 'discharge',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation('trans');
      inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/shocked_electric');
    },
    timeline: [
      Time(18 * FRAMES, inst => {
        inst.sprite.hideLayer('fx');
        inst.sprite.setBuildArchive(CONFIG.build);
      }),
    ],
    events: [Event('animover', goToIdle)],
  },
  // New electrocute mechanics depend on this state name existing. Forward to old state for backward compatibility.
  { name: 'electrocute', onenter: inst => inst.sg.goToState('shocked') },
  {
    name: 'shocked',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation('shock');
      inst.AnimState.PushAnimation('shock_pst', false);
      inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/shocked_electric');
      inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/shocked_bleet');
      inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/jacobshorn');
    },
    timeline: [Time(10 * FRAMES, inst => inst.PerformBufferedAction())],
    events: [Event('animqueueover', goToIdle)],
  },
];

// Lua 263-318
CommonStates.AddCombatStates(
  states,
  {
    attacktimeline: [
      Time(1 * FRAMES, hornIfCharged),
      Time(9 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/headbutt')),
      Time(12 * FRAMES, inst => {
        if (inst.charged) {
          inst.components.combat.DoAttack(inst.sg.statemem.target, undefined, undefined, 'electric');
        } else {
          inst.components.combat.DoAttack(inst.sg.statemem.target);
        }
      }),
      Time(15 * FRAMES, inst => inst.sg.removeStateTag('attack')),
    ],
    deathtimeline: [
      Time(0 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/death')),
      Time(3 * FRAMES, hornIfCharged),
      Time(34 * FRAMES, inst => {
        inst.light.set(null);
        // Not ported: AnimState:ClearBloomEffectHandle(); bloom is not rendered.
      }),
    ],
  },
  undefined,
  {
    deathanimfn: (_inst, data) => ((data as { corpsing?: boolean } | undefined)?.corpsing ? 'death_2' : 'death'),
  },
  { has_corpse_handler: true },
);
CommonStates.AddFrozenStates(states);
// The source passes its first timeline as `startsleeptimeline`, a key AddSleepStates does not read (it reads
// `starttimeline`), so its sleep state plays no jacobshorn.
CommonStates.AddSleepStates(states, {
  sleeptimeline: [
    Time(41 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/lightninggoat/sleep')),
  ],
});

CommonStates.AddInitState(states, 'idle');
CommonStates.AddCorpseStates(states);

/**
 * Lua 11-23. A custom handler that DOESN'T handle electrocute: the prefab has another "attacked" handler that forces
 * "shocked" state.
 */
const onattacked = luaFunction('SGlightninggoat.attacked', (inst: SG['inst'], _data: EventData<'attacked'>): void => {
  if (
    inst.components.health !== undefined &&
    !(inst.components.health.IsDead() || inst.sg.hasStateTag('busy') || CommonHandlers.HitRecoveryDelay(inst))
  ) {
    inst.sg.goToState('hit');
  }
});

/** StateGraph("lightninggoat", states, events, "init"), Lua 344. */
export function LightningGoatStateGraph(inst: LightningGoatInstance): LightningGoatStateGraph {
  const sg = new StateGraphInstance<LightningGoatInstance, Name, LightningGoatSpec>(inst, states, []);
  // Lua 5-10
  for (const event of [
    CommonHandlers.OnLocomote<LightningGoatInstance, Name, LightningGoatSpec>(false, true),
    CommonHandlers.OnSleep<LightningGoatInstance, Name, LightningGoatSpec>(),
    CommonHandlers.OnFreeze<LightningGoatInstance, Name, LightningGoatSpec>(),
    CommonHandlers.OnAttack<LightningGoatInstance, Name, LightningGoatSpec>(),
    CommonHandlers.OnDeath<LightningGoatInstance, Name, LightningGoatSpec>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('attacked', onattacked);
  sg.goToState('init');
  return sg;
}
