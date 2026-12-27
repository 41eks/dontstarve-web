# Dragonfly Lua recording and port checklist

`prefabs/dragonfly.lua:624` registers `dragonfly` alone: `fn` with `SGdragonfly` and `brains/dragonflybrain.lua`. It has no
skins; `TUNING.SPECIAL_EVENTS.WINTERS_FEAST` picks the two `_yule` builds. The replays run the original `damagetracker`,
`grouptargeter`, `healthtrigger`, `rampingspawner`, `stuckdetection`, `stunnable`, `groundpounder` and `knownlocations`
components; the constructor scenarios use recording stand-ins for them, which is where the schema's component fields come
from. `OnMoistureDelta` (Lua 368) is a global function, so it has no generated signature. `atk` has a different length per
facing (up 29, side 31, front 40 frames); the replays use the side's.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab dragonfly
pnpm extract:lua --prefab dragonfly --unexecuted
pnpm extract:lua --prefab dragonfly --declarations
pnpm extract:lua --prefab dragonfly --replay
pnpm extract:lua --prefab dragonfly --check
pnpm extract:lua --scaffold prefabs/dragonfly.lua --state-drafts
pnpm extract:lua --scaffold components/rampingspawner.lua --state-drafts
pnpm extract:lua --scaffold components/groundpounder.lua --state-drafts
pnpm extract:lua --scaffold brains/dragonflybrain.lua --state-drafts
# One state, or any selector of the table below.
pnpm extract:lua --prefab dragonfly --scaffold "stategraphs/SGdragonfly.lua#State:attack" --state-drafts
```

## Constructor recordings

| Scenario | Records |
| --- | --- |
| `client` | The flying giant's physics, shadow, light, scale, bank, build, tags and the engaged net flag |
| `master` | The components and their numbers, `SGdragonfly`, the brain, the listeners, triggers and loot table |
| `master-winters-feast` | `dragonfly_yule_build` |

## Replays

Ticks are 1/30 s from the replay's start. Entities do not move unless a step moves them. Every operation, argument and
return value is in [the snapshot](snapshots/dragonfly.json); `--replay` prints it.

| Replay | Input | States | Clips of the dragonfly | Combat, spawns and actions | Function calls |
| --- | --- | --- | --- | --- | --- |
| idle | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 40 | idle@0 | Play idle loop@0 | — | 83 |
| chase | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 60; animationDone animover; advance 10; moveTarget [player,3,0,0]; advance 60; animationDone animover; advance 3 | idle@0, walk_start@50, walk@61, attack@72, idle@131, walk_start@131 | Play idle loop@0, Play walk_pre@50, Play walk@61, Play atk@72, Play idle loop@131, Play walk_pre@131 | SetTarget(player)@45, DoAttack(player)@88 | 181 |
| enraged | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 1; event transform data {transformstate:fire}; advance 43; animationDone animover; advance 2; target player; event doattack data {target:player}; advance 19; animationDone animover; advance 28; animationDone animover; advance 15; animationDone animover; advance 2; event doattack data {target:player}; advance 32; animationDone animover; advance 2; locomotor [WalkInDirection,0]; advance 18; animationDone animover; advance 10; locomotor [Stop]; advance 20; animationDone animqueueover; advance 2; event transform data {transformstate:normal}; advance 38; animationDone animover; advance 2 | idle@0, transform_fire@2, idle@45, pound_pre@47, pound@66, pound_post@94, idle@109, attack@111, idle@143, walk_start@145, walk@163, walk_stop@173, idle@193, transform_normal@195, idle@233 | Play idle loop@0, Play fire_on@2, Play idle loop@45, Play taunt_pre@47, Play taunt@66, Play taunt_pst@94, Play idle loop@109, Play atk@111, Play idle loop@143, Play walk_angry_pre@145, Play walk_angry@163, Play walk_angry_pst@173, Play idle loop@193, Play fire_off@195, Play idle loop@233 | SetBuild(dragonfly_fire_build)@9, SetTarget(player)@45, SetTarget(player)@46, SpawnPrefab(tauntfire_fx)@66, SpawnPrefab(firering_fx)@69, DoAttack(player)@70, SpawnPrefab(firesplash_fx)@70, Ignite()@75, SpawnPrefab(firesplash_fx)@75, SpawnPrefab(firesplash_fx)@75, SpawnPrefab(firesplash_fx)@75, SpawnPrefab(firesplash_fx)@75, SpawnPrefab(firesplash_fx)@75, SpawnPrefab(firesplash_fx)@75, SpawnPrefab(firesplash_fx)@75, SpawnPrefab(firering_fx)@76, DoAttack(player)@77, SpawnPrefab(firesplash_fx)@77, Ignite()@81, Ignite()@82, SpawnPrefab(firesplash_fx)@82, SpawnPrefab(firesplash_fx)@82, SpawnPrefab(firesplash_fx)@82, SpawnPrefab(firesplash_fx)@82, SpawnPrefab(firesplash_fx)@82, SpawnPrefab(firesplash_fx)@82, SpawnPrefab(firesplash_fx)@82, SpawnPrefab(firering_fx)@87, Ignite()@88, DoAttack(player)@88, SpawnPrefab(firesplash_fx)@88, Ignite()@93, SpawnPrefab(firesplash_fx)@93, SpawnPrefab(firesplash_fx)@93, SpawnPrefab(firesplash_fx)@93, SpawnPrefab(firesplash_fx)@93, SpawnPrefab(firesplash_fx)@93, SpawnPrefab(firesplash_fx)@93, SpawnPrefab(firesplash_fx)@93, Ignite()@99, SpawnPrefab(attackfire_fx)@111, DoAttack(player)@127, DoFireDamage()@127, SetBuild(dragonfly_build)@213 | 48 |
| revert | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; instanceCall TransformFire; advance 1840; animationDone animover; advance 2 | idle@0, transform_normal@1800, idle@1841 | Play idle loop@0, Play fire_off@1800, Play idle loop@1841 | SetBuild(dragonfly_fire_build)@0, SetBuild(dragonfly_build)@1818 | 103 |
| lavae | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 2; componentCall [rampingspawner,Start]; advance 80; animationDone animover; advance 10; advance 80; animationDone animover; advance 10; advance 80; animationDone animover; advance 10; advance 80; animationDone animover; advance 10; advance 80; animationDone animover; advance 10; targetEvent [lavae1,death]; targetEvent [lavae2,death]; targetEvent [lavae3,death]; targetEvent [lavae4,death]; targetEvent [lavae5,death]; advance 50; animationDone animover; advance 2 | idle@0, lavae@10, idle@83, lavae@83, idle@173, lavae@173, idle@263, lavae@263, idle@353, lavae@353, idle@443, transform_fire@453, idle@503 | Play idle loop@0, Play vomit@10, Play vomit@83, Play vomit@173, Play vomit@263, Play vomit@353, Play idle loop@443, Play fire_on@453, Play idle loop@503 | SpawnPrefab(vomitfire_fx)@10, SpawnPrefab(lavae)@69, Remove()@83, SpawnPrefab(vomitfire_fx)@83, SpawnPrefab(lavae)@143, Remove()@173, SpawnPrefab(vomitfire_fx)@173, SpawnPrefab(lavae)@233, Remove()@263, SpawnPrefab(vomitfire_fx)@263, SpawnPrefab(lavae)@323, Remove()@353, SpawnPrefab(vomitfire_fx)@353, SpawnPrefab(lavae)@413, Remove()@443, SetBuild(dragonfly_fire_build)@461 | 1115 |
| health-triggers | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 1; event transform data {transformstate:fire}; advance 43; animationDone animover; advance 2; event healthdelta data {amount:-100,oldpercent:0.9,newpercent:0.7}; advance 38; animationDone animover; advance 2; event healthdelta data {amount:-100,oldpercent:0.6,newpercent:0.4}; componentCall [rampingspawner,Stop]; event healthdelta data {amount:100,oldpercent:0.4,newpercent:0.6}; advance 2 | idle@0, transform_fire@2, idle@45, transform_normal@47, idle@85, transform_normal@87, idle@87, transform_normal@87, idle@87 | Play idle loop@0, Play fire_on@2, Play idle loop@45, Play fire_off@47, Play idle loop@85, Play idle loop@87, Play idle loop@87 | SetBuild(dragonfly_fire_build)@9, SetBuild(dragonfly_build)@65 | 24 |
| stun | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 1; event transform data {transformstate:fire}; advance 43; animationDone animover; advance 2; event healthdelta data {amount:-700,oldpercent:1,newpercent:0.95}; advance 2; event healthdelta data {amount:-700,oldpercent:1,newpercent:0.95}; advance 31; animationDone animover; advance 5; event healthdelta data {amount:-2600,oldpercent:1,newpercent:0.95}; event attacked data {attacker:player,damage:10}; advance 17; animationDone animover; advance 260; animationDone animover; advance 10; advance 40; animationDone animover; advance 2 | idle@0, transform_fire@2, idle@45, knockdown@49, knockdown_idle@80, knockdown_hit@85, knockdown_idle@102, knockdown_pst@348, idle@362 | Play idle loop@0, Play fire_on@2, Play idle loop@45, Play hit_large@49, Play sleep_loop@80, Play hit_ground@85, Play sleep_loop@102, Play sleep_pst@348, Play idle loop@362 | SetBuild(dragonfly_fire_build)@9, SetTarget(player)@45, SetBuild(dragonfly_build)@72, SpawnPrefab(dragon_scales)@84, LaunchAt()@84 | 51 |
| sleep | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 1; event transform data {transformstate:fire}; advance 43; animationDone animover; advance 2; event gotosleep; advance 211; animationDone animqueueover; advance 37; animationDone animover; advance 5; event onwakeup; advance 42; animationDone animover; advance 2 | idle@0, transform_fire@2, idle@45, sleep@47, sleeping@258, sleeping@295, wake@300, idle@342 | Play idle loop@0, Play fire_on@2, Play idle loop@45, Play land@47, Push land_idle@47, Push takeoff@47, Push sleep_pre@47, Play sleep_loop@258, Play sleep_loop@295, Play sleep_pst@300, Play idle loop@342 | SetBuild(dragonfly_fire_build)@9, SetBuild(dragonfly_build)@64 | 23 |
| freeze | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 1; event transform data {transformstate:fire}; advance 43; animationDone animover; advance 2; event freeze; advance 10; event onthaw; advance 10; event unfreeze; advance 24; animationDone animover; advance 2 | idle@0, transform_fire@2, idle@45, frozen@47, thaw@57, hit@67, idle@91 | Play idle loop@0, Play fire_on@2, Play idle loop@45, Play frozen loop@47, Play frozen_loop_pst loop@57, Play hit@67, Play idle loop@91 | SetBuild(dragonfly_fire_build)@9, SetBuild(dragonfly_build)@47 | 18 |
| electrocute | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 1; event electrocute data {}; advance 40; animationDone animover; advance 3; event healthdelta data {amount:-1300,oldpercent:1,newpercent:0.95}; advance 31; animationDone animover; advance 5; event electrocute data {}; advance 40; animationDone animover; advance 5; event electrocute data {}; advance 2; event stun_finished; advance 40; animationDone animover; advance 45; animationDone animover; advance 2 | idle@0, electrocute@2, electrocute_pst@27, idle@42, knockdown@45, knockdown_idle@76, electrocute@81, electrocute_pst@106, knockdown_idle@121, electrocute@126, electrocute_pst@151, knockdown_pst@168, idle@213 | Play idle loop@0, Play shock_loop loop@2, Play shock_pst@27, Play idle loop@42, Play hit_large@45, Play sleep_loop@76, Play shock_ground_loop loop@81, Play shock_ground_pst@106, Play sleep_loop@121, Play shock_ground_loop loop@126, Play shock_ground_pst@151, Play sleep_pst@168, Play idle loop@213 | SpawnPrefab(electrocute_fx)@2, SpawnPrefab(electrocute_fx)@81, SpawnPrefab(electrocute_fx)@126 | 47 |
| death | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 1; event transform data {transformstate:fire}; advance 43; animationDone animover; advance 2; componentCall [rampingspawner,SpawnEntity]; event death data {cause:unknown}; advance 40; animationDone animover; advance 160 | idle@0, transform_fire@2, idle@45, death@47 | Play idle loop@0, Play fire_on@2, Play idle loop@45, Play death@47 | SetBuild(dragonfly_fire_build)@9, SpawnPrefab(lavae)@46, AwardRadialAchievement(dragonfly_killed)@46, SetTarget()@46, DropDeathLoot()@76 | 30 |
| hit | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 1; event attacked data {attacker:player,damage:10}; advance 5; event doattack data {target:player}; advance 40; animationDone animover; advance 2; event attacked data {attacker:hound,damage:10}; advance 60; event attacked data {attacker:player,damage:10}; advance 12; event doattack data {target:player}; advance 12; animationDone animover; advance 2 | idle@0, hit@2, attack@12, idle@47, hit@49, attack@133 | Play idle loop@0, Play hit@2, Play atk@12, Play idle loop@47, Play hit@49, Play atk@133 | SetTarget(player)@1, DoAttack(player)@28 | 30 |
| reset | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[70,0,0]}]; advance 200 | idle@0, flyaway@1 | Play idle loop@0, Play taunt_pre@1, Push taunt@1, Push taunt_pst@1, Push walk_angry_pre@1, Push walk_angry loop@1 | ACTIONS.GOHOME()@1, GoHome()@182, StartSpawning()@182 | 473 |
| reset-homeless | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 200 | idle@0, flyaway@1 | Play idle loop@0, Play taunt_pre@1, Push taunt@1, Push taunt_pst@1, Push walk_angry_pre@1, Push walk_angry loop@1 | ACTIONS.GOHOME()@1, Remove()@182 | 473 |
| target-death | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 50; targetEvent [player2,death]; advance 62; targetEvent [player,death]; removeTarget player; removeTarget player2; target false; advance 380 | idle@0 | Play idle loop@0 | SetTarget(player2)@45, SetTarget(player)@110, SetTarget()@112, SetBuild(dragonfly_build)@472 | 79 |
| offscreen | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; asleep true; instanceCall OnEntitySleep; advance 100; asleep false; instanceCall OnEntityWake; advance 1; asleep true; instanceCall OnEntitySleep; advance 302 | idle@0 | Play idle loop@0 | GoHome()@401, StartSpawning()@401 | 27 |
| load-combat | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; instanceCall OnLoad args [{playercombat:true}]; advance 60 | idle@0, flyaway@33 | Play idle loop@0, Play taunt_pre@33, Push taunt@33, Push taunt_pst@33, Push walk_angry_pre@33, Push walk_angry loop@33 | ACTIONS.GOHOME()@33 | 148 |
| extinguish | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 1; event transform data {transformstate:fire}; advance 43; animationDone animover; advance 2; event moisturedelta data {old:80,new:95}; event timerdone data {name:groundpound_cd}; advance 2 | idle@0, transform_fire@2, idle@45 | Play idle loop@0, Play fire_on@2, Play idle loop@45 | SetBuild(dragonfly_fire_build)@9, SetBuild(dragonfly_build)@46 | 9 |
| flyover | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 2; target player; componentCall [rampingspawner,Start]; advance 21; animationDone animover; advance 37; animationDone animover; advance 37; animationDone animover; advance 60 | idle@0, walk_start@11, walk@24, walk@61, attack@71, idle@98, walk_start@98 | Play idle loop@0, Play walk_pre@11, Play walk@24, Play walk@61, Play atk@71, Play idle loop@98, Play walk_pre@98 | SetTarget(player)@2, ClearCollidesWith()@11, CollidesWith()@71, DoAttack(player)@87, ClearCollidesWith()@98 | 2198 |
| interrupted | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 1; event transform data {transformstate:fire}; advance 43; animationDone animover; advance 2; goToState knockdown; advance 25; goToState idle; advance 1; goToState knockdown_idle; advance 25; goToState idle; advance 1; goToState knockdown_hit; advance 25; goToState idle; advance 1; goToState knockdown_pst; advance 25; goToState idle; advance 1; goToState sleep; advance 25; goToState idle; advance 1; goToState sleeping; advance 25; goToState idle; advance 1; goToState wake; advance 25; goToState idle; advance 1; goToState lavae; advance 25; goToState idle; advance 1; instanceCall TransformFire; goToState transform_fire; advance 1; instanceCall TransformFire; advance 1 | idle@0, transform_fire@2, idle@45, knockdown@46, idle@71, knockdown_idle@72, idle@97, knockdown_hit@98, idle@123, knockdown_pst@124, idle@149, sleep@150, idle@175, sleeping@176, idle@201, wake@202, idle@227, lavae@228, idle@253, transform_fire@254, idle@254 | Play idle loop@0, Play fire_on@2, Play idle loop@45, Play hit_large@46, Play idle loop@71, Play sleep_loop@72, Play idle loop@97, Play hit_ground@98, Play idle loop@123, Play sleep_pst@124, Play idle loop@149, Play land@150, Push land_idle@150, Push takeoff@150, Push sleep_pre@150, Play idle loop@175, Play sleep_loop@176, Play idle loop@201, Play sleep_pst@202, Play idle loop@227, Play vomit@228, Play idle loop@253, Play idle loop@254 | SetBuild(dragonfly_fire_build)@9, SetBuild(dragonfly_build)@69, SpawnPrefab(vomitfire_fx)@228, Remove()@253, SetBuild(dragonfly_fire_build)@254, SetBuild(dragonfly_fire_build)@255 | 9 |
| shocked | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 1; event attacked data {attacker:player,damage:10,stimuli:electric}; advance 30; animationDone animover; advance 2; goToState knockdown_idle; advance 200; event attacked data {attacker:player,damage:10,stimuli:electric}; advance 3; goToState idle; advance 2; goToState knockdown_idle; advance 1; event electrocute data {}; advance 30; goToState idle; advance 1 | idle@0, hit@2, idle@32, knockdown_idle@33, knockdown_hit@234, idle@236, knockdown_idle@238, electrocute@240, electrocute_pst@265, idle@269 | Play idle loop@0, Play hit@2, Play idle loop@32, Play sleep_loop@33, Play hit_ground@234, Play idle loop@236, Play sleep_loop@238, Play shock_ground_loop loop@240, Play shock_ground_pst@265, Play idle loop@269 | SetTarget(player)@1, SpawnPrefab(electrocute_fx)@240 | 51 |
| land | componentCall [knownlocations,RememberLocation,spawnpoint,{vector:[0,0,0]}]; advance 1; goToState land; advance 3 | idle@0, land@1, idle@2 | Play idle loop@0, Play walk_angry loop@1, Play idle loop@2 | — | 2 |

## Declared functions

The scaffold column is the selector for `--prefab dragonfly --scaffold`. The last column counts the recorded calls, names
their replays and shows the first call's arguments and returned values.

| Selector | Function | Referenced by | Replay calls |
| --- | --- | --- | --- |
| `behaviours/chaseandattack.lua#@1:39` | `ChaseAndAttack._ctor(self, inst, max_chase_time, give_up_dist, max_attacks, findnewtargetfn, walk, distance_from_ocean_target)` | brain tree 1.3 ChaseAndAttack<br>constructed by brains/dragonflybrain.lua:62 DragonflyBrain:OnStart | 7× (idle, chase, lavae, …); ({…}, #1, nil, nil, nil, nil, nil, nil) → — |
| `behaviours/chaseandattack.lua#ChaseAndAttack:__tostring` | `ChaseAndAttack:__tostring()` method | brain tree 1.3 ChaseAndAttack<br>constructed by brains/dragonflybrain.lua:62 DragonflyBrain:OnStart | not entered |
| `behaviours/chaseandattack.lua#ChaseAndAttack:OnStop` | `ChaseAndAttack:OnStop()` method | brain tree 1.3 ChaseAndAttack<br>constructed by brains/dragonflybrain.lua:62 DragonflyBrain:OnStart | not entered |
| `behaviours/chaseandattack.lua#ChaseAndAttack:OnAttackOther` | `ChaseAndAttack:OnAttackOther()` method | brain tree 1.3 ChaseAndAttack<br>constructed by brains/dragonflybrain.lua:62 DragonflyBrain:OnStart +1 | not entered |
| `behaviours/chaseandattack.lua#ChaseAndAttack:Visit` | `ChaseAndAttack:Visit()` method | brain tree 1.3 ChaseAndAttack<br>constructed by brains/dragonflybrain.lua:62 DragonflyBrain:OnStart | run as a graph callback or node visit |
| `brains/dragonflybrain.lua#HomePoint` | `HomePoint(inst)` | brain HomePoint<br>brain tree 1.4 Leash argument 2 +1 | 56× (idle, chase, lavae, …); (#1) → (0, 0, 0) |
| `brains/dragonflybrain.lua#ShouldResetFight` | `ShouldResetFight(self)` | brain ShouldResetFight<br>dragonflybrain.lua:62 DragonflyBrain:OnStart +1 | 537× (idle, chase, lavae, …); ({…}) → nil |
| `brains/dragonflybrain.lua#ShouldRetryReset` | `ShouldRetryReset(self)` | brain ShouldRetryReset<br>dragonflybrain.lua:62 DragonflyBrain:OnStart +1 | 54× (reset, reset-homeless, load-combat); ({…}) → false |
| `brains/dragonflybrain.lua#GoHome` | `GoHome(inst)` | brain GoHome<br>brain tree 1.1.3.2 DoAction argument 2 +1 | 3× (reset, reset-homeless, load-combat); (#1) → {…} |
| `brains/dragonflybrain.lua#ShouldSpawnFn` | `ShouldSpawnFn(self)` | brain ShouldSpawnFn<br>dragonflybrain.lua:62 DragonflyBrain:OnStart +1 | 239× (idle, chase, lavae, …); ({…}) → false |
| `brains/dragonflybrain.lua#DragonflyBrain:OnSpawnLavae` | `DragonflyBrain:OnSpawnLavae()` method | brain DragonflyBrain:OnSpawnLavae | 5× (lavae); ({…}) → — |
| `brains/dragonflybrain.lua#DragonflyBrain:OnStart` | `DragonflyBrain:OnStart()` method | brain DragonflyBrain:OnStart | 7× (idle, chase, lavae, …); ({…}) → — |
| `brains/dragonflybrain.lua#@66:23` | `function@66()` | brain tree 1.1 WhileNode argument 1 | 537× (idle, chase, lavae, …); () → nil |
| `brains/dragonflybrain.lua#@68:31` | `function@68()` | brain tree 1.1.3.1 WhileNode argument 1 | 54× (reset, reset-homeless, load-combat); () → false |
| `brains/dragonflybrain.lua#@68:103` | `function@68()` | brain tree 1.1.3.1.3 ActionNode argument 1 | 54× (reset, reset-homeless, load-combat); () → false |
| `brains/dragonflybrain.lua#@71:23` | `function@71()` | brain tree 1.2 WhileNode argument 1 | 239× (idle, chase, lavae, …); () → false |
| `brains/dragonflybrain.lua#DragonflyBrain:OnInitializationComplete` | `DragonflyBrain:OnInitializationComplete()` method | brain DragonflyBrain:OnInitializationComplete | 7× (idle, chase, lavae, …); ({…}) → — |
| `prefabs/dragonfly.lua#TransformNormal` | `TransformNormal(inst)` | SGdragonfly.lua:313 knockdown.onexit<br>SGdragonfly.lua:295 function@295 +3 | 9× (enraged, revert, health-triggers, …); (#1) → — |
| `prefabs/dragonfly.lua#_OnRevert` | `_OnRevert(inst)` | prefabs/dragonfly.lua:161 TransformFire | 1× (revert); (#1) → — |
| `prefabs/dragonfly.lua#TransformFire` | `TransformFire(inst)` | SGdragonfly.lua:521 function@521 | 12× (enraged, revert, lavae, …); (#1) → — |
| `prefabs/dragonfly.lua#ResetLavae` | `ResetLavae(inst)` | prefabs/dragonfly.lua:261 Reset | 6× (death, reset, reset-homeless, …); (#1) → — |
| `prefabs/dragonfly.lua#Reset` | `Reset(inst)` | dragonflybrain.lua:14 ShouldResetFight | 4× (reset, reset-homeless, offscreen, …); (#1) → — |
| `prefabs/dragonfly.lua#DoDespawn` | `DoDespawn(inst)` | SGdragonfly.lua:441 function@441 | 3× (reset, reset-homeless, offscreen); (#1) → — |
| `stategraphs/commonstates.lua#ClearStatusAilments` | `ClearStatusAilments(inst)` | commonstates.lua:1510 electrocute.onenter<br>commonstates.lua:236 try_goto_electrocute_state | 4× (electrocute, shocked); (#1) → — |
| `stategraphs/commonstates.lua#onfreeze` | `onfreeze(inst)` | dragonfly event freeze | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#electrocute_recovery_delay` | `electrocute_recovery_delay(inst)` | commonstates.lua:325 try_electrocute_onevent | not entered |
| `stategraphs/commonstates.lua#update_hit_recovery_delay` | `update_hit_recovery_delay(inst)` | commonstates.lua:1510 electrocute.onenter | 10× (freeze, electrocute, hit, …); (#1) → — |
| `stategraphs/commonstates.lua#update_electrocute_recovery_delay` | `update_electrocute_recovery_delay(inst)` | commonstates.lua:1510 electrocute.onenter<br>commonstates.lua:236 try_goto_electrocute_state | 4× (electrocute, shocked); (#1) → — |
| `stategraphs/commonstates.lua#spawn_electrocute_fx` | `spawn_electrocute_fx(inst, data, duration)` | commonstates.lua:1510 electrocute.onenter<br>commonstates.lua:236 try_goto_electrocute_state | 4× (electrocute, shocked); (#1, {…}, 0.8) → #2 |
| `stategraphs/commonstates.lua#try_goto_electrocute_state` | `try_goto_electrocute_state(inst, data, state, statedata, ongotostatefn)` | commonstates.lua:325 try_electrocute_onevent | 4× (electrocute, shocked); (#1, {…}, nil, nil, nil) → true |
| `stategraphs/commonstates.lua#try_electrocute_onevent` | `try_electrocute_onevent(inst, data, state, statedata, ongotostatefn)` | commonstates.lua:336 onelectrocute | 4× (electrocute, shocked); (#1, {…}, nil, nil, nil) → true |
| `stategraphs/commonstates.lua#onelectrocute` | `onelectrocute(inst, data)` | dragonfly event electrocute | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#should_use_corpse_state_on_load` | `should_use_corpse_state_on_load(inst, cause)` | commonstates.lua:370 ondeath | 1× (death); (#1, unknown) → false |
| `stategraphs/commonstates.lua#ondeath` | `ondeath(inst, data)` | dragonfly event death | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@387:37` | `function@387(inst)` | dragonfly event locomote | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onunfreeze` | `onunfreeze(inst)` | dragonfly frozen event unfreeze<br>dragonfly thaw event unfreeze +2 | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onthaw` | `onthaw(inst)` | dragonfly frozen event onthaw<br>commonstates.lua:1285 onenterfrozenpst | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onenterfrozenpre` | `onenterfrozenpre(inst)` | commonstates.lua:1344 function@1344 | 1× (freeze); (#1) → — |
| `stategraphs/commonstates.lua#onenterfrozenpst` | `onenterfrozenpst(inst)` | commonstates.lua:1344 function@1344 | 1× (freeze); (#1) → — |
| `stategraphs/commonstates.lua#onexitfrozen` | `onexitfrozen(inst)` | commonstates.lua:1356 function@1356 | 1× (freeze); (#1) → — |
| `stategraphs/commonstates.lua#onenterthawpre` | `onenterthawpre(inst)` | commonstates.lua:1366 function@1366 | 1× (freeze); (#1) → — |
| `stategraphs/commonstates.lua#onenterthawpst` | `onenterthawpst(inst)` | commonstates.lua:1366 function@1366 | 1× (freeze); (#1) → — |
| `stategraphs/commonstates.lua#onexitthaw` | `onexitthaw(inst)` | commonstates.lua:1377 function@1377 | 1× (freeze); (#1) → — |
| `stategraphs/commonstates.lua#@1344:48` | `function@1344(inst)` | dragonfly frozen.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@1356:44` | `function@1356(inst)` | dragonfly frozen.onexit | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@1366:48` | `function@1366(inst)` | dragonfly thaw.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@1377:44` | `function@1377(inst)` | dragonfly thaw.onexit | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#electrocute.onenter` | `electrocute.onenter(inst, data)` | dragonfly electrocute.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#electrocute.ontimeout` | `electrocute.ontimeout(inst)` | dragonfly electrocute.ontimeout | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#electrocute.onexit` | `electrocute.onexit(inst)` | dragonfly electrocute.onexit | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#electrocute_pst.onenter` | `electrocute_pst.onenter(inst)` | dragonfly electrocute_pst.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onsleepex` | `onsleepex(inst)` | dragonfly event gotosleep | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onwakeex` | `onwakeex(inst)` | dragonfly event onwakeup | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@1661:37` | `function@1661(inst)` | dragonfly knockdown_pst event animover<br>dragonfly wake event animover | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@1689:25` | `function@1689(inst)` | dragonfly wake timeline 26 | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#DoCorpseErode` | `DoCorpseErode(inst)` | dragonfly corpse.ontimeout<br>commonstates.lua:2509 TryReplaceWithCorpsePrefab | not entered |
| `stategraphs/commonstates.lua#TryReplaceWithCorpsePrefab` | `TryReplaceWithCorpsePrefab(inst)` | dragonfly corpse event forcecorpsereplace<br>dragonfly corpse timeline 1 | not entered |
| `stategraphs/commonstates.lua#corpse.onenter` | `corpse.onenter(inst, loading)` | dragonfly corpse.onenter | not entered |
| `stategraphs/commonstates.lua#corpse_idle.onenter` | `corpse_idle.onenter(inst, start_anim)` | dragonfly corpse_idle.onenter | not entered |
| `stategraphs/commonstates.lua#corpse_hit.onenter` | `corpse_hit.onenter(inst, data)` | dragonfly corpse_hit.onenter | not entered |
| `stategraphs/commonstates.lua#@2601:27` | `function@2601(inst)` | dragonfly corpse_hit timeline 6 | not entered |
| `stategraphs/commonstates.lua#@2606:38` | `function@2606(inst)` | dragonfly corpse_hit event animover | not entered |
| `stategraphs/commonstates.lua#oncorpsedeathanimover` | `oncorpsedeathanimover(inst)` | dragonfly death event animover | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#oncorpsechomped` | `oncorpsechomped(inst, data)` | dragonfly event chomped | not entered |
| `stategraphs/commonstates.lua#init.onenter` | `init.onenter(inst)` | dragonfly init.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#onattackedfn` | `onattackedfn(inst, data)` | dragonfly event attacked | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@6:4` | `function@6(inst)` | dragonfly argument of CommonHandlers.TryElectrocuteOnAttacked | not entered |
| `stategraphs/SGdragonfly.lua#ChooseAttack` | `ChooseAttack(inst)` | SGdragonfly.lua:268 function@268<br>SGdragonfly.lua:249 function@249 +1 | 6× (chase, enraged, hit, …); (#1) → true |
| `stategraphs/SGdragonfly.lua#onattackfn` | `onattackfn(inst)` | dragonfly event doattack | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#onstunnedfn` | `onstunnedfn(inst)` | dragonfly event stunned | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#onstunfinishedfn` | `onstunfinishedfn(inst)` | dragonfly event stun_finished | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#ShakeIfClose` | `ShakeIfClose(inst)` | SGdragonfly.lua:864 function@864<br>SGdragonfly.lua:889 land.onupdate | 2× (death, land); (#1) → — |
| `stategraphs/SGdragonfly.lua#onspawnlavae` | `onspawnlavae(inst)` | dragonfly event spawnlavae | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#transform` | `transform(inst, data)` | dragonfly event transform | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#SwitchToFlyOverPhysics` | `SwitchToFlyOverPhysics(inst)` | SGdragonfly.lua:179 walk.onenter<br>SGdragonfly.lua:139 walk_start.onenter | 4× (flyover); (#1) → — |
| `stategraphs/SGdragonfly.lua#SwitchToCombatPhysics` | `SwitchToCombatPhysics(inst)` | SGdragonfly.lua:204 walk.onexit<br>SGdragonfly.lua:168 walk_start.onexit | 5× (chase, enraged, flyover); (#1) → — |
| `stategraphs/SGdragonfly.lua#idle.onenter` | `idle.onenter(inst)` | dragonfly idle.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#walk_start.onenter` | `walk_start.onenter(inst)` | dragonfly walk_start.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@154:33` | `function@154(inst)` | dragonfly walk_start timeline 1 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@155:33` | `function@155(inst)` | dragonfly walk_start timeline 2 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@160:38` | `function@160(inst)` | dragonfly walk_start event animover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#walk_start.onexit` | `walk_start.onexit(inst)` | dragonfly walk_start.onexit | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#walk.onenter` | `walk.onenter(inst)` | dragonfly walk.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@196:38` | `function@196(inst)` | dragonfly walk event animover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#walk.onexit` | `walk.onexit(inst)` | dragonfly walk.onexit | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#walk_stop.onenter` | `walk_stop.onenter(inst)` | dragonfly walk_stop.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@222:33` | `function@222(inst)` | dragonfly walk_stop timeline 1 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@223:33` | `function@223(inst)` | dragonfly walk_stop timeline 2 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@228:43` | `function@228(inst)` | dragonfly walk_stop event animqueueover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#hit.onenter` | `hit.onenter(inst, cb)` | dragonfly hit.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@249:35` | `function@249(inst)` | dragonfly hit timeline 9 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@258:36` | `function@258(inst)` | dragonfly hit timeline 17 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@265:38` | `function@265(inst)` | dragonfly hit event doattack | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@268:38` | `function@268(inst)` | dragonfly hit event animover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#knockdown.onenter` | `knockdown.onenter(inst)` | dragonfly knockdown.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@292:34` | `function@292(inst)` | dragonfly knockdown timeline 20 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@295:34` | `function@295(inst)` | dragonfly knockdown timeline 22 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@305:38` | `function@305(inst)` | dragonfly knockdown event animover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#knockdown.onexit` | `knockdown.onexit(inst)` | dragonfly knockdown.onexit | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#knockdown_idle.onenter` | `knockdown_idle.onenter(inst)` | dragonfly knockdown_idle.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@340:38` | `function@340(inst)` | dragonfly knockdown_idle event animover | not entered |
| `stategraphs/SGdragonfly.lua#knockdown_idle.onexit` | `knockdown_idle.onexit(inst)` | dragonfly knockdown_idle.onexit | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#knockdown_hit.onenter` | `knockdown_hit.onenter(inst)` | dragonfly knockdown_hit.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@369:38` | `function@369(inst)` | dragonfly knockdown_hit event animover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#knockdown_hit.onexit` | `knockdown_hit.onexit(inst)` | dragonfly knockdown_hit.onexit | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#knockdown_pst.onenter` | `knockdown_pst.onenter(inst)` | dragonfly knockdown_pst.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@399:34` | `function@399(inst)` | dragonfly knockdown_pst timeline 16 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@400:25` | `function@400(inst)` | dragonfly knockdown_pst timeline 26 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#knockdown_pst.onexit` | `knockdown_pst.onexit(inst)` | dragonfly knockdown_pst.onexit | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#flyaway.onenter` | `flyaway.onenter(inst)` | dragonfly flyaway.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@437:34` | `function@437(inst)` | dragonfly flyaway timeline 75 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@441:26` | `function@441(inst)` | dragonfly flyaway timeline 180 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#flyaway.onexit` | `flyaway.onexit(inst)` | dragonfly flyaway.onexit | not entered |
| `stategraphs/SGdragonfly.lua#attack.onenter` | `attack.onenter(inst)` | dragonfly attack.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@473:33` | `function@473(inst)` | dragonfly attack timeline 7 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@474:34` | `function@474(inst)` | dragonfly attack timeline 15 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@486:38` | `function@486(inst)` | dragonfly attack event animover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#transform_fire.onenter` | `transform_fire.onenter(inst)` | dragonfly transform_fire.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@511:38` | `function@511(inst)` | dragonfly transform_fire event animover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@520:33` | `function@520(inst)` | dragonfly transform_fire timeline 2 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@521:33` | `function@521(inst)` | dragonfly transform_fire timeline 7 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@525:19` | `function@525(inst)` | dragonfly transform_fire timeline 25 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#transform_normal.onenter` | `transform_normal.onenter(inst)` | dragonfly transform_normal.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@548:38` | `function@548(inst)` | dragonfly transform_normal event animover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@557:33` | `function@557(inst)` | dragonfly transform_normal timeline 2 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@558:34` | `function@558(inst)` | dragonfly transform_normal timeline 17 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@562:19` | `function@562(inst)` | dragonfly transform_normal timeline 25 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#pound_pre.onenter` | `pound_pre.onenter(inst)` | dragonfly pound_pre.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@579:38` | `function@579(inst)` | dragonfly pound_pre event animover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@588:33` | `function@588(inst)` | dragonfly pound_pre timeline 2 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#pound.onenter` | `pound.onenter(inst)` | dragonfly pound.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@611:38` | `function@611(inst)` | dragonfly pound event animover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@620:33` | `function@620(inst)` | dragonfly pound timeline 2 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@625:33` | `function@625(inst)` | dragonfly pound timeline 9 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@630:34` | `function@630(inst)` | dragonfly pound timeline 20 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#pound_post.onenter` | `pound_post.onenter(inst)` | dragonfly pound_post.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@648:38` | `function@648(inst)` | dragonfly pound_post event animover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@657:33` | `function@657(inst)` | dragonfly pound_post timeline 1 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#lavae.onenter` | `lavae.onenter(inst)` | dragonfly lavae.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@677:33` | `function@677(inst)` | dragonfly lavae timeline 2 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@678:34` | `function@678(inst)` | dragonfly lavae timeline 55 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@682:34` | `function@682(inst)` | dragonfly lavae timeline 59 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@692:38` | `function@692(inst)` | dragonfly lavae event animover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#lavae.onexit` | `lavae.onexit(inst)` | dragonfly lavae.onexit | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#sleep.onenter` | `sleep.onenter(inst)` | dragonfly sleep.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@723:34` | `function@723(inst)` | dragonfly sleep timeline 14 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@724:34` | `function@724(inst)` | dragonfly sleep timeline 16 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@732:34` | `function@732(inst)` | dragonfly sleep timeline 74 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@733:34` | `function@733(inst)` | dragonfly sleep timeline 78 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@734:34` | `function@734(inst)` | dragonfly sleep timeline 91 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@735:35` | `function@735(inst)` | dragonfly sleep timeline 111 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@736:35` | `function@736(inst)` | dragonfly sleep timeline 202 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@741:35` | `function@741(inst)` | dragonfly sleep timeline 203 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@746:43` | `function@746(inst)` | dragonfly sleep event animqueueover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#sleep.onexit` | `sleep.onexit(inst)` | dragonfly sleep.onexit | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#sleeping.onenter` | `sleeping.onenter(inst)` | dragonfly sleeping.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@780:38` | `function@780(inst)` | dragonfly sleeping event animover | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#sleeping.onexit` | `sleeping.onexit(inst)` | dragonfly sleeping.onexit | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#wake.onenter` | `wake.onenter(inst)` | dragonfly wake.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@817:34` | `function@817(inst)` | dragonfly wake timeline 16 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@818:60` | `function@818(inst)` | dragonfly argument of CommonHandlers.OnNoSleepTimeEvent | 1× (sleep); (#1) → — |
| `stategraphs/SGdragonfly.lua#wake.onexit` | `wake.onexit(inst)` | dragonfly wake.onexit | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#death.onenter` | `death.onenter(inst)` | dragonfly death.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@858:34` | `function@858(inst)` | dragonfly death timeline 12 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@859:34` | `function@859(inst)` | dragonfly death timeline 26 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@863:34` | `function@863(inst)` | dragonfly death timeline 28 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@864:34` | `function@864(inst)` | dragonfly death timeline 29 | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#death.onexit` | `death.onexit(inst)` | dragonfly death.onexit | not entered |
| `stategraphs/SGdragonfly.lua#land.onenter` | `land.onenter(inst)` | dragonfly land.onenter | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#land.onupdate` | `land.onupdate(inst)` | dragonfly land.onupdate | 1× (land); (#1) → — |
| `stategraphs/SGdragonfly.lua#land.onexit` | `land.onexit(inst)` | dragonfly land.onexit | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#@912:5` | `function@912(inst)` | dragonfly argument of CommonStates.AddFrozenStates | 2× (freeze); (#1) → — |
| `stategraphs/SGdragonfly.lua#@919:5` | `function@919(inst)` | dragonfly argument of CommonStates.AddFrozenStates | 2× (freeze); (#1) → — |
| `stategraphs/SGdragonfly.lua#loop` | `loop(inst)` | dragonfly argument of CommonStates.AddElectrocuteStates | 4× (electrocute, shocked); (#1) → — |
| `stategraphs/SGdragonfly.lua#pst` | `pst(inst)` | dragonfly argument of CommonStates.AddElectrocuteStates | 4× (electrocute, shocked); (#1) → — |
| `stategraphs/SGdragonfly.lua#loop_onenter` | `loop_onenter(inst)` | dragonfly argument of CommonStates.AddElectrocuteStates | 4× (electrocute, shocked); (#1) → — |
| `stategraphs/SGdragonfly.lua#loop_onexit` | `loop_onexit(inst)` | dragonfly argument of CommonStates.AddElectrocuteStates | 4× (electrocute, shocked); (#1) → — |
| `stategraphs/SGdragonfly.lua#pst_onenter` | `pst_onenter(inst)` | dragonfly argument of CommonStates.AddElectrocuteStates | 4× (electrocute, shocked); (#1) → — |
| `stategraphs/SGdragonfly.lua#onanimover` | `onanimover(inst)` | dragonfly electrocute_pst event animover<br>dragonfly argument of CommonStates.AddElectrocuteStates | run as a graph callback or node visit |
| `stategraphs/SGdragonfly.lua#pst_onexit` | `pst_onexit(inst)` | dragonfly electrocute_pst.onexit<br>dragonfly argument of CommonStates.AddElectrocuteStates | run as a graph callback or node visit |

## Clips

Every clip SGdragonfly plays is in the `dragonfly` bank, split over `dragonfly_basic.zip` and `dragonfly_actions.zip`:
`clipsNotInBank` is empty. `dynamicClips` has the electrocute state's `anim` (SGdragonfly 924), whose values are recorded by
the electrocute replay.

## Not executed

`--unexecuted` lists the regions below. The functions of `prefabs/dragonfly.lua` are what the constructor scenarios alone do
not run; the replays run all of them. What no replay runs:

| Source | Reached when | Why not recorded |
| --- | --- | --- |
| SGdragonfly 5-10 | an electric hit electrocutes at once | the electrocute state is entered by `electrocute` instead |
| SGdragonfly 45-47 | the stun ends while asleep | needs a sleeper that falls asleep while stunned |
| SGdragonfly 124-125 | `idle` entered with `mem.sleeping` | same |
| SGdragonfly 182-183 | walking growls on `math.random() < .5` | the replays answer .5 |
| SGdragonfly 316-318 | knocked down again while still enraged | the 22-frame event turns it normal first |
| SGdragonfly 340-345 | `knockdown_idle` `animover` | the stun timer ends first |
| SGdragonfly 380-381, 982-983 | a grounded state is left while the flying sound is off | the recorder's `PlayingSound` answers as recorded |
| SGdragonfly 446-453, 874-877 | `flyaway` and `death` left | nothing leaves them |
| SGdragonfly 903-904 | `land` left above the ground | the fall is not simulated |
| SGdragonfly 949-953 | the shock loop is interrupted while grounded | needs another shock state on top |

The recorder does not simulate the fall of `land` or walking: entities move only when a step moves them.

```text
prefabs/dragonfly.lua:79-82 function ForceDespawn: local function ForceDespawn(inst)
prefabs/dragonfly.lua:84-93 function ToggleDespawnOffscreen: local function ToggleDespawnOffscreen(inst)
prefabs/dragonfly.lua:97-106 function PushMusic: local function PushMusic(inst)
prefabs/dragonfly.lua:108-122 function OnIsEngagedDirty: local function OnIsEngagedDirty(inst)
prefabs/dragonfly.lua:124-135 function SetEngaged: local function SetEngaged(inst, engaged)
prefabs/dragonfly.lua:139-152 function TransformNormal: local function TransformNormal(inst)
prefabs/dragonfly.lua:154-159 function _OnRevert: local function _OnRevert(inst)
prefabs/dragonfly.lua:161-182 function TransformFire: local function TransformFire(inst)
prefabs/dragonfly.lua:184-186 function IsFightingPlayers: local function IsFightingPlayers(inst)
prefabs/dragonfly.lua:188-210 function UpdatePlayerTargets: local function UpdatePlayerTargets(inst)
prefabs/dragonfly.lua:212-219 function TryGetNewTarget: local function TryGetNewTarget(inst)
prefabs/dragonfly.lua:221-229 function ResetLavae: local function ResetLavae(inst)
prefabs/dragonfly.lua:231-235 function OnDeath: local function OnDeath(inst)
prefabs/dragonfly.lua:237-259 function SoftReset: local function SoftReset(inst)
prefabs/dragonfly.lua:261-267 function Reset: local function Reset(inst)
prefabs/dragonfly.lua:269-279 function DoDespawn: local function DoDespawn(inst)
prefabs/dragonfly.lua:281-286 function TrySoftReset: local function TrySoftReset(inst)
prefabs/dragonfly.lua:288-294 function OnTargetDeathTask: local function OnTargetDeathTask(inst)
prefabs/dragonfly.lua:296-311 function OnNewTarget: local function OnNewTarget(inst, data)
prefabs/dragonfly.lua:313-334 function RetargetFn: local function RetargetFn(inst)
prefabs/dragonfly.lua:336-343 function GetLavaePos: local function GetLavaePos(inst)
prefabs/dragonfly.lua:345-353 function OnLavaeDeath: local function OnLavaeDeath(inst, data)
prefabs/dragonfly.lua:355-366 function OnLavaeSpawn: local function OnLavaeSpawn(inst, data)
prefabs/dragonfly.lua:368-375 function OnMoistureDelta: function OnMoistureDelta(inst, data)
prefabs/dragonfly.lua:377-379 function KeepTargetFn: local function KeepTargetFn(inst, target)
prefabs/dragonfly.lua:381-384 function DoBreakOff: local function DoBreakOff(inst)
prefabs/dragonfly.lua:386-389 function OnSave: local function OnSave(inst, data)
prefabs/dragonfly.lua:392-399 function OnInitEngaged: local function OnInitEngaged(inst)
prefabs/dragonfly.lua:401-408 function OnLoad: local function OnLoad(inst, data)
prefabs/dragonfly.lua:410-414 function OnTimerDone: local function OnTimerDone(inst, data)
prefabs/dragonfly.lua:416-418 function OnSpawnStart: local function OnSpawnStart(inst)
prefabs/dragonfly.lua:420-422 function OnSpawnStop: local function OnSpawnStop(inst)
prefabs/dragonfly.lua:424-433 function OnAttacked: local function OnAttacked(inst, data)
prefabs/dragonfly.lua:435-438 function OnHealthTrigger: local function OnHealthTrigger(inst)
prefabs/dragonfly.lua:440-442 function ShouldSleep: local function ShouldSleep(inst)
prefabs/dragonfly.lua:444-446 function ShouldWake: local function ShouldWake(inst)
prefabs/dragonfly.lua:588-590 function inst._ontargetdeath: inst._ontargetdeath = function()
behaviours/chaseandattack.lua:13-15 function ChaseAndAttack._ctor: self.onattackfn = function(inst)
behaviours/chaseandattack.lua:21-23 function ChaseAndAttack:__tostring: function ChaseAndAttack:__tostring()
behaviours/chaseandattack.lua:25-28 function ChaseAndAttack:OnStop: function ChaseAndAttack:OnStop()
behaviours/chaseandattack.lua:30-34 function ChaseAndAttack:OnAttackOther: function ChaseAndAttack:OnAttackOther()
behaviours/chaseandattack.lua:41-42 if in ChaseAndAttack:Visit: if combat.target == nil and self.findnewtargetfn ~= nil then
behaviours/chaseandattack.lua:56-59 if in ChaseAndAttack:Visit: if combat.target == nil or not combat.target.entity:IsValid() then
behaviours/chaseandattack.lua:60-63 elseif in ChaseAndAttack:Visit: elseif combat.target.components.health ~= nil and combat.target.components.health:IsDead() then
behaviours/chaseandattack.lua:74-80 if in ChaseAndAttack:Visit: if self.distance_from_ocean_target ~= nil and dsq > combat:CalcAttackRangeSq() and not combat.target:IsOnValidGround() then
behaviours/chaseandattack.lua:89-93 elseif in ChaseAndAttack:Visit: elseif not (self.inst.sg ~= nil and self.inst.sg:HasStateTag("jumping")) then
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
behaviours/leash.lua:12-13 if in Leash:Visit: if not self:GetHomePos() then
behaviours/leash.lua:25-26 else in Leash:Visit: else
behaviours/leash.lua:31-33 function Leash:DBString: function Leash:DBString()
simutil.lua:577-578 if in ErodeAway: if inst.components.floater ~= nil then
simutil.lua:582-591 function ErodeAway: inst:StartThread(function()
stategraphs/SGdragonfly.lua:5-12 if in onattackedfn: if CommonHandlers.TryElectrocuteOnAttacked(inst, data, nil, nil,
stategraphs/SGdragonfly.lua:6-10 function function@6: function(inst)
stategraphs/SGdragonfly.lua:45-47 elseif in onstunfinishedfn: elseif inst.sg.mem.sleeping then
stategraphs/SGdragonfly.lua:124-125 if in idle.onenter: if inst.sg.mem.sleeping then
stategraphs/SGdragonfly.lua:154 if in function@154 (indeterminate): TimeEvent(1*FRAMES, function(inst) if not inst.enraged then inst.SoundEmitter:PlaySound("dontstarve_DLC001/creatures/dragonfly/blink") end end),
stategraphs/SGdragonfly.lua:155 if in function@155 (indeterminate): TimeEvent(2*FRAMES, function(inst) if inst.enraged then inst.SoundEmitter:PlaySound("dontstarve_DLC001/creatures/dragonfly/blink") end end),
stategraphs/SGdragonfly.lua:182-183 if in walk.onenter: if math.random() < .5 then
stategraphs/SGdragonfly.lua:222 if in function@222 (indeterminate): TimeEvent(1*FRAMES, function(inst) if not inst.enraged then inst.SoundEmitter:PlaySound("dontstarve_DLC001/creatures/dragonfly/blink") end end),
stategraphs/SGdragonfly.lua:223 if in function@223 (indeterminate): TimeEvent(2*FRAMES, function(inst) if inst.enraged then inst.SoundEmitter:PlaySound("dontstarve_DLC001/creatures/dragonfly/blink") end end),
stategraphs/SGdragonfly.lua:316-318 if in knockdown.onexit: if inst.enraged then
stategraphs/SGdragonfly.lua:340-345 function function@340: EventHandler("animover", function(inst)
stategraphs/SGdragonfly.lua:380-381 if in knockdown_hit.onexit: if not (inst.sg.statemem.continuesleeping or inst.SoundEmitter:PlayingSound("flying")) then
stategraphs/SGdragonfly.lua:446-453 function flyaway.onexit: onexit = function(inst)
stategraphs/SGdragonfly.lua:874-877 function death.onexit: onexit = function(inst)
stategraphs/SGdragonfly.lua:903-904 if in land.onexit: if y > 0 then
stategraphs/SGdragonfly.lua:949-953 if in loop_onexit: if not inst.sg.statemem.not_interrupted and inst.sg:HasStateTag("grounded") then
stategraphs/SGdragonfly.lua:982-983 if in pst_onexit: if not (inst.sg.statemem.continuesleeping or inst.SoundEmitter:PlayingSound("flying")) then
stategraphs/commonstates.lua:8-9 if in ClearStatusAilments: if inst.components.freezable and inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:11-12 if in ClearStatusAilments: if inst.components.pinnable and inst.components.pinnable:IsStuck() then
stategraphs/commonstates.lua:143-153 function electrocute_recovery_delay: local function electrocute_recovery_delay(inst)
stategraphs/commonstates.lua:168-169 if in update_electrocute_recovery_delay: if dt > delay.max then
stategraphs/commonstates.lua:238-239 if in try_goto_electrocute_state: if inst:HasTag("creaturecorpse") and inst.sg:HasState("corpse_hit") then
stategraphs/commonstates.lua:250-251 elseif in try_goto_electrocute_state: elseif inst.sg:HasState("hit") then
stategraphs/commonstates.lua:252-253 else in try_goto_electrocute_state: else
stategraphs/commonstates.lua:257-269 if in try_goto_electrocute_state: if state ~= "electrocute" then
stategraphs/commonstates.lua:271-272 if in try_goto_electrocute_state: if ongotostatefn then
stategraphs/commonstates.lua:373-374 if in ondeath: if use_corpse_state then
stategraphs/commonstates.lua:398-399 if in function@387: if can_run and (should_run or not can_walk) then
stategraphs/commonstates.lua:1290-1291 if in onenterfrozenpst: if inst.components.freezable == nil then
stategraphs/commonstates.lua:1292-1293 elseif in onenterfrozenpst: elseif inst.components.freezable:IsThawing() then
stategraphs/commonstates.lua:1294-1295 elseif in onenterfrozenpst: elseif not inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:1305-1306 if in onexitfrozen: if not inst.sg.statemem.thawing then
stategraphs/commonstates.lua:1324-1325 if in onenterthawpst: if inst.components.freezable == nil or not inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:1524-1525 if in electrocute.onenter: if inst.SoundEmitter and inst.sounds and inst.sounds.hit then
stategraphs/commonstates.lua:1553-1558 if in electrocute.onexit: if inst.sg.mem.burn_on_electrocute then
stategraphs/commonstates.lua:1631-1636 if in onsleepex: if fallingreason ~= nil and inst.sg:HasStateTag("jumping") then
stategraphs/commonstates.lua:1663-1664 if in function@1661: if inst.sg.mem.sleeping then
stategraphs/commonstates.lua:1667-1668 elseif in function@1661: elseif nextstate ~= nil then
stategraphs/commonstates.lua:1690-1691 if in function@1689: if inst.sg.mem.sleeping and not (inst.components.health ~= nil and inst.components.health:IsDead()) then
stategraphs/commonstates.lua:2501-2507 function DoCorpseErode: local function DoCorpseErode(inst)
stategraphs/commonstates.lua:2509-2527 function TryReplaceWithCorpsePrefab: local function TryReplaceWithCorpsePrefab(inst)
stategraphs/commonstates.lua:2533-2549 function corpse.onenter: onenter = function(inst, loading)
stategraphs/commonstates.lua:2570-2579 function corpse_idle.onenter: onenter = function(inst, start_anim)
stategraphs/commonstates.lua:2586-2596 function corpse_hit.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:2601 function function@2601: FrameEvent(6, function(inst) inst.sg:RemoveStateTag("hit") end),
stategraphs/commonstates.lua:2606-2610 function function@2606: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:2862-2863 if in oncorpsedeathanimover: if inst.AnimState:AnimDone() and is_corpsing then
stategraphs/commonstates.lua:2878-2882 function oncorpsechomped: local function oncorpsechomped(inst, data)
```

## Port

`packages/prefab/src/dragonfly.ts`, `packages/stategraphs/src/SGdragonfly.ts`, `packages/brains/src/dragonflybrain.ts` and
the components `rampingspawner`, `groundpounder` and `stunnable` keep the Lua functions, names and parameter order, and read
their numbers from the schema. `packages/prefab/tests/dragonfly.test.ts` replays every scenario above against them.

Deviations:

- `OnMoistureDelta` is a Lua global without a generated signature; its type is written by hand.
- `GetLavaePos` leaves out `pos.y - .3`: a lavae stands on the ground here.
- `frozen.zip` is a third build, for the frozen states' `swap_frozen`.

Compared with the recordings, as one sequence: state changes, clips and their loops, builds, sounds, targets, attacks and
their numbers, fx, the lavae spawned and what is done to them, facings, collision masks, propagation, loot, the home's
calls and the removal. Also the outcome of every `TryAttack`, eleven local functions' calls in order, and `GOHOME`.

Timing: each operation is within two ticks of Lua's, as in [the bishop](bishop-port.md). Two pounds' rings that fall on one
tick run in either order, so `Ignite` is compared apart. The recording's second player is a test stand-in: the ported world
has one player.

Not compared: the order of the behaviour tree's visits, and the arguments of the function calls.

Not ported: `PushMusic`, `OnIsEngagedDirty` and the ponds' and spawner's engaged events, as `DynamicMusic` has no
`triggeredevent`; `AwardRadialAchievement`; the Winter's Feast builds (`IsSpecialEventActive`); `DynamicShadow`;
`inspectable:RecordViews`; `combat:EnableAreaDamage`; `IsFightingPlayers`, which nothing calls; the corpse branch and
`deathloothandler`; the pound's push of boats and the deprecated point mode. `dragonflyfurnace_blueprint` and
`chesspiece_dragonfly_sketch` have no prefab, so the loot table's entries for them drop nothing.
