import { EventHandler, State, StateGraphInstance, type StateDefinition, type StateGraphOwner } from './stategraph';

type StateName = 'open' | 'open_pre' | 'open_pst' | 'close_pre' | 'close_pst' | 'closed';

interface Shown {
  Show(): void;
  Hide(): void;
}

/** The boat meter's inst, whose `widget` is the BoatMeter. */
export interface BoatMeterStateInst extends StateGraphOwner {
  readonly widget: {
    readonly backing: Shown;
    readonly badge: Shown;
    readonly icon: Shown;
    readonly leak_anim: Shown;
    /** anim:GetAnimState():PlayAnimation(name). Its end pushes "animover" at the inst. */
    PlayAnimation(name: 'open_pre' | 'open_pst' | 'close_pre' | 'close_pst'): void;
    UpdateLeak(): void;
  };
}

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** boatmeter.lua Enable and Disable, at the meter itself. */
    open_meter: undefined;
    close_meter: { readonly instant?: boolean };
  }
}

function ShowMeter({ widget }: BoatMeterStateInst): void {
  widget.backing.Show();
  widget.badge.Show();
  widget.icon.Show();
  widget.leak_anim.Show();
}

function HideMeter({ widget }: BoatMeterStateInst): void {
  widget.backing.Hide();
  widget.badge.Hide();
  widget.icon.Hide();
  widget.leak_anim.Hide();
}

/** Lua 15-117. */
const states: StateDefinition<BoatMeterStateInst, StateName>[] = [
  State<BoatMeterStateInst, StateName>({
    name: 'open',
    // Lua 19-24
    onenter: ShowMeter,
    // Lua 26-28
    onupdate: inst => inst.widget.UpdateLeak(),
  }),
  State<BoatMeterStateInst, StateName>({
    name: 'open_pre',
    // Lua 32
    onenter: inst => inst.widget.PlayAnimation('open_pre'),
    // Lua 37
    events: [EventHandler('animover', inst => inst.sg.goToState('open_pst'))],
  }),
  State<BoatMeterStateInst, StateName>({
    name: 'open_pst',
    onenter: inst => {
      inst.widget.PlayAnimation('open_pst');
      ShowMeter(inst);
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('open'))],
  }),
  State<BoatMeterStateInst, StateName>({
    name: 'close_pre',
    onenter: inst => inst.widget.PlayAnimation('close_pre'),
    events: [EventHandler('animover', inst => inst.sg.goToState('close_pst'))],
  }),
  State<BoatMeterStateInst, StateName>({
    name: 'close_pst',
    onenter: inst => {
      inst.widget.PlayAnimation('close_pst');
      HideMeter(inst);
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('closed'))],
  }),
  State<BoatMeterStateInst, StateName>({
    name: 'closed',
    onenter: HideMeter,
  }),
];

/** stategraphs/SGboatmeter.lua, initial state `closed`. */
export function BoatMeterStateGraph(inst: BoatMeterStateInst): StateGraphInstance<BoatMeterStateInst, StateName> {
  const sg = new StateGraphInstance(inst, states, []);
  // Lua 1-11
  sg.listenForEvent('close_meter', (inst, data) => inst.sg.goToState(data.instant ? 'closed' : 'close_pre'));
  sg.listenForEvent('open_meter', inst => inst.sg.goToState('open_pre'));
  sg.goToState('closed');
  return sg;
}
