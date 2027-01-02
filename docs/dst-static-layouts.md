# DST 静态布局导入（default_pigking）

DST 的世界生成会把 `map/static_layouts/*.lua` 里的 Tiled 地图摆进世界：`BG_TILES` 图层写地皮，`FG_OBJECTS` 图层放置实体。本项目在存档里完成这一步：从 DST 导入的存档地图已带有 worldgen 写好的地皮；手写的初始存档由脚本把源布局的地皮写进 `world.map.tiles`。运行时不摆放布局，猪王预制体本身（`pigking.lua`）也不创建任何地皮。目前只处理 `default_pigking`。

源码根目录：`/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts/`。

## 涉及的源文件

| 源文件 | 作用 |
| --- | --- |
| `map/static_layouts/default_pigking.lua` | Tiled 导出的布局：32 × 32 的 `BG_TILES`（`tilewidth = 16`）和 `FG_OBJECTS`（`insanityrock`、`sanityrock`、`pigking`） |
| `map/static_layout.lua` | `ConvertStaticLayoutToLayout`：`GROUND_TYPES` 顺序、地皮取样和对象坐标换算 |
| `map/layouts.lua`（`DefaultPigking`） | 布局的放置参数：`layout_position = CENTER`，未设置 `disable_transform` |
| `map/object_layout.lua`（`ReserveAndPlaceLayout`） | 地皮写入：`SetTile(position[1] + column, position[2] + row, ground_types[value])`，以及随机旋转／翻转 |
| `prefabs/nightmarerock.lua`、`stategraphs/SGnightmarerock.lua` | 布局放置的 `sanityrock` / `insanityrock` |

## 导入命令

需要 `luajit`（用来执行 Lua 布局文件）和 Python 3。

```bash
python3 packages/prefab/scripts/import-static-layouts.py            # 把布局地皮写进默认的初始存档
python3 packages/prefab/scripts/import-static-layouts.py --check    # 校验存档已含布局地皮与岩石，不写文件
python3 packages/prefab/scripts/import-static-layouts.py public/saves/initial-world.json   # 只处理指定存档
python3 packages/prefab/scripts/import-static-layouts.py --source /path/to/DST/data
```

等价的包脚本：`pnpm --filter @dontstarve-web/prefab static-layouts:import` / `static-layouts:check`。`--source` 默认是上面的 `.../DST/data`。布局及其锚点 prefab 在脚本的 `LAYOUTS` 常量里（`{'default_pigking': 'pigking'}`）；默认处理的存档在 `DEFAULT_SAVES`，保留每个文件原有的缩进。

## 转换规则（与 `static_layout.lua` 一致）

1. **取样**：`tilefactor = ceil(64 / tilewidth)`。`default_pigking` 的 `tilewidth = 16`，所以 `tilefactor = 4`，`BG_TILES` 的 32 × 32 个格子只取每隔 4 格的一个，得到 8 × 8 的 `ground[row][column]`；`0` 表示不写地皮。取样从第 `width * (tilefactor - 1)` 个数据开始，每行取 `1, 1 + tilefactor, …` 列，下一行再跳过 `width * (tilefactor - 1)` 个数据。
2. **地皮名**：取样值是 `GROUND_TYPES` 的 1 起始下标（顺序见 `static_layout.lua`，如 `6 → GRASS`、`9 → WOODFLOOR`），脚本从源文件读取该表并输出 `WORLD_TILES` 名称，不在脚本里写死。
3. **对象坐标**（地皮单位，相对布局中心）：
   `x = (obj.x + obj.width / 2) / 64 − (layout.width / tilefactor) / 2`，`y` 同理使用 `obj.y`、`obj.height`、`layout.height`。
4. **输出**：每个布局得到 `ground[row][column]`（`WORLD_TILES` 名称或空）和按 prefab、x、y 排序的 `objects`（地皮单位）。`PrefabSwaps`（活动期间的 prefab 替换）不处理。

当前 `default_pigking` 的结果：8 × 8 的八边形，40 块 `GRASS` 加中央 12 块 `WOODFLOOR`；4 块 `insanityrock` 位于约 ±2.1 格的十字方向，4 块 `sanityrock` 位于约 ±1.1 格的对角方向，`pigking` 在中心（`0, 0`）。

## 写入存档

脚本按 `object_layout.lua` `ReserveAndPlaceLayout`（`layout_position = CENTER`）在存档中每个锚点（猪王）处摆放布局，单位为场景单位（一个地皮 `TILE_SIZE = 12`，对应原版 4 单位）：

- 以锚点最近的**地皮角点**为布局中心，`ground[row][column]` 的格子中心为 `corner + (index − size / 2 + 0.5) × TILE_SIZE`（`column → x`，`row → z`），按格写入 `world.map.tiles` 的 `{ col, row, tileId }`。存档已有记录的格子保留原地皮（例如初始存档猪王旁的 `FARMING_SOIL`）。
- 对象位置为 `corner + (x, y) × TILE_SIZE`（`y → z`）；锚点本身不处理。其他对象必须已是存档实体：`initial-world.json` 等的 `entities.sanityrock` / `entities.insanityrock` 就在这些位置（猪王在 `(0, 0, 25)`，角点为 `(0, 24)`），缺少时脚本报错。
- 写入后再运行一次结果不变，`--check` 据此校验。

## 与原版 worldgen 的差异

- 原版 `ReserveAndPlaceLayout` 会随机 `switch_xy` / `flip_x` / `flip_y`；这里使用作者原朝向。8 × 8 地皮在这些变换下对称，只有岩石的位置会受影响。
- 原版布局中心恰好是地皮角点，猪王也在角点上；初始存档的猪王在 `z = 25`，因此猪王不动，地皮和岩石对齐最近的角点 `z = 24`。
- 原版的 `start_mask` / `fill_mask` / `ReserveSpace`（避开不可通行或已占用区域）没有对应实现：布局直接覆盖存档地图。

## 从完整存档导入地表与洞穴地图

`scripts/saveconvert/import-dst-region.py` 读取完整快照中的最终 `map.tiles`，不重新运行静态布局；实体从 `savedata.ents` 的白名单分组读取。只接受可读的开发版 Lua 世界快照，使用字面量解析器读取 table，不执行存档 Lua；压缩的正式版快照暂不支持。

入口脚本只负责读取快照、组装存档外壳和写入／校验输出，转换按职责拆分到同目录模块（经 `runpy` 加载）：`dst-region-tile.py` 负责地皮栅格、底层地皮、坐标投影和出生点；`dst-region-components.py` 按源组件组织转换规则：每个 Lua 组件（`pickable`、`witherable`、`growable`、`workable`、`timer`、`health`、`childspawner`、`knownlocations`、`container` 等）及 prefab OnSave 字段类型各有一条规则，按传入的 tuning 上限校验存档值，再写入对应的项目组件或校验后丢弃，规则本身不判断 prefab 名；`dst-region-entities.py` 的 `ENTITIES` 为每个导入的 prefab 声明它保存的键与对应规则（组件顺序、默认值、皮肤、高度、跨字段的 OnLoad 校验和另存的 prefab 名），未声明的键导致导入失败；`dst-region-prefab.py` 按声明执行转换，完成实体 ID、坐标、跳过记录与子实体链接；`dst-region-ground-art.py` 处理静态散落物品，外观变体由存档中的组件或字段（`anim`、`unwrappable` 等）选取；`dst-region-item.py` 将物品的 `GetSaveRecord` 转为项目的持有记录 `{ id, prefab, skinname?, components }`（组件数据保持 Lua 记录，只保留物品规格具有的组件），由玩家背包和箱子内容物共用；没有地面美术、在地上不绘制的物品（`export-save-catalog.mjs` 输出的 `noArtItems`，由 `src/scenePrefabs/items.ts` 的 `noArtItemPrefabIds` 列出，当前 738 种）不导入，在报告的 `skipped` 中记为 `no ground art`；`dst-region-player.py` 负责玩家重置、位置与背包迁移。

```bash
# 同时转换 forest 与 cave，输出两个独立的分片 JSON 和来源报告
uv run scripts/saveconvert/import-dst-region.py \
  --cluster public/saves/Cluster_58 \
  --output public/saves/Cluster_1 --origin-cell 281 392

# 校验两份存档及来源报告，不写文件
uv run scripts/saveconvert/import-dst-region.py \
  --cluster public/saves/Cluster_58 \
  --output public/saves/Cluster_1 --origin-cell 281 392 --check

# 仍支持只转换一张地图，自动按源 map.prefab 判断 forest / cave
uv run scripts/saveconvert/import-dst-region.py \
  --shard public/saves/Cluster_58/Master \
  --output /tmp/Master.json
```

参数：`--cluster` 指向同时包含 `Master` 和 `Caves` 的原版 Cluster 目录，`--output` 为目标目录，分别输出 `Master.json` / `Caves.json` 及对应 `.import.json`。`--shard` 与 `--cluster` 互斥，可指向原版 Master 或 Caves 目录，此时 `--output` 为 JSON 文件路径。每个分片独立从 `save/shardindex` 找到活动 Session，再选择最新的十位编号世界快照，也可用 `--snapshot 0000000022` 固定编号（整簇导入时两份源快照都使用该编号）。所有分片转换成功后才写入目标文件，第二份源存档损坏时不会先覆盖第一份。整簇导入时同一 Session 若同时出现在 `Master` 和 `Caves` 两个物理目录下，只导入含最新快照的那份副本，另一份视为主机迁移 Session 前的残留并跳过（`Cluster_65` 的 `Caves` 目录只留有洞穴建档当天的 `0000000002`、`0000000003`，实际进度在 `Master` 目录的 `0000000140` 起）。`--template` 默认使用项目 `initial-world.json`，只沿用格式、版本及时间戳等外壳信息；角色恢复为满状态的空背包威尔逊，不复制模板世界实体或原版玩家。`--origin-cell COL ROW` 固定源地图的新原点，省略时按全图陆地包围盒中心计算；沿用 `(281, 392)` 可保持此前局部导入的地皮和实体位置。整簇导入时 `--origin-cell` 只作用于洞穴；地表使用独立原点，可用 `--forest-origin-cell COL ROW` 固定。玩家在各自地图陆地重心附近、周围 3 × 3 格均为陆地的位置出生；海洋和 `FAKE_GROUND` 不参与陆地边界、重心和出生点计算，`OCEAN_ICE` 按 Lua 属于陆地。

导入器不再接受 `--regions`，也不通过拓扑节点筛选地皮或实体。遍历完整地皮栅格，保留无节点（`nodeidtilemap = 0`）的有效地皮；完整源栅格和外围虚空均包含在项目地图范围内。地表海洋格允许保留已移除拓扑节点的编号，来源报告记录为 `unassignedNodeIds`，这些实体的 `sourceNode` 为 `null`；其他未知节点仍报错。两张栅格都校验 `VRSN` 版本及 `9 + width × height × 2` 字节长度，按小端 uint16 解码。地皮 ID 经快照的 `world_tile_map` 还原名称，再映射到当前项目 ID；缺失资源直接报错。海洋各类型使用原 ID 和 `tiledefs.lua` 调色板，统一由现有海洋渲染通道绘制；海冰使用原版 `ocean_ice` 图集和噪声，保持可站立。`undertile` 的原版压缩字面量会安全解码，保留码头、农田和海冰的底层地皮。`VAULT` 按 `tiledefs.lua` 补入地皮目录及原版资源：不可挖掘，使用 `blocky` atlas、`Ground_noise_vault.tex` 和 `Ground_noise_vault_clean_mini.tex`，不新增地皮物品。

拓扑写入 `world.map.topology`：`nodes` 保留每个节点的中心（`node.x`、`node.y` 按实体位置投影为 X、Z）、`NODE_TYPE` 和 `tags`（世界生成原样保留的少数数字标签也照存）；`nodeIdGrid` 把 `nodeidtilemap` 按项目格坐标（与地皮相同沿 z 镜像）逐行编码为 `[nodeId, count]` 行程，`col`／`row` 为左上格，节点编号从 1 起、0 表示无节点。运行时 `packages/prefab/src/topology.ts` 的 `WorldTopology` 提供 `Map:GetNodeIdAtPoint`，`FindVisualNodeAtPoint` 按 `map.lua` 先判 `IsVisualGroundAtPoint`，再在 0.95／1.25／1.5 个 DST 单位的 3 × 3 采样中取渲染层最高的同类地皮（`_render_layer` 为 `groundTiles.json` 的 `renderOrder + 1`，无地面层的地皮为 0）。玩家的 `areaaware`（`packages/componets/src/areaaware.ts`，`SetUpdateDist(.45)`）移动超过更新距离后重查节点，节点变化时推送 `changearea`；`player_common` 的 `OnChangeArea` 据节点是否带 `lunacyarea` 调用 `sanity:EnableLunacy(..., "lunacyarea")`，所以进入月岛等带 `lunacyarea` 标签的节点时切换为启蒙值，离开后恢复。`Cluster_1` 地表 293 个、洞穴 383 个节点的中心均落回自身节点；地表有 26 个、洞穴有 7 个 `lunacyarea` 节点。

`ROPE_BRIDGE`（洞穴绳桥）按 `tiledefs.lua` 补入地皮目录：陆地、不可挖掘、`isinvisibletile`（`groundTiles.json` 的 `invisible: true`），可通行但不绘制地皮顶面和裙边；`TileGroups.LandTilesWithDefaultFalloff` 不含它，所以两岸陆地朝桥的一侧照常画悬崖，桥格自身不画，`INVISIBLE` 的 `invisible_falloff` 未实现。`Map:IsValidTileForRopeBridgeAtPoint` 只接受虚空，导入器要求桥下的 `undertile` 为空或 `IMPASSABLE`，因此不写 `underTileId`。洞穴世界组件 `ropebridgemanager` 的 `duration` 网格（`ZipAndEncodeSaveData`）按格解码，`{ health, direction, icon_offset }` 写入对应地皮记录的 `ropeBridge: { health, direction: { x, z }, iconOffset? }`；`direction` 与实体位置一样沿 z 镜像（`z` 取反），`icon_offset` 原样保存。`marked_for_delete` 非空（桥正在断裂）、旧格式（只有生命值）、数据落在非 `ROPE_BRIDGE` 格上时报错。运行时洞穴的 `RopeBridgeManager`（`packages/componets/src/ropebridgemanager.ts`）按 `OnLoad` 在每个带数据的桥格中心生成不保存的 `rope_bridge_fx`，按 `SpawnBridgeAnim` 由方向定朝向（x 正 0、x 负 180、z 正 -90、否则 90），`SetIconOffset` 后 `SkipPre` 直接播放 `bridge_idle`；生命值低于 200 时的 `dock_damage`、建桥、断桥和地震未实现。`Cluster_65` 洞穴快照 `0000000140`–`0000000145` 各有 7 格绳桥，已导入 `Cluster_1`。

`RIFT_MOON`（月亮裂隙地面）按 `tiledefs.lua` 补入地皮目录：普通陆地，不可挖掘、`hard`（不可种植），使用 `meteor` atlas、`ground_noise_lunarrift.tex` 和 `Ground_noise_lunarrift_mini.tex`，属于 `LandTilesWithDefaultFalloff`，照常画悬崖。`rift_terraformer.lua` 只把非海洋地皮改成它，并用 `undertile` 记下被替换的地皮，所以导入器把它写成 `underTileId` 并要求存在（没有底层地皮的 `RIFT_MOON` 会被 `retrofitforestmap_anr.lua` 改成 `BEARD_RUG`，不支持）；读档拒绝海洋底层。裂隙扩张、关闭时恢复底层地皮、月亮疯狂（`LUNACY_TILES`）、环境声音和 `on_RIFT_MOON_tile` 事件未实现。`Cluster_65` 最新地表快照 `0000000333` 有 61 格，底层为53 格 `FOREST`、8 格 `ROCKY`。

一个原版 4 单位地皮对应项目 12 单位。稀疏 `world.map.tiles` 保存所有非 `IMPASSABLE` 格，`defaultTileId: 1` 表示其余位置为虚空；`FAKE_GROUND` 保留但不绘制、不通行，不生成桥或填补缺口。实体连续栅格坐标使用 `gx = x / 4 + width / 2 + 0.5`、`gz = z / 4 + height / 2 + 0.5`，与 `map/bunch_spawner.lua`、`map/waterlog_worldgen.lua` 的 `checkIfValidGround` 一致。项目位置为 `((gx - origin_col) × 12, y × 3, (gz - origin_row) × 12)`；当前 `(471, 471)` 地图和 `(281, 392)` 原点对应平移 `(-540, 0, -1872)`。不能省略半格偏移。

`ENTITIES` 中每项用组件规则声明其存档键的转换方式；此外，导入器读取 groundItems 目录中可显示的散落物品分组，排除鼹鼠、鸟、蝴蝶等活体。其他实体、桥梁、墙、生物及地下环境规则尚未迁移。白名单内的全部记录均导入，包括无节点、虚空、悬边和地图边缘位置，不再因区域归属丢弃。未知状态、无对应支持的皮肤或平台数据仍报错。

`lunarhailbuildup`（`MakeSnowCovered` 的月亮冰雹堆积，`lunarhailbuildup.lua` OnSave 的 `workleft`、`buildupcurrent`）除 `stagehand`、`livingtree`、`evergreen`、`evergreen_sparse` 外未移植：其他实体上的该字段由 `dst-region-prefab.py` 的 `UNPORTED_COMPONENTS` 只校验键名后丢弃，读档后堆积为 0。`Cluster_62` 地表快照 `0000000297`、`0000000298` 中约 3600 个树木、岩石、箱子等实体带有该字段。`chesspiece_malbatross` 的 `inventoryitemmoisture`（`moisture` 0～100、布尔 `wet`）同样未移植，校验后丢弃（`0000000298`–`0000000302`）；散落物品和遗迹家具仍按原规则保留潮湿状态。

当前白名单及状态转换：

- `pigking`：只接受空状态；交易与日夜／状态图状态由现有猪王 prefab 重建。
- `moonbase`：`workable.maxwork/workleft` 保留修复／损坏状态；按 Lua `pickable.caninteractwith` 恢复 `staff` 或旧版 `staffname/staffuse`，转为 `moonbase.staff`，保留支持的法杖皮肤和耐久；`timer` → `moonbase.timer`，保留充能各阶段的剩余时间和暂停状态。采摘状态由持有法杖重建。`Cluster_62` 的 6 份地表快照各有 1 座工作量为 6 的已修复月台，洞穴无源记录。
- `researchlab`、`researchlab2`、`researchlab3`、`researchlab4`：按 `scienceprototyper.lua` / `magicprototyper.lua` 的 OnSave 迁移可选 `burnt`，保留已支持的 `skinname`；workable 默认不保存工作量。当前地表快照有 1 台 `researchlab2` 和 1 台使用 `researchlab3_nature` 皮肤的 `researchlab3`，洞穴无这四类记录。
- `moon_tree`：迁移 `size`、`growable`、树桩／烧毁标记及 `timer.decay` → `moonTreeTimer`，保留剩余时间和暂停状态；当前快照新增 198 棵。`moonbutterfly_sapling`：`timer.grow` → `saplingTimer`，保留幼苗生长计时器，按原版不创建地图图标。
- `pinecone_sapling`：`planted_tree.lua` 的 `timer.grow` → `saplingTimer.timers.grow`，校验录制得到的 150～300 秒初始时长范围以及剩余时间和暂停状态。没有计时器记录时使用构造时生成的生长计时。最新地表快照 `0000000333` 有 1 条，全部导入，洞穴快照没有。
- `evergreen_sparse` 使用常青树的组件转换规则。原版 `build = "sparse"` 校验后由独立 prefab ID 表达，生长、腐朽、烧毁和积层数据继续按常青树字段保存。最新地表快照 `0000000333` 导入 402 棵，洞穴快照没有。
- `mandrake_active`：迁移 `health`（上限 20）；源 prefab 没有自己的 `OnSave`，`follower` 不跨存档保留领队。地表与洞穴的最新快照都没有该实体（源 0 条，导入 0 条）。
- `grassgekko`：迁移 `health`（上限 150）、`knownlocations.herd` 和 `timer.growTail` → `timer.timers.growTail`；脚本校验 960 秒初始时长、剩余时间和暂停状态，没有计时器的记录不写该字段。源 prefab 没有自己的 `OnSave`，草壁虎群（`grassgekkoherd`）不移植。最新地表快照 `0000000333` 有 85 条（15 条正在长尾巴），全部导入；洞穴快照没有。
- `deciduoustree`：迁移正常桦树的 `growable`、`build`、`leaf_state`、`target_leaf_state`、`leaveschangetime`、树桩／烧毁标记及 `timer.decay` → `deciduousTimer`。树桩可没有 `target_leaf_state`；腐朽任务由逻辑树持有，模型卸载时保留，保存／读档恢复剩余时间，移除时取消。拒绝尚未移植的 `monster` 敌对分支；自然繁殖 `plantregrowth` 沿用其他树木的现有限制，不迁移。
- `flower`：`anim` → `flower.animation`，支持 `f1`～`f10` 和 `rose`；只在源 `planted = true` 时写入该标记，自然花不改为种植花。只接受未采摘、可交互的持久花。
- `flower_evil`：`anim` → `variant.anim`，只支持 `f1`～`f8`，必填；与 `flower` 一样只接受未采摘、可交互的花，默认的 `caninteractwith: true` 不写入，其他字段报错。`Cluster_65` 最新地表快照 `0000000333` 有 36 条，全部导入；洞穴没有。
- `weed_forgetmelots`：`growable`（必填，`stage` 1～4、`time`、`sleeptime`）、`timer` 的 `spread`（初值最长 3840 秒，即扩散成功后加倍的最短时间加浮动）、`farmsoildrinker`（`time.dry`／`time.wet`、`timer_start_time`）、`farmplanttendable.tendable`、`from_seed`、`mature`、`magicgrowthtime`、`magic_tending`，同名写入。`workable` 和 `pickable` 校验后丢弃：读档时 `growable` 的阶段重新挂上可采摘组件。其他字段报错。
- `weed_forgetmelots_respawner`：只有必填的 `timer.regenover`（960～2400 秒）。`Cluster_65` 的地表和洞穴快照都没有这两种实体。
- `fireflies`、`butterfly`：源 ID／源序号形成稳定实体 ID，输出为各自 prefab ID 下的记录，组件数据保持 Lua 的记录：`stackable: { stack }`（数量 1 时省略）、`inventoryitemmoisture`。蝴蝶只接受存活默认血量、空已知位置和已暂停的地面腐败状态，`perishable: { time, paused: true }` 原样保留；未知组件状态继续报错。当前快照导入 350 群萤火虫，蝴蝶源分组为空。

- `pighead`：`burnt` → `building.burnt`，正常状态 `idle`；`archive_moon_statue`：`anim`（1～4）→ `archiveProp.anim`。两者的 workable 不保存工作量；醒睡状态由世界重建。`cave_exit` 不迁移尚未接入的分片连接 `worldmigrator` 数据。`cavelight*` 的 `hideout` 与 `cavelightmoon` 的 `spawner`（`molebat`）校验后丢弃，光柱只保留 ID 和位置。
- `cave_entrance`、`cave_entrance_open`：只接受 `worldmigrator`（开放入口另可有 `worldsettingstimer`、`childspawner`），这些分片连接与蝙蝠状态均未接入，故只保留 ID 与位置（组件为空）；封闭入口重载后恢复满工作量。地表共 9 个封闭、1 个开放入口。
- `mushtree_moon`、`mushtree_medium`、`mushtree_tall`：保留 `growable`、`treestate`、`stump`、`burnt`，树桩 `makestump` 的 `timer.decay` 剩余时间 → `mushtree.decay`（未暂停，只限树桩）；酸雨的 `acidvisualsupdate` 计时校验后丢弃；`evergreen` 保留生长阶段及树桩、烧毁状态，`timer.decay` 的剩余时间／暂停状态，以及站立树的 `lunarhailbuildup`（`workleft` 0–4、`buildupcurrent` 0–1；树桩、烧毁树按 `onload` 的 `RemoveLunarHailBuildup` 丢弃）；已烧毁树没有源 `growable` 时不伪造阶段，由 prefab 按 Lua 在构造时随机选择 1～3 阶段。已导入腐朽计时器由逻辑树持有，卸载模型时继续计时，保存后重建剩余截止时间，永久移除时取消；`plantregrowth` 未迁移。`blue_mushroom` 保留 `rain`，开合由世界时钟重建；`MakeNoGrowInWinter` 冬季暂停的 `pickable.paused` 保留，`caninteractwith` 丢弃，已采摘状态仍报错。
- `oceantree` → `growable`（`stage` 1～3，`time`、`sleeptime`；`usetimemultiplier` 只接受 `false`）和 `oceantree`（`no_grow`、`buds`／`buds_used`（1～7，最多 7 个）、`supertall_growth_progress`（0～3））。`stump`、`burnt`、`timer`（`enriched_cooldown`，即催长中）和 `supertall_growth_progress` 达到 4（保存于变成 `oceantree_pillar` 的途中）对应的读档分支未移植，遇到时报错；其他字段报错。导入的树读档时处于休眠，所在地块激活后按 `growable` 的 `OnEntityWake`／`LongUpdate` 补算保存的 `sleeptime`，阶段循环（`loopstages`），因此可能变成另一阶段。
- `atrium_fence` 保留 `fenceid`（1～5 的整数）。缺少该字段时读档沿用构造函数的随机形状。未知字段或非法形状报错。开合、供电和升降任务由运行中的世界重建。
- `atrium_overgrowth` → `atriumOvergrowth`：保留 `storyprogress`（1～5 的整数，rune_onsave 只在检查分配后写入）；没有该字段时导入为空状态，其他字段或值报错。`Cluster_62` 洞穴的 4 条记录都没有数据。
- `sketch` 保留 `sketchitem`（必填，`sketch.lua` 的 44 个棋子之一）、`named.name` 和 `inventoryitemmoisture`；库存与容器里的草图用同样的字段。
- `blueprint` 保留 `named.name`、`recipetouse`（必填）、`is_rare`（只能是 `true`）和 `inventoryitemmoisture`；库存与容器里的蓝图用同样的字段。旧的 `groundVariant: "rare"` 不再使用。
- `fossil_piece` 保留 `fossiltype`（1～4）、`stackable.stack`（最多 40）和 `inventoryitemmoisture`。地面与库存的碎片都按存档类型恢复外观。
- `fossil_stalker` 保留 `fossilStalker.moundsize`（1～8）、`form`（1～3）、旧档 `wrong` 和组件 `workable`。读档时有 `form` 则优先使用，否则 `wrong = true` 选形态 2；尺寸低于 5 时回到形态 1。读档外观取决于尺寸和形态，工作量按 Lua 重新设为尺寸。
- `statue_marble`、`statue_marble_muse`、`statue_marble_pawn` 保留 `typeid`（1～4）和组件 `workable`（`maxwork` 为未设置的 -1，`workleft` 0～10）。读档按 `typeid` 换 `swap_statue` 外观，按工作量选 `full`／`med`／`low`。源码读档时把 1、4 型改名为 `statue_marble_muse`／`statue_marble_pawn`（`SetPrefabName`），项目保留生成时的 ID。
- `statuemaxwell` → `statueMaxwell`：`charlies_work`、`charlie_test` 只接受 `true`。`charlies_work` 读档时加藤蔓 build；源码读档会丢弃 `charlie_test`，下一帧重新判定。工作量不入档（`savestate` 未开）。
- `sculpture_knightbody` 只保留组件 `workable`（`maxwork` 必须为 10，`workleft` 0～10）。读档时工作量高于 6 为修好状态，0 为挖开待修复状态，其余保持覆盖状态。
- `gargoyle_houndatk`、`gargoyle_hounddeath`、`gargoyle_werepigatk`、`gargoyle_werepigdeath`、`gargoyle_werepighowl` 保留组件 `workable`（`maxwork` 为未设置的 -1，`workleft` 0～4）、`savedrotation`（不为 0 时）和疯猪石像的 `named`，未知字段报错。读档时工作量高于 2 为完整姿态，其余为残破姿态。布局 `moonbaseone` 放有 `werepighowl`、`houndatk` 和 `hounddeath` 三种；`Cluster_1` 的 Master 与 Caves 源与导入均为 0。
- `atrium_rubble` → `atriumRubble`：保留 `animid`（必有，1 或 2）和 `storyprogress`（1～5 的整数，`getstatus` 检查后才写入）；缺 `animid`、其他字段或值报错。`Cluster_65` 洞穴的 25 条记录都只有 `animid`。
- `nightmaregrowth` → `nightmareGrowth`：`crack_rotation` 写为 `crackRotation`（度），`storyprogress` 为 1～5 的整数，两者都可缺；其他字段或值报错。`Cluster_65` 最新快照中洞穴有 1 个，地表没有。
- `campfire` → `building`、`fueled.fuel`（0～270，满燃料时 Lua 不写）、`queued_charcoal`（只接受 `true`）；其他字段或值报错，皮肤按 `definitions.json` 校验。`Cluster_65` 最新快照中地表和洞穴都没有。
- `nightlight` → `building`、`fueled.fuel`（0～540，满燃料时 Lua 不写）；其他字段或值报错，皮肤按 `definitions.json` 校验。`Cluster_65` 最新快照中地表和洞穴各有 1 个。
- `firesuppressor` → `building`、`fueled.fuel`（0～2400，满燃料时 Lua 不写）、`machine.ison`（布尔）；燃料写在开关之前，因为 `machine.lua` 读档时会调用关机回调，它要判断有没有燃料。其他字段或值报错，皮肤按 `definitions.json` 校验。`Cluster_65` 最新快照中地表有 3 个（都已关机），洞穴没有。
- `winona_spotlight` → `building`、`winonaSpotlight`；`winona_battery_low` → `building`、`fueled.fuel`（0～180，满燃料时 Lua 不写）、`winonaBatteryLow`；物品 `winona_battery_low_item` → `fueled.fuel`、`winonaBatteryLow`（`nightmare`、`horror`，由 `dst-region-item.py` 转换）。前两者的 Lua 字段逐个转换，字段清单见 `dst-region-entities.py`，其他字段或值报错，皮肤按 `definitions.json` 校验。`Cluster_65` 最新快照中地表和洞穴都没有。
- `oceantree_pillar` → `oceantreePillar`：保留 `droppedvines`（源码只写 `true`）；没有该字段时导入为空状态，其他字段或值报错。
- `bullkelp_plant` → `pickable`（`caninteractwith`、`picked`、`time` → `regrowSeconds`，上限 1440 秒）。源父株没有自定义的存档回调；随机起始帧和色调在读档时重新取样。水下叶片由父株构造，源设置 `persists = false`，只保存父株。
- `oceanvine` → `pickable`（`picked`、`time` → `regrowSeconds`、`paused`、`protected_cycles`）。`oceanvine.lua` 的 fn 设 `max_cycles = nil`、`cycles_left = 1`，所以 pickable.lua 的 OnSave 总写 `cycles_left`；藤蔓不会被移栽，周期不会减少，转换器只接受 `cycles_left` 为 1 并交给 fn，同时丢弃默认的 `caninteractwith: true`；`max_cycles` 和其他字段报错。
- `reeds` → `pickable`（`picked`、`time` → `regrowSeconds`、`paused`、`protected_cycles`），与 `lichen` 共用转换器；`reeds.lua` 没有自己的 `OnSave`，`SetUp` 不设 `max_cycles`，源存档没有周期字段；默认的 `caninteractwith: true` 不写入；其他字段报错。`Cluster_62` 地表 58 条记录中 1 条为已采并带再生剩余时间。
- `wormlight_plant` → 同上 `pickable_only`（`wormlight_plant.lua` 没有自己的 `OnSave`，灯光由 `fn` 重建）；默认的 `caninteractwith: true` 不写入，其他字段报错。`Cluster_65` 洞穴快照 `0000000154` 有 74 条（全部未采），全部导入；地表没有。
- `chester_eyebone` → 地面物品记录：源存档的 1 条记录为空（没有 `EyeboneState`／`respawntimeremaining`），皮肤按 `groundItems.json` 的 `skinArchives` 校验。项目自己的 `c_save()` 会写 `EyeboneState`（NORMAL／SNOW／SHADOW）与 `respawntimeremaining`（秒，≥ 0），由 `src/prefabDefinitions.ts` 的眼骨解析器读回。`Cluster_65` 最新地表快照 `0000000333` 有 1 条，洞穴没有。
- `hutch_fishbowl` → 地面物品记录：`hutch_fishbowl.lua` 的 `OnSave` 只在重生等待中写 `respawntimeremaining`（秒，0～`HUTCH_RESPAWN_TIME` 480）；`leader` 的 `followers` 是源 GUID 列表，读档后由 `Leader:LoadPostPass` 找回哈奇。皮肤按 `groundItems.json` 的 `skinArchives` 校验，未知字段报错。导入器（`dst-region-entities.py`）与 `src/prefabDefinitions.ts` 的星空解析器规则相同。它以前作为静态地面美术导入，现在是物品记录，内容不变。`Cluster_65` 最新洞穴快照源与导入均为 1（记录为空）；地表为 0。
- `rock_petrified_tree` → `treeSize`（1～4）与 `lunarhailbuildup`（`workleft` 0～4、`buildupcurrent` 0～1）；其他字段报错。读档按尺寸重设外观与工作量。`Cluster_65` 最新地表快照 `0000000333` 有 487 条，全部导入；洞穴没有。
- `daywalker_pillar` → `workable`（`maxwork` 必须为 -1，`workleft` 0～10）与 `entitytracker`（囚徒／释放的 GUID，校验后丢弃，因为末日行者未移植）；其他字段报错。读档后没有囚徒的石柱由 `OnLoadPostPass` 移除。`Cluster_65` 最新洞穴快照有 3 根，全部导入；地表没有。
- `klaus_sack` → `despawnday`（非负整数，`klaus_sack.lua` OnSave）与 `entitytracker`（`klaus`、`key` 的 GUID，换成导入后的实体 ID，未导入的引用丢弃）；其他字段报错。`Cluster_65` 的地表与洞穴快照中都没有。世界组件 `klaussackloot` 由项目存档写在 `world.systems.klaussackloot.loot`，导入器不转换它，读档时重新掷一次。
- `rock_ice` → `stage`（五个阶段名之一）、`remove_on_dryup`（布尔）、`timer.rock_ice_change`（不超过 1440 秒）与 `lunarhailbuildup`（工作量上限 4）；其他字段报错。`Cluster_65` 最新地表快照有 16 条，全部导入；洞穴没有。
- `rock_ice_temperature`、`sharkboi_ice_hazard` → `stage`、`savedscale`（`x`、`y`、`z`）、`timer.updatestage`（分别不超过 2400、4800 秒）与 `lunarhailbuildup`；其他字段报错。`Cluster_65` 最新地表快照有 65 条 `sharkboi_ice_hazard`，全部导入，洞穴没有；两边都没有 `rock_ice_temperature`。
- `resurrectionstatue` → `burnt`（写为 `building.burnt`）、`lunarhailbuildup`（工作量上限 3）与 `attunable.links`（非空的 `userid` 列表，原样保留；源玩家的 `KU_…` 与本项目玩家的 `local` 不同，所以导入的雕像不会附体到当前玩家）；其他字段报错。`Cluster_65` 各快照均为 0 条。
- `resurrectionstone` → `touchstoneid`（1～63）与 `cooldown`（`charged` 为 true，或 `time_to_charge` ≥ 0）；其他字段报错。`Cluster_65` 最新快照 Master 与 Caves 各有 2 条，全部导入。
- `monkeybarrel` → `childspawner`（`childreninside` ≤ 4、`spawning`／`regening`／`queued_spawn`、`timetonextspawn`／`timetonextregen`、`emergencychildreninside` 必须为 0；`childrenoutside` 由项目重新生成）和 `worldsettingstimer`（两个 `ChildSpawner_*` 计时器）；猴子子实体未移植，外部子代不再保留。`Cluster_65` 最新洞穴快照 `0000000154` 有 26 个，全部导入；地表没有。
- `pond_cave` → `workable`（`maxwork` 必须为 3，`workleft` 0～3）、`acidlevel.current`（0～100）、`nitreformations`（每项 `[x, y, z, anim]`，`anim` 1～3，Z 轴随世界投影取反）、`childspawner`（`childreninside` ≤ 1、状态与计时、`emergencychildreninside` 必须为 0）和 `plants`（同 `pond`）；其他字段报错。`Cluster_65` 最新洞穴快照 `0000000154` 有 50 条，全部导入；地表没有。
- `pond_mos` → `fishable`（`fish`，上限 10）、`childspawner`（`childreninside` ≤ 4、`spawning`／`regening`／`queued_spawn`、`timetonextspawn`／`timetonextregen`、`emergencychildreninside` 必须为 0；`childrenoutside` 由项目重新生成）、`worldsettingstimer`（`ChildSpawner_SpawnPeriod`／`ChildSpawner_RegenPeriod` 的 `timeleft`、`paused`、`initial_time`）和 `plants`（池边植物偏移，Z 轴随世界投影取反）；默认的 `caninteractwith: true` 不写入，其他字段报错。`Cluster_65` 最新地表快照 `0000000333` 有 15 条，全部导入；洞穴没有。
- `carrot_planted` → 同上 `pickable_only`（`carrot.lua` 没有自己的 `OnSave`）；默认的 `caninteractwith: true` 不写入，其他字段报错。`Cluster_65` 最新地表快照 `0000000333` 有 45 条、洞穴快照 `0000000154` 有 91 条，全部为空记录并导入。
- `mast_malbatross` → `mastMalbatross`（`rotation`、`is_sail_raised`；实体记录的 `skinname` 保留在导入记录上，限 `mast_malbatross_tesla`、`mast_malbatross_wagstaff`）和 `upgradeable`（`numupgrades`、`stage`）；`burnt`、`lamp_fuel`、`saved_upgraded_from_item`、`lightningrod`、`lightningrod_chargeleft` 属于未移植的分支，与其他未知字段一样报错。游戏内 `c_save()` 仍按 `onsave` 写 `burnt`（燃烧中时），但读档不恢复烧毁状态。`Cluster_62` 新地表快照 `0000000302` 有 2 条，均为 `rotation = 0`、`is_sail_raised = false`、`upgradeable = { stage = 1, numupgrades = 0 }`；该快照有 `ROPE_BRIDGE` 地皮，尚未重新导入。
- `support_pillar` → `supportPillar`（`reinforced`，1～10 的整数，`OnSave` 只在非 0 时写入）和 `constructionsite`（`materials`，`CONSTRUCTION_PLANS.support_pillar` 只有 `rocks`，1～40 的整数）；`regen` 只属于未移植的 `support_pillar_dreadstone`，与其他未知字段、其他材料一样报错。读档时 `OnLoad` 按石料数重算等级（40 → `idle`，20～39 → `idle_1`，10～19 → `idle_2`，1～9 → `idle_3`，0 → `idle_4`）。`Cluster_65` 洞穴快照 `0000000145` 有 4 条，均为 40 块石料，`reinforced` 为 9、7、5、6。
- `wood_chair` → `building`（`furniture_chairs.lua` `OnSave` 只写 `burnt`，存为 `building.burnt`；正常椅子为空对象）和 `savedrotation`（`rotation`，度数，-180～180 且非 0，`savedrotation.lua` 在 0 时不写）；实体记录的 `skinname` 限 `wood_chair_cawnival`、`_fantasy`、`_hallowed`、`_handmade`、`_rose`、`_western`。其他字段报错。导入记录的 `transform.rotationY` 仍为 0，朝向由 `savedrotation` 在读档后恢复。`Cluster_65` 地表快照 `0000000315` 有 1 条（`rotation = -74.999984741211`），洞穴没有。
- `wood_table_round`、`wood_table_square`、`stone_table_round`、`stone_table_square` → `building`、`savedrotation`（同 `wood_chair`）和 `furnituredecortaker.item_guid`（源 GUID 换成导入后的实体 ID；物品未导入时不写，桌子为空）。只有木桌有 `building.burnt` 和 `controlled_burn`（只写 `true`）；石桌带这两个字段时报错。`skinname` 限各自的源皮肤。`Cluster_65` 的地表和洞穴快照都没有桌子。
- `ruinsrelic_vase`、`ruinsrelic_chipbowl`、`ruinsrelic_bowl`、`ruinsrelic_plate` 按地面物品导入，与其他物品相同。
- `tent` → `burnt`（写为 `building.burnt`）、`finiteuses.uses`（1～15 的整数，满耐久时源存档省略）与 `lunarhailbuildup`（工作量上限 4）；`skinname` 限 `definitions.json` 的八个 `tent_*` 皮肤，其他字段报错。`Cluster_65` 最新快照 Master 2 条（均为 `tent_leaf`，耐久 7 与 4），Caves 0 条。
- `siestahut` → 与 `tent` 相同的三个字段，耐久上限同为 15（`TUNING.SIESTA_CANOPY_USES`）；`skinname` 限 `definitions.json` 的三个 `siestahut_*` 皮肤，其他字段报错。`Cluster_65` 最新快照 Master 1 条（耐久 11，月雹堆积 0.83125、工作量 4），Caves 0 条。
- `rabbithouse` → `building`（`rabbithouse.lua` `OnSave` 只写 `burnt`，存为 `building.burnt`；正常兔屋为空对象）。`spawner:OnSave` 只写 `child`（屋内兔人的存档记录，`prefab` 必须是 `bunnyman`）、`childid`（屋外兔人的 GUID）、`startdelay`、`externaltimerfinished`（为 `true`）之一，校验后丢弃：`bunnyman` 未移植，导入的兔屋都是空的。`skinname` 限 `rabbithouse_carrat`、`rabbithouse_hallowed`、`rabbithouse_yule`。其他字段报错。`Cluster_65` 洞穴快照 `0000000154` 有 52 条（49 条 `childid`、3 条 `child`），地表没有。
- `sewing_mannequin` → `building`（`sewing_mannequin.lua` `OnSave` 只写 `burnt`，存为 `building.burnt`）、`savedrotation`（同 `wood_chair`）和 `inventory`（`inventory.lua` `OnSave` 的 `{ items = {}, equip = {...} }`：`maxslots` 0，`items` 非空报错；`equip` 只接受 `hands`／`head`／`body`，每件按物品记录转换，必须是该槽的装备且不成堆，项目没有的物品记入 `containerItems.skipped` 并略去；没有可保留的装备时不写 `inventory`）。烧毁的假人已掉落全部装备，`building.burnt` 与装备同时出现报错。`skinname` 限 `sewing_mannequin_an`。`Cluster_65` 地表快照 `0000000333` 有 2 条（`mask_dollhat`；`skeletonhat` 与 `rotation = -77.5`），`costume_doll_body` 未导入；洞穴没有。
- `punchingbag`、`punchingbag_lunar`、`punchingbag_shadow` → `building`（`punchingbag.lua` `on_save` 只写 `burnt`，烧毁或燃烧中时存为 `building.burnt`）、`health`（`health.lua` `OnSave` 的 `health`，按最大值 10009 校验，存为 `health`／`maxhealth`）和 `inventory`（同 `sewing_mannequin`；`should_accept_item` 只收 `head`／`body`）。烧毁的拳击袋已移除 `health` 并掉落全部装备，`building.burnt` 与装备同时出现报错。无皮肤。`Cluster_1` 没有该实体。
- `shadow_forge` → 无组件字段：源记录只有位置（`shadow_forge.lua` 没有 `OnSave`），任何 `data` 字段都报错；`Cluster_65` 的地表与洞穴各有 1 座。
- `oasislake` → `oasislake`（`regrowth`，`OnSave` 只写 `false`，其他值报错）和 `fishable`（`fish`，0～14 的整数，即低于 `OASISLAKE_MAX_FISH`）；其他字段报错。没有 `regrowth` 的记录读档时按 `OnLoad` 置 `regrowth = true`。`Cluster_65` 地表快照 `0000000315` 有 1 条，没有存档数据，导入为空组件。
- `beehive`、`wasphive` 保留 `health.current`／`maximum`（上限 200／250）、`childspawner` 的巢内数量、`spawning`、`regening`、`queued_spawn` 和两项旧版计时字段。 `worldsettingstimer.timers` 保留 `ChildSpawner_SpawnPeriod` 与 `ChildSpawner_RegenPeriod` 的归一化剩余时间及暂停标志。旧档只有完整旧版计时时，由 `OnPreLoad` 转换。普通巢可保存 `freezable.extraresist`，两个巢均可保存 `lunarhailbuildup`。源档的外出子实体 GUID 映射到导入的 `bee`／`killerbee` 实体 ID，读档后由 `LoadPostPass` 收回；外出的应急杀人蜂（`emergencychildrenoutside`）不保留，读档后没有家。未知字段报错。当前 `Cluster_1` Master 最新导入保留 53 个蜂巢和 25 个杀人蜂巢，Caves 两种均为 0。
- `wall_*`（9 种）→ `health`（`current` 为源 `health.lua` 的 `health`，`maximum` 取录制的最大生命值，见 `definitions.json` 的 `walls`；值须在 0 到最大值内，0 是坏墙）和 `skinname`。其他字段报错。`Cluster_65` 最新快照：地表 `wall_stone` 56、`wall_moonrock` 3；洞穴 `wall_stone` 12、`wall_stone_2` 193、`wall_ruins` 197、`wall_ruins_2` 42，全部导入。
- `trap_starfish` → `mine`（`mine.lua` `OnSave`：`{ sprung = true }` 或 `{ inactive = true }`，其他形状报错）和 `reset_task_time_remaining`（`on_save`，0～62 秒，即 `STARFISH_TRAP_NOTDAY_RESET` 的 60±2）；其他字段报错。`Cluster_65` 最新地表快照 7 个（2 个已咬合），全部导入。`dug_trap_starfish` 按普通地面物品导入（叠数；源存档的 `inventoryitemmoisture` 与其他地面物品一样不导入）。
- `boat` → `health`（`health.lua` `OnSave`，记为 `{ health, maxhealth }`，最大 200）、`savedrotation`、`boatring`（`rotationdirection` 为 -1／0／1）、`walkableplatform`（`uid`，非负整数）、`boatphysics`（五个字段都要有：`target_rudder_direction_x`／`_z` 在 -1～1，`boat_rotation_offset`、`velocity_x`／`_z` 为有限数）；`hull`（`plank_skinname` 限 `definitions.json` 中 `boat` 行 `plankSkinArchives` 的四个 `walkingplank_*` 皮肤，可带 `plank_skin_name`，后者是皮肤所有权 ID，不保留）；`hullhealth`（漏洞）和其他字段报错，`skinname` 限 `definitions.json` 中 `boat` 的四个皮肤。`Cluster_65` 最新地表快照 9 艘，全部导入。
- `oar` 保留 `finiteuses.uses`（0～500，缺省为 500）和 `inventoryitemmoisture`（`moisture` 为 0～100，`wet` 为 `true` 或省略）。实体记录的 `skinname` 限 `oar_invisible`、`oar_swamp`。满耐久和默认干燥状态在游戏保存时省略。未知组件字段报错。`Cluster_65` 最新地表快照 8/8，全部带剩余耐久，其中 1 把湿度为 100，洞穴 0/0。
- `bedroll_straw` 保留 `stackable.stack`（1～10，缺省为 1）和 `inventoryitemmoisture`（`moisture` 为 0～100，`wet` 为 `true` 或省略）。原版没有 prefab 的 `OnSave`，静止时 `burnable`、`sleepingbag` 不写字段；其他组件字段报错。`Cluster_65` 最新地表快照 2/2，洞穴 0/0。此前它按静态地面美术导入，记录内容不变。
- `bundle` 保留 `unwrappable`：`items` 为 1～4 条物品记录（原版 `bundle_container` 的格数；列表或以 1 起的连续编号表），每条只允许 `prefab`、`data`、`skinname`、`skin_id`、`x`、`z`，按所装物品自身的规则严格转换，不能再装 `bundle`；`origin` 为原版 session ID。另保留 `inventoryitemmoisture` 和皮肤名。空捆绑包不写 `unwrappable`。`Cluster_65` 最新地表快照 1/1（`bundle_kitchen`，内装 10 杯 `bananajuice`），洞穴 0/0。此前它按静态地面美术导入（`groundVariant: small`）。
- `bundlewrap` 保留 `stackable.stack`（1～20）和 `inventoryitemmoisture`；`Cluster_65` 地表 0/0，洞穴 0/0。
- 本项目存档的 `players.local.bundler` 是玩家 `bundler.lua` 的 `OnSave`：`item` 只能是 `bundlewrap`，`wrapped` 只能是 `bundle`，`wrappedskinname` 须为 `bundle` 的皮肤，`wrappedskin_id` 为字符串；`bundling` 为 `{ prefab: "bundle_container", data: { container: { items } } }`，`items` 以 `"1"`～`"4"` 为键，不收 `bundle`、带容器的物品和不可替换物品，且不能为空；`item` 与 `bundling` 至少有一项，其余字段报错。DST 玩家存档导入只转换位置和物品栏，不导入 `bundler`。
- `nightmarelight` → `childspawner.childreninside`（外出的影怪不导入）；`worldsettingstimer` 只校验。`Cluster_65` 最新洞穴快照 42 个，全部导入，地表没有。
- `fissure`、`fissure_lower`、`fissure_grottowar` → `childspawner`（巢内数量、已导入的在外影怪 ID、`spawning`／`regening`／`queued_spawn` 与计时）和 `worldsettingstimer` 的两个计时器。前两种另有 `workable`（`maxwork` 6，`workleft` 0～6）和只写 `true` 的 `temp`；`fissure_grottowar` 另有 `knownlocations` 的 `war_home`。`Cluster_65` 最新洞穴快照 34／26／2 个，全部导入，地表没有。
- `spiderden` → `health`（上限按阶段 250／500／1000）、`growable`（`stage` 1～4、`time`、`sleeptime`、`usetimemultiplier` 只能为 `true`）、`childspawner`（巢内与应急数量、`spawning`／`regening`／`queued_spawn` 和两项旧版计时；`childrenoutside` 只链接同时导入的蜘蛛，外出的应急守卫不链接）、`worldsettingstimer.timers` 的 `ChildSpawner_SpawnPeriod`／`ChildSpawner_RegenPeriod`、`upgradeable`、`shaveable.prize_count` 和 `bedazzlement.bedazzled`；其他字段报错。`Cluster_1` 最新源与导入：Master 21／21，Caves 17／17。蜘蛛物品记录另可有 `debuffable.debuffs` 的 `bedazzle_buff`、`spider_summoned_buff`。
- `dropperweb` → 同蜂巢：`health`（`current`，`maximum` 取 `health.lua` 默认 100）和 `childspawner`（`childreninside` 0～3，即 `DROPPERWEB_MAX_CHILDREN`；`emergencychildreninside` 0～8）；`worldsettingstimer` 校验后丢弃。蛛网（GroundCreep）不入档，读档后由落网重建。
- `oceanvine_deco` 保留 `animnum`（1～6 的整数）；缺失时由构造函数随机决定，其他字段报错。
- `grass`、`sapling`、`cave_fern`、`cave_fern_withered`：迁移 `pickable` 状态；蕨类保留 `anim`（`f1`～`f10`）。草和树苗将 `witherable.withered/restore_cycles/delay_time_remaining/task_time_remaining` 转为现有组件字段；不支持的保护计时器仍报错。枯萎检查通过游戏时间调度器执行，保存和重载保留剩余时间。`houndbone` 保留 `bonetype`（1～3）。
- `rock_avocado_bush` → `growable`（`stage` 1～4、`time`、`sleeptime`，`usetimemultiplier` 只接受 `false`）、`pickable`（`picked`、`cycles_left`／`max_cycles`，源 `max_cycles` 恒 3）和 `witherable`（`withered`、`restore_cycles` 等，字段名同草／树苗）；`lunarhailbuildup`（`workleft` ≤ 2、`buildupcurrent` ≤ 1，`SetLunarHailBuildupAmountSmall` 未移植）校验后丢弃，`burning`（`on_save` 只在燃烧时写）保留。其他字段报错。`Cluster_65` 地表快照 `0000000333` 有 36 条，全部导入；洞穴没有。`rock_avocado_fruit_sprout_sapling`（芽部署后的幼苗）→ `timer.grow` → `saplingTimer`（`initial_time` ≤ 1500，即 `5 * day_time`），计时器已触发、空记录的重载后重新起满计时器；`Cluster_65` 洞穴快照各有 1 株（空记录）。
- `rabbit` 按物品 prefab 存在自己的 ID 下：`perishable`（地面暂停，`time` 0～2400）、`health`（记为 `{ health, maxhealth }`，最大 25）、`knownlocations`（只接受 `home`，换算为项目坐标）、`inventoryitemmoisture`。`eater` 的 `time_since_eat` 校验后丢弃（项目的 eater 不记该时间）；兔人化的 `timer`（`forcenightmare`）等其他字段报错。`Cluster_65` 最新地表快照 128 条、洞穴 13 条，全部导入；`rabbithole` 及其 `spawner` 子实体未移植。
- `canary` 按物品 prefab 存在自己的 ID 下：`perishable`（地面暂停，`time` 0～2400）、`health`（记为 `{ health, maxhealth }`，最大 25）、`inventoryitemmoisture`。`OnCanarySave` 的 `gaslevel`（只在有 `toadstoolspawner` 的洞穴写，正整数）校验后丢弃：毒气未移植。其他字段报错。`Cluster_65` 地表与洞穴快照都没有金丝雀（源与导入均为 0）。
- `flower_cave`、`flower_cave_double`、`flower_cave_triple`：`light_state`、`plantname`、采摘及再生状态、亮灯／充能计时器 → `bulbPlant`。`lightflier_flower` → `lightflierFlower`，保留 `childspawner.childreninside`；外飞子实体 GUID 只在子实体同样导入时链接。`lightflier` 不在白名单中。
- `rock1`、`rock2`、`rock_moon_shell`、`rock_flintless`、`rock_flintless_med`、`rock_flintless_low`、`rock_moon`：按 `rocks.lua` 不保存开采量，只接受空状态或空 workable。`moonglass_rock` 另保留 `rock_type`（1～4）。`pillar_ruins`、`pillar_cave`、`pillar_cave_flintless`、`pillar_cave_rock`、`pillar_algae`、`pillar_atrium` 没有 OnSave，只接受空状态。`moon_fissure` 同样没有 OnSave，`workable` 不开 `savestate`，只接受空状态。`watertree_pillar` → `watertreePillar`：保留 `num_oceantreenuts`（0～2）、`last_ram_time`、`cocoons_to_regrow`、`childspawner.childreninside`（0～1）和 `timer` 的 `regrow_oceantreenut`／`cocoon_regrow_check`；`childspawner.childrenoutside`（未移植的 `grassgator`）、`childspawner` 的生成／再生计时与开关、`worldsettingstimer` 的 `ChildSpawner_SpawnPeriod`／`ChildSpawner_RegenPeriod` 校验后丢弃，外出 `grassgator` 的柱子读档后按 `SetRegenPeriod` 的 120±12 秒重新长出；其他字段报错。`archive_pillar` 保留布尔值 `broken`；缺失时由构造函数按 20% 概率决定。`vault_pillar` 保留 `capped`（1、2）、`broken`（1）和世界生成写入的 `random`（`true`，读档后不再保存）。`monkeypillar` 保留 `pillar_id`（1～4 的数字或字符串）；缺失时读档随机决定。`cave_hole` 保留 `allowspawn`；`objectspawner.objects` 校验后丢弃，洞中物品仍按普通地面物品导入。`cavein_boulder` 保留 `variation`（默认 1）、`raised`／`formed`，接受静止落石的 `submersible.force_no_repositioning: false`，拒绝尚未移植的下落目标和关联状态。
- `tentacle_pillar` → `overtaken`（`OnSave` 只写 `true`，其他值报错）和 `health`（源 `health.lua` 的 `health` 记为 `health`，`maxhealth` 取 750，与本项目 `Health:OnSave` 一致）；`teleporter`（`target` 为已配对的 GUID、`items` 为空，配对未移植）校验后丢弃。其他字段报错。`Cluster_65` 洞穴快照 `0000000145` 有 10 条，全部 750 血、已配对，导入 10 条；地表没有。
- `tentacle` → `health`（源 `health.lua` 的 `health`，上限 `TENTACLE_HEALTH` 500，记为 `{health, maxhealth}`）；`tentacle.lua` 没有自己的 `OnSave`，状态图与战斗目标在读档后重建。其他字段报错。`Cluster_65` 地表快照 `0000000333` 有 120 条（血量 105～500），全部导入；洞穴没有。
- `catcoonden` → `lives_left`（1～9；有命时）或 `delay_remaining`（空窝修复的剩余时间）、`_inv_age`（20 个缓存槽位的世界年龄，按槽位键）、`childspawner`（巢内数量、状态与下一只／下次再生时间）、`worldsettingstimer`（`ChildSpawner_SpawnPeriod`／`ChildSpawner_RegenPeriod` 的归一化剩余时间与暂停标志）和缓存的 `inventory`（20 格，物品记录按目录转换）；`lunarhailbuildup` 未移植，校验后丢弃。其他字段报错。`Cluster_65` 地表快照 `0000000333` 有 8 条，全部导入；洞穴没有。
- `grotto_pool_big`、`grotto_pool_small`：子物件源 GUID 转为项目实体 ID，写入 `grottoPool.children`，仅链接已导入的子物件。`grotto_moonglass_1/3/4`、`grotto_waterfall_small1/2` 保留 `workable.workleft`（`maxwork = -1`）；`grotto_waterfall_big` 不接受状态。
- `treasurechest`：源 `container.items`（一基槽位，表或带空洞的字典）→ `container.items`（9 格，同样一基槽位），物品经与玩家背包相同的转换，ID 为 `<箱子 ID>_<槽位>`；未知物品、不能放入容器的物品及无对应字段的组件记入来源报告 `containerItems`。`skinname` 保留在导入记录上（拒绝运行时派生的 `treasurechest_upgraded_*`），`burnt` → `building.burnt`，烧毁箱子不得带内容物。只接受未升级的 `upgradeable`（`numupgrades = 0`）与已运行的 `scenariorunner`；`smart_minisign` 晚于本地源 Lua，附带的 `minisign` 未移植，校验后丢弃。箱子按 `MakeChest` 带 `chest` 标签和 `treasurechest.png` 小地图图标。当前地表快照导入 2 个箱子。
- `magician_chest`：`prefabs/magician_chest.lua:107–120` 的 `burnt` 转为 `building.burnt`，保留皮肤与 `lunarhailbuildup.{workleft,buildupcurrent}`。储物槽位只保存在当前分片的 `shadow_container` 中，箱体在读档后阶段重新附接。默认 Master 与 Caves 的源与导入箱子计数均为 0／0，共享储物空间均为 1／1。
- `icebox`、`saltbox`：两个 prefab 都没有自己的 `OnSave`，`preserver` 也不存档，只迁移 `container.items`（9 格，同样一基槽位，与箱子相同的物品转换）和 `skinname`；两者另有 `lunarhailbuildup`（`workleft` 冰箱 ≤ 3、盐盒 ≤ 2，`buildupcurrent` ≤ 1）；其他字段报错。`Cluster_65` 最新地表快照 `0000000315` 导入 1 个冰箱、1 个盐盒，最新洞穴快照 `0000000145` 导入 2 个冰箱。
- `cookpot`：迁移 `container.items`（4 格，`PreparedFoodSlot`）、`stewer.lua` 的 `OnSave` 字段和 `burnt`。有产物时保留 `product`、`done`、`product_spoilage`（0～1）、`spoiltime`、`remainingtime`（烹饪或腐坏的剩余秒数）、`ingredient_prefabs`、`chef_id`（字符串或 `false`）；没有产物时按源 `OnLoad` 忽略其余字段（收获后的锅只留 `ingredient_prefabs`）。`burnt` → `building.burnt`，烧毁的锅按源没有容器与 stewer。`lunarhailbuildup` 保留（`workleft` ≤ 2，`buildupcurrent` ≤ 1），其他字段报错。`skinname` 保留在导入记录上（限 `definitions.json` 中的 8 个皮肤）。`Cluster_65` 最新地表快照 `0000000333` 的 4 个锅和最新洞穴快照 `0000000154` 的 1 个锅都是空的 `cookpot_kitchen`，地表的 4 个带月雹堆积。
- `dragonflychest`：`dragonfly_chest.lua` 没有自己的 `OnSave` 且不能燃烧，迁移 `container.items`（12 格，与箱子相同的物品转换）与未升级的 `upgradeable`（`numupgrades = 0`）；已升级的箱子支持超上限堆叠，转换时将该箱子记入 `skippedEntities`。导入保留未升级箱子的 `skinname`，遇到运行时派生的 `dragonflychest_upgraded_*` 皮肤则报错。
- `dragonfly`：迁移 `playercombat`、`health`（含 `penalty`）、`moisture`、`rampingspawner`（`spawns` 换成已导入熔岩虫的实体 ID）、`knownlocations` 的 `home` 与 `spawnpoint`、`timer.groundpound_cd` 及 `sleeper`／`freezable`／`explosiveresist` 的抗性；物品栏必须为空，未知字段报错。
- `beequeen`：迁移 `boost`、`health`、`knownlocations.spawnpoint`、`timer` 的 `spawnguards_cd`／`focustarget_cd` 及 `sleeper`／`freezable`／`explosiveresist` 的抗性。`beeguard`：迁移 `health`、`knownlocations.queenoffset`、`entitytracker.queen`（换成已导入蜂后的实体 ID）及两种抗性；带 `friendid` 的友方蜂卫未移植，遇到时报错。
- `beequeenhive`：迁移 `queenkilled`、`timer` 的五个生长计时器，以及 `entitytracker` 的 `hive`／`queen`（换成已导入实体的 ID）；未知字段报错。`beequeenhivegrown` 的 `hiveregen` 上限为 240 秒（小蜂巢）。
- `dragonflyfurnace`：`dragonfurnace.lua` 的普通炉子只迁移 `container.items`（4 格）；`incinerator`、`heater` 不存档，`salad` 属于未移植的 `saladfurnace`，与其他字段一样报错。`skinname` 保留在导入记录上。`Cluster_65` 最新洞穴快照 `0000000145` 导入 1 个。
- `wardrobe`：`wardrobe.lua` 只保存 `burnt`，写入 `building.burnt`。`Cluster_65` 最新地表快照 `0000000315` 导入 1 个。
- `mushroom_light`、`mushroom_light2`：`mushroom_light.lua` 只保存 `burnt`，写入 `building.burnt`；`container.items`（4 格）与 `lunarhailbuildup`（`workleft` 至多 3）由各自组件保存，烧毁的灯带 `container` 时报错，其他未知字段同样报错。`skinname` 保留在导入记录上。`Cluster_65` 的地表与洞穴快照中都没有。
- `ocean_trawler`：`oceantrawler.lua` 的 `OnSave` 写 `lowered`、`elapsedsleeptime`、`overflowfish`、`fishescaped`，四个字段都必须存在；`overflowfish` 中项目没有的鱼报错，因为升网时要逐条生成。`container.items`（4 格）与 `lunarhailbuildup`（`workleft` 至多 3）由各自组件保存，`burnt` 写入 `building.burnt`，烧毁时带 `container` 报错。皮肤 `ocean_trawler_pirate`。最新 `Cluster_65` 地表 2/2 个，洞穴 0/0 个。`ocean_trawler_kit` 按普通物品导入，地表与洞穴都是 0/0 个。
- 世界状态：每份快照的 `world_network_fn` 转换到 `world.systems` 与 `world.elapsedSeconds`，不再使用模板默认值。`clock.cycles` 是已完成天数，`day = cycles + 1`；源时段（`day`／`dusk`／`night`）及其 `remainingtimeinphase / totaltimeinphase` 的进度映射到项目固定的 10/4/2 段，换算为 `elapsedSeconds`，因此读档从同一日、同一时段和进度继续（`seasons.lua` 为季节配置的不同段数未移植）。`mooomphasecycle` → `systems.moon`；`seasons` 的 `season`／`remainingdaysinseason` → `systems.season`；`worldtemperature` 的 `season`／`seasontemperature`／`phasetemperature`／`noisetime`／`daylight` → `systems.worldtemperature`；地表的 `weather` 或洞穴的 `caveweather` 只保留 `moisture`、`moisturefloor`、`moistureceil`、`preciptype`、`peakprecipitationrate`、`snowlevel`，地表另保留雷电的 `lightningmode`（`rain`／`snow`／`any`／`always`／`never`）、`minlightningdelay`、`maxlightningdelay`、`nextlightningtime`（`Cluster_1` 最新地表快照为 `rain`、26.1 秒）；洞穴 `nightmareclock` 的 `lengths`、`phase`、`totaltimeinphase`、`remainingtimeinphase` 原样保留。`seasons` 的随机季节、`weather` 的湿度速率、湿度和积雪阈值、冬季盛宴等未移植字段校验后丢弃；`fumarolelocaltemperature`、`quaker` 同样校验后丢弃。`Cluster_65` 最新地表快照 `0000000315` 为第 283 日秋季（剩余 18 天）、白天进度 0.267、温度项 50 + 3.72、湿度 2198；最新洞穴快照 `0000000145` 为第 281 日、白天进度 0.336，并带 `nightmareclock` 的 `calm` 阶段。来源摘要写在 `.import.json` 的 `worldSystems`。
- `potato_oversized`、`potato_oversized_rotten`（`veggies.lua`）：物品记录，加 `submersible.force_no_repositioning`；新鲜的另有 `perishable`、`weighable`（`weight`、`owner_userid`、`owner_name`、`prefab_override_owner`）、`from_plant` 和 `harvested_on_day`。未知字段报错。`Cluster_65` 中没有。
- `pondfish`（`pondfish.lua`）：物品记录，加 `perishable` 和 `weighable`（`weight`、`owner_userid`、`owner_name`、`prefab_override_owner`）；`flop_task` 不保存。未知字段报错。`Cluster_65` 最新的地表和洞穴快照都是 0/0 个。
- `book_horticulture_spell`（`books.lua`）：`targets`（源 GUID 换成导入后的实体 ID，未导入的丢弃）和 `count`（0～15）。源 `maximize` 不写入：原版读档读的是 `inst.maximize`，本来就不恢复它。`Cluster_65` 中没有。
- `farm_plant_randomseed`、`farm_plant_<蔬果>`（`farm_plants.lua`）：`growable`（随机种子 2 个阶段，蔬果 6 个）、`farmplantstress`（`stressors`、`stress_points`、`final_stress_state` 1～4）、`farmsoildrinker`（`time.dry`／`time.wet`、`timer_start_time`）、`farmplanttendable.tendable` 和 `knownlocations.herd` 各自保存；源 `OnSave` 的 `is_oversized`、`no_oversized`、`long_life`、`magic_tending`（为假时省略）、`scale`（0.86～1）、`magicgrowthtime`、`identified_plant_type`（蔬果或 `weed_forgetmelots`） → `components.farmPlant`。未知字段报错。`domesticplantherd` 只有 `herd`（上限 36）。蔬果成熟后的 `pickable` 只写默认的 `caninteractwith`，校验后丢弃。`Cluster_65` 最新地表快照 `0000000333` 有 15 条 `farm_plant_dragonfruit`（都在 `full` 阶段）和 8 条 `domesticplantherd`，全部导入；群的成员还包括移植的草和树苗，未导入的成员被略去。快照 `0000000328` 另有 1 条 `farm_plant_asparagus`；洞穴没有。
- 农田土壤来自地形的 `persistdata.farming_manager`（版本 2）：`nutrientgrid`（三种养分编码为一个 24 位整数）和 `moisturegrid` → `systems.farming_manager`，每项为 `[col, row, 值]`，格子与地皮用同一镜像；`lordfruitfly_queued_spawn`（果蝇王的计时已结束，等待下一片成熟的农田）原样保留；`remaining_weed_spawns` 未移植，丢弃并记入 `worldSystems.farming_manager.dropped`。两个网格都为空且没有 `lordfruitfly_queued_spawn` 时不写该字段。`persistdata.worldsettingstimer` 只保留 `lordfruitfly_spawntime` → `systems.worldsettingstimer`，其他计时器（如 `deerclops_timetoattack`）记入 `worldSystems.worldsettingstimer.dropped`。`Cluster_65` 最新地表快照 `0000000333` 有 4 格养分、18 格湿度，洞穴为空。没有该字段的存档照常读取，其中已有的农田养分为 0。
- `beefalo`：组件按 `GetPersistData` 各自保存：`health`（源 `health.lua` OnSave 的当前生命值，补上最大值 1000，与本项目 `Health:OnSave` 一致）、`knownlocations`（源坐标按同一平移／Z 轴映射转换，为空时省略）、`periodicspawner.time`（大于 0 时）、`beard`；源不保存朝向，`rotationY` 为 0。只接受野生默认状态：`tendency` 为 `DEFAULT`、无胡萝卜鼠、无服装、饥饿 0、未命名，这些及 `leader`（追随者为未移植的 `babybeefalo`）、`uniqueid`、`brushable` 校验后丢弃。受伤的牛保留其生命值导入（`Cluster_65` 地表 `0000000310` 有 1 头，998.89／1000），生命值须在 (0, 1000] 内。驯化、骑乘和鞍未移植：`domesticated` 为真的牛按野牛导入，`domesticatable`（连同 `rideable.saddle` 里的鞍）、`TENDENCY` 中的 `tendency`、`eater` 和 `beefalometrics` 校验后丢弃（`Cluster_65` 洞穴 `0000000141`、`0000000142`、`0000000144` 中一头带 `saddle_shadow` 的牛）。`babybeefalo`、`beefaloherd` 不在白名单中。当前地表快照导入 68 头。
- `beefaloherd`：`herd.members`（成员 GUID 换成导入后的实体 ID）和 `mood`（`mood.lua` OnSave：`inmood`、`daysleft`、`moodseasons`、`version`）。`daysleft` 是剩余天数除以世界设置倍率（发情中 3，否则 20），读档时乘回并四舍五入；未知字段、季节或版本报错。
- `stafflight`、`staffcoldlight`：`timer` 的 `extinguish` 任务原样保留，`initial_time` 不超过 `tuning.lua` 的时长。
- `pond`：`plants` 的偏移保留（X 不变、Z 取反，与世界坐标一致），`childspawner`、`worldsettingstimer`（青蛙生成器，未移植）校验后丢弃，鱼数量取默认；小地图图标 `pond.png`。`lava_pond`：`rocks`（`rocktype`、`offset`）→ `lavaPond.rocks`；小地图图标 `lava_pond.png`。
- `hotspring` → `hotspring`（`delay_refill`／`glassed`／`isbathbombed`／`empty`）和 `workable.workleft`：`hotspring.lua` 的 `OnSave` 只写 `delay_refill`／`glassed`／`isbathbombed`／`empty` 之一，`workable.savestate` 另写 `maxwork`／`workleft`（`TUNING.HOTSPRING_WORK = 6`）。四种状态各自保留为 `true`，同时出现两种时报错；`workable` 只保留 `workleft`（`maxwork` 恒为 -1），旧存档缺少它时为 6。`Cluster_65` 最新地表快照 `0000000315` 有 9 个，均未投入浴弹。

实体 ID 包含源 Session、prefab 和源 `id`；无 `id` 时使用原分组序号，同一快照重复导入保持稳定。`Master.import.json` / `Caves.import.json` 的 `scope: "full-map"` 标记完整转换，记录全部节点、地皮数量、各白名单 prefab 的源数量和导入数量，以及每个实体的源序号、源 ID、源位置和所属节点。无节点或源坐标越界时 `sourceNode` 为 `null`。源文件路径、SHA-256、尺寸、原点和平移同样保留。

`Cluster_58` 的 `0000000022` 快照包含 471 × 471 格和 360 个节点，转换得到 46,224 格陆地、298 格 `FAKE_GROUND`（合计 46,522 条稀疏地皮记录）及 4,640 个白名单实体。所有白名单分组的源数量与导入数量一致。洞穴结果为 `public/saves/Cluster_1/Caves.json`。同簇地表快照为 425 × 425 格、280 个节点，转换得到 48,007 格陆地、120,242 格海洋及 6,895 个白名单实体，保存为默认加载的 `public/saves/Cluster_1/Master.json`。可用 `?save=Cluster_1/Caves.json` 切换洞穴。读档仍校验字节、节点和嵌套深度，上限调整为 32 MiB、2,000,000 个值，以容纳完整地表。`c_spawn` / `c_give` 命令与支持 ID 不变；`c_save()` 无参数，下载 `Cluster_1.zip`，解压到 `public/saves/` 覆盖目录后重载，保留完整地图及实体身份、位置和组件状态。

验证命令：

```bash
uv run --with pydantic==2.14.4 --with typing-extensions python -m unittest tests.test_dst_region
python3 packages/prefab/scripts/import-ground-tiles.py --check
pnpm test caveTerrain.test.ts grass.test.ts grassInteractions.test.ts sapling.test.ts
pnpm test:browser default-save-load --grep Caves
```

- `moon_altar` 写入 `moonAltar.stage`（1～3）、`force_on`、`workable.maxwork`（固定 3）、`workleft` 和 `lunarhailbuildup`。在通用读档后阶段以半径 25 查询 `moon_altar_link`／`moon_device`。命中时循环播放 `proximity_loop`，无结果时清除孤立的强制激活标记。默认存档地表源／导入均为 1，洞穴为 0。三个可携带部件另保留 `submersible.force_no_repositioning` 与可用的湿度字段，两张默认图的源／导入数量均为 0。

## 校验

```bash
python3 packages/prefab/scripts/import-static-layouts.py --check
cd packages/animation && npx vitest run tests/pigKing.test.ts tests/nightmareRock.test.ts
cd packages/ui && npx playwright test tests/pigking.spec.ts
```

`pigKing.test.ts` 检查 40 / 12 块地皮、角点对齐和岩石坐标；`pigking.spec.ts` 在真实场景中检查 8 块岩石、草地图层、`c_spawn("insanityrock")` 以及 `c_save()` 后的实体数量和 ID 唯一性。

### 散落物品静态展示

当前默认存档来源为 `Cluster_65`；保持原点重新生成及校验：

```bash
uv run scripts/saveconvert/import-dst-region.py --cluster public/saves/Cluster_65 --output public/saves/Cluster_1 --origin-cell 214 213 --forest-origin-cell 189 197
uv run scripts/saveconvert/import-dst-region.py --cluster public/saves/Cluster_65 --output public/saves/Cluster_1 --origin-cell 214 213 --forest-origin-cell 189 197 --check
```

`livingtree` 读取独立的 `stump` 和 `burnt` 真值标志，并存入 `components.livingtree`。两标志同时存在时，原版读档会把烧焦树桩换成灰烬。可选的 `lunarhailbuildup` 保留 `workleft`（0–4）和 `buildupcurrent`（0–1）。`workable.savestate` 默认为关闭，转换器接受空工作量表并拒绝未知字段。默认快照的 Master 与 Caves 均无此实体。

`stagehand` 在最新 Master 快照的源和导入数量均为 1，Caves 均为 0。转换器保留记录的身份、地面位置、`skinname` 和 `lunarhailbuildup` 的可选数值字段 `workleft`（0–2）、`buildupcurrent`（0–1）。原版 `workable.savestate` 默认关闭，因此空 `workable` 表按构造默认值恢复。其他组件字段和未知皮肤会报错。

最新地表快照检测到 180 种、2,601 个散落物品实体（合计 11,032 件），洞穴 82 种、1,104 个实体（2,578 件）。每份 `.import.json` 的 `groundItemCounts` 记录 `entities`、`quantity` 和 `sourceComponents`；数量按地面实体的 stackable.stack 计算，不遍历玩家库存、容器或包裹内容。`groundItemScope` 明确记录美术范围。

这些记录按 prefab ID 存为 `world.entities.<prefab>[]`：数量是 `stackable: { stack }`（数量 1 时省略），皮肤是记录上的 `skinname`，外观分支是 `groundVariant`。石头／冰块的 anim、月亮碎片的 glassname、贝壳的 variation、稀有蓝图、包裹大小和扑克牌正面映射为白名单外观变体。保留源高度并按现有坐标比例及 Z 轴映射导入；平台坐标仍拒绝。其余源组件只在报告中记录名称，不因美术导入扩展组件实现；已有 prefab 沿用原工厂、组件及交互，仅有美术的 ID 不增加拾取／使用／装备目标、容器或计时器。

所有记录由 `itemPrefabs` 的物品 prefab 在共享 `PrefabEntityManager` 上生成，复用 PrefabInstance/PrefabDisplay 和 tile 活动订阅；休眠释放 visual，保存保留逻辑记录，唤醒恢复外观。新增的 `c_spawn` ID、语法和例子见 [prefab README](../packages/prefab/README.md)。
玻璃刀 `glasscutter` 按交互物品导入。地面记录保留 `finiteuses.uses`（0.5～75，以 0.5 为步长）、可选的 `inventoryitemmoisture` 和白名单内的 `skinname`。省略耐久字段时按原版满耐久 75 读取。最新 `Cluster_65` 的地表 10/10 把、洞穴 4/4 把均已导入，洞穴记录含 49.5 点耐久的玻璃刀。

铥矿棒 `ruins_bat` 按同一规则导入：`finiteuses.uses`（1～200 的整数，省略时按满耐久 200）、可选的 `inventoryitemmoisture` 和皮肤 `ruins_bat_an`／`ruins_bat_arcane`／`ruins_bat_heavy`。`weapon` 和 `shadowlevel` 没有 `OnSave`。最新 `Cluster_65` 的地表和洞穴都是 0/0 把。`shadowtentacle` 的 `persists = false`，源档不含它。

晨星锤 `nightstick` 按同一规则导入：`fueled.fuel`（0～360，省略时按满燃料 360）、可选的 `inventoryitemmoisture` 和皮肤 `nightstick_swamp`。最新 `Cluster_65` 的地表和洞穴都是 0/0 把。光源 `nightstickfire` 的 `persists = false`，源档不含它。

天气风向标 `staff_tornado` 按同一规则导入：`finiteuses.uses`（1～15 的整数，省略时按满耐久 15）、可选的 `inventoryitemmoisture` 和皮肤 `tornado_stick_crow`。`spellcaster` 没有 `OnSave`。最新 `Cluster_65` 的地表 0/0 把、洞穴 1/1 把已导入。`tornado` 的 `persists = false`，源档不含它。

浇水壶 `wateringcan` 的地面记录必须带 `finiteuses.uses`（0～40 的整数），原版 `SetDoesNotStartFull` 会写入每个壶的用量，包括空壶的 0。另外可带湿度和 `wateringcan_cactus`／`wateringcan_rustic` 皮肤。最新 Master 快照中的 1 个已导入，用量 40；Caves 中没有。`premiumwateringcan` 尚未移植，仍不导入。

多用斧镐 `multitool_axe_pickaxe` 的地面记录保留 `finiteuses.uses`（1～800 的整数）、可选的湿度及 `multitool_axe_pickaxe_pickaxeaxe` 皮肤。省略耐久字段时恢复满耐久。最新 Master 快照无地面记录，Caves 的两把全部导入，剩余耐久分别为 709 和 680。10 份玩家快照恢复了多用斧镐的耐久，两个分片的最新玩家记录均为 138。导入差异工具按物品槽和 prefab 核对玩家库存变化。

亮茄粉碎者 `pickaxe_lunarplant` 的地面与物品栏记录保留 `finiteuses.uses`（0～600，步长 1/11，与原版浮点存值的误差在 1e-9 内即接受）和可选的湿度，没有皮肤；省略耐久字段时恢复满耐久，0 耐久按 `finiteuses:OnLoad` 的 `SetUses` 恢复损坏形态。目录行的 `keepsDepleted` 让地面导入、物品导入和 `deserializeSave` 都接受 0。最新 Master（`0000000333`）和 Caves（`0000000154`）快照的源与导入均为 0；较早的地表快照 `0000000328`、`0000000329` 各导入 1 把（源 1）。6 份玩家快照原先丢弃的耐久现在保留（`109.63636363637` 或 `250.54545454546`）。

暗影伞 `voidcloth_umbrella` 的地面记录保留 `fueled.fuel`（0～7200，满燃料时省略，0 恢复为损坏形态）、`machine.ison` 和可选的湿度，没有皮肤。物品栏记录保留燃料和湿度；收起的伞总是关闭的，`machine` 不导入。

亮茄炸弹 `bomb_lunarplant` 的地面与物品栏记录只有 `stackable.stack`（2～20，单个时省略）和可选的湿度，没有皮肤和自身状态，未知字段报错。最新 Master（`0000000333`）快照的源与导入均为 0，Caves（`0000000154`）均为 1。

皮弗娄牛铃 `beef_bell` 的项目存档在绑着牛时写 `beef_record`：`id`、`prefab`（只能是 `beefalo`）、牛自己的 `components`（与世界中的牛相同的校验）以及 `x`、`z`；未知字段报错。`Cluster_65` 的地面铃铛没有绑定，按空记录导入。玩家物品栏里的那只绑着一头已驯化、有鞍、有名字的牛：驯化、骑乘、命名和服饰未移植，导入成野牛会改变它的身份，所以转换器不导入 `beef_record`、`leader`、`clothing`，并在 `*.import.json` 的 `droppedComponents` 里列出。

亮茄修补套件 `lunarplant_kit` 的地面与物品栏记录只有 `stackable.stack`（2～10，单个时省略）和可选的湿度，没有皮肤和自身状态。现有 Master 与 Caves 快照的源与导入均为 0。


`chester.lua:565–581` 的 `ChesterState` 保留为 `NORMAL`、`SNOW` 或 `SHADOW`。转换器还校验 `health`、`knownlocations`、皮肤及一基的 `container.items`。普通和雪地形态有 9 格，旧版暗影存档有 12 格。新版暗影形态通过 `container_proxy` 使用本分片的 `shadow_container`。读档的 post pass 在两个实体恢复后附接共享容器，将旧档物品按原格位迁入，装不下的物品掉在 Chester 脚下。最新 Master 源与导入分别为 Chester 1／1、暗影储物空间 1／1。Caves 分别为 0／0、1／1。

`hutch.lua:454–463` 通过 `components/amorphous.lua:27–46` 保存非默认形态为 `amorphous.form`，接受 `FUGU` 或 `MUSIC`。普通形态省略该字段。转换器按原版九格验证一基 `container.items`，同时严格校验 `health`、`knownlocations` 和皮肤。读档后重查槽内电池并恢复光效及燃料消耗。最新 Master 源和导入均为 0，Caves 源和导入均为 1。

`trap` 由实体规则导入。保留 `finiteuses.uses`、`trap` 的 `isset`／`sprung`、捕获与饥饿后掉落、灵魂计数、捕获数据及 `timer.timers.foodspoil`。诱饵 GUID 在通用读档后阶段通过导入 ID 重连。旧 `groundVariant` 记录仍能恢复空或满的外观。默认快照的 Master 导入 7／7 个，Caves 导入 3／3 个。

### monkey

洞穴中的 monkey 按世界生物导入。nightmare 标记决定初始形态，health.health 保存生命，eater.time_since_eat 保存距离上次进食的游戏秒数。转换器在 scripts/saveconvert/dst-region-entities.py 中校验字段。

### bunnyman

`prefabs/bunnyman.lua` 的 `fn` 创建四朝向兔人。`OnLoad` 检查 `timer.forcenightmare`，活动计时器恢复 `manrabbit_beard_build`。存档解析 `health`、`named`、`inventory`、`knownlocations`、`eater` 和 `timer`。`Cluster_65` 旧存档包含现行源码已无定义的 `_vampireinitialized`、`vampire` 布尔字段，保留值；旧 vampire 实例的生命上限按该存档中的 600 点恢复，普通新实例使用当前 Lua 的 200 点。兔屋 `spawner` 的子实体恢复尚未移植。最新 Master 源／导入均为 0，Caves 为 55／55。

### pigman

地表猪人保留 build、named.name、_pigtokeninitialized、_frankeninitialized、franken、health、knownlocations、eater、inventory 和可选的 werebeast.time。普通外观仅接受 pig_build 和 pigspotted_build。旧档未给 maxhealth，导入时普通记录取 250，带变身时间或生命超过 250 的取 525，franken 记录取 600。旧档较高的生命值本身不会触发变身。金腰带作为 inventory.items 中的 pig_token 导入。空物品栏再次导出时按 CreatureInventory 的规则省略。

### moonpig

`prefabs/pigman.lua` 的 `moon` 没有 `OnSave`，只有组件存档：`health`（上限 `WEREPIG_HEALTH` 525，缺省为满血）、`named`、`inventory`、`knownlocations`、`eater` 和 `entitytracker`（只限 `moonbase`，GUID 在整个世界读入后解析）。未知字段报错。`Cluster_1` 的 Master 与 Caves 源与导入均为 0。

### carrat

`prefabs/carrat.lua:113–146` 的活体以物品 ID `carrat` 存取。导入器接受 `health`（上限 25）、`perishable`（最长 2400 秒）、`inventoryitemmoisture`、`eater.time_since_eat`、`color`（blue、brown、green、pink、purple、white、yellow）、布尔值 `is_burrowed`、`has_trained` 和只在为真时写出的 `beefalo_carrat`。未知字段报错。颜色缺省时不替换符号。普通世界按 Lua 仅在鼠年活动开启时才恢复训练与牛伴生标记。`is_burrowed=true` 令同一实体进入 `submerged`，世界生成专用的 `carrat_planted` 未加入白名单。Cluster_1 最新 Master 源与导入均为 0，Caves 均为 1。

### bee、killerbee

`prefabs/bee.lua:139–316`（`commonfn`、`workerbee`、`killerbee`）的活体以物品 ID `bee`／`killerbee` 存取，`bee.lua` 没有自己的 `OnSave`。导入器接受 `health`（上限 `BEE_HEALTH`／`KILLERBEE_HEALTH` 100）、`perishable`（最长 `TOTAL_DAY_TIME * 2` 960 秒）、`knownlocations`（只限 brain `OnInitializationComplete` 记下的 `home`）和 `inventoryitemmoisture`。`homeseeker` 不存档，由蜂巢的 `childspawner` 在读档后收回。未知字段报错。Cluster_1 最新 Master 源与导入：`bee` 97／97，`killerbee` 17／17；Caves 均为 0。

### spider

`prefabs/spider.lua:572–781`（`create_common`、`create_spider`）的活体以物品 ID `spider` 存取，`spider.lua` 没有自己的 `OnSave`。导入器接受 `health`（上限 `SPIDER_HEALTH` 100）、`perishable`（最长 `SPIDER_PERISH_TIME` 2400 秒）、`knownlocations`（只限 `home`、`investigate`）、`eater.time_since_eat`、`inventoryitemmoisture` 和 `inventory`（15 格 `items`，以及 `equip.head` 的非堆叠头部装备）。未知字段报错；目录中没有的头部装备按物品规则报告为跳过，蜘蛛本身照常导入。Cluster_1 最新 Master 源与导入均为 19，Caves 均为 5（5 顶 `shadow_thrall_parasitehat` 被跳过）。

### spider_dropper

`prefabs/spider.lua:878–906`（`create_dropper`）的活体以物品 ID `spider_dropper` 存取，字段与 `spider` 相同（`create_common`），生命上限为 `SPIDER_WARRIOR_HEALTH` 400；`halloweenmoonmutable` 不存档。未知字段报错。Cluster_1 最新 Caves 源与导入均为 3，Master 均为 0。

### spider_healer

`prefabs/spider.lua:966–996`（`create_healer`）的活体以物品 ID `spider_healer` 存取，字段与 `spider` 相同（`create_common`），生命上限为 `SPIDER_HEALER_HEALTH` 400；`inst.healtime` 与 `halloweenmoonmutable` 不存档。未知字段报错。Cluster_1 最新 Master 源与导入均为 3，Caves 均为 0。

### spider_hider

`prefabs/spider.lua:813–840`（`create_hider`）的活体以物品 ID `spider_hider` 存取，字段与 `spider` 相同（`create_common`），生命上限为 `SPIDER_HIDER_HEALTH` 225；壳盾的减伤与 `halloweenmoonmutable` 不存档，读档后从 `idle` 开始。未知字段报错。Cluster_1 最新 Master 与 Caves 源与导入均为 0。

### merm

`prefabs/merm.lua` 的 `OnSave` 写 `wantstoteleport` 与 `mummy`（只写 `true`）。组件存档为 `health`、`named`、`mermcandidate`（`calories`、`transformation_calories`）、`knownlocations.home`、`inventory`、`eater` 和 `timer`（`facetime` 4 秒、`dontfacetime` 10 秒、`contest_panic` 8 秒）。生命上限按 `MERM_HEALTH` 写入；源存档的生命超过它时，按鱼人王加成或万圣夜木乃伊的上限写入。没有万圣夜活动时 `mummy` 记为曾是木乃伊，再次保存时保留。未知字段报错。Cluster_1 最新 Master 源与导入均为 21（9 只带 `mummy`），Caves 均为 0。

### rocky

`prefabs/rocky.lua` 的 `onsave` 写 `colour`（1～3）；组件存档为 `scaler.scale`（0.75～1.2）、`health`（上限 3000 × 体型）、`knownlocations.herd`、`inventory` 和 `eater`。源存档里部分石虾带 `acidlevel` 和计时器 `bouldercd`，当前 `rocky.lua` 不添加对应组件，读档会丢弃，导入时也丢弃。头上的 `shadow_thrall_parasitehat` 尚未移植，按未知物品跳过。其他未知字段报错。`rockyherd` 迁移 `herd.members`（最多 6 个）和 `periodicspawner.time`（最多 1920 秒）。Cluster_1 最新 Caves 源与导入为 `rocky` 26／26、`rockyherd` 3／3，Master 均为 0。

### slurtle 与 snurtle

`prefabs/slurtle.lua` 没有自己的 `onsave`，`lastmeal` 与 `stomach` 不存档。组件存档为 `health`（上限：`slurtle` 为 `SLURTLE_HEALTH` 1200，`snurtle` 为 `SNURTLE_HEALTH` 200）、`knownlocations.home`、`inventory`、`eater` 和 `periodicspawner.time`（最多 40 + 60 秒）。未知字段报错。Cluster_1 最新 Caves 的 `slurtle` 源与导入均为 8，Master 为 0；`snurtle` 两边均为 0。

### leif、leif_sparse

`prefabs/leif.lua` 的 `onsavefn` 写 `leifscale`（体型不为 1 时）、`houndfriend`、`sleeping`、`sleep_time` 和 `hibernate`，按原名保留在组件记录里；组件存档为 `health`，上限 `LEIF_HEALTH` 3000 × `leifscale`。未知字段报错。Cluster_1 最新 Master 的源与导入：`leif` 均为 3，`leif_sparse` 均为 2；Caves 均为 0。

### worm

`prefabs/worm.lua` 没有自己的 `onsave`，`lastluretime` 不存档。组件存档为 `health`（上限 `WORM_HEALTH` 900）、`knownlocations.home`、`inventory`、`eater` 和 `pickable` 的 `picked`、`caninteractwith`：不在伪装状态的蠕虫存 `picked: true`。未知字段报错。Cluster_1 最新 Caves 的 `worm` 源与导入均为 37，Master 为 0。

### spider_spitter

`prefabs/spider.lua:842–876`（`create_spitter`）的活体以物品 ID `spider_spitter` 存取，字段与 `spider` 相同（`create_common`），生命上限为 `SPIDER_SPITTER_HEALTH` 350；`MakeWeapon` 的武器 `persists = false`，`halloweenmoonmutable` 不存档。未知字段报错。Cluster_1 最新 Master 与 Caves 源与导入均为 0。

### spider_water

`prefabs/spider.lua:1041–1084`（`create_water`）的活体以物品 ID `spider_water` 存取，字段与 `spider` 相同（`create_common`），生命上限为 `SPIDER_WATER_HEALTH` 200，另有 `timer`：`eat_cooldown`（`SGspider_water` 进食时开始，最长 `SPIDER_WATER_EATCD` 20 秒）与 `investigating`（`oceanvine_cocoon.lua` 开始，最长 15 + 5 秒），存为 `{ timeleft, initial_time, paused }`。`amphibiouscreature` 不存档，读档后第一次 `OnUpdate` 重新判定是否在水中；`halloweenmoonmutable` 不存档。未知字段或其他计时器名报错。Cluster_1 最新 Master 与 Caves 源与导入均为 0。

### spider_moon

`prefabs/spider.lua:935–963`（`create_moon`）的活体以物品 ID `spider_moon` 存取，字段与 `spider` 相同（`create_common`），生命上限为 `SPIDER_MOON_HEALTH` 250；`moonspider_spike` 的 `persists = false`，`save_in_foreign_childspawner` 只影响巢穴怎么存它。未知字段报错。Cluster_1 最新 Master 源与导入均为 20，Caves 均为 0。

### spider_warrior

`prefabs/spider.lua:783–811`（`create_warrior`）的活体以物品 ID `spider_warrior` 存取，字段与 `spider` 相同（`create_common`），生命上限为 `SPIDER_WARRIOR_HEALTH` 400；`halloweenmoonmutable` 不存档。未知字段报错。Cluster_1 最新 Master 源与导入均为 3，Caves 均为 3。

### deer

`prefabs/deer.lua` 的 `onsave` 写 `hasantler`（1–3）和 `migrating`（只写 `true`）；组件字段为 `health`（上限 `DEER_HEALTH` 700，缺省为满血）、`knownlocations`（只限 `herdoffset`，它是相对鹿群位置的偏移，只随地图镜像和缩放，不加平移）和 `timer`（只限 `growantler`，至多两天）。未知字段报错。Cluster_1 最新 Master 源与导入均为 11，Caves 均为 0。

`deer_red`、`deer_blue` 没有自己的 `OnSave`，组件字段为 `health`（上限 `DEER_GEMMED_HEALTH` 1500，缺省为满血）、`knownlocations`（只限 `keeperoffset`，同为偏移）、`timer`（只限 `deercast_cd`，至多 10 秒）和 `entitytracker`（只限 `keeper`，保留源 GUID；`klaus` 未导入，读档后没有主人）。未知字段报错。Cluster_1 的 Master 和 Caves 源与导入均为 0。

森林的 `persistdata.deerherding` 与 `persistdata.deerherdspawner` 写入 `world.systems` 的同名字段：前者是 `herdlocation`、可选的 `herdhomelocation`（世界坐标）、`grazetimer` 和 `isgrazing`；后者是 `_prevherdsummonday`、可选的 `_timetospawn`、`_timetomigrate`（剩余秒数）和 `_activedeer`（成员的 GUID 换成导入后的实体 ID，未导入的丢弃）。最新 Master 的鹿群有 5 名成员，全部接上。

### rook

`prefabs/rook.lua` 没有自己的 `OnSave`。导入器接受 `health`（上限 `ROOK_HEALTH` 900，缺省为满血）、`knownlocations`（只限 `home`）和 `followermemory`（`components/followermemory.lua` 的 `id`、可选 `char`、只在为真时写出的 `lost`）。未知字段报错。Cluster_1 最新 Master 源与导入均为 1，Caves 均为 0；`rook_nightmare` 的字段与上限相同，最新 Caves 源与导入均为 17，Master 均为 0。

### lavae

`prefabs/lavae.lua` 没有自己的 `OnSave`。导入器接受 `health`（上限 `LAVAE_HEALTH` 500，缺省为满血）、`timer`（只限 `selfdestruct`，最长 30 秒）和 `entitytracker`（只限 `mother`）。未知字段报错。Cluster_1 的 Master 与 Caves 源和导入均为 0；`lavae_pet` 未加入白名单。

### friendlyfruitfly

`prefabs/fruitfly.lua` 的 `friendlyfn` 没有自己的 `OnSave`。导入器只接受 `health`（上限为 `health.lua` 默认的 100，缺省为满血）。未知字段报错。Cluster_1 的 Master 与 Caves 源和导入均为 0。

### fruitflyfruit

`prefabs/fruitfly.lua` 的 `fruitfn` `OnSave` 只在果实死亡后写 `deadchild = true`，活着时不写该字段。导入器和运行时存档都接受：`deadchild`（只能为 `true`）、`leader`（`followers` 为源 GUID 列表，读档后由 `Leader:LoadPostPass` 找回友好果蝇），以及 `OnLoseChild` 添加的 `perishable`（必须 `paused = true`，`time` 不超过 `PERISH_FAST` 2880 秒，因为 `SetPerishTime` 之后没有 `StartPerishing`；运行时存档只在 `deadchild` 记录中接受它）。读档顺序与 `SetPersistData` 一致：`OnPreLoad` 先执行 `OnLoseChild`，再读腐烂计时。未知字段报错。Cluster_1 的 Master 与 Caves 源和导入均为 0。

### ruinsnightmare

`prefabs/nightmarecreature.lua` 没有 `OnSave`。导入器接受 `health`（上限 `TUNING.RUINSNIGHTMARE_HEALTH` 850，缺省为满血，0 报错）和 `knownlocations`（只允许 `home`），未知字段报错。`Cluster_65` 洞穴快照 `0000000152` 源与导入均为 2；最新的 Master 和 Caves 快照均为 0。同文件的 `crawlingnightmare`、`nightmarebeak` 未加入白名单。

### glommer

`prefabs/glommer.lua:49-57` 的 `OnSave` 写 `ShouldLeaveWorld`（未设置时为 nil，不进存档）。导入器另接受 `health`（上限为 `health.lua` 默认的 100，缺省为满血）和 `periodicspawner`（剩余秒数，不超过 `basetime + randtime` = 1920）。未知字段报错，`ShouldLeaveWorld` 必须是布尔值，项目存档写在 `components.ShouldLeaveWorld`。Cluster_1 最新 Master 源与导入均为 1，Caves 均为 0；`glommerflower`、`statueglommer` 未加入白名单。

### lunarthrall_plant

`prefabs/lunarthrall_plant.lua` 没有自己的 `OnSave`。导入器接受 `health`（上限 `LUNARTHRALL_PLANT_HEALTH` 1000，缺省为满血）、`timer`（只限 `targetswitched`，不超过 20 秒）、`freezable`（`extraresist` 不超过抗性 6 的 2.5 倍）和 `entitytracker`（只限 `targetplant`）。`targetplant` 的源 GUID 换成导入后的实体 ID；目标不在导入范围或未移植时去掉该引用，亮茄仍保留。未知字段报错。Cluster_1 最新 Master 源与导入均为 6（4 株有寄生目标，另 2 株的目标是未移植的 `berrybush_juicy`），Caves 均为 0。

### lordfruitfly、fruitfly

`prefabs/fruitfly.lua` 的 `fn` 和 `minifn`。果蝇王接受 `health`（上限 `LORDFRUITFLY_HEALTH` 1500）、`knownlocations`（只限 `home`，高 20 单位）和 `leader`（手下的 GUID，换成导入后的实体 ID）；果蝇只接受 `health`（上限 `FRUITFLY_HEALTH` 100）。生命缺省为满血，未知字段报错。源 `OnSave` 写不出 `hascausedhavoc`：它把表作为返回值，`EntityScript:GetPersistData` 当成引用列表处理。Cluster_1 的 Master 与 Caves 源和导入均为 0。

### bishop

`prefabs/bishop.lua` 没有自己的 `OnSave`，字段与 `rook` 相同：`health`（上限 `BISHOP_HEALTH` 900，缺省为满血）、`knownlocations`（只限 `home`）和 `followermemory`。未知字段报错。Cluster_1 最新 Master 源与导入均为 2，Caves 均为 0；`bishop_nightmare` 的字段与上限相同，最新 Caves 源与导入均为 22，Master 均为 0。

### knight

`prefabs/knight.lua` 没有自己的 `OnSave`，字段与 `rook` 相同：`health`（上限 `KNIGHT_HEALTH` 900，缺省为满血）、`knownlocations`（只限 `home`）和 `followermemory`。未知字段报错。Cluster_1 最新 Master 源与导入均为 1，Caves 均为 0；`knight_nightmare` 的字段与上限相同，最新 Caves 源与导入均为 16，Master 均为 0。`knight_yoth` 未加入白名单。

### shadowthrall_hands

`prefabs/shadowthrall_hands.lua` 与 `shadowthrall_horns` 相同，没有自己的 `OnSave`：`health`（上限 `SHADOWTHRALL_HANDS_HEALTH` 1000，缺省为满血）、`knownlocations`（只限 `spawnpoint`）和 `entitytracker`（只限 `horns`、`wings`）。未知字段报错。Cluster_1 最新 Master 与 Caves 的源与导入均为 0。

### shadowthrall_horns

`prefabs/shadowthrall_horns.lua` 没有自己的 `OnSave`：`health`（上限 `SHADOWTHRALL_HORNS_HEALTH` 1200，缺省为满血）、`knownlocations`（只限 `spawnpoint`）和 `entitytracker`（只限 `hands`、`wings`，GUID 在整个世界读入后解析；`shadowthrall_wings` 未移植，引用解析不到时忽略）。未知字段报错。Cluster_1 最新 Master 与 Caves 的源与导入均为 0。

### shadow_leech

`prefabs/shadow_leech.lua` 没有自己的 `OnSave`：`health`（上限 `SHADOW_LEECH_HEALTH` 100，缺省为满血）和 `entitytracker`（只限 `daywalker`，GUID 在整个世界读入后解析，读档后由 `OnLoadPostPass` 交还给末日行者；`daywalker` 未移植，引用解析不到时忽略）。未知字段报错。Cluster_1 最新 Master 与 Caves 的源与导入均为 0。

### hound、firehound、icehound、moonhound、mutatedhound、houndfire

`prefabs/hound.lua` 的 `OnSave` 写 `ispet`（只在为真时）和 `hedgeitem`。导入器另接受 `health`（上限 `HOUND_HEALTH`／`MOONHOUND_HEALTH` 150、`FIREHOUND_HEALTH`／`ICEHOUND_HEALTH`／`MUTATEDHOUND_HEALTH` 100，缺省为满血）、`eater.time_since_eat` 和 `entitytracker`（只限 `leader`、`moonbase`，GUID 在整个世界读入后解析）。未知字段报错。项目自己的存档另可带 `deathloothandler`（`level`、`loot`、`add_component_if_missing`），是猎犬死去到尸体生成之间的掉落物；导入器不接受它。Cluster_1 最新 Master 的 `hound` 源与导入均为 4，`firehound`、`icehound`、`moonhound`、`mutatedhound`、`houndfire` 均为 0；Caves 六者均为 0。较早的 Master 快照 `0000000329` 另含 1 只 `icehound`（生命 14），`0000000331` 另含 3 只 `mutatedhound`，源与导入一致。`houndfire` 没有存档字段（`burnable.lua` 不写 `OnSave`），只接受位置，出现任何字段都报错。

### houndcorpse

`prefabs/corpses.lua` 的 `OnSave` 写 `build_hash`、`bank_hash`、`meat`（不足 18 时）、`corpse_loot`，以及只在为真时写的 `is_reviving`、`nolunarmutate`、`no_destroy_on_burn`、`noburn`。原版的两个 hash 是引擎的数值；项目存档在同名字段里写名字，导入器把 bank 的 4270214308 转为 `hound`，build 只接受 `hound_ocean`。组件存档为 `timer`（`erode_timer`、`revive_timer`，后者最长 5 秒）、`entitytracker`（只限 `hound_home`）和 `savedscale`。月亮裂隙的字段（`is_gestalt_mutating`、虚影和座狼的追踪）和其他未知字段报错。Cluster_1 的 Master 与 Caves 源和导入均为 0。

### houndmound

`prefabs/houndmound.lua` 没有自己的 `OnSave`，组件存档为 `health`（上限 300）、`childspawner`（最多 3 只，没有应急子实体）、`worldsettingstimer`（`ChildSpawner_SpawnPeriod`、`ChildSpawner_RegenPeriod`）和 `lunarhailbuildup`。`childspawner.otherchildreninside` 记录巢内按原样保存的其他 prefab（变异猎犬）的数量。巢外的猎犬在整个世界读入后解析为导入的实体，未导入的忽略。未知字段报错。Cluster_1 最新 Master 的源与导入均为 10，Caves 均为 0。

### warg

`prefabs/warg.lua` 的普通座狼没有自己的存档字段。导入器接受 `health`（上限 `WARG_HEALTH` 1800，缺省为满血）、`leader.followers`（跟随者 GUID，在整个世界读入后解析）、`prophider`（埋伏时的 `hiding` 与 1–10 的 `counter`；旧存档的 `hidetime` 转为 `hiding`）和旧存档的 `looted`。未知字段报错。Cluster_1 的 Master 与 Caves 源和导入均为 0。

### warglet

`prefabs/warglet.lua` 的 `OnSave` 写 `max_hound_spawns`（剩余可召唤的猎犬数）；`OnPreLoad` 只在存档带 `reanimated` 时读取它，而座狼幼崽自己从不写该字段。导入器另接受 `health`（上限 `WARGLET_HEALTH` 600，缺省为满血）、`eater.time_since_eat`、`entitytracker`（只限 `leader`）和 `leader.followers`（跟随者 GUID，在整个世界读入后解析）。未知字段报错。Cluster_1 最新 Master 的源与导入均为 1（生命和 `max_hound_spawns`），Caves 均为 0。
