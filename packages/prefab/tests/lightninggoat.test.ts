import { bindWorldContent } from '@dontstarve-web/signals';
import { createTestWorldSources } from '../../../tests/fixtures/worldContentFixture';
import { HerdInstance, herdPrefabs } from '../src/herds';
import { dstUnitsToWorld } from '../../animation/src/units';
import { readFile } from 'node:fs/promises';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LightningGoatInstance, lightningGoatPrefabs } from '../src/lightninggoat';
import { LIGHTNINGGOAT_CONFIG as CONFIG } from '../src/generated/lightninggoat.schema';
import { SendLightningStrike } from '../src/lightning';
import { createSignal, type WorldPhase, type WorldContentEnvironment } from '@dontstarve-web/signals';
import { Update } from '../../prefab/src/update';
import { LoadPostPass, PrefabEntityManager, PrefabInstance, type NewEnt } from '../src/prefabInstance';
import { PrefabDisplayGroup, SpriteState } from '../../display/src';
import type { EntitySaveRecord } from '../src/saveRecord';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { scheduler } from '../../componets/src/gameTimeScheduler';

vi.mock('../src/sound', async importOriginal => ({
  ...(await importOriginal<object>()),
  PlaySound: vi.fn(() => ({ stop() {}, isPlaying: () => false })),
}));

const DAY = 480;
const UNIT = 3;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** lightninggoat as the application wires it: its world services, the shared PrefabEntityManager and component updates. */
function setup(random: () => number = () => 0) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (url: string) =>
        new Response(
          await readFile(new URL(`../../../public/dst/data/anim/${url.split('/').at(-1)}`, import.meta.url)),
        ),
    ),
  );
  const clock = createSignal<{ phase: WorldPhase }>({ phase: 'day' }),
    cycle = createSignal<WorldPhase>('day');
  const sources = {
    ...createTestWorldSources(),
    playerpositions: createSignal<THREE.Vector3[]>([]),
    snowLevel: createSignal(0),
    wind: createSignal({ angle: 0, velocity: 1 }),
    perishTick: createSignal({ time: 0, total: 0 }),
    temperature: createSignal(30),
    cycle,
    season: createSignal({ season: 'spring', progress: 0.5 }),
  } satisfies WorldContentEnvironment;
  bindWorldContent(sources);
  vi.spyOn(Math, 'random').mockImplementation(random);
  const world = {
    clock,
    random,
    secondsUntilNextDay: (now: number) => DAY - (now % DAY),
  };
  const physics = new PhysicsWorld(),
    displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(
    displays,
    '/dst/data/anim',
    { physics },
    { ...lightningGoatPrefabs(), ...herdPrefabs({ ...world, random }) },
  );
  const inst = prefabs.spawnAs(LightningGoatInstance, 'lightninggoat', new THREE.Vector3());
  return {
    world,
    prefabs,
    inst,
    /** AnimState:SetBuild and AnimState:Show/Hide("fx") as the entity declares them to its display. */
    build: () => {
      const build = inst.sprite.sprite.value.appearance.get('archive-build');
      return build?.kind === 'archive-build' ? build.archive : undefined;
    },
    fxShown: () => {
      const layer = inst.sprite.sprite.value.appearance.get('layer:fx');
      return layer?.kind === 'layer' && !layer.hidden;
    },
    record: () => prefabs.exportRecords().find(({ record }) => record.id === inst.entityId)!.record,
    restore: (record: EntitySaveRecord) => prefabs.restore('lightninggoat', record) as LightningGoatInstance,
    strike: (position: THREE.Vector3) => SendLightningStrike(position),
    endDay: () => {
      scheduler.advance(world.secondsUntilNextDay(scheduler.now));
      sources.cycles.set(sources.cycles.value + 1);
    },
    tick: (seconds: number) => {
      for (let i = 0; i < Math.round(seconds * 10); i++) {
        scheduler.advance(0.1);
        physics.step(0.1);
        Update(0.1);
      }
    },
    addPlayer: (position: THREE.Vector3) => {
      const player = new PrefabInstance('wilson', new SpriteState({ name: 'idle_loop', billboard: true }));
      for (const tag of ['player', 'character']) {
        player.addTag(tag);
      }
      player.setPosition(position.x, position.y, position.z);
      prefabs.track(player);
      return player;
    },
    dispose: () => {
      prefabs.dispose();
      displays.dispose();
    },
  };
}

describe('lightninggoat', () => {
  it('is an uncharged lightning rod that grazes and bleats on the source idle timeout', () => {
    const s = setup();
    try {
      expect(
        ['lightninggoat', 'animal', 'lightningrod', 'herdmember', 'saltlicker', 'locomotor'].every(tag =>
          s.inst.hasTag(tag),
        ),
      ).toBe(true);
      expect(s.inst.hasTag('charged')).toBe(false);
      expect([s.inst.components.health.maxhealth, s.inst.components.herdmember.herdprefab]).toEqual([
        CONFIG.health,
        'lightninggoatherd',
      ]);
      expect(s.inst.sg.inst).toBe(s.inst);
      expect([s.build(), s.fxShown(), s.inst.light.peek(), s.inst.sg.stateName]).toEqual([
        undefined,
        false,
        undefined,
        'idle',
      ]);
      // idle: SetTimeout(math.random() * 4 + 2) → bleet, with the brain stopped so Wander does not start a walk.
      s.inst.StopBrain();
      s.tick(2.1);
      expect(s.inst.sg.stateName).toBe('bleet');
    } finally {
      s.dispose();
    }
  });

  it('uses a small propagator during the medium character burn and stops at its game-time deadline', () => {
    const s = setup();
    try {
      const { burnable, propagator } = s.inst.components;
      expect(burnable!.canlight).toBe(false);
      expect(propagator!.AcceptsHeat()).toBe(false);
      expect(propagator!.flashpoint).toBeGreaterThanOrEqual(5);
      expect(propagator!.flashpoint).toBeLessThanOrEqual(10);
      burnable!.Ignite();
      scheduler.advance(7.5);
      expect(propagator!.spreading.value).toBe(true);
      expect(burnable!.IsBurning()).toBe(true);
      scheduler.advance(0.5);
      expect(propagator!.spreading.value).toBe(false);
      expect(burnable!.IsBurning()).toBe(false);
      expect(s.inst.persists).toBe(true);
    } finally {
      s.dispose();
    }
  });

  it('gives up a target once it has gone LIGHTNING_GOAT_CHASE_DIST from its herd', () => {
    const s = setup();
    try {
      const { combat, herdmember } = s.inst.components;
      const herd = s.prefabs.spawn('lightninggoatherd', new THREE.Vector3())!;
      vi.spyOn(herdmember, 'GetHerd').mockReturnValue(herd as never);
      const target = s.addPlayer(new THREE.Vector3()) as never;
      const keeps = (units: number) => {
        s.inst.setPosition(units * UNIT, 0, 0);
        return combat.keeptargetfn!(s.inst as never, target);
      };
      const { chaseDist } = CONFIG.combat;
      expect([keeps(chaseDist - 1), keeps(chaseDist + 1)]).toEqual([true, false]);
    } finally {
      s.dispose();
    }
  });

  it('is charged by a lightning strike it draws, and discharges after three day boundaries', () => {
    const s = setup();
    try {
      // weather.lua: the nearest lightningrod within 40 draws the strike and receives "lightningstrike".
      expect(s.strike(new THREE.Vector3(30 * UNIT, 0, 0)).x).toBe(0);
      expect(s.inst.sg.stateName).toBe('shocked');
      expect(['charged', 'electricdamageimmune'].every(tag => s.inst.hasTag(tag))).toBe(true);
      expect([s.build(), s.fxShown(), !!s.inst.light.peek(), s.inst.components.electricattacks !== undefined]).toEqual([
        CONFIG.chargedBuild,
        true,
        true,
        true,
      ]);
      expect(s.inst.components.inspectable.getstatus?.()).toBe('CHARGED');
      expect(s.inst.AnimState.json.value.bloom).toBe(true);
      expect(s.record().components.lightninggoat).toEqual({ charged: true, chargeleft: 3 });
      s.endDay();
      s.endDay();
      expect([s.inst.charged, s.inst.chargeleft]).toEqual([true, 1]);
      s.endDay();
      expect([s.inst.charged, s.inst.chargeleft, s.inst.light.peek(), s.inst.sg.stateName]).toEqual([
        false,
        undefined,
        undefined,
        'discharge',
      ]);
      expect(s.inst.AnimState.json.value.bloom).toBeUndefined();
      expect(s.inst.hasTag('charged') || s.inst.components.electricattacks !== undefined).toBe(false);
      // discharge's frame 18 restores the plain build and hides the fx layer.
      expect(s.build()).toBe(CONFIG.chargedBuild);
      s.tick(0.7);
      expect([s.build(), s.fxShown()]).toEqual([CONFIG.build, false]);
      expect(s.record().components.lightninggoat).toBeUndefined();
    } finally {
      s.dispose();
    }
  });

  it('saves its health, herd location and charge through c_save, and loads a charge without the shocked state', () => {
    const s = setup();
    try {
      s.inst.components.health.SetVal(460);
      s.inst.components.knownlocations.RememberLocation('herd', new THREE.Vector3(30, 0, 60));
      s.strike(s.inst.position.clone());
      s.endDay();
      const template = deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG);
      const json = serializeSave(
        template,
        {
          entities: { lightninggoat: [s.record()] } as never,
          inventory: createInventoryStore([]).exportSaved(),
          elapsedSeconds: 0,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
      const [saved] = deserializeSave(json, SAVE_CATALOG).world.entities.lightninggoat;
      expect(saved.components).toMatchObject({
        health: { health: 460, maxhealth: CONFIG.health },
        lightninggoat: { charged: true, chargeleft: 2 },
      });
      const restored = s.restore({ ...saved, id: 'restored' });
      expect([restored.charged, restored.chargeleft, restored.components.health.currenthealth]).toEqual([true, 2, 460]);
      expect(restored.components.knownlocations.GetLocation('herd')).toMatchObject({ x: 30, z: 60 });
      expect(restored.sg.stateName).toBe('idle');
      expect(!!restored.light.peek()).toBe(true);
    } finally {
      s.dispose();
    }
  });

  it('gathers nearby goats into its herd, saves the members through the post pass and goes with the last one', () => {
    const s = setup();
    let t: ReturnType<typeof setup> | undefined;
    try {
      const second = s.prefabs.spawnAs(
        LightningGoatInstance,
        'lightninggoat',
        new THREE.Vector3(dstUnitsToWorld(4), 0, 0),
      );
      // herdmember: 8.1 s in, the first goat's SpawnPrefab("lightninggoatherd") gathers both; the second finds its herd.
      s.tick(8.2);
      const herds = [...s.prefabs.instances('lightninggoatherd')];
      expect(herds).toHaveLength(1);
      const herd = herds[0] as HerdInstance;
      expect([...herd.components.herd.members.keys()]).toEqual(expect.arrayContaining([s.inst, second]));
      expect(second.components.herdmember.GetHerd()).toBe(herd);
      // Each OnUpdate (every 6 to 8 s) moves the herd to its members and tells them where it is.
      s.tick(8);
      expect(s.inst.components.knownlocations.GetLocation('herd')).toEqual(herd.position);

      const records = s.prefabs.exportRecords();
      // Its goats run on the same clock, so the loaded world starts once the saved one is done.
      t = setup();
      const { prefabs } = t;
      expect(records.find(({ prefabId }) => prefabId === 'lightninggoatherd')!.record.components.herd!.members).toEqual(
        expect.arrayContaining([s.inst.entityId, second.entityId]),
      );
      const newents = new Map<string, NewEnt>(
        records.map(({ prefabId, record }) => [
          record.id,
          { entity: prefabs.restore(prefabId, record), data: record.components },
        ]),
      );
      LoadPostPass(newents);
      const restored = newents.get(herd.entityId!)!.entity as HerdInstance;
      expect([...restored.components.herd.members.keys()]).toEqual(
        expect.arrayContaining([newents.get(s.inst.entityId!)!.entity, newents.get(second.entityId!)!.entity]),
      );

      second.components.health.Kill();
      expect(herd.components.herd.membercount).toBe(1);
      expect(second.components.knownlocations.GetLocation('herd')).toBeUndefined();
      s.inst.remove();
      expect(herd.isRemoved).toBe(true);
    } finally {
      s.dispose();
      t?.dispose();
    }
  });

  it('faces a player within 10 units and then runs from it', () => {
    const s = setup();
    try {
      const player = s.addPlayer(new THREE.Vector3(5 * UNIT, 0, 0));
      s.tick(1);
      expect(s.inst.sg?.hasStateTag('moving') || s.inst.sg.stateName === 'idle').toBe(true);
      s.tick(6);
      expect(s.inst.position.distanceTo(player.position)).toBeGreaterThan(8 * UNIT);
    } finally {
      s.dispose();
    }
  });
});
