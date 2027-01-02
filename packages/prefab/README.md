# @dontstarve-web/prefab

DST 场景预制体。该包基于 `@dontstarve-web/animation` 组合具体资源，当前提供：

`skinId` 保存在 `SpriteJson.skinId` 中；`PrefabInstance.skinId` 的 getter / setter 读写同一份声明，修改时发布 sprite signal。prefab 用 `sprite.setSkinSource()` 声明源皮肤 ID 到 archive 的映射、共享资源所有者及符号／附加动画 bank 配置。`PrefabDisplay` 在收到声明后查询共享缓存，缺失的 build／animation 由 display 异步加载；完成后按当前 json 应用，过期请求只留下缓存。直接设置 `instance.skinId` 即可换皮，设为 `undefined` 恢复基础外观，保留实体、sprite 控制器、动画进度及完成回调。休眠不为换皮加载资源，唤醒后应用最新声明。

- `c_spawn("multiplayer_portal_moonrock")` 在脚下创建天体传送门。用 `c_give("moonrockidol", 1)` 取得月岩雕像，或用 `c_spawn("moonrockidol")` 在脚下生成一尊。地表手持雕像点击传送门供奉，引导 3 秒后消耗雕像并掉落随身物品。中断引导或在洞穴供奉会保留雕像。选威尔逊、沃拓克斯、旺达、伍迪或随机角色，确认默认外观后在原世界的传送门处重生，保留生存年龄和预制作建筑。选角通过本标签页的一次性快照载入，继续游戏后用 `c_save()` 导出包含新角色的存档。
- 换成沃拓克斯时发放 6 个灵魂。可用 `c_give("wortox_soul", 2)` 取得 2 个灵魂，或用 `c_spawn("wortox_soul")` 在脚下释放 1 个。地面灵魂延迟 1 秒治疗附近的玩家，只有随身灵魂会存档。
- 换成旺达时发放 1 块 `pocketwatch_heal` 和 3 个 `pocketwatch_parts`。她的物品 `pocketwatch_heal`、`pocketwatch_revive`、`pocketwatch_warp`、`pocketwatch_recall`、`pocketwatch_portal`、`pocketwatch_weapon`、`pocketwatch_dismantler`、`pocketwatch_parts` 都支持 `c_give("<ID>")` 和 `c_spawn("<ID>")`，例如 `c_give("pocketwatch_parts", 3)`。怀表只有旺达能使用。`c_save()` 保存怀表的冷却、标记点（含所在分片）和警钟的燃料，以及旺达的倒走历史。
- 换成伍迪时发放露西斧 `lucy`。`lucy` 和三种图腾 `wereitem_beaver`、`wereitem_moose`、`wereitem_goose` 都支持 `c_give("<ID>")` 和 `c_spawn("<ID>")`，例如 `c_give("wereitem_goose", 3)`。图腾回复 25 点饥饿，扣 20 点生命和 15 点理智（带 `cursemaster` 标签的角色不扣，该技能尚未移植）；伍迪吃图腾变成对应形态，连吃两份怪物食物（带 `monstermeat` 标签，例如 `c_give("monstermeat", 2)`）或遇到满月则随机变身。露西只留在伍迪身上，他已有一把时另一把会掉到地上；离开主人半天后变回原来的斧头。`c_save()` 保存伍迪的形态、变身值和怪物食物记忆，以及露西变回哪种斧头、剩余耐久和等待时间。
- `c_spawn("pocketwatch_portal_entrance")` 生成一个没有出口的裂隙，10 秒后关闭，不支持 `c_give`；有出口的裂隙由旺达施放已标记的 `pocketwatch_portal` 打开。`c_save()` 保存入口和剩余时间，出口不存档，所以读档后的入口不能再跳入。
- `player_common.ts` 的 `MakePlayerCharacter` 先由 `fn` 组装 `PlayerInstance`，再绑定显示和物理。角色在 `master_postinit` 注册自己的存档回调。`c_save()` 通过 `GetPersistData()` 收集组件状态，公共 `OnSave` 根据 `playerghost` 标签写入幽灵标记，再调用角色的 `_OnSave`。沃拓克斯会保存传送计数，临时倒计时不入档。读档时 `SetPersistData()` 依次执行 `OnPreLoad`、组件恢复和 `OnLoad`。幽灵与复活逻辑在 `player_common_extensions.ts`。
- `pigKingPrefabs`（`pigking`）：猪王的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册
- `nightmareRockPrefabs`（`nightmarerock`）对应 `sanityrock` / `insanityrock` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册：`NightmareRockInstance` 持有状态图、`AddRefreshTask`（文件级 `UPDATE_OFFSET` 错开各实体的刷新）、`updatephysics` 和寻路墙（升起且未隐藏时在周围 3×3 DST 单位登记 `Pathfinder` 墙，移除时撤销），刷新时跳过带 `notarget` 标签的玩家，inspectable 状态为 `ACTIVE` / `INACTIVE`；只保存身份与位置，状态在载入后按附近玩家的理智重新推导；地图图标 `obelisk.png`。
- `Pathfinder`（`pathfinder.ts`）：`TheWorld.Pathfinder` 的 Lua 接口（`SubmitSearch`、`GetSearchStatus`、`GetSearchResult`、`KillSearch`、`IsClear`、`AddWall`、`RemoveWall`、`GetPathTileIndexFromPoint`），位置用世界单位的向量，搜索由 `update()` 分帧推进。只考虑地皮和 `AddWall` 登记的墙；引擎算法不可见，路径可能与原版不同。由 `TheWorld.BindMap` 随地图建立，`src/scene.ts` 每帧调用其 `update()`；玩家的 `Locomotor` 和 `componets` 的 `LocoMotor` 共用 `LocoMotorPath` 走 Lua 的 `FindPath` 流程，墙、栅栏和 `atrium_gate` 用 `AddWall` 登记。树、石头等其他障碍交给物理碰撞。
- `rockAvocadoBushPrefabs`（`rock_avocado_bush.ts`）：`rock_avocado_bush.lua` 的石果灌木 `rock_avocado_bush` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `rock_avocado`（`rock_avocado.zip`）、build `rock_avocado_build`（`rock_avocado_build.zip`，加 `snow.zip` 与隐藏的 `snow` 层），`idle1` 播一次（billboard，`instancedAnimations: 'all'`、`staticBillboard`），`MakeSmallObstaclePhysics` 半径 0.1、`SetDeploySmartRadius(1)`，小地图 `rock_avocado.png`，标签 `blocker`、`plant`、`renewable`、`slurtlepickable`、`SnowCovered`、`inspectable`。`RockAvocadoBushInstance` 按 Lua 顺序持有 `burnable`（medium，`on_bush_burnt`／`on_ignite`）、`propagator`（medium）、`lootdropper`、`workable`（DIG，1，`on_dug_up`）、`pickable`（`numtoharvest` 3、`max_cycles` 3，`onpickedfn`／`makeemptyfn`／`makebarrenfn`／`ontransplantfn`／`onregenfn`）、`witherable`、`inspectable`、`growable`（4 阶段循环，`springgrowth`／`magicgrowable`）、`simplemagicgrower`（`lastStage` 3）；bank／build、clip、四阶段再生时长等运行数据从生成的 schema 读取。`c_spawn("rock_avocado_bush")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`burning`（燃烧时）和组件的 `growable`／`pickable`／`witherable`。未移植：`MakeHauntableIgnite`、`MakeWaxablePlant`（`waxable` 与病变 build `rock_avocado_diseased_build.zip`）、月雹积层 `lunarhailbuildup`。
- `rockAvocadoSaplingPrefabs`：石果萌芽的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册。
- `pillarPrefabs`：`pillar.lua` 的遗迹和洞穴石柱（`pillar_ruins`、`pillar_cave`、`pillar_cave_flintless`、`pillar_cave_rock`、`pillar_algae`）的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册。`atriumPillarPrefabs`、`archivePillarPrefabs`、`vaultPillarPrefabs`、`monkeyPillarPrefabs` 同样注册 `pillar_atrium`、`archive_pillar`、`vault_pillar`（含不入档的下半部分子实体）和 `monkeypillar`；`archive_pillar` 的 bank 和 build 由实例在构造和 `choosebroken` 里用 `AnimState.SetBank`／`SetBuild` 声明。这些 ID 都可 `c_spawn`，都没有 `c_give`。
- `tentaclePillarPrefabs`（`tentacle_pillar.ts`）：`tentacle_pillar.lua` 的触手柱 `tentacle_pillar` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `tentaclepillar`、build `tentacle_pillar`（同一个 `tentacle_pillar.zip`），`idle` 循环 billboard（`instancedAnimations: ['idle']`、`staticBillboard`），`MakeObstaclePhysics` 半径 2、高 24，小地图 `tentacle_pillar.png`，标签 `blocker`、`cavedweller`、`tentacle_pillar`、`wet`、`NPCcanaggro`、`inspectable`。`TentaclePillarInstance` 持有 `health`（750，`nofadeout`）、`playerprox`（10／30）、`lootdropper`（共享 `tentacle_pillar` 表：`tentaclespike` 0.5、`turf_marsh` 0.25、`tentaclespots` 0.4、`rocks` 1.0）、`combat`（`onhitfn`）、`inspectable`、`hauntable`。`OnHit` 播 `hit` 后压 `idle`（循环）；`OnEmerge`／`OnEmergeOver` 播 `emerge` 后回 `idle`，期间 `notarget`／无敌；`OnDeath` 播 `retract` 并掉落。`c_spawn("tentacle_pillar")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`health` 和 `overtaken`。未移植：`teleporter` 组件及 `SwapToHole`／`Overtake`／`OnActivateByOvertake`／`DoRetract`／`OnLoadPostPass` 的配对（`tentacle_pillar_hole` 未移植）、`SpawnArms`／`KillArms`／`StartTrackingArm`／`OnFar`（`tentacle_pillar_arm` 未移植）、`OnEntitySleep`／`OnEntityWake` 与声音、`CustomOnHaunt`（缺 `health:Kill`）、`CreateHiddenGlobalIcon`（`globalmapiconseeable`）、`SetAABB`、`SetPlayerAliveMode`、`tentacle_pillar_atrium`。美术由 `import-rocks.py` 镜像并审计 `tentaclepillar` bank 的 `idle`、`hit`、`emerge`、`retract`。
- `catcoondenPrefabs`（`catcoonden.ts`）：`catcoonden.lua` 的猫窝 `catcoonden` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置来自 `generated/catcoonden.schema.ts`。bank／build `catcoon_den`（`catcoon_den.zip`，另声明 `snow.zip` 与隐藏的 `snow` 层），`idle` 播一次，小地图 `catcoonden.png`，标签 `structure`、`beaverchewable`、`catcoonden`、`no_hideandseek`、`blocker`、`SnowCovered`。`CatcoonDenInstance` 持有 `workable`（HAMMER 4，`onhit` 播 `hit`、`onhammered` 释放子代、掉落并移除）、`childspawner`（`catcoon`，再生 120 秒、释放 15 秒、最多 1 只，外部计时器在 `worldsettingstimer` 上，`canspawn` 雨天暂停）、`inventory`（20 格，缓存猫带回家的物品并按最旧槽位淘汰）、`lootdropper`（共享 `catcoonden` 表）、`activatable`（RANSACK）、`burnable`（medium）、`propagator`（small）、`inspectable`（空窝为 `EMPTY`）、`hauntable`。空窝 9 条命耗尽后播循环 `dead`，过修复时间（7200 秒 ± 2400，不在夏季时加随机值）在唤醒时恢复一条命。`c_spawn("catcoonden")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`lives_left` 或 `delay_remaining`、`_inv_age`、`childspawner`、`worldsettingstimer` 和缓存的 `inventory`。未移植：`AddToRegrowthManager`、月雹积层（`SetLunarHailBuildupAmountSmall` 的组件与存档）、`collapse_small` 倒塌特效、`catcoon` 子代本身（未移植，生成名单为空）。
- `waveShimmerPrefabs`（`wave_shimmer.ts`）与 `waveShorePrefabs`（`wave_shore.ts`）：海面波光 `wave_shimmer`、`wave_shimmer_med`、`wave_shimmer_deep` 和岸浪 `wave_shore`，平时由地表世界的 `wavemanager` 生成。`c_spawn("wave_shimmer")` 等四个 ID 在鼠标位置生成，无额外参数，播完一次（约 2 秒）或所在地块休眠时移除；`c_spawn("wave_shore")` 不调用 `SetAnim`，固定播放 `idle_small`。没有 `c_give`；`persists = false`，`c_save()` 不保存。`wave_shimmer_flood` 未移植。
- `trapStarfishPrefabs`（`trap_starfish.ts`）：`trap_starfish.lua` 的海星陷阱 `trap_starfish` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置、clip 表与回调签名来自 `generated/trap_starfish.schema.ts`。bank／build `star_trap`，`idle` 循环并随机起始帧，小地图 `star_trap.png`，标签 `trap`、`trapdamage`、`birdblocker`、`wet`。`TrapStarfishInstance` 持有 `inspectable`（`nameoverride` `TRAP_STARFISH`，咬合后 `CLOSED`）、`lootdropper`、`workable`（DIG，1 次，挖起掉落 `dug_trap_starfish`）、`hauntable`、`mine`（半径 1.4、任何阵营都触发、不可重复使用）。有生物进入半径时播 `trap` 再循环 `trap_idle`，0.27 秒后对半径内可攻击的生物造成 60 点伤害，60±2 秒后复位（`reset` 后循环 `idle`）。`dug_trap_starfish` 是可入栏物品（叠 10、生成即潮湿），`DEPLOY` 以 `DEFAULT` 模式（可通行且间距 2）放下，放下的陷阱处于已咬合状态。`c_spawn("trap_starfish")` 无额外参数，`c_give("trap_starfish")` 被拒绝；`c_give("dug_trap_starfish", n)` 可用。`c_save()` 保存陷阱的 ID、位置、`mine`（`sprung` 或 `inactive`）和 `reset_task_time_remaining`，物品保存叠数与 `inventoryitemmoisture.wet`。
- `boatPrefabs`（`boat.ts`）：`boat.lua` 的木船 `boat`（`wood_fn`）的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置、clip 表与回调签名来自 `generated/boat.schema.ts`。bank `boat_01`、build `boat_test`，平放在海面上（`LAYER_BACKGROUND`），`SGboat` 待机循环 `idle_full`；小地图 `boat.png`；皮肤 `boat_nautical`、`boat_pirate_skin`、`boat_tesla`、`boat_wagstaff`。子实体船沿 `boatlip`（`lip` 循环，海面之下、随海水着色）和木板 `walkingplank`（`SGwalkingplank` 收起状态 `plank_idle`，在船边 3.95 处）。`BoatInstance` 持有 `walkableplatform`、`healthsyncer`、`waterphysics`、`reticule`、`boattrail`、`boatringdata`、`hull`、`boatring`、`hullhealth`、`boatphysics`、`boatdrifter`、`savedrotation`、`health`（200）和 `repairable`（木材）。生命归零时进入 `ready_to_snap`，0.75 秒后播 `crack` 和破裂声，播完掉 3 块 `boards`、播沉没声并移除。船套件 `boat_item`（`configureBoatItemEntity`、`boatItemPrefabs`）不可堆叠，可作燃料（`LARGE_FUEL`）、会燃烧（`MakeLargeBurnable`／`MakeLargePropagator`）；拿在手上时显示平放的船预览，只能放在四周 5.2（DST 单位）内全是海、不与其他船重叠、无障碍物的水面上，放下后生成船并进入 `place`（`place` 动画与放置、水花声，播完回到 `idle`），船沿播 `place_lip` 后循环 `lip`，木板先隐藏、1.25 秒后出现并播 `plank_place`，船下的物品被推到船边、鸟飞走；带皮肤的船套件放出同款皮肤的船，木板也换成对应的 `walkingplank_*` 皮肤，`c_save()` 在 `hull.plank_skinname` 中保存木板皮肤。甲板上的建筑、物品、生物和玩家随船移动和转向（`walkableplatform` 的 `SetEntitiesOnPlatform`，建筑不需另外声明）；玩家上下船时，`walkableplatformplayer` 登记船上的玩家并发出 `got_on_platform`／`got_off_platform`，状态 HUD 的 `BoatMeter` 随之展开或收起，显示 `healthsyncer` 的船体耐久，悬停时显示数值（漏水箭头读 `is_leaking` 标签，漏水未移植前不会出现）；人在船上时镜头对准船心并朝行进方向前移最多 5 单位（`focalpoint` 组件，挂在玩家的 `TheFocalPoint` 上），船靠帆行驶时镜头每 0.2 秒拉远 0.25、共约 5 单位，下船后恢复；白天（洞穴里不限）船加速时播放行船音乐 `turnoftides/music/sailing`（`dynamicmusic`），30 秒后淡出；船心在陆地上时船会破裂，因此 `c_spawn("boat")` 要在海面上使用。站在船上装备木桨，右键船外的水面划船（`ROW`：第 8 帧发力，每次加速 0.3、上限 2 DST 单位／秒）；上一划还没划完又划会失败（`ROW_FAIL`：弄湿周围的人，多耗 25 倍耐久）。划桨点在船的另一侧时先走到那边的船沿。阻力让船慢慢停下，船撞岸、礁石等 `blocker` 或另一艘船会按 `waterphysics.restitution` 反弹。船帆的推力、舵向转动、急停和碰撞在 `boatphysics` 中，但拉帆、方向盘和锚的动作未移植，游戏里只能用桨开船。撞击伤害、漏水和着火未移植。`c_spawn("boat")` 无额外参数，`c_give("boat")` 被拒绝；`c_spawn("boat_item")`、`c_give("boat_item")` 无额外参数。`c_save()` 保存 ID、位置、`health`、`boatring`、`walkableplatform.uid`、`boatphysics`、`savedrotation` 与皮肤。
- `telebasePrefabs`（`telebase.ts`）：`telebase.lua` 的传送焦点 `telebase` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `staff_purple_base_ground`，3 个源皮肤。只移植显示、标签、组件和存档，回调和宝石底座 `gemsocket` 未移植。`c_spawn("telebase")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、皮肤和 `savedrotation`。
- `wormholePrefabs`（`wormhole.ts`）：`wormhole.lua` 的虫洞 `wormhole` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `teleporter_worm`、build `teleporter_worm_build`，6 个源皮肤，状态图 `SGwormhole`。`WormholeInstance` 持有 `playerprox`（4／5）、`inspectable`（`OPEN`）和 `teleporter`（`componets/src/teleporter.ts`，`offset` 0）；有配对目标时带 `teleporter` 标签、玩家靠近时张开，并提供 `JUMPIN`（“跳入”，幽灵为“闹鬼”）。玩家经 `SGwilson` 的 `jumpin_pre` → `jumpin`（第 15 帧 `starttravelsound`，`jump` 播完时 `Activate`：扣 15 理智、移到配对虫洞、隐藏并黑屏）→ 3 秒后镜头对齐并淡入，4 秒后 `jumpout`；幽灵走 `SGwilsonghost` 的同名状态。`c_spawn("wormhole")` 无额外参数，生成的虫洞没有配对目标，不会张开也不能跳入；配对来自存档（`Cluster_1` 地表的 8 个虫洞由导入器按源 GUID 连接）。`c_save()` 保存 ID、位置、皮肤和 `teleporter.target`（配对虫洞的实体 ID），读档时 `Teleporter:LoadPostPass` 重新连接。未移植：`trader`／`inventory`（投入物品传送）、`roseinspectable`、`globalmapiconseeable`、`disable_sanity_drain`、跟随者一起传送（没有 `leader` 组件）、`JUMPIN_MAP`、负重跳跃和跨世界 `migration_data`。
- 天体祭坛 `moon_altar` 的构造、动画、碰撞、积雪、灯光、科技树、锤击与存档配置来自生成的 `MOON_ALTAR_CONFIG`。`c_spawn("moon_altar")` 无额外参数，创建阶段 1。持 `moon_altar_seed`、`moon_altar_idol` 依序右键装配，阶段 3 提供天体科技 3。锤完将祭坛换回 `moon_fissure` 并按阶段掉落部件。受保护时回补工作量、对未绝缘的工人造成电击，并生成随祭坛活动状态变化的八向子 FX。`c_save()` 保留 ID、位置、阶段、强制激活标记、工作量和月雹积层。只有世界形态，`c_give("moon_altar")` 会拒绝。`moon_altar_glass`、`moon_altar_seed`、`moon_altar_idol` 可单独 `c_spawn` 和 `c_give`，每件一组，放入身体装备槽操作。`moon_altar_link_fx_spawner`／`moon_altar_link_fx` 可 `c_spawn`，均不入档。完整三祭坛连线需要 cosmic 与 astral 祭坛、`moon_altar_link` 和月亮风暴管理器，陨石概率需要 `worldmeteorshower`。这些世界依赖尚未接入。
- `moonFissurePrefabs`（`moon_fissure.ts`）：月亮裂隙 `moon_fissure` 及发光子实体 `moon_fissure_fx` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`MoonFissureInstance` 持有 `inspectable`、`workable`（0／1）、`sanityaura`、`repairable`（`moon_altar`）、`_level` 和 `fx`。监听月相（`WorldContentKey.Moon` 上的 `createEffect`）：月相变化时延迟 `math.random()` 秒播 `transition` 再压回 `crack_idle`，5 帧后 `UpdateState` 按新月相切换图层与 `max_distsq`；`inst.Light` 由 `OnUpdateLight`（`DoPeriodicTask(FRAMES)`）逐帧读 `inst.light` 插值半径／强度／衰减并按昼夜亮度染色，新月置空，休眠取消、唤醒恢复（`watchSignal(inst.status)` + `createEffect`）。`inspectable.getstatus` 在新月返回 `NOLIGHT`；`sanityaura` 的 `aurafn`／`fallofffn` 按 `_level` 取 `lightstate_data` 的 sanityaura 值。`moon_fissure_fx`（`fx_fn`）是 `persists = false`、标签 `DECOR`／`NOCLICK`、bank／build `moon_fissure_fx` 的子实体：`fn` 里 `SpawnPrefab("moon_fissure_fx")` 并 `entityParent` 挂到裂隙上，`UpdateState` 按月亮盈亏在 `fx` 上显示／隐藏 `low`／`med`／`high`／`full` 发光图层，发光月相把 `backing` 移到 `fx`、新月放回自身。`c_spawn("moon_fissure")`／`c_spawn("moon_fissure_fx")` 无额外参数，没有 `c_give`；`c_save()` 保存 `moon_fissure` 的 ID 和位置（`moon_fissure_fx` 不入档）。携带 `moon_altar_glass` 时可右键嵌入，移除裂隙并生成阶段 1 祭坛，随后推送 `on_fissure_socket`。美术由 `import-rocks.py` 镜像并审计两个 bank 的 `crack_idle`、`transition`；`delayed_transition` 的 `crack_open` 声音映射在 `sound.ts`（`turnoftides/common/together/moon_fissure/crack_open`）。
- `oceanVineDecoPrefabs`（`oceanvine_deco.ts`）：装饰藤蔓 `oceanvine_deco` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `vine_rainforest_border`、build `waterforest_vines`，构造时随机 `animnum`（1～6）并循环 `idle_<animnum>`（普通 sprite 绘制，不进实例批次：6 个 72 帧的大幅循环预合成后约 5.7 GB），标签 `NOBLOCK`、`NOCLICK`、`flying`，`distancefade` 按 `Setup(15, 25)` 随相机深度淡出。`c_spawn("oceanvine_deco")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `animnum`。美术由 `import-rocks.py` 镜像并审计 `idle_1`～`idle_6`。
- `wardrobePrefabs`（`wardrobe.ts`）：`wardrobe.lua` 的衣柜 `wardrobe`，由 scaffold 填写。`c_spawn("wardrobe")` 无额外参数，`c_give("wardrobe")` 会被拒绝。左键「使用」（`CHANGEIN`）让玩家走 `SGwilson` 的 `usewardrobe` → `openwardrobe` → `changeinwardrobe`；离开 3 个 DST 单位、衣柜着火、被锤或被移除时自动关闭，已有人使用或着火时玩家说明原因。可燃，烧毁后失去 `wardrobe` 组件，存档写 `building.burnt`。换肤界面（`HUD.OpenWardrobeScreen`）尚未接入，打开后立即关闭；玩家的皮肤和服装由 `skinner` 组件保存在玩家存档的 `skinner` 中。积雪未移植。
- `mushroomLightPrefabs`（`mushroom_light.ts`）：`mushroom_light.lua` 的 `mushroom_light` 与 `mushroom_light2`，由 scaffold 填写，数值取自生成的 schema。`c_spawn("mushroom_light")`、`c_spawn("mushroom_light2")` 在鼠标位置生成，无额外参数；`c_give` 会被拒绝。4 个格子各放一件发光物品（`lightbulb`、`wormlight_lesser`、`lightflier`，可先用 `c_give("lightbulb", 4)` 取得），件数决定光照半径与强度；放入的物品按 `preserver` 的 0.25 倍速腐坏。可燃，着火或烧毁后存档写 `building.burnt`，读档即为烧毁状态：容器移除、物品掉落、灯熄灭。`mushroom_light2` 的孢子染色和两灯的满亮度分支已按源码实现，但孢子、冬季盛宴彩灯和 `alterguardianhatshard` 尚未移植，游戏内暂时无法触发。点亮时带泛光。
- `bullkelpPlantPrefabs`（`bullkelp_plant.ts`）：`c_spawn("bullkelp_plant")` 在鼠标位置生成海带，无额外参数，`c_give("bullkelp_plant")` 会被拒绝。父株用 `bullkelp` bank／build 和 `swimming_ripple` 水波纹符号，小地图 `bullkelp_plant.png`。水下叶片 `bullkelp_plant_leaves` 用 `bullkelp_underwater` bank／build，随父株活动。两者同步循环 `idle`，采摘出 `kelp` 并播 `picking` → `picked`，基础再生时间 1440 秒，到期播 `grow` → `idle`。`c_save()` 保留父株 ID、位置与 `pickable` 的可交互标志、采摘标志及剩余再生秒数。陆地上生成的父株会在 1～2 秒后的检查中掉下可采的 `kelp` 并移除。船上搁浅检测和搁浅时的 `bullkelp_root` 掉落尚未接入。
- `oceanVinePrefabs`（`oceanvine.ts`）：悬垂藤蔓 `oceanvine` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `oceanvine`，`idle_fruit` 循环（实例化，读档后随机帧），小地图 `oceanvine.png`，标签 `hangingvine`、`flying`、`NOBLOCK`、`oceanvine`、`high_dolongaction`、`inspectable`、`pickable`、`canlight`。`OceanVineInstance` 持有 `inspectable`、`pickable`（`fig`，再生 1200 秒，`cycles_left` 1）、`burnable`（燃烧 7 秒）、`propagator`（small）、`hauntable`（冷却 5 秒）；`makeemptyfn`／`makefullfn` 按源切换 `fig` 图层、`idle_nofruit`／`idle_fruit`（读档时不播 `fruit_grow`）和 `inspectable`。`c_spawn("oceanvine")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `pickable`。未移植：采摘回调（惊动附近藤茧、`harvest` 动画）、燃烧回调与火焰 fx、作祟点燃、`fall`／`fall_down_fn`／`placegoffgrids`、动态阴影、声音、`oceanvine_patch`。美术由 `import-rocks.py` 镜像并审计全部 8 个源码动画。
- `daywalkerPillarPrefabs`（`daywalker_pillar.ts`）：末日行者石柱 `daywalker_pillar` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；运行数据来自 `generated/daywalker_pillar.schema.ts`（`pnpm extract:lua --prefab daywalker_pillar`）。bank/build `daywalker_pillar`，循环 `idle`，`daywalker_pillar`／`event_trigger`／`regrowth_blocker` 标签，小地图优先级 4，障碍碰撞。`DaywalkerPillarInstance` 持有 `inspectable`（最低等级显示 EXPOSED）、可保存工作量的 `workable`（MINE 10 次，按剩余工作量切换 full／med／low／lowest 外观并掉大理石）、`lootdropper`（`daywalker_pillar` 共享掉落表）和 `entitytracker`；`OnWorkFinished` 播放倒塌并让 `animover` 销毁，`OnLoadPostPass` 在没有被囚禁的末日行者时移除石柱。`c_spawn("daywalker_pillar")` 无额外参数，没有 `c_give`；`c_save()` 保存 `workable`。未移植：锁链与囚徒系统（需要未移植的末日行者）、`updatelooper` 逐帧锁链、光效、`MakeRoseTarget_CreateFuel_IncreasedHorror`、音效。
- `klausSackPrefabs`（`klaus_sack.ts`）：`klaus_sack.lua` 的赃物袋，由 scaffold 填写，数值取自 `generated/klaus_sack.schema.ts`（`pnpm extract:lua --prefab klaus_sack`）。`c_spawn("klaus_sack")` 在鼠标位置生成，无额外参数；`c_give` 会被拒绝。用 `c_give("klaussackkey")` 取得真钥匙，拿着点击袋子（“解锁”）打开它，掉出 `klaussackloot` 掷出的 4 个 `bundle`，1 秒后袋子消散；`c_give("deer_antler1")`（或 `2`、`3`）是错误钥匙，会被消耗并弹出一块 `boneshard`。袋子在生成 15 天后（`despawnday`）随地皮休眠或唤醒移除。掉落表中尚未移植的物品不放进包裹，整包都没有时不掉这一包。未移植：`klaus` 及其召唤（84-124 行）、冬季盛宴的外观、`gift` 和额外掉落、`klaussackspawner` 的自动刷新。
- `rockIceRegistration`（`rock_ice.ts`）、`rockIceTemperatureRegistration`（`rock_ice_temperature.ts`）、`sharkboiIceHazardRegistration`（`sharkboi_ice_hazard.ts`）：三种冰块，由 scaffold 填写，数值取自各自的 `generated/*.schema.ts`；阶段表、水洼 `ice_puddle` 和一次性水花 `ice_splash` 在 `rock_ice_stages.ts` 共用。`c_spawn("rock_ice")`、`c_spawn("rock_ice_temperature")`、`c_spawn("sharkboi_ice_hazard")` 在鼠标位置生成，无额外参数；`c_give` 会被拒绝。装备 `pickaxe` 开采，每完成一次工作降一级并掉 `ice`；着火物靠近 4 秒降一级。`rock_ice` 春冬生成为 `tall`、夏季干涸、秋季为水洼，每天结束时起一个 1～3 天的计时器按季节变化。`rock_ice_temperature` 在生成它的 prefab 调用 `inst.SetStage(inst, 'short')` 之前只有水洼。`sharkboi_ice_hazard` 在海上漂浮，船撞击也会降级。`c_save()` 保留 `stage`、计时器、月雹堆积，以及 `rock_ice` 的 `remove_on_dryup` 或另两者的 `savedscale`。未移植：生成它们的 `deerclopseyeball_sentryward`、`sharkboimanager`、`penguinspawner`，以及显示名。
- `resurrectionStonePrefabs`（`resurrectionstone.ts`）：重生石 `resurrectionstone` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；运行数据来自 `generated/resurrectionstone.schema.ts`（`pnpm extract:lua --prefab resurrectionstone`）。bank／build `resurrection_stone`（同一个 `resurrection_stone.zip`），`idle_activate` 播一次，`resurrector`／`antlion_sinkhole_blocker` 标签，小地图 `resurrection_stone.png`，障碍碰撞。`ResurrectionStoneInstance` 持有 `lootdropper`（岩石 2、大理石 2、噩梦燃料）、`inspectable`、`hauntable`（`HAUNT_INSTANT_REZ`）和 `cooldown`（20 秒，初始充能）；`OnInit` 分配 1～63 的唯一 touchstone id，`OnStartCharging`／`OnCharged` 切换熄灭与激活外观，`OnAnimOver` 重新挂上 hauntable，`OnHaunt` 启动复活并在 10 秒后由 `OnTimeout` 修复，`OnActivateResurrection` 落雷、掉落、重新充能并向玩家推 `usedtouchstone`。`c_spawn("resurrectionstone")` 无额外参数，没有 `c_give`；`c_save()` 保存 `touchstoneid` 与 `cooldown` 状态。未移植：客户端幽灵视野灯光特效（`SetupLights`／`CreateLight` 及 net dirty 同步）、`MakeRoseTarget_CreateFuel`、各音效与皮肤。

- `monkeybarrelPrefabs`（`monkeybarrel.ts`）：猴子桶 `monkeybarrel` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；运行数据来自 `generated/monkeybarrel.schema.ts`（`pnpm extract:lua --prefab monkeybarrel`）。bank `barrel`、build `monkey_barrel`（同一个 `monkey_barrel.zip`），循环 `idle`，`cavedweller` 标签，小地图 `monkeybarrel.png`，`MakeObstaclePhysics(1)`。`MonkeyBarrelInstance` 持有猴子 `childspawner`（3～4 只、30／120 秒、两个 `worldsettingstimer`）、HAMMER 工作量 4 的 `workable`、`monkey_barrel` 共享掉落表的 `lootdropper`、大号可燃／传播器、`hauntable`（`HAUNT_SMALL`）和 `inspectable`；周期 10±3 秒摇晃，危险时收回猴子并延迟再开放，酸雨时延迟响应，点燃时播放 `shake` 循环并放出子代。`c_spawn("monkeybarrel")` 无额外参数，没有 `c_give`；`c_save()` 保存出怪器与世界设置计时器。未移植：猴子子实体（出怪器的生成不产生实体）、`collapse_small` 倒塌特效、摇晃与酸雨音效；同文件的 `monkeybarrel_ruinsrespawner_inst`／worldgen 变体不在范围。
- `pondPrefabs`（`pond.ts`）：`pond`（青蛙池）、`pond_mos`（蚊子池）与 `pond_cave`（洞穴池）共用 `PondInstance`，由应用层的 `PrefabEntityManager` 注册；两者的 bank／build 都是 `marsh_tile.zip`，平放在地面的背景美术（组顺序 0、mesh 顺序 -0.5），用 `MakePondPhysics(1.95)` 声明障碍碰撞。`pond_mos` 的运行数据来自 `generated/pond_mos.schema.ts`（`pnpm extract:lua --prefab pond_mos`）：循环 `idle_mos`、`pond_mos.png` 小地图图标、标签 `watersource`／`pond`／`antlion_sinkhole_blocker`／`birdblocker`、`inspectable`（nameoverride `pond`）、`hauntable`（`HAUNT_TINY`）、`fishable`（`pondfish`）、`watersource`、蚊子 `childspawner`（3～4 只、75／150 秒）和两个 `worldsettingstimer`。`OnInit` 的 0 秒任务按 `isday` 启停出怪；`snowlevel` 高于 0.02 时冻结（`frozen` clip、停止出怪、冻结钓鱼、改碰撞、移除植物、关水源、加 `slipperyfeettarget`），融雪时恢复。池边的 `marsh_plant` 子实体不入档，池子保存它们的偏移。`c_spawn("pond")`／`c_spawn("pond_mos")` 均可，没有 `c_give`；`c_save()` 保存 `pond_mos` 的出怪器、世界设置计时器和植物偏移。`pond_cave` 的数据同样来自 `generated/pond_cave.schema.ts`：循环 `idle_cave`、`pond_cave.png`、`pondeel`、`MINE` 工作量 3（`savestate`）、`pond_algae` 植物，以及酸雨分支的 `acidlevel` 组件（`SetPercent` 推 `acidleveldelta`，上限 100，保存 `current`）、`idle_nitre`／`splash_cave`／`bubble_cave` clip、硝石结晶布局和 `acidleveldelta`／`gainrainimmunity` 监听。酸度高于阈值时切换成 `Idle_Nitre`（源写的是小写 `idle_nitre`，bank 中只有 `Idle_Nitre`）、打开工作量、停出怪、冻结钓鱼、关闭水源并生成晶体；降到 0 时恢复。`pond_cave` 的 `c_save()` 保存 `workable`、`acidlevel`、`nitreformations`、`childspawner` 和植物偏移。未移植：蚊子子实体、`splash.zip` 的播放、青蛙池的青蛙出怪器、酸雨的周期性伤害与 `acidlevel` 的降雨计时器、冻结音效与各酸雨状态音效。
- `reedsPrefabs`（`reeds.ts`）：芦苇 `reeds` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `grass`（`grass.zip`）、build `reeds.zip`，`idle` 循环（`instancedAnimations: 'all'`、`staticBillboard`，随机起始帧，`colour` 实例属性承载随机 `SetMultColour`），小地图 `reeds.png`，标签 `plant`、`silviculture`、`pickable`、`inspectable`、`BURNABLE_fuel`、`canlight`。`ReedsInstance` 持有 `pickable`（`cutreeds`，再生 1440 秒；`onpickedfn` 播采摘音与 `picking` → `picked`、`onregenfn` 播 `grow` → 循环 `idle`、`makeemptyfn` 播 `picked`）、`inspectable`、`fuel`（15）、`burnable`（fx 2 级、燃烧 15 秒、`fire` fx 与默认燃烧／熄灭／烧毁回调）、`propagator`（small）、`hauntable`（冷却 5 秒）、`SoundEmitter`；`MakeNoGrowInWinter` 冬季暂停再生。`c_spawn("reeds")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `pickable`。运行数据取自生成的 `REEDS_CONFIG`。未移植：`AddToRegrowthManager`、`SetOnHauntFn`（发布版恒返回 false）。美术由 `import-rocks.py` 镜像并审计 `grass` bank 的 `idle`、`picking`、`picked`、`grow`。
- `carrotPlantedPrefabs`（`carrot_planted.ts`）：种下的胡萝卜 `carrot_planted` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置与 clip 表来自 `generated/carrot_planted.schema.ts`（`pnpm extract:lua --prefab carrot_planted`）。bank／build `carrot`（同一个 `carrot.zip`），公告板，`planted` 停在末帧（Lua 的 `PlayAnimation` 省略 loop，也没有完成回调）。`CarrotPlantedInstance` 持有 `pickable`（`carrot`，10 秒；`picksound` `dontstarve/wilson/pickup_plants`、`quickpick`、`remove_when_picked`，采后移除实体）、`inspectable`、`burnable`（fx 2 级、燃烧 10 秒、`fire` fx 与默认燃烧／熄灭／烧毁回调）、`propagator`（small）、`hauntable`（`HAUNT_TINY` 为 1）、`SoundEmitter` 和 `scrapbook_anim`。`c_spawn("carrot_planted")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `pickable`。未移植：`AddToRegrowthManager`（regrowthmanager 世界组件）和 `halloweenmoonmutable` 的万圣节变形。
- `flowerEvilPrefabs`（`flower_evil.ts`）：邪恶花 `flower_evil` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置、clip 表与回调签名来自 `generated/flower_evil.schema.ts`（`pnpm extract:lua --prefab flower_evil`）。bank／build `flowers_evil`（同一个 `flowers_evil.zip`），公告板，生成时从 `f1`–`f8` 随机取一并播一次。`FlowerEvilInstance` 持有 `inspectable`、`sanityaura`（-0.4167）、`pickable`（`petals_evil`，`quickpick`、`remove_when_picked`，采后移除实体；`onpickedfn` 使采摘者理智 -5，激活 `wendy_gravestone_1` 时 +5）、`burnable`（fx 2 级、燃烧 10 秒，烧完留灰烬）、`propagator`（small）和 `hauntable`（冷却 5 秒，作祟不点燃，与发布版相同），标签 `flower`。`c_spawn("flower_evil")` 在鼠标位置生成，无额外参数，`c_give("flower_evil")` 被拒绝；`c_save()` 保存 ID、位置和花型（`variant.anim`）。未移植：`skilltreeupdater` 组件，玩家没有它时走 -5 分支。
- `weedPlantPrefabs`（`weed_plants.ts`、`weed_defs.ts`）：杂草必忘我 `weed_forgetmelots`，配置、clip 表与回调签名来自 `generated/weed_forgetmelots.schema.ts`（`pnpm extract:lua --prefab weed_forgetmelots`）。`growable` 四个阶段 `small`、`med`、`full`、`bolting`，前三段各为 288–432、288–432、384–576 秒；每次生长经 `farming_manager` 消耗养分。`full` 可采得 `forgetmelots` 并退回第一阶段，`bolting` 后每 1440–2400 秒向附近的 `farm_soil` 或可耕的农田扩散。铲除 `bolting` 的杂草有机会留下 `weed_forgetmelots_respawner`（`forgetmelotsPrefabs`，`forgetmelots.ts`）：它没有美术，960–2400 秒后在可耕处重新长出杂草。
- `wormlightPlantPrefabs`（`wormlight_plant.ts`）：发光蠕虫植物 `wormlight_plant` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置与 clip 表来自 `generated/wormlight_plant.schema.ts`（`pnpm extract:lua --prefab wormlight_plant`）。bank／build `worm`（同一个 `worm.zip`），两向朝向（`Transform:SetTwoFaced`，按旋转与镜头朝向选左右，只在实体醒着时跟随），循环 `berry_idle`。`WormlightPlantInstance` 持有 `pickable`（`wormlight_lesser`，再生 1920 秒；`onpickedfn`／`makeemptyfn` 播 `picking` → `picked` 并关灯，`onregenfn` 播 `grow` → 循环 `berry_idle`，8 帧后重新开灯）、`lootdropper`、`inspectable`、`burnable`（medium：fx 3 级、燃烧 20 秒、默认回调）、`propagator`（small）、`hauntable`（冷却 5 秒）；灯光半径 1.5 DST 单位（换算为场景单位）、强度 0.8、衰减 0.5、白色。构造时按 `math.random()*360` 旋转。`c_spawn("wormlight_plant")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `pickable`。未移植：`wormlight_lesser` 物品本身、`SetOnHauntFn`（发布版恒返回 false）、小地图图标（源中未设置）。
- `caveBananaTreePrefabs`（`cave_banana_tree.ts`）：`cave_banana_tree.lua` 的洞穴香蕉树 `cave_banana_tree`、树桩 `cave_banana_stump` 和烧焦的树 `cave_banana_burnt`，从 `pnpm extract:lua --scaffold prefabs/cave_banana_tree.lua` 的 scaffold 移植。三者都是没有 inventoryitem 的世界实体：`c_spawn("cave_banana_tree")`、`c_spawn("cave_banana_stump")`、`c_spawn("cave_banana_burnt")` 在鼠标位置生成，无额外参数，`c_give` 会被拒绝。bank／build 都是 `cave_banana_tree`（`anim/cave_banana_tree.zip`），树和烧焦的树有半径 0.25 的障碍物碰撞。树 `PICK` 采 `cave_banana`，4 游戏日再生，冬季暂停，采后隐藏 `BANANA` 层；`CHOP` 3 次倒下，掉落木头、两根树枝和成熟的香蕉，`fall` 播完后换成树桩。树桩 `DIG` 1 次得到木头。树烧完换成烧焦的树，记住烧时是否没有香蕉（`no_banana`）；烧焦的树 `CHOP` 1 次得到木炭，50 帧后移除。`c_save()` 保存树的采摘与再生状态、燃烧中的 `burnt`／`no_banana`，以及烧焦树的 `no_banana`；燃烧中保存的树读档后直接变成烧焦的树。未移植：`AddToRegrowthManager`（regrowthmanager 未移植）和树桩读档时的 `RemoveLunarHailBuildup`。
- `farmPlotPrefabs`（`farmplot.ts`）：`farmplot.lua` 的农田 `slow_farmplot`（`plot(2)`）和 `fast_farmplot`（`plot(3)`）的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置、clip 表与回调签名来自 `generated/slow_farmplot.schema.ts`。bank／build `farmplot`（`farmplot.zip`），平铺在地面（`OnGround`、`LAYER_BACKGROUND`、排序 3），`setfertilityfn` 按肥力在 `full`／`med1`／`med2`／`empty` 间切换，烧毁后为 `burnt`；小地图 `farm2.png`／`farm3.png`，标签 `structure`。`RefreshDecor` 把 `farm_decor.lua` 的装饰（`farm_decor.zip`，不入档）作为子实体挂在农田上，烧毁后换成烧焦的那组。`FarmPlotInstance` 持有 `inspectable`（`nameoverride` `FARMPLOT`，状态 `BURNT`／`NEEDSFERTILIZER`／`GROWING`）、`burnable`（large，燃烧 30 秒、fx 4 级，`DefaultBurntStructureFn` 会 `grower:Reset("fire")` 并移除 `grower`）、`propagator`（medium）、`grower`（慢速 `growrate` 0.6667、肥力 20 次；快速 0.333、30 次；一个作物点）、`lootdropper`、`workable`（HAMMER，4）、`savedrotation`、`hauntable`（冷却 3 秒，作祟减一次肥力）。种子（`seeds` 与各蔬菜种子）带 `plantable`（生长 1800 秒，`seeds` 按 `pickproduct` 的种子权重随机产物），在可耕的农田上触发 `PLANT`；成长中的作物可 `FERTILIZE`，空农田施肥补肥力次数。`c_spawn("slow_farmplot")`／`c_spawn("fast_farmplot")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`burnt`、`savedrotation` 和 `grower`（作物的存档记录与 `cycles_left`）。未移植：`*_farmplot_placer`（农田没有配方）。
- `farmPlantPrefabs`（`farm_plants.ts`）：`farm_plants.lua` 的农田作物 `farm_plant_randomseed` 和 14 种 `farm_plant_<蔬果>` 的 `PrefabEntityDefinition`；配置、clip 表与回调签名来自 `generated/farm_plants.schema.ts`。`growable` 驱动 `seed`→`sprout`→`small`→`med`→`full`→`rotten`，黑暗中暂停；每次生长经 `farmplantstress` 检查养分、湿度、杂物、同类、拥挤、季节和照料，决定产量或巨型。作物入 `domesticplantherd` 群（`herds.ts`）。巨型作物的产物 `<蔬果>_oversized` 只移植了土豆（`veggies_oversized.ts`），采摘其他巨型作物不掉落。
- `plantNormalPrefabs`（`plant_normal.ts`）：`plant_normal.lua` 的农作物 `plant_normal` 与挖起特效 `plant_dug_small_fx`／`plant_dug_medium_fx`／`plant_dug_large_fx`；配置来自 `generated/plant_normal.schema.ts`。bank／build `plant_normal`，`crop` 用 `SetPercent("grow")` 显示进度，成熟后把产物 build 的 `<产物>01` 换进 `swap_grown`；标签 `NPC_workable`、`witherable`。`PlantNormalInstance` 持有 `crop`（白天、光源旁生长，雨季加速，低于 5 度停长，黑暗 720 秒后枯萎）、`witherable`、`inspectable`、`workable`（DIG，1）、`hauntable`、`burnable`（small，烧掉后按成熟度留下产物熟食、`seeds_cooked` 或 `ash`）、`propagator`（small）。成熟或枯萎时 `HARVEST` 把产物给收获者。挖起特效（`plant_normal_ground.zip`）播一次后侵蚀消失，不入档。`c_spawn("plant_normal")` 生成单独的作物（会入档，没有产物），`c_spawn("plant_dug_small_fx")` 等生成特效；都没有 `c_give`。农田里的作物 `persists = false`，存在农田的 `grower` 记录里；单独的作物 `c_save()` 保存 `crop`（`prefab`、`percent`、`rate`、`matured`）与 `witherable`。未移植：`plant_normal_ground`（种植入口在 `veggies.lua` 中被注释）、`halloweenmoonmutable`。
- `tentaclePrefabs`（`tentacle.ts`）：沼泽触手 `tentacle` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置与 clip 表来自 `generated/tentacle.schema.ts`（`pnpm extract:lua --prefab tentacle`）。bank／build `tentacle`（同一个 `tentacle.zip`），单朝向 billboard，`idle` 播一次（1 帧）。`TentacleInstance` 按 Lua 顺序持有 `health`（500）、`combat`（射程 4、伤害 34、攻击间隔 2、retarget 周期 2±0.5）、`freezable`（大号角色预设：shatter FX 4 级、抗性 3）、`sanityaura`（`-SANITYAURA_MED`）、`inspectable`、`lootdropper`（`tentacle` 共享掉落表）、`acidinfusible`（1 级、`ACID_INFUSION_MULT.BERSERKER` 倍率），标签 `monster`、`hostile`、`wet`、`WORM_DANGER`、`tentacle`、`NPCcanaggro` 及组件标签，物理为 `Physics:SetCylinder(0.25, 2)`。`SGtentacle`（`packages/stategraphs/src/SGtentacle.ts`）驱动 `idle`↔`rumble` 超时、`taunt`、`attack_pre`、`attack`、`attack_post`、`hit`、`death` 和冰冻／解冻；`retargetfn` 选最近的可见存活敌对目标，`shouldKeepTarget` 保持射程内的目标，`OnAttacked` 只在已有目标时切换并保留近期攻击者的仇恨。`c_spawn("tentacle")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `health`。死亡后 2 秒淡出移除。未移植：corpse 状态（`tentaclecorpse`）、electrocute 状态、酸雨烟雾与 `AddRegrowthManager`。
- `ropeBridgePrefabs`（`rope_bridge.ts`）：`rope_bridge.lua` 的 `rope_bridge_fx` 及其绳子（`rope_bridge_fx_rope`）和小地图图标（`rope_bridge_fx_icon`）实体，均 `persists = false`，只由洞穴的 `RopeBridgeManager` 在读档时生成，不提供 `c_spawn`。桥面 OnGround、`LAYER_BACKGROUND`、`SortOrder 1`，八向朝向随 `SetRotation`（`SetEightFaced` 的 `rotation` 参数）；两根绳子按 `ROPE1/ROPE2_OFFSET` 随朝向放在桥两侧，变体随机且互不相同。未移植：声音、`OnAnimOver`（`bridge_place` → `bridge_idle`）、`ShakeIt`、`KillFX`、绳桥套装和放置器。
- `mastMalbatrossPrefabs`（`mast_malbatross.ts`）：`mast.lua` 的 `mast_malbatross` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `mast_malbatross` 的 clip 分在三个动画包（`assets.extraAnimationArchives`），build `boat_mast_malbatross_build.zip`，`Transform:SetEightFaced` 与 `SetRotation` 由实体的 transform 持有，`closed` 不循环；`skins` 为 `dynamic/mast_malbatross_tesla.zip`、`dynamic/mast_malbatross_wagstaff.zip`。`MastMalbatrossInstance` 持有 `burnable`（fx 4 级、30 秒、`ignorefuel`）、`propagator`（large）、`hauntable`（`HAUNT_TINY`）、`inspectable`、`mast`、`lootdropper`、`workable`（HAMMER，3）、`upgradeable`（`mast`）。`componets` 的 `Mast` 与 `Upgradeable` 只实现帆状态／阶段、它们的标签、`SailFurled`／`SailUnfurled` 的动画和存档。`c_spawn("mast_malbatross")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`mastMalbatross`（`rotation`、`is_sail_raised`、`skinId`）和 `upgradeable`。未移植：`on_hammered`、`on_hit`、`onbuilt`、`onburnt`、`ondeconstructstructure`、`OnUpgrade`（灯、避雷针）、`SetLootSetupFn`、燃烧 fx 与回调、`SetOnFlashPoint`、舵 prefab、拉帆动作、声音与灯光。立在船上时桅杆登记到该船的 `boatphysics`，朝向跟随舵向；此时存档不写 `rotation` 和 `is_sail_raised`，与 `onsave` 一致。美术由 `import-rocks.py` 镜像（含两款皮肤的 `.zip`／`.dyn`）并审计该 bank 的全部 11 个 clip。
- `beefaloPrefabs`（`beefalo.ts`）：野生成年牦牛 `beefalo`，配置、声音和 clip 表来自 `generated/beefalo.schema.ts`，状态图的 clip 名由该表检查。六个朝向，有毛和剃毛两个 build。查看时死亡返回 `DEAD`，剃光返回 `NAKED`。`c_spawn("beefalo")` 无额外参数，没有 `c_give`；`c_save()` 保存朝向、毛、生命、记忆位置和排便计时。牦牛使用大型角色燃烧配置，燃烧 10 游戏秒并传播热量，燃烧时惊慌奔跑。受击后反击，并叫来 30 码内最多 5 头同伴；每击 34，最后一击后追 6 秒放弃。发情期（春季，或每 20 天一次、持续 3 天）攻击走到 5 码内的生物，目标离牧群超过 30 码时放弃。死亡掉落 4 块肉、3 份牛毛和 33% 几率的牛角。可被冰冻和电击。`herdmember` 让它在 8.1 秒后生成 `beefaloherd`（见下条）。未移植：驯养（PUDGY 牦牛的 `sanityaura` 依赖它）、骑乘、小牦牛、换装和系绳。
- `lightningGoatPrefabs`（`lightninggoat.ts`）：`c_spawn("lightninggoat")` 在世界中生成闪电羊，无额外参数，没有 `c_give`。它会还击打它的对象；被雷击、触电或被带电武器（如晨星 `nightstick`）打中时充电，带电期间攻击带电，会电击没有绝缘的近战攻击者、召集 20 码内其他带电的羊，并主动攻击附近的目标。每次充电各自按天扣一格，三格扣完放电。它可以被冻住，作祟时会惊慌；盐块和尸体实体未移植。使用中型角色燃烧配置，燃烧 8 游戏秒并以小型传播器传播热量。`c_save()` 保存生命、位置和充电状态。
- `herdPrefabs`（`herds.ts`）：不可见的牧群实体 `beefaloherd`、`lightninggoatherd`、`grassgekkoherd`、`rockyherd`，只有位置和 `herd` 组件（`packages/componets/src/herd.ts`）。`herdmember` 组件在成员生成 8.1 秒后（离群或重新启用后 5 秒）用 SpawnPrefab 生成自己的牧群；牧群每 6～8 秒收拢 40 码内带对应标签、还没记住 `herd` 位置的成员（`beefaloherd`、`grassgekkoherd` 最多 12 只，`lightninggoatherd` 最多 6 只），合并附近不足 4 只的同类牧群（羊群不合并），移到 20 码内非战斗成员的平均位置，并把位置写进每个成员的 `knownlocations.herd`。成员死亡或移除时离群，最后一只离开时牧群移除。`rockyherd`（最多 6 只）还带 `periodicspawner`：每 1920 秒（春季 ×0.75）在牧群位置生成一只最小体型的 `rocky`，条件是牧群所在地皮休眠、未满员、40 单位内的石虾少于 12 只且 20 单位内少于 6 只，剩余时间存档。`c_spawn("beefaloherd")` 等四个 ID 在鼠标位置生成空牧群，无额外参数，没有 `c_give`；`c_save()` 保存位置和成员 ID（`herd.members`），读档后由 LoadPostPass 重新加入成员。默认 `Cluster_1` 地表有 7 个牦牛群、2 个羊群和 17 个草壁虎群，洞穴有 4 个空牦牛群（源存档如此）。`beefaloherd` 还带 `mood`（`packages/componets/src/mood.ts`）：发情期开始和结束时通知成员，剩余天数存档。未移植：牦牛群的小牦牛生成、羊群的 `periodicspawner`、YOTC 胡萝卜鼠。
- `birdcagePrefabs`（`birdcage.ts`）：鸟笼 `birdcage`，配置、clip 表和皮肤来自 `generated/birdcage.schema.ts`。`sanityaura.aurafn` 返回笼中鸟自己的 `GetBaseAura`，没有鸟或鸟没有光环时为 0。积雪层和月雹堆积（总工作量 4、月亮碎片 3）随组件存档。`_sick` 存档读入后循环咳嗽。`c_spawn("birdcage")` 无额外参数，没有 `c_give`；`c_save()` 保存 `CAGE_STATE`、`bird_type`、笼中鸟、架上物品和 `lunarhailbuildup`。未移植：`OnBirdPoisoned`（没有 `toadstoolspawner`）、变异鸟与裂隙鸟的喂食和发光、鸟粪缩放。
- `supportPillarPrefabs`（`support_pillar.ts`）：支撑柱 `support_pillar` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `support_pillar`，`Transform:SetEightFaced` 记为 sprite 的朝向旋转 0，构造时 `idle_4` 播一次，`OnLoad` 的 `UpdateLevel` 按 `constructionsite` 的石料数算 `_level`／`suffix` 并播 `idle<suffix>`（不循环）；`MakeObstaclePhysics` 半径 1.45、高 6，小地图 `support_pillar.png`，标签 `blocker`、`structure`、`antlion_sinkhole_blocker`、`constructionsite`、`repairconstructionsite`、`inspectable`，有石料时加 `quake_blocker`。`SupportPillarInstance` 持有 `constructionsite`（`componets/src/constructionsite.ts`：材料、启用状态与存档；满 40 块时 `Disable`）、`inspectable`、`lootdropper`（`y_speed` 4）、`workable`（HAMMER，5，`SetRequiresToughWork(false)`），`deployhelper`（洞穴放置预览时显示半径 40 DST 单位的地震保护圈，停止触发两次墙钟更新后撤下，休眠或移除时立即撤下）。`c_spawn("support_pillar")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`supportPillar`（`reinforced`）和 `constructionsite`（`materials.rocks`）。配置和 clip 表来自 `generated/support_pillar.schema.ts`。敲打先减加固层，再减石料；石料减到 0 时播 `idle_hit_3`，动画结束后垮塌（`collapse`）并留下会渐隐的 `collapse_top` 碎屑。锤毁时掉脚手架的石砖和剩余石料。生成后下一帧登记 4×4 寻路墙，移除时撤掉。未移植：地震（没有 `startquake` 来源）、施工完成 `OnConstructed`（没有 CONSTRUCT 动作）、`MakeReinforced`（由未移植的脚手架调用）、`onsink`，以及掉落物的抛出方向和起始高度。
- `shadowForgePrefabs`（`shadow_forge.ts`）：暗影术基座 `shadow_forge` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `shadow_forge`（`shadow_forge.zip`，另声明 `snow.zip` 与隐藏的 `snow` 层），`idle` 播一次（不循环），`MakeObstaclePhysics` 半径 0.4，`SetDeploySmartRadius(1)`，小地图 `shadow_forge.png`（优先级 5），标签 `blocker`、`structure`、`shadow_forge`、`prototyper`、`SnowCovered`、`inspectable`、`HAMMER_workable`。`ShadowForgeInstance` 持有 `inspectable`、`prototyper`（`PROTOTYPER_TREES.SHADOW_FORGE`：`SHADOWFORGING` 2）、`lootdropper`、`workable`（HAMMER，4）、`hauntable`（`HAUNT_TINY`）和只有构造签名的 `lunarhailbuildup`。`c_spawn("shadow_forge")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID 和位置，无组件字段。未移植：`onturnon`／`onturnoff`／`onactivate`、`onhit`、`on_finished_hammering`、`onbuilt`、声音、图鉴数据、`shadow_forge_kit` 与放置器。美术由 `import-rocks.py` 镜像并审计 bank 的全部 9 个 clip。
- `oasislakePrefabs`（`oasislake.ts`）：绿洲湖 `oasislake` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `oasis_tile`，`idle` 循环，`SetOrientation(OnGround)` + `LAYER_BACKGROUND` + `SetSortOrder(-3)` 对应 `setGround(0)` + `setMeshOrder(-.56)`，`Transform:SetRotation(45)` 转动平放的贴图；`MakeObstaclePhysics` 半径 6，`SetDeploySmartRadius(3.8)`，小地图 `oasis.png`，标签 `blocker`、`watersource`、`birdblocker`、`antlion_sinkhole_blocker`、`allow_casting`、`inspectable`、`fishable`。`OasislakeInstance` 持有 `inspectable`、`fishable`（`maxfish` 15、再生 90 秒）、`hauntable`（`HAUNT_TINY`），`oasis`（半径 1，提供内外判断与边缘衰减）、`watersource`，以及占位的 `pointofinterest`。`c_spawn("oasislake")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`oasislake`（`regrowth`）和 `fishable`。未移植：`OnInit` 及其 `ms_stormchanged` 监听、`OnSandstormChanged`、`TryFillLake`、`OnIsWet`／`OnIsWetChanged`（干涸、`wet`／`dry_*` 动画、碰撞掩码与 `NOCLICK` 切换）、`SpawnOasisBugs`、`SpawnSucculents`、`SetGetFishFn(GetFish)`、`ms_registeroasis`、`pointofinterest:SetHeight`、声音。美术由 `import-rocks.py` 镜像 `oasis_tile.zip` 与 `splash.zip`，并审计 `oasis_tile` 的 `idle`、`wet`、`dry_pre`、`dry_idle`、`dry_pst` 和 `splash/splash`。
- `c_spawn("beehive")`、`c_spawn("wasphive")` 在鼠标位置创建世界实体。两种蜂巢都不能 `c_give`。构造从各自的 Lua schema 读 bank、clip、血量、出蜂与再生周期和掉落。命中播放 `cocoon_small_hit`，结束后续播循环 `cocoon_small`。死亡播放 `cocoon_dead`、移除碰撞、掉落 3 份蜂蜜和 1 个蜂巢，随后随游戏时间消退。普通蜂巢跟随昼夜与季节，结冰暂停出蜂。杀人蜂巢检测存活玩家，保留 `wormwood_bugs` 豁免。出蜂、被攻击时 `ReleaseAllChildren` 放出的杀人蜂经 `childspawner.lua` `DoSpawnChild` 在巢旁 0.5 加物理半径处的可走点生成，带上攻击目标并以巢为家。 `c_save()` 保留 ID、位置、血量、巢内数量、外出蜜蜂、计时器与已存在的外观存档字段；读档后巢按 `LoadPostPass` 收回外出的蜜蜂。
- `c_spawn("bee")`、`c_spawn("killerbee")` 在鼠标位置生成一只蜜蜂／杀人蜂（`bee.lua` 的 `commonfn` + `workerbee`／`killerbee`），不接受额外参数；`c_give("bee", 2)`、`c_give("killerbee", 2)` 向物品栏放入活体（同格堆叠，`MakeFeedableSmallLivestock` 在地面暂停腐败、手持时 960 秒腐败）。bank `bee`（`anim/bee.zip`），build `bee_build`／`bee_angry_build`；工蜂在春季换成 `bee_angry_build` 并把图标改为 `killerbee.tex`，春季过后换回。状态图 `SGbee`（落地喘息、授粉、起飞、攻击、受击、睡眠、冰冻、电击），brain 分别为 `beebrain`（夜间、花粉满或冬季回巢，巢着火时恐慌，有 `beebeacon` 时绕它游荡，`FindFlower` 授粉，喘息结束时花粉满且附近花少就种花）与 `killerbeebrain`。生命 100、伤害 10、攻击间隔 2 秒，攻击距离 0.6；对带 `allergictobees` 的目标多 10 点伤害；工蜂只在春季于 4 单位内索敌，杀人蜂在 8 单位内（春季加成）索敌。被攻击时把目标分享给 30 单位内同巢的蜜蜂，并让巢放出杀人蜂。可用捕虫网捕捉。未接入：`SetRayTestOnBB`、尸体 `beecorpse`（`OnCorpseChomped` 与腐化尸体状态）。`c_save()` 导出后重载可恢复 ID、位置、生命、`knownlocations.home` 与腐败计时。默认 `Cluster_1` 的 Master 快照含 97 只蜜蜂、17 只杀人蜂，Caves 都不含。被击退时的表现与蜘蛛相同（见 `c_spawn("spider")`）。
- `spiderdenPrefabs`（`spiderden.ts`）：蛛巢 `spiderden` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `spider_cocoon`，按 `growable` 阶段 1～3 循环 `cocoon_small`／`cocoon_medium`／`cocoon_large`，`SetStage` 在构造和 `OnLoad` 时先播一次 `grow_sac_to_small`／`grow_small_to_medium`／`grow_medium_to_large` 再压入对应 idle 循环，并隐藏 `bedazzled_flare`；`MakeObstaclePhysics` 半径 0.5，小地图 `spiderden_<stage>.png`；标签 `blocker`、`cavedweller`、`structure`、`lifedrainable`、`beaverchewable`、`hostile`、`spiderden`、`bedazzleable`、`hive`、`NPC_workable`，阶段 3 的 `AddSleepingBag` 另加 `tent`，未满阶段由 `upgradeable` 加 `spider_upgradeable`。`SpiderdenInstance` 持有 `health`（250／500／1000）、`childspawner`（`spider`，再生 90 秒、释放 5 秒，阶段 3／6／9 只、应急 0／4／8 只、半径 10／15／20）、`worldsettingstimer`（签名）、`lootdropper`、`burnable`（fx 3／3／4 级、20／20／30 秒）、`freezable`（碎冰 3／4／5 级、抗性 2／3／4）、`combat`、`upgradeable`（`SPIDER`）、`propagator`（medium）、`growable`（4 阶段，`springgrowth`；第 4 阶段 `AttemptMakeQueen` 需要世界提供 `spawnQueen`，`spiderqueen` 未移植时按源码 `SPAWN_SPIDERQUEEN` 为假的分支停在大巢外观）、`inspectable`、`workable`（无动作）、`hauntable`（冷却 5 秒）、`shaveable`（一份丝绸，蛛网人可剃未燃烧、未冰冻的活巢）、`bedazzlement` 和阶段 3 的 `sleepingbag`。`c_spawn("spiderden")` 生成阶段 1，没有 `c_give`；`c_save()` 保存 ID、位置、`health`、`growable`、`childspawner`（含外出蜘蛛的 ID，读档后重新认领）、`worldsettingstimer`、`upgradeable`、`bedazzlement` 和 `shaveable.prize_count`。行为：洞穴夜晚出怪、白天停止；受击放出蜘蛛与守卫并让它们攻击来者，踏上蛛网放出调查的蜘蛛；着火、死亡、冰冻、作祟、睡觉、剃毛（阶段 2／3 降一级，阶段 1 死亡）按 `spiderden.lua`。`SummonChildren` 给放出的蜘蛛加 `spider_summoned_buff`，被安抚的巢每秒给附近蜘蛛加 `bedazzle_buff`（`spider_buffs.ts`；蜘蛛的 `debuffable` 入档）。每 5 次升级长一个阶段；能升级蛛巢的蛛丝 `upgrader`、韦伯和 `spiderden_bedazzler` 尚未移植，因此游戏内还没有 `UPGRADE`／安抚动作。未移植：`IsPointNearHole`、`SetDeploySmartRadius`、`allowboats` 与 `InheritWorldWetnessAtTarget`。蛛网半径按 `SPIDERDEN_CREEP_RADIUS`（5／9／9，第 4 阶段沿用 9，被安抚时 4），读档期间经 `loadtask` 推迟一帧，在平台上为 0；巢移除时网随后退去。原版录制与回放见 `tools/profile/spiderden-port.md`，声音由 `import-spiderden-sounds.py` 镜像。美术由 `import-rocks.py` 镜像 `spider_cocoon.zip` 并审计该 bank 的全部 28 个 clip。
- `dropperwebPrefabs`（`dropperweb.ts`）：遗迹迷宫的落网 `dropperweb` 的 `PrefabEntityDefinition`。源 prefab 没有 AnimState，因此不声明美术，只有小地图 `whitespider_den.png`、标签 `cavedweller`、`spiderden`，以及世界有 `GroundCreep` 时挂上的 `GroundCreepEntity`（半径 5）。组件：`health`（默认上限 100，`nofadeout`）、`childspawner`（再生 120 秒、释放 240 秒、`math.random(2, 3)` 只、`spider_dropper`）和 `worldsettingstimer`（签名）。存档同蜂巢：`health: { current, maximum }` 与 `childspawner` 的计数。未移植：`spider_dropper`，因此 `SpawnInvestigators`（`creepactivate`）、`SummonChildren`、`OnGoHome` 无蜘蛛可放；`OnEntityWake` 把附近蘑菇树结网成 `mushtree_tall_webbed`；`OnPreLoad` 的 `WorldSettings_ChildSpawner_PreLoad`。
- `seastackPrefabs`（`seastack.ts`）：海蚀柱 `seastack` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `water_rock01`、build `water_rock_01`（`water_rock_01.zip`），`UpdateArt` 按 `stackid` 1～5 与剩余工作量循环声明 `<stackid>_full`（>6）或 `<stackid>_low`，均不循环，`<stackid>_med` 分支因源中未设置 `has_medium_state` 不会被选中；构造隐藏 `paint_A`／`paint_B`，`OnLoad` 的 `tinted` 为真时随机显示一层并切换到小地图 `seastack_painted.png`；`MakeWaterObstaclePhysics` 半径 0.8、高 2，物理半径覆盖 2.35，标签 `blocker`、`ignorewalkableplatforms`、`seastack`、`inspectable`、`waterplant_upgradeable`、`MINE_workable`。`SeastackInstance` 持有 `waterphysics`（反弹系数 0.75）、`floater`（签名）、`inspectable`、`lootdropper`（共享 `seastack` 表：4 个 `rocks`，`y_speed` 14）、`workable`（MINE、9、`savestate`）、`upgradeable`（`WATERPLANT`）和 `hauntable`（小冷却）；`OnSave`／`OnLoad` 写在模块顶层的 `saveSeastack`／`loadSeastack`。`c_spawn("seastack")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`stackid`、`tinted`、`workable.workleft` 和 `upgradeable`。未移植：撞船 `on_collide`、`OnWork` 的采完掉落与 `rock_break_fx`、`OnUpgraded` 的水草替换、`TestForPowderMonkeyTint`、`floater` 的尺寸／偏移／缩放／`SetIsObstacle`／`bob_percent`／`OnLandedServer`、投掷速度字段、`MakeHauntableWork` 的回调、声音，以及同文件的 `seastack_spawner_swell`／`seastack_spawner_rough`。美术由 `import-rocks.py` 镜像 `water_rock_01.zip` 并审计该 bank 的全部 19 个 clip。
- 龙鳞火炉 `dragonflyfurnace`（`dragonfly_furnace.ts`，`dragonfurnace.lua` 的 `fn`）：可建造、`c_spawn("dragonflyfurnace")`，`c_save()` 保存位置、皮肤（`dragonflyfurnace_adventure`／`_antique`／`_crystal`）与容器内容；无 `c_give`。bank／build `dragonfly_furnace`，`hi` 循环，placer `idle`，小地图 `dragonfly_furnace.png`，`SetLightOverride(.4)`，自带光源（半径 1、衰减 .9、强度 .5，橙色）与 `heater`（热量 115，标签 `HASHEATER`），标签 `structure`、`wildfireprotected`、`cooker`。醒着时循环 `fire_LP`（三层）；`onbuilt` 播 `place` → `hi_pre` → `hi` 与放置声，第 30 帧 `fireAddFuel`，第 40 帧 `light` 并开始 `fire_LP`。锤 6 次，每次播 `hi_hit` 并掉出、关闭容器，最后按配方掉落并播放 `collapse_big`（金属）。容器为 `containers.lua` 的 2×2 `dragonflyfurnace`（类型 `cooker`，拒收 `irreplaceable`），面板与烹饪锅共用 `DstCookPotPanelElement`，按钮按 `buttoninfo`（文字、`validfn`、位置）显示“摧毁”；打开时右键也提供 `INCINERATE`。`incinerator`（`componets/src/incinerator.ts`）销毁除 `winter_food4`、`irreplaceable` 与非空容器以外的内容并推送 `onincinerated`，随后播 `incinerate` 与 `qol1/dragonfly_furnace/incinerate`，关闭容器并禁止打开到该段动画结束后一帧。挂有 `cooker` 组件。未移植：`saladfurnace`。
- `c_spawn("gunpowder")` 与 `c_give("gunpowder", count)`。引燃后按堆叠数量结算爆炸伤害；龙蝇的抗性随受伤累积，延迟衰减，并随 `c_save()` 保存当前百分比。
- 冰魔杖 `icestaff`（`staff.ts`，`staff.lua` 的 `blue_common("blue", 1)`）：手持武器，伤害 0、攻击距离 8／10（DST 单位）、20 次耐久，标签 `icestaff`、`weapon`、`rangedweapon`、`extinguisher`、`shadowlevel`；`c_give("icestaff")`、`c_spawn("icestaff")`，`c_save()` 保存剩余次数与皮肤（8 款）。装备后左键点战斗目标（`combat` + `health`，非墙、非其他玩家）发射 `ice_projectile`（`staff_projectile.ts`，`ice_spin_loop`）；命中时 `onattack_blue` 扣 1 理智、叫醒睡眠目标、扑灭燃烧或冒烟的目标、`SuggestTarget`、推送 `attacked`，并给 `freezable` 加 1 点寒冷值与碎冰特效；不能冰冻的目标原地播 2 级 `shatter`。燃烧或冒烟的目标左右键都是“扑灭”。冰冻由 `componets/src/freezable.ts`（`components/freezable.lua`）负责：寒冷值每 10 秒衰减 1 点，未冻结时按比例加 `FREEZE_COLOUR`，达到抗性冻结 10 秒，再解冻 10 秒，任何 `attacked` 累计伤害达到 `damagetobreak`（默认 0）即碎冰；`standardcomponents.ts` 的 `Make{Tiny,Small,Medium,Large,Huge}FreezableCharacter` 设碎冰等级与抗性。碎冰特效 `shatter`（`world_fx.ts`，`frozen_shatter.zip`，`SpawnPrefab('shatter', position)?.SetLevel(level)`）放在实体位置，未跟随符号。冰冻外观：蜂巢 `beehive` 与光虫 `lightflier` 播 `frozen` / `frozen_loop_pst` 并叠加 `frozen.zip` 的 `swap_frozen`，声音 `freezecreature`、`freezethaw`（循环）。未移植：作祟反应、皮肤音效、`colouradder`、`BlankOutAttacks`、`icestaff2`／`icestaff3`、玩家自身被冰冻、`dragonfly` 的冰冻显示。
- `oceanTreePrefabs`（`oceantree.ts`）：水中树 `oceantree` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；走共享 archive 路径：`SetShort`／`SetNormal`／`SetTall` 用 `AnimState.SetBank`／`SetBuild` 声明当前生长阶段 `oceantree_short`／`_normal`／`_tall` 的 bank 和 build（`assets` 另含 `snow.zip`），display 读档后按声明创建，运行中长到下一阶段时经 archive 精灵的 `setArtSource` 切换；两个 sway 循环用 `instancedAnimations` 合批，随机明暗用 `colour` 实例属性，`sway1_loop`／`sway2_loop` 随机循环并随机起始帧，随机明暗、缩放 1.1，`MakeWaterObstaclePhysics` 半径 0.8、高 2，物理半径覆盖 2.35，小地图 `oceantree_tall.png`（优先级 -1），雪覆盖用 `MakeSnowCovered`，`tree_bud1`～`7` 图层按 `buds_used` 显示。`OceanTreeInstance` 持有 `burnable`（燃烧 45 秒、fx 5 级）、`propagator`（medium）、`inspectable`、`workable`（CHOP，5／10／15）、`lootdropper`（1／2／3 个 `log`）、`growable`（3 阶段循环）、`simplemagicgrower`、`timer`、`hauntable`，`waterphysics`（反弹系数 0.75）、占位的 `lunarhailbuildup` 和只管理标签的 `waxable`。`c_spawn("oceantree")` 无额外参数，随机 1～3 阶段，没有 `c_give`；`c_save()` 保存 ID、位置、`growable` 和 `oceantree`（`no_grow`、`buds`、`buds_used`、`supertall_growth_progress`）。未移植：砍伐与倒下（`oceantree_falling`）、树桩、燃烧与烧毁、生长过渡动画、休眠时移除／唤醒时补回燃烧组件、船撞、树果 `oceantreenut` 掉落、催长液与 `oceantree_pillar`、水波纹与根部阴影子实体 `oceantree_ripples_*`／`oceantree_roots_*`、陆地上换成半径 0.25 的普通障碍、检查状态、声音。美术由 `import-rocks.py` 镜像，并审计三个阶段 bank 的全部源码动画。
- `watertreePillarPrefabs`（`watertree_pillar.ts`）：水中木柱 `watertree_pillar` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `oceantree_pillar`、build `oceantree_pillar_build1`，经 `AnimState.AddOverrideBuild` 叠加 `oceantree_pillar_build2`，`idle` 循环 billboard（树冠帧超过 4096 像素的实例化图集，故不走 `instancedAnimations`），`MakeWaterObstaclePhysics` 半径 4、高 2，小地图 `oceantree_pillar.png`，标签 `blocker`、`cocoon_home`、`shadecanopy`、`ignorewalkableplatforms`、`inspectable`。`WatertreePillarInstance` 持有 `childspawner`（`grassgator`，最多 1 个，再生 120 秒、释放 30 秒）、`timer`、`playerprox`（28／29）、`inspectable`，`waterphysics`（反弹系数 0.75）、`distancefade`（`Setup(15, 25)`）和占位的 `canopyshadows`、`canopylightrays`、`worldsettingstimer`、`lightningblocker`。`c_spawn("watertree_pillar")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `watertreePillar`（`num_oceantreenuts`、`last_ram_time`、`cocoons_to_regrow`、`childspawner.childreninside`、`timer`）。撞击掉落、闪电、萤火虫、藤茧再生、`grassgator` 生成、玩家进出树冠和 `watertree_pillar_ripples`／`_roots` 子实体未移植。美术由 `import-rocks.py` 镜像并审计 `idle`、`root_ripple`、`root_shadow`。
- `oceanTreePillarPrefabs`（`oceantree_pillar.ts`）：小水中木柱 `oceantree_pillar` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `oceantree_pillar_small`、build `oceantree_pillar_small_build1`，经 `AnimState.AddOverrideBuild` 叠加 `oceantree_pillar_small_build2`，`idle` 循环 billboard（与 `watertree_pillar` 一样不走 `instancedAnimations`），`MakeWaterObstaclePhysics` 半径 1.5、高 2，小地图 `oceantree_pillar_small.png`，标签 `blocker`、`shadecanopysmall`、`event_trigger`、`ignorewalkableplatforms`、`CHOP_workable`、`inspectable`、`canlight`。`OceanTreePillarInstance` 持有 `lootdropper`（4 个 `log`、3 个 `twigs`）、`playerprox`（22／23）、`workable`（CHOP，25）、`inspectable`、`burnable`（燃烧 30 秒、fx 6 级）、`propagator`（medium），`waterphysics`（反弹系数 0.75）、`distancefade`（`Setup(15, 25)`）和占位的 `canopyshadows`、`lightningblocker`。`c_spawn("oceantree_pillar")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `oceantreePillar`（`droppedvines`）。未移植：`sproutfn`（`OnSprout`）、砍伐与倒下、燃烧、船撞、闪电掉落、`startvines` 藤蔓生成、`OnRemoveEntity`、玩家进出树冠、`_hascanopy`、声音。`fn` 生成 `oceantree_pillar_ripples`（`root_ripple` 循环，`SetOceanBlendParams(0.6)` 按海洋颜色染色）和 `oceantree_pillar_roots`（`root_shadow` 播一次；`LAYER_WIP_BELOW_OCEAN` + `UNDERWATER` 对应 `setLayer('background')` + `setMeshOrder(-1.755)`，排在海洋底色与海面之间），二者标签 `FX`、`NOCLICK`，`persists = false`，经 `entityParent` 挂到柱子上、随柱子移除；`c_spawn("oceantree_pillar_ripples")`／`c_spawn("oceantree_pillar_roots")` 单独生成，不入档，没有 `c_give`。`oceantree_pillar_leaves`（`FX`、`NOCLICK`，`leaf_fall_ground` 播一次，`persists = false`）只由未移植的 `chop_down_tree` 生成，可 `c_spawn`，不入档，没有 `c_give`；`animover` 移除、水面改播 `leaf_fall_water` 及声音未移植。美术由 `import-rocks.py` 镜像并审计源码播放的全部 clip。
- `atriumFencePrefabs`（`atrium_fence.ts`）：`c_spawn("atrium_fence")` 在鼠标位置生成中庭尖刺栅栏，无额外参数，`c_give` 会拒绝。初始播放一次 `shrunk`，形状在 1～5 中随机选取。`c_save()` 保留 ID、位置与 `fenceid`，读档后从收起重新按距离和中庭供电状态升降。供电时升起并切换到对应形状的 `idle*_active`，断电后距可见玩家不足 7 DST 单位时收起，8 DST 单位内保持收起。两种升降都使用 Lua 的非循环队列和碰撞掩码，并播放一次对应音效。
- `atriumOvergrowthPrefabs`（`atrium_overgrowth.ts`）：中庭雕文 `atrium_overgrowth` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `atrium_overgrowth`，`idle` 播一次（不循环），`MakeObstaclePhysics` 半径 1.5，小地图 `atrium_overgrowth.png`，标签 `ancient_text`、`blocker`、`sanityaura`、`inspectable`。`AtriumOvergrowthInstance` 持有 `sanityaura`（`aura = -SANITYAURA_SUPERHUGE`）、`inspectable`，以及只有构造签名的 `roseinspectable`；`OnSave`／`OnLoad` 为模块顶层的 `rune_onsave`／`rune_onload`，读档时按源把模块级 `_storyprogress` 抬到读到的最大值。`c_spawn("atrium_overgrowth")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `atriumOvergrowth`（`storyprogress`）。未移植：`rune_getstatus`／`rune_getdescription`（因此不会调用 `rune_AdvanceStory`）、`MakeRoseTarget_CreateFuel_IncreasedHorror` 的 `SetOnResidueActivated`／`SetForcedInduceCooldownOnActivate`、`SanityAura:GetAura`、声音、已弃用的 `atrium_idol`。美术由 `import-rocks.py` 镜像并审计 `idle`。
- 大理石雕像 `statue_marble`（随机 1～4 型）、`statue_marble_muse`（悲剧，1 型）、`statue_marble_pawn`（卒子，4 型），麦斯威尔雕像 `statuemaxwell` 和骑士雕像 `sculpture_knightbody` 由录制 schema 提供美术、配置和回调签名，用 `c_spawn("<ID>")` 在鼠标位置生成；它们只有世界形态，`c_give` 会被拒绝。大理石雕像开采 10 次，按剩余工作量换 `full`／`med`／`low`，挖完掉大理石。麦斯威尔雕像生成后下一帧有一半几率长藤蔓，其中一半再被预先挖掉 1～8 次。骑士雕像覆盖时挖 6 次露出（掉大理石），用 `sculpture_knighthead` 修复后满月或新月夜会挣扎，挣扎中被挖会复活。`c_save()` 保存位置、`typeid`、藤蔓标记和工作量。骑士头、骑士／暗影骑士和棋子解锁（`chessunlocks`，风滚草据此掉草图）尚未移植，因此相应的掉落和生成会跳过。
- 月兽石像 `gargoyle_houndatk`、`gargoyle_hounddeath`（月犬）和 `gargoyle_werepigatk`、`gargoyle_werepigdeath`、`gargoyle_werepighowl`（月台疯猪）用 `c_spawn("<ID>")` 在鼠标位置生成，无额外参数；它们只有世界形态，`c_give` 会被拒绝。开采 4 次，剩余工作量 2 及以下换残破姿态，挖完掉 1～2 个 `moonrocknugget`。月台充能结束时，月犬和月台疯猪变成石像，疯猪的名字保留；再次充能时，30 单位内剩余工作量高于 2 的石像挣扎 2～3 次后变回原来的生物并记住该月台（`death` 姿态的会立刻死亡），残破的直接碎掉并掉 `monstermeat` 或 `meat`／`pigskin`。`c_save()` 保留 ID、位置、朝向、工作量和名字；正在石化或挣扎时不存档这一过程，与原版相同。特效 `gargoyle_*_fx` 不入档。默认 `Cluster_1` 的 Master 和 Caves 都没有石像。
- 化石碎片 `fossil_piece` 和化石堆 `fossil_stalker` 由录制 schema 提供美术、配置和回调签名。`c_spawn("fossil_piece")` 与 `c_spawn("fossil_stalker")` 在鼠标位置生成。`c_give("fossil_piece", 8)` 给 8 碎片，每堆最多 40；`c_give("fossil_stalker")` 会被拒绝。碎片可部署成化石堆，追加碎片可组装到 8 份，锤击按当前尺寸返还碎片。`c_save()` 保存地面和库存碎片的类型，以及化石堆的位置、尺寸、形态和工作量。暗影心房交互和复活留在本次静态移植范围之外。
- `atriumRubblePrefabs`（`atrium_rubble.ts`）：中庭碎石 `atrium_rubble` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册，配置全部来自 `generated/atrium_rubble.schema.ts`（`pnpm extract:lua --prefab atrium_rubble`）；bank／build `atrium_rubble`，构造先播 `idle1`，再按 `SetAnimId(inst, math.random(2))` 改播 `idle1`／`idle2`（都不循环），`MakeObstaclePhysics` 半径 0.5，小地图 `atrium_rubble.png`，标签 `blocker`、`inspectable`。`AtriumRubbleInstance` 持有 `inspectable`（`getstatus` 按模块级 `_storyprogress` 轮流分配 `LINE_1`～`LINE_5` 并记在 `storyprogress`）、`hauntable`（冷却 3 秒，作祟返回 false），以及只有构造签名的 `roseinspectable`；`OnSave`／`OnLoad` 保存并恢复 `animid` 与 `storyprogress`。`c_spawn("atrium_rubble")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `atriumRubble`（`animid`、`storyprogress`）。未移植：`MakeRoseTarget_CreateFuel_IncreasedHorror` 的 `SetOnResidueActivated`／`SetForcedInduceCooldownOnActivate`、图鉴字段的 UI。美术由 `import-rocks.py` 镜像并审计 `idle1`、`idle2`。
- `archivePropsPrefabs`（`archive_props.ts`）：档案馆静态物件（`archive_moon_statue`、`archive_rune_statue`、`archive_portal` 及其不入档的 `archive_portal_shadow` 阴影子实体、`archive_switch_base`、`archive_switch_pad`、`archive_ambient_sfx`、`rubble1`、`rubble2`）的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；月亮雕像的采矿回调、符文雕像的故事进度和存档字段 `archiveProp` 写在各自实例上。`c_spawn` 的 ID 与语法不变，均无 `c_give`；`rubble1`／`rubble2` 按源在下一游戏帧自我移除。
- `caveExitPrefabs`（`cave_exit.ts`）：洞穴出口的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`worldmigrator` 和迁移事件对应的动画回调写在 `CaveExitInstance` 上，分片连接由应用层注入。`c_spawn("cave_exit")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `worldmigrator` 的 `id`／`receivedPortal`（`c_spawn` 的新出口没有 portal id，不能接收迁移）。
- `cavelightPrefabs`（`cavelight.ts`）与 `cavelightmoonPrefabs`（`cavelightmoon.ts`）：洞穴天坑光柱 `cavelight`、`cavelight_small`、`cavelight_tiny`、`cavelight_atrium` 和月光光柱 `cavelightmoon`、`cavelightmoon_small`、`cavelightmoon_tiny` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；灯光与贴图颜色随洞穴昼夜和满月渐变，`cavelight` 夜间熄灭，两种窄月光光柱白天熄灭。标签 `sinkhole` 供 HUD 的洞穴时钟判断是否打开，`daylight` 让光柱内的作物生长。均可用 `c_spawn("<ID>")` 在鼠标位置生成，无额外参数，没有 `c_give`；`c_save()` 只保存 ID 和位置。蝙蝠进出（`hideout`）、月光光柱的 `molebat` 生成、环境声 `forest_spot` 和 `charliecutscene` 未移植。
- `bulbPlantPrefabs`（`bulb_plant.ts`）：`flower_cave`、`flower_cave_double`、`flower_cave_triple` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`BulbPlantInstance` 持有 LightWatcher 灯光循环、`pickable` 回调和存档字段 `bulbPlant`，`flower_cave` 的 single／springy 由实例按 plantname 用 `AnimState.SetBank`／`SetBuild` 声明（构造和读档时）。三个 ID 均可 `c_spawn`，没有 `c_give`。
- `marbleShrubPrefabs`（`marbleshrub.ts`）：`marbleshrub` 及 `marbleshrub_short`／`_normal`／`_tall` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；ID 只决定初始成长阶段，按源 `SetPrefabName("marbleshrub")` 都保存为 `marbleshrub`。`MarbleShrubInstance` 持有成长、采矿、掉落和 `marbleShrub` 存档字段；`marblebean_sapling` 通过全局 `SpawnPrefab("marbleshrub_short")` 后调用 `growfromseed()` 长成灌木。四个 ID 均可 `c_spawn`，没有 `c_give`。
- `marbleBeanSaplingPrefabs`（`marblebean_sapling.ts`）：大理石豆苗 `marblebean_sapling` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`grow` 计时器按与石果萌芽相同的方式存为 `saplingTimer`，到期后生成 `marbleshrub_short` 并调用 `growfromseed()`。`c_spawn("marblebean_sapling")` 无额外参数，没有 `c_give`；种子 `marblebean` 部署时经 `SpawnPrefab` 生成。
- `caveHolePrefabs` 注册洞穴破洞和其表面子实体。`c_spawn("cave_hole")` 的新洞在下一个游戏时刻按 Lua 掉落表生成一份战利品。`c_save()` 保存掉落许可和洞内物品的引用，读档后恢复引用。
- `skeletonPrefabs`（`skeleton.ts`）：`skeleton`、`skeleton_player`、`skeleton_notplayer`、`skeleton_notplayer_1`、`skeleton_notplayer_2` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；玩家骷髅的死亡描述由 `SkeletonInstance.SetSkeletonDescription`（Lua `Player_SetSkeletonDescription`）写在实例上，并随 `skeleton` 存档字段保存。均可 `c_spawn`，无 `c_give`。
- `hotspringPrefabs`（`hotspring.ts`）：温泉的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置、clip 和声音路径取自录制的 `generated/hotspring.schema.ts`。投入沐浴球后发光；月圆之夜（`isfullmoon`）沐浴中的温泉结成玻璃，可用镐开采 6 次，掉 5 个 `moonglass`，另有 20% 概率掉一颗 `bluegem` 或 `redgem`；采空后在下一次月相变化后 0.25～1.25 秒重新注满。结晶或采空时不能取水。`c_save()` 保存 `delay_refill`／`glassed`／`isbathbombed`／`empty` 之一和 `workable.workleft`；待注满的温泉读档后直接注满。蒸汽 `crater_steam_fx1`～`4`、`slow_steam_fx1`～`5` 是 `world_fx` 的 fx.lua 条目。`world_fx` 的单次特效只播 clip，`instancedAnimations: 'all'` 由共享批次绘制（`multColour` 的着色和透明度随批次保留）；隐藏图层的 `sand_puff_large_front`／`_back` 帧属于实体自己，仍由各自的 sprite 绘制。`c_spawn("hotspring")`，无 `c_give`；泡澡（SOAKIN）分支未移植。
- `caveEntrancePrefabs`（`cave_entrance.ts`）：`cave_entrance`、`cave_entrance_open` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`CaveEntranceInstance` 持有封闭入口的 `workable`／`lootdropper`，两者都有 `worldmigrator`（封闭入口禁用）；开采完成或有玩家从对应出口到达（`migration_activate_other`）时经全局 `SpawnPrefab` 在原地生成开放入口，复制 portal id 后移除自身。`c_save()` 保存 `worldmigrator` 的 `id`／`receivedPortal`。开放入口以非平铺的背景层 ground order 绘制。均可 `c_spawn`，无 `c_give`；蝙蝠 `childspawner`、`cave_entrance_ruins` 未移植。
- `lavaPondPrefabs`（`lava_pond.ts`）：`lava_pond` 与 `lava_pond_rock`、`lava_pond_rock2`～`7` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`LavaPondInstance` 持有 `heater`（500）、光照和 `DoTaskInTime(0, SpawnRocks)`，随池生成的焦岩不入档，布局随 `lavaPond.rocks` 保存。均可 `c_spawn`，无 `c_give`；挂有 `cooker` 组件；碰撞点燃、propagator 与龙蝇音乐未移植；龙蝇的 brain 按标签 `lava` 找它吐熔岩虫。
- `molehillPrefabs`（`molehill.ts`）：鼹鼠丘 `molehill` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`MolehillInstance` 持有 50 格 `inventory`、单子代 `spawner`、1 次 DIG 的 `workable`、`dig_up` 掉落和 `AdoptChild`，存档字段仍为 `molehill`（`items`、`child`／`childid`／`startdelay`）。应用层用 `createMoleHabitat` 构造鼹鼠共享的世界：`MAKEMOLEHILL` 经全局 `SpawnPrefab("molehill")` 建丘，读档时在外的子代由 `spawner` 的 `LoadPostPass` 按 `childid` 从同一次读档恢复的实体认领；`mole_move_fx` 是 `world_fx` 的 fx.lua 条目。`c_spawn("molehill")` 无额外参数，没有 `c_give`；hauntable、inspectable 未移植。
- `beeQueenHivePrefabs`（`beequeenhivegrown.ts`）：长成的蜂后蜂巢 `beequeenhivegrown` 的 `PrefabEntityDefinition`，配置和回调签名来自 `generated/beequeenhivegrown.schema.ts`，由应用层的 `PrefabEntityManager` 注册。`BeeQueenHiveInstance` 有 16 次 HAMMER 的 `workable`（`savestate`）和 `timer` 组件的 `hiveregen`；`OnWorked` 播放锤击声和 `honey_splash`，活着的玩家锤击时按剩余工作量掷出 `honey`／`honeycomb`，蜂蜜层级用 `honey0`～`honey3` 图层显示，`OnLoad` 按源 `RefreshHoneyState` 刷新。`c_spawn("beequeenhivegrown")` 无额外参数，没有 `c_give`。剩余工作量低于 12 时，每次锤击按 `min(.8, 1 - 剩余/12)` 的概率召出 `beequeen`：蜂巢消失，蜂后以 `emerge` 登场并锁定锤击者（`DoSpawnQueen`）。
- 同一文件的 `beequeenhive` 是蜂巢长出来的洞（`BeeQueenHiveBaseInstance`，配置来自 `generated/beequeenhive.schema.ts`）：初次生成 10 秒后长出蜂巢，蜂巢在场时基座隐藏、无碰撞；蜂巢或蜂后离开后 10 秒长出只剩 1 次工作量的小蜂巢；蜂后被击杀后分三段共 9600 秒重新长大。基座与蜂巢、蜂后的关系由 `entitytracker` 入档，读档后在 `OnLoadPostPass` 恢复。`c_spawn("beequeenhive")` 无额外参数，没有 `c_give`。
- `ruinsRelicPrefabs`（`ruinsrelic.ts`）：`ruinsrelic.lua` 的复制品 table/chair、`smashables.lua` 六种天然遗迹和 `ruins_rubble_table/chair/vase` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`RuinsRelicInstance` 持有锤击、碎石／修复、health 与皮肤，`OnLoad` 按源 `OnPreLoad` → health 顺序恢复，存档字段仍为 `ruinsRelic`和 `health`（`current`／`maximum`）。复制品 vase/chipbowl/bowl/plate 是物品，由 `itemPrefabs.ts` 注册，经 `configureRuinsRelicItem` 配置，另可 `c_give`。15 个 ID 均可 `c_spawn`；`ruinsrelic_chair` 支持 `ruinsrelic_chair_tesla`、`ruinsrelic_chair_toilet` 皮肤。
- `nightmareGrowthPrefabs`（`nightmaregrowth.ts`）：`nightmaregrowth` 与 `nightmaregrowth_crack` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`NightmareGrowthInstance` 持有 `ancient_text` 标签、`MakeObstaclePhysics(1.1)`、小地图图标和 `DoTaskInTime(0, SpawnCrack)`，裂纹经全局 `SpawnPrefab` 生成为不入档的 `entityParent` 子实体（背景层平铺，FX/NOCLICK/DECOR），随本体移除；裂纹角度以度存为 `nightmareGrowth.crackRotation`，读出的碑文行号存为 `nightmareGrowth.storyprogress`。SpawnCrack 摧毁 4 DST 单位内可工作的 structure／tree／boulder；`sanityaura` 为负的 SANITYAURA_SUPERHUGE；只有装备 `ancient_reader` 的观察者能读到碑文。`c_spawn("nightmaregrowth")` 无额外参数，没有 `c_give`；调用 `growfn` 的生成器 prefab 未移植。
- `rockPrefabs`、`moonglassRockPrefabs`、`petrifiedTreePrefabs`（`rocks.ts`）、`caveinBoulderPrefabs`（`cavein_boulder.ts`）、`moonrockseedPrefabs`（`moonrockseed.ts`）：`rock1`、`rock2`、`rock_flintless`、`rock_flintless_med`、`rock_flintless_low`、`rock_moon`、`rock_moon_shell`、`moonglass_rock`、`rock_petrified_tree` 及其 `_short`／`_med`／`_tall`／`_old` 生成形态、`cavein_boulder`、`moonrockseed` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册。`RockInstance` 即 `baserock_fn`（MINE 工作量、`OnWork`、掉落表、明暗、积雪符号），月亮玻璃岩的 `set_moonglass_type` 按 `rock_type` 用 `AnimState.SetBank`／`SetBuild` 选四套 bank 与 build 之一。`rock_moon_shell` 开采完成后经全局 `SpawnPrefab` 生成 `moonrockseed`，不再入档，2 秒后按游戏时间逐帧侵蚀 1 秒再移除。`rock_petrified_tree` 保存 `treeSize`（1～4）与月雹积层，读档按尺寸重设 bank／build、掉落表、工作量与胶囊碰撞；同文件的 13 个 Prefab 共用 `baserock_fn`，运行数据来自 `generated/rock1.schema.ts`（共享掉落表也由该录制带出）。`cavein_boulder` 的外形编号与 raised／formed 存为 `caveinBoulder`，搬运、下落与组合未移植；`moonrockseed` 仅为静态美术。均可 `c_spawn`（无额外参数），无 `c_give`。
- `flowerPrefabs`（`flower.ts`）：`flower`、`flower_rose`、`planted_flower` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`FlowerInstance` 持有 `pickable`、`MakeSmallBurnable`／`MakeSmallPropagator`（烧完经 `DefaultBurntFn` 生成灰烬）与 `SetRayTestOnBB`，三者都以 `flower` 存档。均可 `c_spawn`，无 `c_give`；蝴蝶按 `flower` 标签查找它们。
- `tumbleweedPrefabs`（`tumbleweed.ts`）：`tumbleweed` 与 `tumbleweedbreakfx` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`TumbleweedInstance` 持有 `blowinwind`／`locomotor`、地面检查与长动作重启任务，经 `StartUpdatingComponent` 在物理步进后跟随刚体并更新风速，采摘时经全局 `SpawnPrefab` 生成 `tumbleweedbreakfx`（只播 `break`，`instancedAnimations: 'all'` 由共享批次绘制）。`c_spawn("tumbleweed")`，无 `c_give`；燃烧、音效与作祟未移植。
- `berniePrefabs`（`bernie.ts`）：`bernie_active`、`bernie_big` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册。地上的 `bernie_inactive` 物品在醒着时按 `tryreanimate` 每秒寻找 16 单位内理智疯狂、可见的玩家，经全局 `SpawnPrefab` 生成 `bernie_active`（皮肤加 `_active`）后移除自身。三种形态转换保留位置和朝向。休眠停止唤醒与脑更新任务，唤醒后按游戏时间继续。`BernieInstance` 持有 health、`SGbernie`／`SGberniebig`（`activate`→`idle_nodir`→`idle`、`deactivate`）、在游戏时间上计时的 AnimState，以及 `BernieBrain`／`BernieBigBrain`：带 `bernieowner` 标签的疯狂玩家在 8 单位内时变大（`leader.bigbernies` 记录领队，休眠或移除时释放占用），没有疯狂玩家时坐下并经注入的 `spawnInactive` 变回物品（去掉皮肤后缀）。health 存为 `health`（`current`／`maximum`），读档的 `bernie_big` 直接进入 `idle`。`c_spawn("bernie_active")`、`c_spawn("bernie_big")` 无额外参数，物品仍为 `c_give("bernie_inactive")`；跟随、战斗、嘲讽、拾取替换、燃料与腐坏、技能树、音效未移植。
- `itemPrefabs`（`itemPrefabs.ts`）：每个库存物品与地面展示美术的 `PrefabEntityDefinition<ItemEntity>`，由应用层的 `PrefabEntityManager` 注册，库存的物品注册表经它 SpawnPrefab。物品在世界中各自以 prefab ID 存档（`world.entities.<prefab>[]`，记录含 `stack`，火把／提灯／留声机另有 `torch`／`lantern`／`phonograph`），不再使用 `ground_item` 分组；被持有的物品（包括地上背包里的物品）处于 limbo，由持有者保存。`c_spawn` 与 `c_give` 支持的 ID 与语法不变；`c_spawn` 按源 `SpawnPrefab` 生成而不经过丢弃，所以 `c_spawn("lantern")` 的提灯为关闭状态（只有 `ondropped` 会打开），需对它执行 TURNON 或丢弃一次。
- `pinecone_sapling`（`planted_tree.lua` 的 `sapling_fn`）支持 `c_spawn("pinecone_sapling")`，无额外参数，`c_give("pinecone_sapling")` 会拒绝世界实体。`c_give("pinecone", 3)` 入栏三枚松果，光标持有时左键地面丢整堆、右键在合法位置种下一枚。幼苗从 schema 读取 bank/build、非循环 `idle_planted`、DIG 工作量、掉落和生长预设，150～300 秒后长成 `evergreen_short`，挖掘掉落一根树枝。`c_save()` 保存实体 ID、位置和 `saplingTimer.timers.grow`。
- `archiveCentipedeHuskPrefabs`（`archive_centipede.ts`）：档案馆蜈蚣残骸 `archive_centipede_husk` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`ArchiveCentipedeHuskInstance` 持有 health（每秒回复 1 点）、`OnHealthDelta`／`OnAttacked` 的分段动画、`idle2task` 和 lootdropper／inspectable／combat／hauntable，`OnSave`／`OnLoad` 按 `health`（`current`／`maximum`）存取，读档时 `ForceUpdateHUD` 不切换动画。`c_spawn("archive_centipede_husk")` 无额外参数，没有 `c_give`；活体 `archive_centipede` 与 `possess` 复活未移植。
- `chesspiecePrefabs`（`chesspieces.ts`）：大理石信天翁雕像 `chesspiece_malbatross_marble` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`ChesspieceInstance` 持有 `workable`（锤 1 次）、`lootdropper`（`marble`）、`heavyobstaclephysics` 等组件，存档写 `chesspiece.materialid`，`submersible` 组件自存 `force_no_repositioning`。`c_spawn`，无 `c_give`；其他雕像、材质与月相变形未移植。
- `moonTreePrefabs`、`evergreenPrefabs`、`deciduousPrefabs`、`mushtreePrefabs`：月树与幼苗、常青树、桦树、蘑菇树（含 `_stump` 与烧毁特效）的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；不生成森林
- 稀疏常青树 `evergreen_sparse` 共用常青树的动画 bank，使用 `evergreen_new_2.zip`、灰度染色和 `evergreen_lumpy.png`。小／中／大阶段砍倒掉落 1／2／3 根原木，老树砍倒和烧毁后均无松果。树桩和烧毁树的腐朽计时随 `c_save()` 保存。`c_spawn("evergreen_sparse")` 随机生成小／中／大阶段，`c_spawn("evergreen_sparse_short")`、`_normal`、`_tall` 固定阶段，均以 `evergreen_sparse` 入档。世界树形态没有 `c_give`。
- `torch.ts`：`torch.lua` 的回调按源注册在实例的组件上（`configureTorchEntity` 对应 `fn()`）：`burnable:SetOnExtinguishFn(OnExtinguish)`、`fueled:SetSectionCallback(onfuelchange)`、`inventoryitem:SetOnPutInInventoryFn(OnPutInInventory)`，`equippable` 的 `onequip`／`onunequip` 经 `createTorchHandLifecycle` 接入；`inst.fires`、声音任务、`_owner`、`_fuelratemult` 和 `SetFuelRateMult` 都在 `TorchEntity`（`ItemEntity` 子类，经 `registerItemEntityClass` 注册）上。燃烧状态即 `burnable:IsBurning()`。
- `@dontstarve-web/animation/residentSprite` 的 `ResidentSprite`：固定实体的 visual 驻留封装，保留根节点与动画请求；`ResidentEntity` 记录稳定的身份和脚点。常青树、桦树、月树和蘑菇树通过 `PrefabInstance` + `PrefabDisplay` 与 `watchTileActivity()` 加载／释放 visual，不重建实体或 Workable。
- `cookPotPrefabs`（`cook_pot.ts`）、`bookstationPrefabs`（`bookstation.ts`）：烹饪锅与书架的 `PrefabEntityDefinition`，和其他建筑一样由应用层的 `PrefabEntityManager` 注册，placer 为 `COOK_POT_PLACER`／`BOOKSTATION_PLACER`
- `wallPrefabs`（`walls.ts`）：`prefabs/walls.lua` `MakeWallType` 的 9 种墙（石、档案馆石、木、草、铥、档案馆铥、月岩、绝望石、废料）的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`wall_*_item` 与 `fence_item` 拿到光标上后吸附到墙格，右键发起 `DEPLOY`。命中帧由 `deployable` 复检落点，`ondeploywall` 生成带关联皮肤的实体并消耗一件。数值、clip、皮肤与标签取自 `generated/walls.schema.ts`。受损的墙可用同材料的墙物品修复（`REPAIR`），木墙与草墙可燃；存档为 `health`（`current`／`maximum`），皮肤在记录的 `skinname`。`c_give` 只接受 `wall_*_item`（`wall_stone_2_item`、`wall_ruins_2_item` 不在物品目录中，不能入栏）。`c_spawn("wall_*")` 与 `wall_*_item` 别名都在鼠标所指的墙格生成建成墙。

火把的 `onequip` 点燃并在持有者的 `swap_object` 上生成 torchfire 与 `AttachLightTo(owner)` 的光源，`onunequip` 移除它们并熄灭；被外部熄灭时，持有中的火把保留 `inst.fires`，与源码一致。`OnPutInInventory` 恢复闲置状态并停止火焰，保留 fuel；`OnExtinguish` 只处理未持有且未耗尽的地面火把并按源弹起（`inventoryphysics.Launch`）；`IgniteTossed` 在实例自己的 `swap_torch` 上生成 torchfire 与光源。`torchPrefabs()` 只负责地面 prefab 的存读档：`OnSave` 只在未处于 limbo 且燃烧时写 `torch.lit`，读档时按源 `OnLoad` 播放 `land` 并 `IgniteTossed`。声音通过共享 `PlaySound()` / `PreloadSounds()` 播放，地面声音在拾取或移除时释放，玩家拥有的一次性音效允许自然播放结束。地面 lit 状态及 fuel 可保存和恢复，换肤保持状态，恢复不重播点燃声。

烹饪锅 `cookpot` 按 `cookpot.lua` 的 scaffold 实现（`cook_pot.ts`），clip、声音、灯光、物理半径、标签、皮肤和敲击次数取自
`generated/cookpot.schema.ts`，回调用其中的生成签名。默认停在 `idle_empty`，放置时播放 `place` 后回到 `idle_empty`。
烹饪时亮灯并播放 `cooking_loop` 和 `cookingpot_rattle`，完成后 `SetProductSymbol` 按配方的 build、符号和 `potlevel` 显示产物。
易腐的产物在锅里继续腐坏：初始新鲜度是食材损失的一半，到期后变成 `spoiled_food`；收获时按剩余时间设置新鲜度，厨师本人收获时推送
`learncookbookrecipe`。敲毁时产物弹出锅外，烧毁时按 `StopCooking("fire")` 生成产物。检查状态、作祟（`HAUNT_TINY`）、积雪和月雹
（工作量 2）、燃烧与引燃都已接入。存档由 `GetPersistData` 写 `stewer.lua` 的 `OnSave` 形状：`product`、`done`、`product_spoilage`、
`spoiltime`、`remainingtime`、`ingredient_prefabs`、`chef_id`（没有玩家点火时为 `false`），以及 `lunarhailbuildup`；收获后的锅只留
`ingredient_prefabs`／`chef_id`，读档时忽略。未移植：`archive_cookpot`、模组食谱（`IsModCookingProduct`）和
`preparednonfoods.lua` 的 `batnosehat`。
应用已接入制作放置、`c_spawn("cookpot")` 和存档恢复；支持 8 个皮肤 ID。靠近后点击锅会播放
`cooking_pre_loop`，面板的动画原点位于 HUD 中心右侧 200 个 UI 单位，随 HUD 比例缩放。面板内有 4 个竖向的
`PreparedFoodSlot`，每格最多 1 个物品，背景取自 `images/hud2.xml` 的 `preparedfood_slot.tex`。再次点击或走远会关闭
面板并回到 `idle_empty`；槽位内容随存档保存和恢复。面板的烹饪按钮经
`PlaceableBuildingPlacement.performContainerAction()` 对打开的实体执行 `ACTIONS.COOK`。

冰箱 `icebox`（`icebox.ts`）按 `icebox.lua` 组装，数据来自 `generated/icebox.schema.ts`。`c_spawn("icebox")` 在鼠标位置生成空冰箱，无额外参数；
`c_give("icebox")` 被拒绝。`c_save()` 保存位置、皮肤（`icebox_advent`、`_coffin`、`_crystal`、`_kitchen`、`_porcelain`、`_victorian`）、
`container.items`（9 格）和 `lunarhailbuildup`。槽位按 `params.icebox.itemtestfn` 读物品标签。冷气皮肤打开后播放 `icebox_frost_fx.ts` 的特效直到关闭，
`icebox_coffin` 每 1.3 秒最多放出一次蝙蝠（`icebox_coffin_bat_fx.ts`）；这些特效不存档。
冰箱接受的食物（肉类、菌盖、种子、花瓣、蜂蜜等）由各自 Lua 文件的同名模块组装，都支持 `c_give`，例如 `c_give("blue_cap", 5)`；`petals_evil`、`seeds_cooked` 也支持 `c_spawn`。鸟蛋、蛙腿、象鼻和月亮蘑菇可以烤成 `bird_egg_cooked`、`froglegs_cooked`、`trunk_cooked`、`moon_cap_cooked`；这些熟食及 `froglegs`、`trunk_summer`、`trunk_winter`、`moon_cap` 都支持 `c_give` 和 `c_spawn`，例如 `c_spawn("trunk_cooked")`。连吃两个 `moon_cap` 会昏倒，`moon_cap_cooked` 清除昏沉。

锅煮料理由 `preparedfoods.ts` 组装，都支持 `c_give` 和 `c_spawn`，包括沃利的 `voltgoatjelly`（攻击带电）和 `frogfishbowl`（保持干燥）。每种料理另有四种调味版，ID 为 `<料理>_spice_garlic`（减伤）、`_spice_sugar`（工作效率）、`_spice_chili`（攻击加成并升温）、`_spice_salt`（生命恢复 +25%），例如 `c_give("meatballs_spice_chili", 3)`、`c_spawn("voltgoatjelly_spice_garlic")`。

盐盒 `saltbox`（`saltbox.ts`）按 `saltbox.lua` 组装，数据来自 `generated/saltbox.schema.ts`。`c_spawn("saltbox")` 在鼠标位置生成空盐盒，无额外参数；
`c_give("saltbox")` 被拒绝。`c_save()` 保存位置、皮肤（`saltbox_kitchen`、`_nautical`、`_shaker`、`_victorian`）、`container.items`（9 格）和
`lunarhailbuildup`（工作量上限 2）。槽位只收可烹饪的易腐生食、鸟蛋和腐烂食物（`isSaltBoxItem`），里面的食物按 0.25 倍速度腐坏。开合播放
`open`／`close` 及各自的声音；锤 1 次掉出全部物品并合上，锤 2 次拆除。盐盒没有碰撞体，不会燃烧，作祟无效果。

帐篷 `tent`（`tent.ts`）按 `tent.lua` 组装，数据来自 `generated/tent.schema.ts`。`c_spawn("tent")` 在鼠标位置生成满耐久的帐篷，无额外参数；
`c_give("tent")` 被拒绝。`c_save()` 保存位置、皮肤（`tent_an`、`_ancient`、`_beach`、`_chess`、`_circus`、`_kid`、`_leaf`、`_spider`）、
`finiteuses.uses`（1～15）、`building.burnt` 和 `lunarhailbuildup`，睡眠者不入档。夜间睡觉每秒回复 2 点生命、扣 1 点饥饿，并按 1／秒干燥；
醒来扣 1 次耐久并把循环 `idle` 排到 `sleep_loop` 之后；最后一次用完时播 `destroy`，播完移除。被点燃时叫醒睡眠者，烧毁后循环 `burnt` 并移除
`sleepingbag`。锤 4 次拆除。`temperaturetick` 每秒把体温低于 40 度的玩家升高 1 度。

玩家的体温由 `temperature` 组件（`packages/componets/src/temperature.ts`）按 `temperature.lua` 每帧更新，初始 35 度，随 `stats.temperature`
保存。低于 0 度每秒扣 1.25 点生命（死因 `cold`），高于 70 度同样（`hot`）；低于 5 度或高于 60 度时待机动作换成发抖或擦汗。热源是 10 单位内带
`HASHEATER` 的实体：营火和火坑的 `campfirefire`（70～115）、燃烧物的 `fire`（30～240）、龙鳞火炉、岩浆池、温泉、矮星和暖石；暖石放在物品栏、
背包或拿在手上时按 2.1 倍生效。冬帽、牛角帽等帽子、虚空布伞、伍迪的胡子和变身形态提供隔热，冰帽和西瓜帽降温。鬼魂的体温固定在 35 度。
屏幕边缘的冰霜（低于 5、0、-5、-10 度）和热浪（高于 65、70、75、80 度）各分四级，每升一级播放一次声音，见 `packages/widget` 的 `IceOver`、`HeatOver`。
没有角色台词；食物的温度、树荫（`sheltered`）未移植。

遮阳篷 `siestahut`（同在 `tent.ts`，数据来自 `generated/siestahut.schema.ts`）：`c_spawn("siestahut")` 在鼠标位置生成满耐久（15）的遮阳篷，
无额外参数；`c_give("siestahut")` 被拒绝。存档字段与 `tent` 相同，皮肤为 `siestahut_cawnival`、`_mystical`、`_swamp`。它只能白天睡，
每秒扣 1/3 点饥饿，睡觉和醒来不换动画、不播睡眠声；`temperaturetick` 每秒把体温高于 40 度的玩家降低 1 度。`siestahut_cawnival` 生成 1～2.2 秒后
长出跟随 `siesta_canopy_shadow` 符号的 `carnival_sparkle_bush` 特效，换肤或移除时消失。

肉块雕像 `resurrectionstatue`（`resurrectionstatue.ts`）按 `resurrectionstatue.lua` 组装，数据来自
`generated/resurrectionstatue.schema.ts`。`c_spawn("resurrectionstatue")` 生成未附体的雕像，无 `c_give`；`c_save()` 保存位置、皮肤
（`resurrectionstatue_barber`／`_monster`）、`building.burnt` 和 `attunable.links`（附体玩家的 `userid`）。制作要付 40 点生命，建成即附体；
点击别人的或 `c_spawn` 出的雕像执行 `ATTUNE`，同样付 40 点，生命（向上取整）不超过 40 时失败。玩家同时只附体一个。
附体后死亡，点击 HUD 的复活按钮执行 `REMOTERESURRECT`，在雕像处以 `rebirth` 复活，不扣生命上限，雕像随之消失。

书架 `bookstation` 按 `bookstation.lua` 组装（`MakeObstaclePhysics(inst, .4)`，小地图图标 `bookstation.png`）：
`ItemGet`／`ItemLose` 跟随容器槽位，有书时以 `inst.DoPeriodicTask(30, RestoreBooks)` 保存在 `inst.RestoreTask`，
`UpdateBookAesthetics` 按书量对 `inst.AnimState` 的 `empty`／`mid`／`full` 层执行 Show／Hide。`c_spawn("bookstation")`，
无 `c_give`。制作和收到 `ms_giftopened` 事件都会触发 `onactivate`，播放制作动画与音效。
连续触发时，最后一次制作动画结束 2 帧后按玩家是否仍在附近恢复动画。礼物领取系统尚未移植。

四种科技建筑 `researchlab` / `researchlab2` / `researchlab3` / `researchlab4` 由
`researchLabPrefabs` 声明、在应用层的 `PrefabEntityManager` 注册，placer 为 `RESEARCH_LAB_PLACERS`；
支持全部 37 个皮肤 ID，`c_spawn` 的 ID 与语法不变，没有 `c_give`。制作时选择的皮肤用于预览和放置，靠近时的
`proximity_loop` 及存档恢复也保留皮肤。`researchlab4` 按 DST 源码仅替换
`machine_hat`（`skinSymbols`），其余部件使用原始 build；科学机器和炼金引擎保留源码指定的基础特效
symbol，炼金打印舱的 `researchlab2_pod_fx` 动画层合并到同一帧几何体中。

四种科技建筑分别由 `scienceprototyper.ts`（`researchlab` / `researchlab2`）和 `magicprototyper.ts`
（`researchlab3` / `researchlab4`）按同名 Lua 的 `createmachine` 组装，回调都以 `inst` 为参数，
循环音效走实例的 `SoundEmitter`（`idlesound`）。workable 回调接入 `onhit` 和 `onhammered`：4 次成功锤击后掉落配方材料（50%，逐项向上取整），
生成原版 `structure_collapse_fx.zip` 的 `collapse_small` 木质坍塌效果并移除实体。
掉落由 `lootdropper` 组件结算：`SpawnLootPrefab()` 用全局 `SpawnPrefab` 把物品生成在掉落点，实体与 display 立即存在并写入存档，美术由 display 加载后绘制；
组件的 `FlingItem()` 再按 `lootdropper.lua` 的随机方向、水平 `0–2`、向上 `8±4` 和物品/建筑碰撞半径抛出，长度按 DST 单位交给 `inventoryphysics`。
燃烧或烧毁时 `DropLoot()` 把掉落物换成熟食或灰烬。
简化轨迹负责回落、轻微弹跳和停稳；抛起高度只影响 visual，地面脚点用于排序、
拾取和存档。飞行中保存只保存当前地面位置，读档不重播散射。短暂坍塌特效由
世界的 `PrefabEntityManager` 更新、排序和释放，不写入存档。皮肤切换保留剩余锤击次数，
读档则按 Lua 默认恢复 4 次。其他建筑继续使用原有受击反馈。

`researchlab3` / `researchlab4` 的 `onactivate` 已移植：制作时若玩家的当前科技站是它们，`Builder.TryActivateCurrentResearchMachineOnFreeBuild`
按 `builder.lua` 的 free-build 分支（本项目不学习配方，任何配方都可直接制作，相当于原版的 `freebuildmode`）判断
`CanPrototypeRecipe(recipe.level, accessible_tech_trees)`，配方等级取自 `recipes.json` 的 `tech`（`constants.lua` 的 `TECH`）；
满足时调用 `Prototyper.Activate`。普通配方在 BUILD 完成时触发，带 placer 的配方在付款缓冲时触发，与 `MakeRecipeFromMenu`／`BufferBuild` 一致。
`onactivate` 播放 `use` 后排队 `idle`，播放 `researchmachine_lvl3_run`／`lvl4_run`（`sound` 名），1.5 秒后执行 `doonact`：
`researchlab4` 的 `spawnrabbits` 以 10%（带 `magician` 标签为 25%，`TryLuckRoll` 无幸运值即普通概率）在机器位置生成 `rabbit`，
烧毁后不生成；随后停止 `sound` 并播放 `_ding`。`use` 长度（`animationTimings.json`）加 2 帧后 `doneact` 按是否仍开启回到
`proximity_loop` 或 `idle`，期间 `onturnon`／`onturnoff` 不改动画。未移植：`craftingstation`、学习配方（`builder.recipes`、
`UnlockRecipe`）与非 free-build 分支、`researchlab`／`researchlab2` 的 `onactivate`。

皮肤 build `.zip` 与贴图 `.dyn` 保留在 `public/dst/data/anim/dynamic/` 下。
build 从 DST `databundles/anim_dynamic.zip` 提取，`.dyn` 文件原样复制，运行时解码。
可通过 `python3 packages/prefab/scripts/import-building-skins.py` 重新同步，或用
`--source <DST data 目录>` 指定来源。`COOK_POT_SKIN_ARCHIVES` 和
`RESEARCH_LAB_SKIN_ARCHIVES` 导出对应的皮肤资源映射。
新增或更新建筑皮肤后再运行 `python3 packages/prefab/scripts/import-whole-skins.py`（`--check` 只核对）：它列出包含默认 build 全部符号的皮肤，
写入 `src/wholeSkins.json`；这些皮肤绘制时不加载默认 build。

箱子 `treasurechest` 按 DST `treasurechest.lua` 的状态切换：点击关闭的箱子播放
`open` 并停留在打开帧，再次点击播放 `close`，完成后回到 `closed`。
`treasurechest.ts` 的 `onopen` / `onclose` 直接调用通用 `PlaySound()`，分别播放
`dontstarve/wilson/chest_open` / `chest_close`；`icebox.ts` 同样播放
`dontstarve/common/icebox_open` / `icebox_close`。创建实例时预加载共享音频，
点击开关及走远自动关闭均在动画开始时播放一次，恢复存档时不重放开关声。
箱子面板的动画原点位于 HUD 中心上方 200 个 UI 单位，背景使用 `anim/ui_chest_3x3.zip`，打开和关闭时
分别播放背景的 `open` / `close`，关闭动画完成后才隐藏面板。
制作时选择的箱子皮肤会映射到 `${import.meta.env.BASE_URL}dst/data/anim/dynamic/`
下对应的 DST build，并在预览、放置及后续开关动画中保持不变。

`pigKingPrefabs` 对应 `pigking.lua`：`PigKingInstance` 由全局 `PrefabEntityManager` 生成与保存，声明 billboard、`SetFinalOffset(1)`（`setDepthOffset`）、`MakeObstaclePhysics(inst, 2, .5)`、地图图标 `pigking.png`（优先级 1）、`inspectable`、`trader` 组件和 `SGpigking` 状态机（注入的 `WatchWorldState("isnight")` 驱动昼夜睡觉、金块交易、拒绝）；美术未绘制时单次动画立即结算，状态机直接走到下一状态。不创建任何地皮，`default_pigking` 布局的地皮已写在存档地图里。小游戏、`hauntable`、音乐与节日交易未移植。
猪王周围的地皮和岩石属于世界生成（原版 `default_pigking.lua` 静态布局），运行时不再摆放：从 DST 导入的存档地图本来就带有
worldgen 写好的地皮；手写的初始存档由 `scripts/import-static-layouts.py` 把 40 块 `GRASS`、12 块 `WOODFLOOR` 写进 `world.map.tiles`，
并校验 8 块岩石已是存档实体（见 [静态布局](../../docs/dst-static-layouts.md)）。
`TurfMap`（`@dontstarve-web/prefab/turfMap`）提供按格查询、挖地、稀疏存档，并像 `world.lua`
（`MapLayerManager:CreateRenderLayer` / `Map:AddRenderLayer`）一样声明地皮渲染层：`groundLayers()` 给出每层的地皮 ID、美术和顺序，
`groundLayerQuads(bounds)` 给出范围内各层的边缘掩码四边形，改动通过 `onTerrainChanged(bounds)` 通知。它不持有地皮层 mesh，也不加载地皮美术；
`packages/display` 的 `GroundDisplay` 加载声明的美术，按 32×32 格分块绘制，改动只重建所触及的分块，新声明的地皮层由它加载后自行绘制，
铺地动作不等待美术。`SnowEffect` 声明 snow.lua 的发射器（`SNOW_FX`，由 `packages/display` 的 `Snowfall` 加载贴图、模拟并绘制粒子），并通过 `declareOverlay('snow', …)` 声明 weather.lua 的地面积雪（贴图与覆盖程度 signal），自身不加载资源；`GroundDisplay` 按 `ground_overlay.ksh` 用各地皮层的 atlas alpha（含海岸裙边）分块绘制，地皮改动同样只重建所触及的分块，覆盖程度只改 uniform 与可见性。`groundOverlay` 为必填，雪不再绘制独立的地面平面。蛛网（`groundcreepdefs.lua` 的 WEBCREEP）走同样的声明方式：世界的 `GroundCreep`（`packages/componets`，按地图格的元胞自动机，不存档）由应用层经 `declareCreep(…)` 声明 `GROUND_CREEP_ART`（`groundCreep.json`，`import-ground-tiles.py` 镜像 `levels/tiles/web.*` 与 `levels/textures/web_noise.tex`）、`creepTileQuads` 给出的 48 块邻接遮罩和变化范围 signal；`GroundDisplay` 按 `creep.ksh`（噪声颜色乘以 atlas alpha×16，alpha 为 0 处丢弃；预乘混合，世界在显示色彩空间中混合，与 DST 一致）在地皮层之上、积雪之下分块绘制，只重建变化所及的分块。玩家的 `Locomotor` 经 `BindGroundCreep` 读取它：换格时执行 `UpdateGroundSpeedMultiplier`，第一次踩上网时向 `GetTriggeredCreepSpawners` 找到的巢推 `creepactivate`、向玩家推 `walkoncreep`，在网上（无 `vigorbuff`）以 `slowmultiplier` 0.6 计入 `GetSpeedMultiplier`，离开时推 `walkoffcreep`；巢对 `creepactivate` 的响应和生物的 LocoMotor 尚未接入。`RainEffect` 同样只声明 rain.lua 的发射器（`RAIN_FX`，由 `display` 的 `Rainfall` 加载贴图、模拟并绘制雨丝），自身持有雨声与 `raindrop` 水花对象池；水花美术经 `SpriteResources.archive` 声明 raindrop 的共享 archive（`instancedAnimations: 'all'`，由共享批次绘制），由各水花的 display 按需加载。悬崖和海洋表面同样由 `TurfMap` 声明（`falloffArt`／`falloffEdges()`、`oceanArt()`／`oceanSurfaceCells()` 与各格海洋颜色），`GroundDisplay` 加载美术并绘制，海洋按 `bindOceanClock()` 跟随昼夜、`update(dt)` 推进噪声。小地图同样只读声明：`tileLayerArt()` 给出各陆地层的 `minimap_tile_def` 美术，`minimapOceanTileIds()` 给出由 `minimapocean.ksh` 绘制的海洋地皮，`packages/map` 的 `MiniMapRenderer` 加载美术，新铺地皮声明的图层由它加载后重绘。主场景将猪王木地板格登记到该地图。`groundTiles.json` 从 `tiledefs.lua` 提取 ID、atlas/noise 路径和
绘制顺序；`pnpm --filter @dontstarve-web/prefab ground-tiles:import` 导入原版资产，
`ground-tiles:check` 校验源字节和定义。`groundTiles.ts` 根据八邻格选择 48 个源 atlas
图块，并按 `ground.ksh` 的方式将 atlas RGBA 与世界坐标噪声相乘。内部同种格用完整
图块，交界使用边、外角和内角；挖地同步刷新相邻掩码，存档只记录地皮状态。

基础 turf 与木地板均不写入深度缓冲，避免裁掉动画图像延伸到脚点下方的部分；
两者保持相同地面高度，按 `renderOrder` 的 `-2`、`-1` 顺序绘制。
应用从存档中的每个 `pigking` 记录恢复猪王，并按其位置登记木地板，无需单独保存固定地皮布局。

调用方负责传入 `${import.meta.env.BASE_URL}dst/data/anim` 形式的动画资源根路径；prefab 包不依赖应用的 Vite base 配置。

月树默认有 500 个实体记录，visual 按所在 tile 的 tickingarea 驻留；地图分布沿用原有的
1000 × 1000 区域和出生点空地。月树通过 `createSharedArchiveSprite()` 的预加载入口（`preloadSharedArchiveSprite()`，先加载一次再同步创建）使用共享帧缓存；`sway1_loop_*` 待机交给 `InstancedArchiveSprites`，同积雪状态的月树共享合成图集，砍伐、倒下、树桩和燃烧后的 `burnt_*` 继续用共享帧。积雪由 `snow.zip` 的 `snow` 符号覆盖，`snow` 层由 display 按世界 `SnowCovered` 切换（`TheSim:HandleAllSnowSymbols`）。所有实体保留稳定根节点、组件与逻辑动画，活动实体持有实际 visual。tile effect 更新活动集合和驻留，无需逐帧扫描全部实体；每帧调用 `update(dt)` 和 `setNormals(cameraQuaternion)`；
将 `activeEntities` 的模型及其 `position` 脚点加入动态精灵的深度排序。
`dispose()` 会释放全部模型及共享资源。

应用通过 `positions` 选项传入 `public/saves/initial-world.json` 中的固定随机坐标，
每次进入页面使用同一组初始位置。显式位置优先于 `count`、`areaSize`、
`exclusionRadiusSquared` 和 `random`；Prefab 会复制坐标，避免修改调用方的数据。

帽子由 `@dontstarve-web/prefab/hats` 提供：`HAT_DEFINITIONS` 包含 `hats.lua`
返回的 86 种可用帽子，`HAT_ITEM_SPECS` 指定头部装备、单件上限、中文名称和真实
inventory atlas 路径。`HAT_SKIN_SPECS` 及 `skinArchives` 对应 156 个皮肤 ID；
皮肤别名沿用 DST 的 `build_name_override`，露顶皮肤保留原始头发显示规则。
资源仍位于 `public/dst/data/anim/hat_*.zip` 和 `anim/dynamic/`，物品图标读取
`databundles/images.zip` 内对应的 `images/inventoryimages*.xml`。
鼹鼠帽 `molehat`（`molehat.ts`）按 `hats.lua` 的 `fns.mole` 填写，数值取自生成的 `molehat.schema.ts`：
`nightvision` 标签、`WORMLIGHT` 燃料 720 秒（只在佩戴时消耗）、戴上播 `moggles_on`、摘下播 `moggles_off`，
燃料耗尽时先给佩戴者播 `moggles_off` 再移除。露顶皮肤 `molehat_goggles` 戴上时不播开启音效。夜视与滤镜由玩家的
`playervision` 组件按装备标签开关，见 [光照文档](../../docs/dst-lighting.md#当前项目中的实现)。
`c_spawn("molehat")` 在鼠标位置生成，`c_give("molehat")` 放入物品栏；`c_save()` 保存剩余燃料（满燃料不写）。
眼球伞 `eyebrellahat`（`eyebrellahat.ts`）按 `hats.lua` 的 `fns.eyebrella` 填写，数值取自生成的 `eyebrellahat.schema.ts`：
`umbrella`（下雨时播放伞下的雨声）、`open_top_hat`、`waterproofer` 标签，`USAGE` 燃料 4320 秒（只在佩戴时消耗），防水 1（佩戴者不被雨淋湿）、
`equippable.insulated`（防电击）、夏季隔热 240。耗尽时先移除再给佩戴者发 `umbrellaranout`，玩家随即换上物品栏里下一件同槽位的伞。
佩戴者的阴影变为 2.2×1.4，脱下或耗尽时恢复 1.3×0.6；夏季隔热减慢玩家升温。
`c_spawn("eyebrellahat")` 在鼠标位置生成，`c_give("eyebrellahat")` 放入物品栏；`c_save()` 保存剩余燃料（满燃料不写）与皮肤。
原游戏的内部实体 `shadow_thrall_parasitehat` 已从导入目录、物品定义和制作入口中排除，
不再镜像其动画包，也不提供图标或地面图像回退。

`wortox(assetBaseUrl, world, options)` 同步返回玩家模型／实例和刚体。玩家只声明动画 archive、bank、build 和 override build；`PrefabDisplay` 通过 `SpriteResources` 加载并应用当前声明，加载完成不回写玩家逻辑。需要等到可绘制时，由应用调用 `await display.artLoaded()`。幽灵／复活、读书、工具动作和表情的时长来自导入的 `animationTimings.json`，不等待美术；读书／工具破损 FX 的定时移除也独立于资源加载。用 `python3 packages/prefab/scripts/import-animation-timings.py --check` 校验时长。

`WilsonAnimationController.setHat(itemId, skinId?)` 同步声明装备贴图，由 display 按需加载；传入 `null`
卸下帽子。普通帽、露顶帽、全头盔分别切换头发与脸部；Walter 帽使用 Wilson 的
`swap_hat_large`，矿工帽使用不发光的 `swap_hat_off`。月亮头盔、虚空兜帽、
W.A.R.B.I.S. 头戴装备、检查镜、兔子帽、蝙蝠帽 `bat_bosscorpsehat`、霜鳍帽 `iceskaterhat` 和小精灵帽 `iceskater_wfhat` 的主体跟随部件直接合入玩家
同一帧的 `BufferGeometry`，保持原始层序及连续材质组。亮茄头盔保留 `glow01` 和 `float_top` 的光照覆盖与光晕，
其中 `float_top` 按 Lua 的 `SetSymbolMultColour` 声明 0.6 的不透明度。检查镜的 `led_on` 也保留光照覆盖与光晕，
其余尚未移植的发光和粒子特效仍待补齐。后三顶和女王面容 `mask_charlie_bosshat` 只有外观：晃动动画（`autojiggle`）、
吸血、滑冰和镜头聚焦等专属逻辑尚未移植。

启迪之冠激活时按 `hats.lua` 的 `alterguardian_activate` 生成两个
`alterguardian_hat_equipped` FX 实体（`alterguardian_hat_equipped.ts`，`FX`、`DECOR`、
`persists = false`），各自 `OnActivated(owner, is_front)`：`Hide("back" / "front")`，
以 `Follower.FollowSymbol` 跟随玩家的 `hair`（非 layered，只取位置），声明 `SetFinalOffset(±1)` 与 `SetNoFaced()`，
并播放自己的 `activate_pre` → `activate_loop`。两者由各自的 display 绘制，分别排在玩家之前与之后。实体的 AnimState 声明 `SetSymbolLightOverride("flame_swap", 0.5)`；
有皮肤时 `SetSkin` 覆盖 `p4_piece` / `fx_glow`。整层以 `SetBloomEffectHandle` 进入泛光通道。
原版只给 `flame_swap` 设光照覆盖，`fx_glow` 在夜间由冠冕自身光源照亮。理智下降时 `OnDeactivated` 播放 `activate_pst`，
动画结束移除实体及其跟随声明；卸下帽子立即移除。种子火焰（`SetFlameLevel`）及其雪量回调仍待移植；
`flame_swap` 的符号颜色已声明为原版的 RGBA (1, 1, 1, 0.2)。独立的光源子节点使用原版半径 4（本场景 12）、强度 0.8、衰减 0.5 和空容器
的黄绿色光。创建玩家时通过 `options.sanityPercent` 注入拥有者的只读理智比例 signal，
激活 memo 直接读取该 signal，高于 0.85 激活；降到阈值时立即关灯，
第 8 帧恢复静态帽子。应用传入 `playerStats.sanity.percent`，
未注入状态的独立预览默认按满理智展示；卸下或换帽立即移除 FX 实体及光源，
并解除 memo 对理智的依赖，不与手持提灯的光源互相覆盖。

暗夜灯（`nightlight.ts`）的配置、clip 和皮肤来自 `generated/nightlight.schema.ts`。它烧噩梦燃料：燃料分 4 段，决定 `nightlight_flame`
（`nightlight_flame.ts`）的等级；玩家在火光半径一半以内时受 −0.05 的理智光环。`c_spawn("nightlight")` 无额外参数，不能 `c_give`；
可用 `c_give("nightmarefuel")` 取得燃料。存档只多 `fueled.fuel`，满燃料时省略。

雪球发射器（`firesuppressor.ts`、`SGfiresuppressor.ts`、`firedetector.ts`）的配置、clip 和皮肤来自 `generated/firesuppressor.schema.ts`。
开机时每秒找一次 15 单位内的火、冒烟或会枯萎的植物，发射 `snowball`（`waterprojectiles.ts`）：落点 4 单位内灭火、加 2 点寒冷值、降温 5，
并保护植物 60 秒，玩家不受影响。关机时动作显示“紧急模式”：附近有两处烧毁且还有火，就自动开机，30 秒没有火后关机。
燃料上限 2400，接受可烧的燃料和 `nitre`（均按 5 倍计）；燃尽后关机，不再监视，加燃料后自动开机。
`c_spawn("firesuppressor")` 无额外参数，不能 `c_give`；可用 `c_give("nitre")` 取得燃料。存档多 `fueled.fuel`（满燃料时省略）和
`machine.ison`。`snowball`、`firesuppressor_glow` 和范围圈 `firesuppressor_helper` 不入档。

薇诺娜的聚光灯（`winona_spotlight.ts`、`winona_spotlight_item.ts`）和发电机（`winona_battery_low.ts`、`winona_battery_low_item.ts`）的配置、clip 和皮肤来自各自的
`generated/*.schema.ts`。发电机给 5 单位内的聚光灯供电（`circuitnode`、`powerload`）；聚光灯在夜里找附近的玩家，灯头转向并照着他们，
几盏灯会分配玩家。发电机燃料上限 180，只接受 `nitre`；空载和带负载时消耗不同，烧完即断电。折叠成物品后燃料保留，在地上或物品栏里都能加 `nitre`，展开后继续用。
其他物品可以向它充电（`battery`），每次 160 秒电量：拿着晨星锤 `nightstick` 右键点发电机即可（`CHARGE_FROM`），WX-78 还没有移植；暗影燃料要有技能才能添加。
`c_spawn("winona_spotlight")`、`c_spawn("winona_battery_low")` 无额外参数，不能 `c_give`；折叠的聚光灯和发电机用 `c_give("winona_spotlight_item")`、
`c_give("winona_battery_low_item")` 或 `c_spawn` 取得，但只有带 `handyperson` 标签的角色能展开、带 `portableengineer` 标签的能拆除，目前没有可选角色带这两个标签。
灯头、光源和范围圈不入档。

营火（`campfire.ts`）的配置、clip 和皮肤来自 `generated/campfire.schema.ts`。燃料分 4 段（上限 270、初始 135），每段决定
`campfirefire` 的等级和 `propagator` 的范围与热量；下雨时消耗倍率为 `1 + 2.5 × 降水率`。燃尽、熄灭后播放 `dead`，在原地留下灰烬
（烧到过最高段则为木炭），移除 `cooker`／`propagator`／`workable`，不再存档，1 秒后消散。作祟有 25% 几率加 7.5 燃料。
`c_spawn("campfire")` 无额外参数，不能 `c_give`；可用 `c_give("bathbomb")` 等带 `fuel` 组件的物品添加燃料。存档多 `fueled.fuel`
（满燃料时省略，读档后按 Lua 为初始值）与 `queued_charcoal`。`heater` 供热和 `quagmire_campfire` 未移植。

火坑（`firepit.ts`）按 `firepit.lua` 挂载 `burnable` 与 `fueled`（`packages/componets/src/fueled.ts`，
世界实体的 `fueled.lua`：4 段、`FIREPIT_FUEL_MAX` 360、初始 180、`bonusmult` 2，消耗为游戏时间
调度器上每秒一次的周期任务）。燃料段变化时 `onfuelchange` 点燃或熄灭，并以
`Burnable:SetFXLevel(段, 段内比例)` 设置火焰等级；熄灭把燃料归零，燃到最高段后熄灭掉落 1 个木炭。
`Burnable:AddBurnFX("campfirefire", (0, 25, 0), "firefx", true, nil, true)` 由 `SpawnFX` / `KillFX`
通过 `SpawnPrefab` 生成和移除 `campfirefire`（`campfirefire.ts`，`firefx` 构造时按 Lua 调用 `StartUpdatingComponent` 闪烁，`FX`、`HASHEATER`、`persists = false`，
`anim/campfire_fire.zip`）：它以 `Follower.FollowSymbol`（`followlayered`）跟随火坑的 `firefx` 符号，偏移在符号空间内，
帧合入火坑同一 `BufferGeometry` 的该符号层，画在符号自己的美术之后。`firefx` 组件（`packages/componets/src/firefx.ts`）按
等级播放 `level1`–`level4`、调整 `firefx_light` 子实体的半径／亮度并按 `OnUpdate` 闪烁，管理
`campfire` 循环声与 `fireBurstSmall/Large`、`fireOut`；光源挂在火坑上。各皮肤的 `SetFXOffset`
与换肤后的 `restart_firepit` 已接入。保存 `firepit.fueled.fuel`（满燃料时按 Lua 省略）与
`queued_charcoal`；燃烧中的火坑不按结构燃烧存为 `burnt`。下雨时燃料消耗倍率为 `1 + FIREPIT_RAIN_RATE × 降水率`。可燃物品的 `fuel` 组件、
`heater` 供热、作祟和火鸟皮肤加燃料特效尚未移植。火坑挂有 `cooker`，可在上面烹饪生食（见下文 COOK）。

`HAT_CRAFTING_DEFINITIONS` 保留 52 条原始配方及科技、角色、技能、制作站
元数据。`HAT_RECIPES` 提供现有 InventoryStore 可以执行的 51 条背包配方；
木雕帽需持有 Lucy，但不消耗它。气球帽需要理智值，当前没有对应的权威状态与
扣减接口，因此保留原始定义并锁定 UI 制作；可以用 `c_give("balloonhat")`
检查装备。掉落帽子没有新增配方。科技和角色限制仍依照当前合成系统的行为，
当前未实现解锁系统、装备耐久和帽子战斗能力；启迪之冠提供上述照明与动态外观。

`python3 packages/prefab/scripts/import-hats.py` 可重新生成帽子目录并镜像资产，
`--source` 可指定 DST data 根目录，`--check` 校验目录与所有镜像文件。

`hatPrefabs(world)` 把每顶帽子声明为物品 prefab，使用独立的落地 `anim` 动画，遵循
`hats.lua` 的 `SetBank(name.."hat")` / `SetBuild("hat_"..name)` / `PlayAnimation("anim")`。
美术以 `assets` 声明帽子的共享 archive（bank 即帽子 ID），`instancedAnimations: 'all'` 由共享批次绘制；
皮肤列表即 `skins`。落地帽子按实体的地面接触点参与遮挡排序，点击合并 Mesh 可拾取，存档保存真实落点。
兔子帽按 `rabbit_custom_init` 以 `rabbit_build` 为 build，`AddOverrideBuild("hat_rabbit")` 声明为 `buildArchives: ['hat_rabbit.zip', 'rabbit_build.zip']`（覆盖 build 在前），由 display 随 archive 一起加载。

`@dontstarve-web/prefab/groundItems` 提供 `GROUND_ITEM_DEFINITIONS`、`groundArtArchive(itemId, variant?)`
和 `groundItemPrefab(itemId, world, { configure? })`。由 `pnpm extract:lua` 录制的装备（`glasscutter`、`multitool_axe_pickaxe`）的地面美术、待机 clip、标签和漂浮参数写在 `definitions.json` 的 `equipment.<id>.ground`，`GROUND_ITEM_DEFINITIONS` 按这些行替换目录里的地面美术，不再逐件登记；漂浮时的 `floating_item` 美术和水波效果用 `recordedFloatingArt(schema)` 交给 `bindItemWorld`。prefab 的 `fn` 在物品自己的 `sprite` 上声明 clip、标签、符号覆盖、
地面层和缩放，美术按定义的 `assets` 由 `PrefabEntityManager` 的 display 在读档之后加载，换 bank 的 variant 在 `onSpawned` 里用 `AnimState.SetBank`／`SetBuild` 声明；地面、背包、装备栏和
存档中的皮肤都来自该实例的 `sprite.skinId`，存档写在记录的 `skinname`（与建筑等所有实体相同）。休眠和 limbo 时 display 释放 sprite，模型、身份与组件保留。
通用资源加载、动画选择、符号覆盖、模型创建和逐帧绘制由
`@dontstarve-web/animation/archiveSprite` 提供；prefab 层负责物品定义、皮肤校验、实体物品信息和库存事件。
目录包含 221 种材料、工具、提灯、荧光果、唤星者魔杖、唤月者魔杖、清洁扫把、肉类、蔬菜、墙体物品和普通烹饪食物，以及 94 个皮肤 ID。
生食按源 prefab 挂 `cookable`（`food.ts` 的 `COOKABLE_PRODUCTS`：`veggies.lua` 的蔬果与蔬果种子、`seeds.lua`、`mushrooms.lua` 的三种蘑菇、`rock_avocado_fruit.lua`、`meats.lua` 的生肉），鸟和兔子也有。把它对挂有 `cooker` 的火堆（营火、火坑、龙鳞火炉、熔岩池、热的矮星）使用即为 COOK：`SGwilson` 进入 `dolongaction`，1 秒后从物品栏取出一个，在火堆位置烹饪并把成品放回物品栏；被拒绝时原物归还。持有的 cooker（如打火机）烹饪目标物品的分支和 `SPICE` 字样尚未移植。
初始背包里的物品均已接入地面动画；未进入目录的其他物品由 `noArtItemPrefab` 生成，放在地上时不绘制、不可点选。
资源由 `python3 packages/prefab/scripts/import-ground-items.py` 镜像，`--check`
校验目录及源文件字节，`--source` 可指定 DST data 根路径。

动画 bank 和 build 可以来自不同的包：火把使用 `torch.zip` 的 `idle` 与
`swap_torch.zip` 的 build，锤子使用 `hammer.zip` 与 `swap_hammer.zip`。
普通锅料理使用 `cook_pot_food` bank，并按源 Lua 将 `swap_food` 替换为对应
食物的 symbol；新食物的 `cook_pot_foodN` build 也保留原路径。配方判定、食物类型、回复数值和保质期共用
`componets/src/preparedfoods.ts` 的声明。创建物品时按该声明装配 `edible`，有正保质期的料理开始腐烂并在到期后替换为
`spoiled_food`。普通锅料理带 `tradable`，猪王会拒收金币价值为 0 的料理。
声明中的 68 个料理 ID 均支持 `c_spawn("id")` 和 `c_give("id", count)`，数量省略时为 1。
例如 `c_spawn("bonestew")` 在地上生成炖肉汤，`c_give("bonestew", 2)` 给物品栏两份，`c_save()` 保存已有的新鲜度。
掉落的墙体物品使用 `wall.zip`（绝望石墙为 `wall_dreadstone.zip`）的 `idle`
（`wall_segment-7`），建造后的墙仍显示 `half` 的正面／侧面。石头和冰固定采用源包的 `f1` 姿态；不实现随机外观或融化。
各帧所有部件合并为一个 Mesh，保留材质组顺序及 DoubleSide 单次绘制。
地面模型的原点保持真实落点，动画视觉不改变存档位置；点击 Mesh 可拾取，
资源加载或背包扣减失败时不会丢失物品。普通地面精灵不创建灯光、声音或独立特效实体；
提灯通过下述专用 prefab 提供亮灯状态与局部光源描述。

提灯由 `@dontstarve-web/prefab/lantern` 提供。物品 ID 是 `lantern`，源代码为
`prefabs/mininglantern.lua`。地面使用 `lantern.zip` 的 bank/build `lantern`，
亮灯播放 `idle_on`，熄灭播放 `idle_off`；手持使用 `swap_lantern.zip` 的
`swap_lantern` 和 `lantern_overlay` 符号，主体与覆盖层合入 Wilson 同一帧的 Mesh。
12 个皮肤 ID 使用目录中的原始 build 和别名，缺少的手持符号回退到基础手持 build。

```ts
// lanternPrefabs(world) 声明 lantern 的 prefab；SpawnPrefab 经物品注册表进入世界。
const lantern = inventory.entities.create({ itemId: 'lantern', count: 1 });
inventory.DropItem(lantern, position); // inventoryitem:OnDropped：ondropped 先关后开
inventory.GiveItem(lantern); // OnPutInInventory 关灯，RemoveFromScene 使地面光源随 display 休眠

// 手持提灯走库存：装备时 equippable:Equip(owner) 执行 prefab 的 onequip，卸下时执行 onunequip。
inventory.EquipFromInventory(lantern);
inventory.Unequip('hand'); // 收回背包；mininglantern 的规则决定何时关灯
```

物品（库存物品与只作展示的地面美术）是 `PrefabEntityManager` 上的 prefab：`itemPrefabs(world, noArtIds)`（`src/itemPrefabs.ts`）为每个物品 ID 组装 `PrefabEntityDefinition<ItemEntity>`，有专门模块的物品取自己模块的定义（`hatPrefabs`、`firefliesPrefabs`、`butterflyPrefabs`、`molePrefabs`、`lightflierPrefabs`、`rabbitPrefabs`、`birdPrefabs`、`lightbulbPrefabs`、`wormlightLesserPrefabs`、`lanternPrefabs`、`phonographPrefabs`、`torchPrefabs`、`poopPrefabs`、`rockAvocadoFruitPrefabs`、`gunpowderPrefabs`、`bernieItemPrefabs`、`burnableItemPrefabs`），其余按 `groundItemPrefab` 用地面美术目录，目录外的库存物品按 `noArtItemPrefab` 生成为不绘制、不可点选的逻辑实体。`fn` 经注入的 `ItemPrefabWorld.newItem` 由物品注册表构造实例、声明美术和 `MakeInventoryPhysics`；`onSpawned` 在存档状态恢复后由库存元数据配置组件，再运行模块自己的部分（`configure`），读档时的 prefab 记录（`torch`、`lantern`、`phonograph`）从 `inst.saveRecord` 读取，保存时写在 `inst.OnSave`。`wormlightLesserPrefabs`（`wormlight_lesser.ts`）的发光小蠕虫果 `wormlight_lesser` 用 `WORMLIGHT_LESSER_CONFIG` 声明 `worm_light_lesser` 美术与灯光，库存元数据给出可食用的 VEGGIE 数值、`WORMLIGHT` 燃料、4800 秒腐烂和 10 个堆叠；`c_give("wormlight_lesser", count)` 可获得，吃掉后生成的 `wormlight_light_lesser` 法术光效未移植。`moonstormSparkPrefabs`（`moonstorm_spark.ts`）的月熠 `moonstorm_spark` 只移植漂浮、放电和消失三个分支：`charged_particle` bank／build、循环 `idle_flight_loop`、灯光、飞行物理、标签、`electricattacks`、NET 工作量 1 和按 `5 + 10 * random` 秒触发的放电链（4 单位内电击 `_combat` 目标、充能 `moonsparkchargeable`），以及 `perishable` 到期时由 `depleted` 推 `death` 交给 `SGspore` 的 `land` 动画并在 3 秒内移除。`SGspore`（`packages/stategraphs/src/SGspore.ts`）移植 `takeoff`、`idle`、`moving`、`land`、`land_idle` 和 `death`。未移植：拾取／掉落回调、NET 动作的完成回调、brain 与跟随行为、hauntable、inspectable、scrapbook 字段、月亮风暴管理器、动态阴影、冰冻状态（bank 没有 frozen clip）和音效路径。

应用层先在 `src/prefabWorld.ts` 创建这个管理器，库存的 `ItemEntityRegistry` 构造时即以它的 SpawnPrefab 为唯一造实例的途径（没有脱离 world 的退路），所有物品实例都经 SpawnPrefab 进入世界：放进库存时 `inventoryitem` 设置 owner 并 `RemoveFromScene`（`INLIMBO`，display 休眠、不保存），`inventory:DropItem` → `inventoryitem:OnDropped()` 时 `ReturnToScene`，`inventoryphysics` 按 `launch` 抛出；`inventoryitem` 逐帧轮询到实体静止（`SetLanded`）才发 `on_landed` 并 `TryToSink`：落点不在可通行地面（`TheWorld.Map`，陆地边缘画进海洋格的裙边也算可通行（裙边规则与各 `Map:Is*AtPoint` 的对应见 [陆地裙边](../../docs/dst-visual-ground.md)），海面对 `sinks` 为假的物品算可通行）时下一帧 `SinkEntity`（`ocean_util.ts`）掉出携带物并移除。`sinks` 来自物品目录（导入脚本按源构造函数里的 `SetSinks(true)` 生成）；沉没特效与 `irreplaceable`／`shoreonsink` 冲上岸尚未移植，这类物品沉没时原地保留。目录里带 `floater`（导入脚本按各物品构造链上的 `MakeInventoryFloatable` 及其后的 `floater:Set*` 生成，静态美术如暗影心房同样适用）的物品由 `bindItemWorld` 调用 `MakeInventoryFloatable`：落在开阔海面（`TheWorld.Map.IsOceanAtPoint`：海洋格中不被陆地裙边或平台覆盖的部分，裙边范围按引擎 `Map:IsVisualGroundAtPoint` 的反汇编实现为 `TurfMap.isVisualGroundAtPoint`）时 `floater` 把物品弄湿、生成 `splash`、推送 `floater_startfloating`，工具类按 `bankSwap` 换成 `floating_items` 的 `floating_item` 帧并覆盖 `swap_spear`；`float_fx.ts` 在漂浮期间挂上 `float_fx_front`／`float_fx_back` 波纹。离地或移除时恢复。漂浮期间物品 `AnimState:SetFloatParams(-0.05, 1.0, bob_percent)`、波纹 `SetOceanBlendParams(0.6)`：精灵着色器按 `anim.ksh` 随时间上下起伏、截掉水线以下部分并乘上海洋颜色贴图（`@dontstarve-web/animation/oceanShading`，海洋管线发布贴图和时钟）。`splash` 音效和温度惩罚（`hot_splash`）尚未移植。腐烂替换由 `perishable` 经 `PerishWorld.SpawnPrefab` 完成；拾取（`PICKUP`）直接读目标的 `inventoryitem`；换皮从实例 sprite 声明的皮肤源取皮肤列表；绿杖拆解对可堆叠实例只移除一个。成堆的萤火虫、蝴蝶、光虫按各自的 `OnDropped` 逐只放下（`dropStackIndividually`）。`flingLoot()` 是 `SpawnPrefab` 加 `FlingItem`的封装，只供应用层生成挖起的地皮和皮弗娄牛的奖品；prefab 的掉落走自己的 `lootdropper`。生成的物品不调用 `OnDropped`，由 `inventoryitem` 轮询到落地。

萤火虫的 prefab 声明 `fireflies.zip` 和 `instancedAnimations: ['swarm_loop']`，由管理器的共享资源绘制：`swarm_loop` 预合成完整帧后实例化，`swarm_pre` / `swarm_pst`
仍使用共享帧几何。虫群的播放和完成回调独立；休眠释放实体视觉并退出实例批次，唤醒时
重新绑定当前逻辑动画，异步创建的过期结果立即释放。虫群以 `SetBloomEffectHandle` 泛光，并设
`lightOverride` 使夜间不变暗，实例属性传递各实体的覆盖值，发光半径和淡入淡出仍由原控制器负责。
昼夜与位置监听在休眠时保持门控；`tickingarea` 恢复为 true 后，显隐 effect 先检查同步后的昼夜，
白天立即清除旧光照、淡变与延迟任务并隐藏虫群、禁用 NET。活动区进入白天或白天丢弃也立即隐藏。
萤火虫声明 `inst.CanMouseThrough`：悬停时向玩家的动作选取器询问它的左右键动作，只有手持 `bugnet`
（有 `NET`）时才停住鼠标，空手或其他工具时鼠标穿过虫群落到后面的实体或地面。换装备不改变标签、光源、
动画或 `NET` 工作状态，也不另设装备监听。源 `firefly`、`cattoyairborne`、`flying`、
`NOBLOCK` 标签也应用在逻辑实体上。

`inventoryphysics`（`packages/componets/src/inventoryphysics.ts`）的 `LootFling` 接收实体的 `transform`，直接推进其中的地面坐标；
`height` 写入实例 sprite 的 `visualHeight`。只有飞行中的物体经 `StartUpdatingComponent` 每帧更新。

提灯的 `fuelupdate` 按源 Lua 在燃料比例 0～1 时使用半径 3～5（换算为场景的
9～15 世界单位）、强度 0.4～0.6、Falloff 0.9，以及 RGB `(180,195,150)/255`；
零燃料时关闭光源。光源声明在 `lanternlight` 光源实体的 `instance.light` 上，
由其 display 列入光源列表，应用的局部光照渲染器只读取该列表。

应用支持把提灯拖到手部装备、Shift+右键丢到地面，以及点击地面提灯拾回背包。
地面模型移出场景后不再参与光照；失败的扣减或拾取保留原有物品状态。
可以用控制台命令 `c_give("lantern")` 获取提灯，现有制作配方也会产出该物品。
地面存档保存物品、皮肤、真实落点和 `lantern.ison`，恢复后按开关状态点亮。

当前背包没有逐件燃料状态，因此应用使用满燃料，不自动耗油或保存开关／燃料比例；
Prefab API 可由后续权威燃料状态驱动。声音、单独的粒子特效和地面开关交互尚未接入。

荧光果由 `@dontstarve-web/prefab/lightbulb` 的 `lightbulbPrefabs(world)` 声明。使用 `lightbulb.lua` 指定的 `anim/bulb.zip`、
bank/build `bulb` 和 `idle` 动画，`inst.light` 一直声明；放进库存时 limbo 使 display 休眠，光源随之不再列出。
它的原版半径为 0.5，换算为场景的 1.5 世界单位；强度 0.5、Falloff 0.7，
RGB `(237,237,209)/255`。范围不随掉落堆叠数量增加，也没有火把的额外 50% 倍率。

应用支持 `c_give("lightbulb")` 获取荧光果，Shift+右键丢一颗到地面发光；
点击拾回背包后该地面光源消失，失败的拾取会保持发光。存档恢复的荧光果也会发光。
图标从真实 inventory atlas 读取，地面模型使用原始动画，不使用图标回退。
地面的荧光果按原版泛光。

用 `c_give("firestaff")` 获取火杖，装备后右键地面上的树枝（`twigs`）、牛毛（`beefalowool`）或木炭（`charcoal`）。火球命中后点燃物品，每次命中消耗 1 点耐久和 1 点理智。树枝燃烧 7.5 游戏秒，牛毛和木炭燃烧 15 游戏秒，烧完在原处留下灰烬。

用 `c_spawn("twigs")`、`c_spawn("beefalowool")` 或 `c_spawn("charcoal")` 在地面生成对应物品，每次生成 1 个。`c_give("twigs", 3)` 等命令可指定放入物品栏的数量，省略时给 1 个。`c_save()` 保存未点燃的物品和燃尽后留下的灰烬。

唤星者魔杖由 `@dontstarve-web/prefab/staff` 提供，经库存装备（`inventory.EquipFromInventory(staff)`），
由 equippable 的 onequip 在玩家的装备插槽上声明外观。手持使用 `swap_staffs.zip`
的 `swap_yellowstaff`，地面使用 `staffs.zip` 的 bank/build `staffs`、`yellowstaff`
动画；基础外观和 4 个皮肤均使用原始资源。

应用中用 `c_give("yellowstaff")` 获取魔杖，拖入手部装备栏后右键地面施法。
`player_staff.zip` 播放 `staff_pre → staff`，第 13 帧调用
`PlaySound('dontstarve/common/staffteleport')`，第 53 帧生成矮星并扣一次耐久与 20 理智；重复点击不重复提交，
施法过程中停止移动，卸下魔杖或开始其他动作会取消尚未提交的召唤。

`getLightStaffController(entity, world)` 在真实物品实体上配置 `SpellCaster`，按法杖自身 ID 选择 `stafflight` / `staffcoldlight`，黄／蓝法杖分别为 20／50 次。`onequip(slotSignal)` 绑定装备生命周期，卸下只解除绑定，耗尽通过实体的库存 owner 移除。`SpellCastActionController` 读取组件和能力标签、共享鼠标动作选择器及真实 `BufferedAction.invobject`，不包含法杖 ID、星体 Manager 或法术函数；异步准备完成后进入状态图，过远先接近，尚未提交的装备替换使旧动作失效。第 53 帧释放临时光效的取消所有权，剩余光效自然结束；第 69 帧解除 busy 并恢复世界输入。

`@dontstarve-web/prefab/stafflight` 的 `StaffLightInstance` 按 `stafflight.lua` 的 `fn()` 组装矮星（`stafflight`）和极光（`staffcoldlight`）：
标签、`heater`、`sanityaura`、`hauntable`、`timer`，矮星另有 `propagator`。`staffLightPrefabs` 提供两颗星的构造与资源声明，由应用注册到全局唯一的 `PrefabEntityManager`（`prefabInstance.ts`）；所有已迁移的 prefab 共用其实体集合、显示生命周期与共享 archive 缓存；存档按组件写入（`components.timer` 即 `timer.lua` 的 `OnSave`）。`PrefabEntityDefinition` 还可以声明 `physics`（`Make*Physics` 与半径）和 `minimapIcon`，`pond` 用它们声明障碍物碰撞和地图图标。

`BuildingPlacer` 显示已预付配方的预览。左键将放置点、旋转及皮肤交给 `Builder.MakeRecipeAtPoint`。`BUILD` 在状态图命中帧重验落点、生成建筑并结算预付配方。右键取消预览后，预付配方仍保存在库存中。`src/placeableBuilding.ts` 的 `MANAGED_BUILDING_PLACERS` 用它；所有建筑（`cookpot`、`bookstation`、`wardrobe`、`campfire`、`nightlight`、`pighouse`、`rabbithouse`，`firepit`，`tent`、`siestahut`、`moonbase`、`moondial`、`sculptingtable`、`winterometer`、`lightning_rod`、`pighead`、`mermhead`、`birdcage`、四种科技建筑，以及容器建筑 `treasurechest`、`pandoraschest`、`icebox`、`dragonflychest`、`dragonflyfurnace`、`saltbox`、`mushroom_light`、`mushroom_light2`）都登记在 `PrefabEntityManager`，由 `building.ts` 的 `buildingPrefab`／`buildingPlacer` 从 `definitions.json` 声明，存档仍写 `components.building`。这些建筑及其预览（`buildingPlacer(declaration, bank)`，bank 与 `buildingPrefab` 相同）都用共享 archive sprite 绘制，AnimState 的符号／build 覆盖和 `SetPercent` 姿态（`winterometer`、`sculptingtable`、`moondial`、`moonbase`、`birdcage`）也由 archive 路径执行，prefab 不选择绘制路径。随建筑生成的子实体（`pighead`／`mermhead` 的 `flies`、`moonbase` 的 `positronbeam_*`、`positronpulse`、`staffcoldlightfx`，`rabbithouse` 的 `rabbithouse_yule` 皮肤的 `rabbithouse_yule_glow_fx`）从 `fn` 收到的共享 `SpriteResources` 声明美术，以 `attachFx` 挂在建筑上。容器建筑在 `fn` 中调用 `MakeBuildingContainer`：`SetPersistData` 先由 `Container.OnLoad` 读入 `components.container`，再在 `inst.OnLoad` 之前登记 `world:<prefab>:<entityId>` 地址，新建的建筑则在 `onSpawned` 登记。
`star_hot.zip` 播放 `appear → idle_loop`，`star_cold.zip` 在 `appear` 后随 `animover` 随机切换三个待机；到期或作祟时走 `kill_light`：
播放 `disappear`、`persists = false`，1 秒后移除。局部光源由 0.1 秒周期任务脉动，半径 33～36 世界单位。
寿命（矮星 1440 秒）在全局 `scheduler` 上的 `extinguish` timer 中计时，休眠不暂停；存档保存落点和剩余寿命。
`spawn(position, saved?)` 同步创建星体，施法提交帧与读档都用它，美术由 display 加载；`update(dt, cameraQuaternion)` 只推进显示，
`exportRecords()` 返回可保存记录，`dispose()` 移除所有星体并释放共享资源。

`c_spawn("pighead")` 和 `c_spawn("mermhead")` 生成可检查、可闹鬼的头部建筑。闹鬼会唤醒头部，4 秒后在非满月时恢复睡眠。烧毁状态通过 `c_save()` 保存在 `components.building.burnt`。

`c_give("book_horticulture")` 或 `c_spawn("book_horticulture")` 取得《园艺学简编版》，无额外参数，`c_save()` 保留耐久。带 `reader` 标签的玩家阅读后，30 单位（DST）内的植物逐株催熟：先一株，之后每隔 0.1～0.4 秒一株，最多 10 株。附近没有可催熟的植物时阅读失败，不耗次数。法术实体 `book_horticulture_spell` 随存档保存并在读档后继续，不能用 `c_spawn` 生成。

`c_give("book_tentacles")` 或 `c_spawn("book_tentacles")` 取得《触手的召唤》，无额外参数，`c_save()` 保留耐久（共 5 次）。带 `reader` 标签的玩家阅读后，在 3～8 单位（DST）外每隔 0.33 秒升起一根触手，共三根，消耗 1 次耐久和 50 点理智。周围没有可用的地面时阅读失败，两者都不扣。

`c_give("willow_ember", 8)` 取得 8 个以太余烬，数量可省略；`c_spawn("willow_ember")` 在鼠标位置生成 1 个，它不能拾取，480 秒后消散。`c_save()` 只保留随身的余烬。余烬的月焰消耗 5 个，持续 5 秒，冷却 13 秒，但施法者要有 `ember_master` 标签、技能 `willow_allegiance_lunar_fire`，以及 `channelcaster` 组件；游戏里的角色目前都没有，也没有法术轮盘，所以还不能在游戏中施放。

`c_spawn("farm_plant_<id>")` 在鼠标位置生成一株农田作物，从种子阶段开始，无额外参数；`<id>` 为 `randomseed`、`asparagus`、`carrot`、`corn`、`dragonfruit`、`durian`、`eggplant`、`garlic`、`onion`、`pepper`、`pomegranate`、`potato`、`pumpkin`、`tomato`、`watermelon`。例如 `c_spawn("farm_plant_corn")`。`randomseed` 发芽时变成按季节加权抽取的作物。作物只有世界形态，`c_give` 会拒绝。空手对未照料的作物左键“对话”即照料，成熟或腐烂后可采摘，用铲子可挖起。农田地皮以外也能生成，但那里没有养分和湿度。`c_save()` 保存阶段与剩余时间、压力、干湿时间、照料状态、巨型／长寿、体型和催熟时间。`c_spawn("domesticplantherd")` 生成作物群的不可见群实体，通常由作物自动创建。

`c_spawn("potato_oversized")` 在鼠标位置生成一个巨型土豆，`c_spawn("potato_oversized_rotten")` 生成腐烂的，都没有额外参数。两者是重物：只能右键拾取，拿起即背在身体槽，移速乘 0.15；锤一下或烧尽就掉落并消失。巨型土豆掉 5 件（2 个 `potato`、2 个 `potato_seeds`，第 5 件 75% 是 `potato`），重 340.2～582.64；`PERISH_MED` 的 4 倍时间后腐烂，在地上变成 `potato_oversized_rotten`，背着时变成 5 个 `spoiled_food`。采摘巨型作物时，它落在玩家脚边，因为没有格子能放它（`Inventory:SetActiveItem`）。腐烂的可以直接采摘，得到 3 个 `spoiled_food` 和 1 份 `potato_seeds`。`c_give("potato_oversized")` 与祭坛部件一样把它放进物品栏的一格（原版 `cangoincontainer = false` 不让它进物品栏），装备后背起。`c_save()` 保存位置或身体槽、新鲜度、`weighable`、`from_plant`、`harvested_on_day` 和 `submersible`。未移植：打蜡（`potato_oversized_waxed`）、健身房、农产品秤和战利品里的 `fruitfly`。

`c_spawn("wateringcan")` 在鼠标位置生成一个空浇水壶，`c_give("wateringcan", count)` 给予指定数量的独立空壶，默认一个。浇水壶装备在手部。右键池塘、绿洲湖、温泉、洞穴水池等水源时执行“装满”，装满后有 40 次用量；用冰装水每块加 1 次。右键着火、闷烧或枯萎的目标，或者农田地皮上的点，会进入 `pour` 状态，在第 24 帧浇水并消耗 1 次：熄灭 2.25 范围内的火和闷烧，给可枯萎植物 30 秒保护，并让带温度组件的实体降温 5 度；浇在农田地皮上时，该格土壤湿度增加 25（上限 100），地面显示湿土。玩家不受影响。壶里没水时动作失败，不出水也没有声音。空壶可以当燃料（15 秒），也能被点燃，烧完留下灰烬。支持 `wateringcan_cactus` 和 `wateringcan_rustic` 皮肤。`c_save()` 保留 ID、地面位置、皮肤、湿度和用量，空壶的 0 次用量也会保存。

`c_spawn("multitool_axe_pickaxe")` 在鼠标位置生成多用斧镐。`c_give("multitool_axe_pickaxe", count)` 给予指定数量的独立工具，默认一把。它装备在手部，可砍伐、采矿和处理要求硬质工具的目标，效率均为 4/3。满耐久 800，砍伐、采矿、武器命中分别消耗 1、3、1 点，基础伤害为 42.5。支持 `multitool_axe_pickaxe_pickaxeaxe` 皮肤，入水切换漂浮帧并显示两层波纹。`c_save()` 保留 ID、地面位置、皮肤、耐久和湿度。

`c_spawn("pickaxe_lunarplant")` 在鼠标位置生成亮茄粉碎者。`c_give("pickaxe_lunarplant", count)` 给予指定数量的独立工具，默认一把。它装备在手部，可锤击和采矿（效率均为 4/3，能处理要求硬质工具的目标），满耐久 600，锤击、武器命中各消耗 1 点，采矿消耗 `HAMMER_USES / PICKAXE_USES`（25/11）点，所以耐久以 1/11 为步长。基础伤害 32.5、位面伤害 10，对 `shadow_aligned` 目标伤害 ×1.1；头戴 `lunarplanthat` 时套装加成把伤害乘 1.1、位面伤害 +5，换下帽子即取消。耐久用尽时不消失：从手上卸回物品栏，播放 `broken`，加 `broken` 标签，移除 `equippable`、`tool`、`weapon`，不能再装备；`forgerepairable`（材料 `lunarplant`）的修复回调恢复这些组件。用修复包 `lunarplant_kit` 修复，见下条。没有原版皮肤。`c_save()` 保留 ID、地面位置、耐久（含 0 和小数步长）和湿度，0 耐久读档后仍是损坏形态。

`c_spawn("bomb_lunarplant")` 在鼠标位置生成亮茄炸弹。`c_give("bomb_lunarplant", count)` 给予指定数量，默认一个，每堆最多 20 个；手上已拿着同种炸弹时先补进手里的那一堆。整堆装备在手部，右键地面或目标执行 `TOSS`（8 格内走近后投掷），左键攻击目标时也会投出，每次扔出一个。炸弹沿抛物线飞行，落地爆炸：半径 3 格内的生物受到 200 点位面伤害并把投掷者当作目标，可工作的物体扣 10 点工作量；玩家投出时不伤害其他玩家。扔出的炸弹不入档。没有原版皮肤。爆炸特效 `bomb_lunarplant_explode_fx` 由爆炸生成，不能单独 `c_spawn`。`c_save()` 保留 ID、地面位置、数量（含手上的整堆）和湿度。手柄瞄准圈与泛光未接入。

`c_spawn("pumpkin_bomb")` 在鼠标位置生成南瓜炸弹，`c_give("pumpkin_bomb", count)` 给予指定数量，默认一个，每堆最多 20 个。装备、投掷和存档同亮茄炸弹。落地爆炸：3.5 单位（DST）内的目标受到 50 点伤害，可工作的物体扣 4 点工作量，并把目标击退；玩家投出时其他玩家不受伤，但仍收到击退事件（玩家的击退动作没有移植）。有 10% 的几率掉落 `pumpkin_seeds`。

`c_spawn("beef_bell")` 在鼠标位置生成皮弗娄牛铃，`c_give("beef_bell", count)` 放入物品栏（不堆叠）。拿着铃铛对野生皮弗娄牛使用 `USEITEMON`（建立联系），摇铃第 15 帧时绑定：牛跟随持铃者，铃铛换成 `idle2` 动画与 `beef_bell_linked` 图标，并带 `nobundling` 标签。已绑定的铃铛在物品栏右键 `STOPUSINGITEM`（断开联系）。牛已有主人、牛已死亡或身上另有已绑定的铃铛时不能绑定；捡起第二个已绑定的铃铛会丢下先前那个。`c_save()` 把绑定的牛存进铃铛的 `beef_record`（世界实体列表中不再单独出现），读档后重新生成并绑定。皮肤 `cowbell_round`。命名、骑乘、驯化和牛的服饰没有移植。

`c_spawn("voidcloth_umbrella")` 在鼠标位置生成暗影伞。`c_give("voidcloth_umbrella", count)` 给予指定数量的独立暗影伞，默认一把。它装备在手部，`MAGIC` 燃料 7200 秒，佩戴时每秒消耗 1（酸雨时改为恢复 1），防水 1，佩戴者阴影变为 2.2×1.4，并带手持特效 `voidcloth_umbrella_fx`（随装备生成，不能单独 `c_spawn`）。放在地上可开关（`TURNON`／`TURNOFF`，冷却 0.5 秒）：打开时形成半径 16 的雨罩，罩内免雨，燃料每秒消耗 1.5，附近玩家掉理智，且不能捡起；放入物品栏或漂在水上时自动关闭。燃料耗尽后不消失，变为损坏形态并失去 `equippable`，手持时先放回物品栏再发 `umbrellaranout`；`forgerepairable` 只接受虚空布料修补套件 `voidcloth_kit`，该套件未移植。`c_save()` 保存剩余燃料（满燃料不写）、雨罩开关和湿度，读档后打开的雨罩直接处于展开状态。没有原版皮肤。

`c_spawn("nightstick")` 在鼠标位置生成晨星锤（`nightstick.ts`，光源在 `nightstickfire.ts`）。`c_give("nightstick", count)` 给予指定数量的独立晨星锤，默认一把。装备在手部，伤害 28.9，攻击带电：干燥目标 1.5 倍，潮湿目标最多 2.5 倍，绝缘目标 1 倍，命中时有电火花，能让可触电的生物触电。只有拿在手里才发光并消耗燃料（360 秒），不能添加燃料，只能拿着它右键点发电机 `winona_battery_low` 充电（`CHARGE_FROM`，电量不足时充一部分）；耗尽后消失。皮肤 `nightstick_swamp`。`c_save()` 保存 ID、位置、皮肤、燃料和湿度。

`c_spawn("lunarplant_kit")` 在鼠标位置生成亮茄修补套件。`c_give("lunarplant_kit", count)` 给予指定数量，默认一个，每堆最多 10 个。把它拖到耐久不满的亮茄装备（当前只有 `pickaxe_lunarplant`）上右键执行 `REPAIR`（长动作）：目标耐久回满，损坏形态随之恢复，套件消耗一个，玩家收到 `repair` 事件。目标在水面漂浮或玩家搬运重物时不提供该动作；耐久已满时动作失败，不消耗套件。配方需要月亮锻造台，未移植，只能用调试命令获得。`c_save()` 保留 ID、地面位置、堆叠数和湿度。

`c_spawn("bandage")` 在鼠标位置生成蜂蜜药膏。`c_give("bandage", count)` 给予指定数量，默认一个，每堆最多 40 个。在物品栏中使用（`INVENTORY.healer`）给自己 `HEAL`，拖到其他有 `health` 的生物上（`USEITEM.healer`）给对方 `HEAL`：长动作 1 秒（带 `fasthealer` 标签时 0.5 秒）后回复 30 点生命（`HEALING_MEDLARGE`）并消耗一个。不能被治疗的对象（`health.canheal` 为假，如鬼魂）不提供该动作；目标已死亡或是鬼魂时动作失败，不消耗药膏。未移植：`efficientuser` 的倍率、`maxhealer`、骑乘分支、`ExtraHealRange`、控制器下的“治疗自己”字样。`c_save()` 保留 ID、地面位置、堆叠数和湿度。

`c_spawn("healingsalve")`、`c_spawn("bandage_butterflywings")`、`c_spawn("tillweedsalve")` 在鼠标位置生成治疗药膏、扑腾绷带和犁地草膏，`c_give(<ID>, count)` 给予指定数量，默认一个，每堆最多 40 个。用法与蜂蜜药膏相同（`HEAL`）：治疗药膏回复 20（`HEALING_MED`）；扑腾绷带回复 `HEALING_MEDSMALL` 乘配方中蝴蝶翅膀的数量（3），即 24，沃尔特的 `walter_camp_firstaid` 技能另加 10 点理智，技能树未移植，所以不加；犁地草膏立即回复 10，并给目标挂上 `tillweedsalve_buff`：之后每 3 秒回复 1 点，持续 60 秒（多一帧），共 20 点，持续期间再用一次会重新计时，目标死亡时结束。玩家变成鬼魂时 `debuffable` 停用并清除所有增益，复活后恢复。`c_save()` 保留物品的 ID、地面位置、堆叠数和湿度；玩家身上的 `tillweedsalve_buff` 随玩家的 `stats.debuffable` 保存，读档后按剩余时间继续。其他生物身上的增益不入档。`c_spawn("healingsalve_acid")`、`c_spawn("healingsalve_fumarole")` 生成黏糊糊的药膏和避火膏，`c_give` 同上。两者都回复 20，并带 `healerbuffs` 标签：不能治疗的目标也会出现 `HEAL`，只加增益、不加生命。黏糊糊的药膏给目标挂 `healingsalve_acidbuff`（`acidrainimmune` 标签），避火膏挂 `healingsalve_fumarolebuff`（`health.externalfiredamagemultipliers` 为 0）。两者都持续 240 秒：Lua 的 `buff_OnExtended` 都读 `HEALINGSALVE_ACIDBUFF_DURATION`，`HEALINGSALVE_FUMAROLEBUFF_DURATION` 只存不用。再次使用会重新计时；结束时目标说出 `ANNOUNCE_HEALINGSALVE_ACIDBUFF_DONE`／`ANNOUNCE_HEALINGSALVE_FUMAROLEBUFF_DONE`，死亡时结束且不说话。玩家身上的增益存剩余秒数（`remaining`），读档后继续。`Health:GetFireDamageScale` 读取这个倍率，所以避火膏期间火焰不造成伤害；避火膏还给有 `temperature` 组件的目标（玩家）加 60 夏季隔热（`temperature:SetInsulationModifier`）。未移植：`RemoveOnDespawn` 的调用方（玩家迁移离开）、`TransferComponent`。

`c_spawn("glasscutter")` 在鼠标位置生成玻璃刀。`c_give("glasscutter", count)` 给予指定数量的独立玻璃刀，默认一把。装备在手部，满耐久 75，基础伤害 68。带有 `shadowsubmissive` 的目标受到 1.25 倍伤害，攻击纯暗影目标消耗 0.5 点耐久，其他命中消耗 1 点。入水切换到浮动姿势并显示两层波纹。支持 `glasscutter_mystical` 与 `glasscutter_terraprisma`。`c_save()` 保存 ID、位置、皮肤、耐久和湿度。

`c_spawn("ruins_bat")` 在鼠标位置生成铥矿棒，`c_give("ruins_bat", count)` 给予指定数量的独立铥矿棒，默认一把。装备在手部，伤害 59.5，耐久 200 次，用完即移除；手持时移速 ×1.1，暗影等级 2。没有浮动组件，掉进水里会沉。皮肤为 `ruins_bat_an`、`ruins_bat_arcane`、`ruins_bat_heavy`。每次命中有 20% 几率在目标（目标已失效时为持有者）2 单位外可站立、不靠近洞口的一点召出 `shadowtentacle`，三个方向都不行时不召出。`c_save()` 保存 ID、位置、皮肤、耐久和湿度。

`c_spawn("ocean_trawler_kit")` 在鼠标位置生成海洋拖网捕鱼器套装，`c_give("ocean_trawler_kit", count)` 给予指定数量的独立套装（不可堆叠）。拿在鼠标上右键部署，落点周围 1.2 单位须全是水面且没有船或其他实体；部署后变为 `ocean_trawler`。套装皮肤 `ocean_trawler_pirate_kit` 部署出 `ocean_trawler_pirate`。`c_spawn("ocean_trawler")` 直接生成捕鱼器，`c_give("ocean_trawler")` 被拒绝。捕鱼器有 4 格，收可烹饪物品和海鱼；右键放下或升起，放下时不能打开容器；网满后再捕到的鱼可能带着全部渔获逃走，升起后左键修理。海鱼和 `schoolspawner` 未移植，目前捕不到鱼。`c_save()` 保存 ID、位置、皮肤、容器和渔网状态。

`c_spawn("shadowtentacle")` 在鼠标位置单独生成一条暗影触手，不接受额外参数，也不支持 `c_give`。由铥矿棒召出时，它攻击棒子命中的目标：伸出 0.75 秒后若目标在 2 单位内就攻击，两次命中各 34 点伤害，收回后移除；被它打中且正以它为目标的生物会转而攻击棒子的持有者。单独生成时没有目标，保持不可见的 `idle`，9 秒后移除。被打死后 2 秒开始淡出并消失。它不写入存档。

`c_spawn("staff_tornado")` 在鼠标位置生成天气风向标，`c_give("staff_tornado", count)` 给予指定数量的独立法杖，默认一把。装备在手部，耐久 15 次，皮肤 `tornado_stick_crow`。装备后右键可砍、挖、锤、采的目标，或玩家能攻击的战斗目标，执行 `CASTSPELL`（`quickcastspell`，第 5 帧生效），在玩家与目标连线的 15% 处放出一个 `tornado` 并消耗 1 次耐久，用完即移除。`c_save()` 保存 ID、位置、皮肤、耐久和湿度。

`c_spawn("tornado")` 单独生成一个龙卷风，不接受额外参数，也不支持 `c_give`。它冲向施法目标，在 3 单位内徘徊，对周围 3 单位内的生物造成 7 点伤害，并对可砍、挖、锤、采的物体各做 2 点工作；5 秒后播放 `tornado_pst` 并移除。单独生成时没有施法者和目标，只在原地。它不写入存档。未接入：PvP 伤害倍率（项目只有一名玩家）。

`c_spawn("krampus_sack")` 在鼠标位置生成坎普斯背包。`c_give("krampus_sack", 2)` 给予两个独立背包，省略数量时给予一个。装备到身体槽会打开 Lua 的 2 列 × 7 行侧边容器，卸下即关闭，背包不能放入储物容器。地面显示原版美术和小地图图标，`reskin_tool` 支持 `krampus_sack_basket`、`krampus_sack_garden` 和 `krampus_sack_voidbag`。执行 `c_save()` 后，读档会恢复背包的身份、地面位置或装备槽、皮肤，以及包内物品的槽位和数量。

`c_spawn("moondial")` 生成的月晷可以检查并按月相更新反光和灯光。放置、锤击和月相切换的动画与声音由 `SGmoondial` 驱动，皮肤和建筑位置沿用现有存档格式。

`c_spawn("livingtree")` 在鼠标位置生成正常活木树，无额外参数。`c_give("livingtree")` 会被拒绝。树干有 20 点 `CHOP` 工作量，倒下时按镜头右向和砍伐者的位置决定倒向及掉落位置。树桩可 `DIG` 一次，烧焦树可 `CHOP` 一次。`c_save()` 保留实体 ID、位置、树桩、烧焦及月雹积层状态，读回时按 Lua 选择外观。

`c_spawn("dropperweb")` 在鼠标位置生成落网，无额外参数；它没有美术，只能从小地图图标和周围 5 单位的地面蛛网看到。`c_give("dropperweb")` 会被拒绝。`c_save()` 保留实体 ID、位置、血量和巢内蜘蛛数；蛛网不入档，读回后由落网重新铺出。

`c_spawn("weed_forgetmelots")` 在鼠标位置生成一株刚长出的必忘我，无额外参数；不要求站在农田上，但只有农田才有养分和水分，也只有农田能让它扩散。`c_spawn("weed_forgetmelots_respawner")` 生成看不见的重生器，960–2400 秒后若脚下或 3 单位内有可耕的农田就长出杂草，随后消失。两者的 `c_give` 都会被拒绝；`c_give("forgetmelots", 5)` 放入采得的花，数量默认 1。`c_save()` 保留杂草的 ID、位置、生长阶段与剩余时间、扩散计时、是否成熟过、魔法生长、干湿累计和可否照料，以及重生器的剩余时间。

`c_spawn("fissure")`、`c_spawn("fissure_lower")`、`c_spawn("fissure_grottowar")` 在鼠标位置生成影怪裂缝，分别用于一般洞穴、遗迹和月亮洞窟，无额外参数；`c_give` 会拒绝。bank／build 分别为 `nightmare_crack_upper`、`nightmare_crack_ruins`、`fissure_grottowar`，另挂一个 `.fx` 子实体。标签 `blocker`、`okayforarena`。外观跟随影怪阶段：生成时直接进入当前阶段，之后阶段变化最多延迟 2 秒；`calm` 关闭且没有碰撞，`warn`／`dawn`／`wild` 打开并发光（半径 2／2／5）。`wild` 和 `dawn` 放出一只影怪：35% 抽稀有，其中 40% 为 `ruinsnightmare`，其余为 `nightmarebeak`；非稀有为 `crawlingnightmare`。`fissure_grottowar` 把 `war_home` 传给放出的影怪；设置它的 `grottowarmanager` 未移植，因此只有导入的存档带有该位置。`fissure`、`fissure_lower` 的受控裂隙、恐惧石和临时裂缝由 `shadowthrallmanager` 触发，该组件未移植，游戏中不会出现。`c_save()` 保存 ID、位置、`childspawner`、`worldsettingstimer`，前两种另存 `workable` 和 `temp`，`fissure_grottowar` 另存 `knownlocations`。

`c_spawn("slurtlehole")` 在鼠标位置生成蛞蝓龟窝，无额外参数；`c_give("slurtlehole")` 会被拒绝。它使用 `anim/slurtle_mound.zip` 的同名 bank／build，循环 `idle`，半径 2 DST 单位的障碍碰撞，小地图 `slurtle_den.png`。标签 `blocker`、`cavedweller`、`hostile`、`explosive`、`structure`。350 点生命；受击播放 `hit` 后回到 `idle`；死亡移除出怪组件，播放 `break` → `idle_broken`，0.66 秒后掉落战利品并播放爆炸声；被点燃时播放循环 `shake`、释放巢内生物并在 15 秒后地震结束时恢复出怪；烧尽后由 `explosive` 爆炸并移除。`c_save()` 保存 ID、位置、`health`（`current`／`maximum`）、`childspawner`（巢内数量、在外 ID、出怪／再生标志与计时）和 `worldsettingstimer` 的两个计时器。爆炸时生成 `explode_small_slurtlehole`。受击放出一只、点燃时放出巢内生物；每次按 10% 概率抽中 `snurtle`，它走出窝口并以窝为家，窝没有着火时可以回家。其余抽中 `slurtle`，同样以窝为家，并以打窝的人为目标；项目尚无地震系统推送 `endquake`。`Cluster_1` 地表和洞穴都没有该实体。

`c_spawn("oar")` 在鼠标位置生成一把木桨，无额外参数。`c_give("oar", count)` 向物品栏添加木桨，`count` 可省略，默认为 1。新木桨有 500 点耐久，每把占一格，可拾取、丢下或装备到手部。共享的 `PrefabEntityManager` 读取由 `pnpm extract:lua --prefab oar` 生成的配置，以 `oar.zip` 的同名 bank 和 build 播放一次 `idle`。落在海面时木桨沿用该 bank，湿度至少为 75，前后水波随木桨休眠与唤醒。耐久归零时发送适用的 `toolbroke` 事件并移除木桨。燃烧、熄灭、烧成灰以及作祟抛飞复用现有组件逻辑。`c_save()` 保存 ID、地面位置或所在槽、磨损后的 `finiteuses.uses`、非默认的 `inventoryitemmoisture` 和皮肤（`oar_invisible`、`oar_swamp`）。默认地表存档导入 8 把。站在船上装备后，右键船外的水面划船，见 `boat`。

`c_spawn("bedroll_straw")` 在鼠标位置生成一卷草席，无额外参数。`c_give("bedroll_straw", count)` 向物品栏添加草席，`count` 默认为 1，每格最多叠 10 卷。共享的 `PrefabEntityManager` 读取 `pnpm extract:lua --prefab bedroll_straw` 生成的配置，以 `swap_bedroll_straw.zip` 播放单帧 `idle`；落在海面时不换 bank，挂上前后两层水波。草席可作燃料（180 秒），能被点燃（10 秒）并向周围蔓延，作祟时被抛飞。夜晚在物品栏对草席执行“睡觉”（`SLEEPIN`）时，`onuse` 把玩家的 `swap_bedroll` 换成草席，`SGwilson` 进入 `bedroll` 状态：先播 `action_uniqueitem_pre`，再排队 `bedroll`，第 20 帧播放铺草席声，队列播完后入睡并循环 `bedroll_sleep_loop`，每次睡眠 tick 回复 0.5 点生命、2/3 点理智并消耗饥饿。白天、饱食度低于 25 或 `sleepingbaguser` 拒绝时，说出对应台词并回到 `idle`。移动或天亮会叫醒玩家，醒来播放 `bedroll_wakeup`，`onwake` 从堆叠里用掉一卷。状态图里起火和受火伤叫醒的分支已移植，但玩家还没有 `burnable`，也没有地方推送 `firedamage`，所以目前不会触发。`c_save()` 保存 ID、地面位置或所在槽，以及数量和湿度。默认地表存档导入 2 卷，洞穴 0 卷。洞穴、附近有危险时拒绝睡觉（`IsNearDanger`）和睡觉时手持物品的手臂处理尚未移植。

`c_spawn("bundle")` 在鼠标位置生成一个空捆绑包，无额外参数；`c_give("bundle")` 把它放进物品栏，每格一个，不可堆叠。`c_spawn("bundlewrap")`／`c_give("bundlewrap", count)` 生成或给予捆绑包装，`count` 默认为 1，每格最多叠 20 张。两者读取 `pnpm extract:lua --prefab bundle`／`--prefab bundlewrap` 生成的配置，使用 `bundle.zip`：包装播 `idle`；捆绑包刚生成时播 `idle_large`、图标 `bundle_large`，装入物品后按件数换尺寸（1 件 small，2～3 件 medium，4 件 large），同时换动画与图标（皮肤包换成 `<皮肤>_<尺寸>`）。捆绑包有 6 个原版皮肤，`bundle_metal` 打包和拆开时播自己的音效。对地上的捆绑包右键或在物品栏里执行“打开”（`UNWRAP`），`SGwilson` 进入 `dolongaction`，完成时把包里的物品放到地上：手持时放在玩家朝向前方 1 单位的可行走处，在地上时放在包的位置，物品带半速随机抛出；同时留下一张 `waxpaper`、播放 `bundle_unwrap` 特效和打包音效，然后移除捆绑包。捆绑包燃烧时不能打开（失去 `unwrappable` 标签，熄灭后恢复），烧完时直接打开，只留下 `ash` 和包里的物品，不留蜡纸。包装可作燃料（45 秒），两者都能被点燃并向周围蔓延，作祟时被抛飞。`c_save()` 保留 ID、位置或所在槽、包装的数量与湿度，以及捆绑包里每件物品的完整存档记录（数量、新鲜度等）和来源 session。默认地表存档导入 1 个捆绑包（`bundle_kitchen` 皮肤，内装 10 杯香蕉冰沙），洞穴 0 个；包装 0 张。

在物品栏里对包装执行“使用”（`BUNDLE`，右键），`SGwilson` 进入 `bundle`（`wrap_pre` 接循环的 `wrap_loop`，来自 `player_wrap_bundle.zip`），第 9 帧由玩家的 `bundler` 从堆里取走一张包装、生成不存档的 `bundle_container`（挂在玩家下）并打开 2×2 容器界面（`ui_bundle_2x2.zip`），然后进入 `bundling`。容器四格不收捆绑包、带容器的物品和不可替换物品。界面上的“打包”按钮（`WRAPBUNDLE`）在容器为空时让角色说 `ACTIONFAIL.WRAPBUNDLE.EMPTY`（威尔逊“我需要有东西来打包。”，沃拓克斯“我需要一些捆绑材料。”）；有物品时关闭界面进入 `bundle_pst`，0.7 秒后把容器里的物品包成与包装同皮肤的捆绑包（`bundlewrap_kitchen` 包出 `bundle_kitchen`）放进物品栏，播 `wrap_pst` 回到待机。打包中走开、被打断或进入别的状态都会停止打包：容器里的物品和一张同皮肤的包装还回物品栏。`c_save()` 在 `players.local.bundler` 保存进行中的打包（包装、产物、产物皮肤和容器里的物品）；读档后这些物品留在未打开的容器里，下次开始打包时先还给玩家，与原版服务器存档后重进一致。偷看包内物品（`PEEKBUNDLE`／`PeekInContainer`）、黑暗中看不见自己时停止打包（`CanEntitySeeTarget` 的光照查询）以及礼物的延时拆开尚未移植。

`c_spawn("moon_altar_crown")` 在鼠标位置生成一块未激活天体贡品，无额外参数。`c_give("moon_altar_crown")` 与其他祭坛部件一样把贡品放进物品栏的一格（原版 `cangoincontainer = false` 不让它进物品栏，本项目沿用部件可入栏的处理），从物品栏装备后背起。贡品与 `moon_altar_glass`／`_seed`／`_idol` 共用 `moonAltarPiecePrefab`（`makepiece`）。它由共享的 `PrefabEntityManager` 生成；`pnpm extract:lua --prefab moon_altar_crown` 生成的配置提供 ID，测试用它核对标签、符号、移速与碰撞。贡品以 `moon_altar_pieces.zip` 播放单帧 `anim`，build 为 `swap_altar_crownpiece`。地上的贡品是小型重物障碍（`MakeSmallHeavyObstaclePhysics`，半径 0.1）：被拿起时转为物品碰撞，落地 0.5 秒后变回障碍，身边有角色时等他们离开再恢复体积。贡品带 `heavy` 标签，只能用右键 `PICKUP` 拿起，拿起即装备到身体槽：`inventory:IsHeavyLifting()` 为真，玩家用 `swap_altar_crownpiece` 覆盖 `swap_body`，移速乘 `walkspeedmult` 0.15，`SGwilson` 进入 `heavylifting_start`（`heavy_pickup_pst`），待机、行走、说话和迁移改用 `player_encumbered.zip` 的 `heavy_*` 动画，不能做表情、不会滑倒；动作选取压入优先级 10 的 `HeavyLiftingActionFilter`，只保留 `encumbered_valid` 的动作（如 `DROP`、`REPAIR`、`WALKTO`、`LOOKAT`、`MIGRATE`、`JUMPIN`），也没有攻击目标。`DROP` 走 `heavylifting_drop`，第 10 帧放下；卸下后进入 `heavylifting_stop`。装备手持物会把贡品扔到地上，背起贡品时手持物收回物品栏；在物品栏界面卸下贡品会把它丢在地上。受击、滑倒和死亡强制放下。`c_save()` 保存 ID、地面位置、物品栏格或身体槽，以及 `submersible.force_no_repositioning`。未移植：`moon_altar_cosmic`（贡品的 `_socket_product` 因此留空，月亮裂隙拒绝它）、沉入海底与打捞、骑乘时的分支和大力士的 `heavy_walk_fast`。


`c_spawn("magician_chest")` 在鼠标位置生成魔术师箱子。只有世界建筑形态，`c_give("magician_chest")` 会被拒绝。打开任意魔术师箱子或暗影切斯特都可使用当前分片的同一组 12 格。箱子被敲击时关闭，敲毁时掉落配方材料并播放木制坍塌特效。烧毁后不能再打开。`c_save()` 保留箱子的位置、皮肤、烧毁状态和月雹积层，储物内容随 `shadow_container` 保存。原版配方需要 `shadowmagic` 标签。见 [Lua 录制和移植核对](../../tools/lua-extractor/magician-chest-port.md)。

`c_spawn("hutch")` 在鼠标位置生成普通哈奇，`c_give("hutch")` 会被拒绝。九格储物容器内有荧光果就点亮诱饵。荧光果加带 `pointy` 标签的物品（如玻璃刀）可变为 FUGU 并消耗该物品的耐久反伤，荧光果加独奏乐器可变为 MUSIC、播放音乐、消耗乐器燃料并生成三个地面辉光。容器打开时先处理电池效果，关上后再判定形态。两种材料都满足时优先 FUGU。`c_give("onemanband")` 可取得独奏乐器的地面与储物形态。`c_save()` 保存哈奇的 ID、位置、皮肤、生命、非默认形态及逐格物品。默认 Master 为零只，Caves 为一只。

`c_spawn("hutch_fishbowl")` 在鼠标位置生成星空（`prefabs/hutch_fishbowl.lua` 的 `fn`），`c_give("hutch_fishbowl")` 把它放进物品栏，都不接受额外参数。每格只放一个。美术用 `anim/hutch_fishbowl.zip` 的 bank `fishbowl`、build `hutch_fishbowl`，单朝向，循环 `idle_loop`；小地图 `hutch_fishbowl.png`（优先级 7），会下沉，标签 `hutch_fishbowl`、`irreplaceable`、`nonpotatable`。皮肤 `hutch_fishbowl_fantasy`、`hutch_fishbowl_swamp` 换成 `hutch_fantasy`／`hutch_swamp` build 和对应图标，生成的哈奇也带这个皮肤。

生成 1 秒后（`FixHutch`）星空在世界里找哈奇：找到就成为它的领队；没有时，在物品栏里会在 30 单位内找一处可走、不靠近洞口的地面（12 次尝试）生成哈奇并让它面向星空，在地面上则等待。哈奇死亡后鱼死去（`die` 后循环 `dead`，图标 `hutch_fishbowl_dead.tex`，检查显示 `WAITING`），480 秒后重生；剩余时间在地面上到期时鱼复活（`revive` 后回到 `idle_loop`），放进物品栏 1 秒后开始重生。`c_save()` 导出后重载可恢复 ID、位置、皮肤、重生剩余时间（读档时剩余时间大于 0 就直接显示死鱼）和 `leader` 的跟随者，在地面和物品栏里都一样。默认 `Cluster_1` 的 Master 为 0，Caves 为 1。未接入：`inspectable:RecordViews()`（图鉴记录）；找生成点不检查视线（`check_los`）。

`c_spawn("stagehand")` 在鼠标位置生成舞台之手，语法为 `c_spawn("stagehand")`，不需要额外参数。`c_give("stagehand")` 会被拒绝。它从四向、非循环的躲藏动画开始，夜间按 Lua 寻找灯火，受锤时播放对应姿势的动画。燃烧时 `campfirefire` 跟随 `swap_fire`，熄灭按状态图帧点处理。`c_save()` 保留 ID、变换、已有皮肤和月雹积层；锤击计数在读回时重置。当前项目尚无 `endtable_blueprint` 实体和主动月雹天气，蓝图掉落请求没有对应实体，存档中的积层可显示并随游戏时间消退。

`c_spawn("grassgekko")` 在鼠标位置生成草壁虎，无额外参数；`c_give("grassgekko")` 会被拒绝。草壁虎由 `grassgekko.ts` 按 `generated/grassgekko.schema.ts` 组装：`grassgecko.zip` 的 bank `grassgecko`，build `grassgecko` 与冰冻用的 `frozen.zip`，四向，从 `idle_loop` 开始。`SGgrassgekko` 驱动动画，冰冻、睡眠、受击、触电、死亡等共用状态来自 `stategraphs/src/commonstates.ts`。`grassgekkobrain` 先检查恐慌和电栅栏，再远离 7 码内带 `scarytoprey` 的实体和玩家（12 码外停止），否则在 `herd` 位置附近游荡。第一次逃跑时进入 `scare`，第 4 帧掉一份 `cutgrass` 作尾巴，同时启动 960 秒的 `growTail` 计时；尾巴图层在离开该状态时隐藏。计时结束后，下一次进入 `idle` 会转入 `regrow_tail` 并重新显示尾巴。附近没有玩家、没有战斗目标、不下雨且不在忙碌状态时会小睡（不分昼夜），下雨或睡够时醒来；小睡间隔和时长按 Lua 随机抽取。`c_save()` 保存 ID、位置、`health`、`knownlocations.herd`，以及进行中的 `timer.growTail`（剩余时间、暂停状态、初始时长）。读回时，若有 `growTail` 计时则视为没有尾巴并隐藏尾巴图层。默认 `Cluster_1` 地表有 85 只，洞穴没有。未接入：草丛变壁虎、尸体状态、触电特效、脚步声以及角色燃烧特效。燃烧时自身的 `propagator` 每 0.5 秒造成 `heatoutput * 0.5` 点火焰伤害，乘以植物生物的 `fire_damage_scale` 1.25。

`c_spawn("mandrake_active")` 在鼠标位置生成活曼德拉草，无额外参数；`c_give("mandrake_active")` 会被拒绝。它由 `mandrake_active.ts` 按 `generated/mandrake_active.schema.ts` 组装：`mandrake.zip` 的 bank 与 build `mandrake` 和冰冻用的 `frozen.zip`，四向，从 `idle_loop` 开始。`SGMandrake` 驱动 `idle`、`picked`、`plant`、`ground`、`hit`、`death` 及共用的行走、冰冻、触电状态；`mandrakebrain` 先检查恐慌和电栅栏，再跟随领队（2～8 码）、面向领队，否则游荡。没有领队时每秒在 5 码内找最近的活着的玩家作领队，开始跟随后停止寻找、停止跟随后恢复。被采摘（`onpicked`）后进入 `picked` 并立即找领队，0.87 秒后若是白天则死亡；每天开始时尝试重新种下（`mandrake_planted` 未移植，所以只在燃烧或冰冻重试超过 5 次后按白天检查死亡）。死亡动画结束时在原地生成生曼德拉草并保持死亡动画的最后一帧（`AnimState:SetTime` 移植为 `SetPercent("death", 1)`）。燃烧中死亡时第 21 帧熄火并移除自身（`cookedmandrake` 未移植，不生成熟曼德拉草也不催眠）。`c_save()` 保存 ID、位置和 `health`；默认 `Cluster_1` 的地表与洞穴都没有活曼德拉草。未接入：角色燃烧特效和触电特效。

`c_spawn("mandrake")` 在鼠标位置生成生曼德拉草（地面动画 `object`），`c_give("mandrake", count)` 给出最多 40 个的堆叠。它可食用（`VEGGIE`，生命 60，饥饿 75），可交易，放入物品栏时播放 `object`。吃下后，吃的人播放 `dontstarve/creatures/mandrake/death`，0.5 秒后让 15 码内的目标入睡：玩家收到 `yawn`（不开 PVP 时只影响吃的人自己），先打哈欠，再昏倒，有 `sleeper` 的生物 `AddSleepiness(7, 10 + random)`，冰冻的跳过，其余带 `sleeper` 标签的收到 `knockedout`。`c_save()` 保留位置、ID 和堆叠数。未接入：`cookable`（产物 `cookedmandrake` 未移植），以及 `pinnable`、`fossilizable` 和骑乘的分支。

`c_spawn("fruitdragon")` 在鼠标位置生成沙拉蝾螈
`c_spawn("fruitdragon")` 在鼠标位置生成沙拉蝾螈，无额外参数；`c_give("fruitdragon")` 会被拒绝。沙拉蝾螈由 `fruitdragon.ts` 按 `generated/fruitdragon.schema.ts` 组装（从 `prefabs/fruitdragon.lua` 的 prefab scaffold 移植）：`fruit_dragon.zip` 的 bank `fruit_dragon`，build `fruit_dragon_build`、成熟后的 `fruit_dragon_ripe_build` 与冰冻用的 `frozen.zip`，四向，从 `idle_loop` 开始；成熟时换 build 并把攻击力从 30 提到 50。`SGfruitdragon` 驱动动画，行走、奔跑、受击、死亡、睡眠、冰冻、触电等共用状态来自 `stategraphs/src/commonstates.ts`。`fruitdragonbrain` 先检查恐慌和电栅栏；输掉挑战后逃离其他沙拉蝾螈；有战斗目标时追打（12 码内）；有家（`entitytracker.home`，附近放热且不是怪物的 `HASHEATER` 实体，每 3 秒按 Lua `FindNewHome` 重选）时，家可被拿起就跟随，否则在家附近游荡，夜间靠得更近；没有家时随意游荡。有家的沙拉蝾螈会挑战 6 码内没有恐慌、没有目标的其他沙拉蝾螈：`challenge_attack` 循环 2～4 次不造成伤害，按 `CHALLENGE_WIN_CHANCE` 决出胜负，输家恐慌 6 秒、忘记家并推送 `lostfruitdragonchallenge`。成熟且 `fire_cd` 计时结束时用 `attack_fire`：第 16 帧点亮自身光源，第 20 帧对 3 码内（加对方物理半径）有生命或可点燃的实体造成 25 点火焰伤害（`Health:DoFireDamage`）并点燃无燃料的可燃物，第 37 帧熄灭，6 秒冷却。夜间在家附近小睡：入睡时转为未成熟，睡眠中每秒回复 5 点生命，醒来后重新成熟。`c_save()` 保存 ID、位置、`health`、`_is_ripe`、进行中的 `timer.panicing` / `timer.fire_cd` 和 `entitytracker.home`；读回时按 `_is_ripe` 恢复 build。默认 `Cluster_1` 地表有 14 只，洞穴没有。落水、坠入虚空和被击退的表现与蜘蛛相同（见 `c_spawn("spider")`），但不会变湿。未接入：`GOHOME` 动作、脚步声、尸体状态和调试字符串。

`c_spawn("crawlinghorror")`、`c_spawn("terrorbeak")` 在鼠标位置生成暗影生物（爬行恐惧、尖嘴暗影），无额外参数；`c_give` 会被拒绝。两者由 `shadowcreature.ts` 按 `generated/crawlinghorror.schema.ts`、`generated/terrorbeak.schema.ts`（`prefabs/shadowcreature.lua` 的 `MakeShadowCreature`）组装：`shadow_insanity1_basic.zip` / `shadow_insanity2_basic.zip`，四向，半透明（`SetMultColour(1, 1, 1, .5)`），从 `appear` 状态出现。`SGshadowcreature` 驱动动画；`shadowcreaturebrain` 用 `ChaseAndAttack` 追打战斗目标，目标带 `shadowdominance` 标签时改为骚扰（跟随、战吼、在目标附近游荡）。每 3 秒重选目标：20 码内理智崩溃（`IsCrazy`）且不是鬼魂的玩家，半程内带暗影支配的玩家优先。被打后把仇恨共享给 30 码内 1 只暗影生物，并通过 `shadowsubmissive` 让攻击者失去 `shadowdominance` 12 秒。目标恢复理智 2.5 秒、6 秒内没打它、5 秒内没尝试攻击时脱战。死亡时按 `shadow_creature` 掉落表掉噩梦燃料（1 个必掉，1 个 50%），击杀者回复理智（爬行恐惧 15、尖嘴暗影 33）；被理智崩溃的 NPC 杀死时只掉 1 个。理智崩溃的玩家附近、且它有目标时，受到 `-SANITYAURA_LARGE` 的理智光环。`persists = false`，`c_save()` 不保存它们。`transparentonsanity` 按玩家理智改变透明度和音量：清醒时完全看不见，越疯越清楚，最高 0.4；被它盯上时固定为 0.4。清醒的玩家只能攻击以自己为目标的暗影生物（`HostileToPlayerTest`，噩梦生物的同一规则为始终敌对）。尖嘴暗影跟到海上换成 `oceanhorror` 的状态和函数已移植，但 `oceanhorror` 未移植，所以游戏中它留在岸上。未移植：`shadowcreaturespawner`（按理智自动生成）、宝库相关的索敌和掉落。

`c_spawn("wood_chair")` 在鼠标位置生成木椅（`furniture_chairs.lua` 的 `AddChair`），无额外参数，不支持 `c_give`。椅子用 `anim/wood_chair.zip` 的 bank `wood_chair` 和 `anim/wood_chair_chair.zip` 的 build，按 Lua 不循环 `idle`、`SetFinalOffset(-1)`、隐藏 `back_over` 图层，四向朝向；同时生成不入档的 FX 子实体 `wood_chair_back`（同一 bank／build，`SetFinalOffset(3)`，隐藏 `parts` 图层）。标签 `blocker`、`structure`、`faced_chair`、`rotatableobject`、`inspectable`、`cansit`、`canlight`、`HAMMER_workable`，半径 0.25 的障碍碰撞。锤子一击播放 `wood` 坍塌效果、按配方掉落后移除；受击时椅子与靠背播 `hit` 后回到 `idle`；建造（`onbuilt`）播 `place` 后回到 `idle`，并播放 `dontstarve/common/repair_stonefurniture`；可燃，烧毁后椅子循环 `burnt`、靠背播一次 `burnt` 并移除 `sittable`。皮肤 `wood_chair_cawnival`、`_fantasy`、`_hallowed`、`_handmade`、`_rose`、`_western`：椅子整体换 build，靠背只换 `chair01_parts` 符号。`c_save()` 保存 ID、位置、`building.burnt`、`savedrotation.rotation` 和皮肤；默认 `Cluster_1/Master.json` 含 1 把（朝向 -75°）。未接入：坐下（SIT 动作与坐者状态图，`sittable` 没有占用者）、`CHEVO_makechair` 世界事件、放置器的四向朝向与固定镜头偏移、建造时按放置朝向写入旋转。

`c_spawn("wood_table_round")`、`c_spawn("wood_table_square")`、`c_spawn("stone_table_round")`、`c_spawn("stone_table_square")` 在鼠标位置生成木圆桌、木方桌、圆石桌、方石桌（`furniture_tables.lua` 的 `AddTable`），无额外参数，不支持 `c_give`。四张桌子共用 `anim/wood_table.zip` 的 bank，build 与 prefab 同名；不循环 `idle`，`SetFinalOffset(-1)`，半径 0.7 的障碍碰撞。方桌四向朝向，圆桌不随镜头转；圆石桌换上任一皮肤后为八向，清除皮肤后恢复。手持带 `furnituredecor` 的物品对空桌执行 `GIVE`（显示“放置……”），物品放到 `swap_object` 符号处，桌子失去 `furnituredecortaker` 标签并带 `hasfurnituredecoritem`；拾取该物品后桌子可再次放置。目前能放的有 `ruinsrelic_vase`、`ruinsrelic_chipbowl`、`ruinsrelic_bowl`、`ruinsrelic_plate` 和 `phonograph`，例如 `c_spawn("wood_table_round"); c_give("ruinsrelic_vase")`。锤子 5 次后播放坍塌效果（木桌 `wood`，石桌 `stone`）、掉落配方材料并抛出桌上的物品。木桌可燃，烧毁时抛出物品并点燃它；由 `controlled_burner` 点燃的不点燃物品；烧毁后不再接受物品。皮肤：木圆桌 `round_table_*`、木方桌 `wood_table_*`（各 `cawnival`、`fantasy`、`hallowed`、`handmade`、`rose`、`western`），圆石桌 `stonetable_round_*`（`shell`、`victorianblack`、`victorianbrass`、`victorianbronze`），方石桌 `stonetable_square_*`（同圆石桌，另有 `rose`）。`c_save()` 保存 ID、位置、皮肤、`savedrotation.rotation`、`furnituredecortaker.item_guid`（桌上物品的实体 ID），木桌另存 `building.burnt` 和 `controlled_burn`。

`c_spawn("rabbit")` 在鼠标位置生成兔子，`c_give("rabbit", count)` 向物品栏放入兔子（每只占一格），均无其他参数。兔子由 `rabbit.ts` 按 `generated/rabbit.schema.ts` 组装：`ds_rabbit_basic.zip` 的 bank `rabbit`，build 秋春夏为 `rabbit_build`，冬季醒着时立即、季节切换时延迟 0～0.5 秒换成 `rabbit_winter_build`（同时换物品图标与叫声），四向，`SGrabbit`（`idle`／`look`／`hop`／`run`／`eat`／`hit`／`stunned`／`trapped`／`death`、睡眠与冰冻状态）驱动动画，`rabbitbrain` 远离带 `scarytoprey` 的实体、吃附近可通行地面的 VEGGIE 诱饵（`bait`）并在 `home` 周围游荡。进食先缓冲 `EAT`，由 `SGrabbit` 的 `eat` 超时回调结算，保留预备、循环和收尾 clip。受击推 `gohome` 给 30 码内最多 5 只兔子；死亡掉 `smallmeat` 并在 2 秒后消散；被丢下进入 `stunned`，这期间可拾取。持有时按 2400 秒饿死并换成掉落物。`c_save()` 保存 ID、位置或槽位、`health`、`perishable` 与 `knownlocations`。默认 `Cluster_1` 的地表含 128 只、洞穴含 13 只。兔子带 `cookable`：烹饪者理智处于 insanity 模式且不高于 `BEARDLING_SANITY`（带 `dappereffects` 时为 `DAPPER_BEARDLING_SANITY`）时，产物为 `cookedmonstermeat` 并播放胡须兔受击声，否则为 `cookedsmallmeat`；`health.murdersound` 与 `incineratesound` 按同一条件在胡须兔与兔子自己的叫声之间选择，焚化炉焚烧兔子时播放。兔子可以拿到火上烹饪（COOK，烹饪活物时向玩家推送 `murdered`），MURDER 动作尚未接入，所以游戏内暂时无法谋杀兔子。未接入：兔人（`shadow_trap`、疯狂视角的 `beard_monster` 外观与图标、对应掉落和理智光环）、`rabbitcorpse`、触电状态、`sleeper.watchlight`、`rabbithole`（因此没有 `homeseeker`，`gohome` 无效）。

`c_spawn("canary")` 在鼠标位置生成金丝雀，`c_give("canary", count)` 向物品栏放入金丝雀（每只占一格），均无其他参数。金丝雀由 `birds.ts` 的 `BirdInstance` 按 `generated/canary.schema.ts` 组装：`crow.zip` 的 bank `crow`、build `canary_build`，两向（`SetTwoFaced`：按旋转与镜头朝向取左右，左侧镜像），`SGbird`（`glide`／`idle`／`switch`／`peck`／`hop`／`caw`／`flyaway`／`hit`／`fall`／`stunned`／`trapped`／`distress`／`death`、睡眠与冰冻状态）驱动动画。生成或读档后从 `glide` 开始，在地面高度第一帧就播 `land` 落地并接循环 `idle`；`idle` 超时按随机数换向、啄食、跳动、鸣叫或飞走。`birdbrain` 每 0.25 秒检查：夜晚、受火伤害（未在燃烧）、5 码内有 `player`／`monster`／`scarytoprey`，或收到 `threatnear`／`gohome`／作祟恐慌时推 `flyaway`；`flyaway` 起飞后 2 秒移除。受击播 `hit` 后飞走，并推 `gohome` 给 30 码内最多 6 只其他鸟；死亡按随机掉落（`feather_canary` 权重 0.1、`smallmeat` 权重 1，抽一次），2 秒后消散。拾取时回到 `idle`，被丢下进入 `stunned`（6±2 秒，可拾取）后飞走。持有或在鸟笼里时按 2400 秒饿死。`c_save()` 保存 ID、位置或槽位、`health` 与 `perishable`；默认 `Cluster_1` 的地表与洞穴都没有金丝雀。未接入：`birdspawner`（自然生成、从高空 `delay_glide` 落下）、`periodicspawner` 的掉种子（`SpawnPrefabChooser` 需要玩家年龄与幸运值，起飞时只掷骰不生成）、`halloweenmoonmutable` 与月亮变异、洞穴 `toadstoolspawner` 的毒气（`gaslevel`、`birdpoisoned`）、`sleeper.watchlight`、陷阱的 `settrapsymbols`、触电与尸体状态。`crow`、`robin`、`robin_winter` 仍只有物品形态。


`c_spawn("rabbithouse")` 在鼠标位置生成兔屋（`rabbithouse.lua` 的 `fn`），无额外参数；`c_give("rabbithouse")` 被拒绝。兔屋用 `anim/rabbit_house.zip` 的 bank `rabbithouse`／build `rabbit_house`，按 Lua 循环 `idle`，`snow.zip` 的积雪符号（`snow` 图层随世界积雪显示），半径 1 的障碍碰撞，小地图 `rabbit_house.png`。标签 `blocker`、`cavedweller`、`structure`、`SnowCovered`、`inspectable`、`canlight`、`HAMMER_workable`。锤子受击播 `hit` 后回到循环 `idle`，4 次后按配方掉落、播 `wood` 的 `collapse_big` 并移除；建造（`onbuilt`）播 `place` 后回到 `idle`；可燃（medium 燃烧、large 传播），烧毁后循环 `burnt`。积雪的月雹堆积按 large 数量（4 次工作、3 个月光玻璃）。`spawner` 按 Lua 配置 `bunnyman`、480 秒并取消首次生成，但 `bunnyman` 未移植，兔屋始终是空的。皮肤 `rabbithouse_carrat`、`rabbithouse_hallowed`、`rabbithouse_yule` 整体换 build；`rabbithouse_yule` 另生成不入档的子实体 `rabbithouse_yule_glow_fx`（bank `rabbithouse_glowfx` 在该皮肤的 archive 里，build `rabbit_house`，循环 `idle`，`SetLightOverride(0.7)`，`glow` 符号取自皮肤 build，画在兔屋前方），受击时同样播 `hit` 后回到 `idle`，烧毁时移除。`c_save()` 保存 ID、位置、`building.burnt` 和皮肤；默认 `Cluster_1/Caves.json` 含 52 个。未接入：兔人（`spawner` 的子实体、`onvacate`、洞穴白天结束与酸雨时放出兔人、点燃／锤毁时放出兔人、`getstatus` 的 `FULL`）、`WorldSettings_Spawner_SpawnDelay` 的外部计时（`worldsettingstimer` 只有签名）、`OnPreLoad` 的旧存档迁移、建造音效 `rabbit_hutch_craft`。

`c_spawn("sewing_mannequin")` 在鼠标位置生成假人（`sewing_mannequin.lua` 的 `fn`），无额外参数；`c_give("sewing_mannequin")` 被拒绝（配方带 `placer` 的世界建筑都不能放入物品栏）。假人用 `anim/sewing_mannequin.zip` 的同名 bank／build，按 Lua 不循环 `idle`、隐藏 `ARM_carry` 和 `LANTERN_OVERLAY` 图层，四向朝向，无碰撞，`SetDeploySmartRadius(0.75)`，小地图 `sewing_mannequin.png`。标签 `structure`、`equipmentmodel`、`rotatableobject`、`stageactor`、`inspectable`、`trader`、`alltrader`、`inactive`、`quickactivation`、`canlight`、`HAMMER_workable`。它的 `inventory`（`maxslots` 0）只有装备槽：拿着手、头或身体装备左键点它是 `GIVE`（`trader` 收下后由 `on_get_item` 换下原装备并穿上）；`ACTIVATE`（“互换衣服”）与玩家互换三个槽的装备，成功时播 `swap` 后回到 `idle`，5 帧内不再可激活。穿上的装备与玩家身上一样画在假人自己的 AnimState 上。锤子受击播 `hit` 后回到 `idle` 并掉落全部装备，6 次后按配方掉落、播 `wood` 坍塌效果并移除；建造（`onbuilt`）播 `place` 后回到 `idle`；可燃（medium），烧毁后循环 `burnt`、移除 `trader`／`activatable` 并掉落装备。皮肤 `sewing_mannequin_an` 整体换 build。`c_save()` 保存 ID、位置、`building.burnt`、`savedrotation.rotation`、`inventory.equip`（按 `hands`／`head`／`body`）和皮肤；默认 `Cluster_1/Master.json` 含 2 个（分别戴 `mask_dollhat`、`skeletonhat`，后者朝向 -77.5°）。未接入：`stageactor`（舞台剧表演与其 `acting` 事件来源）、`talker` 的说话来源、`colouradder`／`bloomer`、`stageplay_set/mannequin/*` 音效、`ACTIVATE` 失败时的 `MANNEQUIN_EQUIPSWAPFAILED` 台词、放置器的固定镜头偏移。

`c_spawn("punchingbag")` 在鼠标位置生成拳击袋（`punchingbag.lua` 的 `defaultfn` → `basefn()`），无额外参数；`c_give("punchingbag")` 被拒绝（配方带 `placer` 的世界建筑都不能放入物品栏）。拳击袋用 `anim/punchingbag.zip` 的同名 bank／build，按 Lua 不循环 `idle`，一向朝向，`MakeSmallObstaclePhysics(inst, .25)`，`SetDeploySmartRadius(1)`，小地图 `punchingbag.png`；放置器 `punchingbag_placer` 循环 `placer`。标签 `blocker`、`structure`、`equipmentmodel`、`wooden`、`inspectable`、`trader`、`alltrader`、`canlight`、`HAMMER_workable`。`health` 最大 10009、最低 1（`SetMinHealth`），每 0.1 秒回满；每次受击由 `healthdelta` 把伤害（向下取整，最多 9999）写到 `column1`～`column4` 四个数字符号（`number<数字>_black`），被格挡显示 0000。受击（`attacked`）播 `hit` 后回到 `idle`，`hit` 的前 4 帧内再次受击不重播。拿着头部或身体装备左键点它是 `GIVE`，`on_get_item` 换下同槽旧装备（掉在地上）并穿上，画在拳击袋自己的 AnimState 上；手部装备等其他物品在执行时被拒绝。锤子受击播 `hit` 并掉落全部装备，6 次后按配方掉落、播 `collapse_big`（`wood`）并移除；建造（`onbuilt`）播 `place` 后回到 `idle`；可燃（medium），烧毁后循环 `burnt`，移除 `trader`／`combat`／`health` 和受击、建造、血量、装备监听，掉落全部装备。无皮肤。`c_save()` 保存 ID、位置、`building.burnt`（烧毁或燃烧中）、`health` 和 `inventory.equip`；默认 `Cluster_1` 不含拳击袋。未接入：`stageplay_set/mannequin/*` 与 `farming/common/farm/veggie_scale/place` 音效（`sound.ts` 没有映射）、`colouradder`／`bloomer`、熔炉模式的伤害统计（`ms_register_for_damage_tracking`）。

`c_spawn("punchingbag_lunar")`、`c_spawn("punchingbag_shadow")` 生成明亮拳击袋和暗影拳击袋（同文件的 `lunarfn`／`shadowfn`），无额外参数，`c_give` 同样被拒绝。它们与 `punchingbag` 共用 bank、组件、交互和存档字段，差别是各用 `anim/punchingbag_lunar.zip`／`punchingbag_shadow.zip` 的 build 和同名小地图图标，带标签 `lunar_aligned`／`shadow_aligned`，并有 `planarentity`：普通伤害被削减（34 变为约 24.57，生成 `planar_resist_fx`），位面伤害全额计入。伤害数字仍取自 `punchingbag` 的 build。

`c_spawn("armor_bramble")` 在鼠标位置生成荆棘外壳，`c_give("armor_bramble")` 放入物品栏，都无额外参数；皮肤 `armor_bramble_ancient`。装备在身体槽，耐久 525，吸收 80% 伤害，被 `beaver` 攻击时每次额外磨损 17。穿戴者受击或格挡后放出一圈荆棘（`bramblefx_armor`），约 3 单位内的目标各受 22.67 伤害，间隔至少 0.3 秒；穿着带 `bramble_resistant` 装备的目标和盟友不受伤，采摘仙人掌等也不再扎手。穿戴者自己打自己不触发。带 `plantkin` 标签并点了技能 `wormwood_armor_bramble` 的穿戴者每第三次攻击也会放出荆棘，目前没有这样的角色。可作燃料（180）、可燃。`c_save()` 保存磨损后的耐久。`bramblefx_*` 是不存档的特效，不能用 `c_spawn` 生成；`bramblefx_armor_upgrade` 和 `bramblefx_trap` 已移植，但生成它们的物品（亮茄荆棘外壳、荆棘陷阱）还没有。未接入：脚步的 `cactus_armor` 声音和泛光。

矮星音频随施放它的法杖（`yellowstaff`）由 `LoadPrefabSounds` 一起解码：出现时播放 `dontstarve/common/staff_star_create`，
每颗矮星独立循环 `dontstarve/common/staff_star_LP`，消失动画结束时停止；
移除及 `dispose()` 会停止并断开所属矮星的音源。休眠不停声，由距离衰减静音；读档与 Lua 一样重新执行 `fn()`，出现声和 `appear` 也会重播。
音频取自 `sound/common.fsb` 的流 273（`staff_star_create`）和
274（`staff_star_fireLP`），保留源 bank 的目录，镜像为 `sound/common.fsb-273.ogg`、
`sound/common.fsb-274.ogg`；声音在用户交互后启用。提取方法见 [sound](docs/sound.md)。

通用音频 API 由 `@dontstarve-web/prefab/sound` 提供，直接调用 `PlaySound('事件路径')`；场景声音调度器由 `@dontstarve-web/sound` 提供。
位置参数统一使用现有地面 `THREE.Vector3`：`PlaySound(path, position?, offsetSeconds?)` 和 `inverseSquareAttenuation(position, listenerPosition, referenceDistance?, maxDistance?)`。场景持有 `SoundPresentationScheduler`，直接订阅已有的 `playerpositions` signal，统一更新监听器；瀑布 prefab 只注册池的位置、半径和大小，调度器按源 Lua 每 5 帧选择最近的 3 个池并处理音量过渡。声源保留位置引用；衰减通过 `distanceToSquared()` 计算平方距离，避免开方、拆分 XZ 坐标和每次更新创建临时向量。距离计算不修改传入的向量；省略声源位置仍以完整音量播放。
支持 `dontstarve/common/staff_star_create`、`dontstarve/common/staff_star_LP` 和
`dontstarve/wilson/use_gemstaff`（流 284，`sound/common.fsb-284.ogg`），以及
`dontstarve/wilson/hit`（`sfx.fsb` 流 423 / 424，等权随机）和
`dontstarve/wilson/use_pick_rock`（`wilson.fsb` 流 124）。还支持冰箱开关声
`dontstarve/common/icebox_open` / `icebox_close`（`sfx.fsb` 流 383 / 382）及木箱开关声
`dontstarve/wilson/chest_open` / `chest_close`（`wilson.fsb` 流 15 / 14）。循环行为由事件映射
决定；返回句柄的 `stop()` 停止该次播放，`PreloadSounds(...paths)` 预加载指定事件的共享音频，
`PrewarmSounds(world, character)` 在场景启动时预加载 `prefabSounds.json` 的 `global`、当前分片世界（`forest`／`cave`）的事件和玩家角色及其依赖的事件的所有层与随机变体，等待下载和解码完成；其余事件由 `LoadPrefabSounds(prefab)` 随 prefab 加载（见 [sound](docs/sound.md)）。
预热可在音频上下文暂停时完成，用户交互负责恢复播放；按需加载与预热共享同一份请求及解码缓存，失败音频允许后续重试。
prefab、装备回调和动作状态图只调用 `PlaySound()`；它们不预加载音效，也不等待音频准备。
`DisposeSounds()` 用于页面内显式结束游戏时停止全部声音并释放音频上下文；`pagehide` 不调用该清理。


当前实现手持、施法动作、临时施法照明和矮星局部照明；尚未接入魔杖耐久、
理智消耗、矮星加热／引燃和独立施法特效。热的矮星挂有 `cooker`，可在上面烹饪生食。

清洁扫把的 `ReskinActionController` 由 `@dontstarve-web/stategraphs/reskin_tool` 导出，
`ReskinEffects` 和装备资源由 `@dontstarve-web/prefab/reskin_tool` 导出。玩家手持时右键有已导入皮肤的建筑或地面物品，
超出原版 CASTSPELL 的 20 单位距离（本场景 60）会先走近。动作控制器把目标选出的皮肤 ID 交给 display 的 `preloadSkin()`，与特效一起预热；目标声明和逻辑实体保持原样。资源加载完成后，
`WilsonAnimationController.playReskin()` 按 `SGwilson.lua` 的 `veryquickcastspell`
播放 `player_attacks.zip` 的 `atk_pre → atk`，第 9 帧将预备好的 FX 消息交给目标的换肤提交。
命中时目标只更新皮肤声明，由 display 切换已加载的 build；随后以自身的 prefab ID 和地面脚点放置、启动独立 FX。失败或取消只释放未使用的消息，不创建替身实体或替换组件。
目标目录按支持的皮肤 ID 循环，最后恢复基础外观；目前不实现原版所有权与事件锁筛选。

`ReskinEffects` 使用 `reskin_tool_fx.zip` 的 `fx_shadow_dust/puff`，4 个工具皮肤按
`explode_small.lua` 的定义替换 `shadow_dust`；保留目标专属大小和高度、基础特效的
`SetLightOverride(1)` 与皮肤特效的 `0`。puff 的共享 archive 声明 `instancedAnimations: 'all'`，由共享批次绘制（皮肤的 `shadow_dust` 覆盖属于批次共享的外观）。prefab 通过 `PrefabInstance` 声明 `FX` 标签、
不持久化属性及 sprite 的符号覆盖、照明和单次动画；`packages/display` 的 `PrefabDisplayGroup` /
`PrefabDisplay` 负责模型创建、场景挂载、朝向、绘制与释放，通过 `preloadSharedArchiveSprite()`
共享资源和帧几何。烟雾生成后独立存在，不跟随目标位置。每帧部件合入一个 Mesh，按真实目标脚点排序，
第 16 帧移除特效；不保存临时特效。
声音经共享 `PlaySound()` 播放：开始时 `dontstarve/wilson/attack_weapon`，提交时
`dontstarve/common/together/reskin_tool`，幽灵画笔改用 `terraria1/skins/spectrepaintbrush`。
FEV 和音频索引见 `docs/vgmstream-cli-guide.md`。

建筑的换肤目标（`MakeBuildingTargets` 登记的 `reskinTarget`）保留实体根节点、开关状态和容器引用；
地面物品保留数量、实体 ID 和真实落点，拾回时携带新皮肤。换肤后的皮肤进入现有
存档字段；取消、目标移除或资源加载失败不会提交变化。场景退出调用控制器和
特效的 `dispose()`，并用 `DisposeSounds()` 释放共享声音。

## `c_spawn` 的生成位置

与 `util.lua` 的 `DebugSpawn` 一致，所有 `c_spawn("<ID>")` 都在 `ConsoleWorldPosition()`，即鼠标指向的地面点生成；墙和栅栏吸附到该点所在的墙格。鼠标不在地面上时命令失败，返回“生成失败：鼠标没有指向地面”，不生成实体。下文的“在鼠标位置生成”都指这个位置。

## 查看实体的调试命令

- `c_select()`：选中鼠标指向的实体；鼠标下没有实体时取消选中。没有参数。
- `c_dump()`：输出选中的实体；没有选中时输出鼠标指向的实体，两者都没有时返回提示。没有参数。

`c_dump()` 即 `debughelpers.lua` 的 `DumpEntity`（`src/debughelpers.ts`）：先列出实体自身的字段，再逐个列出组件的字段。类的方法和 getter 不列出，函数只显示名字；引擎的 `entity:GetDebugString()` 和 `DumpUpvalues` 未移植。选中的实体被移除后仍可输出，直到重新选中。两条命令不改变实体，也不影响 `c_save()`。示例：`c_select(); c_dump()`。

所有调试命令的输出都显示在控制台输入框上方，同时写入浏览器控制台。命令执行后输出保留 8 秒；按 `` ` `` 重新打开控制台可以滚动和选中最近 1000 行。

## 梦魇循环调试命令

- `TheWorld:PushEvent("ms_setnightmarephase", "wild")`：设置梦魇阶段，第二个参数为 `calm`、`warn`、`wild` 或 `dawn`。
- `TheWorld:PushEvent("ms_nextnightmarephase")`：进入下一个阶段。

两条命令都只在洞穴有效，可用分号和其他命令连接；阶段锁定时不生效。阶段随 `c_save()` 保存。`atrium_statue` 与四种 `ruins_statue_*` 会跟着换外观：狂暴时播放 `_night` 动画，醒着的雕像在 0～2 秒内切换并带特效，远古雕像另有光照渐变。外观由阶段得出，不存档。可以先用 `c_spawn("ruins_statue_mage")` 或 `c_gonext("atrium_statue")` 找到雕像。远古雕像挖尽后掉落铥矿和宝石（无宝石的雕像掉铥矿和噩梦燃料）；在 `wild` 阶段挖尽时有 30% 几率放出一只 `nightmarebeak` 或 `crawlingnightmare`，各占一半。`wild` 时远古雕像带泛光；两种小雕像（`ruins_statue_head`、`ruins_statue_head_nogem`）醒着时有循环的嗡鸣声。`c_spawn("atrium_statue_facing")` 生成带朝向的中庭雕像，无额外参数，`c_give` 会拒绝；`c_save()` 另存它的朝向（`savedrotation`）。

## 闪电与雷声调试命令

- `c_lightning()`：在玩家位置落一道闪电，即 `TheWorld:PushEvent("ms_sendlightningstrike", ThePlayer:GetPosition())`。没有参数。40 单位内有避雷针时改劈到避雷针并为它充电。闪电落下的下一帧，140 单位内的玩家镜头按 `CAMERASHAKE.FULL` 震动 0.7 秒，幅度为 (1 − d²/140²)³ / 3（d 为玩家到闪电的距离），劈在脚下时最强。
- `TheWorld:PushEvent("ms_setlightningmode", "always")`：设置地表天气的雷电模式，第二个参数为 `rain`、`snow`、`any`、`always` 或 `never`，其他值会被拒绝。

地表天气按 `weather.lua` 自动打雷：雷电模式与当前降水相符（`rain` 下雨、`snow` 下雪、`any` 任一降水、`always` 不论天气，`never` 从不）时倒计时，到时后重新抽取下次间隔（降水率 r 时为 30 + 10r 到 2 × (30 + 10r) 秒）。降水率高于 0.75 或模式为 `always` 时，在随机一名已加入玩家周围 2～10 单位处落雷，走与 `c_lightning()` 相同的落雷流程；否则只打雷，不生成闪电：降水率高于 0.5 时生成 `thunder_close`（0.1～0.3 秒后在玩家周围 10 单位的随机方向播放近雷），否则生成 `thunder_far`（在玩家处播放远雷）。开始降水时下次间隔重置为 5～15 秒。项目的湿度不会随季节自然积累，所以只有读入的存档正在降水、或 `book_rain` 等让它开始降水时才会按天气打雷；`always` 模式可以直接观察。雷电模式、下次间隔和 `ms_setlightningdelay` 设定的间隔随 `c_save()` 保存。洞穴（`caveweather.lua`）没有雷电。`thunder_close`、`thunder_far` 是雷声特效，不存档，也不开放 `c_spawn`。未移植：落雷的电击与点火（`StrikeLightningAtPoint`）、`lightningblocker`、`playerlightningtarget`、月亮风暴闪电，以及闪屏（`ScreenFlash`）。

## 潜伏梦魇

`c_spawn("ruinsnightmare")` 在鼠标位置生成一只潜伏梦魇（`prefabs/nightmarecreature.lua` 的第三种生物），不接受额外参数；它是世界 prefab，`c_give` 会被拒绝。美术用 `anim/shadow_insanity3_basic.zip` 的 bank `shadowcreature3`、build `shadow_insanity3_basic`，点采样、半透明、隐藏 `red` 符号；平时四向，行走时八向。它从 `appear` 出现，追打玩家；被打后有概率进入 `horn_attack`：先消失，两只角（`ruinsnightmare_horn_attack`）从目标两侧相向冲来，相撞后它在相撞处重新出现。角只由它生成，没有调试命令。噩梦阶段进入黎明后，它在一段随机延迟后死亡且不掉落。被打死后最迟 2 秒开始淡出并消失，同文件的 `crawlingnightmare` 和 `nightmarebeak` 也一样。

`c_save()` 导出后重载可恢复 ID、位置、生命和 `knownlocations.home`，动画回到 `idle_loop`。暗影裂隙形态（`planarentity`、`planardamage`、红色符号、更快的速度和另一张掉落表）已移植，但 `riftspawner` 未移植，游戏中不会触发。

## 梦魇灯和裂缝

`c_spawn("nightmarelight")` 在鼠标位置生成一盏梦魇灯，无额外参数；`c_give` 会拒绝。外观、灯光和理智光环跟随梦魇阶段，之后的变化最多延迟 2 秒。`wild` 和 `dawn` 一开始就放出一只影怪，之后约每 30 秒补一只，外面最多 1～2 只：35% 抽稀有，其中 40%（暗影裂隙开启时 90%）为 `ruinsnightmare`，其余为 `nightmarebeak`；非稀有的是 `crawlingnightmare`。`calm` 时外面的影怪当场死亡且不掉落，灯每约 5 秒恢复一只。`c_save()` 保存里外的影怪和放出、恢复的计时。裂缝见上文 `c_spawn("fissure")`。




### 调试洞穴猴子

`c_spawn("monkey", 1)` 在鼠标位置生成一只普通猴子，第二个参数是数量。`c_give("monkey")` 会被拒绝。用 `c_save()` 导出后重载可恢复位置、生命、梦魇状态及已保存的进食时间。猴子因梦魇阶段变身或变回时播放 `statue_transition` 特效；被强制变身的猴子变回时用 `shadow_despawn`，在船上会随船移动。

### 调试猪人

雇佣：用 `c_give("meat")` 取得肉，对猪人使用（`GIVE`），它便跟随玩家，每点饱食度换 19.2 秒，最多 1200 秒；忠诚度高于 90% 时拒收肉。跟随期间它攻击打了主人的和主人选中的目标，主人砍树时跟着砍 15 单位内的树，主人离开 10 单位后停手跟上；被主人打了就脱离并反击。带 `monster` 或 `merm` 标签的玩家（如韦伯）雇不到猪人。兔人收 `carrot`，每根 240 秒。蜘蛛只收韦伯的食物，并把 15 单位内另外至多两只没有主人的蜘蛛一起收编。跟随关系和忠诚时间不存档，`c_save()` 重载后它们没有主人。

用 `c_spawn("bunnyman")` 在鼠标位置生成兔人。`c_give("bunnyman")` 拒绝无 inventoryitem 的世界实体。`c_save()` 保存兔人位置、名字、生命、库存和强制噩梦计时器，重载时按计时器恢复外观。

用 `c_spawn("pigman", 1)` 在鼠标位置创建普通猪人，第二个参数指定数量。新实例从两套普通外观中随机选择。`c_give("pigman")` 会被拒绝。猪人携带的金腰带也能用 `c_give("pig_token", 2)` 放入玩家物品栏。`c_save()` 导出世界和玩家数据，重载可恢复猪人位置、名字、外观、物品栏和变身剩余时间。 收到 `knockback` 事件（如远古梦魇犄角攻击的击退）时进入 `SGpig` 的 `knockback` 状态：播 `smacked`，按击退者的距离和强度被推开，第 3 帧嚎叫，之后回到 `idle`；死亡后不再被击退。

满月、累计进食怪物肉或作祟会让猪人变成疯猪（`SetWerePig`，状态图 `SGwerepig`，大脑 `werepigbrain.lua`）：生命 525、伤害 40，吃地上的肉，追击 `werepig` 以外的可攻击实体，被击中时叫 30 单位内的其他疯猪帮忙。死亡掉 2 个 `meat`、1 个 `pigskin`。

用 `c_spawn("moonpig")` 在鼠标位置生成一只月台疯猪（`pigman.lua` 的 `moon`），第二个参数是数量，`c_give("moonpig")` 会被拒绝。它用 build `werepig_build`，由充能中的 `moonbase` 生成，或由月台 30 单位内的疯猪变成（保留名字和物品栏），并记住该月台：近期未受攻击时走到月台边，用 `workmoonbase` 每次敲掉 1 点工作量；受攻击后 6 秒内离开月台追击；离月台 15 单位内才主动索敌，超过 30 单位就放弃目标。单独生成的个体没有月台，5 秒后按 `LOST_TIME` 死亡。充能结束后收到 `moonpetrify`，丢下物品，原地变成同名的石像（`gargoyle_werepigatk`、`gargoyle_werepigdeath`、`gargoyle_werepighowl` 之一）。`c_save()` 导出后重载可恢复 ID、位置、名字、生命、物品栏、进食间隔和记住的月台。默认 `Cluster_1` 的 Master 和 Caves 都没有 `moonpig`。未接入：跳船、溺水与坠入虚空、吐根糖浆、万圣节外观。

### 调试胡萝卜鼠

`c_spawn("carrat")` 在鼠标位置生成一只出土的胡萝卜鼠。`c_give("carrat", 2)` 向物品栏放入两只活体，每只一格，数量默认 1。两条命令都不接受颜色或赛事参数。地面暂停腐败，入栏后开始计时，丢下时进入眩晕。用 `c_save()` 导出后重载可恢复位置、颜色、生命、进食与腐败计时。钻地个体从 `planted` 恢复，采摘或挖掘可令其出土。当前世界没有鼠年赛事管理器，比赛报名、训练和领奖流程尚未接通。详见[回放与移植记录](../../tools/lua-extractor/carrat-port.md)。 死后 2 秒开始淡出并移除；船沉没时它沉入水中，4 秒后在附近岸边上岸；被南瓜炸弹炸到会被击飞。

### 调试蜘蛛

`c_spawn("spider")` 在鼠标位置生成一只普通蜘蛛（`spider.lua` 的 `create_common` + `create_spider`），不接受额外参数。`c_give("spider", 2)` 向物品栏放入两只活体，每只一格，数量默认 1。蜘蛛用 `anim/ds_spider_basic.zip` 的 bank `spider`／build `spider_build`，四向朝向，按 SGspider 循环 `idle`；亮度高于 1 且无领队时缩成 `cower` → 循环 `cower_loop`。地面暂停腐败，入栏后开始计时，丢下时按睡醒判定回到 `idle` 或入睡。洞穴白天（世界周期 `day`）无目标、无领队时入睡，黄昏醒来；入睡或被牵引时可拾取。大脑按 `spiderbrain.lua` 追击、在 3 单位内攻击、远离墙、交易时面向玩家、吃地上的肉、白天回巢（`GOHOME`）、按调查点 `INVESTIGATE`、跟随领队并在恐慌时逃跑；被攻击时进入 `hit_stunlock`，电击攻击进入 `electrocute`；死亡播 `death` 后进入 `corpse` 状态并淡出移除。`c_save()` 导出后重载可恢复 ID、位置、生命、`knownlocations`（`home`、`investigate`）、进食时间、物品栏与头部装备、腐败计时，并回到循环 `idle`。默认 `Cluster_1` 最新 Master 快照含 19 只，Caves 快照含 5 只（其 `shadow_thrall_parasitehat` 头部装备不在目录中，导入时报告并跳过）。未接入：蜘蛛巢的生成与回巢移除（`spiderden` 未配置 `childspawner` 的生成函数）、其他蜘蛛变体（喷吐者、月蜘蛛等）及其状态、蜘蛛尸体 `spidercorpse`（`TryEntityToCorpse`）、`spidermutator`、韦伯的领队与哨子、万圣节月亮突变、`spawnfader`、跳船状态。船沉没时，除水蜘蛛外的蜘蛛由 `drownable` 沉没，4 秒后在附近的岸边醒来，不受伤，但会变湿；走到虚空上时同样在 4 秒后回到陆地，不会变湿。被炸飞到水面或虚空上的蜘蛛按 `inventoryitem` 的规则沉没消失，与原版源码一致。


### 调试蜘蛛战士

`c_spawn("spider_warrior")` 在鼠标位置生成一只蜘蛛战士（`spider.lua` 的 `create_common` + `create_warrior`），不接受额外参数；`c_give("spider_warrior", 2)` 向物品栏放入两只活体，每只一格，数量默认 1。bank `spider`、build `spider_warrior_build`，另声明 `anim/ds_spider_warrior.zip` 的跃击 `warrior_atk`。生命 400、伤害 20、攻击间隔 `4 + random() * 2` 秒、攻击／命中距离 6／3，`WarriorRetarget` 每 2 秒在 10 单位内索敌，走 4、跑 5，理智光环 −`SANITYAURA_MED`。目标在 3 单位外时 `doattack` 进入 `warrior_attack`：第 8 帧以 20 单位／秒向前跃出（`Physics:SetMotorVelOverride`），第 19 帧结算攻击，第 20 帧停下，播完进入 `taunt`；3 单位内用普通 `attack`。受击时不在攻击或移动中才播 `hit`（不进 `hit_stunlock`）。洞穴白天在 6 单位内有可攻击目标时醒来。音效取 `dontstarve/creatures/spiderwarrior/`。其余行为、存档字段和未接入项同普通蜘蛛；被牵引时为领队解锁 `mutator_warrior` 配方、万圣节月亮突变未接入。`c_save()` 导出后重载可恢复 ID、位置、生命与腐败计时。默认 `Cluster_1` 最新 Master 与 Caves 快照各含 3 只。

### 调试悬蛛

`c_spawn("spider_dropper")` 在鼠标位置生成一只悬蛛（`spider.lua` 的 `create_common` + `create_dropper`），不接受额外参数；`c_give("spider_dropper", 2)` 向物品栏放入两只活体，每只一格，数量默认 1。bank `spider`（`anim/ds_spider_basic.zip`，另声明 `anim/ds_spider_warrior.zip`）、build `spider_white`。它的标签是 `spider_warrior`，所以数值（生命 400、伤害 20、攻击间隔 `4 + random() * 2` 秒、攻击／命中距离 6／3、走 4、跑 5、理智光环 −`SANITYAURA_MED`）、`WarriorRetarget`、跃击 `warrior_attack`、受击 `hit`、白天醒来判定和 `spiderwarrior` 音效都与蜘蛛战士相同。SGspider 的 `dropper_enter` 停下、播 `enter`（79 帧）和 `dontstarve/creatures/spider/descend`，`animqueueover` 后进入 `taunt`；该状态由悬网 `dropperweb`、海草茧和箱子场景生成时进入，它们尚未接入。被牵引时为领队解锁 `mutator_dropper` 配方、万圣节月亮突变未接入。`c_save()` 导出后重载可恢复 ID、位置、生命与腐败计时。默认 `Cluster_1` 最新 Caves 快照含 3 只，Master 快照不含。

### 调试蜘蛛治疗者

`c_spawn("spider_healer")` 在鼠标位置生成一只蜘蛛治疗者（`spider.lua` 的 `create_common` + `create_healer`），不接受额外参数；`c_give("spider_healer", 2)` 向物品栏放入两只活体，每只一格，数量默认 1。bank `spider`（`anim/ds_spider_cannon.zip`，含 `heal`）、build `spider_wolf_build`。生命 400、伤害 10、攻击间隔 3 秒，`NormalRetarget` 每秒索敌，走 3、跑 5，理智光环 −`SANITYAURA_SMALL`。目标有效且距上次治疗已满 `SPIDER_HEALING_COOLDOWN`（8 秒）时，`doattack` 进入 `heal`：第 6 帧播 `heal`，第 30 帧 `DoHeal` 播 `heal_fartcloud`，在脚下生成 1.35 倍的 `spider_heal_ground_fx`（贴地）与 `spider_heal_fx`，为 8 单位内的蜘蛛、蜘蛛语者和蜘蛛女王（含自身，跳过死亡与 `playerghost`）回复 150（蜘蛛语者 8）并各生成 `spider_heal_target_fx`；与自身或领队互为目标的个体不治疗；播完回到 `idle`。冷却中进入普通 `attack`。音效取 `webber1/creatures/spider_cannonfodder/`。其余行为、存档字段和未接入项同普通蜘蛛；被牵引时为领队解锁 `mutator_healer` 配方、万圣节月亮突变未接入。`c_save()` 导出后重载可恢复 ID、位置、生命与腐败计时（`healtime` 不存档）。默认 `Cluster_1` 最新 Master 快照含 3 只，Caves 快照不含。

### 调试潜伏蜘蛛

`c_spawn("spider_hider")` 在鼠标位置生成一只潜伏蜘蛛（`spider.lua` 的 `create_common` + `create_hider`），不接受额外参数；`c_give("spider_hider", 2)` 向物品栏放入两只活体，每只一格，数量默认 1。bank `spider_hider`、build `DS_spider_caves`（`anim/ds_spider_caves.zip`）。生命 225、伤害 20、攻击间隔 3 秒，`WarriorRetarget` 每 1 秒在 10 单位内索敌，走 3、跑 5，理智光环 −`SANITYAURA_MED`，音效取 `dontstarve/creatures/cavespider/`。累计受到超过 50 点伤害后缩进壳里（`shield`：`hide`、`hide_loop`），壳内伤害减免 75%，受击播 `hit_shield`；最后一次受击 3 秒后播 `unhide` 出来。受惊或着火时先逃跑，不缩壳；缩壳时着火会等火熄灭再出来。其余行为、存档字段和未接入项同普通蜘蛛；被牵引时为领队解锁 `mutator_hider` 配方、万圣节月亮突变未接入。`c_save()` 导出后重载可恢复 ID、位置、生命与腐败计时。默认 `Cluster_1` 的 Master 与 Caves 快照都不含潜伏蜘蛛。

### 调试蛞蝓龟

`c_spawn("slurtle")` 在鼠标位置生成一只蛞蝓龟（尖壳蜗牛，`slurtle.lua` 的 `commonfn` + `makeslurtle`），不接受额外参数；没有物品形态，`c_give("slurtle")` 被拒绝。bank、build 均为 `slurtle`（`anim/slurtle.zip`），用自带的壳。生命 1200、走速 3。它不怕人也不主动攻击：被打后以攻击者为目标，并叫上 40 单位内最多 5 只 `slurtle`；攻击伤害 25、距离 2.5、间隔 4 秒，追击 60 秒或 40 单位后放弃，目标离家超过 40 单位也放弃。累计受到 150 点伤害、遇到敌对飞行物或受惊时缩壳，规则与 `snurtle` 相同。进食、产出 `slurtleslime`、回家、着火爆炸（半径 3、伤害 300）和被作祟也与 `snurtle` 相同；偷窃对象是 13 单位内任何有物品栏或容器的实体（`slurtle`、`snurtle` 除外），还会采摘 `rock_avocado_bush` 的石果。死亡掉落 2 个 `slurtleslime`，10% 概率掉落 `slurtlehat`，否则碎成 `slurtle_shellpieces`。`c_save()` 导出后重载可恢复 ID、位置、生命、携带物和家的位置；`Cluster_1` 最新的洞穴快照有 8 只，地表没有。被击退、船沉没和走到虚空上时的表现与蜘蛛相同（见 `c_spawn("spider")`），但不会变湿。

### 调试蜗牛龟

`c_spawn("snurtle")` 在鼠标位置生成一只蜗牛龟（圆壳蜗牛，`slurtle.lua` 的 `commonfn` + `makesnurtle`），不接受额外参数；没有物品形态，`c_give("snurtle")` 被拒绝。bank、build 均为 `slurtle`（`anim/slurtle.zip`），壳取自 `slurtle_snaily.zip` 的 `shell` 符号。生命 200、走速 4。它不主动攻击：角色靠近到 12 单位就逃开（带 `healingsalve_acidbuff` 的除外）；累计受到 10 点伤害、遇到敌对飞行物或受惊时缩进壳里（`shield`：`hide`、`hide_loop`），减免 95%，2 秒后出来。它捡起 30 单位内落地满 8 秒的石质食物吃掉，也会从 13 单位内的容器、背包和玩家物品栏里偷，每次偷一个，偷玩家时会先打一下。每吃下 6 点饥饿值产出 1 个 `slurtleslime`，另外每 40～100 秒产出 1 个（20 单位内最多 2 个）。70 秒没进食就回家。着火时发出 `rattle` 声且不存档，烧尽后爆炸：半径 3、伤害 300，不掉落战利品，只放下携带物；熄灭则恢复。死亡掉落 2 个 `slurtleslime`，75% 概率掉落 `armorsnurtleshell`，否则碎成 `slurtle_shellpieces`。被作祟时恐慌并产出一个 `slurtleslime`。`c_save()` 导出后重载可恢复 ID、位置、生命、携带物、家的位置和剩余产出时间；进食时间与胃内饥饿值按原版不存档。默认 `Cluster_1` 的 Master 与 Caves 快照都不含蜗牛龟。未接入：尸体、盐溶解死亡（`salt_death_*`，原版没有代码进入）、动态阴影。被击退、船沉没和走到虚空上时的表现与蜘蛛相同（见 `c_spawn("spider")`），但不会变湿。

`c_spawn("worm")` 在鼠标位置生成一只洞穴蠕虫（`worm.lua` 的 `default_fn`），不接受额外参数；没有物品形态，`c_give("worm")` 被拒绝。bank、build 均为 `worm`（`anim/worm.zip`），四向。生命 900、走速 4，平时在土堆下移动，此时打不到，只有钻出来的动作（攻击、吃东西、`taunt`）前段能打中。它攻击 20 单位内的角色、怪物和动物（`prey` 与同类除外），伤害 75、距离 3、间隔 4 秒，追击 20 秒或 50 单位后放弃；被打后叫上 40 单位内最多 3 只同类。每 3 秒在周围找一处 7 单位内至少有 3 株可采植物、30 单位内没有其他蠕虫的地方安家。到家后伪装成发光的“神秘植物”（`lure`），20～40 秒后收起，30 秒内不再伪装；伪装时可以采摘，采摘的人会立刻被咬，靠近 2 单位内停留 2～3 秒也会被咬，走到 5 单位外则取消。安家后还会捡食和采摘 15 单位内的食物，每 30 秒最多一次。名称和检查状态随形态变为神秘植物、土堆或洞穴蠕虫。伪装时被作祟会收起，否则恐慌 3 秒。死亡掉落 4 个 `monstermeat` 和 1 个 `wormlight`。`c_save()` 导出后重载可恢复 ID、位置、生命、携带物、家的位置和进食间隔；伪装状态和 `lastluretime` 按原版不存档，读档后从土堆开始。默认 `Cluster_1` 最新的洞穴快照有 37 只，地表没有。走到虚空上会坠落，4 秒后回到附近陆地。未接入：`yots_worm`、遗迹重生点。

### 调试树精守卫

`c_spawn("leif")` 在鼠标位置生成一只树精守卫，`c_spawn("leif_sparse")` 生成粗壮常青树的版本（`leif.lua` 的 `common_fn`），都不接受额外参数；没有物品形态，`c_give` 被拒绝。两者 bank 均为 `leif`，四向，build 分别为 `leif_build` 和 `leif_lumpy_build`，灰度在 0.5～1 之间随机，其余完全相同。生命 3000、走速 1.5、伤害 150（对玩家乘 0.33）、距离 3、攻击间隔 3 秒。它不主动攻击，被打后追击攻击者，挡路的墙会被拆。体型 `SetLeifScale` 同时缩放碰撞半径、速度、伤害、攻击距离和生命上限。死亡掉落 6 个 `livinglog` 和 1 个 `monstermeat`。被作祟时可能着火。船沉没时的表现与蜘蛛相同（见 `c_spawn("spider")`），但不会变湿。

游戏里的来源是砍树：存活满 3 天的角色砍倒常青树（含粗壮常青树）时，有 1/75 概率（带 `woodcutter` 标签乘 1.5）让 15 单位内另一棵树在 1～4 秒后变成树精守卫，存活超过 30 天可能同时变多棵；小、中、大树的体型为 0.7、1、1.25。砍树会吵醒 20 单位内睡着的树精守卫并让它攻击砍树的人。在 16 单位内种松果可能让它睡 1000 秒（5 单位内 33%，更远 15%），没睡着则出声；催生树木的书对它使用时也会让它睡 1000 秒。

`c_save()` 导出后重载可恢复 ID、位置、生命、体型、`houndfriend` 标签和睡眠；灰度按原版不存档，读档后重新随机。默认 `Cluster_1` 最新的地表快照有 3 只 `leif` 和 2 只 `leif_sparse`，洞穴没有。未接入：冬季盛宴树变身（`spawn_from_wintertree`）、`leif_idol`、常青树被作祟时变身、落水与坠入虚空、动态阴影。

### 调试淡水鱼

`c_spawn("pondfish")` 在鼠标位置生成一条淡水鱼（`pondfish.ts`，按 `generated/pondfish.schema.ts` 组装），`c_give("pondfish", count)` 向物品栏放入指定数量，每条占一格，数量默认 1。放在地上的鱼每隔几秒跳动一次，被拿起或装进容器后停止。重量在 40.89～55.28 之间随机，偏向中间值；掉落它的生物记为归属。重量、归属和腐坏时间写入存档。3 天腐坏成 `fishmeat_small`，潮湿不会加快；它带 `smallcreature` 标签，不能放进冰箱。

未接入：`MURDER` 动作、名称前的“Thirsty”／“Parched”形容词（`EntityScript:GetAdjective`）和奖杯秤。同文件的 `pondeel` 未移植。

### 调试鱼人

`c_spawn("merm")` 在鼠标位置生成一只鱼人（`merm.lua`），第二个参数指定数量；没有物品形态，`c_give("merm")` 被拒绝。生命 500、伤害 30 等数值取自生成的 `MERM_CONFIG.tuning`。它攻击靠近的非鱼人玩家和其他目标，附近的鱼人会来帮忙；白天有同伴在外时回 `mermhouse`，着火或受惊时恐慌。带 `merm` 标签的玩家可以把它的食物交给它来雇佣，附近没有领队的鱼人会一起跟随；雇佣后跟着玩家战斗、砍树、挖矿，忠诚耗尽后回家。它会戴上交给它的帽子。`c_save()` 导出后重载可恢复 ID、位置、名字、生命、携带物和装备、家的位置、计时器、`mermcandidate` 的卡路里，以及 `wantstoteleport`、`mummy`；跟随关系的剩余时间不存档。默认 `Cluster_1` 最新 Master 快照含 21 只鱼人，Caves 不含。

鱼人王（`mermkingmanager`）未移植，王座、变身和国王加成的分支按 Lua 写好，但游戏中不会触发。万圣夜和牛年活动系统也没有接入，读档的 `mummy` 只作为记录保留。未接入：技能树相关分支、跳船、落水、坠入虚空、寄生复活。

### 调试石虾

`c_spawn("rocky")` 在鼠标位置生成一只石虾（`rocky.lua`），不接受额外参数；没有物品形态，`c_give("rocky")` 被拒绝。bank、build 均为 `rocky`，三种颜色随机。体型从 0.75 开始，每 60～70 秒长一点，最大 1.2，酸雨中缩小；伤害为 75 × 体型，生命上限 3000 × 体型，速度 2 ÷ 体型，体型越大声音越低。攻击间隔 3 秒、距离 4。累计受到 200 点伤害、遇到敌对飞行物或受惊时缩进壳里，减免 95% 并每秒回复 10 点生命，5 秒后出来。它会捡起 15 单位内落地满 8 秒的石质食物（`rocks`、`flint` 等）吃掉。把石质食物交给它会让它跟随玩家 180 秒（带 `polite` 标签的玩家 240 秒，累计最多 1200 秒）；它正在攻击的玩家给食物只会让它停手。被作祟时恐慌，25% 概率长大。成员 8.1 秒后自建 `rockyherd` 牧群。`c_save()` 导出后重载可恢复 ID、位置、生命、颜色、体型、携带物和牧群位置；跟随关系不存档。默认 `Cluster_1` 最新 Caves 快照含 26 只石虾和 3 个牧群，Master 不含。未接入：寄生复活与尸体、动态阴影。

### 调试喷吐蜘蛛

`c_spawn("spider_spitter")` 在鼠标位置生成一只喷吐蜘蛛（`spider.lua` 的 `create_common` + `create_spitter`），不接受额外参数；`c_give("spider_spitter", 2)` 向物品栏放入两只活体，每只一格，数量默认 1。bank `spider_spitter`、build `DS_spider2_caves`（`anim/ds_spider2_caves.zip`）。生命 350、近战伤害 20、攻击间隔 `5 + random() * 2` 秒（`combat` 的冷却从 0 开始，世界时间过了一个间隔才能首次攻击）、攻击／近战／命中距离 5／2／3、走 4、跑 5，`WarriorRetarget` 每 2 秒在 10 单位内索敌，理智光环 −`SANITYAURA_MED`，音效取 `dontstarve/creatures/cavespider/`。`MakeWeapon` 给它一把不存档的隐藏武器（伤害 20、射程 5–9、`projectiledelay` 1/12 秒，丢下即移除）；目标在近战距离外时 `doattack` 进入 `spitter_attack`：装备武器、逐帧面向目标，第 7 帧 `spit_web`，第 21 帧 `DoAttack` 发射 `spider_web_spit`（每秒 20 单位直线飞行，命中距离 1，经持有者 `combat` 结算伤害）并播 `spit_voice`，退出时卸下武器；喷吐不调用 `StartAttack`，因此不开始冷却。近距离进入普通 `attack`。酸雨浸染（`acidinfusible`）时武器改发 `spider_web_spit_acidinfused`（射程 12 单位，命中或落空时生成 `round_puff_fx_sm` 后移除），伤害乘以浸染倍率；冷却中目标在 4.5 单位内时 `RunAway` 远离到 5 单位，超出时 `FaceEntity` 面向目标。被牵引时为领队解锁 `mutator_spitter` 配方、万圣节月亮突变未接入；`spider_web_spit` 只作为飞行物生成，不能 `c_spawn`。`c_save()` 导出后重载可恢复 ID、位置、生命与腐败计时。默认 `Cluster_1` 的 Master 与 Caves 快照都不含喷吐蜘蛛。

`c_spawn("spider_water")` 在鼠标位置生成一只水蜘蛛（`spider.lua` 的 `create_common` + `create_water`），不接受额外参数；`c_give("spider_water", 2)` 向物品栏放入两只活体，每只一格，数量默认 1。陆地 bank／build `spider_water`（`anim/spider_water.zip`），入海时 `amphibiouscreature` 换成 bank `spider_water_water`、build `spider_water_water`（`anim/spider_water_water.zip`），上岸换回；两个 bank 的 clip 时长不同，`SetBank` 时一并切换。状态图为 `SGspider_water`（游动漂浮与第 16 帧冲刺、尾迹 `boat_water_fx`、水中进食的 `ocean_splash_small1`、两栖跳跃 `hop_pre`／`hop_pst` 与 `splash_green`、`mutate` 与 `spider_mutate_fx`），brain 为 `spider_waterbrain`（可在水面漫游，`EatFishAction` 追咬海鱼，`eat_cooldown` 计时 20 秒）。生命 200、伤害 20、攻击间隔 `3 + random() * 2` 秒，`WaterRetarget` 索敌；可以下海寻路（`pathcaps.allowocean`），不会沉没。被牵引时为领队解锁 `mutator_water` 配方、进食变异剂的分支、`_quaking` 时不出巢、海钓中的鱼（需要 `oceanfishingrod`）与万圣节月亮突变未接入。`c_save()` 导出后重载可恢复 ID、位置、生命、腐败计时与 `timer`（`eat_cooldown`、`investigating`）。默认 `Cluster_1` 的 Master 与 Caves 快照都不含水蜘蛛。

`c_spawn("spider_moon")` 在鼠标位置生成一只破碎蜘蛛（`spider.lua` 的 `create_common` + `create_moon`），不接受额外参数；`c_give("spider_moon", 2)` 向物品栏放入两只活体，每只一格，数量默认 1。bank `spider_moon`、build `ds_spider_moon`（`anim/ds_spider_moon.zip`），`spider_moon_common_init` 把 `web` 符号换成 `spider_white` 的并放大到 1.25 倍，加 `lunar_aligned`、`soulless` 标签。生命 250、伤害 25、攻击间隔 3 秒、攻击／命中距离 6／3，`WarriorRetarget` 每 1 秒索敌，走 3、跑 5，理智光环 −`SANITYAURA_MED`，音效取 `turnoftides/creatures/together/spider_moon/`。目标在 3 单位外时 `doattack` 进入 `spike_attack`：`StartAttack`、播 `hide`，第 14 帧 `DoSpikeAttack` 在进入时记下的目标位置周围生成 2–4 根 `moonspider_spike`（`shuffleArray` 打乱 5 种尖刺符号，跳过非地面和地洞旁的点），`animover` 后 `spike_attack_pst`（`hit_shield`、`unhide`）回 `idle`；近处进入普通 `attack`。尖刺 0–0.25 秒后升起，以蜘蛛的 `combat` 对 0.5 单位内（加对方物理半径）的目标造成 10 点伤害，2–2.5 秒后碎裂再打一次，`spike_pst` 结束两帧后移除；不伤自己的蜘蛛、同一领队的随从，无领队时不伤其他破碎蜘蛛。`moonspider_spike` 不存档，只由破碎蜘蛛生成，不能 `c_spawn`。死亡不留尸体（`sg.mem.nocorpse`），`LoadCorpseData`（只有 spidercorpse 调用）、被牵引时为领队解锁 `mutator_moon` 配方未接入。`c_save()` 导出后重载可恢复 ID、位置、生命与腐败计时。默认 `Cluster_1` 的 Master 快照含 20 只破碎蜘蛛，Caves 不含。

`c_spawn("mutator_water")` 在鼠标位置放下一个海黾变身涂鸦（`spider_mutators.lua` 的 `MakeMutatorFn("water", …)`），不接受额外参数；`c_give("mutator_water", 3)` 向物品栏放入三个，同格堆叠，上限 20。bank／build `spider_water_mutator`（`anim/spider_water_mutator.zip`），播放 `water`，小号漂浮。可食（肉类，次要类型怪物；生命 −3、饥饿 12.5、理智 −10），燃料值 15，`MakeSmallBurnable`（7.5 秒，不引燃周围），作祟时被弹开。`spidermutator` 的变异目标是 `spider_water`：手持对准活着的蜘蛛执行“喂养”（`MUTATE_SPIDER`），对方记下目标和给予者并进入 `mutate`，消耗一个；目标本就是水蜘蛛时失败（`SAMETYPE`）。蜘蛛自己去吃（`EAT` 的处理器 `Mutate(inst, true)`）或吃下后的 `OnEat` 也会变异。`mutate` 播放 `mutate_pre` 后生成 `spider_mutate_fx`，0.25 秒后在原地生成 `spider_water`、令其跟随原领队或给予者、继承战斗目标并进入 `mutate_pst`，再移除原蜘蛛。未接入：对物品栏里的蜘蛛使用时原位替换的分支（`spidermutator.lua` 14–25，TS 物品栏没有按槽位的 `GetItemSlot`／`GiveItem`），目前会走世界分支；其余六种变身涂鸦。`c_save()` 导出后重载可恢复 ID、位置与堆叠数。默认 `Cluster_1` 的 Master 与 Caves 快照都不含它。

### 调试发条战车

`c_spawn("deer")` 在鼠标位置生成一头无眼鹿（`deer.lua`），不接受额外参数；`c_give("deer")` 会被拒绝。美术用 `anim/deer_basic.zip`、`anim/deer_action.zip` 的 bank `deer` 和 build `deer_build`，六向朝向。生成的鹿不属于鹿群：平时闲逛和吃草，附近有玩家时抬头面向玩家，被玩家攻击后逃跑，并让附近的鹿锁定同一目标。鹿群由森林世界的 `deerherding`、`deerherdspawner` 管理，成员来自存档。带角的鹿高速撞上未砍倒的树会掉下 `deer_antler1`–`3`。项目的季节不推进，所以入冬长角和迁徙在游戏中暂不触发。

`c_spawn("rook")` 在鼠标位置生成一座发条战车（`rook.lua` 的 `MakeRook`），不接受额外参数。它是世界 prefab，不支持 `c_give`。美术用 `anim/rook.zip`、`anim/rook_attacks.zip` 的 bank `rook` 和 build `rook_build`，四向朝向，缩放 0.66，按 SGrook 循环 `idle`。12 单位内有角色时先 `taunt`，再用 `atk_pre` → `paw_loop` 蓄力 1 秒，然后循环 `atk` 冲锋。冲锋以 16 单位／秒前进，命中身前目标（伤害 90，对玩家减半）后进入 `runningattack`；速度平方不低于 42 时撞上可工作的物体（捕虫网类除外），两帧后将其摧毁并播放 `collapse_small`。冲过头或急转弯时用 `atk_skid` 滑停。攻击冷却时远离目标，离家时走回 `home`，在家且 20 单位内无威胁时入睡。电击后进入眩晕（`shock_to_stun` → `stun_loop` → `stun_pst`）。脱战 6 秒后每 3 秒回复 15 点生命。死亡掉 2 个 `gears` 并淡出移除。

`c_save()` 导出后重载可恢复 ID、位置、生命、`knownlocations.home` 和 `followermemory`（记住的领队），并回到循环 `idle`。默认 `Cluster_1` 最新 Master 快照含 1 座，Caves 为 0。未接入：用齿轮驯服（`gears` 的 `useabletargeteditem` 未移植）、跳船状态、电击特效实体。

`c_spawn("rook_nightmare")` 在鼠标位置生成一座损坏的发条战车（同一文件的 `nightmare_common_postinit`、`nightmare_master_postinit`），不接受额外参数，不支持 `c_give`。与 `rook` 共用 bank、状态图、行为树、战斗数值和存档字段，build 换成 `rook_nightmare`（`anim/rook_nightmare.zip`）；另加 `cavedweller`、`shadow_aligned` 标签和 `acidinfusible`（酸雨中强化）；掉落改为 `rook_nightmare` 掉落表。洞穴里的棋械残骸被锤出或用齿轮修复时生成它：前者攻击锤击者，后者跟随修理者。`c_save()` 导出后重载恢复 ID、位置、生命、`home` 和记住的领队，回到循环 `idle`。默认 `Cluster_1` 最新 Caves 快照含 17 座，Master 为 0。未接入：`ruinsrespawn` 状态与 `rook_nightmare_ruinsrespawner_inst`、`rook_nightmare_spawner`。

### 调试冰圈与火圈

`c_spawn("deer_red")` 和 `c_spawn("deer_blue")` 在鼠标位置生成克劳斯的红鹿、蓝鹿（`deer.lua` 的 `common_fn(gem)`），不接受额外参数；`c_give` 会被拒绝。

- 单独生成的鹿没有主人（`keeper`），0.5～2 秒后挣脱锁链：掉出 `redgem` 或 `bluegem`，原地换成一头 `deer`，并留下 `deer_unshackle_fx`。想看它施法，要在挣脱前攻击它。
- 生命 1500、伤害 50。被攻击后追击攻击者，并让附近的宝石鹿锁定同一目标；开战 4 秒后对目标施法，红鹿放火圈（持续 4 秒，冷却 8 秒），蓝鹿放冰圈（持续 6 秒，冷却 10 秒），冷却期间用角攻击。脱战后挣脱锁链。
- 有主人时留在它身边的固定位置，听 `deercast` 对附近所有敌人施法，每次最多 6 个圈。克劳斯未移植，游戏内目前没有主人。
- 两者都带 `deergemresistance`；红鹿没有 `burnable`，蓝鹿没有 `freezable`。站进另一种宝石的圈里会跑出来。
- `c_save()` 保留 ID、位置、生命、`deercast_cd`、`keeper` 和 `keeperoffset`。未移植：冬季盛宴的外观和铃铛声。

`c_spawn("deer_ice_circle")` 和 `c_spawn("deer_fire_circle")` 在鼠标位置生成克劳斯的蓝鹿、红鹿施放的法阵（`deer_fx.lua` 的 `MakeFX`），不接受额外参数，不支持 `c_give`。

- 冰圈约 3 秒长到半径 3：圈内减速到 0.4 倍、体温降到 -2、增加 0.1 困倦，并立即熄灭着火的生物。冻结要等施法者调用 `TriggerFX`，单独生成的冰圈不会冻住生物，只会让寒冷值累积到抗性的 70%。
- 火圈半径 3.6：站满 30 帧后点燃有生命的可燃生物，解除冻结，体温升到 72，每半秒造成 2.5 点火焰伤害。冰圈 3 单位内的生物不受点燃、解冻和升温影响。
- 带 `deergemresistance` 的生物不受两者影响。法阵由施法者调用 `KillFX` 结束，单独生成的一直存在到离开世界；`persists = false`，`c_save()` 不导出。

它们生成的 `deer_ice_fx`、`deer_ice_flakes`、`deer_ice_burst`、`deer_fire_flakes`、`deer_fire_burst` 不开放 `c_spawn`。红蓝鹿施法时角上的蓄力特效 `deer_ice_charge`、`deer_fire_charge` 也不开放。未移植：克劳斯。

### 调试熔岩虫

`c_spawn("lavae")` 在鼠标位置生成一只熔岩虫（`lavae.lua` 的 `fn`），不接受额外参数。它是世界 prefab，不支持 `c_give`。美术用 `anim/lavae.zip` 的 bank `lavae` 和 build `lavae`，六向朝向，带橙色灯光，按 SGlavae 循环 `idle`。行走时每 3 帧留下一段 `lavae_move_fx` 拖尾。有目标时先走近，再用 `atk_pre` → `atk` → `atk_pst` 跳跃攻击（伤害 50，攻击间隔 4 秒，攻击距离 6、命中距离 3）；碰到没有 `fueled` 的可燃物会点燃它。30 秒后自毁。普通死亡掉 5 个 `houndfire`；冰冻后解冻即碎裂死亡，掉 2 个 `houndfire` 和 3 个 `rocks`。

它的目标由 `mother`（龙蝇）提供：龙蝇吐出熔岩虫时调用 `LockTargetFn`。单独生成的熔岩虫没有 `mother`，会在 3 秒内进入重置状态，播放 `taunt` 后回到 50 单位内的一个熔岩池并移除；附近没有熔岩池时原地移除。

`c_save()` 导出后重载可恢复 ID、位置、生命、`selfdestruct` 剩余时间和 `mother`，并回到循环 `idle`。默认 `Cluster_1` 的 Master 与 Caves 均为 0。未接入：`lavae_pet` 及其专用状态。

`c_spawn("friendlyfruitfly")` 在鼠标位置生成一只友好果蝇（`fruitfly.lua` 的 `friendlyfn`），不接受额外参数。它是世界 prefab，不支持 `c_give`。美术用 `anim/fruitfly.zip` 的 bank `fruitfly` 和 `anim/fruitfly_good.zip` 的 build `fruitfly_good`，四向朝向，缩放 0.75，小地图图标 `friendlyfruitfly.png`。生成后先播放 `plant_dance_pre` → `plant_dance_loop` → `plant_dance_pst`（SGfruitfly 的 `taunt`），再循环 `idle`，偶尔 `spin`。被击退时的表现与蜘蛛相同（见 `c_spawn("spider")`）。

它飞向自身（有主人时为主人）20 单位内不开心且处于可照料阶段的作物，跳舞 77 帧后照料一次（`INTERACT_WITH`）；没有作物时在附近游荡，可以飞越海面。生命 100，不还手；死亡没有掉落。可用 `c_spawn("farm_plant_carrot")` 等作物验证。

`c_save()` 导出后重载可恢复 ID、位置和生命。默认 `Cluster_1` 的 Master 与 Caves 均为 0。主人是 `fruitflyfruit`：有果实时果蝇跟随它，并在夜间靠近主人时睡觉。未接入：`override_combat_fx_size`。

`c_spawn("fruitflyfruit")` 在鼠标位置生成一个友好果蝇果（`fruitfly.lua` 的 `fruitfn`），`c_give("fruitflyfruit")` 把它放进物品栏，都不接受额外参数。每格只放一个，不可堆叠。美术用 `anim/fruitflyfruit.zip` 的 bank／build `fruitflyfruit`，单朝向，播放不循环的 `idle`；物品栏图标 `fruitflyfruit.tex`，水上浮起（`med`，缩放 0.7）。标签 `fruitflyfruit`、`nonpotatable`、`irreplaceable`。

生成 0 秒后（`OnInit`），它在世界里找友好果蝇；没有就在 35 单位内找一处可走的地面（12 次尝试，找不到时用自己的位置）生成一只，让它面向果实，然后成为它的主人。果蝇跟随果实，在物品栏里时跟随拿着它的玩家。世界里已有友好果蝇时，新果实把它接过来；和原版一样，失去果蝇的旧果实随即死亡。果蝇死亡或被移除时，果实死亡（`OnLoseChild`）：播放 `idle_dead`，图标换成 `fruitflyfruit_dead.tex`，去掉 `fruitflyfruit` 标签、加上 `show_spoilage`，获得暂停的 2880 秒腐烂计时、燃料值 90，以及小型可燃（燃烧 7.5 秒）和火焰传播。检查死亡果实显示 `DEAD`。死亡果实不会再找或生成果蝇。

`c_save()` 导出后重载可恢复 ID、位置、`deadchild`、腐烂计时和 `leader` 的跟随者，在地面和物品栏里都一样；读档时 `deadchild` 先让果实死亡，再读腐烂计时。默认 `Cluster_1` 的 Master 与 Caves 均为 0。未接入：果实在物品栏里死亡时原版会先取下再放回同一位置，以刷新物品格（`fruitfly.lua:486-497`），这里的物品格直接读取图标和新鲜度；`RemoveFromOwner` 也未移植。

`c_spawn("glommer")` 在鼠标位置生成一只格罗姆（`prefabs/glommer.lua` 的 `fn`），不接受额外参数。它是世界 prefab，不支持 `c_give`。美术用 `anim/glommer.zip` 的 bank／build `glommer`，冰冻时叠加 `anim/frozen.zip`；皮肤 `glommer_fantasy` 来自 `anim/dynamic/glommer_fantasy.zip`。四向朝向，小地图图标 `glommer.png`。它循环 `idle_loop`，偶尔 `bored`（落地弹跳），飞行时每 4 帧扇一次翅膀。每 960～1920 秒吐出一个 `glommerfuel`（SG `goo`），可用 `c_spawn("glommerfuel")` 对照该物品。

`c_save()` 导出后重载可恢复 ID、位置、皮肤、生命、燃料剩余时间和 `ShouldLeaveWorld`。默认 `Cluster_1` 的 Master 有 1 只，Caves 为 0。领队 `glommerflower` 未移植，因此游戏里它不跟随，也不睡觉。未接入：`glommercorpse`、`maprevealable`、`deathloothandler`。

`c_spawn("lunarthrall_plant")` 在玩家前方生成一株致命亮茄（`prefabs/lunarthrall_plant.lua` 的 `fn`），不接受额外参数。它是世界 prefab，不支持 `c_give`。美术用 `anim/lunarthrall_plant_front.zip`，背面子实体用 `anim/lunarthrall_plant_back.zip`，冰冻时叠加 `anim/frozen.zip`；单朝向，每株随机 0.6～1 的明度，一半概率左右镜像。生命 1000，攻击 100 点并附加 30 点位面伤害；受到非位面伤害时按 `(√(4×伤害+64)−8)×4` 压缩。被攻击时反击，打击 4 单位内的目标。

`c_save()` 导出后重载可恢复 ID、位置、生命、`targetswitched` 计时、冰冻抗性和寄生的植物（`targetplant`）。读档后寄生的草、树苗、浆果丛或农作物停止生长、不能采摘，亮茄按植物当前帧的高度选 `short`／`med`／`tall` 三套动画；`c_spawn` 生成的没有寄生目标，用 `med`。默认 `Cluster_1` 的 Master 有 6 株，Caves 为 0。12 单位内有玩家等目标时，亮茄放出藤蔓追击；放出的藤蔓全部被打死后进入疲惫状态。未接入：`lunarthrall_plantspawner`、`electrocute_fx`、泛光。

`c_spawn("lunarthrall_plant_vine_end")` 和 `c_spawn("lunarthrall_plant_vine")` 生成亮茄的藤蔓和它沿途留下的藤节（同一文件的 `vineendfn`、`vinefn`），不接受额外参数，都不支持 `c_give`。两者 `persists = false`，`c_save()` 不保存，读档后由亮茄重新放出。单独生成的藤蔓没有所属的亮茄，也就没有目标，随即缩回并消失；单独生成的藤节只播放 `idle`。藤蔓生命 200，攻击 65 点并附加 10 点位面伤害，两次攻击至少间隔 2 秒；每前进一段留下一个藤节，最多 7 个，周围 4 单位内没有亮茄或弱藤节时留下的是弱藤节，可被攻击，伤害、寒冷和电击都转给藤蔓。美术用 `anim/lunarthrall_plant_vine.zip`，弱藤节用 `anim/lunarthrall_plant_vine_big.zip`，六朝向。

`c_spawn("lordfruitfly")` 在玩家前方生成果蝇王，`c_spawn("fruitfly")` 生成一只果蝇，都不接受额外参数，也都不支持 `c_give`。两者由 `lordfruitfly.ts` 按 `generated/lordfruitfly.schema.ts` 组装，与友好果蝇共用 `fruitfly_common.ts`、`SGfruitfly.ts` 和 bank `fruitfly`；大脑是 `fruitflybrain.ts`。果蝇王用 build `fruitfly_evil`，缩放 2，生命 1500，攻击 25；果蝇用 `fruitfly_evil_minion`，缩放 0.5，生命 100，攻击 5。
`c_spawn("lordfruitfly")` 在鼠标位置生成果蝇王，`c_spawn("fruitfly")` 生成一只果蝇，都不接受额外参数，也都不支持 `c_give`。两者由 `lordfruitfly.ts` 按 `generated/lordfruitfly.schema.ts` 组装，与友好果蝇共用 `fruitfly_common.ts`、`SGfruitfly.ts` 和 bank `fruitfly`；大脑是 `fruitflybrain.ts`。果蝇王用 build `fruitfly_evil`，缩放 2，生命 1500，攻击 25；果蝇用 `fruitfly_evil_minion`，缩放 0.5，生命 100，攻击 5。被击退时的表现与蜘蛛相同（见 `c_spawn("spider")`）。

果蝇王攻击 15 单位内的玩家，攻击冷却时躲开；没有对手时去破坏 20 单位内开心且可照料的作物（`ATTACKPLANT`），或在翻好的土坑里种下杂草（`PLANTWEED`）。它每 30 秒最多召唤一次果蝇，凑到 4 只；果蝇跟随它做同样的破坏，失去首领且破坏过作物后才攻击玩家。果蝇王死亡掉落 `plantmeat` 和 8 次种子抽取（100%、25% 交替，世界里有友好果蝇时）；没有友好果蝇时掉 `fruitflyfruit`。

自然出现由 `farming_manager` 决定：开局 16800 秒的计时结束后，作物成熟时若 4 单位内有至少 15 株成熟作物、玩家在 15 单位内且世界里没有果蝇王，它从 20 单位高处落下。每株作物腐烂使计时提前 240 秒；它死后重新计时 9600 秒。采摘被杂草压制的作物有 5% 概率飞出一只果蝇。

`c_save()` 导出后重载可恢复两者的 ID、位置和生命，以及果蝇王的家（`knownlocations.home`）和手下（`leader`）；计时器存在 `world.systems.worldsettingstimer`。默认 `Cluster_1` 的 Master 与 Caves 均为 0。未接入：`override_combat_fx_*`。

### 龙蝇 `dragonfly`

`c_spawn("dragonfly")` 在鼠标附近生成一只龙蝇（`dragonfly.ts`、`SGdragonfly.ts`、`dragonflybrain.ts`），`c_give("dragonfly")` 被拒绝。生命 27500，锁定 15 单位内的玩家；生命降到 80%／50%／20% 时飞到熔岩池边吐熔岩虫，最后一只死亡后狂暴 60 秒（换火焰 build、发光、攻击 300、每 20 秒三连砸地）。5 秒内受到 1250 以上伤害会被击倒 10 秒，击倒期间累计 2500 伤害掉落一片 `dragon_scales`。淋湿到 90% 会退出狂暴。没有玩家可打时 10 秒后重置并回满血；离出生点太远、被水包围或离屏 10 秒后飞走。单独生成的龙蝇飞走后直接移除，`c_spawn("dragonfly_spawner")` 生成的会回到生成器并再次放出。

`c_save()` 导出后重载可恢复 ID、位置、生命、湿度、`rampingspawner` 的波次与熔岩虫、`groundpound_cd`、出生点和各抗性；狂暴不入档，存档时正与玩家战斗的龙蝇会在读档 1 秒后重置（`playercombat`）。默认 `Cluster_1` 的 Master 与 Caves 均为 0（Master 有 1 个 `dragonfly_spawner`）。未接入：战斗音乐、冬季盛宴外观、成就，以及掉落表里的 `dragonflyfurnace_blueprint`。

### 雕像草图 `sketch`、`chesspiece_*_sketch`

`c_spawn("chesspiece_beequeen_sketch")` 在鼠标位置生成蜂王雕塑草图，`c_give("chesspiece_beequeen_sketch", count)` 把它放进物品栏（省略数量时一个，不堆叠）。`sketch.lua` 的 44 种草图都可用，ID 是 `chesspiece_<棋子>_sketch`：`pawn`、`rook`、`knight`、`bishop`、`muse`、`formal`、`deerclops`、`bearger`、`moosegoose`、`dragonfly`、`clayhound`、`claywarg`、`butterfly`、`anchor`、`moon`、`carrat`、`malbatross`、`crabking`、`toadstool`、`stalker`、`klaus`、`beequeen`、`antlion`、`minotaur`、`beefalo`、`guardianphase3`、`eyeofterror`、`twinsofterror`、`kitcoon`、`catcoon`、`manrabbit`、`daywalker`、`deerclops_mutated`、`warg_mutated`、`bearger_mutated`、`yotd`、`sharkboi`、`wormboss`、`daywalker2`、`yots`、`wagboss_robot`、`wagboss_lunar`、`yoth`、`vault_pillar_guard`。`c_spawn("sketch")` 生成没有指定棋子的草图，按第一种（卒子）处理。实体都是 `sketch`（`sketch.ts`）。

把草图交给雕刻台 `sculptingtable`，雕刻台会记住它（`craftingstation`），同一种不再接受；锤掉雕刻台时已记住的草图会掉回来。龙蝇、蜂后、大理石雕像、麦斯威尔雕像和骑士雕像现在会掉落各自的草图。

`c_save()` 导出后重载可恢复草图的 ID、位置和棋子（`sketchitem`），以及雕刻台记住的草图。默认 `Cluster_1` 的最新 Master 有 28 张、Caves 有 4 张。未接入：雕刻台按记住的配方开放制作（`builder` 的 `station_recipes`）和雕出棋子（`CreateItem`）、风滚草的草图掉落、草图的擦除，以及旧存档按 `sketchid` 或名称查找棋子。

### 蓝图 `blueprint`、`bundlewrap_blueprint`

`c_spawn("bundlewrap_blueprint")` 在鼠标位置生成捆绑包装的稀有蓝图，`c_give("bundlewrap_blueprint", count)` 把它放进物品栏（省略数量时一个，不堆叠）。`c_spawn("blueprint")`、`c_give("blueprint")` 生成随机配方的普通蓝图。两者的实体都是 `blueprint`（`blueprint.ts`），名称、图标和美术随 `recipetouse`、`is_rare` 变化；其他 `<配方>_blueprint` 尚未注册。

对自己或从物品栏使用时执行 `TEACH`。项目默认自由制作（`Builder.freebuildmode`），所有配方都算已知，所以使用时提示“我已经知道那个了。”，蓝图不消耗；把 `freebuildmode` 关掉后按原版学习并消耗。普通蓝图可以燃烧，被作祟时有 50% 概率换成另一个未知配方；稀有蓝图两者都不会。

`c_save()` 导出后重载可恢复 ID、位置、名称、配方和稀有度，存档 ID 都是 `blueprint`。默认 `Cluster_1` 的最新 Master 有 23 张、Caves 有 1 张。未接入：学习音效、已学配方的存档、`erasablepaper` 的擦除、图鉴字段。

### 蜂后 `beequeen`、`beeguard`、`honey_trail`

`c_spawn("beequeen")` 在鼠标附近生成蜂后（`beequeen.ts`、`SGbeequeen.ts`、`beequeenbrain.ts`），锤击 `beequeenhivegrown` 也会召出她；`c_give("beequeen")` 被拒绝。生命 22500，攻击 120。没有蜂卫时召唤 4～5 只，生命降到 75%／50%／25% 时尖叫并进入下一阶段：第二阶段起补足到 8 只蜂卫，第三阶段起命令蜂卫集火（蜂卫变胖、加速，期间她有巨大的降智光环）。连续挨打 5 秒后闪避到人少的位置，沿途滴下蜂蜜。15 秒没有目标时带着蜂卫飞走，离屏 10 秒后移除。

`c_spawn("beeguard")` 生成一只蜂卫（`beeguard.ts`、`SGbeeguard.ts`、`beeguardbrain.ts`）：生命 180，有蜂后时围着她列队，没有时攻击 15 单位内的玩家。`honey_trail`（`honey_trail.ts`）是蜂后滴下的蜂蜜，让踩到的角色速度变为 0.4 倍，不入档，也没有调试命令。被击退时的表现与蜘蛛相同（见 `c_spawn("spider")`）。

`c_save()` 导出后重载可恢复 ID、位置、生命、出生点／队列位置、两个冷却计时器、各抗性、`boost`（指挥范围）以及蜂卫所属的蜂后；阶段按生命重算。默认 `Cluster_1` 的 Master 与 Caves 均为 0。未接入：战斗音乐、养蜂笔记的友方蜂卫（`friendid`、`TryToFindQueen`）和尸体 prefab。

### 调试发条主教

`c_spawn("bishop")` 在鼠标位置生成一座发条主教（`bishop.lua` 的 `MakeBishop`），不接受额外参数。它是世界 prefab，不支持 `c_give`。美术用 `anim/bishop.zip` 的 bank `bishop` 和 build `bishop_build`，平时四向朝向，`taunt` 期间改为六向，按 SGbishop 循环 `idle_loop`。12 单位内有角色时先 `taunt`，再走近并播放 `atk2_pre` → `atk2_loop` 蓄力：约 0.2 秒后在目标脚下出现准星 `bishop_targeting_fx`，跟随目标的速度逐渐变慢。约 1 秒后播放 `atk2_pst`，射出一道光束，落点生成 `bishop_charge2_fx`，0.6 秒内命中范围 2 单位内的目标各一次（伤害 40，带电：未绝缘目标乘 1.5 再加湿度，绝缘目标减半）。被电击后进入眩晕状态 `stun_*`，可再被打断。

`c_save()` 导出后重载可恢复 ID、位置、生命、`knownlocations.home` 和 `followermemory`（记住的领队），并回到循环 `idle_loop`；准星、光束和落点特效不存档。默认 `Cluster_1` 最新 Master 快照含 2 座，Caves 为 0。未接入：用齿轮驯服（`gears` 的 `useabletargeteditem` 未移植）、玩家被电击的状态、跳船状态、电击特效实体。

`c_spawn("bishop_nightmare")` 在鼠标位置生成一座损坏的发条主教（同一文件的 `nightmare_common_postinit`、`nightmare_master_postinit`），不接受额外参数，不支持 `c_give`。与 `bishop` 共用 bank、状态图、行为树、战斗数值和存档字段，build 换成 `bishop_nightmare`（`anim/bishop_nightmare.zip`）；另加 `cavedweller`、`shadow_aligned` 标签和 `acidinfusible`（酸雨中强化）；掉落改为 `bishop_nightmare` 掉落表。洞穴里的棋械残骸被锤出或用齿轮修复时生成它：前者攻击锤击者，后者跟随修理者。`c_save()` 导出后重载恢复 ID、位置、生命、`home` 和记住的领队，回到循环 `idle_loop`。默认 `Cluster_1` 最新 Caves 快照含 22 座，Master 为 0。未接入：`ruinsrespawn` 状态与 `bishop_nightmare_ruinsrespawner_inst`、`bishop_nightmare_spawner`。

### 调试发条骑士

`c_spawn("knight")` 在鼠标位置生成一座发条骑士（`knight.lua` 的 `MakeKnight`），不接受额外参数。它是世界 prefab，不支持 `c_give`。美术用 `anim/knight.zip` 的 bank `knight` 和 build `knight_build`，平时四向朝向，`taunt` 期间改为六向，按 SGknight 循环 `idle_loop`。10 单位内有角色时先 `taunt`，再走近并播放 `atk`，第 14 帧近战命中（伤害 40，攻击间隔 2 秒，攻击距离 2.5、命中距离 2.75）。攻击冷却时远离目标，这期间受击的硬直间隔从 0.75 秒延长到 2 秒；不在闪避时，攻击冷却中的待机受击不受硬直间隔限制。离家时走回 `home`，在家且 20 单位内无威胁时入睡。被电击后进入眩晕状态 `stun_*`，受击 4 次后起身。脱战 6 秒后每 3 秒回复 15 点生命。死亡掉 2 个 `gears` 并淡出移除。

`c_save()` 导出后重载可恢复 ID、位置、生命、`knownlocations.home` 和 `followermemory`（记住的领队），并回到循环 `idle_loop`。默认 `Cluster_1` 最新 Master 快照含 1 座，Caves 为 0。未接入：用齿轮驯服（`gears` 的 `useabletargeteditem` 未移植）、跳船状态、电击特效实体、`knight_yoth` 的冲锋（`joust_*`）和 `despawn`／`spawned` 状态。

`c_spawn("knight_nightmare")` 在鼠标位置生成一座损坏的发条骑士（同一文件的 `nightmare_common_postinit`、`nightmare_master_postinit`），不接受额外参数，不支持 `c_give`。与 `knight` 共用 bank、状态图、行为树、战斗数值和存档字段，build 换成 `knight_nightmare`（`anim/knight_nightmare.zip`）；另加 `cavedweller`、`shadow_aligned` 标签和 `acidinfusible`（酸雨中强化）；掉落改为 `knight_nightmare` 掉落表。洞穴里的棋械残骸被锤出或用齿轮修复时生成它：前者攻击锤击者，后者跟随修理者。`c_save()` 导出后重载恢复 ID、位置、生命、`home` 和记住的领队，回到循环 `idle_loop`。默认 `Cluster_1` 最新 Caves 快照含 16 座，Master 为 0。未接入：`ruinsrespawn` 状态与 `knight_nightmare_ruinsrespawner_inst`、`knight_nightmare_spawner`。

### 调试墨荒之手（Jitters）

`c_spawn("shadowthrall_hands")` 在鼠标位置生成一只墨荒之手（`shadowthrall_hands.lua` 的 `fn`；玩家带 `player_shadow_aligned` 标签时显示为 Jitters），不接受额外参数。它是世界 prefab，不支持 `c_give`。美术用 `anim/shadow_thrall_hands.zip` 的 bank／build `shadow_thrall_hands`，四向朝向，循环 `idle`，`fx_red`、`fx_red_particle`、`hand_red` 自发光；另挂 3 个跟随符号的子实体（`anim/shadow_thrall_wings.zip` 的 `fx_flame` 跟随 `fx_flame_swap`，两个 `fx_fabric` 跟随 `fx_fabric_swap1`、`fx_fabric_swap2`）。生命 1000，每 3 秒寻找 12 个 DST 单位内的玩家；攻击为 `run_start`→`run`（奔跑时穿过障碍，每圈命中一次，最多 4 圈；有队友时命中后停下）→`run_stop`，伤害 35 加位面伤害 20，间隔 4 秒，与队友轮流攻击；同队的角吞下目标时在旁等待。死亡在第 53 帧掉落物品。走到虚空上会坠落，4 秒后回到附近陆地。

`c_save()` 导出后重载可恢复 ID、位置、生命、`knownlocations.spawnpoint` 和 `entitytracker` 的队友（`horns`、`wings`），读档后按队伍重设上次攻击时间，回到循环 `idle`。默认 `Cluster_1` 最新 Master 与 Caves 快照都不含它。未接入的内容与下文的墨荒之角相同。

### 调试墨荒之角（Rasp）

`c_spawn("shadowthrall_horns")` 在鼠标位置生成一只墨荒之角（`shadowthrall_horns.lua` 的 `fn`，英文名 Ink Blight；玩家带 `player_shadow_aligned` 标签时显示为 Rasp），不接受额外参数。它是世界 prefab，不支持 `c_give`。美术用 `anim/shadow_thrall_horns.zip` 的 bank／build `shadow_thrall_horns`，四向朝向（`slap` 期间八向），循环 `idle`，`fx_red`、`fx_red_particle`、`tip01`、`red_parts` 自发光；另挂 5 个跟随符号的子实体（`anim/shadow_thrall_wings.zip` 的 `fx_flame` 跟随 `fx_flame_swap` 并自发光，`fx_fabric` 跟随 `fx_fabric_swapRF`／`RB`／`LF`／`LB`），各从随机帧开始循环，不存档，随本体休眠和唤醒。生命 1200（死亡不淡出），伤害 20 加位面伤害 20，攻击间隔 4 秒，攻击距离 6；12 单位内的玩家成为目标，40 单位外放弃。4 单位内用 `slap` 向 45° 方向连扇 5 次（长 5.75、宽 2.5 的条形范围），更远则 `jump` 扑向目标：落地在 2.8 单位内砍倒树、凿碎石头、拆掉 NPC 可拆物（不挖树桩），击退并伤害目标；2.4 单位内的玩家或带 `devourable` 标签的目标，若其状态图有 `devoured` 状态就会被吞下，在 `spit` 中咀嚼 5 次后吐出。`spawndelay`（隐藏）→ `spawn`（`appear`）也会在落地时砍砸周围。死亡掉落 3～4 块 `voidcloth`、1～2 个 `horrorfuel` 和 2～3 个 `nightmarefuel`。走到虚空上会坠落，4 秒后回到附近陆地。

`c_save()` 导出后重载可恢复 ID、位置、生命、`knownlocations.spawnpoint` 和 `entitytracker` 的队友（`hands`、`wings`），读档后按队伍重设上次攻击时间，回到循环 `idle`。默认 `Cluster_1` 最新 Master 与 Caves 快照都不含它。未接入：同队的 `shadowthrall_wings` 和生成它们的 `shadowthrallmanager`、玩家被吞下的状态（SGwilson `devoured`）、`colouradder`／`colouraddersync`、冬季盛宴挂饰掉落、图鉴字段。

### 调试暗影水蛭

`c_spawn("shadow_leech")` 在鼠标位置生成一只暗影水蛭（`prefabs/shadow_leech.lua` 的 `fn`），不接受额外参数。它是世界 prefab，不支持 `c_give`。美术用 `anim/shadow_leech.zip` 的 bank／build `shadow_leech`，六向朝向，点采样，`SetMultColour` 的 alpha 为 0.5，`transparentonsanity` 按玩家理智在 0.8 以内浮动，循环 `idle`。生命 100（死亡不淡出），奔跑速度 6，只对疯狂的观察者有 -2/3 的理智光环。它跟踪的末日行者（`entitytracker` 的 `daywalker`）在 6 单位内时，brain 发出 `jump`：`jump_pre` 朝它对准，`jump` 以不超过 16.5 的速度扑过去，第 11 帧在 1.8 单位内调用末日行者的 `AttachLeech`，没吸上就落地 `flail` 1.2 秒再起身；末日行者在 6 单位外时跑向它，没有末日行者时游荡。受击时消失（`disappear`），以离开末日行者的方向在 4～8 单位内找一个可通行的点重新出现（`appear`）。死亡从 1 单位高处掉 1 个 `nightmarefuel` 并移除。`OnSpawnFor` 隐藏若干秒后从地下出现，`OnFlungFrom` 被甩出（`flung`）并落地 `flail`。

`c_save()` 导出后重载可恢复 ID、位置、生命和 `entitytracker` 的末日行者，读档后 `OnLoadPostPass` 把自己交还给它（`StartTrackingLeech`）。默认 `Cluster_1` 最新 Master 与 Caves 快照都不含它。未接入：生成、吸附和甩下它的 `daywalker`（末日行者；回放与测试用记录调用的替身），因此游戏里只能用 `c_spawn` 得到独自游荡的水蛭；`attached` 状态下跟随末日行者的符号也依赖它。

### 调试猎犬与月台袭击

`c_spawn("hound")`、`c_spawn("firehound")`、`c_spawn("icehound")`、`c_spawn("moonhound")`、`c_spawn("mutatedhound")` 在鼠标位置生成一只猎犬、火犬、冰犬、月犬或变异猎犬（`hound.lua` 的 `fndefault`、`fnfire`、`fncold`、`fnmoon`、`fnmutated`），`c_spawn("houndfire")` 生成火犬死后留下的一团火；都不接受额外参数。它们都是世界 prefab，不支持 `c_give`。美术用 `anim/hound_basic.zip` 的 bank `hound`，build 为 `hound_ocean`（火犬为 `hound_red_ocean`，冰犬为 `hound_ice_ocean`，变异猎犬为 `hound_mutated`），四向朝向；猎犬和月犬生命 150、伤害 20，火犬和冰犬生命 100、伤害 30，攻击间隔都是 2 秒；变异猎犬生命 100、伤害 25、攻击间隔 2.5 秒。它们按 SGhound 先播 `taunt` 再循环 `idle`。除月犬外都能下水：跑到岸边会跳入水中，换用 bank `hound_water`，游速 3.5，上岸后恢复原速。

- `hound`：20 单位内索敌，追击、撞墙、吃 30 单位内的肉，没有目标时朝玩家游荡；有领队时跟随。死亡掉 1 个 `monstermeat`，12.5% 掉 `houndstooth`。在月岛地形上死亡时有 50% 概率不掉落，而是留下尸体 `houndcorpse`。
- `firehound`：行为与 `hound` 相同，自身不会着火，冰冻抗性 4。死亡时爆炸并抛出 3 个 `houndfire`，掉 1 个 `monstermeat`、1 个 `houndstooth`，20% 掉 `redgem`。
- `houndfire`：落地即燃的大火，可引燃周围物体，6–12 秒后熄灭并移除。
- `icehound`：行为与 `hound` 相同，可以着火，但不能被冰冻。死亡时爆炸，给 4 单位内其他可冰冻的实体加 2 点寒冷（冰冻抗性为 2 的猎犬会立刻冻住），掉 1 个 `monstermeat`、2 个 `houndstooth`，20% 掉 `bluegem`。
- `mutatedhound`：带 `lunar_aligned` 与 `soulless` 标签，使用变异音效（受惊时仍是普通猎犬的叫声）。追击和游荡与 `hound` 相同，但不吃肉、不啃尸体，也不攻击带 `mutantdominant` 标签的实体。作祟只会让它恐慌 3 秒，不会变身。死亡掉 1 个 `monstermeat`、2 个 `houndstooth`，不留尸体。
- 作祟：`hound`、`firehound`、`icehound` 有 50% 概率变成另外两种之一（各 25%），变出的个体恐慌 3 秒；失败时进入冷却。
- `moonhound`：由充能中的 `moonbase` 生成并记住该月台。近期未受攻击时走到月台边，用 `workmoonbase` 每次敲掉 1 点工作量；受攻击后 6 秒内追击攻击者。用 `c_spawn("moonhound")` 单独生成的月犬没有月台，5 秒后按 `LOST_TIME` 死亡。

袭击由 `moonbase` 的 `moonbeastspawner` 驱动：满月时给修好的月台插上唤星者法杖（`yellowstaff`），充能开始后每 3 秒检查一次 30 单位内的猎犬和疯猪，把普通猎犬变成月犬、疯猪变成 `moonpig`，并唤醒／解冻被控制的个体，再在边缘补 1–2 只月犬或 `moonpig`，最多 6 只。充能结束后它们收到 `moonpetrify`，原地变成石像 `gargoyle_*`；下次充能开始时，30 单位内的石像会复活。月台休眠时按概率在后台敲击。

`c_spawn("houndcorpse")` 在鼠标位置生成一具猎犬尸体（`prefabs/corpses.lua` 的 `MakeCreatureCorpse`），不接受额外参数，不支持 `c_give`。它用猎犬死去时的 build，默认 `hound_ocean`。

- 由猎犬留下的尸体 4–5 秒后开始抽动，约 3.5 秒后站起一只 `mutatedhound`，猎犬原本的掉落物落在原地；离开活跃区时直接换成 `mutatedhound`。用 `c_spawn` 单独生成的尸体没有这个计时，会一直留着。
- 没有目标的猎犬和座狼幼崽会啃食它，每口 1 点，共 18 点，啃完后消失。剩余 12 点及以下时掉落物变少、变得不新鲜。
- 可以点燃，15 秒后烧尽消失；着火会取消变异，中途扑灭也会消失。两种情况都会掉出猎犬的掉落物。

`c_save()` 保留尸体的位置、剩余量（`meat`）、掉落物、变异或消失的计时、是否正在变异，以及原来所属的巢穴。默认 `Cluster_1` 的 Master 与 Caves 均为 0。未移植：月亮裂隙的虚影附身变异，以及其他生物的尸体。

`c_save()` 导出后重载可恢复 ID、位置、生命、`eater` 的进食间隔、`ispet` 和 `entitytracker`（`leader`、`moonbase`）。`houndfire` 只保存 ID 和位置，读档后重新燃烧。默认 `Cluster_1` 最新 Master 快照含 4 只 `hound`，`firehound`、`houndfire`、`icehound`、`moonhound`、`mutatedhound` 为 0，Caves 均为 0。未接入：万圣节月亮药水让猎犬变异成 `mutatedhound`。

`c_spawn("houndmound")` 在鼠标位置生成一个猎犬丘（`prefabs/houndmound.lua`），不接受额外参数，不支持 `c_give`。它用 `anim/hound_base.zip` 的 bank `houndbase`、build `hound_base`，单向，生命 300。

- 巢内有 2 或 3 只猎犬。进入活跃区后立刻放出一只，之后约每 30 秒一只；放出后约每 180 秒补一只。冬季有 20% 概率放出 `icehound`，夏季 20% 概率放出 `firehound`。
- 受击时，巢内剩下的猎犬全部出来攻击打它的人；世界超过 15 天后可能是火犬（夏、秋）或冰犬（冬、春），天数越多概率越大。作祟有 50% 概率让它们攻击 25 单位内的目标。
- 摧毁时掉 3 个 `houndstooth`、2 个 `boneshard`，`redgem` 和 `bluegem` 各 1%。打死它的那一击不会再放出猎犬。
- 非白天离开活跃区的猎犬会回巢。从尸体变异来的 `mutatedhound` 也归原来的巢，回巢后仍按变异猎犬保存和放出。

`c_save()` 保留位置、生命、巢内外的猎犬和两个计时器。默认 `Cluster_1` 最新 Master 含 10 个，Caves 为 0。

`c_spawn("warg")` 在鼠标位置生成一只座狼（`prefabs/warg.lua`），不接受额外参数，不支持 `c_give`。它用 `anim/warg_actions.zip` 的 bank `warg`、build `warg_build`，六向，生命 1800、伤害 50、攻击间隔 3 秒、攻击距离 4。

- 它攻击 10 单位内的目标，出生满 5 秒且有目标时嚎叫，召唤猎犬跟随自己；附近玩家越老，召唤越多。已有的猎犬和刚死、还没消失的猎犬都计入数量。
- 受击时附近的猎犬和座狼会来帮忙。没有目标时它会啃食尸体，每口 2 点。
- 死亡掉 4 个 `monstermeat`、1 个 `houndstooth`，另有两次 50% 多掉 `monstermeat`，66% 和 33% 各多掉 1 个 `houndstooth`。
- 收到 `spawnedforhunt` 时按狩猎结果埋伏、入睡或召来猎犬。埋伏时它不在场景中，约每 6 秒找一次 15 单位内的玩家，最多 10 次。

`c_save()` 恢复 ID、位置、生命、带领的猎犬和埋伏状态。默认 `Cluster_1` 的 Master 与 Caves 均为 0。未接入：发出 `spawnedforhunt` 的狩猎（`components/hunter.lua`）、考拉象尸体和埋伏用的假尸体、座狼尸体和月亮裂隙的变异。

`c_spawn("warglet")` 在鼠标位置生成一只座狼幼崽（`prefabs/warglet.lua`），不接受额外参数，不支持 `c_give`。它用 bank `hound`、build `hound_warglet`，体型是猎犬的 1.5 倍，生命 600、伤害 40、攻击间隔 2 秒，跑动与游泳的实际速度和猎犬相同。它出生满 5 秒且有目标时嚎叫，召唤猎犬来跟随自己，之后每 15 秒可再嚎叫一次，一生最多召唤 3 只；猎犬在 30 单位外出现，附近玩家越老，召唤越多，也越可能来火犬（夏、秋）或冰犬（冬、春）。它死亡后猎犬不再跟随。死亡掉 3 个 `monstermeat`、1 个 `houndstooth`，另有 50% 多掉 1 个 `monstermeat`、33% 多掉 1 个 `houndstooth`。

`c_save()` 恢复 ID、位置、生命、`eater` 的进食间隔、跟随的领队和它带领的猎犬。默认 `Cluster_1` 最新 Master 快照含 1 只。`max_hound_spawns` 会写入存档，但原版只在 `reanimated` 时读取，所以读档后又能召唤 3 只。在洞穴里嚎叫召唤的是 `worm`。未接入：座狼尸体和随猎犬袭击出现。
