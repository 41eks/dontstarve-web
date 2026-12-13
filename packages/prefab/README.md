# @dontstarve-web/prefab

DST 场景预制体。该包基于 `@dontstarve-web/animation` 组合具体资源，当前提供：

`skinId` 保存在 `SpriteJson.skinId` 中；`PrefabInstance.skinId` 的 getter / setter 读写同一份声明，修改时发布 sprite signal。prefab 用 `sprite.setSkinSource()` 声明源皮肤 ID 到 archive 的映射、共享资源所有者及符号／附加动画 bank 配置。`PrefabDisplay` 在收到声明后查询共享缓存，缺失的 build／animation 由 display 异步加载；完成后按当前 json 应用，过期请求只留下缓存。直接设置 `instance.skinId` 即可换皮，设为 `undefined` 恢复基础外观，保留实体、sprite 控制器、动画进度及完成回调。休眠不为换皮加载资源，唤醒后应用最新声明。

- `wortox`（`wortox.ts`）：`MakePlayerCharacter('wortox', assets, common_postinit, master_postinit)` 返回的玩家 prefab。`player_common.ts` 的 `MakePlayerCharacter` 对应 `player_common.lua` 的同名函数，负责所有角色共用的 fn；角色专有的 ANIM 资源、标签和 `master_postinit` 状态（wortox 的传送计数 `inst.wortox`）写在角色文件里。幽灵与复活在 `player_common_extensions.ts`
- `pigKingPrefabs`（`pigking`）：猪王的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册
- `nightmareRockPrefabs`（`nightmarerock`）对应 `sanityrock` / `insanityrock` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册：`NightmareRockInstance` 持有状态图、`AddRefreshTask`（文件级 `UPDATE_OFFSET` 错开各实体的刷新）、`updatephysics` 和寻路墙（升起且未隐藏时在周围 3×3 DST 单位登记 `Pathfinder` 墙，移除时撤销），刷新时跳过带 `notarget` 标签的玩家，inspectable 状态为 `ACTIVE` / `INACTIVE`；只保存身份与位置，状态在载入后按附近玩家的理智重新推导；地图图标 `obelisk.png`。
- `Pathfinder`（`pathfinder.ts`）：`TheWorld.Pathfinder` 的 Lua 接口（`SubmitSearch`、`GetSearchStatus`、`GetSearchResult`、`KillSearch`、`IsClear`、`AddWall`、`RemoveWall`、`GetPathTileIndexFromPoint`），位置用世界单位的向量，搜索由 `update()` 分帧推进。只考虑地皮和 `AddWall` 登记的墙；引擎算法不可见，路径可能与原版不同。应用层 `src/building.ts` 持有唯一实例，每帧 `update()`；玩家的 `Locomotor` 和 `componets` 的 `LocoMotor` 共用 `LocoMotorPath` 走 Lua 的 `FindPath` 流程，墙、栅栏和 `atrium_gate` 用 `AddWall` 登记。树、石头等其他障碍交给物理碰撞。
- `rockAvocadoBushPrefabs`（`rock_avocado_bush.ts`）：`rock_avocado_bush.lua` 的石果灌木 `rock_avocado_bush` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `rock_avocado`（`rock_avocado.zip`）、build `rock_avocado_build`（`rock_avocado_build.zip`，加 `snow.zip` 与隐藏的 `snow` 层），`idle1` 播一次（billboard，`instancedAnimations: 'all'`、`staticBillboard`），`MakeSmallObstaclePhysics` 半径 0.1、`SetDeploySmartRadius(1)`，小地图 `rock_avocado.png`，标签 `blocker`、`plant`、`renewable`、`slurtlepickable`、`SnowCovered`、`inspectable`。`RockAvocadoBushInstance` 按 Lua 顺序持有 `burnable`（medium，`on_bush_burnt`／`on_ignite`）、`propagator`（medium）、`lootdropper`、`workable`（DIG，1，`on_dug_up`）、`pickable`（`numtoharvest` 3、`max_cycles` 3，`onpickedfn`／`makeemptyfn`／`makebarrenfn`／`ontransplantfn`／`onregenfn`）、`witherable`、`inspectable`、`growable`（4 阶段循环，`springgrowth`／`magicgrowable`）、`simplemagicgrower`（`lastStage` 3）；bank／build、clip、四阶段再生时长等运行数据从生成的 schema 读取。`c_spawn("rock_avocado_bush")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`burning`（燃烧时）和组件的 `growable`／`pickable`／`witherable`。未移植：`MakeHauntableIgnite`、`MakeWaxablePlant`（`waxable` 与病变 build `rock_avocado_diseased_build.zip`）、月雹积层 `lunarhailbuildup`。
- `rockAvocadoSaplingPrefabs`：石果萌芽的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册。
- `pillarPrefabs`：`pillar.lua` 的遗迹和洞穴石柱（`pillar_ruins`、`pillar_cave`、`pillar_cave_flintless`、`pillar_cave_rock`、`pillar_algae`）的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册。`atriumPillarPrefabs`、`archivePillarPrefabs`、`vaultPillarPrefabs`、`monkeyPillarPrefabs` 同样注册 `pillar_atrium`、`archive_pillar`、`vault_pillar`（含不入档的下半部分子实体）和 `monkeypillar`；`archive_pillar` 的 bank 和 build 由实例在构造和 `choosebroken` 里用 `AnimState.SetBank`／`SetBuild` 声明。这些 ID 都可 `c_spawn`，都没有 `c_give`。
- `tentaclePillarPrefabs`（`tentacle_pillar.ts`）：`tentacle_pillar.lua` 的触手柱 `tentacle_pillar` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `tentaclepillar`、build `tentacle_pillar`（同一个 `tentacle_pillar.zip`），`idle` 循环 billboard（`instancedAnimations: ['idle']`、`staticBillboard`），`MakeObstaclePhysics` 半径 2、高 24，小地图 `tentacle_pillar.png`，标签 `blocker`、`cavedweller`、`tentacle_pillar`、`wet`、`NPCcanaggro`、`inspectable`。`TentaclePillarInstance` 持有 `health`（750，`nofadeout`）、`playerprox`（10／30）、`lootdropper`（共享 `tentacle_pillar` 表：`tentaclespike` 0.5、`turf_marsh` 0.25、`tentaclespots` 0.4、`rocks` 1.0）、`combat`（`onhitfn`）、`inspectable`、`hauntable`。`OnHit` 播 `hit` 后压 `idle`（循环）；`OnEmerge`／`OnEmergeOver` 播 `emerge` 后回 `idle`，期间 `notarget`／无敌；`OnDeath` 播 `retract` 并掉落。`c_spawn("tentacle_pillar")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`health` 和 `overtaken`。未移植：`teleporter` 组件及 `SwapToHole`／`Overtake`／`OnActivateByOvertake`／`DoRetract`／`OnLoadPostPass` 的配对（`tentacle_pillar_hole` 未移植）、`SpawnArms`／`KillArms`／`StartTrackingArm`／`OnFar`（`tentacle_pillar_arm` 未移植）、`OnEntitySleep`／`OnEntityWake` 与声音、`CustomOnHaunt`（缺 `health:Kill`）、`CreateHiddenGlobalIcon`（`globalmapiconseeable`）、`SetAABB`、`SetPlayerAliveMode`、`tentacle_pillar_atrium`。美术由 `import-rocks.py` 镜像并审计 `tentaclepillar` bank 的 `idle`、`hit`、`emerge`、`retract`。
- `catcoondenPrefabs`（`catcoonden.ts`）：`catcoonden.lua` 的猫窝 `catcoonden` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置来自 `generated/catcoonden.schema.ts`。bank／build `catcoon_den`（`catcoon_den.zip`，另声明 `snow.zip` 与隐藏的 `snow` 层），`idle` 播一次，小地图 `catcoonden.png`，标签 `structure`、`beaverchewable`、`catcoonden`、`no_hideandseek`、`blocker`、`SnowCovered`。`CatcoonDenInstance` 持有 `workable`（HAMMER 4，`onhit` 播 `hit`、`onhammered` 释放子代、掉落并移除）、`childspawner`（`catcoon`，再生 120 秒、释放 15 秒、最多 1 只，外部计时器在 `worldsettingstimer` 上，`canspawn` 雨天暂停）、`inventory`（20 格，缓存猫带回家的物品并按最旧槽位淘汰）、`lootdropper`（共享 `catcoonden` 表）、`activatable`（RANSACK）、`burnable`（medium）、`propagator`（small）、`inspectable`（空窝为 `EMPTY`）、`hauntable`。空窝 9 条命耗尽后播循环 `dead`，过修复时间（7200 秒 ± 2400，不在夏季时加随机值）在唤醒时恢复一条命。`c_spawn("catcoonden")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`lives_left` 或 `delay_remaining`、`_inv_age`、`childspawner`、`worldsettingstimer` 和缓存的 `inventory`。未移植：`AddToRegrowthManager`、月雹积层（`SetLunarHailBuildupAmountSmall` 的组件与存档）、`collapse_small` 倒塌特效、`catcoon` 子代本身（未移植，生成名单为空）。
- `trapStarfishPrefabs`（`trap_starfish.ts`）：`trap_starfish.lua` 的海星陷阱 `trap_starfish` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置、clip 表与回调签名来自 `generated/trap_starfish.schema.ts`。bank／build `star_trap`，`idle` 循环并随机起始帧，小地图 `star_trap.png`，标签 `trap`、`trapdamage`、`birdblocker`、`wet`。`TrapStarfishInstance` 持有 `inspectable`（`nameoverride` `TRAP_STARFISH`，咬合后 `CLOSED`）、`lootdropper`、`workable`（DIG，1 次，挖起掉落 `dug_trap_starfish`）、`hauntable`、`mine`（半径 1.4、任何阵营都触发、不可重复使用）。有生物进入半径时播 `trap` 再循环 `trap_idle`，0.27 秒后对半径内可攻击的生物造成 60 点伤害，60±2 秒后复位（`reset` 后循环 `idle`）。`dug_trap_starfish` 是可入栏物品（叠 10、生成即潮湿），`DEPLOY` 以 `DEFAULT` 模式（可通行且间距 2）放下，放下的陷阱处于已咬合状态。`c_spawn("trap_starfish")` 无额外参数，`c_give("trap_starfish")` 被拒绝；`c_give("dug_trap_starfish", n)` 可用。`c_save()` 保存陷阱的 ID、位置、`mine`（`sprung` 或 `inactive`）和 `reset_task_time_remaining`，物品保存叠数与 `inventoryitemmoisture.wet`。
- `boatPrefabs`（`boat.ts`）：`boat.lua` 的木船 `boat`（`wood_fn`）的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置、clip 表与回调签名来自 `generated/boat.schema.ts`。bank `boat_01`、build `boat_test`，平放在海面上（`LAYER_BACKGROUND`），`SGboat` 待机循环 `idle_full`；小地图 `boat.png`；皮肤 `boat_nautical`、`boat_pirate_skin`、`boat_tesla`、`boat_wagstaff`。子实体船沿 `boatlip`（`lip` 循环，海面之下、随海水着色）和木板 `walkingplank`（`SGwalkingplank` 收起状态 `plank_idle`，在船边 3.95 处）。`BoatInstance` 持有 `walkableplatform`、`healthsyncer`、`waterphysics`、`reticule`、`boattrail`、`boatringdata`、`hull`、`boatring`、`hullhealth`、`boatphysics`、`boatdrifter`、`savedrotation`、`health`（200）和 `repairable`（木材）。生命归零时进入 `ready_to_snap`，0.75 秒后播 `crack` 和破裂声，播完掉 3 块 `boards`、播沉没声并移除。船套件 `boat_item`（`configureBoatItemEntity`、`boatItemPrefabs`）不可堆叠，可作燃料（`LARGE_FUEL`）、会燃烧（`MakeLargeBurnable`／`MakeLargePropagator`）；拿在手上时显示平放的船预览，只能放在四周 5.2（DST 单位）内全是海、不与其他船重叠、无障碍物的水面上，放下后生成船并进入 `place`（`place` 动画与放置、水花声，播完回到 `idle`），船沿播 `place_lip` 后循环 `lip`，木板先隐藏、1.25 秒后出现并播 `plank_place`，船下的物品被推到船边、鸟飞走；带皮肤的船套件放出同款皮肤的船，木板也换成对应的 `walkingplank_*` 皮肤，`c_save()` 在 `hull.plank_skinname` 中保存木板皮肤。上船、划船、转向、碰撞、漏水和着火未移植。`c_spawn("boat")` 无额外参数，`c_give("boat")` 被拒绝；`c_spawn("boat_item")`、`c_give("boat_item")` 无额外参数。`c_save()` 保存 ID、位置、`health`、`boatring`、`walkableplatform.uid`、`boatphysics`、`savedrotation` 与皮肤。
- `telebasePrefabs`（`telebase.ts`）：`telebase.lua` 的传送焦点 `telebase` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `staff_purple_base_ground`，3 个源皮肤。只移植显示、标签、组件和存档，回调和宝石底座 `gemsocket` 未移植。`c_spawn("telebase")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、皮肤和 `savedrotation`。
- `wormholePrefabs`（`wormhole.ts`）：`wormhole.lua` 的虫洞 `wormhole` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `teleporter_worm`、build `teleporter_worm_build`，6 个源皮肤，状态图 `SGwormhole`。`WormholeInstance` 持有 `playerprox`（4／5）、`inspectable`（`OPEN`）和 `teleporter`（`componets/src/teleporter.ts`，`offset` 0）；有配对目标时带 `teleporter` 标签、玩家靠近时张开，并提供 `JUMPIN`（“跳入”，幽灵为“闹鬼”）。玩家经 `SGwilson` 的 `jumpin_pre` → `jumpin`（第 15 帧 `starttravelsound`，`jump` 播完时 `Activate`：扣 15 理智、移到配对虫洞、隐藏并黑屏）→ 3 秒后镜头对齐并淡入，4 秒后 `jumpout`；幽灵走 `SGwilsonghost` 的同名状态。`c_spawn("wormhole")` 无额外参数，生成的虫洞没有配对目标，不会张开也不能跳入；配对来自存档（`Cluster_1` 地表的 8 个虫洞由导入器按源 GUID 连接）。`c_save()` 保存 ID、位置、皮肤和 `teleporter.target`（配对虫洞的实体 ID），读档时 `Teleporter:LoadPostPass` 重新连接。未移植：`trader`／`inventory`（投入物品传送）、`roseinspectable`、`globalmapiconseeable`、`disable_sanity_drain`、跟随者一起传送（没有 `leader` 组件）、`JUMPIN_MAP`、负重跳跃和跨世界 `migration_data`。
- 天体祭坛 `moon_altar` 的构造、动画、碰撞、积雪、灯光、科技树、锤击与存档配置来自生成的 `MOON_ALTAR_CONFIG`。`c_spawn("moon_altar")` 无额外参数，创建阶段 1。持 `moon_altar_seed`、`moon_altar_idol` 依序右键装配，阶段 3 提供天体科技 3。锤完将祭坛换回 `moon_fissure` 并按阶段掉落部件。受保护时回补工作量、对未绝缘的工人造成电击，并生成随祭坛活动状态变化的八向子 FX。`c_save()` 保留 ID、位置、阶段、强制激活标记、工作量和月雹积层。只有世界形态，`c_give("moon_altar")` 会拒绝。`moon_altar_glass`、`moon_altar_seed`、`moon_altar_idol` 可单独 `c_spawn` 和 `c_give`，每件一组，放入身体装备槽操作。`moon_altar_link_fx_spawner`／`moon_altar_link_fx` 可 `c_spawn`，均不入档。完整三祭坛连线需要 cosmic 与 astral 祭坛、`moon_altar_link` 和月亮风暴管理器，陨石概率需要 `worldmeteorshower`。这些世界依赖尚未接入。
- `moonFissurePrefabs`（`moon_fissure.ts`）：月亮裂隙 `moon_fissure` 及发光子实体 `moon_fissure_fx` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`MoonFissureInstance` 持有 `inspectable`、`workable`（0／1）、`sanityaura`、`repairable`（`moon_altar`）、`_level` 和 `fx`。监听月相（`WorldContentKey.Moon` 上的 `createEffect`）：月相变化时延迟 `math.random()` 秒播 `transition` 再压回 `crack_idle`，5 帧后 `UpdateState` 按新月相切换图层与 `max_distsq`；`inst.Light` 由 `OnUpdateLight`（`DoPeriodicTask(FRAMES)`）逐帧读 `inst.light` 插值半径／强度／衰减并按昼夜亮度染色，新月置空，休眠取消、唤醒恢复（`watchSignal(inst.status)` + `createEffect`）。`inspectable.getstatus` 在新月返回 `NOLIGHT`；`sanityaura` 的 `aurafn`／`fallofffn` 按 `_level` 取 `lightstate_data` 的 sanityaura 值。`moon_fissure_fx`（`fx_fn`）是 `persists = false`、标签 `DECOR`／`NOCLICK`、bank／build `moon_fissure_fx` 的子实体：`fn` 里 `SpawnPrefab("moon_fissure_fx")` 并 `entityParent` 挂到裂隙上，`UpdateState` 按月亮盈亏在 `fx` 上显示／隐藏 `low`／`med`／`high`／`full` 发光图层，发光月相把 `backing` 移到 `fx`、新月放回自身。`c_spawn("moon_fissure")`／`c_spawn("moon_fissure_fx")` 无额外参数，没有 `c_give`；`c_save()` 保存 `moon_fissure` 的 ID 和位置（`moon_fissure_fx` 不入档）。携带 `moon_altar_glass` 时可右键嵌入，移除裂隙并生成阶段 1 祭坛，随后推送 `on_fissure_socket`。美术由 `import-rocks.py` 镜像并审计两个 bank 的 `crack_idle`、`transition`；`delayed_transition` 的 `crack_open` 声音映射在 `sound.ts`（`turnoftides/common/together/moon_fissure/crack_open`）。
- `oceanVineDecoPrefabs`（`oceanvine_deco.ts`）：装饰藤蔓 `oceanvine_deco` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `vine_rainforest_border`、build `waterforest_vines`，构造时随机 `animnum`（1～6）并循环 `idle_<animnum>`（普通 sprite 绘制，不进实例批次：6 个 72 帧的大幅循环预合成后约 5.7 GB），标签 `NOBLOCK`、`NOCLICK`、`flying`，`distancefade` 按 `Setup(15, 25)` 随相机深度淡出。`c_spawn("oceanvine_deco")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `animnum`。美术由 `import-rocks.py` 镜像并审计 `idle_1`～`idle_6`。
- `bullkelpPlantPrefabs`（`bullkelp_plant.ts`）：`c_spawn("bullkelp_plant")` 在玩家脚点生成海带，无额外参数，`c_give("bullkelp_plant")` 会被拒绝。父株用 `bullkelp` bank／build 和 `swimming_ripple` 水波纹符号，小地图 `bullkelp_plant.png`。水下叶片 `bullkelp_plant_leaves` 用 `bullkelp_underwater` bank／build，随父株活动。两者同步循环 `idle`，采摘出 `kelp` 并播 `picking` → `picked`，基础再生时间 1440 秒，到期播 `grow` → `idle`。`c_save()` 保留父株 ID、位置与 `pickable` 的可交互标志、采摘标志及剩余再生秒数。陆地上生成的父株会在 1～2 秒后的检查中掉下可采的 `kelp` 并移除。船上搁浅检测和搁浅时的 `bullkelp_root` 掉落尚未接入。
- `oceanVinePrefabs`（`oceanvine.ts`）：悬垂藤蔓 `oceanvine` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `oceanvine`，`idle_fruit` 循环（实例化，读档后随机帧），小地图 `oceanvine.png`，标签 `hangingvine`、`flying`、`NOBLOCK`、`oceanvine`、`high_dolongaction`、`inspectable`、`pickable`、`canlight`。`OceanVineInstance` 持有 `inspectable`、`pickable`（`fig`，再生 1200 秒，`cycles_left` 1）、`burnable`（燃烧 7 秒）、`propagator`（small）、`hauntable`（冷却 5 秒）；`makeemptyfn`／`makefullfn` 按源切换 `fig` 图层、`idle_nofruit`／`idle_fruit`（读档时不播 `fruit_grow`）和 `inspectable`。`c_spawn("oceanvine")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `pickable`。未移植：采摘回调（惊动附近藤茧、`harvest` 动画）、燃烧回调与火焰 fx、作祟点燃、`fall`／`fall_down_fn`／`placegoffgrids`、动态阴影、声音、`oceanvine_patch`。美术由 `import-rocks.py` 镜像并审计全部 8 个源码动画。
- `reedsPrefabs`（`reeds.ts`）：芦苇 `reeds` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `grass`（`grass.zip`）、build `reeds.zip`，`idle` 循环（`instancedAnimations: 'all'`、`staticBillboard`，随机起始帧，`colour` 实例属性承载随机 `SetMultColour`），小地图 `reeds.png`，标签 `plant`、`silviculture`、`pickable`、`inspectable`、`BURNABLE_fuel`、`canlight`。`ReedsInstance` 持有 `pickable`（`cutreeds`，再生 1440 秒；`onpickedfn` 播采摘音与 `picking` → `picked`、`onregenfn` 播 `grow` → 循环 `idle`、`makeemptyfn` 播 `picked`）、`inspectable`、`fuel`（15）、`burnable`（fx 2 级、燃烧 15 秒、`fire` fx 与默认燃烧／熄灭／烧毁回调）、`propagator`（small）、`hauntable`（冷却 5 秒）、`SoundEmitter`；`MakeNoGrowInWinter` 冬季暂停再生。`c_spawn("reeds")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `pickable`。运行数据取自生成的 `REEDS_CONFIG`。未移植：`AddToRegrowthManager`、`SetOnHauntFn`（发布版恒返回 false）。美术由 `import-rocks.py` 镜像并审计 `grass` bank 的 `idle`、`picking`、`picked`、`grow`。
- `wormlightPlantPrefabs`（`wormlight_plant.ts`）：发光蠕虫植物 `wormlight_plant` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置与 clip 表来自 `generated/wormlight_plant.schema.ts`（`pnpm extract:lua --prefab wormlight_plant`）。bank／build `worm`（同一个 `worm.zip`），两向朝向（`Transform:SetTwoFaced`，按旋转与镜头朝向选左右，只在实体醒着时跟随），循环 `berry_idle`。`WormlightPlantInstance` 持有 `pickable`（`wormlight_lesser`，再生 1920 秒；`onpickedfn`／`makeemptyfn` 播 `picking` → `picked` 并关灯，`onregenfn` 播 `grow` → 循环 `berry_idle`，8 帧后重新开灯）、`lootdropper`、`inspectable`、`burnable`（medium：fx 3 级、燃烧 20 秒、默认回调）、`propagator`（small）、`hauntable`（冷却 5 秒）；灯光半径 1.5 DST 单位（换算为场景单位）、强度 0.8、衰减 0.5、白色。构造时按 `math.random()*360` 旋转。`c_spawn("wormlight_plant")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `pickable`。未移植：`wormlight_lesser` 物品本身、`SetOnHauntFn`（发布版恒返回 false）、小地图图标（源中未设置）。
- `caveBananaTreePrefabs`（`cave_banana_tree.ts`）：`cave_banana_tree.lua` 的洞穴香蕉树 `cave_banana_tree`、树桩 `cave_banana_stump` 和烧焦的树 `cave_banana_burnt`，从 `pnpm extract:lua --scaffold prefabs/cave_banana_tree.lua` 的 scaffold 移植。三者都是没有 inventoryitem 的世界实体：`c_spawn("cave_banana_tree")`、`c_spawn("cave_banana_stump")`、`c_spawn("cave_banana_burnt")` 在玩家脚点生成，无额外参数，`c_give` 会被拒绝。bank／build 都是 `cave_banana_tree`（`anim/cave_banana_tree.zip`），树和烧焦的树有半径 0.25 的障碍物碰撞。树 `PICK` 采 `cave_banana`，4 游戏日再生，冬季暂停，采后隐藏 `BANANA` 层；`CHOP` 3 次倒下，掉落木头、两根树枝和成熟的香蕉，`fall` 播完后换成树桩。树桩 `DIG` 1 次得到木头。树烧完换成烧焦的树，记住烧时是否没有香蕉（`no_banana`）；烧焦的树 `CHOP` 1 次得到木炭，50 帧后移除。`c_save()` 保存树的采摘与再生状态、燃烧中的 `burnt`／`no_banana`，以及烧焦树的 `no_banana`；燃烧中保存的树读档后直接变成烧焦的树。未移植：`AddToRegrowthManager`（regrowthmanager 未移植）和树桩读档时的 `RemoveLunarHailBuildup`。
- `farmPlotPrefabs`（`farmplot.ts`）：`farmplot.lua` 的农田 `slow_farmplot`（`plot(2)`）和 `fast_farmplot`（`plot(3)`）的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置、clip 表与回调签名来自 `generated/slow_farmplot.schema.ts`。bank／build `farmplot`（`farmplot.zip`），平铺在地面（`OnGround`、`LAYER_BACKGROUND`、排序 3），`setfertilityfn` 按肥力在 `full`／`med1`／`med2`／`empty` 间切换，烧毁后为 `burnt`；小地图 `farm2.png`／`farm3.png`，标签 `structure`。`RefreshDecor` 把 `farm_decor.lua` 的装饰（`farm_decor.zip`，不入档）作为子实体挂在农田上，烧毁后换成烧焦的那组。`FarmPlotInstance` 持有 `inspectable`（`nameoverride` `FARMPLOT`，状态 `BURNT`／`NEEDSFERTILIZER`／`GROWING`）、`burnable`（large，燃烧 30 秒、fx 4 级，`DefaultBurntStructureFn` 会 `grower:Reset("fire")` 并移除 `grower`）、`propagator`（medium）、`grower`（慢速 `growrate` 0.6667、肥力 20 次；快速 0.333、30 次；一个作物点）、`lootdropper`、`workable`（HAMMER，4）、`savedrotation`、`hauntable`（冷却 3 秒，作祟减一次肥力）。种子（`seeds` 与各蔬菜种子）带 `plantable`（生长 1800 秒，`seeds` 按 `pickproduct` 的种子权重随机产物），在可耕的农田上触发 `PLANT`；成长中的作物可 `FERTILIZE`，空农田施肥补肥力次数。`c_spawn("slow_farmplot")`／`c_spawn("fast_farmplot")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`burnt`、`savedrotation` 和 `grower`（作物的存档记录与 `cycles_left`）。未移植：`*_farmplot_placer`（农田没有配方）。
- `plantNormalPrefabs`（`plant_normal.ts`）：`plant_normal.lua` 的农作物 `plant_normal` 与挖起特效 `plant_dug_small_fx`／`plant_dug_medium_fx`／`plant_dug_large_fx`；配置来自 `generated/plant_normal.schema.ts`。bank／build `plant_normal`，`crop` 用 `SetPercent("grow")` 显示进度，成熟后把产物 build 的 `<产物>01` 换进 `swap_grown`；标签 `NPC_workable`、`witherable`。`PlantNormalInstance` 持有 `crop`（白天、光源旁生长，雨季加速，低于 5 度停长，黑暗 720 秒后枯萎）、`witherable`、`inspectable`、`workable`（DIG，1）、`hauntable`、`burnable`（small，烧掉后按成熟度留下产物熟食、`seeds_cooked` 或 `ash`）、`propagator`（small）。成熟或枯萎时 `HARVEST` 把产物给收获者。挖起特效（`plant_normal_ground.zip`）播一次后侵蚀消失，不入档。`c_spawn("plant_normal")` 生成单独的作物（会入档，没有产物），`c_spawn("plant_dug_small_fx")` 等生成特效；都没有 `c_give`。农田里的作物 `persists = false`，存在农田的 `grower` 记录里；单独的作物 `c_save()` 保存 `crop`（`prefab`、`percent`、`rate`、`matured`）与 `witherable`。未移植：`plant_normal_ground`（种植入口在 `veggies.lua` 中被注释）、`halloweenmoonmutable`。
- `tentaclePrefabs`（`tentacle.ts`）：沼泽触手 `tentacle` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置与 clip 表来自 `generated/tentacle.schema.ts`（`pnpm extract:lua --prefab tentacle`）。bank／build `tentacle`（同一个 `tentacle.zip`），单朝向 billboard，`idle` 播一次（1 帧）。`TentacleInstance` 按 Lua 顺序持有 `health`（500）、`combat`（射程 4、伤害 34、攻击间隔 2、retarget 周期 2±0.5）、`freezable`（大号角色预设：shatter FX 4 级、抗性 3）、`sanityaura`（`-SANITYAURA_MED`）、`inspectable`、`lootdropper`（`tentacle` 共享掉落表）、`acidinfusible`（1 级、`ACID_INFUSION_MULT.BERSERKER` 倍率），标签 `monster`、`hostile`、`wet`、`WORM_DANGER`、`tentacle`、`NPCcanaggro` 及组件标签，物理为 `Physics:SetCylinder(0.25, 2)`。`SGtentacle`（`packages/stategraphs/src/SGtentacle.ts`）驱动 `idle`↔`rumble` 超时、`taunt`、`attack_pre`、`attack`、`attack_post`、`hit`、`death` 和冰冻／解冻；`retargetfn` 选最近的可见存活敌对目标，`shouldKeepTarget` 保持射程内的目标，`OnAttacked` 只在已有目标时切换并保留近期攻击者的仇恨。`c_spawn("tentacle")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `health`。未移植：corpse 状态（`tentaclecorpse`）、electrocute 状态、`DynamicShadow`、酸雨烟雾与 `AddRegrowthManager`。
- `ropeBridgePrefabs`（`rope_bridge.ts`）：`rope_bridge.lua` 的 `rope_bridge_fx` 及其绳子（`rope_bridge_fx_rope`）和小地图图标（`rope_bridge_fx_icon`）实体，均 `persists = false`，只由洞穴的 `RopeBridgeManager` 在读档时生成，不提供 `c_spawn`。桥面 OnGround、`LAYER_BACKGROUND`、`SortOrder 1`，八向朝向随 `SetRotation`（`SetEightFaced` 的 `rotation` 参数）；两根绳子按 `ROPE1/ROPE2_OFFSET` 随朝向放在桥两侧，变体随机且互不相同。未移植：声音、`OnAnimOver`（`bridge_place` → `bridge_idle`）、`ShakeIt`、`KillFX`、绳桥套装和放置器。
- `mastMalbatrossPrefabs`（`mast_malbatross.ts`）：`mast.lua` 的 `mast_malbatross` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `mast_malbatross` 的 clip 分在三个动画包（`assets.extraAnimationArchives`），build `boat_mast_malbatross_build.zip`，`Transform:SetEightFaced` 与 `SetRotation` 记在 sprite 的 `facingRotation` 上（同 fence），`closed` 不循环；`skins` 为 `dynamic/mast_malbatross_tesla.zip`、`dynamic/mast_malbatross_wagstaff.zip`。`MastMalbatrossInstance` 持有 `burnable`（fx 4 级、30 秒、`ignorefuel`）、`propagator`（large）、`hauntable`（`HAUNT_TINY`）、`inspectable`、`mast`、`lootdropper`、`workable`（HAMMER，3）、`upgradeable`（`mast`）。`componets` 的 `Mast` 与 `Upgradeable` 只实现帆状态／阶段、它们的标签、`SailFurled`／`SailUnfurled` 的动画和存档。`c_spawn("mast_malbatross")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`mastMalbatross`（`rotation`、`is_sail_raised`、`skinId`）和 `upgradeable`。未移植：`on_hammered`、`on_hit`、`onbuilt`、`onburnt`、`ondeconstructstructure`、`OnUpgrade`（灯、避雷针）、`SetLootSetupFn`、燃烧 fx 与回调、`SetOnFlashPoint`、舵、船、拉帆、声音与灯光。美术由 `import-rocks.py` 镜像（含两款皮肤的 `.zip`／`.dyn`）并审计该 bank 的全部 11 个 clip。
- `beefaloPrefabs`（`beefalo.ts`）：野生成年牦牛 `beefalo`，配置、声音和 clip 表来自 `generated/beefalo.schema.ts`，状态图的 clip 名由该表检查。六个朝向，有毛和剃毛两个 build。查看时死亡返回 `DEAD`，剃光返回 `NAKED`。`c_spawn("beefalo")` 无额外参数，没有 `c_give`；`c_save()` 保存朝向、毛、生命、记忆位置和排便计时。`herdmember` 让它在 8.1 秒后生成 `beefaloherd`（见下条）。未移植：驯养（PUDGY 牦牛的 `sanityaura` 依赖它）、骑乘、喂食、战斗与死亡、发情、铃铛、换装、系绳和闹鬼。
- `herdPrefabs`（`herds.ts`）：不可见的牧群实体 `beefaloherd`、`lightninggoatherd`、`grassgekkoherd`，只有位置和 `herd` 组件（`packages/componets/src/herd.ts`）。`herdmember` 组件在成员生成 8.1 秒后（离群或重新启用后 5 秒）用 SpawnPrefab 生成自己的牧群；牧群每 6～8 秒收拢 40 码内带对应标签、还没记住 `herd` 位置的成员（`beefaloherd`、`grassgekkoherd` 最多 12 只，`lightninggoatherd` 最多 6 只），合并附近不足 4 只的同类牧群（羊群不合并），移到 20 码内非战斗成员的平均位置，并把位置写进每个成员的 `knownlocations.herd`。成员死亡或移除时离群，最后一只离开时牧群移除。`c_spawn("beefaloherd")` 等三个 ID 在玩家脚点生成空牧群，无额外参数，没有 `c_give`；`c_save()` 保存位置和成员 ID（`herd.members`），读档后由 LoadPostPass 重新加入成员。默认 `Cluster_1` 地表有 7 个牦牛群、2 个羊群和 17 个草壁虎群，洞穴有 4 个空牦牛群（源存档如此）。未移植：牦牛群的发情期（`mood`）和小牦牛生成、羊群的 `periodicspawner`、YOTC 胡萝卜鼠。
- `birdcagePrefabs`（`birdcage.ts`）：鸟笼 `birdcage`，配置、clip 表和皮肤来自 `generated/birdcage.schema.ts`。`sanityaura.aurafn` 返回笼中鸟自己的 `GetBaseAura`，没有鸟或鸟没有光环时为 0。积雪层和月雹堆积（总工作量 4、月亮碎片 3）随组件存档。`_sick` 存档读入后循环咳嗽。`c_spawn("birdcage")` 无额外参数，没有 `c_give`；`c_save()` 保存 `CAGE_STATE`、`bird_type`、笼中鸟、架上物品和 `lunarhailbuildup`。未移植：`OnBirdPoisoned`（没有 `toadstoolspawner`）、变异鸟与裂隙鸟的喂食和发光、鸟粪缩放。
- `supportPillarPrefabs`（`support_pillar.ts`）：支撑柱 `support_pillar` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `support_pillar`，`Transform:SetEightFaced` 记为 sprite 的朝向旋转 0，构造时 `idle_4` 播一次，`OnLoad` 的 `UpdateLevel` 按 `constructionsite` 的石料数算 `_level`／`suffix` 并播 `idle<suffix>`（不循环）；`MakeObstaclePhysics` 半径 1.45、高 6，小地图 `support_pillar.png`，标签 `blocker`、`structure`、`antlion_sinkhole_blocker`、`constructionsite`、`repairconstructionsite`、`inspectable`，有石料时加 `quake_blocker`。`SupportPillarInstance` 持有 `constructionsite`（`componets/src/constructionsite.ts`：材料、启用状态与存档；满 40 块时 `Disable`）、`inspectable`、`lootdropper`（`y_speed` 4）、`workable`（HAMMER，5，`SetRequiresToughWork(false)`），以及只有构造签名的 `deployhelper`。`c_spawn("support_pillar")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`supportPillar`（`reinforced`）和 `constructionsite`（`materials.rocks`）。配置和 clip 表来自 `generated/support_pillar.schema.ts`。敲打先减加固层，再减石料；石料减到 0 时播 `idle_hit_3`，动画结束后垮塌（`collapse`）并留下会渐隐的 `collapse_top` 碎屑。锤毁时掉脚手架的石砖和剩余石料。生成后下一帧登记 4×4 寻路墙，移除时撤掉。未移植：地震（没有 `startquake` 来源）、施工完成 `OnConstructed`（没有 CONSTRUCT 动作）、`MakeReinforced`（由未移植的脚手架调用）、放置时的范围圈、`onsink`，以及掉落物的抛出方向和起始高度。
- `shadowForgePrefabs`（`shadow_forge.ts`）：暗影术基座 `shadow_forge` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `shadow_forge`（`shadow_forge.zip`，另声明 `snow.zip` 与隐藏的 `snow` 层），`idle` 播一次（不循环），`MakeObstaclePhysics` 半径 0.4，`SetDeploySmartRadius(1)`，小地图 `shadow_forge.png`（优先级 5），标签 `blocker`、`structure`、`shadow_forge`、`prototyper`、`SnowCovered`、`inspectable`、`HAMMER_workable`。`ShadowForgeInstance` 持有 `inspectable`、`prototyper`（`PROTOTYPER_TREES.SHADOW_FORGE`：`SHADOWFORGING` 2）、`lootdropper`、`workable`（HAMMER，4）、`hauntable`（`HAUNT_TINY`）和只有构造签名的 `lunarhailbuildup`。`c_spawn("shadow_forge")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID 和位置，无组件字段。未移植：`onturnon`／`onturnoff`／`onactivate`、`onhit`、`on_finished_hammering`、`onbuilt`、声音、图鉴数据、`shadow_forge_kit` 与放置器。美术由 `import-rocks.py` 镜像并审计 bank 的全部 9 个 clip。
- `oasislakePrefabs`（`oasislake.ts`）：绿洲湖 `oasislake` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `oasis_tile`，`idle` 循环，`SetOrientation(OnGround)` + `LAYER_BACKGROUND` + `SetSortOrder(-3)` 对应 `setGround(0)` + `setMeshOrder(-.56)`，`Transform:SetRotation(45)` 转动平放的贴图；`MakeObstaclePhysics` 半径 6，`SetDeploySmartRadius(3.8)`，小地图 `oasis.png`，标签 `blocker`、`watersource`、`birdblocker`、`antlion_sinkhole_blocker`、`allow_casting`、`inspectable`、`fishable`。`OasislakeInstance` 持有 `inspectable`、`fishable`（`maxfish` 15、再生 90 秒）、`hauntable`（`HAUNT_TINY`），`oasis`（半径 1，提供内外判断与边缘衰减）、`watersource`，以及占位的 `pointofinterest`。`c_spawn("oasislake")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`oasislake`（`regrowth`）和 `fishable`。未移植：`OnInit` 及其 `ms_stormchanged` 监听、`OnSandstormChanged`、`TryFillLake`、`OnIsWet`／`OnIsWetChanged`（干涸、`wet`／`dry_*` 动画、碰撞掩码与 `NOCLICK` 切换）、`SpawnOasisBugs`、`SpawnSucculents`、`SetGetFishFn(GetFish)`、`ms_registeroasis`、`pointofinterest:SetHeight`、声音。美术由 `import-rocks.py` 镜像 `oasis_tile.zip` 与 `splash.zip`，并审计 `oasis_tile` 的 `idle`、`wet`、`dry_pre`、`dry_idle`、`dry_pst` 和 `splash/splash`。
- `c_spawn("beehive")`、`c_spawn("wasphive")` 在玩家位置创建世界实体。两种蜂巢都不能 `c_give`。构造从各自的 Lua schema 读 bank、clip、血量、出蜂与再生周期和掉落。命中播放 `cocoon_small_hit`，结束后续播循环 `cocoon_small`。死亡播放 `cocoon_dead`、移除碰撞、掉落 3 份蜂蜜和 1 个蜂巢，随后随游戏时间消退。普通蜂巢跟随昼夜与季节，结冰暂停出蜂。杀人蜂巢检测存活玩家，保留 `wormwood_bugs` 豁免。两个蜂巢共用的刷出接口在场景内等待独立的 `bee`／`killerbee` prefab 接入。 `c_save()` 保留 ID、位置、血量、巢内数量、计时器与已存在的外观存档字段。
- `spiderdenPrefabs`（`spiderden.ts`）：蛛巢 `spiderden` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `spider_cocoon`，按 `growable` 阶段 1～3 循环 `cocoon_small`／`cocoon_medium`／`cocoon_large`，`SetStage` 在构造和 `OnLoad` 时先播一次 `grow_sac_to_small`／`grow_small_to_medium`／`grow_medium_to_large` 再压入对应 idle 循环，并隐藏 `bedazzled_flare`；`MakeObstaclePhysics` 半径 0.5，小地图 `spiderden_<stage>.png`；标签 `blocker`、`cavedweller`、`structure`、`lifedrainable`、`beaverchewable`、`hostile`、`spiderden`、`bedazzleable`、`hive`、`NPC_workable`，阶段 3 的 `AddSleepingBag` 另加 `tent`，未满阶段由 `upgradeable` 加 `spider_upgradeable`。`SpiderdenInstance` 持有 `health`（250／500／1000）、`childspawner`（`spider`，再生 90 秒、释放 5 秒，阶段 3／6／9 只、应急 0／4／8 只、半径 10／15／20）、`worldsettingstimer`（签名）、`lootdropper`、`burnable`（fx 3／3／4 级、20／20／30 秒）、`freezable`（碎冰 3／4／5 级、抗性 2／3／4）、`combat`、`upgradeable`（`SPIDER`）、`propagator`（medium）、`growable`（3 阶段，源第 4 阶段的 `AttemptMakeQueen` 未声明，`springgrowth`，春季战斗按生成时季节）、`inspectable`、`workable`（无动作）、`hauntable`（冷却 5 秒）、`shaveable`（一份丝绸，蛛网人可剃未燃烧、未冰冻的活巢）、`bedazzlement`（只有构造签名）和阶段 3 的 `sleepingbag`。`c_spawn("spiderden")` 生成阶段 1，没有 `c_give`；`c_save()` 保存 ID、位置、`health`（`current`／`maximum`）、`growable`、`childspawner`、`upgradeable` 和 `shaveable.prize_count`。剃毛让阶段 2／3 的巢降一级，阶段 1 的巢死亡。`upgradeable` 已接 `OnUpgrade`（`hit` 后回到循环 `idle`，播放 `webber2/common/spiderden_upgrade`）、`OnStageAdvance`（`growable:DoGrowth()`）和 `CanUpgrade`（被安抚且不在剃毛中时拒绝，理由 `BEDAZZLED`；在平台上时拒绝）；每 5 次升级长一个阶段。能升级蛛巢的蛛丝 `upgrader` 和韦伯（`spider_upgradeuser`）尚未移植，游戏内还没有 `UPGRADE` 动作。未移植：`OnInit` 的洞穴白天监听、`OnPreLoad`、`OnLoadPostPass`、`OnWork`／`OnHit`／受击防守、`OnFreeze`／`OnThaw`／`OnUnFreeze`、`OnIgnite`／`OnExtinguish`、`OnHaunt`、`OnGoHome`／`onspawnspider`、`OnEntitySleep`／`OnEntityWake`、声音、`spiderden_bedazzled`，以及被安抚时的蛛网半径 4（`bedazzlement` 只有构造签名）。地面蛛网：世界有 `GroundCreep` 时挂 `GroundCreepEntity`，`SetStage` 按 `SPIDERDEN_CREEP_RADIUS`（5／9／9，第 4 阶段沿用 9）设半径，读档期间（`POPULATING`）经 `loadtask` 推迟一帧；巢移除时撤下蛛网源，网随后退去；船未移植，故不处理 `GetCurrentPlatform`。美术由 `import-rocks.py` 镜像 `spider_cocoon.zip` 并审计该 bank 的全部 28 个 clip。
- `dropperwebPrefabs`（`dropperweb.ts`）：遗迹迷宫的落网 `dropperweb` 的 `PrefabEntityDefinition`。源 prefab 没有 AnimState，因此不声明美术，只有小地图 `whitespider_den.png`、标签 `cavedweller`、`spiderden`，以及世界有 `GroundCreep` 时挂上的 `GroundCreepEntity`（半径 5）。组件：`health`（默认上限 100，`nofadeout`）、`childspawner`（再生 120 秒、释放 240 秒、`math.random(2, 3)` 只、`spider_dropper`）和 `worldsettingstimer`（签名）。存档同蜂巢：`health: { current, maximum }` 与 `childspawner` 的计数。未移植：`spider_dropper`，因此 `SpawnInvestigators`（`creepactivate`）、`SummonChildren`、`OnGoHome` 无蜘蛛可放；`OnEntityWake` 把附近蘑菇树结网成 `mushtree_tall_webbed`；`OnPreLoad` 的 `WorldSettings_ChildSpawner_PreLoad`。
- `seastackPrefabs`（`seastack.ts`）：海蚀柱 `seastack` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `water_rock01`、build `water_rock_01`（`water_rock_01.zip`），`UpdateArt` 按 `stackid` 1～5 与剩余工作量循环声明 `<stackid>_full`（>6）或 `<stackid>_low`，均不循环，`<stackid>_med` 分支因源中未设置 `has_medium_state` 不会被选中；构造隐藏 `paint_A`／`paint_B`，`OnLoad` 的 `tinted` 为真时随机显示一层并切换到小地图 `seastack_painted.png`；`MakeWaterObstaclePhysics` 半径 0.8、高 2，物理半径覆盖 2.35，标签 `blocker`、`ignorewalkableplatforms`、`seastack`、`inspectable`、`waterplant_upgradeable`、`MINE_workable`。`SeastackInstance` 持有 `waterphysics`（反弹系数 0.75）、`floater`（签名）、`inspectable`、`lootdropper`（共享 `seastack` 表：4 个 `rocks`，`y_speed` 14）、`workable`（MINE、9、`savestate`）、`upgradeable`（`WATERPLANT`）和 `hauntable`（小冷却）；`OnSave`／`OnLoad` 写在模块顶层的 `saveSeastack`／`loadSeastack`。`c_spawn("seastack")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置、`stackid`、`tinted`、`workable.workleft` 和 `upgradeable`。未移植：撞船 `on_collide`、`OnWork` 的采完掉落与 `rock_break_fx`、`OnUpgraded` 的水草替换、`TestForPowderMonkeyTint`、`floater` 的尺寸／偏移／缩放／`SetIsObstacle`／`bob_percent`／`OnLandedServer`、投掷速度字段、`MakeHauntableWork` 的回调、声音，以及同文件的 `seastack_spawner_swell`／`seastack_spawner_rough`。美术由 `import-rocks.py` 镜像 `water_rock_01.zip` 并审计该 bank 的全部 19 个 clip。
- 龙鳞火炉 `dragonflyfurnace`（`dragonfly_furnace.ts`，`dragonfurnace.lua` 的 `fn`）：可建造、`c_spawn("dragonflyfurnace")`，`c_save()` 保存位置、皮肤（`dragonflyfurnace_adventure`／`_antique`／`_crystal`）与容器内容；无 `c_give`。bank／build `dragonfly_furnace`，`hi` 循环，placer `idle`，小地图 `dragonfly_furnace.png`，`SetLightOverride(.4)`，自带光源（半径 1、衰减 .9、强度 .5，橙色）与 `heater`（热量 115，标签 `HASHEATER`），标签 `structure`、`wildfireprotected`、`cooker`。醒着时循环 `fire_LP`（三层）；`onbuilt` 播 `place` → `hi_pre` → `hi` 与放置声，第 30 帧 `fireAddFuel`，第 40 帧 `light` 并开始 `fire_LP`。锤 6 次，每次播 `hi_hit` 并掉出、关闭容器，最后按配方掉落并播放 `collapse_big`（金属）。容器为 `containers.lua` 的 2×2 `dragonflyfurnace`（类型 `cooker`，拒收 `irreplaceable`），面板与烹饪锅共用 `DstCookPotPanelElement`，按钮按 `buttoninfo`（文字、`validfn`、位置）显示“摧毁”；打开时右键也提供 `INCINERATE`。`incinerator`（`componets/src/incinerator.ts`）销毁除 `winter_food4`、`irreplaceable` 与非空容器以外的内容并推送 `onincinerated`，随后播 `incinerate` 与 `qol1/dragonfly_furnace/incinerate`，关闭容器并禁止打开到该段动画结束后一帧。挂有 `cooker` 组件。未移植：`SetBloomEffectHandle`、`saladfurnace`。
- `c_spawn("gunpowder")` 与 `c_give("gunpowder", count)`。引燃后按堆叠数量结算爆炸伤害；龙蝇的抗性随受伤累积，延迟衰减，并随 `c_save()` 保存当前百分比。
- 冰魔杖 `icestaff`（`staff.ts`，`staff.lua` 的 `blue_common("blue", 1)`）：手持武器，伤害 0、攻击距离 8／10（DST 单位）、20 次耐久，标签 `icestaff`、`weapon`、`rangedweapon`、`extinguisher`、`shadowlevel`；`c_give("icestaff")`、`c_spawn("icestaff")`，`c_save()` 保存剩余次数与皮肤（8 款）。装备后左键点战斗目标（`combat` + `health`，非墙、非其他玩家）发射 `ice_projectile`（`staff_projectile.ts`，`ice_spin_loop`）；命中时 `onattack_blue` 扣 1 理智、叫醒睡眠目标、扑灭燃烧或冒烟的目标、`SuggestTarget`、推送 `attacked`，并给 `freezable` 加 1 点寒冷值与碎冰特效；不能冰冻的目标原地播 2 级 `shatter`。燃烧或冒烟的目标左右键都是“扑灭”。冰冻由 `componets/src/freezable.ts`（`components/freezable.lua`）负责：寒冷值每 10 秒衰减 1 点，未冻结时按比例加 `FREEZE_COLOUR`，达到抗性冻结 10 秒，再解冻 10 秒，任何 `attacked` 累计伤害达到 `damagetobreak`（默认 0）即碎冰；`standardcomponents.ts` 的 `Make{Tiny,Small,Medium,Large,Huge}FreezableCharacter` 设碎冰等级与抗性。碎冰特效 `shatter`（`world_fx.ts`，`frozen_shatter.zip`，`WorldFx.shatter(position, level)`）放在实体位置，未跟随符号。冰冻外观：蜂巢 `beehive` 与光虫 `lightflier` 播 `frozen` / `frozen_loop_pst` 并叠加 `frozen.zip` 的 `swap_frozen`，声音 `freezecreature`、`freezethaw`（循环）。未移植：作祟反应、皮肤音效、`colouradder`、`BlankOutAttacks`、`icestaff2`／`icestaff3`、玩家自身被冰冻、`dragonfly` 的冰冻显示。
- `oceanTreePrefabs`（`oceantree.ts`）：水中树 `oceantree` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；走共享 archive 路径：`SetShort`／`SetNormal`／`SetTall` 用 `AnimState.SetBank`／`SetBuild` 声明当前生长阶段 `oceantree_short`／`_normal`／`_tall` 的 bank 和 build（`assets` 另含 `snow.zip`），display 读档后按声明创建，运行中长到下一阶段时经 archive 精灵的 `setArtSource` 切换；两个 sway 循环用 `instancedAnimations` 合批，随机明暗用 `colour` 实例属性，`sway1_loop`／`sway2_loop` 随机循环并随机起始帧，随机明暗、缩放 1.1，`MakeWaterObstaclePhysics` 半径 0.8、高 2，物理半径覆盖 2.35，小地图 `oceantree_tall.png`（优先级 -1），雪覆盖用 `MakeSnowCovered`，`tree_bud1`～`7` 图层按 `buds_used` 显示。`OceanTreeInstance` 持有 `burnable`（燃烧 45 秒、fx 5 级）、`propagator`（medium）、`inspectable`、`workable`（CHOP，5／10／15）、`lootdropper`（1／2／3 个 `log`）、`growable`（3 阶段循环）、`simplemagicgrower`、`timer`、`hauntable`，`waterphysics`（反弹系数 0.75）、占位的 `lunarhailbuildup` 和只管理标签的 `waxable`。`c_spawn("oceantree")` 无额外参数，随机 1～3 阶段，没有 `c_give`；`c_save()` 保存 ID、位置、`growable` 和 `oceantree`（`no_grow`、`buds`、`buds_used`、`supertall_growth_progress`）。未移植：砍伐与倒下（`oceantree_falling`）、树桩、燃烧与烧毁、生长过渡动画、休眠时移除／唤醒时补回燃烧组件、船撞、树果 `oceantreenut` 掉落、催长液与 `oceantree_pillar`、水波纹与根部阴影子实体 `oceantree_ripples_*`／`oceantree_roots_*`、陆地上换成半径 0.25 的普通障碍、检查状态、声音。美术由 `import-rocks.py` 镜像，并审计三个阶段 bank 的全部源码动画。
- `watertreePillarPrefabs`（`watertree_pillar.ts`）：水中木柱 `watertree_pillar` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `oceantree_pillar`、build `oceantree_pillar_build1`，经 `AnimState.AddOverrideBuild` 叠加 `oceantree_pillar_build2`，`idle` 循环 billboard（树冠帧超过 4096 像素的实例化图集，故不走 `instancedAnimations`），`MakeWaterObstaclePhysics` 半径 4、高 2，小地图 `oceantree_pillar.png`，标签 `blocker`、`cocoon_home`、`shadecanopy`、`ignorewalkableplatforms`、`inspectable`。`WatertreePillarInstance` 持有 `childspawner`（`grassgator`，最多 1 个，再生 120 秒、释放 30 秒）、`timer`、`playerprox`（28／29）、`inspectable`，`waterphysics`（反弹系数 0.75）、`distancefade`（`Setup(15, 25)`）和占位的 `canopyshadows`、`canopylightrays`、`worldsettingstimer`、`lightningblocker`。`c_spawn("watertree_pillar")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `watertreePillar`（`num_oceantreenuts`、`last_ram_time`、`cocoons_to_regrow`、`childspawner.childreninside`、`timer`）。撞击掉落、闪电、萤火虫、藤茧再生、`grassgator` 生成、玩家进出树冠和 `watertree_pillar_ripples`／`_roots` 子实体未移植。美术由 `import-rocks.py` 镜像并审计 `idle`、`root_ripple`、`root_shadow`。
- `oceanTreePillarPrefabs`（`oceantree_pillar.ts`）：小水中木柱 `oceantree_pillar` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank `oceantree_pillar_small`、build `oceantree_pillar_small_build1`，经 `AnimState.AddOverrideBuild` 叠加 `oceantree_pillar_small_build2`，`idle` 循环 billboard（与 `watertree_pillar` 一样不走 `instancedAnimations`），`MakeWaterObstaclePhysics` 半径 1.5、高 2，小地图 `oceantree_pillar_small.png`，标签 `blocker`、`shadecanopysmall`、`event_trigger`、`ignorewalkableplatforms`、`CHOP_workable`、`inspectable`、`canlight`。`OceanTreePillarInstance` 持有 `lootdropper`（4 个 `log`、3 个 `twigs`）、`playerprox`（22／23）、`workable`（CHOP，25）、`inspectable`、`burnable`（燃烧 30 秒、fx 6 级）、`propagator`（medium），`waterphysics`（反弹系数 0.75）、`distancefade`（`Setup(15, 25)`）和占位的 `canopyshadows`、`lightningblocker`。`c_spawn("oceantree_pillar")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `oceantreePillar`（`droppedvines`）。未移植：`sproutfn`（`OnSprout`）、砍伐与倒下、燃烧、船撞、闪电掉落、`startvines` 藤蔓生成、`OnRemoveEntity`、玩家进出树冠、`_hascanopy`、声音。`fn` 生成 `oceantree_pillar_ripples`（`root_ripple` 循环，`SetOceanBlendParams(0.6)` 按海洋颜色染色）和 `oceantree_pillar_roots`（`root_shadow` 播一次；`LAYER_WIP_BELOW_OCEAN` + `UNDERWATER` 对应 `setLayer('background')` + `setMeshOrder(-1.755)`，排在海洋底色与海面之间），二者标签 `FX`、`NOCLICK`，`persists = false`，经 `entityParent` 挂到柱子上、随柱子移除；`c_spawn("oceantree_pillar_ripples")`／`c_spawn("oceantree_pillar_roots")` 单独生成，不入档，没有 `c_give`。`oceantree_pillar_leaves`（`FX`、`NOCLICK`，`leaf_fall_ground` 播一次，`persists = false`）只由未移植的 `chop_down_tree` 生成，可 `c_spawn`，不入档，没有 `c_give`；`animover` 移除、水面改播 `leaf_fall_water` 及声音未移植。美术由 `import-rocks.py` 镜像并审计源码播放的全部 clip。
- `atriumFencePrefabs`（`atrium_fence.ts`）：`c_spawn("atrium_fence")` 在玩家脚点生成中庭尖刺栅栏，无额外参数，`c_give` 会拒绝。初始播放一次 `shrunk`，形状在 1～5 中随机选取。`c_save()` 保留 ID、位置与 `fenceid`，读档后从收起重新按距离和中庭供电状态升降。供电时升起并切换到对应形状的 `idle*_active`，断电后距可见玩家不足 7 DST 单位时收起，8 DST 单位内保持收起。两种升降都使用 Lua 的非循环队列和碰撞掩码，并播放一次对应音效。
- `atriumOvergrowthPrefabs`（`atrium_overgrowth.ts`）：中庭雕文 `atrium_overgrowth` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；bank／build `atrium_overgrowth`，`idle` 播一次（不循环），`MakeObstaclePhysics` 半径 1.5，小地图 `atrium_overgrowth.png`，标签 `ancient_text`、`blocker`、`sanityaura`、`inspectable`。`AtriumOvergrowthInstance` 持有 `sanityaura`（`aura = -SANITYAURA_SUPERHUGE`）、`inspectable`，以及只有构造签名的 `roseinspectable`；`OnSave`／`OnLoad` 为模块顶层的 `rune_onsave`／`rune_onload`，读档时按源把模块级 `_storyprogress` 抬到读到的最大值。`c_spawn("atrium_overgrowth")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `atriumOvergrowth`（`storyprogress`）。未移植：`rune_getstatus`／`rune_getdescription`（因此不会调用 `rune_AdvanceStory`）、`MakeRoseTarget_CreateFuel_IncreasedHorror` 的 `SetOnResidueActivated`／`SetForcedInduceCooldownOnActivate`、`SanityAura:GetAura`、声音、已弃用的 `atrium_idol`。美术由 `import-rocks.py` 镜像并审计 `idle`。
- 大理石雕像 `statue_marble`（随机 1～4 型）、`statue_marble_muse`（悲剧，1 型）、`statue_marble_pawn`（卒子，4 型），麦斯威尔雕像 `statuemaxwell` 和骑士雕像 `sculpture_knightbody` 由录制 schema 提供美术、配置和回调签名，用 `c_spawn("<ID>")` 在玩家脚点生成；它们只有世界形态，`c_give` 会被拒绝。大理石雕像开采 10 次，按剩余工作量换 `full`／`med`／`low`，挖完掉大理石。麦斯威尔雕像生成后下一帧有一半几率长藤蔓，其中一半再被预先挖掉 1～8 次。骑士雕像覆盖时挖 6 次露出（掉大理石），用 `sculpture_knighthead` 修复后满月或新月夜会挣扎，挣扎中被挖会复活。`c_save()` 保存位置、`typeid`、藤蔓标记和工作量。草图（`chesspiece_*_sketch`）、骑士头、骑士／暗影骑士和棋子解锁尚未移植，因此相应的掉落和生成会跳过。
- 化石碎片 `fossil_piece` 和化石堆 `fossil_stalker` 由录制 schema 提供美术、配置和回调签名。`c_spawn("fossil_piece")` 与 `c_spawn("fossil_stalker")` 在玩家脚点生成。`c_give("fossil_piece", 8)` 给 8 碎片，每堆最多 40；`c_give("fossil_stalker")` 会被拒绝。碎片可部署成化石堆，追加碎片可组装到 8 份，锤击按当前尺寸返还碎片。`c_save()` 保存地面和库存碎片的类型，以及化石堆的位置、尺寸、形态和工作量。暗影心房交互和复活留在本次静态移植范围之外。
- `atriumRubblePrefabs`（`atrium_rubble.ts`）：中庭碎石 `atrium_rubble` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册，配置全部来自 `generated/atrium_rubble.schema.ts`（`pnpm extract:lua --prefab atrium_rubble`）；bank／build `atrium_rubble`，构造先播 `idle1`，再按 `SetAnimId(inst, math.random(2))` 改播 `idle1`／`idle2`（都不循环），`MakeObstaclePhysics` 半径 0.5，小地图 `atrium_rubble.png`，标签 `blocker`、`inspectable`。`AtriumRubbleInstance` 持有 `inspectable`（`getstatus` 按模块级 `_storyprogress` 轮流分配 `LINE_1`～`LINE_5` 并记在 `storyprogress`）、`hauntable`（冷却 3 秒，作祟返回 false），以及只有构造签名的 `roseinspectable`；`OnSave`／`OnLoad` 保存并恢复 `animid` 与 `storyprogress`。`c_spawn("atrium_rubble")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `atriumRubble`（`animid`、`storyprogress`）。未移植：`MakeRoseTarget_CreateFuel_IncreasedHorror` 的 `SetOnResidueActivated`／`SetForcedInduceCooldownOnActivate`、图鉴字段的 UI。美术由 `import-rocks.py` 镜像并审计 `idle1`、`idle2`。
- `archivePropsPrefabs`（`archive_props.ts`）：档案馆静态物件（`archive_moon_statue`、`archive_rune_statue`、`archive_portal` 及其不入档的 `archive_portal_shadow` 阴影子实体、`archive_switch_base`、`archive_switch_pad`、`archive_ambient_sfx`、`rubble1`、`rubble2`）的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；月亮雕像的采矿回调、符文雕像的故事进度和存档字段 `archiveProp` 写在各自实例上。`c_spawn` 的 ID 与语法不变，均无 `c_give`；`rubble1`／`rubble2` 按源在下一游戏帧自我移除。
- `caveExitPrefabs`（`cave_exit.ts`）：洞穴出口的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`worldmigrator` 和迁移事件对应的动画回调写在 `CaveExitInstance` 上，分片连接由应用层注入。`c_spawn("cave_exit")` 无额外参数，没有 `c_give`；`c_save()` 保存 ID、位置和 `worldmigrator` 的 `id`／`receivedPortal`（`c_spawn` 的新出口没有 portal id，不能接收迁移）。
- `bulbPlantPrefabs`（`bulb_plant.ts`）：`flower_cave`、`flower_cave_double`、`flower_cave_triple` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`BulbPlantInstance` 持有 LightWatcher 灯光循环、`pickable` 回调和存档字段 `bulbPlant`，`flower_cave` 的 single／springy 由实例按 plantname 用 `AnimState.SetBank`／`SetBuild` 声明（构造和读档时）。三个 ID 均可 `c_spawn`，没有 `c_give`。
- `marbleShrubPrefabs`（`marbleshrub.ts`）：`marbleshrub` 及 `marbleshrub_short`／`_normal`／`_tall` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；ID 只决定初始成长阶段，按源 `SetPrefabName("marbleshrub")` 都保存为 `marbleshrub`。`MarbleShrubInstance` 持有成长、采矿、掉落和 `marbleShrub` 存档字段；`marblebean_sapling` 通过注入的 `spawnPrefab("marbleshrub_short")` 后调用 `growfromseed()` 长成灌木。四个 ID 均可 `c_spawn`，没有 `c_give`。
- `marbleBeanSaplingPrefabs`（`marblebean_sapling.ts`）：大理石豆苗 `marblebean_sapling` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`grow` 计时器按与石果萌芽相同的方式存为 `saplingTimer`，到期后生成 `marbleshrub_short` 并调用 `growfromseed()`。`c_spawn("marblebean_sapling")` 无额外参数，没有 `c_give`；种子 `marblebean` 部署时经 `SpawnPrefab` 生成。
- `caveHolePrefabs` 注册洞穴破洞和其表面子实体。`c_spawn("cave_hole")` 的新洞在下一个游戏时刻按 Lua 掉落表生成一份战利品。`c_save()` 保存掉落许可和洞内物品的引用，读档后恢复引用。
- `skeletonPrefabs`（`skeleton.ts`）：`skeleton`、`skeleton_player`、`skeleton_notplayer`、`skeleton_notplayer_1`、`skeleton_notplayer_2` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；玩家骷髅的死亡描述由 `SkeletonInstance.SetSkeletonDescription`（Lua `Player_SetSkeletonDescription`）写在实例上，并随 `skeleton` 存档字段保存。均可 `c_spawn`，无 `c_give`。
- `hotspringPrefabs`（`hotspring.ts`）：温泉的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；配置、clip 和声音路径取自录制的 `generated/hotspring.schema.ts`。投入沐浴球后发光；月圆之夜（`isfullmoon`）沐浴中的温泉结成玻璃，可用镐开采 6 次，掉 5 个 `moonglass`，另有 20% 概率掉一颗 `bluegem` 或 `redgem`；采空后在下一次月相变化后 0.25～1.25 秒重新注满。结晶或采空时不能取水。`c_save()` 保存 `delay_refill`／`glassed`／`isbathbombed`／`empty` 之一和 `workable.workleft`；待注满的温泉读档后直接注满。蒸汽 `crater_steam_fx1`～`4`、`slow_steam_fx1`～`5` 是 `world_fx` 的 fx.lua 条目。`world_fx` 的单次特效只播 clip，`instancedAnimations: 'all'` 由共享批次绘制（`multColour` 的着色和透明度随批次保留）；隐藏图层的 `sand_puff_large_front`／`_back` 帧属于实体自己，仍由各自的 sprite 绘制。`c_spawn("hotspring")`，无 `c_give`；泡澡（SOAKIN）分支未移植。
- `caveEntrancePrefabs`（`cave_entrance.ts`）：`cave_entrance`、`cave_entrance_open` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`CaveEntranceInstance` 持有封闭入口的 `workable`／`lootdropper`，两者都有 `worldmigrator`（封闭入口禁用）；开采完成或有玩家从对应出口到达（`migration_activate_other`）时经注入的 `spawnPrefab` 在原地生成开放入口，复制 portal id 后移除自身。`c_save()` 保存 `worldmigrator` 的 `id`／`receivedPortal`。开放入口以非平铺的背景层 ground order 绘制。均可 `c_spawn`，无 `c_give`；蝙蝠 `childspawner`、`cave_entrance_ruins` 未移植。
- `lavaPondPrefabs`（`lava_pond.ts`）：`lava_pond` 与 `lava_pond_rock`、`lava_pond_rock2`～`7` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`LavaPondInstance` 持有 `heater`（500）、光照和 `DoTaskInTime(0, SpawnRocks)`，随池生成的焦岩不入档，布局随 `lavaPond.rocks` 保存。均可 `c_spawn`，无 `c_give`；挂有 `cooker` 组件；碰撞点燃、propagator 与龙蝇音乐未移植。
- `molehillPrefabs`（`molehill.ts`）：鼹鼠丘 `molehill` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`MolehillInstance` 持有 50 格 `inventory`、单子代 `spawner`、1 次 DIG 的 `workable`、`dig_up` 掉落和 `AdoptChild`，存档字段仍为 `molehill`（`items`、`child`／`childid`／`startdelay`）。应用层用 `createMoleHabitat` 构造鼹鼠共享的世界：`MAKEMOLEHILL` 经注入的 `spawnPrefab("molehill")` 建丘，读档时在外的子代由 `spawner` 的 `LoadPostPass` 按 `childid` 从同一次读档恢复的实体认领；`mole_move_fx` 是 `world_fx` 的 fx.lua 条目。`c_spawn("molehill")` 无额外参数，没有 `c_give`；hauntable、inspectable 未移植。
- `beeQueenHivePrefabs`（`beequeenhivegrown.ts`）：长成的蜂后蜂巢 `beequeenhivegrown` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`BeeQueenHiveInstance` 持有 16 次 HAMMER 的 `workable`（`savestate`）、`hiveregen` 计时器、锤击回调和蜂蜜外观，`OnLoad` 按源 `RefreshHoneyState` 刷新蜂蜜层级；计时器存档字段仍为 `beeQueenHiveTimer`。`c_spawn("beequeenhivegrown")` 无额外参数，没有 `c_give`；`beequeenhive` 基座、蜂后生成与锤击掉落未移植。
- `ruinsRelicPrefabs`（`ruinsrelic.ts`）：`ruinsrelic.lua` 六种复制品、`smashables.lua` 六种天然遗迹和 `ruins_rubble_table/chair/vase` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`RuinsRelicInstance` 持有锤击、碎石／修复、health 与皮肤，`OnLoad` 按源 `OnPreLoad` → health 顺序恢复，存档字段仍为 `ruinsRelic`、`health`（`current`／`maximum`）和保留的 `inventoryitemmoisture`。15 个 ID 均可 `c_spawn`；复制品 vase/chipbowl/bowl/plate 另可 `c_give`；`ruinsrelic_chair` 支持 `ruinsrelic_chair_tesla`、`ruinsrelic_chair_toilet` 皮肤。
- `nightmareGrowthPrefabs`（`nightmaregrowth.ts`）：`nightmaregrowth` 与 `nightmaregrowth_crack` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`NightmareGrowthInstance` 持有 `ancient_text` 标签、`MakeObstaclePhysics(1.1)`、小地图图标和 `DoTaskInTime(0, SpawnCrack)`，裂纹经注入的 `spawnPrefab` 生成为不入档的 `entityParent` 子实体（背景层平铺，FX/NOCLICK/DECOR），随本体移除；裂纹角度以度存为 `nightmareGrowth.crackRotation`，读出的碑文行号存为 `nightmareGrowth.storyprogress`。SpawnCrack 摧毁 4 DST 单位内可工作的 structure／tree／boulder；`sanityaura` 为负的 SANITYAURA_SUPERHUGE；只有装备 `ancient_reader` 的观察者能读到碑文。`c_spawn("nightmaregrowth")` 无额外参数，没有 `c_give`；调用 `growfn` 的生成器 prefab 未移植。
- `rockPrefabs`、`moonglassRockPrefabs`（`rocks.ts`）、`caveinBoulderPrefabs`（`cavein_boulder.ts`）、`moonrockseedPrefabs`（`moonrockseed.ts`）：`rock1`、`rock2`、`rock_flintless`、`rock_flintless_med`、`rock_flintless_low`、`rock_moon`、`rock_moon_shell`、`moonglass_rock`、`cavein_boulder`、`moonrockseed` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册。`RockInstance` 即 `baserock_fn`（MINE 工作量、`OnWork`、掉落表、明暗、积雪符号），月亮玻璃岩的 `set_moonglass_type` 按 `rock_type` 用 `AnimState.SetBank`／`SetBuild` 选四套 bank 与 build 之一。`rock_moon_shell` 开采完成后经注入的 `spawnPrefab` 生成 `moonrockseed`，不再入档，2 秒后按游戏时间逐帧侵蚀 1 秒再移除。`cavein_boulder` 的外形编号与 raised／formed 存为 `caveinBoulder`，搬运、下落与组合未移植；`moonrockseed` 仅为静态美术。均可 `c_spawn`（无额外参数），无 `c_give`。
- `flowerPrefabs`（`flower.ts`）：`flower`、`flower_rose`、`planted_flower` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`FlowerInstance` 持有 `pickable`、`MakeSmallBurnable`／`MakeSmallPropagator`（烧完经 `DefaultBurntFn` 生成灰烬）与 `SetRayTestOnBB`，三者都以 `flower` 存档。均可 `c_spawn`，无 `c_give`；蝴蝶按 `flower` 标签查找它们。
- `tumbleweedPrefabs`（`tumbleweed.ts`）：`tumbleweed` 与 `tumbleweedbreakfx` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`TumbleweedInstance` 持有 `blowinwind`／`locomotor`、地面检查与长动作重启任务，经注入的 `componentUpdates`（StartUpdatingComponent）在物理步进后跟随刚体并更新风速，采摘时经注入的 `spawnPrefab` 生成 `tumbleweedbreakfx`（只播 `break`，`instancedAnimations: 'all'` 由共享批次绘制）。`c_spawn("tumbleweed")`，无 `c_give`；燃烧、音效与作祟未移植。
- `berniePrefabs`（`bernie.ts`）：`bernie_active`、`bernie_big` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册。地上的 `bernie_inactive` 物品在醒着时按 `tryreanimate` 每秒寻找 16 单位内理智疯狂、可见的玩家，经注入的 `spawnPrefab` 生成 `bernie_active`（皮肤加 `_active`）后移除自身。三种形态转换保留位置和朝向。休眠停止唤醒与脑更新任务，唤醒后按游戏时间继续。`BernieInstance` 持有 health、`SGbernie`／`SGberniebig`（`activate`→`idle_nodir`→`idle`、`deactivate`）、在游戏时间上计时的 AnimState，以及 `BernieBrain`／`BernieBigBrain`：带 `bernieowner` 标签的疯狂玩家在 8 单位内时变大（`leader.bigbernies` 记录领队，休眠或移除时释放占用），没有疯狂玩家时坐下并经注入的 `spawnInactive` 变回物品（去掉皮肤后缀）。health 存为 `health`（`current`／`maximum`），读档的 `bernie_big` 直接进入 `idle`。`c_spawn("bernie_active")`、`c_spawn("bernie_big")` 无额外参数，物品仍为 `c_give("bernie_inactive")`；跟随、战斗、嘲讽、拾取替换、燃料与腐坏、技能树、音效未移植。
- `itemPrefabs`（`itemPrefabs.ts`）：每个库存物品与地面展示美术的 `PrefabEntityDefinition<ItemEntity>`，由应用层的 `PrefabEntityManager` 注册，库存的物品注册表经它 SpawnPrefab。物品在世界中各自以 prefab ID 存档（`world.entities.<prefab>[]`，记录含 `stack`，火把／提灯／留声机另有 `torch`／`lantern`／`phonograph`），不再使用 `ground_item` 分组；被持有的物品（包括地上背包里的物品）处于 limbo，由持有者保存。`c_spawn` 与 `c_give` 支持的 ID 与语法不变；`c_spawn` 按源 `SpawnPrefab` 生成而不经过丢弃，所以 `c_spawn("lantern")` 的提灯为关闭状态（只有 `ondropped` 会打开），需对它执行 TURNON 或丢弃一次。
- `pinecone_sapling`（`planted_tree.lua` 的 `sapling_fn`）支持 `c_spawn("pinecone_sapling")`，无额外参数，`c_give("pinecone_sapling")` 会拒绝世界实体。`c_give("pinecone", 3)` 入栏三枚松果，光标持有时左键地面丢整堆、右键在合法位置种下一枚。幼苗从 schema 读取 bank/build、非循环 `idle_planted`、DIG 工作量、掉落和生长预设，150～300 秒后长成 `evergreen_short`，挖掘掉落一根树枝。`c_save()` 保存实体 ID、位置和 `saplingTimer.timers.grow`。
- `archiveCentipedeHuskPrefabs`（`archive_centipede.ts`）：档案馆蜈蚣残骸 `archive_centipede_husk` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`ArchiveCentipedeHuskInstance` 持有 health（每秒回复 1 点）、`OnHealthDelta`／`OnAttacked` 的分段动画、`idle2task` 和 lootdropper／inspectable／combat／hauntable，`OnSave`／`OnLoad` 按 `health`（`current`／`maximum`）存取，读档时 `ForceUpdateHUD` 不切换动画。`c_spawn("archive_centipede_husk")` 无额外参数，没有 `c_give`；活体 `archive_centipede` 与 `possess` 复活未移植。
- `chesspiecePrefabs`（`chesspieces.ts`）：大理石信天翁雕像 `chesspiece_malbatross_marble` 的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`ChesspieceInstance` 持有 `workable`（锤 1 次）、`lootdropper`（`marble`）、`heavyobstaclephysics` 等组件，存档写 `chesspiece.materialid`，`submersible` 组件自存 `force_no_repositioning`。`c_spawn`，无 `c_give`；其他雕像、材质与月相变形未移植。
- `moonTreePrefabs`、`evergreenPrefabs`、`deciduousPrefabs`、`mushtreePrefabs`：月树与幼苗、常青树、桦树、蘑菇树（含 `_stump` 与烧毁特效）的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；不生成森林
- 稀疏常青树 `evergreen_sparse` 共用常青树的动画 bank，使用 `evergreen_new_2.zip`、灰度染色和 `evergreen_lumpy.png`。小／中／大阶段砍倒掉落 1／2／3 根原木，老树砍倒和烧毁后均无松果。树桩和烧毁树的腐朽计时随 `c_save()` 保存。`c_spawn("evergreen_sparse")` 随机生成小／中／大阶段，`c_spawn("evergreen_sparse_short")`、`_normal`、`_tall` 固定阶段，均以 `evergreen_sparse` 入档。世界树形态没有 `c_give`。
- `torch.ts`：`torch.lua` 的回调按源注册在实例的组件上（`configureTorchEntity` 对应 `fn()`）：`burnable:SetOnExtinguishFn(OnExtinguish)`、`fueled:SetSectionCallback(onfuelchange)`、`inventoryitem:SetOnPutInInventoryFn(OnPutInInventory)`，`equippable` 的 `onequip`／`onunequip` 经 `createTorchHandLifecycle` 接入；`inst.fires`、声音任务、`_owner`、`_fuelratemult` 和 `SetFuelRateMult` 都在 `TorchEntity`（`ItemEntity` 子类，经 `registerItemEntityClass` 注册）上。燃烧状态即 `burnable:IsBurning()`。
- `@dontstarve-web/animation/residentSprite` 的 `ResidentSprite` / `ResidentSpriteController`：固定实体的 visual 驻留封装，保留根节点与动画请求；`ResidentEntity` 记录稳定的身份和脚点。常青树、桦树、月树和蘑菇树通过 `PrefabInstance` + `PrefabDisplay` 与 `watchTileActivity()` 加载／释放 visual，不重建实体或 Workable。
- `cookPotPrefabs`（`cook_pot.ts`）、`bookstationPrefabs`（`bookstation.ts`）：烹饪锅与书架的 `PrefabEntityDefinition`，和其他建筑一样由应用层的 `PrefabEntityManager` 注册，placer 为 `COOK_POT_PLACER`／`BOOKSTATION_PLACER`
- `wallPrefabs`（`walls.ts`）：`prefabs/walls.lua` `MakeWallType` 的 9 种墙（石、档案馆石、木、草、铥、档案馆铥、月岩、绝望石、废料）的 `PrefabEntityDefinition`，由应用层的 `PrefabEntityManager` 注册；`wall_*_item` 与 `fence_item` 拿到光标上后吸附到墙格，右键发起 `DEPLOY`。命中帧由 `deployable` 复检落点，`ondeploywall` 生成带关联皮肤的实体并消耗一件。数值、clip、皮肤与标签取自 `generated/walls.schema.ts`。受损的墙可用同材料的墙物品修复（`REPAIR`），木墙与草墙可燃；存档为 `health`（`current`／`maximum`），皮肤在记录的 `skinname`。`c_give` 只接受 `wall_*_item`（`wall_stone_2_item`、`wall_ruins_2_item` 不在物品目录中，不能入栏）。`c_spawn("wall_*")` 与 `wall_*_item` 别名都在玩家前方的墙格生成建成墙。

火把的 `onequip` 点燃并在持有者的 `swap_object` 上生成 torchfire 与 `AttachLightTo(owner)` 的光源，`onunequip` 移除它们并熄灭；被外部熄灭时，持有中的火把保留 `inst.fires`，与源码一致。`OnPutInInventory` 恢复闲置状态并停止火焰，保留 fuel；`OnExtinguish` 只处理未持有且未耗尽的地面火把并按源弹起（`inventoryphysics.Launch`）；`IgniteTossed` 在实例自己的 `swap_torch` 上生成 torchfire 与光源。`torchPrefabs()` 只负责地面 prefab 的存读档：`OnSave` 只在未处于 limbo 且燃烧时写 `torch.lit`，读档时按源 `OnLoad` 播放 `land` 并 `IgniteTossed`。声音通过共享 `PlaySound()` / `PreloadSounds()` 播放，地面声音在拾取或移除时释放，玩家拥有的一次性音效允许自然播放结束。地面 lit 状态及 fuel 可保存和恢复，换肤保持状态，恢复不重播点燃声。

烹饪锅 `cookpot` 按 `cookpot.lua` 的 `MakeCookPot` 组装（`anim/cook_pot.zip`，`MakeObstaclePhysics(inst, .5)`，
小地图图标 `cookpot.png`），默认停在 `idle_empty`，放置时播放 `place` 后回到 `idle_empty`。`stewer` 经
`addComponent` 加在容器之后，`startcookfn`／`donecookfn`／`harvestfn` 等回调以 `inst` 为参数，`SetProductSymbol`
写入 `inst.AnimState`，`cookingpot_rattle` 走实例 `SoundEmitter` 的 `snd`。存档由 `GetPersistData` 写
`stewer.lua` 的 `OnSave` 形状：`stewer.product`、`done: true` 或 `remainingtime`，以及 `ingredient_prefabs`／`chef_id`；
收获后的锅只留 `ingredient_prefabs`，读档时忽略。Light、腐坏、`cookingpot_open`／`cookpot` 循环／`cook_pot_craft` 声音未移植。
应用已接入制作放置、`c_spawn("cookpot")` 和存档恢复；支持 8 个皮肤 ID。靠近后点击锅会播放
`cooking_pre_loop`，面板的动画原点位于 HUD 中心右侧 200 个 UI 单位，随 HUD 比例缩放。面板内有 4 个竖向的
`PreparedFoodSlot`，每格最多 1 个物品，背景取自 `images/hud2.xml` 的 `preparedfood_slot.tex`。再次点击或走远会关闭
面板并回到 `idle_empty`；槽位内容随存档保存和恢复。面板的烹饪按钮经
`PlaceableBuildingPlacement.performContainerAction()` 对打开的实体执行 `ACTIONS.COOK`。

书架 `bookstation` 按 `bookstation.lua` 组装（`MakeObstaclePhysics(inst, .4)`，小地图图标 `bookstation.png`）：
`ItemGet`／`ItemLose` 跟随容器槽位，有书时以 `inst.DoPeriodicTask(30, RestoreBooks)` 保存在 `inst.RestoreTask`，
`UpdateBookAesthetics` 按书量对 `inst.AnimState` 的 `empty`／`mid`／`full` 层执行 Show／Hide。`c_spawn("bookstation")`，
无 `c_give`；制作动画（`onactivate`）与礼物未移植。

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
掉落通过 `WorldContext.dropLoot` 交给应用的地面物品管理器，以 `flingLoot()`
逐件同步生成：实体与 display 立即存在并写入存档，美术由 display 加载后绘制。`LootFling` 按 `lootdropper.lua:FlingItem()` 的随机方向、水平 `0–2`、
向上 `8±4` 和物品/建筑碰撞半径初始化，场景长度换算为 `TILE_SIZE / 4`。
简化轨迹负责回落、轻微弹跳和停稳；抛起高度只影响 visual，地面脚点用于排序、
拾取和存档。飞行中保存只保存当前地面位置，读档不重播散射。短暂坍塌特效由
世界 fx（`WorldContext.fx.collapse`）更新、排序和释放，不写入存档。皮肤切换保留剩余锤击次数，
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

`pigKingPrefabs` 对应 `pigking.lua`：`PigKingInstance` 由全局 `PrefabEntityManager` 生成与保存，声明 billboard、`SetFinalOffset(1)`（`setDepthOffset`）、`MakeObstaclePhysics(inst, 2, .5)`、地图图标 `pigking.png`（优先级 1）、`inspectable`、`trader` 组件和 `SGpigking` 状态机（注入的 `WatchWorldState("isnight")` 驱动昼夜睡觉、金块交易、拒绝）；美术未绘制时单次动画立即结算，状态机直接走到下一状态。不创建任何地皮，`default_pigking` 布局的地皮已写在存档地图里。小游戏、`hauntable`、`DynamicShadow`、音乐与节日交易未移植。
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
返回的 82 种可用帽子，`HAT_ITEM_SPECS` 指定头部装备、单件上限、中文名称和真实
inventory atlas 路径。`HAT_SKIN_SPECS` 及 `skinArchives` 对应 144 个皮肤 ID；
皮肤别名沿用 DST 的 `build_name_override`，露顶皮肤保留原始头发显示规则。
资源仍位于 `public/dst/data/anim/hat_*.zip` 和 `anim/dynamic/`，物品图标读取
`databundles/images.zip` 内对应的 `images/inventoryimages*.xml`。
原游戏的内部实体 `shadow_thrall_parasitehat` 已从导入目录、物品定义和制作入口中排除，
不再镜像其动画包，也不提供图标或地面图像回退。

`wortox(assetBaseUrl, world, options)` 同步返回玩家模型／实例和刚体。玩家只声明动画 archive、bank、build 和 override build；`PrefabDisplay` 通过 `SpriteResources` 加载并应用当前声明，加载完成不回写玩家逻辑。需要等到可绘制时，由应用调用 `await display.artLoaded()`。幽灵／复活、读书、工具动作和表情的时长来自导入的 `animationTimings.json`，不等待美术；读书／工具破损 FX 的定时移除也独立于资源加载。用 `python3 packages/prefab/scripts/import-animation-timings.py --check` 校验时长。

`WilsonAnimationController.setHat(itemId, skinId?)` 同步声明装备贴图，由 display 按需加载；传入 `null`
卸下帽子。普通帽、露顶帽、全头盔分别切换头发与脸部；Walter 帽使用 Wilson 的
`swap_hat_large`，矿工帽使用不发光的 `swap_hat_off`。月亮头盔、虚空兜帽、
W.A.R.B.I.S. 头戴装备、检查镜和兔子帽的主体跟随部件直接合入玩家
同一帧的 `BufferGeometry`，保持原始层序及连续材质组。上述帽子的发光与粒子部件
被排除，头盔主体和活动机械部件保留。

启迪之冠激活时按 `hats.lua` 的 `alterguardian_activate` 生成两个
`alterguardian_hat_equipped` FX 实体（`alterguardian_hat_equipped.ts`，`FX`、`DECOR`、
`persists = false`），各自 `OnActivated(owner, is_front)`：`Hide("back" / "front")`，
在玩家 sprite 上以 `attachFx` 声明跟随 `hair`、`SetFinalOffset(±1)` 与 `SetNoFaced()`，
并播放自己的 `activate_pre` → `activate_loop`。玩家 display 把两者的帧分别合入自身帧的
最前与最后，仍是同一 `BufferGeometry`。实体的 AnimState 声明 `SetSymbolLightOverride("flame_swap", 0.5)`；
有皮肤时 `SetSkin` 覆盖 `p4_piece` / `fx_glow`。用源冠冕贴图的局部模糊加色光晕近似原版
`SetBloomEffectHandle`；模糊限制在图集元素边界内。原版只给 `flame_swap` 设光照覆盖，
`fx_glow` 与光晕在夜间由冠冕自身光源照亮。理智下降时 `OnDeactivated` 播放 `activate_pst`，
动画结束移除实体及其跟随声明；卸下帽子立即移除。种子火焰（`SetFlameLevel`）及其
`SetSymbolMultColour` 尚未移植。独立的光源子节点使用原版半径 4（本场景 12）、强度 0.8、衰减 0.5 和空容器
的黄绿色光。创建玩家时通过 `options.sanityPercent` 注入拥有者的只读理智比例 signal，
激活 memo 直接读取该 signal，高于 0.85 激活；降到阈值时立即关灯，
第 8 帧恢复静态帽子。应用传入 `playerStats.sanity.percent`，
未注入状态的独立预览默认按满理智展示；卸下或换帽立即移除 FX 实体及光源，
并解除 memo 对理智的依赖，不与手持提灯的光源互相覆盖。

暗夜灯（`nightlight.ts`）的配置、clip 和皮肤来自 `generated/nightlight.schema.ts`。它烧噩梦燃料：燃料分 4 段，决定 `nightlight_flame`
（`nightlight_flame.ts`）的等级；玩家在火光半径一半以内时受 −0.05 的理智光环。`c_spawn("nightlight")` 无额外参数，不能 `c_give`；
可用 `c_give("nightmarefuel")` 取得燃料。存档只多 `fueled.fuel`，满燃料时省略。

火坑（`firepit.ts`）按 `firepit.lua` 挂载 `burnable` 与 `fueled`（`packages/componets/src/fueled.ts`，
世界实体的 `fueled.lua`：4 段、`FIREPIT_FUEL_MAX` 360、初始 180、`bonusmult` 2，消耗为游戏时间
调度器上每秒一次的周期任务）。燃料段变化时 `onfuelchange` 点燃或熄灭，并以
`Burnable:SetFXLevel(段, 段内比例)` 设置火焰等级；熄灭把燃料归零，燃到最高段后熄灭掉落 1 个木炭。
`Burnable:AddBurnFX("campfirefire", (0, 25, 0), "firefx", true, nil, true)` 由 `SpawnFX` / `KillFX`
通过世界注入的 `FireFxHost.spawnCampfire` 生成和移除 `campfirefire`（`campfirefire.ts`，闪烁注册在 `ComponentUpdates` 上，`FX`、`HASHEATER`、`persists = false`，
`anim/campfire_fire.zip`）：它以 `attachFx` 的 `composite` 跟随火坑的 `firefx` 符号，偏移在符号空间内，
帧合入火坑同一 `BufferGeometry` 的该符号层。`firefx` 组件（`packages/componets/src/firefx.ts`）按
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
地面层和缩放，美术按定义的 `assets` 由 `PrefabEntityManager` 的 display 在读档之后加载，换 bank 的 variant（`blueprint` 的 rare）在 `onSpawned` 里用 `AnimState.SetBank`／`SetBuild` 声明；地面、背包、装备栏和
存档中的皮肤都来自该实例的 `sprite.skinId`，存档写在记录的 `skinname`（与建筑等所有实体相同）。休眠和 limbo 时 display 释放 sprite，模型、身份与组件保留。
通用资源加载、动画选择、符号覆盖、模型创建和逐帧绘制由
`@dontstarve-web/animation/archiveSprite` 提供；prefab 层负责物品定义、皮肤校验、实体物品信息和库存事件。
目录包含 221 种材料、工具、提灯、荧光果、唤星者魔杖、唤月者魔杖、清洁扫把、肉类、蔬菜、墙体物品和普通烹饪食物，以及 94 个皮肤 ID。
生食按源 prefab 挂 `cookable`（`food.ts` 的 `COOKABLE_PRODUCTS`：`veggies.lua` 的蔬果与蔬果种子、`seeds.lua`、`mushrooms.lua` 的三种蘑菇、`rock_avocado_fruit.lua`、`meats.lua` 的生肉），鸟和兔子也有。把它对挂有 `cooker` 的火堆（营火、火坑、龙鳞火炉、熔岩池、热的矮星）使用即为 COOK：`SGwilson` 进入 `dolongaction`，1 秒后从物品栏取出一个，在火堆位置烹饪并把成品放回物品栏；被拒绝时原物归还。持有的 cooker（如打火机）烹饪目标物品的分支和 `SPICE` 字样尚未移植。
初始背包里的物品均已接入地面动画；未进入目录的其他物品由 `iconItemPrefab` 画物品栏图标。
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

物品（库存物品与只作展示的地面美术）是 `PrefabEntityManager` 上的 prefab：`itemPrefabs(world, icons)`（`src/itemPrefabs.ts`）为每个物品 ID 组装 `PrefabEntityDefinition<ItemEntity>`，有专门模块的物品取自己模块的定义（`hatPrefabs`、`firefliesPrefabs`、`butterflyPrefabs`、`molePrefabs`、`lightflierPrefabs`、`rabbitPrefabs`、`birdPrefabs`、`lightbulbPrefabs`、`wormlightLesserPrefabs`、`lanternPrefabs`、`phonographPrefabs`、`torchPrefabs`、`poopPrefabs`、`rockAvocadoFruitPrefabs`、`gunpowderPrefabs`、`bernieItemPrefabs`、`burnableItemPrefabs`），其余按 `groundItemPrefab` 用地面美术目录，目录外的库存物品按 `iconItemPrefab` 画物品栏图标。`fn` 经注入的 `ItemPrefabWorld.newItem` 由物品注册表构造实例、声明美术和 `MakeInventoryPhysics`；`onSpawned` 在存档状态恢复后由库存元数据配置组件，再运行模块自己的部分（`configure`），读档时的 prefab 记录（`torch`、`lantern`、`phonograph`）从 `inst.saveRecord` 读取，保存时写在 `inst.OnSave`。`wormlightLesserPrefabs`（`wormlight_lesser.ts`）的发光小蠕虫果 `wormlight_lesser` 用 `WORMLIGHT_LESSER_CONFIG` 声明 `worm_light_lesser` 美术与灯光，库存元数据给出可食用的 VEGGIE 数值、`WORMLIGHT` 燃料、4800 秒腐烂和 10 个堆叠；`c_give("wormlight_lesser", count)` 可获得，吃掉后生成的 `wormlight_light_lesser` 法术光效未移植。

应用层先在 `src/prefabWorld.ts` 创建这个管理器，库存的 `ItemEntityRegistry` 构造时即以它的 SpawnPrefab 为唯一造实例的途径（没有脱离 world 的退路），所有物品实例都经 SpawnPrefab 进入世界：放进库存时 `inventoryitem` 设置 owner 并 `RemoveFromScene`（`INLIMBO`，display 休眠、不保存），`inventory:DropItem` → `inventoryitem:OnDropped()` 时 `ReturnToScene`，`inventoryphysics` 按 `launch` 抛出；`inventoryitem` 逐帧轮询到实体静止（`SetLanded`）才发 `on_landed` 并 `TryToSink`：落点不在可通行地面（`ItemPrefabWorld.map`，陆地边缘画进海洋格的裙边也算可通行（裙边规则与各 `Map:Is*AtPoint` 的对应见 [陆地裙边](../../docs/dst-visual-ground.md)），海面对 `sinks` 为假的物品算可通行）时下一帧 `SinkEntity`（`ocean_util.ts`）掉出携带物并移除。`sinks` 来自物品目录（导入脚本按源构造函数里的 `SetSinks(true)` 生成）；沉没特效与 `irreplaceable`／`shoreonsink` 冲上岸尚未移植，这类物品沉没时原地保留。目录里带 `floater`（导入脚本按各物品构造链上的 `MakeInventoryFloatable` 及其后的 `floater:Set*` 生成，静态美术如暗影心房同样适用）的物品由 `bindItemWorld` 调用 `MakeInventoryFloatable`：落在开阔海面（`ItemPrefabWorld.map.isOceanAtPoint`，即 `TurfMap.isOceanAtPoint`：海洋格中不被陆地裙边覆盖的部分，裙边范围按引擎 `Map:IsVisualGroundAtPoint` 的反汇编实现为 `TurfMap.isVisualGroundAtPoint`）时 `floater` 把物品弄湿、生成 `splash`、推送 `floater_startfloating`，工具类按 `bankSwap` 换成 `floating_items` 的 `floating_item` 帧并覆盖 `swap_spear`；`float_fx.ts` 在漂浮期间挂上 `float_fx_front`／`float_fx_back` 波纹。离地或移除时恢复。漂浮期间物品 `AnimState:SetFloatParams(-0.05, 1.0, bob_percent)`、波纹 `SetOceanBlendParams(0.6)`：精灵着色器按 `anim.ksh` 随时间上下起伏、截掉水线以下部分并乘上海洋颜色贴图（`@dontstarve-web/animation/oceanShading`，海洋管线发布贴图和时钟）。`splash` 音效和温度惩罚（`hot_splash`）尚未移植。腐烂替换由 `perishable` 经 `PerishWorld.SpawnPrefab` 完成；拾取（`PICKUP`）直接读目标的 `inventoryitem`；换皮从实例 sprite 声明的皮肤源取皮肤列表；绿杖拆解对可堆叠实例只移除一个。成堆的萤火虫、蝴蝶、光虫按各自的 `OnDropped` 逐只放下（`dropStackIndividually`）。`spawnGroundStack()`／`flingLoot()` 是 SpawnPrefab 加 `OnDropped`／`FlingItem` 的封装，应用层注入为 `spawnGroundItem`／`dropLoot`。

萤火虫的 prefab 声明 `fireflies.zip` 和 `instancedAnimations: ['swarm_loop']`，由管理器的共享资源绘制：`swarm_loop` 预合成完整帧后实例化，`swarm_pre` / `swarm_pst`
仍使用共享帧几何。虫群的播放和完成回调独立；休眠释放实体视觉并退出实例批次，唤醒时
重新绑定当前逻辑动画，异步创建的过期结果立即释放。源 bloom 效果沿用共享 lightmap 中的
`lightOverride`，实例属性传递各实体的覆盖值，发光半径和淡入淡出仍由原控制器负责。
昼夜与位置监听在休眠时保持门控；`tickingarea` 恢复为 true 后，显隐 effect 先检查同步后的昼夜，
白天立即清除旧光照、淡变与延迟任务并隐藏虫群、禁用 NET。活动区进入白天或白天丢弃也立即隐藏。
萤火虫声明 `inst.CanMouseThrough`：悬停时向玩家的动作选取器询问它的左右键动作，只有手持 `bugnet`
（有 `NET`）时才停住鼠标，空手或其他工具时鼠标穿过虫群落到后面的实体或地面。换装备不改变标签、光源、
动画或 `NET` 工作状态，也不另设装备监听。源 `firefly`、`cattoyairborne`、`flying`、
`NOBLOCK` 标签也应用在逻辑实体上。

`inventoryphysics`（`packages/componets/src/inventoryphysics.ts`）的 `LootFling` 接收实体的 `transform`，直接推进其中的地面坐标；
`height` 写入实例 sprite 的 `visualHeight`。只有飞行中的物体经 `componentUpdates` 每帧更新。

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
本次提供局部照明，尚未接入原版 Bloom 后处理、腐坏和食用效果。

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

`BuildingPlacer` 显示已预付配方的预览。左键将放置点、旋转及皮肤交给 `Builder.MakeRecipeAtPoint`。`BUILD` 在状态图命中帧重验落点、生成建筑并结算预付配方。右键取消预览后，预付配方仍保存在库存中。`src/placeableBuilding.ts` 的 `MANAGED_BUILDING_PLACERS` 用它；所有建筑（`cookpot`、`bookstation`、`wardrobe`、`campfire`、`nightlight`、`pighouse`、`rabbithouse`，`firepit`，`tent`、`moonbase`、`moondial`、`sculptingtable`、`winterometer`、`lightning_rod`、`pighead`、`mermhead`、`birdcage`、四种科技建筑，以及容器建筑 `treasurechest`、`pandoraschest`、`icebox`、`dragonflychest`、`dragonflyfurnace`、`saltbox`、`mushroom_light`、`mushroom_light2`）都登记在 `PrefabEntityManager`，由 `building.ts` 的 `buildingPrefab`／`buildingPlacer` 从 `definitions.json` 声明，存档仍写 `components.building`。这些建筑及其预览（`buildingPlacer(declaration, bank)`，bank 与 `buildingPrefab` 相同）都用共享 archive sprite 绘制，AnimState 的符号／build 覆盖和 `SetPercent` 姿态（`winterometer`、`sculptingtable`、`moondial`、`moonbase`、`birdcage`）也由 archive 路径执行，prefab 不选择绘制路径。随建筑生成的子实体（`pighead`／`mermhead` 的 `flies`、`moonbase` 的 `positronbeam_*`、`positronpulse`、`staffcoldlightfx`，`rabbithouse` 的 `rabbithouse_yule` 皮肤的 `rabbithouse_yule_glow_fx`）从 `fn` 收到的共享 `SpriteResources` 声明美术，以 `attachFx` 挂在建筑上。容器建筑在 `fn` 中调用 `MakeBuildingContainer`：`SetPersistData` 先由 `Container.OnLoad` 读入 `components.container`，再在 `inst.OnLoad` 之前登记 `world:<prefab>:<entityId>` 地址，新建的建筑则在 `onSpawned` 登记。
`star_hot.zip` 播放 `appear → idle_loop`，`star_cold.zip` 在 `appear` 后随 `animover` 随机切换三个待机；到期或作祟时走 `kill_light`：
播放 `disappear`、`persists = false`，1 秒后移除。局部光源由 0.1 秒周期任务脉动，半径 33～36 世界单位。
寿命（矮星 1440 秒）在世界 `GameTimeScheduler` 上的 `extinguish` timer 中计时，休眠不暂停；存档保存落点和剩余寿命。
`spawn(position, saved?)` 同步创建星体，施法提交帧与读档都用它，美术由 display 加载；`update(dt, cameraQuaternion)` 只推进显示，
`exportRecords()` 返回可保存记录，`dispose()` 移除所有星体并释放共享资源。

`c_spawn("pighead")` 和 `c_spawn("mermhead")` 生成可检查、可闹鬼的头部建筑。闹鬼会唤醒头部，4 秒后在非满月时恢复睡眠。烧毁状态通过 `c_save()` 保存在 `components.building.burnt`。

`c_spawn("wateringcan")` 在玩家脚点生成一个空浇水壶，`c_give("wateringcan", count)` 给予指定数量的独立空壶，默认一个。浇水壶装备在手部。右键池塘、绿洲湖、温泉、洞穴水池等水源时执行“装满”，装满后有 40 次用量；用冰装水每块加 1 次。右键着火、闷烧或枯萎的目标，或者农田地皮上的点，会进入 `pour` 状态，在第 24 帧浇水并消耗 1 次：熄灭 2.25 范围内的火和闷烧，给可枯萎植物 30 秒保护，并让带温度组件的实体降温 5 度。玩家不受影响。壶里没水时动作失败，不出水也没有声音。空壶可以当燃料（15 秒），也能被点燃，烧完留下灰烬。支持 `wateringcan_cactus` 和 `wateringcan_rustic` 皮肤。`c_save()` 保留 ID、地面位置、皮肤、湿度和用量，空壶的 0 次用量也会保存。

`c_spawn("multitool_axe_pickaxe")` 在玩家脚点生成多用斧镐。`c_give("multitool_axe_pickaxe", count)` 给予指定数量的独立工具，默认一把。它装备在手部，可砍伐、采矿和处理要求硬质工具的目标，效率均为 4/3。满耐久 800，砍伐、采矿、武器命中分别消耗 1、3、1 点，基础伤害为 42.5。支持 `multitool_axe_pickaxe_pickaxeaxe` 皮肤，入水切换漂浮帧并显示两层波纹。`c_save()` 保留 ID、地面位置、皮肤、耐久和湿度。

`c_spawn("pickaxe_lunarplant")` 在玩家脚点生成亮茄粉碎者。`c_give("pickaxe_lunarplant", count)` 给予指定数量的独立工具，默认一把。它装备在手部，可锤击和采矿（效率均为 4/3，能处理要求硬质工具的目标），满耐久 600，锤击、武器命中各消耗 1 点，采矿消耗 `HAMMER_USES / PICKAXE_USES`（25/11）点，所以耐久以 1/11 为步长。基础伤害 32.5、位面伤害 10，对 `shadow_aligned` 目标伤害 ×1.1；头戴 `lunarplanthat` 时套装加成把伤害乘 1.1、位面伤害 +5，换下帽子即取消。耐久用尽时不消失：从手上卸回物品栏，播放 `broken`，加 `broken` 标签，移除 `equippable`、`tool`、`weapon`，不能再装备；`forgerepairable`（材料 `lunarplant`）的修复回调恢复这些组件。用修复包 `lunarplant_kit` 修复，见下条。没有原版皮肤。`c_save()` 保留 ID、地面位置、耐久（含 0 和小数步长）和湿度，0 耐久读档后仍是损坏形态。

`c_spawn("lunarplant_kit")` 在玩家脚点生成亮茄修补套件。`c_give("lunarplant_kit", count)` 给予指定数量，默认一个，每堆最多 10 个。把它拖到耐久不满的亮茄装备（当前只有 `pickaxe_lunarplant`）上右键执行 `REPAIR`（长动作）：目标耐久回满，损坏形态随之恢复，套件消耗一个，玩家收到 `repair` 事件。目标在水面漂浮或玩家搬运重物时不提供该动作；耐久已满时动作失败，不消耗套件。配方需要月亮锻造台，未移植，只能用调试命令获得。`c_save()` 保留 ID、地面位置、堆叠数和湿度。

`c_spawn("bandage")` 在玩家脚点生成蜂蜜药膏。`c_give("bandage", count)` 给予指定数量，默认一个，每堆最多 40 个。在物品栏中使用（`INVENTORY.healer`）给自己 `HEAL`，拖到其他有 `health` 的生物上（`USEITEM.healer`）给对方 `HEAL`：长动作 1 秒（带 `fasthealer` 标签时 0.5 秒）后回复 30 点生命（`HEALING_MEDLARGE`）并消耗一个。不能被治疗的对象（`health.canheal` 为假，如鬼魂）不提供该动作；目标已死亡或是鬼魂时动作失败，不消耗药膏。未移植：`efficientuser` 的倍率、`maxhealer`、骑乘分支、`ExtraHealRange`、控制器下的“治疗自己”字样。`c_save()` 保留 ID、地面位置、堆叠数和湿度。

`c_spawn("healingsalve")`、`c_spawn("bandage_butterflywings")`、`c_spawn("tillweedsalve")` 在玩家脚点生成治疗药膏、扑腾绷带和犁地草膏，`c_give(<ID>, count)` 给予指定数量，默认一个，每堆最多 40 个。用法与蜂蜜药膏相同（`HEAL`）：治疗药膏回复 20（`HEALING_MED`）；扑腾绷带回复 `HEALING_MEDSMALL` 乘配方中蝴蝶翅膀的数量（3），即 24，沃尔特的 `walter_camp_firstaid` 技能另加 10 点理智，技能树未移植，所以不加；犁地草膏立即回复 10，并给目标挂上 `tillweedsalve_buff`：之后每 3 秒回复 1 点，持续 60 秒（多一帧），共 20 点，持续期间再用一次会重新计时，目标死亡时结束。玩家变成鬼魂时 `debuffable` 停用并清除所有增益，复活后恢复。`c_save()` 保留物品的 ID、地面位置、堆叠数和湿度；玩家身上的 `tillweedsalve_buff` 随玩家的 `stats.debuffable` 保存，读档后按剩余时间继续。其他生物身上的增益不入档。`c_spawn("healingsalve_acid")`、`c_spawn("healingsalve_fumarole")` 生成黏糊糊的药膏和避火膏，`c_give` 同上。两者都回复 20，并带 `healerbuffs` 标签：不能治疗的目标也会出现 `HEAL`，只加增益、不加生命。黏糊糊的药膏给目标挂 `healingsalve_acidbuff`（`acidrainimmune` 标签），避火膏挂 `healingsalve_fumarolebuff`（`health.externalfiredamagemultipliers` 为 0）。两者都持续 240 秒：Lua 的 `buff_OnExtended` 都读 `HEALINGSALVE_ACIDBUFF_DURATION`，`HEALINGSALVE_FUMAROLEBUFF_DURATION` 只存不用。再次使用会重新计时；结束时目标说出 `ANNOUNCE_HEALINGSALVE_ACIDBUFF_DONE`／`ANNOUNCE_HEALINGSALVE_FUMAROLEBUFF_DONE`，死亡时结束且不说话。玩家身上的增益存剩余秒数（`remaining`），读档后继续。`Health:GetFireDamageScale` 读取这个倍率，所以避火膏期间火焰不造成伤害；避火膏的夏季隔热（`temperature:SetInsulationModifier`）也未移植，因为被治疗的目标没有 `temperature` 组件。未移植：`RemoveOnDespawn` 的调用方（玩家迁移离开）、`TransferComponent`。

`c_spawn("glasscutter")` 在玩家脚点生成玻璃刀。`c_give("glasscutter", count)` 给予指定数量的独立玻璃刀，默认一把。装备在手部，满耐久 75，基础伤害 68。带有 `shadowsubmissive` 的目标受到 1.25 倍伤害，攻击纯暗影目标消耗 0.5 点耐久，其他命中消耗 1 点。入水切换到浮动姿势并显示两层波纹。支持 `glasscutter_mystical` 与 `glasscutter_terraprisma`。`c_save()` 保存 ID、位置、皮肤、耐久和湿度。

`c_spawn("krampus_sack")` 在玩家脚点生成坎普斯背包。`c_give("krampus_sack", 2)` 给予两个独立背包，省略数量时给予一个。装备到身体槽会打开 Lua 的 2 列 × 7 行侧边容器，卸下即关闭，背包不能放入储物容器。地面显示原版美术和小地图图标，`reskin_tool` 支持 `krampus_sack_basket`、`krampus_sack_garden` 和 `krampus_sack_voidbag`。执行 `c_save()` 后，读档会恢复背包的身份、地面位置或装备槽、皮肤，以及包内物品的槽位和数量。

`c_spawn("moondial")` 生成的月晷可以检查并按月相更新反光和灯光。放置、锤击和月相切换的动画与声音由 `SGmoondial` 驱动，皮肤和建筑位置沿用现有存档格式。

`c_spawn("livingtree")` 在玩家脚点生成正常活木树，无额外参数。`c_give("livingtree")` 会被拒绝。树干有 20 点 `CHOP` 工作量，倒下时按镜头右向和砍伐者的位置决定倒向及掉落位置。树桩可 `DIG` 一次，烧焦树可 `CHOP` 一次。`c_save()` 保留实体 ID、位置、树桩、烧焦及月雹积层状态，读回时按 Lua 选择外观。

`c_spawn("dropperweb")` 在玩家脚点生成落网，无额外参数；它没有美术，只能从小地图图标和周围 5 单位的地面蛛网看到。`c_give("dropperweb")` 会被拒绝。`c_save()` 保留实体 ID、位置、血量和巢内蜘蛛数；蛛网不入档，读回后由落网重新铺出。

`c_spawn("slurtlehole")` 在玩家脚点生成蛞蝓龟窝，无额外参数；`c_give("slurtlehole")` 会被拒绝。它使用 `anim/slurtle_mound.zip` 的同名 bank／build，循环 `idle`，半径 2 DST 单位的障碍碰撞，小地图 `slurtle_den.png`。标签 `blocker`、`cavedweller`、`hostile`、`explosive`、`structure`。350 点生命；受击播放 `hit` 后回到 `idle`；死亡移除出怪组件，播放 `break` → `idle_broken`，0.66 秒后掉落战利品并播放爆炸声；被点燃时播放循环 `shake`、释放巢内生物并在 15 秒后地震结束时恢复出怪；烧尽后由 `explosive` 爆炸并移除。`c_save()` 保存 ID、位置、`health`（`current`／`maximum`）、`childspawner`（巢内数量、在外 ID、出怪／再生标志与计时）和 `worldsettingstimer` 的两个计时器。`slurtle`、`snurtle` 与 `explode_small_slurtlehole` 未移植，所以出怪请求到达通用组件但没有子实体可生成，爆炸特效也不生成；项目尚无地震系统推送 `endquake`。`Cluster_1` 地表和洞穴都没有该实体。

`c_spawn("oar")` 在玩家脚点生成一把木桨，无额外参数。`c_give("oar", count)` 向物品栏添加木桨，`count` 可省略，默认为 1。新木桨有 500 点耐久，每把占一格，可拾取、丢下或装备到手部。共享的 `PrefabEntityManager` 读取由 `pnpm extract:lua --prefab oar` 生成的配置，以 `oar.zip` 的同名 bank 和 build 播放一次 `idle`。落在海面时木桨沿用该 bank，湿度至少为 75，前后水波随木桨休眠与唤醒。耐久归零时发送适用的 `toolbroke` 事件并移除木桨。燃烧、熄灭、烧成灰以及作祟抛飞复用现有组件逻辑。`c_save()` 保存 ID、地面位置或所在槽、磨损后的 `finiteuses.uses`、非默认的 `inventoryitemmoisture` 和皮肤（`oar_invisible`、`oar_swamp`）。默认地表存档导入 8 把。划船动作尚未接入。

`c_spawn("bedroll_straw")` 在玩家脚点生成一卷草席，无额外参数。`c_give("bedroll_straw", count)` 向物品栏添加草席，`count` 默认为 1，每格最多叠 10 卷。共享的 `PrefabEntityManager` 读取 `pnpm extract:lua --prefab bedroll_straw` 生成的配置，以 `swap_bedroll_straw.zip` 播放单帧 `idle`；落在海面时不换 bank，挂上前后两层水波。草席可作燃料（180 秒），能被点燃（10 秒）并向周围蔓延，作祟时被抛飞。夜晚在物品栏对草席执行“睡觉”（`SLEEPIN`）时，`onuse` 把玩家的 `swap_bedroll` 换成草席，`SGwilson` 进入 `bedroll` 状态：先播 `action_uniqueitem_pre`，再排队 `bedroll`，第 20 帧播放铺草席声，队列播完后入睡并循环 `bedroll_sleep_loop`，每次睡眠 tick 回复 0.5 点生命、2/3 点理智并消耗饥饿。白天、饱食度低于 25 或 `sleepingbaguser` 拒绝时，说出对应台词并回到 `idle`。移动或天亮会叫醒玩家，醒来播放 `bedroll_wakeup`，`onwake` 从堆叠里用掉一卷。状态图里起火和受火伤叫醒的分支已移植，但玩家还没有 `burnable`，也没有地方推送 `firedamage`，所以目前不会触发。`c_save()` 保存 ID、地面位置或所在槽，以及数量和湿度。默认地表存档导入 2 卷，洞穴 0 卷。洞穴、附近有危险时拒绝睡觉（`IsNearDanger`）和睡觉时手持物品的手臂处理尚未移植。

`c_spawn("bundle")` 在玩家脚点生成一个空捆绑包，无额外参数；`c_give("bundle")` 把它放进物品栏，每格一个，不可堆叠。`c_spawn("bundlewrap")`／`c_give("bundlewrap", count)` 生成或给予捆绑包装，`count` 默认为 1，每格最多叠 20 张。两者读取 `pnpm extract:lua --prefab bundle`／`--prefab bundlewrap` 生成的配置，使用 `bundle.zip`：包装播 `idle`；捆绑包刚生成时播 `idle_large`、图标 `bundle_large`，装入物品后按件数换尺寸（1 件 small，2～3 件 medium，4 件 large），同时换动画与图标（皮肤包换成 `<皮肤>_<尺寸>`）。捆绑包有 6 个原版皮肤，`bundle_metal` 打包和拆开时播自己的音效。对地上的捆绑包右键或在物品栏里执行“打开”（`UNWRAP`），`SGwilson` 进入 `dolongaction`，完成时把包里的物品放到地上：手持时放在玩家朝向前方 1 单位的可行走处，在地上时放在包的位置，物品带半速随机抛出；同时留下一张 `waxpaper`、播放 `bundle_unwrap` 特效和打包音效，然后移除捆绑包。捆绑包燃烧时不能打开（失去 `unwrappable` 标签，熄灭后恢复），烧完时直接打开，只留下 `ash` 和包里的物品，不留蜡纸。包装可作燃料（45 秒），两者都能被点燃并向周围蔓延，作祟时被抛飞。`c_save()` 保留 ID、位置或所在槽、包装的数量与湿度，以及捆绑包里每件物品的完整存档记录（数量、新鲜度等）和来源 session。默认地表存档导入 1 个捆绑包（`bundle_kitchen` 皮肤，内装 10 杯香蕉冰沙），洞穴 0 个；包装 0 张。

在物品栏里对包装执行“使用”（`BUNDLE`，右键），`SGwilson` 进入 `bundle`（`wrap_pre` 接循环的 `wrap_loop`，来自 `player_wrap_bundle.zip`），第 9 帧由玩家的 `bundler` 从堆里取走一张包装、生成不存档的 `bundle_container`（挂在玩家下）并打开 2×2 容器界面（`ui_bundle_2x2.zip`），然后进入 `bundling`。容器四格不收捆绑包、带容器的物品和不可替换物品。界面上的“打包”按钮（`WRAPBUNDLE`）在容器为空时让角色说 `ACTIONFAIL.WRAPBUNDLE.EMPTY`（威尔逊“我需要有东西来打包。”，沃拓克斯“我需要一些捆绑材料。”）；有物品时关闭界面进入 `bundle_pst`，0.7 秒后把容器里的物品包成与包装同皮肤的捆绑包（`bundlewrap_kitchen` 包出 `bundle_kitchen`）放进物品栏，播 `wrap_pst` 回到待机。打包中走开、被打断或进入别的状态都会停止打包：容器里的物品和一张同皮肤的包装还回物品栏。`c_save()` 在 `players.local.bundler` 保存进行中的打包（包装、产物、产物皮肤和容器里的物品）；读档后这些物品留在未打开的容器里，下次开始打包时先还给玩家，与原版服务器存档后重进一致。偷看包内物品（`PEEKBUNDLE`／`PeekInContainer`）、黑暗中看不见自己时停止打包（`CanEntitySeeTarget` 的光照查询）以及礼物的延时拆开尚未移植。

`c_spawn("moon_altar_crown")` 在玩家脚点生成一块未激活天体贡品，无额外参数。`c_give("moon_altar_crown")` 与其他祭坛部件一样把贡品放进物品栏的一格（原版 `cangoincontainer = false` 不让它进物品栏，本项目沿用部件可入栏的处理），从物品栏装备后背起。贡品与 `moon_altar_glass`／`_seed`／`_idol` 共用 `moonAltarPiecePrefab`（`makepiece`）。它由共享的 `PrefabEntityManager` 生成；`pnpm extract:lua --prefab moon_altar_crown` 生成的配置提供 ID，测试用它核对标签、符号、移速与碰撞。贡品以 `moon_altar_pieces.zip` 播放单帧 `anim`，build 为 `swap_altar_crownpiece`。地上的贡品是小型重物障碍（`MakeSmallHeavyObstaclePhysics`，半径 0.1）：被拿起时转为物品碰撞，落地 0.5 秒后变回障碍，身边有角色时等他们离开再恢复体积。贡品带 `heavy` 标签，只能用右键 `PICKUP` 拿起，拿起即装备到身体槽：`inventory:IsHeavyLifting()` 为真，玩家用 `swap_altar_crownpiece` 覆盖 `swap_body`，移速乘 `walkspeedmult` 0.15，`SGwilson` 进入 `heavylifting_start`（`heavy_pickup_pst`），待机、行走、说话和迁移改用 `player_encumbered.zip` 的 `heavy_*` 动画，不能做表情、不会滑倒；动作选取压入优先级 10 的 `HeavyLiftingActionFilter`，只保留 `encumbered_valid` 的动作（如 `DROP`、`REPAIR`、`WALKTO`、`LOOKAT`、`MIGRATE`、`JUMPIN`），也没有攻击目标。`DROP` 走 `heavylifting_drop`，第 10 帧放下；卸下后进入 `heavylifting_stop`。装备手持物会把贡品扔到地上，背起贡品时手持物收回物品栏；在物品栏界面卸下贡品会把它丢在地上。受击、滑倒和死亡强制放下。`c_save()` 保存 ID、地面位置、物品栏格或身体槽，以及 `submersible.force_no_repositioning`。未移植：`moon_altar_cosmic`（贡品的 `_socket_product` 因此留空，月亮裂隙拒绝它）、沉入海底与打捞、骑乘时的分支和大力士的 `heavy_walk_fast`。

`c_spawn("chester")` 在玩家脚点生成一只普通切斯特，参数为 prefab ID。只有世界形态，`c_give("chester")` 会被拒绝。切斯特使用原版四向 bank，以 `idle_loop` 反复进入 idle；容器开合、睡醒、受击以及满月变形由状态图推进。满月时在九个槽位各放同种变形材料，蓝宝石变为雪地切斯特，噩梦燃料变为暗影切斯特。暗影形态通过世界的 `shadow_container` 存放物品。四种原版皮肤用各形态对应的符号，`c_save()` 保存 ID、位置、皮肤、生命、形态和容器内容。调试生成的切斯特可通过 follower 组件接上领队。默认地表存档含一只切斯特，洞穴含零只，两侧各有一份暗影储物空间。见 [Chester 原版录制和移植核对](../../tools/lua-extractor/chester-port.md)。

`c_spawn("magician_chest")` 在玩家前方生成魔术师箱子。只有世界建筑形态，`c_give("magician_chest")` 会被拒绝。打开任意魔术师箱子或暗影切斯特都可使用当前分片的同一组 12 格。箱子被敲击时关闭，敲毁时掉落配方材料并播放木制坍塌特效。烧毁后不能再打开。`c_save()` 保留箱子的位置、皮肤、烧毁状态和月雹积层，储物内容随 `shadow_container` 保存。原版配方需要 `shadowmagic` 标签。见 [Lua 录制和移植核对](../../tools/lua-extractor/magician-chest-port.md)。

`c_spawn("hutch")` 在玩家脚点生成普通哈奇，`c_give("hutch")` 会被拒绝。九格储物容器内有荧光果就点亮诱饵。荧光果加带 `pointy` 标签的物品（如玻璃刀）可变为 FUGU 并消耗该物品的耐久反伤，荧光果加独奏乐器可变为 MUSIC、播放音乐、消耗乐器燃料并生成三个地面辉光。容器打开时先处理电池效果，关上后再判定形态。两种材料都满足时优先 FUGU。`c_give("onemanband")` 可取得独奏乐器的地面与储物形态。`c_save()` 保存哈奇的 ID、位置、皮肤、生命、非默认形态及逐格物品。默认 Master 为零只，Caves 为一只。

`c_spawn("stagehand")` 在玩家脚点生成舞台之手，语法为 `c_spawn("stagehand")`，不需要额外参数。`c_give("stagehand")` 会被拒绝。它从四向、非循环的躲藏动画开始，夜间按 Lua 寻找灯火，受锤时播放对应姿势的动画。燃烧时 `campfirefire` 跟随 `swap_fire`，熄灭按状态图帧点处理。`c_save()` 保留 ID、变换、已有皮肤和月雹积层；锤击计数在读回时重置。当前项目尚无 `endtable_blueprint` 实体和主动月雹天气，蓝图掉落请求没有对应实体，存档中的积层可显示并随游戏时间消退。

`c_spawn("grassgekko")` 在玩家脚点生成草壁虎，无额外参数；`c_give("grassgekko")` 会被拒绝。草壁虎由 `grassgekko.ts` 按 `generated/grassgekko.schema.ts` 组装：`grassgecko.zip` 的 bank `grassgecko`，build `grassgecko` 与冰冻用的 `frozen.zip`，四向，从 `idle_loop` 开始。`SGgrassgekko` 驱动动画，冰冻、睡眠、受击、触电、死亡等共用状态来自 `stategraphs/src/commonstates.ts`。`grassgekkobrain` 先检查恐慌和电栅栏，再远离 7 码内带 `scarytoprey` 的实体和玩家（12 码外停止），否则在 `herd` 位置附近游荡。第一次逃跑时进入 `scare`，第 4 帧掉一份 `cutgrass` 作尾巴，同时启动 960 秒的 `growTail` 计时；尾巴图层在离开该状态时隐藏。计时结束后，下一次进入 `idle` 会转入 `regrow_tail` 并重新显示尾巴。附近没有玩家、没有战斗目标、不下雨且不在忙碌状态时会小睡（不分昼夜），下雨或睡够时醒来；小睡间隔和时长按 Lua 随机抽取。`c_save()` 保存 ID、位置、`health`、`knownlocations.herd`，以及进行中的 `timer.growTail`（剩余时间、暂停状态、初始时长）。读回时，若有 `growTail` 计时则视为没有尾巴并隐藏尾巴图层。默认 `Cluster_1` 地表有 85 只，洞穴没有。未接入：草丛变壁虎、`DynamicShadow`、落水与虚空状态、尸体状态、触电特效、脚步声以及角色燃烧特效。燃烧时自身的 `propagator` 每 0.5 秒造成 `heatoutput * 0.5` 点火焰伤害，乘以植物生物的 `fire_damage_scale` 1.25。

`c_spawn("mandrake_active")` 在玩家脚点生成活曼德拉草，无额外参数；`c_give("mandrake_active")` 会被拒绝。它由 `mandrake_active.ts` 按 `generated/mandrake_active.schema.ts` 组装：`mandrake.zip` 的 bank 与 build `mandrake` 和冰冻用的 `frozen.zip`，四向，从 `idle_loop` 开始。`SGMandrake` 驱动 `idle`、`picked`、`plant`、`ground`、`hit`、`death` 及共用的行走、冰冻、触电状态；`mandrakebrain` 先检查恐慌和电栅栏，再跟随领队（2～8 码）、面向领队，否则游荡。没有领队时每秒在 5 码内找最近的活着的玩家作领队，开始跟随后停止寻找、停止跟随后恢复。被采摘（`onpicked`）后进入 `picked` 并立即找领队，0.87 秒后若是白天则死亡；每天开始时尝试重新种下（`mandrake_planted` 未移植，所以只在燃烧或冰冻重试超过 5 次后按白天检查死亡）。死亡动画结束时在原地生成生曼德拉草并保持死亡动画的最后一帧（`AnimState:SetTime` 移植为 `SetPercent("death", 1)`）。燃烧中死亡时第 21 帧熄火并移除自身（`cookedmandrake` 未移植，不生成熟曼德拉草也不催眠）。`c_save()` 保存 ID、位置和 `health`；默认 `Cluster_1` 的地表与洞穴都没有活曼德拉草。未接入：`DynamicShadow`、角色燃烧特效和触电特效。

`c_spawn("mandrake")` 在玩家脚点生成生曼德拉草（地面动画 `object`），`c_give("mandrake", count)` 给出最多 40 个的堆叠。它可食用（`VEGGIE`，生命 60，饥饿 75），可交易，放入物品栏时播放 `object`。吃下后，吃的人播放 `dontstarve/creatures/mandrake/death`，0.5 秒后让 15 码内的目标入睡：玩家收到 `yawn`（不开 PVP 时只影响吃的人自己），有 `sleeper` 的生物 `AddSleepiness(7, 10 + random)`，冰冻的跳过，其余带 `sleeper` 标签的收到 `knockedout`。`c_save()` 保留位置、ID 和堆叠数。未接入：`cookable`（产物 `cookedmandrake` 未移植），以及 `pinnable`、`fossilizable`、骑乘和 `grogginess` 的分支；`yawn` 与 `knockedout` 目前没有状态图响应。

`c_spawn("fruitdragon")` 在玩家脚点生成沙拉蝾螈
`c_spawn("fruitdragon")` 在玩家脚点生成沙拉蝾螈，无额外参数；`c_give("fruitdragon")` 会被拒绝。沙拉蝾螈由 `fruitdragon.ts` 按 `generated/fruitdragon.schema.ts` 组装（从 `prefabs/fruitdragon.lua` 的 prefab scaffold 移植）：`fruit_dragon.zip` 的 bank `fruit_dragon`，build `fruit_dragon_build`、成熟后的 `fruit_dragon_ripe_build` 与冰冻用的 `frozen.zip`，四向，从 `idle_loop` 开始；成熟时换 build 并把攻击力从 30 提到 50。`SGfruitdragon` 驱动动画，行走、奔跑、受击、死亡、睡眠、冰冻、触电等共用状态来自 `stategraphs/src/commonstates.ts`。`fruitdragonbrain` 先检查恐慌和电栅栏；输掉挑战后逃离其他沙拉蝾螈；有战斗目标时追打（12 码内）；有家（`entitytracker.home`，附近放热且不是怪物的 `HASHEATER` 实体，每 3 秒按 Lua `FindNewHome` 重选）时，家可被拿起就跟随，否则在家附近游荡，夜间靠得更近；没有家时随意游荡。有家的沙拉蝾螈会挑战 6 码内没有恐慌、没有目标的其他沙拉蝾螈：`challenge_attack` 循环 2～4 次不造成伤害，按 `CHALLENGE_WIN_CHANCE` 决出胜负，输家恐慌 6 秒、忘记家并推送 `lostfruitdragonchallenge`。成熟且 `fire_cd` 计时结束时用 `attack_fire`：第 16 帧点亮自身光源，第 20 帧对 3 码内（加对方物理半径）有生命或可点燃的实体造成 25 点火焰伤害（`Health:DoFireDamage`）并点燃无燃料的可燃物，第 37 帧熄灭，6 秒冷却。夜间在家附近小睡：入睡时转为未成熟，睡眠中每秒回复 5 点生命，醒来后重新成熟。`c_save()` 保存 ID、位置、`health`、`_is_ripe`、进行中的 `timer.panicing` / `timer.fire_cd` 和 `entitytracker.home`；读回时按 `_is_ripe` 恢复 build。默认 `Cluster_1` 地表有 14 只，洞穴没有。未接入：落水（`drownable`）与虚空状态、`DynamicShadow`、`GOHOME` 动作、脚步声、尸体状态和调试字符串。

`c_spawn("crawlinghorror")`、`c_spawn("terrorbeak")` 在玩家脚点生成暗影生物（爬行恐惧、尖嘴暗影），无额外参数；`c_give` 会被拒绝。两者由 `shadowcreature.ts` 按 `generated/crawlinghorror.schema.ts`（`prefabs/shadowcreature.lua` 的 `MakeShadowCreature`）组装：`shadow_insanity1_basic.zip` / `shadow_insanity2_basic.zip`，四向，半透明（`SetMultColour(1, 1, 1, .5)`），从 `appear` 状态出现。`SGshadowcreature` 驱动动画；`shadowcreaturebrain` 用 `ChaseAndAttack` 追打战斗目标，目标带 `shadowdominance` 标签时改为骚扰（跟随、战吼、在目标附近游荡）。每 3 秒重选目标：20 码内理智崩溃（`IsCrazy`）且不是鬼魂的玩家，半程内带暗影支配的玩家优先。被打后把仇恨共享给 30 码内 1 只暗影生物，并通过 `shadowsubmissive` 让攻击者失去 `shadowdominance` 12 秒。目标恢复理智 2.5 秒、6 秒内没打它、5 秒内没尝试攻击时脱战。死亡时按 `shadow_creature` 掉落表掉噩梦燃料（1 个必掉，1 个 50%），击杀者回复理智（爬行恐惧 15、尖嘴暗影 33）；被理智崩溃的 NPC 杀死时只掉 1 个。理智崩溃的玩家附近、且它有目标时，受到 `-SANITYAURA_LARGE` 的理智光环。`persists = false`，`c_save()` 不保存它们。未移植：`shadowcreaturespawner`（按理智自动生成）、`transparentonsanity`（按观察者理智改变透明度）、宝库相关的索敌和掉落、尖嘴暗影跟到海上换成 `oceanhorror`。

`c_spawn("wood_chair")` 在玩家前方生成木椅（`furniture_chairs.lua` 的 `AddChair`），无额外参数，不支持 `c_give`。椅子用 `anim/wood_chair.zip` 的 bank `wood_chair` 和 `anim/wood_chair_chair.zip` 的 build，按 Lua 不循环 `idle`、`SetFinalOffset(-1)`、隐藏 `back_over` 图层，四向朝向；同时生成不入档的 FX 子实体 `wood_chair_back`（同一 bank／build，`SetFinalOffset(3)`，隐藏 `parts` 图层）。标签 `blocker`、`structure`、`faced_chair`、`rotatableobject`、`inspectable`、`cansit`、`canlight`、`HAMMER_workable`，半径 0.25 的障碍碰撞。锤子一击播放 `wood` 坍塌效果、按配方掉落后移除；受击时椅子与靠背播 `hit` 后回到 `idle`；建造（`onbuilt`）播 `place` 后回到 `idle`；可燃，烧毁后椅子循环 `burnt`、靠背播一次 `burnt` 并移除 `sittable`。皮肤 `wood_chair_cawnival`、`_fantasy`、`_hallowed`、`_handmade`、`_rose`、`_western`：椅子整体换 build，靠背只换 `chair01_parts` 符号。`c_save()` 保存 ID、位置、`building.burnt`、`savedrotation.rotation` 和皮肤；默认 `Cluster_1/Master.json` 含 1 把（朝向 -75°）。未接入：坐下（SIT 动作与坐者状态图，`sittable` 没有占用者）、建造音效 `repair_stonefurniture`、`CHEVO_makechair` 世界事件、放置器的四向朝向与固定镜头偏移、建造时按放置朝向写入旋转。

`c_spawn("rabbit")` 在玩家前方生成兔子，`c_give("rabbit", count)` 向物品栏放入兔子（每只占一格），均无其他参数。兔子由 `rabbit.ts` 按 `generated/rabbit.schema.ts` 组装：`ds_rabbit_basic.zip` 的 bank `rabbit`，build 秋春夏为 `rabbit_build`，冬季醒着时立即、季节切换时延迟 0～0.5 秒换成 `rabbit_winter_build`（同时换物品图标与叫声），四向，`SGrabbit`（`idle`／`look`／`hop`／`run`／`eat`／`hit`／`stunned`／`trapped`／`death`、睡眠与冰冻状态）驱动动画，`rabbitbrain` 远离带 `scarytoprey` 的实体、吃附近可通行地面的 VEGGIE 诱饵（`bait`）并在 `home` 周围游荡。进食先缓冲 `EAT`，由 `SGrabbit` 的 `eat` 超时回调结算，保留预备、循环和收尾 clip。受击推 `gohome` 给 30 码内最多 5 只兔子；死亡掉 `smallmeat` 并在 2 秒后消散；被丢下进入 `stunned`，这期间可拾取。持有时按 2400 秒饿死并换成掉落物。`c_save()` 保存 ID、位置或槽位、`health`、`perishable` 与 `knownlocations`。默认 `Cluster_1` 的地表含 128 只、洞穴含 13 只。兔子带 `cookable`：烹饪者理智处于 insanity 模式且不高于 `BEARDLING_SANITY`（带 `dappereffects` 时为 `DAPPER_BEARDLING_SANITY`）时，产物为 `cookedmonstermeat` 并播放胡须兔受击声，否则为 `cookedsmallmeat`；`health.murdersound` 与 `incineratesound` 按同一条件在胡须兔与兔子自己的叫声之间选择，焚化炉焚烧兔子时播放。兔子可以拿到火上烹饪（COOK，烹饪活物时向玩家推送 `murdered`），MURDER 动作尚未接入，所以游戏内暂时无法谋杀兔子。未接入：兔人（`shadow_trap`、疯狂视角的 `beard_monster` 外观与图标、对应掉落和理智光环）、`drownable`、`rabbitcorpse`、触电与坠落状态、`sleeper.watchlight`、`DynamicShadow`、`rabbithole`（因此没有 `homeseeker`，`gohome` 无效）。

`c_spawn("canary")` 在玩家前方生成金丝雀，`c_give("canary", count)` 向物品栏放入金丝雀（每只占一格），均无其他参数。金丝雀由 `birds.ts` 的 `BirdInstance` 按 `generated/canary.schema.ts` 组装：`crow.zip` 的 bank `crow`、build `canary_build`，两向（`SetTwoFaced`：按旋转与镜头朝向取左右，左侧镜像），`SGbird`（`glide`／`idle`／`switch`／`peck`／`hop`／`caw`／`flyaway`／`hit`／`fall`／`stunned`／`trapped`／`distress`／`death`、睡眠与冰冻状态）驱动动画。生成或读档后从 `glide` 开始，在地面高度第一帧就播 `land` 落地并接循环 `idle`；`idle` 超时按随机数换向、啄食、跳动、鸣叫或飞走。`birdbrain` 每 0.25 秒检查：夜晚、受火伤害（未在燃烧）、5 码内有 `player`／`monster`／`scarytoprey`，或收到 `threatnear`／`gohome`／作祟恐慌时推 `flyaway`；`flyaway` 起飞后 2 秒移除。受击播 `hit` 后飞走，并推 `gohome` 给 30 码内最多 6 只其他鸟；死亡按随机掉落（`feather_canary` 权重 0.1、`smallmeat` 权重 1，抽一次），2 秒后消散。拾取时回到 `idle`，被丢下进入 `stunned`（6±2 秒，可拾取）后飞走。持有或在鸟笼里时按 2400 秒饿死。`c_save()` 保存 ID、位置或槽位、`health` 与 `perishable`；默认 `Cluster_1` 的地表与洞穴都没有金丝雀。未接入：`birdspawner`（自然生成、从高空 `delay_glide` 落下）、`periodicspawner` 的掉种子（`SpawnPrefabChooser` 需要玩家年龄与幸运值，起飞时只掷骰不生成）、`halloweenmoonmutable` 与月亮变异、洞穴 `toadstoolspawner` 的毒气（`gaslevel`、`birdpoisoned`）、`sleeper.watchlight`、`DynamicShadow`、陷阱的 `settrapsymbols`、触电与尸体状态。`crow`、`robin`、`robin_winter` 仍只有物品形态。

`c_spawn("rabbithouse")` 在玩家前方生成兔屋（`rabbithouse.lua` 的 `fn`），无额外参数；`c_give("rabbithouse")` 被拒绝。兔屋用 `anim/rabbit_house.zip` 的 bank `rabbithouse`／build `rabbit_house`，按 Lua 循环 `idle`，`snow.zip` 的积雪符号（`snow` 图层随世界积雪显示），半径 1 的障碍碰撞，小地图 `rabbit_house.png`。标签 `blocker`、`cavedweller`、`structure`、`SnowCovered`、`inspectable`、`canlight`、`HAMMER_workable`。锤子受击播 `hit` 后回到循环 `idle`，4 次后按配方掉落、播 `wood` 的 `collapse_big` 并移除；建造（`onbuilt`）播 `place` 后回到 `idle`；可燃（medium 燃烧、large 传播），烧毁后循环 `burnt`。积雪的月雹堆积按 large 数量（4 次工作、3 个月光玻璃）。`spawner` 按 Lua 配置 `bunnyman`、480 秒并取消首次生成，但 `bunnyman` 未移植，兔屋始终是空的。皮肤 `rabbithouse_carrat`、`rabbithouse_hallowed`、`rabbithouse_yule` 整体换 build；`rabbithouse_yule` 另生成不入档的子实体 `rabbithouse_yule_glow_fx`（bank `rabbithouse_glowfx` 在该皮肤的 archive 里，build `rabbit_house`，循环 `idle`，`SetLightOverride(0.7)`，`glow` 符号取自皮肤 build，画在兔屋前方），受击时同样播 `hit` 后回到 `idle`，烧毁时移除。`c_save()` 保存 ID、位置、`building.burnt` 和皮肤；默认 `Cluster_1/Caves.json` 含 52 个。未接入：兔人（`spawner` 的子实体、`onvacate`、洞穴白天结束与酸雨时放出兔人、点燃／锤毁时放出兔人、`getstatus` 的 `FULL`）、`WorldSettings_Spawner_SpawnDelay` 的外部计时（`worldsettingstimer` 只有签名）、`OnPreLoad` 的旧存档迁移、建造音效 `rabbit_hutch_craft`。

`c_spawn("sewing_mannequin")` 在玩家前方生成假人（`sewing_mannequin.lua` 的 `fn`），无额外参数；`c_give("sewing_mannequin")` 被拒绝（配方带 `placer` 的世界建筑都不能放入物品栏）。假人用 `anim/sewing_mannequin.zip` 的同名 bank／build，按 Lua 不循环 `idle`、隐藏 `ARM_carry` 和 `LANTERN_OVERLAY` 图层，四向朝向，无碰撞，`SetDeploySmartRadius(0.75)`，小地图 `sewing_mannequin.png`。标签 `structure`、`equipmentmodel`、`rotatableobject`、`stageactor`、`inspectable`、`trader`、`alltrader`、`inactive`、`quickactivation`、`canlight`、`HAMMER_workable`。它的 `inventory`（`maxslots` 0）只有装备槽：拿着手、头或身体装备左键点它是 `GIVE`（`trader` 收下后由 `on_get_item` 换下原装备并穿上）；`ACTIVATE`（“互换衣服”）与玩家互换三个槽的装备，成功时播 `swap` 后回到 `idle`，5 帧内不再可激活。穿上的装备与玩家身上一样画在假人自己的 AnimState 上。锤子受击播 `hit` 后回到 `idle` 并掉落全部装备，6 次后按配方掉落、播 `wood` 坍塌效果并移除；建造（`onbuilt`）播 `place` 后回到 `idle`；可燃（medium），烧毁后循环 `burnt`、移除 `trader`／`activatable` 并掉落装备。皮肤 `sewing_mannequin_an` 整体换 build。`c_save()` 保存 ID、位置、`building.burnt`、`savedrotation.rotation`、`inventory.equip`（按 `hands`／`head`／`body`）和皮肤；默认 `Cluster_1/Master.json` 含 2 个（分别戴 `mask_dollhat`、`skeletonhat`，后者朝向 -77.5°）。未接入：`stageactor`（舞台剧表演与其 `acting` 事件来源）、`talker` 的说话来源、`colouradder`／`bloomer`、`DynamicShadow`、`stageplay_set/mannequin/*` 音效、`ACTIVATE` 失败时的 `MANNEQUIN_EQUIPSWAPFAILED` 台词、放置器的固定镜头偏移。

矮星音频随场景启动时的 `PrewarmSounds()` 一起解码：出现时播放 `dontstarve/common/staff_star_create`，
每颗矮星独立循环 `dontstarve/common/staff_star_LP`，消失动画结束时停止；
移除及 `dispose()` 会停止并断开所属矮星的音源。休眠不停声，由距离衰减静音；读档与 Lua 一样重新执行 `fn()`，出现声和 `appear` 也会重播。
音频由 vgmstream 从 `sound/common.fsb` 的流 273（`staff_star_create`）和
274（`staff_star_fireLP`）提取，保留源 bank 的目录，导出为 `sound/common.fsb-273.wav`、
`sound/common.fsb-274.wav`；声音在用户交互后启用。提取方法见 [sound](docs/sound.md)。

通用音频 API 由 `@dontstarve-web/prefab/sound` 提供，直接调用 `PlaySound('事件路径')`；场景声音调度器由 `@dontstarve-web/sound` 提供。
位置参数统一使用现有地面 `THREE.Vector3`：`PlaySound(path, position?, offsetSeconds?)` 和 `inverseSquareAttenuation(position, listenerPosition, referenceDistance?, maxDistance?)`。场景持有 `SoundPresentationScheduler`，直接订阅已有的 `playerpositions` signal，统一更新监听器；瀑布 prefab 只注册池的位置、半径和大小，调度器按源 Lua 每 5 帧选择最近的 3 个池并处理音量过渡。声源保留位置引用；衰减通过 `distanceToSquared()` 计算平方距离，避免开方、拆分 XZ 坐标和每次更新创建临时向量。距离计算不修改传入的向量；省略声源位置仍以完整音量播放。
支持 `dontstarve/common/staff_star_create`、`dontstarve/common/staff_star_LP` 和
`dontstarve/wilson/use_gemstaff`（流 284，`sound/common.fsb-284.wav`），以及
`dontstarve/wilson/hit`（`sfx.fsb` 流 423 / 424，等权随机）和
`dontstarve/wilson/use_pick_rock`（`wilson.fsb` 流 124）。还支持冰箱开关声
`dontstarve/common/icebox_open` / `icebox_close`（`sfx.fsb` 流 383 / 382）及木箱开关声
`dontstarve/wilson/chest_open` / `chest_close`（`wilson.fsb` 流 15 / 14）。循环行为由事件映射
决定；返回句柄的 `stop()` 停止该次播放，`PreloadSounds(...paths)` 预加载指定事件的共享音频，
`PrewarmSounds()` 在场景启动时预加载声音表中全部事件的所有层与随机变体，等待下载和解码完成。
预热可在音频上下文暂停时完成，用户交互负责恢复播放；按需加载与预热共享同一份请求及解码缓存，失败音频允许后续重试。
prefab、装备回调和动作状态图只调用 `PlaySound()`；它们不预加载音效，也不等待音频准备。
`DisposeSounds()` 用于页面内显式结束游戏时停止全部声音并释放音频上下文；`pagehide` 不调用该清理。

锤子与两种鹤嘴锄在共享 `pickaxe_loop` 第 7 帧分别调用
`PlaySound('dontstarve/wilson/hit')` 和 `PlaySound('dontstarve/wilson/use_pick_rock')`。
每次挥击只触发一次；命中前取消动作不会播放声音。这里只提供动作声音及受击反馈。

当前实现手持、施法动作、临时施法照明和矮星局部照明；尚未接入魔杖耐久、
理智消耗、矮星加热／引燃、独立施法特效和 Bloom 后处理。热的矮星挂有 `cooker`，可在上面烹饪生食。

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
第 16 帧移除特效；不保存临时特效。当前渲染器不提供原版 Bloom 后处理。
声音经共享 `PlaySound()` 播放：开始时 `dontstarve/wilson/attack_weapon`，提交时
`dontstarve/common/together/reskin_tool`，幽灵画笔改用 `terraria1/skins/spectrepaintbrush`。
FEV 和音频索引见 `docs/vgmstream-cli-guide.md`。

建筑的换肤目标（`MakeBuildingTargets` 登记的 `reskinTarget`）保留实体根节点、开关状态和容器引用；
地面物品保留数量、实体 ID 和真实落点，拾回时携带新皮肤。换肤后的皮肤进入现有
存档字段；取消、目标移除或资源加载失败不会提交变化。场景退出调用控制器和
特效的 `dispose()`，并用 `DisposeSounds()` 释放共享声音。

## 梦魇循环调试命令

- `TheWorld:PushEvent("ms_setnightmarephase", "wild")`：设置梦魇阶段，第二个参数为 `calm`、`warn`、`wild` 或 `dawn`。
- `TheWorld:PushEvent("ms_nextnightmarephase")`：进入下一个阶段。

两条命令都只在洞穴有效，可用分号和其他命令连接；阶段锁定时不生效。阶段随 `c_save()` 保存。`atrium_statue` 与四种 `ruins_statue_*` 会跟着换外观：狂暴时播放 `_night` 动画，醒着的雕像在 0～2 秒内切换并带特效，远古雕像另有光照渐变。外观由阶段得出，不存档。可以先用 `c_spawn("ruins_statue_mage")` 或 `c_gonext("atrium_statue")` 找到雕像。

## 梦魇灯和裂缝

`nightmarelight`（`nightmarelight.ts`）、`fissure` 与 `fissure_lower`（`nightmarefissure.ts`）跟随梦魇阶段切换动画、光照和声音。梦魇灯的理智光环为 0／-10／-15／-10（平静／警告／狂暴／黎明）；裂缝只在非平静阶段挡路。三者都可以 `c_spawn("nightmarelight")`、`c_spawn("fissure")`、`c_spawn("fissure_lower")`，不能 `c_give`。梦魇灯有 1～2 个影怪名额：狂暴和黎明阶段开始放怪（每 30 秒左右一只，在灯外 1.5 码处），停止补充；平静阶段停止放怪，把在外面的影怪都杀掉（不掉落），再每 5 秒左右补回一个名额。放出的都是 `crawlingnightmare`：`SetRareChild`（35% 改放 `nightmarebeak` 或 `ruinsnightmare`）未移植。`c_save()` 保存 `childspawner` 的名额、在外面的影怪 ID 和放怪计时，读档后灯重新认领这些影怪；裂缝另存 `workable`（绝望石工作量）。裂缝的放怪、暗影奴仆战斗（绝望石堆、临时裂缝）和 `fissure_grottowar` 未移植，所以裂缝不会刷怪，也不能挖。

`c_spawn("crawlingnightmare")`、`c_spawn("nightmarebeak")` 在玩家脚点生成影怪（`nightmarecreature.ts`，按 `generated/crawlingnightmare.schema.ts` 组装），无额外参数，不能 `c_give`。外观、数值和声音与爬行恐惧、尖嘴暗影相同，共用 `SGshadowcreature`，但一直可见、对所有非鬼魂玩家都有敌意（不要求理智崩溃），没有理智奖励，理智光环固定为 `-SANITYAURA_LARGE`。`nightmarecreaturebrain` 追打目标；目标带 `shadowdominance` 时改为骚扰；没有目标时在 `home`（放出它的梦魇灯）附近游荡。被打时叫来 30 码内 1 只影怪。进入黎明阶段后，在黎明内随机时刻死亡，不掉落。死亡时按 `nightmare_creature` 表掉噩梦燃料（1 个必掉，1 个 50%）。它们会入档：`c_save()` 保存 ID、位置、`health` 和 `knownlocations.home`。未移植：`ruinsnightmare`（远古梦魇）。

