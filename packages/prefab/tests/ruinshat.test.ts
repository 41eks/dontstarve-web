import { afterEach, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { SpriteState } from '@dontstarve-web/display';
import { inventorySlotAddress } from '../../inventory/src';
import { Sanity } from '../../componets/src/sanity';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { wilsonPlayer } from '../../../tests/fixtures/wilsonPlayer';
import { createPerishWorld } from '../../../tests/fixtures/perishWorldFixture';
import { addComponent } from '../src/components';
import { createEquipmentViews } from '../src/equipmentVisual';
import { GroundItemAssets } from '../src/groundItems';
import { HatEquipmentAssets } from '../src/hats';
import { TILE_SIZE } from '../src/tile';
import { RUINSHAT_CONFIG } from '../src/generated/ruinshat.schema';
import { RUINSHAT_ID, type RuinsHatEntity } from '../src/ruinshat';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A minimal "attacked" event; `redirected` marks a hit another damage target absorbed. */
const attacked = (redirected?: object) => ({
  attacker: undefined as never,
  damage: 0,
  ...(redirected ? { redirected: redirected as never } : {}),
});

/** A ruins hat in a player's inventory, equipped on a wearer whose presentation the ruins fx can attach to. */
function wornRuinsHat() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const relative = url.replace('/dst/data/anim/', '');
      return new Response(await readFile(new URL(`../../../public/dst/data/anim/${relative}`, import.meta.url)));
    }),
  );
  const inventory = createPickupInventory(),
    world = createPerishWorld();
  inventory.entities.bindPerishWorld(world);
  const player = wilsonPlayer();
  player.BindScheduler(world.scheduler);
  const owner = testPlayer({ model: player.transform.model, inventory });
  const sanity = addComponent(owner, 'sanity', Sanity, 200);
  sanity.SetCurrent(200);
  const sprite = new SpriteState({ name: 'idle' }),
    assets = new GroundItemAssets();
  owner.OpenEquipmentView = createEquipmentViews(owner, {
    sprite: { sprite, art: assets },
    assets,
    hats: new HatEquipmentAssets('/dst/data/anim'),
    lightParent: player,
  });
  inventory.add(RUINSHAT_ID, 1);
  const entity = inventory.getEntity(inventorySlotAddress(0))! as RuinsHatEntity;
  expect(inventory.EquipFromInventory(entity)).toBe(true);
  const armor = entity.components.armor!;
  const forcefieldLights = () =>
    [...player.light.slots.value.keys()].filter(key => key.startsWith('ruinshat-forcefield:'));
  return { inventory, world, entity, armor, sanity, owner, player, forcefieldLights };
}

it('configures the ruins hat armor, shadow level, tags and hauntable', () => {
  const hat = wornRuinsHat();
  try {
    for (const tag of ['hat', 'open_top_hat', 'metal', 'hardarmor', 'shadowlevel']) {
      expect(hat.entity.hasTag(tag)).toBe(true);
    }
    expect(hat.armor.maxcondition).toBe(RUINSHAT_CONFIG.armor.condition);
    expect(hat.armor.GetAbsorption()).toBe(RUINSHAT_CONFIG.armor.absorption);
    expect(hat.entity.components.shadowlevel!.GetCurrentLevel()).toBe(RUINSHAT_CONFIG.shadowLevel);
    expect(hat.entity.components.hauntable).toBeDefined();
  } finally {
    hat.inventory.dispose();
  }
});

it('procs a forcefield that absorbs damage, drains sanity and ends after its duration', () => {
  const hat = wornRuinsHat();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    // The wearer's attacked event reaches the hat's listener.
    hat.owner.PushEvent('attacked', attacked());
    expect(hat.entity.hasTag('forcefield')).toBe(true);
    expect(hat.armor.GetAbsorption()).toBe(RUINSHAT_CONFIG.proc.absorption);
    expect(hat.forcefieldLights()).toHaveLength(1);
    // The light opens to its maximum radius over MAX_LIGHT_FRAME frames.
    hat.world.advance(0.2);
    expect(hat.player.light.slots.value.get(hat.forcefieldLights()[0])!.value?.radius).toBeCloseTo(
      RUINSHAT_CONFIG.forcefield.light.maxRadius * (TILE_SIZE / 4),
    );
    // Armor damage while the forcefield is up costs 5% of it in sanity.
    hat.armor.TakeDamage(10);
    expect(hat.sanity.current).toBeCloseTo(200 - 10 * RUINSHAT_CONFIG.proc.sanityPerDamage);
    // ruinshat_unproc at the duration restores the armor and the sanity cost.
    hat.world.advance(RUINSHAT_CONFIG.proc.duration);
    expect(hat.entity.hasTag('forcefield')).toBe(false);
    expect(hat.armor.GetAbsorption()).toBe(RUINSHAT_CONFIG.armor.absorption);
    expect(hat.armor.ontakedamage).toBeUndefined();
    hat.armor.TakeDamage(10);
    expect(hat.sanity.current).toBeCloseTo(200 - 10 * RUINSHAT_CONFIG.proc.sanityPerDamage);
    // After the cooldown another attack can proc it again.
    hat.world.advance(RUINSHAT_CONFIG.proc.cooldown);
    hat.owner.PushEvent('attacked', attacked());
    expect(hat.entity.hasTag('forcefield')).toBe(true);
  } finally {
    hat.inventory.dispose();
  }
});

it('ignores redirected attacks and attacks during the cooldown, and unequipping ends the forcefield', () => {
  const hat = wornRuinsHat();
  try {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    hat.owner.PushEvent('attacked', attacked({}));
    expect(hat.entity.hasTag('forcefield')).toBe(false);
    hat.owner.PushEvent('attacked', attacked());
    expect(hat.entity.hasTag('forcefield')).toBe(true);
    // The forcefield is still running: a second attack does not start another.
    const lights = hat.forcefieldLights();
    hat.owner.PushEvent('attacked', attacked());
    expect(hat.forcefieldLights()).toEqual(lights);
    // Unequipping runs ondetach: unproc restores the armor and releases the wearer's listeners.
    hat.inventory.Unequip('head');
    expect(hat.entity.hasTag('forcefield')).toBe(false);
    expect(hat.armor.GetAbsorption()).toBe(RUINSHAT_CONFIG.armor.absorption);
    // The closing fx is removed after its delay, taking its light slot with it.
    hat.world.advance(RUINSHAT_CONFIG.forcefield.removeDelay);
    expect([...(hat.player.children ?? [])].some(child => child.prefab === 'forcefieldfx')).toBe(false);
    expect(hat.forcefieldLights()).toEqual([]);
    random.mockReturnValue(0);
    hat.owner.PushEvent('attacked', attacked());
    expect(hat.entity.hasTag('forcefield')).toBe(false);
  } finally {
    hat.inventory.dispose();
  }
});

it('kills its forcefield when the hat is removed', () => {
  const hat = wornRuinsHat();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    hat.owner.PushEvent('attacked', attacked());
    expect(hat.forcefieldLights()).toHaveLength(1);
    hat.entity.remove();
    hat.world.advance(RUINSHAT_CONFIG.forcefield.removeDelay);
    expect(hat.forcefieldLights()).toEqual([]);
  } finally {
    hat.inventory.dispose();
  }
});

it('keeps its armor condition when equipped again', () => {
  const hat = wornRuinsHat();
  try {
    hat.armor.TakeDamage(100);
    const condition = RUINSHAT_CONFIG.armor.condition - 100;
    expect(hat.inventory.Unequip('head')).toBe(hat.entity);
    expect(hat.inventory.Equip(hat.entity)).toBe(true);
    expect(hat.armor.condition.value).toBe(condition);
  } finally {
    hat.inventory.dispose();
  }
});
