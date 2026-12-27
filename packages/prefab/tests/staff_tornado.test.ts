import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { INVENTORY_ITEM_SPECS } from '../../../src/inventoryItems';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { played, wilsonPlayer } from '../../../tests/fixtures/wilsonPlayer';
import { AnimState } from '../../animation/src/animState';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { Workable } from '../../componets/src/workable';
import { HandSlot, InventorySlot, equipmentSlotAddress, inventorySlotAddress } from '../../inventory/src';
import { createBufferedAction } from '../../stategraphs/src/actionfns';
import { collectEquippedItemActions } from '../../stategraphs/src/componentactions';
import { addComponent } from '../src/components';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import { STAFF_TORNADO_CONFIG as CONFIG, staffTornadoVisual } from '../src/staff_tornado';
import { TORNADO_ID, type TornadoInstance, tornadoPrefabs } from '../src/tornado';

const ID = CONFIG.prefab;
const SKIN = 'tornado_stick_crow';
const position = new THREE.Vector3(3, 0, -6);

const fetch = vi.fn(
  async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
);
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('fetch', fetch);
});
afterEach(() => {
  fetch.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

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
    inventory,
    '/dst/data/anim',
    player,
    {},
    { tickingarea: area.query },
  );
  const registry = new EntityRegistry([], undefined, () => position);
  registry.register(
    PREFAB_DEFINITIONS.groundItems,
    world.registration(prefab => `spawn:${prefab}`),
  );
  return {
    world,
    inventory,
    registry,
    area,
    dispose() {
      registry.dispose();
      inventory.dispose();
      area.dispose();
      unbind();
    },
  };
}

it('loads a skinned staff with its clip, tags, art and uses, the same after its tile sleeps and wakes', async () => {
  const scene = await setup();
  try {
    const id = 'saved:staff_tornado';
    scene.world.restore(ID, {
      id,
      transform: { position: [position.x, position.y, position.z], rotationY: 0 },
      components: { finiteuses: { uses: 6 } },
      skinname: SKIN,
    });
    const staff = scene.world.entities.get(id)!;
    const state = () => staff.sprite.sprite.value;
    await vi.waitFor(() => expect(staff.sprite.loaded).toBe(true));
    const check = () => {
      expect(state().clip).toMatchObject({ name: CONFIG.clips.idle.name, loop: false });
      expect(state().source).toMatchObject({ bank: CONFIG.bank });
      expect(state().skinId).toBe(SKIN);
      expect(staff.components.finiteuses.remaining).toBe(6);
    };
    check();
    expect(staff.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(staff.spelltype).toBe(CONFIG.spelltype);
    expect(fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining([`/dst/data/anim/${CONFIG.archive}`, `/dst/data/anim/${CONFIG.skins[SKIN]}`]),
    );

    const events = vi.fn();
    const held = staffTornadoVisual(staff);
    held.onequip({ AnimState: new AnimState(), PushEvent: events, SoundEmitter: { PlaySound: vi.fn() } });
    held.onunequip();
    expect(events.mock.calls).toEqual([
      [CONFIG.equip.equipEvent, SKIN],
      [CONFIG.equip.unequipEvent, SKIN],
    ]);

    await scene.area.visit(new THREE.Vector3(250, 0, 250));
    await vi.waitFor(() => expect(staff.status.value).toBe('asleep'));
    await scene.area.visit(position);
    await vi.waitFor(() => expect(staff.status.value).toBe('active'));
    check();
  } finally {
    scene.dispose();
  }
});

it('comes from c_spawn and c_give, and keeps its place and uses through c_save', async () => {
  const scene = await setup();
  try {
    const spawn = (prefab: string) => scene.registry.spawn(prefab);
    expect((await executeDebugCommand(`c_spawn("${ID}"); c_give("${ID}")`, scene.inventory, spawn)).ok).toBe(true);
    const id = `spawn:${ID}`;
    const staff = scene.world.entities.get(id)!;
    staff.components.finiteuses.use(4);
    scene.inventory.FindItem(item => item.prefab === ID)!.components.finiteuses.use(1);

    let json = '';
    const entities = scene.registry.exportRecords();
    const command = await executeDebugCommand('c_save()', scene.inventory, undefined, () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities,
          inventory: scene.inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [position.x, 0, position.z], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    });
    expect(command.ok).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG);
    expect(JSON.stringify(saved.players.local)).toMatch(/"prefab":"staff_tornado".*"finiteuses":\{"uses":14\}/);
    staff.remove();
    scene.world.restoreEntities(saved.world.entities);
    const reloaded = scene.world.entities.get(id)!;
    expect(reloaded.position).toEqual(position);
    expect(reloaded.components.finiteuses.remaining).toBe(CONFIG.uses - 4);
    expect(reloaded.sprite.sprite.value.clip.name).toBe(CONFIG.clips.idle.name);
    // The use from CastSpell needs the component a restored staff has too.
    expect(reloaded.components.spellcaster).toBeDefined();
  } finally {
    scene.dispose();
  }
});

/** The staff in the player's hand, with `uses` left, in a world that has the tornado. */
function cast(uses: number, skinId?: string) {
  const hand = equipmentSlotAddress('hand');
  const bag = inventorySlotAddress(0);
  const store = testInventoryStore(
    [
      { address: hand, slot: new HandSlot() },
      { address: bag, slot: new InventorySlot() },
    ],
    INVENTORY_ITEM_SPECS,
  );
  store.add(ID, 1, undefined, undefined, uses);
  store.transfer(bag, hand, 1);
  const staff = store.getEntity(hand)!;
  staff.skinId = skinId;
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    physics: new PhysicsWorld(),
  });
  prefabs.register(tornadoPrefabs({ fx: { spawn: vi.fn(), collapse: vi.fn() } as never, isWalkable: () => true }));
  staff.BindWorld({
    spawnPrefab: (prefab, at, skin) => prefabs.spawn(prefab, at as THREE.Vector3, undefined, skin),
  });
  // atk_pre and atk of player_actions_atk.zip: 0.1 and 0.5 seconds.
  const player = wilsonPlayer(name => (name === 'atk_pre' ? 0.1 : 0.5));
  addComponent(player, 'combat', Combat);
  const doer = testPlayer({ model: player.transform.model, inventory: store });
  const target = (name: string, x: number) => {
    const inst = new PrefabInstance(name, new SpriteState({ name: '', none: true }));
    inst.setPosition(x, 0, 0);
    prefabs.track(inst);
    return inst;
  };
  return {
    store,
    hand,
    staff,
    player,
    doer,
    target,
    tornado: () => prefabs.instances(TORNADO_ID).next().value as TornadoInstance | undefined,
    dispose() {
      store.dispose();
      prefabs.dispose();
      displays.dispose();
    },
  };
}

it('offers its spell on what can be worked or fought, and on nothing else', () => {
  const s = cast(CONFIG.uses);
  try {
    const tree = s.target('evergreen', 10);
    addComponent(tree, 'workable', Workable).SetWorkAction('CHOP');
    const pig = s.target('pigman', 12);
    addComponent(pig, 'health', Health).SetMaxHealth(100);
    addComponent(pig, 'combat', Combat);
    const rock = s.target('flint', 14);
    const actions = [tree, pig, rock].map(target => collectEquippedItemActions(s.staff, s.doer, target, true));
    expect(actions).toEqual([['CASTSPELL'], ['CASTSPELL'], []]);
    expect(collectEquippedItemActions(s.staff, s.doer, tree, false)).not.toContain('CASTSPELL');
  } finally {
    s.dispose();
  }
});

it('casts at frame 5 of quickcastspell, sending its skin of the tornado from beside the caster', () => {
  const s = cast(1, SKIN);
  try {
    const tree = s.target('evergreen', 10);
    addComponent(tree, 'workable', Workable).SetWorkAction('CHOP');
    const action = createBufferedAction('CASTSPELL', { doer: s.doer, target: tree, invobject: s.staff });
    expect(s.player.sg.pushBufferedAction(action)).toBe(true);
    expect(s.player.sg.stateName).toBe('quickcastspell');
    expect(played(s.player)).toEqual(['dontstarve/wilson/attack_weapon']);
    scheduler.advance(4 / 30);
    expect(s.tornado()).toBeUndefined();
    scheduler.advance(1.5 / 30);
    const tornado = s.tornado()!;
    expect(tornado.position.toArray()).toEqual([10 * CONFIG.cast.spawnFraction, 0, 0]);
    expect(tornado.sprite.sprite.value.skinId).toBe('tornado_crow');
    expect([tornado.WINDSTAFF_CASTER, tornado.WINDSTAFF_CASTER_ISPLAYER]).toEqual([s.player, true]);
    expect(tornado.components.knownlocations.GetLocation('target')).toMatchObject({ x: 10, y: 0, z: 0 });
    // The last use removes the staff, and the swing plays on.
    expect([s.staff.isRemoved, s.store.get(s.hand)]).toEqual([true, null]);
    expect([s.player.sg.stateName, s.player.sg.hasStateTag('busy')]).toEqual(['quickcastspell', true]);
    scheduler.advance(11 / 30);
    expect(s.player.sg.hasStateTag('busy')).toBe(false);
  } finally {
    s.dispose();
  }
});
