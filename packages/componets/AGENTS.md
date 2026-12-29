# Components package instructions

适用于 `packages/componets` 与 `packages/prefab/src/components`：组件权威数据、状态转换、游戏时间任务和组件存档。信号与 effect 的通用规则见 [signals](../signals/AGENTS.md)。

## Component state and timers

- Components must use `createEffect` and `get()` to respond to external state changes, calling component methods to perform transitions. Presentation effects must not perform domain actions. Timer expiration and completion actions must still execute through the game-time scheduler; `createMemo` computations must always remain pure.
- Port a Lua task field (`self.task = self.inst:DoTaskInTime(...)`) as `task?: EntityTask` with the Lua name, assigned from `this.inst.DoTaskInTime` / `DoPeriodicTask`, cancelled with `Cancel()` and cleared to `undefined` where the Lua does. Use a `ComponentTimer` instead only when something outside the task needs its state: a read-only snapshot, memo or display derived from it, or pausing and resuming with the remaining time. Existing `ComponentTimer` fields stay; their `Cancel()` is `stop()`.
- A timer whose state is needed that way is stored as a private writable signal (`ComponentTimer` holds it) and exposes only a read-only view. Represent scheduled deadlines, paused remaining time, stopped timers, and expired timers distinctly; cancellation must not be indistinguishable from expiration.
- Derive timer-dependent state with pure `createMemo` computations from the timer signal and any other authoritative component data. Do not maintain separate writable copies of derived state, perform domain actions in memos, or rely on presentation effects to execute timer completion or entity removal.
- The game-time scheduler registers and cancels tasks and updates timer signals on setup, pause, resume, cancellation, expiration, and restoration. Discrete timers remain unchanged while waiting; do not decrement them each frame or subscribe entity memos to the global clock to detect expiration. Preserve the existing settlement rules for fuel, freshness, and world time; animation and light interpolation may still sample time each frame.
- Port Lua `WatchWorldState("cycles", fn)` (a once-per-day callback) as a discrete timer on the game-time scheduler, not as a subscription to the global clock signal or a `cycles` comparison. The component owns a `ComponentTimer` whose read-only snapshot is exposed; the world injects `secondsUntilNextDay(now)` (the component never reads the clock or tuning). On expiry, run the day callback and arm the next boundary, so a long frame or a load catches up one day at a time. Disabling or removing the component writes `stopped` and cancels the task; the timer is not saved, and load re-arms it from the current world time. See [DST events, timer signals, and derived state](../../docs/dst-event.md) (beefalo beard).
- Preserve timer state through save/load according to the source component's persistence behavior, rebuilding deadlines and tasks from saved remaining time; cancel tasks on permanent removal and retain logical timers when only unloading or replacing visuals. See [DST events, timer signals, and derived state](../../docs/dst-event.md).

## Property setters

Lua's `Class(ctor, nil, { owner = onowner })` runs `onowner(self, value, old)` after every assignment of `self.owner`. Port a setter by what it does; the scaffold's `// State: … write` hints name the kind (`runs setter onowner, Lua 9: replica only`). Do not add a generic setter helper, Proxy or decorator.

- **`tags only`** (adds and removes tags of its own inst): keep the fields it reads in private signals and implement `DerivedTags`, a `derivedTags` memo that returns the tags for the current state. Do not write the setter function or call `addTag`/`removeTag`. Example: `activatable.ts`. Use the `side effects` form instead when a derived tag would differ from Lua: other code adds or removes the same tag directly (a prefab's pristine `AddTag` included: the Lua setter removes that one too, see `watersource.ts`), or the tag stays after `RemoveComponent`.
- **`replica only`** (copies the value to `replica`, a classified entity or a net variable): a plain field. Comment the setter out as `// Not ported (Lua a-b): …`; there is one simulation.
- **`side effects`** (anything else, such as starting updates, pushing an event or changing another component): a private backing field or signal with a `get`/`set` accessor that stores the value and then calls a file-level function with the Lua name, parameters and line numbers. Example: `done` in `stewer.ts`. Leave out the function's `replica` statements as above.
  - Assign through the accessor everywhere, also in the constructor after `this.inst = inst`, because Lua runs the setter for the first assignment too. Do not repeat the setter's work by hand.
  - Run the setter also when the value did not change. Do not replace it with `createEffect` or `createRenderEffect`, which skip equal values.
  - Pass `old` only when the Lua function uses it, reading it before the store.

Components written before this rule migrate when a task changes their setters.

## Fuel and freshness settlement

- Settle remaining fuel by the game-time scheduler's period, as `fueled.lua`'s `DoPeriodicTask(period)`: `Fueled.StartConsuming()` runs the task on the global scheduler and each run consumes the game seconds since the last settlement. Do not forward frames or `dt` to equipment for fuel. Settle food freshness every 10 game seconds through the game-time scheduler. Both use actual elapsed game time, so consumption and spoilage rates remain independent of frame rate. Per-frame scheduling must not write these values or refresh their UI. Settle the elapsed part of the current period before saving, transferring, dropping, picking up, reskinning, or stopping consumption, preserving elapsed time and item state across lifecycle changes.
