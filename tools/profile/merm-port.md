# merm 录制与移植清单

范围：`merm` 的非技能树部分。入口是 `prefabs/merm.lua` 的 `MakeMerm("merm", assets, prefabs, common_common, common_master)`，状态图 `SGmerm`，脑 `brains/mermbrain.lua`；万圣夜的木乃伊改用 `brains/mummymermbrain.lua`。`mermguard`、`merm_shadow`、`merm_lunar` 及其守卫只核对共用逻辑，独有分支记为不适用。merm 没有皮肤（`skinprefabs.lua` 无条目），也没有 `SetParent` 子实体。

## 重跑

```bash
export DST_LUA_ROOT=/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts
pnpm extract:lua --prefab merm
for option in declarations replay unexecuted check; do pnpm extract:lua --prefab merm --"$option"; done
pnpm extract:lua --prefab merm --scaffold common_master --state-drafts
pnpm extract:lua --prefab merm --scaffold 'stategraphs/SGmerm.lua#State:idle' --state-drafts
# 每个声明函数（SG、brain、behaviours、commonstates、实例函数）的 scaffold
f=tools/profile/snapshots/merm.json
jq -r '.declarations.functions[].scaffold' "$f" | sort -u |
while read -r selector; do pnpm extract:lua --prefab merm --scaffold "$selector" --state-drafts; done
# 签名、参数、是否方法、引用位置
jq '.declarations.functions[] | {file,startLine,parameters,method,signature,referencedBy,calledBy,scaffold}' "$f"
# 回放中的函数调用：调用者、实参、返回值、tick、先后顺序
jq '.recordings[] | select(.replay) | {name:.scenario.name,calls:[.replay.operations|to_entries[]|select(.value.kind=="functionCall")]}' "$f"
```

[profile](merm-config.mjs)、[快照](snapshots/merm.json)、[schema](../../packages/prefab/src/generated/merm.schema.ts)。快照声明 383 个函数，`scaffold` 字段都可直接传给 `--scaffold`。

## 构造与回调场景

不带输入的场景只核对构造。fixture 步骤给 `components` 装上回答并直接调用源回调，它自己的字段写入不进快照。

| 场景 | 形态 | 步骤 |
| --- | --- | --- |
| client | 构造，种子 42 |  |
| master | 构造，种子 42 | save true；event ["timerdone",{"name":"facetime"}]；event ["timerdone",{"name":"contest_panic"}]；call ["DoCheer"]；task true；call ["DoDisapproval"]；task true；call ["OnPreLoad",{"wantstoteleport":true}]；call ["OnLoadPostPass"]；save true；event ["onattackother",{"ta |
| yotb | 构造，种子 43 |  |
| king | 构造，种子 44 |  |
| king-events | 构造，种子 45 | event ["onmermkingcreated_anywhere"]；task true；event ["onmermkingdestroyed_anywhere"]；task true；component ["health","SetCurrentHealth",0]；event ["onmermkingcreated_anywhere"]；task true；event ["onmermkingdestroyed_anywhere"]；task true |
| candidate | 构造，种子 46 | event ["oneat",{"food":"item:kelp:VEGGIE"}]；run ["sleeper","SetWakeTest","self"] |
| night | 构造，种子 47 | run ["sleeper","SetSleepTest","self"]；run ["sleeper","SetWakeTest","self"]；field ["trader","onrefuse","self","item:log:"] |
| mummy | 构造，种子 48 | currentAnimation idle_loop；call ["OnPreLoad",{"mummy":true}]；call ["OnLoadPostPass"]；save true |
| was-mummy | 构造，种子 49 | call ["OnPreLoad",{"mummy":true}]；save true |
| attacked | 构造，种子 50 | event ["attacked",{"attacker":"entity:character,_combat,_health:health,combat"}]；event ["attacked",{"attacker":"entity:character,_combat,_health:health,combat"}]；event ["attacked",{}]；event ["attacked",{"attacker":"entity:character,_combat,_health:health,comba |
| retarget | 构造，种子 51 |  |
| trade | 构造，种子 52 | run ["trader","SetAcceptTest","self","item:kelp:VEGGIE","entity:player,character,merm,playermerm:leader,follower"]；run ["trader","SetAcceptTest","self","item:kelp:VEGGIE","entity:character,_combat,_health:health,combat"]；run ["trader","SetAcceptTest","self","e |
| trade-king | 构造，种子 56 |  |
| trade-asleep | 构造，种子 57 | run ["trader","SetAcceptTest","self","item:kelp:VEGGIE","entity:player,character,merm,playermerm:leader,follower"] |
| run-home | 构造，种子 53 | event ["entitysleep"]；event ["stopfollowing",{"leader":"entity:player,character,merm,playermerm:leader,follower"}]；event ["entitysleep"]；event ["entitysleep"]；event ["entitywake"]；event ["entitysleep"]；task true；event ["loseloyalty",{"leader":"entity:player,ch |
| equip | 构造，种子 54 | event ["itemget",{"item":"equip:merm_tool:hands"}]；event ["equip",{"item":"equip:merm_tool:hands"}]；event ["newcombattarget",{}]；event ["droppedtarget",{}]；event ["droppedtarget",{}]；event ["unequip",{"item":"equip:merm_tool:hands"}] |
| leader | 构造，种子 55 | run ["follower","SetCanBeRollCalledFn","self","entity:player,character,merm,playermerm:leader,follower"]；run ["follower","SetCanBeRollCalledFn","self","entity:character,_combat,_health:health,combat"] |

存档字段：`wantstoteleport`（OnSave、OnPreLoad）和 `mummy`。万圣夜读到 `mummy` 时调用 `MakeMummyMerm`，`OnLoadPostPass` 再执行 `DropEquipped`；其他时候置 `wasmummy`，保存时仍写回 `mummy`。

## 回放场景

tick 相对回放起点（游戏 tick 300，每秒 30 tick），`math.random()` 默认固定为 0.5。`animationDone` 是场景给出的引擎信号，不是动画的真实时长。

| 场景 | 输入 | 状态 | 动画 | 缓冲动作 |
| --- | --- | --- | --- | --- |
| replay-idle | advance 120 | init@0，idle@0，idle@17，idle@34，idle@51，idle@68，walk_start@78 | Play idle_loop loop@0，Play walk_pre@78 |  |
| replay-funnyidle | advance 20；target enemy；advance 20；animationDone animover；advance 2 | init@0，idle@0，funnyidle@17，idle@41 | Play idle_loop loop@0，Play idle_angry@17，Play idle_loop loop@41 |  |
| replay-not-funny | advance 20 | init@0，idle@0，funnyidle@17，idle@17 | Play idle_loop loop@0 |  |
| replay-hungry | advance 20；animationDone animover；advance 2 | init@0，idle@0，funnyidle@17，idle@21 | Play idle_loop loop@0，Play hungry@17，Play idle_loop loop@21 |  |
| replay-walk | advance 1；locomotor ["WalkInDirection",0]；advance 2；animationDone animover；advance 24；locomotor ["Stop"]；advance 4；animationDone animqueueover；advance 2 | init@0，idle@0，walk_start@2，walk@4，walk@25，walk_stop@28，idle@32 | Play idle_loop loop@0，Play walk_pre@2，Play walk_loop loop@4，Play walk_loop loop@25，Play walk_pst@28，Play idle_loop loop@32 |  |
| replay-run | advance 1；locomotor ["RunInDirection",0]；advance 2；animationDone animover；advance 18；locomotor ["Stop"]；advance 4；animationDone animqueueover；advance 2 | init@0，idle@0，run_start@2，run@4，run@21，run_stop@22，idle@26 | Play idle_loop loop@0，Play run_pre@2，Play run_loop loop@4，Play run_loop loop@21，Play run_pst@22，Play idle_loop loop@26 |  |
| replay-combat | advance 50；animationDone animover；advance 60 | init@0，idle@0，idle@17，attack@18，idle@51，run_start@51，attack@110 | Play idle_loop loop@0，Play atk@18，Play idle_loop loop@51，Play run_pre@51，Play atk@110 |  |
| replay-king-peace | advance 40 | init@0，idle@0，idle@17，idle@34 | Play idle_loop loop@0 |  |
| replay-attacked | advance 1；fixture；event attacked；advance 4；event attacked；advance 10；animationDone animover；advance 2；event attacked；advance 2 | init@0，idle@0，hit@2，idle@16 | Play idle_loop loop@0，Play hit@2，Play idle_loop loop@16 |  |
| replay-keep-target | advance 1；target enemy；callback combat.keeptargetfn；moveTarget ["enemy",60,0,0]；callback combat.keeptargetfn | init@0，idle@0 | Play idle_loop loop@0 |  |
| replay-eat | advance 20；advance 27；animationDone animover；advance 2 | init@0，idle@0，eat@1，idle@48 | Play idle_loop loop@0，Play eat@1，Play idle_loop loop@48 | Intent EAT [{"target":"kelp"}]@1，Commit EAT ["kelp"]@12，Result EAT [true]@12 |
| replay-eat-scary | advance 12 | init@0，idle@0 | Play idle_loop loop@0 |  |
| replay-eat-gone | advance 1；bufferedAction {"name":"EAT","target":"kelp"}；advance 5；removeTarget kelp；advance 20；animationDone animover；advance 2 | init@0，idle@0，eat@1，idle@27 | Play idle_loop loop@0，Play eat@1，Play idle_loop loop@27 | Intent EAT [{"target":"kelp"}]@1，Commit EAT ["kelp"]@12，Result EAT [false]@12 |
| replay-pickup | advance 1；bufferedAction {"name":"PICKUP","target":"kelp"}；advance 12；animationDone animover；advance 2 | init@0，idle@0，pickup@1，idle@14 | Play idle_loop loop@0，Play pig_pickup@1，Play idle_loop loop@14 | Intent PICKUP [{"target":"kelp"}]@1，Commit PICKUP ["kelp"]@12，Result PICKUP [true]@12 |
| replay-eat-held | fixture；advance 20 | init@0，idle@0，eat@1 | Play idle_loop loop@0，Play eat@1 | Intent EAT [{"target":"kelp"}]@1，Commit EAT ["kelp"]@12，Result EAT [true]@12，Intent EAT [{"target":"kelp"}]@13 |
| replay-hammer | advance 1；fixture；bufferedAction {"name":"HAMMER","target":"work"}；advance 16；animationDone animover；advance 2 | init@0，idle@0，hammer@1，idle@18 | Play idle_loop loop@0，Play atk@1，Play idle_loop loop@18 | Intent HAMMER [{"target":"work"}]@1，Commit HAMMER ["work"]@15，Result HAMMER [true]@15 |
| replay-gohome | fixture；advance 14；animationDone animover；advance 2 | init@0，idle@0，gohome@1，gohome@7，gohome@13，idle@15 | Play idle_loop loop@0，Play pig_pickup@1，Play pig_pickup@7，Play pig_pickup@13，Play idle_loop loop@15 | Intent GOHOME [{"run":true,"target":"house"}]@1，Commit GOHOME ["house"]@6，Result GOHOME [true]@6，Intent GOHOME [{"run":true,"target":"house"}]@7，Commit GOHOME ["house"]@12，Result GOHOME [true]@12，Intent GOHOME [{"run":true,"target":"house"}]@13 |
| replay-gohome-last | fixture；advance 14 | init@0，idle@0 | Play idle_loop loop@0 |  |
| replay-gohome-night | fixture；advance 14 | init@0，idle@0 | Play idle_loop loop@0 |  |
| replay-home-fire | fixture；advance 14 | init@0，idle@0，run_start@2 | Play idle_loop loop@0，Play run_pre@2 |  |
| replay-throne | fixture；advance 10；animationDone animover；advance 4；animationDone animover；advance 4；fixture；advance 10；animationDone animover；advance 32；animationDone animover；advance 2 | init@0，idle@0，sitdown@2，idle_sit@11，idle_sit@15，getup@26，transform_to_king@29 | Play idle_loop loop@0，Play sit@2，Play sit_idle@11，Play sit_idle@15，Play getup@26，Play transform_to_king_pre@29 |  |
| replay-throne-player | advance 1；event onarrivedatthrone；advance 2；animationDone animover；advance 2；fixture；event onarrivedatthrone；advance 2；animationDone animover；advance 2；event getup；advance 2；animationDone animover；advance 2 | init@0，idle@0，sitdown@2，idle_sit@4，getup@6，idle@8，getup@10，idle@12 | Play idle_loop loop@0，Play sit@2，Play sit_idle@4，Play getup@6，Play idle_loop loop@8，Play getup@10，Play idle_loop loop@12 |  |
| replay-to-throne | fixture；advance 10 | init@0，idle@0，run_start@3 | Play idle_loop loop@0，Play run_pre@3 |  |
| replay-king-events | advance 1；event onmermkingcreated_anywhere；advance 12；animationDone animover；advance 2；event onmermkingdestroyed_anywhere；advance 2；animationDone animover；advance 2 | init@0，idle@0，buff@2，idle@14，debuff@16，idle@18 | Play idle_loop loop@0，Play buff@2，Play idle_loop loop@14，Play debuff@16，Play idle_loop loop@18 |  |
| replay-cheer | advance 1；instanceCall DoCheer；advance 17；animationDone animover；advance 2；instanceCall DoDisapproval；advance 17；animationDone animover；advance 2；event win_yotb；advance 2；animationDone animover；advance 2；goToState refuse；advance 2；animationDone animover；advance 2 | init@0，idle@0，cheer@16，idle@19，disapproval@35，idle@38，win_yotb@40，idle@42，refuse@43，idle@46 | Play idle_loop loop@0，Play buff@16，Play idle_loop loop@19，Play idle_scared@35，Play idle_loop loop@38，Play win@40，Play idle_loop loop@42，Play pig_reject@43，Play idle_loop loop@46 |  |
| replay-sleep | advance 1；event gotosleep；advance 2；animationDone animover；advance 40；event onwakeup；advance 2；animationDone animover；advance 2 | init@0，idle@0，sleep@2，sleeping@4，wake@44，idle@46 | Play idle_loop loop@0，Play sleep_pre@2，Play sleep_loop@4，Play sleep_pst@44，Play idle_loop loop@46 |  |
| replay-death | advance 1；event death；advance 32；animationDone animover；advance 2 | init@0，idle@0，death@2，corpse@34 | Play idle_loop loop@0，Play death@2 |  |
| replay-freeze | advance 1；event freeze；advance 4；event onthaw；advance 4；event unfreeze；advance 4；animationDone animover；advance 2 | init@0，idle@0，frozen@2，thaw@6，hit@10，idle@14 | Play idle_loop loop@0，Play frozen loop@2，Play frozen_loop_pst loop@6，Play hit@10，Play idle_loop loop@14 |  |
| replay-electrocute | advance 1；event electrocute；advance 40；animationDone animover；advance 10 | init@0，idle@0，electrocute@2，electrocute_pst@27，idle@42 | Play idle_loop loop@0，Play shock_loop loop@2，Play shock_pst@27，Play idle_loop loop@42 |  |
| replay-knockback | fixture；advance 1；event knockback；advance 40；animationDone animover；advance 2 | init@0，idle@0，knockback@2，idle@42 | Play idle_loop loop@0，Play smacked@2，Play idle_loop loop@42 |  |
| replay-follow | advance 20 | init@0，idle@0，run_start@2 | Play idle_loop loop@0，Play run_pre@2 |  |
| replay-face-leader | fixture；advance 20；event timerdone；advance 20 | init@0，idle@0，idle@17，idle@34 | Play idle_loop loop@0 |  |
| replay-backoff | advance 20 | init@0，idle@0，run_start@2 | Play idle_loop loop@0，Play run_pre@2 |  |
| replay-face-player | fixture；advance 20；moveTarget ["wurt",30,0,0]；advance 20 | init@0，idle@0，idle@17，idle@34 | Play idle_loop loop@0 |  |
| replay-trader | fixture；advance 24 | init@0，idle@0，idle@17 | Play idle_loop loop@0 |  |
| replay-healer | fixture；fixture；advance 24；fixture；advance 20 | init@0，idle@0，idle@17，idle@34 | Play idle_loop loop@0 |  |
| replay-chop | fixture；advance 30；animationDone animover；advance 5 | init@0，idle@0，chop@1，chop@16，idle@31，chop@32 | Play idle_loop loop@0，Play atk@1，Play atk@16，Play idle_loop loop@31，Play atk@32 | Intent CHOP [{"target":"work"}]@1，Commit CHOP ["work"]@15，Result CHOP [true]@15，Intent CHOP [{"target":"work"}]@16，Commit CHOP ["work"]@30，Result CHOP [true]@30，Intent CHOP [{"target":"work"}]@32 |
| replay-mine | fixture；advance 30；animationDone animover；advance 5 | init@0，idle@0，mine@1，mine@16，idle@31，mine@32 | Play idle_loop loop@0，Play atk@1，Play atk@16，Play idle_loop loop@31，Play atk@32 | Intent MINE [{"target":"work"}]@1，Commit MINE ["work"]@15，Result MINE [true]@15，Intent MINE [{"target":"work"}]@16，Commit MINE ["work"]@30，Result MINE [true]@30，Intent MINE [{"target":"work"}]@32 |
| replay-scared | advance 2；event epicscare；advance 110 | init@0，idle@0，run_start@10 | Play idle_loop loop@0，Play run_pre@10 |  |
| replay-fire | advance 2；componentField ["health","takingfiredamage",true]；advance 20 | init@0，idle@0，run_start@10 | Play idle_loop loop@0，Play run_pre@10 |  |
| replay-contest | fixture；advance 16；fixture；advance 16；animationDone animover；fixture；advance 24；animationDone animover；fixture；advance 12 | init@0，idle@0，idle@17，pickup@17，idle@33，chop@37，idle@57，run_start@60 | Play idle_loop loop@0，Play pig_pickup@17，Play idle_loop loop@33，Play atk@37，Play idle_loop loop@57，Play run_pre@60 | Intent PICKUP [{"run":true,"target":"prize"}]@17，Commit PICKUP ["prize"]@28，Result PICKUP [true]@28，Intent MARK [{"run":true,"target":"post"}]@37，Commit MARK ["post"]@51，Result MARK [true]@51 |
| replay-mummy | fixture；advance 110；animationDone animover；advance 30；animationDone animover；advance 60 | init@0，idle@0，hn_walk_start@3，hn_walk@111，hn_walk@167 | Play idle_loop loop@0，Play halloween_walk_pre@3，Play halloween_walk_loop loop@111 |  |
| replay-mummy-attack | fixture；advance 1；target enemy；event doattack；advance 28；animationDone animqueueover；advance 2；locomotor ["WalkInDirection",0]；advance 8；animationDone animover；advance 60；locomotor ["Stop"]；advance 4；animationDone animover；advance 2；locomotor ["RunInDirection",0]；advance 14；animationDone animover；ad | init@0，idle@0，hn_attack@2，idle@30，hn_walk_start@32，hn_walk@40，hn_walk@96，hn_walk_stop@100，idle@104，hn_run_start@106，hn_run@120，hn_run@137，hn_run@154 | Play idle_loop loop@0，Play were_atk_pre@2，Push were_atk@2，Push halloween_atk_pst@2，Play halloween_idle_loop loop@30，Play halloween_walk_pre@32，Play halloween_walk_loop loop@40，Play halloween_walk_pst@100，Play halloween_idle_loop loop@104，Play halloween_run_pre@106，Play were_run_loop loop@120 |  |
| replay-mummy-lunge | fixture；advance 1；goToState hn_attack；advance 13；goToState idle；advance 2；locomotor ["WalkInDirection",0]；advance 8；locomotor ["RunInDirection",0]；advance 4 | init@0，idle@0，hn_attack@1，idle@14，hn_walk_start@17，hn_run_start@25 | Play idle_loop loop@0，Play were_atk_pre@1，Push were_atk@1，Push halloween_atk_pst@1，Play halloween_idle_loop loop@14，Play halloween_walk_pre@17，Play halloween_run_pre@25 |  |

- 木乃伊场景在构造阶段调用 `OnPreLoad`。源码是在已经进入 idle 的图上调用 `MakeMummyMerm`，而回放会新建图，所以先清掉 `inst.mummy`，回放开始后再设回；构造写入的 `sg.mem` 由录制器带到新图。
- `replay-eat-held` 在提交后再次发起 EAT，是因为 `FindItem` 的回答固定，食物没有从物品栏移走。
- `replay-gohome` 每次提交后重新发起 GOHOME，是因为 `GoHome` 的替身不移除鱼人。

## 动画

schema 的 `clips` 取自 pigman bank 的 13 个包，四朝向审计通过。

- `werepig_basic.zip` 不在 merm.lua 的资源表里，但 `hn_run` 播放其中的 `were_run_loop`；原版靠 pigman.lua 把它载入同一个 bank。TS 必须显式声明这个包。
- `clipsNotInBank`：`merm_mutation_front`、`merm_mutation_back`（SGmerm.lua:1348），在 `corpses_defs.lua:449` 为尸体声明的 `merm_transformation.zip` 中，属于月亮变异，不适用。
- `dynamicClips`：`idle` 的 `pushanim`（SGmerm.lua:220，SGmerm 内没有传字符串的调用），其余来自 `AddSinkAndWashAshoreStates`、`AddVoidFallStates`、`AddCorpseStates` 的参数。

导入时按当前源更新了 `ds_pig_basic.zip` 和 `ds_pig_actions.zip`，pigman 共用这两个包；clip 名、朝向和帧数不变，pigman 的 `--check` 通过。

## 缺失接口

- `TheWorld.Map:GetVirtualRoomSetNameAtPoint`（componentutil.lua:1413，击退时调用）：录制器没有，场景用 fixture 回答 nil。
- 电围栏（behaviours/avoidelectricfence.lua）、跳船、落水、坠入虚空、寄生体复活：没有引擎适配，未回放。

## prefab 未执行

- 范围内，attacked 场景有 6 个帮手，已在第 5 个停止；`if … then break end` 编译成一次条件跳转，行覆盖看不到 — `prefabs/merm.lua:175-176 if in OnAttackedByDecidRoot: if num_helpers >= max_target_shares then`
- 范围内，ShareTarget 的谓词，由组件调用，录制器的 ShareTarget 只记录实参；replay-attacked 直接调用了它们 — `prefabs/merm.lua:182-184 function IsNonPlayerMerm: local function IsNonPlayerMerm(this)`
- 范围内，ShareTarget 的谓词，由组件调用，录制器的 ShareTarget 只记录实参；replay-attacked 直接调用了它们 — `prefabs/merm.lua:186-188 function IsHost: local function IsHost(dude)`
- 不适用，attackdodged 只来自技能树的王冠增益（mermking_gear_buffs.lua） — `prefabs/merm.lua:231-235 function OnAttackDodged: local function OnAttackDodged(inst, attacker)`
- 范围内，trade-king 场景已把名额降到 1 触发；同上，行覆盖看不到 `break` — `prefabs/merm.lua:285-286 if in GetOtherMerms: if merms_count >= maxcount then`
- 范围内，trade-king 场景已把名额降到 1 触发；同上，行覆盖看不到 `break` — `prefabs/merm.lua:293-294 if in GetOtherMerms: if merms_count >= maxcount then`
- 范围内，另一只鱼人没有 follower，或给予者没有 leader，或自己是王位候选时不欢呼 — `prefabs/merm.lua:357-358 else in dohiremerms: else`
- 范围内，SG 处于 busy 时拒绝；构造录制没有真实 SG 状态 — `prefabs/merm.lua:377-382 elseif in IsAbleToAccept: elseif inst.sg ~= nil and inst.sg:HasStateTag("busy") then`
- 不适用，mermguard 专属 — `prefabs/merm.lua:389-390 if in ShouldAcceptItem: if inst.king ~= nil and inst:HasTag("mermguard") then`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:400-401 if in ShouldAcceptItem: if inst:HasTag("lunarminion") and (skilltreeupdater and not skilltreeupdater:IsActivated("wurt_lunar_allegiance_1")) then`
- 不适用，技能树暗影阵营 — `prefabs/merm.lua:402-403 elseif in ShouldAcceptItem: elseif inst:HasTag("shadowminion") and (skilltreeupdater and not skilltreeupdater:IsActivated("wurt_shadow_allegiance_1")) then`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:407-411 if in ShouldAcceptItem: if skilltreeupdater ~= nil and skilltreeupdater:IsActivated("wurt_lunar_allegiance_1") and`
- 不适用，mermguard 专属 — `prefabs/merm.lua:480-481 if in UpdateDamageAndHealth: if isguard then`
- 不适用，技能树 — `prefabs/merm.lua:486-487 if in UpdateDamageAndHealth: if inst.components.planardamage ~= nil then`
- 不适用，mermguard 专属 — `prefabs/merm.lua:496-497 if in UpdateDamageAndHealth: if isguard then`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:503-504 if in UpdateDamageAndHealth: if inst:HasTag("lunarminion") then`
- 不适用，技能树的位面增益外观 — `prefabs/merm.lua:514-515 if in UpdateRoyalStatus: if inst.updateeyebuild then`
- 不适用，mermguard 专属 — `prefabs/merm.lua:537-550 function RoyalGuardUpgrade: local function RoyalGuardUpgrade(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:552-565 function RoyalGuardDowngrade: local function RoyalGuardDowngrade(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:583-585 function ShouldGuardSleep: local function ShouldGuardSleep(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:587-589 function ShouldGuardWakeUp: local function ShouldGuardWakeUp(inst)`
- 不适用，技能树暗影阵营 — `prefabs/merm.lua:681-708 function spawn_shadow_merm: local function spawn_shadow_merm(inst)`
- 不适用，技能树暗影阵营 — `prefabs/merm.lua:730-736 if in TestForShadowDeath: if not inst:HasTag("shadowminion") and`
- 不适用，mermguard 专属 — `prefabs/merm.lua:773-777 if in itemget: if inst:HasTag("mermguard") then`
- 不适用，技能树暗影阵营 — `prefabs/merm.lua:781-787 function ShadowMerm_OnItemEquipped: local function ShadowMerm_OnItemEquipped(inst, data)`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:789-795 function DoThorns: local function DoThorns(inst)`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:797-832 function DoLunarMutation: local function DoLunarMutation(inst)`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:834-867 function DoLunarRevert: local function DoLunarRevert(inst)`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:870-872 if in TestForLunarMutation: if item:HasTag("moonglass_piece") then`
- 不适用，技能树的位面增益外观 — `prefabs/merm.lua:894-923 function CreateFlameFx: local function CreateFlameFx(parent)`
- 不适用，技能树的位面增益外观 — `prefabs/merm.lua:942-959 function updateeyebuild: local function updateeyebuild(inst)`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:964-965 if in CanBeRollCalledFn: if inst:HasTag("lunarminion") then`
- 不适用，技能树暗影阵营 — `prefabs/merm.lua:966-967 elseif in CanBeRollCalledFn: elseif inst:HasTag("shadowminion") then`
- 不适用，mermguard 专属 — `prefabs/merm.lua:970-972 if in CanBeRollCalledFn: if inst:HasTag("mermguard") then`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:1011-1014 if in LoadCorpseData: if inst:HasTag("lunarminion") and skilltreeupdater and skilltreeupdater:IsActivated("wurt_lunar_allegiance_1") then`
- 不适用，data.unliving 由其他 prefab 传给 MakeMerm — `prefabs/merm.lua:1175-1177 if in fn: if data and data.unliving then`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1200-1202 function no_holes: local function no_holes(pt)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1205-1212 function guard_common: local function guard_common(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1214-1217 function on_mermking_created_upgrade_guard: local function on_mermking_created_upgrade_guard(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1218-1220 function guard_on_mermking_created_anywhere: local function guard_on_mermking_created_anywhere(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1222-1225 function on_mermking_destroyed_downgrade_guard: local function on_mermking_destroyed_downgrade_guard(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1226-1228 function guard_on_mermking_destroyed_anywhere: local function guard_on_mermking_destroyed_anywhere(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1230-1239 function on_guard_initialize: local function on_guard_initialize(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1241-1252 function Guard_ShouldWaitForHelp: local function Guard_ShouldWaitForHelp(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1254-1259 function Guard_CanTripleAttack: local function Guard_CanTripleAttack(inst)`
- 行内条件，行覆盖无法区分；技能树的 OnAttackOther — `prefabs/merm.lua:1263 if in OnAttackOther (indeterminate): if not victim then return end`
- 行内条件，行覆盖无法区分；技能树的 OnAttackOther — `prefabs/merm.lua:1266 if in OnAttackOther (indeterminate): if not leader then return end`
- 不适用，技能树暗影阵营 — `prefabs/merm.lua:1271-1286 if in OnAttackOther: if leader_has_shadow_terrain_skill and TryLuckRoll(leader, TUNING.WURT_TERRAFORMING_SHADOW_PROCCHANCE, LuckFormulas.ShadowTentacleSpawn) then`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1290-1330 function guard_master: local function guard_master(inst)`
- 不适用，技能树的位面增益外观 — `prefabs/merm.lua:1503-1513 function AddEyeSpecialEffect: local function AddEyeSpecialEffect(inst)`
- 不适用，技能树的位面增益外观 — `prefabs/merm.lua:1515-1522 function RemoveEyeSpecialEffect: local function RemoveEyeSpecialEffect(inst)`
- 不适用，技能树的位面增益外观 — `prefabs/merm.lua:1524-1530 function planarbuffed_changed: local function planarbuffed_changed(inst)`
- 不适用，技能树暗影阵营 — `prefabs/merm.lua:1532-1537 function ShadowMerm_OnLoseLoyalty: local function ShadowMerm_OnLoseLoyalty(inst, data)`
- 不适用，技能树暗影阵营 — `prefabs/merm.lua:1539-1546 function CLIENT_ShadowMerm_OnEquipsChanged: local function CLIENT_ShadowMerm_OnEquipsChanged(inst)`
- 不适用，技能树暗影阵营 — `prefabs/merm.lua:1548-1575 function shadow_merm_common: local function shadow_merm_common(inst)`
- 不适用，技能树暗影阵营 — `prefabs/merm.lua:1577-1582 function OnChangedLeaderShadow: local function OnChangedLeaderShadow(inst, new_leader, prev_leader)`
- 不适用，技能树暗影阵营 — `prefabs/merm.lua:1584-1621 function shadow_merm_master: local function shadow_merm_master(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1623-1648 function shadow_mermguard_common: local function shadow_mermguard_common(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1650-1677 function shadow_mermguard_master: local function shadow_mermguard_master(inst)`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:1682-1687 function OnChangedLeaderLunar: local function OnChangedLeaderLunar(inst, new_leader, prev_leader)`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:1689-1702 function lunar_merm_common: local function lunar_merm_common(inst)`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:1704-1730 function lunar_merm_master: local function lunar_merm_master(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1732-1745 function lunar_mermguard_common: local function lunar_mermguard_common(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1747-1773 function lunar_mermguard_master: local function lunar_mermguard_master(inst)`
- 不适用，技能树暗影阵营 — `prefabs/merm.lua:681-708 function spawn_shadow_merm: local function spawn_shadow_merm(inst)`
- 不适用，技能树暗影阵营 — `prefabs/merm.lua:730-736 if in TestForShadowDeath: if not inst:HasTag("shadowminion") and`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:789-795 function DoThorns: local function DoThorns(inst)`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:797-832 function DoLunarMutation: local function DoLunarMutation(inst)`
- 不适用，技能树月亮阵营 — `prefabs/merm.lua:870-872 if in TestForLunarMutation: if item:HasTag("moonglass_piece") then`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1241-1252 function Guard_ShouldWaitForHelp: local function Guard_ShouldWaitForHelp(inst)`
- 不适用，mermguard 专属 — `prefabs/merm.lua:1254-1259 function Guard_CanTripleAttack: local function Guard_CanTripleAttack(inst)`

## SGmerm 未执行

- 不适用，mermguard 专属 — `stategraphs/SGmerm.lua:14-23 if in GetIdleAnim: if (`
- 范围内，带电攻击；电击状态由 replay-electrocute 覆盖 — `stategraphs/SGmerm.lua:107-108 if in function@105: if CommonHandlers.TryElectrocuteOnAttacked(inst, data) then`
- 不适用，dodge_attack（技能树王冠增益） — `stategraphs/SGmerm.lua:118-122 function function@118: EventHandler("attackdodged", function(inst, attacker)`
- 范围内，未回放；填写时按 scaffold 核对 — `stategraphs/SGmerm.lua:125-126 if in function@124: if inst.components.health and inst.components.health:IsDead() then`
- 范围内，未回放；填写时按 scaffold 核对 — `stategraphs/SGmerm.lua:138-139 elseif in function@124: elseif not inst.sg:HasStateTag("gettingup") then`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:153-155 function function@153: EventHandler("mutated", function(inst,data)`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:156-158 function function@156: EventHandler("demutated", function(inst,data)`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:176-180 function function@176: EventHandler("merm_lunar_revive", function(inst)`
- 不适用，工具棚和军械库是技能树建筑 — `stategraphs/SGmerm.lua:182-186 function function@182: EventHandler("merm_use_building", function(inst,data)`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:188-190 function function@188: EventHandler("shadowmerm_spawn", function(inst,data)`
- 范围内，未回放；填写时按 scaffold 核对 — `stategraphs/SGmerm.lua:218-222 if in idle.onenter: if pushanim then`
- 范围内，未回放；填写时按 scaffold 核对 — `stategraphs/SGmerm.lua:240-244 function function@240: EventHandler("animqueueover", function(inst)`
- 不适用，mermguard 专属 — `stategraphs/SGmerm.lua:259-260 elseif in funnyidle.onenter: elseif inst:HasTag("guard") then`
- 不适用，mermguard 专属 — `stategraphs/SGmerm.lua:437-438 if in buff.onenter: if inst:HasTag("guard") then`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:560-565 function revive_lunar.onenter: onenter = function(inst)`
- 不适用，工具棚和军械库是技能树建筑 — `stategraphs/SGmerm.lua:577-580 function use_tool.onenter: onenter = function(inst)`
- 不适用，工具棚和军械库是技能树建筑 — `stategraphs/SGmerm.lua:584-611 function function@584: TimeEvent(14 * FRAMES, function(inst)`
- 不适用，工具棚和军械库是技能树建筑 — `stategraphs/SGmerm.lua:624-630 function use_building.onenter: onenter = function(inst, data)`
- 不适用，工具棚和军械库是技能树建筑 — `stategraphs/SGmerm.lua:634-638 function function@634: TimeEvent(13 * FRAMES, function(inst)`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:651-664 function shadow_spawn.onenter: onenter = function(inst, data)`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:666-671 function shadow_spawn.onexit: onexit = function(inst)`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:675-682 function function@675: TimeEvent(14 * FRAMES, function(inst)`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:695-701 function shadow_loyaltyover.onenter: onenter = function(inst, data)`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:703 function shadow_loyaltyover.onexit: onexit = function(inst) inst:Remove() end,`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:707-714 function function@707: FrameEvent(14, function(inst)`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:715-717 function function@715: FrameEvent(15, function(inst)`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:722 function function@722: EventHandler("animover", function(inst) inst:Remove() end),`
- 不适用，mermguard 专属 — `stategraphs/SGmerm.lua:730-742 function tri_attack.onenter: onenter = function(inst)`
- 不适用，mermguard 专属 — `stategraphs/SGmerm.lua:746-750 function function@746: FrameEvent(12, function(inst)`
- 不适用，mermguard 专属 — `stategraphs/SGmerm.lua:751-755 function function@751: FrameEvent(18, function(inst)`
- 不适用，mermguard 专属 — `stategraphs/SGmerm.lua:756-760 function function@756: FrameEvent(31, function(inst)`
- 不适用，mermguard 专属 — `stategraphs/SGmerm.lua:761-764 function function@761: FrameEvent(43, function(inst)`
- 不适用，mermguard 专属 — `stategraphs/SGmerm.lua:772-774 function tri_attack.onexit: onexit = function(inst)`
- 不适用，dodge_attack（技能树王冠增益） — `stategraphs/SGmerm.lua:781-794 function dodge_attack.onenter: onenter = function(inst, attacker)`
- 不适用，dodge_attack（技能树王冠增益） — `stategraphs/SGmerm.lua:798-805 function function@798: FrameEvent(6, function(inst)`
- 不适用，dodge_attack（技能树王冠增益） — `stategraphs/SGmerm.lua:806-814 function function@806: FrameEvent(16, function(inst)`
- 不适用，dodge_attack（技能树王冠增益） — `stategraphs/SGmerm.lua:815-818 function function@815: CommonHandlers.OnNoSleepTimeEvent(22 * FRAMES, function(inst)`
- 不适用，dodge_attack（技能树王冠增益） — `stategraphs/SGmerm.lua:823-827 function function@823: EventHandler("animqueueover", function(inst)`
- 不适用，dodge_attack（技能树王冠增益） — `stategraphs/SGmerm.lua:830-837 function dodge_attack.onexit: onexit = function(inst)`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:844-847 function hit_shadow.onenter: onenter = function(inst)`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:851-868 function function@851: FrameEvent(12, function(inst)`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:873-890 function function@873: EventHandler("animover", function(inst)`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:898-902 function appear.onenter: onenter = function(inst)`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:920-934 function lunar_transform.onenter: onenter = function(inst, data)`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:938 function function@938: FrameEvent(30, function(inst) inst.AnimState:SetBuild(inst.sg.statemem.newbuild) end),`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:939 function function@939: FrameEvent(32, function(inst) inst.AnimState:SetBuild(inst.sg.statemem.oldbuild) end),`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:940 function function@940: FrameEvent(35, function(inst) inst.AnimState:SetBuild(inst.sg.statemem.newbuild) end),`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:941 function function@941: FrameEvent(40, function(inst) inst.AnimState:SetBuild(inst.sg.statemem.oldbuild) end),`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:942 function function@942: FrameEvent(44, function(inst) inst.AnimState:SetBuild(inst.sg.statemem.newbuild) end),`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:945-947 function lunar_transform.onexit: onexit = function(inst)`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:951 function function@951: EventHandler("animover", function(inst) inst.sg:GoToState("idle") end)`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:959-973 function lunar_revert.onenter: onenter = function(inst, data)`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:976 function function@976: FrameEvent(15, function(inst) inst.AnimState:SetBuild(inst.sg.statemem.newbuild) end),`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:977 function function@977: FrameEvent(17, function(inst) inst.AnimState:SetBuild(inst.sg.statemem.oldbuild) end),`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:978 function function@978: FrameEvent(20, function(inst) inst.AnimState:SetBuild(inst.sg.statemem.newbuild) end),`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:979 function function@979: FrameEvent(25, function(inst) inst.AnimState:SetBuild(inst.sg.statemem.oldbuild) end),`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:980 function function@980: FrameEvent(29, function(inst) inst.AnimState:SetBuild(inst.sg.statemem.newbuild) end),`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:982-984 function lunar_revert.onexit: onexit = function(inst)`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:988 function function@988: EventHandler("animover", function(inst) inst.sg:GoToState("idle") end)`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:1043-1044 if in function@1042: if inst:HasTag("lunarminion") then`
- 不适用，技能树暗影阵营 — `stategraphs/SGmerm.lua:1079-1080 if in function@1078: if inst.shadowthrall_parasite_hosted_death and TheWorld.components.shadowparasitemanager then`
- 范围内，未回放；填写时按 scaffold 核对 — `stategraphs/SGmerm.lua:1256-1257 else in hn_attack.onenter: else`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:1360 function function@1360: FrameEvent(38, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.attack) end),`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:1361 function function@1361: FrameEvent(57, function(inst) inst.SoundEmitter:PlaySound(inst.sounds.attack) end),`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:1363-1366 function function@1363: FrameEvent(25, function(inst)`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:1374-1379 function mutate_createmutant: mutate_createmutant = function(corpse, mutant)`
- 不适用，技能树月亮阵营 — `stategraphs/SGmerm.lua:1381-1384 function mutatepst_onenter: mutatepst_onenter = function(inst)`

## mermbrain 未执行

- 范围内，未回放；填写时按 scaffold 核对 — `brains/mermbrain.lua:48-49 elseif in GetHealerFn: elseif v.components.playercontroller then`
- 范围内，未回放；填写时按 scaffold 核对 — `brains/mermbrain.lua:63-65 elseif in KeepHealerFn: elseif target.components.playercontroller then`
- 范围内，未回放；填写时按 scaffold 核对 — `brains/mermbrain.lua:117-118 if in EatFoodAction: if inst.sg:HasStateTag("waking") then`
- 范围内，未回放；填写时按 scaffold 核对 — `brains/mermbrain.lua:163-164 if in ShouldGoToThrone: if not mermkingmanager then`
- 不适用，工具和工具棚由技能树提供 — `brains/mermbrain.lua:196-197 if in NeedsTool: if tool ~= nil then`
- 不适用，工具和工具棚由技能树提供 — `brains/mermbrain.lua:202-203 if in NeedsTool: if tool ~= nil then`
- 不适用，工具和工具棚由技能树提供 — `brains/mermbrain.lua:222-231 loop in GetClosestToolShed: for _, ent in ipairs(ents) do`
- 不适用，工具和工具棚由技能树提供 — `brains/mermbrain.lua:237-245 function GetClosestToolShedPosition: local function GetClosestToolShedPosition(inst, dist)`
- 不适用，工具和工具棚由技能树提供 — `brains/mermbrain.lua:248-249 if in NeedsToolAndFoundTool: if not NeedsTool(inst) then`
- 不适用，工具和工具棚由技能树提供 — `brains/mermbrain.lua:255-265 function CollectTool: local function CollectTool(inst)`
- 不适用，工具和工具棚由技能树提供 — `brains/mermbrain.lua:282-287 loop in PickupTool: for _, ent in ipairs(ents) do`
- 范围内，未回放；填写时按 scaffold 核对 — `brains/mermbrain.lua:303-304 if in GoHomeAction: if inst.components.combat.target ~= nil then`
- 不适用，供奉盆是技能树建筑 — `brains/mermbrain.lua:390-395 loop in shouldanswercall: for _, pot in ipairs(pots) do`
- 不适用，供奉盆是技能树建筑 — `brains/mermbrain.lua:399-405 function Getcalledofferingpot: local function Getcalledofferingpot(inst)`
- 不适用，供奉盆是技能树建筑 — `brains/mermbrain.lua:407-411 function answercall: local function answercall(inst)`

## 共用 behaviours 与 braincommon 未执行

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
behaviours/chattynode.lua:47-63 if in ChattyNode:Visit: if type(self.chatlines) == "function" then
behaviours/chattynode.lua:64-72 elseif in ChattyNode:Visit: elseif type(self.chatlines) == "table" then
behaviours/doaction.lua:11-13 function DoAction:OnFail: function DoAction:OnFail()
behaviours/doaction.lua:27-31 function DoAction:Visit: action:AddFailAction(function()
behaviours/doaction.lua:46-47 if in DoAction:Visit: if self.timeout and (GetTime() - self.time > self.timeout) then
behaviours/faceentity.lua:36-37 if in FaceEntity:Visit: if self.customalert and self.inst.sg.currentstate.name ~= self.customalert then
behaviours/faceentity.lua:38-39 elseif in FaceEntity:Visit: elseif self.inst.sg:HasState("alert") and self.inst.sg.currentstate.name ~= "alert" then
behaviours/faceentity.lua:43-45 if in FaceEntity:Visit: if self.timeout ~= nil and GetTime() - self.starttime > self.timeout then
behaviours/follow.lua:6-8 if in Follow._ctor: if type(min_dist) == "function" then
behaviours/follow.lua:13-15 if in Follow._ctor: if type(max_dist) == "function" then
behaviours/follow.lua:23-24 else in Follow._ctor: else
behaviours/follow.lua:27-29 if in Follow._ctor: if type(canrun) == "function" then
behaviours/follow.lua:46-47 if in Follow:EvaluateDistances: if self.min_dist_fn ~= nil then
behaviours/follow.lua:49-50 if in Follow:EvaluateDistances: if self.max_dist_fn ~= nil then
behaviours/follow.lua:57-63 function Follow:DBString: function Follow:DBString()
behaviours/follow.lua:76-77 if in Follow:AreDifferentPlatforms: if self.inst.components.locomotor.allow_platform_hopping then
behaviours/follow.lua:108-109 if in Follow:Visit: if wasrunning then
behaviours/follow.lua:114-115 if in Follow:Visit: if wasrunning then
behaviours/follow.lua:121-128 if in Follow:Visit: if self.currenttarget == nil
behaviours/follow.lua:138-140 if in Follow:Visit: if not different_platforms and dist_sq < self.target_dist * self.target_dist then
behaviours/follow.lua:145-146 if in Follow:Visit: if different_platforms then
behaviours/follow.lua:149-150 if in Follow:Visit: if self.canrunfn then
behaviours/follow.lua:154-155 else in Follow:Visit: else
behaviours/follow.lua:161-163 if in Follow:Visit: if dist_sq > self.target_dist * self.target_dist then
behaviours/follow.lua:167-168 if in Follow:Visit: if self.canrunfn then
behaviours/follow.lua:172-173 else in Follow:Visit: else
behaviours/leash.lua:12-13 if in Leash:Visit: if not self:GetHomePos() then
behaviours/leash.lua:25-26 else in Leash:Visit: else
behaviours/leash.lua:31-33 function Leash:DBString: function Leash:DBString()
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
behaviours/wander.lua:50-51 if in Wander:Visit: if not self.walking and self:IsFarFromHome() then
behaviours/wander.lua:57-58 else in Wander:Visit: else
behaviours/wander.lua:64-65 if in Wander:Visit: if not self.inst.components.locomotor:WantsToMoveForward() then
behaviours/wander.lua:72-74 function tostring_float: local function tostring_float(f)
behaviours/wander.lua:76-84 function Wander:DBString: function Wander:DBString()
behaviours/wander.lua:100-103 function Wander:GetMaxDistSq: function Wander:GetMaxDistSq()
behaviours/wander.lua:116-119 if in Wander:PickNewDirection: if self.far_from_home then
behaviours/wander.lua:127-129 if in Wander:PickNewDirection: if self.setdirectionFn then
behaviours/wander.lua:138-147 if in Wander:PickNewDirection: if self.inst.components.locomotor:IsAquatic() then
behaviours/wander.lua:150-154 if in Wander:PickNewDirection: if self.ignore_walls then
behaviours/wander.lua:160-165 if in Wander:PickNewDirection: if not check_angle then
behaviours/wander.lua:172-174 if in Wander:PickNewDirection: if self.setdirectionFn then
behaviours/wander.lua:186-187 else in Wander:PickNewDirection: else
behaviours/wander.lua:196-200 function Wander:HoldPosition: function Wander:HoldPosition()
brains/braincommon.lua:172-177 function PanicWhenScared: panicscarednode.OnStop = function()
brains/braincommon.lua:437-438 else in NodeAssistLeaderDoAction: else
```

## commonstates 与 stategraph 未执行

```text
stategraph.lua:204-206 function function@204: return TimeEvent(frame * FRAMES, function(inst)
stategraphs/commonstates.lua:8-9 if in ClearStatusAilments: if inst.components.freezable and inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:11-12 if in ClearStatusAilments: if inst.components.pinnable and inst.components.pinnable:IsStuck() then
stategraphs/commonstates.lua:34-39 if in onsleep: if fallingreason ~= nil and inst.sg:HasStateTag("jumping") then
stategraphs/commonstates.lua:145-155 function electrocute_recovery_delay: local function electrocute_recovery_delay(inst)
stategraphs/commonstates.lua:166-174 if in update_electrocute_recovery_delay: if inst._electrocute_resist then
stategraphs/commonstates.lua:175-176 elseif in update_electrocute_recovery_delay: elseif inst:HasTag("epic") then
stategraphs/commonstates.lua:240-241 if in try_goto_electrocute_state: if inst:HasTag("creaturecorpse") and inst.sg:HasState("corpse_hit") then
stategraphs/commonstates.lua:252-253 elseif in try_goto_electrocute_state: elseif inst.sg:HasState("hit") then
stategraphs/commonstates.lua:254-255 else in try_goto_electrocute_state: else
stategraphs/commonstates.lua:259-271 if in try_goto_electrocute_state: if state ~= "electrocute" then
stategraphs/commonstates.lua:273-274 if in try_goto_electrocute_state: if ongotostatefn then
stategraphs/commonstates.lua:375-376 if in ondeath: if use_corpse_state then
stategraphs/commonstates.lua:467-468 if in onenter: if fns ~= nil and fns.onenter ~= nil then
stategraphs/commonstates.lua:503-504 if in onenter: if fns ~= nil and fns.onenter ~= nil then
stategraphs/commonstates.lua:584-585 if in run_start.onenter: if fns ~= nil and fns.startonenter ~= nil then -- this has to run before RunForward so that startonenter has a chance to update the run speed
stategraphs/commonstates.lua:587-588 if in run_start.onenter: if delaystart then
stategraphs/commonstates.lua:612-613 if in run.onenter: if fns ~= nil and fns.runonenter ~= nil then
stategraphs/commonstates.lua:638-639 if in run_stop.onenter: if fns ~= nil and fns.endonenter ~= nil then
stategraphs/commonstates.lua:642-643 if in run_stop.onenter: if softstop == true or (type(softstop) == "function" and softstop(inst)) then
stategraphs/commonstates.lua:684-685 if in walk_start.onenter: if fns ~= nil and fns.startonenter ~= nil then -- this has to run before WalkForward so that startonenter has a chance to update the walk speed
stategraphs/commonstates.lua:687-688 if in walk_start.onenter: if delaystart then
stategraphs/commonstates.lua:712-713 if in walk.onenter: if fns ~= nil and fns.walkonenter ~= nil then
stategraphs/commonstates.lua:738-739 if in walk_stop.onenter: if fns ~= nil and fns.endonenter ~= nil then
stategraphs/commonstates.lua:742-743 if in walk_stop.onenter: if softstop == true or (type(softstop) == "function" and softstop(inst)) then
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
stategraphs/commonstates.lua:1256-1257 if in wake.onenter: if fns ~= nil and fns.onwake ~= nil then
stategraphs/commonstates.lua:1294-1295 if in onenterfrozenpst: if inst.components.freezable == nil then
stategraphs/commonstates.lua:1296-1297 elseif in onenterfrozenpst: elseif inst.components.freezable:IsThawing() then
stategraphs/commonstates.lua:1298-1299 elseif in onenterfrozenpst: elseif not inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:1309-1310 if in onexitfrozen: if not inst.sg.statemem.thawing then
stategraphs/commonstates.lua:1328-1329 if in onenterthawpst: if inst.components.freezable == nil or not inst.components.freezable:IsFrozen() then
stategraphs/commonstates.lua:1540-1541 if in electrocute.onenter: if fns and fns.loop_onenter then
stategraphs/commonstates.lua:1557-1562 if in electrocute.onexit: if inst.sg.mem.burn_on_electrocute then
stategraphs/commonstates.lua:1564-1565 if in electrocute.onexit: if fns and fns.loop_onexit then
stategraphs/commonstates.lua:1582-1583 if in electrocute_pst.onenter: if fns and fns.pst_onenter then
stategraphs/commonstates.lua:1665-1675 function function@1665: return EventHandler("animover", function(inst)
stategraphs/commonstates.lua:1693-1699 function function@1693: return TimeEvent(t, function(inst)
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
stategraphs/commonstates.lua:2524-2530 function DoCorpseErode: local function DoCorpseErode(inst)
stategraphs/commonstates.lua:2532-2550 function TryReplaceWithCorpsePrefab: local function TryReplaceWithCorpsePrefab(inst)
stategraphs/commonstates.lua:2557-2558 if in corpse.onenter: if fns and fns.corpseonenter then
stategraphs/commonstates.lua:2568-2570 if in corpse.onenter: if inst.components.health.is_corpsing then
stategraphs/commonstates.lua:2593-2602 function corpse_idle.onenter: onenter = function(inst, start_anim)
stategraphs/commonstates.lua:2609-2619 function corpse_hit.onenter: onenter = function(inst, data)
stategraphs/commonstates.lua:2624 function function@2624: FrameEvent(6, function(inst) inst.sg:RemoveStateTag("hit") end),
stategraphs/commonstates.lua:2629-2633 function function@2629: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:2666-2674 function corpse_prerift_mutate.onenter: onenter = function(inst, mutantprefab)
stategraphs/commonstates.lua:2676-2707 function corpse_prerift_mutate.ontimeout: ontimeout = function(inst)
stategraphs/commonstates.lua:2711 function function@2711: EventHandler("animover", function(inst) inst:Remove() end),
stategraphs/commonstates.lua:2725-2732 function corpse_prerift_mutate_pst.onenter: onenter = function(inst)
stategraphs/commonstates.lua:2738-2742 function function@2738: EventHandler("animover", mutatepst_onanimover or function(inst)
stategraphs/commonstates.lua:2901-2905 function oncorpsechomped: local function oncorpsechomped(inst, data)
stategraphs/commonstates.lua:2928-2937 function parasite_revive.onenter: onenter = function(inst)
stategraphs/commonstates.lua:2943-2947 function function@2943: EventHandler("animover", function(inst)
stategraphs/commonstates.lua:3131-3138 if in try_knockback_onevent: if inst.sg:HasState("knockbacklanded") and
stategraphs/commonstates.lua:3144-3145 if in try_knockback_onevent: if ongotostatefn then
stategraphs/commonstates.lua:3169-3170 if in function@3166: if not inst:IsValid() or inst.sg.currentstate.name ~= "knockback" then
stategraphs/commonstates.lua:3173-3177 if in function@3166: if inst.components.amphibiouscreature then
stategraphs/commonstates.lua:3183-3188 if in function@3166: if inst.sg.statemem.needstoland then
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
```
