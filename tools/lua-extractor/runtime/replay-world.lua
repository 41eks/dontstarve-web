-- Engine boundaries for open ground and fixture food. AI, graph, action and eater logic use the source modules.
local mutable_storage, add_sittable, track_teleport local function replay_world(env, recorder, inst, replay, read_action, emit, motion, replay_operations)
    env.require("simutil")
    env.STRINGS = env.STRINGS or { UI = { OPTIONS = {} } } -- componentutil.lua reads UI labels while declaring unrelated placement options.
    for _, module in ipairs(replay.requires or {}) do
        env.require(module)
    end
    env.math.atan2 = env.math.atan
    env.IsTeleportingPermittedFromPointToPoint = function() return true end env.bit = env.bit or { bor = function(a, ...) for i = 1, select("#", ...) do a = a | select(i, ...) end return a end, band = function(a, b) return a & b end, bnot = function(a) return ~a end } -- The engine's LuaBitOp, as physics.lua's CollisionMaskBatcher uses it.
    env.TheWorld.Map = { IsAboveGroundAtPoint = function() return true end, IsPassableAtPoint = function() return true end, IsPointInWagPunkArenaAndBarrierIsUp = function() return false end, GetPlatformAtPoint = function() return nil end, IsPointInAnyVault = function() return false end }
    env.TheWorld.Pathfinder.IsClear = function() return true end
    if replay.random ~= nil then
        local seeded_random = env.math.random
        env.math.random = function(...)
            if select("#", ...) == 0 then
                return replay.random
            end
            return seeded_random(...)
        end
    end
    for _, action in ipairs(replay.actions or {}) do
        assert(load(read_action(action), "@actions.lua", "t", env))()
    end

    local set_timeout = env.StateGraphInstance.SetTimeout
    env.StateGraphInstance.SetTimeout = function(self, seconds)
        local caller = debug.getinfo(2, "Sl")
        emit("sg", "setTimeout", self.currentstate.name,
            { file = caller.source:sub(2), line = caller.currentline }, seconds)
        return set_timeout(self, seconds)
    end

    local entity = env.EntityScript
    recorder.extend(inst, nil, {
        ListenForEvent = entity.ListenForEvent,
        RemoveEventCallback = entity.RemoveEventCallback,
        GetAngleToPoint = entity.GetAngleToPoint, IsOnPassablePoint = entity.IsOnPassablePoint,
        ClearBufferedAction = entity.ClearBufferedAction,
    }) local is_entity = entity.is_instance entity.is_instance = function(obj) return obj == inst or is_entity(obj) end if inst.Physics then recorder.extend(inst.Physics, nil, { GetCollisionMask = function() local id = recorder.entityId(inst) for _, list in ipairs({ replay_operations, recorder.operations }) do for i = #list, 1, -1 do local op = list[i] if op.entity == id and op.target == "Physics" and op.name == "SetCollisionMask" then return env.bit.bor(table.unpack(op.args)) elseif op.entity == id and op.target == "Physics" and op.name == "ClearCollisionMask" then return 0 end end end return 0 end }) end -- The replay entity stands in for an EntityScript; GetCollisionMask is the last mask the entity set, in the replay or its construction (physics.lua CollisionMaskBatcher).
    if inst.components.health then
        recorder.extend(inst.components.health, nil, { GetLunarBurnFlags = function() return 0 end })
    end
    if inst.components.inventoryitem then
        recorder.extend(inst.components.inventoryitem, nil, { IsHeld = function(self) return self.owner ~= nil end })
    end
    if inst.components.knownlocations then
        recorder.extend(inst.components.knownlocations, nil, { GetLocation = function(_, name) local at = replay.locations and replay.locations[name] return at and env.Vector3(table.unpack(at)) or nil end })
    end
    if inst.components.eater then
        local eater = env.require("components/eater")(inst)
        local diet
        for _, op in ipairs(recorder.operations) do
            if op.entity == recorder.entityId(inst) and op.target == "components.eater" and op.name == "SetDiet" then
                diet = op.args
            end
        end
        if diet then eater:SetDiet(table.unpack(diet)) end -- Without a recorded SetDiet (the player) the constructor's default diet stays.
        inst.components.eater = eater
    end
    if inst.components.locomotor then
        local goto_point = inst.components.locomotor.GoToPoint
        local function direction(name, run)
            return function(_, angle)
                local caller = debug.getinfo(2, "Sl")
                emit("components.locomotor", "call", name,
                    { file = caller.source:sub(2), line = caller.currentline }, angle)
                local changed = not motion.moving or motion.running ~= run
                motion.moving, motion.running = true, run
                if changed then
                    inst:PushEvent("locomote")
                end
            end
        end
        recorder.extend(inst.components.locomotor, nil, {
            WantsToRun = function() return motion.running end, WantsToMoveForward = function() return motion.moving end,
            IsAquatic = function() return false end,
            CanPathfindOnWater = function() return false end,
            GoToPoint = function(self, point, action, run)
                motion.running = run == true
                return goto_point(self, point, action, run)
            end,
            RunForward = recorder.replaySink(inst, "components.locomotor", "RunForward"),
            RunInDirection = direction("RunInDirection", true),
            WalkInDirection = direction("WalkInDirection", false),
        })
    end

    -- update.lua runs components before stategraphs. Keep forwarding pending movement after a busy state,
    -- as locomotor.lua's OnUpdate does when its intent and stategraph tags differ.
    local update_graphs = env.SGManager.Update
    env.SGManager.Update = function(manager, tick)
        local sg = inst.sg
        local moving = sg:HasStateTag("moving")
        if moving ~= motion.moving or (moving and sg:HasStateTag("running") ~= motion.running) then
            inst:PushEvent("locomote")
        end
        return update_graphs(manager, tick)
    end

    if replay.trackTeleport then track_teleport(recorder, inst, env.Vector3) end; local targets = {}
    local function make_target(config, target)
        targets[config.id] = target
        local valid = true
        target.IsValid = function() return valid end
        target.IsOnPassablePoint = function() return true end
        target.GetCurrentPlatform = function() return nil end
        target.PushEvent = function(_, name)
            local caller = debug.getinfo(2, "Sl")
            emit("target", "event", name, { file = caller.source:sub(2), line = caller.currentline }, config.id)
        end
        target.entity = { IsVisible = function() return valid end, IsValid = target.IsValid }
        if config.sittable then add_sittable(env, target, config, emit) end; if config.food then
            local has_tag = target.HasTag
            target.HasTag = function(self, tag)
                return (tag == "INLIMBO" and self.components.inventoryitem:IsHeld()) or has_tag(self, tag)
            end
            target.components.inventoryitem = { IsHeld = function(self) return self.owner ~= nil end }
            target.components.bait = {}
            target.components.edible = {
                healthvalue = 0,
                GetHealth = function() return 0 end,
                OnEaten = function() end,
                HandleEatRemove = function()
                    valid = false
                    local caller = debug.getinfo(2, "Sl")
                    emit("target", "remove", config.id, { file = caller.source:sub(2), line = caller.currentline })
                end,
            }
        end
        if config.fueled then target.components.fueled = { StartConsuming = recorder.replaySink(inst, "target." .. config.id .. ".fueled", "StartConsuming"), StopConsuming = recorder.replaySink(inst, "target." .. config.id .. ".fueled", "StopConsuming") } end; if config.finiteuses then target.components.finiteuses = { Use = recorder.replaySink(inst, "target." .. config.id .. ".finiteuses", "Use") } target.components.weapon = { attackwear = config.finiteuses } end; return target
    end
    local function hold_target(id)
        local target = assert(targets[id], "Unknown replay target " .. id)
        local item = assert(target.components.inventoryitem, "Replay target is not an item: " .. id)
        item.owner = {}
    end

    -- worldtiledefs.lua:89 PlayFootstep picks its sound from the ground tile, snow, creep and hot rocks under the
    -- entity. The replay has no tile map, so the call is recorded with its arguments.
    env.PlayFootstep = function(_, ...)
        local caller = debug.getinfo(2, "Sl")
        emit("global", "call", "PlayFootstep", { file = caller.source:sub(2), line = caller.currentline }, ...)
    end
    -- GetNearestPlayer answers replay.nearestPlayer, one of the replay entities; FaceAwayFromPoint is recorded only.
    recorder.extend(inst, nil, {
        GetNearestPlayer = function() return replay.nearestPlayer and targets[replay.nearestPlayer] or nil end,
        FaceAwayFromPoint = recorder.replaySink(inst, "inst", "FaceAwayFromPoint"),
    })
    -- A target that leaves the world: queries skip it from then on.
    local function remove_target(id)
        local target = assert(targets[id], "Unknown replay target " .. id)
        target.IsValid = function() return false end
        target.entity.IsValid, target.entity.IsVisible = target.IsValid, target.IsValid
        emit("target", "remove", id, { file = "replay-world.lua", line = debug.getinfo(1, "l").currentline })
    end
    if inst.components.follower then -- follower.lua GetLeader: the replay.leader entity, which stays put; OnLeaderRemoved (follower.lua:35) clears it when removed. Each call is recorded with its caller.
        recorder.extend(inst.components.follower, nil, {
            GetLeader = function() local caller = debug.getinfo(2, "Sl") emit("components.follower", "call", "GetLeader", { file = caller.source:sub(2), line = caller.currentline }) local leader = replay.leader and assert(targets[replay.leader], "Unknown replay leader " .. replay.leader) return leader and leader:IsValid() and leader or nil end,
        })
    end
    if replay.containerItems then
        local slots = {}
        for slot, prefab in ipairs(replay.containerItems) do
            slots[slot] = recorder.argument(inst, "item:" .. prefab .. ":")
        end
        recorder.extend(inst.components.container, nil, {
            GetNumSlots = function() return #replay.containerItems end,
            GetItemInSlot = function(_, slot) return slots[slot] end,
            RemoveItem = function(_, item)
                for slot, candidate in pairs(slots) do
                    if item == candidate then slots[slot] = nil; return item end
                end
            end,
        })
    end
    return make_target, hold_target, remove_target, function(id, x, y, z) local target, position = assert(targets[id], "Unknown replay target " .. id), env.Vector3(x, y, z) target.GetPosition = function() return position end target.Transform = { GetWorldPosition = function() return position:Get() end } emit("target", "move", id, { file = "replay-world.lua", line = debug.getinfo(1, "l").currentline }, { x, y, z }) end, replay.mutableContainer and mutable_storage(inst, recorder, targets, replay.mutableContainer) -- moveTarget: a target, such as a leader, stands at a new point.
end

-- Model storage input and event ordering from components/container.lua.
mutable_storage = function(inst, recorder, targets, count)
    local slots, open = {}, false
    recorder.extend(inst.components.container, { canbeopened = true }, {
        IsOpen = function() return open end,
        FindItem = function(_, test)
            for slot = 1, count do
                if slots[slot] and test(slots[slot]) then return slots[slot] end
            end
        end,
        Open = function(self)
            if self.canbeopened and not open then
                open = true
                inst:PushEvent("onopen")
                if self.onopenfn then self.onopenfn(inst) end
            end
        end,
        Close = function(self)
            if open then
                open = false
                if self.onclosefn then self.onclosefn(inst) end
                inst:PushEvent("onclose")
            end
        end,
    })
    return function(step)
        local change = step.container
        if not change then return false end
        local container = inst.components.container
        if change.open ~= nil then
            if change.open then container:Open() else container:Close() end
        else
            local old = slots[change.slot]
            local item = change.item and assert(targets[change.item], change.item)
            slots[change.slot] = item
            if old then inst:PushEvent("itemlose", { slot = change.slot, item = old }) end
            if item then inst:PushEvent("itemget", { slot = change.slot, item = item }) end
        end
        return true
    end
end

-- The fixture supplies position, facing and obstacle geometry. The source component owns occupancy and emits its events.
add_sittable = function(env, target, config, emit)
    local entity, tags = env.EntityScript, {}
    local has_tag = target.HasTag
    target.HasTag = function(self, tag)
        local present = tags[tag]
        if present ~= nil then return present end
        return has_tag(self, tag)
    end
    target.AddTag = function(_, tag) tags[tag] = true end
    target.RemoveTag = function(_, tag) tags[tag] = false end
    target.ListenForEvent = entity.ListenForEvent
    target.RemoveEventCallback = entity.RemoveEventCallback
    target.PushEvent = function(self, event, data)
        local caller = debug.getinfo(2, "Sl")
        emit("target", "event", event, { file = caller.source:sub(2), line = caller.currentline }, config.id)
        entity.PushEvent_Internal(self, event, data, false)
    end
    target.Transform.GetRotation = function() return config.rotation or 0 end
    target.GetPhysicsRadius = function() return config.physicsRadius or 0 end
    target.components.sittable = env.require("components/sittable")(target)
    if config.occupier then
        target.components.sittable:SetOccupier({ replayId = config.occupier })
    end
end

-- Keep world position coherent after a teleport. Motor velocities are commands to the engine, not integrated here.
track_teleport = function(recorder, inst, vector)
    local x, y, z = inst.Transform:GetWorldPosition()
    local teleport = inst.Physics.Teleport
    recorder.extend(inst, nil, { GetPosition = function() return vector(x, y, z) end })
    recorder.extend(inst.Transform, nil, { GetWorldPosition = function() return x, y, z end })
    recorder.extend(inst.Physics, nil, {
        Teleport = function(self, x1, y1, z1)
            x, y, z = x1, y1, z1
            return teleport(self, x1, y1, z1)
        end,
    })
end

return replay_world
