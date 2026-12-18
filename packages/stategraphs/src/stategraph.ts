import type { EventData } from '../../componets/src/entityEvents';
import type { BufferedAction } from './bufferedaction.ts';
import type { GameTimeScheduler, TickUpdate } from '../../signals/src/gameTimeScheduler';

/** DST constants.lua: one source animation frame is 1/30 second. */
export const FRAMES = 1 / 30;
/** mainfunctions.lua GetTickTime */
const TICK_TIME = FRAMES;
/** Floating-point slack when sums of tick times are compared with a frame count, in seconds and in ticks. */
const EPSILON = 1e-6;
const TICK_EPSILON = 1e-4;

/**
 * What a graph declares besides its entity and state names: the fields its states keep in statemem, the data
 * GoToState(name, data) hands each state that takes some, and the buffered actions its ActionHandlers read.
 */
export interface StateGraphSpec {
  readonly mem: object;
  readonly data: object;
  readonly action: BufferedAction;
}
/** stategraph.lua sg.mem: kept across states; the fields commonstates.lua and componentutil.lua read. */
export interface StateGraphMem {
  burn_on_electrocute?: boolean;
  noelectrocute?: boolean;
  nocorpse?: boolean;
}
/** A graph that declares nothing: any statemem field, any state data and any buffered action. */
export interface DefaultStateGraphSpec {
  readonly mem: Record<string, unknown>;
  readonly data: {};
  readonly action: BufferedAction;
}

/** The data state `N` is entered with: what the graph declares for it, else whatever GoToState passes. */
export type StateData<Spec extends StateGraphSpec, N extends string> = N extends keyof Spec['data']
  ? Spec['data'][N]
  : unknown;
/** GoToState's data argument: required for a state the graph declares data for, unless that data may be nil. */
type StateDataArgs<Spec extends StateGraphSpec, N extends string> = N extends keyof Spec['data']
  ? undefined extends Spec['data'][N]
    ? [data?: Spec['data'][N]]
    : [data: Spec['data'][N]]
  : [data?: unknown];

/** During every stategraph callback the owner has this graph bound as inst.sg. */
export type StateGraphInst<Inst, Name extends string, Spec extends StateGraphSpec = DefaultStateGraphSpec> = {
  sg: StateGraphInstance<Inst, Name, Spec>;
} & Inst;

export interface TimelineEvent<Inst, Name extends string, Spec extends StateGraphSpec = DefaultStateGraphSpec> {
  time: number;
  fn: (inst: StateGraphInst<Inst, Name, Spec>) => void;
}

export interface StateEvent<Inst, Name extends string, Spec extends StateGraphSpec = DefaultStateGraphSpec> {
  name: string;
  /** Method-typed, as each handler reads the data its event's pusher sends. */
  fn: { call(inst: StateGraphInst<Inst, Name, Spec>, data: unknown): unknown }['call'];
}

/**
 * A state named `N`. `onenter` reads the data the graph declares for `N`; it is method-typed so the graph can keep
 * its states in one list, while GoToState checks the data each state is entered with.
 */
export interface StateDefinition<
  Inst,
  Name extends string,
  Spec extends StateGraphSpec = DefaultStateGraphSpec,
  N extends Name = Name,
> {
  name: N;
  tags?: readonly string[];
  onenter?: { call(inst: StateGraphInst<Inst, Name, Spec>, data: StateData<Spec, N>): void }['call'];
  onupdate?: (inst: StateGraphInst<Inst, Name, Spec>, dt: number) => void;
  timeline?: readonly TimelineEvent<Inst, Name, Spec>[];
  ontimeout?: (inst: StateGraphInst<Inst, Name, Spec>) => void;
  events?: readonly StateEvent<Inst, Name, Spec>[];
  onexit?: (inst: StateGraphInst<Inst, Name, Spec>, nextState: Name) => void;
}

/** State({ name, ... }): with `N` inferred from the name, its onenter reads the data the graph declares for it. */
export function State<
  Inst,
  Name extends string,
  Spec extends StateGraphSpec = DefaultStateGraphSpec,
  N extends Name = Name,
>(definition: StateDefinition<Inst, Name, Spec, N>): StateDefinition<Inst, Name, Spec, N> {
  return definition;
}

export function TimeEvent<Inst, Name extends string, Spec extends StateGraphSpec = DefaultStateGraphSpec>(
  time: number,
  fn: TimelineEvent<Inst, Name, Spec>['fn'],
): TimelineEvent<Inst, Name, Spec> {
  if (!Number.isFinite(time) || time < 0) {
    throw new Error('Invalid timeline time');
  }
  return { time, fn };
}

/** What StateGraphWrangler drives: any StateGraphInstance. */
interface WrangledGraph {
  readonly stopped: boolean;
  isValid(): boolean;
  Update(): number | undefined;
  handleEvents(): void;
  clearBufferedEvents(): void;
}

/**
 * stategraph.lua StateGraphWrangler: updates each stategraph on the ticks it has something to do. There is one per game
 * clock, which runs it after the tick's tasks as update.lua Update does.
 */
export class StateGraphWrangler implements TickUpdate {
  // Lua 4-8
  private readonly instances = new Map<WrangledGraph, Set<WrangledGraph>>();
  private updaters = new Set<WrangledGraph>();
  private readonly tickwaiters = new Map<number, Set<WrangledGraph>>();
  private readonly hibernaters = new Set<WrangledGraph>();
  private haveEvents = new Set<WrangledGraph>();
  protected readonly scheduler: GameTimeScheduler;
  /** update.lua last_tick_seen */
  private last_tick_seen = -1;

  constructor(scheduler: GameTimeScheduler) {
    this.scheduler = scheduler;
  }

  /** GetTick() */
  private GetTick(): number {
    return Math.floor(this.scheduler.now / TICK_TIME + TICK_EPSILON);
  }
  /** The first tick whose update has not run: a task still in its tick is ahead of that tick's update. */
  private tickToCome(): number {
    const { now, finishedTime } = this.scheduler;
    return Math.max(
      this.last_tick_seen + 1,
      Math.floor(finishedTime / TICK_TIME + TICK_EPSILON) + 1,
      Math.ceil(now / TICK_TIME - TICK_EPSILON),
    );
  }
  private nextTick(): number {
    if (this.updaters.size || this.haveEvents.size) {
      return this.tickToCome();
    }
    let next = Infinity;
    for (const tick of this.tickwaiters.keys()) {
      next = Math.min(next, tick);
    }
    return next;
  }
  nextTickTime(): number | undefined {
    const tick = this.nextTick();
    return tick === Infinity ? undefined : tick * TICK_TIME;
  }
  update(): void {
    this.last_tick_seen = this.nextTick();
    this.Update(this.last_tick_seen);
  }

  SendToList(inst: WrangledGraph, list: Set<WrangledGraph>): void {
    // Lua 14
    const old_list = this.instances.get(inst);
    // Lua 15-16
    old_list?.delete(inst);
    // Lua 19
    this.instances.set(inst, list);
    // Lua 21-22
    list.add(inst);
  }

  OnEnterNewState(inst: WrangledGraph): void {
    // Lua 28-29
    if (this.instances.has(inst)) {
      this.SendToList(inst, this.updaters);
    }
  }

  OnSetTimeout(inst: WrangledGraph): void {
    // Lua 34-35
    if (this.instances.has(inst)) {
      this.SendToList(inst, this.updaters);
    }
  }

  OnPushEvent(inst: WrangledGraph): boolean {
    // Lua 40-42
    if (this.instances.has(inst)) {
      this.haveEvents.add(inst);
      return true;
    }
    // Lua 44
    return false;
  }

  Hibernate(inst: WrangledGraph): void {
    // Lua 48-49
    if (this.instances.has(inst)) {
      this.SendToList(inst, this.hibernaters);
    }
  }

  Wake(inst: WrangledGraph): void {
    // Lua 54-55
    if (this.instances.has(inst)) {
      this.SendToList(inst, this.updaters);
    }
  }

  Sleep(inst: WrangledGraph, time_to_wait: number): void {
    // Lua 60
    if (this.instances.has(inst)) {
      // Lua 61
      let sleep_ticks = time_to_wait / TICK_TIME;
      // Lua 62
      if (sleep_ticks === 0) {
        sleep_ticks = 1;
      }
      // Lua 64. A whole number of ticks wakes on that tick: the engine's tick time is a float, a little over 1 / 30.
      // The slack never reaches back to the current tick, which would run again without time advancing.
      const target_tick = this.GetTick() + Math.max(1, Math.floor(sleep_ticks - TICK_EPSILON) + 1);
      // Lua 65
      let waiters = this.tickwaiters.get(target_tick);
      // Lua 67-69
      if (!waiters) {
        waiters = new Set();
        this.tickwaiters.set(target_tick, waiters);
      }
      // Lua 71
      this.SendToList(inst, waiters);
    }
  }

  RemoveInstance(inst: WrangledGraph): void {
    // Lua 85-88
    this.instances.get(inst)?.delete(inst);
    // Lua 92
    inst.clearBufferedEvents();
    // Lua 98-102. tickwaiters is keyed by tick, so Lua 100 clears nothing.
    this.instances.delete(inst);
    this.updaters.delete(inst);
    this.hibernaters.delete(inst);
    this.haveEvents.delete(inst);
  }

  AddInstance(inst: WrangledGraph, hibernate?: boolean): void {
    // Lua 106
    this.SendToList(inst, hibernate ? this.hibernaters : this.updaters);
  }

  Update(current_tick: number): void {
    // Lua 110
    const waiters = this.tickwaiters.get(current_tick);
    // Lua 111-116
    if (waiters) {
      for (const k of waiters) {
        this.updaters.add(k);
      }
      this.tickwaiters.delete(current_tick);
    }
    // Lua 118-119
    const updaters = this.updaters;
    this.updaters = new Set();
    // Lua 122
    for (const k of updaters) {
      // Lua 123
      if (!k.stopped && k.isValid()) {
        // Lua 128
        const sleep_amount = k.Update();
        // Lua 132-140
        if (sleep_amount !== undefined) {
          if (sleep_amount > 0) {
            this.Sleep(k, sleep_amount);
          } else {
            this.updaters.add(k);
          }
        } else {
          this.Hibernate(k);
        }
      }
    }
    // Lua 145
    this.UpdateEvents();
  }

  UpdateEvents(): void {
    // Lua 149-150
    const evs = this.haveEvents;
    this.haveEvents = new Set();
    // Lua 153-154
    for (const k of evs) {
      k.handleEvents();
    }
  }
}

const managers = new WeakMap<GameTimeScheduler, StateGraphWrangler>();
/** SGManager of the world that runs on this clock. */
export function SGManagerOf(scheduler: GameTimeScheduler): StateGraphWrangler {
  let manager = managers.get(scheduler);
  if (!manager) {
    managers.set(scheduler, (manager = new StateGraphWrangler(scheduler)));
    scheduler.tickUpdate = manager;
  }
  return manager;
}

/** Lua 501-523: the state tags the inst carries as its own tags while its state has them. */
const SGTagsToEntTags: ReadonlySet<string> = new Set([
  'attack',
  'autopredict',
  'busy',
  'dirt',
  'doing',
  'fishing',
  'flight',
  'hiding',
  'idle',
  'invisible',
  'lure',
  'moving',
  'nibble',
  'noattack',
  'nopredict',
  'pausepredict',
  'sleeping',
  'working',
  'boathopping',
  'shouldautopausecontrollerinventory',
]);

/** StateGraphInstance.inst, the entity SetStateGraph makes the graph for. */
export interface StateGraphOwner {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  PushEvent(event: string, data?: unknown): void;
}

/** An EventHandler's fn as the stategraph keeps it; method-typed, as each reads its own event's data. */
type StoredEventListener<Inst> = { call(inst: Inst, data: unknown): void }['call'];

/**
 * EventHandler(name, fn): `data` is what the event's pusher sends (EntityEventData). A state's handler that returns true
 * keeps the event from the stategraph's own handler.
 */
export function EventHandler<
  Inst,
  Name extends string,
  E extends string = string,
  Spec extends StateGraphSpec = DefaultStateGraphSpec,
>(name: E, fn: (inst: StateGraphInst<Inst, Name, Spec>, data: EventData<E>) => unknown): StateEvent<Inst, Name, Spec> {
  return { name, fn };
}

/** ActionHandler(action, deststate, condition), over the buffered actions the graph declares it is pushed. */
export interface StateActionHandler<Inst, Name extends string, Spec extends StateGraphSpec = DefaultStateGraphSpec> {
  action: string;
  deststate: (inst: StateGraphInst<Inst, Name, Spec>, action: Spec['action']) => Name | null | undefined;
  condition?: (inst: StateGraphInst<Inst, Name, Spec>) => boolean;
}

/** scripts/stategraph.lua: string destinations are constant destination functions. */
export function ActionHandler<Inst, Name extends string, Spec extends StateGraphSpec = DefaultStateGraphSpec>(
  action: string,
  state: Name | StateActionHandler<Inst, Name, Spec>['deststate'],
  condition?: StateActionHandler<Inst, Name, Spec>['condition'],
): StateActionHandler<Inst, Name, Spec> {
  return { action, deststate: typeof state === 'string' ? () => state : state, condition };
}

/** A state as the graph keeps it: GoToState has already checked the data its onenter is handed. */
type StoredState<Inst, Name extends string, Spec extends StateGraphSpec> = Omit<
  StateDefinition<Inst, Name, Spec>,
  'onenter'
> & {
  onenter?: { call(inst: StateGraphInst<Inst, Name, Spec>, data: unknown): void }['call'];
};

/** stategraph.lua StateGraphInstance, with the StateGraph's own states, events and actionhandlers. */
export class StateGraphInstance<Inst, Name extends string, Spec extends StateGraphSpec = DefaultStateGraphSpec>
  implements WrangledGraph
{
  /** sg.states */
  private readonly states = new Map<Name, StoredState<Inst, Name, Spec>>();
  /** sg.actionhandlers */
  private readonly actionHandlers = new Map<string, StateActionHandler<Inst, Name, Spec>>();
  /** sg.events */
  private readonly listeners = new Map<string, Set<StoredEventListener<StateGraphInst<Inst, Name, Spec>>>>();
  /** Observers of this graph receive the new state after the entity emits "newstate". */
  private readonly newStateListeners = new Set<(data: { name: Name }) => void>();
  // Lua 334-344
  private currentstate!: StoredState<Inst, Name, Spec>;
  /** sg.timeinstate: seconds of updates the current state has had. */
  timeInState = 0;
  private lastupdatetime = 0;
  private timelineindex: number | undefined;
  private laststate?: StoredState<Inst, Name, Spec>;
  private bufferedevents: { readonly name: string; readonly data: unknown; readonly state: Name }[] = [];
  readonly inst: StateGraphInst<Inst, Name, Spec> & StateGraphOwner;
  private tags = new Set<string>();
  /** stategraph.lua statemem: reset on every GoToState, holding the fields the graph's states declare. */
  statemem: Partial<Spec['mem']> = {};
  /** stategraph.lua mem: the graph's own memory, kept across states. */
  readonly mem: Partial<Spec['mem']> = {};
  private statestarttime = 0;
  private timeout: number | undefined;
  stopped = false;

  /** The world's SGManager. */
  readonly SGManager: StateGraphWrangler;
  protected readonly scheduler: GameTimeScheduler;
  private readonly cancelScheduled = new Set<() => void>();
  private disposed = false;
  private revision = 0;

  constructor(
    inst: Inst & StateGraphOwner,
    states: readonly StateDefinition<Inst, Name, Spec>[],
    actionHandlers: readonly StateActionHandler<Inst, Name, Spec>[],
    scheduler: GameTimeScheduler,
  ) {
    this.scheduler = scheduler;
    for (const state of states) {
      if (this.states.has(state.name)) {
        throw new Error(`Duplicate state ${state.name}`);
      }
      // Lua 261
      this.states.set(state.name, {
        ...state,
        timeline: [...(state.timeline ?? [])].sort((a, b) => a.time - b.time),
      });
    }
    for (const handler of actionHandlers) {
      if (this.actionHandlers.has(handler.action)) {
        throw new Error(`Duplicate action handler ${handler.action}`);
      }
      this.actionHandlers.set(handler.action, handler);
    }
    // Lua 340 and entityscript.lua 1155-1157. Bind before the default state can call inst.sg.
    this.inst = inst as StateGraphInst<Inst, Name, Spec> & StateGraphOwner;
    this.inst.sg = this;
    this.SGManager = SGManagerOf(scheduler);
    this.SGManager.AddInstance(this);
  }

  private GetTime(): number {
    return this.scheduler.now;
  }
  /** Lua 558-566 */
  private syncEntityTags(): void {
    for (const k of SGTagsToEntTags) {
      if (this.tags.has(k)) {
        this.inst.addTag(k);
      } else {
        this.inst.removeTag(k);
      }
    }
  }
  /** inst:IsValid() as the graph sees it: false once the entity is removed or has another graph. */
  isValid(): boolean {
    return !this.disposed;
  }

  get stateName(): Name {
    return this.currentstate.name;
  }
  /** The clock the graph's scheduled tasks run on. */
  get elapsedTime(): number {
    return this.scheduler.now;
  }
  /** Changes with every GoToState, so a caller can tell whether a callback moved the graph. */
  get stateRevision(): number {
    return this.revision;
  }

  GetTimeInState(): number {
    // Lua 384
    return this.GetTime() - this.statestarttime;
  }

  /**
   * StateGraphInstance:PushEvent, with entityscript.lua's SGManager:OnPushEvent: the event waits for the tick's
   * HandleEvents. A stopped graph takes none.
   */
  pushEvent(event: string, data?: unknown): void {
    // entityscript.lua 1307
    if (!this.SGManager.OnPushEvent(this)) {
      return;
    }
    // Lua 393-398. The state is kept beside the pusher's data, not written into it.
    this.bufferedevents.push({ name: event, data, state: this.currentstate.name });
  }

  /** StateGraphInstance:IsListeningForEvent */
  isListeningForEvent(event: string): boolean {
    // Lua 402
    return this.handlesEvent(event) || this.listeners.has(event);
  }
  /** The current state has its own handler for the event. */
  private handlesEvent(event: string): boolean {
    return this.currentstate.events?.some(({ name }) => name === event) ?? false;
  }

  // Not ported (Lua 405-428): PreviewAction, client prediction.

  /** The state this action's handler sends the graph to, if it has one. */
  getActionState(action: Spec['action']): Name | null {
    // Lua 432-437
    const handler = this.actionHandlers.get(action.action);
    if (!handler || (handler.condition && !handler.condition(this.inst))) {
      return null;
    }
    const state = handler.deststate(this.inst, action);
    return state != null && this.states.has(state) ? state : null;
  }

  /** StateGraphInstance:StartAction */
  startAction(bufferedaction: Spec['action']): boolean {
    const state = this.getActionState(bufferedaction);
    if (state === null) {
      // Lua 451, 461
      return false;
    }
    // Lua 438
    const statemem: { is_going_to_action_state?: boolean } = this.statemem;
    statemem.is_going_to_action_state = true;
    // Lua 439
    this.enterState(state, undefined);
    // Not ported (Lua 442-449): remote prediction.
    // Lua 457
    return true;
  }

  /**
   * StateGraphInstance:HandleEvent, at once (EntityScript:PushEventImmediate). `state` is the state a buffered event was
   * pushed in.
   */
  handleEvent(eventname: string, data?: unknown, state?: Name): void {
    // Lua 464
    data = data ?? {};
    // Lua 465
    if (!this.stateHandleEvent(eventname, data, state)) {
      // Lua 466-468
      for (const fn of [...(this.listeners.get(eventname) ?? [])]) {
        fn(this.inst, data);
      }
    }
  }
  /** State:HandleEvent: only true, as a Lua handler returns it, counts as handled. */
  private stateHandleEvent(eventname: string, data: unknown, state?: Name): boolean {
    // Lua 265
    if (state === undefined || state === this.currentstate.name) {
      // Lua 266-268
      const handler = this.currentstate.events?.findLast(event => event.name === eventname);
      if (handler) {
        return handler.fn(this.inst, data) === true;
      }
    }
    // Lua 271
    return false;
  }

  /** StateGraphInstance:HandleEvents */
  handleEvents(): void {
    // Lua 476
    if (this.isValid()) {
      // Lua 477-478: ipairs also reaches what the handlers push meanwhile.
      const buff_events = this.bufferedevents;
      for (const event of buff_events) {
        // Lua 479
        this.handleEvent(event.name, event.data, event.state);
        // Lua 480-483
        if (buff_events !== this.bufferedevents) {
          return;
        }
      }
    }
    // Lua 487
    this.clearBufferedEvents();
  }

  /** StateGraphInstance:ClearBufferedEvents */
  clearBufferedEvents(): void {
    // Lua 491-493
    if (this.bufferedevents.length > 0) {
      this.bufferedevents = [];
    }
  }

  InNewState(): boolean {
    // Lua 497
    return this.laststate !== this.currentstate;
  }

  /** StateGraphInstance:HasState */
  hasState(statename: string): statename is Name {
    // Lua 526
    return this.states.has(statename as Name);
  }

  /** StateGraphInstance:GoToState */
  goToState<N extends Name>(statename: N, ...[params]: StateDataArgs<Spec, N>): void {
    this.enterState(statename, params);
  }
  /** GoToState by a name shared behaviours know from Lua, for a graph that may not have that state. */
  goToStateIfPresent(statename: string): void {
    if (this.hasState(statename)) {
      this.enterState(statename, undefined);
    }
  }

  private enterState(statename: Name, params: unknown): void {
    if (this.disposed) {
      return;
    }
    // Lua 530
    const state = this.states.get(statename);
    // Lua 532-535
    if (!state) {
      console.warn('TRIED TO GO TO INVALID STATE', statename);
      return;
    }
    // Lua 538-540
    this.currentstate?.onexit?.(this.inst, statename);
    // Lua 550
    this.statemem = {};
    // Not ported (Lua 551, 596): lasttags, which only client prediction reads.
    // Lua 552-557
    this.tags = new Set(state.tags);
    // Lua 558-566
    this.syncEntityTags();
    // Not ported (Lua 568-577): no_predict_fastforward and server_states, client prediction.
    // Lua 579-582
    this.timeout = undefined;
    this.laststate = this.currentstate;
    this.currentstate = state;
    this.timeInState = 0;
    this.revision++;
    // Lua 584-588
    this.timelineindex = state.timeline?.length ? 0 : undefined;
    // Lua 590-592
    this.currentstate.onenter?.(this.inst, params);
    // Lua 594
    this.inst.PushEvent('newstate', { statename });
    for (const listener of [...this.newStateListeners]) {
      listener({ name: statename });
    }
    // Lua 597-598
    this.lastupdatetime = this.GetTime();
    this.statestarttime = this.lastupdatetime;
    // Lua 599
    this.SGManager.OnEnterNewState(this);
  }

  /** StateGraphInstance:AddStateTag */
  addStateTag(tag: string): void {
    // Lua 603
    this.tags.add(tag);
    // Lua 604-606
    if (SGTagsToEntTags.has(tag)) {
      this.inst.addTag(tag);
    }
  }

  /** StateGraphInstance:RemoveStateTag */
  removeStateTag(tag: string): void {
    // Lua 610
    this.tags.delete(tag);
    // Lua 611-613
    if (SGTagsToEntTags.has(tag)) {
      this.inst.removeTag(tag);
    }
  }

  /** StateGraphInstance:HasStateTag */
  hasStateTag(tag: string): boolean {
    // Lua 617
    return this.tags.has(tag);
  }

  /** StateGraphInstance:HasAnyStateTag */
  hasAnyStateTag(...tags: readonly string[]): boolean {
    // Lua 621-638
    return tags.some(tag => this.tags.has(tag));
  }

  /** StateGraphInstance:SetTimeout */
  setTimeout(time: number): void {
    // Lua 642-643
    this.SGManager.OnSetTimeout(this);
    this.timeout = time;
  }

  private UpdateState(dt: number): void {
    // Lua 647-649
    if (!this.currentstate) {
      return;
    }
    // Lua 651-652
    this.timeInState += dt;
    const startstate = this.currentstate;
    // Lua 655
    if (this.timeout !== undefined) {
      // Lua 656
      this.timeout -= dt;
      // Lua 657-665
      if (this.timeout < 0.0001) {
        this.timeout = undefined;
        if (this.currentstate.ontimeout) {
          this.currentstate.ontimeout(this.inst);
          if (startstate !== this.currentstate) {
            return;
          }
        }
      }
    }
    // Lua 668
    while (
      this.timelineindex !== undefined &&
      this.currentstate.timeline?.[this.timelineindex] &&
      this.currentstate.timeline[this.timelineindex].time <= this.timeInState + EPSILON
    ) {
      // Lua 670-674
      const idx: number = this.timelineindex;
      this.timelineindex++;
      if (this.timelineindex >= this.currentstate.timeline.length) {
        this.timelineindex = undefined;
      }
      // Lua 676-678
      const old_time = this.timeInState;
      this.currentstate.timeline[idx].fn(this.inst);
      // Lua 681-684. Lua hands Update the extra time, which Update ignores.
      if (startstate !== this.currentstate || old_time > this.timeInState) {
        this.Update();
        return;
      }
    }
    // Lua 687-689
    this.currentstate.onupdate?.(this.inst, dt);
  }

  /** StateGraphInstance:Start, from ReturnToScene. */
  Start(hibernate?: boolean): void {
    // Lua 695-696
    if (!this.stopped) {
      return;
    }
    // Lua 700-701
    this.stopped = false;
    this.SGManager.AddInstance(this, hibernate);
  }

  /** StateGraphInstance:Stop, from RemoveFromScene. */
  Stop(): void {
    // Lua 707-709
    if (this.stopped) {
      return;
    }
    // Lua 710
    this.handleEvents();
    // Lua 714-715
    this.stopped = true;
    this.SGManager.RemoveInstance(this);
  }

  /** World-driven graphs follow tile sleep. An explicitly driven graph has its own update clock. */
  protected readonly hibernateWithEntity: boolean = true;
  /** SGManager:Hibernate(inst.sg), from OnEntitySleep. */
  Hibernate(): void {
    if (this.hibernateWithEntity) {
      this.SGManager.Hibernate(this);
    }
  }
  /** SGManager:Wake(inst.sg), from OnEntityWake. */
  Wake(): void {
    if (this.hibernateWithEntity) {
      this.SGManager.Wake(this);
    }
  }

  /** The seconds until the graph next has something to do, 0 for every tick, undefined for nothing. */
  Update(): number | undefined {
    // Lua 719-723
    const dt = this.GetTime() - this.lastupdatetime;
    this.lastupdatetime = this.GetTime();
    // Lua 725
    this.UpdateState(dt);
    // Lua 727-730
    let time_to_sleep: number | undefined;
    const event = this.timelineindex === undefined ? undefined : this.currentstate.timeline?.[this.timelineindex];
    if (event) {
      time_to_sleep = event.time - this.timeInState;
    }
    // Lua 733-735
    if (this.timeout !== undefined && (time_to_sleep === undefined || time_to_sleep > this.timeout)) {
      time_to_sleep = this.timeout;
    }
    // Lua 737-743
    return this.currentstate.onupdate ? 0 : time_to_sleep;
  }

  // Not ported (Lua 749-757): ServerStateMatches and FastForward, client prediction.

  /** An EventHandler in the StateGraph's own events. */
  listenForEvent<E extends string>(
    name: E,
    fn: (inst: StateGraphInst<Inst, Name, Spec>, data: EventData<E>) => void,
  ): () => void {
    if (name === 'newstate') {
      throw new Error('newstate is not a stategraph event; use onNewState');
    }
    let listeners = this.listeners.get(name);
    if (!listeners) {
      this.listeners.set(name, (listeners = new Set()));
    }
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
      if (!listeners.size) {
        this.listeners.delete(name);
      }
    };
  }

  /** GoToState's inst:PushEvent("newstate"), for what follows the stategraph's states; no EventHandler takes it. */
  onNewState(fn: (data: { name: Name }) => void): () => void {
    this.newStateListeners.add(fn);
    return () => {
      this.newStateListeners.delete(fn);
    };
  }

  /** A task on the graph's clock that state changes leave alone (clip completion); it goes with the graph. */
  schedule(duration: number, fn: () => void): () => void {
    const cancelTask = this.scheduler.schedule(duration, () => {
      this.cancelScheduled.delete(cancel);
      fn();
    });
    const cancel = () => {
      cancelTask();
      this.cancelScheduled.delete(cancel);
    };
    this.cancelScheduled.add(cancel);
    return cancel;
  }

  /** SGManager:OnRemoveEntity, and ClearStateGraph's RemoveInstance. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    // Lua 78
    this.SGManager.RemoveInstance(this);
    for (const cancel of this.cancelScheduled) {
      cancel();
    }
    this.listeners.clear();
  }
}
