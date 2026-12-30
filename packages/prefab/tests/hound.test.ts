import { addPlayer } from '../../../tests/fixtures/mockAllPlayers';
import { mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup, SpriteResources, SpriteState } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { World } from 'cannon-es';
import { Scene, Vector3 } from 'three';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { testInventoryStore, testItem } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { dstUnitsToWorld, WORLD_SCALE } from '../../animation/src/units';
import type { BehaviourNode } from '../../behaviours/src/behaviourtree';
import { Age } from '../../componets/src/age';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat } from '../../componets/src/combat';
import { Edible } from '../../componets/src/edible';
import { traceLuaCalls, type LuaCall } from '../../componets/src/luaTrace';
import { Follower } from '../../componets/src/follower';
import { Freezable } from '../../componets/src/freezable';
import { Health } from '../../componets/src/health';
import { HomeSeeker } from '../../componets/src/homeseeker';
import { MoonBeastSpawner } from '../../componets/src/moonbeastspawner';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { Timer } from '../../componets/src/timer';
import { Workable } from '../../componets/src/workable';
import { StateGraphInstance } from '../../stategraphs/src/stategraph';
import { addComponent } from '../src/components';
import { FIREHOUND_CONFIG } from '../src/generated/firehound.schema';
import { HOUND_CONFIG } from '../src/generated/hound.schema';
import { ICEHOUND_CONFIG } from '../src/generated/icehound.schema';
import { MOONHOUND_CONFIG } from '../src/generated/moonhound.schema';
import { MUTATEDHOUND_CONFIG } from '../src/generated/mutatedhound.schema';
import { WARGLET_CONFIG } from '../src/generated/warglet.schema';
import {
  FIREHOUND_ID,
  HOUND_ID,
  HOUNDFIRE_ID,
  HoundInstance,
  houndPrefabs,
  ICEHOUND_ID,
  MOONHOUND_ID,
  MUTATEDHOUND_ID,
  type HoundId,
} from '../src/hound';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { SoundEmitter } from '../src/soundEmitter';
import { WORLD_TILES } from '../src/turfMap';
import { Update } from '../src/update';
import { WARGLET_ID, WargletInstance, wargletPrefabs } from '../src/warglet';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { TheWorld } from '../src/TheWorld';

const position = new Vector3(3, 0, -6);
const CONFIGS = {
  [HOUND_ID]: HOUND_CONFIG,
  [FIREHOUND_ID]: FIREHOUND_CONFIG,
  [ICEHOUND_ID]: ICEHOUND_CONFIG,
  [MOONHOUND_ID]: MOONHOUND_CONFIG,
  [MUTATEDHOUND_ID]: MUTATEDHOUND_CONFIG,
} as const;

async function setup() {
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const unbindGrid = BindTileMapSize(1000);
  const area = createTestArea();
  await area.ready;
  await area.visit(position);
  const displays = new PrefabDisplayGroup(new Scene());
  const world = bindTestWorld(area.query);
  const physics = new World();
  const fx = { spawn: vi.fn(), shatter: vi.fn(), collapse: vi.fn() };
  mockWorldFx(fx);
  // src/scenePrefabs/services.ts prefabLootSpawner, over the hounds' own prefabs.
  const spawnLoot = vi.fn((prefab: string, at: ReadonlyVector3) =>
    prefabs.has(prefab) ? (prefabs.spawn(prefab, at) as never) : undefined,
  );
  const { instance: player } = createEmptyEntity('wilson');
  player.addTag('player');
  addPlayer(player);
  player.setPosition(500, 0, 500);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics,
  });
  /** Whether the whole map is ocean, as the replays switch it, or where it is. */
  let ocean: (point: { x: number }) => boolean = () => false;
  const SummonSpawn = vi.fn<(pt: Vector3) => PrefabInstance | undefined>();
  worldMap({
    IsAboveGroundAtPoint: (x, _y, _z, allow_water) => !ocean({ x }) || allow_water === true,
    IsLandTileAtPoint: x => !ocean({ x }),
    IsOceanTileAtPoint: x => ocean({ x }),
    IsVisualGroundAtPoint: x => !ocean({ x }),
    IsPassableAtPoint: (x, _y, _z, allow_water) => !ocean({ x }) || allow_water === true,
    IsOceanAtPoint: x => ocean({ x }),
    GetTile: () => WORLD_TILES.IMPASSABLE,
  });
  const houndWorld: Parameters<typeof houndPrefabs>[0] = {
    physics,
    spawnLoot,
    spawnGroundItem: vi.fn() as never,
  };
  TheWorld.AddComponent('hounded', { SummonSpawn } as never);
  prefabs.register(houndPrefabs(houndWorld));
  prefabs.register(wargletPrefabs(houndWorld));
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.hounds);
  registry.registerPrefabs(PREFAB_DEFINITIONS.houndfires);
  registry.registerPrefabs(PREFAB_DEFINITIONS.warglets);
  return {
    area,
    fetch,
    fx,
    player,
    prefabs,
    registry,
    spawnLoot,
    SummonSpawn,
    world,
    setOcean(at: typeof ocean) {
      ocean = at;
    },
    hound(id: string) {
      const inst = prefabs.get(id) ?? prefabs.instances(id).next().value;
      if (!(inst instanceof HoundInstance)) {
        throw new Error(`Expected the hound ${id} in the shared manager`);
      }
      return inst;
    },
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      player.remove();
      world.unbind();
      area.dispose();
      unbindGrid();
    },
  };
}
let stopTrace: (() => void) | undefined;
type Context = Awaited<ReturnType<typeof setup>>;

afterEach(() => {
  stopTrace?.();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([HOUND_ID, FIREHOUND_ID, ICEHOUND_ID, MOONHOUND_ID, MUTATEDHOUND_ID] as const)(
  'loads a saved %s with its tags, art and pet state, and is the same after its tile sleeps and wakes',
  async prefab => {
    const CONFIG = CONFIGS[prefab];
    const context = await setup();
    const archives = vi.spyOn(SpriteResources.prototype, 'archive');
    try {
      await context.registry.restoreAll({
        [prefab]: [
          {
            id: 'saved:hound',
            transform: { position: [3, 0, -6], rotationY: 0 },
            components: { health: { health: 70, maxhealth: CONFIG.health }, ispet: true },
          },
        ],
      });
      const inst = context.hound('saved:hound');
      const clip = () => inst.sprite.sprite.value.clip;
      expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags, 'pet_hound']));
      expect(inst.sg.stateName).toBe('idle');
      expect(clip()).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
      await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
      expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            animationArchive: CONFIG.animationArchives[0],
            buildArchives: expect.arrayContaining([CONFIG.buildArchive]),
            bank: CONFIG.bank,
          }),
        ]),
      );
      expect(context.fetch.mock.calls.flat()).toEqual(
        expect.arrayContaining(
          [CONFIG.animationArchives[0], CONFIG.buildArchive].map(archive => `/dst/data/anim/${archive}`),
        ),
      );

      // The drawn sprite takes the fade: clear on the first frame, opaque a second later.
      inst.components.spawnfader.FadeIn();
      const faded = inst.sprite.sprite.value.opacity!;
      expect(faded).toBeLessThan(0.1);
      for (let i = 0; i < 31; i++) {
        Update(1 / 30);
      }
      expect(inst.sprite.sprite.value.opacity).toBe(1);

      await context.area.visit(new Vector3(250, 0, 250));
      await vi.waitFor(() => expect(inst.status.value).toBe('asleep'));
      scheduler.advance(1);
      await context.area.visit(position);
      await vi.waitFor(() => expect(inst.status.value).toBe('active'));
      expect(clip()).toMatchObject({ name: CONFIG.clips.idle.name, loop: true });
      expect(inst.components.health.currenthealth).toBe(70);
      expect(inst.hasTag('pet_hound')).toBe(true);
    } finally {
      context.dispose();
    }
  },
);

it('spawns with c_spawn, refuses c_give, and comes back through c_save as it was', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  const ids: Record<string, string> = {};
  try {
    for (const prefab of [HOUND_ID, FIREHOUND_ID, ICEHOUND_ID, MOONHOUND_ID, MUTATEDHOUND_ID, HOUNDFIRE_ID]) {
      expect((await executeDebugCommand(`c_spawn("${prefab}")`, inventory, p => context.registry.spawn(p))).ok).toBe(
        true,
      );
      expect((await executeDebugCommand(`c_give("${prefab}")`, inventory)).ok).toBe(false);
      ids[prefab] = context.prefabs.instances(prefab).next().value!.entityId!;
    }
    const hound = context.hound(HOUND_ID),
      moonhound = context.hound(MOONHOUND_ID);
    hound.components.health.DoDelta(-30);
    context.hound(FIREHOUND_ID).components.health.DoDelta(-30);
    context.hound(ICEHOUND_ID).components.health.DoDelta(-30);
    context.hound(MUTATEDHOUND_ID).components.health.DoDelta(-30);
    hound.addTag('pet_hound');
    // The tracked references are saved by id: any persisted entity stands in for the moon base.
    moonhound.components.entitytracker.TrackEntity('moonbase', hound);

    const template = JSON.parse(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
    );
    const command = await executeDebugCommand('c_save()', inventory, undefined, () => {
      const json = serializeSave(
        template,
        {
          entities: context.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          playerTransform: { position: [3, 0, -6], rotationY: 0 },
          elapsedSeconds: scheduler.now,
        },
        SAVE_CATALOG,
      );
      entities = deserializeSave(json, SAVE_CATALOG).world.entities;
    });
    expect(command.ok).toBe(true);
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    await restored.registry.restoreAll(
      Object.fromEntries(
        [HOUND_ID, FIREHOUND_ID, ICEHOUND_ID, MOONHOUND_ID, MUTATEDHOUND_ID, HOUNDFIRE_ID].map(id => [
          id,
          entities[id] as EntitySaveRecord[],
        ]),
      ),
    );
    const firehound = restored.hound(ids[FIREHOUND_ID]),
      icehound = restored.hound(ids[ICEHOUND_ID]),
      mutatedhound = restored.hound(ids[MUTATEDHOUND_ID]);
    // A houndfire saves only where it lies, and burns again.
    const fire = restored.prefabs.get(ids[HOUNDFIRE_ID])!;
    expect(fire.position.toArray()).toEqual(position.toArray());
    expect(fire.components.burnable!.IsBurning()).toBe(true);
    expect(firehound.components.health.currenthealth).toBe(FIREHOUND_CONFIG.health - 30);
    expect(icehound.components.health.currenthealth).toBe(ICEHOUND_CONFIG.health - 30);
    expect(mutatedhound.components.health.currenthealth).toBe(MUTATEDHOUND_CONFIG.health - 30);
    expect(mutatedhound.hasTag('soulless')).toBe(true);
    expect(icehound.components.burnable!.IsBurning()).toBe(false);
    const hound = restored.hound(ids[HOUND_ID]),
      moonhound = restored.hound(ids[MOONHOUND_ID]);
    for (const inst of [hound, firehound, icehound, moonhound, mutatedhound]) {
      expect(inst.position.toArray()).toEqual(position.toArray());
    }
    expect(hound.components.health.currenthealth).toBe(HOUND_CONFIG.health - 30);
    expect(hound.hasTag('pet_hound')).toBe(true);
    expect(hound.sprite.sprite.value.clip).toMatchObject({ name: 'idle', loop: true });
    expect(moonhound.components.entitytracker.GetEntity('moonbase')).toBe(hound);
    // A graph starts in init, which taunts; only a pet's OnLoad goes on to idle.
    expect(moonhound.sprite.sprite.value.clip).toMatchObject({ name: 'taunt', loop: false });
  } finally {
    restored.dispose();
  }
});

it('spawns moonhounds at a charging base, morphs hounds and petrifies them when the charge ends off screen', async () => {
  const context = await setup();
  try {
    const base = new PrefabInstance('moonbase', new SpriteState({ name: '', none: true }));
    base.copyPosition(position);
    context.prefabs.track(base);
    base.entityId = 'base';
    base.BindWorld({});
    const spawner = addComponent(
      base as never,
      'moonbeastspawner',
      MoonBeastSpawner as never,
    ) as never as MoonBeastSpawner;
    const hound = context.prefabs.spawn(HOUND_ID, new Vector3(position.x + 2, 0, position.z)) as HoundInstance;
    hound.StopBrain('test');
    hound.sg.goToState('idle');
    hound.setRotation(90);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);

    spawner.Start();
    const pack = () => [...context.prefabs.instances(MOONHOUND_ID)] as HoundInstance[];
    scheduler.advance(spawner.period);
    // The hound is morphed where it stood; math.random(2) is 1 or 2 more at the edge of the range.
    const [morphed, ...spawned] = pack();
    expect(morphed.position.x).toBeCloseTo(position.x + 2);
    expect(morphed.rotation).toBeCloseTo(90);
    expect(morphed.sg.stateName).toBe('taunt');
    expect(hound.persists).toBe(false);
    expect(spawned.length).toBeGreaterThan(0);
    for (const inst of spawned) {
      expect(inst.GetDistanceSqToPoint(position)).toBeCloseTo(spawner.range ** 2);
      expect(inst.hasTag('NOCLICK')).toBe(true);
    }
    expect(pack().every(inst => inst.components.entitytracker.GetEntity('moonbase') === base)).toBe(true);
    scheduler.advance(1 / 30);
    expect(hound.isRemoved).toBe(true);
    for (let i = 0; i < 31; i++) {
      Update(1 / 30);
    }
    expect(spawned[0].hasTag('NOCLICK')).toBe(false);

    for (let i = 0; i < 8; i++) {
      pack().forEach(inst => inst.StopBrain('test'));
      scheduler.advance(spawner.period);
    }
    expect(pack()).toHaveLength(spawner.maxspawns);

    vi.spyOn(PrefabInstance.prototype, 'IsAsleep').mockReturnValue(true);
    spawner.Stop();
    expect(pack()).toHaveLength(0);
    scheduler.advance(spawner.period * 2);
    expect(pack()).toHaveLength(0);
  } finally {
    context.dispose();
  }
});

it('explodes into three fires that burn out, but not for a death loaded from a save', async () => {
  const context = await setup();
  try {
    const { explosion, houndfire } = FIREHOUND_CONFIG;
    const fires = () => [...context.prefabs.instances(HOUNDFIRE_ID)];
    const sound = vi.spyOn(SoundEmitter.prototype, 'PlaySound');
    const loaded = context.prefabs.spawn(FIREHOUND_ID, position) as HoundInstance;
    loaded.PushEvent('death', { cause: 'file_load' });
    expect(fires()).toHaveLength(0);
    loaded.remove();

    const inst = context.prefabs.spawn(FIREHOUND_ID, position) as HoundInstance;
    expect(inst.components.burnable).toBeUndefined();
    inst.components.health.Kill();
    expect(sound.mock.calls.filter(([path]) => path === explosion.sound)).toHaveLength(1);
    expect(fires()).toHaveLength(explosion.count);
    for (const fire of fires()) {
      expect(fire.components.burnable!.IsBurning()).toBe(true);
      expect(fire.components.burnable!.burntime).toBeGreaterThanOrEqual(houndfire.burnTime.base);
      expect(fire.components.burnable!.burntime).toBeLessThan(houndfire.burnTime.base + houndfire.burnTime.variance);
      expect(fire.persists).toBe(true);
    }
    scheduler.advance(houndfire.burnTime.base - 0.1);
    expect(fires()).toHaveLength(explosion.count);
    scheduler.advance(houndfire.burnTime.variance + 0.2);
    expect(fires()).toHaveLength(0);
  } finally {
    context.dispose();
  }
});

it('freezes what stands near as an icehound dies, but not for a death loaded from a save', async () => {
  const context = await setup();
  try {
    const { explosion } = ICEHOUND_CONFIG;
    const sound = vi.spyOn(SoundEmitter.prototype, 'PlaySound');
    const at = (units: number) => new Vector3(position.x + dstUnitsToWorld(units), 0, position.z);
    const near = context.prefabs.spawn(HOUND_ID, at(explosion.radius - 0.5)) as HoundInstance;
    const far = context.prefabs.spawn(HOUND_ID, at(explosion.radius + 0.5)) as HoundInstance;
    const resistant = context.prefabs.spawn(FIREHOUND_ID, at(-1)) as HoundInstance;
    const other = context.prefabs.spawn(ICEHOUND_ID, at(1)) as HoundInstance;
    const inst = context.prefabs.spawn(ICEHOUND_ID, position) as HoundInstance;
    expect(inst.hasTag('freezable')).toBe(false);
    inst.PushEvent('death', { cause: 'file_load' });
    expect(near.components.freezable!.coldness.value).toBe(0);
    expect(context.fx.shatter).not.toHaveBeenCalled();

    inst.components.health.Kill();
    expect(sound.mock.calls.filter(([path]) => path === explosion.sound)).toHaveLength(1);
    expect(context.fx.shatter.mock.calls).toEqual([[position, explosion.shatterFxLevel]]);
    expect(near.components.freezable!.IsFrozen()).toBe(true);
    expect(far.components.freezable!.coldness.value).toBe(0);
    // Its resistance is 4, twice the coldness of one explosion.
    expect(resistant.components.freezable!.coldness.value).toBe(explosion.coldness);
    expect(resistant.components.freezable!.IsFrozen()).toBe(false);
    expect(other.components.freezable).toBeUndefined();
    expect(inst.components.freezable).toBeUndefined();
    expect(inst.hasTag('freezable')).toBe(false);
  } finally {
    context.dispose();
  }
});

it.each([
  [HOUND_ID, FIREHOUND_ID, 0.4],
  [HOUND_ID, ICEHOUND_ID, 0.6],
  [FIREHOUND_ID, HOUND_ID, 0.4],
  [FIREHOUND_ID, ICEHOUND_ID, 0.6],
  [ICEHOUND_ID, FIREHOUND_ID, 0.4],
  [ICEHOUND_ID, HOUND_ID, 0.6],
])('a haunted %s changes into a %s, one of two, half of the time, which panics', async (prefab, changed, pick) => {
  const context = await setup();
  try {
    const inst = context.prefabs.spawn(prefab, position) as HoundInstance;
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.9);
    inst.components.hauntable.DoHaunt(context.player as never);
    expect([...context.prefabs.instances(changed)]).toHaveLength(0);
    scheduler.advance(10);

    // The chance, then the draw from the list.
    random.mockReturnValue(pick).mockReturnValueOnce(0.4);
    inst.components.hauntable.DoHaunt(context.player as never);
    const after = context.hound(changed);
    expect(context.fx.spawn).toHaveBeenCalledWith('small_puff', expect.objectContaining({ x: position.x }));
    expect(after.position.toArray()).toEqual(inst.position.toArray());
    expect(after.components.hauntable.panic).toBe(true);
    expect(inst.persists).toBe(false);
    scheduler.advance(1 / 30);
    expect(inst.isRemoved).toBe(true);
    scheduler.advance(3);
    expect(after.components.hauntable.panic).toBe(false);
  } finally {
    context.dispose();
  }
});

it('panics a haunted mutatedhound without changing it', async () => {
  const context = await setup();
  try {
    const inst = context.prefabs.spawn(MUTATEDHOUND_ID, position) as HoundInstance;
    inst.components.hauntable.DoHaunt(context.player as never);
    expect(inst.components.hauntable.panic).toBe(true);
    scheduler.advance(MUTATEDHOUND_CONFIG.tuning.HAUNT_PANIC_TIME_SMALL + 0.1);
    expect(inst.components.hauntable.panic).toBe(false);
    expect(inst.isRemoved).toBe(false);
    expect(context.fx.spawn).not.toHaveBeenCalled();
  } finally {
    context.dispose();
  }
});

it('loads a warglet with the hounds it leads, asleep and awake, and keeps them through c_spawn and c_save', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  try {
    expect((await executeDebugCommand('c_spawn("warglet")', inventory, p => context.registry.spawn(p))).ok).toBe(true);
    expect((await executeDebugCommand('c_give("warglet")', inventory)).ok).toBe(false);
    const inst = context.hound(WARGLET_ID) as WargletInstance;
    expect(inst.listTags()).toEqual(expect.arrayContaining([...WARGLET_CONFIG.tags]));
    expect(inst.scale.x).toBe(WARGLET_CONFIG.scale);
    const hound = context.prefabs.spawn(HOUND_ID, position) as HoundInstance;
    const other = context.prefabs.spawn(ICEHOUND_ID, position) as HoundInstance;
    hound.components.follower.SetLeader(inst);
    other.components.follower.SetLeader(inst);
    expect(inst.components.leader.CountFollowers()).toBe(2);
    expect(hound.components.entitytracker.GetEntity('leader')).toBe(inst);
    other.components.health.Kill();
    expect(inst.components.leader.CountFollowers()).toBe(1);
    inst.components.health.DoDelta(-100);
    inst.max_hound_spawns = 1;

    const template = JSON.parse(
      await readFile(new URL('../../../public/saves/initial-world.json', import.meta.url), 'utf8'),
    );
    const command = await executeDebugCommand('c_save()', inventory, undefined, () => {
      const json = serializeSave(
        template,
        {
          entities: context.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          playerTransform: { position: [3, 0, -6], rotationY: 0 },
          elapsedSeconds: scheduler.now,
        },
        SAVE_CATALOG,
      );
      entities = deserializeSave(json, SAVE_CATALOG).world.entities;
    });
    expect(command.ok).toBe(true);
    expect(entities[WARGLET_ID][0].components).toMatchObject({
      health: { health: WARGLET_CONFIG.health - 100 },
      leader: { followers: [hound.entityId] },
      max_hound_spawns: 1,
    });
    // The leader's death lets the hounds go.
    inst.components.health.Kill();
    expect(hound.components.follower.GetLeader()).toBeUndefined();
  } finally {
    context.dispose();
    inventory.dispose();
  }

  const restored = await setup();
  try {
    const archives = vi.spyOn(SpriteResources.prototype, 'archive');
    await restored.registry.restoreAll({
      [HOUND_ID]: entities[HOUND_ID] as EntitySaveRecord[],
      [WARGLET_ID]: entities[WARGLET_ID] as EntitySaveRecord[],
    });
    const inst = restored.hound(WARGLET_ID) as WargletInstance;
    const hound = restored.hound(HOUND_ID);
    const clip = () => inst.sprite.sprite.value.clip;
    expect(inst.position.toArray()).toEqual(position.toArray());
    expect(inst.components.health.currenthealth).toBe(WARGLET_CONFIG.health - 100);
    expect(inst.components.leader.IsFollower(hound)).toBe(true);
    expect(hound.components.follower.GetLeader()).toBe(inst);
    // OnPreLoad reads the count only of a reanimated one.
    expect(inst.max_hound_spawns).toBe(WARGLET_CONFIG.tuning.WARGLET_MAX_HOUND_AMOUNT);
    expect(clip()).toMatchObject({ name: 'taunt', loop: false });
    await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
    expect(archives.mock.calls.map(([definition]) => definition)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          bank: WARGLET_CONFIG.bank,
          buildArchives: expect.arrayContaining([WARGLET_CONFIG.buildArchive]),
        }),
      ]),
    );
    await restored.area.visit(new Vector3(250, 0, 250));
    await vi.waitFor(() => expect(inst.status.value).toBe('asleep'));
    const before = clip();
    await restored.area.visit(position);
    await vi.waitFor(() => expect(inst.status.value).toBe('active'));
    expect(clip()).toEqual(before);
  } finally {
    restored.dispose();
  }
});

it.each([HOUND_ID, WARGLET_ID])('a %s running at the shore hops into the water and swims there', async prefab => {
  const context = await setup();
  try {
    const shore = position.x + 60;
    context.setOcean(({ x }) => x > shore);
    const inst = context.prefabs.spawn(prefab, position) as HoundInstance;
    inst.StopBrain('test');
    inst.sg.goToState('idle');
    const { locomotor, amphibiouscreature } = inst.components;
    const landspeed = locomotor.runspeed;
    locomotor.GoToPoint(new Vector3(shore + 20, 0, position.z), undefined, true);
    const states = new Set<string>();
    for (let i = 0; i < 240 && !amphibiouscreature!.in_water; i++) {
      scheduler.advance(1 / 30);
      Update(1 / 30);
      states.add(inst.sg.stateName);
      // No physics world steps here: the motor moves it, in its scaled frame.
      const speed = inst.physics.GetMotorSpeed() * inst.scale.x;
      inst.setPosition(inst.position.x + speed / 30, 0, position.z);
    }
    expect([...states]).toEqual(expect.arrayContaining(['run_start', 'run', 'hop_pre']));
    expect(inst.position.x).toBeGreaterThan(shore);
    expect(inst.hasTag('swimming')).toBe(true);
    expect(inst.sg.stateName).toBe('hop_pst');
    expect(inst.sprite.sprite.value.source).toMatchObject({ bank: 'hound_water' });
    expect(locomotor.runspeed * inst.scale.x).toBeCloseTo(dstUnitsToWorld(HOUND_CONFIG.tuning.HOUND_SWIM_SPEED));
    context.setOcean(() => false);
    Update(1 / 30);
    scheduler.advance(2);
    Update(1 / 30);
    expect(inst.hasTag('swimming')).toBe(false);
    expect(locomotor.runspeed).toBeCloseTo(landspeed);
  } finally {
    context.dispose();
  }
});

type Triple = [number, number, number];
interface ReplayEntity {
  id: string;
  position: Triple;
  tags: string[];
  prefab?: string;
  health?: { dead: boolean };
  combat?: object;
  corpse?: object;
  food?: boolean;
  workable?: string;
  freezable?: boolean;
  timers?: string[];
  ageInDays?: number;
}
interface ReplayStep {
  advance?: number;
  animationDone?: string;
  brainCall?: 'ForcePetrify';
  capture?: boolean;
  componentCall?: [string, string, ...unknown[]];
  componentField?: [string, string, unknown];
  data?: Record<string, unknown>;
  dataTargets?: string[];
  event?: string;
  goToState?: string;
  locomotor?: [string, ...unknown[]];
  moveTarget?: [string, ...Triple];
  ocean?: boolean;
  random?: number;
  removeTarget?: string;
  run?: [string, string, string];
}
interface Operation {
  kind: string;
  entity?: number;
  target?: string;
  name: string;
  tick: number;
  args: unknown[];
  returns?: unknown[];
  function?: { file: string; name?: string; startLine: number };
}
interface Recording {
  scenario: {
    name: string;
    state?: { isday?: boolean };
    queries?: { freezable?: { IsFrozen: boolean }; leader?: { CountFollowers: number } };
    steps?: { run?: string[]; tag?: string }[];
    replay?: {
      startTick: number;
      stategraphOnly?: boolean;
      /** inst:GetTimeAlive() at startTick. */
      timeAlive?: number;
      random: number;
      leader?: string;
      home?: string;
      entities: ReplayEntity[];
      steps: ReplayStep[];
    };
  };
  replay?: { secondsPerTick: number; operations: Operation[] };
}
interface DeclaredFunction {
  file: string;
  name: string;
  startLine: number;
}
const declaredNames = new Map<string, string>();
const recordings = (
  await Promise.all(
    ([HOUND_ID, FIREHOUND_ID, ICEHOUND_ID, MOONHOUND_ID, MUTATEDHOUND_ID, WARGLET_ID] as const).map(async prefab => {
      const snapshot: {
        recordings: Recording[];
        declarations: { functions: DeclaredFunction[] };
        localFunctions: DeclaredFunction[];
      } = JSON.parse(
        await readFile(new URL(`../../../tools/profile/snapshots/${prefab}.json`, import.meta.url), 'utf8'),
      );
      for (const { file, name, startLine } of [...snapshot.declarations.functions, ...snapshot.localFunctions]) {
        declaredNames.set(`${file}:${startLine}`, name);
      }
      return snapshot.recordings.filter(r => r.replay).map(r => [prefab, r.scenario.name, r] as const);
    }),
  )
).flat();

/**
 * The Lua function a functionCall operation called, as luaFunction declares it. Behaviours, eater.lua and the class
 * constructors are compared by the nodes' results and the calls they make.
 */
function calledName({ function: fn, name }: Operation): string | undefined {
  if (!fn || name === '_ctor' || !/^(brains|stategraphs|prefabs)\//.test(fn.file)) {
    return undefined;
  }
  const called = fn.name ?? declaredNames.get(`${fn.file}:${fn.startLine}`) ?? `function@${fn.startLine}`;
  // A brain's methods are compared by the tree OnStart builds and the callbacks that ask the others.
  return called.includes(':') ? undefined : called;
}

/** wargbrain.lua's nodes for a "clay" warg, which are not ported: root children 2 and 8, and their conditions. */
const CLAY_NODES = [2, 8];
const CLAY_CONDITIONS = ['function@67', 'function@115'];
/** wargbrain.lua's Leash distances, which the port answers in world units. */
const LENGTH_FUNCTIONS = ['function@102', 'function@103'];
/** A node's path in the port's tree, which lacks the clay nodes; undefined for one of them. */
function portPath(prefab: string, path: string): string | undefined {
  const [root, child, ...rest] = path.split('.');
  if (prefab !== WARGLET_ID || child === undefined) {
    return path;
  }
  const missing = CLAY_NODES.filter(node => node < Number(child)).length;
  return CLAY_NODES.includes(Number(child)) ? undefined : [root, Number(child) - missing, ...rest].join('.');
}

interface FunctionCall {
  name: string;
  args: unknown[];
  returns: unknown;
  /** The transitions and clips before the call. */
  states: number;
  animations: number;
  tick: number;
  brain: boolean;
}
const isBrain = ({ function: fn }: Operation) => fn!.file.startsWith('brains/');
const trimmed = (values: unknown[]) => values.slice(0, values.findLastIndex(value => value !== null) + 1);
const rounded = (value: number) => Number(value.toFixed(4));

/** A recorded value: entities by id, positions in DST units, nil and false alike, other objects only by being there. */
function luaValue(value: unknown): unknown {
  if (value === undefined || value === false) {
    return null;
  }
  if (typeof value === 'number') {
    return rounded(value);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(luaValue);
  }
  const { kind, id, x, y, z } = value as Record<string, unknown>;
  switch (kind) {
    case 'nil':
      return null;
    case 'reference':
      return 'inst';
    case 'entity':
      return id;
    case 'Vector3':
      return [x, y, z].map(luaValue);
    case undefined:
      // SGManager adds the current state's name to an event's data.
      return plainTable(value, luaValue, 'state');
    default:
      return 'object';
  }
}
function plainTable(value: object, map: (value: unknown) => unknown, without?: string): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== without)
      .map(([key, field]) => [key, map(field)] as const)
      .filter(([, field]) => field !== null),
  );
}
/** The same of a value of the port. */
function plainValue(value: unknown, inst: PrefabInstance, idOf: (value: unknown) => string | undefined): unknown {
  const plain = (inner: unknown) => plainValue(inner, inst, idOf);
  if (typeof value !== 'object' || value === null) {
    return luaValue(value);
  }
  if (value === inst) {
    return 'inst';
  }
  if (value instanceof Vector3) {
    return value
      .clone()
      .sub(position)
      .divideScalar(WORLD_SCALE)
      .toArray()
      .map(at => luaValue(at));
  }
  if (Array.isArray(value)) {
    return value.map(plain);
  }
  return idOf(value) ?? (Object.getPrototypeOf(value) === Object.prototype ? plainTable(value, plain) : 'object');
}

type Visit = [path: string, status: string, tick: number];

/** Drives the TS hound with a scenario's steps; what it does is recorded per tick, as the Lua recording is. */
async function replay(
  context: Context,
  prefab: HoundId | typeof WARGLET_ID,
  { scenario, replay: recorded }: Recording,
) {
  const input = scenario.replay!;
  const dt = recorded!.secondsPerTick;
  const targets = new Map<string, PrefabInstance>();
  const at = (p: Triple) => new Vector3(...p).multiplyScalar(WORLD_SCALE).add(position);
  let tick = 0;
  scheduler.advance(input.startTick * dt);
  context.world.cycle.set(scenario.state?.isday === false ? 'night' : 'day');
  const worked: [string, number, number][] = [];
  const chomped: [string, unknown, number][] = [];
  const chilled: [unknown, number][] = [];
  for (const e of input.entities) {
    const entity: PrefabInstance = e.food
      ? testItem({ itemId: 'monstermeat', count: 1 })
      : e.id === 'player'
        ? context.player
        : new PrefabInstance(e.prefab ?? e.id, new SpriteState({ name: '', none: true }));
    entity.copyPosition(at(e.position));
    context.prefabs.track(entity);
    entity.entityId ??= `replay:${e.id}`;
    if (e.food) {
      (addComponent(entity as never, 'edible', Edible as never) as unknown as Edible).foodtype = 'MEAT';
    }
    e.tags.forEach(tag => entity.addTag(tag));
    if (e.health) {
      addComponent(entity, 'health', Health).SetMaxHealth(10000);
      addComponent(entity, 'combat', Combat);
    }
    if (e.workable) {
      const workable = addComponent(entity as never, 'workable', Workable as never) as unknown as Workable;
      workable.SetWorkAction(e.workable as never);
      workable.SetWorkLeft(1000);
      vi.spyOn(workable, 'WorkedBy').mockImplementation((_, amount) => {
        worked.push([e.id, amount as number, tick]);
        return undefined as never;
      });
    }
    if (e.ageInDays !== undefined) {
      vi.spyOn(addComponent(entity, 'age', Age), 'GetAgeInDays').mockReturnValue(e.ageInDays);
    }
    if (e.freezable) {
      const freezable = addComponent(entity as never, 'freezable', Freezable as never) as unknown as Freezable;
      vi.spyOn(freezable, 'AddColdness').mockImplementation(coldness => void chilled.push([[e.id, coldness], tick]));
    }
    if (e.timers) {
      const timer = addComponent(entity as never, 'timer', Timer as never) as unknown as Timer;
      e.timers.forEach(name => timer.StartTimer(name, 1000));
    }
    if (e.corpse) {
      Object.assign(entity, { IsMutating: () => false });
      entity.ListenForEvent('chomped', (_, data) => chomped.push([e.id, (data as { amount: number }).amount, tick]));
    }
    targets.set(e.id, entity);
  }
  if (!targets.has('player')) {
    // AllPlayers is empty in a scenario without a player; a ghost is not one the brain looks for.
    context.player.addTag('playerghost');
  }
  let random = input.random;
  vi.spyOn(HoundInstance.prototype, 'random').mockImplementation(() => random);
  vi.spyOn(Math, 'random').mockImplementation(() => random);

  let done = false;
  let inst: HoundInstance | undefined;
  const own = (playback: AnimPlayback) => inst === undefined || playback === inst.animstate;
  const animations: [string, string, boolean][] = [];
  // The Lua engine delivers clip completion explicitly: pause only the clip clock.
  const play = AnimPlayback.prototype.PlayAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    if (own(this)) {
      done = false;
      animations.push(['PlayAnimation', clip, loop === true]);
    }
    play.call(this, clip, loop);
    this.pause();
  });
  const push = AnimPlayback.prototype.PushAnimation;
  vi.spyOn(AnimPlayback.prototype, 'PushAnimation').mockImplementation(function (this: AnimPlayback, clip, loop) {
    animations.push(['PushAnimation', clip, loop === true]);
    push.call(this, clip, loop);
  });
  vi.spyOn(AnimPlayback.prototype, 'AnimDone').mockImplementation(() => done);
  vi.spyOn(AnimPlayback.prototype, 'resume').mockImplementation(() => {});
  const sounds: [string, number][] = [];
  const playing = new Set<string>();
  vi.spyOn(SoundEmitter.prototype, 'PlaySound').mockImplementation(((path: string, name?: string) => {
    sounds.push([path, tick]);
    playing.add(name ?? path);
  }) as never);
  vi.spyOn(SoundEmitter.prototype, 'PlayingSound').mockImplementation(name => playing.has(name));
  vi.spyOn(SoundEmitter.prototype, 'KillSound').mockImplementation(name => void playing.delete(name));
  if (input.leader) {
    const leader = targets.get(input.leader);
    vi.spyOn(Follower.prototype, 'GetLeader').mockImplementation(() => leader as never);
  }
  const states: [string, number][] = [];
  const traced: { call: LuaCall; tick: number; states: number; animations: number }[] = [];
  stopTrace = traceLuaCalls(call => traced.push({ call, tick, states: states.length, animations: animations.length }));
  const graph = StateGraphInstance.prototype as unknown as { enterState(name: string, params: unknown): void };
  const enterState = graph.enterState;
  vi.spyOn(graph, 'enterState').mockImplementation(function (this: object, name, params) {
    states.push([name, tick]);
    enterState.call(this, name, params);
  });

  inst = context.prefabs.spawn(prefab, position) as HoundInstance;
  inst.animstate.pause();
  // fncommon plays idle before the graph starts, and the recording begins with the graph.
  const before = animations.findIndex(([, clip]) => clip === 'taunt');
  animations.splice(0, before);
  traced.forEach(entry => (entry.animations -= before));
  const { combat, health } = inst.components;
  if (input.timeAlive !== undefined) {
    vi.spyOn(inst, 'GetTimeAlive').mockImplementation(() => input.timeAlive! + tick * dt);
  }
  if (inst instanceof WargletInstance) {
    vi.spyOn(inst.components.leader, 'CountFollowers').mockReturnValue(scenario.queries?.leader?.CountFollowers ?? 0);
  }
  const summons: [string, number][] = [];
  const led: unknown[] = [];
  context.SummonSpawn.mockImplementation(pt => {
    summons.push([JSON.stringify(pt.clone().sub(position).toArray()), tick]);
    return { components: { follower: { SetLeader: (leader: unknown) => led.push(leader) } } } as never;
  });
  if (scenario.queries?.freezable?.IsFrozen) {
    vi.spyOn(inst.components.freezable!, 'IsFrozen').mockReturnValue(true);
  }
  if (input.home) {
    const home = targets.get(input.home)!;
    addComponent(inst, 'homeseeker', HomeSeeker<PrefabInstance>).SetHome(home);
  }
  if (scenario.name === 'replay-pet') {
    inst.addTag('pet_hound');
  }
  const visits: Visit[] = [];
  if (input.stategraphOnly) {
    inst.StopBrain('replay');
  } else {
    const brain = inst.brain as unknown as { _Start_Internal(): void };
    const start = brain._Start_Internal.bind(brain);
    const watch = (node: BehaviourNode, path: string) => {
      const visit = node.Visit.bind(node);
      node.Visit = () => {
        visit();
        visits.push([path, String(node.status), tick]);
      };
      node.children?.forEach((child, i) => watch(child, `${path}.${i + 1}`));
    };
    vi.spyOn(brain, '_Start_Internal').mockImplementation(() => {
      start();
      watch(inst!.brain!.bt!.root, '1');
    });
    if (inst.brain!.bt) {
      watch(inst.brain!.bt.root, '1');
    }
  }
  const log = <T extends object, K extends keyof T & string>(
    target: T,
    name: K,
    value: (args: unknown[]) => unknown,
  ) => {
    const calls: [unknown, number][] = [];
    const fn = (target[name] as (...args: unknown[]) => unknown).bind(target);
    vi.spyOn(target, name as never).mockImplementation(((...args: unknown[]) => {
      calls.push([value(args), tick]);
      return fn(...args);
    }) as never);
    return calls;
  };
  const idOf = (x: unknown) => [...targets].find(([, e]) => e === x)?.[0];
  // The recording's combat only notes the hit, so nothing is told of it.
  const attacks: [unknown, number][] = [];
  vi.spyOn(combat, 'DoAttack').mockImplementation(((target: unknown) => {
    attacks.push([idOf(target), tick]);
  }) as never);
  const shares = log(combat, 'ShareTarget', ([target, range, , max]) => [
    idOf(target),
    Number(((range as number) / WORLD_SCALE).toFixed(6)),
    max,
  ]);
  // Nor does its health die of a Kill, which the brain therefore repeats.
  const kills: [unknown, number][] = [];
  vi.spyOn(health, 'Kill').mockImplementation(() => {
    kills.push([true, tick]);
  });
  const banks = log(inst.AnimState, 'SetBank', ([bank]) => bank);
  // The recording only notes the leader set.
  const leaders: [unknown, number][] = [];
  vi.spyOn(inst.components.follower, 'SetLeader').mockImplementation(leader => {
    leaders.push([idOf(leader), tick]);
  });
  const performed: [boolean, number][] = [];
  const PerformBufferedAction = inst.PerformBufferedAction.bind(inst);
  vi.spyOn(inst, 'PerformBufferedAction').mockImplementation(() => {
    const result = PerformBufferedAction();
    performed.push([Boolean(result), tick]);
    return result;
  });
  // replay.lua: a replay action is already within reach, so the locomotor hands it to the entity at once.
  vi.spyOn(inst.components.locomotor, 'PushAction').mockImplementation(action =>
    inst!.PushBufferedAction(action as never),
  );
  const removed: number[] = [];
  inst.onRemove(() => removed.push(tick));
  const tests: unknown[] = [];

  for (const step of input.steps) {
    if (step.advance) {
      for (let i = 0; i < step.advance; i++) {
        tick++;
        // update.lua: the scheduler, stategraph and brain ticks, and the locomotor's OnUpdate.
        scheduler.advance((input.startTick + tick) * dt - scheduler.now);
        Update(dt);
        if (!inst.isRemoved) {
          // The recording's Physics does not move the inst.
          inst.copyPosition(position);
        }
      }
    } else if (step.goToState) {
      inst.sg.goToState(step.goToState as 'reanimate', step.data as never);
    } else if (step.event) {
      const data = step.data && { ...step.data };
      for (const key of step.dataTargets ?? []) {
        data![key] = targets.get(String(data![key]));
      }
      inst.PushEvent(step.event as never, data as never);
    } else if (step.animationDone) {
      done = true;
      inst.PushEvent(step.animationDone);
    } else if (step.moveTarget) {
      const [id, ...to] = step.moveTarget;
      // A traced position is the target's own vector: keep what the function returned.
      for (const { call } of traced) {
        if (call.returns instanceof Vector3) {
          call.returns = call.returns.clone();
        }
      }
      targets.get(id)!.copyPosition(at(to));
    } else if (step.removeTarget) {
      targets.get(step.removeTarget)!.remove();
    } else if (step.random !== undefined) {
      random = step.random;
    } else if (step.brainCall) {
      (inst.brain as unknown as { ForcePetrify(): void })[step.brainCall]();
    } else if (step.componentField) {
      const [, , value] = step.componentField;
      combat.lastwasattackedtime = value === 'now' ? scheduler.now : (value as number);
    } else if (step.ocean !== undefined) {
      const { ocean } = step;
      context.setOcean(() => ocean);
    } else if (step.componentCall?.[0] === 'amphibiouscreature') {
      inst.components.amphibiouscreature!.OnUpdate(0);
    } else if (step.componentCall) {
      const [, , name, target] = step.componentCall;
      inst.components.entitytracker.TrackEntity(name as string, targets.get(target as string)!);
    } else if (step.locomotor) {
      const [method, ...args] = step.locomotor;
      (inst.components.locomotor as never as Record<string, (...args: unknown[]) => void>)[method](...args);
    } else if (step.run) {
      tests.push(inst.components.sleeper.sleeptestfn(inst as never, 'night'));
    } else {
      throw new Error(`Unknown step ${JSON.stringify(step)}`);
    }
  }
  return {
    inst,
    tick,
    traced,
    idOf,
    states,
    animations,
    sounds,
    attacks,
    shares,
    kills,
    banks,
    summons,
    led,
    leaders,
    performed,
    removed,
    tests,
    visits,
    worked,
    chomped,
    chilled,
  };
}

/**
 * The same values in the same order, each within two ticks of Lua's: a state entered a tick apart and its own frame a
 * tick apart add up.
 */
function expectNear(actual: readonly [unknown, number][], expected: readonly [unknown, number][], within = 2) {
  expect(actual.map(([value]) => value)).toEqual(expected.map(([value]) => value));
  actual.forEach(([value, at], i) =>
    expect(
      Math.abs(at - expected[i][1]),
      `${JSON.stringify(value)} at ${at}, Lua ${expected[i][1]}`,
    ).toBeLessThanOrEqual(within),
  );
}

/**
 * Each node's results in order, without the repeats of a node that goes on giving the same one. READY is no result: a
 * priority node that is visited before its period is due has chosen no child, which depends on the tick it starts on.
 */
function results(visits: readonly Visit[], last: number): Record<string, string[]> {
  const nodes: Record<string, string[]> = {};
  for (const [path, status, tick] of visits) {
    if (tick <= last && status !== 'READY' && nodes[path]?.at(-1) !== status) {
      (nodes[path] ??= []).push(status);
    }
  }
  return nodes;
}

it.each(recordings)('replays %s %s as the Lua recording does', async (prefab, name, recording) => {
  const context = await setup();
  try {
    const run = await replay(context, prefab, recording);
    const { operations } = recording.replay!;
    const self = operations.find(o => o.kind === 'transition')!.entity;
    const own = operations.filter(o => o.entity === self);
    const calls = (target: string, ...names: string[]) =>
      own.filter(o => o.kind === 'call' && o.target === target && names.includes(o.name));
    // Lua's timeouts and timeline frames compare float sums of dt, which reach a frame's time on its tick or the next;
    // stategraph.ts compares them with an epsilon, on the tick. The order holds.
    expectNear(
      run.states,
      own.filter(o => o.kind === 'transition').map(o => [o.name, o.tick]),
    );
    expect(run.animations).toEqual(
      calls('AnimState', 'PlayAnimation', 'PushAnimation').map(o => [o.name, o.args[0], o.args[1] === true]),
    );
    const id = (value: unknown) => (value as { id?: string } | undefined)?.id ?? value;
    // Sounds and hits on the last ticks may fall on either side of the replay's end.
    const expectNearToEnd = (actual: [unknown, number][], expected: [unknown, number][]) => {
      const both = Math.min(actual.length, expected.length);
      for (const [value, at] of [...actual.slice(both), ...expected.slice(both)]) {
        expect(at, `${value} on one side only`).toBeGreaterThanOrEqual(run.tick - 3);
      }
      expectNear(actual.slice(0, both), expected.slice(0, both));
    };
    expectNearToEnd(
      run.sounds,
      calls('SoundEmitter', 'PlaySound').map(o => [o.args[0], o.tick]),
    );
    expectNearToEnd(
      run.attacks,
      calls('components.combat', 'DoAttack').map(o => [id(o.args[0]), o.tick]),
    );
    expectNear(
      run.shares,
      calls('components.combat', 'ShareTarget').map(o => [[id(o.args[0]), o.args[1], o.args[2]], o.tick]),
    );
    expectNear(
      run.worked.map(([target, amount, at]) => [[target, amount], at]),
      own
        .filter(o => o.kind === 'call' && o.name === 'WorkedBy')
        .map(o => [[o.target!.split('.')[1], o.args[1]], o.tick]),
    );
    expectNear(
      run.chilled,
      own
        .filter(o => o.kind === 'call' && o.name === 'AddColdness')
        .map(o => [[o.target!.split('.')[1], o.args[0]], o.tick]),
    );
    expectNear(
      run.banks,
      calls('AnimState', 'SetBank').map(o => [o.args[0], o.tick]),
    );
    expectNear(
      run.summons,
      calls('TheWorld.components.hounded', 'SummonSpawn').map(o => [JSON.stringify(o.args[0]), o.tick]),
    );
    expect(run.led).toEqual(calls('spawned.follower', 'SetLeader').map(() => run.inst));
    expect(context.fx.spawn.mock.calls.filter(([fx]) => fx === 'splash_green')).toHaveLength(
      operations.filter(o => o.name === 'SpawnPrefab' && o.args[0] === 'splash_green').length,
    );
    expectNear(
      run.kills,
      calls('components.health', 'Kill').map(o => [true, o.tick]),
    );
    expectNear(
      run.performed,
      own.filter(o => o.kind === 'actionResult').map(o => [o.args[0] === true, o.tick]),
    );
    // The recording's Remove leaves the inst in place, so only the first one counts.
    const last = run.removed.length ? run.removed[0] - 2 : run.tick - 1;
    expectNear(
      run.removed.map(at => ['Remove', at]),
      calls('inst', 'Remove')
        .slice(0, 1)
        .map(o => ['Remove', o.tick]),
    );

    // brain.lua: what each node of the tree answered, in its order; a brain tick may fall a tick either way.
    const visits = own
      .filter(o => o.kind === 'visit')
      .flatMap(o => {
        const { path, after } = o.args[0] as { path: string; after: string };
        const ported = portPath(prefab, path);
        return ported === undefined ? [] : [[ported, after, o.tick] as Visit];
      });
    expect(results(run.visits, last)).toEqual(results(visits, last));

    if (prefab !== HOUND_ID && prefab !== MOONHOUND_ID) {
      // Function level. The stategraph's and the prefab's calls: the same functions in the same order, between the same
      // transitions and clips, with the same arguments and returns.
      const plain = (value: unknown) => plainValue(value, run.inst, run.idOf);
      const luaCalls: FunctionCall[] = [];
      let states = 0;
      let animations = 0;
      for (const o of own) {
        if (o.kind === 'transition') {
          states++;
        } else if (o.target === 'AnimState' && ['PlayAnimation', 'PushAnimation'].includes(o.name)) {
          animations++;
        } else if (o.kind === 'functionCall' && calledName(o) !== undefined) {
          const called = calledName(o)!;
          if (prefab === WARGLET_ID && isBrain(o) && CLAY_CONDITIONS.includes(called)) {
            continue;
          }
          const returns = called === 'spawn_electrocute_fx' ? null : luaValue(o.returns?.[0]);
          const args = trimmed(o.args.map(luaValue));
          luaCalls.push({ name: called, args, returns, states, animations, tick: o.tick, brain: isBrain(o) });
        }
      }
      const recordedNames = new Set(luaCalls.map(call => call.name));
      const brainNames = new Set(luaCalls.filter(call => call.brain).map(call => call.name));
      const portCalls: FunctionCall[] = run.traced
        .filter(({ call }) => recordedNames.has(call.name))
        .map(({ call, ...at }) => ({
          ...at,
          name: call.name,
          args: trimmed(call.args.map(plain)),
          returns: plain(LENGTH_FUNCTIONS.includes(call.name) ? (call.returns as number) / WORLD_SCALE : call.returns),
          brain: brainNames.has(call.name),
        }));
      const ended = (call: FunctionCall) => call.tick <= last;
      const graphCalls = (calls: FunctionCall[]) =>
        calls.filter(call => !call.brain && ended(call)).map(({ tick: _tick, brain: _brain, ...call }) => call);
      expect(graphCalls(portCalls)).toEqual(graphCalls(luaCalls));
      // The brain's: what each function was asked and answered, in its order, without the repeats of an unchanged answer.
      const answers = (calls: FunctionCall[]) => {
        const byName: Record<string, unknown[]> = {};
        for (const { name: called, args, returns } of calls.filter(call => call.brain && ended(call))) {
          const list = (byName[called] ??= []);
          if (JSON.stringify(list.at(-1)) !== JSON.stringify([args, returns])) {
            list.push([args, returns]);
          }
        }
        return byName;
      };
      expect(answers(portCalls)).toEqual(answers(luaCalls));
    }

    if (name === 'replay-pet') {
      expect(run.tests).toEqual([true]);
    } else if (name === 'replay-chomp') {
      expect(run.chomped.map(([target, amount]) => [target, amount])).toEqual([
        ['carcass', prefab === WARGLET_ID ? WARGLET_CONFIG.chompPower : 1],
        ['carcass', prefab === WARGLET_ID ? WARGLET_CONFIG.chompPower : 1],
      ]);
    } else if (name === 'replay-startfollowing') {
      expect(run.leaders.map(([leader]) => leader)).toEqual(['warg']);
    } else if (name === 'replay-death') {
      expect(context.spawnLoot).toHaveBeenCalled();
      expect(context.fx.shatter).toHaveBeenCalledTimes(calls('components.freezable', 'SpawnShatterFX').length);
    } else if (name === 'replay-charge') {
      expect(context.fx.spawn.mock.calls[0]).toEqual([
        'mining_fx',
        new Vector3(position.x + dstUnitsToWorld(2), 0, position.z),
      ]);
    } else if (name.startsWith('replay-moontransformed')) {
      expect(context.fx.spawn.mock.calls.map(([fx]) => fx)).toEqual(
        name === 'replay-moontransformed' ? ['small_puff'] : [],
      );
    }
  } finally {
    context.dispose();
  }
});
