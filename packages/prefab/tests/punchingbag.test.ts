import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { smallHash } from '@dontstarve-web/animation/animationAssets';
import { Combat } from '../../componets/src/combat';
import { DamageTypeBonus } from '../../componets/src/damagetypebonus';
import { PlanarDamage } from '../../componets/src/planardamage';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { inventorySlotAddress } from '../../inventory/src';
import { createBufferedAction, type PlayerActionDoer } from '../../stategraphs/src/actionfns';
import { collectUseItemActions } from '../../stategraphs/src/componentactions';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from '../src/components';
import { fixedCamera } from '../src/followcamera';
import { PUNCHINGBAG_CONFIG as CONFIG } from '../src/generated/punchingbag.schema';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { PunchingBagInstance } from '../src/punchingbag';
import { FireFxHost } from '../src/treeFire';
import type { WorldContext } from '../src/worldContext';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PlaceableBuildingPlacement } from '../../../src/placeableBuilding';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { testPlayer } from '../../../tests/fixtures/testPlayer';

const ID = 'punchingbag';

interface Operation {
  tick: number;
  entity: string;
  name: string;
  data?: { damage: number; attacker: { entity: string } };
}
/** The hits the original bags were recorded with (tools/profile/punchingbag-scenes.mjs). */
const recorded = (
  JSON.parse(await readFile(new URL('../../../tools/profile/snapshots/punchingbag.json', import.meta.url), 'utf8')) as {
    scenes: { name: string; operations: Operation[] }[];
  }
).scenes.find(scene => scene.name === 'planar-bags')!.operations;

/** The scene's buildings registration: the shared manager, PlaceableBuildingPlacement and the building definitions. */
function setup() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const playerPosition = new THREE.Vector3(3, 0, -6);
  const scene = new THREE.Scene(),
    displays = new PrefabDisplayGroup(scene),
    fire = FireFxHost.create(),
    inventory = createInventoryStore();
  const player = {
    components: { inventory },
    hasTag: () => false,
    getPosition: () => playerPosition.clone(),
    PushEvent: () => undefined,
    AddChild() {},
    RemoveChild() {},
  };
  inventory.bindActor(player);
  const world = {
    scene,
    player: new THREE.Object3D(),
    ground: new THREE.Group(),
    camera: new THREE.PerspectiveCamera(),
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(45),
    TheCamera: fixedCamera(45),
    renderer: { domElement: new EventTarget() },
    fire,
    createCursorLabel: () => ({ show() {}, hide() {}, update() {} }),
    itemEntities: inventory.entities,
  } as unknown as WorldContext;
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => true),
  });
  const placement = new PlaceableBuildingPlacement(world, () => true, undefined, prefabs);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.register(PREFAB_DEFINITIONS.buildings, {
    restore: (id, record) => placement.spawnFromSave(id, record),
    debugSpawn: (id, position) => placement.spawn(id, position),
    exportRecords: () => placement.exportRecords(),
    dispose: () => placement.dispose(),
  });
  const bags = (id: string = ID) => {
    const insts = [...prefabs.instances(id)];
    for (const inst of insts) {
      expect(inst).toBeInstanceOf(PunchingBagInstance);
    }
    return insts as PunchingBagInstance[];
  };
  return {
    inventory,
    player,
    registry,
    bags,
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      fire.dispose();
      inventory.dispose();
    },
  };
}

const DIGIT_SYMBOLS = new Map(
  Array.from({ length: 10 }, (_, digit) => [smallHash(`number${digit}_black`), String(digit)] as const),
);

/** The number do_digits shows: column1–column4 of the bag's own AnimState declaration. */
function shown(inst: PunchingBagInstance): string {
  const declared = inst.sprite.sprite.value.appearance.get('anim-state');
  if (declared?.kind !== 'anim-state') {
    throw new Error('The bag declares no AnimState');
  }
  return CONFIG.digits.symbols
    .map(column => {
      const [source] = declared.state.value.overrides.get(smallHash(column))!.sources;
      expect(source.archive).toBe(CONFIG.archive);
      return DIGIT_SYMBOLS.get(source.symbol);
    })
    .join('');
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it(`shows the damage of each hit on a c_spawn ${ID}, wears what it is given, and keeps it through c_save`, async () => {
  const first = setup(),
    second = setup();
  const { inventory, player } = first;
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, prefab => first.registry.spawn(prefab))).ok).toBe(
      true,
    );
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const [bag] = first.bags();
    await prefabDisplay(bag.transform.model)!.artLoaded();
    expect(bag.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: false });
    expect([...bag.tags.value]).toEqual(expect.arrayContaining([...CONFIG.tags]));
    expect(shown(bag)).toBe('0000');

    // combat GetAttacked: health's healthdelta shows the damage; SetMinHealth(1) keeps the bag alive and MAX_NUM caps
    // the display; StartRegen(10009, .1) refills it.
    const combat = bag.components.combat!,
      health = bag.components.health!;
    combat.GetAttacked(undefined, 37);
    expect(shown(bag)).toBe('0037');
    expect(bag.sprite.sprite.value).toMatchObject({ clip: { name: 'hit' }, queue: [{ name: 'idle', loop: false }] });
    combat.GetAttacked(undefined, 12345.6);
    expect(shown(bag)).toBe('9999');
    expect(health.currenthealth).toBe(CONFIG.health.min);
    scheduler.advance(CONFIG.health.regen.period);
    expect(health.currenthealth).toBe(CONFIG.health.max);
    expect(shown(bag)).toBe('9999');

    // do_hit_presentation replays hit only from its fourth frame on.
    scheduler.advance(CONFIG.clips.hit.frames * FRAMES);
    expect(bag.AnimState.IsCurrentAnimation('idle')).toBe(true);
    combat.GetAttacked(undefined, 1);
    scheduler.advance(2.5 * FRAMES);
    combat.GetAttacked(undefined, 1);
    expect(bag.AnimState.GetCurrentAnimationFrame()).toBe(2);
    scheduler.advance(2 * FRAMES);
    combat.GetAttacked(undefined, 1);
    expect(bag.AnimState.GetCurrentAnimationFrame()).toBe(0);

    // GIVE: should_accept_item takes head and body items; on_get_item drops the hat it wore for the new one.
    const doer = player as unknown as PlayerActionDoer;
    const give = (prefab: string, slot = 0) => {
      inventory.add(prefab, 1);
      const item = inventory.getEntity(inventorySlotAddress(slot))!;
      return { item, given: createBufferedAction('GIVE', { doer, target: bag, invobject: item }).do() };
    };
    const { item: hat, given } = give('flowerhat');
    expect(given).toBe(true);
    expect(bag.components.inventory.GetEquippedItem('head')).toBe(hat);
    // acceptnontradable (alltrader) offers GIVE for anything; the accept test refuses a hand item when it is done.
    inventory.add('spear', 1);
    const spear = inventory.getEntity(inventorySlotAddress(0))!;
    expect(collectUseItemActions(spear, player, bag, false)).toContain('GIVE');
    expect(createBufferedAction('GIVE', { doer, target: bag, invobject: spear }).do()).not.toBe(true);
    expect(bag.components.inventory.GetEquippedItem('hand')).toBeNull();
    expect(inventory.getEntity(inventorySlotAddress(0))).toBe(spear);
    const { item: second_hat } = give('strawhat', 1);
    expect(bag.components.inventory.GetEquippedItem('head')).toBe(second_hat);
    expect(hat.components.inventoryitem?.owner ?? undefined).not.toBe(bag);

    let exported = '';
    const template = deserializeSave(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
      SAVE_CATALOG,
    );
    const save = () =>
      executeDebugCommand('c_save()', inventory, undefined, () => {
        exported = serializeSave(
          template,
          {
            entities: { ...template.world.entities, ...first.registry.exportRecords() },
            inventory: inventory.exportSaved(),
            playerTransform: { position: [3, 0, -6], rotationY: 0 },
            elapsedSeconds: 0,
          },
          SAVE_CATALOG,
        );
      });
    expect((await save()).ok).toBe(true);
    const [record] = deserializeSave(exported, SAVE_CATALOG).world.entities[ID]!;
    expect(record.id).toBe(String(bag.entityId));
    expect(record.transform.position).toEqual([bag.position.x, 0, bag.position.z]);
    expect(record.components.building).toEqual({});
    expect(record.components.inventory).toEqual({
      items: {},
      equip: { head: { id: second_hat.id, prefab: 'strawhat', components: expect.any(Object) } },
    });
    await second.registry.restoreAll({ [ID]: [record] });
    const [restored] = second.bags();
    expect(restored.components.inventory.GetEquippedItem('head')!.prefab).toBe('strawhat');
    expect(shown(restored)).toBe('0000');
    expect(second.registry.exportRecords()[ID]).toEqual([record]);

    // on_hammered shows the hit and drops what it wears; six works collapse it.
    await prefabDisplay(restored.transform.model)!.artLoaded();
    restored.components.workable.WorkedBy(second.player as never, 1);
    expect(restored.components.inventory.GetEquippedItem('head')).toBeNull();
    expect(restored.sprite.sprite.value.clip).toMatchObject({ name: 'hit' });
    restored.components.workable.WorkedBy(second.player as never, CONFIG.workable.workLeft);
    expect(second.bags()).toHaveLength(0);
  } finally {
    first.dispose();
    second.dispose();
  }
});

it('spawns the aligned bags as planar entities, which take the recorded damage and survive c_save', async () => {
  const first = setup(),
    second = setup();
  try {
    const { inventory, registry } = first;
    const fx: string[] = [];
    mockWorldFx({ spawn: prefab => fx.push(prefab) });
    const ids = { bag: ID, lunar: 'punchingbag_lunar', shadow: 'punchingbag_shadow' } as const;
    for (const id of Object.values(ids)) {
      expect((await executeDebugCommand(`c_spawn("${id}")`, inventory, prefab => registry.spawn(prefab))).ok).toBe(
        true,
      );
      expect((await executeDebugCommand(`c_give("${id}")`, inventory)).ok).toBe(false);
    }
    const insts = Object.entries(ids).map(([entity, id]) => [entity, first.bags(id)[0]] as const);
    for (const attacker of ['attacker', 'planar', 'vsShadow'] as const) {
      const from = testPlayer({ inventory: createPickupInventory() }) as ReturnType<typeof testPlayer> & {
        readonly components: { damagetypebonus?: DamageTypeBonus };
      };
      const combat = addComponent(from, 'combat', Combat);
      combat.SetDefaultDamage(34);
      if (attacker !== 'attacker') {
        addComponent(from, 'planardamage', PlanarDamage).SetBaseDamage(10);
      }
      if (attacker === 'vsShadow') {
        addComponent(from, 'damagetypebonus', DamageTypeBonus);
        from.components.damagetypebonus!.AddBonus('shadow_aligned', from, 1.1);
      }
      for (const [entity, bag] of insts) {
        const hits: number[] = [];
        const stop = bag.ListenForEvent('attacked', (_inst, data) => hits.push((data as { damage: number }).damage));
        from.setPosition(bag.position.x + 0.1, 0, bag.position.z);
        combat.DoAttack(bag);
        stop();
        const hit = recorded.find(
          o => o.name === 'attacked' && o.entity === entity && o.data!.attacker.entity === attacker,
        )!;
        expect(hits, `${attacker} ${entity}`).toEqual([expect.closeTo(hit.data!.damage, 9)]);
        expect(shown(bag)).toBe(String(Math.floor(hit.data!.damage)).padStart(4, '0'));
      }
    }
    expect(fx.filter(prefab => prefab === 'planar_resist_fx')).toHaveLength(
      recorded.filter(o => o.name === 'SpawnPrefab' && o.entity.startsWith('planar_resist_fx')).length,
    );

    const template = deserializeSave(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
      SAVE_CATALOG,
    );
    let exported = '';
    const saved = await executeDebugCommand('c_save()', inventory, undefined, () => {
      exported = serializeSave(
        template,
        {
          entities: { ...template.world.entities, ...registry.exportRecords() },
          inventory: inventory.exportSaved(),
          playerTransform: { position: [3, 0, -6], rotationY: 0 },
          elapsedSeconds: 0,
        },
        SAVE_CATALOG,
      );
    });
    expect(saved.ok).toBe(true);
    const { entities } = deserializeSave(exported, SAVE_CATALOG).world;
    for (const [id, tag] of [
      [ids.lunar, 'lunar_aligned'],
      [ids.shadow, 'shadow_aligned'],
    ] as const) {
      await second.registry.restoreAll({ [id]: entities[id]! });
      const [restored] = second.bags(id);
      const [bag] = first.bags(id);
      expect(restored.hasTag(tag)).toBe(true);
      expect(restored.components.planarentity).toBeDefined();
      expect(restored.components.inspectable.nameoverride).toBe(ID);
      expect(restored.position).toEqual(bag.position);
      await prefabDisplay(restored.transform.model)!.artLoaded();
      expect(prefabDisplay(restored.transform.model)!.resolveFrame().length).toBeGreaterThan(0);
      expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`/dst/data/anim/${id}.zip`));
      expect(shown(restored)).toBe('0000');
    }
  } finally {
    first.dispose();
    second.dispose();
  }
});

it(`burns ${ID} down: on_burnt drops its equipment and removes trader, combat and health, and a reload stays burnt`, async () => {
  const first = setup(),
    second = setup();
  try {
    await first.registry.spawn(ID);
    const [bag] = first.bags();
    bag.components.burnable!.Ignite();
    scheduler.advance(CONFIG.burnfx.burnTime + 1);
    expect(bag.hasTag('burnt')).toBe(true);
    expect(bag.components.trader).toBeUndefined();
    expect(bag.components.combat).toBeUndefined();
    expect(bag.components.health).toBeUndefined();
    expect(bag.sprite.sprite.value.clip).toMatchObject({ name: 'burnt', loop: true });
    expect(bag.components.workable.workleft.value).toBe(1);
    // The attacked listener is gone with the combat that pushed it.
    bag.PushEvent('attacked', undefined as never);
    expect(bag.sprite.sprite.value.clip).toMatchObject({ name: 'burnt' });

    const [record] = first.registry.exportRecords()[ID]!;
    expect(record.components.building).toEqual({ burnt: true });
    await second.registry.restoreAll({ [ID]: [record] });
    const [restored] = second.bags();
    expect(restored.hasTag('burnt')).toBe(true);
    expect(restored.components.health).toBeUndefined();
  } finally {
    first.dispose();
    second.dispose();
  }
});
