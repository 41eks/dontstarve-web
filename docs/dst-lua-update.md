# 新版 Lua 的行为变化

录制器、profile、快照和 schema 已按 `/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts` 的新版 Lua 重录，TS 行为尚未对齐。本文列出重录中看到的变化，供分批移植时使用；完成一项就删掉一项。清单来自快照、schema 和断言的差异，不是两版源码的逐行对比（仓库中没有旧版源码），移植每个 prefab 时仍要重新生成 scaffold 核对。

## 会让 TS 无法加载或通过类型检查的变化

| 位置 | 原因 |
| --- | --- |
| `packages/stategraphs/src/SGchester.ts` | `knockbacklanded` 的时间线由两帧 `[9, 10]` 变为一帧 `[6]`，落地逻辑移到新状态 `knockback`（`[12, 14, 32, 35]`）。`Timeline` 仍按下标取第二帧，模块加载时抛 `Invalid timeline time` |
| `packages/prefab/src/sketch.ts` | 草图改用各自的物品图标，`IMAGES` 中没有这些图标 |
| `packages/prefab/src/pigman.ts` | 食谱新增 `HORRIBLE`、`RAW`，是字符串而不是食物组对象 |
| `packages/prefab/src/rocky.ts` | `IsHost` 已删除 |
| `packages/prefab/src/honey_trail.ts` | `OnUpdate` 拆成 `OnUpdateServer`／`OnUpdateClient`，各带排除标签参数 |
| `packages/prefab/src/nightmarefissure.ts` | `OnNightmarePhaseChanged` 多一个 `instanttask` 参数 |
| `packages/prefab/src/fruitflyfruit.ts` | 仅生成的类型名变化（`OnSave_L516C1` 含行号） |

## 多个 prefab 共有

- **击退**：蜜蜂、猎犬、蜘蛛、青蛙、格罗姆、果蝇、草壁虎、胡萝卜鼠、曼德拉草、兔人、猪人、切斯特、哈奇等新增 `knockback` 状态和动画，速度系数多为 1.3。相关状态新增 `noknockback` 标签。
- **标签**：
  - `nightmarecorruptable`：bishop、knight、rook、bunnyman、rabbit、fissure 等。
  - `plantcreature`：carrat、fruitdragon、果蝇、grassgekko、leif、mandrake_active、lunarthrall_plant 等。
  - `canwearhat`：pigman、bunnyman、spider 系列、punchingbag、sewing_mannequin 等。
  - `nolifedrainable`：chester、hutch。beehive、spiderden 不再有 `lifedrainable`。
- **食谱**：猎犬和蜘蛛经 `SetDiet` 吃 `HORRIBLE`，并带 `HORRIBLE_eater`。
- **攻击事件**：`attacked`、`killed`、`onhitother`、`blocked` 带 `from_doattack`；事件类型已声明，TS 的 combat 尚未发送。
- **作祟抛起**：不再掷骰，也不写 `cooldown`（wereitem_goose、hambat 等）。
- **新皮肤**：`ruins_bat_chess`、`ruinshat_chess`、`boat_shadow`、`walkingplank_shadow`、`stagehand_advent`、`stagehand_chess`、`campfire_advent`、`wall_hay_hallowed`。`definitions.json` 已登记，资源和图标未导入。

## 单个 prefab

- **rocky**：新增巨石式护盾（计时器 `bouldercd`，可开采），攻击距离随体型变化，新增 `acidlevel` 与硝石生长，进食拆成 `eat`／`eat_pst`，睡眠判断改变。
- **pigman**：狼人攻击改为前扑，并新增万圣节外观和动作。
- **bunnyman、rabbithouse**：新增吸血鬼兔人和兔屋状态；兔屋不再有光源，圣诞皮肤的灯光从随机帧开始播放。
- **spider_water**：只在 `TheWorld.has_ocean` 时判断海面；尾迹改为客户端特效池加网络事件，不再生成 `boat_water_fx`。
- **shadowthrall_horns、shadowthrall_hands**：新增 `shrouden` 系列动画和状态。horns 的吞咬第五次伤害排在吐出之后，因此只命中四次。
- **shadow_leech**：brain 首先逃离女王火炬。
- **grassgekko**：brain 改用 `FindClosestPlayer`。
- **glasscutter**：暗影标签新增 `shadowboss`。
- **ruinshat**：触发力场需要攻击者不是佩戴者自己。
- **campfire**：皮肤的火焰偏移写入 `burnable.fxdata` 后调用 `FixFX`。
- **boat、fx.lua**：特效改用实体池，`fx.lua` 用 `onrecyclefn` 复位；`fxDefinitions.ts` 已重新生成。
