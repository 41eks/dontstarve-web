import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { smallHash } from '@dontstarve-web/animation/animationAssets';
import type { AnimStateJson } from '@dontstarve-web/animation/animState';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { equipmentSlotAddress, inventorySlotAddress } from '../../inventory/src';
import { createBufferedAction, type PlayerActionDoer } from '../../stategraphs/src/actionfns';
import { collectSceneActions, collectUseItemActions } from '../../stategraphs/src/componentactions';
import { getActionString } from '../../stategraphs/src/actions';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { fixedCamera } from '../src/followcamera';
import { SEWING_MANNEQUIN_CONFIG } from '../src/generated/sewing_mannequin.schema';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { SewingMannequinInstance } from '../src/sewing_mannequin';
import { FireFxHost } from '../src/treeFire';
import type { WorldContext } from '../src/worldContext';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PlaceableBuildingPlacement } from '../../../src/placeableBuilding';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';

const ID = 'sewing_mannequin';
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** The two imported Master records (a mask_dollhat; a skeletonhat at -77.5 degrees), read by the strict save parser. */
async function importedRecords(): Promise<EntitySaveRecord[]> {
  const read = async (path: string) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
  const master = await read('../../../public/saves/Cluster_1/Master.json');
  // The forest world with only its mannequins, and the template's player (the cluster keeps players in their own files).
  const { world: _world, ...player } = await read('../../../public/saves/initial-world.json');
  const save = { ...master, ...player, world: { ...master.world, entities: { [ID]: master.world.entities[ID] } } };
  const records = deserializeSave(JSON.stringify(save), SAVE_CATALOG).world.entities[ID]!;
  expect(records).toHaveLength(2);
  return records;
}

/** The scene's buildings registration: the shared manager, PlaceableBuildingPlacement and the building definitions. */
function setup(playerPosition = new THREE.Vector3()) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const scene = new THREE.Scene(),
    displays = new PrefabDisplayGroup(scene),
    awake = createSignal(true),
    scheduler = new GameTimeScheduler(),
    fire = FireFxHost.create(),
    // The player's inventory, which also makes every item inst of this world (SpawnPrefab / SpawnSaveRecord).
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
    scheduler,
    fire,
    createCursorLabel: () => ({ show() {}, hide() {}, update() {} }),
    itemEntities: inventory.entities,
    spawnItem: (state: Parameters<typeof inventory.entities.create>[0]) => {
      const entity = inventory.entities.create(state);
      inventory.configureItem(entity);
      return entity;
    },
    restoreItem: (record: Parameters<typeof inventory.entities.restore>[0]) => {
      const entity = inventory.entities.restore(record);
      inventory.configureItem(entity);
      return entity;
    },
    dropItem: (entity: Parameters<typeof inventory.DropItem>[0], position: THREE.Vector3) =>
      inventory.DropItem(entity, position),
  } as unknown as WorldContext;
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
  });
  const placement = new PlaceableBuildingPlacement(world, () => true, undefined, prefabs);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.register(PREFAB_DEFINITIONS.buildings, {
    restore: (id, record) => placement.spawnFromSave(id, record),
    debugSpawn: id => placement.spawn(id),
    exportRecords: () => placement.exportRecords(),
    dispose: () => placement.dispose(),
  });
  const mannequins = () => {
    const insts = [...prefabs.instances(ID)];
    for (const inst of insts) {
      expect(inst).toBeInstanceOf(SewingMannequinInstance);
    }
    return insts as SewingMannequinInstance[];
  };
  return {
    scene,
    awake,
    scheduler,
    inventory,
    player,
    prefabs,
    registry,
    mannequins,
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      fire.dispose();
      inventory.dispose();
    },
  };
}

/** The AnimState declarations the mannequin's sprite draws: its own, then each worn item's slot over it. */
function animStates(inst: SewingMannequinInstance): AnimStateJson[] {
  return [...inst.sprite.sprite.value.appearance]
    .filter(([key, op]) => op.kind === 'anim-state' && key.startsWith('anim-state'))
    .map(([, op]) => (op.kind === 'anim-state' ? op.state.value : undefined)!);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads the imported mannequins with the Lua clip, tags, layers, rotation, worn hats and art', async () => {
  const [doll, skeleton] = await importedRecords();
  expect(doll.components.inventory!.equip).toEqual({
    head: { id: `${doll.id}_equip_head`, prefab: 'mask_dollhat', components: {} },
  });
  expect(skeleton.components.savedrotation).toEqual({ rotation: -77.5 });
  const { registry, prefabs, dispose } = setup();
  try {
    await registry.restoreAll({ [ID]: [doll, skeleton] });
    const inst = prefabs.get(doll.id) as SewingMannequinInstance,
      rotated = prefabs.get(skeleton.id) as SewingMannequinInstance;
    const json = inst.sprite.sprite.value;
    // fn: PlayAnimation("idle") without looping, SetFourFaced, Hide("ARM_carry") / Hide("LANTERN_OVERLAY").
    expect(json.clip).toMatchObject({ name: SEWING_MANNEQUIN_CONFIG.clips.idle.name, loop: false });
    expect(json.queue).toEqual([]);
    expect(json).toMatchObject({ facingMode: 4, facingRotation: 0 });
    const [own, hat] = animStates(inst);
    expect([...own.hiddenLayers]).toEqual(SEWING_MANNEQUIN_CONFIG.hiddenLayers.map(layer => smallHash(layer)));
    // savedrotation:LoadPostPass restores the saved heading to the four-faced transform.
    expect(rotated.sprite.sprite.value.facingRotation).toBeCloseTo(-77.5, 9);
    expect(rotated.transform.rotation).toBeCloseTo(-77.5, 9);
    // Constructor tags in Lua order, then the components': inspectable, trader / alltrader, activatable's inactive and
    // quickactivation, the burnable's canlight and HAMMER_workable.
    expect([...inst.listTags()].sort()).toEqual(
      [
        ...SEWING_MANNEQUIN_CONFIG.tags,
        '_inventory',
        'inspectable',
        'trader',
        'alltrader',
        'inactive',
        'quickactivation',
        'canlight',
        'HAMMER_workable',
      ].sort(),
    );
    expect(Object.keys(inst.components).sort()).toEqual(
      [
        'activatable',
        'burnable',
        'hauntable',
        'inspectable',
        'inventory',
        'lootdropper',
        'propagator',
        'savedrotation',
        'talker',
        'trader',
        'workable',
      ].sort(),
    );
    expect(inst.components.talker).toMatchObject({ fontsize: 35, font: 'talkingfont', offset: [0, -400, 0] });
    expect(inst.components.workable.workleft.value).toBe(SEWING_MANNEQUIN_CONFIG.workable.workLeft);

    // inventory:OnLoad equips the saved hat: its onequip puts swap_hat on its own slot over the mannequin's AnimState.
    const worn = inst.components.inventory.GetEquippedItem('head')!;
    expect(worn.prefab).toBe('mask_dollhat');
    expect(worn.components.inventoryitem.owner).toBe(inst);
    expect(worn.components.equippable!.IsEquipped()).toBe(true);
    expect(hat.overrides.get(smallHash('swap_hat'))?.sources[0].archive).toBe('hat_mask_doll.zip');
    expect(rotated.components.inventory.GetEquippedItem('head')!.prefab).toBe('skeletonhat');

    // SetBank / SetBuild("sewing_mannequin") from anim/sewing_mannequin.zip, and the worn hat's build.
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/dst/data/anim/sewing_mannequin.zip'));
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/dst/data/anim/hat_mask_doll.zip'));
    expect(inst.sprite.currentAnimation).toBe('idle');

    // OnSave writes the building record, savedrotation the heading and inventory the worn hat, as they were loaded.
    const saved = registry.exportRecords()[ID];
    expect(saved.map(({ id, components }) => ({ id, components }))).toEqual(
      [doll, skeleton].map(({ id, components }) => ({ id, components })),
    );
    expect(saved.map(({ transform }) => transform.position)).toEqual([doll, skeleton].map(r => r.transform.position));
  } finally {
    dispose();
  }
});

it('keeps the declared idle, layers, facing and worn hat through a tile sleep, and loads a burnt skinned one', async () => {
  const [, skeleton] = await importedRecords();
  const { scene, awake, registry, prefabs, dispose } = setup();
  try {
    await registry.restoreAll({ [ID]: [skeleton] });
    const inst = prefabs.get(skeleton.id) as SewingMannequinInstance,
      model = inst.transform.model;
    await prefabDisplay(model)!.artLoaded();
    const declared = inst.sprite.sprite.value;
    awake.set(false);
    await settle();
    expect(inst.status.value).toBe('asleep');
    expect(inst.sprite.loaded).toBe(false);
    expect(model.parent).toBeNull();
    awake.set(true);
    await settle();
    await prefabDisplay(model)!.artLoaded();
    expect(model.parent).toBe(scene);
    expect(inst.sprite.sprite.value).toEqual({ ...declared, status: inst.sprite.sprite.value.status });
    expect(inst.sprite.currentAnimation).toBe('idle');
    expect(inst.components.inventory.GetEquippedItem('head')!.prefab).toBe('skeletonhat');
    expect(animStates(inst)).toHaveLength(2);

    // A burnt mannequin with the skin: OnLoad runs mannequin_onburnt, which removes trader and activatable.
    const burnt: EntitySaveRecord = {
      id: 'burnt_mannequin',
      transform: skeleton.transform,
      skinname: 'sewing_mannequin_an',
      components: { building: { burnt: true } },
    };
    await registry.restoreAll({ [ID]: [burnt] });
    const charred = prefabs.get('burnt_mannequin') as SewingMannequinInstance;
    expect(charred.skinId).toBe('sewing_mannequin_an');
    // DefaultBurntStructureFn plays burnt looping.
    expect(charred.sprite.sprite.value.clip).toMatchObject({
      name: SEWING_MANNEQUIN_CONFIG.clips.burnt.name,
      loop: true,
    });
    expect(charred.hasTag('burnt')).toBe(true);
    for (const tag of ['trader', 'alltrader', 'inactive', 'quickactivation']) {
      expect(charred.hasTag(tag)).toBe(false);
    }
    expect(charred.components.trader).toBeUndefined();
    expect(charred.components.activatable).toBeUndefined();
    expect(charred.components.burnable).toBeUndefined();
    await prefabDisplay(charred.transform.model)!.artLoaded();
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/dst/data/anim/dynamic/sewing_mannequin_an.zip'));
    const exported = registry.exportRecords()[ID].find(entry => entry.id === 'burnt_mannequin')!;
    expect(exported).toEqual(burnt);
  } finally {
    dispose();
  }
});

it(`gives, swaps and keeps a c_spawn ${ID} through c_save and a reload, and refuses c_give`, async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup();
  const { inventory, player, scheduler } = first;
  try {
    expect((await executeDebugCommand(`c_spawn("${ID}")`, inventory, prefab => first.registry.spawn(prefab))).ok).toBe(
      true,
    );
    expect((await executeDebugCommand(`c_give("${ID}")`, inventory)).ok).toBe(false);
    const [spawned] = first.mannequins();
    expect(spawned.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: false });
    // A clip played before the art loads settles at once (resident); the swap below is drawn on loaded art.
    await prefabDisplay(spawned.transform.model)!.artLoaded();
    const doer = player as unknown as PlayerActionDoer;

    // USEITEM inventoryitem: an alltrader takes the held hat by GIVE; should_accept_item takes head items, and
    // on_get_item equips it (deleteitemonaccept is false).
    inventory.add('mask_dollhat', 1);
    const hat = inventory.getEntity(inventorySlotAddress(0))!;
    expect(collectUseItemActions(hat, player, spawned, false)).toContain('GIVE');
    expect(createBufferedAction('GIVE', { doer, target: spawned, invobject: hat }).do()).toBe(true);
    expect(spawned.components.inventory.GetEquippedItem('head')).toBe(hat);
    expect(inventory.getEntity(inventorySlotAddress(0))).toBeNull();

    // SCENE activatable: ACTIVATE "互换衣服" swaps the worn hat for the player's flower crown, then the mannequin is
    // inactive for 5 frames (become_inactive) and plays swap then idle.
    inventory.add('flowerhat', 1);
    const crown = inventory.getEntity(inventorySlotAddress(0))!;
    expect(inventory.EquipFromInventory(crown)).toBe(true);
    expect(collectSceneActions(spawned, player, false)).toContain('ACTIVATE');
    const activate = createBufferedAction('ACTIVATE', { doer, target: spawned });
    expect(getActionString(activate)).toBe('互换衣服');
    expect(activate.do()).toBe(true);
    expect(spawned.components.inventory.GetEquippedItem('head')).toBe(crown);
    expect(inventory.getEntity(equipmentSlotAddress('head'))).toBe(hat);
    expect(spawned.sprite.sprite.value).toMatchObject({
      clip: { name: SEWING_MANNEQUIN_CONFIG.clips.swap.name, loop: false },
      queue: [{ name: 'idle', loop: false }],
    });
    expect(spawned.hasTag('inactive')).toBe(false);
    expect(collectSceneActions(spawned, player, false)).not.toContain('ACTIVATE');
    scheduler.advance(5 * FRAMES);
    expect(spawned.hasTag('inactive')).toBe(true);

    // A rotated mannequin, as savedrotation saves it.
    spawned.setRotation(90);
    const template = deserializeSave(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
      SAVE_CATALOG,
    );
    let exported = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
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
        })
      ).ok,
    ).toBe(true);
    const records = deserializeSave(exported, SAVE_CATALOG).world.entities[ID]!;
    expect(records).toHaveLength(1);
    expect(records[0].id).toBe(String(spawned.entityId));
    expect(records[0].transform.position).toEqual([spawned.position.x, 0, spawned.position.z]);
    expect(records[0].components.building).toEqual({});
    expect(records[0].components.savedrotation!.rotation).toBeCloseTo(90, 9);
    expect(records[0].components.inventory).toEqual({
      items: {},
      equip: { head: { id: crown.id, prefab: 'flowerhat', components: expect.any(Object) } },
    });

    await second.registry.restoreAll({ [ID]: records });
    const [restored] = second.mannequins();
    expect(restored.sprite.sprite.value).toMatchObject({ clip: { name: 'idle', loop: false }, facingMode: 4 });
    expect(restored.sprite.sprite.value.facingRotation).toBeCloseTo(90, 9);
    expect(restored.components.inventory.GetEquippedItem('head')!.prefab).toBe('flowerhat');
    // ApplyPostPassRotation's DoTaskInTime(0) sets the same heading again.
    second.scheduler.advance(0);
    expect(restored.transform.rotation).toBeCloseTo(90, 9);
    expect(second.registry.exportRecords()[ID]).toEqual(records);

    // onhit drops everything it wears; hammering it down (6 works) drops loot and removes it.
    await prefabDisplay(restored.transform.model)!.artLoaded();
    restored.components.workable.WorkedBy(second.player as never, 1);
    expect(restored.components.inventory.GetEquippedItem('head')).toBeNull();
    expect(restored.sprite.sprite.value.clip).toMatchObject({ name: SEWING_MANNEQUIN_CONFIG.clips.hit.name });
  } finally {
    first.dispose();
    second.dispose();
  }
});
