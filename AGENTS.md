# Repository instructions

本文件只划分 monorepo 各部分的职责，并列出全仓库通用的规则。各 package 的具体规则写在其目录下的 `AGENTS.md`，修改某个 package 前先读对应文件；规则只写在它所属的 package 中，不在此重复。

## Task workflow: one git worktree per task

多个会话会同时使用主检出目录（`main`），其中可能有其他会话未提交的修改。每个任务按以下流程进行：

- 开始前从最新的 `main` 为任务新建分支和独立的 git worktree，例如 `git worktree add ../dontstarve-web-<task> -b <task> main`，然后在 worktree 内执行 `pnpm install --offline --frozen-lockfile`。所有修改、导入脚本和测试都在该 worktree 内完成，不在主检出目录中改代码。
- 浏览器测试使用本 worktree 自己启动的 vite 测试服务和未被占用的端口，不复用其他 worktree 或会话的服务；不终止不属于本任务的进程。
- 本机只运行与改动相关的 vitest 文件和类型检查，不在本机跑全量测试。全量 vitest、静态检查、`tools/` 测试和存档导入的 Python 测试由 `.github/workflows/test.yml` 在推送分支时于 GitHub runner 上运行，见 [测试文档](docs/testing.md)。仓库是公开的，推送任务分支会公开其中的全部提交，包括本地 `main` 上尚未推送的提交；推送前先用 `git log HEAD --not --remotes` 查看将新公开的提交，确认其中没有密钥等不应公开的内容。为了用 Actions 运行测试而推送任务分支或 `ci` 分支，无需用户确认。
- 相关 vitest 测试和类型检查通过后，在任务分支上提交，把最新的 `main` 合并进来并推送任务分支，等该提交的 `Tests` 运行全部通过（改动影响启动或加载时，其中的浏览器 job 必须通过；影响性能时另跑相应的性能用例），再把任务分支合并到 `main`。
- 等待 CI 期间 `main` 又有新提交时：有冲突，或两边涉及相同的 package、公共接口、登记表、生成文件或 `.github/workflows/test.yml`，则再次合并 `main`、推送并等一次 CI；否则直接合并，不重跑。
- 合并到 `main` 后，用 `git push origin <合并后的 SHA>:refs/heads/ci` 对合并结果做兜底验证，不必等待结果，失败时优先修复。`ci` 分支只用于这种验证，新推送会取消旧的运行。这次推送同样先查看将公开的提交，无需用户确认。
- 提交前运行 `pnpm check:conventions`，不得增加违规。它对照 `scripts/conventions-baseline.json` 检查本文件和各 package `AGENTS.md` 中可机械判断的规则，只在某个文件某条规则的违规数超过基线时失败；修掉违规后用 `node scripts/check-conventions.mjs --write-baseline scripts/conventions-baseline.json` 收紧基线。确属合理的例外在该行或上一行写 `// conventions-allow <规则>: <理由>`，不靠放宽基线绕过。
- 代码格式由 Prettier（`.prettierrc.json`：2 空格缩进、120 列、单引号）统一，忽略范围见 `.prettierignore`（`public/`、JSON、Markdown、HTML、YAML 和生成的 `packages/ui/src/categories/generated.ts`）；ESLint（`eslint.config.mjs`，目前为 `curly: all`：`if`／`else`／循环体一律用花括号块；`prefer-object-spread`：构造新对象用 `{ ...a, ...b }` 而不是 `Object.assign({}, …)`；`no-restricted-properties`：禁用 `Object.defineProperty`／`Object.defineProperties`／`Reflect.defineProperty`，通过属主接口写入或构造新对象）检查 Prettier 不管的规则。pre-commit 钩子 `.githooks/pre-commit` 对暂存的文件运行两者，`pnpm install` 的 `prepare` 脚本设置 `core.hooksPath`。钩子失败时用 `pnpm exec prettier --write <文件>` 或 `pnpm exec eslint --fix <文件>` 修正后重新暂存，不用 `--no-verify` 跳过；`pnpm format:check` 与 `pnpm lint` 检查整个仓库。`// conventions-allow` 等作用于下一行的注释要紧贴被豁免的语句，格式化把语句移到块内时注释随之移入。
- 合并到 `main` 时不得覆盖主检出目录中其他会话未提交的修改：不对主检出目录执行 `git stash`、`git reset`、`git checkout -- <path>` 或 `git clean`。如果合并会触及这些文件，先暂停并向用户确认处理方式。
- 合并完成后删除该任务的 worktree 和分支。

## Shell

- 运行 shell 命令时显式指定 bash（如 `bash -c '...'` 或 `bash script.sh`），不使用环境的默认 shell：默认 shell 可能是 zsh，其变量不分词、未匹配的通配符报错等行为与 bash 不同。

## Packages and ownership

以下职责适用于新增代码和迁移代码；已有兼容实现不能作为继续跨层存取状态、加载资源或复制控制器的依据。

| 层次／入口 | 负责 | 不负责 | 细则 |
| --- | --- | --- | --- |
| `PrefabInstance` 及 prefab 专用实例子类 | 实体身份、`saveRecord`、`status`、`persists`、标签、组件、逻辑 transform，以及 `SpriteState` 声明；prefab 专有状态和纯派生状态也放在实例或所属组件上 | 美术资源 IO、实际 sprite／visual 的创建挂载释放、相机朝向、逐帧几何和渲染排序 | [prefab](packages/prefab/AGENTS.md) |
| `packages/prefab` 的 prefab、行为回调和 manager | 按 Lua 组装实例与组件，选择动画及循环方式，声明外观／FX，处理源 prefab 回调与保存恢复；manager 管集合、查询索引、注入依赖和共享资源所有者的生命周期 | 复制组件规则，另存实例状态副本，管理 model 子树、逐实体材质和相机 effect，等待美术加载后才创建或修改逻辑实体 | [prefab](packages/prefab/AGENTS.md) |
| `packages/componets`、`packages/prefab/src/components` | 组件的权威数据、校验、状态转换、消耗、游戏时间任务、组件事件和组件存档；通过注入的逻辑实体访问标签、位置与其他组件 | 通过 `model.userData` 找宿主数据，选取鼠标目标，加载或操作显示对象，以动画绘制／卸载代替业务计时完成 | [componets](packages/componets/AGENTS.md) |
| `packages/brains`、`packages/behaviours` | 按源 brain 评估行为优先级、选择目标和发起逻辑动作 | 直接提交 stategraph 命中帧的工作，改写组件结算规则，操作 model／sprite 或加载美术 | — |
| `packages/stategraphs` 的动作选取、`BufferedAction` 和 stategraph | 根据实体标签与组件能力选动作，缓冲与取消动作，按源状态图帧点提交，在提交时重新校验并调用组件／实体提供的操作 | 在控制器中重做伤害、工作量、采摘、掉落等组件规则；按 prefab ID／受击动画猜能力；创建或替换目标的 sprite／display | [stategraphs](packages/stategraphs/AGENTS.md) |
| `packages/display` 的 `PrefabDisplay`、`PrefabDisplayGroup`、`SpriteResources` 等 | 订阅实例的 sprite json（由实例声明与生命周期 `createMemo` 派生的单一快照），执行显示 diff；复用实例的 transform 根节点，挂载场景并创建、释放 visual，加载并缓存声明的美术；应用皮肤、符号、跟随动画、FX、相机朝向、八向画面和显示偏移；世界光照的呈现（ambientlighting／colourcube 的状态与过渡、LUT 资源、光照贴图和后处理管线） | 决定 prefab 的业务状态、源动作或循环方式；扣物品、采摘、成长、工作量结算或决定实体何时永久移除 | [display](packages/display/AGENTS.md) |
| `packages/animation` 的 sprite／controller、resident、atlas 和批次 | 解码与复用动画资源，推进实际播放，执行帧／队列／完成通知，生成和合成帧几何，合批及渲染；resident 提供 display 使用的通用驻留机制 | 持有实体组件或存档状态，选择某 prefab 下一步业务动作，以是否有 visual 决定业务结果 | [animation](packages/animation/AGENTS.md) |
| 应用层 `src`，包括 `sceneEntities.ts`、`registerDisposal.ts`、`main.ts` | 构造世界，在会话开始时重置全局 scheduler，绑定 `TheWorld`，注入库存和其他查询接口，连接输入／UI／存档，注册控制器与显式释放 | 增加 prefab 专用规则、备用控制器或资源加载流程；在动作接线处逐个枚举 manager 的目标列表作为目标发现机制 | [src](src/AGENTS.md) |
| `packages/signals` | 信号、memo 与 effect 调度，`watchSignal` 生命周期桥，世界输入的绑定与门控 | 业务状态、组件规则或显示对象 | [signals](packages/signals/AGENTS.md) |
| `packages/inventory` | 库存权威状态与领域类型、槽位与堆叠限制、纯 `craft()` 计算及原子应用 | UI 渲染；应用物品元数据（在 `src/inventoryItems.ts`） | [inventory](packages/inventory/AGENTS.md) |
| `packages/widget` | 按 Lua widgets 组装通用和组合 UI Widget，负责布局、美术、选择和交互 | 持有实体、库存或游戏状态，提交制作结算 | [widget](packages/widget/AGENTS.md) |
| `packages/ui` | DOM UI：物品栏、制作栏、容器面板等，镜像应用状态、装配 Widget 并发出 UI 事件 | 持有权威库存或游戏状态 | [ui](packages/ui/AGENTS.md) |
| `packages/map` | 地图视图：地皮整图、小地图图标与 DOM 呈现 | 世界地皮或实体的权威数据 | — |
| `packages/sound` | 声音呈现调度 | Lua 事件到 FEV 的映射与播放入口（在 `packages/prefab/src/sound.ts`） | [prefab sound](packages/prefab/docs/sound.md) |

## Lua parity and missing implementations

- Align TypeScript implementations with the corresponding DST Lua source under `/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts`: preserve responsibility boundaries, tags and components, action selection and buffering, stategraph timing and lifecycle, validation, state transitions, consumption, and save/load behavior.
- If Lua alignment depends on missing functionality in `packages/prefab`, `packages/brains`, `packages/componets`, or another package, add the smallest source-faithful implementation in the owning package as part of the same change. Do not bypass missing implementations with application-level prefab special cases, callback chains, or duplicate controllers.
- Start every port from its scaffold, as the next section describes. Also read the Lua the scaffold does not show, such as the actions, callers and helpers around what you port.

## Porting from a Lua scaffold

- 任务涉及的未实现功能，以及已实现但在接口、参数、行为、副作用、回调或执行时序上与 Lua 存在差异的功能，都必须先用 `tools/lua-extractor` 加 `--state-drafts` 生成对应 scaffold 和 draft，再按 Lua 源码逐行对齐实现、逐个填写其中的 `TODO`，不对照 Lua 手写骨架。
- 已有实现的差异须在所属 package 内修正，并同步迁移受影响的调用方。不得为迁就现有 TS 接口或行为创造兼容性写法，包括兼容签名、参数重载、兼容适配层、特判或替代逻辑。
- `--source-root` 或 `DST_LUA_ROOT` 指向上面的 Lua 目录，细节见 [lua-extractor](tools/lua-extractor/README.md)：
  - 整个 prefab 文件：`pnpm extract:lua --scaffold prefabs/<name>.lua`。已有 profile 的 prefab 还可以用 `--prefab <id> --scaffold <函数名>`，得到按录制推断的类型和未执行分支的标注。
  - 整个组件：`pnpm extract:lua --scaffold components/<name>.lua`。
  - 整个 brain：`pnpm extract:lua --scaffold brains/<name>.lua`。没有 `Class` 的模块（如 `braincommon.lua`）不支持整文件生成，按单个函数生成。
  - SG、brain、behaviour、widget 或组件的单个函数：`pnpm extract:lua --scaffold '<文件>.lua#<Lua 名或 @行:列>'`。
- 生成移植用的 scaffold 时默认加 `--state-drafts`，得到最完整的状态提示：它包含 `--state-hints` 的全部 `// State:` 注释，并把 `// JS draft:` 收窄为按状态与单位分析、映射到项目接口的草稿，无法安全映射的保留原 Lua 和 TODO；与 `--state-hints` 同时传时结果相同。该参数适用于上面所有 scaffold 命令（包括 `--prefab <id> --scaffold`），草稿只是供核对的注释，填写前仍按 [lua-extractor](tools/lua-extractor/README.md#narrow-js-drafts-with-state-analysis) 的说明核对 import、可选字段、回调签名和借用向量的生命周期。
- 实现 component、stategraph、brain 或 behaviour（包括 `behaviourtree.lua` 的节点和 `BrainCommon` 函数）时，无论是新增、补齐已有实现的分支，还是修复核对中发现的缺口，都必须先生成 scaffold 模板代码，再在模板上做最小实现：只填写任务用到的函数和分支，其余按下一条注释标明。SG、behaviour 没有整文件 scaffold，逐个为要实现的函数或方法生成；brain 也可以用整文件 scaffold 生成，未实现的函数和方法按下一条整段注释掉；SG 文件里的一个 `State{...}` 表用 `stategraphs/<文件>.lua#State:<状态名>` 整个生成，回调在表内原位生成：方法用 `<文件>.lua#Class:Method`（如 `behaviours/useshield.lua#UseShield:Visit`）；`Class(Base, function(self, ...))` 构造函数没有名字，用 `<文件>.lua#@<行>`；已有 profile 的 prefab 可从 `--declarations` 的 `declarations.functions` 读取每个函数的 `scaffold` 选择器。
- 名字和结构以 scaffold 为准：保留它给出的 Lua 名字、参数、`if`／`return` 结构、语句顺序和 `// Lua <行>` 标注，`// Units:` 标出的 DST 长度用 `dstUnitsToWorld` 换算。因此 prefab 的 `local function` 是模块顶层的同名函数，组件构造函数的参数是 Lua 去掉 `self` 后的参数，标签、`AddComponent` 和回调注册都出现在 Lua 的位置。
- 只实现任务需要的源码分支，不发明行为。未实现的部分一律用注释标明，不留可运行的占位：整个函数未实现时，把它的 scaffold 函数或方法整段注释掉（文档注释、签名、各个 hole 和结尾括号，`//` 之后保留代码缩进；生成时加 `--unported <名字>` 可直接得到注释掉的函数）；已实现的函数里未实现的语句，在原位置写 `// Not ported (Lua a-b): <原因>.` 并附上原 Lua。不写空方法、`return undefined` 之类的桩；`PrefabInstance` 的 `AddTransform()` 和 `AddAnimState()` 是例外，它们对应的部件已由实例创建。
- scaffold 不决定归属：代码放在哪个 package、状态由谁持有、用哪个项目接口（`addComponent`、`inst.addTag`、`DoTaskInTime`、signal 等）仍按本文件和各 package 的规则。


## Cross-package ownership

- 状态只有一个权威所有者：工作量在 `workable`，再生任务在 `pickable`／`growable`，燃烧任务在 `burnable`，实体持久化在 `instance.persists`，皮肤在 `instance.skinId`（即 sprite json 的字段）。manager、目标 view、display 和 UI 不另建同名可写副本或靠 effect／回调双向同步。组合状态用纯 `createMemo` 从所属实例和组件派生。
- prefab 通过 `instance.sprite` 声明 clip、队列、外观和 FX；display 将声明交给 animation 执行。display／animation 可以通知已加载、已绘制和 clip 完成，也可以调用实例已经声明的完成回调；业务规则和实体移除决定仍属于声明该回调的 prefab／组件。游戏时间任务不能改成等待这个完成通知。

- 游戏时间只有一个时钟：`packages/signals` 的全局 `scheduler` 和 `GetTime()`，对应 Lua 的 `scheduler = Scheduler()`（`scheduler.lua`）与 `GetTime()`（`mainfunctions.lua`）；`SGManager` 也是全局单例。实体任务、组件计时、stategraph 和世界系统都直接使用它们，不另建 `GameTimeScheduler`，也不通过构造参数、世界上下文或 `BindScheduler` 传递或迁移时钟。读档或新建世界会话时由 `createWorldState` 调用 `scheduler.Reset(elapsedSeconds)`；测试由全局 setup 在每个用例前重置，用例需要非零起始时间时调用 `scheduler.Reset(t)`。

- `TheWorld.Map` 是全局单例，对应 Lua 的同名全局：`import { TheWorld } from`（`packages/prefab/src/TheWorld.ts`），`Map` 是当前世界的 `TurfMap`。prefab、组件、brain 和 stategraph 在 Lua 读 `TheWorld.Map` 的位置直接读它，不通过构造参数、世界上下文（`worldServices`）或注入的回调传递地皮查询，也不为「没有地图」写后备分支：未绑定时读取会报错。`TheWorld.Pathfinder` 随 `BindMap` 建立，同样直接读：`LocoMotor` 自己用它寻路，构造选项只有 `pathcaps`；墙类 prefab 调用 `TheWorld.Pathfinder.AddWall`／`RemoveWall`。生物脚下的地面用实体方法 `IsOnValidGround()`／`IsOnPassablePoint(include_water?)`，选点用 `FindWalkableOffset(position, …)`（`packages/behaviours/src/simutil.ts`），都不接收地图参数。海面用 `TheWorld.Map.IsOceanAtPoint(x, y, z)`，物品的漂浮和沉没也由 `floater` 与 `ocean_util.ts` 直接读它。动作和法术的目标点用 `IsGroundTargetBlocked(pt, range?)`，锄地、翻土和犁地用 `CanTillSoilAtPoint(x, y, z, ignore_tile_type?)`、`CollapseSoilAtPoint(x, y, z)`、`CanTerraformAtPoint(x, y, z)`；自行移动的实体不越出地图边缘，用 `ConstrainToWorld(position, radius)`（`packages/prefab/src/worldBounds.ts`）。应用层建立世界时调用 `TheWorld.BindMap(turfMap)`；测试由全局 setup 在每个用例前绑定一张全是陆地的地图，需要其他地形时调用 `TheWorld.BindMap(map)` 或 `tests/fixtures/worldMap.ts` 的 `worldMap(rules)`。

- `TheWorld` 的 `state`、`components`、标签和事件同样是全局的，在 Lua 读它们的位置直接读，不经构造参数、`fn` 参数、世界上下文或 `worldServices` 传递，也不为「没有世界」写后备分支。都在调用时读取当前世界，不得在模块顶层求值。
  - `TheWorld:HasTag("cave")` 用 `TheWorld.HasTag('cave')`。
  - `TheWorld:PushEvent` 用 `TheWorld.PushEvent(event, data)`，以 `TheWorld` 为 source 的 `ListenForEvent` 用 `TheWorld.ListenForEvent(event, fn)`，返回的退订函数由监听者登记（`inst.onRemove`）；事件类型登记在 `worldContext.ts` 的 `WorldEvents`。
  - `TheWorld.components.x` 直接读，对应 Lua 的同名写法，不经构造参数、`fn` 参数、实例字段或 `worldServices` 传递；成员登记在 `worldContext.ts` 的 `WorldComponents`，都可能为 `undefined`：Lua 判空的位置照样判空，Lua 直接使用的位置用 `!`。应用层在 Lua `AddComponent` 的位置调用 `TheWorld.AddComponent(name, component)` 登记，`TheWorld.Reset` 清空；测试用同一方法登记所需的组件或替身。
  - `createWorldState` 调用 `TheWorld.Reset(tags)` 和 `bindWorldContent(sources)` 开始新的世界会话。测试由全局 setup 在每个用例前换成没有标签和监听者、秋季白天的世界；需要其他状态时用 `bindTestWorld()` 或 `bindWorldContent`，需要洞穴时用 `TheWorld.Reset(['cave'])`；同时建有原世界和读档世界的用例，用 `bindTestWorld()` 返回的 `bind()` 指明当前运行的是哪一个。

- `SpawnPrefab(name, position?, skin?)` 是全局函数，对应 Lua 的同名全局加其后的 `Transform:SetPosition`：`import { SpawnPrefab } from`（`packages/prefab/src/SpawnPrefab.ts`）。prefab、组件、brain 和 stategraph 在 Lua 调用它的位置直接调用，不经构造参数、`fn` 参数、世界上下文、`map` 或实例字段传递，也不另建 `spawnXxx` 之类的包装注入。它经 `TheSim.SpawnPrefab` 在当前世界的 `PrefabEntityManager` 中生成实体；未注册的 prefab 返回 `undefined` 并打印 `Can't find prefab`，正在销毁的世界不再生成实体。需要专用实例类时用 `instanceof` 检查或 `as` 取得。`world_fx.ts` 的特效也这样生成，再按 Lua 操作得到的实体：`SpawnPrefab('collapse_small', pos)?.SetMaterial('wood')`、`SpawnPrefab('shatter', pos)?.SetLevel(level)`、`?.setScale(x, y, z)`、`fx.entityParent = inst`、`fx.AddFollower().FollowSymbol(...)`；转向用 `TurnFx(fx, rotation)`。物品同样这样生成，需要数量时再按 Lua 调用 `components.stackable.SetStackSize(n)`；`LootDropper`、`Shaveable`、`Crop`、`Stewer`、`FishingRod` 等组件自己调用它，不接收生成函数。掉落由实体自己的 `components.lootdropper`（`DropLoot`／`SpawnLootPrefab`）完成，放下物品由持有它的 `inventory:DropItem`、`container:DropItemBySlot` 或物品的 `inventoryitem:OnDropped` 完成，不注入 `dropLoot`、`dropItem` 之类的回调。测试观察或替换生成的实体时用 `tests/fixtures/mockSpawnPrefab.ts` 的 `mockSpawnPrefab`，只看特效时用其中的 `mockWorldFx`，只看物品或掉落时用 `mockItemSpawner`／`mockDropLoot`；没有注册物品 prefab 的测试由 `tests/fixtures/testItemSpawner.ts` 生成物品，建有两个物品世界时用 `ItemWorldFixture.bind()` 指明物品生成在哪一个；两个世界并存时用 `TheSim.BindEnts(manager)` 指明在哪一个中生成。

- `SpawnSaveRecord(saved)` 是全局函数，对应 Lua 的同名全局：`import { SpawnSaveRecord } from`（`packages/prefab/src/SpawnSaveRecord.ts`）。`container`、`inventory`、`occupiable`、`grower`、`unwrappable` 等组件和 prefab 在 Lua 调用它的位置直接调用，不接收恢复函数。物品记录由应用层的物品注册表恢复（`createInventoryStore` 用 `TheSim.BindItems` 绑定），其他 prefab 在当前世界的 `PrefabEntityManager` 中生成，有 `x`／`z` 时放在该处；未注册的 prefab 返回 `undefined` 并打印警告，调用者按 Lua 的 nil 跳过。测试由 `testItemSpawner.ts` 恢复物品，用最后建立或最后 `bind()` 的物品世界；需要替换时用 `mockSpawnPrefab.ts` 的 `mockSpawnSaveRecord`。

- `TheSim` 是全局单例，对应 Lua 的同名全局：`import { TheSim } from`（`packages/prefab/src/TheSim.ts`）。目前有 `FindEntities(x, y, z, radius, musttags?, canttags?, mustoneoftags?)` 和 `FindFirstEntityWithTag(tag)`，在 Lua 调用它们的位置直接调用，不经实体（`inst.TheSim`）、构造参数或世界上下文传递，也不为「没有世界」写后备分支。`TheSim:GetTick()`／`GetTickTime()` 用 `packages/signals` 的 `GetTick()`／`GetTickTime()`。它查询当前世界的 `Ents`：`PrefabEntityManager` 构造时自行绑定，后构造的取代先前的；组件和 brain 自己在 Lua 的位置查询，不接收注入的查询函数；`simutil.lua` 的 `FindEntity` 和 `GetClosestInstWithTag` 是 `packages/behaviours/src/simutil.ts` 的同名函数。该文件中按 `AllPlayers` 查玩家的 `FindPlayersInRange`、`FindClosestPlayerToInst`、`IsAnyPlayerInRange` 等是 `packages/prefab/src/simutil.ts` 的同名函数，直接调用，不注入。测试由全局 setup 在每个用例前绑定一个空世界；同时建有原世界和读档世界的用例，用 `TheSim.BindEnts(manager)` 指明当前运行的是哪一个。

- `AllPlayers` 是全局数组，对应 Lua 的同名全局：`import { AllPlayers } from`（`packages/prefab/src/AllPlayers.ts`）。在 Lua 遍历它的位置直接遍历，不经 `getPlayers` 之类的回调、构造参数、世界上下文或 `worldServices.player` 传递。只有 `player_common.ts` 的 `fn` 和 `OnRemoveEntity` 增删它。单机只有一个玩家，Lua 读 `ThePlayer` 的位置用 `AllPlayers[0]`，没有玩家时为 `undefined`。测试由全局 setup 在每个用例前清空它；`testPlayer` 和 `wilsonPlayer` 建立的玩家自动加入，其他实体用 `tests/fixtures/mockAllPlayers.ts` 的 `addPlayer` 加入，或用 `setAllPlayers` 指定全部玩家。

- 不得用 `Object.assign` 或对象展开合并的方式写入实体、组件或其他对象的状态（`components`、实例字段、`userData` 等）；必须通过属主提供的接口写入，比如 `addComponent`、setter 或组件方法。只有构造新对象时（`Object.assign({}, ...)`、`{ ...a, ...b }`）可以使用。

## Spatial queries and distance calculations

- Methods of `TheWorld.Map` and `TheSim` keep the Lua name and the Lua parameters: `TheWorld.Map.GetTileAtPoint(x, y, z)` and `TheSim.FindEntities(x, y, z, radius)` take three numbers, and a method whose Lua takes `pt` takes a `Vector3`. Coordinates and radii are world units. Do not add a `Vector3` overload or build a vector only to call one.
- Elsewhere, pass positions as `Vector3` values and calculate distances directly with `distanceTo()` or `distanceToSquared()`; use squared distances for radius comparisons. Ground-contact positions already have `y = 0`, so do not separate the Y axis, project onto XZ, or create temporary vectors to zero Y. Reuse existing position vectors without mutating them.


## Page lifecycle

- Do not register resource cleanup on `pagehide`; leaving the page does not require application-managed disposal. Do not move the same cleanup to `beforeunload` or `unload`, or add a shutdown manager solely for page departure.
- Keep explicit disposal and subscription cleanup for lifecycles within the running page, including entity removal, unequipping, scene teardown or reinitialization, and tests.


## Representative tests

- 单个 package 的 Vitest 用例放在所属的 `packages/<package>/tests`，应用层和无单一归属的跨包集成用例放在 `tests/integration`，跨包共用夹具放在 `tests/fixtures`。整游戏 Playwright 用例放在 `tests/browser`，生产资源缓存用例放在 `tests/asset-cache`。运行命令见 [测试文档](docs/testing.md)。
- Tests may copy `public/saves/Cluster_1` into the relevant `tests` directory and modify the copied save to construct any required test scene.
- Keep tests focused on representative behavior: a normal flow, a meaningful boundary or cancellation, and state/resource preservation where relevant. Avoid adding a separate test for every prefab, cosmetic skin, equivalent command spelling, or combination of inputs handled by the same implementation.
- Sample distinct asset/rendering paths, such as split bank/build archives, symbol overrides, layered sprites and invisible equipment. Use the asset import scripts' `--check` modes for exhaustive catalog/path/byte validation instead of rendering every cosmetic variant in tests.
- Playwright 只测试游戏能否正常启动和加载，以及性能（加载耗时、帧耗时等）。其他交互流程，包括输入、动作选取与提交、UI 事件、`c_spawn`／`c_give`／`c_save()` 和存档往返，都在 vitest 中从代码层面测试：直接驱动所属的类、事件和调试命令函数，不为它们新增 Playwright 用例。纯领域规则同样用单元测试覆盖，同一断言不在两处重复。
- Remove obsolete tests and unused fixtures rather than leaving them skipped or excluding them through runner configuration.


## Debug command documentation

- After each change, check whether debug commands, arguments, behavior, or prefab IDs changed. Update the debug command section of `packages/prefab/README.md` in the same change, including syntax, parameters, examples, and supported `c_spawn` IDs; revise or remove outdated entries.
- After completing a change that adds a debug command or newly supported prefab/item ID, consult [the prefab command static audit](docs/dst-prefab-console.md) and test the new command support, including `c_spawn` and/or `c_give` as applicable. Also test `c_save()` after executing the commands: verify successful save export and reload, preserving the resulting entities/items and relevant identity, position, quantity, skin, and component state. Keep automated coverage representative as required above.


## DST assets

- Mirror assets from `/data/copy/AssetArchive-Dev/data/DST/data` under `public/dst/data`, preserving relative paths and original filenames. Runtime URLs must use the same paths below `${import.meta.env.BASE_URL}dst/data/`.
