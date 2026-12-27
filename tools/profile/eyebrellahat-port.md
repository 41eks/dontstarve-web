# Eyebrella Lua recording and port checklist

`prefabs/hats.lua` 7539 registers `eyebrellahat` with `MakeHat("eyebrella")`, whose `fn` is `fns.eyebrella` (1336). It
calls neither `SetStateGraph` nor `SetBrain`, and constructs no child entity, so declarations, stategraph and brain
scaffolds and `--replay` do not apply: `--declarations` and `--replay` report that nothing is recorded. The ordered
`steps` of the MasterSim scenarios are the replays. Nothing in its constructor is random.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab eyebrellahat
pnpm extract:lua --prefab eyebrellahat --unexecuted
pnpm extract:lua --prefab eyebrellahat --check
# A `local function` of the table below, by name; a `fns.` function, by its line.
pnpm extract:lua --prefab eyebrellahat --scaffold eyebrella_perish --state-drafts
pnpm extract:lua --prefab eyebrellahat --scaffold 'prefabs/hats.lua#@1336' --state-drafts
pnpm extract:lua --scaffold components/insulator.lua --state-drafts
```

## Functions

| Function | Lua | Scaffold selector |
| --- | --- | --- |
| `_base_onequip(inst, owner, symbol_override, swap_hat_override)` | 30 | name |
| `_onunequip(inst, owner)` | 76 | name |
| `fns.opentop_onequip(inst, owner)` | 115 | `prefabs/hats.lua#@115` |
| `fns.simple_onequiptomodel(inst, owner, from_ground)` | 172 | `prefabs/hats.lua#@172` |
| `simple(custom_init)` | 187 | name |
| `eyebrella_onequip(inst, owner)` | 1291 | name |
| `eyebrella_onunequip(inst, owner)` | 1299 | name |
| `eyebrella_perish(inst)` | 1307 | name |
| `eyebrella_custom_init(inst)` | 1328 | name |
| `fns.eyebrella()` | 1336 | `prefabs/hats.lua#@1336` |

The signatures of the `eyebrella_` functions and the values are in
`packages/prefab/src/generated/eyebrellahat.schema.ts`.

## Scenarios

`config` in `eyebrellahat-config.mjs` checks each expected result, so generation and `--check` fail when one changes.
`fueled.lua` runs from its source; the other components are recorded stand-ins. `IsEquipped` is a scenario input.

| Scenario | Input | Expected |
| --- | --- | --- |
| `client` | Constructor | `anim` of bank `eyebrellahat`, once; tags `hat`, `open_top_hat`, `umbrella`, `waterproofer`; floater `med`, .95 |
| `master` | Equip, unequip on a wearer that is no player | Open-top layers, a 1 s fuel period, cancelled on unequip; no shadow, no head layers on unequip; six skins |
| `master-player` | The same on a player | As above, then shadow 2.2 x 1.4 on equip; head layers and shadow 1.3 x .6 on unequip |
| `master-skinned` | The same with `eyebrellahat_crystal` | `equipskinneditem`, `OverrideItemSkinSymbol`, `unequipskinneditem` |
| `master-perish` | Worn by a player: save full, save at 1, load 2, two fuel periods | Saves nothing, `{fuel: 1}`, `{fuel: 2}`; then shadow 1.3 x .6, `Remove`, `umbrellaranout {prefab, equipslot}` on the wearer |
| `master-perish-no-shadow` | Emptied on a wearer without a shadow | `Remove`, `umbrellaranout` |
| `master-perish-no-owner` | Equipped, `inventoryitem.owner` nil | `Remove` only |
| `master-perish-unequipped` | Emptied while not equipped | `Remove` only |
| `master-equip-to-model` | Consuming, then `SetOnEquipToModel`'s callback | The fuel task is cancelled |
| `master-floating` | `floater.lua` lands on water | `float_fx_front` / `float_fx_back` `med` loops, no bank swap |

In the perish scenarios with a wearer, the recorder's own unequip follows the removal; it is not part of `eyebrella_perish`.

## Clips

The bank has one clip, `anim`, 1 frame in all eight facings. The hat's only play is `simple` 198. `clipsNotInBank` and
`dynamicClips` are empty; plays in the file's other hats are left out of the scan.

## Not executed

- `_base_onequip` 43-44 (`skin_equip_sound`): not applicable, no eyebrella skin sets it (`prefabskin.lua` 1462).
- `fns.simple_onequip` 106 and `fns.simple_onunequip` 111: registered by `simple`, then replaced by `fns.eyebrella`
  before anything can call them. Not applicable, as is the `_onequip` (49) only they reach.
- `fns.fullhelm_onequip` 129 and `fns.fullhelm_onunequip` 159: only stored in `inst._skinfns`; no eyebrella skin uses them.
- `MakeHauntableLaunch`'s callback (`standardcomponents.lua` 1056) is shared and only its registration and tuning are recorded.
- Every other function `--unexecuted` lists belongs to the file's other hats: not applicable.

## Missing in TypeScript

- `components/insulator.lua`: no component in `packages/componets/src`. Port it before `fns.eyebrella` 1357-1359.
- `DynamicShadow`: no TS implementation; `eyebrella_onequip`, `eyebrella_onunequip` and `eyebrella_perish` resize it.
- `umbrellaranout`: `player_common.ts` keeps `OnUmbrellaRanOut`'s registration (Lua 667) as not ported.
- `weather.ts` keeps the `EquipHasTag("umbrella")` branch as not ported.
- `packages/prefab/src/hats.ts` already draws the hat open-top with its skins. The fuel, waterproofer, `insulated` and
  tags of `fns.eyebrella` are not declared there.
