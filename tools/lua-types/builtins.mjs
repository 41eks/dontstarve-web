// What the Lua standard library and the engine's net variables give, as the DST scripts call them.

/** The result type of a Lua standard library function, by its global path. */
export const LIBRARY_RESULTS = new Map([
  ...['format', 'rep', 'sub', 'upper', 'lower', 'gsub', 'reverse', 'char'].map(name => [`string.${name}`, 'string']),
  ['string.len', 'number'],
  ['string.byte', 'number | undefined'],
  ['string.find', 'number | undefined'],
  ['string.match', 'string | undefined'],
  ...['abs', 'ceil', 'floor', 'sqrt', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'log', 'pow'].map(
    name => [`math.${name}`, 'number'],
  ),
  ...['max', 'min', 'random', 'fmod', 'modf', 'rad', 'deg', 'huge', 'pi'].map(name => [`math.${name}`, 'number']),
  // util.lua's additions to math.
  ...['clamp', 'sign', 'range'].map(name => [`math.${name}`, 'number']),
  ['table.concat', 'string'],
  ['table.getn', 'number'],
  ['table.remove', 'unknown'],
  ['table.contains', 'boolean'],
  ['table.reverselookup', 'unknown'],
  ...['band', 'bor', 'bxor', 'bnot', 'lshift', 'rshift', 'arshift'].map(name => [`bit.${name}`, 'number']),
  ['tostring', 'string'],
  ['tonumber', 'number | undefined'],
  ['type', 'string'],
  ['next', 'unknown'],
  ['os.time', 'number'],
  ['os.clock', 'number'],
]);

/** The value a net variable holds, by its constructor (netvars in the engine). */
export const NETVAR_VALUES = new Map([
  ['net_bool', 'boolean'],
  ...['net_tinybyte', 'net_smallbyte', 'net_byte', 'net_shortint', 'net_ushortint', 'net_int', 'net_uint'].map(name => [
    name,
    'number',
  ]),
  ['net_float', 'number'],
  ['net_hash', 'number'],
  ['net_string', 'string'],
  ['net_entity', 'EntityScript | undefined'],
  ...['net_bytearray', 'net_smallbytearray', 'net_ushortarray'].map(name => [name, '(number)[]']),
]);
