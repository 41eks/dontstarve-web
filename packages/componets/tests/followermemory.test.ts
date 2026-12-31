import { expect, it, vi } from 'vitest';
import { scheduler } from '@dontstarve-web/signals';
import { addPlayer } from '../../../tests/fixtures/mockAllPlayers';
import { addComponent } from '../../prefab/src/components';
import { createEmptyEntity, type PrefabInstance } from '../../prefab/src/prefabInstance';
import { Follower } from '../src/follower';
import { FollowerMemory } from '../src/followermemory';

function player(userid: string, prefab = 'wilson'): PrefabInstance {
  const { instance } = createEmptyEntity(prefab);
  (instance as { userid?: string }).userid = userid;
  addPlayer(instance);
  return instance;
}

it('RememberLeaderDetails waits for the remembered player, unless someone else is followed', () => {
  const doer = player('KU_doer'),
    other = player('KU_other');
  const { instance: inst } = createEmptyEntity('rook');
  const follower = addComponent(inst, 'follower', Follower<PrefabInstance>);
  const memory = addComponent(
    inst as PrefabInstance & { readonly components: { followermemory: FollowerMemory } },
    'followermemory',
    FollowerMemory,
  );
  const reunite = vi.fn();
  memory.SetOnReuniteLeaderFn(reunite);

  memory.RememberLeaderDetails('KU_doer', 'wilson');
  expect([memory.IsRememberedLeader(doer), memory.IsRememberedLeader(other)]).toEqual([true, false]);
  scheduler.advance(0.1);
  expect(reunite).toHaveBeenCalledExactlyOnceWith(inst, doer);

  memory.ForgetLeader();
  follower.SetLeader(other);
  memory.RememberLeaderDetails('KU_doer', 'wilson');
  expect(memory.HasRememberedLeader()).toBe(false);
  memory.RememberLeaderDetails('KU_other', 'wilson');
  expect(memory.IsRememberedLeader(other)).toBe(true);
});
