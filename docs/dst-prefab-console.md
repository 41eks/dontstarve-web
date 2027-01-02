# DST Lua prefab 的 c_spawn / c_give 静态核对

2026-12-26 补充 `lunarthrall_plant_vine_end` 和 `lunarthrall_plant_vine`（致命亮茄的藤蔓和藤节）。同一文件以 `Prefab("lunarthrall_plant_vine", vinefn, vineassets)`、`Prefab("lunarthrall_plant_vine_end", vineendfn, vineassets)` 注册，都没有 `inventoryitem`，原版只能 `c_spawn`；项目接入 `c_spawn`，`c_give` 拒绝。两者 `persists = false`，`c_save()` 不保存。

2026-12-26 补充 `ocean_trawler_kit`（海洋拖网捕鱼器套装）与它部署出的 `ocean_trawler`。套件由 `prefabs/ocean_trawler.lua:190` 的 `MakeDeployableKitItem` 构造，带 `inventoryitem`，原版可 `c_spawn` 和 `c_give`；`ocean_trawler.lua:99` 的 `fn` 没有 `inventoryitem`，只能 `c_spawn`，`c_give("ocean_trawler")` 被拒绝。`c_save()` 保存套件的 ID、位置和皮肤，以及捕鱼器的 4 格容器、`oceantrawler`（`lowered`、`elapsedsleeptime`、`overflowfish`、`fishescaped`）、`lunarhailbuildup` 与皮肤。捕鱼器没有 `structure` 标签，按 `DefaultBurnFn` 着火后不再入档。海鱼 prefab 与 `schoolspawner` 未移植，游戏里目前捕不到鱼。

2026-12-26 补充 `lunarthrall_plant`（致命亮茄）。`prefabs/lunarthrall_plant.lua` 以 `Prefab("lunarthrall_plant", fn, assets, prefabs)` 注册，`fn` 没有 `inventoryitem`，原版只能 `c_spawn`。项目接入 `c_spawn("lunarthrall_plant")`、`c_save()` 与读档，`c_give("lunarthrall_plant")` 拒绝。`c_save()` 保留 ID、位置、生命（上限 1000）、`targetswitched` 计时、`freezable.extraresist` 和 `entitytracker` 的 `targetplant`；读档后由 `OnLoadPostPass` 重新寄生该植物。同文件的 `lunarthrall_plant_back` 是它的子实体，不单独注册；`lunarthrall_plant_vine`、`lunarthrall_plant_vine_end` 未移植，所以 `Retarget` 不锁定目标。`Cluster_1` 地表有 6 株（其中 2 株寄生在未移植的 `berrybush_juicy` 上，读档后没有目标），洞穴没有。

2026-12-26 补充 `shadow_leech`（暗影水蛭）。`prefabs/shadow_leech.lua:132` 以 `Prefab("shadow_leech", fn, assets, prefabs)` 注册，`fn` 没有 `inventoryitem`，原版只能 `c_spawn`。项目接入 `c_spawn("shadow_leech")`、`c_save()` 与读档，`c_give("shadow_leech")` 拒绝。`c_save()` 保留 ID、位置、生命和 `entitytracker` 跟踪的 `daywalker`；读档后 `OnLoadPostPass` 把水蛭交还给末日行者。生成、吸附和甩下它的 `daywalker` 未移植。`Cluster_1` 的地表和洞穴都没有。

2026-12-26 补充 `ruins_bat`（铥矿棒）与它召出的 `shadowtentacle`（暗影触手）。`prefabs/ruins_bat.lua:117` 的 `fn` 添加 `inventoryitem` 和手部 `equippable`，原版可 `c_spawn` 和 `c_give`；`prefabs/shadowtentacle.lua` 的 `fn` 没有 `inventoryitem`，只能 `c_spawn`。项目与之一致，`c_give("shadowtentacle")` 被拒绝。`c_save()` 保存铥矿棒的 ID、位置、剩余次数和皮肤；触手 `persists = false`，不入档。`Cluster_1` 的地表和洞穴都没有散落的铥矿棒。

2026-12-26 补充 `ruinsnightmare`（潜伏梦魇）。`prefabs/nightmarecreature.lua` 以 `MakeShadowCreature` 注册，`fn` 没有 `inventoryitem`，原版可以 `c_spawn`，不能放入物品栏。项目支持 `c_spawn("ruinsnightmare")`、`c_save()` 与读档，`c_give("ruinsnightmare")` 拒绝。`c_save()` 保留 ID、位置、`health`（上限 850）和 `knownlocations.home`；裂隙形态由世界决定，不入档。它放出的 `ruinsnightmare_horn_attack` 是 `persists = false` 的瞬时攻击，原版单独 `c_spawn` 时没有主人，项目不支持该 ID。`Cluster_1` 只有洞穴快照 `0000000152` 有 2 只，最新的地表和洞穴快照都没有。未接入：`riftspawner`（游戏中不会出现裂隙形态）、`planardamage` 的结算、玩家对 `knockback` 的反应、梦魇灯和裂缝的 `SetRareChild`。

2026-12-25 补充 `glommer`（格罗姆）。`prefabs/glommer.lua:160` 以 `Prefab("glommer", fn, assets, prefabs)` 注册，`fn` 没有 `inventoryitem`，原版只能 `c_spawn`。项目接入 `c_spawn("glommer")`、`c_save()` 与读档，`c_give("glommer")` 拒绝。`c_save()` 保留 ID、位置、皮肤（`glommer_fantasy`）、生命、`periodicspawner` 的剩余时间（产出 `glommerfuel`，960 + 0～960 秒）和 `ShouldLeaveWorld`；带该标志读档时，brain 发起 `GOHOME`，SG 进入 `flyaway` 并在 5 秒后移除，地皮休眠时也直接移除（Lua 43-47）。跟随带 `glommerflower` 标签的领队时获得 `companion` 标签；领队 `glommerflower` 未移植，所以游戏中它没有领队，夜里也不会睡（`ShouldSleep` 需要领队在 6 单位内且不是满月）。`Cluster_1` 地表有 1 只，洞穴没有。未验证：尸体 `glommercorpse`（`CanEntityBecomeCorpse` 未移植）、`maprevealable`。

2026-12-25 补充 `staff_tornado`（天气风向标）与它召出的 `tornado`。`prefabs/staff_tornado.lua:175-176` 注册两个 prefab：`staff_fn` 添加 `inventoryitem` 和手部 `equippable`，原版可 `c_spawn` 和 `c_give`；`tornado_fn` 没有 `inventoryitem`，只能 `c_spawn`。项目与之一致，`c_give("tornado")` 被拒绝。`c_save()` 保存法杖的 ID、位置、剩余次数和皮肤；龙卷风 `persists = false`，不入档。

2026-12-13 补充 `trap`（陷阱）。`prefabs/trap.lua:92` 以 `Prefab("trap", fn, assets)` 注册，带 inventoryitem 和 `SGtrap`。项目支持 `c_spawn("trap")`（未布置）和 `c_give("trap", count)`（每格一个）。丢下布置、放诱饵和检查分别接入 `ondropped`、`BAIT`、`CHECKTRAP`。存档保留皮肤、耐久、诱饵引用、捕获物和饥饿倒计时。

2026-12-14 补充 `monkeybarrel`（猴子桶）。`prefabs/monkeybarrel.lua` 以 `Prefab("monkeybarrel", fn, assets, prefabs)` 注册（同文件还通过 `RuinsRespawner.Inst`／`WorldGen` 注册两个独立变体，本次不扩展）。`fn` 没有 `inventoryitem`，原版可 `c_spawn("monkeybarrel")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("monkeybarrel")` 拒绝。`fn` 使用 `anim/monkey_barrel.zip` 的 bank `barrel`、build `monkey_barrel`，循环 `idle`，`MakeObstaclePhysics(inst, 1)`，小地图 `monkeybarrel.png`；MasterSim 加猴子 `childspawner`（`math.random(3, 4)` 只、30／120 秒、两个 `worldsettingstimer`）、HAMMER 4 次的 `workable`、`monkey_barrel` 共享掉落表、大号可燃／传播器、`hauntable`（`HAUNT_SMALL`）和 `inspectable`。存档字段：`childspawner` 与 `worldsettingstimer`；该 prefab 没有自己的 `OnSave`。`Cluster_65` 最新洞穴快照 `0000000154` 有 26 个，全部导入；地表没有。未移植：猴子子实体、`collapse_small` 倒塌特效、摇晃／酸雨音效。

2026-12-26 补充 `hutch_fishbowl`（星空）。`prefabs/hutch_fishbowl.lua:230` 以 `Prefab("hutch_fishbowl", fn, assets)` 注册，`fn` 添加 `inventoryitem`，原版可 `c_spawn("hutch_fishbowl")`、`c_give("hutch_fishbowl")` 放入物品栏（不堆叠）。项目两者都支持，`c_save()` 保留 ID、位置、皮肤、重生剩余时间和跟随的哈奇。它以前只是静态地面美术，现在是领导／召唤 `hutch` 的物品。

2026-12-14 补充 `chester_eyebone`（眼骨）。`prefabs/chester_eyebone.lua` 以 `Prefab("chester_eyebone", fn, assets)` 注册，`fn` 添加 `inventoryitem`，所以原版可 `c_spawn("chester_eyebone")`、`c_give("chester_eyebone", count)` 放入物品栏（不堆叠）。项目两者都支持，`c_save()` 保留位置、ID、皮肤、`EyeboneState`（NORMAL／SNOW／SHADOW）和 Chester 重生剩余时间。`fn` 使用 `anim/chester_eyebone.zip` 的 bank `eyebone`、build `chester_eyebone_build`，另有 snow／shadow build；`dead` 循环，睁眼时 `idle_loop`；小地图 `chester_eyebone.png`（优先级 7）。`inventoryitem` 会下沉，挂 `leader`、`inspectable`（`getstatus` 在等待重生时返回 WAITING）和 `MakeHauntableLaunch`。1 秒的 `FixChester` 任务寻找已存在的 Chester 并设为其 leader；没有时在 30 单位内找可行走点生成 Chester（`FindWalkableOffset`），找不到就收眼；重生计时 `CHESTER_RESPAWN_TIME` = 480 秒。皮肤 4 种（horn／lamb／mystical／walrus）共用对应 Chester 皮肤 build。`Cluster_1` 地表有 1 个眼骨，洞穴没有。未验证：`SpawnChester` 成功放置的分支（录制时 `FindWalkableOffset` 返回 nil）、找到已有 Chester 的分支（录制中没有 Chester 实体）以及召唤后 Chester 的跟随。

2026-12-14 补充 `daywalker_pillar`（末日行者石柱）。`prefabs/daywalker_pillar.lua` 以 `Prefab("daywalker_pillar", fn, assets, prefabs)` 注册（同文件还有 `daywalker_pillar_base_fx`、`daywalker_pillar_hole`）。`fn` 没有 `inventoryitem`，原版可 `c_spawn`，不能入栏。项目接入 `c_spawn`、`c_save()` 与读档，`c_give` 拒绝。`workable` 保存工作量；`entitytracker` 的囚徒链接校验后丢弃（末日行者未移植），读档后没有囚徒的石柱按源码移除。`Cluster_65` 最新洞穴快照有 3 根，全部导入；地表没有。锁链、囚徒、光效和音效未移植。

2026-12-14 重写 `prefabs/rocks.lua` 的移植：该文件返回 13 个共用 `baserock_fn` 的岩石 Prefab（`rock1`、`rock2`、`rock_flintless[_med|_low]`、`rock_moon`、`rock_moon_shell`、`moonglass_rock`、`rock_petrified_tree[_short|_med|_tall|_old]`）。它们都没有 `inventoryitem`，原版可 `c_spawn`，不能入栏。项目接入 `c_spawn`、`c_save()` 与读档；`rock_petrified_tree` 保存 `treeSize` 与 `lunarhailbuildup`，`moonglass_rock` 保存 `rock_type`。`Cluster_65` 最新地表快照 `0000000333` 有 487 棵石化树，全部导入；洞穴没有。同任务顺带导入上一任务遗留的 5 个 `moonrockidol` 静态美术。

2026-12-14 补充 `resurrectionstone`（重生石）。`prefabs/resurrectionstone.lua` 以 `Prefab("resurrectionstone", fn, assets, prefabs)` 注册，`fn` 没有 `inventoryitem`，原版可 `c_spawn("resurrectionstone")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("resurrectionstone")` 拒绝。`fn` 使用 `anim/resurrection_stone.zip` 的同名 bank／build，`idle_activate` 播一次，障碍碰撞，小地图 `resurrection_stone.png`；MasterSim 加 `lootdropper`、`inspectable`、`hauntable`（`HAUNT_INSTANT_REZ`）和 20 秒 `cooldown`。存档字段：`touchstoneid`（1～63）与 `cooldown`（`charged` 或剩余时间）。`Cluster_65` 最新快照 Master 与 Caves 各有 2 个，全部导入。未移植：客户端幽灵视野灯光特效、`MakeRoseTarget_CreateFuel`、音效与皮肤。

2026-12-14 补充 `pond_cave`（洞穴池）。`prefabs/pond.lua` 用 `Prefab("pond_cave", pondcave, assets, prefabs_cave)` 注册。`fn` 没有 `inventoryitem`，原版可 `c_spawn("pond_cave")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("pond_cave")` 拒绝。`fn` 使用 `anim/marsh_tile.zip` 的同名 bank／build，循环 `idle_cave`，平放背景层，`MakePondPhysics(inst, 1.95)`，小地图 `pond_cave.png`；MasterSim 另加 `lootdropper`、`MINE` 工作量 3 的 `workable`（`savestate`）、`acidlevel` 和 `acidleveldelta`／`gainrainimmunity` 监听，酸雨时生成硝石晶体并在 `SetAcidic_Cave`／`SetBackToNormal_Cave` 间切换。存档字段：`workable`（`maxwork`／`workleft`）、`acidlevel.current`、`nitreformations`、`childspawner` 与 `plants`。`Cluster_65` 最新洞穴快照 `0000000154` 有 50 条，全部导入；地表没有。未移植：蚊子子实体、`splash.zip` 播放、酸雨的周期性伤害与 `acidlevel` 的降雨计时器，以及同文件 `pond`／`pond_mos` 的各自分支。

2026-12-14 补充 `pond_mos`（蚊子池）。`prefabs/pond.lua` 用 `Prefab("pond_mos", pondmos, assets, prefabs_mos)` 注册（同文件还有 `pond`、`pond_cave`）。`fn` 没有 `inventoryitem`，原版可 `c_spawn("pond_mos")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("pond_mos")` 拒绝。`fn` 使用 `anim/marsh_tile.zip` 的同名 bank／build，循环 `idle_mos`，平放在背景层（`SetOrientation(OnGround)`、`SetLayer(LAYER_BACKGROUND)`、`SetSortOrder(3)`），`MakePondPhysics(inst, 1.95)` 给出障碍碰撞，小地图 `pond_mos.png`；MasterSim 加 `inspectable`（nameoverride `pond`）、`fishable`（`pondfish`）、`hauntable`（`HAUNT_TINY`）、`watersource` 和蚊子 `childspawner`（`math.random(3, 4)` 只、75／150 秒、两个 `worldsettingstimer`），`OnInit` 按昼夜启停出怪，雪层高于 0.02 时冻结、融雪后恢复。存档字段：`childspawner`、`worldsettingstimer` 与 `plants`（池边植物偏移，子实体本身不入档）；`fishable` 只在钓走鱼后保存。`Cluster_65` 最新地表快照 `0000000333` 有 15 条，全部导入；洞穴没有。未移植：蚊子子实体、`splash.zip` 的播放，以及同文件 `pond` 的青蛙出怪器。

2026-12-24 补充 `flower_evil`（邪恶花）。`prefabs/flower_evil.lua` 只以 `Prefab("flower_evil", fn, assets, prefabs)` 注册一个 prefab，`fn` 没有 `inventoryitem`，原版可 `c_spawn("flower_evil")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`（无额外参数）、`c_save()` 与读档，`c_give("flower_evil")` 拒绝；采到的 `petals_evil` 是已支持的物品。使用 `anim/flowers_evil.zip` 的同名 bank／build，`f1`–`f8` 随机取一播一次，`SetRayTestOnBB(true)`；标签 `flower`，`sanityaura` 为 -`SANITYAURA_SMALL`。采摘者理智 -5，激活 `wendy_gravestone_1` 时 +5。存档字段：`onsave` 的 `anim`（项目存为 `variant.anim`）和 `pickable`。`Cluster_65` 最新地表快照 `0000000333` 有 36 株并全部导入，洞穴没有。

2026-12-25 补充 `weed_forgetmelots`、`weed_forgetmelots_respawner`、`forgetmelots`。`prefabs/weed_plants.lua` 按 `WEED_DEFS` 注册杂草，`fn` 没有 `inventoryitem`；`prefabs/forgetmelots.lua` 注册花、重生器和 `sweettea_buff`。原版前两者可 `c_spawn`、不能入栏，花两种命令都可用。项目接入三者：杂草和重生器支持 `c_spawn`（无额外参数）、`c_save()` 与读档，`c_give` 拒绝；`forgetmelots` 是普通地面物品。使用 `anim/weed_forgetmelots.zip`、`anim/farm_soil.zip`（`soil01`）和 `anim/forgetmelots.zip`；重生器没有 AnimState。未接入：上蜡后的 `weed_forgetmelots_waxed`、`sweettea_buff`，以及其他三种杂草。

2026-12-13 补充 `carrot_planted`（种下的胡萝卜）。`prefabs/carrot.lua` 以 `Prefab("carrot_planted", fn, assets)` 注册（同文件没有其他 Prefab；可食用的 `carrot` 物品在 `veggies.lua`）。`fn` 没有 `inventoryitem`，原版可 `c_spawn("carrot_planted")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("carrot_planted")` 拒绝。`fn` 使用 `anim/carrot.zip` 的同名 bank／build，`planted` 播一次，`SetRayTestOnBB(true)`；MasterSim 加 `inspectable`、`pickable`（`SetUp("carrot", 10)`、`picksound`、`remove_when_picked`、`quickpick`）、`MakeSmallBurnable`、`MakeSmallPropagator`、`hauntable`（`HAUNT_TINY`）。存档字段：该 prefab 没有自己的 `OnSave`，只有 `pickable`（项目省略默认的 `caninteractwith`）。`Cluster_65` 最新地表快照 `0000000333` 有 45 株、洞穴快照 `0000000154` 有 91 株，全部导入。未移植：`AddToRegrowthManager`（regrowthmanager 世界组件）和 `halloweenmoonmutable` 的万圣节变形。

2026-12-13 补充 `mandrake`（曼德拉草）和 `mandrake_active`（活曼德拉草）。`prefabs/mandrake_inactive.lua` 以 `Prefab("mandrake", rawfn, assets, prefabs)` 注册，`commonfn` 添加 `inventoryitem`、`stackable`（`STACK_SIZE_SMALLITEM`）、`edible`、`tradable` 和 `cookable`，原版可 `c_spawn("mandrake")`、`c_give("mandrake", count)`；项目两者都支持，`c_save()` 保留位置、ID 和堆叠数（`cookable` 的产物 `cookedmandrake` 未移植，所以没有 `cookable` 组件）。`prefabs/mandrake_active.lua` 以 `Prefab("mandrake_active", fn, assets, prefabs)` 注册，`fn` 没有 `inventoryitem`，原版可 `c_spawn("mandrake_active")`、不能放入物品栏；项目接入 `c_spawn`（鼠标位置，无额外参数）、`c_save()` 与读档，`c_give("mandrake_active")` 拒绝，存档字段只有 `health`。同文件的 `cookedmandrake` 与 `mandrake_planted` 未移植。

2026-12-13 补充 `punchingbag`（拳击袋）。`prefabs/punchingbag.lua` 以 `Prefab("punchingbag", defaultfn, assets, prefabs)` 与 `MakePlacer("punchingbag_placer", …)` 注册，`defaultfn` 只调用 `basefn()`，没有 `inventoryitem`，原版可 `c_spawn("punchingbag")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("punchingbag")` 拒绝。存档字段：`on_save` 的 `burnt`（烧毁或燃烧中，存为 `building.burnt`）、`health` 的 `health`（项目存为 `health`／`maxhealth`），以及 `inventory:OnSave` 的已装备物品（`inventory.equip`，只会有 `head`／`body`；`maxslots` 为 0）；无皮肤。`Cluster_1` 地表和洞穴都没有该实体。同文件的 `punchingbag_lunar`、`punchingbag_shadow`（另用 `anim/punchingbag_lunar.zip`／`punchingbag_shadow.zip` 的 build，加 `planarentity`）及其放置器于 2026-12-30 接入，`c_spawn`、`c_give` 拒绝、`c_save()` 与读档都和 `punchingbag` 相同。

2026-12-13 补充 `catcoonden`（猫窝）。`prefabs/catcoonden.lua` 以 `Prefab("catcoonden", fn, assets, prefabs)` 注册，`fn` 没有 `inventoryitem`，原版可 `c_spawn("catcoonden")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("catcoonden")` 拒绝。`fn` 使用 `anim/catcoon_den.zip` 的同名 bank／build，`idle` 播一次，`MakeSmallObstaclePhysics(inst, .5)`，小地图 `catcoonden.png`。存档字段：`onsave` 的 `lives_left`（有命时）或 `delay_remaining`（空窝未修复时）与 `_inv_age`，以及 `childspawner`、`worldsettingstimer`、缓存的 `inventory`；`lunarhailbuildup` 未移植，校验后丢弃。`Cluster_65` 最新地表快照 `0000000333` 有 8 条，全部导入；洞穴没有。`catcoon` 子代本身未移植。

2026-12-13 补充 `slurtlehole`（蛞蝓龟窝）。`prefabs/slurtlehole.lua` 以 `Prefab("slurtlehole", fn, assets, prefabs)` 注册，`fn` 没有 `inventoryitem`，原版可 `c_spawn("slurtlehole")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("slurtlehole")` 拒绝。`fn` 使用 `anim/slurtle_mound.zip` 的同名 bank／build，循环 `idle`，`MakeObstaclePhysics(inst, 2)`，小地图 `slurtle_den.png`；标签 `blocker`、`cavedweller`、`hostile`、`explosive`、`structure`。存档字段：`health`（`current`／`maximum`）、`childspawner`（`childreninside`、`childrenoutside`、`spawning`、`regening`、`queued_spawn`、`timetonextspawn`、`timetonextregen`、`emergencychildreninside`）和 `worldsettingstimer.timers` 的 `ChildSpawner_SpawnPeriod`／`ChildSpawner_RegenPeriod`。`slurtle` 与 `snurtle` 可从窝里出来并回家；地震系统未移植；`Cluster_1` 地表和洞穴都没有该实体。

2026-12-13 补充 `wormlight_lesser`（发光小蠕虫果）。`prefabs/wormlight.lua` 以 `Prefab(...)` 注册 8 个 ID；`wormlight_lesser` 由 `item_commonfn("worm_light_lesser", "worm_light_lesser", lesseritemfn)` 构造，`fn` 添加 `inventoryitem`，所以原版可 `c_give("wormlight_lesser", count)` 放入物品栏（堆叠上限 10），地面形态则通过丢下物品产生；项目的 `c_spawn("wormlight_lesser")` 不在生成名单中，会拒绝。可食用（VEGGIE，+3 生命、+12.5 饥饿、-10 理智），作为 `WORMLIGHT` 燃料值 45，腐烂 4800 秒后变成 `spoiled_food`。`c_save()` 保留 ID、位置或槽位、堆叠数、腐烂进度、燃料与湿度。吃掉后生成的 `wormlight_light_lesser` 法术光效未移植。`Cluster_65` 源存档没有该物品。

2026-12-13 补充 `wormlight_plant`（发光蠕虫植物）。`prefabs/wormlight_plant.lua` 以 `Prefab("wormlight_plant", fn, assets, prefabs)` 注册，`fn` 没有 `inventoryitem`，原版可 `c_spawn("wormlight_plant")`，不能放入物品栏（物品是 `wormlight_lesser`）。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("wormlight_plant")` 拒绝。`fn` 使用 `anim/worm.zip` 的 bank／build `worm`，两向朝向，循环 `berry_idle`，自带灯光（半径 1.5、强度 0.8、衰减 0.5、白色）。存档字段：该 prefab 没有自己的 `OnSave`，只有 `pickable` 的 `caninteractwith`（项目默认省略）。`Cluster_65` 洞穴快照 `0000000154` 有 74 株，全部导入；地表没有。同文件的 `wormlight`（普通发光蠕虫果）、`wormlight_light*` 和 `wormlight_light_fx*` 是独立 prefab，未在此扩展。

2026-12-13 补充 `healingsalve`（治疗药膏）、`bandage_butterflywings`（扑腾绷带）和 `tillweedsalve`（犁地草膏）。`prefabs/healingsalve.lua` 由 `MakeHealingSalve("healingsalve", …)` 注册，`prefabs/bandage_butterflywings.lua`、`prefabs/tillweedsalve.lua` 各以 `Prefab(…)` 注册，三者的 `fn` 都添加 `inventoryitem`、`stackable`（`STACK_SIZE_SMALLITEM`）、`healer` 和 `MakeHauntableLaunch`，所以都能 `c_spawn` 在鼠标位置生成、`c_give(<ID>, count)` 给出堆叠物品。`c_save()` 保留位置、ID、堆叠数和湿度。同文件的 `healingsalve_acid`（黏糊糊的药膏）和 `healingsalve_fumarole`（避火膏）也已补充，同样可以 `c_spawn`、`c_give` 和 `c_save()`；它们的 `healingsalve_acidbuff`、`healingsalve_fumarolebuff` 和 `tillweedsalve_buff` 不是独立物品，由对应的药膏挂在目标上（`debuffable`），不能 `c_spawn`。

2026-12-13 补充 `bandage`（蜂蜜药膏）。原版 `prefabs/bandage.lua` 以 `Prefab("bandage", fn, assets)` 注册，`fn` 添加 `stackable`（`STACK_SIZE_SMALLITEM`）、`inspectable`、`inventoryitem`、`healer`（`HEALING_MEDLARGE`）和 `MakeHauntableLaunch`，所以 `c_spawn("bandage")` 在鼠标位置生成、`c_give("bandage", count)` 给出堆叠物品（省略数量时一个）。`c_save()` 保留位置、ID、堆叠数和湿度。

2026-12-13 补充 `lunarplant_kit`（亮茄修补套件）。原版 `prefabs/forge_repair_kits.lua` 由 `MakeKit("lunarplant_kit", FORGEMATERIALS.LUNARPLANT)` 注册，`fn` 添加 `inventoryitem`、`stackable`（`STACK_SIZE_LARGEITEM`）和 `forgerepair`，所以 `c_spawn("lunarplant_kit")` 在鼠标位置生成、`c_give("lunarplant_kit", count)` 给出堆叠物品（省略数量时一个）。`c_save()` 保留位置、ID、堆叠数和湿度。同文件的 `voidcloth_kit`、`wagpunkbits_kit` 没有对应的可修复装备，未移植；`recipes.lua` 的配方需要 `lunar_forge` 科技站，同样未移植。

2026-12-27 补充 `sketch.lua` 的 45 个 prefab，并把 `sketch` 从静态地面美术改为完整移植。原版 `prefabs/sketch.lua` 返回 `Prefab("sketch", fn)` 和 `SKETCHES` 每行一个 `Prefab(v.item.."_sketch", MakeSketchPrefab(i))`，`fn` 里 `SetPrefabName("sketch")` 并添加 `inventoryitem`，所以都能 `c_spawn` 和 `c_give`，得到的实体和存档 ID 是 `sketch`。`c_save()` 保留 `named` 和 `sketchitem`；`sculptingtable` 另存 `craftingstation`。`tests/integration/sketch.test.ts` 验证两条命令、地面与物品栏的 `c_save` 往返、全部 45 个 prefab 的录制对照和雕刻台。

2026-12-27 补充 `bundlewrap_blueprint`，并把 `blueprint` 从静态地面美术改为完整移植。原版 `prefabs/blueprint.lua` 为每个可学配方注册 `<配方>_blueprint`，`fn` 里 `SetPrefabName("blueprint")` 并添加 `inventoryitem`，所以 `c_spawn("bundlewrap_blueprint")` 与 `c_give("bundlewrap_blueprint", count)` 都可用，得到的实体和存档 ID 是 `blueprint`。`c_save()` 保留 `named`、`recipetouse`、`is_rare`。`tests/integration/blueprint.test.ts` 验证两条命令、地面与物品栏的 `c_save` 往返和录制对照。

2026-12-26 补充 `beef_bell`（皮弗娄牛铃）。原版 `prefabs/beef_bell.lua` 返回 `Prefab("beef_bell", RegularFn, ...)` 与 `Prefab("shadow_beef_bell", ShadowFn, ...)`，两者都有 `inventoryitem`，可 `c_spawn` 和 `c_give`。项目原先只有静态地面美术，现在 `beef_bell` 按 `RegularFn` 接入 `leader`、`useabletargeteditem`、`migrationpetowner`，两条命令的语法不变；`shadow_beef_bell` 未移植。`c_save()` 在铃铛记录里写 `beef_record`。`tests/integration/beefBell.test.ts` 验证 `c_spawn`、`c_give`、`c_save` 往返（地面与物品栏各一只绑着牛的铃铛）和录制对照。

2026-12-26 补充 `bomb_lunarplant`（亮茄炸弹）。原版 `prefabs/bomb_lunarplant.lua` 返回 `Prefab("bomb_lunarplant", fn, assets, prefabs)` 与 `Prefab("bomb_lunarplant_explode_fx", fxfn, assets)`。前者添加 `inventoryitem`、`stackable`（默认 `STACK_SIZE_MEDITEM` 20）和 `equipstack` 的手部 `equippable`，所以 `c_spawn("bomb_lunarplant")` 在鼠标位置生成、`c_give("bomb_lunarplant", count)` 给出一堆。`c_save()` 保留位置、ID、数量和湿度；飞行中的炸弹和爆炸特效 `persists = false`，不入档。没有原版皮肤。未接入：`reticule`（`ReticuleTargetFn`，手柄瞄准）、爆炸的震屏与闪屏、`TOSS_MAP`、`throw_keep_equip`、目标的位面防御（`planardefense`）。

2026-12-27 补充 `voidcloth_umbrella`（暗影伞）。原版 `prefabs/voidcloth_umbrella.lua` 返回 `Prefab("voidcloth_umbrella", UmbrellaFn, assets, prefabs)` 与 `Prefab("voidcloth_umbrella_fx", FollowSymbolFxFn, assets)`。前者有 `inventoryitem` 和手部 `equippable`，`c_spawn("voidcloth_umbrella")` 在鼠标位置生成，`c_give("voidcloth_umbrella", count)` 给出独立的伞；后者只由装备回调生成，项目不提供单独的 `c_spawn`。`c_save()` 保留位置、`fueled.fuel`（损坏时为 0）、`machine.ison` 和湿度；没有原版皮肤。未移植：`SetOnEquipToModel`、修补套件 `voidcloth_kit`；洞穴酸雨未移植，`isacidraining` 始终为假，所以酸雨回充暂不触发。

2026-12-13 补充 `pickaxe_lunarplant`（亮茄粉碎者）。原版 `prefabs/pickaxe_lunarplant.lua` 以 `Prefab("pickaxe_lunarplant", fn, assets, prefabs)` 注册，构造函数添加 `inventoryitem` 和手部 `equippable`，所以 `c_spawn("pickaxe_lunarplant")` 在鼠标位置生成、`c_give("pickaxe_lunarplant", count)` 给出独立工具（省略数量时一把）。`c_save()` 保留位置、ID、耐久（损坏时为 0）和湿度；没有原版皮肤。依赖未移植接口的部分：`lunarplant_tentacle_weapon`（需要沃姆伍德技能树 `skilltreeupdater`，生成 `lunarplanttentacle`）、战斗对 `planardamage` 的结算（`combat.lua` 的 spdamage 与 `planardefense`）、`show_broken_ui` 的物品栏损坏图标。

2026-12-13 补充农田 `slow_farmplot`／`fast_farmplot` 与作物 `plant_normal`。`prefabs/farmplot.lua` 用 `plot(2)`／`plot(3)` 注册两种农田，`recipes.lua` 只有它们的 `DeconstructRecipe`，原版不能制作，只能 `c_spawn`；`fn` 没有 `inventoryitem`，`c_give` 拒绝。`prefabs/plant_normal.lua` 的 `MakePlant("plant_normal", …)` 注册作物，`MakeFX` 注册 `plant_dug_small_fx`／`plant_dug_medium_fx`／`plant_dug_large_fx`，都没有 `inventoryitem`。项目接入这些 ID 的 `c_spawn`、农田与单独作物的 `c_save()` 与读档：农田存 `burnt`、`savedrotation` 和 `grower`（`crops` 为各作物的 `GetSaveRecord` 加 `x`／`z`，以及 `cycles_left`），作物存 `crop` 与 `witherable`；特效 `persists = false` 不入档。种子带 `plantable` 后可对农田 `PLANT`，成熟作物可 `HARVEST`。`plant_normal_ground`、`*_farmplot_placer` 未移植。

2026-12-13 补充 `beefaloherd`、`lightninggoatherd`、`grassgekkoherd`：`prefabs/beefaloherd.lua`、`lightninggoatherd.lua`、`grassgekkoherd.lua` 的 `fn` 只建 Transform（非联网实体），带 `herd`、`NOBLOCK`、`NOCLICK` 标签和 `herd` 组件，没有 inventoryitem，原版可 `c_spawn`、不能 `c_give`。项目三者都接入 `c_spawn`（在鼠标位置生成空牧群，下一次更新收拢 40 码内的成员）、`c_save()` 与读档，`c_give` 拒绝。存档字段只有 `herd:OnSave` 的 `members`（成员 GUID，读档由 LoadPostPass 重新加入）；`beefaloherd` 另存 `mood`（`inmood`、`daysleft`、`moodseasons`、`version`）；`lightninggoatherd` 的 `periodicspawner` 未移植，导入时丢弃。`Cluster_65` 地表快照 `0000000333` 导入 7 个牦牛群、2 个羊群、17 个草壁虎群，洞穴快照有 4 个没有成员的牦牛群。

2026-12-12 补充 `tentacle`：`prefabs/tentacle.lua` 用 `Prefab("tentacle", fn, assets, prefabs)` 注册沼泽触手，`fn` 没有 `inventoryitem`，原版可 `c_spawn("tentacle")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("tentacle")` 拒绝。`fn` 使用 `anim/tentacle.zip` 的 bank／build `tentacle`，构造时 `PlayAnimation("idle")`，由 `SGtentacle` 接管（唤醒／潜地循环、攻击、受击、死亡与冰冻状态）。存档字段：`tentacle.lua` 没有自己的 `OnSave`，只有 `health:OnSave` 的当前血量（源只有 `health`，项目 `Health` 写 `health`／`maxhealth`）。`Cluster_65` 最新地表快照 `0000000333` 有 120 条（血量 105～500），全部导入；洞穴没有。同文件的 `tentaclespike`、`tentaclespots`、`tentacle_arm` 等是独立 prefab，只有共用的资源审计，未在此扩展。

木桨 `oar` 的原版入口是 `prefabs/oar.lua:oar`。项目通过 `c_spawn("oar")` 在鼠标位置生成木桨，通过 `c_give("oar", count)` 发到玩家物品栏，`count` 默认为 1。每把木桨占一个槽，可装备到手部。地面、物品栏和手部的木桨共用 prefab 注册。`c_save()` 保留 ID、地面位置或所在槽、剩余耐久、湿度和 `skinname`。读档播放一次 `idle`，落在无遮挡的海面时显示前后两层循环水波。默认存档地表导入 8 把，洞穴 0 把。

2026-12-08 补充 `rabbit`。原版 `prefabs/rabbit.lua` 用 `Prefab("rabbit", fn, assets, prefabs)` 注册兔子；`fn` 添加 `inventoryitem`（`canbepickedup = false`、`canbepickedupalive = true`），所以原版 `c_spawn("rabbit")` 生成地面上的兔子，`c_give("rabbit")` 直接放进物品栏。项目两个命令都支持，每只占一格；地面、物品栏与读档共用 `rabbit.ts` 的 item prefab。已生成的兔子会寻找地面蔬菜诱饵，在 `SGrabbit` 的 `eat` 状态超时后才吃掉它。`c_save()` 保留 ID、位置或所在槽、`health`、`perishable`（地面暂停、持有时饿死）和 `knownlocations.home`。`Cluster_65` 地表快照 `0000000333` 有 128 个、洞穴快照 `0000000154` 有 13 个，全部导入。兔人化（`shadow_trap` 的 `ms_forcenightmarestate`、疯狂视角的 `beard_monster`）、烹饪、溺水和 `rabbithole` 未移植。

2026-12-01 补充 `evergreen_sparse`。原版 `prefabs/evergreens.lua` 用 `tree(name, "sparse", stage)` 注册四个世界 ID。`c_spawn("evergreen_sparse")` 随机选 1～3 阶段，`evergreen_sparse_short`、`evergreen_sparse_normal`、`evergreen_sparse_tall` 指定阶段，`SetPrefabName` 将四者统一为 `evergreen_sparse` 入档。没有 `inventoryitem`，`c_give("evergreen_sparse")` 会拒绝。`c_save()` 保存位置、阶段、树桩／烧毁状态、腐朽计时和月雹积层。最新源档地表导入 402/402，洞穴 0/0。

2026-12-01 补充 `pinecone_sapling`。原版 `prefabs/planted_tree.lua:183` 用 `sapling_fn` 注册世界实体，支持 `c_spawn("pinecone_sapling")`，构造函数没有 `inventoryitem`，所以 `c_give("pinecone_sapling")` 会拒绝。松果可用 `c_give("pinecone", count)` 入栏，在光标槽右键部署成幼苗。`c_save()` 保留幼苗的位置、ID 和 `timer.grow` 的剩余时间、初始时长、暂停状态。最新源档地表导入 1/1，洞穴 0/0。

2026-12-01 补齐普通锅料理。`prefabs/preparedfoods.lua` 遍历 `preparedfoods` 调用 `MakePreparedFood`，为每条声明注册带 `inventoryitem` 的 prefab。项目从同一份料理声明注册 68 个 `c_spawn` ID，并支持 `c_give("bonestew", 2)` 等入栏命令。有保质期的料理在 `c_save()` 中保存新鲜度，读档继续计时。

2026-12-01 补充 `rabbithouse`。原版 `prefabs/rabbithouse.lua` 通过 `Prefab("rabbithouse", fn, assets, prefabs)` 注册兔屋，并注册 `MakePlacer("rabbithouse_placer", …)`；`fn` 没有 `inventoryitem`，原版可 `c_spawn("rabbithouse")`，`c_give` 时 `inventory:GiveItem` 拒绝它。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("rabbithouse")` 拒绝。`rabbithouse_yule_glow_fx`（`prefabs/rabbithouse_yule_glow_fx.lua`）是 `rabbithouse_yule` 皮肤的 `init_fn` 生成的 `persists = false` 子实体，随皮肤出现，不单独暴露 `c_spawn`，也不入档。存档字段：`OnSave` 的 `burnt`（存为 `building.burnt`）；`skinname` 限 `rabbithouse_carrat`、`rabbithouse_hallowed`、`rabbithouse_yule`。`spawner:OnSave` 的 `child`／`childid`（兔人）在导入时校验后丢弃（兔屋的 spawner 子实体恢复尚未移植，独立 `bunnyman` 已接入）。`Cluster_65` 洞穴快照 `0000000154` 有 52 个，全部导入；地表快照没有。

2026-12-01 补充 `wateringcan`。原版 `prefabs/wateringcan.lua` 用 `MakeWateringCan` 注册 `Prefab("wateringcan", fn, assets, prefabs)`，同一文件还注册了 `premiumwateringcan`，后者未移植。构造函数添加 `inventoryitem` 和手部 `equippable`，`finiteuses:SetUses(0)` 让新壶为空。项目支持 `c_spawn("wateringcan")` 在鼠标位置生成空壶，`c_give("wateringcan", count)` 给出独立空壶，默认一个。`c_save()` 保存 ID、位置、皮肤和 `finiteuses.uses`；原版 `SetDoesNotStartFull` 让空壶也写入 0，读档后仍为空壶。

2026-12-01 补充 `multitool_axe_pickaxe`。原版 `prefabs/axe_pickaxe.lua` 通过 `Prefab("multitool_axe_pickaxe", fn, assets)` 注册多用斧镐，构造函数添加 `inventoryitem` 和手部 `equippable`。项目支持 `c_spawn("multitool_axe_pickaxe")` 在鼠标位置生成和 `c_give("multitool_axe_pickaxe", count)` 给出独立工具，省略数量时给一把。`c_save()` 保留位置、ID、皮肤及剩余耐久。

2026-12-01 补充 `glasscutter`。原版 `prefabs/glasscutter.lua` 通过 `Prefab("glasscutter", fn, assets)` 注册，`fn` 添加 `inventoryitem` 和手部 `equippable`。项目的 `c_spawn("glasscutter")` 在鼠标位置放下一把，`c_give("glasscutter", count)` 给予指定数量的独立玻璃刀，默认一把。`c_save()` 保存实例 ID、位置（地面形态）、剩余耐久和皮肤。源档最新地表和洞穴分别导入 10 把和 4 把。

2026-11-30 补充 `sewing_mannequin`：`prefabs/sewing_mannequin.lua` 注册 `Prefab("sewing_mannequin", fn, assets, prefabs)` 与 `MakePlacer("sewing_mannequin_placer", …)`；`fn` 没有 `inventoryitem`，原版可 `c_spawn("sewing_mannequin")`，`c_give` 时 `inventory:GiveItem` 拒绝它。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("sewing_mannequin")` 拒绝（`debugCommands.ts` 现按配方的 `placer` 拒绝所有世界建筑）。存档字段：`OnSave` 的 `burnt`（存为 `building.burnt`）、`savedrotation` 的 `rotation`，以及 `inventory:OnSave` 的已装备物品（`inventory.equip`，按 `EQUIPSLOTS` 名；`maxslots` 为 0，`items` 总为空）；`skinname` 限 `sewing_mannequin_an`。`Cluster_65` 地表快照 `0000000333` 有 2 个，均导入：一个戴 `mask_dollhat`（其 `costume_doll_body` 项目没有，记入 `containerItems.skipped`），一个戴 `skeletonhat`、朝向 -77.5°；洞穴快照没有。

2026-11-29 补充 `krampus_sack`。`prefabs/krampus_sack.lua` 注册物品 prefab，装备在身体槽，`containers.lua` 的循环为 14 个槽。重导入 `Cluster_65` 恢复了 11 个玩家快照的已装备背包和包内物品，以及洞穴快照 `0000000149` 中的 1 个地面背包。

2026-11-28 补充 `rock_avocado_bush` 读档导入：`prefabs/rock_avocado_bush.lua` 的 `rock_avocado_bush` 此前已接入 `c_spawn`（见 2026-10-14），本次接入源存档导入：`on_save` 的 `burning`（燃烧时写 `true`）和组件的 `growable`（`stage` 1～4、`time`、`sleeptime`）、`pickable`（`picked`、`cycles_left`／`max_cycles`）、`witherable`（`withered`、`restore_cycles` 等）随存档保存；`lunarhailbuildup`（`SetLunarHailBuildupAmountSmall`，未移植）校验后丢弃。`Cluster_65` 最新地表快照 `0000000333` 有 36 条（全部导入，含 17 条枯萎、若干已采／贫瘠），洞穴没有。另把 bank／build、clip、四阶段再生时长等运行数据改为从生成的 schema 读取。同日补 `rock_avocado_fruit_sprout_sapling`（芽部署后的幼苗，`prefabs/rock_avocado_fruit.lua`）：`timer.grow`（`5 * day_time = 1500` 秒）→ `saplingTimer` 随存档导入，计时器已触发、空记录的重载后重新起满计时器；`Cluster_65` 洞穴快照各有 1 株（空记录）。

2026-11-27 补充 `tentacle_pillar`：`prefabs/tentacle_pillar.lua` 以 `Prefab("tentacle_pillar", fn, assets, prefabs)`、`Prefab("tentacle_pillar_atrium", atrium_fn, assets, prefabs)` 注册两个 ID；`fn` 没有 `inventoryitem`，原版可 `c_spawn("tentacle_pillar")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("tentacle_pillar")` 拒绝。`fn` 使用 `anim/tentacle_pillar.zip` 的 bank `tentaclepillar`、build `tentacle_pillar`，`idle` 循环。存档字段：`OnSave` 的 `overtaken`（`inst.overtaken` 为真时写 `overtaken = true`）和 `health:OnSave` 的当前血量（源只有 `health`，项目 `Health` 总写 `health`／`maxhealth`）；`teleporter:OnSave` 的 `{ target, items }` 校验后丢弃（配对未移植）。`Cluster_65` 洞穴快照 `0000000145` 有 10 根（全部 750 血，`teleporter.target` 已配对），导入 10 根；地表快照没有。同文件的 `tentacle_pillar_atrium`，以及触手柱臂 `tentacle_pillar_arm`（`tentacle_arm.lua`）、触手柱孔 `tentacle_pillar_hole`（`tentacle_pillar_hole.lua`）未移植。

2026-11-23 补充 `wood_chair`：`prefabs/furniture_chairs.lua` 的 `AddChair(ret, "wood_chair", "wood_chair", "wood_chair_chair", 4, true, .875, true, "WOOD_CHAIR", nil)` 注册 `Prefab("wood_chair", fn, assets, _prefabs)`、`Prefab("wood_chair_back", backfn, assets)` 和 `MakePlacer("wood_chair_placer", …)`；`kitdata` 为 nil，所以没有 `wood_chair_item`。`fn` 没有 `inventoryitem`，原版可 `c_spawn("wood_chair")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`c_give("wood_chair")` 拒绝；`wood_chair_back` 是 `persists = false` 的 FX 子实体，随椅子生成，不单独暴露 `c_spawn`，也不入档。存档字段：`OnSave` 的 `burnt`（存为 `building.burnt`）和 `savedrotation:OnSave` 的 `rotation`（非 0 时写入，读档由 `LoadPostPass` 恢复四向朝向）；`skinname` 限 `skinprefabs.lua` 的 6 个 `wood_chair_*` 皮肤。`Cluster_65` 地表快照 `0000000315` 有 1 把（`savedrotation.rotation = -74.999984741211`，无皮肤），导入 1 把；洞穴快照没有。同文件的 `wood_stool`、`stone_chair`、`stone_stool`、`hermit_chair_rocking`、`yoth_chair_rocking`（及其 `_item`）未移植。

2026-11-20 补充 `seastack`：`prefabs/seastack.lua` 以 `Prefab("seastack", fn, assets, prefabs)`、`Prefab("seastack_spawner_swell", spawnerfn, …)`、`Prefab("seastack_spawner_rough", spawnerfn, …)` 注册三个 ID；`fn` 没有 `inventoryitem`，原版 `c_spawn("seastack")` 可生成，不能放入物品栏，两个 `seastack_spawner_*` 只是带 `CLASSIFIED` 标签、无组件的生成器，项目不移植。项目只接入 `seastack` 的 `c_spawn`、`c_save()` 与读档，没有 `c_give`。`fn` 使用 `anim/water_rock_01.zip` 的 bank `water_rock01`、build `water_rock_01`；`UpdateArt` 按 `stackid`（1～5）和 `workable.workleft`（>6 `_full`，否则 `_low`；`_med` 只在上层设置 `has_medium_state` 时使用，源中没有设置）声明不循环 clip。`tinted` 为真时显示 `paint_A`／`paint_B` 之一并使用小地图 `seastack_painted.png`。存档字段：源 prefab 的 `stackid`、`tinted`，加组件的 `workable`（`savestate = true`，`maxwork -1`、`workleft 9`）和 `upgradeable`（`WATERPLANT`，`stage 1`、`numupgrades 0`）；项目的 Workable 不写 `maxwork = -1`。`Cluster_65` 地表快照 `0000000315` 有 825 个（19 个 `tinted`，`stackid` 1～5 均有，全部 `workleft 9`），导入 825 个；洞穴没有。未接入：撞船 `on_collide`、采完的 `OnWork` 掉落与 `rock_break_fx`、水草升级 `OnUpgraded`（`waterplant_baby`／`waterplant_destroy`）、`TestForPowderMonkeyTint`、`MakeInventoryFloatable` 的浮力配置和落地更新、投掷速度、作祟回调、声音。

2026-11-20 补充 `spiderden`：`prefabs/spiderden.lua` 以 `Prefab("spiderden", MakeSpiderDenFn(1), assets, prefabs)`、`Prefab("spiderden_2", MakeSpiderDenFn(2), …)`、`Prefab("spiderden_3", MakeSpiderDenFn(3), …)` 注册三个 ID，`MakeSpiderDenFn` 的 `fn` 没有 `inventoryitem`，原版三个 ID 都可 `c_spawn`，都不能放入物品栏。`fn` 调用 `inst:SetPrefabName("spiderden")`，所以三个等级都以 `spiderden` 入档，等级在 `growable.stage`（1～3）。项目只注册 `spiderden` 并接入 `c_save()` 与读档，`c_spawn("spiderden")` 生成阶段 1；`spiderden_2`／`spiderden_3` 不注册，也没有 `c_give`。2026-12-24 起按 `spiderden.lua` 的全部回调行动：昼夜出怪、受击与踏网放蜘蛛、着火、冰冻、死亡、作祟、剃毛、升级、睡袋和 `bedazzlement`。存档字段来自组件：`health: { current, maximum }`（源 `health:OnSave` 只有当前血量）、`growable`（`stage` 1～4、`time`、`sleeptime`、`usetimemultiplier`）、`childspawner`（巢内与应急数量、外出蜘蛛的 ID、`spawning`／`regening`／`queued_spawn` 及计时）、`worldsettingstimer` 的两个 `ChildSpawner_*` 计时器、`upgradeable`（`numupgrades`、`stage`）、`bedazzlement.bedazzled` 和 `shaveable.prize_count`。`spiderqueen` 未移植：到第 4 阶段按源码 `SPAWN_SPIDERQUEEN` 为假的分支停在大巢外观。`Cluster_65` 地表快照 `0000000315` 有 22 个 `spiderden`（全部阶段 3、1000 血、巢内 9 只、应急 8 只），洞穴会话最新快照有 17 个，全部导入。

2026-11-28 补充 `dropperweb`：`prefabs/dropperweb.lua` 以 `Prefab("dropperweb", fn, assets, prefabs)` 注册，`fn` 没有 `inventoryitem`，原版可 `c_spawn`，不能放入物品栏。项目接入 `c_spawn("dropperweb")`、`c_save()` 与读档，没有 `c_give`。它没有 AnimState，只有小地图图标和半径 5 的 `GroundCreepEntity`。没有 `OnSave`：存档为 `health: { current, maximum }`（默认上限 100）和 `childspawner` 的 `childreninside`、`emergencychildreninside`；`worldsettingstimer` 校验后丢弃。`Cluster_65` 洞穴快照 `0000000154` 有 131 个，全部导入；地表没有。

蜂巢和杀人蜂巢分别从 `prefabs/beehive.lua`、`prefabs/wasphive.lua` 注册，都是世界形态。 `c_spawn("beehive")` 和 `c_spawn("wasphive")` 无额外参数， `c_give` 拒绝两个 ID。普通巢平时最多 5 只，春季最多 7 只，杀人蜂巢最多 5 只，两种巢各有 8 个应急名额。 `c_save()` 和重载保留实体 ID、位置、血量、巢内数量和出蜂／再生计时。命中、冻融、作祟及死亡使用各自的原版回调分支。独立的蜜蜂与杀人蜂 prefab 尚未注册到游戏场景，蜂巢出蜂请求到达通用组件，源存档的外出子实体引用校验后省略。
2026-11-19 补充 `oasislake`：`prefabs/oasislake.lua` 注册 `Prefab("oasislake", fn, assets, prefabs)`，`fn` 没有 `inventoryitem`，原版可 `c_spawn("oasislake")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档：`OnSave` 只在 `regrowth` 为假时写 `regrowth = false`，存为 `oasislake.regrowth`；`OnLoad` 对没有该字段的记录置 `regrowth = true`；`fishable:OnSave` 的 `fish` 随组件存档（`maxfish` 设为 15 而 `fishleft` 仍是构造时的 10，所以新湖总写 `fish = 10`）。`c_spawn` 的湖不走 `OnLoad`，保存时写 `regrowth = false`。`Cluster_65` 地表快照 `0000000315` 有 1 个（无存档数据），导入 1 个；洞穴快照没有。
2026-11-19 补充 `support_pillar`：`prefabs/support_pillar.lua` 以 `MakePillar("support_pillar", "support_pillar", "support_pillar")` 注册 `Prefab(name, fn, assets, prefabs)`，`fn` 没有 `inventoryitem`，原版可 `c_spawn("support_pillar")`，不能放入物品栏（建造用的是 `support_pillar_scaffold`，未移植）。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`OnSave` 的 `reinforced` 存为 `supportPillar.reinforced`，`constructionsite` 的 `materials.rocks` 随组件存档；`regen` 只由未移植的 `support_pillar_dreadstone` 写入。`c_spawn` 的新柱子没有石料，播 `idle_4`，不写任何存档字段。同文件的 `support_pillar_dreadstone`、两个脚手架和放置器未移植。`Cluster_65` 洞穴快照 `0000000145` 有 4 根（石料都是 40，`reinforced` 为 5～9），导入 4 根；地表快照没有。

2026-11-20 补充 `shadow_forge`：`prefabs/shadow_forge.lua` 注册 `Prefab("shadow_forge", fn, assets, prefabs)`，同文件的 `shadow_forge_kit`（`MakeDeployableKitItem`）与 `shadow_forge_kit_placer` 不移植。只可 `c_spawn("shadow_forge")`，`c_give` 拒绝；`c_save()` 只保存 ID 与位置（源没有 `OnSave`，`workable` 不设 `savestate`）。原版 `onhit` 播放的 `hit_close` 在 `shadow_forge` bank 中不存在（bank 里是 `hit_closed`）。

`livingtree` 由 `prefabs/livingtree.lua:219` 注册。项目支持 `c_spawn("livingtree")`，在鼠标位置生成，无额外参数。`c_give("livingtree")` 会被拒绝。`c_save()` 保留 ID、变换、树桩和烧焦标志，以及树干上的月雹积层。燃烧中的树读回时走烧焦分支。

`grassgekko` 由 `prefabs/grassgekko.lua` 注册为 `Prefab("grassgekko", fn, assets, prefabs)`。`fn` 没有 `inventoryitem`，原版可以 `c_spawn("grassgekko")`，但不能放入物品栏。项目支持 `c_spawn("grassgekko")`，在鼠标位置生成，无额外参数；`c_give("grassgekko")` 会被拒绝。`c_save()` 保留实体 ID、位置、`health`、`knownlocations.herd` 和进行中的 `timer.growTail`。读回时由 `OnLoad` 按该计时隐藏尾巴，`SGgrassgekko` 从 `init` 进入 `idle`。

`fruitdragon` 由 `prefabs/fruitdragon.lua` 注册为 `Prefab("fruitdragon", fn, assets, prefabs)`。`fn` 没有 `inventoryitem`，原版可以 `c_spawn("fruitdragon")`，但不能放入物品栏。项目支持 `c_spawn("fruitdragon")`，在鼠标位置生成，无额外参数；`c_give("fruitdragon")` 会被拒绝。`c_save()` 保留实体 ID、位置、`health`、`_is_ripe`、进行中的 `timer.panicing` / `timer.fire_cd` 和 `entitytracker.home`；读回时由 `OnLoad` 按 `_is_ripe` 换回成熟 build，`LoadPostPass` 重新连上家。

`crawlinghorror`、`terrorbeak` 由 `prefabs/shadowcreature.lua` 的 `MakeShadowCreature` 注册。`fn` 没有 `inventoryitem`，`inst.persists = false`；原版可以 `c_spawn`，但不能放入物品栏，也不进存档。项目支持两者的 `c_spawn`，在鼠标位置生成，无额外参数；`c_give` 会被拒绝；`c_save()` 不写入它们（与原版相同）。理智清醒的玩家看不见它们（`transparentonsanity`），也只能攻击以自己为目标的那只（`HostileToPlayerTest`）；调试时先降低理智再生成。

`stagehand` 由 `prefabs/stagehand.lua:133` 注册，构造函数只有世界组件。项目支持 `c_spawn("stagehand")`，在鼠标位置生成，无额外参数。`c_give("stagehand")` 会被拒绝。`c_save()` 保留实体 ID、位置、朝向、已有皮肤和可选的 `lunarhailbuildup`。读回时从 `SGstagehand` 的躲藏状态起步，锤击计数由状态图重新初始化。

2026-11-18 补充 `mast_malbatross`：`prefabs/mast.lua` 以 `Prefab("mast_malbatross", malbatrossfn, malbatross_assets, malbatross_prefabs)` 注册，`malbatrossfn` 没有 `inventoryitem`，原版可 `c_spawn("mast_malbatross")`，不能放入物品栏（物品是 `mast_malbatross_item`，未移植）。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`onsave` 的 `rotation`、`is_sail_raised`（及 `burnt`）、`upgradeable` 的 `numupgrades`／`stage` 和皮肤随存档保存；灯和避雷针升级的字段未移植。`Cluster_62` 新的地表快照 `0000000302` 有 2 根，但该快照含导入脚本尚不支持的 `ROPE_BRIDGE` 地皮，默认存档 `Cluster_1` 仍由旧快照 `0000000148` 生成，暂时没有桅杆。

2026-11-18 补充 `reeds`：`prefabs/reeds.lua` 以 `MakeReeds("reeds", "reeds", "reeds.png")` 注册 `Prefab("reeds", fn, assets, prefabs)`，`fn` 没有 `inventoryitem`，原版可 `c_spawn("reeds")`，不能放入物品栏（物品是 `cutreeds`）。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档；`reeds.lua` 没有自己的 `OnSave`，存档只有 `pickable`（`picked`、`regrowSeconds` 等）。`Cluster_62` 最新地表快照有 58 株（1 株已采），导入 58 株；洞穴快照没有。

2026-11-18 补充 `atrium_overgrowth`：`prefabs/atrium_overgrowth.lua` 注册 `Prefab("atrium_overgrowth", function() return fn("atrium_overgrowth") end, assets, prefabs)`，`fn` 没有 `inventoryitem`，原版可 `c_spawn("atrium_overgrowth")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，存档字段 `atriumOvergrowth` 保存 `storyprogress`（1～5，检查时才分配；`getstatus`／`descriptionfn` 未移植，所以 `c_spawn` 的实体不写该字段）；同文件已弃用的 `atrium_idol` 未移植。`Cluster_62` 最新洞穴快照有 4 个，导入 4 个；地表快照没有。

2026-11-27 补充 `atrium_rubble`：`prefabs/atrium_rubble.lua` 注册 `Prefab("atrium_rubble", fn, assets)`，`fn` 没有 `inventoryitem`，原版可 `c_spawn("atrium_rubble")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，存档字段 `atriumRubble` 保存 `animid`（1～2，`fn` 按 `math.random(2)` 选 `idle1`／`idle2`，总是写入）和 `storyprogress`（1～5，`getstatus` 首次检查时分配）。`Cluster_65` 最新洞穴快照有 25 个，导入 25 个；地表快照没有。

2026-11-18 补充 `oceantree_pillar_leaves`：`prefabs/oceantree_pillar.lua` 以 `Prefab("oceantree_pillar_leaves", leaves_fn, assets)` 注册，`AddNetwork`、没有 `inventoryitem`，原版可 `c_spawn`，不能放入物品栏；`persists = false`，`c_save()` 不保存。项目接入 `c_spawn`（`leaf_fall_ground` 播一次），`c_save()` 不写入。源码中只有未移植的 `chop_down_tree` → `Dropleafitems` 生成它；`animover` 后移除、在水面改播 `leaf_fall_water` 的回调未移植，因此 `c_spawn` 的落叶停在最后一帧、不会自行消失。`Cluster_62` 快照中没有。

2026-11-17 补充 `oceantree_pillar_ripples`、`oceantree_pillar_roots`：`prefabs/oceantree_pillar.lua` 以 `Prefab("oceantree_pillar_ripples", ripples_fn, assets)`、`Prefab("oceantree_pillar_roots", roots_fn, assets)` 注册，二者都 `AddNetwork`、没有 `inventoryitem`，原版可 `c_spawn`，不能放入物品栏；`persists = false`，`c_save()` 不保存。项目接入两者的 `c_spawn`（单独生成一个不入档的特效），`c_save()` 不写入，读档时由 `oceantree_pillar` 的 `fn` 重新生成并用 `entityParent` 挂到柱子上。`Cluster_62` 快照中没有这两个 prefab。

2026-11-17 补充 `oceantree_pillar`：`prefabs/oceantree_pillar.lua` 注册 `Prefab("oceantree_pillar", fn, assets, prefabs)`，`fn` 没有 `inventoryitem`，原版可 `c_spawn("oceantree_pillar")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，存档字段 `oceantreePillar` 保存 `droppedvines`；同文件的 `oceantree_pillar_ripples`、`oceantree_pillar_roots`、`oceantree_pillar_leaves` 已移植（见上两条）。`Cluster_62` 最新地表快照有 1 个，导入 1 个；洞穴快照没有。

2026-11-16 补充 `oceanvine_deco`：`prefabs/oceanvine_deco.lua` 注册 `Prefab("oceanvine_deco", commonfn, assets, prefabs)`，`commonfn` 没有 `inventoryitem`，原版可 `c_spawn("oceanvine_deco")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，存档保留 `animnum`（1～6）。`Cluster_62` 最新地表快照有 66 根，导入 66 根；洞穴快照没有。

2026-11-16 补充 `oceanvine`：`prefabs/oceanvine.lua` 注册 `Prefab("oceanvine", commonfn, assets, prefabs)`，`commonfn` 没有 `inventoryitem`，原版可 `c_spawn("oceanvine")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，存档只有 `pickable`（`picked`、`regrowSeconds`）；同文件的 `oceanvine_patch` 未移植。`Cluster_62` 最新地表快照有 45 根，导入 45 根；洞穴快照没有。

2026-11-16 补充 `oceantree`：`prefabs/oceantree.lua` 的 `tree("oceantree", 0)` 注册 `Prefab("oceantree", fn, assets, prefabs)`，`fn` 没有 `inventoryitem`，原版可 `c_spawn("oceantree")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，存档保留 `growable`（阶段 1～3、剩余时间、休眠时间）和 `oceantree` 字段（`no_grow`、`buds`、`buds_used`、`supertall_growth_progress`）。同文件的 `oceantree_short`／`_normal`／`_tall`／`_burnt`／`_stump`（`SetPrefabName` 后都以 `oceantree` 入档）、`oceantree_ripples_*`、`oceantree_roots_*`、`oceantree_falling` 未移植。`Cluster_62` 最新地表快照有 48 棵，导入 48 棵；洞穴快照没有。

2026-11-16 补充 `watertree_pillar`：`prefabs/watertree_pillar.lua` 注册 `Prefab("watertree_pillar", fn, assets, prefabs)`，`fn` 没有 `inventoryitem`，原版可 `c_spawn("watertree_pillar")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，存档字段 `watertreePillar` 保存 `num_oceantreenuts`、`last_ram_time`、`cocoons_to_regrow`、`childspawner.childreninside` 和 `timer`；同文件的 `watertree_pillar_ripples`、`watertree_pillar_roots` 是不入档的子实体，未移植。`Cluster_62` 最新地表快照有 9 个，导入 9 个；洞穴快照没有。

2026-11-15 补充 `moon_fissure`：`prefabs/moon_fissure.lua` 注册 `Prefab("moon_fissure", fn, assets, prefabs)`，`fn` 没有 `inventoryitem`，原版可 `c_spawn("moon_fissure")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，没有 OnSave 和组件存档字段；同文件的 `moon_fissure_plugged` 未移植。`Cluster_62` 最新地表快照有 70 个，导入 70 个；洞穴快照没有。

2026-11-21 补充 `moon_fissure_fx`：`prefabs/moon_fissure.lua` 的 `Prefab("moon_fissure_fx", fx_fn, assets)`，`persists = false`、标签 `DECOR`／`NOCLICK` 的发光子实体，原版可 `c_spawn("moon_fissure_fx")`。项目接入 `c_spawn`：随 `moon_fissure` 生成并 `entityParent` 挂到裂隙上，`UpdateState` 按月亮盈亏切换 `low`／`med`／`high`／`full`／`backing` 图层；不入档，没有 `c_give`。

2026-12-12 补充 `moon_altar`（`prefabs/moon_altar.lua`）。`c_spawn("moon_altar")` 创建阶段 1 的世界祭坛，`c_save()` 保留 ID、位置、阶段、强制激活标记、工作量和积层。`c_give("moon_altar")` 会被拒绝。三个独立部件 `moon_altar_glass`、`moon_altar_seed`、`moon_altar_idol` 可 `c_spawn` 或 `c_give`，最大堆叠为 1，携带时装备在身体槽。玻璃嵌入裂隙，种子与雕像依次装配到祭坛。`moon_altar_link_fx_spawner` 与 `moon_altar_link_fx` 可单独 `c_spawn`，只用于世界效果且不入档。

2026-11-05 补充其余石柱：`prefabs/pillar.lua` 的 `pillar_cave`、`pillar_cave_flintless`、`pillar_cave_rock`、`pillar_algae`，`atrium_pillar.lua` 的 `pillar_atrium`，`archive_pillar.lua` 的 `archive_pillar`，`vault_pillar.lua` 的 `vault_pillar`，`monkeypillar.lua` 的 `monkeypillar` 都没有 `inventoryitem`，原版可 `c_spawn`，不能放入物品栏。项目接入这些世界实体的 `c_spawn`、`c_save()` 与读档；`archive_pillar` 保留 `broken`，`vault_pillar` 保留 `capped`／`broken`，`monkeypillar` 保留 `pillar_id`。

2026-11-05 补充 `pillar_ruins`：`prefabs/pillar.lua` 注册 `Prefab("pillar_ruins", makefn("pillar_ruins", true), ...)`，`makefn` 没有 `inventoryitem`，原版可 `c_spawn("pillar_ruins")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，没有组件字段；`Cluster_62` 最新洞穴快照有 36 个，导入 36 个。

2026-11-04 补充 `cave_hole`：`prefabs/cave_hole.lua` 注册 `Prefab("cave_hole", fn, assets, prefabs)`，`fn` 没有 `inventoryitem`，原版可 `c_spawn("cave_hole")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`allowspawn` 随存档保留；`cave_hole_surface` 是不入档的子实体，不能 `c_spawn`。`Cluster_62` 最新洞穴快照有 15 个，导入 15 个。

2026-11-04 补充 `moonglass_rock`：`prefabs/rocks.lua` 注册 `Prefab("moonglass_rock", rock_moon_glass, ...)`，`baserock_fn` 没有 `inventoryitem`，原版可 `c_spawn("moonglass_rock")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，`rock_type` 随存档保留；`Cluster_62` 最新地表快照有 17 个，导入 17 个。

2026-10-28 补充 `dragonfly_spawner`：`prefabs/dragonfly_spawner.lua` 注册无美术、无库存组件的世界实体，可用 `c_spawn("dragonfly_spawner")`，不能 `c_give` 入栏。`Cluster_62` 最新地表快照有 1 个生成器，保存 `childreninside=1`、`queued_spawn=true`；现导入并在活动区唤醒后按 `components/childspawner.lua` 的排队分支生成 `dragonfly`。`c_save()` 保留生成器、子代引用和再生计时器；代表性单测覆盖休眠唤醒、保存重载及子代移除后的再生。

2026-10-27 补充 `dragonfly`：`prefabs/dragonfly.lua` 注册 `Prefab("dragonfly", fn, assets, prefabs)`，`fn` 没有 `inventoryitem`，原版可 `c_spawn("dragonfly")`，不能放入物品栏。项目接入该世界实体的 `c_spawn`、`c_save()` 与读档，由 `packages/prefab/tests/dragonfly.test.ts` 核对 ID、位置和组件字段；2026-12-24 起按 `SGdragonfly.lua` 与 `dragonflybrain.lua` 行动，组件记录直接写在 `components` 下，不再嵌套在 `components.dragonfly`。当前 `Cluster_62` 最新快照只在 `dragonfly_spawner.childspawner.childreninside` 记录待生成子代，没有独立 `dragonfly` 实体，导入保持 0→0。

2026-10-27 补充 `beequeenhivegrown`：`prefabs/beequeenhive.lua` 的 `Prefab("beequeenhivegrown", fn, assets, prefabs)` 注册世界实体，`fn` 没有 `inventoryitem`。原版 `c_spawn("beequeenhivegrown")` 可生成；`c_give` 会先生成实体，但不能放入物品栏。项目接入 `c_spawn`、`c_save()` 及读档，保存 `workable` 和可选的 `hiveregen` 计时器；`beequeenhivegrown.test.ts` 在 vitest 中验证 `c_spawn`、`c_save()` 导出与重载后的 ID、位置、工作量和计时器。同文件的 `beequeenhive` 基座与蜂后生成路径当时未接入，见 2026-12-27 的条目。

2026-12-26 按录制的 Lua 重新对齐 `beequeenhivegrown`：命令语法不变。计时器存档字段由 `beeQueenHiveTimer` 改为组件名 `timer`；锤击新增音效、`honey_splash` 和蜂蜜／蜂巢掉落，蜂蜜层级改为隐藏 `honey0`～`honey3` 图层（原先误作符号，没有显示效果）。`beequeenhivegrown.test.ts` 验证 `c_spawn`、`c_give` 拒绝、`c_save()` 重载，并逐场景对照 Lua 录制。

2026-12-27 补充 `beequeen` 与 `beeguard`：`prefabs/beequeen.lua`、`prefabs/beeguard.lua` 注册的世界实体都没有 `inventoryitem`，可 `c_spawn("beequeen")`、`c_spawn("beeguard")`，不能 `c_give`。`beequeen.test.ts` 验证两者的 `c_spawn`、`c_give` 拒绝、`c_save()` 重载后的 ID、位置、生命、计时器与从属关系，并逐场景对照 Lua 录制；`honey_trail` 不入档。`beequeenhivegrown` 的锤击现在会召出蜂后，`beequeenhivegrown.test.ts` 覆盖该分支。

2026-12-27 补充 `beequeenhive`（蜂巢基座）：`prefabs/beequeenhive.lua` 的 `base_fn` 注册世界实体，没有 `inventoryitem`，可 `c_spawn("beequeenhive")`，不能 `c_give`。`beequeenhive.test.ts` 验证 `c_spawn`、`c_give` 拒绝、`c_save()` 重载后的 ID、位置、生长计时与基座—蜂巢关联，并逐场景对照 Lua 录制。

2026-10-25 源存档散落物品美术：`groundItems.json.staticItems` 的 63 个条目按各自 `source` 指向的 prefab Lua 核对 bank/build/clip，原版均为 inventoryitem 路径；雕塑头另外有 heavy。项目此次复用原有地面物品路径增加 `c_spawn("ID")` 展示，完整 ID 列表见 [README 调试说明](../README.md)，不为这些新美术增加库存／拾取／装备／使用交互。现有帽子等库存支持保持原路径。源 `bullkelp_beachedroot` 的拾取回调会替换成 kelp 和 bullkelp_root，本次不移植该回调；扑克牌不移植 flipdeck、playingcard 组件和库存 OverrideImage。实体按各自 prefab ID 的 components.stack 保存数量、源皮肤及白名单外观变体；`groundItemArt.test.ts` 验证 c_spawn、c_save ZIP 导出及重载，`import-ground-items.py --check` 验证全部 bank/clip 引用及源资源字节。

核对日期：2026-10-07。依据本地 DST Lua 源码，整理原版命令的适用条件与 prefab ID；没有运行 DST 引擎验证。

源码根目录：`/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts/`。下文 `prefabs/*.lua`、`components/*.lua` 等路径均相对于该目录，行号对应本次读取的源码版本。

清单覆盖项目 [groundItems.json](../packages/prefab/src/groundItems.json) 的 238 个 ID、[hats.json](../packages/prefab/src/hats.json) 的 86 个玩家帽子 ID，以及本次查看的 57 个世界实体和部分生物、特殊实体。2026-10-08 补充核对三色生／熟蘑菇的六个物品 ID，2026-10-11 补充核对 `book_silviculture`、`book_rain`、`book_moon`、`dug_sapling`、`dug_sapling_moon`、`marble`、`moon_tree_blossom`、`moonbutterfly`、`moonbutterflywings` 和 `sculptingtable`，2026-10-12 补充核对 `bird_egg`、`rottenegg`，并确认 `birdcage` 与四种鸟的入栏形态，2026-12-30 补充核对 `book_tentacles`、`willow_ember` 和 `pumpkin_bomb`。它是已核对范围的快照，不是 DST 全量 prefab 注册表，也不是项目当前命令支持列表。

## 分类汇总

| 类别 | 原版 c_spawn | 原版 c_give 的入栏结果 | 代表 prefab ID |
| --- | --- | --- | --- |
| 普通材料、食物 | 可生成 | 可入栏 | `cutgrass`、`twigs`、`rocks`、`seeds`、`meatballs` |
| 工具、玩家帽子 | 可生成 | 可入栏 | `torch`、`hammer`、`lantern`、`reskin_tool`、`footballhat` |
| 有 inventoryitem 的生物 | 可生成 | 可入栏；角色与状态影响后续操作 | `rabbit`、`crow`、`bee`、`butterfly`、`fireflies`、`spider` |
| 建筑、植物、地形实体 | 可生成 | 无 inventoryitem 的实例不能入栏 | `icebox`、`treasurechest`、`grass`、`sapling`、`pond` |
| 无 inventoryitem 的生物 | 可生成 | 不能入栏 | `beefalo`、`lightninggoat`、`pigman`、`hound`、`deerclops`、`dragonfly` |
| 部署物品与建成实体 | 两种形态分别生成 | 只有物品形态可入栏 | `wall_stone_item` / `wall_stone`、`farm_plow_item` / `farm_plow` |
| 特殊持有或转换 | 可生成 | 需看容器限制与拾取回调 | `backpack`、`bernie_active` |
| 皮肤注册项 | DebugSpawn 排除 is_skin 项 | 同样不能通过 DebugSpawn 生成 | 使用基础 prefab 的换肤流程 |

## 月岩雕像与天体传送门

`c_spawn("moonrockidol")` 和 `c_give("moonrockidol", 1)` 创建同一个物品 prefab。可对 `c_spawn("multiplayer_portal_moonrock")` 生成的地表传送门供奉。见 `tests/integration/moonPortal.test.ts` 的地面与手持物品存档往返、洞穴拒绝、引导中断和角色替换测试。

换为沃拓克斯时的初始物品 `wortox_soul` 支持 `c_give("wortox_soul", 2)` 和 `c_spawn("wortox_soul")`，前者存档，后者在地面触发治疗并消失。`willow_ember` 同样可 `c_give` 和 `c_spawn`：随身的存档，地面的一天后消散、不存档。

## 命令实现与判断依据

两种命令共用 `DebugSpawn`，没有互斥的 prefab 分类白名单。项目的 `c_spawn` 同样把实体放在 `ConsoleWorldPosition()`，即鼠标指向的地面点；鼠标不在地面上时命令失败，提示“生成失败：鼠标没有指向地面”，不生成实体。`c_give` 在生成后进一步尝试交给玩家，因此“c_give 不能入栏”不代表完全没有生成实体。

| 源码位置 | 核对结果 |
| --- | --- |
| `consolecommands.lua:208` | `c_spawn(prefab, count, dontselect)` 循环调用 `DebugSpawn`，默认数量 1，并将 prefab 字符串转为小写；dontselect 控制是否设置调试选中实体。 |
| `consolecommands.lua:486` | `c_give(prefab, count, dontselect)` 取得控制台玩家，调用 `DebugSpawn` 后调用玩家的 `inventory:GiveItem`；数量默认 1，同样将字符串转为小写。 |
| `util.lua:20` | `DebugSpawn` 要求 TheSim / TheInput 存在；加载 prefab 后检查已注册、不是 is_skin、有构造函数；创建实例后要求有 Transform，放到控制台指向的世界位置。 |
| `components/inventory.lua:1029` | `GiveItem` 拒绝没有 inventoryitem 或无效的实例；不会仅因这一入口检查失败而移除已生成实体。 |
| `components/inventory.lua:231` | 普通物品格检查 inventoryitem.cangoincontainer 等条件；特殊游戏模式还有其他限制。 |
| `components/inventory.lua:1058`、`components/inventoryitem.lua:433` | 入栏先执行 OnPickup；回调可能转换、删除实例，不能只凭组件存在判断最终保留的 prefab。 |
| `components/inventory.lua:1177` | 找不到可用格子后还有鼠标持有、溢出容器或掉落等处理；c_give 的返回实体不等于成功进入普通格。 |

以下“可生成”“可入栏”均指正常服务端游戏环境下的静态源码路径；可入栏还以空间和状态条件允许为前提。后续 AI、延迟任务、角色交互和实体生命周期不由这份表保证。

## 地面物品目录

ID 与来源按项目地面资源目录核对，组件证据来自对应 Lua 文件。共用文件的行号指向共用构造实现，不是每个 ID 的独立注册位置。Lua 文件名与 prefab ID 不必相同。

| prefab ID | c_spawn | c_give | inventoryitem 源码 |
| --- | --- | --- | --- |
| `cutgrass` | 可生成 | 可入栏 | `prefabs/cutgrass.lua:33` |
| `dug_grass` | 可生成 | 可入栏 | `prefabs/plantables.lua` 的共享草簇构造分支；可栽种回 `grass` |
| `dug_sapling` | 可生成 | 可入栏 | `prefabs/plantables.lua:88`（`make_plantable` 共享构造） |
| `dug_sapling_moon` | 可生成 | 可入栏 | `prefabs/plantables.lua:88`（`make_plantable` 共享构造） |
| `twigs` | 可生成 | 可入栏 | `prefabs/twigs.lua:41` |
| `log` | 可生成 | 可入栏 | `prefabs/log.lua:50` |
| `cutreeds` | 可生成 | 可入栏 | `prefabs/cutreeds.lua:47` |
| `boards` | 可生成 | 可入栏 | `prefabs/boards.lua:42` |
| `rope` | 可生成 | 可入栏 | `prefabs/rope.lua:61` |
| `cutstone` | 可生成 | 可入栏 | `prefabs/cutstone.lua:33` |
| `marble` | 可生成 | 可入栏 | `prefabs/inv_marble.lua:36` |
| `foliage`、`beardhair`、`scrapbook_page` | 可生成 | 可入栏 | `prefabs/foliage.lua`、`beardhair.lua`、`scrapbook_page.lua`：仅接入地面美术、库存图标和堆叠 40；干燥、雪人装饰、图鉴教学、燃烧等交互未实现 |
| `cutlichen` | 可生成 | 可入栏 | `prefabs/cutlichen.lua`：仅接入地面美术（`algae.zip`）、库存图标和堆叠 40；食用、腐烂和交易未实现 |
| `hutch_fishbowl` | 可生成 | 可入栏（每格一个） | `prefabs/hutch_fishbowl.lua:174–230`。用 `c_spawn("hutch_fishbowl")`、`c_give("hutch_fishbowl")`、`c_save()` 验证世界与物品栏恢复（ID、位置、皮肤、`respawntimeremaining`、跟随者）。领导／召唤 `hutch`；哈奇死亡后 480 秒重生，等待时显示死鱼 |
| `chester_eyebone` | 可生成 | 可入栏 | `prefabs/chester_eyebone.lua`：眼骨，领导／召唤 Chester；存档保留 `EyeboneState` 与重生剩余时间 |
| `cookingrecipecard` | 可生成 | 可入栏 | `prefabs/cookingrecipecard.lua`：仅接入地面美术和图标，不堆叠；随机配方、命名与教学未实现 |
| `sketch`、`chesspiece_*_sketch`（44 种） | 可生成 | 可入栏 | `prefabs/sketch.lua` 的 `fn` 与 `MakeSketchPrefab`：实体都是 `sketch`，不堆叠；命名、图标和交给雕刻台已接入 |
| `blueprint`、`bundlewrap_blueprint` | 可生成 | 可入栏 | `prefabs/blueprint.lua` 的 `MakeAnyBlueprint` 与 `MakeSpecificBlueprint("bundlewrap")`：实体都是 `blueprint`，不堆叠；命名、教学、作祟换配方与燃烧已接入 |
| `trinket_1`～`trinket_46` | 可生成 | 可入栏 | `prefabs/trinkets.lua` 按 `NUM_TRINKETS = 46` 注册的实际 ID：`trinkets.zip` 的编号剪辑与 `inventoryimages.xml` 图标，堆叠 40；可交易、诱饵、弹药、海钓配件等交互未实现 |
| `moon_tree_blossom` | 可生成 | 可入栏 | `prefabs/moontree_blossom.lua` 的 `inventoryitem` 分支 |
| `moonbutterflywings` | 可生成 | 可入栏 | `prefabs/moonbutterflywings.lua` 的 `inventoryitem` 分支 |
| `mole` | 可生成 | 可入栏（活体、每只一槽） | `prefabs/mole.lua` 的 `inventoryitem`、`MakeFeedableSmallLivestock`；地下不可拾取，锤击击晕后可拾取 |
| `carrat` | 可生成 | 可入栏（活体、每只一槽） | `prefabs/carrat.lua:663–817,940`。用 `c_spawn("carrat")`、`c_give("carrat", 2)`、`c_save()` 验证世界与物品栏恢复，颜色按存档恢复 |
| `spider` | 可生成 | 可入栏（活体、每只一槽） | `prefabs/spider.lua:572–754,756–781`（`create_common`、`create_spider`）。地面暂停腐败，入栏后计时；`canbepickedup` 在入睡或被领队牵引时打开，醒来且无领队、停止牵引时关闭。用 `c_spawn("spider")`、`c_give("spider", 2)`、`c_save()` 验证世界与物品栏恢复（ID、位置、生命、家与调查点、进食、头部装备与腐败计时） |
| `rook` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/rook.lua:143–258,289`（`MakeRook` 与 `normal_*_postinit`）。用 `c_spawn("rook")`、`c_save()` 验证世界恢复（ID、位置、生命、`home`、记住的领队）；`c_give("rook")` 被拒绝。同文件的 `rook_nightmare` 见下；遗迹重生 ID 未移植 |
| `deer` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/deer.lua:430–606,700`（`common_fn(nil)`）。用 `c_spawn("deer")`、`c_save()` 验证世界恢复（ID、位置、生命、`herdoffset`、`growantler` 计时、鹿角、迁徙）；`c_give("deer")` 被拒绝。`deer_growantler_fx` 只由鹿角长出时生成 |
| `deer_red`、`deer_blue` | 可生成；`c_spawn("deer_red")`、`c_spawn("deer_blue")` | 无 inventoryitem，不能入栏；`c_give` 被拒绝 | `prefabs/deer.lua:176–397,430–668`（`common_fn(gem)`）、`brains/deergemmedbrain.lua`。没有 `keeper` 时 0.5～2 秒后挣脱锁链（`unshackle`）：掉出 `redgem`／`bluegem`，原地换成 `deer`，留下 `deer_unshackle_fx`；挨打或锁定目标后不挣脱，脱战才挣脱。`c_save()` 保留 ID、位置、生命、`deercast_cd` 计时、`keeper` 与 `keeperoffset`。`klaus` 未移植，游戏内没有会给它下令的 `keeper` |
| `deer_ice_circle`、`deer_fire_circle` | 可生成；`c_spawn("deer_ice_circle")`、`c_spawn("deer_fire_circle")` | 无 inventoryitem，不能入栏 | `prefabs/deer_fx.lua:388–546`。`persists = false`，`c_save()` 不导出。单独生成的冰圈没有 `TriggerFX`，只减速、降温和灭火，不冻结；子特效和蓄力特效 `deer_ice_charge`、`deer_fire_charge` 不开放 `c_spawn` |
| `lavae` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/lavae.lua:85–183`。用 `c_spawn("lavae")`、`c_save()` 验证世界恢复（ID、位置、生命、`selfdestruct` 剩余时间、`mother`）；`c_give("lavae")` 被拒绝。没有 `mother` 时 3 秒内重置并返回熔岩池，原地没有熔岩池则自行移除，因此存档要在生成后立即执行。拖尾 `lavae_move_fx` 不存档，也不开放 `c_spawn`；`lavae_pet` 未移植 |
| `friendlyfruitfly` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/fruitfly.lua:402–463`。用 `c_spawn("friendlyfruitfly")`、`c_save()` 验证世界恢复（ID、位置、生命）；`c_give("friendlyfruitfly")` 被拒绝。没有主人时照料自身 20 单位内不开心且处于可照料阶段的作物，否则在附近游荡；主人是 `fruitflyfruit` |
| `fruitflyfruit` | 可生成 | 可入栏（每格一个） | `prefabs/fruitfly.lua:460–584`（`fruitfn`）。用 `c_spawn("fruitflyfruit")`、`c_give("fruitflyfruit")`、`c_save()` 验证世界与物品栏恢复（ID、位置、`deadchild`、腐烂计时、跟随者）。生成 0 秒后找到或生成一只友好果蝇并成为它的主人；果蝇死亡后果实变为死亡形态（`idle_dead`、`fruitflyfruit_dead.tex`、暂停的腐烂、燃料、可燃）。果实在物品栏里死亡时的取下再放回（`fruitfly.lua:486-497`）未移植 |
| `lordfruitfly` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/fruitfly.lua:197–270`。用 `c_spawn("lordfruitfly")`、`c_save()` 验证世界恢复（ID、位置、生命、家、手下）；`c_give("lordfruitfly")` 被拒绝 |
| `fruitfly` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/fruitfly.lua:301–367`，果蝇王召唤的果蝇。用 `c_spawn("fruitfly")`、`c_save()` 验证世界恢复（ID、位置、生命、首领）；`c_give("fruitfly")` 被拒绝 |
| `bishop` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/bishop.lua:190–308,440`（`MakeBishop` 与 `normal_*_postinit`）。用 `c_spawn("bishop")`、`c_save()` 验证世界恢复（ID、位置、生命、`home`、记住的领队）；`c_give("bishop")` 被拒绝。攻击用的 `bishop_targeting_fx`、`bishop_charge2_fx` 不存档，也不开放 `c_spawn`；`bishop_nightmare` 见下；遗迹重生 ID 未移植 |
| `knight` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/knight.lua:86–184,629`（`MakeKnight` 与 `normal_*_postinit`）。用 `c_spawn("knight")`、`c_save()` 验证世界恢复（ID、位置、生命、`home`、记住的领队）；`c_give("knight")` 被拒绝。`knight_nightmare` 见下；`knight_yoth` 与遗迹重生 ID 未移植 |
| `rook_nightmare`、`bishop_nightmare`、`knight_nightmare` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/rook.lua:265–283`、`prefabs/bishop.lua:312–329`、`prefabs/knight.lua:191–208`（各文件的 `nightmare_*_postinit`）。用 `c_spawn("rook_nightmare")` 等和 `c_save()` 验证世界恢复（字段与普通发条生物相同）；`c_give` 被拒绝 |
| `shadowthrall_horns` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/shadowthrall_horns.lua:183–300`（`fn`）。用 `c_spawn("shadowthrall_horns")`、`c_save()` 验证世界恢复（ID、位置、生命、`spawnpoint`、队友引用）；`c_give("shadowthrall_horns")` 被拒绝。同队的 `shadowthrall_wings` 与 `shadowthrallmanager` 未移植 |
| `shadowthrall_hands` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/shadowthrall_hands.lua:191–296`（`fn`）。用 `c_spawn("shadowthrall_hands")`、`c_save()` 验证世界恢复（ID、位置、生命、`spawnpoint`、队友引用）；`c_give("shadowthrall_hands")` 被拒绝。同队的 `shadowthrall_wings` 与 `shadowthrallmanager` 未移植 |
| `shadowthrall_horns` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/shadowthrall_horns.lua:183–300`（`fn`）。用 `c_spawn("shadowthrall_horns")`、`c_save()` 验证世界恢复（ID、位置、生命、`spawnpoint`、队友引用）；`c_give("shadowthrall_horns")` 被拒绝。同队的 `shadowthrall_hands`、`shadowthrall_wings` 与 `shadowthrallmanager` 未移植 |
| `shadow_leech` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/shadow_leech.lua:57–130`（`fn`）。用 `c_spawn("shadow_leech")`、`c_save()` 验证世界恢复（ID、位置、生命、`daywalker` 引用）；`c_give("shadow_leech")` 被拒绝。生成、吸附和甩下它的 `daywalker` 未移植 |
| `hound` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/hound.lua:459–629`（`fncommon`、`fndefault`）。用 `c_spawn("hound")`、`c_save()` 验证世界恢复（ID、位置、生命、`ispet`）；`c_give("hound")` 被拒绝。同文件的 `clayhound`、`hedgehound` 未移植；尸体见 `houndcorpse` |
| `firehound` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/hound.lua:459–608,631–664`（`fncommon`、`fnfire`）。用 `c_spawn("firehound")`、`c_save()` 验证世界恢复（ID、位置、生命）；`c_give("firehound")` 被拒绝 |
| `icehound` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/hound.lua:459–608,666–708`（`fncommon`、`fncold`）。用 `c_spawn("icehound")`、`c_save()` 验证世界恢复（ID、位置、生命）；`c_give("icehound")` 被拒绝 |
| `houndfire` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/hound.lua:832–855`（`fnfiredrop`）。没有存档字段，用 `c_spawn("houndfire")`、`c_save()` 验证恢复 ID 和位置并重新燃烧；`c_give("houndfire")` 被拒绝 |
| `moonhound` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/hound.lua:459–608,710–754`（`fncommon`、`fnmoon`）。没有月台时 5 秒后死亡（`moonbeastbrain.lua` 的 `LostMoonBase`）。用 `c_spawn("moonhound")`、`c_save()` 验证世界恢复（ID、位置、记住的月台）；`c_give("moonhound")` 被拒绝 |
| `mutatedhound` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/hound.lua:459–608,806–830`（`fncommon`、`fnmutated`）。用 `c_spawn("mutatedhound")`、`c_save()` 验证世界恢复（ID、位置、生命）；`c_give("mutatedhound")` 被拒绝。它回到 `houndmound` 后仍按变异猎犬保存 |
| `houndmound` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/houndmound.lua:141–211`（`fn`）：障碍、300 生命、2–3 只猎犬。用 `c_spawn("houndmound")`、`c_save()` 验证世界恢复（ID、位置、生命、巢内外的猎犬、两个世界设置计时器）；`c_give("houndmound")` 被拒绝 |
| `houndcorpse` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/corpses.lua:617–812`（`MakeCreatureCorpse` 的 `fn`）、`prefabs/corpses_defs.lua:327–360`。用 `c_spawn("houndcorpse")`、`c_save()` 验证世界恢复（ID、位置、朝向、剩余量、掉落物、变异计时）；`c_give("houndcorpse")` 被拒绝。变异、啃食、燃烧和消失已移植；月亮裂隙的变异未移植 |
| `warg` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/warg.lua:812–1088`（`MakeWarg` 的 `fn`）。用 `c_spawn("warg")`、`c_save()` 验证世界恢复（ID、位置、生命、带领的猎犬、埋伏状态和剩余次数）；`c_give("warg")` 被拒绝。嚎叫经 `hounded:SummonSpawn` 召唤猎犬。同文件的 `claywarg`、`gingerbreadwarg`、`mutatedwarg` 未移植 |
| `warglet` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/warglet.lua:235–368`（`fncommon`）。用 `c_spawn("warglet")`、`c_save()` 验证世界恢复（ID、位置、生命、带领的猎犬）；`c_give("warglet")` 被拒绝。嚎叫经 `hounded:SummonSpawn` 召唤猎犬，洞穴里召唤 `worm` |
| `spider_warrior` | 可生成 | 可入栏（活体、每只一槽） | `prefabs/spider.lua:572–754,783–811`（`create_common`、`create_warrior`）。与 `spider` 共用 `create_common` 的拾取与腐败规则；生命 400、伤害 20、攻击间隔 4–6 秒、`WarriorRetarget` 索敌 10、白天 6 单位内有目标即醒。用 `c_spawn("spider_warrior")`、`c_give("spider_warrior", 2)`、`c_save()` 验证世界与物品栏恢复（ID、位置、生命、腐败计时） |
| `spider_dropper` | 可生成 | 可入栏（活体、每只一槽） | `prefabs/spider.lua:572–754,878–906`（`create_common`、`create_dropper`）。标签为 `spider_warrior`，数值、索敌、跃击、音效与醒来判定同蜘蛛战士；build `spider_white`，配方 `mutator_dropper`；SGspider `dropper_enter`（`enter` + `spider/descend`，`animqueueover` 后 `taunt`）由悬网等生成者进入，悬网未接入。用 `c_spawn("spider_dropper")`、`c_give("spider_dropper", 2)`、`c_save()` 验证世界与物品栏恢复（ID、位置、生命、腐败计时） |
| `spider_healer` | 可生成 | 可入栏（活体、每只一槽） | `prefabs/spider.lua:468–508,572–754,966–996`（`SpawnHealFx`、`DoHeal`、`create_common`、`create_healer`）。与 `spider` 共用 `create_common` 的拾取与腐败规则；生命 400、伤害 10、攻击间隔 3 秒；距上次治疗 8 秒后 `doattack` 进入 `heal`，第 30 帧为 8 单位内的蜘蛛（含自身）回复 150、蜘蛛语者回复 8，跳过与自身或领队互为目标的个体。用 `c_spawn("spider_healer")`、`c_give("spider_healer", 2)`、`c_save()` 验证世界与物品栏恢复（ID、位置、生命、腐败计时） |
| `spider_hider` | 可生成 | 可入栏（活体、每只一槽） | `prefabs/spider.lua:572–754,813–840`（`create_common`、`create_hider`）、`stategraphs/SGspider.lua` 的 `shield`／`shield_end` 与 `behaviours/useshield.lua`。生命 225、伤害 20、攻击间隔 3 秒；累计超过 50 点伤害后缩壳，减免 75%，最后一次受击 3 秒后出来。用 `c_spawn("spider_hider")`、`c_give("spider_hider", 2)`、`c_save()` 验证世界与物品栏恢复（ID、位置、生命、腐败计时） |
| `rocky` | 可生成 | 不可入栏 | `prefabs/rocky.lua`、`stategraphs/SGrocky.lua`、`brains/rockybrain.lua` 与 `components/scaler.lua`。没有 inventoryitem，`c_give` 拒绝。体型 0.75～1.2 决定伤害、生命与速度；缩壳减免 95%；收下石质食物后跟随玩家。用 `c_spawn("rocky")`、`c_save()` 验证世界恢复（ID、位置、生命、颜色、体型、携带物） |
| `slurtle` | 可生成 | 不可入栏 | `prefabs/slurtle.lua`（`commonfn`、`makeslurtle`）、`stategraphs/SGslurtle.lua` 与 `brains/slurtlebrain.lua`。没有 inventoryitem，`c_give` 拒绝。生命 1200，被打后还击（伤害 25、距离 2.5、间隔 4 秒），缩壳减免 95%，吃、偷石质食物，采摘石果灌木，烧尽后爆炸（半径 3、伤害 300）。用 `c_spawn("slurtle")`、`c_save()` 验证世界恢复（ID、位置、生命、携带物、家的位置） |
| `snurtle` | 可生成 | 不可入栏 | `prefabs/slurtle.lua`（`commonfn`、`makesnurtle`）、`stategraphs/SGslurtle.lua` 与 `brains/slurtlesnailbrain.lua`。没有 inventoryitem，`c_give` 拒绝。生命 200，缩壳减免 95%，吃、偷石质食物并产出 `slurtleslime`，烧尽后爆炸（半径 3、伤害 300）。用 `c_spawn("snurtle")`、`c_save()` 验证世界恢复（ID、位置、生命、携带物、家的位置） |
| `worm` | 可生成 | 不可入栏 | `prefabs/worm.lua:266–400`（`fncommon`、`default_fn`）、`stategraphs/SGworm.lua` 与 `brains/wormbrain.lua`。没有 inventoryitem，`c_give` 拒绝。生命 900，伤害 75、距离 3、间隔 4 秒；安家后伪装成可采摘的发光植物，采摘或靠近会被咬。用 `c_spawn("worm")`、`c_save()` 验证世界恢复（ID、位置、生命、携带物、家的位置） |
| `leif`、`leif_sparse` | 可生成 | 不可入栏 | `prefabs/leif.lua`（`common_fn`、`normal_fn`、`sparse_fn`）、`stategraphs/SGLeif.lua` 与 `brains/leifbrain.lua`。没有 inventoryitem，`c_give` 拒绝。用 `c_spawn("leif")`、`c_spawn("leif_sparse")`、`c_save()` 验证世界恢复（ID、位置、生命、体型、睡眠） |
| `rockyherd` | 可生成 | 不可入栏 | `prefabs/rockyherd.lua`：非联网的牧群实体，带 `herd`（最多 6 只）与只在休眠时生成 `rocky` 的 `periodicspawner`。用 `c_spawn("rockyherd")`、`c_save()` 验证成员与剩余生成时间 |
| `spider_spitter` | 可生成 | 可入栏（活体、每只一槽） | `prefabs/spider.lua:411–435,518–533,572–754,842–876`（`MakeWeapon`、`Spitter_OnAcidInfuse`／`Uninfuse`、`create_common`、`create_spitter`）与 `prefabs/spider_web_spit.lua`。生命 350、近战伤害 20、攻击间隔 `5 + random() * 2` 秒，`WarriorRetarget` 每 2 秒索敌；隐藏武器（伤害 20、射程 5–9）在 `spitter_attack` 第 21 帧发射 `spider_web_spit`，喷吐不开始冷却；酸雨浸染时改发 `spider_web_spit_acidinfused`（命中或落空生成 `round_puff_fx_sm`），并在冷却中远离或面向目标。用 `c_spawn("spider_spitter")`、`c_give("spider_spitter", 2)`、`c_save()` 验证世界与物品栏恢复（ID、位置、生命、腐败计时） |
| `spider_water` | 可生成 | 可入栏（活体、每只一槽） | `prefabs/spider.lua:572–754,998–1084`（`create_common`、`WaterSpider_SetHappyFace`、`OnEnterWater`／`OnExitWater`、`WaterRetarget`、`create_water`）、`stategraphs/SGspider_water.lua`、`brains/spider_waterbrain.lua` 与 `components/amphibiouscreature.lua`。生命 200、伤害 20、攻击间隔 `3 + random() * 2` 秒；入海换 `spider_water_water` bank／build，游动冲刺、水中进食、追咬海鱼、两栖跳跃与变异状态按源状态图执行。用 `c_spawn("spider_water")`、`c_give("spider_water", 2)`、`c_save()` 验证世界与物品栏恢复（ID、位置、生命、腐败计时、`timer`） |
| `spider_moon` | 可生成 | 可入栏（活体、每只一槽） | `prefabs/spider.lua:436–466,572–754,908–963`（`DoSpikeAttack`、`create_common`、`spider_moon_common_init`、`create_moon`）、`stategraphs/SGspider.lua` 的 `spike_attack`／`spike_attack_pst` 与 `prefabs/moonspider_spike.lua`。生命 250、伤害 25、攻击间隔 3 秒，`WarriorRetarget` 每 1 秒索敌；3 单位外用尖刺攻击，2–4 根 `moonspider_spike` 经蜘蛛的 `combat` 各造成 10 点伤害后碎裂；不留尸体。用 `c_spawn("spider_moon")`、`c_give("spider_moon", 2)`、`c_save()` 验证世界与物品栏恢复（ID、位置、生命、腐败计时） |
| `bee` | 可生成 | 可入栏（活体、可堆叠） | `prefabs/bee.lua:139–288`（`commonfn`、`OnWorked`、`OnDropped`、`OnPickedUp`、`EnableBuzz`、`SpringBeeRetarget`、`worker_OnIsSpring`、`workerbee`）、`stategraphs/SGbee.lua`、`brains/beebrain.lua` 与 `brains/beecommon.lua`。生命 100、伤害 10、攻击间隔 2 秒；春季换 `bee_angry_build` 并在 4 单位内索敌；授粉、种花、夜间／冬季／花粉满时回巢，巢着火时恐慌。用 `c_spawn("bee")`、`c_give("bee", 2)`、`c_save()` 验证世界与物品栏恢复（ID、位置、生命、`knownlocations`、腐败计时） |
| `killerbee` | 可生成 | 可入栏（活体、可堆叠） | `prefabs/bee.lua:139–245,290–316`（`commonfn`、`KillerRetarget`、`OnSpawnedFromHaunt`、`killerbee`）、`stategraphs/SGbee.lua`、`brains/killerbeebrain.lua` 与 `brains/beecommon.lua`。生命 100、伤害 10、攻击间隔 2 秒，8 单位内（春季加成）索敌；蜂巢与杀人蜂巢被攻击时由 `childspawner` 放出。用 `c_spawn("killerbee")`、`c_give("killerbee", 2)`、`c_save()` 验证世界与物品栏恢复 |
| `mutator_water` | 可生成 | 可入栏（堆叠 20） | `prefabs/spider_mutators.lua:28–79`（`MakeMutatorFn`）、`components/spidermutator.lua`、`actions.lua` 的 `MUTATE_SPIDER`、`stategraphs/SGspider.lua` 的 EAT 处理器与 `mutate` 状态、`prefabs/spider.lua:366–370`（`OnEat`）。可食、燃料 15、小型可燃（无传播）、作祟弹开；对蜘蛛“喂养”或被蜘蛛吃下后变为 `spider_water`。物品栏中蜘蛛的原位替换分支未接入。用 `c_spawn("mutator_water")`、`c_give("mutator_water", 3)`、`c_save()` 验证地面与物品栏恢复（ID、位置、堆叠数） |
| `rabbit` | 可生成 | 可入栏（活体、每只一槽） | `prefabs/rabbit.lua` 的 `inventoryitem`、`MakeFeedableSmallLivestock`；地面不可直接拾取，被丢下进入 `stunned` 后可拾取；冬季换 `rabbit_winter_build` |
| `molehill` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/molehill.lua`：单子代 `spawner`、50 槽 inventory、1 次 DIG |
| `lightflier` | 可生成 | 可入栏，地面需虫网捕获 | `prefabs/lightflier.lua`：`inventoryitem`、`workable NET`、`MakeFeedableSmallLivestock`；堆叠 40，饥饿产生荧光果 |
| `lightflier_flower` | 可生成 | 无 inventoryitem | `prefabs/lightflier_flower.lua`：nil-product `pickable`、`childspawner`；采摘释放光虫，回巢恢复花 |
| `moonbutterfly` | 可生成 | 可入栏 | `prefabs/moonbutterfly.lua:163`（`canbepickedup = false`，需捕虫网） |
| `dreadstone` | 可生成 | 可入栏 | `prefabs/dreadstone.lua:36` |
| `wagpunk_bits` | 可生成 | 可入栏 | `prefabs/wagpunk_bits.lua:34` |
| `flint` | 可生成 | 可入栏 | `prefabs/flint.lua:52` |
| `goldnugget` | 可生成 | 可入栏 | `prefabs/goldnugget.lua:62` |
| `gears` | 可生成 | 可入栏 | `prefabs/gears.lua:77`（可修复发条残骸；食用和结交发条生物未接入） |
| `charcoal` | 可生成 | 可入栏 | `prefabs/charcoal.lua:55` |
| `pigskin` | 可生成 | 可入栏 | `prefabs/pigskin.lua:39` |
| `silk` | 可生成 | 可入栏 | `prefabs/silk.lua:39` |
| `stinger` | 可生成 | 可入栏 | `prefabs/stinger.lua:35` |
| `houndstooth` | 可生成 | 可入栏 | `prefabs/houndstooth.lua:45` |
| `nitre` | 可生成 | 可入栏 | `prefabs/nitre.lua:49` |
| `livinglog` | 可生成 | 可入栏 | `prefabs/livinglog.lua:63` |
| `papyrus` | 可生成 | 可入栏 | `prefabs/papyrus.lua:46` |
| `featherpencil` | 可生成 | 可入栏 | `prefabs/featherpencil.lua:34` |
| `nightmarefuel` | 可生成 | 可入栏 | `prefabs/nightmarefuel.lua:93` |
| `nightmare_timepiece` | 可生成 | 可入栏 | `prefabs/nightmare_timepiece.lua:115` |
| `petals` | 可生成 | 可入栏 | `prefabs/petals.lua:99`：inventoryitem、PERISH_FAST（6 游戏日），腐败为同数量 spoiled_food；当前项目接入库存／地面 perish 与存读档 |
| `cactus_flower` | 可生成 | 可入栏 | `prefabs/cactus.lua:118`：inventoryitem、edible（HEALING_MEDSMALL / CALORIES_SMALL / SANITY_TINY，VEGGIE）、PERISH_SUPERFAST（3 游戏日）腐败为 spoiled_food、STACK_SIZE_SMALLITEM；当前项目接入库存／地面 perish、食用与存读档 |
| `petals_evil` | 可生成 | 可入栏 | `prefabs/petals_evil.lua:56` |
| `ash` | 可生成 | 可入栏 | `prefabs/ash.lua:75` |
| `beefalowool` | 可生成 | 可入栏 | `prefabs/beefalowool.lua:32` |
| `boneshard` | 可生成 | 可入栏 | `prefabs/boneshard.lua:30` |
| `butter` | 可生成 | 可入栏 | `prefabs/butter.lua`：inventoryitem、edible、PERISH_SUPERSLOW，腐败为 spoiled_food |
| `butterflywings` | 可生成 | 可入栏 | `prefabs/butterflywings.lua:45` |
| `honey` | 可生成 | 可入栏 | `prefabs/honey.lua:50` |
| `honeycomb` | 可生成 | 可入栏 | `prefabs/honeycomb.lua:37` |
| `thulecite` | 可生成 | 可入栏 | `prefabs/thulecite.lua:42` |
| `thulecite_pieces` | 可生成 | 可入栏 | `prefabs/thulecite_pieces.lua:37` |
| `guano` | 可生成 | 可入栏 | `prefabs/guano.lua:83` |
| `tentaclespots` | 可生成 | 可入栏 | `prefabs/tentaclespots.lua:28` |
| `spidergland` | 可生成 | 可入栏 | `prefabs/spidergland.lua:37` |
| `slurtleslime` | 可生成 | 可入栏 | `prefabs/slurtleslime.lua:67` |
| `slurtle_shellpieces` | 可生成 | 可入栏 | `prefabs/slurtle_shellpieces.lua:29` |
| `walrus_tusk` | 可生成 | 可入栏 | `prefabs/walrus_tusk.lua:33` |
| `deerclops_eyeball` | 可生成 | 可入栏 | `prefabs/deerclops_eyeball.lua:31` |
| `bearger_fur` | 可生成 | 可入栏 | `prefabs/bearger_fur.lua:29` |
| `dragon_scales` | 可生成 | 可入栏 | `prefabs/dragon_scales.lua:29` |
| `glommerfuel` | 可生成 | 可入栏 | `prefabs/glommerfuel.lua:49` |
| `acorn` | 可生成 | 可入栏 | `prefabs/acorn.lua:121` |
| `rocks` | 可生成 | 可入栏 | `prefabs/inv_rocks.lua:59` |
| `ice` | 可生成 | 可入栏 | `prefabs/inv_rocks_ice.lua:107` |
| `seeds` | 可生成 | 可入栏 | `prefabs/seeds.lua:100` |
| `seeds_cooked` | 可生成 | 可入栏 | `prefabs/seeds.lua:100` |
| `carrot_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `corn_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `pumpkin_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `eggplant_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `durian_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `pomegranate_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `dragonfruit_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `watermelon_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `tomato_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `potato_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `asparagus_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `onion_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `garlic_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `pepper_seeds` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `kelp_dried` | 可生成 | 可入栏 | `prefabs/veggies.lua` |
| `red_cap` | 可生成 | 可入栏 | `prefabs/mushrooms.lua:338` |
| `red_cap_cooked` | 可生成 | 可入栏 | `prefabs/mushrooms.lua:396` |
| `green_cap` | 可生成 | 可入栏 | `prefabs/mushrooms.lua:338` |
| `green_cap_cooked` | 可生成 | 可入栏 | `prefabs/mushrooms.lua:396` |
| `blue_cap` | 可生成 | 可入栏 | `prefabs/mushrooms.lua:338` |
| `blue_cap_cooked` | 可生成 | 可入栏 | `prefabs/mushrooms.lua:396` |
| `pinecone` | 可生成 | 可入栏 | `prefabs/pinecone.lua:108` |
| `acorn_cooked` | 可生成 | 可入栏 | `prefabs/acorn.lua:121` |
| `poop` | 可生成 | 可入栏 | `prefabs/poop.lua:89` |
| `gunpowder` | 可生成 | 可入栏 | `prefabs/gunpowder.lua:85` |
| `fence_item` | 可生成 | 可入栏 | `prefabs/fence.lua:939` |
| `fence` | 可生成 | 不可入栏 | `prefabs/fence.lua:938` |
| `spoiled_food` | 可生成 | 可入栏 | `prefabs/spoiledfood.lua:126` |
| `redgem` | 可生成 | 可入栏 | `prefabs/gem.lua:74` |
| `bluegem` | 可生成 | 可入栏 | `prefabs/gem.lua:74` |
| `purplegem` | 可生成 | 可入栏 | `prefabs/gem.lua:74` |
| `greengem` | 可生成 | 可入栏 | `prefabs/gem.lua:74` |
| `orangegem` | 可生成 | 可入栏 | `prefabs/gem.lua:74` |
| `yellowgem` | 可生成 | 可入栏 | `prefabs/gem.lua:74` |
| `feather_crow` | 可生成 | 可入栏 | `prefabs/feathers.lua:47` |
| `feather_robin` | 可生成 | 可入栏 | `prefabs/feathers.lua:47` |
| `feather_robin_winter` | 可生成 | 可入栏 | `prefabs/feathers.lua:47` |
| `feather_canary` | 可生成 | 可入栏 | `prefabs/feathers.lua:47` |
| `torch` | 可生成 | 可入栏 | `prefabs/torch.lua:445` |
| `backpack` | 可生成；项目支持 `c_spawn("backpack")` | 特殊持有，不能进普通格 | `prefabs/backpack.lua:268`；地面地图图标为 `backpack.png`，拾取／装备后隐藏；`c_save()` 与读档保留身份、位置和容器状态 |
| `fossil_piece` | `c_spawn("fossil_piece")` 在脚点生成一种随机碎片 | `c_give("fossil_piece", count)`，默认 1、每堆最多 40 | `prefabs/fossil_piece.lua:77`；地上和入栏后的 `fossiltype` 均写入 `c_save()` |
| `krampus_sack` | 可生成；项目支持 `c_spawn("krampus_sack")` | 源 `cangoincontainer = false`，是身体装备；项目支持 `c_give("krampus_sack", count)` | `prefabs/krampus_sack.lua:68`、`containers.lua:1061`。容器由 2 列 × 7 行组成，内含物品按 `container.items` 的一基格号保存，皮肤按 `skinname` 保存 |
| `amulet` | 可生成；`c_spawn("amulet")` | 可入栏（`c_give("amulet")`），装备于身体槽 | `prefabs/amulet.lua` 的红色护符；地面 `amulets/redamulet`，穿戴 `torso_amulets` 的 `redamulet`（皮肤 `amulet_red_heart` / `occulteye` / `relic` / `rose`）；幽灵作祟后经 `respawnfromghost` 进入 `amulet_rebirth`，护符被消耗 |
| `armor_bramble` | 可生成；`c_spawn("armor_bramble")` | 可入栏（`c_give("armor_bramble")`），装备于身体槽 | `prefabs/armor_bramble.lua`；地面与穿戴均为 `armor_bramble` build（`swap_body`），受击或格挡后生成 `prefabs/bramblefx.lua` 的 `bramblefx_armor` |
| `armorsnurtleshell` | 可生成；`c_spawn("armorsnurtleshell")` | 可入栏（`c_give("armorsnurtleshell")`），装备于身体槽 | `prefabs/armor_snurtleshell.lua`；地面与穿戴均为 `armor_slurtleshell` build（`swap_body_tall`），缩壳动画在 `player_slurtle_armor.zip`；穿上后右键物品槽触发 `USEITEM`，播放 `shell_enter` → `shell_idle`，`blocked` 事件播放 `shell_hit` |
| `bernie_inactive` | 可生成 | 可入栏 | `prefabs/bernie_inactive.lua:272` |
| `farm_plow_item` | 可生成 | 可入栏 | `prefabs/farm_plow.lua:309` |
| `dock_kit` | 可生成 | 可入栏（`stackable`，上限 `STACK_SIZE_MEDITEM = 20`） | `prefabs/dock_kit.lua`；`deployable` 为 `DEPLOYMODE.CUSTOM`，只能铺在与永久陆地或码头相邻的 `OCEAN_COASTAL` 格上，部署后该格变为 `MONKEY_DOCK` |
| `lantern` | 可生成 | 可入栏 | `prefabs/mininglantern.lua:259` |
| `heatrock` | 可生成 | 可入栏 | `prefabs/heatrock.lua:232` 的 `inventoryitem`；无 `stackable` 或 `equippable`。温度、五档外观和携带时的热量已实现 |
| `phonograph` | 可生成 | 可入栏 | `prefabs/phonograph.lua:190` |
| `record` | 可生成 | 可入栏 | `prefabs/records.lua:98` |
| `lightbulb` | 可生成 | 可入栏 | `prefabs/lightbulb.lua:64` |
| `wormlight_lesser` | 不能生成 | 可入栏 | `prefabs/wormlight.lua:427` 的 `inventoryitem`；地面形态由丢下物品产生 |
| `butterfly` | 可生成 | 可入栏 | `prefabs/butterfly.lua:129` |
| `fireflies` | 可生成 | 可入栏 | `prefabs/fireflies.lua:225` |
| `yellowstaff` | 可生成 | 可入栏 | `prefabs/staff.lua:770` |
| `moonrocknugget` | 可生成 | 可入栏 | `prefabs/moonrocknugget.lua:57`；原版 `repairer` 的 moonrock 材质与 2 点修复值 |
| `opalstaff` | 可生成 | 可入栏 | `prefabs/staff.lua:770` |
| `greenstaff` | 可生成 | 可入栏 | `prefabs/staff.lua:770`、`:953`；配方目标施法与 5 次耐久 |
| `orangestaff` | 可生成 | 可入栏 | `prefabs/staff.lua:976`（`orange()`）；`blinkstaff` 点地瞬移、移速 ×1.25、20 次耐久 |
| `icestaff` | 可生成 | 可入栏 | `prefabs/staff.lua:846`（`blue_common("blue", 1)`）；冰冻投射物 `ice_projectile`、扑灭、20 次耐久 |
| `telestaff` | 可生成 | 可入栏 | `prefabs/staff.lua:887`（`purple()`）；物品栏自施法、装备后右键自己与生物目标随机传送，5 次耐久 |
| `ruins_bat` | 可生成 | 可入栏 | `prefabs/ruins_bat.lua:117`；伤害 59.5，200 次耐久，移速 ×1.1，每次命中 20% 几率召出 `shadowtentacle` |
| `shadowtentacle` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/shadowtentacle.lua`；9 秒后消失，不存档 |
| `staff_tornado` | 可生成 | 可入栏 | `prefabs/staff_tornado.lua:175`（`staff_fn`）；装备后右键可砍、挖、锤、采的目标或战斗目标放出 `tornado`，15 次耐久 |
| `tornado` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/staff_tornado.lua:176`（`tornado_fn`）；5 秒后消散，不存档 |
| `trident` | 可生成 | 可入栏 | `prefabs/trident.lua`；200 次耐久，仅可对水面点施法（`spellcaster.canuseonpoint_water`），经 `SGwilson.lua` 的 `play_strum`；`c_save()` 保留耐久与皮肤 `trident_merm` |
| `opalpreciousgem` | 可生成 | 可入栏 | `prefabs/gem.lua:74`、`:96`；`buildgem("opal", true)` |
| `reskin_tool` | 可生成 | 可入栏 | `prefabs/reskin_tool.lua:386` |
| `book_silviculture` | 可生成 | 可入栏 | `prefabs/books.lua:1031`（`MakeBook` 共享构造）；`componentactions.lua:2525` 仅向带 `reader` 标签的玩家提供 READ |
| `book_horticulture` | 可生成 | 可入栏 | `prefabs/books.lua:471`（`MakeBook` 共享构造）；仅带 `reader` 标签的玩家可 READ；成功阅读在脚下留下 `book_horticulture_spell`，逐株催熟 |
| `book_horticulture_spell` | 不开放 | 不能入栏 | `prefabs/books.lua:156`；只由阅读生成。原版直接 `c_spawn` 出来的法术没有 `_targets`，存档时 `OnSave` 会报错 |
| `book_rain` | 可生成 | 可入栏 | `prefabs/books.lua:809`（`MakeBook` 共享构造）；`componentactions.lua:2525` 仅向带 `reader` 标签的玩家提供 READ；成功阅读由 `components/book.lua:OnRead` 生成 `fx.lua:3052` 的 `fx_book_rain` |
| `book_moon` | 可生成 | 可入栏 | `prefabs/books.lua:845`（`MakeBook` 共享构造）；`componentactions.lua:2525` 仅向带 `reader` 标签的玩家提供 READ；成功阅读由 `components/book.lua:OnRead` 生成 `fx.lua:2926` 的 `fx_book_moon` |
| `book_tentacles` | 可生成 | 可入栏 | `prefabs/books.lua:206`（`MakeBook` 共享构造）；仅带 `reader` 标签的玩家可 READ；成功阅读在读者周围生成三根 `tentacle` |
| `willow_ember` | 可生成 | 可入栏 | `prefabs/willow_ember.lua:920`；`persists` 随入袋和落地切换，地面余烬不能拾取，480 秒后消散；目前只移植了技能 `willow_allegiance_lunar_fire` 的月焰 |
| `pumpkin_bomb` | 可生成 | 可入栏 | `prefabs/pumpkin_bomb.lua:335`；默认堆叠 20；飞行中的炸弹和爆炸特效 `pumpkin_bomb_explode_fx` 不入档，后者没有 `inventoryitem`，不能 `c_give`；手柄瞄准圈、爆炸的碎块和震屏未移植 |
| `hammer` | 可生成 | 可入栏 | `prefabs/hammer.lua:86` |
| `bugnet` | 可生成 | 可入栏 | `prefabs/bugnet.lua:74` |
| `razor` | 可生成 | 可入栏 | `prefabs/razor.lua:30`、`:32` 的 `inventoryitem` 与 `shaver`；无 `stackable`、`equippable` 或 `finiteuses`，由鼠标举着对睡着的牛使用 |
| `panflute` | 可生成 | 可入栏 | `prefabs/panflute.lua:128`–`:144` 的 `instrument`、`tool(PLAY)`、`finiteuses(10)`；`componentactions.lua:2697` 向物品栏提供 PLAY，催眠仅对 `sleeper` 标签生效 |
| `pitchfork` | 可生成 | 可入栏 | `prefabs/pitchfork.lua:77` |
| `goldenpitchfork` | 可生成 | 可入栏 | `prefabs/pitchfork.lua:77` |
| `farm_hoe` | 可生成 | 可入栏 | `prefabs/farm_hoe.lua:103` |
| `golden_farm_hoe` | 可生成 | 可入栏 | `prefabs/farm_hoe.lua:103` |
| `axe` | 可生成 | 可入栏 | `prefabs/axe.lua:101` |
| `goldenaxe` | 可生成 | 可入栏 | `prefabs/axe.lua:101` |
| `pickaxe` | 可生成 | 可入栏 | `prefabs/pickaxe.lua:92` |
| `goldenpickaxe` | 可生成 | 可入栏 | `prefabs/pickaxe.lua:92` |
| `shovel` | 可生成 | 可入栏 | `prefabs/shovel.lua:92` |
| `goldenshovel` | 可生成 | 可入栏 | `prefabs/shovel.lua:92` |
| `moonglassaxe` | 可生成 | 可入栏 | `prefabs/axe.lua:101` |
| `wall_stone_item` | 可生成 | 可入栏 | `prefabs/walls.lua:218` |
| `wall_wood_item` | 可生成 | 可入栏 | `prefabs/walls.lua:218` |
| `wall_hay_item` | 可生成 | 可入栏 | `prefabs/walls.lua:218` |
| `wall_ruins_item` | 可生成 | 可入栏 | `prefabs/walls.lua:218` |
| `wall_moonrock_item` | 可生成 | 可入栏 | `prefabs/walls.lua:218` |
| `wall_scrap_item` | 可生成 | 可入栏 | `prefabs/walls.lua:218` |
| `wall_dreadstone_item` | 可生成 | 可入栏 | `prefabs/walls.lua:218` |
| `meat` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `cookedmeat` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `meat_dried` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `monstermeat` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `cookedmonstermeat` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `monstermeat_dried` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `smallmeat` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `cookedsmallmeat` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `smallmeat_dried` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `bird_egg` | 可生成 | 可入栏 | `prefabs/egg.lua:75`（commonfn("idle", true)） |
| `rottenegg` | 可生成 | 可入栏 | `prefabs/egg.lua:178` |
| `drumstick` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `drumstick_cooked` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `batwing` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `batwing_cooked` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `plantmeat` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `plantmeat_cooked` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `fishmeat_small` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `fishmeat_small_cooked` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `fishmeat_small_dried` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `fishmeat` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `fishmeat_cooked` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `fishmeat_dried` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `humanmeat` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `humanmeat_cooked` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `humanmeat_dried` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `barnacle` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `barnacle_cooked` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `batnose` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `batnose_cooked` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `mitegland` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `mitegland_cooked` | 可生成 | 可入栏 | `prefabs/meats.lua:190` |
| `cave_banana` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `cave_banana_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `carrot` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `carrot_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `corn` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `corn_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `pumpkin` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `pumpkin_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `eggplant` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `eggplant_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `durian` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `durian_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `pomegranate` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `pomegranate_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `dragonfruit` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `dragonfruit_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `berries` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `berries_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `berries_juicy` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `berries_juicy_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `fig` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `fig_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `cactus_meat` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `cactus_meat_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `watermelon` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `watermelon_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `kelp` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `kelp_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `tomato` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `tomato_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `potato` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `potato_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `potato_oversized`、`potato_oversized_rotten` | 可生成 | 可入栏，单件（装备后背起；与祭坛部件相同） | `prefabs/veggies.lua:fn_oversized`、`fn_oversized_rotten`：重物，右键背起；锤一下掉落；存档保存新鲜度、`weighable`、`from_plant`、`harvested_on_day`。`_waxed` 未移植 |
| `asparagus` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `asparagus_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `onion` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `onion_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `garlic` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `garlic_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `pepper` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `pepper_cooked` | 可生成 | 可入栏 | `prefabs/veggies.lua:499` |
| `butterflymuffin` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `frogglebunwich` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `taffy` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `pumpkincookie` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `stuffedeggplant` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `fishsticks` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `honeynuggets` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `honeyham` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `dragonpie` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `kabobs` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `mandrakesoup` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `baconeggs` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `meatballs` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `bonestew` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `perogies` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `turkeydinner` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `ratatouille` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `jammypreserves` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `fruitmedley` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `fishtacos` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `waffles` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `monsterlasagna` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `powcake` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `unagi` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `wetgoop` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `flowersalad` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `icecream` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `watermelonicle` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `trailmix` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `hotchili` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `guacamole` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `jellybean` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `potatotornado` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `mashedpotatoes` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `asparagussoup` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `vegstinger` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `bananapop` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `frozenbananadaiquiri` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `bananajuice` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `ceviche` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `salsa` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `pepperpopper` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `californiaroll` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `seafoodgumbo` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `surfnturf` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `lobsterbisque` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `lobsterdinner` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `barnaclepita` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `barnaclesushi` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `barnaclinguine` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `barnaclestuffedfishhead` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `leafloaf` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `leafymeatburger` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `leafymeatsouffle` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `meatysalad` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `shroomcake` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `voltgoatjelly` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `frogfishbowl` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `<料理>_spice_garlic` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `<料理>_spice_sugar` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `<料理>_spice_chili` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `<料理>_spice_salt` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `sweettea` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `koalefig_trunk` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `figatoni` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `figkabab` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `frognewton` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `bunnystew` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `justeggs` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `veggieomlet` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `talleggs` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `beefalofeed` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `beefalotreat` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |
| `shroombait` | 可生成 | 可入栏 | `prefabs/preparedfoods.lua:128` |

## 玩家帽子目录：86 个 ID

`prefabs/hats.lua:219` 的共用构造添加 inventoryitem。这里保留项目已纳入的玩家帽子，排除 NPC 专用 `shadow_thrall_parasitehat`。皮肤 ID 不作为单独的普通 prefab ID。

| prefab ID | c_spawn | c_give | inventoryitem 源码 |
| --- | --- | --- | --- |
| `strawhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `tophat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `beefalohat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `featherhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `beehat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `minerhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `spiderhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `footballhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `earmuffshat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `winterhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `bushhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `flowerhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `walrushat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `slurtlehat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `ruinshat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `molehat` | 可生成 | 可入栏 | `prefabs/hats.lua:1821`；`c_save()` 保存 `fueled.fuel`，佩戴时夜视 |
| `wathgrithrhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `wathgrithr_improvedhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `walterhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `icehat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `rainhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `catcoonhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `watermelonhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `eyebrellahat` | 可生成 | 可入栏 | `prefabs/hats.lua:1336`；`c_save()` 保存 `fueled.fuel`，佩戴时防雨、防电击 |
| `red_mushroomhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `green_mushroomhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `blue_mushroomhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `hivehat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `dragonheadhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `dragonbodyhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `dragontailhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `deserthat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `goggleshat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `moonstorm_goggleshat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `skeletonhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `kelphat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mermhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `cookiecutterhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `batnosehat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `nutrientsgoggleshat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `plantregistryhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `balloonhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `alterguardianhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `eyemaskhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `antlionhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_dollhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_dollbrokenhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_dollrepairedhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_blacksmithhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_mirrorhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_queenhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_kinghat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_treehat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_foolhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_sagehat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_halfwithat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_toadyhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_ancient_handmaidhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_ancient_architecthat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_ancient_masonhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `monkey` | 可生成 | 不能入栏 | `prefabs/monkey.lua:410`，支持梦魇存档 |
| `monkey_mediumhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `monkey_smallhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `polly_rogershat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `salty_doghat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `nightcaphat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `woodcarvedhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `dreadstonehat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `lunarplanthat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `voidclothhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `wagpunkhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `moon_mushroomhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `scrap_monoclehat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `scraphat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mermarmorhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mermarmorupgradedhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `inspectacleshat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `roseglasseshat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `ghostflowerhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `rabbithat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `pumpkinhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_princesshat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `yoth_knighthat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `bat_bosscorpsehat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `mask_charlie_bosshat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `iceskaterhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |
| `iceskater_wfhat` | 可生成 | 可入栏 | `prefabs/hats.lua:219` |

## 世界实体

下列实例的构造没有添加 inventoryitem。共用文件可能为其他实体添加该组件，例如 treasurechest.lua 的 sunkenchest 分支；不能按整个文件是否出现 inventoryitem 来分类。

| prefab ID | c_spawn | c_give | Lua 来源 |
| --- | --- | --- | --- |
| `planted_flower` | 可生成 | 不能入栏 | `prefabs/flower.lua:plantedflowerfn`：将 prefab 设为 flower，planted=true；由 butterfly.lua:OnDeploy 生成 |
| `firepit` | 可生成 | 不能入栏 | `prefabs/firepit.lua` |
| `coldfirepit` | 可生成 | 不能入栏 | `prefabs/coldfirepit.lua` |
| `campfire` | 可生成 | 不能入栏 | `prefabs/campfire.lua`：`fueled` 4 段、`campfirefire`、雨天加速消耗、作祟加燃料，燃尽留下灰烬或木炭后消散；项目存档 `fueled.fuel`（满燃料时省略）、`queued_charcoal` |
| `coldfire` | 可生成 | 不能入栏 | `prefabs/coldfire.lua` |
| `icebox` | 可生成 | 不能入栏 | `prefabs/icebox.lua`：`c_save()` 保留皮肤、9 格内容与月雹堆积 |
| `saltbox` | 可生成 | 不能入栏 | `prefabs/saltbox.lua`：`c_save()` 保留皮肤、9 格内容与月雹堆积 |
| `cookpot` | 可生成 | 不能入栏 | `prefabs/cookpot.lua`：`c_save()` 保留皮肤、4 格食材、烹饪与腐坏进度、月雹堆积；`archive_cookpot` 未移植 |
| `dragonflyfurnace` | 可生成 | 不能入栏 | `prefabs/dragonfurnace.lua`（`fn`）；`saladfurnace` 未移植 |
| `bookstation` | 可生成 | 不能入栏 | `prefabs/bookstation.lua` |
| `tent` | 可生成 | 不能入栏 | `prefabs/tent.lua`：`c_save()` 保留皮肤、剩余耐久、烧毁状态与月雹堆积 |
| `siestahut` | 可生成 | 不能入栏 | `prefabs/tent.lua`：`c_save()` 保留皮肤、剩余耐久、烧毁状态与月雹堆积 |
| `wardrobe` | 可生成 | 不能入栏 | `prefabs/wardrobe.lua` |
| `pighouse` | 可生成 | 不能入栏 | `prefabs/pighouse.lua` |
| `rabbithouse` | 可生成 | 不能入栏 | `prefabs/rabbithouse.lua` |
| `sculptingtable` | 可生成 | 不能入栏 | `prefabs/sculptingtable.lua` |
| `winterometer` | 可生成 | 不能入栏 | `prefabs/winterometer.lua` |
| `lightning_rod` | 可生成 | 不能入栏 | `prefabs/lightningrod.lua` |
| `birdcage` | 可生成 | 不能入栏 | `prefabs/birdcage.lua`：理智光环取笼中鸟的 `GetBaseAura`；中毒鸟（`birdpoisoned`）和变异鸟未移植 |
| `moonbase` | 可生成 | 不能入栏 | `prefabs/moonbase.lua` |
| `moondial` | 可生成 | 不能入栏 | `prefabs/moondial.lua` |
| `wood_chair` | 可生成 | 不能入栏 | `prefabs/furniture_chairs.lua` |
| `sewing_mannequin` | 可生成 | 不能入栏 | `prefabs/sewing_mannequin.lua` |
| `punchingbag` | 可生成 | 不能入栏 | `prefabs/punchingbag.lua` |
| `punchingbag_lunar` | 可生成 | 不能入栏 | `prefabs/punchingbag.lua` |
| `punchingbag_shadow` | 可生成 | 不能入栏 | `prefabs/punchingbag.lua` |
| `nightlight` | 可生成 | 不能入栏 | `prefabs/nightlight.lua`：噩梦燃料 fueled（4 段）、`nightlight_flame`、按火光半径的 sanityaura、作祟熄灭；项目存档 `fueled.fuel`（满燃料时省略）；`nightlightmanager` 未移植 |
| `firesuppressor` | 可生成 | 不能入栏 | `prefabs/firesuppressor.lua`：建成即开机，搜索 15 单位内的火、冒烟和枯萎植物并发射 `snowball`；关机后监视紧急情况；燃料 2400（可烧的燃料和 `nitre`）；项目存档 `fueled.fuel`（满燃料时省略）与 `machine.ison` |
| `winona_spotlight` | 可生成 | 不能入栏 | `prefabs/winona_spotlight.lua`：由 5 单位内的 `winona_battery_low` 供电，夜里转向附近的玩家照明；可拆成 `winona_spotlight_item`；项目存档 `winonaSpotlight`（朝向、距离、剩余电力、技能） |
| `winona_spotlight_item` | 可生成 | 可入栏 | `prefabs/winona_spotlight.lua`：带 `handyperson` 标签的玩家才能展开 |
| `winona_battery_low` | 可生成 | 不能入栏 | `prefabs/winona_battery_low.lua`：硝石燃料 180，给 5 单位内的电路供电；可拆成 `winona_battery_low_item`；添加暗影燃料需要技能，可给晨星锤 `nightstick` 充电，WX-78 未移植；项目存档 `fueled.fuel`、`winonaBatteryLow` |
| `nightstick` | 可生成 | 可入栏，不堆叠 | `prefabs/nightstick.lua`：手部带电武器，拿着时发光并消耗燃料 360，从发电机充电（`batteryuser`），耗尽后移除；光源 `nightstickfire` 随装备生成，不入档；人偶装备 `onequiptomodel` 未移植；项目存档 `fueled.fuel`、湿度和皮肤 `nightstick_swamp` |
| `winona_battery_low_item` | 可生成 | 可入栏 | `prefabs/winona_battery_low.lua`：可加硝石，带 `handyperson` 标签的玩家才能展开；项目存档 `fueled.fuel`、`winonaBatteryLow`（暗影燃料） |
| `mushroom_light` | 可生成 | 不能入栏 | `prefabs/mushroom_light.lua`：4 格发光物品点灯，`preserver` 0.25 倍腐坏；存档 `container.items`、`building.burnt`、`lunarhailbuildup` |
| `mushroom_light2` | 可生成 | 不能入栏 | `prefabs/mushroom_light.lua`：4 格发光物品点灯，`preserver` 0.25 倍腐坏；存档 `container.items`、`building.burnt`、`lunarhailbuildup` |
| `ocean_trawler` | 可生成 | 不能入栏 | `prefabs/ocean_trawler.lua:99`：4 格，收可烹饪物品与海鱼；右键放下／升起，网破后左键修理；存档 `container.items`、`oceantrawler`、`lunarhailbuildup` |
| `ocean_trawler_kit` | 可生成 | 可入栏 | `prefabs/ocean_trawler.lua:190`：只能部署在水面，生成 `ocean_trawler` 后消耗；燃料值 180 |
| `treasurechest` | 可生成 | 不能入栏 | `prefabs/treasurechest.lua` |
| `pandoraschest` | 可生成 | 不能入栏 | `prefabs/treasurechest.lua` |
| `magician_chest` | 已接入 `c_spawn("magician_chest")` | `c_give` 拒绝 | `prefabs/magician_chest.lua:198`。箱体保存外观、烧毁与月雹积层，储物内容随分片的 `shadow_container` 保存 |
| `minotaurchest` | 可生成 | 不能入栏 | `prefabs/treasurechest.lua` |
| `terrariumchest` | 可生成 | 不能入栏 | `prefabs/treasurechest.lua` |
| `beefalo` | 可生成 | 不能入栏 | `prefabs/beefalo.lua`：移植野生成年牦牛，含战斗、发情、死亡掉落、冰冻和电击；驯养（含 PUDGY 的理智光环）、骑乘未移植 |
| `pigman` | 可生成 | 不能入栏 | `prefabs/pigman.lua:859`，支持世界存档与随机外观恢复；疯猪形态由 `SGwerepig` 和 `werepigbrain` 驱动 |
| `bunnyman` | 可生成 | 不能入栏 | `prefabs/bunnyman.lua:521`，支持名字、生命、库存、强制噩梦计时器与外观的存档恢复 |
| `merm` | 可生成 | 不能入栏 | `prefabs/merm.lua`、`stategraphs/SGmerm.lua` 与 `brains/mermbrain.lua`，技能树除外。没有 inventoryitem，`c_give` 拒绝。用 `c_spawn("merm")`、`c_save()` 验证世界恢复（ID、位置、名字、生命、携带物与帽子、计时器、`mermcandidate`、`wantstoteleport`、`mummy`） |
| `pig_token` | 可生成 | 可入栏 | `prefabs/pig_token.lua`，猪人的腰带，最多堆叠 40 |
| `pigguard` | 可生成 | 不能入栏 | `prefabs/pigman.lua` |
| `moonpig` | 可生成 | 无 inventoryitem，不能入栏 | `prefabs/pigman.lua:748–914,1007–1045`（`common(true)`、`moon`）。没有月台时 5 秒后死亡（`moonbeastbrain.lua` 的 `LostMoonBase`）。用 `c_spawn("moonpig")`、`c_save()` 验证世界恢复（ID、位置、名字、生命、物品栏、记住的月台）；`c_give("moonpig")` 被拒绝 |
| `hound` | 可生成 | 不能入栏 | `prefabs/hound.lua` |
| `firehound` | 可生成 | 不能入栏 | `prefabs/hound.lua` |
| `icehound` | 可生成 | 不能入栏 | `prefabs/hound.lua` |
| `deerclops` | 可生成 | 不能入栏 | `prefabs/deerclops.lua` |
| `bearger` | 可生成 | 不能入栏 | `prefabs/bearger.lua` |
| `dragonfly` | 可生成 | 不能入栏 | `prefabs/dragonfly.lua` |
| `beequeen` | 可生成 | 不能入栏 | `prefabs/beequeen.lua` |
| `beequeenhive` | 可生成 | 不能入栏 | `prefabs/beequeenhive.lua` |
| `beeguard` | 可生成 | 不能入栏 | `prefabs/beeguard.lua` |
| `moose` | 可生成 | 不能入栏 | `prefabs/moose.lua` |
| `antlion` | 可生成 | 不能入栏 | `prefabs/antlion.lua` |
| `toadstool` | 可生成 | 不能入栏 | `prefabs/toadstool.lua` |
| `toadstool_dark` | 可生成 | 不能入栏 | `prefabs/toadstool.lua` |
| `glommer` | 可生成，已接入 `c_spawn("glommer")` | 不能入栏，`c_give` 拒绝 | `prefabs/glommer.lua`，存档保留皮肤、生命、`glommerfuel` 产出剩余时间与 `ShouldLeaveWorld` |
| `lunarthrall_plant` | 可生成，已接入 `c_spawn("lunarthrall_plant")` | 不能入栏，`c_give` 拒绝 | `prefabs/lunarthrall_plant.lua`，存档保留生命、`targetswitched` 计时、冰冻抗性与寄生的植物 |
| `lunarthrall_plant_vine_end` | 可生成，已接入 `c_spawn("lunarthrall_plant_vine_end")` | 不能入栏，`c_give` 拒绝 | `prefabs/lunarthrall_plant.lua`，`persists = false`，不入档 |
| `lunarthrall_plant_vine` | 可生成，已接入 `c_spawn("lunarthrall_plant_vine")` | 不能入栏，`c_give` 拒绝 | `prefabs/lunarthrall_plant.lua`，`persists = false`，不入档 |
| `statueglommer` | 可生成 | 不能入栏 | `prefabs/statueglommer.lua` |
| `fossil_stalker` | `c_spawn("fossil_stalker")` 在脚点生成一份化石堆 | `c_give("fossil_stalker")` 会被拒绝 | `prefabs/fossil_mound.lua:223`；可追加碎片和锤掉，`c_save()` 保留 ID、位置、形态、尺寸和工作量 |
| `statue_marble` | `c_spawn("statue_marble")` 在脚点生成，随机 1～4 型外观 | `c_give` 会被拒绝 | `prefabs/statue_marble.lua`；可开采，`c_save()` 保留 ID、位置、`typeid` 和工作量 |
| `statue_marble_muse` | `c_spawn("statue_marble_muse")`，固定 1 型（悲剧） | `c_give` 会被拒绝 | `prefabs/statue_marble.lua` `SpecificFn(1)` |
| `statue_marble_pawn` | `c_spawn("statue_marble_pawn")`，固定 4 型（卒子） | `c_give` 会被拒绝 | `prefabs/statue_marble.lua` `SpecificFn(4)` |
| `statuemaxwell` | `c_spawn("statuemaxwell")`，生成后的下一帧做一次藤蔓判定 | `c_give` 会被拒绝 | `prefabs/statuemaxwell.lua`；`c_save()` 保留 `charlies_work`／`charlie_test`，工作量不入档 |
| `sculpture_knightbody` | `c_spawn("sculpture_knightbody")`，覆盖着大理石（工作量 6） | `c_give` 会被拒绝 | `prefabs/sculptures.lua` `makesculpture("knight")`；挖开、修复、满月／新月挣扎和复活已移植，`c_save()` 保留工作量 |
| `gargoyle_houndatk` | `c_spawn("gargoyle_houndatk")` | `c_give` 会被拒绝 | `prefabs/gargoyles.lua` `makegargoyle`（月犬，`atk` 姿态）；开采、石化、复活和碎裂已移植，`c_save()` 保留朝向、工作量 |
| `gargoyle_hounddeath` | `c_spawn("gargoyle_hounddeath")` | `c_give` 会被拒绝 | `prefabs/gargoyles.lua` `makegargoyle`（月犬，`death` 姿态）；开采、石化、复活和碎裂已移植，`c_save()` 保留朝向、工作量 |
| `gargoyle_werepigatk` | `c_spawn("gargoyle_werepigatk")` | `c_give` 会被拒绝 | `prefabs/gargoyles.lua` `makegargoyle`（月台疯猪，`atk` 姿态）；开采、石化、复活和碎裂已移植，`c_save()` 保留朝向、工作量和名字 |
| `gargoyle_werepigdeath` | `c_spawn("gargoyle_werepigdeath")` | `c_give` 会被拒绝 | `prefabs/gargoyles.lua` `makegargoyle`（月台疯猪，`death` 姿态）；开采、石化、复活和碎裂已移植，`c_save()` 保留朝向、工作量和名字 |
| `gargoyle_werepighowl` | `c_spawn("gargoyle_werepighowl")` | `c_give` 会被拒绝 | `prefabs/gargoyles.lua` `makegargoyle`（月台疯猪，`howl` 姿态）；开采、石化、复活和碎裂已移植，`c_save()` 保留朝向、工作量和名字 |
| `atrium_fence` | 可生成，`c_spawn("atrium_fence")` | 不能入栏，`c_give` 会拒绝 | `prefabs/atrium_fence.lua`，`c_save()` 保留 ID、位置和 `fenceid` |
| `atrium_gate` | 可生成 | 不能入栏 | `prefabs/atrium_gate.lua` |
| `atrium_statue` | 可生成 | 不能入栏 | `prefabs/atrium_statue.lua` |
| `atrium_statue_facing` | 可生成 | 不能入栏 | `prefabs/atrium_statue.lua` `MakeStatue("atrium_statue_facing", true)`；`c_save()` 保存朝向 `savedrotation` |
| `atrium_overgrowth` | 可生成 | 不能入栏 | `prefabs/atrium_overgrowth.lua` |
| `atrium_rubble` | 可生成 | 不能入栏 | `prefabs/atrium_rubble.lua` |
| `nightmaregrowth` | 可生成 | 不能入栏 | `prefabs/nightmaregrowth.lua`：sanityaura、碑文 inspectable、下一帧的 SpawnCrack（摧毁周边可工作物）；项目存档 `nightmareGrowth` 的 `crackRotation` 与 `storyprogress`；生成器与 retrofit prefab 未移植 |
| `ruins_statue_mage` | 可生成 | 不能入栏 | `prefabs/statueruins.lua` |
| `ruins_statue_mage_nogem` | 可生成 | 不能入栏 | `prefabs/statueruins.lua` |
| `ruins_statue_head` | 可生成 | 不能入栏 | `prefabs/statueruins.lua` |
| `ruins_statue_head_nogem` | 可生成 | 不能入栏 | `prefabs/statueruins.lua` |
| `lichen` | 可生成 | 不能入栏 | `prefabs/lichen.lua` |
| `reeds` | 可生成 | 不能入栏 | `prefabs/reeds.lua` |
| `carrot_planted` | 可生成 | 不能入栏 | `prefabs/carrot.lua`：野生的种下胡萝卜，采一次后移除 |
| `flower_evil` | 可生成 | 不能入栏 | `prefabs/flower_evil.lua`：随机 f1–f8，采一次得 `petals_evil` 后移除 |
| `weed_forgetmelots` | 可生成 | 不能入栏 | `prefabs/weed_plants.lua`：四个生长阶段，`full` 采得 `forgetmelots`，`bolting` 扩散 |
| `weed_forgetmelots_respawner` | 可生成 | 不能入栏 | `prefabs/forgetmelots.lua`：无美术，960–2400 秒后重新长出杂草 |
| `forgetmelots` | 可生成 | 可入栏 | `prefabs/forgetmelots.lua`：必忘我 |
| `slow_farmplot` | 可生成 | 不能入栏 | `prefabs/farmplot.lua` |
| `fast_farmplot` | 可生成 | 不能入栏 | `prefabs/farmplot.lua` |
| `plant_normal` | 可生成 | 不能入栏 | `prefabs/plant_normal.lua` |
| `plant_dug_small_fx` | 可生成 | 不能入栏 | `prefabs/plant_normal.lua`：不入档 |
| `plant_dug_medium_fx` | 可生成 | 不能入栏 | `prefabs/plant_normal.lua`：不入档 |
| `plant_dug_large_fx` | 可生成 | 不能入栏 | `prefabs/plant_normal.lua`：不入档 |
| `mast_malbatross` | 可生成 | 不能入栏 | `prefabs/mast.lua` |
| `support_pillar` | 可生成 | 不能入栏 | `prefabs/support_pillar.lua`：敲打减加固层和石料、垮塌、锤毁掉落、寻路墙已接入；地震、施工、脚手架未移植 |
| `shadow_forge` | 可生成 | 不能入栏 | `prefabs/shadow_forge.lua` |
| `oasislake` | 可生成 | 不能入栏 | `prefabs/oasislake.lua` |
| `beehive` | 可生成 | 不能入栏 | `prefabs/beehive.lua` |
| `wasphive` | 可生成 | 不能入栏 | `prefabs/wasphive.lua` |
| `slurtlehole` | 可生成 | 不能入栏 | `prefabs/slurtlehole.lua`：障碍、可燃、爆炸、350 生命、出怪；`c_save()` 保留生命、出怪组件与两个世界设置计时器。子实体 `slurtle`、稀有子实体 `snurtle` 与爆炸特效已接入 |
| `catcoonden` | 可生成 | 不能入栏 | `prefabs/catcoonden.lua`：障碍、可燃、锤击 4 次、9 条命、20 格缓存物品栏、出怪；`c_save()` 保留命数或修复延迟、缓存槽位年龄、出怪组件、世界设置计时器与物品栏。`catcoon` 子代和 `collapse_small` 特效未移植 |
| `chessjunk1`、`chessjunk2`、`chessjunk3` | 可生成 | 不能入栏 | `prefabs/chessjunk.lua`（用 `c_give("gears", 3)` 的齿轮右键修复；唤醒 `bishop_nightmare`、`knight_nightmare` 或 `rook_nightmare`） |
| `chesspiece_malbatross_marble` | 可生成 | 不能入栏 | `prefabs/chesspieces.lua`（存档组名 `chesspiece_malbatross`；其他材质和其他雕像未接入） |
| `archive_centipede_husk` | 可生成 | 不能入栏 | `prefabs/archive_centipede.lua`（仅残骸；活体 `archive_centipede` 未接入） |
| `chester` | 可生成，已接入 `c_spawn("chester")` | 不能入栏，`c_give` 拒绝 | `prefabs/chester.lua`，存档保留形态、皮肤、生命与储物；暗影储物空间单独保存 |
| `hutch` | `c_spawn("hutch")` 在脚点生成普通哈奇 | 世界实体，`c_give("hutch")` 拒绝 | 原版四向 bank、九格容器。存档保留形态、皮肤、生命和容器物品 |
| `wormhole` | 可生成 | 不能入栏 | `prefabs/wormhole.lua`：`teleporter` 配对与 `JUMPIN` 传送；`c_spawn` 生成的虫洞没有配对目标，配对来自存档并由 `c_save()` 保存 |
| `trap_starfish` | 可生成 | 不能入栏 | `prefabs/trap_starfish.lua:trap_starfish`：`mine` 触发、咬合伤害、复位与存档；挖起掉落 `dug_trap_starfish` |
| `dug_trap_starfish` | 可生成 | 可入栏 | `prefabs/trap_starfish.lua:dug_trap_starfish`：叠 10，`InheritMoisture(100, true)`，`deployable` DEFAULT 放下已咬合的 `trap_starfish` |
| `boat` | 可生成 | 不能入栏 | `prefabs/boat.lua:wood_fn`：船体、船沿 `boatlip` 与木板 `walkingplank` 子实体，`SGboat` 放置、待机与沉没（`fx_boat_crackle`、`fx_boat_pop`，掉 3 块 `boards`），皮肤与存档；装备 `oar` 后右键水面划船，甲板上的东西随船移动；拉帆、方向盘、锚和撞击伤害未移植 |
| `boat_item` | 可生成 | 可入栏（不可堆叠） | `prefabs/boat.lua:item_fn`：`deployable` 为 `DEPLOYMODE.CUSTOM`（`CanDeployBoatAtPointInWater`），放下后生成 `boat` 并进入 `place`；燃料 `LARGE_FUEL`、`MakeLargeBurnable`；带皮肤的船套件放出对应皮肤的船，木板换成对应的 `walkingplank_*` 皮肤 |
| `oar` | 可生成 | 可入栏 | `prefabs/oar.lua:oar`：非循环 `idle`，海面水波随实体休眠与唤醒，耐久、湿度和皮肤可往返存档 |
| `bedroll_straw` | 可生成 | 可入栏（叠 10） | `prefabs/bedroll.lua:bedroll_straw`：单帧 `idle`、燃料 180、小型燃烧与蔓延、作祟抛飞；从物品栏 `SLEEPIN` 进入 `SGwilson` 的 `bedroll` 状态，`onuse` 换上 `swap_bedroll_straw`，醒来按 `onwake` 用掉一卷；数量与湿度可往返存档 |
| `bundle` | 可生成 | 可入栏（不可叠） | `prefabs/bundle.lua:MakeBundle("bundle", 3, …)`：按件数换 `idle_small`／`_medium`／`_large` 与图标，6 个皮肤；`UNWRAP` 经 `SGwilson` 的 `dolongaction` 把物品放到地上，留 `waxpaper` 与 `bundle_unwrap` 特效；燃烧时不能打开，烧完只留 `ash` 和物品；包内物品记录与来源可往返存档；可由 `bundlewrap` 打包得到。偷看未移植 |
| `bundlewrap` | 可生成 | 可入栏（叠 20） | `prefabs/bundle.lua:MakeWrap("bundle", "bundle_container", nil, false)`：`bundlemaker` 指向 `bundle_container`／`bundle`，燃料 45，小型燃烧、作祟抛飞，6 个皮肤；数量与湿度可往返存档。`BUNDLE` 经 `SGwilson` 的 `bundle`／`bundling`／`bundle_pst` 和玩家 `bundler` 打开 2×2 的 `bundle_container`，`WRAPBUNDLE` 包出同皮肤的 `bundle`，中途离开归还物品和包装；进行中的打包存入 `players.local.bundler` |
| `moon_altar_crown` | 可生成 | 可入栏，单件（与其他部件相同；装备后背起） | `prefabs/moon_altar_pieces.lua:makepiece`：未激活天体贡品；地上是小型重物障碍（`heavyobstaclephysics`，落地 0.5 秒后成为障碍），右键 `PICKUP` 背起后进入 `SGwilson` 的 `heavylifting_start`，玩家换上 `swap_altar_crownpiece`、移速乘 0.15、只能做 `encumbered_valid` 动作，`DROP` 经 `heavylifting_drop` 放下；受击、滑倒和死亡强制放下；地上与背着的都可往返存档。`calling_moon_relics`（`moon_device`）和 `moon_altar_cosmic`（`_socket_product`，月亮裂隙因此拒绝贡品）未移植 |
| `telebase` | 可生成 | 不能入栏 | `prefabs/telebase.lua:commonfn`：只移植显示、标签、组件与存档；宝石底座 `gemsocket`、传送法杖目的地和全部回调未移植 |
| `flower` | 可生成 | 不能入栏 | `prefabs/flower.lua:plainfn`：随机 f1–f10／1% rose，无 planted 标记；已接入调试生成及保存恢复 |
| `evergreen`、`evergreen_short`、`evergreen_normal`、`evergreen_tall` | 可生成 | 不能入栏 | `prefabs/evergreens.lua` normal build：保存名统一为 `evergreen`，四阶段生长，`CHOP` 砍伐、`DIG` 铲树桩；`c_save()` 保留站立树的 `lunarhailbuildup`（按阶段 2／3／4 限定 `workleft`，树桩和烧毁树移除）；松果为单独库存物品 |
| `deciduoustree`、`deciduoustree_short`、`deciduoustree_normal`、`deciduoustree_tall` | 可生成 | 不能入栏 | `prefabs/deciduoustrees.lua` normal build：统一保存为 `deciduoustree`，三阶段循环生长，`CHOP` 砍伐、`DIG` 铲树桩；季节树叶与 `acorn` 掉落沿用正常树分支，无 `inventoryitem` |
| `moon_tree`、`moon_tree_short`、`moon_tree_normal`、`moon_tree_tall` | 可生成 | 不能入栏 | `prefabs/moontree.lua`：世界实体，支持三阶段循环生长；各构造的保存名统一为 `moon_tree` |
| `moonbutterfly_sapling` | 可生成 | 不能入栏 | `prefabs/planted_tree.lua`：`baby_moon_tree`，`timer` 到期生成 `moon_tree_short`；`moonbutterfly.lua:OnDeploy` 种下此实体并消耗一只月蛾 |
| `flower_rose` | 可生成 | 不能入栏 | `prefabs/flower.lua:rosefn`：强制 rose、注册 DoRoseBounceAnim，运行时及保存名为 flower；已接入调试生成及保存恢复 |
| `flower_cave` | 可生成 | 不能入栏 | `prefabs/flower_cave.lua` |
| `flower_cave_double` | 可生成 | 不能入栏 | `prefabs/flower_cave.lua` |
| `flower_cave_triple` | 可生成 | 不能入栏 | `prefabs/flower_cave.lua` |
| `grass` | 可生成 | 不能入栏 | `prefabs/grass.lua` |
| `berrybush` | 可生成 | 不能入栏 | `prefabs/berrybush.lua` normal 分支：`PICK` 浆果、动态再生、冬季暂停、`DIG` 铲取与施肥移植；支持三款原版皮肤 |
| `monkeytail` | 可生成 | 不能入栏 | `prefabs/monkeytail.lua`：`PICK` 芦苇、冬季暂停再生、`DIG` 挖取；移植后施肥恢复 5–7 次采摘额度 |
| `sapling` | 可生成 | 不能入栏 | `prefabs/sapling.lua` |
| `sapling_moon` | 可生成 | 不能入栏 | `prefabs/sapling.lua` |
| `cave_banana_tree` | 可生成 | 不能入栏 | `prefabs/cave_banana_tree.lua`：`PICK` 香蕉、冬季暂停再生、`CHOP` 倒下成树桩、烧毁成烧焦的树 |
| `cave_banana_stump` | 可生成 | 不能入栏 | `prefabs/cave_banana_tree.lua`：`DIG` 掉落木头，烧毁留灰烬 |
| `cave_banana_burnt` | 可生成 | 不能入栏 | `prefabs/cave_banana_tree.lua`：`CHOP` 掉落木炭，保存 `no_banana` |
| `sanityrock`、`insanityrock` | 可生成 | 不能入栏 | `prefabs/nightmarerock.lua`：无 inventoryitem；项目已接入 `SGnightmarerock`（`raise` / `lower` / `conceal` / `reveal`）、障碍物与寻路墙随激活开关、inspectable 状态，以及 `sanity_raise` / `sanity_lower` 特效；静态布局 `default_pigking` 在猪王周围放置各 4 块，可由 `c_save()` 保存位置与实体 ID |
| `pond` | 可生成 | 不能入栏 | `prefabs/pond.lua` |
| `marsh_plant` | 可生成 | 不能入栏 | `prefabs/marsh_plant.lua`：无 inventoryitem；项目已接入可燃、传播、检查和作祟（`MakeHauntableIgnite` 的点燃在源码中已注释） |
| `pigking` | 可生成 | 不能入栏 | `prefabs/pigking.lua`：`trader`（tradable 的 `goldvalue` 换金块）、`SGpigking`（idle / cointoss / happy / unimpressed / sleep / wake）、`WatchWorldState("isnight")`、障碍物与地图图标；小游戏、作祟与 YOTP 外观未接入。`c_spawn` 不放置 `default_pigking` 布局；`c_save()` 保存身份与位置 |
| `tumbleweed` | 可生成 | 不能入栏 | `prefabs/tumbleweed.lua`、`components/blowinwind.lua`、`components/worldwind.lua`：风向驱动滚动、`PICK` 触发 `startlongaction` 停止／重启、3 件加权战利品与 `break` 特效；未接入燃烧、音效和作祟，无 prefab 的战利品不掉落 |
| `hotspring` | 可生成 | 不能入栏 | `prefabs/hotspring.lua`：heater（`HOTSPRING_HEAT` PASSIVE 45 / ACTIVE 90）、投入沐浴球后点亮的光源与 `bathbombable`；项目已接入这三条分支，以及蒸汽、水源、音效、月圆结晶、`MINE` 开采（6 次）、采空后随月相注满，和 `OnSave` 的四种状态与 `workleft` 存档；`bathingpool` 只有半径配置，泡澡（SOAKIN）未接入 |
| `bathbomb` | 可生成 | 可 `c_give` | `prefabs/bathbomb.lua`：`bathbomb`、`fuel`（`MED_FUEL`）、可燃、堆叠 20、无 perishable；`BATHBOMB` 动作经 `bathbomb` 与 `bathbombable` 标签匹配，库存图标 `bathbomb.tex`（`inventoryimages1.xml`） |
| `lava_pond` | 可生成 | 不能入栏 | `prefabs/lava_pond.lua`：有 heater，无 inventoryitem；项目已接入供热接口、外观、障碍和布局存档 |
| `lava_pond_rock`、`lava_pond_rock2`～`lava_pond_rock7` | 可生成 | 不能入栏 | `prefabs/lava_pond.lua:makerock` 的 7 个实际 ID；无 inventoryitem，独立生成时可持久化，池的子焦岩不独立持久化 |
| `pond_mos` | 可生成 | 不能入栏 | `prefabs/pond.lua`：蚊子池，3～4 只蚊子出怪、冻结／融雪；`c_save()` 保留出怪器、世界设置计时器和植物偏移 |
| `rock_petrified_tree` | 可生成 | 不能入栏 | `prefabs/rocks.lua`：石化树，按 `treeSize` 选择外观、掉落与工作量；读档重设工作量 |
| `daywalker_pillar` | 可生成 | 不能入栏 | `prefabs/daywalker_pillar.lua`：末日行者石柱，三层外观、大理石掉落、可锤倒；`c_save()` 保留工作量 |
| `klaus_sack` | 可生成 | 不能入栏 | `prefabs/klaus_sack.lua`：赃物袋。`klaussackkey` 打开它并掉出 4 个 `bundle`；`deer_antler1`～`3` 会被消耗、弹出 `boneshard`，袋子抖动；存档 `despawnday`、`entitytracker` |
| `rock_ice` | 可生成 | 不能入栏 | `prefabs/rock_ice.lua`：冰块，按季节在 `dryup`、`empty`、`short`、`medium`、`tall` 间变化，可开采掉 `ice`；存档 `stage`、`remove_on_dryup`、`timer`、`lunarhailbuildup` |
| `rock_ice_temperature` | 可生成（只有水洼） | 不能入栏 | `prefabs/rock_ice_temperature.lua`：按当地温度每 5 天变化一级，干涸后移除。原版由 `deerclopseyeball_sentryward`（未移植）生成并设为 `short`；控制台生成的没有阶段，不显示冰块；存档 `stage`、`savedscale`、`timer`、`lunarhailbuildup` |
| `sharkboi_ice_hazard` | 可生成 | 不能入栏 | `prefabs/sharkboi_ice_hazard.lua`：海上浮冰，每 10 天长一级，被开采、火烤或船撞到底后移除；存档同上一行 |
| `deer_antler1`、`deer_antler2`、`deer_antler3`、`klaussackkey` | 可生成 | 可入栏（不堆叠） | `prefabs/deer_antler.lua`：`klaussackkey` 组件，只有 `klaussackkey` 是真钥匙，它带 `irreplaceable` |
| `resurrectionstatue` | 可生成 | 不能入栏 | `prefabs/resurrectionstatue.lua`：肉块雕像，附体扣 40 生命，幽灵可远程复活；`c_save()` 保留皮肤、烧毁状态与附体玩家 |
| `resurrectionstone` | 可生成 | 不能入栏 | `prefabs/resurrectionstone.lua`：重生石，20 秒冷却、10 秒复活超时修复、落雷掉落；`c_save()` 保留 touchstone id 与冷却 |
| `monkeybarrel` | 可生成 | 不能入栏 | `prefabs/monkeybarrel.lua`：猴子桶，猴群出怪、摇晃、可燃、锤 4 次；`c_save()` 保留出怪器与世界设置计时器 |
| `pond_cave` | 可生成 | 不能入栏 | `prefabs/pond.lua`：硝石晶体随酸度生成、可开采 3 次、`c_save()` 保留酸度、工作量、晶体布局、出怪器和植物偏移 |
| `rock1` | 可生成 | 不能入栏 | `prefabs/rocks.lua` |
| `rock2` | 可生成 | 不能入栏 | `prefabs/rocks.lua` |
| `rock_flintless` | 可生成 | 不能入栏 | `prefabs/rocks.lua` |
| `rock_flintless_med` | 可生成 | 不能入栏 | `prefabs/rocks.lua` |
| `cave_hole` | 可生成 | 不能入栏 | `prefabs/cave_hole.lua` |
| `pillar_ruins` | 可生成 | 不能入栏 | `prefabs/pillar.lua` |
| `pillar_cave` | 可生成 | 不能入栏 | `prefabs/pillar.lua` |
| `pillar_cave_flintless` | 可生成 | 不能入栏 | `prefabs/pillar.lua` |
| `pillar_cave_rock` | 可生成 | 不能入栏 | `prefabs/pillar.lua` |
| `pillar_algae` | 可生成 | 不能入栏 | `prefabs/pillar.lua` |
| `pillar_atrium` | 可生成 | 不能入栏 | `prefabs/atrium_pillar.lua` |
| `archive_pillar` | 可生成 | 不能入栏 | `prefabs/archive_pillar.lua` |
| `moon_fissure` | 可生成 | 不能入栏 | `prefabs/moon_fissure.lua` |
| `moon_fissure_fx` | 可生成 | 不能入栏 | `prefabs/moon_fissure.lua` |
| `moon_altar` | 可生成 | 不能入栏 | `prefabs/moon_altar.lua` |
| `moon_altar_link_fx_spawner`、`moon_altar_link_fx` | 可生成 | 不能入栏 | `prefabs/moon_altar.lua`、`fx.lua` |
| `moon_altar_glass`、`moon_altar_seed`、`moon_altar_idol` | 可生成 | 可入栏，单件 | `prefabs/moon_altar_pieces.lua` |
| `watertree_pillar` | 可生成 | 不能入栏 | `prefabs/watertree_pillar.lua` |
| `oceantree` | 可生成 | 不能入栏 | `prefabs/oceantree.lua` |
| `oceantree_pillar` | 可生成 | 不能入栏 | `prefabs/oceantree_pillar.lua` |
| `oceantree_pillar_ripples` | 可生成（不入档） | 不能入栏 | `prefabs/oceantree_pillar.lua` |
| `oceantree_pillar_roots` | 可生成（不入档） | 不能入栏 | `prefabs/oceantree_pillar.lua` |
| `oceantree_pillar_leaves` | 可生成（不入档） | 不能入栏 | `prefabs/oceantree_pillar.lua` |
| `oceanvine` | 可生成 | 不能入栏 | `prefabs/oceanvine.lua` |
| `oceanvine_deco` | 可生成 | 不能入栏 | `prefabs/oceanvine_deco.lua` |
| `vault_pillar` | 可生成 | 不能入栏 | `prefabs/vault_pillar.lua` |
| `monkeypillar` | 可生成 | 不能入栏 | `prefabs/monkeypillar.lua` |
| `rock_flintless_low` | 可生成 | 不能入栏 | `prefabs/rocks.lua` |
| `moonglass_rock` | 可生成 | 不能入栏 | `prefabs/rocks.lua` |
| `farm_plow` | 可生成 | 不能入栏 | `prefabs/farm_plow.lua` |
| `farm_soil` | 可生成 | 不能入栏 | `prefabs/farm_soil.lua` |
| `farm_soil_debris` | 可生成 | 不能入栏 | `prefabs/farm_soil_debris.lua` |
| `farm_plant_randomseed` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_asparagus` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_carrot` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_corn` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_dragonfruit` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_durian` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_eggplant` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_garlic` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_onion` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_pepper` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_pomegranate` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_potato` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_pumpkin` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_tomato` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `farm_plant_watermelon` | 可生成 | 不能入栏 | `prefabs/farm_plants.lua` |
| `domesticplantherd` | 可生成 | 不能入栏 | `prefabs/domesticplantherd.lua` |
| `bernie_big` | 可生成 | 不能入栏 | `prefabs/bernie_big.lua` |
| `wave_shimmer`、`wave_shimmer_med`、`wave_shimmer_deep` | 可生成 | 不能入栏 | `prefabs/wave_shimmer.lua`：播完一次或休眠即移除，不存档 |
| `wave_shore` | 可生成 | 不能入栏 | `prefabs/wave_shore.lua`：同上；命令不调用 `SetAnim` |

## 生物与特殊实体

butterfly、fireflies 已计入前面的地面物品目录；本表重复列出它们以说明生物的分类依据。

| prefab ID | c_spawn | c_give | 源码与说明 |
| --- | --- | --- | --- |
| `rabbit` | 可生成 | 可入栏 | `prefabs/rabbit.lua:385` |
| `crow` | 可生成 | 可入栏 | `prefabs/birds.lua:343` |
| `robin` | 可生成 | 可入栏 | `prefabs/birds.lua:343` |
| `robin_winter` | 可生成 | 可入栏 | `prefabs/birds.lua:343` |
| `canary` | 可生成 | 可入栏 | `prefabs/birds.lua:343`；项目移植野外形态（`SGbird`、`birdbrain`）与物品形态（见下） |
| `bee` | 可生成 | 可入栏 | `prefabs/bee.lua:184`；项目已接入（见上表） |
| `killerbee` | 可生成 | 可入栏 | `prefabs/bee.lua:184`；项目已接入（见上表） |
| `mosquito` | 可生成 | 可入栏 | `prefabs/mosquito.lua:203` |
| `butterfly` | 可生成 | 可入栏 | `prefabs/butterfly.lua:129` |
| `fireflies` | 可生成 | 可入栏 | `prefabs/fireflies.lua:225` |
| `spider` | 可生成 | 可入栏 | `prefabs/spider.lua:702`；初始 canbepickedup=false 限制地面拾取动作，GiveItem 入口不检查该标记。项目已接入（见上表） |
| `bernie_active` | 可生成 | 入栏时转换为 bernie_inactive | `prefabs/bernie_active.lua:75` 的拾取回调、`:158` 的组件添加 |
| `shadow_thrall_parasitehat` | 有构造路径 | 有 inventoryitem，带 NPC 专用生命周期逻辑 | `prefabs/hats.lua:5786`；不纳入项目玩家帽子、库存 metadata、配方或图标 fallback |

项目对 `crow`、`robin`、`robin_winter` 的支持：`c_give` 入栏，`c_spawn` 生成 `SGbird` `stunned_loop` 姿势的地面物品（`canbepickedup` 恢复可拾取）；野外飞行、`birdbrain`、`birdspawner` 和 `flyaway` 超时未移植。`canary` 的 `c_spawn` 生成野外形态：按 `SGbird` 从 `glide` 落地后待机、换向、啄食、跳动、鸣叫，`birdbrain` 遇到威胁（5 码内的 `player`／`monster`／`scarytoprey`）或夜晚飞走并移除；`c_give` 入栏，丢下后进入 `stunned` 可再拾取。`birdspawner` 仍未移植。

spider.lua 还有其他共享构造的蜘蛛，但本表只单列已查看的 `spider`，不把所有变体重复计数；`spider_warrior`、`spider_dropper`、`spider_healer`、`spider_hider`、`spider_spitter`、`spider_water`、`spider_moon` 已接入（见上表）。普通玩家的地面拾取、使用与角色专属玩法仍需分别核对。

## 分体 ID、命名与特殊行为

| prefab / 场景 | 静态源码结论 | 源码位置 |
| --- | --- | --- |
| `wall_stone` 与 `wall_stone_item` 等墙 | 建成墙只能生成；墙物品可生成、可入栏。原版 c_spawn("wall_stone_item") 生成墙物品。 | `prefabs/walls.lua:218`（物品组件）、`:377`、`:378`（两个注册项） |
| `berrybush` 与 `dug_berrybush` | 前者是世界植物，仅可生成；后者由 plantables.lua 添加 inventoryitem，两种命令均可用。健康植株可铲取移植，缺肥／枯萎时铲取只掉两根树枝；普通浆果丛的三款源皮肤在两种形态间映射。 | `prefabs/berrybush.lua:dig_up_common`、`prefabs/plantables.lua:121` |
| `monkeytail` 与 `dug_monkeytail` | 前者是世界植物，仅可生成；后者由 plantables.lua 添加 inventoryitem，两种命令均可用，可栽种回猴尾草。 | `prefabs/monkeytail.lua:156`、`prefabs/plantables.lua:93`、`:174` |
| `farm_plow` 与 `farm_plow_item` | 前者是部署后的工作机器，不能入栏；后者是打包物品，支持两种命令。 | `prefabs/farm_plow.lua:309`、`:362`、`:363` |
| `bernie_inactive`、`bernie_active`、`bernie_big` | inactive 可生成与入栏；active 的 OnPickup 转换为 inactive 并交给玩家；big 没有 inventoryitem。 | `prefabs/bernie_inactive.lua:272`、`prefabs/bernie_active.lua:22`、`:75`、`:158`、`prefabs/bernie_big.lua` |
| `backpack` | 有 inventoryitem，但 cangoincontainer=false；不能放普通格，GiveItem 可能放鼠标持有位置，取决于库存状态。 | `prefabs/backpack.lua:268`、`:269`；`components/inventory.lua:1177` |
| `phonograph` 与 `record` | 留声机虽然外观类似建筑，实际有 inventoryitem；两者均支持生成与入栏。record 的源文件名是 records.lua。 | `prefabs/phonograph.lua:190`；`prefabs/records.lua:98`、`:114` |
| `lantern` | 提灯实际 prefab ID 是 lantern，源文件名是 mininglantern.lua。 | `prefabs/mininglantern.lua:259`、`:302` |
| `shadow_thrall_parasitehat` | NPC 专用实体，有共用帽子组件不等于可作为普通玩家帽子导入；保留项目排除规则。 | `prefabs/hats.lua:5786`；[item-art](../packages/prefab/docs/item-art.md) |

## 原版 Lua 与当前项目

本页记录原版源码判断。项目自己的命令由注册表和物品定义决定；查看原版结果时需分别检查项目是否已经接入对应 prefab。

| 项目范围 | 当前依据 / 差异 |
| --- | --- |
| c_spawn 支持的 ID | [src/prefabDefinitions.ts](../src/prefabDefinitions.ts) 的 debugSpawnIds；各 prefab 的命令说明见 [prefab README](../packages/prefab/README.md)。 |
| c_give 支持的 ID | [src/inventoryItems.ts](../src/inventoryItems.ts) 的 INVENTORY_ITEM_SPECS；命令通过物品定义校验，并由库存系统添加。 |
| 参数 | 项目支持 c_spawn("prefab_id") 和 c_give("item_id", count)，不支持原版的 dontselect，也未接入 c_spawn 的数量参数。 |
| 墙物品的 c_spawn | 项目 wall_*_item 别名生成建成墙，与原版生成墙物品不同。 |
| 背包入栏 | 项目将背包作为普通库存物品，每个占一格；原版的 cangoincontainer=false 不适用于当前项目库存模型。 |
| torch 等普通物品 | 原版两种命令都可用；项目的 torch 已支持 c_give 与 c_spawn，其他普通物品的 c_spawn 仍需单独出现在 debugSpawnIds 中。 |

此表记录源码调查及对应的项目实现说明；当前命令支持范围以注册表和 [prefab README](../packages/prefab/README.md) 为准。

2026-10-14 补充石果灌木：`prefabs/rock_avocado_bush.lua` 注册世界实体 `rock_avocado_bush`（无 inventoryitem，只支持 `c_spawn`）；`prefabs/plantables.lua` 的 `name = "rock_avocado_bush"` 经共享构造注册 `dug_rock_avocado_bush`，带 inventoryitem 与 stackable，可 `c_spawn` / `c_give`；`prefabs/rock_avocado_fruit.lua` 注册硬壳 `rock_avocado_fruit`，库存实际图名为 `rock_avocado_fruit_rockhard`，同样支持两种命令。支持灌木采摘、四阶段生长、移植与施肥，以及硬壳果实的库存／地面形态。

2026-10-14 补充火药：`prefabs/gunpowder.lua` 注册 `gunpowder`，带 inventoryitem 与 stackable，可 `c_spawn` / `c_give`；`explode_small` 是其爆炸特效 prefab，无 inventoryitem，不作为独立命令目标。火药 `MakeSmallBurnable(3 + math.random() * 3)` 且 `SetOnBurntFn(nil)`，烧尽由 `burnable.lua:DoneBurning` 调用 `explosive:OnBurnt()`，范围 3 DST 单位内对 `workable` 执行 `WorkedBy(10 * 叠数)`（背包物品最多处理 20 件，按各自叠数放大）、点燃无 `fueled` 的 `burnable` 并推送 `explosion`；硬壳石果因此被整堆开采，超出上限而幸存的石果由 `OnExplosion_rock_avocado_fruit_full` 的 `LaunchAt` 弹开。战斗伤害、码头伤害、`explosiveresist` 和屏幕闪动尚未实现。

2026-10-14 补充木栅栏：`prefabs/fence.lua` 注册世界实体 `fence`（无 inventoryitem，只支持 `c_spawn`）和部署物 `fence_item`（`stackable` `STACK_SIZE_MEDITEM`、`inventoryitem`、`deployable` `DEPLOYMODE.WALL`，可 `c_spawn` / `c_give`）。与项目的 `wall_*_item` 别名不同，`c_spawn("fence_item")` 生成地面物品而不是建成栅栏，建成栅栏用 `c_spawn("fence")`。同文件还有 `fence_gate`、`fence_gate_item`、`quagmire_park_gate` 和 `fence_junk`，`fence_electric*` 与 `fence_rotator` 在其他文件，均不在当前范围内。

2026-10-14 补充开壳与石果芽：同一 `prefabs/rock_avocado_fruit.lua` 注册 `rock_avocado_fruit_ripe`、`rock_avocado_fruit_ripe_cooked`、`rock_avocado_fruit_sprout`，均带 inventoryitem 与 stackable，可 `c_spawn` / `c_give`；世界幼苗 `rock_avocado_fruit_sprout_sapling` 没有 inventoryitem，只可 `c_spawn`。硬壳果实的 `workable` 为 `MINE`，普通命中开 1 个，按单果 65% 熟果 / 1% 芽 / 34% 石头抽签；芽部署后生成世界幼苗，`timer.grow` 为 `5 * day_time = 1500` 秒，`seed_growth` 结束生成原生 `rock_avocado_bush`。`timer` 保存正在等待的计时器，破土动画与烧毁进度无自定义存档。命令、剩余石果数量、产物、工具耐久、幼苗身份／位置与剩余生长时间均纳入保存／恢复验证。

2026-10-16 补充 `marblebean`、`marblebean_sapling`、`marbleshrub`：`prefabs/marblebean.lua` 的种子带 inventoryitem、stackable（`STACK_SIZE_SMALLITEM`）和 `deployable`（PLANT），可 `c_spawn` / `c_give`；`prefabs/planted_tree.lua` 的 `marblebean_sapling` 与 `prefabs/marbleshrub.lua` 的 `marbleshrub`、`marbleshrub_short`、`marbleshrub_normal`、`marbleshrub_tall` 没有 inventoryitem，只可 `c_spawn`（后三者只改变起始阶段，实例 prefab 仍是 `marbleshrub`）。树苗 `workable` 为 `DIG`（铲子），灌木为 `MINE`（镐）。命令、树苗剩余生长时间、灌木阶段 / 剩余时间 / 外形 / 明度和开采掉落均纳入保存 / 恢复验证。

2026-10-16 补充 `pighead`：`prefabs/stickheads.lua` 的 `pighead` / `mermhead` 同一构造函数，没有 inventoryitem，只可 `c_spawn`（本项目目前只移植 `pighead`）。`workable` 为 `HAMMER`（3 次），`MakeSmallBurnable(inst, nil, nil, true)` 可点燃，`DeconstructRecipe("pighead", 4 猪皮 + 4 树枝)` 作为 `lootdropper` 的配方掉落。命令、烧毁标记与位置纳入保存 / 恢复验证。

2026-10-16 补充 `mermhead` 与 `pondfish`：`mermhead` 与 `pighead` 同属 `prefabs/stickheads.lua`，只可 `c_spawn`；`DeconstructRecipe("mermhead", 1 pondfish + 4 spoiled_food + 4 twigs)` 提供锤子掉落。`prefabs/pondfish.lua` 的 `pondfish` 带 inventoryitem（无 stackable），可 `c_spawn` / `c_give`。

2026-10-16 补充 `fishingrod` 与池塘钓鱼：`prefabs/fishingrod.lua` 的 `fishingrod` 带 inventoryitem、equippable、finiteuses（`FISHINGROD_USES` = 9）、weapon 和 `fishingrod` 组件，可 `c_spawn` / `c_give`，有 `fishingrod_block`、`fishingrod_curl`、`fishingrod_sword` 三个皮肤。`prefabs/pond.lua` 的 `pond` 挂 `fishable`（`FISH_RESPAWN_TIME` = 160 秒），`pond_mos` / `pond_cave` 不在当前范围。`fishable` 保存 `{ fish = fishleft }`（仅当少于 10 条），`fishingrod` 本身不保存状态，读档后不在钓鱼状态。`SGwilson.lua` 的 `fishing_pre`、`fishing`、`fishing_nibble`、`fishing_strain`、`catchfish`、`loserod`、`fishing_pst` 与 `fishingcancel` 事件已移植；`REEL` 是即时动作，由控制器直接调用鱼竿组件。命令、鱼数、鱼竿耐久与皮肤纳入保存 / 恢复验证。

2026-10-17 补充 `prefabs/archive_props.lua` 的静态部分：该文件注册 13 个世界 prefab，均无 inventoryitem，只可 `c_spawn`，没有 `c_give`。当前移植 `archive_moon_statue`、`archive_rune_statue`、`archive_portal`、`archive_switch_base`、`archive_switch_pad`、`archive_ambient_sfx`、`rubble1`、`rubble2`。月亮雕像（`statuefn`）带 `workable`（`MINE`，`TUNING.MARBLEPILLAR_MINE` = 10 次）和 `archive_statues` 掉落表（`thulecite` 与 `moonrocknugget` 必掉，另有 5% 再掉一个 `moonrocknugget`），完成时生成 `collapse_small`（`rock` 材质：`destroy_smoke` 加 `wilson/rock_break`）并移除；`workable` 不保存进度（`savestate = false`），存档只写 `anim`（`math.random(4)`）。符文雕像（`runefn`）无 `workable`，`anim` 为 `math.random(3)`，`inspectable.getstatus` 首次检查时按模块级 `_storyprogress` 分配 `LINE_1`～`LINE_5` 并保存 `storyprogress`，读档后计数取已有最大值。传送门与开关底座／踏板用 `ANIM_ORIENTATION.OnGround` 与 `LAYER_BACKGROUND`，传送门另挂 `DECOR | NOCLICK` 的 `archive_portal_base` 阴影子实体并 `SetEightFaced`。`archive_switch_pad` 是 `persists = false`，`rubble1` / `rubble2` 是下一帧自我移除的世界生成物件，`c_spawn` 生成的空实体在下一游戏帧移除，`c_save()` 不导出。2026-11-06：这些 prefab 已从 `ArchivePropsManager` 迁到 `archivePropsPrefabs` 并由全局 `PrefabEntityManager` 注册，传送门阴影改为不入档子实体 `archive_portal_shadow`。未移植：`archive_security_desk`、`archive_security_pulse`（及 `_sfx`）、`archive_security_waypoint`、`archive_switch`，以及它们依赖的 `archivemanager`、`childspawner`、`follower`、`grottowarmanager` 和 `archive_securitypulsebrain`；因此传送门的 `POWEROFF` 检查文本、`ms_register_vault_lobby_exit_target` 事件、开关底座朝向最近 `archive_switch` 的旋转、`arhivepoweron/off` 响应、环境声以及 `MakeHauntableWork` 都未接入，`inspectable` 目前只在符文雕像实例上以 `getstatus` / `descriptionfn` 暴露源逻辑（项目尚无 Examine 动作）。命令、月亮雕像开采掉落、符文故事进度、传送门与底座位置纳入保存／恢复验证。

2026-10-17 补充死亡流程的骷髅与幽灵（`stategraphs/SGwilson.lua` death 的 `animover`、`prefabs/skeleton.lua`、`prefabs/player_common_extensions.lua` 的 `SpawnDeathProduct` / `CommonPlayerDeath` / `OnMakePlayerGhost`、`stategraphs/SGwilsonghost.lua`）。`skeleton_player` 只可 `c_spawn`，没有 `c_give`；移植其带 `playerskeleton` 标签、`MakeSmallObstaclePhysics(.25)`、`workable`（`HAMMER`，`TUNING.SKELETON_WORK` = 3 次）、`skeleton_player` 掉落表（两个 `boneshard`，必掉）、完成时 `collapse_small`（`rock` 材质）并移除的部分；`anim` 为 `math.random(1, 6)`（`idle1`～`idle6`），存档写 `anim`、`char`、`playername`、`userid`、`pkname`、`cause`（`SetSkeletonDescription` 把死因转小写，被玩家击杀时不存）。2026-10-17 追加 `skeleton`、`skeleton_notplayer`、`skeleton_notplayer_1`、`skeleton_notplayer_2`：同样可 `c_spawn`、无 `c_give`，`anim` 取 `common_fn` 的 `animnum_min..animnum_max`（`skeleton` 1～6，`skeleton_notplayer` 7～8，`_1` 固定 7，`_2` 固定 8），掉落表 `skeleton`（两个 `boneshard` 必掉，`scrapbook_page` 10%），存档只写 `anim`。未移植：`Decay` / `skeletonspawntime` 的 `age`、`playeravatardata`、`shallow_grave` 与 `ms_skeletonspawn`。生命降到 0 时 `death` 状态在 `animover` 向玩家推送 `makeplayerghost { skeleton = IsPassableAtPoint }`（`turfMap` 非海洋、非 `INVALID`），`OnMakePlayerGhost` 生成骷髅与 `die_fx`（`fx.lua`：`die` 构建、`small`，`dontstarve/common/deathpoof`，棕色 `tint`），换用 `ghost` bank 与 `ghost_waxwell_build`，进入 `SGwilsonghost`（`appear` → `idle`，`run` 沿用 `idle` 循环，`hit` 由 `attacked` 触发，`ghost_howl` 两层并发），加 `playerghost` 标签、`GHOST_LIGHT_OVERRIDE` = .5 与 `(180, 195, 225)/255`、强度 .6、半径 .5、衰减 .6 的光源，`MakeGhostPhysics`（只与地面碰撞，穿过障碍），并按 `CommonPlayerDeath` 移除 `slipperyfeet`、设无敌且不可治疗、理智 50%、饥饿 2/3，生命设为 `RESURRECT_HEALTH` = 50，`player_classified:SetGhostMode` 对应 `playerGhostMode`（驱动 `ghost_cc` 色彩立方体）。存档在 `players.local.ghost` 写 `is_ghost`，读档按 `loading` 恢复：不生成骷髅和 `die_fx`、跳过 `appear`、保留已保存的数值。幽灵无任何 action handler，不能跳跃、合成、表情和使用物品；`haunt`、`dissipate`、`talk`、`remoteresurrect`、`migrate`、`rewindtime` 状态、复活、死亡公告和 `playercorpse` 分支未接入。素材 `skeletons.zip`、`die.zip`、`ghost_waxwell_build.zip`、`player_ghost_withhat.zip` 与 `common.fsb-187.wav`、`ghost.fsb-12..19.wav` 已按 FEV（`common/deathpoof` sounddef 476、`ghost/ghost_howl` sounddef 1889 / 1891）核对。命令、骷髅敲碎掉落、保存／恢复与死亡转幽灵纳入验证（`packages/prefab/tests/skeleton.test.ts`、`tests/browser/player_ghost.spec.ts`）。


2026-10-17 补充 `cave_entrance`、`cave_entrance_open`：`prefabs/cave_entrance.lua` 的两个世界实体没有 inventoryitem，只可 `c_spawn`。封闭入口使用 `anim/cave_entrance.zip`（`idle_closed` / `med` / `low`），`workable` 为 `MINE`（`TUNING.ROCKS_MINE` = 6），完成后播放 `rock_break` 音效，掉落 `rocks`×2、`flint`×3，并在同一位置生成 `cave_entrance_open`（`no_access` 循环、`LAYER_BACKGROUND`、小地图 `cave_open.png`）。`cave_entrance_open` 带 `worldmigrator`（`packages/componets/src/worldmigrator.ts`，目的地 `Caves`，`migration_available` 切到 `open`、`migration_unavailable` 切到 `no_access`、`migration_full` 切到 `over_capacity`，`migrator` 标签随 ACTIVE），左键 `MIGRATE`（`packages/stategraphs/src/migrate.ts`，SGwilson `migrate` 状态）经场景注入的 `shard.migratePlayer` 重载页面到同目录的 `Caves.json`；迁移时地表存档、玩家物品与状态、计时器及 `childspawner`（蝙蝠）暂未处理，`cave_entrance_ruins` 未实现。2026-12-05 补充：`worldmigrator` 的 `id`／`receivedPortal` 随存档导入、保存和恢复；`MIGRATE` 把 `{worldid, portalid}` 放进重载后的查询（`migrationWorld`／`migrationPortal`，`src/migration.ts`），目标分片恢复实体后按 `IsDestinationForPortal` 找到对应出口，把玩家放在出口物理半径外 0.5 处并调用 `ActivatedByOther`（封闭入口因此被打开）。反向同理：`cave_exit` 的 `MIGRATE` 带 `{worldid: 'Caves', portalid}` 重载 `Master.json`，玩家出现在对应的地表入口旁，封闭入口随之打开。两个方向由 `tests/integration/caveMigration.test.ts` 验证。2026-12-05 补充：迁移时玩家的物品栏、装备、手持物品、缓存建造、生命／饥饿／理智（含生命上限惩罚与理智模式）、鬼魂状态和 wortox 计数随 `savePlayer` 写入标签页的 `sessionStorage`（`src/save/migration.ts`），目标分片加载时代替其 Session 玩家，只保留目标分片的 `shardId` 与存档位置（找不到对应 portal 时的落点）；记录只用一次，迁移参数不匹配时丢弃。离开的分片仍不保存。命令、开采、掉落与保存 / 恢复由 `packages/prefab/tests/cave_entrance.test.ts` 验证。


2026-10-17 补充 `firestaff`：`prefabs/staff.lua` 的 `red()`（tags `firestaff`、`weapon`、`rangedweapon`、`rangedlighter`，`FIRESTAFF_USES` = 20，`weapon:SetRange(8, 10)`，投射物 `fire_projectile`），可 `c_give` / `c_spawn`。右键可燃物触发 `ACTIONS.ATTACK`（`RANGEDLIGHT`，文案“点燃”），`SGwilson` 的 `attack` 状态使用 `projectiledelay`（1 帧）并在 `onupdate` 中发射；命中后 `onattack_red` 点燃 / 加燃料 / 解冻 / 唤醒目标并扣 `SANITY_SUPERTINY`。声音 `attack_firestaff`（sounddef 624 → `sfx.fsb-1261..1264`）、`fireball_explo`（sounddef 625 → `sfx.fsb-1260`）与 `fire_fail_fx` 的 `fireOut` 已核对。`c_save()` 保留物品身份、耐久和皮肤。`controlled_burner` 标签、`onhauntred` 作祟和 `firepen` 未接入。


2026-10-17 Wortox 灵魂跳跃 / 回声：核对 `prefabs/wortox.lua` 的 `GetPointSpecialActions`、`CanBlinkTo`、`TryToPortalHop`、`FinishPortalHop`、`OnSave/OnLoad`，`actions.lua` 的 BLINK 与 `stategraphs/SGwilson.lua` 三个 portal_jump 状态。按项目要求跳过库存灵魂数量判定，其余基础两跳／5 秒规则保留，未启用技能树。`prefabs/wortox_portal_fx.lua` 的 `wortox_portal_jumpin_fx` 和 `wortox_portal_jumpout_fx` 可 `c_spawn`，没有 inventoryitem，不能 `c_give`；bank `wilson`、build `wortox_portal`、对应同名去掉 `_fx` 的动画，FinalOffset 3，animover 后 2 帧移除，persists=false。两个特效均不入档，回声计数与玩家落点通过 `c_save()` 保存并重载。代表性覆盖见 `packages/prefab/tests/wortox.test.ts` 与 `tests/browser/wortox_soulhop.spec.ts`。

2026-10-17 补充 `cave_exit`：`prefabs/cave_exit.lua` 是没有 inventoryitem 的世界实体，只可 `c_spawn`。使用 `anim/cave_exit.zip`（`cave_stairs` bank、`cave_exit` build，两张 atlas，初始 `open` 循环；`no_access` / `over_capacity` 由 `worldmigrator` 事件触发；2026-11-06 起由 `caveExitPrefabs` 注册到全局 `PrefabEntityManager`，三个迁移事件均已接入），`MakeObstaclePhysics(inst, 2)`，小地图 `cave_open2.png`。存档只保留 ID 与位置；导入器接受原版 `worldmigrator` 的 `id/auto/linkedWorld/receivedPortal` 但不保存（2026-12-05 起保存 `id`／`receivedPortal`，见 `cave_entrance` 条目）。`packages/prefab/tests/cave_exit.test.ts` 验证渲染、障碍物理与保存 / 恢复。 2026-10-21 补充：`cave_exit` 带 `worldmigrator`（目的地 `Master`，`open` / `no_access` / `over_capacity` 随迁移事件切换），左键 `MIGRATE` 经场景注入的 `shard.migratePlayer` 重载到同目录的 `Master.json`；sprite 改由 `ResidentSprite` 随 tickingarea 加载。

2026-12-27 补充 `cavelight`、`cavelight_small`、`cavelight_tiny`、`cavelight_atrium`（`prefabs/cavelight.lua`）和 `cavelightmoon`、`cavelightmoon_small`、`cavelightmoon_tiny`（`prefabs/cavelightmoon.lua`）：没有 inventoryitem 的世界实体，只可 `c_spawn`。共用 `anim/cave_exit_lightsource.zip`（`cavelight` bank，`idle_loop` 不循环）。`c_save()` 保存 ID 与位置，灯光读档后按当前洞穴昼夜重建。

2026-10-17 补充 `mushtree_moon`、`mushtree_medium`（及 `_stump`）：`prefabs/mushtree.lua` / `mushtree_moon.lua` 的世界实体，没有 inventoryitem，只可 `c_spawn`。月亮树使用 `anim/mushroom_tree_tall.zip`（bank `mushroom_tree`）与 `mutatedmushroom_tree_build.zip`，红蘑菇树使用 `mushroom_tree_med.zip`（bank `mushroom_tree_med`，开花 build 为 `mushroom_tree_med_bloom.zip`）；`swap_acidglob*` 符号隐藏。`MakeObstaclePhysics(inst, .25)`、本地光 `.8 / .5`、随机明暗（`SetMultColour`）、`workable` 为 `CHOP`（月亮 `MUSHTREE_CHOPS_TALL` = 15，红蘑菇 `MUSHTREE_CHOPS_MEDIUM` = 10），完成后 `makestump`（`DIG` 1 次，掘出 `log`，30 天后腐烂）。红蘑菇树的 `growable` 为 `growonly` + `loopstages`（`Growable.growonly` 与 Lua `DoGrowth` 一致：只运行 `growfn`，14 帧后由预制体 `SetStage`），夏季随机延迟后切换到 bloom build，存档保留 `treestate`。音效：`use_axe_mushroom`（sfx 1253–1255）、`treefall`（等同 FEV `treeFall`）、`cave/mushtree_tall_grow_1..3` 与 `_shrink`（together 291–305），均由 `-i` 导出并与源目录已有 WAV 字节一致。`moon_cap` 尚无地面物品，掉落时跳过（同月亮树的做法）；`periodicspawner` 孢子、`acidinfusible`、`plantregrowth`、`simplemagicgrower` 暂未移植。命令、砍伐 / 掘桩 / 开花与保存 / 恢复由 `packages/prefab/tests/mushtree.test.ts` 验证。

2026-10-17 补充月亮洞穴水池：`prefabs/grotto_pool_big.lua`、`grotto_pool_small.lua`、`grotto_pool_moonglass.lua` 和 `grotto_waterfall_small.lua` 共 8 个世界 prefab，只可 `c_spawn`（无 inventoryitem）：`grotto_pool_big`、`grotto_pool_small`、`grotto_moonglass_1/3/4`、`grotto_waterfall_big`、`grotto_waterfall_small1/2`。池面用 `anim/moonglasspool_tile.zip`（bank/build `moonglasspool_tile`，`idle` / `smallpool_idle`），OnGround、LAYER_BACKGROUND、排序 3；雾气 FX 为 `anim/moonglass_bigwaterfall_steam.zip`（`steam_big` / `steam_small1|2`，LightOverride .5）；瀑布和玻璃为 `anim/moonglass_bigwaterfall.zip`，起始帧随机。每个池带 `Light`、`MakeObstaclePhysics`（TUNING.GROTTO_POOL_BIG_RADIUS 5.5 / SMALL 2）、`watersource` 标签和小地图图标 `grotto_pool_big.png` / `grotto_pool_small.png`，`DoTaskInTime(0)` 按 `prefab_layout` 生成缺失的子物件（读档时先按保存的 ID 与索引接回）；移除池会按相反顺序移除子物件。可开采的玻璃和小瀑布 `MINE` 6 次（`workable.savestate = true`），完成时播放 `rock_break_fx` 的 `rock_break` 声，按 `moonglass_prop`（1、1、.5）在挖掘者脚下掉 `moonglass`（`grotto_waterfall_small.lua` 定义了 `smallfalls`，但两种小瀑布实际都用 `moonglass_prop`），随后 `*_mined` 循环并去掉碰撞半径、加 `NOCLICK`；`iscavefullmoon` 每次变化有 10% 概率恢复（`halloween_moonpuff`，`moon_tea_fx.zip` 的 `fx_moon_tea/puff`，FinalOffset 3，`fireAddFuel` 声）。当前仍用地表的月相与昼夜判断洞穴满月，没有独立的洞穴时钟。`grottowaterfallsoundcontroller.lua` 对应的 `grotto/common/waterfall_LP`（grotto.fev：sounddef 41 + 99，`grotto_sfx` 提取索引 557 和 545–556）由世界声音调度（`SoundPresentationScheduler.registerWaterfallPool`，水池在第 0 帧注册）按最近 3 个池（40 单位内）分配循环音源并淡入淡出。`moonglass` 物品（`c_give("moonglass", n)`，`anim/moonglass.zip` 的 `f1`，堆叠 40）作为战利品加入地面物品目录；随机 `f1`～`f3` 姿态、食用和 `moonglass_charged` 暂未接入。动画侧：`findImage` 现在让超出 build 最后一帧的索引循环（`moonglasspool_tile` 用 34 帧贴图跑 140 帧动画）。`packages/prefab/tests/grotto_pool.test.ts` 覆盖生成、子物件、开采掉落、`c_save()` 保存／恢复和 Caves 存档解析。

2026-10-17 补充 `mushtree_tall`、`blue_mushroom`：`mushtree_tall` 与 `mushtree_medium` 同属 `prefabs/mushtree.lua`，使用 `mushroom_tree_tall.zip`（bank `mushroom_tree`，开花 build 为 `mushroom_tree_tall_bloom.zip`）、小地图 `mushroom_tree.png`、`MUSHTREE_CHOPS_TALL` = 15、掉落 `log`×2 与 `blue_cap`、冬季开花、带 `webbable` 标签；`WatchWorldState("is"..season)` 只通知树自己的季节（进入时开花，离开时恢复）。`blue_mushroom` 来自 `prefabs/mushrooms.lua`：`mushrooms.zip`（bank/build `mushrooms`），`pickable` 无定时再生（`regrowTime` 为空），采后 `rain = 10 + math.random(10)`，每 `SEG_TIME` 周期在下雨时减 1，归零时 `Regen`；`open_time = night`，进入夜晚后 3–9 秒播放 `open_inground` → `open_blue` → `blue` 并允许采摘，离开夜晚后 `close_blue` → `inground`；`workable` 为 `DIG`（已采 1 个、未采 2 个 `blue_cap`）、`MakeSmallBurnable` / `MakeSmallPropagator`。音效 `mushroom_up` / `mushroom_down`（common 224–226 / 221–223）已用 `-i` 导出并与源 WAV 字节一致。项目尚无独立的洞穴时钟，"洞穴夜晚"取世界时钟的夜晚；`AddToRegrowthManager`、`hauntable` 与 `transformer`（Lua 中已注释）未移植。`packages/prefab/tests/mushroomPlant.test.ts`、`mushtree.test.ts` 验证命令、采摘 / 掘取 / 再生 / 开花与保存 / 恢复。


2026-10-18 岩石实例化与开采：核对 `prefabs/rocks.lua`、`cavein_boulder.lua`、`moonrockseed.lua`、`components/workable.lua`、`actions.lua` 的 MINE、`SGwilson.lua` 的 mine_start/mine 和 `simutil.lua:ErodeAway`。八种矿石均接入统一的 `MINE` 工具动作；`rock_moon`（`rock7.zip`，bank `rock5`）与 `rock_moon_shell`（`moonrock_shell.zip`）需 6 次，按剩余工作量切换 full/med/low；`cavein_boulder`（bank `cavein_boulder`，build `swap_cavein_boulder`）需 3 次，保持 idle 外形，raised 时禁用 workable。按源表分别掉落 rocks/flint/moonrocknugget；落石使用自己的 rocks/rocks/.4 rocks/.1 flint 表，formed 且玩家处于 working 状态时按 LaunchAt 向玩家抛出。月岩壳先掉矿物，workfinished 再同步生成一个预载的 `moonrockseed`，加 NOCLICK，播放 break，2 秒后侵蚀 1 秒再移除；壳立即停止入档，任务由 ComponentTimer 和游戏时间调度器持有，移除实体取消任务。`moonrockseed` 仍仅显示 `moonrock_seed.zip` 的 idle 静态美术，保留 irreplaceable/nonpotatable/celestial_station，不添加开采或其他交互。所有存活矿石的 workable 均不保存进度，落石保留外形编号 1–8 与 raised/formed；搬运和组合落石不在此次开采范围。`c_spawn("cavein_boulder")`、`c_spawn("rock_moon")`、`c_spawn("rock_moon_shell")`、`c_spawn("moonrockseed")` 的 ID 和无额外参数的语法不变，未开放重物／宝球的 c_give。共享 archive sprite 的 InstancedMesh 保留各实体明暗、拾取和侵蚀状态。`rockArt.test.ts`、`rockMining.test.ts`、`pickaxe.test.ts`、`rock-sprite.spec.ts`、`rock-mining.spec.ts` 验证资源、开采提交／取消、掉落、壳移除、实例侵蚀和 c_save 导出／重载后的宝球及矿物；资源由 `import-rocks.py --check` 校验原路径与字节。

2026-10-18 补充 `cave_fern`、`cave_fern_withered`：`prefabs/cave_fern.lua` / `cave_fern_withered.lua` 是没有 inventoryitem 的世界实体，只可 `c_spawn`，没有 `c_give`。bank `ferns`，动画来自 `anim/cave_ferns.zip`，build 分别为 `cave_ferns` 和 `cave_ferns_withered_build`（`anim/cave_ferns_withered_build.zip`）；生成时从 `f1`～`f10` 随机选姿态，OnSave/OnLoad 以 `data.anim` 保存。`pickable` 为 `SetUp("foliage" / "cutgrass", 10)`，`quickpick = true`、`remove_when_picked = true`，`picksound` `dontstarve/wilson/pickup_plants`（`dontstarve.fev` sounddef 83 → wilson file_index 66，vgmstream `-s 67`）；没有 `workable`，铲子不能挖。`MakeSmallBurnable` + `MakeSmallPropagator`，烧毁留灰烬。存档保留 ID、位置和姿态（`components.variant.anim`），采摘后不再保存；导入器 `ENTITIES`（`scripts/saveconvert/dst-region-entities.py`）已接受两者。

2026-10-18 补充 `houndbone`：`prefabs/houndbone.lua` 的世界实体没有 inventoryitem，只可 `c_spawn`，没有 `c_give`。bank `houndbase`、build `hound_base`（`anim/hound_base.zip`），带 `bone` 标签；`math.random(#names)` 选 `piece1`～`piece3`，OnSave 写 `bonetype`（旧存档的 `anim` 字段不再写出）。`workable` 为 `HAMMER`、1 次，`onhammered` 调 `DropLoot`：共享表 `houndbone` 必掉 `boneshard`，`bonetype == 3` 时另加 `AddChanceLoot("houndstooth", .5)`，再播放 `collapse_small`（`rock` 材质）并移除。`lootdropper` 补充 `AddChanceLoot` / `ClearChanceLoot`。无物理体、无燃烧。存档保留 ID、位置与 `bonetype`；导入器 `ENTITIES`（`scripts/saveconvert/dst-region-entities.py`）已接受。

2026-10-18 补充 `flower_cave`、`flower_cave_double`、`flower_cave_triple`、`lightflier_flower` 的区域导入：这些 prefab 已有 `c_spawn` / 存档支持，命令与支持 ID 不变；导入器新增的转换函数按 `OnSave` 的 `light_state`、`plantname`、`pickable.picked/time`、`timer` 与 `childspawner` 转为 `bulbPlant` / `lightflierFlower` 组件。

2026-10-18 补充 `red_mushroom`、`green_mushroom`：与 `blue_mushroom` 同属 `prefabs/mushrooms.lua` 的 `mushcommonfn(data)`，仅 `animname` / `pickloot` / `open_time` 不同——红：`red` / `red_cap` / `day`，绿：`green` / `green_cap` / `dusk`。共用 `mushrooms.zip`（bank/build `mushrooms`）、`mushroom_up` / `mushroom_down` 音效、采后下雨再生、`DIG` 与燃烧，沿用 `MushroomPlant` 行为类并改由数据表选择；管理器 `spawn` 接收 prefab ID，`exportRecords` 保存各自的 `prefabId`。未移植 `hauntable`（`OnHauntMush` 换色）、`transformer`（Lua 中已注释）与 `AddToRegrowthManager`。`packages/prefab/tests/mushroomPlant.test.ts` 验证红蘑菇白天可采、绿蘑菇黄昏后可采、各自产出对应帽并在保存记录中保留 prefab ID。

2026-10-26 补充 `cactus`、`oasis_cactus`：`prefabs/cactus.lua` 的 `MakeCactus(name)` 是没有 inventoryitem 的世界实体，只可 `c_spawn`，没有 `c_give`；bank/build 与 prefab 同名（`anim/cactus.zip`、`anim/oasis_cactus.zip`），小地图 `cactus.png` / `oasis_cactus.png`，`MakeObstaclePhysics(inst, .3)`。`pickable:SetUp("cactus_meat", CACTUS_REGROW_TIME)`（4 游戏日），不是 quickpick，没有 `workable`；`onpickedfn` 对没有装备 `bramble_resistant`、也不是 `shadowminion` 的采摘者执行 `combat:GetAttacked(inst, CACTUS_DAMAGE)`（6）并推送 `thorns`，夏季长出的花（`has_flower`，不存档，读档时按季节决定）另外 `GiveItem` 一个 `cactus_flower`。`MakeLargeBurnable` + `MakeMediumPropagator`；没有 `MakeNoGrowInWinter`。存档只有 `pickable` 状态；导入器 `ENTITIES`（`scripts/saveconvert/dst-region-entities.py`）已接受两者。

2026-11-01：`ruinsrelic.lua` 六种复制品和 `smashables.lua` 九种天然遗迹 / 碎石支持 `c_spawn`；仅复制品 vase/chipbowl/bowl/plate 带 inventoryitem，另支持 `c_give`（不可堆叠）。天然版本和复制品 table/chair 无 `c_give`。`ruinsrelic.test.ts` 从命令执行器验证 `c_spawn`、`c_give`、`c_save()`、导出反序列化和重载，覆盖 ID、位置、生命值、rubble、椅子皮肤、装饰湿度载荷与物品数量。Lua 动画、tags、字段和依赖签名逐项核对见 [遗迹家具移植](dst-ruinsrelic.md)。

2026-11-01：核对 `prefabs/stalagmite.lua` / `stalagmite_tall.lua` 的八个世界 prefab：`stalagmite`、`stalagmite_full/med/low`、`stalagmite_tall`、`stalagmite_tall_full/med/low`，均没有 inventoryitem，只提供 `c_spawn("完整ID")`。无 prefab OnSave/OnLoad，workable 不保存进度；高型左右款式和明暗按源码重新随机。`stalagmite.test.ts` 直接驱动命令执行器验证 c_spawn、拒绝 c_give、c_save ZIP 导出和重载，覆盖身份、位置、空组件字段、恢复动画与工作量重置。详见 [石笋移植说明](dst-stalagmite.md)。

2026-11-30 补充 `telestaff` 对自己施法：`player_common.lua` 在状态图之前 `AddComponent("locomotor")`，`locomotor.lua` 的构造函数加 `locomotor` 标签，`componentactions.lua` EQUIPPED `spellcaster` 的 `castonlocomotorspvp` 分支据此允许 `target == doer`。项目的玩家此前没有该组件，装备传送法杖右键自己没有 `CASTSPELL`；现在 `player_common.ts` 按源添加并配置 `locomotor` 组件（行走仍由场景的 locomotor 驱动，组件不更新，`StopMoving`／`Stop` 停下场景的 locomotor），装备后右键自己即传送。

2026-11-20 补充 `telestaff`：`prefabs/staff.lua` 的 `purple()`（`spellcaster` 的 `canusefrominventory`、`canuseontargets`、`canonlyuseonlocomotorspvp`，`TELESTAFF_USES` = 5），可 `c_give` / `c_spawn`，`c_save()` 保留耐久。`teleport_func` → `teleport_start` / `teleport_continue` / `teleport_end` 与 `SGwilson.lua` 的 `forcetele` 按源时序；随机目的地取 `TheWorld.topology.nodes` 中可通行、非 `SeparatedRoom` 的节点中心。

2026-11-20 补充 `orangestaff`：`prefabs/staff.lua` 的 `orange()`（`weapon` 伤害 `CANE_DAMAGE`、攻击不耗耐久，`walkspeedmult` = `CANE_SPEED_MULT`，`ORANGESTAFF_USES` = 20），可 `c_give` / `c_spawn`，`c_save()` 保留耐久。`components/blinkstaff.lua`、`componentactions.lua` POINT `blinkstaff`、`ACTIONS.BLINK` 的物品分支与 `SGwilson.lua` 的 `quicktele` 按源时序；特效为 `fx.lua` 的 `sand_puff_large_front` / `sand_puff_large_back`。

2026-11-20 补充 `lightninggoat`：`prefabs/lightninggoat.lua` 的世界生物，只可 `c_spawn`，`c_save()` 保存健康值、`knownlocations` 与充电（`charged` / `chargeleft`）。被引来的落雷或 `electrocute` 使其充电三天。2026-12-31 补齐战斗、带电反击、召集、冰冻、作祟惊慌和死亡状态；存档字段不变。

2026-11-20 补充 `icestaff`：`prefabs/staff.lua` 的 `blue_common("blue", 1)`（tags `icestaff`、`weapon`、`rangedweapon`、`extinguisher`、`shadowlevel`，`weapon` 伤害 0、`SetRange(8, 10)`、`SetOnAttack(onattack_blue)`、`SetProjectile("ice_projectile")`，`ICESTAFF_USES` = 20），可 `c_give` / `c_spawn`，`c_save()` 保留耐久与皮肤。`componentactions.lua` EQUIPPED `weapon` 的扑灭（`CanExtinguishTarget`，左右键）与左键攻击战斗目标分支随之移植，`ACTIONS.ATTACK.strfn` 的 `RANGEDSMOTHER`（"扑灭"）同步。冰冻按 `components/freezable.lua` 完整移植（寒冷值衰减、`FREEZE_COLOUR` 加色、`damagetobreak`、额外抗性与其存档、碎冰 `shatter`），`beehive` 的 `OnFreeze`／`OnThaw`／`OnUnFreeze` 与 `SGlightflier` 的 `AddFrozenStates` 显示 `frozen`／`frozen_loop_pst` 和 `swap_frozen`。`icestaff2`、`icestaff3` 未移植。

2026-11-20 补充 `dragonflyfurnace`：`prefabs/dragonfurnace.lua` 的 `fn`（tags `structure`、`wildfireprotected`、`cooker`、`HASHEATER`，`heater.heat` = 115，`Light` 半径 1、衰减 .9、强度 .5，`workable` 锤 6 次，`container:WidgetSetup("dragonflyfurnace")`，`incinerator`，`onbuilt` 的 30／40 帧时间线，`OnEntitySleep`／`OnEntityWake` 的 `fire_LP`），可 `c_spawn`，`c_save()` 保留位置、皮肤（3 款）与容器内容。`components/incinerator.lua`、`container:DestroyContentsConditionally`、`ACTIONS.INCINERATE`（"摧毁"，`doshortaction`）与 `componentactions.lua` SCENE `incinerator`（右键、容器由玩家打开且非空）随之移植；容器面板的按钮按 `containers.lua` 的 `buttoninfo` 显示“摧毁”，非空时可用。`cooker` 组件（火上烹饪）、`saladfurnace` 与 `salad` 存档标记未移植。

2026-12-04 补充墙（`prefabs/walls.lua`，9 种 `wall_*` 与 `wall_*_item`）：命令不变，建成墙只可 `c_spawn`，`c_give("wall_stone")` 会被拒绝；`c_spawn("wall_*_item")` 仍是生成建成墙的别名。建成墙补上 `repairable`（`testvalidrepairfn`、`onrepaired`）、木墙与草墙的 `burnable`／`propagator`、`hauntable`、`SetDeploySmartRadius(.5)`；物品补上 `repairer`、木／草墙物品的 `fuel` 与燃烧、落地作祟。`c_save()` 的字段不变。`gridnudge`、`nocharring`、`fire_damage_scale` 未移植。

2026-12-04 补充梦魇循环：控制台接受 `TheWorld:PushEvent("ms_setnightmarephase", "wild")` 与 `TheWorld:PushEvent("ms_nextnightmarephase")`，见 `packages/prefab/README.md`。`atrium_statue` 与 `ruins_statue_*` 监听 `nightmarephase`；没有新增 prefab ID，`c_save()` 的字段不变。

2026-12-04 补充 `nightmarelight`、`fissure`、`fissure_lower`：可生成，不能入栏；参数与存档字段见 `packages/prefab/README.md`。

2026-12-26 补充 `fissure_grottowar`：`prefabs/nightmarefissure.lua` 的 `Make("grottowar", ...)`，没有 `inventoryitem`，原版可 `c_spawn("fissure_grottowar")`，不能放入物品栏。同时按 Lua 重写 `fissure`、`fissure_lower`；参数与存档字段见 `packages/prefab/README.md`。

2026-12-13 补充 `crawlingnightmare`、`nightmarebeak`：`prefabs/nightmarecreature.lua` 的 `MakeShadowCreature` 注册，`fn` 没有 `inventoryitem`，会入档；原版可以 `c_spawn`，不能放入物品栏。项目支持两者的 `c_spawn`（在鼠标位置生成），`c_give` 会被拒绝；`c_save()` 保留 ID、位置、`health` 与 `knownlocations.home`，梦魇灯的 `childspawner.childrenoutside` 保存它放出的影怪 ID，读档后重新认领。

2026-12-05 补充 `telebase`（传送焦点）：`c_spawn("telebase")` 无额外参数，`c_give("telebase")` 被拒绝。bank／build `staff_purple_base_ground`（`anim/staff_purple_base_ground.zip`），构造时 `PlayAnimation("idle")` 播放一次，`OnGround` 平放于 `LAYER_BACKGROUND`（sort order 3），小地图 `telebase.png`；三个源皮肤 `telebase_crystal`、`telebase_hallowpylon`、`telebase_mystical` 只换 build。标签依次为 `telebase`、`inspectable`、`HAMMER_workable`；组件 `inspectable`、`workable`（`HAMMER`，4 次）、`hauntable`（`MakeHauntableWork` 的冷却 3 秒）、`lootdropper`、`objectspawner`、`savedrotation`。`c_save()` 保存 ID、位置、皮肤和非零的 `savedrotation.rotation`（度）。未移植：`workable` 的 `onhit`／`ondestroyed`、`objectspawner.onnewobjectfn`（`NewObject`）、`inspectable.getstatus`、`MakeHauntableWork` 的作祟回调、`onbuilt`／`ondeconstructstructure`／`onremove` 监听、`onteleto`／`canteleto`、`FindNearestActiveTelebase`、`gemsocket`、`vaultorbteleportdestination` 与 `telebase_placer`；锤击只减少工作量，不会拆除。导入器只接受 `savedrotation` 与 `objectspawner`（后者的 `gemsocket` GUID 校验后丢弃）；`Cluster_1` 地表导入 1 个（源 1）。验证见 `packages/prefab/tests/telebase.test.ts`。

2026-12-06 补充木船 `boat`（`prefabs/boat.lua` 的 `wood_fn`）：`c_spawn("boat")` 无额外参数，`c_give("boat")` 被拒绝（世界实体，船套件 `boat_item` 未移植）。在陆地上生成的船会按 `walkableplatform.lua` 立即破裂。船沿 `boatlip` 与木板 `walkingplank` 是 `persists = false` 的子实体，随船生成、休眠和移除，不单独暴露 `c_spawn`。`c_save()` 保存 `health`（`{ health, maxhealth }`，最大 200）、`boatring.rotationdirection`、`walkableplatform.uid`（新船由世界的 `walkableplatformmanager` 分配）、`boatphysics` 的舵向与速度、非零时的 `savedrotation`，以及 `skinname`（`boat_nautical`、`boat_pirate_skin`、`boat_tesla`、`boat_wagstaff`）。`hull` 只在木板有皮肤时存档（`plank_skinname`，见下文船套件段落），`hullhealth` 只在有漏洞时存档，未移植，导入时报错。`Cluster_65` 地表最新快照有 9 艘，全部导入；洞穴没有。验证见 `packages/prefab/tests/boat.test.ts`。

2026-12-06 补充船套件 `boat_item`（`prefabs/boat.lua` 的 `item_fn`）：`c_spawn("boat_item")`、`c_give("boat_item")` 无额外参数，不可堆叠。放置检查按 `CLIENT_CanDeployBoat` → `Map:CanDeployBoatAtPointInWater`（半径 4、间距 0.2、离岸 0.2）：点不在无效地皮上，4＋4＋0.2 内没有其他船的平台，`IsDeployPointClear2` 忽略物品，`IsSurroundedByWater` 四周 5.2 都是海；手持浮具时的跳跃距离检查与鼠标悬停实体检查未移植。`ondeploy` 生成 `boat`、进入 `place` 并调用 `hull:OnDeployed`，套件移除；放下的船按 `boat` 的字段存档。带皮肤的套件（`boat_nautical_item` 等）放出 `linked_skinname`（套件皮肤的 build 名，如 `boat_nautical`）皮肤的船，并按 `"walkingplank" .. string.sub(skinname, 5)` 把木板换成 `walkingplank_nautical` 等皮肤（`walkingplank_init_fn`：`SetSkin(build, "boat_plank_build")`，美术就是船皮肤的 `dynamic/boat_*.zip`）；`c_save()` 在船的 `hull` 下保存 `plank_skinname`，读档时由 `hull:LoadPostPass` 恢复。`c_give` 不能指定皮肤，带皮肤的套件来自换肤或制作。验证见 `packages/prefab/tests/boat.test.ts`。

2026-12-05 补充海星陷阱（`prefabs/trap_starfish.lua`）：`c_spawn("trap_starfish")` 无额外参数，`c_give("trap_starfish")` 被拒绝；`dug_trap_starfish` 由仅展示的静态地面物品改为可入栏物品，`c_give("dug_trap_starfish", 12)` 得到 10＋2 两堆潮湿的物品，可在可通行地面以 `DEFAULT` 间距放下。`c_save()` 保存陷阱的 `mine`（`{ sprung: true }` 或 `{ inactive: true }`，待命不写）和 `reset_task_time_remaining`（0～62 秒），物品保存叠数和 `inventoryitemmoisture.wet`。`Cluster_1` 地表导入 7 个陷阱（源 7，其中 2 个已咬合）和 3 堆 `dug_trap_starfish`（源 3），洞穴没有。验证见 `packages/prefab/tests/trapStarfish.test.ts`。

2026-12-05 补充 `bullkelp_plant`。`c_spawn("bullkelp_plant")` 在鼠标位置生成，`c_give("bullkelp_plant")` 被拒绝。源 `prefabs/bullkelp_plant.lua` 的父株带 `kelp` 标签，`idle` 循环并覆盖 `water_ripple` 符号。水下叶片带 `DECOR`，挂在父株下面并同步播放；叶片由父株创建。采摘后 `picking` 接循环 `picked`，再生时 `grow` 接循环 `idle`。陆地生成会触发源的延迟搁浅检查；船上检测和 `bullkelp_root` 尚未接入。默认存档从 Master 导入 276 株、Caves 导入 0 株。调试命令测试通过实际执行器生成、采摘、导出 ZIP 并重载，核对 ID、位置、`pickable` 字段和父子 `picked` 循环。[Vitest 用例](../tests/integration/bullkelpPlant.test.ts)

2026-12-13 补充 `cave_banana_tree`、`cave_banana_stump`、`cave_banana_burnt`：`prefabs/cave_banana_tree.lua` 的三个世界实体，没有 inventoryitem，只可 `c_spawn`，没有 `c_give`。从 prefab 文件 scaffold 移植，保留 Lua 函数名（`tree_fn`、`tree_chopped`、`tree_burnt`、`stump_dug`、`burnt_chopped` 等）。`pickable:SetUp("cave_banana", CAVE_BANANA_GROW_TIME)`（4 游戏日），`picksound` `dontstarve/wilson/pickup_reeds`；`MakeNoGrowInWinter`。树 `MakeMediumBurnable` + `MakeSmallPropagator`，`tree_startburn` 关闭采摘交互、不改 `persists`；树桩 `MakeSmallBurnable`，烧毁留灰烬。`tree_onsave` 在燃烧中写 `burnt` 和 `no_banana`，`stump_onsave` 写 `burnt`，`burnt_onsave` 写 `no_banana`，存在实体记录的顶层。烧焦的树的 `MakeHauntableWorkAndIgnite` 在源码中的工作和点燃分支已注释（HAUNTFIX），只保留冷却。导入器 `ENTITIES`（`scripts/saveconvert/dst-region-entities.py`）已接受三者；`Cluster_65` 最新洞穴快照的 43 棵香蕉树已导入 `Cluster_1`。`AddToRegrowthManager` 未移植。

2026-12-24 补充 `resurrectionstatue`（肉块雕像）。`prefabs/resurrectionstatue.lua:181` 以 `Prefab("resurrectionstatue", fn, assets, prefabs)` 注册，`fn` 没有 `inventoryitem`，原版可 `c_spawn("resurrectionstatue")`，不能放入物品栏；`c_give("resurrectionstatue")` 拒绝。`c_spawn` 不触发 `onbuilt`，所以生成的雕像没有附体玩家。存档字段：`building.burnt`、`lunarhailbuildup` 和 `attunable.links`（`userid` 列表）。`Cluster_65` 各快照的 Master 与 Caves 均为 0。验证见 `packages/prefab/tests/resurrectionstatue.test.ts` 和 `tests/integration/playerHealth.test.ts`。

2026-12-25 补充 `farm_plant_randomseed` 和 14 种 `farm_plant_<蔬果>`。`prefabs/farm_plants.lua` 对 `PLANT_DEFS` 的每一项调用 `MakePlant`，`fn` 没有 `inventoryitem`，原版可 `c_spawn`，不能放入物品栏；`c_give` 拒绝。`c_spawn` 不推 `on_planted`，所以生成的作物不会按农田土壤对齐。存档字段：`growable`、`farmplantstress`、`farmsoildrinker`、`farmplanttendable`、`knownlocations.herd` 和 `farmPlant`（源 `OnSave` 的 `is_oversized`、`no_oversized`、`long_life`、`scale`、`identified_plant_type`、`magicgrowthtime`、`magic_tending`）。作物群 `domesticplantherd` 只存 `herd`。`<蔬果>_oversized` 只移植了土豆。`Cluster_65` 最新 Master 有 15 株 `farm_plant_dragonfruit` 和 8 个 `domesticplantherd`，全部导入；Caves 为 0。验证见 `packages/prefab/tests/farm_plants.test.ts` 和 `tests/integration/farm_plants.test.ts`。

2026-12-25 补充 `book_horticulture`（园艺学简编版）。`prefabs/books.lua` 的 `MakeBook` 注册，5 次耐久，读一次扣 33 理智。`c_spawn("book_horticulture")` 与 `c_give("book_horticulture")` 都可用，`c_save()` 保留耐久。读书生成的 `book_horticulture_spell` 存 `targets`（尚未催熟的植物的实体 ID）和 `count`，读档后接着催熟。`book_horticulture_upgraded` 未移植。验证见 `tests/integration/book_horticulture.test.ts`。

2026-12-27 补充 `wood_table_round`、`wood_table_square`、`stone_table_round`、`stone_table_square`。`prefabs/furniture_tables.lua` 的 `AddTable` 注册，没有 `inventoryitem`，原版可 `c_spawn`，不能放入物品栏；`c_give` 拒绝。`c_spawn` 不触发 `onbuilt`。`GIVE` 的摆放分支（`componentactions.lua:1322`、`actions.lua:2320`）同时接入。`ruinsrelic_vase`、`_chipbowl`、`_bowl`、`_plate` 改为普通物品 prefab，`c_spawn`、`c_give` 语法不变，存档改用物品记录。`Cluster_65` 的 Master 和 Caves 均为 0 张。验证见 `packages/prefab/tests/furnitureTables.test.ts`。

2026-12-27 补充旺达的怀表：`pocketwatch_heal`、`pocketwatch_revive`、`pocketwatch_warp`、`pocketwatch_recall`（`prefabs/pocketwatch.lua`）、`pocketwatch_portal`（`pocketwatch_portal.lua`）、`pocketwatch_weapon`、`pocketwatch_dismantler`、`pocketwatch_parts`。都有 `inventoryitem`，`c_spawn` 与 `c_give` 都可用；存档字段为 `rechargeable`、`recallmark`（`recall_worldid`、坐标）和警钟的 `fueled`。`pocketwatch_portal_entrance` 没有 `inventoryitem`，只可 `c_spawn`，存 `timer`；`pocketwatch_portal_exit`、标记和特效 `persists = false`。未移植 `pocketwatch_revive_reviver`。验证见 `tests/integration/pocketwatch.test.ts`。

2026-12-27 补充伍迪的物品：`lucy`（`prefabs/lucy.lua`）、`wereitem_beaver`、`wereitem_moose`、`wereitem_goose`（`prefabs/wereitems.lua`）。都有 `inventoryitem`，`c_spawn` 与 `c_give` 都可用；露西的存档字段为 `possessedaxe`（`prefab`、`uses`、`userid`、`waittimeremaining`）。未移植 `sentientaxe`，露西不说话。验证见 `tests/integration/woodieItems.test.ts`。三种图腾的 `GetHealthFn`／`GetSanityFn` 已移植，`wereitem_goose` 的数值取自生成的 schema，见 `tests/integration/wereitemGoose.test.ts`。

2026-12-29 按 schema 重写 `tent`（帐篷）。`prefabs/tent.lua` 以 `Prefab("tent", tent, tent_assets)` 注册，`common_fn` 没有 `inventoryitem`，原版可 `c_spawn("tent")`，不能放入物品栏；`c_give("tent")` 拒绝。命令语法不变。存档字段新增 `building.burnt` 与 `lunarhailbuildup`，`finiteuses.uses` 不变；`skinname` 限八个 `tent_*` 皮肤。`Cluster_65` 最新快照 Master 2 条、Caves 0 条，全部导入。验证见 `packages/prefab/tests/tent.test.ts`。

2026-12-29 新增 `siestahut`（遮阳篷）。`prefabs/tent.lua` 以 `Prefab("siestahut", siestahut, siestahut_assets)` 注册，没有 `inventoryitem`，原版可 `c_spawn("siestahut")`，不能放入物品栏；`c_give("siestahut")` 拒绝。存档字段与 `tent` 相同：`building.burnt`、`finiteuses.uses`、`lunarhailbuildup`；`skinname` 限三个 `siestahut_*` 皮肤。`Cluster_65` 最新快照 Master 1 条、Caves 0 条，全部导入。`siestahut_cawnival` 的特效 `carnival_sparkle_bush` 随皮肤生成，不单独注册，不能 `c_spawn`。验证见 `packages/prefab/tests/tent.test.ts`。

2026-12-29 按 schema 重写 `saltbox`（盐盒）。`prefabs/saltbox.lua` 以 `Prefab("saltbox", fn, assets, prefabs)` 注册，`fn` 没有 `inventoryitem`，原版可 `c_spawn("saltbox")`，不能放入物品栏；`c_give("saltbox")` 拒绝。命令语法不变。存档字段新增 `lunarhailbuildup`，`container.items` 不变；`skinname` 限四个 `saltbox_*` 皮肤。槽位按 `containers.lua` 的 `params.saltbox.itemtestfn` 只收可烹饪的易腐生食和腐烂食物，本项目旧存档的盐盒里若有其他物品会读档报错。`Cluster_65` 最新快照 Master 1 条、Caves 0 条，全部导入。验证见 `packages/prefab/tests/saltbox.test.ts`。

2026-12-30 按 schema 重写 `icebox`（冰箱）。`prefabs/icebox.lua` 以 `Prefab("icebox", fn, assets, prefabs)` 注册，`fn` 没有 `inventoryitem`，原版可 `c_spawn("icebox")`，不能放入物品栏；`c_give("icebox")` 拒绝。命令语法不变。存档字段新增 `lunarhailbuildup`，`container.items` 不变；`skinname` 限六个 `icebox_*` 皮肤（新增 `icebox_advent`）。槽位按 `containers.lua` 的 `params.icebox.itemtestfn` 读物品实例的标签，本项目旧存档的冰箱里若有不符合的物品会读档报错；原版接受的物品都带有对应标签，见下一条。皮肤特效 `icebox_*_fx`、`icebox_coffin_bat_fx` 随开箱生成，不存档，不是 `c_spawn` 命令支持的 ID。`Cluster_65` 最新快照 Master 1 条、Caves 2 条，全部导入。验证见 `packages/prefab/tests/icebox.test.ts` 和 `iceboxReplay.test.ts`。

2026-12-30 按 scaffold 重写冰箱接受的物品，命令语法不变。`meats.lua`、`mushrooms.lua`（菌盖）、`seeds.lua`、`petals.lua`、`petals_evil.lua`、`honey.lua`、`egg.lua`、`spoiledfood.lua`、`trunk.lua`、`wormlight.lua` 等文件的物品由 `packages/prefab/src` 下的同名模块在 `fn` 中添加 `edible`、`perishable`、标签和作祟反应；`hambat`、`dumbbell_heat`、烟孔工具、`trap_fumarole` 和 `icehat`、`watermelonhat`、`pumpkinhat`、`bat_bosscorpsehat` 只补标签（`hambat` 另有 `perishable`）。这些物品都可 `c_give("<ID>", 数量)`，存档新增 `perishable.time`，旧存档没有该字段时按全新鲜载入。`c_spawn` 新增支持 `petals_evil`、`seeds_cooked`。`froglegs`、`moon_cap`、`trunk_summer`、`trunk_winter`、`bird_egg` 的熟食见下一条。验证见 `packages/prefab/tests/iceboxItems.test.ts`。

2026-12-30 补齐四种熟食：`bird_egg_cooked`（`egg.lua`）、`froglegs_cooked`（`froglegs.lua`）、`trunk_cooked`（`trunk.lua`）和 `moon_cap_cooked`（`moon_mushroom.lua`）。鸟蛋、蛙腿、夏／冬象鼻和月亮蘑菇现在带 `cookable` 组件，可在火上烤成对应熟食，按 `cookable.lua` 找回一半损失的新鲜度。四种熟食以及 `froglegs`、`trunk_summer`、`trunk_winter`、`moon_cap` 都有地面美术，支持 `c_spawn("<ID>")` 和 `c_give("<ID>", 数量)`，存档字段与其他食物相同（`stackable`、`perishable.time`）。`moon_cap_cooked` 食用后清除昏沉（`grogginess`）。验证见 `packages/prefab/tests/cookedFoods.test.ts`。

2026-12-30 移植 `components/grogginess.lua`：玩家带 `grogginess` 组件（抗性 3），变成幽灵时移除，复活时重新添加；不写入存档。没有新增调试命令或 prefab ID，可用现有物品验证：`c_give("moon_cap", 2)` 连吃两个会昏倒，`moon_cap_cooked` 和 `shroomcake` 清除昏沉，`shroombait` 直接昏倒，`mandrake` 先打哈欠再昏倒。未移植：骑乘分支、薇克巴顿和韦斯的专属参数、威尔逊的哈欠声（项目的 `wilson` 音频包比原版旧，流编号不同）。验证见 `packages/componets/tests/grogginess.test.ts` 和 `tests/integration/grogginess.test.ts`。

2026-12-30 移植 `prefabs/foodbuffs.lua` 的七种食物增益：`buff_attack`、`buff_playerabsorption`、`buff_workeffectiveness`（各 240 秒）、`buff_moistureimmunity`、`buff_electricattack`（各 300 秒）、`buff_sleepresistance`（480 秒）和 `buff_sleepimmunity`（30 秒）。它们是不联网、不显示的增益实体，由 `AddDebuff` 挂到食用者身上，没有 `c_spawn`／`c_give` 形态；剩余时间写在玩家存档的 `debuffable.debuffs.<名字>.components.timer`。可用现有物品验证：`c_give("shroomcake")` 食用后 30 秒内免疫昏沉，480 秒内抗性从 3 升到 13，中途 `c_save()` 再读档会接着计时。其余五种增益来自沃利的 `voltgoatjelly`、`frogfishbowl` 和 `spicedfoods.lua` 的调味食物，见下一条。同时移植 `electricchargedfx`、`electrichitsparks`、`electrichitsparks_electricimmune` 特效和 `wisecracker` 组件的增益台词。验证见 `tests/integration/foodbuffs.test.ts`。

2026-12-30 补充沃利的 `voltgoatjelly`（伏特羊肉冻，食用后 `buff_electricattack`）和 `frogfishbowl`（蓝带鱼排，食用后 `buff_moistureimmunity`），以及 `spicedfoods.lua` 的调味食物：每种已支持的锅煮料理（含这两种）都有 `<料理>_spice_garlic`（`buff_playerabsorption`）、`<料理>_spice_sugar`（`buff_workeffectiveness`）、`<料理>_spice_chili`（`buff_attack`，并使非冷食带来 15 秒升温）和 `<料理>_spice_salt`（生命恢复 +25%，腐烂后失效）四种。它们都由 `prefabs/preparedfoods.lua` 注册，支持 `c_spawn("<ID>")` 和 `c_give("<ID>", 数量)`，例如 `c_give("meatballs_spice_chili", 3)`，堆叠上限 40，存档字段与其他食物相同。冷热料理现在会改变食用者的体温，剩余时间写在玩家存档的 `stats.belly`（`delta`、`time`）。便携烹饪锅、便携香料站和香料物品未移植，所以目前只能用调试命令取得；沃利的其余九种料理、食物在冰箱里降温（`edible.chill`）和 WX-78 的充电也未移植。验证见 `packages/prefab/tests/spicedFoods.test.ts`。

2026-12-30 按 schema 重写 `cookpot`（烹饪锅）。`prefabs/cookpot.lua` 以 `MakeCookPot("cookpot", …)` 注册，`fn` 没有 `inventoryitem`，原版可 `c_spawn("cookpot")`，不能放入物品栏；`c_give("cookpot")` 拒绝。命令语法不变。存档的 `stewer` 新增 `product_spoilage`、`spoiltime`，完成后的 `remainingtime` 是锅内腐坏的剩余时间，另新增 `lunarhailbuildup`；旧存档正在烹饪的易腐产物按全新鲜载入。`skinname` 限八个 `cookpot_*` 皮肤。`Cluster_65` 最新快照 Master 4 条、Caves 1 条，全部导入。同文件的 `archive_cookpot` 未移植。验证见 `packages/prefab/tests/cookPot.test.ts` 和 `cookPotReplay.test.ts`。

2026-12-30 按 schema 重写 `pondfish`（淡水鱼）。`prefabs/pondfish.lua` 用 `Prefab("pondfish", pondfishfn, …)` 注册，带 `inventoryitem`，没有 `stackable`，`c_spawn`／`c_give` 的语法不变。新增跳动、`weighable`、`murderable`、`bait`、动态阴影和 `fish`／`smallcreature` 等标签，因此不再能放进冰箱。存档新增 `weighable`；旧存档没有这个字段，读档时重新随机重量。同文件的 `pondeel` 未移植。命令、存档往返和原版录制对照见 `tests/integration/pondfish.test.ts`。
