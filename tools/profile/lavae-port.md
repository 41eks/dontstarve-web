# Lavae Lua recording and port checklist

`prefabs/lavae.lua:183` registers `lavae` alone: `fn` with `SGlavae` and `brains/lavaebrain.lua`. Its trail,
`lavae_move_fx`, is `prefabs/lavae_move_fx.lua`'s and has [its own profile](lavae-move-fx-config.mjs), which also records
`hutch_move_fx`. Not applicable: `lavae_pet` (`prefabs/lavae_pet.lua`), which shares the art and the graph. The lavae has no
skins and no `OnSave`: `health`, `timer` and `entitytracker` save. The replays' `dragonfly` stands for the tracked mother,
with the original `grouptargeter.lua`.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
python3 packages/prefab/scripts/import-rocks.py --prefab lavae --check
python3 packages/prefab/scripts/import-stagehand-sounds.py --prefab lavae --check
for prefab in lavae lavae_move_fx; do
  pnpm extract:lua --prefab $prefab
  pnpm extract:lua --prefab $prefab --unexecuted
  pnpm extract:lua --prefab $prefab --check
done
pnpm extract:lua --prefab lavae --declarations
pnpm extract:lua --prefab lavae --replay
pnpm extract:lua --scaffold prefabs/lavae.lua --state-drafts
pnpm extract:lua --scaffold prefabs/lavae_move_fx.lua --state-drafts
pnpm extract:lua --scaffold brains/lavaebrain.lua --state-drafts
# One state, or any selector of the table below.
pnpm extract:lua --prefab lavae --scaffold "stategraphs/SGlavae.lua#State:attack" --state-drafts
pnpm extract:lua --prefab lavae --scaffold "stategraphs/SGlavae.lua#SpawnMoveFx" --state-drafts
```

## Constructor recordings

| Scenario | Records |
| --- | --- |
| `client` | The physics without `COLLISION.GIANTS`, shadow 2 × 1, six-faced, bank and build `lavae`, four tags, the light |
| `master` | The components, `SGlavae`, the brain, the listeners, the 30 s `selfdestruct` timer and the shared loot tables |
| `lavae_move_fx` client and master, `hutch_move_fx` client and master | The scale range, the variation's clip, layer and sort order, and the proxy's removal after 1 s |

## Replays

Ticks are 1/30 s from the replay's start. Entities do not move unless a step moves them. Every operation, argument and
return value is in [the snapshot](snapshots/lavae.json); `--replay` prints it.

| Replay | Input | States | Clips of the lavae | Combat, spawns and actions | Function calls |
| --- | --- | --- | --- | --- | --- |
| idle | componentCall [entitytracker,TrackEntity,mother,dragonfly]; advance 125 | idle@0, idle@61 | Play idle loop@0, Play idle loop@61 | — | 31 |
| gohome | advance 46; advance 30; advance 24; animationDone animover; advance 1 | idle@0, idle@61, gohome@63 | Play idle loop@0, Play idle loop@61, Play taunt@63 | ACTIONS.GOHOME()@63, Remove()@101 | 100 |
| gohome-self | advance 46; advance 30; advance 24; animationDone animover; advance 1 | idle@0, idle@61, gohome@63 | Play idle loop@0, Play idle loop@61, Play taunt@63 | ACTIONS.GOHOME()@63, Remove()@101 | 100 |
| gohome-lost | advance 46; advance 30; advance 10; removeTarget pond; advance 27; animationDone animover; advance 1 | idle@0, idle@61, gohome@63, gohome@88 | Play idle loop@0, Play idle loop@61, Play taunt@63, Play taunt@88 | ACTIONS.GOHOME()@63, ACTIONS.GOHOME()@88, Remove()@114 | 129 |
| chase | componentCall [entitytracker,TrackEntity,mother,dragonfly]; advance 60; animationDone animover; advance 2; animationDone animover; advance 14; animationDone animover; advance 6; moveTarget [player,4,0,0]; advance 36; animationDone animqueueover; advance 24; animationDone animover; advance 4 | idle@0, taunt@32, idle@61, walk_start@61, walk@63, walk@77, attack@85, taunt@119, idle@143 | Play idle loop@0, Play taunt@32, Play idle loop@61, Play walk_pre@61, Play walk_loop@63, Play walk_loop@77, Play atk_pre@85, Push atk@85, Push atk_pst@85, Play taunt@119, Play idle loop@143 | SetTarget(player)@27, SpawnPrefab(lavae_move_fx)@64, SetVariation()@64, SpawnPrefab(lavae_move_fx)@67, SetVariation()@67, SpawnPrefab(lavae_move_fx)@70, SetVariation()@70, SpawnPrefab(lavae_move_fx)@73, SetVariation()@73, SpawnPrefab(lavae_move_fx)@76, SetVariation()@76, SpawnPrefab(lavae_move_fx)@79, SetVariation()@79, SpawnPrefab(lavae_move_fx)@82, SetVariation()@82, SpawnPrefab(lavae_move_fx)@85, SetVariation()@85, DoAttack(player)@106 | 42 |
| attack | componentCall [entitytracker,TrackEntity,mother,dragonfly]; advance 1; target player; event doattack data {target:player}; advance 36; animationDone animqueueover; advance 24; animationDone animover; advance 110; event doattack data {target:player}; advance 18; event freeze; advance 2 | idle@0, attack@2, taunt@38, idle@62, idle@123, attack@172, frozen@190 | Play idle loop@0, Play atk_pre@2, Push atk@2, Push atk_pst@2, Play taunt@38, Play idle loop@62, Play idle loop@123, Play atk_pre@172, Push atk@172, Push atk_pst@172, Play frozen@190 | SetTarget(player)@1, DoAttack(player)@23 | 5 |
| target-death | componentCall [entitytracker,TrackEntity,mother,dragonfly]; instanceCall LockTargetFn args [player]; targetEvent [player,death]; targetEvent [player,death]; instanceCall LockTargetFn args [pig]; targetEvent [player2,death]; targetEvent [pig,death]; instanceCall LockTargetFn args [player]; componentCall [entitytracker,ForgetEntity,mother]; targetEvent [player,death]; advance 1 | idle@0 | Play idle loop@0 | SetTarget(player)@0, SetTarget(player2)@0, SetTarget(pig)@0, SetTarget(player)@0 | 12 |
| keep-target | componentCall [entitytracker,TrackEntity,mother,dragonfly]; run [combat,SetKeepTargetFunction,self,target:player] capture true; moveTarget [player,80,0,0]; run [combat,SetKeepTargetFunction,self,target:player] capture true; moveTarget [player,10,0,0]; componentCall [entitytracker,ForgetEntity,mother]; run [combat,SetKeepTargetFunction,self,target:player] capture true; advance 1 | idle@0 | Play idle loop@0 | — | 6 |
| attacked | componentCall [entitytracker,TrackEntity,mother,dragonfly]; advance 1; event attacked data {attacker:player,damage:10}; advance 5; event attacked data {attacker:player,damage:10}; advance 17; animationDone animover; advance 2; goToState taunt; advance 3; event attacked data {attacker:player,damage:10}; advance 21; animationDone animover; advance 2 | idle@0, hit@2, hit@7, idle@24, taunt@25, idle@50 | Play idle loop@0, Play hit@2, Play hit@7, Play idle loop@24, Play taunt@25, Play idle loop@50 | — | 3 |
| freeze | componentCall [entitytracker,TrackEntity,mother,dragonfly]; advance 1; event freeze; advance 7; event attacked data {attacker:player,damage:10}; advance 17; animationDone animover; advance 2; event freeze; advance 7; event onthaw; advance 10; event unfreeze; advance 1; event death data {cause:unknown}; advance 26 | idle@0, frozen@2, hit@9, idle@26, frozen@28, thaw@35, thaw_break@46 | Play idle loop@0, Play frozen@2, Play hit@9, Play idle loop@26, Play frozen@28, Play frozen_loop_pst loop@35, Play shatter@46 | Kill()@45, DropLoot()@46 | 3 |
| frozen-death | componentCall [entitytracker,TrackEntity,mother,dragonfly]; advance 1; event freeze; advance 4; event unfreeze; advance 1; event death data {cause:unknown}; advance 2 | idle@0, frozen@2, thaw_break@7 | Play idle loop@0, Play frozen@2, Play shatter@7 | Kill()@6, DropLoot()@7 | 0 |
| death | componentCall [entitytracker,TrackEntity,mother,dragonfly]; advance 1; event death data {cause:unknown}; advance 36 | idle@0, death@2 | Play idle loop@0, Play death@2 | DropLoot()@2 | 0 |
| sleep | componentCall [entitytracker,TrackEntity,mother,dragonfly]; advance 1; event gotosleep; advance 23; animationDone animover; advance 4; event onwakeup; advance 24; animationDone animover; advance 2 | idle@0, sleep@2, sleeping@25, wake@29, idle@53 | Play idle loop@0, Play sleep_pre@2, Play sleep_loop@25, Play sleep_pst@29, Play idle loop@53 | — | 3 |
| walk-snow | componentCall [entitytracker,TrackEntity,mother,dragonfly]; advance 1; locomotor [WalkInDirection,0]; advance 2; animationDone animover; advance 14; animationDone animover; advance 14; animationDone animover; advance 4; locomotor [Stop]; advance 2; animationDone animover; advance 2 | idle@0, walk_start@2, walk@4, walk@18, walk@32, walk_stop@36, idle@38 | Play idle loop@0, Play walk_pre@2, Play walk_loop@4, Play walk_loop@18, Play walk_loop@32, Play walk_pst@36, Play idle loop@38 | SpawnPrefab(lavae_move_fx)@5, SetVariation()@5, SpawnPrefab(lavae_move_fx)@8, SetVariation()@8, SpawnPrefab(lavae_move_fx)@11, SetVariation()@11, SpawnPrefab(lavae_move_fx)@14, SetVariation()@14, SpawnPrefab(lavae_move_fx)@17, SetVariation()@17, SpawnPrefab(lavae_move_fx)@20, SetVariation()@20, SpawnPrefab(lavae_move_fx)@23, SetVariation()@23, SpawnPrefab(lavae_move_fx)@26, SetVariation()@26, SpawnPrefab(lavae_move_fx)@29, SetVariation()@29, SpawnPrefab(lavae_move_fx)@32, SetVariation()@32, SpawnPrefab(lavae_move_fx)@35, SetVariation()@35 | 14 |
| walk-wet | componentCall [entitytracker,TrackEntity,mother,dragonfly]; advance 1; locomotor [WalkInDirection,0]; advance 2; animationDone animover; advance 8 | idle@0, walk_start@2, walk@4 | Play idle loop@0, Play walk_pre@2, Play walk_loop@4 | — | 3 |
| haunt-panic | componentCall [entitytracker,TrackEntity,mother,dragonfly]; advance 2; run [hauntable,SetOnHauntFn,self] capture true; advance 40 | idle@0, walk_start@33 | Play idle loop@0, Play walk_pre@33 | — | 19 |
| wall | componentCall [entitytracker,TrackEntity,mother,dragonfly]; advance 160 | idle@0, attack@33 | Play idle loop@0, Play atk_pre@33, Push atk@33, Push atk_pst@33 | DoAttack()@54 | 44 |
| collide | removeTarget gone; collide tree velocity [5.5,0,0]; collide firepit velocity [5.5,0,0]; collide rock velocity [5.5,0,0]; collide gone velocity [5.5,0,0]; advance 1 | idle@0 | Play idle loop@0 | Ignite()@0 | 4 |
| selfdestruct | componentCall [entitytracker,TrackEntity,mother,dragonfly]; event timerdone data {name:other}; event timerdone data {name:selfdestruct}; advance 1 | idle@0 | Play idle loop@0 | Kill()@0 | 2 |
| entitysleep | event entitysleep; advance 46; event entitysleep; advance 1 | idle@0 | Play idle loop@0 | Remove()@46 | 4 |

## Declared functions

The scaffold column is the selector for `--prefab lavae --scaffold`. The last column counts the recorded calls, names
their replays and shows the first call's arguments and returned values.

| Selector | Function | Referenced by | Replay calls |
| --- | --- | --- | --- |
| `behaviours/attackwall.lua#@1:35` | `AttackWall._ctor(self, inst)` | brain tree 1.3 AttackWall<br>constructed by brains/lavaebrain.lua:34 LavaeBrain:OnStart | 7× (idle, gohome, gohome-self, …); ({…}, #1) → — |
| `behaviours/attackwall.lua#AttackWall:__tostring` | `AttackWall:__tostring()` method | brain tree 1.3 AttackWall<br>constructed by brains/lavaebrain.lua:34 LavaeBrain:OnStart | not entered |
| `behaviours/attackwall.lua#AttackWall:Visit` | `AttackWall:Visit()` method | brain tree 1.3 AttackWall<br>constructed by brains/lavaebrain.lua:34 LavaeBrain:OnStart | run as a graph callback or node visit |
| `behaviours/chaseandattack.lua#@1:39` | `ChaseAndAttack._ctor(self, inst, max_chase_time, give_up_dist, max_attacks, findnewtargetfn, walk, distance_from_ocean_target)` | brain tree 1.4 ChaseAndAttack<br>constructed by brains/lavaebrain.lua:34 LavaeBrain:OnStart | 7× (idle, gohome, gohome-self, …); ({…}, #1, nil, nil, nil, nil, nil, nil) → — |
| `behaviours/chaseandattack.lua#ChaseAndAttack:__tostring` | `ChaseAndAttack:__tostring()` method | brain tree 1.4 ChaseAndAttack<br>constructed by brains/lavaebrain.lua:34 LavaeBrain:OnStart | not entered |
| `behaviours/chaseandattack.lua#ChaseAndAttack:OnStop` | `ChaseAndAttack:OnStop()` method | brain tree 1.4 ChaseAndAttack<br>constructed by brains/lavaebrain.lua:34 LavaeBrain:OnStart | not entered |
| `behaviours/chaseandattack.lua#ChaseAndAttack:OnAttackOther` | `ChaseAndAttack:OnAttackOther()` method | brain tree 1.4 ChaseAndAttack<br>constructed by brains/lavaebrain.lua:34 LavaeBrain:OnStart +1 | not entered |
| `behaviours/chaseandattack.lua#ChaseAndAttack:Visit` | `ChaseAndAttack:Visit()` method | brain tree 1.4 ChaseAndAttack<br>constructed by brains/lavaebrain.lua:34 LavaeBrain:OnStart | run as a graph callback or node visit |
| `behaviours/doaction.lua#@1:33` | `DoAction._ctor(self, inst, getactionfn, name, run, timeout)` | brain tree 1.1.3 DoAction<br>constructed by brains/lavaebrain.lua:34 LavaeBrain:OnStart | 7× (idle, gohome, gohome-self, …); ({…}, #1, fn, Go Home, nil, 10) → — |
| `behaviours/doaction.lua#DoAction:OnFail` | `DoAction:OnFail()` method | brain tree 1.1.3 DoAction<br>constructed by brains/lavaebrain.lua:34 LavaeBrain:OnStart +1 | not entered |
| `behaviours/doaction.lua#DoAction:OnSucceed` | `DoAction:OnSucceed()` method | brain tree 1.1.3 DoAction<br>constructed by brains/lavaebrain.lua:34 LavaeBrain:OnStart +1 | 3× (gohome, gohome-self, gohome-lost); ({…}) → — |
| `behaviours/doaction.lua#DoAction:Visit` | `DoAction:Visit()` method | brain tree 1.1.3 DoAction<br>constructed by brains/lavaebrain.lua:34 LavaeBrain:OnStart | run as a graph callback or node visit |
| `brains/braincommon.lua#ShouldTriggerPanic` | `ShouldTriggerPanic(inst)` | braincommon.lua:92 BrainCommon.PanicTrigger | 25× (idle, gohome, gohome-self, …); (#1) → nil |
| `brains/braincommon.lua#BrainCommon.PanicTrigger` | `BrainCommon.PanicTrigger(inst)` | brain tree 1.2 BrainCommon.PanicTrigger | 7× (idle, gohome, gohome-self, …); (#1) → {…} |
| `brains/lavaebrain.lua#ShouldResetFight` | `ShouldResetFight(inst)` | brain ShouldResetFight<br>lavaebrain.lua:34 LavaeBrain:OnStart +1 | 154× (idle, gohome, gohome-self, …); (#1) → nil |
| `brains/lavaebrain.lua#FindHome` | `FindHome(inst)` | brain FindHome<br>lavaebrain.lua:24 GoHome | 4× (gohome, gohome-self, gohome-lost); (#1) → pond2 |
| `brains/lavaebrain.lua#GoHome` | `GoHome(inst)` | brain GoHome<br>brain tree 1.1.3 DoAction argument 2 +1 | 4× (gohome, gohome-self, gohome-lost); (#1) → {…} |
| `brains/lavaebrain.lua#LavaeBrain:OnStart` | `LavaeBrain:OnStart()` method | brain LavaeBrain:OnStart | 7× (idle, gohome, gohome-self, …); ({…}) → — |
| `brains/lavaebrain.lua#@38:23` | `function@38()` | brain tree 1.1 WhileNode argument 1 | 154× (idle, gohome, gohome-self, …); () → nil |
| `stategraphs/commonstates.lua#onsleep` | `onsleep(inst)` | lavae event gotosleep | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onfreeze` | `onfreeze(inst)` | lavae event freeze | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onattack` | `onattack(inst)` | lavae event doattack | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@387:37` | `function@387(inst)` | lavae event locomote | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#idleonanimover` | `idleonanimover(inst)` | lavae wake event animover | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#sleeponanimover` | `sleeponanimover(inst)` | lavae sleep event animover<br>lavae sleeping event animover | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onwakeup` | `onwakeup(inst)` | lavae sleep event onwakeup<br>lavae sleeping event onwakeup | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#onentersleeping` | `onentersleeping(inst)` | lavae sleeping.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@1204:19` | `sleep.onenter(inst)` | lavae sleep.onenter | run as a graph callback or node visit |
| `stategraphs/commonstates.lua#@1244:19` | `wake.onenter(inst)` | lavae wake.onenter | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#onattackedfn` | `onattackedfn(inst, data)` | lavae event attacked | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#ondeathfn` | `ondeathfn(inst, data)` | lavae event death | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#SpawnMoveFx` | `SpawnMoveFx(inst)` | SGlavae.lua:235 walk.onenter | 22× (chase, walk-snow, walk-wet); (#1) → — |
| `stategraphs/SGlavae.lua#idle.onenter` | `idle.onenter(inst)` | lavae idle.onenter | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#idle.ontimeout` | `idle.ontimeout(inst)` | lavae idle.ontimeout | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#attack.onenter` | `attack.onenter(inst, target)` | lavae attack.onenter | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#attack.onexit` | `attack.onexit(inst)` | lavae attack.onexit | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@123:25` | `function@123(inst)` | lavae attack timeline 16 | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@127:25` | `function@127(inst)` | lavae attack timeline 21 | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@132:25` | `function@132(inst)` | lavae attack timeline 23 | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@142:34` | `function@142(inst)` | lavae attack event animqueueover | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#gohome.onenter` | `gohome.onenter(inst)` | lavae gohome.onenter | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@158:24` | `function@158(inst)` | lavae gohome timeline 6 | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@162:25` | `function@162(inst)` | lavae gohome timeline 17 | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@169:29` | `function@169(inst)` | lavae gohome event animover | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#taunt.onenter` | `taunt.onenter(inst)` | lavae taunt.onenter | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@185:24` | `function@185(inst)` | lavae taunt timeline 6 | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@189:25` | `function@189(inst)` | lavae taunt timeline 17 | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@197:29` | `function@197(inst)` | lavae taunt event animover | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#hit.onenter` | `hit.onenter(inst)` | lavae hit.onenter | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@212:29` | `function@212(inst)` | lavae hit event animover | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#walk_start.onenter` | `walk_start.onenter(inst)` | lavae walk_start.onenter | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@227:29` | `function@227(inst)` | lavae walk_start event animover | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#walk.onenter` | `walk.onenter(inst)` | lavae walk.onenter | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@251:38` | `function@251(inst)` | lavae walk event animover | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#walk.onexit` | `walk.onexit(inst)` | lavae walk.onexit | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#walk_stop.onenter` | `walk_stop.onenter(inst)` | lavae walk_stop.onenter | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@272:29` | `function@272(inst)` | lavae walk_stop event animover | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#death.onenter` | `death.onenter(inst)` | lavae death.onenter | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#frozen.onenter` | `frozen.onenter(inst)` | lavae frozen.onenter | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@312:38` | `function@312(inst)` | lavae frozen event unfreeze | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@313:36` | `function@313(inst)` | lavae frozen event onthaw | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#thaw.onenter` | `thaw.onenter(inst)` | lavae thaw.onenter | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#thaw.onexit` | `thaw.onexit(inst)` | lavae thaw.onexit | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#@335:38` | `function@335(inst)` | lavae thaw event unfreeze | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#thaw_break.onenter` | `thaw_break.onenter(inst)` | lavae thaw_break.onenter | run as a graph callback or node visit |
| `stategraphs/SGlavae.lua#nuzzle.onenter` | `nuzzle.onenter(inst)` | lavae nuzzle.onenter | not entered |
| `stategraphs/SGlavae.lua#@372:29` | `function@372(inst)` | lavae nuzzle event animover | not entered |
| `stategraphs/SGlavae.lua#hungry.onenter` | `hungry.onenter(inst)` | lavae hungry.onenter | not entered |
| `stategraphs/SGlavae.lua#@394:29` | `function@394(inst)` | lavae hungry event animover | not entered |
| `stategraphs/SGlavae.lua#peckish.onenter` | `peckish.onenter(inst)` | lavae peckish.onenter | not entered |
| `stategraphs/SGlavae.lua#@412:29` | `function@412(inst)` | lavae peckish event animover | not entered |
| `stategraphs/SGlavae.lua#idle_hop.onenter` | `idle_hop.onenter(inst)` | lavae idle_hop.onenter | not entered |
| `stategraphs/SGlavae.lua#@430:24` | `function@430(inst)` | lavae idle_hop timeline 6 | not entered |
| `stategraphs/SGlavae.lua#@431:25` | `function@431(inst)` | lavae idle_hop timeline 14 | not entered |
| `stategraphs/SGlavae.lua#@435:25` | `function@435(inst)` | lavae idle_hop timeline 19 | not entered |
| `stategraphs/SGlavae.lua#@436:25` | `function@436(inst)` | lavae idle_hop timeline 29 | not entered |
| `stategraphs/SGlavae.lua#@440:25` | `function@440(inst)` | lavae idle_hop timeline 34 | not entered |
| `stategraphs/SGlavae.lua#@441:25` | `function@441(inst)` | lavae idle_hop timeline 45 | not entered |
| `stategraphs/SGlavae.lua#@449:29` | `function@449(inst)` | lavae idle_hop event animover | not entered |
| `stategraphs/SGlavae.lua#idle_spin.onenter` | `idle_spin.onenter(inst)` | lavae idle_spin.onenter | not entered |
| `stategraphs/SGlavae.lua#@466:29` | `function@466(inst)` | lavae idle_spin event animover | not entered |
| `stategraphs/SGlavae.lua#eat.onenter` | `eat.onenter(inst)` | lavae eat.onenter | not entered |
| `stategraphs/SGlavae.lua#@486:25` | `function@486(inst)` | lavae eat timeline 20 | not entered |
| `stategraphs/SGlavae.lua#@487:25` | `function@487(inst)` | lavae eat timeline 35 | not entered |
| `stategraphs/SGlavae.lua#@488:25` | `function@488(inst)` | lavae eat timeline 40 | not entered |
| `stategraphs/SGlavae.lua#@493:34` | `function@493(inst)` | lavae eat event animqueueover | not entered |
| `stategraphs/SGlavae.lua#pickup.onenter` | `pickup.onenter(inst)` | lavae pickup.onenter | not entered |
| `stategraphs/SGlavae.lua#@510:25` | `function@510(inst)` | lavae pickup timeline 20 | not entered |
| `stategraphs/SGlavae.lua#@515:29` | `function@515(inst)` | lavae pickup event animover | not entered |
| `stategraphs/SGlavae.lua#@525:24` | `function@525(inst)` | lavae sleep timeline 13<br>lavae argument of CommonStates.AddSleepStates | run as a graph callback or node visit |

## Clips

Every clip SGlavae plays for the lavae is in the `lavae` bank with the facings a six-faced entity needs: `clipsNotInBank`
is empty and so is `dynamicClips`. `lavae_move_fx` plays `trail1` to `trail7` of the bank `lava_trail_fx`, all present.

## Not executed

`--unexecuted` lists the regions below. The eight functions of `prefabs/lavae.lua` are what the constructor scenarios
alone do not run; the replays run all of them. What no replay runs:

| Source | Reached when | Why not recorded |
| --- | --- | --- |
| SGlavae 85–95 | `idle` times out with `hunger` | not applicable: only `lavae_pet` has it |
| SGlavae 360–515 | `nuzzle`, `hungry`, `peckish`, `idle_hop`, `idle_spin`, `eat`, `pickup` | not applicable: `lavae_pet` |
| attackwall 34–36 | the wall dies between choosing and attacking it | both happen in one visit |
| chaseandattack 41–63, 74–80, 98–114 | another caller's arguments, a target lost mid-visit | `ChaseAndAttack(inst)` passes none of them |
| doaction 11–13, 28–29, 40–41, 46–47 | the action fails, or runs past 10 s | `GoHome` always returns an action and its state ends |

`actions.lua`'s GOHOME runs from the source. The recorder's locomotor is at an action's target at once, so the walk to a pond
is not recorded. The recorder has no missing interface left for the lavae.

```text
prefabs/lavae.lua:32-39 function OnCollide: local function OnCollide(inst, other)
prefabs/lavae.lua:41-53 function RetargetFn: local function RetargetFn(inst)
prefabs/lavae.lua:55-58 function KeepTargetFn: local function KeepTargetFn(inst, target)
prefabs/lavae.lua:60-62 function LockTarget: local function LockTarget(inst, target)
prefabs/lavae.lua:64-71 function OnNewTarget: local function OnNewTarget(inst, data)
prefabs/lavae.lua:73-77 function OnEntitySleep: local function OnEntitySleep(inst)
prefabs/lavae.lua:79-83 function OnTimerDone: local function OnTimerDone(inst, data)
prefabs/lavae.lua:148-154 function inst._ontargetdeath: inst._ontargetdeath = function()
behaviours/attackwall.lua:6-8 function AttackWall:__tostring: function AttackWall:__tostring()
behaviours/attackwall.lua:34-36 if in AttackWall:Visit: if self.target == nil or not self.target.entity:IsValid() or (self.target.components.health ~= nil and self.target.components.health:IsDead()) then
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
behaviours/doaction.lua:28-29 if in DoAction:Visit: if action == self.action and self.pendingstatus == nil then
behaviours/doaction.lua:40-41 else in DoAction:Visit: else
behaviours/doaction.lua:46-47 if in DoAction:Visit: if self.timeout and (GetTime() - self.time > self.timeout) then
behaviours/panic.lua:12-13 if in Panic:Visit: if GetTime() > self.waittime then
behaviours/standstill.lua:16-17 else in StandStill:Visit: else
behaviours/standstill.lua:25-26 else in StandStill:Visit: else
stategraphs/SGlavae.lua:85-95 if in idle.ontimeout: if hunger then
stategraphs/SGlavae.lua:360-368 function nuzzle.onenter: onenter = function(inst)
stategraphs/SGlavae.lua:372-375 function function@372: EventHandler("animover", function(inst)
stategraphs/SGlavae.lua:383-390 function hungry.onenter: onenter = function(inst)
stategraphs/SGlavae.lua:394 function function@394: EventHandler("animover", function(inst) inst.sg:GoToState("idle") end)
stategraphs/SGlavae.lua:401-408 function peckish.onenter: onenter = function(inst)
stategraphs/SGlavae.lua:412 function function@412: EventHandler("animover", function(inst) inst.sg:GoToState("idle") end)
stategraphs/SGlavae.lua:420-426 function idle_hop.onenter: onenter = function(inst)
stategraphs/SGlavae.lua:430 function function@430: TimeEvent(6*FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/creatures/together/lavae/jump") end),
stategraphs/SGlavae.lua:431-434 function function@431: TimeEvent(14*FRAMES, function(inst)
stategraphs/SGlavae.lua:435 function function@435: TimeEvent(19*FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/creatures/together/lavae/jump") end),
stategraphs/SGlavae.lua:436-439 function function@436: TimeEvent(29*FRAMES, function(inst)
stategraphs/SGlavae.lua:440 function function@440: TimeEvent(34*FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/creatures/together/lavae/jump") end),
stategraphs/SGlavae.lua:441-444 function function@441: TimeEvent(45*FRAMES, function(inst)
stategraphs/SGlavae.lua:449 function function@449: EventHandler("animover", function(inst) inst.sg:GoToState("idle") end)
stategraphs/SGlavae.lua:456-462 function idle_spin.onenter: onenter = function(inst)
stategraphs/SGlavae.lua:466 function function@466: EventHandler("animover", function(inst) inst.sg:GoToState("idle") end)
stategraphs/SGlavae.lua:474-482 function eat.onenter: onenter = function(inst)
stategraphs/SGlavae.lua:486 function function@486: TimeEvent(20*FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/creatures/together/lavae/eat") end),
stategraphs/SGlavae.lua:487 function function@487: TimeEvent(35*FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/creatures/together/lavae/happy_voice") end),
stategraphs/SGlavae.lua:488 function function@488: TimeEvent(40*FRAMES, function(inst) inst:PerformBufferedAction() end)
stategraphs/SGlavae.lua:493 function function@493: EventHandler("animqueueover", function(inst) inst.sg:GoToState("idle") end)
stategraphs/SGlavae.lua:500-506 function pickup.onenter: onenter = function(inst)
stategraphs/SGlavae.lua:510 function function@510: TimeEvent(20*FRAMES, function(inst) inst:PerformBufferedAction() end),
stategraphs/SGlavae.lua:515 function function@515: EventHandler("animover", function(inst) inst.sg:GoToState("idle") end)
stategraphs/commonstates.lua:32-37 if in onsleep: if fallingreason ~= nil and inst.sg:HasStateTag("jumping") then
stategraphs/commonstates.lua:398-399 if in function@387: if can_run and (should_run or not can_walk) then
stategraphs/commonstates.lua:1209-1210 if in sleep.onenter: if fns ~= nil and fns.onsleep ~= nil then
stategraphs/commonstates.lua:1249-1250 if in wake.onenter: if inst.components.sleeper ~= nil and inst.components.sleeper:IsAsleep() then
stategraphs/commonstates.lua:1252-1253 if in wake.onenter: if fns ~= nil and fns.onwake ~= nil then
```

## Port

`packages/prefab/src/lavae.ts`, `packages/prefab/src/lavae_move_fx.ts`, `packages/stategraphs/src/SGlavae.ts` and
`packages/brains/src/lavaebrain.ts` keep the Lua functions, names and parameter order, and read their numbers from the
schemas. `packages/prefab/tests/lavae.test.ts` replays every scenario above against them.

Deviations from the generated signatures:

- `common_fn`, `lavae_fn` and `hutch_fn` are one `MakeMoveFx(prefab)`; the proxy and the entity `PlayFX` draws are one.

Compared with the recordings, as one sequence: state changes, clips and their loops, sounds, targets, attacks, the motor
override, loot tables, the trail's variations and scales, the pond chosen and `onwenthome`, and the removal. Also the
outcome of every `TryAttack` and what `KeepTargetFn` answers.

Timing: each operation is within two ticks of Lua's, as in [the bishop](bishop-port.md).

Not ported: `DynamicShadow`, `replica.health:SetIsDead` (client only) and `lavae_pet`'s states.
`prefabs/dragonfly.lua` `OnLavaeSpawn` calls `LockTargetFn`, see [the dragonfly](dragonfly-port.md); a lavae spawned without
a mother resets within three seconds and goes to a lava pond.
