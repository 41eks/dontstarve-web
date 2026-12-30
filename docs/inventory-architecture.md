# 物品栏架构与交互

开发约束见 [AGENTS.md](../AGENTS.md)。本文介绍当前状态来源、UI 事件和游戏行为；物品图标与地面 art 的具体资产见 [DST 物品资产](dst-item-assets.md)。

## 状态与模块职责

| 模块 | 职责 |
| --- | --- |
| `packages/inventory` | 权威库存状态、领域类型、槽位、堆叠限制与原子操作 |
| `packages/signals` | UI、库存与 prefab 共用的 signal、effect 与订阅原语，不依赖 DOM |
| `src/inventoryItems.ts` | 合并库存显示元数据、帽子元数据、皮肤及领域限制，提供应用层物品规格与覆盖 |
| `src/inventory.ts` | 创建玩家的 15 个物品槽和 `hand`、`body`、`head` 三个装备槽，组合为 `InventoryStore` |
| `packages/ui/src/inventory-bar.ts` | 根据应用传入的状态显示物品与装备槽，发出交互事件 |
| `packages/ui/src/chest-inventory-panel.ts` | 控制建筑容器面板开关和屏幕定位；相机、画布及玩家对象由应用注入，`main.ts` 注册逐帧 `update()` |
| `src/main.ts` | 将 store 通知同步到 UI，将 UI 事件转为库存操作或游戏动作 |

`InventorySlot`、`HandSlot`、`BodySlot`、`HeadSlot` 各自实现具体槽位行为，不共享实现父类。`InventorySlot` 提供物品堆叠上限（槽内或要放入的实体读 `stackable.maxsize`，还没有实体的物品读规格的 `maxStack`）；纯函数 `craft()` 根据配方输入及槽位计算新库存结果，`InventoryStore` 原子提交。

应用中的 `createInventoryStore()` 默认建立空玩家槽位；`src/main.ts` 从 `src/save/initialSave.ts` 读取的存档（默认 `public/saves/Cluster_1/Master.json`）恢复玩家库存：`loadSavedInventory()` 调用 `InventoryStore.loadSaved()`，按 `inventory.lua` `OnLoad` 对每条物品记录 `SpawnSaveRecord`（`ItemEntityRegistry.restore()`），再一次提交到对应槽位；保存用 `exportSaved()` 写出 `{ items, equip, activeitem }`（见 [存档系统](dst-save-system.md) 的“物品记录”）。建筑容器按 Lua 的 `SpawnSaveRecord` 顺序恢复：实体生成时创建 `container`，`Container.OnLoad()` 读入 `components.container`，再用 `registerContainer()` 登记地址（见 [prefab README](../packages/prefab/README.md) 的 `MakeBuildingContainer`）；`world:<prefab>:<entityId>` 地址只供 UI 和物品转移使用，`exportState()` 与 `replaceState()` 都不处理已登记的世界容器。初始物品不再硬编码在 `src/inventoryItems.ts` 中。存档设计见 [存档文档](dst-save-system.md)。

玩家槽位由 Store 通知驱动 UI 的 `setSlot()` 更新，背包容器通过 DTO signal 驱动相同 UI 槽位模型；这些模型都是显示镜像。槽位地址使用稳定的 `{ containerId, slotKey }`，玩家槽位通过 `inventorySlotAddress()`、`equipmentSlotAddress()` 创建，其他容器使用其对应地址助手。

## 物品实体与归属

实现参考源 Lua 的 `components/inventory.lua:GiveItem/Equip/RemoveItem/DropItem`、`components/inventoryitem.lua:OnPutInInventory/OnDropped` 和 `components/stackable.lua:Get/Put`。库存槽和装备槽持有同一个 `inst`；进入库存时设置 owner、移出场景，丢弃时清除 owner、返回场景。整叠移动保留实体，拆出部分才生成新实体；合堆保留接收方实体，完全合入的实体被移除。

### Lua 的持有关系、槽位与空间位置

Lua 使用双向关联：inventory/container 保存物品成员与槽位，物品的 inventoryitem 组件保存持有者，inst 的 Transform 保存空间位置。这三种信息各自有明确职责。

源码根目录为 `/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts/`；下面的文件路径及行号相对于该目录，行号对应此次核对的本地版本。

| 信息 | Lua 中的归属 |
| --- | --- |
| 普通物品栏中的成员与槽位 | `inventory.itemslots[slot] = inst` |
| 装备与鼠标持有物 | `inventory.equipslots` 与 `inventory.activeitem` |
| 箱子、锅、背包等容器中的成员与槽位 | `container.slots[slot] = inst` |
| 物品的直接持有者 | `inst.components.inventoryitem.owner`，指向玩家或容器的 **inst**，不是 inventory/container 组件或槽位地址 |
| 物品的空间坐标 | `inst.Transform`；入栏后物品成为 owner 的子实体，局部坐标为 `(0, 0, 0)` |
| 是否移出正常场景 | `inst.inlimbo`、`INLIMBO` 标签及引擎场景状态 |

`components/inventoryitem.lua:315` 的 `GetSlotNum()` 根据 owner 找到其 container 或 inventory，再调用 `GetItemSlot(self.inst)` 查询槽位；物品不维护另一份权威的当前槽号。装备与鼠标持有关系由 `equipslots` / `activeitem` 表示。移出物品时记录的 `prevslot`、`prevcontainer` 是上一归属的提示，不是当前槽位状态，见 `components/container.lua:1040`。

进入库存或容器时，`inventoryitem:OnPutInInventory(owner)` 设置 owner，调用 `owner:AddChild(inst)`、`inst:RemoveFromScene()`，并把 Transform 的局部坐标设为零。`RemoveFromScene()` 将实体置于 INLIMBO，隐藏表现、停用物理并暂停相应动画和行为；物品实体与组件仍然存在。源码见 `components/inventoryitem.lua:344` 和 `entityscript.lua:348`。

移出时，inventory/container 先移除其成员引用，再调用 `inventoryitem:OnRemoved()`：解除父子关系、清空 owner、调用 `ReturnToScene()` 并唤醒相应行为。丢弃流程继续设置掉落位置和物理行为；`OnDropped()` 在解除持有关系前取得 owner 或物品自身的世界坐标，再执行 `OnRemoved()` 与 `DoDropPhysics()`。源码见 `components/inventoryitem.lua:365`、`:374`，以及 `components/inventory.lua:1390` 的 `RemoveItem()`。

`owner == nil` 只表示没有持有者，不能单独作为“正在地面上”的判据；还要结合实体有效性、INLIMBO 和场景生命周期。Lua 不通过一个独立的 ground 容器维护地面槽位，地面物品由实体系统和自身 Transform、Physics 等组件参与世界。

保存时，`inventory:OnSave()` 按普通槽、装备槽和 activeitem 嵌套保存各物品的 `GetSaveRecord()`；`container:OnSave()` 按容器槽位保存相同记录。`EntityScript:GetSaveRecord()` 从该 inst 的 Transform 读取位置并保存组件数据。世界保存遍历全局 `Ents`，检查实体有效性、持久化标志、prefab、Transform 和没有父实体等条件；持有物作为 owner 的子实体随其组件嵌套保存，避免再次作为世界顶层实体保存。源码见 `components/inventory.lua:192`、`components/container.lua:979`、`entityscript.lua:248` 和 `mainfunctions.lua:1088`。

对应到本项目，InventoryStore/Container 管理实际槽位成员与转移，ItemEntity 是 PrefabInstance 子类，持有组件、库存归属与逻辑 Transform，物品 prefab 在共享 `PrefabEntityManager` 上管理世界中的实体（持有时 RemoveFromScene 进入 limbo，丢弃时 ReturnToScene），display 管理场景挂载和显示资源。归属变化应通过统一转移流程同时维护槽位与 owner，UI signal 只反映提交后的状态。`inventoryitem.owner` 与 Lua 一致，是持有物品的实体本身（玩家、箱子或背包的 inst、生物）；物品被持有时由 `BindHolder` 挂为持有者的子实体（`AddChild`），局部坐标为原点，所以 `getPosition()` 与 Lua 的 `GetPosition` 一样返回持有者的位置；`GetGrandOwner` 沿嵌套的持有者（如穿着的背包）找到最外层持有者。`OnRemoved` 解除这一关系。槽位相关操作放在 store 绑定的 `inventoryitem.slot`（`HeldSlot`）上，相当于 holder:GetItemSlot，其中 `address` 用于库存事务寻址；它不是 Lua 物品独立保存当前槽号的依据。

### 项目的物品实体

`packages/inventory/src/entity.ts` 的 `ItemEntity` 继承 `PrefabInstance`。身份、标签、事件、皮肤、持久化、status 和 Transform 复用基类；物品组件（stackable、perishable、fueled、finiteuses、inventoryitem）挂在同一个 components 对象上。`stackable` 是 `packages/componets/src/stackable.ts` 的 `Stackable`，持有数量 `stacksize` 和上限 `maxsize`；`configure()` 首次运行时用规格的 `maxStack` 设定 `maxsize`，此后以组件为准。各具体槽位直接保存实体引用，`getEntity()` 返回引用，`get()` 返回用于 UI 与领域计算的独立快照。`InventoryStack` 是快照类型，不再是槽位中的另一份可变权威状态。`ItemEntityRegistry` 构造时就带着所属 world 的 SpawnPrefab（`src/prefabWorld.ts` 先建 `PrefabEntityManager`，`createInventoryStore(itemWorld)` 再建库存），`create()` 只经它生成物品 prefab 实例，库存和世界共用同一实体。

`InventoryStore.transfer()` 从源实体取得完整状态，验证后原子提交；整件转移使用同一个引用。`extract()` 交出整件原实体或创建部分堆叠的新实体，`receive()` 接收地面的实体并按需合堆。空间不足、目标不接受或源实体已被替换时不改变归属。消耗和移除仍由 store 提交，entity 的 owner 回调检查槽位是否还持有自己，避免旧实体影响替代物。制造仍先使用纯函数计算快照，提交时复用剩余材料的实体并为新产品创建实体。

地面根节点由实体 transform 持有，display 管理其场景挂载与 visual。拾取释放显示资源并移出场景，换肤更新 sprite json，保留实体与 model；火把的运行时组件也保留。其他已有 prefab 的模型专用控制器仍由各自 factory 管理。`exportState()` 在结算组件后导出含 `entityId` 的运行时快照，供转移、UI 与测试比较；存档用 `exportSaved()` 的物品记录，地面实体使用记录的 `id`。读取拒绝重复物品 ID 以及与世界实体冲突的 ID。

### 地面坐标的权威来源

实体根节点由 `ItemEntity.transform` 创建并持有，地面 display 复用该节点，通过 `bindInstance(model, item)` 登记原 `ItemEntity`，`prefabInstance(model) === item`。实例在库存中首次创建时已有逻辑坐标；display 创建前后，`instance.position`、`entity.transform.position`、绘制排序的 `footPosition` 和 `model.position` 是同一向量。拾取后实例保持存活，重新掉落时将同一个根节点交给新的 display。

`GroundItemVisual.instance` 直接引用真实物品；已移除 `bindEntity` 和 `bindTransform` 两段绑定，不再创建另一个地面 PrefabInstance 或复制组件／标签。蝴蝶、萤火虫、鼹鼠等专用逻辑读取原实例及其组件，display 的释放不永久移除物品。库存的 DropItem 在地面接线完成后发送一次 ondropped，成功拾取发送一次 onputininventory，不再在两套实例之间重发事件。

物品实例不在更新、唤醒或鼠标命中前复制位置，也不维护脚点副本。根节点、实例及 `entity.transform.position` 引用同一个位置向量；写入通过实例或 transform 的方法统一标脏及刷新 tile。拾取距离、虫网／锤击／换肤目标、邻居查询、排序和保存都从它读取；`Transform.setPosition()` 刷新共享 tile key，活动区不再通过玩家位置变化扫描实体；重新掉落建立新的 display 时，物品和小地图图标继续使用同一个位置向量。

保存从已绑定 transform 导出坐标，不使用图片中心或脚点缓存。换肤保留同一个 model；读档直接初始化新 model 的位置。LootFling 持有实体 Transform，以速度推进其中的水平坐标，外部瞬移会改变后续运动的起点；它的 position getter 只返回独立的 Vector3 投影。抛落／弹跳高度继续作用于视觉子组，不进入地面脚点或保存坐标。拾取成功后沿用 inventoryitem 的坐标归零行为；PICKUP 提交时按 Lua 的 `GetPosition()` 取得一次来源坐标快照，供归零后的接收动画使用。

## 每个背包的容器

源 Lua `prefabs/backpack.lua` 为每个背包添加 `container`，装备时 `Open(owner)`，卸下时 `Close(owner)`；`components/inventory.lua:GetOverflowContainer()` 返回当前 BODY 装备的容器。`inventory:OnSave()` 保存装备实体的 `GetSaveRecord()`，`container:OnSave()` 再保存其中各物品的记录，所以地面上的多个背包各自保留内容。`inventoryitem.cangoincontainer = false` 禁止把背包放进其他容器。

`packages/componets/src/container.ts` 的 `Container` 对应 Lua `components/container.lua`，负责 `SetNumSlots`、槽位查询、`Open/Close`、打开者集合和 `OnSave/OnLoad`；保存只包含物品，打开者不持久化。组件通过注入槽位和物品加载函数保持独立，不依赖具体物品或 UI。Lua 方法使用一基槽号；`OnSave()`／`OnLoad()` 使用 Lua 的 `data.items`：一起始槽位号到物品 `GetSaveRecord()` 的表，读档时对每条记录调用注入的 `SpawnSaveRecord`（`restoreItem`）再放入原槽。`GetSnapshot()`／`LoadSnapshot()` 是运行时快照 `{ slotCount, slots: [{ slotKey, item }] }`（`slotKey` 零基），只供背包随 `ItemEntity.snapshot()` 作为一叠转移时使用，不进存档。

`ItemEntity.components.container` 持有实际 `Container` 实例，`container.slots` 持有该背包的 8 个 `StorageSlot`，Store 将同一批槽位注册到 `backpackSlotAddress(entityId, index)`，容器 ID 为 `item:backpack:<entityId>`。Store 在装备提交后对当前背包调用 `Open(store)`、对旧背包调用 `Close(store)`，只有当前可打开的背包材料可访问；面板根据身体装备 signal 的实体 ID 切换，关闭的背包仍持有内容。整件转移、丢弃、拾取、换肤都保留父子实体。`exportState()` 只导出玩家的顶层槽，建筑容器由实体记录保存，背包内容通过该物品的 `container: { slotCount, slots }` 快照嵌套保存；地面 `components.stack.container` 使用相同结构，避免重复保存子物品。读档验证子槽范围、数量、皮肤、组件状态和全局身份唯一性，再重建容器。旧共享 `player:backpack` 只迁移到已装备的背包或唯一候选；非空且归属不明时拒绝加载。

## 容器 DTO 与 UI signal

玩家物品栏的权威 `InventorySlot` 保存 `ItemEntity`。`packages/inventory` 的实体通过 `signals` 提供稳定的只读 `count`、`durabilityPercent`、`freshnessPercent` 和 `wet`；`InventoryStore.getItemSignals(address)` 返回当前物品的同一组 signal，空槽返回 null。数量和剩余燃料／次数本身由组件 signal 持有，旧的数值属性是读取／写入该状态的访问器；耐久比例在库存包内从剩余值与最大值计算，不从 UI DTO 派生。同一实体的整件转移、掉落与拾取保留 signal 身份，分堆和读档创建新实体及其 signal。

应用的 `inventorySlotItem()` 将元数据和实体的 `signals` 引用交给 UI。`SlotModel.item` 负责当前物品身份和外观，数量或耐久改变不会替换它；UI 不创建字段状态或字段 memo。`getItem()` 在输入、转移和鼠标预览时读取当前组件 signal，返回即时快照；箱子、背包和 PreparedFoodSlot 使用相同绑定方式。独立的 UI 预览仍可提供不含 signal 的静态快照。

`createSlotRenderer()` 在 connect() 时直接订阅当前实体的四个 signal，只更新对应 DOM；物品替换先解除旧字段订阅，再读取和绑定新物品。身份／图标单独处理，选择状态和无障碍描述保留 effect。数量显示由 SlotReceiveAnimation 读取库存 count signal，并扣除尚在飞行中的数量，接收与落地动画不变；数量减少或实体／皮肤／图标身份更换时取消旧动画。disconnect() 释放全部订阅、effect 和原版 meter 的动画资源；重新连接读取最新 signal 值。库存事务使用 batch，在全部槽位、owner 和组件值提交、派生比例结算后才通知字段订阅者；失败事务不写入 signal。

显示规则对应 Lua `widgets/itemtile.lua` 的 `stacksizechange`、`percentusedchange`、`perishchange` 与 `wetnesschange`：数量大于一时显示文本，正耐久至少显示 1%；新鲜度使用原版 `anim/spoiled_meter.zip`，按 `clamp(1 - percent, 0, 0.99)` 选择静止帧；湿润状态使用原版 `anim/wet_meter.zip` 的 idle 动画。新鲜度背景是 `images/hud.xml` 中的 `inv_slot_spoiled.tex`。资源保留原始路径与字节，可用 `pnpm --filter @dontstarve-web/ui item-meters:import` 导入，或 `item-meters:check` 核对。

`ItemEntity.setFreshnessPercent()` / `setWet()` 是领域组件写入显示状态的入口，UI 只读；缺少新鲜度时隐藏 meter，湿润默认 false。这两个值随组件快照、分堆、转移及库存／地面存档保留，旧存档字段可省略。物品规格声明 `perishTime` 时（目前为 `red_cap`），`ItemEntity.components.perishable`（`packages/componets/src/perishable.ts`）拥有新鲜度：私有 timer signal 保存剩余秒数，百分比与 fresh／stale／spoiled 阶段由 memo 派生，`freshnessPercent` signal 和快照读取该百分比，`setFreshnessPercent()` 改写剩余时间。组件直接在世界共享的游戏时间调度器登记每 10 个游戏秒的周期任务，不再持有独立调度器，也不需要场景逐帧遍历物品注册表；组件持有 `ComponentTimer`，`updateTimer` 暴露周期任务的只读状态，等待期间不逐帧改写。长帧跨过多个周期时依次处理每个到期点；`entity.flush()` 结算不足 10 秒的部分。`InventoryStore` 合并堆叠时按数量加权平均新鲜度；腐烂后通过 owner 的 `replace()` 在同一格子换成 `spoiled_food`。雨水吸收和干燥模拟尚未接入。UI 不推进这些规则，也不改变已有燃料每 60 个活动帧结算的规则。

`Perishable.SetPerishTime()` / `SetPercent()` 在改写前结清不足 10 游戏秒的时间；结算若导致腐烂或移除，停止改写旧实体。重设总时长与剩余时间通过 `batch()` 一起提交，百分比的相等判断直接比较权威剩余时间，避免外层事务尚未提交 memo 时遗漏更新；重放相同百分比保留原周期任务；实际重设时重新登记 10 秒后的任务。

`PerishWorld.perishClock` 注入世界累计刻度，游戏时间任务用全局 `scheduler`。`WorldPerishClock` 独自通过私有 `watchSignal` 接收温度，纯 memo 推导倍率；世界帧任务按实际 `dt` 积分并合并倍率相同的区间，每 60 帧及显式尾帧结算时发布只读快照。`GetTick(time?)` 可查询当前含尾帧的 `{ time, total }`，也可查询已记录的历史游戏时间；实体 `Update(tick)` 只扣除 `tick.total - lastTick.total`，再应用持有者、湿润和本地倍率，不再订阅温度或回放历史。`Perishable` 接收实体潮湿 signal，并创建私有 `watchSignal`；普通 `createEffect` 读取本地 `get()` 并调用组件方法，先按旧湿润状态结清经过的时间，再使用新倍率。`setWet()` 和 `apply()` 共用此规则，初始化时先设置存档湿润值；释放组件时统一清理桥接与 effect。进入鸟笼、取出鸟和切换世界前先按旧条件结算；暂停时保留剩余时间，恢复前推进累计基准，排除暂停期间的消耗。

`ItemEntityRegistry.bindPerishWorld()` 在创建／恢复前注入世界，覆盖现有、后来创建、接收及背包内的实体，避免首次帧遗漏或把物品生成前的世界累计量扣到新物品上。世界每帧只推进一次共享调度器；腐烂任务按截止时间采样累计刻度，每 10 个游戏秒更新新鲜度，鸟笼也不再逐帧推进物品。任务回调中的转移、移除和保存结算到当前任务截止时间，避免长帧补算时提前结清到整帧末尾；库存领域快照从权威剩余时间计算新鲜度，保证调度器的外层 batch 尚未提交派生 memo 时也能导出已结清值。切换世界先结清旧世界消耗、取消旧任务，再按剩余等待时间登记新任务；组件释放只取消自身任务。保存前所有物品结算到同一世界刻度，仍只保存已有 `freshnessPercent`；读档创建新的累计区间，从保存的游戏时间和剩余新鲜度重新建立基准，并重新登记 10 秒后的周期任务；周期任务不写入存档，不重放存档前的累计量。该世界积分是为 tile 休眠补算新增的应用方案，区别于 Lua 每次 `Update(inst, dt)`／`LongUpdate(dt)` 使用当前温度处理整段时间。局部温度覆盖、冻结物品、冰箱及酸雨分支尚未接入，当前积分只覆盖已移植的世界温度回退路径，见 [早晨快照方案](tile-lifecycle.md#腐烂累计刻度与早晨快照)。

`Temperature` 在绑定世界时调用实体的 `StartUpdatingComponent`，组件销毁时 `StopUpdatingComponent`，实体移除时由 `EntityScript:Remove` 清除；场景每帧的 `Update(dt)`（`packages/prefab/src/update.ts`）只遍历正在更新的组件，普通物品不参与温度遍历；重复配置暖石不重复登记，转移和换肤保留逻辑组件及登记。

`ItemEntityRegistry` 独立维护小地图图标索引：`AddMiniMapEntity()` 创建图标时发出 `minimapentityadded` 生命周期通知，注册表立即登记；接收已有图标的实体时同步登记，重复接收不重复监听。实体移除时撤销图标和注册表监听，清理不依赖地面美术释放。`ItemEntityRegistry.miniMapEntities` 只读取该索引中的已启用图标，绘图成本随有图标的物品数变化，不扫描萤火虫等无图标物品。拾取、装备和鼠标持有仍由 `InventoryItem.owner` 禁用图标，丢弃恢复启用；位置继续引用逻辑实体的地面坐标。

`PrefabEntityManager.instances(prefab)` 按 prefab 索引迭代实体，调用方过滤 `inlimbo` 后读取现有 `Vector3` 坐标；模型隐藏、卸载或换肤不影响索引，`persists = false` 的有效实体仍参与 Lua 空间规则。实体在 SpawnPrefab 时同步登记，移除时退出，不依赖美术加载。皮弗娄牛的 `PeriodicSpawner` 直接消费该迭代器，通过 `distanceToSquared()` 检查间距和密度，拒绝生成后立即停止迭代，不构造存档记录或扫描其他 prefab。

`Container.toDTO()` 返回纯显示快照 `{ slotCount, slots }`，`slots` 是零基数组，空格保留为 `null`，物品仅包含快照字段，不携带实体、owner 或控制器。`toSignal()` 延迟创建并复用该 DTO 的只读 signal，UI 用 `value` 初始化并订阅变化；它不提供 `set()`，也不参与存档。`SetNumSlots()`、`OnLoad()` 和释放组件在完整更新后发布 DTO；已注册槽位的转移、数量和燃料等组件变化，由 Store 在事务提交后调用 `publishDTO()`，每个受影响容器只发布一次完整快照。直接操作底层槽位的调用方也需要在提交后发布。

`DstChestPanelElement.bindContainer(signal, toItem)` 接收 DTO signal，应用提供物品快照到 `SlotItem` 的元数据转换。面板仍调用现有 UI 槽位的 `setItem()`，物品身份与元数据沿用共享 renderer，四个字段直接订阅应用注入的实体 signals；槽数改变时重建对应 UI 槽位。关闭、换容器和移除面板时取消旧订阅。`main.ts` 将装备背包的 `container.toSignal()` 交给面板，玩家物品栏和容器共用 `inventorySlotItem()` 的显示转换；背包内容刷新由 DTO signal 驱动，其他玩家槽仍使用原来的 Store 通知路径。

## 装备存在状态与表现

手部、头部、身体装备分别使用工厂创建的 `handEquipmentExistenceState`、`headEquipmentExistenceState`、`bodyEquipmentExistenceState`，非空值的 `EQUIPSLOTS` 分别为 `HANDS`、`HEAD`、`BODY`。每个 Store 默认创建独立实例，构造函数第五个参数接受可选的状态对象，例如 `{ headEquipmentExistenceState, bodyEquipmentExistenceState }`；`handEquipment`、`headEquipment`、`bodyEquipment` 为对应的只读接口。

转移、提取、消耗或读档成功提交后，仅为被替换的装备槽发布新身份；普通组件变化或其他槽位更新不重新装备。存在状态只是发布结果，写入它不会移除物品；装备耗尽时由 prefab 移除自己的实体，库存 owner 清空槽位。普通卸下使用库存转移保留实体、皮肤和组件状态。

装备回调按 inventory.lua 执行：`InventoryStore` 记录每个装备槽上次提交时的实例，提交使其变化后，先对离开的实例（包括被移除的实例）调用 `equippable:Unequip(actor)` 并向 actor 推送 `unequip`，再对进入的实例调用 `equippable:Equip(actor)` 并推送 `equip`；同一实例只装备一次，组件更新不会重新装备。各装备 prefab 在 configure（对应 `fn`）中用 `SetOnEquip`／`SetOnUnequip` 设置回调，状态放在 inst 的运行时组件上（手持物 `HeldEquipment`、帽子 `WornHat`、护甲、红护符、背包）。世界服务（地图、法杖与钓鱼世界、reskin 特效）由 `ItemEntityRegistry.bindEquipmentWorld()` 绑定，回调执行时读取，对应 Lua 读 `TheWorld`。`main.ts` 只给 actor（`pickupDoer`）设置 `OpenEquipmentView`，并订阅只读的装备身份来更新光标动作和背包面板；读档直接调用 `InventoryStore.replaceState()`，由这次提交装备恢复的物品。

## 火把燃料与百分比

源文件位于 DST 的 `databundles/scripts_unpacked/scripts/`：`prefabs/torch.lua` 初始化 `fueled`，装备时点燃、卸下时熄灭；`components/burnable.lua` 的点燃/熄灭分别调用 `StartConsuming()` / `StopConsuming()`。`tuning.lua` 定义 `TORCH_FUEL = night_time * 1.25`，默认夜晚为 `30 * 2` 秒，因此满燃料为 75 秒。普通丢弃不点燃；投掷是独立的 `IgniteTossed()` 路径。

`components/fueled.lua` 以 `currentfuel / maxfuel` 计算比例，并发出 `percentusedchange`；`widgets/itemtile.lua` 初次刷新从 `fueled:GetPercent()` 读取比例，后续监听该事件，`SetPercent()` 用 `NUMBERFONT`、42 号字及位置 `(5, -17)` 在物品图标下方显示百分比。显示为四舍五入的整数，`0 < percent * 100 < 1` 时强制显示 `1%`；普通燃料耐久使用文字，腐败度另由 `SetPerishPercent()` 显示背景动画。

本项目的 `InventoryItemSpec.maxFuel` 是存档与转移校验用的满燃料秒数。`fueled` 组件（`packages/componets/src/fueled.ts` 的 `Fueled`，对应 `components/fueled.lua`）由 prefab 在配置时通过 `ItemEntity.AddFueled()` 添加，与 Lua prefab fn 的 `inst:AddComponent("fueled")` 一致：火把调用 `SetSectionCallback(onfuelchange)`、`InitializeFuelLevel(TORCH_FUEL)`、`SetDepletedFn(inst.Remove)`、`SetFirstPeriod(TURNON_FUELED_CONSUMPTION, TURNON_FULL_FUELED_CONSUMPTION)`；矿工灯另设 `SetDepletedFn(nofuel)`、`SetUpdateFn(fuelupdate)`、`SetTakeFuelFn(ontakefuel)`；暖石为 `USAGE` 燃料并在每次使用时 `SetPercent(GetPercent() - 1 / HEATROCK_NUMUSES)`。`ItemEntity.configure()` 在 prefab 配置之后才执行 `fueled:OnLoad`，因此存档值覆盖初始满燃料；快照按 `OnSave` 只在未满时写出 `InventoryStack.remainingFuel`，缺省表示满燃料。燃烧生命周期由 `packages/prefab/src/torch.ts` 按 `torch.lua` 注册在实例组件上的回调完成，状态（`inst.fires`、声音任务等）在实例上：`onequip` 调用 `burnable:Ignite()`，`onunequip` 调用 `Extinguish()` 并保留燃料。与 `burnable.lua` 一致，点燃只调用 `fueled:StartConsuming()`，熄灭只调用 `StopConsuming()`；扣减、分段回调与耗尽移除都在 `Fueled.DoUpdate` / `DoDelta` 中按源码顺序发生，`onfuelchange` 在燃尽时熄灭、先 `Remove` 再向持有者推送 `itemranout`。`StartConsuming()` 在物品所绑定世界的游戏时间调度器上登记周期任务（`DoPeriodicTask(period)`，`period` 默认 1 秒），每次到期结算自上次结算以来的游戏秒数；`SetFirstPeriod` 的首段消耗在下一次调度器推进时扣除（对应 `OnWallUpdate`），在此之前 `StopConsuming()` 会取消它而不扣除。`StopConsuming()` 先结算已过的部分再取消任务。装备不接收帧或 `dt`。`ItemEntity.flush()` 调用 `fueled.Settle()`，在 UI 手部转移、丢弃提交、换肤、拾取和保存前结算当前周期已经过的部分，防止燃料回升或丢失；`setRemainingFuel()` 同样先结算再 `DoDelta`。物品先于世界绑定时点燃，会在 `BindPerishWorld()` 绑定调度器后开始消耗。

`remainingFuel` 允许为 0：`fueled.lua` 把燃料夹在 0，是否移除空物品由各 prefab 的耗尽回调决定。火把仍在耗尽时移除自己；提灯（`packages/prefab/src/lantern.ts`，按 `mininglantern.lua` 把 `turnon`／`turnoff`／`nofuel`／`fuelupdate`／`ontakefuel` 注册在实例的 `machine`、`fueled` 和 `inventoryitem` 上，`_light` 等状态在实例上）在耗尽时只关灯，以 0 燃料保留。开关状态即 `machine.ison`。装备时有燃料就开灯；卸下不关灯，开着卸下时监听持有者下一次手部（或重物身体）装备再关灯；放入物品栏关灯，掉落按 `ondropped` 先关后开；开灯时按 `SetFirstPeriod` 在下一次结算额外扣一次首段燃料，关灯会取消尚未扣除的首段。提灯的耗尽不清空装备 signal。

护甲耐久沿用 `armor.lua`：prefab 只在首次创建 `components.armor` 时 `InitCondition`，因为物品栏在装备和每次提交时都会重新执行 `configureEntity`。`InventoryItemSpec.maxArmor` 是存档校验用的满耐久，`InventoryStack.armor = { condition }` 只在受损时序列化（满耐久省略，同 `Armor:OnSave`）；`ItemEntity.configure()` 在 prefab 初始化之后按存档 `OnLoad`，`durabilityPercent` 在没有 finiteuses／fueled 时显示护甲百分比。绝望石头盔 `dreadstonehat`（`packages/prefab/src/dreadstonehat.ts`）穿戴且受损时，每游戏秒按穿戴者理智比例修复最大耐久的 `1/lerp(1/MAXRATE, 1/MINRATE, sanity%)`，理智越低越快；修复期间 `dapperfn` 返回 `CRAZINESS_MED`，持续消耗理智，修满即停。修复任务不存档，读档后装备时按受损状态重新开始。套装加成需要尚未移植的 `armordreadstone`，因此始终关闭。

`packages/signals/src/equipment.ts` 提供 `createEquipmentExistenceState('HANDS')` 工厂，不导出全局装备状态。每个 `InventoryStore` 默认创建独立的 `handEquipmentExistenceState`，也可通过构造函数第五个参数的 `{ handEquipmentExistenceState }` 对象注入；`InventoryStore.handEquipment` 是该实例的只读接口。应用通过 `bindPlayerHandEquipment({ handEquipmentExistenceState: inventory.handEquipmentExistenceState, owner, ... })` 显式注入状态和装备者，再通过 `onequip(owner)` 将装备者传给 torch。存在状态表示当前装备身份，燃烧和燃料由 prefab 与实体管理。装备流为 UI / 命令 / 读档 → `InventoryStore` 完成提交 → 该库存的 signal 更新 → 旧 torch `onunequip()`、新 torch `onequip(owner)`。该 signal 的 `HandEquipment` 对象引用代表一次装备实例，成功转移或同 prefab 替换会创建新引用；失败事务不发布变化。燃料及其他库存变化不重新发布手部状态，避免显式熄灭后自动重新装备。signal 的 `entity` 引用指向已提交的手部物品实例，不复制动态组件值。signal 不序列化，存档仍保存物品快照。读档从已恢复的手部实体建立运行时组件。

`HandEquipment` 要求公开字面量属性 `readonly EQUIPSLOTS: 'HANDS'`，共享 setter 同时做运行时校验；身体装备或缺少该属性的对象不能写入，失败不修改状态、不通知订阅者。torch 实现该结构类型，公开 `itemId = 'torch'` 与 `EQUIPSLOTS = 'HANDS'`；库存只为成功提交到手部槽的物品发布此属性，存档仍使用库存领域字段，不保存运行时槽位声明。

`PlayerController` 接收只读 `InventoryStore.handEquipment`，picker 把当前手持实体交给 `componentactions.ts` 收集 EQUIPPED / POINT 动作：能力来自实体的组件与标签（`tool` 的 `<动作>_tool`、`spellcaster` 的 `castontargets` / `castonrecipes` / `castonpoint`、`lighter`、`weapon`、`fishingrod`），不按物品 ID 判断。`workable` 维护工作量和目标标签，命中帧的 `ACTIONS.<动作>.fn` 重新校验并执行 prefab 回调，再消耗工具耐久。缓冲动作的 `invobject` 是选中时手上的实体；卸装或换成另一实体会取消它，同一实体的重新发布不触发取消。手持物品需要的世界服务（法杖的地图与生成、清洁扫把的特效、鱼竿的游戏时间与组件更新）由各自的手部生命周期在装备时注入，控制器从不修改注入的只读 signal。

清洁扫把的 `CASTSPELL` 目标就是鼠标命中的实体。建筑、墙、栅栏、地面物品、虫洞和可换肤植物在实例上设置 `reskinTarget`（`PrefabInstance.reskinTarget`），其中的皮肤、脚点和有效性读取该实体的当前状态。法术函数用 `targetInstance(target)` 从命中目标取得实例并读取该视图，未提供换肤操作的普通实体仍参加标签驱动的 `CASTSPELL` 选择，是否成功由提交帧的 `SpellCaster.CanCast` 决定。绿法杖的分解同理读取实例上的 `deconstructionTarget`（`MakeDeconstructable` 设置）。

主程序通过 `ActionWorldContext.registerFrameTask` 注入 `registerFrontTask()`。手部工具不再有各自的控制器和帧任务：通用 `PlayerController` 注册一个前置任务（处理按住 F 的重复攻击），手部物品变化时取消它持有的、`invobject` 为旧物品的缓冲动作；`DeployPlacer` 只跟随鼠标更新部署预览，走近、取消和提交都属于 `PlayerController`；仍未迁移的控制器各自注册任务，`dispose()` 同时移除任务和订阅。法杖施法由输入事件及状态图时间线驱动，无需独立帧任务。

前置任务按本帧快照执行。注册函数返回的移除回调会同时停用任务包装函数，确保帧中换装不会执行已缓存的旧任务，也不会因数组变化跳过其他任务；新注册的任务从下一帧开始执行。

动作间的打断使用 `packages/signals/src/EventEmitter.ts` 的类型化同步事件。`src/view.ts` 创建玩家场景的 `actionEvents` 并通过 `ActionWorldContext` 注入；动作验证成功后发送 `action:begin`，包含动作类别与发起者 `owner`，其他订阅者先取消自己的工作，随后发起者设置新目标、动画或异步加载。控制器通过 `bindActionCancellation()` 订阅，跳过自己的开始事件，所有新动作都取消其他持有者的旧动作，不再按控制器分组或维护动作白名单。选槽、右键物品、丢弃、制作和表情轮发送带原因的 `action:interrupt`；默认响应丢弃以外的打断，游标物品使用响应全部打断。建筑预览只响应表情打断，移动只响应制作中和表情打断，由调用方传入原因过滤函数。取消逻辑及加载版本校验仍由各模块管理。`main.ts` 不保留 `cancelHandTool`、`cancelNetCapture` 或动作控制器的逐项取消回调；控制器 `dispose()`、施法输入的清理函数与场景显式销毁释放事件订阅、输入监听和帧任务。

torch 的只读 `burning` signal 独立表示燃烧状态，`onequip()` 点燃时设为 `true`，卸下、释放或耗尽后设为 `false`。燃尽时停止燃烧，调用 `entity.remove()`（物品有库存 owner 时由库存原子清空槽位，并在提交时执行 `equippable:Unequip`，对应 Lua 的 `inst:Remove()`），之后才向 owner 推送 `itemranout`，玩家的 `OnItemRanOut` 在槽位已空时装上背包里同 prefab 的下一把。普通 `extinguish()` 不改变装备。未装备的地面火把没有 owner，只移除自己；未耗尽的燃料保留在库存中。手持物的燃料由 `entity.flush()`（存档、转移前库存会调用）经 `HeldEquipment.flush()` 结算。正常卸下使用库存转移，保留实体及状态；`pagehide` 不执行资源清理。

inventory 负责权威状态和原子写入，`InventoryStore.setRemainingFuel()` 不决定燃烧或耗尽行为，也不写入零燃料的临时库存物品；玩家装备火把的耗尽路径由 prefab 调用 `entity.remove()`，实际清槽由库存 owner 执行。库存实体从剩余燃料 signal 派生只读耐久比例，应用注入 `SlotItem.signals`，共享 slot renderer 直接订阅，在物品、装备和储物槽中显示相同百分比。燃料字段随库存转移、地面掉落、换肤、拾取与存档保存保留；异步加载掉落美术时，原实体继续消耗燃料，实际提交丢弃时先结算再交接引用。

torch 的专用 ground factory 注册 `onputininventory` 和 `onextinguish`。只有库存接收成功后才执行 `OnPutInInventory()`：设置持有状态、恢复 `idle`、停止燃烧，播放玩家位置的熄灭声并释放地面音源。`OnExtinguish()` 只处理未持有、未耗尽且有火焰状态的地面火把，熄灭照明、播放地面位置的声音、恢复 `idle` 并按源 Lua 的随机速度弹起；持有或耗尽时走各自清理路径。弹跳的高度只影响 visual，脚点、存档位置与拾取使用地面坐标。两次回调不重复播放熄灭声，也不清除其他玩家装备。

`GroundItemVisual.setDefinition()` 将异步准备的模型绑定到最终提交的实体。torch factory 到 `ondropped/onload` 才绑定实体上的同一控制器；准备或取消换肤不修改控制器，提交前结算并保留燃烧状态，旧模型只释放自己的表现订阅和声音位置绑定。地面燃烧状态为可选 `components.torch = { lit: true }`，仅 torch 可携带；旧存档无该字段时保持未点燃。恢复 lit 的地面火把使用 `ignite(false)`，继续消耗燃料但不播放点燃音效。

## 耕地机 finiteuses 与部署快照

`ItemEntity.components.finiteuses` 由 `FiniteUsesComponent` 实现，库存从物品规格配置最大次数。`use(amount)` 在组件内扣减，剩余次数改变时通知当前 owner；耗尽通过 `entity.remove()` 交由库存 owner 原子移除，不发布零耐久库存快照，已移除实体不能消耗替代物品的耐久。

耕地机遵循 `prefabs/farm_plow.lua:item_ondeploy`：`ACTIONS.DEPLOY_TILEARRIVE` 在提交帧校验落点并通过 `InventoryStore.RemoveItem()` 取出原物品；`deployable` 的 `ondeploy` 调用 `finiteuses.use(1)`，保存仍有效物品的完整 `snapshot()`，再移除原物品实体。工作实体保存 `components.farmPlow.deployItem`，值为包含 `entityId/itemId/count` 与全部已支持组件状态的物品快照；最后一次使用耗尽或直接 `c_spawn("farm_plow")` 时为 `null`。

完成或被锤毁时，地面管理器从部署快照恢复新的运行时物品，沿用快照 ID 和剩余次数。返还模型异步准备期间，工作实体保留快照和可恢复的 `collapse` 阶段，成功加入地面后才移除工作实体，避免保存遗漏正在返还的物品。导出快照与运行时记录分离。读取旧存档的 `returnUses` 时转换为不带历史 ID 的物品快照；新存档只写 `deployItem`，读取器校验物品类型、数量、已消耗的耐久和身份唯一性。

## UI 事件与放置

| 事件 | 触发方式 | 应用处理 |
| --- | --- | --- |
| `game:slot-transfer-request` | 拖放，或点击拿起／放下鼠标物品 | 使用真实鼠标槽转移。兼容时按空余容量合堆，交换时携带 `swapWith`，成功后触发对应装备动画 |
| `game:slot-select` | 点击选择槽位 | 在转移拾取之前运行；可放置物品通过 `preventDefault()` 接管点击并进入放置模式 |
| `game:slot-context-menu` | 右键槽位 | 根据物品与修饰键执行吃东西、装备或丢弃等动作 |

鼠标槽使用 `cursorSlotAddress()` 的稳定地址 `{ containerId: "player:cursor", slotKey: "0" }`，由应用注册一个 `InventorySlot`，权威实体仍归 `InventoryStore` 管理。左键拿起立即执行原槽到鼠标槽的整叠转移，UI 只订阅投影并绘制鼠标图标。点击放下时，`InventoryStore.getActiveItemPlacement()` 使用目标槽和真实物品判断容量及 `stackable.CanStackWith()`。可合堆时发送实际能放入的数量，余量保持在鼠标槽。兼容的满堆保持原状。可以交换时用 `InventoryStore.swap()` 原子交换鼠标与目标。`completeTransfer()` 仅确认成功后记录来源地址并刷新投影；失败不清空鼠标槽。Esc 通过冒泡的 `game:cursor-return-request` 请求 `InventoryStore.returnCursor()`，优先完整放回来源槽，其次普通物品栏；没有可接受的完整空位时保持持有。手持地皮或种植物品时，右键位置没有可用动作（位置无效，或指着不提供动作的实体）也走同一归还，对应 Lua 的 `ReturnActiveItem`。鼠标槽不参与自动接收、制造产物分配或自动材料消耗，拖放继续使用直接移动和合堆。未持有物品时，可取消的 `game:slot-select` 仍先于转移请求执行，建造和播种可认领点击进入自己的动作预览。

光标物品点到世界目标时一律由 `PlayerController` 经 `GetUseItemActions` 选取 `COMPONENT_ACTIONS.USEITEM`（tradable、fertilizer、bathbomb、repairer、shaver、occupier 等），走到 `ACTIONS[action].distance` 后缓冲，命中帧执行 `ACTION_FNS` 中的 fn；物品通过 doer 的 inventory（`RemoveItem`）或组件自身（`fertilizer:OnApplied`、`repairable:Repair` 的 stackable 消耗）移除，应用层不注入 source／take 回调。

唱片使用通用 USEITEM.tradable → GIVE → BufferedAction → SGwilson give 第 13 帧 → trader.AcceptGift；动作保存真实 doer、target、invobject，走近和提交前验证由共享入口负责。留声机在 `phonograph.ts` 注册 `ShouldAcceptItem` 和 `OnGetItemFromPlayer`，`deleteitemonaccept = false`，接收后通过 inventory 的 DropEverything / GiveItem 完成退片和保留新唱片，再启动 machine。应用层不枚举留声机目标、不拦截专用点击，也不注入扣物品回调。唱片身份、皮肤与组件状态随真实库存实体转移；物品快照的 `inventory` 保存内部唱片，旧 `phonographRecord` 字段只作兼容曲目投影。

`game:cursor-return-request` 携带可选的来源地址，请求归还鼠标槽内物品；这些事件均穿过 inventory bar 的 shadow root 冒泡。`game:slot-select` 可取消，使点击建筑物品时先启动放置，而不会先把整叠物品拿起来拖放。

网页屏蔽浏览器原生右键菜单，游戏使用自己的右键映射。

右键输入参考 `widgets/invslot.lua:OnControl()` → `DropItem()` / `UseItem()` → `components/inventory_replica.lua` 的职责边界：`SlotModel.item` 暴露只读 UI 投影 signal，renderer 将右键和修饰键写入 input signal，`bindSlotContextMenuInput()` 在每次输入时读取槽位投影并产生 `drop/use` 请求。`inventoryBar.contextMenu` 同步发布请求，应用订阅后核对实际物品实体、类型和皮肤，再调用库存和场景动作。输入由同步的 `createRenderEffect` 逐次处理，不用会合并连续点击的 `createEffect`；槽位投影变化不触发操作，重新连接不重放旧请求。renderer 断开时释放输入订阅，场景显式停止时释放应用订阅。原有 `game:slot-context-menu` 事件及其 `{ slot, shiftKey }` detail 继续跨 shadow root 冒泡，网页的 Shift + 右键仍丢弃一个物品。

## 当前动作与动画

`packages/prefab/src/food.ts` 定义已接入食物的源 Lua 数值：种子为 4.6875 饥饿，香蕉奶昔为 8 生命、25 饥饿、33 理智。`bananajuice` 来自 `preparedfoods.lua:571`，数值分别为 `TUNING.HEALING_MEDSMALL`、`CALORIES_MED`、`SANITY_LARGE`；共享 `prefabs/preparedfoods.lua` 将这些数值装到 edible 组件，`fooddrink` 标签决定喝饮料动画。

点击库存食物时，`PlayerController.GetInventoryItemAction()` 从 `componentactions.lua` 的 `INVENTORY.edible`（执行者带 `<食物组>_eater` 或 `<食物类型>_eater` 标签、物品带对应 `edible_*` 标签时给出 `EAT`）取得动作，`DoAction()` 直接缓冲到状态图；移动、Esc 和其他点击按 `PlayerController` 的通用规则取消。缓冲动作保存原始食物实例，第 12 帧由共享的 `ACTIONS.EAT.fn` 调用执行者的 `eater:Eat`，按该实例的 `edible` 结算效果并消耗一份；同一实例移动槽位或换皮肤仍有效，替换为同 ID 的另一实例不会误消耗。`meatballs` 与其他固体食物共用这条路径。`SGwilson` 按食物自身的 `fooddrink` 标签选择 `quick_drink_pre → quick_drink` 或 `quick_eat_pre → quick_eat`，第 10 帧分别播放 sip / eat；业务提交不等待美术加载。

持有 active item 时，库存左键继续拿取／交换，右键按 Lua 的 `UseItemFromInvTile` 通过 `PlayerActionPicker.GetUseItemActions` 和 `PlayerController` 提交 `BufferedAction`。`FEED`、`ADDFUEL`、`ADDWETFUEL` 的共享动作函数直接访问原始目标及物品实例的组件；应用层不提供 `useFuel` 回调，也不拼装目标代理。

种子左键进入光标槽，使用真实种子和土坑实例选取 `PLANTSOIL`。普通角色进入 `dolongaction`，1 秒后由共享动作函数取出一粒种子，交给 `farmplantable:Plant` 替换土坑、生成作物并通知 `on_planted` / `itemplanted`。正在耕地及破损土坑按源 `NOCLICK` 标签拒绝鼠标选取。取消时光标物品保留；没有 `beginFood` 选择回调或独立的种植目标列表。

拿出／收起动画由 SGwilson 的全局 `equip`／`unequip` 事件处理器决定：处于 idle 或 channeling 状态时，装备到手部进入 `item_out`，装备到头部或身体进入 `item_hat`；从手部卸下进入 `item_in`，从其他槽位卸下进入 `item_hat`（`GetUnequipState`）。当前状态自己定义了同名处理器时由状态处理（如 `shell_enter`、`shell_hit`），`acting` 状态忽略这些事件。动画使用 `anim/player_actions_item.zip`。

读档恢复装备同样会推送 `equip`，与 Lua 的 `Inventory:OnLoad` → `Equip` 一致；失败的库存事务不会改变装备槽，因此也不会触发事件。

Shift + 右键已占用的库存或装备槽，在玩家当前地面位置丢弃一个物品。帽子及注册的目录物品使用源动画/build，其他未注册物品回退到其库存图标。普通掉落物点击拾取成功后回到物品栏；专用生物 prefab 可定义不同捕获或交互行为。

成功丢弃或普通拾取都播放 `anim/player_actions_item.zip` 的 `pickup`。`packages/stategraphs/src/SGwilson.ts` 为 `pickup` 设置 `playbackRate: 0.5`，即源动画的一半速度。

地面模型的源原点是脚点，供排序、拾取与存档使用；不能因为图片较高或有多层部件而改用图片中心。

## 锅组件与烹饪请求

世界建筑的 container 在 prefab 初始化时建立，并注册其实际 slots 到 InventoryStore；读档阶段先注册的槽位通过 BindSlots() 交给同一个 container 使用，避免双份库存。容器 DTO signal 直接绑定面板，事务完成后发布投影。

Lua 链路是 containers.lua:buttoninfo.fn → ACTIONS.COOK.fn → stewer:StartCooking()。UI 只提交请求，按钮按容器满格状态启用；动作检查其他开启者与可烹饪状态，已在烹饪的重复请求不重新计时。stewer 从自己的 container 读取原料实体，经 cooking.CalculateRecipe() 得到产物和时间，在开始回调后关闭容器、销毁内容并禁止打开。DestroyContents() 通过实体的库存 owner 移除材料，UI 投影不参与权威消耗。

components/stewer.ts 用实体的 `DoTaskInTime` 先后执行 `dostew` 和 `dospoil`（不逐帧更新），管理readytocook/donecooking 标签、原料与厨师记录及保存恢复；prefab/cook_pot.ts 将开始、继续、完成回调接到动画和声音，并按配方的 build、symbol 和 potlevel 显示锅中产物。存档写 stewer 自己的 OnSave（product、done、product_spoilage、spoiltime、remainingtime、ingredient_prefabs、chef_id），旧的 phase/remainingSeconds 格式在读取时迁移。收获时产物交给收获者的 `inventory.GiveItem`，没有收获者时用 `LaunchAt` 弹出。

换肤的逻辑状态是实体 sprite json 的 skinId（建筑、墙、栅栏、植物、虫洞为 `PrefabInstance.sprite`，物品为 `ItemEntity.sprite`）。任何带 sprite 的实体经 `reskinTarget(view)` 成为 reskin 目标；施法前不等待皮肤资源，命中帧由 `reskinEntity()` 按 `reskin_tool.lua` 的 `spellCB` 重新计算 `GetNextSkin`、记入工具缓存并写入 sprite json。display 按声明加载并换上皮肤，保留实体根、组件、脚点和动画进度；实体自己的换肤后处理订阅该 skinId；保存时写在记录的 `skinname`，与 `EntityScript:GetSaveRecord` 一致。
