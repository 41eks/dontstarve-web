# Farm plants Lua recording and port checklist

`prefabs/farm_plants.lua` returns one Prefab per `prefabs/farm_plant_defs.lua` `PLANT_DEFS` entry: `farm_plant_randomseed`
and the fourteen veggies, all from `MakePlant(plant_def)`. One profile, snapshot and schema (`farm_plants`) covers them: every
prefab has a client and a MasterSim construction, and the behaviour scenarios below run on `farm_plant_carrot` and the seed.
There are no vanilla skins.

The constructor calls neither `SetStateGraph` nor `SetBrain`, so declarations, brain scaffolds and `--replay` do not apply.
The behaviour is the growth stages and the component callbacks: the ordered `steps` of the MasterSim scenarios are its
replays. `growable` and `farmplantstress` run their original Lua.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab farm_plants
pnpm extract:lua --prefab farm_plants --unexecuted
pnpm extract:lua --prefab farm_plants --check
pnpm extract:lua --scaffold prefabs/farm_plants.lua --state-drafts
pnpm extract:lua --scaffold components/farmplantstress.lua --state-drafts
# Any function of the table below.
pnpm extract:lua --prefab farm_plants --scaffold MakeStressCheckpoint --state-drafts
```

## Scenarios

The effects are those after the constructor, in order; `checkpoint` is `MakeStressCheckpoint`'s nutrient cycle. Every
operation with its arguments is in [the snapshot](snapshots/farm_plants.json). `tests/integration/farm_plants.test.ts` runs
the same steps through the TypeScript plants, once with the least and once with the greatest `math.random`, and the recorded
numbers must lie between the two. The `<prefab>-client` recordings are only the source of the schema.

| Scenario | Steps | Effects after the constructor |
| --- | --- | --- |
| `second-seed` | Constructor alone | — |
| `callbacks` | returns ["inspectable","getstatus"]; field ["farmplanttendable","ontendtofn","self","doer"]; task; run ["burnable","SetOnIgniteFn","self","self","doer"]; task; run ["burnable","SetOnExtinguishFn","self"]; event ["on_planted",{}]; returns ["farmsoildrinker","getdrinkratefn"]; field ["farmsoildrinker","onsoilmoisturestatechangefn","self",true,false]; run ["plantresearchable","SetResearchFn","self"]; save | returns SEED, task 0.777s, returns true, spawn farm_plant_happy, task 0.9143s, task 236s, checkpoint, Play grow_sprout, Push crop_sprout loop, task 611.5s, returns -0.0075, returns carrot, returns {"scale": 0.9743882195661728} |
| `burning` | run ["burnable","SetOnIgniteFn","self","self"]; returns ["inspectable","getstatus"] | returns BURNING |
| `grow-oversized` | call ["OnLoadPostPass"]; field ["farmplanttendable","ontendtofn","self","doer"]; component ["growable","DoGrowth"]; returns ["inspectable","getstatus"]; field ["farmplanttendable","ontendtofn","self","doer"]; component ["growable","DoGrowth"]; returns ["inspectable","getstatus"]; field ["farmplanttendable","ontendtofn","self","doer"]; component ["growable","DoGrowth"]; returns ["inspectable","getstatus"]; field ["farmplanttendable","ontendtofn","self","doer"]; component ["growable","DoGrowth"]; returns ["inspectable","getstatus"]; field ["lootdropper","lootsetupfn","lootdropper"]; save; component ["growable","DoGrowth"]; returns ["inspectable","getstatus"]; field ["lootdropper","lootsetupfn","lootdropper"]; save | task 0.661s, returns true, checkpoint, Play grow_sprout, Push crop_sprout loop, task 498.7s, returns GROWING, task 0.5759s, returns true, checkpoint, Play grow_small, Push crop_small loop, task 308.6s, returns GROWING, task 0.879s, returns true, checkpoint, Play grow_med, Push crop_med loop, task 196.8s, returns GROWING, task 0.6956s, returns true, checkpoint, event ms_fruitflyspawneractive, Play grow_oversized, Push crop_oversized loop, sound grow_oversized, task 2880s, returns FULL_OVERSIZED, loot carrot_oversized, returns {"is_oversized": true, "scale": 0.9916586707627292}, checkpoint, event ms_oncroprotted, Play grow_rot_oversized, Push crop_rot_oversized loop, returns ROTTEN_OVERSIZED, loot spoiled_food+spoiled_food+spoiled_food+carrot_seeds+fruitfly+fruitfly, returns {"is_oversized": true, "scale": 0.9652819312785506} |
| `grow-low-stress` | component ["growable","DoGrowth"]; component ["growable","DoGrowth"]; component ["growable","DoGrowth"]; component ["growable","DoGrowth"]; returns ["inspectable","getstatus"]; field ["lootdropper","lootsetupfn","lootdropper"]; component ["growable","DoGrowth"]; returns ["inspectable","getstatus"]; field ["lootdropper","lootsetupfn","lootdropper"]; component ["growable","DoGrowth"]; returns ["inspectable","getstatus"]; save | checkpoint, Play grow_sprout, Push crop_sprout loop, task 557.3s, checkpoint, Play grow_small, Push crop_small loop, task 331.5s, checkpoint, Play grow_med, Push crop_med loop, task 227.9s, checkpoint, event ms_fruitflyspawneractive, Play grow_full, Push crop_full loop, sound grow_full, task 1920s, returns FULL, loot carrot+carrot_seeds+carrot_seeds, checkpoint, event ms_oncroprotted, Play grow_rot, Push crop_rot loop, sound rot, task 2372s, returns ROTTEN, loot spoiled_food, checkpoint, Play rot_to_sprout, Push crop_sprout loop, task 568.2s, returns GROWING, returns {"is_oversized": false, "no_oversized": true, "scale": 0.9664840814258968} |
| `grow-moderate-stress` | [summer] component ["growable","DoGrowth"]; component ["growable","DoGrowth"]; component ["growable","DoGrowth"]; component ["growable","DoGrowth"]; field ["lootdropper","lootsetupfn","lootdropper"] | checkpoint, Play grow_sprout, Push crop_sprout loop, task 1206s, checkpoint, Play grow_small, Push crop_small loop, task 747s, checkpoint, Play grow_med, Push crop_med loop, task 522.6s, checkpoint, event ms_fruitflyspawneractive, Play grow_full, Push crop_full loop, sound grow_full, task 1920s, loot carrot+carrot_seeds |
| `grow-high-stress` | [summer] component ["growable","DoGrowth"]; component ["growable","DoGrowth"]; component ["growable","DoGrowth"]; component ["growable","DoGrowth"]; field ["lootdropper","lootsetupfn","lootdropper"] | checkpoint, Play grow_sprout, Push crop_sprout loop, task 1628s, checkpoint, Play grow_small, Push crop_small loop, task 1004s, checkpoint, Play grow_med, Push crop_med loop, task 640s, checkpoint, event ms_fruitflyspawneractive, Play grow_full, Push crop_full loop, sound grow_full, task 1920s, loot carrot |
| `pick-full` | [FARMING_SOIL] component ["growable","SetStage",5]; field ["pickable","onpickedfn","self","doer"] | event ms_fruitflyspawneractive, Play grow_full, Push crop_full loop, sound grow_full, spawn farm_soil, event breaksoil, event defend_farm_plant |
| `pick-rotten` | component ["growable","SetStage",6]; field ["pickable","onpickedfn","self","doer"] (random 0.01) | Play grow_rot, Push crop_rot loop, sound rot, spawn fruitfly |
| `dig` | work ["SetOnFinishCallback"] worker "doer" | DropLoot, event defend_farm_plant, spawn dirt_puff, Remove |
| `burnt` | run ["burnable","SetOnBurntFn","self"] | spawn ash, DropLoot, Remove |
| `night` | task; watch ["isnight",true]; periodic; periodic; periodic; component ["growable","SetStage",5]; periodic; watch ["isnight",false]; periodic | task 224s, every 5s, task 224s, event ms_fruitflyspawneractive, Play grow_full, Push crop_full loop, sound grow_full, task 224s |
| `magic` | field ["growable","domagicgrowthfn","self"]; task; field ["growable","domagicgrowthfn","self"]; task; task; save | task 225s, water -1.69, checkpoint, Play grow_sprout, Push crop_sprout loop, task 606.2s, +magicgrowth, task 3.401s, returns true, water -4.55, checkpoint, Play grow_small, Push crop_small loop, task 355.4s, +magicgrowth, task 3.602s, water -2.67, checkpoint, Play grow_med, Push crop_med loop, task 235.3s, +magicgrowth, task 3.442s, returns true, water -1.76, checkpoint, event ms_fruitflyspawneractive, Play grow_full, Push crop_full loop, sound grow_full, task 1920s, -magicgrowth, checkpoint, event ms_oncroprotted, Play grow_rot, Push crop_rot loop, sound rot, task 2360s, returns {"is_oversized": false, "no_oversized": true, "scale": 0.9714814385253521} |
| `magic-delayed` | set ["inst","magic_growth_delay",2]; set ["inst","magic_tending",true]; field ["growable","domagicgrowthfn","self"]; save; task; component ["growable","StopGrowing"]; field ["growable","domagicgrowthfn","self"] | +magicgrowth, task 2s, returns true, returns {"magic_tending": true, "magicgrowthtime": 2}, task 197s, water -1.48, checkpoint, Play grow_sprout, Push crop_sprout loop, task 601.2s, +magicgrowth, task 3.77s, -magicgrowth, returns false |
| `load` | call ["OnPreLoad",{"is_oversized":true,"no_oversized":true,"scale":0.9,"long_life":true}]; component ["growable","SetStage",5]; call ["OnLoad",{"magicgrowthtime":2,"magic_tending":true}]; call ["OnLoad",{"magicgrowthtime":3}]; call ["OnLoadPostPass"]; save; call ["_activatefn"] | event ms_fruitflyspawneractive, Play grow_oversized, Push crop_oversized loop, sound grow_oversized, task 2s, +magicgrowth, task 3s, +magicgrowth, returns {"is_oversized": true, "long_life": true, "magicgrowthtime": 3, "no_oversized": true, "scale": 0.9}, event ms_fruitflyspawneractive |
| `populating` | populating; component ["growable","SetStage",2] | Play crop_sprout loop |
| `seed-grow` | [randomseed] returns ["inspectable","getstatus"]; field ["farmplanttendable","ontendtofn","self","doer"]; component ["growable","DoGrowth"] (random 0.5) | returns SEED, task 0.7966s, returns true, Play grow_seed, Push crop_seed loop, task 210s, spawn farm_plant_onion, CopyFrom, checkpoint, Play grow_sprout, Push crop_sprout loop, task 502.5s, Remove |
| `seed-winter` | [randomseed, winter] component ["growable","DoGrowth"] (random 0.21) | Play grow_seed, Push crop_seed loop, task 192.6s, spawn farm_plant_carrot, CopyFrom, checkpoint, Play grow_sprout, Push crop_sprout loop, task 534.5s, Remove |
| `seed-weed` | [randomseed] component ["growable","DoGrowth"] (random 0.1) | spawn weed_forgetmelots, Remove |
| `seed-identified` | [randomseed] call ["BeIdentified","doer"] (random 0.5); save; call ["OnLoad",{"identified_plant_type":"farm_plant_tomato"}]; save; component ["growable","DoGrowth"] | event idplantseed, returns {"identified_plant_type": "farm_plant_onion"}, returns {"identified_plant_type": "farm_plant_tomato"}, Play grow_seed, Push crop_seed loop, task 199.6s, spawn farm_plant_tomato, CopyFrom, checkpoint, Play grow_sprout, Push crop_sprout loop, task 554.3s, Remove |
| `seed-populating` | [randomseed] populating; component ["growable","SetStage",1] | Play sow_idle loop |
| `seed-magic` | [randomseed] call ["OnLoad",{"identified_plant_type":"farm_plant_onion"}]; set ["inst","magic_tending",true]; field ["growable","domagicgrowthfn","self"] | task 222s, water -1.67, Play grow_seed, Push crop_seed loop, task 219.3s, spawn farm_plant_onion, CopyFrom, checkpoint, Play grow_sprout, Push crop_sprout loop, task 545.9s, Remove, +magicgrowth, task 3.179s, returns true |
| `plantkin` | event ["on_planted",{"doer":"doer"}]; component ["growable","SetStage",5]; component ["growable","StartGrowing"]; event ["loot_prefab_spawned",{"loot":{}}]; field ["pickable","onpickedfn","self","doer"] | event ms_fruitflyspawneractive, Play grow_full, Push crop_full loop, sound grow_full, task 2880s |

## Functions

The name is the selector for `--prefab farm_plants --scaffold`; signatures are in
`packages/prefab/src/generated/farm_plants.schema.ts`.

| Function | Lua | In TypeScript |
| --- | --- | --- |
| `PlaySound(inst, sound)` | 10 | `farm_plants.ts` |
| `call_for_reinforcements(inst, target)` | 17 | `farm_plants.ts` |
| `IsTooDarkToGrow(inst)` | 31 | `farm_plants.ts` |
| `UpdateGrowing(inst)` | 45 | `farm_plants.ts` |
| `OnIsDark(inst)` | 53 | `farm_plants.ts` |
| `dig_up(inst, worker)` | 67 | `farm_plants.ts` |
| `onburnt(inst)` | 84 | `farm_plants.ts` |
| `onignite(inst, source, doer)` | 93 | `farm_plants.ts` |
| `onextinguish(inst)` | 104 | `farm_plants.ts` |
| `on_happiness_changed(inst, stressed, doer)` | 108 | `farm_plants.ts` |
| `ontendto(inst, doer)` | 115 | `farm_plants.ts` |
| `GetDrinkRate(inst)` | 121 | `farm_plants.ts` |
| `OnSoilMoistureStateChange(inst, is_soil_moist, was_soil_moist)` | 125 | `farm_plants.ts` |
| `pickfarmplant()` | 134 | `farm_plants.ts` |
| `ReplaceWithPlant(inst)` | 151 | `farm_plants.ts` |
| `KillJoyStressTest(inst, currentstress, apply)` | 173 | `farm_plants.ts` |
| `FamilyStressTest(inst, currentstress, apply)` | 178 | `farm_plants.ts` |
| `OvercrowdingStressTest(inst, currentstress, apply)` | 184 | `farm_plants.ts` |
| `SeasonStressTest(inst, currentstress, apply)` | 199 | `farm_plants.ts` |
| `MoistureStressTest(inst, currentstress, apply)` | 203 | `farm_plants.ts` |
| `NutrientsStressTest(inst, currentstress, apply)` | 211 | `farm_plants.ts` |
| `HappinessStressTest(inst, currentstress, apply)` | 219 | `farm_plants.ts` |
| `MakeStressCheckpoint(inst, is_final_stage)` | 223 | `farm_plants.ts` |
| `PlaySowAnim(inst)` | 260 | `farm_plants.ts` |
| `PlayStageAnim(inst, anim, pre_override)` | 271 | `farm_plants.ts` |
| `OnPicked(inst, doer)` | 287 | `farm_plants.ts` |
| `MakePickable(inst, enable, product)` | 303 | `farm_plants.ts` |
| `MakeRotten(inst, rotten)` | 324 | `farm_plants.ts` |
| `MakePlantedSeed(inst, seed_state)` | 334 | `farm_plants.ts` |
| `SetupLoot(lootdropper)` | 344 | `farm_plants.ts` |
| `GetGerminationTime(inst, stage_num, stage_data)` | 364 | `farm_plants.ts` |
| `CalcGrowTime(step, num_steps, min_time, max_time)` | 370 | `farm_plants.ts` |
| `GetGrowTime(inst, stage_num, stage_data)` | 377 | `farm_plants.ts` |
| `GetSpoilTime(inst)` | 386 | `farm_plants.ts` |
| `GetSelfRegrowTime(inst)` | 390 | `farm_plants.ts` |
| `UpdateResearchStage(inst, stage)` | 394 | `farm_plants.ts` |
| `GetResearchStage(inst)` | 404 | `farm_plants.ts` |
| `GetPlantRegistryKey(inst)` | 408 | `farm_plants.ts` |
| `RepeatMagicGrowth(inst)` | 569 | `farm_plants.ts` |
| `domagicgrowthfn(inst)` | 576 | `farm_plants.ts` |
| `GetStatus(inst)` | 634 | `farm_plants.ts` |
| `GetDisplayName(inst)` | 648 | commented out, see below |
| `plantresearchfn(inst)` | 676 | `farm_plants.ts` |
| `PushFruitFlySpawnerEvent(inst)` | 680 | commented out, see below |
| `OnLootPrefabSpawned(inst, data)` | 686 | `farm_plants.ts` |
| `on_planted(inst, data)` | 693 | `farm_plants.ts` |
| `randomseed_become_identified(inst, doer)` | 700 | `farm_plants.ts` |
| `RandomSeedDescriptionFn(inst, viewer)` | 709 | `farm_plants.ts` |
| `OnSave(inst, data)` | 721 | `farm_plants.ts` |
| `OnPreLoad(inst, data)` | 734 | `farm_plants.ts` |
| `OnLoad(inst, data)` | 743 | `farm_plants.ts` |
| `OnLoadPostPass(inst)` | 761 | `farm_plants.ts` |
| `MakePlant(plant_def)` | 767 | `farm_plants.ts` |
| `fn()` | 792 | `farm_plants.ts` |

## Clips

`clipsNotInBank` is empty. `dynamicClips` are `PlayStageAnim`'s `"grow_"..anim`, `"crop_"..anim` and `rot_to_sprout`
(Lua 271-285); the config checks all of them in the bank of every veggie, and `sow` and `sow_idle` in `farm_soil`.

## Not executed, and missing interfaces

- `HappinessStressTest` (219-221): ported; no caller in the file runs it, as `MakeStressCheckpoint` skips happiness.
- `RandomSeedDescriptionFn` (709-717): ported; it needs a viewer with `farmplantidentifier`, which nobody has yet.
- `GetDisplayName` (648-674): not ported. It needs `ThePlantRegistry` and entity display names.
- `MakePlant` 783-785 collect the Prefab dependencies.
- `PushFruitFlySpawnerEvent` (680-684), `ms_fruitflyspawneractive` (526) and `ms_oncroprotted` (543): the lord fruit fly's
  spawner in `farming_manager` is not ported. The `fruitfly` of a rotten pick (295-298) does not exist either.
- `MakeWaxablePlant` (910): no `waxable`.
- `pickfarmplant`'s weeds (135-136) draw from `weed_defs.ts` `weighted_seed_table`, which holds the ported weeds only:
  `weed_forgetmelots` takes the share of the other three.
- `<veggie>_oversized` and `_oversized_rotten` (`veggies.lua` 835-926, 1008-1085) exist for the potato only
  ([checklist](potato-oversized-port.md)); the other oversized plants drop nothing.
