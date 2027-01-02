# DST Lua prefab extraction pilot

Run these commands from the repository root. Set `DST_LUA_ROOT` to the directory containing the original `tuning.lua` and `prefabs/`, or pass it via `--source-root`.

```sh
export DST_LUA_ROOT=/path/to/DST/scripts   # the directory with tuning.lua and prefabs/
pnpm extract:lua
pnpm extract:lua --check
node tools/lua-extractor/pighead.mjs --callback-source
```

Without `--prefab`, generation and `--check` run every profile, pighead first and then each generated schema profile below. All profiles share `tools/profile/runtime/recorder.lua` and `tools/profile/runtime/sandbox.lua`, so after changing either one, run `pnpm extract:lua --check` without `--prefab`: a change made for one prefab can make another prefab's snapshot out of date. A failing profile does not stop the others, and the run exits non-zero. `--prefab <id>` limits the run to one profile. `--callback-source`, `--scaffold` and `--unexecuted` print the output for one prefab, `--prefab` or pighead. `--declarations` and `--replay` take an explicit prefab.

Profile definitions, the recorder and its replay runtime live in [`tools/profile`](../profile/README.md).

## Pighead example

Wasmoon runs the original `prefabs/stickheads.lua` for `pighead` and `mermhead` in fresh client, MasterSim, and full-moon MasterSim states. Both load the original tuning and standard component helpers. The MasterSim scenarios use different fixed seeds to expose values that vary with randomness. The checked-in pighead trace preserves call and assignment order, nil arguments, the pristine boundary, and callback registration and definition locations. Add `--callback-source` to print the callback slices to stdout.

The generated `stickheads.schema.ts` supplies the archive, animation bank, initial and full-moon clips, constructor tags, child prefab, hammer action and work count, and burn duration and FX level. The shared handwritten prefab uses these defaults for both variants through the existing sprite, component, and child attachment APIs. The CLI also syncs the two archive and initial clip fields in the building catalog for save archive selection.

The recorded child is a reference. Child and component constructors are outside the recording scope. The construction trace captures watcher registration and the full-moon callback that the Lua constructor invokes. Random propagator values remain in the snapshot.

The AST scan emits a TypeScript signature for every `local function`, including nested and uncalled declarations. Parameter names, arity, and source locations come from the Lua source. Types come from recorded callback contracts, the statically visible `Prefab` and `DoTaskInTime` sites, and the `create_common` helper's known contract. Unmapped arguments and value returns use `unknown`. Functions without value returns use `void` when no mapped return type applies. The generated signatures are type declarations.

`--check` compares the snapshot, generated TypeScript, and the two catalog rows. Unsupported runtime configuration mappings and conflicting callback contracts report an error before writing generated files.


## Inspect retained state

Set `DST_LUA_ROOT` as above. These commands read the Lua AST without running a scenario or modifying a snapshot.

```sh
export DST_LUA_ROOT=/path/to/DST/scripts   # the directory with tuning.lua and prefabs/
pnpm extract:lua --state-analysis components/burnable.lua
pnpm extract:lua --state-analysis components/propagator.lua | jq '.sites[] | select(.kind == "engine-retained")'
pnpm extract:lua --scaffold components/burnable.lua --state-hints
pnpm extract:lua --scaffold 'components/propagator.lua#Propagator:OnUpdate' --state-hints
pnpm extract:lua --scaffold components/propagator.lua --state-drafts
pnpm extract:lua --scaffold components/burnable.lua --state-drafts
pnpm extract:lua --scaffold prefabs/plantables.lua --state-drafts
pnpm extract:lua --scaffold brains/monkeybrain.lua --state-drafts
```

`--state-analysis` accepts a Lua path relative to the scripts directory. The JSON contains `file` and a source-ordered
`sites` array. Each site has a one-based `line` and `column`, enclosing function (`within`), original `expression`,
`kind` and `access`. A single line can contain several reads, bindings and writes. Filter by `access == "write"`
to find mutations. The optional `--state-hints` flag adds comments to scaffold bodies before the JS drafts. A
statement represented by one TODO can have several hints. The default scaffold stays unchanged.

| Kind | Meaning |
| --- | --- |
| `engine-retained` | An API reads or changes state maintained by the engine, such as position, animation, light, a follower or tags. |
| `lua-retained` | A field on a Lua component or entity, such as `Burnable.burning`. Persistence across saves is a separate decision. |
| `alias` | A local reference to a recognized receiver, such as `local anim = inst.AnimState`. |
| `snapshot` | A local bound to a getter result or field read. This describes provenance and does not imply a deep copy. |
| `temporary` | A literal or local calculation. `captured` flags locals used by a nested function. |
| `event`, `task`, `lifecycle` | Operations such as pushing an event, scheduling or cancelling a task, and removing an entity. |
| `presentation` | Sound playback, sound parameters and skin queries. `PlayingSound` is a boolean read. |
| `network` | Replication setup, `TheNet` queries and operations on recognized netvars and net events. |
| `stategraph` | State changes, state tags, timeouts and event dispatch on a state graph. |
| `query` | Entity queries such as sleep, proximity, squared distance, radius and platform. |
| `component` | A component method call that the ported TS component class has under the Lua name; `tsOwner` names the class method and file. |
| `module` | A call to a registered function of a `require`d Lua module, such as `cooking.GetRecipe`; `tsOwner` names its TS export and file. |
| `function` | A call of a function value: a local or global function, or a callback field such as `self.onpickupfn(...)`. Lua's own library is left out. |
| `constant` | A number, string or boolean of `constants.lua`, `tuning.lua` or another script that defines constants; `value` holds it. |
| `unknown` | An unresolved method call or local value. Review these against the Lua source. |

For example, `local x, y, z = self.inst.Transform:GetWorldPosition()` has one engine read and three snapshots of
`Transform.position`. `inputs` lists known sources of a calculation, assignment or call. `api` identifies a method
by receiver and name. `owner` identifies the logical state or operation. `tsOwner`, when present, points to the
project API to consult for the port. Its arguments may require conversion. Optional `note` text also appears in
`// State:` comments. Count sites with an `api` to include methods classified as reads and writes.

A call site also describes its arguments and its callee. `args` holds one type per Lua argument, in order, and a
`// State:` line prints them after the method:

```ts
// Lua 446: pickupguy.components.health:DoFireDamage(TUNING.SMOTHER_DAMAGE, nil, true)
// State: component call Health.DoFireDamage(number, nil, boolean) → Health.DoFireDamage(amount: number, doer?: FireDamageDoer, instant?: boolean): void (packages/componets/src/health.ts)
// Lua 439: ProfileStatsAdd("collect_"..self.inst.prefab)
// State: function call ProfileStatsAdd(string) ← EntityScript.prefab [Lua (item, value)]
```

- An argument's type comes from its Lua expression, then from the ported TS declaration of the field or of the enclosing
  method's parameter, then from the game constant it names. String literals print as themselves, a table as its
  fields, and a known multi-value read takes one place per value. `...unknown` is a final call that may return several
  values. `unknown` means nothing in the file settles it.
- `signature` is the ported method's TS parameters and return type, or the TS type of a called field. Without a port,
  `luaParams` lists the Lua function's own parameter names, printed as `[Lua (…)]`. Lua declares no types for them.
- `luaReturns` follows them for a call without a TS signature whose value the code uses: what the type table
  ([lua-types](../lua-types/README.md)) infers from the Lua, `[Lua (): boolean]`, or `[Lua: boolean]` without known
  parameters. It is the first value; `...` after it marks a call whose later values the code takes too
  (`local ok, reason = c:CanDo()`). No type there means the table leaves it unknown, or only nil.
- `noMethod` marks a call of a component method that TS does not have, printed as `no TS method` instead of
  `unknown call`: only the TS side is missing, and `[Lua (…): …]` still tells what the call takes and gives. A `note` says when the whole
  component is not ported: `no TS method rider:IsRiding() [Lua (): boolean] (component rider is not ported)`. If the Lua gives
  only a boolean there, a condition or value drafts the call under its Lua name,
  `reader.components.rider!.IsRiding()`, which compiles once the component is ported and declared on the entity.
- A read or write of a field of another component that is not ported has the same `note`. A write drafts under its Lua
  names, `this.inst.components.sheltered!.mounted = false`, when the value has a known type; a function, a DST length and
  a field with a property setter keep the hole alone. The assignment is one `TODO<void>`, since only a target that TS
  declares can be code with a hole for its value.
- `accepts` is the least and most arguments the TS method takes. `(passes 1, TS takes 2)` marks a Lua call the port does
  not accept as written, so the port dropped, split or reordered a parameter.
- When the method does not match the state owner's name, it follows `via`: `Entity.tags via HasTag("player")`.

A `lua-retained` site describes its field. `type` follows the name: what the assignments of the file give it, with
their literals and units (`"idle" | "held"`, `number (seconds)`), and where they leave it open (a value of no known type,
or only nil here) what the type table (lua-types, `nodeType` of node-types.mjs) makes of the field's reads and writes, an
entity as `EntityScript`, a table as `table`. `assigned` is the type of a written value, printed when
it differs, and `setter` is the function the component's `Class(ctor, nil, { owner = onowner })` table registers:

```ts
// Lua 61: self.owner = nil
// State: lua-retained write InventoryItem.owner: Owner | null = nil (runs setter onowner, Lua 9: replica only)
```

- The type is the one the ported TS class declares. Without it, the type joins every value that the Lua file owning the
  field assigns to it, and `nil` means it is also cleared. `EntityScript` or `function` can come from how the field is
  used. `unknown`, alone or in a union, marks a value that could not be typed.
- Lua runs the setter on every assignment of the property, also the constructor's first one and one from another file. The
  hint ends in what the setter does, followed through its helper functions (`setter.does` in the JSON): `tags only` adds
  and removes tags of its own inst, `replica only` updates the client's copy, and `side effects` is anything else.
  [Property setters](../../packages/componets/AGENTS.md#property-setters) says how to port each. Setters that a component adds or removes at run time
  (`addsetter`, `removesetter`, `makereadonly`) are not followed.
- Fields of an entity's own table (`EntityScript.foo`) are joined over the current file only. `inst.sg.statemem` has no
  hints.

The constants a statement reads, in a call or anywhere else, share one line after its other hints:

```ts
// Lua 56: inst.components.weapon:SetDamage(TUNING.SPEAR_DAMAGE)
// State: component call Weapon.SetDamage(number) → Weapon.SetDamage(damage: number): void (packages/componets/src/weapon.ts)
// State: constant TUNING.SPEAR_DAMAGE = 34
```

[runtime/constants.lua](runtime/constants.lua) runs `constants.lua`, `tuning.lua` and `actions.lua` to calculate them, as a
released PC build with default settings. `≈` marks a rounded fraction; take the exact value from the Lua expression.
`(a world setting can change it)` marks a `TUNING` field that `worldsettings_overrides.lua` replaces, so its value is only
the default. Not listed are values that depend on the engine, globals that another script assigns again (such as
`WORLD_SPECIAL_EVENT`), and `FRAMES`, `PI` and the other unit factors, which only count as `number`.

A parameter that is used as an entity (`guy.components`, `guy:PushEvent(...)`) counts as one, whatever its name, so
its calls also get hints and drafts.
[lua-signatures.mjs](lua-signatures.mjs) reads the Lua declarations and [ts-components.mjs](ts-components.mjs) the TS ones.
The types only describe the call; the JS drafts do not rely on the TS and tuning types.

In single-player, skip replication setup such as `SetPristine` and `AddNetwork`. A zero-argument
`TheNet:IsDedicated()` becomes `false`. Keep `SetCanSleep` as a lifecycle decision because it affects tile activity.
The analyzer recognizes netvars from constructors and unambiguous field assignments in the same file. Check the
local state owner before replacing `value`, `set` or `set_local`. Preserve dirty handlers for replicated updates
and the lack of a notification for a local write.

[The registry](state-api.mjs) exports `stateAPI(receiver, method)` and `stateAPIs()`. Register each receiver and
method pair once. Use `retained` for field reads and writes, and `register` for other operations. Supply a result
receiver for a returned handle or an arity for a multi-value read. Keep the TS destination consistent with the
[prefab API map](../../packages/prefab/docs/lua-api-map.md). Add a representative case in
[state-analysis.test.mjs](state-analysis.test.mjs).

[The analyzer](state-analysis.mjs) uses DST conventions such as an `inst` parameter and named handles like
`v.AnimState`. It follows local aliases, nested scopes and unambiguous component handle assignments within a file.
Dynamic keys, arbitrary helper returns, table contents and runtime branch selection can obscure the receiver.
Treat the results as static porting hints. They do not establish the engine's internal C++ layout or decide which
fields need signals.

### Narrow JS drafts with state analysis

Drafts keep Lua's nil and truth where the type of a value is known. 0 and `""` are true in Lua, so a number or string that is a
condition drafts as `(this.count !== undefined)`, and `not self.count` as its opposite. A field that its TS class empties with
null is compared with `null`. `a or b` in a condition is `||`, and elsewhere `??`; a chain `c1 and v1 or c2 and v2 or d` is nested ternaries. A value of unknown type stays as it is in
Lua: check whether it can be 0 or `""`.

An assignment of several targets drafts as one destructuring in every mode, `[a, b] = [b, a]`, since both languages have all
values before they write. A target without a value gets `undefined`. The hole stays when a value or target has no draft by
itself, when a last call may give several values, when a target is written by a method (`.set(...)`, `delete`), and when one
is found through what an earlier one writes (`i, t[i] = 1, 2`), which Lua finds before it writes and JS after.

With `--state-drafts`, a write of a field without a mapping follows its TS declaration: `this.lit = !this.wet`, or `.set(...)` on
a writable signal, with the `null` or `undefined` that the type takes. These keep the hole: a field that the class only reads, a
value that the type cannot take, a length or speed (nothing says its unit), and a field with a Lua property setter, unless the
setter only copies to the replica, the TS class has an accessor, or the setter only adds tags and the field is a signal.

With `--state-drafts`, the types of a field come from the first of these that has it ([field-types.mjs](field-types.mjs)): its
state-api.mjs mapping, its declaration in the ported class, and what the Lua assigns to it.

A component field that TS types with a parameter of the class, such as HomeSeeker's `home?: T`, holds an entity when
`inst.components` of a PrefabInstance gives that parameter `PrefabInstance` (`homeseeker?: Pick<HomeSeeker<PrefabInstance>,
…>`), or when it has no default or constraint. The components of the entity it holds are then read and called as those of
`inst` are, `home.components.pickable!.CanBePicked()`, also through a local. A field that only one prefab's class declares,
such as the `thief` of a nest, stays unknown there. In the component's own file its Lua decides.

A `not`, `and` or `or` gets a state draft when the types of its operands say when they are true. `a or b` as a value is `a ?? b`,
or `a || b` for an `a` that is only a boolean or nil, and `c and v or d` is `c ? v : d`, with `??` for a `v` that may be nil. A `v`
that may be false, a default in another unit and an argument that the TS parameter cannot take keep the hole. The uses of a
name can settle that it is a number or string, as `x or 5` does: check that it is never false. A local has the types of every value it is given, and one of unknown type leaves the draft
out, as a type parameter or an alias such as `typeof A` does, which may be 0.

Use `--state-drafts` with any scaffold selector to include state hints and restrict the JS drafts. The default
scaffold and `--state-hints` keep their existing draft behavior. The restricted mode has three layers.

1. [The registry](state-api.mjs) records result types, units, multi-value arity and explicit method adapters.
   `stateField(owner)` defines component reads and optional writes. The field mappings cover `Propagator`,
   `Burnable`, `Stewer.product` and the read-only `EntityScript.prefab`. A documented `tsOwner` alone does not
   authorize a draft. A read of any other `lua-retained` field drafts by its name, since a Lua field read runs no code
   (`class.lua` calls property setters from `__newindex` only): `self.condition` is `this.condition.value` when the
   ported class declares a signal, `this.condition` otherwise, and a field no port declares yet keeps its Lua name.
   Fields of another component or of the entity need a public TS declaration. In a prefab file the entity's is that of
   the class of its prefab (`inst.task` of a `MonkeyInstance`), as entity flow finds it. A field that holds a task, by its
   TS type `EntityTask` or by the `DoTaskInTime` / `DoPeriodicTask` the file assigns to it, keeps that through the read:
   `inst.task:Cancel()` drafts as `inst.task!.Cancel();`. Without a known prefab, as in a brain, such a field goes by the
   entity classes that have one of that name, when all declare it alike and public; on an unported prefab it keeps its
   Lua name. A component's port may hold the task as another type, such as `ComponentTimer`: the draft still follows the Lua
   syntax (`this.task.Cancel();`, `this.task = undefined;`), and the port adapts it (`Cancel()` works on
   a `ComponentTimer`, a new task is its `start(seconds)`). New ports keep an `EntityTask` (packages/componets/AGENTS.md).
   What `DoTaskInTime`, `DoPeriodicTask` and `PushEventInTime` return is an `EntityTask`, which types the field or local it
   is assigned to and drafts as its value: `inst.task = inst.DoTaskInTime(120, inst => fn(inst, undefined));`.
   The entities that `TheSim:FindEntities` finds are those of the prefabs that add its tags
   ([query-prefabs.mjs](query-prefabs.mjs)): the files that add the rarest required tag run abstractly
   ([prefab-construction.mjs](prefab-construction.mjs)), without a profile. The hint `State: query read TheSim.FindEntities ← monkey, powder_monkey, ...`
   lists them (a file where the ID is computed), and `if v.components.combat then` leaves out those that lack it. A field
   of the loop variable drafts as the ported ones among them declare it. They are candidates, which only comments use: a
   tag added by a computed name is not seen. A tag that a component, stategraph or shared helper adds, one that starts
   with `_`, and one that more than 20 files add give none.
   A write of such a field drafts where the ported class can take the value, and its Lua property setter is one that the
   port runs with it. Any other write needs a mapping.
   `t = {}`, `t[k] = v`, `t[k] = nil` and `t[k]` draft by what the table is in TS ([table-forms.mjs](table-forms.mjs)): what the port
   declares the field as, else what the uses in the file make of a table that it creates with `{}`. String keys, fields
   and numbers that do not count from 1 make an object (`{}`, `t[k] = v`, `delete t[k]`), entities and tables as keys a
   `Map` (`t.set(k, v)`, `t.get(k)`, `t.delete(k)`), and `#t`, `ipairs(t)` or `table.insert(t, v)` a list (`[]`). A
   declared `Set` takes `t.add(k)` for `t[k] = true`. Uses that do not agree leave the hole, and so do the keys of a list
   and a table whose only keys count from 1, which may be a list. The draft names the container only: the port gives it
   its type, and checks a `t.get(k)` for undefined.
   `luaModuleFunction(module, name)` maps a function of a module bound by
   `local name = require("name")` to its TS export, and `recordField(record, field)` gives the TS type of each
   listed field of the table it returns. `cooking.GetRecipe` drafts as `GetRecipe(...)`; the port adds the import.
   Lua's `recipe and recipe.stacksize or 1` drafts as `(recipe?.stacksize ?? 1)` when the field is listed and not
   boolean, since `??` would keep a false that Lua's `or` replaces, and the default has the field's type.
   A component method with no registration maps to the ported TS class ([ts-components.mjs](ts-components.mjs)
   reads the exported classes in `packages/componets/src` and `packages/prefab/src/components`, matching the class
   name to the component without case, and `<id>.ts` when several match). When that class has a public method of
   the Lua name that accepts the call's argument count, `inst.components.container:Close()` drafts as the statement
   `inst.components.container!.Close();`, and `self:Method()` in the component's own file as `this.Method()`, private
   methods included. Whether such a method changes state is unknown, so it drafts only as a statement; inside an
   expression a method needs an entry in `COMPONENT_QUERIES`, whose return type a test checks against the TS method.
   An argument with a length unit keeps the hole, since the TS method's unit is unknown.
   `SpawnPrefab(id).Transform:SetPosition(x.Transform:GetWorldPosition())` has no receiver to reference, so the
   restricted mode uses the default scaffold's spawn-at draft for that exact statement:
   `SpawnPrefab(id, x.getPosition())`.
   A call statement of a public function marked `same` in `PUBLIC_FUNCTIONS` drafts as the same call, such as
   `MakeCharacterPhysics(inst, 1, 0.3)`: the lengths that the TS takes in DST units (unit-hints.mjs) stay as they are.
   A function argument (a local function or a function expression) or a DST length at another position keeps the
   hole, since the TS signature decides those. `CreateEntity()` drafts as prefabInstance.ts `CreateEntity()`.
2. [The analyzer](state-analysis.mjs) follows aliases, typed reads and calculations. The JSON report includes
   `valueType` and `unit` when known. A local binding gets `reassigned` if a later assignment targets that
   binding, even inside a closure. [The drafter](state-draft.mjs) chooses `const` or `let` accordingly. It reads a
   position triple once, keeps world coordinates in world units and converts known DST lengths at a world boundary.
   Squaring a DST range produces `dst²`. The full spring-adjusted propagation range maps to the existing memo.
   A name that its binding says nothing about, such as the `v` of `for i, v in ipairs(ents)`, is an entity when
   [its kind](node-types.mjs) says so: beside `v:HasTag("busy")`,
   `v.sg:HasStateTag("idle")` drafts as `v.sg!.hasStateTag("idle")`.
3. A missing template, incompatible units, an unresolved call or an unsupported multi-return expansion leaves
   the original Lua and the numbered TODO. A local whose initializer was omitted is unavailable to later drafts
   in that body. The restricted mode also leaves constructor writes for review, including signal initialization.

For example, in a component method these lines can appear beside separate holes.

```ts
// JS draft: const position: Vector3 = this.inst.getPosition(); const { x, y, z } = position;
// JS draft: const prop_range: number = this.propagationRange.value;
// JS draft: this.currentheat.set((this.currentheat.value + heat));
// JS draft: this.SetBurning(true);
```

In `plantables.lua`, the sound call drafts as `deployer.SoundEmitter!.PlaySound("dontstarve/common/plant")`.
Adding the emitter is a lifecycle operation. State graph drafts reuse `SG_METHODS`: `PushEvent` is
the queued `pushEvent` and `HandleEvent` the immediate `handleEvent`. Facing, shadow and layer settings without
a matching setter also keep their hints and TODOs.

Physics shapes use DST units. Positions and motor speeds use world units. `Physics:Teleport` moves the entity
before notifying its collider. Only collision constants from [PhysicsState](../../packages/componets/src/physicsState.ts)
are mapped. A physics presence check stays in Lua because the TS getter never returns nil;
the entity has a collider once `physics.json` is declared.

Drafts are review comments. Check imports, optional fields, callback signatures and the lifetime of borrowed
vectors before filling a hole. When adding a mapping, verify the owning TS API and cover both the intended use
and an unsafe case in [state-draft.test.mjs](state-draft.test.mjs).

## Generate a fill-in scaffold

```sh
node tools/lua-extractor/pighead.mjs --scaffold OnFullMoon
```

The command reads the Lua source and the checked-in snapshot, and prints TypeScript. The AST preserves the `if`/`elseif`/`else` structure and returns. Each condition, statement, or return value has a numbered `TODO` and its Lua source above it. A multiline Lua statement gets a single placeholder with the full line range. Other compound statements get one placeholder for the block.

Lua lengths and speeds are DST units, while the project works in world units (`WORLD_SCALE` per DST unit). Under the Lua source of a hole, a `// Units:` line names each DST length the statement writes, and the scaffold header gives the import of `dstUnitsToWorld` (`@dontstarve-web/animation/units`) that converts them. `unit-hints.mjs` reads the statement AST:

- `TUNING` constants named as a distance, range, radius or speed;
- arguments in known length positions (`FindEntities`, `IsNear`, `FindWalkableOffset`, `RunAway`, `Wander`, `Follow`, `Leash`, `SetDist`, `SetRange` and others); a function passed there, such as the `max_dist` of `Wander`, returns the length;
- `walkspeed` / `runspeed` assignments;
- a number written to a field or local named as a length (`attackrange`, `hitdist`, `MAX_RADIUS`; combat.lua `self.attackrange = 3`), or as a squared one (`attackrangesq`), and a number compared with such a squared name (`attackrangesq > 4`);
- a value compared with a squared distance (`GetDistanceSqToInst`, `distsq`), written as `dstUnitsToWorld(d) ** 2`.

A comparison of a squared distance with a calculation of literals and `TUNING` constants is converted, in code and in
drafts: `< 4 * 4` as `< dstUnitsToWorld(4) ** 2`, and any other, `<= 3 * 3 + 1`, times `dstUnitsToWorld(1) ** 2`. A name
such as `range * range` keeps its hole, since its unit is not known.

The `data` of a function that is only registered, by `ListenForEvent` or a stategraph's `EventHandler("doattack", fn)`,
has the fields that `EntityEventData` declares for the event, so `data.target:IsValid()` drafts as an entity's call.
A handler that takes `data` names its event in the type arguments, `EventHandler<Inst, StateName, 'doattack'>`, without
which TS has `unknown` data.

The sizes of a collider (`Make*Physics`, `SetCapsule`, `SetSphere`, `SetCylinder`) and the lengths and speeds of `Launch`, `Launch2`, `LaunchAt` and `MakeHauntableLaunch*` get no note: their TS takes DST units, as the Lua writes them.

It does not follow values through locals, so a length computed elsewhere still has to be found by reading the Lua. The notes apply to the function, SG, brain, behaviour and component scaffolds alike.

The scaffold imports the generated signature from `./stickheads.schema`. When using the output as a file, place it beside that schema or adjust the import. Run the normal generation command first when the Lua declaration has changed. The placeholders throw with the Lua location so incomplete code fails immediately if invoked.

### Shared API types

`lua-api-types.mjs` holds the extractor's copy of the shared-API rows of `packages/prefab/docs/lua-api-map.md`: what the engine passes to a callback registered with `inst:ListenForEvent(event, fn)`, `inst:WatchWorldState(state, fn)`, `inst:DoTaskInTime` and `inst:DoPeriodicTask`, and the TS form the map gives each.

- Profile signatures: `emitPrefabSignatures` types each such callback the recorded entity registers, without a profile `registrations` entry. A listener gets `(inst, data: EventData<'event'>)`. A world-state watcher gets `(inst, value)`, with the value type of `worldstate.lua` (`boolean` for `isday`, `WorldSeason | undefined` for `season`, `WorldMoonPhase | undefined` for `moonphase` and so on), and `start<toggle>` / `stop<toggle>` watchers get `(inst)`. A task callback gets `(inst, ...extra arguments)`. A callback registered more than once gets the union of the types at each position. The instance is the return type of the profile's `Prefab` static contract, or its `instance` option when that contract is a union of several prefabs.
- Static uses: the snapshot's `localFunctions` list each local function a file passes to `Prefab`, `inst:DoTaskInTime` or `MakePlacer` (its `postinit_fn`) as a `staticUses` entry, and a profile's `staticContracts` types it by that kind. Without one, the table types a `MakePlacer` postinit as `(inst: PrefabInstance)`: the placer entity, which `DeployPlacer` creates as a plain `PrefabInstance`. Helpers a postinit calls (boat.lua's `_set_placer_layer`) still need `localContracts`.
- Precedence: profile `registrations`, then `localContracts`, then `staticContracts`, then the shared table. A listener with a `source` argument calls `fn(source, data)`, so the table leaves it to the profile, as `support-pillar-config.mjs` does for `startquake` on `TheWorld.net`.
- JS drafts: `ENTITY_METHODS` lists the EntityScript methods whose map form is the same call under the TS name
  (`AddTag` → `addTag`, `Remove` → `remove`, `ListenForEvent` / `PushEvent` / `DoTaskInTime` unchanged), and which
  take their tags as one array. `DoTaskInTime` and `DoPeriodicTask` move the Lua arguments after `fn` (and after
  `initialdelay`) into a closure, as the TS tasks call `fn(inst)` only, and leave out a nil `initialdelay`.
  `AddComponent`, `TheWorld` events and `animover` need a choice, so they have no draft form; their holes keep the Lua
  name or an `// API map:` line.
- Scaffolds: a hole that makes such a registration gets an `// API map:` line with the callback's arguments and the map's TS form, such as the Cycle memo and effect for `isnight` or `watchNightmarePhase` for `nightmarephase`. A state the table does not know says so; add it to the table and the map together.
- `PUBLIC_FUNCTIONS` (from `PUBLIC_FUNCTION_TABLE`) records every global function of `standardcomponents.lua`, `prefabutil.lua`, `componentutil.lua`, `physics.lua`, `worldtiledefs.lua` and `worldsettingsutil.lua`, with the TS module where each file's same-name ports go (`standardcomponents.ts`, `componentutil.ts`, `physics.ts`, `worldtiledefs.ts`, `worldsettingsutil.ts`): `same` when that module, or the one `sameIn` names, exports it with Lua's parameters (a test keeps this in step with the exports both ways), `ported` with the TS form the project uses instead, or `missing`. A hole that calls a `ported` or `missing` function by its global name gets an `// API map:` line saying how to write it, or which module a port adds it to; a port that adds it marks it `same`.
- `HANDLE_NOTES` gives an `// API map:` line to engine handle calls whose TS form is not, or not only, the same call: `entity:AddAnimState`, whose `inst.AddAnimState()` leaves archive art to `sprite.setAnimState`, and the `Transform:Set*Faced` facings, which an instance subclass writes in its `setRotation` override.

### Comment out unported functions

```sh
pnpm extract:lua --scaffold components/beard.lua --unported OnRespawn,GetInsulation --unported UpdateBeardInventory
```

`--unported <name>` works with every `--scaffold` form. It comments out the named functions whole, as AGENTS.md asks
for a function the port does not implement: from the doc comment through the closing brace, keeping the code
indentation after `//`. Names are the TS names the scaffold prints: module functions, class methods and the
`export const` of a function scaffold. Repeat the option or separate names with commas. A name the scaffold does not
define fails with the list of names it does. A function that only the commented ones call is then unused; comment
it out too or use it.

### Type-check a scaffold and its drafts

```sh
pnpm extract:lua --scaffold components/spellcaster.lua --state-drafts --typecheck > spellcaster.ts
```

`--typecheck` works with every `--scaffold` form. The scaffold goes to stdout, with the errors of each draft that does
not type-check noted below it:

```ts
// JS draft: this.DropTarget();
// Type error: TS2554 Expected 1 arguments, but got 0.
TODO<void>(184);
```

The report goes to stderr, and the exit code is 1 when the scaffold or a draft has a type error. The check runs in memory, at the path of the package the
port lives in, and writes nothing to the repository ([scaffold-typecheck.mjs](scaffold-typecheck.mjs)). The report has:

- the type errors of the scaffold as printed, and its number of `TODO` holes. Unused locals and parameters are not
  errors here, since a hole does not use them yet;
- each `// JS draft:` that does not type-check in place of the code below it, with its line in the printed scaffold and
  its errors, and the number of holes left once the drafts that do are in. A draft is checked with the correct ones around
  it, so it sees the locals they declare. One that covers either operand of a comparison passes when one of them takes it;
- what the drafts read and the port has to declare, which is not an error: imports, components whose type on the entity
  is narrower than their class, and fields and names checked as `any`. A misspelt field is listed there too, so read the
  list; a misspelt method of an entity or a component is an error.

A draft that type-checks may still differ from the Lua in timing, order or units. The largest component, `combat.lua`,
takes about 25 seconds, most files a few.

### A whole component

```sh
pnpm extract:lua --scaffold components/cooker.lua
```

A `components/` file without `#<selector>` prints one TS module for the whole component. It reads only the Lua source; no snapshot or `--prefab` is involved.

- Each `Class(...)` becomes a class, and the one the file `return`s is exported. A `return Class(...)` without a local name takes the file name in PascalCase (`birdspawner.lua` → `Birdspawner`). `Class(Base, fn)` and the property setter table of `Class(fn, nil, { prop = onprop })` are noted in the class doc comment. Lua runs a setter after each assignment of its property, so port it as a setter or derived memo.
- The constructor's parameters follow the implicit `self`. `function X:M` and `function X.M(self, ...)` / `X.M = function(self, ...)` become methods. A dot function without a leading `self` becomes `static`. `X.A = X.B` becomes a method that forwards to `B`, and `X.A = localfn` one that calls `localfn(this, ...)`.
- A constructor's own `function self:M`, `self.M = function` and `local function` statements (world managers define most of their behaviour this way) become methods, the local ones `private`. So do `local X = function`, and a function guarded as `X = cond and function ... end` or `... end or nil` (master-only handlers under `_ismastersim`), whose doc comment names the guard. They keep all their Lua parameters, because they close over the constructor's `self` and locals. The constructor body keeps a comment where each one was.
- Lua keeps the last definition of a name. An earlier method of the same name, and a constructor local function that shares a method's name, get the `_L<line>C<column>` suffix.
- The file's local and global functions become module functions. Other top-level statements, such as requires, constants, tables and loops, are listed at the top as Lua to port by hand, and assignments to other class fields are listed in the class doc comment.
- Bodies are filled as in the function scaffold: numbered `TODO` holes under their Lua source, with the JS drafts,
  branches and loops of the single-function scaffolds (`<file>.lua#<name>`, below). Parameters have placeholder type parameters, and a function that
  returns a value returns `unknown`. The drafts write the Lua `self` as `this` in the constructor and in instance
  methods, including the constructor's own functions. A function with a parameter named `self`, such as a module
  function `local function onvalue(self, value)`, keeps `self`, and so does a `local self = inst.components.burnable`
  from its declaration on; a static method has no `self`, so a draft that uses
  it is left out.
- In a class without a base or property setters, simple constructor assignments to `self` fields become JavaScript
  assignments in Lua source order. Assigning `nil` sets the field to `undefined`. Empty tables and entity calls such as
  `AddTag` and `ListenForEvent` get JS drafts beside their TODOs so the port can choose the collection and wire the entity.
  Entity calls are drafted in their lua-api-map form (see [Shared API types](#shared-api-types)).

The output type-checks for every file under `components/` that defines a `Class`. A file without one, such as a utility module, is rejected.

### A whole prefab file

```sh
pnpm extract:lua --scaffold prefabs/healingsalve.lua
```

A `prefabs/` file without `#<selector>` prints one TS module for the whole file. Like the component scaffold it reads only the Lua source, so it works for every prefab, with or without a profile; a prefab with a profile can still use `--prefab <id> --scaffold <name>` for one function typed from its recordings and marked with the branches no scenario ran.

- Every `local function`, at any depth, becomes an exported module function with its Lua name, which is how the prefab rules want callbacks ported. Its names match the profile scaffold's: a nested function that shares a top-level name gets the `_L<line>C<column>` suffix.
- A function declared inside another (a factory's `fn`, `master_postinit` or `onburnt`) leaves a note where it was, also inside an `if`. It closes over the enclosing function's locals, such as a factory's `name` or `data`: pass them as parameters, or keep a closure where the Lua relies on one. The same holds inside a loop body, where the function may also close over the loop's variables.
- Module-level functions written as `function f`, `f = function`, `local f = function` and table members (`fns.M = function`, `function fns:M`, which some prefabs use to stay under Lua's upvalue limit) become module functions too; a table member is named `fns_M`, and `:` adds its `self` parameter. A function guarded as `cond and function ... end or nil` names the guard in its doc comment.
- Every other top-level statement (requires, `assets` and `prefabs` lists, constants, tables, loops and the final `return Prefab(...)`) is listed at the top as Lua to port by hand.
- Bodies are filled as in the function scaffold: numbered `TODO` holes under their Lua source, with the JS drafts and `// Units:` hints. Parameters have placeholder type parameters (`InstTypeUnknown`), and a function returns the [type of its returns](#return-types).

The output type-checks, under `strict`, `noUnusedLocals` and `noUnusedParameters`, for every file under `prefabs/`.

### A whole brain

```sh
pnpm extract:lua --scaffold brains/monkeybrain.lua --state-drafts
```

A `brains/` file without `#<selector>` prints one TS module for the whole brain, the layout of a port in
`packages/brains/src`. A brain file is a `Class` with local functions and methods, so it is written as
[a whole component](#a-whole-component) is, with these differences:

- `Class(Brain, ctor)` becomes `class X extends Brain<XInst>`, and `export type XInst = BrainInst;` before it is where
  the port adds the members of the entity the brain reads. The constructor takes `inst: XInst` and opens with
  `super(inst)`, which replaces `Brain._ctor(self, inst)`.
- A method that brain.ts declares as a `protected` hook (`OnStart`, `OnStop`, `OnInitializationComplete`, `DoUpdate`)
  is `protected override`. Other methods stay public.
- The local functions are exported: `OnStart`'s behaviour tree is one hole until it is ported, and it calls most of them.
- The note of each `require "behaviours/<name>"` or `require("brains/<name>")` names the TS module to import from, or says
  that `packages/<folder>/src/<name>.ts` does not exist yet.

A file without a `Class`, such as `braincommon.lua` or `beecommon.lua`, is rejected: scaffold its functions one at a time
with `#<name>`. The output type-checks, under `strict`, `noUnusedLocals` and `noUnusedParameters`, for every other file
under `brains/`.

### Scaffold kinds

`scaffolds.mjs` lists the generators `--scaffold` chooses from. `FILE_SCAFFOLDS` has one entry per whole-file kind
(prefab, component, stategraph and brain), each with the `matches` test of its folder and the `emit` of its module.
`SELECTOR_SCAFFOLDS` picks the generator for `<file>.lua#<selector>`: an SG `State:<name>`, another SG function, or a
function or method of any other source. A new whole-file kind is one more entry there. A `.lua` value that no entry
covers is an error. Only a value without `.lua` is taken as the name of a pighead function.

## Stategraph and brain declarations

Set `declarations: true` on a representative scenario in a prefab profile. Generation writes the declarations to
`tools/profile/snapshots/<prefab>.json`. `--declarations` prints that part of the checked-in snapshot. Each recorded `SetBrain`
also identifies the Lua module returned by `require` when the class came from a `brains/` module.

```sh
pnpm extract:lua --prefab stagehand
pnpm extract:lua --prefab stagehand --declarations
pnpm extract:lua --prefab stagehand --check
```

The original Lua stategraph constructors build the graph, including states added by `CommonStates`. The output gives
the initial state, tags, lifecycle callbacks, events, action destinations and timelines for each opted-in scenario.
Timeline entries carry seconds and, when aligned to `FRAMES`, an integer frame. Callback locations point to the file
that defines them, including shared helpers. No stategraph instance or entity callback runs in this mode.

Brain declarations come from the recorded module and its literal `brains/` and `behaviours/` dependencies. Each
`BT(inst, root)` in `OnStart` supplies a tree expression with the original argument and child order. The scanner
expands unique local bindings and retains other computed arguments as source expressions. Loading a dependency or
listing a node adds no execution coverage. The prefab coverage reported by `--unexecuted` keeps its current scope.

For SG callbacks, brain methods, behaviour methods, component methods (`components/`, such as `LocoMotor:OnUpdate`)
EntityScript methods (`entityscript.lua` and `entityreplica.lua`, such as `EntityScript:AddComponent`) and the global
helpers of `physics.lua`, `standardcomponents.lua`, `componentutil.lua`, `worldtiledefs.lua` and `worldsettingsutil.lua` (such as `LaunchAt`), use
`<relative Lua file>#<Lua name>` or
`<relative Lua file>#@<line>:<column>`. The source position selector also covers anonymous timeline callbacks and
shared callbacks listed in the JSON. Lines in the snapshot are one-based and columns are zero-based. Pass the listed
column plus one to the selector. If several callbacks share a Lua line, the snapshot reports the candidate columns.
These scaffolds infer arity and the implicit `self` argument of a Lua method, with
`unknown` parameter types for the TS port to fill in.
They translate `if … then` / `elseif … then` / `else` / `end` to JavaScript branches with braces, and translate
`not`, `and` and `or` in conditions to `!`, `&&` and `||`. Unresolved truth tests use `TODO<boolean>` for the
Lua truth value, where zero and empty strings are true. A bare `nil` condition becomes `false`, a `return nil`
becomes `return undefined`, and `== nil` / `~= nil` become `=== undefined` / `!== undefined` with a TODO for
the value being compared.
Simple references, equality comparisons and calls get a `// JS draft` showing the syntax and arguments, including
`undefined` for a `nil` argument. Calls of the EntityScript methods in `ENTITY_METHODS` on an entity receiver (a name such as
`inst` or `target` other than `self` and `TheWorld`, or an `.inst` field) use the TS form of the map. A name known to
hold no entity is not a receiver: a local every assigned value of which is `TheWorld`, a literal, a table, a function,
arithmetic or a Vector3, and a parameter that a registration in `CALLBACK_VALUE_PARAMETERS` passes a value
(`WatchWorldState`'s `value`, `SetOnWorkCallback`'s `workleft`); `local ground = TheWorld` keeps
`ground.HasTag("cave")`. Entity forms:
`inst:AddTag("x")` drafts `inst.addTag("x")`, `inst:Remove()` drafts `inst.remove()`, and `HasTags` / `HasOneOfTags`
and their aliases take the tags as one array. Calls of the StateGraphInstance methods in `SG_METHODS` on an `.sg`
field use the TS `StateGraphInstance` names: `inst.sg:GoToState("idle")` drafts `inst.sg.goToState("idle")`,
`inst.sg:HasStateTag("busy")` drafts `inst.sg.hasStateTag("busy")`, and `inst.sg:GetTimeInState()` drafts
`inst.sg.GetTimeInState()`. Other methods, such as `inst.entity:AddTag` or `inst.sg:ClearBufferedEvents`, keep their Lua
names. Use the
original Lua and the project API to fill each TODO, including the receiver, implicit `self`, and any unit conversions.

The drafts come in two parts. `scaffold-js-syntax.mjs` translates Lua syntax alone: operators, literals,
concatenation, `and` / `or`, names, fields and indices, conditions, loops and statements. `scaffold-js-api.mjs`
maps the APIs: EntityScript and StateGraphInstance methods, `math`, `assert`, Vector3 and `Transform` positions,
`SpawnPrefab` at an entity, optional component fields, and which names hold entities or vectors. The syntax drafter
reaches the APIs only through the hooks of the `api` object it is created with (`DST_API`), and `scaffold-js-draft.mjs`
joins the two for the scaffolds. A new Lua or DST call form goes in `scaffold-js-api.mjs`; a new piece of Lua syntax
goes in `scaffold-js-syntax.mjs`.

Drafts also cover these forms:

| Lua | JS draft |
| --- | --- |
| `local x = value` | `let x = value;` |
| `"edible_"..foodtype` | `` `edible_${foodtype}` `` |
| `assert(cond, msg)` (`msg` defaults to `'assertion failed!'`) | `if (!cond) { throw new Error(msg); }` |
| `inst:DoPeriodicTask(t, healowner, nil, owner)` | `inst.DoPeriodicTask(t, inst => healowner(inst, owner))` |
| `owner:DoTaskInTime(0, onhit, inst)` | `owner.DoTaskInTime(0, entity => onhit(entity, inst))` (the parameter avoids the names passed on) |
| `inst:DoTaskInTime(0, inst.ListenForEvent, "ping", onping)`, `inst:DoTaskInTime(0, inst.Remove)` | `inst.DoTaskInTime(0, inst => inst.ListenForEvent("ping", onping))`, `inst.DoTaskInTime(0, inst => inst.remove())` (an EntityScript method by reference is a method of the task's inst) |
| `inst.components.explosive:OnBurnt()`, `inst.SoundEmitter:KillSound("hiss")` | `inst.components.explosive!.OnBurnt()`, `inst.SoundEmitter!.KillSound("hiss")` (the TS fields are optional; compared with nil they keep the plain form) |
| `SpawnPrefab("explode_small").Transform:SetPosition(inst.Transform:GetWorldPosition())` | `SpawnPrefab("explode_small", inst.getPosition())` |
| `Vector3(x, y, z)`, `Vector3(inst.Transform:GetWorldPosition())`, `inst:GetPosition()` | `new Vector3(x, y, z)`, `inst.getPosition()`, `inst.getPosition()` |
| `pos - pos0`, `pos0 + d`, `diff * s`, `v / s`, `-v`, `a == b` between Vector3 values | `pos.clone().sub(pos0)`, `pos0.clone().add(d)`, `diff.clone().multiplyScalar(s)`, `v.clone().divideScalar(s)`, `v.clone().negate()`, `a.equals(b)` (a local is a vector when every value assigned to it is; a new vector is not copied again) |
| `x.AnimState:OverrideSymbol(s, build, src)`, `x.AnimState:OverrideItemSkinSymbol(s, skin, src, inst.GUID, build)` (`--state-drafts`) | `x.AnimState.OverrideSymbol(s, build, src)`, `x.AnimState.OverrideItemSkinSymbol(s, skin, src, String(inst.entityId), build)`: arguments go by their Lua names, also one of unknown type, which the port declares; a nil or another number of arguments keeps the hole |
| `v:LengthSq()`, `v:Length()`, `v:Dot(w)`, `v:DistSq(w)`, `v:Dist(w)`, `v:Cross(w)`, `v:GetNormalized()` | `v.lengthSq()`, `v.length()`, `v.dot(w)`, `v.distanceToSquared(w)`, `v.distanceTo(w)`, `v.clone().cross(w)`, `v.clone().normalize()` (`Normalize`, `Get` and `GetNormalizedAndLength` get no draft) |
| `inst.Transform:SetPosition(v:Get())`, `SetPosition(other.Transform:GetWorldPosition())`, `SetPosition(x, y, z)` | `inst.copyPosition(v)`, `inst.copyPosition(other.getPosition())`, `inst.setPosition(x, y, z)` |
| `math.sqrt(x)`, `math.atan(y, x)`, `math.pi`, `math.huge` | `Math.sqrt(x)` (also `abs`, `floor`, `ceil`, `sin`, `cos`, `tan`, `asin`, `acos`, `exp`, one-argument `log`, `pow`), `Math.atan2(y, x)`, `Math.PI`, `Infinity` |
| `math.random()`, `math.random(n)`, `math.random(0, n)`, `names[math.random(#names)]` | `Math.random()`, `Math.floor(Math.random() * n) + 1`, `Math.floor(Math.random() * (n + 1))`, `names[Math.floor(Math.random() * names.length)]`; a port whose world or entity has a `random` calls that one |
| `inst:IsValid()` | `inst.isValid()` |
| `cond and value or default` | `(cond ? value : default)` |
| `value or default` | `(value ?? default)` |
| `a or b` after a value that is only a boolean or nil (`x:HasTag(t)`, `x:IsValid()`, `sg:HasStateTag(t)`, `c and x:HasTag(t)`) | `(a \|\| b)` |
| `t[1]` | `t[1 /* Lua 1-based */]`: a TS array needs `index - 1`, a table keyed by numbers keeps it |
| `and` / `or` between booleans (comparisons, `not`, methods marked `returnsBoolean`) | `&&` / `\|\|` |
| `<`, `>`, `<=`, `>=`, `not x`, `-x` | the same operators, `!x` |

A comparison keeps its operator and literals as code, with a hole for each computed operand: `self.condition <= 0`
gives `TODO<number>(101) <= 0` and `a == b` gives `TODO<unknown>(n) === TODO<unknown>(n)`. The draft covers the whole
comparison, or only the operand that has one. Comparisons of vectors stay one hole, since they draft as `a.equals(b)`.
An operand of `==` or `~=` that is a parameter or loop variable is in scope, so it is code as well:
`attacker == nil` gives `attacker === undefined`. A Lua `local` hides such a name when only its hole declares it.

A component tested for nil, `owner.components.sanity ~= nil` or just `owner.components.sanity`, is written by what is
known of it:

- `owner.components.sanity !== undefined`, without a hole, when the type of `owner` declares the component:
  `PrefabComponents` (with the `ActionComponents` it extends) for a `PrefabInstance`, `ItemComponents` for an
  `ItemEntity`, and the components of the class or interface for a prefab callback's `inst`.
- `TODO<Projectile | undefined>(n) !== undefined`, with the import of the class, when that type does not declare the
  component or the entity has no known type, as `self.inst` in a component. The port then declares the component in the
  entity's type.
- `TODO<unknown>(n) !== undefined` when no TS class has the component's name.

Another value compared with nil that the type table knows to be an entity has that type in its hole: `self.mount ~= nil`
gives `TODO<PrefabInstance | undefined>(n) !== undefined`, and `PrefabInstance | null` where TS empties the field with
`null`. A value of any other type stays `TODO<unknown>(n)`.

A field of such a component is read as its class declares it, in a condition, a local, a number or an argument:
`item.components.equippable!.equipslot === 'head'`.

- A signal is its value, `inst.components.workable!.workleft.value <= 0`.
- A field that TS empties with `null` is compared with it, `inventoryitem.owner !== null`.
- Where the entity's type has a `Pick` of the class, only the picked members are code, also in a call and an assignment.
  `PrefabComponents` in `prefabInstance.ts` is the place to add one: `ActionComponents['fueled'] & Pick<Fueled, 'rate'>`.
  A method that takes a child of one prefab, `childspawner.GoHome`, is declared there with `child: never` and keeps its
  hole, as do callbacks.
- A length, a private field and one without a declared type keep their hole.

`inst.sg ~= nil` is `inst.sg !== undefined` for a `PrefabInstance` or a type that extends it.

A module-level string such as `local PIG_TOKEN_PREFAB = "pig_token"`, never assigned again, is declared as
`const PIG_TOKEN_PREFAB: string = "pig_token";` when a function of a whole-file scaffold uses it in code. A
number may be a DST length, so it is declared (`const MAX_RECENT_HONEY: number = 4;`) only when every use of it in the file
says that it is none ([module-constants.mjs](module-constants.mjs)): compared with `#list` or `GetTime()`, a bound of a `for`,
an index, or an argument such as the seconds of `DoTaskInTime`. Sums, `math.random` and products with a plain number are
followed outwards. With any other use, or a name such as `MAX_RADIUS`, it stays with the Lua to port by hand.

Every local is declared, so that the code after it can name it, and `--state-drafts` changes nothing in that. What is not
known of the value is a hole of the type that the value or the uses of the name tell, and `unknown` without one:

- A literal is code: `let found: boolean = false;`, `let name: string = "pig";`. One without a value is `let late: T | undefined;`.
- A value that can only be true or false (`not`, a comparison, a boolean call, or `and`/`or` of these) is written as an `if`
  condition is: `let isplant = inst.hasTag("plant") && !(TODO<boolean>(5));`. Then `if isplant` is `if (isplant)`.
- A component is `TODO<Combat | undefined>(5)`, also in `x ~= nil and x.components.combat or nil`. A local that starts as nil
  and is only assigned that component later is `let combat: Combat | undefined;`. The state notes and drafts after the
  branch know it as the component too, or as an entity, unless another assignment gives it something else.
- Any other value has the type that the type table gives it, with its import ([local-types.mjs](local-types.mjs)):
  `TODO<EntityTask | undefined>(5)`, `TODO<{ weight: number }>(5)`. Without one its form may tell: the class of
  `inst:AddComponent("hull")`, the default of `data.bank or "hammer"`, the coordinate `v.x`, the function of the packages
  that is called (`ReturnType<typeof WhileNode>`), or the keys that an empty table gets (`Map<PrefabInstance, unknown>`).
  What the engine's methods give is listed in [engine-results.mjs](../lua-types/engine-results.mjs).
- Several names take a tuple: `let [, extra] = TODO<[unknown, number]>(5);`.
- A DST length is a hole beside its `// Units:` note, and its uses keep theirs.
- A name that an outer block or a parameter already has gets another, `_name`, in the code and in the drafts.

An assignment to such a local is code too (`late = TODO<T>(9);`), as TS has to see what it may hold.

A local that reads something known is code, and its type reaches the conditions after it:
`local skin_build = inst:GetSkinBuild()` is `let skin_build = inst.GetSkinBuild?.();`, so `skin_build ~= nil` is
`skin_build !== undefined`. In a prefab scaffold a `return` of such a read is code as well. The reads are:

- the EntityScript methods without arguments that [state-api.mjs](state-api.mjs) registers as a `read` with a draft and
  a value type (`GetSkinBuild`, `GetSkinName`, `IsAsleep`, `IsInLimbo`, `GetCurrentPlatform`). One with a unit keeps its
  hole, and one whose `tsOwner` is `ItemEntity` needs an entity that is an item;
- the boolean queries, the components and the fields that conditions read as code.

An anonymous function that a statement assigns, returns or passes to the call it makes is scaffolded in place as an
arrow constant, with a hole or draft for each of its statements. `...` stands for its statements in the outer Lua comment:

```ts
// Lua 157-163: inst.onitembuild = function(owner, data)
//   ...
//   end
const onitembuild = <OwnerTypeUnknown, DataTypeUnknown>(owner: OwnerTypeUnknown, data: DataTypeUnknown): void => {
  // holes and drafts of Lua 160-162
};
void [onitembuild];
TODO<void>(157);
```

The constant has the name of the field or local, or `callback_L<line>C<column>` for an argument. It closes over the names
around it, and the remaining hole is the assignment or registration. A function inside a table or a nested call, such as
the nodes of a behaviour tree, stays in the Lua of its statement.

`x = SpawnPrefab(id)`, with a local or an entity field for `x`, is code that calls the global
`SpawnPrefab` ([spawn-prefab.mjs](spawn-prefab.mjs)): `inst._light = SpawnPrefab("yellowamuletlight", owner.getPosition());`.

- TS spawns at a position, which Lua sets later. It is read from the first `Transform:SetPosition` or `entity:SetParent`
  of `x` after the spawn, when that is the position of an entity or a vector known at the spawn. Any other is
  `TODO<Vector3>(n)`. A `SetPosition` in the same block that only repeats it becomes a comment.
- The interface of a prefab without a TS class declares the field, `_light?: PrefabInstance`, when the file only ever
  assigns it a spawned prefab or nil and the entity classes have no such member.
- An effect of `world_fx.ts` that the Lua only places is one expression, `SpawnPrefab("explode_small", inst.getPosition());`,
  with the material or the scale it is then given.
- A spawn with a skin keeps its hole.
- `SpawnPrefab("x").Transform:SetPosition(x, y, z)` keeps its chain:
  `SpawnPrefab("x", inst.getPosition())?.setPosition(x, y, z);`. The spawner needs the position too,
  since it registers the entity there. An effect of `world_fx.ts` and
  `SetPosition(e.Transform:GetWorldPosition())` are the spawn at that position. Without an entity to
  spawn at, the chain is the draft `SpawnPrefab("x").setPosition(x, y, z)`.
- `pt:Get()` makes `pt` a `Vector3` where its three values are used: in `SetPosition`, `Teleport` and the methods that take
  a point, in `Vector3(...)` and in `local x, y, z = pt:Get()`. (`Get` of a stack or a modifier list gives one value.)
  `SetPosition(pt:Get())` is then `copyPosition(pt)`, as a draft also when the type of neither side is known.
  A sum is one on a copy, `copyPosition(pos.clone().add(offset))`. State drafts leave out a vector with DST lengths: a
  constant such as `OFFSET`, or one that a number scales.
  In any other call of the default drafts, `pt:Get()` is `pt` for an entity method that takes a point, such as
  `GetDistanceSqToPoint`, and `...pt.toArray()` otherwise.

Positions of known entities are code as well: `let { x, y, z } = inst.getPosition();`, `fx!.setPosition(x, 0, z);` and
`fx!.copyPosition(inst.getPosition());`. Coordinates are in world units, so arithmetic on them keeps its hole: the port
converts the DST lengths that it adds. A local that is written as code stays available to the drafts after it.

`local inst = CreateEntity()` in a whole prefab file is code ([create-entity.mjs](create-entity.mjs)):

- `let inst = CreateEntity(world) as MoonpigInstance;` with the interface of the prefabs that the function makes, or a plain
  `CreateEntity(world)` when they are not known. Conditions, fields, `SetParent` and `return inst` after it are then code.
  The entity has its world from the start, so that `inst.worldServices` is there for whatever `fn` calls.
- `let inst = TODO<PigmanInstance>(n);` and `inst.BindWorld(world);` for a prefab with a TS class and for an item, whose constructor the port calls:
  `CreateEntity()` makes neither. An item of an unknown prefab is a `TODO<ItemEntity>(n)`.
- `let inst = common(false) as MoonpigInstance;` for a local function that makes the entity itself, or calls one that does,
  and `return common(false);` likewise. Literals, known names and functions of the file are written as arguments, the ones
  Lua omits are `undefined`, and any other is a hole. An item of an unknown prefab is `as ItemEntity`.
- The manager gives the entity its world and position after the prefab's fn returns. A spawn inside the fn therefore has
  `TODO<PrefabWorldContext>(n)` for the world the port passes in, and no position from the new entity. A callback
  registered inside the fn runs later and reads both from the entity.

A call of a known entity or its engine parts is code under the TS name that [state-api.mjs](state-api.mjs) maps it to
([entity-calls.mjs](entity-calls.mjs)): `inst.addTag("x");`, `inst.AnimState.SetBank("x");`, `inst.minimap.SetIcon("x.png");`,
`inst.SoundEmitter!.KillSound("x");`. An argument that is not a literal or a known name of the parameter's type is a hole
of that type. These keep a hole for the port to decide:

- `PushAnimation("idle", TODO<boolean>(n))` when the Lua omits `loop`, whose default in the engine is not known;
- `PlaySound(TODO<SoundEventPath>(n))` for an event that `sound.ts` does not have yet;
- `inst.sprite.setFrame(TODO<number>(n))` for `AnimState:SetFrame` of a frame that is not known. A random frame,
  `math.random(inst.AnimState:GetCurrentAnimationNumFrames()) - 1`, is `inst.sprite.setFrameAt(Math.random())`. Elsewhere
  the count drafts as `inst.sprite.numFrames`, which is 0 until the art is drawn: take it from the clip's schema when the
  entity is made;
- the whole statement for a call with lengths, other than those of a collider, or with a callback, for `AnimState` of another parameter than the first, such as
  an equip callback's `owner`, whose art is written through a slot, and for `sg:GoToState` of a prefab with a TS class.

A statement that calls a public function marked `same` in `PUBLIC_FUNCTIONS` ([lua-api-types.mjs](lua-api-types.mjs)) on a
known entity is that call ([public-calls.mjs](public-calls.mjs)), with its import: `MakeInventoryPhysics(inst);`,
`MakeInventoryFloatable(inst, "med", undefined, 0.6);`. The types come from the TS signature. An argument that is not known
is `TODO<number>(n)` or, for a type with a name of its own, `TODO<Parameters<typeof MakeSmallBurnable>[2]>(n)`.

- A length that the TS takes in DST units is written as it is when it is a number. A name or a `TUNING` constant is a
  hole, since the port may have converted it.
- `MakeHauntableLaunch` and `Launch` need an item, whose `inventoryphysics` they use; another entity keeps the whole hole.
- The helpers that add a component read `inst.worldServices`, which an entity has from `CreateEntity(world)`. Where the
  Lua has a name `world` of its own, a note at the top of the scaffold says to call `inst.BindWorld(world)` first.

`inst:ListenForEvent(event, fn, source)` and `RemoveEventCallback` on a known entity are code too
([listen-calls.mjs](listen-calls.mjs)): `inst.ListenForEvent("attacked", OnAttacked);`. `fn` is a function of the file, a
member of a local table such as `fns.OnHit`, or the constant of an inline function. `inst.Remove` is `inst => inst.remove()`.
Any other, such as `inst._onremove`, is `TODO<EntityEventListener>(n)`. A source is an entity, which types a parameter
passed as one, as in `onequip(inst, owner: PrefabInstance)`.

- `animover`, `animqueueover` and the `...dirty` events of net variables have no TS pusher of the same name. They keep the
  whole hole, and the `// API map:` line says what to write ([event-ports.mjs](event-ports.mjs)).
- A source that is `TheWorld` keeps the whole hole: its events go through `TheWorld.ListenForEvent`.
- The `// API map:` line ends with "No TS code pushes it yet." when no source under `packages` or `src` does. The listener
  compiles but waits for the port of the code that pushes the event.
- An entity of more than one prefab type registers as `(inst as PrefabInstance)`, since TS cannot call the overload on a union.

`x.entity:GetParent()` is `x.entityParent`, also in conditions and before a call: `inst.entityParent!.addTag("x");`. Its type
declares no components, so a local or a return of it is `inst.entityParent as PrefabInstance | undefined`. In a state draft
the `x` need not be known: the call says that it is an entity.

A field that holds a function is code as well ([function-fields.mjs](function-fields.mjs)):

- `inst.OnSave = OnSave;` and the other slots that `PrefabInstance` declares without a result, when the slot passes as many
  arguments as the function has parameters.
- `inst._onremove = _onremove;` of a prefab without a TS class, when every assignment to the field in the file is a function
  of the file or nil. The interface declares it, `_onremove?(source: unknown): void;`. A read such as a listener is
  `inst._onremove!`.
- `inst:CanMakeNewHome()` of such a field is `inst.CanMakeNewHome!(inst)`: as a statement, and as a condition or a value when the
  function gives only true, false or nil. Where the Lua scripts only ever call the field as a method, the function's first
  parameter is the entity that holds it, `CanMakeNewHome(inst: TallbirdInstance)`. The state comment says
  `function call EntityScript.CanMakeNewHome() (the function the prefab gives inst)`. A function that another file's prefab
  gives its entity, `nest:StartNesting()`, keeps its hole.
- A field that a ported class or `PrefabInstance` would have to declare, and one that also holds other values, keeps its hole.

`// API map: entityscript.lua reads inst.displaynamefn. No TS code does yet.` marks a field that Lua files outside the prefab
read under a usual name of an entity ([field-ports.mjs](field-ports.mjs)). The assignment compiles but has no effect until
the port of that code.

A receiver that is a choice of entities, `(inst.entity:GetParent() or inst).Transform:GetWorldPosition()`, is
`(inst.entityParent ?? inst).getPosition()`. It is code when both sides are known. `Transform:GetRotation()` of a known
entity is the number `inst.rotation`, also inside arithmetic, and drafts as `.rotation` for another. `DEGREES` and
`RADIANS` are code too, with their import from `packages/behaviours/src/simutil.ts`: `let theta = inst.rotation * DEGREES;`.
`PI` is `Math.PI`, and `PI2` and `TWOPI` are both `PI2` of the same module.

mainfunctions.lua's `GetTime()`, `GetTick()` and `GetTickTime()` are code as well, with their import from
`packages/signals/src/gameTimeScheduler.ts`: `let time = GetTime();`. `TheSim:GetTick()` and `TheSim:GetTickTime()` are the
same functions. Drafts call them too, without an import.

`TheWorld.Map:GetTileAtPoint(x, y, z)` is `TheWorld.Map.GetTileAtPoint(x, y, z)`, with the import of the `TheWorld` of
`packages/prefab/src/TheWorld.ts`. So are the other queries that its `TurfMap` has under the Lua name (`MAP_QUERIES` of
[scaffold-js-api.mjs](scaffold-js-api.mjs)). A lone `pt:Get()` is `pt.x, pt.y, pt.z`. The arguments have to be literals,
the coordinates of a position or numbers in scope; `x + 4`, whose length is in DST units, leaves the call a hole.

`TheWorld.state.isnight` is `TheWorld.state.isnight.value`, as code and in drafts, with the same import. So are the other
variables of worldstate.lua that `TheWorld.state` has as a signal (`WORLD_STATE_SIGNALS` of scaffold-js-api.mjs); one
without a signal, such as `remainingdaysinseason`, keeps its hole and gets a hint that says so.

`TheSim:FindEntities(x, y, z, 4, { "_combat" })` drafts as the call of the global `TheSim` of `packages/prefab/src/TheSim.ts`,
`TheSim.FindEntities(x, y, z, dstUnitsToWorld(4), ["_combat"])`, and `TheSim:CountEntities(...)` alike. The code keeps its hole, as its radius is a length.

`inst:AddComponent("health")` and `inst:RemoveComponent("health")` are calls of `components.ts`
([component-calls.mjs](component-calls.mjs)): `addComponent(inst, 'herdmember', HerdMember, TODO<HerdSpawn>(12));`,
with the imports of both.

- An argument that the TS constructor takes and the Lua does not have, such as a spawn function, is a hole
  of its type, and the `// API map:` line above names the constructor's parameters. One that may be `undefined` is not a
  hole.
- Game time is not a service: the global `scheduler` and `GetTime()` of `packages/signals` are what Lua's globals are,
  and no constructor takes them. Nor are component updates: a component calls `inst.StartUpdatingComponent(self)`, and
  the global tables of `packages/prefab/src/update.ts` visit it.
- World state is not a service either: a component reads `TheWorld.state` itself, and no constructor takes a getter for it.
- A function that makes an entity and returns it takes `world: PrefabWorld` before its Lua parameters when its code or a
  function that it calls reads it, as for the `fx` of an effect, and `common(false)` is then `common(world, false)`. The scaffold
  declares `PrefabWorld`, which requires the services that the code uses, so a world without them is a type error. In any
  other function a service is that of `inst.worldServices`, which `CreateEntity(world)` binds. An entity that such a
  function makes gets the world of the one it knows: `CreateEntity(inst.worldServices)`. A function with a Lua name
  `world`, or that the Lua stores in a field, takes no `world` and keeps the hole.
- `LootDropper` takes the entity only: it spawns its loot with the global `SpawnPrefab`. A `unitsPerMeter`, `unitScale` or
  `worldScale` is `WORLD_SCALE`.
- `Equippable` starts with `'hand'`, as the Lua constructor does; `equipslot = 'body';` follows where the Lua sets it.
- An item is a special case: the constructor of `ItemEntity` adds `perishable`, and `inst.AddFueled()` and
  `inst.AddTemperature()` add components that the item follows.
- `local health = inst:AddComponent("health")` holds the component, so that calls and fields of `health` are code too.
- The TS compiler decides whether the call is written ([construction-check.mjs](construction-check.mjs)): it checks
  `addComponent(...)` with the entity as a port declares it, an `ItemEntity` or a `PrefabInstance` whose `components`
  also declare those that the Lua adds (also through the helpers of `standardcomponents.lua`) as the classes it
  constructs. The class is written as TS infers its type arguments (`WaterSource`, `HomeSeeker`), else with those that
  the entity declares (`Container<InventoryStack, ItemEntity, StorageSlot>` on an item).
- The call stays a hole when the component has no TS class, and when neither form type-checks: a constructor that needs
  more than the entity has (`Armor` or `Stackable` on an entity that is not an item, `FireFX`).

`#list` is `list.length`, and `table.insert(list, x)` is `list.push(x);`, or `list.splice(0, 0, x);` for
`table.insert(list, 1, x)`. An inserted value that is not known is a `TODO<unknown>(n)`.
`table.remove(list)` is `list.pop();` and `table.remove(list, i)` is `list.splice(i - 1, 1);`, followed by `[0]` where the
element is read: `let fx = list.splice(i - 1, 1)[0] as PrefabInstance;`, with the type that the code after it needs. An `i` of 0
removes nothing in Lua and the last element in TS. A name whose length the file takes or that these calls change, and that nothing else says is a string or an object, is an
`unknown[]`: `local items = {}` is `let items: unknown[] = [];`. A field such as `#inst.debris` is one too when the type
table makes every read of it a list and none of it another kind ([list-fields.mjs](list-fields.mjs)): the interface of
the prefab declares `debris?: unknown[];`, and an entity of another type is a `PrefabInstance & { debris?: unknown[] }`.
Where the prefabs of a file use one name for a list and for an entity (`inst.fx` of hats.lua), it is neither. A
component's own `self.list` is a field of its class by the same rules, `self.tags = {"a", "b"}` too, unless the file
gives it a named key:
`declare list: unknown[];`, or `declare list?: unknown[];` when the constructor does not set it or it may be nil. The
`self` of a local function in a component's file is an instance of the class, `function onhealth(self: Health, …)`, so
its lists and methods are code there too. In a file with several classes it is the one that has the function as a property
setter or method or calls it with its own `self`; it is `unknown` when that is none or more than one. Any other
length is a draft. The port replaces `unknown` with the type of the elements. A TS list counts from 0, so `list[#list]` drafts as
`list[list.length - 1]` and `list[#list + 1]` as `list[list.length]`; the port does the same to an index that a loop counts from 1.

An assignment to a field with a property setter, `Class(fn, nil, { list = onlist })`, keeps its hole: Lua runs `onlist` after it.

`self.inst` is the entity that a component is on ([owner-entity.mjs](owner-entity.mjs)): `declare inst: PrefabInstance;`, set
by `constructor(inst: PrefabInstance)`, so what is code for an entity of a prefab is code for `this.inst` too, as in
`this.inst.components.health!.SetMaxHealth(100);`. The port may give it a narrower interface with only the members it uses. It stays
`unknown` when the constructor does not keep its `inst` there or the file sets it again, and in a component that only
the prefabs of a world add, such as `hounded`, whose `inst` is `TheWorld`.

A constant is written as its value ([constant-values.mjs](constant-values.mjs)), below the Lua line with its name:
`inst.components.health.SetMaxHealth(250);` for `TUNING.PIG_HEALTH`, `edible.foodtype = 'VEGGIE';` for `FOODTYPE.VEGGIE` and
`SetWorkAction('CHOP');` for `ACTIONS.CHOP`. The values are those of the `// State: constant` lines.

- `// Constant: a world setting can change TUNING.X; the value is the default.` marks a value that the port may have to read
  from the world instead.
- Numbers come from `TUNING` only. In other tables they are ids and masks, such as tiles and layers, which the project has
  its own of. `EQUIPSLOTS.HANDS`, `BODY` and `HEAD` are the project's `hand`, `body` and `head`; `BEARD` keeps its hole.
- A constant named as a length, or stored under such a name, keeps its hole and `// Units:` note.
- `FRAMES` is `1 / 30`, and `PI` and `TWOPI` use `Math.PI`.

A call of a component's method and an assignment to one of its fields are code when every type the entity may have declares
the component as its TS class ([component-calls.mjs](component-calls.mjs)): `inst.components.workable.SetWorkLeft(3);`,
`inst.components.edible.hungervalue = 12.5;`, with `components.x!` when the entity may lack it. The class gives the types:

- `inst.components.stackable:Get():Remove()` is `inst.components.stackable.Consume();`, which does not spawn the item it
  uses up. `Get(n)` with another count stays `Get(n).remove();`. A local, or the name of the stack itself, can hold the
  item: `let item = inst.components.stackable.Get() as NewthingInstance;`, of the same prefab as the stack.
- An argument that is not known is a hole of its type, `TODO<number>(n)`, or of
  `Parameters<NewthingInstance['components']['workable']['SetWorkAction']>[0]` for a type of the component's own.
- A callback is named when the component passes at least its parameters and takes its result. A callback type written as
  `LuaFn` takes a function of a narrower entity; one written as `(inst: X) => void` takes only the exact type, so most of
  those keep a typed hole.
- A nonzero number for a length or speed (`SetVerticalOffset`, `min_speed`) is a hole, because the port checks its unit.
- `locomotor.walkspeed` and `runspeed` are converted, as `LocoMotor` takes world units: `walkspeed = dstUnitsToWorld(3);`
  for `TUNING.PERD_WALK_SPEED`. A speed with any other name in it, `inst.landspeed`, keeps its hole.
- Private members, signals, getters without a setter and methods with another arity keep the hole of the statement. So do
  components whose entity type names another class, such as `stackable` and `finiteuses` of an item.

`child.entity:SetParent(parent.entity)` of a known child is `child.entityParent = parent;`, with `TODO<PrefabInstance>(n)`
for an unknown parent and `undefined` for nil. `entityParent` ties only the lifetime and the save to the parent. The child
does not move with it until the port attaches its display, as a note at the top of the scaffold says.

The interface of a prefab without a TS class extends `ItemEntity`, with the component types that class declares, when its
construction always adds `inventoryitem` and no `heavyobstaclephysics`; any other extends `PrefabInstance`.

Each parameter whose type is not known has a type parameter of its own, as in `CanResist<AttackerTypeUnknown>(attacker: AttackerTypeUnknown)`:
constrain it or replace it with the real type when porting. [node-types.mjs](node-types.mjs) gives the kind of a node
(number, vector, string, entity, function, a number or vector, list) from the static type table of lua-types
(`fileTypes(...).typeOf`): what the values the code gives it are, else what its uses require, and a callee's parameter
that a caller leaves out or passes nil is optional. The uses that type a name are those of
[lua-types/uses.mjs](../lua-types/uses.mjs), solved with the values of the whole file: values that must be of the same
kind, such as the two sides and the result of `a - b` or a `self` field and what is assigned to it, are typed together,
so `(self.pos - pos):LengthSq()` makes `pos` a `Vector3`. Loop variables get their type in the `Iterable`. The order of
the statements does not matter: after `local n = p:Cross(p)`, a later `p:LengthSq()` still makes `n` a `Vector3`.

- A name that is compared with `<`, passed to `math`, added to a number or multiplied with is a `number`.
- A name that Vector3's own methods are called on, or that is added to a vector, is a `Vector3`.
- A name passed as a tag or used with `..` and a string default is a `string`.
- A name that a method only EntityScript has is called on, such as `HasTag`, or whose `components` are read, is an
  entity: a `PrefabInstance` in every scaffold but that of a stategraph, whose own entity is `Inst`. What the body does
  with it (`reader.components.sanity !== undefined`, `reader.components.sanity!.DoDelta(...)`) is code. A component that
  `PrefabComponents` does not declare but whose class is ported is added to the type where the code reads it, optional:
  `PrefabInstance & { readonly components: { herdmember?: HerdMember } }`, which any `PrefabInstance` fits. The component
  that the file itself defines is not. A port that needs less of it narrows the type. `IsValid`, `IsAsleep`, `PushEvent` and `Remove` are methods of
  other classes too and prove nothing.
- A name that may be a number or a vector is `PosTypeUnknown extends number | Vector3`, and `self.pos - pos` is
  `TODO<PosTypeUnknown>(n)`.
- A name that only one component's methods are called on gets a comment that names the component's Lua file.
- A name the type table gives only true and false is a `boolean`.
- A name that is called, or that only functions are passed as, is a `((...args: never[]) => unknown)`, and `if fn` is
  `if (fn !== undefined)`. Any function can be passed as it, but calling it needs the real signature: replace it when porting.
- `| undefined` is added when the body also tests the name for nil; `if x` is no such test of a boolean. Uses that disagree leave the type open.

`self`, rest parameters and constructor parameters stay `unknown`.

### Return types

A function returns the type the [type table](../lua-types/README.md) gives its first return, from the code of the
file alone ([lua-types/file-types.mjs](../lua-types/file-types.mjs), read by
[return-types.mjs](return-types.mjs)): the scaffold only writes it, and renders each function once. A number, string,
boolean, `Vector3` or list is written as is; an entity is named by the TS type the code gives what is returned, so in
`amulet.lua` `commonfn` returns `AmuletPrefabs`, and `red`, whose `inst` comes from `commonfn(...)`, returns
`AmuletEntity` (`PrefabInstance` where the code names none). A component or brain scaffold does not follow which prefab
it is and always writes `PrefabInstance`: `Rider:GetMount`, which returns `self.mount`, is
`GetMount(): PrefabInstance | undefined`. A single-function scaffold leaves it open. A `return` without a value, and a body that can end without one, add `| undefined`.

Any other function that returns a value, and one that returns several, has a return type of its own name, which its
callers use. Where each of its returns is nil, a literal or a call of another function whose type is open, the type
names theirs:

```ts
export type FindTargetTypeUnknown = unknown;
export type NormalRetargetTypeUnknown = FindTargetTypeUnknown;
// in a caller of FindTarget
let target = TODO<FindTargetTypeUnknown>(12);
```

Replace `unknown` there when porting the function, and the types that depend on it follow. This holds for module
functions, component methods (called as `self:Method()`), anonymous functions and single-function scaffolds. The
signatures of a recorded profile keep the types of the profile.

### Event callback conditions

For example, compare the whole prefab with its recorded callback.

```sh
pnpm extract:lua --scaffold prefabs/monkey.lua --state-drafts
pnpm extract:lua --prefab monkey --scaffold OnTimerDone --state-drafts
```

[lua-bindings.mjs](lua-bindings.mjs) follows the local callback in `inst:ListenForEvent("timerdone", OnTimerDone)` by
lexical binding: it says which variable each name reads, which functions are only ever registered as listeners, and
which names hold one value (`b = a`, `a - b`, `x or 0`), whose open type parameters a scaffold shares. It says who is
who, never what type: kinds come from the type table (node-types.mjs), which also rules out a listener whose first
parameter the code uses as a number or string. The callback receives the event source first, as a regular parameter: the receiver, or the explicit third
argument of `ListenForEvent`. For example, `inst:ListenForEvent("attacked", OnAttacked)` in the monkey factory gives
`OnAttacked(inst: MonkeyInstance, data: EventData<'attacked'>)`.

[Entity flow](entity-flow.mjs) finds the class of `inst` by following entities from `Prefab("pigman", normal)` through
the file. `SuggestTreeTarget` in `pigman.lua` is registered inside `SetNormalPig(inst)`, whose own callers all pass the
`inst` of `normal`, so it gets `inst: PigmanInstance`. It follows:

- direct calls `SetNormalPig(inst)`, and `local inst = common(false)` back into the entity `common` creates
- `ListenForEvent`, `DoTaskInTime`, `DoPeriodicTask`, their static forms and `WatchWorldState`
- `inst.OnSave = fn` and `inst.OnLoad = fn`
- `inst.components.werebeast:SetOnNormalFn(fn)` and `inst.components.inspectable.descriptionfn = fn`, when the
  component's Lua only ever calls the stored function with `self.inst` first
  ([component callbacks](component-callbacks.mjs), which needs the Lua root)

Every caller has to be understood; otherwise the parameter keeps `PrefabInstance`. A function that several prefabs share
takes the union of their types: `OnItemGet(inst: PigmanInstance | PigguardInstance)`. A union of more than three gets a
name, such as `SpiderPrefabs`, and one of more than ten stays `PrefabInstance`.

A prefab without a TS class gets an interface at the top of the scaffold, only when a function takes it:

```ts
interface MoonpigInstance extends PrefabInstance {
  readonly components: PrefabInstance['components'] & {
    // bloomer: no TS class of that name.
    health: Health;
  };
}
```

[Prefab construction](prefab-construction.mjs) finds the components by running the factory abstractly, as the server
does in survival, with the constant arguments of its calls. `common(true)` does not enter `if not moonbeast`, so a
moonpig has no `trader`, and `OnItemGet`, registered there, does not take one. A component is optional when only some
paths add it, or when a callback in the file adds or removes it. Global helpers such as `MakeHauntablePanic` are
followed with the Lua root; components that other files add to the entity are not listed.

Replace the interface with the class when porting the prefab. It is not exported, so leaving it next to an exported
class of the same name is a type error.

A nested listener lifted to module scope can use its first parameter for a captured reference to the source. This
requires a single unchanged lexical binding. A shadowed name or two instances of the same class do not prove identity.

The solver gives the second parameter the same `EventData<'timerdone'>` type used by the recorder. The profile
form checks its generated signature, including overrides such as `EntityEventData['attacked']`.
[Event types](event-types.mjs) reads [EntityEventData](../../packages/componets/src/entityEvents.ts) and
module augmentations in the component, prefab and stategraph packages. Both forms can write `if (!data)` and
`if (data.name === 'forcenightmare')` directly. The surrounding Lua comments stay in place.

The extractor reads inline records, named interfaces and type aliases, including relative imports such as
`import('./areaaware').AreaData`. It follows nested fields and recognizes primitive literals and unions of
one primitive kind, such as the equipment slots. Each optional record needs a guard before reading its fields.
For example, `data and data.type` on `changearea` becomes `data && data.type !== undefined`.
Listeners registered for several events and unions of records expose only fields of matching kinds shared by
all alternatives at each level. Boolean conditions preserve `false`, and number and string conditions test for absence so that Lua's
`0` and `""` remain truthy. A dynamic name, reassignment or other uses of a source-only
callback leave its payload to ordinary inference. Unknown fields keep their holes.

A field of type `ItemEntity`, such as `data.item` of `itemget`, can be tested, queried and compared by `prefab`.

Conditions also call what the type of an entity declares:

- `inst.components.health:IsDead()` is `inst.components.health.IsDead()`, when every prefab `inst` may be has the
  component in its class or interface, and the ported method returns `boolean` and takes the arguments. An optional
  component gets `!`, as Lua calls it without a test.
- `inst.sg:HasStateTag("busy")` is `inst.sg!.hasStateTag("busy")`.

### Prefab save and load callbacks

```sh
pnpm extract:lua --scaffold prefabs/monkey.lua --state-drafts
pnpm extract:lua --prefab monkey --scaffold OnSave --state-drafts
```

[Prefab callbacks](prefab-callbacks.mjs) follows the function assigned to `inst.OnSave` or `inst.OnLoad`
on a local `CreateEntity()` result. A function called `OnSave` alone provides no evidence. The first parameter
is the receiving entity, and the second is [EntityPersistData](../../packages/prefab/src/saveRecord.ts).
For example, `Prefab("monkey", fn, ...)` returns the entity that registers both callbacks, giving
`OnSave(inst: MonkeyInstance, data: EntityPersistData)`.

A concrete type requires a unique literal prefab ID and a matching exported subclass of `PrefabInstance`
or `ItemEntity` in the corresponding TS module. The match ignores case and underscores and accepts the ID
with an optional `Instance` or `Entity` suffix. A child entity, shared factory or missing class keeps the base
type. Whole-file output imports the class for use in a separate scaffold file. Omit that import when moving a
callback into the module that defines the class. A profile uses its recorded signature and can register the
same contract with `persistRegistrations('MonkeyInstance')`.

Save fields use the same schema rules as event data. For example, `data.workable and data.workable.workleft > 0`
can read the nested value after testing its parent. In `OnSave`, a writable `flag?: boolean` or `flag?: true` accepts
`data.flag = true` and `data.flag = nil`. The latter deletes the property. For example,
`data.is_ghost = inst:HasTag("playerghost") or nil` writes true when the tag is present and deletes the field
otherwise. A required property whose type includes `undefined` does not permit deletion. Unresolved queries,
undeclared fields, generic types and mixed primitive unions keep their TODOs.

### Expressions in scaffold bodies

With those types, a hole covers only what is unknown:

- The boolean queries (`HasTag`, `HasTags`, `HasOneOfTags`, `IsValid`, `IsAsleep`) are code when their arguments are literals or typed
  names: `attacker.hasTag(v)`, with `attacker!` where no earlier test proves it non-nil. Calls that change the entity,
  such as `AddTag`, keep their TODO, since the port decides who owns that state.
- Arithmetic on a number or vector is code: `damage = damage * TODO<number>(157);` and
  `TODO<Vector3>(312).clone().sub(pos)`, on a copy since Lua returns a new vector. This covers comparisons, loop bounds,
  assignments to a name of known kind, `return`, and a `local` of known kind, which becomes a `let` that later
  statements can use. `%` and `^` stay holes.
- In a component class, `self:Method(...)` calls the scaffolded method: `this.SetCondition(TODO<number>(159) - damage);`.
  A call with more or fewer arguments than the method has parameters stays a hole.
- A statement with a `// Units:` note keeps its TODO, since its lengths need converting. A converted speed has no note.

The value forms assume the Lua idioms: `(cond ? value : default)` differs when `value` is nil or false (a boolean
`value` drafts `(cond && value) || default`), and `(value ?? default)` differs when `value` is false. Lua truthiness
also differs: 0 and `""` are true. A Lua name that is a JS reserved word (`local new`) is drafted with a `_` prefix.

A loop over the global `pairs(table)` with one or two variables gets a destructuring `for … of` and scaffolds
its body statement by statement. The iterable TODO is where the port chooses `Object.entries` for a plain object
with string keys or a map's `entries()` for typed keys. Check how reads and writes during iteration should work
for the chosen collection. The object form in the draft is a starting point.

Every other loop is scaffolded statement by statement as well, whether or not its table or bounds have a known type:

| Lua | Scaffold |
| --- | --- |
| `for i, v in ipairs(t)`, `i` unused in the body | `for (let v of TODO<Iterable<unknown>>(n))` |
| `for i, v in ipairs(t)`, `i` used | `for (let [i, v] of TODO<Iterable<[number, unknown]>>(n))`; `i` counts from 1, so an index into a TS array needs `i - 1` |
| any other iterator | `for (let [a, b] of TODO<Iterable<[unknown, unknown]>>(n))` |
| `for i = 1, 3` / `for i = a, b, -1` | `for (let i = 1; i <= 3; i++)` / `for (let i = TODO, last = TODO; i >= last; i--)`: literal bounds are written out and a computed end is evaluated once, as in Lua |
| `while c do`, `repeat … until c`, `do … end` | `while (c)`, `do { … } while (!(c))`, `{ … }` |

`ipairs` stops at the first nil, which a TS array with holes does not. A numeric loop whose body assigns its own loop
variable counts with a separate `counter`, since that assignment does not change Lua's iteration.

```sh
pnpm extract:lua --scaffold 'stategraphs/SGstagehand.lua#idle.onenter'
pnpm extract:lua --scaffold 'stategraphs/SGstagehand.lua#@158'
pnpm extract:lua --scaffold 'brains/stagehandbrain.lua#StagehandBrain:OnStart'
pnpm extract:lua --scaffold 'behaviours/wander.lua#Wander:Visit'
pnpm extract:lua --scaffold 'widgets/redux/craftingmenu_widget.lua#CraftingMenuWidget:MakeFrame' --state-drafts
pnpm extract:lua --scaffold 'screens/redux/wardrobepopupgridloadout.lua#GridWardrobePopupScreen:Close' --state-drafts
pnpm extract:lua --scaffold 'components/locomotor.lua#LocoMotor:OnUpdate'
pnpm extract:lua --scaffold 'components/crittertraits.lua#CritterTraits:DecayTraits'
pnpm extract:lua --scaffold 'entityscript.lua#EntityScript:AddComponent'
```

### A whole State table

In an SG file, `State:<name>` (or `State:@<line>` for a table whose name is not a literal, or one of several with the
same name) scaffolds a `State{ ... }` table as one `State<Inst, StateName>({ ... })` in the form of the ports under
`packages/stategraphs/src`, importing from `./stategraph`. `state-scaffold.mjs` writes it:

```sh
pnpm extract:lua --scaffold 'stategraphs/SGbee.lua#State:premoving'
pnpm extract:lua --prefab bee --scaffold 'stategraphs/SGbee.lua#State:premoving'
```

- Fields keep their Lua order. `name` and literal `tags` are written out; `onenter`, `onexit`, `onupdate` and
  `ontimeout` become arrows over `inst` followed by the Lua parameters StateDefinition passes (`data`, `nextState`,
  `dt`), with bodies scaffolded as in the function scaffold.
- Callbacks receive the entity as `inst`. They call its components directly (`inst.components.combat!.StartAttack();`)
  and access the active state graph through `inst.sg`.
- The graph's own calls are code too (`graph-calls.mjs`): `GoToState`, `AddStateTag`, `RemoveStateTag`, `SetTimeout`
  and `PushEvent`, the queries `HasStateTag`, `HasAnyStateTag`, `HasState` and `InNewState`, and a write to a field of
  `statemem` or `mem`. An argument or value the scaffold cannot write is a hole in the code. `goToState` takes a literal
  name only: another one is a `TODO<StateName>`. `statemem` holds `unknown`, so a condition on one of its fields stays a
  draft, and a number saved there is still in DST units, as a local is.
- Entity calls that states make most are code in every scaffold with a known entity: `PerformBufferedAction` and
  `ClearBufferedAction`, also in a condition, `GetBufferedAction` (a read of `bufferedaction`, then of locomotor's),
  `AnimDone` and `IsCurrentAnimation` of the scaffold's own entity, `Show` and `Hide`, a write to `persists`, and
  `PushEvent` with a literal name. Data that `EntityEventData` types is a `TODO<EventData<"name">>`. `SetMotorVel` is
  code when its speeds are calculations of numbers, constants and `math.random`, converted with `dstUnitsToWorld`.
  `SetMotorVelOverride` and `ClearMotorVelOverride` have no TS form, which an `// API map:` note says.
- `timeline` entries: `TimeEvent` and `FrameEvent` (`n * FRAMES`) with an inline function become `TimeEvent(time, inst
  => { … })`; a time made of anything but numbers and `FRAMES` is a `TODO<number>`. `events` entries:
  `EventHandler("name", function …)` becomes `EventHandler('name', (inst, data) => { … })`.
- A callback passed by name (`TimeEvent(2*FRAMES, PlayFootstep)`, `onenter = onenterfrozen`) keeps the time or event
  name and becomes an arrow over `inst` whose TODO drafts the call with the entity (`PlayFootstep(inst)`): the Lua
  function takes `inst`. Scaffold that function with its own selector.
- In a State scaffold, a `CommonHandlers.X(...)` entry is a typed TODO with the call drafted and the selector of its builder
  (`stategraphs/commonstates.lua#CommonHandlers.X`, below). `SoundTimeEvent` and `SoundFrameEvent` become a `TimeEvent`
  that plays the sound, when `SoundEventPath` has it. Any other entry is one typed TODO under its Lua source.
- A key the Lua table sets twice keeps its last value, as Lua does; the earlier one stays as a note. Fields with no
  `StateDefinition` counterpart (`server_states`) stay as notes.
- `Inst` (`PrefabInstance`) and `StateName` (this state, the states it goes to by name and those its `onexit`
  compares) are placeholders for the graph's own types.
- States a `CommonStates.Add*` builder adds have no table in the SG file: scaffold the commonstates.lua function.

### A whole SG file

```sh
pnpm extract:lua --scaffold stategraphs/SGpig.lua
```

A `stategraphs/` file without `#<selector>` prints one TS module for the whole graph, in the form of the ports under
`packages/stategraphs/src`. `graph-file.mjs` writes it on top of the whole prefab file scaffold, from the Lua source alone:

- The tables of states, events, action handlers and timelines become typed constants, in Lua order. Their entries are
  those of the State scaffold above. `ActionHandler(ACTIONS.CHOP, …)` takes a state name, a function or a condition as Lua does.
- The file's functions are module functions. One that only gets the graph's entity takes `inst: Inst`, so that its
  `inst.sg` is the graph, and a callback passed by name calls it: `inst => go_to_idle(inst)`. One that gets
  another entity as well keeps `PrefabInstance`. Engine functions with a port are called too (`PlayFootstep`).
- `CommonStates.AddX(states, …)` and `CommonHandlers.X(…)` are calls of the builders in
  `packages/stategraphs/src/commonstates.ts`. `common-states.mjs` reads their parameters there: a Lua argument or table
  key that the port does not take is a `// Not ported:` comment with its Lua, and one it cannot write is a hole. A builder without a
  port is a hole that names its selector.
- `return StateGraph("pig", …)` becomes `PigStateGraph(inst)`, which builds the `StateGraphInstance`, listens
  for the events and enters the default state. Its timeline and timeouts run on the global `scheduler`, as the Lua
  graph runs on the global `SGManager`.
- `StateName` lists every state that the file names and those that its builders add. `Inst` is a placeholder for the
  class of the prefab. Requires, constants and loops are listed at the top as Lua to port by hand.

Every SG file (261) scaffolds and type-checks under `strict`, `noUnusedLocals` and `noUnusedParameters`, with and without
`--state-drafts`. To repeat such a check, delete the files of the last run first: the scaffold reads the classes
under `packages/*/src` and takes generated ones for ports.

### CommonHandlers and other entry builders

A function scaffold of an SG file (any selector but `State:`) writes a `return EventHandler(...)`, `return
TimeEvent(...)` or `return FrameEvent(...)` as the TS call, with its callback written as in the State scaffold, instead
of one hole. That covers commonstates.lua's `CommonHandlers` builders and the SG files' own (`ShadowChess.Events`):

```sh
pnpm extract:lua --scaffold 'stategraphs/commonstates.lua#CommonHandlers.OnNoSleepAnimOver'
pnpm extract:lua --scaffold 'stategraphs/commonstates.lua#CommonHandlers.OnFreeze'
```

`CommonHandlers.OnNoSleepAnimOver(nextstate)` gives `return EventHandler<Inst, StateName>('animover', inst => { … })`,
whose body has `inst.sg.goToState("sleep")` and drafts `inst.sg.mem.sleeping` and `nextstate(inst)`: the builder's
parameters stay closures.
`CommonHandlers.OnFreeze()` returns `EventHandler("freeze", onfreeze)`, so its arrow drafts `onfreeze(inst,
data)`. A time that is not numbers and `FRAMES` (`OnNoSleepTimeEvent`'s `t`) is a `TODO<number>`. A builder that
returns anything else (`CommonHandlers.OnNoSleepFrameEvent` returns another builder's call) keeps the usual return
hole. The TS builders live in the `CommonHandlers` object of `packages/stategraphs/src/commonstates.ts`, generic over
the graph's entity, state names and spec; the scaffold's `Inst` and `StateName` stand in for them.

Every State table of every SG file (3610) and every function of every SG file (17607, 46 of them such builders)
scaffolds and type-checks under `strict`, `noUnusedLocals` and `noUnusedParameters` beside
`packages/stategraphs/src/stategraph.ts`.

### Functions the graph and brain use

`declarations.functions` (`tools/profile/graph-functions.mjs`) lists every SG, brain and behaviour function the recorded graph and
brain can reach, read from the Lua source:

- graph roots: each state's `onenter` / `onexit` / `onupdate` / `ontimeout`, its event and timeline callbacks, the
  graph's event handlers and `ActionHandler`s, and every function the SG file passes to a `CommonStates.*` /
  `CommonHandlers.*` builder, written inline or by name (`{ walkonenter = StartWalkSound }`);
- brain roots: the brain's callbacks and `OnStart`, the `BrainCommon` functions its tree calls, and every method (and
  `_ctor`) of the behaviour classes the tree or those functions construct;
- each function a listed one calls: a same-file local or global function, a method through `self` of its own class,
  or a prefab instance function (`inst.name = fn` in the prefab file) called on `inst`; a same-file function a listed
  one passes by name to a call (`inst:DoTaskInTime(0, _DoStopSoundLoop, ...)`) counts as called by it.

Each entry has `file`, `name`, its zero-based-column position, `parameters`, `method` (an implicit `self`),
`referencedBy` (the graph or tree reference, such as `grassgekko scare timeline 4` or `brain tree 1.5 Wander
argument 3`), `calledBy`, `calls` (listed functions, `components` methods as `locomotor:WalkForward`, `entity`
methods and `other` calls such as `PlayFootstep`), the `scaffold` selector (`file#name` when the name is unique in the
file, otherwise `file#@line:column`) and the TS `signature` the scaffold declares.

With a replay, `declarations.unexecuted` lists the regions of those functions no replay ran, in the same format as the
prefab list. Only regions inside a listed function count, because `commonstates.lua` and `braincommon.lua` hold many
builders a prefab never uses. A builder that wraps a listed callback ran when the graph was required, before the
replay hook, so it counts as run. `--unexecuted` prints the prefab regions followed by these, and
`--scaffold` with `--prefab` marks them in an SG or brain function's scaffold:

```sh
pnpm extract:lua --prefab grassgekko --unexecuted
pnpm extract:lua --prefab grassgekko --scaffold 'stategraphs/commonstates.lua#try_goto_electrocute_state'
```

## Replay the stategraph and brain

Add `replay` to a MasterSim profile scenario whose constructor sets a stategraph. The recorder finishes the prefab
scenario, then attaches the recorded graph and brain with the original `EntityScript` methods. Each advancement
runs the original `SGManager` and then `BrainManager`, in the order used by `update.lua`. The tree uses its actual
Lua nodes and the seed of the scenario.

```sh
export DST_LUA_ROOT=/path/to/DST/scripts   # the directory with tuning.lua and prefabs/
pnpm extract:lua --prefab stagehand
pnpm extract:lua --prefab stagehand --replay
pnpm extract:lua --prefab stagehand --check
node --test tools/lua-extractor/*.test.mjs tools/profile/*.test.mjs tools/lua-types/*.test.mjs
```

- `stategraphOnly: true` leaves the recorded brain detached so a replay can drive the original graph with controlled inputs.
- `startTick` is the elapsed world tick at startup. Trace ticks are relative to it. Each `{ advance: ticks }` drives
  both managers one tick at a time. A timeline row gives the declared frame and the tick at which Lua invoked it.
- `{ event: 'worked' }` queues an entity event. `{ animationDone: 'animover' }` also sets the value read by
  `AnimState:AnimDone()` until the next `PlayAnimation`. The profile can supply `replayAnimationSeconds()` from the
  mirrored bank when Lua uses `GetCurrentAnimationLength()`.
- `inLight`, `nearPlayer` and `entities` supply the engine queries used by the pilot. Each candidate gives an ID,
  position, tags and optional light radius. The query applies the Lua caller's tag filters and sorts by distance.
- Movement calls record intent and the adapter dispatches `locomote`. Actor positions stay fixed. Animation
  completion comes from the steps, so a replay does not require a renderer, pathfinding or physics.
  `PushAction` models an in-range action and routes it through the original buffered action and entity methods.
  `actionIntent` marks the request and `actionCommit` marks the graph's attempt to perform it.
- `{ bufferedAction: { name: 'SITON', target: 'chair' } }` creates the original `BufferedAction` for an in-range
  replay entity and submits it via `PushAction`. Include the action in `replay.actions` to load its original `fn`.
  Without a `target` it acts at `pos`. `tossed: { id, tags, equipped }` is the held projectile it throws: the drop and
  the launch are recorded, and an `equipped` one leaves the hand slot with an `unequip`.
  `{ ejectOccupier: 'chair' }` calls the original `Sittable:EjectOccupier()` on a target with `sittable: true`.
- `animationBanks` supplies mirrored frame counts by bank and clip for `SetBankAndPlayAnimation`. `trackTeleport`
  updates the replay entity's position after `Physics:Teleport`.
- `{ goToState: 'emerge', data }` enters a state the way an external caller does (grassgekko's `emerge` comes from
  `grass.lua`'s morph). `{ removeTarget: 'hunter' }` makes a target from `entities` invalid and invisible, as when it
  is removed, so a `RunAway` holding it stops. Targets answer `IsInLimbo()` from their `INLIMBO` tag.
- With `world: true`, `locations` answers `knownlocations:GetLocation(name)` and `nearestPlayer` names the target
  `GetNearestPlayer` returns. `PlayFootstep` (`worldtiledefs.lua:89`) is recorded as a global call.
- The constructor's `inst.sg.mem` writes (such as `MakeSmallBurnableCharacter`'s `burn_on_electrocute`) are copied into
  the real graph's `mem`.
- `scheduler: true` loads the original `scheduler.lua` and gives the replay entity `EntityScript`'s `DoPeriodicTask`,
  `DoTaskInTime` and `CancelAllPendingTasks`; each tick runs `RunScheduler` before the managers, as `update.lua` does.
  Scheduling calls and the replay entity's `task:Cancel()` are recorded with their call sites. `toarrayornil` (an
  engine native) is supplied.
- `sources: ['ocean_util.lua']` adds further modules to the coverage hook and function-call trace, and to the files
  `--scaffold <file>#<selector>` accepts for that prefab. A function a graph callback calls directly is a
  `functionCall` even when the graph also uses it as a callback (`SGbird.lua:426`'s `FlyAwayToSky`).
- `{ random: 0.01 }` changes the fixed `math.random()` value mid-replay. `{ run: [component, setter, ...args] }` calls
  a callback the constructor passed to a component setter, with the same argument forms as `steps` construction
  scenarios use. `{ moveTarget: ['flower', 3, 0, 0] }` moves a target from `entities` and records
  `target move`.
- `leader: 'flower'` answers `follower:GetLeader()` with that target while it is valid (after `removeTarget`,
  `follower.lua`'s `OnLeaderRemoved` would have cleared it); each `GetLeader` call is recorded with its return.
- With `world: true` and `physics.lua` in `requires`, `bit` (LuaBitOp) is supplied, `EntityScript.is_instance`
  accepts the replay entity, and `Physics:GetCollisionMask()` returns the last mask the constructor or replay set, so
  `CollisionMaskBatcher` (`LandFlyingCreature` / `RaiseFlyingCreature`) commits the real mask.
- `{ locomotor: ['RunInDirection', 0] }` calls a method of the replay entity's locomotor, as the player controller
  drives the player's. With `world: true`, `WantsToMoveForward()` and `WantsToRun()` answer the movement the replay
  requested, and `locomote` is pushed with no data whenever the state's `moving` / `running` tags disagree with it, as
  `locomotor.lua`'s `OnUpdate` does for an entity without `pusheventwithdirection`.
- `locomotorUpdates: true` pushes that `locomote` only while the locomotor updates, as `StartUpdatingInternal` /
  `StopUpdatingInternal` do (`locomotor.lua:365-375`): from a movement call until `Stop`, or until nothing wants to
  move. Without it the push also comes after `Stop`, which ends a state that is `moving` before anything moved
  (`run_start` from `doattack`). New profiles should set it.
- With `world: true`, an `eater` keeps `eater.lua`'s default diet when the constructor called no `SetDiet` (the
  player).
- `combat: true` gives the recorder's combat stand-in the queries a brain and graph make, from `combat.lua` and
  `combat_replica.lua`: `HasTarget`, `InCooldown` (`StartAttack` stamps the time, which starts at 0 as `combat.lua` 72 sets it, so the first attack waits out one period), `IsValidTarget`,
  `ValidateTarget`, `CanTarget`, `CalcAttackRangeSq` (the target's `physicsRadius` plus the attack range),
  `BattleCry` (`battlecry` while not busy, then 5 + 3·random s), `GiveUp`, `DropTarget` (`droppedtarget`) and
  `TryAttack` (`doattack` when in range, off cooldown and not busy or hit). The attack range defaults to
  `combat.lua:29`'s 3 until `SetRange` replaces it. `SetRetargetFunction(period, fn)` keeps
  both, and the replay runs `TryRetarget` (`combat.lua:250`) every `period` from `period * math.random()`, as the
  retarget task does. `ShareTarget` is recorded with the target's replay ID; the replays have no other combatants.
  The stand-in keeps the other profiles' replays, which do not set `combat`, unchanged.
- `home: 'hive'` makes `homeseeker.home` that replay entity, with `HasHome` as `homeseeker.lua:14`. An entity's
  `childspawner: { inside }` records `GoHome` (answering true, as for a child the hive released) and
  `ReleaseAllChildren`; `burning` answers `burnable:IsBurning()`; `electricattacks: true` gives it the component
  `commonstates.lua:206` tests; `prefab` sets `target.prefab`; `physicsRadius` answers `GetPhysicsRadius`; `health: { dead }` answers `health:IsDead()` and `inventory: true`
  gives an empty `inventory` component (`frog.lua` `retargetfn` tests both).
- `lightLevel` is the light at the replay entity (0 unless given); `IsLightGreaterThan(level)` answers it and records
  the query with its result (SGspider's idle cowers above 1).
- With `combat: true`, `combat:IsAlly(guy)` runs `combat_replica.lua`'s own `CanBeAlly` and `IsAlly` on the replay
  entity, whose `replica` has its follower and a combat replica answering the current target; a target it asks
  about gets an empty `replica` (no follower, no combat). List `components/combat_replica` in `replay.requires` so the module loads before the trace (spider.lua's
  `IsSpiderAlly`). Each call is recorded with the target and the result.
- A target with `timeAlive` stands on valid ground (`IsOnValidGround`) and has been alive that many seconds
  (`GetTimeAlive`, spiderbrain.lua's `IsFoodValid`). A scenario's `players` also answer `Transform:GetWorldPosition()`,
  so `FaceEntity` can face a player `FindPlayersInRangeSq` found.
- A target with `builder: { knows, canLearn }` answers `KnowsRecipe` and `CanLearn`, and its `UnlockRecipe` is recorded
  (spider.lua's `OnStartLeashing` for a leader). `Physics:SetMotorVelOverride` and `ClearMotorVelOverride` are
  recorded with their tick (SGspider's `warrior_attack` leap).
- A target with `health: { doDelta: true }` also records `health:DoDelta`; `leader: { followers }` gives it a `leader` component that runs
  `leader.lua`'s own methods over those replay entities, and `combat: { target }` a `combat` component that runs
  `combat.lua`'s own methods with that replay entity (or none) as its target (spider.lua's `DoHeal`).
  `queryIncludesSelf: true` lets `TheSim:FindEntities` find the replay entity too, as the engine does, listed as
  `self` (`GetOtherSpiders` finds the healer).
- `combat: true` with `hitRange: 2` adds what a charging attacker reads (SGrook.lua's `DoRamAOE`): `TargetIs`,
  `GetHitRange` (that value), `RestartCooldown`, `ForceAttack`, `GetLastAttackedTime`, `min_attack_period` and
  `forcefacing`, and the entity's `ForceFacePoint` and `GetDistanceSqToPoint` from `entityscript.lua`.
- A scenario's `sourceComponents: ['followermemory']` runs the original component; when `follower` is one of them its own
  `GetLeader` answers instead of `leader`.
- `walkTo: true` supplies `ACTIONS.WALKTO`, which has no `fn` (`actions.lua:386`): `locomotor:PushAction` records an
  `actionIntent` and goes to the action's point. `{ arrive: true }` pushes that action as the locomotor does on arrival
  (`WALKTO` succeeds) and stops the locomotor.
- `{ periodic: true }` runs the periodic task the constructor started last, or the running one after it (worm.lua's
  `HomeTask`). `locations: 'source'` with `sourceComponents: ['knownlocations']` leaves the locations to the original
  component. A `run` step takes `target:<id>` for a replay entity.
- A target with `userid` is a player (`isplayer`) that takes components: `AddComponent` runs the original module, which
  the scenario lists in `requires` (`clockworktracker`). Its `ents` table is walked in key order, so recordings do not
  depend on Lua's string hash seed. `workable: 'HAMMER'` gives a target a workable with that action; `Destroy` is recorded.
- `looper: true` runs `components/updatelooper.lua` (list it in the scenario's `sourceComponents`) in `update.lua`'s
  order: scheduler, component updates, stategraphs, brains, `UpdateLooper_PostUpdate`. Every entity the replay spawns or
  creates keeps its own position, clip, frame, validity and scheduler tasks until its `Remove`; frames count ticks since
  `PlayAnimation`. `symbols: { shot_marker: [x, y, z] }` answers `AnimState:GetSymbolPosition`, and a symbol it does not
  name is not found. `combat:DoAttack` records all four arguments, and `PushEventImmediate` on a target is recorded as
  `eventImmediate` (bishop.lua's beam, bishop_charge.lua's `bishop_charge2_fx`).
- `{ asleep: true }` and `{ valid: false }` set what the replay entity's `IsAsleep` and `IsValid` answer;
  `{ instanceCall: 'OnRemoveEntity' }` calls that instance function.
- `{ collide: 'wall', velocity: [vx, vy, vz] }` calls the callback the constructor passed to
  `Physics:SetCollisionCallback` with that target while `Physics:GetVelocity()` answers `velocity`.
  `{ callback: 'followermemory.onreuniteleaderfn', args: ['player'] }` passes arguments, replay entities by ID.
  `{ run: [...], capture: true }` records what the callback returned.
- A player with `trading: true` has a buffered `USEITEMON` on the recorded entity (`clockwork_common.lua`'s
  `IsTradingWithMe`).
- `{ componentCall: ['pollinator', 'Pollinate', 'flower1'] }` calls a method of the replay entity's component, an
  argument naming a replay entity passing that entity. `{ event, data, dataTargets: ['attacker'] }` replaces the named
  `data` fields with replay entities. The replay entity stands on valid ground (`IsOnValidGround`).

- An entity with `grouptargeter: ['player']` has the original `grouptargeter.lua` tracking those entities (listed before
  it) and answers `IsNear`. `{ targetEvent: ['player', 'death'] }` pushes an event on a replay entity, which reaches the
  listeners the recorded entity put on it. `{ instanceCall: 'LockTargetFn', args: ['player'] }` passes arguments, replay
  entities by ID and `{ vector: [x, y, z] }` as a `Vector3`. An entity with `burning` records `burnable:Ignite`. `replicaHealth: true` records
  `replica.health:SetIsDead` (lavae.lua and SGlavae.lua). `oldTarget: true` with `combat` makes `SetTarget` pass
  `oldtarget` in `newcombattarget` and ignore the target it already has, as combat.lua does; without it the event names
  only the new target.
- `encounter: true` prepares a boss's replay (dragonfly.lua): `grouptargeter.targets` and `rampingspawner.spawns` are
  walked in the order entities joined them, `AllPlayers` holds the replay entities tagged `player`,
  `surroundedByWater` answers `Map:IsSurroundedByWater`, and `health.maxhealth` holds the constructor's `SetMaxHealth`.
  An entity with `spawn: 'lavae'` is what the next `SpawnPrefab('lavae')` returns, in order; the replay fails when none
  is left. `componentCall` takes a `{ vector: [x, y, z] }` argument as a `Vector3`.

- `minds: true` gives a shadow creature what it reads of players and the shore (shadowcreature.lua). An entity's
  `sanity: { crazy }` answers `sanity:IsCrazy` and records `DoDelta`; `{ sanity: ['player', false] }` changes it between
  steps. `lastAttackTime` makes the entity's last swing, at that time, one at the recorded entity; `targets` names what it
  fights, `area` the topology node it stands on, and `spawnedFor: true` makes it `inst.spawnedforplayer`. `ShareTarget`
  records the helpers its callback accepts. `land: 6` puts the sea past x = 6, `reflects: true` pushes `attacked` during
  `DoAttack`, and `vaultRoom` is the vault room the entity stands in. `HasTag`, `AddTag`, `RemoveTag` and `DoTaskInTime` of
  an entity work, and `Remove` ends the recorded entity.
- `capture: true` on an `instanceCall` or `callback` step records what the function returned.
- `motorMoves: true` with `looper` moves each entity the replay creates by its `SetMotorVelOverride` along its rotation, a
  frame's distance after each update, and gives it `FacePoint`, `GetAngleToPoint`, `GetTimeAlive` and `GetPhysicsRadius`
  (ruinsnightmare_horn_attack). `{ childEvent: [1, 'animover'] }` pushes an event on the n-th entity created.
  `mount: 'beefalo'` makes an entity ride one (`components.rider.mount`). `reflects` works with `looper` too.
- `{ worldEvent: 'ms_riftaddedtopool', worldReturns: { IsShadowPortalActive: true } }` pushes an event on TheWorld, after
  changing what the scenario's `worldComponents` methods answer. A constructor scenario's `steps` take `worldReturns` with
  `event` and `world: true` in the same way.
- `farmplant: { happiness, tendable }` makes an entity a crop for `behaviours/findfarmplant.lua`:
  `farmplantstress.stressors.happiness`, `growable:GetCurrentStageData().tendable` (no `growable` when `tendable` is left
  out) and a recorded `farmplanttendable:TendTo`, which clears the happiness stressor and returns true
  (friendlyfruitfly).
  `farmplantstress:SetStressed` and `farmplanttendable:SetTendable` are recorded for `ATTACKPLANT` (lordfruitfly).
- `flies: { followers, weed, height }` prepares `SGfruitfly.lua`: `followers` names the entities that already follow a
  recorded `leader`, `SpawnPrefab("fruitfly")` answers a fly whose `SetLeader` adds a follower, `PLANTWEED` grows `weed`,
  and the recorded entity starts `height` units up; `{ height: 0.1 }` moves it down between steps. An entity's
  `planttarget` names the crop it heads for, `targeting` lists what `IsTargetedByOther` answers true for, and `soil: true`
  gives it a recorded `Remove`. `scale` is what `Transform:GetScale` answers (lordfruitfly).
- `thrall: true` prepares `lunarthrall_plant.lua`. An entity with `vine: { stateTags }` is what the next
  `SpawnPrefab("lunarthrall_plant_vine_end")` returns, in order, with recorded graph, health, freezable and AnimState calls;
  its `Kill` calls the plant's `vinekilled`. `plant: { height, pickable, growable }` is a bush to infest whose
  `GetVisualBB` is `height` tall, `thrallTarget` the target of another plant, `electric` gives `electricattacks`. The
  `freeze`, `onthaw` and `unfreeze` events change what `freezable:IsFrozen` / `IsThawing` answer.
- `vine: true` prepares `lunarthrall_plant.lua`'s vines. `SpawnPrefab("lunarthrall_plant_vine")` returns a nub built by the
  real constructor, with its own Transform, tasks and listeners, whose `GoToState` is only recorded (`sync_frozen` and
  `sync_thaw` answer the `frozen` and `thawing` tags). An entity with `parentPlant: { target, frozen, shocked }` is the
  vine's plant, `head: { target }` the vine end of a nub replayed on its own, `item: { nobounce }` an item to toss. The
  steps `removeStateTag: 'nub'` and `stateMemory: ['thawing', true]` do what the plant does to its vine's graph.
- A scenario's `worldTags` lists the tags `TheSim:FindFirstEntityWithTag` finds an entity for.
- `targetDistance: true` gives replay targets `entityscript.lua`'s own `GetDistanceSqToPoint`, `GetDistanceSqToInst`,
  `IsNear` and `GetAngleToPoint`, read from the target's Transform (shadowthrall_horns.lua `RetargetFn`). Every
  `GetPosition` of a target or of a `TheSim:FindEntities` result answers a new `Vector3`, as `EntityScript:GetPosition`
  does, so a caller that moves it (shadowthrall_horns_brain.lua `GetFormationPos`) leaves the entity in place.
- An entity with `teammate: { target, lastattack, stateTags, cooldown, devoured }` is a shadow thrall of the team: `sg.mem.lastattack`,
  `sg:HasStateTag` over `stateTags`, and a `combat` whose `target` is the replay entity `target` names until `SetTarget` changes it, and whose
  `GetCooldown` answers `cooldown`; `OverrideCooldown`, `SuggestTarget` and `SetTarget` are recorded, targets by replay
  ID. `devoured` names the entity in its `sg.statemem.devoured`, and `combat:IsRecentTarget` is combat.lua's
  (shadowthrall_hands.lua `RetargetFn`). An entity with `devourable: true` is a player that can be eaten: `PushEventImmediate("devoured", { attacker })`
  makes its state `devoured` with that attacker in `statemem`, `sg.currentstate:HandleEvent` is recorded and `spitout`
  ends it, and `combat:GetAttacked` is recorded (SGshadowthrall_horns.lua `DoChew` / `DoSpitOut`).
- The replay entity's `Hide` / `Show` are recorded, and its `StopBrain` / `RestartBrain` are `entityscript.lua`'s own
  (`AddVoidFallStates`). `combat: true` also adds `ResetCooldown`. `actionIds: true` gives each symbolic `ACTIONS.X` its
  `id = "X"` (`DoAOEWork` reads `work_action.id`); `workable: 'none'` gives a target a workable without an action (a campfire's
  `NPC_workable`). `bit.bxor` is Lua's `~`.
- A scenario player's entity answers `IsValid`, and the player `GetPhysicsRadius` (its `physicsRadius`, else the
  default; chaseandattack.lua). A construction `{ call: ['displaynamefn'], capture: true }` step records what the
  instance function returned. `colouraddersync:SetColourChangedFn` stores its callback, so a `run` step can call it.

Function-level calls are recorded as `functionCall` operations: a call of a Lua function defined in the prefab file or
under `stategraphs/`, `brains/` or `behaviours/`, and a `components/` method called from one of them. Graph callbacks
and node visits keep their own operations and are not repeated. Each has `name` (as the caller named it), `function`
(file and lines), `caller` (the call site's file, line and the line its function starts), `args`, `returns`, `tick`
and the order in the operation list. Arguments and returns are described: entities by reference, functions by
location, `Brain` / `BehaviourNode` / `StateGraphInstance` / `BufferedAction` objects by class, and plain tables two
levels deep. A recorded `call` operation of a runtime stand-in (`AnimState`, a component setter) called directly from
those files also gets `returns` when the stand-in returned values.

The snapshot keeps these operations under each recording's `replay`. They cover state transitions, callback and
timeline execution, behaviour visits with before/after status and chosen target, and engine calls such as
`AnimState:PlayAnimation`. `loadedFiles` lists every source read by the scenario. `coverage` gives entered functions
and executed lines under the replay hook, including shared callbacks. The prefab's `--unexecuted` report continues
to cover its original recording phase.

Stagehand replays cover the daytime stop and hammer-hit states, nighttime campfire selection and walking, and
animation events sent before the current clip finishes. The Stagehand Vitest uses the checked-in snapshot to run
the same steps through the TypeScript prefab and compare state transitions, node results, movement requests,
clip playback and sound order. The extractor tests also exercise the original `DoAction` and `BufferedAction`
against a small fixture graph. Set `DST_LUA_ROOT` when running the extractor tests.

## Scenes of several entities

A scenario and its replay follow one entity; what it meets is a stand-in. `profile.scenes` records several entities
acting on each other instead (`tools/profile/runtime/scene.lua`). Each prefab file runs over the original
`EntityScript`, components, replicas, scheduler, stategraphs and brains, and `update.lua`'s own `Update` advances them.
Only the engine stands in: entities and tags, `Transform`, `AnimState` clips and queues, `Physics` motors, net variables,
`TheSim:FindEntities` and an open field of grass in daylight. A question the engine stand-in has no answer for
(`Get…`, `Is…`, `Has…`), or a global that is not there, stops the recording with its name.

`tools/profile/punchingbag-scenes.mjs` is the example. `defineScene` (`scene-definition.mjs`) fills in what the scenes
share. A scene declares:

- `modules`: the top-level Lua modules, in `main.lua`'s order; `prefabFiles`: the files whose prefabs it spawns, with
  the `*_classified` ones the replicas need.
- `animations`: the archives of each bank, read from the DST installation around `DST_LUA_ROOT` (`data/anim`), for the
  length of its clips. The CI runner has only the scripts: its tests skip recording the scenes again, so run them where
  the game is installed.
- `entities`: `{ id, prefab, position }`, or without a `prefab` a plain fighter with the original health and combat
  (`health`, `damage`, `radius`, `tags`, `player`, `inventory`), the original components `components` names, and
  `userid`, for a player in `AllPlayers` whom a follower can remember and whose body stays when it dies, and
  `skills`: the ones a stand-in `skilltreeupdater:IsActivated` says are on, as no skill tree runs.
  What a skill's `onactivate` adds is given by hand: `damageBonus` (`damagetypebonus` by tag) and `planarDamage`.
- `steps`: `advance` (ticks), `give: [item, taker, giver]` (`trader:AcceptGift`), `equip: [item, wearer]`,
  `unequip: [wearer, slot]`, `attack: [attacker, target]` (`combat:DoAttack`), `hit: [target, attacker, damage]`
  (`combat:GetAttacked`), `ignite: [id, source]` (`burnable:Ignite`), `target` (`combat:SetTarget`, which must accept it), `engage` (`combat:EngageTarget`, past
  `ShouldAggro`), `moveTo: [id, x, y, z]`, `armorCondition: [item, condition]` and `module: [module, owner, charge]`
  (`upgrademoduleowner:PushModule`, once charged), `carry: [item, holder]` (`inventory:GiveItem`),
  `store: [item, container]` (`container:GiveItem`),
  `cast: [book, caster, spell, x, z]` (the spell by its place on the wheel, `aoespell:CanCast`, then `CastSpell`) and
  `timeLeft: [id, timer, seconds]`, `throw: [item, thrower, x, z]` (`complexprojectile:Launch`),
  `call: [id, method, entity or number]` (a method the prefab puts on its inst), `enlist: [commander, soldier]`
  (`commander:AddSoldier`), `push: [id, event]` (an event without data), `remove: id` (`Remove`), `stackSize: [item, size]` and
  `work: [id, worker, work]` (`workable:WorkedBy`), `repair: [item, target, doer]` (`repairable:Repair`),
  `stateTags: [id, tag, ...]` (what a plain fighter is doing, as `chopping`, for those who look at its stategraph; no tag
  ends it), `setTrap: [trap, bait]` (`trap:Set`, and `SetBait` if a bait is named), `checkTrap: [trap, doer]`
  (`trap:Harvest`), `deploy: [item, deployer, x, z, id]` (`deployable:Deploy`, which must place an entity then named `id`, or
  must refuse if no `id` is given), `skills: [id, event, skill, ...]` (the skills on from here, and the event
  `skilltree_<character>.lua` pushes on `TheWorld`), `season: name` (of a world with a `clock`), `save: id` (records
  `GetPersistData`), `component: [id, component, method, ...]` (a component's method; a string that names an entity stands for
  it), `face: [id, degrees]`, `read: [book, reader]` (and the reason of a reading that must fail), and `stopChannel: id`. A step may name a spawned entity.
- `clock: { phase }`: a world whose time passes, from a new moon on, by the original `clock` and `worldstate`; the step
  `nextPhase` takes it to the next of day, dusk and night, and each state keeps the `world`'s `phase`, `moonphase` and
  `isfullmoon`. Without it the world state never changes. The light of a place stays that of day either way, unless
  `light` says otherwise.
- `light`: how light it is everywhere, 1 if not given. A spider cowers in the light at night, so its scenes take 0.
  Given, it is also what `TheWorld.components.ambientlighting:GetVisualAmbientValue()` answers, as the moon fissure asks.
  A `Light` answers `GetRadius`, `GetIntensity` and `GetFalloff` with what was last set, and 0 before that.
- `ocean`: open ocean instead of the field, without a shore. The original `components/map.lua` tells which platform a
  point is on, and `walkableplatformmanager` who stands on it; the steps `health: [id, health]` and
  `leak: [boat, size, x, z]` damage a boat. A player on it needs the component `walkableplatformplayer`.
- `cave`: a world with the tag `cave`, one room without tags, and the original `quaker`; the step
  `caveIn: [prefab, x, z, density]` lets one thing fall on a place (`ms_miniquake`; a density of 0 keeps it, none leaves
  it to chance) and `quake: [seconds, debris per second]` starts a whole quake around the players (`ms_forcequake`).
- `season`: the season of a world without `clock`, autumn if not given.
- `gravity`: the pull on what has a mass, in units per second squared. What falls stops where it lands, without a
  bounce or a roll. The engine's own value is in no source: the cave scenes take 40, by which a fall from 35 lasts the less
  than 1.5 s that `quaker.lua` counts as the first bounce. Compare what is hit, not the tick of the landing.
- `worldEvents`: the events pushed on `TheWorld` to record, as `ms_sendlightningstrike`, whose weather is not there.
- `nightmare: { phase }`: a cave under the original `nightmareclock` and `worldstate`, from the start of a phase (the calm
  by default). Each change is an operation of kind `world`, and each state keeps the `world`'s `nightmarephase`. A room
  tagged `Nightmare` reaches to x = 50, and one without the tag lies beyond. Players are in `AllPlayers`, the loops under a
  name play until killed (`SoundEmitter:KillSound` is recorded when it stops one), and no seasonal event is on. Steps:
  `nextNightmare: true`, `setNightmare: phase`, `lockNightmare: phase` (false lets go), `forceNightmare: [id, seconds]` (the
  shadow trap's `ms_forcenightmarestate`), `sleep: id` and `wake: id` (out of the reach of every player and back),
  `work: [id, worker, work]` and `inspect: [id, viewer]`, whose status is recorded.
- `lunacy`: what `Map:GetLunacyAreaModifier` answers, 0 (no lunar ground, whose corpses mutate) if not given.
- `engineCalls`: more engine setters to record, as `{ Light: ['SetRadius'] }`.
- `fields`: by prefab, paths of what the state after each step keeps of the entity, as `_target` or
  `_lightinst.Light.IsEnabled`; a name that is a method is called. `frames`: `AnimState:SetFrame` skips into the clip.
  `offsets`: a child stands where its own position puts it beside its parent, instead of on it.
- `calls`: the component methods to record by component (`returns`: with what they return), `quiet`: the events to leave out, and `positions`: whether the
  state after each step has the place and rotation of the entities.

The snapshot's `scenes` keep the operations of the named entities in order, each with its tick, and the health, armor
condition, target and state of every declared entity after each step. A spawned entity is named `<prefab>#<n>`.

The game walks a table keyed by strings or entities in the order of their hashes; a scene walks it in key order (entities
by GUID, tasks and other instances in the order they were made), so that a recording repeats; keys it cannot order stop
it. Nothing collides, and without `gravity` nothing falls: what is flung up, as the loot of a building is, never lands. A hit given by a step runs before its tick's update, not
within it. The scenes do not count towards `--unexecuted`, unless the profile has no scenarios.

A profile of a prefab without a TypeScript port may leave out `config` and `signatures`: only its snapshot is written, no
`*.schema.ts`, and its functions are scaffolded with `--scene <prefab> --scaffold '<file>.lua#<name>'`. These profiles
have none (`cavein_boulder` was ported without a profile); in their scenes a plain player with the tags and components asked for stands in for `player_common.lua`:

| Profile | Scene | Records |
| --- | --- | --- |
| `armor_lunarplant_husk` | `husk-reflect` | 10 planar damage back for every hit; thorns (22.67 + 5 planar) 2 ticks later, at most every 0.3 s |
| | `husk-third-attack` | with `wormwood_armor_bramble`, thorns on the third attack; an attack within the cooldown sets the count to 0 |
| `wx78module_taser` | `taser-shock` | `electrocute`, then 30 electric damage, at most every 0.1 s |
| | `taser-insulated`, `taser-wet` | nothing for an attacker in a raincoat; 50 damage for a wet one |
| | `taser-pigman` | `SGpig` electrocuted in its attack, and the fork to a second pigman 11 ticks later, without damage |
| `waxwelljournal` | `trap-pigmen` | the shadow trap: set by the third spell, woken by a pigman within 6, set off by one within 3; panic and 2/3 speed for 12 s for each within 6 that can panic |
| | `trap-rabbit` | a rabbit forced into its nightmare state, without panic |
| | `trap-expires` | the trap dispelled at the end of its lifetime |
| `pumpkin_bomb` | `bomb-thrown` | the throw and its blast: 50 damage, 4 work and a knockback within 3.5; another player is only knocked back |
| | `bomb-self` | the thrower within its own blast, hurt |
| | `bomb-stack` | a stack of three, set off by `ExplodeOnChew`: 150 damage |
| | `bomb-knockback` | the speed of `SGpig`'s knockback, tick by tick, facing the bomb and turned away from it |
| `book_tentacles` | `tentacles-pigmen` | On Tentacles read among six pigmen: where and when the three tentacles rise, and the fight |
| | `tentacles-alone` | the tentacles without a target |
| `willow_ember` | `flame-pigmen` | the lunar flame of `willow_allegiance_lunar_fire`: 20 and 30 planar damage every 11 ticks for 5 s, over pigmen |
| | `flame-bags` | the flame over `punchingbag`, `punchingbag_lunar` and `punchingbag_shadow` |
| | `flame-interrupted` | the channel stopped after 1 s, and the cooldown of 13 s |
| `firesuppressor` | `suppressor-smolder` | the Ice Flingomatic shooting a pot that only smolders, again each time a dwarf star has heated it anew |
| | `suppressor-fire` | a burning pot put out by one snowball once the machine is in range, before it burns down |
| | `suppressor-freezes` | the snowball that puts the pot out also adds 2 coldness within 4: the pigman beside it freezes, thaws 10 s later and is free after 20; the hound of fire (resistance 4) does not freeze, the player is not chilled, a pigman 8 away is out of reach |
| | `suppressor-burning-creature` | a pigman lit by a fire staff is the target itself: one snowball puts it out and freezes it |
| | `suppressor-emergency` | switched off, it warns at the first pot burnt down, and at the second, with a third on fire, switches itself on, puts it out, and off again 30 s after the shot; a pot 20 away does not count |
| | `suppressor-fuel` | out of fuel it leaves a fire alone and watches nothing; nitre switches it on again |
| | `suppressor-asleep` | asleep, it puts a fire out 1 to 2 s after it found it, without a snowball |
| | `suppressor-plants` | a snowball for the grass that can wither, protected for 60 s, and one for the withered grass, which grows again; the grass out of its range is left alone |
| `winona_spotlight` | `spotlight-night` | Winona's spotlight on a generator finds the player at nightfall, turns after them no nearer than 5.4, goes out when they are out of reach and by day; one without a generator stays dark |
| | `spotlight-players` | two spotlights light a player each, share one while the other is out of reach, and leave the dead for the living |
| | `spotlight-power` | the generator runs dry, is fuelled with nitre and is hammered down: out, on again, and without its wire; a second generator is out of the circuit's range |
| | `spotlight-asleep` | asleep it is unlit and at a load of 0.05; awake it searches again |
| | `spotlight-skills` | only Winona unfolds it; with her skills it warms whoever it lights, in winter but not in summer, and is wider; it loses and regains them as she does |
| | `spotlight-taken-down` | folded while wired and not, hit, and hammered into its loot, with what it saves |
| | `spotlight-load` | what a save restores: shining for the power it had, turned but dark, burnt and destroyed |
| `winona_battery_low` | `battery-built` | a generator just built is wired and burns fuel only once it has unfolded; one without fuel stays off |
| | `battery-load` | two generators share the load of a spotlight both reach, until one runs dry; hit, asleep and awake; one without a circuit idles at 0.1 |
| | `battery-folded` | folded up, a generator keeps its fuel and takes more; only a handyperson unfolds it, with what it had, empty or with the nightmare fuel a save left in it |
| | `battery-charges` | a morning star draws what it lacks or what is left, a plain `batteryuser` (WX-78) a whole charge as long as the bars look like one |
| `lightninggoat` | `goat-struck` | the morning star charges a Volt Goat, which answers with electric blows (37.5); a plain blow only angers it (25) |
| | `goat-retaliates` | charged, each melee blow comes back at once: 37.5, 62.5 if wet, nothing in a raincoat |
| | `goat-herd` | of the goats within 20 only the charged one joins the fight |
| | `goat-hunts` | charged it goes for a player within 8 rather than a wall, and leaves a wall for one who comes; uncharged it runs |
| | `goat-discharges` | three new days take the charge; one struck twice watches the days twice and loses two a day; the save before and after |
| | `goat-hunted` | `spawnedforhunt` calls `ms_sendlightningstrike` at the goat |
| `nightstick` | `star-held` | a morning star taken in the hand burns its fuel and lights its wearer; out of the hand, dropped or in a pocket it does neither; taken up again, used, turning it on costs half a second of fuel |
| | `star-strikes` | electric hits: 43.35 on the dry, 72.25 on the wet, 28.9 and the other sparks on one in a raincoat, and a pigman electrocuted |
| | `star-runs-out` | used up in the hand it leaves it, is gone, and its wearer hears `itemranout` |
| | `star-emptied` | used up on the ground it is gone without one |
| `deer` | `deer-circles` | Klaus commands his deer: the fire circle of the red one lights a pigman, the ice circle of the blue one puts it out the tick after it appears, and freezes it and a player once it takes effect; Klaus and the deer resist |
| `deer_ice_circle` | `fire-and-ice` | the fire circle lights one pigman, which the ice circle puts out at once and then freezes; one frozen thaws at once in the fire and is lit a second later; where both circles reach, the ice wins until it is killed |
| `book_moon` | `moon-night` | Lunar Grimoire read at night: `moonphase` full a tick later, the moon dial filled and lit, a pigman turned werepig, a second reading refused as `ALREADYFULLMOON`; by day the moon wanes and the werepig turns back |
| | `moon-day` | read by day: Wickerbottom's line and the filled moon dial, but `isfullmoon` and the werepig only once night falls |

| `cavein_boulder` | `quake-rocks` | a rock falling on a pigman, 20 damage, and one on a pot, unharmed; a third breaks the rock it lands on, then itself |
| | `quake-boulder` | the boulder within 2: 30 damage to a pigman, a pot destroyed with its contents dropped, meat launched; it stays, and a pot 5 away is whole |
| | `quake-pillar` | a whole quake: `idle_quake` of the support pillar as the first debris is due, and no debris within 40 of it |

The nightmare cycle of the ruins (`tools/profile/nightmare-scenes.mjs`). `fissure` and `monkey` have a port and scenarios
of their own, the other four only scenes:

| Profile | Scene | Records |
| --- | --- | --- |
| `fissure`, `nightmarelight` | `nightmare-cycle` | the four phases, each shown up to 2 s after the clock's, with light, loops and spawner; the creature of the wild phase dies within 60 s of dawn, without loot |
| | `nightmare-cut-short` | from wild straight to calm: the spawner kills what is outside, in the middle of a fight |
| | `nightmare-asleep` | asleep, a pending change is shown at once, as are later ones, and the creature waits for the waking |
| `ruins_statue_mage` | `nightmare-cycle` | a whole and a half mined statue: `_night` clips, bloom, light and the transition in and out of the wild phase |
| | `nightmare-mined` | six statues mined out in the wild phase, of which two let a creature out, and six at dawn, of which none does |
| `atrium_statue` | `nightmare-cycle` | the `_night` clips, with the transition awake and without it asleep |
| `nightmare_timepiece` | `nightmare-clock` | the clock running by itself from warn to calm; clip, inventory image and all statuses but `DAWN` and `NOMAGIC` |
| | `nightmare-locked` | `ms_locknightmarephase`: the wild phase held against time, `next` and `set`, then dawn |
| `monkey` | `nightmare-rooms` | turned by the wild phase in the ruins, or on walking into them; back with the calm, not on leaving |
| | `nightmare-forced` | forced for 2 s and back in the calm; forced for 6 s and kept by the wild phase, with its loot |

`packages/prefab/tests/nightmareScenes.test.ts` replays them on the ported prefabs, step by step: clips, sounds, light,
spawner, what is spawned, and the monkey's look, loot and multipliers. What the scenes draw (which creature, which gem, how
long a phase takes to show) is not compared.

No scene runs the `shadowthrallmanager` (the `controlled` fissure is in the scenarios of `fissure`), the grotto war, the
Ancient Gateway and Charlie's cutscene, which only lock or set the phase, or `ambientsound` and `playervision`, which belong
to the client.

`cookpot` has a port and scenarios of its own; its scenes add what several buildings do to each other:

| Scene | Records |
| --- | --- |
| `bomb-buildings` | a pumpkin bomb as the hammer: the full chain of `workable:WorkedBy` over a filled pot and an icebox, and an icebox out of its 3.5. All 4 work come at once, so no hit leaves a building standing, and the worker is the bomb |
| `star-burns` | a dwarf star heats one pot until it smolders and burns, its fire lights the next, a third stays out of reach; both burnt pots are then blown up |

`chessjunk1` has scenarios too; its scenes meet the original nightmare clockworks:

| Scene | Records |
| --- | --- |
| `hammer-scion-1`, `-2`, `-3` | the last blow with the 10% roll won (seeds 33, 35, 33): lightning, `maxwell_smoke`, and a nightmare knight, rook or bishop that targets the hammerer |
| `repair-doer` | the third gears, and 0.7 s later a bishop that follows its repairer, 6 away, and not the player 3 away |
| `repair-doer-dead` | the repairer dead by then: the rook follows the nearest player alive within 20 |
| `repair-remembered` | nobody within 20: `RememberLeaderDetails`, and the rook follows its repairer once they live again |

The three nightmare clockworks (`nightmare-clockwork-profile.mjs`) share one of their own:

| Scene | Records |
| --- | --- |
| `firestaff-burns` | a player lights it with a fire staff: it burns for 8 s (the rook 10 s) and survives, its kin 3 away goes for the player, the one 80 away does nothing. `acceptsheat` is false on creatures, so the dwarf star of `standard-fire` cannot light it |

Buildings need `tiledefs` and `recipes` (`defineBuildingScene` in `cookpot-scenes.mjs` adds them): `cooking.lua` reads the
tiles fish live in, and a building drops half of its recipe.

`--scene <profile>` marks in a scaffold what no scene of that profile ran, for any Lua file the scenes ran a function of:

```sh
pnpm extract:lua --scene punchingbag --scaffold prefabs/bramblefx.lua --state-drafts
pnpm extract:lua --scene punchingbag --scaffold 'components/combat.lua#Combat:GetAttacked_Internal' --state-drafts
```

An unmarked branch or function is what the scenes needed: port it first, and write the marked ones the task does not
need as `// Not ported`. A mark says that the scenes did not get there, not that the game does not. A scaffold of a whole
file has each mark where the code stands; one of a single function lists them in its header as well. The snapshot's
`sceneCoverage` keeps the lines run and the functions entered of each file, over all scenes. Its `sceneClips` keeps the
frames and rate of the clips by bank, which are read where there are only the scripts and no animation archives, as in CI. The Lua must be the file
recorded; `--scene` takes no `--prefab`, whose marks come from its scenarios and replays.

### Standard scenes

Some chains reach any prefab with the right components. `tools/profile/standard-scenes.mjs` picks them by what the prefab
puts on its inst, not by judgement:

| Chain | Applies to | The scene |
| --- | --- | --- |
| `blast` | a `workable` that is chopped, dug, hammered or mined | `standard-blast`: a pumpkin bomb 1 away, and a second one of the prefab out of its reach |
| `combat` | `combat` with `health` | `standard-combat`: a player strikes it and 3 s later kills it; a second one stands near enough to come to its aid, a third out of reach |
| `fire` | `burnable` with `propagator` | `standard-fire`: a dwarf star burns it down, then a bomb takes the ruin; a second one is out of reach. What the star lights and puts itself out, as `stagehand`, has met it too. Not asked of a `cooker`: a campfire is itself the fire, and never burnt |
| `freeze` | `freezable`, without the tag `deergemresistance` | `standard-freeze`: the ice circle of Klaus's blue deer freezes two of the prefab whatever their resistance; a blow breaks the ice of one, the other thaws, and a third is out of reach |
| `hiredCombat` | `trader`, `follower` and `combat`, except what is ridden | `standard-hired-combat`: hired with a gift, it kills what struck its leader, then what its leader targets; struck by its leader, it leaves and turns on them, and the one not hired joins only then |
| `hiredWork` | the same, with `ACTIONS.CHOP` in its stategraph | `standard-hired-work`: hired with a gift, it starts to chop when its leader does, fells two trees by itself, and leaves the third standing to follow the leader away |
| `ignite` | `burnable` with `health`, without the tag `deergemresistance` | `standard-ignite`: the fire circle of Klaus's red deer lights it after a second, and it burns until the fire is out; a second one is out of reach |
| `sinking` | `inventoryitem`, or the tag `structure`, and not `flying`, `ignorewalkableplatforms` or `ignorewalkableplatformdrowning`, which a sinking boat leaves alone | `standard-sinking`: aboard a boat that leaks to its last health |

`scenes: standardScenes(prefab, { chains, contents, settle, ...options })` builds them; `contents` are the items it holds
and `settle` the ticks its init tasks take; the hired chains need `gift`, the item that wins it over, and take `leaderTags`, for a
player it follows only with a tag (Webber's, for `spider`), `nearAt`, for a gift that wins over those around too, and `fight`,
the ticks each of the two fights lasts. `seed` (42) is another draw for what strikes by chance, as the moon spider's spikes do.
`prepare` are steps before the bomb of `blast`, for what cannot be worked from the start: the glass of a hot spring, the nitre of a cave pond, the
dreadstone of a fissure. `freeze` takes them before the circle freezes: the shadow tentacle is `invisible` until it has a target. `fire` takes them as well: the fruit of the fruit fly burns once its fly is dead. The step `load` (`[id, data]`) restores a state as a save does. `at` moves that scene along x, away from the world
entity at 0, which in a cave cannot take the blast. `chains: ['hiredByHat']` with `hat` adds `standard-hired-by-hat`: the same fights for
the wearer of a spider hat, which wins it over without a gift, and it goes for them once the hat is off. No prefab must have it.
A creature takes no heat, and walks away from the star of `fire`: `chains: ['setOnFire']` records `standard-set-on-fire` instead, where a
player sets it on fire, one of its kind stands in the fire's reach and another out of it. `sinkFor` (240) are the ticks of `sinking` after the leak:
with 400, one that can drown has been washed ashore. `burnFor` (360) are the ticks of `ignite` after the circle.
`playerAt` is where the player of `freeze` stands, for a tentacle that comes out of the ground at it. A scene's player has an `age` of 0 days.
`attackerTags` are more tags of the player of `combat`: only one that is `crazy` can strike a shadow creature, and not while it appears, hence their `settle`.
`attackerUserid` puts the player of `combat` among `AllPlayers`, for a brain that
runs from the closest of them, as the grass gekko's, or a creature that looks for its targets there, as the bee queen.
What something in the scene spawns counts too, as `<prefab>#1`: a vine end without its lunar thrall plant withdraws at once, so
`lunarthrall_plant_vine_end` has `vine-combat` and `vine-ignite`, where a plant sends one out. `icebox-config.mjs` has it beside scenarios, `pighouse-config.mjs` alone.

Generation and `--check` fail for a chain that applies and that no scene of the profile reached the prefab with. What
counts is the recording, not the name: a `workable:WorkedBy` by a pumpkin bomb, `attacked` by another entity and `death`
(without the latter for what has a minimum of health), `onburnt` or a death by the fire, `onsink`, `freeze` and then `unfreeze`,
`onignite` and then `onburnt`, `onextinguish` or `death`; for the hired chains, after
`startfollowing`, its blow on what had struck its leader, or a `workfinished` of its own. What burns alive may meet
`fire` and `ignite` with one scene, as both see its `onburnt`. So a scene of its
own counts too, as `cookpot`'s `bomb-buildings` does, and a fire that the bomb cut short does not. Two ways out:

- `standardSceneReferences: { sinking: 'boat' }` in the profile names another whose scene has the chain: of this prefab,
  or of one that shares all its callbacks.
- `standard-scenes-exempt.json` lists what the profiles older than a chain lack. It has been empty since 2027-01-01: only a
  chain added later may put the profiles that lack it there, each until its scenes are recorded.

`packages/prefab/tests/standardScenes.test.ts` replays them on the ported prefabs: add a row for each scene recorded,
unless the port lacks what the scene needs, as the `standard-sinking` of `cavein_boulder` and `potato_oversized` do: `submersible` leaves nothing under water yet. The three
`driftwood` trees and `carpentry_station` have no port at all, nor have `frog`, `lightcrab` and `lunar_grazer`, whose
scenes wait for it. `deerCircleScenes.test.ts`
replays `standard-freeze` and `standard-ignite`, with each creature held where the scene puts it. A moon beast
without a moonbase dies after 5 s, unless it burns; `moonpig` runs out of the circle of `ignite` before that lights it, and has
`setOnFire` instead, which the same test replays. `combatScenes.test.ts`
next to it does so for `standard-combat`, for `standard-hired-combat` and for the pigman's `standard-hired-work`.

`playerScenes` of `tools/profile/player-profile.mjs` builds those of `wilson`, `wanda` and `woodie`, players of their own prefab in a
scene with `pvp`, where the other player can strike them: they die, leave a skeleton (Wanda none) and rise as ghosts.
`tests/integration/playerScenes.test.ts` replays `standard-combat`; the other two wait for a player's `burnable` and `freezable`.

`tools/profile/spider-scenes.mjs` has what a spider does beside the standard scenes: it eats what lies on the ground and
leaves what it does not eat, is hit while it eats, walks into a trap with and without bait, is killed or bombed in it, and
is thrown back by a bomb. `spider` and `spider_water` record them, as the others share `spider`'s stategraph and brain;
`spiderScenes.test.ts` replays them, the `standard-set-on-fire` of all eight, and the `standard-sinking` of all but
`spider_water`, whose stategraph has no `sink`: it swims. It also replays that of the rabbit, the clockworks, the grass gekko, the fruit
dragon, the monkey, the slurtles and the leif, which drown as the spiders do, and knocks those away that have the `knockback` states.

## Lua no scenario ran

```sh
pnpm extract:lua --prefab wood_chair --unexecuted
```

Recording sets a Lua line hook and call hook on the prefab file. Across all the profile's scenarios, the snapshot's `unexecuted` list holds what never ran:

- each function that was never entered, listed once without its inner branches. These are usually the callbacks that only run after construction, such as `OnHit`, `OnSave` or event handlers;
- each `if`/`elseif`/`else` body and `for`/`while` body in a function that did run, when none of its own lines executed. The lines of closures declared inside the body don't count.

A body that sits on its condition's line (`if x then y() end`) is marked `indeterminate`, because line coverage cannot separate it from the condition. An `if` without `else` whose body always ran is not listed, nor is a short-circuit `and`/`or` operand.

The list shows up in three places:

- the generation summary prints the counts and `--unexecuted` prints each region with its Lua lines;
- the generated signature of a function no scenario runs says so in its doc comment;
- the scaffold lists the unexecuted regions inside the function in its header and marks each unexecuted branch where its body starts.

`--scaffold` and `--unexecuted` read the checked-in snapshot and fail when it was recorded from a different Lua file, so regenerate after the source changes. Everything listed comes from the Lua source alone and has to be ported by reading it. The pighead profile marks a signature only when neither `pighead` nor `mermhead` runs the function. Its scaffold and `--unexecuted` read the pighead snapshot.

## World effects from fx.lua

`pnpm fx:definitions` (`fx-definitions.mjs`, with `DST_LUA_ROOT` or `--source-root`) writes `packages/prefab/src/generated/fxDefinitions.ts` from DST's `scripts/fx.lua`, the table `prefabs/fx.lua` turns into one-shot effects; `--check` fails when the file is out of date. `world_fx.ts` spreads its `FX_LUA_PREFABS` into `FX_PREFABS`, whose own entries win, so `SpawnPrefab(id, ...)` takes those ids.

An entry is generated only when every field it sets has an `FxDefinition` field that does the same: `bank`, `build` (the archive, with the clip in it or in the bank's archive as `animArchive`), `anim`, `sound`/`sounddelay` and `sound2`/`sounddelay2`, `tint`, `tintalpha` (`opacity`), a uniform `transform` (`scale`), the facing (`facings`: 4 by default as `SetFourFaced`, 6 or 8; none for `nofaced`), and an `fn` that is `FinalOffset1`–`3`, `GroundOrientation`, `UsePointFiltering` or only `inst.AnimState:SetFinalOffset(n)` with `n` above 0. `autorotate`, which copies a parent's rotation, is not applied. `bloom` is `SetBloomEffectHandle`. The archive must be mirrored under `public/dst/data/anim` and the sound be in `packages/prefab/src/sound.ts`. Every other entry is listed at the end of the file with the reason (an unported sound, `twofaced`, `animqueue`, `update_while_paused`, an `fn` that does more): a port that spawns one adds what it lacks, or its hand entry in `FX_PREFABS`. `TurnFx(fx, rotation)` turns a faced entry's view.

A scaffold spawns such an effect with the global `SpawnPrefab`. When the Lua only places it, the spawn is one expression with what it is then given: `SpawnPrefab("collapse_small", position)?.SetMaterial("wood")` or `SpawnPrefab(id, position)?.setScale(x, y, z)`, and the statements it takes are marked as ported. Otherwise the effect is a local like any other spawned entity. `SpawnPrefab(id).entity:SetParent(p.entity)` is `SpawnPrefab(id)!.entityParent = p`.

## SoundEmitter schema

Pass `--sound-emitter` to print a standalone TypeScript schema. Use `node` directly when redirecting stdout to a file.

```sh
node tools/lua-extractor/pighead.mjs --prefab beefalo --sound-emitter > beefalo.sound-emitter.schema.ts
node tools/lua-extractor/pighead.mjs --prefab wortox --sound-emitter \
  --sound-root /data/copy/AssetArchive-Dev/data/DST/data/sound > wortox.sound-emitter.schema.ts
```

The scan reads the prefab's Lua file or its configured profile file, the profile's extra prefab files, literal top-level `require "prefabs/..."` imports and stategraphs named in `SetStateGraph`. Use repeatable `--sound-source <relative.lua>` for an additional callback or stategraph source. A prefab with its own Lua file can be scanned without a recording profile.

The generated `<PREFAB>_SOUND_EMITTER` lists `AddSoundEmitter` declarations, calls on `SoundEmitter`, and the known event paths. Each call keeps its entity expression, positional arguments, file, enclosing function and line. Calls inside a `TimeEvent` callback also keep its Lua time expression. Explicit `nil` arguments become `null`. A computed argument keeps its Lua expression and any string candidates inferred from the prefab's `inst.sounds` table, the selected prefab ID or local expressions. Shared files may contain calls for multiple prefab variants. The schema lists call sites and candidates for review, including branches that may never run for the selected prefab.

With `--sound-root`, Python reads the original FEV projects and adds `fmod` entries for known paths. Each entry includes its volume, pitch, and fade times in seconds. Its sound definitions include `playMode`, spawn settings and one-based FSB stream numbers in playlist order. An unidentified play mode keeps its numeric value. Paths absent from the supplied FEVs appear in `unresolvedEvents`. This mode only reads source assets and prints the schema.

## Clips

Every snapshot carries `clipPlays`, a static scan (`tools/profile/clip-scan.mjs`) of each `AnimState:PlayAnimation` / `PushAnimation`. It covers three sources:

- the prefab file;
- every callback a recording registered from another file, such as `standardcomponents.lua`'s `DefaultBurntStructureFn`;
- the stategraph each recording sets with `inst:SetStateGraph("SGx")`, from `stategraphs/SGx.lua`.

For each play it records:

- the clip;
- play or push;
- the loop argument: `true`, `false`, `omitted` or `dynamic`;
- the entity expression it plays on;
- the line and enclosing function (a stategraph state's functions are named `<state>.onenter` and the like);
- for the prefab file, whether a scenario ran that line.

A local function that forwards a parameter as the clip, such as furniture_chairs.lua's `_PlayAnimation(inst, anim, loop)`, is followed to its call sites. Each site then reports one play per target, in the caller's terms (`inst`, `inst.back`).

The clip argument is enumerated where it can be:

- a literal;
- `a .. b`, every combination;
- `cond and "a" or "b"`, and `a or b`, both sides;
- a call of a local function declared once in the file, such as SGmoondial's `CalcPhaseAnimName("idle")`, the union of its returns with its arguments bound;
- `TheWorld.state.<key>`, each value the profile's scenarios give that key. The moondial scenarios cover all five moon phases.

This can list combinations the Lua never builds, such as SGmoondial's `wax_to_new`, which `CalcTransitionAnimName` handles first. Those show up under `clipsNotInBank`. Any other computed clip is kept as its expression.

The evaluator (`lua-eval.mjs`) tracks what each value can be: strings, `nil`, booleans, functions, and tables with their fields. It uses that to settle conditions:

- `x == nil` and `type(x) ~= "function"`, decided wherever the possible values allow;
- `and`, `or` and `not`;
- a function's locals, bound flow-insensitively;
- util.lua's `FunctionOrValue`.

A `CommonStates.AddX(...)` call in a stategraph is expanded through `stategraphs/commonstates.lua`. The builder is evaluated with the stategraph's arguments bound, so `anims = { walk = "stroll" }` gives `stroll`, and no `anims` gives the builder's default `walk_loop`. The local functions its states reference (`onenter = onentersleeping`) are scanned too, and so are the builders it calls in turn. These plays carry `via` (the builder) and `source` (the commonstates.lua line).

Across the game's stategraphs, the 807 builder calls give about 2450 named plays and 445 computed ones. The computed ones mostly come from:

- a function passed as the override;
- a loop over a table of anims;
- an argument the engine passes at runtime, such as AddIdle's `pushanim`.

The values of separate parameters are not correlated, and a component's plays are not scanned. Lua's default for an omitted `PushAnimation` loop is not settled (see `packages/prefab/docs/lua-api-map.md`), so it stays `omitted`.

A profile turns the plays into a schema clip table with `clipCatalog`, which reads the bank's `anim.bin` from the mirrored archive under `public/dst/data` (`tools/profile/anim-bin.mjs`):

- `clips`: every clip of the bank, with the facings it covers and its frame count;
- `clipsNotInBank`: clips the Lua plays that the bank lacks, with where;
- `dynamicClips`: computed clips.

Generation and `--check` fail when a clip the Lua plays lacks a facing that the Transform face mode needs. TS reads clip names from the table, so a clip missing from the bank does not compile. Two ways do this:

- `CONFIG.clips.hit.name` in `furniture_chairs.ts`;
- the clip type `keyof typeof MOONDIAL_CONFIG.clips`, which `SGmoondial.ts`'s template-built names must match.

## Moondial

```sh
pnpm extract:lua --prefab moondial
pnpm extract:lua --prefab moondial --check
node tools/lua-extractor/pighead.mjs --prefab moondial --scaffold onmoonphasechagned
```

The moondial profile records the constructor on the client and in each of the five master moon phases. Its schema supplies the split bank/build assets, initial animation, tags, collider and deploy radii, minimap settings, hammer work, reflection symbols, phase light, and the clip table of fn and SGmoondial: the 31 clips of the moondial bank, with `wax_to_new` and `wane_to_full` listed as not in the bank. The trace includes the altar and ghost gestalter registrations for later ports.

## Wood chair

```sh
pnpm extract:lua --prefab wood_chair
pnpm extract:lua --prefab wood_chair --check
pnpm extract:lua --prefab wood_chair --scaffold OnChairBurnt
```

The profile runs `prefabs/furniture_chairs.lua` with `util.lua` and `prefabutil.lua` loaded, because the file calls `shallowcopy`, `MakePlacer` and `MakeDeployableKitItem` while it builds its list. It records the client and two MasterSim seeds. The sandbox's `SpawnPrefab` runs the constructor of a prefab the same file returns, so the trace includes `wood_chair_back` and its `entity:SetParent`. The two seeds draw different `MakeSmallPropagator` values. The config checks that both fall in the `small` preset's ranges instead of copying them.

The first MasterSim scenario also records skins (`skins: true` on a scenario). The sandbox loads `prefabskin.lua` and `prefabs/skinprefabs.lua`. For each skin whose `base_prefab` is the recorded prefab, it constructs a fresh entity and runs the skin's own `init_fn`, as the engine applies a skin after `fn`. The recording keeps only the operations from `init_fn` in `recording.skins`, together with the children that construction spawned, so the main trace stays the same. For `wood_chair`, each init_fn must:

- `SetSkin(<skin build>, "wood_chair_chair")` the chair;
- `OverrideItemSkinSymbol` the back's symbols from the same build, passing the chair's GUID.

Every skin must override the same back symbols, and any other operation is an error. Each skin build is mirrored as `anim/dynamic/<build>.zip`.

`wood_chair.schema.ts` supplies the bank/build archives of the chair and its back, the idle clip, the four facings, the final offsets and hidden layers of the chair and its back, the skins and the back's skin symbols, the bank's clips (`idle`, `hit`, `place` in four facings, `burnt` in eight), with `rocking_pre` / `rocking_loop` / `rocking_pst` listed as played only by the rocking-chair branches and absent from this bank, the tags, collider and deploy radii, `inspectable.nameoverride`, `savedrotation.dodelayedpostpassapply`, hammer work, haunt cooldown and burn settings. `localContracts` types the animation helpers and the nested `fn` / `backfn`, which no registration records. The rocking-chair branches (`OnSyncChairRocking`, `OnBecomeSittable`) and the back's client-only `OnEntityReplicated` are not recorded for this ID.

The CLI writes the recorded skins into `animatedBuildings.wood_chair.skinArchives` in `packages/prefab/src/definitions.json`. The skin import, the save converter and the building placer all read that row, and `--check` fails when the row and the recording differ. The skins' `clear_fn` (`wood_chair_clear_fn`) is not recorded.

### `glasscutter`

The client and MasterSim record the same ground declarations. The MasterSim scenarios run unskinned and skinned equip and unequip, attack callbacks with representative targets, and the original floater's bank swap and child ripple setup. The schema reads the weapon, swap symbols, skins, equip sound and ripple definitions from these recordings. Clip tables come from the mirrored ground, float and ripple banks. The generator writes the allowed skins and durability bounds to `definitions.json` for the save converter.

The held-item profiles (`glasscutter`, `multitool_axe_pickaxe`) also write `ground` to their `equipment` row: the archive and swap archive, bank, idle clip, loop, tags and floater, from `held-item.mjs`'s `heldItemGround`. `groundItems.ts` applies every row that has one over the catalog's ground art, so the next recorded item needs only its profile's catalog row. Its module passes its schema to `recordedFloatingArt` for `bindItemWorld`'s floating art.


### `lightninggoat`

The scenarios charge, save, load and discharge it, and replay `SGlightninggoat` and `lightninggoatbrain` for one goat.
`--unexecuted` lists `RetargetFn`, `KeepTargetFn`, `IsChargedGoat`, `OnAttacked` and `onspawnedforhunt`, which run in its
scenes (`lightninggoat-scenes.mjs`). `standard-combat`, `standard-freeze` and `standard-ignite` are recorded, and the last
stands for `fire`; `blast` and `sinking` do not apply. Nothing enters `taunt` in the game: its replay does. Lua 290-294 of
`SGlightninggoat.lua` never runs, as `AddSleepStates` reads `starttimeline`, not `startsleeptimeline`. The salt lick
(`AnchorToSaltlick`) and the corpse states are not reached: no scene has a salt lick or a rift.

`lightninggoatReplay.test.ts` and `lightninggoatScenes.test.ts` in `packages/prefab/tests` hold the port to them. The
raincoat is not ported: who wears it there wears an `eyebrellahat`, which insulates as well.

```sh
pnpm extract:lua --prefab lightninggoat --scaffold setcharged --state-drafts   # or any function of the schema
pnpm extract:lua --scene lightninggoat --scaffold 'prefabs/lightninggoat.lua#OnAttacked' --state-drafts
pnpm extract:lua --prefab lightninggoat --scaffold 'stategraphs/SGlightninggoat.lua#State:attack' --state-drafts
pnpm extract:lua --prefab lightninggoat --scaffold 'brains/lightninggoatbrain.lua#LightningGoatBrain:OnStart' --state-drafts
```

### `nightstick`, `nightstickfire`

The morning star is a held item (`held-item.mjs`) whose scenarios record the setters, the skinned and unskinned equip
callbacks, the float and the mannequin. What `--unexecuted` lists runs in scenes: `onpocket`, `onremovefire`,
`OnRemoveEntity`, `onfuelchange` and `onattack` in its own (`nightstick-scenes.mjs`), `CalcBatteryChargeMult` and
`OnBatteryUsed` in `battery-charges` of `winona_battery_low`. Of the standard scenes `sinking` applies; it has no
`workable`, `propagator` or `health`. `nightstickfire` is the light it puts on its wearer, a prefab without art.

```bash
pnpm extract:lua --prefab nightstick --scaffold onequip --state-drafts   # or any function of the schema
pnpm extract:lua --prefab nightstickfire --scaffold fn --state-drafts
pnpm extract:lua --scene nightstick --scaffold 'prefabs/nightstick.lua#onfuelchange' --state-drafts
```


## Multitool axe-pickaxe

The `multitool_axe_pickaxe` profile loads `prefabs/axe_pickaxe.lua`. It records the client, unskinned MasterSim, and a
skinned MasterSim scenario that runs the real floater bank swap and ripple setup. The equipment skin, two work
actions, consumption, tough-work flag, shadow level, and clip tables come from the traces and mirrored animations.

## Brightshade smasher (`pickaxe_lunarplant`)

The `pickaxe_lunarplant` profile loads `prefabs/pickaxe_lunarplant.lua`. The item has no stategraph or brain, so
`--declarations` and `--replay` do not apply. skinprefabs.lua has no skin for it (the `skins: true` scenario records
none), and its one build holds both the ground clips and the held `swap_pickaxe_lunarplant`, so `held-item.mjs` takes
a single archive and no skinned recording. Its scenarios:

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | not MasterSim | Bank/build/idle, the four pristine tags, the floater and `isbroken` net bool; `SetIsBroken(false)` declares the `med` float with bank swap `-13`. |
| `master` | `equip.hat: lunarplanthat`, then the owner's `ownerEvents`: head unequip, hat equip, another head item, hat again, a body unequip | Finiteuses 600 (HAMMER 1, MINE `HAMMER_USES / PICKAXE_USES`), tool HAMMER / MINE 4/3 with tough work, weapon 32.5, planar 10, `shadow_aligned` ×1.1, `lunarplant` forge material. `SetBuffEnabled` toggles weapon damage between 32.5 and ×1.1 and the `setbonus` planar bonus +5 on each head change; the body unequip leaves it, and `onunequip` (`SetBuffOwner(nil)`) drops it. |
| `master-broken` | `equippable:IsEquipped()` false; finiteuses' onfinished, then forgerepairable's onrepaired | `_onbroken` → `OnBroken`: removes equippable, tool and weapon, plays `broken`, the `small` float with bank swap `-8` to `swap_pickaxe_BROKEN_FORGEDITEM_float` and default bank/anim `pickaxe_lunarplant`/`broken`, tag `broken`, nameoverride `BROKEN_FORGEDITEM`. `OnRepaired` re-adds the three components, plays `idle`, restores the float and clears the tag and nameoverride. |
| `master-floating` | the real floater | `floating_items` `left` frame 13 with `swap_spear` from `swap_pickaxe_lunarplant`, and both ripples. |

`clips` holds `idle` and `broken` from the mirrored bank; `clipsNotInBank` and `dynamicClips` are empty. The equipment
row in `definitions.json` carries `keepsDepleted: true`, because `_onbroken` replaces finiteuses' removal, and
`useStep` 1/11: the smallest 1/n that makes every recorded consumption whole (a mine wears 25/11).

Not recorded: the skin branches of `onequip`/`onunequip` (no skin exists); `_onbroken` while equipped
(standardcomponents.lua:1853-1860, the owner's `inventory:Unequip` and `GiveItem`); the client's `isbrokendirty`
listener; the broken floating art through the real floater (the floater replays settings before the steps, so the
broken swap data comes from `SetIsBroken(true)`'s recorded arguments); and `lunarplant_tentacle_weapon`, whose
`OnAttack` spawns `lunarplanttentacle` only for an owner with the `wormwood_allegiance_lunar_plant_gear_2` skill
(components/lunarplant_tentacle_weapon.lua:1-4).

## Brightshade bomb (`bomb_lunarplant`)

The `bomb_lunarplant` profile loads `prefabs/bomb_lunarplant.lua`, which returns the item and
`bomb_lunarplant_explode_fx`. Neither has a stategraph or brain, so `--declarations` and `--replay` do not apply to it;
the player's `throw` state is recorded in the `wilson` profile (`replay-throw*`). skinprefabs.lua has no skin for it.

```sh
python3 packages/prefab/scripts/import-ground-items.py --check
pnpm extract:lua --prefab bomb_lunarplant
pnpm extract:lua --prefab bomb_lunarplant --unexecuted
pnpm extract:lua --prefab bomb_lunarplant --scaffold onthrown
pnpm extract:lua --state-drafts --scaffold components/complexprojectile.lua
pnpm extract:lua --prefab wilson --scaffold 'stategraphs/SGwilson.lua#State:throw'
pnpm extract:lua --prefab bomb_lunarplant --check
```

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | not MasterSim | Bank/build/`idle`, the five pristine tags, the reticule fields and the `small` float (offset 0.1, scale 0.8). |
| `master` | `skins: true`, equip and unequip | Speed 15, gravity -35, launch offset (.25, 1, 0), weapon 0 damage at range 8 / 10, `equipstack`, launch haunt, the held symbol `swap_bomb_lunarplant`; no skins. |
| `master-floating` | the real floater | Both ripples. |
| `master-thrown` | `complexprojectile:Launch((6, 0, 0), player)`, then `fly: 60` through the real component, `explosive` and `planardamage`; a creature, another player and a boulder in the blast | 27 `SetMotorVel` calls from (6.94, 13.30, 0) down to (6.94, -17.03, 0), landing at x 6.26. `GetAttacked(inst, 0, nil, nil, { planar = 200 })` and `SuggestTarget(player)` on the creature, the other player skipped, `WorkedBy(inst, 10)` on the boulder, `Remove`, then the explosion fx at the landing point. |
| `master-thrown-creature` | the same launch by a `monster` | Not PvP: the player in the blast is attacked. |
| `master-spin` / `client-spin` | the launch's periodic task to its end / `spinticksdirty` | `UpdateSpin` from 3 ticks to 30, where the task cancels itself at .6. |
| `explode-fx-client` / `explode-fx` | the fx prefab, its 0-second task | `used`, two symbols with bloom and light override 1, `sleepcloud_pre` from `sleepcloud`, the explode sound, removed on animover. |

`clips` holds `idle`, `spin_idle`, `spin_loop` and `used`; `clipsNotInBank` and `dynamicClips` are empty.
`--unexecuted` lists the skin branches of `onequip` / `onunequip` (bomb_lunarplant.lua:42-44, 56-57; no skin exists)
and `ReticuleTargetFn` (153-166; a controller's reticule).

The recorder additions other profiles can use: `complexprojectile` in `sourceComponents` runs the original component,
`{ fly: n }` advances its owner n ticks (periodic task, component updates, then the motor moves it along +x), and
`entity:<tag>,...` is a real recorded entity with those tags as a call argument.

## Bee queen (`beequeen`, `beeguard`, `honey_trail`)

The three profiles share the `army: true` replay adapter (`runtime/replay-world.lua` `bee_army`): an entity with
`guard: { offset, frozen, asleep }` is a beeguard for the original `commander.lua`, one with `queen: {}` is a commander
for a recorded guard, and `lastAttacked` is what `combat:GetLastAttackedTime` answers.

```bash
pnpm extract:lua --prefab beequeen --declarations
pnpm extract:lua --prefab beequeen --replay
pnpm extract:lua --prefab beequeen --state-drafts --scaffold 'stategraphs/SGbeequeen.lua#State:focustarget_loop'
pnpm extract:lua --prefab beequeen --state-drafts --scaffold prefabs/beequeen.lua
pnpm extract:lua --state-drafts --scaffold components/commander.lua
pnpm extract:lua --prefab beeguard --state-drafts --scaffold prefabs/beeguard.lua
pnpm extract:lua --prefab honey_trail --state-drafts --scaffold prefabs/honey_trail.lua
```

`beequeen` scenarios, each on the MasterSim from tick 150:

| Scenario | Input | Result |
| --- | --- | --- |
| `flee` | no player | calls guards, wanders, after 15 s `flyaway` and `Remove` |
| `engage` | a player at 12, then 3 | `spawnguards`, `screech`, chase, `attack` |
| `sting`, `honey` | `doattack`; `locomotor` walk, `StopHoney` | sting frames, honey trails, their variations and scale |
| `phases` | `healthdelta` past .75, .5, .25 | `screech` and `SetPhaseLevel` each time |
| `reinforce` | `spawnguards` with three guards | the circle is dealt out anew |
| `focus`, `focus-creature` | `focustarget`, two players or one pig | targets split among guards; three rounds, or ended when the guards die |
| `wants` | `focustarget`, `spawnguards`, `screech`, `flee` while busy | done from `idle`, in its order |
| `hit` | `attacked`, `doattack` during it | attack from frame 10 of `hit` |
| `emerge` | `goToState emerge` | `screech`, then the guards woken and thawed |
| `sleep`, `sleep-interrupted`, `freeze`, `electrocute`, `death` | their events | `CommonStates` states; loot once and `ErodeAway` |
| `dodge` | attacked for 5 s by two players | walks off at `BEEQUEEN_DODGE_SPEED` |
| `offscreen`, `load` | asleep 10 s; saved `boost` | removed; the commander range shrinks by 4 a second |

`beeguard` replays `spawnin`, `attack`, `focus` (puffy, then calm), `formation`, `hit`, `walk`, `flee`, `flee-busy`,
`death`, `sleep`, `freeze`, `electrocute` and `offscreen`. The friendly bees of `book_bees` (`_friendid`, `follower`,
`TryToFindQueen`, `CheckBeeQueen`) and the stuck branch of `RetargetFn` are left to `--unexecuted`. `honey_trail` has no
stategraph: `master-trail1` to `master-trail7` play each variation in, hold it and play it out.

## Statue sketches (`sketch`)

The `sketch` profile loads `prefabs/sketch.lua`: `sketch` itself and the 44 `chesspiece_*_sketch` prefabs of its
`SKETCHES` table, whose insts are all `sketch`. There is no stategraph, brain or skin, so `--declarations` and
`--replay` do not apply.

```bash
pnpm extract:lua --prefab sketch
pnpm extract:lua --prefab sketch --unexecuted
pnpm extract:lua --state-drafts --prefab sketch --scaffold onload
pnpm extract:lua --state-drafts --scaffold components/craftingstation.lua
pnpm extract:lua --prefab sketch --check
```

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client`, `master` | Construction of `sketch` | bank/build `blueprint_sketch`, `idle` once; `sketchid` 1 and no name of its own. |
| `specific-client`, `chesspiece_*` (44) | Construction of each row's prefab | Its `sketchid`, name, image when the row has one, recipe and `sketchitem`. |
| `load-item`, `-item-image`, `-unknown-item`, `load-empty` | `OnLoad` with `sketchitem` | The row, or the first one. |
| `load-id`, `load-name`, `load-unknown-name` | `OnLoad` with `sketchid`, or without data | The row by number or by the saved name; `onsave` no longer writes such a record. |

`--unexecuted` lists nothing. `clipsNotInBank` and `dynamicClips` are empty.

## Bundling wrap blueprint (`bundlewrap_blueprint`)

The `bundlewrap_blueprint` profile loads `prefabs/blueprint.lua` with the original recipes, strings, `teacher`,
`erasablepaper` and, for the haunts, `hauntable`. It registers `MakeSpecificBlueprint("bundlewrap")` and
`MakeAnyBlueprint`, whose insts are both `blueprint`. There is neither a stategraph nor a brain, so `--declarations` and
`--replay` do not apply. `AllRecipes` is walked in name order, so that a seed always picks the same recipe.

```bash
pnpm extract:lua --prefab bundlewrap_blueprint
pnpm extract:lua --prefab bundlewrap_blueprint --unexecuted
pnpm extract:lua --state-drafts --prefab bundlewrap_blueprint --scaffold OnHaunt
pnpm extract:lua --state-drafts --scaffold components/teacher.lua
pnpm extract:lua --state-drafts --scaffold components/erasablepaper.lua
pnpm extract:lua --prefab bundlewrap_blueprint --check
```

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client`, `master` | Construction of the specific blueprint | bank/build `blueprint_rare`, `idle` once; "Bundling Wrap Blueprint"; saves `recipetouse` and `is_rare`. |
| `teach` | A learner who does not know it | `UnlockRecipe`, `learnrecipe`, the blueprint removed, `true`. |
| `teach-known`, `teach-cantlearn`, `teach-no-recipe` | | `false` with `KNOWN`, `CANTLEARN`, or no reason and the blueprint removed. |
| `status`, `any-status` | `getstatus` | `RARE`, `COMMON`. |
| `load-rare`, `any-load-common`, `-rare`, `-unknown`, `-empty` | `OnLoad` | Name, art and image; a rare one loses `burnable` and `propagator`; an unknown recipe is "Unknown Blueprint". |
| `any`, `any-seed`, `any-unknown`, `any-known`, `any-cantlearn` | `MakeAnyBlueprint` by what the players know | A random recipe, an unknown one first. |
| `haunt-common`, `-missed`, `-known`, `haunt-rare` | A haunt's roll and haunter | Launched each time; the first alone takes another of 256 recipes. |

`--unexecuted` lists `blueprint.lua:174-175`, the client's return from `MakeAnyBlueprint`, and `230-231`, the name of a
specific blueprint that is not rare, which `bundlewrap` never is. `clipsNotInBank` and `dynamicClips` are empty.

## Beefalo bell (`beef_bell`)

The `beef_bell` profile loads `prefabs/beef_bell.lua` with the original `leader`, `useabletargeteditem` and
`migrationpetowner` components. The bell has neither a stategraph nor a brain, so `--declarations` and `--replay` do not
apply to it; the player's `use_beef_bell` is replayed by `wilson`, and the beefalo's side of the bond by `beefalo`.
`shadow_beef_bell`, the file's other prefab, is out of scope.

```bash
pnpm extract:lua --prefab beef_bell
pnpm extract:lua --prefab beef_bell --unexecuted
pnpm extract:lua --state-drafts --prefab beef_bell --scaffold OnUsedOnBeefalo
pnpm extract:lua --state-drafts --scaffold components/useabletargeteditem.lua
pnpm extract:lua --state-drafts --scaffold components/migrationpetowner.lua
pnpm extract:lua --state-drafts --scaffold 'stategraphs/SGwilson.lua#State:use_beef_bell'
pnpm extract:lua --prefab wilson --replay
pnpm extract:lua --prefab beef_bell --check
```

The `{ fixture: '<lua chunk>' }` step runs a chunk with the entity and the `argument` lookup, to give a stub entity the
answers a scenario needs; writes made by the chunk itself are not recorded.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client`, `master` | Construction, `skins: true` | bank/build `cowbell`, `idle1` once; skin `cowbell_round` with its linked image. |
| `bond` | Use on a beefalo, put away, stop | `AddFollower`, tag `nobundling`, image `beef_bell_linked`, `idle2` looping, `inuse_targeted`; stopping cleans up three times, since dropping the follower calls `StopUsingItem` again. |
| `bond-load` | A use without a user | Bonds a dead beefalo, and beside another linked bell. |
| `use-already-used`, `use-other-target`, `use-other-bell` | | `false` with `BEEF_BELL_ALREADY_USED`, `BEEF_BELL_INVALID_TARGET`, `BEEF_BELL_HAS_BEEF_ALREADY`. |
| `use-dead` | | `false` without a reason. |
| `carry`, `carry-unlinked`, `carry-backpack` | A linked bell is put in an inventory or backpack | Another linked bell is dropped: `DropItem(bell, true, true)` by a player, `DropItem(bell)` by a backpack. |
| `beefalo-gone` | `leader.onremovefollower` | The use stops and the bell is cleaned up. |
| `save`, `load`, `load-empty` | | `beef_record` and `clothing`; loading spawns the record and bonds it. |
| `despawn`, `despawn-ridden`, `despawn-dead` | `player_despawn` | The beefalo is marked, made invincible and told to `despawn`, once its rider has dismounted; a dead one is left. |

`beefalo` records `master-bell`, `-used`, `-far`, `-near` and `-despawn`. `wilson` records `replay-bell`, `-skinned`,
`-refused`, `-interrupted` and `-stop`.

`--unexecuted` lists `OnPutInInventory`'s early return (beef_bell.lua:129-130) and `shadow_beef_bell` alone: 64-65,
90-95, 176-184, 201-240, 273-303, 327-328, 380-423. `clipsNotInBank` and `dynamicClips` are empty.

## Bee queen hive (`beequeenhivegrown`)

The `beequeenhivegrown` profile loads `prefabs/beequeenhive.lua` with `strings`, `componentutil` (`TryLuckRoll`) and
`physics` (`LaunchAt`). The hive has no stategraph, brain or original skin, so `--declarations` and `--replay` do not
apply; the scenarios below replay `OnWorked` and `OnHiveRegenTimer` through the original `workable` and `timer`.

```sh
pnpm extract:lua --prefab beequeenhivegrown
pnpm extract:lua --prefab beequeenhivegrown --unexecuted
pnpm extract:lua --state-drafts --prefab beequeenhivegrown --scaffold OnWorked
pnpm extract:lua --state-drafts --prefab beequeenhivegrown --scaffold OnHiveRegenTimer
pnpm extract:lua --prefab beequeenhivegrown --check
```

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` / `master` | construction; `skins: true` on the master | Bank/build `bee_queen_hive`, `large`, layers `honey0`–`honey2` hidden, scale 1.4, obstacle 1.9, HAMMER 16/16 with `savestate`, work haunt (cooldown 3); no skins. |
| `work-honey`, `work-honeycomb`, `work-no-loot` | one work by a living player, every roll .3 / .005 / .6 | `hive_hit`, `large_hit` then `large` once, `honey_splash`; honey / honeycomb / nothing launched from radius 1 at height 3.5; `hiveregen` 120 s. |
| `work-no-queen`, `work-queen` | 11 works leaving 5, rolls .9 / .5 against 1 - 5/12 | .9: honey level 0 and the timer. .5: not workable, no timer; after `large_hit` the hive is removed and `beequeen` targets the player and enters `emerge`. |
| `work-out` | 16 works | Back to 1 work, still workable. |
| `work-other`, `work-ghost` | a monster / a player ghost | The hit and the timer without rolls or loot. |
| `regen` | 2 works, then the timer's own tasks at 120 s and 30 s | 15: `transition` then `large`, level 2 until 10 frames later, level 3. 16: no clip, no further timer. |
| `regen-asleep`, `regen-other-timer`, `regen-hit` | asleep / another timer's name / 6 more works during the transition | Level 3 at once without clips / nothing / the pending level is cancelled and level 0 shown. |
| `load-16`, `-14`, `-12`, `-9`, `-1` | `workable:OnLoad`, then `inst.OnLoad` | Honey level 3, 2, 1, 0, 0. |

`clipsNotInBank` and `dynamicClips` are empty. `--unexecuted` lists, beside the functions of the `beequeenhive` base
(growth, `EnableBase`, `OnQueenRemoved`, `OnBase*`, `Base*`, `base_fn`; the [next profile](#bee-queen-hive-base-beequeenhive) runs them):

- `CreatePhysicsEntity`, `OnPhysRadDirty`, `OnCleanupPhysTask`, `PushPhysRad` (23-71): the growing hive's push, which only
  the base starts and which a client answers.
- `DoSpawnQueen` 151-155: `hivebase`, which the base sets; recorded by the `beequeenhive` profile.
- `OnWorked` 174-175: the early return of a hive that is not workable, which the original `workable:WorkedBy` never calls.

A living call argument takes components too: `entity:<tag>,...:<component>,...` (`entity:player:health`) adds them and a
`Transform`, with their queries in the scenario's `queries`.

## Bee queen hive base (`beequeenhive`)

The same Lua file and modules. The base spawns `beequeenhivegrown`, which runs its own constructor `fn`; `beequeen` is a
stand-in with a combat, an sg and `Remove`. `workable`, `timer` and `entitytracker` run their own Lua. There is no
stategraph, brain or skin, so `--declarations` and `--replay` do not apply.

```sh
pnpm extract:lua --prefab beequeenhive
pnpm extract:lua --prefab beequeenhive --unexecuted
pnpm extract:lua --state-drafts --prefab beequeenhive --scaffold OnHiveGrowthTimer
pnpm extract:lua --state-drafts --prefab beequeenhive --scaffold base_fn
pnpm extract:lua --prefab beequeenhive --check
```

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` / `master` | construction, status and name | `hole_idle` on `LAYER_BACKGROUND` 3, honey level 0, capsule .9 without giants; `firsthivegrowth` 10 s; "Honey Patch", no status. |
| `grow-first`, `-asleep` | the timer, then three `animover` | Base hidden, inactive and off the map. Hive: hole→small→medium→large, capsules .9 / 1.5 / 1.9, honey 1, 2 after 4 frames, 3 after 7; workable at the end. Asleep: full size at once. |
| `hive-removed`, `grow-short`, `-asleep` | the hive's `Remove`, then the timer | The base is back, `shorthivegrowth` 10 s; the next hive has 1 work, `hiveregen` 240 s and no honey. |
| `queen`, `queen-fled` | 11 works and a roll of .5; her `Remove` | The queen is tracked and no growth runs; when she goes, `shorthivegrowth`. |
| `queen-killed`, `-asleep` | `queenkilled` before her `Remove`, then each timer | `queenkilled` saved; `hivegrowth1`, `2` and `hivegrowth` of 3200 s; `small` and `medium` on `LAYER_WORLD`, status `GROWING`; the hive starts at `grow_medium_to_large`. |
| `other-timer` | another timer's name | Nothing. |
| `load`, `load-queenkilled`, `load-hivegrowth*`, `load-shorthivegrowth` | `OnLoad` with those timers | The stage's clip, layer, capsule and honey; `queenkilled` starts `hivegrowth1`. |
| `post-pass`, `-hive`, `-queen` | `OnLoadPostPass` over what is tracked, then its `Remove` | The base is held back again and answers the removal. |

`clipsNotInBank` and `dynamicClips` are empty. `--unexecuted` lists the hive's own functions (`CalcHoneyLevel`,
`RefreshHoneyState`, `OnHiveRegenTimer`, parts of `OnWorked` and `fn`; recorded by `beequeenhivegrown`) and
`OnCleanupPhysTask` (58-61), which clears the net value a client reads.

Recorder additions other profiles can use: a step's `on` runs it on the last `SpawnPrefab` child of that name, and
`removeEvents: true` makes an entity's `Remove` run the `onremove` listeners other entities registered on it.

## Forge repair kit (`lunarplant_kit`)

The `lunarplant_kit` profile loads `prefabs/forge_repair_kits.lua`, which builds three kits from `MakeKit`; the
recorded prefab is `lunarplant_kit`. It has no stategraph or brain, so `--declarations` and `--replay` do not apply.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | not MasterSim | Bank/build `lunarplant_kit`, `idle`, the `small` float (offset 0.2, scale 1.4/1/1) with no bank swap, `scrapbook_specialinfo` `LUNARPLANTKIT`. |
| `master` | `skins: true`; forgerepair's onrepaired with a `pickaxe_lunarplant` target and a doer | Stack size `STACK_SIZE_LARGEITEM` (10), forge material `lunarplant`, launch haunt, no skins; `OnRepaired` pushes `repair` to the doer. |
| `master-floating` | the real floater | Both ripples. |

The recorder's `doer` argument now also records `PushEvent`. `clips` holds `idle`; `clipsNotInBank` and
`dynamicClips` are empty. `--unexecuted` lists only the `voidcloth_kit` scrapbook branch
(forge_repair_kits.lua:28-29). Not recorded: `forgerepair:OnRepair` itself (a component method, ported from
components/forgerepair.lua) and the other two kits.

## Wooden oar

The `oar` profile records the client and two MasterSim seeds from `prefabs/oar.lua`. It captures both skin initializers, the unskinned and skinned equipment callbacks, and the two attached ripples from the original floater. The oar keeps its own bank in the ocean. Its schema includes the small propagator preset and the clip tables for the oar and each ripple bank. The generated equipment row supplies the save converter with the durability bound and allowed skin archives.

## Sewing mannequin

```sh
python3 packages/prefab/scripts/import-building-skins.py --prefab sewing_mannequin --base-only
pnpm extract:lua --prefab sewing_mannequin
python3 packages/prefab/scripts/import-building-skins.py --prefab sewing_mannequin
pnpm extract:lua --prefab sewing_mannequin --check
pnpm extract:lua --prefab sewing_mannequin --scaffold OnActivate
```

The profile runs `prefabs/sewing_mannequin.lua` with `util.lua`, `prefabutil.lua` (`MakePlacer`) and `fonts.lua` (the talker's `TALKINGFONT`) loaded. It records the client and two MasterSim seeds; the first also records skins. The recorder accepts `DynamicShadow:SetSize`, `hauntable:SetHauntValue`, and the field-configured `talker`, `stageactor`, `inventory`, `trader` (`SetAbleToAcceptTest`), `activatable`, `colouradder` and `bloomer`. The two seeds draw different `MakeMediumPropagator` values, which the config checks against the `medium` preset's ranges before writing the preset.

`sewing_mannequin.schema.ts` supplies the archive, bank and build, idle clip, four facings, hidden layers, tags, deploy radius, shadow size, minimap icon, talker settings, scrapbook fields, the component list, inventory `maxslots`, the trader's `deleteitemonaccept` / `acceptnontradable`, hammer work, `activatable.quickaction`, `savedrotation.dodelayedpostpassapply`, burn and haunt settings, the listened events, the skin `sewing_mannequin_an` and the clip table: `burnt`, `hit`, `idle`, `place`, `swap` in four facings and `placer` in eight, with nothing played outside the bank and no dynamic clips. `localContracts` types `has_any_equipment`, `CanSwap`, `become_inactive` and `fn`, which no registration records. No scenario runs a callback, so all 16 local functions are listed by `--unexecuted`. The CLI writes the archive, idle clip and skins into `animatedBuildings.sewing_mannequin` in `packages/prefab/src/definitions.json`.

## Ice Flingomatic (`firesuppressor`, `snowball`)

`firesuppressor` records its client and MasterSim constructors, its warning light (`firesuppressor_glow`) and its placer.
`master` keeps stand-ins of the components and runs each callback by itself, `master-skinned` the fuel meter of a skin, and
`master-graph` replays `SGfiresuppressor` through all its states with the original `machine`, `fueled`, `firedetector` and
`workable`. `snowball` records the projectile of `prefabs/waterprojectiles.lua`. There is no brain.

```sh
python3 packages/prefab/scripts/import-building-skins.py --prefab firesuppressor --base-only
pnpm extract:lua --prefab firesuppressor
pnpm extract:lua --prefab snowball
python3 packages/prefab/scripts/import-building-skins.py --prefab firesuppressor
pnpm extract:lua --scaffold components/firedetector.lua --state-drafts
pnpm extract:lua --scaffold prefabs/firesuppressor.lua --state-drafts
pnpm extract:lua --prefab firesuppressor --scaffold 'stategraphs/SGfiresuppressor.lua#ToggleWarningSound' --state-drafts
pnpm extract:lua --prefab firesuppressor --scaffold 'stategraphs/SGfiresuppressor.lua#PlayWarningSound' --state-drafts
# One of turn_on, turn_off, idle_on, idle_off, light_on, light_off, idle_light_on, turn_on_light, spin_up, shoot, spin_down, place, hit.
pnpm extract:lua --prefab firesuppressor --scaffold 'stategraphs/SGfiresuppressor.lua#State:shoot' --state-drafts
```

What no scenario runs is run by a scene (`SpreadProtectionAtPoint` and the sleeping branch of `OnFindFire`, `TurnOff`, `oninit`,
the fade of the light) or cannot run: the prefab has no `burnable`, so `onhammered`, `onsave` and `onload` never meet a burnt or
burning one, nothing passes `instant` to `TurnOn` or `TurnOff`, so `idle_on` is never told of an emergency, and no code enters
`place`.

## Winona's Spotlight (`winona_spotlight`, `winona_spotlight_item`)

`winona_spotlight` records its client and MasterSim constructors, its head (`winona_spotlight_head`) and the placer of its
item. The `master-*` scenarios keep stand-ins of the components and run the callbacks by themselves; what the light does over
time runs with the original components and `winona_battery_low` in `winona-spotlight-scenes.mjs`. `winona_spotlight_item`
records the folded item, with its own fire and sinking. There is no stategraph and no brain.

```sh
python3 packages/prefab/scripts/import-building-skins.py --prefab winona_spotlight --base-only
pnpm extract:lua --prefab winona_spotlight
pnpm extract:lua --prefab winona_spotlight_item
python3 packages/prefab/scripts/import-building-skins.py --prefab winona_spotlight
pnpm extract:lua --scaffold prefabs/winona_spotlight.lua --state-drafts
pnpm extract:lua --scaffold components/circuitnode.lua --state-drafts
pnpm extract:lua --scaffold components/powerload.lua --state-drafts
pnpm extract:lua --scaffold components/portablestructure.lua --state-drafts
# One function, with what its scenes did not run marked.
pnpm extract:lua --scene winona_spotlight --scaffold 'prefabs/winona_spotlight.lua#UpdateTarget' --state-drafts
```

What neither a scenario nor a scene runs is the client's copy of a networked spotlight: `_DoEnableHeat_Client`,
`OnUpdateLightClient`, `OnLightDistDirty` and `OnHeadEntityReplicated`.

`winona_battery_low`, the generator that powers it, and `winona_battery_low_item`, the folded one, have their own profiles,
with their scenes in the same file. They cover its power, load, sounds, damage and fire, folding and unfolding it, and what
`components/battery.lua` asks of it. Its skills, and adding the shadow fuels they allow, are not recorded; `--unexecuted`
lists them.

```sh
pnpm extract:lua --prefab winona_battery_low
pnpm extract:lua --prefab winona_battery_low_item
pnpm extract:lua --scaffold prefabs/winona_battery_low.lua --state-drafts
pnpm extract:lua --scene winona_battery_low --scaffold 'prefabs/winona_battery_low.lua#UpdateCircuitPower' --state-drafts
```

## Stagehand

`stagehand` records the pristine client constructor and three MasterSim seeds. The MasterSim profiles include skins,
snow and lunar hail buildup symbols, and the standing collision declaration. `SGstagehand` and the default
`CommonStates.AddWalkStates` branch are scanned for the same bank. The schema also records clip durations for the
stategraph's game-time queue and the five skin IDs with their shared base-build overrides. To regenerate the art and
recording, run the following commands from the repository root.

```sh
python3 packages/prefab/scripts/import-building-skins.py --prefab stagehand --base-only
pnpm extract:lua --prefab stagehand
python3 packages/prefab/scripts/import-building-skins.py --prefab stagehand
python3 packages/prefab/scripts/import-stagehand-sounds.py
```


## Rabbit

`rabbit` records the pristine client constructor, four MasterSim construction scenarios and four replays.
The construction scenarios include seed 42 outside winter (with the
`attacked` event and `OnLoad`), seed 43 for the second `MakeSmallPropagator` draw, seed 44 in winter, where
`OnEntityWake` turns the rabbit white at once, the season's end schedules `BecomeRabbit` and `OnEntitySleep` cancels
it, and seed 47, where `restoredatafromtrap` with a `beardlingtime` runs `BecomeBeardling` and writes `beardsounds`.
`SGrabbit` and its `CommonStates.AddSleepStates` / `AddFrozenStates` clips are scanned for the `rabbit` bank. The
recorder accepts `AnimState:SetClientsideBuildOverride`, `SetClientSideInventoryImageOverride`, the `cookable` and
`perishable` setters, `inventoryitem` `SetOnPutInInventoryFn` / `SetOnDroppedFn`, `TheNet:GetServerGameMode`, a
component's `inst` (which `LootSetupFunction` reads), `PushEvent` on the entities `FindEntities` returns, the timer's
`GetTimeLeft` and the entity's `IsInLimbo`.

`rabbit.schema.ts` supplies the archive, bank, the normal, winter and beardling builds, four facings, the 30-clip table
and its `clipSeconds` (the logical AnimState's animover timing), tags, physics, the normal, winter and beardling sound
tables, run speed, diet, `inventoryitem` fields, health, perish time, loot, burnable / freezable / propagator /
hauntable settings, `HAUNT_PANIC_TIME_SMALL` and `BEARDLING_SANITY` / `DAPPER_BEARDLING_SANITY` for `IsCrazyGuy`. The schema also takes the brain's distance literals and priority period from
`rabbitbrain.lua`, and the hunter and bait filters from the recorded native queries.

The food replay places a planted carrot closer than the eligible bait. It records the original `DoAction` request,
`SGrabbit` eat timeout, `ACTIONS.EAT.fn` from `actions.lua`, and the original `Eater:Eat` removing the fixture food.
The held-bait replay changes ownership during `eat`. The original buffered action fails at the timeout and the
rabbit can resume its wander movement. The drop-and-hit replay invokes the registered inventory callback and
then pushes `attacked`. It traces both writes to `canbepickedup` as the rabbit enters and exits `stunned`.
The flee replay covers hunter selection, `run_pre`, an early animation event, looped running and the trapped state.
The scenarios supply open terrain, a fixed position and animation completion. Food starts within reach. The
integration test reuses these steps with the actual TypeScript inventory, stategraph and action path.

```sh
python3 packages/prefab/scripts/import-ground-items.py --check
pnpm extract:lua --prefab rabbit
pnpm extract:lua --prefab rabbit --declarations
pnpm extract:lua --prefab rabbit --replay
pnpm extract:lua --prefab rabbit --unexecuted
pnpm extract:lua --prefab rabbit --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab rabbit --check
```

### Rabbit prefab coverage

The following entries correspond to `--unexecuted` in `prefabs/rabbit.lua`. This list covers constructor and prefab
callbacks. `--replay` reports stategraph and brain execution separately.

| Lua location and branch | Port status |
| --- | --- |
| 50–71 `DoShadowFx` | Pending. The shadow-trap event and beardling FX are missing. |
| 96–104 `SetBeardlingLoot` | Pending. Insane viewer detection via the sanity replica is missing. |
| 106–116 `SetForcedBeardlingLoot` | Pending. Forced beardling transformation is missing. |
| 120–121 `BecomeRabbit` guard | Ported. Forced timer and health checks. |
| 132–133 `BecomeWinterRabbit` guard | Ported. Forced timer and health checks. |
| 142–144 `OnEnterLimbo` | Pending. Pausing the forced beardling timer on entry. |
| 146–148 `OnExitLimbo` | Pending. Resuming the forced beardling timer on exit. |
| 150–168 `OnTimerDone` | Pending. Timed return from the forced beardling form. |
| 171–173 `BecomeBeardling` pending task | Pending. `BecomeBeardling` itself is not ported; seed 47 only records `beardsounds`. |
| 177–178 `BecomeBeardling` dead guard | Pending. As above. |
| 181–185 `BecomeBeardling` running timer | Pending. As above. |
| 199–204 `OnForceNightmareState` | Pending. The `ms_forcenightmarestate` producer is missing. |
| 207–209 `OnIsWinter` pending task | Ported. Cancel the previous season task. |
| 224–226 `OnWake` pending task | Ported. Cancel the pending change before selecting the season build. |
| 233–234 `OnWake` normal season | Ported. Restore the normal build on wake. |
| 241–243 `OnSleep` pending task | Ported. Cancel the pending change and unregister the season watcher. |
| 248–254 `OnLoad` forced timer | Pending. Forced beardling save restoration. |
| 258–263 `SetBeardlingTrapData` | Pending. Trap data for the unported forced form. |
| 271–273 `CalcSanityAura` | Normal rabbit returns zero. The beardling and insane-viewer aura branches are pending. |
| 275–277 `GetCookProductFn` | Ported. `IsCrazyGuy(chef)` reads the chef's sanity component; no cooker calls `Cook` yet. |
| 279–281 `OnCookedFn` | Ported. Plays the beardling or own hurt sound. |
| 285–286 `LootSetupFunction` forced form | Pending. Forced beardling loot. |
| 287–288 `LootSetupFunction` viewer | Pending. Sanity replica and beardling loot. |
| 297–299 `OnAttacked` transformation event | Pending. The forced-form attack signal is missing. |
| 307–308 `OnAttacked` notification cap | Ported. Send the event to at most five nearby rabbits. |
| 313–315 `OnDropped` | Ported. The drop-and-hit replay verifies the stunned state and pickup flag. |
| 317–319 `getmurdersound` | Ported as `health.murdersound`; the incinerator plays it. The MURDER action is not ported. |
| 321–323 `getincineratesound` | Ported as `inst.incineratesound`, which the incinerator plays before `murdersound`. |
| 325–327 `drawimageoverride` | Pending. Inventory image override selected by the viewer's sanity state. |
| 411–412 Quagmire mode | Outside the DST survival world used here. |

## Canary

`canary` (`prefabs/birds.lua` `makebird("canary")`) records the pristine client constructor, three MasterSim
construction scenarios and six replays. Seed 42 pushes `attacked` (the 30-unit `bird` friends query on entity 0),
seed 43 takes the second `MakeSmallPropagator` draw and seed 44 runs `OnLoad` with a `toadstoolspawner` and
`gaslevel` 3 so `_gaslevel` is written. `SGbird` and its `CommonStates.AddSleepStates` / `AddFrozenStates` clips are
scanned for the `crow` bank; `SetTwoFaced` gives two facings (`right`, `left`). The recorder accepts
`Transform:SetTwoFaced`, `DynamicShadow:Enable`, `locomotor:EnableGroundSpeedMultiplier`, the `occupier` and
`halloweenmoonmutable` components, `lootdropper:AddRandomLoot`, `Physics:SetMotorVel` / `SetVel` / `SetActive`,
`HasAnyTag`, `inventoryitem:TryToSink`, and the replay entity's `DropDeathLoot`; the replay world's map answers
`IsPassableAtPoint` and `IsPointInWagPunkArenaAndBarrierIsUp`.

`canary.schema.ts` supplies the archive, bank and build, two facings, the clip table with `clipsNotInBank` (the lunar
and mutated clips) and `dynamicClips` (`idle`'s `pushanim` and `glide`'s start clip), `clipSeconds`, tags, physics,
shadow, sounds, `trappedbuild`, `flyawaydistance`, the brain's period and threat filter, the attacked-friends query,
random loot, diet, `inventoryitem` fields, cook product, health, murder sound, perish time, hit symbol, burnable /
freezable / propagator / hauntable / periodicspawner settings and the loaded gas level.

The replays start at tick 92: `GetTime()` is `GetTick() * FRAMES`, and one tick after 90 rounds 1 ulp below `FRAMES`, so
`glide`'s one-frame timeline would not fire. `replay-land` lands and plays `switch` from the idle timeout's .5 roll;
`replay-threat` puts a `scarytoprey` entity 3 units away so the brain pushes `flyaway` and the timeline removes the
bird; `replay-drop-hit` drops it into `stunned` and hits it into `hit` then `flyaway`; `replay-peck` (.65) pecks
twice, `replay-hop-trapped` (.75) hops until the clip ends and is trapped until it flies off, and
`replay-caw-death` (.95) caws and dies. The Lua SGManager handles an event the brain pushes on the next tick's
update, while the TypeScript graph enters at once; the integration test compares the TypeScript transition tick to
the Lua push tick and the removal gap to the Lua gap.

```sh
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab canary --check
pnpm extract:lua --prefab canary
pnpm extract:lua --prefab canary --declarations
pnpm extract:lua --prefab canary --replay
pnpm extract:lua --prefab canary --unexecuted
pnpm extract:lua --prefab canary --scaffold fn
pnpm extract:lua --prefab canary --scaffold 'stategraphs/SGbird.lua#@122:21'
pnpm extract:lua --prefab canary --scaffold 'brains/birdbrain.lua#ShouldFlyAway'
pnpm extract:lua --prefab canary --check
```

### Canary prefab coverage

The following entries correspond to `--unexecuted` in `prefabs/birds.lua`. The construction scenarios do not call
the callbacks below; the replays and the integration test do where noted.

| Lua location and branch | Port status |
| --- | --- |
| 13–15 `ShouldSleep` | Ported. `DefaultSleepTest` and not `flight`. |
| 29–30 `OnAttacked` friend cap | Ported. At most `maxnum` other birds get `gohome`. |
| 35–39 `OnTrapped` | Pending. `settrapsymbols` needs the trap's build override; `trappedbuild` is in the schema. |
| 41–44 `OnPutInInventory` | Ported. The drop-and-hit replay and the integration test cover it. |
| 46–48 `OnDropped` | Ported. Enters `stunned`. |
| 50–103 `ChooseItem`, `ChooseSeeds`, `SpawnPrefabChooser` | Pending. Player age and luck for the seed chooser; flying off only rolls the chance. |
| 107–177 gas, `OnCanaryOccupied`, `OnCanarySave` | Pending. `toadstoolspawner` and `birdpoisoned` are not ported; the save converter drops `gaslevel`. |
| 185–187 `halloweenmoonmutablefn` | Pending. Moon mutation. |
| 260–262, 290–291, 360–361, 419–421 `water_bank` | Not applicable. Only `puffin` passes a `water_bank` to `makebird`. |
| 314–316 `puffin` | Not applicable. |
| 320–321 `custom_loot_setup` | Not applicable. Only `puffin` sets one. |
| 391–396 `birdspawner` | Pending. `birdspawner` is not ported. |
| 409–413 `birdpoisoned` | Pending. As the gas row. |
| 430–434 `puffin_loot_setup` | Not applicable. |

## Straw bedroll

`bedroll_straw` (`prefabs/bedroll.lua` `bedroll_straw`, built on `common_fn("swap_bedroll_straw",
"swap_bedroll_straw")`) records the pristine client constructor and three MasterSim scenarios. The file sets no
stategraph and no brain, so the profile has no `declarations` or `replay`. Sleeping on the roll runs in the sleeper's
graph: `SGwilson.lua:1086` (the `SLEEPIN` ActionHandler calls `invobject:onuse` and goes to `bedroll`),
`SGwilson.lua:12270` (the `bedroll` state) and `components/sleepingbag.lua:61` / `:74` (`DoSleep`, `DoWakeUp`
calling `onwake`).

- `master` (seed 42) calls `inst.onuse` with a `sleeper` argument, an entity that records only its AnimState
  overrides, then `sleepingbag.onwake`. With no `finiteuses`, `onwake` takes one roll off the stack
  (`stackable:Get()`) and removes it.
- `master-seed` (43) takes `MakeSmallPropagator`'s second draw.
- `master-ocean` (44, `floating: true`) runs the real floater. `MakeInventoryFloatable` passes only `swap_data`, so
  the roll keeps its ground bank on water. The recording holds `SetFloatParams` and the parented
  `float_fx_front` and `float_fx_back` ripples.

`TUNING.LONG_BURNABLE` does not exist in `tuning.lua`. `MakeSmallBurnable` therefore takes its default
`SetBurnTime(10)`, which the schema records. The recorder accepts the floater's `SetSwapData` and the `sleepingbag`
component. A `call` step's arguments go through the same named-argument conversion as `field` and `run` (`self`,
`occupant`, `sleeper`, `point:` and `item:`).

`bedroll_straw.schema.ts` supplies:

- the archive, bank and build, the idle clip, and the bank's clip table;
- tags, physics, the floater size, offset, scale, swap data, float params and ripple effects;
- `scrapbook_specialinfo`, fuel value, the burnable / propagator presets and the launch haunt;
- the sleepingbag `health_tick` (0.5) and `sanity_tick` (2/3), the stack size;
- the sleeper symbol override `onuse_straw` writes.

```sh
pnpm extract:lua --prefab bedroll_straw
pnpm extract:lua --prefab bedroll_straw --unexecuted
pnpm extract:lua --prefab bedroll_straw --scaffold bedroll_straw
pnpm extract:lua --prefab bedroll_straw --scaffold common_fn
pnpm extract:lua --prefab bedroll_straw --scaffold onwake
pnpm extract:lua --prefab bedroll_straw --scaffold onuse_straw
pnpm extract:lua --prefab bedroll_straw --check
```

### Straw bedroll prefab coverage

| Lua location and branch | Status |
| --- | --- |
| 15–16 `onwake` `inst:Remove()` | Not applicable. `bedroll_straw` always has `stackable`. |
| 25–32 `onuse_furry` | Not applicable. `bedroll_furry` only, with its skin build. |
| 34–43 `temperaturetick` | Not applicable. `bedroll_furry` only. |
| 105–127 `bedroll_furry` | Not applicable. |

## Livingtree

The livingtree profile records the client and MasterSim constructors, snow and lunar hail appearance, standing and
stump fire and propagator presets, chop and fall callbacks, and the Hallowed Nights task registration. The schema
contains all clips in `evergreen_living_wood.zip`, their masks and frame counts, and the burnt chop duration used by the
game-time completion event. The factory and callbacks read this schema directly. Run the following commands in the
repository root with `DST_LUA_ROOT` set.

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab livingtree
pnpm extract:lua --prefab livingtree
pnpm extract:lua --prefab livingtree --check
python3 packages/prefab/scripts/import-livingtree-sounds.py
```

## Rabbit house

```sh
python3 packages/prefab/scripts/import-building-skins.py --prefab rabbithouse
pnpm extract:lua --prefab rabbithouse
pnpm extract:lua --prefab rabbithouse --check
pnpm extract:lua --prefab rabbithouse --scaffold onhit
```

The profile runs `prefabs/rabbithouse.lua`, which requires `worldsettingsutil.lua` and `prefabutil.lua` itself, with `util.lua` loaded. It records the client and two MasterSim seeds; the two seeds draw different `MakeLargePropagator` values, which the config checks against the `large` preset's ranges. The first MasterSim scenario records skins, the second runs the workable's `onhit`. The recorder accepts `spawner:Configure` / `CancelSpawning` and the `worldsettingstimer:AddTimer` that `WorldSettings_Spawner_SpawnDelay` adds.

`rabbithouse_init_fn` spawns the yule skin's `SKIN_FX_PREFAB` from another file. A profile's `prefabFiles` lists such files: the sandbox's `SpawnPrefab` also resolves the prefabs they return, and the clip scan covers their plays. The config checks that only `rabbithouse_yule` spawns a child, parented to the house with its `glow` symbol from the skin build, and records the child's bank, build, clip, light override, final offset, tags and `persists`. The glow bank `rabbithouse_glowfx` is only in the mirrored `dynamic/rabbithouse_yule.zip` (`glowfn` declares no assets), so the skin archives are mirrored before generation; the catalog row's skins must already match the recording.

`rabbithouse.schema.ts` supplies the archive, bank, build, looping idle clip, tags, obstacle radius, minimap icon, the disabled light's settings, the snow symbol, the skins, the house's clip table (10 clips of the `rabbithouse` bank) and the glow's (`idle`, `hit`), the component list, hammer work, spawner and world-settings timer configuration, lunar hail amounts, burn settings and haunt cooldown. No scenario runs the callbacks other than `onhit`, so 14 functions and `onhit`'s glow branch are listed by `--unexecuted`.

## Atrium rubble

```sh
python3 packages/prefab/scripts/import-rocks.py
pnpm extract:lua --prefab atrium_rubble
pnpm extract:lua --prefab atrium_rubble --check
```

The profile loads `strings.lua` and `componentutil.lua`, which defines `MakeRoseTarget_CreateFuel_IncreasedHorror`, and the recorder accepts `roseinspectable`'s two setters. It records four scenarios:

- the client;
- seed 42, which draws `animid` 2 and plays `idle2`;
- seed 50, which draws 1 and stays on `idle1`;
- an `OnLoad` of both saved fields.

The config checks both draws against the `math.random(2)` preset and writes the preset, not a seed's value.

A scenario's `inspections: n` calls `inspectable.getstatus` on the recorded entity and then on n - 1 fresh entities, and records each returned status. The six statuses `LINE_1` to `LINE_5` and then `LINE_1` give `storyLines`, which equals `NUM_STORY_LINES`. Only `OnSave` is left unexecuted.

The schema's clip table holds the bank's `idle1` and `idle2`. `SetAnimId`'s `"idle"..tostring(id)` is listed as a dynamic clip, and the config checks that every id in the preset names a bank clip.

## Hotspring

```sh
python3 packages/prefab/scripts/import-ground-items.py
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab hotspring
pnpm extract:lua --prefab hotspring
pnpm extract:lua --prefab hotspring --check
```

The profile records the client and nine MasterSim scenarios. A scenario's `steps` run in order on the recorded entity: instance calls, component calls, world-state changes, work callbacks, tasks, returned values and `OnSave`. `taskHandles: true` makes the recorder return handles from `DoTaskInTime` / `DoPeriodicTask`, so a callback's `Cancel` runs, and `spawnStubs` gives `SpawnPrefab` a bare entity for prefabs whose name starts with one of them. `master-cycle` takes one spring through every state; the config checks each state's status, heat and saved field. Only the bathing pool's occupant callbacks are unexecuted.

The clip scan binds the enclosing function's locals, so `sparkle_anim` and `glass_idle` are enumerated from `choose_anim_by_level`.

## Atrium fence

The atrium_fence profile records the client and three MasterSim seeds, including loaded shape, proximity and power
transitions. The recording validates the randomized shape and delay against Lua's presets. The source's
`NUM_SHAPES` bounds `tostring(inst.fenceid)` in the clip scan, so every idle, grow and shrink variant is audited
against the mirrored bank. Run these commands with `DST_LUA_ROOT` set.

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab atrium_fence
pnpm extract:lua --prefab atrium_fence
pnpm extract:lua --prefab atrium_fence --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab atrium_fence
```

## Walls

`walls` is the Lua file, not a prefab: `prefabs/walls.lua` returns nine `wall_<name>` prefabs, their items and placers.
One profile records the family; each scenario's `prefab` names the prefab it makes.

```sh
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab walls
pnpm extract:lua --prefab walls
pnpm extract:lua --prefab walls --check
```

The pose thresholds are read off `health.ondelta` at every 1% of health, and `position` steps sample the full pose at
several places. `clipDomains` gives the value of `resolveanimtoplay(...)` from the source's `anims` table. `broken_hit`
is listed in `clipsNotInBank`: the callbacks that build it run only above zero health. Scenarios can set `ground`
(`above` or `visual`) and `findEntities` entries with `position`, `hidden`, `placer` and `parented`.

## Trap starfish

`prefabs/trap_starfish.lua` registers `trap_starfish`, `dug_trap_starfish` and its placer; one profile records both.

```sh
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab trap_starfish
pnpm extract:lua --prefab trap_starfish
pnpm extract:lua --prefab trap_starfish --check
```

The `mine` component is a recorder stub whose `Reset`, `Spring`, `Explode` and `Deactivate` run the registered
callbacks; `Reset` records the value `SetTestTimeFn` returns. A scenario's `animationFrames` answers
`GetCurrentAnimationNumFrames`, `findEntities` entries with `attackable` give the snap a combat target, `taskAt` runs the
task due at a given time, and a `point:x,y,z` callback argument passes a `Vector3`. `on_anim_over`'s `issprung` branch
is listed by `--unexecuted`: the listener is removed whenever the mine is sprung.


## Boat

`prefabs/boat.lua` registers every boat, its kits, collision prefabs and placers; the profile records `boat` (`wood_fn`)
with `boatlip.lua` and `walkingplank.lua` in `prefabFiles`, so the lip and plank `create_master_pst` spawns run their own
constructors and stategraphs. A client `placer` scenario builds `boat_item_placer`, prefabutil.lua `MakePlacer` with
`wood_placer_postinit`; the recorder's `placer` component records its fields, and `CONFIG.placer` gives the clip and the
orientation, layer, sort order and final offset `_set_placer_layer` sets, which the kit's deploy preview reads.

```sh
python3 packages/prefab/scripts/import-building-skins.py --prefab boat
python3 packages/prefab/scripts/import-rocks.py
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab boat
pnpm extract:lua --prefab boat
pnpm extract:lua --prefab boat --check
```

`spawnStubs` apply to every `SpawnPrefab`, the constructor's included, before `prefabFiles` resolve a name:
`burnable_locator_medium`, `boards` and `fx_boat_pop` are bare entities. The `boatring` stub answers `GetRadius` with
the radius `boatringdata:SetRadius` recorded, so the `master` scenario runs `OnLoadPostPass` before `sinkloot` and
`postsinkfn`. Two seeds run `sinkloot`; the config checks every board lies within its radius range and that the seeds
draw differently, and emits the range. The clip tables come from `boat_01` in `boat_test.zip` (the boat's and the lip's)
and `plank` in `boat_plank.zip`; only `SGboat`'s, `boatlip.lua`'s and `SGwalkingplank`'s plays are the profile's.

The `master` scenario records the boat's skins and, with `childSkins: ['walkingplank']`, the plank's: the sandbox finds
`walkingplank` in the profile's `prefabFiles` and records its skinprefabs.lua skins as it does the prefab's own, into
`recording.childSkins.walkingplank`. Each plank `init_fn` must `SetSkin(<skin build>, "boat_plank_build")`, and every
boat skin must have the `walkingplank` skin ondeploy derives from it (`"walkingplank" .. string.sub(skinname, 5)`). The
plank skins go to `BOAT_CONFIG.plank.skins` and to `animatedBuildings.boat.plankSkinArchives`, which the save converter
reads for `hull.plank_skinname`.

The scene `boat-breaks` (`tools/profile/boat-scenes.mjs`, see [Scenes of several entities](#scenes-of-several-entities))
sinks a boat with one health left and a medium leak: `death`, `abandon_ship` to all aboard, `snapping` 23 ticks later with
`onpresink` to the player, `popping` 90 ticks after that, then `onsink`. The boat destroys the pot on it, the meat floats
and the cut stone sinks. The player is a plain one without `drownable` or `SGwilson`, so nobody drowns, and `onsink`
carries no `shore_pt`. The boat stands still: nothing carries its passengers along.

## Celestial Altar

The profile follows `prefabs/moon_altar.lua:721–732` through `MakeAltar` to its nested `fn` at line 557. The scope is the
world entity `moon_altar`, including its three stages, callbacks, persistence and the FX it requests. The shared
factory also registers cosmic and astral altars, astral markers and a link FX spawner. Only the shared code used by
`moon_altar` and the spawner it actually creates are in scope. The source skin registries have no base prefab
`moon_altar`. There is no inventory form of this ID. The seed, idol and glass are separate prefab IDs.

```sh
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
python3 packages/prefab/scripts/import-rocks.py --prefab moon_altar
python3 packages/prefab/scripts/import-rocks.py --prefab moon_altar --check
pnpm extract:lua --prefab moon_altar
pnpm extract:lua --prefab moon_altar --unexecuted
pnpm extract:lua --prefab moon_altar --scaffold fn
pnpm extract:lua --prefab moon_altar --scaffold set_stage
pnpm extract:lua --prefab moon_altar --scaffold OnLoadPostPass
pnpm extract:lua --prefab moon_altar --check
```

The named constructor and callbacks use the schema signatures. Port the anonymous `calling_moon_relics` listener
from lines 636–638 inside the constructor scaffold. Neither the altar's constructor nor its callbacks call `SetStateGraph` or
`SetBrain`. SG declarations, `CommonStates`, ActionHandlers, SG/brain/behaviour scaffold and SG manager replay
are inapplicable. The original Lua runs the prefab callbacks through the snapshot's ordered `steps`. Their engine
calls carry source lines. The fixture supplies component state, manual clock readings, deferred-task delivery and
world query results. It does not drive the player's `REPAIR` or `HAMMER` stategraph, animation completion,
component settlement or a buffered action.

### Recorded scenarios and expected results

In the table, an arrow means Play followed by one or more Push calls. `loop` means the call passes `true`.
`once` means an explicit `false`. A clip with neither label has no loop argument in Lua. For the TS port,
`PlayAnimation` starts a one-shot by default. Use the context of each omitted Push, especially the sustained
`proximity_loop` at line 151, and preserve all explicit arguments and queue order.

The TS port uses the real components and game clock to compare the assembly scenario's Play and Push calls,
placement sounds, delayed loop, repair validation, hammer work and drops. Its genuine load post-pass covers the
forced and orphaned scenarios, and the fissure action delivers `on_fissure_socket` to the newly spawned altar. An
omitted Push of `proximity_loop` at line 151 loops. The omitted `idle1`, `proximity_pre` and `proximity_pst` pushes
play once. The TS scheduler can run the delayed sound at its fractional-second deadline. Display residency can
settle a one-shot requested before art is resident, while the logical queue and scheduled sound keep game time.

| Snapshot scenario | Input and recorded result |
| --- | --- |
| `client` | Seed 42 and client construction. Plays `idle1` before pristine. Records the collider, tags, hidden snow, map icon, light and first 0.1 s periodic task with start time 0. The client returns at lines 594–595. |
| `master-stage-one` | Seed 42, dry world and controlled hail buildup. The source snow helper selects `lunarhail_buildup` when workable, then the zero-delay initial task restores the hidden `snow` symbol. Stage 1 reports `MOON_ALTAR_WIP` and cannot link. `on_fissure_socket` plays `place1 → idle1` and the first socket sound. A nonfatal hit plays `hit_inactive1 → idle1` once. Flicker at 0.1 s sets intensity to about 0.646745. Sleep cancels the task, wake at 1 s registers a new start time, and the callback at 1.1 s gives the same intensity. Loading nil and an empty table leaves save fields at `{ stage: 1, force_on: false }`. |
| `master-assembly` | Seed 42 at (10, 0, 20). At each unfinished stage the wrong piece returns `false, "WRONGPIECE"`. Seed then idol pass and the repair callbacks play `place2 → idle2` once and `place3 → idle3` once. Stage 2 still has WIP status and plays `hit_inactive2 → idle2` once. Stage 3 clears the WIP status, adds the prototyper with `CELESTIAL = 3`, removes repairability and asks to establish a link. Turning on at 0.1 s into `place3` pushes `proximity_pre` then `proximity_loop` loop. The deferred sound runs after `10 / 30 - 0.1` s and starts the named sound loop. Activation plays `use → proximity_loop`. An active nonfatal hit plays `hit_proximity → proximity_loop` loop. Turning off plays `proximity_pst → idle3` once and kills the named sound loop. The next hit plays `hit_inactive3 → idle3` once. Save emits stage 3 and `force_on: false`. The zero-work hit emits no clip. Finish spawns `collapse_small` and `moon_fissure` at the altar, drops idol, glass and seed, then removes it. |
| `master-stage-two-load-and-hammer` | Seed 44 at the same location. While populating, the first stage-2 load plays `place2 → idle2` once from stage 1. Reapplying stage 2 plays `idle2` directly. Save emits stage 2 and `force_on: false`. Finish drops glass at (10, 0, 19) and seed at (10, 0, 21). Seed 42 in the assembly scenario yields different offsets. Both follow Lua 5.1 integer bounds for `math.random(-1.5, 1.5)`. Use range and item checks for the TS RNG. |
| `master-linked-placement` | Seed 42. A nil candidate does nothing. A valid altar at (8, 0, 0) constructs the real same-file `moon_altar_link_fx_spawner`, sets its target and registers its 0.2 s task. The world event `calling_moon_relics` calls the given caller's `RegisterDevice` with this altar. After stages 2 and 3, a supplied link invokes `onlinkfn` during `place3`. It pushes `proximity_pre` and `proximity_loop` loop and sets `force_on`. Linkability returns false. Clearing the link before `onlinkbrokenfn` leaves the forced queue and flag intact. |
| `master-populating-forced` | Seed 42, snow and controlled hail, stage 3 plus `force_on: true`. Records both the snowy hail symbol and its return to plain snow. The load plays `idle3` and suppresses `TryEstablishLink`. A nonempty radius-25 post-pass query yields `proximity_loop` loop. A turn-off request and a link formed while that clip is current leave the clip alone. An uninsulated combat worker's hit restores work from 2 to 3, requests 10 electric damage to the worker and spawns the shock child. Save retains stage 3 and `force_on: true`. |
| `master-populating-orphaned` | Seed 42 and an empty radius-25 post-pass query. Load plays `idle3`, then post-pass clears the broken force flag. Save emits stage 3 and `force_on: false`. Audio starts immediately when turning on from idle. After turning off, linking plays `proximity_pre → proximity_loop` loop. Linking again during `use` pushes only the loop. A worker without combat still triggers the shock child. |

### Remaining Lua regions and interfaces

The rows cover every `--unexecuted` region. Line numbers in the first column refer to `prefabs/moon_altar.lua`.

| Source | Porting disposition |
| --- | --- |
| 117–118 `onturnon`; 319–321 `onhit` | The immediate and deferred sound callbacks ran. The scenarios do not inject a second activation or hit ahead of an outstanding sound task. Preserve cancellation and clear the handle when the hit interrupts it. |
| 165–188 `set_stage`; 225–226 scalar sound branch | Inapplicable. Astral stage 2 uses a different max-work threshold. The target's placement sounds are a table. The static clip scan still lists the shared astral `place2` and `idle2` sites with `ran: false`. |
| 203–204 meteor modifier | The world fixture omits `worldmeteorshower`. At stage 3, the source registers the altar's `MOONROCKSHELL_CHANCE` modifier when that service is present. |
| 243–249 `check_pieceastral`; 262–270 `AddRepairableAstral`; 334–337 `display_name_astral_fn`; 343–345 `moon_altar_astral_getstatus` | Inapplicable. These callbacks belong to the astral altar. |
| 329–332 `display_name_fn` | Registration is recorded. The display name reads the component-owned `prototyper` tag and localized `STRINGS.NAMES`. The fixture executes the prefab's inspectable status instead of simulating that component tag and the localized UI query. |
| 353–354 scalar `OnFissureSocket`; 358–360 `OnFissureSocket_CosmicPost` | Inapplicable. The target uses the first entry in the placement sound table. The cosmic registration is separate. |
| 383–388 `OnLinkBroken` without force | The linked fixture exercises the actual clear-link-before-callback order from `components/moonaltarlink.lua:30–39`. The regular `OnLink` sets `_force_on = true`, so the fallback queue is unexecuted. Keep the source guard if supporting a caller with the flag clear. |
| 404–406 `MoonAltarCosmicCanBeLinked`; 408–410 `MoonAltarAstralCanBeLinked` | Inapplicable. The target uses `MoonAltarCanBeLinked` and requires stage 3. |
| 442–444 `moon_altar_cosmic_on_save`; 446–450 `moon_altar_cosmic_on_load`; 452–455 `moon_altar_astral_on_save`; 457–467 `moon_altar_astral_on_load` | Inapplicable. The target's persistence callbacks are at 425–440. |
| 473–475 `moon_altar_astral_common_postinit`; 494–510 `moon_altar_cosmic_master_postinit`; 512–530 `moon_altar_astral_master_postinit`; 651–670 marker constructor | Inapplicable. The target uses post-inits at 469–471 and 477–492. The marker factory at 650–672 is called only by the other returned registrations. |
| 677–691 `LinkFxSpawnerMoveAndSpawn`; 707–708 spawner client return | The real non-networked spawner is constructed only on the master route. The fixture records registration of its periodic task. Movement, 3-unit stepping, within-2-unit removal and trail FX are outside the executed tasks. `fx.lua:2300–2312` specifies the trail art and its three random clips. |

The repair callbacks are driven with a piece and work fixtures at the prefab boundary. The actual
`components/repairable.lua:148–187` validates the material, repairs work before invoking `onrepaired`, and
consumes the item. `components/workable.lua:106–121` owns serialized `maxwork` and `workleft`. Preserve those
independently of prefab `stage` and `force_on`. Restore the forced animation in the common load post-pass.
The fissure's own `on_piece_slotted` at `prefabs/moon_fissure.lua:68–74` is the producer of `on_fissure_socket`.

The profile injects the link and `TryEstablishLink` boundary. `components/moonaltarlinktarget.lua:31–65` owns the
nearby candidate selection and calls the world moonstorm manager to validate the triangle before asking
`moon_altar_link` to establish it. The fixture covers one populated post-pass query and one empty result.
`OnFoundOtherAltar` uses a valid entity and nil. Its invalid-entity short-circuit and hammer insulation skip
(`moon_altar.lua:301`) are visible in source but unexecuted. The shock child uses `fx.lua:2436–2444`
(`shock_fx`, `weremoose_shock`, eight facings and positive final offset). The recorder preserves the `SpawnChild`
request. Parenting is performed by `EntityScript:SpawnChild` / `AddChild`, and the external FX constructor and
display lifecycle are outside these prefab callback scenarios.

The TS port runs the trail-spawner task and the shock child. Its world still lacks the other two altars,
`moon_altar_link`, the moonstorm manager and the meteor-shower service. It uses the existing inspectable status
strings. The localized `display_name_fn` at lines 329–332 has no prefab display-name consumer in this port.
The separately imported heavy items use the existing body-slot and static collision paths. The source's dynamic
heavy-obstacle switching and underwater salvage remain outside the item dependency port.

`MOON_ALTAR_CONFIG` supplies the recorded construction and stage data and the bank's 14 clips with frame counts
and durations. The constructor sets no Transform face mode. All 14 bank entries carry the eight facing bits.
Both `clipsNotInBank` and `dynamicClips` are empty. The schema's stage clip families use the three reachable
stage values recorded by the scenarios. `clipPlays` is a static scan of the shared Lua file, so a line marked
`ran: true` reports execution of the site, while the per-scenario operations identify the exact clip used there.
The generated building catalog has the archive and idle clip for the future save registration.
## Marble statues, Maxwell statue and knight sculpture

Three profiles cover five prefabs. None of their files sets a stategraph or a brain, so they have no `declarations` or
`replay`. The art comes from `import-rocks.py`:

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab statue_marble
python3 packages/prefab/scripts/import-rocks.py --prefab statuemaxwell
python3 packages/prefab/scripts/import-rocks.py --prefab sculptures
```

The generated signatures type the instances as the ports' `StatueMarbleInstance` (`statue_marble.ts`),
`StatueMaxwellInstance` (`statuemaxwell.ts`) and `SculptureInstance` (`sculptures.ts`); `checkpiece` takes the
repairable's `RepairItem`.

Shared recorder additions:

- workable: `SetOnLoadFn`, whose callback a `work: ['SetOnLoadFn']` step runs; `WorkedBy` is recorded only, without
  running the work callback.
- lootdropper: `SetChanceLootTable` keeps `chanceloottable`, which callbacks read.
- EntityScript: `SetPrefabName` sets `inst.prefab`, and `GetPhysicsRadius` reads the capsule radius that
  `Physics:SetCapsule` recorded.
- The `pointofinterest` component.
- `FindWalkableOffset` is recorded as a global call that finds no offset. A recorder global passed as a callback
  (`DoTaskInTime(2, ErodeAway)`) is recorded as an `engineCallback`.
- A scenario's `creatureStubs`: a spawn stub of that name gets an `sg` that records `GoToState`, and a
  `GetNearestPlayer` that finds no player.
- `platform: true` puts the recorded entity on a boat for `GetCurrentPlatform`. `doer` takes `hat` (the item its
  inventory answers for the head slot) and `position`. `sleeperTemperature` is the `sleeper` step argument's
  temperature, whose `SetTemperature` is recorded. `findEntities` entries take `dead` for `health:IsDead()`.
- A scenario's `spawnStubMethods` are instance methods every spawn stub records (`moonspider_spike`'s `SetOwner`), and
  `spawnStubAnimState` gives the stubs an AnimState whose calls are recorded ([Spider moon](#spider-moon)).
- A replay's `traceRandom` records each `math.random` call the replay reaches, with its bounds and result
  ([Spider moon](#spider-moon)).
- A `component` step's arguments resolve by name as a `call` step's do (`doer`, `catcher`, `self`), and a
  scenario's `doer.prefab` names the `doer` stand-in ([Water spider mutator](#water-spider-mutator)).
- `replay.motorVel`, `oceanfishable` targets, `IsOceanAtPoint`, the `instanceField` step and `replay.entityIds`
  ([Water spider](#water-spider)).

### `statue_marble`

`prefabs/statue_marble.lua` registers `statue_marble` (`GenericFn`), `statue_marble_muse` (`SpecificFn(1)`) and
`statue_marble_pawn` (`SpecificFn(4)`). One profile records all three, and each scenario's `prefab` names one of them:

- the client constructor of each prefab;
- `statue_marble` with seeds 53, 42, 50 and 44, whose `SetStatueType(inst, math.random(4))` draws typeid 1, 2, 3 and 4.
  Each scenario records the swap build, `getstatus` (`TYPE<n>`), `LootSetFn`'s sketch and `OnSave`.
- the muse and pawn master constructors, where `SpecificFn` overrides the draw;
- `work`: `OnWorked` at work left 9, 6 and 3 (`full`, `med` and `low`), then the last strike, which spawns
  `rock_break_fx`, unlocks the muse, drops the loot and removes the statue. The pawn and the urn (typeid 3) also record
  their last strike: the pawn unlocks the pawn, and the urn unlocks nothing.
- `load`: `OnLoad` with typeid 1 and 4 keeps the specific prefab names; typeid 3 and an empty table keep the generic
  name. `OnWorkLoad` at work left 2 plays `low`.

The config checks every draw against the `math.random(4)` preset and writes the preset. It also writes:

- the swap build of each typeid;
- the sketch of each typeid (`muse`, `muse`, none and `pawn`), and the specific prefab names;
- the pose thresholds as fractions of `MARBLEPILLAR_MINE`;
- the loot table.

Every Lua region runs.

### `statuemaxwell`

`prefabs/statuemaxwell.lua` `fn`. Scenarios:

- `charlie-none` (seed 40), `charlie-vines` (47), `charlie-worked` (49) and `charlie-worked-2` (51) run
  `doCharlieTest` (`DoTaskInTime(0)`) on a full statue: no vines; vines only (`AddOverrideBuild
  ("statue_maxwell_vine_build")`); vines and `WorkedBy(TheWorld, 2)`; and vines and `WorkedBy(TheWorld, 6)`.
- `charlie-worn` runs the same draws as seed 49 on a statue that is no longer full, so nothing is worked.
- `load`: `OnLoad({charlie_test = true, charlies_work = true})` restores the vines. `OnLoad` copies `charlie_test`
  only when it is falsy, so the loaded test rolls again, and `OnLoad({})` writes nil.
- `work`: `OnWork` plays `hit_<pose>` and pushes `idle_<pose>` at work left 8, 5 and 2 (`full`, `med` and `low`). The
  last strike spawns `rock_break_fx`, unlocks `formal`, drops the loot and removes the statue.

The config checks each `WorkedBy` amount against `math.random(1, MARBLEPILLAR_MINE - 2)` and writes:

- the 0.5 chance, which is a source literal;
- the work range;
- the vine build;
- the pose thresholds, the loot table and the rose-inspectable setting.

`WorkedBy` is recorded but does not run `OnWork`. The TS port's real workable runs it. Every Lua region runs.

### `sculpture_knightbody`

`prefabs/sculptures.lua` `makesculpture("knight", KNIGHT_VOLUME, KNIGHT_SCALE, nil, 170)`. The constructor records a
four-faced bank with `SetFinalOffset(1)`, the fixed minimap icon and, on the client, `pointofinterest` height 170.
Scenarios:

- `master`: covered, status `COVERED`.
- `uncover-repair-mine`:
  - `onworkfinished` drops the loot, `MakeBroken` plays `med` and adds the repairable (status `UNCOVERED`);
  - `checkpiece` accepts `sculpture_knighthead` and rejects `sculpture_bishophead`;
  - `MakeFixed` plays `jiggle`, pushes `fixed` without a loop, clears the loot table and swaps the icon and work
    callback (status `FINISHED`);
  - `onworked` at work left 5 sets the work left to 0;
  - finishing again searches `FindWalkableOffset(pos, angle, radius + 0.1, 60, false, false, NoHoles)` and spawns
    `sculpture_knighthead` at the `Vector3(2, 0, 0)` fallback.
- `fullmoon-struggle`:
  - a loaded finished sculpture under a full moon starts `DoStruggle` after `math.random()` (status `READY`);
  - each jiggle is followed by another after the jiggle's length plus `math.random() + 0.6`;
  - the moon setting cancels the struggle;
  - working the sculpture while it struggles runs `Reanimate`: it unlocks `knight`, spawns
    `chesspiece_knight_sketch`, plays `transform`, drops its collisions, adds `NOCLICK`, stops persisting, erodes after
    2 seconds and spawns `knight` in `taunt`.
- `roar`: `shadowchessroar` calls `inst:Reanimate(inst, true)`, whose second argument forces the shadow knight, and two
  `gears`.
- `newmoon` and `newmoon-asleep`: a new moon starts the struggle on an awake sculpture but not on an asleep one.
- `load-broken` and `load-covered`: `onworkload` at work left 0 makes the sculpture broken; at 3 it keeps the
  constructor's pose.

`DoStruggle` reads the jiggle's length from `animationLength`: 12 frames at 30 fps. The schema writes the struggle
timing, the reanimation, the piece search and the loot table.

### Statue coverage

| Lua location and branch | Status |
| --- | --- |
| `statue_marble.lua`, `statuemaxwell.lua` | Every region runs. |
| `sculptures.lua:107–109` `NoHoles` | Not run. `FindWalkableOffset` is recorded without a terrain search; the port's walkable-offset search calls it with `Map:IsPointNearHole`. |
| `sculptures.lua:119–120` the worker's talker says the `UNCOVERED` description | Not run. The work step's worker is not a player with a talker. |
| `sculptures.lua:195–196` the creature targets the nearest player within 20 | Not run. The creature stub finds no player; the knight's combat is not ported. |
| `sculptures.lua:201–221` `onloadpostpass` | Not applicable. Only `sculpture_knight` (with a second piece) places it. |
| `sculptures.lua` rook and bishop sculptures | Not applicable. Their art is not mirrored. |

```sh
pnpm extract:lua --prefab statue_marble --scaffold OnWorked
pnpm extract:lua --prefab statue_marble --scaffold SetStatueType
pnpm extract:lua --prefab statue_marble --scaffold LootSetFn
pnpm extract:lua --prefab statue_marble --scaffold OnLoad
pnpm extract:lua --prefab statuemaxwell --scaffold doCharlieTest
pnpm extract:lua --prefab statuemaxwell --scaffold OnWork
pnpm extract:lua --prefab statuemaxwell --scaffold OnLoad
pnpm extract:lua --prefab sculpture_knightbody --scaffold onworkfinished
pnpm extract:lua --prefab sculpture_knightbody --scaffold MakeFixed
pnpm extract:lua --prefab sculpture_knightbody --scaffold MakeBroken
pnpm extract:lua --prefab sculpture_knightbody --scaffold CheckMorph
pnpm extract:lua --prefab sculpture_knightbody --scaffold DoStruggle
pnpm extract:lua --prefab sculpture_knightbody --scaffold Reanimate
pnpm extract:lua --prefab sculpture_knightbody --scaffold fn
pnpm extract:lua --prefab statue_marble --check
pnpm extract:lua --prefab statuemaxwell --check
pnpm extract:lua --prefab sculpture_knightbody --check
```

## beehive and wasphive

`prefabs/beehive.lua:245` and `prefabs/wasphive.lua:181` each register one world prefab with `fn`. Both have one facing, no skins in `prefabs/skinprefabs.lua`, no SG or brain registration, and no parented display children. The bee and killer bee are independent spawn requests from `components/childspawner.lua:532–577`. The hive recordings run registered prefab callbacks and the original standard, world-settings and FindEntity Lua helpers. Health, freezing, target eligibility, child release and the world/settings timer service use recorder queries and call sinks. The recordings cover requests to release children, without creating, targeting or delivering actions from bee entities. The two bank audits include five clips each, with `clipsNotInBank` equal to `{}` and `dynamicClips` equal to `[]`. The wasphive bank contains the frozen clips, and its Lua never plays them.

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
for id in beehive wasphive; do
  pnpm extract:lua --prefab "$id"
  pnpm extract:lua --prefab "$id" --unexecuted
  pnpm extract:lua --prefab "$id" --scaffold fn
  pnpm extract:lua --prefab "$id" --check
done
```

Both `--unexecuted` lists are empty at function and branch-body granularity. The branches below refer to prefab source. The common helper's alternate dynamic-body collision branch, actual fire FX delivery and the independent child entities' brain/SG/action pathways are outside the recordings. The 0-delay `taskAt: [0, 1]` input picks the first of the beehive's two registered tasks at delay 0, its OnInit. Both profiles validate two RNG seeds against the authored propagator preset. Fixed spawn and regen tuning is separated from each sampled constructor deadline.

| Scenario | Inputs and observed Lua results |
| --- | --- |
| `client`, `master` | Seed 42. Both play looping `cocoon_small` at construction and declare the bank, snow override and blocker. Master uses default enabled tuning, five normal and eight emergency children, plus initially paused world settings timers. Health is 200 / 250. |
| `master-combat` | Seed 43. Wake starts the prefab-specific named loop and sleep kills it. Bee day init starts spawning, dusk stops it and day starts it. Freeze plays looping `frozen`, applies `swap_frozen` and stops spawning. Thaw plays looping `frozen_loop_pst` and starts the thawing sound. Unfreeze clears the symbol and sound, plays looping `cocoon_small` and starts spawning. Wasp proximity requests killer bees against its target. Both hits request release against the attacker, play non-looping `cocoon_small_hit` and queue looping `cocoon_small`. Death removes the spawner, plays looping `cocoon_dead`, clears colliders, kills the loop, plays destroy audio and requests loot at the hive. Ignition and haunting after removal skip child release. |
| `master-spring`, `master-winter`, `master-frozen` | Bee only. Spring starts with seven children and periods divided by 1.33. Summer then spring reapplies the corresponding periods and maxima. Winter and frozen day init do not call StartSpawning. |
| `master-skill` | Wasp only. The target with active `wormwood_bugs` is exempt. A subsequent absent target requests release with nil and `killerbee`. |
| `master-lethal-hit` | Death followed by a hit callback with IsDead true. The corpse loop remains selected and the hit animation is skipped. |
| `master-ignite` | Ignition releases children before killing the named loop. Wasp passes `nil, "killerbee"`; bee supplies no override. DefaultBurnFn retains structure persistence. |
| `master-haunt-target`, `master-haunt-no-target` | A forced 0.95 fails the chance gate. A forced 0.1 with a visible, targetable entity requests the hit path and returns true. When Combat:CanTarget rejects the candidate, the callback returns false with no hit or release. |
| `master-disabled` | Tunings `BEEHIVE_ENABLED` / `WASPHIVE_ENABLED` are false. The component disables emergency spawning, both timers register disabled and the hive clears its normal inside population. |
| `master-preload` | Missing data leaves nothing to migrate. Legacy spawn 99 and regen 5 clamp and normalize into the two timers, with the legacy spawning and regening flags supplying their paused values. An existing timer table is retained. |

The TS port needs the original `SetOnHit` delivery after damage and death, the hive-owned proximity/haunt checks, childspawner normal and emergency releases, its external timers and preload transition, and the existing scene/save/loot/FX interfaces. `wasphive.lua:131` writes the otherwise unused `childspawner.childspawner` field, so the normal `childname` stays empty and release uses the explicit override. `beehive.lua:55–75` uses explicit true for all three freeze-path plays. The exact engine completion timing of the hit-to-idle queue belongs to animation, whose frame counts are in the schema.

## Chester eyebone

```sh
pnpm extract:lua --prefab chester_eyebone
pnpm extract:lua --prefab chester_eyebone --unexecuted
pnpm extract:lua --prefab chester_eyebone --scaffold fn
pnpm extract:lua --prefab chester_eyebone --check
```

`prefabs/chester_eyebone.lua` registers one item Prefab, the eyebone that leads Chester. It has no SG or brain. The profile records the client, a MasterSim constructor, a skinned MasterSim (`skins: true`, `skinNames: true`), and three MasterSim scenarios that call the morphs and `RefreshEye`, drive `OnLoad` in normal / shadow-with-respawn / snow states, and run the 1 s `FixChester` then the 0 s `RespawnChester` with an inventory owner. The recorder now answers `TheSim:FindFirstEntityWithTag` (nil), appended to an existing line.

The schema supplies the `chester_eyebone.zip` bank/build and its three builds, the `dead` / `idle_loop` clips, the three tags, `chester_eyebone.png` at priority 7, `scrapbook_anim` / `scrapbook_specialinfo`, the item sphere (radius 0.5, mass 1, friction 0.1, restitution 0.5), `inventoryitem` sinks and closed-eye image, the haunt cooldown (3), `CHESTER_RESPAWN_TIME`, the `FindWalkableOffset` spawn arguments (30, 12, require walkable), the open/closed eye images of the three states, and the four skin initializers with their Chester skin links. `clipsNotInBank` is `{}` and `dynamicClips` is `[]`.

`--unexecuted` leaves `OnPutInInventory` (its callback is registered but not invoked) and four branch bodies: `SetBuild`'s shadow and snow build branches (their `SetBuild` calls are recorded, but the line hook lists them), `SpawnChester`'s place-and-spawn branch (`FindWalkableOffset` answers nil), and `RebindChester`'s found-Chester branch (no Chester entity exists).

## Star-sky (`hutch_fishbowl`)

```sh
export DST_LUA_ROOT=/path/to/DST/scripts   # the directory with tuning.lua and prefabs/
pnpm extract:lua --prefab hutch_fishbowl
pnpm extract:lua --prefab hutch_fishbowl --unexecuted
pnpm extract:lua --prefab hutch_fishbowl --check
node --test tools/profile/hutch-fishbowl.test.mjs
# The whole file, StartRespawn included:
pnpm extract:lua --scaffold prefabs/hutch_fishbowl.lua --state-drafts
# One function: fn, RefreshFishBowlIcon, FishAlive, FishDead, NoHoles, GetSpawnPoint, SpawnHutch, StopRespawn,
# RebindHutch, RespawnHutch, Onfishalivetask, FixHutch, OnPutInInventory, OnSave, OnLoad or GetStatus.
pnpm extract:lua --prefab hutch_fishbowl --scaffold FixHutch --state-drafts
```

`Prefab("hutch_fishbowl", fn, assets)` (`prefabs/hutch_fishbowl.lua:230`) is the item that leads Hutch, as the
eyebone leads Chester. It has no SG and no brain, so there is nothing for `--declarations` or `--replay`; Hutch's own
profile (`hutch`) covers `SGchester` and `chesterbrain`. `StartRespawn` is declared `local StartRespawn` (line 77) and
assigned at line 109, so `--prefab --scaffold` does not list it; the whole-file scaffold has it at its place. The
catalog row and `anim/hutch_fishbowl.zip` were already imported by `import-ground-items.py`.

| Scenario | Input | Expected |
| --- | --- | --- |
| `client` | constructor without MasterSim | bank `fishbowl`, build `hutch_fishbowl`, `idle_loop` looping, tags `hutch_fishbowl`, `irreplaceable`, `nonpotatable`; inventory physics (sphere 0.5, mass 1); `hutch_fishbowl.png` at priority 7 |
| `master` (`skins`) | MasterSim constructor | image `hutch_fishbowl`, sinks, `RecordViews`, `leader`, haunt cooldown 3, the 1 s `FixHutch` task. `hutch_fishbowl_fantasy` / `_swamp`: `SetSkin("hutch_fantasy" / "hutch_swamp", "hutch_fishbowl")`, the skin's image twice (`RefreshFishBowlIcon` by `basic_init_fn`'s image and again), `linked_skinname` the same Hutch build, which line 64 passes to `SpawnPrefab("hutch", ...)` |
| `master-load` | `OnLoad({})`, save, `OnLoad({ respawntimeremaining = 5 })`, `getstatus`, save, `OnLoad(nil)` | save `{}`; the respawn time is set and `FishDead(inst, true)` plays `dead` looping with the dead image; status `WAITING`; save `{ respawntimeremaining = 5 }`; nil data returns at once |
| `master-respawn` | owner set; the 1 s task; the 0 s task; `getstatus`, save; Hutch's `death`; `getstatus`, save | `FixHutch` finds no Hutch and, held, `StartRespawn(0)`; `RespawnHutch` stops it, `FindWalkableOffset(pt, angle, 30, 12, true, true, NoHoles)` (`walkableOffset` 8, 0, 6), `SpawnPrefab("hutch")`, `Physics:Teleport(8, 0, 6)`, `FacePoint(0, 0, 0)`, the `death` listener on Hutch, `follower:SetLeader(fishbowl)`; status nil, save `{}`; death: `DoTaskInTime(480, RespawnHutch)`, `die` then `dead` looping, dead image; status `WAITING`, save `{ respawntimeremaining = 480 }` |
| `master-rebind` | `worldTags: hutch`, the 1 s task, save | `RebindHutch` takes the found Hutch: `FishAlive` (already alive, nothing), the `death` listener, `SetLeader`; save `{}` |
| `master-ground` | `OnLoad({ respawntimeremaining = 5 })`, the 1 s task, the 5 s task, `getstatus` | on the ground, `FixHutch` keeps the fish dead and schedules `Onfishalivetask` for the time left; it plays `revive` then `idle_loop` looping with the alive image; status nil |
| `master-pickup` | as `master-ground`, then `OnPutInInventory` on the ground, its task, the owner set, `OnPutInInventory` again, its task, save | the second `FixHutch` cancels the pending `fishalivetask` and schedules a new one (lines 134-135); held, `StartRespawn(5)`'s `StopRespawn` cancels it (lines 85-87) and schedules `RespawnHutch` in 5 s; save `{ respawntimeremaining = 5 }` |
| `master-nospawn` (seed 43) | owner set; the 1 s and 0 s tasks; `getstatus` | `FindWalkableOffset` finds nothing: no Hutch, the fish stays alive (status nil) until the next pickup |

The schema supplies the art and clip table (`idle_loop`, `die`, `dead`, `revive`, 35 frames each, eight facings
in the bank; the item plays one), the tags, minimap icon and priority, `scrapbook_specialinfo`, physics, `inventoryitem`
sinks and first image, the haunt cooldown, the alive and dead images, the `WAITING` status, the 1 s fix delay,
`HUTCH_RESPAWN_TIME` (480), the `FindWalkableOffset` arguments (30, 12, check LOS, ignore walls) and the two skins with
their builds, Hutch links and images. `clipsNotInBank` is `{}` and `dynamicClips` is `[]`.

`--unexecuted` lists two regions, both unreachable from a recorded input: `FishAlive`'s `instant` branch (lines
24-25: no caller passes `instant`, only `FishDead` is called instantly, by `OnLoad`), and `NoHoles` (lines 47-49:
`FindWalkableOffset` is recorded without a terrain search, so its custom check is never called; the port's
walkable-offset search calls it with `Map:IsPointNearHole`). The skinned Hutch spawn is not a scenario: the recorder
constructs without a skin, and the link it would pass is the `linked_skinname` the `master` scenario records.

The recorder gained `walkableOffset`, appended to the `FindWalkableOffset` entry of `sandbox.lua` (no new line): the
scenario's offset is what `FindWalkableOffset` returns after the call is recorded, as a vector with `x`, `y`, `z` and
`Get`. Without it the call still answers nil. `tools/profile/hutch-fishbowl.test.mjs` covers both.

The port is `packages/prefab/src/hutch_fishbowl.ts`, so the profile types the instance as `HutchFishbowlInstance`.
`packages/prefab/tests/hutchFishbowl.test.ts` compares its clips, images, `OnSave` and `getstatus` values with
these scenarios.

## Multiplayer portal (moonrock)

```sh
pnpm extract:lua --prefab multiplayer_portal_moonrock
pnpm extract:lua --prefab multiplayer_portal_moonrock --declarations
pnpm extract:lua --prefab multiplayer_portal_moonrock --replay
pnpm extract:lua --prefab multiplayer_portal_moonrock --unexecuted
pnpm extract:lua --prefab multiplayer_portal_moonrock --check
```

`prefabs/multiplayer_portal.lua` builds the moonrock portal through `MakePortal("multiplayer_portal_moonrock", ...)`, with `SGmultiplayerportal` and the `moonrock` master postinit. The construction portal and the stone portal in the same file are other Prefabs; this profile records only the moonrock portal, and the player-reroll flow is out of scope. Scenarios: client, MasterSim, MasterSim in a cave (the cave branch of `moonrock_common_postinit`), a proximity wake, and two MasterSim replays for `idle` / `funnyidle` and the spawn states. `GetPortalRez` and `WORLDSTATETAGS` are stubbed, and the `moontrader` component records only its setter calls.

The schema supplies `portal_moonrock.zip` and `portal_stone.zip`, the `portal_moonrock_dst` bank and `portal_moonrock` build, looping `idle_loop`, the `portal_moonrock_dst` clip table (including the construction clips the other Prefab plays), the two portal tags plus `moonportal` / `moontrader`, `portal_dst.png`, deploy radius 2.5, light override 0.04, the hidden layers, the three stone symbol overrides, the recorded `MOONROCK_SOUNDS` paths, the scrapbook fields and `SGmultiplayerportal`. `clipsNotInBank` lists `bounce`, `final_reveal` and `place` from the construction states.

`--unexecuted` leaves the construction portal's functions and states (not applicable to this Prefab), `idle`'s construction-phase check (both memory values nil), the `spawn_pst` `animover` handler (the replay enters the state and runs its timeline but the final event did not dispatch a handler), the `ms_newplayerspawned` / `ms_playerjoined` reroll listeners (out of scope), and the fx's client return.

## Monkey barrel

```sh
pnpm extract:lua --prefab monkeybarrel
pnpm extract:lua --prefab monkeybarrel --unexecuted
pnpm extract:lua --prefab monkeybarrel --scaffold fn
pnpm extract:lua --prefab monkeybarrel --check
```

`prefabs/monkeybarrel.lua` registers the barrel (and, separately, two `ruinsrespawner` Prefabs that this profile does not record). It has no SG or brain. The profile records the client and seven MasterSim scenarios: the periodic shake with both forced clip choices, a work hit that releases children and reschedules the shake, a hammer finish, the monkey-danger / safe-to-spawn cycle, an acid-rain response followed by a safe-to-spawn while it rains, and an old-save `OnPreLoad`. Two seeds expose the max-children draw and the shake period. The recorder's `childspawner` methods gained `SetSpawnedFn`, appended to an existing line.

The schema supplies the `monkey_barrel.zip` bank/build, the eight-clip bank table (`idle`, `hit`, `move1`, `move2`, `shake`, `spawn`, `break`, `idle_broken`), the `cavedweller` tag, `monkeybarrel.png`, the obstacle capsule (radius 1, mass 0), the monkey child spawner (3-4 children, 30 / 120 s, enabled), the HAMMER workable (4 works), the `monkey_barrel` shared loot table, `HAUNT_SMALL`, the large burnable (FX level 4, 30 s) and propagator, the shake preset (10 ± 3 s, `move1` / `move2` / `idle`), the danger delay (60-120 s) and the acid response delay (3 + 7 s), the listened events (`warnquake`, `monkeydanger`, `safetospawn`, `onignite`) and the `isacidraining` watcher. `clipsNotInBank` is `{}` and `dynamicClips` is `[]`.

`--unexecuted` leaves `ReturnChildren`'s loop and `ongohome` (no monkey child exists), `OnHaunt` (the haunt callback is not invoked by the recorder), `onsafetospawn`'s pending-task cancel, the zero-children and disabled-spawner branches (normal tuning), and `onruinsrespawn` (the sibling respawner Prefabs are out of scope).

## Rocks (`rock1`)

```sh
pnpm extract:lua --prefab rock1
pnpm extract:lua --prefab rock1 --unexecuted
pnpm extract:lua --prefab rock1 --scaffold baserock_fn
pnpm extract:lua --prefab rock1 --check
```

`prefabs/rocks.lua` returns thirteen rocks that share `baserock_fn`; this profile records `rock1` as the representative. It has no SG or brain. The MasterSim works the rock down through the med and low poses and then mines it out, so `OnWork`'s pose branches, loot drop and removal run; a second seed exposes the random tint. Every `SetSharedLootTable` call runs at file load, so the single snapshot carries all the rock loot tables.

The schema supplies `rock.zip`'s bank/build, the `full` / `med` / `low` clips, the `boulder` tag, `rock.png`, the MINE work count, the shared loot tables, the haunt cooldown, the tint preset (0.5 + 0.5) and the three tuning work counts. The other twelve Prefabs are not recorded: their unique branches (`radiant` shell break, moon glass saved type, petrified tree sizes) are ported from their Lua source.

`--unexecuted` leaves the client-side pristine return and the functions of the other twelve Prefabs (not applicable to `rock1`), plus `OnWork`'s spooked-worker branch (no worker has the `spooked` component yet).

### Petrified trees (`rock_petrified_tree`)

```sh
pnpm extract:lua --prefab rock_petrified_tree
pnpm extract:lua --prefab rock_petrified_tree --unexecuted
pnpm extract:lua --prefab rock_petrified_tree --scaffold rock_petrified_tree_common
pnpm extract:lua --prefab rock_petrified_tree --check
```

`rock_petrified_tree` is the saved form of the five petrified tree Prefabs (`SetPrefabName("rock_petrified_tree")`). No SG or brain. The profile records the client, a MasterSim, a scenario calling `OnLoad` with each saved size 4 / 3 / 1 / 2, a mined-out tree and a save. The schema supplies the four size banks/builds, the `petrify_in` → `full` initial queue, the bank clip table, the `boulder` / `shelter` tags, `petrified_tree.png`, MINE work, every shared loot table, each size's build / loot table / work count / capsule, the scrapbook fields, the lunar hail work amount (4) and the tree tuning. `import-rocks.py` mirrors the four size archives under the `rock_petrified_tree` row.

`--unexecuted` leaves the fixed-size wrapper Prefabs' `if size then` branch (the profile targets the random saved form), the work-pose else branch (already covered by `rock1`), and the other rock Prefabs' constructors.

## Resurrection stone

```sh
pnpm extract:lua --prefab resurrectionstone
pnpm extract:lua --prefab resurrectionstone --unexecuted
pnpm extract:lua --prefab resurrectionstone --scaffold fn
pnpm extract:lua --prefab resurrectionstone --check
```

`prefabs/resurrectionstone.lua` registers the touch stone. It has no SG or brain; the work is in the constructor, the cooldown, the hauntable and the client light FX child. The profile records the client (with the time-0 `OnInit`), a MasterSim that runs `OnInit`, `animover`, the hauntable re-add, the `activateresurrection` event, and the cooldown start/charged callbacks, plus a skinned MasterSim. `componentutil` is required and `STRINGS` is stubbed for its axis-alignment labels; `FindEntity` answers nil.

The schema supplies `resurrection_stone.zip`'s bank/build, the non-looping `idle_activate` clip, the six-clip bank table, the two tags, `resurrection_stone.png`, sort order 0, the loot, `HAUNT_INSTANT_REZ` (9999), and the 20 s cooldown starting charged. `clipsNotInBank` lists the client light FX's `idle_pre` / `idle_pst` (the FX uses `resurrection_stone_fx.zip`), and `dynamicClips` the randomized light loop.

`--unexecuted` leaves the ghost-vision light FX (needs a player), `OnHaunt`, `OnActivateResurrection` (the event carries an entity, which the construction recorder cannot pass), `OnCharged`'s occupied branch (`FindEntity` finds nothing), `OnLoad`, and the touchstone ID allocation loop / exhaustion branch (one recording per fresh sandbox).

## Daywalker pillar

```sh
pnpm extract:lua --prefab daywalker_pillar
pnpm extract:lua --prefab daywalker_pillar --unexecuted
pnpm extract:lua --prefab daywalker_pillar --scaffold fn
pnpm extract:lua --prefab daywalker_pillar --check
```

`prefabs/daywalker_pillar.lua` registers the pillar, its base FX and its hole. No SG or brain. The scenarios run the deferred `ClearNearbyColliders`, the work callback at the three build levels, the finish callback, and `OnLoadPostPass` without a prisoner (which removes the pillar). The chain and prisoner systems need a Daywalker, which the project has not ported, so they are not recorded. `componentutil` is required with a `STRINGS` stub, and `FindEntity` answers nil.

The schema supplies the `daywalker_pillar.zip` bank/build, the looping `idle` clip and its 20-clip bank table (including the chain and debris clips), the three tags, `daywalker_pillar.png` at priority 4, the three symbol light overrides, the MINE workable (10 works, savestate), the `daywalker_pillar` shared loot table, `scrapbook_specialinfo` and the clear-colliders delay preset. `clipsNotInBank` lists the hole's `ground_1` and `fadeout` (the hole uses `daywalker_hole.zip`), and `dynamicClips` the randomized chain links.

Recorder additions, appended to existing lines: `net_entity`, `AnimState:HideSymbol` and `workable:SetShouldRecoilFn`; the load scenario declares `entitytracker:GetEntity` through `componentMethods`.

`--unexecuted` leaves most of the chain and prisoner code (no Daywalker), the pillar's light branches (`inst.Light` is never added), `OnDestroyed`'s light fade, `OnCollided`, the base and hole constructors' client returns, and the base FX `animover` handlers.

## Reeds

```sh
pnpm extract:lua --prefab reeds
pnpm extract:lua --prefab reeds --unexecuted
pnpm extract:lua --prefab reeds --scaffold MakeReeds
pnpm extract:lua --prefab reeds --scaffold fn
pnpm extract:lua --prefab reeds --scaffold onpickedfn
pnpm extract:lua --prefab reeds --check
```

`prefabs/reeds.lua` registers one world prefab through `MakeReeds("reeds", "reeds", "reeds.png")`. It has one facing (a
billboard), no skins, and no SG or brain registration, so the profile has no `declarations` or `replay`. The recorder
adds the `pickable` component's `Pause` / `Resume` and `WatchWorldState` / `StopWatchingWorldState` (the latter two
recorded as literal component calls, so `MakeNoGrowInWinter`'s `pickable:WatchWorldState("iswinter", TogglePickable)`
and its immediate `TogglePickable` `Resume` are captured). Two MasterSim seeds expose the `SetFrame(math.random(84) - 1)`
draw, the `SetMultColour(0.75 + math.random() * 0.25)` draw and `MakeSmallPropagator`'s random values; the config checks
every draw against the presets and keeps the presets. The tuning rows give `REEDS_REGROW_TIME` and `SMALL_FUEL`; the
clips come from the `grass` bank in `grass.zip`.

The generated schema supplies the bank/build archives, the looping `idle` clip, the 18-clip `grass` bank table (idle,
picking, picked, grow and the grass-tuft clips), the tags `plant` / `silviculture`, the minimap icon, the idle frame
count (84), the colour preset, the regrow time, `pickable.product` (`cutreeds`) and `picksound`, `fuel` (15), the
`burnable` `fxLevel` / `burnTime` / `burnFx` (`fire`), the `small` propagator preset and the `hauntable` cooldown (5).
`clipsNotInBank` is `{}` and `dynamicClips` is `[]`.

Only the three pickable callbacks are left unexecuted: `onpickedfn` (pickup sound, `picking` → `picked`), `onregenfn`
(`grow` → looping `idle`) and `makeemptyfn` (`picked`). `AddToRegrowthManager`'s `onremove` / `despawnedfromhaunt`
listeners, `MakeNoGrowInWinter`'s winter watch, the burn/ignite/extinguish/burnt callbacks and the `SoundEmitter` are
recorded but, like the existing TS port's note, remain unimplemented behaviour for the TS port to fill.

## Carrot planted

```sh
pnpm extract:lua --prefab carrot_planted
pnpm extract:lua --prefab carrot_planted --unexecuted
pnpm extract:lua --prefab carrot_planted --scaffold fn
pnpm extract:lua --prefab carrot_planted --check
```

`prefabs/carrot.lua` registers one world prefab, `carrot_planted`; the edible `carrot` item is `veggies.lua`'s. It sets
no Transform face mode (one facing), has no skins, and sets no SG or brain, so the profile has no `declarations` or
`replay`. The client returns at the pristine boundary after declaring the `carrot` bank/build and the `planted` clip.
MasterSim adds `inspectable`, `pickable`, `MakeSmallBurnable`, `AddToRegrowthManager`, `MakeSmallPropagator`,
`halloweenmoonmutable` and `hauntable`. Two MasterSim seeds expose `MakeSmallPropagator`'s random values, which the
config checks against the `small` preset; the tuning row gives `HAUNT_TINY`, which the config compares with the haunt
value.

The generated schema supplies the `carrot.zip` archive, bank and build, the `planted` clip whose `PlayAnimation` omits
the loop argument, the eight-clip bank table (the planted art shares the item's bank: `cooked`, `idle`, `planted`,
`snowman_decor`, `snowman_decor_flip`, `spin_loop`, `spin_pre`, `spin_pst`), no tags from the prefab file itself,
`scrapbook_anim` (`planted`), `pickable.product` (`carrot`) / regrow time (10) / `picksound` / `remove_when_picked` /
`quickpick`, the `burnable` `fxLevel` / `burnTime` / `burnFx` (`fire`), the `small` propagator preset, the haunt value
(1) and `halloweenmoonmutable`'s mutated prefab (`carrat_planted`, the source's spelling). `clipsNotInBank` is `{}` and
`dynamicClips` is `[]`.

`--unexecuted` lists nothing: the client and MasterSim scenarios together run every prefab line and branch. Recorded
but not implemented in TS yet: `AddToRegrowthManager`'s `onremove` / `despawnedfromhaunt` listeners (the
`regrowthmanager` world component), `halloweenmoonmutable`'s mutation, the burn callbacks, and the picked product
spawning through `pickable`.

## Evil flower

```sh
pnpm extract:lua --prefab flower_evil
pnpm extract:lua --prefab flower_evil --unexecuted
pnpm extract:lua --prefab flower_evil --scaffold fn --state-drafts
pnpm extract:lua --prefab flower_evil --scaffold onpickedfn --state-drafts
pnpm extract:lua --prefab flower_evil --scaffold onsave --state-drafts
pnpm extract:lua --prefab flower_evil --scaffold onload --state-drafts
pnpm extract:lua --prefab flower_evil --check
```

`prefabs/flower_evil.lua` registers one world prefab. It has one facing, no skins, and sets no SG or brain, so the
profile has no `declarations` or `replay`. The client returns at the pristine boundary before any clip plays. MasterSim
plays `names[math.random(#names)]`; the eight MasterSim seeds draw all of `f1`-`f8`, and the config fails unless the
draws equal the bank's `f<n>` clips. The schema keeps that preset as `names`.

| Scenario | Steps | Expected |
| --- | --- | --- |
| `client` | none | bank, build, `SetRayTestOnBB(true)`, tag `flower`, `pickupsound`; no `PlayAnimation` |
| `master` | save, `OnLoad` without data, without `anim` and with `f3`, save; pick without a picker, then by a `doer` without `skilltreeupdater` | saves the draw (`f6`), then `f3`; only the third load plays a clip; the second pick gives sanity -5 |
| `picked-without-skill` | pick by a `doer` with another skill | asks for `wendy_gravestone_1`, sanity -5 |
| `picked-with-skill` | pick by a `doer` with `wendy_gravestone_1` | sanity +5 |
| `master-seed-46` … `55` | none | the other five draws |

The recorder's `doer` stand-in takes two more options: `doer.sanity` gives it a `sanity` component that records
`DoDelta`, and `doer.skills` a `skilltreeupdater` whose recorded `IsActivated` answers from that list.

`--unexecuted` lists nothing. `clipsNotInBank` is `{}`; `dynamicClips` holds the two plays of `inst.animname` (Lua 21 and
61), whose values are `names`. The bank's ninth clip, `burnt`, is never played.

## Pond (`pond_mos`)

```sh
pnpm extract:lua --prefab pond_mos
pnpm extract:lua --prefab pond_mos --unexecuted
pnpm extract:lua --prefab pond_mos --scaffold pondmos
pnpm extract:lua --prefab pond_mos --scaffold commonfn
pnpm extract:lua --prefab pond_mos --scaffold OnInit
pnpm extract:lua --prefab pond_mos --check
```

`prefabs/pond.lua` returns three Prefabs that share `commonfn(pondtype)`; this profile records `pond_mos` (`pondmos`), the mosquito pond. The `pondfish` item and the `mosquito` child are separate prefabs. No SG or brain is set, so the profile has no `declarations` or `replay`. The scenarios run the time-0 `OnInit` task in night, day, winter and frozen/thawed states, so the `isday` / `snowlevel` watchers and the plant, freeze and thaw branches run; two seeds expose `math.random(TUNING.MOSQUITO_POND_CHILDREN.min, max)` and the `SpawnPlants` offsets. `marsh_plant` spawns are stubbed.

The schema supplies the `marsh_tile.zip` bank/build (and the prefab's `splash.zip`), the looping `idle_mos` clip, the 12-clip bank table, the four tags, the `pond_mos.png` minimap icon, the OnGround / background / sort-order 3 art placement, deploy radius 2, `no_wet_prefix`, `pondtype` `_mos`, `scrapbook_anim`, `inspectable.nameoverride` `pond`, the `pondfish` respawn time, `HAUNT_TINY`, the pond capsule (radius 1.95, height 2, mass 0 and the obstacle collision group/mask), the mosquito child spawner (3–4 children, 75 / 150 s periods, enabled) with its two world settings timers, `planttype` `marsh_plant`, `dayspawn` false and the 2–4 marsh plants. `clipsNotInBank` holds `idle_nitre` (the cave pond's acid branch) and `dynamicClips` the `"idle"..pondtype` plays.

Recorder additions: `fishable` (`AddFish`, `SetRespawnTime`, `Freeze`, `Unfreeze`) and `slipperyfeettarget` (`SetSlipperyRate`), appended to the existing `watersource` line so no runtime line numbers shift.

`--unexecuted` lists 17 functions and 4 branch/loop bodies. For `pond_mos`: `SpawnPlants`' early return (87-88), the `MOSQUITO_POND_CHILDREN.max == 0` branch (315-316), the disabled-spawner branch (323-324), `ReturnChildren`'s loop (279-283), `OnSave` / `OnLoad` / `OnPreLoadMosquito` (not called by a scenario) and `SlipperyRate` (passed as a callback, not called by the recorder's stand-in). The rest belong to the other two prefabs and are not applicable here: `pondfrog` (340-372), the cave pond's `PlayBubble` and acid helpers (374-505), `SpawnNitreFormations` / `DespawnNitreFormations`, and `OnPreLoadFrog` / `OnPreLoadCave`.

### Cave pond (`pond_cave`)

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab nitre_formation
python3 packages/prefab/scripts/import-rocks.py --prefab marsh_plant
pnpm extract:lua --prefab pond_cave
pnpm extract:lua --prefab pond_cave --unexecuted
pnpm extract:lua --prefab pond_cave --scaffold pondcave
pnpm extract:lua --prefab pond_cave --scaffold OnAcidLevelDelta_Cave
pnpm extract:lua --prefab pond_cave --check
```

`pond_cave` shares `commonfn("_cave")` with the other two ponds, then saves a nitre-formation layout, mines nitre through a `workable` and follows the acid rain level. It sets no SG or brain. The profile loads `prefabs/marsh_plant.lua` (the `pond_algae` plant) and `prefabs/nitre_formation.lua` as `prefabFiles`, and runs the acid grow, bubble, drain, rain-immunity and mined branches in two MasterSim seeds; an acid-level event without data and both sub-threshold bubble branches are included.

The schema supplies the `marsh_tile.zip` bank/build and `splash.zip`, looping `idle_cave`, the 12-clip bank table, the four tags, `pond_cave.png`, OnGround / background / sort order 3, deploy radius 2, `no_wet_prefix`, `pondtype _cave`, `scrapbook_anim`, `scrapbook_specialinfo` `PONDCAVE`, `pondeel` and its respawn time, `HAUNT_TINY`, the pond capsule, the `MINE` workable (3 works, savestate), and the acid branch: the work-start percentage, the `idle_cave` / `idle_nitre` / `splash_cave` / `bubble_cave` clips, the 3–4 nitre crystals at radius 0.25–1.5 with `idle1`–`idle3`, the `pond_algae` plant and the `acidleveldelta` / `gainrainimmunity` listeners. `clipsNotInBank` lists `idle_nitre` (the bank spells it `Idle_Nitre`) and `idle1` from the nitre bank; `dynamicClips` holds the computed `"idle"..pondtype` and `"idle"..v[4]` plays.

`--unexecuted` leaves the `SpawnNitreFormations` early return, `OnLoad`'s pending-task body, and the functions the cave pond never calls (`DespawnPlants`, `SlipperyRate`, `OnSnowLevel`, `OnPreLoadMosquito`, `ReturnChildren`, `OnIsDay`, `OnInit`, `pondmos`, `pondfrog`, `OnPreLoadFrog`). The cave pond never watches the snow level, so the shared freeze branch is not applicable here. `import-rocks.py` gained the `nitre_formation` and `marsh_plant` asset rows, and its committed merge markers were resolved.

## Tentacle

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab tentacle
pnpm extract:lua --prefab tentacle
pnpm extract:lua --prefab tentacle --declarations
pnpm extract:lua --prefab tentacle --replay
pnpm extract:lua --prefab tentacle --unexecuted
pnpm extract:lua --prefab tentacle --scaffold fn
pnpm extract:lua --prefab tentacle --scaffold "stategraphs/SGtentacle.lua#attack.onenter"
pnpm extract:lua --prefab tentacle --scaffold "stategraphs/SGtentacle.lua#@151:33"
pnpm extract:lua --prefab tentacle --check
```

`prefabs/tentacle.lua` registers one world prefab, `tentacle`, with no brain: it fights through `combat`'s retarget
function. Its `fn` sets `SGtentacle`, so the profile records the client and two MasterSim seeds, and five MasterSim
replays. `tentacle.zip` holds both the `tentacle` bank and its build; the one archive is mirrored by `import-rocks.py`.
The schema supplies the archive, bank, build, `buildArchives` (`SetBuild`'s `tentacle.zip` first, then `frozen.zip`
from the frozen replay's recorded `swap_frozen` override), looping `idle` clip, the 20-clip bank table, the six constructor tags,
the 0.25 / 2 cylinder, the stategraph name, health 500, combat range 4 / damage 34 / attack period 2 with the retarget
preset (2 ± 0.5), the sanity aura (-`SANITYAURA_MED`), the large freezable preset (shatter FX level 4, resistance 3),
`acidinfusible` (FX level 1, `ACID_INFUSION_MULT.BERSERKER`), and the shared `tentacle` loot table with the
`lootdropper` chance table.

Shared recorder additions for this profile:

- `combat` keeps its target, damage, range and period, and `SetTarget` pushes `newcombattarget`; `TryAttack` answers
  the attack-state tag or a present target, and `DoAttack`/`StartAttack` are recorded. A replay entity argument is
  recorded as its replay ID.
- `acidinfusible` (`SetFXLevel`, `SetMultipliers`).
- `SoundEmitter` keeps its named sounds so `PlayingSound` answers what was played and killed; `SetParameter` and
  `KillAllSounds` are recorded.
- `Physics:GetMass` answers 0 before a mass was set.
- The `target` replay step sets the combat target by replay entity ID (`false` clears it):

| Scenario | Inputs and observed Lua results |
| --- | --- |
| `client`, `master`, `master-seed-43` | Seeds 42, 42 and 43. The client returns at `SetPristine`. Master adds health, combat, freezable, sanityaura, inspectable, lootdropper, acidinfusible and `SGtentacle`. The two seeds draw different retarget periods, each checked against 2 ± 0.5. |
| `replay-idle` | 305 ticks: `idle` times out into `rumble` (`ground_pre` → looping `ground_loop`, rumble sound started); 305 more: its timeout pushes `ground_pst` and returns to `idle`. |
| `replay-attack` | A `_combat` `_health` `character` target enters `taunt` (`breach_pre` → looping `breach_loop`); after .75 s `TryAttack` enters `attack_pre`, whose frame-20 timeline plays the emerge voice; `animover` enters `attack` (`atk_loop` → `atk_idle`) and the timeline fires both `DoAttack` hits, then `RemoveStateTag("attack")`; `animqueueover` attacks again while the target stays; clearing the target and `animqueueover` enters `attack_post` (`atk_pst`), whose `animover` kills the sounds and returns to `idle`. |
| `replay-taunt-cancel` | The target is cleared in `taunt`: its onupdate plays `breach_pst` and returns to `idle`. |
| `replay-hit-death` | `attacked` enters `hit`, whose `animover` enters `attack`; `death` enters `death` (death voice, `death` clip, dead colliders cleared, loot dropped); the frame-20 timeline plays the splat; the death `animover` runs the corpse handler, which finds `is_corpsing` false and stays in `death`. |
| `replay-frozen` | `freeze` enters CommonStates' `frozen` with the stubbed freezable frozen and not thawing (`queries`): looping `frozen` clip, freeze sound, `OverrideSymbol("swap_frozen", "frozen", "frozen")`. The TS replay test applies the same `queries` to the real freezable. |

`--unexecuted` lists three prefab functions: `retargetfn`, `shouldKeepTarget` and `OnAttacked`. The retarget function
and keep-target function are only called by `combat`'s own update, which the replay does not run, and no replay attacks
the tentacle. The SG unexecuted list after the replays holds the electrocute branch of the `attacked` handler and
`onanimover` (the electrocute recovery callback); the frozen/thaw, electrocute and corpse states were not entered. The
corpse state's `start_anim` clip is a `dynamicClips` entry; `clipsNotInBank` is `{}`.

## Grass gekko

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab grassgekko --check
pnpm extract:lua --prefab grassgekko
pnpm extract:lua --prefab grassgekko --declarations
pnpm extract:lua --prefab grassgekko --replay
pnpm extract:lua --prefab grassgekko --unexecuted
pnpm extract:lua --prefab grassgekko --scaffold OnLoad
pnpm extract:lua --prefab grassgekko --scaffold 'stategraphs/SGgrassgekko.lua#scare.onenter'
pnpm extract:lua --prefab grassgekko --check
```

`prefabs/grassgekko.lua` registers one world prefab, `fn`, with the `grassgecko` bank and build (`grassgecko.zip`,
mirrored by `import-rocks.py`), four facings and no skins. The recorder adds `combat:SetHurtSound`,
`herdmember:SetHerdPrefab`, the graph's `sg.mem` proxy, the electrocute FX's `SetFxTarget` and, under the replay world,
`PlayFootstep`, `GetNearestPlayer` and `FaceAwayFromPoint`. The replays load `componentutil.lua` for
`CanEntityBeElectrocuted` and `EntityHasCorpse`, stub `electrocute_fx`, and answer `freezable:IsFrozen` / `IsThawing`,
`sleeper:IsAsleep` and `drownable:GetFallingReason` through `queries`.

Construction scenarios:

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | Pristine boundary after the tags. |
| `master` (42) | `timerdone` `other`, then `growTail`; `OnLoad({})` | `other` is ignored; `growTail` sets `tailGrowthPending`; with no timer `OnLoad` keeps the tail. |
| `master-seed` (43) | Second seed | Different `testperiod` (within `GetRandomWithVariance(12, 4)`), `nap_interval` and `nap_length`, and a different small propagator draw. |
| `master-load-tail` (44) | `timer:StartTimer('growTail', 960)`, `OnLoad({})` | `hasTail` false and `AnimState:Hide("tail")`. |
| `master-catnap` (45) | No player near, dry; `SleepTest` at t10 and t200, `WakeTest` at t210 and t300 | `SleepTest` returns nil before `nap_interval`, then true and draws `nap_length`; `WakeTest` returns nil before `nap_length`, then true and draws `nap_interval`. |
| `master-player-rain` (46) | Player near, raining, asleep | `SleepTest` nil, `WakeTest` true; the playerprox near callback wakes the sleeper. |

Replays (MasterSim, start tick 90, `math.random()` fixed at .5; animation completion follows the bank's frame counts):

| Replay | Steps | Expected transitions (tick:state) |
| --- | --- | --- |
| `replay-wander` | herd at 4 | `52:idle` (idle loop restarts), `78:walk_start`, `84:walk`, which restarts on each animover (footsteps at frames 1, 8 and 15), then Wander holds and `184:idle`. |
| `replay-wander-home` | herd at 20 | Beyond `GetWanderDistFn`'s 8: `GoToPoint` home, `9:walk_start`, `15:walk`. |
| `replay-flee-stop` | `scarytoprey` hunter at 3, then `removeTarget` | `2:scare` (`tail_off`: frame-4 `cutgrass` loot and a 960 s `growTail` timer), `13:run` with the tail hidden, `18:run_stop`, `30:idle`. |
| `replay-scare` | hunter; `attacked` (damage 10), then `electrocute` | `2:scare`, `13:run`, `27:hit` → frame 5 `33:run`, `34:electrocute` (0.4 s from `burn_on_electrocute`, `Ignite` on exit), `46:electrocute_pst` → frame 4 `51:scare` (no loot with the tail gone), `62:run`. |
| `replay-regrow` | `timerdone` `growTail` | `52:regrow_tail` from idle's animover (`Show("tail")`, frame-5 sound), `76:idle`. |
| `replay-sleep` | `gotosleep`, `onwakeup` | `1:sleep`, `56:sleeping`, `111:sleeping`, `116:wake`, `128:idle`, then Wander's `walk_start`. |
| `replay-wake-scared` | hunter; `gotosleep`, `onwakeup` | `1:sleep`, `4:wake`, frame 1 `WantsToRun` → `6:scare`. |
| `replay-emerge-player` | `goToState: 'emerge'`, player at 5 | `FaceAwayFromPoint(5, 0, 0)`, frames 12/32/45; the early animover is ignored, `61:idle`, then RunAway from the player → `61:scare`. |
| `replay-emerge-alone` | `goToState: 'emerge'` | `SetRotation(math.random(360))`. |
| `replay-freeze` | `IsFrozen` true; `freeze`, `onthaw`, `unfreeze` | `1:frozen` (`swap_frozen` override), `4:thaw` (`frozen_loop_pst`, thawing sound), `7:hit` (sound killed, override cleared). |
| `replay-death` | `death` (`cause: 'unknown'`) | `1:death`, loot dropped, sounds at frames 3 and 9; with `is_corpsing` nil the animover keeps `death`. |

`grassgekko.schema.ts` supplies the archive, bank, build, initial `idle_loop`, four facings, the 22-clip table and
`clipSeconds`, tags, physics (mass 1, radius 0.5), shadow, the stategraph and component list, health 150, hurt sound,
run/walk speeds, the shared loot table (`plantmeat` 1, `cutgrass` .75 ×2), playerprox distances (3, 4), the herd
prefab, the sleeper test period (`GetRandomWithVariance(12, 4)`) and catnap ranges, the tail regrow time, the brain's
period (.25), RunAway distances (7/12 for `scarytoprey` and `player`) and wander distance (8), burnable and freezable
settings with the `PLANTMOB` burn time and fire damage scale, the `small` propagator preset and the hauntable panic
settings. `clipsNotInBank` is `{ atk }`: the combat `attack` state plays `atk`, which the bank lacks, and nothing
reaches that state. `dynamicClips` are the sink/wash-ashore (`v`) and corpse (`start_anim`) clip variables.

### Grass gekko coverage

`prefabs/grassgekko.lua`: only `GetRunAngle` (24–44) is unexecuted. Nothing calls this file-local (the brain's RunAway
has no safe-point function), so the port needs nothing for it. The `grass.lua` morph that spawns a gekko and sends it
to `emerge` is outside this prefab; the replays enter `emerge` with `goToState`.

`declarations.functions` lists 145 SG, brain and behaviour functions. The `--unexecuted` SG and brain regions fall into
these groups:

| Lua regions | Disposition |
| --- | --- |
| `SGgrassgekko.lua` 17 (indeterminate), 32–33 locomote `else` | Line 17 shares its line with the guard. The `else` needs a `running` state without `moving`; every `running` state (`scare`, `run`) is also `moving`, so it is unreachable. Port as declared. |
| `SGgrassgekko.lua` 113–120 `walk_stop`, 128–134 `run_start` | Unreachable: locomote never enters them. Port as declared. |
| `SGgrassgekko.lua` 105, 187–188 walk frame 23, run frames 15 and 23 | `walk_loop` has 18 frames and `run_loop` 12, so animover leaves first. Keep the timeline entries; they do not fire. |
| `SGgrassgekko.lua` 162 scare frame 15 | `tail_off` has 10 frames, so animover leaves for `run` first. |
| `commonstates.lua` 1420–1430 `attack.onenter` | No `doattack` handler; unreachable. |
| `commonstates.lua` sink, wash-ashore, void fall and abyss drop (2102–2435) | Need water or void terrain (`drownable`); outside these replays. Ported in `commonstates.ts` for the spiders. |
| `commonstates.lua` corpse (373–374, 2501–2610, 2862–2863, 2878–2882) | Needs `corpsepersistmanager` / lunar rift and `grassgekkocorpse`; out of scope. |
| `commonstates.lua` frozen guards (1290–1295, 1305–1306, 1324–1325), `ClearStatusAilments` 8–12 | Other freezable states (already thawing or not frozen) and pinnable; port from source. |
| `commonstates.lua` hit/electrocute recovery (101–138, 143–153, 164–174, 194–208, 238–272, 299–300) | Projectile, cooldown, resist, epic, stimuli and corpse branches; port from source. |
| `commonstates.lua` optional `fns` hooks (1209–1210, 1252–1253, 1454–1455, 1536–1537, 1560–1561, 1578–1579), `sounds` (1401–1402, 1524–1525), 1249–1250, `idleonanimover` 553–557 | SGgrassgekko passes no such hooks or `inst.sounds`; `idleonanimover` serves `attack` and `electrocute_pst`, which leaves at frame 4. |
| `commonstates.lua` 32–37 `onsleep` while jumping | No falling reason in these replays. |
| `behaviours/avoidelectricfence.lua`, `behaviours/panic.lua` | `ElectricFencePanicTrigger` and `PanicTrigger` never fire (no fence field, haunt, fire or lunar burn). |
| `behaviours/runaway.lua` constructor variants, `GetRunAngle` branches, `ShouldGoHome`, `Visit` options | grassgekko's RunAways take a tag, no safe point, no `runshomewhenchased` / `walk_instead`; the safe-distance stop (176–178) needs a moving hunter. Port the used paths. |
| `behaviours/wander.lua` 36–37, 64–65, `DBString`, `setdirectionFn`, aquatic, `ignore_walls`, `check_angle`, 186–187 | Options grassgekko's Wander does not pass, and debug strings. |

`grassgekkobrain.lua` requires `faceentity` and `leash` but builds neither node, so neither is listed. The real
sleeper stops the brain (`components/sleeper.lua` `GoToSleep`); the replays push `gotosleep` / `onwakeup` directly, so
the brain keeps running in `replay-sleep`.

## Bundle and bundle wrap

```sh
python3 packages/prefab/scripts/import-ground-items.py --check
pnpm extract:lua --prefab bundle
pnpm extract:lua --prefab bundle --unexecuted
pnpm extract:lua --prefab bundle --scaffold MakeBundle
pnpm extract:lua --prefab bundle --scaffold fn_L322C5
pnpm extract:lua --prefab bundle --scaffold UpdateInventoryImage
pnpm extract:lua --prefab bundle --scaffold OnWrapped
pnpm extract:lua --prefab bundle --scaffold OnUnwrapped
pnpm extract:lua --prefab bundle --scaffold onburnt
pnpm extract:lua --prefab bundle --scaffold onignite
pnpm extract:lua --prefab bundle --scaffold onextinguish
pnpm extract:lua --prefab bundle --check
pnpm extract:lua --prefab bundlewrap
pnpm extract:lua --prefab bundlewrap --unexecuted
pnpm extract:lua --prefab bundlewrap --scaffold MakeWrap
pnpm extract:lua --prefab bundlewrap --scaffold fn
pnpm extract:lua --prefab bundlewrap --scaffold OnStartBundling
pnpm extract:lua --prefab bundlewrap --check
```

`prefabs/bundle.lua` returns five containers, the bundles and their wraps. Two profiles record from it:

- `bundle`: `MakeBundle("bundle", 3, nil, { "waxpaper" }, nil, bundle)` (line 678). It has three sizes, no
  variations, `waxpaper` loot and no toss. The `bundle` setupdata (400–406) writes `SCANNABLE_RECIPENAME` in
  `common_postinit` and peeks into `bundle_container`.
- `bundlewrap`: `MakeWrap("bundle", "bundle_container", nil, false)` (line 679). It has no tag and `MED_FUEL`.

Both share the `bundle` bank and build in `bundle.zip`, have one facing and set no stategraph or brain, so neither
profile has `declarations` or `replay`. Wrapping and unwrapping run in the doer's components:
`components/bundler.lua` calls `bundlemaker:OnStartBundling(doer)` and later `unwrappable:WrapItems`, and
`unwrappable:Unwrap` (`components/unwrappable.lua:84–144`) spawns the wrapped items before it calls `onunwrappedfn`.
The scenarios run the callbacks these components call. The skins come from `prefabskin.lua`'s `bundle_init_fn` (2166)
and `bundlewrap_init_fn` (2149).

The shared recorder adds:

- the `unwrappable` and `bundlemaker` components, whose setters keep the callback for `run` steps; `Unwrap` is
  recorded only;
- a `doer` callback argument, an entity that records `SoundEmitter:PlaySound`;
- `skinNames: true` on a scenario. The engine names the skin before `init_fn`, so `inst:GetSkinName()` returns the
  skin. `UpdateInventoryImage` and `AddSkinSounds` read the name.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `bundle` `client` (42) | Client | The bank and build `bundle`, `idle_large` without a loop (also `scrapbook_anim`), the tags `bundle`, `unwrappable` and `canpeek`, `SCANNABLE_RECIPENAME = "bundlewrap"` and `scrapbook_specialinfo = "BUNDLE"`, then the pristine boundary. |
| `bundle` `master` (42, skins) | `onwrappedfn` with 1, 3 and 4 items and a doer, then `onunwrappedfn` at (1, 0, 2) with the doer | Image `bundle_large` at construction, then `_small` / `_medium` / `_large`: each writes `suffix`, changes the image to `bundle<suffix>`, plays `idle<suffix>` once, writes `scrapbook_anim` and plays `dontstarve/common/together/packaged` on the doer. Unwrapping spawns `waxpaper`, then pushes `unwrappeditem` `{ bundle, doer }` on it. It spawns `bundle_unwrap` at the position, plays the sound and removes the bundle. `OnSave` and `OnPreLoad` are written as nil. Each of the six skins calls `SetSkin(<skin>, "bundle")`, then `ChangeImageName(<skin>)` and `ChangeImageName(<skin>_small)`. `bundle_metal` writes `skin_wrap_sound`. |
| `bundle` `master-seed` (43) | `onwrappedfn` with 2 items | `_medium`, plus the second propagator and flashpoint draws. |
| `bundle` `master-burn` (44) | 4-item wrap without a doer, then ignite, extinguish, ignite and burnt, then `onunwrappedfn` at (3, 0, 4) | `canbeunwrapped` is written false, true and false. `onburnt` sets `burnt` and calls `Unwrap(nil, true)`. Unwrapping spawns only `ash`, plays no sound and removes the bundle. |
| `bundlewrap` `client` (42) | Client | `idle` without a loop, no tags, `pickupsound = "paper"`, `scrapbook_specialinfo = "BUNDLEWRAP"`. |
| `bundlewrap` `master` (42, skins) | `onstartbundlingfn` with a doer | It sets the stack size to `STACK_SIZE_MEDITEM` (20), sinks, uses `SetBundlingPrefabs("bundle_container", "bundle")` and sets the fuel value to `MED_FUEL` (45). `OnStartBundling` takes one wrap with `stackable:Get()` and removes it. Each skin calls `SetSkin(<build>, "bundle")`, `ChangeImageName(<skin>)` and `bundlemaker:SetSkinData(<build>, nil)`. The build is `build_name_override`, and `skin_id` is nil in the recorder. `bundlewrap_metal` writes `skin_wrap_sound`. |
| `bundlewrap` `master-seed` (43) | None | The second propagator and flashpoint draws. |

Both configs check the `small` propagator preset and the prefab's own `flashpoint = 10 + math.random() * 5` (61,
380) against their ranges, and write the presets. `bundle.schema.ts` supplies:

- the archive, bank, build, initial clip and image, tags and physics;
- the item-count sizes;
- the wrap sound, loot, unwrap FX and burnt loot;
- the skins and the skin wrap sound;
- the burnable, propagator and launch-haunt settings;
- the clip table.

`bundlewrap.schema.ts` supplies the art, `pickupsound`, stack size, bundling prefabs, fuel, skins, the build each skin
passes to `SetSkinData`, the skin wrap sound, the burn and haunt settings and the clip table. Both clip tables hold the
five clips of the `bundle` bank: `idle`, `idle_small`, `idle_medium`, `idle_large` and `unwrap`. Each clip covers eight
facings. `clipsNotInBank` is `{ idle_onesize }`: the static scan of `"idle"..suffix` (254) includes `_onesize`, but only
one-size bundles build it. `dynamicClips` lists line 254, the initial `anim` (333) and the jiggle plays (124–179).
The jiggle plays belong to `gift`.

### Bundle coverage

The rows cover every `--unexecuted` region of both prefabs in `prefabs/bundle.lua`.

| Lua location | Disposition |
| --- | --- |
| 3–5 `OnStartBundling` | `bundle`: not applicable (bundlewrap's). `bundlewrap`: run. |
| 19–65 `MakeWrap` `fn`; 32–33 `tag` | `bundle`: not applicable. `bundlewrap`: run; the bundle wrap passes no tag. |
| 76–103 `MakeContainer` `fn` | `bundle_container` is a separate prefab. `bundler` spawns it to wrap and `unwrappable:PeekInContainer` spawns it to peek. It is outside this scope. |
| 108–119 `onburnt`, `onignite`, `onextinguish`; 229–317 `UpdateInventoryImage`, `OnWrapped`, `OnUnwrapped`, `OnSave`, `OnPreLoad`; 322–395 `MakeBundle` `fn` | `bundlewrap`: not applicable (bundle's). |
| 121–189 `DoJiggle`, `TryRestartJiggle`, `StopJiggle`, `UnwrapDelay`, `MakeJiggle` | Not applicable. Only `gift`'s `master_postinit` sets `inst.MakeJiggle`. `OnPreLoad` with a saved `jiggle` and `prefabs/giftsurprise.lua:11–12` (on `wrappeditem`) call it only when it exists. |
| 199–200, 231–234, 251–252 variation branches; 305–317 `OnSave` / `OnPreLoad` | Not applicable. `bundle` has no `variations`, so it saves no fields of its own. |
| 262–267 jiggle on large wrap | Not applicable. `inst.jiggle` is never set. |
| 282–283 `item.Physics:Teleport`; 287–291 loot `InheritMoisture` / `OnDropped` | The `waxpaper` spawn stub has no physics and no `inventoryitem`, so the recording takes `Transform:SetPosition`. The real `waxpaper` (`prefabs/waxpaper.lua`) has inventory physics and an `inventoryitem`. Port the Lua: teleport, inherit the bundle's moisture and wetness. `bundle` passes no `tossloot`, so 289–291 do not apply. |
| 368–369 `inventoryimage` image; 387–388 `master_postinit` | Not applicable. `bundle` passes no `inventoryimage`, and its setupdata has no `master_postinit`. |
| 410–698 other setupdata callbacks | Not applicable (other bundle prefabs). |

`skin_sound.open_ui` of `bundlewrap_metal` (`prefabs/skinprefabs.lua`) is read by `components/container.lua:642`
through the bundling container's skin build. That container is outside this scope. `skin_id` comes from the engine's
`SpawnPrefab` and is not recorded. `bundlewrap_clear_fn` and `bundle_clear_fn` do not run.

## Glommer

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab glommer --check
python3 packages/prefab/scripts/import-ground-items.py --check
pnpm extract:lua --prefab glommer
pnpm extract:lua --prefab glommer --declarations
pnpm extract:lua --prefab glommer --replay
pnpm extract:lua --prefab glommer --unexecuted
pnpm extract:lua --prefab glommer --scaffold fn
pnpm extract:lua --prefab glommer --scaffold OnSpawnFuel
pnpm extract:lua --prefab glommer --scaffold 'stategraphs/SGglommer.lua#idle.onenter'
pnpm extract:lua --prefab glommer --scaffold 'stategraphs/SGglommer.lua#StartFlap'
pnpm extract:lua --prefab glommer --scaffold 'brains/glommerbrain.lua#GlommerBrain:OnStart'
pnpm extract:lua --prefab glommer --scaffold 'ocean_util.lua#LandFlyingCreature'
pnpm extract:lua --prefab glommer --check
```

`prefabs/glommer.lua` registers one world prefab, `fn`, with the `glommer` bank and build (`anim/glommer.zip`,
mirrored by `import-rocks.py`), four facings, `SGglommer` and `glommerbrain`. Its one skin, `glommer_fantasy`, comes
from `glommer_init_fn` → `basic_init_fn`; `dynamic/glommer_fantasy.zip` is already mirrored by `import-ground-items.py`
(shared with `glommerflower_fantasy`). The profile requires `ocean_util` (`LandFlyingCreature` / `RaiseFlyingCreature`,
which the graph calls at load) and `components/sleeper` (`DefaultSleepTest`). The replays also load `componentutil`,
`behaviours/doaction` (77 brains require it before `glommerbrain` in game) and `physics` (`CollisionMaskBatcher`), and
trace `ocean_util.lua`. The sandbox's `TheWorld` answers `CanFlyingCrossBarriers()` with `cancrossbarriers_flying`
(`forest.lua:745`, `cave.lua:540`, `world.lua:395`), and the recorder accepts `maprevealable:SetIconPrefab` and
`follower:IsNearLeader`. `tagged:glommerflower` is a callback argument whose `HasTag` answers from the listed tags.

Construction scenarios:

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | Pristine boundary after the tags; `floater` and `maprevealable` stop at the client branch. |
| `master` (42, `skins`) | Leader `tagged:glommerflower`, `startfollowing`, `stopfollowing`; leader `tagged:player`, `startfollowing`; `OnSave`; `OnLoad({ ShouldLeaveWorld: true })`, `OnLoad()`, `OnSave`; `OnSpawnFuel(self, glommerfuel)`; `OnEntitySleep` | `OnStartFollowing` reads the leader's `HasTag("glommerflower")`: the flower adds `companion`, `OnStopFollowing` removes it, the player adds nothing. `OnSave` writes `{}` then `{ ShouldLeaveWorld: true }`; `OnSpawnFuel` calls `sg:GoToState("goo", fuel)`; `OnEntitySleep` with `ShouldLeaveWorld` calls `inst:Remove()`. |
| `master-seed` (43) | `OnLoad({ ShouldLeaveWorld: false })`, `OnSave`, `OnEntitySleep` | Second `GetRandomWithVariance(6, 2)` test period; `OnSave` writes `{ ShouldLeaveWorld: false }`; `OnEntitySleep` keeps it. |
| `master-night-near` (44) | Night, `IsNearLeader` true | `ShouldSleep` true; `ShouldWakeUp` false; `IsNearLeader(7)` and `IsNearLeader(14)`. |
| `master-night-fullmoon` (45) | Full moon, near | `ShouldSleep` false (`TheWorld.state.isfullmoon`). |
| `master-night-far` (46) | Night, `IsNearLeader` false | `ShouldSleep` false; `ShouldWakeUp` true. |
| `master-day` (47) | Day, near | `ShouldSleep` false (`DefaultSleepTest`); `ShouldWakeUp` true. |

Replays (MasterSim, start tick 90, `scheduler: true`, `math.random()` .5 unless stated; animation completion follows
the bank's frame counts). Every replay runs `idle.onenter`'s `StartFlap`, whose `DoPeriodicTask(4*FRAMES)` plays
`flap` every 4 ticks from `scheduler.lua` until `StopFlap` cancels it (`SGglommer.lua:29`).

| Replay | Steps | Expected transitions (tick:state) and results |
| --- | --- | --- |
| `replay-wander` | 48, animover, 35, animover, 106, animqueueover, 3 | `0:idle`, `49:idle` (idle voice at frame 3: ticks 4, 52), Wander `GoToPoint` at 77 → `78:walk_start` (`walk_pre`), `84:walk` (`walk_loop` looped; `SetTimeout` 1.1667 re-enters at 120, 156), Wander stops at 183 → `184:walk_stop` (`walk_pst`), `190:idle`. |
| `replay-bored` | random .9; 48, random .01, animover, 70, random .5, animover, 2 | `49:bored`: `LandFlyingCreature` at frames 11/33/54 (mask 17632) and `RaiseFlyingCreature` at 18/38/60 (19488), sounds at 6/12/25/34/45/55; `onexit` raises again; `119:idle`, `119:walk_start`. |
| `replay-follow` | leader `flower` at 10; 7, animover, 15, `removeTarget`, 8, animqueueover, 2 | `GoToPoint(10, 0, 0, run=true)` → `2:walk_start`, `8:walk` (locomote each tick, `locomotor.lua:1638–1649`); `GetLeader` nil after removal → Follow stops at 24 → `25:walk_stop`, `31:idle`. |
| `replay-face` | leader at 5; 20, `removeTarget`, 20 | Within `MAX_FOLLOW_DIST`, Follow fails and FaceEntity runs with target `flower` (`locomotor:Stop()`), no transition; after removal `GetLeader` returns nil, FaceEntity fails at 24 and Wander runs from 25. |
| `replay-follow-arrive` | leader at 10; 7, animover, 3, `moveTarget` 3,0,0, 13, animqueueover, 20 | `2:walk_start`, `8:walk`; once the leader is at 3, Follow stops and FaceEntity `FacePoint(3, 0, 0)` at 17 → `18:walk_stop`, `24:idle`. |
| `replay-haunt-panic` | setup: hauntable `onhaunt(self, tagged:playerghost)`; 7, animover, 30 | Haunt wakes the sleeper and sets `hauntable.panic` (3 s); PanicTrigger → `RunInDirection` → `2:walk_start`, `8:walk`. |
| `replay-flyaway` | setup `OnLoad({ ShouldLeaveWorld: true })`; `actions: ['GOHOME']`; 151 | `WanderOff`'s `GOHOME` `actionIntent` at 1 → `1:flyaway` (`walk_pre`); frame 9 (tick 11) pushes `walk_loop` looped and `SetMotorVel(0, 6.5, 0)`; frame 150 (`flyawayRemoveSeconds` 5) calls `inst:Remove()`. |
| `replay-goo` | `run` `OnSpawnFuel` with `item:glommerfuel`; 35, animover, 2 | `0:goo` (`place`): fuel `Hide` at 0, sounds at frames 10/12, `Show` at 30 (tick 31), `36:idle`. |
| `replay-sleep` | `gotosleep`, `onwakeup` | `1:sleep` (`sleep_pre`, `LandFlyingCreature`), `17:sleeping` (frame 0 `StopFlap`, frame 35 `StartFlap` + voice), `73:sleeping`, `78:wake` (`sleep_pst`, `RaiseFlyingCreature`; no wake timeline, see below), `97:idle`, `97:walk_start`. |
| `replay-freeze` | `IsFrozen` true; `freeze`, `onthaw`, `unfreeze` | `1:frozen` (`StopFlap`, land), `4:thaw` (`frozen_loop_pst` looped; raise on exit, land on enter), `7:hit` (frame 0 `StartFlap`, hurt voice), `17:idle`. |
| `replay-hit-electrocute` | `attacked`, then `electrocute`, 35 | `1:hit`, `11:idle`; `13:electrocute` (`shock_loop` looped, 0.8 s timeout), `38:electrocute_pst` (`shock_pst`), `48:idle`. |
| `replay-death` | `death` | `1:death` (`death`), collision mask 32 (`RemovePhysicsColliders`), `DropDeathLoot`; frame 10 `LandFlyingCreature` (mask 224) then `StopFlap`; frame 18 sound. |
| `replay-death-corpse` | `health.is_corpsing` true; `death`, 30, animover, 1 | `1:death` (`death2` from `deathanimfn`), `31:corpse` playing `corpse` looped. |

`glommer.schema.ts` supplies the archive, bank, build, initial `idle_loop`, four facings, the clip table with frame
counts, tags, physics (mass 1, radius .5, collision mask 32, 1024, 16384), shadow, minimap and `maprevealable` icon prefab,
the floater size, the stategraph, brain module and component list, the fantasy skin archive, the loot table
(`monstermeat` ×3, `glommerwings`, `glommerfuel` ×2), sleeper settings (`watchlight`, resistance 3, test period
`GetRandomWithVariance(6, 2)`, `WAKE_TO_FOLLOW_DISTANCE` 14, `SLEEP_NEAR_LEADER_DISTANCE` 7), the `SANITYAURA_TINY`
aura, walk speed 6, `allowocean` path caps, periodicspawner (`glommerfuel`, 960 + 960 s), freezable (shatter level 3,
resistance 2, `glommer_body`), hauntable (panic, cooldown 5, `HAUNT_PANIC_TIME_SMALL`), the brain's period (.25),
Follow distances (0/4/6) and wander distance (10), the flap period (4 frames) and the flyaway removal time (5 s).
Glommer never calls `health:SetMaxHealth`, so its maximum health is `components/health.lua`'s constructor default.

`clipsNotInBank` is `{ atk, idle }`: the combat `attack` state plays `atk` and `AddSimpleActionState`'s `action` state
plays `idle`; nothing reaches either state. `dynamicClips` are `AddCombatStates`' death expression
(`deathanimfn` → `death2` when corpsing, else `death`) and the corpse `start_anim`.

Source quirk: `SGglommer.lua:257` passes `endtimeline` to `AddSleepStates`, but `commonstates.lua:1257` reads
`timelines.waketimeline`, so `wake` has no timeline and that `StartFlap` closure never runs; the flap restarts in
`idle.onenter`. In `death` frame 10, `stategraph.lua:261`'s unstable `table.sort` orders `LandFlyingCreature` (line 229)
before `StopFlap` (line 228).

### Glommer coverage

`prefabs/glommer.lua`: every function and branch ran. `declarations.functions` lists 134 functions: 42 in
`SGglommer.lua`, 50 in `commonstates.lua`, 7 in `glommerbrain.lua`, 4 in `braincommon.lua`, 29 in `behaviours/`
(`follow`, `faceentity`, `wander`, `panic`, `avoidelectricfence`) and 2 in `ocean_util.lua`; each has its `--scaffold`
selector, signature, `referencedBy` and the replays' `functionCall` records. The `--unexecuted` SG and brain regions:

| Lua regions | Disposition |
| --- | --- |
| `SGglommer.lua` 23 (indeterminate) | `if inst.FlapTask then return end` shares its line with the guard. Port as declared. |
| `SGglommer.lua` 188–189 `thaw` unfreeze `else` | Glommer's graph has `hit`, so the `else` is unreachable. |
| `SGglommer.lua` 257 `endtimeline` | Never runs (the quirk above). Keep it out of `wake`. |
| `commonstates.lua` 349–357, 1420–1430 `onattack` / `attack.onenter` | No `doattack` sender and no `atk` clip; unreachable. |
| `commonstates.lua` 487–518 `action` state | No ActionHandler maps to it (`GOHOME` → `flyaway`). |
| `commonstates.lua` corpse (373–374, 2501–2610, 2878–2882) | Needs `glommercorpse` through `TryEntityToCorpse` / `corpsepersistmanager`; out of scope. `replay-death-corpse` covers `death2` → `corpse`. |
| `commonstates.lua` hit/electrocute recovery (101–138, 143–153, 164–174, 194–208, 238–272, 299–300) | Projectile, cooldown, resist, epic, stimuli and corpse branches; port from source. |
| `commonstates.lua` optional `fns` hooks (683–687, 711–712, 737–742, 1454–1455, 1536–1537, 1560–1561, 1578–1579, 2534–2535), `sounds` (1401–1402, 1524–1525), 1553–1558 `burn_on_electrocute`, 1249–1250 | SGglommer passes no such hooks, `inst.sounds` or burnable; `wake` is entered after `sleeper` woke. |
| `commonstates.lua` 8–12 `ClearStatusAilments`, 32–37 `onsleep` while jumping, 398–399 run locomote | Frozen / pinnable ailments, falling reasons and running (glommer has no run state) are outside these replays. |
| `behaviours/avoidelectricfence.lua` | `ElectricFencePanicTrigger` never fires (no fence field). |
| `behaviours/follow.lua` distance functions, `DBString`, platforms, 94–96 `BACKOFF` start, 102–103 `wasrunning`, 115–122 target change, 139–160 | Glommer's Follow passes constants and a fixed leader; `BACKOFF` needs `min_dist` > 0 and 102–103 needs a running approach that stops. |
| `behaviours/faceentity.lua` 35–45 | No `alert` state and no timeout. |
| `behaviours/wander.lua` 36–37, 50–51, 64–65, `DBString`, far-from-home, `setdirectionFn`, aquatic, `ignore_walls`, `check_angle`, 186–187 | Options glommer's Wander does not pass; the follow position stays within 10. |

The real `sleeper` stops the brain (`components/sleeper.lua` `GoToSleep`); `replay-sleep` pushes `gotosleep` /
`onwakeup` directly, so the brain keeps running and `walk_start` follows `idle` at 97.

## Fruit fly fruit (`fruitflyfruit`)

```sh
python3 packages/prefab/scripts/import-ground-items.py --check
pnpm extract:lua --prefab fruitflyfruit
pnpm extract:lua --prefab fruitflyfruit --unexecuted
pnpm extract:lua --scaffold prefabs/fruitfly.lua --state-drafts
pnpm extract:lua --prefab fruitflyfruit --scaffold fruitfn --state-drafts
pnpm extract:lua --prefab fruitflyfruit --scaffold OnLoseChild --state-drafts
pnpm extract:lua --prefab fruitflyfruit --scaffold getstatus --state-drafts
pnpm extract:lua --prefab fruitflyfruit --scaffold OnPreLoad --state-drafts
pnpm extract:lua --prefab fruitflyfruit --scaffold OnSave_L516C1 --state-drafts
pnpm extract:lua --prefab fruitflyfruit --scaffold SpawnFriendlyFruitFly --state-drafts
pnpm extract:lua --prefab fruitflyfruit --scaffold OnInit --state-drafts
pnpm extract:lua --prefab fruitflyfruit --check
```

`Prefab("fruitflyfruit", fruitfn, fruitassets, fruitprefabs)` (`prefabs/fruitfly.lua:588`) is the Friendly Fruit Fly's
fruit: an inventory item with a `leader`, no SG and no brain, so there is nothing for `--declarations` or `--replay`.
The file's other three prefabs have their own profiles and share no function with `fruitfn`; their functions are not
applicable here. The second `OnSave` of the file (line 516) is selected as `OnSave_L516C1`. The fruit has no skins.
`import-ground-items.py` imports the fruit as a catalog item, with its `fruitflyfruit_dead.tex` image variant; the signatures are typed with `FruitFlyFruitInstance` from `packages/prefab/src/fruitflyfruit.ts`.

| Scenario | Input | Expected |
| --- | --- | --- |
| `client` | constructor without MasterSim | `fruitflyfruit` bank and build, `idle` not looping, tags `fruitflyfruit`, `nonpotatable`, `irreplaceable`; inventory physics (sphere 0.5, mass 1); floater `med`, scale 0.7 |
| `master` | `getstatus`, save; `onremovefollower(self, fly)`; `getstatus`, save; `onremovefollower` again | status nil, save `{}`; `OnLoseChild` adds `perishable` (`PERISH_FAST` 2880 s) and `show_spoilage`, shows `fruitflyfruit_dead`, plays `idle_dead`, removes `fruitflyfruit`, asks `IsHeld` (false), adds `fuel` (90), `MakeSmallBurnable` (7.5 s) and `MakeSmallPropagator`; status `DEAD`, save `{ deadchild: true }`; the second loss returns at once |
| `master-held` (seed 43) | `IsHeld` true, owner `catcher`; `onremovefollower` | `RemoveFromOwner(true)`, then the owner's `inventory.ignoresound = true`, `GiveItem(fruit)`, `ignoresound = false` |
| `master-load` | `OnPreLoad({})`, `OnPreLoad()`, save, `OnPreLoad({ deadchild: true })`, save | the first two change nothing (save `{}`); the third runs `OnLoseChild` (save `{ deadchild: true }`) |
| `master-init-spawn` | the 0 s task (`OnInit`), no fly in the world | `FindWalkableOffset(pos, angle, 35, 12, true)` (nil), `SpawnPrefab("friendlyfruitfly")`, `Physics:Teleport(0, 0, 0)` at the fruit, `FacePoint`, `follower:SetLeader(fruit)` |
| `master-init-rebind` | `OnInit` with a world `friendlyfruitfly` | `FindFirstEntityWithTag` finds it; no spawn; `SetLeader(fruit)` |
| `master-init-dead` | `OnPreLoad({ deadchild: true })`, `OnInit` | no search, no spawn, no `SetLeader` |
| `master-ocean` (seed 44) | floating | `SetFloatParams(-0.05, 1, 1)`, `float_fx_front` / `float_fx_back` |

The schema carries the art, the `idle` and `idle_dead` clips (4 frames, eight facings), tags, physics, floater and its
effects, `MakeHauntableLaunch` (cooldown 3), the `OnInit` delay and spawn search, and the dead fruit's clip, image,
tag, perish time, fuel, burnable and small propagator preset (checked on two seeds). `clipsNotInBank` is `{}` and
`dynamicClips` is `[]`.

`--unexecuted` lists, besides the other prefabs' 28 functions, one branch: `OnLoseChild`'s
`if owner.components.container ~= nil` (lines 489-492), the fruit held in a container such as a backpack or chest;
the recorder's `catcher` owner has only an `inventory`. Two arguments are recorded without a value they could take:
`FindWalkableOffset` finds no offset, so the offset ternary at line 525 keeps the fruit's position, and the found or
spawned fly's `health:IsDead()` answers false and its `follower.leader` is not the fruit, so the guard at lines 535-538
always passes.

The recorder additions are appended to existing lines and covered by `tools/profile/fruitflyfruit.test.mjs`:

- `worldTagComponents: { tag: [components] }`: `TheSim:FindFirstEntityWithTag` answers a recorded entity with that tag
  and these components instead of a bare `tagged:` argument.
- `spawnStubPhysics: true`: a `spawnStubs` entity gets `Physics`, so a spawn's `Physics:Teleport` is recorded.
- `inventoryitem:RemoveFromOwner` is recorded.

## Farm plot and plant_normal

`farmplot-config.mjs` runs `prefabs/farmplot.lua`, with `prefabs/farm_decor.lua` for the decor pieces, for
`slow_farmplot` and `fast_farmplot`. Its scenarios are client, MasterSim with `setfertilityfn` at each fertility
threshold, burnt (`burnable:SetOnBurntFn`, then `burntup` and `OnSave`) and hammered. The generated
`SLOW_FARMPLOT_CONFIG` holds each plot's level, minimap icon, `grower` setup, and normal and burnt decor lists.

`plant-normal-config.mjs` runs `prefabs/plant_normal.lua` for `plant_normal` and the three `plant_dug_*_fx`. The
`matured` scenario sets a carrot crop and runs the `crop` mature and wither callbacks. The recorder stores the `crop`
`Set*` callbacks and records `grower:Reset`.

## Shadow creatures

`shadowcreature-config.mjs` records `prefabs/shadowcreature.lua` for `crawlinghorror` and `terrorbeak-config.mjs` for
`terrorbeak`, on the client and MasterSim. `generated/crawlinghorror.schema.ts` holds what the two share (the
`shadow_creature` loot table, `SHADOWCREATURE_TARGET_DIST`, the aura) and the crawling horror's art, mult colour, tags,
walk speed, health, combat values, sanity reward and `inst.sounds`; `generated/terrorbeak.schema.ts` holds the
terrorbeak's. `walk_pre`, `walk_pst`, `atk` (and `walk_loop` for terrorbeak) differ in length by facing; the logical
AnimState keeps the first facing's length, as `import-animation-timings.py` does, and `facingDependent` lists them. The
recorder stubs `transparentonsanity`.

The terrorbeak's scenarios have `hasOcean: true`, which gives it `followtosea` and `ExchangeWithOceanTerror`. Its replays
run SGshadowcreature, shadowcreaturebrain and the original `shadowsubmissive.lua`, for both creatures.
[The checklist](../profile/terrorbeak-port.md) lists them.

## Shadow leech (`shadow_leech`)

```sh
uv run packages/prefab/scripts/import-rocks.py --prefab shadow_leech --check
pnpm extract:lua --prefab shadow_leech
pnpm extract:lua --prefab shadow_leech --declarations
pnpm extract:lua --prefab shadow_leech --replay
pnpm extract:lua --prefab shadow_leech --unexecuted
pnpm extract:lua --prefab shadow_leech --scaffold fn --state-drafts
pnpm extract:lua --prefab shadow_leech --scaffold OnFlungFrom --state-drafts
pnpm extract:lua --prefab shadow_leech --scaffold 'stategraphs/SGshadow_leech.lua#State:jump' --state-drafts
pnpm extract:lua --prefab shadow_leech --scaffold 'stategraphs/SGshadow_leech.lua#TryAttach' --state-drafts
pnpm extract:lua --prefab shadow_leech --scaffold 'stategraphs/SGshadow_leech.lua#@251:19' --state-drafts
pnpm extract:lua --prefab shadow_leech --scaffold 'brains/shadow_leechbrain.lua#Shadow_LeechBrain:OnStart' --state-drafts
pnpm extract:lua --prefab shadow_leech --scaffold 'behaviours/leash.lua#Leash:Visit' --state-drafts
pnpm extract:lua --prefab shadow_leech --check
```

`prefabs/shadow_leech.lua` registers one world prefab, `fn`, with the `shadow_leech` bank and build
(`anim/shadow_leech.zip`, mirrored by `import-rocks.py`), six facings, `SGshadow_leech` and `shadow_leechbrain`. It has no
skin and no save data of its own: `entitytracker` saves the daywalker it tracks and `OnLoadPostPass` hands the leech back
to it. `daywalker.lua` (not ported) spawns the leeches (`SpawnLeeches` → `OnSpawnFor`), attaches them
(`AttachLeech` → `SetLeechAttached` → `attached`) and throws them off (`OnFlungFrom`); in the replays the daywalker is a
replay entity whose `StartTrackingLeech`, `AttachLeech` and `OnAttachmentInterrupted` are recorded calls.

Construction scenarios:

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | `MakeCharacterPhysics(10, .9)` then the SANITY group colliding with SANITY and WORLD (4096; 4096, 224), six faces, 7 tags, `idle` looped, mult colour (1, 1, 1, .5), `transparentonsanity` (`most_alpha` .8, `osc_amp` .1, `ForceUpdate`); pristine boundary. |
| `master` (42, declarations) | `aurafn` with a crazy observer | entitytracker, sanityaura, health (100, `nofadeout`), combat, lootdropper (`nightmarefuel`), locomotor (run speed 6, no creep, `ignorecreep`), `SGshadow_leech`, the brain; `CalcSanityAura` returns -`SANITYAURA_MED` (-.667). |
| `master-daywalker` (43) | `aurafn` with a sane observer; `OnLoadPostPass`; `ToggleBrain(false)`, `ToggleBrain(true)`; `OnSpawnFor(tagged:daywalker, .4)`; `OnFlungFrom(tagged:daywalker, 1.5, false)` | `CalcSanityAura` returns 0; `SetBrain(nil)` then `SetBrain(shadow_leechbrain)`; `TrackEntity("daywalker", …)`, `ForceFacePoint(0, 0, 0)`, `sg:GoToState("spawn_delay", .4)`; `Follower:StopFollowing`, `SetRotation(rot + 180)`, `Physics:Teleport` 1.5 units along the rotation, `sg:GoToState("flung", 1.5)`. |

Replays (MasterSim, start tick 90, `scheduler: true`, `math.random()` .5, the original `entitytracker.lua`; animation
completion follows the bank's frame counts: idle 39, spawn 52, jump_pre 7, jump 23, flail_loop 12, flail_pst 14,
attach_loop 39, toss 26, disappear 15, appear 24, run_pre 8, run_loop 12, run_pst 12). The daywalker `daywalker1`
stands on the +x axis facing 90°. The brain thinks every .5 s (15 ticks); while the graph is `busy` its `jump` events are
ignored, and while `jumping` the `<jump guard>` fails the whole tree.

| Replay | Steps | Expected transitions (tick:state) and results |
| --- | --- | --- |
| `replay-spawn` (declarations) | daywalker at 4; `OnSpawnFor(daywalker1, .4)`; 67, animover, 14, 7, animover, 23, animover, 37, 14, animover, 2 | `0:spawn_delay` (`StartTrackingLeech`, `ForceFacePoint(4, 0, 0)`, `Hide`, timeout .4), `13:spawn` (`Show`, `spawn`; frame 35 at 49 drops `noattack` and `temp_invincible`), `68:idle`; the brain's `jump` at 81 → `82:jump_pre` (`leap`; onupdate faces the daywalker each tick), `89:jump` (`vocalization`, motor 4 / (11 frames) = 10.91, collides without SANITY; frames 11 and 12 `TryAttach` find it beyond 1.8; frame 15 at 105 drops `noattack`, motor × .35 = 3.82, SANITY again, `vocalization`), `112:flail` (`flail_loop` looped, timeout 1.2 s = 3 loops), `149:flail_pst`, `163:idle`. |
| `replay-attach-fling` | daywalker at 1.5; `TrackEntity`, `OnLoadPostPass`; 1, 7, animover, 12, `goToState: attached`, 20, `OnFlungFrom(daywalker1, 1.5, false)`, 26, animover, 37, `OnFlungFrom(daywalker1, nil, true)`, 3 | `OnLoadPostPass` calls `StartTrackingLeech`; `2:jump_pre`, `9:jump` (motor 4.09); frame 11 at 20: `TryAttach` calls `AttachLeech`, then `SetLeechAttached`'s `20:attached` (`attach_loop` looped, `Physics:SetActive(false)`, `notarget`, `SetBrain(nil)`, `suck` loop). No brain thinks until `40:flung`: `StopFollowing`, `SetRotation(270)`, `Teleport(1.5, 0, -1.5)`; attached's onexit `StopFollowing`, `SetActive(true)`, removes `notarget`, `SetBrain(shadow_leechbrain)`, kills `suckloop`, `OnAttachmentInterrupted`; flung `toss`, `fall_off`, motor -15; frame 18 at 59 drops the tags, motor -5.25, `vocalization`; `67:flail`; the random fling at 103: `SetRotation(360)`, `Teleport(.5, 0, 0)`, motor -10, `103:flung`. |
| `replay-hit` (`stategraphOnly`) | daywalker at 10, tracked; `attacked`, 13, `attacked`, 2, animover, 24, animover, 2, `ForgetEntity`, `ocean: true`, `attacked`, 15, animover, 2 | `1:hit` (`disappear`, `die`); the second `attacked` at 14 is ignored (`temp_invincible`; frame 12 adds `noattack` the same tick); animover: k = 1, radius `GetRandomMinMax(3, 8)` = 5.5 on the side away from the daywalker → `Teleport(-5.5, 0, 0)`, `16:appear` (frame 17 at 34 drops `temp_invincible`), `40:idle`; with no daywalker and impassable ground the four tries fail: `42:hit`, `57:appear` without a teleport. |
| `replay-death` (`stategraphOnly`) | `death`, 15, animover, 2 | `1:death` (`disappear`, `die`, `death_pop`, `DropLoot` at y = 1, `NOCLICK`, `persists = false`); animover → `inst:Remove()` at 16. |
| `replay-leash` | daywalker at 10, tracked; 11, animover, 12, `moveTarget` 5,0,0, 21, animover, 3 | Leash `Stop` at 1 then `GoToPoint(10, 0, 0, run)` every tick; `3:run_start` (`run_pre`; delaystart: frame 6 at 10 `RunForward`), `12:run` (`walk` loop, `RunForward`, timeout .4 s re-enters at 25); within 6 the brain's `jump` at 33 → `34:jump_pre` from `run` (kills `walkloop`), `45:jump`. |
| `replay-wander` | no daywalker; 86, animover, 102, animqueueover, 2, `goToState: spawn_delay`, 16, 52, animover, 2 | Leash and FaceEntity fail; Wander `Stop` at 1, `GoToPoint(-12, 0, 0)` at 77 → `78:run_start` (`run_pre`, `RunForward` at frame 6), `87:run` (`run_loop` looped, re-entered every .4 s), Wander stops at 183 → `184:run_stop` (`run_pst`, kills `walkloop`), animqueueover → `189:idle`; `190:spawn_delay` waits `math.random()` = .5 → `206:spawn`, `259:idle`. |
| `replay-target-lost` | daywalker1 and daywalker2 at 4; track daywalker1, 1, `removeTarget` + `onremove`, 8, animover, 24, animover, 37, 14, animover, 2, track daywalker2, 16, `removeTarget`, 3 | The brain's `jump` at 1 names daywalker1, removed before the graph handles it: `2:jump_pre` keeps no target, `10:jump` leaps 6 units along the rotation (motor 6 / (11 frames) = 16.36), `TryAttach(nil)` at frames 11 and 12; entitytracker forgot daywalker1, so Wander runs from 49; `34:flail`, `71:flail_pst`, `85:idle`. Tracking daywalker2: `jump` at 97 → `98:jump_pre`; removed at 102, onupdate drops it at 103. |

`shadow_leech.schema.ts` supplies the archive, bank, build, initial `idle` (looped), six facings, the clip table with
frame counts and `clipSeconds`, tags, mult colour, `transparentonsanity`'s values, physics (mass 10, radius .9, height 1,
friction 0, damping 5, group 4096, mask 4096 + 224), components, health (100, `nofadeout`), loot (`nightmarefuel`),
locomotor (run speed 6, no creep, `ignorecreep`), the crazy-observer aura (-.667), stategraph and brain module, the brain's
periods (.5 and .5), `JUMP_DIST` 6 and Leash's (0, 0, running), the graph's literals (`attachDistance` 1.8, jump
6 / 16.5 / 11 frames / .35, `flungSpeed` -10, `flailLoops` 3, hit teleport 4 tries / 8 / ±45°, `deathLootHeight` 1) and
the sounds the replays play. `config()` checks each literal against the recorded motor velocities, timeouts, teleports
and loot point.

`clipsNotInBank` is `{}` and `dynamicClips` is `[]`: every clip is a literal the bank has, and each has the facings
`SetSixFaced` needs.

Source quirks: `StateGraphInstance:PushEvent` (`stategraph.lua` 392-397) turns nil event data into `{ state = … }`, so a
`jump` pushed without a target would reach `jump_pre` with that table and fail at `target:IsValid()`; the brain always
passes the daywalker, and the event's `data.state` is written onto the daywalker entity. jump's target-less branch
(`SGshadow_leech.lua` 232-237) runs only when the target is invalid at jump_pre's entry. If the target becomes invalid
during jump_pre, onupdate clears `statemem.target` and the animover passes `statemem.targetpos`, a `Vector3`: jump
leaves `dist` nil and line 244 fails. `replay-target-lost` stops before that animover.

### Shadow leech coverage

`prefabs/shadow_leech.lua`: every function ran. `--unexecuted` lists lines 27-28 and 52-53 (the daywalker's
`StartTrackingLeech` call), because the construction scenarios' `tagged:daywalker` has no such method; both run in
`replay-spawn` and `replay-attach-fling` at tick 0. `declarations.functions` lists 82 functions (42 in `SGshadow_leech.lua`, 8 in `commonstates.lua`, 1 prefab instance function, `ToggleBrain`, 8 in `shadow_leechbrain.lua` and 23 in `behaviours/`: `leash`, `faceentity`, `wander`); each has its `--scaffold`
selector, signature, `referencedBy` / `calledBy` and the replays' `functionCall` records. The `--unexecuted` SG, brain and
behaviour regions:

| Lua regions | Disposition |
| --- | --- |
| `SGshadow_leech.lua` 181-184 `death.onexit` | "Shouldn't reach here": death's animover removes the leech. |
| `shadow_leechbrain.lua` 20-22 `KeepTarget`, `behaviours/faceentity.lua` 12-14, 20-27, 33-54 | Leash(0, 0) never fails while there is a target (`IsInsideLeash` compares with 0), so FaceEntity runs only when `GetTarget` is nil and never holds a target. Port as declared. |
| `behaviours/leash.lua` 15-16, 25-26 | `IsInsideLeash` against 0 is never true; `SUCCESS` needs the leech exactly on the daywalker. |
| `commonstates.lua` 400-401 walk, 583-584 `startonenter`, 588-589 no delaystart, 637-638 `endonenter`, 641-642 `softstop` | `OnLocomote(true, false)`: no walk states; SGshadow_leech passes `delaystart` and no `startonenter`, `endonenter` or `softstop`. |
| `behaviours/wander.lua` 36-37, 50-51, 57-58, 116-119, 127-129, 138-147, 150-154, 160-165, 172-174, 186-187 | Options `Wander(self.inst)` does not pass (no home, times, direction function, aquatic, walls). |
| `Leash:DBString`, `Wander:DBString`, `tostring_float`, `Wander:GetMaxDistSq` | Debug strings; `GetMaxDistSq` needs a home. |

Recorder additions (no line added to the runtime files):

- A replay entity with `methods: [...]` records those instance functions with their arguments, counts as an
  `EntityScript` for `EntityScript.is_instance`, and answers `GetAngleToPoint` and `Transform:GetRotation()` (its
  `rotation`).
- A replay `inst:SetBrain` is recorded at its caller and runs the original `EntityScript.SetBrain`, so the brain stops
  and restarts (`ToggleBrain`); the new tree's nodes are traced. The replay entity also has `Hide` / `Show` (recorded)
  and `EntityScript.GetDistanceSqToPoint`, and its `IsNear` of no entity is false (`entityscript.lua:1407`).
- `instanceCall` passes a `'nil'` argument as nil.
- `Follower:StopFollowing` is recorded.
- A `sanityObserver` with `crazy` has `components.sanity:IsCrazy()`; a `tagged:` argument stands at the origin facing 0
  (`Transform:GetWorldPosition` / `GetRotation`).

`tools/profile/shadow-leech.test.mjs` covers these.

## Lunar grazer (`lunar_grazer`)

```sh
uv run packages/prefab/scripts/import-rocks.py --prefab lunar_grazer --check
pnpm extract:lua --prefab lunar_grazer
pnpm extract:lua --prefab lunar_grazer --declarations
pnpm extract:lua --prefab lunar_grazer --replay
pnpm extract:lua --prefab lunar_grazer --unexecuted
pnpm extract:lua --prefab lunar_grazer --scaffold fn --state-drafts
pnpm extract:lua --prefab lunar_grazer --scaffold corefn --state-drafts
pnpm extract:lua --prefab lunar_grazer --scaffold debrisfn --state-drafts
pnpm extract:lua --prefab lunar_grazer --scaffold RetargetFn --state-drafts
pnpm extract:lua --prefab lunar_grazer --scaffold 'stategraphs/SGlunar_grazer.lua#State:spawn_actual' --state-drafts
pnpm extract:lua --prefab lunar_grazer --scaffold 'brains/lunar_grazer_brain.lua#LunarGrazerBrain:OnStart' --state-drafts
pnpm extract:lua --prefab lunar_grazer --scaffold 'brains/lunar_grazer_brain.lua#DoStalking' --state-drafts
pnpm extract:lua --prefab lunar_grazer --scaffold 'behaviours/leash.lua#Leash:Visit' --state-drafts
pnpm extract:lua --prefab lunar_grazer --check
```

Every prefab local function has its own `--scaffold <name>`. Every SG, brain and behaviour function has the selector that
`declarations.functions[].scaffold` gives; all 139 generate.

`prefabs/lunar_grazer.lua` registers three prefabs that share `anim/lunar_grazer.zip` (mirrored by `import-rocks.py`):

- the grazer (`fn`);
- its `lunar_grazer_core_fx` (`corefn`): four-faced `rock_cycle`, looped, following the grazer's `rock_cycle_follow`
  symbol;
- `lunar_grazer_debris` (`debrisfn`): inventory physics, `rock_0N` for a random variation 1-5.

The grazer is four-faced (devour switches to six faces), runs `SGlunar_grazer` (initial `idle`) and
`brains/lunar_grazer_brain.lua`, and has no skin. Its other two children belong to other files and are spawn stubs here:

- `lunar_goop_cloud_fx`, a particle emitter parented at construction;
- `lunar_goop_trail_fx`, spawned by `SpawnTrail`, whose `SetVariation` and `Dissipate` are recorded.

`lunarrift_portal.lua` (not ported) spawns grazers through `OnSpawnedBy(portal, delay)`.

Save data:

- `OnSave` writes `{ debris = true }` while the debris are shown or the grazer is invisible, and `OnLoad` of it enters
  `dissipated`.
- knownlocations keeps the spawn point and entitytracker the portal.
- `OnLoadPostPass` removes a grazer whose portal is gone.

Construction scenarios:

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | `MakeCharacterPhysics(10, .5)` (group 1024; mask 224, 512, 8192, 1024, 16384), four faces, 6 tags, `idle` looped, mult colour (1, 1, 1, .4), bloom, point filtering, light override .1, `moon_rocks` add colour (0, 0, 0, 1), `scrapbook_anim`, the `_cloudenabled` net bool (true); pristine boundary. |
| `client-core` / `client-debris` | The two child prefabs on the client | Core: `FX`, four faces, `rock_cycle` looped. Debris: `NOCLICK`, `DECOR`, inventory physics (mass 1, friction .1, restitution .5, sphere .5), `rock_01`, `rock_blob` mult colour .4, light override .1 and bloom. |
| `master` (42, declarations) | `ShowDebris`, `ScatterDebris`, save, `TossDebris`, `DropDebris`, `HideDebris`, `ShowDebris`, `HideDebris`, save, `SpawnTrail(1, .5)`, `EnableCloud(false)`, `EnableCloud(true)`, `OnLoad({debris})`, `OnLoad({})`, `OnEntityWake`, three cloud ticks, `OnEntitySleep`, `newstate`, `OnCaptured`, `ShowDebris`, `OnRemoveEntity` | Components: inspectable, health (2400, min 1, `nofadeout`), combat (50, range 1.5 / 1.7, period 4, `RetargetFn` every 3 s, `KeepTargetFn`, `blob_body`), planarentity, planardamage 10, damagetyperesist (explosive × 99999), locomotor (walk 1.4, no creep, `softstop`, `ignorecreep`), knownlocations, entitytracker, gestaltcapturable (level 2, planar); the cloud and the core as children. The first idle spawns 6 debris (variations 2, 1, 3, 1, …). Scatter teleports them around, toss launches them from y = 1, drop slides them. Save gives `{ debris = true }`, then `{}` once hidden. `DoCloudTask` every 1 s puts the groggy entity (`AddGrogginess(1, 6)`) and the sleeper (`AddSleepiness(1, 6)`) to sleep, protects each for .5 s, and skips the dead one. |
| `master-portal` (43) | `OnSpawnedBy(portal, 2)`, `OnLoadPostPass`, `OnEntitySleep`, `_onportalremoved` | `RememberLocation("spawnpoint")`, `TrackEntity("portal")`, listens to the portal's `onremove`, `spawndelay` for 2 s; when the portal goes, the awake grazer pushes `lunar_grazer_despawn { force }`. |
| `master-orphan` (44) | Spawn point but no portal: `OnEntitySleep`, `OnLoadPostPass` | Both remove the grazer. |
| `master-portal-asleep` (45) | `_onportalremoved` while asleep | Removes the grazer. |

Replay settings:

- MasterSim, start tick 90 (3 s into the 4 s attack period), `scheduler: true`, `math.random()` .5.
- The original `knownlocations.lua` and `entitytracker.lua`.
- Health 2400 and not hurt unless noted.
- Animation completion follows the bank's frame counts: idle 48, spawn 111, devour 56, hit 15, walk_pre 41, walk_loop 96,
  walk_pst 22, despawn_fall 12, despawn_splat 4, despawn_splat_pst 4, despawn_*_pst_ground 37.
- The brain thinks every .5 s.

| Replay | Steps | Expected transitions (tick:state) and results |
| --- | --- | --- |
| `replay-spawn` (declarations) | portal at 6, player at 3; `OnSpawnedBy(portal, .5)`; 191, animover, 2, `keeptargetfn(player)` | `0:spawndelay` (grazer and debris hidden), `16:dissipated` (`rock_0N`). At 45 `RetargetFn` wakes on the nearest player within 8 (`SetTarget(player)`). The `Debris` node's `lunar_grazer_respawn` → `50:spawn` (`rock_form_0N` then `rock_float_0N`, cloud off) → `80:spawn_actual`: `spawn`, core `rock_gather` → `rock_cycle`, debris `rock_off`; frame 24 hides the debris, frame 86 drops `noattack` and enables the cloud, frame 90 calls `SpawnTrail(.85, .5)`. Then `192:idle`. `KeepTargetFn` is true within 14 of the spawn point. |
| `replay-attack` | player at 1 (no grogginess, no sleeper); target; 95, animover, 30, `keeptargetfn(player)` | Off cooldown at 30: `AttackNonSleeper` → ChaseAndAttack. `3:walk_start`; walk_pre's frame 35 takes the queued `doattack` → `39:devour` (six faces, `ForceFacePoint`, `devour` / `devour_rocks`); frame 12 `StartAttack`, frame 32 `CanHitTarget` + `DoAttack(player)`. While on cooldown, Leash with `DoStalking` strafes. `KeepTargetFn` is true with no spawn point (`IsNear` 14). |
| `replay-sleeper` | player at 1, knocked out; target; 44, animover, 106, animover, 5 | `AttackSleeper`: the `Wait(2)` runs from 33 to 93 beside Leash; `45:walk`. ChaseAndAttack's `doattack` → `94:devour`. At 127: `CanHitTarget`, `DoAttack`, the player's `knockback`, and `SetCloudProtection(player, 1.5)` (its `DoTaskInTime`). |
| `replay-despawn` | No target, no spawn point; 119, animover, 75, animover, 65 | Wander walks from 78. When the 6 s `Loiter` wait ends, `Despawn` pushes `lunar_grazer_despawn` every tick from 181 → `182:melt` (`despawn_fall`; frame 3 adds `noattack`) → `195:melt_fade` (`DropDebris`; frame 32 plays the debris' `rock_off_0N`) → `255:dissipated` (`StartRegen(80, 1, false)`). |
| `replay-walk` | home at 8; 44, animover, 97, animover, 10, `gestaltcapturable_targeted`, 86, animover, 2 | `3:walk_start`, `45:walk`, `142:walk`, `238:walk`. In walk_loop, frames 24 / 48 / 72 start and stop the motor, 31 / 47 / 79 / 95 spawn trails, and 42 / 90 find no queued attack. The gestalt's event sets `stop`; the next `locomote` clears it because `IsTargeted` is false. |
| `replay-hit-splat` | hurt; player at 3; `attacked` (plain), 2, `attacked` (planar 10), 16, animover, 2, `minhealth`, 5, animover, 5, animover, 65, `lunar_grazer_despawn { force }`, 31 | `OnAttacked` targets the player both times. The plain hit at full health is resisted; the planar one → `3:hit` (interruptible from frame 7) → `19:idle`. `minhealth` → `21:splat` → `26:splat_pst` (`TossDebris`) → `31:splat_fade` → `91:dissipated` (regen; hurt, so it stays). The forced despawn stops persisting, erodes the 6 debris (`ErodeCB` threads) and removes the grazer at 126. |
| `replay-hit-melt` | health 2000, hurt; player at 3; `attacked`, 16, animover, 65 | Below 2200 a plain hit reacts: `1:hit`; frame 2 → `4:melt` → `17:melt_fade` → `77:dissipated`. |
| `replay-captured` | `captured`, 3, `OnCaptured`, 70 | `1:hit` without sound. `OnCaptured` stops persisting and pushes `captured_despawn` → `3:captured_despawn` (invisible, `TossDebris`); its 1 s timeout → `34:dissipated`, whose `force_despawn` erodes the debris and removes the grazer at 64. |
| `replay-portal-removed` | portal tracked; `_onportalremoved(portal)`; 12, animover, 100 | `lunar_grazer_despawn { force }` → `1:melt` → `13:melt_fade` → `73:dissipated`; removed at 103. |

`lunar_grazer.schema.ts` supplies:

- the archive, bank, build, initial `idle` (looped), four facings and devour's six;
- the clip table with frame counts, and `clipSeconds`;
- tags and the look: mult colour, bloom, point filtering, light override, add colour, scrapbook clip;
- physics and components;
- health (2400, min 1, regen 80, melt below 2200);
- combat (50, 1.5 / 1.7, period 4, retarget 3 s, wake 8, aggro 10, deaggro 14, `blob_body`), planar damage 10 and the
  explosive resist;
- locomotor, gestaltcapturable, and the cloud's sleep (1, 6);
- the stategraph and brain module, and the brain (.5, strafe 1.5 / 3.5, `WANDER_DIST` 4);
- the children: the core, debris, cloud and trail prefabs, with the look and physics of the first two;
- the module constants: 7 trail variations, 6 debris, 5 variations; the cloud (radius 2.5 plus 3, every 1 s, .5 s
  protection); the sleeper hit (knockback 1 × .7, 1.5 s protection); the forced despawn's 1 s erosion and removal;
  captured_despawn's 1 s timeout;
- the sounds.

`config()` checks these literals against the recordings: six debris, variations within 1-5, the .5 s and 1.5 s
protections, regen (80, 1, false) and the 1 s removal.

`clipsNotInBank` is `{}`. `dynamicClips` lists the debris variations:

- `"rock_0"..variation`: debrisfn, dissipated, splat_fade, captured_despawn, and the erosions of melt_fade and splat_fade;
- `"rock_float_0"`: TossDebris, DropDebris, spawn;
- `"rock_form_0"`: spawn;
- `"rock_off_0"`: the two erosion callbacks.

`config()` checks that the bank has all four families for variations 1-5. Every literal clip has the four facings, and
devour's two clips have the six faces it sets.

Source quirk: `RetargetFn` returns a single value in the debris branch (the player or nil) and `v, true` when awake.

### Lunar grazer coverage

For `prefabs/lunar_grazer.lua`, `--unexecuted` counts only the construction scenarios. Four functions on its list run in the
replays:

- `IsTargetSleeping`: `replay-spawn`, `replay-attack`, `replay-sleeper`;
- `RetargetFn`: every replay;
- `KeepTargetFn`: `replay-spawn`, `replay-attack`;
- `OnAttacked`: `replay-hit-splat`, `replay-hit-melt`.

Not run:

| Lua regions | Disposition |
| --- | --- |
| 22-32 `RecycleTrail`, 39-41, 64-66, 512 `_ontrailfinished` | The trail pool: `lunar_goop_trail_fx.lua` (not ported) calls `onfinished` when a trail dissipates. |
| 46-47 | `SpawnTrail` with `pos`: no caller in the source passes one. |
| 131-132, 152-153 | `TryTeleportToLaunchPos` fails only without ocean (caves); lunar rifts open on the surface. Not applicable. |
| 183-185 `OnClearCloudProtection`, 189-190 | The protection task's callback, and a second protection within .5 s; the replays end first. |

`declarations.functions` lists 139 functions:

- 88 in `SGlunar_grazer.lua`;
- 13 prefab instance functions;
- 12 in `lunar_grazer_brain.lua`;
- 25 in `behaviours/`: `chaseandattack` 5, `leash` 9, `wander` 11;
- `stategraph.lua`'s `TimeEvent` helper.

Each has its `--scaffold` selector, signature, `referencedBy` / `calledBy`, and the replays' `functionCall` records.
The `--unexecuted` SG, brain and behaviour regions:

| Lua regions | Disposition |
| --- | --- |
| `SGlunar_grazer.lua` 37-39, 54-56 | `lunar_grazer_despawn` / `captured_despawn` while invisible (spawndelay or captured_despawn): the replays push them while awake. |
| `SGlunar_grazer.lua` 80-82 | idle with `force_despawn` set: after a captured or forced despawn the replays never return to idle. |
| `SGlunar_grazer.lua` 140-145, 198-203, 264-266, 409-413, 477-482, 523-527, 586-591, 620-625, 865-867 | The onexit branches for a state left by interruption rather than for its own next state; only a forced state change does that. |
| `SGlunar_grazer.lua` 228-231 | `spawn` with a debris farther away than its gather radius. |
| `SGlunar_grazer.lua` 358-359 | `splat` with a live last trail: `replay-hit-splat` splats before any walk. |
| `SGlunar_grazer.lua` 432-437 | `splat_fade` with unscattered debris: splat_pst always tosses them. |
| `SGlunar_grazer.lua` 707-712, 743-744, 759-760 | walk_start's `gestaltcapturable_targeted`, and a queued attack at walk frames 42 / 90: in the replays, attacks enter through walk_start's frame 35. |
| `SGlunar_grazer.lua` 800-803, 807-811 `walk_stop` | Wander re-paths on the tick after `Stop`, so the stop flag never lasts until the end of a walk loop. Reaching `walk_stop` needs a locomotor stop that persists, as when the target is lost mid-walk. |
| `lunar_grazer_brain.lua` 21-22 | A target with `sleeper` and no `grogginess` (a creature rather than a player). |
| `lunar_grazer_brain.lua` 42-43 | `DoStalking` already facing the second strafe angle. |
| `lunar_grazer_brain.lua` 52-54 `GetTargetPos` | Defined but never referenced. |
| `behaviours/chaseandattack.lua` 13-15, 25-34, 41-42, 50-51, 56-63, 74-80, 98-100, 104-114 | The attack-other listener, `OnStop`, a lost or dead target, ocean targets, and the run and give-up options that `ChaseAndAttack(self.inst)` does not pass. |
| `behaviours/leash.lua` 15-16, 25-26 | Leash(0, 0) is never inside the leash. |
| `behaviours/wander.lua` 36-37, 64-65, 127-129, 138-147, 150-154, 172-174 | Options that `Wander(self.inst, GetHome, 4)` does not pass (times, direction function, aquatic, walls), and holding position while the locomotor no longer wants to move. |
| `behaviours/wander.lua` 160-165, 186-187 | `FindWalkableOffset` failing with walls avoided, and failing altogether (`WalkInDirection`): the replay ground is open. |
| `ChaseAndAttack:__tostring`, `Leash:DBString`, `Wander:DBString`, `tostring_float` | Debug strings. |

Recorder additions (no line added to the runtime files):

- A replay entity's `GetNearestPlayer` also returns the distance squared, as `entityscript.lua`'s does.
- A replay target with `grogginess: { knockedOut }` or `sleeper: { asleep }` answers `IsKnockedOut` / `IsAsleep` and
  records `AddGrogginess` / `AddSleepiness`, and such a target's `DoTaskInTime` and its task's `Cancel` are recorded.
- The combat stand-in has `CanHitTarget` (`combat.lua` 1034-1064 without fire, light or hit arc; `hitRange` sets the
  hit range). It keeps the function passed to `SetKeepTargetFunction` as `keeptargetfn`, which a `callback` step calls.
- A replay entity has `entityscript.lua`'s default `persists = true`; before, only the encounter set-up gave it.
- `TheSim:GetTickTime()` is 1/30 in the sandbox (`ErodeCB`), and `StartThread` is an `instanceMethods` entry.
- Construction:
  - a `point:x,y,z` query answers a `Vector3`;
  - found entities answer `GetPhysicsRadius` and record `DoTaskInTime`;
  - gestaltcapturable's `SetOnCapturedFn` is a `run` callback;
  - health records `SetMinHealth` and `StopRegen`, and damagetyperesist records `AddResist`;
  - AnimState records `SetSymbolAddColour`, `SetSymbolBloom`, `SetErosionParams` and `SetDeltaTimeMultiplier`;
  - `Physics:Stop` is recorded.

`tools/profile/lunar-grazer.test.mjs` covers these.

## Nightmare creatures

`nightmarecreature-config.mjs` records `prefabs/nightmarecreature.lua` for `crawlingnightmare` and `nightmarebeak`, on
the client and MasterSim, into `generated/crawlingnightmare.schema.ts`: the art, tags, stats and sounds of each data
row (their TUNING values are the CRAWLINGHORROR_* / TERRORBEAK_* ones), the `nightmare_creature` loot table, the
sanity aura and `NIGHTMARE_SEGS.DAWN * SEG_TIME`, the longest `ScheduleCleanup` delay. The recorder stubs
`AnimState:UsePointFiltering`.

`ruinsnightmare-config.mjs` records the third row, `ruinsnightmare`, with its own `SGruinsnightmare`, the look and stats an
open shadow rift gives it, and 26 replays of the graph and the brain; `ruinsnightmare-horn-attack-config.mjs` records the
construction of the `ruinsnightmare_horn_attack` its `horn_attack` state spawns. See
[the port checklist](../profile/ruinsnightmare-port.md).

## Fruit dragon

`fruitdragon-config.mjs` records `prefabs/fruitdragon.lua` on the client and MasterSim, into
`generated/fruitdragon.schema.ts`: the art (`fruit_dragon.zip` and both builds), the `fruitdragon` TUNING table, the
two loot tables, the light, the sleeper test period and the brain constants. Two MasterSim seeds draw different
`sleep_variance` values, a third runs `OnLoad` of a ripe save, which forces `MakeRipe`, and a replay on open ground
supplies the stategraph and brain declarations. `brains/fruitdragonbrain.lua` calls `ChaseAndAttack` and `Follow`
without requiring them, so the replay requires both. `SGfruitdragon.lua` passes the global `PlayFootstep` to
`TimeEvent` as the graph is built, so the profile requires `worldtiledefs`; the recorder lists the `entitytracker`
methods. The replay never finds a home or a rival, so the home, challenge, nap and save callbacks are unexecuted.

## Wilson (`SGwilson`)

`wilson-config.mjs` records `prefabs/wilson.lua`, which returns `MakePlayerCharacter` from
`prefabs/player_common.lua`, on the MasterSim only, into `generated/wilson.schema.ts` (the stategraph name and the
callback types and the audited chair animation banks). `SpawnPrefab("player_classified")` runs the real `prefabs/player_classified.lua` from
`prefabFiles`, because SGwilson and `player_common.lua` read its net variables. A player sets no brain, so the
declarations hold SGwilson alone: 479 states and the 2559 functions they can reach.

```sh
python3 packages/prefab/scripts/import-player-art.py --chairs --check
pnpm extract:lua --prefab wilson
pnpm extract:lua --prefab wilson --declarations
pnpm extract:lua --prefab wilson --replay
pnpm extract:lua --prefab wilson --unexecuted
pnpm extract:lua --prefab wilson --scaffold 'stategraphs/SGwilson.lua#start_sitting.onenter'
pnpm extract:lua --prefab wilson --scaffold 'stategraphs/SGwilson.lua#GetRockingChairStateAnim'
pnpm extract:lua --scaffold 'components/sittable.lua#Sittable:SetOccupier'
pnpm extract:lua --prefab wilson --check
```

The player's construction goes beyond the recorder defaults, which these scenario options extend without changing
other profiles:

- `componentMethods: { name: [methods] }` adds components, and recorded methods of existing ones, that
  `player_common.lua` constructs (about 70: `age`, `areaaware`, `builder`, `petleash`, `skinner` and others), as the
  built-in table in `recorder.lua` does for every profile.
- `engineObjects: { Name: [methods] }` adds `inst.entity:AddName()` engine objects and their recorded methods
  (`LightWatcher`, `MapExplorer`) or methods of existing ones (`Network:RemoveUserFlag`).
- `instanceMethods: [names]` records further inst methods (`AddInherentAction`, `DoStaticTaskInTime`).
- `allListeners: true` keeps every listener the entity registers on itself, in order, for the replay. Without it the
  last listener for an event wins, and `wilson.lua`'s `EmptyBeard` would replace `OnPlayerDeath`, which sets the
  `deathcause` that the `death` state asserts.

The profile also requires `worldtiledefs` (`PlayFootstep`, passed to `TimeEvent` by value), `netvars`
(`GetIdealUnsignedNetVarForCount`) and `popupmanager` (`POPUPS`, closed on death). It stubs modules and engine globals
the MasterSim construction needs but does not use: the HUD screen and skill tree definitions, `AllPlayers`,
`AllRecipes` (empty, so no recipe net variables), the survival game mode answers, the net variable types that
`player_classified.lua` declares beyond the sandbox's, `TheSim:HasPlayerSkeletons`, Lua 5.1's `table.getn`, client
RPCs, `TheNet:GetClientTableForUser` and `TheShard:GetShardId`. Frame counts and clip lengths come from the `wilson`
bank across the mirrored `player_*.zip` archives.

All replays start at tick 90 with an unencumbered player: on foot, empty-handed, comfortably warm, full, sane in
insanity mode, alive, unfrozen, not pinned and not falling, with no skill activated and nothing equipped.

| Replay | Steps | SGwilson path |
| --- | --- | --- |
| `replay-idle` | 125 ticks, `animqueueover` | `init` → `idle`; the 4 s timeout finds no royalty (`GetRoyaltyTarget`) → `funnyidle` plays `idle_wilson` → `idle` |
| `replay-run` | `RunInDirection(0)`, `animover` | `locomote` → `run_start` (`run_pre`, frame 4 footstep) → `run` (`run_loop`, 16-frame timeout, `DoRunSounds`) |
| `replay-hit` | `attacked` with no attacker | `hit` (`ForceStopHeavyLifting`, `DoHurtSound`) → `idle` after 0.2 s |
| `replay-throw` | `TOSS` of a held bomb to (6, 0, 0); 14 ticks, `animqueueover` | `throw` (`throw_pre`, then `throw`); frame 7 commits at tick 9: `DropItem(bomb, false)`, `Launch`; the 0.4 s timeout drops `attack` at 14 → `idle` |
| `replay-throw-last` | the same, the drop unequipping the hand | The `unequip` after the toss does not leave `throw` |
| `replay-throw-interrupted` | `unequip` after 3 ticks | `idle` with `CancelAttack`, then the graph's own handler → `item_in`; nothing is thrown |
| `replay-throw-cooldown` | `combat:InCooldown()` true | `throw` → `idle` with `idle_loop` pushed; the action is cleared |
| `replay-death` | `death`, 60 ticks | `OnPlayerDeath` and `EmptyBeard`, then `death` (`ClearStatusAilments`, `DropAllItemsForDeath`) and its timeline |

| `replay-chair` | `SITON`, jump and land, then `WalkInDirection(0)` and finish the dismount | `start_sitting` → `sit_jumpon` → `sitting` → `stop_sitting` → `sit_jumpoff` → `stop_sitting_pst` → `idle` |
| `replay-chair-occupied` | `SITON` on a chair with another occupier, finish `sit_pre` | `actionfailed`; `sit_jumpon` immediately returns to `idle` |
| `replay-chair-ejected` | Sit, call `EjectOccupier()`, finish the dismount | `becomeunsittable` takes `sitting` directly to `sit_jumpoff`, and the chair becomes available on exit |
| `replay-rocking-chair` | Sit and stand with `limited_chair` and `rocking_chair` | `sit_pre_nofaced` and `wilson_sit_nofaced`; queues `rocking_pre` then `rocking_loop` and emits `ms_sync_chair_rocking` |

`SGwilson.lua:1635` registers `SITON`, and `actions.lua:5990` checks the current state and the target's
occupancy. The fixture models a chair one DST unit away on dry, passable ground, with the wood chair's radius
(0.875 from `furniture_chairs.lua:352`) and zero rotation. The original `sittable.lua` owns occupancy and the
cross-entity event listeners run through `EntityScript`. Failure localization uses the marker
`ACTIONFAIL.SITON`. The floor is untyped for footsteps, and the replay records motor velocities without moving
the entity between frames. Explicit `animationDone` steps supply the end-of-clip signal.

The normal run commits at replay tick 1, jumps on at tick 11 and lands at tick 25. The two frame-11 callbacks
run at ticks 23 and 48, and the post-dismount frame-3 callback returns to idle at tick 54. The normal sit
queues `sit2_loop` with the loop argument omitted. The tape retains the pose bank, `PlayAnimation` and
`PushAnimation` order, motor and teleport arguments, action result, and acquisition/release calls.
`chairAnimations` in the generated schema carries the three seat archives' clip tables and audits the observed
plays against the corresponding bank and face mode. Its `dynamicClips` lists computed sit loops and emotes
from the seating states.

The rocking scenario covers Wilson's plain rocking animations. The chair prefab's own animation response to
`ms_sync_chair_rocking` (`furniture_chairs.lua:323`), the `yeehaw` hat/smile choice
(`SGwilson.lua:825–827`), removal of the chair, talk, emotes and equipment events are outside these runs.
Use each recording's `coverage` and `--unexecuted` for the source locations.

`death`'s `animover` pushes `makeplayerghost`, whose listener (`player_common_extensions.lua`
`OnMakePlayerGhost`) spawns the skeleton, announces the death and switches to `SGwilsonghost`. That transformation
needs its own scenario and is not recorded. Neither are mounted, carrying, equipped-item or other action states, nor
`run_stop`: the replay's locomotor has no stop request.

## Wanda (`SGwilson`)

`wanda-config.mjs` records `prefabs/wanda.lua`, also a `MakePlayerCharacter`, into `generated/wanda.schema.ts`. It shares
Wilson's set-up through `tools/profile/player-profile.mjs`. Her commands, scenarios, expected results and gaps are in
[the port checklist](../profile/wanda-port.md). `wanda.test.mjs` covers the recorder options it adds:

- `componentUpdates: true` lets the original components of `sourceComponents` update: `StartUpdatingComponent` is recorded
  under the component's name, and `replay.looper` runs `OnUpdate`. It also gives the entity `replica`, records health's
  replica setters, and answers `entity:IsVisible()` with true unless the scenario has `hidden: true`. With `talker` in
  `sourceComponents`, a line runs in `scheduler.lua`'s thread (`replay.scheduler`), pushes `ontalk` and `donetalking`, and is
  recorded as `TheNet:Talker`. `TheNet:Talker` is recorded nowhere else.
- `{ fixture: 'local inst, targets, answer = ...' }` runs a Lua chunk with the replay entity, the replay entities by id and
  `answer(object, { Method = fn })`, which replaces what a recorded object answers. It is for inputs the other steps cannot
  give, such as an action whose `invobject` is a prefab the chunk spawns. Its own field writes are not recorded.
- `skins: true` records a character's base skins, which have no `init_fn`, with `base`: the build of each skin mode, the
  rarity, and the cuff, skirt and torso tuck data.

## Woodie (`SGwilson`)

`woodie-config.mjs` records `prefabs/woodie.lua`, a `MakePlayerCharacter` like Wanda's, into `generated/woodie.schema.ts`:
the man and his beaver, moose and goose, which are modes of one entity. His commands, scenarios, expected results and gaps
are in [the port checklist](../profile/woodie-port.md). `woodie.test.mjs` covers what the recorder gained for him:

- `replayAnimationSeconds` may key a length by `<bank>/<clip>`. `GetCurrentAnimationLength` of the replay entity reads the key
  of the bank `SetBank` last named, then the plain clip name. The forms' banks reuse Wilson's clip names with other lengths.
- A replay's `actions` accepts a local function of `actions.lua` that an action calls, such as `DoToolWork`, by its name.
- A replay entity with `toolWork: true` beside `workable` answers `ShouldRecoil` and records `WorkedBy_Internal`, which
  `DoToolWork` calls. `worked: true` still records `WorkedBy`.
- `run` reaches the callbacks of `drownable` and `frostybreather`.

## Wormlight plant

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab wormlight_plant
pnpm extract:lua --prefab wormlight_plant
pnpm extract:lua --prefab wormlight_plant --unexecuted
pnpm extract:lua --prefab wormlight_plant --scaffold fn
pnpm extract:lua --prefab wormlight_plant --scaffold onregenfn
pnpm extract:lua --prefab wormlight_plant --check
```

`prefabs/wormlight_plant.lua` registers one world prefab, `wormlight_plant`, with no stategraph and no brain. The
client records the declared light; the MasterSim scenario rotates by `math.random()*360` and runs the three pickable
callbacks through their component fields (`onregenfn`, `onpickedfn`, `makeemptyfn`), then the regrow
`DoTaskInTime(8*FRAMES)` task that re-enables the light. A second seed checks the rotation range. `worm.zip` holds
both the `worm` bank and build, mirrored by `import-rocks.py`. The schema supplies the archive, bank and build, the
looping `berry_idle` clip, the 27-clip bank table, two facings, the `plant` tag, `scrapbook_anim`, the light
(radius 1.5, intensity 0.8, falloff 0.5, white, enabled), the rotation preset (0..360), `WORMLIGHT_PLANT_REGROW_TIME`
(1920), the `wormlight_lesser` product and pick sound, the medium burnable (FX level 3, 20 s), the `small`
propagator and the haunt cooldown. Every prefab function runs in the recordings, so `--unexecuted` is empty.
`clipsNotInBank` is `{}` and `dynamicClips` is `[]`.

## Wormlight lesser

```sh
python3 packages/prefab/scripts/import-ground-items.py
pnpm extract:lua --prefab wormlight_lesser
pnpm extract:lua --prefab wormlight_lesser --unexecuted
pnpm extract:lua --prefab wormlight_lesser --scaffold lesseritemfn
pnpm extract:lua --prefab wormlight_lesser --check
```

`prefabs/wormlight.lua` registers eight prefabs: the wormlight items, the spell lights and their fx lights.
`wormlight_lesser` is the edible lesser wormlight, built by `item_commonfn("worm_light_lesser", "worm_light_lesser",
lesseritemfn)`. The client records the glow (bloom handle, light), the inventory physics and floater and the tags; the
MasterSim adds the edible, perishable, fuel and stackable configuration, and a floating scenario runs the real floater.
`worm_light_lesser.zip` holds the bank and build; `import-ground-items.py` mirrors it with the item's ground art. The
schema supplies the archive, bank and build, the one-clip (`idle`, 4 frames) table, tags, the bloom handle, the light,
the floater (size, offset, scale and the front/back water effects), the inventory physics, the edible values
(`VEGGIE`, +3 health, +12.5 hunger, -10 sanity), the perish time (4800 s, replacing with `spoiled_food`), the
`WORMLIGHT` fuel value (45) and the stack size (10).

The unexecuted functions are the spell-light system (`create_light`, `light_commonfn`, `light_ontarget`,
`OnOwnerChange`, the fx light updaters and their helpers) and the sibling prefabs' constructors (`itemfn`): the
on-eaten callback spawns `wormlight_light_lesser`, whose `spell` component is not ported. Anything they share with the
item constructor is recorded.

## Catcoonden

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab catcoonden
pnpm extract:lua --prefab catcoonden
pnpm extract:lua --prefab catcoonden --unexecuted
pnpm extract:lua --prefab catcoonden --scaffold fn
pnpm extract:lua --prefab catcoonden --scaffold OnRansacked
pnpm extract:lua --prefab catcoonden --check
```

`prefabs/catcoonden.lua` registers one structure, `catcoonden`, with no stategraph and no brain. The profile records the
client and a MasterSim scenario that wakes and sleeps the den, hits it, saves, loads a dead den (before and after its
repair delay), runs the activate verb, loads cached-slot ages, calls the canspawn and preload callbacks, ransacks it,
runs a child-killed callback, caches items and finally hammers it; `inspections: 1` runs `getstatus`. A third scenario
turns `CATCOONDEN_ENABLED` off. `catcoon_den.zip` holds the bank and build.

Shared recorder additions: the childspawner starts with Lua's fields (`maxchildren`, `childrenoutside`,
`emergencychildreninside`, `maxemergencychildren`) and accepts `StartRegen` / `StopRegen`; the inventory stub accepts
`ForEachItem`, `RemoveItemBySlot`, `DropItem`, `DropEverything` and `TransferInventory`.

The schema supplies the archive, bank and build, the looping `idle` clip, the five-clip bank table, the four
constructor tags, the minimap icon, the shared `catcoonden` loot table, HAMMER work of 4, `MAX_LIVES` 9, the repair time
and variance, the childspawn tuning (regen 120 s, release 15 s, 1 child, enabled, 20 inventory slots, 30-unit leash) and
the saved fields (`lives_left`, `delay_remaining`, `_inv_age`). `clipsNotInBank` is `{}` and `dynamicClips` is `[]`.

Still unexecuted: the item-removing closures inside `ForEachItem` (the den starts empty), `OnInventoryFull` and
`OnCachedItemAtHome` (they need `TheWorld.components.worldstate:GetWorldAge()`), and the ransack branches for an
existing child or a cached item.

## Bee and killer bee

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab bee --check
pnpm extract:lua --prefab bee
pnpm extract:lua --prefab bee --unexecuted
pnpm extract:lua --prefab bee --declarations
pnpm extract:lua --prefab bee --replay
pnpm extract:lua --prefab bee --scaffold workerbee
pnpm extract:lua --prefab bee --scaffold killerbee
pnpm extract:lua --prefab bee --scaffold commonfn
pnpm extract:lua --prefab bee --scaffold OnDropped
pnpm extract:lua --prefab bee --scaffold 'stategraphs/SGbee.lua#@13:27'
pnpm extract:lua --prefab bee --scaffold 'stategraphs/SGbee.lua#StartBuzz'
pnpm extract:lua --prefab bee --scaffold 'brains/beebrain.lua#BeeBrain:OnStart'
pnpm extract:lua --prefab bee --scaffold 'brains/killerbeebrain.lua#KillerBeeBrain:OnStart'
pnpm extract:lua --prefab bee --scaffold 'brains/beecommon.lua#OnAttacked'
pnpm extract:lua --prefab bee --scaffold 'behaviours/findflower.lua#FindFlower:Visit'
pnpm extract:lua --prefab bee --check
```

`prefabs/bee.lua` registers `bee` (`workerbee`) and `killerbee` from `commonfn(build, tags)`, with the `bee` bank in
`anim/bee.zip` and the `bee_build` / `bee_angry_build` builds; `import-rocks.py --prefab bee` mirrors the three
archives. Both use four facings, `SGbee`, `MakeFlyingCharacterPhysics` and `MakeSmallPerishableCreature`; the worker runs
`beebrain` and the killer `killerbeebrain`, sharing `beecommon`. Bee has no skins. The other prefabs `bee.lua` declares
are only these two. The sandbox defines `ACTIONS.NET` (`workable:SetWorkAction`); the recorder captures the
`inventoryitem` setters' callbacks for `run`, and a `work` step's `worker: 'catcher'` is an entity whose
`inventory:GiveItem` is recorded. `pollinator` runs as source (`sourceComponents`).

Construction scenarios:

| Scenario | Input | Expected result |
| --- | --- | --- |
| `bee-client` (42) | Client | `bee`, `insect`, `smallcreature`, `cattoyairborne`, `flying`, `ignorewalkableplatformdrowning`, `worker`, `pollinator`; `bee_build`, `idle` looped; mass 1, radius .5, group 2048, mask 32, 2048; shadow .8 × .5; `small` floater; `show_spoilage`, `small_livestock`; pristine boundary. |
| `killerbee-client` (42) | Client | `killer`, `scarytoprey` instead of `worker`, `pollinator`; `bee_angry_build`. |
| `bee-master` (42) | `EnableBuzz(false)`, `EnableBuzz(true)`; `OnEntitySleep`, `OnEntityWake`; `bonusdamagefn` against `allergictobees` and `player`; net work without and with a `catcher`; pick up, drop; haunt at random .9, then .1 | Buzz `KillSound` / `PlaySound("bee_fly_LP", "buzz")` each way; bonus 10 then 0; `detachchild` only, then `detachchild`, `KillAllSounds` and `GiveItem(bee, nil, position)`; picked up: `StartPerishing`, `GoToState("idle")`, sounds off; dropped: `StopPerishing`, buzz, `GoToState("catchbreath")`, `SetWorkLeft(1)`; the .9 haunt returns false; the .1 haunt spawns `small_puff` and a real `killerbee`, pushes `despawnedfromhaunt`, clears `persists`, hides, removes next frame, `hauntvalue` 3, returns true. |
| `bee-master-spring` (43) | Spring at construction, then the watcher's `isspring` false | `bee_angry_build` and image `killerbee`, then `bee_build` and the default image; the second propagator draw. |
| `killerbee-master` (42) | Haunt; `spawnedfromhaunt` | `MakeHauntablePanic` (cooldown 5): `panic` true for 3 s, `hauntvalue` 3; `OnSpawnedFromHaunt` calls `hauntable:Panic()`. |

Replays (MasterSim, start tick 90, `scheduler: true`, `combat: true`, daylight outside the caves, `math.random()` .5,
`home` remembered at the spawn point; animation completion follows the bank's frame counts):

| Replay | Inputs and steps | Expected transitions (tick:state) and results |
| --- | --- | --- |
| `replay-bee-wander` | 84, animover, 213, 24, animover, 2 | `0:idle`; Wander `GoToPoint(-12, 0, 0)` → `78:premoving` (`walk_pre`), `85:moving` (`walk_loop`, timeout 2.5 + random = 3 s) → `176:catchbreath` (`land`, `land_idle`; frame 20 lands, mask 224, stops the buzz, `bee_tired_LP`; timeout `GetRandomWithVariance(4, 2)` = 4 s) → `297:takeoff` (`take_off`, takeoff sound, mask 2080) → `322:idle` with the buzz back. |
| `replay-bee-pollinate` | flower at 3; `actions: POLLINATE`; 32, animover, 91, 24, animover, 2 | FindFlower's `POLLINATE` intent at 1 → `1:land` → `33:pollinate` (buzz off, `land_idle`, timeout 3 s) → commit `POLLINATE flower` at 124: `pollinator:Pollinate` keeps the flower but returns nothing, so `PerformBufferedAction` pushes `actionfailed`, as in game → `124:takeoff` → `148:idle`. |
| `replay-bee-full-of-pollen` | six flowers pollinated (`componentCall`), hive home | `IsFullOfPollen` → `GOHOME` → `1:action`, commit `GOHOME hive`, `childspawner:GoHome(bee)`, `6:idle`. |
| `replay-bee-plant-flower` | the same flowers, no home; wander steps | `176:catchbreath`; its timeout finds fewer than 4 entities within 5 and `CreateFlower` spawns `flower` (`planted`) at the bee and empties its flowers → `297:takeoff`. |
| `replay-bee-gohome` / `replay-bee-winter` / `replay-killerbee-gohome` | hive home; night (`iscaveday` false, dark) / `iswinter` / killer by day | `IsNight` / `IsWinter` / the killer's `DoAction` → `1:action`, `GOHOME hive`, `GoHome`, `6:idle`. |
| `replay-bee-home-on-fire` | burning hive home | `HomeOnFire` → Panic → `2:premoving`, `8:moving`. |
| `replay-bee-beacon` | `beebeacon` at 8; 50, `removeTarget`, 40 | `bee beacon` at 32 → Wander `GoToPoint(8, 0, 0)` at 62; the removed beacon is dropped (`beebrain.lua:39–43`) and Wander picks no new point. |
| `replay-bee-spring-retarget` | spring; character at .5 | `SpringBeeRetarget` (radius 4) at 30 → `32:taunt` → `39:attack` (`atk`; frame 10 attack sound, frame 15 `DoAttack(player)` at 55) → `67:idle`; in cooldown `Dodge` runs `RunAway` from `GetRunAwayTarget` → `103:attack`. |
| `replay-bee-no-spring-retarget` | the same character out of spring | `SpringBeeRetarget` returns false without a search; Wander only. |
| `replay-killerbee-attack` | character at .5 | `KillerRetarget` (radius 8) at 30; the same taunt, attack, dodge and second attack. |
| `replay-killerbee-giveup` | character at 6 (positions stay fixed) | Chase from 32 (`premoving`, `moving`, re-entered each timeout); `MAX_CHASE_TIME` 10 s after the first failed `TryAttack`, `giveuptarget`, `DropTarget` at 335, `336:idle`. |
| `replay-killerbee-haunt-panic` | setup: haunt | `PanicTrigger` → Panic `RunInDirection` → `2:premoving`, `8:moving`. |
| `replay-bee-attacked` | hive home; `attacked` by the character | `OnAttacked`: `SetTarget(player)`, hive `ReleaseAllChildren(player, "killerbee")`, `ShareTarget(player, 30, 7)`; `2:hit` (`bee_hurt`, `hit`) → `26:idle` (`idle_angry`). |
| `replay-bee-interrupted` | `goToState` catchbreath, land, pollinate, each `attacked` | Each landed state's `onexit` (`catchbreath` 185–187, `land_idle` 217–219, `pollinate` 242–243) kills the tired loop or restores the buzz before `hit`. |
| `replay-bee-electric-attack` | `attacked` with `stimuli: 'electric'` from an `electricattacks` attacker | `TryElectrocuteOnAttacked` → `2:electrocute` and `electrocute_fx`; no `hit`. |
| `replay-bee-death` | `death` | `1:death`: buzz off, `bee_death`, `death`, `DropDeathLoot`; frame 12 `LandFlyingCreature`; the animover keeps `death` (not corpsing). |
| `replay-bee-sleep` | `gotosleep`, `onwakeup` | `1:sleep` (frame 10 lands, 23 stops the buzz) → `35:sleeping`, `89:sleeping` → `94:wake` (frame 1 buzz, 20 rises, 24 idle) → `119:premoving`. |
| `replay-bee-freeze` | `IsFrozen` true; `freeze`, `onthaw`, `unfreeze` | `1:frozen` (lands, buzz off), `4:thaw` (`frozen_loop_pst`), `7:hit` (buzz back), `31:idle`. |
| `replay-bee-electrocute` | `electrocute` | `1:electrocute` (`shock_loop`, hurt sound) → `26:electrocute_pst` (`shock_pst`) → `35:idle`. |

`bee.schema.ts` supplies the archive, bank, initial `idle` loop, four facings, the clip table, per-variant build, tags,
brain module, stats (`BEE_HEALTH` 100, `BEE_DAMAGE` 10, period 2), retarget function and period (2 s), sounds and
`incineratesound`; the shared tags, physics, shadow, floater, stategraph and components; random loot (`honey` 1,
`stinger` 5, one drop); the `NET` workable (1); combat range .6, hit symbol `body`, player stunlock and allergy damage;
the inventory item flags; `watchlight`; perish time 960 (two days); the small propagator; burn time 6; the worker's
spring build and image; the haunt values; each brain's chase, dodge and wander constants and `beecommon`'s
(`MAX_WANDER_DIST` 32, `SHARE_TARGET_DIST` 30, `MAX_TARGET_SHARES` 10); the SG timeouts and the death, catchbreath and
attack timeline frames. `clipsNotInBank` is empty: the bank has every clip, and `walk_*` and `atk` cover the four
facings the face mode needs. `dynamicClips` are `idle.onenter`'s `start_anim` and the corpse states' `start_anim`.

### Bee coverage

`prefabs/bee.lua` construction runs every function but `KillerRetarget` and `SpringBeeRetarget`, which the replays run
(`replay-killerbee-*`, `replay-bee-*spring-retarget`), and `OnDropped`'s stack branch (68–78): a dropped stack
splits off one bee at a time with `stackable:Get()`, dropping and teleporting each, and a fixed `IsStack` answer
cannot end that loop; port it from
source. `declarations.functions` lists 155 functions (37 `SGbee.lua`, 49 `commonstates.lua`, 18 `beebrain.lua`, 7
`killerbeebrain.lua`, 4 `braincommon.lua`, 37 in `behaviours/`, 2 `ocean_util.lua`, `EnableBuzz`). The SG and brain
regions no replay ran:

| Lua regions | Disposition |
| --- | --- |
| `SGbee.lua` 142–144 `idle` `start_anim` | No caller in the states bee uses passes one. |
| `commonstates.lua` corpse (373–374, 2501–2610, 2862–2863, 2878–2882) | `beecorpse` through `TryEntityToCorpse`; out of scope. |
| `commonstates.lua` electrocute (149–174, 238–272, 1536–1561, 1578–1579) | Recovery delays, resist, epic, corpse, `burn_on_electrocute` and the `fns` hooks SGbee does not pass. |
| `commonstates.lua` frozen and thaw (1290–1295, 1305–1306, 1324–1325) | `frozen_pst` and the thawing variants; `replay-bee-freeze` covers freeze, thaw and unfreeze. |
| `commonstates.lua` sleep (1631–1636, 1690–1691, 1716–1720, 1732–1733, 1745–1746, 1773–1774, 1791–1792), 8–12 | The replays push `gotosleep` / `onwakeup` without the real `sleeper`, which stops the brain; falling and ailments are out of scope. |
| `behaviours/` (`avoidelectricfence`, `chaseandattack` 13–108, `doaction` 11–54, `findflower` 8–41, `runaway` 8–178, `wander` 36–187) | Options bee's nodes do not pass (`setdirectionFn`, aquatic, walls, timeouts, `max_attacks`, hunter params), invalid or dead targets, other pollinators at a flower, and the electric fence. |

Missing interfaces and gaps: no other bees, so `ShareTarget` and `ReleaseAllChildren` are recorded sinks; the
replay `hive` stands in for `beehive` / `wasphive` (`childspawner:GoHome` answers true); positions stay fixed, so
the chase never closes the distance; `combat.lua` and `sleeper.lua` themselves do not run (`inst.replica.combat` is missing).

## Punching bag

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab punchingbag --check
pnpm extract:lua --prefab punchingbag
pnpm extract:lua --prefab punchingbag --unexecuted
pnpm extract:lua --prefab punchingbag --scaffold defaultfn
pnpm extract:lua --prefab punchingbag --scaffold basefn
pnpm extract:lua --prefab punchingbag --scaffold do_digits
pnpm extract:lua --prefab punchingbag --scaffold do_hit_presentation
pnpm extract:lua --prefab punchingbag --scaffold on_get_item
pnpm extract:lua --prefab punchingbag --scaffold on_finished_hammering
pnpm extract:lua --prefab punchingbag --scaffold on_burnt
pnpm extract:lua --prefab punchingbag --scaffold on_save
pnpm extract:lua --prefab punchingbag --scaffold on_load
pnpm extract:lua --prefab punchingbag --check
```

`prefabs/punchingbag.lua` registers `punchingbag` (`defaultfn` → `basefn()`) and `punchingbag_placer` (`MakePlacer`
on the `punchingbag` bank and build, `placer` looped). `punchingbag_lunar` / `punchingbag_shadow` and their placers
are other prefabs: they share `basefn` with another build and tag (`lunar_aligned` / `shadow_aligned`) and add
`planarentity` and an `inspectable` name override; no scenario here runs them, the `planar-bags` scene does. The bag has no stategraph, no
brain, no skins and no children, so there are no declarations or replays. `import-rocks.py --prefab punchingbag` mirrors
`anim/punchingbag.zip` (the bank and build) and the builds of the two variants. The profile loads `prefabutil` (`MakePlacer`) and declares
`debuffable` and `health:SetMinHealth` through `componentMethods`, and `burnable:IsBurning()` through `queries`. The
recorder additions are `scenario.gameMode` (`TheNet:GetServerGameMode()`, otherwise `survival`), the
`equip:<prefab>:<slot>` argument (an item whose `equippable.equipslot` is the slot) and the inventory stand-in's
`Equip` / `GetEquippedItem`.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | `SetDeploySmartRadius(1)`; `MakeSmallObstaclePhysics(inst, .25)` (`blocker`, mass 0, group 8192, mask 256, 1024, capsule .25 × 2); `structure`, `equipmentmodel`, `wooden`; shadow 1.3 × .6; icon `punchingbag.png`; bank and build `punchingbag`, `idle` once; `do_digits(inst, 0, true)` overrides `column1`–`column4` with `number0_black` silently; pristine boundary. |
| `placer` (42) | `punchingbag_placer` | `CLASSIFIED`, `NOCLICK`, `placer`, no sleep, not persisted; `placer` looped, light override 1; `placer` component with no options. |
| `master` (42) | `healthdelta` −37, +5, −12345.6; `blocked`; `attacked` twice; `onbuilt`; `equip`, `equip` while `inventory.isloading`; the accept test with head, body, hand equipment and `rocks`; `onaccept` with two hats; hammer work and finish; `OnSave`; `on_burnt`; `OnSave`; hammer work | Digits 0037, nothing, 9999, 0000, each with the scale sound; `hit` then `idle` pushed (not looped) and the hit sound, then at hit frame 0 only the sound; `place` then `idle` and the place sound; one swap sound; accept true, true, false, false; `Equip`, then `DropItem(first hat, true, true)` and `Equip`; `DropEverything(true)` with the hit; `DropLoot`, `collapse_big` at the bag with `SetMaterial("wood")`, `Remove`; `OnSave` `{}`; burnt: remove `trader`, `DropEverything()`, remove `combat`, `health`, the four listeners, then `DefaultBurntStructureFn` (`burnt` tag and loop, `burntup`, minimap off, work left 1, `burnable` removed); `OnSave` `{ burnt: true }`; the hammer hit skips the presentation (`burnt`). |
| `master-seed-43` (43) | Burning; `attacked` twice at hit frame 5; `healthdelta` −8; `OnSave` | Both hits replay `hit`; digits 0008 without the scale sound; `{ burnt: true }`; the second propagator draw. |
| `master-load-burnt` (44) | `OnLoad({ burnt: true })` | `burnable.onburnt` runs `on_burnt`. |
| `master-lavaarena` (45) | `gameMode: 'lavaarena'` | `TheWorld:PushEvent("ms_register_for_damage_tracking", { inst })`. |

`punchingbag.schema.ts` supplies the archive, bank, build, idle clip, one facing, the clip table (`burnt`, `hit`, `idle`,
`place`, `placer`, `swap` in every facing; `swap` is never played), the placer art, tags, deploy radius, physics,
shadow, minimap icon, the digit symbols (four columns, `number<digit>_black` from the `punchingbag` build, capped at
9999), the four sounds, `scrapbook_hidehealth`, the component list, combat `hiteffectsymbol` `torso_comp`, health (max
10009, min 1, `StartRegen(10009, .1)`), inventory `maxslots` 0, the trader flags and accepted slots, hammer work 6,
`collapse_big` in wood, burn FX (`fire`, level 3, 20 s), the medium propagator, haunt cooldown 3 and value 1, and the
listened events. `clipsNotInBank` and `dynamicClips` are empty. `do_digits` takes the digit symbols from the literal
`punchingbag` build even on the lunar and shadow builds.

The scenes put the bag under real attacks, over the original combat, health, inventory, armor, equippable and trader.
`packages/prefab/tests/armorBrambleScenes.test.ts` checks the port of `armor_bramble` and `bramblefx` against them.

| Scene | Input | Recorded |
| --- | --- | --- |
| `bare-bag` | A 34 hit at ticks 0, 2 and 32 | 34 health each, back within 3 ticks; `hit` plays at 0 and 32, at 2 only the sound. |
| `bramble-thorns` | The bag accepts the armor; a 34 hit at 0, 5 and 20; bystanders at 3 and 5 | The armor loses 27.2 and the bag 6.8 a hit. Thorns at 0 and 20 (5 is within 0.3 s) deal 22.67 to the attacker at 1.5 two ticks later and to the bystander at 3 four ticks later, once each. |
| `bramble-blocked` | A hit of 0, then 10 from the bag itself | `blocked` releases thorns too; the bag's own damage does not. |
| `bramble-breaks` | A 34 hit on an armor of condition 20 | It absorbs the full 27.2 and is unequipped before `attacked`, so no thorns; the next hit deals 34. |
| `bramble-pigman` | The original pigman engages the bag | `attack` strikes at tick 14 of the state and drops `busy`; the thorns, 4 ticks later, put it into `hit`, then `idle`. |
| `planar-bags` | A hit of 34, plain, with 10 planar damage, and with a bonus of 1.1 against `shadow_aligned`, on `punchingbag`, `punchingbag_lunar` and `punchingbag_shadow` | The aligned bags are planar entities: 34 becomes 24.57 and spawns `planar_resist_fx`; planar damage goes through whole and the bonus multiplies both. |

`bramble-pigman` uses `engage` because no NPC picks a bag by itself: `Combat:ShouldAggro` refuses a target whose
`minhealth` is above 0 unless it is `hostile`, a player, a companion or follows one.

`--unexecuted`: `on_burnt`'s `activatable` removal (125–126) is unreachable for every bag (none adds `activatable`);
`basefn`'s tag loop (189–192), `lunarfn` and `shadowfn` are the other prefabs' and not applicable. The health
component's regen and the attacks that push `healthdelta`, `blocked` and `attacked` are `health.lua` / `combat.lua`
behaviour outside the scenarios, which push the events with the data the callbacks read; the scenes run them.

## Mandrake

```sh
uv run packages/prefab/scripts/import-ground-items.py --check
pnpm extract:lua --prefab mandrake
pnpm extract:lua --prefab mandrake --unexecuted
pnpm extract:lua --prefab mandrake --scaffold rawfn
pnpm extract:lua --prefab mandrake --scaffold doareasleep
pnpm extract:lua --prefab mandrake --check
pnpm extract:lua --prefab mandrake_active
pnpm extract:lua --prefab mandrake_active --unexecuted
pnpm extract:lua --prefab mandrake_active --declarations
pnpm extract:lua --prefab mandrake_active --replay
pnpm extract:lua --prefab mandrake_active --scaffold fn
pnpm extract:lua --prefab mandrake_active --scaffold onpicked
pnpm extract:lua --prefab mandrake_active --scaffold 'stategraphs/SGMandrake.lua#death.onenter'
pnpm extract:lua --prefab mandrake_active --scaffold 'stategraphs/SGMandrake.lua#@9:27'
pnpm extract:lua --prefab mandrake_active --scaffold 'brains/mandrakebrain.lua#MandrakeBrain:OnStart'
pnpm extract:lua --prefab mandrake_active --check
```

`--declarations` lists every SG callback selector under `functions[].scaffold`: `#@9:27` is the `attacked` handler and
`#@110:38` the `picked` animover.

Two profiles share `mandrake.zip` (bank and build `mandrake`):

- `mandrake` (`mandrake-config.mjs`): `prefabs/mandrake_inactive.lua` registers `mandrake` (`rawfn`) and
  `cookedmandrake` (`cookedfn`), both through `commonfn`. Only `mandrake` is recorded. `cookedfn` and `oneaten_cooked`
  (135–147, 62–67) belong to `cookedmandrake` and do not apply.
- `mandrake_active` (`mandrake-active-config.mjs`): `prefabs/mandrake_active.lua` `fn` with `SGMandrake` and
  `brains/mandrakebrain.lua`. `mandrake_inactive.lua` and `mandrake_planted.lua` build what its callbacks spawn;
  `mandrake_planted` itself is outside this scope.

### Shared recorder additions

- `edible`, `cookable` and `inventoryitem` keep their setter callbacks for `run` steps. `pickable:Regen`,
  `AnimState:SetTime` and `freezable:Unfreeze` are recorded.
- The `doer` callback argument has `components`, a `Transform` at `scenario.doer.position` and `HasTag` answering
  `scenario.doer.tags`. Its `DoTaskInTime` is recorded and kept; the `{ doerTask: true }` step runs the oldest one.
- `{ spawnedTask: '<prefab>' }` runs the newest one-shot task of the last entity `SpawnPrefab('<prefab>')` returned.
- `players: [{ position, ghost }]` fills `AllPlayers` for the `FindClosestPlayer*` queries in `simutil.lua`.
- `pvp` answers `TheNet:GetPVPEnabled()`.
- `findEntities` entries also take:
  - `tags`, answered by `HasTag`;
  - `frozen`, `stuck` and `fossilized`, answered by `IsFrozen`, `IsStuck` and `IsFossilized`;
  - `mount: true`, a rider whose mount records `PushEvent`;
  - `sleeper` and `grogginess`, whose `AddSleepiness` and `AddGrogginess` are recorded;
  - `doer: true`, which returns the doer itself.
- Replay option `burning: true`: `burnable:IsBurning()` answers true until `Extinguish`, which is recorded.

### `mandrake` scenarios

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` (42) | Client | Bank and build `mandrake`, `object` without a loop (also `scrapbook_anim`), the tag `cookable`, floater `med` / 0.2 / 0.8. |
| `master` (42) | `oneaten_raw(self, doer)`, `oncooked(self, doer)`, `onputininventory(self)` | Stack size 40, `VEGGIE`, health 60 (`HEALING_HUGE`), hunger 75 (`CALORIES_HUGE`), product `cookedmandrake`. Each callback plays `dontstarve/creatures/mandrake/death` on the doer and schedules a 0.5 s doer task; putting it in the inventory plays `object`. |
| `master-seed` (43) | None | The second `small` propagator draw. |
| `master-floating` (42) | Floating | The floater effects. |
| `master-areasleep` (44) | A player doer at (2, 0, 3), PVP off. It eats one, runs the task, cooks one and runs the task. `FindEntities` returns the doer, a second player, frozen, pinned and fossilized sleepers, a rider with a mount, a sleeper, a grogginess-only creature and one with neither. | Range 15, then 25 (cooked), with `CANT` `playerghost FX DECOR INLIMBO` and `ONEOF` `sleeper player`. The doer gets `yawn` `{ grogginess = 4, knockoutduration = 10 + random }`. The second player and the frozen, pinned and fossilized creatures are skipped. The mount gets `ridersleep` `{ sleepiness = 7 }` and its rider `AddSleepiness(7, …)`. The sleeper gets `AddSleepiness`, the grogginess creature `AddGrogginess(4, …)` and the last one `knockedout`. |

The schema supplies the archive, bank, build, clip, tags, floater and effects, stack size, `edible`, cook product,
the put-in clip and the sleep settings `{ sound, delay 0.5, range 15, rangeCooked 25, time 10 }`. `clipsNotInBank` is
`{}` and `dynamicClips` is `[]`. `--unexecuted` lists only the two `cookedmandrake` functions above, which do not apply.

### `mandrake_active` construction scenarios

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` (42) | Client | Four faces, shadow 1.75 × 0.5, character physics (mass 10, radius 0.25), `idle_loop`, tags `character small smallcreature`. |
| `master` (42, night) | Leader task tick, `startfollowing`, `stopfollowing`, `onpicked`, its task | Components in Lua order; health 20 with `nofadeout`; walkspeed 6; the burnable at FX level 1, burn time 8 (6 × `PLANTMOB_BURNTIME_MULT`), `nocharring`, `swap_fire`; fire damage scale 1.25; freezable; `SGMandrake` with `sg.mem.burn_on_electrocute`; the brain; `startday` and both follow listeners. `startfollowing` cancels the 1 s leader task and `stopfollowing` starts another. `onpicked` goes to `picked` and schedules `CheckDay` at 26 frames, which does nothing by night. |
| `master-leader` (48) | A living player 3 units away; the leader task runs | `follower:SetLeader(player)` (range 5). |
| `master-day` (43) | `onpicked` by day, its task | `health:Kill()`. |
| `master-day-frozen` (49) | The same, frozen | `freezable:Unfreeze()`, then `Kill()`. |
| `master-replant` (44) | `startday` | `SpawnPrefab("mandrake_planted")` at its position. The planted mandrake plays `plant`, pushes looping `ground` and plays the two plant sounds; the active one is removed. |
| `master-replant-burning` (45) | `startday` while burning, then five retries | Five 1 s `DoTaskInTime(replant)` retries (`DEATH_TIMER` 5), then `CheckDay` kills it by day; it is not removed. |
| `master-death` (46) | `ondeath` | `SpawnPrefab("mandrake")` at its position, which plays `death` and `SetTime(1.4)` (the death clip length); the active one is removed. |
| `master-cooked` (47) | `oncooked`, then the task of the cooked mandrake with a player, a rider, a sleeper, a grogginess creature and one with neither in range | `cookedmandrake` launched with `Launch2(…, 1, 1, 0.2, 0, 4)`, a 0.5 s task, removal. The task sleeps range 15 (`MANDRAKE_SLEEP_RANGE`, not the cooked range): the player yawns (the cooked mandrake is no player, so PVP is not asked), the mount gets `ridersleep`, then `AddSleepiness`, `AddGrogginess` and `knockedout`. |

### `mandrake_active` replays

All run on open ground at tick 90 by night, with `math.random()` fixed at 0.5. SGManager delivers an event pushed at
tick T at T + 1.

| Replay | Steps | Lua result |
| --- | --- | --- |
| `replay-idle` (60, declarations) | 26 ticks, `animover`, 40 | `idle` with `idle_loop`; the walk sound at frame 3 (tick 4); `idle` again at 27. |
| `replay-wander` (61) | 120, `animover`, 8, `animover`, 120 | Wander `GoToPoint` at 77; `walk_start` (`walk_pre`) at 78; `walk` with looping `walk_loop` at 121 and every 8 ticks; footsteps at frame 3 (+4 ticks). |
| `replay-picked` (62) | `goToState picked`, 27, `animover`, 2 | The pullout sound and `picked` at 0, the pop at tick 11 (frame 10), `idle` at 28 (no `item` tag). |
| `replay-plant` (63) | `goToState plant`, 41, `animover`, 2, `goToState item`, 2 | `plant` with the plant and dirt sounds; looping `ground` at 42; `item` plays `object`. |
| `replay-hit` (64) | `attacked`, 21, `animover`, 2 | `hit` at 1 with the hit sound twice (handler and `onenter`), `idle` at 22. |
| `replay-attacked-electric` (72) | `attacked` with an electric weapon, 3 | `TryElectrocuteOnAttacked`: `electrocute` at 1 with looping `shock_loop`, `electrocute_fx` and the hit sound. |
| `replay-death` (65) | `death`, 42, `animover`, 2 | `death` at 1: the death sound, `SetNoFaced`, `death`. At 43 `ondeath` spawns `mandrake` and removes the active one. |
| `replay-death-burning` (66, burning) | `death`, 24 | `death` at 1 calls `Extinguish` and sets a 21-frame timeout; at 23 `oncooked` spawns `cookedmandrake` and removes it. |
| `replay-follow` (67) | Leader 10 away: 4, `animover`, 15, leader removed, 8, `animqueueover`, 2 | Follow `GoToPoint(10, 0, 0)` from tick 1, `walk_start` at 2, `walk` at 5. Once the leader is gone: `Stop`, `walk_stop` (`walk_pst`) at 25, `idle` at 28. |
| `replay-face` (68) | Leader 5 away: 20, leader removed, 20 | FaceEntity holds it in `idle` without movement; `Stop` once the leader is gone. |
| `replay-freeze` (69) | `freeze`, 3, `unfreeze`, 3 | `frozen` at 1 (looping `frozen`, the freeze sound), `hit` at 4. |
| `replay-thaw` (71) | `freeze` while thawing, 3, `onthaw`, 6, `unfreeze`, 2 | `frozen` passes straight to `thaw` at 1 (looping `frozen_loop_pst`, `freezethaw`); `unfreeze` leaves for `hit` at 10 and kills the `thawing` sound. |
| `replay-electrocute` (70) | `electrocute`, 35, `animover`, 6, `animover`, 2 | `electrocute` at 1, `electrocute_pst` (`shock_pst`) at 14 with `burnable:Ignite` (`burn_on_electrocute`), `idle` at 36. |

The schema supplies:

- the archive, bank, build, initial clip and four facings, the 15-clip bank table and `clipSeconds`;
- tags, physics, shadow, `SGMandrake`, the brain module, components, health and walkspeed;
- the burnable, fire-damage scale, freezable and `burnOnElectrocute`;
- the leader search (1 s, range 5) and `checkDayDelay` (26 frames);
- replant (`mandrake_planted`, 1 s retries, `DEATH_TIMER` 5), the death and cooked spawns, sleep range and time;
- the brain period (0.25) with follow distances 2 / 3 / 8.

`clipsNotInBank` is `{}` and `dynamicClips` is `[]`. `idle_loop` and the walk clips have four facings, the rest one.

### `mandrake_active` coverage

The prefab file's `--unexecuted` list is empty. Replays did not reach:

- `doareasleep` and the task of the cooked mandrake (36–60, 99–101). `master-cooked` runs them; the replays stop
  before the task.
- `SGMandrake.lua` `death.onexit` (70–73): `ondeath` removes the entity while it is in `death`.
- The walk footstep at frame 7 (155): `walk_loop` is 8 frames, and its `animover` re-enters `walk` on the tick the
  event would fire.
- `commonstates.lua`: the electrocute recovery delays and alternative entry states, walk `fns` and soft stop, running,
  the `ClearStatusAilments` frozen and pinned branches, `onstep`, the `frozen_pst` checks inside `thaw`, and
  `onexitthaw`. These hooks are unset for this graph or need inputs outside the scope.
- `behaviours`: `AvoidElectricFence` and `Panic` (no fence or panic trigger); the function distances, platforms,
  back-off and in-range branches of Follow; the home, aquatic, wall and custom-direction branches of Wander.

## Moonstorm spark

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab moonstorm_spark
pnpm extract:lua --prefab moonstorm_spark
pnpm extract:lua --prefab moonstorm_spark --declarations
pnpm extract:lua --prefab moonstorm_spark --replay
pnpm extract:lua --prefab moonstorm_spark --unexecuted
pnpm extract:lua --prefab moonstorm_spark --scaffold fn
pnpm extract:lua --prefab moonstorm_spark --scaffold "stategraphs/SGspore.lua#idle.onenter"
pnpm extract:lua --prefab moonstorm_spark --check
```

`prefabs/moonstorm_spark.lua` registers the charged moonstorm spark, a flying item-creature with `SGspore` and
`sporebrain`. The profile records the client and a MasterSim scenario that wakes and sleeps the spark, runs the
pickup, dropped, spark chain (blast included) and perish callbacks, plus a second seed for the random spark delay.
`charged_particle.zip` holds the bank and build, mirrored by `import-rocks.py`. Two replays drive the original
`SGManager` and `BrainManager`: one follows a nearby character (takeoff timeline, idle, moving, death and removal),
the other idles and dies with no creature. The schema supplies the archive, bank and build, the looping
`idle_flight_loop` clip, the four-clip bank table with its durations, tags, the scrapbook fields, the light and
dynamic shadow, the stategraph, the timing presets (spark delay 5 + 10 random, blast radius 4, 5-frame blast
interval, radius 1.5 after it), the NET work of 1, walk speed 2, the perish time and its held multiplier, and the
electric damage multipliers.

The prefab functions all run except for the branches of `dospark1` that need a chargeable receiver, a panicable
haunted target or an insulated/dead one, and the moonstorm manager branch of `onworked` (no moonstorm manager in the
sandbox). `SGspore`'s `land` and `land_idle` states are never entered by this prefab (nothing calls them), and
`idle.ontimeout`'s else branch and the locomote else branch remain unexecuted.
## Frog

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab frog --check
pnpm extract:lua --prefab frog
pnpm extract:lua --prefab frog --unexecuted
pnpm extract:lua --prefab frog --declarations
pnpm extract:lua --prefab frog --replay
pnpm extract:lua --prefab frog --scaffold normalfn
pnpm extract:lua --prefab frog --scaffold commonfn
pnpm extract:lua --prefab frog --scaffold retargetfn
pnpm extract:lua --prefab frog --scaffold ShouldSleep
pnpm extract:lua --prefab frog --scaffold OnAttacked
pnpm extract:lua --prefab frog --scaffold OnGoingHome
pnpm extract:lua --prefab frog --scaffold OnHitOther
pnpm extract:lua --prefab frog --scaffold 'stategraphs/SGfrog.lua#idle.onenter'
pnpm extract:lua --prefab frog --scaffold 'stategraphs/SGfrog.lua#idle.ontimeout'
pnpm extract:lua --prefab frog --scaffold 'stategraphs/SGfrog.lua#@21:9'
pnpm extract:lua --prefab frog --scaffold 'stategraphs/SGfrog.lua#@38:27'
pnpm extract:lua --prefab frog --scaffold 'stategraphs/SGfrog.lua#attack.onenter'
pnpm extract:lua --prefab frog --scaffold 'stategraphs/SGfrog.lua#fall.onupdate'
pnpm extract:lua --prefab frog --scaffold 'stategraphs/SGfrog.lua#trapped.onenter'
pnpm extract:lua --prefab frog --scaffold 'brains/frogbrain.lua#FrogBrain:OnStart'
pnpm extract:lua --prefab frog --scaffold 'brains/frogbrain.lua#GoHomeAction'
pnpm extract:lua --prefab frog --scaffold 'brains/frogbrain.lua#ShouldGoHome'
pnpm extract:lua --prefab frog --scaffold 'brains/frogbrain.lua#@39:13'
pnpm extract:lua --prefab frog --check
```

`prefabs/frog.lua` registers `frog` (`normalfn` → `commonfn("frog")`) and `lunarfrog` (`lunarfn` →
`commonfn("froglunar_build", lunar_common_postinit)`). `lunarfrog` is another prefab and not applicable: its build,
tags, `planarentity` / `planardamage`, scale, sounds, the `islunar` branches of `retargetfn`, `OnHitOther`, SGfrog's
`idle2` and frogbrain's always-wander test. `commonfn` sets `SGfrog` and `brains/frogbrain.lua`; the frog has no
skins and no children. `declarations.functions` gives every SG and brain callback's `scaffold` selector; the
`--declarations` output lists the 29 states (with `CommonStates.AddSleepStates`, `AddFrozenStates`,
`AddElectrocuteStates`, `AddHopStates`, `AddSinkAndWashAshoreStates`, `AddVoidFallStates`, `AddInitState` and
`AddCorpseStates` expanded), 12 events and the `GOHOME` action handler. `import-rocks.py --prefab frog` mirrors
`anim/frog.zip` (the frog bank and build). The profile declares `thief:StealItem`, `embarker` and `drownable`
through `componentMethods`, and `knownlocations:GetLocation` and `drownable:GetFallingReason` (nil on open ground)
through `queries`.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | `MakeCharacterPhysics(inst, 1, .3)`; shadow 1.5 × .75; four-faced; bank and build `frog`, `idle` once; `animal`, `prey`, `hostile`, `smallcreature`, `frog`, `canbetrapped`; pristine boundary. |
| `master` (42) | `attacked` by a player; `goinghome`; `onhitotherfn` on a player; `ShouldSleep` by day; a ghost haunt | Walk 4, run 8, platform hopping; SGfrog, frogbrain; health 100, damage 10, period 1, retarget every 3 s; `froglegs`; `frogsack` shatter; `SetTarget` and `ShareTarget(attacker, 30, frog test, 5)`; `frogsplash` at the frog; one `StealItem`; sleep false; the haunt wakes the sleeper and panics (3 s, value 3, cooldown 5). |
| `master-night` (43) / `master-night-home` (44) | Night, no home / a home | `ShouldSleep` true / false. |
| `replay-wander` (60) | Day, no target or home | idle (timeout 1 s at random .5) grunts and idles (volume 1.1: the replay query lists only `entities`, while the engine's `FindEntities` also returns the frog itself, so a lone frog grunts at 1); Wander's `GoToPoint`; `locomote` → `hop` (`jump_pre`, `jump`, `jump_pst` not looped), `WalkForward` at frame 5, walk sound and `Physics:Stop` at 20; `animqueueover` → idle. |
| `replay-attack` (61) | A player at .5 | Retarget at tick 45 (`retargetfn`, radius 4); `TryAttack` → `doattack` → `attack` (`atk_pre`, `atk`); spit and voice at 20, `DoAttack` at 25; `animqueueover` → idle; attacks again after the 1 s period. |
| `replay-chase` (62) | A player at 3.5 | `GoToPoint` with run → `aggressivehop`, `RunForward` at frame 5; `animqueueover` → idle → `aggressivehop`. |
| `replay-giveup` (74) | The same, held | `giveuptarget` / `DropTarget` at tick 292 (MAX_CHASE_TIME 8 s after the run started); retarget finds it again at 315. |
| `replay-gohome` (63) | Winter day, a pond home | `GOHOME` → `action` (`idle` looped), commit at tick 1 and the pond's `childspawner:GoHome`; `animover` → idle. |
| `replay-night` (73) | Night, no home | `ShouldGoHome` holds, `go home` fails, `ShouldWanderSleepTest` fails, `StandStill` runs; the frog stays idle. |
| `replay-attacked` (64) | `attacked` | `OnAttacked`'s `SetTarget` / `ShareTarget`; `hit` (grunt); `animover` → idle. |
| `replay-electric-attack` (72) | `attacked` with `stimuli: 'electric'` from an `electricattacks` attacker | `electrocute` instead of `hit`. |
| `replay-death` (65) | `death` | Die sound, `death`, colliders removed, `DropDeathLoot`; the `animover` keeps `death` (not corpsing). |
| `replay-sleep` (66) | `gotosleep`, `onwakeup` | `sleep` (`sleep_pre`) → `sleeping` (`sleep_loop`) twice → `wake` (`sleep_pst`, wake sound at frame 0) → idle. |
| `replay-freeze` (67) | `freeze`, `onthaw`, `unfreeze` | `frozen` (looped) → `thaw` (`frozen_loop_pst` looped) → `hit` → idle. |
| `replay-electrocute` (68) | `electrocute` | `shock_loop`, .8 s timeout → `electrocute_pst` (`shock_pst`) → idle. |
| `replay-trapped` (69) | `trapped` | `atk_pre`, 1 s timeout → idle (`idle` played). |
| `replay-fall` (70) | `goToState: 'fall'` | `fall_idle` looped; on the ground at once: splat, idle from `jump_pst` then `idle` looped. |
| `replay-haunt-panic` (71) | A ghost haunt | `PanicTrigger` → `Panic`'s `RunInDirection` → `aggressivehop`. |

`frog.schema.ts` supplies the archive, bank, build, initial clip, four facings, the clip table (every frog bank clip
with its facings) and clip seconds, tags, physics, shadow, locomotor, stategraph, brain, components, health, combat
(damage, period, the default attack range 3, retarget period, distance and tags, share range and count), loot, sounds,
freezable, hauntable, `frogsplash`, the brain constants, the idle and trapped timeouts, the grunt volume and the hop,
aggressivehop and attack timeline frames. `clipsNotInBank` is `idle2` (lunarfrog's). `dynamicClips` are idle's
`playanim` (`fall` passes `jump_pst`), the sink / void-fall clip tables and the corpse start clip.

Coverage. Prefab: `retargetfn` runs only in the replays (the construction phase calls no retarget); the
`ShareTarget` test function (90) runs in other frogs, which the replays do not have; `OnHitOther`'s `islunar` branch
(98-114), `common_postinit` (146-147), `lunar_common_postinit` and `lunarfn` are lunarfrog's. SGfrog: `locomote`'s
stop branch (25-26) needs a moving state without `hopping`, which SGfrog does not have; `idle`'s timeout with
`WantsToMoveForward` (82-83) needs a pending move that `locomote` has not taken. Brain: the `islunar` wander test
(40-41) is lunarfrog's; ChaseAndAttack's dead or invalid target (56-63) and the ocean target (74-80) are not recorded.
commonstates.lua: the boat hop states (`hop_*`, `AddHopStates`), sink / washed ashore, void fall and the corpse
states need a platform, ocean or void falling and `CanEntityBecomeCorpse`, which the replays do not model.

## Lightcrab

```sh
python3 packages/prefab/scripts/import-ground-items.py --check
pnpm extract:lua --prefab lightcrab
pnpm extract:lua --prefab lightcrab --unexecuted
pnpm extract:lua --prefab lightcrab --declarations
pnpm extract:lua --prefab lightcrab --replay
pnpm extract:lua --prefab lightcrab --scaffold fn
pnpm extract:lua --prefab lightcrab --scaffold OnDropped
pnpm extract:lua --prefab lightcrab --scaffold OnCookedFn
pnpm extract:lua --prefab lightcrab --scaffold ShouldWake
pnpm extract:lua --prefab lightcrab --check
```

`prefabs/lightcrab.lua` registers only `lightcrab` (`fn`); `lightcrabcorpse` (`corpses_defs.lua:811`) is another
prefab and not applicable. `fn` calls `SetStateGraph("SGlightcrab")` and `SetBrain(brains/lightcrabbrain.lua)`; the
crab has no skins and no children. `MakeFeedableSmallLivestock` (standardcomponents.lua) wraps `OnDropped` as the
inventoryitem's `ondropped`. `import-ground-items.py` mirrors `anim/lightcrab.zip` (the lightcrab bank and build).
`replay-world.lua` gives replay targets `IsInLimbo()`, which `EatFoodAction`'s `validfn` (lightcrabbrain.lua:41)
calls.

The `--declarations` output lists the 26 states (SGlightcrab's `idle`, `eat`, `death`, `portal_spawn`, `stunned`,
`trapped` and `hit`, with `CommonStates.AddWalkStates`, `AddRunStates`, `AddSleepStates`, `AddFrozenStates`,
`AddElectrocuteStates`, `AddSimpleState` (`idle2`, `idle3`), `AddInitState` and `AddCorpseStates` expanded), the 9
events (`attacked`, `chomped`, `death`, `electrocute`, `freeze`, `gotosleep`, `locomote`, `stunbomb`, `trapped`) and
the `EAT` action handler. `declarations.functions` lists 124 functions: 26 in `SGlightcrab.lua`, 60 in
`commonstates.lua`, 5 in `lightcrabbrain.lua`, 4 in `braincommon.lua` and the `doaction`, `panic`, `runaway`,
`wander` and `avoidelectricfence` behaviours. The SG and brain ones, each with its `--scaffold` selector:

```sh
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#@19:29'           # event trapped
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#@24:30'           # event stunbomb
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#idle.onenter'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#@56:38'           # idle animover
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#eat.onenter'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#@72:43'           # eat animqueueover
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#death.onenter'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#portal_spawn.onenter'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#portal_spawn.onupdate'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#portal_spawn.onexit'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#stunned.onenter'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#stunned.onexit'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#stunned.ontimeout'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#trapped.onenter'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#trapped.ontimeout'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#hit.onenter'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#@176:38'          # hit animover
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#StartSoundLoop'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#_DoStopSoundLoop'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#StopSoundLoop'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#StartWalkSound'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#StopWalkSound'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#StartRunSound'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#StopRunSound'
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#@253:15'          # idle2 onenter
pnpm extract:lua --prefab lightcrab --scaffold 'stategraphs/SGlightcrab.lua#@258:15'          # idle3 onenter
pnpm extract:lua --prefab lightcrab --scaffold 'brains/lightcrabbrain.lua#LightCrabBrain:OnStart'
pnpm extract:lua --prefab lightcrab --scaffold 'brains/lightcrabbrain.lua#EatFoodAction'
pnpm extract:lua --prefab lightcrab --scaffold 'brains/lightcrabbrain.lua#GoHomeAction'
pnpm extract:lua --prefab lightcrab --scaffold 'brains/lightcrabbrain.lua#@50:19'             # WhileNode jumping
pnpm extract:lua --prefab lightcrab --scaffold 'brains/lightcrabbrain.lua#@51:24'             # Standby ActionNode
```

The commonstates.lua helpers (`--declarations`' `functions` with `file: stategraphs/commonstates.lua`) belong in the
shared commonstates module and give their selectors the same way. `functionCall` records in each replay carry the
callee, its source range, the caller's source position, the arguments (entities as IDs), the returns and the tick;
the walk and run states' `fns` record under their field names (`startonenter`, `runonenter`, `endonenter`) with the
function `StartWalkSound` / `StartRunSound`, and the `_DoStopSoundLoop` task under `fn`.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | `MakeCharacterPhysics(inst, 20, .5)` then capsule .25 × .5; shadow .8 × .5; six-faced; bank and build `lightcrab`, `idle` once; light override .25; light radius 1, intensity .75, falloff .5, colour 125/255; tags `animal`, `prey`, `smallcreature`, `canbetrapped`, `cattoy`, `catfood`, `stunnedbybomb`, `lightbattery`, `cookable`, plus `show_spoilage` and `small_livestock` from the livestock helpers. |
| `master` (42) | `run` steps for `cookable:SetOnCookedFn`, `sleeper:SetWakeTest` and `inventoryitem:SetOnDroppedFn` | Walk 1, run 6.1; SGlightcrab, lightcrabbrain; OMNI diet; inventoryitem `nobounce`, `canbepickedup` false, `canbepickedupalive` true, sinks; cooks to `fishmeat_small_cooked`; health 25 (murder sound `monkeyisland/lightcrab/hit`, incinerate sound `monkeyisland/lightcrab/death`); one random loot of `fishmeat_small` .25 / `lightbulb` .25 / `slurtle_shellpieces` .5; hit symbol `body`; small burnable and tiny freezable on `body`; panic haunt; perish 2400 s. `OnCookedFn` plays the death sound, `ShouldWake` returns true, `ondropped` stops perishing and enters `stunned`. |
| `master-seed` (43) | Second seed | `MakeSmallPropagator`'s random values inside the `small` preset. |
| `replay-idle` (44) | Graph only, random .5, then .85 and .95 | `idle` (`math.random(10) - 7` ≤ 1 plays `idle`) on each animover; at .85 `idle3`, at .95 `idle2`, each with its sound and back to `idle`. |
| `replay-flee` (45) | A `scarytoprey` hunter at 2 | `RunAway`'s `GetRunAngle` (180) and `RunInDirection`; `5:run_start` (`run_pre`, run sound loop) → `7:run` (`run_loop`) re-entered on its timeout at 20 and 33; the hunter removed, `Stop` at 40 → `41:run_stop` (`run_pst`); `animqueueover` → `51:idle`. Each state's `onexit` queues `_DoStopSoundLoop` for the next tick, so the loop sound is killed one tick after each new state starts it. |
| `replay-wander` (49) | No targets | Wander waits 15 s (10 + 10 × .5): `453:walk_start` (`walk_pre`) → `walk` at 465, 490, 515 and 540 → `559:walk_stop` (`walk_pst`); `animqueueover` → `669:idle`. |
| `replay-eat` (47) | Bait food at .5, random .01 | `EatFoodAction` (`EAT` intent at 1) → `eat` (`idle3` played, `eat` pushed); `animqueueover` with `math.random() < .125`: `PerformBufferedAction` commits `EAT` on the bait at 3, which is removed; → idle. |
| `replay-eat-refused` (46) | The same, random .5 | `animqueueover` clears the buffered action instead; idle at 3, and the brain picks `EAT` again at 4. |
| `replay-stunned-hit-death` (48) | `drop`, then `attacked`, `trapped`, `stunbomb`, `death` | `ondropped` → `stunned` (`stunned_loop`, timeout 6 s at random .5, `canbepickedup` true) → `181:idle` (`canbepickedup` false); `attacked` → `201:hit` → idle; `trapped` → `205:trapped` (`stunned_loop`, 1 s) → `236:idle`; `stunbomb` → `240:stunned` (timeout 4.04 s at random .01); `death` → `242:death` (light off, `death` clip and sound, `DropDeathLoot`); its `animover` keeps `death` (`is_corpsing` nil). |
| `replay-sleep` (50) | `gotosleep`, two `animover`s, `onwakeup` | `sleep` (`sleep_pre`) → `sleeping` (`sleep_loop`) twice → `wake` (`sleep_pst`) → idle. |
| `replay-freeze` (51) | `freeze`, `onthaw`, `unfreeze` (`IsFrozen` true) | `frozen` (looped) → `thaw` (`frozen_loop_pst` looped) → `hit` → idle. |
| `replay-portal-spawn` (53) | `goToState: 'portal_spawn'` (monkeyisland_portal.lua:126) | `stunned_loop` looped, damping 0; on the ground at once its `onupdate` enters `hit`, and `onexit` restores damping 5 and sets y to 0; → idle. |
| `replay-electrocute` (52) | `electrocute` | `electrocute` (`shock_loop`) → its timeout → `27:electrocute_pst` (`shock_pst`) → idle. |

`lightcrab.schema.ts` supplies the archive, bank, build, initial clip, six facings, the clip table (every lightcrab
bank clip with its facings and frames) and clip seconds, light override and light, tags, physics, shadow,
stategraph, components, locomotor speeds, the brain period and constants, diet, inventoryitem flags, cook product,
health and sounds, perish time, loot, hit symbol, burnable, freezable, the propagator preset, hauntable and tuning.
`config()` fails generation and `--check` when an assumption the port relies on changes (one archive, six facings,
graph and brain, the replay paths above). `clipsNotInBank` is empty: every clip SGlightcrab and its common states
play is in the bank with all six facings. `dynamicClips` are idle's `playanim` (`SGlightcrab.lua:42`) and the
corpse start clip (`SGlightcrab.lua:264`, `AddCorpseStates`).

Coverage. Prefab: every function and branch ran. SGlightcrab: idle's `playanim` branch (41-42) needs a caller passing
a clip, which nothing in the source does; `StartSoundLoop`'s pending-stop branch (187-189) needs a state to start the
loop again while the previous state's stop task is still pending, which the one-tick task never leaves. Brain:
`GoHomeAction` (18-25) is not in the tree; the jumping `Standby` action (51) needs the `jumping` tag outside
`portal_spawn`, where the brain is not running in the graph-only replay. Not recorded: `Panic`
(`BrainCommon.PanicTrigger`, a haunt or fire), `AvoidElectricFence` (an electric fence), `DoAction`'s timeout and
invalid action (doaction.lua 46-47, 53-54), the RunAway and Wander options lightcrabbrain does not pass, the
commonstates sink / void falling (needs `drownable`), the electrified attack (`stimuli: 'electric'`), hit-react
cooldowns, and the corpse states (`CanEntityBecomeCorpse` / `lightcrabcorpse`).

## trap

`prefabs/trap.lua:92` registers the carried and placed forms of one prefab. MasterSim sets
`SGtrap` at line 87. The SG has four states, no CommonStates builders, timeline, timeout or ActionHandler.
The player owns CHECKTRAP and BAIT. No brain or owned child is registered. The two skins set
the build and inventory image in `prefabskin.lua:106–128`. The skin names and shared bank are in the schema.
The bank has eight clips. All four clips played by the prefab/SG have a valid facing (mask 255).
`clipsNotInBank` and `dynamicClips` are empty.

```sh
pnpm extract:lua --prefab trap
pnpm extract:lua --prefab trap --unexecuted
pnpm extract:lua --prefab trap --scaffold fn
pnpm extract:lua --scaffold components/trap.lua
pnpm extract:lua --prefab trap --declarations
pnpm extract:lua --prefab trap --replay
for selector in '@3:31' idle.onenter '@18:40' full.onenter '@40:41' '@41:38' empty.onenter '@53:41' sprung.onenter '@68:38' sprung.onexit; do
  pnpm extract:lua --prefab trap --scaffold "stategraphs/SGtrap.lua#$selector"
done
pnpm extract:lua --prefab trap --check
```

The replay runs original Trap, Timer and FiniteUses. The scene fixtures provide target removal, validity,
a perishable animal with four seconds of life, and a SpawnPrefab boundary. Every PlayAnimation omits the
loop argument. The graph reenters full after `animover` to repeat both the animation and the rustle.
No PushAnimation is used.

| Scenario | Input and result |
| --- | --- |
| `client`, `master`, `master-used-up`, `master-quagmire` | Client plays idle before pristine. Master adds eight uses and two skins, then floating runs side and idle. Exhaustion removes the item from its owner before removal. Quagmire omits finiteuses and harvesting skips Use. |
| `awake-catch-and-harvest` | Drop, detect a rabbit at distance 1 with fixed RNG 0.5, enter sprung at tick 17. Complete the 21-frame trap_pre at tick 38, play close and call DoSpring, then full plays trap_loop and rustle. Another animation completion at 105 reenters full. Harvest uses one charge, returns a rabbit prefab reference and rearms with idle at 106. |
| `awake-safe-disarm` | The nearby entity can trigger but lacks a trappable component. It receives safelydisarmedtrap. Tick 38 closes into empty and CheckTrap reenters idle at 39. |
| `asleep-catch` | IsAwake returns false. DoSpring precedes the direct transition to full at tick 17. |
| `restore-full-then-empty` | Load legacy string loot with sprung=true, observe full at tick 1, loop at 68. Harvest followed by a separate empty save load produces idle at 69 and empty at 70. |
| `target-lost-before-close` | Remove rabbit after springtrap. DoSpring returns before consuming it. Tick 38 enters empty. |
| `last-use-still-delivers-loot` | One use remains. After catch, Harvest emits harvesttrap, calls Use(1), removes from owner, removes the trap, then calls SpawnPrefab for the cached rabbit. |
| `starvation-timer` | Trap closes at 38. Timer expiry at 158 calls OnTrappedStarve, spends one use, spawns spoiled_food and enters empty with the sprung tag retained. |

`--unexecuted` lists the durability branch at prefab lines 16–17 in the construction phase.
It runs in SG-driven harvest and starvation through `onharvested`, as shown by replay coverage. All 11
SG callbacks run. The fixed source has no brain/behaviour coverage. `declarations.functions` and
`--replay` hold each referenced callback's signature and ordered runtime calls, including DoSpring,
IsAwake results, durability use, and spawned handles. The replay fixture does not simulate actual
animal buffers or creature SGs, player action dispatch, boat/platform behavior, or Wortox soul delivery.
The additional component branches at `components/trap.lua:282–336,367–387,400–489` require
item/loot, bait and save-resolution capabilities in the TS port.

## Spider

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab spider --check
pnpm extract:lua --prefab spider
pnpm extract:lua --prefab spider --unexecuted
pnpm extract:lua --prefab spider --declarations
pnpm extract:lua --prefab spider --replay
for fn in create_spider create_common ShouldAcceptItem OnGetItemFromPlayer OnRefuseItem IsSpiderAlly FindTarget \
  NormalRetarget keeptargetfn BasicWakeCheck ShouldSleep ShouldWake DoReturn OnIsCaveDay OnEntitySleep SummonFriends \
  OnAttacked SetHappyFace OnStartLeashing OnStopLeashing OnTrapped OnEat OnDropped OnGoToSleep OnWakeUp \
  CalcSanityAura HalloweenMoonMutate OnPickup SoundPath OnChangedLeader SaveCorpseData GetOtherSpiders; do
  pnpm extract:lua --prefab spider --scaffold "$fn" --state-drafts
done
for selector in '@6:9' '@29:27' '@45:30' '@85:30' '@99:29' SoundPath State:death State:premoving State:moving \
  State:idle State:eat State:eat_loop State:taunt State:investigate State:attack State:hit_stunlock State:trapped; do
  pnpm extract:lua --prefab spider --scaffold "stategraphs/SGspider.lua#$selector" --state-drafts
done
for selector in GetTraderFn KeepTraderFn IsFoodValid EatFoodAction GoHomeAction InvestigateAction GetLeader \
  GetFaceTargetFn KeepFaceTargetFn SpiderBrain:OnStart SpiderBrain:OnInitializationComplete; do
  pnpm extract:lua --prefab spider --scaffold "brains/spiderbrain.lua#$selector" --state-drafts
done
pnpm extract:lua --prefab spider --check
```

`prefabs/spider.lua:1087` registers `spider` as `create_spider` → `create_common("spider", "spider_build")`. The
file's other prefabs (`spider_warrior`, `spider_hider`, `spider_spitter`, `spider_dropper`, `spider_moon`,
`spider_healer`, `spider_water`) share `create_common` only and are not applicable: their builds, tags, retarget
(`WarriorRetarget`, `WaterRetarget`), `MakeWeapon`, `DoSpikeAttack`, `DoHeal`, the acid-infused spitter, the water
spider, `LoadCorpseData` and their `SoundPath` branches; SGspider's `warrior_attack`, `spitter_attack`, `spike_attack`,
`heal`, `shield` / `shield_end` (UseShield's `entershield` / `exitshield`), `dropper_enter` and the `hit` the attacked
handler gives the warrior, spitter and moon spiders; spiderbrain's acid-infused spitter nodes and the hider's
UseShield. The spider has no skins (no `MakeSkinnable` or skin table), no child entity and no `OnSave` (its
components save themselves). `create_common` sets `SGspider` and `brains/spiderbrain.lua`; `declarations.functions`
gives every SG and brain callback's `scaffold` selector. `--declarations` lists 46 states (with `AddSleepStates`,
`AddFrozenStates`, `AddElectrocuteStates`, `AddHopStates`, `AddSinkAndWashAshoreStates`, `AddVoidFallStates`,
`AddCorpseStates`, `AddLunarPreRiftMutationStates` and `AddInitState` expanded), 15 events and the `EAT`, `GOHOME`
(to `eat`) and `INVESTIGATE` action handlers. `import-rocks.py --prefab spider` mirrors the spider bank's
`ds_spider_basic`, `ds_spider_boat_jump` and `ds_spider_parasite_death` and the `spider_build` build. The profile
loads `simutil` (`SpringCombatMod`, `GetClosestInstWithTag`, `FindPlayersInRangeSq`) and declares
`halloweenmoonmutable`, `acidinfusible`, `spawnfader` and the eater, locomotor, lootdropper, follower, inventory and
trader methods spider.lua calls through `componentMethods`.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | `MakeCharacterPhysics(inst, 10, .5)`; shadow 1.5 × .5; four-faced; bank `spider`, build `spider_build`, `idle` once; `cavedweller`, `monster`, `hostile`, `scarytoprey`, `canbetrapped`, `smallcreature`, `spider`, the drop-inventory tags, `eatsrawmeat`, `strongstomach`, `trader`, and `MakeFeedableSmallLivestockPristine`'s `show_spoilage` and `small_livestock`; pristine boundary. |
| `master` (42) | Cave night; the steps below | Walk 3, run 5, slow multiplier 1, no creep, `ignorecreep`, platform hopping; health 100, damage 20, period 3, `NormalRetarget` every 1 s; loot one of monstermeat 1 / silk .5 / spidergland .5 (haunted spidergland); medium burnable (flammability .33) and small propagator; medium freezable; sleeper (watchlight, resistance 2); eater (MEAT, horrible, strong stomach, raw meat); trader keeps the item; inventory item (no bounce, picked up only alive, sinks); sanity aura −`SANITYAURA_SMALL`; acid infusion (FX 1, `STRONGER`); perish 2400; haunt panic; moon mutation to `spider_moon`. `OnIsCaveDay(false)` wakes the sleeper. `attacked` → `SetTarget` and `ShareTarget(attacker, 30, same-leader test, 10)`; `ShouldSleep` false, `ShouldWake` true; a spiderwhisperer's food accepted; refused item → `taunt`; leashing overrides `face` with `spider_build`'s `happy_face` and clears it; `ontrapped` drops the inventory; `oneat` without a spidermutator does nothing; `ondropped` → `idle`; the aura for a player; `SummonFriends` finds no den within 12; food from a giver without a leader → `Eat`, forced `eat`; `HalloweenMoonMutate` without a leader; `SaveCorpseData` without leader or home; `OnChangedLeader` keeps the previous leader; `keeptargetfn` of a target without combat is false. |
| `master-caveday` (43) | Cave day, asleep | `OnIsCaveDay` runs `DoReturn` (no homeseeker); `ShouldSleep` true via `BasicWakeCheck`, `ShouldWake` false; `ondropped` → `sleep`; a refusal wakes it; no aura for a spiderwhisperer. |
| `master-dead` (44) / `master-held` (45) / `master-hat` (46) | A dead spider / a held one offered food it cannot eat / a head equippable | `ShouldAcceptItem` false (`DEAD`) / false (`SPIDERNOHAT`) / true; the hat is equipped and the `hat` layer shown. |
| `replay-wander` (60) | Unlit, no target or home | `idle` (no timeout at random .5) loops `idle`; Wander's `GoToPoint` at tick 77 → `premoving` (`WalkForward`, `walk_pre`, walk sound at frame 3) → `moving` (`RunForward`, `walk_loop` pushed, walk sound at 0, 3, 7, 12) → `moving`. |
| `replay-taunt` (61) | Random .2, graph alone | `idle` sets the 2.4 s timeout → `taunt` (scream) at 73 → `idle`. |
| `replay-cower` (62) | Light 2 at the spider | `IsLightGreaterThan(1)` true: `cower`, `cower_loop` looping. |
| `replay-mutate` (81) | `instanceField` `mutation_target = "spider_water"` (as spidermutator:Mutate writes it), event `mutate`, advance 18, `animover`, advance 10 | `mutate` at 1: `mutate_pre`, the eat sound named `eating`; frame 15 (tick 17) kills it for `webber2/common/mutate`; `animover` (19) spawns `spider_mutate_fx` and the 0.25 s task (27) drops the inventory, spawns `spider_water` at the spider, reads no leader, sends it to `mutate_pst` and removes the spider. The leader, giver and combat-target branches (SGspider.lua 628-635) are not recorded: the spawned spider is a stub with only `sg`. |
| `replay-attack` (63) | A player at .5 | Retarget at tick 15 (`IsSpiderAlly` false through `combat_replica.lua`, radius 4); ChaseAndAttack's battle cry → `taunt` at 32; `doattack` at 63 → `attack` (`atk`), Attack and attack_grunt at frame 10, `DoAttack` at 25 (tick 89), `idle` at 107. |
| `replay-chase` (64) | A player at 3.5 | `taunt`, then `GoToPoint` with run → `premoving` at 63. |
| `replay-giveup` (79) | The same, held | `giveuptarget` / `DropTarget` at 273 (`SpringCombatMod(SPIDER_AGGRESSIVE_MAX_CHASE_TIME)` 8 s after the chase started at 32); retarget again at 285. |
| `replay-attacked` (65) | `attacked` | `OnAttacked`'s `SetTarget` / `ShareTarget`; `hit_stunlock` (hit_response) → `idle`. |
| `replay-electric-attack` (66) | `attacked` with `stimuli: 'electric'` | `electrocute`, not `hit_stunlock` (an empty inventory insulates nothing). |
| `replay-death` (67) | `death` | Die sound, `death`, `DropDeathLoot`; `animover` with `AnimDone` → `corpse` at 28. |
| `replay-sleep` (68) | `gotosleep`, `onwakeup` | `sleep` (fallAsleep at 0) → `sleeping` (sleeping at 35) twice → `wake` (wakeUp at 0) → `idle`. |
| `replay-freeze` (69) | `freeze`, `onthaw`, `unfreeze` | `frozen` → `thaw` → `hit` → `idle`. |
| `replay-electrocute` (70) | `electrocute` | `shock_loop`, .8 s → `electrocute_pst` → `idle`. |
| `replay-trapped` (71) | `trapped` | `cower`, `cower_loop` looping, 1 s → `idle`. |
| `replay-eat` (72) | `goToState: 'eat'` forced | `eat` with the eating sound → `eat_loop` (1.5 s) → kill the sound, `idle` from `eat_pst` then `idle` looping. |
| `replay-eat-food` (80) | Monster meat at 1, alive 2 s | `EatFoodAction` → `EAT` → `eat`; the `animover` commits it at 13 (`oneat`) → `eat_loop`. |
| `replay-gohome` (73) | Cave day, a den home | `GOHOME` → `eat`; commit at 3 into the den's `childspawner:GoHome` → `eat_loop`. |
| `replay-investigate` (74) | An `investigate` location at 1 | `INVESTIGATE` → `investigate` (`taunt`); commit at 32 clears the location → `idle`. |
| `replay-follow` (75) / `replay-follow-near` (78) | A leader at 10 / 3, light 2 | `Follow` runs to it (`GoToPoint` with run → `premoving` → `moving`), no cower for a led spider / `Follow` fails and `HasLeader`'s `FaceEntity` faces it. |
| `replay-trade` (76) | A player at 2 trying to trade | `GetTraderFn`'s `FaceEntity` faces it. |
| `replay-haunt-panic` (77) | A ghost haunt | `PanicTrigger` → `RunInDirection` → `premoving`. |

`spider.schema.ts` supplies the animation and build archives, bank, build, initial clip, four facings, the clip table
and clip seconds, tags, physics, shadow, locomotor, stategraph, brain, components, health, combat (damage, period, hit
symbol, the default range 3, retarget period, distances and tags, share range and count, summon radius), loot,
burnable with its propagator preset, freezable, sleeper, eater, trader, inventory item, sanity aura, acid infusion,
perish time, hauntable, mutations, scrapbook deps, sounds, the brain constants, the idle / eat_loop / trapped
timeouts, the cower light level and the premoving, moving and attack timeline frames. `clipsNotInBank` lists the
other spiders' clips (`warrior_atk`, `spit`, `heal`, `hide`, `hide_loop`, `hit_shield`, `unhide`) and the ones
`spidercorpse` plays with its own build (`corpse_hit`, `mutated_spider_reviving`, `mutated_spider_spawn`;
`corpses_defs.lua:390`). `dynamicClips` are idle's `start_anim` (`walk_pst` from `locomote`, `eat_pst` from
`eat_loop`), the sink / void-fall clip tables and the corpse start clip. Every clip the spider's states play has its
facings.

Coverage. Prefab (construction phase; `IsSpiderAlly`, `FindTarget` and `NormalRetarget` run in the replays):
`OnGetItemFromPlayer`'s befriending (132-178) and `GetOtherSpiders` need a giver with a `leader` component and
nearby spiders with health, follower, combat and sleeper; the held-owner branch (125-126) and an equipped hat to drop
(183-184) are not recorded. `DoReturn` with a home (266-270), `OnPickup`'s homeseeker (512-514) and
`SaveCorpseData`'s leader and home (556-566) need a homeseeker or a corpse with `entitytracker`. `SummonFriends`
with a den (297-298) needs a den whose combat has `onhitfn`. `OnAttacked`'s `no_targeting` (307-308, set by the
spider whistle) and the shadowthrall parasite host (`IsHost`, 314-315) are not recorded; the share test (317-328)
runs in other spiders, which the replays do not have. `OnStartLeashing`'s recipe (344-348), `OnEat`'s spidermutator
(367-368) and `HalloweenMoonMutate`'s leader (405-406) need those items or a led spider. SGspider: `mutate` /
`mutate_pst` (a spidermutator), `parasite_revive` (shadowparasitemanager), and `born` (no `GoToState("born")` in the
scripts) are not recorded; `death`'s parasite branch (142-143) and the attacked handler's electrocute-state check
(35-38) need those states. spiderbrain: the defensive follow (175, `inst.defensive`), and `GoHomeAction`'s burning,
frozen or dead home (59-62). commonstates.lua: the boat hop, sink / washed ashore and void fall states, corpse
replacement (`TryReplaceWithCorpsePrefab` reads `TheWorld.components` and the lunar mutation luck roll), the corpse
and pre-rift mutation states (spidercorpse's) are not modeled by the replays.

## Spider warrior

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab spider_warrior --check
pnpm extract:lua --prefab spider_warrior
pnpm extract:lua --prefab spider_warrior --unexecuted
pnpm extract:lua --prefab spider_warrior --declarations
pnpm extract:lua --prefab spider_warrior --replay
for fn in create_warrior WarriorRetarget OnStartLeashing SoundPath; do
  pnpm extract:lua --prefab spider_warrior --scaffold "$fn" --state-drafts
done
for selector in '@29:27' '@45:30' State:warrior_attack State:hit; do
  pnpm extract:lua --prefab spider_warrior --scaffold "stategraphs/SGspider.lua#$selector" --state-drafts
done
pnpm extract:lua --prefab spider_warrior --check
```

`prefabs/spider.lua:1088` registers `spider_warrior` as `create_warrior` →
`create_common("spider", "spider_warrior_build", "spider_warrior")`. `create_common`, the shared callbacks, SGspider's
shared states and spiderbrain are the spider's ([Spider](#spider)); both profiles build their scenarios from
`tools/profile/spider-profile.mjs`. This profile records what `create_warrior` and the `spider_warrior` tag change:

- Stats written over create_common's: health 400, damage 20, attack period `4 + math.random() * 2` per spawn,
  `SetRange(6, 3)`, `SetRetargetFunction(2, WarriorRetarget)` (`FindTarget` within `SPIDER_WARRIOR_TARGET_DIST` 10),
  walk 4, run 5, aura `-SANITYAURA_MED`, `lunar_mutation_chance` .5, the `spider_moon` Halloween mutation, and
  `recipe = "mutator_warrior"`.
- SGspider: `doattack` leaps into `warrior_attack` when the target is beyond `SPIDER_WARRIOR_MELEE_RANGE` 3 and
  attacks (`attack`) inside it; `attacked` plays `hit` (not `hit_stunlock`) unless the state is tagged `attack` or
  `moving`; `SoundPath` takes `dontstarve/creatures/spiderwarrior/`.

`import-rocks.py --prefab spider_warrior` mirrors `warrior_assets`: `ds_spider_basic`, `ds_spider_warrior` (the
`warrior_atk` leap), `spider_warrior_build` and `ds_spider_parasite_death`. `warrior_assets` lists no boat hop
archive, so `clipsNotInBank` holds `AddHopStates`' `boat_jump_pre`, `boat_jump` and `boat_jump_pst` (in the plain
spider's `ds_spider_boat_jump`, which the game has loaded for `spider`), besides the other spiders' and spidercorpse's
clips. `dynamicClips` are the spider's.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | Bank `spider`, build `spider_warrior_build`, `idle`, four-faced; the spider's tags plus `spider_warrior`. |
| `master` (42) | Cave night, no leader | The warrior stats above (the last `SetMaxHealth`, `SetDefaultDamage`, `SetAttackPeriod`, `SetRange`, `SetRetargetFunction` and writes win); `attacked` → `SetTarget`, `ShareTarget(attacker, 30, …, 10)`; aura −`SANITYAURA_MED` for a player, 0 for a spiderwhisperer; `SummonFriends` finds no den; `HalloweenMoonMutate` without a leader. |
| `replay-wander` (60) | As the spider's | `idle` → `premoving` → `moving` → `moving`; every walk sound is `spiderwarrior/walk_spider`. |
| `replay-leap` (61) | A player at 5 | `WarriorRetarget` at tick 30, battle-cry `taunt` at 32; combat.lua starts the cooldown at time 0 (`laststartattacktime = 0`), so with the recorded period 5.5 s `TryAttack` first succeeds at 78 → `warrior_attack` at 79: `EnableGroundSpeedMultiplier(false)`, `StartAttack`, `warrior_atk`; attack_grunt and Jump at 80, `SetMotorVelOverride(20, 0, 0)` at frame 8 (tick 87), Attack at 88, `DoAttack` at 98, `ClearMotorVelOverride` and `Stop` at 100; the `animover` at 102 → `taunt` at 103 (onexit restores the ground speed multiplier and clears the override). |
| `replay-melee` (62) | A player at 2 | After the cooldown, `attack` (`atk`) at 73 with `StartAttack`, `DoAttack` at 99, `idle` at 107, as the spider's. |
| `replay-attacked` (63) | `attacked` while idle | `hit` at 2 → `idle` at 18. |
| `replay-attacked-attacking` (64) | `attacked` in `attack` | Stays in `attack` (`SetTarget` and `ShareTarget` still run). |
| `replay-death` (65) | `death` | `spiderwarrior/die`, `death` → `corpse` at 28; stops there, as the spider's. |
| `replay-leash` (66) | `startleashing` under a leader whose builder can learn `mutator_warrior` | `OverrideSymbol("face", "spider_warrior_build", "happy_face")`, `canbepickedup` true, the leader's `UnlockRecipe("mutator_warrior")`. |

`spider_warrior.schema.ts` supplies the archives, bank, build, clip catalog and seconds, tags, the warrior's
locomotor speeds, components, health, combat (damage, attack period base and random, attack, hit and melee
range, retarget period and distance, the `ShouldWake` radius `SPIDER_WARRIOR_WAKE_RADIUS` 6), aura, Halloween mutation, lunar mutation chance, recipe, sound path, the
`warrior_attack` and `attack` timeline frames and the leap speed 20.

Coverage. The warrior's own branches all run: `create_warrior`, `WarriorRetarget`, `OnStartLeashing`'s recipe
(344-348, the known-recipe and cannot-learn cases skip `UnlockRecipe`), `SoundPath`'s warrior branch, the `doattack`
warrior branch both ways and the `attacked` warrior branch both ways. `--unexecuted` lists the shared callbacks as not
run in this profile's construction phase; the spider profile runs them. Not applicable: the spitter, moon and
healer branches of `doattack` (SGspider 56-78), `hit_stunlock` (the plain spider's), and the other variants' functions
listed under [Spider](#spider). The leap's motor velocity is recorded, not simulated: the replay positions stay fixed.

## Spider dropper

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab spider_dropper --check
pnpm extract:lua --prefab spider_dropper
pnpm extract:lua --prefab spider_dropper --unexecuted
pnpm extract:lua --prefab spider_dropper --declarations
pnpm extract:lua --prefab spider_dropper --replay
for fn in create_dropper WarriorRetarget SoundPath ShouldWake OnStartLeashing SetHappyFace; do
  pnpm extract:lua --prefab spider_dropper --scaffold "$fn" --state-drafts
done
for selector in State:dropper_enter "@29:27" "@45:30" State:warrior_attack State:hit State:taunt; do
  pnpm extract:lua --prefab spider_dropper --scaffold "stategraphs/SGspider.lua#$selector" --state-drafts
done
pnpm extract:lua --prefab spider_dropper --check
```

`prefabs/spider.lua:1091` registers `spider_dropper` as `create_dropper` (878-906) →
`create_common("spider", "spider_white", "spider_warrior")`. Its tag is `spider_warrior`, not a dropper tag, so every
branch keyed on it (SGspider `attacked` and `doattack`, `SoundPath`, `ShouldWake`, `SummonFriends`) is the warrior's
([Spider warrior](#spider-warrior)); `create_common`, the shared callbacks and spiderbrain are the spider's
([Spider](#spider)). What the dropper changes:

- `create_dropper` writes the warrior's values: `SPIDER_WARRIOR_HEALTH` 400, damage 20, attack period
  `4 + math.random() * 2`, `SetRange(6, 3)`, `SetRetargetFunction(2, WarriorRetarget)`, walk 4, run 5,
  `-SANITYAURA_MED`, `lunar_mutation_chance` .5 and the `spider_moon` Halloween mutation. Only the build
  (`spider_white`) and `recipe = "mutator_dropper"` differ, which `OnStartLeashing` shows as the `spider_white`
  happy face and unlocks for a leader.
- `dropperassets` are the warrior's archives with `spider_white` for `spider_warrior_build`: `ds_spider_basic`,
  `ds_spider_warrior` (the `warrior_atk` leap), `spider_white` and `ds_spider_parasite_death`.
- SGspider `dropper_enter` (559-573, tags `busy`): `Physics:Stop`, `PlayAnimation("enter")` (79 frames, one facing, in
  `ds_spider_basic`), `PlaySound("dontstarve/creatures/spider/descend")` (not through `SoundPath`), and `taunt` on
  `animqueueover`. Nothing in spider.lua enters it: `dropperweb.lua` (19, 78), `oceanvine_cocoon.lua` (42, 98, 171,
  281) and `scenarios/chest_openfunctions.lua:78` call `sg:GoToState("dropper_enter")` on spiders they spawn, so the
  replays enter it with a `goToState` step. Those spawners are other prefabs and are not recorded here.

`clipsNotInBank` and `dynamicClips` are the warrior's (`enter` is in `ds_spider_basic`); every clip the dropper's
states play has its facings. No shared recorder change was needed.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | Bank `spider`, build `spider_white`, `idle`, four-faced; the spider's tags plus `spider_warrior`. |
| `master` (42) | Cave night, no leader | The warrior stats above; `recipe` `mutator_dropper`; aura −`SANITYAURA_MED` for a player, 0 for a spiderwhisperer; `SummonFriends` with the warrior radius. |
| `replay-wander` (60) | As the spider's | `idle` → `premoving` (78) → `moving` (84) → `moving` (101); every walk sound is `spiderwarrior/walk_spider`. |
| `replay-leap` (61) | A player at 5 | Battle-cry `taunt` at 32, after the cooldown `warrior_attack` at 79: `SetMotorVelOverride(20, 0, 0)` at 87, `DoAttack(player)` at 98, `ClearMotorVelOverride` at 100 and on exit at 103 → `taunt`, as the warrior's. |
| `replay-melee` (62) | A player at 2 | After the cooldown `attack` at 73, `DoAttack` at 99, `idle` at 107. |
| `replay-attacked` (63) | `attacked` while idle | `hit` at 2 → `idle` at 18. |
| `replay-attacked-attacking` (64) | `attacked` in `attack` | Stays in `attack`. |
| `replay-death` (65) | `death` | `spiderwarrior/die`, `death` at 1 → `corpse` at 28. |
| `replay-leash` (66) | `startleashing` under a leader whose builder can learn `mutator_dropper` | `OverrideSymbol("face", "spider_white", "happy_face")` and the leader's `UnlockRecipe("mutator_dropper")` at 1. |
| `replay-enter` (67) | `goToState("dropper_enter")`; `animqueueover` at 79, `animover` at 110 | `dropper_enter` at 0 (`Physics:Stop`, `enter`, `spider/descend`), `taunt` at 80 (`spiderwarrior/scream`), `idle` at 111. |
| `replay-enter-attacked` (68) | `attacked` 10 ticks into `dropper_enter` | `hit` at 11: the warrior `attacked` handler checks only the `attack` and `moving` tags, so `busy` does not keep the dropper in `dropper_enter`. |

Not recorded: the dropperweb, oceanvine cocoon and chest scenario spawners (other prefabs), and the warrior paths the
[Spider warrior](#spider-warrior) section already lists as unrecorded.

## Spider spitter

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab spider_spitter --check
python3 packages/prefab/scripts/import-rocks.py --prefab spider_web_spit --check
pnpm extract:lua --prefab spider_spitter
pnpm extract:lua --prefab spider_spitter --unexecuted
pnpm extract:lua --prefab spider_spitter --declarations
pnpm extract:lua --prefab spider_spitter --replay
for fn in create_spitter MakeWeapon Spitter_OnAcidInfuse Spitter_OnAcidUninfuse WarriorRetarget SoundPath; do
  pnpm extract:lua --prefab spider_spitter --scaffold "$fn" --state-drafts
done
for selector in State:spitter_attack "@29:27" "@45:30" State:attack State:hit State:taunt; do
  pnpm extract:lua --prefab spider_spitter --scaffold "stategraphs/SGspider.lua#$selector" --state-drafts
done
for fn in Is_AcidInfusedSpitter AcidInfusedSpitter_GetFaceTargetFn AcidInfusedSpitter_KeepFaceTargetFn \
  AcidInfusedSpitter_ShouldRunAway; do
  pnpm extract:lua --prefab spider_spitter --scaffold "brains/spiderbrain.lua#$fn" --state-drafts
done
# The projectile MakeWeapon names; no profile records it.
pnpm extract:lua --scaffold prefabs/spider_web_spit.lua --state-drafts
pnpm extract:lua --prefab spider_spitter --check
```

`prefabs/spider.lua:1090` registers `spider_spitter` as `create_spitter` (842-876) →
`create_common("spider_spitter", "DS_spider2_caves", "spider_spitter")`. Its own bank, `spider_spitter`, is in
`ds_spider2_caves` (31 clips with `spit`, `enter_loop`, `land` and `corpse_hit`; no `enter`, `heal` or
`warrior_atk`) and `ds_spider2_caves_boat_jump`; `ds_spider_basic` and `ds_spider_parasite_death` in `spitterassets`
hold only the `spider` bank, so the clip catalog reads the `spider_spitter` bank (`spiderClips(archives, bank)`), and
`parasite_death_pst` is in `clipsNotInBank`. `create_common`, the shared callbacks and spiderbrain are the spider's
([Spider](#spider)); `WarriorRetarget` is the warrior's ([Spider warrior](#spider-warrior)). What the spitter adds:

- Stats: `SPIDER_SPITTER_HEALTH` 350, melee damage 20, attack period `5 + math.random() * 2`, `SetRange(5, 3)`,
  `SetRetargetFunction(2, WarriorRetarget)` (`SPIDER_WARRIOR_TARGET_DIST` 10), walk 4, run 5, `-SANITYAURA_MED`,
  `lunar_mutation_chance` .5, the `spider_moon` Halloween mutation, `recipe = "mutator_spitter"`.
- `MakeWeapon` (411-433): a `CreateEntity()` weapon (transform, inventory physics) with `weapon` (`SetDamage(20)`,
  `SetRange(5, 9)`, `SetProjectile("spider_web_spit")`), `inventoryitem` (`SetOnDroppedFn(inst.Remove)`),
  `persists = false`, `projectiledelay = 2.5 * FRAMES`, `equippable` and `nosteal`; the spitter equips it, stores it as
  `inst.weapon` and unequips it, so it waits in the inventory until `spitter_attack` equips it.
- `Spitter_OnAcidInfuse` / `Spitter_OnAcidUninfuse` (518-532), set on `acidinfusible`: the weapon's projectile becomes
  `spider_web_spit_acidinfused` and back. The `inst.weapon == nil` returns (519, 527) cannot run for the spitter,
  which makes its weapon first.
- `SoundPath` uses `dontstarve/creatures/cavespider/`.
- SGspider `spitter_attack` (373-427, tags `attack`, `busy`, `spitting`): equips the weapon, `locomotor:Stop`, `spit`,
  and `ForceFacePoint` at the target, whose position `onupdate` follows each tick until it is invalid, then keeps the
  last; frame 7 `spit_web`; frame 21 `DoAttack(target)` and `spit_voice` while the target is kept; `onexit` unequips
  hands; `animover` → `taunt`. `doattack` enters it when the target is beyond `SPIDER_SPITTER_MELEE_RANGE` 2,
  otherwise `attack`. Unlike `attack` (316) it never calls `combat:StartAttack`, so spitting starts no cooldown.
- spiderbrain's acid-infused spitter nodes (`IsInfused` true): `RunAway` (`AcidInfusedSpitter_ShouldRunAway`,
  `SPITTER_SEE_DIST` 4.5, `SPITTER_SAFE_DIST` 5) runs from the target unless it is in melee range off cooldown, and
  `FaceEntity` (`GetFaceTargetFn`, `KeepFaceTargetFn`) faces it during the cooldown.

The projectile `spider_web_spit.lua` is another prefab file with no profile; its scaffold above is generated straight
from the file, and `import-rocks.py --prefab spider_web_spit` mirrors its `spider_spit` archive.

Recorder additions, appended to existing lines: `inventory:Unequip` returns and clears the slot; `acidinfusible`
setters keep their callbacks for `run` steps; replay entities record `ForceFacePoint`; a `goToState` step's
`dataTarget` passes a replay entity as the state's data. `spiderScenarios` takes the bank and component methods, and
its replay helper takes further `queries`.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | Bank `spider_spitter`, build `DS_spider2_caves`, `idle`, four-faced; the spider's tags plus `spider_spitter`. |
| `master` (42) | Cave night, no leader | The stats above; the weapon's `SetDamage(20)`, `SetRange(5, 9)`, `SetProjectile("spider_web_spit")`, `projectiledelay` 1/12, `Equip` then `Unequip("hands")`; running the infuse and uninfuse callbacks sets `spider_web_spit_acidinfused`, then `spider_web_spit`; aura −`SANITYAURA_MED` for a player, 0 for a spiderwhisperer. |
| `replay-wander` (60) | As the spider's | `idle` → `premoving` (78) → `moving` (84) → `moving` (101); every walk sound is `cavespider/walk_spider`. |
| `replay-spit` (61) | A player at 4 | `SetTarget` at 30, battle-cry `taunt` at 32; after the cooldown combat.lua starts at time 0, `spitter_attack` at 107 (`Equip`, `ForceFacePoint` each tick), `spit_web` at 114, `DoAttack(player)` and `spit_voice` at 128, `taunt` at 133 with `Unequip("hands")`; no `StartAttack`. |
| `replay-melee` (62) | A player at 1.5 | After the cooldown `attack` at 101 with `StartAttack`, `DoAttack` at 126, `idle` at 138. |
| `replay-attacked` (63) | `attacked` while idle | `hit` at 2 → `idle` at 18. |
| `replay-attacked-spitting` (64) | `attacked` in `spitter_attack` | Stays in `spitter_attack`. |
| `replay-spit-target-lost` (69) | `spitter_attack` on a player who moves to (3, 0, 2) at 5 and is removed at 10 | `ForceFacePoint` follows to (3, 0, 2) and keeps it; frame 21 throws nothing; `taunt` at 36 with `Unequip`. |
| `replay-death` (65) | `death` | `cavespider/die`, `death` at 1 → `corpse` at 28. |
| `replay-leash` (66) | `startleashing` under a leader that can learn `mutator_spitter` | `OverrideSymbol("face", "DS_spider2_caves", "happy_face")` and `UnlockRecipe("mutator_spitter")` at 1. |
| `replay-acid-runaway` (67) | Infused; a player at 4 | `SetTarget` at 30; `RunAway` runs from the player from 32 (`premoving` 33, `moving` 63); no spit. |
| `replay-acid-face` (68) | Infused; target a player at 6, then move it to 1.5 at 101 | In the cooldown combat.lua starts at time 0, `FaceEntity` faces the player from 1 and fails at 93 when it ends; `ChaseAndAttack` battle-cries (`taunt` at 94); with the player at 1.5 `attack` at 104 with `StartAttack`, `DoAttack` at 130; in that cooldown `RunAway` runs from 125 (`premoving` at 141). |

Not recorded: the acid-infused projectile's flight (the replay's `combat:DoAttack` stand-in throws nothing), the
weapon's `SetOnDroppedFn(inst.Remove)` (nothing drops it), `GetOtherSpiders`'s ghost skip, and the warrior paths the
[Spider warrior](#spider-warrior) section already lists as unrecorded.

## Spider hider

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab spider_hider --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab spider_spitter --check
for option in "" --unexecuted --declarations --replay --check; do
  pnpm extract:lua --prefab spider_hider $option
done
for fn in create_hider WarriorRetarget SoundPath; do
  pnpm extract:lua --prefab spider_hider --scaffold "$fn" --state-drafts
done
for selector in State:shield State:shield_end State:hit_stunlock "@29:27" "@111:33" "@112:32"; do
  pnpm extract:lua --prefab spider_hider --scaffold "stategraphs/SGspider.lua#$selector" --state-drafts
done
for method in OnStop TimeToEmerge ShouldShield OnAttacked Visit; do
  pnpm extract:lua --prefab spider_hider --scaffold "behaviours/useshield.lua#UseShield:$method" --state-drafts
done
pnpm extract:lua --prefab spider_hider --scaffold "brains/spiderbrain.lua#SpiderBrain:OnStart" --state-drafts
pnpm extract:lua --scaffold "components/health.lua#Health:SetAbsorptionAmount" --state-drafts
```

`prefabs/spider.lua:1089` registers `spider_hider` as `create_hider` (813-840) → `create_common("spider_hider",
"DS_spider_caves", "spider_hider")`. Its bank and build are both in `ds_spider_caves.zip`; `ds_spider_basic` and
`ds_spider_parasite_death` hold only the `spider` bank. `create_common`, the shared callbacks and spiderbrain are the
spider's ([Spider](#spider)); `WarriorRetarget` is the warrior's ([Spider warrior](#spider-warrior)). It has no creature
skin. What the hider adds:

- Stats: `SPIDER_HIDER_HEALTH` 225, damage 20, attack period 3, `SetRetargetFunction(1, WarriorRetarget)`, walk 3, run
  5, `-SANITYAURA_MED`, `lunar_mutation_chance` .5, the `spider_moon` Halloween mutation, `recipe = "mutator_hider"`.
- `SoundPath` uses `dontstarve/creatures/cavespider/`; `attacked` enters `hit_stunlock`, but not in the shield.
- spiderbrain's `IsHider` node: `UseShield(inst, 50, 3, false, true)`. More than 50 damage since the last shield pushes
  `entershield`; an attack in `shield` plays `hit_shield` and restarts the 3 seconds; then `exitshield`.
- SGspider `shield` (528-543): `SetAbsorptionAmount(.75)`, `hide`, `hide_loop`; its `onexit` sets 0. `shield_end`
  (545-557): `unhide`, `animqueueover` → `idle`. It keeps the `shield` tag, so the brain's next visit enters `shield`
  and `shield_end` once more in the same tick.
- spiderbrain's `PanicWhenScared` and `PanicTrigger` come before the node: a scared or burning hider runs rather than
  hides, and one that burns while hidden stays hidden until the fire is out.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction, `attacked`, the aura, the moon mutation | Bank `spider_hider`, build `DS_spider_caves`, the stats above; aura 0 for a spiderwhisperer. |
| `replay-wander` (60) | As the spider's | `premoving` 78 → `moving` 84 → `moving` 101 with `cavespider/walk_spider`. |
| `replay-melee` (61) | A player at 1.5 | `taunt` 32 → `idle` 63 → `attack` 64 → `idle` 138. |
| `replay-attacked` (62) | `attacked` while idle | `hit_stunlock` 2 → `idle` 18. |
| `replay-shield` (63) | 60 damage, 20 more in the shield | `hit_stunlock` 2 → `shield` 33 (.75); `hit_shield` 61; `shield_end` 153, `shield` and `shield_end` again 154, `idle` 182. |
| `replay-shield-accumulate` (64) | 30 damage twice | No shield after the first; `shield` 64 after the second. |
| `replay-scared` (65) | `epicscare` for 4 s | `premoving` 33, `idle` 138: it runs. |
| `replay-shield-fire` (66) | Burning from 41 to 141 in the shield | Stays in `shield`; out at 148 through `shield_end`, `idle` 167. |
| `replay-shield-electrocute` (67) | `electrocute` in the shield | `electrocute` 42, absorption 0. |
| `replay-death` (68) / `replay-leash` (69) | `death` / `startleashing` | `cavespider/die`, `corpse` 28 / the `DS_spider_caves` happy face and `UnlockRecipe("mutator_hider")`. |

`--unexecuted` lists 64 regions of `spider.lua` (construction only), 91 of `SGspider`, 12 of `spiderbrain` and 9 of
`useshield`. Not run in `useshield`: `OnStop`, a visit when dead, the branches of its `data` options, which spiderbrain does not pass, the
hostile projectile (`AVOID_PROJECTILE_ATTACKS` is false) and an attack while frozen. No recorder change was needed.

## Rocky

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab rocky --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab rocky --check
for option in "" --unexecuted --declarations --replay --check; do
  pnpm extract:lua --prefab rocky $option
done
for fn in fn ShouldSleep ShouldWake IsHost OnAttacked grow on_size_update applyscale OnGrowthStateDirty \
  ShouldAcceptItem OnGetItemFromPlayer OnRefuseItem onsave onload CustomOnHaunt; do
  pnpm extract:lua --prefab rocky --scaffold "$fn" --state-drafts
done
for selector in GetScalePercent PlayLobSound State:idle_tendril State:eat State:taunt State:rocklick \
  State:shield_start State:shield State:shield_end State:attack State:hit State:death; do
  pnpm extract:lua --prefab rocky --scaffold "stategraphs/SGrocky.lua#$selector" --state-drafts
done
pnpm extract:lua --scaffold brains/rockybrain.lua --state-drafts
pnpm extract:lua --scaffold components/scaler.lua --state-drafts
pnpm extract:lua --scaffold "components/follower.lua#Follower:AddLoyaltyTime" --state-drafts
pnpm extract:lua --scaffold prefabs/rockyherd.lua --state-drafts
```

`prefabs/rocky.lua` registers one prefab, with `SGrocky` and `brains/rockybrain.lua`, no child entity and no creature
skin. Its size is `scaler.lua`'s: `applyscale` sets the damage (75 × scale), the walk speed (2 / scale) and the health
(3000 × scale, the same percentage). `on_size_update` runs every 60 to 70 seconds and grows it, or shrinks it in acid
rain. `UseShield(200, 5, true, true)` comes before the panic, so a scared rocky hides.

The recorder's scenarios take two more options. `doer.leader` gives the `doer` stand-in a `leader` component that
records `AddFollower`; `itemsHeld` makes an `item:` stand-in's `inventoryitem:GetGrandOwner()` the entity.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction, save and load, `attacked`, a haunt that takes and one that fails, one size update | The stats above; the haunt grows it by 500 seconds with `hauntvalue` 5; `OnLoad` sets colour 2. |
| `colour-a` (4), `colour-b` (5) | Construction | Colours 1 and 3 of 3. |
| `acid-min` (43), `acid-shrink` (44), `grown` (45) | A size update in acid rain at .75, at 1.2, and in the dry at 1.2 | The task ends; it shrinks; the task ends. |
| `sleeping` (46) | A refusal, the sleep and wake tests after 961 and 241 seconds | `WakeUp`; both tests true. |
| `befriend` (47), `befriend-polite` (48), `forgive` (49) | A rock from a player, a polite one, and the one it fights | `AddFollower` and 180 s, 240 s, `SetTarget(nil)` only. |
| `replay-wander` (60) | A herd at the origin | `idle` 61, `walk_start` 78, `walk` 82 and 128. |
| `replay-melee` (61) | A player at 2 | `hit` 2, `attack` 10, `DoAttack` 31, `idle` 58, `attack` 101, `DoAttack` 122. |
| `replay-attacked` (62) | `attacked` while idle | `hit` 2, `idle` 16. |
| `replay-shield` (63) | 201 damage, 20 more in the shell | `shield_start` 10, `shield` 35 (.95), `hit_shield` 74, `shield` again 126 and 217, `shield_end` 226, `idle` 263. |
| `replay-projectile` (64) | `hostileprojectile` | `shield_start` 10, `shield` 35. |
| `replay-scared` (65) | `epicscare` for 6 s with a leader | `shield_start` 10, `shield` 35, `SetLeader(nil)` 100, `shield` 126. |
| `replay-pickup` (66), `replay-pickup-gone` (67) | A rock at 1; removed on the way | `rocklick` 1, PICKUP at 27: done; failed. |
| `replay-eat` (71) | An EAT action | `eat` 1, committed 10, `idle` 58. |
| `replay-follow` (68), `replay-face` (69) | A leader at 12; a player at 3 | `walk_start` 2, `walk` 7; stays `idle` and faces the player. |
| `replay-sleep` (70), `replay-walk-stop` (74) | `gotosleep` and a wake; a walk that stops | `sleep` 2, `sleeping` 21, `wake` 73, `idle` 116; `walk_stop` 17. |
| `replay-states` (72), `replay-death` (73) | `taunt`, `eat`, `idle_tendril`; `death` | Each back to `idle`; `death` 2, `corpse` 43. |

`clipsNotInBank` holds `hide_hit`, which `hit` (SGrocky 263) would play for a "hiding" tag nothing adds. `dynamicClips`
are `idle_tendril`'s `playanim` and the two of `AddFrozenStates` and the walk.

Not run (`--unexecuted`): the parasite-hosted branches (34-36, 41-42, 299-306 of `SGrocky`), the target-sharing test,
`FindItem`'s test of a merged stack (117-121), a wake after a gift (139-140), the brain's meal of a held rock (47-52,
which `tests/integration/rocky.test.ts` covers) and its `OnStop`, and `useshield`'s `OnStop`, fire, freezing and `data`
options. `AddSleepStates` never reads SGrocky's `endtimeline`, so the foley of line 351 never plays. `frozen` and `thaw`
cannot be reached: the rocky has no `freezable`. `rockyherd` has no profile; its scaffold comes straight from the file.

## Snurtle

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab snurtle --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab snurtle --check
for option in "" --unexecuted --declarations --replay --check; do
  pnpm extract:lua --prefab snurtle $option
done
for fn in commonfn makesnurtle snurtle_common_postinit KeepTarget IsSlurtle Snurtle_OnAttacked OnIgniteFn \
  OnExtinguishFn OnExplodeFn OnEatElement OnNotChanceLoot OnInit CustomOnHaunt; do
  pnpm extract:lua --prefab snurtle --scaffold "$fn" --state-drafts
done
for selector in hitanim State:idle State:taunt State:action State:shield State:shield_end State:eat_pre \
  State:eat_loop State:steal; do
  pnpm extract:lua --prefab snurtle --scaffold "stategraphs/SGslurtle.lua#$selector" --state-drafts
done
pnpm extract:lua --scaffold brains/slurtlesnailbrain.lua --state-drafts
pnpm extract:lua --scaffold "components/thief.lua#Thief:StealItem" --state-drafts
pnpm extract:lua --scaffold "components/lootdropper.lua#LootDropper:AddIfNotChanceLoot" --state-drafts
```

`prefabs/slurtle.lua` registers `slurtle` and `snurtle` (`makesnurtle`, 232-259) over `commonfn`, both on `SGslurtle`.
The snurtle overrides the `shell` symbol with `slurtle_snaily`'s, runs `brains/slurtlesnailbrain.lua`, has 200 health and
no attack of its own, and has no creature skin. `makeslurtle`, `Slurtle_OnAttacked` and `brains/slurtlebrain.lua` are the
[slurtle](#slurtle)'s: not applicable. `slurtle-profile.mjs` holds what both profiles share. `UseShield(10, 2, true, true)` comes before the panic.

The recorder's scenarios take five more options. `itemHunger` is an `item:` stand-in's `edible.hungervalue`, and
`spawnComponents` names the components a spawned stand-in has (`stackable` records `SetStackSize`). A replay target takes
`debuffs` (what its `HasDebuff` answers), `holds` (ids of earlier entities in its `inventory`, or `container` with
`container: true`), and `pickableItem` together with `food`.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction, `OnInit`, `attacked`, `ifnotchanceloot`, two 7-hunger meals, a haunt, the fire callbacks, the explosion | Home remembered; `ShareTarget` 40 and 5; one slime a meal; `TrySpawn`; `rattle` starts and stops; `explode_small_slurtle`. |
| `small-meal` (43), `big-meal` (44) | A meal of 1 and of 12 hunger | Nothing; a stack of 2 `slurtleslime`. |
| `replay-wander` (60) | Alone at home | `idle` 60, `walk_start` 78, `walk` 90 and 112. |
| `replay-flee` (61) | A character at 5, gone later | `walk_start` 2, `walk` 5 and 27, `walk_stop` 41. |
| `replay-salve` (62) | The same with `healingsalve_acidbuff` | Stays `idle`. |
| `replay-attacked` (63) | 5 damage | `hit` 2 (`hit_out`), `idle` 14. |
| `replay-shield` (64) | 11 damage, 5 more in the shell | `hit` 2, `shield` 10 (.95), `hit_shield` 41, `shield_end` 103 (0), `idle` 122. |
| `replay-projectile` (65), `replay-scared` (66) | `hostileprojectile`; `epicscare` for 3 s | `shield` 10. |
| `replay-pickup` (67) | A rock at 1 | `eat_pre` 1, PICKUP at 13: done, `idle` 19. |
| `replay-eat` (68), `replay-eat-hit` (69) | An EAT action; hit during it | `eat_loop` 1, EAT at 107: done, `eat_pst`; `DropItem` and `idle` 22. |
| `replay-steal-chest` (70), `replay-steal-player` (71) | A rock in a chest; in someone's slots | `steal` 1, STEAL at 13: `DropItem`; `DoAttack`, then `DropItem(rock, false)`. |
| `replay-steal-gone` (72) | The rock carried 6 away | STEAL at 13: fails. |
| `replay-home` (73), `replay-home-burning` (74) | A mound, 70 s after the last meal; burning | `action`, GOHOME done; none. |
| `replay-freeze` (75), `replay-electrocute` (76) | `freeze`, `onthaw`, `unfreeze`; `electrocute` | `frozen` 2, `thaw` 12, `hit` 22, `idle` 34; `electrocute` 2, `electrocute_pst` 27, `idle` 62. |
| `replay-states` (77), `replay-death` (78) | `taunt`, `doattack`; `death` | `idle` 49, `attack` 50, `DoAttack` 61, `idle` 75; `death` 2 and no `corpse`, which needs `health.is_corpsing`. |

`clipsNotInBank` holds `hit`, the default `AddCombatStates` would play without `hitanim`. `dynamicClips` are `idle`'s
`playanim`, the hit and death clips, and `corpse_idle`'s.

Not run (`--unexecuted`): `KeepTarget` and `IsSlurtle`; the brain's meal of a held rock (57-59) and its look into a worn
backpack (94-100), which `tests/integration/slurtle.test.ts` covers; the corpse on load and `sg.mem.dissolving` branches
and the `salt_death_*` states (33-36, 53-55, 236-303), which no source file enters; `useshield`'s fire, `OnStop` and
`data` options; the fence and `Panic` nodes; and the corpse states.

## Slurtle

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab slurtle --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab slurtle --check
for option in "" --unexecuted --declarations --replay --check; do
  pnpm extract:lua --prefab slurtle $option
done
for fn in makeslurtle Slurtle_OnAttacked; do
  pnpm extract:lua --prefab slurtle --scaffold "$fn" --state-drafts
done
pnpm extract:lua --scaffold brains/slurtlebrain.lua --state-drafts
for fn in GoHomeAction ShouldGoHome IsFoodValid EatFoodAction StealFoodAction SlurtleBrain:OnStart; do
  pnpm extract:lua --prefab slurtle --scaffold "brains/slurtlebrain.lua#$fn" --state-drafts
done
```

`makeslurtle` (193-223) is `commonfn` with the build's own shell, `brains/slurtlebrain.lua`, 1200 health, 25 damage at 2.5
every 4 s, and no creature skin. The rest of `commonfn` and every `SGslurtle` selector are in [Snurtle](#snurtle). Its brain
has `UseShield(150, 2, true, true)`, the panics, `ChaseAndAttack(60, 40)`, `EatFoodAction`, `StealFoodAction`,
`GoHomeAction` and `Wander`.

A replay target takes `pickable: true`: a `pickable` that `CanBePicked` until its recorded `Pick`.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction, `OnInit`, `attacked`, `ifnotchanceloot`, a 7-hunger meal, a haunt, the fire callbacks, the explosion | No `OverrideSymbol`; `SetTarget`, then `ShareTarget` 40 and 5; one slime. |
| `replay-wander` (60) | Alone at home | `idle` 60, `walk_start` 78, `walk` 90 and 112. |
| `replay-ignore` (61) | A character at 2 | Stays `idle`. |
| `replay-fight` (62) | 100 damage from 2 away | `hit` 2, `attack` 10, `DoAttack` 21, `idle` 37, `attack` 133, `DoAttack` 144. |
| `replay-chase` (63) | A target at 10, gone at 92 | `taunt` 9, `walk_start` 52, `walk` 77, `walk_stop` 93. |
| `replay-shield` (64) | 151 damage, 5 more in the shell | `hit` 2, `shield` 10 (.95), `shield_end` 103 (0), `attack` 123, `DoAttack` 134. |
| `replay-projectile` (65) | `hostileprojectile` | `shield` 10. |
| `replay-pickup` (67), `replay-fresh` (68) | A rock at 1, 10 s old; 5 s old | `eat_pre` 1, PICKUP at 13: done; none. |
| `replay-steal-chest` (70), `replay-steal-player` (71) | A rock in a chest; in someone's slots | `steal` 1, STEAL at 13: `DropItem`; `DoAttack`, then `DropItem(rock, false)`. |
| `replay-steal-kin` (72) | The holder has the `slurtle` tag | Stays `idle`. |
| `replay-pick` (73) | A `slurtlepickable` bush at 1 | `steal` 1, PICK at 13: `Pick(inst)`, `idle` 26. |
| `replay-home` (74) | A mound, 70 s after the last meal | `action`, GOHOME done. |
| `replay-death` (78) | `death` | `death` 2. |

`clipsNotInBank` and `dynamicClips` are the snurtle's.

Not run (`--unexecuted`): `KeepTarget` and `IsSlurtle`, since the recorder's combat does not ask them, and the look into a
worn pack (74-80), all of which `tests/integration/slurtle.test.ts` covers; the meal of a held rock (44-46);
`ChaseAndAttack`'s `OnAttackOther` and its limits; and the `epicscare`, eating, freezing, electrocution and corpse parts
of the graph, which the snurtle's replays run or its section lists.

## Worm

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab worm --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab worm --check
for option in "" --unexecuted --declarations --replay --check; do
  pnpm extract:lua --prefab worm $option
done
for fn in fncommon default_fn OnUpdateLight OnLightDirty turnonlight turnofflight IsAlive retargetfn shouldKeepTarget \
  onpickedfn displaynamefn getstatus areaislush notclaimed LookForHome playernear playerfar IsWorm onattacked \
  CustomOnHaunt; do
  pnpm extract:lua --prefab worm --scaffold "$fn" --state-drafts
done
pnpm extract:lua --scaffold brains/wormbrain.lua --state-drafts
for selector in doattackfn onattackedfn ChangeToLure ChangeToWorm ExtinguishFire State:idle_enter State:idle \
  State:idle_exit State:action State:eat State:taunt State:attack_pre State:attack State:death State:hit \
  State:walk_start State:walk State:walk_stop State:lure_enter State:lure State:lure_exit; do
  pnpm extract:lua --prefab worm --scaffold "stategraphs/SGworm.lua#$selector" --state-drafts
done
```

`prefabs/worm.lua` registers `worm` (`default_fn`), and `yots_worm` and two ruins respawners, which are out of scope. The
depths worm roams under a mound of dirt, settles in a lush spot that no other worm claims, and lies there as a glowing
plant until someone picks it or comes near. It has no creature skin. `worm.zip` holds its bank and build and
`wormlight_plant`'s.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction; the light on for 20 steps and off for 20; `attacked`, `getstatus`, a haunt | Radius 0 to 1.5 and back; `SetTarget`, then `ShareTarget` 40 and 3; panic for 3 s. |
| `replay-wander` (60) | No target, no home | `idle` 0 and 61, `walk_start` 78, `walk` 101 and 146. |
| `replay-fight` (61) | A character at 2 | `SetTarget` 31, `taunt` 33, `attack` 34, `DoAttack` 60, `idle` 141, `attack` 157. |
| `replay-home` (62) | Three pickable plants at the first point of the spiral | Home at (-4.01, 0, -3.47); `walk_start` 10; the task ends at its next run. |
| `replay-home-claimed` (73) | A worm lives there | No home. |
| `replay-lure` (63) | It arrives home | `walk_start` 2, `lure_enter` 6, `lure` 27, `lure_exit` 928, `idle_enter` 937. |
| `replay-lure-near` (64) | Someone near the lure, gone 10 ticks later; near again | No bite; then `attack_pre` 192, `attack` 198, `DoAttack` 224, `idle` 238. |
| `replay-lure-haunt` (74) | A haunted lure | `lure_exit` 27, `idle_enter` 48. |
| `replay-attacked` (65) | Hit underground, 5 and 25 frames into `taunt` | Only a target; `hit` 12; nothing (`nohit`). |
| `replay-pickup` (66), `replay-pick` (67) | Meat at 1; a pickable plant at 1 | `action` 1, PICKUP or PICK at 17, `idle` 46. |
| `replay-fed` (68) | Meat, but it has just eaten | Stays `idle`. |
| `replay-eat` (69) | EAT | `eat` 1, done at 62, `idle` 87. |
| `replay-walk-stop` (70) | The locomotor walks, then stops | `walk_start` 2, `walk` 7, `walk_stop` 32, `idle_enter` 43, `idle` 53. |
| `replay-electrocute` (71) | `electrocute` in `taunt` | `electrocute` 5, `electrocute_pst` 29, `idle` 65. |
| `replay-death` (72) | `death` | `death` 2. |

`clipsNotInBank` lists `sleep_loop` and `sleep_pst`, and `dynamicClips` two entries, all from `AddVoidFallStates`
(`SGworm.lua:550`), which is not ported.

Not run (`--unexecuted`): in `worm.lua`, which lists construction only, the `yots_` functions, `lootsetfn` and
`onruinsrespawn` are out of scope, and `tests/integration/worm.test.ts` covers `displaynamefn`. In `wormbrain.lua`,
`LayInWait` (nothing calls it), the meal of a held item (47-49), a full inventory (52-53) and HARVEST (85-89). In
`SGworm.lua`, `idle_exit` (nothing enters it), the `loop_sound` branches and `ExtinguishFire`'s fire (`yots_worm` only),
`TryElectrocuteOnAttacked` answering true (11-12), and a lure broken off as it emerges (486-487). In `commonstates.lua`,
`frozen` and `thaw` (the worm has no `freezable`), sleep (no `sleeper`) and the void falls (2274-2435), which
`spiderScenes.test.ts` covers.

## Resurrectionstatue

```sh
python3 packages/prefab/scripts/import-building-skins.py --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab resurrectionstatue --check
for option in "" --unexecuted --check; do
  pnpm extract:lua --prefab resurrectionstatue $option
done
for fn in onhammered onburnt onhit onsave onload onattunecost onlink onunlink PlayAttuneSound onbuilt fn; do
  pnpm extract:lua --prefab resurrectionstatue --scaffold "$fn" --state-drafts
done
for file in components/attunable components/attuner prefabs/attunable_classified; do
  pnpm extract:lua --scaffold $file.lua --state-drafts
done
```

`prefabs/resurrectionstatue.lua` registers the meat effigy and its placer. It has no stategraph and no brain, so
`--declarations` and `--replay` do not apply: each scenario runs the callbacks as ordered `steps`, and
`components/attunable.lua` runs as source. `wilsonstatue.zip` holds the bank and build; there are two skins.

A scenario's `doer` takes `userid`, `health` (the current health, which its recorded `DoDelta` lowers) and
`attuner: true`.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `placer` (42) | Construction | One `idle`; the placer loops it. |
| `master` (42) | Save; attune twice; unlink during `attune_on`; attune, hit, unlink; link and unlink as a load does; hammer | -40 health for each link, the second refused; `on`, `attune_on`; silent; `hit`; `off`, `attune_off`; nothing; `DropLoot`, `collapse_big`. |
| `built` (43) | `onbuilt` by an attunable player | Linked for free; `place`, `attune_on`, `idle`, and the `on` sound as `place` ends. |
| `built-without-attuner` (44) | A builder without a `userid` or `attuner` | `place`, `idle`. |
| `attune-health-40` (45), `attune-health-41` (46) | 40 health; 40.1 | `NOHEALTH`; attuned, as the health is rounded up. |
| `attune-oldage-16` (47), `attune-oldage-17` (48) | `health_as_oldage` with 16; 17 | `NOHEALTH`; attuned for -40. |
| `burning` (49) | Saved and hammered while it burns | `burnt = true`; `Extinguish`, `collapse_big`. |
| `burnt` (50) | Attuned, burnt, saved, hit, hammered | The link goes silently; `burnt = true`; no `hit`; charcoal and `collapse_small`. |
| `load-burnt` (51) | `OnLoad({ burnt = true })` | The `burnt` tag. |

`--unexecuted` is empty, `clipsNotInBank` is `{}` and `dynamicClips` is `[]`. The player's side is not this prefab's and
is not recorded: `SGwilson`'s `rebirth`, `SGwilsonghost`'s `remoteresurrect`, `player_common_extensions.lua` and
`components/attuner.lua` (the recorder's `attuner` is a marker) are covered by `tests/integration/playerHealth.test.ts`.

## Leif

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab leif --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab leif --check
for prefab in leif leif_sparse; do
  for option in "" --unexecuted --declarations --replay --check; do
    pnpm extract:lua --prefab $prefab $option
  done
done
for fn in SetLeifScale onpreloadfn onloadfn onsavefn CalcSanityAura OnBurnt OnAttacked common_fn normal_fn sparse_fn; do
  pnpm extract:lua --prefab leif --scaffold "$fn" --state-drafts
done
pnpm extract:lua --scaffold brains/leifbrain.lua --state-drafts
for selector in State:death State:tree State:panic State:attack State:hit State:sleeping State:spawn_from_wintertree \
  State:idle_nofaced State:spawn State:wake @11:27 @25:27 @32:27 @33:31 @34:30 @275:33 @276:34 @277:34 @278:34; do
  pnpm extract:lua --prefab leif --scaffold "stategraphs/SGLeif.lua#$selector" --state-drafts
done
```

`prefabs/leif.lua` registers `leif` (`normal_fn`) and `leif_sparse` (`sparse_fn`), the same `common_fn` with `leif_build` or
`leif_lumpy_build`; `leif-profile.mjs` holds what their profiles share. Neither has a creature skin. The `leif` bank is
split over `leif_walking`, `leif_actions`, `leif_attacks` and `leif_idles`. `--declarations` gives the `scaffold` selector
of the remaining timeline and event callbacks.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction; `OnSave`; `attacked`; `aurafn`; the burnt and haunt callbacks; `SetLeifScale` .7 and 1; `OnPreLoad` with `leifscale` 1.25; `OnLoad` with `houndfriend` | `SetTarget`; `-SANITYAURA_LARGE`, as it now has a target; the haunt answers false; speed, damage, range and health follow the scale; `leifscale` is saved unless it is 1. |
| `master-2` (43), `master-3` (44) | Other seeds | One grey of .5 to 1 for the three channels. |
| `asleep` (45) | `OnLoad` with `hibernate`, `sleep_time` and `sleeping`; `OnSave` | `GoToSleep`; the three fields saved again. |
| `replay-wander` (60) | No target | `idle` 0 and 71, `walk_start` 78, `walk` 99 and 166, `walk_stop` 184, `idle` 205. |
| `replay-fight` (61, both prefabs) | A character at 2 hits it | `SetTarget` 2, `hit` 3, `attack` 33, `DoAttack` 59, `idle` 83, `attack` 125. |
| `replay-wall` (62) | A wall at 1.5 in front of it | `attack` 2, `DoAttack` 28 on the wall. |
| `replay-attacked` (63) | Hit at 1, 22 and 52 | `hit` 2 and 53; the second blow falls within `LEIF_HIT_RECOVERY`. |
| `replay-sleep` (64) | `gotosleep`, `onwakeup`; `gotosleep`, a blow | `sleeping` 2, `wake` 47, `idle` 97, `sleeping` 99, `wake` 109. |
| `replay-spawn` (65) | `spawn`, as `evergreens.lua` enters it | `idle` 46. |
| `replay-spawn-wintertree` (66) | `spawn_from_wintertree`, as `winter_tree.lua` enters it; again, interrupted at 20 | `idle_nofaced` 46, `hit` 70; four-faced again on leaving. |
| `replay-freeze` (67) | `freeze`, `onthaw`, `unfreeze` | `frozen` 2, `thaw` 12, `hit` 22, `idle` 40. |
| `replay-electrocute` (68) | A blow of an attacker with `electricattacks` | `electrocute` 2, `Ignite` and `electrocute_pst` 15, `idle` 24. |
| `replay-panic` (69) | `panic`, not burning | `idle` 10. |
| `replay-death` (70) | `death` | `death` 2, the colliders gone, `DropLoot`. |

`walk_loop` and `walk_pst` are 1 and 4 frames longer from the side (`facingDependent`); `clipSeconds` takes the first
facing's, as the logical AnimState has one length per clip. `leif_actions` and `leif_attacks` both hold `shock_loop` and
`shock_pst`; the first archive's are used.

`clipsNotInBank` lists `tree_idle`, which the `tree` state plays and nothing enters, and `sleep_loop` and `sleep_pst`,
which `AddSinkAndWashAshoreStates` (`SGLeif.lua:297`) names. `dynamicClips` has three entries: the `pushanim` of `AddIdle`,
which `SGLeif` never passes, and two of `AddSinkAndWashAshoreStates`.

Not run (`--unexecuted`): `sparse_fn` in the `leif` profile, as `leif_sparse`'s runs it; in `SGLeif.lua`, the `tree` state;
in `attackwall.lua`, `__tostring` and a wall that is gone; in `chaseandattack.lua` and `wander.lua`, the options
`leifbrain.lua` does not pass, and running; in `commonstates.lua`, `onstep`, the void fall and the hooks `SGLeif` does not pass.

## Spider moon

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab spider_moon --check
python3 packages/prefab/scripts/import-rocks.py --prefab moonspider_spike --check
pnpm extract:lua --prefab spider_moon
pnpm extract:lua --prefab spider_moon --unexecuted
pnpm extract:lua --prefab spider_moon --declarations
pnpm extract:lua --prefab spider_moon --replay
for fn in create_moon spider_moon_common_init DoSpikeAttack LoadCorpseData WarriorRetarget SoundPath; do
  pnpm extract:lua --prefab spider_moon --scaffold "$fn" --state-drafts
done
for selector in State:spike_attack State:spike_attack_pst "@29:27" "@45:30" State:attack State:hit State:taunt \
  State:death; do
  pnpm extract:lua --prefab spider_moon --scaffold "stategraphs/SGspider.lua#$selector" --state-drafts
done
# The ground spike DoSpikeAttack spawns; no profile records it.
pnpm extract:lua --scaffold prefabs/moonspider_spike.lua --state-drafts
pnpm extract:lua --prefab spider_moon --check
```

`prefabs/spider.lua:1092` registers `spider_moon` as `create_moon` (935-963) →
`create_common("spider_moon", "ds_spider_moon", "spider_moon", spider_moon_common_init)`. Its bank, `spider_moon`, is
in `ds_spider_moon` (34 clips, with `hide`, `hide_loop`, `hit_shield`, `unhide`, `enter_loop`, `land` and
`mutated_spider_spawn`; one facing except the walk, `atk` and boat clips) and `ds_spider_moon_boat_jump`;
`ds_spider_basic` holds only the `spider` bank, so the clip catalog reads `spider_moon` (`spiderClips(archives,
bank)`). `clipsNotInBank` holds `corpse_hit` and `mutated_spider_reviving` (`AddCorpseStates`, 708 and 722),
`parasite_death_pst` (`parasite_revive`; `moon_assets` has no parasite archive) and the other spiders' `heal`, `spit`
and `warrior_atk`. `create_common`, the shared callbacks and
spiderbrain are the spider's ([Spider](#spider)); `WarriorRetarget` is the warrior's ([Spider warrior](#spider-warrior)).
What the moon spider adds:

- `spider_moon_common_init` (908-913), on client and server: `OverrideSymbol("web", "spider_white", "web")` (the
  build `spider_white.zip`, which `import-rocks.py --prefab spider_moon` mirrors although `moon_assets` does not list
  it), `SetScale(1.25, 1.25, 1.25)`, `lunar_aligned` and `soulless`.
- Stats: `SPIDER_MOON_HEALTH` 250, damage 25, attack period 3 (fixed), `SetRange(6, 3)` (the warrior's),
  `SetRetargetFunction(1, WarriorRetarget)`, walk 3 and run 5 (`SPIDER_HIDER_*`), `-SANITYAURA_MED`,
  `recipe = "mutator_moon"`, `save_in_foreign_childspawner`, and `sg.mem.nocorpse` and `sg.mem.nolunarmutate`. No
  `halloweenmoonmutable` and no `lunar_mutation_chance`.
- `DoSpikeAttack` (439-466, `inst.DoSpikeAttack`): around `pt` moved by `GetRandomWithVariance(·, 1)` on x and z, it
  shuffles the five spike variations and spawns `math.random(2, 4)` `moonspider_spike`s on a ring (radius
  `1.1 + random() * 1.75`, angle `i·dθ + random()·dθ·.8 + dθ·.2`) where `Map:IsVisualGroundAtPoint` and not
  `IsPointNearHole`; each gets `SetOwner(inst)` and, unless its variation is 1, `OverrideSymbol("spike01",
  "spider_spike", "spike0<n>")`.
- `LoadCorpseData` (915-933): commonstates.lua's corpse mutation hands the corpse's leader and den to the mutant. The
  moon spider never mutates from its own corpse (`nocorpse`, `nolunarmutate`); another spider's corpse calls it.
- `SoundPath` uses `turnoftides/creatures/together/spider_moon/`.
- SGspider `spike_attack` (432-455, tags `attack`, `busy`): `Physics:Stop`, `combat:StartAttack`, `hide`, and the
  target's position kept on entry; frame 2 `Attack` and `attack_grunt`; frame 14 `DoSpikeAttack(kept position)`;
  `animover` → `spike_attack_pst` (457-475): `hit_shield`, `PushAnimation("unhide", false)`, `animqueueover` → `idle`.
  `doattack` enters it when the target is beyond `SPIDER_WARRIOR_MELEE_RANGE` 3, otherwise `attack`. `attacked`
  plays `hit` unless attacking or moving, as for the warrior and spitter.

The spike `moonspider_spike.lua` is another prefab file with no profile; its scaffold above is generated straight from
the file, and `import-rocks.py --prefab moonspider_spike` mirrors its `spider_spike` archive. The replays stand it in
with a stub (`spawn`), recording its `SetPosition`, `SetOwner` and spike symbol.

Recorder additions, appended to existing lines: a scenario's `spawnStubMethods` are instance methods its spawn stubs
record and `spawnStubAnimState` gives them an AnimState (`spiderScenarios`' `spawnMethods` and `spawnAnimState`); a
world replay's `TheWorld.Map` answers `IsVisualGroundAtPoint` true and `IsPointNearHole` false; a replay's
`traceRandom` records each `math.random` call it reaches with its bounds and result. A world replay fixes
`math.random()` without bounds at its `random` (.5) outside that trace, so the trace holds the bounded draws:
`shuffleArray`'s `math.random(1, i)` (util.lua 867) and `math.random(2, 4)` (spider.lua 448).

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | Bank `spider_moon`, build `ds_spider_moon`, `idle`, four-faced, scale 1.25, the `spider_white` web symbol; the spider's tags plus `spider_moon`, `lunar_aligned` and `soulless`. |
| `master` (42) | Cave night, no leader | The stats above; aura −`SANITYAURA_MED` for a player, 0 for a spiderwhisperer. |
| `replay-wander` (60) | As the spider's | `idle` → `premoving` (78) → `moving` (84) → `moving` (101); every walk sound is `spider_moon/walk_spider`. |
| `replay-spike` (61) | A player at 5 | `WarriorRetarget` at 15, battle-cry `taunt` at 32, `idle` at 63; `spike_attack` at 64 with `StartAttack` and `hide`, `Attack` and `attack_grunt` at 66, `DoSpikeAttack(inst, (5, 0, 0))` at 78: draws `shuffleArray` 2, 4, 1, 1 and `math.random(2, 4)` 3, three spikes at (3.07, 0, −0.41) (`spike03`), (6.32, 0, −1.47) (variation 1, no override) and (5.61, 0, 1.88) (`spike04`), each `SetOwner(spider)`; `spike_attack_pst` at 93 (`hit_shield`, then `unhide`), `idle` at 105. |
| `replay-melee` (62) | A player at 2 | `attack` at 64 with `StartAttack`, `DoAttack` at 89, `idle` at 113; no spike. |
| `replay-attacked` (63) | `attacked` while idle | `hit` at 2 → `idle` at 18. |
| `replay-attacked-spiking` (64) | `attacked` in `spike_attack` | Stays in `spike_attack`. |
| `replay-spike-target-removed` (67) | `spike_attack` on a player at 5, removed at 5 | `DoSpikeAttack` at 15 still spikes around (5, 0, 0): `shuffleArray` 4, 2, 2, 2 and `math.random(2, 4)` 4, four spikes (`spike03`, `spike05`, `spike02`, `spike04`); `spike_attack_pst` at 20. |
| `replay-death` (65) | `death` | `spider_moon/die`, `death` at 1 → `corpse` at 37. |
| `replay-leash` (66) | `startleashing` under a leader that can learn `mutator_moon` | `OverrideSymbol("face", "ds_spider_moon", "happy_face")` and `UnlockRecipe("mutator_moon")` at 1. |

Not recorded:
- The spikes' own behaviour (`moonspider_spike.lua`: the delayed `StartAttack`, its `DoAttack` through the spider's
  combat with `SPIDER_MOON_SPIKE_DAMAGE` 10, `shouldhit`, `KillSpike`); the replays stub the spike.
- Corpse frame 1 (`TryReplaceWithCorpsePrefab`, commonstates.lua), where `nocorpse` finds no corpse prefab and the
  spider takes `NOCLICK`, stops persisting and erodes: `ErodeAway` runs a thread (`inst:StartThread`), which the replay
  engine lacks, and the corpse check reads `TheWorld.components`, which the replay world does not have.
- `LoadCorpseData` (called by another spider's corpse mutation), `DoSpikeAttack`'s off-ground and near-hole skips
  (456), and the warrior paths the [Spider warrior](#spider-warrior) section already lists as unrecorded.
- Not applicable: the file's other prefabs' own branches (`spitter_attack`, `warrior_attack`, `heal`, the hider's
  shield states, `dropper_enter`).

## Spider healer

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab spider_healer --check
pnpm extract:lua --prefab spider_healer
pnpm extract:lua --prefab spider_healer --unexecuted
pnpm extract:lua --prefab spider_healer --declarations
pnpm extract:lua --prefab spider_healer --replay
for fn in create_healer DoHeal SpawnHealFx GetOtherSpiders SoundPath; do
  pnpm extract:lua --prefab spider_healer --scaffold "$fn" --state-drafts
done
for selector in "@29:27" "@45:30" State:heal State:attack State:hit_stunlock SoundPath; do
  pnpm extract:lua --prefab spider_healer --scaffold "stategraphs/SGspider.lua#$selector" --state-drafts
done
for selector in Leader:IsFollower Leader:IsTargetedByFollowers; do
  pnpm extract:lua --scaffold "components/leader.lua#$selector" --state-drafts
done
pnpm extract:lua --scaffold "components/combat.lua#Combat:TargetIs" --state-drafts
pnpm extract:lua --prefab spider_healer --check
```

`prefabs/spider.lua:1093` registers `spider_healer` as `create_healer` →
`create_common("spider", "spider_wolf_build", "spider_healer")`. `create_common`, the shared callbacks, SGspider's
shared states and spiderbrain are the spider's ([Spider](#spider)), and the brain's selectors are listed there; the
healer adds no brain node. This profile records what `create_healer` and the `spider_healer` tag change:

- Stats written over create_common's: health 400, damage 10, attack period `SPIDER_ATTACK_PERIOD` 3,
  `SetRetargetFunction(1, NormalRetarget)`, walk 3, run 5, aura `-SANITYAURA_SMALL`, `lunar_mutation_chance`
  `SPIDER_WARRIOR_PRERIFT_MUTATION_SPAWN_CHANCE` .5, the `spider_moon` Halloween mutation, `inst.DoHeal = DoHeal` and
  `recipe = "mutator_healer"`. No `SetRange`: combat.lua's default 3.
- SGspider: `doattack` (72-78) enters `heal` while the target is valid and `healtime` is nil or
  `SPIDER_HEALING_COOLDOWN` 8 s old, otherwise `attack`. `heal` (tags `attack`, `busy`) stops, plays `heal` (40 frames,
  one facing), the `heal` sound at frame 6, `inst:DoHeal()` at 30 and idles on `animover`. It calls no
  `combat:StartAttack`, so the next `doattack` is not delayed by the attack period. `attacked` sends the healer to
  `hit_stunlock` (it is not a warrior, spitter or moon spider), also out of `heal`. `SoundPath` returns
  `webber1/creatures/spider_cannonfodder/<event>`.
- `DoHeal` (478-508): the `heal_fartcloud` sound; `SpawnHealFx` of `spider_heal_ground_fx` and `spider_heal_fx` at scale
  1.35 (`SetNoFaced`, the healer's position); `GetOtherSpiders(inst, SPIDER_HEALING_RADIUS 8, {"spider",
  "spiderwhisperer", "spiderqueen"})`, which includes the healer itself, then for each living one: skip it if the
  healer's own target is the healer, its leader or a follower of its leader (`targetting_us`, which tests the healer's
  target, not the spider's, so it skips every spider at once) or if it is the healer's target, the leader's
  combat target (`TargetIs`) or targeted by the leader's followers; otherwise `health:DoDelta(HEALING_MEDSMALL 8 for a
  spiderwhisperer, else SPIDER_HEALING_AMOUNT 150, false, "spider_healer")` and a `spider_heal_target_fx` at scale 1.
  Then `healtime = GetTime()`. `leader.lua:124 IsTargetedByFollowers` reads `follower.combat`, which entities do not
  have, so it always returns nil.

`import-rocks.py --prefab spider_healer` mirrors `healer_assets`: `ds_spider_cannon` (the spider bank with `heal`;
there is no `ds_spider_basic`), `spider_wolf_build` and `ds_spider_parasite_death`. The bank's clips and frame counts
are ds_spider_basic's plus `heal` (40) and `corpse_hit` (11), with `corpse` 2 frames instead of 1. `clipsNotInBank`
holds `AddHopStates`' `boat_jump_pre`, `boat_jump` and `boat_jump_pst` (`healer_assets` lists no hop archive),
the other spiders' `warrior_atk`, `spit`, `hide`, `hide_loop`, `hit_shield` and `unhide`, and spidercorpse's
`mutated_spider_reviving` and `mutated_spider_spawn`. `dynamicClips` are the spider's. Every clip the healer's
states play has its facings.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | Bank `spider`, build `spider_wolf_build`, `idle`, four-faced; the spider's tags plus `spider_healer`. |
| `master` (42) | Cave night, no leader | The healer stats above (the last writes win); `attacked` → `SetTarget`, `ShareTarget(attacker, 30, …, 10)`; aura −`SANITYAURA_SMALL` for a player, 0 for a spiderwhisperer; `SummonFriends` finds no den; `HalloweenMoonMutate` without a leader. |
| `replay-wander` (60) | As the spider's | `idle` → `premoving` (78) → `moving` (84) → `moving`; the walk sounds take the `spider_cannonfodder` path. |
| `replay-heal` (61) | A player at .5; spiders `friend` at 2, `dead` at 3, `far` at 9; a spiderwhisperer at 4 | `NormalRetarget` at 15, `taunt` at 32; `doattack` at 63 → `heal` at 64: `heal` sound at frame 6 (tick 70), `DoHeal` at 30 (tick 95): fart cloud, ground and cloud fx at 1.35, `FindEntities` radius 8 matches `self`, `friend`, `dead`, `whisperer`; `DoDelta` 150 on the healer and `friend`, 8 on `whisperer`, a target fx each; `healtime` 6.17. `animover` → `idle` at 103 and the next `doattack` (inside the cooldown: heal set no attack period) → `attack` at 104 (`atk`, `DoAttack` at frame 25), `idle` at 147. |
| `replay-heal-leader` (62) | Graph alone; led by `webber` (follower `ally`, combat target `rival2`); the healer targets `rival`; `doattack` | `heal` at 1, `DoHeal` at 32: `rival` skipped (the healer's target), `rival2` skipped (`TargetIs` true), `IsTargetedByFollowers` nil each time; `DoDelta` 150 on the healer and `ally`, 8 on `webber`; `idle` at 41. |
| `replay-heal-follower-target` (63) | Led by `webber` (follower `ally`); the healer targets `ally` | `IsFollower(ally)` true: `DoHeal` heals nobody, still writes `healtime`. |
| `replay-attack-invalid` (64) | `doattack` with a removed target | `attack` (`StartAttack`, `atk`), not `heal`. |
| `replay-attacked` (65) | `attacked` while idle | `hit_stunlock` (`hit_response`, `hit`) at 2 → `idle` at 18. |
| `replay-attacked-healing` (66) | `heal` entered, `attacked` at 10 | `hit_stunlock` at 11 after the frame 6 sound and before `DoHeal`. |
| `replay-death` (67) | `death` | `spider_cannonfodder/die`, `death` → `corpse` at 28; stops there, as the spider's. |
| `replay-leash` (68) | `startleashing` under a leader whose builder can learn `mutator_healer` | `OverrideSymbol("face", "spider_wolf_build", "happy_face")`, `canbepickedup` true, the leader's `UnlockRecipe("mutator_healer")`. |

`spider_healer.schema.ts` supplies the archives, bank, build, clip catalog and seconds, tags, components, health,
combat (damage, attack period, retarget period and distance), aura, Halloween mutation, lunar mutation chance, recipe,
sound path and the `heal` and `attack` timeline frames.

Coverage. The healer's own branches all run in the replays: `create_healer`, `DoHeal` (every skip test and both heal
amounts), `SpawnHealFx` with and without a scale, `GetOtherSpiders` (a dead spider filtered), `SoundPath`'s healer
branch, `doattack`'s healer branch both ways and `attacked`'s `hit_stunlock` branch. The prefab `--unexecuted` list
covers the construction phase only, so it lists `DoHeal`, `SpawnHealFx`, `GetOtherSpiders` and the shared callbacks,
and their schema signatures say no scenario runs them; the replays' `coverage` and `functionCall` records show them
run. Not recorded: `GetOtherSpiders`' `playerghost` skip (112), a `spiderqueen` in range, and a healer whose own target
is itself or its leader (491-493, which the brain does not choose). Not applicable: the warrior, spitter and moon
branches of `doattack` and `attacked`, `warrior_attack`, `spitter_attack`, `spike_attack`, `shield` / `shield_end`,
`dropper_enter`, `hit`, and the other variants' functions listed under [Spider](#spider). Shared states (sleep,
freeze, electrocute, eat, investigate, trapped, mutate, hop, sink, void fall, corpse) run the same Lua for the healer,
with its sound path and ds_spider_cannon's frame counts (the same but for `corpse`); the spider profile replays them.

## Water spider mutator

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab mutator_water --check
pnpm extract:lua --prefab mutator_water
pnpm extract:lua --prefab mutator_water --unexecuted
pnpm extract:lua --prefab mutator_water --scaffold MakeMutatorFn --state-drafts
# The item's own component; no profile records it on its own.
pnpm extract:lua --scaffold components/spidermutator.lua --state-drafts
pnpm extract:lua --prefab mutator_water --check
```

`prefabs/spider_mutators.lua` registers `mutator_<target>` for seven spider kinds (91-101), each built by
`MakeMutatorFn(target, mutator_extra_data[target])` (28-79). Only `water` has extra data: the `spider_water_mutator`
bank and build (`spider_water_mutator.zip`, mirrored by `import-rocks.py --prefab mutator_water`) instead of the
shared `spider_mutator_all` bank in `spider_mutators.zip`. The other six prefabs' shared art is "not applicable" here,
and the file sets no stategraph and no brain, so the profile has no `declarations` or `replay`. `PlayAnimation(target)`
plays `water`, the bank's only clip (one facing, no loop); `dynamicClips` lists that expression, and its one value for
this prefab is in `clips`. `clipsNotInBank` is empty.

What the schema records:

- tags `spidermutator` and `monstermeat`; inventory physics; `MakeInventoryFloatable(inst)` with no arguments, so
  only the `small` size (no offset, scale or swap data, and the bank stays on water); `scrapbook_anim` `water` and
  `scrapbook_deps` `{ "spider_water" }`;
- `edible`: `MEAT`, secondary `MONSTER`, health −`HEALING_SMALL` (−3), hunger `CALORIES_SMALL` (12.5), sanity
  −`SANITY_SMALL` (−10);
- the mutation target `spider_water`; fuel `SMALL_FUEL` (15); `MakeSmallBurnable(inst, SMALL_BURNTIME)` (7.5) with
  no propagator; `MakeHauntableLaunch`;
- `inspectable`, `inventoryitem` and `stackable` with their defaults (the stack size is stackable.lua's
  `STACK_SIZE_MEDITEM`, 20).

`components/spidermutator.lua` has no recorder stand-in: every MasterSim scenario lists it in `sourceComponents`, so
the original module runs, and its effects on the spider are recorded instead of its own calls.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | Bank and build `spider_water_mutator`, `water`, the two tags, floater size `small`, the scrapbook fields. |
| `master` (42) | `CanMutate(doer)` with `doer.prefab = "spider"`, then `Mutate(doer, false, catcher)` | `CanMutate` returns true; on the spider: `mutation_target = "spider_water"`, `mutator_giver` = the catcher, `PushEvent("mutate")`; on the mutator: `stackable:Get()` and `Remove()`. |
| `master-same-target` (42) | `CanMutate(doer)` with `doer.prefab = "spider_water"` | Returns false (`ACTIONS.MUTATE_SPIDER` then fails with `SAMETYPE`). |
| `master-skip-event` (42) | `Mutate(doer, true)` | The same writes with `mutator_giver` nil and no `mutate` event: the EAT ActionHandler of SGspider (5-12) and SGspider_water mutates this way and goes to the mutate state itself. |
| `master-ocean` (44, `floating: true`) | On water | `SetFloatParams(-0.05, 1, 1)` and the parented `float_fx_front` / `float_fx_back` small ripples. |

Callers outside this file:
- `ACTIONS.MUTATE_SPIDER` (actions.lua 5622-5628) runs `CanMutate`, then `Mutate(target, false, doer)`;
  componentactions.lua 1774-1778 offers it on a living `spider`-tagged target.
- spider.lua `OnEat` (366-370) runs `Mutate(inst)` when a spider eats a mutator it can become.

Not recorded:
- `Mutate`'s held-spider branch (spidermutator.lua 14-25): a spider in an inventory or container is replaced in its
  slot by a new `spider_water` that follows the giver. The recorder has no stand-in for the holder's
  `inventory`/`container` (`GetItemSlot`, `RemoveItem`, `GiveItem`), for the spider's `inventoryitem.owner`, or for
  a spawned spider's `follower:SetLeader`.
- `spider_water` itself (SGspider_water, its brain and the `mutate` state) is another prefab.

Recorder additions, on existing lines: a `component` step's arguments go through the same named-argument conversion
as a `call` step's (`doer`, `catcher`, `self`, …), and the `doer` stand-in takes `scenario.doer.prefab`.

## Water spider

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab spider_water --check
pnpm extract:lua --prefab spider_water
pnpm extract:lua --prefab spider_water --unexecuted
pnpm extract:lua --prefab spider_water --declarations
pnpm extract:lua --prefab spider_water --replay
for fn in create_water WaterSpider_SetHappyFace OnEnterWater OnExitWater WaterRetarget; do
  pnpm extract:lua --prefab spider_water --scaffold "$fn" --state-drafts
done
# SGspider_water: each state, the event handlers (attacked @29:27, doattack @40:30, locomote @47:30, trapped @61:29,
# mutate @67:28), the EAT ActionHandler (@8:9) and the file's local functions.
for selector in State:idle State:death State:premoving State:moving State:eat State:eat_loop State:taunt \
  State:investigate State:attack State:hit State:dropper_enter State:trapped State:mutate State:mutate_pst \
  "@8:9" "@29:27" "@40:30" "@47:30" "@61:29" "@67:28" SoundPath go_to_idle do_mutate; do
  pnpm extract:lua --prefab spider_water --scaffold "stategraphs/SGspider_water.lua#$selector" --state-drafts
done
pnpm extract:lua --scaffold brains/spider_waterbrain.lua --state-drafts
for selector in GetTraderFn KeepTraderFn GoHomeAction InvestigateAction GetLeader GetFaceTargetFn KeepFaceTargetFn \
  fish_target_valid_on_action IsFoodValid EatFoodAction IsFishValid EatFishAction SpiderWaterBrain:OnStart \
  SpiderWaterBrain:OnInitializationComplete; do
  pnpm extract:lua --prefab spider_water --scaffold "brains/spider_waterbrain.lua#$selector" --state-drafts
done
pnpm extract:lua --scaffold components/amphibiouscreature.lua --state-drafts
pnpm extract:lua --prefab spider_water --check
```

`prefabs/spider.lua:1094` registers `spider_water` as `create_water` (1041-1083) → `create_common("spider_water",
"spider_water", "spider_water", nil, SPIDER_WATER_EXTRADATA)`. The extra data (1008-1015) gives it its own graph
`SGspider_water`, its own brain `brains/spider_waterbrain`, the path caps `{ ignorecreep, allowocean }` and
`WaterSpider_SetHappyFace` (998-1006: `waterforest_eyes` and `fangs` from `spider_water`'s `happy_face` and
`happy_fangs`). `create_common` and its shared callbacks are the spider's ([Spider](#spider)). What the water spider
adds:

- `amphibiouscreature` with the `spider_water` bank on land and `spider_water_water` in the ocean; `OnEnterWater`
  (1017-1022) sets hop distance 4 and the `spider_water_water` build, and `OnExitWater` (1024-1030) restores them.
- a `timer` (the brain's and graph's `eat_cooldown`).
- `SPIDER_WATER_*` stats: health 200, damage 20, attack period `3 + random * 2`, `SetRange(2)`,
  `SetRetargetFunction(2, WaterRetarget)` (1032-1039: `SPIDER_WATER_FISH_TARGET_DIST` 1.5 while chasing a fish, the
  investigate distance with an investigate location, else `SPIDER_TARGET_DIST`), walk 3, run 7, `embark_speed` the run
  speed, `SetSinks(false)`, aura −`SANITYAURA_MED`, `lunar_mutation_chance`
  `SPIDER_WARRIOR_PRERIFT_MUTATION_SPAWN_CHANCE` and `recipe = "mutator_water"`.

`import-rocks.py --prefab spider_water` mirrors `spider_water.zip` and `spider_water_water.zip` (`water_assets`). The
land bank has 31 clips (the walk clips three-faced, the rest one-faced); the ocean bank has the same names but for
`corpse_hit` and `mutated_spider_reviving`, with its own frame counts (`walk_pre` 10, `walk_loop` 46), which the schema
gives as `oceanClipSeconds`. `clipsNotInBank` is `jump_antic` (`hop_antic`, which `OnHop` does not enter for this
graph) and `mutated_spider_spawn` (`AddLunarPreRiftMutationStates`); the dynamic clips are `idle`'s `start_anim`
(`walk_pst`, `eat_pst`) and the corpse builders.

Recorder additions, all on existing lines and inert for other profiles:
- `spiderScenarios`' replay passes `sourceComponents` and `uiStrings` to the scenario; the replays run
  `amphibiouscreature` and `embarker` from source (`componentutil.lua`'s `IsEntityDead` is in the profile's requires).
- `replay.motorVel`: `Physics:GetMotorVel` returns the speed the locomotor's `RunForward` (its `runspeed`),
  `Physics:SetMotorVel` or `Physics:Stop` (0) last gave, and each read is recorded with its result (`moving`'s
  `onupdate`).
- the replay map answers `IsOceanAtPoint` as the opposite of `IsPassableAtPoint`, so the `ocean` step covers it.
- a target with `oceanfishable: true` has an `oceanfishable` whose `GetRod` is recorded and answers nil, and a recorded
  `Remove`.
- `instanceField: [name, value]` writes a field on the replay entity (`mutation_target`, as `spidermutator:Mutate`
  does; [Water spider mutator](#water-spider-mutator)).
- `replay.entityIds`: a replay target written to a field is recorded as its replay ID (`_fishtarget`).

Every replay below runs `spider_waterbrain` and `SGspider_water` from tick 90 at cave night, with `math.random()` at
.5 unless given.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction; both water callbacks, `SetHappyFace(true/false)`, the aura | The stats above; `SetBuild` `spider_water_water` then `spider_water`, hop distance 4; the happy eyes and fangs, then cleared; aura −2/3 for a player, 0 for a spiderwhisperer. |
| `replay-wander` (60) | Land, nothing near | `premoving` 78 (`WalkForward`, `walk_pre`, `walk_spider` at frame 3) → `moving` 84 and 101 (`walk_loop` pushed, `walk_spider` at 0, 3, 7, 12). |
| `replay-swim` (61) | `ocean`, `amphibiouscreature:OnUpdate` | Bank and build `spider_water_water`, `swimming` at 0; `premoving` 78 (`Physics:Stop`, no sound); `moving` 84: run speed 1.5, `RunForward`, `walk_water`, again at frame 7; frame 16 (101): run speed 10, `RunForward`, `walk_water_med`, `boat_water_fx` at 0.5 behind, rotation 90, scale 0.7; each later tick `GetMotorVel` and `SetMotorVel` easing down (`easing.inQuad` over 30 frames); `moving` again at 130, whose `onexit` restores run speed 7. |
| `replay-attack` (62) | A player at 1 | `WaterRetarget` at 30 (period 2, first at 1 s), battle-cry `taunt` 32 → `idle` 71 → `attack` 73 (`StartAttack`, `atk`), `Attack` and `attack_grunt` at frame 10, `DoAttack` at 90 (frame 16) → `idle` 111. |
| `replay-attacked` (63) / `replay-electric-attack` (75) | `attacked` | `hit` 2 → `idle` 17 / `electrocute` 2 with `electrocute_fx`. |
| `replay-taunt` (64) | random .2 | `idle`'s 2.4 s timeout: `taunt` 73 (the scream) → `idle` 101. |
| `replay-eat-food` (65) | Monster meat at 1 | `EatFishAction` finds no fish; `EatFoodAction` pushes `EAT`: `eat` 1, `eat` sound (`eating`) at frame 6; the animover performs it (the meat eaten), `StartTimer("eat_cooldown", 20)`, `eat_loop` 13; its 1.5 s timeout: `idle` 59 from `eat_pst`, the sound killed. |
| `replay-eat-fish` (74) | Ocean, an `oceanfish` at 4 with no rod | `EatFishAction`: `_fishtarget` = the fish, `EAT` with `fish_target_valid_on_action`; `eat` 1, `ocean_splash_small1` and the sound at frame 6; the animover: `GetRod` (nil), the fish removed, the action cleared, `eat_cooldown`, `eat_loop` 13. |
| `replay-eat-in-water` (66) | `GoToState("eat", true)` in the ocean | The splash at frame 6; `statemem.forced` is never read, so with no action the animover idles (13). |
| `replay-investigate` (67) | An investigate location | `investigate` 1 (taunt, scream) → the animover performs `INVESTIGATE`, `idle` 29. |
| `replay-trapped` (68) | `trapped` | `trapped` 2 (`cower`, `cower_loop` looping) → `idle` 32 (1 s timeout). |
| `replay-death` (69) | `death` | `death` 1: `die`, `death` with `death_idle` pushed looping, colliders off, loot. `death_idle` stays queued, so `AnimDone()` is false and `OnCorpseDeathAnimOver` never enters `corpse`. |
| `replay-sleep` (70) | `gotosleep`, `onwakeup` | `sleep` 1 (`fallAsleep` at 0) → `sleeping` 23 and 80 (`sleeping` at 35) → `wake` 85 (`wakeUp` at 0) → `idle` 110. |
| `replay-mutate` (71) | `mutation_target = "spider_warrior"`, `mutate` | `mutate` 1 (`mutate_pre`, `webber2/common/mutate`); the animover spawns `spider_mutate_fx` (13) and `do_mutate` .25 s later (21): `DropEverything`, `spider_warrior` at the spider in `mutate_pst`, the water spider removed. |
| `replay-mutate-pst` (76) / `replay-dropper-enter` (77) | `GoToState` | `mutate_pst` → `idle` 27 on `animqueueover` / `dropper_enter` (`enter`, `spider/descend`) → `idle` 80. |
| `replay-hop` (72) | From the ocean, `hop_pre` | `hop_pre` 2 (`jump`, `RunForward`), `splash_green` at 3 while swimming; with no destination and no forward intent the first update cancels the embark (`FinishHopping`) and lands: `hop_pst` 3 leaves the ocean (bank and build `spider_water`), `StopMoving` at frame 6 → `idle` 16. |
| `replay-leash` (73) | `startleashing` under a leader that can learn `mutator_water` | `waterforest_eyes` and `fangs` happy overrides, `UnlockRecipe("mutator_water")`. |

Not recorded, with the source and the missing interface:
- The EAT ActionHandler's mutator branch (SGspider_water 9-11): a replay target has no `spidermutator` component;
  `replay-mutate` writes the `mutation_target` it would set.
- A fish someone is reeling in (321-322): the target's `oceanfishable:GetRod()` would need a rod whose
  `oceanfishingrod.fisher` the spider then targets.
- `do_mutate` with a leader or a combat target (94-99), `hop_pst` landing in water (`swimming` at frame 4, 555-557),
  `locomote` stopping (`idle` with `walk_pst`, 54-55), `KeepTraderFn`, `GoHomeAction`, the leader `Follow` and
  `FaceEntity` nodes: the shared spider replays cover the same structure in SGspider and spiderbrain.
- The corpse and lunar mutation states (`AddCorpseStates`, `AddLunarPreRiftMutationStates`, `mutatepst_onenter`): this
  graph's `death` never reaches `corpse` through its animover.
- Not applicable: the file's other spiders' own functions and assets.

## Rook

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab rook --check
pnpm extract:lua --prefab rook
pnpm extract:lua --prefab rook --unexecuted
pnpm extract:lua --prefab rook --declarations
pnpm extract:lua --prefab rook --replay
pnpm extract:lua --scaffold prefabs/rook.lua --state-drafts
for selector in CanQuickStartRun '@22:27' '@36:27' DoShake DoRamAOE State:idle State:run_start State:run State:run_stop \
  State:taunt State:runningattack State:hit State:stun_pre State:shock_to_stun State:stun_loop State:stun_hit \
  State:stun_pst; do
  pnpm extract:lua --prefab rook --scaffold "stategraphs/SGrook.lua#$selector" --state-drafts
done
pnpm extract:lua --scaffold brains/rookbrain.lua --state-drafts
for component in followermemory clockworktracker drownable; do
  pnpm extract:lua --scaffold components/$component.lua --state-drafts
done
for selector in '@1' ChaseAndRam:OnStop ChaseAndRam:OnAttackOther ChaseAndRam:AreDifferentPlatforms ChaseAndRam:Visit; do
  pnpm extract:lua --scaffold "behaviours/chaseandram.lua#$selector" --state-drafts
done
pnpm extract:lua --prefab rook --check
```

`prefabs/rook.lua` registers `rook` as `MakeRook("rook", normal_common_postinit, normal_master_postinit)`, with
`SGrook`, `brains/rookbrain.lua` and the callbacks of `prefabs/clockwork_common.lua`. `rook_nightmare` ([below](#nightmare-clockworks-knight_nightmare-rook_nightmare-bishop_nightmare)) and its ruins
respawners share `MakeRook` only and are not applicable: `nightmare_common_postinit`, `nightmare_master_postinit`,
`onruinsrespawn` and SGrook's `ruinsrespawn`. The rook has no skins and no `OnSave`; `health`, `follower`,
`followermemory` and `knownlocations` save themselves. Its one child-like entity is the non-networked ground chunk effect
of `SpawnGroundFx`. `--declarations` lists 33 states, 11 events and no action handler. `clipsNotInBank` is empty;
`dynamicClips` are `idle`'s `playanim` argument (only the shared hop, wash-ashore and void states pass one) and the
electrocute hooks, which answer `stun_shock_loop` / `stun_shock_pst` or the default clips (both recorded).

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client, then the net event | `MakeCharacterPhysics(50, 1.5)`, shadow 3 × 1.25, four-faced, scale .66, bank `rook`, build `rook_build`, five tags; `InitGroundFx_Client` listens and the event spawns the ground chunks. |
| `master` (42), `master-2` (43), `master-3` (44) | MasterSim | Components, combat, burnable, freezable, listeners and `SpawnGroundFx`; the propagator draws differ by seed. |
| `replay-idle` (60) | Nothing near | `idle` loops, its sound at frame 21; `idle` again after `animover`. |
| `replay-ram` (61) | A player at 8, then 1.5, then behind | Retarget at 45 → `taunt` 49 → `idle` 90 → `run_start` → `run` 121, 128; `DoAttack` 131; `runningattack` 133 → `idle` 153 → `run_start`. |
| `replay-ram-stop` (62) | The player passes behind by 11 | `run_stop` 133 (motor velocity 12.8, 6.4, 3.2, 1.6), then `run_start` at frame 12. |
| `replay-doattack` (63) / `replay-doattack-miss` (64) | `doattack` from idle, target in range / gone | One charge loop, `runningattack` with a hit → `idle` / no hit → `run_stop` → `idle`. |
| `replay-attacked` (65) / `replay-attacked-doattack` (66) | `attacked` / then `doattack` during `hit` | `SetTarget`, `ShareTarget(40, 5)`, `hit` → `idle` / `run` at frame 7. |
| `replay-electrocute` (67) | `electrocute` | `electrocute` → `electrocute_pst` → `shock_to_stun` 27 → `stun_loop` 44 → `stun_pst` 72 → `idle` 110. |
| `replay-stun-hits` (68) | Two hits while stunned | `hit` forwards to `stun_hit`; four stun hits end in `stun_pst` at frame 7. |
| `replay-stun-electrocute` (69) | `electrocute` while stunned | `stun_shock_loop` → `stun_shock_pst` → `stun_loop`. |
| `replay-death` (70) / `replay-sleep` (71) / `replay-freeze` (72) | The events | `death` with loot / `sleep`, `sleeping`, `wake`, `idle` / `frozen`, `thaw`, `hit`, `idle`. |
| `replay-gohome` (73) | Home at 5 | `WALKTO` home, walking → `walk_start`. |
| `replay-follow` (74) / `replay-face` (75) / `replay-trade` (81) | A leader at 15 then 6 / a player at 10 / a trading player at 5 | `walk_start`, `walk`, `walk_stop`, `idle`, then faces the leader / faces the player / faces the trader. |
| `replay-collide` (76) | Workables while idle and charging, slow and fast | One `collapse_small` and `Destroy`, two frames after the fast HAMMER collision; NET, slow, idle and repeated ones do nothing. |
| `replay-attacked-share` (77) | Hit by a wild chess piece, then by a player | No target from the first; target and share from the second. |
| `replay-regen` (78) | Hurt, target dropped, then found again | The 180-tick regen task, cancelled by the new target at 45. |
| `replay-sleeptest` (79) | A player at 25, 15, then as target | Home remembered at the first `entitysleep`; `ShouldSleep` true, `ShouldWake` true, `ShouldSleep` false. |
| `replay-befriend` (80) | `TryBefriendChess(player)` while stunned | `makefriend`, `SetLeader(player)`, the player's `clockworktracker`, `DropTarget`. |
| `replay-dodge` (82) | `doattack` at 1.5, then the cooldown | After `runningattack` the Dodge node runs away (`run_start`). |
| `replay-run-hit` (83) | `attacked` in the second charge loop | `hit` with `lasttags.running` counts a run cancel, then `run_start`. |
| `replay-haunt-panic` (84) | A ghost haunt | Panic → `run_start`. |

The replays do not move the rook, so branches that need a changing heading or distance are ported from the source:
SGrook 56–57 (a run without the windup after three cancels), 62–83 (walk to run, run to walk, hard turns), 120–121
(smashable targets), 246–248 (asleep while charging), 318–320 and 338–341, 351–353 (taunt while running), 498–500;
rookbrain 24–25 and 35–36; ChaseAndRam's dead or lost target, other platform and charge distance branches. The hop,
sink and void fall states need a boat platform or `drownable` over water and are not replayed. `--unexecuted` covers the
construction phase only, so it still lists `Retarget`, `KeepTarget`, `onothercollide`, `DoCollideShake` and
`oncollide`, which the replays run (`KeepTarget` alone is never called: the combat stand-in keeps its target).

## Knight

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab knight --check
pnpm extract:lua --prefab knight
pnpm extract:lua --prefab knight --unexecuted
pnpm extract:lua --prefab knight --declarations
pnpm extract:lua --prefab knight --replay
pnpm extract:lua --scaffold prefabs/knight.lua --state-drafts
for selector in MakeKnight Retarget normal_common_postinit normal_master_postinit; do
  pnpm extract:lua --prefab knight --scaffold "$selector" --state-drafts
done
for selector in hit_recovery_skip_cooldown_fn '@24:27' State:idle State:taunt State:hit State:attack State:stun_pre \
  State:shock_to_stun State:stun_loop State:stun_hit State:stun_pst '@860:17' '@863:17' '@867:18' '@882:17' '@883:24' \
  '@886:30' '@890:42' '@894:18' onsleep '@907:16' '@916:17' '@920:17' loop pst loop_onenter loop_onexit pst_onenter \
  pst_onexit onanimover '@983:17' pre_onenter pre_ontimeout; do
  pnpm extract:lua --prefab knight --scaffold "stategraphs/SGknight.lua#$selector" --state-drafts
done
pnpm extract:lua --scaffold brains/knightbrain.lua --state-drafts
for selector in GoHomeAction GetFaceTargetFn KeepFaceTargetFn GetLeader GetFaceLeaderFn KeepFaceLeaderFn ShouldGoHome \
  ShouldDodge ShouldAttack GetRunAwayTarget TryJoust KnightBrain:OnStart; do
  pnpm extract:lua --prefab knight --scaffold "brains/knightbrain.lua#$selector" --state-drafts
done
pnpm extract:lua --prefab knight --check
```

`prefabs/knight.lua` registers `knight` as `MakeKnight("knight", normal_common_postinit, normal_master_postinit)`, with
`SGknight`, `brains/knightbrain.lua` and the callbacks of `prefabs/clockwork_common.lua` (as the rook and the bishop use
them). `knight_nightmare` ([below](#nightmare-clockworks-knight_nightmare-rook_nightmare-bishop_nightmare)),
`knight_yoth` and the ruins respawners share `MakeKnight` only and are not applicable:
`nightmare_*_postinit`, every `YOTH_*` function, `NoHoles`, `onruinsrespawn` and SGknight's `ruinsrespawn`. The file's
`HORSEMEN` table reads `STRINGS.NAMES` when it loads, so the profile stubs `STRINGS`; `knightbrain.lua` uses `Leash`
and `FaceEntity` without requiring them, so the profile requires them. The knight has no skins and no `OnSave`;
`health`, `follower`, `followermemory` and `knownlocations` save themselves. `inst.kind` is `""`, so every sound is
`dontstarve/creatures/knight/<event>`.

`--declarations` lists 36 states, 14 events and no action handler. Not applicable to `knight`, whose `canjoust` is nil
and which nothing spawns or despawns:

- `dojoust` (SGknight 29–35) and `hit`'s `dojoust` (261–263, 279–288), pushed only by `TryJoust` when `canjoust`
  (knight_yoth); the states `joust_pre`, `joust_loop`, `joust_pst`, `joust_collide`, `DoJoustAoe`, `should_collide`
  and SGknight's `AreDifferentPlatforms`. `joust_collide` is pushed only at entities tagged `jousting`.
- `despawn` (36–40, 819–831), pushed only by the shadow chess and pigelitefighter brains; `spawned` (42–46, 837–851),
  pushed only by `yoth_knightmanager`.
- knightbrain's gilded nodes (`gilded_knight`): `GildedStageSeating`, `GildedFormation`, `GildedWander` and their
  functions (111–289), `TryToEngageCombatWithGroup` (a YOTH method; the `FailIfSuccessDecorator` runs and fails), and
  `GetNearestPlayer` (unused).

`clipsNotInBank` is empty. `dynamicClips` are `idle`'s `playanim` argument (only the shared hop, wash-ashore and void
states pass one), the electrocute `loop` / `pst` hooks, which answer `stun_shock_loop` / `stun_shock_pst` while stunned
or the default `shock_loop` / `shock_pst` (both recorded), and the hop states' clip table (`boat_jump_*`, in the bank).
Every clip the Lua plays has the facings the clip audit requires.

Animation completion follows the bank frame counts: `idle_loop` 34, `taunt` 54, `atk` 30, `hit` 17, `stun_pre` 14,
`stun_loop` 28, `stun_hit` 11, `stun_pst` 38, `shock_to_stun` 15, `sleep_pre` 21, `sleep_loop` 33, `sleep_pst` 25,
`death` 27, `walk_pre` 4, `walk_loop` 20, `walk_pst` 9. A frame event at frame N of a state entered at tick T runs at
T + 1 + N, as SGManager updates it the next tick.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | `MakeCharacterPhysics(50, 0.5)`, shadow 1.5 × .75, four-faced, bank `knight`, build `knight_build`, tags `chess`, `hostile`, `knight`, `monster`. |
| `master` (42), `master-2` (43), `master-3` (44) | MasterSim | Components, `KNIGHT_*` combat (damage 40, period 2, range 2.5 / 2.75, retarget 3 s within 10), health 900, walk 5, sleeper resistance 3, medium burnable and freezable on `spring`, haunt panic, the `attacked` / `newcombattarget` listeners, home, befriending and regen; the propagator draws differ by seed. |
| `replay-idle` (60) | Nothing near | `idle` loops (`idle_loop` loop), its sound at tick 22 (frame 21); `idle` again at 35 after `animover`. |
| `replay-chase` (61) | A player at 9, then at 2 | Retarget at 45 → ChaseAndAttack's `taunt` 49 (`SetSixFaced`, `voice`, `pawground` 59 and 77) → `SetFourFaced`, `idle` 104 → `walk_start` → `walk` 109 (bounce 116), 129 → `attack` 131 (`StartAttack`; `attack` sound and `DoAttack(player)` 146) → `idle` 161; the cooldown sets `hit_recovery` = `KNIGHT_DODGE_HIT_RECOVERY` and Dodge's RunAway runs from the player (`walk_start`). |
| `replay-doattack` (62) | `doattack` from idle, target at 2 | `attack` 2, `DoAttack(player)` 16, `idle` 32. |
| `replay-attacked` (64) | `attacked` | `SetTarget`, `ShareTarget(40, 5)`; `hit` 2 (`hurt` 3) → `idle` 19. |
| `replay-attacked-doattack` (65) | `doattack` during `hit`, then again after frame 11 | `attack` at frame 11 (13); `hit` 14, then `doattack` at 27 attacks at once (28). |
| `replay-hit-recovery` (66) | Hits at 1 and 6; `doattack` at 19; hits at 50 and 68 | The hit at 6 does not react (attack ready); after the attack the hit at 50 reacts and the one at 68, 17 ticks later (< .75 s), reacts too: idle with the attack on cooldown (`hit_recovery_skip_cooldown_fn`). |
| `replay-electrocute` (67) | `electrocute` | `electrocute` 2 (`shock_loop`) → `electrocute_pst` → `shock_to_stun` 27 → `stun_loop` 42 → `stun_pst` 70 → `idle` 108. |
| `replay-stun-hits` (68) | Two hits while stunned | `hit` forwards to `stun_hit` twice; the fourth stun hit count ends in `stun_pst` at frame 6 (61) → `idle` 99. |
| `replay-stun-electrocute` (69) | `electrocute` while stunned | `stun_shock_loop` → `stun_shock_pst` → `stun_loop`. |
| `replay-taunt` (70) | `taunt`, then `attacked` 2 ticks into another | Six faces, `voice`, `pawground` at frames 10 and 28, four faces and `idle` after `animover`; the second taunt is busy, so the hit only targets and shares. |
| `replay-death` (71) / `replay-sleep` (72) / `replay-freeze` (73) | The events | `death` with its sound / `sleep`, `sleeping`, `wake`, `idle` / `frozen`, `thaw`, `hit`, `idle`. |
| `replay-gohome` (74) | Home at 5 | `WALKTO` home, walking → `walk_start`. |
| `replay-follow` (75) / `replay-face` (76) / `replay-trade` (77) | A leader at 15 then 6 / a player at 10 / a trading player at 5 | `walk_start`, `walk`, `walk`, `walk_stop`, `idle`, then faces the leader / faces the player / WaitForTrader faces the trader. |
| `replay-haunt-panic` (78) | A ghost haunt | Panic → `walk_start`. |
| `replay-attacked-share` (79) | Hit by a wild chess piece, then by a player | No target from the first (but `hit`); target and share from the second. |
| `replay-regen` (80) | Hurt, target dropped, then found again (player at 12, beyond Retarget) | `AddRegenSource(15, 3)` at 180, removed by the new target at 181. |
| `replay-sleeptest` (81) | A player at 25, 15, then as target | Home remembered at the first `entitysleep`; `ShouldSleep` true, `ShouldWake` true, `ShouldSleep` false. |
| `replay-befriend` (82) | `TryBefriendChess(player)` while stunned | `makefriend`, `SetLeader(player)`, the player's `clockworktracker`, `DropTarget`. |

The walk timeline's frame 19 (SGknight 867–870, land sound and `StopMoving`) falls on the tick the `walk` timeout
re-enters the state, and SGManager runs the timeout first, so the replays never reach it; the port keeps the event.
Not replayed and ported from the source: `idle`'s `playanim` (152–154, hop / wash ashore), `GoHomeAction` with a target
(33–34, ChaseAndAttack has priority), the electrocute `loop_onexit` of an interrupted stun shock (948–949) and
`onanimover`'s unstunned branch (969–970, `pst_onenter` leaves for `shock_to_stun` first), `hit_recovery_skip_cooldown_fn`
while dodging (`hit_recovery` set, the brain and the hit together), and ChaseAndAttack's lost or dead target, ocean and
give-up branches. The hop, sink and void fall states need a boat platform or `drownable` over water and are not
replayed. `--unexecuted` covers the construction phase only, so it still lists `Retarget`, which the replays run.

## Werepig and moonpig

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab pigman --check
for prefab in pigman moonpig; do
  pnpm extract:lua --prefab "$prefab"
  pnpm extract:lua --prefab "$prefab" --unexecuted
  pnpm extract:lua --prefab "$prefab" --declarations
  pnpm extract:lua --prefab "$prefab" --replay
  pnpm extract:lua --prefab "$prefab" --check
done
for fn in SetWerePig WerepigRetargetFn WerepigKeepTargetFn OnAttacked OnNewTarget; do
  pnpm extract:lua --prefab pigman --scaffold "$fn" --state-drafts
done
for fn in moon IsNearMoonBase MoonpigRetargetFn MoonpigKeepTargetFn OnMoonPetrify OnMoonTransformed; do
  pnpm extract:lua --prefab moonpig --scaffold "$fn" --state-drafts
done
for state in death howl transformWere idle attack run_start run run_stop walk_start walk walk_stop hit; do
  pnpm extract:lua --scaffold "stategraphs/SGwerepig.lua#State:$state" --state-drafts
done
for state in death howl idle attack run_start run run_stop hit workmoonbase reanimate; do
  pnpm extract:lua --scaffold "stategraphs/SGmoonpig.lua#State:$state" --state-drafts
done
pnpm extract:lua --scaffold brains/werepigbrain.lua --state-drafts
pnpm extract:lua --scaffold brains/moonbeastbrain.lua --state-drafts
```

`prefabs/pigman.lua` registers `pigman` as `normal` and `moonpig` as `moon`, over `common(false)` and `common(true)`.
A pigman becomes a werepig in place: `werebeast` calls `SetWerePig`, which attaches `SGwerepig` and `werepigbrain`. The
moonpig is a werepig from the start, with `SGmoonpig` and `moonbeastbrain`, and has no `werebeast`, `trader`, `talker`
or `OnSave`. `werepig-profile.mjs` holds what both profiles share. Neither has a skin or a child entity. The normal pig's
scenarios, every declared function and the regions no scenario ran are in [pigman-port.md](pigman-port.md). `pigguard` and
the Halloween branches (`franken`) are not applicable.

Replay options added for these profiles:

- `switchGraph: true` lets the prefab attach another graph and brain during the replay, and traces the new graph;
- `named` on an entity gives it that name and an inventory whose `TransferInventory` is recorded;
- `combat: { target: 'self', defaultdamage }` on an entity points its combat at the replayed one;
- `uiStrings` works beside `stringTable`, and a source component's `WatchWorldState` runs its watcher on the component.

Both graphs share these scenarios. Numbers are seeds for either prefab, and ticks count from the start of the replay.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `replay-run` (80) | Run, then stop | `run_start` 2 → `run` 5, again at its 17-tick timeout → `run_stop` 37 → `idle` 45. |
| `replay-attack` (81) / `-attack-howl` (82) | `doattack` / with random .8 | `attack` 2 plays `were_atk_pre`, pushes `were_atk` and `were_atk_pst`; the swhoosh at 13, the bite at 19; `idle` / `howl` at 32. |
| `replay-attack-interrupted` (90) | Death 10 ticks into `attack` | `onexit` clears the lunge while the state is `jumping`. |
| `replay-target-howl` (83) | `newcombattarget`, `giveuptarget` | The idle grunt, or `howl` below .3; giving up always howls. |
| `replay-hit` (84) | `attacked` | Two `ShareTarget(30, 5)`; `hit` 2 → `idle` 15. |
| `replay-sleep` (85), `-freeze` (86), `-electrocute` (87) | `gotosleep` … `onwakeup`, `freeze` … `unfreeze`, `electrocute` | The commonstates paths; the snore 36 ticks into `sleeping`. |
| `replay-knockback` (89) | `knockback` from a player at 2, radius 3 | `knockback` 2 plays `smacked` (`ds_pig_elite.zip`); `idle` 22. |
| `replay-death` (88) | `death` | The grunt, `death`, `DropDeathLoot`. |

| Werepig scenario | Input | Expected result |
| --- | --- | --- |
| `replay-transform` (60) | `transformwere` | `transformWere` 2 with the pig build and `hostile` → `howl` 62 → `idle` 90; `onexit` sets `werepig_build`. |
| `replay-transform-attacked` (61) / `-electrocuted` (69) | A hit 5 ticks into it / from an `electricattacks` attacker | `hit` 7 → `idle` 20 / `electrocute` 7. |
| `replay-cycle` (62) | `werebeast:TriggerDelta(3)`, `(1)`, `SetNormal()` | `SetWerePig` and `transformWere`, `howl`, `idle`; then `SetNormalPig`, `transformNormal` 94, `sleeping` 134. |
| `replay-wander` (63) | A home at 30 | `walk_start` toward it. |
| `replay-eat` (64) / `-eat-gone` (65) | Meat at 3 / removed before the bite | `EAT` commits at frame 20 and succeeds / fails; `idle` either way. |
| `replay-chase` (66) | A player at 8, then at 2 | The retarget after 1.5 s, `run_start`, `attack` 62, the bite at 79. |
| `replay-aggressive` (67) | Attacked by a player whose target is the werepig, beside meat | `TargetIsAggressive`: `hit`, then `attack` and no `EAT`. |
| `replay-walk` (68) | Walk, then stop | `walk_start` 2 → `walk` 6, 26 → `walk_stop` 28 → `idle` 32. |

`SGwerepig` declares `eat` twice. `AddSimpleActionState` comes second and wins, so eating ends in `idle` and never howls.

| Moonpig scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction | Bank `pigman`, build `werepig_build`, `werepig`, `moonbeast` and `hostile`; health 525, damage 40, period 2, run 7, freeze wear-off 3. |
| `replay-charge` (60) / `-charge-howl` (61) | A charging moonbase at 10, then 2 / at 2 with random .2 | `run_start` 3 → `workmoonbase` 9; `WorkedBy(1)`, `mining_fx` and the impact at 26; `idle` / `howl`. |
| `replay-chase` (62) / `-attacked` (63) | Recently attacked near a player / `attacked` | The base is left for `AGGRO_TIME`; the bite at 69 / `hit`, two `ShareTarget`, `attack`. |
| `replay-aggro-dist` (64) | The base at 16, a player at 5 | No target: further than `MOONPIG_AGGRO_DIST` from the base. |
| `replay-lost` (65) | No moonbase | `health:Kill` at 153, once `LOST_TIME` has passed. |
| `replay-petrify` (66) / `-petrify-busy` (67) | The charge ended / while howling | `moonpetrify` drops the inventory, removes the pig and spawns a named, petrified gargoyle / ignored until `idle`. |
| `replay-wall` (68) | A wall at 1, player bones at 1 | `WorkedBy(1)` on the bones, then an `attack` on the wall. |
| `replay-reanimate` (69) / `-howl` (70) / `-dead` (71) | `GoToState("reanimate", …)` | Paused until `GARGOYLE_REANIMATE_DELAY`, then `howl` / `idle` / `death`. |
| `replay-moontransformed` (72) | `moontransformed` from a named werepig | `SetName`, `TransferInventory`, `howl` 1. |

`clipsNotInBank` holds only Halloween clips. The dynamic clips are `pushanim`, which nothing in either graph
passes, and `reanimate` with `data.anim` (`were_atk_reanimate`, `death` or `howl`), which `prefabs/gargoyles.lua` passes.

Not replayed: hopping, sinking, falling into the void, `ipecacpoop` and the corpse states, `MoonpigKeepTargetFn` and
`WerepigKeepTargetFn` (combat's own update). `prefabs/gargoyles.lua` has profiles of its own.

## Hound corpse (`houndcorpse`)

`prefabs/corpses.lua` makes a corpse for every row of `corpses_defs.lua`; `houndcorpse` is the row of the hound
(`corpses_defs.lua` 327). It shares `SGhound` with the living hound and has no brain or skin. A hound that dies on lunar ground
leaves it, and 4 to 5 s later a `mutatedhound` comes out. `STRINGS`, `ReplacePrefab` and `EntityScript.is_instance` are stubs.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction | `corpse` of the bank `hound`, four-faced, `SetFinalOffset(1)`, sphere of radius .5; burns 15 s; 18 meat in 3 levels of 6; `noelectrocute`; `ms_registercorpse` |
| `meat` (43) | Meat down to 9, 3.6, two bites, 0 | Levels 2 and 3, then `DoErode`: loot, no `creaturecorpse`, not saved, `ErodeAway` after 1 s |
| `loot-single` (44) / `loot-whole` (45) | One piece with 1 meat left / an untouched corpse | It rolls for it / all of it drops; a second call drops nothing |
| `load` (46) / `load-reviving` (47) | `OnLoad` of the current and the deprecated fields / `is_reviving` | Build, bank, meat, loot, flags / the mutation starts again, and a mutating corpse saves `is_reviving` |
| `fade` (48) / `fade-kept` (49) / `fade-loaded` (50) | `StartFadeTimer` ends / with a mutation pending / loaded | It fades a tick later / it stays / the source is set again |
| `made` (51) / `made-asleep` (52) | `SetNonGestaltCorpse`, `revive_timer` done / asleep | `corpse_prerift_mutate` with `mutatedhound` / `ReplacePrefab` |
| `burnt` (53) / `extinguished` (54) / `burnt-kept` (55) | The burnable's callbacks / with `no_destroy_on_burn` | Charred, gone at once with its loot / after .5 to 1 s / nothing |
| `sleeps` (56), `status` (57) | `OnEntitySleep`, `OnEntityWake`; `getstatus` | Nothing to do; no status |
| `replay-chomped` (60) | `chomped` in `corpse_idle`, 3 ticks into `corpse_hit`, and past its frame 6 | `corpse_hit`, ignored, `corpse_hit` again, back to `corpse_idle` |
| `replay-mutate` (61) | `StartLunarMutation` | `corpse_prerift_mutate`, its eight sounds, `mutatedhound` at the timeout of 104 frames, `Remove` at `animover` |

| Scene | Records |
| --- | --- |
| `hound-mutates` | a hound killed on lunar ground: its loot kept, the corpse 29 ticks later, its save, and the hound that rises with the loot beside it |
| `hound-fades`, `hound-fades-elsewhere` | the roll lost, and no lunar ground: loot at once, gone after 3 s |
| `hound-mutates-asleep`, `corpse-sleeps-mutating` | out of sight the corpse is there at once, and is replaced without its loot |
| `corpse-burns`, `corpse-extinguished` | fire stops the mutation: gone once burnt down, or soon after it is put out |
| `corpse-ruined` | 3 meat left: one of each loot, the meat at 49% |
| `corpse-fades` | kept for 2 s, then it fades |
| `corpse-eaten` | a hound bites it every two seconds or so, until nothing is left |

`clipsNotInBank` and `dynamicClips` are those of `SGhound`. `--unexecuted` lists what the hound's row does not use: the rift
mutation with its gestalt (`has_rift_mutation`), the other rows' physics, faces, scale, override build, tag, `OnSave` and `OnLoad`, and
`MakeCreatureCorpse_Prop`. `GetStatus` of a burning corpse, `OnSpawnedLoot` and the sleep of a mutating one run in the scenes only.
No scene runs `SaveCorpseData` with a `mutatedwarg`, which is not ported, or with a den.

```sh
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
python3 packages/prefab/scripts/import-rocks.py --prefab corpses_defs --check
pnpm extract:lua --prefab houndcorpse --scaffold MakeCreatureCorpse --state-drafts # or any function of the file by its name
pnpm extract:lua --prefab houndcorpse --scaffold 'stategraphs/commonstates.lua#CommonStates.AddCorpseStates' --state-drafts
pnpm extract:lua --prefab houndcorpse --scaffold 'stategraphs/commonstates.lua#CommonStates.AddLunarPreRiftMutationStates' --state-drafts
pnpm extract:lua --scaffold 'componentutil.lua#TryEntityToCorpse' --state-drafts
pnpm extract:lua --scaffold components/deathloothandler.lua --state-drafts
pnpm extract:lua --prefab houndcorpse --unexecuted
pnpm extract:lua --prefab houndcorpse --declarations
pnpm extract:lua --prefab houndcorpse --replay
pnpm extract:lua --prefab houndcorpse --check
```

## Hound mound (`houndmound`)

`prefabs/houndmound.lua` registers one den with `fn`: one facing, and no stategraph, brain, skin or parented child. Its hounds come
from `components/childspawner.lua`, on the external timers of `worldsettingsutil.lua`. `strings`, `componentutil` and `simutil` are the
original modules, as the roll for a special hound needs `TryLuckRoll` and `LuckFormulas`.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42), `master-seed-43` | Construction | `idle` of the bank `houndbase`, not looping; health 300; 2 or 3 hounds, regen 180 s, release 30 s. `ChildSpawner_SpawnPeriod` is added with 180 s and `ChildSpawner_RegenPeriod` with 30 s: the source swaps the two |
| `master`, its steps | `OnEntityWake`, `OnEntitySleep`, each season | Spawning starts with the sound `loop`, and only the sound stops; the rare child is an `icehound` in winter and a `firehound` in summer at 0.2, and none else |
| `guards-special` (44), `guards-winter` (45), `guards-spring` (46) | A hit on day 100, the roll won and lost | Every hound inside comes out, each as the special one of the season or as a `hound` |
| `death` (47) | `death`, then a hit | `ReleaseAllChildren` first, then no collision, `death`, the loop killed and the loot; a dead den lets out no guard |
| `haunt` (48), `haunt-no-target` (49), `haunt-empty` (50) | The roll lost and won / `CanTarget` false / `CanSpawn` false | Nothing, then a hit against the one found within 25 / nothing / nothing |
| `disabled` (51) | `HOUNDMOUND_ENABLED` false | Both timers registered as disabled |
| `preload` (52) | The old fields of a save / an existing timer table | They become the two timers / it is kept |

| Scene | Records |
| --- | --- |
| `mound-releases` | the hounds leave one by one over 69 s, with the save before and after |
| `mound-guards`, `mound-killed` | a blow brings out the rest against its source; the blow that kills it brings out none, and it drops its loot |
| `hounds-go-home` | at night, out of sight, a hound goes in, and another leaves once the den wakes |
| `mutated-goes-home` | a `mutatedhound` the den took over goes in as itself (`save_in_foreign_childspawner`), is saved in `otherchildreninside`, and comes out as itself |
| `mound-asleep` | asleep it queues a spawn, and wakes to let two out |
| `standard-combat`, `standard-sinking` | the standard chains |

`clipsNotInBank` and `dynamicClips` are empty. `--unexecuted` lists `SpawnGuards`, which nothing in the source calls, and the target and
`BlankOutAttacks` of a guard (lines 49-51), which run in `mound-guards`.

```sh
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --scaffold prefabs/houndmound.lua --state-drafts
pnpm extract:lua --prefab houndmound --scaffold SpawnGuardHound --state-drafts # or any function of the file by its name
pnpm extract:lua --scaffold components/childspawner.lua --state-drafts
pnpm extract:lua --prefab houndmound --unexecuted
pnpm extract:lua --prefab houndmound --check
```

## Petrified moon beasts (`gargoyle_*`)

`prefabs/gargoyles.lua` registers five statues and an effect for each: `gargoyle_houndatk`, `gargoyle_hounddeath`,
`gargoyle_werepigatk`, `gargoyle_werepigdeath` and `gargoyle_werepighowl`, and the same names with `_fx`. All come from
`makegargoyle(data)` and `makefx(data)`, so `tools/profile/gargoyle-profile.mjs` holds the profile and each config passes a row of
`data`. There is no stategraph, brain, child entity or skin: `--declarations` and `--replay` do not apply, and the steps of the
MasterSim scenarios and the scenes are the replays.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction | Four-faced, `SetFinalOffset(1)`, obstacle of radius .9; `MINE`, work 4, low 2; `gargoyles_loot`; haunt cooldown 3; a werepig has `named` |
| `mine` (43) | Work left 3, 2, 1, 0 | `<anim>`, `<anim>2` twice, `transform_<anim>2` with the loot; `NOCLICK`, not saved, erodes after 1 s |
| `load-whole` (44) / `load-low` (45) | `onworkload` at 3 / 2 | `<anim>` / `<anim>2` |
| `petrify` (46) | `Petrify` twice, then its tasks | The creature's own pose for 13 to 29 frames, the effect and `<anim>_pre`, then it can be worked; the second call does nothing |
| `petrify-asleep` (47) / `-falls-asleep` (48) | `Petrify` asleep / with the task pending | A statue at once; the task is dropped |
| `petrify-mined` (49) / `reanimate-mined` (53) | Work 0 while it petrifies / struggles | The task is cancelled and it crumbles |
| `reanimate` (52) / `-short` (57) | `Reanimate` twice, then its tasks; `math.random(2)` gives 2 / 1 | Three / two `<anim>_pre` with the shake, `transform_<anim>` five frames before the last is over, the creature in `reanimate`; no `TrackEntity` for a moonbase that is gone |
| `reanimate-petrifying` (54) | `Reanimate` while it petrifies | The task is cancelled and it starts to struggle |
| `reanimate-broken` (55) | `Reanimate` at work 2 | `broken<name>_loot` and it crumbles |
| `fx-client`, `fx-master`, `fx-dedicated` (42) | The effect | A local `sculpture_fx` clip from the next tick until `animover`; the proxy is removed after 1 s; no local entity on a dedicated server |

| Scene | Records |
| --- | --- |
| `petrify-reanimate` | the statue takes the pose, settles, is saved with its name and rotation, and breaks out for a charging moonbase: a real moonhound or moonpig in `reanimate`, which a `death` pose kills at once |
| `petrify-asleep` | petrified again out of reach of every player, it is a statue at once |
| `mined-reanimate` | mined twice, saved with 2 work left, and too broken to live again |
| `standard-blast` | a pumpkin bomb does all 4 work |
| `creature-petrifies`, `-asleep` | of `gargoyle_houndatk` and `gargoyle_werepigatk`: `moonpetrify` at a real moonhound or moonpig, which is removed for a statue drawn from its list |

Across the five snapshots every function and branch runs. `houndatk`, `hounddeath`, `werepigatk` and `werepighowl` each leave only the
branches of `data.named` and `dead` that belong to the others. `clipsNotInBank` is `{}` and `dynamicClips` is `[]`: `clipDomains` binds
`data.anim` and `data.name` to the row, and the pose clips are checked against the banks of the creatures.

An asleep creature leaves a statue that is itself awake, as the scene spawns it: the engine puts it to sleep later, so it still plays
the pose first.

```sh
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
python3 packages/prefab/scripts/import-rocks.py --prefab gargoyles --check
pnpm extract:lua --scaffold prefabs/gargoyles.lua --state-drafts
# crumble, onwork, onworkload, OnSettled, OnPetrified, Petrify, OnReanimate, Struggle, Reanimate, fn or PlayFX.
pnpm extract:lua --prefab gargoyle_werepigdeath --scaffold OnReanimate --state-drafts
pnpm extract:lua --prefab gargoyle_werepigdeath --scaffold fn_L251C5 --state-drafts
for id in houndatk hounddeath werepigatk werepigdeath werepighowl; do
  pnpm extract:lua --prefab "gargoyle_$id" --unexecuted
  pnpm extract:lua --prefab "gargoyle_$id" --check
done
```

## Beefalo

`beefalo` records the wild adult. Its brain is the original `beefalobrain.lua`; `beefalo_carry`, the file's other prefab, is
not applicable. The fight of an undomesticated beefalo:

| Scenario | Input | Recorded |
| --- | --- | --- |
| `master-combat` | `attacked` by a player and by another, `newcombattarget`, `healthdelta`, `death` | `DeltaDomestication(-0.3)` and `DeltaObedience(-1)` for a player only, `SetTarget`, `ShareTarget(30, 5)`; `NOCLICK` and `persists = false` |
| `replay-attacked` | two blows | `hit`, then `attack`, whose frame 15 strikes |
| `replay-attack`, `replay-chase` | `doattack`; a target that moves off | `atk_pre`, `atk`; `run_*` with a target, and the chase given up after `MAX_CHASE_TIME` |
| `replay-mood` | a herd in the mating season | `tailswish` instead of grazing, `Retarget` within 5, `KeepTarget` |
| `replay-death`, `replay-panic`, `replay-frozen`, `replay-electrocute` | their events | the shared states; `run2_*` without a target |

Its scenes are in `tools/profile/beefalo-scenes.mjs`: the chain `combat`, `herd-mood` (Lua 315-335), `herd-calm` (349-372) and
`torch-burns`. The last stands for the chain `fire`: `MakeLargeBurnableCharacter` takes no heat, so a dwarf star does not light
a beefalo. `blast` and `sinking` do not apply, for want of `workable` and of `inventoryitem` or `structure`. A scene's `season`
sets that of a world without `clock`; the original `mood` component of `beefaloherd` reads it.

Domestication, riding, the bell's skins, the carrat of the Year of the Carrat and the contest are outside this scope.

## Hound and moonhound

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab hound --check
for prefab in hound moonhound; do
  pnpm extract:lua --prefab "$prefab"
  pnpm extract:lua --prefab "$prefab" --unexecuted
  pnpm extract:lua --prefab "$prefab" --declarations
  pnpm extract:lua --prefab "$prefab" --replay
  pnpm extract:lua --prefab "$prefab" --check
done
for fn in fncommon fndefault ShouldSleep retargetfn KeepTarget OnStopFollowing; do
  pnpm extract:lua --prefab hound --scaffold "$fn" --state-drafts
done
for fn in fnmoon moon_retargetfn moon_keeptargetfn OnMoonPetrify OnMoonTransformed; do
  pnpm extract:lua --prefab moonhound --scaffold "$fn" --state-drafts
done
for state in idle attack eat chomp_loop chomp_pst taunt howl death workmoonbase reanimate; do
  pnpm extract:lua --scaffold "stategraphs/SGhound.lua#State:$state" --state-drafts
done
pnpm extract:lua --scaffold brains/houndbrain.lua --state-drafts
pnpm extract:lua --scaffold brains/moonbeastbrain.lua --state-drafts
pnpm extract:lua --scaffold components/moonbeastspawner.lua --state-drafts
```

`prefabs/hound.lua` registers `hound` as `fndefault` and `moonhound` as `fnmoon`, both over `fncommon("hound",
"hound_ocean", …)`, `SGhound` and either `houndbrain` or `moonbeastbrain`. The moonhound passes `data = false`: it has
no `embarker` or `amphibiouscreature`. `hound-profile.mjs` holds what both profiles share; neither prefab has a skin.
`firehound`, `houndfire`, `icehound` and `mutatedhound` have their own sections below. The other prefabs of the file
(`clayhound`, `hedgehound`) are not applicable, and neither are SGhound `statue`, `reanimatestatue`, `transformstatue`, `mutated_spawn`, `surprise_spawn`
and the `clay` branches.

Replay steps and options added for these profiles: `noncombat` (an entity `CanTarget` refuses, as one without a combat
replica), `timers`, `corpse` and `workable` with `WorkedBy` on a target; `targetCall`, `brainCall`, `componentField`
(`"now"` is `GetTime()`) and `ocean` (the ground at every point) as steps; `amphibiouscreature` and `embarker` from
source.

| Moonhound scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction | The seven tags with `moonbeast`, bank `hound`, build `hound_ocean`; health 150, damage 20, period 2, freeze wear-off 3. |
| `replay-charge` (60) / `replay-charge-taunt` (61) | A charging moonbase at 10, then 2 / at 2 with random .2 | `init` → `taunt` 0 → `idle` 40 → `run_start` → `workmoonbase` 48; `WorkedBy(1)`, `mining_fx` and the impact 16 frames later; `idle` with `atk_pst` / `taunt`. |
| `replay-chase` (62) / `replay-attacked` (63) | Recently attacked near a player / `attacked` | The base is left for `AGGRO_TIME`; `taunt` on the new target, `attack`, the bite at frame 16 / `hit`, `ShareTarget(30, 5)`, `attack`. |
| `replay-aggro-dist` (64) | The base at 16, a player at 5 | No target: further than `MOONHOUND_AGGRO_DIST` from the base. |
| `replay-lost` (65) | No moonbase | `health:Kill` once `LOST_TIME` has passed. |
| `replay-petrify` (66) / `replay-force-petrify` (67) | The charge ended / `brain:ForcePetrify()` | `moonpetrify` after 3 ± 1 s / within 1 s, ignored while busy; removed, a gargoyle spawned and petrified. |
| `replay-wall` (68) | A wall at 1, player bones at 1 | `WorkedBy(1)` on the bones, `ResetCooldown`, an `attack` on the wall. |
| `replay-reanimate` (69) / `replay-reanimate-dead` (70) | `GoToState("reanimate", …)` | Paused until `GARGOYLE_REANIMATE_DELAY`, then `taunt` / frame 14 of `death`, then `death`. |
| `replay-attack` (71) … `replay-death` (79) | `doattack`, run, `startle`, `heardwhistle`, sleep, freeze, electrocute, `death` | The shared SGhound states; the whistle howls three times. |
| `replay-moontransformed` (80), `-hound` (81) | `moontransformed` from a firehound / a hound | `small_puff` and `taunt` / `taunt` only. |

| Hound scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction, `OnSave`, both water callbacks, `OnLoad({ ispet })` | Six tags, `hound_water` as the ocean bank, swim speed 3.5; the pet tag and `idle`. |
| `replay-idle` (60) | A player at 25 | Wanders toward the player. |
| `replay-chase` (61), `replay-attacked` (62), `replay-attack` (73), `replay-attackother` (63) | As the moonhound | The same graph path under `houndbrain`; `onattackother` shares the target. |
| `replay-eat` (64) / `replay-eat-gone` (65) | Meat at 2 / removed before the bite | `EAT` commits 18 ticks after `eat`, then `eat_chewing`, `eat_pst` / fails, `eat_pst` directly. |
| `replay-chomp` (66) / `replay-chomp-gone` (67) | A corpse at 8, then 1.5 / removed | `chomp_pre` → `chomp_loop`, `chomped` pushed at frame 16, bitten again from the loop / `chomp_pst`. |
| `replay-follow` (68), `replay-leader-far` (69), `replay-startfollowing` (74) | A leader | Follow and face; no retarget further than `HOUND_FOLLOWER_AGGRO_DIST`; `RestoreLeader` .2 s after the leader is lost. |
| `replay-home` (70) / `replay-pet` (71) | A home at 45 / a pet at night | The home leash / stands still, `ShouldSleep` true. |
| `replay-hop` (72) | Open sea, then land | `hound_water` and `swimming`; `hop_antic` → `hop_pre` → `hop_pst`, back on land. |

`clipsNotInBank` names the clips of the inapplicable states, the corpse states and, as `hound_basic.zip` lacks them, the
hop states of the `hound_water` bank. The dynamic clips are `idle` with `playanim` (`atk_pst`, `scared_pst`), `reanimate`
with `data.anim` (`atk_reanimate` or `death`), which `prefabs/gargoyles.lua` passes, and the corpse builders of `AddCorpseStates`.

Not replayed: `dohowl` and `SpawnHound` (SGhound 15–19, 50–58, 126–142), which the warglet's section replays, the corpse handover
(33–37, needs `corpsepersistmanager`), being asleep on `startle` and `heardwhistle` (71–72, 83–85), `forcesleep`, the
avoid-fence behaviour, `HalloweenMoonMutate`, and `moonbeastspawner.lua`, which has a file scaffold but no prefab of
its own. `--unexecuted` covers the construction phase of `hound.lua` only, so it still lists the callbacks replays run.

## Firehound

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab hound --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab hound --check
for option in "" --unexecuted --declarations --replay --check; do
  pnpm extract:lua --prefab firehound $option
done
for fn in fnfire DoFireExplosion fnfiredrop OnSpawnedFromHaunt OnNewTarget; do
  pnpm extract:lua --prefab firehound --scaffold "$fn" --state-drafts
done
for fn in MakeHauntableChangePrefab DoChangePrefab; do
  pnpm extract:lua --scaffold "standardcomponents.lua#$fn" --state-drafts
done
for fn in ShowEyeFX HideEyeFX @10:29; do
  pnpm extract:lua --prefab firehound --scaffold "stategraphs/SGhound.lua#$fn" --state-drafts
done
for fn in IsFoodValid EatFoodAction GetLeader GetHome GetHomePos GetNoLeaderLeashPos GetWanderPoint ShouldStandStill; do
  pnpm extract:lua --prefab firehound --scaffold "brains/houndbrain.lua#$fn" --state-drafts
done
```

`firehound` is `fnfire` (hound.lua 643): `fncommon("hound", "hound_red_ocean", { "hound", "icehound" }, …)` with the
hound's `SGhound` and `houndbrain`, no `burnable` or `propagator`, freeze resistance 4 and the `hound_fire` loot. Its
`DoFireExplosion` (631) drops three `houndfire`, the same file's `fnfiredrop` (832), recorded by the `houndfire-*`
scenarios over three seeds. It has no skin. `--declarations` gives the signature, references and `scaffold` selector of
each of the 237 SG, brain and behaviour functions, and `--unexecuted` adds the SG, brain and behaviour ones no replay ran.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction, `OnSave`, `spawnedfromhaunt`, `death { cause: "file_load" }`, a haunt at .9 and at .1, `OnLoad({ ispet })` | Health 100, damage 30, period 2; no explosion for the loaded death; only the second haunt puffs and spawns `hound` or `icehound`. |
| `houndfire-client`, `houndfire-42` … `-44` | Construction | Inventory physics, a large fire of 6 to 12 s, lit at once. |
| `replay-idle` (60) | A player at 25 | `init` → `taunt` 0 → `idle` 40 → `run_start`; `GetWanderPoint` returns the player. |
| `replay-chase` (61) / `replay-attacked` (62) | A player at 8, then 2 / `attacked` | A second `taunt`, `run_start`, `attack`, the bite at frame 16 / `hit`, `ShareTarget(30, 5)`, `attack`. |
| `replay-eat` (64) / `replay-eat-gone` (65) | Meat at 2 / removed before the bite | `EatFoodAction` returns an `EAT` action that succeeds after `eat` / fails, `eat_pst` directly. |
| `replay-attack` (73), `replay-freeze` (77) | `doattack` / `freeze`, `onthaw`, `unfreeze` | `attack` → `idle` / `frozen` → `thaw` → `hit`, with `HideEyeFX` on each enter and `ShowEyeFX` on each exit. |
| `replay-electrocute` (78) | `electrocute` | `electrocute` → `electrocute_pst` → `idle`; nothing catches fire. |
| `replay-death` (79) | `death` | `DoFireExplosion`: `firehound_explo` once, `SpawnLootPrefab("houndfire")` three times, before `death` is entered. |

Function calls (`functionCall`) are recorded for every replay with arguments, returns, tick and order;
`packages/prefab/tests/hound.test.ts` compares them. A `step.random` of the `master` steps answers `math.random()` only:
`math.random(n)` goes on drawing from the seed, so a list index stays whole.

Not replayed for the firehound, and covered by the hound's or moonhound's replays of the same graph and brain: `startle`,
`heardwhistle`, `howl`, `chomp_*` with `SelectCarcass`'s find, `workmoonbase`, `reanimate`, sleep, run stop, the leader,
home and pet branches and the hop states. Not applicable: the `clay`, `statue` and mutation branches. Missing recorder
interface: a loaded death of the graph (SGhound 33–37) asks `GetDeathLootLevel` (commonstates.lua 366), which the replay
world does not answer; `master` runs `DoFireExplosion`'s side of it.

## Icehound

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab hound --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab hound --check
for option in "" --unexecuted --declarations --replay --check; do
  pnpm extract:lua --prefab icehound $option
done
for fn in fncold DoIceExplosion OnSpawnedFromHaunt OnNewTarget; do
  pnpm extract:lua --prefab icehound --scaffold "$fn" --state-drafts
done
for fn in MakeMediumFreezableCharacter MakeMediumBurnableCharacter; do
  pnpm extract:lua --scaffold "standardcomponents.lua#$fn" --state-drafts
done
```

Its stategraph and brain are the firehound's: the SG and brain commands of that section work with `--prefab icehound`, and
`--declarations` gives the signature, references and `scaffold` selector of each of the 237 functions.

`icehound` is `fncold` (hound.lua 688): `fncommon("hound", "hound_ice_ocean", { "firehound", "hound" }, …)` with a
`burnable` and `propagator`, no `freezable`, and the `hound_cold` loot. Its `DoIceExplosion` (666) adds `freezable` for its
shatter fx, removes it and gives every other `freezable` within 4 a coldness of 2. It has no skin: the `icehound` of the
skin tables is a profile icon.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction, `OnSave`, `spawnedfromhaunt`, `death { cause: "file_load" }`, a haunt at .9 and at .1, `OnLoad({ ispet })` | Health 100, damage 30, period 2, no `freezable`; no explosion for the loaded death; only the second haunt puffs and spawns `firehound` or `hound`. |
| `replay-idle` (60) | A player at 25 | `init` → `taunt` 0 → `idle` 40 → `run_start`; `GetWanderPoint` returns the player. |
| `replay-chase` (61) / `replay-attacked` (62) | A player at 8, then 2 / `attacked` | A second `taunt`, `run_start`, `attack`, the bite at frame 16 / `hit`, `ShareTarget(30, 5)`, `attack`. |
| `replay-eat` (64) / `replay-eat-gone` (65) | Meat at 2 / removed before the bite | `EatFoodAction` returns an `EAT` action that succeeds after `eat` / fails, `eat_pst` directly. |
| `replay-attack` (73) / `replay-electrocute` (78) | `doattack` / `electrocute` | `attack` → `idle` / `electrocute` → `electrocute_pst` → `idle`. |
| `replay-death` (79) | `death` with a `freezable` player at 3, another at 5 and an `FX` at 1 | `SpawnShatterFX`, `RemoveComponent("freezable")`, `AddColdness(2)` on the player alone, then `icehound_explo`, before `death` is entered. |

A replay entity with `freezable: true` records the `AddColdness` it is given.

`clipsNotInBank` and `dynamicClips` are the hound's: the corpse, statue, mutation, shatter and hop clips, and `idle`'s
`playanim`. `--unexecuted` lists 44 regions of `hound.lua` (construction only: the two of `DoIceExplosion` run in
`replay-death`), 91 of `SGhound` and 15 of `houndbrain`. The `frozen` and `thaw` states are not replayed: without
`freezable` nothing pushes `freeze`. What else no replay runs, what does not apply and the missing `GetDeathLootLevel` are
as for the firehound.

## Mutatedhound

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab hound --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab hound --check
for option in "" --unexecuted --declarations --replay --check; do
  pnpm extract:lua --prefab mutatedhound $option
done
for fn in fnmutated IsValidTarget retargetfn OnNewTarget LoadCorpseData; do
  pnpm extract:lua --prefab mutatedhound --scaffold "$fn" --state-drafts
done
for selector in State:startle ShowEyeFX HideEyeFX; do
  pnpm extract:lua --prefab mutatedhound --scaffold "stategraphs/SGhound.lua#$selector" --state-drafts
done
pnpm extract:lua --scaffold "standardcomponents.lua#MakeHauntablePanic" --state-drafts
```

The brain commands of the firehound's section work with `--prefab mutatedhound`, and `--declarations` gives the signature,
references and `scaffold` selector of each SG, brain and behaviour function.

`mutatedhound` is `fnmutated` (hound.lua 806): `fncommon("hound", "hound_mutated", nil, nil, "lunar_aligned", …)`, so it is
also `soulless`, a haunt panics it instead of changing it, `IsValidTarget` refuses a `mutantdominant` and `houndbrain`
skips its carcass and food nodes. It takes `sounds_mutated` after `fncommon` gave `combat` the hound's hurt sound, which
the `startle` state therefore still plays. It has no skin.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction, `OnSave`, `newcombattarget`, a haunt, `OnLoad({ ispet })` | Health 100, damage 25, period 2.5; the haunt panics and spawns nothing. |
| `replay-idle` (60) | A player at 25 | `init` → `taunt` 0 → `idle` 40 → `run_start`. |
| `replay-chase` (61) / `replay-attacked` (62) | A player at 8, then 2 / `attacked` | A second `taunt`, `run_start`, `attack` / `hit`, `ShareTarget(30, 5)`, `attack`. |
| `replay-food-ignored` (64) | Meat at 2 and a carcass at 3 | No `eat_*` and no `chomp_*` state. |
| `replay-dominant` (65) | A `mutantdominant` at 3 and a player at 8 | `IsValidTarget` refuses the nearer one; the player is taunted. |
| `replay-startle` (66) | `startle` | `startle` with `dontstarve/creatures/hound/hurt` → `idle`. |
| `replay-attack` (73) / `replay-freeze` (77) / `replay-electrocute` (78) | `doattack` / `freeze`, `onthaw`, `unfreeze` / `electrocute` | `attack` → `idle` / `frozen` → `thaw` → `hit` → `idle` / `electrocute` → `electrocute_pst` → `idle`. |
| `replay-death` (79) | `death` | `death` with the mutated voice; `nocorpse` leaves no corpse. |

`clipsNotInBank` and `dynamicClips` are the hound's. `mutated_hound_spawn` and `surprise_hound_spawn` are in
`hound_basic_transformation.zip`, which only `houndcorpse` declares (corpses_defs.lua 335): no source enters
`mutated_spawn`, and only `giftsurprise.lua` 20 enters `surprise_spawn`. `--unexecuted` lists 44 regions of `hound.lua`
(construction only), 99 of `SGhound` and 19 of `houndbrain`. `LoadCorpseData` (791) is not run: the mutation of a
`houndcorpse` calls it (commonstates.lua 2664, 2791). `save_in_foreign_childspawner` is read by childspawner.lua 690 alone.
What else no replay runs and the missing `GetDeathLootLevel` are as for the firehound.

## Warg

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab warg --check
for option in "" --unexecuted --declarations --replay --check; do
  pnpm extract:lua --prefab warg $option
done
for fn in MakeWarg RetargetFn KeepTargetFn OnAttacked NumHoundsToSpawn OnForceSleep_Normal OnVisibleFn_Normal \
  WillUnhideFn_Normal OnUnhideFn_Normal PropCreationFn_Normal CarcassCreationFn_Normal OnSpawnedForHunt_Normal OnSave \
  OnLoad GetStatus NoGooIcing OnDead SpawnHounds OnCorpseRemoved RememberFollowerCorpse ForgetFollowerCorpse; do
  pnpm extract:lua --prefab warg --scaffold "$fn" --state-drafts
done
for selector in ChooseAttack TryStagger TryHowl State:idle State:hit State:spawn_shake State:death State:attack \
  State:chomp_pre State:chomp_pre_from_loop State:chomp_pre_timeline_from_frame1 State:chomp_loop State:chomp_pst \
  State:howl @147 @161 @166 @175 @194; do
  pnpm extract:lua --prefab warg --scaffold "stategraphs/SGwarg.lua#$selector" --state-drafts
done
pnpm extract:lua --scaffold components/prophider.lua --state-drafts
pnpm extract:lua --scaffold brains/wargbrain.lua --state-drafts
# SimulateKoalefantDrops, a global of this file:
pnpm extract:lua --scaffold prefabs/koalefant.lua --state-drafts
pnpm extract:lua --prefab hound --scaffold OnStopFollowing --state-drafts
```

`prefabs/warg.lua` registers four prefabs with `MakeWarg`; this profile is the plain `warg`, with `SGwarg`, `wargbrain`,
bank `warg` and build `warg_build`, in six facings. The branches of `claywarg`, `gingerbreadwarg` and `mutatedwarg` are not
applicable: their callbacks in `warg.lua`, and in `SGwarg` the `statue`, `attack_icing`, `gingerbread_intro`,
`flamethrower_*` and `stagger_*` states. All of `clipsNotInBank` belongs to them or to the lunar rift's mutation.

The replays have `hounded: true` and `timeAlive: 10`, as the warglet's; the hounds `SummonSpawn` answers also have a
`combat`, which `howl` writes to. A scene's `push` takes the event's data as its third value.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction, `OnSave`, `death` while burning | Health 1800, damage 50, range 4, period 3; `OnDead` sets no burn time and extends the fire. |
| `replay-idle` (60) | A player at 25 | `idle`, then it wanders; no howl without a target. |
| `replay-summon` (61) / `replay-young` (62) | A player at 8, then 3 / alive for 0 s | `howl` with `SummonSpawn` at frame 10, `run_start`, `attack` / no howl before 5 s. |
| `replay-attacked` (63) / `replay-hit-doattack` (64) | `attacked` / `doattack` in the hit | `hit`, `ShareTarget(10, 10)`, `attack` / the attack waits for frame 9 of the hit. |
| `replay-howl` (65) / `replay-howl-followers` (66) / `replay-howl-busy` (67) | `dohowl` near two old players and a ghost / with two followers / during an attack | The number of hounds by the players' ages / fewer / `sg.mem.dohowl` until `idle`. |
| `replay-chomp` (68), `-gone` (69), `-again` (70) | A corpse at 1.5, removed before the bite, bitten twice | `chomped` with amount 2, four `chomp_loop` at most / `chomp_pst` at once / `chomp_pre_from_loop`, and a howl asked for ends the chewing. |
| `replay-whistle` (71), `-asleep` (72) | `heardwhistle` | Two howls that summon nobody / it wakes and drops its target. |
| `replay-spawn-shake` (74), `-sleep` (75), `-freeze` (77), `-electrocute` (78), `-death` (79) | As named | `spawn_shake` ends in `howl`; the shared states. |
| Scene `warg-howls` | A player at 8 for 260 ticks | The world's own `hounded` spawns two hounds, which follow the warg and fight for it. |
| Scenes `warg-ambushes`, `warg-stays-hidden` | `spawnedforhunt` with action `PROP` | It hides behind `koalefantcorpse_prop` and comes out at a player within 15, whom it targets / or when it is shown. |
| Scenes `warg-asleep`, `warg-feasts`, `warg-feasts-winter` | Actions `SLEEP` and `SUCCESS` | It and its hounds fall asleep / a `koalefantcorpse` with meat by the score. |
| Scene `warg-pack-dies` | A hound that follows it dies | `numfollowercorpses` is 1 until the hound is gone. |
| Scenes `warg-dies-burning`, `warg-looted` | Killed on fire / loaded with `looted` | It burns on in `death` / `SetDeathLootLevel(1)`. |

`--unexecuted` counts the construction scenarios for `warg.lua`, so it still lists the callbacks that replays and scenes run.
Not recorded: a death on load into `corpse` (457-459) and `wargcorpse`, which only the lunar rift gives a reason to keep.

## Warglet

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab warglet --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab hound --check
for option in "" --unexecuted --declarations --replay --check; do
  pnpm extract:lua --prefab warglet $option
done
for fn in fncommon NumHoundsToSpawn retargetfn KeepTarget OnAttacked OnAttackOther OnSave OnPreLoad OnStartFollowing \
  RestoreLeader OnStopFollowing; do
  pnpm extract:lua --prefab warglet --scaffold "$fn" --state-drafts
done
for selector in TryHowl SpawnHound State:idle State:howl State:run State:death; do
  pnpm extract:lua --prefab warglet --scaffold "stategraphs/SGhound.lua#$selector" --state-drafts
done
pnpm extract:lua --scaffold brains/wargbrain.lua --state-drafts
pnpm extract:lua --scaffold 'behaviours/minperiod.lua#MinPeriod:Visit' --state-drafts
pnpm extract:lua --scaffold components/leader.lua --state-drafts
pnpm extract:lua --scaffold 'components/follower.lua#Follower:SetLeader' --state-drafts
pnpm extract:lua --scaffold components/hounded.lua --state-drafts
pnpm extract:lua --scaffold 'components/locomotor.lua#LocoMotor:OnUpdate' --state-drafts
```

`prefabs/warglet.lua` registers one prefab over its own `fncommon`, with `SGhound`, `wargbrain`, bank `hound` and build
`hound_warglet` at scale 1.5; its speeds are divided by the scale. `--declarations` lists 246 functions of the SG, the
brain and the behaviours with their signatures, references and `scaffold` selectors. `warglet` has no creature skin.
SGhound's `statue` states and the "clay" nodes of `wargbrain` (24–35, 67–68, 115–122) are not applicable.

Replay options added for it: `timeAlive` (`inst:GetTimeAlive()` when the replay starts), `hounded: true` (the world has
`components.hounded`, whose `SummonSpawn` is recorded and answers a hound whose `follower:SetLeader` is recorded as
`spawned.follower`) and `ageInDays` on a target (`age:GetAgeInDays()`).

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master` (42) | Construction, `OnSave`, both water callbacks, `newcombattarget`, a haunt, `OnPreLoad` without and with `reanimated` | Health 600, damage 40, period 2; run speed 6.667, 2.333 in the water; `max_hound_spawns` is taken only with `reanimated`. |
| `replay-idle` (60) | A player at 25 | `taunt` → `idle`; no howl without a target. |
| `replay-summon` (61) / `replay-young` (62) | A player at 8, then 2 / alive for 0 s | `taunt`, `idle`, `howl` with `SummonSpawn` at its frame 10, `run_start`, `attack` / no `howl` before 5 s. |
| `replay-attacked` (63) / `replay-attackother` (64) | `attacked` / `onattackother` | `hit`, `attack` / no transition; `ShareTarget(30, 5)` in both. |
| `replay-howl` (65) | `dohowl` twice near two old players and a ghost | Three `SummonSpawn` in the first howl, none in the second: `max_hound_spawns` is 0, which is true in Lua and still caps. |
| `replay-howl-followers` (66) | One follower, one player | Two `SummonSpawn`. |
| `replay-howl-busy` (67) | `dohowl` during `attack` | Kept in `sg.mem.dohowl` until `idle` howls; one `SummonSpawn`. |
| `replay-chomp` (68) | A corpse at 1.5 | `chomped` with amount 1.5. |
| `replay-swim` (69) / `replay-hop` (72) | Open sea / then land and sea again | `hound_water` / `hop_antic` → `hop_pre` → `hop_pst` with `splash_green` entering and leaving. |
| `replay-startfollowing` (74) | A leader found and lost | `TrackEntity`, `RestoreLeader` .2 s later. |
| `replay-sleep` (75), `replay-freeze` (77), `replay-electrocute` (78), `replay-death` (79), `replay-death-water` (80) | As the hound, the last one in the sea | The shared states; in the water `death_idle` is pushed after `death`. |

`clipsNotInBank` and `dynamicClips` are the hound's; `oceanClips` is the table of bank `hound_water`, which has the
`death_idle` and `jump_antic` that bank `hound` lacks. `--unexecuted` lists 15 regions of `warglet.lua` (construction
only; no replay runs `ShouldWakeUp`, `ShouldSleep`, `KeepTarget`, `GetReturnPos`, `DoReturn`, `OnEntitySleep` or `OnStopDay`), 87 of `SGhound` and 4 of `wargbrain`.
Not run for want of an interface: `hounded.lua` itself, which is stubbed, and a death on load (`GetDeathLootLevel`).

## Forget-me-lots weed (`weed_forgetmelots`)

```sh
pnpm extract:lua --prefab weed_forgetmelots
pnpm extract:lua --prefab weed_forgetmelots --unexecuted
pnpm extract:lua --prefab weed_forgetmelots --scaffold MakeWeed --state-drafts
pnpm extract:lua --prefab weed_forgetmelots --check
# weed_plants.lua's local functions, each by name:
for fn in ontendto call_for_reinforcements UpdateResearchStage GetResearchStage GetPlantRegistryKey ConsumeNutrients \
  TryGrowResume dig_up onburnt onignite onextinguish GetDrinkRate SetupLoot PlayStageAnim OnPickablePicked MakePickable \
  GetGrowTime MakePlantedSeed UpdateSpreading MakeFull OnTrySpread timerdone on_planted domagicgrowthfn GetStatus \
  GetDisplayName plantresearchfn OnSave OnPreLoad OnLoad; do
  pnpm extract:lua --prefab weed_forgetmelots --scaffold "$fn" --state-drafts
done
# GROWTH_STAGES (each stage's pregrowfn and fn, a table no selector names) and weed_defs.lua's ondigup and
# MakeGrowTimes come as Lua in the whole-file scaffolds:
pnpm extract:lua --scaffold prefabs/weed_plants.lua --state-drafts
pnpm extract:lua --scaffold prefabs/weed_defs.lua --state-drafts
# The components the weed adds that the project does not have yet:
pnpm extract:lua --scaffold components/farmplanttendable.lua --state-drafts
pnpm extract:lua --scaffold components/farmsoildrinker.lua --state-drafts
pnpm extract:lua --scaffold components/plantresearchable.lua --state-drafts
pnpm extract:lua --scaffold 'components/farming_manager.lua#self:CycleNutrientsAtPoint' --state-drafts
pnpm extract:lua --scaffold 'components/farming_manager.lua#self:AddSoilMoistureAtPoint' --state-drafts
```

`prefabs/weed_plants.lua` builds one prefab per `WEED_DEFS` entry with `MakeWeed`; this profile records
`weed_forgetmelots`. The other three weeds' own branches (`OnMakeFullFn`, `OnTimerDoneFn`, `extra_tags`,
`prefab_deps`, the missing `grow_time.full` of `MakeGrowTimes(…, false)`) are not applicable. The weed has no
stategraph or brain, so there is no `declarations` or `replay`: `growable` runs its own Lua (`sourceComponents`), and
the MasterSim scenarios' steps run the `GROWTH_STAGES` callbacks, the spread timer and the component callbacks.

Every MasterSim scenario lists `farming_manager` by its method names in `worldComponents`, which records
`CycleNutrientsAtPoint` and `AddSoilMoistureAtPoint`; `farmsoildrinker:GetMoistureRate` answers 0.25 and
`burnable:IsBurning` false unless a scenario says otherwise. `spawnStubs` stand in for `farm_plant_happy`,
`dirt_puff`, `farm_soil`, `ash`, the spread's new weed and `weed_forgetmelots_respawner`.

| Scenario | Steps | Expected |
| --- | --- | --- |
| `client` | none | bank and build `weed_forgetmelots`, `crop_small`, `OverrideSymbol("soil01", "farm_soil", "soil01")`, `SetDeploySmartRadius(0.5)`, `SetPhysicsRadiusOverride(0.5)`, the nine tags; returns at the pristine boundary |
| `master` (42) | construction; `GetStatus`; `ontendtofn`, its task; `on_planted` without and with `in_soil`; ignite, extinguish; save; `OnPreLoad`/`OnLoad` twice; the loaded magic task; `getdrinkratefn`; `plantresearchfn` | stage 1 `fn` plays `grow_small` → `crop_small`, grow task 422.04 s; `GROWING`; `farm_plant_happy` after 0.81 s; `seedless_to_small` → `crop_small` only without `in_soil`; ignite pauses (Cancel), extinguish resumes (422 s); first save `{}`; load sets `from_seed`, `mature`, a 2 s magic task and `magicgrowth`, saved back as `magicgrowthtime: 2`; the second load cancels it; the loaded task adds moisture `105.5`, cycles `[2, 2, 2]`, grows to `med` with `picked_to_med` (mature), tends (`TendTo`) and schedules 3.96 s; drink rate −0.0075; research key `weed_forgetmelots` |
| `master-burning` | `GetStatus` while burning | `BURNING` |
| `master-seed-43` | none | the second seed's grow time and `MakeSmallPropagator` values |
| `master-grow` (44) | `DoGrowth` ×3 with `GetStatus`; save | `med` (`grow_med`, 367.76 s, `GROWING`); `full` adds `pickable` (`SetUp(nil)`, `use_lootdropper_for_product`, `picksound`), not tendable, `grow_full`, 543.09 s, `FULL_WEED`, `mature`; `bolting` removes `pickable`, `StartTimer("spread", 2048.75)`, stops growing, `grow_bloomed` → `crop_bloomed`; each growth cycles `[2, 2, 2]`; save `{ mature: true }` |
| `master-pick` (45) | `SetStage(3)`; `onpickedfn`; `DoGrowth` | `RemoveTag("farm_plant_defender")`, `FindEntities(r 10, farm_plant_defender)`, the defender's `defend_farm_plant` `{ source, target }`; stage 1 as mature plays `grow_picked` → `crop_picked`; the next growth plays `picked_to_med` |
| `master-spread` (46) | `SetStage(4)`; `timerdone` `spread` | no soil (`FindEntities(r 5, soil)`), a tillable point at radius `1.5 + sqrt(r) * 3` (degrees passed to `math.cos`/`math.sin` as Lua does), no weed within 1.5, `CollapseSoilAtPoint`, `SpawnPrefab("weed_forgetmelots")`, `on_planted { in_soil = false, doer }`, next spread `2 × 1440 + r × 960` = 3025.64 |
| `master-spread-soil` (47) | the same, with a soil at (3, 0, 0) | the new weed at the soil, which is removed; `in_soil = true`; 3566.58 |
| `master-spread-blocked` (48) | the same, nothing tillable | three `CanTillSoilAtPoint` tries, no spawn, retry `1440 + r × 960` = 2255.30 |
| `master-dig` (49) | `SetStage(4)`; dig on `FARMING_SOIL` with `random` 0.1 | `DropLoot`, the defender search, `dirt_puff`, `farm_soil` with `breaksoil`, `ondigup`'s `CountEntities` (0) → chance 0.75 → `TryLuckRoll` succeeds → `weed_forgetmelots_respawner`; `Remove` |
| `master-dig-small` (50) | dig at stage 1 off farming soil | `DropLoot`, the defender search, `dirt_puff`, `Remove`; no soil, no respawner |
| `master-burnt` (51) | `onburnt` | `ash`, `DropLoot`, `Remove` |
| `master-magic` (52) | `domagicgrowthfn`; its follow-up task | moisture `remaining × 0.25` (96.63), a growth to `med`, `magicgrowth` and a `3 + r` task; the task grows to `full`, where the pickable ends it (`RemoveTag("magicgrowth")`) |
| `master-populating` (53) | `POPULATING`; `SetStage(2)` | `PlayAnimation("crop_med", true)` and `SetFrame(math.random(100) - 1)` from the bank's frame count |

The recorder gained, appended to existing lines: `findEntitiesCalls` (one answer list per `FindEntities` call) and
`Remove` on found entities; `TheWorld.Map:GetTileAtPoint` (`tile` names a `GROUND` tile, otherwise `INVALID`),
`CanTillSoilAtPoint` (`canTill`) and `CollapseSoilAtPoint`, both recorded; world components given as method-name
lists; `NextTime` on task handles (the delay, from time 0) for `GetTaskRemaining`; the `plantresearchable`,
`farmsoildrinker` and `farmplanttendable` stand-ins. `tools/profile/weed-forgetmelots.test.mjs` covers them.

`--unexecuted` lists, besides the other weeds' branches above:

- `SetupLoot` (104–109): `lootdropper` calls it with itself, which no step can pass. It sets the loot to the product only
  while `pickable` exists.
- `MakePlantedSeed(inst, true)` (155–157): every caller in this file passes false.
- the `small` stage's `pregrowfn` (185–189): growth never returns to stage 1 through `DoGrowth` (bolting stops it).
- `magic_growth_delay` (361–365): set by the caller of `domagicgrowthfn` outside this file.
- `GetDisplayName` (412–425): client UI, which needs `ThePlayer` and `ThePlantRegistry`.

`clipsNotInBank` is `{}`. `dynamicClips` are `PlayStageAnim`'s `"crop_"..anim` and `"grow_"..anim` (Lua 113–120), whose
values `small`, `med`, `full`, `bloomed` and `picked` the scenarios play; the bank's 14 clips have one facing.
`picked` and `dug` are never played.

## Weather pain (`staff_tornado`) and its tornado (`tornado`)

```sh
python3 packages/prefab/scripts/import-ground-items.py --check
for prefab in staff_tornado tornado; do
  pnpm extract:lua --prefab $prefab
  pnpm extract:lua --prefab $prefab --unexecuted
  pnpm extract:lua --prefab $prefab --check
done
pnpm extract:lua --prefab tornado --declarations
pnpm extract:lua --prefab tornado --replay
pnpm extract:lua --scaffold prefabs/staff_tornado.lua --state-drafts
pnpm extract:lua --scaffold stategraphs/SGtornado.lua --state-drafts
pnpm extract:lua --scaffold brains/tornadobrain.lua --state-drafts
# The player's cast, which the staff's quickcast tag selects:
pnpm extract:lua --scaffold 'stategraphs/SGwilson.lua#State:quickcastspell' --state-drafts
```

`prefabs/staff_tornado.lua` registers both. The staff (`staff_fn`) has no stategraph or brain, so `--declarations` and
`--replay` apply only to the `tornado` its spell spawns: `SGtornado` and `brains/tornadobrain.lua`. The two profiles
split the file, so each lists the other's functions as unexecuted.

| `staff_tornado` scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | not MasterSim | bank, build and `idle`, the tags `nopunch` and `quickcast`, the `med` float with bank swap `-20` |
| `master` | skins, equip and unequip | 15 uses removed by `inst.Remove`, the four spellcaster flags, the haunt launch; the skin `tornado_stick_crow` sets `linked_skinname` `tornado_crow` |
| `master-skinned-floating` | the real floater | `floating_items` `left` with `swap_spear` from the skin, and both ripples |
| `cast-player` | a player holds it, skinned | `SpawnPrefab("tornado", "tornado_crow", 7)`, the caster, 0.15 of the way to the target at y 0, location `target`, `overridepkname` / `overridepkpet`, one use |
| `cast-creature`, `cast-unheld` | another holder, none | the same without a skin; `WINDSTAFF_CASTER_ISPLAYER` false and no kill name |

The staff writes `spelltype = "SCIENCE"` on the instance, not on its spellcaster, so it restricts no caster;
`spellcaster.castingstate` is read nowhere.

| `tornado` scenario | Steps (ticks of 1/30 s) | States and results |
| --- | --- | --- |
| `client` | none | `SetFinalOffset(2)`, `tornado_pre` then `tornado_loop`, the `spinLoop` sound; no tags |
| `master` | skins | knownlocations, locomotor 8.25 / 25, `persists = false`, the 5 s life; the skin `tornado_crow` replaces the build |
| `master-duration` | `SetDuration(2)`, its task | `despawn` |
| `replay-chase` | target 10 away; `animqueueover` at 12 and 20; target 0.5 away at 28 | `empty` → `spawn` and at once `run_start` (Play `tornado_pre`, Push `tornado_loop`), `run`, `run`, `run_stop`, then Wander's `walk` and `idle` |
| `replay-wander` | no target | Leash fails; Wander walks and waits |
| `replay-wander-home` | target 2.5 away | inside the leash's 3, outside the wander's 2: `GoToPoint` home, walking |
| `replay-spawn` | `spawn`, walking; `animover`; `animqueueover`; stop | `walk`, `walk`, `walk_stop`, `idle`, `idle` |
| `replay-lifetime` | `SetDuration(2)`, at 10 `SetDuration(1)` | the first task is cancelled; `despawn` (`tornado_pst`) at 40, `Remove` on `animover` |
| `replay-destroy-player` | a player's tornado walks into a crowd | hits at `walk`'s frames 0 and 5: 7 `"wind"` damage; no player or `possessedbody`; `SuggestTarget(caster)` for what lives and is no loyal follower of the caster; `collapse_small` and `WorkedBy(inst, 2)` on CHOP, DIG, HAMMER and MINE work |
| `replay-destroy-pvp` | the same with PvP, one hit in `idle` | players take 7 × `PVP_DAMAGE_MOD` = 3.5, possessed bodies 7 |
| `replay-destroy-creature`, `replay-destroy-unowned` | a pig's tornado, no caster | players take 7; the caster itself is skipped; without a caster nothing gets a target |
| `replay-destroy-run` | running past a tree | `run_start`, `run` and `run_stop` hit only at frame 5 |

`target.struck` gives a replay target what `destroystuff` reads: `combat` (`canBeAttacked`, `dies`, `removed`), `follower`
(`leader`, `keepleaderonattacked`) and `work` (`action`, `left`), recording `GetAttacked`, `SuggestTarget` and
`WorkedBy`. `replay.sortOneOf` sorts a query's one-of tags, which `SGtornado.lua` collects with `pairs`.

`--unexecuted` lists no region of SGtornado, `tornadobrain.lua` or the two prefabs. What remains is `Leash:DBString` and
`Wander`'s debug text, aquatic movement, `ignore_walls`, the second search and the fallback for no walkable offset, a
direction callback, `no_wait_time`, and a walk that stops early: `tornadobrain.lua` passes none of those options, and the
replay's ground is all walkable. Both clip audits are empty (`clipsNotInBank` `{}`, `dynamicClips` `[]`); every clip is
drawn with one facing. `fans.lua` also spawns `tornado`, with `SetDuration`; the fan has no profile.

## Thulecite club (`ruins_bat`) and its shadow tentacle (`shadowtentacle`)

```sh
python3 packages/prefab/scripts/import-ground-items.py --check
python3 packages/prefab/scripts/import-rocks.py --prefab shadowtentacle --check
for prefab in ruins_bat shadowtentacle; do
  pnpm extract:lua --prefab $prefab
  pnpm extract:lua --prefab $prefab --unexecuted
  pnpm extract:lua --prefab $prefab --check
done
pnpm extract:lua --prefab shadowtentacle --declarations
pnpm extract:lua --prefab shadowtentacle --replay
pnpm extract:lua --scaffold prefabs/ruins_bat.lua --state-drafts
pnpm extract:lua --scaffold prefabs/shadowtentacle.lua --state-drafts
pnpm extract:lua --scaffold stategraphs/SGshadowtentacle.lua --state-drafts
```

The club has no stategraph or brain, so `--declarations` and `--replay` apply only to the `shadowtentacle` its
`onattack` spawns, which has `SGshadowtentacle` and no brain.

| `ruins_bat` scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | not MasterSim | bank `ruins_bat`, build `swap_ruins_bat`, `idle` once; no floater |
| `master` | skins, equip and unequip | 59.5 damage, 200 uses removed by `inst.Remove`, speed × 1.1, shadow level 2, `SetSinks(true)`, the haunt launch |
| `master-skinned` | equipped as `ruins_bat_heavy` | the skin's swap symbol, `equipskinneditem` and `unequipskinneditem` |
| `attack` | `math.random()` 0.2, a target | both sounds, the tentacle 2 from the target at y 0, its `owner`, `combat:SetTarget(target)` |
| `attack-no-luck` | 0.201 | nothing: the roll passes the chance of 0.2 |
| `attack-removed`, `attack-untargeted` | an invalid target, none | the tentacle 2 from the owner, `SetTarget(nil)` |
| `attack-deflected` | the first point is near a hole | the second angle tried |
| `attack-holes`, `attack-no-ground` | all three points near holes, no ground | nothing |

| `shadowtentacle` scenario | Steps (ticks of 1/30 s) | States and results |
| --- | --- | --- |
| `client`, `master` | none | `idle` looping at scale 0.5 and half alpha; health 500, 34 damage at range 2 every 2 s, `persists = false` |
| `master-expired` | the keep-target callback, the 9 s task | `true`; `inst.Remove` |
| `replay-attack` | target 2 away; 24 ticks; `animover`; 20 ticks; `animqueueover`; `animover` | `taunt` at 1, `attack_pre` at 24, `attack` at 25, `DoAttack` at 33 and 43 (frames 7 and 17), each handing the pig's aggro to `owner`; `attack_post` at 45, `Remove` at 46 |
| `replay-attack-other`, `-ally`, `-wall`, `-unowned` | the target fights another, may not target the owner, has no combat; no owner | the same hits, no `SetTarget` |
| `replay-attack-lost` | the target dropped between the hits | the second `DoAttack` without a target |
| `replay-taunt-lost` | target 2.1 away, dropped at 42 | `TryAttack` fails every tick from 24; `animover` leaves `taunt` only without a target |
| `replay-idle` | no target | stays in `idle` |
| `replay-death` | `death` | `death`, the collision mask cleared; no removal by the graph |
| `replay-frozen` | `freeze`; `frozen` entered by name; `onthaw`; `unfreeze` | `freeze` has no handler; `frozen`, `thaw`, `idle` |

Shared recorder additions: `registeredCallback` takes `args`; `target:x,y,z` answers `IsValid`, and `removed:x,y,z` is
such an entity that is no longer valid; a scenario's `holes` lists `Map:IsPointNearHole`'s answers; a replay target's
`aggro` (`self`, `canTarget`) is a combat component whose `SetTarget` is recorded. `held-item.mjs` reads an item without
a floater, whose catalog row then has `sinks`.

`--unexecuted` lists nothing for `ruins_bat`. For `shadowtentacle` it lists the branches of
`CommonStates.AddFrozenStates` (`commonstates.lua:1277-1325`) for a locomotor, for no freezable, and for a thaw that
is already due; `SGshadowtentacle.lua` has no `freeze` handler, so nothing enters those states in the game. Both clip
audits are empty.

## Giant potato (`potato_oversized`)

One profile records `potato_oversized` and `potato_oversized_rotten` of `prefabs/veggies.lua`; the commands, scenarios and gaps
are in [the port checklist](../profile/potato-oversized-port.md). A scenario query answering `tagged:<tag>,...` returns an
entity with those tags, such as an item's `GetGrandOwner`.

## Eyebrella (`eyebrellahat`)

The profile records `eyebrellahat` of `prefabs/hats.lua`; the commands, scenarios, functions and gaps are in
[the port checklist](../profile/eyebrellahat-port.md). `equip.player` makes the wearer a player with a `DynamicShadow`.

## Horticulture book (`book_horticulture`)

One profile records `book_horticulture`, `book_horticulture_spell` and `fx_plants_small_under_book` of `prefabs/books.lua`; the
commands, scenarios and gaps are in [the port checklist](../profile/book-horticulture-port.md). A `findEntities` entry takes
`components: { name: { fields, returns } }`: components with these fields, whose methods in `returns` answer the given
values and are recorded.

## Farm plants (`farm_plants`)

One profile records all fifteen prefabs of `prefabs/farm_plants.lua`; the commands, scenarios, functions and gaps are in
[farm-plants-port.md](../profile/farm-plants-port.md). `tools/profile/farm-plants.test.mjs` covers the recorder additions,
which are appended to existing lines:

- `worldReturns: { Method: value }`: the answer of a method-name `worldComponents` stand-in, for every component that has it.
- `tilePlants: n`: `TheWorld.Map:GetEntitiesOnTileAtPoint` answers with `n` `farm_plant` entities.
- `removeInvalidates: true`: `inst:IsValid()` is false after the entity's own `Remove`.
- `sortedChoices: true`: `weighted_random_choice` draws in key order and is recorded with its pick, since `pairs()` order
  differs between runs. `c_sel` answers nil.
- Found entities take `burning` and `lightRadius`, and answer `GetDistanceSqToPoint`.

## Deadly brightshade (`lunarthrall_plant`)

```bash
python3 packages/prefab/scripts/import-rocks.py --prefab lunarthrall_plant --check
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab lunarthrall_plant
pnpm extract:lua --prefab lunarthrall_plant --declarations
pnpm extract:lua --prefab lunarthrall_plant --replay
pnpm extract:lua --prefab lunarthrall_plant --unexecuted
pnpm extract:lua --prefab lunarthrall_plant --scaffold fn --state-drafts
pnpm extract:lua --prefab lunarthrall_plant --scaffold Retarget --state-drafts
pnpm extract:lua --scaffold prefabs/lunarthrall_plant.lua --state-drafts --unported vinefn,vineendfn,ChooseAction,removetail,setweakstate,makeweak,OnWeakVineAttacked,vine_onremoveentity
pnpm extract:lua --scaffold stategraphs/SGlunarthrall_plant.lua --state-drafts
pnpm extract:lua --prefab lunarthrall_plant --scaffold 'stategraphs/SGlunarthrall_plant.lua#State:attack'
pnpm extract:lua --scaffold components/colouradder.lua --state-drafts
pnpm extract:lua --prefab lunarthrall_plant --check
```

`Prefab("lunarthrall_plant", fn, …)` (`prefabs/lunarthrall_plant.lua:863`) sets `SGlunarthrall_plant` and no brain, and has
no skin. `fn` creates the `gestalt_fx` flame (`CreateFlame`, not on a dedicated server) and, on the server, spawns
`lunarthrall_plant_back` (`spawnback`); both are recorded. `lunarthrall_plant_vine` and `lunarthrall_plant_vine_end`
have a profile of their own, below: here `replay.thrall` stands in for the vine at `Retarget`, `vinekilled` and the graph. `infest` is called by
`lunarthrall_plantspawner.lua` and `OnLoadPostPass`.

`clip-scan.mjs` follows `inst:customPlayAnimation(clip)`: a wrapper of the prefab file assigned to an `inst` field counts as
a play at each call of that method in the graph, on `inst` and on `inst.back`. `tools/profile/lunarthrall-plant.test.mjs`
covers `replay.thrall`.

| Scenario | Input | Expected |
| --- | --- | --- |
| `client`, `client-back` | constructors without MasterSim | front `idle_med` loop, FinalOffset 1, minimap priority 5, the flame; back `idle_med` loop, tag `fx` |
| `master`, `master-seed-1..3`, `dedicated` | five seeds | tint in .6–1 on both parts; `SetScale(-1, 1)` on both in some; no flame on the dedicated server |
| `replay-idle` (declarations) | 40 ticks, animover | `idle` → `idle` |
| `replay-infest-short` / `-med` / `-tall` | bush 1.5 / 3 / 5 high; short also `playSpawnAnimation`; tall through `OnLoadPostPass`, then `death` | `targetsize`, `idle_<size>` on both parts, `NOCLICK`, growable paused and resumed; `spawn` (frame 50 clears `noelectrocute`); `DropLoot`, `death_tall`, `Remove` at animover |
| `replay-attacked` | hit, second attacker, `targetswitched` stopped, hit again | `hit` → `attack`; the player is struck once over frames 4, 5, 6 and knocked back; the second attacker is a target only without the timer |
| `replay-vine`, `replay-vine-removed` | target 10 away; vine killed / removed alive | vine at tick 15, 2 units out, `ChooseAction` next tick; killed: `tired_pre`, `tired`, `tired_wake` after 5.5 s, `attack` after 4 s, new vine; removed: new vine at the next retarget |
| `replay-tired-hit` | hits while tired and waking | `tired_hit_med`, back to `tired` / `tired_wake` |
| `replay-crowded`, `replay-two-near`, `replay-ocean`, `replay-no-targeting` | 3 or 2 plants on the target; sea; `no_targeting` | no vine, except with 2 plants |
| `replay-frozen`, `-frozen-vine`, `-frozen-broken`, `-frozen-tired` | `freeze`, `onthaw`, `unfreeze` | `frozen` → `thaw` → `hit` → `attack`, `swap_frozen` on both parts; the vine enters `sync_frozen`, `sync_thaw`, `hit`; freezing cancels the rest and gives the vine back |
| `replay-electrocute`, `-synced`, `-tired`, `replay-electric-hit` | `electrocute`; electric `attacked`, then `freeze` | `shock_loop_med` for .4 s, ignites unless `noburn`, `shock_pst_med` cut by `attack`; synced returns to `idle`; tired and waking return to `tired` / `tired_wake`; the vine gets `electrocute` with `synced` |
| `replay-death` | burning, with a vine | `killvines` runs before the SG handler: `vinekilled` still sees the health alive in the replay and enters `tired_pre`, `OnDeath` then cancels the resttask, and `death` (`death_med`) follows on the next tick; back tinted .2, `Remove` |
| `replay-keep-target` | targets at 21, 23 and dead | true, false, false |

The clip tables of both banks have one facing. `clipsNotInBank` lists `shock_loop` and `shock_pst`
(`SGlunarthrall_plant.lua:390`), the defaults of `AddElectrocuteStates`; the graph passes functions instead, the two
`dynamicClips`. The config checks that every clip the replays play is in its bank.

Not run, in scope:

| Region | Why |
| --- | --- |
| `lunarthrall_plant.lua` 39–44 `customPushAnimation` | Nothing calls it. |
| `lunarthrall_plant.lua` 50–51 | `customSetRandomFrame` runs before `spawnback`, so `inst.back` is nil. |
| `lunarthrall_plant.lua` 55–67 | The client's highlight list of the back. |
| `lunarthrall_plant.lua` 302–309 `vine_addcoldness` | The redirect the real vine's freezable calls. |
| `SGlunarthrall_plant.lua` 15–21, 33–34, 40–44 | `DoAOEAttack` is called with `dist` 0; a mounted target; `strengthmult` above .8 needs `dist`. |
| `SGlunarthrall_plant.lua` 137–138 | `hit` stays only when tired or waking. |
| `SGlunarthrall_plant.lua` 280–299 `tired_pst` | No state or prefab enters it. |
| `SGlunarthrall_plant.lua` 310–316, 359–360 | Ice gone or already thawing when the state is entered. |

The other functions of the prefab file that `--unexecuted` lists before the graph regions run in the replays, which that list
does not count, or belong to the two vine prefabs.

## Deadly brightshade's vines (`lunarthrall_plant_vine_end`, `lunarthrall_plant_vine`)

```bash
python3 packages/prefab/scripts/import-rocks.py --prefab lunarthrall_plant_vine_end --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab lunarthrall_plant_vine --check
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab lunarthrall_plant_vine_end
pnpm extract:lua --prefab lunarthrall_plant_vine_end --declarations
pnpm extract:lua --prefab lunarthrall_plant_vine_end --replay
pnpm extract:lua --prefab lunarthrall_plant_vine_end --unexecuted
pnpm extract:lua --prefab lunarthrall_plant_vine_end --scaffold ChooseAction --state-drafts
pnpm extract:lua --prefab lunarthrall_plant_vine_end --scaffold 'stategraphs/SGlunarthrall_plant_vine.lua#State:nub_spawn'
pnpm extract:lua --prefab lunarthrall_plant_vine_end --check
```

`vineendfn` and `vinefn` (`prefabs/lunarthrall_plant.lua:768`, `:581`) share `SGlunarthrall_plant_vine`. Neither has a brain,
a skin or a save record. One profile holds both; the scenarios of the nub set `prefab: 'lunarthrall_plant_vine'`. The vine
stands at the origin and `math.random()` is .5. `tools/profile/lunarthrall-vine.test.mjs` covers `replay.vine`.

| Scenario | Input | Expected |
| --- | --- | --- |
| `client`, `client-nub` | constructors without MasterSim | `idle` loop, six facings, scale 1.2, FinalOffset 1; the nub `fx`, `NOCLICK` |
| `master`, `master-nub` | two seeds | components, health 200, damage 65 and 10 planar, freezable and burnable; the nub has no health |
| `replay-attack` (declarations) | target 2.5 away, another at 3.5, a third at 5 | `emerge`, `idle`, `attack` striking those in reach at frame 17, `idle` until `attack_cooldown` ends, `attack` |
| `replay-chase` | target 10 away, two items at the vine | three nubs, the second one weak, then `emerge`; the item without `nobounce` is launched |
| `replay-retreat` | target 40 away | seven nubs, `emerge`, two seconds later `retract`, then back nub by nub and `Remove` |
| `replay-return`, `replay-no-target`, `replay-ocean` | target removed; none; sea | back and `Remove`; `Remove` at once; no nub, `emerge` |
| `replay-hit` | struck while the plant is frozen | `hit`, mode `avoid` for 2.5 s, `Unfreeze` on the plant |
| `replay-frozen`, `replay-frozen-broken` | `sync_frozen`, `sync_thaw`, `hit` | the weak nub follows and is hit; the other only shatters |
| `replay-electrocute`, `-synced` | `electrocute` | the nubs and the plant are shocked with `synced`; a synced shock is not sent back to the plant |
| `replay-death`, `replay-death-by-nub` | health 0; `indirectdamage` the weak nub | `death`; `death2`, and that nub enters `death`; the nubs erode .1 s apart |
| `replay-removed` | `onremove` | `vineremoved`, the nubs erode |
| `replay-nub`, `replay-weak-nub` | the nub's own graph | `nub_forward`, `nub_reverse`; weak: `hit_arch`, ice, shock, `death` |

`clipsNotInBank` lists per bank the clips only the other one has: `hit_arch` is played while the vine is weak and so on
`lunarthrall_plant_vine_big`; `atk`, `breach_*`, `death2` and `hit` while it is not. The config checks that every clip the
replays play is in one of the two.

Not run, in scope:

| Region | Why |
| --- | --- |
| `SGlunarthrall_plant_vine.lua` 3–10 `nub_addcoldness`, `lunarthrall_plant.lua` 536–545 `redirect` | The nub's freezable and health are recorded, not run. |
| `SGlunarthrall_plant_vine.lua` 72–74 | The vine has no `tintcolor` in the replays. |
| `SGlunarthrall_plant_vine.lua` 122–123, 250–251 | An electric attack; a burning vine drawing back. |
| `SGlunarthrall_plant_vine.lua` 212–213, 396–397, 490–491 | A weak vine coming up; `nub_spawn` and `nub_retract` without and with a position, which nothing passes. |
| `SGlunarthrall_plant_vine.lua` 581–582 | A nub that is not weak is `noattack` and has no `setweakstate`. |

The functions and branches `--unexecuted` lists besides these run in the replays, which that list does not count.
## Nightmare fissures (`fissure`, `fissure_lower`, `fissure_grottowar`)

```sh
python3 packages/prefab/scripts/import-rocks.py --check
pnpm extract:lua --prefab fissure
pnpm extract:lua --prefab fissure --unexecuted
pnpm extract:lua --scaffold prefabs/nightmarefissure.lua --state-drafts
pnpm extract:lua --prefab fissure --scaffold OnReleasedFromControl --state-drafts
pnpm extract:lua --scaffold 'components/childspawner.lua#ChildSpawner:GetChildPrefab' --state-drafts
pnpm extract:lua --prefab fissure --check
```

`fissure-config.mjs` records the three `Make(name, build, lightcolour, fxname, masterinit)` prefabs of
`prefabs/nightmarefissure.lua` in one snapshot, with `prefabs/nightmarelightfx.lua` for their `inst.fx` children; every
function of the file has a scaffold by its Lua name. The file calls neither `SetStateGraph` nor `SetBrain`, and
`stategraphs/SGfissure.lua` is loaded by nothing, so there is nothing for `--declarations` or `--replay`: the state machine
is the file's `states` table, which the scenarios' `steps` drive. The config fails if a stategraph or brain appears. There
are no skins.

| Scenario | Input | Expected |
| --- | --- | --- |
| `client`, `fissure_lower-client`, `fissure_grottowar-client` | constructors without MasterSim; `lightdirty` | bank and build, `idle_closed` not looping, final offset 1, radius 1, tags `blocker` and `okayforarena`, light colour, intensity and falloff 0.9 |
| `master` (seed 42, calm) | save; two children outside; `warn`, `wild`, `dawn`, `calm`, each with its delayed task and a light frame; `GetRareChildFn` at 0.4 and 0.41 | delay `random * 2` s. `open_1`; `open_2` then `idle_open`; `close_1`; `close_2` then `idle_closed`, on both parts. Radius 2, 5, 2, 0. Wild and dawn `StartSpawning` / `StopRegen`; calm `StopSpawning` / `StartRegen` and kills the child that has the components. `ruinsnightmare`, then `nightmarebeak` |
| `master-replaced-phase` | `wild` then `dawn` before the task | the first task is cancelled; only `close_1` |
| `master-wild`, `master-dawn` | constructor in that phase; sleep, wake | the instant clip (`idle_open`, `close_1`); the loop stops asleep and restarts awake |
| `master-asleep` | asleep, `wild`, `calm` | both at once, without a task or a sound |
| `master-sleep-pending` | `wild`, then sleep before its task; wake | the task is cancelled and `wild` shown instantly; `UnregisterFissure`, `RegisterFissure` |
| `master-controlled` | `controlled` from calm; `animover` before and at `idle_open_rift`; dreadstone grown and mined; release | pushes `open_1`, `open_2`, `idle_open`, `idle_open_rift` (looping; the fx has no such clip); red light and fx, stack symbols hidden, four symbol light overrides; `OnFissureAnimationsFinished` once; work 6 and `dreadstone_spawn_fx`, the stack after 7 frames; three `dreadstone`, `OnFissureMinedFinished`; release plays `open_2` on its own bank at once, then calm pushes `close_1`, `close_2`, `idle_closed` |
| `master-controlled-warn`, `-wild`, `-dawn` | the same from each phase, with the dreadstone still standing | from wild only `idle_open_rift` is pushed; the release plays `shadowrock_down` and waits 7 frames |
| `master-controlled-load` | asleep, `GetControlledFissure() == inst`; `controlled` instantly, `OnDreadstoneMineCooldown(true)`, `calm`, release | `idle_open_rift` looping with `open_2` on the fx; the stack at once without `SetWorkLeft`; every phase becomes an instant `controlled` |
| `master-temp` | `MakeTempFissure`, save, `wild`, `controlled`, release | calm; save `{ temp: true }`; `wild` shows calm; the release listens to `animqueueover` with `ErodeAway`, clears `persists`, both wake callbacks and the watcher, and `UnregisterFissure` |
| `master-temp-sleep`, `master-preload` | `OnPreLoad` with `temp`; with an older save's child timers; with nothing | `MakeTempFissure`; sleeping shows calm; the older timers become a `worldsettingstimer` record |
| `master-rift` | `riftspawner:IsShadowPortalActive()`; `GetRareChildFn` at 0.9 and 0.91 | the rift chance: `ruinsnightmare`, then `nightmarebeak` |
| `master-disabled` | `NIGHTMAREFISSURE_ENABLED = false` | `childreninside = 0` |
| `fissure_lower-master` | instant `controlled`, release | plays on `nightmare_crack_upper`, and returns to `nightmare_crack_ruins` |
| `fissure_grottowar-master` | sleep, wake; `grottowar_onchildspawned(inst, child)` | no lootdropper, workable or manager calls; the child remembers `war_home` |

`--unexecuted` lists one branch, `spawnchildren`'s `if inst._nofissurechildren` (lines 70-71). The source cannot reach it:
`OnNightmarePhaseChanged` sets the flag only with the phase `controlled`, whose state calls `killchildren`.

The schema carries the three rows, the clip tables of the six banks with `clipsNotInBank` `{}` and `dynamicClips` `[]`, the
light, childspawner, timers, workable, controlled look and dreadstone settings. `idle_open_rift` is in
`nightmare_crack_upper` alone, which `controlled` switches to; the config checks each play against the bank it is made on.

`tools/profile/fissure.test.mjs` covers the recorder additions, which are appended to existing lines:

- `worldReturns: { Method: 'self' }`: the stand-in answers with the recorded entity.
- `{ currentAnimation: clip }` step: the clip a queue has reached, for `AnimState:IsCurrentAnimation`.
- `{ childrenOutside: [[component, ...], ...] }` step: `childspawner.childrenoutside` holds one child per component list.

## Mole hat (`molehat`)

```sh
pnpm extract:lua --prefab molehat
pnpm extract:lua --prefab molehat --unexecuted
pnpm extract:lua --prefab molehat --scaffold 'prefabs/hats.lua#fns.mole' --state-drafts
pnpm extract:lua --prefab molehat --scaffold mole_custom_init --state-drafts
pnpm extract:lua --prefab molehat --scaffold mole_turnon --state-drafts
pnpm extract:lua --prefab molehat --scaffold mole_turnoff --state-drafts
pnpm extract:lua --prefab molehat --scaffold mole_onequip --state-drafts
pnpm extract:lua --prefab molehat --scaffold mole_onunequip --state-drafts
pnpm extract:lua --prefab molehat --scaffold mole_perish --state-drafts
pnpm extract:lua --scaffold components/playervision.lua --state-drafts
pnpm extract:lua --prefab molehat --check
```

`prefabs/hats.lua` registers `molehat` through `MakeHat("mole")` (7531), whose `fn` is `fns.mole` (1821):
`simple(mole_custom_init)`, then `equippable:SetOnEquip(mole_onequip)` / `SetOnUnequip(mole_onunequip)` and a
`fueled` component. The rest of `hats.lua` is other hats and not applicable; the shared `simple`, `_base_onequip`,
`_onequip` and `_onunequip` are checked through the mole callbacks. The hat has no stategraph, brain or children, so
there are no `--declarations` or `--replay`. Its art, `anim/hat_mole.zip`, and both skins are already mirrored by
`import-hats.py`.

The night vision is not the hat's: `mole_custom_init` adds the `nightvision` tag, and `components/playervision.lua`
`OnEquipChanged` (41-48) turns the wearer's `nightvision` on while any equipped item has that tag. `UpdateCCTable`
(172-191) then pushes `ccoverrides` with `NIGHTVISION_COLOURCUBES` (9-15: `mole_vision_off_cc.tex` by day and full
moon, `mole_vision_on_cc.tex` at dusk and night) and `ccphasefn` with `NIGHTVISION_PHASEFN` (17-22: blend time 0.25,
no phase events), which `colourcube.lua` blends to. The TS port fills the last `--scaffold` command above in
`packages/componets/src/playervision.ts` (ghost and night vision only), and both `mole_vision_*_cc.tex` cubes are
mirrored under `public/dst/data/images/colour_cubes`.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | Bank `molehat`, build `hat_mole`, `anim` once; tags `hat`, `nightvision`; small floater; pristine boundary. |
| `master` (42) | Skins; `equip.hat: molehat` | Equippable head; `fueled` with `WORMLIGHT` fuel, level 720 (`MOLEHAT_PERISHTIME`), first period 0.5 / 1/60 (`TURNON_FUELED_CONSUMPTION`, `TURNON_FULL_FUELED_CONSUMPTION`), accepting fuel; launch haunt (cooldown 3). Equip: `swap_hat` from `hat_mole` on the wearer, `StartConsuming`, the wearer's head layers, `moggles_on`. Unequip: the layers back, `StopConsuming`, `moggles_off`. Skins `molehat_goggles` (open-top) and `molehat_tail`. |
| `master-skinned` (42) | `molehat_goggles` equipped | `molehat_init_fn(inst, "molehat_goggles", true)` adds `open_top_hat` and replaces the equip callback with `opentop_onequip`, which starts the fuel and pushes `equipskinneditem` but never plays `moggles_on`; the unequip is still `mole_onunequip` (`moggles_off`). |
| `master-skinned-tail` (42) | `molehat_tail` equipped | Not open-top: `mole_onequip` stays, so the equip plays `moggles_on` as without a skin. |
| `master-perish` (42) | Worn (`holdsItem`, `IsEquipped` true); the `SetDepletedFn` callback | `mole_perish` finds the wearer through `inventoryitem.owner`, plays `moggles_off`, then `Remove`. |
| `master-perish-unequipped` (42) | Not worn (`IsEquipped` false); the `SetDepletedFn` callback | `Remove` only. |

`molehat.schema.ts` supplies the archive, bank, build and clip, the tags, the fuel (type, level, first period,
accepting), the two goggle sounds, the skins with whether each is open-top, and the haunt. `config()` fails generation
and `--check` when the art, tags, fuel, equip order, skin equip callbacks or perish order change. `molehat_clear_fn`
(prefabskin.lua 3709-3713) restores `simple_onequip`, not `mole_onequip`, so a hat whose skin is cleared no longer
plays `moggles_on`; no scenario clears a skin.

Coverage. Every function of the mole section (1785-1840) and of `simple()` ran. The shared equip helpers' remaining
branches belong to other hats or wearers: `skin_equip_sound` (43-44), `headbase_hat_override` (53-60), a player
wearer's head layers (`owner.isplayer`, 68-72 and 93-97) and its `skinner` (83-84), the `fullhelm` and `simple`
callbacks (106-170) and `simple_onequiptomodel` (172-176, an equip onto a mannequin). Not recorded: the fuel's own
consumption and section updates (`components/fueled.lua`), refuelling with wormlight fuel (`TAKEFUEL`), and the
playervision and colourcube reactions to the tag.

## Shadow thrall horns (`shadowthrall_horns`, "Rasp" to the shadow-aligned)

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab shadowthrall_horns --check
pnpm extract:lua --prefab shadowthrall_horns
pnpm extract:lua --prefab shadowthrall_horns --unexecuted
pnpm extract:lua --prefab shadowthrall_horns --declarations
pnpm extract:lua --prefab shadowthrall_horns --replay
pnpm extract:lua --scaffold prefabs/shadowthrall_horns.lua --state-drafts
for selector in RetargetFn KeepTargetFn OnAttacked OnNewCombatTarget OnLoadPostPass DisplayNameFn \
  GetWintersFeastOrnaments CreateFlameFx CreateFabricFx OnColourChanged fn; do
  pnpm extract:lua --prefab shadowthrall_horns --scaffold "$selector" --state-drafts
done
for selector in DoFaceplantShake ChooseAttack '@34:27' DoAOEAttack DoAOESlap DoAOEWork PlaySlapSound IsDevouring \
  DoChew DoSpitOut SetShadowScale SetSpawnShadowScale SetTeamAttackCooldown ResetTeamTarget State:idle \
  State:spawndelay State:spawn State:death State:hit State:walk_start State:walk State:walk_stop State:jump \
  State:jump_pst State:spit State:slap; do
  pnpm extract:lua --prefab shadowthrall_horns --scaffold "stategraphs/SGshadowthrall_horns.lua#$selector" --state-drafts
done
for selector in ClearStatusAilments hit_recovery_delay onattacked ondeath '@387:37' onfallinvoid DoVoidFall \
  abyss_fall.onenter '@2348:38' '@2354:44' abyss_fall.onexit abyss_drop.onenter '@2426:43' abyss_drop.onexit; do
  pnpm extract:lua --prefab shadowthrall_horns --scaffold "stategraphs/commonstates.lua#$selector" --state-drafts
done
pnpm extract:lua --scaffold brains/shadowthrall_horns_brain.lua --state-drafts
for selector in GetHome GetTarget IsTarget GetTargetPos GetFormationPos IsTheirTurnToAttack IsMyTurnToAttack \
  ShadowThrallHornsBrain:OnStart '@66:4' '@68:15'; do
  pnpm extract:lua --prefab shadowthrall_horns --scaffold "brains/shadowthrall_horns_brain.lua#$selector" --state-drafts
done
pnpm extract:lua --prefab shadowthrall_horns --check
```

`prefabs/shadowthrall_horns.lua` registers one prefab, `shadowthrall_horns`, built by `fn` with `SGshadowthrall_horns`
and `brains/shadowthrall_horns_brain.lua`. Its display name is `SHADOWTHRALL_HORNS_ALLEGIANCE` ("Rasp") for a
`player_shadow_aligned` player and `SHADOWTHRALL_HORNS` otherwise (`DisplayNameFn`); the profile's `ThePlayer` is shadow
aligned. The horns has no skins and no `OnSave`: `health`, `knownlocations` and `entitytracker` save themselves, and
`OnLoadPostPass` re-reads the team (`hands`, `wings`) from `entitytracker`. Every client builds five FX children from the
wings bank (`CreateFlameFx` following `fx_flame_swap`, `CreateFabricFx` following `fx_fabric_swapRF`, `RB`, `LF`, `LB`),
each `FX`, not persisted, not sleeping, starting its loop at a random frame (1–30), and recoloured through
`colouraddersync`'s `OnColourChanged`. The import adds `shadow_thrall_horns.zip` and `shadow_thrall_wings.zip`.

`--declarations` lists 14 states (the 12 of the SG file plus `abyss_fall` / `abyss_drop` from
`CommonStates.AddVoidFallStates` with `voiddrop = "hit"`), the events `attacked`, `death`, `doattack`, `locomote` and
`onfallinvoid` (the `CommonHandlers` of commonstates.lua), no action handler, and 155 functions: 96 of the SG file, 21
commonstates.lua helpers, 10 of the brain and the `ChaseAndAttack`, `FaceEntity`, `Leash` and `Wander` methods. The
brain runs every node in the replays. Not applicable or not replayed:

- `DoAOEAttack` / `DoAOEWork` with `dist ~= 0` (SGshadowthrall_horns 53–56, 143–146): every caller passes 0.
- `DoAOEAttack`'s rider branch (69–70): a mounted target's mount is not modelled. Port it from the source.
- `jump`'s frame 41 (629–632): the `jump` clip has 39 frames, so `animover` leaves first.
- `jump`'s impassable check (590–591): the replay over the ocean runs it (speed 1.5), but the line hook credits 590.
- commonstates.lua: the electrocute helpers (143–276, 299–300), corpse states (373–374), freezable / pinnable (8–12),
  `hit_recovery_delay`'s projectile and cooldown branches (101–138), the run locomote branch (398–399), the void fall
  teleport and `fallinvoid` clip (2321–2336), sleeping in the abyss (2348–2356), `herdmember` (2379–2380) and the
  `voiddrop` table / sleep branches (2401–2413): none applies to the horns.
- The behaviour branches `--unexecuted` lists (ChaseAndAttack give-up, ocean and lost target; Wander's aquatic, wall and
  direction-function branches; FaceEntity's alert and timeout; Leash's `DBString`): the brain does not pass them.

`clipsNotInBank` lists `sleep_loop` and `sleep_pst` (AddVoidFallStates' default `voiddrop`, which the horns replaces),
and `dynamicClips` is that same table's `v` (commonstates via SG:808). `fx_flame` and `fx_fabric` are in the wings bank
(30 frames each, one facing) and are checked there. The horns bank is four-faced; `slap` has all eight facings, as
`slap` switches to `SetEightFaced` and back. Frame counts: `appear` 78, `death` 58, `hit` 15, `idle` 41, `jump` 39,
`jump_pst` 20, `slap` 60, `spit` 74, `walk_loop` 23, `walk_pst` 17, `scrapbook` 41, `ta` 3.

The replays put the horns at the origin with `random: 0.5`, the source combat (range and hit range 6), and
`CalcDamage` 20 (its second return, `spdamage`, is not modelled).

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client; `displaynamefn` captured; `OnColourChanged(.5, .25, 0, 1)` | Physics radius override 2.5, mass 1000, capsule 2.5 × 1, shadow 5 × 2.5, four-faced, tags `monster`, `hostile`, `scarytoprey`, `shadowthrall`, `shadow_aligned`, `idle` loop, light overrides `fx_red`, `fx_red_particle`, `tip01`, `red_parts`; five FX children; name `SHADOWTHRALL_HORNS_ALLEGIANCE`; the five children `SetAddColour(.5, .25, 0, 1)`. |
| `master` (42), `master-2` (43) | MasterSim | Sanity aura −`SANITYAURA_MED`, walk 3, health 1200 without fade, combat damage 20, period 4, range 6, retarget 3 s, no forced facing, hit symbol `body_top`, the `attacked` / `newcombattarget` listeners, planar damage 20, loot table `shadowthrall_horns` (voidcloth ×3 + .33, horrorfuel 1 + .5, nightmarefuel ×2 + .67), loot launched at 4 ± 3 from inside, ornaments, `OnLoadPostPass`; the FX frames differ by seed. |
| `replay-wander` (60) | Nothing near | Wander waits 2.5 s, then `walk_start` / `walk` 78 (re-entered every 23 ticks), `walk_stop` 184, `idle` 202. |
| `replay-slap` (61) | `SetTarget(player)`, `doattack` | `ChooseAttack` true → `slap` 2 (eight-faced, rotation 0); `StartAttack` and `DoAOESlap` 16; `DoAttack(player)` 16, 23, 35, 38; smack sounds 10, 16, 29, 32, 38; `RestartCooldown` 45; four-faced `idle` 62. |
| `replay-jump` (62) | A player at 7, `doattack` | `jump` 2, speed 10.5 from 11, collision mask 224 at 12 with `StartAttack`; the landing faceplant (`DoAOEWork`, `DoAOEAttack` radius 2.8) at 31 and 32, then the speed halves down to 0.525; `jump_pst` 42, `idle` 62. |
| `replay-attacked` (63) / `replay-attacked-doattack` (64) | `attacked` by a player / then `doattack` | `SetTarget(player)`, `hit` 2 → `idle` 17 / `slap` 13 after the hit's frame 11. |
| `replay-spawn` (65) | `spawndelay` 0.5 s with a tree (CHOP), stump (DIG) and campfire (no action) near | Hidden, then `spawn` 16 (`appear`); faceplant at 64–65 knocks back the player and destroys the tree and the campfire, not the stump; `idle` 95. |
| `replay-death` (66) | `death` | `death` 2, `DropLoot` at (0, 3, 0) on frame 44, removed after `animover`; `GetWintersFeastOrnaments` = `{ basic = 1, special = "winter_ornament_shadowthralls" }`. |
| `replay-chase` (67) | A player at 10 | RetargetFn finds it, ChaseAndAttack walks (`walk_start` 50) and jumps at 80; `jump_pst` 101. |
| `replay-voidfall` (68) | `onfallinvoid` over the void | `abyss_fall` 2 → `DoVoidFall` → `abyss_drop` 4 plays `hit` → `idle` 19. |
| `replay-team` (69) | Hands (last attack 1, cooldown .5) and wings (cooldown 2) tracked, a player | `SuggestTarget(player)` on both at 0; staggered turns (`IsMyTurnToAttack`) → `slap` 34 sets the hands' cooldown 1 and the wings' 2 with `SetTarget` at 48; then formation walk around the target (Leash to a fixed point). KeepTargetFn: true, true, true (hands far, wings near), false (both far), false after removal; ornaments nil with a team. |
| `replay-devour` (70) | A devourable player at 7, `doattack` | `jump` 2; `DoAOEAttack` returns the player, `devoured`; `spit` 41 chews at 63, 70, 80, 85 and 100 (`GetAttacked(inst, 20)`); `DoSpitOut` (`spitout`) at 100; `ResetTeamTarget` on exit; `idle` 115. |
| `replay-devour-death` (71) | `death` while devouring | `death` 34 spits the player out. |
| `replay-hands` (73) | `OnLoadPostPass` with the team; `doattack` while a teammate is busy | Refused while hands or wings attack; `slap` 5 once only the wings are tracked, the wings' cooldown and target set at 19. |
| `replay-team-devour` (74) | Devour with a team | The team cooldowns are set at 12 and 31; `spit` 41, `idle` 115. |
| `replay-jump-interrupt` (75) | Jump over the ocean; target removed; `death` in `jump_pst` | Speed 1.5 at the shore; `jump_pst` 42, `death` 43 (`ClearMotorVelOverride`, `Stop`). |
| `replay-spit-interrupt` (77) / `replay-spawndelay-death` (76) | `death` during `spit` / `spawndelay` | `spitout` at 42 / `death` 4 shows the hidden horns. |
| `replay-attacked-keep` (72) | Target a player at 3, hit by a pig; a hit without attacker; then target the pig | `OnAttacked` keeps the near player (no `SetTarget(pig)`), the hit without attacker changes nothing, and the new target names the old one, so nothing is suggested; `hit` 2. |

`--unexecuted` covers the construction phase only, so it still lists `RetargetFn`, `KeepTargetFn`, `OnAttacked`,
`OnNewCombatTarget`, `OnLoadPostPass` and `GetWintersFeastOrnaments`, which the replays run.

## Shadow thrall hands (`shadowthrall_hands`, "Jitters" to the shadow-aligned)

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab shadowthrall_hands --check
pnpm extract:lua --prefab shadowthrall_hands
pnpm extract:lua --prefab shadowthrall_hands --unexecuted
pnpm extract:lua --prefab shadowthrall_hands --declarations
pnpm extract:lua --prefab shadowthrall_hands --replay
pnpm extract:lua --scaffold prefabs/shadowthrall_hands.lua --state-drafts
for selector in ChooseAttack '@25:27' '@30:27' DoAOEAttack SetShadowScale SetSpawnShadowScale SetTeamAttackCooldown \
  State:idle State:spawndelay State:spawn State:death State:hit State:run_start State:run State:run_stop \
  '@525:17' '@532:17' '@539:17' '@546:17'; do
  pnpm extract:lua --prefab shadowthrall_hands --scaffold "stategraphs/SGshadowthrall_hands.lua#$selector" --state-drafts
done
pnpm extract:lua --scaffold brains/shadowthrall_hands_brain.lua --state-drafts
pnpm extract:lua --prefab shadowthrall_hands --check
```

`prefabs/shadowthrall_hands.lua` registers one prefab, built by `fn` with `SGshadowthrall_hands` and
`brains/shadowthrall_hands_brain.lua`. `DisplayNameFn` names it `SHADOWTHRALL_HANDS_ALLEGIANCE` ("Jitters") for a
`player_shadow_aligned` player. It has no skins and no `OnSave`: `health`, `knownlocations` and `entitytracker` save
themselves, and `OnLoadPostPass` re-reads the team (`horns`, `wings`). Every client builds three FX children from the
wings bank: `CreateFlameFx` following `fx_flame_swap`, and two `CreateFabricFx` following `fx_fabric_swap1` and
`fx_fabric_swap2`. The import adds `shadow_thrall_hands.zip` and shares `shadow_thrall_wings.zip` with the horns.

`--declarations` lists 127 functions: 60 of the SG file, 27 commonstates.lua helpers, 9 of the brain, 28 behaviour
methods and 3 of standardcomponents.lua. In the SG file only three branches are not executed:

- 43-44, `run_start` from `locomote`: unreachable, as `can_run` is `is_running` and the branch needs it to differ.
- 83-84 and 88-90, the mount and the knockback of `DoAOEAttack`: every caller passes a nil `mult`.

Not applicable or not replayed elsewhere:

- commonstates.lua: the electrocute helpers (143-276, 299-300), freezable / pinnable (8-12), `hit_recovery_delay`'s
  projectile and cooldown branches (101-138), corpse states (373-374), the `AddWalkStates` hooks the hands does not pass
  (683-687, 711-712, 737-742), and the void fall's teleport, `fallinvoid`, sleeping, `herdmember` and `voiddrop` table or
  sleep branches (2297-2413).
- The behaviour branches `--unexecuted` lists (ChaseAndAttack give-up, ocean and lost target; FaceEntity's alert and
  timeout; Leash's walk and `DBString`; Wander's aquatic, wall and direction-function branches).
- standardcomponents.lua 810-820, 1589-1624 and 1640-1645, which the graph passes as functions or tasks.

`clipsNotInBank` lists `sleep_loop` and `sleep_pst` (AddVoidFallStates' default `voiddrop`, which the hands replaces with
`hit`), and `dynamicClips` is that table's `v` (SG:553). The bank is four-faced. Frame counts: `idle` 28, `walk_pre` 8,
`walk_loop` 18, `walk_pst` 12, `run_pre` 4, `run_loop` 14, `run_pst` 10, `hit` 16, `death` 67, `appear` 68.

The replays put the hands at the origin with `random: 0.5` and `locomotorUpdates`.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client`, `master`, `master-2` | Client; MasterSim with two seeds | Four-faced looping `idle`, three FX children at a random frame; health 1000 without fade, walk 4, run 8, damage 35, planar damage 20, period 4, range 8, retarget 3 s, no forced facing, hit symbol `face`. |
| `replay-wander` (60) | Nothing near | `walk_start` 78, `walk` from 87 every 19 ticks, `walk_stop` 184, `idle` 187. |
| `replay-run` (61) | A player near, a run and `doattack` | `run_start` 4, `run` 8, 22, 36 and 50, one hit each (20, 34, 49, 64), `run_stop` 64, `idle` 74. |
| `replay-run-stop` (62) | `doattack` twice; the locomotor moves and stops in `run_start` and `run` | `run` 6 ends before its hits, `run_stop` 16 hides `fx`; the second `run` 24 is entered with `stop` and ends in `run_stop` 38. |
| `replay-run-walk` (63) | The locomotor walks during `run` | `run` 6, `walk_start` 20, `walk_stop` 48, `idle` 60. |
| `replay-run-death` (64) / `replay-run-start-death` (65) | `death` in `run` / `run_start` | `death` 11 / 5; `onexit` restores the range, and after `run` the collisions and the wind loop. |
| `replay-attacked` (66) / `-doattack` (67) / `-refused` (68) / `-keep` (69) | `attacked`, then `doattack`, also while a teammate attacks; a second attacker | `hit` 2, `idle` 19; `run_start` 16; refused, `idle` 19; the near player is kept. |
| `replay-spawn` (70) / `replay-spawndelay-death` (71) | `spawndelay` 0.5 s / then `death` | `spawn` 16, `idle` 85 / `death` 4 shows the hidden hands. |
| `replay-death` (72) | `death` | Colliders removed on frame 19, `DropLoot` at (0, 3, 0) on frame 53, removed after `animover`. |
| `replay-chase` (73) | A player in the distance | `walk_start` 50, `run_start` 80, `run` 85, 99, 113 and 127, `run_stop` 141. |
| `replay-team` (74) | Horns and wings tracked, a player | `SuggestTarget(player)`; `run_start` 34, hit 51, `run_stop` 53 after one loop; the teammates' cooldowns overridden. |
| `replay-turns` (75) / `replay-formation` (76) | `doattack` while a teammate attacks / with three members | Refused twice, `run_start` 5 / the members get their `formation` angles. |
| `replay-devoured` (77) | The horns devours the player | The hands faces that player and `IsTheirTurnToAttack` is true; `spawn` 26, `idle` 95. |
| `replay-devoured-retarget` (78) | The horns devours the hands' last target | `RetargetFn` returns nothing at 45 and 135, and the player at 225 once the horns is forgotten. |
| `replay-voidfall` (79) | `onfallinvoid` | `abyss_fall` 2, `abyss_drop` 4 plays `hit`, `idle` 20. |

`--unexecuted` covers the construction phase of the prefab file only, so it still lists `RetargetFn`, `KeepTargetFn`,
`OnAttacked`, `OnNewCombatTarget`, `OnLoadPostPass` and `GetWintersFeastOrnaments`, which the replays run.

## Mushroom lights (`mushroom_light`, `mushroom_light2`)

```sh
pnpm extract:lua --prefab mushroom_light
pnpm extract:lua --prefab mushroom_light2
pnpm extract:lua --prefab mushroom_light2 --unexecuted
pnpm extract:lua --prefab mushroom_light2 --state-drafts --scaffold prefabs/mushroom_light.lua
pnpm extract:lua --prefab mushroom_light2 --scaffold UpdateLightState
```

`prefabs/mushroom_light.lua` builds both lamps with `MakeMushroomLight`; `mushroom-light-profile.mjs` holds their shared
scenarios and config. Neither has a stategraph, a brain or a child entity, so there is no `--declarations` or `--replay`:
the ordered `steps` of the MasterSim scenarios record the callbacks.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `master-batteries` | one to four light bulbs, then none, then none again | radius 2.5, 3.25, 4.25, 5.5; `turn_on` then `idle_on`; the white lamp replays `turn_on` on every change, `mushroom_light2` plays `colour_change` and queues its sound 13 frames later; `turn_off` then `idle` once |
| `master-fulllight` | a `fulllighter` in, then out | the full light and a perish rate of 0, then one bulb's light and 0.25 |
| `master-colours`, `master-tints` | spores, light ornaments and `lightcontainer` contents | `mushroom_light2`'s `Light:SetColour` and `SetMultColour` |
| `master-populating` | the same events under `POPULATING` | `idle_on` or `idle` at once, no sound |
| `master-work`, `master-burning`, `master-burnt` | building, hammering, saving, burning | the clips, drops, `collapse_small`, `{ burnt = true }`, and no reaction to the container once burnt |

`containerItems` on a scenario is what the recorded container holds, each `{ prefab, tags, contents }`; `contents` nests
items in a held container. `FindItems` and a held container's `FindItem` run the Lua filter over them, and a
`{ contents: [...] }` step replaces them. `Light:IsEnabled()` answers the last `Light:Enable`.

`--unexecuted` lists for `mushroom_light2` only lines 53-54, `QueueSound`'s cancel: `UpdateLightState`, its one caller,
has already cleared the queue at line 128. `mushroom_light` also leaves out the coloured lamp's functions and branches
(`QueueSound`, `OnQueuedSound`, `Is*Spore`), which do not apply to it. `clipsNotInBank` names `colour_change` for the
white lamp for the same reason; `mushroom_light2` has no missing clip, and neither lamp has a dynamic one.

## Ocean trawler kit (`ocean_trawler_kit`) and the trawler it deploys (`ocean_trawler`)

```sh
python3 packages/prefab/scripts/import-ground-items.py --check
python3 packages/prefab/scripts/import-rocks.py --prefab ocean_trawler --check
for prefab in ocean_trawler ocean_trawler_kit; do
  pnpm extract:lua --prefab $prefab
  pnpm extract:lua --prefab $prefab --unexecuted
  pnpm extract:lua --prefab $prefab --check
done
pnpm extract:lua --prefab ocean_trawler --declarations
pnpm extract:lua --prefab ocean_trawler --replay
pnpm extract:lua --scaffold prefabs/ocean_trawler.lua --state-drafts
pnpm extract:lua --scaffold components/oceantrawler.lua --state-drafts
pnpm extract:lua --scaffold stategraphs/SGoceantrawler.lua --state-drafts
```

`prefabs/ocean_trawler.lua` returns both prefabs and the placer. The kit is `prefabutil.lua`'s `MakeDeployableKitItem` and
has no stategraph; the trawler has `SGoceantrawler`, no brain and no child entity. The replays run the Lua
`components/oceantrawler.lua` (`sourceComponents`).

| `ocean_trawler_kit` scenario | Recorded result |
| --- | --- |
| `client`, `master`, `master-seed-43` | clip `kit`, a `med` floater, `WATER` deploy at `MEDIUM` spacing, `LARGE_FUEL`, the skin's `linked_skinname` |
| `master-deploy` | `SpawnPrefab("ocean_trawler")` at the point, `onbuilt`, the kit's `Remove` |
| `master-floating` | the two `float_fx` children |

| `ocean_trawler` scenario | Steps | States and results |
| --- | --- | --- |
| `client`, `master` | none | `idle`; the look, 3 hammer work, `ocean_trawler_pirate` |
| `master-save` | save, load `{ lowered, elapsedsleeptime, fishescaped }`, the perish rate | the component's record; 0.1 for a `fish` in a lowered trawler, else nil |
| `master-callbacks` | each prefab callback | sounds, `place`, `hit`, status, burnt load, collapse |
| `replay-place` | open, close, `onbuilt` | `place`, `idle` |
| `replay-fill-0`, `-2`, `-4` | 0, 2 or 4 fish; lower, strike, raise, strike | the empty, `_medium` and `_full` clips; `idle_2` is the empty lowered loop |
| `replay-catch` | fish 2.6 away, dead, and of a shoal; `math.random()` 0 | the shoal's fish at the first check, `ms_shoalfishhooked`, `catch` |
| `replay-unbaited`, `-baited` | `math.random()` 0.2 | over 0.125, under 0.25: only the baited one catches, and its bait goes |
| `replay-overflow` | 4 fish and a fifth; 0, 0, 0.5 | the fifth waits in `overflowfish` and `Raise` throws it out |
| `replay-escape` | 4 fish and a fifth; 0 | all five escape; `overload` gives way to `OnUpdate`'s `catch` in the same tick; `Fix` |
| `replay-overload`, `-catch-pst` | the states by name | `overload` → `overload_pst1` → `overload_pst2` → `idle`; `catch_pst` in its three cases, which no caller enters |
| `replay-sleep`, `-sleep-loaded`, `-sleep-raised` | asleep for 3600 or 900 ticks | one roll per 30 s asleep with the ocean share and the trawlers near; nothing when raised |
| `replay-load-escaped`, `-hammered`, `-death`, `-burnt`, `-skinned` | as named | `net_untied`; the drops and `collapse_small`; the fish's loot and `burnt`; the net from the skin's build |

`--unexecuted` lists nothing for the kit beyond the trawler's own functions, which do not apply to it. For the trawler it
lists three bodies: `ondeath` 38-40 and `onburnt` 61-68, which `replay-death` and `replay-burnt` run (the prefab report
counts construction scenarios only), and `GetStatus` 81, the guard for a missing `oceantrawler`, which is never removed.
Both clip audits are empty. `schoolspawner`, the fish and the shoal are stand-ins: none of their prefabs is ported.

Shared recorder additions, all off by default: `preserver` keeps the callback its setter takes; a replay's `slotStorage: n`
gives the entity a container with `container.lua`'s slot semantics, filled with `{ store: { prefab, tags, edible, loot } }`;
`{ work: 'SetOnWorkCallback' }` runs a workable callback; `spawnTags` tags what `SpawnPrefab` returns; `skinBuild` answers
`GetSkinBuild`; `percentOcean` answers `CalcPercentOceanTilesAtPoint`; `random` also takes a list, answered in turn.

## Lunar forge kit (`lunar_forge_kit`)

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab lunar_forge --check
pnpm extract:lua --prefab lunar_forge_kit
pnpm extract:lua --prefab lunar_forge_kit --unexecuted
pnpm extract:lua --prefab lunar_forge_kit --check
for fn in MakeDeployableKitItem deployablekititem_ondeploy MakePlacer; do
  pnpm extract:lua --state-drafts --scaffold "prefabutil.lua#$fn"
done
```

`prefabs/lunar_forge.lua` returns the kit with `prefabutil.lua`'s `MakeDeployableKitItem`, so the kit's constructor and its
one callback are there and not in the prefab file. It has no stategraph, brain, child entity, skin or saved field, and
`--declarations` and `--replay` do not apply.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | client construction | bank/build `lunar_forge`, clip `kit` once; inventory physics; tag `deploykititem` |
| `master`, `master-seed-43` | MasterSim construction | the same look; `SetSinks(true)`; `deployable` with `DEFAULT` mode and spacing (2) and no grid placer; the launch haunt; no `stackable`, `fuel`, `burnable` or `floater`; `OnSave` and `OnLoad` nil |
| `master-deploy` | `ondeploy` at (3, 0, 7), rotation 0 | `SpawnPrefab("lunar_forge")` at the point, `onbuilt` with `builder`, `pos`, `rot` and `deployable`, then the kit's `Remove` |
| `placer` | `lunar_forge_kit_placer`, client | bank/build `lunar_forge`, `idle` looping, light override 1; no snap, scale, facing or ground orientation |

`--unexecuted` lists nine functions, all of the `lunar_forge` prefab and not applicable to the kit: `onhammered` 20-26,
`onhit` 28-36, `doonact` 38-44, `onturnon` 46-65, `onturnoff` 67-74, `doneact` 76-83, `onactivate` 85-94, `onbuilt` 96-100 and
`fn` 102-169. The report covers the prefab file only. In `prefabutil.lua` the kit passes neither `floatable_data`, `tags`,
`burnable`, `deployable_data`, `stack_size` nor `PostMasterSimfn`, so their branches (92-100, 103-112, 120-123, 132-135, 140-161
and 165-167) do not apply. `clipsNotInBank` and `dynamicClips` are empty.

What the port needs first: `lunar_forge` has no TS prefab or profile, and deploying the kit spawns it. The kit is not in
`groundItems.json` yet.

## Carpentry station (`carpentry_station`)

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab carpentry_station --check
pnpm extract:lua --prefab carpentry_station
pnpm extract:lua --prefab carpentry_station --unexecuted
pnpm extract:lua --prefab carpentry_station --state-drafts --scaffold prefabs/carpentry_station.lua
# One function: fn, GetStatus, OnHammered, OnHit, OnTurnOn, OnTurnOff, OnActivate, OnBuilt, OnSave, OnLoad,
# OnBladeGiven or OnBladeTaken.
pnpm extract:lua --prefab carpentry_station --state-drafts --scaffold OnActivate
# The component the project does not have yet, and the blade it holds:
pnpm extract:lua --state-drafts --scaffold components/inventoryitemholder.lua
pnpm extract:lua --state-drafts --scaffold prefabs/carpentry_blades.lua
```

`prefabs/carpentry_station.lua` calls neither `SetStateGraph` nor `SetBrain` (the config fails if it starts to), so
there is no `--declarations` or `--replay`. `skinprefabs.lua` has no skin of it. The ordered `steps` run the callbacks:
from `master-prototyper` on, the original `components/prototyper.lua` and `components/inventoryitemholder.lua` call
them, and `carpentry_blades.lua` builds the blade.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client`, `placer` | client construction | `idle`; tags `structure`, `carpentry_station`, `prototyper`; the placer loops `idle` |
| `master`, `master-seed-43` | construction, two seeds | the setters and fields of the eight components, two draws of `MakeSmallPropagator` |
| `master-prototyper` | built, on, hit, off, on, crafts at `CARPENTRY` 2, 3, 0 and without a recipe, off, hit, on | `place → idle`; turning on pushes `proximity_loop` (loop) while `place`, `use` or `proximity_loop` plays and plays it from `idle`; `hit_open` then `proximity_loop` (loop) when on, `idle` when off; `use → proximity_loop` (loop) on each craft; turning off pushes `idle`, stops `loop_sound` and plays the `_pst` sound. Level 2 takes `woodshaving` from `carpentry_station`, 3 from `carpentry_station_moonglass_build`; another level or no recipe leaves the symbol as it was |
| `master-blade` | give the blade, give it again, save, take it, give it, `ondropped`, load it | `CARPENTRY` 2 → 3 and `AddOverrideBuild`; the second give is refused; the holder saves `{ item }` and the station `{}`; taking or losing it restores 2 and clears the build; `OnLoad` gives it back |
| `master-rejected-blade` | `onitemgivenfn` with an item that has no `blade_tech_tree` | the held item goes back to the giver |
| `master-hammered` | blade, on, ignite, save, hammer | `{ burnt = true }` while burning; `Extinguish`, `DropLoot`, the blade dropped at the station, `collapse_small` in `wood`, `Remove` |
| `master-burnt` | blade, on, burnt, save, hit, hammer | `burnt` (loop), work left 1, minimap icon off, the blade dropped; status `BURNT`, `{ burnt = true }`, no reaction to the hit, `ash` |
| `master-load` | `OnLoad` with nil, `{}` and `{ burnt = true }` | only the last burns it |

A station that burns up while on keeps `loop_sound`: `OnTurnOff` returns at the `burnt` tag and
`DefaultBurntStructureFn` (standardcomponents.lua:60-63) stops `loop`, not `loop_sound`.

`--unexecuted` lists lines 45 and 52, the `burnt` returns of `OnHit` and `OnTurnOn`, as `indeterminate` because the
body shares the condition's line. `master-burnt` takes the first (the hit plays nothing). The second cannot be reached
through the component: burning removes `prototyper`. `clipsNotInBank` and `dynamicClips` are empty; the bank's
`proximity_pre` and `proximity_pst` are never played. All clips cover every facing and the station sets no face mode.

## Portrait frame (`decor_portraitframe`)

```sh
python3 packages/prefab/scripts/import-ground-items.py
pnpm extract:lua --prefab decor_portraitframe
pnpm extract:lua --prefab decor_portraitframe --unexecuted
pnpm extract:lua --prefab decor_portraitframe --scaffold fn --state-drafts
pnpm extract:lua --prefab decor_portraitframe --scaffold MakeDecorItem --state-drafts
pnpm extract:lua --scaffold prefabs/furniture_decor_items.lua --state-drafts
pnpm extract:lua --scaffold components/furnituredecor.lua --state-drafts
pnpm extract:lua --scaffold components/furnituredecortaker.lua --state-drafts
pnpm extract:lua --prefab decor_portraitframe --check
```

`prefabs/furniture_decor_items.lua` registers the item with `MakeDecorItem("decor_portraitframe",
"decor_portraitframe", nil, PORTRAITFRAME_DATA)` (95); the data holds only `float` (91-94). It has no stategraph, brain
or child entity, so there is no `--declarations` or `--replay`. `import-ground-items.py` mirrors
`anim/decor_portraitframe.zip` for the clip table.

| Scenario | Input | Expected result |
| --- | --- | --- |
| `client` (42) | Client | Bank and build `decor_portraitframe`, `idle` once (no loop argument), no face mode, inventory physics, tag `furnituredecor`, the `med` floater (offset 0.05, scale 0.64) without a bank swap; returns after `SetPristine`. |
| `master` (42) | `skins: true`, `skinNames: true` | The client declarations, then `furnituredecor`, `inspectable`, `inventoryitem`, `hauntable` (cooldown 3, value 1), `burnable` (level 2, 10 seconds, `fire` at the origin) and `propagator`, in that order. `onputonfurniture`, `OnSave` and `OnLoad` are written nil. Each of the six skins sets its own build over `decor_portraitframe` and names its inventory image after itself. |
| `master-seed` (43) | A second seed | Another `MakeSmallPropagator` draw in the `small` ranges. |
| `master-floating` (42) | The real floater | The item keeps its bank and clip, `SetFloatParams(-0.05, 1, 1)`; `float_fx_front` / `float_fx_back` are parented to it and loop `idle_front_med` / `idle_back_med`. |

`config()` fails generation and `--check` when the client and MasterSim art differ, a bank swap appears, a skin does more
than the above, or one of the three nil hooks gets a callback. `clips` holds `idle` (4 frames, every facing);
`clipsNotInBank` and `dynamicClips` are empty. The haunt is `MakeHauntable`, not `MakeHauntableLaunch`: it sets no
`onhaunt`, so a haunt does not throw the item. The recorder accepts `furnituredecor`, which is configured by field writes.

`--unexecuted` lists four branches and no function. None applies to this item:

| Lua location and branch | Status |
| --- | --- |
| 9-12 `if build then` in `MakeDecorItem` | Not applicable. Both registrations pass a nil build, so the build is the bank. |
| 38-39 `data.common_postinit` | Not applicable. Neither data table sets it. |
| 62-63 `data.onburnt` | Not applicable. The burnt callback stays `DefaultBurntFn`. |
| 73-74 `data.master_postinit` | Not applicable. |

Outside the recordings, for the port to read from the source:

- the callbacks `standardcomponents.lua` registers (`DefaultBurnFn`, `DefaultExtinguishFn`, `DefaultBurntFn`,
  `DefaultIgniteFn`), which every small burnable item shares;
- a skin applied or cleared while the item floats (`basic_init_fn` prefabskin.lua:123-128, `basic_clear_fn` 130-142);
- placing the item on a table: componentactions.lua:1322 offers `GIVE` for a `furnituredecortaker` target,
  actions.lua:2320-2326 runs it, and `components/furnituredecortaker.lua` holds the item and saves its reference (see
  [Furniture tables](#furniture-tables));
- the six skin builds (`anim/dynamic/decor_portraitframe_*.zip` and `.dyn`) are not mirrored yet.
  `import-ground-items.py` mirrors them, and catalogs the icons in `inventoryimages1.xml`, once the port adds the item.

## Furniture tables

`wood_table_round`, `wood_table_square`, `stone_table_round` and `stone_table_square`, all made by `AddTable` in
`prefabs/furniture_tables.lua` (107-204). Repeat the `--prefab` commands for each ID.

```sh
python3 packages/prefab/scripts/import-building-skins.py
python3 packages/prefab/scripts/import-stagehand-sounds.py
pnpm extract:lua --prefab wood_table_round
pnpm extract:lua --prefab wood_table_round --unexecuted
pnpm extract:lua --prefab wood_table_round --scaffold fn --state-drafts
pnpm extract:lua --prefab wood_table_round --scaffold OnDecorGiven --state-drafts
pnpm extract:lua --scaffold prefabs/furniture_tables.lua --state-drafts
pnpm extract:lua --scaffold components/furnituredecortaker.lua --state-drafts
pnpm extract:lua --prefab wood_table_round --check
```

The tables have no stategraph, brain or child entity, so `--declarations` and `--replay` do not apply. Scenarios:

| Scenario | Tables | Expected |
| --- | --- | --- |
| `client` | all | bank `wood_table`, `idle` once, final offset -1; round `SetNoFaced`, square `SetFourFaced` |
| `master` (skins) | all | the components of `CONFIG.components`; each skin's build; the round stone skins set eight facings |
| `master-decor` | all | the item set down, picked up, removed while on the table, and tossed by `ondeconstructstructure`, with `GetStatus` and `abletoaccepttest` |
| `master-work` | all | `hit` then `idle`, collapse with `wood` or `stone`, the item tossed; `place` then `idle` on `onbuilt` |
| `master-seed-43` | wood | the same configuration under another seed |
| `master-burning`, `master-controlled` | wood | the item is tossed, and lit unless a controlled burner lit the table |
| `master-load-burnt` | wood | `OnLoadPostPass` burns the table after the item is back on it |

`clipsNotInBank` and `dynamicClips` are empty. `--unexecuted` lists, for every table, lines 13, 17, 18, 24 and 25 as
indeterminate (one-line guards on the item, `Physics` and `Follower`) and 138-141 (`facings == 8` and `else`, which no
table uses). The stone tables also list the burn code (63-82, 86-87, 93-94, 100-102, 185-192): they are not burnable.

## Ice boulders (`rock_ice`, `rock_ice_temperature`, `sharkboi_ice_hazard`)

Three files with nearly the same code, recorded by one shared profile (`tools/profile/rock-ice-profile.mjs`) and a config
each. Repeat the `--prefab` commands for each ID.

```sh
for p in rock_ice ice_puddle ice_splash; do python3 packages/prefab/scripts/import-rocks.py --prefab $p; done
pnpm extract:lua --prefab rock_ice
pnpm extract:lua --prefab rock_ice --unexecuted
pnpm extract:lua --prefab rock_ice --scaffold rock_ice_fn --state-drafts   # fn in the other two files
pnpm extract:lua --prefab rock_ice --scaffold SetStage --state-drafts
pnpm extract:lua --scaffold prefabs/ice_puddle.lua --state-drafts
pnpm extract:lua --scaffold components/savedscale.lua --state-drafts
pnpm extract:lua --prefab rock_ice --check
```

None has a stategraph, a brain or a skin, so there is no `--declarations` or `--replay`.
`tests/integration/rockIce.test.ts` replays the scenarios' steps on the TypeScript prefabs and compares the clips, work,
loot, timers, sounds, tags and removal, in order.

| Scenarios | Input | Expected result |
| --- | --- | --- |
| `client`, `master-dedicated` | Client; a dedicated server | The construction; without a puddle on the server. |
| `master`, `master-spring` / `-summer` / `-autumn`, `master-snow` | The first stage | `rock_ice`: `tall`, `tall`, `dryup`, `empty`. The hazard: `tall`, `tall`, then `medium` or `short` at random. `rock_ice_temperature` sets none itself, so its scenarios call `SetStage("tall")`. |
| `master-work*` | A character, a shadow minion, another worker, 1000 works | One stage for the first two, all of them for the others; `ice` for each stage lost and the smash sound at `empty`. The hazard also takes one stage from a boat. |
| `master-firemelt*` | `firemelt`, `stopfiremelt` | One stage melts after 4 seconds, with an `ice_splash`, unless the fire goes out. |
| `master-spring-*`, `master-autumn-*`, `master-winter-grow`, `master-summer-melt` | `rock_ice_change` at a season progress | One stage towards the season's. |
| `master-cold`, `master-warm*`, `master-set-stage` | `updatestage` at 0 and 1 degrees; `SetStage`'s other callers | `rock_ice_temperature` grows at 0 or below and melts above; it is removed 2 seconds after it dries up, at once while asleep. |
| `master-grow`, `master-cleanup`, `master-cleaned-up*`, `master-collide` | The hazard's timer, arena events and a boat | Grows every 4800 seconds; melts every 30 once the arena is cleaned up; a hard hit is `ICE_MINE` work. |

`clipsNotInBank` of the first two names `idle` (rock_ice.lua:83): it plays on the puddle, whose own `puddle.clips` holds
it. `dynamicClips` lists the `STAGES` lookups, whose clips the `master-load` recording checks against each bank.
The stage table's `icecount` is copied from the source, as the recordings only show a random count up to it.

`--unexecuted` is empty for `rock_ice` and `rock_ice_temperature`. The hazard lists nine branches: 68-70, 114-118, 126-127,
160-168, 170-171 and 184-190 need an ice at `empty` or `dryup`, which line 154 has already removed; 200-201 the same, still
valid; 102-103 and 110-111 are the early returns of a `SetStage` no caller makes.

## Loot Stash (`klaus_sack`)

```bash
pnpm extract:lua --prefab klaus_sack
pnpm extract:lua --prefab klaus_sack --unexecuted
pnpm extract:lua --prefab klaus_sack --state-drafts --scaffold onuseklauskey
pnpm extract:lua --state-drafts --scaffold components/klaussacklock.lua
```

The other callbacks (`DropBundle`, `OnSave`, `OnLoad`, `OnLoadPostPass`, `OnDropKey`, `validatesack`, `OnInit`, `fn`) and
`components/klaussackkey.lua` and `components/klaussackloot.lua` scaffold the same way. The sack has no stategraph, brain,
child entity or skin. `klaussacklock.lua` and `entitytracker.lua` run as `sourceComponents`.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client`, `master` | construction | tags, `idle`, minimap icon; `despawnday` is `cycles + winterlength` |
| `master-winters-feast`, `-init` | `specialEvent: 'winters_feast'` | the three `_winter` chain symbols; the sack stays past its `despawnday` |
| `master-init`, `master-init-asleep`, `master-tracked` | sleep and wake around `despawnday`, with klaus or his key tracked | `Remove` only on or after the day, with neither tracked |
| `master-true-key`, `-winters-feast` | `UseKey` with a true key | `open`, two sounds, one `bundle` (or `gift`) per loot entry, `ErodeAway` after 1 s; `true` |
| `master-true-key-klaus` | the same with klaus tracked | `false, "KLAUS"`, key kept |
| `master-wrong-key`, `-near`, `-nowhere`, `-tracked-key` | `UseKey` with an antler | `boneshard`, `jiggle` then `idle`; klaus where no player is within 25, else 3 away, else on the sack; none while klaus or his key is tracked; `false, "WRONGKEY"` |
| `master-not-a-key` | an item without `klaussackkey`, a removed antler | `false` |
| `master-second-key`, `master-save` | `OnDropKey` twice; `OnSave` and `OnLoad` | the newer key replaces the older; `despawnday`, 0 when missing |

- `key:<prefab>:true|false|none|removed` is a step argument: an item with a true or plain `klaussackkey`, without one, or no
  longer valid.
- `walkablePoints` are the points `FindWalkableOffset`'s `customcheckfn` is asked about, and `playersInRange` the number of
  players each `FindPlayersInRangeSq` call finds.

`--unexecuted` lists lines 150-151, `OnDropKey` without klaus while a key is tracked: only `klaussackspawner.lua` calls it
that way. `clipsNotInBank` and `dynamicClips` are empty.

## No-Eyed Deer (`deer`)

```bash
python3 packages/prefab/scripts/import-rocks.py --prefab deer --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab deer --check
pnpm extract:lua --prefab deer
pnpm extract:lua --prefab deer --unexecuted
pnpm extract:lua --prefab deer --declarations
pnpm extract:lua --prefab deer --replay
pnpm extract:lua --prefab deer --state-drafts --scaffold setantlered
pnpm extract:lua --prefab deer --state-drafts --scaffold 'stategraphs/SGdeer.lua#growantler.onenter'
pnpm extract:lua --prefab deer --state-drafts --scaffold 'brains/deerbrain.lua#GetLocationInHerd'
pnpm extract:lua --state-drafts --scaffold components/deerherding.lua
pnpm extract:lua --state-drafts --scaffold components/deerherdspawner.lua
```

`--declarations` lists the `scaffold` selector of every other callback and function. The scope is `deer`, `common_fn()` without
a gem, and the `deer_growantler_fx` its `growantler` state spawns (the `growantler-fx` scenarios). `deer_red`, `deer_blue`
and `deer_unshackle_fx` have [profiles of their own](#gemmed-deer-deer_red-deer_blue). The deer has no child entity or skin.

The herd replays run the original `components/deerherding.lua`, installed by a `fixture` step with the recorded deer as the
only member. The component does not update, so the herd stays where the scenario puts it.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client`, `master` | construction, empty save and load | tags, `idle_loop` looping, `swap_antler` and `CHAIN` hidden, the collar symbol |
| `master-antler` | `OnLoad { hasantler = 2 }`, `SetAntlered()` | `swap_antler2` shown; saved as `hasantler` |
| `master-grow` | `queuegrowantler` twice, `timerdone` | one timer of 1 to 2 days; an antler of 1 to 3, `growantler` pushed |
| `master-migrate`, `-asleep` | `deerherdmigration`, sleep and wake, load | the task runs only while asleep, is cancelled on waking, and removes the deer |
| `master-combat` | `attacked`; status with and without an antler | target, `ShareTarget(12, 3)`; `ANTLER` |
| `replay-idle`, `-wander`, `-face` | no herd | `idle`, `idle_grazing` below .25, `Wander`, `alert` facing a player within 2 |
| `replay-attacked-flee`, `-attackwall`, `-haunt-panic` | an attacker, a wall ahead, a haunt | `hit`, `run_*` away until 20; `attack` on the wall; `Panic` |
| `replay-attack` | `doattack` twice; the target at 2 and 25 | `atk`, `DoAttack` at frame 12; the second is ignored; `KeepTargetFn` true, then false |
| `replay-growantler`, `-busy` | the timer, or `growantler` during `hit` | `unshackle`, the fx, `unshackle_pst`, the antler on exit; when busy, from the next `idle` |
| `replay-shed` | collisions with a tree, a stump, a rock | only the tree at speed: two frames later `deer_antler2`, `hit_2`, `collapse_small`, `WorkedBy(1)` |
| `replay-death`, `-antler` | `death` | `death`; with an antler, frame 23 hides it and drops `math.random(2)` boneshards |
| `replay-sleep`, `-freeze`, `-electrocute` | the common states | their clips and exits |
| `replay-herd-leash`, `-roam` | 25 or 5 from its place | runs back, or walks back |
| `replay-herd-alert`, `-graze`, `-graze-angle` | a player within 6; a grazing herd | `alert`; after 2 s `Wander` to its place plus twice the offset, then in `GetGrazingAngle`'s direction |

Not run (`--unexecuted`), besides the gem branches (`magic_*`, `unshackle`, `deercast`):

- `ShareTargetFn` (59-61): the recorder keeps `ShareTarget`'s arguments and does not search for helpers.
- `GetWanderDistFn` and `ShouldMoveAsHerd` of the brain: nothing in the source calls them.
- `sink` and `washed_ashore` need `drownable` in water; `corpse*` needs `corpsepersistmanager` and `deercorpse`.
- `AnchorToSaltlick`'s wander: no `saltlick` is within 20.

The construction list also names functions that only the replays run (`KeepTargetFn`, `OnCollide`, `OnShedAntler`).
`clipsNotInBank` is empty. `dynamicClips` holds the hit clip, which is `hit` without a gem, and the corpse clips.

## Gemmed Deer (`deer_red`, `deer_blue`)

```bash
python3 packages/prefab/scripts/import-ground-items.py --check
pnpm extract:lua --prefab deer_red
pnpm extract:lua --prefab deer_red --unexecuted
pnpm extract:lua --prefab deer_red --declarations
pnpm extract:lua --prefab deer_red --replay
pnpm extract:lua --prefab deer_red --state-drafts --scaffold SpawnSpells
pnpm extract:lua --prefab deer_red --state-drafts --scaffold 'stategraphs/SGdeer.lua#magic_pst.onenter'
pnpm extract:lua --prefab deer_red --state-drafts --scaffold 'brains/deergemmedbrain.lua#ShouldChase'
pnpm extract:lua --scene deer_red --state-drafts --scaffold 'prefabs/deer.lua#SpawnSpells'
node --test tools/profile/gem-deer-scenes.test.mjs
```

`--declarations` lists the `scaffold` selector of every other callback and function. Both take their scenarios from
`gem-deer-profile.mjs` and their scenes from `gem-deer-scenes.mjs`, so the commands of `deer_blue` are the same. The scope is
`common_fn(gem)`, `deergemmedbrain.lua`, what a gem adds to `SGdeer.lua`, and the `deer_unshackle_fx` its `unshackle` state
leaves. What `SGdeer.lua` does without a gem is in the `deer` profile, and the circles and charges are in `deer_ice_circle`.
Neither has a skin or a child entity.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client`, `master`, `-winters-feast` | construction; loaded without a keeper and with one | tags, symbols of either season, components; `keeper:AddSoldier` |
| `unshackle-fx*` | construction | `unshackle_pst`, the chain again after .5 s, `ErodeAway` after 2 s; the bell at the Winter's Feast |
| `replay-unshackle`, `-busy`, `-engaged` | no keeper; `unshackle` during `hit`; a fight | `unshackle`, then the gem, a `deer` in `unshackle_pst`, the fx and `Remove`; from the next `idle`; not at all |
| `replay-cast`, `-overlap` | `doattack` while `deercast_cd` runs and after it; a circle near by | `attack`, then `magic_*`; only `attack` |
| `replay-cast-miss`, `-blocked` | the target leaves; a circle comes too close | no circle but the `blast` and `castcd`; `pst` of the charge and the short cooldown |
| `replay-cast-interrupted`, `-late` | `hit` during `magic_pre` and after it | the charge is killed |
| `replay-deercast`, `-many`, `-busy`, `-nobody` | the keeper's command | a circle for each who fights it, at most 6; from the next `idle`; forgotten |
| `replay-keeper`, `-calm`, `-walks`, `-runs`, `-lost` | the keeper's target near and far; none for 10 s; the keeper moves; it lets go | attacks only within reach; `SetEngaged(false)`; `walk_*` or `run_*` to its place; `unshackle` |
| `replay-attacked`, `-keeper-dead` | struck | chases for 6 s, `ShareTarget`; nothing |
| `replay-death` | `death` | frame 23 drops the gem at a height of 1 |
| `replay-avoid-magic` | `shouldavoidmagic` | `Panic` for one look of the brain |
| `replay-sleep-winters-feast` | the common states | the chain and bell sounds |

`deer_red` charges for one `magic_loop` and spawns its circles, already triggered, at frame 25 of `magic_pst`. `deer_blue`
spawns them at 19.5 frames of `magic_pre`, loops three times and triggers them at that frame of `magic_pst`.

| Scene | Entities | Result |
| --- | --- | --- |
| `standard-combat` | the standard chain | attacks, dies and drops 2 `meat` and its gem; the one left alone unshackles |
| `standard-set-on-fire` (blue) | a torch's `Ignite`, as its propagator takes no heat | burns for 10 s, is hurt by it (`fire_damage_scale` 1) and runs, then unshackles as the others have |
| `lone-cast` | a player, a pigman beside them, one far off | attacks, one cast at the player, unshackles once they have gone |
| `commanded` | a commander, three players in reach, one out of it | two circles, as two of the players stand together; unshackles without the commander |
| `avoids-magic` | two deer, the circle of either gem | runs out of the other gem's circle, stays in its own |
| `klaus-dead` (red) | the original Klaus and both deer | they keep their places through his first death, and chase from the second on until his body is gone |

Standard chains that do not apply: `freeze` and `ignite` (`deergemresistance`), `fire` for `deer_red` (no `burnable`), `blast`
(no `workable`) and `sinking` (no `inventoryitem`, no tag `structure`). Klaus commanding both deer is the scene `deer-circles`
of the `deer` profile. What is thrown and how it lands is an approximation of the engine.

`packages/prefab/tests/deer.test.ts` replays the scenarios on the port with those of `deer`, and `gemDeerScenes.test.ts` the
scenes but `klaus-dead`, as `klaus.lua` is not ported; `standard-combat` is in `combatScenes.test.ts`.

Not run (`--unexecuted`), besides the branches without a gem and of the other gem:

- `ShareTargetFn` (59-61): a replay does not search for helpers. The scenes do.
- `prefabs/deer.lua` 220-221, 226-227: more than `SPELL_MAX_TARGETS` (20) targets at once.
- `KeepFaceTargetFn` of the brain (56-58): `ShouldChase` has dropped any target beyond its reach by then, so nothing is faced.
- `ShouldChase` 73-77 runs in the scene `klaus-dead`, `SpawnSpells` 253-254 and 261-274 in `commanded`.
- `sink`, `washed_ashore`, `electrocute` and `corpse*`, as for `deer`.

`clipsNotInBank` is empty. `dynamicClips` holds the hit clip, which is `hit_2` with a gem, and the corpse clips.

## Campfire (`campfire`)

```bash
pnpm extract:lua --prefab campfire
pnpm extract:lua --prefab campfire --unexecuted
pnpm extract:lua --prefab campfire --state-drafts --scaffold onfuelchange
```

The other callbacks (`onhammered`, `onextinguish`, `ontakefuel`, `updatefuelrate`, `onupdatefueled`, `onbuilt`, `getstatus`,
`OnHaunt`, `OnInit`, `OnSave`, `OnLoad`, `fn`) scaffold the same way. The campfire has no stategraph or brain; its fire,
`campfirefire`, is the child `Burnable:SpawnFX` makes. `fueled.lua` runs as a `sourceComponents` entry, so its levels and
sections call the prefab's callbacks.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client`, `master` | construction; `skins: true` on the master | tags, `idle`, section 3 lights the fire; skin `campfire_cabin` moves the fire by (0, .25, 0) |
| `master-burn-out` | `OnInit`, a full fire, 270 s of fuel | sections 4, 3, 1, 0 with their range and heat; `dead`, `charcoal`, three components removed, `ErodeAway` after 1 s |
| `master-extinguish` | `onextinguish` before a full section | `dead`, `ash` |
| `master-rain` | `precipitationrate` .5, then a `rainimmunity` | one second burns 2.25, then 1 |
| `master-fuel` | `onbuilt`, 45 of fuel, haunts at .75 and .25 | `place` then `idle`, the fuel sound twice; `false`, then 7.5 of fuel and `true` |
| `master-hammered` | the finish callback | `ash`, `collapse_small`, `Remove` |
| `master-load` | `OnLoad` with nothing, an empty table and `queued_charcoal`; `fueled:OnLoad` | the saved `queued_charcoal` leaves `charcoal` |

- `burnFxData: true` gives the recorded `burnable` one `fxdata` entry, whose `x`/`y`/`z` `campfire_init_fn` writes before
  `FixFX`.
- `noAcidRain: true` makes `Map:CanPointHaveAcidRain` answer false; `replay.netComponents: true` gives the replay an empty
  `TheWorld.net.components`.
- The recorded `burnable` only notes `Ignite`; the scenarios call `fueled:StartConsuming` as burnable.lua 380-382 does.

`--unexecuted` lists `quagmire_fn`, another game mode's prefab. `clipsNotInBank` and `dynamicClips` are empty.

## Kitschy goose idol (`wereitem_goose`)

```bash
python3 packages/prefab/scripts/import-ground-items.py --check
pnpm extract:lua --prefab wereitem_goose
pnpm extract:lua --prefab wereitem_goose --unexecuted
pnpm extract:lua --prefab wereitem_goose --check
for fn in GetHealthFn GetSanityFn MakeWereItem fn; do
  pnpm extract:lua --prefab wereitem_goose --state-drafts --scaffold "$fn"
done
# What the port needed of the components:
pnpm extract:lua --state-drafts --scaffold 'components/edible.lua#Edible:SetGetHealthFn'
pnpm extract:lua --state-drafts --scaffold 'components/edible.lua#Edible:SetGetSanityFn'
pnpm extract:lua --state-drafts --scaffold 'components/eater.lua#Eater:Eat'
```

`prefabs/wereitems.lua` has no stategraph, brain, child entity, skin or saved field, so `--declarations` and `--replay` do
not apply. `MakeWereItem` makes the beaver and the moose with the same `fn`; only their clip and floater differ.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | client construction | bank/build `wereitems`, `idle_goose` once; tags `monstermeat`, `wereitem`, `unsafefood`; floater `small`, .15, (1.3, 1.1, 1.3) |
| `master` | `gethealthfn` and `getsanityfn` with no eater, an eater without `cursemaster` and one with it; one haunt | -20, -20, 0 and -15, -15, 0, one `HasTag("cursemaster")` for each eater; the haunt launches at 3, sets `hauntvalue` 1 and `cooldown` 3 and returns `true` |
| `master-floating` | seed 43, on water | the second draw of `MakeSmallPropagator`, the two ripples |

`healthvalue` and `sanityvalue` are never written, so they stay at the 10 and 0 of `edible.lua`. `Eater:Eat` (244, 266) asks
about those, not about what the functions return: a strong stomach does not spare its eater the idol.

- `stubs` gives the haunt a `Launch` that only pushes `launched`; `physics.lua`'s own is not recorded.
- `--unexecuted` lists 40-41, the other two idols' floater: not applicable.
- `clipsNotInBank` is empty. `dynamicClips` holds `"idle_"..were_mode` (31), which is `idle_goose` here.

## Dead sea bones (`dead_sea_bones`)

```bash
python3 packages/prefab/scripts/import-rocks.py --prefab dead_sea_bones --check
pnpm extract:lua --prefab dead_sea_bones
pnpm extract:lua --prefab dead_sea_bones --unexecuted
pnpm extract:lua --prefab dead_sea_bones --check
for fn in on_hammer on_hammering_finished on_save set_bones_type on_load dead_sea_bones; do
  pnpm extract:lua --prefab dead_sea_bones --state-drafts --scaffold "$fn"
done
```

`prefabs/dead_sea_bones.lua` returns this one prefab. It has no stategraph, brain, child entity or skin, so `--declarations`
and `--replay` do not apply. Its world state is `animnum` (1-3), which `set_bones_type` draws and `on_save` keeps.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | client construction | bank/build `fishbones`, `idle_1`, one facing, tag `blocker`, capsule 0.25 by 2; `animnum` nil |
| `master-type1`-`3` | seeds 46, 41, 40; a strike with 2 work left; save | Play `idle_1`, Play `idle_<n>`; then Play `mine_<n>`, Push `idle_<n>`; saves `{ animnum = n }` |
| `master-break` | three strikes on type 2: `onwork` with 2, 1 and 0 left, then `onfinish` | `mine_2`, `idle_2` twice and no clip at 0; `DropLoot`, `collapse_small` at the bones with `SetMaterial("rock")`, `Remove`, in that order |
| `master-load1`-`3` | `POPULATING`, `OnLoad({ animnum = n })`, save | no draw in `fn`; Play `idle_<n>`; saves `n` |
| `master-load-nil1`-`3`, `master-load-empty` | `POPULATING`, `OnLoad(nil)` or `OnLoad({})` | `OnLoad` draws the preset |
| `master-reload` | type 2 outside `POPULATING`: `OnLoad` with 2, nil, then 3 | the first two change and play nothing; the third plays `idle_3` |
| `master-unset` | `POPULATING` with no `OnLoad`, a strike, save | `mine_1`, `idle_1` from `inst.animnum or 1`; saves no `animnum` |
| `master-haunt` | the haunt callback | returns `false` and does no work |

- No Play or Push passes a loop argument (the snapshot's `loop` is `omitted`), so the port has to pass it explicitly.
- `SetPersistData` (`entityscript.lua` 1986-1988) calls `OnLoad` for a record without data too, which is why nil draws.
- The strikes call the callbacks in the order of `Workable:WorkedBy_Internal` (`workable.lua` 151-164); `workable` is a
  stand-in here. `lootdropper` is one too: the third boneshard's 0.5 chance is in `lootTable`, not rolled.
- `--unexecuted` is empty. `clipsNotInBank` and `dynamicClips` are empty, and the bank holds only the six clips played.

## Driftwood trees (`driftwood_tall`, `driftwood_small1`, `driftwood_small2`)

```bash
python3 packages/prefab/scripts/import-rocks.py --prefab driftwood_trees --check
for prefab in driftwood_tall driftwood_small1 driftwood_small2; do
  pnpm extract:lua --prefab $prefab
  pnpm extract:lua --prefab $prefab --unexecuted
  pnpm extract:lua --prefab $prefab --check
done
for fn in on_chop dig_up_driftwood_stump make_stump on_chopped_down on_chopped_down_burnt on_burnt GetStatus onsave onload fn driftwood_tall; do
  pnpm extract:lua --prefab driftwood_tall --state-drafts --scaffold "$fn"
done
pnpm extract:lua --prefab driftwood_small1 --state-drafts --scaffold driftwood_small1
pnpm extract:lua --prefab driftwood_small2 --state-drafts --scaffold driftwood_small2
```

`prefabs/driftwood_trees.lua` returns these three, each `fn(type_name, is_large)`; [driftwood-tree-profile.mjs](../profile/driftwood-tree-profile.mjs)
holds what their configs share. They have no stategraph, brain, child entity or skin, so `--declarations` and `--replay`
do not apply. The scenarios call the Lua callbacks directly; `workable`, `burnable`, `lootdropper` and `hauntable` are
stand-ins. "Small" is both small trees, whose recordings differ only in the bank, its frame counts and the constructor.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | client construction | bank and build `driftwood_<type>`, Play `idle`, one facing, tags `blocker`, `plant`, `tree`, `SnowCovered`; capsule 0.25 (tall) or 1 (small) by 2 |
| `master`, `master-seed-43`, `-44` | seeds 42-44 | CHOP work 12 (tall) or 6 (small); every master draws its own colour in 0.7-1.0, equal on the three channels, and its own propagator |
| `master-chop` | `on_chop` with 2 left by a player, then by a ghost; save | Play `chop` twice, the chop sound for the player only; saves nothing |
| `master-snow`, `-hail`, `-hail-snow`, `-hail-clear` | snow on the ground, a workable buildup, both, neither | the `snow` layer shown, shown, shown, hidden; symbol `snow`, `lunarhail_buildup`, `lunarhail_snow_buildup`, `snow` |
| `master-haunt` | the haunt callback before and after burning | returns `false` and does no work; cooldown 5, then 3 |
| `master-burning` | `Ignite`; status; save | `BURNING`; saves `{ burnt = true }`, so a burning tree loads burnt |
| `master-burnt` | burn, status, save, finish by a player, status, save, `animover` | Play `burnt`, `BURNT`, `{ burnt = true }`; Play `chop_burnt`, `BURNT`, then `{ burnt = true }` (tall) or `{ burnt = true, stump = true }` (small, which calls `make_stump`); `Remove` |
| `master-burnt-ghost` | burn, finish by a ghost | the crumble sound without the axe's |
| `master-load-burnt` | `OnLoad({ burnt = true })` twice | Play `burnt` once; the second finds the tag |
| `master-load-none` | `OnLoad(nil)`, `OnLoad({})` | nothing changes |
| `master-load-burnt-stump`, `-ocean` | `OnLoad({ burnt = true, stump = true })` on land and on the ocean | Play `stump` (not looped), `Remove`; `ash` on land only |
| `master-fell-right` (tall) | the last strike from the camera's right, status, save, dig | Play `fallleft`, Push `stump` (not looped), loot 1 to the left; `CHOPPED`, `{ stump = true }`; digging spawns one `driftwood_log` and removes it |
| `master-fell-left`, `master-fell-in-line` (tall) | from the left, or where the tree stands | Play `fallright`, Push `stump`, loot 1 to the right |
| `master-load-stump` (tall) | `OnLoad({ stump = true })`, status, save, haunt, dig | Play `stump`; as the felled stump |
| `master-stump-burnt` (tall) | that stump ignited, status, save, burnt | `CHOPPED` while it burns; saves both fields; `ash`, `Remove` |
| `master-fell` (small) | the last strike, status, save, `animover` | Play `fall`, `DropLoot()` in place; no status; saves nothing, so a small tree saved mid-fall loads whole; `Remove` |

- `--unexecuted` lists only branches of the other size and the other two constructors. Tall: 97-103, 116-117, 209-210, 252-253,
  263-265, 267-269. Small: 53-56, 64-72, 82-96, 250-251 and the other two of 259-269.
- `chopper == nil` (44, 110) is a condition no scenario passes; `on_chopped_down` would index nil at 86 for the tall tree.
- `clipsNotInBank` is `fall` for the tall tree and `fallleft`, `fallright` and `stump` for a small one. The first three are the
  other size's branches. A small tree does play the missing `stump` at 168, when it was saved during `chop_burnt`; it is
  removed in the same call. `dynamicClips` is empty. The tall bank's `idle_chop_burnt` is never played.
- `TheWorld.Map:IsOceanAtPoint` comes from a scenario step (`fixture`), and `TheCamera:GetRightVec()` is fixed at +x.
- The colour preset (0.7 + a draw of 0.3) is from line 236; the config checks that each recorded draw fits it.

## Ham bat (`hambat`)

```bash
python3 packages/prefab/scripts/import-rocks.py --prefab hambat --check
pnpm extract:lua --prefab hambat
pnpm extract:lua --prefab hambat --unexecuted
pnpm extract:lua --prefab hambat --check
for fn in UpdateDamage OnLoad onequip onunequip fn; do
  pnpm extract:lua --prefab hambat --state-drafts --scaffold "$fn"
done
# A component the port needs and TS does not have yet:
pnpm extract:lua --state-drafts --scaffold components/forcecompostable.lua
```

`prefabs/hambat.lua` returns this one prefab, without a stategraph, brain or child entity, so `--declarations` and
`--replay` do not apply. Every MasterSim scenario runs the original `perishable.lua`; the other components are stand-ins.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | client construction | bank and build `ham_bat`, Play `idle` once, one facing; tags `show_spoilage`, `icebox_valid`, `weapon`; floater `med`, no offset, (1, .5, 1), bank swap at -13 |
| `master` | the five skins; equip and unequip; a haunt in the air, then one landed | damage 59.5; `swap_object` from `swap_ham_bat`, `ARM_carry` for `ARM_normal` and back; each haunt launches at 3, sets `hauntvalue` 1 and returns `true`, and the landed one calls `SetLanded(false, true)` |
| `master-skinned` | equipped as `hambat_spiralcut`, on water | the skin's `swap_ham_bat` symbol, held and floating; `equipskinneditem`, `unequipskinneditem` |
| `master-floating` | unskinned, on water | `floating_item` Play `left`, paused at frame 13, `swap_spear` from `swap_ham_bat`; both `med` ripples |
| `attacks` | a hit at 1, .5, .4, .2 and 0 of its freshness | damage 59.5, 44.625, 41.65, 35.7, 29.75; `fresh` down to .5, `stale` at .4, `spoiled` from .2 |
| `equip-spoiling` | equipped at 1, at .2 when unequipped | 59.5, then 35.7 at the unequip |
| `save-load` | saved at .4, loaded | `perishable` saves `{ time = 1920 }`; its `OnLoad`, then the prefab's, give 41.65 |
| `perish` | `Perish` on the ground | `perished`, a `spoiled_food` in its place, `Remove` |
| `perish-held` | `Perish` in slot 3 of an inventory | `Remove`, then `GiveItem(spoiled_food, 3)` |

- The damage is `29.75 + 29.75 * GetPercent()`. Only equipping, unequipping, a hit and `OnLoad` set it: `weapon.lua` calls
  `onattack` after the hit, so a hit deals the damage of the update before it.
- `--unexecuted` lists nothing. `UpdateDamage` without a `perishable` or `weapon` (8) is a condition no scenario passes; the
  prefab always has both. The `edible` component (86-92) is commented out in the Lua.
- `perishable.lua`'s `Update` (the decay by owner, wetness and temperature) is not run; the scenarios set the freshness.
- `clipsNotInBank` and `dynamicClips` are empty.
- `stubs` gives a `Launch` that only pushes `launched`.
- `OnHauntLaunch` in this Lua makes no roll and writes no `cooldown`, unlike the one the earlier item profiles recorded, so the
  schema's `haunt` has only `speed` and `value`.
- The skins' `dynamic/hambat_*` archives, the icon and the `groundItems.json` row are not imported yet: `hambat` is not an
  item of `c_give` or `c_spawn` until the port adds it to `import-ground-items.py`.

## Tent (`tent`)

```bash
python3 packages/prefab/scripts/import-building-skins.py --prefab tent --check
pnpm extract:lua --prefab tent
pnpm extract:lua --prefab tent --unexecuted
pnpm extract:lua --prefab tent --check
for fn in PlaySleepLoopSoundTask stopsleepsound startsleepsound onhammered onhit onfinishedsound onfinished onbuilt_tent \
  onignite onwake onsleep onsave onload temperaturetick common_fn tent; do
  pnpm extract:lua --prefab tent --state-drafts --scaffold "$fn"
done
```

`prefabs/tent.lua` returns `tent` and `siestahut`, both built on `common_fn`; `tools/profile/tent-profile.mjs` holds
both profiles and this section covers the tent. It sets no stategraph
and no brain and has no child entity, so `--declarations` and `--replay` do not apply: the steps of the MasterSim scenarios are
its replays. Those with steps run the original `sleepingbag.lua` and `finiteuses.lua`; the sleeper's `sleepingbaguser` and
`temperature`, and the other components, are stand-ins.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | client construction | bank and build `tent`, looping `idle`, one facing; tags `tent`, `structure`; icon `tent.png` |
| `placer` | `tent_placer` | bank and build `tent`, looping `idle` |
| `master` | the eight skins, the `SLEEP_*` and `TENT_USES` tuning | hammer 4, 15 uses, health 2, hunger -1, drying 1; each skin only calls `SetSkin(name, "tent")` |
| `master-seed-43` | a second seed | the propagator's draws, inside the medium preset's ranges |
| `master-sleep` | `onbuilt`; a sleep, one sound round, a temperature tick at 20, a wake; a hit while empty; a sleep a hit ends; save | Play `place`, Push `idle`; Play `sleep_loop`, sounds every 65 frames after 33 and 47; 21; Push `idle`, both tasks cancelled, 14/15 uses; Play `hit`, Push `idle`; the second hit pushes `idle` again as it wakes the sleeper, 13/15; `{}` |
| `master-warm`, `master-no-temperature` | a temperature tick at 40, and without a temperature | no `SetTemperature` |
| `master-ignite` | asleep, `Ignite` and its `onignite`, save, hammered | the sleeper wakes; `{ burnt = true }`; `Extinguish`, `DropLoot`, `collapse_big` of `wood`, `Remove` |
| `master-finished` | the last use, spent by a wake; the task; `animover` | Push `idle`, Play `destroy`, `tent_dis_pre`, `persists` false; `tent_dis_twirl` after 16 frames; `Remove` |
| `master-hit-finished` | the last use, spent by a hit | Play `hit`, Push `idle` twice, Play `destroy` |
| `master-burnt` | burnt down asleep; save, hit, hammered | Play `burnt` looping, then `RemoveComponent("sleepingbag")` wakes the sleeper, whose `onwake` pushes `idle` and spends a use; `{ burnt = true }`; the hit plays nothing |
| `master-burnt-finished` | burnt down asleep on the last use | `onfinished` returns at the `burnt` tag |
| `master-load` | `OnLoad` with nothing, an empty table and `burnt` | only the last plays `burnt`; saved again as `{ burnt = true }` |

- `--unexecuted` lists four regions, all of them the siesta hut's: `onbuilt_siestahut` (83-87), `temperaturetick`'s `is_cooling`
  branch (128-131), `common_fn`'s extra tag (152-153) and `siestahut` (222-238).
- `clipsNotInBank` and `dynamicClips` are empty; `inst.sleep_anim` is resolved to the one value `tent()` gives it.
- `clipSeconds` are the bank's own clip lengths: `sleep_loop`'s is the period of the sleep sounds, `destroy`'s the `animover`
  that removes the tent.
- `hearIgnite` keeps the callback the sleeper registers for the tent's `onignite`, as the recorder does not dispatch events
  between entities; `pushIgnite` then runs it.

## Siesta Lean-to (`siestahut`)

```bash
python3 packages/prefab/scripts/import-building-skins.py --prefab siestahut --check
pnpm extract:lua --prefab siestahut
pnpm extract:lua --prefab siestahut --unexecuted
pnpm extract:lua --prefab siestahut --check
for fn in stopsleepsound onhammered onhit onfinishedsound onfinished onbuilt_siestahut onignite onwake onsleep onsave onload \
  temperaturetick common_fn siestahut; do
  pnpm extract:lua --prefab siestahut --state-drafts --scaffold "$fn"
done
pnpm extract:lua --scaffold prefabs/carnival_sparkle_bush.lua --state-drafts
```

The other prefab of `prefabs/tent.lua`, with the tent's scenarios. It has no stategraph and no brain either, so `--declarations`
and `--replay` do not apply. Every callback the tent section describes runs the same way, except:

| Scenario | Recorded result where it differs from the tent |
| --- | --- |
| `client`, `placer` | bank and build `siesta_canopy`; the extra tag `siestahut`; icon `siestahut.png` |
| `master` | three skins; `SetSleepPhase("day")`, hunger -1/3, `is_cooling`, 15 uses (`SIESTA_CANOPY_USES`) |
| `master-sleep` | `lean_to_craft` as it is built; `sleep_anim` is nil, so a sleep and a wake play nothing and start no sound; the tick at 50 sets 49; the second hit plays `hit` and pushes `idle` once |
| `master-warm`, `master-no-temperature` | a tick at 40, and without a temperature: no `SetTemperature` |
| `master-finished`, `master-hit-finished`, `master-burnt`, `master-burnt-finished` | no `idle` pushed by `onwake`; `destroy` and `burnt` as the tent |
| `master-cawnival` | `siestahut_init_fn` for `siestahut_cawnival`: after 1 to 2.2 s it spawns `carnival_sparkle_bush` as a child following `siesta_canopy_shadow` at (-125, -75, 0), whose first task makes the drawn FX (looping `idle`, scale 0.75, final offset 1); `siestahut_clear_fn` removes it |

- `--unexecuted` lists eight regions, none in the hut's scope: the tent's sleep sounds (16-18, 21-25, 29-36), `onbuilt_tent`
  (77-81), the two `sleep_anim` branches (96-98, 107-109), the warming branch (132-133) and `tent` (205-220).
- `clipsNotInBank` and `dynamicClips` are empty for the hut's bank and for the bush's. `inst.sleep_anim` resolves to no clip.
- `prefabskin.lua` is outside the files `--scaffold` accepts: `siestahut_init_fn` (1919-1936) and `siestahut_clear_fn`
  (1937-1944) have no scaffold. `CAWNIVAL_SKIN` sets `SKIN_FX_PREFAB` as `CreatePrefabSkin` would; the config checks the prefab
  against the skins that `master` records from `skinprefabs.lua`.

## Salt box (`saltbox`)

```bash
python3 packages/prefab/scripts/import-building-skins.py --prefab saltbox --check
pnpm extract:lua --prefab saltbox
pnpm extract:lua --prefab saltbox --unexecuted
pnpm extract:lua --prefab saltbox --check
for fn in onopen onclose onhammered onhit onbuilt fn; do
  pnpm extract:lua --prefab saltbox --state-drafts --scaffold "$fn"
done
```

`prefabs/saltbox.lua` sets no stategraph and no brain and has no child entity, so `--declarations` and `--replay` do not apply:
the steps of the MasterSim scenarios are its replays. Every component is a stand-in.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | client construction | bank and build `saltbox`, `closed` without a loop, one facing; tags `saltbox`, `structure`; icon `saltbox.png`; no physics |
| `placer` | `saltbox_placer` | bank and build `saltbox`, `closed` |
| `master` | the four skins, `PERISH_SALTBOX_MULT` and `HAUNT_COOLDOWN_SMALL` | hammer 2, perish rate 0.25, hail 2 work and 1 moon glass, both container sounds skipped; each skin only calls `SetSkin(name, "saltbox")` |
| `master-use` | `onbuilt`; open, close, open; `onwork` with 1 and 0 left; `onfinish` | Play `place`, Push `closed`, `place`; Play `open`, `open`; Play `close`, `close`; Play `open`, `open`; twice Play `hit`, `DropEverything`, Push `closed`, `Close`; `DropLoot`, `DropEverything`, `collapse_small` of `metal`, `Remove` |
| `master-haunt` | the hauntable's callback | `false`, and no other call |
| `master-snow`, `master-hail` | workable hail with and without snow cover | the snow symbol from `lunarhail_snow_buildup` and `lunarhail_buildup` |

- `--unexecuted` lists nothing. `clipsNotInBank` and `dynamicClips` are empty.
- The recorded container is a stand-in, so its `Close` does not run `onclose`. In the game, hitting an open box ends on `close`
  instead of `closed`; the TS test covers it with the real component.
- `containers.lua`'s `params.saltbox.itemtestfn` (1049-1055) is outside the prefab file and `--scaffold` does not take
  `containers.lua`; the port writes it by hand from the source.

## Ice box (`icebox`)

```bash
python3 packages/prefab/scripts/import-building-skins.py --prefab icebox --check
pnpm extract:lua --prefab icebox
pnpm extract:lua --prefab icebox --unexecuted
pnpm extract:lua --prefab icebox --check
for fn in onopen onclose onhammered onhit onbuilt fn; do
  pnpm extract:lua --prefab icebox --state-drafts --scaffold "$fn"
done
pnpm extract:lua --state-drafts --scaffold prefabs/icebox_crystal_fx.lua
pnpm extract:lua --state-drafts --scaffold prefabs/icebox_coffin_bat_fx.lua
```

`prefabs/icebox.lua` sets no stategraph and no brain, so `--declarations` and `--replay` do not apply: the steps of the MasterSim
scenarios are its replays. The components are stand-ins; the skins' `icebox_init_fn` and `icebox_clear_fn` and the FX prefabs are
the original Lua. `taskHandles` keeps `_killtask`, and `animationLengths` gives `GetCurrentAnimationLength` the seconds of each clip.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | client construction | bank `icebox`, build `ice_box`, `closed` without a loop, one facing; tags `fridge`, `structure`; icon `icebox.png`; `ice_box_LP` as `idlesound`; no physics |
| `placer` | `icebox_placer` | bank `icebox`, build `ice_box`, `closed` |
| `master` | the six skins and `HAUNT_COOLDOWN_SMALL` | hammer 2, both container sounds skipped; five skins set `frost_fx`, `icebox_coffin` sets `open_fx` |
| `master-use` | `onbuilt`; open, close, open; `onwork` with 1 and 0 left; `onfinish` | Play `place`, Push `closed`, `icebox_craft`; Play `open`, `icebox_open`; Play `close`, `icebox_close`; Play `open`, `icebox_open`; twice Play `hit`, `DropEverything`, Push `closed`, `Close`; `DropLoot`, `DropEverything`, `collapse_small` of `metal`, `Remove` |
| `master-haunt` | the hauntable's callback | `false`, and no other call |
| `master-snow`, `master-hail` | workable hail with and without snow cover | the snow symbol from `lunarhail_snow_buildup` and `lunarhail_buildup` |
| `master-icebox_<skin>` (advent, crystal, kitchen, porcelain, victorian) | worn; `onopen` twice, `onclose` 0.5 s into `loop`, `Kill` again, its task, `onclose`, `onopen`, taken off | one FX: Play `pre`, Push `loop`, `cold_air` and `blink_dot` from the skin; `Kill` waits for the rest of the clip once, then Play `pst` and removal after its length and two frames; the second FX is killed by `icebox_clear_fn` |
| `master-reskin-open` | open, then worn | the frost starts at once |
| `master-icebox_coffin-42` to `-46` | worn; `onopen` at 0, 1.2 and 1.3 s | two `icebox_coffin_bat_fx`; `bat1`, `bat2` or `bat3` by seed, nine flaps 5 or 6 frames apart with falling volume; the proxy goes after 1 s, the bats with `animover` |

- `--unexecuted` lists nothing. `clipsNotInBank` and `dynamicClips` are empty for the box and for each FX bank.
- The recorded container is a stand-in, so its `Close` does not run `onclose`: in the game, hitting an open box ends on `close`.
- `--scaffold` takes neither `prefabskin.lua` (`icebox_opened`, `icebox_closed`, `icebox_init_fn`, `icebox_clear_fn`, 3735-3797)
  nor `containers.lua` (`params.icebox.itemtestfn`, 1019-1041); the port writes them by hand from the source.

## Crock pot (`cookpot`)

```bash
python3 packages/prefab/scripts/import-building-skins.py --prefab cookpot --check
pnpm extract:lua --prefab cookpot
pnpm extract:lua --prefab cookpot --unexecuted
pnpm extract:lua --prefab cookpot --check
for fn in onhammered onhit startcookfn onopen onclose SetProductSymbol spoilfn ShowProduct donecookfn continuedonefn \
  continuecookfn harvestfn getstatus onbuilt onsave onload onloadpostpass cookpot_common cookpot_common_master \
  MakeCookPot fn; do
  pnpm extract:lua --prefab cookpot --state-drafts --scaffold "$fn"
done
pnpm extract:lua --state-drafts --scaffold components/stewer.lua
```

`prefabs/cookpot.lua` sets no stategraph and no brain, so `--declarations` and `--replay` do not apply: the steps of the MasterSim
scenarios are its replays. In them `stewer.lua`, `container.lua`, `containers.lua` and `cooking.lua` are the original Lua, and
`dispatchEvents` lets the stewer hear the container. The burnable, workable, lootdropper and the items are stand-ins. A cook
opens the pot, fills it and lights it; `time` sets `GetTime()`, and `taskAt` runs the stewer's task at its delay.

| Scenario | Input | Recorded result |
| --- | --- | --- |
| `client` | client construction | bank and build `cook_pot`, `idle_empty`, one facing; tags `structure`, `stewer`; `cookpot.png`; obstacle radius 0.5; Light off, radius 0.6, falloff 1, intensity 0.5 |
| `placer` | `cookpot_placer` | bank and build `cook_pot`, `idle_empty` |
| `master`, `master-seed-43` | eight skins; two draws of the propagator | hammer 4, `HAUNT_TINY`, small hail, medium burnable of 20 s, small propagator; `cookpot_cauldronp` wears `cookpot_cauldron` |
| `master-cook` | `onbuilt`; open, four ingredients half fresh, close, `StartCooking`; hit while cooking and when done; harvested by its chef at 1000 s | Play `place`, Push `idle_empty`; Play `cooking_pre_loop`; Play `idle_empty`; Play `cooking_loop`, Light on; Play `hit_cooking`, Push `cooking_loop`; after 14.9985 s Play `cooking_pst`, Push `idle_full`, Light off; Play `hit_full`, Push `idle_full`; `learncookbookrecipe`, 0.75 of the time left as the percent, `GiveItem`; Play `idle_empty`; status `EMPTY`, `COOKING_SHORT`, `DONE`, `EMPTY`; the second `Harvest` returns nothing |
| `master-spoil` | lit while open, by nobody; the product's task falls due; harvested by nobody | `onstartcooking` before `Close`, so `onclose` only plays its sound; `chef_id` is `false`; `spoiled_food` shows in `swap_mid` with no new clip; `LaunchAt` |
| `master-low`, `master-mid`, `master-hat` | `icecream`, `wetgoop`, `batnosehat` | `swap_low`; `swap_mid`; `swap_mid` from `hat_batnose`'s `swap_cookpot`, `COOKING_LONG` above 15 s, no spoil task |
| `master-hit` | `onhit` while closed, open and closed; `onfinish` | Play `hit_empty`, Push `idle_empty`; the open pot closes first, with one close sound; the ingredient drops, `DropLoot`, `collapse_small` of `metal` |
| `master-hammer-done`, `-cooking`, `-burning` | `onfinish` | the product is launched; nothing of what still cooks; `Extinguish` first, and `burnt` in the save |
| `master-burnt-cooking`, `-open`, `-done` | `onburnt`; then status, save, hit, hammer | Play `burnt` looping; `DropEverything`, `Close`, no container; `StopCooking("fire")` spawns the product, no stewer; Light off; `BURNT` |
| `master-load` | `OnLoad` of nothing, `{}` and `burnt` | nothing twice, then `burnt` |
| `master-load-cooking`, `-done`, `-spoiled`, `-restart`, `-empty` | `stewer:OnLoad` | `cooking_loop` and the rest of the time; `idle_full` and its spoil task; `idle_full` of `spoiled_food`; `cooking_loop`, then `dostew` at once; nothing |
| `master-long-update` | `LongUpdate` of 5, 100, 1000 and 4800 s | 9.9985 s left; done with 4709.9985 s left; 3709.9985 s left; spoiled |
| `master-additems` | `OnLoadPostPass` without data, with `{}`, with `carrot` and `log` | `GiveItem` keeps the carrot and drops the log beside the pot |
| `master-snow`, `master-hail` | workable hail with and without snow cover | the snow symbol from `lunarhail_snow_buildup` and `lunarhail_buildup` |

- `--unexecuted` lists `cookpot_archive` (255-261) and `cookpot_archive_master` (263-265), which belong to `archive_cookpot`, and the
  `CREATING_SCRAPBOOK_DATA` branch (305-307), which only the scrapbook export runs. None is in scope.
- `clipsNotInBank` and `dynamicClips` are empty. The bank's `cook_pot` clip is not played.
- `ShowProduct`'s `overridebuild` is only set for a mod's product (`IsModCookingProduct`, 138); the recording has no mods.
- `packages/prefab/tests/cookPotReplay.test.ts` runs every scenario with steps on the TS pot and compares the calls, but `master-hat`: the
  hat of `preparednonfoods.lua` is not ported. The TS stewer's tasks run at the first tick at or after their time, up to a tick late.
- `--scaffold` does not take `containers.lua` (`params.cookpot`, 348-387) or `prefabskin.lua` (`cookpot_init_fn`, 2326-2334).

## Nightmare clockworks (`knight_nightmare`, `rook_nightmare`, `bishop_nightmare`)

Each is the constructor of its normal piece with `nightmare_common_postinit` and `nightmare_master_postinit`, and the same
stategraph, brain and callbacks. Repeat the commands for each piece.

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab knight --check
pnpm extract:lua --prefab knight_nightmare
pnpm extract:lua --prefab knight_nightmare --unexecuted
pnpm extract:lua --prefab knight_nightmare --declarations
pnpm extract:lua --prefab knight_nightmare --replay
pnpm extract:lua --prefab knight_nightmare --scaffold nightmare_common_postinit --state-drafts
pnpm extract:lua --prefab knight_nightmare --scaffold nightmare_master_postinit --state-drafts
pnpm extract:lua --prefab knight_nightmare --check
node --test tools/profile/nightmare-clockwork-scenes.test.mjs
```

`nightmare-clockwork-profile.mjs` reuses the scenarios of the normal profile. Generation fails when the construction
differs from the normal piece's by anything but the postinits (build, tags `cavedweller` and `shadow_aligned`,
`acidinfusible`, loot table, sound fields; no `MakeHealthRegen`), when a replay enters other states than the normal one, or when a
clip is missing from the bank that the normal piece has.

| Scenario | Expected |
| --- | --- |
| `client`, `master` | the construction above |
| `replay-idle`, the chase or charge, `replay-attacked`, `replay-electrocute`, `replay-death`, `replay-sleep` | the states of the normal piece, with the nightmare sound paths |

The branches the normal profiles list as unexecuted hold here too; those that only the normal profile replays (stun hits,
leaders, going home, dodging) are not repeated. Also not run: `normal_*_postinit`, every `YOTH_*` function, and
`onruinsrespawn` with the stategraphs' `ruinsrespawn` (SGknight 216-238, SGbishop 181-203, SGrook 435-458), which belong
to the ruins respawners. `blast` and `sinking` do not apply (no `workable`, `inventoryitem` or tag `structure`).

The port is in `knight.ts`, `rook.ts` and `bishop.ts`; their tests run the replays, and `combatScenes.test.ts` both scenes.

## Broken clockworks (`chessjunk1`, `chessjunk2`, `chessjunk3`)

All three are `Junk(style)` of `prefabs/chessjunk.lua` (225-229) and share every callback. They have no stategraph, brain,
child entity or skin, so `--declarations` and `--replay` do not apply. Repeat the `--prefab` commands for each ID.

```sh
python3 packages/prefab/scripts/import-rocks.py --prefab chessjunk --check
pnpm extract:lua --prefab chessjunk1
pnpm extract:lua --prefab chessjunk1 --unexecuted
# SpawnScionAtXZ, OnPlayerRepaired, OnRepaired, OnHammered, OnHit, OnSave, OnLoad, YOTH_OnLootPrefabSpawned, BasePile, Junk
pnpm extract:lua --prefab chessjunk1 --scaffold OnHammered --state-drafts
pnpm extract:lua --scene chessjunk1 --scaffold 'prefabs/chessjunk.lua#SpawnScionAtXZ' --state-drafts
pnpm extract:lua --scaffold 'components/followermemory.lua#FollowerMemory:RememberLeaderDetails' --state-drafts
pnpm extract:lua --prefab chessjunk1 --check
node --test tools/profile/chessjunk-scenes.test.mjs
```

| Scenario | Expected |
| --- | --- |
| `client`, `master`, `master-seed-43` | `idle<style>` once, tags `blocker`, `chess` and `mech`, `HAMMER` 3 of 6, repaired by `gears`; nothing drawn at random |
| `master-hammer` | `hit<style>`, then `idle<style>`; the last blow with the roll lost: `DropLoot`, `Remove`, `collapse_small` in metal |
| `master-hammer-scion` | the roll won: `ms_sendlightningstrike`, `maxwell_smoke`, the scion, `combat:SetTarget` |
| `master-hammer-untargetable` | the same at a roll of the chance itself, for a hammerer `CanTarget` refuses |
| `master-repair` | at 4 of 6 the repair sound, `hit`, `idle`; at 6 `hit` in a loop, the sound, and 0.7 s later 10% `gears`, `DropLoot`, `Remove`, a scion that asks the repairer, then the players within 20, then remembers; `OnSave` before and after |
| `master-load` | nothing without data; `OnLoad` repeats the repair without a doer and restores `repairerid` and `repairerchar` |
| `master-yoth` | in `year_of_the_knight`, styles 1 and 2 add `redpouch_yoth` (0.66 and 1), wrapped around a `lucky_goldnugget` |

The standard chain `blast` is recorded for `chessjunk1`; the other two refer to it. `fire` does not apply (no `burnable`
or `propagator`), nor `sinking` (no `inventoryitem` or tag `structure`). The scenes of their own are listed under
[Scenes of several entities](#scenes-of-several-entities).

`clipsNotInBank` and `dynamicClips` are empty. `--unexecuted` lists 64-65, 191-194 (scrapbook data), and
`RandomJunkFn` and `onruinsrespawn`, which only `chessjunk`, `chessjunk_ruinsrespawner_inst` and `chessjunk_spawner` run; for style 3 also the pouch (145-159, 201-203). 64-65 is the
`break` once a player is befriended: Lua folds it into the jump of its `if`, so no line of it is ever counted, but
`repair-doer-dead` takes it.

The port is `packages/prefab/src/chessjunk.ts`. `chessjunkReplay.test.ts` runs every scenario with steps but `master-yoth`
(there are no special events), and `chessjunkScenes.test.ts` the scenes of its own, with whom the scion
targets, follows or remembers. `standardScenes.test.ts` has the blast.
