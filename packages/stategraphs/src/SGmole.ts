import {
  type Mole,
  SetAbovePhysics,
  SetUnderPhysics,
  StartStunnedSounds,
  StopStunnedSounds,
  DropInventory,
  OnAttacked,
} from '../../prefab/src/mole';
import { ActionHandler, EventHandler, FRAMES, StateGraphInstance, TimeEvent, type StateDefinition } from './stategraph';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';

export type MoleState =
  | 'idle'
  | 'enter'
  | 'peek'
  | 'exit'
  | 'steal_pre_under'
  | 'steal_pre_above'
  | 'steal'
  | 'walk_pre'
  | 'walk'
  | 'walk_pst'
  | 'gohome'
  | 'make_molehill'
  | 'stunned'
  | 'stunned_pst'
  | 'death'
  | 'hit'
  | 'sleep'
  | 'sleeping'
  | 'wake';
type SG = StateGraphInstance<Mole, MoleState>;
type MoleSound =
  | 'death'
  | 'emerge'
  | 'emerge_voice'
  | 'hurt'
  | 'move'
  | 'retract'
  | 'jump'
  | 'pickup'
  | 'sniff'
  | 'sleep';
/**
 * inst.SoundEmitter:PlaySound("dontstarve_DLC001/creatures/mole/<name>", slot). The source guards every named mole sound
 * with `if not inst.SoundEmitter:PlayingSound(slot)`.
 */
function PlaySound(inst: Mole, name: MoleSound, slot?: string): void {
  if (slot !== undefined && inst.SoundEmitter!.PlayingSound(slot)) {
    return;
  }
  inst.SoundEmitter!.PlaySound(`dontstarve_DLC001/creatures/mole/${name}` as const, slot);
}
const sound = (frame: number, name: MoleSound, slot?: string) =>
  TimeEvent<Mole, MoleState>(frame * FRAMES, inst => PlaySound(inst, name, slot));
const kill = (frame: number, slot: string) =>
  TimeEvent<Mole, MoleState>(frame * FRAMES, inst => inst.SoundEmitter!.KillSound(slot));
const over = (next: MoleState, queue = false) => [
  EventHandler<Mole, MoleState>(queue ? 'animqueueover' : 'animover', inst => inst.sg.goToState(next)),
];
const above = (inst: SG['inst'], clip: string, loop = false) => {
  inst.physics.Stop();
  SetAbovePhysics(inst);
  inst.SoundEmitter!.KillSound('move');
  inst.AnimState.PlayAnimation(clip, loop);
};
const states: StateDefinition<Mole, MoleState>[] = [
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.physics.Stop();
      inst.SoundEmitter!.KillSound('move');
      if (inst.isunder) {
        inst.sg.addStateTag('noattack');
        inst.sg.addStateTag('noelectrocute');
      }
      inst.AnimState.PlayAnimation(inst.isunder ? 'idle_under' : 'idle', true);
    },
    timeline: [
      TimeEvent(FRAMES, inst => {
        if (!inst.isunder) {
          PlaySound(inst, 'sniff', 'sniff');
        }
      }),
      kill(52, 'sniff'),
    ],
  },
  { name: 'enter', tags: ['busy'], onenter: inst => above(inst, 'enter'), events: over('idle') },
  {
    name: 'peek',
    tags: ['busy'],
    onenter: inst => {
      above(inst, 'enter');

      inst.peek_interval = 15 + inst.random() * 10;
      inst.last_above_time = inst.getTime();
      inst.PerformBufferedAction();
    },
    timeline: [sound(1, 'emerge'), sound(3, 'emerge_voice')],
    events: over('exit'),
  },
  {
    name: 'steal_pre_under',
    tags: ['busy'],
    onenter: inst => {
      above(inst, 'enter');
      inst.AnimState.PushAnimation('idle');
    },
    timeline: [sound(1, 'emerge'), sound(3, 'emerge_voice'), sound(26, 'sniff', 'sniff'), kill(77, 'sniff')],
    events: over('steal', true),
    onexit: inst => inst.SoundEmitter!.KillSound('sniff'),
  },
  {
    name: 'steal_pre_above',
    tags: ['busy'],
    onenter: inst => above(inst, 'idle'),
    timeline: [sound(1, 'sniff', 'sniff'), kill(52, 'sniff')],
    events: over('steal', true),
    onexit: inst => inst.SoundEmitter!.KillSound('sniff'),
  },
  {
    name: 'steal',
    tags: ['busy', 'canrotate'],
    onenter: inst => {
      above(inst, 'action');
      inst.AnimState.PushAnimation('idle');
    },
    timeline: [
      sound(9, 'pickup'),
      TimeEvent(12 * FRAMES, inst => inst.PerformBufferedAction()),
      sound(27, 'sniff', 'sniff'),
      kill(78, 'sniff'),
    ],
    events: over('exit', true),
    onexit: inst => inst.SoundEmitter!.KillSound('sniff'),
  },
  {
    name: 'exit',
    tags: ['busy'],
    onenter: inst => above(inst, 'exit'),
    timeline: [sound(8, 'jump'), sound(26, 'retract'), sound(43, 'retract')],
    events: [
      EventHandler('animover', inst => {
        SetUnderPhysics(inst);
        inst.last_above_time = inst.getTime();
        inst.sg.goToState('idle');
      }),
    ],
  },
  {
    name: 'walk_pre',
    tags: ['moving', 'canrotate', 'noattack', 'noelectrocute'],
    onenter: inst => {
      SetUnderPhysics(inst);
      inst.AnimState.PlayAnimation('walk_pre');
      PlaySound(inst, 'move', 'move');
      inst.locomotor.WalkForward();
    },
    events: over('walk'),
  },
  {
    name: 'walk',
    tags: ['moving', 'canrotate', 'noattack', 'noelectrocute'],
    onenter: inst => {
      SetUnderPhysics(inst);
      inst.AnimState.PlayAnimation('walk_loop');
      inst.locomotor.WalkForward();
    },
    timeline: [0, 5, 10, 15, 20, 25].map(frame =>
      TimeEvent(frame * FRAMES, inst => inst.moleWorld?.spawnMoveFx(inst.getPosition())),
    ),
    events: over('walk'),
  },
  {
    name: 'walk_pst',
    tags: ['canrotate', 'noattack', 'noelectrocute'],
    onenter: inst => {
      SetUnderPhysics(inst);
      inst.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('walk_pst');
      inst.SoundEmitter!.KillSound('move');
    },
    events: over('idle'),
  },
  {
    name: 'gohome',
    tags: ['canrotate'],
    onenter: inst => {
      inst.physics.Stop();
      if (inst.isunder) {
        inst.sg.addStateTag('noattack');
        inst.sg.addStateTag('noelectrocute');
      }
      inst.AnimState.PlayAnimation(inst.isunder ? 'idle_under' : 'idle');
      inst.PerformBufferedAction();
    },
    events: over('idle'),
  },
  {
    name: 'make_molehill',
    tags: ['busy', 'noattack', 'noelectrocute'],
    onenter: inst => {
      inst.physics.Stop();
      SetUnderPhysics(inst);
      inst.AnimState.PlayAnimation('mound');
    },
    timeline: [
      TimeEvent(16 * FRAMES, inst => {
        SetAbovePhysics(inst);
        inst.sg.removeStateTag('noattack');
        inst.sg.removeStateTag('noelectrocute');
        PlaySound(inst, 'emerge');
      }),
      sound(30, 'emerge_voice'),
    ],
    events: [
      EventHandler('animover', inst => {
        inst.PerformBufferedAction();
        SetUnderPhysics(inst);
        inst.last_above_time = inst.getTime();
        inst.sg.goToState('idle');
      }),
    ],
  },
  {
    name: 'stunned',
    tags: ['busy', 'noattack', 'canelectrocute', 'canwxscan'],
    onenter: (inst, skippre) => {
      inst.ClearBufferedAction();
      inst.SoundEmitter!.KillSound('move');
      inst.SoundEmitter!.KillSound('sniff');
      DropInventory(inst);
      above(inst, skippre ? 'stunned_loop' : 'stunned_pre', !!skippre);
      if (!skippre) {
        PlaySound(inst, 'hurt');
        inst.AnimState.PushAnimation('stunned_loop', true);
      }
      StartStunnedSounds(inst, !!skippre);
      inst.sg.setTimeout(4 + inst.random() * 4);
      inst.last_above_time = inst.getTime();
      inst.components.inventoryitem.canbepickedup = true;
    },
    ontimeout: inst => inst.sg.goToState('stunned_pst'),
    onexit: inst => {
      inst.components.inventoryitem.canbepickedup = false;
      StopStunnedSounds(inst);
    },
  },
  {
    name: 'stunned_pst',
    tags: ['busy'],
    onenter: inst => {
      SetAbovePhysics(inst);
      inst.AnimState.PushAnimation('stunned_pst');
      PlaySound(inst, 'jump');
    },
    timeline: [sound(15, 'retract')],
    events: over('idle', true),
  },
  {
    name: 'hit',
    tags: ['busy'],
    onenter: inst => {
      inst.SoundEmitter!.KillSound('sniff');
      above(inst, 'hit');
    },
    events: over('idle'),
  },
  {
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.ClearBufferedAction();
      inst.SoundEmitter!.KillSound('sniff');
      above(inst, 'death');
      PlaySound(inst, 'death');
      inst.persists = false;
      inst.moleWorld?.dropLoot('smallmeat', inst.getPosition().clone());
      DropInventory(inst);
    },
    events: [EventHandler('animover', inst => inst.remove())],
  },
  {
    name: 'sleep',
    tags: ['busy', 'sleeping'],
    onenter: inst => {
      inst.locomotor.StopMoving();
      if (inst.isunder) {
        above(inst, 'enter');
        PlaySound(inst, 'emerge');
        inst.AnimState.PushAnimation('sleep_pre');
      } else {
        inst.AnimState.PlayAnimation('sleep_pre');
      }
    },
    timeline: [kill(1, 'sniff'), kill(1, 'stunned')],
    events: [...over('sleeping', true), EventHandler('onwakeup', inst => inst.sg.goToState('wake'))],
  },
  {
    name: 'sleeping',
    tags: ['busy', 'sleeping'],
    onenter: inst => {
      SetAbovePhysics(inst);
      inst.AnimState.PlayAnimation('sleep_loop');
    },
    timeline: [sound(27, 'sleep', 'sleep'), kill(42, 'sleep')],
    events: [...over('sleeping'), EventHandler('onwakeup', inst => inst.sg.goToState('wake'))],
  },
  {
    name: 'wake',
    tags: ['busy', 'waking'],
    onenter: inst => {
      SetAbovePhysics(inst);
      inst.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('sleep_pst');
    },
    timeline: [kill(1, 'sleep')],
    events: over('idle'),
  },
];
/** SGmole.lua; state timers and timelines run on active game time. */
export class MoleStateGraph extends StateGraphInstance<Mole, MoleState> {
  constructor(inst: Mole, scheduler: GameTimeScheduler) {
    super(
      inst,
      states,
      [
        ActionHandler('GOHOME', 'gohome'),
        ActionHandler('STEALMOLEBAIT', inst => (inst.isunder ? 'steal_pre_under' : 'steal_pre_above')),
        ActionHandler('MAKEMOLEHILL', 'make_molehill'),
        ActionHandler('MOLEPEEK', 'peek'),
      ],
      scheduler,
    );
    this.listenForEvent('locomote', inst => {
      if (!inst.sg.hasStateTag('idle') && !inst.sg.hasStateTag('moving')) {
        return;
      }
      const moving = inst.locomotor.WantsToMoveForward();
      if (moving !== inst.sg.hasStateTag('moving')) {
        inst.sg.goToState(
          moving ? (inst.isunder ? 'walk_pre' : 'exit') : inst.sg.hasStateTag('moving') ? 'walk_pst' : 'idle',
        );
      }
    });
    this.listenForEvent('attacked', OnAttacked);
    this.listenForEvent('death', inst => inst.sg.goToState('death'));
    this.listenForEvent('stunbomb', inst => inst.sg.goToState('stunned', true));
    this.listenForEvent('gotosleep', inst => {
      if (!inst.components.health.IsDead()) {
        inst.sg.goToState('sleep');
      }
    });
    this.goToState('idle');
  }
}
