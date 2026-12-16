import { expect, it } from 'vitest';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { StateGraphInstance } from '../src/stategraph';

it('measures GetTimeInState from the state entry, at the moment of the call and without paused time', () => {
  const scheduler = new GameTimeScheduler();
  scheduler.advance(100);
  const graph = new StateGraphInstance({}, [{ name: 'idle' }, { name: 'hit' }], [], scheduler);
  graph.goToState('idle');
  scheduler.advance(2);
  // No graph update has run since the state was entered.
  expect(graph.GetTimeInState()).toBeCloseTo(2);
  graph.pause();
  scheduler.advance(5);
  expect(graph.GetTimeInState()).toBeCloseTo(2);
  graph.resume();
  scheduler.advance(1);
  expect(graph.GetTimeInState()).toBeCloseTo(3);
  graph.goToState('hit');
  expect(graph.GetTimeInState()).toBe(0);
  graph.dispose();
  scheduler.dispose();
});
