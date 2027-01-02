import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { scheduler } from '@dontstarve-web/signals';
import { collectUseItemActions } from '../../stategraphs/src/componentactions';
import { Combat } from '../../componets/src/combat';
import { Health } from '../../componets/src/health';
import { Leader } from '../../componets/src/leader';
import { LootDropper } from '../../componets/src/lootdropper';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { inventoryItemWorld } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { generateRecordedLoot } from '../../../tests/fixtures/recordedLoot';
import '../../../tests/fixtures/resetAnimationAssets';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { bishopPrefabs } from '../src/bishop';
import { chessJunkPrefabs, ChessJunkInstance } from '../src/chessjunk';
import { addComponent } from '../src/components';
import { knightPrefabs, type KnightInstance } from '../src/knight';
import type { PrefabInstance } from '../src/prefabInstance';
import { rookPrefabs } from '../src/rook';
import { SpawnPrefab } from '../src/SpawnPrefab';
import { TheSim } from '../src/TheSim';
import { TheWorld } from '../src/TheWorld';
import { worldFxPrefabs } from '../src/world_fx';

/**
 * The scenes of tools/profile/chessjunk-scenes.mjs on the ported prefabs: the pile until it is gone, then whom its scion
 * targets, follows or remembers.
 */
interface Operation {
  tick: number;
  entity?: string;
  kind: string;
  name: string;
  args?: unknown[];
  data?: {
    loot?: { entity: string };
    worker?: { entity: string };
    workleft?: number;
    target?: { entity: string };
    new?: { entity: string };
  };
}
type Bond = readonly [tick: number, what: string, ...who: unknown[]];
interface RecordedScene {
  name: string;
  entities: { id: string; prefab?: string; position: [number, number, number]; health?: number }[];
  steps: Record<string, unknown>[];
  operations: Operation[];
  states: { entities: { entity: string; valid: boolean }[] }[];
}
type Entry = readonly [tick: number, entity: string, what: string, ...details: unknown[]];

const { scenes } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/chessjunk1.json', import.meta.url), 'utf8'),
) as { scenes: RecordedScene[] };

const CALLS = [
  'AnimState:PlayAnimation',
  'AnimState:PushAnimation',
  'SoundEmitter:PlaySound',
  'lootdropper:AddChanceLoot',
];
const kindOf = (entity: string) => entity.split('#')[0];
const SCION = /_nightmare$/;

/** The piles' part of the scene, with the world's strike and what is spawned: all at its tick. */
function luaTrace({ operations }: RecordedScene, piles: readonly string[]): Entry[] {
  return operations.flatMap(({ tick, entity = '', kind, name, args = [], data }): Entry[] => {
    if (kind === 'world') {
      return [[tick, 'world', name]];
    }
    // What the scion spawns later is its own.
    if (name === 'SpawnPrefab') {
      const prefab = kindOf(entity);
      return prefab === 'maxwell_smoke' || SCION.test(prefab) ? [[tick, prefab, name]] : [];
    }
    if (!piles.includes(entity)) {
      return [];
    }
    if (CALLS.includes(name)) {
      const [first, second] = args;
      return [[tick, entity, name, first, ...(name.startsWith('Sound') ? [] : [second ?? false])]];
    }
    switch (name) {
      case 'worked':
        return [[tick, entity, name, data!.worker!.entity, data!.workleft]];
      case 'workfinished':
        return [[tick, entity, name, data!.worker!.entity]];
      case 'loot_prefab_spawned':
        return [[tick, entity, name, kindOf(data!.loot!.entity)]];
      case 'Remove':
        return [[tick, entity, name]];
      default:
        return [];
    }
  });
}

/** Whom the scion was sent at, came to follow, or was told to remember. */
const luaBonds = ({ operations }: RecordedScene): Bond[] =>
  operations
    .filter(({ entity = '' }) => SCION.test(kindOf(entity)))
    .flatMap(({ tick, name, args = [], data }): Bond[] => {
      switch (name) {
        case 'newcombattarget':
          return [[tick, name, data!.target!.entity]];
        case 'leaderchanged':
          return [[tick, name, data!.new?.entity]];
        case 'followermemory:RememberLeaderDetails':
          return [[tick, name, ...args]];
        default:
          return [];
      }
    });

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: vi.fn(), style: {} }),
    body: { appendChild: vi.fn() },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function replay(scene: RecordedScene) {
  const { entities, steps, operations } = scene;
  const inventory = createPickupInventory();
  const items = inventoryItemWorld(inventory);
  items.prefabs.register(chessJunkPrefabs() as never);
  items.prefabs.register(worldFxPrefabs() as never);
  items.prefabs.register(knightPrefabs() as never);
  items.prefabs.register(rookPrefabs({ physics: new PhysicsWorld() }) as never);
  items.prefabs.register(bishopPrefabs() as never);
  const insts = new Map<string, PrefabInstance>();
  const nameOf = (value: unknown) => [...insts].find(([, inst]) => inst === value)?.[0];
  const trace: Entry[] = [];
  const bonds: Bond[] = [];
  let tick = 0;

  const watch = (id: string, inst: ChessJunkInstance) => {
    const note = <T extends object>(target: T, method: keyof T & string, name: string, keep: number) => {
      const methods = target as Record<string, (...args: unknown[]) => unknown>;
      const original = methods[method];
      vi.spyOn(methods, method).mockImplementation(function (this: unknown, ...args) {
        trace.push([tick, id, name, ...Array.from({ length: keep }, (_, index) => args[index] ?? false)]);
        return original.apply(this, args);
      });
    };
    note(inst.AnimState, 'PlayAnimation', 'AnimState:PlayAnimation', 2);
    note(inst.AnimState, 'PushAnimation', 'AnimState:PushAnimation', 2);
    note(inst.SoundEmitter!, 'PlaySound', 'SoundEmitter:PlaySound', 1);
    note(inst.components.lootdropper, 'AddChanceLoot', 'lootdropper:AddChanceLoot', 2);
    note(inst, 'remove', 'Remove', 0);
    const PushEvent = inst.PushEvent.bind(inst) as (event: string, data?: unknown) => void;
    vi.spyOn(inst, 'PushEvent').mockImplementation(((event: string, data: Record<string, unknown> = {}) => {
      if (event === 'worked') {
        trace.push([tick, id, event, nameOf(data.worker), data.workleft]);
      } else if (event === 'workfinished') {
        trace.push([tick, id, event, nameOf(data.worker)]);
      } else if (event === 'loot_prefab_spawned') {
        trace.push([tick, id, event, (data.loot as PrefabInstance).prefab]);
      }
      PushEvent(event, data);
    }) as never);
  };

  const watchScion = (inst: PrefabInstance) => {
    const { followermemory } = (inst as KnightInstance).components;
    const RememberLeaderDetails = followermemory.RememberLeaderDetails.bind(followermemory);
    vi.spyOn(followermemory, 'RememberLeaderDetails').mockImplementation((...args) => {
      bonds.push([tick, 'followermemory:RememberLeaderDetails', ...args]);
      RememberLeaderDetails(...args);
    });
    const PushEvent = inst.PushEvent.bind(inst) as (event: string, data?: unknown) => void;
    vi.spyOn(inst, 'PushEvent').mockImplementation(((event: string, data: Record<string, unknown> = {}) => {
      if (event === 'newcombattarget') {
        bonds.push([tick, event, nameOf(data.target)]);
      } else if (event === 'leaderchanged') {
        bonds.push([tick, event, nameOf(data.new)]);
      }
      PushEvent(event, data);
    }) as never);
  };

  for (const { id, prefab, position, health } of entities) {
    const at = new Vector3(...position).multiplyScalar(dstUnitsToWorld(1));
    if (prefab === undefined) {
      const player = testPlayer({ prefab: id, position: at }) as unknown as PrefabInstance;
      (player as { userid?: string }).userid = `KU_${id}`;
      addComponent(player, 'health', Health, health!);
      addComponent(player, 'combat', Combat);
      addComponent(player, 'leader', Leader);
      insts.set(id, player);
      continue;
    }
    const inst = SpawnPrefab(prefab, at)!;
    insts.set(id, inst);
    if (inst instanceof ChessJunkInstance) {
      watch(id, inst);
    }
  }

  // Every chance falls as the recorded one: the loot, the scion's 10% and which of its two it is.
  const scion = operations.find(({ name, entity }) => name === 'SpawnPrefab' && SCION.test(kindOf(entity!)))!;
  const low = scion.entity!.startsWith(entities[0].prefab === 'chessjunk1' ? 'bishop' : 'rook');
  const friendly = steps.some(step => 'repair' in step);
  const { GenerateLoot } = LootDropper.prototype;
  let draws: number[] = [];
  vi.spyOn(Math, 'random').mockImplementation(() => draws.shift() ?? 0.5);
  vi.spyOn(LootDropper.prototype, 'GenerateLoot').mockImplementation(function (this: LootDropper) {
    const names = operations.filter(({ entity, name }) => entity === 'pile' && name === 'loot_prefab_spawned');
    return generateRecordedLoot(
      this,
      GenerateLoot,
      names.map(({ data }) => kindOf(data!.loot!.entity)),
    );
  });
  const { DropLoot } = LootDropper.prototype;
  vi.spyOn(LootDropper.prototype, 'DropLoot').mockImplementation(function (this: LootDropper, ...args) {
    DropLoot.apply(this, args);
    // What OnHammered draws next.
    draws = friendly ? [] : [0];
  });
  const spawn = TheSim.SpawnPrefab.bind(TheSim);
  vi.spyOn(TheSim, 'SpawnPrefab').mockImplementation((prefab, position, skin) => {
    if (prefab === 'maxwell_smoke' || SCION.test(prefab)) {
      trace.push([tick, prefab, 'SpawnPrefab']);
    }
    const inst = spawn(prefab, position, skin);
    if (prefab === 'maxwell_smoke') {
      // What SpawnScionAtXZ draws next.
      draws = [low ? 0 : 0.99];
    } else if (inst && SCION.test(prefab)) {
      watchScion(inst);
    }
    return inst;
  });
  TheWorld.ListenForEvent('ms_sendlightningstrike', () => trace.push([tick, 'world', 'ms_sendlightningstrike']));

  const component = <Name extends string>(id: string, name: Name) =>
    (insts.get(id)!.components as unknown as Record<Name, Record<string, (...args: unknown[]) => unknown>>)[name];
  const run: Record<string, (value: never) => void> = {
    advance: (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        scheduler.advance(1 / 30);
      }
    },
    work: ([id, worker, work]: [string, string, number]) =>
      void component(id, 'workable').WorkedBy(insts.get(worker), work),
    repair: ([item, target, doer]: [string, string, string]) => {
      const [invobject, pile, player] = [item, target, doer].map(id => insts.get(id)!);
      expect(collectUseItemActions(invobject as never, player as never, pile, true)).toContain('REPAIR');
      expect(component(target, 'repairable').Repair(player, invobject)).toBe(true);
    },
    health: ([id, value]: [string, number]) => void component(id, 'health').SetCurrentHealth(value),
  };
  for (const step of steps) {
    const [[kind, value]] = Object.entries(step);
    run[kind](value as never);
  }
  const valid = Object.fromEntries([...insts].map(([id, inst]) => [id, inst.isValid()]));
  const happened = [...trace];
  const told = [...bonds];
  items.dispose();
  inventory.dispose();
  return { trace: happened, bonds: told, valid };
}

it.each(['hammer-scion-1', 'hammer-scion-2', 'hammer-scion-3', 'repair-doer', 'repair-doer-dead', 'repair-remembered'])(
  '%s goes as the recorded one does, and so does its scion',
  name => {
    const scene = scenes.find(entry => entry.name === name)!;
    const { trace, bonds, valid } = replay(scene);
    const piles = scene.entities.filter(({ prefab }) => prefab?.startsWith('chessjunk')).map(({ id }) => id);
    expect(trace).toEqual(luaTrace(scene, piles));
    expect(bonds).toEqual(luaBonds(scene));
    const recorded = scene.states.at(-1)!.entities.filter(({ entity }) => entity in valid);
    expect(valid).toEqual(Object.fromEntries(recorded.map(row => [row.entity, row.valid])));
  },
);
