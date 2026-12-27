# Umbralla (`voidcloth_umbrella`) Lua recording and port checklist

`prefabs/voidcloth_umbrella.lua` registers `voidcloth_umbrella` (`UmbrellaFn`, 335) and the `voidcloth_umbrella_fx` it
spawns when equipped (`FollowSymbolFxFn`, 493). The whole file is in scope and one snapshot records both. Neither calls
`SetStateGraph` nor `SetBrain`, so declarations, stategraph and brain scaffolds and `--replay` do not apply:
`--declarations` and `--replay` report that nothing is recorded. The ordered `steps` of the scenarios are the replays.
Nothing in the prefab is random; `raindome.lua` draws only its first search delay.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab voidcloth_umbrella
pnpm extract:lua --prefab voidcloth_umbrella --unexecuted
pnpm extract:lua --prefab voidcloth_umbrella --check
# Any function of the table below, by name.
pnpm extract:lua --prefab voidcloth_umbrella --scaffold turnon --state-drafts
# Components to port first.
pnpm extract:lua --scaffold components/raindome.lua --state-drafts
pnpm extract:lua --scaffold components/rainimmunity.lua --state-drafts
pnpm extract:lua --scaffold components/highlightchild.lua --state-drafts
pnpm extract:lua --scaffold components/colouraddersync.lua --state-drafts
```

## Functions

Signatures and values are in `packages/prefab/src/generated/voidcloth_umbrella.schema.ts`.

| Function | Lua | Registered as |
| --- | --- | --- |
| `OnIsAcidRaining` | 11 | `inst.OnIsAcidRaining`; `WatchWorldState("isacidraining")` while equipped |
| `OnEquip` / `OnUnequip` / `OnEquipToModel` | 19 / 43 / 63 | `equippable`, through `SetupEquippable` (71) |
| `OnIsBrokenDirty`, `SetIsBroken` | 83, 98 | `isbrokendirty` on a client; called by the constructor, `OnPerish` and `OnRepaired` |
| `OnPerish` | 108 | `fueled:SetDepletedFn` (422, replacing the one `MakeForgeRepairable` set); called by `OnLoad` |
| `OnRepaired` | 144 | `forgerepairable:SetOnRepaired` |
| `WaveFxOnUpdate`, `CreateWaveFX`, `CreateDomeFX` | 155, 169, 196 | `updatelooper` of the two local FX |
| `CLIENT_TriggerFX`, `SERVER_TriggerFX` | 221, 229 | `voidcloth_umbrella.triggerfx` on a client; called by `turnon` |
| `SetShadow` | 236 | `DoTaskInTime`, 7 frames after `turnon`, 9 after `turnoff` |
| `turnon`, `turnoff` | 240, 273 | `machine.turnonfn`, `machine.turnofffn` |
| `topocket` | 312 | `onputininventory`, `floater_startfloating` |
| `OnExitLimbo` | 322 | `exitlimbo` |
| `OnLoad` | 329 | `inst.OnLoad` |
| `CreateFxFollowFrame`, `FxOnRemoveEntity`, `FxColourChanged`, `FxOnEntityReplicated`, `FxAttachToOwner` | 437-491 | the FX prefab |

## Scenarios

`config` in `voidcloth-umbrella-config.mjs` checks the expected results, so generation and `--check` fail when one
changes. `raindome`, `rainimmunity`, `fueled`, `equippable`, `machine`, `forgerepairable` and `updatelooper` run from
their source; the other components are recorded stand-ins. The wearer is a player whose `inventory:Unequip` runs
`equippable:Unequip`, as `inventory.lua` does. Whether the umbrella `IsHeld` or `IsAsleep` is a scenario input.

| Scenario | Input | Expected |
| --- | --- | --- |
| `client` | Constructor, `triggerfx`, `isbrokendirty` twice | Same nine tags; the two local FX; broken, then repaired float settings (no bank swap call) |
| `master` | Equip, unequip | `swap_object` from `swap_umbrella`, `ARM_carry` / `ARM_normal`, shadow 2.2 x 1.4 then 1.3 x .6; dapperness -.0556; the FX (frames 0-2) and its local twin (5-8) loop `swap_loop1` and go on unequip; no skins |
| `master-dedicated` | The same, then switched on | No local twin; the `triggerfx` push without the local FX |
| `master-re-equip` | Equipped twice | The first `_fx` is removed before the second |
| `master-acid-rain` | Worn at half fuel; acid rain starts, stops, starts; taken off and switched on | 3599, +2 in two periods of acid rain, 3600; the modifier goes on unequip (3598.5 after a dome period) |
| `master-equip-to-model` | Wearer tagged `equipmentmodel` | Consumption and the acid rain watcher stop |
| `master-perish-worn` | One fuel left, one period, repaired | `broken`; `Unequip`, `OnUnequip`, `GiveItem`; no `equippable`; `umbrellaranout {prefab, equipslot: hands}`; saves 0. Repaired: `idle`, equippable again |
| `master-perish-unequipped` | Emptied on the ground, switched on, repaired | `broken`, tag `broken`, name `BROKEN_FORGEDITEM`; `turnon` does nothing; repair takes them back |
| `master-load-empty` / `master-load` | `OnLoad` at 0 / full | Breaks as above / nothing |
| `master-dome` | On, 7 frame task, one period, an entity under it twice, `exitlimbo`, off, `exitlimbo` | See "Dome" below; saves `{fuel: 7198.5}`, `{ison: true}` |
| `master-dome-off` | On, an entity comes and leaves, off, on | `rainimmunity` added once and removed when it leaves; the pending shadow task is cancelled |
| `master-dome-perish` | On with 1.5 fuel, one period | `turnoff` with `broken` and the close sound, then `OnPerish` |
| `master-dome-load` | `machine:OnLoad {ison: true}` while populating | `barrier_loop` looping and the shadow at once; no pre, no local FX |
| `master-dome-asleep` | On and off asleep | As above; off plays `idle` without the close sound |
| `master-pocket` | On, then `onputininventory`, held | Off: `idle`, no close sound |
| `master-pocket-broken` | Broken but showing `idle`, `floater_startfloating` | `broken` |
| `master-floating` / `-broken` | `floater.lua` lands on water | `swap_umbrella_float`, frame 47, `large` ripples / `swap_umbrella_broken_float`, frame 15, `med` |
| `fx-client` | `OnEntityReplicated` without, then with a parent; a colour change | Nothing, then the twin; the twin takes the add colour |

## Dome

- On: `canbepickedup` false, fuel rate 1.5, `raindome` radius 16 (DST units), `sanityaura` -.4167 within 16;
  `barrier_pre` then `barrier_loop` looping; the shadow off for 7 frames; `barrier_lp` as `loop`.
- Local FX, .5 s each, `k = (1 - t / .5)^2`: alpha `k`, scale `2 - 1.7 k`, times .75 for `barrier_rim`, which lies on the
  ground (`LAYER_BACKGROUND`, sort order 3); `barrier_dome` has final offset 7 and plays `barrier_activate`. At 30 Hz
  they draw `t = 0` and 15 steps, and remove themselves on the 16th.
- Off: all of it undone; `barrier_pst` then `idle`; the shadow stays 9 frames; `barrier_close`.
- `raindome` searches `inspectable` entities out of limbo every second (3 s while it and all of them are asleep).

## Clips

Bank `umbrella_voidcloth` has 8 clips, each in all eight facings: `idle`, `broken`, `barrier_rim`, `barrier_dome` (3
frames), `barrier_pre`, `barrier_pst` (16), `swap_loop1`, `barrier_loop` (31). Lua plays all of them. `clipsNotInBank`
and `dynamicClips` are empty. `public/dst/data/anim/umbrella_voidcloth.zip` was copied for this and compared byte for
byte with its source; no import script lists it until the item is in a catalog.

## Not executed

- `OnEquip` 21-23 and `OnUnequip` 45-46: the skinned swap and its events. Not applicable: `skinprefabs.lua` has no
  skin of this prefab.
- `MakeForgeRepairable`'s `_onbroken` (`standardcomponents.lua` 1852) is replaced by `OnPerish` before it can run, and
  `MakeHauntableLaunch`'s callback (1056) is shared: only its registration and tuning are recorded.
- Not recorded by the stand-ins: `equippable.is_magic_dapperness` (74) and `fueled.fueltype` are read from the source
  and from `fueled.lua`'s own fields.

## Keep when porting

- `OnPerish` returns early when worn, so an umbrella that breaks in hand has neither the `broken` tag nor the
  `BROKEN_FORGEDITEM` name until it is loaded again.
- `machine:TurnOn` sets `ison` even when `turnon` refuses an empty umbrella; `Machine:CanInteract` (`fueldepleted`)
  is what stops the action.
- A lit umbrella saves `ison`; `machine:OnLoad` runs before `inst.OnLoad`.

## Port: missing pieces

- Components without a TS version: `raindome` (with `GetRainDomesAtXZ` and `IsUnderRainDomeAtXZ`), `rainimmunity`,
  `highlightchild`, `colouraddersync`.
- `fueled.ts`: `rate_modifiers` (`util/sourcemodifierlist.lua`), the `MAGIC` fuel type and the call to
  `forgerepairable:SetRepairable`. `equippable.ts`: `SetOnEquipToModel`; no TS equippable equips to a model.
- Readers of `rainimmunity`: `moisture.ts` marks it as not ported; `crop.ts`, `inventoryitem.ts`, `acidinfusible.ts` and
  `torch.ts` already look for it.
- `rain.ts`: the rain under a dome (`weather.lua` 978-982, `meta2/voidcloth_umbrella/barrier_amb`).
- World state `isacidraining` is always false: no TS cave weather publishes it.
- `sound.ts`: `barrier_activate`, `barrier_lp` and `barrier_close` (`meta2.fev`; streams 25-26, 27 and 23-24).
- No `definitions.json` row, item registration, `c_give` / `c_spawn` or recipe result yet: adding the row before
  the prefab exists would register a half-working item.
