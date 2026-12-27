# Lord of the fruit flies Lua recording and port checklist

`prefabs/fruitfly.lua` registers `lordfruitfly` with `fn` (197) and the `fruitfly` minions he summons with `minifn` (301).
Both share `common` (56), `common_server` (78), `brains/fruitflybrain.lua`, `SGfruitfly` and the bank `fruitfly` with
`friendlyfruitfly`, which has [its own list](friendlyfruitfly-port.md). `fruitflyfruit` is not applicable. The flies have
no skins and no child entities. `OnSave(inst)` (103) returns its table, which `EntityScript:GetPersistData` reads as a list
of references, so `hascausedhavoc` is never saved; `OnLoad` would read it.

`components/farming_manager.lua` spawns him: its timer (60–86, 217–236, 557–567, 615–617) is not a prefab, so this profile
records only the tuning it reads.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
python3 packages/prefab/scripts/import-rocks.py --prefab lordfruitfly --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab lordfruitfly --check
pnpm extract:lua --prefab lordfruitfly
pnpm extract:lua --prefab lordfruitfly --unexecuted
pnpm extract:lua --prefab lordfruitfly --declarations
pnpm extract:lua --prefab lordfruitfly --replay
pnpm extract:lua --prefab lordfruitfly --check
pnpm extract:lua --prefab lordfruitfly --scaffold fn --state-drafts
pnpm extract:lua --prefab lordfruitfly --scaffold minifn --state-drafts
pnpm extract:lua --scaffold brains/fruitflybrain.lua --state-drafts
# One state, or any selector of the table below.
pnpm extract:lua --prefab lordfruitfly --scaffold "stategraphs/SGfruitfly.lua#State:plant_attack" --state-drafts
pnpm extract:lua --prefab lordfruitfly --scaffold "stategraphs/SGfruitfly.lua#SpawnFruitFly" --state-drafts
```

## Constructor recordings

| Scenario | Records |
| --- | --- |
| `client`, `client-minion` | Physics, shadow, four-faced, bank and build, scale 2 or .5, tags |
| `master` | The lord's components and callbacks; the `fruitflyfruit` drop; home at y 20; `OnSave`/`OnLoad`; the sleep tests; `OnAttacked` with and without an attacker; `ms_lordfruitflykilled` |
| `master-seeds`, `master-seeds-winter` | With a friendly fruit fly in the world: four certain and four 25 % seeds |
| `minion` | The minion's components, its .1 `seeds`, `OnSave`/`OnLoad`, the sleep tests |

## Replays

Ticks are 1/30 s from the replay's start, in `taunt`. Entities do not move unless a step moves them; `name@x` is an
entity's distance along x. Long cells are cut with `…`; every operation, argument and return value is in
[the snapshot](snapshots/lordfruitfly.json), which `--replay` prints. Physics does not run: `height` steps lower a landing
fly.

| Replay | Entities | Input | States | Clips | Sounds | Actions and targets | Function calls |
| --- | --- | --- | --- | --- | --- | --- | --- |
| idle | — | advance 60; animationDone animqueueover; advance 2; advance 6; animationDone animover; advance 60 | taunt@0, idle@61, walk_start@61, walk@69, walk@109, walk_stop@115 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play walk_pre@61, Play walk_loop loop@69, Play walk_loop loop@109, Play walk_pst@115 | hit@0, LP@61 | — | 246 |
| attackplant | crop@0.05 | advance 45; advance 11; animationDone animover; advance 6 | taunt@0, plant_attack@1, plant_attack_pst@39, idle@57, walk_start@57 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play plant_attack_pre@1, Push plant_attack_loop loop@1, Play plant_attack_pst@39, Play idle@57, Play walk_pre@57 | hit@0, LP@1, spin@14, plant_attack@18, plant_attack@22 | actionIntent@1, actionCommit@39, SetStressed@39, SetTendable@39, actionResult@39 | 336 |
| crop-taken | crop@0.05, other@0.1, mini@3 | advance 45 | taunt@0, plant_attack@1, plant_attack_pst@39 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play plant_attack_pre@1, Push plant_attack_loop loop@1, Play plant_attack_pst@39 | hit@0, LP@1, spin@14, plant_attack@18, plant_attack@22 | actionIntent@1, actionCommit@39, SetStressed@39, SetTendable@39, actionResult@39 | 295 |
| sow | covered@0.02, soil@0.05, far@21 | advance 45; advance 11; animationDone animover; advance 6 | taunt@0, plant_attack@1, plant_attack_pst@39, idle@57, walk_start@57 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play plant_attack_pre@1, Push plant_attack_loop loop@1, Play plant_attack_pst@39, Play idle@57, Play walk_pre@57 | hit@0, LP@1, spin@14, plant_attack@18, plant_attack@22 | actionIntent@1, actionCommit@39, SpawnPrefab@39, actionResult@39 | 392 |
| chase | player@8 | advance 60; animationDone animqueueover; advance 2; advance 6; animationDone animover; moveTarget [player,1.5,0,0]; advance 20; animationDone animover; advance 30 | taunt@0, idle@61, walk_start@61, walk@69, attack@72, idle@89, walk_start@89 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play walk_pre@61, Play walk_loop loop@69, Play atk@72, Play idle@89, Play walk_pre@89 | hit@0, LP@61, attack@80 | SetTarget@45, StartAttack@72, RunInDirection@73, RunInDirection@80, DoAttack@81, RunInDirection@81, RunInDirection@88, RunInDirection@89, RunInDirection@96, RunInDirection@97, RunInDirection@104, RunInDirection@105, RunInDirection@112, RunInDirection@113 | 170 |
| attacked | player@6 | advance 60; animationDone animqueueover; advance 2; event attacked data {attacker:player} dataTargets [attacker]; advance 16; animationDone animover; advance 12 | taunt@0, idle@61, walk_start@61, hit@63, idle@79, walk_start@79 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play walk_pre@61, Play hit@63, Play idle@79, Play walk_pre@79 | hit@0, LP@61, hit@64 | SetTarget@45, SetTarget@62 | 147 |
| gohome | — | advance 60; animationDone animqueueover; advance 2; advance 6; animationDone animover; advance 10 | taunt@0, idle@61, walk_start@61, walk@69 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play walk_pre@61, Play walk_loop loop@69 | hit@0, LP@61 | actionIntent@1 | 315 |
| summon | player@40 | advance 60; animationDone animqueueover; advance 780; moveTarget [player,10,0,0]; advance 90; advance 40 | taunt@0, idle@61, walk_start@61, walk_stop@115, taunt@857, buzz@905 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play walk_pre@61, Play walk_pst@115, Play plant_dance_pre@857, Push plant_dance_loop@857, Push plant_dance_pst@857, Play plant_dance_pre@905, Push plant_dance_loop@905, Push plant_dance_pst@905 | hit@0, LP@61, hit@857, hit@905 | SetTarget@855, SpawnPrefab → {Transform:{SetPosition:{kind:engineFunction}},components:{follower:{kind:table}},sg:{GoToState:{kind:engineFunction}}}@937, SetLeader@937, SpawnPrefab → {Transform:{SetPosition:{kind:engineFunction}},components:{follower:{kind:table}},sg:{GoToState:{kind:engineFunction}}}@937, SetLeader@937, SpawnPrefab → {Transform:{SetPosition:{kind:engineFunction}},components:{follower:{kind:table}}, … | 1532 |
| buzz | mini@3 | goToState buzz; advance 60; animationDone animqueueover; advance 2; goToState buzz; advance 40 | taunt@0, buzz@0, idle@61, buzz@62 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play plant_dance_pre@62, Push plant_dance_loop@62, Push plant_dance_pst@62 | hit@0, LP@0, hit@0, hit@62 | SpawnPrefab → {Transform:{SetPosition:{kind:engineFunction}},components:{follower:{kind:table}},sg:{GoToState:{kind:engineFunction}}}@33, SetLeader@33, SpawnPrefab → {Transform:{SetPosition:{kind:engineFunction}},components:{follower:{kind:table}},sg:{GoToState:{kind:engineFunction}}}@33, SetLeader@33, SpawnPrefab → {Transform:{SetPosition:{kind:engineFunction}},components:{follower:{kind:table}}, … | 8 |
| land | — | goToState land; advance 5; height 0.1; advance 3 | taunt@0, land@0, idle@6 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle loop@0, Play idle@6 | hit@0, LP@0 | — | 8 |
| land-asleep | — | goToState land; advance 5; asleep true; advance 3 | taunt@0, land@0, idle@6 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle loop@0, Play idle@6 | hit@0, LP@0 | — | 8 |
| death | — | advance 60; animationDone animqueueover; advance 2; event death data {cause:unknown}; advance 25; animationDone animover; advance 2 | taunt@0, idle@61, death@63 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play death@63 | hit@0, LP@61, die@64, kill flap@74, hit@81 | — | 6 |
| minion-attackplant | lord@3, crop@0.05, other@0.1 | advance 70; advance 11; animationDone animover; advance 6 | taunt@0, plant_attack_minion@1, plant_attack_pst@65, idle@82 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play plant_attack_pre@1, Push plant_attack_loop loop@1, Play plant_attack_pst@65, Play idle@82 | hit@0, LP@1, spin@14, plant_attack@18, plant_attack@22, spin@40, plant_attack@44, plant_attack@48 | actionIntent@1, actionCommit@65, SetStressed@65, SetTendable@65, actionResult@65 | 424 |
| minion-sow | lord@3, soil@0.05 | advance 70 | taunt@0, plant_attack_minion@1, plant_attack_pst@65 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play plant_attack_pre@1, Push plant_attack_loop loop@1, Play plant_attack_pst@65 | hit@0, LP@1, spin@14, plant_attack@18, plant_attack@22, spin@40, plant_attack@44, plant_attack@48 | actionIntent@1, actionCommit@65, SpawnPrefab@65, actionResult@65 | 496 |
| minion-follow | lord@16, player@3 | advance 60; animationDone animqueueover; advance 2; event attacked data {attacker:player} dataTargets [attacker]; advance 16; animationDone animover; advance 40 | taunt@0, idle@61, walk_start@61, hit@63, idle@79, walk_start@79, walk_stop@115 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play walk_pre@61, Play hit@63, Play idle@79, Play walk_pre@79, Play walk_pst@115 | hit@0, LP@61, hit@64 | — | 225 |
| minion-lone | player@0.8 | advance 60; animationDone animqueueover; advance 2; advance 60; instanceField [hascausedhavoc,true]; event attacked data {attacker:player} dataTargets [attacker]; advance 16; animationDone animover; advance 40 | taunt@0, idle@61, walk_start@78, hit@123, attack@130, idle@139 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play walk_pre@78, Play hit@123, Play atk@130, Play idle@139 | hit@0, LP@61, hit@124, attack@138 | SetTarget@122, StartAttack@130, DoAttack@139 | 393 |
| minion-retarget | player@8 | instanceField [hascausedhavoc,true]; advance 60; animationDone animqueueover; advance 2; advance 40 | taunt@0, idle@61, walk_start@61 | Play plant_dance_pre@0, Push plant_dance_loop@0, Push plant_dance_pst@0, Play idle@61, Play walk_pre@61 | hit@0, LP@61 | SetTarget@45 | 211 |

## Declared functions

The scaffold column is the selector for `--prefab lordfruitfly --scaffold`. The last column counts the recorded calls,
names their replays and shows the first call's arguments and returned values. The functions of `commonstates.lua` and of
the behaviours other ports already use are in `--declarations`.

| Selector | Function | Referenced by | Replay calls |
| --- | --- | --- | --- |
| `behaviours/findfarmplant.lua#@5:38` | `FindFarmPlant._ctor(self, inst, action, wantsstressed, getfollowposfn, validplantfn)` | brain tree 1.4 FindFarmPlant<br>constructed by brains/fruitflybrain.lua:81 FruitFlyBrain:OnStart | 13× (idle, attackplant, crop-taken, …); ({…}, 1, {…}, false, {…}, {…}) → — |
| `behaviours/findfarmplant.lua#IsNearFollowPos` | `IsNearFollowPos(self, plant)` | behaviours/findfarmplant.lua:24 FindFarmPlant:Visit<br>behaviours/findfarmplant.lua:51 FindFarmPlant:PickTarget | 157× (attackplant, crop-taken, minion-attackplant); ({…}, crop) → true |
| `behaviours/findfarmplant.lua#FindFarmPlant:DBString` | `FindFarmPlant:DBString()` method | brain tree 1.4 FindFarmPlant<br>constructed by brains/fruitflybrain.lua:81 FruitFlyBrain:OnStart | not entered |
| `behaviours/findfarmplant.lua#FindFarmPlant:Visit` | `FindFarmPlant:Visit()` method | brain tree 1.4 FindFarmPlant<br>constructed by brains/fruitflybrain.lua:81 FruitFlyBrain:OnStart | run as a graph callback or node visit |
| `behaviours/findfarmplant.lua#FindFarmPlant:PickTarget` | `FindFarmPlant:PickTarget()` method | brain tree 1.4 FindFarmPlant<br>constructed by brains/fruitflybrain.lua:81 FruitFlyBrain:OnStart +1 | 198× (idle, attackplant, crop-taken, …); ({…}) → — |
| `brains/braincommon.lua#ShouldTriggerPanic` | `ShouldTriggerPanic(inst)` | brains/braincommon.lua:92 BrainCommon.PanicTrigger | 268× (idle, attackplant, crop-taken, …); (1) → {…} |
| `brains/braincommon.lua#BrainCommon.PanicTrigger` | `BrainCommon.PanicTrigger(inst)` | brain tree 1.1 BrainCommon.PanicTrigger | 13× (idle, attackplant, crop-taken, …); (1) → {…} |
| `brains/braincommon.lua#ShouldAvoidElectricFence` | `ShouldAvoidElectricFence(inst)` | brains/braincommon.lua:104 BrainCommon.ElectricFencePanicTrigger | 224× (idle, attackplant, crop-taken, …); (1) → false |
| `brains/braincommon.lua#BrainCommon.ElectricFencePanicTrigger` | `BrainCommon.ElectricFencePanicTrigger(inst)` | brain tree 1.2 BrainCommon.ElectricFencePanicTrigger | 13× (idle, attackplant, crop-taken, …); (1) → {…} |
| `brains/fruitflybrain.lua#CanSpawnChild` | `CanSpawnChild(inst)` | brain CanSpawnChild<br>brains/fruitflybrain.lua:81 FruitFlyBrain:OnStart | 1× (summon); (1) → true |
| `brains/fruitflybrain.lua#GetFollowPos` | `GetFollowPos(inst)` | brain GetFollowPos<br>brain tree 1.4 FindFarmPlant argument 4 +5 | 631× (idle, attackplant, crop-taken, …); (1) → {…} |
| `brains/fruitflybrain.lua#GetLeader` | `GetLeader(inst)` | brain GetLeader<br>brains/fruitflybrain.lua:60 ShouldSowWeeds +1 | 259× (attackplant, crop-taken, sow, …); (1) → {…} |
| `brains/fruitflybrain.lua#GoHomeAction` | `GoHomeAction(inst)` | brain GoHomeAction<br>brain tree 1.3.3 DoAction argument 2 +1 | 1× (gohome); (1) → {…} |
| `brains/fruitflybrain.lua#ShouldGoHome` | `ShouldGoHome(inst)` | brain ShouldGoHome<br>brains/fruitflybrain.lua:81 FruitFlyBrain:OnStart +1 | 292× (idle, attackplant, crop-taken, …); (1) → false |
| `brains/fruitflybrain.lua#IsNearFollowPos` | `IsNearFollowPos(inst, soil)` | brain IsNearFollowPos<br>brains/fruitflybrain.lua:60 ShouldSowWeeds | 102× (sow, minion-sow); (1, soil) → true |
| `brains/fruitflybrain.lua#SowWeedsAction` | `SowWeedsAction(inst)` | brain SowWeedsAction<br>brain tree 1.5.3 DoAction argument 2 +1 | 2× (sow, minion-sow); (1) → {…} |
| `brains/fruitflybrain.lua#ShouldSowWeeds` | `ShouldSowWeeds(inst)` | brain ShouldSowWeeds<br>brains/fruitflybrain.lua:81 FruitFlyBrain:OnStart +1 | 285× (idle, attackplant, crop-taken, …); (1) → false |
| `brains/fruitflybrain.lua#ShouldTargetPlant` | `ShouldTargetPlant(inst, plant)` | brain ShouldTargetPlant<br>brain tree 1.4 FindFarmPlant argument 5 +1 | 157× (attackplant, crop-taken, minion-attackplant); (1, crop) → true |
| `brains/fruitflybrain.lua#GetRunAwayTarget` | `GetRunAwayTarget(inst)` | brain GetRunAwayTarget | 1× (chase); (1) → player |
| `brains/fruitflybrain.lua#FruitFlyBrain:OnStart` | `FruitFlyBrain:OnStart()` method | brain FruitFlyBrain:OnStart | 13× (idle, attackplant, crop-taken, …); ({…}) → — |
| `brains/fruitflybrain.lua#@92:19` | `function@92()` | brain tree 1.3 WhileNode argument 1 | 292× (idle, attackplant, crop-taken, …); () → false |
| `brains/fruitflybrain.lua#@95:19` | `function@95()` | brain tree 1.5 WhileNode argument 1 | 285× (idle, attackplant, crop-taken, …); () → false |
| `ocean_util.lua#LandFlyingCreature` | `LandFlyingCreature(creature)` | fruitfly death timeline 10 | run as a graph callback or node visit |
| `prefabs/fruitfly.lua#NumFruitFliesToSpawn` | `NumFruitFliesToSpawn(inst)` | brains/fruitflybrain.lua:11 CanSpawnChild<br>SGfruitfly.lua:39 SpawnFruitFly | 4× (summon, buzz); (1) → 3 |
| `prefabs/fruitfly.lua#CanTargetAndAttack` | `CanTargetAndAttack(inst)` | brains/fruitflybrain.lua:81 FruitFlyBrain:OnStart | 116× (minion-attackplant, minion-sow, minion-follow, …); (1) → false |
| `stategraphs/SGfruitfly.lua#@7:3` | `function@7(inst)` | fruitfly ActionHandler ACTIONS.ATTACKPLANT state | 3× (attackplant, crop-taken, minion-attackplant); (1) → plant_attack |
| `stategraphs/SGfruitfly.lua#@11:3` | `function@11(inst)` | fruitfly ActionHandler ACTIONS.PLANTWEED state | 2× (sow, minion-sow); (1) → plant_attack |
| `stategraphs/SGfruitfly.lua#StartFlap` | `StartFlap(inst)` | SGfruitfly.lua:289 function@289<br>SGfruitfly.lua:83 bored.onenter +16 | 60× (idle, attackplant, crop-taken, …); (1) → — |
| `stategraphs/SGfruitfly.lua#StopFlap` | `StopFlap(inst)` | SGfruitfly.lua:297 function@297<br>SGfruitfly.lua:313 function@313 | 1× (death); (1) → — |
| `stategraphs/SGfruitfly.lua#SpawnFruitFly` | `SpawnFruitFly(inst)` | SGfruitfly.lua:249 function@249 | 3× (summon, buzz); (1) → — |
| `stategraphs/SGfruitfly.lua#idle.onenter` | `idle.onenter(inst)` | fruitfly idle.onenter | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@70:29` | `function@70(inst)` | fruitfly idle event animover | not entered |
| `stategraphs/SGfruitfly.lua#bored.onenter` | `bored.onenter(inst)` | fruitfly bored.onenter | not entered |
| `stategraphs/SGfruitfly.lua#@91:29` | `function@91(inst)` | fruitfly bored event animover | not entered |
| `stategraphs/SGfruitfly.lua#plant_dance.onenter` | `plant_dance.onenter(inst)` | fruitfly plant_dance.onenter | not entered |
| `stategraphs/SGfruitfly.lua#plant_dance.onexit` | `plant_dance.onexit(inst)` | fruitfly plant_dance.onexit | not entered |
| `stategraphs/SGfruitfly.lua#@111:27` | `function@111(inst)` | fruitfly plant_dance timeline 77 | not entered |
| `stategraphs/SGfruitfly.lua#plant_dance_pst.onenter` | `plant_dance_pst.onenter(inst)` | fruitfly plant_dance_pst.onenter | not entered |
| `stategraphs/SGfruitfly.lua#@129:38` | `function@129(inst)` | fruitfly plant_dance_pst event animover | not entered |
| `stategraphs/SGfruitfly.lua#plant_attack.onenter` | `plant_attack.onenter(inst)` | fruitfly plant_attack.onenter | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@148:25` | `function@148(inst)` | fruitfly plant_attack timeline 12 | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@149:25` | `function@149(inst)` | fruitfly plant_attack timeline 16 | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@150:25` | `function@150(inst)` | fruitfly plant_attack timeline 20 | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@151:27` | `function@151(inst)` | fruitfly plant_attack timeline 37 | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#plant_attack_minion.onenter` | `plant_attack_minion.onenter(inst)` | fruitfly plant_attack_minion.onenter | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@172:25` | `function@172(inst)` | fruitfly plant_attack_minion timeline 12 | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@173:25` | `function@173(inst)` | fruitfly plant_attack_minion timeline 16 | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@174:25` | `function@174(inst)` | fruitfly plant_attack_minion timeline 20 | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@175:25` | `function@175(inst)` | fruitfly plant_attack_minion timeline 38 | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@176:25` | `function@176(inst)` | fruitfly plant_attack_minion timeline 42 | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@177:25` | `function@177(inst)` | fruitfly plant_attack_minion timeline 46 | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@178:25` | `function@178(inst)` | fruitfly plant_attack_minion timeline 63 | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#plant_attack_pst.onenter` | `plant_attack_pst.onenter(inst)` | fruitfly plant_attack_pst.onenter | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@198:38` | `function@198(inst)` | fruitfly plant_attack_pst event animover | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#land.onenter` | `land.onenter(inst)` | fruitfly land.onenter | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#land.onupdate` | `land.onupdate(inst)` | fruitfly land.onupdate | 12× (land, land-asleep); (1) → — |
| `stategraphs/SGfruitfly.lua#land.onexit` | `land.onexit(inst)` | fruitfly land.onexit | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#buzz.onenter` | `buzz.onenter(inst)` | fruitfly buzz.onenter | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@249:36` | `function@249(inst)` | fruitfly buzz timeline 32 | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@256:43` | `function@256(inst)` | fruitfly buzz event animqueueover | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#taunt.onenter` | `taunt.onenter(inst)` | fruitfly taunt.onenter | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@274:43` | `function@274(inst)` | fruitfly taunt event animqueueover | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@284:16` | `function@284(inst)` | fruitfly hit timeline 0<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@285:16` | `function@285(inst)` | fruitfly hit timeline 0<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@289:16` | `function@289(inst)` | fruitfly attack timeline 0<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@290:29` | `function@290(inst)` | fruitfly attack timeline 8<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@291:23` | `function@291(inst)` | fruitfly attack timeline 7<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@295:16` | `function@295(inst)` | fruitfly death timeline 0<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@296:16` | `function@296(inst)` | fruitfly death timeline 0<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@297:24` | `function@297(inst)` | fruitfly death timeline 10<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@299:24` | `function@299(inst)` | fruitfly death timeline 18<br>fruitfly argument of CommonStates.AddCombatStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@304:32` | `function@304(inst)` | fruitfly walk_start timeline 0<br>fruitfly argument of CommonStates.AddWalkStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@305:31` | `function@305(inst)` | fruitfly walk timeline 0<br>fruitfly argument of CommonStates.AddWalkStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@306:30` | `function@306(inst)` | fruitfly walk_stop timeline 0<br>fruitfly argument of CommonStates.AddWalkStates | run as a graph callback or node visit |
| `stategraphs/SGfruitfly.lua#@310:32` | `function@310(inst)` | fruitfly sleep timeline 0<br>fruitfly argument of CommonStates.AddSleepStates | not entered |
| `stategraphs/SGfruitfly.lua#@313:24` | `function@313(inst)` | fruitfly sleeping timeline 0<br>fruitfly argument of CommonStates.AddSleepStates | not entered |
| `stategraphs/SGfruitfly.lua#@314:25` | `function@314(inst)` | fruitfly sleeping timeline 35<br>fruitfly argument of CommonStates.AddSleepStates | not entered |
| `stategraphs/SGfruitfly.lua#@315:25` | `function@315(inst)` | fruitfly sleeping timeline 35<br>fruitfly argument of CommonStates.AddSleepStates | not entered |
| `stategraphs/SGfruitfly.lua#@317:30` | `function@317(inst)` | fruitfly argument of CommonStates.AddSleepStates | not entered |

## Clips

Every clip the two flies play is in the bank `fruitfly` with the facings they need. `dynamicClips` is empty.
`clipsNotInBank` holds `idle_dead`, which only the `fruitflyfruit` plays from another bank: not applicable.

## Not executed

| Source | Reached when | Why not recorded |
| --- | --- | --- |
| fruitfly.lua 372–583 | another prefab of the file | not applicable |
| SGfruitfly 70–91, 98–132, 310–317; commonstates sleep, frozen, thaw and electrocute states | shared states | recorded by [friendlyfruitfly](friendlyfruitfly-port.md) |
| SGfruitfly 228–229 | `land` is left above the ground | only another state change during `land` does it |
| fruitflybrain 35–36 | `GoHomeAction` with a combat target | `ChaseAndAttack` or `RunAway` runs before it |
| runaway, wander, chaseandattack, doaction, findfarmplant | the shared behaviours' other callers | covered by their own ports |

The recorder has no missing interface left for the two flies. The prefab file's functions that `--unexecuted` lists between
121 and 288 are its constructor recordings' only: the replays run them, as the table above shows.

```text
prefabs/fruitfly.lua:121-126 function KeepTargetFn: local function KeepTargetFn(inst, target)
prefabs/fruitfly.lua:130-133 function RetargetFn: local function RetargetFn(inst)
prefabs/fruitfly.lua:162-171 function NumFruitFliesToSpawn: local function NumFruitFliesToSpawn(inst)
prefabs/fruitfly.lua:173-183 function IsTargetedByOther: local function IsTargetedByOther(inst, self, target)
prefabs/fruitfly.lua:272-274 function CanTargetAndAttack: local function CanTargetAndAttack(inst)
prefabs/fruitfly.lua:276-278 function ShouldKeepTarget: local function ShouldKeepTarget(inst, target)
prefabs/fruitfly.lua:280-282 function MiniRetargetFn: local function MiniRetargetFn(inst)
prefabs/fruitfly.lua:284-288 function MiniOnAttacked: local function MiniOnAttacked(inst, data)
prefabs/fruitfly.lua:372-375 function FriendlyShouldWakeUp: local function FriendlyShouldWakeUp(inst)
prefabs/fruitfly.lua:377-380 function FriendlyShouldSleep: local function FriendlyShouldSleep(inst)
prefabs/fruitfly.lua:382-384 function FriendlyShouldKeepTarget: local function FriendlyShouldKeepTarget()
prefabs/fruitfly.lua:386-388 function OnStopFollowing: local function OnStopFollowing(inst)
prefabs/fruitfly.lua:390-394 function OnStartFollowing: local function OnStartFollowing(inst)
prefabs/fruitfly.lua:402-458 function friendlyfn: local function friendlyfn()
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
behaviours/chaseandattack.lua:13-15 function ChaseAndAttack._ctor: self.onattackfn = function(inst)
behaviours/chaseandattack.lua:21-23 function ChaseAndAttack:__tostring: function ChaseAndAttack:__tostring()
behaviours/chaseandattack.lua:25-28 function ChaseAndAttack:OnStop: function ChaseAndAttack:OnStop()
behaviours/chaseandattack.lua:30-34 function ChaseAndAttack:OnAttackOther: function ChaseAndAttack:OnAttackOther()
behaviours/chaseandattack.lua:41-42 if in ChaseAndAttack:Visit: if combat.target == nil and self.findnewtargetfn ~= nil then
behaviours/chaseandattack.lua:56-59 if in ChaseAndAttack:Visit: if combat.target == nil or not combat.target.entity:IsValid() then
behaviours/chaseandattack.lua:60-63 elseif in ChaseAndAttack:Visit: elseif combat.target.components.health ~= nil and combat.target.components.health:IsDead() then
behaviours/chaseandattack.lua:74-80 if in ChaseAndAttack:Visit: if self.distance_from_ocean_target ~= nil and dsq > combat:CalcAttackRangeSq() and not combat.target:IsOnValidGround() then
behaviours/chaseandattack.lua:91-92 if in ChaseAndAttack:Visit: if self.inst.sg:HasStateTag("canrotate") then
behaviours/chaseandattack.lua:98-100 elseif in ChaseAndAttack:Visit: elseif self.startruntime == nil then
behaviours/chaseandattack.lua:104-108 if in ChaseAndAttack:Visit: if self.max_attacks ~= nil and self.numattacks >= self.max_attacks then
behaviours/chaseandattack.lua:109-114 elseif in ChaseAndAttack:Visit: elseif (self.give_up_dist ~= nil and dsq >= self.give_up_dist * self.give_up_dist)
behaviours/doaction.lua:11-13 function DoAction:OnFail: function DoAction:OnFail()
behaviours/doaction.lua:27-31 function DoAction:Visit: action:AddFailAction(function()
behaviours/doaction.lua:40-41 else in DoAction:Visit: else
behaviours/doaction.lua:46-47 if in DoAction:Visit: if self.timeout and (GetTime() - self.time > self.timeout) then
behaviours/doaction.lua:51-52 if in DoAction:Visit: if self.pendingstatus then
behaviours/doaction.lua:53-54 elseif in DoAction:Visit: elseif not self.action:IsValid() then
behaviours/findfarmplant.lua:20-22 function FindFarmPlant:DBString: function FindFarmPlant:DBString()
behaviours/findfarmplant.lua:37-40 if in FindFarmPlant:Visit: if not plant or not plant:IsValid() or not IsNearFollowPos(self, plant) or
behaviours/minperiod.lua:31-43 function MinPeriod:DBString: function MinPeriod:DBString()
behaviours/panic.lua:7-17 function Panic:Visit: function Panic:Visit()
behaviours/panic.lua:19-22 function Panic:PickNewDirection: function Panic:PickNewDirection()
behaviours/runaway.lua:8-10 if in RunAway._ctor: if type(hunterparams) == "string" then
behaviours/runaway.lua:18-19 else in RunAway._ctor: else
behaviours/runaway.lua:29-31 function RunAway:__tostring: function RunAway:__tostring()
behaviours/runaway.lua:34-41 if in RunAway:GetRunAngle: if self.avoid_angle ~= nil then
behaviours/runaway.lua:45-50 if in RunAway:GetRunAngle: if sp ~= nil then
behaviours/runaway.lua:53-54 if in RunAway:GetRunAngle: if angle > 360 then
behaviours/runaway.lua:66-85 if in RunAway:GetRunAngle: if result_angle == nil then
behaviours/runaway.lua:89-91 if in RunAway:GetRunAngle: if deflected then
behaviours/runaway.lua:96-116 function ShouldGoHome: local function ShouldGoHome(inst)
behaviours/runaway.lua:122-123 if in RunAway:Visit: if self.hunter and not (self.hunter:IsValid() and self.inst:IsNear(self.hunter, self.see_dist)) then
behaviours/runaway.lua:125-140 elseif in RunAway:Visit: elseif self.hunterseeequipped then
behaviours/runaway.lua:141-142 else in RunAway:Visit: else
behaviours/runaway.lua:145-146 if in RunAway:Visit: if self.hunter ~= nil and self.shouldrunfn ~= nil and not self.shouldrunfn(self.hunter, self.inst) then
behaviours/runaway.lua:153-155 if in RunAway:Visit: if self.hunter == nil or not self.hunter.entity:IsValid() then
behaviours/runaway.lua:157-158 if in RunAway:Visit: if self.runshomewhenchased and ShouldGoHome(self.inst) then
behaviours/runaway.lua:165-167 if in RunAway:Visit: if self.walk_instead then
behaviours/runaway.lua:171-173 else in RunAway:Visit: else
behaviours/runaway.lua:176-178 if in RunAway:Visit: if distsq(hp, pt) > self.safe_dist * self.safe_dist then
behaviours/wander.lua:36-37 if in Wander._ctor: if self.times.minwaittime <= 0 and self.times.randwaittime <= 0 then
behaviours/wander.lua:64-65 if in Wander:Visit: if not self.inst.components.locomotor:WantsToMoveForward() then
behaviours/wander.lua:72-74 function tostring_float: local function tostring_float(f)
behaviours/wander.lua:76-84 function Wander:DBString: function Wander:DBString()
behaviours/wander.lua:127-129 if in Wander:PickNewDirection: if self.setdirectionFn then
behaviours/wander.lua:138-147 if in Wander:PickNewDirection: if self.inst.components.locomotor:IsAquatic() then
behaviours/wander.lua:150-154 if in Wander:PickNewDirection: if self.ignore_walls then
behaviours/wander.lua:160-165 if in Wander:PickNewDirection: if not check_angle then
behaviours/wander.lua:172-174 if in Wander:PickNewDirection: if self.setdirectionFn then
behaviours/wander.lua:186-187 else in Wander:PickNewDirection: else
brains/fruitflybrain.lua:35-36 if in GoHomeAction: if inst.components.combat.target ~= nil then
stategraphs/SGfruitfly.lua:70-76 function function@70: EventHandler("animover", function(inst)
stategraphs/SGfruitfly.lua:83-87 function bored.onenter: onenter = function(inst)
stategraphs/SGfruitfly.lua:91 function function@91: EventHandler("animover", function(inst) inst.sg:GoToState("idle") end)
stategraphs/SGfruitfly.lua:98-103 function plant_dance.onenter: onenter = function(inst)
stategraphs/SGfruitfly.lua:105-107 function plant_dance.onexit: onexit = function(inst)
stategraphs/SGfruitfly.lua:111-114 function function@111: TimeEvent(77 * FRAMES, function(inst)
stategraphs/SGfruitfly.lua:121-125 function plant_dance_pst.onenter: onenter = function(inst)
stategraphs/SGfruitfly.lua:129-132 function function@129: EventHandler("animover", function(inst)
stategraphs/SGfruitfly.lua:228-229 if in land.onexit: if y > 0 then
stategraphs/SGfruitfly.lua:310 function function@310: starttimeline = {TimeEvent(0, function(inst) StartFlap(inst) end)},
stategraphs/SGfruitfly.lua:313 function function@313: TimeEvent(0*FRAMES, function(inst) StopFlap(inst) end),
stategraphs/SGfruitfly.lua:314 function function@314: TimeEvent(35*FRAMES, function(inst) StartFlap(inst) end),
stategraphs/SGfruitfly.lua:315 function function@315: TimeEvent(35*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.sleep) end)
stategraphs/SGfruitfly.lua:317 function function@317: endtimeline = {TimeEvent(0, function(inst) StartFlap(inst) end)},
stategraphs/commonstates.lua:7-14 function ClearStatusAilments: local function ClearStatusAilments(inst)
stategraphs/commonstates.lua:29-42 function onsleep: local function onsleep(inst)
stategraphs/commonstates.lua:49-53 function onfreeze: local function onfreeze(inst)
stategraphs/commonstates.lua:101-106 if in hit_recovery_delay: if was_projectile then
stategraphs/commonstates.lua:109-134 if in hit_recovery_delay: if (inst._last_hitreact_time ~= nil and inst._last_hitreact_time + delaytime >= GetTime()) then	-- is hit react is on cooldown?
stategraphs/commonstates.lua:137-138 if in hit_recovery_delay: if inst._hitreact_count ~= nil and not on_cooldown then
stategraphs/commonstates.lua:143-153 function electrocute_recovery_delay: local function electrocute_recovery_delay(inst)
stategraphs/commonstates.lua:162-178 function update_electrocute_recovery_delay: local function update_electrocute_recovery_delay(inst)
stategraphs/commonstates.lua:194-208 if in attack_can_electrocute: if data and data.stimuli == "electric" then
stategraphs/commonstates.lua:213-232 function spawn_electrocute_fx: local function spawn_electrocute_fx(inst, data, duration)
stategraphs/commonstates.lua:236-276 function try_goto_electrocute_state: local function try_goto_electrocute_state(inst, data, state, statedata, ongotostatefn)
stategraphs/commonstates.lua:299-300 if in onattacked: if try_electrocute_onattacked(inst, data) then
stategraphs/commonstates.lua:325-334 function try_electrocute_onevent: local function try_electrocute_onevent(inst, data, state, statedata, ongotostatefn)
stategraphs/commonstates.lua:336-340 function onelectrocute: local function onelectrocute(inst, data)
stategraphs/commonstates.lua:373-374 if in ondeath: if use_corpse_state then
stategraphs/commonstates.lua:398-399 if in function@387: if can_run and (should_run or not can_walk) then
stategraphs/commonstates.lua:683-684 if in walk_start.onenter: if fns ~= nil and fns.startonenter ~= nil then -- this has to run before WalkForward so that startonenter has a chance to update the walk speed
stategraphs/commonstates.lua:686-687 if in walk_start.onenter: if delaystart then
stategraphs/commonstates.lua:711-712 if in walk.onenter: if fns ~= nil and fns.walkonenter ~= nil then
stategraphs/commonstates.lua:737-738 if in walk_stop.onenter: if fns ~= nil and fns.endonenter ~= nil then
stategraphs/commonstates.lua:741-742 if in walk_stop.onenter: if softstop == true or (type(softstop) == "function" and softstop(inst)) then
stategraphs/commonstates.lua:1183-1187 function sleeponanimover: local function sleeponanimover(inst)
stategraphs/commonstates.lua:1189-1193 function onwakeup: local function onwakeup(inst)
stategraphs/commonstates.lua:1195-1197 function onentersleeping: local function onentersleeping(inst)
stategraphs/commonstates.lua:1204-1212 function sleep.onenter: onenter = function(inst)
stategraphs/commonstates.lua:1244-1255 function wake.onenter: onenter = function(inst)
stategraphs/commonstates.lua:1267-1269 function onunfreeze: local function onunfreeze(inst)
stategraphs/commonstates.lua:1271-1274 function onthaw: local function onthaw(inst)
stategraphs/commonstates.lua:1276-1283 function onenterfrozenpre: local function onenterfrozenpre(inst)
stategraphs/commonstates.lua:1285-1297 function onenterfrozenpst: local function onenterfrozenpst(inst)
stategraphs/commonstates.lua:1304-1308 function onexitfrozen: local function onexitfrozen(inst)
stategraphs/commonstates.lua:1310-1317 function onenterthawpre: local function onenterthawpre(inst)
stategraphs/commonstates.lua:1319-1327 function onenterthawpst: local function onenterthawpst(inst)
stategraphs/commonstates.lua:1334-1337 function onexitthaw: local function onexitthaw(inst)
stategraphs/commonstates.lua:1344-1348 function function@1344: onenter = onoverridesymbols ~= nil and function(inst)
stategraphs/commonstates.lua:1356-1359 function function@1356: onexit = onclearsymbols ~= nil and function(inst)
stategraphs/commonstates.lua:1366-1370 function function@1366: onenter = onoverridesymbols ~= nil and function(inst)
stategraphs/commonstates.lua:1377-1380 function function@1377: onexit = onclearsymbols ~= nil and function(inst)
stategraphs/commonstates.lua:1401-1402 if in hit.onenter: if inst.SoundEmitter ~= nil and inst.sounds ~= nil and inst.sounds.hit ~= nil then
stategraphs/commonstates.lua:1454-1455 if in death.onenter: if fns ~= nil and fns.deathenter ~= nil then
stategraphs/commonstates.lua:1510-1540 function electrocute.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:1544-1550 function electrocute.ontimeout: ontimeout = function(inst)
stategraphs/commonstates.lua:1552-1563 function electrocute.onexit: onexit = function(inst)
stategraphs/commonstates.lua:1570-1581 function electrocute_pst.onenter: onenter = function(inst)
```

## Port

`packages/prefab/src/lordfruitfly.ts` (`fn` and `minifn`), `packages/prefab/src/fruitfly_common.ts` (`common` and
`common_server`, shared with the friendly fruit fly), `packages/stategraphs/src/SGfruitfly.ts` and
`packages/brains/src/fruitflybrain.ts` keep the Lua functions, names and parameter order, and read their numbers from the
schema. `components/farming_manager.lua`'s spawner is in `packages/componets/src/farming_manager.ts`.
`packages/prefab/tests/lordfruitfly.test.ts` replays every scenario above against them.

Deviations from the generated signatures: `fn`, `minifn`, `common` and `common_server` take the world and the position;
`pickseed` takes the inst for its season; `OnDead` takes the world. `components.leader` precedes the brain and stategraph,
which read it.

Compared with the recordings, as one sequence: state changes, clips and their loops, sounds, targets, attacks, actions and
their results, what they do to the plant or soil, the flies and weeds spawned, the landing motor and the death event. Also
`TryAttack`'s results, where the locomotor is sent, and what the prefab's and the brain's functions answer. Not compared:
the order of the brain's node visits. Each operation is within two ticks of Lua's, as in [the bishop](bishop-port.md).

Not ported: `DynamicShadow` (200, 304), `override_combat_fx_size` and `override_combat_fx_height` (221, 322–323),
`OnSave` (103–107), which saves nothing, and `fruitflyfruit`, so the lord drops nothing for it.
`components/lordfruitflytrigger.lua`, the only caller of the plants' `_activatefn`, is added by no prefab of this source.
