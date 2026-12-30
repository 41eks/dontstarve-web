import { afterEach, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { inventorySlotAddress, type ItemEntity } from '../../inventory/src';
import { Fueled } from '../../componets/src/fueled';
import {
  NIGHTVISION_COLOURCUBES,
  GHOSTVISION_COLOURCUBES,
  PlayerVision,
  type PlayerVisionInst,
} from '../../componets/src/playervision';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { createPerishWorld } from '../../../tests/fixtures/perishWorldFixture';
import { addComponent } from '../src/components';
import { SoundEmitter } from '../src/soundEmitter';
import { MOLEHAT_CONFIG } from '../src/generated/molehat.schema';
import { MOLEHAT_ID } from '../src/molehat';

afterEach(() => {
  vi.restoreAllMocks();
});

interface Operation {
  readonly kind: string;
  readonly name: string;
  readonly target: string;
  readonly entity: number;
  readonly args: readonly unknown[];
}
interface Recording {
  readonly scenario: { readonly name: string };
  readonly operations: readonly Operation[];
}
const lua: { readonly recordings: readonly Recording[] } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/molehat.json', import.meta.url), 'utf8'),
);

/** The fuel, sound and removal calls of a recording, in order: what equipping, unequipping and perishing do. */
// The prototype's own methods, which each test's spies call through.
const { dispose: fueledDispose, StartConsuming, StopConsuming } = Fueled.prototype;
const FUELED_CALLS = { StartConsuming, StopConsuming };

const COMPARED = new Set(['StartConsuming', 'StopConsuming', 'PlaySound', 'Remove']);
function luaSequence(name: string): string[] {
  const recording = lua.recordings.find(r => r.scenario.name === name);
  if (!recording) {
    throw new Error(`No ${name} recording`);
  }
  return recording.operations
    .filter(o => o.kind === 'call' && COMPARED.has(o.name))
    .map(o => (o.name === 'PlaySound' ? `PlaySound ${String(o.args[0])}` : o.name));
}

/** A mole hat in a player's inventory; the player has playervision and a SoundEmitter, as player_common's fn. */
function moleHat(skinId?: string) {
  const inventory = createPickupInventory(),
    world = createPerishWorld();
  inventory.entities.bindPerishWorld(world);
  const owner = testPlayer({ inventory });
  owner.AddSoundEmitter();
  const vision = addComponent(owner as PlayerVisionInst, 'playervision', PlayerVision);
  const events: [string, unknown][] = [];
  for (const name of ['nightvision', 'ccoverrides', 'ccphasefn'] as const) {
    owner.ListenForEvent(name, (_inst, data) => events.push([name, data]));
  }
  const sequence: string[] = [];
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(((path: string) => {
    sequence.push(`PlaySound ${path}`);
  }) as never);
  // Fueled.dispose stops its task as the component's own teardown on removal, which Lua has no call for.
  let disposing = false;
  vi.spyOn(Fueled.prototype, 'dispose').mockImplementation(function (this: Fueled) {
    disposing = true;
    try {
      fueledDispose.call(this);
    } finally {
      disposing = false;
    }
  });
  for (const name of ['StartConsuming', 'StopConsuming'] as const) {
    const original = FUELED_CALLS[name];
    vi.spyOn(Fueled.prototype, name).mockImplementation(function (this: Fueled) {
      if (!disposing) {
        sequence.push(name);
      }
      original.call(this);
    });
  }
  inventory.add(MOLEHAT_ID, 1, skinId);
  const entity: ItemEntity = inventory.getEntity(inventorySlotAddress(0))!;
  const remove = entity.remove.bind(entity);
  vi.spyOn(entity, 'remove').mockImplementation(() => {
    sequence.push('Remove');
    return remove();
  });
  // playervision's OnInit runs on the next frame.
  world.advance(1 / 30);
  return { inventory, world, owner, vision, events, entity, sequence };
}

it.each([
  ['master', undefined],
  ['master-skinned', 'molehat_goggles'],
  ['master-skinned-tail', 'molehat_tail'],
])('equips and unequips as the Lua %s recording does', (name, skinId) => {
  const hat = moleHat(skinId);
  try {
    expect(hat.inventory.EquipFromInventory(hat.entity)).toBe(true);
    hat.inventory.Unequip('head');
    expect(hat.sequence).toEqual(luaSequence(name));
  } finally {
    hat.inventory.dispose();
  }
});

it('perishes as the Lua master-perish recordings do, worn and in the inventory', () => {
  const worn = moleHat();
  try {
    expect(worn.inventory.EquipFromInventory(worn.entity)).toBe(true);
    worn.entity.components.fueled!.MakeEmpty();
    // Removing the worn inst unequips it, which turns the goggles off a second time, as inventory:RemoveItem does.
    expect(worn.sequence).toEqual(luaSequence('master-perish'));
    expect(worn.entity.isRemoved).toBe(true);
    expect(worn.inventory.GetEquippedItem('head')).toBeNull();
    expect(worn.vision.HasNightVision()).toBe(false);
  } finally {
    worn.inventory.dispose();
  }
  const pocketed = moleHat();
  try {
    pocketed.entity.components.fueled!.MakeEmpty();
    expect(pocketed.sequence).toEqual(luaSequence('master-perish-unequipped'));
    expect(pocketed.entity.isRemoved).toBe(true);
  } finally {
    pocketed.inventory.dispose();
  }
});

it('configures the tags and the WORMLIGHT fuel, which runs only while the hat is worn', () => {
  const hat = moleHat();
  try {
    for (const tag of MOLEHAT_CONFIG.tags) {
      expect(hat.entity.hasTag(tag)).toBe(true);
    }
    const fueled = hat.entity.components.fueled!;
    expect(fueled.fueltype).toBe(MOLEHAT_CONFIG.fueled.fuelType);
    expect(fueled.maxfuel).toBe(MOLEHAT_CONFIG.fueled.maxFuel);
    expect(fueled.accepting).toBe(true);
    expect(hat.entity.components.hauntable).toBeDefined();
    hat.world.advance(60);
    expect(fueled.currentfuel).toBe(MOLEHAT_CONFIG.fueled.maxFuel);
    expect(hat.inventory.EquipFromInventory(hat.entity)).toBe(true);
    hat.world.advance(60);
    expect(fueled.currentfuel).toBeCloseTo(MOLEHAT_CONFIG.fueled.maxFuel - 60, 0);
    hat.inventory.Unequip('head');
    const left = fueled.currentfuel;
    hat.world.advance(60);
    expect(fueled.currentfuel).toBe(left);
    // Worn to the end, the hat perishes and the night vision goes with it. Unequip took it out of the inventory.
    expect(hat.inventory.Equip(hat.entity)).toBe(true);
    expect(hat.vision.HasNightVision()).toBe(true);
    hat.world.advance(left + 1);
    expect(hat.entity.isRemoved).toBe(true);
    expect(hat.vision.HasNightVision()).toBe(false);
    expect(hat.vision.GetCCTable()).toBeUndefined();
  } finally {
    hat.inventory.dispose();
  }
});

it('gives the wearer night vision and its colour cubes, which ghost vision overrides', () => {
  const hat = moleHat();
  try {
    expect(hat.vision.HasNightVision()).toBe(false);
    expect(hat.vision.GetCCTable()).toBeUndefined();
    expect(hat.inventory.EquipFromInventory(hat.entity)).toBe(true);
    // OnEquipChanged: UpdateCCTable pushes the table and its phase fn, then "nightvision".
    expect(hat.events).toEqual([
      ['ccoverrides', NIGHTVISION_COLOURCUBES],
      ['ccphasefn', { blendtime: 0.25, events: [] }],
      ['nightvision', true],
    ]);
    expect(hat.vision.nightvisionView.value).toBe(true);
    expect(hat.vision.cctable.value).toBe(NIGHTVISION_COLOURCUBES);
    // GHOSTVISION_COLOURCUBES comes first in UpdateCCTable; the night vision stays.
    hat.vision.SetGhostVision(true);
    expect(hat.vision.GetCCTable()).toBe(GHOSTVISION_COLOURCUBES);
    expect(hat.vision.GetCCPhaseFn()).toBeUndefined();
    hat.vision.SetGhostVision(false);
    expect(hat.vision.GetCCTable()).toBe(NIGHTVISION_COLOURCUBES);
    hat.events.length = 0;
    hat.inventory.Unequip('head');
    expect(hat.events).toEqual([
      ['ccoverrides', undefined],
      ['ccphasefn', undefined],
      ['nightvision', false],
    ]);
    expect(hat.vision.nightvisionView.value).toBe(false);
  } finally {
    hat.inventory.dispose();
  }
});

it('sees in the dark from the first frame when the hat was worn before playervision initialized', () => {
  const inventory = createPickupInventory();
  const owner = testPlayer({ inventory });
  inventory.add(MOLEHAT_ID, 1);
  expect(inventory.EquipFromInventory(inventory.getEntity(inventorySlotAddress(0))!)).toBe(true);
  const world = createPerishWorld();
  try {
    const vision = addComponent(owner as PlayerVisionInst, 'playervision', PlayerVision);
    expect(vision.HasNightVision()).toBe(false);
    // OnInit: DoTaskInTime(0) reads the equipped tags once.
    world.advance(1 / 30);
    expect(vision.HasNightVision()).toBe(true);
    expect(vision.GetCCTable()).toBe(NIGHTVISION_COLOURCUBES);
  } finally {
    inventory.dispose();
  }
});
