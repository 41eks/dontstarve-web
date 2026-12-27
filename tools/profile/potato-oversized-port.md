# Giant potato Lua recording and port checklist

`prefabs/veggies.lua` `MakeVeggie("potato", true)` registers `potato_oversized` (`fn_oversized`), what an unstressed
`farm_plant_potato` drops, and `potato_oversized_rotten` (`fn_oversized_rotten`), what it rots into on the ground. One profile
covers both. Neither calls `SetStateGraph` or `SetBrain` and there are no vanilla skins, so declarations, brain scaffolds,
`--replay` and `skins` do not apply: the ordered `steps` of the MasterSim scenarios are the replays.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab potato_oversized
pnpm extract:lua --prefab potato_oversized --unexecuted
pnpm extract:lua --prefab potato_oversized --check
pnpm extract:lua --scaffold prefabs/veggies.lua --state-drafts
pnpm extract:lua --scaffold components/weighable.lua --state-drafts
# Any function of the table below.
pnpm extract:lua --prefab potato_oversized --scaffold oversized_onperish --state-drafts
```

## Scenarios

`tests/integration/veggies_oversized.test.ts` compares the TypeScript prefabs with these recordings.

| Scenario | Input | Expected |
| --- | --- | --- |
| `client`, `rotten-client` | Constructor | `idle_oversized` / `idle_rot_oversized`, once; tags; heavy obstacle of radius .1 |
| `master`, `rotten-master` | Constructor on day 12 | Components in Lua order; `harvested_on_day` 12; weight 449.73; loot |
| `second-seed` | Constructor, seed 43 | Weight 532.56, other propagator values |
| `carried`, `rotten-carried` | Equip, unequip | The carrier's `swap_body` from `farm_plant_potato` `swap_body` / `swap_body_rotten`, then cleared |
| `perish-ground` | Perish with no holder | `potato_oversized_rotten` at its position, `Remove` |
| `perish-carried` | Perish held by a player | `SetLoot` of one `spoiled_food` per loot entry, `DropLoot`, `Remove` |
| `hammered`, `rotten-hammered` | Last HAMMER work | `DropLoot`, `Remove` |
| `burnt`, `rotten-burnt` | Burnt out | `DropLoot`, `Remove` |
| `save-load` | Save; preload `from_plant=false`, day 7; preload day 9 alone | `{false, 12}`, `{false, 7}`, `{true, 9}` |

A scenario query may answer `tagged:<tag>,...`: an entity with those tags, here `GetGrandOwner`'s holder.

## Functions

The name is the selector for `--prefab potato_oversized --scaffold`; signatures are in
`packages/prefab/src/generated/potato_oversized.schema.ts`. All are ported in `packages/prefab/src/veggies_oversized.ts`.

| Function | Lua |
| --- | --- |
| `oversized_calcweightcoefficient(name)` | 204 |
| `oversized_onequip(inst, owner)` | 212 |
| `oversized_onunequip(inst, owner)` | 217 |
| `oversized_onfinishwork(inst, chopper)` | 221 |
| `oversized_onburnt(inst)` | 226 |
| `oversized_makeloots(inst, name)` | 231 |
| `oversized_onperish(inst)` | 237 |
| `Oversized_OnSave(inst, data)` | 274 |
| `Oversized_OnPreLoad(inst, data)` | 279 |

## Clips

The giant potato's own clips are all in the bank. The `clipsNotInBank` entries (`idle`, `cooked`, `spin_*`) and the
`dynamicClips` belong to the file's other constructors, which draw other banks.

## Not executed, and missing interfaces

- `oversized_onperish` 254-256 and 261-263: not ported. No `mightygym` exists to take the rotten weight in its slot.
- `fn_oversized` 853-857: not ported; `pumpkincarvable` is the giant pumpkin's.
- `dowaxfn` and the wax functions (286-330), `waxable` (897-898) and `fn_oversized_waxed` (928-1006): not ported. There is no
  beeswax to wax with.
- `loot_oversized_rot`'s two `fruitfly`: listed in the loot, but the prefab is not ported and nothing is spawned.
- `weighable.lua` `CopyWeighable`, `SetPlayerAsOwner` and `GetDebugString`: not ported; their callers are fish and trophy scales.
- The other functions `--unexecuted` lists belong to the file's seeds, raw, cooked, dried and spinning carrot prefabs: not
  applicable.
- The other thirteen veggies' giant forms use the same constructor and are not ported.
