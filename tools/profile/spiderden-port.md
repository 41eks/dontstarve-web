# Spider den Lua recording and port checklist

`prefabs/spiderden.lua` registers `spiderden`, `spiderden_2` and `spiderden_3`: `MakeSpiderDenFn(1)`, `(2)` and `(3)`, which
differ in the first `SetStage` alone and all call `SetPrefabName("spiderden")`. The profile records `spiderden`; the
scenarios reach the other stages through `growable`. The den has no vanilla skins.

The constructor calls neither `SetStateGraph` nor `SetBrain`. Declarations, ActionHandlers, `CommonStates`, brain and
behaviour scaffolds and `--replay` do not apply. Its behaviour is the callbacks of its components, events, world state and
tasks, so the ordered `steps` of the MasterSim scenarios are its replays. `growable`, `upgradeable`, `shaveable`,
`bedazzlement` and `childspawner` run their original Lua; the recorder supplies the players, the sleeper, the released
creatures and the engine's answers.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab spiderden
pnpm extract:lua --prefab spiderden --unexecuted
pnpm extract:lua --prefab spiderden --check
pnpm extract:lua --scaffold prefabs/spiderden.lua --state-drafts
pnpm extract:lua --scaffold components/bedazzlement.lua --state-drafts
pnpm extract:lua --scaffold components/childspawner.lua --state-drafts
pnpm extract:lua --scaffold prefabs/spider_buffs.lua --state-drafts
# Any function of the table below.
pnpm extract:lua --prefab spiderden --scaffold AttemptMakeQueen --state-drafts
```

## Scenarios

The effects are the clips, sounds, icons, creep radii, spawns and returned values after the constructor, in order. Every
operation with its arguments is in [the snapshot](snapshots/spiderden.json).
`tests/integration/spiderden.test.ts` runs the same steps through the TypeScript den, except `client` and `master-disabled`.

| Scenario | Steps | Effects after the constructor |
| --- | --- | --- |
| `client` | Constructor alone: physics, bank, build, tags, small idle and the hidden flare | — |
| `master` | taskAt [0,1]; taskAt [0,2]; taskAt [0,3]; call ["OnEntityWake"]; call ["OnEntitySleep"]; watch ["iscaveday",true]; watch ["iscaveday",false]; run ["combat","SetOnHit","self","item:attacker:"]; event ["creepactivate",{"target":"doer"}]; call ["SummonChildren"]; event ["freeze"]; event ["onthaw"]; event ["unfreeze"]; run ["burnable","SetOnIgniteFn","self"]; run ["burnable","SetOnExtinguishFn","self"]; work ["SetOnWorkCallback",5,1]; work ["SetOnWorkCallback",0,0]; field ["childspawner","ongohome","self","doer"]; run ["hauntable","SetOnHauntFn","self"]; component ["upgradeable","CanUpgrade"]; field ["upgradeable","onupgradefn","self"]; field ["shaveable","on_shaved","self","tagged:spiderwhisperer"]; field ["upgradeable","onstageadvancefn","self"] | sound spidernest_LP, sound spiderLair_hit, Play cocoon_small_hit_combat, Push cocoon_small, spawn spider, GoToState taunt, spawn spider, GoToState taunt, Play cocoon_small_hit, Push cocoon_small, spawn spider, GoToState taunt, Play cocoon_small_hit, Push cocoon_small, sound freezecreature, Play frozen_small loop, Play frozen_loop_pst_small loop, sound freezethaw, Play cocoon_small loop, sound spiderLair_hit, Play cocoon_small_hit_combat, Push cocoon_small, sound spidernest_LP, sound spiderLair_hit, Play cocoon_small_hit_combat, Push cocoon_small, sound spiderLair_hit, Play cocoon_small_hit_combat, Push cocoon_small, returns false, returns true, Play cocoon_small_hit, Push cocoon_small, sound spiderden_upgrade, sound spiderLair_hit, Play cocoon_small_hit_combat, Push cocoon_small, sound spiderLair_grow, icon spiderden_2.png, Play grow_small_to_medium, Push cocoon_medium loop, creep 9, returns true |
| `master-grow` | component ["growable","DoGrowth"]; run ["combat","SetOnHit","self","item:attacker:"]; event ["creepactivate",{"target":"doer"}]; component ["growable","DoGrowth"]; taskAt [0,2]; run ["combat","SetOnHit","self","item:attacker:"]; event ["creepactivate",{"target":"doer"}]; field ["sleepingbag","onsleep","self","sleeper"]; periodic true; run ["sleepingbag","SetTemperatureTickFn","self","sleeper"]; field ["sleepingbag","onwake","self","sleeper"]; event ["freeze"]; run ["burnable","SetOnIgniteFn","self"]; field ["shaveable","on_shaved","self","tagged:spiderwhisperer"]; field ["shaveable","on_shaved","self","tagged:spiderwhisperer"] | sound spiderLair_grow, icon spiderden_2.png, Play grow_small_to_medium, Push cocoon_medium loop, creep 9, sound spiderLair_hit, Play cocoon_medium_hit_combat, Push cocoon_medium, spawn spider_warrior, GoToState taunt, spawn spider, GoToState taunt, spawn spider, GoToState taunt, spawn spider, GoToState taunt, spawn spider_warrior, GoToState taunt, Play cocoon_medium_hit, Push cocoon_medium, spawn spider, GoToState taunt, spawn spider, GoToState taunt, sound spiderLair_grow, icon spiderden_3.png, Play grow_medium_to_large, Push cocoon_large loop, creep 9, sound spiderLair_hit, Play cocoon_large_hit_combat, Push cocoon_large, spawn spider_warrior, GoToState taunt, spawn spider_warrior, GoToState taunt, spawn spider, GoToState taunt, Play cocoon_large_hit, Push cocoon_large, Play cocoon_enter, Push cocoon_sleep_loop loop, sound in, Play cocoon_enter, Push cocoon_large loop, sound out, sound freezecreature, Play frozen_large loop, sound spiderLair_hit, Play cocoon_large_hit_combat, Push cocoon_large, sound spiderLair_grow, icon spiderden_2.png, Play grow_small_to_medium, Push cocoon_medium loop, creep 9, sound spiderLair_grow, icon spiderden_2.png, creep 9, Play shave_large_to_medium, Push cocoon_medium loop, sound downgrade, sound spiderLair_grow, icon spiderden_1.png, Play grow_sac_to_small, Push cocoon_small loop, creep 5, sound spiderLair_grow, icon spiderden_1.png, creep 5, Play shave_medium_to_small, Push cocoon_small loop, sound downgrade |
| `master-queen` | [IsNearPlayer true] component ["growable","SetStage",3]; component ["growable","DoGrowth"]; taskAt 0.16666666666666666; taskAt 0.5; taskAt 1.1666666666666667 | sound spiderLair_grow, icon spiderden_3.png, Play grow_medium_to_large, Push cocoon_large loop, creep 9, sound spiderLair_grow, icon spiderden_1.png, Play grow_sac_to_small, Push cocoon_small loop, creep 5, Play cocoon_large_burst, Push cocoon_large_burst_pst, Push cocoon_small loop, sound legburst ×3, spawn spiderqueen, GoToState birth |
| `master-queen-cap` | [IsNearPlayer true] component ["growable","SetStage",4]; taskAt 0.16666666666666666; taskAt 0.5; taskAt 1.1666666666666667 | sound spiderLair_grow, icon spiderden_3.png, Play grow_medium_to_large, Push cocoon_large loop, creep 9, sound spiderLair_grow, icon spiderden_1.png, Play grow_sac_to_small, Push cocoon_small loop, creep 5, Play cocoon_large_burst, Push cocoon_large_burst_pst, Push cocoon_small loop, sound legburst ×3, spawn spiderqueen, GoToState birth, Remove |
| `master-queen-alone` | [IsNearPlayer false] component ["growable","SetStage",4]; task true | sound spiderLair_grow, icon spiderden_3.png, Play grow_medium_to_large, Push cocoon_large loop, creep 9, sound spiderLair_grow, icon spiderden_3.png, Play grow_medium_to_large, Push cocoon_large loop, creep 9 |
| `master-bedazzled` | component ["growable","SetStage",2]; component ["bedazzlement","Start"]; periodic true; component ["childspawner","SpawnChild"]; event ["creepactivate",{"target":"doer"}]; call ["SummonChildren"]; component ["upgradeable","CanUpgrade"]; component ["growable","SetStage",4]; run ["combat","SetOnHit","self","item:attacker:"]; task true; component ["bedazzlement","Start"]; field ["shaveable","on_shaved","self","tagged:spiderwhisperer"]; task true | sound spiderLair_grow, icon spiderden_2.png, Play grow_small_to_medium, Push cocoon_medium loop, creep 9, Play cocoon_medium_bedazzled, Push cocoon_medium loop, sound bedazzle, icon spiderden_bedazzled.png, spawn spider, GoToState taunt, Play cocoon_medium_hit, Push cocoon_medium, spawn spider, GoToState taunt, spawn spider, GoToState taunt, Play cocoon_medium_hit, Push cocoon_medium, spawn spider, GoToState taunt, spawn spider, GoToState taunt, spawn spider, GoToState taunt, returns false, BEDAZZLED, sound spiderLair_grow, icon spiderden_3.png, Play grow_medium_to_large, Push cocoon_large loop, creep 9, sound spiderLair_hit, Play cocoon_large_hit_combat, Push cocoon_large, spawn spider, GoToState taunt, spawn spider, GoToState taunt, spawn spider, GoToState taunt, sound downgrade, icon spiderden_3.png, creep 9, Play cocoon_large_bedazzled, Push cocoon_large loop, sound bedazzle, icon spiderden_bedazzled.png, sound spiderLair_grow, icon spiderden_2.png, Play grow_small_to_medium, Push cocoon_medium loop, creep 9, sound spiderLair_grow, icon spiderden_2.png, creep 9, Play shave_large_to_medium, Push cocoon_medium loop, sound downgrade ×2, icon spiderden_2.png, creep 9 |
| `master-death` | event ["death"]; run ["combat","SetOnHit","self","item:attacker:"]; event ["creepactivate",{"target":"doer"}]; call ["SummonChildren"]; work ["SetOnWorkCallback",0,1]; field ["shaveable","can_shave_test","self","tagged:spiderwhisperer"] | Play cocoon_dead, sound spiderLair_destroy, returns false |
| `master-spring-load` | [spring, cave day, populating] call ["OnPreLoad",{"childspawner":{"timetonextspawn":9,"timetonextregen":30,"spawning":true,"regening":false}}]; component ["growable","OnLoad",{"stage":2,"time":100}]; taskAt [0,1]; populating false; call ["OnLoadPostPass"]; taskAt [0,2] | sound spiderLair_grow, icon spiderden_2.png, Play grow_small_to_medium, Push cocoon_medium loop, creep 9 |
| `master-platform` | [on a platform] call ["OnLoadPostPass"] | creep 0 |
| `master-haunt` | run ["hauntable","SetOnHauntFn","self"] (random 0.05) | sound spiderLair_hit, Play cocoon_small_hit_combat, Push cocoon_small, spawn spider, GoToState taunt, spawn spider, GoToState taunt, returns true |
| `master-haunt-queen` | [IsNearPlayer true] component ["growable","SetStage",3]; run ["hauntable","SetOnHauntFn","self"] (random 0.05); run ["hauntable","SetOnHauntFn","self"] (random 0.9) | sound spiderLair_grow, icon spiderden_3.png, Play grow_medium_to_large, Push cocoon_large loop, creep 9, sound spiderLair_grow, icon spiderden_1.png, Play grow_sac_to_small, Push cocoon_small loop, creep 5, Play cocoon_large_burst, Push cocoon_large_burst_pst, Push cocoon_small loop, sound legburst, returns true, returns false |
| `master-investigators` | component ["growable","SetStage",3]; event ["creepactivate",{"target":"doer"}]; event ["creepactivate",{"target":"doer"}] | sound spiderLair_grow, icon spiderden_3.png, Play grow_medium_to_large, Push cocoon_large loop, creep 9, Play cocoon_large_hit, Push cocoon_large, spawn spider, GoToState taunt, spawn spider, GoToState taunt, spawn spider, GoToState taunt, Play cocoon_large_hit, Push cocoon_large |
| `master-sleeper` | component ["growable","SetStage",4]; run ["sleepingbag","SetTemperatureTickFn","self","sleeper"] | sound spiderLair_grow, icon spiderden_3.png, Play grow_medium_to_large, Push cocoon_large loop, creep 9 |
| `master-no-queen` | component ["growable","SetStage",4] | sound spiderLair_grow, icon spiderden_3.png, Play grow_medium_to_large, Push cocoon_large loop, creep 9 |
| `master-disabled` | `SPIDERDEN_ENABLED` false: no children are set | — |
| `master-frozen` | event ["creepactivate",{"target":"doer"}]; call ["SummonChildren"]; taskAt [0,1]; field ["shaveable","can_shave_test","self","tagged:spiderwhisperer"] | returns false |

## Functions

The name is the selector for `--prefab spiderden --scaffold`.

| Function | Lua | In TypeScript |
| --- | --- | --- |
| `PlaySleepLoopSoundTask(inst, stopfn)` | 68-70 | `spiderden.ts` |
| `stopsleepsound(inst)` | 72-79 | `spiderden.ts` |
| `startsleepsound(inst, len)` | 81-88 | `spiderden.ts` |
| `temperaturetick(inst, sleeper)` | 90-101 | `spiderden.ts` |
| `onwake(inst, sleeper, nostatechange)` | 103-108 | `spiderden.ts` |
| `onsleep(inst, sleeper)` | 110-115 | `spiderden.ts` |
| `AddSleepingBag(inst)` | 117-132 | `spiderden.ts` |
| `RemoveSleepingBag(inst)` | 134-140 | `spiderden.ts` |
| `SetStage(inst, stage, skip_anim)` | 142-176 | `spiderden.ts` |
| `SetSmall(inst)` | 178-192 | `spiderden.ts` |
| `SetMedium(inst)` | 194-208 | `spiderden.ts` |
| `SetLarge(inst)` | 210-226 | `spiderden.ts` |
| `PlayLegBurstSound(inst)` | 228-230 | `spiderden.ts` |
| `SpawnQueen(inst, should_duplicate)` | 232-254 | `spiderden.ts` |
| `RescheduleGrowth(inst, checkstage, time)` | 256-260 | `spiderden.ts` |
| `AttemptMakeQueen(inst)` | 263-316 | `spiderden.ts` |
| `onspawnspider(inst, spider)` | 318-325 | `spiderden.ts` |
| `OnKilled(inst)` | 327-338 | `spiderden.ts` |
| `IsDefender(child)` | 340-342 | `spiderden.ts` |
| `SpawnDefenders(inst, attacker)` | 344-379 | `spiderden.ts` |
| `OnHit(inst, attacker)` | 381-392 | `spiderden.ts` |
| `IsInvestigator(child)` | 394-396 | `spiderden.ts` |
| `SpawnInvestigators(inst, data)` | 398-425 | `spiderden.ts` |
| `SummonChildren(inst, data)` | 427-447 | `spiderden.ts` |
| `StartSpawning(inst)` | 449-456 | `spiderden.ts` |
| `StopSpawning(inst)` | 458-462 | `spiderden.ts` |
| `OnExtinguish(inst)` | 464-466 | `spiderden.ts` |
| `OnIgnite(inst)` | 468-479 | `spiderden.ts` |
| `OnFreeze(inst)` | 481-495 | `spiderden.ts` |
| `OnThaw(inst)` | 497-501 | `spiderden.ts` |
| `OnUnFreeze(inst)` | 503-513 | `spiderden.ts` |
| `GetSmallGrowTime(inst)` | 515-517 | `spiderden.ts` |
| `GetMedGrowTime(inst)` | 519-521 | `spiderden.ts` |
| `GetLargeGrowTime(inst)` | 523-525 | `spiderden.ts` |
| `OnEntityWake(inst)` | 527-529 | `spiderden.ts` |
| `OnEntitySleep(inst)` | 531-533 | `spiderden.ts` |
| `OnIsCaveDay(inst, iscaveday)` | 535-541 | `spiderden.ts` |
| `OnInit(inst)` | 543-546 | `spiderden.ts` |
| `OnStageAdvance(inst)` | 548-551 | `spiderden.ts` |
| `OnUpgrade(inst, upgrade_doer)` | 553-558 | `spiderden.ts` |
| `CanUpgrade(inst)` | 560-566 | `spiderden.ts` |
| `CanTarget(guy)` | 576-578 | `spiderden.ts` |
| `OnHaunt(inst)` | 582-606 | `spiderden.ts` |
| `OnLoadPostPass(inst)` | 608-626 | `spiderden.ts` |
| `OnPreLoad(inst, data)` | 628-630 | `spiderden.ts` |
| `CanShave(inst, shaver, shaving_implement)` | 632-635 | `spiderden.ts` |
| `OnShaved(inst, shaver, shaving_implement)` | 637-662 | `spiderden.ts` |
| `OnGoHome(_, child)` | 664-670 | `spiderden.ts` |
| `OnWork(inst, worker, workleft, numworks)` | 672-685 | `spiderden.ts` |
| `MakeSpiderDenFn(den_level)` | 687-837 | `spiderden.ts` |

## Unexecuted branches

`--unexecuted` lists no function and two branches:

| Lua | Branch | Reason |
| --- | --- | --- |
| 93-96 | `if inst.is_cooling` in `temperaturetick` | Nothing in the scripts sets `is_cooling` on a den. Not ported; marked in place |
| 264-266 | `if inst.components.growable == nil` in `AttemptMakeQueen` | The growth stages call it, so the component exists unless the burnt den removed it. Ported, not compared |

## Clips

`clipsNotInBank` is empty: every clip the prefab plays is in the `spider_cocoon` bank, which has one facing. The 15
`dynamicClips` are the reads of `inst.anims.*`; the generator resolves each one with the three stages' tables and checks the
result against the bank. `SetStage` 4 is the queen's countdown and uses the large den's clips.

## Differences the port keeps

- `spiderqueen` is not ported. The scene supplies no `spawnQueen`, so the den follows the source's own
  `SPAWN_SPIDERQUEEN == false` branch (269-272): stage 4 with the large den's state, and no further growth. The replays
  supply a stand-in queen and match the recorded queen branch.
- `Map:IsPointNearHole` (233-240), `allowboats` and `InheritWorldWetnessAtTarget` (562-564) and `SetDeploySmartRadius` (698)
  have no counterpart.
- A saved den's `fn` runs here before `POPULATING` is set, so the creep radius of the first `SetStage` is not deferred.
  `master-spring-load` compares what loading does from `OnPreLoad` on.
- The recorder runs no engine timers. The TypeScript replay starts by day, so that `StartSpawning` does not release a spider
  between two steps; a separate test covers the night, the release and the morning.
