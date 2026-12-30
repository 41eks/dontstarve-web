import { mockSpawnPrefab } from '../fixtures/mockSpawnPrefab';
import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { scheduler } from '../../packages/signals/src/gameTimeScheduler';
import type { InventoryStore } from '../../packages/inventory/src';
import type { PlayerInstance } from '../../packages/prefab/src/player_common';
import { Update } from '../../packages/prefab/src/update';
import { wanda } from '../../packages/prefab/src/wanda';
import { FRAMES } from '../../packages/stategraphs/src/stategraph';
import { arrivingPlayer } from '../../src/save/migration';
import { registerPlayer } from '../fixtures/playerVisual';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { testPlayer } from '../fixtures/testPlayer';

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Wanda as the application creates her: a talker added after the prefab's fn, then OnNewSpawn. */
async function newWanda(spawn = true) {
  const { Talker } = await import('../../packages/componets/src/talker');
  const { addComponent } = await import('../../packages/prefab/src/components');
  const prefab = wanda('/dst/data/anim', new World(), {});
  registerPlayer(prefab.model);
  await prefab.display.artLoaded();
  const inst = prefab.instance as PlayerInstance & { readonly components: { readonly inventory: InventoryStore } };
  const inventory = createPickupInventory();
  testPlayer({ entity: inst, inventory });
  addComponent(inst, 'talker', Talker);
  const states: string[] = [];
  inst.ListenForEvent('newstate', () => void states.push(inst.sg.stateName));
  if (spawn) {
    inst.OnNewSpawn!(inst);
  }
  return {
    inst,
    inventory,
    states,
    dispose() {
      inventory.dispose();
      inst.remove();
      prefab.display.dispose();
    },
  };
}

function ticks(count: number): void {
  for (let i = 0; i < count; i++) {
    scheduler.advance(FRAMES);
  }
}

function setHealth(inst: PlayerInstance, value: number): void {
  inst.components.health.SetVal(value);
  inst.PushEvent('healthdelta', { oldpercent: 0, newpercent: value / 60 } as never);
}

it('ages with her health: the state, voice, skin, strength and warp distance of each age', async () => {
  const { inst, states, dispose } = await newWanda();
  try {
    expect(inst.components.health).toMatchObject({ currenthealth: 42, maxhealth: 60, canheal: false });
    expect(inst.age_state).toBe('normal');
    const say = vi.spyOn(inst.components.talker!, 'Say');
    ticks(3);
    // The replay's age-older: the event waits for the line's ontalk, and the state comes before it.
    setHealth(inst, 10);
    expect(inst.age_state).toBe('old');
    expect(inst.sg.stateName).not.toBe('becomeolder_wanda');
    ticks(2);
    expect(states).toContain('becomeolder_wanda');
    expect(states).not.toContain('talk');
    expect(say).toHaveBeenCalledOnce();
    expect(inst.talksoundoverride).toBe('wanda2/characters/wanda/talk_old_LP');
    expect(inst.hasTag('slowbuilder')).toBe(true);
    expect(inst.components.inventory!.noheavylifting).toBe(true);
    expect(inst.components.workmultiplier!.GetMultiplier('HAMMER')).toBe(0.75);
    // The skin follows half a second later.
    const SetSkinMode = vi.spyOn(inst.components.skinner!, 'SetSkinMode');
    ticks(16);
    expect(SetSkinMode).toHaveBeenLastCalledWith('old_skin', 'wilson');
    // From old to young she passes the normal age first.
    ticks(120);
    setHealth(inst, 55);
    expect(inst.age_state).toBe('normal');
    expect(inst.hasTag('slowbuilder')).toBe(false);
    setHealth(inst, 55);
    expect(inst.age_state).toBe('young');
    // Hidden, she changes at once and says nothing.
    say.mockClear();
    inst.Hide();
    setHealth(inst, 5);
    expect(inst.age_state).toBe('old');
    expect(say).not.toHaveBeenCalled();
  } finally {
    dispose();
  }
});

it('turns damage into years, which heal only through valid causes', async () => {
  const { inst, dispose } = await newWanda();
  const { health } = inst.components;
  try {
    // 50 damage are 20 years, which pass over time.
    health.DoDelta(-50, false, 'spider');
    expect(health.currenthealth).toBe(42);
    // Ten seconds pass them, and a quarter of a year more.
    const pass = () => {
      for (let i = 0; i < 300; i++) {
        Update(FRAMES);
      }
    };
    pass();
    expect(health.currenthealth).toBe(22);
    health.DoDelta(20, false, 'meatballs');
    pass();
    expect(health.currenthealth).toBeLessThanOrEqual(22);
    health.DoDelta(20, true, 'pocketwatch_heal');
    pass();
    expect(health.currenthealth).toBeGreaterThan(26);
  } finally {
    dispose();
  }
});

it('leaves no skeleton, is an old ghost, and a haunted second chance watch raises her where she died', async () => {
  const { inst, states, dispose } = await newWanda();
  try {
    inst.setPosition(5, 0, 3);
    const spawned = vi.fn();
    mockSpawnPrefab(spawned);
    inst.components.health.SetVal(0);
    inst.PushEvent('death', { cause: 'spider' } as never);
    ticks(400);
    expect(states).toContain('death');
    expect(inst.hasTag('playerghost')).toBe(true);
    expect(spawned).not.toHaveBeenCalledWith('skeleton_player', expect.anything());
    // TUNING.RESURRECT_HEALTH in years.
    expect(inst.components.health.currenthealth).toBe(20);
    inst.setPosition(20, 0, 20);
    const source = {
      prefab: 'pocketwatch_revive',
      isValid: () => true,
      position: { x: 20, y: 0, z: 20 },
      hasTag: () => false,
      PushEvent: vi.fn(),
    };
    inst.PushEvent('respawnfromghost', { source, from_haunt: true } as never);
    ticks(30);
    expect(states).toContain('rewindtime_rebirth');
    expect(inst.position).toMatchObject({ x: 5, z: 3 });
    expect(source.PushEvent).toHaveBeenCalledWith('activateresurrection', inst.transform.model);
    expect(inst.hasTag('playerghost')).toBe(false);
    expect(inst.components.health.canheal).toBe(false);
    expect(inst.age_state).toBe('normal');
  } finally {
    dispose();
  }
});

it('keeps her warp history in the save, but not across shards', async () => {
  const { inst, dispose } = await newWanda();
  const restored = await newWanda(false);
  try {
    const warp = inst.components.positionalwarp!;
    ticks(2);
    for (const x of [10, 20, 30]) {
      inst.setPosition(x, 0, 0);
      ticks(40);
    }
    expect(warp.GetHistoryPosition(false)).toBeDefined();
    const saved = inst.GetPersistData();
    restored.inst.SetPersistData(saved);
    expect(restored.inst.components.positionalwarp!.OnSave()).toEqual(warp.OnSave());
    expect(restored.inst.components.health.canheal).toBe(false);
    const player = arrivingPlayer(
      { prefab: 'wanda', positionalwarp: warp.OnSave() },
      { shardId: 'Caves', transform: { position: [0, 0, 0], rotationY: 0 } },
    );
    expect(player).toEqual({
      prefab: 'wanda',
      shardId: 'Caves',
      transform: { position: [0, 0, 0], rotationY: 0 },
    });
  } finally {
    restored.dispose();
    dispose();
  }
});
