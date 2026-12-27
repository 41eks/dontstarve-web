/**
 * The parts of util.lua (and Lua's math.random) that ported prefabs call. The extractor has no scaffold for util.lua
 * (a module without Class whose file is not a replay source), so these follow the Lua source line by line.
 */

/**
 * Lua's math.random: a number in [0, 1) without arguments, an integer in [1, m] with one and in [m, n] with two.
 * Callers go through this object, so a replay can feed it the bounded draws the Lua recording traced.
 */
export const LuaMath = {
  random(m?: number, n?: number): number {
    const r = Math.random();
    if (m === undefined) {
      return r;
    }
    const [low, high] = n === undefined ? [1, m] : [m, n];
    return low + Math.floor(r * (high - low + 1));
  },
};

/** util.lua 545-547 */
export function GetRandomWithVariance(baseval: number, randomval: number): number {
  return baseval + (LuaMath.random() * 2 * randomval - randomval);
}

/** util.lua 549-551 */
export function GetRandomMinMax(min: number, max: number): number {
  return min + LuaMath.random() * (max - min);
}

/** util.lua weighted_random_choice(choices): a key drawn by its weight. */
export function weighted_random_choice(choices: Readonly<Record<string, number>>): string {
  const entries = Object.entries(choices);
  let threshold = LuaMath.random() * entries.reduce((total, [, weight]) => total + weight, 0);
  let last_choice = '';
  for (const [choice, weight] of entries) {
    threshold = threshold - weight;
    if (threshold <= 0) {
      return choice;
    }
    last_choice = choice;
  }
  return last_choice;
}

/** util.lua 864-871: shuffles `array` in place (Lua arrays count from 1; `i` and `j` are Lua indices). */
export function shuffleArray<T>(array: T[]): T[] {
  const arrayCount = array.length;
  for (let i = arrayCount; i >= 2; i--) {
    const j = LuaMath.random(1, i);
    [array[i - 1], array[j - 1]] = [array[j - 1]!, array[i - 1]!];
  }
  return array;
}
