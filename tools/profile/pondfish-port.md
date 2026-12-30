# Freshwater fish (`pondfish`) Lua recording and port checklist

`prefabs/pondfish.lua` registers `pondfish` (`pondfishfn`, 182) and `pondeel` (`pondeelfn`, 199), which share `commonfn` (73) and
every callback; only their data tables differ. `pondeel` is not applicable here. A pondfish is an inventory item without
`SetStateGraph`, `SetBrain`, a child entity or a vanilla skin, so `declarations`, `replay` and `skins` do not apply: the ordered
`steps` of the MasterSim scenarios are the replays.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab pondfish
pnpm extract:lua --prefab pondfish --unexecuted
pnpm extract:lua --prefab pondfish --check
# Any function of the table below.
pnpm extract:lua --prefab pondfish --scaffold flop --state-drafts
```

## Scenarios

`tests/integration/pondfish.test.ts` compares `packages/prefab/src/pondfish.ts` with these recordings.

Every clip is `idle`, once. `Play` is `PlayAnimation`, `Push` is `PushAnimation`; a delay is the `DoTaskInTime` of `flop`.

| Scenario (seed) | Input | Expected |
| --- | --- | --- |
| `client` (42) | Constructor | Bank and build `fish`; `Play idle`; shadow 1.5 × .75; six tags; `displayadjectivefn` |
| `master` (42) | Constructor, then the flop task four times | Components in Lua order; weight in 40.89–55.28; first delay in 1–3 s; then 2, 2, 1 and 1 × `Push idle`, each followed by a delay of 2 s per idle + 0–2 s |
| `second-seed`, `third-seed` (43, 44) | The same, two flops | Other weights, delays and numbers of idles |
| `drop-pickup` (45) | Pickup, pickup, drop, drop, flop, pickup | Cancel and clear; nothing; `Play idle`, delay in 0–3 s; cancel, `Play idle`, delay; `Push idle`, delay; cancel and clear |
| `no-pickup` (46) | `canbepickedup = false`; flop, drop, flop | A flop cancels and clears its task and plays nothing; the drop still plays `idle` and starts one |
| `loot` (47) | `on_loot_dropped` from a merm, without a dropper, without data | `weighable.prefab_override_owner = "merm"` once |
| `adjective` (48) | `displayadjectivefn` fresh, `stale`, `spoiled` | nil, `STRINGS.UI.HUD.STALE_WATER`, `SPOILED_WATER` |
| `haunt` (49) | Haunted in the air, then landed | `Launch` at speed 3, haunt value 1, returns true; `SetLanded(false, true)` only when landed |
| `perish` (50) | `perishable:Perish()` of the original component | `perished`, `SpawnPrefab("fishmeat_small")` at its position, `Remove` |
| `save-load` (51) | The original `weighable`: save, loot from a merm, save, load, save | `{weight}`; plus `prefab_override_owner`; `{48.12, KU_1, Wurt}`; weight percent .5024 |

The prefab has no `OnSave` or `OnLoad`: what a fish saves is its components' (`perishable`, `inventoryitem`, `weighable`).
`flop_task` is not saved, so a loaded fish starts from the constructor's delay.

## Functions

The name is the selector for `--prefab pondfish --scaffold`; signatures are in
`packages/prefab/src/generated/pondfish.schema.ts`. No scenario leaves a function or branch of the pondfish unexecuted.

| Function | Lua | Called by |
| --- | --- | --- |
| `CalcNewSize()` | 23 | `commonfn` (156) |
| `flop(inst)` | 28 | the tasks of `flop` (43), `ondropped` (51) and `commonfn` (161) |
| `ondropped(inst)` | 46 | `inventoryitem:SetOnDroppedFn` (130) |
| `ondroppedasloot(inst, data)` | 54 | `on_loot_dropped` (159) |
| `onpickup(inst)` | 60 | `inventoryitem:SetOnPutInInventoryFn` (131) |
| `displayadjectivefn(inst)` | 67 | `inst.displayadjectivefn` (106), read by `EntityScript:GetAdjective` |
| `commonfn(bank, build, char_anim_build, data)` | 73 | `pondfishfn` |
| `pondfishfn()` | 182 | `Prefab("pondfish", ...)` |
| `pondeelfn()` | 199 | Not applicable: `Prefab("pondeel", ...)` |

`commonfn`'s `if` conditions on `data.dynamic_shadow` and `data.weight_min` always hold: both fish give all of them.

## Clips

Bank `fish` of `anim/fish.zip` has `idle` (24 frames), `caught`, `cooked` and `dead` (1 frame each), each for every facing.
`clipsNotInBank` and `dynamicClips` are empty. `inst.build = "fish01"` is the build SGwilson's `catchfish` shows on the line;
`anim/fish01.zip` holds no animation.
