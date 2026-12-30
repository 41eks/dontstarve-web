import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { ChannelCaster } from '../../componets/src/channelcaster';
import { Combat } from '../../componets/src/combat';
import { DamageTypeBonus } from '../../componets/src/damagetypebonus';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { Health } from '../../componets/src/health';
import { PlanarEntity } from '../../componets/src/planarentity';
import { SpellBookCooldowns } from '../../componets/src/spellbookcooldowns';
import { ItemWorldFixture } from '../../../tests/fixtures/itemWorldFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { bindTestWorld } from '../../../tests/fixtures/worldContentFixture';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { addComponent } from '../src/components';
import { flamethrowerFxPrefabs } from '../src/flamethrower_fx';
import { pigmanPrefabs } from '../src/pigman';
import type { PrefabInstance } from '../src/prefabInstance';
import { punchingBagPrefabs } from '../src/punchingbag';
import { spellbookcooldownPrefabs } from '../src/spellbookcooldown';
import { TheSim } from '../src/TheSim';
import { FireFxHost } from '../src/treeFire';
import { Update, WallUpdate } from '../src/update';
import { wargMutatedFxPrefabs } from '../src/warg_mutated_fx';
import type { EmberCaster, WillowEmberInstance } from '../src/willow_ember';
import type { PrefabWorldContext } from '../src/worldContext';

interface Operation {
  tick: number;
  entity?: string;
  kind: string;
  name: string;
  data?: { damage?: number; attacker?: { entity?: string }; target?: { entity?: string } };
}
type Hit = readonly [tick: number, entity: string, damage: number];

/** The scenes the original willow_ember, flamethrower_fx and warg_mutated_fx were recorded in (tools/profile). */
const { scenes } = JSON.parse(
  await readFile(new URL('../../../tools/profile/snapshots/willow_ember.json', import.meta.url), 'utf8'),
) as { scenes: { name: string; operations: Operation[] }[] };
const operationsOf = (name: string): Operation[] => scenes.find(scene => scene.name === name)!.operations;

/** The flame's hits as [tick, entity, damage], those of one tick by name. */
const inOrder = (hits: Hit[]): Hit[] =>
  hits
    .map(([tick, entity, damage]): Hit => [tick, entity, Number(damage.toFixed(6))])
    .sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
const recordedHits = (name: string): Hit[] =>
  inOrder(
    operationsOf(name)
      .filter(({ name, data }) => name === 'attacked' && data?.attacker?.entity === 'willow')
      .map(({ tick, entity, data }): Hit => [tick, entity!, data!.damage!]),
  );
const recordedTick = (scene: string, event: string, entity: string): number =>
  operationsOf(scene).find(operation => operation.name === event && operation.entity === entity)!.tick;

const dt = 1 / 30;
let sources: ReturnType<typeof bindTestWorld>;
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  let seed = 42;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  });
  sources = bindTestWorld();
  worldMap();
});
afterEach(() => {
  sources.unbind();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Willow at the origin facing +x with 8 embers, as the scenes' `willow` and `cast` steps make them. */
function setup({ skills = ['willow_allegiance_lunar_fire'] } = {}) {
  const inventory = createPickupInventory();
  const items = new ItemWorldFixture(
    new THREE.Scene(),
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new THREE.Group(),
  );
  const { prefabs } = items;
  prefabs.register(flamethrowerFxPrefabs());
  prefabs.register(wargMutatedFxPrefabs());
  prefabs.register(spellbookcooldownPrefabs());
  prefabs.register(pigmanPrefabs({ isInLight: () => true }));
  prefabs.register(
    punchingBagPrefabs({ fire: FireFxHost.create(), sprites: items.world.sprites } as unknown as PrefabWorldContext),
  );

  const willow = testPlayer({
    inventory,
    prefab: 'willow',
    tags: ['character', 'ember_master', 'player_lunar_aligned'],
  }) as ReturnType<typeof testPlayer> & EmberCaster & { readonly components: { damagetypebonus?: DamageTypeBonus } };
  addComponent(willow, 'health', Health, 120);
  addComponent(willow, 'combat', Combat);
  addComponent(willow, 'damagetypebonus', DamageTypeBonus);
  willow.components.damagetypebonus!.AddBonus('shadow_aligned', willow, 1.1);
  addComponent(willow, 'channelcaster', ChannelCaster);
  addComponent(willow, 'spellbookcooldowns', SpellBookCooldowns);
  addComponent(
    willow,
    'skilltreeupdater',
    class {
      IsActivated = (skill: string) => skills.includes(skill);
    },
  );

  const ember = TheSim.SpawnPrefab('willow_ember', willow.getPosition()) as unknown as WillowEmberInstance;
  ember.components.stackable.SetStackSize(8);
  inventory.GiveItem(ember);

  let tick = 0;
  const hits: Hit[] = [];
  const spawned: { tick: number; prefab: string; inst: PrefabInstance }[] = [];
  const spawn = prefabs.spawn.bind(prefabs);
  vi.spyOn(prefabs, 'spawn').mockImplementation((...args) => {
    const inst = spawn(...args);
    spawned.push({ tick, prefab: args[0], inst });
    return inst;
  });
  const target = new THREE.Vector3(dstUnitsToWorld(6), 0, 0);
  return {
    willow,
    ember,
    inventory,
    hits,
    spawned,
    tick: () => tick,
    of: (prefab: string) => spawned.filter(entry => entry.prefab === prefab),
    /** A target `x`, `z` DST units from the origin, whose hits by Willow are recorded as `entity`. */
    place(prefab: string, entity: string, x: number, z = 0): PrefabInstance {
      const inst = spawn(prefab, new THREE.Vector3(dstUnitsToWorld(x), 0, dstUnitsToWorld(z)));
      inst.ListenForEvent('attacked', (_inst, data) => {
        const { attacker, damage } = data as { attacker?: unknown; damage: number };
        if (attacker === willow) {
          hits.push([tick, entity, damage]);
        }
      });
      return inst;
    },
    cast() {
      ember.components.spellbook.SelectSpell(1);
      return ember.components.aoespell.CanCast(willow, target)
        ? ember.components.aoespell.CastSpell(willow, target)
        : undefined;
    },
    advance(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        tick += 1;
        WallUpdate(dt);
        scheduler.advance(dt);
        Update(dt);
      }
    },
    dispose() {
      items.dispose();
      inventory.dispose();
    },
  };
}

it('burns the pigmen ahead every 11 ticks for 5 s, and none beside or behind, as the recording does', () => {
  const scene = setup();
  try {
    const { willow, inventory } = scene;
    const pigmen = {
      near: scene.place('pigman', 'near', 3),
      middle: scene.place('pigman', 'middle', 6, 1),
      end: scene.place('pigman', 'end', 9, -1),
      beside: scene.place('pigman', 'beside', 5, 6),
      behind: scene.place('pigman', 'behind', -4),
    };
    let stopped: number | undefined;
    willow.ListenForEvent('stopchannelcast', () => {
      stopped = scene.tick();
    });

    expect(scene.cast()).toEqual([true]);
    // Five of the eight embers.
    expect(inventory.Has('willow_ember', 3)).toBe(true);
    expect(inventory.Has('willow_ember', 4)).toBe(false);
    expect(willow.components.channelcaster!.IsChanneling()).toBe(true);

    scene.advance(200);
    expect(inOrder(scene.hits)).toEqual(recordedHits('flame-pigmen'));
    for (const name of ['near', 'middle', 'end'] as const) {
      expect(pigmen[name].components.health!.IsDead(), name).toBe(true);
    }
    expect(stopped).toBe(recordedTick('flame-pigmen', 'stopchannelcast', 'willow'));
    // The flamethrower waits 1 s for its last flames, and every flame and ember goes with it or after it.
    expect(scene.of('flamethrower_fx').map(({ inst }) => inst.isRemoved)).toEqual([true]);
    scene.advance(100);
    expect(scene.spawned.filter(({ prefab, inst }) => prefab.startsWith('warg_') && !inst.isRemoved)).toEqual([]);
    // Ended flames burn again: fewer were made than the 60 bursts of 5 s.
    expect(scene.of('warg_mutated_breath_fx').length).toBeLessThan(30);
  } finally {
    scene.dispose();
  }
});

it('hits a planar and a shadow aligned bag with the recorded damage', () => {
  const scene = setup();
  try {
    scene.place('punchingbag', 'bag', 3);
    // punchingbag_lunar and punchingbag_shadow have no port: the bag with their component and tag.
    for (const [entity, x, tag] of [
      ['lunar', 5, 'lunar_aligned'],
      ['shadow', 7, 'shadow_aligned'],
    ] as const) {
      const bag = scene.place('punchingbag', entity, x);
      addComponent(bag, 'planarentity', PlanarEntity);
      bag.addTag(tag);
    }
    expect(scene.cast()).toEqual([true]);
    scene.advance(45);
    // How big a flame is drawn decides which burst first reaches the far bags: there the ticks between hits compare.
    const course = (hits: Hit[], entity: string) => {
      const own = hits.filter(hit => hit[1] === entity);
      return own.map(([tick, , damage]) => [tick - own[0][0], damage]);
    };
    const [ts, lua] = [inOrder(scene.hits), recordedHits('flame-bags')];
    expect(ts[0]).toEqual(lua[0]);
    for (const entity of ['bag', 'lunar', 'shadow']) {
      expect(course(lua, entity), entity).toHaveLength(4);
      expect(course(ts, entity), entity).toEqual(course(lua, entity));
    }
    const damage = (entity: string) => ts.find(hit => hit[1] === entity)![2];
    expect(damage('lunar')).toBeLessThan(damage('bag'));
    expect(damage('shadow')).toBeGreaterThan(damage('bag'));
  } finally {
    scene.dispose();
  }
});

it('stops with the channelling, while the spell stays on cooldown for 13 s', () => {
  const scene = setup();
  try {
    const { willow, ember, inventory } = scene;
    scene.place('punchingbag', 'bag', 3);
    expect(scene.cast()).toEqual([true]);
    scene.advance(30);
    expect(willow.components.channelcaster!.StopChanneling()).toBe(true);
    ember.components.stackable.SetStackSize(8);
    expect(scene.cast()).toEqual([false, 'SPELL_ON_COOLDOWN']);
    expect(inventory.Has('willow_ember', 8)).toBe(true);

    const ended = recordedTick('flame-interrupted', 'onremove', 'spellbookcooldown#1');
    const cooldowns = willow.components.spellbookcooldowns!;
    scene.advance(ended - 2 - scene.tick());
    expect(inOrder(scene.hits)).toEqual(recordedHits('flame-interrupted'));
    expect(cooldowns.IsInCooldown('lunar_fire')).toBe(true);
    scene.advance(3);
    expect(cooldowns.IsInCooldown('lunar_fire')).toBe(false);
    expect(scene.cast()).toEqual([true]);
  } finally {
    scene.dispose();
  }
});

it('needs the skill, five embers and an ember master', () => {
  const unskilled = setup({ skills: [] });
  try {
    expect(unskilled.cast()).toBeUndefined();
  } finally {
    unskilled.dispose();
  }
  const scene = setup();
  try {
    const { willow, ember } = scene;
    ember.components.stackable.SetStackSize(4);
    expect(scene.cast()).toEqual([false, 'NOT_ENOUGH_EMBERS']);
    expect(ember.components.stackable.StackSize()).toBe(4);
    willow.removeTag('ember_master');
    expect(scene.cast()).toBeUndefined();
    expect(scene.of('flamethrower_fx')).toEqual([]);
  } finally {
    scene.dispose();
  }
});
