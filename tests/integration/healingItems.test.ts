import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { collectInventoryActions, collectUseItemActions } from '../../packages/stategraphs/src/componentactions';
import { Health } from '../../packages/componets/src/health';
import { addComponent } from '../../packages/prefab/src/components';
import { HEALING_MED, HEALING_MEDSMALL } from '../../packages/componets/src/healer';
import { GameTimeScheduler } from '../../packages/componets/src/gameTimeScheduler';
import {
  HEALINGSALVE_ACID_ID,
  HEALINGSALVE_FUMAROLE_ID,
  HEALINGSALVE_ID,
} from '../../packages/prefab/src/healingsalve';
import { HEALINGSALVE_ACIDBUFF_ID, HEALINGSALVE_FUMAROLEBUFF_ID } from '../../packages/prefab/src/healingsalve_buffs';
import { BANDAGE_BUTTERFLYWINGS_ID } from '../../packages/prefab/src/bandage_butterflywings';
import { TILLWEEDSALVE_ID } from '../../packages/prefab/src/tillweedsalve';
import { TILLWEEDSALVE_BUFF_ID } from '../../packages/prefab/src/tillweedsalve_buff';
import { AddDebuff, GetDebuff, HasDebuff } from '../../packages/prefab/src/debuffs';
import { createPlayerStats, type PlayerStatsSave } from '../../packages/prefab/src/player_common';
import { executeDebugCommand } from '../../src/debugCommands';
import { INVENTORY_ITEM_SPECS } from '../../src/inventoryItems';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createInventoryStore } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';
import { testEnts } from '../fixtures/entsFixture';
import { SpriteState } from '@dontstarve-web/display';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { createTestArea } from '../fixtures/tileMapFixture';

const position = new THREE.Vector3(3, 0, -6);

async function setup() {
  const unbind = BindTileMapSize(1000);
  const player = new THREE.Group();
  player.position.copy(position);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const inventory = createPickupInventory();
  const world = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    '/dst/data/databundles/images.zip',
    inventory,
    '/dst/data/anim',
    player,
    {},
    { tickingarea: area.query },
  );
  const registry = new EntityRegistry();
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    world.registration(
      () => position,
      prefab => `spawn:${prefab}`,
    ),
  );
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  return {
    world,
    inventory,
    registry,
    area,
    fetch,
    dispose() {
      registry.dispose();
      inventory.dispose();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const ITEMS = [
  [HEALINGSALVE_ID, 'spider_gland_salve.zip', HEALING_MED],
  [BANDAGE_BUTTERFLYWINGS_ID, 'bandage_butterfly.zip', HEALING_MEDSMALL * 3],
  [TILLWEEDSALVE_ID, 'tillweedsalve.zip', 10],
  [HEALINGSALVE_ACID_ID, 'healingsalve_acid.zip', HEALING_MED],
  [HEALINGSALVE_FUMAROLE_ID, 'healingsalve_fumarole.zip', HEALING_MED],
] as const;

it('spawns, gives, heals with and saves the spider gland salve, flapping bandage and tillweed salve', async () => {
  const scene = await setup();
  const doer = testPlayer({ inventory: scene.inventory });
  const pig = testPlayer({ prefab: 'pigman' });
  pig.removeTag('player');
  const health = addComponent(pig, 'health', Health, 250);
  // Its tasks run on a world scheduler, as a spawned creature's do: the tillweed salve buff ticks on it.
  const pigScheduler = new GameTimeScheduler();
  pig.BindWorld({ scheduler: pigScheduler });
  const sanity = { DoDelta: vi.fn() };
  Reflect.set(pig.components, 'sanity', sanity);
  try {
    for (const [id, archive, amount] of ITEMS) {
      expect(
        await executeDebugCommand(`c_spawn("${id}"); c_give("${id}", 2)`, scene.inventory, prefab =>
          scene.registry.spawn(prefab),
        ),
      ).toMatchObject({ ok: true });
      const ground = scene.world.entities.get(`spawn:${id}`)!;
      await vi.waitFor(() => expect(ground.sprite.loaded).toBe(true));
      expect(scene.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${archive}`);
      expect([ground.components.healer?.health, ground.components.hauntable !== undefined]).toEqual([amount, true]);
      expect(INVENTORY_ITEM_SPECS[id]?.maxStack).toBe(40);

      const item = scene.inventory.FindItem(entity => entity.prefab === id)!;
      expect(collectUseItemActions(item, doer, pig, false)).toContain('HEAL');
      health.SetCurrentHealth(100);
      expect(createBufferedAction('HEAL', { doer, target: pig, invobject: item }).do()).toBe(true);
      expect([health.currenthealth, item.components.stackable?.stacksize]).toEqual([100 + amount, 1]);
    }
    // bandage_butterflywings OnHealFn: only Walter\x27s first aid skill restores sanity; no doer has a skill tree.
    expect(sanity.DoDelta).not.toHaveBeenCalled();
    expect(scene.inventory.FindItem(entity => entity.prefab === TILLWEEDSALVE_ID)!.hasTag('show_spoilage')).toBe(true);

    let json = '';
    const before = scene.registry.exportRecords();
    expect(
      (
        await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: before,
              inventory: scene.inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: { position: [position.x, 0, position.z], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    for (const [id] of ITEMS) {
      expect(saved.world.entities[id]).toEqual(before[id]);
      scene.world.entities.get(`spawn:${id}`)!.remove();
    }
    scene.world.restoreEntities(saved.world.entities);
    for (const [id, , amount] of ITEMS) {
      const reloaded = scene.world.entities.get(`spawn:${id}`)!;
      expect([reloaded.position, reloaded.components.healer?.health]).toEqual([position, amount]);
    }
  } finally {
    pig.remove();
    pigScheduler.dispose();
    doer.remove();
    scene.dispose();
  }
}, 60_000);

/** A player inst with its stats (health, hunger, sanity, debuffable) on its own scheduler. */
function statsPlayer(scheduler: GameTimeScheduler, saved?: PlayerStatsSave) {
  // Tracked in a world of its own: sanity searches TheSim for auras.
  const inst = testEnts().track(new PrefabInstance('wilson', new SpriteState({ name: '' })));
  inst.BindWorld({ scheduler });
  const doer = testPlayer({ entity: inst, inventory: createInventoryStore([]) });
  const stats = createPlayerStats(inst, saved, scheduler);
  return { inst, doer, stats };
}

it('heals 10 at once and 1 every 3 seconds for a minute with tillweed salve, extends, and stops on death', () => {
  const scheduler = new GameTimeScheduler();
  const { inst, doer, stats } = statsPlayer(scheduler);
  const inventory = doer.components.inventory;
  try {
    stats.health.SetCurrentHealth(50);
    inventory.add(TILLWEEDSALVE_ID, 3);
    const salve = inventory.getEntity(inventorySlotAddress(0))!;
    expect(createBufferedAction('HEAL', { doer, invobject: salve }).do()).toBe(true);
    expect(stats.health.currenthealth).toBe(60);
    const buff = GetDebuff(inst, TILLWEEDSALVE_BUFF_ID)!;
    expect([buff.prefab, buff.persists, buff.hasTag('CLASSIFIED'), buff.entityParent]).toEqual([
      TILLWEEDSALVE_BUFF_ID,
      false,
      true,
      inst,
    ]);

    scheduler.advance(2.9);
    expect(stats.health.currenthealth).toBe(60);
    scheduler.advance(0.2);
    expect(stats.health.currenthealth).toBe(61);
    // 60 s and a frame: 20 ticks in all, then regenover removes the buff.
    scheduler.advance(57);
    expect(stats.health.currenthealth).toBe(80);
    scheduler.advance(1);
    expect([HasDebuff(inst, TILLWEEDSALVE_BUFF_ID), buff.isRemoved]).toEqual([false, true]);
    scheduler.advance(10);
    expect(stats.health.currenthealth).toBe(80);

    // A second salve while the buff runs extends it: the same buff restarts its minute.
    expect(createBufferedAction('HEAL', { doer, invobject: salve }).do()).toBe(true);
    const second = GetDebuff(inst, TILLWEEDSALVE_BUFF_ID)!;
    scheduler.advance(30);
    expect(createBufferedAction('HEAL', { doer, invobject: salve }).do()).toBe(true);
    expect(GetDebuff(inst, TILLWEEDSALVE_BUFF_ID)).toBe(second);
    scheduler.advance(45);
    expect(HasDebuff(inst, TILLWEEDSALVE_BUFF_ID)).toBe(true);

    // Death stops it.
    stats.health.DoDelta(-stats.health.currenthealth);
    expect(HasDebuff(inst, TILLWEEDSALVE_BUFF_ID)).toBe(false);
  } finally {
    inst.remove();
    scheduler.dispose();
  }
});

it('keeps a running tillweed salve buff through a save of the player', () => {
  const scheduler = new GameTimeScheduler();
  const first = statsPlayer(scheduler);
  try {
    first.stats.health.SetCurrentHealth(50);
    expect(AddDebuff(first.inst, TILLWEEDSALVE_BUFF_ID, TILLWEEDSALVE_BUFF_ID)).toBe(true);
    scheduler.advance(30);
    expect(first.stats.health.currenthealth).toBe(60);
    const stats = {
      health: first.stats.health.currenthealth,
      hunger: first.stats.hunger.current,
      sanity: first.stats.sanity.current,
      debuffable: first.inst.components.debuffable!.OnSave(),
    };
    const json = serializeSave(
      deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
      {
        entities: {},
        inventory: first.doer.components.inventory.exportSaved(),
        elapsedSeconds: 0,
        playerTransform: { position: [0, 0, 0], rotationY: 0 },
        playerStats: stats,
      },
      SAVE_CATALOG,
    );
    const saved = deserializeSave(json, SAVE_CATALOG).players.local.stats!;
    expect(Object.keys(saved.debuffable!.debuffs)).toEqual([TILLWEEDSALVE_BUFF_ID]);
    first.inst.remove();

    // The loaded buff resumes with the half minute it had left: 10 more ticks.
    const second = statsPlayer(scheduler, saved);
    try {
      expect(HasDebuff(second.inst, TILLWEEDSALVE_BUFF_ID)).toBe(true);
      scheduler.advance(31);
      expect([second.stats.health.currenthealth, HasDebuff(second.inst, TILLWEEDSALVE_BUFF_ID)]).toEqual([70, false]);
    } finally {
      second.inst.remove();
    }
  } finally {
    scheduler.dispose();
  }
});

it('gives acid rain immunity and fire immunity for half a day with the acid and fumarole salves, even unhealable', () => {
  const scheduler = new GameTimeScheduler();
  const { inst, doer, stats } = statsPlayer(scheduler);
  const say = vi.fn();
  Reflect.set(inst.components, 'talker', { Say: say });
  const inventory = doer.components.inventory;
  const fire = stats.health.externalfiredamagemultipliers;
  try {
    inventory.add(HEALINGSALVE_ACID_ID, 2);
    inventory.add(HEALINGSALVE_FUMAROLE_ID, 3);
    inventory.add(HEALINGSALVE_ID, 1);
    const acid = inventory.FindItem(entity => entity.prefab === HEALINGSALVE_ACID_ID)!;
    const fumarole = inventory.FindItem(entity => entity.prefab === HEALINGSALVE_FUMAROLE_ID)!;
    const plain = inventory.FindItem(entity => entity.prefab === HEALINGSALVE_ID)!;
    stats.health.SetCurrentHealth(50);

    expect(createBufferedAction('HEAL', { doer, invobject: acid }).do()).toBe(true);
    expect([stats.health.currenthealth, inst.hasTag('acidrainimmune')]).toEqual([70, true]);
    expect(createBufferedAction('HEAL', { doer, invobject: fumarole }).do()).toBe(true);
    expect([stats.health.currenthealth, fire.Get()]).toEqual([90, 0]);
    const fireBuff = GetDebuff(inst, HEALINGSALVE_FUMAROLEBUFF_ID)!;
    expect([fireBuff.persists, fireBuff.hasTag('CLASSIFIED'), fireBuff.entityParent]).toEqual([false, true, inst]);

    // A second fumarole salve at 100 s restarts the buff: both use HEALINGSALVE_ACIDBUFF_DURATION (240 s).
    scheduler.advance(100);
    expect(createBufferedAction('HEAL', { doer, invobject: fumarole }).do()).toBe(true);
    expect(GetDebuff(inst, HEALINGSALVE_FUMAROLEBUFF_ID)).toBe(fireBuff);
    scheduler.advance(140.5);
    expect([HasDebuff(inst, HEALINGSALVE_ACIDBUFF_ID), inst.hasTag('acidrainimmune')]).toEqual([false, false]);
    expect(say).toHaveBeenCalledExactlyOnceWith('是时候再抹点驱酸剂了。');
    expect(fire.Get()).toBe(0);
    scheduler.advance(100);
    expect([HasDebuff(inst, HEALINGSALVE_FUMAROLEBUFF_ID), fireBuff.isRemoved, fire.Get()]).toEqual([false, true, 1]);
    expect(say).toHaveBeenLastCalledWith('也许该重新抹点避火膏了。');

    // healerbuffs: a target that cannot heal is still offered HEAL for the buff, and gains no health.
    stats.health.canheal = false;
    expect(collectInventoryActions(fumarole, doer, false)).toContain('HEAL');
    expect(collectInventoryActions(plain, doer, false)).not.toContain('HEAL');
    const before = stats.health.currenthealth;
    expect(createBufferedAction('HEAL', { doer, invobject: fumarole }).do()).toBe(true);
    expect([stats.health.currenthealth, HasDebuff(inst, HEALINGSALVE_FUMAROLEBUFF_ID)]).toEqual([before, true]);

    // Death stops it without the announcement.
    say.mockClear();
    stats.health.canheal = true;
    stats.health.DoDelta(-stats.health.currenthealth);
    expect([HasDebuff(inst, HEALINGSALVE_FUMAROLEBUFF_ID), fire.Get()]).toEqual([false, 1]);
    expect(say).not.toHaveBeenCalled();
  } finally {
    inst.remove();
    scheduler.dispose();
  }
});

it('keeps the time left on a salve buff through a save of the player', () => {
  const scheduler = new GameTimeScheduler();
  const first = statsPlayer(scheduler);
  try {
    expect(AddDebuff(first.inst, HEALINGSALVE_ACIDBUFF_ID, HEALINGSALVE_ACIDBUFF_ID)).toBe(true);
    scheduler.advance(200);
    const json = serializeSave(
      deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
      {
        entities: {},
        inventory: first.doer.components.inventory.exportSaved(),
        elapsedSeconds: 0,
        playerTransform: { position: [0, 0, 0], rotationY: 0 },
        playerStats: {
          health: first.stats.health.currenthealth,
          hunger: first.stats.hunger.current,
          sanity: first.stats.sanity.current,
          debuffable: first.inst.components.debuffable!.OnSave(),
        },
      },
      SAVE_CATALOG,
    );
    const saved = deserializeSave(json, SAVE_CATALOG).players.local.stats!;
    expect(saved.debuffable!.debuffs[HEALINGSALVE_ACIDBUFF_ID]!.components).toEqual({ remaining: 40 });
    first.inst.remove();

    const second = statsPlayer(scheduler, saved);
    try {
      expect(second.inst.hasTag('acidrainimmune')).toBe(true);
      scheduler.advance(39.9);
      expect(HasDebuff(second.inst, HEALINGSALVE_ACIDBUFF_ID)).toBe(true);
      scheduler.advance(0.2);
      expect([HasDebuff(second.inst, HEALINGSALVE_ACIDBUFF_ID), second.inst.hasTag('acidrainimmune')]).toEqual([
        false,
        false,
      ]);
    } finally {
      second.inst.remove();
    }
  } finally {
    scheduler.dispose();
  }
});
