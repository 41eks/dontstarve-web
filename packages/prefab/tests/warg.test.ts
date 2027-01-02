import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { World } from 'cannon-es';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { expectNear } from '../../../tests/fixtures/luaReplay';
import { addPlayer } from '../../../tests/fixtures/mockAllPlayers';
import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import '../../../tests/fixtures/resetAnimationAssets';
import { recordedScene, sceneLines, traceScene, type Watched } from '../../../tests/fixtures/sceneReplay';
import { testInventoryStore } from '../../../tests/fixtures/testInventory';
import { createTestArea } from '../../../tests/fixtures/tileMapFixture';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { dstUnitsToWorld } from '../../animation/src/units';
import { Age } from '../../componets/src/age';
import { Burnable } from '../../componets/src/burnable';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { Hounded } from '../../componets/src/hounded';
import { LootDropper } from '../../componets/src/lootdropper';
import { PropHider } from '../../componets/src/prophider';
import { Sleeper } from '../../componets/src/sleeper';
import { BindTileMapSize } from '../../componets/src/tileManager';
import { burnFxPrefabs } from '../src/burnFx';
import { addComponent } from '../src/components';
import { WARG_CONFIG as CONFIG } from '../src/generated/warg.schema';
import { type HoundInstance, houndPrefabs } from '../src/hound';
import { createEmptyEntity, PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import { TheWorld } from '../src/TheWorld';
import { WARG_ID, type WargInstance, wargPrefabs } from '../src/warg';
import { worldFxPrefabs } from '../src/world_fx';

const position = new Vector3(3, 0, -6);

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
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: area.query,
    physics: new World(),
  });
  const loot: string[] = [];
  mockItemSpawner(prefab => void loot.push(prefab));
  TheWorld.AddComponent(
    'hounded',
    new Hounded({ has_ocean: false, getSeason: () => 'autumn', isPointNearHole: () => false }),
  );
  prefabs.register(wargPrefabs());
  prefabs.register(houndPrefabs());
  prefabs.register(burnFxPrefabs());
  prefabs.register(worldFxPrefabs());
  const { instance: player } = createEmptyEntity('wilson');
  player.addTag('player');
  player.setPosition(500, 0, 500);
  addComponent(player as PrefabInstance, 'age', Age);
  addComponent(player as PrefabInstance, 'health', Health, undefined).SetMaxHealth(1000);
  addComponent(player as PrefabInstance, 'combat', Combat);
  addPlayer(player);
  prefabs.track(player as PrefabInstance);
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.wargs);
  registry.registerPrefabs(PREFAB_DEFINITIONS.hounds);
  return {
    area,
    fetch,
    loot,
    player,
    prefabs,
    registry,
    spawn: () => prefabs.spawn(WARG_ID, position) as WargInstance,
    /** Where a scene has the player, in DST units from the warg. */
    hunterAt: (x: number) => player.setPosition(position.x + dstUnitsToWorld(x), 0, position.z),
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      world.unbind();
      area.dispose();
      unbindGrid();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// First: what an earlier test left loading is not asked for again.
it('loads a warg with its art and its pack, and is the same after its tile sleeps and wakes', async () => {
  const context = await setup();
  try {
    await context.registry.restoreAll({
      hound: [
        {
          id: 'saved:hound',
          prefab: 'hound',
          transform: { position: [5, 0, -6], rotationY: 0 },
          components: { health: { health: 70, maxhealth: 150 } },
        },
      ],
      [WARG_ID]: [
        {
          id: 'saved:warg',
          prefab: WARG_ID,
          transform: { position: [3, 0, -6], rotationY: 0 },
          components: { health: { health: 900, maxhealth: CONFIG.health }, leader: { followers: ['saved:hound'] } },
        },
      ],
    } as never);
    const inst = context.prefabs.get('saved:warg') as WargInstance;
    const hound = context.prefabs.get('saved:hound') as HoundInstance;
    const check = () => {
      expect(inst.sprite.sprite.value.clip).toMatchObject({ name: 'idle_loop', loop: true });
      expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags]));
      expect(inst.components.health.currenthealth).toBe(900);
      expect(hound.components.follower.GetLeader()).toBe(inst);
    };
    check();
    await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining(CONFIG.animationArchives.map(archive => `/dst/data/anim/${archive}`)),
    );
    await context.area.visit(new Vector3(400, 0, 400));
    expect(inst.IsAsleep()).toBe(true);
    await context.area.visit(position);
    expect(inst.IsAsleep()).toBe(false);
    check();
  } finally {
    context.dispose();
  }
});

/** What both sides tell of an entity beside its spawn and its states. */
const WATCHED: readonly Watched[] = [
  ['prophider:HideWithProp', PropHider, 'HideWithProp', inst => (inst as WargInstance).components.prophider],
  ['prophider:ShowFromProp', PropHider, 'ShowFromProp', inst => (inst as WargInstance).components.prophider],
  ['sleeper:AddSleepiness', Sleeper, 'AddSleepiness', inst => inst.components.sleeper],
  ['lootdropper:DropLoot', LootDropper, 'DropLoot', inst => inst.components.lootdropper],
  ['burnable:Ignite', Burnable, 'Ignite', inst => inst.components.burnable],
  ['burnable:SetBurnTime', Burnable, 'SetBurnTime', inst => inst.components.burnable],
  ['burnable:ExtendBurning', Burnable, 'ExtendBurning', inst => inst.components.burnable],
  ['Remove', PrefabInstance, 'remove', inst => inst],
];
/** Until when the scene is compared: then its creatures hunt, each as its own rolls have it. */
const ENDS: Record<string, number> = { 'warg-ambushes': 260, 'warg-stays-hidden': 109 };

it.each([
  'warg-ambushes',
  'warg-stays-hidden',
  'warg-asleep',
  'warg-feasts',
  'warg-looted',
  'warg-pack-dies',
  'warg-dies-burning',
])('goes as recorded: %s', async name => {
  const scene = await recordedScene(WARG_ID, name);
  const end = ENDS[name] ?? Infinity;
  const context = await setup();
  try {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const warg = context.spawn();
    context.hunterAt(name === 'warg-ambushes' || name === 'warg-stays-hidden' ? 40 : 60);
    const entities: [string, PrefabInstance][] = [
      ['subject', warg],
      ['hunter', context.player],
    ];
    if (name === 'warg-pack-dies') {
      const at = position.clone().add(new Vector3(dstUnitsToWorld(-4), 0, 0));
      entities.push(['hound', context.prefabs.spawn('hound', at)!]);
    }
    // Where the brains go is wargbrain's and houndbrain's: here they stand still.
    entities.forEach(([, inst]) => inst.StopBrain?.('test'));
    const { prophider } = warg.components;
    if (prophider) {
      // The time the recorded one drew for its next look.
      const times = [5, ...Array(20).fill(6)];
      if (name === 'warg-ambushes') {
        const shown = scene.operations.find(op => op.name === 'prophider:ShowFromProp')!.tick;
        times[0] = (shown - 5 - 0.5) / 30;
      }
      vi.spyOn(prophider, 'GenerateHideTime').mockImplementation(() => times.shift()!);
    }
    const { lines, advance } = traceScene(WATCHED, entities);
    const named = (id: string) => entities.find(([known]) => known === id)![1];
    const states: unknown[] = [];
    for (const step of scene.steps) {
      const [[kind, value]] = Object.entries(step) as [string, unknown][];
      const list = value as never[];
      if (kind === 'advance') {
        advance(value as number);
      } else if (kind === 'save') {
        expect(warg.GetPersistData().prophider).toEqual({ hiding: true, counter: 10 });
      } else if (kind === 'load') {
        warg.SetPersistData(list[1]);
      } else if (kind === 'push') {
        warg.PushEvent('spawnedforhunt', list[2]);
      } else if (kind === 'moveTo') {
        context.hunterAt(list[1]);
      } else if (kind === 'ignite') {
        warg.components.burnable.Ignite(undefined, context.player as never);
      } else if (kind === 'hit') {
        named(list[0]).components.combat!.GetAttacked(context.player as never, list[2]);
      } else if (kind === 'component' && list[2] === 'SetLeader') {
        (named('hound') as HoundInstance).components.follower.SetLeader(warg);
      } else if (kind === 'component') {
        prophider.ShowFromProp();
      } else {
        throw new Error(`Unknown step ${kind}`);
      }
      states.push(warg.isValid() ? [prophider.hiding, prophider.counter, warg.numfollowercorpses] : undefined);
    }
    const first = scene.operations.findIndex(op => op.kind === 'step');
    const ofPack = (entity: string) => /^(subject|hound(#\d+)?)$/.test(entity.split(' ')[0]);
    const tells = ([text, tick]: readonly [string, number]) => tick <= end && !/ state (idle|taunt|run\w*)$/.test(text);
    expectNear(
      lines.filter(([text]) => ofPack(text)).filter(tells),
      sceneLines({ ...scene, operations: scene.operations.slice(first + 1) }, WATCHED, ofPack).filter(tells),
    );
    expect(states).toEqual(
      scene.states!.map(({ entities: [{ fields }] }) =>
        fields
          ? [fields['components.prophider.hiding'], fields['components.prophider.counter'], fields.numfollowercorpses]
          : undefined,
      ),
    );
    if (name === 'warg-dies-burning') {
      // Its fire outlasts its death.
      expect(context.loot).not.toContain('monstermeat');
    }
  } finally {
    context.dispose();
  }
});

it('lies in wait while its tile sleeps, and looks for its hunter again once it wakes', async () => {
  const context = await setup();
  try {
    // It looks every 6 s.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    await context.registry.restoreAll({
      [WARG_ID]: [
        {
          id: 'saved:warg',
          prefab: WARG_ID,
          transform: { position: [3, 0, -6], rotationY: 0 },
          components: { health: { health: 900, maxhealth: CONFIG.health }, prophider: { hiding: true, counter: 2 } },
        },
      ],
    } as never);
    const inst = context.prefabs.get('saved:warg') as WargInstance;
    const { prophider } = inst.components;
    expect([inst.inlimbo, prophider.counter]).toEqual([true, 2]);
    await context.area.visit(new Vector3(400, 0, 400));
    scheduler.advance(60);
    expect([prophider.hiding, prophider.counter]).toEqual([true, 2]);
    await context.area.visit(position);
    scheduler.advance(6.1);
    expect([prophider.hiding, prophider.counter]).toEqual([true, 1]);
    // Nobody came: it shows itself.
    scheduler.advance(6.1);
    expect([inst.inlimbo, prophider.hiding, inst.sg.stateName]).toEqual([false, undefined, 'spawn_shake']);
  } finally {
    context.dispose();
  }
});

it('spawns with c_spawn, refuses c_give, and comes back through c_save with its ambush', async () => {
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const context = await setup();
  let entities: Record<string, readonly EntitySaveRecord[]> = {};
  try {
    const spawn = await executeDebugCommand(`c_spawn("${WARG_ID}")`, inventory, p => context.registry.spawn(p));
    expect(spawn.ok).toBe(true);
    expect((await executeDebugCommand(`c_give("${WARG_ID}")`, inventory)).ok).toBe(false);
    const warg = [...context.prefabs.instances(WARG_ID)][0] as WargInstance;
    warg.components.health.SetVal(1234);
    warg.components.prophider.HideWithProp(undefined, 7);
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
    await restored.registry.restoreAll({ [WARG_ID]: entities[WARG_ID] } as never);
    const warg = [...restored.prefabs.instances(WARG_ID)][0] as WargInstance;
    expect(warg.entityId).toBe(entities[WARG_ID][0].id);
    expect(warg.position.toArray()).toEqual(position.toArray());
    expect(warg.components.health.currenthealth).toBe(1234);
    expect([warg.components.prophider.hiding, warg.components.prophider.counter]).toEqual([true, 7]);
    warg.components.prophider.ShowFromProp();
    expect(warg.sprite.sprite.value.clip).toMatchObject({ name: CONFIG.clips.spawn_shake.name, loop: false });
  } finally {
    restored.dispose();
  }
});
