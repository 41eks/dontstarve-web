import { loadSavedInventory } from '../../src/save/inventoryState';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { testItem } from '../fixtures/testInventory';
import { INVENTORY_ITEM_SPECS } from '../../src/inventoryItems';
import { smallHash } from '../../packages/animation/src/animationAssets';
import { performPickupAction } from '../../packages/stategraphs/src/pickup';
import { StateGraphInstance } from '../../packages/stategraphs/src/stategraph';
import type { PigmanGraph } from '../../packages/stategraphs/src/SGpig';
import { AnimPlayback } from '../../packages/componets/src/animPlayback';
import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';

import { strFromU8, unzipSync } from 'fflate';
import { Scene, Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { BindTileMapSize, TileTracker } from '../../packages/componets/src/tileManager';
import { SetWerePig, pigmanRegistration, PigmanInstance } from '../../packages/prefab/src/pigman';
import { PIGMAN_CONFIG as CONFIG } from '../../packages/prefab/src/generated/pigman.schema';
import { MOONPIG_CONFIG as MOONPIG } from '../../packages/prefab/src/generated/moonpig.schema';
import { PrefabEntityManager, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import { bindTestWorld } from '../fixtures/worldContentFixture';
import { BufferedAction } from '../../packages/stategraphs/src/bufferedaction';
import { traceLuaCalls, type LuaCall } from '../../packages/componets/src/luaTrace';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { registerPrefabFamily } from '../../src/scenePrefabs/registry';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { createClusterSaveZip } from '../../src/save/download';
import { serializeSave } from '../../src/save/serialize';
import { declaredAnimState, overrideArchives } from '../fixtures/animStateFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';

const ID = CONFIG.prefab;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const spawnPosition = new Vector3(120, 0, -80);

let unbindMap: () => void;
beforeEach(() => {
  unbindMap = BindTileMapSize(2 ** 13);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url)))),
  );
});
afterEach(() => {
  unbindMap();
  vi.unstubAllGlobals();
});

function setup() {
  const scene = new Scene();
  const displays = new PrefabDisplayGroup(scene);

  const active = createSignal(true);
  const sources = bindTestWorld();
  const bag = createPickupInventory();
  const physics = new World();
  const originTile = new TileTracker(() => new Vector3()).tile.value;
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    physics,
    tickingarea: tile => createMemo(() => active.get() && tile.get() !== originTile),
  });
  const registry = new EntityRegistry([], prefabs, () => spawnPosition);
  const world = {
    restoreItem: bag.entities.restore.bind(bag.entities),
    FindVisualNodeAtPoint: () => ({ node: undefined, index: 0 }),
  };
  registerPrefabFamily({ prefabs, registry }, pigmanRegistration, world);
  return {
    active,

    physics,
    definition: pigmanRegistration.create(world)[ID],
    prefabs,
    registry,
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      bag.dispose();
      sources.unbind();
    },
  };
}

function getPigman(value: PrefabInstance | undefined): PigmanInstance {
  if (!(value instanceof PigmanInstance)) {
    throw new Error('The pigman is missing');
  }
  return value;
}

it('loads the forest record and restores the four-faced saved build on tile wake', async () => {
  const world = setup();
  try {
    const {
      world: { entities },
    } = JSON.parse(await readFile(new URL('../../public/saves/Cluster_1/Master.json', import.meta.url), 'utf8'));
    const record: EntitySaveRecord = entities.pigman.find(
      (r: EntitySaveRecord) => Object.keys(r.components.inventory?.items ?? {}).length > 0,
    );
    await world.registry.restoreAll({ [ID]: [record] });
    const inst = getPigman(world.prefabs.get(record.id));
    for (let i = 0; i < 2; i++) {
      await prefabDisplay(inst.transform.model)!.artLoaded();
      expect(prefabDisplay(inst.transform.model)!.resolveFrame().length).toBeGreaterThan(0);
      expect(inst.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags.filter(tag => tag !== '_named')]));
      expect(inst.sprite.sprite.value).toMatchObject({
        clip: { name: 'idle_loop', loop: true },
        source: { bank: CONFIG.bank, buildArchive: record.components.build + '.zip' },
      });
      expect(inst.GetPersistData()).toMatchObject(record.components);
      if (i === 0) {
        world.active.set(false);
        await settle();
        expect(inst.status.value).toBe('asleep');
        world.active.set(true);
        await settle();
      }
    }
    for (const archive of [...CONFIG.animations, record.components.build + '.zip', CONFIG.token + '.zip']) {
      expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/dst/data/anim/' + archive));
    }
  } finally {
    world.dispose();
  }
});
type Operation = {
  kind: string;
  name: string;
  tick: number;
  args: unknown[];
  returns: unknown[];
  function?: { name: string };
};
type Step = {
  advance?: number;
  event?: 'cheer' | 'win_yotb';
  goToState?: 'funnyidle' | 'chop' | 'dropitem' | 'attack' | 'eat';
  animationDone?: string;
  locomotor?: ['WalkInDirection', number];
  bufferedAction?: { name: 'PICKUP' };
  removeTarget?: string;
};
type Recording = {
  scenario: {
    name: string;
    replay?: {
      steps: Step[];
      entities: { position: [number, number, number] }[];
      startTick: number;
      stategraphOnly: boolean;
    };
  };
  replay?: { operations: Operation[]; secondsPerTick: number };
};
const { recordings } = JSON.parse(
  await readFile(new URL('../../tools/profile/snapshots/pigman.json', import.meta.url), 'utf8'),
) as { recordings: Recording[] };
/** The normal pig's replays; the werepig's are named replay-*. */
const normalReplays = recordings.filter(r => r.replay && !r.scenario.name.startsWith('replay-'));
it.each(normalReplays.map(r => [r.scenario.name, r] as const))('replays Lua pigman %s', async (name, recording) => {
  const world = setup();
  const input = recording.scenario.replay!;
  const { operations, secondsPerTick: dt } = recording.replay!;
  const calls: LuaCall[] = [];
  const order: string[] = [];
  const stop = traceLuaCalls(call => {
    calls.push(call);
    order.push(call.name);
  });
  const fruit = testItem({ itemId: 'carrot', count: 1 });
  try {
    scheduler.advance(input.startTick * dt);
    const transition = vi.spyOn(StateGraphInstance.prototype, 'goToState');
    const { PlayAnimation } = AnimPlayback.prototype;
    const play = vi.spyOn(AnimPlayback.prototype, 'PlayAnimation').mockImplementation(function (
      this: AnimPlayback,
      ...args
    ) {
      order.push(args[0]);
      PlayAnimation.apply(this, args);
      this.pause();
    });
    const push = vi.spyOn(AnimPlayback.prototype, 'PushAnimation');
    await world.registry.spawn(ID);
    const inst = getPigman([...world.prefabs.instances(ID)][0]);
    const offset = new Vector3(...input.entities[0].position)
      .multiplyScalar(dstUnitsToWorld(1))
      .add(inst.getPosition());
    fruit.setPosition(offset.x, offset.y, offset.z);
    if (name.startsWith('were')) {
      transition.mockClear();
      SetWerePig(inst);
    }
    vi.spyOn(inst, 'random').mockReturnValue(0.5);
    // A stategraph-only recording runs without a brain; BrainManager would otherwise update it on each tick.
    if (input.stategraphOnly) {
      inst.StopBrain('replay');
    }
    const hits: number[] = [];
    const doAttack = inst.components.combat.DoAttack.bind(inst.components.combat);
    vi.spyOn(inst.components.combat, 'DoAttack').mockImplementation((...args) => {
      hits.push(tick);
      return doAttack(...args);
    });
    const perform = inst.PerformBufferedAction.bind(inst);
    const commits: number[] = [];
    const commit = vi.spyOn(inst, 'PerformBufferedAction').mockImplementation(() => {
      commits.push(tick);
      return perform();
    });
    const visits: string[] = [];
    let tick = 0;
    for (const step of input.steps) {
      if (step.advance) {
        for (let i = 0; i < step.advance; i++) {
          tick++;
          scheduler.advanceTo((input.startTick + tick) * dt);
          if (!input.stategraphOnly) {
            if (operations.some(op => op.tick === tick && op.kind === 'visit' && op.name === 'Wander')) {
              const nodes = [inst.brain!.bt!.root];
              for (const current of nodes) {
                nodes.push(...(current.children ?? []));
              }
              const node = nodes.find(child => child.name === 'Wander');
              visits.push(node?.lastresult ?? '');
            }
          }
        }
      } else if (step.event) {
        inst.PushEvent(step.event);
      } else if (step.locomotor) {
        inst.components.locomotor.WalkInDirection(step.locomotor[1]);
      } else if (step.goToState) {
        (inst.sg as PigmanGraph).goToState(step.goToState as 'eat');
      } else if (step.animationDone) {
        if (step.animationDone === 'animqueueover') {
          vi.spyOn(inst.animstate, 'AnimDone').mockReturnValueOnce(true);
          inst.PushEvent('animqueueover');
          continue;
        }
        if (inst.animstate.animation.value.loop) {
          // The recording calls the looping idle done; a clip that loops is already playing again by the tick.
          vi.spyOn(inst.animstate, 'AnimDone').mockReturnValueOnce(true);
        }
        inst.animstate.resume();
        inst.animstate.SetTime(inst.animstate.length - dt / 2);
      } else if (step.bufferedAction) {
        inst.PushBufferedAction(
          new BufferedAction(
            step.bufferedAction.name,
            () => performPickupAction(fruit, inst),
            () => fruit.isValid(),
            { target: fruit, doer: inst },
          ),
        );
      } else if (step.removeTarget) {
        fruit.remove();
      }
    }
    const expected = operations.filter(o => o.kind === 'transition').map(o => o.name);
    // startAction enters its destination directly in the TS stategraph.
    const actual = transition.mock.calls.map(([state]) => state);
    if (input.steps.some(s => s.bufferedAction)) {
      expect(inst.sg.getActionState(new BufferedAction('PICKUP', () => true))).toBe('pickup');
      expect(commits).toEqual(operations.filter(op => op.kind === 'actionCommit').map(op => op.tick));
      expect(commit.mock.results[0]?.value === true).toBe(operations.find(o => o.kind === 'actionResult')?.args[0]);
    }
    if (name === 'jobs') {
      expect(commits).toEqual([15, 29]);
    }
    if (name === 'were-action') {
      expect(commits).toEqual([22]);
    }
    expect(actual).toEqual(expected.filter(state => state !== 'pickup'));
    expect(play.mock.calls.slice(1).map(([clip, loop]) => [clip, !!loop])).toEqual(
      operations.filter(o => o.name === 'PlayAnimation').map(o => [o.args[0], !!o.args[1]]),
    );
    expect(push.mock.calls.map(([clip, loop]) => [clip, !!loop])).toEqual(
      operations.filter(o => o.name === 'PushAnimation').map(o => [o.args[0], !!o.args[1]]),
    );
    expect(hits).toEqual(operations.filter(o => o.name === 'DoAttack').map(o => o.tick));
    expect(visits).toEqual(
      operations
        .filter(o => o.kind === 'visit' && o.name === 'Wander')
        .map(o => (o.args[0] as { after: string }).after),
    );
    const names = ['GetTraderFn', 'FindFoodAction', 'HasValidHome', 'get_loco_anim'];
    const fn = calls.filter(o => names.includes(o.name));
    const lua = operations.filter(o => o.kind === 'functionCall' && names.includes(o.function?.name ?? ''));
    expect(fn.map(o => [o.name, o.args.length, o.returns])).toEqual(
      lua.map(o => [o.function?.name, o.args.length, o.returns[0]]),
    );
    expect(
      fn.map(call =>
        call.args.map(arg =>
          arg === inst ? { entity: 1, kind: 'reference', target: 'inst' } : arg === undefined ? { kind: 'nil' } : arg,
        ),
      ),
    ).toEqual(lua.map(op => op.args));
    if (name === 'walk') {
      expect(order.indexOf('get_loco_anim')).toBeLessThan(order.indexOf('walk_pre'));
    }
  } finally {
    stop();
    vi.restoreAllMocks();
    world.dispose();
    if (!fruit.isRemoved) {
      fruit.remove();
    }
  }
});
it('runs c_spawn, name a pig and c_save through the real command and restores the exported pigman', async () => {
  const world = setup();
  const reload = setup();
  const inventory = createPickupInventory();
  try {
    expect((await executeDebugCommand('c_spawn("pigman")', inventory, id => world.registry.spawn(id))).ok).toBe(true);
    expect((await executeDebugCommand('c_give("pigman")', inventory)).ok).toBe(false);
    const inst = getPigman([...world.prefabs.instances(ID)][0]);
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect((await executeDebugCommand('c_give("pig_token", 2)', inventory)).ok).toBe(true);
    inst.components.named.SetName('阿维图斯');
    scheduler.advance(0.1);
    let zip: Uint8Array | undefined;
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, async () => {
          const json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: world.registry.exportRecords(),
              inventory: inventory.exportSaved(),
              elapsedSeconds: 40,
              playerTransform: { position: [120, 0, -80], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
          zip = await createClusterSaveZip(json, 'forest');
        })
      ).ok,
    ).toBe(true);
    const entries = unzipSync(zip!);
    const text = strFromU8(entries['Cluster_1/Master.json']);
    const { session } = JSON.parse(text) as { session: { playerFile: string } };
    const { player } = JSON.parse(strFromU8(entries[`Cluster_1/${session.playerFile}`])) as { player: unknown };
    const saved = deserializeSave(text, SAVE_CATALOG, player);
    const { entities } = saved.world;
    const items = createPickupInventory();
    try {
      loadSavedInventory(items, saved, SAVE_CATALOG.recipes);
      expect(items.FindItem(item => item.prefab === CONFIG.token)?.components.stackable.stacksize).toBe(2);
    } finally {
      items.dispose();
    }
    expect(entities[ID]?.[0].components).toMatchObject({
      build: inst.build,
      named: { name: '阿维图斯' },
      _pigtokeninitialized: true,
    });
    await reload.registry.restoreAll(entities);
    const restored = getPigman(reload.prefabs.get(String(inst.entityId)));
    expect(restored.position.toArray()).toEqual([120, 0, -80]);
    expect(restored.sprite.sprite.value.clip).toMatchObject({ name: 'idle_loop', loop: true });
    expect(restored.hasTag('pig')).toBe(true);
    expect(CONFIG.builds).toContain(restored.build);
    expect(reload.registry.exportRecords()).toEqual(entities);
    restored.components.werebeast!.SetWere(90);
    expect(restored.GetPersistData().werebeast).toEqual({ time: 90 });
    scheduler.advance(1 / 30);
    expect(restored.sprite.sprite.value.clip.name).toEqual(CONFIG.clips.transform_pig_were.name);
    await prefabDisplay(restored.transform.model)!.artLoaded();
  } finally {
    inventory.dispose();
    reload.dispose();
    world.dispose();
  }
}, 20_000);

const MOONPIG_ID = MOONPIG.prefab;
const moonpigRecord = (id: string, components: object) =>
  ({ id, transform: { position: [120, 0, -80], rotationY: 0 }, components }) as unknown as EntitySaveRecord;

it('loads a saved moonpig with its moon base, and is the same after its tile sleeps and wakes', async () => {
  const world = setup();
  try {
    const components = {
      health: { health: 300 },
      named: { name: '阿维图斯' },
      entitytracker: { entities: [{ name: 'moonbase', GUID: 'saved:pigman' }] },
    };
    await world.registry.restoreAll({
      [ID]: [moonpigRecord('saved:pigman', { build: CONFIG.builds[0], health: { health: 250 } })],
      [MOONPIG_ID]: [moonpigRecord('saved:moonpig', components)],
    });
    const inst = getPigman(world.prefabs.get('saved:moonpig'));
    const base = world.prefabs.get('saved:pigman')!;
    const saved = inst.GetPersistData();
    const pause = vi.spyOn(inst.animstate, 'pause');
    const resume = vi.spyOn(inst.animstate, 'resume');
    for (let i = 0; i < 2; i++) {
      await prefabDisplay(inst.transform.model)!.artLoaded();
      expect(prefabDisplay(inst.transform.model)!.resolveFrame().length).toBeGreaterThan(0);
      expect(inst.listTags()).toEqual(expect.arrayContaining(MOONPIG.tags.filter(tag => tag !== '_named')));
      expect(inst.hasTag('trader')).toBe(false);
      expect(inst.sprite.sprite.value).toMatchObject({
        clip: { name: MOONPIG.clips.were_idle_loop.name, loop: true },
        source: { bank: MOONPIG.bank, buildArchive: MOONPIG.buildArchive },
      });
      expect(saved).toMatchObject({ health: { health: 300 }, named: { name: '阿维图斯' } });
      expect(inst.GetPersistData()).toEqual(saved);
      expect(inst.components.entitytracker.GetEntity('moonbase')).toBe(base);
      if (i === 0) {
        world.active.set(false);
        await settle();
        expect(inst.status.value).toBe('asleep');
        expect(pause).toHaveBeenCalledTimes(1);
        world.active.set(true);
        await settle();
        expect(resume).toHaveBeenCalledTimes(1);
      }
    }
    for (const archive of [MOONPIG.animations[0], MOONPIG.buildArchive]) {
      expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/dst/data/anim/' + archive));
    }

    // MoonpigKeepTargetFn: a target is kept near the base, unless it is a moon beast itself.
    const { combat } = inst.components;
    const target = getPigman(world.prefabs.spawn(ID, spawnPosition));
    const keeps = () => combat.keeptargetfn!(inst as never, target as never);
    expect(keeps()).toBe(true);
    target.addTag('moonbeast');
    expect(keeps()).toBe(false);
    target.removeTag('moonbeast');
    base.setPosition(120 + dstUnitsToWorld(MOONPIG.tuning.MOONPIG_RETURN_DIST + 1), 0, -80);
    expect(keeps()).toBe(false);

    // It leaves no corpse: it fades away once dead.
    inst.StopBrain('test');
    inst.components.health.Kill();
    expect(inst.sg.stateName).not.toBe('corpse');
    scheduler.advance(1 / 30);
    expect(inst.sg.stateName).toBe('death');
    expect(inst.persists).toBe(false);
    scheduler.advance(5);
    expect(inst.isRemoved).toBe(true);
  } finally {
    world.dispose();
  }
});

it('runs c_spawn("moonpig") and c_save through the real command and restores the exported moonpig', async () => {
  const world = setup();
  const reload = setup();
  const inventory = createPickupInventory();
  try {
    const spawn = (command: string) =>
      executeDebugCommand(command, inventory, (id: string) => world.registry.spawn(id));
    expect((await spawn('c_spawn("pigman")')).ok).toBe(true);
    expect((await spawn('c_spawn("moonpig")')).ok).toBe(true);
    expect((await executeDebugCommand('c_give("moonpig")', inventory)).ok).toBe(false);
    const [base] = world.prefabs.instances(ID);
    const inst = getPigman([...world.prefabs.instances(MOONPIG_ID)][0]);
    inst.components.entitytracker.TrackEntity('moonbase', base);
    inst.components.health.SetCurrentHealth(321);
    const { name } = inst.components.named;
    let text = '';
    const save = await executeDebugCommand('c_save()', inventory, undefined, async () => {
      text = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: world.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          elapsedSeconds: 40,
          playerTransform: { position: [120, 0, -80], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    });
    expect(save.ok).toBe(true);
    const { entities } = deserializeSave(text, SAVE_CATALOG).world;
    expect(entities[MOONPIG_ID]?.[0].components).toMatchObject({
      health: { health: 321 },
      named: { name },
      entitytracker: { entities: [{ name: 'moonbase', GUID: String(base.entityId) }] },
    });
    await reload.registry.restoreAll(entities);
    const restored = getPigman(reload.prefabs.get(String(inst.entityId)));
    expect(restored.position.toArray()).toEqual([120, 0, -80]);
    expect(restored.components.named.name).toBe(name);
    expect(restored.components.entitytracker.GetEntity('moonbase')).toBe(reload.prefabs.get(String(base.entityId)));
    expect(restored.sprite.sprite.value.clip).toMatchObject({ name: MOONPIG.clips.were_idle_loop.name, loop: true });
    expect(reload.registry.exportRecords()).toEqual(entities);
  } finally {
    inventory.dispose();
    reload.dispose();
    world.dispose();
  }
}, 20_000);

// bat_bosscorpse_onequip clears swap_hat, which its build holds as a part of the follow frames.
it.each([
  ['wagpunkhat', 'hat01', true],
  ['bat_bosscorpsehat', 'bat_eye', false],
  ['iceskaterhat', 'iceskaterhat_parts', true],
])("draws a worn %s's follow frames on the pig until it is taken off", async (id, part, overrides) => {
  const world = setup();
  try {
    const pig = getPigman(world.prefabs.spawn(ID, spawnPosition));
    const display = prefabDisplay(pig.transform.model)!;
    const hat = testItem({ itemId: id, count: 1 });
    hat.configure(INVENTORY_ITEM_SPECS[id]);
    expect(pig.components.inventory.Equip(hat)).toBe(true);
    pig.sprite.showLayer('hat');
    await display.artLoaded();
    display.update(0);
    const fx = [...pig.sprite.fx.value.values()].filter(({ follow }) => follow?.layered);
    expect(fx.map(({ follow }) => follow!.symbol.value.symbol)).toEqual(['swap_hat', 'swap_hat', 'swap_hat']);
    const worn = () => display.resolveFrame().some(({ element }) => element.imageHash === smallHash(part));
    expect(worn()).toBe(true);
    expect(overrideArchives(declaredAnimState(pig.sprite), 'swap_hat') !== undefined).toBe(overrides);
    pig.components.inventory.Unequip('head');
    await settle();
    expect(worn()).toBe(false);
  } finally {
    world.dispose();
  }
});
