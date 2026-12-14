local run_fixture_step, configure_graph_random, configure_banked_animation local traced_callbacks = setmetatable({}, { __mode = "k" }) local function location(info, line) -- traced_callbacks: graph callbacks and node visits, which have their own operations.
    return { file = assert(info.source:match("^@(.+)$")), line = line or info.linedefined }
end

local function sorted_keys(set)
    local keys = {}
    for key in pairs(set) do
        keys[#keys + 1] = key
    end
    table.sort(keys)
    return keys
end

local function trace_graph(env, graph, emit)
    local function trace_callback(fn, kind, name, detail)
        local source = location(debug.getinfo(fn, "S")) traced_callbacks[fn] = true
        return function(...)
            if detail == nil then
                emit("sg", kind, name, source)
            else
                emit("sg", kind, name, source, detail)
            end
            local results = table.pack(fn(...)) return table.unpack(results, 1, results.n) -- Not a tail call: the call tracer sees this wrapper as the graph callback's caller.
        end
    end
    local function trace_events(events, state)
        for name, handler in pairs(events) do
            handler.fn = trace_callback(handler.fn, "eventHandler", name, state)
        end
    end
    for name, state in pairs(graph.states) do
        if state.onenter then
            state.onenter = trace_callback(state.onenter, "enter", name)
        end
        if state.onexit then
            state.onexit = trace_callback(state.onexit, "exit", name)
        end
        if state.ontimeout then
            state.ontimeout = trace_callback(state.ontimeout, "timeout", name)
        end
        for _, event in ipairs(state.timeline) do
            event.fn = trace_callback(event.fn, "timeline", name, {
                seconds = event.time,
                frame = event.time / env.FRAMES,
            })
        end
        trace_events(state.events, name)
    end
    trace_events(graph.events, graph.name)
end

local function trace_nodes(node, path, emit)
    local visit = node.Visit
    local source = location(debug.getinfo(visit, "S")) traced_callbacks[visit] = true
    node.Visit = function(self)
        local detail = { path = path, before = self.status }
        local entry = emit("brain", "visit", self.name, source, detail)
        visit(self)
        local target = self.currenttarget or self.targ or self.target or self.hunter or (type(self.action) == "table" and self.action.target)
        -- Save the result before BT:Step resets completed children.
        entry.args[1].after = self.status
        entry.args[1].target = type(target) == "table" and target.replayId or nil
    end
    for index, child in ipairs(node.children or {}) do
        trace_nodes(child, path .. "." .. index, emit)
    end
end

local function world_query(env, entities, emit, make_target, sort_one_of)
    local targets = {}
    for _, config in ipairs(entities or {}) do
        local position = env.Vector3(table.unpack(config.position))
        local tags = {}
        for _, tag in ipairs(config.tags or {}) do
            tags[tag] = true
        end
        local target = {
            replayId = config.id,
            components = {},
            GetPosition = function() return position end,
            Transform = { GetWorldPosition = function() return position:Get() end },
            HasTag = function(_, tag) return tags[tag] == true end,
            IsValid = function() return true end,
            Light = config.lightRadius and { GetCalculatedRadius = function() return config.lightRadius end },
        }
        targets[#targets + 1] = make_target and make_target(config, target) or target
    end
    return function(_, x, y, z, radius, must, cant, one_of)
        local origin = env.Vector3(x, y, z)
        local matches, distances = {}, {}
        for _, target in ipairs(targets) do
            local distance = origin:DistSq(target:GetPosition())
            local allowed, any = target:IsValid() and distance <= radius * radius, not one_of or #one_of == 0
            for _, tag in ipairs(must or {}) do
                allowed = allowed and target:HasTag(tag)
            end
            for _, tag in ipairs(cant or {}) do
                allowed = allowed and not target:HasTag(tag)
            end
            for _, tag in ipairs(one_of or {}) do
                any = any or target:HasTag(tag)
            end
            if allowed and any then
                distances[target] = distance
                matches[#matches + 1] = target
            end
        end
        table.sort(matches, function(a, b)
            return distances[a] == distances[b] and a.replayId < b.replayId or distances[a] < distances[b]
        end)
        local ids = {}
        for i, target in ipairs(matches) do
            ids[i] = target.replayId
        end
        local caller = debug.getinfo(2, "Sl"); if sort_one_of and one_of then one_of = { table.unpack(one_of) }; table.sort(one_of) end
        emit("TheSim", "query", "FindEntities", location(caller, caller.currentline),
            { radius = radius, must = must, cant = cant, oneOf = one_of, matches = ids })
        return matches
    end
end

local replay_graph = function(env, recorder, inst, scenario, prefab_file, init_graph_environment, animation_seconds, replay_world, read_action)
    local replay = scenario.replay
    local id, sg_name, brain_module = recorder.entityId(inst)
    for _, op in ipairs(recorder.operations) do
        if op.entity == id and op.target == "inst" and op.kind == "call" then
            if op.name == "SetStateGraph" then
                sg_name = op.args[1]
            elseif op.name == "SetBrain" then
                brain_module = assert(op.args[1], "Replay needs a recorded brain module")
            end
        end
    end
    assert(scenario.master and sg_name, "Replay needs a MasterSim entity with a stategraph")
    init_graph_environment(env)
    env.require("brain")
    env.require("behaviourtree")
    env.table.getn = function(value) return #value end -- Lua 5.1 compatibility for util.lua.
    env.require("util")
    env.require("bufferedaction")
    env.Entity = {} -- entityscript.lua also declares methods on the engine's Entity class.
    env.require("entityscript")

    local tick = 0; configure_graph_random(env, replay)
    local start_tick = replay.startTick or 0
    env.GetTime = function() return env.GetTick() * env.FRAMES end
    env.GetTick = function() return start_tick + tick end
    env.GetTickTime = function() return env.FRAMES end
    env.TheSim.ProfilerPush = function() end
    env.TheSim.ProfilerPop = function() end
    local function emit(target, kind, name, source, ...)
        return recorder.recordReplay(inst, target, kind, name, source, ...)
    end
    local function from_caller()
        local caller = debug.getinfo(3, "Sl")
        return location(caller, caller.currentline)
    end
    local native_transition = env.StateGraphInstance.GoToState
    local operations = recorder.beginReplay({
        tick = function() return tick end,
        -- The native controllers reference their entity and can contain cycles.
        untracedWrites = { pendingtasks = true, sg = true, brain = true, brainfn = true, bufferedaction = true, event_listening = true, event_listeners = true },
    })
    local constructor_mem = inst.sg and recorder.proxyValues(inst.sg).mem inst.sg = nil -- Drop the recorder's stategraph proxy; the constructor's sg.mem writes go to the graph.
    local graph = env.require("stategraphs/" .. sg_name)
    local brain = not replay.stategraphOnly and brain_module and env.require(brain_module:sub(1, -5))
    trace_graph(env, graph, emit)
    env.StateGraphInstance.GoToState = function(self, state, ...)
        local destination = assert(self.sg.states[state], "Unknown state: " .. tostring(state))
        emit("sg", "transition", state, from_caller(), {
            from = self.currentstate and self.currentstate.name,
            tags = sorted_keys(destination.tags),
        })
        return native_transition(self, state, ...)
    end
    local entity = env.EntityScript
    local motion, animation_done, current_clip, make_target, hold_target, remove_target, move_target = { moving = false, running = false }, false
    recorder.extend(inst.entity, nil, { IsValid = function() return inst:IsValid() end }) if replay.scheduler then env.unpack = env.unpack or table.unpack env.toarrayornil = function(...) if select("#", ...) > 0 then return { ... } end end env.require("scheduler") local function scheduled(method, name) return function(self, time, fn, ...) local caller = debug.getinfo(2, "Sl") emit("inst", "call", name, location(caller, caller.currentline), time, fn, ...) return method(self, time, fn, ...) end end local cancel = env.Periodic.Cancel env.Periodic.Cancel = function(task) if task.id == inst.GUID then local at = debug.getinfo(2, "Sl") emit("task", "call", "Cancel", location(at, at.currentline)) end return cancel(task) end recorder.extend(inst, nil, { DoPeriodicTask = scheduled(entity.DoPeriodicTask, "DoPeriodicTask"), DoTaskInTime = scheduled(entity.DoTaskInTime, "DoTaskInTime"), CancelAllPendingTasks = entity.CancelAllPendingTasks }) end -- replay.scheduler: the original scheduler.lua runs the entity's tasks, and the calls and each task's Cancel are recorded; toarrayornil is native, the task arguments or nil.
    recorder.extend(inst, { event_listeners = recorder.replayListeners(inst) }, {
        IsInLimbo = entity.IsInLimbo, GetDistanceSqToInst = entity.GetDistanceSqToInst,
        IsInLight = function() return replay.inLight == true end, IsOnValidGround = function() return true end, -- The replay stands on land (pollinator:CreateFlower).
        IsNearPlayer = function() return replay.nearPlayer == true end,
        IsNear = function(self, target, distance)
            return self:GetPosition():DistSq(target:GetPosition()) < distance * distance
        end,
        GetPositionAdjacentTo = entity.GetPositionAdjacentTo,
        PushEvent = function(self, event, data)
            emit("inst", "event", event, from_caller())
            entity.PushEvent_Internal(self, event, data, false)
        end,
        GetBufferedAction = entity.GetBufferedAction,
        PushBufferedAction = entity.PushBufferedAction,
        PerformBufferedAction = function(self)
            local action = self.bufferedaction
            if action then
                emit("inst", "actionCommit", action.action.name, from_caller(), action.target and action.target.replayId)
            end
            if replay.actionResults then local result = table.pack(entity.PerformBufferedAction(self)) emit("inst", "actionResult", action and action.action.name or "none", from_caller(), result[1] == true) return table.unpack(result, 1, result.n) end return entity.PerformBufferedAction(self)
        end,
        -- Facing has no simulation effect in this recorder.
        FacePoint = recorder.replaySink(inst, "inst", "FacePoint"), DropDeathLoot = recorder.replaySink(inst, "inst", "DropDeathLoot"),
    })
    if inst.AnimState then
        local play = inst.AnimState.PlayAnimation; for clip in pairs(animation_seconds or {}) do if inst.AnimState:IsCurrentAnimation(clip) then current_clip = clip break end end
        recorder.extend(inst.AnimState, nil, {
            PlayAnimation = function(self, clip, ...)
                current_clip = clip
                animation_done = false
                return play(self, clip, ...)
            end,
            AnimDone = function() return animation_done end,
            GetCurrentAnimationLength = function()
                return assert(animation_seconds[current_clip], "No mirrored duration for " .. tostring(current_clip))
            end,
        })
    end
    if inst.Physics then
        recorder.extend(inst.Physics, nil, { Stop = recorder.replaySink(inst, "Physics", "Stop") })
    end
    if inst.components.burnable then
        -- replay.burning: the burnable burns until Extinguish, which is recorded (SGMandrake death puts it out).
        local burning = replay.burning == true
        recorder.extend(inst.components.burnable, nil, {
            IsBurning = function() return burning end,
            Extinguish = function()
                emit("components.burnable", "call", "Extinguish", from_caller())
                burning = false
            end,
        })
    end
    if inst.components.locomotor then
        recorder.extend(inst.components.locomotor, nil, {
            WantsToMoveForward = function() return motion.moving end,
            StopMoving = recorder.replaySink(inst, "components.locomotor", "StopMoving"), Clear = recorder.replaySink(inst, "components.locomotor", "Clear"),
            Stop = function(_, params)
                emit("components.locomotor", "call", "Stop", from_caller())
                motion.moving, motion.running = false, false
                inst:PushEvent("locomote", params)
            end,
            GoToPoint = function(_, ...)
                emit("components.locomotor", "call", "GoToPoint", from_caller(), ...)
                -- Native locomotion usually pushes this from its movement update. There is no pathfinder here.
                if not motion.moving then
                    motion.moving = true
                    inst:PushEvent("locomote")
                end
            end,
            WalkForward = function(_, direct)
                emit("components.locomotor", "call", "WalkForward", from_caller(), direct)
                motion.moving = motion.moving or direct == true
            end,
            -- A replay action is already within reach. The native entity validates and starts it.
            PushAction = function(_, action, run)
                emit("components.locomotor", "actionIntent", action.action.name, from_caller(), {
                    target = action.target and action.target.replayId,
                    run = run,
                })
                inst:PushBufferedAction(action)
            end,
        })
    end
    if replay.animationBanks then configure_banked_animation(inst, recorder, replay.animationBanks, function(clip) current_clip = clip animation_done = false end) end; local targets_by_id, container_step = {} if replay.world then make_target, hold_target, remove_target, move_target, container_step = replay_world(env, recorder, inst, replay, read_action, emit, motion, operations) local raw_make_target = make_target make_target = function(config, target) targets_by_id[config.id] = target return raw_make_target(config, target) end end
    env.TheSim.FindEntities = world_query(env, replay.entities, emit, make_target, replay.trap)
    local coverage, sources = {}, {} for _, path in ipairs(replay.sources or {}) do sources[path] = true end -- replay.sources: other files whose functions the graph calls directly, such as ocean_util.lua's LandFlyingCreature.
    local function hook(event, line)
        local info = debug.getinfo(3, "S") -- Level 3: the hook wrapper below calls this.
        local file = info.source:match("^@(.+)$")
        if not file or not (file == prefab_file or sources[file] or file:match("^stategraphs/") or file:match("^brains/")
            or file:match("^behaviours/") or file == "stategraph.lua" or file == "brain.lua"
            or file == "behaviourtree.lua" or file == "entityscript.lua" or file == "bufferedaction.lua" or file == "actions.lua" or file == "components/eater.lua" or file == "simutil.lua") then
            return
        end
        local entry = coverage[file] or { lines = {}, functions = {} }
        coverage[file] = entry
        if event == "line" then
            entry.lines[line] = true
        else
            entry.functions[info.linedefined] = true
        end
    end
    local previous, mask, count = debug.gethook()
    local trace_call = recorder.traceCalls(inst, function(file) return file == prefab_file or sources[file] == true or file:match("^stategraphs/") ~= nil or file:match("^brains/") ~= nil or file:match("^behaviours/") ~= nil end, traced_callbacks, { StateGraphInstance = env.StateGraphInstance, Brain = env.Brain, BehaviourNode = env.BehaviourNode, BufferedAction = env.BufferedAction }) debug.sethook(function(event, line) hook(event, line) if event ~= "line" then trace_call(event) end end, "clr") -- Function-level calls of the graph, brain, behaviour and prefab files, and the component methods they call.
    entity.SetStateGraph(inst, sg_name) for key, value in pairs(constructor_mem and recorder.proxyValues(constructor_mem) or {}) do inst.sg.mem[key] = value end
    if brain then
        entity.SetBrain(inst, brain)
        if inst.brain and inst.brain.bt then
            trace_nodes(inst.brain.bt.root, "1", emit)
        end
    end
    for _, step in ipairs(replay.steps) do
        if step.advance then
            assert(math.type(step.advance) == "integer" and step.advance > 0, "Advance requires a positive tick count")
            for _ = 1, step.advance do
                tick = tick + 1 if replay.scheduler then env.RunScheduler(env.GetTick()) end -- update.lua runs the scheduler before SGManager and BrainManager.
                env.SGManager:Update(env.GetTick())
                env.BrainManager:Update(env.GetTick())
            end
        elseif step.event then
            for _, key in ipairs(step.dataTargets or {}) do step.data[key] = assert(targets_by_id[step.data[key]], "Unknown replay target " .. tostring(step.data[key])) end inst:PushEvent(step.event, step.data) -- dataTargets: data fields naming replay entities, such as an attacker.
        elseif step.animationDone then
            animation_done = true
            inst:PushEvent(step.animationDone)
        elseif step.holdTarget then
            assert(hold_target, "Holding replay targets requires the world adapter")(step.holdTarget)
        elseif step.drop then
            recorder.runItemCallback(inst, "SetOnDroppedFn")
            inst:PushEvent("ondropped")
        elseif step.goToState then inst.sg:GoToState(step.goToState, step.data) elseif step.target ~= nil then inst.components.combat:SetTarget(step.target and assert(targets_by_id[step.target], "Unknown replay target " .. step.target) or nil) elseif run_fixture_step(step, inst, env, recorder, targets_by_id) or (container_step and container_step(step)) then elseif step.removeTarget then assert(remove_target, "Removing replay targets requires the world adapter")(step.removeTarget) elseif step.moveTarget then assert(move_target, "Moving replay targets requires the world adapter")(table.unpack(step.moveTarget)) elseif step.random then replay.random = step.random elseif step.run then recorder.runComponentCallback(inst, table.unpack(step.run)) else -- goToState: a state an outside caller enters, such as grass.lua morphing into emerge; target: the combat target by replay entity id (false clears it); removeTarget: a target leaves the world; moveTarget: a target stands at a new point; random: the value math.random() returns from here on; run: a component setter's callback with named arguments, as periodicspawner.lua TrySpawn calls onspawn.
            error("Unknown replay step")
        end
    end
    debug.sethook(previous, mask, count)

    local files = {}
    for _, file in ipairs(sorted_keys(coverage)) do
        files[#files + 1] = {
            file = file,
            executedLines = sorted_keys(coverage[file].lines),
            enteredFunctions = sorted_keys(coverage[file].functions),
        }
    end
    -- GoToState mirrors tags via pairs. Each transition already includes the sorted state tags.
    local native_source = debug.getinfo(native_transition, "S")
    local ordered = {}
    for _, op in ipairs(operations) do
        local line = op.source.line
        local mirrors_tag = (op.name == "AddTag" or op.name == "RemoveTag")
            and "@" .. op.source.file == native_source.source
            and line >= native_source.linedefined and line <= native_source.lastlinedefined
        if not mirrors_tag then
            ordered[#ordered + 1] = op
        end
    end
    return { secondsPerTick = env.FRAMES, endTick = tick, coverage = files, operations = ordered }
end

run_fixture_step = function(step, inst, env, recorder, targets)
    if step.locomotor then local locomotor = inst.components.locomotor locomotor[step.locomotor[1]](locomotor, table.unpack(step.locomotor, 2)) return true elseif step.componentCall then local component = inst.components[step.componentCall[1]] local args = {} for index = 3, #step.componentCall do local value = step.componentCall[index] args[#args + 1] = targets[value] or value end component[step.componentCall[2]](component, table.unpack(args)) return true elseif step.callback then -- locomotor: [method, ...args] on the replay entity's locomotor, as the player controller drives it (RunInDirection). componentCall: [component, method, ...args] on the replay entity, an argument naming a replay target passing that target (pollinator:Pollinate of earlier flowers).
        local component, callback = assert(step.callback:match("^([%w_]+)%.([%w_]+)$"))
        inst.components[component][callback](inst)
        return true
    elseif step.worldState then
        local name, value = table.unpack(step.worldState)
        env.TheWorld.state[name] = value
        recorder.runWorldWatcher(inst, name, value)
        return true
    elseif step.bufferedAction then
        local input = step.bufferedAction
        local target = assert(targets[input.target], "Unknown replay target " .. input.target)
        local action = assert(env.ACTIONS[input.name], "Unknown replay action " .. input.name)
        assert(type(action.fn) == "function", "Add " .. input.name .. " to replay.actions")
        action.id = input.name -- actions.lua assigns this when it registers the action table.
        inst.components.locomotor:PushAction(env.BufferedAction(inst, target, action))
        return true
    elseif step.ejectOccupier then
        local target = assert(targets[step.ejectOccupier], "Unknown replay target " .. step.ejectOccupier)
        target.components.sittable:EjectOccupier()
        return true
    end
end

-- A graph-only fixture can choose math.random() without enabling world movement or entity queries.
configure_graph_random = function(env, replay)
    if not replay.world and replay.random ~= nil then
        local seeded_random = env.math.random
        env.math.random = function(...)
            if select("#", ...) == 0 then
                return replay.random
            end
            return seeded_random(...)
        end
    end
end

-- SetBankAndPlayAnimation replaces the current clip just as PlayAnimation does. Its frames come from the active bank.
configure_banked_animation = function(inst, recorder, banks, on_play)
    local anim = inst.AnimState
    local set_bank, play_in_bank, play, original_frames =
        anim.SetBank, anim.SetBankAndPlayAnimation, anim.PlayAnimation, anim.GetCurrentAnimationNumFrames
    local bank, clip
    recorder.extend(anim, nil, {
        SetBank = function(self, name)
            bank = name
            return set_bank(self, name)
        end,
        SetBankAndPlayAnimation = function(self, name, next_clip, ...)
            bank, clip = name, next_clip
            on_play(clip)
            return play_in_bank(self, name, clip, ...)
        end,
        PlayAnimation = function(self, next_clip, ...)
            clip = next_clip
            return play(self, clip, ...)
        end,
        GetCurrentAnimationNumFrames = function(self)
            local frames = banks[bank]
            if frames then
                return assert(frames[clip], "No mirrored frames for " .. bank .. "/" .. tostring(clip))
            end
            return original_frames(self)
        end,
    })
end

return replay_graph
