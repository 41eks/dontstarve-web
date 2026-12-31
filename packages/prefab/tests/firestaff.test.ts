import { mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { Burnable } from '../../componets/src/burnable';
import { addComponent } from '../src/components';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { Combat } from '../../componets/src/combat';
import { FIRE_PROJECTILE_ID, staffProjectilePrefabs, type StaffProjectileInstance } from '../src/staff_projectile';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { PrefabDisplayGroup } from '../../display/src';
import { scheduler } from '@dontstarve-web/signals';
import { Update } from '../../prefab/src/update';
import { inventorySlotAddress } from '../../inventory/src';
import { executeDebugCommand } from '../../../src/debugCommands';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop: vi.fn(), isPlaying: () => true })),
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const inventory = createInventoryStore([{ slot_index: 0, id: 'firestaff', num: 1 }]),
    scene = new THREE.Scene();
  const fx = { spawn: vi.fn(), shatter: vi.fn() };
  mockWorldFx(fx);
  const displays = new PrefabDisplayGroup(scene);
  const projectiles = new PrefabEntityManager<string, PrefabInstance>(
    displays,
    '/dst/data/anim',
    {},
    staffProjectilePrefabs(),
  );
  const staff = inventory.getEntity(inventorySlotAddress(0))!;
  const sanity = vi.fn();
  // The player holds the staff in its hand, where combat:GetWeapon and projectile:Hit's inventoryitem.owner find it.
  const attacker = testPlayer({ inventory });
  attacker.components.sanity = { DoDelta: sanity } as never;
  const combat = addComponent(attacker, 'combat', Combat);
  combat.SetRange(2);
  expect(inventory.EquipFromInventory(staff)).toBe(true);
  staff.BindWorld({});
  const tags = new Set<string>();
  const target = {
    isRemoved: false,
    prefab: 'evergreen',
    components: {} as { burnable?: Burnable; combat?: Combat },
    getPosition: () => new THREE.Vector3(12, 0, 0),
    getPhysicsRadius: () => 1,
    hasTag: (tag: string) => tags.has(tag),
    addTag: (tag: string) => {
      tags.add(tag);
    },
    removeTag: (tag: string) => {
      tags.delete(tag);
    },
    PushEvent: vi.fn(),
  };
  target.components.burnable = new Burnable(target as never);
  const fly = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      scheduler.advance(1 / 60);
      Update(1 / 60);
      displays.update(1 / 60);
    }
  };
  return {
    inventory,
    attacker,
    staff,
    combat,
    sanity,
    target,
    projectiles,
    fx,
    fly,
    dispose: () => {
      projectiles.dispose();
      displays.dispose();
      inventory.dispose();
    },
  };
}

it('shoots a burnable from range, lights it on impact, and wears one use and one sanity point per shot', async () => {
  const s = setup();
  try {
    expect(['firestaff', 'rangedweapon', 'rangedlighter'].every(tag => s.staff.hasTag(tag))).toBe(true);
    expect(s.staff.components.weapon!.attackrange).toBeGreaterThan(0);
    expect(s.combat.CanLightTarget(s.target as never, s.staff)).toBe(true);
    s.combat.DoAttack(s.target as never);
    // Nothing happens until the projectile arrives: a transient fire_projectile flies from the attacker.
    expect(s.target.components.burnable!.IsBurning()).toBe(false);
    const [projectile] = s.projectiles.instances(FIRE_PROJECTILE_ID) as Iterable<StaffProjectileInstance>;
    expect([projectile.persists, projectile.hasTag('projectile'), projectile.sprite.sprite.value.clip]).toEqual([
      false,
      true,
      expect.objectContaining({ name: 'fire_spin_loop', loop: true }),
    ]);
    // DelayVisibility(projectiledelay) hides it as it leaves the staff.
    expect(projectile.IsVisible()).toBe(false);
    s.fly(0.1);
    expect(projectile.IsVisible()).toBe(true);
    expect(projectile.position.x).toBeGreaterThan(0);
    s.fly(2);
    expect(projectile.isRemoved).toBe(true);
    expect(s.target.components.burnable!.IsBurning()).toBe(true);
    expect(s.sanity).toHaveBeenCalledWith(-1);
    expect(s.staff.components.finiteuses.remaining).toBe(19);
    expect(s.target.PushEvent).toHaveBeenCalledWith('attacked', expect.objectContaining({ damage: 0 }));
    // A burning target is no longer a light target, and an unlit hit would have left fire_fail_fx.
    expect(s.combat.CanLightTarget(s.target as never, s.staff)).toBe(false);
  } finally {
    s.dispose();
  }
});

it('misses without cost when the target is removed in flight', async () => {
  const s = setup();
  try {
    s.combat.DoAttack(s.target as never);
    s.target.isRemoved = true;
    s.fly(2);
    expect(s.target.components.burnable!.IsBurning()).toBe(false);
    expect(s.staff.components.finiteuses.remaining ?? 20).toBe(20);
    expect(s.sanity).not.toHaveBeenCalled();
    expect([...s.projectiles.instances(FIRE_PROJECTILE_ID)]).toEqual([]);
  } finally {
    s.dispose();
  }
});

it('is available through c_give with its source tags and 20 uses', async () => {
  const inventory = createInventoryStore([]);
  try {
    expect(
      (
        await executeDebugCommand('c_give("firestaff")', inventory, id => {
          throw new Error(`unexpected spawn ${id}`);
        })
      ).ok,
    ).toBe(true);
    const staff = inventory.getEntity(inventorySlotAddress(0))!;
    expect([staff.prefab, staff.hasTag('rangedlighter')]).toEqual(['firestaff', true]);
    staff.components.finiteuses.use();
    expect(staff.components.finiteuses.remaining).toBe(19);
  } finally {
    inventory.dispose();
  }
});

it('removes a projectile still hidden by its launch delay when the attacker changes state', () => {
  const s = setup();
  try {
    s.combat.DoAttack(s.target as never);
    const [projectile] = s.projectiles.instances(FIRE_PROJECTILE_ID) as Iterable<StaffProjectileInstance>;
    s.attacker.PushEvent('newstate', { statename: 'hit' });
    expect(projectile.isRemoved).toBe(true);
  } finally {
    s.dispose();
  }
});
