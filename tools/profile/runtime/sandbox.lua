return function(recorder, read_source, prefab_file, prefab_id, scenario, extra_requires, extra_stubs, prefab_files, declaration_source, graph_environment, replay_source, replay_animation_seconds, replay_world, read_action)
    local env = {
        __profileEnter = recorder.typeEntry, assert = assert, error = error, ipairs = ipairs, next = next, pairs = pairs,
        pcall = pcall, select = select, tonumber = tonumber, tostring = tostring, type = type,
        getmetatable = getmetatable, setmetatable = setmetatable, rawget = rawget, rawset = rawset,
        math = math, string = string, table = table, unpack = table.unpack,
        BRANCH = "release",
        IsConsole = function() return false end,
        -- game mode properties: the defaults, so the recording takes the normal branches (e.g. transplanting enabled).
        GetGameModeProperty = function() return false end,
        -- Record engine-provided action identity symbolically.
        ACTIONS = {
            HAMMER = { kind = "symbol", name = "ACTIONS.HAMMER" },
            CHOP = { kind = "symbol", name = "ACTIONS.CHOP" },
            DIG = { kind = "symbol", name = "ACTIONS.DIG" },
            MINE = { kind = "symbol", name = "ACTIONS.MINE" }, NET = { kind = "symbol", name = "ACTIONS.NET" }, -- bee.lua.
        },
        TheInventory = { HasSupportForOfflineSkins = function() return scenario.offlineSkins == true end },
        TheNet = { IsOnlineMode = function() return scenario.online == true end, IsDedicated = function() return scenario.dedicated == true end, GetServerGameMode = function() return scenario.gameMode or "survival" end, GetPVPEnabled = function() return scenario.pvp == true end, GetIsMasterSimulation = function() return scenario.master end, GetIsServer = function() return scenario.master end, GetIsClient = function() return not scenario.master end }, FindEntity = function() return nil end, net_tinybyte = function() return recorder.netVariable(0) end, net_bool = function() return recorder.netVariable(false) end, net_event = function() return recorder.netVariable() end, net_entity = function() return recorder.netVariable() end, net_float = function() return recorder.netVariable(0) end, net_ushortint = function() return recorder.netVariable(0) end, net_uint = function() return recorder.netVariable(0) end, net_hash = function() return recorder.netVariable(0) end, net_string = function() return recorder.netVariable("") end, net_bytearray = function() return recorder.netVariable({}) end, net_smallbytearray = function() return recorder.netVariable({}) end, net_ushortarray = function() return recorder.netVariable({}) end, ErodeAway = recorder.globalCall("ErodeAway"), LaunchAt = recorder.globalCall("LaunchAt"), FindPlayersInRangeSq = (function(call) local asked = 0 return function(...) call(...) asked = asked + 1 local found = {} for i = 1, (scenario.playersInRange or {})[asked] or 0 do found[i] = true end return found end end)(recorder.globalCall("FindPlayersInRangeSq")), FindWalkableOffset = (function(call) if scenario.walkablePoints then return function(...) call(...) local check = select(7, ...) for _, point in ipairs(check and scenario.walkablePoints or {}) do if check(recorder.argument(nil, "point:" .. table.concat(point, ","))) then return end end end end return scenario.walkableOffset and function(...) call(...) local o = scenario.walkableOffset return { x = o[1], y = o[2], z = o[3], Get = function(self) return self.x, self.y, self.z end } end or call end)(recorder.globalCall("FindWalkableOffset")), -- net_*: each engine netvar type's default. walkableOffset: the offset FindWalkableOffset finds, after recording the call. walkablePoints: the points its customcheckfn is asked about; playersInRange: how many players each FindPlayersInRangeSq call finds.
        ShakeAllCameras = recorder.shakeAllCameras, TheSim = { FindEntities = recorder.findEntities(scenario.findEntities), CountEntities = function() return 0 end, GetTickTime = function() return 1 / 30 end, FindFirstEntityWithTag = function(_, tag) for _, present in ipairs(scenario.worldTags or {}) do if present == tag then local listed = (scenario.worldTagComponents or {})[tag] if listed then local found = recorder.createEntity() found:AddTag(tag) for _, component in ipairs(listed) do found:AddComponent(component) end return found end return recorder.argument(nil, "tagged:" .. tag) end end return nil end }, -- worldTagComponents: the found entity is a recorded one with these components (fruitflyfruit OnInit).
        TheWorld = setmetatable({ ismastersim = scenario.master, has_ocean = scenario.hasOcean, components = recorder.worldComponents(scenario.worldComponents), state = scenario.state or { isfullmoon = scenario.fullMoon } }, { __index = { PushEvent = recorder.worldEvent, net = "TheWorld.net", Map = recorder.map, Pathfinder = { IsClear = function() return true end, AddWall = recorder.wall("AddWall"), RemoveWall = recorder.wall("RemoveWall") }, HasTag = function(_, tag) return tag == "cave" and scenario.cave == true end, cancrossbarriers_flying = true, CanFlyingCrossBarriers = function(world) return world.has_ocean or world.cancrossbarriers_flying end } }), -- forest.lua:745 / cave.lua:540 cancrossbarriers_flying, world.lua:395 CanFlyingCrossBarriers.
        CreateEntity = recorder.createEntity, PlayFootstep = recorder.globalCall("PlayFootstep"),
        SetSharedLootTable = recorder.setSharedLootTable,
        Asset = function(kind, path, parameter)
            return { type = kind, path = path, parameter = parameter }
        end,
        Prefab = function(name, fn, assets, dependencies)
            return { name = name, fn = fn, assets = assets, dependencies = dependencies }
        end,
    }
    local player_distance_sq, time = math.huge, 0
    env.GetTime = function() return time end
    env.IsAnyPlayerInRangeSq = recorder.playerRangeQuery(function() return player_distance_sq end)
    env._G = env; recorder.setEnvironment(env); if scenario.pocketDimensions then env.TheWorld.GetPocketDimensionContainer = function(_, name) return scenario.pocketDimensions[name] end end
    env.math.pow = function(base, exponent) return base ^ exponent end; env.math.clamp = function(value, minimum, maximum) return math.max(minimum, math.min(maximum, value)) end
    -- DST's Lua 5.1 converts random's numeric bounds to integers by truncating toward zero.
    local random = math.random
    local function truncate(value)
        return value < 0 and math.ceil(value) or math.floor(value)
    end
    env.math.random = function(...)
        local bounds = table.pack(...)
        for i = 1, bounds.n do bounds[i] = truncate(bounds[i]) end
        return random(table.unpack(bounds, 1, bounds.n))
    end
    local function load_source(file)
        return assert(load(read_source(file), "@" .. file, "t", env))
    end
    local loaded = {}
    env.require = function(name)
        if loaded[name] == nil then
            loaded[name] = true
            loaded[name] = load_source(name .. ".lua")() or true
        end
        return recorder.loadedModule(name, loaded[name])
    end
    -- A profile can stub a source module the prefab file requires at its top level but whose data the recording does not
    -- need (tentacle_pillar.lua's map/object_layout). The stub source is loaded in the sandbox env and cached as required.
    if scenario.uiStrings then env.STRINGS = { UI = { OPTIONS = {} } } end if scenario.stringTable then local data = assert(read_source("strings.lua"):match("STRINGS%." .. scenario.stringTable .. "%s*=%s*(%b{})")) env.STRINGS = { UI = scenario.uiStrings and { OPTIONS = {} } or nil, [scenario.stringTable] = assert(load("return " .. data, "@strings.lua", "t", {}))() } end;     if scenario.players then env.AllPlayers = recorder.players() end -- scenario.players: AllPlayers (recorder.players).
    for name, source in pairs(extra_stubs or {}) do
        loaded[name] = assert(load(source, "@stub:" .. name, "t", env))()
    end

    math.randomseed(scenario.seed)
    recorder.setSourceComponentLoader(env.require) env.net_shortint, env.net_byte, env.net_smallbyte = env.net_tinybyte, env.net_tinybyte, env.net_tinybyte; env.require("vector3") env.require("math2d") env.hash = function(name) return name end env.FindClosestQueenTorch = function() return nil end -- hash: the engine's, whose value only keys constants.lua's tables. prefabs/queen_torch.lua: nil while no torch stands.
    recorder.setVector3(env.Vector3)
    env.TheCamera = { GetRightVec = function() return env.Vector3(1, 0, 0) end }
    env.require("constants")
    -- constants.lua's default is whichever event the game build shipped in, so a scenario without one records none.
    env.WORLD_SPECIAL_EVENT = scenario.specialEvent or env.SPECIAL_EVENTS.NONE

    env.require("tuning")
    for name, value in pairs(scenario.tuningOverrides or {}) do env.TUNING[name] = value end
    env.require("standardcomponents")
    -- A profile's extra source modules (util.lua's shallowcopy, prefabutil.lua's MakePlacer) load after the defaults.
    for _, name in ipairs(extra_requires or {}) do
        env.require(name)
    end if scenario.sortedChoices then env.weighted_random_choice = recorder.sortedChoice env.c_sel = function() return nil end end
    -- SpawnPrefab of a prefab the same file or a profile's other prefab file (a skin's fx_prefab) returns runs its fn.
    local definitions, loaded_files = nil, {}
    recorder.setPrefabResolver(function(name)
        for _, file in ipairs({ prefab_file, table.unpack(prefab_files or {}) }) do
            local found = file == prefab_file and definitions or loaded_files[file] or table.pack(load_source(file)())
            loaded_files[file] = found
            for _, prefab in ipairs(found) do if prefab.name == name then return prefab.fn() end end
        end
        error("SpawnPrefab of a prefab outside " .. prefab_file .. ": " .. name)
    end)
    env.SpawnPrefab = recorder.spawnPrefab env.SpawnSaveRecord = recorder.spawnSaveRecord
    definitions = table.pack(load_source(prefab_file)())

    -- skinprefabs.lua's skins of the prefab, in file order. Each skin's init_fn runs on a freshly constructed entity, as
    -- the engine applies a skin after fn. Only the init_fn's operations are kept, with the children that construction
    -- spawned (by prefab and entity id), so the main recording is not changed.
    local function record_skins(prefab)
        env.CreatePrefabSkin = function(name, info)
            info.name = name
            return info
        end
        -- prefabskin.lua requires class.lua and prefabs.lua for its Prefab class; the sandbox's Prefab stands in.
        loaded["class"] = true
        loaded["prefabs"] = true
        env.require("prefabskin")
        local skin_prefabs = table.pack(load_source("prefabs/skinprefabs.lua")())
        local operations = recorder.operations
        local skins = {}
        for i = 1, skin_prefabs.n do
            local skin = skin_prefabs[i]
            if skin.base_prefab == prefab.name then
                local mark = #operations
                local inst = prefab.fn(); for _, step in ipairs(scenario.skinComponents or {}) do local component = inst.components[step[1]] component[step[2]](component, table.unpack(step, 3)) end
                local constructed = #operations
                recorder.initSkin(inst, skin, scenario.equip ~= nil or scenario.skinInventoryNames == true)
                local spawned, skin_operations = {}, {}
                for k = mark + 1, constructed do
                    local operation = operations[k]
                    if operation.target == "global" and operation.name == "SpawnPrefab" then
                        spawned[#spawned + 1] = { prefab = operation.args[1], entity = operation.args[2].entity }
                    end
                end
                for k = constructed + 1, #operations do
                    skin_operations[#skin_operations + 1] = operations[k]
                end
                for k = #operations, mark + 1, -1 do
                    operations[k] = nil
                end
                skins[#skins + 1] = {
                    name = skin.name, base = skin.type == "base" and { builds = skin.skins, rarity = skin.rarity, feetCuffSize = skin.feet_cuff_size, alternateForBody = skin.has_alternate_for_body, alternateForSkirt = skin.has_alternate_for_skirt, torsoTuckBuilds = skin.torso_tuck_builds } or nil, -- base: a character skin's build per skin mode, and what CreatePrefabSkin registers for its builds.
                    entity = recorder.entityId(inst),
                    spawned = spawned,
                    operations = skin_operations,
                }
            end
        end
        return skins
    end

    for i = 1, definitions.n do
        local prefab = definitions[i]
        if prefab.name == (scenario.prefab or prefab_id) then
            env.POPULATING = scenario.populating; local entity = prefab.fn() recorder.setPrefab(entity, prefab.name)
            for _, call in ipairs(scenario.instanceCalls or {}) do
                local name = call[1]
                entity[name](entity, table.unpack(call, 2))
            end
            -- inspectable.getstatus on the recorded entity, then on fresh entities of the same prefab, recording each
            -- returned status: a getstatus that hands out file-level state (atrium_rubble.lua's _storyprogress) shows
            -- its sequence.
            for i = 1, scenario.inspections or 0 do
                local target = i == 1 and entity or prefab.fn()
                local getstatus = target.components.inspectable.getstatus
                recorder.recordReturn(target, "components.inspectable", "getstatus", getstatus, getstatus(target))
            end
            if scenario.lunarHailWorkable then
                recorder.setLunarHailWorkable(true)
                env.UpdateLunarHailBuildup(entity)
                recorder.setLunarHailWorkable(false)
            end
            for _, delay in ipairs(scenario.runTasks or {}) do
                recorder.runTask(entity, delay)
            end
            for _, work in ipairs(scenario.workCallbacks or {}) do
                local worker = {
                    GetPosition = function() return env.Vector3(work.x, 0, 0) end,
                    HasTag = function(_, tag) return work.tag == tag end,
                }
                recorder.runWorkCallback(entity, work.setter, worker)
            end
            for _, delay in ipairs(scenario.runWorkTasks or {}) do
                recorder.runTask(entity, delay)
            end
            for _, step in ipairs(scenario.proximitySteps or {}) do
                player_distance_sq = step.distanceSq
                if step.event then
                    recorder.sendEvent(entity, step.event[1], env.TheWorld, step.event[2])
                else
                    recorder.runPeriodicTask(entity)
                end
                if step.runTask then
                    recorder.runNextTask(entity)
                end
            end
            local constants
            if scenario.constants then
                constants = {}
                for _, name in ipairs(scenario.constants) do
                    constants[name] = assert(env[name], name)
                end
            end local pending_unequip
            if scenario.equip then
                if scenario.equip.skin then
                    env.CreatePrefabSkin = function(name, info)
                        info.name = name
                        return info
                    end
                    loaded["class"] = true
                    loaded["prefabs"] = true
                    env.require("prefabskin")
                    local skins = table.pack(load_source("prefabs/skinprefabs.lua")())
                    for index = 1, skins.n do
                        local skin = skins[index]
                        if skin.name == scenario.equip.skin and skin.base_prefab == prefab.name then
                            recorder.initSkin(entity, skin, true)
                            break
                        end
                    end
                end
                local owner = env.CreateEntity() owner.components.inventory = { GetEquippedItem = function(_, slot) return slot == "head" and scenario.equip.hat and { prefab = scenario.equip.hat } or nil end } -- equip.hat: the owner's head item.
                owner.entity:AddAnimState()
                owner.entity:AddSoundEmitter() if scenario.equip.player then owner.isplayer = true owner.entity:AddDynamicShadow() owner.components.skinner = {} end -- equip.player: the wearer is a player, with the DynamicShadow and skinner player_common.lua gives it.
                if scenario.equip.holdsItem then recorder.setComponentField(entity, "inventoryitem", "owner", owner) end recorder.runItemCallback(entity, "SetOnEquip", owner) for _, event in ipairs(scenario.equip.ownerEvents or {}) do recorder.sendEvent(entity, event[1], owner, event[2]) end -- ownerEvents: [name, data] the owner pushes while it holds the item.
                if scenario.equip.deferUnequip then pending_unequip = owner else recorder.runItemCallback(entity, "SetOnUnequip", owner) end -- deferUnequip: the steps below run while it is still equipped.
            end
            if scenario.floating then
                -- Run the real floater constructor and methods, with inert network values.
                env.TheNet.GetIsMasterSimulation = function() return scenario.master end
                env.TheNet.IsDedicated = function() return scenario.dedicated == true end
                env.net_bool = function() return {} end
                env.net_float = env.net_bool
                env.Class = function(constructor)
                    local members = {}
                    return setmetatable(members, { __call = function(_, ...)
                        local instance = setmetatable({}, { __index = members })
                        constructor(instance, ...)
                        return instance
                    end })
                end
                local effects = table.pack(load_source("prefabs/float_fx.lua")())
                recorder.setPrefabResolver(function(name)
                    for i = 1, effects.n do
                        if effects[i].name == name then
                            return effects[i].fn()
                        end
                    end
                    error("Unknown floating effect: " .. name)
                end)
                loaded["util/pool"] = true env.EntityPool = function(create) return { Get = function() return create() end } end local Floater = env.require("components/floater") -- util/pool.lua: Get makes an entity while the pool is empty.
                recorder.runFloater(entity, Floater(entity))
            end
            -- Ordered steps for a prefab whose callbacks depend on each other's state. Each step has one of: `call`, an
            -- instance function and its arguments; `component`, a component method and its arguments; `watch`, a world
            -- state and its new value; `work`, a workable callback and the work left; `periodic`; `task`, the newest
            -- one-shot task; `populating`; `returns`, a component field function whose result is
            -- recorded (`reader` adds a viewer); `event`, a listener and its data; `save`, OnSave's recorded data.
            -- scenario.spawnStubs: recorder.spawnPrefab answers them before the prefab resolver.
            for _, step in ipairs(scenario.steps or {}) do
                local entity = step.on and recorder.spawnedEntity(step.on) or entity time = step.time or time if step.worldReturns then recorder.setWorldReturns(step.worldReturns) end -- worldReturns: new answers of scenario.worldReturns methods.
                local step_random = math.random if step.random then math.random = function(...) if select("#", ...) > 0 then return step_random(...) end return step.random end end if step.call then
                    local callback = entity[step.call[1]]
                    local call_args = table.pack(table.unpack(step.call, 2))
                    for i = 1, call_args.n do call_args[i] = recorder.argument(entity, call_args[i]) end
                    local called = table.pack(callback(entity, table.unpack(call_args, 1, call_args.n))) if step.capture then recorder.recordReturn(entity, "inst", step.call[1], callback, table.unpack(called, 1, called.n)) end -- capture: what the instance function returned (shadowthrall_horns.lua DisplayNameFn).
                    if step.observeArgument then
                        recorder.recordReturn(entity, "inst", step.call[1], callback, call_args[step.observeArgument])
                    end
                elseif step.fly then recorder.fly(entity, step.fly, env.FRAMES) elseif step.contents then scenario.containerItems = step.contents elseif step.registeredCallback then local callback_args = {} for i, value in ipairs(step.args or {}) do callback_args[i] = recorder.argument(entity, value) end recorder.runItemCallback(entity, step.registeredCallback, table.unpack(callback_args)) elseif step.component then
                    local component = entity.components[step.component[1]]
                    local method = component[step.component[2]]; local component_args = table.pack(table.unpack(step.component, 3)) for i = 1, component_args.n do component_args[i] = recorder.argument(entity, component_args[i]) end if step.capture then recorder.recordReturn(entity, "components." .. step.component[1], step.component[2], method, method(component, table.unpack(component_args, 1, component_args.n))) else method(component, table.unpack(component_args, 1, component_args.n)) end -- component: [component, method, ...args], an argument resolved by name as a call step's (`doer`, `catcher`).
                elseif step.watch then
                    env.TheWorld.state[step.watch[1]] = step.watch[2]
                    recorder.runWorldWatcher(entity, step.watch[1], step.watch[2])
                elseif step.work then
                    local worker = step.worker and recorder.argument(entity, step.worker) or {
                        components = step.locomotor and { locomotor = {} } or {},
                        GetPosition = function() return env.Vector3(1, 0, 0) end,
                    }
                    recorder.runWorkCallback(entity, step.work[1], worker, step.work[2], step.work[3])
                elseif step.periodic then
                    recorder.runPeriodicTask(entity)
                elseif step.task then
                    recorder.runNextTask(entity)
                elseif step.doerTask then
                    recorder.runDoerTask()
                elseif step.spawnedTask then recorder.runSpawnedTask(step.spawnedTask)
                elseif step.spawnedPeriodic then recorder.runSpawnedPeriodicTask(step.spawnedPeriodic)
                elseif step.taskAt then
                    -- `taskAt`: the one-shot task started with that delay.
                    if type(step.taskAt) == "table" then
                        recorder.runTask(entity, table.unpack(step.taskAt))
                    else
                        recorder.runTask(entity, step.taskAt)
                    end
                elseif step.populating ~= nil then
                    env.POPULATING = step.populating
                elseif step.returns then
                    local name, field = step.returns[1], step.returns[2]
                    local callback = entity.components[name][field]
                    local viewer = step.reader ~= nil and {
                        components = { inventory = { EquipHasTag = function() return step.reader end } },
                    } or nil
                    recorder.recordReturn(entity, "components." .. name, field, callback, callback(entity, viewer))
                elseif step.run then
                    -- `run`: a component, its setter and the arguments of the callback it took; `random` fixes math.random.
                    local callback, value = recorder.runComponentCallback(entity, table.unpack(step.run))
                    recorder.recordReturn(entity, "components." .. step.run[1], step.run[2], callback, value)
                elseif step.observer then
                    -- `observer`: sanityaura.aurafn for an observer `near` the entity or not.
                    local observer = { IsNear = function(_, _, distance) recorder.observed(entity, distance) return step.observer == "near" end }
                    local callback = entity.components.sanityaura.aurafn
                    recorder.recordReturn(entity, "components.sanityaura", "aurafn", callback, callback(entity, observer))
                elseif step.field then
                    -- `field`: a component field's callback and its arguments.
                    local component, callback = table.unpack(step.field)
                    recorder.recordReturn(entity, "components." .. component, callback, recorder.runComponentField(entity, table.unpack(step.field)))
                elseif step.currentAnimation then recorder.setCurrentAnimation(entity, step.currentAnimation) elseif step.fixture then assert(load(step.fixture, "@fixture", "t", env))(entity, function(value) return recorder.argument(entity, value) end) elseif step.childrenOutside then recorder.setChildrenOutside(entity, step.childrenOutside) elseif step.set then -- currentAnimation: the clip a queue has reached; childrenOutside: one component list per child.
                    recorder.setComponentField(entity, table.unpack(step.set))
                elseif step.position then
                    -- `position`: where the entity stands from here on.
                    recorder.setPosition(step.position)
                elseif step.occupied ~= nil then
                    recorder.setOccupied(step.occupied)
                elseif step.event then
                    local data = step.event[2]
                    if type(data) == "table" then
                        for key, value in pairs(data) do data[key] = recorder.argument(entity, value) end
                    end -- A step's `on`: the last SpawnPrefab child of that name is the entity the step runs on.
                    recorder.sendEvent(entity, step.event[1], step.world and env.TheWorld or entity, data)
                elseif step.save then
                    local data = {}
                    entity.OnSave(entity, data)
                    recorder.recordReturn(entity, "inst", "OnSave", entity.OnSave, data)
                else
                    error("unknown step")
                end
                math.random = step_random
            end if pending_unequip then recorder.runItemCallback(entity, "SetOnUnequip", pending_unequip) end
            for _, attack in ipairs(scenario.attacks or {}) do
                local target = attack.valid ~= nil and {
                    IsValid = function() return attack.valid end,
                    HasAnyTag = function(_, tags)
                        for _, tag in ipairs(tags) do
                            if attack.tag == tag then return true end
                        end
                        return false
                    end,
                } or nil
                recorder.runItemCallback(entity, "SetOnAttack", nil, target)
            end
            local tuning
            if scenario.tuning then
                tuning = {}
                for _, name in ipairs(scenario.tuning) do
                    tuning[name] = assert(env.TUNING[name], name)
                end
            end
            local skins = scenario.skins and record_skins(prefab) or nil
            -- A scenario's childSkins: the skins of a child prefab from the profile's other prefab files (boat.lua's
            -- walkingplank, which the boat kit and hull:LoadPostPass reskin), recorded as the prefab's own are.
            local child_skins
            for _, name in ipairs(scenario.childSkins or {}) do
                local child
                for _, file in ipairs(prefab_files or {}) do
                    loaded_files[file] = loaded_files[file] or table.pack(load_source(file)())
                    for _, candidate in ipairs(loaded_files[file]) do
                        if candidate.name == name then child = candidate end
                    end
                end
                child_skins = child_skins or {}
                child_skins[name] = record_skins(assert(child, "childSkins prefab not found: " .. name))
            end
            local graphs = scenario.declarations and assert(load(declaration_source, "@stategraph-declarations.lua"))()(
                env, recorder.operations, graph_environment
            ) or nil
            local replay = scenario.replay and assert(load(replay_source, "@replay.lua"))()(
                env, recorder, entity, scenario, prefab_file, graph_environment, replay_animation_seconds, replay_world, read_action
            ) or nil if scenario.explore then recorder.explore(entity) end -- explore: the type run calls functions no step reached (runtime/types.lua), after the declarations and replay.
            return {
                entity = recorder.entityId(entity),
                assets = scenario.sortAssets and (function() local sorted = { table.unpack(prefab.assets) } table.sort(sorted, function(a, b) return a.type .. a.path < b.type .. b.path end) return sorted end)() or prefab.assets, -- sortAssets: cookpot.lua adds the recipes' builds in pairs() order.
                prefabDependencies = scenario.sortDependencies and (function() local sorted = { table.unpack(prefab.dependencies) }; table.sort(sorted); return sorted end)() or prefab.dependencies, -- pairs() order varies between runs.
                operations = recorder.operations,
                skins = skins,
                childSkins = child_skins,
                tuning = tuning,
                constants = constants,
                stategraphs = graphs,
                replay = replay,
            }
        end
    end
    error("prefab not found: " .. prefab_id)
end
