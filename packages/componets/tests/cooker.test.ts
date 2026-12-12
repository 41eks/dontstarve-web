import { expect, it } from 'vitest';
import { Cooker, type CookerChef, type CookerInst, type CookerItem } from '../src/cooker';

function fire(calls: string[], options: { empty?: boolean; holder?: string; dangerous?: boolean } = {}) {
  const tags = new Set(options.dangerous ? ['dangerouscooker'] : []);
  const emitter = (name: string) => ({ PlaySound: (path: string) => calls.push(`${name} plays ${path}`) });
  const inst = {
    tags,
    addTag: (tag: string) => tags.add(tag),
    removeTag: (tag: string) => tags.delete(tag),
    hasTag: (tag: string) => tags.has(tag),
    SoundEmitter: emitter('fire'),
    components: {
      fueled: { IsEmpty: () => options.empty === true },
      ...(options.holder
        ? { inventoryitem: { GetGrandOwner: () => ({ SoundEmitter: emitter(options.holder!) }) } }
        : {}),
    },
  } satisfies CookerInst & { tags: Set<string> };
  return inst;
}

function food(calls: string[], state: { burning?: boolean; thrown?: boolean; cookable?: boolean } = {}) {
  const item: CookerItem<CookerInst, CookerChef | undefined, string> = {
    components: {
      ...(state.cookable === false
        ? {}
        : {
            cookable: {
              Cook: (_cooker: CookerInst, chef: CookerChef | undefined) => {
                calls.push(`cook by ${chef ? 'chef' : 'nobody'}`);
                return 'cookedmeat';
              },
            },
          }),
      burnable: { IsBurning: () => state.burning === true },
      projectile: { IsThrown: () => state.thrown === true },
    },
    Remove: () => calls.push('remove meat'),
  };
  return item;
}

const chef = (expert: boolean): CookerChef => ({ hasTag: tag => expert && tag === 'expertchef' });

it('cooks the item through its cookable, then oncookitem, the cook sound and oncookfn, and removes it', () => {
  const calls: string[] = [];
  const inst = fire(calls);
  const cooker = new Cooker<typeof inst, CookerChef | undefined, string>(inst);
  expect(inst.tags.has('cooker')).toBe(true);
  cooker.oncookitem = (_item, product) => calls.push(`oncookitem ${product}`);
  cooker.oncookfn = (_inst, product) => calls.push(`oncookfn ${product}`);

  expect(cooker.CookItem(food(calls), chef(false))).toBe('cookedmeat');
  expect(calls).toEqual([
    'cook by chef',
    'oncookitem cookedmeat',
    'fire plays dontstarve/wilson/cook',
    'oncookfn cookedmeat',
    'remove meat',
  ]);

  // A held cooker plays the sound on whoever holds it.
  calls.length = 0;
  const held = fire(calls, { holder: 'player' });
  new Cooker(held).CookItem(food(calls), undefined);
  expect(calls).toEqual(['cook by nobody', 'player plays dontstarve/wilson/cook', 'remove meat']);

  cooker.OnRemoveFromEntity();
  expect(inst.tags.has('cooker')).toBe(false);
});

it('refuses without a cookable, on an empty fire, burning or thrown items, and a dangerous cooker without an expert', () => {
  const calls: string[] = [];
  const cooker = new Cooker(fire(calls));
  expect(cooker.CanCook(undefined, undefined)).toBe(false);
  expect(cooker.CanCook(food(calls, { cookable: false }), undefined)).toBe(false);
  expect(cooker.CanCook(food(calls, { burning: true }), undefined)).toBe(false);
  expect(cooker.CanCook(food(calls, { thrown: true }), undefined)).toBe(false);
  expect(new Cooker(fire(calls, { empty: true })).CookItem(food(calls), undefined)).toBeUndefined();

  const dangerous = new Cooker(fire(calls, { dangerous: true }));
  expect(dangerous.CanCook(food(calls), chef(false))).toBe(false);
  expect(dangerous.CanCook(food(calls), chef(true))).toBe(true);
  expect(calls).toEqual([]);
});
