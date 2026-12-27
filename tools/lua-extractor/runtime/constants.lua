-- Runs the scripts that define the game's constants and lists every field reachable by name from their globals.
-- read_source(file) gives a script's text, or nil. Returns `path \31 type \31 value` records, separated by \30.
return function(read_source, scripts)
    -- Stands for anything the engine or another script provides. What is calculated from it is not a constant.
    local meta = {}
    local opaque = setmetatable({}, meta)
    for _, name in ipairs({ "index", "call", "add", "sub", "mul", "div", "unm", "concat", "mod", "pow" }) do
        meta["__" .. name] = function() return opaque end
    end
    meta.__newindex = function() end
    meta.__len = function() return 0 end
    meta.__lt = function() return false end
    meta.__le = meta.__lt
    meta.__pairs = function() return next, {} end

    -- Functions of DST's Lua 5.1 that 5.4 dropped.
    table.getn = function(value) return #value end
    math.pow = function(base, exponent) return base ^ exponent end
    local env = {
        assert = assert, error = error, ipairs = ipairs, next = next, pairs = pairs, pcall = pcall, select = select,
        tonumber = tonumber, tostring = tostring, type = type, getmetatable = getmetatable,
        setmetatable = setmetatable, rawget = rawget, rawset = rawset, unpack = table.unpack,
        math = math, string = string, table = table, print = function() end,
        BRANCH = "release",
        IsConsole = function() return false end,
        stringidsorter = function(a, b) return a < b end,
    }
    env._G = env
    local provided = {}
    for name in pairs(env) do provided[name] = true end
    setmetatable(env, { __index = function() return opaque end })

    local allowed, loaded = {}, {}
    for _, name in ipairs(scripts) do allowed[name] = true end
    env.require = function(name)
        if loaded[name] == nil then
            loaded[name] = opaque
            local source = allowed[name] and read_source(name .. ".lua")
            if source then
                local result = assert(load(source, "@" .. name .. ".lua", "t", env))()
                loaded[name] = result == nil and true or result
            end
        end
        return loaded[name]
    end
    for _, name in ipairs(scripts) do env.require(name) end

    local records = {}
    local function add(path, kind, value)
        records[#records + 1] = path .. "\31" .. kind .. "\31" .. value
    end
    local function table_type(value)
        if rawget(env, "Action") and getmetatable(value) == env.Action then return "Action" end
        local kind, count = nil, 0
        for key, item in next, value do
            count = count + 1
            local item_kind = item ~= opaque and type(item) or nil
            if type(key) ~= "number" or (kind and kind ~= item_kind) then return "table" end
            kind = item_kind
        end
        return count > 0 and (kind == "string" or kind == "number") and kind .. "[]" or "table"
    end
    local function visit(path, value, depth)
        local kind = type(value)
        if value == opaque or kind == "function" then return end
        if kind ~= "table" then
            add(path, kind, kind == "number" and string.format("%.17g", value) or tostring(value))
            return
        end
        local named = table_type(value)
        add(path, named, "")
        -- An Action's own fields are instance state, and the depth bounds tables that refer to each other.
        if named == "Action" or depth == 4 then return end
        for key, item in next, value do
            if type(key) == "string" and key:match("^[%a_][%w_]*$") then visit(path .. "." .. key, item, depth + 1) end
        end
    end
    for name, value in next, env do
        if type(name) == "string" and not provided[name] and name:match("^[A-Z][A-Z0-9_]*$") then
            visit(name, value, 1)
        end
    end
    return table.concat(records, "\30")
end
