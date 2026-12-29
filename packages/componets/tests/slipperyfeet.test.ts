import { TheSim } from '../../prefab/src/TheSim';
import { Update } from '../../prefab/src/update';
import { addComponent, removeComponent } from '../../prefab/src/components';
import { played, wilsonPlayer } from '../../../tests/fixtures/wilsonPlayer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { scheduler } from '../src/gameTimeScheduler';
import { createEmptyEntity, type PrefabInstance } from '../../prefab/src/prefabInstance';
import { SLIPPERY_CHECK_RADIUS, SlipperyFeet } from '../src/slipperyfeet';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';
import { WORLD_SCALE } from '../../animation/src/units';
import { SlipperyFeetTarget } from '../src/slipperyfeettarget';

const FRAME = 1 / 30;

beforeEach(() => void vi.spyOn(Math, 'random').mockReturnValue(0.99));
afterEach(() => vi.restoreAllMocks());

function setup(options: { speed?: number; pond?: boolean } = {}) {
  const log = { resets: 0, radii: [] as number[] };
  // The player inst the slip states read: its run speed, motor velocity, wish to move forward and slipperyfeet.
  let ice!: PrefabInstance & { components: { slipperyfeettarget?: SlipperyFeetTarget } };
  // The player inst the slip states read: its run speed, motor speed, wish to move forward and slipperyfeet.
  let feet!: SlipperyFeet;
  const inst = wilsonPlayer(
    () => 14 * FRAME,
    inst => {
      inst.runSpeed = 6;
      inst.currentMotorSpeed = options.speed ?? 5.33;
      // A frozen pond a unit away, with the pond's slippery rate, in the player's world.
      ice = createEmptyEntity('pond').instance;
      ice.setPosition(1, 0, 0);
      ice.physics.SetSphere(3 / WORLD_SCALE);
      if (options.pond !== false) {
        addComponent(ice, 'slipperyfeettarget', SlipperyFeetTarget).SetSlipperyRate((_, target) =>
          (target as { getMotorSpeed(): number }).getMotorSpeed() > 6 ? 50 : 5,
        );
      }
      TheSim.BindEnts({
        FindEntities: (_x, _y, _z, radius) => {
          log.radii.push(radius);
          return options.pond === false ? [] : [ice];
        },
        FindFirstEntityWithTag: () => undefined,
      });
      feet = addComponent(inst, 'slipperyfeet', SlipperyFeet);
      const reset = feet.SetCurrent.bind(feet);
      // SGwilson's slip states reset the slippiness the feet have accumulated.
      vi.spyOn(feet, 'SetCurrent').mockImplementation((value: number) => {
        if (value === 0 && feet.slippiness > 0) {
          log.resets++;
        }
        reset(value);
      });
    },
  );
  const graph = inst.sg;
  const step = (frames: number) => {
    for (let i = 0; i < frames; i++) {
      scheduler.advance(FRAME);
      Update(FRAME);
    }
  };
  // The player's own position, which a test moves off the pond.
  return { graph, feet, log, inst, step, ice, position: inst.getPosition() };
}

it('slides a running player over a slipperyfeettarget, then falls on held input after the checkfall frame', () => {
  const { graph, feet, log, inst, step, ice } = setup();
  expect(ice.hasTag('slipperyfeettarget')).toBe(true);
  graph.requestMovement('run');
  expect(graph.stateName).toBe('run');
  step(29);
  expect(feet._sources.IsEmpty()).toBe(true); // the 1 s slow check has not discovered the ice yet
  step(2);
  expect(feet._sources.IsEmpty()).toBe(false);
  expect(feet._updating.size).toBeGreaterThan(0);
  for (let i = 0; i < 90 && graph.stateName === 'run'; i++) {
    step(1);
  }
  expect(graph.stateName).toBe('slip');
  expect(feet.slippiness).toBe(0);
  expect(log.resets).toBe(1);
  expect(inst.motorSpeed).toBeCloseTo(6 * 0.6);
  inst.wantsToMoveForward = true;
  graph.pushEvent('locomote');
  step(1);
  expect(graph.stateName).toBe('slip'); // too early to fall
  step(18);
  graph.pushEvent('locomote');
  step(1);
  expect(graph.stateName).toBe('slip_fall');
  expect(inst.motorSpeed).toBeCloseTo(6 * 0.25 * 0.8);
  step(10);
  expect(played(inst)).toContain('dontstarve/movement/slip_fall_thud');
  step(5);
  expect(graph.stateName).toBe('slip_fall_loop');
  graph.pushEvent('locomote');
  step(1);
  expect(graph.stateName).toBe('slip_fall_pst');
  step(14);
  expect(graph.stateName).toBe('run'); // the pushed idle resumes movement once the clip ends
  expect(inst.motorSpeed).toBeUndefined();
});

it('does not accumulate while standing, slips more slowly when walking off the ice, and lets the slide finish by itself', () => {
  const standing = setup();
  standing.step(120);
  expect(standing.graph.hasStateTag('idle')).toBe(true);
  expect(standing.feet.slippiness).toBe(0);

  const { graph, feet, step, position } = setup();
  graph.requestMovement('run');
  step(31);
  position.x = 100; // left the pond: the fast checker drops the source and slowly stops accumulating
  step(1);
  expect(feet._sources.IsEmpty()).toBe(true);
  step(120);
  expect(graph.stateName).toBe('run');
  expect(feet.slippiness).toBe(0);

  const slide = setup();
  slide.graph.requestMovement('run');
  slide.step(31);
  for (let i = 0; i < 90 && slide.graph.stateName === 'run'; i++) {
    slide.step(1);
  }
  slide.step(28); // slip_pre + slip_loop
  expect(slide.graph.stateName).toBe('slip_pst');
  expect(slide.inst.motorSpeed).toBeCloseTo(6 * 0.15);
  slide.step(14);
  expect(slide.graph.stateName).toBe('run');
});

it('stops accumulating while a worn item has the noslip tag', () => {
  const { graph, feet, inst, step } = setup();
  const inventory = createInventoryStore([]);
  const EquipHasTag = vi.spyOn(inventory, 'EquipHasTag').mockImplementation(tag => tag === 'noslip');
  inst.components.inventory = inventory;
  graph.requestMovement('run');
  step(60);
  expect(feet._sources.IsEmpty()).toBe(false);
  expect(EquipHasTag).toHaveBeenCalledWith('noslip');
  expect(feet.slippiness).toBe(0);
});

it('removes the tag and stops checking and updating when the component is removed', () => {
  const { feet, ice, inst, log, graph, step } = setup();
  graph.requestMovement('run');
  step(40);
  expect(feet._updating.has('accumulate')).toBe(true);
  removeComponent(ice, 'slipperyfeettarget');
  expect(ice.hasTag('slipperyfeettarget')).toBe(false);
  removeComponent(inst, 'slipperyfeet');
  const searches = log.radii.length;
  const { slippiness } = feet;
  step(60);
  expect(log.radii).toHaveLength(searches);
  expect(feet.slippiness).toBe(slippiness);
});

it('searches SLIPPERY_CHECK_RADIUS DST units around the player, converted to world units', () => {
  const { log, step } = setup({ pond: false });
  step(32);
  expect(log.radii).toEqual([SLIPPERY_CHECK_RADIUS * WORLD_SCALE]);
});
