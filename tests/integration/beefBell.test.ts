import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../public/saves/initial-world.json' with { type: 'json' };
import bellSnapshot from '../../tools/profile/snapshots/beef_bell.json' with { type: 'json' };
import { dstUnitsToWorld } from '../../packages/animation/src/units';
import { PhysicsWorld } from '../../packages/componets/src/physicsWorld';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { inventorySlotAddress } from '../../packages/inventory/src';
import { BeefBellInstance } from '../../packages/prefab/src/beef_bell';
import { BeefaloInstance, beefaloPrefabs } from '../../packages/prefab/src/beefalo';
import { herdPrefabs } from '../../packages/prefab/src/herds';
import { BEEF_BELL_CONFIG as CONFIG } from '../../packages/prefab/src/generated/beef_bell.schema';
import { Pathfinder } from '../../packages/prefab/src/pathfinder';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import {
  createSignal,
  getWatchWorldContent,
  scheduler,
  type WorldContentContext,
  type WorldContentEnvironment,
  type WorldPhase,
} from '../../packages/signals/src';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { collectInventoryActions, collectUseItemActions } from '../../packages/stategraphs/src/componentactions';
import { executeDebugCommand } from '../../src/debugCommands';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { deserializeSave } from '../../src/save/deserialize';
import { loadSavedInventory } from '../../src/save/inventoryState';
import { serializeSave } from '../../src/save/serialize';
import { ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createInventoryStore } from '../fixtures/testInventory';
import { testPlayer } from '../fixtures/testPlayer';
import { createTestArea } from '../fixtures/tileMapFixture';
import { wilsonPlayer } from '../fixtures/wilsonPlayer';
import { createTestWorldSources } from '../fixtures/worldContentFixture';

const FRAMES = 1 / 30;
const { idle, linked } = CONFIG;

interface Operation {
  readonly entity: number;
  readonly kind: string;
  readonly target: string;
  readonly name: string;
  readonly args: readonly unknown[];
  readonly tick?: number;
}

/** The items and beefalo of one world, as the scene registers both on its PrefabEntityManager. */
async function setup() {
  const unbind = BindTileMapSize(1000);
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.fn(
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.stubGlobal('fetch', fetch);
  const area = createTestArea();
  await area.ready;
  await area.visit(new THREE.Vector3());
  const physics = new PhysicsWorld({ gravity: new CANNON.Vec3() });
  const inventory = createInventoryStore([]);
  const player = wilsonPlayer(name => (name === 'action_uniqueitem_pre' ? 10 : 71) / 30);
  const doer = testPlayer({ model: player.transform.model, inventory });
  const fx = { spawn: vi.fn() };
  const items = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    player.transform.model,
    {},
    { tickingarea: area.query },
    undefined,
    undefined,
    fx,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    physics,
  );
  const sources: WorldContentEnvironment = {
    ...createTestWorldSources(),
    playerpositions: createSignal<THREE.Vector3[]>([]),
    snowLevel: createSignal(0),
    wind: createSignal({ angle: 0, velocity: 1 }),
    perishTick: createSignal({ time: 0, total: 0 }),
    temperature: createSignal(30),
    cycle: createSignal<WorldPhase>('day'),
    season: createSignal({ season: 'spring', progress: 0.5 }),
  };
  const world = {
    clock: createSignal<{ phase: WorldPhase }>({ phase: 'day' }),
    random: () => 0,
    getWatchWorldContent: ((key, register) =>
      getWatchWorldContent(key, register, sources)) as WorldContentContext['getWatchWorldContent'],
    secondsUntilNextDay: () => 480,
    spawnPrize: vi.fn(),
    pathfinder: new Pathfinder({ IsLandTileAtPoint: () => true, IsOceanTileAtPoint: () => false }),
    isWalkable: () => true,
    constrainPosition: vi.fn(),
    getPoopPositions: () => [],
    spawnPoop: vi.fn(),
    fx,
    spawnPrefab: items.world.spawnPrefab!,
  };
  items.prefabs.register({ ...beefaloPrefabs(world), ...herdPrefabs(world) });
  const registry = new EntityRegistry([], undefined, () => player.position.clone());
  registry.register(PREFAB_DEFINITIONS.groundItems, items.registration());
  return {
    area,
    fetch,
    fx,
    inventory,
    player,
    doer,
    items,
    registry,
    bell: (x = 0) => items.prefabs.spawn(CONFIG.prefab, new THREE.Vector3(x, 0, 0)) as BeefBellInstance,
    beefalo: (x = 2) => items.prefabs.spawnAs(BeefaloInstance, 'beefalo', new THREE.Vector3(x, 0, 0)),
    beefalos: () => [...items.prefabs.instances('beefalo')] as BeefaloInstance[],
    dispose() {
      registry.dispose();
      inventory.dispose();
      area.dispose();
      unbind();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const clip = (inst: BeefBellInstance) => inst.sprite.sprite.value.clip;
const icon = (inst: BeefBellInstance) => inst.components.inventoryitem.image.get()?.icon;

it('loads a saved bell with its art and tags, bonds a beefalo, and keeps both through tile sleep', async () => {
  const s = await setup();
  try {
    const record: EntitySaveRecord = {
      id: 'saved:bell',
      transform: { position: [3, 0, -6], rotationY: 0 },
      components: {},
    };
    const inst = s.items.prefabs.restore(CONFIG.prefab, record) as BeefBellInstance;
    await vi.waitFor(() => expect(inst.sprite.loaded).toBe(true));
    expect(clip(inst)).toMatchObject({ name: CONFIG.clips[idle.clip].name, loop: idle.loop });
    expect(CONFIG.tags.filter(tag => !inst.hasTag(tag))).toEqual([]);
    expect(inst.hasTag('beefalo_targeter')).toBe(true);
    expect(s.fetch.mock.calls.flat()).toContain(`/dst/data/anim/${CONFIG.archive}`);

    const beefalo = s.beefalo();
    expect(inst.components.useabletargeteditem.StartUsingItem(beefalo, s.doer)[0]).toBe(true);
    expect([inst.HasBeefalo(inst), inst.components.migrationpetowner.GetPet()]).toEqual([true, beefalo]);
    // The bell saves it, not the world, and it no longer keeps to a herd.
    expect(beefalo.persists).toBe(false);
    expect(beefalo.components.follower.GetLeader()).toBe(inst);
    const look = () => [clip(inst), icon(inst), inst.hasTag(linked.tag)];
    const before = look();
    expect(before).toEqual([
      expect.objectContaining({ name: CONFIG.clips[linked.clip].name, loop: linked.loop }),
      `${linked.image}.tex`,
      true,
    ]);

    await s.area.visit(new THREE.Vector3(250, 0, 250));
    await vi.waitFor(() => expect(inst.status.value).toBe('asleep'));
    await s.area.visit(new THREE.Vector3(3, 0, -6));
    await vi.waitFor(() => expect(inst.status.value).toBe('active'));
    expect(look()).toEqual(before);
    inst.skinId = 'cowbell_round';
    expect(icon(inst)).toBe(`${CONFIG.skins.cowbell_round.linkedImage}.tex`);

    // The bond ends with the bell.
    inst.remove();
    expect([beefalo.persists, beefalo.components.follower.GetLeader()]).toEqual([true, undefined]);
  } finally {
    s.dispose();
  }
}, 60_000);

it('spawns, is given, and keeps its bonded beefalo through c_save on the ground and in the inventory', async () => {
  const s = await setup();
  const reloaded = await setup();
  try {
    s.player.setPosition(6, 0, 9);
    await executeDebugCommand(`c_spawn("${CONFIG.prefab}")`, s.inventory, prefab => s.registry.spawn(prefab));
    await executeDebugCommand(`c_give("${CONFIG.prefab}")`, s.inventory);
    const [loose] = [...s.items.prefabs.instances(CONFIG.prefab)].filter(
      inst => !(inst as BeefBellInstance).components.inventoryitem.owner,
    ) as BeefBellInstance[];
    const held = s.inventory.getEntity(inventorySlotAddress(0)) as BeefBellInstance;
    const [first, second] = [s.beefalo(4), s.beefalo(8)];
    first.components.health.SetCurrentHealth(321);
    loose.components.useabletargeteditem.StartUsingItem(first);
    held.components.useabletargeteditem.StartUsingItem(second);

    const saved = deserializeSave(
      serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: s.items.exportEntities(),
          inventory: s.inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [6, 0, 9], rotationY: 0 },
        },
        SAVE_CATALOG,
      ),
      SAVE_CATALOG,
    );
    expect(saved.world.entities.beefalo ?? []).toEqual([]);
    const [record] = saved.world.entities[CONFIG.prefab]!;
    expect(record.transform.position).toEqual([6, 0, 9]);

    const inst = reloaded.items.prefabs.restore(CONFIG.prefab, record) as BeefBellInstance;
    expect(inst.position.toArray()).toEqual([6, 0, 9]);
    expect(clip(inst)).toMatchObject({ name: CONFIG.clips[linked.clip].name, loop: linked.loop });
    const [beefalo] = reloaded.beefalos();
    expect(inst.GetBeefalo(inst)).toBe(beefalo);
    expect([beefalo.position.x, beefalo.components.health.currenthealth, beefalo.persists]).toEqual([4, 321, false]);

    loadSavedInventory(reloaded.inventory, saved, SAVE_CATALOG.recipes);
    const slot = reloaded.inventory.getEntity(inventorySlotAddress(0)) as BeefBellInstance;
    expect(reloaded.beefalos().length).toBe(2);
    expect(slot.GetBeefalo(slot)?.position.x).toBe(8);
    expect(icon(slot)).toBe(`${linked.image}.tex`);
  } finally {
    s.dispose();
    reloaded.dispose();
  }
}, 60_000);

/** What a recorded bell scenario did after construction, of the operations both sides make. */
function bellTrace(name: string): unknown[] {
  const recording = (
    bellSnapshot.recordings as unknown as { scenario: { name: string }; operations: Operation[] }[]
  ).find(({ scenario }) => scenario.name === name)!;
  const start = recording.operations.findIndex(op => op.name === 'ListenForEvent' && op.args[0] === 'player_despawn');
  return recording.operations.slice(start + 1).flatMap(({ kind, target, name, args }) => {
    const traced =
      name === 'PlayAnimation' ||
      name === 'DropItem' ||
      name === 'SetInvincible' ||
      name === '_marked_for_despawn' ||
      ((name === 'AddTag' || name === 'RemoveTag') && ['nobundling', 'inuse_targeted'].includes(args[0] as string)) ||
      (name === 'PushEvent' && ['startfollowing', 'stopfollowing', 'despawn'].includes(args[0] as string)) ||
      (kind === 'write' && (name === 'nobounce' || name === 'splash'));
    if (!traced) {
      return [];
    }
    const kept = name === 'DropItem' ? args.slice(1) : name === 'PushEvent' ? args.slice(0, 1) : args;
    return [[target.replace(/^components\./, ''), name, ...kept]];
  });
}

const BONDED = [
  'bond',
  'bond-load',
  'use-already-used',
  'use-dead',
  'use-other-bell',
  'use-other-bell-unlinked',
  'carry',
  'carry-unlinked',
  'beefalo-gone',
  'despawn',
] as const;
it.each(BONDED)(
  '%s: the bell does what the original Lua does',
  async name => {
    const s = await setup();
    try {
      const inst = s.bell();
      const beefalo = s.beefalo();
      if (name === 'despawn') {
        // Its fade is drawn, which needs a sprite with a colour of its own.
        await vi.waitFor(() => expect(beefalo.sprite.loaded).toBe(true), 30_000);
      }
      const trace: unknown[] = [];
      const spy = (target: object, method: string, line: (...args: unknown[]) => unknown[] | undefined) => {
        const methods = target as Record<string, (...args: unknown[]) => unknown>;
        const original = methods[method].bind(target);
        vi.spyOn(methods, method).mockImplementation((...args) => {
          const traced = line(...args);
          if (traced) {
            trace.push(traced);
          }
          return original(...args);
        });
      };
      const isTag = (tag: unknown) => ['nobundling', 'inuse_targeted'].includes(tag as string);
      spy(inst, 'addTag', tag => (isTag(tag) ? ['inst', 'AddTag', tag] : undefined));
      spy(inst, 'removeTag', tag => (isTag(tag) ? ['inst', 'RemoveTag', tag] : undefined));
      spy(inst.AnimState, 'PlayAnimation', (clipName, loop) => ['AnimState', 'PlayAnimation', clipName, loop]);
      spy(beefalo, 'PushEvent', event =>
        ['startfollowing', 'stopfollowing', 'despawn'].includes(event as string)
          ? ['inst', 'PushEvent', event]
          : undefined,
      );
      spy(beefalo.components.health, 'SetInvincible', value => ['health', 'SetInvincible', value]);

      const other = s.bell(1);
      const stranger = s.beefalo(5);
      const carriesOther = (isLinked: boolean) => {
        s.inventory.GiveItem(other);
        if (isLinked) {
          other.components.useabletargeteditem.StartUsingItem(stranger);
        }
        spy(s.inventory, 'DropItem', (_item, ...args) => ['inventory', 'DropItem', ...args]);
      };
      const use = (user: object | undefined = s.doer) =>
        inst.components.useabletargeteditem.StartUsingItem(beefalo, user as typeof s.doer);
      let result: readonly [boolean, string?] | undefined;
      switch (name) {
        case 'bond':
          result = use();
          inst.components.useabletargeteditem.StopUsingItem();
          break;
        case 'bond-load':
          carriesOther(true);
          beefalo.components.health.SetCurrentHealth(0);
          result = inst.components.useabletargeteditem.StartUsingItem(beefalo);
          break;
        case 'use-already-used':
          other.components.useabletargeteditem.StartUsingItem(beefalo);
          trace.length = 0;
          result = use();
          break;
        case 'use-dead':
          beefalo.components.health.SetCurrentHealth(0);
          result = use();
          break;
        case 'use-other-bell':
        case 'use-other-bell-unlinked':
          carriesOther(name === 'use-other-bell');
          result = use();
          break;
        case 'carry':
        case 'carry-unlinked':
          result = use();
          carriesOther(name === 'carry');
          s.inventory.GiveItem(inst);
          break;
        case 'beefalo-gone':
          result = use();
          // The callback itself, as the recording calls it: the bell still leads the beefalo.
          inst.components.leader.onremovefollower!(inst, beefalo);
          break;
        case 'despawn':
          inst.PushEvent('player_despawn');
          result = use();
          inst.PushEvent('player_despawn');
          trace.push(['inst', '_marked_for_despawn', beefalo._marked_for_despawn]);
          break;
      }
      const lua = bellTrace(name).filter(line => !['nobounce', 'splash'].includes((line as string[])[1]));
      if (name === 'despawn') {
        // The flag is read afterwards here.
        lua.push(
          ...lua.splice(
            lua.findIndex(line => (line as string[])[1] === '_marked_for_despawn'),
            1,
          ),
        );
      }
      expect(trace).toEqual(lua);
      const failure = {
        'use-already-used': CONFIG.failures.alreadyUsed,
        'use-other-bell': CONFIG.failures.hasBeefAlready,
      };
      expect(result?.[1]).toBe(failure[name as keyof typeof failure]);
      if (name === 'despawn') {
        // OnDespawnRequest: the effect, then 13 frames of fading before it leaves; its bond is still saved.
        expect(s.fx.spawn).toHaveBeenCalledWith('spawn_fx_medium', expect.anything());
        expect(inst.GetPersistData().beef_record).toMatchObject({ prefab: 'beefalo', x: 2, z: 0 });
        for (let i = 0; i < 15; i++) {
          s.items.update(FRAMES);
        }
        expect(beefalo.isRemoved).toBe(true);
      }
    } finally {
      s.dispose();
    }
  },
  60_000,
);

it('gives the beefalo its owner: status, shaving, waking and following', async () => {
  const s = await setup();
  try {
    await executeDebugCommand(`c_give("${CONFIG.prefab}")`, s.inventory);
    const bell = s.inventory.getEntity(inventorySlotAddress(0)) as BeefBellInstance;
    const beefalo = s.beefalo(dstUnitsToWorld(5));
    bell.components.useabletargeteditem.StartUsingItem(beefalo, s.doer);
    const owner = beefalo.GetBeefBellOwner()!;
    expect(owner).toBe(bell.components.inventoryitem.GetGrandOwner());
    const { inspectable, sleeper, beard } = beefalo.components;
    const stranger = s.beefalo(1);
    expect([inspectable!.getstatus!(beefalo, owner), inspectable!.getstatus!(beefalo, stranger)]).toEqual([
      'MYPARTNER',
      'FOLLOWER',
    ]);
    sleeper.GoToSleep();
    expect(beard.canshavetest!(beefalo, owner)).toEqual({ ok: true });
    expect(beard.canshavetest!(beefalo, stranger)).toEqual({ ok: false, reason: 'SOMEONEELSESBEEFALO' });
    beefalo.setPosition(dstUnitsToWorld(20), 0, 0);
    expect(sleeper.waketestfn!(beefalo, 'night')).toBe(true);
    sleeper.WakeUp();
    const distance = () => beefalo.position.distanceTo(s.player.position);
    const start = distance();
    for (let i = 0; i < 120; i++) {
      s.items.update(FRAMES);
    }
    expect(distance()).toBeLessThan(start);
  } finally {
    s.dispose();
  }
}, 60_000);

/** The recorded operations of the bell's states that both sides make, with the tick each ran on. */
function useTrace(operations: readonly Operation[]): [string, number][] {
  return operations.flatMap(({ kind, target, name, args, tick = 0 }): [string, number][] => {
    if (tick === 0) {
      return [];
    }
    if (kind === 'transition') {
      return [[`state ${name}`, tick]];
    }
    if (target === 'AnimState' && /^(Play|Push)Animation$|OverrideSymbol|OverrideItemSkinSymbol/.test(name)) {
      return [[`${name} ${args.slice(0, name === 'OverrideSymbol' ? 3 : 1).join(' ')}`, tick]];
    }
    if (name === 'PlaySound' && args[0] === CONFIG.sound) {
      return [['bell', tick]];
    }
    return /^(StartUsingItem|StopUsingItem|ReturnActiveActionItem)$/.test(name) ? [[name, tick]] : [];
  });
}

it.each(['replay-bell', 'replay-bell-skinned', 'replay-bell-refused', 'replay-bell-interrupted', 'replay-bell-stop'])(
  '%s: the player uses the bell as the original Lua does',
  async name => {
    const wilson = JSON.parse(
      await readFile(new URL('../../tools/profile/snapshots/wilson.json', import.meta.url), 'utf8'),
    ) as { recordings: { scenario: { name: string }; replay?: { operations: Operation[] } }[] };
    const lua = useTrace(wilson.recordings.find(({ scenario }) => scenario.name === name)!.replay!.operations);
    // Lua's unstable table.sort runs the second event of frame 15, the bell, before the first, which commits the action.
    const commit = lua.findIndex(([line]) => line === 'StartUsingItem');
    if (commit > 0) {
      lua.splice(commit - 1, 2, lua[commit], lua[commit - 1]);
    }
    const s = await setup();
    try {
      await executeDebugCommand(`c_give("${CONFIG.prefab}")`, s.inventory);
      const bell = s.inventory.getEntity(inventorySlotAddress(0)) as BeefBellInstance;
      const beefalo = s.beefalo(1);
      const stop = name === 'replay-bell-stop';
      expect(collectUseItemActions(bell, s.doer, beefalo, true)).toContain('USEITEMON');
      expect(collectInventoryActions(bell, s.doer, true)).not.toContain('STOPUSINGITEM');
      if (stop) {
        bell.components.useabletargeteditem.StartUsingItem(beefalo, s.doer);
        expect(collectUseItemActions(bell, s.doer, beefalo, true)).not.toContain('USEITEMON');
        expect(collectInventoryActions(bell, s.doer, true)).toContain('STOPUSINGITEM');
      }
      if (name === 'replay-bell-skinned') {
        bell.skinId = 'cowbell_round';
      }
      if (name === 'replay-bell-refused') {
        s.bell(3).components.useabletargeteditem.StartUsingItem(beefalo);
      }
      scheduler.advance(3);
      s.player.sg.goToState('idle');

      let tick = 1;
      const trace: [string, number][] = [];
      const spy = (target: object, method: string, lines: (...args: unknown[]) => string[]) => {
        const methods = target as Record<string, (...args: unknown[]) => unknown>;
        const original = methods[method].bind(target);
        vi.spyOn(methods, method).mockImplementation((...args) => {
          trace.push(...lines(...args).map(line => [line, tick] as [string, number]));
          return original(...args);
        });
      };
      const { sg, AnimState } = s.player;
      const pushed = (clips: unknown) => (clips as { name: string }[]).map(({ name }) => `PushAnimation ${name}`);
      spy(sg, 'playClips', clips => pushed(clips).map((line, i) => (i ? line : line.replace('Push', 'Play'))));
      spy(sg, 'pushClips', pushed);
      spy(sg, 'enterState', state => [`state ${state as string}`]);
      spy(AnimState, 'OverrideSymbol', (...args) => [`OverrideSymbol ${args.slice(0, 3).join(' ')}`]);
      spy(AnimState, 'OverrideItemSkinSymbol', symbol => [`OverrideItemSkinSymbol ${symbol as string}`]);
      spy(AnimState, 'ClearOverrideSymbol', symbol => [`ClearOverrideSymbol ${symbol as string}`]);
      // The player fixture's emitter is already a mock.
      vi.mocked(s.player.SoundEmitter!.PlaySound).mockImplementation(sound => {
        if (sound === CONFIG.sound) {
          trace.push(['bell', tick]);
        }
        return undefined as never;
      });
      spy(s.inventory, 'ReturnActiveActionItem', () => ['ReturnActiveActionItem']);
      const { useabletargeteditem } = bell.components;
      spy(useabletargeteditem, 'StartUsingItem', () => ['StartUsingItem']);
      // Losing the beefalo stops the use again (the bell's own `bond` recording); the player's bell here is a stub.
      spy(useabletargeteditem, 'StopUsingItem', () => (useabletargeteditem.inuse_targeted ? ['StopUsingItem'] : []));
      s.player.sg.pushBufferedAction(
        createBufferedAction(stop ? 'STOPUSINGITEM' : 'USEITEMON', {
          doer: s.doer,
          invobject: bell,
          target: stop ? undefined : beefalo,
        }),
      );
      const last = lua.at(-1)![1];
      // The recording is told the clips are done two frames after the last bell; here they run their length.
      const rings = name === 'replay-bell';
      while (tick < last || (rings && sg.stateName === 'use_beef_bell' && tick < 2 * last)) {
        tick++;
        if (name === 'replay-bell-interrupted' && tick === lua.find(([line]) => line === 'state hit')?.[1]) {
          s.player.PushEvent('attacked', { damage: 0 });
        }
        scheduler.advance(FRAMES);
      }
      expect(trace.map(([line]) => line)).toEqual(lua.map(([line]) => line));
      const timed = rings ? trace.findIndex(([line]) => line === 'state idle') : trace.length;
      trace.slice(0, timed).forEach(([line, at], i) => expect(Math.abs(at - lua[i][1]), line).toBeLessThanOrEqual(1));
      expect(bell.HasBeefalo(bell)).toBe(name === 'replay-bell');
    } finally {
      s.dispose();
    }
  },
  60_000,
);
