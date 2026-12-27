// stringutil.lua, the fuzzy search the item filter bar uses. Lua strings are bytes, so the search runs on UTF-8 bytes.

const encoder = new TextEncoder();

/** Lua string.byte over a whole string. */
export function bytes(str: string): Uint8Array {
  return encoder.encode(str);
}

/** Lua 541-599: the Damerau-Levenshtein distance between two byte strings, or a distance over `limit`. */
export function DamLevDist(a: Uint8Array, b: Uint8Array, limit: number): number {
  // Lua 542-543
  const a_len = a.length;
  const b_len = b.length;
  // early out optimization, if the lengths are more than "limit" difference then we can return
  // Lua 546
  if (Math.abs(a_len - b_len) > limit) {
    // Lua 547
    return Math.abs(a_len - b_len);
  }
  // Lua 554
  const d: number[] = []; // 2d array, 0-based, indexed as [i * num_columns + j]
  // Lua 555
  const num_columns = b_len + 1;
  // Lua 557-559
  const id = (i: number, j: number): number => i * num_columns + j;
  // Initialize insertion and deletion costs
  // Lua 562-564
  for (let i = 0; i <= a_len; i++) {
    d[id(i, 0)] = i;
  }
  // Lua 565-567
  for (let j = 0; j <= b_len; j++) {
    d[id(0, j)] = j;
  }
  // Lua 570
  for (let i = 1; i <= a_len; i++) {
    // Lua 571
    let low = limit; // Used to early out when we get to the limit
    // Lua 573
    for (let j = 1; j <= b_len; j++) {
      // Lua 574
      const cost = a[i - 1] !== b[j - 1] ? 1 : 0;
      // Lua 576-580
      const current = Math.min(
        d[id(i - 1, j)] + 1, // Deletion
        d[id(i, j - 1)] + 1, // Insertion
        d[id(i - 1, j - 1)] + cost, // Cost of substitution, could be 0 if they are the same
      );
      // Lua 581
      d[id(i, j)] = current;
      // Check if we can transpose
      // Lua 584
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        // Lua 585
        d[id(i, j)] = Math.min(current, d[id(i - 2, j - 2)] + cost); // Cost of transposition
      }
      // Lua 588
      if (current < low) {
        // Lua 589
        low = current;
      }
    }
    // Lua 593
    if (low > limit) {
      // Lua 594
      return low;
    }
  }
  // Lua 598
  return d[id(a_len, b_len)];
}

/** Lua 602-615 search_subwords, which the engine's string_search_subwords does natively (do_search_subwords, Lua 617). */
export function do_search_subwords(search: Uint8Array, str: Uint8Array, sub_len: number, limit: number): boolean {
  // Lua 603
  const str_len = str.length;
  // Lua 605
  for (let i = 1; i <= str_len - sub_len + 1; i++) {
    // Lua 606
    const sub = str.subarray(i - 1, i - 1 + sub_len);
    // Lua 608
    const dist = DamLevDist(search, sub, limit);
    // Lua 609
    if (dist <= limit) {
      // Lua 610
      return true;
    }
  }
  // Lua 614
  return false;
}

/** util.lua subfmt: replaces each {key} in the format. */
export function subfmt(fmt: string, values: Readonly<Record<string, string>>): string {
  return fmt.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}
