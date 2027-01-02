# Display package instructions

适用于 `packages/display`：`PrefabDisplay`、`PrefabDisplayGroup`、`SpriteResources` 与 FX／跟随动画显示。prefab 侧的声明约定见 [prefab](../prefab/AGENTS.md)，实际 sprite 与渲染见 [animation](../animation/AGENTS.md)。

## Residency and release

- sprite 驻留：需要按 tile 活动状态卸载／重建 visual 的 prefab，由 `PrefabInstance`（逻辑实体）声明状态、动画与 FX，`packages/display` 的 `PrefabDisplay` 订阅并绘制；tile 活动通过 `watchTileActivity()` 写入 `instance.setActive()`。`PrefabDisplay` 内部复用 `packages/animation/src/residentSprite.ts` 的 `ResidentSprite`（`ArchiveSprite` 路径），没有美术的实体用 `NoArtEngine`，只保留根节点和逻辑播放记录，不绘制；创建回调仍须使用 [prefab 显示声明](../prefab/docs/display-declarations.md) 中“sprite 创建与共享”规定的共享入口。它接收 prefab transform 持有的稳定根节点，负责场景挂载、逻辑播放记录及实体 visual 的释放，不创建独立资源缓存，也不选择 prefab 动作或承载组件规则。此通用生命周期封装不属于禁止的 prefab 动作名称包装层。
- 驻留状态：卸载 visual 时保留实体身份、脚点、组件和逻辑 timer，重建时恢复记录的 clip 与外观。沿用现有 resident 实现：卸载时正在进行、未加载时或美术加载期间请求的过渡动画直接结算至完成状态，执行其完成回调，美术到达或重新加载后不补播；完成时机因此不取决于网络请求，需要从第一帧画出的生成物应提前加载美术（见 [声音与依赖加载](../prefab/docs/sound.md)）；不保证卸载前的精确播放进度。此为项目资源生命周期约定，不归因于 Lua；游戏时间到期、消耗及实体移除仍由所属组件和调度器负责，不得依赖 visual 重建或卸载来完成。
- 皮肤首帧：实体声明了 `skinId` 时，display 等皮肤美术到齐才创建 sprite，首次绘制就是该皮肤，不先画默认外观；皮肤加载失败时报错且不绘制。`SkinJson.wholeSkins` 列出的皮肤包含默认 build 的全部符号，不加载默认 build；其余皮肤同时加载两者，由默认 build 补齐皮肤没有的符号。已绘制的实体换皮肤时，新皮肤所需的美术到齐前保持当前外观；改为需要默认 build 的外观时由 `loadBaseBuild()` 补载。
- 资源释放：asleep 只释放实体 visual（display 内部的 `sprite.dispose()` 或通过注入的 release 回调调用 `factory.disposeSprite(sprite)`），并把 model 移出场景；共享资源保留供其他实体及再次唤醒复用。永久移除时 prefab 把 `status` 写为 `removed`（`instance.remove()`），sprite json 随之带上 `status: 'removed'`，display 释放 visual、移除根节点的场景挂载并清理实体订阅；prefab 不绕过 display 直接释放 sprite 或 model。资源所有者须先释放全部实体，再统一调用 `assets.dispose()` 或 `factory.dispose()`，不得在单实体休眠或移除时销毁共享资源。

## AnimState declarations and slots

prefab 如何声明 `AnimState` 与使用插槽见 [prefab 显示声明](../prefab/docs/display-declarations.md)；此处只规定 display 的合并与订阅。

- 合并顺序：display 先绘制实体自己的 `anim-state`，再按插槽首次声明的顺序叠加 `anim-state:<key>`；同一 key 再次声明保持原位，移除后再声明则排到最后。后者的 override、显示／隐藏的图层与符号覆盖前者，其余（light override、bloom、symbol animation、attachment）叠加；`shownLayers`／`shownSymbols` 使上层显示下层隐藏的部分，未提及的沿用下层。
- 订阅：`PrefabDisplay` 像 `FxAttachments` 跟随 `active` 一样，用 `watchSignal` 跟随每个声明的信号，信号变化时重新合并并绘制，声明被移除或 display 释放时停止跟随；除朝向（`transform.facing`）和灯光外，display 只订阅实体的 sprite json：`SpriteState.sprite` 是实体声明与实例 `status`（`bindStatus` 绑定）经 `createMemo` 派生的快照，display 不另收 `status`／`parentStatus`；子实体随宿主休眠由 prefab 侧表达：子实例创建时接收宿主 `status`，自己的 `status` 由两者 `createMemo` 派生。json 及从中派生的 status 由 `createRenderEffect` 在写入的同一任务内应用，帧更新和查询已绘制 sprite 的 getter 都不再补应用快照；只有美术加载完成时按当前 json 重新应用。每个声明从自己的 `art` 加载缺失的 build／anim，加载完成后按当前声明重新合并。display 不复制声明，也不向任何 `AnimState` 写入。

## Signal effects

- 严禁给 signal 的 effect 做时序补偿。`createEffect` 晚一个微任务重跑，不得为此手动调用 `sync()`／`apply()`／`refresh()` 之类的补应用方法，不得在帧更新、getter 或查询里用 `value` 读快照再补应用一次，也不得在 `update()` 里逐帧重放信号的当前值。必须在写入的同一任务内生效的，用 `createRenderEffect`；能晚一个微任务的，直接用 `createEffect`。正确性取决于 effect 何时执行的逻辑放错了位置，按 [signals](../signals/AGENTS.md) 移到组件、scheduler 或同步的 `createMemo`／`createRenderEffect`。

## Tickingarea and visibility

- `tickingarea` is this project's own mechanism with no Lua counterpart; do not describe it or justify behavior with Lua semantics. Animation playback must not be decided by `tickingarea`: whether and which animation plays follows the source Lua and the entity's own state, and `tickingarea` only gates resource loading, subscriptions and logical activity as in [tile lifecycle](../../docs/tile-lifecycle.md). Camera culling is separate from both.
- Prefab visibility follows `tickingarea`: an entity is drawn while its tile is active and not drawn once it sleeps and releases its sprite. Do not add other ways of deciding whether a prefab is drawn, such as per-frame parent-chain/ancestor visibility checks in render batches, distance- or focus-radius hiding, or per-prefab show/hide toggles, and do not add culling. An entity whose source AnimState plays no animation (only a bank and build, as fireflies before `fadein`) declares that state with `SpriteState` `none` / `clearAnimation()`, and no sprite is built until a clip plays; this is animation state from the source Lua, not a visibility toggle.

## Entity transform roots

- `PrefabDisplayOptions.root` 必须来自所属实例的 `transform.model`；display 与 resident 不再创建替代实体根节点，也不复制其位置、旋转或缩放。display 释放后，该节点及 transform 仍属于实例；重建 display 复用它并清理旧 visual／placeholder。
- billboard、显示偏移和 FX 的局部变换只修改 visual 子节点，并沿用矩阵标脏入口；相机旋转不得覆盖实体逻辑朝向。
- 带 FX 的实体是一个美术整体：FX 和宿主都是立着的 billboard 时，`FxAttachments` 把 FX 当前帧的部件交给宿主，由宿主的一个 mesh 画，不另排序、不加深度偏移，可以逐层嵌套。是否并入由 `isMerged` 从声明判断，prefab 不声明。顺序为：`sortLayer` 0 的 FX、宿主自己的部件（layered 跟随者紧跟所跟随的符号）、其余 FX；不分层的跟随者只取符号位置。部件沿用 FX 自己的材质、缩放、翻转、光照下限和泛光，不受宿主样式影响；除 layered 跟随者外不参与拾取。FX 自己的 display 挂在宿主下的隐藏节点上，只承载灯光。仍单独画的有：平放或 `background` 的美术、宿主没有立着的美术、`vfx` 粒子，以及玩家可以直接点选的实体（`picked`，如桌上的物品）。
- 显示高度（如抛物中的掉落物）由 `instance.sprite.setVisualHeight()` 声明，display 应用到 visual 并跨卸载保留；实体 transform 留在地面。调用方不通过 `model.children[...]` 直接写 visual。
- 相机世界旋转到根节点局部旋转的换算由 `PrefabDisplay.alignVisual()` 负责：相机变化时换算；逐帧只比较根节点及其祖先的旋转，有变化才换算，不为此更新或分解矩阵。
- 由共享批次绘制的 billboard（engine 的 `facesCameraInBatch` 为真）由批次在顶点着色器里朝向相机，display 不再订阅相机；只有带符号跟随者时仍跟随相机。拾取前由 `registerPickPreparation` 登记的回调按当前相机补一次 CPU 朝向，不为此恢复逐帧订阅。
- json 只在 `PrefabDisplay.applySprite` 一处应用，顺序固定：美术 → 皮肤 → clip → 队列与帧 → 外观（`spriteLook.ts` 的 `SPRITE_LOOK`）→ 具名外观（`appearance`）→ AnimState。新建的 sprite 由同一遍流程（`fresh`）取得全部声明，不另写一份重放。新增外观字段时在 `SPRITE_LOOK` 加一行，写明依赖的全部字段和清除后的值；换皮肤后 sprite 换用新材质，外观表会整张重放。
- sprite 是否留在共享批次只由 `packages/animation` 的 `spriteDrawing()` 决定，`display.drawing` 给出画法和离开批次的原因；不在各 setter 里另加判断。
- 朝向不在 sprite json 中：实体的 `transform.facing`（`FacingState`）持有朝向数和旋转角，`PrefabDisplay.followFacing` 是唯一把它与相机换算成 `FACING` 位并应用的地方，结果为 `drawnFacing`；选 clip 和镜像由 `archiveSprite` 决定。跟随符号的 FX 取宿主的 `drawnFacing`，`SetNoFaced` 或 `ownFacing` 的除外。prefab 不为选帧订阅相机（平放美术的 `eightFaced.ts` 除外）。

## HUD widgets

- HUD 的 UIAnim 与实体显示分工相同：`packages/ui` 的 Widget 通过 `UiAnimState` 声明 clip、队列、百分比、可见性、颜色和符号覆盖，文字与图片以 signal 声明；`UiDisplay` 订阅这些声明并绘制到 Canvas；`packages/animation` 的 `UiAnimPlayer` 按活动游戏帧的 `dt` 推进播放。Widget 不持有动画时钟、不计算帧，也不操作 Canvas 2D 上下文。
- 播放器的已播时间是普通字段，只在所绘画面变化时写 `picture` signal；Canvas 在读取声明的 effect 中重绘，不逐帧清空重绘，也不为此降低 HUD 更新频率。不为时间推进另建每帧写入的 signal。
- Widget 的 `OnUpdate` 在 `UiDisplay.update(dt)` 之后运行，可用 `GetCurrentAnimationFrame()` 查询当前帧；clip 播完用 `PlayAnimation` 的完成回调。
- 面板、保存提示和物品栏指示器用 `packages/ui` 的 `AnimatedBackground`，由应用主循环调用 `advanceAnimatedBackgrounds(dt)` 推进，不自建 `requestAnimationFrame`；Lua 中它们都设了 `AnimateWhilePaused(false)`，暂停时 `dt` 为 0，动画停住。
