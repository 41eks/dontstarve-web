import { expect, it } from 'vitest';
import { WORLD_SCALE } from '../../animation/src/units';
import { testEnts } from '../../../tests/fixtures/entsFixture';
import { createPlayerStats } from '../../prefab/src/player_common';
import { addComponent } from '../../prefab/src/components';
import { createEmptyEntity } from '../../prefab/src/prefabInstance';
import { SanityAura } from '../src/sanityaura';

function setup() {
  const ents = testEnts();
  const player = ents.track(createEmptyEntity('wilson').instance);
  player.setPosition(0, 0, 0);
  const { sanity } = createPlayerStats(player, { sanity: 100 });
  /** An aura `distance` DST units away. */
  const aura = (value: number, distance: number) => {
    const inst = ents.track(createEmptyEntity('aura').instance);
    inst.setPosition(distance * WORLD_SCALE, 0, 0);
    const component = addComponent(inst, 'sanityaura', SanityAura);
    component.aura = value;
    return { inst, component };
  };
  return { player, sanity, aura };
}

it('changes the sanity of a player in range, fading with the DST-unit distance', () => {
  const { sanity, aura } = setup();
  const { inst, component } = aura(-4, 2);
  // Squared falloff: -4 / 2².
  expect(sanity.GetRate()).toBeCloseTo(-1);
  sanity.OnUpdate(3);
  expect(sanity.current).toBeCloseTo(97);
  inst.setPosition(10 * WORLD_SCALE, 0, 0);
  expect(sanity.GetRate()).toBeCloseTo(-0.04);
  inst.setPosition(10.1 * WORLD_SCALE, 0, 0);
  expect(sanity.GetRate()).toBe(0);
  component.max_distsq = 15 * 15;
  component.fallofffn = (_inst, _observer, distsq) => Math.sqrt(distsq);
  expect(sanity.GetRate()).toBeCloseTo(-4 / 10.1);
  // The search itself ends at 20 units.
  component.max_distsq = 50 * 50;
  inst.setPosition(20.1 * WORLD_SCALE, 0, 0);
  expect(sanity.GetRate()).toBe(0);
  inst.setPosition(0, 0, 0);
  inst.addTag('INLIMBO');
  expect(sanity.GetRate()).toBe(0);
  inst.removeTag('INLIMBO');
  component.aurafn = () => 2;
  component.fallofffn = undefined;
  expect(sanity.GetRate()).toBe(2);
  inst.remove();
  expect(sanity.GetRate()).toBe(0);
});

it('counts a shared aura name once and applies immunities, multipliers and absorption', () => {
  const { player, sanity, aura } = setup();
  const near = aura(-1, 0),
    far = aura(-1, 1);
  expect(sanity.GetRate()).toBe(-2);
  near.component.SetBaseAuraName('same');
  far.component.SetBaseAuraName('same');
  expect(sanity.GetRate()).toBe(-1);

  near.inst.addTag('ghost');
  far.inst.addTag('ghost');
  const other = aura(3, 0);
  sanity.AddSanityAuraImmunity('ghost', player);
  sanity.AddSanityAuraImmunity('ghost', other.inst);
  expect(sanity.GetRate()).toBe(3);
  sanity.RemoveSanityAuraImmunity('ghost', player);
  expect(sanity.GetRate()).toBe(3);
  sanity.RemoveSanityAuraImmunity('ghost', other.inst);
  expect(sanity.GetRate()).toBe(2);

  sanity.neg_aura_mult = 0.5;
  sanity.neg_aura_modifiers.SetModifier(player, 0.5);
  expect(sanity.GetRate()).toBe(2.75);
  sanity.SetNegativeAuraImmunity(true);
  expect(sanity.GetRate()).toBe(3);
  // Absorption turns the drain into a gain, which negative immunity lets through.
  sanity.neg_aura_absorb = 1;
  expect(sanity.GetRate()).toBe(3.25);
  sanity.SetFullAuraImmunity(true);
  expect(sanity.GetRate()).toBe(0);
  sanity.SetFullAuraImmunity(false);
  expect(sanity.GetRate()).toBe(3.25);
});
