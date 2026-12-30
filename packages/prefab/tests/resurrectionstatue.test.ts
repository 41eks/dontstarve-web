import { mockWorldFx } from '../../../tests/fixtures/mockSpawnPrefab';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import recorded from '../../../tools/profile/snapshots/resurrectionstatue.json' with { type: 'json' };
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { managedBuildings } from '../../../tests/fixtures/managedBuildings';
import { wilsonPlayer } from '../../../tests/fixtures/wilsonPlayer';
import { executeDebugCommand } from '../../../src/debugCommands';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { Attuner } from '../../componets/src/attuner';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { Health } from '../../componets/src/health';
import { createMemo, createSignal } from '../../signals/src';
import { addComponent } from '../src/components';
import type { PlayerInstance } from '../src/player_common';
import { prefabInstance } from '../src/prefabInstance';
import type { ResurrectionStatueInstance } from '../src/resurrectionstatue';
import type { EntityPersistData } from '../src/saveRecord';
import type { WorldContext } from '../src/worldContext';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function stubArt() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', {
    createElement: () => ({ setAttribute: vi.fn(), style: {} }),
    body: { appendChild: vi.fn() },
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
}

interface Doer {
  readonly userid?: string;
  readonly attuner?: boolean;
  readonly health?: number;
  readonly tags?: readonly string[];
}

function statueWorld({ userid, attuner = false, health = 150, tags = [] }: Doer = {}) {
  stubArt();
  const player = wilsonPlayer();
  (player as { userid?: string }).userid = userid;
  const playerHealth = addComponent(player, 'health', Health, 150);
  playerHealth.SetCurrentHealth(health);
  if (attuner) {
    addComponent(player, 'attuner', Attuner);
  }
  for (const tag of tags) {
    player.addTag(tag);
  }
  const awake = createSignal(true);
  const collapse = vi.fn();
  mockWorldFx({ collapse });
  const world = {
    scene: new THREE.Scene(),
    player: player.transform.model,
    camera: new THREE.PerspectiveCamera(),
    ground: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
    tickingarea: () => createMemo(() => awake.get()),
    spawnGroundItem: vi.fn(),
  } as unknown as WorldContext;
  const buildings = managedBuildings(world);
  const spawn = (components: EntityPersistData = { building: {} }, skinname?: string) =>
    prefabInstance<ResurrectionStatueInstance>(
      buildings.spawnFromSave('resurrectionstatue', {
        id: 'statue',
        transform: { position: [3, 0, -6], rotationY: 0 },
        components,
        ...(skinname ? { skinname } : {}),
      }),
    )!;
  return {
    player,
    awake,
    collapse,
    buildings,
    spawn,
    dispose() {
      buildings.dispose();
      player.remove();
    },
  };
}

type Effect = readonly [name: string, ...args: unknown[]];

/** What the callbacks do, in order: clips, sounds, the health paid, the loot, the collapse and each link's answer. */
function recordEffects(inst: ResurrectionStatueInstance, player: PlayerInstance, collapse: ReturnType<typeof vi.fn>) {
  const effects: Effect[] = [];
  const { PlayAnimation, PushAnimation } = inst.AnimState;
  vi.spyOn(inst.AnimState, 'PlayAnimation').mockImplementation((name, loop) => {
    effects.push(['PlayAnimation', name, loop ?? false]);
    PlayAnimation.call(inst.AnimState, name, loop);
  });
  vi.spyOn(inst.AnimState, 'PushAnimation').mockImplementation((name, loop) => {
    effects.push(['PushAnimation', name, loop ?? false]);
    PushAnimation.call(inst.AnimState, name, loop);
  });
  vi.spyOn(inst.SoundEmitter, 'PlaySound').mockImplementation(path => void effects.push(['PlaySound', path]));
  const health = player.components.health!;
  const { DoDelta } = health;
  vi.spyOn(health, 'DoDelta').mockImplementation((...args) => {
    effects.push(['DoDelta', ...args.slice(0, 4)]);
    return DoDelta.apply(health, args);
  });
  player.ListenForEvent('consumehealthcost', () => void effects.push(['PushEvent', 'consumehealthcost']));
  const loot = inst.components.lootdropper!;
  vi.spyOn(loot, 'DropLoot').mockImplementation(() => void effects.push(['DropLoot']));
  vi.spyOn(loot, 'SpawnLootPrefab').mockImplementation(prefab => {
    effects.push(['SpawnLootPrefab', prefab]);
    return undefined as never;
  });
  collapse.mockImplementation((size: string) => effects.push(['SpawnPrefab', `collapse_${size}`]));
  return effects;
}

type Recording = (typeof recorded.recordings)[number];
type Step = Record<string, unknown>;

/** The same effects in the recording, once fn has returned. */
function luaEffects({ operations }: Recording): Effect[] {
  const constructed = operations.findIndex(op => op.name === 'ListenForEvent' && op.args[0] === 'activateresurrection');
  return operations.slice(constructed + 1).flatMap(({ name, target, kind, args }): Effect[] => {
    const [first, second] = args as unknown[];
    switch (`${target}.${name}`) {
      case 'AnimState.PlayAnimation':
      case 'AnimState.PushAnimation':
        return [[name, first, second ?? false]];
      case 'SoundEmitter.PlaySound':
      case 'components.lootdropper.SpawnLootPrefab':
        return [[name, first]];
      case 'components.lootdropper.DropLoot':
        return [[name]];
      case 'components.health.DoDelta':
        return [[name, ...args.slice(0, 4)]];
      case 'inst.PushEvent':
        return first === 'consumehealthcost' ? [[name, first]] : [];
      case 'global.SpawnPrefab':
        return String(first).startsWith('collapse') ? [[name, first]] : [];
      case 'components.attunable.LinkToPlayer':
        return kind === 'return' ? [[name, ...args]] : [];
      default:
        return [];
    }
  });
}

/** Runs one recorded step on the TypeScript statue. */
function runStep(step: Step, inst: ResurrectionStatueInstance, player: PlayerInstance, effects: Effect[]) {
  const attunable = inst.components.attunable!;
  const [method, , isloading] = ((step.component as unknown[]) ?? []).slice(1) as [string, string, boolean?];
  if (method === 'LinkToPlayer') {
    effects.push([method, ...attunable.LinkToPlayer(player, isloading)]);
  } else if (method === 'UnlinkFromPlayer') {
    attunable.UnlinkFromPlayer(player, isloading);
  } else if (method === 'OnSave') {
    expect(attunable.OnSave()).toEqual({ links: ['KU_player'] });
  } else if (step.save) {
    inst.GetPersistData();
  } else if (step.event) {
    inst.PushEvent('onbuilt', { builder: player });
  } else if (step.taskAt) {
    // PlayAttuneSound, as place ends.
    scheduler.advance(inst.AnimState.GetCurrentAnimationLength());
  } else if (step.run) {
    inst.components.burnable!.onburnt!(inst);
  } else if (step.work) {
    const { workable } = inst.components;
    if ((step.work as string[])[0] === 'SetOnFinishCallback') {
      workable!['onfinish']!(inst, player);
    } else {
      workable!['onwork']!(inst, player, 0, 1);
    }
  } else {
    throw new Error(`Unknown step ${JSON.stringify(step)}`);
  }
}

const played = recorded.recordings.filter(({ scenario }) => 'doer' in scenario && scenario.name !== 'load-burnt');

it.each(played.map(recording => [recording.scenario.name, recording] as const))(
  'does what the Lua statue recorded: %s',
  (_name, recording) => {
    const { doer, steps, queries } = recording.scenario as unknown as {
      doer: Doer;
      steps: Step[];
      queries: { burnable: { IsBurning: boolean } };
    };
    const { player, collapse, spawn, dispose } = statueWorld(doer);
    try {
      const inst = spawn();
      const effects = recordEffects(inst, player, collapse);
      if (queries.burnable.IsBurning) {
        vi.spyOn(inst.components.burnable!, 'IsBurning').mockReturnValue(true);
      }
      for (const step of steps) {
        runStep(step, inst, player, effects);
      }
      expect(effects).toEqual(luaEffects(recording));
    } finally {
      dispose();
    }
  },
);

it('loads its art, tags and burnt state, and keeps its clip and snow symbol through a tile sleep', async () => {
  const { awake, spawn, dispose } = statueWorld();
  try {
    const inst = spawn({ building: {} }, 'resurrectionstatue_monster');
    expect(inst.AnimState.IsCurrentAnimation('idle')).toBe(true);
    // The base archive is shared with the statues of the tests above.
    await vi.waitFor(() =>
      expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toContain(
        '/dst/data/anim/dynamic/resurrectionstatue_monster.zip',
      ),
    );
    expect(inst.skinId).toBe('resurrectionstatue_monster');
    expect(inst.minimap.icon).toBe('resurrect.png');
    expect(inst.listTags()).toEqual(expect.arrayContaining(['structure', 'resurrector']));
    awake.set(false);
    awake.set(true);
    expect(inst.AnimState.IsCurrentAnimation('idle')).toBe(true);
    expect(inst.sprite.sprite.value.snowCovered).toBe(true);
    inst.remove();

    const burnt = spawn({ building: { burnt: true } });
    expect(burnt.hasTag('burnt')).toBe(true);
    expect(burnt.AnimState.IsCurrentAnimation('burnt')).toBe(true);
    expect(burnt.components.attunable).toBeUndefined();
    expect(burnt.components.burnable).toBeUndefined();
    expect(burnt.GetPersistData().building).toEqual({ burnt: true });
  } finally {
    dispose();
  }
});

it('releases the player when another effigy is attuned, or when it is removed', () => {
  const { player, buildings, spawn, dispose } = statueWorld({ userid: 'local', attuner: true });
  try {
    const first = spawn();
    const second = prefabInstance<ResurrectionStatueInstance>(
      buildings.spawnFromSave('resurrectionstatue', {
        id: 'second',
        transform: { position: [9, 0, -6], rotationY: 0 },
        components: { building: {}, attunable: { links: ['local'] } },
      }),
    )!;
    const attuner = player.components.attuner!;
    // The load links the player, without its cost.
    expect(attuner.GetAttunedTarget('remoteresurrector')).toBe(second);
    expect(player.components.health!.currenthealth).toBe(150);
    expect(first.components.attunable!.LinkToPlayer(player)).toEqual([true]);
    expect(player.components.health!.currenthealth).toBe(110);
    expect(second.components.attunable!.IsAttuned(player)).toBe(false);
    expect(attuner.GetAttunedTarget('remoteresurrector')).toBe(first);
    first.remove();
    expect(attuner.HasAttunement('remoteresurrector')).toBe(false);
  } finally {
    dispose();
  }
});

it('spawns through c_spawn, keeps its links, skin and position through c_save, and is no item', async () => {
  const source = statueWorld({ userid: 'local', attuner: true });
  const loaded = statueWorld({ userid: 'local', attuner: true });
  const inventory = createPickupInventory();
  try {
    let inst!: ResurrectionStatueInstance;
    const spawn = async (id: string) => {
      if (id !== 'resurrectionstatue') {
        return false;
      }
      inst = source.spawn({ building: {} }, 'resurrectionstatue_barber');
      return true;
    };
    expect((await executeDebugCommand('c_spawn("resurrectionstatue")', inventory, spawn)).ok).toBe(true);
    expect((await executeDebugCommand('c_give("resurrectionstatue")', inventory, spawn)).ok).toBe(false);
    inst.components.attunable!.LinkToPlayer(source.player);
    let json = '';
    const save = () => {
      const records = source.buildings.exportRecords().filter(({ prefabId }) => prefabId === 'resurrectionstatue');
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: {
            resurrectionstatue: records.map(({ record }) => ({
              ...record,
              transform: { ...record.transform, position: [...record.transform.position] },
            })),
          },
          inventory: inventory.exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    };
    expect((await executeDebugCommand('c_save()', inventory, undefined, save)).ok).toBe(true);
    const [record] = deserializeSave(json, SAVE_CATALOG).world.entities.resurrectionstatue;
    expect(record).toMatchObject({
      skinname: 'resurrectionstatue_barber',
      transform: { position: [3, 0, -6] },
      components: { attunable: { links: ['local'] } },
    });
    const restored = prefabInstance<ResurrectionStatueInstance>(
      loaded.buildings.spawnFromSave('resurrectionstatue', record),
    )!;
    expect(restored.components.attunable!.IsAttuned(loaded.player)).toBe(true);
    expect(restored.AnimState.IsCurrentAnimation('idle')).toBe(true);
  } finally {
    source.dispose();
    loaded.dispose();
    inventory.dispose();
  }
});
