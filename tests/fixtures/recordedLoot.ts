import { vi } from 'vitest';
import type { LootDropper } from '../../packages/componets/src/lootdropper';

/** Whether `loots` are among `names`, each as often as it is there. */
function among(loots: readonly string[], names: readonly string[]): boolean {
  const left = [...names];
  return loots.every(loot => {
    const index = left.indexOf(loot);
    if (index < 0) {
      return false;
    }
    left.splice(index, 1);
    return true;
  });
}

/**
 * The loot of a dropper's own GenerateLoot with each of its chances falling as in a recording, which dropped `recorded`.
 * What burnt drops under other names than its loot's (lootdropper.lua 412-431), and is matched by its number alone.
 */
export function generateRecordedLoot(dropper: LootDropper, generate: () => string[], recorded: readonly string[]) {
  let draws = 0;
  const hits = new Set<number>();
  const random = vi.spyOn(Math, 'random');
  const rest = random.getMockImplementation();
  const roll = (hit: (draw: number) => boolean): string[] => {
    draws = 0;
    random.mockImplementation(() => (hit(draws++) ? 0 : 1 - Number.EPSILON));
    return generate.call(dropper);
  };
  const named = among(
    recorded,
    roll(() => true),
  );
  const chances = draws;
  const fits = (loots: string[]) => (named ? among(loots, recorded) : loots.length <= recorded.length);
  for (let draw = 0; draw < chances; draw++) {
    if (!fits(roll(each => hits.has(each) || each === draw))) {
      continue;
    }
    hits.add(draw);
  }
  const loots = roll(each => hits.has(each));
  if (rest) {
    random.mockImplementation(rest);
  } else {
    random.mockRestore();
  }
  return loots;
}
