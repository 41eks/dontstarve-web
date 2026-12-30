import { expect, it } from 'vitest';
import { wilsonPlayer } from '../../../tests/fixtures/wilsonPlayer';
import { addComponent, removeComponent } from '../../prefab/src/components';
import { GetSpeedMultiplier } from '../../prefab/src/player_common';
import { ShouldKnockout } from '../../prefab/src/player_common_extensions';
import { Update } from '../../prefab/src/update';
import { scheduler } from '../../signals/src/gameTimeScheduler';
import { Grogginess } from '../src/grogginess';
import { LocoMotor } from '../src/locomotor';

const FRAME = 1 / 30;

/** A player whose every clip lasts a second, with grogginess as player_common.lua adds it. */
function setup() {
  const inst = wilsonPlayer(
    () => 1,
    inst => {
      addComponent(inst, 'locomotor', LocoMotor, {});
      const grogginess = addComponent(inst, 'grogginess', Grogginess);
      grogginess.SetResistance(3);
      grogginess.SetKnockOutTest(ShouldKnockout);
    },
  );
  const events: string[] = [];
  for (const event of ['ms_startgroggy', 'ms_stopgroggy', 'knockedout', 'cometo'] as const) {
    inst.ListenForEvent(event, () => void events.push(event));
  }
  const step = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / FRAME); i++) {
      scheduler.advance(FRAME);
      Update(FRAME);
    }
  };
  return { inst, grogginess: inst.components.grogginess!, events, step };
}

it('slows a groggy player by how groggy they are, then wears off', () => {
  const { inst, grogginess, events, step } = setup();
  grogginess.AddGrogginess(1.5);
  expect([inst.hasTag('groggy'), grogginess.IsGroggy(), grogginess.IsKnockedOut()]).toEqual([true, true, false]);
  step(FRAME * 2);
  // Remap(1.48 or so / 3, 1, 0, .4, .6)
  expect(GetSpeedMultiplier(inst)).toBeGreaterThan(0.5);
  expect(GetSpeedMultiplier(inst)).toBeLessThan(0.51);
  // Disabling the speed mod takes the tag and the slowdown, and enabling it gives them back.
  grogginess.SetEnableSpeedMod(false);
  expect([inst.hasTag('groggy'), GetSpeedMultiplier(inst)]).toEqual([false, 1]);
  grogginess.SetEnableSpeedMod(true);
  expect(inst.hasTag('groggy')).toBe(true);
  // 0.01 an update: 150 updates, then half a second from .6 back to full speed.
  step(5.2);
  expect(inst.hasTag('groggy')).toBe(false);
  expect(GetSpeedMultiplier(inst)).toBeGreaterThan(0.6);
  expect(GetSpeedMultiplier(inst)).toBeLessThan(1);
  step(0.5);
  expect([GetSpeedMultiplier(inst), grogginess.speedmod]).toEqual([1, undefined]);
  expect(events).toEqual(['ms_startgroggy', 'ms_stopgroggy', 'ms_startgroggy', 'ms_stopgroggy']);
});

it('ignores grogginess while immune, adds resistance sources, and restores the speed when removed', () => {
  const { inst, grogginess, step } = setup();
  const source = {};
  grogginess.AddImmunitySource(source);
  grogginess.AddGrogginess(5);
  expect(grogginess.HasGrogginess()).toBe(false);
  grogginess.RemoveImmunitySource(source);
  grogginess.AddResistanceSource(source, 2);
  expect(grogginess.GetResistance()).toBe(5);
  grogginess.AddGrogginess(4);
  step(FRAME * 2);
  expect(inst.sg.stateName).toBe('idle');
  expect(GetSpeedMultiplier(inst)).toBeLessThan(1);
  removeComponent(inst, 'grogginess');
  expect([inst.hasTag('groggy'), GetSpeedMultiplier(inst)]).toEqual([false, 1]);
});

it('knocks the player out until the duration passed, and wakes them groggy', () => {
  const { inst, grogginess, events, step } = setup();
  inst.sg.requestMovement('run');
  grogginess.AddGrogginess(10, 5);
  step(FRAME * 2);
  expect(inst.sg.stateName).toBe('knockout');
  expect([inst.sg.blocksMovement, inst.controllerEnabled]).toEqual([true, false]);
  step(1.1);
  expect(inst.sg.hasStateTag('sleeping')).toBe(true);
  expect(inst.sg.animationClip.name).toBe('sleep_loop');
  // Resistance 3 is reached before the 5 s are over: 10 loses .01 an update, so 700 updates.
  step(20);
  expect(grogginess.IsKnockedOut()).toBe(true);
  step(3);
  expect(events).toContain('cometo');
  expect(['wakeup', 'run']).toContain(inst.sg.stateName);
  step(1.5);
  expect(inst.sg.stateName).toBe('run');
  expect([inst.controllerEnabled, inst.hasTag('groggy')]).toEqual([true, true]);
  expect(inst.sg.animationClip.name).toBe('idle_walk');
  // The run state looks again each loop, so the clip follows the grogginess wearing off.
  step(12);
  expect([inst.hasTag('groggy'), inst.sg.animationClip.name]).toEqual([false, 'run_loop']);
});

it('yawns first, and is knocked out only when the yawn ends', () => {
  const { inst, step } = setup();
  inst.PushEvent('yawn', { grogginess: 4, knockoutduration: 20 });
  step(FRAME * 2);
  expect(inst.sg.stateName).toBe('yawn');
  expect(inst.sg.blocksMovement).toBe(true);
  step(1.2);
  expect(inst.sg.stateName).toBe('knockout');
  expect(inst.components.grogginess!.knockoutduration).toBe(20);
});

it('waits for the landing when the player is knocked out over a hop', () => {
  const { inst, grogginess, step } = setup();
  const embarker = { GetEmbarkPosition: () => ({ x: 1, z: 0 }), StartMoving() {}, Embark() {}, Cancel() {} };
  inst.components.embarker = embarker as never;
  inst.PushEvent('onhop');
  step(FRAME);
  expect(inst.sg.stateName).toBe('hop_pre');
  grogginess.AddGrogginess(10, 5);
  step(1.1);
  expect(inst.sg.stateName).toBe('hop_loop');
  inst.PushEvent('done_embark_movement');
  step(FRAME * 2);
  expect(inst.sg.stateName).toBe('hop_pst');
  step(1.1);
  expect(inst.sg.stateName).toBe('knockout');
});
