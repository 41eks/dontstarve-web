import { SpriteState } from '@dontstarve-web/display';
import { expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { DeployHelper, TriggerDeployHelpers } from '../src/deployhelper';
import { addComponent, removeComponent } from '../../prefab/src/components';
import { PrefabInstance } from '../../prefab/src/prefabInstance';
import { WallUpdate } from '../../prefab/src/update';

it('matches recipe or key filters within range, honors the enable check, and unregisters on sleep and removal', () => {
  const inst = new PrefabInstance('helper', new SpriteState({ name: 'idle' }));
  const placer = new PrefabInstance('preview', new SpriteState({ name: 'idle' }));
  try {
    const helper = addComponent(inst, 'deployhelper', DeployHelper<PrefabInstance>);
    inst.setActive(true);
    helper.AddRecipeFilter('firepit');
    helper.AddRecipeFilter('tent');
    helper.AddKeyFilter('test-key');
    helper.AddKeyFilter('other-key');
    const enabled = vi.fn();
    const started = vi.fn();
    helper.onenablehelper = enabled;
    helper.onstarthelper = started;
    helper.canenablehelper = () => false;
    const range = dstUnitsToWorld(64);
    const trigger = (recipe?: string) =>
      TriggerDeployHelpers(placer.getPosition(), range, recipe === undefined ? undefined : { name: recipe }, placer);

    trigger('firepit');
    helper.canenablehelper = () => true;
    trigger('unmatched');
    placer.setPosition(range, 0, 0);
    trigger('tent');
    expect(enabled).not.toHaveBeenCalled();

    placer.setPosition(0, 0, 0);
    trigger('tent');
    placer.deployhelper_key = 'other-key';
    trigger();
    expect(enabled).toHaveBeenCalledExactlyOnceWith(inst, true, 'tent', placer);
    expect(started.mock.calls).toEqual([
      [inst, 'tent', placer],
      [inst, 'other-key', placer],
    ]);

    inst.setActive(false);
    expect(enabled).toHaveBeenLastCalledWith(inst, false);
    trigger();
    expect(started).toHaveBeenCalledTimes(2);

    inst.setActive(true);
    trigger();
    expect(enabled).toHaveBeenLastCalledWith(inst, true, 'other-key', placer);
    removeComponent(inst, 'deployhelper');
    expect(enabled).toHaveBeenLastCalledWith(inst, false);
    trigger();
    WallUpdate(0);
    expect(started).toHaveBeenCalledTimes(3);
    expect(inst.wallupdatecomponents).toBeUndefined();
  } finally {
    inst.remove();
    placer.remove();
  }
});
