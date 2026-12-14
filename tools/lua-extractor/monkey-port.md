# monkey 录制和复查

入口是 prefabs/monkey.lua:410–529。普通与梦魇使用同一个 SGmonkey。梦魇是 SetBuild，非皮肤。两件临时装备由 CreateEntity 构造，persists=false，没有 SetParent。没有同文件的其他 Prefab。

在仓库根目录设置 DST_LUA_ROOT。以下命令按快照逐个生成所有声明函数的 scaffold，包括 CommonStates、两个 brain、behaviours 和匿名回调。未进入的函数和分支按源码行与条件列在 --unexecuted 中。该命令的 prefab 部分只统计构造场景。

```bash
f=tools/lua-extractor/snapshots/monkey.json
pnpm extract:lua --prefab monkey
for option in declarations replay unexecuted check; do pnpm extract:lua --prefab monkey --"$option"; done
jq -r '.localFunctions[].name, .declarations.functions[].scaffold' "$f" | sort -u |
while read -r fn; do pnpm extract:lua --prefab monkey --state-drafts --scaffold "$fn"; done
jq '.declarations.functions[] | {file,startLine,parameters,method,signature,referencedBy,calledBy,scaffold}' "$f"
jq '.recordings[] | select(.replay) | {scenario, expected:[.replay.operations|to_entries[]|{order:.key}+.value]}' "$f"
```

[快照](snapshots/monkey.json) 中 scenario 是输入，expected 的索引是同 tick 内顺序。functionCall 的 function、caller、args、returns 对应被调函数、调用点、实参和返回值。visit 给出节点状态与目标。actionCommit 只表示尝试，actionResult 的 args[0] 表示实际成功。录制器按 30 Hz 推进，时间线的声明帧和执行 tick 分列。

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
