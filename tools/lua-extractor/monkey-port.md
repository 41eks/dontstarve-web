# monkey 录制和复查

入口是 prefabs/monkey.lua:410–529。普通与梦魇使用同一个 SGmonkey。梦魇是 SetBuild，非皮肤。两件临时装备由 CreateEntity 构造，persists=false，没有 SetParent。没有同文件的其他 Prefab。

在仓库根目录设置 DST_LUA_ROOT。以下命令按快照逐个生成所有声明函数的 scaffold，包括 CommonStates、两个 brain、behaviours 和匿名回调。未进入的函数和分支按源码行与条件列在 --unexecuted 中。该命令的 prefab 部分只统计构造场景。

```bash
f=tools/profile/snapshots/monkey.json
pnpm extract:lua --prefab monkey
for option in declarations replay unexecuted check; do pnpm extract:lua --prefab monkey --"$option"; done
jq -r '(.localFunctions[] | select(.topLevel) | .name), .declarations.functions[].scaffold' "$f" | sort -u |
while read -r fn; do pnpm extract:lua --prefab monkey --state-drafts --scaffold "$fn"; done
jq '.declarations.functions[] | {file,startLine,parameters,method,signature,referencedBy,calledBy,scaffold}' "$f"
jq '.recordings[] | select(.replay) | {scenario, expected:[.replay.operations|to_entries[]|{order:.key}+.value]}' "$f"
```

[快照](../profile/snapshots/monkey.json) 中 scenario 是输入，expected 的索引是同 tick 内顺序。functionCall 的 function、caller、args、returns 对应被调函数、调用点、实参和返回值。visit 给出节点状态与目标。actionCommit 只表示尝试，actionResult 的 args[0] 表示实际成功。录制器按 30 Hz 推进，时间线的声明帧和执行 tick 分列。

|场景|输入与预期|
|---|---|
|client / master|六向 idle_loop 循环，普通形态不保存 nightmare|
|nightmare / forced|分别加载 nightmare 和已有 forcenightmare 计时器，透明度 0.6，强制形态额外固定掉落|
|brain / dark|无目标，普通脑搜索后 Wander，梦魇脑先装备再 ChaseAndAttack 失败并 Wander|
|walk|tick 2 发出行走意图，3 walk_pre，5 walk_loop，17 超时重进 walk|
|eat|2 进入 eat 循环，10 安排四次声音，37 离开时没有缓冲动作|
|events|近距离 doattack，3 atk，21 命中回调，23 taunt，32 安排十二次声音，60 无弹药返回 idle 后仍播放 throw|
|action / cancel|2 拾取香蕉播 interact，帧 25 在 tick 28 提交，移除目标时失败，分别于 30 / 31 回 idle|

idle_loop 和 eat 显式循环。walk_loop 按 commonstates 的超时重播。playanim 和 start_anim 为动态参数，当前回放没有传入额外动画。

## 构造覆盖缺口和移植结论

SG、brain 和 behaviours 的未执行条目按录制器输出保留，表示执行覆盖缺口。回放比对只涵盖上表路径。

- 已移植 `prefabs/monkey.lua:34-47 if in SetHarassPlayer: if inst.harassplayer ~= player then`
- 已移植 `prefabs/monkey.lua:51-53 function IsPoop: local function IsPoop(item)`
- 已移植 `prefabs/monkey.lua:55-64 function oneat: local function oneat(inst)`
- 已移植 `prefabs/monkey.lua:66-70 function onthrow: local function onthrow(weapon, inst)`
- 已移植 `prefabs/monkey.lua:72-74 function hasammo: local function hasammo(inst)`
- 已移植 `prefabs/monkey.lua:111-113 function _ForgetTarget: local function _ForgetTarget(inst)`
- 已移植 `prefabs/monkey.lua:116-136 function OnAttacked: local function OnAttacked(inst, data)`
- 已移植 `prefabs/monkey.lua:138-140 function IsBanana: local function IsBanana(item)`
- 部分移植，缺玩家 TryLuckRoll 修正 `prefabs/monkey.lua:142-166 function FindTargetOfInterest: local function FindTargetOfInterest(inst)`
- 已移植 `prefabs/monkey.lua:171-184 function retargetfn: local function retargetfn(inst)`
- 已移植 `prefabs/monkey.lua:186-188 function shouldKeepTarget: local function shouldKeepTarget(inst)`
- 未移植，缺世界 entity_death 和返家关联 `prefabs/monkey.lua:190-197 function _DropAndGoHome: local function _DropAndGoHome(inst)`
- 未移植，缺世界 entity_death 和返家关联 `prefabs/monkey.lua:199-205 function OnMonkeyDeath: local function OnMonkeyDeath(inst, data)`
- 已移植 `prefabs/monkey.lua:207-213 function onpickup_delayed: local function onpickup_delayed(inst, item)`
- 已移植 `prefabs/monkey.lua:214-224 function OnPickup: local function OnPickup(inst, data)`
- 未移植，缺形态特效实体 `prefabs/monkey.lua:226-240 function DoFx: local function DoFx(inst)`
- 未移植，缺形态特效实体 `prefabs/monkey.lua:242-267 function DoForceNightmareFx: local function DoForceNightmareFx(inst, isnightmare)`
- 已移植 `prefabs/monkey.lua:269-286 function SetNormalMonkey: local function SetNormalMonkey(inst)`
- 已移植 `prefabs/monkey.lua:298-300 if in SetNightmareMonkey: if inst.task ~= nil then`
- 已移植 `prefabs/monkey.lua:323-325 function IsWorldNightmare: local function IsWorldNightmare(inst, phase)`
- 已移植 `prefabs/monkey.lua:327-347 function OnTimerDone: local function OnTimerDone(inst, data)`
- 已移植 `prefabs/monkey.lua:349-369 function OnForceNightmareState: local function OnForceNightmareState(inst, data)`
- 已移植 `prefabs/monkey.lua:371-384 function TestNightmarePhase: local function TestNightmarePhase(inst, phase)`
- 已移植 `prefabs/monkey.lua:386-388 function TestNightmareArea: local function TestNightmareArea(inst)--, area)`
- 已移植 `prefabs/monkey.lua:390-393 function OnCustomHaunt: local function OnCustomHaunt(inst)`
- 已移植 `prefabs/monkey.lua:500 function inst._onharassplayerremoved: inst._onharassplayerremoved = function() SetHarassPlayer(inst, nil) end`
- 未移植，缺世界 entity_death 和返家关联 `prefabs/monkey.lua:505 function inst.listenfn: inst.listenfn = function(listento, data) OnMonkeyDeath(inst, data) end`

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
behaviours/doaction.lua:11-13 function DoAction:OnFail: function DoAction:OnFail()
behaviours/doaction.lua:15-17 function DoAction:OnSucceed: function DoAction:OnSucceed()
behaviours/doaction.lua:26-39 if in DoAction:Visit: if action then
behaviours/doaction.lua:45-55 if in DoAction:Visit: if self.status == RUNNING then
behaviours/faceentity.lua:12-14 function FaceEntity:HasLocomotor: function FaceEntity:HasLocomotor()
behaviours/faceentity.lua:16-56 function FaceEntity:Visit: function FaceEntity:Visit()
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
behaviours/leash.lua:10-29 function Leash:Visit: function Leash:Visit()
behaviours/leash.lua:31-33 function Leash:DBString: function Leash:DBString()
behaviours/leash.lua:35-37 function Leash:GetHomePos: function Leash:GetHomePos()
behaviours/leash.lua:39-43 function Leash:GetDistFromHomeSq: function Leash:GetDistFromHomeSq()
behaviours/leash.lua:45-47 function Leash:IsInsideLeash: function Leash:IsInsideLeash()
behaviours/leash.lua:49-51 function Leash:IsOutsideReturnDist: function Leash:IsOutsideReturnDist()
behaviours/leash.lua:53-56 function Leash:GetMaxDistSq: function Leash:GetMaxDistSq()
behaviours/leash.lua:58-61 function Leash:GetReturnDistSq: function Leash:GetReturnDistSq()
behaviours/panic.lua:7-17 function Panic:Visit: function Panic:Visit()
behaviours/panic.lua:19-22 function Panic:PickNewDirection: function Panic:PickNewDirection()
behaviours/runaway.lua:11-17 elseif in RunAway._ctor: elseif type(hunterparams) == "table" then
behaviours/runaway.lua:18-19 else in RunAway._ctor: else
behaviours/runaway.lua:29-31 function RunAway:__tostring: function RunAway:__tostring()
behaviours/runaway.lua:33-94 function RunAway:GetRunAngle: function RunAway:GetRunAngle(pt, hp, sp)
behaviours/runaway.lua:96-116 function ShouldGoHome: local function ShouldGoHome(inst)
behaviours/runaway.lua:120-124 if in RunAway:Visit: if self.gethunterfn then
behaviours/runaway.lua:125-140 elseif in RunAway:Visit: elseif self.hunterseeequipped then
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
brains/monkeybrain.lua:37-40 function ShouldRunFn: local function ShouldRunFn(inst, hunter)
brains/monkeybrain.lua:42-59 function GetPoop: local function GetPoop(inst)
brains/monkeybrain.lua:71-77 function ItemIsInList: local function ItemIsInList(item, list)
brains/monkeybrain.lua:79-82 function SetCurious: local function SetCurious(inst)
brains/monkeybrain.lua:94-98 elseif in EatFoodAction: elseif inst.components.inventory ~= nil and inst.components.eater ~= nil then
brains/monkeybrain.lua:109-118 if in EatFoodAction: if inst.components.inventory ~= nil and not inst.components.inventory:GetEquippedItem(EQUIPSLOTS.HEAD) then
brains/monkeybrain.lua:122-129 loop in EatFoodAction: for _, item in ipairs(ents) do
brains/monkeybrain.lua:133-139 loop in EatFoodAction: for _, item in ipairs(ents) do
brains/monkeybrain.lua:143-147 loop in EatFoodAction: for _, item in ipairs(ents) do
brains/monkeybrain.lua:150-151 if in EatFoodAction: if not inst.curious or inst.components.combat:HasTarget() then
brains/monkeybrain.lua:155-165 loop in EatFoodAction: for _, item in ipairs(ents) do
brains/monkeybrain.lua:169-172 function OnLootingCooldown: local function OnLootingCooldown(inst)
brains/monkeybrain.lua:177-259 function AnnoyLeader: local function AnnoyLeader(inst)
brains/monkeybrain.lua:261-263 function GetFaceTargetFn: local function GetFaceTargetFn(inst)
brains/monkeybrain.lua:265-267 function KeepFaceTargetFn: local function KeepFaceTargetFn(inst, target)
brains/monkeybrain.lua:269-276 function GoHome: local function GoHome(inst)
brains/monkeybrain.lua:278-282 function EquipWeapon: local function EquipWeapon(inst, weapon)
brains/monkeybrain.lua:299 function function@299: function(hunter) return ShouldRunFn(self.inst, hunter) end
brains/monkeybrain.lua:306 function function@306: ActionNode(function() EquipWeapon(self.inst, self.inst.weaponitems.thrower) end, "Equip Thrower"),
brains/monkeybrain.lua:330-332 function MonkeyBrain:OnStart: Leash(self.inst, function() if self.inst.components.combat.target then
brains/monkeybrain.lua:342 function function@342: ActionNode(function() EquipWeapon(self.inst, self.inst.weaponitems.hitter) end, "Equip hitter"),
brains/monkeybrain.lua:354-356 function function@354: Wander(self.inst, function() if self.inst.harassplayer then
- 已移植 `prefabs/monkey.lua:51-53 function IsPoop: local function IsPoop(item)`
stategraphs/SGmonkey.lua:60-62 if in idle.onenter: if playanim then
stategraphs/SGmonkey.lua:174-177 function function@174: TimeEvent(14*FRAMES, function(inst)
stategraphs/SGmonkey.lua:195-196 if in function@193: if math.random() < 0.1 then
stategraphs/SGmonkey.lua:208-210 function function@208: TimeEvent(1*FRAMES, function(inst)
stategraphs/SGmonkey.lua:226-228 function function@226: TimeEvent(1*FRAMES, function(inst)
stategraphs/SGmonkey.lua:233-235 function function@233: TimeEvent(1*FRAMES, function(inst)
stategraphs/commonstates.lua:7-14 function ClearStatusAilments: local function ClearStatusAilments(inst)
stategraphs/commonstates.lua:29-42 function onsleep: local function onsleep(inst)
stategraphs/commonstates.lua:49-53 function onfreeze: local function onfreeze(inst)
stategraphs/commonstates.lua:91-141 function hit_recovery_delay: local function hit_recovery_delay(inst, delay, max_hitreacts, skip_cooldown_fn)
stategraphs/commonstates.lua:143-153 function electrocute_recovery_delay: local function electrocute_recovery_delay(inst)
stategraphs/commonstates.lua:158-160 function update_hit_recovery_delay: local function update_hit_recovery_delay(inst)
stategraphs/commonstates.lua:162-178 function update_electrocute_recovery_delay: local function update_electrocute_recovery_delay(inst)
stategraphs/commonstates.lua:193-211 function attack_can_electrocute: local function attack_can_electrocute(inst, data)
stategraphs/commonstates.lua:213-232 function spawn_electrocute_fx: local function spawn_electrocute_fx(inst, data, duration)
stategraphs/commonstates.lua:236-276 function try_goto_electrocute_state: local function try_goto_electrocute_state(inst, data, state, statedata, ongotostatefn)
stategraphs/commonstates.lua:280-290 function try_electrocute_onattacked: local function try_electrocute_onattacked(inst, data, state, statedata, ongotostatefn)
stategraphs/commonstates.lua:297-309 function onattacked: local function onattacked(inst, data, hitreact_cooldown, max_hitreacts, skip_cooldown_fn)
stategraphs/commonstates.lua:325-334 function try_electrocute_onevent: local function try_electrocute_onevent(inst, data, state, statedata, ongotostatefn)
stategraphs/commonstates.lua:336-340 function onelectrocute: local function onelectrocute(inst, data)
stategraphs/commonstates.lua:365-367 function should_use_corpse_state_on_load: local function should_use_corpse_state_on_load(inst, cause)
stategraphs/commonstates.lua:370-379 function ondeath: local function ondeath(inst, data)
stategraphs/commonstates.lua:395-396 if in function@387: if is_moving and not should_move then
stategraphs/commonstates.lua:398-399 if in function@387: if can_run and (should_run or not can_walk) then
stategraphs/commonstates.lua:683-684 if in walk_start.onenter: if fns ~= nil and fns.startonenter ~= nil then -- this has to run before WalkForward so that startonenter has a chance to update the walk speed
stategraphs/commonstates.lua:686-687 if in walk_start.onenter: if delaystart then
stategraphs/commonstates.lua:711-712 if in walk.onenter: if fns ~= nil and fns.walkonenter ~= nil then
stategraphs/commonstates.lua:736-746 function walk_stop.onenter: onenter = function(inst)
stategraphs/commonstates.lua:1183-1187 function sleeponanimover: local function sleeponanimover(inst)
stategraphs/commonstates.lua:1189-1193 function onwakeup: local function onwakeup(inst)
stategraphs/commonstates.lua:1195-1197 function onentersleeping: local function onentersleeping(inst)
stategraphs/commonstates.lua:1204-1212 function sleep.onenter: onenter = function(inst)
stategraphs/commonstates.lua:1244-1255 function wake.onenter: onenter = function(inst)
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
stategraphs/commonstates.lua:1390-1406 function hit.onenter: onenter = function(inst)
stategraphs/commonstates.lua:1446-1457 function death.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:1510-1540 function electrocute.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:1544-1550 function electrocute.ontimeout: ontimeout = function(inst)
stategraphs/commonstates.lua:1552-1563 function electrocute.onexit: onexit = function(inst)
stategraphs/commonstates.lua:1570-1581 function electrocute_pst.onenter: onenter = function(inst)
stategraphs/commonstates.lua:2501-2507 function DoCorpseErode: local function DoCorpseErode(inst)
stategraphs/commonstates.lua:2509-2527 function TryReplaceWithCorpsePrefab: local function TryReplaceWithCorpsePrefab(inst)
stategraphs/commonstates.lua:2533-2549 function corpse.onenter: onenter = function(inst, loading)
stategraphs/commonstates.lua:2570-2579 function corpse_idle.onenter: onenter = function(inst, start_anim)
stategraphs/commonstates.lua:2586-2596 function corpse_hit.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:2601 function function@2601: FrameEvent(6, function(inst) inst.sg:RemoveStateTag("hit") end),
stategraphs/commonstates.lua:2606-2610 function function@2606: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:2860-2865 function oncorpsedeathanimover: local function oncorpsedeathanimover(inst)
stategraphs/commonstates.lua:2878-2882 function oncorpsechomped: local function oncorpsechomped(inst, data)
```
