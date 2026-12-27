# pigman 录制及移植核对

源入口为 prefabs/pigman.lua:859 的 normal（742–763）和 common(false)（578–740）。普通和变身都在同一实体，分别使用 SGpig / pigbrain 和 SGwerepig / werepigbrain。没有 SetParent 子实体或 prefab 皮肤。普通 build 从 213 行的两个选项随机选，变身使用 werepig_build。牛年覆盖来自 599 行。pigguard 和 moonpig 的独有路径不适用。

## 重跑与查询

在仓库根目录设置 DST_LUA_ROOT。以下循环从 [快照](../profile/snapshots/pigman.json) 逐一生成 290 个声明函数的 scaffold。签名、参数、方法标志、引用和函数调用顺序都可由快照查询。ordered 的 key 为同一场景的全局顺序，value 含 tick。functionCall 记录 function、caller、args、returns。visit、transition、timeline 和 actionResult 分别表示节点访问、切换、时间线和动作实际结果。未执行清单按函数和分支列出，包含各 behaviour 与 commonstates。

```bash
f=tools/profile/snapshots/pigman.json
pnpm extract:lua --prefab pigman
for option in declarations replay unexecuted check; do pnpm extract:lua --prefab pigman --"$option"; done
pnpm extract:lua --prefab pigman --scaffold normal --state-drafts
pnpm extract:lua --scaffold prefabs/pigman.lua --state-drafts
jq -r '.declarations.functions[].scaffold' "$f" | sort -u |
while read -r selector; do pnpm extract:lua --scaffold "$selector" --state-drafts; done
jq '.declarations.functions[] | {file,startLine,startColumn,parameters,method,signature,referencedBy,calledBy,scaffold}' "$f"
jq '.recordings[] | select(.replay) | {scenario,ordered:(.replay.operations|to_entries)}' "$f"
```

|场景|输入及原版结果|
|---|---|
|client|四向 idle_loop 循环，隐藏 hat 和 ARM_carry_up，pristine 后返回|
|seed|种子 259，经 OnLoad 恢复普通 build、初始化标记再保存|
|master|初始 init → idle，沿用构造动画，tick 3 收到 animover 后回 idle|
|brain|白天地面，无玩家，tick 1 GetTraderFn 和 FindFoodAction 均无返回值，进入 Wander|
|were|调用注册的 SetOnWereFn，切换脑和图，init → idle 播 were_idle_loop 循环。此处单独回放回调，不含 werebeast 组件发出的 transformwere 事件|
|walk|tick 2 走动，3 进入 walk_start 播 walk_pre，5 进入 walk 播 walk_loop 循环。脚步时间线为 0、12 帧|
|action / cancel|tick 2 对 fruit 发起 PICKUP，pig_pickup 单次播放。第 10 帧在 tick 12 提交，目标有效时成功，提前移除则失败，15 / 16 回 idle|
|cheer|牛年。tick 3 进入 cheer 播 buff，5 回 idle，6 指定 funnyidle 播 idle_creepy，7 回 idle|
|timeout|推进 62 tick，Lua 在 17、34、51 超时回 idle。TS 以 16 帧间隔调度，核对状态次数|
|jobs|tick 2 chop 播 atk，第 13 帧提交。19 dropitem 播 pig_pickup，第 10 帧提交（Lua tick 30，TS tick 29，Lua 调度在下一 tick 执行）。34 win_yotb 播 win。三次 animover 回 idle。直接进状态，无缓冲目标|
|were-action|tick 2 eat，第 20 帧提交。26 attack 播 were_atk_pre，再 Push were_atk 单次。42 攻击，45 animqueueover 回 idle 播 were_atk_pst 并排入循环 were_idle_loop。TS 直接发队列结束信号|

TS 使用 scheduler，显式完成信号按一帧内最后半帧注入。Lua 的缓冲动作直接进入目的状态，TS 通过 startAction 进入，测试额外检查目的状态。未传 loop 的单次动画显式为 false。动画方向审计的缺失表为空，动态参数为 pushanim、start_anim 和 v。遇到未确定的参数时以快照及 schema 为准。


## TS 实现与回放边界

运行时入口在 packages/prefab/src/pigman.ts，图在 packages/stategraphs/src/SGpig.ts，两个脑在 packages/brains/src/pigbrain.ts 和 werepigbrain.ts。normal 和 common 接收创建场景所需的世界、位置、资源声明接口。SetNormalPig、OnEat 等通过构造闭包获取世界，实例类型收窄为 PigmanInstance。OnSave 和 OnLoad 使用生成签名。行为树的 self 是脑实例。CustomOnHaunt 的外层适配器用 false 表达 Lua 的空返回值。

十个回放读取快照的步骤，按绝对 tick 驱动 TS，避免反复累加小数秒使 tick 12 推迟到 13。测试核对状态、播放、队列、循环、拾取结果、Wander 结果和 GetTraderFn、FindFoodAction、HasValidHome、get_loco_anim 的调用及参数。共 122 条 Lua functionCall，未对所有调用做 TS 跟踪。事件直接引用的函数有时只记在 eventHandler 或 timeline。未验证夜间找光、复杂跟随、砍树选目标、救援、角色语音、小游戏、尸体、寄生、溺水、跳船、完整音效和社交逻辑。事件覆盖以快照为准。

## 构造未执行清单

- 已移植 `prefabs/pigman.lua:38-41 function GetPigToken: local function GetPigToken(inst)`
- 未移植，缺 talker 剧本和咕哝音效 `prefabs/pigman.lua:43-45 function ontalk: local function ontalk(inst, script)`
- 已移植 `prefabs/pigman.lua:47-52 function CalcSanityAura: local function CalcSanityAura(inst, observer)`
- 部分移植，缺 follower.GetLoyaltyPercent `prefabs/pigman.lua:54-70 function ShouldAcceptItem: local function ShouldAcceptItem(inst, item)`
- 部分移植，缺 leader.AddFollower 和忠诚时间 `prefabs/pigman.lua:72-119 function OnGetItemFromPlayer: local function OnGetItemFromPlayer(inst, giver, item)`
- 已移植 `prefabs/pigman.lua:121-126 function OnRefuseItem: local function OnRefuseItem(inst, item)`
- 已移植 `prefabs/pigman.lua:128-139 function OnEat: local function OnEat(inst, food)`
- 未移植，缺 deciduous_root.owner `prefabs/pigman.lua:144-157 function OnAttackedByDecidRoot: local function OnAttackedByDecidRoot(inst, attacker)`
- 不适用，守卫专属 `prefabs/pigman.lua:159-161 function IsPig: local function IsPig(dude)`
- 已移植 `prefabs/pigman.lua:163-165 function IsWerePig: local function IsWerePig(dude)`
- 已移植 `prefabs/pigman.lua:167-169 function IsNonWerePig: local function IsNonWerePig(dude)`
- 不适用，守卫专属 `prefabs/pigman.lua:171-173 function IsGuardPig: local function IsGuardPig(dude)`
- 已移植 `prefabs/pigman.lua:175-177 function IsHost: local function IsHost(dude)`
- 部分移植，缺树根来源 `prefabs/pigman.lua:179-201 function OnAttacked: local function OnAttacked(inst, data)`
- 已移植 `prefabs/pigman.lua:203-211 function OnNewTarget: local function OnNewTarget(inst, data)`
- 部分移植，缺 minigame_spectator `prefabs/pigman.lua:217-247 function NormalRetargetFn: local function NormalRetargetFn(inst)`
- 已移植 `prefabs/pigman.lua:249-253 function NormalKeepTargetFn: local function NormalKeepTargetFn(inst, target)`
- 已移植 `prefabs/pigman.lua:256-260 function NormalShouldSleep: local function NormalShouldSleep(inst)`
- 未移植，缺树木协同目标 `prefabs/pigman.lua:264-269 function SuggestTreeTarget: local function SuggestTreeTarget(inst, data)`
- 已移植 `prefabs/pigman.lua:271-276 function OnItemGet: local function OnItemGet(inst, data)`
- 已移植 `prefabs/pigman.lua:278-283 function OnItemLose: local function OnItemLose(inst, data)`
- 部分移植，缺 YOTP 信号 `prefabs/pigman.lua:285-292 function SetupPigToken: local function SetupPigToken(inst)`
- 部分移植，缺 YOTP 信号 `prefabs/pigman.lua:294-305 function ReplacePigToken: local function ReplacePigToken(inst)`
- 不适用，守卫专属 `prefabs/pigman.lua:346-386 function GuardRetargetFn: local function GuardRetargetFn(inst)`
- 不适用，守卫专属 `prefabs/pigman.lua:388-406 function GuardKeepTargetFn: local function GuardKeepTargetFn(inst, target)`
- 不适用，守卫专属 `prefabs/pigman.lua:408-410 function GuardShouldSleep: local function GuardShouldSleep(inst)`
- 不适用，守卫专属 `prefabs/pigman.lua:412-414 function GuardShouldWake: local function GuardShouldWake(inst)`
- 不适用，守卫专属 `prefabs/pigman.lua:418-448 function SetGuardPig: local function SetGuardPig(inst)`
- 已移植 `prefabs/pigman.lua:452-463 function WerepigRetargetFn: local function WerepigRetargetFn(inst)`
- 已移植 `prefabs/pigman.lua:465-470 function WerepigKeepTargetFn: local function WerepigKeepTargetFn(inst, target)`
- 不适用，月猪专属 `prefabs/pigman.lua:472-475 function IsNearMoonBase: local function IsNearMoonBase(inst, dist)`
- 不适用，月猪专属 `prefabs/pigman.lua:478-491 function MoonpigRetargetFn: local function MoonpigRetargetFn(inst)`
- 不适用，月猪专属 `prefabs/pigman.lua:493-497 function MoonpigKeepTargetFn: local function MoonpigKeepTargetFn(inst, target)`
- 已移植 `prefabs/pigman.lua:499-501 function WerepigSleepTest: local function WerepigSleepTest(inst)`
- 已移植 `prefabs/pigman.lua:503-505 function WerepigWakeTest: local function WerepigWakeTest(inst)`
- 已移植 `prefabs/pigman.lua:540-545 function GetStatus: local function GetStatus(inst)`
- 不适用，月猪专属 `prefabs/pigman.lua:547-549 function displaynamefn: local function displaynamefn(inst)`
- 已移植 `prefabs/pigman.lua:566-573 function CustomOnHaunt: local function CustomOnHaunt(inst)`
- 不适用，月猪专属 `prefabs/pigman.lua:606-616 if in common: if moonbeast then`
- 不适用，守卫专属 `prefabs/pigman.lua:765-782 function guard: local function guard()`
- 不适用，月猪专属 `prefabs/pigman.lua:800-813 function OnMoonPetrify: local function OnMoonPetrify(inst)`
- 不适用，月猪专属 `prefabs/pigman.lua:815-819 function OnMoonTransformed: local function OnMoonTransformed(inst, data)`
- 不适用，月猪专属 `prefabs/pigman.lua:821-857 function moon: local function moon()`

## SG、brain、behaviours 及共用函数回放缺口

以下各条均未被回放触达。源码条件和行号来自 --unexecuted。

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
behaviours/findlight.lua:14-16 function FindLight:DBString: function FindLight:DBString()
behaviours/findlight.lua:18-44 function FindLight:Visit: function FindLight:Visit()
behaviours/findlight.lua:47-50 function FindLight:PickTarget: function FindLight:PickTarget()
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
behaviours/runaway.lua:125-140 elseif in RunAway:Visit: elseif self.hunterseeequipped then
behaviours/runaway.lua:145-146 if in RunAway:Visit: if self.hunter ~= nil and self.shouldrunfn ~= nil and not self.shouldrunfn(self.hunter, self.inst) then
behaviours/runaway.lua:152-183 if in RunAway:Visit: if self.status == RUNNING then
behaviours/wander.lua:36-37 if in Wander._ctor: if self.times.minwaittime <= 0 and self.times.randwaittime <= 0 then
behaviours/wander.lua:49-68 elseif in Wander:Visit: elseif self.status == RUNNING then
behaviours/wander.lua:72-74 function tostring_float: local function tostring_float(f)
behaviours/wander.lua:76-84 function Wander:DBString: function Wander:DBString()
behaviours/wander.lua:86-88 function Wander:GetHomePos: function Wander:GetHomePos()
behaviours/wander.lua:90-93 function Wander:GetDistFromHomeSq: function Wander:GetDistFromHomeSq()
behaviours/wander.lua:95-98 function Wander:IsFarFromHome: function Wander:IsFarFromHome()
behaviours/wander.lua:100-103 function Wander:GetMaxDistSq: function Wander:GetMaxDistSq()
behaviours/wander.lua:110-194 function Wander:PickNewDirection: function Wander:PickNewDirection()
behaviours/wander.lua:196-200 function Wander:HoldPosition: function Wander:HoldPosition()
brains/braincommon.lua:86-89 function ShouldTriggerPanic: local function ShouldTriggerPanic(inst)
brains/braincommon.lua:92-94 function BrainCommon.PanicTrigger: BrainCommon.PanicTrigger = function(inst)
brains/braincommon.lua:104-106 function BrainCommon.ElectricFencePanicTrigger: BrainCommon.ElectricFencePanicTrigger = function(inst)
brains/braincommon.lua:127-129 function onepicscarefn: local function onepicscarefn(inst, data)
brains/braincommon.lua:143-150 function PanicWhenScared: ActionNode(function()
brains/braincommon.lua:158-162 if in PanicWhenScared: if (GetTime() < scareendtime) ~= scared then
brains/braincommon.lua:171-176 function PanicWhenScared: panicscarednode.OnStop = function()
brains/pigbrain.lua:41-43 function ShouldRunAway: local function ShouldRunAway(inst, target)
brains/pigbrain.lua:48-51 loop in GetTraderFn: for _, player in ipairs(players) do
brains/pigbrain.lua:55-57 function KeepTraderFn: local function KeepTraderFn(inst, target)
brains/pigbrain.lua:60-67 function IsFoodValid: local function IsFoodValid(item, inst)
brains/pigbrain.lua:70-79 function IsFoodOnShelfValid: local function IsFoodOnShelfValid(item, inst)
brains/pigbrain.lua:82-83 if in FindFoodAction: if inst.sg:HasStateTag("busy") then
brains/pigbrain.lua:87 function FindFoodAction: local target = inst.components.inventory:FindItem(function(item) return inst.components.eater:CanEat(item) end)
brains/pigbrain.lua:88-89 if in FindFoodAction: if target ~= nil then
brains/pigbrain.lua:93-94 if in FindFoodAction: if inst.components.minigame_spectator ~= nil then
brains/pigbrain.lua:98-99 if in FindFoodAction: if time_since_eat ~= nil and time_since_eat <= TUNING.PIG_MIN_POOP_PERIOD * 2 then
brains/pigbrain.lua:108-109 if in FindFoodAction: if target ~= nil then
brains/pigbrain.lua:116-117 if in FindFoodAction: if target ~= nil then
brains/pigbrain.lua:133-139 function GoHomeAction: local function GoHomeAction(inst)
brains/pigbrain.lua:151-154 function GetNearestLightPos: local function GetNearestLightPos(inst)
brains/pigbrain.lua:156-159 function GetNearestLightRadius: local function GetNearestLightRadius(inst)
brains/pigbrain.lua:161-163 function RescueLeaderAction: local function RescueLeaderAction(inst)
brains/pigbrain.lua:171-179 function GivePlayerPigTokenAction: local function GivePlayerPigTokenAction(inst)
brains/pigbrain.lua:181-183 function GetFaceTargetFn: local function GetFaceTargetFn(inst)
brains/pigbrain.lua:185-187 function KeepFaceTargetFn: local function KeepFaceTargetFn(inst, target)
brains/pigbrain.lua:194-196 function KeepFaceTargetNearestPlayerFn: local function KeepFaceTargetNearestPlayerFn(inst, target)
brains/pigbrain.lua:198-203 function SafeLightDist: local function SafeLightDist(inst, target)
brains/pigbrain.lua:217-219 function WatchingMinigame_MinDist: local function WatchingMinigame_MinDist(inst)
brains/pigbrain.lua:220-222 function WatchingMinigame_TargetDist: local function WatchingMinigame_TargetDist(inst)
brains/pigbrain.lua:223-225 function WatchingMinigame_MaxDist: local function WatchingMinigame_MaxDist(inst)
brains/pigbrain.lua:227-236 function WatchingCheaters: local function WatchingCheaters(inst)
brains/pigbrain.lua:238-245 function CurrentContestTarget: local function CurrentContestTarget(inst)
brains/pigbrain.lua:247-251 function MarkPost: local function MarkPost(inst)
brains/pigbrain.lua:253-260 function CollctPrize: local function CollctPrize(inst)
brains/pigbrain.lua:262-265 function IsWatchingMinigameIntro: local function IsWatchingMinigameIntro(inst)
brains/pigbrain.lua:267-269 function GetRunAwayTarget: local function GetRunAwayTarget(inst)
brains/pigbrain.lua:290 function function@290: WhileNode( function() return self.inst.components.timer and self.inst.components.timer:TimerExists("contest_panic") end, "Panic Contest",
brains/pigbrain.lua:299 function function@299: IfNode(function() return WatchingMinigame(self.inst).components.minigame.gametype == "pigking_wrestling" end, "Is Pig King Wrestling",
brains/pigbrain.lua:303 function function@303: WhileNode(function() return IsWatchingMinigameIntro(self.inst) end, "Is Intro",
brains/pigbrain.lua:358 function function@358: local night = WhileNode( function() return not TheWorld.state.isday end, "IsNight",
brains/pigbrain.lua:364 function PigBrain:OnStart: RunAway(self.inst, "player", START_RUN_DIST, STOP_RUN_DIST, function(target) return ShouldRunAway(self.inst, target) end ),
brains/pigbrain.lua:366 function PigBrain:OnStart: WhileNode( function() return not TheWorld.state.iscaveday or not self.inst:IsInLight() end, "Cave nightness",
brains/pigbrain.lua:368 function PigBrain:OnStart: WhileNode(function() return TheWorld.state.isnight and self.inst:IsLightGreaterThan(COMFORT_LIGHT_LEVEL) end, "IsInLight", -- wants slightly brighter light for this
brains/werepigbrain.lua:12-15 function IsFoodValid: local function IsFoodValid(item, inst)
brains/werepigbrain.lua:17-22 function FindFoodAction: local function FindFoodAction(inst)
brains/werepigbrain.lua:24-30 function TargetIsAggressive: local function TargetIsAggressive(inst)
brains/werepigbrain.lua:36-52 function WerePigBrain:OnStart: function WerePigBrain:OnStart()
brains/werepigbrain.lua:54-56 function WerePigBrain:OnInitializationComplete: function WerePigBrain:OnInitializationComplete()
stategraphs/SGpig.lua:31-35 function function@31: EventHandler("transformnormal", function(inst)
stategraphs/SGpig.lua:36-40 function function@36: EventHandler("doaction", function(inst, data)
stategraphs/SGpig.lua:72-74 if in funnyidle.onenter: if leader ~= nil and inst.components.follower:GetLoyaltyPercent() < 0.05 and not is_roll_called then
stategraphs/SGpig.lua:75-76 elseif in funnyidle.onenter: elseif inst:HasTag("guard") then
stategraphs/SGpig.lua:77-78 elseif in funnyidle.onenter: elseif TheWorld.state.isnight then
stategraphs/SGpig.lua:79-80 elseif in funnyidle.onenter: elseif inst.components.combat:HasTarget() then
stategraphs/SGpig.lua:81-82 elseif in funnyidle.onenter: elseif leader ~= nil and (inst.components.follower:GetLoyaltyPercent() > 0.3 or is_roll_called) then
stategraphs/SGpig.lua:98-107 function death.onenter: onenter = function(inst)
stategraphs/SGpig.lua:111-117 function function@111: EventHandler("animover", function(inst)
stategraphs/SGpig.lua:125-131 function abandon.onenter: onenter = function(inst, leader)
stategraphs/SGpig.lua:143-154 function transformNormal.onenter: onenter = function(inst)
stategraphs/SGpig.lua:158-161 function function@158: EventHandler("animover", function(inst)
stategraphs/SGpig.lua:164-171 function transformNormal.onexit: onexit = function(inst)
stategraphs/SGpig.lua:178-184 function attack.onenter: onenter = function(inst)
stategraphs/SGpig.lua:188-192 function function@188: TimeEvent(13 * FRAMES, function(inst)
stategraphs/SGpig.lua:227-230 function eat.onenter: onenter = function(inst)
stategraphs/SGpig.lua:234-236 function function@234: TimeEvent(10 * FRAMES, function(inst)
stategraphs/SGpig.lua:237 function function@237: TimeEvent(2*FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/pig/eat") end),
stategraphs/SGpig.lua:238 function function@238: TimeEvent(11*FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/beefalo/chew") end),
stategraphs/SGpig.lua:239 function function@239: TimeEvent(21*FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/beefalo/chew") end),
stategraphs/SGpig.lua:252-257 function hit.onenter: onenter = function(inst)
stategraphs/SGpig.lua:340 function function@340: TimeEvent(35 * FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/pig/sleep") end),
stategraphs/SGwerepig.lua:23-27 function function@23: EventHandler("transformwere", function(inst)
stategraphs/SGwerepig.lua:28-32 function function@28: EventHandler("giveuptarget", function(inst, data)
stategraphs/SGwerepig.lua:33-41 function function@33: EventHandler("newcombattarget", function(inst, data)
stategraphs/SGwerepig.lua:50-56 function death.onenter: onenter = function(inst)
stategraphs/SGwerepig.lua:68-78 function howl.onenter: onenter = function(inst, pushanim)
stategraphs/SGwerepig.lua:82 function function@82: TimeEvent(20 * FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/creatures/werepig/howl") end),
stategraphs/SGwerepig.lua:87-89 function function@87: EventHandler("animover", function(inst)
stategraphs/SGwerepig.lua:97-103 function transformWere.onenter: onenter = function(inst)
stategraphs/SGwerepig.lua:107-113 function function@107: EventHandler("attacked", function(inst, data)
stategraphs/SGwerepig.lua:114-117 function function@114: EventHandler("animover", function(inst)
stategraphs/SGwerepig.lua:120-122 function transformWere.onexit: onexit = function(inst)
stategraphs/SGwerepig.lua:173-176 function run_start.onenter: onenter = function(inst)
stategraphs/SGwerepig.lua:180-182 function function@180: EventHandler("animover", function(inst)
stategraphs/SGwerepig.lua:190-196 function run.onenter: onenter = function(inst)
stategraphs/SGwerepig.lua:204-206 function run.ontimeout: ontimeout = function(inst)
stategraphs/SGwerepig.lua:213-216 function run_stop.onenter: onenter = function(inst)
stategraphs/SGwerepig.lua:220-222 function function@220: EventHandler("animover", function(inst)
stategraphs/SGwerepig.lua:230-233 function walk_start.onenter: onenter = function(inst)
stategraphs/SGwerepig.lua:237-239 function function@237: EventHandler("animover", function(inst)
stategraphs/SGwerepig.lua:247-250 function walk.onenter: onenter = function(inst)
stategraphs/SGwerepig.lua:260-262 function function@260: EventHandler("animover", function(inst)
stategraphs/SGwerepig.lua:270-273 function walk_stop.onenter: onenter = function(inst)
stategraphs/SGwerepig.lua:277-279 function function@277: EventHandler("animover", function(inst)
stategraphs/SGwerepig.lua:311-315 function hit.onenter: onenter = function(inst)
stategraphs/SGwerepig.lua:319-321 function function@319: EventHandler("animover", function(inst)
stategraphs/SGwerepig.lua:330 function function@330: TimeEvent(35 * FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/creatures/werepig/sleep") end),
stategraphs/commonstates.lua:7-14 function ClearStatusAilments: local function ClearStatusAilments(inst)
stategraphs/commonstates.lua:17-22 function onstep: local function onstep(inst)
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
stategraphs/commonstates.lua:315 function function@315: return EventHandler("attacked", function(inst, data) onattacked(inst, data, hitreact_cooldown, max_hitreacts, skip_cooldown_fn) end)
stategraphs/commonstates.lua:325-334 function try_electrocute_onevent: local function try_electrocute_onevent(inst, data, state, statedata, ongotostatefn)
stategraphs/commonstates.lua:336-340 function onelectrocute: local function onelectrocute(inst, data)
stategraphs/commonstates.lua:349-357 function onattack: local function onattack(inst)
stategraphs/commonstates.lua:365-367 function should_use_corpse_state_on_load: local function should_use_corpse_state_on_load(inst, cause)
stategraphs/commonstates.lua:370-379 function ondeath: local function ondeath(inst, data)
stategraphs/commonstates.lua:395-396 if in function@387: if is_moving and not should_move then
stategraphs/commonstates.lua:398-399 if in function@387: if can_run and (should_run or not can_walk) then
stategraphs/commonstates.lua:424-428 if in idle.onenter: if pushanim then
stategraphs/commonstates.lua:461-469 function onenter: onenter = function(inst, params)
stategraphs/commonstates.lua:475-479 function function@475: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:502-503 if in onenter: if fns ~= nil and fns.onenter ~= nil then
stategraphs/commonstates.lua:553-557 function idleonanimover: local function idleonanimover(inst)
stategraphs/commonstates.lua:567-571 function runonanimover: local function runonanimover(inst)
stategraphs/commonstates.lua:573-575 function runontimeout: local function runontimeout(inst)
stategraphs/commonstates.lua:582-592 function run_start.onenter: onenter = function(inst)
stategraphs/commonstates.lua:610-621 function run.onenter: onenter = function(inst)
stategraphs/commonstates.lua:636-646 function run_stop.onenter: onenter = function(inst)
stategraphs/commonstates.lua:673-675 function walkontimeout: local function walkontimeout(inst)
stategraphs/commonstates.lua:683-684 if in walk_start.onenter: if fns ~= nil and fns.startonenter ~= nil then -- this has to run before WalkForward so that startonenter has a chance to update the walk speed
stategraphs/commonstates.lua:686-687 if in walk_start.onenter: if delaystart then
stategraphs/commonstates.lua:711-712 if in walk.onenter: if fns ~= nil and fns.walkonenter ~= nil then
stategraphs/commonstates.lua:736-746 function walk_stop.onenter: onenter = function(inst)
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
stategraphs/commonstates.lua:2466-2470 function IpecacPoop: local function IpecacPoop(inst)
stategraphs/commonstates.lua:2483-2487 function ipecacpoop.onenter: onenter = function(inst)
stategraphs/commonstates.lua:2501-2507 function DoCorpseErode: local function DoCorpseErode(inst)
stategraphs/commonstates.lua:2509-2527 function TryReplaceWithCorpsePrefab: local function TryReplaceWithCorpsePrefab(inst)
stategraphs/commonstates.lua:2533-2549 function corpse.onenter: onenter = function(inst, loading)
stategraphs/commonstates.lua:2570-2579 function corpse_idle.onenter: onenter = function(inst, start_anim)
stategraphs/commonstates.lua:2586-2596 function corpse_hit.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:2601 function function@2601: FrameEvent(6, function(inst) inst.sg:RemoveStateTag("hit") end),
stategraphs/commonstates.lua:2606-2610 function function@2606: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:2860-2865 function oncorpsedeathanimover: local function oncorpsedeathanimover(inst)
stategraphs/commonstates.lua:2878-2882 function oncorpsechomped: local function oncorpsechomped(inst, data)
stategraphs/commonstates.lua:2905-2908 function parasite_revive.onenter: onenter = function(inst)
stategraphs/commonstates.lua:2912 function function@2912: EventHandler("animover", function(inst) inst.sg:GoToState("idle") end ),
worldtiledefs.lua:66-68 function GetTileInfo: function GetTileInfo(tile)
worldtiledefs.lua:89-202 function PlayFootstep: function PlayFootstep(inst, volume, ispredicted)
```
