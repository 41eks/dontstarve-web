# pigman 录制及移植核对

源入口为 prefabs/pigman.lua 的 normal（922–950）和 common(false)。普通和变身都在同一实体，分别使用 SGpig / pigbrain 和 SGwerepig / werepigbrain。没有 SetParent 子实体或 prefab 皮肤。普通 build 从两个选项随机选，变身使用 werepig_build。pigguard 的独有路径不适用，moonpig 见文末各节。

## 重跑与查询

在仓库根目录设置 DST_LUA_ROOT。以下循环从 [快照](../profile/snapshots/pigman.json) 逐一生成 342 个声明函数的 scaffold。签名、参数、方法标志、引用和函数调用顺序都可由快照查询。ordered 的 key 为同一场景的全局顺序，value 含 tick。functionCall 记录 function、caller、args、returns。visit、transition、timeline 和 actionResult 分别表示节点访问、切换、时间线和动作实际结果。未执行清单按函数和分支列出，包含各 behaviour 与 commonstates。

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

运行时入口在 packages/prefab/src/pigman.ts，图在 packages/stategraphs/src/SGpig.ts 和 SGwerepig.ts（moonpig 为 SGmoonpig.ts），两个脑在 packages/brains/src/pigbrain.ts 和 werepigbrain.ts。normal 和 common 接收创建场景所需的世界、位置、资源声明接口。SetNormalPig、OnEat 等通过构造闭包获取世界，实例类型收窄为 PigmanInstance。OnSave 和 OnLoad 使用生成签名。行为树的 self 是脑实例。CustomOnHaunt 的外层适配器用 false 表达 Lua 的空返回值。

十个回放读取快照的步骤，按绝对 tick 驱动 TS，避免反复累加小数秒使 tick 12 推迟到 13。测试核对状态、播放、队列、循环、拾取结果、Wander 结果和 GetTraderFn、FindFoodAction、HasValidHome、get_loco_anim 的调用及参数。共 122 条 Lua functionCall，未对所有调用做 TS 跟踪。事件直接引用的函数有时只记在 eventHandler 或 timeline。未验证夜间找光、复杂跟随、砍树选目标、救援、角色语音、小游戏、尸体、寄生、溺水、跳船、完整音效和社交逻辑。事件覆盖以快照为准。

## 构造未执行清单

`--unexecuted` 的 prefab 部分只统计构造阶段，回放另记在快照的 functionCall 中。括注的回放名省去前缀 `replay-`。

- 已移植 `prefabs/pigman.lua:47-50 function GetPigToken: local function GetPigToken(inst)`
- 未移植，缺 talker 剧本和咕哝音效 `prefabs/pigman.lua:52-54 function ontalk: local function ontalk(inst, script)`
- 已移植 `prefabs/pigman.lua:56-60 function CalcSanityAura: local function CalcSanityAura(inst, observer)`
- 部分移植，缺 follower.GetLoyaltyPercent `prefabs/pigman.lua:62-78 function ShouldAcceptItem: local function ShouldAcceptItem(inst, item)`
- 部分移植，缺 leader.AddFollower 和忠诚时间 `prefabs/pigman.lua:80-127 function OnGetItemFromPlayer: local function OnGetItemFromPlayer(inst, giver, item)`
- 已移植 `prefabs/pigman.lua:129-134 function OnRefuseItem: local function OnRefuseItem(inst, item)`
- 已移植 `prefabs/pigman.lua:136-147 function OnEat: local function OnEat(inst, food)`
- 未移植，缺 deciduous_root.owner `prefabs/pigman.lua:152-168 function OnAttackedByDecidRoot: local function OnAttackedByDecidRoot(inst, attacker)`
- 不适用，守卫专属 `prefabs/pigman.lua:170-172 function IsPig: local function IsPig(dude)`
- 已移植 `prefabs/pigman.lua:174-176 function IsWerePig: local function IsWerePig(dude)`
- 已移植 `prefabs/pigman.lua:178-180 function IsNonWerePig: local function IsNonWerePig(dude)`
- 不适用，守卫专属 `prefabs/pigman.lua:182-184 function IsGuardPig: local function IsGuardPig(dude)`
- 已移植 `prefabs/pigman.lua:186-188 function IsHost: local function IsHost(dude)`
- 不适用，万圣节弗兰肯猪，不在 Werepig 范围 `prefabs/pigman.lua:190-192 function IsFranken: local function IsFranken(dude, inst)`
- 部分移植，缺树根来源；回放已执行：pigman aggressive,hit,transform-attacked,transform-electrocuted，moonpig attacked,hit `prefabs/pigman.lua:194-220 function OnAttacked: local function OnAttacked(inst, data)`
- 已移植；回放已执行：pigman aggressive,attack-howl,chase,hit,target-howl,transform-attacked,transform-electrocuted，moonpig attack-howl,attacked,chase,hit,target-howl `prefabs/pigman.lua:222-230 function OnNewTarget: local function OnNewTarget(inst, data)`
- 部分移植，缺 minigame_spectator；回放已执行：pigman cycle `prefabs/pigman.lua:236-266 function NormalRetargetFn: local function NormalRetargetFn(inst)`
- 已移植 `prefabs/pigman.lua:268-272 function NormalKeepTargetFn: local function NormalKeepTargetFn(inst, target)`
- 已移植 `prefabs/pigman.lua:275-279 function NormalShouldSleep: local function NormalShouldSleep(inst)`
- 未移植，缺树木协同目标 `prefabs/pigman.lua:283-288 function SuggestTreeTarget: local function SuggestTreeTarget(inst, data)`
- 已移植 `prefabs/pigman.lua:290-295 function OnItemGet: local function OnItemGet(inst, data)`
- 已移植 `prefabs/pigman.lua:297-302 function OnItemLose: local function OnItemLose(inst, data)`
- 部分移植，缺 YOTP 信号 `prefabs/pigman.lua:304-323 function OnInit: local function OnInit(inst)`
- 部分移植，缺 YOTP 信号 `prefabs/pigman.lua:325-336 function ReplacePigToken: local function ReplacePigToken(inst)`
- 不适用，万圣节弗兰肯猪，不在 Werepig 范围 `prefabs/pigman.lua:379-381 function NotFranken: local function NotFranken(guy)`
- 不适用，守卫专属 `prefabs/pigman.lua:383-430 function GuardRetargetFn: local function GuardRetargetFn(inst)`
- 不适用，守卫专属 `prefabs/pigman.lua:432-450 function GuardKeepTargetFn: local function GuardKeepTargetFn(inst, target)`
- 不适用，守卫专属 `prefabs/pigman.lua:452-454 function GuardShouldSleep: local function GuardShouldSleep(inst)`
- 不适用，守卫专属 `prefabs/pigman.lua:456-458 function GuardShouldWake: local function GuardShouldWake(inst)`
- 不适用，守卫专属 `prefabs/pigman.lua:462-494 function SetGuardPig: local function SetGuardPig(inst)`
- 已移植；回放已执行：pigman attack-howl,chase,cycle,eat,electrocute,run,sleep,transform,wander `prefabs/pigman.lua:498-510 function WerepigRetargetFn: local function WerepigRetargetFn(inst)`
- 已移植 `prefabs/pigman.lua:512-516 function WerepigKeepTargetFn: local function WerepigKeepTargetFn(inst, target)`
- 已移植（moonpig）；回放已执行：moonpig aggro-dist,attack-howl,attacked,charge-howl,chase,electrocute,lost,petrify,run,sleep `prefabs/pigman.lua:518-521 function IsNearMoonBase: local function IsNearMoonBase(inst, dist)`
- 已移植（moonpig）；回放已执行：moonpig aggro-dist,attack-howl,attacked,charge-howl,chase,electrocute,lost,petrify,run,sleep `prefabs/pigman.lua:524-538 function MoonpigRetargetFn: local function MoonpigRetargetFn(inst)`
- 已移植（moonpig） `prefabs/pigman.lua:540-544 function MoonpigKeepTargetFn: local function MoonpigKeepTargetFn(inst, target)`
- 已移植 `prefabs/pigman.lua:546-548 function WerepigSleepTest: local function WerepigSleepTest(inst)`
- 已移植 `prefabs/pigman.lua:550-552 function WerepigWakeTest: local function WerepigWakeTest(inst)`
- 不适用，万圣节弗兰肯猪，不在 Werepig 范围 `prefabs/pigman.lua:592-595 function FrankenRetargetFn: local function FrankenRetargetFn(inst)`
- 不适用，万圣节弗兰肯猪，不在 Werepig 范围 `prefabs/pigman.lua:597-599 function FrankenKeepTargetFn: local function FrankenKeepTargetFn(inst, target)`
- 不适用，万圣节弗兰肯猪，不在 Werepig 范围 `prefabs/pigman.lua:601-605 function FrankenOnSetHome: local function FrankenOnSetHome(inst, home)--, oldhome)`
- 不适用，万圣节弗兰肯猪，不在 Werepig 范围 `prefabs/pigman.lua:607-688 function MakeFrankenPig: local function MakeFrankenPig(inst)`
- 已移植 `prefabs/pigman.lua:690-696 function GetStatus: local function GetStatus(inst)`
- 已移植（moonpig） `prefabs/pigman.lua:698-700 function displaynamefn: local function displaynamefn(inst)`
- 不在 Werepig 范围，OnPreLoad 恢复 build 和标记的部分由现有读档承担 `prefabs/pigman.lua:709-722 function OnPreLoad: local function OnPreLoad(inst, data)--, ents)`
- 不在 Werepig 范围，OnPreLoad 恢复 build 和标记的部分由现有读档承担 `prefabs/pigman.lua:730-734 function OnLoadPostPass: local function OnLoadPostPass(inst)--, ents, data)`
- 已移植 `prefabs/pigman.lua:736-743 function CustomOnHaunt: local function CustomOnHaunt(inst)`
- 已移植（moonpig） `prefabs/pigman.lua:779-789 if in common: if moonbeast then`
- 不适用，万圣节弗兰肯猪，不在 Werepig 范围 `prefabs/pigman.lua:916-920 function normal_OnEntityReplicated: local function normal_OnEntityReplicated(inst)`
- 不适用，守卫专属 `prefabs/pigman.lua:952-968 function guard: local function guard()`
- 已移植（moonpig）；回放已执行：moonpig petrify,petrify-busy `prefabs/pigman.lua:986-999 function OnMoonPetrify: local function OnMoonPetrify(inst)`
- 已移植（moonpig）；回放已执行：moonpig moontransformed `prefabs/pigman.lua:1001-1005 function OnMoonTransformed: local function OnMoonTransformed(inst, data)`
- 已移植（moonpig） `prefabs/pigman.lua:1007-1045 function moon: local function moon()`

## moonpig

入口为 `prefabs/pigman.lua` 的 `moon`（1007–1045），即 `common(true)` 加 `SGmoonpig` 和 `brains/moonbeastbrain`。没有 werebeast、trader、talker、OnSave 和皮肤，也没有 SetParent 子实体。场景表见 [README](README.md#werepig-and-moonpig)。

构造阶段未执行的本体分支，除下列条目外都属于 `normal` 和 `guard`：

- `prefabs/pigman.lua:518-521 function IsNearMoonBase: local function IsNearMoonBase(inst, dist)`
- `prefabs/pigman.lua:524-538 function MoonpigRetargetFn: local function MoonpigRetargetFn(inst)`
- `prefabs/pigman.lua:540-544 function MoonpigKeepTargetFn: local function MoonpigKeepTargetFn(inst, target)`
- `prefabs/pigman.lua:698-700 function displaynamefn: local function displaynamefn(inst)`
- `prefabs/pigman.lua:772-773 if in common: if IsSpecialEventActive(SPECIAL_EVENTS.YOTB) then`
- `prefabs/pigman.lua:790-799 else in common: else`
- `prefabs/pigman.lua:816-822 if in common: if not moonbeast then`
- `prefabs/pigman.lua:851-856 if in common: if not moonbeast then`
- `prefabs/pigman.lua:876-881 if in common: if not moonbeast then`
- `prefabs/pigman.lua:903-907 if in common: if not moonbeast then`
- `prefabs/pigman.lua:986-999 function OnMoonPetrify: local function OnMoonPetrify(inst)`
- `prefabs/pigman.lua:1001-1005 function OnMoonTransformed: local function OnMoonTransformed(inst, data)`

`MoonpigKeepTargetFn`、`WerepigKeepTargetFn`、`WerepigSleepTest`、`WerepigWakeTest` 和 `displaynamefn` 只登记、未被回放调用：回放不更新 combat 与 sleeper 组件，`displaynamefn` 只由客户端读取。它们按源码移植。

TS 实现为 `pigman.ts` 的 `common(…, true)` 和 `moon`、`SGmoonpig.ts`、`moonbeastbrain.ts`（与 moonhound 共用），由 `moonbeastspawner.ts` 生成或由疯猪变成。`packages/prefab/tests/werepig.test.ts` 用真实 prefab、状态图、大脑和组件重放两个快照的全部 `replay-*`，对照状态、clip、声音、攻击、行为节点和逐函数的实参与返回值。与录制的差别：

- 状态超时和帧点在 TS 落在当帧，Lua 的浮点累加可能晚一 tick，故 tick 允许差 2，顺序必须一致。`replay-run` 末尾的 `run` 超时与 `Stop`、`replay-attack-interrupted` 的第 10 帧音效与死亡因此落在同一 tick，测试单独断言。
- 录制的替身只记录而不执行 `sleeper:GoToSleep`、`health:Kill`、`knownlocations:RememberLocation` 和 combat 的保持目标检查，测试同样替换。
- `SetNormalPig` 多一个世界参数，`IsNearMoonBase` 的距离用世界单位。

未移植：`prefabs/gargoyles.lua`（`OnMoonPetrify` 988–990、993–997 及石像复活）；`OnHop`、`OnSink`、`OnFallInVoid`、`OnIpecacPoop` 及对应状态（`SGwerepig.lua:21-24,336-339`、`SGmoonpig.lua:13,340`），缺共用跳跃状态、`drownable` 和 `ipecacsyrup`；`SGwerepig.lua:6` 的 `PICKUP`，该图没有 `pickup` 状态。

## 回放缺口：狼人猪和月猪的状态图与大脑

```text
stategraphs/SGmoonpig.lua:63-67 function death.onexit: onexit = function(inst)
stategraphs/SGmoonpig.lua:96-100 if in idle.onenter: if pushanim then
stategraphs/SGmoonpig.lua:126-127 else in attack.onenter: else
stategraphs/SGmoonpig.lua:299-300 elseif in reanimate.onenter: elseif data.time ~= nil then
stategraphs/SGwerepig.lua:71-75 if in howl.onenter: if pushanim then
stategraphs/SGwerepig.lua:132-136 if in idle.onenter: if pushanim then
stategraphs/SGwerepig.lua:162-163 else in attack.onenter: else
```

- `SGmoonpig.lua:63-67`：离开 `death` 时恢复被 `reanimate` 暂停的动画，没有场景离开 `death`。
- `pushanim` 三处：两个图内没有调用者传入。`attack` 的 `else`（目标在同一点）需要与目标重合。
- `SGmoonpig.lua:299-300`：`gargoyles.lua` 的 `reanimate_time` 均被注释，只传 `frame`。
- `SGwerepig.lua` 自身的 `eat` 状态被后面的 `AddSimpleActionState("eat")` 同名覆盖，实际执行的是后者，结束后只回 idle。因此前者的回调不出现在声明里。
- OnHop、OnSink、OnFallInVoid、OnIpecacPoop 和尸体状态依赖跳船、drownable、虚空、催吐糖浆和 corpsepersistmanager，未回放。

## pigman 的 SG、brain、behaviours 及共用函数回放缺口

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
behaviours/chaseandattack.lua:56-59 if in ChaseAndAttack:Visit: if combat.target == nil or not combat.target.entity:IsValid() then
behaviours/chaseandattack.lua:60-63 elseif in ChaseAndAttack:Visit: elseif combat.target.components.health ~= nil and combat.target.components.health:IsDead() then
behaviours/chaseandattack.lua:74-80 if in ChaseAndAttack:Visit: if self.distance_from_ocean_target ~= nil and dsq > combat:CalcAttackRangeSq() and not combat.target:IsOnValidGround() then
behaviours/chaseandattack.lua:98-100 elseif in ChaseAndAttack:Visit: elseif self.startruntime == nil then
behaviours/chaseandattack.lua:104-108 if in ChaseAndAttack:Visit: if self.max_attacks ~= nil and self.numattacks >= self.max_attacks then
behaviours/chaseandattack.lua:109-114 elseif in ChaseAndAttack:Visit: elseif (self.give_up_dist ~= nil and dsq >= self.give_up_dist * self.give_up_dist)
behaviours/chattynode.lua:5-11 if in ChattyNode._ctor: if type(chatlines) == "table" and chatlines.chatterparams then
behaviours/chattynode.lua:22-24 if in ChattyNode._ctor: if data then
behaviours/chattynode.lua:34-95 if in ChattyNode:Visit: if self.status == RUNNING then
behaviours/doaction.lua:11-13 function DoAction:OnFail: function DoAction:OnFail()
behaviours/doaction.lua:28-29 if in DoAction:Visit: if action == self.action and self.pendingstatus == nil then
behaviours/doaction.lua:46-47 if in DoAction:Visit: if self.timeout and (GetTime() - self.time > self.timeout) then
behaviours/faceentity.lua:12-14 function FaceEntity:HasLocomotor: function FaceEntity:HasLocomotor()
behaviours/faceentity.lua:20-27 if in FaceEntity:Visit: if self.target ~= nil then
behaviours/faceentity.lua:33-54 if in FaceEntity:Visit: if self.status == RUNNING then
behaviours/findlight.lua:14-16 function FindLight:DBString: function FindLight:DBString()
behaviours/findlight.lua:18-44 function FindLight:Visit: function FindLight:Visit()
behaviours/findlight.lua:47-50 function FindLight:PickTarget: function FindLight:PickTarget()
behaviours/follow.lua:27-29 if in Follow._ctor: if type(canrun) == "function" then
behaviours/follow.lua:45-55 function Follow:EvaluateDistances: function Follow:EvaluateDistances() -- this is run once per follow target
behaviours/follow.lua:57-63 function Follow:DBString: function Follow:DBString()
behaviours/follow.lua:65-73 function _distsq: local function _distsq(inst, targ)
behaviours/follow.lua:75-80 function Follow:AreDifferentPlatforms: function Follow:AreDifferentPlatforms(inst, target)
behaviours/follow.lua:91-111 if in Follow:Visit: if self.currenttarget ~= nil then
behaviours/follow.lua:114-115 if in Follow:Visit: if wasrunning then
behaviours/follow.lua:120-177 if in Follow:Visit: if self.status == RUNNING then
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
behaviours/runaway.lua:122-123 if in RunAway:Visit: if self.hunter and not (self.hunter:IsValid() and self.inst:IsNear(self.hunter, self.see_dist)) then
behaviours/runaway.lua:125-140 elseif in RunAway:Visit: elseif self.hunterseeequipped then
behaviours/runaway.lua:145-146 if in RunAway:Visit: if self.hunter ~= nil and self.shouldrunfn ~= nil and not self.shouldrunfn(self.hunter, self.inst) then
behaviours/runaway.lua:152-183 if in RunAway:Visit: if self.status == RUNNING then
behaviours/wander.lua:36-37 if in Wander._ctor: if self.times.minwaittime <= 0 and self.times.randwaittime <= 0 then
behaviours/wander.lua:54-59 if in Wander:Visit: if GetTime() > self.waittime then
behaviours/wander.lua:64-65 if in Wander:Visit: if not self.inst.components.locomotor:WantsToMoveForward() then
behaviours/wander.lua:72-74 function tostring_float: local function tostring_float(f)
behaviours/wander.lua:76-84 function Wander:DBString: function Wander:DBString()
behaviours/wander.lua:120-188 else in Wander:PickNewDirection: else
behaviours/wander.lua:196-200 function Wander:HoldPosition: function Wander:HoldPosition()
brains/braincommon.lua:128-130 function onepicscarefn: local function onepicscarefn(inst, data)
brains/braincommon.lua:144-151 function PanicWhenScared: ActionNode(function()
brains/braincommon.lua:159-163 if in PanicWhenScared: if (GetTime() < scareendtime) ~= scared then
brains/braincommon.lua:172-177 function PanicWhenScared: panicscarednode.OnStop = function()
brains/pigbrain.lua:41-43 function ShouldRunAway: local function ShouldRunAway(inst, target)
brains/pigbrain.lua:48-51 loop in GetTraderFn: for _, player in ipairs(players) do
brains/pigbrain.lua:55-57 function KeepTraderFn: local function KeepTraderFn(inst, target)
brains/pigbrain.lua:60-67 function IsFoodValid: local function IsFoodValid(item, inst)
brains/pigbrain.lua:70-79 function IsFoodOnShelfValid: local function IsFoodOnShelfValid(item, inst)
brains/pigbrain.lua:82-83 if in FindFoodAction: if inst.sg:HasStateTag("busy") then
brains/pigbrain.lua:87-87 function FindFoodAction: local target = inst.components.inventory:FindItem(function(item) return inst.components.eater:CanEat(item) end)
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
brains/pigbrain.lua:298-298 function function@298: WhileNode( function() return self.inst.components.timer and self.inst.components.timer:TimerExists("contest_panic") end, "Panic Contest",
brains/pigbrain.lua:307-307 function function@307: IfNode(function() return WatchingMinigame(self.inst).components.minigame.gametype == "pigking_wrestling" end, "Is Pig King Wrestling",
brains/pigbrain.lua:311-311 function function@311: WhileNode(function() return IsWatchingMinigameIntro(self.inst) end, "Is Intro",
brains/pigbrain.lua:366-366 function function@366: local night = WhileNode( function() return not TheWorld.state.isday end, "IsNight",
brains/pigbrain.lua:372-372 function PigBrain:OnStart: RunAway(self.inst, RUN_AWAY_FROM_PLAYER_PARAMS, START_RUN_DIST, STOP_RUN_DIST, function(target) return ShouldRunAway(self.inst, target) end ),
brains/pigbrain.lua:374-374 function PigBrain:OnStart: WhileNode( function() return not TheWorld.state.iscaveday or not self.inst:IsInLight() end, "Cave nightness",
brains/pigbrain.lua:376-376 function PigBrain:OnStart: WhileNode(function() return TheWorld.state.isnight and self.inst:IsLightGreaterThan(COMFORT_LIGHT_LEVEL) end, "IsInLight", -- wants slightly brighter light for this
stategraphs/SGpig.lua:30-38 function function@30: EventHandler("doattack", function(inst)
stategraphs/SGpig.lua:47-51 if in function@39: if is_moving and not should_move then
stategraphs/SGpig.lua:65-69 function function@65: EventHandler("doaction", function(inst, data)
stategraphs/SGpig.lua:89-93 function DoFrankenIdleSound: local function DoFrankenIdleSound(inst)
stategraphs/SGpig.lua:107-111 if in idle.onenter: if pushanim then
stategraphs/SGpig.lua:116-117 if in idle.onenter: if inst.franken then
stategraphs/SGpig.lua:147-149 if in funnyidle.onenter: if leader ~= nil and inst.components.follower:GetLoyaltyPercent() < 0.05 and not is_roll_called then
stategraphs/SGpig.lua:150-151 elseif in funnyidle.onenter: elseif inst:HasTag("guard") then
stategraphs/SGpig.lua:152-153 elseif in funnyidle.onenter: elseif TheWorld.state.isnight then
stategraphs/SGpig.lua:154-155 elseif in funnyidle.onenter: elseif inst.components.combat:HasTarget() then
stategraphs/SGpig.lua:156-157 elseif in funnyidle.onenter: elseif leader ~= nil and (inst.components.follower:GetLoyaltyPercent() > 0.3 or is_roll_called) then
stategraphs/SGpig.lua:173-182 function death.onenter: onenter = function(inst)
stategraphs/SGpig.lua:186-192 function function@186: EventHandler("animover", function(inst)
stategraphs/SGpig.lua:200-206 function abandon.onenter: onenter = function(inst, leader)
stategraphs/SGpig.lua:253-259 function attack.onenter: onenter = function(inst)
stategraphs/SGpig.lua:263-267 function function@263: TimeEvent(13 * FRAMES, function(inst)
stategraphs/SGpig.lua:302-305 function eat.onenter: onenter = function(inst)
stategraphs/SGpig.lua:309-311 function function@309: TimeEvent(10 * FRAMES, function(inst)
stategraphs/SGpig.lua:312-312 function function@312: TimeEvent(2*FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/pig/eat") end),
stategraphs/SGpig.lua:313-313 function function@313: TimeEvent(11*FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/beefalo/chew") end),
stategraphs/SGpig.lua:314-314 function function@314: TimeEvent(21*FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/beefalo/chew") end),
stategraphs/SGpig.lua:327-340 function hit.onenter: onenter = function(inst)
stategraphs/SGpig.lua:406-409 function hn_walk_start.onenter: onenter = function(inst)
stategraphs/SGpig.lua:418-422 function function@418: EventHandler("animover", function(inst)
stategraphs/SGpig.lua:430-440 function hn_walk.onenter: onenter = function(inst, t0)
stategraphs/SGpig.lua:449-451 function hn_walk.ontimeout: ontimeout = function(inst)
stategraphs/SGpig.lua:458-461 function hn_walk_stop.onenter: onenter = function(inst)
stategraphs/SGpig.lua:470-474 function function@470: EventHandler("animover", function(inst)
stategraphs/SGpig.lua:482-489 function hn_run_start.onenter: onenter = function(inst)
stategraphs/SGpig.lua:494-496 function function@494: FrameEvent(11, function(inst)
stategraphs/SGpig.lua:501-505 function function@501: EventHandler("animover", function(inst)
stategraphs/SGpig.lua:513-525 function hn_run.onenter: onenter = function(inst, sounddelay)
stategraphs/SGpig.lua:533-535 function hn_run.ontimeout: ontimeout = function(inst)
stategraphs/SGpig.lua:542-565 function hn_attack.onenter: onenter = function(inst)
stategraphs/SGpig.lua:569-572 function function@569: FrameEvent(0, function(inst)
stategraphs/SGpig.lua:573-573 function function@573: FrameEvent(10 - 4, function(inst) inst.SoundEmitter:PlaySound("dontstarve_DLC001/creatures/bearger/swhoosh", nil, 0.7) end),
stategraphs/SGpig.lua:574-577 function function@574: FrameEvent(15 - 4, function(inst)
stategraphs/SGpig.lua:578-581 function function@578: FrameEvent(16 - 4, function(inst)
stategraphs/SGpig.lua:582-582 function function@582: FrameEvent(17 - 4, function(inst) inst.Physics:SetMotorVelOverride(4 * inst.sg.statemem.speedmult, 0, 0) end),
stategraphs/SGpig.lua:583-583 function function@583: FrameEvent(18 - 4, function(inst) inst.Physics:SetMotorVelOverride(2 * inst.sg.statemem.speedmult, 0, 0) end),
stategraphs/SGpig.lua:584-584 function function@584: FrameEvent(19 - 4, function(inst) inst.Physics:SetMotorVelOverride(1 * inst.sg.statemem.speedmult, 0, 0) end),
stategraphs/SGpig.lua:585-585 function function@585: FrameEvent(20 - 4, function(inst) inst.Physics:SetMotorVelOverride(0.5 * inst.sg.statemem.speedmult, 0, 0) end),
stategraphs/SGpig.lua:586-590 function function@586: FrameEvent(21 - 4, function(inst)
stategraphs/SGpig.lua:591-593 function function@591: FrameEvent(15 - 4 + 7 + 4, function(inst)
stategraphs/SGpig.lua:598-602 function function@598: EventHandler("animqueueover", function(inst)
stategraphs/SGpig.lua:605-610 function hn_attack.onexit: onexit = function(inst)
stategraphs/SGpig.lua:636-636 function function@636: TimeEvent(35 * FRAMES, function(inst) inst.SoundEmitter:PlaySound("dontstarve/pig/sleep") end),
stategraphs/SGpig.lua:656-656 function function@656: FrameEvent(3, function(inst) inst.SoundEmitter:PlaySound("dontstarve/pig/scream") end),
stategraphs/SGwerepig.lua:71-75 if in howl.onenter: if pushanim then
stategraphs/SGwerepig.lua:132-136 if in idle.onenter: if pushanim then
stategraphs/SGwerepig.lua:162-163 else in attack.onenter: else
stategraphs/commonstates.lua:8-9 if in ClearStatusAilments: if inst.components.freezable and inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:11-12 if in ClearStatusAilments: if inst.components.pinnable and inst.components.pinnable:IsStuck() then
stategraphs/commonstates.lua:17-22 function onstep: local function onstep(inst)
stategraphs/commonstates.lua:34-39 if in onsleep: if fallingreason ~= nil and inst.sg:HasStateTag("jumping") then
stategraphs/commonstates.lua:103-108 if in hit_recovery_delay: if was_projectile then
stategraphs/commonstates.lua:111-136 if in hit_recovery_delay: if (inst._last_hitreact_time ~= nil and inst._last_hitreact_time + delaytime >= GetTime()) then	-- is hit react is on cooldown?
stategraphs/commonstates.lua:139-140 if in hit_recovery_delay: if inst._hitreact_count ~= nil and not on_cooldown then
stategraphs/commonstates.lua:151-152 elseif in electrocute_recovery_delay: elseif inst._last_electrocute_delay == nil then
stategraphs/commonstates.lua:166-174 if in update_electrocute_recovery_delay: if inst._electrocute_resist then
stategraphs/commonstates.lua:175-176 elseif in update_electrocute_recovery_delay: elseif inst:HasTag("epic") then
stategraphs/commonstates.lua:197-206 if in attack_can_electrocute: if data.weapon then
stategraphs/commonstates.lua:240-241 if in try_goto_electrocute_state: if inst:HasTag("creaturecorpse") and inst.sg:HasState("corpse_hit") then
stategraphs/commonstates.lua:252-253 elseif in try_goto_electrocute_state: elseif inst.sg:HasState("hit") then
stategraphs/commonstates.lua:254-255 else in try_goto_electrocute_state: else
stategraphs/commonstates.lua:259-271 if in try_goto_electrocute_state: if state ~= "electrocute" then
stategraphs/commonstates.lua:273-274 if in try_goto_electrocute_state: if ongotostatefn then
stategraphs/commonstates.lua:301-302 if in onattacked: if try_electrocute_onattacked(inst, data) then
stategraphs/commonstates.lua:375-376 if in ondeath: if use_corpse_state then
stategraphs/commonstates.lua:462-470 function onenter: onenter = function(inst, params)
stategraphs/commonstates.lua:476-480 function function@476: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:503-504 if in onenter: if fns ~= nil and fns.onenter ~= nil then
stategraphs/commonstates.lua:568-572 function runonanimover: local function runonanimover(inst)
stategraphs/commonstates.lua:574-576 function runontimeout: local function runontimeout(inst)
stategraphs/commonstates.lua:583-593 function run_start.onenter: onenter = function(inst)
stategraphs/commonstates.lua:611-622 function run.onenter: onenter = function(inst)
stategraphs/commonstates.lua:637-647 function run_stop.onenter: onenter = function(inst)
stategraphs/commonstates.lua:674-676 function walkontimeout: local function walkontimeout(inst)
stategraphs/commonstates.lua:684-685 if in walk_start.onenter: if fns ~= nil and fns.startonenter ~= nil then -- this has to run before WalkForward so that startonenter has a chance to update the walk speed
stategraphs/commonstates.lua:687-688 if in walk_start.onenter: if delaystart then
stategraphs/commonstates.lua:712-713 if in walk.onenter: if fns ~= nil and fns.walkonenter ~= nil then
stategraphs/commonstates.lua:737-747 function walk_stop.onenter: onenter = function(inst)
stategraphs/commonstates.lua:770-782 function function@770: function(inst)
stategraphs/commonstates.lua:785-789 function DoHopLandSound: local function DoHopLandSound(inst, land_sound)
stategraphs/commonstates.lua:800-815 function hop_pre.onenter: onenter = function(inst)
stategraphs/commonstates.lua:819-829 function hop_pre.ontimeout: ontimeout = function(inst)
stategraphs/commonstates.lua:834-839 function function@834: function(inst)
stategraphs/commonstates.lua:840-842 function function@840: EventHandler("cancelhop", function(inst)
stategraphs/commonstates.lua:845-858 function hop_pre.onexit: onexit = function(inst)
stategraphs/commonstates.lua:865-878 function hop_loop.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:884-888 function function@884: EventHandler("done_embark_movement", function(inst)
stategraphs/commonstates.lua:889-891 function function@889: EventHandler("cancelhop", function(inst)
stategraphs/commonstates.lua:894-910 function hop_loop.onexit: onexit = function(inst)
stategraphs/commonstates.lua:917-941 function hop_pst.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:947-951 function function@947: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:954-965 function hop_pst.onexit: onexit = function(inst)
stategraphs/commonstates.lua:972-986 function hop_pst_complete.onenter: onenter = function(inst)
stategraphs/commonstates.lua:995-1001 function hop_cancelhop.onenter: onenter = function(inst)
stategraphs/commonstates.lua:1004-1006 function function@1004: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:1213-1214 if in sleep.onenter: if fns ~= nil and fns.onsleep ~= nil then
stategraphs/commonstates.lua:1253-1254 if in wake.onenter: if inst.components.sleeper ~= nil and inst.components.sleeper:IsAsleep() then
stategraphs/commonstates.lua:1256-1257 if in wake.onenter: if fns ~= nil and fns.onwake ~= nil then
stategraphs/commonstates.lua:1294-1295 if in onenterfrozenpst: if inst.components.freezable == nil then
stategraphs/commonstates.lua:1296-1297 elseif in onenterfrozenpst: elseif inst.components.freezable:IsThawing() then
stategraphs/commonstates.lua:1298-1299 elseif in onenterfrozenpst: elseif not inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:1309-1310 if in onexitfrozen: if not inst.sg.statemem.thawing then
stategraphs/commonstates.lua:1328-1329 if in onenterthawpst: if inst.components.freezable == nil or not inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:1528-1529 if in electrocute.onenter: if inst.SoundEmitter and inst.sounds and inst.sounds.hit then
stategraphs/commonstates.lua:1540-1541 if in electrocute.onenter: if fns and fns.loop_onenter then
stategraphs/commonstates.lua:1557-1562 if in electrocute.onexit: if inst.sg.mem.burn_on_electrocute then
stategraphs/commonstates.lua:1564-1565 if in electrocute.onexit: if fns and fns.loop_onexit then
stategraphs/commonstates.lua:1582-1583 if in electrocute_pst.onenter: if fns and fns.pst_onenter then
stategraphs/commonstates.lua:1665-1675 function function@1665: return EventHandler("animover", function(inst)
stategraphs/commonstates.lua:2109-2113 function onsink: local function onsink(inst, data)
stategraphs/commonstates.lua:2119-2130 function DoWashAshore: local function DoWashAshore(inst, skip_splash)
stategraphs/commonstates.lua:2142-2174 function sink.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:2180-2184 function function@2180: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:2186-2192 function function@2186: EventHandler("on_washed_ashore", function(inst)
stategraphs/commonstates.lua:2195-2224 function sink.onexit: onexit = function(inst)
stategraphs/commonstates.lua:2231-2261 function washed_ashore.onenter: onenter = function(inst)
stategraphs/commonstates.lua:2267-2271 function function@2267: EventHandler("animqueueover", function(inst)
stategraphs/commonstates.lua:2274-2280 function washed_ashore.onexit: onexit = function(inst)
stategraphs/commonstates.lua:2289-2293 function onfallinvoid: local function onfallinvoid(inst, data)
stategraphs/commonstates.lua:2299-2315 function DoVoidFall: local function DoVoidFall(inst, skip_vfx)
stategraphs/commonstates.lua:2322-2355 function abyss_fall.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:2361-2365 function function@2361: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:2367-2373 function function@2367: EventHandler("on_void_arrive", function(inst)
stategraphs/commonstates.lua:2376-2405 function abyss_fall.onexit: onexit = function(inst)
stategraphs/commonstates.lua:2412-2439 function abyss_drop.onenter: onenter = function(inst)
stategraphs/commonstates.lua:2445-2449 function function@2445: EventHandler("animqueueover", function(inst)
stategraphs/commonstates.lua:2452-2458 function abyss_drop.onexit: onexit = function(inst)
stategraphs/commonstates.lua:2489-2493 function IpecacPoop: local function IpecacPoop(inst)
stategraphs/commonstates.lua:2506-2510 function ipecacpoop.onenter: onenter = function(inst)
stategraphs/commonstates.lua:2524-2530 function DoCorpseErode: local function DoCorpseErode(inst)
stategraphs/commonstates.lua:2532-2550 function TryReplaceWithCorpsePrefab: local function TryReplaceWithCorpsePrefab(inst)
stategraphs/commonstates.lua:2556-2572 function corpse.onenter: onenter = function(inst, loading)
stategraphs/commonstates.lua:2593-2602 function corpse_idle.onenter: onenter = function(inst, start_anim)
stategraphs/commonstates.lua:2609-2619 function corpse_hit.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:2624-2624 function function@2624: FrameEvent(6, function(inst) inst.sg:RemoveStateTag("hit") end),
stategraphs/commonstates.lua:2629-2633 function function@2629: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:2883-2888 function oncorpsedeathanimover: local function oncorpsedeathanimover(inst)
stategraphs/commonstates.lua:2901-2905 function oncorpsechomped: local function oncorpsechomped(inst, data)
stategraphs/commonstates.lua:2928-2937 function parasite_revive.onenter: onenter = function(inst)
stategraphs/commonstates.lua:2943-2947 function function@2943: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:3131-3138 if in try_knockback_onevent: if inst.sg:HasState("knockbacklanded") and
stategraphs/commonstates.lua:3144-3145 if in try_knockback_onevent: if ongotostatefn then
stategraphs/commonstates.lua:3169-3170 if in function@3166: if not inst:IsValid() or inst.sg.currentstate.name ~= "knockback" then
stategraphs/commonstates.lua:3173-3177 if in function@3166: if inst.components.amphibiouscreature then
stategraphs/commonstates.lua:3183-3188 if in function@3166: if inst.sg.statemem.needstoland then
stategraphs/commonstates.lua:3196-3202 function function@3196: FrameEvent(32, function(inst)
stategraphs/commonstates.lua:3203-3205 function function@3203: FrameEvent(35, function(inst)
stategraphs/commonstates.lua:3210-3218 function function@3210: FrameEvent(6, function(inst)
stategraphs/commonstates.lua:3222-3224 if in _knockback_onexit: if inst.sg.statemem.speed then
stategraphs/commonstates.lua:3226-3227 if in _knockback_onexit: if inst.sg.statemem.limitmask then
stategraphs/commonstates.lua:3229-3230 if in _knockback_onexit: if inst.sg.statemem.needstoland and inst.components.inventoryitem then
stategraphs/commonstates.lua:3259-3262 if in knockback.onenter: if DiffAngle(rot, rot1) > 90 then
stategraphs/commonstates.lua:3283-3290 if in knockback.onenter: if inst.components.inventoryitem and not inst:HasTag("flying") then
stategraphs/commonstates.lua:3293-3294 if in knockback.onenter: if fns and fns.knockback_onenter then
stategraphs/commonstates.lua:3315-3317 if in knockback.onupdate: if inst.sg.statemem.limitmask then
stategraphs/commonstates.lua:3331-3341 function function@3331: EventHandler("ms_enterwater", function(inst)
stategraphs/commonstates.lua:3346-3347 if in function@3342: if inst.sg.currentstate.name ~= "knockback" then
stategraphs/commonstates.lua:3350-3351 if in function@3342: if inst.sg.mem.sleeping then
stategraphs/commonstates.lua:3356-3357 else in function@3342: else
stategraphs/commonstates.lua:3378-3414 function knockbacklanded.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:3416-3432 function knockbacklanded.onupdate: onupdate = function(inst)
worldtiledefs.lua:66-68 function GetTileInfo: function GetTileInfo(tile)
worldtiledefs.lua:89-202 function PlayFootstep: function PlayFootstep(inst, volume, ispredicted)
```

## moonpig 的 behaviours 及共用函数回放缺口

```text
behaviours/attackwall.lua:6-8 function AttackWall:__tostring: function AttackWall:__tostring()
behaviours/attackwall.lua:34-36 if in AttackWall:Visit: if self.target == nil or not self.target.entity:IsValid() or (self.target.components.health ~= nil and self.target.components.health:IsDead()) then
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
behaviours/leash.lua:31-33 function Leash:DBString: function Leash:DBString()
behaviours/standstill.lua:10-31 function StandStill:Visit: function StandStill:Visit()
stategraphs/commonstates.lua:8-9 if in ClearStatusAilments: if inst.components.freezable and inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:11-12 if in ClearStatusAilments: if inst.components.pinnable and inst.components.pinnable:IsStuck() then
stategraphs/commonstates.lua:17-22 function onstep: local function onstep(inst)
stategraphs/commonstates.lua:34-39 if in onsleep: if fallingreason ~= nil and inst.sg:HasStateTag("jumping") then
stategraphs/commonstates.lua:103-108 if in hit_recovery_delay: if was_projectile then
stategraphs/commonstates.lua:111-136 if in hit_recovery_delay: if (inst._last_hitreact_time ~= nil and inst._last_hitreact_time + delaytime >= GetTime()) then	-- is hit react is on cooldown?
stategraphs/commonstates.lua:139-140 if in hit_recovery_delay: if inst._hitreact_count ~= nil and not on_cooldown then
stategraphs/commonstates.lua:145-155 function electrocute_recovery_delay: local function electrocute_recovery_delay(inst)
stategraphs/commonstates.lua:166-174 if in update_electrocute_recovery_delay: if inst._electrocute_resist then
stategraphs/commonstates.lua:175-176 elseif in update_electrocute_recovery_delay: elseif inst:HasTag("epic") then
stategraphs/commonstates.lua:196-210 if in attack_can_electrocute: if data and data.stimuli == "electric" then
stategraphs/commonstates.lua:240-241 if in try_goto_electrocute_state: if inst:HasTag("creaturecorpse") and inst.sg:HasState("corpse_hit") then
stategraphs/commonstates.lua:252-253 elseif in try_goto_electrocute_state: elseif inst.sg:HasState("hit") then
stategraphs/commonstates.lua:254-255 else in try_goto_electrocute_state: else
stategraphs/commonstates.lua:259-271 if in try_goto_electrocute_state: if state ~= "electrocute" then
stategraphs/commonstates.lua:273-274 if in try_goto_electrocute_state: if ongotostatefn then
stategraphs/commonstates.lua:301-302 if in onattacked: if try_electrocute_onattacked(inst, data) then
stategraphs/commonstates.lua:402-403 elseif in function@389: elseif can_walk then
stategraphs/commonstates.lua:1213-1214 if in sleep.onenter: if fns ~= nil and fns.onsleep ~= nil then
stategraphs/commonstates.lua:1253-1254 if in wake.onenter: if inst.components.sleeper ~= nil and inst.components.sleeper:IsAsleep() then
stategraphs/commonstates.lua:1256-1257 if in wake.onenter: if fns ~= nil and fns.onwake ~= nil then
stategraphs/commonstates.lua:1294-1295 if in onenterfrozenpst: if inst.components.freezable == nil then
stategraphs/commonstates.lua:1296-1297 elseif in onenterfrozenpst: elseif inst.components.freezable:IsThawing() then
stategraphs/commonstates.lua:1298-1299 elseif in onenterfrozenpst: elseif not inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:1309-1310 if in onexitfrozen: if not inst.sg.statemem.thawing then
stategraphs/commonstates.lua:1328-1329 if in onenterthawpst: if inst.components.freezable == nil or not inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:1528-1529 if in electrocute.onenter: if inst.SoundEmitter and inst.sounds and inst.sounds.hit then
stategraphs/commonstates.lua:1540-1541 if in electrocute.onenter: if fns and fns.loop_onenter then
stategraphs/commonstates.lua:1557-1562 if in electrocute.onexit: if inst.sg.mem.burn_on_electrocute then
stategraphs/commonstates.lua:1564-1565 if in electrocute.onexit: if fns and fns.loop_onexit then
stategraphs/commonstates.lua:1582-1583 if in electrocute_pst.onenter: if fns and fns.pst_onenter then
stategraphs/commonstates.lua:1665-1675 function function@1665: return EventHandler("animover", function(inst)
stategraphs/commonstates.lua:2489-2493 function IpecacPoop: local function IpecacPoop(inst)
stategraphs/commonstates.lua:2506-2510 function ipecacpoop.onenter: onenter = function(inst)
stategraphs/commonstates.lua:3131-3138 if in try_knockback_onevent: if inst.sg:HasState("knockbacklanded") and
stategraphs/commonstates.lua:3144-3145 if in try_knockback_onevent: if ongotostatefn then
stategraphs/commonstates.lua:3167-3171 if in function@3166: if inst.components.drownable then
stategraphs/commonstates.lua:3173-3177 if in function@3166: if inst.components.amphibiouscreature then
stategraphs/commonstates.lua:3183-3188 if in function@3166: if inst.sg.statemem.needstoland then
stategraphs/commonstates.lua:3196-3202 function function@3196: FrameEvent(32, function(inst)
stategraphs/commonstates.lua:3203-3205 function function@3203: FrameEvent(35, function(inst)
stategraphs/commonstates.lua:3210-3218 function function@3210: FrameEvent(6, function(inst)
stategraphs/commonstates.lua:3222-3224 if in _knockback_onexit: if inst.sg.statemem.speed then
stategraphs/commonstates.lua:3226-3227 if in _knockback_onexit: if inst.sg.statemem.limitmask then
stategraphs/commonstates.lua:3229-3230 if in _knockback_onexit: if inst.sg.statemem.needstoland and inst.components.inventoryitem then
stategraphs/commonstates.lua:3259-3262 if in knockback.onenter: if DiffAngle(rot, rot1) > 90 then
stategraphs/commonstates.lua:3283-3290 if in knockback.onenter: if inst.components.inventoryitem and not inst:HasTag("flying") then
stategraphs/commonstates.lua:3293-3294 if in knockback.onenter: if fns and fns.knockback_onenter then
stategraphs/commonstates.lua:3315-3317 if in knockback.onupdate: if inst.sg.statemem.limitmask then
stategraphs/commonstates.lua:3331-3341 function function@3331: EventHandler("ms_enterwater", function(inst)
stategraphs/commonstates.lua:3344-3348 if in function@3342: if inst.components.drownable then
stategraphs/commonstates.lua:3350-3351 if in function@3342: if inst.sg.mem.sleeping then
stategraphs/commonstates.lua:3356-3357 else in function@3342: else
stategraphs/commonstates.lua:3378-3414 function knockbacklanded.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:3416-3432 function knockbacklanded.onupdate: onupdate = function(inst)
worldtiledefs.lua:66-68 function GetTileInfo: function GetTileInfo(tile)
worldtiledefs.lua:89-202 function PlayFootstep: function PlayFootstep(inst, volume, ispredicted)
```
