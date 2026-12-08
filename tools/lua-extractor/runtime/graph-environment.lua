return function(env)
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
end
