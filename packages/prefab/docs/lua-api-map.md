# Lua → TS API map

查“这句 Lua 该怎么写”。只收现有代码用到的写法，每行的示例在 `packages/prefab/src`。规则和归属见 [display-declarations](display-declarations.md)、[instance-ownership](instance-ownership.md)。新增写法或实现了“未实现”项时，同一改动里更新本表。`WatchWorldState`、`ListenForEvent`、实体任务和 `MakePlacer` 的 `postinit_fn` 的回调参数与写法另有提取器副本 `tools/lua-extractor/lua-api-types.mjs`，scaffold 的签名和 `// API map:` 注释由它生成；实体方法的改名（`AddTag` → `addTag`、`Remove` → `remove`、标签数组等）在它的 `ENTITY_METHODS`，scaffold 的 `// JS draft:` 按它写；改这几行时同步改它，并重新生成 schema（见 [lua-extractor](../../../tools/lua-extractor/README.md#shared-api-types)）。

`sprite` 指 `inst.sprite`（`SpriteState`）。它只声明，由 display 绘制。

## 实体与生命周期

| Lua | TS | 示例 | 差异 |
| --- | --- | --- | --- |
| `Prefab(name, fn, assets)` | `PrefabEntityDefinition`：`fn`、`assets` | `atrium_pillar.ts` | 只由 `PrefabEntityManager` 管理 |
| `CreateEntity()` | `new PrefabInstance(id, new SpriteState(clip))` | `atrium_pillar.ts` | 根节点由默认的 `Transform` 创建为 `TransformRoot` |
| `Transform:SetPosition` | `inst.setPosition(x, y, z)`、`copyPosition` | `atrium_pillar.ts` | 位置不是信号 |
| `Transform:SetScale`、`SetRotation` | `inst.setScale`、`inst.setRotation(degrees)` | `moontree.ts`、`lightflier.ts` | |
| `inst:Remove()` | `inst.remove()` | `vault_pillar.ts` | 按 Lua 顺序：离开 `AddChild` 的父实体，推 `onremove`（此时仍有效），撤销双向事件监听、取消 `DoTaskInTime` 任务，执行组件与 `onRemove` 回调，`Remove` 脚本子实体，调用 `inst.OnRemoveEntity`，`persists = false`，最后 Retire 并移除 `entity:SetParent` 的子实体 |
| `inst:AddChild(child)`、`RemoveChild`、`SpawnChild` 的父子关系 | `inst.AddChild(child)`、`inst.RemoveChild(child)` | `entityScript.test.ts` | 子实体随父实体 `Remove`（先于 `OnRemoveEntity`） |
| `child.entity:SetParent(inst.entity)` | `child.entityParent = inst` | `vault_pillar.ts` | 存档跳过子实体；父实体 Retire 时子实体一起移除（从 `CreateBottom` 等从不手动移除的写法推断），不要在 `onRemove` 里再手动移除。子实体有自己的 AnimState、站在父实体的 transform 上时（`furniture_chairs.ts` 的椅背、`stickheads.ts` 的苍蝇），用父实体的 `status` 作 `ownerStatus` 构造它，用 `createArchiveEntity` 建 display，`AddChild` 后用 `attachFx` 挂到父实体下（`sortLayer: 2` 对应正的 `SetFinalOffset`）。这样它随父实体休眠和唤醒，位置也跟着父实体；不要把它注册成 manager 实体再 `copyPosition`，只写一次位置不会刷新所在地皮，它会按生成时的地皮休眠 |
| `inst.OnRemoveEntity` | `inst.OnRemoveEntity = fn`（模块顶层函数，在组件与子实体之后调用）；只做 Lua 的 `OnRemoveEntity` 做的事 | `atrium_gate.ts`、`nightmaregrowth.ts` | `inst.onRemove(fn)` 与组件拆除按注册顺序执行，返回取消函数 |
| `inst.persists = false` | `inst.persists = false` | `atrium_gate.ts` | |
| `inst.OnEntitySleep`、`inst.OnEntityWake`，组件的 `OnEntitySleep`／`OnEntityWake` | `inst.OnEntitySleep = OnEntitySleep`（模块顶层函数）；组件只实现同名方法，由实体调用；引擎特性（如 LightWatcher）监听 `entitysleep`／`entitywake` | `evergreens.ts`、`tumbleweed.ts`、`bulb_plant.ts` | `PrefabInstance` 在 `status` 每次于 `active`／`asleep` 间跨越时按 `mainfunctions.lua` 派发一次：`entitysleep`／`entitywake` 事件 → `inst.OnEntitySleep`／`OnEntityWake` → brain（醒来时不在 limbo 才新建）→ 状态图（不暂停，game-time 计时照走，相当于 Hibernate 后醒来补帧）→ 各组件同名方法。回调执行时 `IsAsleep()` 已是新状态。新实体的首次派发由 manager 的首次 `setActive` 决定（在活动地皮即 wake，对应引擎唤醒新实体）；用 `ownerStatus` 构造的子实体随父实体派发；limbo 也派发；移除不派发；处理函数移除了实体则不再调用组件。不要再用 `watchSignal(inst.status)` 手动调用组件的 `OnEntitySleep`／`OnEntityWake`，已有写法（`monkeypillar.ts` 等）改动时迁移；`lightflier.ts`／`lightflier_flower.ts` 已按此写法实现，`FormationFollower` 有自己的同名方法 |
| `inst.CanMouseThrough`（`farm_soil.lua`；`input.lua` 的 `Input:OnUpdate` 调用） | `inst.CanMouseThrough = CanMouseThroughWithoutActions`（`mouseThrough.ts`），或模块顶层函数 `(inst, picker) => [mousethrough, keepnone]` | `evergreens.ts`、`rocks.ts`、`building.ts` | Lua 里的 `ThePlayer.components.playeractionpicker` 作为参数 `picker` 传入，`picker.DoGetMouseActions(inst.transform.model)` 返回该实体的 `{ left, right }`；`PointerRaycaster.updateHover` 按 Lua 循环依次询问命中实体，遇 `player` 标签停止，`mousethrough && keepnone` 时不悬停。不要用手持物或标签监听去开关 `setMouseTargetEnabled` 来表达“没有动作时让开” |
| `SpawnPrefab(id)` | `world.spawnPrefab(id, position)` | `vault_pillar.ts` | 注入，不是全局函数 |
| `TheWorld`（实体回调读到的全局世界） | `inst.worldServices`，只由 `inst.BindWorld(world)` 按引用绑定（`BindScheduler` 只换调度器） | `groundItems.ts`（`itemWorldServices`）、`staff.ts` | 同一世界的实体共享同一个对象，像 Lua 的 `TheWorld`；不要对 `worldServices` 展开合并，单个实体要不同的服务时传一个新对象给 `BindWorld` |
| `inst.entity:AddChild`（非存档子实体） | `child.entityParent = inst`，并 `inst.onRemove(() => child.remove())` | `vault_pillar.ts` | 子实体定义 `targetable: false` |
| `inst:AddTag`、`RemoveTag`、`HasTag` | `addTag`、`removeTag`、`hasTag` | `atrium_pillar.ts` | 含 `Make*` 和组件构造函数加的标签 |
| 组件属性 setter 按自身状态增删标签（`workable.lua` 的 `onworkable`／`onaction`、`repairable.lua` 的 `onworkrepairable` 等） | 组件实现 `DerivedTags`（`derivedTags` memo），`addComponent` 登记、`removeComponent` 取消；只在构造／`OnRemoveFromEntity` 增删的标签（`sleeper`、`bearded`、`battery`）直接 `inst.addTag`／`removeTag` | `workable.ts`、`repairable.ts`、`sleeper.ts` | `hasTag`、`listTags` 都包含派生标签；监听标签变化订阅 `inst.tags`（只读 memo，批次内读取也是当前值） |
| `inst:AddOrRemoveTag(tag, cond)`、`HasTags`（`HasAllTags`）、`HasOneOfTags`（`HasAnyTag`） | 同名方法，多标签传数组：`inst.HasTags(['a', 'b'])` | `entityScript.test.ts` | 不支持 Lua 的可变参数写法；别名 `HasAllTags`、`HasAnyTag` 不另设 |
| `inst:GetDistanceSqToInst`、`GetDistanceSqToPoint`、`IsNear` | 同名方法，点用 `Vector3` | `entityScript.test.ts` | `GetDistanceSqToInst` 与 Lua 一样要求两实体有效，否则抛错 |
| `inst:GetAngleToPoint`、`FacePoint`、`ForceFacePoint` | 同名方法，传 `(x, y, z)` 或一个点；角度为度 | `entityScript.test.ts`、`locomotor.ts` | `FacePoint` 在 `sg` 有 `busy` 标签时不转向 |
| `inst:FaceAwayFromPoint(dest, force)` | `inst.FaceAwayFromPoint(dest, force)` | `SGgrassgekko.ts` | 与 `FacePoint` 一样，`sg` 有 `busy` 标签且未 `force` 时不转向 |
| `inst:GetTimeAlive()` | `inst.GetTimeAlive()` | `stafflight.ts`、`bernie.ts` | 出生时间取实体首次绑定 world 调度器时的 `GetTime()`（manager 生成时一定绑定）；换到另一 world 的调度器时保留已存活时间 |
| `inst:SetBrain(brain)`、`StopBrain(reason)`、`RestartBrain(reason)` | `inst.SetBrain(inst => new XBrain(inst))`、`inst.StopBrain('sleeper')`、`inst.RestartBrain('sleeper')` | `beefalo.ts`、`bernie.ts`、`sleeper.ts` | 实体睡眠或进入 limbo 时丢弃 `inst.brain`，醒来或回到场景时用构造函数新建，所以 `inst.brain` 可能为空；`Brain.Start`／`Stop` 对应 Lua 的 `_Start_Internal`／`_Stop_Internal`，prefab 不直接调用。没有 Lua 的 `sleepstatepending`：构造时若尚未入睡，brain 会先启动再随入睡丢弃 |
| `inst:PushBufferedAction(act)`、`PerformBufferedAction()`、`ClearBufferedAction()`、`inst.bufferedaction` | `inst.PushBufferedAction(action)`、SG 命中帧调用 `inst.PerformBufferedAction()`、`inst.ClearBufferedAction()` | `butterfly.ts`、`lightflier.ts`、`mole.ts` | `PrefabInstance` 的 EntityScript 方法，prefab 不另写副本；交给 `inst.sg.startAction`，没有 SG 时推 `startaction`。尚未移植 WALKTO 和 instant 动作的分支。没有 `StartAction` 的状态图（玩家的控制器）不接收 |
| brain 里的 `BufferedAction(inst, target, ACTIONS.X)` 与 `act.validfn` | `CreateBufferedAction(inst, target, 'X', pos, distance, validfn)`；`behaviours/src/bufferedaction.ts` 的 `ACTION_FNS` 按 `actions.lua` 的 fn 调目标或执行者的组件 | `rabbitbrain.ts`（EAT）、`molebrain.ts`（GOHOME） | 目前只有 POLLINATE、GOHOME、EAT；EAT 只移植 `edible` + `eater` 分支。`validfn` 与执行者、目标的 `isValid()` 一起在提交时重验 |
| `prototyper.onactivate`、`builder:ActivateCurrentResearchMachine(recipe)`、`TryLuckRoll(inst, chance, formula)` | `prototyper.onactivate = onactivate`；制作成功处调用 `builder.TryActivateCurrentResearchMachineOnFreeBuild({ name, tech })`（free-build 分支，等级为 `TECH[tech]` 与 `CanPrototypeRecipe`）；`TryLuckRoll` 写成 `Math.random() <= chance` | `magicprototyper.ts`（`spawnrabbits`）、`torch.ts`、`marbleshrub.ts` | 项目不学习配方，所以只走 free-build 分支；`craftingstation` 未移植。没有幸运值，`LuckFormulas` 不影响概率 |
| `inst:IsAsleep()` | `inst.IsAsleep()` | `entityScript.test.ts` | 与 `status` 的 `asleep` 一致：tile 不在活动区或处于 limbo |
| `TheSim:FindEntities(x, y, z, r, must, cant, oneof)` | `inst.TheSim.FindEntities(position, r, must, cant, oneof)`，由实体所在 world 的 `PrefabEntityManager` 回答；manager 之外生成的实体（玩家、placer）用 `track(inst)` 加入并获得 `TheSim`；应用层直接用 manager | `fence.ts`、`burnableItems.ts`、`prefabEntityFind.test.ts` | 查全部有效实体（含休眠），按距离升序（同距离的顺序不定）；manager 用 16 单位的空间网格（`entityGrid.ts`），由 `Transform.setPosition` 同步更新，位置只能经 `setPosition` 写入；不自动排除自身和 `INLIMBO`，按 Lua 写 `v ~= inst` 和 cant 标签。未加入任何 world 的实体读 `TheSim` 会抛错 |
| `locomotor:RunInDirection`、`WantsToMoveForward` | `locomotor.RunInDirection(direction)`、`locomotor.WantsToMoveForward()` | `locomotor.ts` | 方向用 `Vector3`。接管点寻路后持续更新转向，释放拖走用 `StopRunningInDirection()` 结束方向移动 |
| `Builder:MakeRecipeAtPoint` / `ACTIONS.BUILD.fn` | `Builder.MakeRecipeAtPoint` 入队带配方、落点、旋转和皮肤的 `BUILD`；命中帧调用 `Builder.DoBuild` | `builder.ts`、`actionfns.ts` | 库存的预付配方在成功生成后结算 |
| `Builder:CanLearn` 的 `builder_tag` 判定 | 配方保留 `builderTag`，制作请求和放置命中都检查持有者标签 | `builder.ts`、`src/main.ts` | `magician_chest` 需要 `shadowmagic`。技能与其他配方解锁条件由各自的移植覆盖 |
| `DEPLOYMODE.DEFAULT`（`deployable` 不设 `mode`） | `addComponent(inst, 'deployable', Deployable, ondeploy, { mode: 'DEFAULT', spacing, placer })`；`CanDeploy` 走 `DeployMap.canDeployAtPoint`（可通行 + `IsDeployPointClear`） | `trap_starfish.ts` | 不计船平台半径；背包右键与 `PLANT` 一样把物品拿到光标上 |
| `DEPLOYMODE.WALL` / `placer.snap_to_meters` | 预览由 placer 组件的 `snap_to_meters` 吸附；`DEPLOY` 用 `Deployable.GetPlacement` 和 `createDeployMap` 的同一墙格吸附；`CanDeployWallAtPoint` 在选取和命中时校验 | `walls.ts`、`fence.ts`、`deployPlacer.ts` | 栅栏把朝向带入 `DEPLOY`，生成时按当前邻墙修正；预览的 `fixedcameraoffset` 与 `onupdatetransform = placerupdate` 见 placer 行 |

## 动画

| Lua | TS | 示例 | 差异 |
| --- | --- | --- | --- |
| `SetBank`、`SetBuild`（固定） | 定义的 `assets: { animationArchive, buildArchives, bank }` | `atrium_pillar.ts` | |
| `SetBank`、`SetBuild`（按实例，构造或读档时定） | 同下一行：在 `fn`／OnLoad 里 `inst.AnimState.DeclareAnimationAssets(archives, sprites.archives)`，再 `SetBank`／`SetBuild`；定义的 `assets` 写 `fn` 默认的 bank 和 build | `archive_pillar.ts`、`rocks.ts`（`set_moonglass_type`） | display 在读档之后创建，按实例声明的 bank 建共享 archive，并加载声明的全部 ANIM 资源（与引擎预载 prefab 的 Asset 列表一致） |
| `SetBank`、`SetBuild`（运行中切换） | `inst.AnimState.DeclareAnimationAssets(archives, art)` 声明 Lua 的全部 ANIM 资源，之后 `inst.AnimState.SetBank(bank)`／`SetBuild(archive)`；`PlayAnimation` 在当前 bank 下跨这些文件找动画，`GetCurrentAnimationLength` 按同一组文件取时长。不按动画换文件 | `fence.ts`、`oceantree.ts`、`player_common_extensions.ts`（`makeGhost`／`makeAlive`） | 世界 prefab（植物、栅栏等）仍走共享 archive 路径：display 按实例创建时的声明建 archive，之后的切换经 archive 精灵的 `setArtSource` 生效；不要为此改用 `factory` |
| 构造函数里 `PlayAnimation(x, true)` | `new SpriteState({ name: x })` | `atrium_pillar.ts` | |
| 构造函数里 `PlayAnimation(x)` | `new SpriteState({ name: x, held: true })`，或构造后 `sprite.playOnce(x)` | `atrium_gate.ts`、`vault_pillar.ts` | |
| `PlayAnimation(x, loop)` | `inst.AnimState.PlayAnimation(x, loop)`（循环转 `sprite.start(x)`，否则 `sprite.playOnce(x)`） | `birdcage.ts`、`fire.ts` | 循环方式按 Lua，不为实例化改动；不发 `animover`，要完成通知用下一行 |
| `PlayAnimation(x)` 并等 `animover` | `sprite.playOnce(x, complete)` | `monkeypillar.ts`、`campfirefire.ts` | 没有绘制时立即结算，`complete` 同步执行 |
| `PushAnimation(x, loop)` | `inst.AnimState.PushAnimation(x, loop)`（即 `sprite.pushAnimation`） | `birdcage.ts`、`atrium_gate.ts` | TS 默认 `loop = false`。Lua 不传 `loop` 时的行为由引擎决定，脚本里查不到（见下方说明），要显式传 |
| 不播放动画（只有 bank、build） | `{ none: true }` 或 `sprite.clearAnimation()` | `fireflies.ts` | 不绘制，直到有 clip |
| `SetPercent(x, p)` | `sprite.setPercent(x, p)` | `winterometer.ts` | |
| `PlayAnimation(x)` 后 `SetTime(GetCurrentAnimationLength())`（停在最后一帧） | `inst.AnimState.SetPercent(x, 1)` | `mandrake_active.ts`（`ondeath`） | `InstanceAnimState` 没有 `SetTime`；停在末帧且不再发 `animover`，与 Lua 用法等价 |
| `SetFrame(n)` | `sprite.setFrame(n)`；随机帧用 `sprite.setFrameAt(fraction)` | `monkeypillar.ts` | `setFrameAt` 取 0–1 比例，未加载时也能声明 |
| `SetDeltaTimeMultiplier` | `inst.AnimState.SetDeltaTimeMultiplier(rate)`（写入 `sprite.setPlaybackRate`） | `SGwilson.ts` | |
| `GetCurrentAnimationLength`、`GetCurrentAnimationNumFrames` | 声明了 ANIM 资源（`DeclareAnimationAssets`）的实体用 `inst.AnimState.GetCurrentAnimationLength()`，按源 anim.bin 时长计算，可用于业务计时；其余用 `sprite.currentAnimationLength`、`sprite.numFrames` | `SGwilson.ts`；`moonbaseFx.ts`、`cactus.ts` | sprite 上的两项**未绘制时为 0**，业务计时不能依赖 |
| Prefab 的 `IsCurrentAnimation`、`GetCurrentAnimationTime` 与 `GetCurrentAnimationLength` | `inst.AnimState.BindPlayback` 接到 `componets/src/animstate.ts` 的逻辑队列，Play／Push 同时更新时钟和显示声明 | `moon_altar.ts` | 用 schema 时长和游戏调度器计算当前 clip 的剩余时间。休眠卸载 visual 时，声音任务仍由游戏调度器结算 |
| `GetCurrentAnimationFrame()` | `inst.AnimState.GetCurrentAnimationFrame()`：`BindPlayback` 的逻辑时钟构造时传入 `animationFrameRates(archive)`，按当前 clip 的 anim.bin 帧率取帧序号 | `punchingbag.ts` | 归档要先加入 `scripts/import-animation-timings.py`；未绑定逻辑时钟或缺帧率时抛错 |
| `inst:SetStateGraph("SGx")`、`ClearStateGraph()` | `inst.SetStateGraph(inst => createXStateGraph(inst, scheduler))`：`packages/stategraphs/src/SGx.ts` 的 `StateGraphInstance`（传入 scheduler，timeline 走游戏时间），实例实现状态图读取的方法；`animover` 由 `playOnce` 的 `complete` 推给 `sg.pushEvent`；`inst.ClearStateGraph()` | `portal.ts`、`nightmarerock.ts`、`wormhole.ts` | SG 模块的构造自己进入首个状态（代替 Lua 的 `defaultstate`）；替换或清除时旧 SG 释放；`RemoveFromScene` 暂停、`ReturnToScene` 恢复，暂停期间进入的状态从恢复时起计时；实体移除时释放 SG，`inst.sg` 仍可读。不做 Lua 的睡眠 hibernate（醒来补算时间），SG 照常由 prefab 的 update 推进；未绘制时暂停 animover 链，见 `portal.ts` |
| 状态图中的 `AnimDone`、`IsCurrentAnimation`、`animover`、`animqueueover` 与 `PushAnimation` | 在 `componets/src/animstate.ts` 的 `AnimState` 上声明逻辑播放和队列，用生成的 clip 时长（`new Map(Object.entries(CONFIG.clipSeconds))`）按游戏时间发事件，`AnimDone()`／`IsCurrentAnimation(name)` 读同一个队列；Lua 的事件回调检查 `AnimDone()` 时保留该判断；同时将 Play／Push 声明给 `inst.AnimState`，由 sprite 执行同样的播放队列 | `SGstagehand.ts`、`SGrabbit.ts`（`rabbit.ts`） | 绘制驻留可以结算到末帧，熄灭、掉落和状态图时间线仍按各自的 scheduler 推进 |
| `ListenForEvent("animover", fn)` | `playOnce` 的 `complete` | `monkeypillar.ts` | 未绘制时结算，见上；需要等重新绘制时跟 `sprite.art` |
| 循环动画批量绘制 | `assetOptions.instancedAnimations`、`staticBillboard` | `pillar.ts` | 只是绘制方式，非 Lua 调用 |

**`PushAnimation` 不传 `loop`：** 源脚本有 435 处不传，1033 处显式传 `false`，`pillar.lua` 的 `doshake` 也是 `hit` 后不传 `loop` 回到循环的 `idle`，这些都提示默认可能是循环，但引擎实现不在脚本里，尚未证实。移植时先看该动画在上下文里是否应循环，再显式传值，并在汇报里写明。

## 外观与层级

| Lua | TS | 示例 | 差异 |
| --- | --- | --- | --- |
| `AnimState:SetFloatParams(offset, enabled, bob)`、`SetOceanBlendParams(amount)` | `inst.AnimState` 同名方法，写入 sprite json 的 `oceanShading` | `float_fx.ts`、`oceantree_pillar.ts` | 由 animation 的 `oceanShading` 按 `anim.ksh` 起伏、截水线并乘海洋颜色 |
| `OverrideSymbol`（prefab 自身） | `sprite.setSymbolOverride(symbol, archive, source)` | `monkeypillar.ts` | 写入 sprite json，跨休眠保留 |
| `OverrideSymbol`、`Show`、`Hide` 等（共用 `AnimState`） | `inst.AnimState` 同名方法 + 一次 `sprite.setAnimState(inst.AnimState.json, art)` | `sculptingtable.ts`、`player_common.ts` | 只声明一次，不回写快照；`inst.AnimState` 与播放是同一个对象 |
| `OverrideItemSkinSymbol(symbol, skin, source, GUID, fallback)`（装备与浮动物品） | `AnimState.OverrideItemSkinSymbol(symbol, skinArchive, source, inst.id, fallbackArchive)` | `glasscutter.ts`、`componets/src/floater.ts` | 按皮肤 build、基础 build 的顺序解析符号；漂浮时换肤同步更新符号 |
| 装备改写 `owner.AnimState` | `EquipmentAnimState` 插槽（`declareAnimState`） | `equipmentVisual.ts` | 分层，不是后写者生效 |
| `HideSymbol`、`ShowSymbol` | `sprite.setSymbolHidden(symbol, hidden)` | `monkeypillar.ts` | |
| `Hide(layer)`、`Show(layer)` | `sprite.hideLayer`、`sprite.showLayer` | `display/src/spriteState.ts` | |
| `SetMultColour` | `sprite.setColour(rgba)` | `walls.ts` | |
| `SetAddColour` | `inst.AnimState.SetAddColour` 写 sprite json 的 `tint.add` | `freezable.ts`、`componets/src/placer.ts` | 只有加色时实例化的 clip 留在共享批次，由批次的逐实例 `spriteTint` 加上；其他绘制路径用私有材质 |
| 该 prefab 每个实例都相同的 `SetSymbolLightOverride` | `assets.symbolLightOverrides`（地面物品用 `groundItemPrefab` 的同名字段） | `walls.ts` | 写进共享帧，实例仍走共享批次；随实例变化的才用 `inst.AnimState.SetSymbolLightOverride` + `setAnimState`（不合批） |
| `repairable.testvalidrepairfn` / `onrepaired` | `Repairable` 的同名字段 | `walls.ts` | 组件在建立时读取 `health` 与 `workable`，加在两者之后 |
| `repairable.checkmaterialfn`、重物 `SCENE.repairable` 与 `ACTIONS.REPAIR` | `Repairable.checkmaterialfn` 在材质匹配后校验部件，成功消耗后把部件交给 `onrepaired`。右键取身体槽的重物，沿用 `SGwilson` 的 `dolongaction` | `moon_altar.ts`、`moon_fissure.ts`、`sculptures.ts` | 校验回调保留 `WRONGPIECE` 原因，现有动作提交接口返回布尔值。骑乘与 forgerepairable 分支未移植 |
| `moonaltarlinktarget:TryEstablishLink` | `MoonAltarLinkTarget` 查询世界实体，独立维护 link 并先写 link 再调用回调 | `moon_altar.ts` | 同品种与距离由组件判断。三角形验证与建链使用注入的世界服务 |
| `lootdropper:SetChanceLootTable(nil)`、读 `lootdropper.chanceloottable` | `SetChanceLootTable(undefined)`、只读 `chanceloottable` | `sculptures.ts` | 清除共享表后 `GenerateLoot` 不再按表掉落 |
| `AddDefaultRippleSymbols(inst, true, false)` | `inst.sprite.setSymbolOverride` 读取 schema 中的符号、build archive 和源符号 | `bullkelp_plant.ts` | `forest.lua` 预载的 `swimming_ripple.zip` 声明在父株的 `assets.buildArchives` |
| `SetLightOverride` | `sprite.setLightOverride(value)` | `deployPlacer.ts` | |
| `SetSymbolBloom` | `AnimState.SetSymbolBloom(symbol)` | `alterguardian_hat_equipped.ts` | 局部光晕近似 |
| `SetOrientation(OnGround)` | `sprite.setGround(order)` | `atrium_gate.ts` | |
| `SetLayer(LAYER_BACKGROUND)` + `SetSortOrder`（立着的美术） | `sprite.setLayer('background')` + `sprite.setMeshOrder(-.5 + (sortOrder - 3) * .01)` | `molehill.ts`、`cave_entrance.ts` | 地形在组顺序 0 上按 mesh 顺序排列（turf -1～-0.6、雪 -0.55），背景美术留在组顺序 0、用 mesh 顺序排在其上；`setGround` 不接受负的组顺序（会被所有 turf 盖住） |
| `SetOrientation(OnGround)` + `SetLayer(LAYER_BACKGROUND)` + `SetSortOrder` | `sprite.setGround(0)` + `setMeshOrder(...)`，同上 | `cave_hole.ts`、`archive_props.ts` | |
| `SetLayer(LAYER_WIP_BELOW_OCEAN)`（即 `LAYER_BELOW_GROUND`）+ `SetSortOrder(ANIM_SORT_ORDER_BELOW_GROUND.UNDERWATER)` | `sprite.setLayer('background')` + `sprite.setMeshOrder(-1.755)` | `oceantree_pillar.ts` | 排在海洋底色（-1.76）之后、半透明海面（-1.75）之前，海面盖在上面，陆地 turf 也盖住它 |
| `SetOrientation(OnGroundFixed)` + `SetLayer(LAYER_BELOW_GROUND)` + `SetSortOrder(ANIM_SORT_ORDER_BELOW_GROUND.BOAT_LIP)` | `sprite.setGround(0)` + `sprite.setMeshOrder(-1.753)`，再 `setRotation` | `boat.ts`（`boatlip`） | 排在 `UNDERWATER`（-1.755）之后、半透明海面（-1.75）之前，海面盖在上面并给它着色，陆地 turf 盖住它 |
| `SetOrientation(OnGround)` + `SetLayer(LAYER_WORLD_BACKGROUND)` | `sprite.setGround(0)` + `sprite.setMeshOrder(-0.4)` | `boat.ts`（`walkingplank`） | 在 `LAYER_BACKGROUND` 的 mesh 顺序段（-0.5 附近）之上、深度排序的世界层之下 |
| `SetOrientation(OnGround)` + `Transform:SetEightFaced()` | `setGround(0)`（平放、固定在世界里，不随镜头转）+ `SetEightFaced(inst, world.cameraFacing)`（`eightFaced.ts`，按镜头朝向选帧） | `cave_hole.ts`、`archive_props.ts` | 八个帧是同一张图逐 45° 反向旋转（并按镜头俯角拉伸），世界固定的平面配合按朝向选帧，屏幕上的样子保持不变；只有一帧的 OnGround 美术（`pond`、`lava_pond`）就固定在世界里。`cave_hole` 的左侧两个斜向帧是右侧帧的上下翻转，存放位置互换，用 `SetEightFaced` 的第三个参数（`pitFrame`）把 UPLEFT／DOWNLEFT 对调，不改共享的 `facing.ts`。再加 `Transform:SetRotation` 时引擎会把平面随实体转动：`rope_bridge_fx` 八个朝向画的是同一张本地坐标系里的桥，`SetRotation` 同时写根节点的 `transform.setRotation`（见 `rope_bridge.ts`） |
| `SetFinalOffset`（正值） | `sprite.setDepthOffset(true)` | `world_fx.ts` | 不区分具体数值 |
| `SetFinalOffset`（符号跟随者） | `attachFx` 的 `finalOffset` | `display/src/fxAttachments.ts` | 负值在宿主后，正值在宿主前 |
| 独立实体的 `SetFinalOffset`（负值） | `sprite.setBehindFoot(true)` | `ruinsrelic.ts` | 同一脚点上排在其他实体之前（排序层 0），不区分具体数值 |
| `Follower:FollowSymbol` | `sprite.followSymbol`、`attachFx` | `display/src/spriteState.ts` | |
| 只播 clip 的装饰 FX（不换肤、不覆盖符号、不着色、不按朝向选帧）：符号跟随者，或画在宿主之后的子实体 billboard | `new PrefabInstance(id, new SpriteState({ ...clip, plainClips: sprites.archive(...) }), undefined, owner.status)` + `attachFx(key, { sprite, active, sortLayer, composite? })`，不建 display | `acidsmoke_endless.ts`（跟随者）、`flies.ts` 的宿主 `poop.ts`／`stickheads.ts`、`acidsmoke_fx.ts`（子实体） | `plainClips` 声明该 sprite 只播这个 archive 的 clip，`SpriteState` 拒绝其他写入（队列、帧、外观、着色、朝向、跟随者、FX）；display 据此从共享帧画它：有 `composite` 的合成进宿主的帧，没有的（`sortLayer` 2、非 background）作为共享批次里位于宿主原点的实例，都没有自己的 display、sprite 或 model；标签、计时和 `AnimState` 仍在实例上。需要逐实体外观的跟随者照旧用 `createArchiveEntity` 的 `display` |
| `SetFourFaced`、`SetEightFaced` | `sprite.setFacing`、`setFacingRotation` | `lightflier.ts` | |
| `SetTwoFaced` | `sprite.setFacing(twoFacingFromRotation(rotation, heading))` | `birds.ts`、`wormlight_plant.ts` | 左右两向；clip 同时列出左右时左侧镜像绘制。静态实体用短路的 `watchSignal(cameraHeading, …, active)` 跟随镜头朝向 |
| `Physics:SetMotorVel(x, y, z)` 带竖直分量、`Physics:Stop`、落地 `Teleport(x, 0, z)` | 实例的 `motor`（源单位，前／上／右）由逐帧更新积分到位置，`GetHeight()` 返回源单位高度 | `birds.ts` | 不绑定刚体；只有飞离和下落的鸟会离开地面 |
| `SetSkin`、皮肤 | `sprite.setSkinSource`，换肤写 `inst.skinId` | `wormhole.ts` | 没有源皮肤就不做 |
| 皮肤 init_fn 生成 `SKIN_FX_PREFAB` 子实体（`SpawnPrefab(skin_fx[1])` + `entity:SetParent` + `OverrideItemSkinSymbol`），`clear_fn` 移除它 | 在 `fn` 里用 `createRenderEffect` 跟随 `inst.sprite.skinId`：换肤先执行 `clear_fn` 再执行 `init_fn`；子实体按上面 `entity:SetParent` 的写法构造并 `attachFx`，皮肤符号用子实体的 `setSkinSource({ symbols })` 与 `skinId` | `rabbithouse.ts` | 皮肤在读档的 `OnLoad` 之前生效，烧毁的读档再由 `burntup` 移除子实体 |
| 皮肤 init_fn 只调 `OverrideItemSkinSymbol(sym, build, sym, ...)` | `PrefabEntityDefinition`／`BuildingDeclaration` 的 `skinSymbols` | `definitions.json` 的 `moondial`、`researchlab4` | 不写 init_fn 或 AnimState override |
| 皮肤下仍取基础 build 的 symbol、皮肤 archive 自带的动画层 | `baseSymbols`、`skinAnimationBanks`（按皮肤名） | `definitions.json` 的 `researchlab`、`researchlab2` | display 负责合成 |

## 组件、事件与存档

| Lua | TS | 示例 | 差异 |
| --- | --- | --- | --- |
| `inst:AddComponent("x")` | `const x = addComponent(this, 'x', X, ...args)`（`src/components.ts`） | `moontree.ts` | 只能这样加组件，见 [AGENTS.md](../AGENTS.md#components)；`inst:RemoveComponent("x")` 用 `removeComponent`；`entityreplica.lua` 可复制组件（`combat`、`health`、`inventory` 等）由它们按 `ReplicateComponent`／`UnreplicateComponent` 增删 `_x`／`__x` 标签，`FindEntities` 照 Lua 用 `_combat` 等必需标签；查有没有实现：`dst-lua-inventory.py` |
| `edible.foodtype`、`edible.secondaryfoodtype` | `Edible` 的同名属性 | `food.ts` | 组件为两种食物类型各添加 `edible_<type>` 标签，普通锅料理的类型来自 `preparedfoods.ts` |
| `edible:SetOnEatenFn(fn)` | `Edible.SetOnEatenFn(fn)`，`OnEaten` 在推送 `oneaten` 前调用 `fn(inst, eater)` | `mandrake.ts`（`oneaten_raw`） | 香料温度与 `eatensound` 未移植 |
| `damagetypebonus:AddBonus(tag, source, multiplier)`、`weapon:GetDamage(attacker, target)` | `DamageTypeBonus.AddBonus(tag, source, multiplier)`、`Weapon.GetDamage(attacker, target)` | `glasscutter.ts`、`componets/src/weapon.ts` | 武器组件按目标标签读取倍率，`Combat.CalcDamage` 传入实际目标 |
| `tool:EnableToughWork(true)`、`workable:ShouldRecoil(worker, tool, numworks)` | `Tool.EnableToughWork`、`Workable.ShouldRecoil` | `multitool_axe_pickaxe.ts`、`stategraphs/src/componentactions.ts` | 共享动作把工具传给 `WorkedBy`，由目标组件判断是否把工作量减为 0。反冲动画事件未接入 |
| `inst:AddComponent("watersource")`、`watersource.available`、`onusefn`、`override_fill_uses` | `addComponent(inst, 'watersource', WaterSource<Inst>)`（`componets/src/watersource.ts`） | `pond.ts`、`ice.ts` | `available` 的 setter 增删 `watersource` 标签；结冰的池塘设为 `false` |
| `inst:WatchWorldState("moonphase", fn)` 之后在回调里 `StopWatchingWorldState` | 按当时的 `moon.value.phase` 建 `createEffect`，相位不同时调用 `fn`；`fn` 先停掉该 effect | `hotspring.ts`（`watchMoonPhase`） | 停止函数存在实例上，移除时也要停 |
| `inst:AddComponent("bathingpool")`、`SetRadius`、`GetRadius` | `addComponent(inst, 'bathingpool', BathingPool)`（`componets/src/bathingpool.ts`），半径用世界单位 | `hotspring.ts` | 只有半径；占用者、`EnterPool`／`LeavePool` 和 SOAKIN 未移植 |
| `inst:AddComponent("fillable")`、`overrideonfillfn`、`showoceanaction` | `addComponent(inst, 'fillable', Fillable<Inst>)`（`componets/src/fillable.ts`） | `wateringcan.ts` | 只移植了 `overrideonfillfn` 分支；`filledprefab` 和 `FILL_OCEAN` 未移植 |
| `inst:AddComponent("wateryprotection")`、`SpreadProtection(target)`、`SpreadProtectionAtPoint(x, y, z)` | `addComponent(inst, 'wateryprotection', WateryProtection<Inst>, query)`；`SpreadProtectionAtPoint(point)` | `wateringcan.ts` | `query` 是 TheSim:FindEntities，半径按 DST 单位传入。熄火不带 `heatpct`；湿度和 `farming_manager` 土壤水分未移植 |
| 物品的 `finiteuses:SetUses(n)`、`GetUses()`、`usesdepleted` 标签 | `FiniteUsesComponent.setUses(n)`、`GetUses()`；`usesdepleted` 由用量派生（`DerivedTags`） | `wateringcan.ts` | 没有 `onfinished` 的物品用 `setOnFinished(() => true)` 留在 0 次用量；库存规格写 `keepsDepleted`，存档才接受 0 |
| `shadowlevel:SetDefaultLevel(level)`、`GetCurrentLevel()` | `ShadowLevel` 的同名方法 | `multitool_axe_pickaxe.ts` | 组件持有等级和标签，构造的默认等级不入档 |
| `planardamage:SetBaseDamage`、`AddBonus`／`RemoveBonus(src, bonus, key)`、`GetDamage()` | `PlanarDamage` 的同名方法（`componets/src/planardamage.ts`） | `pickaxe_lunarplant.ts` | 组件持有基础值、乘数和加成；战斗结算 spdamage 未接入 |
| `MakeForgeRepairable(inst, material, onbroken, onrepaired)`、`forgerepairable:Repair(doer, item)` | `MakeForgeRepairable`（`standardcomponents.ts`）、`ForgeRepairable` | `pickaxe_lunarplant.ts` | 只有 finiteuses 分支；`_onbroken` 把装备中的物品卸回物品栏后调用 onbroken，物品保留。`repairable` 由 finiteuses 派生 `forgerepairable_<material>` 标签 |
| `forgerepair:SetRepairMaterial(material)`、`SetOnRepaired(fn)`、`OnRepair(target, doer)` | `ForgeRepair` 的同名方法（`componets/src/forgerepair.ts`） | `lunarplant_kit.ts` | 材料派生 `forgerepair_<material>` 标签；只有目标 finiteuses 分支（armor、fueled 分支没有可锻造修复的已移植物品）。套件先消耗自己（有最大耐久时 `use(1)`，否则堆叠减一），再调用 onrepaired，最后一个套件被移除后回调仍会执行 |
| 移除后重加 `equippable`（`RemoveComponent("equippable")`、`SetupComponents`） | `AddHandEquippable`（`handEquippable.ts`） | `pickaxe_lunarplant.ts` | 物品栏的 `configure` 只在首次添加规格里的 `equippable`，移除后不会被重新配置加回 |
| `inst:AddComponent("savedrotation")`（`dodelayedpostpassapply`） | `addComponent(inst, 'savedrotation', SavedRotation)`；读档由通用的 post pass 调用组件的 `LoadPostPass(newents, saved)`，prefab 不需另外接 | `furniture_chairs.ts` | `OnSave` 读 `inst.transform.rotation`（度）；`LoadRotation` 与 `SetRotation` 相同（船未移植）。四向实体按 `lightninggoat.ts` 覆盖 `setRotation`，同时写 `sprite.setFacingRotation(deg, 4)` |
| `childspawner:SpawnChild(target)`、`childspawner:SetRareChild(child, chance)` | `ChildSpawner.SpawnChild(target)`、`ChildSpawner.SetRareChild(child, chance)` | `slurtlehole.ts` | 子 prefab 由世界注册；未注册时 `SpawnChild` 返回 `undefined`，`childreninside` 不变 |
| `inst:AddComponent("spawner")`、`spawner:Configure(childname, delay, startdelay)`、`spawner.onvacate = fn` | `addComponent(inst, 'spawner', Spawner<Child>, scheduler, spawn, 0)`，再 `spawner.Configure(...)`；`spawn` 是 `SpawnPrefab(childname)`，子 prefab 没有移植时返回 `undefined`（如 Lua 的 nil，`ReleaseChild` 跳过）；`onvacate` 写成 `child => onvacate(inst, child)` | `rabbithouse.ts`、`molehill.ts` | `WorldSettings_Spawner_SpawnDelay` 的外部计时未移植，组件用自己的计时；组件自己 `OnSave`／`OnLoad`／`LoadPostPass`：屋内的子实体由属主注入的 `SpawnSaveRecord` 恢复，屋外的按 `newents` 认领（`molehill.ts`）；子实体回家／离开用 `RemoveFromScene`／`ReturnToScene` |
| `WorldSettings_ChildSpawner_*Period` 和 `WorldSettings_ChildSpawner_PreLoad` | `ChildSpawner.UseExternalTimers` 绑定 `WorldSettingsTimer`。 `ChildSpawnerPreLoad` 转换旧计时字段。 `ReleaseAllChildren` 由组件按正常与应急人口结算 | `beehive.ts`、`wasphive.ts` | 计时器按 tuning 周期归一化存档。场景通过 prefab 的依赖注入提供独立子实体的构造接口 |
| `playerprox:SetPlayerAliveMode(AliveOnly)` 和 `SetOnPlayerNear(fn)` | `SetPlayerSearch` 注入同世界的玩家查询， `SetPlayerAliveMode` 过滤死亡和幽灵。位置变化由现有 PlayerPositions 信号驱动 | `wasphive.ts` | 近邻回调收到实际目标实体。技能判定仍在 prefab 回调 |
| `inst:AddComponent("occupiable")` 的 `OnSave`／`OnLoad`（`SpawnSaveRecord` 出占用者再 `Occupy`） | `addComponent(inst, 'occupiable', Occupiable<Item, Inst>, record => restoreWorldItem(inst, record))`：组件自己存取 `occupiable.occupant`，`SpawnSaveRecord` 由属主注入 | `birdcage.ts` | prefab 的 `OnSave`／`OnLoad` 不再写或读占用者；鸟笼的架上物品在 `OnLoadPostPass` 放回架子 |
| `inst:AddComponent("sittable")` | `addComponent(inst, 'sittable', Sittable)`（`componets/src/sittable.ts`） | `furniture_chairs.ts`、`ruinsrelic.ts` | `cansit` 由占用者派生（`DerivedTags`）；SIT 动作与坐者未移植，没有地方设置占用者 |
| `inst:AddComponent("activatable")`、`activatable.OnActivate = fn`、`quickaction` 等字段 | `addComponent(inst, 'activatable', Activatable)`（`componets/src/activatable.ts`），字段同名；`OnActivate` 返回 `true`／`false`／`{ ok: false, msg }`（Lua 的 `false, msg`） | `sewing_mannequin.ts` | `inactive`、`quickactivation` 等标签由字段派生（`DerivedTags`）；`ACTIVATE` 动作、`GetActivateVerb` 的动作文字和 SGwilson 的 `doshortaction`／`dolongaction` 已接；`dostandingaction`、`engineering`／`wx78_backupbody` 分支、`OverrideActivateVerb` 未移植 |
| 非玩家的 `inventory:Equip(item)`、`Unequip(eslot)`、`GetEquippedItem(eslot)`、`SwapEquipment(other, eslot)`、`DropEverything(ondeath, keepequip)` | `CreatureInventory` 同名方法（`inventory/src/creatureInventory.ts`），`eslot` 用项目的 `'hand'`／`'head'`／`'body'`；`OnSave`／`OnLoad` 按 `EQUIPSLOTS` 名读写 `equip`，`isloading` 在读档装备期间为真 | `sewing_mannequin.ts` | 装备的画法与玩家相同：宿主设 `inst.OpenEquipmentView = createEquipmentViews(inst, presentation)`，并 `sprite.setAnimState(inst.AnimState.json, art)`；仍被别的持有者拿着、或成堆的物品不装备。`ApplyDamage` 不算装备的护甲 |
| `trader.acceptnontradable = true`（`alltrader`） | `trader.acceptsNonTradable = true` | `sewing_mannequin.ts`、`sculptingtable.ts` | 拿着任意物品左键点 `alltrader` 由 `USEITEM.inventoryitem` 给出 `GIVE`；`deleteitemonaccept = false` 时 `AcceptGift` 先 `inventory:GiveItem`（满了就掉在地上）再调用 `onaccept` |
| `talker.fontsize`／`font`／`colour`／`offset` | `Talker` 同名字段 | `sewing_mannequin.ts` | 只保存配置，头顶文字的样式还没用它们 |
| `inst.components.workable.workleft = n`（直接写字段） | `workable.WriteWorkLeft(n)` | `moon_fissure.ts` | 不钳制、不改 `workable` 开关；`SetWorkLeft` 至少为 1 |
| `finiteuses:SetModifyUseConsumption(fn)`、`OnUsedAsItem(action, doer, target)` | `FiniteUses`／`FiniteUsesComponent` 同名方法，动作键用 TS 字符串；成功使用后先应用效率倍率，再调用 prefab 注册的倍率回调 | `oar.ts` | 木桨的划船入口尚未接入，组件可结算三种动作的耐久 |
| `inventoryitem:MakeMoistureAtLeast(min)` | `InventoryItem.MakeMoistureAtLeast(min)` 调实体的同名接口；木桨把它转发给 `InventoryItemMoisture` | `oar.ts`、`floater.ts` | 海面着水走常规落地事件。湿度与湿润状态由组件存档 |
| `workable:Destroy(destroyer)` | `workable.Destroy(destroyer)` | `nightmaregrowth.ts` | 以剩余的全部工作量调用 `WorkedBy` |
| `trap:SetBait`、`trap:Harvest`、`trap:DoSpring` | `Trap` 同名方法 | `components/trap.ts` | 组件保存诱饵与捕获物，SG 在夹合动画结束时提交捕获，`CHECKTRAP` 在玩家动作点提交收获 |
| `inventoryitem.trappable`、`lootdropper.trappable`、`perishable:LongUpdate(dt)` | 同名字段及方法 | `packages/componets/src/` | 捕获组件根据原版标志选择收留方式，取出捕获物后结算陷阱内经过的时间 |
| `lootdropper:SetLootSetupFn(fn)` | `lootdropper.SetLootSetupFn(fn)` | `support_pillar.ts` | 每次生成掉落前调用，通常在里面 `SetLoot` |
| `lootdropper:AddRandomLoot(prefab, weight)`、`numrandomloot`、`chancerandomloot`、`AddRandomHauntedLoot`、`ClearRandomLoot`、`GetLuckyUser()`、`GetChance(chance)` | 同名方法和字段 | `packages/componets/src/lootdropper.ts` | 与 Lua 一样，`SetLoot` 也会清空几率掉落和随机掉落；`SetLoot(undefined)` 表示没有固定掉落。`GetLuckyUser` 依次取仍有效的 `health.causeofdeath` 和 `workable.lastworker`。没有幸运值，所以 `GetChance` 原样返回概率 |
| `inst:AddComponent("cookable")`、`cookable.product`、`cookable:SetOnCookedFn(fn)`、`cookable:Cook(cooker, chef)` | `addComponent(inst, 'cookable', Cookable, spawn)`，`spawn` 是 `prefab => spawnWorldItem(inst, { itemId: prefab, count: 1 })`；`product` 为字符串或 `(inst, cooker, chef) => prefab` | `rabbit.ts` | 构造时加 `cookable` 标签。`Cook` 先调 `oncooked`，再生成产物；非 `smallcreature` 的产物保留生食损失新鲜度的一半。`cooker` 组件和 COOK 的火堆分支未移植，产物的放置或给予由调用方负责 |
| `health.murdersound`、`inst.incineratesound`、`FunctionOrValue(sound, item, doer)` | `health.murdersound = getmurdersound`；`inst.incineratesound = getincineratesound` | `rabbit.ts` | `Incinerator` 焚烧时依次取 `incineratesound`、`health.murdersound`、`murderable.murdersound` 播放，并向 doer 推 `murdered`（有 `combat` 时再推 `killed`），`stackmult` 取 `stackable:StackSize()`。MURDER 动作未移植 |
| `health:DoFireDamage(amount, doer, instant)`、`GetFireDamageScale()`、`fire_damage_scale`、`externalfiredamagemultipliers`、`vulnerabletoheatdamage` | 同名方法和字段 | `packages/componets/src/health.ts`；`propagator.ts` 的热量伤害 | 推送 `startfiredamage`／`changefiredamage`／`firedamage`／`stopfiredamage`，每秒最多 `MAX_FIRE_DAMAGE_PER_SECOND`（120）。Lua 每帧的 `OnUpdate` 改为在最后一次火焰伤害后 `FIRE_TIMEOUT` 加一帧时检查。`Make*Propagator` 的 `damages`／`damagerange` 随尺寸设置，燃烧实体自身也受伤。未移植：`burnable:GetControlledBurn()` 的伤害系数、propagator 的 `source` 与 `pvp_damagemod`、replica 的同步、`SmotherSmolder` 与拾取闷烧物品的伤害（没有调用方） |
| `constructionsite:RemoveMaterial`、`DropAllMaterials` | `constructionsite.RemoveMaterial(prefab, num)`、`DropAllMaterials(drop)` | `support_pillar.ts` | 由 prefab 传入的 `drop` 生成掉落物 |
| 组件回调（`SetOnFinishCallback` 等） | 同名方法 | `chesspieces.ts` | 回调写在所属 prefab 模块 |
| `combat:SetOnHit(fn)`、`combat:SetTarget(nil)`（清空目标） | `combat.onhitfn = fn`；`combat.DropTarget()`；`combat.SetTarget(target)` 设置目标并推 `newcombattarget` | `tentacle_pillar.ts`、`fence.ts`、`tentacle.ts` | `SetTarget` 按 `IsValidTarget`、`ShouldAggro`（`SetShouldAggroFn`、`SetShouldAvoidAggro`、`AddNoAggroTag` 等）和躲藏中的玩家校验后替换目标；`DropTarget()` 推 `droppedtarget`。目标跟踪监听（`enterlimbo`／`onremove`）和 keep-target 的组件更新未移植 |
| `inst:AddComponent("combat")`、`combat:GetWeapon()` | `addComponent(inst, 'combat', Combat)`（`componets/src/combat.ts`）；`combat.GetWeapon()` 返回 `inventory:GetEquippedItem('hand')` 中带 `weapon` 组件的物品实体 | `tentacle.ts`、`src/playerInteraction.ts` | 冷却和时间戳读 `inst.GetTime()`，inst 要先绑定调度器；`laststartattacktime` 按 Lua 从 0 开始，所以世界时间未过 `min_attack_period` 前不能攻击。`weapon` 参数和 `attacked`／`onattackother` 等事件里的 `weapon` 都是物品实体，武器组件在 `weapon.components.weapon`。`IsValidTarget`、`CanTarget`、`CanBeAttacked(attacker)` 按 `combat_replica.lua` 实现（项目没有 replica）；`SetRange` 和 `ShareTarget` 的距离用世界单位，调用方用 `dstUnitsToWorld` 换算 |
| `combat:SetRetargetFunction(period, fn)`、`TryAttack()`、`StartAttack()`、`DoAttack()` | `combat.SetRetargetFunction(period, fn)`（在 inst 的调度器上注册周期任务，首延迟 `period * math.random()`）、`combat.TryAttack(target?)`、`combat.StartAttack()`、`combat.DoAttack(target?, weapon?, projectile?)` | `tentacle.ts`、`SGtentacle.ts` | `TryAttack` 保留 attack 标签、目标有效、冷却、sg busy/hit 与攻击距离判断；`DoAttack` 的目标缺省为 `combat.target`、武器缺省为 `GetWeapon()`，打不到时推 `onmissother`，不返回值（同 Lua）。伤害为 0 的攻击按 Lua 推 `blocked` 而不是 `attacked` |
| `inst.components.sanityaura.aurafn = fn`、`fallofffn = fn` | `SanityAura.aurafn`／`fallofffn` 字段，`GetBaseAura(observer)`／`GetAura(observer)` 按源计算 | `moon_fissure.ts` | 光环值随状态变化用 `aurafn`，固定值用 `aura`；`max_distsq` 和 `distsq` 用 DST 单位。玩家的 `Sanity.OnUpdate` 每帧汇总 20 单位内的光环；同 `SetBaseAuraName` 只算一次；骑乘坐骑的光环未移植 |
| `inst:AddComponent("mine")`、`SetRadius`／`SetAlignment`／`SetOn*Fn`／`SetTestTimeFn`／`SetReusable` | `addComponent(inst, 'mine', Mine<Inst>, scheduler, WORLD_SCALE)`（`componets/src/mine.ts`），半径按 DST 单位传 | `trap_starfish.ts` | `mineactive`／`minesprung` 是派生标签；搜索按 Lua 用 `_combat` 标签；`SetSearchTags`／`SetSearchTestFn` 与 `ProfileStatsAdd` 未移植 |
| `inventoryitem:InheritMoisture(moisture, iswet)` | `inst.components.inventoryitem.InheritMoisture(moisture, iswet)` | `trap_starfish.ts` | 只保留是否潮湿，不保留湿度数值 |
| `inst:AddComponent("hull")`、`SetRadius`／`SetBoatLip`／`AttachEntityToBoat`／`SetPlank` | `addComponent(inst, 'hull', Hull)`（`componets/src/hull.ts`），偏移按 DST 单位传；子实体的显示再由 prefab `attachFx` | `boat.ts` | `SetBoatLip` 的平台跟随者（下一帧放到船上）改为挂在船原点的子实体：船不会移动。`OnDeployed` 调 `PushAwayItemsOnBoatPlace`（`componets/src/componentutil.ts`），只推动有 `inventoryphysics` 的物品，其他实体的 `Launch2` 未移植 |
| `walkableplatform`、`TheWorld.components.walkableplatformmanager` | `addComponent(inst, 'walkableplatform', WalkablePlatform, manager)`，`WalkablePlatformManager` 由 prefab 注册时按世界创建（`componets/src/walkableplatform.ts`） | `boat.ts` | 有半径、UID（`OnSave` 时分配，读档时登记）和 `GetEmbarkPosition`；`OnRemoveEntity` 推 `onsink` 后调用 `DestroyObjectsOnPlatform`（`walkablePlatformMap.ts`，构造时注入），按半径找出平台上的实体，物品落水、其余走 `DestroyEntity`；站在平台上的实体列表（`objects_on_platform`）与随船移动未移植，世界存档的 `lastuid` 不导入。`player_collision_prefab` 不生成实体，由 `walkablePlatformMap.ts` 的 `PlayerCollisionAllows` 当作玩家的可通行判断 |
| `inst:GetCurrentPlatform()`、`Map:GetPlatformAtPoint`、`Map:GetNearestPlatformInDirection` | `inst.GetCurrentPlatform()`；`GetPlatformAtPoint(inst.TheSim, x, z)`、`GetNearestPlatformInDirection(...)`（`walkablePlatformMap.ts`） | `locomotor.ts` | 引擎的平台跟随未移植：实体的平台就是覆盖其位置的平台，有 `ignorewalkableplatforms` 标签时为空 |
| `locomotor:SetAllowPlatformHopping`、`EnableHopDelay`、`hop_distance_fn`，`embarker` | 玩家：`ConfigurePlayerLocomotor(inst, locomotor, map)`；`addComponent(inst, 'embarker', Embarker, WORLD_SCALE, componentUpdates)` | `player_common.ts`、`locomotor.ts` | 跳船扫描在场景的 `Locomotor.update` 里、岸边挡住之前进行。hop delay 的 tick 按 `FRAMES` 计；船不移动，所以只有两条船之间的跳跃免延迟 |
| `boatring`／`boatringdata`／`boatphysics`／`hullhealth` | `componets/src/boatring.ts`、`boatphysics.ts`、`hullhealth.ts` | `boat.ts` | 只有存档字段与查询；转向、移动、碰撞和漏水未移植 |
| `MakePlacer(name, bank, build, anim, onground)` 加 `postinit_fn` 设的图层，作为物品 `deployable` 的放置预览 | `Deployable` 的 `placer: { bank, build, animationArchive, animation, ground: { meshOrder, depthOffset } }`（`CUSTOM` 模式也可给 `placer`） | `boat.ts`（`boat_item_placer`） | `ground` 让预览平放；不给时按公告板绘制 |
| `inst:AddComponent("placer")` 及 `snap_to_tile`／`snap_to_meters`／`fixedcameraoffset`／`onupdatetransform`／`oncanbuild`／`oncannotbuild`／`LinkEntity`／`testfn`／`can_build` | `addComponent(inst, 'placer', Placer<PrefabInstance>, placerWorld)`（`componets/src/placer.ts`），同名字段；`placerWorld` 注入 `TheInput.GetWorldPosition`（指针的地面点）、`TheCamera.GetHeading` 和 `Map.GetTileCenterPoint` | `buildingPlacer.ts`、`deployPlacer.ts`、`gridplacer.ts`、`fence.ts`（`placerupdate`）、`furniture_chairs.ts` | 建筑的 `MakePlacer(..., fixedcameraoffset, facing)` 写在 `BuildingPlacerSpec` 的 `fixedcameraoffset`／`facing`；`facing` 让预览成为 `FacedPlacerInstance`，`SetRotation` 同时按 4／6／8 向写 `setFacingRotation`。拥有者每帧调 `OnUpdate`（`StartWallUpdatingComponent`），按 `playercontroller.lua` 设 `SetBuilder` 和 `testfn`；指针不在地面时 `testfn` 报 `mouse_blocked`、位置不动。可建／不可建照 Lua 用 `SetAddColour`，共享批次按实例加色，预览留在批次里。手柄、轴对齐、船沿、`snaptogrid`、`snap_to_half_tile`、`GetDeployAction`、部署辅助圈和物品栏图标事件未移植 |
| `Map:CanDeployBoatAtPointInWater`、`IsDeployPointClear2`、`IsSurroundedByWater` | `DeployMap.canDeployBoatAtPointInWater`（`deployMap.ts`）、`IsDeployPointClear2`（`mapEntities.ts`） | `boat.ts`（`boat_item`） | 参数按 DST 单位传；没有鼠标悬停实体参数 |
| `entity:SetParent` 的子实体在父实体下有局部偏移（`Transform:SetPosition(x, 0, z)`） | 子实例 `setPosition` 写局部坐标；`attachFx` 不改它的根节点位置 | `boat.ts`（`walkingplank`） | |
| `inventoryitem:SetOnDroppedFn(fn)`、`SetOnPutInInventoryFn(fn)` | 同名方法 | `fireflies.ts` | `ondropfn` 在 `OnDropped` 推 `ondropped` 之前调用，与 Lua 相同；只推事件不会调用它们 |
| `POINT.inventoryitem` → `ACTIONS.DROP` | `PlayerActionPicker` 左键收集光标槽的 DROP，`actionfns.ts` 在 `doshortaction` 的执行帧调用 `InventoryStore.DropItem` | 光标槽内的 `pinecone` | 走到目标点后丢整堆，提交时重验库存归属。 |
| `tree:growfromseed()` | `EvergreenInstance.growfromseed()` | `pinecone_sapling.ts`、`evergreens.ts` | 设置第一阶段后播种子生长，再将随机 sway 加入队列。 |
| `inst:WatchWorldState("isnight", fn)`（只在值变化时调用） | 世界 `Cycle` 信号上的 `createMemo` + `createEffect`，比较上一次的值再调用，`inst.onRemove` 里停止 | `fireflies.ts`（`WatchIsNight`） | |
| `inst:ListenForEvent(event, fn, source)`、`PushEvent`、`RemoveEventCallback` | 同名方法 | `mushroom_light.ts` | `fn(inst, data)`，`inst` 是推送事件的实体；`source` 监听别的实体，双方记账，任一方 Remove 时自动解除；`ListenForEvent` 另返回取消函数；`PushEvent` 在 `inst.sg` 监听该事件时转发给它，再转给 `inst.brain`，不要再手写转发；不用 `model` 事件 |
| `TheWorld:PushEvent("atriumpowered", ispowered)` 与以 `TheWorld` 为 source 的 `ListenForEvent` | 用场景注入的 `worldEvents.emit`／`on`，随实例移除退订 | `atrium_gate.ts`、`atrium_fence.ts` | 大门的读档后阶段派发已供电事件。 |
| `IsAnyPlayerInRangeSq(x, y, z, rangesq)`（未指定 `isalive`） | 对世界注入的玩家按 `inst.IsVisible()` 和 `distanceToSquared(...) < rangesq` 查询，平方距离用世界单位 | `atrium_fence.ts` | 可见的玩家均参与，包括可见的玩家鬼魂。 |
| 事件的 `data`（如 `{ name = name }`） | 推送方在 `EntityEventData`（`componets/src/entityEvents.ts`）登记数据形状；prefab 自己推的事件在推送方旁用 `declare module '../../componets/src/entityEvents'` 补登记 | `timer.ts`、`player_common_extensions.ts` | `ListenForEvent`、`PushEvent`、`EventHandler`、`sg.listenForEvent` 按事件名推出 `data` 类型，监听方不再写 `data as`；已登记事件 `PushEvent` 必须带数据（数据可缺省的事件除外），未登记事件的 `data` 是 `unknown`；组件的结构接口用 `EventListening['ListenForEvent']` |
| `inst:WatchWorldState("nightmarephase", fn)`（只影响外观） | `watchNightmarePhase(inst, world.getWatchWorldContent, fn)` | `atrium_statue.ts`、`ruins_statue_mage.ts` | 睡眠时不跟随；睡眠中变过的阶段在醒来时以 `instant` 调用一次 |
| `inst:WatchWorldState("nightmarephase", fn)`（影响存档） | `followNightmarePhase(inst, world.getWatchWorldContent, fn)` | `nightmarelight.ts`、`nightmarefissure.ts` | 睡眠时照常跟随 |
| `inst:WatchWorldState("snowlevel", fn)` | `world.getWatchWorldContent(WorldContentKey.SnowLevel, cleanup)` + `createRenderEffect` | `pond.ts` | 也有注入的世界信号；按相邻 prefab 选用；雪层显隐不用它，见 `MakeSnowCovered` |
| `require("stategraphs/commonstates")` 的 `CommonStates.Add*States`、`CommonHandlers.On*` 与其局部函数 | `stategraphs/src/commonstates.ts` 的 `CommonStates`、`CommonHandlers`；局部函数（`onattacked`、`try_goto_electrocute_state`、`update_hit_recovery_delay` 等）以 Lua 名导出，SG 不另抄一份 | `SGgrassgekko.ts` | 状态实例实现 `CommonStatesInst`；尸体状态、落水和触电特效未移植，`spawn_electrocute_fx` 不生成实体 |
| `inst.sg.mem`（`burn_on_electrocute`、`noelectrocute`、`nocorpse`） | `sg.mem`（`StateGraphMem`），换状态不清空 | `grassgekko.ts` | 只声明已用到的字段 |
| SG／brain 中有名或匿名的 Lua 函数 | 模块顶层 `luaFunction('<Lua 名>', fn)`（`componets/src/luaTrace.ts`），匿名函数用快照的 `function@<行号>`；回调调用它，不内联 | `SGgrassgekko.ts`、`grassgekkobrain.ts`、`braincommon.ts` | 只有测试装了 `traceLuaCalls` 才记录；记录的参数个数取形参个数，与 Lua 录制一致 |
| stategraph 的全局 `EventHandler`；`GoToState` 推的 `"newstate"` | `sg.listenForEvent(name, fn)`；`sg.onNewState(fn)` | `SGwilson.ts` | `listenForEvent` 决定 `isListeningForEvent`，即 `inst:PushEvent` 会不会转发；`newstate` 不是 sg 事件，`listenForEvent('newstate')` 会抛错 |
| `sg.mem.x`（跨状态保留）与 `sg.statemem.x`（GoToState 时清空） | `sg.mem`、`sg.statemem`，类型来自 `StateGraphSpec` 的 `mem` | `SGtentacle.ts` | `mem` 在图的整个生命周期内保留；`statemem` 每次进入状态重置 |
| `inst:DoTaskInTime(t, fn)` | `inst.DoTaskInTime(t, fn)`（`fn(inst)`） | `monkeypillar.ts` | 返回 `EntityTask`（`Cancel()`、`NextTime()`），Remove 自动取消，`onRemove` 里不再手写取消；Lua 的额外参数写进闭包。不要再为实体计时 `new ComponentTimer` 或调 `scheduler.schedule` |
| `inst:DoPeriodicTask(t, fn, initialdelay)` | `inst.DoPeriodicTask(t, fn, initialdelay)` | `nightmarerock.ts` | 同上；回调里 `Cancel()` 自己即停止 |
| `inst:PushEventInTime(t, event, data)`、`inst:CancelAllPendingTasks()` | 同名方法 | `entityScript.test.ts` | |
| `GetTaskRemaining(task)`、`task:NextTime()` | `GetTaskRemaining(task, now)`（`prefabInstance.ts`）、`task.NextTime()` | `phonograph.ts` | 无任务或已结束返回 -1；`now` 用 `inst.GetTime()` 或所在 scheduler |
| 任务所用的 `scheduler`（引擎全局） | `inst.BindScheduler(world.scheduler)` | `evergreens.ts` | `PrefabEntityManager.spawn` 在 `fn` 之后注入世界 scheduler，物品由 `ItemEntity.BindPerishWorld` 注入；`fn`／构造函数里就要计时的 prefab 先自己调用。改绑时挂起任务保留剩余时间 |
| `inst.OnSave`、`inst.OnPreLoad`、`inst.OnLoad` | 在 `fn` 里把模块顶层函数 `(inst, data)` 赋给同名字段 | `cavein_boulder.ts`、`ruinsrelic.ts` | `SetPersistData` 先调用 prefab 的 `OnPreLoad`，再读取已挂载组件各自的存档，最后调用 prefab 的 `OnLoad`。未配置的物品执行 `OnPreLoad` 后先恢复堆叠和使用次数，其余组件和最终 `OnLoad` 在物品配置后执行 |
| `inst.OnLoadPostPass`、组件的 `LoadPostPass(newents, data)` | 在 `fn` 里 `inst.OnLoadPostPass = OnLoadPostPass`（模块顶层函数 `(inst, newents, data)`）；组件实现同名方法 `LoadPostPass(newents, saved)` | `furniture_chairs.ts`（`savedrotation`）、`atrium_gate.ts`、`dragonfly_spawner.ts`（`newents` 找子实体）、`farm_plow.ts`（土地按存档 ID 找犁，犁恢复钻地） | `EntityRegistry.restoreAll` 在本次读档的全部实体都恢复后，按读档顺序对每个实体调用 `PrefabInstance.LoadPostPass`（`gamelogic.lua` `PopulateWorld` → `EntityScript:LoadPostPass`）：先对存档里有记录的组件调用 `LoadPostPass`，再调 `inst.OnLoadPostPass`；期间 `POPULATING` 为 true。`c_spawn`、物品栏／容器里恢复的物品和 `world:LoadPostPass` 不走这一步。不要用 `onSpawned` 或 `DoTaskInTime(0)` 代替它：前者在 `c_spawn` 时也会运行，后者晚一帧 |
| 物品上的 `inst.onuse = fn`（`SGwilson` 的 `SLEEPIN` ActionHandler 调用 `invobject:onuse(inst)`） | `ItemEntity.onuse = onuse_x`（模块顶层函数 `(inst, sleeper)`，`sleeper.AnimState` 只有 `OverrideSymbol`） | `bedroll.ts` | 只有睡袋类物品设置；`SleepingBag.onwake` 收到的是组件宿主，物品专属逻辑用 `instanceof ItemEntity` 收窄 |
| `bundler:CanStartBundling`／`StartBundling`／`StopBundling`／`FinishBundling`／`OnFinishBundling`／`OnSave`／`OnLoad` | `Bundler`（`componets/src/bundler.ts`），由组件 scaffold 填写 | `src/playerBundler.ts` 加到玩家 | `SpawnPrefab(bundlingprefab)` 经共享 manager 的 `spawnAs`，`entity:SetParent` 是 `AddChild`；`container:RemoveItemBySlot` + `inventory:GiveItem(item, nil, pos)` 是 `inventory.extract` + `GiveItem`；`SpawnSaveRecord(data.bundling)` 是生成容器后调用其 `OnLoad`。`skin_id`（服务器皮肤所有权）未建模；无物品栏宿主的 `DropItem` 分支不适用于玩家 |
| `GetActionFailString(inst, action, reason)` | `componets/src/stringutil.ts` | `stategraphs/src/bundle.ts`（`WRAPBUNDLE`） | 字符串由 `import-speech.py` 的 `ACTIONFAIL_ACTIONS` 白名单导入，另导入各角色的 `ACTIONFAIL_GENERIC` |
| `unwrappable:WrapItems`／`Unwrap`／`OnSave`／`OnLoad`，`bundlemaker` | `Unwrappable`（`componets/src/unwrappable.ts`）、`BundleMaker`（`componets/src/bundlemaker.ts`），由组件 scaffold 填写 | `bundle.ts` | 物品记录用 `HeldEntityRecord`，`restoreItem` 对应 `SpawnPrefab(v.prefab, …)` + `SetPersistData`；`Physics:Teleport` + `OnDropped(true, .5)` 是 `dropItem(item, pos, randomDropLaunch(heavy, random, 0.5))`。`FindWalkableOffset` 的半径是 DST 单位，返回场景单位；`NoHoles`、延时拆开、口袋维度容器、`PeekInContainer` 未移植 |
| 全局 `POPULATING`（读档时组件 `OnLoad` 调到的回调只摆姿势、不播过渡） | `import { POPULATING } from './prefabInstance'` | `grass.ts`、`berrybush.ts` | `PrefabEntityManager.spawn` 带存档执行 `SetPersistData` 期间，以及读档的 post pass 期间为 true |
| `OnLoadPostPass(inst, newents, data)` 的 `newents[GUID]` | `newents(id)`：本次读档恢复的实体，按存档 ID 查 | 见上一行 | 存档 ID 即项目实体 ID。子实体可能在之后才加入的，仍用注入的 `world.getEntity(id)`／等待回调；同一次读档里的子实体直接用 `newents`（`grotto_pool.ts`、`farm_plow.ts`、`lightflier_flower.ts` 的 `TakeSavedChildren(newents)`）；配置了子实体解析器的 `childspawner` 直接实现 `LoadPostPass(newents, data)`，兼容调用可继续用 `TakeSavedChildren(resolve, ids)` |
| `onSpawned`（`POPULATING` 之外的初始化） | 定义的 `onSpawned(inst)` | `monkeypillar.ts` | 位置和本实体的存档就绪后运行，此时同一存档里的其他实体可能还没恢复；要查其他存档实体或按 Lua 在读档后执行的，用上面的 `OnLoadPostPass` |

## 物理、光、声音、小地图

| Lua | TS | 示例 | 差异 |
| --- | --- | --- | --- |
| `MakeObstaclePhysics(inst, r, h)` 等 | 定义的 `physics: { make: MakeObstaclePhysics, radius, height }` | `monkeypillar.ts` | 实现在 `standardcomponents.ts`，Lua 在函数内加 `blocker`，TS 除 `MakeHeavyObstaclePhysics` 外要另外 `addTag` |
| `MakeInventoryPhysics(inst, mass, rad)` 用于世界实体 | 用 `PrefabEntityDefinition.physics.make` 把录制的质量、摩擦、阻尼、反弹、碰撞组、掩码和球半径写入 `inst.physics`，`followBody: true` 同步碰撞体的地面位置 | `bullkelp_plant.ts` | 道具自身的抛飞与落地继续由 `InventoryPhysics` 负责 |
| `Physics:SetCollisionCallback(fn)` | `inst.physics.SetCollisionCallback(other => fn(inst, other))` | `bullkelp_plant.ts` | Cannon 碰撞由物理绑定转给 prefab 回调；回调按 Lua 使用实体调度器延迟检查 |
| `MakeWaterObstaclePhysics(inst, r, h, restitution)` | 定义的 `physics: { make: MakeWaterObstaclePhysics, radius, height }`，`fn` 中在 Lua 调用处 `addTag('blocker')` 并设置 `addComponent(inst, 'waterphysics', WaterPhysics).restitution` | `watertree_pillar.ts` | 碰撞掩码含 `OBSTACLES`；船的碰撞逻辑尚未移植 |
| `distancefade:Setup(range, fadedist)`、`colourtweener:StartTween(colour, time, fn)` | 组件通过 `SpriteState` 声明淡出或渐变，display 采样相机深度或渐变时间 | `oceanvine_deco.ts`、`atrium_gate.ts` | 渐变完成回调由游戏调度器执行 |
| `AnimState:SetRayTestOnBB(true)`（运行中） | 写 `inst.rayTestOnBB`，鼠标查询取实例声明 | `livingtree.ts` | 固定值也可由 `PrefabEntityDefinition.rayTestOnBB` 声明 |
| `ShakeAllCameras(CAMERASHAKE.FULL, duration, speed, scale, inst, radius)` | 由 prefab 调注入的镜头服务，应用层 `FollowCameraController.shakeFullAt` 计算本地玩家距离衰减和偏移 | `livingtree.ts` | 仅移植当前使用的 FULL 模式 |
| `inst.Physics:SetCylinder` 等 | `inst.physics` 同名方法 | `atrium_pillar.ts` | `SetCylinder` 实际是 capsule 近似 |
| `PreventCharacterCollisionsWithPlacedObjects(inst)`、`Physics:ClearCollidesWith(group)` | `standardcomponents.ts` 的同名函数；`inst.physics.ClearCollidesWith(group)` 清除单个碰撞组 | `fossil_piece.ts` | 放置后按可见角色的距离暂时缩小碰撞体，调度器每 0.5 秒检查，恢复到原半径时结束。 |
| `Physics:CollidesWith(group)` | `inst.physics.CollidesWith(group)` | `stagehand.ts` | 把组的位加入现有 mask；`SetCollisionMask` 替换整个 mask |
| `inst:IsInLight()`（无 LightWatcher） | 使用世界注入的点光照查询，按 `EntityScript` 的 0.1、0.05 双阈值更新 `inst.inLight` | `stagehand.ts` | 光照值来自项目的场景光照 |
| `MiniMapEntity:SetIcon` | 定义的 `minimapIcon` | `archive_pillar.ts` | |
| `inst.Light` | `inst.light.set({ radius, falloff, intensity, colour })`；`Light:Enable(false)` 为 `inst.light.set(null)` | `atrium_gate.ts`、`wormlight_plant.ts` | 项目单位，见示例换算 |
| `inst.entity:AddSoundEmitter()`、`inst.SoundEmitter:PlaySound(path, name)` 等 | `inst.AddSoundEmitter()`；之后 prefab 和状态图都调用 `inst.SoundEmitter` 同名方法，状态图接口声明 `SoundEmitter: Pick<SoundEmitter, ...>` | `nightmarerock.ts`、`SGmole.ts` | 路径写源码原文；其余见 [sound](sound.md) |
| `inst:Hide()`、`inst:Show()` | `inst.Hide()`、`inst.Show()`（`PrefabInstance`） | `SGnightmarerock.ts` | 只停止绘制实体 |
| `TheWorld.Map:IsPassableAtPoint(x, y, z)` | 含平台：`IsPassableAtPoint(sim, isGround, x, z)`（`walkablePlatformMap.ts`）；只看地皮：`TurfMap.isPassableAtPoint(point)`。经注入的 world 接口传给 prefab／组件 | `wortoxPlayer.ts`、`staff.ts` | 陆地格加陆地裙边，再加平台半径内的点（只看找到的第一个平台，与原版一致）。`staff.ts` 等仍只看地皮。见 [陆地裙边](../../../docs/dst-visual-ground.md) |
| `Map:IsPassableAtPointWithPlatformRadiusBias`、`Map:CanDeployRecipeAtPoint` | `IsPassableAtPointWithPlatformRadiusBias(sim, isGround, x, z, bias)`（`walkablePlatformMap.ts`）；`CanDeployRecipeAtPoint(ents, turf, point, minSpacing)`（`mapEntities.ts`） | `src/scene.ts` 的 builder placement | 只移植了 `BUILDMODE.LAND`、没有 `testfn`／`overridecandeployrecipeatpointfn` 的配方：陆地格（不含裙边）或平台，平台搜索半径按 `TUNING.BOAT.NO_BUILD_BORDER_RADIUS`（-0.2）收窄，再做 `IsDeployPointClear` |
| `DestroyEntity(ent, destroyer, kill_all_creatures, remove_entity_as_fallback)`（physics.lua） | `DestroyEntity(...)`（`destroyEntity.ts`） | `walkablePlatformMap.ts` | 可塌的 workable（CHOP／DIG／HAMMER／MINE）做完剩余工作量，树桩再移除；可采的采掉（无采摘者，掉落留在原地）；生物 `Health:Kill()`；否则按参数移除。`proxy_destroy_entity` 未移植 |
| `TheWorld.Map:IsAboveGroundAtPoint(x, y, z)`、`IsLandTileAtPoint` | `TurfMap.isLandTileAtPoint(point)` | `beefalo.ts`（`isWalkable`） | 只看 tile，不含裙边；`allow_water` 时另加 `isOceanAtWorld` |
| `TheWorld.Map:IsVisualGroundAtPoint(x, y, z)`、`inst:IsOnValidGround()` | `TurfMap.isVisualGroundAtPoint(point)` | `tumbleweed.ts`（`isOnValidGround`） | 按引擎反汇编实现 |
| `TheWorld.Map:IsOceanAtPoint(x, y, z)` | `TurfMap.isOceanAtPoint(point)` | `floater.ts`、`trident.ts` | 海洋格去掉裙边；船未移植 |
| `TheWorld.Map:IsOceanTileAtPoint(x, y, z)` | `TurfMap.isOceanAtWorld(point)` | `deployMap.ts` | 只看 tile |
| `MakeSnowCoveredPristine`、`MakeSnowCovered` | 同名函数（`standardcomponents.ts`）：符号覆盖、`SnowCovered` 标签、`sprite.setSnowCovered()` 和隐藏 `snow` 层；之后的显隐即 `TheSim:HandleAllSnowSymbols`，由 display 按世界 `SnowCovered`（`issnowcovered`）切换 `snow` 层，prefab 不监听雪量 | `monkeypillar.ts`、`berrybush.ts` | `buildArchives` 要加 `snow.zip`，`hiddenLayers: ['snow']`；合批植物（`moontree.ts`）把覆盖和隐藏层写在 `assets`，只调 `setSnowCovered()`；`MakeLunarHailBuildup` 的 `lunarhailbuildup` 由调用方添加；舞台之手根据积层的可工作状态、`SnowCovered` 世界值和录制的符号更新同一雪层 |
| `lunarhailbuildup:OnLoad` 与源构造的首帧积层初始化 | `LunarHailBuildup.OnLoad` 恢复存档字段，`LoadPostPass(newents, data)` 启动现有积层的退化任务 | `stagehand.ts` | 主动月雹天气和清理动作尚未接入 |
| `sleeper:SetSleepTest(fn)`、`SetWakeTest(fn, time)`、`sleeper.testperiod` | `Sleeper` 的同名方法，设置后按 Lua 重新 `StartTesting` | `grassgekko.ts` | 测试函数写成模块顶层函数 |
| `combat:SetHurtSound(path)` | `Combat.SetHurtSound(path)` | `grassgekko.ts` | `GetAttacked` 在格挡分支和扣血后通过 `inst.SoundEmitter` 播放 |
| `inst.components.inspectable`、`GetDescription(viewer, inst, status)` | `addComponent(inst, 'inspectable', Inspectable)`；`getstatus` 返回 Lua 的状态键 | `archive_props.ts` | 物品默认都有；文本来自 `componets/src/strings.json`（`import-speech.py` 由 `chinese_s.po` 生成），只含 GENERIC 和 WORTOX |
| `inst.components.talker:Say(text)` | 玩家的 `components.talker.Say(text)` | `actionfns.ts` | 只支持单行；推 `ontalk`／`donetalking`，头顶文字由 `createFollowText` 显示 |

## Chester 使用的引擎接口

| Lua | TS | 差异 |
| --- | --- | --- |
| `inst.AnimState:AnimDone()` | `InstanceAnimState.AnimDone()`，先用 `BindPlayback` 绑定逻辑时钟 | `AnimState` 按源 clip 帧数发送 `animover`／`animqueueover`，独立于 display 的资源可用状态 |
| `Follower:GetLeader()`、`IsNearLeader(dist)` | `Follower.GetLeader()`、`IsNearLeader(dist)` | 距离由实例构造时注入，用场景单位。库存领队的 item source 暂缺 |
| `container_proxy:SetMaster`、`Open`／`Close` | `ContainerProxy` 附接世界共享 `Container`，监听 master 的开合并持有自己入口的回调 | 每分片一份 `shadow_container` 存档。网络 classified opener 在单机环境内没有对应实体 |
| `TheWorld:GetPocketDimensionContainer("shadow")` | 世界注册的 `getShadowContainer` 复用本分片的 `ShadowContainerInstance`，首次访问时才生成 | `magician_chest.lua:119–121` 与暗影 Chester 共用。读档的 `OnLoadPostPass` 在分片实体全部恢复后附接 |
| `StateGraphInstance:InNewState()` | `StateGraphInstance.InNewState()` | 入口能区分换状态与重进同名状态 |
| `Sleeper.testperiod` | `Sleeper.testperiod` | Lua 在构造器启动初次检查，之后按 prefab 给的间隔重新排程 |
| `SoundFrameEvent`、`SoundEmitter:SetParameter`、`PlaySound` | SG 时间线用源帧与 `SoundEmitter`，事件路径由 `sound.ts` 映射 | Chester 的 WAV 由 `import-chester-sounds.py` 从 FEV／FSB 提取 |

## 未实现

遇到时跳过并在汇报中写明，或按任务需要在所属包补上。

| Lua | 现状 |
| --- | --- |
| 整个实体的 `SetBloomEffectHandle` | 没有渲染路径，只有按符号的 `SetSymbolBloom` 近似 |
| `SetLayer(LAYER_BELOW_GROUND)` 的 `BOAT_TRAIL` 排序 | 没有对应声明；`UNDERWATER`、`BOAT_LIP` 见上表 |

## 哈奇容器与形态

- `Container:FindItem(fn)` 在 `Container.FindItem` 从一基槽顺序查找。储物由 `InventoryStore` 改槽，`ListenForItemEvents` 将槽变化转成 `itemget`／`itemlose`，组件以监听器响应。
- `Amorphous:MorphToForm` 先更新组件形态，再运行 prefab 注册的进入函数。非默认存档形态走组件 `OnLoad`／`LoadPostPass`，SG `morph` 在第 40 帧或中断时执行外观切换。
- `Combat:CalcReflectedDamage` 在近战 `DoAttack` 结算前向 `DamageReflect` 计算。反伤在攻击结算后施加，实体收到 `onreflectdamage` 后执行 prefab 注册的物品耐久回调。
- `AcidInfusible:SetMultipliers` 通过宿主的外部伤害、受伤和速度 modifier 关联到组件，解除注入时清除。酸雨状态和任务使用世界时钟。
