import { worldMap } from '../../../tests/fixtures/worldMap';
import { mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { prefabWorldMap } from '../../../tests/fixtures/prefabWorldMapFixture';
import { createBufferedAction } from '../../stategraphs/src/actionfns';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HandSlot, equipmentSlotAddress } from '../../inventory/src';
import { INVENTORY_ITEM_SPECS } from '../../../src/inventoryItems';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';

/** The caster: a player inst at the origin. */
const doer = testPlayer();

function setup(remainingUses: number, ocean: (point: THREE.Vector3) => boolean) {
  const slot = equipmentSlotAddress('hand');
  const inventory = testInventoryStore([{ address: slot, slot: new HandSlot() }], INVENTORY_ITEM_SPECS);
  const spawnWaterspout = vi.fn();
  inventory.replaceState(
    { bufferedBuilds: [], slots: [{ address: slot, item: { itemId: 'trident', count: 1, remainingUses } }] },
    {},
  );
  const entity = inventory.getEntity(slot)!;
  mockWorldFx({ spawn: (_prefab, point) => spawnWaterspout(point) });
  entity.BindWorld({ map: prefabWorldMap() });
  worldMap({ IsOceanAtPoint: (x, y, z) => ocean(new THREE.Vector3(x, y, z)) });
  return { inventory, slot, entity, spellcaster: entity.components.spellcaster!, spawnWaterspout };
}

describe('trident water spell', () => {
  it('casts only on water, raising four waterspouts and spending 4 of 200 uses', async () => {
    const { inventory, entity, spellcaster, spawnWaterspout } = setup(200, point => point.x > 0);
    expect(entity.hasTag('castonpointwater')).toBe(true);
    expect(entity.hasTag('castonpoint')).toBe(false);
    const land = new THREE.Vector3(-30, 0, 0),
      water = new THREE.Vector3(60, 0, 0);
    expect(spellcaster.CanCast(doer, undefined, land)).toBe(false);
    expect(createBufferedAction('CASTSPELL', { doer, invobject: entity, pos: water }).do()).toBe(true);
    expect(spawnWaterspout).toHaveBeenCalledTimes(4);
    for (const [point] of spawnWaterspout.mock.calls) {
      expect(point.distanceTo(water)).toBeCloseTo(2.75 * 0.65 * 3, 5);
    }
    expect(entity.components.finiteuses.remaining).toBe(196);
    inventory.dispose();
  });

  it('skips spokes that are not on water and breaks on the last use, reporting toolbroke before removal', () => {
    const { inventory, slot, entity, spellcaster, spawnWaterspout } = setup(4, point => point.z < 0);
    const toolbroke = vi.fn((_data: unknown) => expect(inventory.getEntity(slot)).toBe(entity));
    // The player inst holding the trident hears toolbroke.
    testPlayer({ inventory }).ListenForEvent('toolbroke', (_inst, data) => toolbroke(data));
    spellcaster.CastSpell(undefined, new THREE.Vector3(0, 0, -1), doer);
    expect(spawnWaterspout.mock.calls.length).toBeLessThan(4);
    expect(spawnWaterspout.mock.calls.length).toBeGreaterThan(0);
    expect(toolbroke).toHaveBeenCalledWith({ tool: entity });
    expect(inventory.getEntity(slot)).toBeNull();
    inventory.dispose();
  });
});
