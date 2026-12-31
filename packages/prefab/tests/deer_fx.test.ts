import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { PrefabDisplayGroup } from '../../display/src';
import { Freezable } from '../../componets/src/freezable';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { Grogginess } from '../../componets/src/grogginess';
import { Health } from '../../componets/src/health';
import { LocoMotor } from '../../componets/src/locomotor';
import { Temperature } from '../../componets/src/temperature';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { prefabManager } from '../../../tests/fixtures/prefabManagerFixture';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { addComponent } from '../src/components';
import { deerFxPrefabs, type DeerFxId, type DeerFxInstance } from '../src/deer_fx';
import type { PrefabInstance } from '../src/prefabInstance';
import { SoundEmitter } from '../src/soundEmitter';
import { TheSim } from '../src/TheSim';

let manager: ReturnType<typeof setup>;
function setup() {
  return prefabManager(new PrefabDisplayGroup(new THREE.Scene()), '/dst/data/anim', {}, deerFxPrefabs);
}
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  manager = setup();
});
afterEach(() => {
  manager.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const at = (x: number, z = 0) => new THREE.Vector3(dstUnitsToWorld(x), 0, dstUnitsToWorld(z));
const spawn = (prefab: DeerFxId, x = 0) => manager.spawn(prefab, at(x)) as DeerFxInstance;
const ticks = (count: number) => {
  for (let i = 0; i < count; i++) {
    scheduler.advance(1 / 30);
  }
};
const found = (prefab: string) =>
  TheSim.FindEntities(0, 0, 0, dstUnitsToWorld(20), ['FX']).filter(inst => inst.prefab === prefab);

/** Every circle and effect there is. */
const effects = () => TheSim.FindEntities(0, 0, 0, dstUnitsToWorld(20), ['FX']);

/** What the scenes' creatures do not show: a player's speed, fatigue and temperature. */
function victim(x: number) {
  // The player's GetIsWet, which Temperature asks for as it updates.
  const player = Object.assign(testPlayer({ position: at(x) }) as PrefabInstance, { GetIsWet: () => false });
  addComponent(player, 'health', Health, 100);
  addComponent(player, 'locomotor', LocoMotor);
  addComponent(player, 'grogginess', Grogginess);
  const temperature = addComponent(player, 'temperature', Temperature);
  temperature.SetTemperature(20);
  return player.components as Required<Pick<PrefabInstance['components'], 'locomotor' | 'grogginess' | 'temperature'>>;
}

it('the ice circle slows, tires and chills who stands in it, before it freezes anyone', () => {
  const circle = spawn('deer_ice_circle');
  ticks(120);
  const inside = victim(1);
  const outside = victim(5);
  ticks(1);
  expect(inside.locomotor.TempGroundSpeedMultiplier()).toBe(0.4);
  expect(inside.grogginess.grog_amount).toBeCloseTo(0.1);
  expect(inside.temperature.GetCurrent()).toBe(-2);
  expect(outside.locomotor.TempGroundSpeedMultiplier()).toBeUndefined();
  expect(outside.temperature.GetCurrent()).toBe(20);
  expect(found('deer_ice_burst')).toEqual([]);
  circle.KillFX();
  ticks(2);
  expect(inside.locomotor.TempGroundSpeedMultiplier()).toBeUndefined();
});

it('the fire circle heats who stands in it to 72, unless an ice circle does', () => {
  spawn('deer_fire_circle');
  spawn('deer_ice_circle', 3);
  ticks(120);
  const hot = victim(-2);
  const iced = victim(2);
  ticks(1);
  expect(hot.temperature.GetCurrent()).toBe(72);
  expect(iced.temperature.GetCurrent()).toBe(-2);
});

it('leaves alone what resists the circles', () => {
  const player = testPlayer({ position: at(1), tags: ['deergemresistance'] }) as PrefabInstance;
  const locomotor = addComponent(player, 'locomotor', LocoMotor);
  const freezable = addComponent(player, 'freezable', Freezable);
  const circle = spawn('deer_ice_circle');
  ticks(60);
  circle.TriggerFX!();
  ticks(30);
  expect(freezable.IsFrozen()).toBe(false);
  expect(freezable.coldness.value).toBe(0);
  expect(locomotor.TempGroundSpeedMultiplier()).toBeUndefined();
});

it('shows its light and its effects while it lasts, and takes them with it', () => {
  const circle = spawn('deer_ice_circle');
  expect(circle.light.peek() ?? null).toBeNull();
  ticks(30);
  expect(circle.light.peek()).toMatchObject({ intensity: 0.8, radius: dstUnitsToWorld(3) });
  circle.TriggerFX!();
  // A second call spawns nothing more.
  circle.TriggerFX!();
  expect([found('deer_ice_fx').length, found('deer_ice_flakes').length]).toEqual([1, 1]);
  ticks(10);
  expect(found('deer_ice_burst').length).toBeGreaterThan(0);
  circle.KillFX();
  ticks(20);
  expect(circle.light.peek() ?? null).toBeNull();
  ticks(60);
  expect(effects().length).toBe(0);
});

it('takes its effects along when it is removed at once', () => {
  const circle = spawn('deer_ice_circle');
  circle.TriggerFX!();
  circle.remove();
  expect(effects().length).toBe(0);
});

/** The recordings deer_<gem>_charge and deer_<gem>_charge-blast of tools/profile/snapshots/deer_ice_circle.json. */
it.each(['deer_ice_charge', 'deer_fire_charge', 'deer_ice_charge-blast', 'deer_fire_charge-blast'])(
  '%s sounds, plays its clips and goes as the recorded one',
  async name => {
    const { recordings } = JSON.parse(
      await readFile(new URL('../../../tools/profile/snapshots/deer_ice_circle.json', import.meta.url), 'utf8'),
    ) as {
      recordings: { scenario: { name: string }; operations: { target?: string; name: string; args: unknown[] }[] }[];
    };
    const { operations } = recordings.find(({ scenario }) => scenario.name === name)!;
    const of = (target: string, ...names: string[]) =>
      operations.filter(op => op.target === target && names.includes(op.name)).map(op => [op.name, ...op.args]);
    const calls: unknown[][] = [];
    for (const method of ['PlaySound', 'KillSound', 'SetParameter'] as const) {
      vi.spyOn(SoundEmitter.prototype, method).mockImplementation(
        (...args: unknown[]) => void calls.push([method, ...args]),
      );
    }
    const blast = name.endsWith('-blast');
    const charge = spawn(name.replace('-blast', '') as DeerFxId);
    const clip = () => charge.sprite.sprite.value.clip;
    expect(clip()).toMatchObject({ name: 'pre' });
    // Killed on the tick it is made, it does not sound at all.
    if (blast) {
      ticks(1);
    }
    charge.KillFX(blast ? 'blast' : undefined);
    expect(clip()).toMatchObject({ name: of('AnimState', 'PlayAnimation').at(-1)![1] });
    ticks(1);
    expect(calls).toEqual(of('SoundEmitter', 'PlaySound', 'KillSound', 'SetParameter'));
    // The last clip, 0.5 s, and .25.
    ticks(20);
    expect(charge.isValid()).toBe(true);
    ticks(4);
    expect(charge.isValid()).toBe(false);
  },
);

it('c_spawn makes either circle, which no save holds', async () => {
  const registry = new EntityRegistry([], undefined, () => at(3));
  registry.register(PREFAB_DEFINITIONS.deerFx, {
    restore: (prefabId, record) => manager.restore(prefabId, record),
    debugSpawn: (prefabId, position) => manager.spawn(prefabId, position.clone()),
    exportRecords: () => manager.exportRecords(),
    update: () => {},
    dispose: () => {},
  });
  const result = await executeDebugCommand(
    'c_spawn("deer_ice_circle");c_spawn("deer_fire_circle")',
    testInventoryStore([], {}),
    prefab => registry.spawn(prefab),
  );
  expect(result.ok).toBe(true);
  expect(effects().length).toBe(2);
  expect(registry.exportRecords()).toEqual({});
});
