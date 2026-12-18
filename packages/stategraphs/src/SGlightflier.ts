import { type LightFlier, EnableBuzz, DropDeathLoot, isDead } from '../../prefab/src/lightflier';
import { PrefabInstance } from '../../prefab/src/prefabInstance';
import { ActionHandler, EventHandler, FRAMES, StateGraphInstance, TimeEvent, type StateDefinition } from './stategraph';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';

export type LightFlierState =
  | 'idle'
  | 'action'
  | 'startled'
  | 'go_home'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'hit'
  | 'death'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw'
  | 'electrocute';
/** SGlightflier.lua Land / Liftoff: the buzz and LandFlyingCreature / RaiseFlyingCreature. */
function Land(inst: LightFlier): void {
  EnableBuzz(inst, false);
  inst.removeTag('flying');
}
function Liftoff(inst: LightFlier): void {
  EnableBuzz(inst, true);
  inst.addTag('flying');
}
type SG = StateGraphInstance<LightFlier, LightFlierState>;
/** commonstates.lua onunfreeze: the hit state, which SGlightflier has. */
function onunfreeze(inst: SG['inst']): void {
  inst.sg.goToState('hit');
}
function onthaw(inst: SG['inst']): void {
  inst.sg.statemem.thawing = true;
  inst.sg.goToState('thaw');
}
const over = (next: LightFlierState, queue = false) => [
  EventHandler<LightFlier, LightFlierState>(queue ? 'animqueueover' : 'animover', inst => inst.sg.goToState(next)),
];
const states: StateDefinition<LightFlier, LightFlierState>[] = [
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation('walk_loop', true);
    },
  },
  {
    name: 'action',
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation('idle_loop', true);
      inst.PerformBufferedAction();
    },
    events: over('idle'),
  },
  {
    name: 'startled',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation('hit');
    },
    events: over('idle'),
  },
  {
    name: 'go_home',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation('sleep_pre');
    },
    timeline: [
      TimeEvent(20 * FRAMES, inst => {
        const target = inst.bufferedaction?.target;
        if (target instanceof PrefabInstance && target.isValid() && !target.hasTag('fire') && !target.hasTag('burnt')) {
          inst.PerformBufferedAction();
        } else {
          inst.ClearBufferedAction();
          inst.sg.goToState('idle');
        }
      }),
    ],
  },
  {
    name: 'walk_start',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.locomotor.WalkForward();
      inst.AnimState.PlayAnimation('walk_pre');
    },
    events: over('walk'),
  },
  {
    name: 'walk',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.locomotor.WalkForward();
      inst.AnimState.PlayAnimation('walk_loop', true);
    },
  },
  {
    name: 'walk_stop',
    tags: ['canrotate'],
    onenter: inst => {
      inst.locomotor.StopMoving();
      inst.AnimState.PushAnimation('walk_pst');
    },
    events: over('idle', true),
  },
  {
    name: 'hit',
    tags: ['hit', 'busy'],
    onenter: inst => {
      inst.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('hit_2');
    },
    timeline: [TimeEvent(FRAMES, inst => inst.SoundEmitter!.PlaySound('grotto/creatures/light_bug/hit'))],
    events: over('idle'),
  },
  {
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.locomotor.StopMoving();
      inst.ClearBufferedAction();
      inst.AnimState.PlayAnimation('death');
      DropDeathLoot(inst);
    },
    timeline: [
      TimeEvent(FRAMES, inst => {
        inst.SoundEmitter!.KillSound('loop');
        inst.SoundEmitter!.PlaySound('grotto/creatures/light_bug/death');
      }),
    ],
  },
  {
    name: 'sleep',
    tags: ['busy', 'sleeping', 'nowake'],
    onenter: inst => {
      inst.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('sleep_pre');
    },
    events: [
      EventHandler('animover', inst => inst.sg.goToState(inst.components.sleeper?.IsAsleep() ? 'sleeping' : 'wake')),
    ],
  },
  {
    name: 'sleeping',
    tags: ['busy', 'sleeping'],
    onenter: inst => {
      inst.AnimState.PlayAnimation('sleep_loop');
      EnableBuzz(inst, false);
      inst.removeTag('flying');
    },
    events: [
      EventHandler('animover', inst => inst.sg.goToState(inst.components.sleeper?.IsAsleep() ? 'sleeping' : 'wake')),
    ],
    onexit: inst => {
      EnableBuzz(inst, true);
      inst.addTag('flying');
    },
  },
  {
    name: 'wake',
    tags: ['busy', 'waking', 'nosleep'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation('sleep_pst');
      inst.components.sleeper?.WakeUp();
    },
    events: over('idle'),
  },
  // commonstates.lua AddFrozenStates(states, Land, Liftoff).
  {
    name: 'frozen',
    tags: ['busy', 'frozen'],
    onenter: inst => {
      // onenterfrozenpre
      inst.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('frozen', true);
      inst.SoundEmitter!.PlaySound('dontstarve/common/freezecreature');
      inst.sprite.setSymbolOverride('swap_frozen', 'frozen.zip', 'frozen');
      Land(inst);
      // onenterfrozenpst: freezable and the stategraph must match.
      const freezable = inst.components.freezable;
      if (!freezable) {
        onunfreeze(inst);
      } else if (freezable.IsThawing()) {
        onthaw(inst);
      } else if (!freezable.IsFrozen()) {
        onunfreeze(inst);
      }
    },
    events: [EventHandler('unfreeze', onunfreeze), EventHandler('onthaw', onthaw)],
    onexit: inst => {
      if (!inst.sg.statemem.thawing) {
        inst.sprite.setSymbolOverride('swap_frozen', undefined, undefined);
      }
      Liftoff(inst);
    },
  },
  {
    name: 'thaw',
    tags: ['busy', 'thawing'],
    onenter: inst => {
      inst.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('frozen_loop_pst', true);
      inst.SoundEmitter!.PlaySound('dontstarve/common/freezethaw', 'thawing');
      inst.sprite.setSymbolOverride('swap_frozen', 'frozen.zip', 'frozen');
      Land(inst);
      if (!inst.components.freezable?.IsFrozen()) {
        onunfreeze(inst);
      }
    },
    events: [EventHandler('unfreeze', onunfreeze)],
    onexit: inst => {
      inst.SoundEmitter!.KillSound('thawing');
      inst.sprite.setSymbolOverride('swap_frozen', undefined, undefined);
      Liftoff(inst);
    },
  },
  {
    name: 'electrocute',
    tags: ['busy', 'electrocute'],
    onenter: inst => {
      inst.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('shock');
    },
    events: over('idle'),
  },
];

/** SGlightflier.lua, including the source 20-frame GOHOME validation/commit. */
export class LightFlierStateGraph extends StateGraphInstance<LightFlier, LightFlierState> {
  constructor(inst: LightFlier, scheduler: GameTimeScheduler) {
    super(inst, states, [ActionHandler('GOHOME', 'go_home')], scheduler);
    this.listenForEvent('locomote', inst => {
      if (inst.sg.hasStateTag('busy')) {
        return;
      }
      const moving = inst.locomotor.WantsToMoveForward();
      if (moving && !inst.sg.hasStateTag('moving')) {
        inst.sg.goToState('walk_start');
      } else if (!moving && inst.sg.hasStateTag('moving')) {
        inst.sg.goToState('walk_stop');
      }
    });
    this.listenForEvent('startled', inst => {
      if (!inst.sg.hasStateTag('electrocute') && !isDead(inst)) {
        inst.sg.goToState('startled');
      }
    });
    this.listenForEvent('attacked', inst => {
      if (!isDead(inst) && !inst.sg.hasStateTag('frozen')) {
        inst.sg.goToState('hit');
      }
    });
    this.listenForEvent('death', inst => inst.sg.goToState('death'));
    this.listenForEvent('gotosleep', inst => {
      if (!isDead(inst) && !inst.sg.hasStateTag('nosleep')) {
        inst.sg.goToState('sleep');
      }
    });
    this.listenForEvent('onwakeup', inst => {
      if (inst.sg.hasStateTag('sleeping') && !inst.sg.hasStateTag('nowake')) {
        inst.sg.goToState('wake');
      }
    });
    // CommonHandlers.OnFreeze(); onthaw and unfreeze are the frozen states' own events.
    this.listenForEvent('freeze', inst => {
      if (!isDead(inst)) {
        inst.sg.goToState('frozen');
      }
    });
    this.listenForEvent('electrocute', inst => {
      if (!isDead(inst)) {
        inst.sg.goToState('electrocute');
      }
    });
    this.goToState('idle');
  }
}
