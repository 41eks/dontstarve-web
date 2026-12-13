import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { TRAP_CONFIG as CONFIG, type TrapCallbacks } from '../../prefab/src/generated/trap.schema';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import { EventHandler, State, StateGraphInstance } from './stategraph';

type Callbacks = TrapCallbacks<TrapStateInst>;

export type TrapState = 'idle' | 'full' | 'empty' | 'sprung';

export interface TrapStateInst {
  readonly AnimState: { PlayAnimation(name: string, loop?: boolean): void };
  readonly SoundEmitter?: SoundEmitter;
  readonly sounds: typeof CONFIG.sounds;
  readonly components: {
    readonly trap: { DoSpring(): void; readonly lootprefabs?: readonly string[] };
    readonly inventoryitem?: { canbepickedup: boolean };
  };
  readonly sg?: TrapStateGraph;
  IsAsleep(): boolean;
  DoTaskInTime(delay: number, fn: () => void): unknown;
}

/** SGManager processes the event after the Lua component callback that queued it returns. */
export class TrapStateGraph extends StateGraphInstance<TrapStateInst, TrapState> {
  override pushEvent(name: string, data?: unknown): void {
    // StateGraphInstance:PushEvent stamps its source state. The global ondropped handler can run after a transition.
    const state = this.stateName;
    this.context.DoTaskInTime(0, () => {
      if (name === 'ondropped' || this.stateName === state) {
        super.pushEvent(name, data);
      }
    });
  }
}

const callback_L3C31: Callbacks['@3:31'] = (inst: TrapStateInst) => {
  // Lua 4.
  inst.sg?.goToState('idle');
};

const idle_onenter: Callbacks['idle.onenter'] = (inst: TrapStateInst) => {
  // Lua 13.
  inst.AnimState.PlayAnimation(CONFIG.clips.idle.name, false);
};

const callback_L18C40: Callbacks['@18:40'] = (inst: TrapStateInst, data: unknown) => {
  // Lua 19.
  if (data && typeof data === 'object' && 'loading' in data && data.loading) {
    // Lua 20.
    inst.sg?.goToState(inst.components.trap.lootprefabs !== undefined ? 'full' : 'empty');
  } else if (!inst.IsAsleep()) {
    // Lua 21–22.
    inst.sg?.goToState('sprung');
  } else {
    // Lua 24–25.
    inst.components.trap.DoSpring();
    inst.sg?.goToState(inst.components.trap.lootprefabs !== undefined ? 'full' : 'empty');
  }
};

const full_onenter: Callbacks['full.onenter'] = (inst: TrapStateInst, _target: unknown) => {
  // Lua 34–35.
  inst.AnimState.PlayAnimation(CONFIG.clips.trap_loop.name, false);
  inst.SoundEmitter?.PlaySound(inst.sounds.rustle);
};

const callback_L40C41: Callbacks['@40:41'] = (inst: TrapStateInst) => {
  // Lua 40.
  inst.sg?.goToState('idle');
};

const callback_L41C38: Callbacks['@41:38'] = (inst: TrapStateInst) => {
  // Lua 41.
  inst.sg?.goToState('full');
};

const empty_onenter: Callbacks['empty.onenter'] = (inst: TrapStateInst, _target: unknown) => {
  // Lua 48.
  inst.AnimState.PlayAnimation(CONFIG.clips.side.name, false);
};

const callback_L53C41: Callbacks['@53:41'] = (inst: TrapStateInst) => {
  // Lua 53.
  inst.sg?.goToState('idle');
};

const sprung_onenter: Callbacks['sprung.onenter'] = (inst: TrapStateInst, _target: unknown) => {
  // Lua 61–63.
  inst.AnimState.PlayAnimation(CONFIG.clips.trap_pre.name, false);
  if (inst.components.inventoryitem) {
    inst.components.inventoryitem.canbepickedup = false;
  }
};

const callback_L68C38: Callbacks['@68:38'] = (inst: TrapStateInst) => {
  // Lua 69–71.
  inst.SoundEmitter?.PlaySound(inst.sounds.close);
  inst.components.trap.DoSpring();
  inst.sg?.goToState(inst.components.trap.lootprefabs !== undefined ? 'full' : 'empty');
};

const sprung_onexit: Callbacks['sprung.onexit'] = (inst: TrapStateInst) => {
  // Lua 76–77.
  if (inst.components.inventoryitem) {
    inst.components.inventoryitem.canbepickedup = true;
  }
};

export function createTrapStateGraph(inst: TrapStateInst, scheduler: GameTimeScheduler): TrapStateGraph {
  const state = State<TrapStateInst, TrapState>;
  const event = EventHandler<TrapStateInst, TrapState>;
  const states = [
    state({
      name: 'idle',
      onenter: sg => idle_onenter(sg.context),
      events: [event('springtrap', (sg, data) => callback_L18C40(sg.context, data))],
    }),
    state({
      name: 'full',
      onenter: (sg, target) => full_onenter(sg.context, target),
      events: [
        event('harvesttrap', sg => callback_L40C41(sg.context)),
        event('animover', sg => callback_L41C38(sg.context)),
      ],
    }),
    state({
      name: 'empty',
      onenter: (sg, target) => empty_onenter(sg.context, target),
      events: [event('harvesttrap', sg => callback_L53C41(sg.context))],
    }),
    state({
      name: 'sprung',
      onenter: (sg, target) => sprung_onenter(sg.context, target),
      events: [event('animover', sg => callback_L68C38(sg.context))],
      onexit: sg => sprung_onexit(sg.context),
    }),
  ];
  const sg = new TrapStateGraph(inst, states, [], scheduler);
  sg.listenForEvent('ondropped', () => callback_L3C31(inst));
  sg.goToState('idle');
  return sg;
}
