# Horticulture book Lua recording and port checklist

`prefabs/books.lua` `MakeBook` registers `book_horticulture`, `book_horticulture_spell_fn` the `book_horticulture_spell` a
read leaves in the world, and `MakeFX` `fx_plants_small_under_book`. One profile covers the three. None calls
`SetStateGraph` or `SetBrain` and the book has no vanilla skins, so declarations, brain scaffolds, `--replay` and `skins`
do not apply: the ordered `steps` of the MasterSim scenarios are the replays. The other books of the file, with
`book_horticulture_upgraded`, are out of scope.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab book_horticulture
pnpm extract:lua --prefab book_horticulture --unexecuted
pnpm extract:lua --prefab book_horticulture --check
# Any function of the table below.
pnpm extract:lua --prefab book_horticulture --scaffold trygrowth --state-drafts
pnpm extract:lua --scaffold 'components/pickable.lua#Pickable:ConsumeCycles' --state-drafts
```

## Scenarios

`tests/integration/book_horticulture.test.ts` compares the TypeScript book and spell with these recordings.

| Scenario | Input | Expected |
| --- | --- | --- |
| `client`, `master`, `second-seed` | Constructor | bank and build `books`, clip `book_horticulture`; 5 uses, sanity -33 |
| `read-nothing` | Read with no plant in 30 units | `false, "NOHORTICULTURE"`; no use spent |
| `read-branches` | Read among 9 plants it leaves alone and 8 it grows, one per branch of `trygrowth` | One grown at once, one after each 0.1 to 0.4 s; one use spent |
| `read-limit` | Read among 12 plants | `_count` 10 down to 1, ten `DoMagicGrowth`, `Remove` |
| `spell-client` | Constructor on a client | Removed a tick later |
| `spell-load` | Post pass with one live target, one gone, `count` 3, `maximize` true | One target, count 3, no maximize |
| `spell-load-empty` | Post pass with no data | `Remove` by its first task |
| `fx` | Constructor | bank and build `fx_books`, clip `plants_small` once, removed at `animover` |

Lua 143 reads `inst.maximize` where the save has `data.maximize`: a loaded spell is never a maximized one.

## Functions

The name is the selector for `--prefab book_horticulture --scaffold`; signatures are in
`packages/prefab/src/generated/book_horticulture.schema.ts`. All are ported in
`packages/prefab/src/book_horticulture_spell.ts`.

| Function | Lua |
| --- | --- |
| `trygrowth(inst, maximize)` | 49 |
| `GrowNext(spell)` | 115 |
| `book_horticulture_spell_OnSave(inst, data)` | 130 |
| `book_horticulture_spell_OnLoadPostPass(inst, newents, data)` | 141 |
| `book_horticulture_spell_fn()` | 156 |
| `do_book_horticulture_spell(x, z, max_targets, maximize)` | 179 |

## Not executed

| Lua | Why |
| --- | --- |
| 33-47 `MaximizePlant`, 62-64 | `book_horticulture_upgraded` only |
| 57-60, `leif` in `trygrowth` | Reached by `book_silviculture` only: this book's search excludes `leif` |
| 483-489 `perusefn` | Only a reader that peruses calls it; the project's `Book` does not port `OnPeruse` |
| The other `fn` / `perusefn` | Other books |

The recorder runs no real plant: the declared components answer as each branch needs. `harvestable` (100-110) is recorded
and has no TypeScript owner.

## Clips

`clipsNotInBank` is empty. `dynamicClips` are `MakeBook`'s `def.name` (1003) and `MakeFX`'s `anim` (1077), which resolve to
`book_horticulture` in `books` and `plants_small` in `fx_books`.
