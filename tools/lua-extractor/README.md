# DST Lua prefab extraction pilot

Run these commands from the repository root. Set `DST_LUA_ROOT` to the directory containing the original `tuning.lua` and `prefabs/`, or pass it via `--source-root`.

```sh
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
pnpm extract:lua --state-analysis components/burnable.lua
pnpm extract:lua --state-analysis components/propagator.lua | jq '.sites[] | select(.kind == "engine-retained")'
pnpm extract:lua --scaffold components/burnable.lua --state-hints
pnpm extract:lua --scaffold 'components/propagator.lua#Propagator:OnUpdate' --state-hints
pnpm extract:lua --scaffold components/propagator.lua --state-drafts
pnpm extract:lua --scaffold components/burnable.lua --state-drafts
pnpm extract:lua --scaffold prefabs/plantables.lua --state-drafts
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
- `accepts` is the least and most arguments the TS method takes. `(passes 1, TS takes 2)` marks a Lua call the port does
  not accept as written, so the port dropped, split or reordered a parameter.
- When the method does not match the state owner's name, it follows `via`: `Entity.tags via HasTag("player")`.

A `lua-retained` site describes its field. `type` follows the name, `assigned` is the type of a written value, printed when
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

With `--state-drafts`, a write of a field without a mapping follows its TS declaration: `this.lit = !this.wet`, or `.set(...)` on
a writable signal, with the `null` or `undefined` that the type takes. These keep the hole: a field that the class only reads, a
value that the type cannot take, a length or speed (nothing says its unit), and a field with a Lua property setter, unless the
setter only copies to the replica, the TS class has an accessor, or the setter only adds tags and the field is a signal.

With `--state-drafts`, the types of a field come from the first of these that has it ([field-types.mjs](field-types.mjs)): its
state-api.mjs mapping, its declaration in the ported class, and what the Lua assigns to it.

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
   Lua name. A component's port that holds the task as a type without
   `Cancel(): void`, such as `ComponentTimer`, keeps the TODO.
   Writes still need a mapping. `luaModuleFunction(module, name)` maps a function of a module bound by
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
   `x.worldServices?.spawnPrefab?.(id, x.getPosition())`, or `fx?.spawn` for a world FX prefab.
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
   [the type solver](type-solver.mjs) narrows it to one by its uses: beside `v:HasTag("busy")`,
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
- `HANDLE_NOTES` gives an `// API map:` line to engine handle calls that have no TS statement of their own: `entity:AddTransform` and `entity:AddAnimState`, and the `Transform:Set*Faced` facings, which an instance subclass writes in its `setRotation` override.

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
  function `local function onvalue(self, value)`, keeps `self`; a static method has no `self`, so a draft that uses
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
| `SpawnPrefab("explode_small").Transform:SetPosition(inst.Transform:GetWorldPosition())` | `inst.worldServices?.fx?.spawn("explode_small", inst.getPosition())` for a prefab in `world_fx.ts` `FX_PREFABS`, otherwise `inst.worldServices?.spawnPrefab?.(id, inst.getPosition())` |
| `Vector3(x, y, z)`, `Vector3(inst.Transform:GetWorldPosition())`, `inst:GetPosition()` | `new Vector3(x, y, z)`, `inst.getPosition()`, `inst.getPosition()` |
| `pos - pos0`, `pos0 + d`, `diff * s`, `v / s`, `-v`, `a == b` between Vector3 values | `pos.clone().sub(pos0)`, `pos0.clone().add(d)`, `diff.clone().multiplyScalar(s)`, `v.clone().divideScalar(s)`, `v.clone().negate()`, `a.equals(b)` (a local is a vector when every value assigned to it is; a new vector is not copied again) |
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
`const PIG_TOKEN_PREFAB: string = "pig_token";` when a function of a whole-file scaffold uses it in code. Numbers are
not: they may be DST lengths.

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

`x = SpawnPrefab(id)`, with a local or an entity field for `x`, is code through the world of an entity in scope
([spawn-prefab.mjs](spawn-prefab.mjs)): `inst._light = inst.worldServices?.spawnPrefab?.("yellowamuletlight", owner.getPosition());`.

- TS spawns at a position, which Lua sets later. It is read from the first `Transform:SetPosition` or `entity:SetParent`
  of `x` after the spawn, when that is the position of an entity or a vector known at the spawn. Any other is
  `TODO<Vector3>(n)`. A `SetPosition` in the same block that only repeats it becomes a comment.
- The interface of a prefab without a TS class declares the field, `_light?: PrefabInstance`, when the file only ever
  assigns it a spawned prefab or nil and the entity classes have no such member.
- `worldServices.fx.spawn` returns no entity. An effect of `world_fx.ts` is code when the Lua only places it, as
  `inst.worldServices?.fx?.spawn("explode_small", inst.getPosition());`, and keeps its hole otherwise.
- A spawn with a skin keeps its hole: `spawnPrefab` takes none.
- `SpawnPrefab("x").Transform:SetPosition(x, y, z)` keeps its chain:
  `inst.worldServices?.spawnPrefab?.("x", inst.getPosition())?.setPosition(x, y, z);`. The spawner needs the position too,
  since it registers the entity there. An effect of `world_fx.ts`, whose spawner returns nothing, and
  `SetPosition(e.Transform:GetWorldPosition())` are the spawn at that position. Without an entity that leads to the world,
  the chain is the draft `SpawnPrefab("x").setPosition(x, y, z)`.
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
- A source that is `TheWorld` keeps the whole hole: its events go through `worldEvents`.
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
- A field that a ported class or `PrefabInstance` would have to declare, and one that also holds other values, keeps its hole.

`// API map: entityscript.lua reads inst.displaynamefn. No TS code does yet.` marks a field that Lua files outside the prefab
read under a usual name of an entity ([field-ports.mjs](field-ports.mjs)). The assignment compiles but has no effect until
the port of that code.

A receiver that is a choice of entities, `(inst.entity:GetParent() or inst).Transform:GetWorldPosition()`, is
`(inst.entityParent ?? inst).getPosition()`. It is code when both sides are known. `Transform:GetRotation()` of a known
entity is the number `inst.rotation`, also inside arithmetic, and drafts as `.rotation` for another. `DEGREES` and
`RADIANS` are code too, with their import from `packages/behaviours/src/simutil.ts`: `let theta = inst.rotation * DEGREES;`.
`PI` is `Math.PI`, and `PI2` and `TWOPI` are both `PI2` of the same module.

`inst:AddComponent("health")` and `inst:RemoveComponent("health")` are calls of `components.ts`
([component-calls.mjs](component-calls.mjs)): `addComponent(inst, 'herdmember', HerdMember, TODO<HerdSpawn>(12));`,
with the imports of both.

- An argument that the TS constructor takes and the Lua does not have, such as a spawn function, is a hole
  of its type, and the `// API map:` line above names the constructor's parameters. One that may be `undefined` is not a
  hole.
- Game time is not a service: the global `scheduler` and `GetTime()` of `packages/signals` are what Lua's globals are,
  and no constructor takes them. Nor are component updates: a component calls `inst.StartUpdatingComponent(self)`, and
  the global tables of `packages/prefab/src/update.ts` visit it.
- A world service (`getWatchWorldContent`) is `world.<service>` in a function that makes an entity and
  returns it, also for a parameter that its class leaves optional. Such a function takes `world: PrefabWorld` before its
  Lua parameters when its code or a function that it calls reads it, as `fn(world)` does in the ports, and
  `common(false)` is then `common(world, false)`. The scaffold declares `PrefabWorld`, and `SpawnPrefab` in these
  functions uses `world` too. `PrefabWorld` requires the services that the code uses, so a world without them is a type
  error. In any other function the service is that of `inst.worldServices`, which `CreateEntity(world)` binds. An entity
  that such a function makes gets the world of the one it knows: `CreateEntity(inst.worldServices)`. A function with a
  Lua name `world`, or that the Lua stores in a field, takes no `world` and keeps the hole.
- `LootDropper` gets `instLootSpawner(inst)`, which spawns in the world that the entity is in when it drops loot. A
  `unitsPerMeter`, `unitScale` or `worldScale` is `WORLD_SCALE`.
- `Equippable` starts with `'hand'`, as the Lua constructor does; `equipslot = 'body';` follows where the Lua sets it.
- An item is a special case: the constructor of `ItemEntity` adds `perishable`, and `inst.AddFueled()` and
  `inst.AddTemperature()` add components that the item follows.
- `local health = inst:AddComponent("health")` holds the component, so that calls and fields of `health` are code too.
- A generic class gets the type arguments that the entity declares where TS would infer others: `WaterSource<ItemEntity>`.
- The call stays a hole when the component has no TS class, when its constructor needs more than the entity has (`Tool` on
  an entity that is not an item, `FireFX`), and when the port has to choose its type arguments (`Container`).

`#list` is `list.length`, and `table.insert(list, x)` is `list.push(x);`, or `list.splice(0, 0, x);` for
`table.insert(list, 1, x)`. An inserted value that is not known is a `TODO<unknown>(n)`.
`table.remove(list)` is `list.pop();` and `table.remove(list, i)` is `list.splice(i - 1, 1);`, followed by `[0]` where the
element is read: `let fx = list.splice(i - 1, 1)[0] as PrefabInstance;`, with the type that the code after it needs. An `i` of 0
removes nothing in Lua and the last element in TS. A name whose length the file takes or that these calls change, and that nothing else says is a string or an object, is an
`unknown[]`: `local items = {}` is `let items: unknown[] = [];`. A field such as `#inst.debris` is one too when the file
gives it a table without keys and no other kind of value ([list-fields.mjs](list-fields.mjs)): the interface of the prefab
declares `debris?: unknown[];`, and an entity of another type is a `PrefabInstance & { debris?: unknown[] }`. A
component's own `self.list` is a field of its class by the same rules, unless the file gives it a named key too:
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

Each parameter has a type parameter of its own, as in `CanResist<AttackerTypeUnknown>(attacker: AttackerTypeUnknown)`:
constrain it or replace it with the real type when porting. [type-solver.mjs](type-solver.mjs) narrows it by every use
in the file. Values that must be of the same kind, such as the two sides and the result of `a - b` or a `self` field and
what is assigned to it, are narrowed together: `(self.pos - pos):LengthSq()` makes `pos` a `Vector3`. Loop variables get
their type in the `Iterable`. The order of the statements does not matter: after `local n = p:Cross(p)`, a later
`p:LengthSq()` still makes `n` a `Vector3`. A name has one type in its whole scope, so a test such as
`type(x) == "number"` does not narrow it.

- A name that is compared with `<`, passed to `math`, added to a number or multiplied with is a `number`.
- A name that Vector3's own methods are called on, or that is added to a vector, is a `Vector3`.
- A name passed as a tag or used with `..` and a string default is a `string`.
- A name that a method only EntityScript has is called on, such as `HasTag`, or whose `components` are read, is an
  entity: `PrefabInstance` in a prefab file, and elsewhere a constraint to the methods called,
  `AttackerTypeUnknown extends { hasTag(tag: string): boolean }`. `IsValid`, `IsAsleep`, `PushEvent` and `Remove` are methods of
  other classes too and prove nothing.
- A name that may be a number or a vector is `PosTypeUnknown extends number | Vector3`, and `self.pos - pos` is
  `TODO<PosTypeUnknown>(n)`.
- A name that only one component's methods are called on gets a comment that names the component's Lua file.
- `| undefined` is added when the body also tests the name for nil. Uses that disagree leave the type open.

`self`, rest parameters and constructor parameters stay `unknown`.

### Return types

A function returns the type that all of its `return` statements have ([return-types.mjs](return-types.mjs)): an entity,
a literal, a comparison, arithmetic, a known read, or the call of another function of the file. In `amulet.lua`,
`commonfn` returns `AmuletPrefabs`, and `red`, whose `inst` comes from `commonfn(...)`, returns `AmuletEntity`. A
`return` without a value, and a body that ends without one, add `| undefined`.

Any other function that returns a value has a return type of its own name, which its callers use:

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

The source-only solver follows the local callback in `inst:ListenForEvent("timerdone", OnTimerDone)` by lexical
binding. The callback receives the event source first, as a regular parameter: the receiver, or the explicit third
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
pnpm extract:lua --prefab stagehand
pnpm extract:lua --prefab stagehand --replay
pnpm extract:lua --prefab stagehand --check
node --test tools/lua-extractor/*.test.mjs tools/profile/*.test.mjs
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
- With `world: true`, an `eater` keeps `eater.lua`'s default diet when the constructor called no `SetDiet` (the
  player).
- `combat: true` gives the recorder's combat stand-in the queries a brain and graph make, from `combat.lua` and
  `combat_replica.lua`: `HasTarget`, `InCooldown` (`StartAttack` stamps the time), `IsValidTarget`,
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
- `{ componentCall: ['pollinator', 'Pollinate', 'flower1'] }` calls a method of the replay entity's component, an
  argument naming a replay entity passing that entity. `{ event, data, dataTargets: ['attacker'] }` replaces the named
  `data` fields with replay entities. The replay entity stands on valid ground (`IsOnValidGround`).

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
| `commonstates.lua` sink, wash-ashore, void fall and abyss drop (2102–2435) | Need water or void terrain (`drownable`); outside these replays. Port from source when drowning is ported. |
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

## Farm plot and plant_normal

`farmplot-config.mjs` runs `prefabs/farmplot.lua`, with `prefabs/farm_decor.lua` for the decor pieces, for
`slow_farmplot` and `fast_farmplot`. Its scenarios are client, MasterSim with `setfertilityfn` at each fertility
threshold, burnt (`burnable:SetOnBurntFn`, then `burntup` and `OnSave`) and hammered. The generated
`SLOW_FARMPLOT_CONFIG` holds each plot's level, minimap icon, `grower` setup, and normal and burnt decor lists.

`plant-normal-config.mjs` runs `prefabs/plant_normal.lua` for `plant_normal` and the three `plant_dug_*_fx`. The
`matured` scenario sets a carrot crop and runs the `crop` mature and wither callbacks. The recorder stores the `crop`
`Set*` callbacks and records `grower:Reset`.

## Shadow creatures

`shadowcreature-config.mjs` records `prefabs/shadowcreature.lua` for both prefabs `MakeShadowCreature` returns,
`crawlinghorror` and `terrorbeak`, on the client and MasterSim, into `generated/crawlinghorror.schema.ts`. The config
holds each creature's art, mult colour, tags, walk speed, health, combat values, sanity reward and `inst.sounds`, and
the shared `shadow_creature` loot table, `SHADOWCREATURE_TARGET_DIST` and the aura. `walk_pre`, `walk_pst`, `atk`
(and `walk_loop` for terrorbeak) differ in length by facing; the logical AnimState keeps the first facing's length,
as `import-animation-timings.py` does, and `facingDependent` lists them. The recorder stubs `transparentonsanity` and
`shadowsubmissive`. `TheWorld.has_ocean` is false, so the terrorbeak's `followtosea` branch does not run.

## Nightmare creatures

`nightmarecreature-config.mjs` records `prefabs/nightmarecreature.lua` for `crawlingnightmare` and `nightmarebeak`, on
the client and MasterSim, into `generated/crawlingnightmare.schema.ts`: the art, tags, stats and sounds of each data
row (their TUNING values are the CRAWLINGHORROR_* / TERRORBEAK_* ones), the `nightmare_creature` loot table, the
sanity aura and `NIGHTMARE_SEGS.DAWN * SEG_TIME`, the longest `ScheduleCleanup` delay. `ruinsnightmare` is not
recorded. The recorder stubs `AnimState:UsePointFiltering`.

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
`planarentity` and an `inspectable` name override; they are not applicable here. The bag has no stategraph, no
brain, no skins and no children, so there are no declarations or replays. `import-rocks.py --prefab punchingbag` mirrors
`anim/punchingbag.zip` (the bank and build). The profile loads `prefabutil` (`MakePlacer`) and declares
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

`--unexecuted`: `on_burnt`'s `activatable` removal (125–126) is unreachable for every bag (none adds `activatable`);
`basefn`'s tag loop (189–192), `lunarfn` and `shadowfn` are the other prefabs' and not applicable. The health
component's regen and the attacks that push `healthdelta`, `blocked` and `attacked` are `health.lua` / `combat.lua`
behaviour outside the recording: the scenarios push the events with the data the callbacks read.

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
