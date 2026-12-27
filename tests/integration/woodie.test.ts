import { readFile } from 'node:fs/promises';
import { World } from 'cannon-es';
import { Vector3 } from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clockstate, moonphasestate } from '@dontstarve-web/signals';
import { scheduler } from '../../packages/signals/src/gameTimeScheduler';
import type { InventoryStore } from '../../packages/inventory/src';
import type { PlayerInstance } from '../../packages/prefab/src/player_common';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { WEREMODES, woodie } from '../../packages/prefab/src/woodie';
import { COLLISION } from '../../packages/componets/src/physicsState';
import { FRAMES } from '../../packages/stategraphs/src/stategraph';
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
  clockstate.set({ ...clockstate.value, phase: 'day' });
  moonphasestate.set('new');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clockstate.set({ ...clockstate.value, phase: 'day' });
  moonphasestate.set('new');
});

async function newWoodie() {
  const { Talker } = await import('../../packages/componets/src/talker');
  const { addComponent } = await import('../../packages/prefab/src/components');
  const prefab = woodie('/dst/data/anim', new World(), {});
  registerPlayer(prefab.model);
  await prefab.display.artLoaded();
  const inst = prefab.instance as PlayerInstance & { readonly components: { readonly inventory: InventoryStore } };
  const inventory = createPickupInventory();
  testPlayer({ entity: inst, inventory });
  addComponent(inst, 'talker', Talker);
  const states: string[] = [];
  inst.ListenForEvent('newstate', () => void states.push(inst.sg.stateName));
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

const turn = (inst: PlayerInstance, mode?: string) => inst.components.wereeater!.ForceTransformToWere(mode);

const FORMS = [
  [
    'beaver',
    { tag: 'beaver', bank: 'werebeaver', build: 'werebeaver_build', runspeed: 6.6, damage: 27.2, absorb: 0.25 },
  ],
  [
    'moose',
    { tag: 'weremoose', bank: 'weremoose', build: 'weremoose_build', runspeed: 5.4, damage: 59.5, absorb: 0.9 },
  ],
  ['goose', { tag: 'weregoose', bank: 'weregoose', build: 'weregoose_build', runspeed: 8.4, damage: 0, absorb: 0 }],
] as const;

it.each(FORMS)('turns into a %s and back', async (mode, form) => {
  const { inst, inventory, states, dispose } = await newWoodie();
  try {
    const human = inst.components.locomotor!.runspeed;
    turn(inst, mode);
    expect(inst.components.wereness!.GetPercent()).toBe(1);
    // The turn waits for the next tick.
    expect(inst.sg.stateName).not.toContain('transform');
    ticks(150);
    expect(states).toContain(`transform_were${mode}`);
    expect(inst.sg.stateName).toBe('idle');
    expect(inst.weremode.value).toBe(WEREMODES[mode.toUpperCase() as 'BEAVER']);
    expect(inst.hasTag('wereplayer')).toBe(true);
    expect(inst.hasTag(form.tag)).toBe(true);
    expect(inst.AnimState.GetBuild()).toBe(form.build);
    expect(inst.components.locomotor!.runspeed / human).toBeCloseTo(form.runspeed / 6);
    expect(inst.components.combat!.defaultdamage).toBeCloseTo(form.damage);
    expect(inst.components.health.absorb).toBe(form.absorb);
    expect(inventory.isopen).toBe(false);
    // The empty meter turns him back.
    inst.components.wereness!.SetPercent(0);
    ticks(200);
    expect(states).toContain(`transform_${mode}_person`);
    expect(inst.weremode.value).toBe(WEREMODES.NONE);
    expect(inst.hasTag('wereplayer')).toBe(false);
    expect(inst.AnimState.GetBuild()).toBe('woodie');
    expect(inst.components.locomotor!.runspeed).toBe(human);
    expect(inst.components.hunger.GetPercent()).toBe(0);
    expect(inventory.isopen).toBe(true);
  } finally {
    dispose();
  }
});

it('drains faster the longer a beaver rests, and works with its teeth', async () => {
  const { inst, dispose } = await newWoodie();
  try {
    turn(inst, 'beaver');
    ticks(100);
    const wereness = inst.components.wereness!;
    expect(wereness.rate).toBeCloseTo(-100 / (15 * 16));
    ticks(130);
    expect(wereness.rate).toBeCloseTo(-100 / (15 * 10));
    ticks(130);
    expect(wereness.rate).toBeCloseTo(-100 / 15);
    inst.PushEvent('working', { target: undefined } as never);
    expect(wereness.rate).toBeCloseTo(-100 / (15 * 16));
    const worker = inst.components.worker!;
    expect(worker.GetEffectiveness('CHOP')).toBe(4);
    expect(worker.GetEffectiveness('HAMMER')).toBe(0.25);
    const target = (...tags: string[]) =>
      ({ hasTag: (tag: string) => tags.includes(tag), components: {} }) as unknown as PrefabInstance;
    const { left, right } = inst.clickoverrides!;
    vi.spyOn(inst.components.combat!, 'CanTarget').mockReturnValue(false);
    expect(left(inst, target('CHOP_workable'))).toEqual(['CHOP']);
    expect(left(inst, target('DIG_workable', 'sign'))).toBeUndefined();
    expect(right(inst, target('DIG_workable', 'sign'))).toEqual(['DIG']);
    expect(right(inst, target('HAMMER_workable'))).toEqual(['HAMMER']);
  } finally {
    dispose();
  }
});

it('eats two monster foods, and holds a full moon turn back while he may not morph', async () => {
  const { inst, states, dispose } = await newWoodie();
  try {
    const food = { hasTag: (tag: string) => tag === 'monstermeat' };
    inst.PushEvent('oneat', { food } as never);
    expect(inst.components.wereness!.GetPercent()).toBe(0);
    inst.PushEvent('oneat', { food } as never);
    expect(inst.components.wereness!.GetPercent()).toBe(1);
    ticks(150);
    // Math.random is .5: the second of the three.
    expect(inst.weremode.value).toBe(WEREMODES.MOOSE);
    inst.components.wereness!.SetPercent(0);
    ticks(200);
    expect(inst.weremode.value).toBe(WEREMODES.NONE);
    states.length = 0;
    inst.sg.goToState('wakeup');
    moonphasestate.set('full');
    clockstate.set({ ...clockstate.value, phase: 'night' });
    await Promise.resolve();
    ticks(5);
    expect(inst.components.wereness!.GetWereMode()).toBe('fullmoon');
    expect(states).not.toContain('transform_wereplayer');
    inst.sg.goToState('idle');
    ticks(150);
    expect(inst.weremode.value).toBe(WEREMODES.MOOSE);
    expect(inst.fullmoontriggered).toBe(true);
  } finally {
    dispose();
  }
});

it('runs over water as a goose, and is put ashore when he turns back', async () => {
  const { inst, dispose } = await newWoodie();
  try {
    const ground = (point: { x: number }) => point.x < 0;
    vi.spyOn(inst, 'worldServices', 'get').mockReturnValue({ groundMap: { isVisualGroundAtPoint: ground } } as never);
    inst.setPosition(-1, 0, 0);
    turn(inst, 'goose');
    ticks(150);
    expect(inst.physics.GetCollisionMask() & COLLISION.LAND_OCEAN_LIMITS).toBe(0);
    inst.setPosition(10, 0, 0);
    expect(inst.IsOverWater()).toBe(true);
    inst.components.wereness!.SetPercent(0);
    ticks(200);
    expect(inst.weremode.value).toBe(WEREMODES.NONE);
    expect(inst.IsOverWater()).toBe(false);
    expect(inst.physics.GetCollisionMask() & COLLISION.LAND_OCEAN_LIMITS).not.toBe(0);
  } finally {
    dispose();
  }
});

it('charges as a moose until it stops at an edge', async () => {
  const { inst, states, dispose } = await newWoodie();
  try {
    turn(inst, 'moose');
    ticks(150);
    expect(inst.clickoverrides!.right(inst, undefined)).toEqual(['TACKLE']);
    inst.sg.goToState('tackle_pre');
    expect(inst.components.tackler!.StartTackle()).toBe(true);
    expect(inst.sg.stateName).toBe('tackle_start');
    ticks(60);
    expect(states).toContain('tackle');
    expect(states).toContain('tackle_stop');
  } finally {
    dispose();
  }
});

it('dies as the ghost of his form and comes back in it', async () => {
  const { inst, dispose } = await newWoodie();
  try {
    turn(inst, 'beaver');
    ticks(150);
    inst.components.health.SetVal(0);
    inst.PushEvent('death', { cause: 'spider' } as never);
    ticks(400);
    expect(inst.hasTag('playerghost')).toBe(true);
    expect(inst.AnimState.GetBuild()).toBe('ghost_werebeaver_build');
    expect(inst.clickoverrides).toBeUndefined();
    expect(inst.components.worker).toBeUndefined();
    const source = {
      prefab: 'multiplayer_portal',
      isValid: () => true,
      position: new Vector3(3, 0, 3),
      hasTag: (tag: string) => tag === 'multiplayer_portal',
      PushEvent: vi.fn(),
    };
    inst.PushEvent('respawnfromghost', { source } as never);
    ticks(200);
    expect(inst.hasTag('playerghost')).toBe(false);
    expect(inst.weremode.value).toBe(WEREMODES.BEAVER);
    expect(inst.AnimState.GetBuild()).toBe('werebeaver_build');
    expect(inst.components.worker).toBeDefined();
  } finally {
    dispose();
  }
});

it.each(FORMS)('is loaded as the %s it was saved as', async (mode, form) => {
  const first = await newWoodie();
  const second = await newWoodie();
  try {
    turn(first.inst, mode);
    ticks(150);
    first.inst.components.wereness!.SetPercent(0.4);
    const data = structuredClone(first.inst.GetPersistData());
    expect(data).toMatchObject({ [`is${mode}`]: true, wereness: { current: 40 } });
    second.inst.SetPersistData(data);
    ticks(3);
    expect(second.inst.hasTag(form.tag)).toBe(true);
    expect(second.inst.AnimState.GetBuild()).toBe(form.build);
    expect(second.inst.components.wereness!.GetPercent()).toBeGreaterThan(0.35);
    expect(second.inventory.isopen).toBe(false);
  } finally {
    first.dispose();
    second.dispose();
  }
});
