# Ruins nightmare Lua recording and port checklist

`prefabs/nightmarecreature.lua` registers `crawlingnightmare`, `nightmarebeak` and `ruinsnightmare` with one constructor.
The third row of its data table is this profile's: its own `SGruinsnightmare`, `physics_rad`, `RuinsNightmare_MasterPostInit`
(Lua 109-168) and the shared `brains/nightmarecreaturebrain.lua`. Its `horn_attack` state spawns two
`ruinsnightmare_horn_attack` (`prefabs/ruinsnightmare_horn_attack.lua`), whose construction
[a second profile](ruinsnightmare-horn-attack-config.mjs) records. Not applicable: the art, stats and `SGshadowcreature` of the
other two rows, which keep [their own profile](nightmarecreature-config.mjs). None has vanilla skins or an `OnSave`: `health`
and `knownlocations` save. The horns have `persists = false`.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
python3 packages/prefab/scripts/import-rocks.py --prefab ruinsnightmare --check
for prefab in ruinsnightmare ruinsnightmare_horn_attack; do
  pnpm extract:lua --prefab $prefab
  pnpm extract:lua --prefab $prefab --unexecuted
  pnpm extract:lua --prefab $prefab --check
done
pnpm extract:lua --prefab ruinsnightmare --declarations
pnpm extract:lua --prefab ruinsnightmare --replay
pnpm extract:lua --scaffold prefabs/nightmarecreature.lua --state-drafts
pnpm extract:lua --scaffold prefabs/ruinsnightmare_horn_attack.lua --state-drafts
pnpm extract:lua --scaffold components/planarentity.lua --state-drafts
pnpm extract:lua --prefab ruinsnightmare --scaffold RuinsNightmare_CheckRift --state-drafts
# One state, or any function of the graph or the brain.
pnpm extract:lua --prefab ruinsnightmare --scaffold "stategraphs/SGruinsnightmare.lua#State:horn_attack" --state-drafts
pnpm extract:lua --prefab ruinsnightmare --scaffold "stategraphs/SGruinsnightmare.lua#TryDropTarget" --state-drafts
pnpm extract:lua --prefab ruinsnightmare --scaffold "brains/nightmarecreaturebrain.lua#NightmareCreatureBrain:OnStart" --state-drafts
```

## Constructor recordings

| Scenario | Records |
| --- | --- |
| `client` | The physics, four-faced, bank `shadowcreature3`, build `shadow_insanity3_basic`, the tags, the tint and the hidden `red` symbol |
| `master` | The components, listeners, `SGruinsnightmare`, the brain, and the rift listeners with no shadow rift open |
| `master-no-riftspawner` | A world without `riftspawner`: `RuinsNightmare_CheckRift` returns at once |
| `master-rift`, `master-rift-closes` | An open shadow rift: `planarentity`, `planardamage`, the loot, the speed, the shown `red` symbol and the light override; and what closing it takes back |
| horn `client`, `master` | The horn's physics, eight-faced, tags, tint, `combat` and `persists = false` |

## Replays

Ticks are 1/30 s from the replay's start. Of the entities only the horns move by themselves (`motorMoves`). Every operation,
argument and return value is in [the snapshot](snapshots/ruinsnightmare.json); `--replay` prints it. `horn1` and `horn2` are
the two horn attacks.

| Replay | Input | States | Clips of the creature | Combat, loot, teleports and removals |
| --- | --- | --- | --- | --- |
| idle | advance 15; animationDone animover; advance 1; advance 75; animationDone animover; advance 60 | appear@0, idle@16, idle@60, walk_start@78, walk@92, walk@137 | Play appear@0, Play idle_loop loop@16, Play walk_pre@78, Play walk_loop loop@92, Play walk_loop loop@137 | — |
| chase | advance 15; animationDone animover; advance 1; advance 80; animationDone animover; advance 21; animationDone animover; advance 6; moveTarget [player,3,0,0]; advance 28; animationDone animqueueover; advance 20 | appear@0, idle@16, taunt@49, idle@97, walk_start@97, walk@118, attack@125, idle@152, walk_start@152 | Play appear@0, Play idle_loop loop@16, Play taunt@49, Play idle_loop loop@97, Play walk_pre@97, Play walk_loop loop@118, Play atk_walk_pre@125, Push atk@125, Play idle_loop loop@152, Play walk_pre@152 | SetTarget(player)@45, StartAttack()@125, DoAttack(player, {kind:nil}, {kind:nil})@145 |
| attack | advance 15; animationDone animover; advance 1; target player; event doattack data {target:player} dataTargets [target]; advance 23; animationDone animqueueover; advance 3 | appear@0, idle@16, attack@17, idle@40 | Play appear@0, Play idle_loop loop@16, Play atk_pre@17, Push atk@17, Play idle_loop loop@40 | SetTarget(player)@16, StartAttack()@17, DoAttack(player, {kind:nil}, {kind:nil})@34 |
| attack-taunt | advance 15; animationDone animover; advance 1; target player; event doattack data {target:player} dataTargets [target]; advance 23; animationDone animqueueover; advance 46; animationDone animover; advance 3 | appear@0, idle@16, attack@17, taunt@40, idle@86 | Play appear@0, Play idle_loop loop@16, Play atk_pre@17, Push atk@17, Play taunt@40, Play idle_loop loop@86 | SetTarget(player)@16, StartAttack()@17, DoAttack(player, {kind:nil}, {kind:nil})@34 |
| attack-dash | advance 15; animationDone animover; advance 1; target player; event doattack data {target:player} dataTargets [target]; advance 23; animationDone animqueueover; advance 3 | appear@0, idle@16, attack@17, idle@40 | Play appear@0, Play idle_loop loop@16, Play atk_pre@17, Push atk@17, Play idle_loop loop@40 | SetTarget(player)@16, StartAttack()@17, DoAttack(player, {kind:nil}, {kind:nil})@34 |
| attack-dash-walk | advance 15; animationDone animover; advance 1; target player; locomotor [WalkInDirection,0]; advance 21; animationDone animover; advance 4; event doattack data {target:player} dataTargets [target]; advance 27; animationDone animqueueover; advance 3 | appear@0, idle@16, walk_start@17, walk@38, attack@42, idle@69, walk_start@69 | Play appear@0, Play idle_loop loop@16, Play walk_pre@17, Play walk_loop loop@38, Play atk_walk_pre@42, Push atk@42, Play idle_loop loop@69, Play walk_pre@69 | SetTarget(player)@16, StartAttack()@42, DoAttack(player, {kind:nil}, {kind:nil})@63 |
| reflected | advance 15; animationDone animover; advance 1; target player; event doattack data {target:player} dataTargets [target]; advance 20 | appear@0, idle@16, attack@17, hit@35 | Play appear@0, Play idle_loop loop@16, Play atk_pre@17, Push atk@17, Play disappear@35 | SetTarget(player)@16, StartAttack()@17, DoAttack(player, {kind:nil}, {kind:nil})@34, SetTarget(player)@34, ShareTarget(player, 30, 1)@34 |
| reflected-walk | advance 15; animationDone animover; advance 1; target player; locomotor [WalkInDirection,0]; advance 24; event doattack data {target:player} dataTargets [target]; advance 24 | appear@0, idle@16, walk_start@17, attack@41, hit@63 | Play appear@0, Play idle_loop loop@16, Play walk_pre@17, Play atk_walk_pre@41, Push atk@41, Play disappear@63 | SetTarget(player)@16, StartAttack()@41, DoAttack(player, {kind:nil}, {kind:nil})@62, SetTarget(player)@62, ShareTarget(player, 30, 1)@62 |
| hit | advance 15; animationDone animover; advance 1; event attacked data {attacker:player,damage:10} dataTargets [attacker]; advance 5; event attacked data {attacker:player,damage:10} dataTargets [attacker]; advance 9; animationDone animover; advance 16; animationDone animover; advance 2; event doattack data {target:player} dataTargets [target]; advance 5; event attacked data {attacker:player,damage:10} dataTargets [attacker]; advance 5 | appear@0, idle@16, hit@17, appear@31, idle@47, attack@49 | Play appear@0, Play idle_loop loop@16, Play disappear@17, Play appear@31, Play idle_loop loop@47, Play atk_pre@49, Push atk@49 | SetTarget(player)@16, ShareTarget(player, 30, 1)@16, SetTarget(player)@21, ShareTarget(player, 30, 1)@21, Teleport(-13, 0, -13)@31, StartAttack()@49, SetTarget(player)@53, ShareTarget(player, 30, 1)@53 |
| hit-stranded | advance 15; animationDone animover; advance 1; ocean true; event attacked data {attacker:player,damage:10} dataTargets [attacker]; advance 14; animationDone animover; advance 2 | appear@0, idle@16, hit@17, appear@31 | Play appear@0, Play idle_loop loop@16, Play disappear@17, Play appear@31 | SetTarget(player)@16, ShareTarget(player, 30, 1)@16 |
| horn | advance 15; animationDone animover; advance 1; event attacked data {attacker:player,damage:10} dataTargets [attacker]; advance 14; animationDone animover; advance 5; event attacked data {attacker:player,damage:10} dataTargets [attacker]; event doattack data {target:player} dataTargets [target]; advance 60; childEvent [1,animover]; advance 20 | appear@0, idle@16, horn_attack@17, appear@89 | Play appear@0, Play idle_loop loop@16, Play disappear@17, Play appear@89 | SetTarget(player)@16, ShareTarget(player, 30, 1)@16, Teleport(11.5, 0, 11.5)@31, SetTarget(player)@35, ShareTarget(player, 30, 1)@35, DoAttack(player2, {kind:nil}, {kind:nil})@41, horn1 Teleport(2, 0, 0)@59, horn2 Remove()@59, horn1 Remove()@95 |
| horn-rift | advance 15; animationDone animover; advance 1; event attacked data {attacker:player,damage:10} dataTargets [attacker]; advance 14; animationDone animover; advance 50; childEvent [1,entitysleep] | appear@0, idle@16, horn_attack@17 | Play appear@0, Play idle_loop loop@16, Play disappear@17 | SetTarget(player)@16, ShareTarget(player, 30, 1)@16, Teleport(11.5, 0, 11.5)@31, DoAttack(player, {kind:nil}, {kind:nil})@56, DoAttack(player, {kind:nil}, {kind:nil})@56, horn1 Teleport(2, 0, 0)@57, horn2 Remove()@57, horn1 Remove()@80 |
| horn-no-target | advance 15; animationDone animover; advance 1; event attacked data {attacker:pig,damage:10} dataTargets [attacker]; advance 5; removeTarget pig; advance 9; animationDone animover; advance 60; event reappear; advance 2; event reappear; advance 2 | appear@0, idle@16, horn_attack@17, appear@91 | Play appear@0, Play idle_loop loop@16, Play disappear@17, Play appear@91 | SetTarget(pig)@16, ShareTarget(pig, 30, 1)@16, Teleport(11.5, 0, 11.5)@31 |
| horn-death | advance 15; animationDone animover; advance 1; event attacked data {attacker:player,damage:10} dataTargets [attacker]; advance 14; animationDone animover; advance 5; event death data {afflicter:player} dataTargets [afflicter]; advance 60 | appear@0, idle@16, horn_attack@17, death@36 | Play appear@0, Play idle_loop loop@16, Play disappear@17, Play disappear@36 | SetTarget(player)@16, ShareTarget(player, 30, 1)@16, Teleport(11.5, 0, 11.5)@31, DropLoot()@36, horn1 Teleport(2, 0, 0)@59, horn2 Remove()@59 |
| death | advance 15; animationDone animover; advance 1; event death data {afflicter:player} dataTargets [afflicter]; advance 15; animationDone animover; advance 150 | appear@0, idle@16, death@17 | Play appear@0, Play idle_loop loop@16, Play disappear@17 | DropLoot()@17, SetTarget(player)@45, Remove()@167 |
| death-crazy | advance 15; animationDone animover; advance 1; event death data {afflicter:bernie} dataTargets [afflicter]; advance 160; animationDone animover; advance 2 | appear@0, idle@16, death@17 | Play appear@0, Play idle_loop loop@16, Play disappear@17 | SetLoot([nightmarefuel])@16, SetChanceLootTable({kind:nil})@16, DropLoot()@17, Remove()@177 |
| dawn | advance 15; animationDone animover; advance 1; worldState [isnightmaredawn,false]; worldState [isnightmaredawn,true]; advance 460 | appear@0, idle@16, idle@60, idle@104, idle@148, idle@192, idle@236, idle@280, idle@324, idle@368, idle@412, idle@456 | Play appear@0, Play idle_loop loop@16 | SetLoot({})@196, SetChanceLootTable({kind:nil})@196, Kill()@196 |
| despawn | advance 15; animationDone animover; advance 1; instanceField [wantstodespawn,true]; advance 59; animationDone animover; advance 150 | appear@0, idle@16, idle@60, disappear@60 | Play appear@0, Play idle_loop loop@16, Play disappear@60 | Remove()@210 |
| despawn-walk | advance 15; animationDone animover; advance 1; instanceField [wantstodespawn,true]; target player; locomotor [WalkInDirection,0]; advance 21; animationDone animover; advance 20; target false; advance 40 | appear@0, idle@16, walk_start@17, walk@38, walk@82, disappear@82 | Play appear@0, Play idle_loop loop@16, Play walk_pre@17, Play walk_loop loop@38, Play walk_loop loop@82, Play disappear@82 | SetTarget(player)@16, SetTarget({kind:nil})@57 |
| walk | advance 15; animationDone animover; advance 1; locomotor [WalkInDirection,0]; advance 21; animationDone animover; advance 50; locomotor [Stop]; advance 18; animationDone animqueueover; advance 3; locomotor [WalkInDirection,0]; advance 21; animationDone animover; advance 4; event doattack data {target:player} dataTargets [target]; advance 3 | appear@0, idle@16, walk_start@17, walk@38, walk@82, walk_stop@88, idle@106, walk_start@109, walk@130, attack@134 | Play appear@0, Play idle_loop loop@16, Play walk_pre@17, Play walk_loop loop@38, Play walk_loop loop@82, Play walk_pst@88, Play idle_loop loop@106, Play walk_pre@109, Play walk_loop loop@130, Play atk_walk_pre@134, Push atk@134 | SetTarget(player)@45, StartAttack()@134 |
| harass | advance 15; animationDone animover; advance 1; advance 60; animationDone animover; advance 21; animationDone animover; advance 10; moveTarget [player,2,0,0]; advance 60; animationDone animover; advance 60; event attacked data {attacker:player,damage:10} dataTargets [attacker]; advance 15; animationDone animover; advance 16; animationDone animover; advance 30 | appear@0, idle@16, idle@60, walk_start@74, walk@77, taunt@113, idle@168, walk_start@168, hit@228, appear@243, idle@259, walk_start@259 | Play appear@0, Play idle_loop loop@16, Play walk_pre@74, Play walk_loop loop@77, Play taunt@113, Play idle_loop loop@168, Play walk_pre@168, Play disappear@228, Play appear@243, Play idle_loop loop@259, Play walk_pre@259 | SetTarget(player)@72, SetTarget(player)@227, ShareTarget(player, 30, 1)@227, Teleport(-13, 0, -13)@243 |
| retarget | advance 15; animationDone animover; advance 1; advance 45; moveTarget [player2,9,0,0]; advance 90 | appear@0, idle@16, idle@60, idle@104, idle@148 | Play appear@0, Play idle_loop loop@16 | SetTarget(player)@45, SetTarget(player2)@135 |
| rift | advance 15; animationDone animover; advance 1; worldEvent ms_riftaddedtopool worldReturns {IsShadowPortalActive:true}; worldEvent ms_riftaddedtopool worldReturns {IsShadowPortalActive:true}; advance 3; worldEvent ms_riftremovedfrompool worldReturns {IsShadowPortalActive:false}; worldEvent ms_riftremovedfrompool worldReturns {IsShadowPortalActive:false}; advance 3 | appear@0, idle@16 | Play appear@0, Play idle_loop loop@16 | SetBaseDamage(25)@16, SetChanceLootTable(ruinsnightmare_rifts)@16, SetChanceLootTable(ruinsnightmare)@19 |
| panic | advance 15; animationDone animover; advance 1; instanceField [_shadow_creature_panic_task,true]; advance 60 | appear@0, idle@16, walk_start@18 | Play appear@0, Play idle_loop loop@16, Play walk_pre@18 | SetTarget(player)@45 |
| gohome | advance 15; animationDone animover; advance 1; bufferedAction {name:GOHOME,target:home}; advance 2; animationDone animover; advance 2 | appear@0, idle@16, action@16 | Play appear@0, Play idle_loop loop@16 | Remove()@16 |
| callbacks | instanceCall HostileToPlayerTest args [player] capture true; instanceCall HostileToPlayerTest args [dominant] capture true; event attacked data {damage:10}; advance 1 | appear@0, horn_attack@1 | Play appear@0, Play disappear@1 | — |

`callbacks` returns `true` for the player and `false` for the one with shadow dominance.

## Clips

`clipsNotInBank` and `dynamicClips` are empty for both profiles: every clip played is a literal of the `shadowcreature3` bank
with the facings it needs. The FEV has no `dontstarve/sanity/creature3/death`, which `disappear` (Lua 389) asks for, so that
state is silent in the game too.

## Not executed

`--unexecuted` counts a prefab file's lines in the constructor recordings alone, so it lists the callbacks of
`nightmarecreature.lua` and `ruinsnightmare_horn_attack.lua`. The replays enter every one of them.
Of `SGruinsnightmare`: `TryDropTarget`'s drop (82-85) and the `dropped`
branches (178-181, 423-424), since nothing sets this prefab's `ShouldKeepTarget`, and the `onexit` of `death` and
`disappear` (376-378, 395-397), which end in `Remove`. The lines marked indeterminate hold several statements.

```text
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
behaviours/follow.lua:6-8 if in Follow._ctor: if type(min_dist) == "function" then
behaviours/follow.lua:13-15 if in Follow._ctor: if type(max_dist) == "function" then
behaviours/follow.lua:20-22 if in Follow._ctor: if type(target_dist) == "function" then
behaviours/follow.lua:40-41 if in Follow:EvaluateDistances: if self.min_dist_fn ~= nil then
behaviours/follow.lua:43-44 if in Follow:EvaluateDistances: if self.max_dist_fn ~= nil then
behaviours/follow.lua:46-47 if in Follow:EvaluateDistances: if self.target_dist_fn ~= nil then
behaviours/follow.lua:51-57 function Follow:DBString: function Follow:DBString()
behaviours/follow.lua:70-71 if in Follow:AreDifferentPlatforms: if self.inst.components.locomotor.allow_platform_hopping then
behaviours/follow.lua:94-96 if in Follow:Visit: if not on_different_platforms and dist_sq < self.min_dist * self.min_dist then
behaviours/follow.lua:100-104 else in Follow:Visit: else
behaviours/follow.lua:106-110 else in Follow:Visit: else
behaviours/follow.lua:115-122 if in Follow:Visit: if self.currenttarget == nil
behaviours/follow.lua:132-134 if in Follow:Visit: if not different_platforms and dist_sq < self.target_dist * self.target_dist then
behaviours/follow.lua:139-140 if in Follow:Visit: if different_platforms then
behaviours/follow.lua:144-145 else in Follow:Visit: else
behaviours/follow.lua:147-160 elseif in Follow:Visit: elseif self.action == "BACKOFF" then
behaviours/wander.lua:36-37 if in Wander._ctor: if self.times.minwaittime <= 0 and self.times.randwaittime <= 0 then
behaviours/wander.lua:50-51 if in Wander:Visit: if not self.walking and self:IsFarFromHome() then
behaviours/wander.lua:57-58 else in Wander:Visit: else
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
behaviours/wander.lua:196-200 function Wander:HoldPosition: function Wander:HoldPosition()
stategraphs/SGruinsnightmare.lua:82-85 if in TryDropTarget: if target ~= nil and not inst:ShouldKeepTarget(target) then
stategraphs/SGruinsnightmare.lua:149 if in function@149 (indeterminate): return FrameEvent(time+4, function(inst) if inst.sg.statemem.was_moving then fn(inst) end end)
stategraphs/SGruinsnightmare.lua:153 if in function@153 (indeterminate): return FrameEvent(time+4, function(inst) if inst.sg.statemem.was_moving and inst.sg.statemem.dash then fn(inst) end end)
stategraphs/SGruinsnightmare.lua:157 if in function@157 (indeterminate): return FrameEvent(time, function(inst) if not inst.sg.statemem.was_moving then fn(inst) end end)
stategraphs/SGruinsnightmare.lua:161 if in function@161 (indeterminate): return FrameEvent(time, function(inst) if not inst.sg.statemem.was_moving and inst.sg.statemem.dash then fn(inst) end end)
stategraphs/SGruinsnightmare.lua:178-181 elseif in idle.onenter: elseif dropped then
stategraphs/SGruinsnightmare.lua:376-378 function death.onexit: onexit = function(inst)
stategraphs/SGruinsnightmare.lua:395-397 function disappear.onexit: onexit = function(inst)
stategraphs/SGruinsnightmare.lua:423-424 elseif in function@417: elseif dropped then
stategraphs/commonstates.lua:373-374 if in ondeath: if use_corpse_state then
stategraphs/commonstates.lua:398-399 if in function@387: if can_run and (should_run or not can_walk) then
stategraphs/commonstates.lua:686-687 if in walk_start.onenter: if delaystart then
stategraphs/commonstates.lua:741-742 if in walk_stop.onenter: if softstop == true or (type(softstop) == "function" and softstop(inst)) then
```

## Port

`packages/prefab/src/nightmarecreature.ts`, `packages/prefab/src/ruinsnightmare_horn_attack.ts`,
`packages/stategraphs/src/SGruinsnightmare.ts` and `packages/componets/src/planarentity.ts` keep the Lua functions, names and
order, and read their numbers from the two schemas. `packages/prefab/tests/ruinsnightmare.test.ts` replays every scenario
above against them.

Compared with the recordings: state changes, clips and their loops, sounds, targets, attacks, shared targets, loot, tints,
light, the hidden symbol, facings, the horns' speeds, teleports, action commits and removals, as one sequence for the creature
and one for each horn; also every `TryAttack` and its result, the points walked to, and the callbacks' results.

Timing: each operation is within two ticks of Lua's, as in [the terrorbeak](terrorbeak-port.md), and one more for every
restart of `idle` or `walk` before it. `update.lua` runs the horns' `updatelooper` before `SGManager` on a tick; here the
stategraph runs first (`packages/prefab/src/update.ts`), so the order between a horn and its owner within a tick differs.

Not compared: the order of the behaviour tree's visits, and what follows `health:Kill` in `dawn`, as the recorder's `Kill`
kills nothing.

Not ported, or without effect in the game:

- `components/riftspawner.lua`: no shadow rift ever opens in the game. The rift form runs in the tests, with a stand-in.
- `combat.lua` 646-649 (`spdamage`): `CalcDamage` does not collect `planardamage`, so the rift form's 25 planar damage is
  not dealt. `planarentity`'s own reduction of ordinary damage is ported.
- `ruinsnightmare_horn_attack.lua` 105-107: a mounted player's mount is not hit apart from its rider.
- `knockback`: the horns push the event, and the player's stategraph has no handler for it.
- `nightmarelight.lua` and `nightmarefissure.lua` name it in `SetRareChild(GetRareChildFn, .35)`: `childspawner` has no rare child, so
  only `c_spawn` and a save bring one.
