import { addPlayer } from '../../../tests/fixtures/mockAllPlayers';
import { mockSpawnPrefab, mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { bindWorldContent } from '@dontstarve-web/signals';
import { PrefabDisplayGroup, prefabDisplay, SpriteState } from '@dontstarve-web/display';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { beehivePrefabs, BEEHIVE_ID, BeehiveInstance } from '../src/beehive';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { wasphivePrefabs, WASPHIVE_ID, WasphiveInstance } from '../src/wasphive';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { createTestWorldSources } from '../../../tests/fixtures/worldContentFixture';
import { useTestTileMap } from '../../../tests/fixtures/tileMapFixture';
import type { HiveWorld } from '../src/hive';
import { addComponent } from '../src/components';
import { Health } from '../../componets/src/health';
import { Combat } from '../../componets/src/combat';
import { CHILD_REGEN_TIMER, CHILD_SPAWN_TIMER } from '../../componets/src/childspawner';
import { WORLD_SCALE } from '../src/tile';
import { scheduler } from '../../componets/src/gameTimeScheduler';

useTestTileMap();

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
function setup(playerPosition = new THREE.Vector3(), spawnChild?: (prefab: string) => unknown) {
  if (spawnChild) {
    mockSpawnPrefab(spawnChild);
  }
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const scene = new THREE.Scene(),
    awake = createSignal(true);
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
  });
  const sources = createTestWorldSources();
  sources.cycle.set('dusk');
  bindWorldContent(sources);
  const world: HiveWorld = {};
  const definitions = { ...beehivePrefabs(world), ...wasphivePrefabs(world) };
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.beehives);
  registry.registerPrefabs(PREFAB_DEFINITIONS.wasphives);
  const beehive = (record: EntitySaveRecord) => prefabs.restore(BEEHIVE_ID, record) as BeehiveInstance;
  const wasphive = (record: EntitySaveRecord) => prefabs.restore(WASPHIVE_ID, record) as WasphiveInstance;
  const requested = (archive: string) =>
    (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([url]) =>
      String(url).endsWith(`/dst/data/anim/${archive}`),
    );
  const dispose = () => {
    registry.dispose();
    prefabs.dispose();
    displays.dispose();
  };
  return { scene, awake, prefabs, registry, definitions, beehive, wasphive, requested, dispose, sources };
}
/**
 * Cluster_65's forest snapshot 0000000315: beehive 105614 saves `health = { health = 104 }` and `childspawner = {
 * childreninside = 5, emergencychildreninside = 8, ... }`; A project save made before timer support has this shorter component record.
 */
const importedRecord = (
  id: string,
  position: [number, number, number],
  health: number,
  maximum: number,
  childreninside: number,
  emergencychildreninside: number,
): EntitySaveRecord => ({
  id,
  transform: { position, rotationY: 0 },
  components: {
    health: { current: health, maximum },
    childspawner: { childreninside, childrenoutside: [], emergencychildreninside },
  },
});
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads saved hives with the clip, tags, bank and component values beehive.lua and wasphive.lua fn declare', async () => {
  const { beehive, wasphive, definitions, requested, registry, dispose } = setup();
  try {
    const bees = beehive(importedRecord('dst_03741E1B78B29575_beehive_id_105614', [4, 0, -8], 104, 200, 5, 8));
    // MakeObstaclePhysics's blocker, fn's AddTag, MakeSnowCoveredPristine, then the component constructors' tags; burnable's are derived.
    expect(bees.listTags()).toEqual([
      'blocker',
      'structure',
      'beaverchewable',
      'hive',
      'beehive',
      'SnowCovered',
      '_health',
      'freezable',
      '_combat',
      'inspectable',
      'canlight',
    ]);
    // PlayAnimation("cocoon_small", true), with MakeSnowCovered's snow symbol and hidden layer.
    expect(clip(bees)).toMatchObject({ name: 'cocoon_small', loop: true });
    const appearance = bees.sprite.sprite.value.appearance;
    expect([appearance.get('archive-symbol:snow'), appearance.get('layer:snow')]).toEqual([
      { kind: 'archive-symbol', symbol: 'snow', archive: 'snow.zip', sourceSymbol: 'snow' },
      { kind: 'layer', layer: 'snow', hidden: true },
    ]);
    expect(definitions.beehive).toMatchObject({
      assets: {
        animationArchive: 'beehive.zip',
        buildArchives: ['beehive.zip', 'snow.zip', 'frozen.zip'],
        bank: 'beehive',
      },
      physics: { radius: 0.5 },
      minimapIcon: 'beehive.png',
    });
    expect(Object.keys(bees.components)).toEqual([
      'health',
      'childspawner',
      'worldsettingstimer',
      'lootdropper',
      'burnable',
      'freezable',
      'combat',
      'propagator',
      'lunarhailbuildup',
      'hauntable',
      'inspectable',
    ]);
    const { health, freezable } = bees.components;
    const childspawner = bees.components.childspawner!;
    expect([health.currenthealth, health.maxhealth, freezable.resistance]).toEqual([104, 200, 2]);
    expect([
      childspawner.childname,
      childspawner.maxchildren,
      childspawner.childreninside,
      childspawner.maxemergencychildren,
      childspawner.emergencychildreninside,
      childspawner.emergencydetectionradius,
    ]).toEqual(['bee', 5, 5, 8, 8, 20]);

    const wasps = wasphive(importedRecord('dst_03741E1B78B29575_wasphive_id_116613', [9, 0, 2], 250, 250, 0, 7));
    expect(wasps.listTags()).toEqual([
      'blocker',
      'structure',
      'hive',
      'WORM_DANGER',
      'SnowCovered',
      '_health',
      '_combat',
      'inspectable',
      'canlight',
    ]);
    expect(clip(wasps)).toMatchObject({ name: 'cocoon_small', loop: true });
    expect(definitions.wasphive).toMatchObject({
      assets: { animationArchive: 'wasphive.zip', buildArchives: ['wasphive.zip', 'snow.zip'], bank: 'wasphive' },
      physics: { radius: 0.5 },
      minimapIcon: 'wasphive.png',
    });
    expect(Object.keys(wasps.components)).toEqual([
      'health',
      'childspawner',
      'worldsettingstimer',
      'lootdropper',
      'burnable',
      'playerprox',
      'combat',
      'propagator',
      'lunarhailbuildup',
      'inspectable',
      'hauntable',
    ]);
    // `childspawner.childspawner = "killerbee"` leaves childname empty.
    expect([
      wasps.components.childspawner!.childname,
      wasps.components.childspawner!.childreninside,
      wasps.components.childspawner!.emergencychildreninside,
      wasps.components.health.maxhealth,
    ]).toEqual(['', 0, 7, 250]);
    const records = registry.exportRecords();
    expect(records.beehive![0]!.components).toMatchObject({
      health: { current: 104, maximum: 200 },
      childspawner: { childreninside: 5, childrenoutside: [], emergencychildreninside: 8 },
    });
    await Promise.all([bees, wasps].map(inst => prefabDisplay(inst.transform.model)!.artLoaded()));
    expect(['beehive.zip', 'wasphive.zip', 'snow.zip'].map(requested)).toEqual([true, true, true]);
  } finally {
    dispose();
  }
});

it('rebuilds the declared clip and appearance after tile sleep', async () => {
  const { scene, awake, beehive, dispose } = setup();
  try {
    const inst = beehive(importedRecord('sleeping-hive', [1, 0, 3], 200, 200, 3, 8));
    const model = inst.transform.model;
    await prefabDisplay(model)!.artLoaded();
    const before = inst.sprite.sprite.value;
    awake.set(false);
    await settle();
    expect(inst.status.value).toBe('asleep');
    expect(inst.sprite.loaded).toBe(false);
    expect(model.parent).toBeNull();
    awake.set(true);
    await settle();
    await prefabDisplay(model)!.artLoaded();
    expect(model.parent).toBe(scene);
    expect(inst.sprite.currentAnimation).toBe('cocoon_small');
    expect(clip(inst)).toMatchObject({ name: 'cocoon_small', loop: true });
    expect(inst.sprite.sprite.value.appearance).toEqual(before.appearance);
  } finally {
    dispose();
  }
});

it('keeps c_spawn hives and imported ones through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  try {
    for (const id of [BEEHIVE_ID, WASPHIVE_ID]) {
      expect(
        (await executeDebugCommand(`c_spawn("${id}")`, inventory, prefab => first.registry.spawn(prefab))).ok,
      ).toBe(true);
      expect((await executeDebugCommand(`c_give("${id}")`, inventory)).ok).toBe(false);
    }
    const spawned = [...first.prefabs.instances(BEEHIVE_ID)][0] as BeehiveInstance;
    expect(clip(spawned)).toMatchObject({ name: 'cocoon_small', loop: true });
    // SetMaxChildren fills the hive; SetMaxEmergencyChildren its emergency bees.
    expect(first.registry.exportRecords().beehive![0]!.components).toMatchObject({
      health: { current: 200, maximum: 200 },
      childspawner: { childreninside: 5, childrenoutside: [], emergencychildreninside: 8 },
    });
    const imported = importedRecord('imported-hive', [20, 0, 1], 104, 200, 2, 6);
    imported.components.worldsettingstimer = {
      timers: {
        [CHILD_SPAWN_TIMER]: { timeleft: 0.61, paused: true, initial_time: 41 },
        [CHILD_REGEN_TIMER]: { timeleft: 0.45, paused: false, initial_time: 28 },
      },
    };
    first.beehive(imported);
    const before = first.registry.exportRecords();
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: before,
              inventory: inventory.exportSaved(),
              elapsedSeconds: 1,
              playerTransform: { position: [3, 0, -6], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const { beehive: savedBees, wasphive: savedWasps } = deserializeSave(json, SAVE_CATALOG).world.entities;
    expect([savedBees, savedWasps]).toEqual([before.beehive, before.wasphive]);
    expect([savedBees, savedWasps].map(records => records?.length)).toEqual([2, 1]);
    expect(savedBees![0]).toMatchObject({ id: spawned.entityId, transform: { position: [3, 0, -6] } });
    await second.registry.restoreAll({ beehive: savedBees!, wasphive: savedWasps! });
    const loaded = second.prefabs.get('imported-hive');
    if (!(loaded instanceof BeehiveInstance)) {
      throw new Error('The saved hive did not load');
    }
    expect(loaded.position.toArray()).toEqual([20, 0, 1]);
    expect([
      loaded.components.health.currenthealth,
      loaded.components.childspawner!.childreninside,
      loaded.components.childspawner!.emergencychildreninside,
      clip(loaded)?.name,
    ]).toEqual([104, 2, 6, 'cocoon_small']);
    expect(loaded.GetPersistData().worldsettingstimer).toEqual(imported.components.worldsettingstimer);
    expect(second.prefabs.get(savedWasps![0]!.id)).toBeInstanceOf(WasphiveInstance);
    const records = second.registry.exportRecords();
    expect([records.beehive, records.wasphive]).toEqual([savedBees, savedWasps]);
  } finally {
    first.dispose();
    second.dispose();
    inventory.dispose();
  }
});

interface LuaOperation {
  kind: string;
  target: string;
  name: string;
  args: unknown[];
  source: { file: string; line: number };
}

async function luaScenario(id: 'beehive' | 'wasphive', scenario: string): Promise<LuaOperation[]> {
  const snapshot: { recordings: { scenario: { name: string }; operations: LuaOperation[] }[] } = JSON.parse(
    await readFile(new URL(`../../../tools/profile/snapshots/${id}.json`, import.meta.url), 'utf8'),
  );
  const recording = snapshot.recordings.find(entry => entry.scenario.name === scenario);
  if (!recording) {
    throw new Error(`Missing ${id}/${scenario}`);
  }
  return recording.operations;
}

const addTarget = (world: Pick<ReturnType<typeof setup>, 'prefabs'>, position: THREE.Vector3): PrefabInstance => {
  const target = new PrefabInstance('target', new SpriteState({ name: '' }));
  target.addTag('player');
  addPlayer(target);
  target.addTag('character');
  addComponent(target, 'health', Health).SetMaxHealth(100);
  addComponent(target, 'combat', Combat);
  target.setPosition(position.x, position.y, position.z);
  world.prefabs.track(target);
  return target;
};

it.each(['beehive', 'wasphive'] as const)(
  'plays the original %s callback clips and queues and settles death',
  async id => {
    const operations = await luaScenario(id, 'master-combat');
    const { prefabs, sources, dispose } = setup();
    try {
      const hive = prefabs.spawn(id, new THREE.Vector3());
      if (!(hive instanceof BeehiveInstance || hive instanceof WasphiveInstance)) {
        throw new Error('Missing hive instance');
      }
      const world = { prefabs };
      const attacker = addTarget(world, new THREE.Vector3(2, 0, 0));
      const play = vi.spyOn(hive.AnimState, 'PlayAnimation');
      const push = vi.spyOn(hive.AnimState, 'PushAnimation');
      const animTrace = () =>
        [
          ...play.mock.calls.map((args, index) => ({
            args,
            method: 'PlayAnimation',
            order: play.mock.invocationCallOrder[index]!,
          })),
          ...push.mock.calls.map((args, index) => ({
            args,
            method: 'PushAnimation',
            order: push.mock.invocationCallOrder[index]!,
          })),
        ]
          .sort((a, b) => a.order - b.order)
          .map(({ args, method }) => [method, ...args]);
      const release = vi.spyOn(hive.components.childspawner!, 'ReleaseAllChildren');
      const loot = vi.spyOn(hive.components.lootdropper, 'DropLoot');
      const dropped: string[] = [];
      mockItemSpawner(prefab => {
        // childspawner's bees are items too.
        if (!prefab.endsWith('bee')) {
          dropped.push(prefab);
        }
      });
      const display = prefabDisplay(hive.transform.model)!;
      await display.artLoaded();
      if (hive instanceof BeehiveInstance) {
        // OnInit runs after construction. Day starts spawning, dusk stops it, and a freeze stops it again.
        sources.cycle.set('day');
        expect(hive.components.childspawner!.OnSave().spawning).toBe(false);
        scheduler.advance(1 / 30);
        expect(hive.components.childspawner!.OnSave().spawning).toBe(true);
        sources.season.set({ season: 'spring', progress: 0 });
        expect(hive.components.childspawner!.OnSave().childreninside).toBe(7);
        sources.season.set({ season: 'winter', progress: 0 });
        expect(hive.components.childspawner!.OnSave().childreninside).toBe(5);
        sources.cycle.set('dusk');
        expect(hive.components.childspawner!.OnSave().spawning).toBe(false);
        sources.cycle.set('day');
        expect(hive.components.childspawner!.OnSave().spawning).toBe(false);
        sources.season.set({ season: 'autumn', progress: 0 });
        hive.components.freezable.Freeze();
        expect(hive.components.childspawner!.OnSave().spawning).toBe(false);
        expect(hive.sprite.sprite.value.appearance.get('archive-symbol:swap_frozen')).toMatchObject({
          archive: 'frozen.zip',
        });
        hive.components.freezable.Thaw();
        hive.components.freezable.Unfreeze();
        expect(hive.sprite.sprite.value.appearance.get('archive-symbol:swap_frozen')).toMatchObject({
          archive: undefined,
        });
      } else {
        sources.playerpositions.set([attacker.position.clone()]);
        hive.components.playerprox.ForceUpdate();
        expect(release).toHaveBeenLastCalledWith(attacker, 'killerbee');
      }
      hive.components.combat.GetAttacked(attacker, 10);
      expect(release).toHaveBeenLastCalledWith(attacker, 'killerbee');
      expect(clip(hive)).toMatchObject({ name: 'cocoon_small_hit', loop: false });
      const queued = push.mock.calls.at(-1);
      expect(queued).toEqual(['cocoon_small', true]);
      await settle();
      expect(hive.sprite.currentAnimation).toBe('cocoon_small_hit');
      const hitLength = hive.sprite.currentAnimationLength;
      const hitFrames = hive.sprite.numFrames;
      expect(hitFrames).toBe(17);
      const frame = hitLength / hitFrames;
      for (let i = 1; i < hitFrames; i++) {
        display.update(frame);
      }
      expect(hive.sprite.currentAnimation).toBe('cocoon_small_hit');
      display.update(frame);
      expect(hive.sprite.currentAnimation).toBe('cocoon_small');

      hive.components.combat.GetAttacked(attacker, 1000);
      expect(hive.components.childspawner).toBeUndefined();
      expect(loot).toHaveBeenCalledOnce();
      expect(dropped).toEqual(['honey', 'honey', 'honey', 'honeycomb']);
      expect(hive.persists).toBe(false);
      expect(clip(hive)).toMatchObject({ name: 'cocoon_dead', loop: true });
      expect(animTrace()).toEqual(
        operations
          .filter(op => op.target === 'AnimState' && ['PlayAnimation', 'PushAnimation'].includes(op.name))
          .slice(1)
          .map(op => [op.name, op.args[0], op.args[1] ?? false]),
      );
      scheduler.advance(2.5);
      expect(hive.isRemoved).toBe(false);
      scheduler.advance(0.5);
      expect(hive.isRemoved).toBe(true);
    } finally {
      dispose();
    }
  },
);

it('restores legacy deadlines and compares release targets from proximity, haunting and ignition', async () => {
  const preload = await luaScenario('wasphive', 'master-preload');
  const legacy = preload.find(op => op.kind === 'return' && op.name === 'OnPreLoad')!;
  const migrated = (legacy.args[0] as { worldsettingstimer: unknown }).worldsettingstimer;
  // childspawner.lua DoSpawnChild sets the release target on the spawned child's combat.
  const release = vi.fn((_prefab: string) => {
    const child = {
      id: crypto.randomUUID(),
      setHome: vi.fn(),
      ListenForEvent: () => () => {},
      remove: () => {},
      target: undefined as unknown,
      components: { combat: { SetTarget: (target: unknown) => (child.target = target) } },
    };
    return child;
  });
  const released = () =>
    release.mock.calls.map(([prefab], i) => [prefab, (release.mock.results[i]!.value as { target: unknown }).target]);
  const world = setup(undefined, release);
  try {
    const record = importedRecord('legacy-wasp', [0, 0, 0], 250, 250, 3, 8);
    record.components.childspawner = {
      ...record.components.childspawner!,
      timetonextspawn: 99,
      timetonextregen: 5,
      spawning: true,
      regening: false,
    };
    const hive = world.wasphive(record);
    // A transition asked for while the art loads settles to its end; the hit clip below plays once it has loaded.
    await prefabDisplay(hive.transform.model)!.artLoaded();
    expect(hive.GetPersistData().worldsettingstimer).toEqual(migrated);
    const player = addTarget(world, new THREE.Vector3(2 * WORLD_SCALE, 0, 0));
    let exempt = true;
    addComponent(
      player,
      'skilltreeupdater',
      class {
        IsActivated(skill: string): boolean {
          return exempt && skill === 'wormwood_bugs';
        }
      },
    );
    world.sources.playerpositions.set([player.position.clone()]);
    await settle();
    hive.components.playerprox.ForceUpdate();
    expect(release).not.toHaveBeenCalled();
    player.setPosition(30 * WORLD_SCALE, 0, 0);
    hive.components.playerprox.ForceUpdate();
    exempt = false;
    player.setPosition(2 * WORLD_SCALE, 0, 0);
    hive.components.playerprox.ForceUpdate();
    expect(released()).toEqual(Array.from({ length: 4 }, () => ['killerbee', player]));
    expect(hive.components.childspawner!.OnSave()).toMatchObject({
      childreninside: 0,
      emergencychildreninside: 7,
      childrenoutside: expect.any(Array),
    });
    const haunt = await luaScenario('wasphive', 'master-haunt-target');
    expect(haunt.filter(op => op.kind === 'return' && op.name === 'SetOnHauntFn').map(op => op.args[0])).toEqual([
      false,
      true,
    ]);
    const ghost = new PrefabInstance('ghost', new SpriteState({ name: '' }));
    ghost.addTag('playerghost');
    hive.components.childspawner!.AddChildrenInside(1);
    release.mockClear();
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.95);
    hive.components.hauntable.DoHaunt(ghost);
    expect(release).not.toHaveBeenCalled();
    hive.components.hauntable.StopHaunt();
    random.mockReturnValue(0.1);
    hive.components.hauntable.DoHaunt(ghost);
    expect(released()).toEqual([['killerbee', player]]);
    expect(clip(hive)).toMatchObject({ name: 'cocoon_small_hit', loop: false });

    const ignite = await luaScenario('wasphive', 'master-ignite');
    expect(ignite.find(op => op.name === 'ReleaseAllChildren')?.args).toEqual([{ kind: 'nil' }, 'killerbee']);
    hive.components.childspawner!.AddChildrenInside(1);
    release.mockClear();
    hive.components.burnable.Ignite();
    expect(released()).toEqual([['killerbee', undefined]]);
    expect(hive.persists).toBe(true);
  } finally {
    world.dispose();
  }
});
