import { expect, it, vi } from 'vitest';
import { BT, FAILED, RUNNING } from '../../behaviours/src/behaviourtree';
import { PanicWhenScared, type PanicWhenScaredInst } from '../src/braincommon';

function scaredInst(loyalty: number) {
  let time = 0;
  const listeners = new Set<(inst: unknown, data: { duration: number }) => void>();
  let leader: object | undefined = {};
  const inst = {
    getTime: () => time,
    random: () => 0.2,
    advance(seconds: number) {
      time += seconds;
    },
    ListenForEvent(_event: 'epicscare', fn: (inst: unknown, data: { duration: number }) => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    scare(duration: number) {
      for (const fn of listeners) {
        fn(undefined, { duration });
      }
    },
    listeners,
    components: {
      locomotor: { RunInDirection: vi.fn() },
      combat: { SetTarget: vi.fn() },
      follower: {
        GetLeader: () => leader,
        GetLoyaltyPercent: () => loyalty,
        SetLeader: vi.fn((next: undefined) => {
          leader = next;
        }),
      },
    },
  };
  return inst;
}

it('panics for the scare, dropping the combat target as it starts and ends, and may lose a loyal leader', () => {
  const inst = scaredInst(0.5);
  // spiderbrain passes a loseloyaltychance of .3; the roll of .2 succeeds.
  const node = PanicWhenScared(inst as unknown as PanicWhenScaredInst, 0.3);
  const bt = new BT(inst, node);

  bt.Update();
  expect(node.lastresult).toBe(FAILED);
  expect(inst.components.combat.SetTarget).not.toHaveBeenCalled();

  // scareendtime = duration + GetTime() + math.random() = 4.2.
  inst.scare(4);
  bt.Update();
  expect(node.lastresult).toBe(RUNNING);
  expect(inst.components.combat.SetTarget).toHaveBeenCalledTimes(1);
  expect(inst.components.locomotor.RunInDirection).toHaveBeenCalled();

  inst.advance(3);
  bt.Update();
  expect(inst.components.follower.SetLeader).toHaveBeenCalledWith(undefined);

  inst.advance(1.3);
  bt.Update();
  expect(node.lastresult).toBe(FAILED);
  expect(inst.components.combat.SetTarget).toHaveBeenCalledTimes(2);
});

it('keeps a leader that holds no loyalty, and stops listening when the node stops', () => {
  const inst = scaredInst(0);
  const node = PanicWhenScared(inst as unknown as PanicWhenScaredInst, 0.3);
  const bt = new BT(inst, node);
  inst.scare(10);
  bt.Update();
  inst.advance(3);
  bt.Update();
  expect(node.lastresult).toBe(RUNNING);
  expect(inst.components.follower.SetLeader).not.toHaveBeenCalled();

  expect(inst.listeners.size).toBe(1);
  bt.Stop();
  expect(inst.listeners.size).toBe(0);
});
