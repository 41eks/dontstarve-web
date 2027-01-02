import { mockItemSpawner } from '../fixtures/mockSpawnPrefab';
import { TheSim } from '../../packages/prefab/src/TheSim';
import { TheWorld } from '../../packages/prefab/src/TheWorld';
import { scheduler } from '../../packages/signals/src/gameTimeScheduler';
import { readFile } from 'node:fs/promises';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { SpriteState, prefabDisplay } from '@dontstarve-web/display';
import type { ReadonlyVector3 } from '../../packages/animation/src/transformRoot';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { Combat } from '../../packages/componets/src/combat';
import { Health } from '../../packages/componets/src/health';
import { addComponent } from '../../packages/prefab/src/components';
import { PrefabInstance, prefabInstance } from '../../packages/prefab/src/prefabInstance';
import { MoonAltarInstance, moonAltarPrefabs } from '../../packages/prefab/src/moon_altar';
import { moonFissurePrefabs } from '../../packages/prefab/src/moon_fissure';
import { worldFxPrefabs } from '../../packages/prefab/src/world_fx';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { createBufferedAction, type PlayerActionDoer } from '../../packages/stategraphs/src/actionfns';
import { collectSceneActions } from '../../packages/stategraphs/src/componentactions';
import { ItemEntity, inventorySlotAddress } from '../../packages/inventory/src';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { createTestArea } from '../fixtures/tileMapFixture';

const position = new Vector3(10, 0, 20).multiplyScalar(WORLD_SCALE);
const transform = { position: position.toArray(), rotationY: 0 };
const scenarioFile = new URL('../../tools/profile/snapshots/moon_altar.json', import.meta.url);
interface Operation {
  readonly target: string;
  readonly name: string;
  readonly kind: string;
  readonly args: readonly unknown[];
  readonly source: { readonly line: number };
}
async function luaOperations(name: string): Promise<readonly Operation[]> {
  const snapshot: { recordings: { scenario: { name: string }; operations: Operation[] }[] } = JSON.parse(
    await readFile(scenarioFile, 'utf8'),
  );
  return snapshot.recordings.find(recording => recording.scenario.name === name)!.operations;
}

async function setup() {
  const unbind = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('window', new EventTarget());
  const inventory = createPickupInventory();
  const world = new ItemWorldFixture(
    new Scene(),
    new PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new Group(),
    {},
    { tickingarea: area.query },
  );
  const registry = new EntityRegistry([], world.prefabs, () => position, world.displays);
  registry.registerPrefabs(PREFAB_DEFINITIONS.groundItems);
  const spawnPrefab = (prefab: string, at: ReadonlyVector3 = position) => world.prefabs.spawn(prefab, at);
  const spawnLoot = vi.fn((prefab: string, at: ReadonlyVector3) => world.prefabs.spawn(prefab, at));
  mockItemSpawner(spawnLoot);
  world.prefabs.register(moonAltarPrefabs({}));
  registry.registerPrefabs(PREFAB_DEFINITIONS.moonAltars);
  world.prefabs.register(moonFissurePrefabs());
  world.prefabs.register({ collapse_small: worldFxPrefabs().collapse_small });
  const doer: PlayerActionDoer = {
    position,
    getPosition: () => position,
    rotation: 0,
    hasTag: tag => tag === 'player',
    addTag: () => {},
    removeTag: () => {},
    PushEvent: () => {},
    isRemoved: false,
    components: { inventory },
  };
  return {
    area,
    world,
    registry,
    inventory,
    fetch,
    spawnLoot,
    spawnPrefab,
    doer,
    altar(id: string | undefined) {
      const inst = id === undefined ? world.prefabs.instances('moon_altar').next().value : world.prefabs.get(id);
      if (!(inst instanceof MoonAltarInstance)) {
        throw new Error('Expected a moon_altar in the world manager');
      }
      return inst;
    },
    item(prefab: string): ItemEntity {
      const inst = spawnPrefab(prefab);
      if (!(inst instanceof ItemEntity)) {
        throw new Error(`Expected item ${prefab}`);
      }
      return inst;
    },
    command: (text: string, save?: () => void) => executeDebugCommand(text, inventory, id => registry.spawn(id), save),
    dispose() {
      registry.dispose();
      inventory.dispose();
      world.dispose();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('matches the Lua assembly callback trace through real repair, prototyper and hammer operations', async () => {
  const lua = await luaOperations('master-assembly');
  const context = await setup();
  try {
    context.spawnPrefab('moon_altar');
    const inst = context.altar(undefined);
    const { workable, moonaltarlinktarget } = inst.components;
    const plays: [string, unknown, unknown][] = [];
    const play = inst.AnimState.PlayAnimation.bind(inst.AnimState);
    const push = inst.AnimState.PushAnimation.bind(inst.AnimState);
    vi.spyOn(inst.AnimState, 'PlayAnimation').mockImplementation((clip, loop) => {
      plays.push(['PlayAnimation', clip, loop]);
      play(clip, loop);
    });
    vi.spyOn(inst.AnimState, 'PushAnimation').mockImplementation((clip, loop) => {
      plays.push(['PushAnimation', clip, loop]);
      push(clip, loop);
    });
    const sounds = vi.spyOn(inst.SoundEmitter, 'PlaySound').mockImplementation(() => {});
    const killSound = vi.spyOn(inst.SoundEmitter, 'KillSound');
    const repair = () => createBufferedAction('REPAIR', { doer: context.doer, target: inst }).do();
    const idol = context.item('moon_altar_idol');
    expect(context.inventory.Equip(idol)).toBe(true);
    expect(collectSceneActions(inst, context.doer, true)).toContain('REPAIR');
    expect(inst.components.repairable!.checkmaterialfn?.(idol)).toEqual(
      lua.find(op => op.name === 'checkmaterialfn' && op.kind === 'return')?.args,
    );
    expect(repair()).toBe(false);
    expect(idol.isRemoved).toBe(false);
    context.inventory.DropItem(idol, true);
    const seed = context.item('moon_altar_seed');
    expect(context.inventory.Equip(seed)).toBe(true);
    expect(repair()).toBe(true);
    expect(seed.isRemoved).toBe(true);
    expect([inst._stage, workable.GetWorkLeft(), moonaltarlinktarget.CanBeLinked()]).toEqual([2, 2, false]);
    workable.WorkedBy(context.doer);
    expect(context.inventory.Equip(idol)).toBe(true);
    expect(repair()).toBe(true);
    expect([inst._stage, workable.GetWorkLeft(), moonaltarlinktarget.CanBeLinked()]).toEqual([3, 2, true]);
    expect(inst.components.repairable).toBeUndefined();

    // The Lua fixture supplies work_left to its callbacks. Here the real component settles from that starting value.
    workable.SetWorkLeft(3);
    const prototype = inst.components.prototyper!;
    const viewer = new PrefabInstance('wilson', new SpriteState({ name: '' }));
    scheduler.advance(0.1);
    prototype.TurnOn(viewer);
    const delay = lua.find(op => op.name === 'DoTaskInTime' && op.source.line === 120)!.args[0] as number;
    scheduler.advance(delay - 0.001);
    expect(sounds.mock.calls).toHaveLength(2);
    scheduler.advance(0.001);
    expect(sounds.mock.calls.at(-1)).toEqual(['hookline_2/common/moon_alter/idol/LP', 'prototyper_loop']);
    prototype.Activate(viewer, { name: 'glasscutter' });
    workable.WorkedBy(context.doer);
    prototype.TurnOff(viewer);
    workable.WorkedBy(context.doer);
    expect(inst.GetPersistData().moonAltar).toEqual(
      lua.find(op => op.name === 'OnSave' && op.kind === 'return')?.args[0],
    );
    workable.WorkedBy(context.doer);
    const luaPlays = lua.filter(
      op => op.target === 'AnimState' && /^(Play|Push)Animation$/.test(op.name) && op.source.line !== 581,
    );
    expect(plays).toEqual(
      luaPlays.map(({ name, args: [clip, loop], source }) => [name, clip, loop ?? source.line === 151]),
    );
    expect(sounds.mock.calls).toEqual(
      lua.filter(op => op.target === 'SoundEmitter' && op.name === 'PlaySound').map(op => op.args),
    );
    expect(killSound.mock.calls).toEqual([['prototyper_loop']]);
    expect(inst.isRemoved).toBe(true);
    expect(context.world.prefabs.instances('moon_fissure').next().value?.getPosition().toArray()).toEqual(
      position.toArray(),
    );
    expect(context.spawnLoot.mock.calls.map(([id]) => id)).toEqual(
      lua.filter(op => op.name === 'SpawnLootPrefab').map(op => op.args[0]),
    );
    for (const [, point] of context.spawnLoot.mock.calls) {
      expect([point.x - position.x, point.z - position.z].every(v => [-WORLD_SCALE, 0, WORLD_SCALE].includes(v))).toBe(
        true,
      );
    }
    viewer.remove();
  } finally {
    context.dispose();
  }
});

it('uses the load post-pass query and restores the parented eight-facing shock through tile sleep', async () => {
  const forced = await luaOperations('master-populating-forced');
  const orphaned = await luaOperations('master-populating-orphaned');
  const context = await setup();
  try {
    const device = new PrefabInstance('moon_device', new SpriteState({ name: '' }));
    device.addTag('moon_device');
    device.setPosition(position.x + 3 * WORLD_SCALE, 0, position.z);
    context.world.prefabs.track(device);
    const save = {
      moonAltar: { stage: 3, force_on: true },
      workable: { maxwork: 3, workleft: 3 },
      lunarhailbuildup: { buildupcurrent: 1, workleft: 2 },
    };
    await context.registry.restoreAll({
      moon_altar: [
        { id: 'forced', transform, components: save },
        { id: 'orphaned', transform: { ...transform, position: [position.x + 200, 0, position.z] }, components: save },
      ],
    });
    const inst = context.altar('forced');
    const orphan = context.altar('orphaned');
    expect(inst.GetPersistData().moonAltar).toEqual(
      forced.find(op => op.kind === 'return' && op.name === 'OnSave')?.args[0],
    );
    expect(orphan.GetPersistData().moonAltar).toEqual(
      orphaned.find(op => op.kind === 'return' && op.name === 'OnSave')?.args[0],
    );
    expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'proximity_loop', loop: true });
    expect(orphan.sprite.sprite.value.clip).toMatchObject({ name: 'idle3', loop: false });
    expect(inst.hasTag('moonaltarlinktarget')).toBe(true);
    expect(inst.hasTag('prototyper')).toBe(true);
    expect(inst.components.lunarhailbuildup.buildupWorkable.value).toBe(true);
    const caller = { RegisterDevice: vi.fn() };
    TheWorld.PushEvent('calling_moon_relics', { caller });
    expect(caller.RegisterDevice).toHaveBeenCalledWith(inst);
    const actor = new PrefabInstance('wilson', new SpriteState({ name: '' }));
    const health = addComponent(actor, 'health', Health, 100);
    const combat = addComponent(actor, 'combat', Combat);
    const attack = vi.spyOn(combat, 'GetAttacked');
    inst.components.workable.WorkedBy(actor);
    expect(inst.components.workable.GetWorkLeft()).toBe(3);
    expect(health.current.value).toBe(90);
    expect(attack.mock.calls[0]?.slice(1)).toEqual([10, undefined, 'electric']);
    const display = prefabDisplay(inst.transform.model)!;
    await display.artLoaded();
    await vi.waitFor(() => {
      display.update(0);
      expect(display.drawing).toMatchObject({ by: 'own', because: 'composites' });
    });
    const child = [...inst.sprite.fx.value.values()][0]!;
    expect(child.sortLayer).toBe(2);
    expect(prefabInstance(child.display!.model)!.transform.facing.peek()).toEqual({
      faces: 8,
      rotation: inst.transform.rotation,
    });
    await context.area.visit(new Vector3(400, 0, 400));
    expect(inst.status.value).toBe('asleep');
    expect(child.sprite.sprite.value.status).toBe('asleep');
    await context.area.visit(position);
    await vi.waitFor(() => {
      display.update(0);
      expect(display.drawing).toMatchObject({ by: 'own', because: 'composites' });
    });
    expect(child.sprite.sprite.value.status).toBe('active');
    expect(inst.sprite.sprite.value.clip.name).toBe('proximity_loop');
    expect(context.fetch.mock.calls.map(call => call[0])).toEqual(
      expect.arrayContaining([
        '/dst/data/anim/moon_altar.zip',
        '/dst/data/anim/snow.zip',
        '/dst/data/anim/shock_fx.zip',
      ]),
    );
    scheduler.advance(2);
    expect(inst.sprite.fx.value.size).toBe(0);
    inst.components.workable.WorkedBy({ components: { combat, inventory: { IsInsulated: () => true } } });
    expect(health.current.value).toBe(90);
    expect(inst.components.workable.GetWorkLeft()).toBe(3);
    actor.remove();
    device.remove();
  } finally {
    context.dispose();
  }
});

it('round-trips the debug-spawned altar and a held piece and delivers a glass piece to the real fissure', async () => {
  const context = await setup();
  const restored = await setup();
  TheSim.BindEnts(context.world.prefabs);
  try {
    expect((await context.command('c_spawn("moon_altar"); c_give("moon_altar_seed")')).ok).toBe(true);
    expect((await context.command('c_give("moon_altar")')).ok).toBe(false);
    const altar = context.altar(undefined);
    const seed = context.inventory.getEntity(inventorySlotAddress(0))!;
    expect(seed?.prefab).toBe('moon_altar_seed');
    const carried = context.item('moon_altar_glass');
    expect(context.inventory.Equip(carried)).toBe(true);
    const fissure = context.spawnPrefab('moon_fissure');
    expect(createBufferedAction('REPAIR', { doer: context.doer, target: fissure }).do()).toBe(true);
    expect(fissure.isRemoved).toBe(true);
    expect(carried.isRemoved).toBe(true);
    const socketed = [...context.world.prefabs.instances('moon_altar')].find(entity => entity !== altar);
    expect(socketed?.AnimState.IsCurrentAnimation('place1')).toBe(true);

    let json = '';
    expect(
      (
        await context.command('c_save()', () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: context.registry.exportRecords(),
              inventory: context.inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: transform,
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const save = deserializeSave(json, SAVE_CATALOG);
    await restored.registry.restoreAll(save.world.entities);
    loadSavedInventory(restored.inventory, save, SAVE_CATALOG.recipes);
    const loaded = restored.altar(altar.entityId);
    expect(loaded.entityId).toBe(altar.entityId);
    expect(loaded.getPosition().toArray()).toEqual(position.toArray());
    expect(loaded.GetPersistData()).toMatchObject({
      moonAltar: { stage: 1, force_on: false },
      workable: { workleft: 1, maxwork: 3 },
    });
    expect(loaded.sprite.sprite.value.clip).toMatchObject({ name: 'idle1', loop: false });
    expect(restored.inventory.getEntity(inventorySlotAddress(0))?.id).toBe(seed.id);
  } finally {
    restored.dispose();
    context.dispose();
  }
});
