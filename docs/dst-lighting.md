# 《饥荒联机版》灯光原理

本文总结《饥荒联机版》（DST）地表世界的环境灯光机制，以及当前项目对这套机制的实现方式。结论来自以下 Lua 源码：

- `scripts/components/ambientlighting.lua`
- `scripts/components/weather.lua`
- `scripts/components/colourcube.lua`
- `scripts/postprocesseffects.lua`
- `scripts/prefabs/forest.lua`
- `scripts/main.lua`

## 总体结论

DST 的昼夜照明并不是通过一个会移动的太阳方向光实现的。地表的主要视觉效果由两层组成：

1. **全局环境光**：根据白天、黄昏、夜晚、季节、月相和天气计算一个 RGB 乘色。
2. **Colour Cube 后处理**：使用季节和时段对应的颜色查找表（LUT），通过全屏 shader 对最终画面调色。

火把、营火和发光生物等局部光源使用实体上的 `Light` 组件，属于另一套局部光照机制，不负责世界整体的昼夜颜色。

整体渲染关系可以概括为：

```text
昼夜阶段 + 季节 + 月相
          │
          ▼
    选择环境光 RGB ────── 天气亮度
          │                  │
          └────── 相乘 ──────┘
                    │
                    ▼
          设置世界全局环境颜色
                    │
                    ▼
       渲染地面、角色、建筑和局部光源
                    │
                    ▼
       使用季节 Colour Cube 全屏调色
                    │
                    ▼
                 最终画面
```

## 全局环境光

`ambientlighting.lua` 保存当前时段、季节、月相、天气亮度和夜视状态，并把计算后的颜色交给引擎：

```lua
TheSim:SetAmbientColour(r, g, b)
TheSim:SetVisualAmbientColour(r, g, b)
```

其中维护了两套颜色：

- `realcolour`：实际世界环境亮度，也供 `LightWatcher` 等游戏逻辑使用。
- `overridecolour`：玩家最终看到的环境颜色，可以被夜视等玩家视觉效果覆盖。

正常状态下两套颜色相同。专用服务器仍会创建 `ambientlighting`，因为服务端的光照判定需要它；纯视觉的 `colourcube` 则只在客户端创建。

### 昼夜颜色

普通季节使用以下环境颜色：

| 阶段 | RGB（0～255） | 归一化 RGB | 过渡时间 |
|---|---:|---:|---:|
| 白天 | `(255, 230, 158)` | `(1.000, 0.902, 0.620)` | 4 秒 |
| 黄昏 | `(150, 150, 150)` | `(0.588, 0.588, 0.588)` | 6 秒 |
| 夜晚 | `(0, 0, 0)` | `(0, 0, 0)` | 8 秒 |

春季单独覆盖了白天和黄昏颜色：

| 阶段 | RGB（0～255） | 特征 |
|---|---:|---|
| 春季白天 | `(255, 244, 213)` | 比普通白天更白、更柔和 |
| 春季黄昏 | `(171, 146, 147)` | 带淡红紫色 |

因此 DST 白天常见的暖黄色并不是来自太阳光的色温，而是整个世界统一乘上的环境颜色。

### 满月、洞穴和夜视

特殊状态会覆盖普通昼夜颜色：

| 状态 | RGB（0～255） | 过渡时间 |
|---|---:|---:|
| 满月 | `(84, 122, 156)` | 8 秒 |
| 洞穴默认环境 | `(0, 0, 0)` | 2 秒 |
| 夜视白天/夜晚 | `(200, 200, 200)` | 对应阶段时间 |
| 夜视黄昏 | `(120, 120, 120)` | 6 秒 |

满月使用偏蓝的环境色。洞穴的全局环境光为黑色，可见区域主要依赖洞穴光源及其他视觉覆盖。夜视不会简单地添加一盏灯，而是切换玩家使用的视觉环境颜色，并可进一步覆盖 Colour Cube。

### 颜色过渡

阶段变化时，组件记录起始颜色、目标颜色和剩余时间，每帧执行线性插值：

```text
current = from × (1 - t) + to × t
```

进入白天、黄昏和夜晚分别使用 4、6、8 秒，避免昼夜边界发生瞬间跳色。闪电等屏幕闪光会暂时接管环境颜色，保持数帧后再用约 0.5 秒恢复到当前阶段颜色。

## 天气如何影响亮度

天气组件不会另建一套天空灯，而是计算一个 `light` 系数，再由环境光组件乘到 RGB 上：

```text
最终环境光 = 阶段环境颜色 × weatherLight
```

白天允许的最大变暗范围如下：

| 季节 | 动态范围 `D` | 最低亮度 `1 - D` |
|---|---:|---:|
| 秋季 | 0.40 | 0.60 |
| 冬季 | 0.05 | 0.95 |
| 春季 | 0.40 | 0.60 |
| 夏季 | 0.30 | 0.70 |

黄昏和夜晚使用另一组范围：

| 季节 | 动态范围 `D` | 最低亮度 `1 - D` |
|---|---:|---:|
| 秋季 | 0.25 | 0.75 |
| 冬季 | 0 | 1.00 |
| 春季 | 0.25 | 0.75 |
| 夏季 | 0.20 | 0.80 |

动态天气下，源码先根据世界湿度求出归一化的剩余晴朗程度 `p`。降水已经开始时，还会应用二次缓动：

```text
p = p²
weatherLight = p × D + 1 - D
```

因此降水增强时画面不会线性变暗，而是更快趋近该季节允许的最低亮度。下雪时采用冬季动态范围，所以雪天仍然很明亮。

例如秋季暴雨白天达到最暗状态时：

```text
(1.000, 0.902, 0.620) × 0.60
= (0.600, 0.541, 0.372)
```

## Colour Cube 调色

环境光决定全局明暗和基础色调，Colour Cube 则负责最终画面的颜色风格。它是一张把输入 RGB 映射到输出 RGB 的三维颜色查找表，在 DST 中以横向展开的二维 `.tex` 纹理保存。

地表各季节使用的 LUT 如下：

| 季节 | 白天 | 黄昏 | 夜晚 |
|---|---|---|---|
| 秋季 | `day05_cc.tex` | `dusk03_cc.tex` | `night03_cc.tex` |
| 冬季 | `snow_cc.tex` | `snowdusk_cc.tex` | `night04_cc.tex` |
| 春季 | `spring_day_cc.tex` | `spring_dusk_cc.tex` | `spring_dusk_cc.tex` |
| 夏季 | `summer_day_cc.tex` | `summer_dusk_cc.tex` | `summer_night_cc.tex` |
| 满月 | `purple_moon_cc.tex` | `purple_moon_cc.tex` | `purple_moon_cc.tex` |

春季夜晚有意复用春季黄昏 LUT。阶段 LUT 的混合时间仍为白天 4 秒、黄昏 6 秒、夜晚和满月 8 秒；季节切换使用 10 秒。

### Shader 调用链

客户端启动时，`main.lua` 创建 `PostProcessor`，然后调用 `BuildColourCubeShader()`。`postprocesseffects.lua` 明确注册了两个 shader：

```text
shaders/combine_colour_cubes.ksh
shaders/postprocess_colourcube.ksh
```

前者组合和插值多张 Colour Cube，后者把结果应用到完整画面。Colour Cube 系统有三个通道：

| 通道 | 用途 |
|---:|---|
| 0 | 环境、季节和昼夜 LUT |
| 1 | 理智值降低时的疯狂视觉 LUT |
| 2 | 启蒙值、月亮风暴等月亮视觉 LUT |

Lua 通过纹理采样器传入源 LUT 和目标 LUT，并通过 uniform 设置混合比例。实际逐像素采样发生在 `.ksh` shader 中。

`scripts_unpacked` 只包含 Lua 调用和 shader 文件名。实际 `.ksh` 位于源资源的 `databundles/shaders.zip` 中；这些文件带有二进制元数据，但内部保留了可读的 GLSL 源码。Lua 和 shader 可以说明环境色、调色及光照采样方式，但仍不包含 Klei 引擎侧的全部参数计算和渲染调度代码。

## 局部光源与环境光的区别

局部光源的完整源码分析见 [DST 局部光源实现：火把、衰减与光照贴图](dst-local-lighting.md)，包括 `torch.lua` 的生命周期、`lighting.ksh` 的衰减公式及地面和角色的采样代码。

火把、营火、灯笼和发光生物等预制体通常会执行：

```lua
inst.entity:AddLight()
inst.Light:SetColour(r, g, b)
inst.Light:SetRadius(radius)
inst.Light:SetFalloff(falloff)
inst.Light:SetIntensity(intensity)
```

它们具有世界坐标、半径、衰减和强度，只影响附近区域。昼夜环境光则没有位置、方向或半径，统一作用于整个画面和世界亮度判定。

这意味着：

- 白天不是一盏覆盖全地图的点光源。
- Lua 中没有为白天配置太阳位置或方向。
- 角色脚下常见的椭圆阴影主要是独立阴影贴图，不等于太阳实时投影。
- 局部光源可以叠加在当前环境光之上。

## 当前项目中的实现

当前项目在 `packages/display` 中实现了对应机制，入口是 [`worldLighting.ts`](../packages/display/src/worldLighting.ts) 的 `DstLightingRenderer`，按职责分为：

- [`ambientLighting.ts`](../packages/display/src/ambientLighting.ts)：`ambientlighting.lua` 的环境色目标与过渡，乘以绑定的天气亮度（`weathertick` 的 `light`）。按 Lua 分为 `_realcolour` 与 `_overridecolour` 两套：`lit`（真实颜色）供 `sampleLightLevel()` 判定明暗，`visual`（`SetVisualAmbientColour`）用于绘制。`nightVision` 为真时视觉颜色改用 `NIGHTVISION_COLOURS`（白天、夜晚和满月 200／255，黄昏 120／255），切换在 0.25 秒内完成；真实颜色不变，所以戴鼹鼠帽看清黑夜，不会把黑暗当作有光。
- [`colourCube.ts`](../packages/display/src/colourCube.ts)：`colourcube.lua` 的 cube 选择（季节、时段、`ccoverrides` 覆盖表）、理智强度与畸变、过渡；覆盖表变化按 `DEFAULT_BLEND_TIME` 0.25 秒混合，cube 层、混合进度和理智强度都是 signal／memo，值不变不通知。覆盖表来自玩家的 `playervision` 组件（`packages/componets/src/playervision.ts`）：鬼魂用 `GHOSTVISION_COLOURCUBES`，装备带 `nightvision` 标签的物品（鼹鼠帽）时用 `NIGHTVISION_COLOURCUBES`（白天和满月 `mole_vision_off_cc.tex`，黄昏和夜晚 `mole_vision_on_cc.tex`），鬼魂优先。
- [`colourCubeAssets.ts`](../packages/display/src/colourCubeAssets.ts)：LUT 的加载、解码与释放；创建时预载 `playervision` 覆盖表里的 cube。
- [`lightingPipeline.ts`](../packages/display/src/lightingPipeline.ts)：光照贴图、世界画面、跟随上述信号的 render effect 烘焙 cube（输入变化才烘焙）、调色与畸变 shader、预热与释放。世界直接画到画布：Three.js 只在画布上按 `outputColorSpace`（sRGB）逐片段输出显示色彩，半透明美术（蛛网、粒子、精灵边缘）因此与 DST 一样在显示色彩上混合；画完后用 `copyFramebufferToTexture` 拷进 `FramebufferTexture`，调色与畸变 shader 直接读取这张显示色彩纹理（不再做 OETF）并写回画布。不透明像素与先画进线性离屏目标、再统一编码的旧流程逐位一致，只有混合结果不同。
- [`localLighting.ts`](../packages/display/src/localLighting.ts)：局部光照贴图，以及纯 CPU 的 `sampleLightLevel()`。

天气亮度由 `Weather.light`（`weather.lua` `CalculateLight`）派生，地表场景用 `bindWeatherLight()` 绑定；洞穴不绑定（`caveweather.lua` 的 `light` 恒为 1）。应用层只负责创建、每帧调用和场景释放。主要机制：

- 使用 DST 原始环境颜色和过渡时间。
- 使用世界 XZ 光照贴图统一影响地面和 `MeshBasicMaterial` 精灵，包含环境光及估计参数的火把局部光源。
- 从 `public/dst/data/images/colour_cubes/` 加载原始季节 LUT。
- 在 shader 中对横向展开的 32×32×32 Colour Cube 做三线性采样。
- 支持四季、白天、黄昏、夜晚、满月以及按湿度进度变暗的天气亮度。
- 世界按 [`src/tuning.ts`](../src/tuning.ts) 移植的 `tuning.lua` 默认周期自动切换：每段 30 秒，一天 16 段（480 秒），白天 10 段（300 秒）、黄昏 4 段（120 秒）、夜晚 2 段（60 秒）。`cycles` 表示已完成的天数，从 0 开始。
- 使用存档的 `world.elapsedSeconds` 恢复周期，首次渲染直接使用对应时段的环境色和 LUT；之后时段切换使用 4／6／8 秒过渡。季节取存档的 `world.systems.season.name`，缺省为春季。这里使用 `tuning.lua` 的默认昼夜分配，尚未接入 `components/seasons.lua` 的季节段数调整。
- `DstLightingRenderer` 在 LUT 加载完成后用 `createEffect` 读取 `packages/signals` 的 `clockstate.get()`、`seasonstate.get()`、`moonphasestate.get()`，自动追踪依赖并在微任务中合并变化；加载期间发生的变化也用于首次渲染。控制器不复制昼夜、季节或月相，`getPhase()`、`getSeason()` 直接读取 signal，只保留颜色、LUT 和计时等渐变数据。进度变化不会重启渐变；`dispose()` 释放 effect 并取消尚未执行的更新。
- 世界时钟按现有 20 天周期在每次 60 帧结算时更新月相 signal。夜晚且月相为 `full` 时派生 `full_moon` 光照，实际昼夜阶段仍为 `night`，温度与牛的夜间行为保持夜晚规则。读档从 `world.elapsedSeconds` 恢复月相。
- 将火把装备到手部后照亮角色附近。

由于项目中的 DST 动画精灵多数使用不接受 Three.js 灯光的 `MeshBasicMaterial`，仅添加 `THREE.AmbientLight` 无法让角色和树木受光。当前 [`packages/display/src/localLighting.ts`](../packages/display/src/localLighting.ts) 先生成环境光与火把合成的世界 XZ 光照贴图，场景材质逐像素采样并在显示颜色空间乘色，随后把场景渲染到离屏纹理并统一执行 Colour Cube 调色。全屏调色阶段不再重复乘环境色，避免夜晚把局部照明压黑。多光源合成及 Lua 到 shader 的参数转换尚未还原，目前采用明确标注的估计规则。

渲染入口位于：

- [`src/universal.ts`](../src/universal.ts)：初始化中性基础光和 DST 灯光渲染器。Lambert 的白色基础光强度使用 `Math.PI`，抵消其漫反射 BRDF 的 `1 / PI`，以匹配精灵的基础颜色。
- [`src/main.ts`](../src/main.ts)：根据权威库存的手部装备状态绑定或关闭火把光源。
- [`src/animate.ts`](../src/animate.ts)：每帧更新颜色过渡并通过后处理输出场景。
- [`packages/animation/src/parseKtex.ts`](../packages/animation/src/parseKtex.ts)：解析 LUT 使用的 KTEX RGB 纹理。

控制器提供以下接口：

```ts
import { clockstate, seasonstate, moonphasestate } from '@dontstarve-web/signals';

seasonstate.set({ season: 'winter', progress: 0.5 });
clockstate.set({ phase: 'dusk', timeinphase: 0 });
moonphasestate.set('full'); // 夜晚时显示满月光照
dstLighting.setWeatherLight(0.8);
dstLighting.setPrecipitation(1);
dstLighting.setTorchOwner(player); // 装备火把时；卸下传 null
```

## 小结

DST 的整体灯光风格来自三类效果的组合：

1. **环境光乘色**控制昼夜基础亮度和冷暖倾向。
2. **天气亮度系数**根据季节和降水程度压暗环境。
3. **Colour Cube shader**统一调整最终画面的颜色分布。

所以要复现 DST 的白天效果，不能只设置一盏黄色方向光。至少需要让所有可见对象共享暖色环境乘色，并在最终画面上应用原版季节 LUT；局部灯光则作为独立系统按需叠加。


## 理智 signal 与滤镜订阅

`packages/signals` 的 `createSanityState(initialValue, maximum)` 创建理智点数 signal；`src/playerStats.ts` 从存档恢复 `playerStats.sanity`，Wilson 上限为 200，旧存档缺省为 35。写入有限点数自动限制在 `[0, 200]`，`percent` 提供同一状态的只读比例视图。

`DstLightingRenderer.create()` 的 `initialState.sanityPercent` 接受该只读视图。加载 LUT 后，滤镜订阅比例变化并通过 `value` 应用最新值，因此加载期间发生的理智变化也能正确初始化。后续变化同步更新分档调色强度、连续扭曲幅度和速度；渲染每帧仅推进时间与昼夜/季节渐变。滤镜不导入全局玩家状态，外部不再直接调用滤镜的理智 setter。

HUD 独立订阅理智点数，`c_setsanity(percent)` 只写入 signal。保存通过 `getPlayerStats()` 导出包含理智数值的快照，不序列化 signal；重载恢复数值后由滤镜订阅初始化画面。`DstLightingRenderer.dispose()` 取消订阅并释放 LUT、后处理与局部光照资源，`pagehide` 不释放滤镜资源或取消 HUD 订阅。

### 低理智红色边缘花纹

花纹来自 HUD 动画，源码是 `screens/playerhud.lua:CreateOverlays()` 与 `GoInsane()`：bank/build 均为 `vig`，正常循环播放 `basic`，收到 `goinsane` 后循环播放 `insane`，收到 `gosane` 后恢复 `basic`。`prefabs/hud.lua` 声明资源 `anim/vig.zip`；两段动画均为 12 fps，分别有 7 帧和 64 帧。它不是 `postprocess_distort.ksh` 的一部分，也不是月狂的 `overlays_lunacy.tex`。

[`SanityVignette`](../packages/ui/src/sanity-vignette.ts) 加载逐字节镜像到 `public/dst/data/anim/vig.zip` 的源归档，用 `UiAnimState` 声明当前动画，由 `packages/display` 的 `UiDisplay` 按源矩阵与层序绘制到透明 canvas，只在画面变化时重绘。对应 `ANCHOR_MIDDLE` 与 `SCALEMODE_FIXEDSCREEN_NONDYNAMIC`，画布保持原版 1280×720 坐标、固定中央原点，再随视口缩放；不按每帧包围盒裁切或重新居中。花纹位于世界调色之后、HUD 控件之下，不接受环境光和理智 LUT，也不截获鼠标输入。

[`src/main.ts`](../src/main.ts) 注入现有 `Sanity.sane` 只读 signal，由展示 effect 切换动画；阈值留在 `sanity` 组件中：Wilson 理智 ≤30/200 进入疯狂，≥35/200 恢复，中间区间保持前一状态。按游戏的 `dt` 推进动画，`dt = 0` 时保持当前帧，对应 `AnimateWhilePaused(false)`；切换到另一段动画从第 0 帧开始。读档后按组件的初始状态选择动画，不保存花纹播放时间。显式场景销毁移除画布、释放 effect 与画布，并注销推进任务；解码后的图集留在 `loadUiAnim` 的共享缓存中，供重新初始化复用。

验证命令：`c_setsanity(0.1)` 显示红色花纹，`c_setsanity(0.16)` 保持花纹，`c_setsanity(0.175)` 恢复普通暗角。`c_setsanity(0.1); c_save()` 导出低理智存档，重载后重新显示花纹。`tests/browser/sanity-filter.spec.ts` 验证原版红色像素位于边缘、中心透明、帧推进与停止、恢复和销毁，以及完整游戏的保存／重载；原有扭曲与调色测试继续单独覆盖后处理。
