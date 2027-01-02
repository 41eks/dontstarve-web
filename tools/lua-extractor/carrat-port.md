# carrat 录制与移植记录

`prefabs/carrat.lua:940` 注册 `fn`（663–817）。仅处理可入栏的活体和它自身的钻地形态。941 的 `carrat_planted` 是另一种世界生成实体。没有独立皮肤表或 SetParent 子实体。颜色改变三个符号和库存图标。初始动画为单次 planted，MasterSim 注册 SG 后立即进入 emerge_fast。

- [profile](carrat-config.mjs) 录制 client 42、master 42（声明、烹饪与丢下）、master-seed 43、colour 44（蓝色钻地存档、重置）、yotc 45（活动构造、绿色、牛伴生和当日训练标记）、burrow 46（钻地及出土，存档值 true → false）及种子 47 的 17 次回放。小型传热预设逐场景核对，输出 small。随机颜色按 64–85 行的七色加 NEUTRAL，首个抖动间隔为 1 到 30 秒的整数。
- [快照](../profile/snapshots/carrat.json) 的 declarations.stategraphs 来自 759 行 SGcarrat，初始 emerge_fast，47 个状态、12 个全局事件、4 个动作。878–938 行的 CommonStates 展开 18 个状态，逐个来源见各状态 declaration。SetBrain 实参为 brains/carratbrain.lua，另有 braincommon 和 8 个 behaviour 模块。对照测试见 [rabbit.test.ts](../../tests/integration/rabbit.test.ts)。
- [schema](../../packages/prefab/src/generated/carrat.schema.ts) 提供 38 个 prefab 签名，调用处见[实体](../../packages/prefab/src/carrat.ts)。[状态图](../../packages/stategraphs/src/SGcarrat.ts) 使用同一 clip 表、声音键和 tuning，[行为树](../../packages/brains/src/carratbrain.ts) 使用距离、周期、赛事参数和 Wander 时间表。SG 回调接收 inst 并用 inst.sg 访问状态图。brain 方法用 this，适配闭包捕获 inst。SG / brain 的 LuaSignature 和引用保留在 declarations.functions，TS 对 unknown 按实例接口收窄。fn 通过闭包取得 world，未向生成签名增加参数。
- [物品注册](../../packages/prefab/src/itemPrefabs.ts) 沿用场景 items 与 prefabDefinitions 的地面物品入口，共用世界 PrefabEntityManager。导入器与反序列化仅开放本 ID 的字段。普通世界不恢复 YOTC 专属标志。丢下后眩晕，入栏启动腐败，出土恢复新鲜度。没有自定义 LoadPostPass。

## 复现与函数清单

以下循环逐项使用快照中的 257 个选择器，包含 SG 内联事件、时间线、CommonStates 助手、实例回调及 brain 和 behaviour 方法。最后两条查询分别输出完整签名与引用、每场有序调用及其他操作。17 场共 616 条 functionCall。数组下标 key 即全场顺序，可用它定位一个 tick 中交错的事件、引擎调用和函数。args / returns 表示实参和返回值，空数组表示没有返回值，单个 nil 有单独的 kind。实体用 ID，函数带源码位置。

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
f=tools/profile/snapshots/carrat.json
pnpm extract:lua --prefab carrat
for option in unexecuted declarations replay check; do pnpm extract:lua --prefab carrat --"$option"; done
pnpm extract:lua --scaffold prefabs/carrat.lua --state-drafts
pnpm extract:lua --prefab carrat --scaffold fn --state-drafts
jq -r '.declarations.functions[].scaffold' "$f" | sort -u |
while read -r selector; do pnpm extract:lua --prefab carrat --scaffold "$selector" --state-drafts; done
jq -r '.declarations.stategraphs[0].graphs[0].states[] | select(.declaration | startswith("stategraphs/SGcarrat.lua:")) | .name' "$f" |
while read -r name; do pnpm extract:lua --prefab carrat --scaffold "stategraphs/SGcarrat.lua#State:$name" --state-drafts; done
jq '.declarations.functions[] | {file,name,startLine,startColumn,method,parameters,signature,referencedBy,calledBy,scaffold}' "$f"
jq '.recordings[] | select(.replay) | {scenario, ordered:(.replay.operations | to_entries)}' "$f"
```

## 回放输入及预期

引擎时钟从 tick 90 起，每秒 30 tick。表内均为相对 tick。默认随机数 0.5，只有 flee / eat / invalid / cancel 同时启动 brain。输入 +N 为推进 N tick，done 为设置 AnimDone 后发事件，普通 event 不改 AnimDone。P 为 Play，Q 为 Push，星号表示循环。未给 loop 时按单次播放处理，含 planted_ruffle 后 Push 的 planted。长待机只压缩连续的相同状态。时间线按 状态.声明帧@执行tick 记录。

|场景|输入|状态@tick|动画与循环|时间线与动作|函数调用数|
|---|---|---|---|---|---|
|emerge|`+1 → event animover → +6 → done animover → +2 → random 0.8 → +58 → done animover → +2`|`emerge_fast@0 → idle@8 → idle2@54 → idle@68`|`P emerge_fast@0 → P idle1*@8 → P idle2@54 → P idle1*@68`|`emerge_fast.0@1 → emerge_fast.5@6 → idle2.10@65`|2|
|burrow-timeout|`+6 → done animover → +2 → +3650 → done animover → +2`|`emerge_fast@0 → idle@7…3595×79 → submerge@3641 → submerged@3659`|`P emerge_fast@0 → P idle1*@7 → P submerge@3641 → P planted@3659`|`emerge_fast.0@1 → emerge_fast.5@6 → submerge.5@3647`|81|
|stun|`+6 → done animover → +2 → event stunbomb → +185 → event trapped → +35`|`emerge_fast@0 → idle@7 → stunned@9 → idle@190 → trapped@194 → idle@225`|`P emerge_fast@0 → P idle1*@7 → P stunned_loop*@9 → P stunned_pst@190 → Q idle1*@190 → P stunned_loop*@194 → P idle1*@225`|`emerge_fast.0@1 → emerge_fast.5@6`|3|
|exhaustion|`+6 → done animover → +2 → event yotc_racer_exhausted → +17 → done animover → +2 → done animover → +2 → done animover → +2`|`emerge_fast@0 → idle@7 → exhausted@9 → exhausted_loop@26 → exhausted_pst@28 → idle@30`|`P emerge_fast@0 → P idle1*@7 → P exhausted_pre@9 → P exhausted_loop@26 → P exhausted_pst@28 → P idle1*@30`|`emerge_fast.0@1 → emerge_fast.5@6 → exhausted.15@24`|2|
|race-stun|`goToState race_start_stunned → +11 → done animover → +2 → done animover → +2 → done animqueueover → +2`|`emerge_fast@0 → race_start_stunned@0 → race_startstunned_loop@10 → race_startstunned_pst@12 → idle@16`|`P emerge_fast@0 → P hit_stun_trans@0 → P stunned_loop@10 → P stunned_pst@12 → Q idle2@12 → Q idle2@12 → P idle1*@16`|`race_start_stunned.9@10`|1|
|victory|`goToState endofrace_firstplace → +27 → done animqueueover → +2 → +125 → +103 → done animover → +2`|`emerge_fast@0 → endofrace_firstplace@0 → alert@28 → alert_direction@149 → alert@258`|`P emerge_fast@0 → P victory_pre@0 → Q victory_loop@0 → Q victory_post@0 → P idle1*@28 → P direction@149 → P idle1*@258`|`endofrace_firstplace.9@10 → endofrace_firstplace.14@15 → endofrace_firstplace.24@25 → alert_direction.5@155 → alert_direction.52@202 → alert_direction.100@250`|2|
|dig|`goToState dug_up → +6 → done animover → +2 → +182`|`emerge_fast@0 → dug_up@0 → stunned@7 → idle@188`|`P emerge_fast@0 → P stunned_pre@0 → P stunned_loop*@7 → P stunned_pst@188 → Q idle1*@188`|`dug_up.5@6`|1|
|hit|`+6 → done animover → +2 → event attacked {"damage":1} → +2 → done animover → +2 → event death → +2`|`emerge_fast@0 → idle@7 → hit@9 → idle@11 → death@13`|`P emerge_fast@0 → P idle1*@7 → P hit@9 → P idle1*@11 → P death@13`|`emerge_fast.0@1 → emerge_fast.5@6 → death.0@14`|7|
|flee|`hunter [2,0,0] scarytoprey → +6 → done animover → +2 → +10 → done animover → +2 → +11 → removeTarget hunter → +12 → done animqueueover → +2`|`emerge_fast@0 → idle@7 → run_start@7 → run@19…28×2 → run_stop@33 → idle@44`|`P emerge_fast@0 → P idle1*@7 → P run_pre@7 → P run_loop*@19 → P run_loop*@28 → P run_pst@33 → P idle1*@44`|`emerge_fast.0@1 → emerge_fast.5@6 → run_start.0@8 → run.0@20 → run.0@28 → run_stop.0@34`|82|
|eat|`bait [0.5,0,0] edible_VEGGIE → +6 → done animover → +2 → +38 → done animqueueover → +2 → +32 → done animover → +2`|`emerge_fast@0 → eat@1 → submerge@47 → submerged@81`|`P emerge_fast@0 → P eat_pre@1 → Q eat_loop@1 → Q eat_pst@1 → P submerge@47 → P planted@81`|`emerge_fast.0@1 → actionIntent ACTIONS.EAT[{"target":"bait"}]@1 → eat.3@5 → eat.25@27 → actionCommit ACTIONS.EAT["bait"]@27 → actionResult ACTIONS.EAT[true]@27 → submerge.5@53 → submerge.30@78`|175|
|invalid|`bait [0.5,0,0] edible_VEGGIE → +6 → done animover → +2 → +9 → removeTarget bait → +27 → done animqueueover → +2`|`emerge_fast@0 → eat@1 → submerge@45`|`P emerge_fast@0 → P eat_pre@1 → Q eat_loop@1 → Q eat_pst@1 → P submerge@45`|`emerge_fast.0@1 → actionIntent ACTIONS.EAT[{"target":"bait"}]@1 → eat.3@5 → eat.25@27 → actionCommit ACTIONS.EAT["bait"]@27 → actionResult ACTIONS.EAT[false]@27`|115|
|cancel|`bait [0.5,0,0] edible_VEGGIE → +6 → done animover → +2 → event trapped → +36`|`emerge_fast@0 → eat@1 → trapped@9 → eat@17`|`P emerge_fast@0 → P eat_pre@1 → Q eat_loop@1 → Q eat_pst@1 → P stunned_loop*@9 → P eat_pre@17 → Q eat_loop@17 → Q eat_pst@17`|`emerge_fast.0@1 → actionIntent ACTIONS.EAT[{"target":"bait"}]@1 → eat.3@5 → actionIntent ACTIONS.EAT[{"target":"bait"}]@17 → eat.3@20 → eat.25@43 → actionCommit ACTIONS.EAT["bait"]@43 → actionResult ACTIONS.EAT[true]@43`|121|
|walk|`+6 → done animover → +2 → locomotor ["WalkInDirection",0] → +5 → done animover → +2 → +12 → locomotor ["Stop"] → +3 → done animqueueover → +2`|`emerge_fast@0 → idle@7 → walk_start@9 → walk@14…22×2 → walk_stop@28 → idle@31`|`P emerge_fast@0 → P idle1*@7 → P walk_pre@9 → P walk_loop*@14 → P walk_loop*@22 → P walk_pst@28 → P idle1*@31`|`emerge_fast.0@1 → emerge_fast.5@6 → walk_start.3@12 → walk.1@16 → walk.3@18 → walk.5@20 → walk.1@24 → walk.3@26 → walk.5@28 → walk_stop.0@29`|6|
|fall|`goToState fall → +2`|`emerge_fast@0 → fall@0 → stunned@1`|`P emerge_fast@0 → P stunned_loop*@0 → P stunned_loop*@1`|``|1|
|sleep|`+6 → done animover → +2 → event gotosleep → +2 → done animover → +2 → +12 → event onwakeup → +2 → done animover → +2`|`emerge_fast@0 → idle@7 → sleep@9 → sleeping@11 → wake@25 → idle@27`|`P emerge_fast@0 → P idle1*@7 → P sleep_pre@9 → P sleep_loop@11 → P sleep_pst@25 → P idle1*@27`|`emerge_fast.0@1 → emerge_fast.5@6 → sleeping.11@23`|2|
|freeze|`+6 → done animover → +2 → event freeze → +3 → event onthaw → +3 → event unfreeze → +3 → done animover → +2`|`emerge_fast@0 → idle@7 → frozen@9 → thaw@12 → hit@15 → idle@18`|`P emerge_fast@0 → P idle1*@7 → P frozen*@9 → P frozen_loop_pst*@12 → P hit@15 → P idle1*@18`|`emerge_fast.0@1 → emerge_fast.5@6`|7|
|shock|`+6 → done animover → +2 → event electrocute {} → +40 → done animover → +2`|`emerge_fast@0 → idle@7 → electrocute@9 → electrocute_pst@21 → idle@49`|`P emerge_fast@0 → P idle1*@7 → P shock_loop*@9 → P shock_pst@21 → P idle1*@49`|`emerge_fast.0@1 → emerge_fast.5@6`|8|

flee 的 RunAway 选择 hunter，移除后由 RUNNING 转 FAILED。eat 选择 bait，第 25 帧提交。invalid 在提交前移除目标，结果为 false。cancel 的 trapped 清除首次缓冲动作，再次选中目标才提交。dig、fall、race-stun、victory 直接提供 SG 状态入口，不能据此推断挖掘工具、外部投放器或比赛管理器已执行。freeze 使用受控的 IsFrozen 查询，shock 只为 electrocute_fx 提供引擎替身。

TS 驱动相同步骤，暂停动画时钟以注入完成信号，保持 scheduler、SG 和组件运行。逐场对照状态、Play/Push/循环、音效顺序、动作目标与结果，提交 tick 允许相差 1。检查 beefalotest、go_to_submerged、edible、get_loco_anim、GoToPostRaceState 的参数、返回和切换/播放顺序，以及 ShouldAvoidElectricFence、is_racecompetitor、returntobeefalo、eat_food_action 的首次判断。RunAway 对照结果和目标变化。未逐调用比较所有 Lua 引擎替身与共享 behaviour 内部方法。Lua 在 45 帧超时后的第 46 tick 检查，TS 在第 45 tick 检查。长待机分别有 79 / 80 次 idle，均断言 120 秒后、122 秒前钻地，该场景不逐次比较 GoToPostRaceState。

## Clip 审计

四个动画包共 51 个 clip，朝向和帧数见 schema.clips。clipPlays 共 75 个播放点，clipsNotInBank 为空。dynamicClips 包含 SG 101 的 playanim（眩晕恢复为 stunned_pst）和 SG 937、938 各两处公共状态循环变量 v。默认没有传入自定义上岸或落地动画数组。

回放实际播放过 `death, direction, eat_loop, eat_pre, eat_pst, emerge_fast, exhausted_loop, exhausted_pre, exhausted_pst, frozen, frozen_loop_pst, hit, hit_stun_trans, idle1, idle2, planted, run_loop, run_pre, run_pst, shock_loop, shock_pst, sleep_loop, sleep_pre, sleep_pst, stunned_loop, stunned_pre, stunned_pst, submerge, victory_loop, victory_post, victory_pre, walk_loop, walk_pre, walk_pst`。

源码中可静态解析的引用为 `death, direction, eat_loop, eat_pre, eat_pst, emerge_fast, exhausted_loop, exhausted_pre, exhausted_pst, frozen, frozen_loop_pst, give_big_loop, give_big_pre, give_small_loop, give_small_pre, hit, hit_stun_trans, idle1, idle2, lose_big_loop, lose_big_post, lose_small_loop, lose_small_pre, planted, planted_ruffle, reaction, run_loop, run_pre, run_pst, shock_loop, shock_pst, sleep_loop, sleep_pre, sleep_pst, small_big_trans, speed, stamina, stunned_loop, stunned_pre, stunned_pst, submerge, victory_loop, victory_post, victory_pre, walk_loop, walk_pre, walk_pst`。

## 未执行清单和接口差距

每行保留 --unexecuted 的源码触发条件。前 41 项为构造覆盖，其余按回放 coverage 独立统计，含回调再次引用的 prefab 函数。已移植表示 TS 有对应路径，不能据此推断测试已经触达。

- prefab 694–708、726–751 已录活动构造。世界缺 IsSpecialEventActive、yotc_raceprizemanager、训练器和检查点。没有创建 yotc_racecompetitor、yotc_racestats 或活动专用 named、entitytracker。SG 和 brain 的比赛状态可处理输入，未验证参赛端到端。GoToPostRaceState 省略未被使用的 trainer 局部读取。SG 66 的 play_carrat_scream 在源码无调用点。
- prefab 的 drownable 与 SG 的落水、坠入虚空、击退已接到 commonstates 的共用状态，由 `standard-sinking` 和 `standard-blast` 对照。sleeper.watchlight、SetRayTestOnBB 和 SetPrefabNameOverride 无对应显示查询。DynamicShadow 只记录开关，未绘制独立阴影。
- 缺牛接收 GOHOME 的专用交接与赛事陷阱消费者，未验证。竞赛 RunAway 的 fix_overhang 依赖 FindNearbyLand。未覆盖的通用分支依赖其各自条件，无自定义动画、时间线或回调参数的分支不适用于当前调用。

### 构造和 prefab 回调

- `prefabs/carrat.lua:88-93 if in common_setcolor: if inst.prefab == "carrat_planted" then`　不适用，carrat_planted 专属
- `prefabs/carrat.lua:138-140 if in common_onload: if inst._spread_stats_task then`　未移植，缺活动训练、yotc_racestats 与夜间衰减
- `prefabs/carrat.lua:143-144 if in common_onload: if inst.components.named ~= nil and inst.components.named.name ~= nil then`　未移植，缺活动 named / entitytracker 绑定
- `prefabs/carrat.lua:148-156 function OnMusicStateDirty: local function OnMusicStateDirty(inst)`　未移植，缺网络音乐状态和 playracemusic
- `prefabs/carrat.lua:158-174 function docarratfailtalk: local function docarratfailtalk(inst,stat)`　未移植，缺训练者关联和赛事台词
- `prefabs/carrat.lua:180-183 function on_submerged_ignite: local function on_submerged_ignite(inst)`　已移植
- `prefabs/carrat.lua:185-188 function on_submerged_picked: local function on_submerged_picked(inst)`　已移植
- `prefabs/carrat.lua:190-193 function on_submerged_dug_up: local function on_submerged_dug_up(inst, digger)`　已移植
- `prefabs/carrat.lua:195-197 function on_submerged_haunt_fn: local function on_submerged_haunt_fn(inst)`　已移植
- `prefabs/carrat.lua:199-202 function play_special_submerged_idle: local function play_special_submerged_idle(inst)`　已移植
- `prefabs/carrat.lua:213-222 if in go_to_submerged: if inst.components.yotc_racecompetitor ~= nil then`　未移植，缺 yotc_racecompetitor / yotc_raceprizemanager 和赛道
- `prefabs/carrat.lua:279-311 function yotc_on_inventory: local function yotc_on_inventory(inst, owner)`　未移植，缺活动 named / entitytracker 绑定
- `prefabs/carrat.lua:315-326 function find_yotc_race_startentity: local function find_yotc_race_startentity(inst)`　未移植，缺 yotc_racecompetitor / yotc_raceprizemanager 和赛道
- `prefabs/carrat.lua:328-365 function race_begun: local function race_begun(inst)`　未移植，缺 yotc_racecompetitor / yotc_raceprizemanager 和赛道
- `prefabs/carrat.lua:367-373 function reached_finish_line: local function reached_finish_line(inst)`　未移植，缺 yotc_racecompetitor / yotc_raceprizemanager 和赛道
- `prefabs/carrat.lua:375-380 function full_race_over: local function full_race_over(inst)`　未移植，缺 yotc_racecompetitor / yotc_raceprizemanager 和赛道
- `prefabs/carrat.lua:389-430 if in on_dropped: if nearby_race_startentity ~= nil then`　未移植，缺 yotc_racecompetitor / yotc_raceprizemanager 和赛道
- `prefabs/carrat.lua:431-438 elseif in on_dropped: elseif inst:HasTag("has_no_prize") or inst:HasTag("has_prize") then`　未移植，缺 yotc_racecompetitor / yotc_raceprizemanager 和赛道
- `prefabs/carrat.lua:439-441 else in on_dropped: else`　未移植，缺活动 named / entitytracker 绑定
- `prefabs/carrat.lua:497-499 if in go_to_emerged: if inst._planted_ruffle_task ~= nil then`　已移植
- `prefabs/carrat.lua:508-523 function client_get_drop_action_string: local function client_get_drop_action_string(inst, drop_pst)`　未移植，缺客户端鼠年投放动作文案
- `prefabs/carrat.lua:525-534 function spread_stats: local function spread_stats(inst)`　未移植，缺活动训练、yotc_racestats 与夜间衰减
- `prefabs/carrat.lua:537-541 function _dospeedgym: local function _dospeedgym(inst)`　未移植，缺活动训练、yotc_racestats 与夜间衰减
- `prefabs/carrat.lua:543-547 function _dodirectiongym: local function _dodirectiongym(inst)`　未移植，缺活动训练、yotc_racestats 与夜间衰减
- `prefabs/carrat.lua:549-553 function _doreactiongym: local function _doreactiongym(inst)`　未移植，缺活动训练、yotc_racestats 与夜间衰减
- `prefabs/carrat.lua:555-559 function _dostaminagym: local function _dostaminagym(inst)`　未移植，缺活动训练、yotc_racestats 与夜间衰减
- `prefabs/carrat.lua:561-572 function yotc_drop_prize_on_death: local function yotc_drop_prize_on_death(inst, data)`　未移植，缺 yotc_racecompetitor / yotc_raceprizemanager 和赛道
- `prefabs/carrat.lua:574-590 function yotc_nighttime_degrade_test: local function yotc_nighttime_degrade_test(inst, isnight)`　未移植，缺活动训练、yotc_racestats 与夜间衰减
- `prefabs/carrat.lua:592-600 function settrapdata: local function settrapdata(inst)`　已移植 colour，未移植 yotc_racestats 四项能力
- `prefabs/carrat.lua:602-618 function getcarratfromtrap: local function getcarratfromtrap(inst,data)`　已移植 colour，未移植 yotc_racestats 四项能力
- `prefabs/carrat.lua:646-649 function GetColorFromFood: local function GetColorFromFood(inst, data)`　未移植，缺鼠年 oneat 注册和种子染色表
- `prefabs/carrat.lua:651-656 function yotc_oneatfn: local function yotc_oneatfn(inst, data)`　未移植，缺鼠年 oneat 注册和种子染色表
- `prefabs/carrat.lua:658-660 function setbeefalocarratrat: local function setbeefalocarratrat(inst)`　已移植
- `prefabs/carrat.lua:747 function function@747: inst:ListenForEvent("carrat_error_direction", function() docarratfailtalk(inst,"direction") end)`　未移植，缺训练者关联和赛事台词
- `prefabs/carrat.lua:748 function function@748: inst:ListenForEvent("carrat_error_walking", function() docarratfailtalk(inst,"speed") end)`　未移植，缺训练者关联和赛事台词
- `prefabs/carrat.lua:749 function function@749: inst:ListenForEvent("carrat_error_sleeping", function() docarratfailtalk(inst,"stamina") end)`　未移植，缺训练者关联和赛事台词
- `prefabs/carrat.lua:824-846 function spawn_carrat_from_planted: local function spawn_carrat_from_planted()`　不适用，carrat_planted 专属
- `prefabs/carrat.lua:848-855 function on_planted_prefab_picked: local function on_planted_prefab_picked(inst)`　不适用，carrat_planted 专属
- `prefabs/carrat.lua:857-869 function on_planted_prefab_ignite: local function on_planted_prefab_ignite(inst, source, doer)`　不适用，carrat_planted 专属
- `prefabs/carrat.lua:871-881 function on_planted_prefab_dug_up: local function on_planted_prefab_dug_up(inst, digger)`　不适用，carrat_planted 专属
- `prefabs/carrat.lua:883-938 function planted_fn: local function planted_fn()`　不适用，carrat_planted 专属

### SG、brain 及关联函数回放

- `behaviours/avoidelectricfence.lua:1-3 function onelectrocute: local function onelectrocute(inst)`　已移植共享 behaviour，未验证此条件
- `behaviours/avoidelectricfence.lua:13-16 function AvoidElectricFence._ctor: self.shocked_by_field = function(_, field)`　已移植共享 behaviour，未验证此条件
- `behaviours/avoidelectricfence.lua:22-25 function AvoidElectricFence:OnStop: function AvoidElectricFence:OnStop()`　已移植共享 behaviour，未验证此条件
- `behaviours/avoidelectricfence.lua:32-57 function AvoidElectricFence:GetRunAngle: function AvoidElectricFence:GetRunAngle(field)`　已移植共享 behaviour，未验证此条件
- `behaviours/avoidelectricfence.lua:59-71 function AvoidElectricFence:Visit: function AvoidElectricFence:Visit()`　已移植共享 behaviour，未验证此条件
- `behaviours/avoidelectricfence.lua:73-75 function AvoidElectricFence:__tostring: function AvoidElectricFence:__tostring()`　不适用，Lua 调试字符串
- `behaviours/doaction.lua:46-47 if in DoAction:Visit: if self.timeout and (GetTime() - self.time > self.timeout) then`　不适用，此处没有设置超时参数
- `behaviours/faceentity.lua:12-14 function FaceEntity:HasLocomotor: function FaceEntity:HasLocomotor()`　共享 Visit 内判断，未单独移植 HasLocomotor
- `behaviours/faceentity.lua:16-56 function FaceEntity:Visit: function FaceEntity:Visit()`　已移植共享 behaviour，未验证此条件
- `behaviours/leash.lua:10-29 function Leash:Visit: function Leash:Visit()`　已移植共享 behaviour，未验证此条件
- `behaviours/leash.lua:31-33 function Leash:DBString: function Leash:DBString()`　不适用，Lua 调试字符串
- `behaviours/leash.lua:35-37 function Leash:GetHomePos: function Leash:GetHomePos()`　已移植共享 behaviour，未验证此条件
- `behaviours/leash.lua:39-43 function Leash:GetDistFromHomeSq: function Leash:GetDistFromHomeSq()`　已移植共享 behaviour，未验证此条件
- `behaviours/leash.lua:45-47 function Leash:IsInsideLeash: function Leash:IsInsideLeash()`　已移植共享 behaviour，未验证此条件
- `behaviours/leash.lua:49-51 function Leash:IsOutsideReturnDist: function Leash:IsOutsideReturnDist()`　已移植共享 behaviour，未验证此条件
- `behaviours/leash.lua:53-56 function Leash:GetMaxDistSq: function Leash:GetMaxDistSq()`　已移植共享 behaviour，未验证此条件
- `behaviours/leash.lua:58-61 function Leash:GetReturnDistSq: function Leash:GetReturnDistSq()`　已移植共享 behaviour，未验证此条件
- `behaviours/panic.lua:7-17 function Panic:Visit: function Panic:Visit()`　已移植共享 behaviour，未验证此条件
- `behaviours/panic.lua:19-22 function Panic:PickNewDirection: function Panic:PickNewDirection()`　已移植共享 behaviour，未验证此条件
- `behaviours/runaway.lua:18-19 else in RunAway._ctor: else`　不适用，捕食者按标签查询，未传入此可选配置
- `behaviours/runaway.lua:29-31 function RunAway:__tostring: function RunAway:__tostring()`　已移植共享 behaviour，未验证此条件
- `behaviours/runaway.lua:34-41 if in RunAway:GetRunAngle: if self.avoid_angle ~= nil then`　已移植共享 behaviour，未验证此条件
- `behaviours/runaway.lua:45-50 if in RunAway:GetRunAngle: if sp ~= nil then`　不适用，捕食者按标签查询，未传入此可选配置
- `behaviours/runaway.lua:53-54 if in RunAway:GetRunAngle: if angle > 360 then`　已移植共享 behaviour，未验证此条件
- `behaviours/runaway.lua:66-85 if in RunAway:GetRunAngle: if result_angle == nil then`　已移植直线回退，未移植地形边缘的 FindNearbyLand
- `behaviours/runaway.lua:89-91 if in RunAway:GetRunAngle: if deflected then`　已移植共享 behaviour，未验证此条件
- `behaviours/runaway.lua:96-116 function ShouldGoHome: local function ShouldGoHome(inst)`　不适用，捕食者按标签查询，未传入此可选配置
- `behaviours/runaway.lua:120-124 if in RunAway:Visit: if self.gethunterfn then`　不适用，捕食者按标签查询，未传入此可选配置
- `behaviours/runaway.lua:125-140 elseif in RunAway:Visit: elseif self.hunterseeequipped then`　不适用，捕食者按标签查询，未传入此可选配置
- `behaviours/runaway.lua:145-146 if in RunAway:Visit: if self.hunter ~= nil and self.shouldrunfn ~= nil and not self.shouldrunfn(self.hunter, self.inst) then`　不适用，捕食者按标签查询，未传入此可选配置
- `behaviours/runaway.lua:157-158 if in RunAway:Visit: if self.runshomewhenchased and ShouldGoHome(self.inst) then`　不适用，捕食者按标签查询，未传入此可选配置
- `behaviours/runaway.lua:165-167 if in RunAway:Visit: if self.walk_instead then`　不适用，捕食者按标签查询，未传入此可选配置
- `behaviours/runaway.lua:171-173 else in RunAway:Visit: else`　不适用，未传入安全点函数，GetRunAngle 总有返回值
- `behaviours/runaway.lua:176-178 if in RunAway:Visit: if distsq(hp, pt) > self.safe_dist * self.safe_dist then`　已移植共享 behaviour，未验证此条件
- `behaviours/standstill.lua:10-31 function StandStill:Visit: function StandStill:Visit()`　已移植共享 behaviour，未验证此条件
- `behaviours/wander.lua:50-51 if in Wander:Visit: if not self.walking and self:IsFarFromHome() then`　已移植共享 behaviour，未验证此条件
- `behaviours/wander.lua:54-59 if in Wander:Visit: if GetTime() > self.waittime then`　已移植共享 behaviour，未验证此条件
- `behaviours/wander.lua:63-66 else in Wander:Visit: else`　已移植共享 behaviour，未验证此条件
- `behaviours/wander.lua:72-74 function tostring_float: local function tostring_float(f)`　不适用，Lua 调试字符串
- `behaviours/wander.lua:76-84 function Wander:DBString: function Wander:DBString()`　已移植共享 behaviour，未验证此条件
- `behaviours/wander.lua:100-103 function Wander:GetMaxDistSq: function Wander:GetMaxDistSq()`　已移植共享 behaviour，未验证此条件
- `behaviours/wander.lua:110-194 function Wander:PickNewDirection: function Wander:PickNewDirection()`　已移植常规 Wander，未覆盖水上寻路和墙体视线
- `behaviours/wander.lua:196-200 function Wander:HoldPosition: function Wander:HoldPosition()`　已移植共享 behaviour，未验证此条件
- `brains/carratbrain.lua:28-30 function racing_get_checkpoint: local function racing_get_checkpoint(inst)`　已移植，缺赛事输入
- `brains/carratbrain.lua:32-41 function racing_get_checkpoint_pt: local function racing_get_checkpoint_pt(inst)`　已移植，缺赛事输入
- `brains/carratbrain.lua:43-60 function get_race_direction: local function get_race_direction(inst)`　已移植，缺赛事输入
- `brains/carratbrain.lua:66-68 function is_waiting_for_race_to_start: local function is_waiting_for_race_to_start(inst)`　已移植，缺赛事输入
- `brains/carratbrain.lua:70-72 function get_trainer: local function get_trainer(inst)`　已移植，缺赛事输入
- `brains/carratbrain.lua:74-82 function get_nearby_trainer_pt: local function get_nearby_trainer_pt(inst)`　已移植，缺赛事输入
- `brains/carratbrain.lua:94-95 if in eat_food_action: if inst == nil or not inst:IsValid() then`　已移植判断，未触达
- `brains/carratbrain.lua:106-107 if in eat_food_action: if ent:HasTag("scarytoprey") then`　已移植判断，未触达
- `brains/carratbrain.lua:121-143 else in eat_food_action: else`　已移植判断，未触达
- `brains/carratbrain.lua:157-167 if in returntobeefalo: if inst.beefalo_carrat then`　已移植判断，未触达
- `brains/carratbrain.lua:176 function function@176: WhileNode( function() return is_waiting_for_race_to_start(self.inst) end, "Pre-Race",`　已移植，缺赛事输入
- `brains/carratbrain.lua:183 function function@183: WhileNode( function() return self.inst.components.yotc_racecompetitor ~= nil and self.inst.components.yotc_racecompetitor.racestate == "postrace" end, "Post-Race",`　已移植，缺赛事输入
- `brains/carratbrain.lua:190 function function@190: WhileNode( function() return self.inst.components.yotc_racecompetitor ~= nil and self.inst.components.yotc_racecompetitor.racestate == "raceover" end, "Race-Over",`　已移植，缺赛事输入
- `brains/carratbrain.lua:193 function function@193: IfNode(function() return get_nearby_trainer_pt(self.inst) == nil end, "Trainer Is Not Nearby",`　已移植，缺赛事输入
- `brains/carratbrain.lua:200 function function@200: WhileNode( function() return self.inst.components.yotc_racecompetitor ~= nil and self.inst.components.yotc_racecompetitor.racestate == "racing" end, "Racing",`　已移植，缺赛事输入
- `brains/carratbrain.lua:202 function function@202: WhileNode( function() return self.inst.components.yotc_racecompetitor ~= nil and self.inst.components.yotc_racecompetitor:IsStartingLate() end, "PanicRaceStart",`　已移植，缺赛事输入
- `brains/carratbrain.lua:204 function function@204: Wander(self.inst, function() return racing_get_checkpoint_pt(self.inst) end, RACE_WANDER_MAX_DIST, RACE_WANDER_TIMES, get_race_direction, nil, nil, RACE_WANDER_DATA)`　已移植，缺赛事输入
- `prefabs/carrat.lua:180-183 function on_submerged_ignite: local function on_submerged_ignite(inst)`　已移植
- `prefabs/carrat.lua:190-193 function on_submerged_dug_up: local function on_submerged_dug_up(inst, digger)`　已移植
- `prefabs/carrat.lua:195-197 function on_submerged_haunt_fn: local function on_submerged_haunt_fn(inst)`　已移植
- `prefabs/carrat.lua:199-202 function play_special_submerged_idle: local function play_special_submerged_idle(inst)`　已移植
- `prefabs/carrat.lua:213-222 if in go_to_submerged: if inst.components.yotc_racecompetitor ~= nil then`　未移植，缺 yotc_racecompetitor / yotc_raceprizemanager 和赛道
- `prefabs/carrat.lua:275-277 function on_cooked_fn: local function on_cooked_fn(inst, cooker, chef)`　已移植
- `prefabs/carrat.lua:445-506 function go_to_emerged: local function go_to_emerged(inst)`　已移植
- `stategraphs/SGcarrat.lua:14-19 if in beefalotest: if inst.beefalo_carrat then`　已移植，未触达
- `stategraphs/SGcarrat.lua:71-84 if in GoToPostRaceState: if inst.components.yotc_racecompetitor ~= nil and (inst.components.yotc_racecompetitor.racestate == "postrace" or inst.components.yotc_racecompetitor.racestate == "raceover") then`　已移植状态判断，缺外部参赛者、属性或牛交接
- `stategraphs/SGcarrat.lua:97-98 if in idle.onenter: if GoToPostRaceState(inst) then`　已移植状态判断，缺外部参赛者、属性或牛交接
- `stategraphs/SGcarrat.lua:147-149 if in submerge.onenter: if not inst:IsOnValidGround() then`　已移植，未触达
- `stategraphs/SGcarrat.lua:200-202 else in submerged.onenter: else`　不适用，影子参赛者
- `stategraphs/SGcarrat.lua:206-209 function submerged.onexit: onexit = function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:262-263 if in function@261: if beefalotest(inst) then`　已移植，未触达
- `stategraphs/SGcarrat.lua:289-293 function pickup.onenter: onenter = function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:297-299 function function@297: EventHandler("animover", function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:304-306 function function@304: FrameEvent(3, function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:307-309 function function@307: FrameEvent(9, function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:312-314 function pickup.onexit: onexit = function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:391-392 if in death.onenter: if inst._is_burrowed then`　已移植，未触达
- `stategraphs/SGcarrat.lua:416-417 if in alert.onenter: if GoToPostRaceState(inst) then`　已移植状态判断，缺外部参赛者、属性或牛交接
- `stategraphs/SGcarrat.lua:430-431 if in alert.ontimeout: if best_stat == 1 then`　已移植，未触达
- `stategraphs/SGcarrat.lua:434-435 elseif in alert.ontimeout: elseif best_stat == 3 then`　已移植，未触达
- `stategraphs/SGcarrat.lua:436-437 elseif in alert.ontimeout: elseif best_stat == 4 then`　已移植，未触达
- `stategraphs/SGcarrat.lua:438-439 else in alert.ontimeout: else`　已移植，未触达
- `stategraphs/SGcarrat.lua:448-452 function endofrace_rewardlarge.onenter: onenter = function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:456 function function@456: TimeEvent(1*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.reaction) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:457 function function@457: TimeEvent(10*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.submerge) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:465-469 function endofrace_rewardsmall.onenter: onenter = function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:473 function function@473: TimeEvent(10*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.reaction) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:474 function function@474: TimeEvent(21*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.emerge, "lift") end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:477-479 function endofrace_rewardsmall.onexit: onexit = function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:512-521 function endofrace_notfirstplace.onenter: onenter = function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:525-527 function function@525: EventHandler("animqueueover", function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:532 function function@532: TimeEvent(25*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.emerge) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:533 function function@533: TimeEvent(39*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.reaction)end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:534 function function@534: TimeEvent(45*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.reaction) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:535 function function@535: TimeEvent(50*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.stunned, "cry") end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:538-540 function endofrace_notfirstplace.onexit: onexit = function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:547-552 function alert_speed.onenter: onenter = function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:556-560 function function@556: EventHandler("animover", function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:565 function function@565: TimeEvent(2*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.reaction) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:566 function function@566: TimeEvent(35*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.emerge) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:568-573 function function@568: TimeEvent(70*FRAMES, function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:576-581 function alert_speed.onexit: onexit = function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:614-617 function alert_reaction.onenter: onenter = function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:621-625 function function@621: EventHandler("animover", function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:630 function function@630: TimeEvent(40*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.eat) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:631 function function@631: TimeEvent(89*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.eat) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:632 function function@632: TimeEvent(100*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.eat) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:640-643 function alert_stamina.onenter: onenter = function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:647-651 function function@647: EventHandler("animover", function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:656 function function@656: TimeEvent(6*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.reaction) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:657 function function@657: TimeEvent(22*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.step) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:658 function function@658: TimeEvent(30*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.emerge) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:659 function function@659: TimeEvent(56*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.step) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:660 function function@660: TimeEvent(75*FRAMES, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.reaction) end),`　已移植，未触达
- `stategraphs/SGcarrat.lua:703-704 if in function@702: if inst.components.yotc_racecompetitor ~= nil and inst.components.yotc_racecompetitor:IsExhausted() then`　已移植状态判断，缺外部参赛者、属性或牛交接
- `stategraphs/SGcarrat.lua:706-708 if in function@702: if inst.components.yotc_racestats ~= nil and inst.components.sleeper ~= nil and inst.components.yotc_racestats:GetStaminaModifier() == 0 and math.random() < TUNING.YOTC_RACER_STAMINA_SLEEP_CHANCE then`　已移植状态判断，缺外部参赛者、属性或牛交接
- `stategraphs/SGcarrat.lua:743-746 function race_start_startle.onenter: onenter = function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:750-752 function function@750: EventHandler("animover", function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:773-777 function function@773: EventHandler("animover", function(inst)`　已移植，未触达
- `stategraphs/SGcarrat.lua:796-797 if in function@793: if inst.sg.statemem.stun_loops > 0 then`　已移植，未触达
- `stategraphs/SGcarrat.lua:830-840 function gohome.onenter: onenter = function(inst)`　已移植状态判断，缺外部参赛者、属性或牛交接
- `stategraphs/SGcarrat.lua:907-909 function function@907: TimeEvent(7*FRAMES, function(inst) PlayFootstep(inst)`　已移植，未触达
- `stategraphs/commonstates.lua:8-9 if in ClearStatusAilments: if inst.components.freezable and inst.components.freezable:IsFrozen() then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:11-12 if in ClearStatusAilments: if inst.components.pinnable and inst.components.pinnable:IsStuck() then`　不适用，未注册对应组件、标签或尸体状态
- `stategraphs/commonstates.lua:101-106 if in hit_recovery_delay: if was_projectile then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:109-134 if in hit_recovery_delay: if (inst._last_hitreact_time ~= nil and inst._last_hitreact_time + delaytime >= GetTime()) then	-- is hit react is on cooldown?`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:137-138 if in hit_recovery_delay: if inst._hitreact_count ~= nil and not on_cooldown then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:143-153 function electrocute_recovery_delay: local function electrocute_recovery_delay(inst)`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:164-172 if in update_electrocute_recovery_delay: if inst._electrocute_resist then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:173-174 elseif in update_electrocute_recovery_delay: elseif inst:HasTag("epic") then`　不适用，未注册对应组件、标签或尸体状态
- `stategraphs/commonstates.lua:194-208 if in attack_can_electrocute: if data and data.stimuli == "electric" then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:238-239 if in try_goto_electrocute_state: if inst:HasTag("creaturecorpse") and inst.sg:HasState("corpse_hit") then`　不适用，未注册对应组件、标签或尸体状态
- `stategraphs/commonstates.lua:250-251 elseif in try_goto_electrocute_state: elseif inst.sg:HasState("hit") then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:252-253 else in try_goto_electrocute_state: else`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:257-269 if in try_goto_electrocute_state: if state ~= "electrocute" then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:271-272 if in try_goto_electrocute_state: if ongotostatefn then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:299-300 if in onattacked: if try_electrocute_onattacked(inst, data) then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:373-374 if in ondeath: if use_corpse_state then`　不适用，未注册对应组件、标签或尸体状态
- `stategraphs/commonstates.lua:583-584 if in run_start.onenter: if fns ~= nil and fns.startonenter ~= nil then -- this has to run before RunForward so that startonenter has a chance to update the run speed`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:586-587 if in run_start.onenter: if delaystart then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:611-612 if in run.onenter: if fns ~= nil and fns.runonenter ~= nil then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:637-638 if in run_stop.onenter: if fns ~= nil and fns.endonenter ~= nil then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:641-642 if in run_stop.onenter: if softstop == true or (type(softstop) == "function" and softstop(inst)) then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:683-684 if in walk_start.onenter: if fns ~= nil and fns.startonenter ~= nil then -- this has to run before WalkForward so that startonenter has a chance to update the walk speed`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:686-687 if in walk_start.onenter: if delaystart then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:711-712 if in walk.onenter: if fns ~= nil and fns.walkonenter ~= nil then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:737-738 if in walk_stop.onenter: if fns ~= nil and fns.endonenter ~= nil then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:741-742 if in walk_stop.onenter: if softstop == true or (type(softstop) == "function" and softstop(inst)) then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:1290-1291 if in onenterfrozenpst: if inst.components.freezable == nil then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:1292-1293 elseif in onenterfrozenpst: elseif inst.components.freezable:IsThawing() then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:1294-1295 elseif in onenterfrozenpst: elseif not inst.components.freezable:IsFrozen() then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:1305-1306 if in onexitfrozen: if not inst.sg.statemem.thawing then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:1324-1325 if in onenterthawpst: if inst.components.freezable == nil or not inst.components.freezable:IsFrozen() then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:1536-1537 if in electrocute.onenter: if fns and fns.loop_onenter then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:1560-1561 if in electrocute.onexit: if fns and fns.loop_onexit then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:1578-1579 if in electrocute_pst.onenter: if fns and fns.pst_onenter then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:1631-1636 if in onsleepex: if fallingreason ~= nil and inst.sg:HasStateTag("jumping") then`　不适用，本 SG 没有跳跃状态
- `stategraphs/commonstates.lua:1709-1714 function sleepingexonanimover: local function sleepingexonanimover(inst)`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:1732-1733 if in sleep.onenter: if fns ~= nil and fns.onsleep ~= nil then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:1745-1746 if in sleep.onexit: if not inst.sg.statemem.continuesleeping and inst.components.sleeper ~= nil and inst.components.sleeper:IsAsleep() then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:1748-1749 if in sleep.onexit: if fns ~= nil and fns.onexitsleep ~= nil then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:1760-1761 if in sleeping.onenter: if fns ~= nil and fns.onsleeping ~= nil then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:1773-1774 if in sleeping.onexit: if not inst.sg.statemem.continuesleeping and inst.components.sleeper ~= nil and inst.components.sleeper:IsAsleep() then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:1776-1777 if in sleeping.onexit: if fns ~= nil and fns.onexitsleeping ~= nil then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:1791-1792 if in wake.onenter: if inst.components.sleeper ~= nil and inst.components.sleeper:IsAsleep() then`　已移植共用状态，未验证此条件
- `stategraphs/commonstates.lua:1794-1795 if in wake.onenter: if fns ~= nil and fns.onwake ~= nil then`　不适用，本 SG 没有传入对应的可选参数
- `stategraphs/commonstates.lua:2102-2106 function onsink: local function onsink(inst, data)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2112-2123 function DoWashAshore: local function DoWashAshore(inst, skip_splash)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2135-2167 function sink.onenter: onenter = function(inst, data)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2173-2177 function function@2173: EventHandler("animover", function(inst)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2179-2185 function function@2179: EventHandler("on_washed_ashore", function(inst)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2188-2217 function sink.onexit: onexit = function(inst)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2224-2250 function washed_ashore.onenter: onenter = function(inst)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2256-2260 function function@2256: EventHandler("animqueueover", function(inst)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2263-2265 function washed_ashore.onexit: onexit = function(inst)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2274-2278 function onfallinvoid: local function onfallinvoid(inst, data)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2284-2300 function DoVoidFall: local function DoVoidFall(inst, skip_vfx)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2312-2342 function abyss_fall.onenter: onenter = function(inst, data)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2348-2352 function function@2348: EventHandler("animover", function(inst)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2354-2360 function function@2354: EventHandler("on_void_arrive", function(inst)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2363-2392 function abyss_fall.onexit: onexit = function(inst)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2399-2420 function abyss_drop.onenter: onenter = function(inst)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2426-2430 function function@2426: EventHandler("animqueueover", function(inst)`　已由 commonstates.ts 的共用状态移植
- `stategraphs/commonstates.lua:2433-2435 function abyss_drop.onexit: onexit = function(inst)`　已由 commonstates.ts 的共用状态移植
