# Terrorbeak Lua recording and port checklist

`prefabs/shadowcreature.lua` registers `crawlinghorror` and `terrorbeak` with one constructor, `SGshadowcreature` and
`brains/shadowcreaturebrain.lua`; the data rows differ in art, sounds and stats. The terrorbeak alone gets `followtosea` and
`ExchangeWithOceanTerror`, in a world with an ocean. `crawlinghorror` keeps [its own profile](shadowcreature-config.mjs) for
its construction and what the two share; these replays cover the callbacks, graph and brain of both. Neither has vanilla
skins, and neither is saved (`persists = false`).

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab terrorbeak
pnpm extract:lua --prefab terrorbeak --unexecuted
pnpm extract:lua --prefab terrorbeak --declarations
pnpm extract:lua --prefab terrorbeak --replay
pnpm extract:lua --prefab terrorbeak --check
pnpm extract:lua --prefab crawlinghorror --check
pnpm extract:lua --scaffold prefabs/shadowcreature.lua --state-drafts
pnpm extract:lua --scaffold components/transparentonsanity.lua --state-drafts
pnpm extract:lua --scaffold brains/shadowcreaturebrain.lua --state-drafts
# One state, or any selector of the table below.
pnpm extract:lua --prefab terrorbeak --scaffold "stategraphs/SGshadowcreature.lua#State:teleport_to_sea" --state-drafts
pnpm extract:lua --prefab terrorbeak --scaffold ExchangeWithOceanTerror --state-drafts
```

## Constructor recordings

| Scenario | Records |
| --- | --- |
| `client` | The physics on the SANITY group, four-faced, bank `shadowcreature2`, build `shadow_insanity2_basic`, the tags, half opacity and `transparentonsanity` |
| `master` | The components, listeners, `SGshadowcreature`, the brain, and `followtosea` with `ExchangeWithOceanTerror` |
| `master-no-ocean` | The same without `followtosea` and `ExchangeWithOceanTerror` |

## Replays

Ticks are 1/30 s from the replay's start. Entities do not move unless a step moves them. Every operation, argument and
return value is in [the snapshot](snapshots/terrorbeak.json); `--replay` prints it.

| Replay | Input | States | Clips of the terrorbeak | Combat, spawns and actions | Function calls |
| --- | --- | --- | --- | --- | --- |
| idle | advance 15; animationDone animover; advance 1; advance 68; animationDone animover; advance 30 | appear@0, idle@16, idle@59, walk_start@78, walk@85 | Play appear@0, Play idle_loop loop@16, Play walk_pre@78, Play walk_loop loop@85 | — | 289 |
| follow | advance 15; animationDone animover; advance 1; advance 8; animationDone animover; advance 14; moveTarget [player,10,0,0]; advance 140; targetEvent [player,onremove]; advance 80 | appear@0, idle@16, walk_start@16, walk@25, walk_stop@42 | Play appear@0, Play idle_loop loop@16, Play walk_pre@16, Play walk_loop loop@25, Play walk_pst@42 | — | 657 |
| attack | advance 15; animationDone animover; advance 1; advance 73; animationDone animover; advance 7; animationDone animover; advance 4; moveTarget [player,2,0,0]; advance 26; animationDone animqueueover; advance 30 | appear@0, idle@16, taunt@49, idle@90, walk_start@90, walk@97, attack@104, idle@127, walk_start@127, attack@152 | Play appear@0, Play idle_loop loop@16, Play taunt@49, Play idle_loop loop@90, Play walk_pre@90, Play walk_loop loop@97, Play atk_pre@104, Push atk@104, Play idle_loop loop@127, Play walk_pre@127, Play atk_pre@152, Push atk@152 | SetTarget(player)@45, DoAttack(player)@121 | 375 |
| attack-taunt | advance 15; animationDone animover; advance 1; target player; event doattack data {target:player}; advance 23; sanity [player2,true]; animationDone animqueueover; advance 40; animationDone animover; advance 60 | appear@0, idle@16, attack@17, taunt@40, idle@80, idle@123 | Play appear@0, Play idle_loop loop@16, Play atk_pre@17, Push atk@17, Play taunt@40, Play idle_loop loop@80 | SetTarget(player)@16, DoAttack(player)@34, SetTarget(player2)@108 | 24 |
| reflected | advance 15; animationDone animover; advance 1; target player; event doattack data {target:player}; advance 20 | appear@0, idle@16, attack@17, hit@35 | Play appear@0, Play idle_loop loop@16, Play atk_pre@17, Push atk@17, Play disappear@35 | SetTarget(player)@16, DoAttack(player)@34, SetTarget(player)@34, ShareTarget(player)@34 | 11 |
| hit | advance 15; animationDone animover; advance 1; event attacked data {attacker:player,damage:10}; advance 5; event attacked data {attacker:player,damage:10}; advance 8; animationDone animover; advance 16; animationDone animover; advance 2; event doattack data {target:player}; advance 5; event attacked data {attacker:player,damage:10}; advance 5 | appear@0, idle@16, hit@17, appear@30, idle@46, attack@48 | Play appear@0, Play idle_loop loop@16, Play disappear@17, Play appear@30, Play idle_loop loop@46, Play atk_pre@48, Push atk@48 | SetTarget(player)@16, ShareTarget(player)@16, SetTarget(player)@21, ShareTarget(player)@21, Teleport()@30, SetTarget(player)@52, ShareTarget(player)@52 | 25 |
| hit-stranded | advance 15; animationDone animover; advance 1; event attacked data {attacker:player,damage:10}; advance 13; animationDone animover; advance 2 | appear@0, idle@16, hit@17, appear@30 | Play appear@0, Play idle_loop loop@16, Play disappear@17, Play appear@30 | SetTarget(player)@16, ShareTarget(player)@16 | 11 |
| death | advance 15; animationDone animover; advance 1; event death data {afflicter:player}; advance 14; animationDone animover; advance 150 | appear@0, idle@16, death@17 | Play appear@0, Play idle_loop loop@16, Play disappear@17 | DropLoot()@17, Hide()@31, SetTarget(player)@45, Remove()@167 | 14 |
| death-crazy | advance 15; animationDone animover; advance 1; event death data {afflicter:bernie}; advance 160; animationDone animover; advance 2 | appear@0, idle@16, death@17 | Play appear@0, Play idle_loop loop@16, Play disappear@17 | SetLoot()@16, DropLoot()@17, Remove()@177 | 10 |
| death-vault | advance 15; animationDone animover; advance 1; event death data {}; advance 2 | appear@0, idle@16, death@17 | Play appear@0, Play idle_loop loop@16, Play disappear@17 | SetLoot()@16, DropLoot()@17 | 6 |
| despawn | advance 15; animationDone animover; advance 1; advance 3; instanceField [wantstodespawn,true]; advance 53; animationDone animover; advance 150 | appear@0, idle@16, idle@59, disappear@59 | Play appear@0, Play idle_loop loop@16, Play disappear@59 | Hide()@73, Remove()@209 | 11 |
| despawn-walk | advance 15; animationDone animover; advance 1; advance 4; instanceField [wantstodespawn,true]; advance 4; animationDone animover; advance 10 | appear@0, idle@16, walk_start@16, walk@25, disappear@26 | Play appear@0, Play idle_loop loop@16, Play walk_pre@16, Play walk_loop loop@25, Play disappear@26 | — | 108 |
| despawn-bernie | advance 15; animationDone animover; advance 1; target bernie; advance 50; instanceField [wantstodespawn,true]; advance 50 | appear@0, idle@16, idle@59, idle@102, disappear@102 | Play appear@0, Play idle_loop loop@16, Play disappear@102 | SetTarget(bernie)@16 | 14 |
| despawn-sane | advance 15; animationDone animover; advance 1; target player; instanceField [wantstodespawn,true]; advance 260 | appear@0, idle@16, idle@59, idle@102, idle@145, disappear@145 | Play appear@0, Play idle_loop loop@16, Play disappear@145 | SetTarget(player)@16 | 20 |
| dispelled | advance 15; animationDone animover; advance 1; target player; event dispelsanityshadowcreature; advance 4; event dispelsanityshadowcreature; event attacked data {attacker:player,damage:10}; advance 4 | appear@0, idle@16, disappear@17 | Play appear@0, Play idle_loop loop@16, Play disappear@17 | SetTarget(player)@16, SetTarget(player)@20, ShareTarget(player)@20 | 9 |
| deaggro | advance 15; animationDone animover; advance 1; target player; advance 60; sanity [player,false]; advance 50; sanity [player,true]; advance 50; sanity [player,false]; advance 138; animationDone animover; advance 10 | appear@0, idle@16, idle@59, idle@102, idle@145, idle@188, idle@231, idle@274, taunt@274, idle@315 | Play appear@0, Play idle_loop loop@16, Play taunt@274, Play idle_loop loop@315 | SetTarget(player)@16, DropTarget()@274 | 34 |
| deaggro-walk | advance 15; animationDone animover; advance 1; target player; locomotor [WalkInDirection,0]; advance 7; animationDone animover; advance 290 | appear@0, idle@16, walk_start@17, walk@24, walk@58, walk@92, walk@126, walk@160, walk@194, walk@228, walk@262, walk@296, taunt@296 | Play appear@0, Play idle_loop loop@16, Play walk_pre@17, Play walk_loop loop@24, Play walk_loop loop@58, Play walk_loop loop@92, Play walk_loop loop@126, Play walk_loop loop@160, Play walk_loop loop@194, Play walk_loop loop@228, Play walk_loop loop@262, Play walk_loop loop@296, Play taunt@296 | SetTarget(player)@16, DropTarget()@296 | 48 |
| harass | advance 15; animationDone animover; advance 1; advance 40; animationDone animover; advance 10; moveTarget [player,2,0,0]; advance 47; animationDone animover; advance 7; animationDone animover; advance 60; event attacked data {attacker:player,damage:10}; advance 14; animationDone animover; advance 16; animationDone animover; advance 30 | appear@0, idle@16, walk_start@50, walk@57, taunt@73, idle@114, walk_start@114, walk@121, walk@155, hit@181, appear@195, idle@211, attack@213 | Play appear@0, Play idle_loop loop@16, Play walk_pre@50, Play walk_loop loop@57, Play taunt@73, Play idle_loop loop@114, Play walk_pre@114, Play walk_loop loop@121, Play walk_loop loop@155, Play disappear@181, Play appear@195, Play idle_loop loop@211, Play atk_pre@213, Push atk@213 | SetTarget(player)@45, SetTarget(player)@180, ShareTarget(player)@180, Teleport()@195, DoAttack(player)@230 | 560 |
| retarget | advance 15; animationDone animover; advance 1; advance 45; moveTarget [player2,9,0,0]; advance 90 | appear@0, idle@16, idle@59, idle@102, idle@145 | Play appear@0, Play idle_loop loop@16 | SetTarget(player)@45, SetTarget(player2)@135 | 25 |
| vault | advance 15; animationDone animover; advance 1; advance 200 | appear@0, idle@16, idle@59, idle@102, idle@145, idle@188 | Play appear@0, Play idle_loop loop@16 | SetTarget(tower2)@45 | 26 |
| vault-empty | advance 15; animationDone animover; advance 1; advance 45 | appear@0, idle@16, idle@59 | Play appear@0, Play idle_loop loop@16 | SetTarget(player)@45 | 12 |
| panic | advance 15; animationDone animover; advance 1; instanceField [_shadow_creature_panic_task,true]; advance 60 | appear@0, idle@16, walk_start@18 | Play appear@0, Play idle_loop loop@16, Play walk_pre@18 | SetTarget(player)@45 | 105 |
| sea | advance 15; animationDone animover; advance 1; advance 87; animationDone animqueueover; advance 2 | appear@0, idle@16, taunt@49, teleport_to_sea@50 | Play appear@0, Play idle_loop loop@16, Play taunt@49, Play taunt@50, Push disappear@50 | SetTarget(player)@45, SpawnPrefab(shadow_teleport_out)@50, SpawnPrefab(shadow_teleport_out)@91, SpawnPrefab(oceanhorror)@104, SetPercent()@104, SetTarget(player)@104, PushEvent(newcombattarget)@104, PushEvent(ms_exchangeshadowcreature)@104, SpawnPrefab(shadow_teleport_in)@104, Remove()@104 | 263 |
| sea-inland | instanceCall ExchangeWithOceanTerror; advance 15; animationDone animover; advance 1; target player; event teleport_to_sea; advance 10; event teleport_to_sea; advance 44; animationDone animqueueover; advance 2 | appear@0, idle@16, teleport_to_sea@17 | Play appear@0, Play idle_loop loop@16, Play taunt@17, Push disappear@17 | SetTarget(player)@16, SpawnPrefab(shadow_teleport_out)@17, SpawnPrefab(shadow_teleport_out)@58, Remove()@71 | 11 |
| sea-busy | advance 15; animationDone animover; advance 1; target player; event doattack data {target:player}; advance 2; event teleport_to_sea; advance 2; goToState hit; event teleport_to_sea; advance 2; goToState idle; instanceCall ExchangeWithOceanTerror; event teleport_to_sea; advance 2 | appear@0, idle@16, attack@17, hit@20, idle@22, teleport_to_sea@23 | Play appear@0, Play idle_loop loop@16, Play atk_pre@17, Push atk@17, Play disappear@20, Play idle_loop loop@22, Play taunt@23, Push disappear@23 | SetTarget(player)@16, SpawnPrefab(shadow_teleport_out)@23 | 14 |
| gohome | advance 15; animationDone animover; advance 1; bufferedAction {name:GOHOME,target:home}; advance 2 | appear@0, idle@16, action@16 | Play appear@0, Play idle_loop loop@16 | ACTIONS.GOHOME()@16, Remove()@16 | 4 |
| callbacks | callback sanityaura.aurafn args [player] capture true; instanceCall HostileToPlayerTest args [sane] capture true; target sane; callback sanityaura.aurafn args [player] capture true; callback sanityaura.aurafn args [sane] capture true; instanceCall HostileToPlayerTest args [player] capture true; instanceCall HostileToPlayerTest args [sane] capture true; instanceCall HostileToPlayerTest args [dominant] capture true; callback combat.onkilledbyother args [player]; callback combat.onkilledbyother args [pig]; advance 1 | appear@0 | Play appear@0 | SetTarget(sane)@0, DoDelta()@0 | 13 |

## Declared functions

The scaffold column is the selector for `--prefab terrorbeak --scaffold`. The last column counts the recorded calls, names
their replays and shows the first call's arguments and returned values.

| Selector | Function | Referenced by | Replay calls |
| --- | --- | --- | --- |
| `behaviours/chaseandattack.lua#@1:39` | `ChaseAndAttack._ctor(self, inst, max_chase_time, give_up_dist, max_attacks, findnewtargetfn, walk, distance_from_ocean_target)` | brain tree 1.3.3 ChaseAndAttack<br>constructed by brains/shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart | 7× (idle, follow, attack, …); ({…}, #1, 100, nil, nil, nil, nil, nil) → — |
| `behaviours/chaseandattack.lua#ChaseAndAttack:__tostring` | `ChaseAndAttack:__tostring()` method | brain tree 1.3.3 ChaseAndAttack<br>constructed by brains/shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart | not entered |
| `behaviours/chaseandattack.lua#ChaseAndAttack:OnStop` | `ChaseAndAttack:OnStop()` method | brain tree 1.3.3 ChaseAndAttack<br>constructed by brains/shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart | not entered |
| `behaviours/chaseandattack.lua#ChaseAndAttack:OnAttackOther` | `ChaseAndAttack:OnAttackOther()` method | brain tree 1.3.3 ChaseAndAttack<br>constructed by brains/shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart +1 | not entered |
| `behaviours/chaseandattack.lua#ChaseAndAttack:Visit` | `ChaseAndAttack:Visit()` method | brain tree 1.3.3 ChaseAndAttack<br>constructed by brains/shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart | run as a graph callback or node visit |
| `behaviours/doaction.lua#@1:33` | `DoAction._ctor(self, inst, getactionfn, name, run, timeout)` | brain tree 1.2.3 DoAction<br>constructed by brains/shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart | 7× (idle, follow, attack, …); ({…}, #1, fn, nil, nil, nil) → — |
| `behaviours/doaction.lua#DoAction:OnFail` | `DoAction:OnFail()` method | brain tree 1.2.3 DoAction<br>constructed by brains/shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart +1 | not entered |
| `behaviours/doaction.lua#DoAction:OnSucceed` | `DoAction:OnSucceed()` method | brain tree 1.2.3 DoAction<br>constructed by brains/shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart +1 | not entered |
| `behaviours/doaction.lua#DoAction:Visit` | `DoAction:Visit()` method | brain tree 1.2.3 DoAction<br>constructed by brains/shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart | run as a graph callback or node visit |
| `behaviours/follow.lua#@1:31` | `Follow._ctor(self, inst, target, min_dist, target_dist, max_dist, canrun, alwayseval, inlimbo_invalid)` | brain tree 1.4.3.1.3 Follow<br>brain tree 1.6 Follow +1 | 14× (idle, follow, attack, …); ({…}, #1, fn, 0, 4, 5, nil, nil, nil) → — |
| `behaviours/follow.lua#Follow:GetTarget` | `Follow:GetTarget()` method | brain tree 1.4.3.1.3 Follow<br>brain tree 1.6 Follow +2 | 87× (idle, follow, attack, …); ({…}) → nil |
| `behaviours/follow.lua#Follow:EvaluateDistances` | `Follow:EvaluateDistances()` method | brain tree 1.4.3.1.3 Follow<br>brain tree 1.6 Follow +2 | 27× (follow, despawn-walk, harass); ({…}) → — |
| `behaviours/follow.lua#Follow:DBString` | `Follow:DBString()` method | brain tree 1.4.3.1.3 Follow<br>brain tree 1.6 Follow +1 | not entered |
| `behaviours/follow.lua#_distsq` | `_distsq(inst, targ)` | behaviours/follow.lua:76 Follow:Visit | 48× (follow, despawn-walk, harass); (#1, #0) → 1600, (40, 0, 0) |
| `behaviours/follow.lua#Follow:AreDifferentPlatforms` | `Follow:AreDifferentPlatforms(inst, target)` method | brain tree 1.4.3.1.3 Follow<br>brain tree 1.6 Follow +2 | 51× (follow, despawn-walk, harass); ({…}, #1, #0) → false |
| `behaviours/follow.lua#Follow:Visit` | `Follow:Visit()` method | brain tree 1.4.3.1.3 Follow<br>brain tree 1.6 Follow +1 | run as a graph callback or node visit |
| `behaviours/panic.lua#@1:30` | `Panic._ctor(self, inst)` | constructed by brains/braincommon.lua:119 BrainCommon.PanicTriggerShadowCreature | 7× (idle, follow, attack, …); ({…}, #1) → — |
| `behaviours/panic.lua#Panic:Visit` | `Panic:Visit()` method | constructed by brains/braincommon.lua:119 BrainCommon.PanicTriggerShadowCreature | run as a graph callback or node visit |
| `behaviours/panic.lua#Panic:PickNewDirection` | `Panic:PickNewDirection()` method | constructed by brains/braincommon.lua:119 BrainCommon.PanicTriggerShadowCreature<br>behaviours/panic.lua:7 Panic:Visit | 5× (panic); ({…}) → — |
| `behaviours/wander.lua#@8:31` | `Wander._ctor(self, inst, homelocation, max_dist, times, getdirectionFn, setdirectionFn, checkpointFn, data)` | brain tree 1.5.3 Wander<br>brain tree 1.7 Wander +1 | 14× (idle, follow, attack, …); ({…}, #1, fn, 20, {…}, fn, nil, nil, nil) → — |
| `behaviours/wander.lua#Wander:Visit` | `Wander:Visit()` method | brain tree 1.5.3 Wander<br>brain tree 1.7 Wander +1 | run as a graph callback or node visit |
| `behaviours/wander.lua#tostring_float` | `tostring_float(f)` | behaviours/wander.lua:76 Wander:DBString | not entered |
| `behaviours/wander.lua#Wander:DBString` | `Wander:DBString()` method | brain tree 1.5.3 Wander<br>brain tree 1.7 Wander +1 | not entered |
| `behaviours/wander.lua#Wander:GetHomePos` | `Wander:GetHomePos()` method | brain tree 1.5.3 Wander<br>brain tree 1.7 Wander +4 | 91× (idle, follow, attack, …); ({…}) → nil |
| `behaviours/wander.lua#Wander:GetDistFromHomeSq` | `Wander:GetDistFromHomeSq()` method | brain tree 1.5.3 Wander<br>brain tree 1.7 Wander +3 | 91× (idle, follow, attack, …); ({…}) → nil |
| `behaviours/wander.lua#Wander:IsFarFromHome` | `Wander:IsFarFromHome()` method | brain tree 1.5.3 Wander<br>brain tree 1.7 Wander +3 | 91× (idle, follow, attack, …); ({…}) → false |
| `behaviours/wander.lua#Wander:GetMaxDistSq` | `Wander:GetMaxDistSq()` method | brain tree 1.5.3 Wander<br>brain tree 1.7 Wander +2 | 37× (follow, attack, harass, …); ({…}) → 400 |
| `behaviours/wander.lua#Wander:Wait` | `Wander:Wait(t)` method | brain tree 1.5.3 Wander<br>brain tree 1.7 Wander +4 | 11× (idle, follow, attack, …); ({…}, 2.5) → — |
| `behaviours/wander.lua#Wander:PickNewDirection` | `Wander:PickNewDirection()` method | brain tree 1.5.3 Wander<br>brain tree 1.7 Wander +2 | 3× (idle, follow, harass); ({…}) → — |
| `behaviours/wander.lua#Wander:HoldPosition` | `Wander:HoldPosition()` method | brain tree 1.5.3 Wander<br>brain tree 1.7 Wander +2 | 1× (follow); ({…}) → — |
| `brains/braincommon.lua#ShouldTriggerPanicShadowCreature` | `ShouldTriggerPanicShadowCreature(inst)` | braincommon.lua:119 BrainCommon.PanicTriggerShadowCreature | 139× (idle, follow, attack, …); (#1) → false |
| `brains/braincommon.lua#BrainCommon.PanicTriggerShadowCreature` | `BrainCommon.PanicTriggerShadowCreature(inst)` | brain tree 1.1 BrainCommon.PanicTriggerShadowCreature | 7× (idle, follow, attack, …); (#1) → {…} |
| `brains/shadowcreaturebrain.lua#ShadowCreatureBrain:SetTarget` | `ShadowCreatureBrain:SetTarget(target)` method | brain ShadowCreatureBrain:SetTarget<br>shadowcreaturebrain.lua:38 ShadowCreatureBrain:OnStop +1 | 11× (idle, follow, attack, …); ({…}, nil) → — |
| `brains/shadowcreaturebrain.lua#ShadowCreatureBrain:OnStop` | `ShadowCreatureBrain:OnStop()` method | brain ShadowCreatureBrain:OnStop | not entered |
| `brains/shadowcreaturebrain.lua#ShouldAttack` | `ShouldAttack(self)` | brain ShouldAttack<br>shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart +1 | 199× (idle, follow, attack, …); ({…}) → true |
| `brains/shadowcreaturebrain.lua#ShouldHarass` | `ShouldHarass(self)` | brain ShouldHarass<br>shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart +1 | 93× (idle, follow, attack, …); ({…}) → false |
| `brains/shadowcreaturebrain.lua#ShouldChaseAndHarass` | `ShouldChaseAndHarass(self)` | brain ShouldChaseAndHarass<br>shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart +1 | 7× (harass); ({…}) → true |
| `brains/shadowcreaturebrain.lua#GetHarassWanderDir` | `GetHarassWanderDir(self)` | brain GetHarassWanderDir<br>shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart +1 | 1× (harass); ({…}) → 3.142 |
| `brains/shadowcreaturebrain.lua#targetatsea` | `targetatsea(inst)` | brain targetatsea<br>shadowcreaturebrain.lua:81 ShadowCreatureBrain:OnStart +1 | 118× (idle, follow, attack, …); (#1) → — |
| `brains/shadowcreaturebrain.lua#teleport` | `teleport(inst)` | brain teleport<br>brain tree 1.2.3 DoAction argument 2 +1 | 7× (sea); (#1) → — |
| `brains/shadowcreaturebrain.lua#ShadowCreatureBrain:OnStart` | `ShadowCreatureBrain:OnStart()` method | brain ShadowCreatureBrain:OnStart | 7× (idle, follow, attack, …); ({…}) → — |
| `brains/shadowcreaturebrain.lua#@88:16` | `function@88()` | brain tree 1.2 IfNode argument 1 | 118× (idle, follow, attack, …); () → — |
| `brains/shadowcreaturebrain.lua#@90:19` | `function@90()` | brain tree 1.3 WhileNode argument 1 | 199× (idle, follow, attack, …); () → true |
| `brains/shadowcreaturebrain.lua#@91:19` | `function@91()` | brain tree 1.4 WhileNode argument 1 | 93× (idle, follow, attack, …); () → false |
| `brains/shadowcreaturebrain.lua#@93:27` | `function@93()` | brain tree 1.4.3.1 WhileNode argument 1 | 7× (harass); () → true |
| `brains/shadowcreaturebrain.lua#@94:39` | `function@94()` | brain tree 1.4.3.1.3 Follow argument 2 | 5× (harass); () → #0 |
| `brains/shadowcreaturebrain.lua#@95:28` | `function@95()` | brain tree 1.4.3.2 ActionNode argument 1 | 1× (harass); () → — |
| `brains/shadowcreaturebrain.lua#@102:19` | `function@102()` | brain tree 1.5 WhileNode argument 1 | 101× (idle, follow, attack, …); () → false |
| `brains/shadowcreaturebrain.lua#@103:31` | `function@103()` | brain tree 1.5.3 Wander argument 2 | 4× (harass); () → (2, 0, 0) |
| `brains/shadowcreaturebrain.lua#@103:131` | `function@103()` | brain tree 1.5.3 Wander argument 5 | 4× (harass); () → (2, 0, 0) |
| `brains/shadowcreaturebrain.lua#@104:27` | `function@104()` | brain tree 1.6 Follow argument 2 | 82× (idle, follow, attack, …); () → nil |
| `brains/shadowcreaturebrain.lua#@105:27` | `function@105()` | brain tree 1.7 Wander argument 2 | 88× (idle, follow, attack, …); () → nil |
| `prefabs/shadowcreature.lua#keeptargetfn` | `keeptargetfn(inst, target)` | SGshadowcreature.lua:72 TryDropTarget | 44× (attack, attack-taunt, hit, …); (#1, #0) → true |
| `prefabs/shadowcreature.lua#ExchangeWithOceanTerror` | `ExchangeWithOceanTerror(inst)` | SGshadowcreature.lua:304 function@304 | 4× (sea, sea-inland, sea-busy); (#1) → — |
| `stategraphs/commonstates.lua#@387:37` | `function@387(inst)` | shadowcreature event locomote | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#idleonanimover` | `idleonanimover(inst)` | shadowcreature walk_stop event animqueueover | not entered |
| `stategraphs/commonstates.lua#get_loco_anim` | `get_loco_anim(inst, override, default)` | commonstates.lua:710 walk.onenter<br>commonstates.lua:682 walk_start.onenter +1 | 26× (idle, follow, attack, …); (#1, nil, walk_pre) → walk_pre |
| `stategraphs/commonstates.lua#walkonanimover` | `walkonanimover(inst)` | shadowcreature walk_start event animover | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#walkontimeout` | `walkontimeout(inst)` | shadowcreature walk.ontimeout | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#walk_start.onenter` | `walk_start.onenter(inst)` | shadowcreature walk_start.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#walk.onenter` | `walk.onenter(inst)` | shadowcreature walk.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#walk_stop.onenter` | `walk_stop.onenter(inst)` | shadowcreature walk_stop.onenter | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#canteleport` | `canteleport(inst)` | SGshadowcreature.lua:27 function@27 | 12× (sea, sea-inland, sea-busy); (#1) → true |
| `stategraphs/SGshadowcreature.lua#@16:30` | `function@16(inst)` | shadowcreature event attacked | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@21:27` | `function@21(inst)` | shadowcreature event death | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@22:30` | `function@22(inst, data)` | shadowcreature event doattack | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@27:37` | `function@27(inst)` | shadowcreature event teleport_to_sea | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@28:48` | `function@28(inst)` | shadowcreature event dispelsanityshadowcreature | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#onattackreflected` | `onattackreflected(inst)` | SGshadowcreature.lua:131 function@131 | 1× (reflected); (#1) → — |
| `stategraphs/SGshadowcreature.lua#FinishExtendedSound` | `FinishExtendedSound(inst, soundid)` | SGshadowcreature.lua:51 PlayExtendedSound | 15× (follow, attack, death, …); (#1, 0) → — |
| `stategraphs/SGshadowcreature.lua#PlayExtendedSound` | `PlayExtendedSound(inst, soundname)` | SGshadowcreature.lua:206 appear.onenter<br>SGshadowcreature.lua:119 attack.onenter +4 | 55× (idle, follow, attack, …); (#1, appear) → — |
| `stategraphs/SGshadowcreature.lua#OnAnimOverRemoveAfterSounds` | `OnAnimOverRemoveAfterSounds(inst)` | shadowcreature death event animover<br>shadowcreature disappear event animover | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#TryDropTarget` | `TryDropTarget(inst)` | SGshadowcreature.lua:206 appear.onenter<br>SGshadowcreature.lua:147 function@147 +2 | 103× (idle, follow, attack, …); (#1) → — |
| `stategraphs/SGshadowcreature.lua#TryDespawn` | `TryDespawn(inst)` | SGshadowcreature.lua:95 idle.onenter<br>SGshadowcreature.lua:317 function@317 | 72× (idle, follow, attack, …); (#1) → — |
| `stategraphs/SGshadowcreature.lua#idle.onenter` | `idle.onenter(inst)` | shadowcreature idle.onenter | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#idle.ontimeout` | `idle.ontimeout(inst)` | shadowcreature idle.ontimeout | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#attack.onenter` | `attack.onenter(inst, target)` | shadowcreature attack.onenter | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@130:34` | `function@130(inst)` | shadowcreature attack timeline 14 | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@131:25` | `function@131(inst)` | shadowcreature attack timeline 16 | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@138:19` | `function@138(inst)` | shadowcreature attack timeline 17 | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@147:43` | `function@147(inst)` | shadowcreature attack event animqueueover | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#hit.onenter` | `hit.onenter(inst)` | shadowcreature hit.onenter | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@170:38` | `function@170(inst)` | shadowcreature hit event animover | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#taunt.onenter` | `taunt.onenter(inst)` | shadowcreature taunt.onenter | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@198:38` | `function@198(inst)` | shadowcreature taunt event animover | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#appear.onenter` | `appear.onenter(inst)` | shadowcreature appear.onenter | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@215:38` | `function@215(inst)` | shadowcreature appear event animover | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#death.onenter` | `death.onenter(inst)` | shadowcreature death.onenter | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#death.onexit` | `death.onexit(inst)` | shadowcreature death.onexit | not entered |
| `stategraphs/SGshadowcreature.lua#disappear.onenter` | `disappear.onenter(inst)` | shadowcreature disappear.onenter | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#disappear.onexit` | `disappear.onexit(inst)` | shadowcreature disappear.onexit | not entered |
| `stategraphs/SGshadowcreature.lua#action.onenter` | `action.onenter(inst, playanim)` | shadowcreature action.onenter | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@274:38` | `function@274(inst)` | shadowcreature action event animover | not entered |
| `stategraphs/SGshadowcreature.lua#teleport_to_sea.onenter` | `teleport_to_sea.onenter(inst, playanim)` | shadowcreature teleport_to_sea.onenter | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@294:34` | `function@294(inst)` | shadowcreature teleport_to_sea timeline 40 | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@304:43` | `function@304(inst)` | shadowcreature teleport_to_sea event animqueueover | run as a graph callback or node visit |
| `stategraphs/SGshadowcreature.lua#@317:17` | `function@317(inst)` | shadowcreature walk timeline 0<br>shadowcreature argument of CommonStates.AddWalkStates | run as a graph callback or node visit |

## Clips

`clipsNotInBank` and `dynamicClips` are empty: every clip the graph plays is a literal of the `shadowcreature2` bank. `appear`,
`disappear` and `taunt` serve all facings; the others have right, up, left and down. `atk`, `walk_pre`, `walk_loop` and
`walk_pst` differ in length by facing; the replays use the side's.

## Not executed

The replays execute every function of `prefabs/shadowcreature.lua`; `--unexecuted` also lists its twelve callbacks, since that
list counts the construction alone. Of its lines only 100 is left (`forcedespawn` already set when the graph asks
`ShouldKeepTarget`). Of `SGshadowcreature`: the `onexit` of `death` and `disappear`, which end in `Remove`, and `action`'s
`animover`, as `GOHOME` removes the entity. Of the brain: `OnStop`, and `SetTarget` with an invalid target.

The behaviours and shared files, in the `--unexecuted` format:

```text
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
behaviours/doaction.lua:26-39 if in DoAction:Visit: if action then
behaviours/doaction.lua:45-55 if in DoAction:Visit: if self.status == RUNNING then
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
brains/shadowcreaturebrain.lua:21-22 if in ShadowCreatureBrain:SetTarget: if not target:IsValid() then
brains/shadowcreaturebrain.lua:38-40 function ShadowCreatureBrain:OnStop: function ShadowCreatureBrain:OnStop()
stategraphs/SGshadowcreature.lua:27 if in function@27 (indeterminate): EventHandler("teleport_to_sea", function(inst) if canteleport(inst) then inst.sg:GoToState("teleport_to_sea") end end),
stategraphs/SGshadowcreature.lua:238-240 function death.onexit: onexit = function(inst)
stategraphs/SGshadowcreature.lua:260-262 function disappear.onexit: onexit = function(inst)
stategraphs/SGshadowcreature.lua:274 function function@274: EventHandler("animover", function(inst) inst.sg:GoToState("idle") end),
stategraphs/commonstates.lua:398-399 if in function@387: if can_run and (should_run or not can_walk) then
stategraphs/commonstates.lua:553-557 function idleonanimover: local function idleonanimover(inst)
stategraphs/commonstates.lua:683-684 if in walk_start.onenter: if fns ~= nil and fns.startonenter ~= nil then -- this has to run before WalkForward so that startonenter has a chance to update the walk speed
stategraphs/commonstates.lua:686-687 if in walk_start.onenter: if delaystart then
stategraphs/commonstates.lua:711-712 if in walk.onenter: if fns ~= nil and fns.walkonenter ~= nil then
stategraphs/commonstates.lua:737-738 if in walk_stop.onenter: if fns ~= nil and fns.endonenter ~= nil then
stategraphs/commonstates.lua:741-742 if in walk_stop.onenter: if softstop == true or (type(softstop) == "function" and softstop(inst)) then
```

## Port

`packages/prefab/src/shadowcreature.ts`, `packages/stategraphs/src/SGshadowcreature.ts`,
`packages/brains/src/shadowcreaturebrain.ts` and `packages/componets/src/transparentonsanity.ts` keep the Lua functions,
names and parameter order, and read their numbers from the schema. `packages/prefab/tests/terrorbeak.test.ts` replays every
scenario above against them except `replay-vault` and `replay-death-vault`, whose branches are not ported.

Compared with the recordings, as one sequence: state changes, clips and their loops, sounds, targets, attacks, shared
targets, loot, fx, teleports, action commits and the removal. Also the outcome of every `TryAttack`, the points walked to,
and each prefab function's calls with their entities and results.

Timing: each operation is within two ticks of Lua's, as in [the lavae](lavae-port.md), and one more for every restart of
`idle` or `walk` before it, as each restart is such a timeout. The calls are compared function by function, as the
retarget task and a restarted state may swap.

Not compared: the order of the behaviour tree's visits, and the calls of the graph's and brain's own functions.

Not ported:

- The vault's targets and loot (`shadowcreature.lua` 41-43, 48, 57-87 and 183-191): there is no vault.
- `oceanhorror` (`oceanshadowcreature.lua`), so the scene gives no `spawnOceanHorror` and a terrorbeak stays on land. The
  sea replays run `teleport_to_sea` and `ExchangeWithOceanTerror` with a stand-in.
- `shadowcreaturespawner`, and with it `ms_exchangeshadowcreature` (219).
