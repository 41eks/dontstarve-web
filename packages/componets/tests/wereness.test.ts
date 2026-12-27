import { expect, it } from 'vitest';
import { playerStatsFixture } from '../../../tests/fixtures/playerStatsFixture';
import { addComponent } from '../../prefab/src/components';
import { Wereness } from '../src/wereness';

it('drains to empty while draining, and saves the meter with its mode', () => {
  const player = playerStatsFixture({});
  const wereness = addComponent(player, 'wereness', Wereness);
  expect(player.hasTag('wereness')).toBe(true);
  // Nothing to drain, nothing to save.
  wereness.StartDraining();
  expect(player.updatecomponents?.has(wereness) ?? false).toBe(false);
  expect(wereness.OnSave()).toBeUndefined();

  const deltas: unknown[] = [];
  player.ListenForEvent('werenessdelta', (_inst, data) => deltas.push(data));
  wereness.SetWereMode('beaver');
  wereness.SetPercent(0.5);
  wereness.SetDrainRate(-10);
  wereness.StartDraining();
  wereness.OnUpdate(1);
  expect(deltas).toEqual([
    { oldpercent: 0, newpercent: 0.5, overtime: undefined },
    { oldpercent: 0.5, newpercent: 0.4, overtime: true },
  ]);
  const saved = wereness.OnSave()!;
  expect(saved).toEqual({ current: 40, mode: 'beaver' });

  const loaded = playerStatsFixture({});
  const restored = addComponent(loaded, 'wereness', Wereness);
  restored.OnLoad(saved);
  expect([restored.GetPercent(), restored.GetWereMode()]).toEqual([0.4, 'beaver']);
  expect(loaded.updatecomponents?.has(restored)).toBe(true);

  wereness.OnUpdate(5);
  expect(wereness.GetPercent()).toBe(0);
  expect(wereness.OnSave()).toBeUndefined();
  player.remove();
  loaded.remove();
});
