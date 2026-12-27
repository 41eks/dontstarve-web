# 实体阴影：DynamicShadow

DST 实体脚下的椭圆阴影是引擎组件 `DynamicShadow`。Lua 只调用 `entity:AddDynamicShadow()`、`SetSize(width, height)` 和 `Enable(bool)`，画法在 C++ 里，本文的结论取自对 `dontstarve_steam_x64.exe`（bin64）的反汇编。

移植位置：

| 部分 | TS |
| --- | --- |
| 组件 | `packages/prefab/src/dynamicShadow.ts`；`inst.AddDynamicShadow()`、`inst.DynamicShadow` |
| 状态 | sprite json 的 `shadow`（`width`、`height` 为 DST 单位，`enabled`），没有别的副本 |
| 登记 | `packages/display/src/prefabDisplay.ts` 在实体活动且可见时登记 |
| 绘制 | `packages/display/src/dynamicShadow.ts` 的 `DynamicShadows`，由 `src/scene.ts` 创建 |

## 组件

- `SetSize`：绑定 `0x1400749c0` → `0x14008cfe0`，写组件偏移 `0x20`（宽）和 `0x24`（高）。
- `Enable`：绑定 `0x140074a20` → `0x14008d010`，写偏移 `0x28`。
- 构造函数 `0x14002d9f0`：大小为 0×0，`enabled` 为真。只调用 `AddDynamicShadow` 的实体因此没有可见的阴影。
- `EntityScript:RemoveFromScene`／`ReturnToScene`（`entityscript.lua`）分别调用 `Enable(false)`／`Enable(true)`。

## 绘制

`main.lua:452` 的 `ShadowManager:SetTexture("images/shadow.tex")` 指定贴图：128×128、DXT5、纯黑，alpha 最大 102/255。`ShadowRenderer`（虚表 `0x140524360`，构造函数 `0x14008dc40`）用 `shaders/splat.ksh` 把所有阴影画成一批。该着色器只把颜色乘以光照贴图；贴图是黑色，光照不改变结果，所以 TS 不采样光照。

图层是 `LAYER_WORLD_BACKGROUND`（5）：在地面、地皮覆盖物和 `LAYER_BACKGROUND` 之上，在 `LAYER_WORLD`（6）的所有实体之下。

顶点由 `0x14008d510` 和 `0x14008d180` 生成：

- 未启用，或实体被 `Hide()`（实体字节 `0x1b4`，由 `0x14010a8c0` 写）时跳过。`Hide()` 因此同时隐藏阴影，与它成对的 `Enable` 不改变画面。
- 中心取实体世界坐标的 x、z，y 恒为 0。飞起或下落的实体，阴影留在地面。
- 四角为 ±宽/2、±高/2，按相机朝向加 90° 旋转：宽沿屏幕水平方向，高沿远离相机的方向。实体自身的朝向和缩放都不影响阴影。
- UV 依次为 (−宽, −高) = (1, 0)、(+宽, −高) = (1, 1)、(+宽, +高) = (0, 1)、(−宽, +高) = (0, 0)。项目解码 KTEX 时翻转了 v，TS 的 v 与此相反。
