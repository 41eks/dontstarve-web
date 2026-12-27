# lua-extractor 两遍结构设计

状态：设计稿，待确认后实施。本文只描述 scaffold 生成（`--scaffold`、`--state-hints`、`--state-drafts`、`--state-analysis`）的重构；profile 录制、回放、`--sound-emitter` 不在范围内。

## 1. 目标

把 scaffold 生成改成两遍：

1. **第一遍：分类和收集事实。** 对每个文件只走一遍 AST。每个节点先归入一个类别（声明、赋值、条件、调用、返回、循环……），再把它读写的成员链统一解析成"路径"（`inst.sg.statemem.x`、`inst.components.health:SetMaxHealth`、`TUNING.PIG_HEALTH`），交给一张关键词匹配表识别 `inst`、`sg`、`TUNING` 等。各项分析作为订阅者，接收分类后的事件并记录事实，不再自己遍历 AST。
2. **结算。** 不遍历树，只对第一遍记下的事实求解：类型（并查集）、字段类型、返回类型，以及跨文件签名。
3. **第二遍：生成。** 逐个函数体输出 TS。每条语句按"类别 + 路径模式"在规则表里查找处理规则，规则只读取事实，不再去 AST 里重新识别写法。

要达到的效果：

- 每种 Lua 写法只在一个地方识别。`inst.sg:GoToState(...)` 不再由 `entity-calls`、`scaffold-js-api`、`state-analysis` 各认一次。
- 一条语句由哪条规则处理，可以直接从规则表读出来，而不是取决于 `knownStatement` 里 `??` 的排列顺序和 `CALL_DRAFTS` 的尝试顺序。
- 遍历次数和节点数成线性关系。
- 迁移过程中，现有输出逐字节不变，除非某一步明确声明要改变输出。

## 2. 现状

### 2.1 遍历次数（实测）

在 `walkLua` 里临时加计数（已还原），统计一次 `--scaffold` 调用中 `walkLua` 访问节点的总次数。这个数还没有包括 `state-analysis` 的 `block` 递归、`type-solver` 的 `visit` 递归和 `scaffoldFunctionBody` 的语句递归，所以是下限。

| 文件 | AST 节点数 | 默认：walkLua 访问次数（倍数） | `--state-drafts`：访问次数（倍数） | 耗时 |
| --- | --- | --- | --- | --- |
| components/burnable.lua | 2816 | 194,721（69×） | 234,305（83×） | 1.1 / 1.4 s |
| components/combat.lua | 6711 | 477,502（71×） | 673,624（100×） | 1.3 / 1.8 s |
| prefabs/pigman.lua | 4363 | 204,541（47×） | 223,871（51×） | 1.5 / 1.8 s |
| prefabs/evergreens.lua | 4488 | 162,754（36×） | 197,063（44×） | 1.3 / 1.6 s |
| brains/monkeybrain.lua | 1832 | 29,818（16×） | 35,869（20×） | 1.0 / 1.2 s |
| stategraphs/SGpig.lua | 1501 | 53,946（36×） | 56,684（38×） | 1.0 / 1.1 s |

耗时里有一部分是固定开销：`lua-signatures` 执行常量脚本、`type-solver` 的 `methodOwners` 用正则扫描全部 Lua 文件、`ts-components` 读取 TS 组件源码。见 2.4。

### 2.2 遍历和识别分散在各模块

- `lua-source.mjs:7` 的 `walkLua` 只是先序 DFS，对节点不做任何分类。连同 `lua-source.mjs` 自身，有 23 个模块各自调用它，并在回调里自己写 `node.type === …` 判断。
- 解析有两个入口：`lua-source.mjs` 的 `parseLuaSource`（prefab scaffold 使用）和 `lua-eval.mjs` 的 `parseLua(source, { scope })`（component scaffold 和其他模块使用）。
- `type-solver.mjs` 的 `solveTypes` 自己遍历一遍，用并查集推断变量类型。
- `state-analysis.mjs` 的 `analyzeState` 内部把同一个 `block` 递归跑了三遍（926–943 行：收集、定型、出 site），之后 `hints()` 再对每个要出提示的语句子树各调用一次 `walkLua`。
- `prefab-callbacks`、`function-fields`、`list-fields`、`module-constants`、`spawn-prefab`、`entity-flow`、`create-entity` 等模块，每个都对整份文件或单个函数体再遍历一遍。

### 2.3 一条语句的输出由三条链各自决定

`stickhead-scaffold.mjs` 的 `scaffoldFunctionBody` 对每条语句：

1. `renderStatement`（约 1362 行）按结构分支：先看 `moved`，再看 `spawns.placedBy`，然后是 `IfStatement`、`ReturnStatement`、循环、局部函数，剩下的走 `knownStatement`。
2. `knownStatement`（约 1014 行）用 `??` 串起十几个识别函数，按顺序逐个尝试：`speedAssignment`、`motorCall`、`graphStatement`、`persistsAssignment`、`pushCall`、`parentAssignment`、`entityCall`、`listenCall`、`componentCall`、`stackRemoval`、`listInsert`、`listRemove`、`componentLifecycle`、`publicCall`、`spawns.place`……，第一个识别成功的生成代码。
3. 没有生成代码的语句交给 JS 草稿：`scaffold-js-syntax.mjs` 负责语法层；调用经 `scaffold-js-api.mjs` 的 `CALL_DRAFTS` 处理，约 12 个匹配器按顺序尝试（`draftTableInsert`、`draftGetParent`、`draftSpriteCall`、`draftEntityCall`、`draftStateGraphCall`、`draftSpawnAt`、`draftMathCall`……）。
4. `--state-drafts` 模式下，`state-draft.mjs` 的 `createStateDrafter` 替换第 3 步的一部分。

同一种调用可能被第 2 步和第 3 步各识别一次，比如 `entityCall` 和 `draftEntityCall`，两边的规则需要人工保持一致。

### 2.4 关键词怎么匹配

| 关键词 | 现在的判断方式 | 位置 |
| --- | --- | --- |
| `inst`（实体） | 主要靠 `solveTypes` 按用法推断 ENTITY；另有几处直接比较名字 `'inst'` | `type-solver.mjs:163`；`state-scaffold.mjs:88/120`、`scaffold-js-api.mjs:697`、`state-analysis.mjs:432` |
| `sg` | 比较成员名 `.sg` | `entity-calls.mjs:121/174`、`scaffold-js-api.mjs:873`、`state-analysis.mjs:77/407`、`graph-calls.mjs` |
| `TUNING` | 执行 `constants.lua` 取值；按全局字段链识别；按名字判断是否是长度 | `lua-signatures.mjs`、`constant-values.mjs`、`unit-hints.mjs` |
| `self`、`components`、`TheWorld` | 十几个模块各自按 AST 形状判断 | 见 `grep "'self'"` 等 |
| 源码正则 | 只有一处 | `field-ports.mjs:9` 的 `SELF` |

### 2.5 返回类型靠反复整体生成

（已解决）原来 `return-types.mjs` 的 `settleReturns` 最多把所有函数和类完整生成 8 轮，直到返回类型不再变化。现在返回类型由类型表（`lua-types/file-types.mjs`）在生成前给出，每个函数只生成一次；生成阶段只把实体换成代码中实例的 TS 类型名。

## 3. 为什么是两遍，不是严格一遍

严格的一遍流式，在看到一个节点时必须马上决定输出什么。但以下信息只有看过后面的代码才知道：

- **参数类型。** `local function OnAttacked(inst, data)` 里，`inst` 是不是实体，要看到函数体后面的 `inst.components.combat` 才能确定。`solveTypes` 还会沿 `(target or inst)`、`a - b` 等用法双向收窄类型。
- **字段类型。** `self.target` 的类型由后面的方法赋值决定，`state-analysis` 的 `fieldTypes` 要汇总全文件的赋值和使用。
- **监听器的事件类型。** 函数定义在前，`inst:ListenForEvent("attacked", OnAttacked)` 在后；参数 `data` 的类型由这条注册语句决定（`type-solver.mjs` 的 `listenerOf` / `payloadOf`）。
- **被调函数的返回类型。** 方法 A 调用后面定义的方法 B 时，需要 B 的返回类型。

所以采用"第一遍收集全部事实、结算、第二遍只负责输出"的结构。第一遍本身是流式的：每个节点只访问一次，访问时先分类，再分发给订阅者。

## 4. 总体结构

```
source ──parse──▶ AST + scope（唯一解析入口）
                    │
        Pass 1  ────┼── walk 一次：classify(node) → Event
                    │      └─ resolvePath(member chain) → Path
                    │      └─ match(Path) → Role（inst / sg / component / TUNING / world state …）
                    │      └─ 分发给订阅者 → Facts（只写不读）
                    ▼
        Settle  ── 类型并查集求解、字段类型、返回类型、跨文件签名（不遍历树）
                    ▼
        Pass 2  ── 逐函数生成：对每条语句 lookup(Event.category, Path pattern) → Rule
                    │      └─ Rule 只读 Facts，产出 code / hole / draft / notes
                    ▼
                 TS 文本 ──prettier──▶ 输出
```

## 5. 解析（Pass 0）

- 只保留一个解析入口，统一用 `lua-eval.mjs` 的 `parseLua(source, { scope: true })`，`parseLuaSource` 删掉。所有节点都带 `range`、`loc` 和作用域信息。
- 在解析阶段给每个节点编号，`Facts` 用编号或 `WeakMap` 索引，替代现在各模块自己维护的 `WeakMap`（如 `state-analysis` 里的 `index` / `facts`）。

## 6. Pass 1：分类、路径和匹配

### 6.1 节点类别（Event）

walker 在进入每个节点时先确定它的类别，分发后再进入子节点。函数体会形成嵌套的 enter/exit 事件，订阅者据此维护作用域栈。

| 类别 | 来源 AST | 携带的信息 |
| --- | --- | --- |
| `Declare.Local` | `LocalStatement` | 变量 binding、初值表达式 |
| `Declare.Function` | `FunctionDeclaration`（local、全局、`t.M`、`t:M`），以及赋值、表字段、参数里的函数表达式 | 名字（`luaFunctionNames` 的规则）、所属类或表、参数 binding、是否方法、守卫条件 |
| `Declare.Class` | `Class(...)` 调用 | 基类、构造函数、属性 setter 表 |
| `Assign` | `AssignmentStatement` | 目标 Path（或局部 binding）、值表达式 |
| `Condition` | `if` / `elseif` / `while` / `repeat` 的测试，以及条件里的 `and` / `or` | 所在分支、真假侧 |
| `Call` | `CallStatement`，以及表达式里的 `CallExpression` / `StringCallExpression` / `TableCallExpression` | callee Path、接收者、参数、位置（语句 / 表达式 / 条件） |
| `Read` | 其余表达式位置上的 `MemberExpression` / `IndexExpression` / `Identifier` | Path |
| `Return` | `ReturnStatement` | 返回表达式、所在函数 |
| `Loop` | `for` / `while` / `repeat` 主体 | 循环变量 binding、迭代表达式（`ipairs(x)` 等） |
| `Table` | `TableConstructorExpression` | 字段 |
| `Require` | `require "x"` / `require("x")` | 模块路径 |

一个节点只对应一个主类别，比如 `CallStatement` 是 `Call`，不会再额外产生一个 `Read`。callee 的成员链在 `Call` 事件里解析成 Path，不再作为单独的 `Read` 下发。

### 6.2 路径（Path）

成员链统一规范成 Path：

```
Path = { root: Binding | Global | Self, segments: [{ name, indexer: '.' | ':' | '[]' }], node }
```

- `inst.components.health:SetMaxHealth(100)` → root=binding(inst)，segments=`components` `.health` `:SetMaxHealth`
- `TUNING.PIG_HEALTH` → root=Global(TUNING)，segments=`.PIG_HEALTH`
- `self.inst.sg.statemem.target` → root=Self(ClassX)，segments=`.inst` `.sg` `.statemem` `.target`
- `inst.components[name]`：动态索引的 segment 记为 `[]` 加表达式，匹配时按通配处理

root 一律是作用域中的 binding（`variableOf`），而不是名字文本。两个同名的 `inst` 是不同的 root。

### 6.3 关键词匹配表（Role）

所有"这是什么"的识别集中写在一张声明式表里，替代第 2.4 节分散在各处的判断。每一项是 `{ pattern, role, 需要的 root 类型 }`，例如：

| pattern | role | root 要求 |
| --- | --- | --- |
| `<E>.sg` | `graph` | E 是实体 |
| `<E>.sg.statemem.<f>` | `graph-memory` | 同上 |
| `<E>.sg:<M>` | `graph-method`（M 查 `SG_METHODS`） | 同上 |
| `<E>.components.<c>` | `component`（c 查 `ts-components`） | E 是实体 |
| `<E>.components.<c>:<M>` | `component-method` | 同上 |
| `<E>.components.<c>.<f>` | `component-field` | 同上 |
| `<E>.AnimState:<M>` / `.SoundEmitter` / `.Transform` / `.Physics` / `.MiniMapEntity` … | `engine-part-method` | 同上 |
| `<E>:<M>` | `entity-method`（M 查 `ENTITY_METHODS`） | 同上 |
| `TUNING.<k>…` / `FOODTYPE.<k>` / `ACTIONS.<k>` / `EQUIPSLOTS.<k>` … | `constant`（值来自 `lua-signatures`，长度类别来自 `unit-hints` 的 TUNING 名单） | 全局 |
| `TheWorld.state.<k>` | `world-state` | 全局 |
| `TheWorld.components.<c>` | `world-component` | 全局 |
| `self.<f>` | `own-field` | Self |
| `self.inst` | `owner-entity` | Self（组件类） |
| `math.<f>` / `table.insert` / `table.remove` / `Vector3(...)` | `lua-library` | 全局 |
| `SpawnPrefab(...)` / `CreateEntity()` / `require(...)` | `entity-factory` / `require` | 全局 |
| `Brain._ctor(self, …)` / `<Base>._ctor` | `base-ctor` | 全局 |

匹配分两步：

1. **Pass 1 只做结构匹配**，不管 root 的类型。比如记下"root=binding#12 的 `.sg:GoToState`"候选 role 为 `graph-method`，并把这次用法作为类型证据交给类型求解（"binding#12 有 `.sg` 成员 → 倾向实体"）。
2. **结算之后确认 role**：只有 root 被求解为实体时，role 才成立。这样"按名字 `inst` 判断"和"按推断类型判断"统一为同一套机制，名字不再参与判断。

### 6.4 订阅者

订阅者只接收 Event，写入 `Facts`，不遍历 AST，也不读其他订阅者的结果（读取放到结算阶段）。现有模块按下表迁移：

| 现有模块 | 迁移后 | 订阅的事件 | 产出的事实 |
| --- | --- | --- | --- |
| `type-solver`（`solveTypes`） | Pass 1 订阅者 + 结算求解 | `Declare`、`Assign`、`Call`、`Read`、`Loop`、`Condition` | 每个 binding / 字段 / 表达式的类型证据、方法调用表、`#` 计数和字符串用法 |
| `state-analysis`（三遍 scan） | 订阅者 + 结算 | `Assign`、`Read`、`Call`、`Declare.Function`、`Declare.Class` | site（读写、owner、kind）、字段的赋值和使用证据、setter、句柄 |
| `return-types`（`calledFunctions`、`returnedValue`） | 订阅者 + 结算 | `Call`、`Return`、`Declare.Function` | 调用图、每个 return 的值表达式 |
| `prefab-callbacks`、`component-callbacks` | 订阅者 | `Call`（`ListenForEvent`、`SetOn*`、`DoTaskInTime` 等注册） | 回调 → 实体参数、事件名 |
| `function-fields`、`list-fields` | 订阅者 | `Assign`、`Read`（`#x`）、`Call`（`table.insert`） | 实体函数字段、列表字段 |
| `module-constants`、`constant-values` | 订阅者 | `Declare.Local`（顶层）、`Read`（role=constant） | 模块常量、读到的常量 |
| `spawn-prefab`（`positionLocals`、`fieldWrites`） | 订阅者 | `Call`（`SpawnPrefab`、`Transform:SetPosition`）、`Assign` | 生成实体和之后的定位语句的对应关系 |
| `entity-flow`、`create-entity` | 订阅者 | `Call`（`Prefab(...)`、`CreateEntity`、`common(...)`）、`Declare.Local` | 变量可能持有的 prefab 集合 |
| `unit-hints` | 订阅者 | `Call`、`Assign`、`Condition`（距离平方比较） | 每条语句的 DST 长度 |
| `lua-api-types`（`apiHints`） | 订阅者 | `Call`（role=entity-method 中的注册类方法） | 每条语句的 API map 注释 |
| `event-types`、`event-ports`、`field-ports` | 结算阶段的查询 | — | 读取事实和 profile |
| `luaFunctionNames`、`localFunctionNodes`、`unexecutedRegions` | 并入 walker 本身 | — | 函数名、嵌套关系 |

`prefab-construction.mjs`（按 Lua 抽象执行 `Prefab(...)` 构造）是解释器，不是遍历分析，保持不变，作为跨文件输入在结算阶段读取。

## 7. 结算

结算阶段不遍历 AST，按依赖顺序执行：

1. **跨文件输入**（按 `luaRoot` 缓存，同一进程内只读一次）：`luaSignatures`、`loadLuaConstants`、`methodOwners`（全量正则扫描，后续可以改成索引文件）、`ts-components`、`common-states`、`component-callbacks`、`prefab-construction`。
2. **类型求解**：对 Pass 1 收集的证据做并查集合并和掩码收窄。这一步就是现在 `solveTypes` 的后半段，逻辑不变，只是输入从"边走边合并"变成"先记录、再合并"。
3. **确认 role**：按第 6.3 节第 2 步，用 root 类型确认每个 Path 的 role。
4. **字段类型**：现在 `state-analysis` 第 2、3 遍 scan 之间那段计算。
5. **返回类型**：根据每个 `Return` 的值表达式，用已求解的类型和已确认的 role（例如 `component-method` 的 TS 返回类型）直接计算；被调函数的返回类型沿调用图做不动点迭代，迭代只针对事实，不重新生成文本。这一步用来替代 `settleReturns` 的 8 轮整体生成。
6. **state site 的最终 kind 和 hint 文本**：由第 2、4 步的结果算出。

## 8. Pass 2：生成

### 8.1 规则表

把 `knownStatement`、`CALL_DRAFTS` 和 `createStateDrafter` 合并成一张规则表：

```js
Rule = {
  category: 'Call' | 'Assign' | 'Declare.Local' | 'Return' | …,
  role: 'component-method' | 'graph-method' | 'entity-method' | 'constant' | …,   // 可省略
  when?(event, facts): boolean,                                                   // 更细的条件
  emit(event, facts, ctx): { code?, draft?, hole?, notes?, imports? },
}
```

- 查找方式是先按 `category` 和 `role` 取出候选规则，再按 `when` 过滤，不再依赖全局尝试顺序。同一 `(category, role)` 下有多条规则时，表里的顺序就是优先级，并在规则旁写明为什么排在前面。
- 现在一个写法常有"生成代码"和"JS 草稿"两份实现（如 `entityCall` 和 `draftEntityCall`），合并为一条规则：能确定的部分输出 `code`，不能确定的部分输出 `hole` 加 `draft`。
- 语法层（`scaffold-js-syntax.mjs`）保持独立：它只翻译运算符、字面量、`and` / `or`、循环等，遇到 Path 时查规则表。现有的 `DST_API` 接口变成"按 role 查规则"。

### 8.2 语句输出

`renderStatement` 只保留结构部分：`if` / 循环 / 局部函数的嵌套、`// Lua <行>` 注释、`moved`。每条叶子语句交给规则表处理。输出内容和现在相同：代码、`TODO<T>(line)` hole、`// JS draft:`、`// State:`、`// Units:`、`// API map:`。

### 8.3 生成次数

返回类型已在结算阶段算好，每个函数体只生成一次。`settleReturns` 和 `render` 回调删除。

## 9. 迁移计划

每一步都要满足：现有 286 个测试通过，并且回归语料的输出与上一步逐字节相同。如果某一步明确要改变输出，在该步骤说明里列出差异的范围和原因，并单独提交。

### 9.0 回归语料（第一步先做）

新增 `tools/lua-extractor/regress.mjs`：

- 对 `prefabs/`、`components/`、`stategraphs/`、`brains/` 下所有能整文件生成的文件，加上一份选择器清单（每类 SG state、SG 函数、behaviour 方法、组件方法、pighead 函数、`--prefab <id> --scaffold`），分别用默认、`--state-hints`、`--state-drafts` 三种模式生成。
- `--write <dir>` 记录基线，`--check <dir>` 比对并列出不同的文件。基线放在 scratch 目录，不提交进仓库，避免数千个大文件进 git。每一步先用迁移前的 `main` 生成基线。
- 同时运行 brain 和 component 全量 tsc 检查（brain 的做法见 README "A whole brain"）。

### 9.1 步骤

1. **统一解析入口**，引入节点编号。验证：输出不变。
2. **walker 和 Event 分类**：新增 `walk.mjs`（`classify`、`resolvePath`、事件分发）。先挂一个"影子订阅者"，把收到的 Path 和现有模块识别的结果对照，只检查不改输出，用来校准分类。
3. **匹配表**：新增 `roles.mjs`，按第 6.3 节建表。影子对照现有的 `inst` / `sg` / `TUNING` 判断，列出不一致的地方，逐条决定按哪边处理。按名字判断 `inst` 的几处如果因此改变输出，在这一步单独提交。
4. **类型求解迁移为订阅者 + 结算**：`solveTypes` 拆成证据收集和求解两部分。
5. **state-analysis 迁移**：三遍 scan 合并为一次订阅加结算。
6. **其余订阅者迁移**：按第 6.4 节的表一个模块一个提交，每个提交删掉该模块自己的 `walkLua` 调用。
7. **返回类型移到结算阶段**，删除 `settleReturns`。这一步最可能改变输出（不动点的结果可能和"按生成结果迭代"不同），差异单独列出。
8. **规则表**：把 `knownStatement`、`CALL_DRAFTS`、`createStateDrafter` 逐个规则迁入，每迁一组跑一次回归。
9. **清理**：删除不再使用的 `walkLua` 调用、重复的识别函数和 `parseLuaSource`；更新 README。

### 9.2 完成标准

- 所有 scaffold 路径中，`walkLua` 和等价递归的节点访问次数 ≤ 节点数 × 3（Pass 1 一次、Pass 2 一次、余量）。
- 每种 Path 写法只在 `roles.mjs` 识别一次，`grep "'sg'"`、`grep "'inst'"` 只出现在匹配表里。
- 回归语料除第 9.1 节声明的差异外逐字节相同，tsc 全量检查通过。

## 10. 风险

- **迁移期间两套机制并存。** 第 2–8 步中，新订阅者和旧模块同时存在，代码会暂时变多。缓解办法是每步只迁一个模块，并在同一提交里删除旧遍历。
- **返回类型可能不收敛或收敛到不同结果。** 现在的迭代依赖生成文本，改成依赖事实后可能出现差异。第 7 步单独处理，差异逐个检查是不是原来的行为更合理。
- **`state-analysis` 最复杂**（1027 行，内部有收集、定型、输出三个阶段，还读其他文件），是迁移中风险最高的一步。
- **影子对照可能暴露现有的不一致**，比如按名字和按类型判断 `inst` 结果不同。需要逐条决定，这会改变输出，必须单独提交。
- **耗时下限。** 每次运行约 1 秒里，有相当部分是跨文件输入的固定开销（执行常量脚本、全量正则扫描）。两遍结构减少的是遍历次数，单个文件的耗时未必下降明显；如果要求批量生成快，需要另外做跨进程缓存。

## 11. 待确认的问题

1. 回归语料基线放在 scratch 目录、不提交，是否可以？还是希望把一个精选子集作为 golden 文件提交进仓库？
2. 第 6.3 节去掉按名字判断 `inst` 以后，如果某些 scaffold 的输出变了（比如以前按名字识别为实体、现在推断不出来），是接受新结果，还是在匹配表里保留"名字为 `inst` 时作为弱证据"？
3. `methodOwners` 的全量正则扫描是否在这次一起改成预生成的索引文件，还是留到以后？
4. 迁移是否按第 9.1 节的顺序分多次合并到 `main`？每步合并的好处是可以及早发现问题，代价是中间状态会同时存在两套机制。
