import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { PrefabDisplayGroup, SpriteState } from '../../packages/display/src';
import { Combat } from '../../packages/componets/src/combat';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { Grogginess } from '../../packages/componets/src/grogginess';
import { Health } from '../../packages/componets/src/health';
import { foods } from '../../packages/componets/src/preparedfoods';
import { addComponent } from '../../packages/prefab/src/components';
import { AddDebuff, GetDebuff, HasDebuff, RemoveDebuff } from '../../packages/prefab/src/debuffs';
import { ELEC_CHARGED_FX_ID, electricChargedFxPrefabs } from '../../packages/prefab/src/electric_charged_fx';
import { FOOD_BUFF_PREFABS, type FoodBuffId } from '../../packages/prefab/src/foodbuffs';
import { NIGHTSTICK_ID } from '../../packages/prefab/src/nightstick';
import { createPlayerStats, type PlayerStatsSave } from '../../packages/prefab/src/player_common';
import { PrefabEntityManager, PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import * as sound from '../../packages/prefab/src/sound';
import { sparksPrefabs } from '../../packages/prefab/src/sparks';
import { SpawnPrefab } from '../../packages/prefab/src/SpawnPrefab';
import { TheSim } from '../../packages/prefab/src/TheSim';
import { PostUpdate, Update } from '../../packages/prefab/src/update';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import { testEnts } from '../fixtures/entsFixture';
import { inventoryItemWorld } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createInventoryStore } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A player with its stats and grogginess, and what it says. */
function eater(saved?: PlayerStatsSave) {
  const inst = testEnts().track(new PrefabInstance('wilson', new SpriteState({ name: '' })));
  inst.BindWorld({});
  const inventory = createInventoryStore([]);
  testPlayer({ entity: inst, inventory });
  Reflect.set(inst.components, 'locomotor', {
    SetExternalSpeedMultiplier: vi.fn(),
    RemoveExternalSpeedMultiplier: vi.fn(),
  });
  addComponent(inst, 'grogginess', Grogginess).SetResistance(3);
  const stats = createPlayerStats(inst, saved);
  const say = vi.fn();
  Reflect.set(inst.components, 'talker', { Say: say });
  return { inst, inventory, stats, say };
}

it('resists sleep for a day after a shroomcake, says so once, and keeps the time left through a save', () => {
  const { inst, inventory, stats, say } = eater();
  const grogginess = inst.components.grogginess!;
  foods.shroomcake.oneatenfn!(undefined, inst);
  expect(grogginess.GetResistance()).toBe(13);
  // The immunity's 30 seconds: nothing makes the eater groggy.
  grogginess.AddGrogginess(20, 5);
  expect(grogginess.IsGroggy()).toBe(false);
  Update(1 / 30);
  Update(1 / 30);
  expect(say.mock.calls).toEqual([['顿时觉得神清气爽，再也不累了！']]);

  scheduler.advance(31);
  expect([HasDebuff(inst, 'shroomsleepimmunity'), HasDebuff(inst, 'shroomsleepresist')]).toEqual([false, true]);
  // 12 is under the 13 it now takes to fall asleep.
  grogginess.AddGrogginess(12, 5);
  expect([grogginess.IsGroggy(), grogginess.IsKnockedOut()]).toEqual([true, false]);
  scheduler.advance(369);

  const json = serializeSave(
    deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
    {
      entities: {},
      inventory: inventory.exportSaved(),
      elapsedSeconds: 0,
      playerTransform: { position: [0, 0, 0], rotationY: 0 },
      playerStats: {
        health: stats.health.currenthealth,
        hunger: stats.hunger.current,
        sanity: stats.sanity.current,
        debuffable: inst.components.debuffable!.OnSave(),
      },
    },
    SAVE_CATALOG,
  );
  inst.remove();
  const loaded = eater(deserializeSave(json, SAVE_CATALOG).players.local.stats!);
  expect(GetDebuff(loaded.inst, 'shroomsleepresist')!.prefab).toBe('buff_sleepresistance');
  scheduler.advance(79.9);
  expect(loaded.inst.components.grogginess!.GetResistance()).toBe(13);
  scheduler.advance(0.2);
  expect(loaded.inst.components.grogginess!.GetResistance()).toBe(3);
  loaded.inst.remove();
});

it('gives each buff for its time, restarts it when eaten again, and takes it off on death', () => {
  const { inst, stats } = eater();
  const combat = addComponent(inst, 'combat', Combat);
  const { health } = stats;
  const moisture = inst.components.moisture!;
  const add = (buff: FoodBuffId) => AddDebuff(inst, buff, buff);
  const work = () =>
    (inst.components as { workmultiplier?: { GetMultiplier(action: string): number } }).workmultiplier?.GetMultiplier(
      'MINE',
    );

  moisture.SetMoistureLevel(50);
  add('buff_attack');
  add('buff_playerabsorption');
  add('buff_workeffectiveness');
  add('buff_moistureimmunity');
  health.SetCurrentHealth(100);
  health.DoDelta(-30);
  expect(health.currenthealth).toBeCloseTo(80);
  expect([combat.externaldamagemultipliers.Get(), work()]).toEqual([1.2, 2]);
  moisture.DoDelta(20);
  expect([moisture.GetMoisture(), inst.hasTag('moistureimmunity')]).toEqual([0, true]);

  scheduler.advance(200);
  add('buff_attack');
  scheduler.advance(41);
  // Half a day for the others; the attack buff has its half day again, and dryness lasts 300 seconds.
  health.DoDelta(-30);
  expect(health.currenthealth).toBeCloseTo(50);
  expect([combat.externaldamagemultipliers.Get(), work(), inst.hasTag('moistureimmunity')]).toEqual([1.2, 1, true]);
  scheduler.advance(60);
  moisture.DoDelta(20);
  expect([moisture.GetMoisture(), inst.components.moistureimmunity]).toEqual([20, undefined]);

  health.DoDelta(-health.currenthealth);
  expect([combat.externaldamagemultipliers.Get(), HasDebuff(inst, 'buff_attack')]).toEqual([1, false]);
  inst.remove();
});

it('electrifies attacks, with sparks at the target, and flashes the eater', () => {
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  const play = vi
    .spyOn(sound, 'PlaySound')
    .mockReturnValue({ looping: false, stop: vi.fn(), isPlaying: () => false, setVolume: vi.fn() });
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(
    new PrefabDisplayGroup(new THREE.Scene()),
    '/dst/data/anim',
    {},
    { ...electricChargedFxPrefabs(), ...sparksPrefabs() },
  );
  const { inst } = eater();
  const items = inventoryItemWorld(createPickupInventory());
  const star = SpawnPrefab(NIGHTSTICK_ID)!;
  TheSim.BindEnts(prefabs);
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(10);
  const target = new PrefabInstance('pigman', new SpriteState({ name: '' }));
  prefabs.track(target);
  target.setPosition(0.5, 0, 0);
  const health = addComponent(target, 'health', Health, 100);
  addComponent(target, 'combat', Combat);
  const colour = vi.spyOn(target.AnimState, 'SetAddColour');
  const at = (id: string) =>
    TheSim.FindEntities(0, 0, 0, 100, ['FX'])
      .filter(({ prefab }) => prefab === id)
      .map(fx => fx.getPosition().x);
  const frames = (count: number) => {
    for (let i = 0; i < count; i++) {
      scheduler.advance(1 / 30);
      Update(1 / 30);
      PostUpdate();
    }
  };

  AddDebuff(inst, 'buff_electricattack', 'buff_electricattack');
  frames(1);
  inst.setPosition(0.25, 0, 0);
  frames(3);
  // The glow stays on the eater, who moved.
  expect([at(ELEC_CHARGED_FX_ID), inst.components.electricattacks !== undefined]).toEqual([[0.25], true]);
  expect(play.mock.calls.map(([event]) => event)).toEqual(['dontstarve/characters/wx78/spark']);

  combat.DoAttack(target as never);
  expect(health.currenthealth).toBe(85);
  frames(2);
  expect(at('elec_hit_fx')).toHaveLength(1);
  expect(at('elec_hit_fx')[0]).toBeLessThan(0.5);
  expect(colour).toHaveBeenCalled();
  frames(40);
  expect([at('elec_hit_fx'), at(ELEC_CHARGED_FX_ID), at('electrichitsparks')]).toEqual([[], [], []]);
  expect(colour).toHaveBeenLastCalledWith(0, 0, 0, 0);

  // An insulated target takes plain damage, under the other sparks.
  target.addTag('electricdamageimmune');
  combat.DoAttack(target as never);
  expect(health.currenthealth).toBe(75);
  frames(2);
  expect(at('elec_immune_fx')).toHaveLength(1);

  // The morning star makes its own sparks, so the food adds none.
  frames(40);
  const spawned = vi.spyOn(TheSim, 'SpawnPrefab');
  combat.DoAttack(target as never, star as never);
  expect(spawned.mock.calls.map(([prefab]) => prefab)).toEqual(['electrichitsparks_electricimmune']);

  RemoveDebuff(inst, 'buff_electricattack');
  frames(40);
  combat.DoAttack(target as never);
  frames(2);
  expect([inst.components.electricattacks, at('elec_immune_fx')]).toEqual([undefined, []]);
  inst.remove();
  prefabs.dispose();
  items.dispose();
});

it('has a line for every buff but the sleep immunity', () => {
  const { inst, say } = eater();
  // A component updates from the frame after it was added.
  Update(1 / 30);
  for (const buff of Object.keys(FOOD_BUFF_PREFABS) as FoodBuffId[]) {
    if (buff !== 'buff_electricattack') {
      say.mockClear();
      AddDebuff(inst, buff, buff);
      Update(1 / 30);
      RemoveDebuff(inst, buff);
      Update(1 / 30);
      expect(say, buff).toHaveBeenCalledTimes(buff === 'buff_sleepimmunity' ? 0 : 2);
    }
  }
  inst.remove();
});
