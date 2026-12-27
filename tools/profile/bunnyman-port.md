# Bunnyman Lua recording and port checklist

The registered ID is `bunnyman` (prefabs/bunnyman.lua:521), constructor `fn` (346), graph `SGbunnyman` (512), and brain `bunnymanbrain` (30, 511). The file returns a single prefab. The sanity-dependent client build override is gameplay art; there are no registered bunnyman skins. No prefab-owned child is declared. The shadow FX callbacks spawn independent FX; the platform attachment branch is at 45–57.

## Regeneration

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab bunnyman
pnpm extract:lua --prefab bunnyman --unexecuted
pnpm extract:lua --prefab bunnyman --declarations
pnpm extract:lua --prefab bunnyman --replay
pnpm extract:lua --prefab bunnyman --scaffold fn --state-drafts
pnpm extract:lua --prefab bunnyman --scaffold stategraphs/SGbunnyman.lua#State:attack --state-drafts
pnpm extract:lua --prefab bunnyman --scaffold brains/bunnymanbrain.lua#BunnymanBrain:OnStart --state-drafts
pnpm extract:lua --prefab bunnyman --check
```

[Profile](bunnyman-config.mjs) and [snapshot](snapshots/bunnyman.json) are the recording sources for the [schema](../../packages/prefab/src/generated/bunnyman.schema.ts). The snapshot contains the full declared states and events, timelines and ActionHandlers, expanded CommonStates states, behaviour tree, callback source locations, and every replay operation. Named selection is represented by the source BUNNYMANNAMES list. `PickNewName` is recorded as a component call; the stand-in does not sample a name.

## Replay results

Ticks below are relative to replay start (90 game ticks, 30 ticks/second). The constructor already declares `idle_loop` with loop true. The graph starts in `init` and enters `idle` at tick zero. The recording delegates graph and brain updates to the Lua managers. `goToState` is an explicit test input in some scenarios; it does not establish that an AI node selected that state.

| Scenario | Input and observed results |
| --- | --- |
| client | Client construction, seed 42; pristine tags and normal build with insane override. |
| observed-beardlord | Observer sanity 0.2 in insanity mode; aura, five-second clear task, and beardlord death loot recorded. |
| nightmare-load | TimerExists true, OnLoad; beard build and forced four-item loot. |
| nightmare-event | Forced nightmare event duration 30; transition FX, timer, beard build. |
| master | advance 2, animationDone animover, advance 2; init@0, idle@0, idle@3 |
| brain | advance 2, advance 35; init@0, idle@0, idle@17, idle@34; Wander RUNNING, earlier priority branches FAILED; no target |
| run | advance 2, locomotor ['RunInDirection', 0], advance 2, animationDone animover, advance 2, advance 20, locomotor ['Stop'], advance 2; init@0, idle@0, run_start@3, run@5, run@15, run@26, run_stop@27; PlayAnimation run_pre@3, PlayAnimation run_loop loop@5, PlayAnimation run_loop loop@15, PlayAnimation run_loop loop@26, PushAnimation run_pst@27 |
| sleep | advance 2, event gotosleep, advance 2, animationDone animover, advance 2, advance 40, event onwakeup, advance 2, animationDone animover, advance 2; init@0, idle@0, sleep@3, sleeping@5, wake@47, idle@49; PlayAnimation sleep_pre@3, PlayAnimation sleep_loop@5, PlayAnimation sleep_pst@47, PlayAnimation idle_loop loop@49 |
| walk | advance 2, locomotor ['WalkInDirection', 0], advance 2, animationDone animover, advance 2, advance 18, locomotor ['Stop'], advance 2; init@0, idle@0, walk_start@3, walk@5, walk@21, walk_stop@25; PlayAnimation walk_pre@3, PlayAnimation walk_loop loop@5, PlayAnimation walk_loop loop@21, PushAnimation walk_pst@25 |
| pickup | advance 2, bufferedAction {'name': 'PICKUP', 'target': 'carrot'}, advance 12, animationDone animover, advance 2; init@0, idle@0, pickup@2, idle@15; PlayAnimation pig_pickup@2, PlayAnimation idle_loop loop@15; ACTIONS.PICKUP actionCommit ['carrot']@12, ACTIONS.PICKUP actionResult [True]@12 |
| cancel | advance 2, bufferedAction {'name': 'PICKUP', 'target': 'carrot'}, advance 3, removeTarget carrot, advance 10, animationDone animover, advance 2; init@0, idle@0, pickup@2, idle@16; PlayAnimation pig_pickup@2, PlayAnimation idle_loop loop@16; ACTIONS.PICKUP actionCommit ['carrot']@12, ACTIONS.PICKUP actionResult [False]@12 |
| cheer | advance 2, event cheer, advance 2, animationDone animover, advance 2; init@0, idle@0, cheer@3, idle@5; PlayAnimation idle_happy@3, PlayAnimation idle_loop loop@5 |
| idle-variants | advance 2, goToState funnyidle, animationDone animover, advance 2, goToState refuse, animationDone animover, advance 2, goToState abandon, animationDone animover, advance 2; init@0, idle@0, funnyidle@2, idle@3, refuse@4, idle@5, abandon@6, idle@7; PlayAnimation idle_creepy@2, PlayAnimation idle_loop loop@3, PlayAnimation pig_reject@4, PlayAnimation idle_loop loop@5, PlayAnimation abandon@6, PlayAnimation idle_loop loop@7 |
| eat | advance 2, bufferedAction {'name': 'EAT', 'target': 'carrot'}, advance 24, animationDone animover, advance 2; init@0, idle@0, eat@2, idle@27; PlayAnimation eat@2, PlayAnimation idle_loop loop@27; ACTIONS.EAT actionCommit ['carrot']@22, ACTIONS.EAT actionResult [True]@22 |
| attack | advance 2, target carrot, goToState attack, advance 16, animationDone animover, advance 2; init@0, idle@0, attack@2, idle@19; PlayAnimation atk@2, PlayAnimation idle_loop loop@19; DoAttack call ['carrot']@15 |
| timeout | advance 2, advance 90; init@0, idle@0, idle@17, idle@34, idle@51, idle@68, idle@85 |

The normal pickup commits at frame 10 and succeeds, whereas removing the target before the same frame produces false. EAT commits at frame 20 and succeeds. Attack calls DoAttack at frame 13 against the target; target damage is an engine/component boundary in this scenario. Sleep sound executes at frame 35 of sleeping.

## Clip audit

All `manrabbit` clips are unioned from the seven animation-bearing archives. The two build-only archives contain no anim.bin. `clipsNotInBank` is empty. Four-direction audit passes for the referenced clips. Dynamic expressions are the source declarations at SGbunnyman.lua:249 (`pushanim`), 256 and 257 (`v`, Play/Push), 261 (`start_anim`); the schema retains each expression/location. The exact static and executed playback records are in `clipPlays`.

## Unexecuted checklist

These source ranges are in the target prefab or its declared graph/brain/behaviour dependencies. The snapshot is authoritative for Lua declaration and execution coverage. The TS conclusions below refer to the runtime implementation.

### Prefab callbacks and branches

- 部分移植：地面 shadow_despawn；未移植 platform 局部坐标与移除时重挂接。 — `prefabs/bunnyman.lua:45-57 if in DoShadowFx` — if not isnightmare then
- 已移植 Talker 的 ontalk 事件与声音。 — `prefabs/bunnyman.lua:70-72 function ontalk` — local function ontalk(inst)
- 已移植：已有 clearbeardlordtask 时取消旧任务（Lua 83–84）。 — `prefabs/bunnyman.lua:83-84 if in SetObserverdBeardLord` — if inst.clearbeardlordtask ~= nil then
- 已移植 timerdone、busy 重试、还原 build；platform FX 缺口同 45–57。 — `prefabs/bunnyman.lua:89-104 function OnTimerDone` — local function OnTimerDone(inst, data)
- 已移植死亡检查。 — `prefabs/bunnyman.lua:109-110 if in SetForcedBeardLord` — if inst.components.health:IsDead() then
- 已移植延长已有计时器。 — `prefabs/bunnyman.lua:113-117 if in SetForcedBeardLord` — if t ~= nil then
- 已移植：强制噩梦计时器中的负理智光环。 — `prefabs/bunnyman.lua:137-138 elseif in CalcSanityAura` — elseif IsForcedNightmare(inst) then
- 已移植食物与帽子的接收测试。 — `prefabs/bunnyman.lua:146-159 function ShouldAcceptItem` — local function ShouldAcceptItem(inst, item)
- 部分移植：满包/堆叠判定、清仇恨、醒来、戴帽；未移植 leader:AddFollower、AddLoyaltyTime 与 minigame_participator。 — `prefabs/bunnyman.lua:161-206 function OnGetItemFromPlayer` — local function OnGetItemFromPlayer(inst, giver, item)
- 已移植拒绝动画与唤醒。 — `prefabs/bunnyman.lua:208-213 function OnRefuseItem` — local function OnRefuseItem(inst, item)
- 已移植 parasite hosted tag 检查。 — `prefabs/bunnyman.lua:215-217 function IsHost` — local function IsHost(dude)
- 已移植 SetTarget 与 ShareTarget。 — `prefabs/bunnyman.lua:219-226 function OnAttacked` — local function OnAttacked(inst, data)
- 已移植 ShareTarget。 — `prefabs/bunnyman.lua:228-234 function OnNewTarget` — local function OnNewTarget(inst, data)
- 已移植目标、装备 scare tag、肉类与距离检测。 — `prefabs/bunnyman.lua:238-258 function NormalRetargetFn` — local function NormalRetargetFn(inst)
- 已移植 hiding 与 CanTarget。 — `prefabs/bunnyman.lua:260-262 function NormalKeepTargetFn` — local function NormalKeepTargetFn(inst, target)
- 未移植：GetGiveUpString 的字符串表索引语义。 — `prefabs/bunnyman.lua:264-266 function giveupstring` — local function giveupstring()
- 未移植：GetBattleCryString 的字符串表索引语义。 — `prefabs/bunnyman.lua:268-275 function battlecry` — local function battlecry(combatcmp, target)
- 已移植 FOLLOWER 检查。 — `prefabs/bunnyman.lua:277-279 function GetStatus` — local function GetStatus(inst)
- 未移植：rabbitking leader/忠诚时间接口。 — `prefabs/bunnyman.lua:304-314 function SwitchLeaderToRabbitKing` — local function SwitchLeaderToRabbitKing(inst, rabbitking)
- 未移植：rabbitking 的 follower 链转移。 — `prefabs/bunnyman.lua:315-330 function TryToSwitchLeader` — local function TryToSwitchLeader(inst, target)
- 部分移植：rabbitking 两种 tag 的仇恨排除；leader 转移缺口见上。 — `prefabs/bunnyman.lua:331-342 function ShouldAggro` — local function ShouldAggro(inst, target)

The observed insanity scenario also executes CalcSanityAura, SetObserverdBeardLord, ClearObservedBeardlord and the beardlord branch of LootSetupFunction. Their TS callbacks are implemented.

### SG, brain and behaviour regions

The following are declared but unexecuted in the current profile. This includes the real Lua callback source locations for common states and behaviour nodes. External triggers and components (parasite/corpse manager, boating/drowning, abyss, electric fence, rabbit king, follower/trader targets, observer sanity, and home) require additional fixtures to establish execution coverage.

```text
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
behaviours/chaseandattack.lua:45-49 if in ChaseAndAttack:Visit: if combat.target ~= nil then
behaviours/chaseandattack.lua:55-118 if in ChaseAndAttack:Visit: if self.status == RUNNING then
behaviours/chattynode.lua:5-11 if in ChattyNode._ctor: if type(chatlines) == "table" and chatlines.chatterparams then
behaviours/chattynode.lua:29-88 if in ChattyNode:Visit: if self.status == RUNNING then
behaviours/doaction.lua:11-13 function DoAction:OnFail: function DoAction:OnFail()
behaviours/doaction.lua:15-17 function DoAction:OnSucceed: function DoAction:OnSucceed()
behaviours/doaction.lua:26-39 if in DoAction:Visit: if action then
behaviours/doaction.lua:45-55 if in DoAction:Visit: if self.status == RUNNING then
behaviours/faceentity.lua:12-14 function FaceEntity:HasLocomotor: function FaceEntity:HasLocomotor()
behaviours/faceentity.lua:20-27 if in FaceEntity:Visit: if self.target ~= nil then
behaviours/faceentity.lua:33-54 if in FaceEntity:Visit: if self.status == RUNNING then
behaviours/follow.lua:6-8 if in Follow._ctor: if type(min_dist) == "function" then
behaviours/follow.lua:13-15 if in Follow._ctor: if type(max_dist) == "function" then
behaviours/follow.lua:20-22 if in Follow._ctor: if type(target_dist) == "function" then
behaviours/follow.lua:39-49 function Follow:EvaluateDistances: function Follow:EvaluateDistances() -- this is run once per follow target
behaviours/follow.lua:51-57 function Follow:DBString: function Follow:DBString()
behaviours/follow.lua:59-67 function _distsq: local function _distsq(inst, targ)
behaviours/follow.lua:69-74 function Follow:AreDifferentPlatforms: function Follow:AreDifferentPlatforms(inst, target)
behaviours/follow.lua:85-105 if in Follow:Visit: if self.currenttarget ~= nil then
behaviours/follow.lua:108-109 if in Follow:Visit: if wasrunning then
behaviours/follow.lua:114-163 if in Follow:Visit: if self.status == RUNNING then
behaviours/leash.lua:14-20 elseif in Leash:Visit: elseif self.status == READY then
behaviours/leash.lua:21-27 elseif in Leash:Visit: elseif self.status == RUNNING then
behaviours/leash.lua:31-33 function Leash:DBString: function Leash:DBString()
behaviours/leash.lua:39-43 function Leash:GetDistFromHomeSq: function Leash:GetDistFromHomeSq()
behaviours/leash.lua:45-47 function Leash:IsInsideLeash: function Leash:IsInsideLeash()
behaviours/leash.lua:49-51 function Leash:IsOutsideReturnDist: function Leash:IsOutsideReturnDist()
behaviours/leash.lua:53-56 function Leash:GetMaxDistSq: function Leash:GetMaxDistSq()
behaviours/leash.lua:58-61 function Leash:GetReturnDistSq: function Leash:GetReturnDistSq()
behaviours/panic.lua:7-17 function Panic:Visit: function Panic:Visit()
behaviours/panic.lua:19-22 function Panic:PickNewDirection: function Panic:PickNewDirection()
behaviours/runaway.lua:18-19 else in RunAway._ctor: else
behaviours/runaway.lua:29-31 function RunAway:__tostring: function RunAway:__tostring()
behaviours/runaway.lua:33-94 function RunAway:GetRunAngle: function RunAway:GetRunAngle(pt, hp, sp)
behaviours/runaway.lua:96-116 function ShouldGoHome: local function ShouldGoHome(inst)
behaviours/runaway.lua:120-124 if in RunAway:Visit: if self.gethunterfn then
behaviours/runaway.lua:129-139 loop in RunAway:Visit: for _, ent in ipairs(ents) do
behaviours/runaway.lua:141-142 else in RunAway:Visit: else
behaviours/runaway.lua:145-146 if in RunAway:Visit: if self.hunter ~= nil and self.shouldrunfn ~= nil and not self.shouldrunfn(self.hunter, self.inst) then
behaviours/runaway.lua:152-183 if in RunAway:Visit: if self.status == RUNNING then
behaviours/wander.lua:36-37 if in Wander._ctor: if self.times.minwaittime <= 0 and self.times.randwaittime <= 0 then
behaviours/wander.lua:50-51 if in Wander:Visit: if not self.walking and self:IsFarFromHome() then
behaviours/wander.lua:54-59 if in Wander:Visit: if GetTime() > self.waittime then
behaviours/wander.lua:63-66 else in Wander:Visit: else
behaviours/wander.lua:72-74 function tostring_float: local function tostring_float(f)
behaviours/wander.lua:76-84 function Wander:DBString: function Wander:DBString()
behaviours/wander.lua:100-103 function Wander:GetMaxDistSq: function Wander:GetMaxDistSq()
behaviours/wander.lua:110-194 function Wander:PickNewDirection: function Wander:PickNewDirection()
behaviours/wander.lua:196-200 function Wander:HoldPosition: function Wander:HoldPosition()
brains/braincommon.lua:127-129 function onepicscarefn: local function onepicscarefn(inst, data)
brains/braincommon.lua:143-150 function PanicWhenScared: ActionNode(function()
brains/braincommon.lua:158-162 if in PanicWhenScared: if (GetTime() < scareendtime) ~= scared then
brains/braincommon.lua:171-176 function PanicWhenScared: panicscarednode.OnStop = function()
brains/bunnymanbrain.lua:44-47 loop in GetTraderFn: for _, player in ipairs(players) do
brains/bunnymanbrain.lua:52-54 function KeepTraderFn: local function KeepTraderFn(inst, target)
brains/bunnymanbrain.lua:57-58 if in FindFoodAction: if inst.sg:HasStateTag("busy") then
brains/bunnymanbrain.lua:61-63 function FindFoodAction: inst._can_eat_test = inst._can_eat_test or function(item)
brains/bunnymanbrain.lua:106-113 function GoHomeAction: local function GoHomeAction(inst)
brains/bunnymanbrain.lua:129-130 if in GetNoLeaderHomePos: if GetLeader(inst) then
brains/bunnymanbrain.lua:136-151 function FindNearbyScarer: local function FindNearbyScarer(inst)
stategraphs/SGbunnyman.lua:46-48 if in funnyidle.onenter: if inst.components.health:GetPercent() < TUNING.BUNNYMAN_PANIC_THRESH then
stategraphs/SGbunnyman.lua:49-51 elseif in funnyidle.onenter: elseif leader ~= nil and inst.components.follower:GetLoyaltyPercent() < .05 and not is_roll_called then
stategraphs/SGbunnyman.lua:52-54 elseif in funnyidle.onenter: elseif inst.components.combat:HasTarget() then
stategraphs/SGbunnyman.lua:55-57 elseif in funnyidle.onenter: elseif leader ~= nil and (inst.components.follower:GetLoyaltyPercent() > .3 or is_roll_called) then
stategraphs/SGbunnyman.lua:76-86 function death.onenter: onenter = function(inst, data)
stategraphs/SGbunnyman.lua:90-96 function function@90: EventHandler("animover", function(inst)
stategraphs/SGbunnyman.lua:108-109 if in abandon.onenter: if leader ~= nil and leader:IsValid() then
stategraphs/SGbunnyman.lua:179-184 function hit.onenter: onenter = function(inst)
stategraphs/SGbunnyman.lua:188-190 function function@188: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:7-14 function ClearStatusAilments: local function ClearStatusAilments(inst)
stategraphs/commonstates.lua:17-22 function onstep: local function onstep(inst)
stategraphs/commonstates.lua:32-37 if in onsleep: if fallingreason ~= nil and inst.sg:HasStateTag("jumping") then
stategraphs/commonstates.lua:49-53 function onfreeze: local function onfreeze(inst)
stategraphs/commonstates.lua:91-141 function hit_recovery_delay: local function hit_recovery_delay(inst, delay, max_hitreacts, skip_cooldown_fn)
stategraphs/commonstates.lua:143-153 function electrocute_recovery_delay: local function electrocute_recovery_delay(inst)
stategraphs/commonstates.lua:162-178 function update_electrocute_recovery_delay: local function update_electrocute_recovery_delay(inst)
stategraphs/commonstates.lua:193-211 function attack_can_electrocute: local function attack_can_electrocute(inst, data)
stategraphs/commonstates.lua:213-232 function spawn_electrocute_fx: local function spawn_electrocute_fx(inst, data, duration)
stategraphs/commonstates.lua:236-276 function try_goto_electrocute_state: local function try_goto_electrocute_state(inst, data, state, statedata, ongotostatefn)
stategraphs/commonstates.lua:280-290 function try_electrocute_onattacked: local function try_electrocute_onattacked(inst, data, state, statedata, ongotostatefn)
stategraphs/commonstates.lua:297-309 function onattacked: local function onattacked(inst, data, hitreact_cooldown, max_hitreacts, skip_cooldown_fn)
stategraphs/commonstates.lua:315 function function@315: return EventHandler("attacked", function(inst, data) onattacked(inst, data, hitreact_cooldown, max_hitreacts, skip_cooldown_fn) end)
stategraphs/commonstates.lua:325-334 function try_electrocute_onevent: local function try_electrocute_onevent(inst, data, state, statedata, ongotostatefn)
stategraphs/commonstates.lua:336-340 function onelectrocute: local function onelectrocute(inst, data)
stategraphs/commonstates.lua:349-357 function onattack: local function onattack(inst)
stategraphs/commonstates.lua:365-367 function should_use_corpse_state_on_load: local function should_use_corpse_state_on_load(inst, cause)
stategraphs/commonstates.lua:370-379 function ondeath: local function ondeath(inst, data)
stategraphs/commonstates.lua:424-428 if in idle.onenter: if pushanim then
stategraphs/commonstates.lua:466-467 if in onenter: if fns ~= nil and fns.onenter ~= nil then
stategraphs/commonstates.lua:502-503 if in onenter: if fns ~= nil and fns.onenter ~= nil then
stategraphs/commonstates.lua:583-584 if in run_start.onenter: if fns ~= nil and fns.startonenter ~= nil then -- this has to run before RunForward so that startonenter has a chance to update the run speed
stategraphs/commonstates.lua:586-587 if in run_start.onenter: if delaystart then
stategraphs/commonstates.lua:611-612 if in run.onenter: if fns ~= nil and fns.runonenter ~= nil then
stategraphs/commonstates.lua:637-638 if in run_stop.onenter: if fns ~= nil and fns.endonenter ~= nil then
stategraphs/commonstates.lua:643-644 else in run_stop.onenter: else
stategraphs/commonstates.lua:683-684 if in walk_start.onenter: if fns ~= nil and fns.startonenter ~= nil then -- this has to run before WalkForward so that startonenter has a chance to update the walk speed
stategraphs/commonstates.lua:686-687 if in walk_start.onenter: if delaystart then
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
stategraphs/commonstates.lua:1209-1210 if in sleep.onenter: if fns ~= nil and fns.onsleep ~= nil then
stategraphs/commonstates.lua:1249-1250 if in wake.onenter: if inst.components.sleeper ~= nil and inst.components.sleeper:IsAsleep() then
stategraphs/commonstates.lua:1252-1253 if in wake.onenter: if fns ~= nil and fns.onwake ~= nil then
stategraphs/commonstates.lua:1267-1269 function onunfreeze: local function onunfreeze(inst)
stategraphs/commonstates.lua:1271-1274 function onthaw: local function onthaw(inst)
stategraphs/commonstates.lua:1276-1283 function onenterfrozenpre: local function onenterfrozenpre(inst)
stategraphs/commonstates.lua:1285-1297 function onenterfrozenpst: local function onenterfrozenpst(inst)
stategraphs/commonstates.lua:1299-1302 function onenterfrozen: local function onenterfrozen(inst)
stategraphs/commonstates.lua:1304-1308 function onexitfrozen: local function onexitfrozen(inst)
stategraphs/commonstates.lua:1310-1317 function onenterthawpre: local function onenterthawpre(inst)
stategraphs/commonstates.lua:1319-1327 function onenterthawpst: local function onenterthawpst(inst)
stategraphs/commonstates.lua:1329-1332 function onenterthaw: local function onenterthaw(inst)
stategraphs/commonstates.lua:1334-1337 function onexitthaw: local function onexitthaw(inst)
stategraphs/commonstates.lua:1510-1540 function electrocute.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:1544-1550 function electrocute.ontimeout: ontimeout = function(inst)
stategraphs/commonstates.lua:1552-1563 function electrocute.onexit: onexit = function(inst)
stategraphs/commonstates.lua:1570-1581 function electrocute_pst.onenter: onenter = function(inst)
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
stategraphs/commonstates.lua:2501-2507 function DoCorpseErode: local function DoCorpseErode(inst)
stategraphs/commonstates.lua:2509-2527 function TryReplaceWithCorpsePrefab: local function TryReplaceWithCorpsePrefab(inst)
stategraphs/commonstates.lua:2533-2549 function corpse.onenter: onenter = function(inst, loading)
stategraphs/commonstates.lua:2570-2579 function corpse_idle.onenter: onenter = function(inst, start_anim)
stategraphs/commonstates.lua:2586-2596 function corpse_hit.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:2601 function function@2601: FrameEvent(6, function(inst) inst.sg:RemoveStateTag("hit") end),
stategraphs/commonstates.lua:2606-2610 function function@2606: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:2878-2882 function oncorpsechomped: local function oncorpsechomped(inst, data)
stategraphs/commonstates.lua:2905-2908 function parasite_revive.onenter: onenter = function(inst)
stategraphs/commonstates.lua:2912 function function@2912: EventHandler("animover", function(inst) inst.sg:GoToState("idle") end ),
```

## TS implementation and scope

The runtime modules are [prefab](../../packages/prefab/src/bunnyman.ts), [stategraph](../../packages/stategraphs/src/SGbunnyman.ts), and [brain](../../packages/brains/src/bunnymanbrain.ts). The generated schema supplies the normal and forced build, bank, archive set, clip names and lengths, stats, diet, names, tuning, loot presets, and acid configuration. The prefab factory receives world, position and sprites for the manager's normal entry point. The legacy save has `_vampireinitialized` and `vampire` booleans with 600-health vampires; the current original Lua has neither field. The strict importer retains them and the observed legacy maxhealth. No vampire-specific behavior is implemented from those fields.

The TS tests compare actual graph transitions, Play/Push clip sequences and loop flags, action commit ticks and result, the attack's target damage and tick, and the Wander node result against the signed-in Lua snapshot. The twelve replay scenarios cover the initial state, walk/run, sleep/wake, timeout, cheer, funnyidle/refuse/abandon, pickup success and invalidated target, EAT, attack and the no-target brain. Direct action creation in TS enters the action state without a separate `goToState` call; the test compares resulting clips and commit ticks. Lua omits loop on one-shot clips; they use false in TS. CommonStates handles the sleeping loop and stop queues.

Remaining reachable source branches are marked in the owning TS modules. In particular, the prefab constructor's observer-specific build override (376), dynamic shadow (357), MakeChatter (389), drownable and bloomer (412–414) are pending. SG source 45 roll call, 83–94 hosted parasite death, and 254–257 hop, sink, void, parasite revival and corpse-manager branches are pending. The shared corpse state can erode a dead creature. Brain's ChattyNode wrappers, equipped scarer query, cave-specific daylight and the external home/leader integration are pending. `FindNearbyScarer` is not called by the source OnStart. The rabbit house's saved spawner child is still handled by its existing converter, independent of the standalone bunnyman records.

## Runtime verification

On the merged worktree, the default save opens in both Master and Caves. A temporary in-page probe spawned a rabbitman next to the player, stopped its brain, and invoked the real acid infusion component. At headings 0°, 90°, 180°, 270° the selected facing bits were 8, 1, 2, 4 respectively. Each resolved frame had eight quads, and both parent and acid-smoke child reported `active`; the puff produced one batched effect after its randomized delay. The test also checks parent/child sleep and wake via tile activity. The probe reported zero page errors.
