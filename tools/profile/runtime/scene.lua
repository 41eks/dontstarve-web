-- A scene: several entities built by their own prefab files over the original EntityScript, components, replicas,
-- scheduler, stategraphs and brains. Only what the engine provides (entity, Transform, AnimState, net variables, TheSim) stands in.
-- `scene` is the profile's declaration, `clips` the frames and rate of each clip by bank.
return function(scene, read_source, clips)
    local env, operations, ids, entities = {}, {}, {}, {}
    -- The lines that ran and the functions entered (by linedefined) of every Lua source, from the first module on.
    local coverage = {}
    local function cover(event, line)
        local info = debug.getinfo(2, "S")
        local covered = coverage[info.source]
        if covered == nil then
            covered = { lines = {}, entered = {} }
            coverage[info.source] = covered
        end
        if event == "line" then covered.lines[line] = true else covered.entered[info.linedefined] = true end
    end
    local tick, guid, spawn_counts = 0, 0, {}

    -- Names that the game leaves unset or that only other platforms and builds set.
    local unset = {
        METRICS_ENABLED = true, CHEATS_ENABLED = true, POPULATING = true, ThePlayer = true, TheFocalPoint = true,
        SimTearingDown = true, SimShuttingDown = true, DEBUG_MODE = true, CWD = true, TheFrontEnd = true, TheCamera = true,
        CAN_USE_DBUI = true, POT_GENERATION = true, EMOJI_ITEMS = true, CREATING_SCRAPBOOK_DATA = true,
    }
    setmetatable(env, { __index = function(_, name)
        if not unset[name] then error("scene.lua provides no global " .. tostring(name), 2) end
    end })
    for _, name in ipairs({ "assert", "error", "ipairs", "next", "pcall", "xpcall", "select", "tonumber", "tostring", "type",
        "getmetatable", "setmetatable", "rawget", "rawset", "rawequal", "rawlen", "string", "print" }) do
        env[name] = _G[name]
    end
    env._G, env.unpack, env.print = env, table.unpack, function() end
    -- The order in which class instances and coroutines were made, for env.pairs over a table keyed by them.
    local created, count_created = setmetatable({}, { __mode = "k" }), 0
    local function number_created(object)
        if created[object] == nil then
            count_created = count_created + 1
            created[object] = count_created
        end
        return object
    end
    env.setmetatable = function(object, meta) return setmetatable(number_created(object), meta) end
    -- A coroutine starts without the hook of the one that made it.
    env.coroutine = setmetatable({ create = function(fn)
        local thread = coroutine.create(fn)
        number_created(thread)
        debug.sethook(thread, cover, "cl")
        return thread
    end }, { __index = coroutine })
    env.debug = { getinfo = debug.getinfo, traceback = debug.traceback }
    env.table = setmetatable({ getn = function(list) return #list end }, { __index = table })
    env.os = { time = function() return 0 end, clock = function() return 0 end, date = function() return "" end }
    env.io = {}
    -- Lua 5.1's math over the 5.4 one: random truncates its bounds.
    local function truncate(value) return value < 0 and math.ceil(value) or math.floor(value) end
    env.math = setmetatable({
        pow = function(base, exponent) return base ^ exponent end, mod = math.fmod, atan2 = math.atan,
        random = function(...)
            if select("#", ...) == 0 then return math.random() end
            local bounds = { ... }
            for i = 1, #bounds do bounds[i] = truncate(bounds[i]) end
            return math.random(table.unpack(bounds))
        end,
    }, { __index = math })
    math.randomseed(scene.seed)

    -- The game walks a table in the order of its hash: of an address for an entity or component, of a seed for a string.
    -- A recording needs one order, so keys come sorted: numbers, strings, entities and components by GUID and
    -- component name, then other instances and coroutines in the order they were made.
    local function key_rank(key)
        local kind = type(key)
        if kind == "number" then return 1, key end
        if kind == "string" then return 2, key end
        if kind == "table" then
            local inst = rawget(key, "GUID") and key or rawget(key, "inst")
            if inst ~= nil and inst.GUID ~= nil then
                local component = ""
                for name, value in next, inst.components or {} do if value == key then component = name end end
                return 3, string.format("%08d %s", inst.GUID, component)
            end
        end
        if created[key] then return 4, created[key] end
        return 5, kind
    end
    env.pairs = function(object)
        local keys = {}
        for key in next, object do
            local rank, order = key_rank(key)
            keys[#keys + 1] = { key = key, rank = rank, order = order, index = #keys }
        end
        table.sort(keys, function(a, b)
            if a.rank ~= b.rank then return a.rank < b.rank end
            if a.order ~= b.order then return a.order < b.order end
            if a.rank == 5 and a.index ~= b.index then error("env.pairs has no order for two keys of type " .. a.order) end
            return a.index < b.index
        end)
        local index = 0
        return function()
            while true do
                index = index + 1
                local entry = keys[index]
                if entry == nil then return nil end
                local value = rawget(object, entry.key)
                if value ~= nil then return entry.key, value end
            end
        end, object, nil
    end

    -- Recording ----------------------------------------------------------------------------------------------------

    local function describe(value, depth)
        local kind = type(value)
        if kind == "table" then
            if ids[value] then return { entity = ids[value] } end
            if rawget(value, "GUID") then return { entity = value.prefab or "unnamed" } end
            if (depth or 0) >= 2 then return { kind = "table" } end
            local copy, count, listed = {}, 0, 0
            for _ in next, value do count = count + 1 end
            while value[listed + 1] ~= nil do listed = listed + 1 end
            -- A list keeps its numbers: under the strings "1", "2" it was handed over now as a list, now as an object.
            for key, item in env.pairs(value) do
                copy[listed == count and key or tostring(key)] = describe(item, (depth or 0) + 1)
            end
            return count > 0 and copy or { kind = "table" }
        end
        if kind == "function" or kind == "userdata" or kind == "thread" then return { kind = kind } end
        return value
    end
    local function record(inst, kind, name, fields)
        local id = ids[inst]
        if id == nil then return end
        local operation = { tick = tick, entity = id, kind = kind, name = name }
        for key, value in next, fields or {} do operation[key] = value end
        operations[#operations + 1] = operation
    end
    local function arguments(...)
        local list = table.pack(...)
        for i = 1, list.n do
            local value = describe(list[i])
            list[i] = value == nil and { kind = "nil" } or value
        end
        -- Trailing nils say nothing; a call without arguments keeps no list.
        for i = list.n, 1, -1 do
            if type(list[i]) ~= "table" or list[i].kind ~= "nil" then break end
            list[i] = nil
        end
        list.n = nil
        return next(list) ~= nil and list or nil
    end
    local function name_entity(inst, id)
        assert(entities[id] == nil, "two entities named " .. id)
        ids[inst], entities[id] = id, inst
        return inst
    end

    -- Engine objects -----------------------------------------------------------------------------------------------

    -- An engine component: `methods` as given, a setter does nothing beyond a record when `recorded` lists it, and a
    -- question the scene has no answer for is an error. `scene.engineCalls` lists more setters to record, by component.
    local engine_calls = {}
    for kind, names in next, scene.engineCalls or {} do
        engine_calls[kind] = {}
        for _, name in ipairs(names) do engine_calls[kind][name] = true end
    end
    local function engine_object(owner, kind, methods, recorded)
        return setmetatable({}, { __index = function(object, name)
            local method = methods[name]
            if method == nil and (name:match("^Get") or name:match("^Is") or name:match("^Has")) then
                error(kind .. ":" .. name .. " has no answer in scene.lua", 2)
            end
            local listed = recorded and recorded[name] or engine_calls[kind] and engine_calls[kind][name]
            local function call(self, ...)
                if listed then record(owner(), "call", kind .. ":" .. name, { args = arguments(...) }) end
                if method then return method(self, ...) end
            end
            rawset(object, name, call)
            return call
        end })
    end

    local function transform(owner)
        local x, y, z, rotation = 0, 0, 0, 0
        return engine_object(owner, "Transform", {
            SetPosition = function(_, nx, ny, nz) x, y, z = nx, ny, nz end,
            GetWorldPosition = function()
                local parent = owner().parent
                if parent == nil then return x, y, z end
                if not scene.offsets then return parent.Transform:GetWorldPosition() end
                -- Its position is one beside its parent, turned with it.
                local px, py, pz = parent.Transform:GetWorldPosition()
                local angle = math.rad(parent.Transform:GetRotation())
                local cos, sin = math.cos(angle), math.sin(angle)
                return px + x * cos + z * sin, py + y, pz + z * cos - x * sin
            end,
            GetLocalPosition = function() return x, y, z end,
            SetRotation = function(_, degrees) rotation = degrees end,
            GetRotation = function() return rotation end,
            GetScale = function() return 1, 1, 1 end,
            GetPredictionPosition = function() return x, y, z end,
        })
    end

    -- The engine finds a clip by the hash of its lower-cased name: pond.lua plays "idle_nitre", which its bank has as "Idle_Nitre".
    local function clip_of(state)
        local bank, wanted = clips[state.bank] or {}, tostring(state.clip)
        if bank[wanted] then return bank[wanted] end
        for name, clip in pairs(bank) do if name:lower() == wanted:lower() then return clip end end
        error("no clip " .. wanted .. " in bank " .. tostring(state.bank))
    end

    -- A clip runs from the tick it was played; the queue moves on, and pushes animover, when its last frame is over.
    local function anim_state(owner)
        local state = { queue = {}, paused = false }
        local function seconds()
            local clip = clip_of(state)
            return clip.frames / clip.rate
        end
        local function play(clip, loop) state.clip, state.loop, state.start, state.over = clip, loop == true, tick, false end
        local function elapsed() return (tick - state.start) * env.FRAMES end
        local object = engine_object(owner, "AnimState", {
            SetBank = function(_, bank) state.bank = bank end, GetBankHash = function() return state.bank end, -- The name for its hash.
            SetBankAndPlayAnimation = function(_, bank, clip, loop) state.bank = bank; state.queue = {}; play(clip, loop) end,
            PlayAnimation = function(_, clip, loop) state.queue = {}; play(clip, loop) end,
            PushAnimation = function(_, clip, loop)
                if state.clip == nil or state.over and #state.queue == 0 then play(clip, loop) else state.queue[#state.queue + 1] = { clip, loop } end
            end,
            SetFrame = function(_, frame) if scene.frames then state.start = tick - math.floor(frame * 30 / clip_of(state).rate + 0.5) end end,
            IsCurrentAnimation = function(_, clip) return state.clip == clip end,
            GetCurrentClip = function() return state.clip end, -- The engine's has no such: for `fields`.
            GetCurrentAnimationFrame = function() return math.floor(elapsed() * 30 + 1e-6) end,
            GetCurrentAnimationLength = seconds,
            GetCurrentAnimationTime = elapsed,
            GetCurrentAnimationNumFrames = function() return clip_of(state).frames end,
            AnimDone = function() return state.over end,
            GetBuild = function() return state.build end,
            SetBuild = function(_, build) state.build = build end,
            GetSkinBuild = function() return "" end,
            GetMultColour = function() return 1, 1, 1, 1 end,
            GetAddColour = function() return 0, 0, 0, 0 end,
            Pause = function() state.paused = true end,
            Resume = function() state.paused = false end,
        }, { PlayAnimation = true, PushAnimation = true, OverrideSymbol = true, OverrideItemSkinSymbol = true, ClearOverrideSymbol = true })
        return object, function()
            if state.clip == nil or state.over or state.paused then return end
            if state.loop and #state.queue == 0 or elapsed() + 1e-6 < seconds() then return end
            local following = table.remove(state.queue, 1)
            if following then play(table.unpack(following)) else state.over = true end
            local inst = owner()
            inst:PushEvent("animover")
            if state.over and inst:IsValid() then inst:PushEvent("animqueueover") end
        end
    end

    local function physics(owner)
        local radius, mass, vx, vy, vz, mask, active = 0, 0, 0, 0, 0, 0, true
        local motor, override = { 0, 0, 0 }, nil
        -- The motor's velocity in the world: it turns with the entity. An override, as of a knockback, replaces it.
        local function motor_velocity()
            local forward, up, side = table.unpack(override or motor)
            local angle = math.rad(owner().Transform:GetRotation())
            local cos, sin = math.cos(angle), math.sin(angle)
            return forward * cos + side * sin, up, side * cos - forward * sin
        end
        -- Nothing collides: a scene stands on open ground.
        local function fall()
            local transform = owner().Transform
            local x, y, z = transform:GetWorldPosition()
            if mass == 0 or not active or owner().parent ~= nil or y <= 0 and vy <= 0 then return end
            vy = vy - scene.gravity / 30
            y = math.max(0, y + vy / 30)
            transform:SetPosition(x + vx / 30, y, z + vz / 30)
            if y == 0 then vx, vy, vz = 0, 0, 0 end -- It lies where it lands: no bounce, no roll.
        end
        local function move()
            if scene.gravity then fall() end
            local now = override or motor
            if not active or now[1] == 0 and now[2] == 0 and now[3] == 0 then return end
            local transform = owner().Transform
            local x, y, z = transform:GetWorldPosition()
            local mx, my, mz = motor_velocity()
            transform:SetPosition(x + mx / 30, y + my / 30, z + mz / 30)
        end
        return engine_object(owner, "Physics", {
            SetMotorVel = function(_, x, y, z) motor = { x, y, z } end,
            SetMotorVelOverride = function(_, x, y, z) override = { x, y, z } end,
            ClearMotorVelOverride = function() override = nil end,
            SetCapsule = function(_, value) radius = value end,
            SetSphere = function(_, value) radius = value end,
            SetCylinder = function(_, value) radius = value end,
            GetRadius = function() return radius end,
            SetMass = function(_, value) mass = value end,
            GetMass = function() return scene.gravity and mass or 0 end,
            SetVel = function(_, x, y, z) vx, vy, vz = x, y, z end,
            GetVelocity = function()
                local mx, my, mz = motor_velocity()
                return vx + mx, vy + my, vz + mz
            end,
            GetMotorVel = function() return table.unpack(motor) end,
            GetMotorSpeed = function() return motor[1] end,
            SetCollisionMask = function(_, value) mask = value end,
            GetCollisionMask = function() return mask end,
            SetActive = function(_, value) active = value end,
            IsActive = function() return active end,
            Teleport = function(_, x, y, z) owner().Transform:SetPosition(x, y, z) end,
            Stop = function() vx, vy, vz = 0, 0, 0; motor = { 0, 0, 0 } end,
        }, { SetMotorVelOverride = true, ClearMotorVelOverride = true }), move
    end

    local animated, moving, scripts = {}, {}, {}
    local asleep = {} -- Spawned since the last tick.
    local offscreen = {} -- By GUID, what the step `sleep` put to sleep.
    -- The loops under a name that play, for a scene of the nightmare cycle, whose prefabs start one only when it does not.
    local function sound_emitter(owner)
        local playing = {}
        return engine_object(owner, "SoundEmitter", {
            PlaySound = function(_, _, name) if name ~= nil then playing[name] = true end end,
            KillSound = function(_, name)
                if playing[name] and scene.nightmare then record(owner(), "call", "SoundEmitter:KillSound", { args = { name } }) end
                playing[name] = nil
            end,
            PlayingSound = function(_, name) return scene.nightmare ~= nil and playing[name] == true end,
        }, { PlaySound = true })
    end
    local function engine_entity()
        guid = guid + 1
        local id, tags, visible, valid, limbo = guid, {}, true, true, false
        -- Kept here because EntityScript:Remove takes the entity out of Ents before its components are told.
        local function owner()
            scripts[id] = scripts[id] or env.Ents[id]
            return scripts[id]
        end
        local function add(name, make)
            return function()
                local script = owner()
                if rawget(script, name) == nil then
                    local object, update = make(owner)
                    script[name] = object
                    if update then (name == "Physics" and moving or animated)[id] = update end
                end
                return script[name]
            end
        end
        local function plain(name, methods, recorded)
            return add(name, function() return engine_object(owner, name, methods or {}, recorded) end)
        end
        -- What a light was last set to; 0 before that, as no source tells the engine's own.
        local function light()
            local enabled = true
            local methods = {
                GetDisableOnSceneRemoval = function() return true end,
                Enable = function(_, to) enabled = to end, IsEnabled = function() return enabled end,
            }
            for _, name in ipairs({ "Radius", "Intensity", "Falloff" }) do
                local value = 0
                methods["Set" .. name] = function(_, to) value = to end
                methods["Get" .. name] = function() return value end
            end
            return engine_object(owner, "Light", methods)
        end
        -- A point beside the entity, turned with it.
        local function to_world(_, dx, dy, dz)
            local x, y, z = owner().Transform:GetWorldPosition()
            local angle = math.rad(owner().Transform:GetRotation())
            local cos, sin = math.cos(angle), math.sin(angle)
            return x + dx * cos + dz * sin, y + dy, z + dz * cos - dx * sin
        end
        return engine_object(owner, "entity", {
            LocalToWorldSpace = to_world, LocalToWorldSpaceIncParent = to_world,
            GetGUID = function() return id end,
            AddTag = function(_, tag) tags[tag] = true end,
            RemoveTag = function(_, tag) tags[tag] = nil end,
            HasTag = function(_, tag) return tags[tag] == true end,
            HasAllTags = function(_, ...)
                for _, tag in ipairs(type(...) == "table" and ... or { ... }) do if not tags[tag] then return false end end
                return true
            end,
            HasAnyTag = function(_, ...)
                for _, tag in ipairs(type(...) == "table" and ... or { ... }) do if tags[tag] then return true end end
                return false
            end,
            AddTransform = add("Transform", transform),
            AddAnimState = add("AnimState", anim_state),
            AddPhysics = add("Physics", physics),
            AddSoundEmitter = add("SoundEmitter", sound_emitter),
            AddDynamicShadow = plain("DynamicShadow"), AddMiniMapEntity = plain("MiniMapEntity"), AddGroundCreepEntity = plain("GroundCreepEntity"),
            AddNetwork = function(self) env.Entity.AddNetwork(self) end, AttachNetwork = plain("Network", { GetPlayerAge = function() return 0 end, IsServerAdmin = function() return false end, GetUserID = function() return "" end, GetClientName = function() return "" end, GetPlayerColour = function() return 1, 1, 1, 1 end }), AddLight = add("Light", light),
            AddLightWatcher = plain("LightWatcher", { IsInLight = function() return scene.light ~= 0 end, GetLightValue = function() return scene.light or 1 end }),
            AddFollower = plain("Follower"), AddPhysicsWaker = plain("PhysicsWaker"),
            Hide = function() visible = false end, Show = function() visible = true end,
            IsVisible = function() return visible and not limbo end,
            IsValid = function() return valid end,
            IsAwake = function() return not offscreen[id] end,
            SetInLimbo = function(_, value) limbo = value end,
            SetParent = function(_, parent) owner().parent = parent and scripts[parent:GetGUID()] or nil end,
            GetParent = function() return owner().parent end,
            Retire = function()
                valid = false
                animated[id], moving[id] = nil, nil
            end,
        })
    end

    -- Globals the engine binds -------------------------------------------------------------------------------------

    local net_defaults = { bool = false, string = "" }
    local function net_variable(name, id, dirty)
        local value = net_defaults[name]
        if value == nil and name ~= "entity" and not name:match("array$") then value = 0 end
        -- Only the clock of the world hears that its variables changed; no other entity has a client to tell.
        local function set(_, new)
            local changed = value ~= new
            value = new
            local net = changed and dirty and rawget(env, "TheWorld") and env.TheWorld.net
            if net and net.GUID == id then net:PushEvent(dirty) end
        end
        return { set = set, set_local = function(_, new) value = new end, value = function() return value end, push = function() end }
    end
    for _, name in ipairs({ "bool", "tinybyte", "smallbyte", "byte", "shortint", "ushortint", "int", "uint", "float", "hash", "string",
        "entity", "bytearray", "smallbytearray", "event", "tinybytearray" }) do
        env["net_" .. name] = function(id, _, dirty) return net_variable(name, id, dirty) end
    end
    env.BRANCH, env.APP_VERSION, env.PLATFORM = "release", "0", "LINUX_STEAM"
    for _, name in ipairs({ "IsConsole", "IsPS4", "IsPS5", "IsXB1", "IsNotConsole", "IsRail", "IsSteam", "IsLinux", "IsWin32", "IsSteamDeck", "IsSwitch",
        "IsAnySwitch", "IsMigrating" }) do env[name] = function() return name == "IsNotConsole" or name == "IsSteam" end end
    env.utf8char, env.utf8substr, env.utf8strlen = utf8.char, string.sub, utf8.len
    env.stringidsorter = function(a, b) return tostring(a) < tostring(b) end
    env.utf8strtoupper, env.utf8strtolower = string.upper, string.lower
    env.hash = function(name)
        local value = 0
        for i = 1, #name do value = (value * 65599 + name:lower():byte(i)) % 4294967296 end
        return value
    end
    env.toarrayornil = function(...)
        if select("#", ...) > 0 then return table.pack(...) end
    end
    env.global, env.CheckDemoTimeout = function() end, function() end -- strict.lua's declaration and upsell.lua's demo timer.
    env.TrySpawnServerPooledFx = function() end -- prefabs/fx.lua: nil for a prefab it does not pool.
    local function fold(operator, start)
        return function(...)
            local value = start
            for _, operand in ipairs({ ... }) do value = value and operator(value, operand) or operand end
            return value
        end
    end
    -- The engine's, in degrees, as replay.lua has it.
    env.anglediff = function(a, b) return (a - b + 180) % 360 - 180 end
    env.bit = {
        band = fold(function(a, b) return a & b end), bor = fold(function(a, b) return a | b end), bxor = fold(function(a, b) return a ~ b end),
        bnot = function(a) return ~a end, lshift = function(a, n) return a << n end, rshift = function(a, n) return a >> n end,
    }
    env.loadstring, env.ModManager = load, {
        GetPostInitFns = function() return {} end, GetPostInitData = function() return {} end,
        GetServerModsNames = function() return {} end,
    }
    local function world_distance(inst, x, z)
        local ix, _, iz = inst.Transform:GetWorldPosition()
        return (ix - x) ^ 2 + (iz - z) ^ 2
    end
    -- Nearest first, as the engine sorts them.
    local function find_entities(_, x, _, z, radius, must, cannot, one_of)
        local found = {}
        for _, inst in env.pairs(env.Ents) do
            if inst.Transform and inst.entity:IsValid() and world_distance(inst, x, z) <= radius * radius
                and (must == nil or inst.entity:HasAllTags(must)) and (cannot == nil or not inst.entity:HasAnyTag(cannot))
                and (one_of == nil or inst.entity:HasAnyTag(one_of)) then
                found[#found + 1] = inst
            end
        end
        table.sort(found, function(a, b)
            local da, db = world_distance(a, x, z), world_distance(b, x, z)
            if da ~= db then return da < db end
            return a.GUID < b.GUID
        end)
        return found
    end
    env.TheSim = engine_object(function() end, "TheSim", {
        GetTick = function() return tick end, GetStaticTick = function() return tick end,
        GetTickTime = function() return 1 / 30 end, GetTimeScale = function() return 1 end,
        ProfilerPush = function() end, ProfilerPop = function() end,
        CreateEntity = engine_entity,
        SpawnPrefab = function(_, name)
            assert(env.Prefabs[name], "no prefab file of the scene registers " .. name)
            local result = env.SpawnPrefabFromSim(name)
            return result
        end,
        FindEntities = find_entities,
        CountEntities = function(...) return #find_entities(...) end,
        -- RegisterFindTags keeps the three tag lists of a query that runs often; FindEntities_Registered takes them as one.
        RegisterFindTags = function(_, must, cannot, one_of) return { must = must, cannot = cannot, one_of = one_of } end,
        FindEntities_Registered = function(self, x, y, z, radius, tags)
            return find_entities(self, x, y, z, radius, tags.must, tags.cannot, tags.one_of)
        end,
        GetLightAtPoint = function() return scene.light or 1 end, HasPlayerSkeletons = function() return true end, -- Daylight.
    })
    env.Entity = { AddNetwork = function(self) self:AttachNetwork() end } -- entityscript.lua wraps it to add the action replica.
    env.TheNet = engine_object(function() end, "TheNet", {
        GetIsServer = function() return true end, GetIsClient = function() return false end, GetIsMasterSimulation = function() return true end,
        IsDedicated = function() return true end, IsOnlineMode = function() return false end, IsServerPaused = function() return false end,
        GetServerGameMode = function() return "survival" end, GetPVPEnabled = function() return scene.pvp == true end,
        GetServerModsEnabled = function() return false end, GetDefaultPVPSetting = function() return false end,
        GetClientTableForUser = function() end, GetIsHosting = function() return false end, GetNetUpdates = function() return 0 end,
        GetServerFriendsOnly = function() return false end, GetServerLANOnly = function() return false end, GetServerName = function() return "" end,
    })
    env.TileGroupManager = engine_object(function() end, "TileGroupManager", {
        IsLandTile = function() return not scene.ocean end, IsOceanTile = function() return scene.ocean == true end,
        IsInvalidTile = function() return false end, IsImpassableTile = function() return false end,
        IsShallowOceanTile = function() return false end, -- The ocean of a scene is OCEAN_ROUGH.
    })
    env.TheInventory = engine_object(function() end, "TheInventory", { GetClientGiftCount = function() return 0 end, HasSupportForOfflineSkins = function() return false end })
    env.TheCamera = engine_object(function() end, "TheCamera", {
        -- What LaunchAt throws at nobody flies towards the camera.
        GetDownVec = function() return env.Vector3(math.cos(math.rad(45)), 0, math.sin(math.rad(45))) end,
        -- followcamera.lua at its default heading of 45: a felled tree falls to its left or right.
        GetRightVec = function() return env.Vector3(math.cos(math.rad(135)), 0, math.sin(math.rad(135))) end,
    })
    env.TheInput = engine_object(function() end, "TheInput", {})
    -- What prefabs/player_common.lua asks for a player of its own prefab, who is nobody's client: an unsharded server that has just begun.
    env.ShardGameIndex = { GetGameMode = function() return "survival" end, GetSession = function() return "0" end, GetServerData = function() return {} end, IsValid = function() return true end }
    env.GetNewDeathAnnouncementString = function() return "" end -- widgets/eventannouncer.lua: nobody reads it.
    env.SerializeUserSession = function() end -- networking.lua: no session is saved.
    env.SendRPCToClient, env.CLIENT_RPC = function() end, setmetatable({}, { __index = function(_, name) return name end }) -- No client hears it.
    env.TheShard = engine_object(function() end, "TheShard", { GetShardId = function() return "0" end })
    env.Profile = engine_object(function() end, "Profile", { GetBoatHopDelay = function() return 0 end, GetMovementPredictionEnabled = function() return false end, IsBoatCameraEnabled = function() return false end })

    -- Loading ------------------------------------------------------------------------------------------------------

    local modules = {}
    local function load_source(file)
        local source = read_source(file)
        return assert(load(source, "@" .. file, "t", env))
    end
    env.require = function(name)
        name = name:gsub("%.", "/")
        if name:match("^widgets/") or name:match("^screens/") then return {} end -- The user interface: nothing here draws one.
        if modules[name] == nil then
            modules[name] = true
            local result = load_source(name .. ".lua")()
            modules[name] = result == nil and true or result
        end
        return modules[name]
    end
    env.package = { loaded = modules, assetpath = { { path = "" } } }
    env.kleifileexists = function() return true end -- Art a module names, as tiledefs.lua does, is never read.
    -- main.lua's tables, in place before the modules that keep them.
    for _, name in ipairs({ "Prefabs", "Ents", "AwakeEnts", "UpdatingEnts", "NewUpdatingEnts", "StopUpdatingEnts", "StaticUpdatingEnts",
        "NewStaticUpdatingEnts", "StopUpdatingComponents", "WallUpdatingEnts", "NewWallUpdatingEnts", "AllPlayers", "STRINGS",
        "RequiredFilesForReload", "GameplayOptions" }) do env[name] = {} end
    env.NumEnts, env.num_updating_ents = 0, 0
    debug.sethook(cover, "cl")
    for _, name in ipairs(scene.modules) do env.require(name) end

    -- As in the scenarios, no event: constants.lua leaves that of the season, whose loot other scenes roll for.
    if scene.nightmare or scene.noEvent then env.WORLD_SPECIAL_EVENT = env.SPECIAL_EVENTS.NONE end
    env.require("equipslotutil").Initialize() -- As gamelogic.lua 930 does before the world exists.
    -- So does it here, for a scene that defines the tiles: GetTileInfo answers from then on.
    if modules.tiledefs then env.require("worldtiledefs").Initialize() end

    -- The world ----------------------------------------------------------------------------------------------------

    -- A prefab file is read when something in the scene spawns one of its prefabs.
    local function register(file)
        for _, prefab in ipairs({ load_source(file)() }) do env.Prefabs[prefab.name] = prefab end
    end
    for _, file in ipairs(scene.prefabFiles) do register(file) end
    env.TheWorld = env.CreateEntity("TheWorld")
    env.TheWorld.entity:AddTransform()
    -- world.lua: a cave without an ocean keeps what flies inside.
    env.TheWorld.CanFlyingCrossBarriers = function() return not scene.cave end
    env.TheWorld.ismastersim, env.TheWorld.state = true, { isday = true, phase = "day", cycles = 0, season = "autumn", israining = false, iswet = false, temperature = 25, snowlevel = 0, wetness = 0 }
    if scene.season then
        env.TheWorld.state.season, env.TheWorld.state["is" .. scene.season] = scene.season, true
    end
    env.TheWorld.net = { components = {} }
    if scene.nightmare then
        -- A cave whose original worldstate follows the original nightmareclock, added with the quaker below.
        env.TheWorld:AddTag("cave")
        env.TheWorld:ListenForEvent("nightmarephasechanged", function(_, phase)
            operations[#operations + 1] = { tick = tick, kind = "world", name = "nightmarephase", args = { phase } }
        end)
        env.TheWorld:AddComponent("worldstate")
        env.TheWorld.state = env.TheWorld.components.worldstate.data
    elseif scene.clock then
        -- The original worldstate and clock, as prefabs/world.lua and world_network.lua add them: { phase }, from a new moon on.
        env.TheWorld.ismastershard = true
        env.TheWorld:AddComponent("worldstate")
        env.TheWorld.state = env.TheWorld.components.worldstate.data
        env.TheWorld.net = env.CreateEntity("world_network")
        env.TheWorld.net:AddComponent("clock")
        env.TheWorld:PushEvent("ms_setphase", scene.clock.phase)
    else
        -- The scene's world state never changes, so its watchers are never called.
        env.TheWorld.components.worldstate = { AddWatcher = function() end, RemoveWatcher = function() end }
    end
    -- No rift is open, neither the lunar one that possesses corpses nor the shadow one.
    env.TheWorld.components.riftspawner = { IsLunarPortalActive = function() return false end, IsShadowPortalActive = function() return false end }
    local map = {
        IsPointInCharlieBossArena = function() return false end, IsPassableAtPoint = function() return true end, IsOceanAtPoint = function() return false end, IsSurroundedByWater = function() return false end, IsPointInVirtualRoomSet = function() return false end,
        IsVisualGroundAtPoint = function() return true end, GetPlatformAtPoint = function() end,
        IsAboveGroundAtPoint = function() return true end, IsValidTileAtPoint = function() return true end,
        IsPassableAtPointWithPlatformRadiusBias = function() return true end, IsWagPunkArenaBarrierUp = function() return false end,
        IsPointInWagPunkArena = function() return false end, IsPointInWagPunkArenaAndBarrierIsUp = function() return false end, IsOceanIceAtPoint = function() return false end, GetTileAtPoint = function() return env.WORLD_TILES.GRASS end,
        GetTile = function() return env.WORLD_TILES.GRASS end,
        GetTileCenterPoint = function(_, x, y, z) return x, y, z end, GetTileCoordsAtPoint = function() return 0, 0 end,
        GetVirtualRoomSetHashes = function() return {} end, GetVirtualRoomSetNameAtPoint = function() end,
        IsOceanTileAtPoint = function() return false end, IsNotValidGroundAtPoint = function() return false end,
        IsGroundTargetBlocked = function() return false end, CanCastAtPoint = function() return true end,
        IsLandTileAtPoint = function() return true end, IsPointNearHole = function() return false end, IsInvalidTileAtPoint = function() return false end,
        IsInMapBounds = function() return true end, GetNearestPlatformInDirection = function() end,
        GetLunacyAreaModifier = function() return scene.lunacy or 0 end, -- Lunar ground, whose corpses mutate, only if asked for.
        IsXZWithThicknessInWagPunkArenaAndBarrierIsUp = function() return false end,
    }
    -- What stands in the way is asked of the original component, which extends the engine's Map.
    for _, question in ipairs({ "IsDeployPointClear", "CanDeployAtPoint" }) do
        map[question] = function(self, ...)
            if rawget(env, "Map") == nil then
                env.Map = { SetTile = function() end }
                -- Its tables name every tile, which tiledefs.lua numbers; the scene has none but grass.
                setmetatable(env.WORLD_TILES, { __index = function(_, name) return name end })
                env.require("components/map")
                setmetatable(env.WORLD_TILES, nil)
            end
            return env.Map[question](self, ...)
        end
    end
    if scene.ocean then
        -- Open ocean without a shore: the engine answers for the tile, and the original component for the platforms on it.
        env.Map = { SetTile = function() end }
        env.require("components/map")
        for _, name in ipairs({ "IsPassableAtPoint", "IsPassableAtPointWithPlatformRadiusBias", "IsAboveGroundAtPoint", "IsLandTileAtPoint",
            "IsOceanTileAtPoint", "IsOceanAtPoint", "GetPlatformAtPoint", "GetNearestPlatformInDirection", "IsSurroundedByWater" }) do
            map[name] = assert(env.Map[name], name)
        end
        map.IsVisualGroundAtPoint = function() return false end
        map.GetTileAtPoint = function() return env.WORLD_TILES.OCEAN_ROUGH end
        map.GetTile = map.GetTileAtPoint
        env.TheWorld:AddComponent("walkableplatformmanager")
        -- No room has a shore, so the drowned wash up where a player would spawn: far off, and on the same ocean.
        env.TheWorld.topology = { nodes = {} }
        env.TheWorld.components.playerspawner = { GetAnySpawnPoint = function() return 100, 0, 0 end }
    end
    if scene.cave then map.GetNodeIdAtPoint, map.CanPointHaveQuaker = function() return 1 end, function() return true end end
    if scene.nightmare then
        map.FindVisualNodeAtPoint = function(_, x)
            local index = x < 50 and 1 or 2
            return env.TheWorld.topology.nodes[index], index
        end
    end
    env.TheWorld.Map = engine_object(function() end, "Map", map)

    if scene.cave then
        -- One room without tags, and the quaker of prefabs/cave_network.lua.
        env.TheWorld:AddTag("cave")
        env.TheWorld.topology = { nodes = { { tags = {} } } }
        env.TheWorld.net = env.CreateEntity("cave_network")
        env.TheWorld.net:AddComponent("quaker")
        if scene.nightmare then
            -- Two rooms: the ruins, and from x = 50 on one the nightmare does not reach.
            env.TheWorld.topology = { ids = { "ruins", "cave" }, nodes = { { tags = { "Nightmare" } }, { tags = {} } } }
            env.TheWorld.net:AddComponent("nightmareclock")
            env.TheWorld:PushEvent("ms_setnightmarephase", scene.nightmare.phase or "calm")
        end
    end

    -- More original components of prefabs/forest.lua that the scene's prefabs ask.
    for _, name in ipairs(scene.worldComponents or {}) do env.TheWorld:AddComponent(name) end
    -- prefabs/world.lua's; worldentities.lua puts one of each into the world.
    local pocket_containers = {}
    function env.TheWorld:SetPocketDimensionContainer(name, container) pocket_containers[name] = container end
    function env.TheWorld:GetPocketDimensionContainer(name)
        if pocket_containers[name] == nil and env.Prefabs[name .. "_container"] ~= nil then env.SpawnPrefab(name .. "_container") end
        return pocket_containers[name]
    end
    -- components/ambientlighting.lua sets the engine's light, of which the scene gives the value.
    if scene.light then env.TheWorld.components.ambientlighting = { GetVisualAmbientValue = function() return scene.light end } end
    -- What a prefab asks of the world's own components, which are not there, such as a lightning strike.
    for _, event in ipairs(scene.worldEvents or {}) do
        env.TheWorld:ListenForEvent(event, function(_, data)
            operations[#operations + 1] = { tick = tick, kind = "world", name = event, args = { describe(data) } }
        end)
    end

    -- The shard's count of players, which sanity asks for ghosts.
    env.TheWorld.shard = { components = { shard_players = {
        GetNumPlayers = function() return #env.AllPlayers end, GetNumGhosts = function() return 0 end,
        GetNumAlive = function() return #env.AllPlayers end,
    } } }
    env.TheWorld.GroundCreep = engine_object(function() end, "GroundCreep", {
        OnCreep = function() return false end, GetTriggeredCreepSpawners = function() return {} end,
    })
    env.TheWorld.Pathfinder = engine_object(function() end, "Pathfinder", {
        IsClear = function() return true end, HasStaticHoppablePlatform = function() return false end,
        GetPathTileIndexFromPoint = function() return 0, 0 end,
    })

    -- What a scene keeps of the original classes: the events of a named entity except those `quiet` lists, the calls
    -- `calls` lists by component, and every state a graph enters.
    local quiet = { pre_health_setval = true }
    for _, name in ipairs(scene.quiet or {}) do quiet[name] = true end
    local Entity = env.EntityScript
    local push = Entity.PushEvent_Internal
    Entity.PushEvent_Internal = function(self, event, data, immediate)
        -- health:StartRegen reports each period, 10 times a second for a bag that is full: kept when it changed anything.
        -- So does sanity's own update, every tick.
        local idle = (event == "healthdelta" or event == "sanitydelta") and data.overtime and data.oldpercent == data.newpercent
        if not idle and not quiet[event] then record(self, "event", event, data ~= nil and { data = describe(data) } or nil) end
        return push(self, event, data, immediate)
    end
    local remove = Entity.Remove
    Entity.Remove = function(self)
        record(self, "call", "Remove")
        return remove(self)
    end
    for name, methods in next, scene.calls do
        local class = env.require("components/" .. name)
        for _, method in ipairs(methods) do
            local original = assert(class[method], name .. ":" .. method)
            class[method] = function(self, ...)
                record(self.inst, "call", name .. ":" .. method, { args = arguments(...) })
                if not scene.returns then return original(self, ...) end
                -- scene.returns: what the recorded call answers, after all it did.
                local returned = table.pack(original(self, ...))
                record(self.inst, "return", name .. ":" .. method, { args = arguments(table.unpack(returned, 1, returned.n)) })
                return table.unpack(returned, 1, returned.n)
            end
        end
    end
    local go_to = env.StateGraphInstance.GoToState
    env.StateGraphInstance.GoToState = function(self, name, params)
        record(self.inst, "state", name, { from = self.currentstate and self.currentstate.name })
        return go_to(self, name, params)
    end
    -- What scene.traits, the profile's prefab, puts on its inst.
    local traits
    local function note_traits(name, inst)
        if name ~= scene.traits or traits ~= nil then return end
        local components = {}
        for component in next, inst.components do components[#components + 1] = component end
        table.sort(components)
        local action = inst.components.workable and inst.components.workable.action
        traits = { components = components, structure = inst:HasTag("structure"), workAction = action and action.id or nil }
    end
    local spawn = env.SpawnPrefab
    env.SpawnPrefab = function(name, ...)
        -- The constructor runs first, so a spawn is recorded once the entity has its name.
        local inst = spawn(name, ...)
        if inst ~= nil and not name:match("_classified$") then
            spawn_counts[name] = (spawn_counts[name] or 0) + 1
            name_entity(inst, name .. "#" .. spawn_counts[name])
            asleep[#asleep + 1] = inst
            record(inst, "call", "SpawnPrefab")
        end
        if inst ~= nil then note_traits(name, inst) end
        -- The engine gives the classified of a player what reveals its map.
        if name == "player_classified" then inst.MapExplorer = engine_object(function() end, "MapExplorer", {}) end
        return inst
    end

    -- A plain fighter: the original combat, health and inventory on an entity without a prefab file.
    local function fighter(config)
        local inst = env.CreateEntity()
        inst.entity:AddTransform()
        inst.entity:AddAnimState() -- What it wears overrides symbols of it.
        inst.entity:AddSoundEmitter()
        inst.entity:AddPhysics()
        inst.Physics:SetCapsule(config.radius, 1)
        inst.prefab = config.id
        for _, tag in ipairs(config.tags or {}) do inst:AddTag(tag) end
        if config.player then
            inst.isplayer = true
            inst:AddTag("player") inst.components.age = { GetAgeInDays = function() return 0 end } -- It has just joined.
        end
        inst:AddComponent("health"):SetMaxHealth(config.health)
        inst:AddComponent("combat"):SetDefaultDamage(config.damage)
        if config.inventory then inst:AddComponent("inventory") end
        for _, name in ipairs(config.components or {}) do inst:AddComponent(name) end
        -- walkableplatformmanager looks for the platform of every player of the world.
        if inst.components.walkableplatformplayer or scene.nightmare and config.player then table.insert(env.AllPlayers, inst) end
        if config.userid then
            -- A player of the world whom a follower can remember. As player_common.lua has it, its body stays when it dies.
            inst.userid = config.userid
            inst.components.health.nofadeout = true
            inst.ShakeCamera = function() end
            table.insert(env.AllPlayers, inst)
            inst.OnRemoveEntity = function() env.table.removearrayvalue(env.AllPlayers, inst) end
        end
        if scene.cave and config.player then
            inst.ShakeCamera = function() end
            env.TheWorld:PushEvent("ms_playerjoined", inst)
        end
        if config.planarDamage then inst:AddComponent("planardamage"):SetBaseDamage(config.planarDamage) end
        if config.damageBonus then
            local bonus = inst:AddComponent("damagetypebonus")
            for tag, multiplier in env.pairs(config.damageBonus) do bonus:AddBonus(tag, inst, multiplier) end
        end
        if config.skills then
            -- The skill tree itself is not run: only which skills are on.
            local active = {}
            for _, skill in ipairs(config.skills) do active[skill] = true end
            inst.components.skilltreeupdater = { IsActivated = function(_, skill) return active[skill] == true end }
        end
        return inst
    end

    -- Steps --------------------------------------------------------------------------------------------------------

    local function engine_update(updates)
        local list = {}
        for id in next, updates do list[#list + 1] = id end
        table.sort(list)
        for _, id in ipairs(list) do
            if updates[id] then updates[id]() end
        end
    end
    -- update.lua's WallUpdate, of which a server runs the components: spell cooldowns count down in it.
    local function wall_update(dt)
        for _, inst in env.pairs(env.WallUpdatingEnts) do
            for component in env.pairs(inst.wallupdatecomponents or {}) do
                if component.OnWallUpdate then component:OnWallUpdate(dt) end
            end
        end
        for id, inst in env.pairs(env.NewWallUpdatingEnts) do env.WallUpdatingEnts[id] = inst end
        env.NewWallUpdatingEnts = {}
    end
    local function advance(ticks)
        for _ = 1, ticks do
            tick = tick + 1
            -- The engine wakes what was spawned near a player once it stands where it was put.
            local spawned = asleep
            asleep = {}
            for _, inst in ipairs(spawned) do
                if inst:IsValid() then env.OnEntityWake(inst.GUID) end
            end
            env.Update(1 / 30)
            wall_update(1 / 30)
            engine_update(moving)
            -- Who stands on which platform, once everything has moved.
            if scene.ocean then env.PostPhysicsWallUpdate(1 / 30) end
            engine_update(animated)
        end
    end
    -- A field of an entity by its path, as "_lightinst.Light.GetIntensity": a method on the way there is asked, a net variable
    -- read, and an entity named.
    local function field_of(inst, path)
        local value, holder = inst, nil
        for name in path:gmatch("[^.]+") do
            holder, value = value, value[name]
            if type(value) == "function" then
                local answers = table.pack(value(holder))
                value = answers.n > 1 and answers or answers[1]
                if answers.n > 1 then answers.n = nil end
            end
            if type(value) == "table" and rawget(value, "set_local") then value = value.value() end
            if value == nil then return nil end
        end
        return describe(value)
    end
    local function state_of(id)
        local inst = entities[id]
        local components = inst.components
        local row = { entity = id, valid = inst:IsValid() }
        if components.health then row.health = components.health.currenthealth end
        if components.armor then row.condition = components.armor.condition end
        if components.combat and components.combat.target then row.target = ids[components.combat.target] end
        if inst.sg then row.state = inst.sg.currentstate.name end
        if scene.positions and row.valid then
            row.x, row.y, row.z = inst.Transform:GetWorldPosition()
            row.rotation = inst.Transform:GetRotation()
        end
        for _, path in ipairs(scene.fields and row.valid and scene.fields[inst.prefab] or {}) do
            row.fields = row.fields or {}
            row.fields[path] = field_of(inst, path)
        end
        return row
    end

    env.Update(1 / 30)
    for _, config in ipairs(scene.entities) do
        local inst = config.prefab and assert(spawn(config.prefab), config.prefab) or fighter(config)
        inst.Transform:SetPosition(table.unpack(config.position or { 0, 0, 0 }))
        name_entity(inst, config.id)
        if config.prefab then note_traits(config.prefab, inst) end
        env.OnEntityWake(inst.GUID) -- The engine wakes an entity near a player, which starts its brain.
    end
    local watched = {} -- What a step named, whose state is kept too.
    local handlers = {}
    function handlers.advance(ticks) advance(ticks) end
    -- trader:AcceptGift, as ACTIONS.GIVE runs it for an item its test accepts.
    function handlers.give(names)
        local item, taker, giver = entities[names[1]], entities[names[2]], entities[names[3]]
        assert(taker.components.trader:AcceptGift(giver, item), names[2] .. " refused " .. names[1])
    end
    function handlers.equip(names) assert(entities[names[2]].components.inventory:Equip(entities[names[1]])) end
    function handlers.unequip(names) entities[names[1]].components.inventory:Unequip(env.EQUIPSLOTS[names[2]]) end
    function handlers.attack(names) entities[names[1]].components.combat:DoAttack(entities[names[2]]) end
    -- combat:GetAttacked directly: { target, attacker or false, damage }.
    function handlers.hit(args) entities[args[1]].components.combat:GetAttacked(args[2] and entities[args[2]] or nil, args[3]) end
    function handlers.target(names)
        local combat, target = entities[names[1]].components.combat, entities[names[2]]
        combat:SetTarget(target)
        assert(combat.target == target, names[1] .. " refused the target " .. names[2])
    end
    -- What SetTarget does once it accepts a target. combat:ShouldAggro lets no NPC target a bag, which cannot be killed.
    -- Sets it on fire, as a torch does: { id, source }.
    function handlers.ignite(names) entities[names[1]].components.burnable:Ignite(nil, names[2] and entities[names[2]] or nil) end
    function handlers.engage(names) entities[names[1]].components.combat:EngageTarget(entities[names[2]]) end
    -- Plugs a wx78 module in and charges its owner: { module, owner, charge }.
    function handlers.module(args)
        local module, owner = entities[args[1]], entities[args[2]].components.upgrademoduleowner
        owner:SetMaxCharge(args[3])
        owner:SetChargeLevel(args[3])
        owner:PushModule(module.components.upgrademodule:GetType(), module)
        assert(module.components.upgrademodule.activated, args[1] .. " is not active")
    end
    function handlers.carry(names) assert(entities[names[2]].components.inventory:GiveItem(entities[names[1]])) end
    -- Puts an item in a container, in the first slot that takes it: { item, container }.
    function handlers.store(names)
        assert(entities[names[2]].components.container:GiveItem(entities[names[1]]), names[2] .. " refused " .. names[1])
    end
    -- { id, health }: as a save restores it.
    function handlers.health(args) entities[args[1]].components.health:SetVal(args[2]) end
    -- A hole in a boat, as a cookie cutter drills it: { boat, "small_leak" or "med_leak", x, z }.
    function handlers.leak(args)
        entities[args[1]]:PushEvent("spawnnewboatleak", { pt = env.Vector3(args[3], 0, args[4]), leak_size = args[2], playsoundfx = true })
    end
    -- One thing falls on a place, as in the cave-in of caveins.lua: { prefab, x, z, density }. A density of 0 keeps it.
    function handlers.caveIn(args)
        env.TheWorld:PushEvent("ms_miniquake", { pos = env.Vector3(args[2], 0, args[3]), rad = 0, num = 1, duration = 1,
            debrisfn = function() return args[1], args[4] end })
    end
    -- A whole quake now, around every player: { seconds, debris per second }.
    function handlers.quake(args)
        env.TheWorld:PushEvent("ms_forcequake", { quaketime = args[1], debrispersecond = args[2], mammals = 0 })
    end
    -- What ACTIONS.CASTAOE does with the spell picked on the wheel: { book, caster, spell, x, z }.
    function handlers.cast(args)
        local book, caster, position = entities[args[1]], entities[args[2]], env.Vector3(args[4], 0, args[5])
        assert(book.components.spellbook:SelectSpell(args[3]), args[1] .. " has no spell " .. args[3])
        assert(book.components.aoespell:CanCast(caster, position), args[2] .. " cannot cast " .. args[1])
        assert(book.components.aoespell:CastSpell(caster, position))
    end
    -- What ACTIONS.READ does: { book, reader }, and the reason it fails for, if it must.
    function handlers.read(names)
        local success, reason = entities[names[2]].components.reader:Read(entities[names[1]])
        assert(names[3] and not success and reason == names[3] or not names[3] and success, "read: " .. tostring(reason))
    end
    -- To the next of day, dusk and night, as the clock gets there itself.
    function handlers.nextPhase() env.TheWorld:PushEvent("ms_nextphase") end
    -- To the next of calm, warn, wild and dawn, as the nightmare clock gets there itself.
    function handlers.nextNightmare() env.TheWorld:PushEvent("ms_nextnightmarephase") end
    -- Straight to a phase, as the grotto war starts one.
    function handlers.setNightmare(phase) env.TheWorld:PushEvent("ms_setnightmarephase", phase) end
    -- Holds a phase, as the Ancient Gateway does; false lets go of it.
    function handlers.lockNightmare(phase) env.TheWorld:PushEvent("ms_locknightmarephase", phase or nil) end
    -- What the shadow trap does to a creature: { id, seconds }.
    function handlers.forceNightmare(args) entities[args[1]]:PushEvent("ms_forcenightmarestate", { duration = args[2] }) end
    -- What a plain fighter is doing, for those who watch it, as no stategraph runs it: { id, tag, ... }, or no tag for nothing.
    function handlers.stateTags(args)
        local inst, tags = entities[args[1]], {}
        assert(getmetatable(inst.sg) ~= env.StateGraphInstance, args[1] .. " has a stategraph")
        for i = 2, #args do tags[args[i]] = true end
        inst.sg = next(tags) ~= nil and {
            currentstate = { name = args[2] },
            HasStateTag = function(_, tag) return tags[tag] == true end,
            HasAnyStateTag = function(_, ...)
                for _, tag in ipairs({ ... }) do if tags[tag] then return true end end
                return false
            end,
        } or nil
    end
    -- An entity leaves the reach of every player, and comes back.
    function handlers.sleep(name)
        local id = entities[name].GUID
        offscreen[id] = true
        env.OnEntitySleep(id)
    end
    function handlers.wake(name)
        local id = entities[name].GUID
        offscreen[id] = nil
        env.OnEntityWake(id)
    end
    -- { id, worker, work }.
    function handlers.work(args) entities[args[1]].components.workable:WorkedBy(entities[args[2]], args[3]) end
    -- What ACTIONS.REPAIR does: { item, target, doer }.
    function handlers.repair(names)
        local item, target, doer = entities[names[1]], entities[names[2]], entities[names[3]]
        assert(target.components.repairable:Repair(doer, item), names[2] .. " refused " .. names[1])
    end
    -- What its description is picked by: { id, viewer }.
    function handlers.inspect(names)
        local status = entities[names[1]].components.inspectable:GetStatus(entities[names[2]])
        record(entities[names[1]], "status", tostring(status))
    end
    function handlers.stopChannel(name) assert(entities[name].components.channelcaster:StopChanneling()) end
    function handlers.timeLeft(args) entities[args[1]].components.timer:SetTimeLeft(args[2], args[3]) end
    -- What the action TOSS does with an item of one: { item, thrower, x, z }.
    function handlers.throw(args)
        entities[args[1]].components.complexprojectile:Launch(env.Vector3(args[3], 0, args[4]), entities[args[2]])
    end
    -- Calls a method the prefab puts on the inst: { id, method, entity, number or nil }.
    function handlers.call(args)
        local inst = entities[args[1]]
        inst[args[2]](inst, type(args[3]) == "number" and args[3] or args[3] and entities[args[3]] or nil)
    end
    -- Calls a method of a component, as an action or a debug command does: { id, component, method, ... }. A string that
    -- names an entity stands for it.
    function handlers.component(args)
        local component, given = entities[args[1]].components[args[2]], {}
        for i = 4, #args do given[i - 3] = type(args[i]) == "string" and entities[args[i]] or args[i] end
        component[args[3]](component, table.unpack(given))
    end
    -- What a boss does as it brings its soldiers: { commander, soldier }.
    function handlers.enlist(names) entities[names[1]].components.commander:AddSoldier(entities[names[2]]) end
    -- What ACTIONS.DEPLOY does: { item, deployer, x, z, id }, whose id names what was put there, or no id if it is refused.
    function handlers.deploy(args)
        local item, deployer, point = entities[args[1]], entities[args[2]], env.Vector3(args[3], 0, args[4])
        local prefab, before = item.prefab, {}
        for guid in env.pairs(env.Ents) do before[guid] = true end
        assert(item.components.deployable:Deploy(point, deployer, 0) == (args[5] ~= nil), prefab .. " deployed: " .. tostring(args[5] == nil))
        for guid, inst in env.pairs(env.Ents) do
            if args[5] and not before[guid] and inst.prefab ~= nil and inst.prefab .. "_item" == prefab then
                entities[ids[inst]], ids[inst] = nil, nil
                name_entity(inst, args[5])
                watched[#watched + 1] = args[5]
            end
        end
    end
    -- The skills of a player from here on, and what skilltree_<character>.lua tells the world: { id, event, skill, ... }.
    function handlers.skills(args)
        local active = {}
        for i = 3, #args do active[args[i]] = true end
        entities[args[1]].components.skilltreeupdater = { IsActivated = function(_, skill) return active[skill] == true end }
        env.TheWorld:PushEvent(args[2], entities[args[1]])
    end
    -- To another season of a world with a clock, as the seasons tell its worldstate.
    function handlers.season(name)
        env.TheWorld:PushEvent("seasontick", { season = name, progress = 0.5, elapseddaysinseason = 5, remainingdaysinseason = 5 })
    end
    -- What a save keeps of it.
    function handlers.save(name) record(entities[name], "save", "GetPersistData", { value = describe((entities[name]:GetPersistData())) }) end
    -- An event as a commander pushes one at its soldiers: { id, event, data }, the data if it has any.
    function handlers.push(args) entities[args[1]]:PushEvent(args[2], args[3]) end
    -- { id }: it leaves the world at once.
    function handlers.remove(name) entities[name]:Remove() end
    -- Sets a trap that lies on the ground, with what ACTIONS.BAIT puts in it, if anything: { trap, bait }.
    function handlers.setTrap(names)
        local trap = entities[names[1]].components.trap
        trap:Set()
        if names[2] then trap:SetBait(entities[names[2]]) end
    end
    -- What ACTIONS.CHECKTRAP does: { trap, doer }.
    function handlers.checkTrap(names) entities[names[1]].components.trap:Harvest(entities[names[2]]) end
    -- { id, data }: as a save restores what the prefab and its components kept.
    function handlers.load(args) entities[args[1]]:SetPersistData(args[2]) end
    function handlers.stackSize(args) entities[args[1]].components.stackable:SetStackSize(args[2]) end
    function handlers.face(args) entities[args[1]].Transform:SetRotation(args[2]) end
    function handlers.moveTo(args) entities[args[1]].Transform:SetPosition(args[2], args[3], args[4]) end
    function handlers.armorCondition(args) entities[args[1]].components.armor:SetCondition(args[2]) end
    local states = {}
    for index, step in ipairs(scene.steps) do
        local kind, value = next(step)
        operations[#operations + 1] = { tick = tick, kind = "step", name = kind, step = index }
        assert(handlers[kind], kind)(value)
        local rows = {}
        for _, config in ipairs(scene.entities) do rows[#rows + 1] = state_of(config.id) end
        for _, id in ipairs(watched) do rows[#rows + 1] = state_of(id) end
        local world = env.TheWorld.state
        local seen = scene.nightmare and { nightmarephase = world.nightmarephase }
            or scene.clock and { phase = world.phase, moonphase = world.moonphase, isfullmoon = world.isfullmoon }
        states[#states + 1] = { step = index, tick = tick, entities = rows,
            world = seen or nil }
    end
    debug.sethook()
    -- Joined into text: a table of every line is slow to hand over.
    local function joined(set)
        local list = {}
        for line in next, set do list[#list + 1] = line end
        table.sort(list)
        return table.concat(list, ",")
    end
    local covered = {}
    for source, sets in next, coverage do
        local file = source:match("^@(.+)$")
        if file and file ~= "scene.lua" then covered[file] = { lines = joined(sets.lines), entered = joined(sets.entered) } end
    end
    return { name = scene.name, operations = operations, states = states, coverage = covered, traits = traits }
end
