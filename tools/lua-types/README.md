# lua-types

The type table of DST Lua files: for each function, the types of its parameters, varargs, returns and locals, each
with the evidence it came from. The generators read it; they do not infer types of their own.

| Module | Gives |
| --- | --- |
| [declarations.mjs](declarations.mjs) | `indexDeclarations(file, source, { sourceRoot })`: every function of a file by declaration identity (`<file>:<line>:<column>`), its parameters and locals, and the instrumented source the profile runtime runs |
| [contracts.mjs](contracts.mjs) | What the project's TS declares at the Lua boundary: callback parameters from their registration, engine and component results |
| [flow.mjs](flow.mjs) | Compiles each function's AST once into descriptors of what it passes, assigns, writes to fields and returns |
| [visitor.mjs](visitor.mjs) | One walk of a function: its descriptors evaluated against what the solver knows, as facts about the slots they give values to |
| [versions.mjs](versions.mjs) | Which assignments of a parameter or local reach each read of it, and what the conditions around the read narrow it to |
| [solver.mjs](solver.mjs) | `solveFlow`: walks the units and keeps their facts until the types stop changing (`static` evidence) |
| [units.mjs](units.mjs) | `unitsOf`: the units of a function, each what it says of one slot, or of slots that read each other |
| [globals.mjs](globals.mjs) | The globals the DST scripts define at top level (`globalDefinitions`, `globalModules`), and what calling one returns: `class:<Name>` for a class, the first return type of a global function from its module's table |
| [uses.mjs](uses.mjs) | What each node requires of the expressions it uses (`usesOf`): an entity of `a:HasTag(x)`, a vector of `v:LengthSq()`, a list of `table.insert(t, x)`, a number of `math.floor(x)`, one kind for both sides of `a - b` or `x > 0`; walks send them back as constraints. `markEntityUses` makes a receiver an entity for the contracts |
| [builtins.mjs](builtins.mjs) | Result types of the Lua standard library calls (`string.format`, `math.max`, util.lua's `math.clamp`) and the values net variables hold |
| [component-results.mjs](component-results.mjs) | What a component's method returns by its own Lua file, where no TS class declares it |
| [recent.mjs](recent.mjs) | A cache of the values asked for last, as file-types.mjs keeps the tables of files |
| [classified.mjs](classified.mjs) | The net variables of the classified prefabs, which a replica reads on a client |
| [engine-results.mjs](engine-results.mjs) | The predicates that TS does not declare and that always give a boolean: engine methods by receiver (`TheNet:IsDedicated()`, `x.entity:IsVisible()`), methods by name (`map:IsOceanAtPoint(...)`, `x:IsValid()`) and global functions (`CanEntitySeeTarget`) |
| [file-types.mjs](file-types.mjs) | `fileTypes(file, source, sourceRoot)`: the static table of one file, keyed by where each function starts: what the scaffolds of lua-extractor read for return types; `typeOf(node)` the settled type of any expression node of the file, or for a parameter, local or field whose values give none, what its uses require, beside nil where nil is all the file gives (a field set elsewhere) |
| [slots.mjs](slots.mjs) | A slot's samples and their type text |
| [types.mjs](types.mjs) | The static solver's types: immutable, canonical sets of atoms and a table shape, whose union is idempotent, commutative and associative; `typeText` writes what slots.mjs writes for the same samples, `limitDepth` bounds nested tables |
| [facts.mjs](facts.mjs) | The static solver's facts, keyed by the function that produced them, the node, the slot, candidate or constraint, and the position: a walk replaces its function's facts at once and learns which slots changed |
| [baseline.mjs](baseline.mjs) | `write` and `compare` reproducible baselines of the type table and the scaffolds (see below) |
| [events.mjs](events.mjs) | `scanEvents(root)`: every `PushEvent` with the entity it is on and the fields of its data, every `ListenForEvent` and stategraph `EventHandler` with the fields it reads; `prefabSetup` and `eventReport`: what reaches one prefab against `EntityEventData` |
| [event-report.mjs](event-report.mjs) | `pnpm types:events [--prefab <id>]... [--event <name>]... [--json <file>]`: that report as text |
| [explain.mjs](explain.mjs) | `pnpm types:explain <file.lua> [function] [--conflicts]`: each slot of a file's functions with the facts behind its type, and the conflicts |
| [table.mjs](table.mjs) | `mergeTables(declarations, tables)`: the declarations with every source merged, a declaration first |

The runtime samples come from [tools/profile](../profile/README.md#record-the-types-of-the-lua-values): `node tools/profile/types.mjs`
records each profile with the type hook and explores what its scenarios did not run.

A value the code gives but no evidence types, such as a member read or an unknown call, is `unknown` in its slot,
so the other values of the slot are not taken for all of them. A reference to a parameter, local or result that has
no evidence yet is skipped until the solution settles, then counts as unknown too; with runtime samples, a static
`unknown` does not widen what the hook saw. A component method called on any `X.components.<name>` returns its TS
declaration, with a type parameter read as its default or constraint.

A callback's contract tells what its registration passes. A parameter that another call of the file leaves out, or passes
a literal nil (`StopBusy()`, also a `DoTaskInTime` callback), is declared `| undefined` too (`declaredParameter`).

A field is typed by the writes of the file: `self.<name>` in the methods and constructor of its class, and
`inst.<name>` of the file's entities, unless `PrefabInstance` declares the field. A field the file never writes is
unknown.

A field of `X.components.<name>` is what the TS component class declares, but in `components/<name>.lua` itself a field
of the file's class, as `self.<field>` is. Arithmetic is a number, or also a vector when
an operand is known to be one. `v:value()` of a net variable is what its constructor (`net_tinybyte`, `net_entity`, …)
holds.

`TheWorld.state.<name>`, also through a local that holds the world or its state, has the type worldstate.lua gives it
(`worldStateType` in lua-api-types.mjs), as the parameter of a `WatchWorldState` callback does.

A call of a component's method (`inst.components.rider:IsRiding()`, also through a local or `AddComponent`) has the type
its TS class declares, else the one the type table of `components/rider.lua` gives, with the reason of
`local ok, reason = c:CanDo()` too. The files that methods call in turn are followed two deep, a fixed depth, so that
components which call each other have the same types whichever file is typed first. A method of `inst.replica.rider`
reads `components/rider_replica.lua`, where `self.classified.<name>:value()` is the value of the net variable a
classified prefab (`prefabs/*classified*.lua`, classified.mjs) sets under that name. A result stays unknown where the file
gives only nil, as other files may set the field, and for a function or a table with fields.

A predicate goes into engine-results.mjs only when every Lua definition of the name gives true or false. One that can
give nil (`return inst.sg and ...`) stays out, whatever its name. `engine-results.test.mjs` checks with `DST_LUA_ROOT`
that no other class defines a method listed by name, and that worldstate.lua sets each state.

A field its uses make a list (`table.insert`, `table.remove`, `#`) is a list of unknown elements where its writes leave
it unknown or an empty table, also beside nil (`self.list = nil`), unless its table gets a named key (`self.list.name`);
and an empty table is an empty list where the slot also holds a list. The `false` of an
`and` chain is part of a boolean. A body whose last statement returns, or ends in an `if` whose every branch returns
(with an `else`), does not fall through to nil. A field of a table of constants (`TUNING.PIG_HEALTH`) has its type once
`loadLuaConstants` has run the scripts.

A read under a computed key (`names[key]`) is what the table holds, or nil: the values its constructor lists, of a
table of constants or a table a local of the file holds for good too, and what the file puts in it (`t[k] = v`,
`table.insert(t, v)`), which a field of its own, `<table>.[]`, collects (`.[key]` for the keys). Loops over the table read
the same. Nil is left out where the key comes from the table (`for i = 1, #t`, `pairs(t)`, `t[math.random(#t)]`). The
read is unknown for a table from elsewhere, and for a number written as key into a list of several kinds
(`{ x, y, false }`). Where the constructor lists only numbers, strings or booleans, a value of no known type written
later is taken for one too. What only its uses say of a parameter's fields is not put in a table's content, and a
constructor waits until its fields have evidence: a loop over the table would bring either back as evidence.

The uses of a table made empty, or with some fields, add the fields it gets later (`local entry = {}`,
`entry.time = x`); beside known fields they are optional.

The solver (solver.mjs) works slot by slot, not function by function. A unit (units.mjs) is what one function says of one
slot, its values or what its uses require: a parameter, a local and a return value are solved apart, each with only what
it reads. A unit is walked again only when a slot it read changed: each walk records what it read and replaces all its
unit's facts at once (facts.mjs), so a repeated walk adds nothing and a guess a later walk drops is gone. Slots that a
function makes read each other, also through a field (`local x = self.x`, `self.x = x`), are one unit, which each walk
settles from nothing, so that they do not hold up a value nothing gives any more. The next unit is always the first
queued one in a fixed order: taken as they arrive, an old and a new value could follow each other around a cycle for ever.

The solve has three stages, each until the queue is empty: a slot without evidence is first pending, then reads its usage
type, then reads unknown. A value without a type that comes from a slot only nil is known of yet waits for the last stage
too. Taken in this order, a guess cannot flow around a cycle (a function passing its parameter to itself, a field written
from its own read) and outlive the evidence that came later, and the result does not depend on the order of the walks;
`--order <seed>` of `baseline.mjs` checks that. Tables nest at most three deep in a fact, so a recursive structure
settles. A unit walked more than 500 times is an error naming its function and the slot it last changed.

A field of the global `TheWorld` has the class that TheWorld.ts declares (`TheWorld.Map` is a `TurfMap`), also through a
local that holds the world, and a method of it that the class has under its Lua name gives what TS declares, a tuple as
several results. A field of a generic component reads its type parameters as `PrefabInstance` where `inst.components` of
a PrefabInstance gives them that (`homeseeker?: Pick<HomeSeeker<PrefabInstance>, …>`), else as their default or
constraint, and as `PrefabInstance` where they have neither.

A call of an overloaded TS function gives what the first overload that takes the string it passes first returns:
`SpawnPrefab("shatter")` is a `ShatterFxInstance | undefined`. A string that is not known gives what the implementation
returns, which covers every overload.

One slot can be asked for alone: `slotType(declarations, { kind, id, key })` of table.mjs gives the type of a parameter,
local or result as the table of the whole file has it, without solving the others. The solve starts from the units that
write the slot and adds those that write what a walk read; when a later stage finds another, it starts again with it, so
that no unit misses a stage. What a method of another component (component-results.mjs) or a global of another module
(globals.mjs) returns is asked for this way. A scaffold reads slots all over its own file, which is solved whole, once.

Each assignment of a local, or of a parameter the function assigns, is a version of it (versions.mjs), and a read takes
the versions that can reach it in execution order: `local a = 1 local b = a a = "x" return b` returns a number. The
branches of an `if` merge where they meet, a branch that returns does not reach what follows, and a loop is entered
with every assignment of its body possible; a closure reads any version, and a variable a closure assigns is read at
every version. Conditions narrow the reads they guard: `x`, `not x`, `x ~= nil`, `x == nil` and `type(x) == "string"`,
combined with `and`, `or` and `not`, in the branches of an `if`, the body of a `while`, the rest of a block after
`if not x then return end`, and the right side of `and` and `or`. Narrowing removes nil (and false) from the value
read there, never from the parameter or local itself.

Uses flow back too. What a node requires of the expressions it uses ([uses.mjs](uses.mjs)) is a constraint on the
versions of the parameter or local they read: `a:HasTag(x)` an entity, `v:LengthSq()` a vector, `#t` a string or a list,
`math.floor(x)` and `x % n` a number, `a .. b` and `a < b` a number or a string, `x:Get()` passed last to a method that
takes coordinates a vector, a listener's first parameter an entity, a local or a field of one that the code calls
(`self.onfinish(inst)`) a function, and `type(x)` nothing at all, which keeps the other
uses from narrowing `x`. The two sides of `a - b`, `a < b` and `x or 0` are of one kind: each is what the other's known
values are, else what its uses require. What a sum or difference must be both operands must be, what a product must be
its left operand; either side of `target or inst` takes what the value must be. What a slot's uses require goes on back
to the versions the argument a call passes reads, to the value of each assignment, through a call's result to the value
the callee returns, and from a field of the file's class (`self.x`) to what is written to it, which also takes the kinds
the field's other writes give it (`self.x = 0`). A read in a closure, which takes any version, requires it of each.
Constraints meet: a number or a vector and a number is a number. Ones that do not meet are a conflict that narrows
nothing, but for tables: what the uses of `data.position` and `data.target` require makes `data` a table with both
fields, and a table with fields that must be a number or a vector is a vector.

A field of the table a parameter or local holds (`data.position`) is that field of its value's shape, and its uses
require the table to have the field. A call of a function a field, parameter or local holds (`self.fn(x)`, `fn(x)`)
passes its arguments to the functions the value can be and gives what they return. A local is all its versions, each
typed by its values or else by what its uses require. A constraint types a slot only where no value does, or where
the only value is nil (`self:SetRod(nil)`, which the uses tell the rest of): a requirement never removes the nil a caller
passes. A number or a vector, and a number or a string, say only what a value is not and type nothing; a string or a
list is a list. `typeByUses` in uses.mjs is the one place of these rules: the solver's reads, the type table and `typeOf`
of file-types.mjs all go through it. Only `typeOf` asks for the constraint as it is (`loose`): `-a` gives
`number | Vector3` there, which the scaffolds tell from no type, and `unknown` in the table. Runtime samples go through it too: a slot the hook saw
only nil in is `runtime+usage`, `EntityScript | undefined`. A slot given only values of no known type waits for the usage stage, as one without evidence does, so a
value other slots took from it cannot outlast what its uses make it. A write that reads its own field
(`self.x = self.x or y`) reads the field's other writes.

Arithmetic gives a vector where an operand is one and a number where the operands are numbers, and `%` and `^` give a
number. In a sum or difference an operand of no known type is taken for a number beside one that can be a number
(`count + 1`), while such operands alone (`a.pos - b.offset`) give no type. A product is a number where its left operand
can be one, and has no type where that operand has none (`dir * radius` may scale a vector); a quotient of operands of
no known type is a ratio, a number. `-v` is arithmetic too. A side of `or` or `and` of no known type
is unknown and the other side still counts (`x or 0` can be a number); the falsy part of an unknown left side of `and`
is nil. A local after the last value of a call takes that result of the call's TS contract
(`local x, y, z = inst.Transform:GetWorldPosition()`), and a parenthesized call (`(f())`) gives one value.

## Why a type is what it is

With `explain`, the solver keeps the facts behind each parameter, local version and return: which function gave them,
how (a call, an assignment, a return, a field) and on which line. `pnpm types:explain` prints them:

```sh
DST_LUA_ROOT=… pnpm types:explain components/health.lua Health:DoDelta
DST_LUA_ROOT=… pnpm types:explain components/maprevealable.lua --conflicts
```

```
MapRevealable:RemoveRevealSource (components/maprevealable.lua:80:0)
  conflict, param source: a use requires EntityScript, it is given string | EntityScript
      value    string  ← call in MapRevealable:Refresh line 215
```

A conflict is in every table (`conflicts` of each function) and counted in the baseline stats. `uses`: the uses of a
slot require types that do not merge, so they narrow nothing. `value`: what the uses require is a number, string,
boolean, vector or entity, and a value the slot is given is another of those: the code passes something its uses cannot
take, or the usage rule guessed wrong. A parameter the function assigns is checked at each assignment, not on entry.

## Where event data comes from

A listener's data is what the code that pushes the event builds, and that depends on the entity it hears it on.
`EntityEventData` (packages/componets/src/entityEvents.ts) declares one shape per event, so `pnpm types:events` checks it
against the Lua:

```sh
DST_LUA_ROOT=… pnpm types:events --prefab pigman --prefab spider --prefab frog --event attacked
```

[events.mjs](events.mjs) reads every Lua file once. A push is on the code's `own` entity (`inst`, `self.inst`), on one
it `held` (a field of `inst` or `self`, a local set from one or from a Spawn call, an entity it listens to), on
`TheWorld`, or on an `other` entity it was handed (`target`, the entities FindEntities gives). A push reaches a prefab
when it is on any `other` entity, or on the own entity of the prefab file, of a component it adds, of its stategraph or
brain, or of a shared module (commonstates.lua, a behaviour). `prefabSetup` reads those from the prefab file:
`Prefab("<id>", …)`, `AddComponent`, every name `SetStateGraph` can get, `require "brains/…"`, and the CommonHandlers
the stategraph calls. A component that a helper adds (MakeMediumBurnableCharacter's burnable) is not followed.

The data is a table constructor, or a local table with the fields the function sets on it (one set under a condition
is sometimes absent). Each field value is typed by the type table; a nil literal is nil, and a value the code proves
(the branch tests it or the expression a local was set from, an earlier `if not x then return end`, or a statement that
always runs before it dereferences it) loses its nil, since the type table does not narrow fields such as
`self.target`. A listener reads the `data.<field>` it reads, and those of the file's functions it passes the data to,
and of the CommonHandlers function a stategraph passes it to.

The issues: `data-absent` the declaration requires data and a push reaching gives none; `required-absent` a required
field is left out or nil; `required-maybe-nil` the type table finds a value that may be nil, which still needs reading
the path (combat.lua's `damage` is nil only when the hit is blocked, and then "blocked" is pushed instead);
`undeclared-field` a field pushed that the declaration lacks; `read-not-pushed` a field a listener reads that no push
reaching gives, so it is nil from this event.

## Prefab save data

`pnpm save:schema` writes the schema of each prefab's own save data: the fields `inst.OnSave(inst, data)` writes beside
its components' records, which `OnPreLoad` and `OnLoad` read back. `pnpm save:schema --check` fails when a written file
differs from what it would write. It merges three kinds of evidence per prefab ID (`save-data.mjs`):

- `static`: the `data.<name>` writes of OnSave and the reads of OnLoad/OnPreLoad in every prefab file, with the type
  table's types of the written values. A write under a condition, of a value that may be nil, or a field only the
  loading code reads is optional. A callback the code ties to no single prefab counts for those prefabs of its file
  whose samples have a field it names.
- `runtime`: the tables OnSave returned in the profiles' recordings (`tools/profile/snapshots`).
- `save`: the records of the DST snapshots in `public/saves/Cluster_65`, read as literals and never run, without the
  keys of components and `add_component_if_missing`. A field some record of a prefab lacks is optional; strings keep up
  to five examples.

It writes three files from one schema:

| File | Use |
| --- | --- |
| `packages/prefab/src/generated/save-data.schema.json` | JSON Schema 2020-12, one `$defs` entry per prefab ID; each property names its sources (`x-dst-sources`) and the Lua line of its first write or read (`x-dst-lua`) |
| `packages/prefab/src/generated/saveData.ts` | a `<Prefab>SaveData` interface per prefab and `PrefabSaveData` mapping IDs to them; the scaffolds type the `data` of a callback of one prefab as `EntityPersistData & <Prefab>SaveData` (`tools/lua-extractor/save-data-types.mjs`) |
| `scripts/saveconvert/dst_save_data.py` | a TypedDict per prefab, `PREFAB_SAVE_DATA` and `COMPONENT_KEYS`; `scripts/saveconvert/dst-save-data.py` checks the snapshots' records with them |

The components' own records (`AgeSave` and the like) keep their hand-written TS declarations.

`pnpm save:coverage` generates the whole-file `--state-drafts` scaffold of every prefab file that sets `inst.OnSave`,
`inst.OnLoad` or `inst.OnPreLoad`, and counts each Lua statement of those callbacks as code (no TODO), draft (a TODO
with a `// JS draft:`) or hole. `--check` fails when a kind's code falls or its holes grow against
`tools/lua-types/save-coverage.json`, or more files fail to scaffold; after an intended change, `--write` records the
new counts.

`pnpm locals:coverage` does the same for the `local` statements in functions, over the whole-file scaffold of every
brain, component, prefab and stategraph. Its measure is the share of their names that the scaffold declares with a known
type; a name typed `unknown` or not declared is not covered. It is given in all, by folder and by what the right-hand
side is. `--check` fails when a folder has fewer typed or fewer declared names than
`tools/lua-types/local-coverage.json`, or more files fail to scaffold; `--write` records the new
counts, also after an improvement, so that it is kept. It takes about two minutes and 10 GB on four worker threads.

The `Lua tools` workflow (`.github/workflows/lua-tools.yml`) runs the three checks, each in a job of its own, on pushes
to `main` and `analysis` that touch the tools or the sources they read. Push a change of the tools to `analysis` first and
merge it into `main` once the workflow passed: a push to `main` also deploys the site.

### The scripts in CI

The workflow takes `scripts.zip` from the private GHCR package `ghcr.io/41eks/dst-lua-scripts`. The scripts are Klei's:
keep the package private, and never put them in this public repository, its releases or its workflow artifacts. The
package's settings must give this repository read access under "Manage Actions access". For newer scripts, log in with a
token that has `write:packages`, push them, set `SCRIPTS_SHA256` in the workflow and regenerate both outputs:

```sh
cd /data/copy/AssetArchive-Dev/data/DST/data/databundles
oras push "ghcr.io/41eks/dst-lua-scripts:$(sha256sum scripts.zip | cut -c1-12)" scripts.zip:application/zip
```

## Baselines

A change of the solver is measured against a baseline of the commit before it. `write` records the static table of every
function of components/, brains/, stategraphs/ and prefabs/ (each parameter, local and return, with its source), the
counts of known, unknown and nil-only slots and of conflicts, the 2912 scaffolds of the lua-extractor corpus, the time each part took, the
peak memory, and hashes of the Lua and TS inputs. `compare` prints both counts and each slot or scaffold return type that
changed, grouped by kind (`unknown → known`, `scaffold known → open`, `conflict added`, …), and exits non-zero when anything changed.

```sh
export DST_LUA_ROOT=/path/to/DST/scripts   # the directory with tuning.lua and prefabs/
pnpm types:baseline write ../baseline-main          # on the commit before the change, about 2 minutes
pnpm types:baseline write ../baseline-new           # with the change; --types or --scaffolds for one part
pnpm types:baseline write ../baseline-order --types --order 1   # the same types in another walk order
pnpm types:baseline compare ../baseline-main ../baseline-new --list 20
node --test tools/lua-types/*.test.mjs
```

Write baselines outside the repository: they are about 80 MB.
