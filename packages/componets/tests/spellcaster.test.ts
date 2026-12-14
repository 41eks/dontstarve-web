import { Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { SpellCaster, type SpellCastDoer, type SpellTarget } from '../src/spellcaster';

function caster() {
  const tags = new Set<string>();
  const inst = {
    addTag: (tag: string) => tags.add(tag),
    removeTag: (tag: string) => tags.delete(tag),
    AddOrRemoveTag: (tag: string, condition: boolean) => (condition ? tags.add(tag) : tags.delete(tag)),
  };
  return { tags, inst, spellcaster: new SpellCaster(inst) };
}

const doer = (tags: string[] = []): SpellCastDoer => ({
  position: new Vector3(),
  hasTag: tag => tags.includes(tag),
  components: {},
});

it('sets its cast tags from the property setters only while it has a spell, and clears them all on removal', () => {
  const { tags, spellcaster } = caster();
  spellcaster.canuseontargets = true;
  spellcaster.canonlyuseonlocomotorspvp = true;
  spellcaster.veryquickcast = true;
  expect([...tags]).toEqual(['veryquickcast']);
  spellcaster.SetSpellFn(() => {});
  expect([...tags].sort()).toEqual(['castonlocomotorspvp', 'veryquickcast']);
  spellcaster.canonlyuseonlocomotorspvp = false;
  spellcaster.canonlyuseonworkable = true;
  expect([...tags].sort()).toEqual(['castonworkable', 'veryquickcast']);
  spellcaster.canonlyuseonworkable = false;
  expect(tags.has('castontargets')).toBe(true);
  // spelltype swaps its <type>_spellcaster tag.
  spellcaster.SetSpellType('reskin');
  spellcaster.SetSpellType('science');
  expect(tags.has('reskin_spellcaster')).toBe(false);
  expect(tags.has('science_spellcaster')).toBe(true);
  spellcaster.SetSpellFn(undefined);
  expect([...tags].sort()).toEqual(['science_spellcaster', 'veryquickcast']);
  spellcaster.OnRemoveFromEntity();
  expect([...tags]).toEqual(['science_spellcaster']);
});

it('casts on a workable target only for a work action, gated by the spell user tag, and runs onspellcast', () => {
  const { inst, spellcaster } = caster();
  const spell = vi.fn(),
    onspellcast = vi.fn();
  spellcaster.SetSpellFn(spell);
  spellcaster.SetOnSpellCastFn(onspellcast);
  spellcaster.canuseontargets = true;
  spellcaster.canonlyuseonworkable = true;
  let action: string | undefined = 'CHOP';
  const target: SpellTarget = {
    hasTag: () => false,
    components: { workable: { CanBeWorked: () => true, GetWorkAction: () => action } },
  };
  const user = doer(['magic_spelluser']);
  expect(spellcaster.CanCast(user, target, undefined)).toBe(true);
  action = 'NET';
  expect(spellcaster.CanCast(user, target, undefined)).toBe(false);
  action = 'MINE';
  expect(spellcaster.CanCast(user, { ...target, inlimbo: true }, undefined)).toBe(false);
  spellcaster.SetSpellType('magic');
  expect(spellcaster.CanCast(doer(), target, undefined)).toBe(false);
  expect(spellcaster.CanCast(user, target, undefined)).toBe(true);
  // From the inventory: no target and no point.
  expect(spellcaster.CanCast(user, undefined, undefined)).toBe(false);
  spellcaster.canusefrominventory = true;
  expect(spellcaster.CanCast(user, undefined, undefined)).toBe(true);

  spellcaster.CastSpell(target, undefined, user);
  expect(spell).toHaveBeenCalledExactlyOnceWith(inst, target, undefined, user);
  expect(onspellcast).toHaveBeenCalledExactlyOnceWith(inst, target, undefined, user);
});
