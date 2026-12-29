# 新版 Lua 的行为变化

录制器、profile、快照和 schema 已按 `/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts` 的新版 Lua 重录。TS 已补到能加载、通过类型检查和回放用例，其余行为尚未对齐。本文列出尚未移植的变化，供分批移植时使用；完成一项就删掉一项。清单来自快照、schema 和断言的差异，不是两版源码的逐行对比（仓库中没有旧版源码），移植每个 prefab 时仍要重新生成 scaffold 核对。

## 多个 prefab 共有

- **击退**：蜜蜂、猎犬、蜘蛛、青蛙、格罗姆、果蝇、草壁虎、胡萝卜鼠、曼德拉草、兔人、猪人等新增 `knockback` 状态和动画，速度系数多为 1.3。相关状态新增 `noknockback` 标签。切斯特和哈奇已移植，公共状态在 `commonstates.ts` 的 `AddKnockbackStates`。
- **标签**：
  - `nightmarecorruptable`：bunnyman、rabbit 等（bishop、knight、rook、nightmarefissure 已补）。
  - `plantcreature`：carrat、fruitdragon、grassgekko、leif、mandrake_active 等（果蝇、lunarthrall_plant 已补）。
  - `canwearhat`：pigman、bunnyman、spider 系列、punchingbag、sewing_mannequin 等。
  - `nolifedrainable`：chester、hutch。
- **食谱**：猎犬和蜘蛛经 `SetDiet` 吃 `HORRIBLE`，并带 `HORRIBLE_eater`。
- **攻击事件**：`attacked`、`killed`、`onhitother`、`blocked` 带 `from_doattack`；事件类型已声明，TS 的 combat 尚未发送。
- **作祟抛起**：`MakeHauntableLaunch`、`MakeHauntableLaunchAndIgnite` 等不再掷骰和接受参数，`LaunchAndIgnite` 改为返回 `true`。`LaunchAndPerish`、`LaunchAndDropFirstItem` 和 `DropFirstItem` 已对齐。
- **新皮肤**：`ruins_bat_chess`、`ruinshat_chess`、`boat_shadow`、`walkingplank_shadow`、`stagehand_advent`、`stagehand_chess`、`campfire_advent`、`wall_hay_hallowed`。`definitions.json` 已登记，资源和图标未导入。

## 单个 prefab

- **rocky**：巨石式护盾、开采、眩晕和进食已移植。未移植：`acidlevel` 与硝石生长、`rocky_boss` 相关分支、寄生复活，以及眩晕音效 `rocklobster/stun_pre`、`stun_idle`、`stun_pst`。
- **pigman**：狼人攻击改为前扑（已移植，未导入 `bearger/swhoosh` 音效）；新增万圣节外观和动作（未移植）。
- **bunnyman、rabbithouse**：新增吸血鬼兔人和兔屋状态；兔屋不再有光源，圣诞皮肤的灯光从随机帧开始播放。
- **spider_water**：只在 `TheWorld.has_ocean` 时判断海面。
- **shadowthrall_horns、shadowthrall_hands**：新增 `shrouden` 系列动画和状态。
- **shadow_leech**：brain 首先逃离女王火炬。
- **glasscutter**：暗影标签新增 `shadowboss`。
- **ruinshat**：触发力场需要攻击者不是佩戴者自己。
- **campfire**：皮肤的火焰偏移写入 `burnable.fxdata` 后调用 `FixFX`。
- **boat、fx.lua**：特效改用实体池，`fx.lua` 用 `onrecyclefn` 复位；`fxDefinitions.ts` 已重新生成。
