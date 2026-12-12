/**
 * Function-level calls of ported Lua functions, for comparing a port with the Lua extractor's `functionCall`
 * operations (tools/lua-extractor/README.md). A function declared with `luaFunction(name, fn)` keeps the Lua
 * function's name and parameter order; while a test has installed a recorder with `traceLuaCalls`, each call is
 * reported when it is made, in call order, and its return value is added when it returns. Without a recorder a call
 * costs one check.
 */
export interface LuaCall {
  /** The declared Lua function name, as `declarations.functions` lists it (`try_goto_electrocute_state`). */
  readonly name: string;
  /**
   * The arguments for the parameters the function declares, as the Lua recorder records a call: a Lua function
   * declared without parameters records none even when its caller passes some (FunctionOrValue(fn, inst)).
   */
  readonly args: readonly unknown[];
  /** Set when the call returns. */
  returns?: unknown;
  /** The number of traced calls the call is nested in. */
  readonly depth: number;
}

let record: ((call: LuaCall) => void) | undefined;
let depth = 0;

/** Report each traced call to `fn` until the returned function is called. */
export function traceLuaCalls(fn: (call: LuaCall) => void): () => void {
  record = fn;
  return () => {
    if (record === fn) {
      record = undefined;
    }
  };
}

/** A ported Lua function `name`, reported to the installed recorder. */
export function luaFunction<Args extends unknown[], R>(name: string, fn: (...args: Args) => R): (...args: Args) => R {
  return (...args: Args): R => {
    const recorder = record;
    if (!recorder) {
      return fn(...args);
    }
    const call: LuaCall = { name, args: args.slice(0, fn.length), depth };
    recorder(call);
    depth++;
    try {
      const returns = fn(...args);
      call.returns = returns;
      return returns;
    } finally {
      depth--;
    }
  };
}
