-- Engine boundaries for open ground and fixture food. AI, graph, action and eater logic use the source modules.
return function(env, recorder, inst, replay, read_action, emit, motion)
    env.require("simutil")
    env.STRINGS = env.STRINGS or { UI = { OPTIONS = {} } } -- componentutil.lua reads UI labels while declaring unrelated placement options.
    for _, module in ipairs(replay.requires or {}) do
        env.require(module)
    end
    env.math.atan2 = env.math.atan
    env.IsTeleportingPermittedFromPointToPoint = function() return true end
    env.TheWorld.Map = { IsAboveGroundAtPoint = function() return true end, IsPassableAtPoint = function() return true end, IsPointInWagPunkArenaAndBarrierIsUp = function() return false end }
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
    })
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
        eater:SetDiet(table.unpack((assert(diet, "Missing recorded eater diet"))))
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
            WantsToRun = function() return motion.running end,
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

    local targets = {}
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
        if config.food then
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
        return target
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
    if replay.leader then
        recorder.extend(inst.components.follower, nil, {
            GetLeader = function() local leader = assert(targets[replay.leader]); return leader:IsValid() and leader or nil end,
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
    return make_target, hold_target, remove_target
end
