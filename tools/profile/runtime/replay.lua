local run_fixture_step, configure_graph_random, configure_banked_animation, configure_looper, motor_child local traced_callbacks = setmetatable({}, { __mode = "k" }) local function location(info, line) -- traced_callbacks: graph callbacks and node visits, which have their own operations.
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
    for _, name in ipairs(sorted_keys(graph.states)) do local state = graph.states[name] -- Sorted: states may share one handler, wrapped once for each in turn.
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

local function world_query(env, entities, emit, make_target, sort_one_of, self_inst, extra_candidates) -- extra_candidates: what the replay created (replay.vine). self_inst: the replay entity is a candidate too, as TheSim:FindEntities finds the caller itself (replay.queryIncludesSelf).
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
            GetPosition = function() return env.Vector3(position:Get()) end, -- EntityScript:GetPosition: a new Point each call (shadowthrall_horns_brain.lua GetFormationPos moves it).
            Transform = { GetWorldPosition = function() return position:Get() end },
            HasTag = function(_, tag) return tags[tag] == true end, HasAllTags = function(self, wanted) for _, tag in ipairs(wanted) do if not self:HasTag(tag) then return false end end return true end, HasAnyTag = function(self, wanted) for _, tag in ipairs(wanted) do if self:HasTag(tag) then return true end end return false end,
            IsValid = function() return true end,
            Light = config.lightRadius and { GetCalculatedRadius = function() return config.lightRadius end },
        }
        targets[#targets + 1] = make_target and make_target(config, target) or target
    end
    return function(_, x, y, z, radius, must, cant, one_of)
        local origin = env.Vector3(x, y, z)
        local matches, distances = {}, {}
        local candidates = { self_inst } table.move(targets, 1, #targets, #candidates + 1, candidates) if extra_candidates then for _, target in ipairs(extra_candidates()) do candidates[#candidates + 1] = target end end for _, target in ipairs(candidates) do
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
            return distances[a] == distances[b] and (a.replayId or "self") < (b.replayId or "self") or distances[a] < distances[b]
        end)
        local ids = {}
        for i, target in ipairs(matches) do
            ids[i] = target.replayId or "self"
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
    env.GetTickTime = function() return env.FRAMES end env.anglediff = env.anglediff or function(a, b) return (a - b + 180) % 360 - 180 end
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
    local graph = env.require("stategraphs/" .. sg_name) if replay.traceRandom then local traced_random = env.math.random env.math.random = function(...) local value = traced_random(...) emit("global", "call", "math.random", from_caller(), ...).returns = { value } return value end end -- traceRandom: each math.random draw, its bounds and result (spider.lua DoSpikeAttack).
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
    local entity = env.EntityScript local persist_values = recorder.proxyValues(inst) if persist_values.persists == nil then persist_values.persists = true end -- entityscript.lua's default persists, which a forced despawn reads (SGlunar_grazer.lua:186).
    local motion, animation_done, current_clip, make_target, hold_target, remove_target, move_target = { moving = false, running = false }, false
    recorder.extend(inst.entity, nil, { IsValid = function() return inst:IsValid() end }) if replay.scheduler then env.unpack = env.unpack or table.unpack env.toarrayornil = function(...) if select("#", ...) > 0 then return { ... } end end env.coroutine = env.coroutine or coroutine env.require("scheduler") local function scheduled(method, name) return function(self, time, fn, ...) local caller = debug.getinfo(2, "Sl") emit("inst", "call", name, location(caller, caller.currentline), time, fn, ...) return method(self, time, fn, ...) end end local cancel = env.Periodic.Cancel env.Periodic.Cancel = function(task) if task.id == inst.GUID then local at = debug.getinfo(2, "Sl") emit("task", "call", "Cancel", location(at, at.currentline)) end return cancel(task) end recorder.extend(inst, nil, { DoPeriodicTask = scheduled(entity.DoPeriodicTask, "DoPeriodicTask"), DoTaskInTime = scheduled(entity.DoTaskInTime, "DoTaskInTime"), CancelAllPendingTasks = entity.CancelAllPendingTasks }) end -- replay.scheduler: the original scheduler.lua runs the entity's tasks, and the calls and each task's Cancel are recorded; toarrayornil is native, the task arguments or nil.
    recorder.extend(inst, { event_listeners = recorder.replayListeners(inst) }, {
        IsInLimbo = entity.IsInLimbo, HasDebuff = (scenario.instanceQueries or {}).HasDebuff == nil and entity.HasDebuff or nil, PushEventImmediate = function(self, event, data) emit("inst", "event", event, from_caller()) return entity.PushEvent_Internal(self, event, data, true) end, GetDistanceSqToInst = entity.GetDistanceSqToInst,
        IsInLight = function() return replay.inLight == true end, IsOnValidGround = function() return true end, IsLightGreaterThan = function(_, level) local caller = debug.getinfo(2, "Sl") local lit = (replay.lightLevel or 0) > level emit("inst", "query", "IsLightGreaterThan", location(caller, caller.currentline), level, lit) return lit end, -- The replay stands on land (pollinator:CreateFlower); `lightLevel` is the light at the replay entity (0 unless given).
        IsNearPlayer = function() return replay.nearPlayer == true end,
        IsNear = function(self, target, distance)
            return target ~= nil and self:GetPosition():DistSq(target:GetPosition()) < distance * distance -- entityscript.lua:1407: no entity is never near.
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
        FacePoint = recorder.replaySink(inst, "inst", "FacePoint"), ForceFacePoint = recorder.replaySink(inst, "inst", "ForceFacePoint"), DropDeathLoot = recorder.replaySink(inst, "inst", "DropDeathLoot"), Hide = recorder.replaySink(inst, "inst", "Hide"), Show = recorder.replaySink(inst, "inst", "Show"), GetDistanceSqToPoint = entity.GetDistanceSqToPoint,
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
    local update_loopers, post_update if replay.looper then make_target, update_loopers, post_update = configure_looper(env, recorder, inst, replay, emit, make_target, animation_seconds, function() return tick end) end env.TheSim.FindEntities = world_query(env, replay.entities, emit, make_target, replay.trap or replay.sortOneOf, replay.queryIncludesSelf and inst or nil, recorder.replayCandidates)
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
    local trace_call = recorder.traceCalls(inst, function(file) return file == prefab_file or sources[file] == true or file:match("^stategraphs/") ~= nil or file:match("^brains/") ~= nil or file:match("^behaviours/") ~= nil end, traced_callbacks, { StateGraphInstance = env.StateGraphInstance, Brain = env.Brain, BehaviourNode = env.BehaviourNode, BufferedAction = env.BufferedAction }) debug.sethook(function(event, line) hook(event, line) if event ~= "line" then trace_call(event) end if previous then previous(event, line, 3) end end, "clr") -- Function-level calls of the graph, brain, behaviour and prefab files, and the component methods they call.
    if replay.switchGraph then local traced = { [sg_name] = true } recorder.extend(inst, nil, { SetStateGraph = function(self, name) emit("inst", "call", "SetStateGraph", from_caller(), name) local next_graph = env.require("stategraphs/" .. name) if not traced[name] then traced[name] = true trace_graph(env, next_graph, emit) end entity.SetStateGraph(self, name) end }) end --[[ switchGraph: a prefab that changes form attaches its other graph and brain for real (pigman.lua SetWerePig, SetNormalPig). ]] entity.SetStateGraph(inst, sg_name) for key, value in pairs( constructor_mem and recorder.proxyValues(constructor_mem) or {}) do inst.sg.mem[key] = value end
    if brain then
        entity.SetBrain(inst, brain) recorder.extend(inst, nil, { SetBrain = function(self, brainfn) local other = replay.switchGraph and recorder.moduleName(brainfn) emit("inst", "call", "SetBrain", from_caller(), brainfn == brain and brain_module or (other and other .. ".lua") or nil) entity.SetBrain(self, brainfn) if self.brain and self.brain.bt then trace_nodes(self.brain.bt.root, "1", emit) end end }) -- A replay SetBrain (shadow_leech.lua ToggleBrain) is recorded and stops or restarts the real brain.
        if inst.brain and inst.brain.bt then
            trace_nodes(inst.brain.bt.root, "1", emit)
        end
    end
    for _, step in ipairs(replay.steps) do
        if step.advance then
            assert(math.type(step.advance) == "integer" and step.advance > 0, "Advance requires a positive tick count")
            for _ = 1, step.advance do
                tick = tick + 1 if replay.scheduler then env.RunScheduler(env.GetTick()) end if update_loopers then update_loopers() end -- update.lua runs the scheduler before SGManager and BrainManager.
                env.SGManager:Update(env.GetTick())
                env.BrainManager:Update(env.GetTick()) if post_update then post_update() end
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
        elseif step.goToState then inst.sg:GoToState(step.goToState, step.dataTarget and assert(targets_by_id[step.dataTarget], "Unknown replay target " .. step.dataTarget) or step.data) elseif step.target ~= nil then inst.components.combat:SetTarget(step.target and assert(targets_by_id[step.target], "Unknown replay target " .. step.target) or nil) elseif run_fixture_step(step, inst, env, recorder, targets_by_id) or (container_step and container_step(step)) then elseif step.removeTarget then assert(remove_target, "Removing replay targets requires the world adapter")(step.removeTarget) elseif step.moveTarget then assert(move_target, "Moving replay targets requires the world adapter")(table.unpack(step.moveTarget)) elseif step.random then replay.random = step.random elseif step.run then for i, value in ipairs(step.run) do local id = type(value) == "string" and value:match("^target:(.+)$") if id then step.run[i] = assert(targets_by_id[id], "Unknown replay target " .. id) end end local _, value = recorder.runComponentCallback(inst, table.unpack(step.run)) if step.capture then emit("components." .. step.run[1], "return", step.run[2], { file = "replay.lua", line = 1 }, value) end else -- run: capture records what the callback returned. goToState: a state an outside caller enters, such as grass.lua morphing into emerge; target: the combat target by replay entity id (false clears it); removeTarget: a target leaves the world; moveTarget: a target stands at a new point; random: the value math.random() returns from here on; run: a component setter's callback with named arguments, as periodicspawner.lua TrySpawn calls onspawn.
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
    if step.worldEvent then if step.worldReturns then recorder.setWorldReturns(step.worldReturns) end recorder.recordReplay(inst, "TheWorld", "event", step.worldEvent, { file = "replay.lua", line = 1 }) recorder.sendEvent(inst, step.worldEvent, env.TheWorld) return true end if step.childEvent then local child = assert(recorder.replayChildren[step.childEvent[1]], "The replay created no such entity") recorder.sendEvent(child, step.childEvent[2], child) return true end if step.height ~= nil then env.replay_height = step.height return true end if step.valid ~= nil then local valid = step.valid recorder.extend(inst, nil, { IsValid = function() return valid end }) return true end if step.asleep ~= nil then local asleep = step.asleep recorder.extend(inst, nil, { IsAsleep = function() return asleep end }) return true elseif step.arrive then inst:PushBufferedAction(assert(env.replay_walk, "Nothing walks: set replay.walkTo")) inst.components.locomotor:Stop() return true elseif step.periodic then recorder.runPeriodicTask(inst) return true elseif step.instanceCall then local args = {} for index, value in ipairs(step.args or {}) do if value ~= "nil" then args[index] = targets[value] or type(value) == "table" and value.vector and env.Vector3(table.unpack(value.vector)) or value end end local returned = inst[step.instanceCall](inst, table.unpack(args, 1, #(step.args or {}))) if step.capture then recorder.recordReplay(inst, "inst", "return", step.instanceCall, { file = "replay.lua", line = 1 }, returned) end return true end if step.locomotor then local locomotor = inst.components.locomotor locomotor[step.locomotor[1]](locomotor, table.unpack(step.locomotor, 2)) return true elseif step.componentCall then local component = inst.components[step.componentCall[1]] local args = {} for index = 3, #step.componentCall do local value = step.componentCall[index] args[#args + 1] = targets[value] or (type(value) == "table" and value.vector and env.Vector3(table.unpack(value.vector))) or value end component[step.componentCall[2]](component, table.unpack(args)) return true elseif step.targetCall then local component = assert(targets[step.targetCall[1]], "Unknown replay target").components[step.targetCall[2]] component[step.targetCall[3]](component, table.unpack(step.targetCall, 4)) return true elseif step.ocean ~= nil then local function ground() return not step.ocean end env.TheWorld.Map.IsPassableAtPoint = ground env.TheWorld.Map.IsVisualGroundAtPoint = ground return true elseif step.instanceField then inst[step.instanceField[1]] = targets[step.instanceField[2]] or step.instanceField[2] return true elseif step.componentField then local value = step.componentField[3] if value == "now" then value = env.GetTime() end inst.components[step.componentField[1]][step.componentField[2]] = targets[value] or value return true elseif step.targetEvent then env.EntityScript.PushEvent_Internal(assert(targets[step.targetEvent[1]], "Unknown replay target " .. step.targetEvent[1]), step.targetEvent[2], {}, false) return true elseif step.sanity then targets[step.sanity[1]].crazy = step.sanity[2] return true elseif step.brainCall then inst.brain[step.brainCall](inst.brain) return true elseif step.collide then recorder.extend(inst.Physics, nil, { GetVelocity = function() return table.unpack(step.velocity) end }) recorder.collisionCallback(inst)(inst, assert(targets[step.collide], "Unknown replay target " .. step.collide)) return true elseif step.callback then -- collide: the engine calls Physics:SetCollisionCallback(fn) with that replay target while the entity moves at `velocity`. callback: a component field called with the entity and `args`. locomotor: [method, ...args] on the replay entity's locomotor, as the player controller drives it (RunInDirection). instanceField: [name, value] written on the replay entity, a value naming a replay target writing that target (spidermutator:Mutate's mutation_target). componentCall: [component, method, ...args] on the replay entity, an argument naming a replay target passing that target (pollinator:Pollinate of earlier flowers).
        local component, callback = assert(step.callback:match("^([%w_]+)%.([%w_]+)$"))
        local args = {} for index, value in ipairs(step.args or {}) do args[index] = targets[value] or value end local returned = inst.components[component][callback](inst, table.unpack(args)) if step.capture then recorder.recordReplay(inst, "components." .. component, "return", callback, { file = "replay.lua", line = 1 }, returned) end
        return true elseif step.removeStateTag then inst.sg:RemoveStateTag(step.removeStateTag) return true elseif step.stateMemory then inst.sg.statemem[step.stateMemory[1]] = step.stateMemory[2] return true -- removeStateTag, stateMemory: what another entity does to this one's graph (lunarthrall_plant.lua Retarget, SGlunarthrall_plant.lua thaw).
    elseif step.worldState then
        local name, value = table.unpack(step.worldState)
        env.TheWorld.state[name] = value
        recorder.runWorldWatcher(inst, name, value)
        return true
    elseif step.bufferedAction then
        local input = step.bufferedAction
        local target = input.target ~= nil and assert(targets[input.target], "Unknown replay target " .. tostring(input.target)) or nil local invobject, point = nil, input.pos and env.Vector3(table.unpack(input.pos)) or nil if input.tossed then local tags = {} for _, tag in ipairs(input.tossed.tags or {}) do tags[tag] = true end invobject = { replayId = input.tossed.id, replica = { inventoryitem = { IsHeldBy = function(_, doer) return doer == inst end } }, components = { complexprojectile = { Launch = recorder.replaySink(inst, "target." .. input.tossed.id .. ".complexprojectile", "Launch") } }, HasTag = function(_, tag) return tags[tag] == true end, IsValid = function() return true end, OnUsedAsItem = function() end } local drop = recorder.replaySink(inst, "components.inventory", "DropItem") recorder.extend(inst.components.inventory, nil, { DropItem = function(self, item, wholestack) drop(self, item.replayId, wholestack) if input.tossed.equipped then inst:PushEvent("unequip", { item = item, eslot = env.EQUIPSLOTS.HANDS }) end return item end }) end if input.used then local tags, used = {}, input.used for _, tag in ipairs(used.tags or {}) do tags[tag] = true end local start, stop = recorder.replaySink(inst, "target." .. used.id .. ".useabletargeteditem", "StartUsingItem"), recorder.replaySink(inst, "target." .. used.id .. ".useabletargeteditem", "StopUsingItem") invobject = { replayId = used.id, prefab = used.prefab, GUID = used.id, _sound = used.sound, AnimState = { GetBuild = function() return used.build end }, GetSkinBuild = function() return used.skinBuild end, replica = { inventoryitem = { IsHeldBy = function(_, doer) return doer == inst end } }, components = { useabletargeteditem = { CanInteract = function() return used.canInteract ~= false end, StartUsingItem = function(self, on, doer) start(self, on.replayId, doer == inst) return used.fails == nil, used.fails end, StopUsingItem = stop } }, HasTag = function(_, tag) return tags[tag] == true end, IsValid = function() return true end, OnUsedAsItem = function() end } local back = recorder.replaySink(inst, "components.inventory", "ReturnActiveActionItem") recorder.extend(inst.components.inventory, nil, { ReturnActiveActionItem = function(self, item) back(self, item.replayId) end }) end -- tossed: the held projectile (id, tags) an action throws to `pos`; its drop and launch are recorded, and an `equipped` one leaves the hand slot whole, as inventory:DropItem unequips it. used: a held useabletargeteditem, whose start (`fails` is its refusal) and stop are recorded.
        local action = assert(env.ACTIONS[input.name], "Unknown replay action " .. input.name)
        assert(type(action.fn) == "function", "Add " .. input.name .. " to replay.actions")
        action.id = input.name -- actions.lua assigns this when it registers the action table.
        inst.components.locomotor:PushAction(env.BufferedAction(inst, target, action, invobject, point))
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
            bank = name; recorder.currentBank = name -- configure_looper's clock reads `<bank>/<clip>` durations with it.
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

-- replay.looper: updatelooper.lua runs in update.lua's order (scheduler, components, stategraphs, brains, PostUpdate), and
-- each entity the replay creates keeps its own position, clip, tasks and validity until Remove.
-- replay.symbols answers AnimState:GetSymbolPosition; a symbol it does not name is not found.
configure_looper = function(env, recorder, inst, replay, emit, make_target, animation_seconds, now)
    local entity, moved_children = env.EntityScript, {} recorder.replayChildren = {} -- childEvent: [n, event] sends the n-th entity a motorMoves replay created an engine event. worldEvent: TheWorld pushes an event, after worldReturns.
    local function source()
        local caller = debug.getinfo(3, "Sl")
        return location(caller, caller.currentline)
    end
    -- The clip's frame counts ticks since PlayAnimation: both run at 30 per second.
    local function clock(object)
        local clip, started, offset = nil, now(), 0
        local play, set_frame = object.PlayAnimation, object.SetFrame
        recorder.extend(object, nil, {
            PlayAnimation = function(self, name, ...)
                clip, started, offset = name, now(), 0
                return play(self, name, ...)
            end,
            SetFrame = function(self, frame)
                started, offset = now(), frame
                return set_frame(self, frame)
            end,
            IsCurrentAnimation = function(_, name) return clip == name end,
            GetCurrentAnimationFrame = function() return now() - started + offset end,
            GetCurrentAnimationLength = function()
                return assert(object == inst.AnimState and recorder.currentBank and animation_seconds[recorder.currentBank .. "/" .. tostring(clip)] or animation_seconds[clip], "No mirrored duration for " .. tostring(clip))
            end,
            GetSymbolPosition = function(_, symbol)
                local at = (replay.symbols or {})[symbol]
                if at == nil then return 0, 0, 0, false end
                return at[1], at[2], at[3], true
            end,
        })
    end
    if inst.AnimState then clock(inst.AnimState) end
    -- combat.lua DoAttack(targ, weapon, projectile, stimuli): the stand-in records only the target.
    local function trace_attack(combat)
        recorder.extend(combat, nil, {
            DoAttack = function(self, target, weapon, projectile, stimuli)
                target = target or self.target
                recorder.recordReplay(self.inst, "components.combat", "call", "DoAttack", source(),
                    target and target.replayId, weapon, projectile, stimuli) if replay.reflects and self.inst == inst then inst:PushEvent("attacked", { attacker = target }) end -- replay.reflects, as in replay-world.lua's DoAttack, which this replaces.
            end,
        })
    end
    if inst.components.combat then trace_attack(inst.components.combat) end
    recorder.setOnCreate(function(child)
        local valid, position = true, env.Vector3(0, 0, 0)
        local function scheduled(name)
            return function(self, time, fn, ...)
                recorder.recordReplay(child, "inst", "call", name, source(), time, fn, ...)
                return entity[name](self, time, fn, ...)
            end
        end
        local add_transform, add_anim_state = child.entity.AddTransform, child.entity.AddAnimState
        local add_component = child.AddComponent
        recorder.extend(child.entity, nil, {
            AddTransform = function(self)
                local transform = add_transform(self)
                local set = transform.SetPosition
                recorder.extend(transform, nil, {
                    SetPosition = function(object, x, y, z)
                        position = env.Vector3(x, y, z)
                        return set(object, x, y, z)
                    end,
                    GetWorldPosition = function() return position:Get() end,
                })
                return transform
            end,
            AddAnimState = function(self)
                local object = add_anim_state(self)
                clock(object)
                return object
            end,
            IsValid = function() return valid end,
            IsVisible = function() return valid end,
        }) if replay.motorMoves then moved_children[#moved_children + 1] = motor_child(recorder, child, env, function() return position end, function(at) position = at end) recorder.replayChildren[#recorder.replayChildren + 1] = child end
        recorder.extend(child, nil, {
            DoTaskInTime = scheduled("DoTaskInTime"),
            DoPeriodicTask = scheduled("DoPeriodicTask"),
            CancelAllPendingTasks = entity.CancelAllPendingTasks,
            StopWallUpdatingComponent = function() end,
            GetPosition = function() return position end,
            IsValid = function() return valid end,
            Remove = recorder.engineCallback(function(self)
                recorder.recordReplay(child, "inst", "call", "Remove", source())
                valid = false
                self:CancelAllPendingTasks()
                local looper = self.components.updatelooper
                if looper then looper:OnRemoveFromEntity() end
            end, "inst.Remove"),
            AddComponent = function(self, name)
                local component = add_component(self, name)
                if name == "combat" then
                    trace_attack(component)
                    local parent = inst.components.combat
                    recorder.extend(component, nil, {
                        CanTarget = function(_, target) return parent:CanTarget(target) end,
                        IsAlly = function() return false end,
                    })
                end
                return component
            end,
        })
    end)
    local make = make_target
    return function(config, target)
        target = make(config, target)
        target.GetDistanceSqToPoint = entity.GetDistanceSqToPoint
        target.PushEventImmediate = function(_, name, data)
            emit("target", "eventImmediate", name, source(), config.id, data)
        end if config.mount then target.components.rider = { mount = { replayId = config.mount } } end -- mount: what the target rides.
        return target
    end, function()
        for _, component in ipairs({ table.unpack(recorder.updatingComponents()) }) do
            if component.inst:IsValid() then component:OnUpdate(env.FRAMES) end
        end
    end, not replay.motorMoves and env.UpdateLooper_PostUpdate or function()
        if env.UpdateLooper_PostUpdate then env.UpdateLooper_PostUpdate() end
        for _, move in ipairs(moved_children) do move() end
    end
end

-- replay.motorMoves: the engine moves an entity the replay creates by its motor velocity along its rotation, a frame's
-- distance after each update. FacePoint, GetAngleToPoint and GetTimeAlive are entityscript.lua's.
motor_child = function(recorder, child, env, get_position, set_position)
    local entity, speed = env.EntityScript, 0
    recorder.extend(child, { spawntime = env.GetTime() }, {
        FacePoint = entity.FacePoint, GetAngleToPoint = entity.GetAngleToPoint, GetTimeAlive = entity.GetTimeAlive,
        GetPhysicsRadius = entity.GetPhysicsRadius,
    })
    local add_physics = child.entity.AddPhysics
    recorder.extend(child.entity, nil, {
        AddPhysics = function(self)
            local physics = add_physics(self)
            local set_motor, teleport = physics.SetMotorVelOverride, physics.Teleport
            recorder.extend(physics, nil, {
                SetMotorVelOverride = function(object, x, y, z)
                    speed = x
                    return set_motor(object, x, y, z)
                end,
                Teleport = function(object, x, y, z)
                    set_position(env.Vector3(x, y, z))
                    return teleport(object, x, y, z)
                end,
            })
            return physics
        end,
    })
    return function()
        if child:IsValid() and speed ~= 0 then
            local at, theta = get_position(), child.Transform:GetRotation() * env.DEGREES
            local distance = speed * env.FRAMES
            set_position(env.Vector3(at.x + distance * math.cos(theta), at.y, at.z - distance * math.sin(theta)))
        end
    end
end

-- { fixture: lua }: a chunk run with the replay entity and the replay targets by id, for inputs the other steps cannot
-- give, such as an action whose invobject is a prefab the chunk spawns. Its own field writes are not recorded. The third
-- argument, answer(object, methods), replaces methods the recorder gives an object, such as an item's GetGrandOwner.
local run_other_step = run_fixture_step
run_fixture_step = function(step, inst, env, recorder, targets)
    if step.fixture then
        assert(load(step.fixture, "@fixture", "t", env))(inst, targets, function(object, methods)
            recorder.extend(object, nil, methods)
        end)
        return true
    end
    return run_other_step(step, inst, env, recorder, targets)
end

return replay_graph
