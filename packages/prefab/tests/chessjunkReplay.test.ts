import { readFile } from 'node:fs/promises';
import { Scene, Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import { scheduler } from '@dontstarve-web/signals';
import { mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { CHESSJUNK_IDS, type ChessJunkId, ChessJunkInstance, chessJunkPrefabs } from '../src/chessjunk';
import { CHESSJUNK1_CONFIG as CONFIG } from '../src/generated/chessjunk1.schema';
import { createEmptyEntity, PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { TheWorld } from '../src/TheWorld';

/**
 * The recorded scenarios of tools/profile/chessjunk-profile.mjs on the ported pile. As in the recording, what the pile
 * spawns is a stand-in that notes what is asked of it; master-yoth is not here, there are no special events.
 */
interface Operation {
  kind: string;
  name: string;
  target: string;
  args: unknown[];
  entity: number;
}
type Trace = unknown[][];

const operationsOf = async (prefab: ChessJunkId, scenario: string): Promise<Operation[]> => {
  const file = new URL(`../../../tools/profile/snapshots/${prefab}.json`, import.meta.url);
  const { recordings } = JSON.parse(await readFile(file, 'utf8')) as {
    recordings: { scenario: { name: string }; operations: Operation[] }[];
  };
  return recordings.find(recording => recording.scenario.name === scenario)!.operations;
};

/** What the source does once its fn has set OnLoad, its last statement. */
function luaTrace(operations: Operation[]): Trace {
  const start = operations.findLastIndex(({ kind, name }) => kind === 'write' && name === 'OnLoad');
  return operations.slice(start + 1).flatMap(({ kind, target, name, args }): Trace => {
    if (kind === 'return') {
      return [[name, args[0]]];
    }
    switch (`${target}.${name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return [[name, args[0], args[1] ?? false]];
      case 'SoundEmitter.PlaySound':
      case 'inst.DoTaskInTime':
      case 'inst.SetMaterial':
      case 'global.SpawnPrefab':
        return [[name, args[0]]];
      case 'components.lootdropper.AddChanceLoot':
      case 'components.followermemory.RememberLeaderDetails':
        return [[name, ...args]];
      case 'TheWorld.PushEvent':
        return [[name, args[0]]];
      case 'components.lootdropper.DropLoot':
      case 'components.combat.SetTarget':
      case 'inst.TryBefriendChess':
      case 'inst.Remove':
        return [[name]];
      default:
        return [];
    }
  });
}

/** Notes the pile's calls from now on, and answers its SpawnPrefab with stand-ins. */
function traceCalls(inst: ChessJunkInstance, canTarget: boolean): Trace {
  const trace: Trace = [];
  const note = (target: object, method: string, name: string, keep: number, callThrough = true) => {
    const methods = target as Record<string, (...args: unknown[]) => unknown>;
    const original = methods[method];
    vi.spyOn(methods, method).mockImplementation(function (this: unknown, ...args) {
      trace.push([name, ...args.slice(0, keep)]);
      return callThrough ? original.apply(this, args) : undefined;
    });
  };
  for (const method of ['PlayAnimation', 'PushAnimation'] as const) {
    const original = inst.AnimState[method].bind(inst.AnimState);
    vi.spyOn(inst.AnimState, method).mockImplementation((clip, loop = false) => {
      trace.push([method, clip, loop]);
      original(clip, loop);
    });
  }
  note(inst.SoundEmitter!, 'PlaySound', 'PlaySound', 1, false);
  note(inst, 'DoTaskInTime', 'DoTaskInTime', 1);
  note(inst, 'remove', 'Remove', 0);
  note(inst.components.lootdropper, 'AddChanceLoot', 'AddChanceLoot', 2);
  note(inst.components.lootdropper, 'DropLoot', 'DropLoot', 0, false);
  TheWorld.ListenForEvent('ms_sendlightningstrike', () => trace.push(['PushEvent', 'ms_sendlightningstrike']));
  mockSpawnPrefab(prefab => {
    trace.push(['SpawnPrefab', prefab]);
    return {
      SetMaterial: (material: string) => trace.push(['SetMaterial', material]),
      TryBefriendChess: () => {
        trace.push(['TryBefriendChess']);
        return false;
      },
      components: {
        combat: { CanTarget: () => canTarget, SetTarget: () => trace.push(['SetTarget']) },
        follower: { GetLeader: () => undefined },
        followermemory: {
          RememberLeaderDetails: (...details: unknown[]) => trace.push(['RememberLeaderDetails', ...details]),
        },
      },
    };
  });
  return trace;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type Steps = (inst: ChessJunkInstance, trace: Trace, random: (value: number) => void) => void;
const save = (inst: ChessJunkInstance, trace: Trace) => {
  const data: Parameters<NonNullable<typeof inst.OnSave>>[1] = {};
  inst.OnSave!(inst, data);
  trace.push(['OnSave', data.chessJunk ?? {}]);
};
const doer = (): PrefabInstance => {
  const { instance } = createEmptyEntity('wilson');
  (instance as { userid?: string }).userid = 'KU_test';
  return instance;
};
const finish =
  (roll: number): Steps =>
  (inst, _trace, random) => {
    random(roll);
    inst.components.workable.SetWorkLeft(1);
    // The recording calls the finish callback alone, without the blow's hit.
    inst.components.workable.SetOnWorkCallback(undefined);
    inst.components.workable.WorkedBy(doer(), 1);
  };

const SCENARIOS: Record<string, { canTarget?: boolean; steps: Steps }> = {
  'master-hammer': {
    steps: (inst, trace, random) => {
      inst.components.workable.WorkedBy(doer(), 1);
      finish(0.99)(inst, trace, random);
    },
  },
  'master-hammer-scion': { steps: finish(0) },
  'master-hammer-untargetable': { canTarget: false, steps: finish(CONFIG.scion.chance) },
  'master-repair': {
    steps: (inst, trace) => {
      testPlayer({ position: { x: 1, y: 0, z: 0 } });
      const { repairable, workable } = inst.components;
      workable.SetWorkLeft(4);
      repairable.onrepaired!(undefined, {});
      save(inst, trace);
      workable.SetWorkLeft(6);
      repairable.onrepaired!(doer(), {});
      save(inst, trace);
      scheduler.advance(CONFIG.repaired.delay);
    },
  },
  'master-load': {
    steps: (inst, trace) => {
      inst.OnLoad!(inst, {});
      inst.OnLoad!(inst, { chessJunk: { repaired: true, repairerid: 'KU_test', repairerchar: 'wendy' } });
      save(inst, trace);
    },
  },
};

it.each(CHESSJUNK_IDS.flatMap(prefab => Object.keys(SCENARIOS).map(scenario => [prefab, scenario] as const)))(
  '%s goes through %s as the source does',
  async (prefab, scenario) => {
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal(
      'fetch',
      async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
    );
    const operations = await operationsOf(prefab, scenario);
    // The draw of the scion falls as the recorded one did: its low side is the bishop for the first style, else the rook.
    const low = prefab === 'chessjunk1' ? 'bishop_nightmare' : 'rook_nightmare';
    const random = vi
      .spyOn(Math, 'random')
      .mockReturnValue(operations.some(({ name, args }) => name === 'SpawnPrefab' && args[0] === low) ? 0 : 0.99);
    const displays = new PrefabDisplayGroup(new Scene());
    const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {});
    prefabs.register(chessJunkPrefabs());
    try {
      const inst = prefabs.spawnAs(ChessJunkInstance, prefab, new Vector3());
      const { canTarget = true, steps } = SCENARIOS[scenario];
      const trace = traceCalls(inst, canTarget);
      steps(inst, trace, value => void random.mockReturnValue(value));
      expect(trace).toEqual(luaTrace(operations));
    } finally {
      prefabs.dispose();
      displays.dispose();
    }
  },
);
