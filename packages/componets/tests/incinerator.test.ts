import { expect, it, vi } from 'vitest';
import { Incinerator, type IncineratorItem } from '../src/incinerator';

it('plays each item’s incinerate or murder sound for the doer, and tells the doer what living items it murdered', () => {
  const PlaySound = vi.fn();
  const doerEvent = vi.fn();
  const doer = { PushEvent: doerEvent };
  const item = (prefab: string, extra: Partial<IncineratorItem> = {}): IncineratorItem => ({
    prefab,
    hasTag: () => false,
    components: {},
    PushEvent: vi.fn(),
    ...extra,
  });
  const rabbit = item('rabbit', {
    incineratesound: (_item, by) => (by === doer ? 'scream' : 'other'),
    components: { health: { murdersound: 'hurt' }, stackable: { StackSize: () => 3 }, combat: {} },
  });
  const butterfly = item('butterfly', { components: { health: { murdersound: () => 'flutter' } } });
  const twigs = item('twigs');
  const items = [rabbit, butterfly, twigs];
  const inst = {
    SoundEmitter: { PlaySound },
    components: {
      container: {
        DestroyContentsConditionally(
          _filter: unknown,
          onpredestroy?: (inst: unknown, destroyed: IncineratorItem) => void,
        ) {
          items.forEach(destroyed => onpredestroy?.(inst, destroyed));
        },
      },
    },
  };
  expect(new Incinerator(inst).Incinerate(doer)).toBe(true);
  // incineratesound wins over health.murdersound; both go through FunctionOrValue(sound, item, doer).
  expect(PlaySound.mock.calls).toEqual([['scream'], ['flutter']]);
  expect(twigs.PushEvent).toHaveBeenCalledWith('onincinerated', { incinerator: inst, doer });
  expect(doerEvent.mock.calls).toEqual([
    ['murdered', { victim: rabbit, stackmult: 3, incinerated: true }],
    ['killed', { victim: rabbit, stackmult: 3, incinerated: true }],
    ['murdered', { victim: butterfly, stackmult: 1, incinerated: true }],
  ]);
});
