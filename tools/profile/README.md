# Lua profile recording

`pnpm extract:lua` records Lua scenarios defined here. `record.mjs` runs the Wasmoon recorder and its replay runtime. `generate.mjs` writes or verifies the snapshots and generated prefab schemas. Snapshots are shared with the [Lua extractor](../lua-extractor/README.md) under `tools/profile/snapshots`.

## Add a profile

Add `<prefab>-config.mjs` in `tools/profile`. Its default export is `{ prefab, profile, config, signatures }`, plus `catalog(config)` and optionally `catalogSection` when the generated config also writes rows to `definitions.json`. `profiles.mjs` finds the file by that export, so there is no list to register it in. The schema constant is `<PREFAB>_CONFIG`. A config holds only the prefab-specific parts:

- `profile`: the Lua file, extra `requires` and `stubs`, and the scenarios that make the prefab's random, save and callback branches run.
- `config(snapshot)`: the fields the TS port reads, and checks that fail when the recording breaks an assumption the port relies on.
- `signatures(snapshot)`: the TS types for callbacks and local functions.

Shared readers live in `config-helpers.mjs`:

- recording queries: `ops`, `one`, `args`, `written` and `tags`. These read the recorded entity's calls unless `{ entity, kind }` says otherwise; entity `0` is a global call.
- art: `animAssets`, `archiveName`, `facings`, `bankClips`, `snapshotClips` and `clipSeconds`.
- Lua presets: `hammerWorkable` and `propagator(recordings, 'small' | 'medium')`.
- signature pieces: `prefabContract`, `persistRegistrations` and `workableRegistrations`.

`profile.brainConstants` lists numeric `local` constants to read from the brain into `declarations.brainConstants`:
an array of names for a prefab with one brain module, or `{ file: names }` for several brains or a shared helper
(`bee.lua`'s `beebrain`, `killerbeebrain` and `beecommon`). `profile.prefabConstants` reads the prefab file's.
`profile.stringTables` names tables of `strings.lua`, such as the lines a `ChattyNode` says, for `snapshot.stringTables`.

A scenario can supply `animationFrames` keyed by clip for `AnimState:GetCurrentAnimationNumFrames()`. Read the counts
from the mirrored bank with `bankClips`; the recorder returns the count for the current clip.

`sortDependencies: true` records the prefab's `prefabs` list sorted. Use it when the Lua fills that list with `pairs()`,
whose order differs between runs (`plant_normal.lua` adds every `VEGGIES` key), so `--check` stays stable.

`sortAssets: true` does the same for the `assets` list (`cookpot.lua` adds each recipe's `overridebuild` in `pairs()` order).

Held equipment items share `held-item.mjs`, which covers ground and floating art, the equip swap and `launchHaunt`. Move a reader into the shared modules when a second config needs it.

`equip` runs the item's equip callback on a stand-in wearer with an `AnimState` and a `SoundEmitter`, then its
unequip callback:

- `hat`: what the wearer's `inventory:GetEquippedItem("head")` returns; `skin`: a skin of the item to apply first;
- `player`: the wearer is a player (`isplayer`) with a `DynamicShadow` and a `skinner`; without it, it has none of them;
- `ownerEvents`: `[name, data]` events the wearer pushes while it wears the item;
- `deferUnequip`: run the scenario's `steps` while the item is still equipped, and unequip after them;
- `holdsItem`: set the item's `inventoryitem.owner` to the wearer, as when it is equipped from the inventory
  (`hats.lua`'s `mole_perish` reaches the wearer through it).

`sourceComponents` names components that run their original Lua instead of a stand-in. `RemoveComponent` then calls the
component's `OnRemoveFromEntity` after it left `inst.components`, as `EntityScript:RemoveComponent` does.

With `componentUpdates: true`, an original component finds what it asks of its entity: `StartUpdatingComponent`,
`AddOrRemoveTag` and the replica setters of `health` and `equippable`. `entity:GetParent()` returns the inst whose
`entity` was given to `SetParent`. `voidcloth-umbrella-config.mjs` runs `equippable`, `fueled`, `machine` and
`raindome` this way, so an equip, a depletion or a switch reaches the prefab's callbacks as in the game.

`dispatchEvents: true` makes `inst:PushEvent` also run the listeners the entity registered on itself, once the call is
recorded. It needs `sourceComponents` or `allListeners`. With it, `cookpot-config.mjs` runs `stewer` and `container`
together: `container.lua`'s `onclose` and `itemlose` reach `stewer.lua`. `componentReferences: true` records an original
component passed to a task or stored on another entity as a reference, not as its fields.

A step names an entity argument by string. `prefab:<name>` is the entity the `fn` of a prefab in the profile's file or
`prefabFiles` builds, the same one at each use; `doer` with `scenario.doer.inventory` records `inventory:GiveItem`.
`SpawnSaveRecord` builds the record's prefab the same way. `carpentry-station-config.mjs` uses all of them.

## Verify recording changes

From the repository root, set `DST_LUA_ROOT` to the original scripts directory and run both checks. The recorder and replay runtime are shared by every profile, so the full verification can catch changes to other snapshots.

```sh
export DST_LUA_ROOT=/path/to/DST/scripts   # the directory with tuning.lua and prefabs/
node --test tools/profile/*.test.mjs
pnpm extract:lua --check
```

## Record the types of the Lua values

Run `node tools/profile/types.mjs --out <dir> [prefab ...]` to write `<prefab>.types.json` and a readable
`<prefab>.types.txt` for each selected profile, and `report.txt` and `report.json` for all of them. Omit the prefab
names to record all profiles. The CLI counts called functions and total declarations across the profile's Lua input
files. Filter by `file` for one source. `--scenarios-only` skips the exploration run below.

`indexDeclarations(file, source).functions` in [lua-types/declarations.mjs](../lua-types/declarations.mjs) gives the AST index
without running Lua. It records function ranges, enclosing function IDs, parameters, varargs, method owners and
local declaration locations, including loop variables. A function ID is `file:line:column` with one-based lines
and zero-based columns. A local uses its name as the key within a function. Repeated names use `name@line:column`.

`recordPrefab(..., { types: true })` returns this index in `typeDeclarations` and the observations per scenario in
`typeTables`. Only type runs instrument the in-memory source. An entry probe identifies functions sharing a line,
and repeated locals get unique debug names, including their references in closures. Source line numbers stay intact.
The [type hook](runtime/types.lua) samples locals on line events, so a short-lived value can go unobserved.

The merged table includes uncalled functions with `calls: 0`. Without a declaration or observation, a parameter or local is `unknown`.
An observed Lua nil is `undefined`, including a parameter omitted at a call. A missing return observation with no declared result is
`returns: null`, while an observed return with no values is `returns: []`. For a constructor or colon method of
a class assigned by `Class(...)`, the declared class supplies the type of `self` and `observed` retains the runtime
types of its receivers.

The hook labels entities `EntityScript`, components `component:<name>`, other stand-ins `engine:<target>`,
class instances `class:<module or global>`, sandbox globals `global:<name>` and Lua functions
`function@<file>:<line>`. It records plain tables by their fields and items.

### TypeScript declarations

[lua-types/contracts.mjs](../lua-types/contracts.mjs) resolves callback registrations in the original Lua, including anonymous
functions and local aliases. `ListenForEvent` and stategraph `EventHandler` use `EventData<'name'>` for events in
the project's `EntityEventData`. A shared callback gets the union of the declared payloads. A dynamic or untyped
event leaves the payload open. World state watchers and task callbacks use the extractor's shared API table.
The report also reads the TS signatures generated from the current profile snapshot. These can supply parameters
and non-void results even for uncalled functions. A declared event payload takes priority over a profile's example
shape. TS `void` callbacks do not establish how many values Lua actually returns.

For example, `pigman.OnAttacked` gets `EventData<'attacked'>` with zero calls. The same declaration on
`frog.OnAttacked` keeps the scenario shape in `observed`. In `frog.commonfn`, the optional callback's TS signature
and the observation `undefined` are both visible.

Direct local initializers and a single unconditional return can use TS results for `CreateEntity`, `GetTime`,
mapped entity and engine reads, and scalar component methods. The index recognizes the Lua entity conventions
`inst`, `self.inst`, created entities and their local aliases. It preserves Lua multi-return rules, including
`Transform:GetWorldPosition()` returning three numbers. Reassigning a local prevents its initializer from typing
the whole slot.

### Calls, assignments and returns in the Lua

[lua-types/flow.mjs](../lua-types/flow.mjs) adds what the code itself says, whether or not a scenario ran it. The index records,
for each function, its direct calls with their arguments, the values assigned to its locals (initializers, later
writes, closures' writes, `local function`, numeric loops and `ipairs`/`pairs` over a known table) and its return
statements, as plain expression descriptors. A body that can reach its end also returns no values there.

A call reaches a function when its callee is a local function or an alias of one, a same-file global function,
`self:Method` of the enclosing colon method's class, `Class.Method`, `<entity>.components.<name>:Method` in the
profile's `components/<name>.lua`, or a parameter or local whose samples hold Lua functions. An argument the call
leaves out is nil unless the last argument can expand to several values. Literals, table constructors, arithmetic,
`..`, comparisons, `not`, `#`, `and`/`or`, the entity conventions and the TS results above give the argument types;
a parameter, local or call result gives its declared type, its `runtime` samples and its static type so far.

`mergeTables` ([lua-types/table.mjs](../lua-types/table.mjs)) solves these against the recording until no type changes. Scenario and stand-in samples do not flow:
they are fixture data. The result is the `static` source. A slot without a declaration takes the union of its
`runtime` and `static` samples; the source is `runtime+static` when the code adds types the run did not see. Top-level
calls, field writes and calls through table fields are outside this pass.

### Explore what the scenarios did not run

`recordTypes(..., { explore: true })`, which the CLI uses, runs the profile a second time as scenario `auto`. It
starts from the first master scenario that has `declarations`, so the stategraphs and brains are loaded, or else the
first master scenario, and runs its steps and replay first. Then [runtime/types.lua](runtime/types.lua) calls each
function the first run did not call in the profile's prefab files, stategraphs, brains and behaviours, and
components, in that order. Shared library files run only as these calls reach them.

A colon method runs on a fresh instance of its class. DST's `class.lua` lists every class in `ClassRegistry` with
the members it inherited, so the class of a method is the one whose own member it is, not a subclass that copied it.
The instance is built through the class's own `__call`, as Lua builds one, with the constructor's arguments built
like any plan's: an `inst` parameter is the recorded entity. A constructor no scenario called is explored by
building an instance. Before the first round, exploration requires the modules of the planned brains, behaviours and
components the scenario did not load, as `SetBrain` and `AddComponent` would, and remembers the functions of the
table a module returns, such as `BrainCommon`'s. Stategraph files need their own environment and stay as loaded.

A function is called through its value. The hook remembers every Lua function it sees: in a sampled value, as an
argument to a stand-in (the `fn` that `Prefab(name, fn)` takes), in a value a recorded operation captures, and as
an upvalue of any of these, which reaches local helpers that nothing passes. [type-explore.mjs](type-explore.mjs)
builds the arguments from the first run's types: the declaration, the runtime or static type, or an
`EventData<'name'>` read from `EntityEventData`. An entity type gets the recorded entity in the first position
and a fresh `tagged:auto` entity elsewhere, and an untyped `inst` counts as an entity. A number is `1`, a string
`"auto"` or its literal, a boolean `true`, a `Vector3` the origin, a table its required fields, and a
`function@<file>:<line>` that function. Anything else is nil.

An explored call can reach a method the sandbox does not stand in for, such as `inst.AnimState:AnimDone()` or
`inst.components.freezable:IsFrozen()`. While exploring, such a method answers from its TS declaration: `stubSpec`
in [type-explore.mjs](type-explore.mjs) looks up the component class, or the [state-api](../lua-extractor/state-api.mjs)
entry and class of the engine object (`PrefabInstance`, `InstanceAnimState`, `StateGraphInstance`, `SoundEmitter`,
`PhysicsState`), and the stand-in returns a value built from the declared result as above, or nothing for `void`.
Its results are `stub` samples. A method nothing declares stays an error, so the report lists it, and a field stays
nil, so checks such as `inst.sg ~= nil` keep their meaning. Exploration also adds components the sandbox has no
stand-in for; their methods answer the same way. The scenarios' own runs are unchanged.

A global that nothing has defined, such as `BehaviourNode`, `STRINGS` or `CanEntitySeeTarget`, comes from the DST
module that defines it: `globalModules` in [lua-types/globals.mjs](../lua-types/globals.mjs) indexes the `function Name(` and
`Name =` at the start of a line in every script outside `prefabs/` and `stategraphs/`, and leaves out a name two
modules define. While exploring, reading such a global requires its module. Files exploration loads join the
declaration index, so their functions get types like any other.

Each call runs in `pcall` with a budget of 20000 hook events (call, line and return), and all calls share 2000 per
plan, so a profile with more unreached functions gets more.
A loop raises a line event on every iteration, so a loop that waits stops. A count hook would not be reliable: Lua
5.4 resets the instruction count even while a hook runs and then skips calling the hook, so in a tight loop every
count can fall inside the line hook's own instructions. Setting the type hook also replaces the count hook behind
Wasmoon's `functionTimeout`, so the budget is the only limit on an explored call.

Calls repeat in rounds while they reveal new function values. A function's `explored` is `ok` or the error. The
arguments are source `auto`, and the tables built from them are also `auto`. Values Lua computes from the
arguments are `runtime` samples, because a scalar has no identity to follow.

### Report coverage and conflicts

[type-report.mjs](type-report.mjs) writes one section per profile:

- **coverage**: for the prefab files, stategraphs, brains (with behaviours), components and other files, the
  functions the scenarios called, those only the exploration called, and the total. The stategraph and brain
  totals include every function of shared files such as `commonstates.lua`.
- **exploration errors**: each error message of a failed explored call with the functions it stopped. A missing
  stand-in shows as a nil method or global, such as `attempt to call a nil value (method 'GetCurrentFacing')`.
- **conflicts with declarations**: each declared parameter or return that a sampled type does not fit, with the
  source of each misfit. A `runtime` misfit questions the declaration; a `scenario`, `stub` or `auto` one
  questions the fixture. The check compares the kinds nil, number, string, boolean, entity, Vector3, function and
  table. A named alias or a class, component or engine object counts as a fit.

### Inspect the sources of a type

Each parameter has a `source`. The matching entries under `sources.locals`, `sources.varargs` and `sources.returns`
label the other types. The text listing includes the same labels in brackets.

| Source | Meaning |
| --- | --- |
| `declaration` | The Lua class declares `self`, or a TS signature or API mapping supplies the type. |
| `scenario` | The table came from the profile input, or the sandbox supplied the argument directly to a scenario callback. |
| `stub` | The recorder recognized a proxy, a replay entity, a stand-in function, or a value at a stand-in call boundary. |
| `runtime` | The hook sampled a value in Lua with no known scenario or stub origin. |
| `static` | A call's argument, a local's assigned value or a return statement in the Lua gives the type (no sample). |
| `runtime+static` | The Lua code adds types to the runtime samples, such as a call that leaves the parameter out. |
| `usage` | No Lua sample or value types the slot; what the code's uses require does (`target:HasTag(x)`). |
| `runtime+usage` | The hook saw only nil or an empty table, and the uses tell the rest (`EntityScript \| undefined`). |
| `mixed` | Both scenario and stub samples contributed, with no independent Lua sample. |
| `auto` | The exploration built the argument (see [Explore what the scenarios did not run](#explore-what-the-scenarios-did-not-run)). |
| `unknown` | The hook saw no value. |

A declaration takes precedence over samples. Otherwise the summary prefers runtime samples, with the static type
added, when either is present, and what the uses require where those give only nil, an empty table or no type. If only scenario or stub samples exist, their type remains visible with its source.
Treat those types as fixture data when writing an interface. A parameter with a declaration or several recorded
sources also has an `observed` union of all recorded samples; static types are not samples and stay out of it.

Each function's `observations` array keeps the counts before merging scenarios. A row identifies the scenario and
records `calls`, `returned`, and `arities` (number of values returned → number of returns). A short return contributes
`undefined` to missing positions in the summary. Only an explicit nil result contributes a nil sample to that slot.
Slots are grouped by source, with `count`, per-type counts in `atoms`, and table shapes with field presence counts.
A local's count measures line samples. The recorder retains type counts and shapes, without storing argument values.

For example, to find which frog scenario supplied `data.stimuli`, run the following commands.

```sh
node tools/profile/types.mjs --out /tmp/lua-types frog
jq '.functions[] | select(.file == "prefabs/frog.lua" and .name == "OnAttacked")
    | .observations[] | select(.params[1].scenario.shape.fields.stimuli)
    | {scenario, stimuli: .params[1].scenario.shape.fields.stimuli.atoms}' /tmp/lua-types/frog.types.json
```

The recorder tracks input tables by identity when Lua forwards them. The source describes the sampled table as
a whole, including any later edits. `stubReturns` records direct calls into stand-ins by caller line and stub
definition, including primitive results. A scalar copied elsewhere has no identity to follow. Its later reads
can appear as `runtime`. A tail call can remove the caller frame and leave no direct call site to record.
