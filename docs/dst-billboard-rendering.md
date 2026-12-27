# DST Billboard 绘制顺序与墙朝向

开发约束见 [AGENTS.md](../AGENTS.md)。本文记录绘制规则的原因和墙资产的具体帧映射。

雨丝、水花、雪花最前层与积雪地表各自的顺序及材质约束见 [雨雪天气实现约束](dst-weather.md)。雪花使用独立的最终覆盖 Group；地面水花仍按本文的实体脚点规则排序。

## 动画实体的层次

玩家、猪王等动画实体的一帧通常包含多个 DST 元素。每个元素的二维变换烘焙到四边形顶点，所有元素合并为一个 `BufferGeometry`，通过索引与连续材质组保留源层顺序。

一个几何体不一定意味着一次 draw call：Three.js 每个几何体材质组发起一次调用，例如 Wilson 手持物品时可能同时使用角色基础 atlas 与 swap atlas。

蘑菇树直接使用动画包的 `createSharedArchiveSprite()`，prefab 按源 Lua 通过 `playOnce()` / `start()` 选择动作与后续待机。`instancedAnimations: ['idle_loop']` 将待机树交给 `InstancedArchiveSprites`，同外观的树共享合成图集和四边形，在实例属性中独立存储帧 UV、颜色、透明度和变换。受击、倒下、树桩和生长／开花过渡继续按动画帧、build、皮肤和符号配置复用 `FrameGeometryCache` 中的不可变合并几何；返回待机自动重新加入实例批次。燃烧消失的 `chop_burnt` 特效也使用共享入口。每棵树保留模型、随机播放进度、完成回调和交互组件；渲染隐藏的源帧仍用于精确 alpha 拾取和空间边界。单树移除退出批次并释放私有资源，共享帧、合成图集与批次由 `ArchiveSpriteAssets.dispose()` 统一释放。

桦树通过同一 `ArchiveSpriteAssets` 和 `preloadSharedArchiveSprite()` 复用三个大小的动画 bank、树干 build、四种叶色及雪层。`sway1_loop_*`、`sway2_loop_*` 和 `burnt_*` 参与实例化，砍树、生长、落叶、倒下及非循环树桩姿态使用共享的普通帧几何，循环状态恢复时自动回到批次。`ArchiveSprite.setSymbolOverride()` 在预载 build 之间切换／清除 `swap_leaves`，`setColour()` 同步实体私有材质和实例颜色，均保留当前动画进度与完成回调。外观与帧决定合成图集，树的颜色不参与缓存键；同外观 1 棵与 21 棵的浏览器验证均为深度、颜色各一次绘制，跨叶色或图集页会增加批次。积雪按原版 0.015 阈值切换，休眠时清理私有世界监听并通过 `ResidentSprite` 只卸载 visual，保留同一根节点、组件和逻辑树，整个森林销毁时再释放共享资源。调试命令、参数、支持 ID 和树木存档字段不变。

月亮洞穴水池（`grotto_pool.ts`）已由全局 `PrefabEntityManager` 管理：瀑布、月亮玻璃和雾气声明 `instancedAnimations: 'all'` 与 `staticBillboard`，由 display 的共享资源路径合批并保留各实体的随机播放进度；池面是 OnGround／`LAYER_BACKGROUND` 地面图，不进入直立实例批次。

`packages/animation/src/renderOrder.ts` 登记每个动画 sprite 最内层的 `visual` group，`setSpriteEntityRenderOrder()` 将实体顺序写到该 group。每帧按实际脚点的相机空间深度由远到近排序；若改用 sprite 中心或包围盒中心，高个实体会过早或过晚改变遮挡关系。

每个实体的顺序是它自己的排序键，只由它的脚点、相机和自身的层计算（`spriteRenderOrderKey()`），`updateSpriteRenderOrders()` 每帧把键写进各自登记的 `visual`，不做全局排名：Three 本来就按 group 的 `renderOrder` 数值排序透明物体，键无需连续。键的字典序为：`renderLayer`（背景 < 0 < 世界）→ 脚点相机空间深度，由远到近，按 `0.001` 量化以免浮点噪声改变重叠 sprite 的顺序 → 脚点相机空间 x，由左到右，同样量化，一排处于同一视线深度的墙因此顺序稳定，平移相机也不变 → `sortLayer`（默认 1）。共用脚点的部件靠 `sortLayer` 排在主体之前（0）或之后（2 及以上）：FX、着火建筑的火焰、建筑声明的效果都传入主体的脚点，而不是查找主体或依赖同一帧的排名，所以挂上 FX 的那一帧不论其他实体或相机是否变化都画在主体之后。键为不超过 2^26 的整数加 2^-26 步长的小数，都是精确的 double，取值 [1, 2^26 + 1)：在地皮和背景贴花的显式顺序（不超过 0）之后、天气覆盖层之前。不支持的层会抛错，不做截断。隐藏实体与由实例批次绘制的 sprite 不写键，保留原值；换皮或重载时 `registerSpriteRenderGroup()` 把旧 group 的键带给新 group。

源 `LAYER_BACKGROUND` 与几何朝向分别处理。温泉 `hotspring.lua` 只设置背景层和 sort order 2，没有 `SetOrientation(OnGround)`；温泉保留动画默认 billboard，活动时随相机四元数旋转，原始脚点、物理体和存档位置不变。实体排序条目的 `renderLayer` 默认为 0，温泉使用背景层 −1，先按层再按脚点深度排序，顺序仍写入登记的 `visual` group。背景层不会把贴图旋转为地面平面。

## 镜像部件与透明材质

DST 的镜像部件会反转三角形绕序。Three.js 的透明 `DoubleSide` 材质如果分背面与正面两次绘制，索引中保存的源层顺序就会被打散。曾出现的具体症状是猪王镜像左手被躯干遮住而消失。

合并动画 billboard 的透明双面材质设置 `forceSinglePass = true`，让两种朝向在同一 pass 中绘制。

共享 archive sprite 的烘焙帧复用 `matrixGate`：换帧更新几何，visual 与父节点矩阵未变化时跳过子树矩阵计算。缓存与空间索引观察共用矩阵入口，更新函数和缓存方法由实体共享，局部变换使用标量快照；visual 的局部变换（相机朝向、镜像、`refreshTransform`、`setGround`、显示高度）由写入方调用 `markDirty()`，它同时标脏外层实体根节点。`dynamicParent` 的 sprite（地面物品上的苍蝇、工厂 `SpriteController`）比较父节点世界矩阵版本。`updateSceneMatrices()` 为一次场景遍历划定比较范围，同一父节点的世界矩阵只比较一次；祖先再次进入矩阵更新时先使该结果失效，再更新其子树，范围外的显式查询始终检查当前矩阵。重新挂载切换祖先快照引用，最后一个使用者释放后恢复原矩阵方法；嵌套遍历和异常退出恢复原比较范围。

每个实体的根节点都是 `TransformRoot`（`packages/animation/src/transformRoot.ts`，由 `Transform` 创建），采用写入时标脏，`matrixAutoUpdate` 与 `matrixWorldAutoUpdate` 均为 false，只在结算时组合局部矩阵并重算子树。`PrefabDisplayGroup` 对所在场景调用 `retainEntityRootUpdates()`（多个 group 共享一份，最后一个释放时恢复普通遍历）：场景的矩阵更新不再逐个访问实体根节点，只结算自上次更新以来被标脏的根节点；标脏会沿祖先找到最外层根节点并登记到其父节点（场景）的待结算集合，结算中新产生的标脏在同一次更新内再结算（有轮数上限），带附加 FX 的根节点每次更新都结算，场景的其他子节点照常更新，场景自身世界矩阵变化时所有子节点更新一次。安装前已挂载的根节点在安装后的第一次更新中全部结算。显式查询（`updateWorldMatrix`）仍即时结算对应根节点。不在这种场景下的根节点沿用下述遍历行为；`ResidentSprite` 不再安装根节点 `matrixGate`，只在自己改动 visual 或 placeholder 时标脏根节点。干净的根节点在场景遍历中只比较父节点世界矩阵版本，然后直接返回，不进入子树；Three 会把 `force` 传给每个 `matrixAutoUpdate` 节点的子节点，所以祖先是否移动仍然靠父节点版本判断，不能看 `force`。根节点在以下情况变脏：`PrefabInstance.setPosition()`/`setScale()`/`setRotation()`、子树内任一 `matrixGate.markDirty()`（`faceCamera`、镜像、`refreshTransform`、`setGround`、sprite 挂载与卸载）、自身挂载与移除、直接子节点增删。只有子树内的标脏（如转向相机）而根节点世界矩阵未变时，不使子缓存失效。带多个直接子节点（附加 FX、符号跟随节点）的根节点每帧照常更新。子树内未标脏的写入不会被看到：实体的位置、旋转、缩放只能走 `Transform` 的方法（`position`、`scale` 对外只读），visual 的局部变换写入后必须调用所属 gate 的 `markDirty()` 或 `markTransformDirty()`；需要贴地的实体用 `sprite.setGround()` 声明，而不是旋转根节点。

## 实例化场景

实例化的分层 DST 图像先通过 `packages/animation/src/rgbaSpriteAtlas.ts` 预合成为 RGBA sprite atlas，实例共享纹理和单四边形几何体。直接实例化未合成的重叠部件仍会遇到层顺序问题。

源 build 中的 atlas 尺寸可能大于实际 `.tex`；裁切源图时需按归一化 UV 缩放，合成帧使用实际纹理密度并分页。一个 clip 的所有帧使用同一边界、原点与像素网格；逐帧裁切和取整会改变采样相位及四边形缩放，使静止的树干部件抖动。

如果使用实例化 billboard 森林，单个 draw call 无法把各树实例与动态透明角色逐个交错排序。对应绘制顺序为：

1. Alpha test 深度预渲染：`colorWrite = false`、`depthWrite = true`。
2. 地皮等背景透明层。
3. 森林透明颜色 pass：`depthWrite = false`，在动态角色之前提交。
4. 动态角色按各自脚点的深度排序绘制。

批次父 Group 保持默认 `renderOrder = 0`，颜色 mesh 使用 `renderOrder = -0.4`，排在地皮 mesh（−2～−0.5）之后。Three 先比较 Group 的顺序，再比较 mesh 的顺序；把批次 Group 设为负值会让颜色 pass 早于不写深度的地皮，树便会被地皮覆盖。批次内部实例仍按脚点深度从远到近排列。

实例批次的深度 mesh 不透明、写深度，先于所有透明物体绘制。挂在实例化主体上的 FX（燃烧物品与树的火焰）是普通 billboard，与主体同脚点、同朝向，处在同一平面：排序键让它画在主体之后，但两者深度只差两条顶点路径（实例矩阵与烘焙顶点）的 float32 舍入，深度测试会随相机朝向时过时不过，火焰被主体不透明处挡掉。`FxAttachments` 因此为画在主体之后的效果（`sortLayer > 1`）声明 `setDepthOffset(true)`，存于 sprite json，重载后由 display 重新应用；`SpriteFrameRenderer` 用该实体的私有材质副本绘制，`polygonOffsetUnits = -4`（因子 0：同朝向 billboard 斜率相同），共享源材质不变，主体改透明度或染色后同步副本。偏移只有几个深度单位，不会让效果越过真正在它前面的物体。由实例批次绘制的效果（`fire.lua` 的火焰，`instancedAnimations: 'all'`）用 `InstancedSprite.setDepthOffset` 进入同一图集页的偏移批次：深度与颜色材质同样 `polygonOffsetUnits = -4`，`renderOrder` 排在普通实例批次之后（颜色 -.39、深度 -.395），所以画在主体的实例之后，仍在普通 billboard 之前；声明 `setDepthOffset` 的其他实例化 prefab（如猪王的 `SetFinalOffset(1)`）也走偏移批次。关掉偏移后实例回到普通批次。所有批次都画在普通 billboard 之前，所以 `FxAttachments` 只让非合成效果在主体本身由批次绘制时进入批次（`setInstancedWhile`，按主体上一帧是否合批，每次更新检查）：主体没有合批（建筑等）或暂时离开批次（一次性动画、运行时覆盖）时，效果也作为自己的 billboard 绘制，仍按排序键画在主体之后。

`InstancedArchiveSprites` 保留每个实体的世界包围球与视锥测试结果。visual 的世界矩阵或帧边界变化时重算包围球；相机投影、视图矩阵或坐标系变化时重新测试视锥。绘制条目、页成员数组与排序结果跨帧复用，只在脚点排序键或成员变化时重排，脚点可独立于 visual 移动。祖先的场景归属、显隐与光照覆盖每次 pass 按节点采样一次，兼容直接赋值与重新挂载。各槽位通过变换和外观版本跳过未变属性，固定边界的动画换帧只写 UV；增删成员、跨页、隐藏后复用批次时仍核对槽位身份。属性上传合并实际变化的 Float32 区间，并保留 WebGL 尚未消费的更新。

批次与普通 billboard 的先后由 `ScenePainter`（`scenePainter.ts`）决定。按脚点键由远到近逐个处理精灵和普通 billboard，每个批次和 billboard 按绘制先后得到一个序号；屏幕划成 32×32 格，每格记下覆盖它的最晚序号。精灵可以并入同页的最近一个批次（画在该批次靠前的位置），条件是它覆盖的格子里没有更晚的序号，即两者之间画的东西都不与它重叠，画面与在它自己的键上绘制相同；否则另起一个批次。这是 Unity 画布合批的贪心分层，求最少批次在一般情况下是 NP 难问题。实例精灵的屏幕框由 `SpriteCameraView.screenBounds` 计算：面向相机的 billboard 由脚点投影和整段剪辑的帧矩形精确得出，其他精灵取包围球的投影；普通 billboard 在排序时取其 group 内可见 mesh 包围盒 8 个角的投影，完全在视锥外的不参与。相机移动、精灵或 billboard 覆盖的格子变化时重新分组，否则沿用上一帧的分组。

森林颜色 pass 写深度会让共面的 DST 层发生 z-fighting，表现为相机移动时闪烁。此方案用于蘑菇树、月树和桦树的循环动画实例；普通动画实体仍按实体脚点排序。

## 墙的源码与朝向

源 `databundles/scripts_unpacked/scripts/prefabs/walls.lua` 调用 `Transform:SetEightFaced()`，放置时只移动位置，因此墙保持世界旋转 `0`，通过选择不同 art facing 表现朝向。

动画的 `facing` 字节是 `scripts/constants.lua` 中 `FACING_*` 值的位掩码。引擎按 `Transform:GetRotation() + TheCamera:GetHeading()` 匹配；参考 `components/placer.lua` 的“rotate against the camera”和 `prefabs/daywalker.lua` 的 `dir1 + camdir`。墙的旋转为 `0`，所以实际只由相机 heading 决定。

`anim/wall.zip` 的具体映射如下：

| facing 掩码 | 源方向 | build 图片 | `half` 姿态使用的图片 |
| --- | --- | --- | --- |
| `15` | RIGHT / UP / LEFT / DOWN | `wall_segment-10` 到 `wall_segment-16` | 正面 `wall_segment-14` |
| `240` | UPRIGHT / UPLEFT / DOWNRIGHT / DOWNLEFT | `wall_segment-0` 到 `wall_segment-7` | 斜侧面 `wall_segment-4` |
| `255` | 所有方向 | 墙物品的 `idle` | 地面物品姿态，独立于建造后的 `half` |

相机 heading 为 `2n × 45°` 时显示正面，`(2n + 1) × 45°` 时显示斜侧面。新增 facing 时需要从同一动画中选取对应帧，不能混用不同姿态。

## 八向动画实体：栅栏

`prefabs/fence.lua` 同样调用 `Transform:SetEightFaced()`，但与墙不同，它的 `rotation` 不为 `0`：放置器按 `MakePlacer(..., fixedcameraoffset = 0, "eight")` 把旋转设为 `-TheCamera:GetHeading()`（`components/placer.lua`，无 `nearestangle`），所以放置时栅栏总是正对相机。显示 facing 由 `rotation + heading` 决定，`packages/animation/src/facing.ts` 的 `facingFromRotation(rotation, heading)` 按 45° 取扇区。约定如下：旋转 `R` 的 inst 朝向 `(cos R, -sin R)`（Lua 中常见的 `Vector3(cos θ, 0, -sin θ)`）。本项目的场景把 DST 的 Z 取反，镜头右向量是 `(sin h, -cos h)`（`followcamera.ts` 的 `RightVecForHeading`），与 `followcamera.lua` 的相反，屏幕向上仍为 `(-cos h, -sin h)`，因此 `a = R + h` 时屏幕方向为 `(sin a, -cos a)`：`a = 0` 面朝相机（DOWN），`a = 90` 为 RIGHT，`a = 180` 为 UP，`a = 270` 为 LEFT，对角依次为 DOWNRIGHT（45）、UPRIGHT（135）、UPLEFT（225）、DOWNLEFT（315）。二向、四向、六向用同一投影。平放在地面（`OnGround`）的八向画面固定在世界里，选帧方向相反，由 `groundFacing` 处理。

`anim/fence.zip` 与 `anim/fence_thin.zip` 的 `idle` / `hit` 为多 facing clip：DOWN=`8`、UP=`2`（数据内已含 `-1` 水平翻转）、左右共用=`5`、两个上斜向共用=`48`、两个下斜向共用=`192`。`ArchiveSprite.setFacing()` 在同名 clip 中选掩码包含该 facing 的一个；若 clip 同时列出某个 facing 与其左右镜像（如 `5`），按右向创作，面向左侧时对 `visual` 水平镜像（`selectsFacing()`）。这一镜像约定来自对引擎行为的推断，原版引擎代码不可见，数据中只有 UP 的 clip 自带翻转矩阵。

`CalcRotationEnum` 的奇偶决定使用哪个 bank：偶数用窄的 `fence_thin`（动画在 `fence_thin.zip`，build 仍为 `fence.zip`），奇数用宽的 `fence`。预览和已放置的栅栏一样，只绘制当前 bank 的共享 archive；相机旋转跨过奇偶时 `SetOrientation` 的 `SetBank` 由 archive sprite 的 `setArtSource` 切换，实体身份不变，仍由共享批次绘制。预览使用 `PLACER_ARCHIVE_OPTIONS` 的私有材质副本（`options.opacity`）呈现 65% 不透明，不修改资源缓存里共享的材质；放置时 `ondeploywall` 生成新栅栏，预览随之释放。已放置栅栏的实体由共享的 `PrefabEntityManager` 生成并持有，预览实体由 `BuildingPlacer` 持有；换肤只写实体的 `skinId`，由 display 按声明的皮肤源重新穿上。

## 墙的 archive sprite

墙按 `walls.lua` 声明 `SetBank(bank)`（`wall_dreadstone` 用自己的 bank，其余为 `wall.zip` 的 `wall`）、`SetBuild("wall_"..data.name)`，健康动画（`fullA`…`broken` 及其 `_hit`）直接 `PlayAnimation`。`Transform:SetEightFaced()` 对应 `sprite.setFacingRotation(0)`：`src/camera.ts` 的世界相机朝向只在 heading 跨过 45° 扇区时写入，`PrefabDisplay` 据此对已建墙和预览调用 `setFacing()`，archive sprite 按 clip 的 `facing` 掩码选同名 clip（`15` 为正面、`240` 为斜侧面），不重建 sprite。所有健康动画都是停在末帧的单次动画，`instancedAnimations: 'all'` 由共享批次绘制；`wall_dreadstone` 的 `wall_segment_red` 与 `wall_segment_base` 同在动画帧中，按源图层叠放；`wall_segment_red` 的 `SetSymbolLightOverride` 写在 `assets.symbolLightOverrides`，带发光部件的外观改由部件表合批。草墙的 `SetMultColour(.9, .9, .9)` 需要私有材质副本（`assetOptions.colour`）。预览用 `PlacerArt` 的同一 archive，`PLACER_ARCHIVE_OPTIONS` 半透明。

## 地皮与洞穴崖壁 falloff

`falloffdefs.lua` 的普通陆地规则由 `TurfMap.rebuildFalloff()` 生成边面；贴图保持源路径 `levels/tiles/falloff.tex` / `.xml`，源图集有六个方形单元。Lua 最终调用原生 `Map:AddFalloffTexture`，没有提供顶点、高度或随机选图算法。当前视觉尺寸对照 `public/saves/Cluster_1/Snipaste_2026-10-17_20-14-39.png` 校准：一个图集单元覆盖连续两格边界，高度四格；相邻两格共享同一纹理变体和连续 UV，负坐标同样连续，底部从高度比例 0.35 起渐隐至透明。它们是 Web 版视觉校准参数，不声称来自 Lua 的数值。

地皮仍按源地皮层混合，崖壁颜色在地皮之后、积雪与动态角色之前绘制，颜色 pass 均不写深度。`GroundDepthPrepass` 为每个地皮／崖壁颜色 Mesh 添加一个借用同一几何体的 opaque 深度 Mesh：`colorWrite=false`、`depthWrite=true`、alpha-test 0.98，仅实心部分建立遮挡，保留软边缘的颜色混合。深度材质复用地皮 atlas 的 onBeforeCompile 和纹理，不能只用噪声图计算 alpha。地皮重建时两个 pass 同步更换几何体；几何体与纹理由原持有者释放，深度 pass 只释放自己的材质。

一个合并的透明 Mesh 不会自动排序内部崖壁面。`sortGroundFalloffGeometry` 根据 model-view 矩阵对等高边面的中心深度由远到近排序，仅更新索引，不重建顶点、不拆成逐面 Mesh；相机矩阵未变化时复用结果。实心深度与软边排序分别处理，不能用一个固定 renderOrder 替代空间遮挡。代表性浏览器验证会反转整组输入边面并旋转相机，比较实际 WebGL 像素；单位测试覆盖跨负坐标纹理连续性、索引更新与几何体／材质的所有权。

动画循环只循环时间轴，不对 build 的子图编号取模。子图只在 `index <= frame < index + duration` 的范围内有效，空白子图或缺失编号保持不可见；共享 archive sprite 同样跳过已知符号的缺失编号，缺失整个符号仍报告资源错误。桦树 `tree_leaf_green_build` 的 `swap_leaves` 只有 0～16 号子图，`sway1_loop_tall` 中 17～19 号插槽必须隐藏，不能回绕到 0～2 号，否则多画三层树叶并出现切半拼接。洞穴池塘也沿用同一空白插槽规则。调试命令、参数及支持的 prefab/item ID 不变。

植物实例批次只退出普通 billboard 排序，不表示实体被隐藏。通用放置查询通过 `isSpriteEntityVisible()` 判断根节点及 visual 的可见性，保留实例化花朵等实体的种植间距；普通绘制排序继续使用 `isSpriteEntityRendered()` 排除 instance proxy。
