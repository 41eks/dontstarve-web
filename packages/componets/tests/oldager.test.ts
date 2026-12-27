import { expect, it } from 'vitest';
import { playerStatsFixture } from '../../../tests/fixtures/playerStatsFixture';
import { addComponent } from '../../prefab/src/components';
import { OldAger } from '../src/oldager';

function agingPlayer(health: number) {
  const player = playerStatsFixture({ health });
  player.components.health.SetMaxHealth(60);
  player.components.health.SetCurrentHealth(health);
  const oldager = addComponent(player, 'oldager', OldAger);
  player.components.health.redirect = (_inst, ...args) => oldager.OnTakeDamage(...args);
  return { player, oldager, health: player.components.health };
}

it('ages a year every 40 seconds, and turns damage into years over time', () => {
  const { player, oldager, health } = agingPlayer(60);
  oldager.OnUpdate(39);
  expect(health.currenthealth).toBe(60);
  oldager.OnUpdate(1);
  expect(health.currenthealth).toBe(59);

  // 25 damage is 10 years at ceil(sqrt(10) * 1.5) = 5 years a second.
  expect(health.DoDelta(-25)).toBe(0);
  expect([oldager.damage_remaining, oldager.damage_per_second]).toEqual([10, 5]);
  oldager.OnUpdate(1);
  expect(health.currenthealth).toBe(54);
  player.remove();
});

it('only heals from a valid cause, and stops at full health', () => {
  const { player, oldager, health } = agingPlayer(50);
  health.DoDelta(50);
  expect(oldager.damage_remaining).toBe(0);

  oldager.AddValidHealingCause('pocketwatch_heal');
  health.DoDelta(50, false, 'pocketwatch_heal');
  expect(oldager.damage_per_second).toBeLessThan(0);
  for (let i = 0; i < 100; i++) {
    oldager.OnUpdate(0.1);
  }
  expect(health.currenthealth).toBe(60);
  expect(oldager.damage_remaining).toBe(0);
  player.remove();
});
