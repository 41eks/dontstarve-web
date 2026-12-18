import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { TRAP_CONFIG as CONFIG, type TrapCallbacks } from '../../prefab/src/generated/trap.schema';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import { type StateGraphOwner, EventHandler, State, StateGraphInstance } from './stategraph';

type Callbacks = TrapCallbacks<TrapStateGraph['inst']>;

export type TrapState = 'idle' | 'full' | 'empty' | 'sprung';

export interface TrapStateInst extends StateGraphOwner {
  readonly AnimState: { PlayAnimation(name: string, loop?: boolean): void };
  readonly SoundEmitter?: SoundEmitter;
  readonly sounds: typeof CONFIG.sounds;
  readonly components: {
    readonly trap: { DoSpring(): void; readonly lootprefabs?: readonly string[] };
    readonly inventoryitem?: { canbepickedup: boolean };
  };
  IsAsleep(): boolean;
  DoTaskInTime(delay: number, fn: () => void): unknown;
}

export type TrapStateGraph = StateGraphInstance<TrapStateInst, TrapState>;

const callback_L3C31: Callbacks['@3:31'] = (inst: TrapStateGraph['inst']) => {
  // Lua 4.
  inst.sg.goToState('idle');
};

const idle_onenter: Callbacks['idle.onenter'] = (inst: TrapStateGraph['inst']) => {
  // Lua 13.
  inst.AnimState.PlayAnimation(CONFIG.clips.idle.name, false);
};

const callback_L18C40: Callbacks['@18:40'] = (inst: TrapStateGraph['inst'], data: unknown) => {
  // Lua 19.
  if (data && typeof data === 'object' && 'loading' in data && data.loading) {
    // Lua 20.
    inst.sg.goToState(inst.components.trap.lootprefabs !== undefined ? 'full' : 'empty');
  } else if (!inst.IsAsleep()) {
    // Lua 21–22.
    inst.sg.goToState('sprung');
  } else {
    // Lua 24–25.
    inst.components.trap.DoSpring();
    inst.sg.goToState(inst.components.trap.lootprefabs !== undefined ? 'full' : 'empty');
  }
};

const full_onenter: Callbacks['full.onenter'] = (inst: TrapStateGraph['inst'], _target: unknown) => {
  // Lua 34–35.
  inst.AnimState.PlayAnimation(CONFIG.clips.trap_loop.name, false);
  inst.SoundEmitter?.PlaySound(inst.sounds.rustle);
};

const callback_L40C41: Callbacks['@40:41'] = (inst: TrapStateGraph['inst']) => {
  // Lua 40.
  inst.sg.goToState('idle');
};

const callback_L41C38: Callbacks['@41:38'] = (inst: TrapStateGraph['inst']) => {
  // Lua 41.
  inst.sg.goToState('full');
};

const empty_onenter: Callbacks['empty.onenter'] = (inst: TrapStateGraph['inst'], _target: unknown) => {
  // Lua 48.
  inst.AnimState.PlayAnimation(CONFIG.clips.side.name, false);
};

const callback_L53C41: Callbacks['@53:41'] = (inst: TrapStateGraph['inst']) => {
  // Lua 53.
  inst.sg.goToState('idle');
};

const sprung_onenter: Callbacks['sprung.onenter'] = (inst: TrapStateGraph['inst'], _target: unknown) => {
  // Lua 61–63.
  inst.AnimState.PlayAnimation(CONFIG.clips.trap_pre.name, false);
  if (inst.components.inventoryitem) {
    inst.components.inventoryitem.canbepickedup = false;
  }
};

const callback_L68C38: Callbacks['@68:38'] = (inst: TrapStateGraph['inst']) => {
  // Lua 69–71.
  inst.SoundEmitter?.PlaySound(inst.sounds.close);
  inst.components.trap.DoSpring();
  inst.sg.goToState(inst.components.trap.lootprefabs !== undefined ? 'full' : 'empty');
};

const sprung_onexit: Callbacks['sprung.onexit'] = (inst: TrapStateGraph['inst']) => {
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
      onenter: idle_onenter,
      events: [event('springtrap', callback_L18C40)],
    }),
    state({
      name: 'full',
      onenter: full_onenter,
      events: [event('harvesttrap', callback_L40C41), event('animover', callback_L41C38)],
    }),
    state({
      name: 'empty',
      onenter: empty_onenter,
      events: [event('harvesttrap', callback_L53C41)],
    }),
    state({
      name: 'sprung',
      onenter: sprung_onenter,
      events: [event('animover', callback_L68C38)],
      onexit: sprung_onexit,
    }),
  ];
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  sg.listenForEvent('ondropped', callback_L3C31);
  sg.goToState('idle');
  return sg;
}
