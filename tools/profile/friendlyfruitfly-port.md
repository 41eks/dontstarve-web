# Friendly fruit fly Lua recording and port checklist

`prefabs/fruitfly.lua` registers `friendlyfruitfly` with `friendlyfn` (402), which shares `common` (56), `common_server`
(78), `SGfruitfly` and the bank `fruitfly` with the file's other prefabs. Its brain is
`brains/friendlyfruitflybrain.lua`. Not applicable: `lordfruitfly`, `fruitfly` and `fruitflyfruit`, whose own functions
the recordings do not run. The friendly fly has no skins, no child entities and no `OnSave`: `health` saves.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
python3 packages/prefab/scripts/import-rocks.py --prefab friendlyfruitfly --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab friendlyfruitfly --check
pnpm extract:lua --prefab friendlyfruitfly
pnpm extract:lua --prefab friendlyfruitfly --unexecuted
pnpm extract:lua --prefab friendlyfruitfly --declarations
pnpm extract:lua --prefab friendlyfruitfly --replay
pnpm extract:lua --prefab friendlyfruitfly --check
pnpm extract:lua --prefab friendlyfruitfly --scaffold friendlyfn --state-drafts
pnpm extract:lua --scaffold brains/friendlyfruitflybrain.lua --state-drafts
# One state, or any selector of the table below.
pnpm extract:lua --prefab friendlyfruitfly --scaffold "stategraphs/SGfruitfly.lua#State:plant_dance" --state-drafts
pnpm extract:lua --prefab friendlyfruitfly --scaffold "behaviours/findfarmplant.lua#FindFarmPlant:Visit" --state-drafts
```

## Constructor recordings

| Scenario | Records |
| --- | --- |
| `client` | Physics, shadow, four-faced, bank and build, scale .75, tags, the minimap icon and the floater |
| `master` | The components, `SGfruitfly`, the brain; `companion` added for a `fruitflyfruit` leader, removed on `stopfollowing` and not added for a player; the combat keeps no target |
| `master-seed` | A second sleeper test period, within 6 ± 2 |
| `master-night-near` | At night near the leader: sleeps, does not wake |
| `master-night-far` | At night away from the leader: does not sleep, wakes |
| `master-day` | By day: does not sleep, wakes |

## Replays

Ticks are 1/30 s from the replay's start, in `taunt`. Entities do not move unless a step moves them; `name@x` is an
entity's distance along x. Every operation, argument and return value is in
[the snapshot](snapshots/friendlyfruitfly.json); `--replay` prints it. The brain visits, their results and targets are
its `visit` operations.

| Replay | Entities | Input | States | Clips | Sounds | Actions | Function calls |
| --- | --- | --- | --- | --- | --- | --- | --- |
| wander | — | advance 60; animationDone animqueueover; advance 2; advance 22; animationDone animover; advance 100 | taunt@0, idle@61, walk_start@78, walk@85, walk@125, walk@165, walk_stop@184 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play walk_pre@78, Play walk_loop loop@85, Play walk_loop loop@125, Play walk_loop loop@165, Play walk_pst@184 | hit@0, LP@61 | — | 387 |
| bored | — | advance 60; animationDone animqueueover; advance 2; advance 37; random 0.01; animationDone animover; advance 22; random 0.5; animationDone animover; advance 37; animationDone animover; advance 2 | taunt@0, idle@61, bored@100, idle@122, idle@159 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play spin@100, Play idle@122, Play idle@159 | hit@0, LP@61 | — | 4 |
| tend | crop@0.05 | advance 85; advance 11; animationDone animover; advance 10 | taunt@0, plant_dance@1, plant_dance_pst@79, idle@97 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play plant_dance_pre@1, Push plant_dance_loop loop@1, Play plant_dance_pst@79, Play idle@97 | hit@0, LP@1 | actionIntent@1, actionCommit@79, TendTo@79, actionResult@79, actionResult@97 | 388 |
| tend-no-growable | crop@0.05 | advance 85 | taunt@0, plant_dance@1, plant_dance_pst@79 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play plant_dance_pre@1, Push plant_dance_loop loop@1, Play plant_dance_pst@79 | hit@0, LP@1 | actionIntent@1, actionCommit@79, TendTo@79, actionResult@79 | 309 |
| no-crop | happy@1, seed@2, weed@3, far@21 | advance 40 | taunt@0 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0 | hit@0 | — | 155 |
| tend-removed | crop@0.05 | advance 30; removeTarget crop; advance 55 | taunt@0, plant_dance@1, plant_dance_pst@79 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play plant_dance_pre@1, Push plant_dance_loop loop@1, Play plant_dance_pst@79 | hit@0, LP@1 | actionIntent@1, actionCommit@79, actionResult@79 | 266 |
| crop-far-from-leader | crop@-8, fruit@14 | advance 60; animationDone animqueueover; advance 2; advance 6; animationDone animover; advance 20 | taunt@0, idle@61, walk_start@61, walk@69 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play walk_pre@61, Play walk_loop loop@69 | hit@0, LP@61 | — | 226 |
| follow | fruit@12 | advance 60; animationDone animqueueover; advance 2; advance 6; animationDone animover; advance 10; moveTarget [fruit,3,0,0]; advance 16; animationDone animover; advance 20 | taunt@0, idle@61, walk_start@61, walk@69, walk_stop@82 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play walk_pre@61, Play walk_loop loop@69, Play walk_pst@82 | hit@0, LP@61 | — | 245 |
| face | fruit@5 | advance 60; animationDone animqueueover; advance 2; advance 20; removeTarget fruit; advance 20 | taunt@0, idle@61 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61 | hit@0, LP@61 | — | 210 |
| haunt-panic | — | advance 60; animationDone animqueueover; advance 2; advance 6; animationDone animover; advance 20 | taunt@0, idle@61, walk_start@61, walk@69 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play walk_pre@61, Play walk_loop loop@69 | hit@0, LP@61 | — | 85 |
| sleep | — | advance 60; animationDone animqueueover; advance 2; event gotosleep; advance 31; animationDone animover; advance 54; animationDone animover; advance 5; event onwakeup; advance 38; animationDone animover; advance 2 | taunt@0, idle@61, sleep@63, sleeping@94, sleeping@148, wake@153, idle@191 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play sleep_pre@63, Play sleep_loop@94, Play sleep_loop@148, Play sleep_pst@153, Play idle@191 | hit@0, LP@61, kill flap@95, LP@129, sleep@129, kill flap@149, LP@191 | — | 8 |
| freeze | — | advance 60; animationDone animqueueover; advance 2; event freeze; advance 3; event onthaw; advance 3; event unfreeze; advance 16; animationDone animover; advance 2 | taunt@0, idle@61, frozen@63, thaw@66, hit@69, idle@85 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play frozen loop@63, Play frozen_loop_pst loop@66, Play hit@69, Play idle@85 | hit@0, LP@61, freezecreature@63, freezethaw@66, kill thawing@69, hit@70 | — | 14 |
| hit-electrocute | — | advance 60; animationDone animqueueover; advance 2; event attacked data {damage:10}; advance 16; animationDone animover; advance 2; event electrocute data {}; advance 23; animationDone animover; advance 2 | taunt@0, idle@61, hit@63, idle@79, electrocute@81, electrocute_pst@94, idle@104 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play hit@63, Play idle@79, Play shock_loop loop@81, Play shock_pst@94, Play idle@104 | hit@0, LP@61, hit@64 | — | 14 |
| death | — | advance 60; animationDone animqueueover; advance 2; event death data {cause:unknown}; advance 25; animationDone animover; advance 2 | taunt@0, idle@61, death@63 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play death@63 | hit@0, LP@61, die@64, kill flap@74, die@81 | — | 4 |

`tend`'s `actionResult@97` is `plant_dance_pst`'s second `PerformBufferedAction` (130), which has no action left.
`haunt-panic` starts already panicked: its setup runs the hauntable callback.

## Declared functions

The scaffold column is the selector for `--prefab friendlyfruitfly --scaffold`. The last column counts the recorded calls,
names their replays and shows the first call's arguments and returned values. The functions of `commonstates.lua` and of
the behaviours other ports already use (`avoidelectricfence`, `faceentity`, `follow`, `panic`, `wander`) are in
`--declarations`.

| Selector | Function | Referenced by | Replay calls |
| --- | --- | --- | --- |
| `behaviours/findfarmplant.lua#@5:38` | `FindFarmPlant._ctor(self, inst, action, wantsstressed, getfollowposfn, validplantfn)` | brain tree 1.3 FindFarmPlant<br>constructed by brains/friendlyfruitflybrain.lua:35 FriendlyFruitFlyBrain:OnStart | 9× (wander, tend, tend-no-growable, …); ({…}, 1, {…}, true, {…}, {…}) → — |
| `behaviours/findfarmplant.lua#IsNearFollowPos` | `IsNearFollowPos(self, plant)` | behaviours/findfarmplant.lua:24 FindFarmPlant:Visit<br>behaviours/findfarmplant.lua:51 FindFarmPlant:PickTarget | 217× (tend, tend-no-growable, no-crop, …); ({…}, crop) → true |
| `behaviours/findfarmplant.lua#FindFarmPlant:DBString` | `FindFarmPlant:DBString()` method | brain tree 1.3 FindFarmPlant<br>constructed by brains/friendlyfruitflybrain.lua:35 FriendlyFruitFlyBrain:OnStart | not entered |
| `behaviours/findfarmplant.lua#FindFarmPlant:Visit` | `FindFarmPlant:Visit()` method | brain tree 1.3 FindFarmPlant<br>constructed by brains/friendlyfruitflybrain.lua:35 FriendlyFruitFlyBrain:OnStart | run as a graph callback or node visit |
| `behaviours/findfarmplant.lua#FindFarmPlant:PickTarget` | `FindFarmPlant:PickTarget()` method | brain tree 1.3 FindFarmPlant<br>constructed by brains/friendlyfruitflybrain.lua:35 FriendlyFruitFlyBrain:OnStart +1 | 82× (wander, tend, tend-no-growable, …); ({…}) → — |
| `brains/braincommon.lua#ShouldTriggerPanic` | `ShouldTriggerPanic(inst)` | brains/braincommon.lua:92 BrainCommon.PanicTrigger | 134× (wander, tend, tend-no-growable, …); (1) → {…} |
| `brains/braincommon.lua#BrainCommon.PanicTrigger` | `BrainCommon.PanicTrigger(inst)` | brain tree 1.1 BrainCommon.PanicTrigger | 9× (wander, tend, tend-no-growable, …); (1) → {…} |
| `brains/braincommon.lua#ShouldAvoidElectricFence` | `ShouldAvoidElectricFence(inst)` | brains/braincommon.lua:104 BrainCommon.ElectricFencePanicTrigger | 103× (wander, tend, tend-no-growable, …); (1) → false |
| `brains/braincommon.lua#BrainCommon.ElectricFencePanicTrigger` | `BrainCommon.ElectricFencePanicTrigger(inst)` | brain tree 1.2 BrainCommon.ElectricFencePanicTrigger | 9× (wander, tend, tend-no-growable, …); (1) → {…} |
| `brains/friendlyfruitflybrain.lua#GetLeader` | `GetLeader(inst)` | brain GetLeader<br>brains/friendlyfruitflybrain.lua:17 GetFaceTargetFn +4 | 442× (wander, tend, tend-no-growable, …); (1) → {…} |
| `brains/friendlyfruitflybrain.lua#GetFaceTargetFn` | `GetFaceTargetFn(inst)` | brain GetFaceTargetFn<br>brain tree 1.5 FaceEntity argument 2 +1 | 44× (wander, tend, tend-no-growable, …); (1) → {…} |
| `brains/friendlyfruitflybrain.lua#KeepFaceTargetFn` | `KeepFaceTargetFn(inst, target)` | brain KeepFaceTargetFn<br>brain tree 1.5 FaceEntity argument 3 +1 | 30× (follow, face); (1, fruit) → true |
| `brains/friendlyfruitflybrain.lua#GetFollowPos` | `GetFollowPos(inst)` | brain GetFollowPos<br>brain tree 1.3 FindFarmPlant argument 4 +2 | 268× (wander, tend, tend-no-growable, …); (1) → {…} |
| `brains/friendlyfruitflybrain.lua#FriendlyFruitFlyBrain:OnStart` | `FriendlyFruitFlyBrain:OnStart()` method | brain FriendlyFruitFlyBrain:OnStart | 9× (wander, tend, tend-no-growable, …); ({…}) → — |
| `brains/friendlyfruitflybrain.lua#@42:27` | `function@42()` | brain tree 1.4 Follow argument 2 | 100× (wander, tend, tend-no-growable, …); () → {…} |
| `ocean_util.lua#LandFlyingCreature` | `LandFlyingCreature(creature)` | fruitfly death timeline 10 | 3× (sleep, freeze); (1) → — |
| `stategraphs/SGfruitfly.lua#@7:3` | `function@7(inst)` | fruitfly ActionHandler ACTIONS.ATTACKPLANT state | not entered |
| `stategraphs/SGfruitfly.lua#@11:3` | `function@11(inst)` | fruitfly ActionHandler ACTIONS.PLANTWEED state | not entered |
| `stategraphs/SGfruitfly.lua#StartFlap` | `StartFlap(inst)` | SGfruitfly.lua:289 function@289<br>SGfruitfly.lua:83 bored.onenter +16 | 40× (wander, bored, tend, …); (1) → — |
| `stategraphs/SGfruitfly.lua#StopFlap` | `StopFlap(inst)` | SGfruitfly.lua:297 function@297<br>SGfruitfly.lua:313 function@313 | 3× (sleep, death); (1) → — |
| `stategraphs/SGfruitfly.lua#SpawnFruitFly` | `SpawnFruitFly(inst)` | SGfruitfly.lua:249 function@249 | not entered |
| `stategraphs/SGfruitfly.lua#idle.onenter` | `idle.onenter(inst)` | fruitfly idle.onenter | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@70:29` | `function@70(inst)` | fruitfly idle event animover | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#bored.onenter` | `bored.onenter(inst)` | fruitfly bored.onenter | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@91:29` | `function@91(inst)` | fruitfly bored event animover | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#plant_dance.onenter` | `plant_dance.onenter(inst)` | fruitfly plant_dance.onenter | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#plant_dance.onexit` | `plant_dance.onexit(inst)` | fruitfly plant_dance.onexit | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@111:27` | `function@111(inst)` | fruitfly plant_dance timeline 77 | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#plant_dance_pst.onenter` | `plant_dance_pst.onenter(inst)` | fruitfly plant_dance_pst.onenter | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@129:38` | `function@129(inst)` | fruitfly plant_dance_pst event animover | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#plant_attack.onenter` | `plant_attack.onenter(inst)` | fruitfly plant_attack.onenter | not entered |
| `stategraphs/SGfruitfly.lua#@148:25` | `function@148(inst)` | fruitfly plant_attack timeline 12 | not entered |
| `stategraphs/SGfruitfly.lua#@149:25` | `function@149(inst)` | fruitfly plant_attack timeline 16 | not entered |
| `stategraphs/SGfruitfly.lua#@150:25` | `function@150(inst)` | fruitfly plant_attack timeline 20 | not entered |
| `stategraphs/SGfruitfly.lua#@151:27` | `function@151(inst)` | fruitfly plant_attack timeline 37 | not entered |
| `stategraphs/SGfruitfly.lua#plant_attack_minion.onenter` | `plant_attack_minion.onenter(inst)` | fruitfly plant_attack_minion.onenter | not entered |
| `stategraphs/SGfruitfly.lua#@172:25` | `function@172(inst)` | fruitfly plant_attack_minion timeline 12 | not entered |
| `stategraphs/SGfruitfly.lua#@173:25` | `function@173(inst)` | fruitfly plant_attack_minion timeline 16 | not entered |
| `stategraphs/SGfruitfly.lua#@174:25` | `function@174(inst)` | fruitfly plant_attack_minion timeline 20 | not entered |
| `stategraphs/SGfruitfly.lua#@175:25` | `function@175(inst)` | fruitfly plant_attack_minion timeline 38 | not entered |
| `stategraphs/SGfruitfly.lua#@176:25` | `function@176(inst)` | fruitfly plant_attack_minion timeline 42 | not entered |
| `stategraphs/SGfruitfly.lua#@177:25` | `function@177(inst)` | fruitfly plant_attack_minion timeline 46 | not entered |
| `stategraphs/SGfruitfly.lua#@178:25` | `function@178(inst)` | fruitfly plant_attack_minion timeline 63 | not entered |
| `stategraphs/SGfruitfly.lua#plant_attack_pst.onenter` | `plant_attack_pst.onenter(inst)` | fruitfly plant_attack_pst.onenter | not entered |
| `stategraphs/SGfruitfly.lua#@198:38` | `function@198(inst)` | fruitfly plant_attack_pst event animover | not entered |
| `stategraphs/SGfruitfly.lua#land.onenter` | `land.onenter(inst)` | fruitfly land.onenter | not entered |
| `stategraphs/SGfruitfly.lua#land.onupdate` | `land.onupdate(inst)` | fruitfly land.onupdate | not entered |
| `stategraphs/SGfruitfly.lua#land.onexit` | `land.onexit(inst)` | fruitfly land.onexit | not entered |
| `stategraphs/SGfruitfly.lua#buzz.onenter` | `buzz.onenter(inst)` | fruitfly buzz.onenter | not entered |
| `stategraphs/SGfruitfly.lua#@249:36` | `function@249(inst)` | fruitfly buzz timeline 32 | not entered |
| `stategraphs/SGfruitfly.lua#@256:43` | `function@256(inst)` | fruitfly buzz event animqueueover | not entered |
| `stategraphs/SGfruitfly.lua#taunt.onenter` | `taunt.onenter(inst)` | fruitfly taunt.onenter | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@274:43` | `function@274(inst)` | fruitfly taunt event animqueueover | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@284:16` | `function@284(inst)` | fruitfly hit timeline 0<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@285:16` | `function@285(inst)` | fruitfly hit timeline 0<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@289:16` | `function@289(inst)` | fruitfly attack timeline 0<br>fruitfly argument of CommonStates.AddCombatStates | not entered |
| `stategraphs/SGfruitfly.lua#@290:29` | `function@290(inst)` | fruitfly attack timeline 8<br>fruitfly argument of CommonStates.AddCombatStates | not entered |
| `stategraphs/SGfruitfly.lua#@291:23` | `function@291(inst)` | fruitfly attack timeline 7<br>fruitfly argument of CommonStates.AddCombatStates | not entered |
| `stategraphs/SGfruitfly.lua#@295:16` | `function@295(inst)` | fruitfly death timeline 0<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@296:16` | `function@296(inst)` | fruitfly death timeline 0<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@297:24` | `function@297(inst)` | fruitfly death timeline 10<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@299:24` | `function@299(inst)` | fruitfly death timeline 18<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@304:32` | `function@304(inst)` | fruitfly walk_start timeline 0<br>fruitfly argument of CommonStates.AddWalkStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@305:31` | `function@305(inst)` | fruitfly walk timeline 0<br>fruitfly argument of CommonStates.AddWalkStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@306:30` | `function@306(inst)` | fruitfly walk_stop timeline 0<br>fruitfly argument of CommonStates.AddWalkStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@310:32` | `function@310(inst)` | fruitfly sleep timeline 0<br>fruitfly argument of CommonStates.AddSleepStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@313:24` | `function@313(inst)` | fruitfly sleeping timeline 0<br>fruitfly argument of CommonStates.AddSleepStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@314:25` | `function@314(inst)` | fruitfly sleeping timeline 35<br>fruitfly argument of CommonStates.AddSleepStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@315:25` | `function@315(inst)` | fruitfly sleeping timeline 35<br>fruitfly argument of CommonStates.AddSleepStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@317:30` | `function@317(inst)` | fruitfly argument of CommonStates.AddSleepStates | not entered |

## Clips

Every clip the friendly fly plays is in the bank `fruitfly` with four facings. `dynamicClips` is empty. `clipsNotInBank`
holds `idle_dead`, which `OnLoseChild` (480) plays on the `fruitflyfruit`, whose bank is another one: not applicable.

## Not executed

| Source | Reached when | Why not recorded |
| --- | --- | --- |
| fruitfly.lua, all but `friendlyfn` and what it calls | another prefab of the file | not applicable |
| SGfruitfly 7–13, 39–54, 139–256 | `ATTACKPLANT`, `PLANTWEED`, `land` and `buzz` | not applicable: lordfruitfly and fruitfly |
| SGfruitfly 289–291, commonstates 349–357, 1420–1430 | `doattack` | the friendly fly never has a target, so nothing pushes it |
| SGfruitfly 317 | — | dead code: `AddSleepStates` reads `waketimeline`, not `endtimeline` |
| follow.lua, back off | the leader is nearer than 0 | `MIN_FOLLOW_DIST` is 0 |
| wander.lua, far from home; avoidelectricfence.lua | the shared behaviours' other callers | covered by their own ports |

The recorder has no missing interface left for the friendly fly.

```text
prefabs/fruitfly.lua:39-49 function pickseed: local function pickseed()
prefabs/fruitfly.lua:97-101 function OnLoad: local function OnLoad(inst, data)
prefabs/fruitfly.lua:103-107 function OnSave: local function OnSave(inst)
prefabs/fruitfly.lua:109-119 function LordLootSetupFunction: local function LordLootSetupFunction(lootdropper)
prefabs/fruitfly.lua:121-126 function KeepTargetFn: local function KeepTargetFn(inst, target)
prefabs/fruitfly.lua:130-133 function RetargetFn: local function RetargetFn(inst)
prefabs/fruitfly.lua:135-143 function OnAttacked: local function OnAttacked(inst, data)
prefabs/fruitfly.lua:145-147 function OnDead: local function OnDead()
prefabs/fruitfly.lua:149-152 function RememberKnownLocation: local function RememberKnownLocation(inst)
prefabs/fruitfly.lua:154-156 function ShouldSleep: local function ShouldSleep(inst)
prefabs/fruitfly.lua:158-160 function ShouldWake: local function ShouldWake(inst)
prefabs/fruitfly.lua:162-171 function NumFruitFliesToSpawn: local function NumFruitFliesToSpawn(inst)
prefabs/fruitfly.lua:173-183 function IsTargetedByOther: local function IsTargetedByOther(inst, self, target)
prefabs/fruitfly.lua:197-270 function fn: local function fn()
prefabs/fruitfly.lua:272-274 function CanTargetAndAttack: local function CanTargetAndAttack(inst)
prefabs/fruitfly.lua:276-278 function ShouldKeepTarget: local function ShouldKeepTarget(inst, target)
prefabs/fruitfly.lua:280-282 function MiniRetargetFn: local function MiniRetargetFn(inst)
prefabs/fruitfly.lua:284-288 function MiniOnAttacked: local function MiniOnAttacked(inst, data)
prefabs/fruitfly.lua:290-293 function LootSetupFunction: local function LootSetupFunction(lootdropper)
prefabs/fruitfly.lua:301-367 function minifn: local function minifn()
prefabs/fruitfly.lua:471-504 function OnLoseChild: local function OnLoseChild(inst, child)
prefabs/fruitfly.lua:506-508 function getstatus: local function getstatus(inst)
prefabs/fruitfly.lua:510-514 function OnPreLoad: local function OnPreLoad(inst, data)
prefabs/fruitfly.lua:516-518 function OnSave: local function OnSave(inst, data)
prefabs/fruitfly.lua:520-529 function SpawnFriendlyFruitFly: local function SpawnFriendlyFruitFly(inst)
prefabs/fruitfly.lua:531-542 function OnInit: local function OnInit(inst)
prefabs/fruitfly.lua:544-583 function fruitfn: local function fruitfn()
behaviours/avoidelectricfence.lua:1-3 function onelectrocute: local function onelectrocute(inst)
behaviours/avoidelectricfence.lua:13-16 function AvoidElectricFence._ctor: self.shocked_by_field = function(_, field)
behaviours/avoidelectricfence.lua:22-25 function AvoidElectricFence:OnStop: function AvoidElectricFence:OnStop()
behaviours/avoidelectricfence.lua:32-57 function AvoidElectricFence:GetRunAngle: function AvoidElectricFence:GetRunAngle(field)
behaviours/avoidelectricfence.lua:59-71 function AvoidElectricFence:Visit: function AvoidElectricFence:Visit()
behaviours/avoidelectricfence.lua:73-75 function AvoidElectricFence:__tostring: function AvoidElectricFence:__tostring()
behaviours/faceentity.lua:35-40 if in FaceEntity:Visit: if self.inst.sg:HasStateTag("idle") and not self.inst.sg:HasStateTag("alert") and self.inst.sg.sg.states.alert then
behaviours/faceentity.lua:43-45 if in FaceEntity:Visit: if self.timeout ~= nil and GetTime() - self.starttime > self.timeout then
behaviours/findfarmplant.lua:20-22 function FindFarmPlant:DBString: function FindFarmPlant:DBString()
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
behaviours/wander.lua:36-37 if in Wander._ctor: if self.times.minwaittime <= 0 and self.times.randwaittime <= 0 then
behaviours/wander.lua:50-51 if in Wander:Visit: if not self.walking and self:IsFarFromHome() then
behaviours/wander.lua:64-65 if in Wander:Visit: if not self.inst.components.locomotor:WantsToMoveForward() then
behaviours/wander.lua:72-74 function tostring_float: local function tostring_float(f)
behaviours/wander.lua:76-84 function Wander:DBString: function Wander:DBString()
behaviours/wander.lua:116-119 if in Wander:PickNewDirection: if self.far_from_home then
behaviours/wander.lua:127-129 if in Wander:PickNewDirection: if self.setdirectionFn then
behaviours/wander.lua:138-147 if in Wander:PickNewDirection: if self.inst.components.locomotor:IsAquatic() then
behaviours/wander.lua:150-154 if in Wander:PickNewDirection: if self.ignore_walls then
behaviours/wander.lua:160-165 if in Wander:PickNewDirection: if not check_angle then
behaviours/wander.lua:172-174 if in Wander:PickNewDirection: if self.setdirectionFn then
behaviours/wander.lua:186-187 else in Wander:PickNewDirection: else
prefabs/fruitfly.lua:162-171 function NumFruitFliesToSpawn: local function NumFruitFliesToSpawn(inst)
stategraphs/SGfruitfly.lua:7-9 function function@7: function(inst)
stategraphs/SGfruitfly.lua:11-13 function function@11: function(inst)
stategraphs/SGfruitfly.lua:39-54 function SpawnFruitFly: local function SpawnFruitFly(inst)
stategraphs/SGfruitfly.lua:139-144 function plant_attack.onenter: onenter = function(inst)
stategraphs/SGfruitfly.lua:148 function function@148: TimeEvent(12*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.spin) end),
stategraphs/SGfruitfly.lua:149 function function@149: TimeEvent(16*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.plant_attack) end),
stategraphs/SGfruitfly.lua:150 function function@150: TimeEvent(20*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.plant_attack) end),
stategraphs/SGfruitfly.lua:151-155 function function@151: TimeEvent(37 * FRAMES, function(inst)
stategraphs/SGfruitfly.lua:163-168 function plant_attack_minion.onenter: onenter = function(inst)
stategraphs/SGfruitfly.lua:172 function function@172: TimeEvent(12*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.spin) end),
stategraphs/SGfruitfly.lua:173 function function@173: TimeEvent(16*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.plant_attack) end),
stategraphs/SGfruitfly.lua:174 function function@174: TimeEvent(20*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.plant_attack) end),
stategraphs/SGfruitfly.lua:175 function function@175: TimeEvent(38*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.spin) end),
stategraphs/SGfruitfly.lua:176 function function@176: TimeEvent(42*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.plant_attack) end),
stategraphs/SGfruitfly.lua:177 function function@177: TimeEvent(46*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.plant_attack) end),
stategraphs/SGfruitfly.lua:178-182 function function@178: TimeEvent(63*FRAMES, function(inst)
stategraphs/SGfruitfly.lua:190-194 function plant_attack_pst.onenter: onenter = function(inst)
stategraphs/SGfruitfly.lua:198-200 function function@198: EventHandler("animover", function(inst)
stategraphs/SGfruitfly.lua:207-212 function land.onenter: onenter = function(inst)
stategraphs/SGfruitfly.lua:214-224 function land.onupdate: onupdate = function(inst)
stategraphs/SGfruitfly.lua:226-232 function land.onexit: onexit = function(inst)
stategraphs/SGfruitfly.lua:238-245 function buzz.onenter: onenter = function(inst)
stategraphs/SGfruitfly.lua:249-251 function function@249: TimeEvent(32 * FRAMES, function(inst)
stategraphs/SGfruitfly.lua:256 function function@256: EventHandler("animqueueover", function(inst) inst.sg:GoToState("idle") end),
stategraphs/SGfruitfly.lua:289 function function@289: TimeEvent(0, function(inst) StartFlap(inst) end),
stategraphs/SGfruitfly.lua:290 function function@290: TimeEvent(8*FRAMES, function(inst) inst.components.combat:DoAttack(inst.sg.statemem.target) end),
stategraphs/SGfruitfly.lua:291 function function@291: TimeEvent(7*FRAMES, function(inst)	inst.SoundEmitter:PlaySound(inst.sounds.attack) end), --fruitfly only.
stategraphs/SGfruitfly.lua:317 function function@317: endtimeline = {TimeEvent(0, function(inst) StartFlap(inst) end)},
stategraphs/commonstates.lua:8-9 if in ClearStatusAilments: if inst.components.freezable and inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:11-12 if in ClearStatusAilments: if inst.components.pinnable and inst.components.pinnable:IsStuck() then
stategraphs/commonstates.lua:32-37 if in onsleep: if fallingreason ~= nil and inst.sg:HasStateTag("jumping") then
stategraphs/commonstates.lua:101-106 if in hit_recovery_delay: if was_projectile then
stategraphs/commonstates.lua:109-134 if in hit_recovery_delay: if (inst._last_hitreact_time ~= nil and inst._last_hitreact_time + delaytime >= GetTime()) then	-- is hit react is on cooldown?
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
stategraphs/commonstates.lua:349-357 function onattack: local function onattack(inst)
stategraphs/commonstates.lua:373-374 if in ondeath: if use_corpse_state then
stategraphs/commonstates.lua:398-399 if in function@387: if can_run and (should_run or not can_walk) then
stategraphs/commonstates.lua:683-684 if in walk_start.onenter: if fns ~= nil and fns.startonenter ~= nil then -- this has to run before WalkForward so that startonenter has a chance to update the walk speed
stategraphs/commonstates.lua:686-687 if in walk_start.onenter: if delaystart then
stategraphs/commonstates.lua:711-712 if in walk.onenter: if fns ~= nil and fns.walkonenter ~= nil then
stategraphs/commonstates.lua:737-738 if in walk_stop.onenter: if fns ~= nil and fns.endonenter ~= nil then
stategraphs/commonstates.lua:741-742 if in walk_stop.onenter: if softstop == true or (type(softstop) == "function" and softstop(inst)) then
stategraphs/commonstates.lua:1249-1250 if in wake.onenter: if inst.components.sleeper ~= nil and inst.components.sleeper:IsAsleep() then
stategraphs/commonstates.lua:1290-1291 if in onenterfrozenpst: if inst.components.freezable == nil then
stategraphs/commonstates.lua:1292-1293 elseif in onenterfrozenpst: elseif inst.components.freezable:IsThawing() then
stategraphs/commonstates.lua:1294-1295 elseif in onenterfrozenpst: elseif not inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:1305-1306 if in onexitfrozen: if not inst.sg.statemem.thawing then
stategraphs/commonstates.lua:1324-1325 if in onenterthawpst: if inst.components.freezable == nil or not inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:1401-1402 if in hit.onenter: if inst.SoundEmitter ~= nil and inst.sounds ~= nil and inst.sounds.hit ~= nil then
stategraphs/commonstates.lua:1420-1430 function attack.onenter: onenter = function(inst, target)
stategraphs/commonstates.lua:1454-1455 if in death.onenter: if fns ~= nil and fns.deathenter ~= nil then
stategraphs/commonstates.lua:1524-1525 if in electrocute.onenter: if inst.SoundEmitter and inst.sounds and inst.sounds.hit then
stategraphs/commonstates.lua:1536-1537 if in electrocute.onenter: if fns and fns.loop_onenter then
stategraphs/commonstates.lua:1560-1561 if in electrocute.onexit: if fns and fns.loop_onexit then
stategraphs/commonstates.lua:1578-1579 if in electrocute_pst.onenter: if fns and fns.pst_onenter then
```

## Port

`packages/prefab/src/friendlyfruitfly.ts`, `packages/stategraphs/src/SGfruitfly.ts`,
`packages/brains/src/friendlyfruitflybrain.ts` and `packages/behaviours/src/findfarmplant.ts` keep the Lua functions,
names and parameter order, and read their numbers from the schema. `packages/prefab/tests/friendlyfruitfly.test.ts`
replays every scenario above against them.

Deviations from the generated signatures: `FriendlyShouldSleep` and `FriendlyShouldWakeUp` also take the phase, which
`sleeper.ts` passes its tests and the default tests need; `common`, `common_server` and `friendlyfn` take the world and the
position.

Compared with the recordings, as one sequence: state changes, clips and their loops, sounds, the actions pushed, their
results and the tending. Also where the brain sends it, and whom `GetLeader`, `GetFaceTargetFn` and `KeepFaceTargetFn`
answer. Not compared: the order of the brain's node visits. Each operation is within two ticks of Lua's, as in
[the bishop](bishop-port.md).

Not ported: `DynamicShadow` (62, 405), `override_combat_fx_size` and `override_combat_fx_height` (429–430), and the other
prefabs of the file. Without a `fruitflyfruit` nothing in the game leads the fly.
