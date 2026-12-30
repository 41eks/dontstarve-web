// A cache of the values asked for last, for those too large to keep for every key.

/** `build(key)` for each key, kept for the `limit` keys asked for last. */
export function recent(limit, build) {
  const values = new Map();
  return key => {
    const value = values.has(key) ? values.get(key) : build(key);
    values.delete(key);
    values.set(key, value);
    if (values.size > limit) {
      values.delete(values.keys().next().value);
    }
    return value;
  };
}
