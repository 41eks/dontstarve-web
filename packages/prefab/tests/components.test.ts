import { Workable } from '../../componets/src/workable';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { Propagator } from '../../componets/src/propagator';
import { Burnable } from '../../componets/src/burnable';
import { expect, it, vi } from 'vitest';
import { SpriteState } from '@dontstarve-web/display';
import { addComponent, removeComponent } from '../src/components';
import { PrefabInstance } from '../src/prefabInstance';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';

function entity() {
  const inst = new PrefabInstance('test', new SpriteState({ name: 'idle' }));
  return inst;
}

it('returns an existing component without replacing its state and keeps it while the entity sleeps', () => {
  const inst = entity(),
    scheduler = new GameTimeScheduler();
  const burnable = addComponent(inst, 'burnable', Burnable, scheduler);
  const burnt = vi.fn();
  burnable.SetBurnTime(5);
  burnable.SetOnBurntFn(burnt);
  burnable.Ignite();
  try {
    scheduler.advance(2);
    expect(addComponent(inst, 'burnable', Burnable, scheduler)).toBe(burnable);
    inst.setActive(false);
    expect(inst.components.burnable).toBe(burnable);
    expect(burnable.IsBurning()).toBe(true);
    scheduler.advance(3);
    expect(burnt).toHaveBeenCalledOnce();
  } finally {
    inst.remove();
    scheduler.dispose();
  }
});

it('detaches before teardown, permits reattachment and tears down exactly once on entity removal', () => {
  const inst = entity(),
    scheduler = new GameTimeScheduler();
  const burnable = addComponent(inst, 'burnable', Burnable, scheduler);
  const extinguished = vi.fn(() => expect(inst.components.burnable).toBeUndefined());
  const extinguishEvents = vi.fn();
  inst.ListenForEvent('onextinguish', extinguishEvents);
  burnable.SetOnExtinguishFn(extinguished);
  burnable.Ignite();
  const dispose = vi.spyOn(burnable, 'OnRemoveFromEntity');
  removeComponent(inst, 'burnable');
  removeComponent(inst, 'burnable');
  expect(extinguished).toHaveBeenCalledOnce();
  expect(extinguishEvents).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();

  const replacement = addComponent(inst, 'burnable', Burnable, scheduler);
  const removed = vi.spyOn(replacement, 'OnRemoveEntity'),
    burnt = vi.fn();
  expect(replacement).not.toBe(burnable);
  replacement.SetBurnTime(1);
  replacement.SetOnBurntFn(burnt);
  replacement.SetOnExtinguishFn(extinguished);
  replacement.Ignite();
  inst.remove();
  inst.remove();
  scheduler.advance(2);
  // EntityScript:Remove calls OnRemoveEntity and leaves inst.components in place.
  expect(inst.components.burnable).toBe(replacement);
  expect(removed).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
  expect(extinguished).toHaveBeenCalledOnce();
  expect(extinguishEvents).toHaveBeenCalledOnce();
  expect(burnt).not.toHaveBeenCalled();
  expect(() => addComponent(inst, 'burnable', Burnable, scheduler)).toThrow('removed entity');
  scheduler.dispose();
});

it('retains the concrete prefab host in workable callbacks and validates constructor arguments', () => {
  const inst = entity();
  const workable = addComponent(inst, 'workable', Workable<typeof inst>);
  const worked = vi.fn();
  workable.SetWorkAction('HAMMER');
  workable.SetWorkLeft(2);
  workable.SetOnWorkCallback(host => {
    host.sprite.start('hit');
    worked(host);
  });
  workable.WorkedBy(testPlayer(), 1);
  expect(worked).toHaveBeenCalledExactlyOnceWith(inst);
  expect(inst.sprite.currentAnimation).toBe('hit');
  const dispose = vi.spyOn(workable, 'dispose');
  inst.remove();
  expect(dispose).toHaveBeenCalledOnce();

  if (false) {
    // @ts-expect-error burnable expects a scheduler rather than a number
    addComponent(inst, 'burnable', Burnable, 2);
    // @ts-expect-error propagator requires its size and spatial query
    addComponent(inst, 'propagator', Propagator);
    // @ts-expect-error unknown component names are not accepted
    addComponent(inst, 'missing', Burnable);
  }
});

/** Records whether the inst already carried `_<name>` when the component constructed. */
class ReplicaProbe {
  readonly tagged: boolean;
  constructor(inst: { hasTag(tag: string): boolean }, name: string) {
    this.tagged = inst.hasTag(`_${name}`);
  }
}
class Probed extends PrefabInstance<SpriteState, { follower?: ReplicaProbe; savedrotation?: ReplicaProbe }> {}

it('tags replicatable components with _<name> before they construct, and leaves __<name> when one is removed', () => {
  const inst = new Probed('test', new SpriteState({ name: 'idle' }));
  // A prefab that adds the component later declares it with __<name>, as deciduoustrees declares __combat.
  inst.addTag('__follower');
  try {
    expect(addComponent(inst, 'follower', ReplicaProbe, 'follower').tagged).toBe(true);
    expect([inst.hasTag('_follower'), inst.hasTag('__follower')]).toEqual([true, false]);
    removeComponent(inst, 'follower');
    expect([inst.hasTag('_follower'), inst.hasTag('__follower')]).toEqual([false, true]);
    // savedrotation is not in entityreplica.lua REPLICATABLE_COMPONENTS.
    expect(addComponent(inst, 'savedrotation', ReplicaProbe, 'savedrotation').tagged).toBe(false);
    expect(inst.hasTag('_savedrotation')).toBe(false);
  } finally {
    inst.remove();
  }
});
