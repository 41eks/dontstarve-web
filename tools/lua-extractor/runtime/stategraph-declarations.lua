-- Evaluate graph declarations with DST's State, ActionHandler, EventHandler and TimeEvent constructors.
-- No StateGraphInstance is created and none of the entity callbacks run.
return function(env, operations)
    local modules = {}
    for _, op in ipairs(operations) do
        if op.target == "inst" and op.kind == "call" and op.name == "SetStateGraph" then
            modules[assert(op.args[1], "SetStateGraph is missing its module")] = true
        end
    end
    if next(modules) == nil then
        return {}
    end

    local function callback(fn)
        if fn == nil then
            return nil
        end
        local info = debug.getinfo(fn, "S")
        return {
            kind = "graphCallback",
            file = assert(info.source:match("^@(.+)$"), "expected a Lua source callback"),
            startLine = info.linedefined,
            endLine = info.lastlinedefined,
        }
    end

    local function keys(map)
        local result = {}
        for key in pairs(map) do
            table.insert(result, key)
        end
        table.sort(result)
        return result
    end

    local function events(handlers)
        local result = {}
        for _, name in ipairs(keys(handlers)) do
            local handler = handlers[name]
            table.insert(result, { name = name, declaration = handler.defline, callback = callback(handler.fn) })
        end
        return result
    end

    env.debug = { getinfo = debug.getinfo }
    env.ModManager = {
        GetPostInitData = function() return {} end,
        GetPostInitFns = function() return {} end,
    }
    -- Graph construction needs stable action identities, including actions absent from the prefab recorder.
    setmetatable(env.ACTIONS, { __index = function(actions, name)
        local action = { name = "ACTIONS." .. name }
        rawset(actions, name, action)
        return action
    end })
    env.require("stategraph")
    -- ActionHandler wraps a literal destination in a closure. Keep the source argument so it stays a literal.
    local action_arguments = {}
    local action_metatable = getmetatable(env.ActionHandler)
    local make_action = action_metatable.__call
    action_metatable.__call = function(class, action, state, condition)
        local caller = debug.getinfo(2, "Sl")
        local handler = make_action(class, action, state, condition)
        action_arguments[handler] = {
            state = state,
            declaration = string.format("%s:%d", caller.short_src, caller.currentline),
        }
        return handler
    end

    local result = {}
    for _, module in ipairs(keys(modules)) do
        local path = "stategraphs/" .. module
        local graph = env.require(path)
        local states, actions = {}, {}
        for _, name in ipairs(keys(graph.states)) do
            local state = graph.states[name]
            local timeline = {}
            for _, event in ipairs(state.timeline) do
                local frames = event.time / env.FRAMES
                local rounded = math.floor(frames + 0.5)
                table.insert(timeline, {
                    seconds = event.time,
                    frame = math.abs(frames - rounded) < 1e-7 and rounded or nil,
                    declaration = event.defline,
                    callback = callback(event.fn),
                })
            end
            table.insert(states, {
                name = name,
                declaration = state.defline,
                tags = keys(state.tags),
                onenter = callback(state.onenter),
                onexit = callback(state.onexit),
                onupdate = callback(state.onupdate),
                ontimeout = callback(state.ontimeout),
                events = events(state.events),
                timeline = timeline,
            })
        end
        for action, handler in pairs(graph.actionhandlers) do
            local arguments = assert(action_arguments[handler], "Missing ActionHandler declaration")
            local dest = arguments.state
            table.insert(actions, {
                action = assert(action.name, "Expected named ACTIONS identity"),
                declaration = arguments.declaration,
                state = type(dest) == "string" and dest or nil,
                chooseState = type(dest) == "function" and callback(dest) or nil,
                condition = callback(handler.condition),
            })
        end
        table.sort(actions, function(a, b) return a.action < b.action end)
        table.insert(result, {
            file = path .. ".lua",
            name = graph.name,
            declaration = graph.defline,
            initialState = graph.defaultstate,
            states = states,
            events = events(graph.events),
            actions = actions,
        })
    end
    return result
end
