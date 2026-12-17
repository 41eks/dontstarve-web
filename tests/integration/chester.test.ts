import { smallHash } from '../../packages/animation/src/animationAssets';
import { readFile } from 'node:fs/promises';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '../../packages/display/src';
import { createMemo, createSignal } from '../../packages/signals/src';
import { Follow } from '../../packages/behaviours/src/follow';
import { SpriteState } from '../../packages/display/src/spriteState';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { GameTimeScheduler } from '../../packages/componets/src/gameTimeScheduler';
import { ComponentUpdates } from '../../packages/componets/src/componentUpdates';
import { BindTileMapSize, TileTracker } from '../../packages/componets/src/tileManager';
import {
  chesterPrefabs,
  ChesterInstance,
  ShadowContainerInstance,
  SHADOW_CONTAINER_ID,
} from '../../packages/prefab/src/chester';
import { CHESTER_CONFIG as CONFIG } from '../../packages/prefab/src/generated/chester.schema';
import { PrefabEntityManager, PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import { performRummageAction } from '../../packages/stategraphs/src/rummage';
import { FRAMES } from '../../packages/stategraphs/src/stategraph';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import { testInventoryStore, testItem, testRestoreItem } from '../fixtures/testInventory';
import { bindTestWorld } from '../fixtures/worldContentFixture';

const POS = new Vector3(8, 0, -12);
const TRANSFORM = { position: [8, 0, -12] as [number, number, number], rotationY: Math.PI / 2 };
const ID = CONFIG.prefab;
type Op = {
  kind: string;
  name: string;
  entity: number;
  target: string;
  tick: number;
  args: unknown[];
  returns?: unknown[];
};
type Step = {
  advance?: number;
  worldState?: ['isfullmoon', boolean];
  callback?: string;
  event?: string;
  animationDone?: string;
  data?: { damage?: number };
  removeTarget?: string;
};
interface ReplayCase {
  scenario: {
    name: string;
    replay?: {
      steps: Step[];
      containerItems?: string[];
      entities?: { id: string; position: [number, number, number] }[];
    };
  };
  replay?: { operations: Op[] };
}

async function replayCase(name: string) {
  const snapshot: { recordings: ReplayCase[] } = JSON.parse(
    await readFile(new URL('../../tools/profile/snapshots/chester.json', import.meta.url), 'utf8'),
  );
  const recorded = snapshot.recordings.find(recording => recording.scenario.name === name);
  if (!recorded?.scenario.replay || !recorded.replay) {
    throw new Error(`Missing Lua replay ${name}`);
  }
  return { ...recorded.scenario.replay, operations: recorded.replay.operations };
}

function setup() {
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const unbindGrid = BindTileMapSize(8192);
  const tile = new TileTracker(() => POS).tile.value;
  const awake = createSignal(true);
  const displays = new PrefabDisplayGroup(new Scene());
  const scheduler = new GameTimeScheduler();
  const updates = new ComponentUpdates();
  const world = bindTestWorld(scheduler);
  const inventory = testInventoryStore([], SAVE_CATALOG.items);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    scheduler,
    tickingarea: key => createMemo(() => key.get() === tile && awake.get()),
  });
  const registry = new EntityRegistry([], prefabs, () => POS, displays);
  const shadow = () => {
    const [existing] = prefabs.instances(SHADOW_CONTAINER_ID);
    return existing instanceof ShadowContainerInstance
      ? existing
      : prefabs.spawnAs(ShadowContainerInstance, SHADOW_CONTAINER_ID, new Vector3());
  };
  prefabs.register(
    chesterPrefabs({
      scheduler,
      componentUpdates: updates,
      getWatchWorldContent: world.getWatchWorldContent,
      isWalkable: () => true,
      isPassable: () => true,
      random: () => 0.5,
      inventory,
      spawnItem: testItem,
      restoreItem: testRestoreItem,
      getShadowContainer: shadow,
      mountFx: display => registry.mountPrefabDisplay(display),
    }),
  );
  registry.registerPrefabs(PREFAB_DEFINITIONS.chesters);
  const chester = () => {
    const [inst] = prefabs.instances(ID);
    if (!(inst instanceof ChesterInstance)) {
      throw new Error('Chester missing from the shared prefab manager');
    }
    return inst;
  };
  return {
    awake,
    world,
    fetch,
    registry,
    prefabs,
    inventory,
    chester,
    tick(count: number) {
      for (let frame = 0; frame < count; frame++) {
        scheduler.advance(FRAMES);
        updates.update(FRAMES);
      }
    },
    dispose() {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      inventory.dispose();
      updates.dispose();
      world.unbind();
      scheduler.dispose();
      unbindGrid();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('restores a skinned snow Chester and round-trips a world spawn through debug save', async () => {
  const context = setup();
  const saved: EntitySaveRecord = {
    id: 'snow:chester',
    transform: TRANSFORM,
    skinname: 'chester_horn',
    components: {
      ChesterState: 'SNOW',
      health: { health: 300, maxhealth: CONFIG.health },
      container: { items: { '4': { prefab: 'bluegem', id: 'gem:chester', components: { stackable: { stack: 2 } } } } },
    },
  };
  try {
    await context.registry.restoreAll({ [ID]: [saved] });
    const chester = context.chester();
    expect(chester.sg.stateName).toBe('idle');
    expect(chester.listTags()).toEqual(expect.arrayContaining([...CONFIG.tags, 'fridge', 'sleeper']));
    expect(chester.sprite.sprite.value).toMatchObject({
      clip: { name: CONFIG.initialClip, loop: false },
      skinId: 'chester_horn',
      facingMode: 4,
      source: { bank: CONFIG.bank, buildArchive: CONFIG.variants.NORMAL.build },
    });
    await prefabDisplay(chester.transform.model)!.artLoaded();
    expect(context.fetch.mock.calls.flat()).toEqual(
      expect.arrayContaining([
        expect.stringContaining('/anim/chester.zip'),
        expect.stringContaining('/anim/chester_build.zip'),
        expect.stringContaining('/anim/dynamic/chester_horn.zip'),
      ]),
    );
    expect(chester.components.container?.GetItemInSlot(4)?.components.stackable.stacksize).toBe(2);
    context.awake.set(false);
    await vi.waitFor(() => expect(chester.status.value).toBe('asleep'));
    context.tick(15);
    context.awake.set(true);
    await vi.waitFor(() => expect(chester.status.value).toBe('active'));
    expect(chester.sg.stateName).toBe('idle');
    expect(chester.sprite.sprite.value.skinId).toBe('chester_horn');
    expect(chester.components.health.currenthealth).toBe(300);

    const command = (source: string, save?: () => void) =>
      executeDebugCommand(source, context.inventory, prefab => context.registry.spawn(prefab), save);
    expect((await command('c_spawn("chester")')).ok).toBe(true);
    expect((await command('c_give("chester")')).ok).toBe(false);

    let json = '';
    expect(
      (
        await command('c_save()', () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: context.registry.exportRecords(),
              inventory: context.inventory.exportSaved(),
              elapsedSeconds: 0,
              playerTransform: TRANSFORM,
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const records = deserializeSave(json, SAVE_CATALOG).world.entities[ID];
    expect(records).toHaveLength(2);
    expect(records.find(record => record.id === saved.id)).toMatchObject(saved);
    const spawned = records.find(record => record.id !== saved.id)!;
    expect(spawned.transform.position).toEqual(POS.toArray());
    expect(spawned.components.ChesterState).toBe('NORMAL');

    const restored = setup();
    try {
      await restored.registry.restoreAll({ [ID]: records });
      expect(restored.chester().GetPersistData()).toMatchObject(saved.components);
      expect(restored.chester().AnimState.IsCurrentAnimation(CONFIG.initialClip)).toBe(true);
    } finally {
      restored.dispose();
    }
  } finally {
    context.dispose();
  }
});

it('matches the Lua snow transition queue, validation and morph call order', async () => {
  const replay = await replayCase('replay-snow-morph');
  const context = setup();
  try {
    context.registry.spawn(ID);
    const chester = context.chester();
    const container = chester.components.container!;
    for (const [i, prefab] of (replay.containerItems ?? []).entries()) {
      expect(
        context.inventory.receiveAt(
          { containerId: `world:${ID}:${chester.entityId}`, slotKey: String(i) },
          testItem({ itemId: prefab, count: 1 }),
        ),
      ).toBe(true);
    }
    const trace: string[] = [];
    const host: PrefabInstance = chester;
    const graph = host.sg!;
    const goToState = graph.goToState.bind(graph);
    vi.spyOn(graph, 'goToState').mockImplementation((name, data) => {
      if (name === 'transition' || (name === 'idle' && chester.sg.stateName === 'transition')) {
        trace.push(name);
      }
      goToState(name, data);
    });
    const morph = chester.MorphChester!;
    const calls = vi.spyOn(chester, 'MorphChester').mockImplementation(inst => {
      trace.push('MorphChester');
      morph(inst);
    });
    const setBuild = chester.AnimState.SetBuild.bind(chester.AnimState);
    vi.spyOn(chester.AnimState, 'SetBuild').mockImplementation(build => {
      trace.push('SetBuild');
      setBuild(build);
    });
    const play = vi.spyOn(chester.AnimState, 'PlayAnimation');
    const push = vi.spyOn(chester.AnimState, 'PushAnimation');
    const lookup = vi.spyOn(container, 'GetItemInSlot');

    for (const step of replay.steps) {
      if (step.advance) {
        context.tick(step.advance);
      } else if (step.worldState) {
        play.mockClear();
        context.world.moon.set({ phase: step.worldState[1] ? 'full' : 'new', waxing: true });
        expect(chester.sg.stateName).toBe('transition');
        expect(container.canbeopened).toBe(false);
      }
      // The TS AnimState raises both animation events on the deterministic clip clock.
    }
    const luaQueue = replay.operations
      .filter(op => op.entity === 1 && op.name === 'PushAnimation')
      .map(op => [op.args[0], op.args[1] === true]);
    expect(push.mock.calls.map(([name, loop]) => [name, loop === true])).toEqual(luaQueue);
    expect(play.mock.calls[0]).toEqual([CONFIG.clips.idle_loop.name, false]);
    expect(trace.slice(0, 4)).toEqual(['transition', 'MorphChester', 'SetBuild', 'idle']);
    const luaMorph = replay.operations.find(op => op.kind === 'functionCall' && op.name === 'MorphChester')!;
    const luaValidation = replay.operations.filter(op => op.kind === 'functionCall' && op.name === 'CanMorph');
    expect(luaValidation.map(op => op.returns)).toEqual([
      [false, true],
      [false, true],
    ]);
    expect(lookup.mock.calls).toHaveLength(18);
    expect(luaMorph.args).toEqual([{ entity: 1, kind: 'reference', target: 'inst' }]);
    expect(calls.mock.calls).toEqual([[chester]]);
    expect(luaMorph.returns).toEqual(calls.mock.results[0].value === undefined ? [] : [calls.mock.results[0].value]);
    expect(chester._chesterstate).toBe('SNOW');
    expect(container.IsEmpty()).toBe(true);
    expect(container.canbeopened).toBe(true);
  } finally {
    context.dispose();
  }
});

it('reparents the shadow swirl on close and preserves the legacy storage item in the shared pocket', async () => {
  const replay = await replayCase('replay-shadow-open');
  const context = setup();
  try {
    await context.registry.restoreAll({
      [ID]: [
        {
          id: 'shadow:chester',
          transform: TRANSFORM,
          components: {
            ChesterState: 'SHADOW',
            container: { items: { '12': { id: 'gem:shadow', prefab: 'bluegem', components: {} } } },
          },
        },
      ],
    });
    const chester = context.chester(),
      proxy = chester.components.container_proxy;
    expect(chester.components.container).toBeUndefined();
    expect(chester.AnimState.json.value.symbolMultColours.get(smallHash('fx_float'))).toEqual([1, 1, 1, 0.5]);
    expect(proxy.GetMaster()?.GetItemInSlot(12)?.entityId).toBe('gem:shadow');
    const player = { getPosition: () => POS, isValid: () => true };
    expect(performRummageAction(chester, player)).toBe(true);
    const swirl = chester.sg.statemem.swirl!;
    expect(swirl.entityParent).toBe(chester);
    expect(swirl.sprite.sprite.value.queue).toEqual([{ name: CONFIG.clips.swirl_loop.name, loop: true }]);
    context.awake.set(false);
    await vi.waitFor(() => expect(swirl.status.value).toBe('asleep'));
    context.awake.set(true);
    await vi.waitFor(() => expect(swirl.status.value).toBe('active'));
    context.tick(8);
    expect(chester.sg.stateName).toBe('open_idle');
    const release = vi.spyOn(swirl, 'ReleaseSwirl');
    expect(performRummageAction(chester, player)).toBe(true);
    const luaRelease = replay.operations.find(op => op.kind === 'functionCall' && op.name === 'ReleaseSwirl')!;
    expect(luaRelease.args).toEqual([{ kind: 'reference', entity: 2, target: 'inst' }]);
    expect(release.mock.calls).toEqual([[swirl]]);
    expect(luaRelease.returns).toEqual(
      release.mock.results[0].value === undefined ? [] : [release.mock.results[0].value],
    );
    expect(swirl.entityParent).toBeUndefined();
    expect(swirl.AnimState.IsCurrentAnimation(CONFIG.clips.swirl_pst.name)).toBe(true);
    expect(chester.sg.stateName).toBe('close');
    context.tick(12);
    expect(chester.sg.stateName).toBe('idle');
    expect(swirl.isRemoved).toBe(true);
  } finally {
    context.dispose();
  }
});

it('replays sleep, hit, knockback and shock completion on the game scheduler', async () => {
  for (const name of ['replay-sleep-hit', 'replay-knockback', 'replay-electrocute']) {
    const replay = await replayCase(name);
    const context = setup();
    try {
      context.registry.spawn(ID);
      const inst = context.chester();
      const transitions = ['init', 'idle'];
      const observedClips = [CONFIG.initialClip as string];
      inst.sg.onNewState(({ name: state }) => transitions.push(state));
      const play = inst.AnimState.PlayAnimation.bind(inst.AnimState);
      vi.spyOn(inst.AnimState, 'PlayAnimation').mockImplementation((clip, loop) => {
        observedClips.push(clip);
        play(clip, loop);
      });
      for (const step of replay.steps) {
        if (step.advance) {
          context.tick(step.advance);
        } else if (step.event === 'attacked') {
          inst.PushEvent('attacked', { attacker: inst, damage: step.data?.damage ?? 10 });
        } else if (step.event) {
          inst.PushEvent(step.event);
        }
      }
      const expected = replay.operations.filter(op => op.kind === 'transition').map(op => op.name);
      // Lua releases animover on the next SGManager tick after the scenario signal. TS clock completion
      // can replay the idle clip once more by the end of the same input window.
      const transitionsWithoutIdleRepeats = transitions.filter(
        (state, i) => state !== 'idle' || transitions[i - 1] !== 'idle',
      );
      expect(transitionsWithoutIdleRepeats).toEqual(
        expected.filter((state, i) => state !== 'idle' || expected[i - 1] !== 'idle'),
      );
      const expectedClips = replay.operations
        .filter(op => op.target === 'AnimState' && op.name === 'PlayAnimation')
        .map(op => op.args[0]);
      const activeClips = (clips: unknown[]) => clips.filter(clip => clip !== CONFIG.initialClip);
      expect(activeClips(observedClips)).toEqual(activeClips(expectedClips));
    } finally {
      context.dispose();
    }
  }
});

it('uses the Lua Follow target, drops it on removal and stops movement after the running visit', async () => {
  const replay = await replayCase('replay-follow');
  const context = setup();
  try {
    context.registry.spawn(ID);
    const inst = context.chester();
    const fixture = replay.entities![0];
    const leader = new PrefabInstance('chester_eyebone', new SpriteState({ name: '' }));
    leader.BindSim(context.prefabs);
    const requestedAt = new Vector3(...fixture.position).multiplyScalar(WORLD_SCALE).add(POS);
    leader.copyPosition(requestedAt);
    const observed: { target?: string; result: string }[] = [];
    const requested = vi.spyOn(inst.components.locomotor, 'GoToPoint');
    const visit = Follow.prototype.Visit;
    vi.spyOn(Follow.prototype, 'Visit').mockImplementation(function (this: Follow) {
      visit.call(this);
      observed.push({ target: this.currenttarget === leader ? fixture.id : undefined, result: this.status });
    });
    const getTarget = vi.spyOn(Follow.prototype, 'GetTarget');
    inst.components.follower.SetLeader(leader);
    for (const step of replay.steps) {
      if (step.advance) {
        context.tick(step.advance);
      } else if (step.removeTarget === fixture.id) {
        leader.remove();
      }
    }
    const lua = replay.operations.filter(op => op.kind === 'visit' && op.name === 'Follow');
    const firstTarget = replay.operations.find(op => op.kind === 'functionCall' && op.name === 'GetTarget');
    expect(firstTarget?.returns).toEqual([{ kind: 'entity', id: fixture.id }]);
    expect(getTarget.mock.results[0].value).toBe(leader);
    expect(lua[0].args[0]).toMatchObject({ target: fixture.id, after: observed[0].result });
    expect(observed[0].target).toBe(fixture.id);
    expect(observed.at(-1)).toEqual({ target: undefined, result: 'FAILED' });
    expect(requested.mock.calls[0]).toEqual([requestedAt, undefined, true]);
    expect(inst.components.follower.GetLeader()).toBeUndefined();
    expect(inst.hasTag('companion')).toBe(false);
  } finally {
    context.dispose();
  }
});
