import { SpriteState } from '@dontstarve-web/display';
import { bindWorldContent, createSignal, scheduler } from '@dontstarve-web/signals';
import { expect, it } from 'vitest';
import { addComponent } from '../../prefab/src/components';
import { PrefabInstance } from '../../prefab/src/prefabInstance';
import { createTestWorldSources } from '../../../tests/fixtures/worldContentFixture';
import { Moisture } from '../src/moisture';
import { RainImmunity } from '../src/rainimmunity';
import { Witherable } from '../src/witherable';

const entity = (prefab: string) => new PrefabInstance(prefab, new SpriteState({ name: 'idle' }));

it('keeps the rain off until its last source is taken away or removed', () => {
  bindWorldContent({ ...createTestWorldSources(), rainRate: createSignal(1) });
  const inst = entity('wilson');
  const [dome, other] = [entity('voidcloth_umbrella'), entity('voidcloth_umbrella')];
  const moisture = addComponent(inst, 'moisture', Moisture);
  const events: [string, boolean][] = [];
  for (const event of ['gainrainimmunity', 'loserainimmunity']) {
    inst.ListenForEvent(event, () => events.push([event, inst.components.rainimmunity !== undefined]));
  }
  expect(moisture.GetMoistureRate()).toBeCloseTo(0.75);

  const immunity = addComponent(inst, 'rainimmunity', RainImmunity);
  immunity.AddSource(dome);
  immunity.AddSource(dome);
  immunity.AddSource(other);
  expect(inst.hasTag('rainimmunity')).toBe(true);
  expect(moisture.GetMoistureRate()).toBe(0);

  immunity.RemoveSource(dome);
  expect(inst.components.rainimmunity).toBe(immunity);
  other.remove();
  expect(inst.components.rainimmunity).toBeUndefined();
  expect(inst.hasTag('rainimmunity')).toBe(false);
  expect(moisture.GetMoistureRate()).toBeCloseTo(0.75);
  // Neither event finds the component on the entity.
  expect(events).toEqual([
    ['gainrainimmunity', false],
    ['loserainimmunity', false],
  ]);

  // The source that left first no longer reaches the next component.
  const next = addComponent(inst, 'rainimmunity', RainImmunity);
  next.AddSource(inst);
  dome.remove();
  expect(inst.components.rainimmunity).toBe(next);
  next.RemoveSource(inst);
  expect(inst.components.rainimmunity).toBeUndefined();
});

it('leaves a plant that the rain does not reach to wither in the heat', () => {
  const rain = createSignal<'none' | 'rain' | 'snow'>('rain');
  const plant = entity('sapling');
  const witherable = new Witherable(plant, undefined, () => 100, rain);
  scheduler.advance(120);
  expect(witherable.IsWithered()).toBe(false);
  addComponent(plant, 'rainimmunity', RainImmunity).AddSource(entity('voidcloth_umbrella'));
  scheduler.advance(61);
  expect(witherable.IsWithered()).toBe(true);
});
