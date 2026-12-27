# Bishop Lua recording and port checklist

`prefabs/bishop.lua:347` registers `bishop` as `MakeBishop("bishop", normal_common_postinit, normal_master_postinit)`, with
`SGbishop`, `brains/bishopbrain.lua` and the callbacks of `prefabs/clockwork_common.lua`. The same file registers
`bishop_targeting_fx` (`reticulefn`), which this profile records too; `bishop_charge2_fx`, the hit of its attack, is
`prefabs/bishop_charge.lua`'s and has [its own profile](bishop-charge-config.mjs). Not applicable: `bishop_nightmare` and its
ruins respawners (`nightmare_*_postinit`, `onruinsrespawn`, SGbishop's `ruinsrespawn`), and the deprecated `bishop_charge`
and `bishop_charge_hit`. The bishop has no skins and no `OnSave`: `health`, `knownlocations` and `followermemory` save.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
python3 packages/prefab/scripts/import-rocks.py --prefab bishop --check
python3 packages/prefab/scripts/import-rocks.py --prefab bishop_charge --check
for prefab in bishop bishop_charge2_fx; do
  pnpm extract:lua --prefab $prefab
  pnpm extract:lua --prefab $prefab --unexecuted
  pnpm extract:lua --prefab $prefab --check
done
pnpm extract:lua --prefab bishop --declarations
pnpm extract:lua --prefab bishop --replay
pnpm extract:lua --scaffold prefabs/bishop.lua --state-drafts
pnpm extract:lua --scaffold prefabs/bishop_charge.lua --state-drafts
pnpm extract:lua --scaffold brains/bishopbrain.lua --state-drafts
# One state, or any selector of the table below.
pnpm extract:lua --prefab bishop --scaffold "stategraphs/SGbishop.lua#State:attack" --state-drafts
pnpm extract:lua --prefab bishop --scaffold "stategraphs/SGbishop.lua#LerpTargetingXZDir" --state-drafts
```

## Constructor recordings

| Scenario (seed) | Records |
| --- | --- |
| `client` (42) | `MakeCharacterPhysics(50, .5)`, shadow 1.5 × .75, four-faced, bank `bishop`, build `bishop_build`, four tags, the bloom and light override of `fx_elec_eye` and `fx_glow` |
| `master` (42), `master-2` (43), `master-3` (44) | The components, `SGbishop`, the brain and the listeners; the other seeds vary only `MakeMediumPropagator`'s flash point, range and heat |
| `targeting-client`, `targeting-master` | `bishop_targeting_fx`: the reticule, its light, the light tail 1, 1.75 and 2 behind it at distances 3, 7.5 and 12, and `KillFx` |
| `bishop_charge2_fx` `client`, `master` | The hit, its ground projection, the light, its own `combat`, and the tasks at 18 frames (`DisableHits`) and 27 (`Remove`) |

## Replays

Ticks are 1/30 s from the replay's start. Entities do not move unless a step moves them. Every operation, argument and
return value is in [the snapshot](snapshots/bishop.json); `--replay` prints it.

| Replay | Input | States | Clips of the bishop | Combat, spawns and actions | Function calls |
| --- | --- | --- | --- | --- | --- |
| idle | advance 34; animationDone animover; advance 3 | idle@0, idle@35 | Play idle_loop loop@0, Play idle_loop loop@35 | — | 94 |
| chase | advance 90; animationDone animover; advance 4; animationDone animover; advance 21; moveTarget [player,6,0,0]; advance 6; animationDone animqueueover; advance 40; advance 8; animationDone animover; advance 14 | idle@0, taunt@49, idle@91, walk_start@91, walk@95, walk@115, walk_stop@117, attack@117, attack_shoot@147, idle@170 | Play idle_loop loop@0, Play taunt@49, Play idle_loop loop@91, Play walk_pre@91, Play walk_loop loop@95, Play walk_loop loop@115, Push walk_pst@117, Play atk2_pre@117, Push atk2_loop@117, Play atk2_pst@147, Play idle_loop loop@170 | SetTarget(player)@45, SpawnPrefab(bishop_targeting_fx)@123, SpawnPrefab(bishop_charge2_fx)@148, DoAttack(player)@148, electrocute(player)@148 | 519 |
| attack-track | advance 1; target player; event doattack data {target:player}; advance 8; moveTarget [player,5,0,4]; advance 8; moveTarget [player,14,0,6]; advance 10; moveTarget [player,0,0,5]; advance 22; animationDone animover; advance 2 | idle@0, attack@2, attack_shoot@32, idle@50 | Play idle_loop loop@0, Play atk2_pre@2, Push atk2_loop@2, Play atk2_pst@32, Play idle_loop loop@50 | SetTarget(player)@1, SpawnPrefab(bishop_targeting_fx)@8, SpawnPrefab(bishop_charge2_fx)@34 | 271 |
| attack-near | advance 1; event doattack data {target:player}; advance 3; moveTarget [player,0,0,1]; advance 3; moveTarget [player,0,0,0]; advance 3; moveTarget [player,0,0,-12]; advance 4 | idle@0, attack@2 | Play idle_loop loop@0, Play atk2_pre@2, Push atk2_loop@2 | SpawnPrefab(bishop_targeting_fx)@8 | 48 |
| attack-notarget | advance 1; event doattack; advance 49; animationDone animover; advance 13 | idle@0, attack@2, attack_shoot@32, idle@51 | Play idle_loop loop@0, Play atk2_pre@2, Push atk2_loop@2, Play atk2_pst@32, Play idle_loop loop@51 | SpawnPrefab(bishop_targeting_fx)@8, SpawnPrefab(bishop_charge2_fx)@34, DoAttack(player)@34, electrocute(player)@34, SetTarget(player)@45 | 264 |
| attack-casterless | advance 1; event doattack; advance 34; valid false; moveTarget [player,6,0,0]; advance 20 | idle@0, attack@2, attack_shoot@32 | Play idle_loop loop@0, Play atk2_pre@2, Push atk2_loop@2, Play atk2_pst@32 | SpawnPrefab(bishop_targeting_fx)@8, SpawnPrefab(bishop_charge2_fx)@34, DoAttack(player)@36, electrocute(player)@36 | 243 |
| attack-lost | advance 1; event doattack data {target:player}; advance 9; removeTarget player; advance 26 | idle@0, attack@2, attack_shoot@32 | Play idle_loop loop@0, Play atk2_pre@2, Push atk2_loop@2, Play atk2_pst@32 | SpawnPrefab(bishop_targeting_fx)@8, SpawnPrefab(bishop_charge2_fx)@34 | 94 |
| attack-interrupted | advance 1; event doattack data {target:player}; advance 9; event electrocute data {}; advance 2; goToState attack_shoot; advance 3; event electrocute data {}; advance 2; goToState attack_shoot; advance 8; event electrocute data {}; advance 2 | idle@0, attack@2, electrocute@11, attack_shoot@12, electrocute@16, attack_shoot@17, electrocute@26 | Play idle_loop loop@0, Play atk2_pre@2, Push atk2_loop@2, Play shock_loop loop@11, Play atk2_pst@12, Play shock_loop loop@16, Play atk2_pst@17, Play shock_loop loop@26 | SpawnPrefab(bishop_targeting_fx)@8, SpawnPrefab(electrocute_fx)@11, SpawnPrefab(electrocute_fx)@16, SpawnPrefab(electrocute_fx)@26 | 65 |
| attack-asleep | advance 1; event doattack data {target:player}; advance 9; asleep true; advance 2; asleep false; event doattack data {target:player}; advance 9; instanceCall OnRemoveEntity | idle@0, attack@2, idle@11, attack@13 | Play idle_loop loop@0, Play atk2_pre@2, Push atk2_loop@2, Play idle_loop loop@11, Play atk2_pre@13, Push atk2_loop@13 | SpawnPrefab(bishop_targeting_fx)@8, SpawnPrefab(bishop_targeting_fx)@19 | 68 |
| attacked | advance 1; event attacked data {attacker:player,damage:10}; advance 17; animationDone animover; advance 2 | idle@0, hit@2, idle@19 | Play idle_loop loop@0, Play hit@2, Play idle_loop loop@19 | SetTarget(player)@1, ShareTarget(player)@1 | 17 |
| attacked-doattack | advance 1; event attacked data {attacker:player,damage:10}; advance 3; event doattack data {target:player}; advance 8; goToState hit; advance 10; event doattack data {target:player}; advance 2 | idle@0, hit@2, attack@10, hit@12, attack@23 | Play idle_loop loop@0, Play hit@2, Play atk2_pre@10, Push atk2_loop@10, Play hit@12, Play atk2_pre@23, Push atk2_loop@23 | SetTarget(player)@1, ShareTarget(player)@1 | 31 |
| electrocute | advance 1; event electrocute data {}; advance 26; advance 14; animationDone animover; advance 28; animationDone animover; advance 38; animationDone animover; advance 2 | idle@0, electrocute@2, electrocute_pst@27, shock_to_stun@27, stun_loop@42, stun_pst@70, idle@108 | Play idle_loop loop@0, Play shock_loop loop@2, Play shock_pst@27, Play shock_to_stun@27, Play stun_loop@42, Play stun_pst@70, Play idle_loop loop@108 | SpawnPrefab(electrocute_fx)@2, SetTarget(player)@45 | 37 |
| stun-hits | goToState stun_pre; advance 14; animationDone animover; advance 2; event attacked data {attacker:player,damage:10}; advance 11; animationDone animover; advance 26; event attacked data {attacker:player,damage:10}; advance 45; animationDone animover; advance 2 | idle@0, stun_pre@0, stun_loop@15, hit@17, stun_hit@17, stun_loop@28, hit@54, stun_hit@54, stun_pst@61, idle@99 | Play idle_loop loop@0, Play stun_pre@0, Play stun_loop@15, Play stun_hit@17, Play stun_loop@28, Play stun_hit@54, Play stun_pst@61, Play idle_loop loop@99 | SetTarget(player)@16, ShareTarget(player)@16, SetTarget(player)@53, ShareTarget(player)@53 | 54 |
| stun-electrocute | goToState stun_pre; advance 14; animationDone animover; advance 2; event electrocute data {}; advance 38; animationDone animover; advance 2 | idle@0, stun_pre@0, stun_loop@15, electrocute@17, electrocute_pst@42, stun_loop@55 | Play idle_loop loop@0, Play stun_pre@0, Play stun_loop@15, Play stun_shock_loop loop@17, Play stun_shock_pst@42, Play stun_loop@55 | SpawnPrefab(electrocute_fx)@17 | 22 |
| interrupted | goToState taunt; advance 2; event attacked data {attacker:player,damage:10}; advance 2; goToState stun_pre; advance 8; event electrocute data {}; advance 2; goToState hit; advance 1 | idle@0, taunt@0, hit@3, stun_pre@4, electrocute@13, hit@14, stun_hit@14 | Play idle_loop loop@0, Play taunt@0, Play hit@3, Play stun_pre@4, Play stun_shock_loop loop@13, Play stun_hit@14 | SetTarget(player)@2, ShareTarget(player)@2, SpawnPrefab(electrocute_fx)@13 | 31 |
| death | advance 1; event death data {cause:unknown}; advance 43; animationDone animover; advance 2 | idle@0, death@2 | Play idle_loop loop@0, Play death@2 | DropDeathLoot()@2 | 6 |
| sleep | event gotosleep; advance 39; animationDone animover; advance 20; event onwakeup; advance 25; animationDone animover; advance 2 | idle@0, sleep@1, sleeping@40, wake@60, idle@85 | Play idle_loop loop@0, Play sleep_pre@1, Play sleep_loop@40, Play sleep_pst@60, Play idle_loop loop@85 | — | 7 |
| freeze | event freeze; advance 3; event onthaw; advance 3; event unfreeze; advance 17; animationDone animover; advance 2 | idle@0, frozen@1, thaw@4, hit@7, idle@24 | Play idle_loop loop@0, Play frozen loop@1, Play frozen_loop_pst loop@4, Play hit@7, Play idle_loop loop@24 | — | 5 |
| gohome | advance 3 | idle@0, walk_start@2 | Play idle_loop loop@0, Play walk_pre@2 | WALKTO()@1 | 34 |
| follow | advance 5; animationDone animover; advance 21; moveTarget [leader,6,0,0]; advance 10; animationDone animqueueover; advance 10 | idle@0, walk_start@2, walk@6, walk@26, walk_stop@34, idle@37 | Play idle_loop loop@0, Play walk_pre@2, Play walk_loop loop@6, Play walk_loop loop@26, Push walk_pst@34, Play idle_loop loop@37 | — | 138 |
| haunt-panic | advance 10 | idle@0, walk_start@2 | Play idle_loop loop@0, Play walk_pre@2 | — | 24 |
| attacked-share | advance 1; event attacked data {attacker:knight,damage:10}; advance 12; event attacked data {attacker:player,damage:10}; advance 2 | idle@0, hit@2, hit@14 | Play idle_loop loop@0, Play hit@2, Play hit@14 | SetTarget(player)@13, ShareTarget(player)@13 | 25 |
| regen | target player; componentCall [combat,DropTarget]; advance 181; target player; advance 1 | idle@0 | Play idle_loop loop@0 | SetTarget(player)@0, DropTarget()@0, SetTarget(player)@45, SetTarget(player)@181 | 53 |
| sleeptest | event entitysleep; run [sleeper,SetSleepTest,self] capture true; moveTarget [player,15,0,0]; run [sleeper,SetWakeTest,self] capture true; target player; run [sleeper,SetSleepTest,self] capture true | idle@0 | Play idle_loop loop@0 | SetTarget(player)@0 | 19 |
| befriend | goToState stun_loop; target player; callback followermemory.onreuniteleaderfn args [player]; advance 1 | idle@0, stun_loop@0 | Play idle_loop loop@0, Play stun_loop@0 | SetTarget(player)@0, SetLeader()@0, DropTarget()@0 | 24 |
| face | advance 10 | idle@0 | Play idle_loop loop@0 | — | 51 |
| trade | advance 10 | idle@0 | Play idle_loop loop@0 | — | 36 |

## Declared functions

The scaffold column is the selector for `--prefab bishop --scaffold`. The last column counts the recorded calls, names
their replays and shows the first call's arguments and returned values.

| Selector | Function | Referenced by | Replay calls |
| --- | --- | --- | --- |
| `behaviours/chaseandattack.lua#@1:39` | `ChaseAndAttack._ctor(self, inst, max_chase_time, give_up_dist, max_attacks, findnewtargetfn, walk, distance_from_ocean_target)` | brain tree 1.4 ChaseAndAttack<br>constructed by brains/bishopbrain.lua:56 BishopBrain:OnStart | 7× (idle, chase, gohome, …); ({…}, #1, 60, 40, nil, nil, true, nil) → — |
| `behaviours/chaseandattack.lua#ChaseAndAttack:__tostring` | `ChaseAndAttack:__tostring()` method | brain tree 1.4 ChaseAndAttack<br>constructed by brains/bishopbrain.lua:56 BishopBrain:OnStart | not entered |
| `behaviours/chaseandattack.lua#ChaseAndAttack:OnStop` | `ChaseAndAttack:OnStop()` method | brain tree 1.4 ChaseAndAttack<br>constructed by brains/bishopbrain.lua:56 BishopBrain:OnStart | not entered |
| `behaviours/chaseandattack.lua#ChaseAndAttack:OnAttackOther` | `ChaseAndAttack:OnAttackOther()` method | brain tree 1.4 ChaseAndAttack<br>constructed by brains/bishopbrain.lua:56 BishopBrain:OnStart +1 | not entered |
| `behaviours/chaseandattack.lua#ChaseAndAttack:Visit` | `ChaseAndAttack:Visit()` method | brain tree 1.4 ChaseAndAttack<br>constructed by brains/bishopbrain.lua:56 BishopBrain:OnStart | run as a graph callback or node visit |
| `brains/bishopbrain.lua#GoHomeAction` | `GoHomeAction(inst)` | brain GoHomeAction<br>brain tree 1.5.3 DoAction argument 2 +1 | 1× (gohome); (#1) → {…} |
| `brains/bishopbrain.lua#GetFaceTargetFn` | `GetFaceTargetFn(inst)` | brain GetFaceTargetFn<br>brain tree 1.8 FaceEntity argument 2 +1 | 12× (idle, chase, face); (#1) → nil |
| `brains/bishopbrain.lua#KeepFaceTargetFn` | `KeepFaceTargetFn(inst, target)` | brain KeepFaceTargetFn<br>brain tree 1.8 FaceEntity argument 3 +1 | 3× (face); (#2, #1) → true |
| `brains/bishopbrain.lua#GetLeader` | `GetLeader(inst)` | brain GetLeader<br>brain tree 1.6 Follow argument 2 +4 | 41× (idle, chase, follow, …); (#1) → nil |
| `brains/bishopbrain.lua#GetFaceLeaderFn` | `GetFaceLeaderFn(inst)` | brain GetFaceLeaderFn<br>brain tree 1.7.3 FaceEntity argument 2 +1 | 1× (follow); (#1) → leader |
| `brains/bishopbrain.lua#KeepFaceLeaderFn` | `KeepFaceLeaderFn(inst, target)` | brain KeepFaceLeaderFn<br>brain tree 1.7.3 FaceEntity argument 3 +1 | 3× (follow); (#1, leader) → true |
| `brains/bishopbrain.lua#ShouldGoHome` | `ShouldGoHome(inst)` | brain ShouldGoHome<br>bishopbrain.lua:56 BishopBrain:OnStart +1 | 22× (idle, chase, gohome, …); (#1) → false |
| `brains/bishopbrain.lua#BishopBrain:OnStart` | `BishopBrain:OnStart()` method | brain BishopBrain:OnStart | 7× (idle, chase, gohome, …); ({…}) → — |
| `brains/bishopbrain.lua#@63:19` | `function@63()` | brain tree 1.5 WhileNode argument 1 | 22× (idle, chase, gohome, …); () → false |
| `brains/bishopbrain.lua#@66:16` | `function@66()` | brain tree 1.7 IfNode argument 1 | 14× (idle, chase, follow, …); () → nil |
| `brains/braincommon.lua#ShouldTriggerPanic` | `ShouldTriggerPanic(inst)` | braincommon.lua:92 BrainCommon.PanicTrigger | 43× (idle, chase, gohome, …); (#1) → nil |
| `brains/braincommon.lua#BrainCommon.PanicTrigger` | `BrainCommon.PanicTrigger(inst)` | brain tree 1.1 BrainCommon.PanicTrigger | 7× (idle, chase, gohome, …); (#1) → {…} |
| `brains/braincommon.lua#ShouldAvoidElectricFence` | `ShouldAvoidElectricFence(inst)` | braincommon.lua:104 BrainCommon.ElectricFencePanicTrigger | 39× (idle, chase, gohome, …); (#1) → false |
| `brains/braincommon.lua#BrainCommon.ElectricFencePanicTrigger` | `BrainCommon.ElectricFencePanicTrigger(inst)` | brain tree 1.2 BrainCommon.ElectricFencePanicTrigger | 7× (idle, chase, gohome, …); (#1) → {…} |
| `prefabs/bishop.lua#GetSavedRnd` | `GetSavedRnd(inst, id)` | prefabs/bishop.lua:100 UpdateShotFx | 169× (chase, attack-track, attack-notarget, …); (#7, y) → 0.5 |
| `prefabs/bishop.lua#CreateShotSegFx` | `CreateShotSegFx(frame, scale)` | prefabs/bishop.lua:100 UpdateShotFx | 27× (chase, attack-track, attack-notarget, …); (17, 1.6) → #6 |
| `prefabs/bishop.lua#DoClearShotFx` | `DoClearShotFx(inst)` | prefabs/bishop.lua:164 OnShowShotDirty<br>prefabs/bishop.lua:100 UpdateShotFx | 11× (chase, attack-track, attack-notarget, …); (#1) → — |
| `prefabs/bishop.lua#UpdateShotFx` | `UpdateShotFx(inst)` | prefabs/bishop.lua:164 OnShowShotDirty<br>prefabs/bishop.lua:100 UpdateShotFx | 34× (chase, attack-track, attack-notarget, …); (#1) → — |
| `prefabs/bishop.lua#OnShowShotDirty` | `OnShowShotDirty(inst)` | prefabs/bishop.lua:173 StartShotFx | 5× (chase, attack-track, attack-notarget, …); (#1) → — |
| `prefabs/bishop.lua#StartShotFx` | `StartShotFx(inst, pos)` | SGbishop.lua:399 function@399 | 5× (chase, attack-track, attack-notarget, …); (#1, (6.000000000000001, 0, 0)) → — |
| `prefabs/clockwork_common.lua#sgTryClearBefriendable` | `sgTryClearBefriendable(inst)` | bishop shock_to_stun.onexit<br>bishop stun_hit.onexit +3 | 4× (electrocute, stun-hits, stun-electrocute, …); (#1) → — |
| `stategraphs/commonstates.lua#ClearStatusAilments` | `ClearStatusAilments(inst)` | commonstates.lua:2354 function@2354<br>commonstates.lua:1510 electrocute.onenter +2 | 6× (attack-interrupted, electrocute, stun-electrocute, …); (#1) → — |
| `stategraphs/commonstates.lua#onfreeze` | `onfreeze(inst)` | bishop event freeze | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#hit_recovery_delay` | `hit_recovery_delay(inst, delay, max_hitreacts, skip_cooldown_fn)` | commonstates.lua:297 onattacked | 7× (attacked, attacked-doattack, stun-hits, …); (#1, nil, null, nil) → false |
| `stategraphs/commonstates.lua#electrocute_recovery_delay` | `electrocute_recovery_delay(inst)` | commonstates.lua:325 try_electrocute_onevent<br>commonstates.lua:280 try_electrocute_onattacked | not entered |
| `stategraphs/commonstates.lua#update_hit_recovery_delay` | `update_hit_recovery_delay(inst)` | commonstates.lua:1510 electrocute.onenter | 16× (attack-interrupted, attacked, attacked-doattack, …); (#1) → — |
| `stategraphs/commonstates.lua#update_electrocute_recovery_delay` | `update_electrocute_recovery_delay(inst)` | commonstates.lua:1510 electrocute.onenter<br>commonstates.lua:236 try_goto_electrocute_state | 6× (attack-interrupted, electrocute, stun-electrocute, …); (#1) → — |
| `stategraphs/commonstates.lua#attack_can_electrocute` | `attack_can_electrocute(inst, data)` | commonstates.lua:280 try_electrocute_onattacked | 7× (attacked, attacked-doattack, stun-hits, …); (#1, {…}) → false |
| `stategraphs/commonstates.lua#spawn_electrocute_fx` | `spawn_electrocute_fx(inst, data, duration)` | commonstates.lua:1510 electrocute.onenter<br>commonstates.lua:236 try_goto_electrocute_state | 6× (attack-interrupted, electrocute, stun-electrocute, …); (#1, {…}, 0.8) → #4 |
| `stategraphs/commonstates.lua#try_goto_electrocute_state` | `try_goto_electrocute_state(inst, data, state, statedata, ongotostatefn)` | commonstates.lua:325 try_electrocute_onevent<br>commonstates.lua:280 try_electrocute_onattacked | 6× (attack-interrupted, electrocute, stun-electrocute, …); (#1, {…}, nil, nil, nil) → true |
| `stategraphs/commonstates.lua#try_electrocute_onattacked` | `try_electrocute_onattacked(inst, data, state, statedata, ongotostatefn)` | commonstates.lua:297 onattacked | 7× (attacked, attacked-doattack, stun-hits, …); (#1, {…}, nil, nil, nil) → false |
| `stategraphs/commonstates.lua#onattacked` | `onattacked(inst, data, hitreact_cooldown, max_hitreacts, skip_cooldown_fn)` | commonstates.lua:315 function@315 | 7× (attacked, attacked-doattack, stun-hits, …); (#1, {…}, nil, null, nil) → — |
| `stategraphs/commonstates.lua#@315:35` | `function@315(inst, data)` | bishop event attacked | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#try_electrocute_onevent` | `try_electrocute_onevent(inst, data, state, statedata, ongotostatefn)` | commonstates.lua:336 onelectrocute | 6× (attack-interrupted, electrocute, stun-electrocute, …); (#1, {…}, nil, nil, nil) → true |
| `stategraphs/commonstates.lua#onelectrocute` | `onelectrocute(inst, data)` | bishop event electrocute | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#should_use_corpse_state_on_load` | `should_use_corpse_state_on_load(inst, cause)` | commonstates.lua:370 ondeath | 1× (death); (#1, unknown) → false |
| `stategraphs/commonstates.lua#ondeath` | `ondeath(inst, data)` | bishop event death | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@387:37` | `function@387(inst)` | bishop event locomote | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#idleonanimover` | `idleonanimover(inst)` | bishop walk_stop event animqueueover | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#get_loco_anim` | `get_loco_anim(inst, override, default)` | commonstates.lua:710 walk.onenter<br>commonstates.lua:682 walk_start.onenter +1 | 10× (chase, gohome, follow, …); (#1, nil, walk_pre) → walk_pre |
| `stategraphs/commonstates.lua#walkonanimover` | `walkonanimover(inst)` | bishop walk_start event animover | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#walkontimeout` | `walkontimeout(inst)` | bishop walk.ontimeout | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#walk_start.onenter` | `walk_start.onenter(inst)` | bishop walk_start.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#walk.onenter` | `walk.onenter(inst)` | bishop walk.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#walk_stop.onenter` | `walk_stop.onenter(inst)` | bishop walk_stop.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@769:9` | `function@769(inst)` | bishop event onhop | not entered |
| `stategraphs/commonstates.lua#DoHopLandSound` | `DoHopLandSound(inst, land_sound)` | commonstates.lua:953 hop_pst.onexit | not entered |
| `stategraphs/commonstates.lua#@799:19` | `hop_pre.onenter(inst)` | bishop hop_pre.onenter | not entered |
| `stategraphs/commonstates.lua#@818:15` | `hop_pre.ontimeout(inst)` | bishop hop_pre.ontimeout | not entered |
| `stategraphs/commonstates.lua#@833:17` | `function@833(inst)` | bishop hop_pre event animover | not entered |
| `stategraphs/commonstates.lua#@839:39` | `function@839(inst)` | bishop hop_pre event cancelhop | not entered |
| `stategraphs/commonstates.lua#@844:12` | `hop_pre.onexit(inst)` | bishop hop_pre.onexit | not entered |
| `stategraphs/commonstates.lua#hop_loop.onenter` | `hop_loop.onenter(inst, data)` | bishop hop_loop.onenter | not entered |
| `stategraphs/commonstates.lua#@883:50` | `function@883(inst)` | bishop hop_loop event done_embark_movement | not entered |
| `stategraphs/commonstates.lua#@888:39` | `function@888(inst)` | bishop hop_loop event cancelhop | not entered |
| `stategraphs/commonstates.lua#hop_loop.onexit` | `hop_loop.onexit(inst)` | bishop hop_loop.onexit | not entered |
| `stategraphs/commonstates.lua#@916:19` | `hop_pst.onenter(inst, data)` | bishop hop_pst.onenter | not entered |
| `stategraphs/commonstates.lua#@946:38` | `function@946(inst)` | bishop hop_pst event animover | not entered |
| `stategraphs/commonstates.lua#@953:12` | `hop_pst.onexit(inst)` | bishop hop_pst.onexit | not entered |
| `stategraphs/commonstates.lua#hop_pst_complete.onenter` | `hop_pst_complete.onenter(inst)` | bishop hop_pst_complete.onenter | not entered |
| `stategraphs/commonstates.lua#hop_cancelhop.onenter` | `hop_cancelhop.onenter(inst)` | bishop hop_cancelhop.onenter | not entered |
| `stategraphs/commonstates.lua#@1003:38` | `function@1003(inst)` | bishop hop_cancelhop event animover | not entered |
| `stategraphs/commonstates.lua#onunfreeze` | `onunfreeze(inst)` | bishop frozen event unfreeze<br>bishop thaw event unfreeze +2 | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onthaw` | `onthaw(inst)` | bishop frozen event onthaw<br>commonstates.lua:1285 onenterfrozenpst | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onenterfrozenpre` | `onenterfrozenpre(inst)` | commonstates.lua:1299 onenterfrozen | 1× (freeze); (#1) → — |
| `stategraphs/commonstates.lua#onenterfrozenpst` | `onenterfrozenpst(inst)` | commonstates.lua:1299 onenterfrozen | 1× (freeze); (#1) → — |
| `stategraphs/commonstates.lua#onenterfrozen` | `onenterfrozen(inst)` | bishop frozen.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onexitfrozen` | `onexitfrozen(inst)` | bishop frozen.onexit | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onenterthawpre` | `onenterthawpre(inst)` | commonstates.lua:1329 onenterthaw | 1× (freeze); (#1) → — |
| `stategraphs/commonstates.lua#onenterthawpst` | `onenterthawpst(inst)` | commonstates.lua:1329 onenterthaw | 1× (freeze); (#1) → — |
| `stategraphs/commonstates.lua#onenterthaw` | `onenterthaw(inst)` | bishop thaw.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onexitthaw` | `onexitthaw(inst)` | bishop thaw.onexit | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#electrocute.onenter` | `electrocute.onenter(inst, data)` | bishop electrocute.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#electrocute.ontimeout` | `electrocute.ontimeout(inst)` | bishop electrocute.ontimeout | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#electrocute.onexit` | `electrocute.onexit(inst)` | bishop electrocute.onexit | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#electrocute_pst.onenter` | `electrocute_pst.onenter(inst)` | bishop electrocute_pst.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@1600:19` | `death.onenter(inst)` | bishop death.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onsleepex` | `onsleepex(inst)` | bishop event gotosleep | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onwakeex` | `onwakeex(inst)` | bishop event onwakeup | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@1689:25` | `function@1689(inst)` | bishop stun_pst timeline 25<br>bishop wake timeline 14 | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#sleepexonanimover` | `sleepexonanimover(inst)` | bishop sleep event animover | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#sleepingexonanimover` | `sleepingexonanimover(inst)` | bishop sleeping event animover | not entered |
| `stategraphs/commonstates.lua#wakeexonanimover` | `wakeexonanimover(inst)` | bishop wake event animover | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@1727:19` | `sleep.onenter(inst)` | bishop sleep.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#sleep.onexit` | `sleep.onexit(inst)` | bishop sleep.onexit | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#sleeping.onenter` | `sleeping.onenter(inst)` | bishop sleeping.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#sleeping.onexit` | `sleeping.onexit(inst)` | bishop sleeping.onexit | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@1786:19` | `wake.onenter(inst)` | bishop wake.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onsink` | `onsink(inst, data)` | bishop event onsink | not entered |
| `stategraphs/commonstates.lua#DoWashAshore` | `DoWashAshore(inst, skip_splash)` | commonstates.lua:2135 sink.onenter<br>commonstates.lua:2173 function@2173 | not entered |
| `stategraphs/commonstates.lua#sink.onenter` | `sink.onenter(inst, data)` | bishop sink.onenter | not entered |
| `stategraphs/commonstates.lua#@2173:38` | `function@2173(inst)` | bishop sink event animover | not entered |
| `stategraphs/commonstates.lua#@2179:46` | `function@2179(inst)` | bishop sink event on_washed_ashore | not entered |
| `stategraphs/commonstates.lua#sink.onexit` | `sink.onexit(inst)` | bishop sink.onexit | not entered |
| `stategraphs/commonstates.lua#washed_ashore.onenter` | `washed_ashore.onenter(inst)` | bishop washed_ashore.onenter | not entered |
| `stategraphs/commonstates.lua#@2256:43` | `function@2256(inst)` | bishop washed_ashore event animqueueover | not entered |
| `stategraphs/commonstates.lua#washed_ashore.onexit` | `washed_ashore.onexit(inst)` | bishop washed_ashore.onexit | not entered |
| `stategraphs/commonstates.lua#onfallinvoid` | `onfallinvoid(inst, data)` | bishop event onfallinvoid | not entered |
| `stategraphs/commonstates.lua#DoVoidFall` | `DoVoidFall(inst, skip_vfx)` | commonstates.lua:2312 abyss_fall.onenter<br>commonstates.lua:2348 function@2348 | not entered |
| `stategraphs/commonstates.lua#abyss_fall.onenter` | `abyss_fall.onenter(inst, data)` | bishop abyss_fall.onenter | not entered |
| `stategraphs/commonstates.lua#@2348:38` | `function@2348(inst)` | bishop abyss_fall event animover | not entered |
| `stategraphs/commonstates.lua#@2354:44` | `function@2354(inst)` | bishop abyss_fall event on_void_arrive | not entered |
| `stategraphs/commonstates.lua#abyss_fall.onexit` | `abyss_fall.onexit(inst)` | bishop abyss_fall.onexit | not entered |
| `stategraphs/commonstates.lua#abyss_drop.onenter` | `abyss_drop.onenter(inst)` | bishop abyss_drop.onenter | not entered |
| `stategraphs/commonstates.lua#@2426:43` | `function@2426(inst)` | bishop abyss_drop event animqueueover | not entered |
| `stategraphs/commonstates.lua#abyss_drop.onexit` | `abyss_drop.onexit(inst)` | bishop abyss_drop.onexit | not entered |
| `stategraphs/SGbishop.lua#@17:27` | `function@17(inst, data)` | bishop event doattack | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#GetTargetingXZDir` | `GetTargetingXZDir(inst, target)` | SGbishop.lua:290 attack.onenter<br>SGbishop.lua:320 attack.onupdate | 107× (chase, attack-track, attack-near, …); (#1, player) → 6, 0, 0 |
| `stategraphs/SGbishop.lua#LerpTargetingXZDir` | `LerpTargetingXZDir(inst, xa, za, dira, xb, zb, dirb, k)` | SGbishop.lua:320 attack.onupdate | 98× (chase, attack-track, attack-near, …); (#1, 6, 0, 0, 6, 0, 0, 0.5) → 6, 0, 0 |
| `stategraphs/SGbishop.lua#SetHeadGlow` | `SetHeadGlow(inst, glow)` | SGbishop.lua:373 attack.onexit<br>SGbishop.lua:367 function@367 +2 | 17× (chase, attack-track, attack-near, …); (#1, true) → — |
| `stategraphs/SGbishop.lua#idle.onenter` | `idle.onenter(inst, playanim)` | bishop idle.onenter | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@117:33` | `function@117(inst)` | bishop idle timeline 1 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@122:29` | `function@122(inst)` | bishop idle event animover | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#idle.onexit` | `idle.onexit(inst)` | bishop idle.onexit | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#taunt.onenter` | `taunt.onenter(inst)` | bishop taunt.onenter | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@157:34` | `function@157(inst)` | bishop taunt timeline 19 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@158:19` | `function@158(inst)` | bishop taunt timeline 39 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@165:29` | `function@165(inst)` | bishop taunt event animover | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#taunt.onexit` | `taunt.onexit(inst)` | bishop taunt.onexit | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#ruinsrespawn.onenter` | `ruinsrespawn.onenter(inst)` | bishop ruinsrespawn.onenter | not entered |
| `stategraphs/SGbishop.lua#@192:27` | `function@192(inst)` | bishop ruinsrespawn timeline 0 | not entered |
| `stategraphs/SGbishop.lua#@197:29` | `function@197(inst)` | bishop ruinsrespawn event animover | not entered |
| `stategraphs/SGbishop.lua#hit.onenter` | `hit.onenter(inst)` | bishop hit.onenter | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@221:18` | `function@221(inst)` | bishop hit timeline 0 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@222:18` | `function@222(inst)` | bishop hit timeline 8 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@234:29` | `function@234(inst, data)` | bishop hit event doattack | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@243:29` | `function@243(inst)` | bishop hit event animover | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#attack.onenter` | `attack.onenter(inst, target)` | bishop attack.onenter | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#attack.onupdate` | `attack.onupdate(inst, dt)` | bishop attack.onupdate | 187× (chase, attack-track, attack-near, …); (#1, 0.033) → — |
| `stategraphs/SGbishop.lua#attack.ontimeout` | `attack.ontimeout(inst)` | bishop attack.ontimeout | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@366:18` | `function@366(inst)` | bishop attack timeline 0 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@367:18` | `function@367(inst)` | bishop attack timeline 2 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@368:18` | `function@368(inst)` | bishop attack timeline 6 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#attack.onexit` | `attack.onexit(inst)` | bishop attack.onexit | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#attack_shoot.onenter` | `attack_shoot.onenter(inst, pos)` | bishop attack_shoot.onenter | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@398:18` | `function@398(inst)` | bishop attack_shoot timeline 0 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@399:18` | `function@399(inst)` | bishop attack_shoot timeline 1 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@408:18` | `function@408(inst)` | bishop attack_shoot timeline 6 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@414:18` | `function@414(inst)` | bishop attack_shoot timeline 7 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@415:18` | `function@415(inst)` | bishop attack_shoot timeline 8 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@416:18` | `function@416(inst)` | bishop attack_shoot timeline 9 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@417:19` | `function@417(inst)` | bishop attack_shoot timeline 10 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@418:19` | `function@418(inst)` | bishop attack_shoot timeline 11 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@419:19` | `function@419(inst)` | bishop attack_shoot timeline 12 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@423:19` | `function@423(inst)` | bishop attack_shoot timeline 14 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@430:29` | `function@430(inst)` | bishop attack_shoot event animover | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#attack_shoot.onexit` | `attack_shoot.onexit(inst)` | bishop attack_shoot.onexit | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#stun_pre.onenter` | `stun_pre.onenter(inst)` | bishop stun_pre.onenter | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@460:18` | `function@460(inst)` | bishop stun_pre timeline 0 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@461:18` | `function@461(inst)` | bishop stun_pre timeline 6 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@470:29` | `function@470(inst)` | bishop stun_pre event animover | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#shock_to_stun.onenter` | `shock_to_stun.onenter(inst)` | bishop shock_to_stun.onenter | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@493:18` | `function@493(inst)` | bishop shock_to_stun timeline 1 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@494:18` | `function@494(inst)` | bishop shock_to_stun timeline 7 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@503:29` | `function@503(inst)` | bishop shock_to_stun event animover | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#stun_loop.onenter` | `stun_loop.onenter(inst, nohit)` | bishop stun_loop.onenter | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@526:18` | `function@526(inst)` | bishop stun_loop timeline 0 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@527:19` | `function@527(inst)` | bishop stun_loop timeline 12 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@530:19` | `function@530(inst)` | bishop stun_loop timeline 24 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@537:29` | `function@537(inst)` | bishop stun_loop event animover | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#stun_hit.onenter` | `stun_hit.onenter(inst)` | bishop stun_hit.onenter | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@562:18` | `function@562(inst)` | bishop stun_hit timeline 0 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@563:18` | `function@563(inst)` | bishop stun_hit timeline 6 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@575:29` | `function@575(inst)` | bishop stun_hit event animover | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#stun_pst.onenter` | `stun_pst.onenter(inst)` | bishop stun_pst.onenter | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@601:18` | `function@601(inst)` | bishop stun_pst timeline 6 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@602:18` | `function@602(inst)` | bishop stun_pst timeline 7 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@605:19` | `function@605(inst)` | bishop stun_pst timeline 14 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@611:19` | `function@611(inst)` | bishop stun_pst timeline 21 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@612:43` | `function@612(inst)` | bishop argument of CommonHandlers.OnNoSleepFrameEvent | 2× (electrocute, stun-hits); (#1) → — |
| `stategraphs/SGbishop.lua#@616:19` | `function@616(inst)` | bishop stun_pst timeline 30 | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@623:29` | `function@623(inst)` | bishop stun_pst event animover | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@638:17` | `function@638(inst)` | bishop walk timeline 0<br>bishop argument of CommonStates.AddWalkStates | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@641:17` | `function@641(inst)` | bishop walk timeline 7<br>bishop argument of CommonStates.AddWalkStates | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@645:18` | `function@645(inst)` | bishop walk timeline 19<br>bishop argument of CommonStates.AddWalkStates | not entered |
| `stategraphs/SGbishop.lua#@661:24` | `function@661(inst)` | bishop sleep timeline 11<br>bishop argument of CommonStates.AddSleepExStates | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@662:18` | `function@662(inst)` | bishop sleep timeline 23<br>bishop argument of CommonStates.AddSleepExStates | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@665:30` | `function@665(inst)` | bishop sleeping timeline 18<br>bishop argument of CommonStates.AddSleepExStates | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@669:42` | `function@669(inst)` | bishop argument of CommonStates.AddSleepExStates<br>bishop argument of CommonHandlers.OnNoSleepFrameEvent | 1× (sleep); (#1) → — |
| `stategraphs/SGbishop.lua#@673:18` | `function@673(inst)` | bishop wake timeline 20<br>bishop argument of CommonStates.AddSleepExStates | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#onsleep` | `onsleep(inst)` | bishop argument of CommonStates.AddSleepExStates | 1× (sleep); (#1) → — |
| `stategraphs/SGbishop.lua#@686:16` | `function@686(inst)` | bishop death timeline 0<br>bishop argument of CommonStates.AddDeathState | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@695:17` | `function@695(inst)` | bishop electrocute timeline 0<br>bishop argument of CommonStates.AddElectrocuteStates | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@699:17` | `function@699(inst)` | bishop electrocute_pst timeline 1<br>bishop argument of CommonStates.AddElectrocuteStates | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#loop` | `loop(inst)` | bishop argument of CommonStates.AddElectrocuteStates | 6× (attack-interrupted, electrocute, stun-electrocute, …); (#1) → — |
| `stategraphs/SGbishop.lua#pst` | `pst(inst)` | bishop argument of CommonStates.AddElectrocuteStates | 2× (electrocute, stun-electrocute); (#1) → — |
| `stategraphs/SGbishop.lua#loop_onenter` | `loop_onenter(inst)` | bishop argument of CommonStates.AddElectrocuteStates | 6× (attack-interrupted, electrocute, stun-electrocute, …); (#1) → — |
| `stategraphs/SGbishop.lua#loop_onexit` | `loop_onexit(inst)` | bishop argument of CommonStates.AddElectrocuteStates | 5× (attack-interrupted, electrocute, stun-electrocute, …); (#1) → — |
| `stategraphs/SGbishop.lua#pst_onenter` | `pst_onenter(inst)` | bishop argument of CommonStates.AddElectrocuteStates | 2× (electrocute, stun-electrocute); (#1) → — |
| `stategraphs/SGbishop.lua#pst_onexit` | `pst_onexit(inst)` | bishop electrocute_pst.onexit<br>bishop argument of CommonStates.AddElectrocuteStates | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#onanimover` | `onanimover(inst)` | bishop electrocute_pst event animover<br>bishop argument of CommonStates.AddElectrocuteStates | run as a graph callback or node visit |
| `stategraphs/SGbishop.lua#@762:17` | `function@762(inst)` | bishop hop_pst timeline 3<br>bishop argument of CommonStates.AddHopStates | not entered |
| `stategraphs/SGbishop.lua#pre_onenter` | `pre_onenter(inst)` | bishop argument of CommonStates.AddHopStates | not entered |
| `stategraphs/SGbishop.lua#pre_ontimeout` | `pre_ontimeout(inst)` | bishop argument of CommonStates.AddHopStates | not entered |

## Clips

All clips SGbishop plays are in the `bishop` bank with the facings the four-faced (`taunt`: six-faced) bishop needs.
`clipsNotInBank` lists only `crackle_hit` and `crackle_projection`, which `bishop_charge2_fx` plays from its own
bank `wx78_taser_blast_fx`; `shot_fx` is the beam's `bishop_attack` bank. `dynamicClips`: `idle`'s `playanim` (only
`washed_ashore`-like states pass one), the electrocute clips the replays run in both forms, and the hop clips.

## Not executed

`--unexecuted` lists the regions below. The first group is what the constructor scenarios alone do not run; the replays run
`Retarget`, `GetSavedRnd`, `CreateShotSegFx`, `DoClearShotFx`, `UpdateShotFx`, `OnShowShotDirty`, `StartShotFx` and
`OnRemoveEntity` (see the table above), and `OnUpdate`, `DisableHits`, `SetupCaster` of `bishop_charge.lua`. What no scenario
runs in the bishop's own files:

| Source | Reached when | Why not recorded |
| --- | --- | --- |
| bishopbrain 21–22 | `ShouldGoHome` with a target | `ChaseAndAttack` runs before it while there is a target |
| bishop 122–126 | the beam gets shorter within its five frames | `shotx`, `shotz` and the bishop do not move |
| bishop 168–169 | `showshot` turns false on a client | client net event |
| SGbishop 63–64 | the lerped point is the bishop's own position | exact floating point equality |
| SGbishop 71–74 | the lerped point is farther than 12 | both ends are within 12, so the point between them is too |
| SGbishop 103–109 | `idle` entered with a clip | only `ruinsrespawn` and other graphs do |
| SGbishop 184–201 | `ruinsrespawn` | not applicable: `bishop_nightmare`'s respawners |
| SGbishop 293–295 | `attack` entered with a reticule left | `attack`'s `onexit` clears it |
| SGbishop 645–649 | frame 19 of a 20-frame `walk` loop | the walk timeout restarts the state in the same tick; it runs when `walk` lasts longer |
| SGbishop 748–749 | an unstunned `electrocute_pst` ends | its `onenter` already went to `shock_to_stun` |
| SGbishop 762–780 | hopping | needs boats (`embarker`, `OnHop`) |

`commonstates.lua`'s hop, sink and void states need `drownable`, boats and the void. The behaviours' remaining branches are
their dead-target, platform and pathfinding cases. The recorder has no missing interface left for the bishop.

```text
prefabs/bishop.lua:55-57 function Retarget: local function Retarget(inst)
prefabs/bishop.lua:59-66 function GetSavedRnd: local function GetSavedRnd(inst, id)
prefabs/bishop.lua:68-91 function CreateShotSegFx: local function CreateShotSegFx(frame, scale)
prefabs/bishop.lua:93-98 function DoClearShotFx: local function DoClearShotFx(inst)
prefabs/bishop.lua:100-162 function UpdateShotFx: local function UpdateShotFx(inst)
prefabs/bishop.lua:164-171 function OnShowShotDirty: local function OnShowShotDirty(inst)
prefabs/bishop.lua:173-181 function StartShotFx: local function StartShotFx(inst, pos)
prefabs/bishop.lua:183-188 function OnRemoveEntity: local function OnRemoveEntity(inst)
prefabs/bishop.lua:312-317 function nightmare_common_postinit: local function nightmare_common_postinit(inst)
prefabs/bishop.lua:319-329 function nightmare_master_postinit: local function nightmare_master_postinit(inst)
prefabs/bishop.lua:333-337 function onruinsrespawn: local function onruinsrespawn(inst, respawner)
behaviours/avoidelectricfence.lua:1-3 function onelectrocute: local function onelectrocute(inst)
behaviours/avoidelectricfence.lua:13-16 function AvoidElectricFence._ctor: self.shocked_by_field = function(_, field)
behaviours/avoidelectricfence.lua:22-25 function AvoidElectricFence:OnStop: function AvoidElectricFence:OnStop()
behaviours/avoidelectricfence.lua:32-57 function AvoidElectricFence:GetRunAngle: function AvoidElectricFence:GetRunAngle(field)
behaviours/avoidelectricfence.lua:59-71 function AvoidElectricFence:Visit: function AvoidElectricFence:Visit()
behaviours/avoidelectricfence.lua:73-75 function AvoidElectricFence:__tostring: function AvoidElectricFence:__tostring()
behaviours/chaseandattack.lua:13-15 function ChaseAndAttack._ctor: self.onattackfn = function(inst)
behaviours/chaseandattack.lua:21-23 function ChaseAndAttack:__tostring: function ChaseAndAttack:__tostring()
behaviours/chaseandattack.lua:25-28 function ChaseAndAttack:OnStop: function ChaseAndAttack:OnStop()
behaviours/chaseandattack.lua:30-34 function ChaseAndAttack:OnAttackOther: function ChaseAndAttack:OnAttackOther()
behaviours/chaseandattack.lua:41-42 if in ChaseAndAttack:Visit: if combat.target == nil and self.findnewtargetfn ~= nil then
behaviours/chaseandattack.lua:56-59 if in ChaseAndAttack:Visit: if combat.target == nil or not combat.target.entity:IsValid() then
behaviours/chaseandattack.lua:60-63 elseif in ChaseAndAttack:Visit: elseif combat.target.components.health ~= nil and combat.target.components.health:IsDead() then
behaviours/chaseandattack.lua:74-80 if in ChaseAndAttack:Visit: if self.distance_from_ocean_target ~= nil and dsq > combat:CalcAttackRangeSq() and not combat.target:IsOnValidGround() then
behaviours/chaseandattack.lua:98-100 elseif in ChaseAndAttack:Visit: elseif self.startruntime == nil then
behaviours/chaseandattack.lua:104-108 if in ChaseAndAttack:Visit: if self.max_attacks ~= nil and self.numattacks >= self.max_attacks then
behaviours/chaseandattack.lua:109-114 elseif in ChaseAndAttack:Visit: elseif (self.give_up_dist ~= nil and dsq >= self.give_up_dist * self.give_up_dist)
behaviours/doaction.lua:11-13 function DoAction:OnFail: function DoAction:OnFail()
behaviours/doaction.lua:15-17 function DoAction:OnSucceed: function DoAction:OnSucceed()
behaviours/doaction.lua:27-31 function DoAction:Visit: action:AddFailAction(function()
behaviours/doaction.lua:32-36 function DoAction:Visit: action:AddSuccessAction(function()
behaviours/doaction.lua:40-41 else in DoAction:Visit: else
behaviours/doaction.lua:46-47 if in DoAction:Visit: if self.timeout and (GetTime() - self.time > self.timeout) then
behaviours/doaction.lua:51-52 if in DoAction:Visit: if self.pendingstatus then
behaviours/doaction.lua:53-54 elseif in DoAction:Visit: elseif not self.action:IsValid() then
behaviours/follow.lua:6-8 if in Follow._ctor: if type(min_dist) == "function" then
behaviours/follow.lua:13-15 if in Follow._ctor: if type(max_dist) == "function" then
behaviours/follow.lua:20-22 if in Follow._ctor: if type(target_dist) == "function" then
behaviours/follow.lua:40-41 if in Follow:EvaluateDistances: if self.min_dist_fn ~= nil then
behaviours/follow.lua:43-44 if in Follow:EvaluateDistances: if self.max_dist_fn ~= nil then
behaviours/follow.lua:46-47 if in Follow:EvaluateDistances: if self.target_dist_fn ~= nil then
behaviours/follow.lua:51-57 function Follow:DBString: function Follow:DBString()
behaviours/follow.lua:70-71 if in Follow:AreDifferentPlatforms: if self.inst.components.locomotor.allow_platform_hopping then
behaviours/follow.lua:94-96 if in Follow:Visit: if not on_different_platforms and dist_sq < self.min_dist * self.min_dist then
behaviours/follow.lua:102-103 if in Follow:Visit: if wasrunning then
behaviours/follow.lua:108-109 if in Follow:Visit: if wasrunning then
behaviours/follow.lua:115-122 if in Follow:Visit: if self.currenttarget == nil
behaviours/follow.lua:139-140 if in Follow:Visit: if different_platforms then
behaviours/follow.lua:144-145 else in Follow:Visit: else
behaviours/follow.lua:147-160 elseif in Follow:Visit: elseif self.action == "BACKOFF" then
behaviours/panic.lua:12-13 if in Panic:Visit: if GetTime() > self.waittime then
behaviours/standstill.lua:16-17 else in StandStill:Visit: else
behaviours/standstill.lua:25-26 else in StandStill:Visit: else
brains/bishopbrain.lua:21-22 if in GoHomeAction: if inst.components.combat:HasTarget() then
prefabs/bishop.lua:122-126 elseif in UpdateShotFx: elseif #inst._fx > num then
prefabs/bishop.lua:168-169 else in OnShowShotDirty: else
stategraphs/SGbishop.lua:63-64 if in LerpTargetingXZDir: if dx == 0 and dz == 0 then
stategraphs/SGbishop.lua:71-74 if in LerpTargetingXZDir: if dsq > MAX_TGT_RANGE_SQ then
stategraphs/SGbishop.lua:103-109 if in idle.onenter: if playanim then
stategraphs/SGbishop.lua:184-188 function ruinsrespawn.onenter: onenter = function(inst)
stategraphs/SGbishop.lua:192 function function@192: TimeEvent(0*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.soundpath .. "liedown") end ),
stategraphs/SGbishop.lua:197-201 function function@197: EventHandler("animover", function(inst)
stategraphs/SGbishop.lua:293-295 if in attack.onenter: if inst.targetingfx then
stategraphs/SGbishop.lua:645-649 function function@645: FrameEvent(19, function(inst)
stategraphs/SGbishop.lua:748-749 else in onanimover: else
stategraphs/SGbishop.lua:762-765 function function@762: FrameEvent(3, function(inst)
stategraphs/SGbishop.lua:774-776 function pre_onenter: pre_onenter = function(inst)
stategraphs/SGbishop.lua:778-780 function pre_ontimeout: pre_ontimeout = function(inst)
stategraphs/commonstates.lua:8-9 if in ClearStatusAilments: if inst.components.freezable and inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:11-12 if in ClearStatusAilments: if inst.components.pinnable and inst.components.pinnable:IsStuck() then
stategraphs/commonstates.lua:101-106 if in hit_recovery_delay: if was_projectile then
stategraphs/commonstates.lua:112-114 if in hit_recovery_delay: if was_projectile then
stategraphs/commonstates.lua:120-122 elseif in hit_recovery_delay: elseif inst._hitreact_count < max_hitreacts then
stategraphs/commonstates.lua:128-129 if in hit_recovery_delay: if skip_cooldown_fn ~= nil then
stategraphs/commonstates.lua:130-131 elseif in hit_recovery_delay: elseif combat then
stategraphs/commonstates.lua:132-133 else in hit_recovery_delay: else
stategraphs/commonstates.lua:137-138 if in hit_recovery_delay: if inst._hitreact_count ~= nil and not on_cooldown then
stategraphs/commonstates.lua:143-153 function electrocute_recovery_delay: local function electrocute_recovery_delay(inst)
stategraphs/commonstates.lua:164-172 if in update_electrocute_recovery_delay: if inst._electrocute_resist then
stategraphs/commonstates.lua:173-174 elseif in update_electrocute_recovery_delay: elseif inst:HasTag("epic") then
stategraphs/commonstates.lua:194-208 if in attack_can_electrocute: if data and data.stimuli == "electric" then
stategraphs/commonstates.lua:238-239 if in try_goto_electrocute_state: if inst:HasTag("creaturecorpse") and inst.sg:HasState("corpse_hit") then
stategraphs/commonstates.lua:250-251 elseif in try_goto_electrocute_state: elseif inst.sg:HasState("hit") then
stategraphs/commonstates.lua:252-253 else in try_goto_electrocute_state: else
stategraphs/commonstates.lua:257-269 if in try_goto_electrocute_state: if state ~= "electrocute" then
stategraphs/commonstates.lua:271-272 if in try_goto_electrocute_state: if ongotostatefn then
stategraphs/commonstates.lua:299-300 if in onattacked: if try_electrocute_onattacked(inst, data) then
stategraphs/commonstates.lua:373-374 if in ondeath: if use_corpse_state then
stategraphs/commonstates.lua:398-399 if in function@387: if can_run and (should_run or not can_walk) then
stategraphs/commonstates.lua:683-684 if in walk_start.onenter: if fns ~= nil and fns.startonenter ~= nil then -- this has to run before WalkForward so that startonenter has a chance to update the walk speed
stategraphs/commonstates.lua:688-689 else in walk_start.onenter: else
stategraphs/commonstates.lua:711-712 if in walk.onenter: if fns ~= nil and fns.walkonenter ~= nil then
stategraphs/commonstates.lua:737-738 if in walk_stop.onenter: if fns ~= nil and fns.endonenter ~= nil then
stategraphs/commonstates.lua:743-744 else in walk_stop.onenter: else
stategraphs/commonstates.lua:769-781 function function@769: function(inst)
stategraphs/commonstates.lua:784-788 function DoHopLandSound: local function DoHopLandSound(inst, land_sound)
stategraphs/commonstates.lua:799-814 function hop_pre.onenter: onenter = function(inst)
stategraphs/commonstates.lua:818-828 function hop_pre.ontimeout: ontimeout = function(inst)
stategraphs/commonstates.lua:833-838 function function@833: function(inst)
stategraphs/commonstates.lua:839-841 function function@839: EventHandler("cancelhop", function(inst)
stategraphs/commonstates.lua:844-857 function hop_pre.onexit: onexit = function(inst)
stategraphs/commonstates.lua:864-877 function hop_loop.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:883-887 function function@883: EventHandler("done_embark_movement", function(inst)
stategraphs/commonstates.lua:888-890 function function@888: EventHandler("cancelhop", function(inst)
stategraphs/commonstates.lua:893-909 function hop_loop.onexit: onexit = function(inst)
stategraphs/commonstates.lua:916-940 function hop_pst.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:946-950 function function@946: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:953-964 function hop_pst.onexit: onexit = function(inst)
stategraphs/commonstates.lua:971-985 function hop_pst_complete.onenter: onenter = function(inst)
stategraphs/commonstates.lua:994-1000 function hop_cancelhop.onenter: onenter = function(inst)
stategraphs/commonstates.lua:1003-1005 function function@1003: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:1290-1291 if in onenterfrozenpst: if inst.components.freezable == nil then
stategraphs/commonstates.lua:1292-1293 elseif in onenterfrozenpst: elseif inst.components.freezable:IsThawing() then
stategraphs/commonstates.lua:1294-1295 elseif in onenterfrozenpst: elseif not inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:1305-1306 if in onexitfrozen: if not inst.sg.statemem.thawing then
stategraphs/commonstates.lua:1324-1325 if in onenterthawpst: if inst.components.freezable == nil or not inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:1524-1525 if in electrocute.onenter: if inst.SoundEmitter and inst.sounds and inst.sounds.hit then
stategraphs/commonstates.lua:1553-1558 if in electrocute.onexit: if inst.sg.mem.burn_on_electrocute then
stategraphs/commonstates.lua:1608-1609 if in death.onenter: if fns ~= nil and fns.deathenter ~= nil then
stategraphs/commonstates.lua:1631-1636 if in onsleepex: if fallingreason ~= nil and inst.sg:HasStateTag("jumping") then
stategraphs/commonstates.lua:1690-1691 if in function@1689: if inst.sg.mem.sleeping and not (inst.components.health ~= nil and inst.components.health:IsDead()) then
stategraphs/commonstates.lua:1709-1714 function sleepingexonanimover: local function sleepingexonanimover(inst)
stategraphs/commonstates.lua:1745-1746 if in sleep.onexit: if not inst.sg.statemem.continuesleeping and inst.components.sleeper ~= nil and inst.components.sleeper:IsAsleep() then
stategraphs/commonstates.lua:1748-1749 if in sleep.onexit: if fns ~= nil and fns.onexitsleep ~= nil then
stategraphs/commonstates.lua:1760-1761 if in sleeping.onenter: if fns ~= nil and fns.onsleeping ~= nil then
stategraphs/commonstates.lua:1773-1774 if in sleeping.onexit: if not inst.sg.statemem.continuesleeping and inst.components.sleeper ~= nil and inst.components.sleeper:IsAsleep() then
stategraphs/commonstates.lua:1776-1777 if in sleeping.onexit: if fns ~= nil and fns.onexitsleeping ~= nil then
stategraphs/commonstates.lua:1791-1792 if in wake.onenter: if inst.components.sleeper ~= nil and inst.components.sleeper:IsAsleep() then
stategraphs/commonstates.lua:1794-1795 if in wake.onenter: if fns ~= nil and fns.onwake ~= nil then
stategraphs/commonstates.lua:2102-2106 function onsink: local function onsink(inst, data)
stategraphs/commonstates.lua:2112-2123 function DoWashAshore: local function DoWashAshore(inst, skip_splash)
stategraphs/commonstates.lua:2135-2167 function sink.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:2173-2177 function function@2173: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:2179-2185 function function@2179: EventHandler("on_washed_ashore", function(inst)
stategraphs/commonstates.lua:2188-2217 function sink.onexit: onexit = function(inst)
stategraphs/commonstates.lua:2224-2250 function washed_ashore.onenter: onenter = function(inst)
stategraphs/commonstates.lua:2256-2260 function function@2256: EventHandler("animqueueover", function(inst)
stategraphs/commonstates.lua:2263-2265 function washed_ashore.onexit: onexit = function(inst)
stategraphs/commonstates.lua:2274-2278 function onfallinvoid: local function onfallinvoid(inst, data)
stategraphs/commonstates.lua:2284-2300 function DoVoidFall: local function DoVoidFall(inst, skip_vfx)
stategraphs/commonstates.lua:2312-2342 function abyss_fall.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:2348-2352 function function@2348: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:2354-2360 function function@2354: EventHandler("on_void_arrive", function(inst)
stategraphs/commonstates.lua:2363-2392 function abyss_fall.onexit: onexit = function(inst)
stategraphs/commonstates.lua:2399-2420 function abyss_drop.onenter: onenter = function(inst)
stategraphs/commonstates.lua:2426-2430 function function@2426: EventHandler("animqueueover", function(inst)
stategraphs/commonstates.lua:2433-2435 function abyss_drop.onexit: onexit = function(inst)
```

## Port

`packages/prefab/src/bishop.ts`, `packages/prefab/src/bishop_charge.ts`, `packages/stategraphs/src/SGbishop.ts` and
`packages/brains/src/bishopbrain.ts` keep the Lua functions, names and parameter order, and read their numbers from the
schemas. `packages/prefab/tests/bishop.test.ts` replays every scenario above against them.

Deviations from the generated signatures:

- `CreateShotSegFx` is set on the instance by `fn`, since it spawns through the injected `world.spawnPrefab`.
- `CreateLightTail` returns the light-only entity `spawnLightEntity` makes, whose light has the source's offset.
- `ShowBase` and `fx2fn` take the world they spawn through.

Compared with the recordings:

- State changes, clips and their loops, sounds, attacks, sleep tests and brain targets.
- The order of `SetHeadGlow`, `reticulefn`, `CreateLightTail`, `KillFx`, `fx2fn`, `ShowBase`, `SetupCaster`,
  `StartShotFx` and `OnShowShotDirty` among the state changes and clips.
- Arguments and returns, call by call, of the functions in the test's `COMPARED`, except in `replay-chase`, where the
  bishop walks with the real physics and its points differ.

Timing: states are within one tick of Lua's and calls within two. Lua compares float sums of dt with a frame's time;
`stategraph.ts` uses an epsilon. Work due on the tick a state changes may run on one side only.

Not ported: `drownable` with the hop, sink and void states, `DynamicShadow`, the electrocute fx entity, `SetBloomEffectHandle`
on whole sprites, the client's net event listeners, and befriending through gears, which needs a `leader` on players.
`OnUpdate` runs once a rendered frame, so the hit's light flickers with the frame rate.
