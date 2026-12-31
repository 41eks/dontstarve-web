import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  burns,
  EVENTS,
  luaTold,
  recorded,
  replay,
  stubSceneAssets,
  type Told,
} from '../../../tests/fixtures/combatSceneReplay';

beforeEach(stubSceneAssets);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const events = [...EVENTS, 'entermood', 'leavemood', 'doattack', 'losttarget', 'droppedtarget', 'giveuptarget'];
const untimed = (told: Told[]) => told.map(([, ...event]) => event);

/**
 * The scenes of tools/profile/beefalo-scenes.mjs. A seed has the idle beefalo draw what the recorded ones did (most
 * seeds tell each the same in the same order), and `slack` is how many ticks the brain's 0.125 s naps and the way they
 * wandered may move an event by.
 */
it.each([
  // A mating herd's beefalo goes for whoever comes within 5, alone, and lets go 30 from its herd.
  { name: 'herd-mood', season: 'spring', seed: 10, slack: 1 },
  // Any other time a beefalo and its herd only answer a blow, and give up MAX_CHASE_TIME after their last one.
  { name: 'herd-calm', season: 'autumn', seed: 10, slack: 3 },
  // A burning one panics until its fire is out, while its herd fights on.
  { name: 'torch-burns', season: 'autumn', seed: 7, slack: 1 },
] as const)('plays the recorded $name', async ({ name, season, seed, slack }) => {
  const scene = await recorded('beefalo', name);
  const { told, valid, health, burnt } = await replay(scene, { season, events, seed, collide: false });
  for (const entity of ['subject', 'near', 'far', 'passerby']) {
    const lua = luaTold(scene, entity, events);
    expect(untimed(told[entity]), entity).toEqual(untimed(lua));
    told[entity].forEach(([tick, event], index) => {
      // How far its panic took it is drawn, and so is when it is back to strike: only after the fire is out.
      if (name === 'torch-burns' && entity === 'subject' && event === 'doattack') {
        expect(tick).toBeGreaterThan(told[entity][index - 1][0]);
        return;
      }
      expect(Math.abs(tick - lua[index][0]), `${entity} ${event} at ${tick}`).toBeLessThanOrEqual(slack);
    });
  }
  const amounts = burns(scene, 'subject');
  expect(burnt).toHaveLength(amounts.length);
  burnt.forEach((amount, index) => expect(amount).toBeCloseTo(amounts[index]));
  expect(valid).toBe(true);
  expect(health).toBeCloseTo(scene.states.at(-1)!.entities.find(({ entity }) => entity === 'subject')!.health);
});
