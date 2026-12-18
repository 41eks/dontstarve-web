import { expect, it, vi } from 'vitest';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { EventHandler, FRAMES, State, StateGraphInstance, TimeEvent } from '../src/stategraph';

function graphOwner() {
  return { addTag: vi.fn(), removeTag: vi.fn(), PushEvent: vi.fn() };
}

it('binds inst.sg before the first state and passes the same entity through every callback', () => {
  const scheduler = new GameTimeScheduler();
  const owner = { ...graphOwner(), entered: false };
  const calls: string[] = [];
  const record = (inst: typeof owner, name: string) => {
    expect(inst).toBe(owner);
    calls.push(name);
  };
  const graph = new StateGraphInstance<typeof owner, 'init' | 'idle'>(
    owner,
    [
      {
        name: 'init',
        onenter(inst, data) {
          record(inst, 'enter');
          expect(inst.sg).toBe(graph);
          expect(data).toBe(42);
          inst.entered = true;
          inst.sg.goToState('idle');
        },
        onexit(inst, next) {
          record(inst, 'exit');
          expect(next).toBe('idle');
        },
      },
      {
        name: 'idle',
        onenter: inst => inst.sg.setTimeout(FRAMES),
        ontimeout: inst => record(inst, 'timeout'),
        timeline: [TimeEvent(FRAMES, inst => record(inst, 'frame'))],
        onupdate: (inst, dt) => {
          record(inst, 'update');
          expect(dt).toBeCloseTo(FRAMES);
        },
        events: [EventHandler('hit', inst => record(inst, 'state event'))],
      },
    ],
    [],
    scheduler,
  );
  graph.listenForEvent('hit', inst => record(inst, 'graph event'));
  graph.goToState('init', 42);
  graph.pushEvent('hit');
  scheduler.advance(FRAMES);
  expect(owner.entered).toBe(true);
  expect(calls).toEqual(['enter', 'exit', 'timeout', 'frame', 'update', 'state event', 'graph event']);
  scheduler.dispose();
});

it('measures GetTimeInState from the state entry, at the moment of the call', () => {
  const scheduler = new GameTimeScheduler();
  scheduler.advance(100);
  const graph = new StateGraphInstance(graphOwner(), [{ name: 'idle' }, { name: 'hit' }], [], scheduler);
  graph.goToState('idle');
  scheduler.advance(2);
  expect(graph.GetTimeInState()).toBeCloseTo(2);
  graph.goToState('hit');
  expect(graph.GetTimeInState()).toBe(0);
  graph.dispose();
  scheduler.dispose();
});

it('updates on ticks: the tick tasks first, then timeout before timeline, then the events', () => {
  const scheduler = new GameTimeScheduler(),
    log: string[] = [];
  const graph = new StateGraphInstance<{}, 'active' | 'done'>(
    graphOwner(),
    [
      State({
        name: 'active',
        onenter: inst => inst.sg.setTimeout(2 * FRAMES),
        ontimeout: () => log.push('timeout'),
        timeline: [TimeEvent(2 * FRAMES, () => log.push('timeline'))],
        events: [EventHandler('hit', () => log.push('hit'))],
      }),
      { name: 'done' },
    ],
    [],
    scheduler,
  );
  graph.goToState('active');
  scheduler.schedule(2 * FRAMES, () => {
    log.push('task');
    graph.pushEvent('hit');
  });
  scheduler.advance(1.9 * FRAMES);
  expect(log).toEqual([]);
  // One long frame still runs every tick in order.
  scheduler.advance(10 * FRAMES);
  expect(log).toEqual(['task', 'timeout', 'timeline', 'hit']);
  scheduler.dispose();
});

it('offers an event to the state it was pushed in, then to the graph unless the state returned true', () => {
  const scheduler = new GameTimeScheduler(),
    log: string[] = [];
  const graph = new StateGraphInstance<{}, 'idle' | 'talk' | 'shell'>(
    graphOwner(),
    [
      State({ name: 'idle', events: [EventHandler('ontalk', () => log.push('idle'))] }),
      { name: 'talk' },
      State({
        name: 'shell',
        events: [
          EventHandler('ontalk', () => {
            log.push('shell');
            return true;
          }),
        ],
      }),
    ],
    [],
    scheduler,
  );
  graph.listenForEvent('ontalk', () => log.push('graph'));
  graph.goToState('idle');
  graph.pushEvent('ontalk');
  scheduler.advance(FRAMES);
  expect(log.splice(0)).toEqual(['idle', 'graph']);
  // The event was pushed in idle, so shell's own handler does not take it.
  graph.pushEvent('ontalk');
  graph.goToState('shell');
  scheduler.advance(FRAMES);
  expect(log.splice(0)).toEqual(['graph']);
  graph.pushEvent('ontalk');
  scheduler.advance(FRAMES);
  expect(log.splice(0)).toEqual(['shell']);
  scheduler.dispose();
});

it('keeps events while hibernating and drops them while stopped', () => {
  const scheduler = new GameTimeScheduler(),
    hit = vi.fn();
  const graph = new StateGraphInstance(graphOwner(), [{ name: 'idle' }], [], scheduler);
  graph.listenForEvent('hit', hit);
  graph.goToState('idle');
  graph.Hibernate();
  graph.pushEvent('hit');
  scheduler.advance(FRAMES);
  expect(hit).toHaveBeenCalledTimes(1);
  graph.Stop();
  graph.pushEvent('hit');
  scheduler.advance(1);
  graph.Start();
  scheduler.advance(1);
  expect(hit).toHaveBeenCalledTimes(1);
  graph.pushEvent('hit');
  scheduler.advance(FRAMES);
  expect(hit).toHaveBeenCalledTimes(2);
  scheduler.dispose();
});

it('stays in its state when told to enter one the graph does not have', () => {
  const scheduler = new GameTimeScheduler(),
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const graph = new StateGraphInstance<{}, 'idle' | 'gone'>(graphOwner(), [{ name: 'idle' }], [], scheduler);
  graph.goToState('idle');
  graph.goToState('gone');
  expect(graph.stateName).toBe('idle');
  expect(warn).toHaveBeenCalledOnce();
  warn.mockRestore();
  scheduler.dispose();
});

it('sleeps to the next tick when a timeline event is microseconds past the current one', () => {
  const scheduler = new GameTimeScheduler(),
    log: string[] = [];
  const graph = new StateGraphInstance<{}, 'idle'>(
    graphOwner(),
    [State({ name: 'idle', timeline: [TimeEvent(3 * FRAMES + 2.3e-6, () => log.push('timeline'))] })],
    [],
    scheduler,
  );
  // Waiting for the current tick again would never end; fail instead of hanging the run.
  const update = graph.Update.bind(graph);
  let updates = 0;
  graph.Update = () => {
    if (++updates > 20) {
      throw new Error('The graph updates without time advancing');
    }
    return update();
  };
  graph.goToState('idle');
  scheduler.advance(3 * FRAMES);
  expect(log).toEqual([]);
  scheduler.advance(FRAMES);
  expect(log).toEqual(['timeline']);
  scheduler.dispose();
});
