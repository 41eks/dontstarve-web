# Wilson 状态图源码核对

源码位于 `/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts/stategraphs/SGwilson.lua`；运行器对应同一 `scripts` 目录下的 `stategraph.lua`。

`packages/stategraphs/src/SGwilson.ts` 的 `states` 按源文件顺序显式声明 `State({ name, tags, onenter, onupdate, timeline, ontimeout, events, onexit })`，只填写已实现的回调。不使用状态工厂、循环生成状态或统一注入生命周期回调。状态内直接展示动画队列、提交帧、标签变化和 `goToState()`，便于以状态名搜索 Lua 后逐项对照。

当前移植的是项目已接入动作所需的分支，并非整个 SGwilson。补充组件支持时，应把对应分支放回原状态的回调中，保留源标签与时序；暂缺的分支必须注明，不能以空回调表示已经实现。

| Lua 状态 | 当前实现的主要时序 |
| --- | --- |
| `idle` | `idle, canrotate`；普通进入播放 `idle_loop`，进入参数 `true` 时保留当前动画队列并追加待机；带 `groggy` 标签时播放 `idle_groggy_pre → idle_groggy`，刚打完哈欠时跳过 `_pre` |
| `knockout` | `dozy`，第 32 帧加 `lyingdown`；播完后循环 `sleep_loop` 并加 `sleeping`；`cometo`／`firedamage` 进入 `wakeup`，还没睡着时等 `dozy` 播完；没有 `grogginess` 组件时 30 秒后醒来。跳船途中昏倒时，落地后才进入 |
| `yawn` | 进入时增加昏沉，`yawn` 状态标签暂时挡住昏倒；第 15 帧（鹅第 8 帧）播放哈欠声；播完移除标签，退出时再加 0.01 触发昏倒 |
| `mine_start` / `mine` | `pickaxe_pre → pickaxe_loop`；loop 第 7 帧提交，第 9 帧移除 `premine`；完成后播放 `pickaxe_pst` 并进入 `idle, true` |
| `chop_start` / `chop` | `chop_pre → chop_loop`（`prechop, working` → `prechop, chopping, working`）；loop 第 2 帧提交，第 9 帧移除 `prechop`，第 16 帧移除 `chopping`；没有 `chop_pst`，动画完成直接进入 `idle`；`CHOP` 处理器按 `prechop` / `chopping` 选择 `chop_start` 或 `chop` |
| `hammer_start` / `hammer` | 与采矿分别声明；使用 `prehammer, hammering, working`，第 7 帧声音及提交、第 9 帧移除 `prehammer` |
| `terraform` | `shovel_pre → shovel_loop` 共用状态时钟，第 25 帧提交、移除 `busy` 并播放挖地声；队列完成后在 `idle` 播放 `shovel_pst` |
| `dig_start` / `dig` | `shovel_pre → shovel_loop`；loop 第 15 帧移除 `predig`、播放挖掘声并提交；收尾动画留在 `idle` |
| `bugnet_start` / `bugnet` | `bugnet_pre → bugnet`；第 10 帧提交、移除 `prenet` 并播放默认挖掘声 |
| `eat` | `EAT` 的 MEAT／`sloweat` 分支：停止移动，`eat_pre → eat`；第 6 帧吃食声、第 28 帧提交、第 30 帧移除 `busy`，第 70 帧或退出时停止 `eating` 声音；队列结束进入待机。喂食、灵魂、重物与 `queue_post_eat_state` 分支未移植 |
| `quickeat` | 根据饮品选择 `quick_drink_pre → quick_drink` 或 `quick_eat_pre → quick_eat`；第 10 帧声音、第 12 帧提交并移除 `busy` |
| `doshortaction` | `pickup → pickup_pst`；第 6 帧移除 `busy` 并提交，第 10 帧状态超时进入 `idle, true`；退出仅清理该状态自己的缓冲动作 |
| `dolongaction` | `HARVEST` 的普通未骑乘分支：`build_pre → build_loop`，第 4 帧移除 `busy`，1 秒超时停止制作声、播放 `build_pst` 并提交；队列结束进入待机，退出清理自己尚未提交的动作及声音 |
| `catchonfire` | `LIGHT`：停止移动，播放 `light_fire → light_fire_pst`，第 13 帧提交点燃；`igniting` 标签，动画队列结束回待机 |
| `item_in` / `item_out` | 源标签 `idle, nodangle, keepchannelcasting`；动画完成后进入待机 |
| `castspell` | `staff_pre → staff`；第 13 帧声音、第 53 帧提交并释放光效取消所有权、第 69 帧移除 `busy` 并恢复控制；提交前退出清理照明 |
| `veryquickcastspell` | `atk_pre → atk`；进入时声音，第 9 帧提交并移除 `busy` |
| `emote` | 播放传入动画队列，仅最后一段可循环；0.5 秒移除 `busy, pausepredict` |
| `till_start` / `till` | `till_pre → till_loop`；loop 第 4 帧挖掘声、第 11 帧提交、第 12 帧出土声、第 22 帧移除 `busy`；在 `idle` 播放 `till_pst` |

原 Lua 没有 `mine_pst`、`hammer_pst`、`terraform_pst`、`dig_pst` 或 `till_pst` 状态。这些名称只能表示动画，不能再创建同名状态代替 Lua 的 `GoToState("idle", true)`。

## 运行器与浏览器适配

`StateGraphInstance` 支持进入参数、每次更新末尾的 `onupdate(inst, dt)`、状态时间线、状态超时和 `onexit(inst, nextState)`。`statemem` 在旧状态退出后、新状态进入前重置。同一时刻先处理超时，再处理时间线；状态切换会丢弃旧状态尚未执行的时间线、超时和更新回调。执行回调发生状态切换后，剩余时间交给新状态。

`packages/animation` 的 `AnimationPlayback` 拥有逻辑动画队列，通过注入的游戏时间任务调度发出 `animover` / `animqueueover`，SG 订阅这些事件，不再持有动画完成任务或推进队列。循环每轮发出 `animover`，有限队列结束发出 `animqueueover`；事件回调替换播放时丢弃旧队列，停止或移除会取消待完成事件。完成事件不占用状态的 `setTimeout()`，不依赖 visual 驻留。实际 sprite 由 animation 自行累计播放时间，display 订阅 sprite 信号应用 clip、播放速率和相机相对朝向，不回读 SG 时钟或逐帧回写 frame。逻辑动画时钟不随状态切换清零；替换动画会取消旧任务，保留动画队列则保留其进度。事件处理器保留源 `AnimDone()` 检查，避免提前发送完成事件跳过动画。

`applicationStates` 单独列出浏览器现有的 `walk`、`run`、`jump`、`build`、半速 `pickup`。它们保留浏览器的简化实现；其中 `run` 与源状态同名，但尚未移植 Lua 的 `run_start/run/run_stop` 生命周期。浏览器输入仍记录动作期间请求的移动/制作状态，普通动作完成后恢复请求，保留收尾动画时在收尾结束后恢复。

浏览器 `jump`、`build` 和半速 `pickup` 使用 `busy` 标签表示占用状态，动作请求按 `PlayerController:IsBusy()` 的含义拦截；跳跃期间所有动作都等待落地，不再为 `NET/CASTSPELL` 设置例外。表情入口按源事件检查 `busy/nopredict/sleeping/floating`；没有这些标签的工作状态可以被表情打断，浏览器适配会取消它们尚未提交的缓冲动作。

`WilsonStateGraph` 的命名区分调用方向：外部使用 `requestMovement(state)`、`requestCrafting(boolean)`、`requestOneShot(state)`、`requestEmote(names, loop)` 发起状态请求；状态的 `onenter` 调用 `onEnterIdle(pushanim)`、`onEnterQuickEat()`、`onEnterEmote()` 执行进入后的处理。`onEnterIdle()` 调用时已经处于 `idle`；`requestCrafting()` 更新持续的制作意图；`requestEmote()` 校验条件并准备动画队列，进入 `emote` 后由 `onEnterEmote()` 播放。底层实际状态切换仍使用 `StateGraphInstance.goToState()`。玩家动画控制器向 UI 提供 `start()`、`setCrafting()`、`playEmote()` 等接口，再转交给状态图的请求方法。

应用通过 `isPerformingAction("MINE")` 等方法判断和取消自己发起的动作；`cancelAction()` 可取消当前动作，`cancelAction("DIG")` 只取消该动作。换肤使用源 `CASTSPELL` 动作，`isPerformingAction("CASTSPELL", "reskin_tool")` 区分扫把换肤和其他法杖施法。`hasStateTag()` 报告源标签及明确声明的浏览器状态标签，不再附加 `action`、`oneshot`、`casting`、`reskinning`、`planting` 等应用标记。手部装备替换的统一取消策略放在浏览器适配中，不注入每个 Lua 状态的 `events`。

## 动作入口

`ActionHandler(action, state, condition?)` 与 Lua 一样，将字符串目标包装为恒定的 `deststate` 函数，也可直接接收 `(inst, bufferedAction) => state | null | undefined`。先检查可选 `condition(inst)`，通过后调用目标函数；返回空值或未实现的目标时拒绝转换。`StateGraphInstance.getActionState()` 解析目标，`startAction()` 解析后切换；浏览器 `pushBufferedAction()` 先解析一次，接受后才替换缓冲动作并进入目标状态，避免拒绝请求时丢失原动作。

`BufferedAction` 的第四个构造参数可提供 `{ invobject, target }`，对象提供源 `hasTag()` 查询与可选 `prefab` 身份。浏览器为当前工具传入 `invobject`；`NET_tool` 来自 `bugnet.lua` 的 tool 组件，`veryquickcast` 来自 `reskin_tool.lua`。

| 动作 | 支持的源目标选择 |
| --- | --- |
| `MINE` | 有 `premine` 时拒绝，否则根据 `mining` 选择 `mine` / `mine_start` |
| `HAMMER` | 有 `prehammer` 时拒绝，否则根据 `hammering` 选择 `hammer` / `hammer_start` |
| `DIG` | 有 `predig` 时拒绝，否则根据 `digging` 选择 `dig` / `dig_start` |
| `NET` | 无 `NET_tool` 的对象走 `doshortaction`；有该标签时按 `prenet/netting` 选择动作循环或前摇 |
| `CASTSPELL` | 工具有 `veryquickcast` 时进入 `veryquickcastspell`，普通法杖进入 `castspell`；未实现的特殊工具分支拒绝 |
| `EAT` | 检查源 `busy` 条件；`quickeat` 标签进 `quickeat`，`sloweat` 或 `edible.foodtype == MEAT` 且非 `fooddrink` 进 `eat`，其余进 `quickeat` |
| `PLANTSOIL` | 普通角色进入 `dolongaction`，超时后执行 `farmplantable:Plant`；Quagmire 专属角色分支尚未移植 |
| `PLANT` / `TERRAFORM` / `TILL` | 源 Lua 本身使用固定目标：`doshortaction` / `terraform` / `till_start` |
| `READ` | `book`；`simplebook` 的 `cookbook_open` 与 `aspiring_bookworm` 的 `book_peruse` 尚未移植 |
| `LIGHT` | `catchonfire`；装备的 `lighter` 与目标 `canlight` 标签在右键提供动作，提交时复核装备、目标及距离，再调用目标 `burnable:Ignite` |

不再提供自定义 `RESKIN` 动作或基于 `isOneShot/crafting/isJumping` 的 `canStartAction()` 白名单。工作动作在源前摇标签移除后，可由新的显式请求直接回到动作循环；按住输入自动重复仍依赖尚未移植的控制器分支。

普通法杖的 `CASTSPELL` 由 `PlayerActionPicker` 按 `componentactions.lua` 的 EQUIPPED / POINT `spellcaster` 条目选择，`PlayerController` 构造 `BufferedAction`：真实 `ItemEntity` 作为 `invobject`，动作有效性核对原实体仍在手上；执行时 `actionfns.ts` 的 `CASTSPELL.fn` 先 `spellcaster.CanCast` 再 `CastSpell`，原始落点随动作保持。`castspell.onenter` 停止移动并禁用世界控制，声音与光色来自实际 `invobject.castsound/fxcolour`。第 13 帧播声，第 53 帧在 `PerformBufferedAction` 前释放光效取消所有权，避免最后一次耐久引起的卸装清掉已提交光效；第 69 帧恢复控制，退出状态也恢复控制。走近时由 locomotor 保存动作，到达时把同一个 `BufferedAction` 交给状态图。换下手持物时，只取消引用该物品的动作。

点击库存书本时，应用层按 `inventory.lua` `UseItemFromInvTile` 调用 `PlayerController.GetInventoryItemAction()`：`PlayerActionPicker.GetInventoryActions()` 收集 `componentactions.lua` 的 `INVENTORY` 动作（`book` 对带 `reader` 标签的执行者给出 `READ`，`instrument` 给出 `PLAY`），`DoAction()` 把没有 target／pos 的动作直接缓冲到状态图。`invobject` 是书本实例本身，`def`、`swap_build`、`swap_prefix` 与 `GetSkinBuild()` 由 `configureBookEntity` 写在实例上；命中帧由共享的 `ACTIONS.READ.fn` 调用执行者 `reader` 组件的 `Read`（世界服务在组件构造时注入），再由 `book` 组件扣耐久与理智。`book` 进入时停止移动并生成 `book_fx`，动画结束后带着 `book_fx` 进入 `book2`；`book2` 覆盖书本符号、生成 `def.fx_under_prefab` 跟随 `swap_book_fx_under`，按 `layer_sound.frame` 安排命名层音效。第 19 帧翻页，第 50 帧分离 `book_fx`、播放 `castsound`、移除 `busy` 并 `PerformBufferedAction()`（返回值为假时 `book_fx` 收到 `fail_fx`），第 51 帧合书，第 52 帧再次移除 `busy`。退出时恢复 `player_actions_uniqueitem` 符号、移除未分离的特效，取消未到期的层音效或把正在播放的层音效降为一半音量。`performBufferedAction()` 现在返回执行结果，供该分支判断失败。

帐篷睡觉使用 `SLEEPIN` → `tent`（无 `invobject` 的分支；带 `invobject` 的床卷 `bedroll` 未移植）。`PlayerController` 按 `componentactions.lua` 的 `SCENE.sleepingbag` 提供候选（玩家、非失眠、床上无人），`actionfns.ts` 的 `SLEEPIN.validfn` 再要求床空闲、未烧毁且有耐久；`locomotor:PushAction` 走到到达距离内后推入缓冲动作；`tent` 进入时停止移动，按源 failreason 依次检查 `siestahut` 与白天是否相符、目标 `burnable:IsBurning()` 和 `hunger.current < CALORIES_MED`（洞穴与 `IsNearDanger` 未移植），失败则清除动作回到 `idle` 并 `sleep.say(ANNOUNCE_*)`（玩家 prefab 以 Wortox 台词输出）；通过后播放 `pickup`、`SetSleeperSleepState`（禁用控制器、`HUD.controls:HideCraftingAndInventory()`）并设置 6 帧超时。超时按源重新校验目标（有 `sleepingbag`、带 `tent`、无 `hassleeper`、昼夜相符、未燃烧），失败时播放 `pickup_pst` 回到 `idle`；成功则执行缓冲动作（`bag.DoSleep(doer.components.sleepingbaguser)`）、隐藏角色、加 `sleeping` 标签并移除 `busy`。`sleep` 宿主由玩家 prefab 实现：`sleepingbaguser` 在 `player_common.ts` 的 `MakePlayerCharacter` 中随实例创建（`player_common.lua` master_postinit），`sleep.sleepingbag` 即其 `bed`，实例移除时按 `OnDespawn` 以 `nostatechange` 唤醒床；`OnSleepIn`／`OnWakeUp` 的手持与鼠标物品暂存未移植。`locomote` 事件在有床且带 `sleeping` 时调用 `bag.DoWakeUp()`，浏览器的 WASD 与点击地面把输入转成该事件；`sleepingbaguser:DoWakeUp()` 进入 `wakeup`（`busy`/`waking`，播放 `wakeup`，动画结束回 `idle`，退出恢复控制器与物品栏）。`tent` 的 `onexit` 在“睡着时被打断”时以 `nostatechange` 唤醒床，不再进入 `wakeup`。

## 尚未移植的源分支

- 骑乘、重物、变身、特殊角色、预测、天气及其他组件驱动的待机分支和 `idle.onupdate`。
- `mine` / `hammer` 第 14 帧、`dig` 第 35 帧的按住控制键重复动作，以及实体级 `AddTag/RemoveTag`、反冲和完整采矿特效。
- `bugnet.onenter` 的 `dontstarve/wilson/use_bugnet` 声音和工具专属声音覆盖；当前只使用已映射的默认提交声音。
- `NET` 的 `nabbag` 目标，以及 `CASTSPELL` 的独角鲸角、吉他、抛币、粉碎物品、`quickcast` 和鱼人增益分支；这些工具标签不会误走普通施法状态。
- 翻转工具的 `till2_*` 动画分支、完整 `eat` 状态、喂食、暂停饥饿、齿轮食物音效选择、进食后状态队列及口袋翻找。
- `book` / `book2` 的 `spellbook`、`aoetargeting`、`repeatcast`、`shadowmagic`、骑乘分支及 `ReturnActiveActionItem`。
- `doshortaction` 的静默、海狸和按住动作分支；`castspell` 的完整 `staffcastfx` 网格、骑乘和额外目标特效；表情的额外特效、声音、镜头和装备回调；`item_in` 的跟随特效清理。

验证使用 `pnpm test packages/stategraphs/tests`，覆盖动作选取、提交、取消、跨状态动画保留和运行器回调顺序。应用接线见 `tests/integration`。

`HARVEST` 当前只接入 `SCENE.stewer` 的完成标签与普通 `dolongaction` 分支，不包含骑乘、`quagmire_fasthands` 的 `domediumaction`、高处动作、动作进度条或连续按住采收。锅组件负责配方产物和复位；应用只提供库存接收与预先准备的地面掉落服务。

## 组件动作与目标

`componentactions.ts` 实现当前支持的 `EQUIPPED.tool`、`ISVALID.workable` 和 `EQUIPPED.spellcaster` 分支。`NET` 匹配 `NET_tool` 与 `NET_workable`，`HAMMER` 匹配 `HAMMER_tool` 与 `HAMMER_workable` 且要求右键；`CASTSPELL` 匹配 `castontargets`，排除 `nomagic`。状态图的命中/提交帧调用动作校验，工作量、完成回调与标签由 `packages/componets/src/workable.ts` 维护。工具动作成功后按 `BufferedAction:Do → OnUsedAsItem → finiteuses` 顺序消耗一次耐久。目标 getter 是渲染引用适配，不承担 prefab ID 筛选或组件执行。

清洁扫把使用 `SpellCaster` 的目标分支，在第 9 帧调用已配置的法术函数提交准备好的原版 build/symbol 资源；不可见、INLIMBO、禁止施法状态或无可换肤结果时拒绝。动作候选只按 tags 收集，无可换肤结果仍可开始施法动画，由命中帧的 `CanCast` 拒绝提交。每把扫把维护独立的 `_cached_reskinname`，缓存只在成功提交后更新；被取消或过期的准备资源释放后不推进选择。普通场景物体分支使用已导入的皮肤目录；角色胡须、账户皮肤所有权及活动解锁策略仍未接入。
