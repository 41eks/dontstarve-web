import { type LightningGoatInstance, LIGHTNING_GOAT_BUILD } from '../../prefab/src/lightninggoat';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { EventHandler, FRAMES, StateGraphInstance, TimeEvent, type StateDefinition } from './stategraph';

/**
 * SGlightninggoat.lua and the commonstates.lua sleep states. The combat (attack, hit, death), frozen and corpse states
 * and their handlers are not ported, as the goat has no combat or freezing here.
 */
export type LightningGoatStateName =
  | 'idle'
  | 'bleet'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'taunt'
  | 'discharge'
  | 'electrocute'
  | 'shocked'
  | 'sleep'
  | 'sleeping'
  | 'wake';

interface LightningGoatSpec {
  mem: { jacobsladdersfxtask: { Cancel(): void } };
  data: { [K in LightningGoatStateName]: unknown };
  action: never;
}
type SG = StateGraphInstance<LightningGoatInstance, LightningGoatStateName, LightningGoatSpec>;
type State = StateDefinition<LightningGoatInstance, LightningGoatStateName, LightningGoatSpec>;
const Event = <E extends string>(name: E, fn: (inst: SG['inst']) => void) =>
  EventHandler<LightningGoatInstance, LightningGoatStateName, E, LightningGoatSpec>(name, fn);
const Time = TimeEvent<LightningGoatInstance, LightningGoatStateName, LightningGoatSpec>;
const goToIdle = (inst: SG['inst']) => inst.sg.goToState('idle');
const hornIfCharged = (inst: SG['inst']) => {
  if (inst.charged) {
    inst.SoundEmitter!.PlaySound('dontstarve_DLC001/creatures/lightninggoat/jacobshorn');
  }
};

/** GetRandomWithVariance(baseval, randomval): evaluated once, as the source's timeline table is built at load. */
const withVariance = (base: number, variance: number) => base + (Math.random() * 2 * variance - variance);
const IDLE_CHEW_FRAMES = [withVariance(8, 3), withVariance(33, 3)];

const states: State[] = [
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('idle_loop', true);
      inst.sg.setTimeout(inst.random() * 4 + 2);
      hornIfCharged(inst);
      inst.sg.statemem.jacobsladdersfxtask = inst.DoPeriodicTask(44 * FRAMES, () => hornIfCharged(inst));
    },
    ontimeout: inst => inst.sg.goToState('bleet'),
    onexit: inst => {
      inst.sg.statemem.jacobsladdersfxtask?.Cancel();
      inst.sg.statemem.jacobsladdersfxtask = undefined;
    },
    timeline: IDLE_CHEW_FRAMES.map(frames =>
      Time(frames * FRAMES, inst => inst.SoundEmitter!.PlaySound('dontstarve_DLC001/creatures/lightninggoat/chew')),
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
      inst.SoundEmitter!.PlaySound('dontstarve_DLC001/creatures/lightninggoat/jump');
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
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('taunt_pre');
      inst.AnimState.PushAnimation('taunt');
      inst.AnimState.PushAnimation('taunt_pst', false);
    },
    timeline: [
      Time(5 * FRAMES, inst => inst.SoundEmitter!.PlaySound('dontstarve_DLC001/creatures/lightninggoat/taunt')),
      Time(17 * FRAMES, hornIfCharged),
      Time(27 * FRAMES, inst => inst.SoundEmitter!.PlaySound('dontstarve_DLC001/creatures/lightninggoat/hoof')),
      Time(44 * FRAMES, hornIfCharged),
      Time(53 * FRAMES, inst => inst.SoundEmitter!.PlaySound('dontstarve_DLC001/creatures/lightninggoat/hoof')),
      Time(71 * FRAMES, hornIfCharged),
      Time(79 * FRAMES, inst => inst.SoundEmitter!.PlaySound('dontstarve_DLC001/creatures/lightninggoat/hoof')),
    ],
    events: [Event('animqueueover', goToIdle)],
  },
  {
    name: 'bleet',
    tags: ['idle'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('bleet');
    },
    timeline: [
      Time(1 * FRAMES, hornIfCharged),
      Time(10 * FRAMES, inst => inst.SoundEmitter!.PlaySound('dontstarve_DLC001/creatures/lightninggoat/bleet')),
    ],
    events: [Event('animover', goToIdle)],
  },
  {
    name: 'discharge',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('trans');
      inst.SoundEmitter!.PlaySound('dontstarve_DLC001/creatures/lightninggoat/shocked_electric');
    },
    timeline: [
      Time(18 * FRAMES, inst => {
        inst.sprite.hideLayer('fx');
        inst.sprite.setBuildArchive(LIGHTNING_GOAT_BUILD);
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
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('shock');
      inst.AnimState.PushAnimation('shock_pst', false);
      inst.SoundEmitter!.PlaySound('dontstarve_DLC001/creatures/lightninggoat/shocked_electric');
      inst.SoundEmitter!.PlaySound('dontstarve_DLC001/creatures/lightninggoat/shocked_bleet');
      inst.SoundEmitter!.PlaySound('dontstarve_DLC001/creatures/lightninggoat/jacobshorn');
    },
    timeline: [Time(10 * FRAMES, inst => inst.PerformBufferedAction())],
    events: [Event('animqueueover', goToIdle)],
  },
  // commonstates.lua AddSleepStates. SGlightninggoat passes its first timeline as `startsleeptimeline`, a key
  // AddSleepStates does not read (it reads `starttimeline`), so the source's sleep state plays no jacobshorn.
  {
    name: 'sleep',
    tags: ['busy', 'sleeping'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('sleep_pre');
    },
    events: [Event('animover', inst => inst.sg.goToState('sleeping')), Event('onwakeup', onwakeup)],
  },
  {
    name: 'sleeping',
    tags: ['busy', 'sleeping'],
    onenter: inst => inst.AnimState.PlayAnimation('sleep_loop'),
    timeline: [
      Time(41 * FRAMES, inst => inst.SoundEmitter!.PlaySound('dontstarve_DLC001/creatures/lightninggoat/sleep')),
    ],
    events: [Event('animover', inst => inst.sg.goToState('sleeping')), Event('onwakeup', onwakeup)],
  },
  {
    name: 'wake',
    tags: ['busy', 'waking'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('sleep_pst');
      if (inst.components.sleeper.IsAsleep()) {
        inst.components.sleeper.WakeUp();
      }
    },
    events: [Event('animover', goToIdle)],
  },
];

function onwakeup(inst: SG['inst']): void {
  if (!inst.sg.hasStateTag('nowake')) {
    inst.sg.goToState('wake');
  }
}

/** SGlightninggoat's StateGraph("lightninggoat", states, events, "init"): AddInitState enters idle. */
export class LightningGoatStateGraph extends StateGraphInstance<
  LightningGoatInstance,
  LightningGoatStateName,
  LightningGoatSpec
> {
  constructor(inst: LightningGoatInstance, scheduler: GameTimeScheduler) {
    super(inst, states, [], scheduler);
    // CommonHandlers.OnLocomote(false, true): the goat only walks.
    this.listenForEvent('locomote', inst => {
      const moving = inst.sg.hasStateTag('moving'),
        wants = inst.components.locomotor.WantsToMoveForward();
      if (moving && !wants) {
        inst.sg.goToState('walk_stop');
      } else if (inst.sg.hasStateTag('idle') && wants) {
        inst.sg.goToState('walk_start');
      }
    });
    // CommonHandlers.OnSleep(): health and electrocute checks have nothing to stop here.
    this.listenForEvent('gotosleep', inst => inst.sg.goToState(inst.sg.hasStateTag('sleeping') ? 'sleeping' : 'sleep'));
    this.goToState('idle');
  }
}
