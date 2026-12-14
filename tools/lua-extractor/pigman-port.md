# pigman 录制及移植核对

源入口为 prefabs/pigman.lua:859 的 normal（742–763）和 common(false)（578–740）。普通和变身都在同一实体，分别使用 SGpig / pigbrain 和 SGwerepig / werepigbrain。没有 SetParent 子实体或 prefab 皮肤。普通 build 从 213 行的两个选项随机选，梦魇以外的变身使用 werepig_build。牛年覆盖来自 599 行。pigguard 和 moonpig 的独有路径不适用。

## 重跑与查询

在仓库根目录设置 DST_LUA_ROOT。以下循环从 [快照](snapshots/pigman.json) 逐一生成 290 个声明函数的 scaffold。签名、参数、方法标志、引用和函数调用顺序都可由快照查询。ordered 的 key 为同一场景的全局顺序，value 含 tick。functionCall 记录 function、caller、args、returns。visit、transition、timeline 和 actionResult 分别表示节点访问、切换、时间线和动作实际结果。未执行清单按函数和分支列出，包含各 behaviour 与 commonstates。

```bash
f=tools/lua-extractor/snapshots/pigman.json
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

TS 使用 scheduler，显式完成信号按一帧内最后半帧注入。Lua 的缓冲动作直接进入目的状态，TS 通过 startAction 进入，测试额外检查目的状态。未传 loop 的单次动画显式为 false。动画方向审计的缺失表为空，动态参数为 pushanim、start_anim 和 v。遇到未确定的参数时以快照及 schema 为准。
