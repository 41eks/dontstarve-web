# Widget package instructions

- 按 `scripts/widgets` 的 Lua 类、函数和回调移植可复用 Widget 及组合 Widget。尺寸、坐标、锚点、缩放、图层、图集、贴图名称和状态切换均以 Lua 和 scaffold 为准，坐标使用 UI 单位。
- 使用 DOM、CSS 和已有的 animation atlas 接口呈现；实体组件、库存、制作结算和游戏状态由所属 package 持有。组合 Widget 接收显示数据及操作回调，拥有 Widget 自身的选择、搜索、滚动、焦点等状态。
- Widget 的销毁与数据复用必须清理监听器和异步工作。滚动列表按 Lua 的可见行及预留行复用格子。
