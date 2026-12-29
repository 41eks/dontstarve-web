import { TheSim } from '../../prefab/src/TheSim';
import { EventEmitter, scheduler } from '@dontstarve-web/signals';
import { SpriteState } from '@dontstarve-web/display';
import { expect, it, vi } from 'vitest';
import { addComponent, removeComponent } from '../../prefab/src/components';
import { PrefabInstance, type PrefabComponents } from '../../prefab/src/prefabInstance';
import type { WorldEvents } from '../../prefab/src/worldContext';
import { configurePanfluteEntity } from '../../prefab/src/panflute';
import { testItem } from '../../../tests/fixtures/testInventory';
import { FarmPlantTendable } from '../src/farmplanttendable';
import { FarmSoilDrinker } from '../src/farmsoildrinker';
import { PlantResearchable } from '../src/plantresearchable';

type Plant = PrefabInstance & {
  readonly components: PrefabComponents & {
    farmplanttendable?: FarmPlantTendable<Plant>;
    farmsoildrinker?: FarmSoilDrinker<Plant>;
    plantresearchable?: PlantResearchable<Plant>;
  };
};

function plant(moist = { value: false }) {
  const worldEvents = new EventEmitter<WorldEvents>();
  const inst = new PrefabInstance('farm_plant', new SpriteState({ name: '', none: true })) as Plant;
  inst.BindWorld({ worldEvents, farming_manager: { IsSoilMoistAtPoint: () => moist.value } as never });
  return { inst, worldEvents };
}

it('farmplanttendable is tended once, and its tag follows `tendable` over the pristine one', () => {
  const { inst } = plant();
  inst.addTag('tendable_farmplant');
  const tendable = addComponent(inst, 'farmplanttendable', FarmPlantTendable<Plant>);
  const doer = {};
  // Without a callback nothing takes the care.
  expect(tendable.TendTo(doer)).toBeUndefined();
  const ontendto = vi.fn(() => false);
  tendable.ontendtofn = ontendto;
  expect(tendable.TendTo(doer)).toBeUndefined();
  expect(inst.hasTag('tendable_farmplant')).toBe(true);
  ontendto.mockReturnValue(true);
  expect(tendable.TendTo(doer)).toBe(true);
  expect(ontendto).toHaveBeenLastCalledWith(inst, doer);
  expect(inst.hasTag('tendable_farmplant')).toBe(false);
  expect(tendable.TendTo()).toBeUndefined();
  expect(ontendto).toHaveBeenCalledTimes(2);

  const { inst: loaded } = plant();
  addComponent(loaded, 'farmplanttendable', FarmPlantTendable<Plant>);
  loaded.SetPersistData(JSON.parse(JSON.stringify(inst.GetPersistData())));
  expect(loaded.hasTag('tendable_farmplant')).toBe(false);
  // A stage without the field is nil, which Lua does not save.
  tendable.SetTendable(undefined);
  expect(inst.GetPersistData()).not.toHaveProperty('farmplanttendable');
});

it('farmsoildrinker settles each stretch to the soil it stood in, and keeps it over a save', () => {
  const moist = { value: false };
  const { inst, worldEvents } = plant(moist);
  const registered = vi.fn();
  const unregistered = vi.fn();
  worldEvents.on('ms_registersoildrinker', registered);
  worldEvents.on('ms_unregistersoildrinker', unregistered);
  const drinker = addComponent(inst, 'farmsoildrinker', FarmSoilDrinker<Plant>);
  expect(registered).not.toHaveBeenCalled();
  scheduler.advance(10);
  expect(registered).toHaveBeenCalledExactlyOnceWith(inst);

  // The soil got moist after 10 dry seconds; 30 moist ones are not settled yet.
  drinker.UpdateMoistureTime(true, false);
  moist.value = true;
  scheduler.advance(30);
  expect(drinker.GetDebugString()).toBe('Ground is wet, Time wet: 30.00, dry: 10.00');
  const saved = JSON.parse(JSON.stringify(inst.GetPersistData()));
  expect(saved.farmsoildrinker).toEqual({ time: { dry: 10, wet: 0 }, timer_start_time: 30 });

  scheduler.Reset(1000);
  const { inst: loaded } = plant(moist);
  const restored = addComponent(loaded, 'farmsoildrinker', FarmSoilDrinker<Plant>);
  loaded.SetPersistData(saved);
  expect(restored.CalcPercentTimeHydrated()).toBeCloseTo(0.75);
  const copy = addComponent(plant(moist).inst, 'farmsoildrinker', FarmSoilDrinker<Plant>);
  copy.CopyFrom(restored);
  expect(copy.time).toEqual({ dry: 10, wet: 30 });
  copy.Reset();
  expect(copy.CalcPercentTimeHydrated()).toBe(0);

  expect(drinker.GetMoistureRate()).toBe(0);
  drinker.getdrinkratefn = () => -0.5;
  expect(drinker.GetMoistureRate()).toBe(-0.5);
  const onchange = vi.fn();
  drinker.onsoilmoisturestatechangefn = onchange;
  drinker.OnSoilMoistureStateChange(false, true);
  expect(onchange).toHaveBeenCalledWith(inst, false, true);

  removeComponent(inst, 'farmsoildrinker');
  expect(unregistered).toHaveBeenCalledExactlyOnceWith(inst);
  // Lua runs OnRemoveFromEntity for RemoveComponent only.
  const { inst: gone, worldEvents: events } = plant(moist);
  events.on('ms_unregistersoildrinker', unregistered);
  addComponent(gone, 'farmsoildrinker', FarmSoilDrinker<Plant>);
  gone.remove();
  expect(unregistered).toHaveBeenCalledTimes(1);
});

it('plantresearchable teaches the plant and stage its fn gives, and nothing for a random seed', () => {
  const { inst } = plant();
  const researchable = addComponent(inst, 'plantresearchable', PlantResearchable<Plant>);
  const { inst: doer } = plant();
  const learned = vi.fn();
  doer.ListenForEvent('learnplantstage', (_, data) => learned(data));
  expect(inst.hasTag('plantresearchable')).toBe(true);
  expect(researchable.IsRandomSeed()).toBe(true);
  researchable.LearnPlant(doer);
  expect(learned).not.toHaveBeenCalled();
  researchable.SetResearchFn(() => ['carrot', 2]);
  expect(researchable.IsRandomSeed()).toBe(false);
  researchable.LearnPlant(doer);
  expect(learned).toHaveBeenCalledExactlyOnceWith({ plant: 'carrot', stage: 2 });
});

it('the panflute tends the farm plants that hear it', () => {
  const { inst } = plant();
  const tendable = addComponent(inst, 'farmplanttendable', FarmPlantTendable<Plant>);
  const ontendto = vi.fn(() => true);
  tendable.ontendtofn = ontendto;
  const flute = testItem({ itemId: 'panflute', count: 1 });
  configurePanfluteEntity(flute);
  const musician = { getPosition: () => inst.getPosition() };
  const FindEntities = vi.fn(() => [inst]);
  TheSim.BindEnts({ FindEntities, FindFirstEntityWithTag: () => undefined });
  flute.components.instrument!.Play(musician as never);
  flute.components.instrument!.Play(musician as never);
  expect(FindEntities).toHaveBeenCalledTimes(2);
  expect(ontendto).toHaveBeenCalledExactlyOnceWith(inst, musician);
});
