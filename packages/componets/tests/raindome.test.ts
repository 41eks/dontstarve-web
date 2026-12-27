import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { testEnts } from '../../../tests/fixtures/entsFixture';
import { addComponent } from '../../prefab/src/components';
import { PrefabInstance } from '../../prefab/src/prefabInstance';
import { ResetUpdatingEnts, Update } from '../../prefab/src/update';
import { Inspectable } from '../src/inspectable';
import { GetRainDomesAtXZ, IsUnderRainDomeAtXZ, RainDome } from '../src/raindome';
import { RainDomeWatcher } from '../src/raindomewatcher';

let ents: ReturnType<typeof testEnts>;
beforeEach(() => {
  ents = testEnts();
  // The first search comes with the first update.
  vi.spyOn(Math, 'random').mockReturnValue(0);
});
afterEach(() => {
  vi.restoreAllMocks();
  ResetUpdatingEnts();
  ents.dispose();
});

/** An entity `x` DST units from the origin. */
function entity(prefab: string, x: number): PrefabInstance {
  const inst = new PrefabInstance(prefab, new SpriteState({ name: 'idle' }));
  inst.setPosition(dstUnitsToWorld(x), 0, 0);
  return ents.track(inst);
}

/** An entity that starts updating joins at the end of an update, so its first OnUpdate is in the next. */
function update(seconds: number): void {
  Update(0);
  Update(seconds);
}

it('keeps the rain off what stands under it until that leaves or the dome closes', () => {
  const dome = addComponent(entity('voidcloth_umbrella', 0), 'raindome', RainDome);
  const player = entity('wilson', 10);
  addComponent(player, 'inspectable', Inspectable);
  const outside = entity('evergreen', 17);
  addComponent(outside, 'inspectable', Inspectable);
  const plain = entity('fx', 1);
  update(1);
  expect(player.hasTag('rainimmunity')).toBe(false);

  dome.Enable();
  update(1);
  expect([player, outside, plain].map(inst => inst.hasTag('rainimmunity'))).toEqual([true, false, false]);

  player.setPosition(dstUnitsToWorld(20), 0, 0);
  update(1);
  expect(player.hasTag('rainimmunity')).toBe(false);

  player.setPosition(0, 0, 0);
  update(1);
  expect(player.hasTag('rainimmunity')).toBe(true);
  dome.Disable();
  expect(player.hasTag('rainimmunity')).toBe(false);
  expect(dome.inst.hasTag('raindome')).toBe(false);

  // A removed dome lets go of what it covered too.
  dome.Enable();
  update(1);
  expect(player.hasTag('rainimmunity')).toBe(true);
  dome.inst.remove();
  expect(player.hasTag('rainimmunity')).toBe(false);
  expect(IsUnderRainDomeAtXZ(player, player.getPosition())).toBe(false);
});

it('finds the domes that reach a point, whose edges the player watches', () => {
  const small = addComponent(entity('voidcloth_umbrella', 0), 'raindome', RainDome);
  const large = addComponent(entity('voidcloth_umbrella', 20), 'raindome', RainDome);
  small.SetRadius(dstUnitsToWorld(4));
  small.Enable();
  large.Enable();
  const player = entity('wilson', 6);
  const watcher = addComponent(player, 'raindomewatcher', RainDomeWatcher);
  const events: string[] = [];
  player.ListenForEvent('enterraindome', () => events.push('enter'));
  player.ListenForEvent('exitraindome', () => events.push('exit'));

  // Within the largest radius of both, but only the large dome reaches it.
  expect(GetRainDomesAtXZ(player, player.getPosition())).toEqual([large.inst]);
  update(0.1);
  expect(watcher.IsUnderRainDome()).toBe(true);

  large.Disable();
  update(0.1);
  expect(watcher.IsUnderRainDome()).toBe(false);
  // Growing an open dome takes effect at once.
  small.SetRadius(dstUnitsToWorld(8));
  expect(IsUnderRainDomeAtXZ(player, player.getPosition())).toBe(true);
  update(0.1);
  expect(events).toEqual(['enter', 'exit', 'enter']);
});
