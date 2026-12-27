-- The types of the values original Lua functions take, return and hold in locals, as the recording runs them.
-- `hook(event, level)` is called from a debug hook; `level` is the frame of the function the event belongs to, counted
-- from `hook` itself. Only functions of original source files are typed: the runtime files are the recorder's stand-ins.
--
-- A value's type is an atom: nil, boolean, number, string; a Lua function as `function@<file>:<line>`, an engine stand-in
-- as `function@engine`; an entity, component, engine part or other recorded proxy as its recorded target; a class
-- instance as its class's module or global name; a global table as `global:<name>`; a plain table by its shape.
local recorder, runtime_files, scenario = ...

local MAX_DEPTH, MAX_KEYS = 2, 40

local function source_file(info)
    return info.source:match("^@(.+)$")
end

local function new_slot()
    return { count = 0, atoms = {} }
end

local function count_atom(slot, atom)
    slot.atoms[atom] = (slot.atoms[atom] or 0) + 1
end

-- Identify the profile's input tables before the sandbox resolves named targets and dispatches events.
-- References survive forwarding through EntityScript and the stategraph. Never tag primitives by equality.
local origins = setmetatable({}, { __mode = "k" })
local function mark_scenario(value)
    if type(value) == "table" and not origins[value] then
        origins[value] = "scenario"
        for _, child in next, value do
            mark_scenario(child)
        end
    end
end
mark_scenario(scenario)

local function is_stub(file)
    return file and (runtime_files[file] or file:match("^stub:"))
end

local proxy_atoms = {
    inst = "EntityScript", entity = "Entity", sg = "StateGraphInstance", ["sg.statemem"] = "statemem",
    ["sg.mem"] = "mem", task = "Periodic", net = "TheWorld.net",
}

local function proxy_atom(info)
    local target = info.target
    if target == nil then
        return info.kind
    end
    local component = target:match("^components%.(.+)$")
    if component then
        return "component:" .. component
    end
    return proxy_atoms[target] or ("engine:" .. target)
end

local function named(value)
    local name = recorder.globalName(value)
    if name then
        return "global:" .. name
    end
end

local function class_atom(metatable)
    local module = recorder.moduleName(metatable)
    if module then
        return module:match("^components/(.+)$") and ("component:" .. module:match("^components/(.+)$")) or ("class:" .. module)
    end
    local name = recorder.globalName(metatable)
    if name then
        return "class:" .. name
    end
    return "object"
end

local add

-- A plain table's shape: its string keys as fields and its sequence as items, merged over every observation.
local function add_shape(slot, value, depth)
    local shape = slot.shape or { count = 0, fields = {}, present = {} }
    slot.shape = shape
    shape.count = shape.count + 1
    local keys, length = 0, #value
    for key, member in pairs(value) do
        keys = keys + 1
        if keys > MAX_KEYS then
            shape.wide = true
            break
        end
        if type(key) == "string" then
            shape.present[key] = (shape.present[key] or 0) + 1
            shape.fields[key] = shape.fields[key] or new_slot()
            add(shape.fields[key], member, depth + 1)
        elseif math.type(key) == "integer" and key >= 1 and key <= length then
            shape.items = shape.items or new_slot()
            add(shape.items, member, depth + 1)
        else
            shape.keys = shape.keys or new_slot()
            add(shape.keys, key, depth + 1)
            shape.values = shape.values or new_slot()
            add(shape.values, member, depth + 1)
        end
    end
end

-- Every original Lua function value the run has seen, by file, first and last line: exploration can call them.
-- A function's upvalues reach the local functions it calls, which no argument ever passes.
local function_values, remembered = {}, setmetatable({}, { __mode = "k" })
local function remember(value)
    local info = debug.getinfo(value, "S")
    local file = source_file(info)
    if file ~= nil and not is_stub(file) and not remembered[value] then
        remembered[value] = true
        local key = file .. ":" .. info.linedefined .. ":" .. info.lastlinedefined
        function_values[key] = function_values[key] or value
        local i = 1
        while true do
            local name, upvalue = debug.getupvalue(value, i)
            if name == nil then
                break
            end
            if type(upvalue) == "function" then
                remember(upvalue)
            end
            i = i + 1
        end
    end
    return info, file
end
recorder.setOnCapture(function(value)
    if type(value) == "function" then
        remember(value)
    end
end)

add = function(slot, value, depth)
    slot.count = slot.count + 1
    local kind = type(value)
    if kind == "function" then
        local info, file = remember(value)
        if file == nil then
            count_atom(slot, "function@c")
        elseif is_stub(file) then
            count_atom(slot, "function@engine")
        else
            count_atom(slot, "function@" .. file .. ":" .. info.linedefined)
        end
        return
    elseif kind ~= "table" then
        count_atom(slot, kind)
        return
    end
    local proxy = recorder.proxyInfo(value)
    if proxy then
        count_atom(slot, proxy_atom(proxy))
        return
    end
    if rawget(value, "replayId") ~= nil then
        count_atom(slot, "EntityScript")
        return
    end
    local metatable = getmetatable(value)
    if metatable ~= nil and metatable == recorder.vector3Class() then
        count_atom(slot, "Vector3")
        return
    end
    local global = named(value)
    if global then
        count_atom(slot, global)
        return
    end
    if metatable ~= nil then
        count_atom(slot, class_atom(metatable))
        return
    end
    if depth >= MAX_DEPTH then
        count_atom(slot, "table")
        return
    end
    count_atom(slot, "{}")
    add_shape(slot, value, depth)
end

-- Keep independent type distributions for each origin. The fields of a supplied table describe that sample.
local function observe(samples, key, value, source)
    local kind = type(value)
    if kind == "table" then
        if origins[value] then
            source = origins[value]
        elseif recorder.proxyInfo(value) or rawget(value, "replayId") ~= nil then
            source = "stub"
        end
    elseif kind == "function" and is_stub(source_file(debug.getinfo(value, "S"))) then
        source = "stub"
    end
    source = source or "runtime"
    local bucket = samples[key] or {}
    samples[key] = bucket
    bucket[source] = bucket[source] or new_slot()
    add(bucket[source], value, 0)
end

-- An entry probe supplies the AST identity before the first statement, even for same-line closures.
-- The hook reads the argument on the probe's call, so inspecting the caller never recursively fires hooks.
local functions = {}
local by_function = setmetatable({}, { __mode = "k" })
recorder.typeEntry = function(id) return id end

-- Record the exact arity as well as each returned value. Missing trailing positions are not explicit nils.
local function returned(entry, level, source)
    level = level + 1
    local transfer = debug.getinfo(level, "r")
    entry.returned = (entry.returned or 0) + 1
    entry.arities = entry.arities or {}
    local arity = tostring(transfer.ntransfer)
    entry.arities[arity] = (entry.arities[arity] or 0) + 1
    for i = 1, transfer.ntransfer do
        local _, value = debug.getlocal(level, transfer.ftransfer + i - 1)
        if source == "stub" and type(value) == "table" and not origins[value] and not recorder.moduleName(value) then
            origins[value] = "stub"
        end
        observe(entry.returns, i, value, source)
    end
end

-- A direct call from an indexed Lua function into the sandbox. Keep even scalar returns at this boundary,
-- where the caller and source line are known, independently of subsequent reads of a local.
local function stub_return(level)
    level = level + 1
    local caller = debug.getinfo(level + 1, "fl")
    local entry = caller and by_function[caller.func]
    if not entry then
        return
    end
    local info = debug.getinfo(level, "Snt")
    local file = source_file(info)
    if info.istailcall or not is_stub(file) or info.namewhat == "metamethod" then
        return
    end
    local name = info.name or "?"
    local key = caller.currentline .. ":" .. name .. "@" .. file .. ":" .. info.linedefined
    entry.stubReturns = entry.stubReturns or {}
    local call = entry.stubReturns[key] or { line = caller.currentline, name = name, file = file,
        defined = info.linedefined, returns = {} }
    entry.stubReturns[key] = call
    returned(call, level, "stub")
end

-- An exploration call may loop or wait: it stops after `budget` hook events. Every loop iteration in Lua raises a line
-- event and every call a call event, so the budget always runs out. A count hook does not: Lua 5.4 resets the count
-- even while a hook runs (luaG_traceexec), and then luaD_hook skips the call, so a count that falls inside the line
-- hook's own instructions is lost. In `while true do end` that happens every time when the count and the loop's
-- period through the hook line up. Only an explored function's events stop it, not those of explore itself.
local budget

local function spend(level)
    budget = budget - 1
    if budget < 0 and source_file(debug.getinfo(level + 1, "S")) ~= "types.lua" then
        budget = nil
        error("exploration budget exhausted", 0)
    end
end

local function hook(event, level)
    if budget then
        spend(level)
    end
    local info = debug.getinfo(level, "fu")
    if info == nil then
        return
    end
    local entry = by_function[info.func]
    if event == "call" and info.func == recorder.typeEntry then
        local _, key = debug.getlocal(level, 1)
        level = level + 1
        info = debug.getinfo(level, "Suft")
        entry = functions[key]
        if entry == nil then
            entry = { file = source_file(info), line = info.linedefined, last = info.lastlinedefined,
                calls = 0, params = {}, returns = {}, locals = {} }
            functions[key] = entry
        end
        by_function[info.func] = entry
        entry.calls = entry.calls + 1
        -- A tail call has replaced its caller. The next frame belongs to a different call site.
        local caller = not info.istailcall and debug.getinfo(level + 1, "Sf")
        local file = caller and source_file(caller)
        local source
        if caller and (caller.func == recorder.exploreCall or info.func == recorder.exploreConstructor) then
            recorder.exploreConstructor = nil
            source = "auto"
        elseif file == "sandbox.lua" or (caller and (caller.func == recorder.sendEvent
            or caller.func == recorder.runComponentCallback or caller.func == recorder.runComponentField
            or caller.func == recorder.runWorkCallback)) then
            source = "scenario"
        elseif is_stub(file) then
            source = "stub"
        end
        for i = 1, info.nparams do
            local _, value = debug.getlocal(level, i)
            observe(entry.params, i, value, source)
        end
        if info.isvararg then
            local i = 1
            while true do
                local name, value = debug.getlocal(level, -i)
                if name == nil then
                    break
                end
                entry.varargs = entry.varargs or {}
                observe(entry.varargs, i, value, source)
                i = i + 1
            end
        end
    elseif not entry then
        if event == "return" and info.func ~= recorder.typeEntry then
            stub_return(level)
        elseif event == "call" and info.nparams then
            -- A stand-in's function arguments, such as the fn Prefab(name, fn) takes: exploration can call them.
            local source = debug.getinfo(level, "S")
            if is_stub(source_file(source)) then
                for i = 1, info.nparams do
                    local _, value = debug.getlocal(level, i)
                    if type(value) == "function" then
                        remember(value)
                    end
                end
            end
        end
    elseif event == "return" then
        returned(entry, level)
    elseif event == "line" then
        local i = info.nparams + 1
        while true do
            local name, value = debug.getlocal(level, i)
            if name == nil then
                break
            end
            if name:sub(1, 1) ~= "(" then
                observe(entry.locals, name, value)
            end
            i = i + 1
        end
    end
end

-- The exploration's arguments: a plan spec is { entity = "self" | "other" }, { number | string | boolean = v },
-- { point = true }, { fn = "<file>:<line>" }, { table = { fields, items } } or {} for nil. Tables it builds are `auto`.
local function argument(spec, inst)
    if spec.entity == "self" then
        return inst
    elseif spec.entity == "other" then
        return recorder.argument(inst, "tagged:auto")
    elseif spec.number ~= nil then
        return spec.number
    elseif spec.string ~= nil then
        return spec.string
    elseif spec.boolean ~= nil then
        return spec.boolean
    elseif spec.point then
        return recorder.vector3Class()(0, 0, 0)
    elseif spec.fn then
        for key, value in pairs(function_values) do
            if key:sub(1, #spec.fn + 1) == spec.fn .. ":" then
                return value
            end
        end
    elseif spec.table then
        local value = {}
        origins[value] = "auto"
        for name, field in pairs(spec.table.fields or {}) do
            value[name] = argument(field, inst)
        end
        for i, item in ipairs(spec.table.items or {}) do
            value[i] = argument(item, inst)
        end
        return value
    end
    return nil
end

-- The caller of an explored function, so its arguments are labelled `auto`. Not a tail call: the frame must stay.
local function explore_call(fn, ...)
    local results = table.pack(fn(...))
    return results
end
recorder.exploreCall = explore_call

local function function_key(fn)
    local info = debug.getinfo(fn, "S")
    local file = source_file(info)
    return file and (file .. ":" .. info.linedefined .. ":" .. info.lastlinedefined)
end

-- The class of each colon method and constructor: class.lua lists every class in ClassRegistry, with the members it
-- inherited, so a member is the class's own when it differs from the inherited one. Each is remembered as a value.
local function class_members()
    local env = recorder.environment()
    local owners = {}
    for class, inherited in pairs(env and rawget(env, "ClassRegistry") or {}) do
        for name, value in pairs(class) do
            local key = type(value) == "function" and inherited[name] ~= value and function_key(value)
            if key then
                owners[key] = class
                remember(value)
            end
        end
    end
    return owners
end

-- A fresh instance through the class's own __call, as Lua builds one, with its constructor's planned arguments
-- (`constructors`, by function key; the recorded entity when there is none). Its arguments are `auto` too.
local function construct(class, constructors, inst)
    local ctor = rawget(class, "_ctor")
    local specs = ctor and constructors[function_key(ctor)] or { { entity = "self" } }
    local args = {}
    for i, spec in ipairs(specs) do
        args[i] = argument(spec, inst)
    end
    recorder.exploreConstructor = ctor
    local instance = class(table.unpack(args, 1, #specs))
    recorder.exploreConstructor = nil
    return instance
end

-- A colon method runs on a fresh instance of its class; a constructor plan only constructs one.
local function explore_method(plan, class, constructors, inst, fn, ...)
    local instance = construct(class, constructors, inst)
    if not plan.construct then
        return explore_call(fn, instance, ...)
    end
end

-- Call each planned function no scenario called, once its value has been seen, with arguments built from its plan.
-- `plans` is in priority order. A call can reveal more function values, so repeat until a round calls nothing new.
-- Each call has `per_call` hook events and all of them `total`. Returns id -> "ok" or the error.
local function explore(plans, constructors, inst, per_call, total)
    local outcomes, rounds = {}, 0
    local by_key = {}
    for _, plan in ipairs(plans) do
        local key = plan.file .. ":" .. plan.line .. ":" .. plan.last
        by_key[key] = by_key[key] == nil and plan.id or false
    end
    -- A class is in ClassRegistry once its module ran. Require the planned modules the scenario did not load, as
    -- AddComponent and SetBrain would, and remember the functions of the table a module returns (BrainCommon's).
    -- Stategraph files need their own environment, so they are left out.
    local env = recorder.environment()
    for _, plan in ipairs(plans) do
        local module = plan.file:match("^(%a+/[%w_]+)%.lua$")
        if env and module and module:match("^(%a+)/") ~= "stategraphs" and module:match("^(%a+)/") ~= "prefabs" then
            budget = per_call
            local ok, value = pcall(env.require, module)
            budget = nil
            if ok and type(value) == "table" and getmetatable(value) == nil then
                for _, member in pairs(value) do
                    if type(member) == "function" then
                        remember(member)
                    end
                end
            end
        end
    end
    repeat
        local progress = false
        rounds = rounds + 1
        local owners = class_members()
        for _, plan in ipairs(plans) do
            local key = plan.file .. ":" .. plan.line .. ":" .. plan.last
            local entry = functions[plan.id]
            local fn = by_key[key] == plan.id and function_values[key]
            local class = owners[key]
            if (plan.method or plan.construct) and not class then
                fn = nil
            end
            if outcomes[plan.id] == nil and (entry == nil or entry.calls == 0) and fn and total > 0 then
                progress = true
                local args = {}
                for i, spec in ipairs(plan.args) do
                    args[i] = argument(spec, inst)
                end
                budget = per_call
                local ok, err
                if class then
                    ok, err = pcall(explore_method, plan, class, constructors, inst, fn, table.unpack(args, 1, #plan.args))
                else
                    ok, err = pcall(explore_call, fn, table.unpack(args, 1, #plan.args))
                end
                recorder.exploreConstructor = nil
                total = total - (per_call - math.max(budget or 0, 0))
                budget = nil
                outcomes[plan.id] = ok and "ok" or (tostring(err):gsub("^[^:]*:%d+: ", ""))
            end
        end
    until not progress or rounds >= 4 or total <= 0
    return outcomes
end

-- While exploring, a method the sandbox does not stand in for is answered from its TS declaration: `stubSpec(target,
-- method)` (type-explore.mjs) gives the spec of its result, {} for none, or nil when nothing declares it. Fields stay
-- nil, so `inst.sg ~= nil` and the like keep their meaning. The results are `stub` samples, as this file is a stub.
local function stand_ins(inst)
    local cache = {}
    return function(object, key)
        local info = recorder.proxyInfo(object)
        if type(key) ~= "string" or not info or not info.target then
            return nil
        end
        local id = info.target .. ":" .. key
        if cache[id] == nil then
            local spec = stubSpec(info.target, key)
            cache[id] = spec and function() return argument(spec, inst) end or false
        end
        return cache[id] or nil
    end
end

-- While exploring, a global nothing defined yet comes from the DST module that defines it at top level
-- (`globalModule(name)`, type-explore.mjs), as if a file the scenario did not load had required it.
local function lazy_globals(env)
    local metatable = getmetatable(env) or {}
    local previous = metatable.__index
    metatable.__index = function(t, name)
        local module = type(name) == "string" and globalModule(name)
        if module then
            local saved = budget
            budget = nil
            pcall(env.require, module)
            budget = saved
            return rawget(t, name)
        end
    end
    setmetatable(env, metatable)
    return function()
        metatable.__index = previous
    end
end

recorder.explore = function(inst)
    local plans = scenario.explore
    if stubSpec then
        recorder.setOnMissing(stand_ins(inst))
    end
    local env = recorder.environment()
    local restore = globalModule and env and lazy_globals(env)
    recorder.exploreOutcomes = explore(plans.functions, plans.constructors or {}, inst, plans.perCall, plans.total)
    recorder.setOnMissing(nil)
    if restore then
        restore()
    end
end

return { hook = hook, functions = functions, outcomes = function() return recorder.exploreOutcomes end }
