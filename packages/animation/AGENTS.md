# Animation package instructions

适用于 `packages/animation`：sprite／controller、resident、atlas 合成与合批渲染。

## Shared resources and entity state

- 共享缓存：同一 manager／资源生命周期内的实体，动画美术（墙体在内）只走 shared archive 路径，必须复用同一个 `ArchiveSpriteAssets`（逐实体的 animated sprite factory 和静态图片工厂已删除，不再新增）。不得逐实体或每次唤醒时创建资源缓存、共享源材质或帧几何缓存；实体独立颜色／透明度所需的私有材质副本由动画实现管理。
- 独立实体状态：各实体独立维护模型位置、播放进度、完成回调和私有外观状态，通过 sprite／控制器接口修改；不得直接修改或释放共享帧的顶点、UV、索引、几何体、源材质或纹理。

## Sprite style

- 整个 sprite 的颜色类状态只存在 `SpriteStyle` 中，不在材质、实例或 renderer 上另存一份。新增字段时在 `SpriteStyleValues` 声明，并在 `MESH_STYLE`（`spriteDressing.ts`）和 `BATCH_STYLE`（`instancedSpriteBatches.ts`）各加一行；缺一行不能通过类型检查。批次不支持的字段写 `drawable`，不在 setter 里另加判断。
- 两条路径的片元效果写在 `styleFragment()` 一处，只由参数区分 uniform 和 varying。

## Billboard drawing order and wall facing

- Sort animated billboards as whole entities each frame, far to near by camera-space depth of the actual ground-contact/foot point, never the sprite or bounding-box center.
- Merge each animated frame's parts into one `BufferGeometry`, baking their 2D transforms into vertices and preserving DST layer order through indices and consecutive material groups. Do not restore one mesh per body part or assume a multi-material frame is one draw call.
- Apply entity order to the innermost registered `visual` group; do not rely on `scene.add()` order or globally colliding per-part `renderOrder` values.
- Set `forceSinglePass = true` on transparent `DoubleSide` materials used by merged billboards to preserve layer order for mirrored parts.
- Instanced scenery draws each appearance either from frames precomposed through `packages/animation/src/rgbaSpriteAtlas.ts` (instances share the page and a single quad) or, when composing would take `PART_TABLE_COMPOSED_BYTES` or more, from a part table (`instancedPartTable.ts`) sampling the build atlases directly. `InstancedSpriteAtlases` makes that choice; prefabs and display do not pick a path, and per-entity overlapping part geometry is not added to the instanced pass.
- 图集合成统一走现有 GPU 合成与 CPU 回退入口；运行中的首次外观准备须按帧预算推进，不得在 prefab 或逐实体绘制中增加同步整段合成。预算需包含帧解析与布局，单次不可拆的上传等操作应单独测量；加载预热和测试 `flush()` 可显式完成全部任务。实现与待优化项见 [GPU atlas composition](../../docs/dst-gpu-atlas-composition.md)。
- 借鉴 Spine 的 sprite 合批时，保留源图层顺序，只合并连续且贴图／混合状态兼容的部件；临时动态缓冲按容量复用，仅提交有效绘制及更新区间，保留尚未消费的更新。不得为缓冲复用改写不可变共享帧，或直接套用 Spine 的颜色空间、预乘 alpha 与深度配置；合成输出必须兼容本项目的 `dstLighting` 和深度预通道。
- 排除离屏合成的绘制统计时，只恢复 calls／triangles／lines／points，不得回退 Three.js 的 `renderer.info.render.frame`；该内部帧编号参与可复用 geometry 的上传判定，回退会使动画后续帧跳过上传。
- For instanced billboard forests, use an alpha-tested, color-disabled depth prepass (`colorWrite = false`, `depthWrite = true`) followed by a transparent color pass (`depthWrite = false`) before dynamic characters. Do not write depth in the forest color pass.
- Walls remain at world rotation `0` and switch eight-faced art using the source facing masks and camera heading. Pair equivalent frames from the same animation across facings.
- See [rendering rationale, wall masks, and frame examples](../../docs/dst-billboard-rendering.md).

## Resident transform ownership

- `ResidentSprite` 接收并复用调用方提供的根节点；不得另建实体根节点或在卸载时重置其 transform。释放 resident 时移除其 visual、placeholder 与订阅，保留实体 transform。相机朝向只作用在 visual：resident 只保存并应用 display 给出的根节点局部旋转，不查询世界朝向，也不逐帧计算。
- 共享批次里的 billboard 上传不含相机旋转的放置（`placeSprite`：脚点原点、去掉根节点世界旋转的线性部分和 visual 缩放），相机世界旋转作为批次的 uniform 每次渲染写一次，由顶点着色器插入；相机转动不重写实例数据，剔除包围球按绕原点任意旋转取，只在放置变化时重建。visual 自身有偏移或旋转的（如平铺地面）仍按其世界矩阵上传。
