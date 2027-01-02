-- Engine boundaries for open ground and fixture food. AI, graph, action and eater logic use the source modules.
local slot_storage, catchable, mutable_storage, add_sittable, track_teleport, trap_target, trap_lifetime, boss_encounter, player_minds, thrall_plants, vine_tails, bee_army local function replay_world(env, recorder, inst, replay, read_action, emit, motion, replay_operations)
    env.require("simutil")
    env.STRINGS = env.STRINGS or { UI = { OPTIONS = {} } } -- componentutil.lua reads UI labels while declaring unrelated placement options.
    for _, module in ipairs(replay.requires or {}) do
        env.require(module)
    end
    env.math.atan2 = env.math.atan
    env.IsTeleportingPermittedFromPointToPoint = function() return true end if replay.actionIds then for id, action in pairs(env.ACTIONS or {}) do if type(action) == "table" and action.id == nil then action.id = id end end end env.bit = env.bit or { bor = function(a, ...) for i = 1, select("#", ...) do a = a | select(i, ...) end return a end, band = function(a, b) return a & b end, bnot = function(a) return ~a end, bxor = function(a, b) return a ~ b end } -- The engine's LuaBitOp, as physics.lua's CollisionMaskBatcher uses it. replay.actionIds: each symbolic ACTIONS.X gets the engine id X (actions.lua Action.id; SGshadowthrall_horns.lua DoAOEWork COLLAPSIBLE_WORK_ACTIONS[work_action.id]). workable: "none" is a workable without an action, a campfire's NPC_workable (SGshadowthrall_horns.lua DoAOEWork).
    env.TheWorld.Map = { GetVirtualRoomSetNameAtPoint = function() return nil end, IsAboveGroundAtPoint = function() return true end, IsPassableAtPoint = function() return true end, IsPointInWagPunkArenaAndBarrierIsUp = function() return false end, GetPlatformAtPoint = function() return nil end, IsPointInAnyVault = function() return false end, IsPointInVaultRoom = function() return false end, IsPointInVirtualRoomSet = function() return false end, IsPointInCharlieBossArena = function() return false end, IsVisualGroundAtPoint = function() return true end, IsPointNearHole = function() return false end, IsOceanAtPoint = function(map, x, y, z) return not map:IsPassableAtPoint(x, y, z) end, CalcPercentOceanTilesAtPoint = function() return replay.percentOcean end }
    if replay.netComponents then env.TheWorld.net = { components = {} } end env.TheWorld.Pathfinder.IsClear = function() return true end; if replay.trap then trap_lifetime(recorder, inst); recorder.extend(inst.entity, nil, { IsAwake = function() local call = recorder.replaySink(inst, "entity", "IsAwake") call(inst.entity) return not inst:IsAsleep() end }); env.ProfileStatsAdd = recorder.replaySink(inst, "global", "ProfileStatsAdd") end
    if replay.random ~= nil then
        local seeded_random = env.math.random
        env.math.random = function(...)
            if select("#", ...) == 0 then
                if type(replay.random) == "table" then return #replay.random > 1 and table.remove(replay.random, 1) or replay.random[1] end return replay.random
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
        GetAngleToPoint = entity.GetAngleToPoint, IsOnPassablePoint = entity.IsOnPassablePoint, Hide = recorder.replaySink(inst, "inst", "Hide"), Show = recorder.replaySink(inst, "inst", "Show"), StopBrain = entity.StopBrain, RestartBrain = entity.RestartBrain, -- EntityScript:Hide / Show (SGshadowthrall_horns.lua spawndelay), and its own StopBrain / RestartBrain (commonstates.lua AddVoidFallStates).
        ClearBufferedAction = entity.ClearBufferedAction,
    }) local is_entity = entity.is_instance entity.is_instance = function(obj) return obj == inst or (type(obj) == "table" and rawget(obj, "replayInstance") == true) or is_entity(obj) end if inst.Physics then recorder.extend(inst.Physics, nil, { GetCollisionMask = function() local id = recorder.entityId(inst) for _, list in ipairs({ replay_operations, recorder.operations }) do for i = #list, 1, -1 do local op = list[i] if op.entity == id and op.target == "Physics" and op.name == "SetCollisionMask" then return env.bit.bor(table.unpack(op.args)) elseif op.entity == id and op.target == "Physics" and op.name == "ClearCollisionMask" then return 0 end end end return 0 end }) end -- The replay entity stands in for an EntityScript; GetCollisionMask is the last mask the entity set, in the replay or its construction (physics.lua CollisionMaskBatcher).
    if inst.Transform then recorder.extend(inst.Transform, nil, { GetScale = function() local scale = replay.scale or 1 return scale, scale, scale end }) end if replay.replicaHealth then local fields = recorder.proxyValues(inst) fields.replica = fields.replica or {} fields.replica.health = { SetIsDead = recorder.replaySink(inst, "replica.health", "SetIsDead") } end if inst.components.health then -- replicaHealth: SGlavae.lua:306 marks the frozen lavae dead for clients.
        recorder.extend(inst.components.health, nil, { GetLunarBurnFlags = function() return 0 end })
    end
    if inst.components.inventoryitem then
        recorder.extend(inst.components.inventoryitem, nil, { IsHeld = function(self) return self.owner ~= nil end })
    end
    if inst.components.knownlocations and replay.locations ~= "source" then -- locations "source": knownlocations.lua itself (sourceComponents) remembers and answers.
        recorder.extend(inst.components.knownlocations, nil, { GetLocation = function(_, name) local at = replay.locations and replay.locations[name] return at and env.Vector3(table.unpack(at)) or nil end })
    end if replay.combat and inst.components.combat then local combat = inst.components.combat local state = recorder.proxyValues(combat) local function source() local caller = debug.getinfo(3, "Sl") return { file = caller.source:sub(2), line = caller.currentline } end local function valid(target) return target ~= nil and target ~= inst and not target.noncombat and target.entity:IsValid() and target.entity:IsVisible() and not (target.components.health ~= nil and target.components.health:IsDead()) end local function cooldown() return state.laststartattacktime ~= nil and state.laststartattacktime + state.attackperiod > env.GetTime() end local function range_sq(target) local range = (target or state.target):GetPhysicsRadius(0) + state.attackrange return range * range end local function drop() local old = state.target if old ~= nil then emit("components.combat", "call", "DropTarget", source()) state.target = nil state.lasttarget = old inst:PushEvent("droppedtarget", { target = old }) end end local start_attack = combat.StartAttack if replay.hitRange then local set_range = combat.SetRange state.min_attack_period, state.forcefacing = state.attackperiod, true recorder.extend(combat, nil, { TargetIs = function(_, target) return target ~= nil and state.target == target end, IsRecentTarget = function(_, target) return target ~= nil and (target == state.target or target == state.lasttarget) end, GetHitRange = function() return replay.hitRange end, CanHitTarget = function(_, target) local hit = target ~= nil and target:IsValid() and not target:IsInLimbo() and (target.components.combat == nil or target.components.combat.CanBeAttacked == nil or target.components.combat:CanBeAttacked(inst)) if hit then local x1, y1, z1 = target.Transform:GetWorldPosition() local x, y, z = inst.Transform:GetWorldPosition() local range = target:GetPhysicsRadius(0) + replay.hitRange hit = (x1 - x) ^ 2 + (y1 - y) ^ 2 + (z1 - z) ^ 2 <= range * range end emit("components.combat", "call", "CanHitTarget", source(), target and target.replayId) return hit end, --[[ combat.lua:1034-1064 without fire, light or hitarc ]] RestartCooldown = function() emit("components.combat", "call", "RestartCooldown", source()) state.laststartattacktime = env.GetTime() end, ResetCooldown = combat.ResetCooldown or function() emit("components.combat", "call", "ResetCooldown", source()) state.laststartattacktime = nil end, ForceAttack = function(self) emit("components.combat", "call", "ForceAttack", source()) if state.target ~= nil and self:TryAttack() then return true end inst:PushEvent("doattack") end, GetLastAttackedTime = function() return state.lastwasattackedtime end, SetRange = set_range }) recorder.extend(inst, nil, { ForceFacePoint = entity.ForceFacePoint, GetDistanceSqToPoint = entity.GetDistanceSqToPoint }) end recorder.extend(combat, nil, { HasTarget = function() return state.target ~= nil end, InCooldown = cooldown, IsAlly = function(_, guy) local Replica = env.require("components/combat_replica") recorder.proxyValues(inst).replica = recorder.proxyValues(inst).replica or { follower = inst.components.follower, combat = { GetTarget = function() return state.target end } } if guy ~= nil and guy.replica == nil then guy.replica = {} end local ally = Replica.IsAlly(setmetatable({ inst = inst }, Replica), guy) emit("components.combat", "call", "IsAlly", source(), guy and guy.replayId, ally) return ally end, StartAttack = function(self, ...) start_attack(self, ...) state.laststartattacktime = env.GetTime() end, IsValidTarget = function(_, target) return valid(target) end, ValidateTarget = function() if state.target ~= nil then if valid(state.target) then return true end drop() end end, DropTarget = drop, ShareTarget = function(_, target, range, _, maxnum, musttags) emit("components.combat", "call", "ShareTarget", source(), target ~= nil and target.replayId or target, range, maxnum, musttags) end, CanTarget = function(_, target) return valid(target) and not (target:HasTag("INLIMBO") or target:HasTag("notarget") or target:HasTag("debugnoattack")) and not target:HasTag("invisible") end, CalcAttackRangeSq = function(_, target) return range_sq(target) end, BattleCry = function() local t = env.GetTime() if state.nextbattlecrytime == nil or t > state.nextbattlecrytime then state.nextbattlecrytime = t + 5 + env.math.random() * 3 if inst.sg.sg.states.taunt and not inst.sg:HasStateTag("busy") then inst.sg:GoToState("taunt") end end end, GiveUp = function() inst:PushEvent("giveuptarget", { target = state.target }) drop() end, TryAttack = function(_, target) target = target or state.target emit("components.combat", "call", "TryAttack", source(), target and target.replayId) if inst.sg:HasStateTag("attack") then return true end if valid(target) and not cooldown() and (not inst.sg:HasStateTag("busy") or inst.sg:HasStateTag("hit")) and env.distsq(target:GetPosition(), inst:GetPosition()) <= range_sq(target) then inst:PushEvent("doattack", { target = target }) return true end return false end, TryRetarget = function(self) if state.targetfn ~= nil and not (inst.components.health ~= nil and inst.components.health:IsDead()) and not (inst.components.sleeper ~= nil and inst.components.sleeper:IsInDeepSleep()) then local newtarget, forcechange = state.targetfn(inst) if newtarget ~= nil and newtarget ~= state.target and not newtarget:HasTag("notarget") then if forcechange or (state.target ~= nil and state.target:HasTag("structure") and not newtarget:HasTag("structure")) or state.target == nil then self:SetTarget(newtarget) state.lastwasattackedbytargettime = env.GetTime() end end end end, }) if replay.oldTarget then recorder.extend(combat, nil, { SetTarget = function(_, target) emit("components.combat", "call", "SetTarget", source(), target ~= nil and target.replayId or nil) local old = state.target if target ~= old then state.lasttarget = old or state.lasttarget state.target = target if target ~= nil then inst:PushEvent("newcombattarget", { target = target, oldtarget = old }) else inst:PushEvent("droppedtarget", { target = old }) end end end }) end if state.targetfn ~= nil and state.retargetperiod ~= nil then inst:DoPeriodicTask(state.retargetperiod, function() combat:TryRetarget() end, state.retargetperiod * env.math.random()) end end -- replay.combat: combat.lua's queries on the combat stand-in (bee.lua's brains and SGbee).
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
        }) if replay.locomotorUpdates then local loco = inst.components.locomotor for _, name in ipairs({ "GoToPoint", "RunInDirection", "WalkInDirection", "RunForward", "WalkForward", "Stop" }) do local call = loco[name] recorder.extend(loco, nil, { [name] = function(...) motion.updating = name ~= "Stop" return call(...) end }) end end --[[ locomotorUpdates: LocoMotor:StartUpdatingInternal and StopUpdatingInternal (locomotor.lua:365-375). ]] if replay.walkTo then env.ACTIONS.WALKTO = { id = "WALKTO", name = "WALKTO", priority = -4 } recorder.extend(inst.components.locomotor, nil, { PushAction = function(self, action, run) assert(action.action == env.ACTIONS.WALKTO, "walkTo pushes only WALKTO") emit("components.locomotor", "actionIntent", "WALKTO", { file = "replay-world.lua", line = 1 }, { run = run, point = { action:GetActionPoint():Get() } }) env.replay_walk = action self:GoToPoint(action:GetActionPoint(), action, run) end }) end if replay.motorVel then local motor = 0 local function moved(target, name, speed) return function(_, ...) local caller = debug.getinfo(2, "Sl") emit(target, "call", name, { file = caller.source:sub(2), line = caller.currentline }, ...) motor = speed(...) end end recorder.extend(inst.components.locomotor, nil, { RunForward = moved("components.locomotor", "RunForward", function() return inst.components.locomotor.runspeed end) }) recorder.extend(inst.Physics, nil, { SetMotorVel = moved("Physics", "SetMotorVel", function(x) return x end), Stop = moved("Physics", "Stop", function() return 0 end), GetMotorVel = function() local caller = debug.getinfo(2, "Sl") emit("Physics", "return", "GetMotorVel", { file = caller.source:sub(2), line = caller.currentline }, motor, 0, 0) return motor, 0, 0 end }) end -- replay.motorVel: Physics:GetMotorVel returns the speed RunForward (runspeed), SetMotorVel or Stop (0) last gave the motor (SGspider_water moving). replay.walkTo: actions.lua:386 WALKTO has no fn; the locomotor walks to its point (locomotor.lua PushAction).
    end

    -- update.lua runs components before stategraphs. Keep forwarding pending movement after a busy state,
    -- as locomotor.lua's OnUpdate does when its intent and stategraph tags differ.
    local update_graphs = env.SGManager.Update
    env.SGManager.Update = function(manager, tick)
        local sg = inst.sg
        local moving = sg:HasStateTag("moving")
        if (motion.updating or not replay.locomotorUpdates) and (moving ~= motion.moving or (moving and sg:HasStateTag("running") ~= motion.running)) then
            inst:PushEvent("locomote")
        elseif not motion.moving then motion.updating = false end
        return update_graphs(manager, tick)
    end

    if replay.trackTeleport then track_teleport(recorder, inst, env.Vector3) end; if replay.timeAlive then recorder.extend(inst, nil, { GetTimeAlive = function() return replay.timeAlive + (env.GetTick() - (replay.startTick or 0)) * env.FRAMES end }) end if replay.hounded then env.TheWorld.components = env.TheWorld.components or {} env.TheWorld.components.hounded = { SummonSpawn = function(_, pt, radius_override) local caller = debug.getinfo(2, "Sl") emit("TheWorld.components.hounded", "call", "SummonSpawn", { file = caller.source:sub(2), line = caller.currentline }, { pt:Get() }, radius_override) return { components = { follower = { SetLeader = recorder.replaySink(inst, "spawned.follower", "SetLeader") }, combat = {} } } end } end local targets = {} if replay.flies then local flies = replay.flies local function sink(target, name) return recorder.replaySink(inst, target, name) end env.replay_height = flies.height or 0 local at = env.Vector3(inst.Transform:GetWorldPosition()) recorder.extend(inst, nil, { IsNear = entity.IsNear, GetDistanceSqToInst = entity.GetDistanceSqToInst, GetDistanceSqToPoint = entity.GetDistanceSqToPoint, GetPosition = function() return env.Vector3(at.x, env.replay_height, at.z) end }) local set_position, teleport = inst.Transform.SetPosition, inst.Physics.Teleport recorder.extend(inst.Transform, nil, { GetWorldPosition = function() return at.x, env.replay_height, at.z end, SetPosition = function(self, x, y, z) env.replay_height = y return set_position(self, x, y, z) end }) recorder.extend(inst.Physics, nil, { Teleport = function(self, x, y, z) env.replay_height = y return teleport(self, x, y, z) end }) if inst.components.leader then local followers = {} for _, id in ipairs(flies.followers or {}) do followers[#followers + 1] = id end recorder.proxyValues(inst.components.leader).followers = setmetatable({}, { __pairs = function() local index = 0 return function() index = index + 1 local id = followers[index] if id then return targets[id] or id, true end end end }) recorder.extend(inst.components.leader, nil, { CountFollowers = function() return #followers end }) local spawn_prefab = env.SpawnPrefab env.SpawnPrefab = function(name, ...) if name ~= "fruitfly" then return spawn_prefab(name, ...) end sink("global", "SpawnPrefab")(nil, name) local set_leader = sink("spawned.follower", "SetLeader") return { Transform = { SetPosition = sink("spawned.Transform", "SetPosition") }, sg = { GoToState = sink("spawned.sg", "GoToState") }, components = { follower = { SetLeader = function(self, leader) followers[#followers + 1] = {} set_leader(self, leader) end } } } end end if flies.weed then env.WEIGHTED_SEED_TABLE = { [flies.weed] = 1 } local spawn_prefab = env.SpawnPrefab env.SpawnPrefab = function(name, ...) if name ~= flies.weed then return spawn_prefab(name, ...) end sink("global", "SpawnPrefab")(nil, name) return { Transform = { SetPosition = sink("spawned.Transform", "SetPosition") }, SoundEmitter = { PlaySound = sink("spawned.SoundEmitter", "PlaySound") }, PushEvent = function(self, event, data) sink("spawned", event)(self, data.in_soil, data.doer == inst) end } end end end -- timeAlive: inst:GetTimeAlive() at startTick, which then runs on. hounded: the world has hounded.lua, whose SummonSpawn is recorded and answers a hound with a follower.
    local function make_target(config, target)
        targets[config.id] = target
        local valid = true
        target.IsValid = function() return valid end
        target.IsOnPassablePoint = function() return true end if config.methods then local is_entity = env.EntityScript.is_instance env.EntityScript.is_instance = function(obj) return obj == target or is_entity(obj) end target.GetAngleToPoint = env.EntityScript.GetAngleToPoint target.Transform.GetRotation = target.Transform.GetRotation or function() return config.rotation or 0 end end for _, name in ipairs(config.methods or {}) do target[name] = recorder.replaySink(inst, "target." .. config.id, name) end --[[ `methods`: instance functions of the target, recorded with their arguments (daywalker.lua's leech methods); such a target is an EntityScript to is_instance and answers GetAngleToPoint and its `rotation`. ]] if config.timeAlive then target.IsOnValidGround = function() return true end target.GetTimeAlive = function() return config.timeAlive end end -- A target with `timeAlive` stands on land, alive that many seconds (spiderbrain.lua IsFoodValid).
        target.GetCurrentPlatform = function() return nil end target.IsInLimbo = function(self) return self:HasTag("INLIMBO") end -- EntityScript:IsInLimbo: a held food is INLIMBO (lightcrabbrain.lua:41's validfn).
        target.PushEvent = function(_, name)
            local caller = debug.getinfo(2, "Sl")
            emit("target", "event", name, { file = caller.source:sub(2), line = caller.currentline }, config.id)
        end
        target.entity = { IsVisible = function() return valid end, IsValid = target.IsValid } target.GetPhysicsRadius = function(_, default) return config.physicsRadius or default end target.prefab = config.prefab target.noncombat = config.noncombat if config.corpse then target.IsMutating = function() return config.corpse.mutating == true end end if config.asleep ~= nil then target.IsAsleep = function() return config.asleep == true end end if replay.targetDistance then target.GetDistanceSqToPoint = entity.GetDistanceSqToPoint target.GetDistanceSqToInst = entity.GetDistanceSqToInst target.IsNear = entity.IsNear target.GetAngleToPoint = entity.GetAngleToPoint end if target.DoTaskInTime == nil and (config.grogginess ~= nil or config.sleeper ~= nil) then target.DoTaskInTime = function(_, time, callback) local caller = debug.getinfo(2, "Sl") local at = { file = caller.source:sub(2), line = caller.currentline } emit("target", "call", "DoTaskInTime", at, config.id, time, callback) return { Cancel = function() emit("target", "call", "Cancel", at, config.id) end } end end if config.grogginess ~= nil then local knocked = config.grogginess.knockedOut == true target.components.grogginess = { IsKnockedOut = function() return knocked end, AddGrogginess = recorder.replaySink(inst, "target." .. config.id .. ".grogginess", "AddGrogginess") } end if config.sleeper ~= nil then local sleeping = config.sleeper.asleep == true target.components.sleeper = { IsAsleep = function() return sleeping end, AddSleepiness = recorder.replaySink(inst, "target." .. config.id .. ".sleeper", "AddSleepiness") } end -- targetDistance: entityscript.lua's own distance and angle queries read the target's Transform (shadowthrall_horns.lua RetargetFn, SGshadowthrall_horns.lua SetTeamAttackCooldown). grogginess / sleeper: a player knocked out, or a sleeper asleep (lunar_grazer.lua IsTargetSleeping); such a target's DoTaskInTime and its task's Cancel are recorded (SetCloudProtection).
        if config.named then target.components.named = { name = config.named } target.components.inventory = { TransferInventory = recorder.replaySink(inst, "target." .. config.id .. ".inventory", "TransferInventory") } end --[[ named: a named creature whose inventory another takes over (pigman.lua OnMoonTransformed). ]] if config.pickableItem then target.components.inventoryitem = { canbepickedup = true, IsHeld = function() return false end } end; if config.pickable then local pick, picked = recorder.replaySink(inst, "target." .. config.id .. ".pickable", "Pick"), false target.components.pickable = { caninteractwith = true, CanBePicked = function() return not picked end, IsStuck = function() return false end, Pick = function(self, picker) picked = true pick(self, picker) end } end; if config.sittable then add_sittable(env, target, config, emit) end; if config.food then
            local has_tag = target.HasTag
            target.HasTag = function(self, tag)
                return (tag == "INLIMBO" and self.components.inventoryitem:IsHeld()) or has_tag(self, tag)
            end
            target.components.inventoryitem = { canbepickedup = config.pickableItem, IsHeld = function(self) return self.owner ~= nil end }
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
        if config.childspawner then local spawner = "target." .. config.id .. ".childspawner" local go_home, release = recorder.replaySink(inst, spawner, "GoHome"), recorder.replaySink(inst, spawner, "ReleaseAllChildren") target.components.childspawner = { childreninside = config.childspawner.inside or 0, GoHome = function(self, child) go_home(self, child) return true end, ReleaseAllChildren = function(self, target, prefab) release(self, target ~= nil and target.replayId or target, prefab) end } end if config.struck then local struck, at = config.struck, "target." .. config.id target.HasAnyTag = function(self, ...) for _, tag in ipairs(type((...)) == "table" and (...) or { ... }) do if self:HasTag(tag) then return true end end return false end if struck.combat then local attacked = recorder.replaySink(inst, at .. ".combat", "GetAttacked") target.components.combat = { CanBeAttacked = function() return struck.combat.canBeAttacked ~= false end, SuggestTarget = recorder.replaySink(inst, at .. ".combat", "SuggestTarget"), GetAttacked = function(...) attacked(...) if struck.combat.dies then config.health.dead = true end if struck.combat.removed then valid = false end end } end if struck.follower then target.components.follower = { keepleaderonattacked = struck.follower.keepleaderonattacked, GetLeader = function() return targets[struck.follower.leader] end } end if struck.work then local worked, left = recorder.replaySink(inst, at .. ".workable", "WorkedBy"), struck.work.left target.components.workable = { CanBeWorked = function() return left > 0 end, GetWorkAction = function() return struck.work.action and { id = struck.work.action } or nil end, WorkedBy = function(self, worker, numworks) worked(self, worker, numworks) left = left - numworks end } end end if config.burning ~= nil then target.components.burnable = { IsBurning = function() return config.burning end, Ignite = recorder.replaySink(inst, "target." .. config.id .. ".burnable", "Ignite") } end if config.freezable then target.components.freezable = { AddColdness = recorder.replaySink(inst, "target." .. config.id .. ".freezable", "AddColdness") } end if config.ageInDays then target.components.age = { GetAgeInDays = function() return config.ageInDays end } end if config.electricattacks then target.components.electricattacks = {} end if config.fueled then target.components.fueled = { StartConsuming = recorder.replaySink(inst, "target." .. config.id .. ".fueled", "StartConsuming"), StopConsuming = recorder.replaySink(inst, "target." .. config.id .. ".fueled", "StopConsuming") } end; if config.finiteuses then target.components.finiteuses = { Use = recorder.replaySink(inst, "target." .. config.id .. ".finiteuses", "Use") } target.components.weapon = { attackwear = config.finiteuses } end; if config.health then target.components.health = { IsDead = function() return config.health.dead == true end } end; if config.inventory then target.components.inventory = {} end; if config.debuffs then target.HasDebuff = function(_, name) for _, debuff in ipairs(config.debuffs) do if debuff == name then return true end end return false end end; if config.holds then local slots = {} for slot, id in ipairs(config.holds) do slots[slot] = assert(targets[id], "Held replay item must come first: " .. id) slots[slot].components.inventoryitem.owner = target end local store = config.container and "container" or "inventory" target.components[store] = { itemslots = slots, slots = slots, maxslots = #slots, numslots = #slots, GetEquippedItem = function() return nil end, IsThiefProof = function() return config.thiefproof == true end, FindItem = function(_, test) for _, item in pairs(slots) do if test(item) then return item end end end, DropItem = function(_, item, wholestack) local caller = debug.getinfo(2, "Sl") emit("target." .. config.id .. "." .. store, "call", "DropItem", { file = caller.source:sub(2), line = caller.currentline }, item.replayId, wholestack) for slot, held in pairs(slots) do if held == item then slots[slot] = nil end end item.components.inventoryitem.owner = nil return item end } end;  if config.oceanfishable then target.components.oceanfishable = { GetRod = recorder.replaySink(inst, "target." .. config.id .. ".oceanfishable", "GetRod") } target.Remove = function() valid = false local caller = debug.getinfo(2, "Sl") emit("target", "remove", config.id, { file = caller.source:sub(2), line = caller.currentline }) end end; if config.builder then target.components.builder = { KnowsRecipe = function() return config.builder.knows == true end, CanLearn = function() return config.builder.canLearn == true end, UnlockRecipe = recorder.replaySink(inst, "target." .. config.id .. ".builder", "UnlockRecipe") } end; if config.health and config.health.doDelta then target.components.health.DoDelta = recorder.replaySink(inst, "target." .. config.id .. ".health", "DoDelta") end; if config.leader then local Leader = env.require("components/leader") target.components.leader = setmetatable({ itemfollowers = {} }, { __index = function(self, key) if key ~= "followers" then return Leader[key] end local followers = {} for _, id in ipairs(config.leader.followers or {}) do followers[assert(targets[id], "Unknown replay follower " .. id)] = true end rawset(self, "followers", followers) return followers end }) end; if config.combat then local Combat = env.require("components/combat") target.components.combat = setmetatable({}, { __index = function(_, key) if key == "target" and config.combat.target == "self" then return inst elseif key == "target" then return config.combat.target and assert(targets[config.combat.target], "Unknown replay target " .. config.combat.target) elseif key == "defaultdamage" then return config.combat.defaultdamage end return Combat[key] end }) end; if config.userid then target.userid = config.userid target.isplayer = true target.AddComponent = function(self, name) env.SourceModifierList = env.SourceModifierList or env.require("util/sourcemodifierlist") emit("target", "call", "AddComponent", { file = "replay-world.lua", line = 1 }, config.id, name) local component = env.require("components/" .. name)(self) self.components[name] = component if component.ents then setmetatable(component.ents, { __pairs = function(ents) local keys = {} for key in next, ents do keys[#keys + 1] = key end table.sort(keys) local index = 0 return function() index = index + 1 return keys[index], ents[keys[index]] end end }) end end target.ListenForEvent = env.EntityScript.ListenForEvent end if config.workable then target.components.workable = { action = config.workable ~= "none" and env.ACTIONS[config.workable] or nil, CanBeWorked = function() return true end, GetWorkAction = function(self) return self.action end, Destroy = recorder.replaySink(inst, "target." .. config.id .. ".workable", "Destroy"), WorkedBy = config.worked and recorder.replaySink(inst, "target." .. config.id .. ".workable", "WorkedBy") or nil, WorkedBy_Internal = config.toolWork and recorder.replaySink(inst, "target." .. config.id .. ".workable", "WorkedBy_Internal") or nil, ShouldRecoil = config.toolWork and function(_, _, _, numworks) return false, numworks end or nil } end if config.timers then local timers = {} for _, name in ipairs(config.timers) do timers[name] = true end target.components.timer = { TimerExists = function(_, name) return timers[name] == true end, StopTimer = function(_, name) timers[name] = nil end } end if config.grouptargeter then target.IsNear = function(self, other, distance) return self:GetPosition():DistSq(other:GetPosition()) < distance * distance end local group = env.require("components/grouptargeter")({ ListenForEvent = function() end, RemoveEventCallback = function() end }) target.components.grouptargeter = group setmetatable(group.targets, { __pairs = function(list) local keys = {} for key in next, list do keys[#keys + 1] = key end table.sort(keys, function(a, b) return a.replayId < b.replayId end) local index = 0 return function() index = index + 1 return keys[index], list[keys[index]] end end }) for _, id in ipairs(config.grouptargeter) do group:AddTarget(assert(targets[id], "Unknown grouptargeter target " .. id)) end end if config.farmplant then local plant, tend = config.farmplant, recorder.replaySink(inst, "target." .. config.id .. ".farmplanttendable", "TendTo") local stress = { stressors = { happiness = plant.happiness } } target.components.farmplantstress = stress local stressed, tendable = recorder.replaySink(inst, "target." .. config.id .. ".farmplantstress", "SetStressed"), recorder.replaySink(inst, "target." .. config.id .. ".farmplanttendable", "SetTendable") stress.SetStressed = function(self, name, value, doer) stressed(self, name, value, doer) self.stressors[name] = value end if plant.tendable ~= nil then target.components.growable = { GetCurrentStageData = function() return { tendable = plant.tendable } end } end target.components.farmplanttendable = { SetTendable = tendable, TendTo = function(self, doer) tend(self, doer) if not stress.stressors.happiness then return nil end stress.stressors.happiness = false return true end } end; if config.soil then target.Remove = function() valid = false local caller = debug.getinfo(2, "Sl") emit("target", "remove", config.id, { file = caller.source:sub(2), line = caller.currentline }) end end; if config.planttarget then target.planttarget = assert(targets[config.planttarget], "Unknown planttarget " .. config.planttarget) end if config.targeting then target.IsTargetedByOther = function(_, _, other) local caller = debug.getinfo(2, "Sl") local taken = false for _, id in ipairs(config.targeting) do taken = taken or other == targets[id] end emit("target", "call", "IsTargetedByOther", { file = caller.source:sub(2), line = caller.currentline }, config.id, other.replayId, taken) return taken end end; if config.aggro then local set_target = recorder.replaySink(inst, "target." .. config.id .. ".combat", "SetTarget") target.components.combat = { TargetIs = function(_, other) return config.aggro.self == true and other == inst end, CanTarget = function() return config.aggro.canTarget ~= false end, SetTarget = set_target } end if replay.trap then trap_target(env, recorder, inst, config, target, emit, function() valid = false end) end; if config.teammate then local mate, at = config.teammate, "target." .. config.id local override, suggest, set_target = recorder.replaySink(inst, at .. ".combat", "OverrideCooldown"), recorder.replaySink(inst, at .. ".combat", "SuggestTarget"), recorder.replaySink(inst, at .. ".combat", "SetTarget") target.sg = { mem = { lastattack = mate.lastattack }, statemem = { devoured = mate.devoured and targets[mate.devoured] }, HasStateTag = function(_, tag) for _, own in ipairs(mate.stateTags or {}) do if own == tag then return true end end return false end } target.components.combat = { target = mate.target and targets[mate.target], GetCooldown = function() return mate.cooldown or 0 end, OverrideCooldown = function(self, cd) override(self, cd) end, SuggestTarget = function(self, guy) suggest(self, guy and guy.replayId or guy) end, SetTarget = function(self, guy) set_target(self, guy and guy.replayId or guy) self.target = guy end } end if config.devourable then local devoured, at = false, "target." .. config.id target.replayInstance = true local handle, attacked = recorder.replaySink(inst, at .. ".sg.currentstate", "HandleEvent"), recorder.replaySink(inst, at .. ".combat", "GetAttacked") target.HasAnyTag = function(self, ...) for _, tag in ipairs({ ... }) do if self:HasTag(tag) then return true end end return false end target.sg = { statemem = {}, HasStateTag = function(_, tag) return tag == "devoured" and devoured end, currentstate = { HandleEvent = function(self, sg, name, data) handle(self, name, data) if name == "spitout" then devoured = false sg.statemem.attacker = nil end end } } target.components.combat = { GetAttacked = attacked } target.PushEventImmediate = function(_, name, data) local caller, attacker = debug.getinfo(2, "Sl"), data and data.attacker if name == "devoured" then devoured = true target.sg.statemem.attacker = attacker end emit("target", "eventImmediate", name, { file = caller.source:sub(2), line = caller.currentline }, config.id, data) end end return target -- aggro: { self, canTarget }: a combat that targets the replayed entity (self) and may target others, whose SetTarget is recorded (SGshadowtentacle DoAttack). farmplant: { happiness, tendable }: farmplantstress's happiness stressor, which a recorded TendTo clears once, and the growable stage's tendable (no growable when omitted). childspawner: a hive that took the bee out (childspawner.lua:701 GoHome finds it outside); burning: burnable:IsBurning; electricattacks: an attacker whose attacks electrocute (commonstates.lua:206). health: { dead } answers health:IsDead(); inventory: an empty inventory component (frog.lua retargetfn tests both). oceanfishable: an ocean fish nobody is reeling in (GetRod recorded, nil) whose Remove is recorded (SGspider_water eat). builder: { knows, canLearn } answer KnowsRecipe and CanLearn, and UnlockRecipe is recorded (spider.lua OnStartLeashing). health: { doDelta = true } also records DoDelta; leader: { followers } runs leader.lua's own methods over those targets; combat: { target } runs combat.lua's own methods with that target (or none) as combat.target (spider.lua DoHeal). teammate: shadowthrall_hands / _wings as the horns read them through entitytracker: sg.mem.lastattack, attack state tags, a combat target and cooldown, with OverrideCooldown, SuggestTarget and SetTarget recorded (SGshadowthrall_horns.lua SetTeamAttackCooldown, shadowthrall_horns_brain.lua IsTheirTurnToAttack). devourable: a player whose SGwilson enters "devoured" on PushEventImmediate("devoured") with the attacker in statemem, is an EntityScript instance (DoAOEAttack returns it), takes GetAttacked while held and leaves it on the spitout its current state handles (SGshadowthrall_horns.lua DoAOEAttack, DoChew, DoSpitOut).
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
        GetNearestPlayer = function() local nearest = replay.nearestPlayer and targets[replay.nearestPlayer] or nil if nearest == nil then return nil end return nearest, nearest:GetPosition():DistSq(inst:GetPosition()) end, -- and its distance squared, as entityscript.lua's.
        FaceAwayFromPoint = recorder.replaySink(inst, "inst", "FaceAwayFromPoint"),
    })
    -- A target that leaves the world: queries skip it from then on.
    local function remove_target(id)
        local target = assert(targets[id], "Unknown replay target " .. id)
        target.IsValid = function() return false end
        target.entity.IsValid, target.entity.IsVisible = target.IsValid, target.IsValid
        emit("target", "remove", id, { file = "replay-world.lua", line = debug.getinfo(1, "l").currentline })
    end
    if replay.home then inst.components.homeseeker = setmetatable({ HasHome = function(self) local home = self.home return home ~= nil and not (home.components.burnable ~= nil and home.components.burnable:IsBurning()) end }, { __index = function(_, key) if key == "home" then return assert(targets[replay.home], "Unknown replay home " .. replay.home) end end }) end if inst.components.follower and recorder.proxyValues(inst.components.follower) then -- replay.home: homeseeker.home is that replay entity, read lazily; HasHome is homeseeker.lua:14. follower.lua GetLeader: the replay.leader entity, which stays put; OnLeaderRemoved (follower.lua:35) clears it when removed. Each call is recorded with its caller.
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
    if replay.slotStorage then make_target = catchable(emit, make_target, remove_target) end if replay.encounter then make_target = boss_encounter(env, recorder, inst, replay, emit, make_target) end if replay.minds then make_target = player_minds(env, recorder, inst, replay, emit, make_target) end if replay.thrall then make_target = thrall_plants(env, recorder, inst, replay, emit, make_target) end if replay.vine then make_target = vine_tails(env, recorder, inst, replay, emit, make_target) end if replay.army then make_target = bee_army(env, recorder, inst, replay, emit, make_target) end return make_target, hold_target, remove_target, function(id, x, y, z) local target, position = assert(targets[id], "Unknown replay target " .. id), env.Vector3(x, y, z) target.GetPosition = function() return env.Vector3(position:Get()) end target.Transform = { GetWorldPosition = function() return position:Get() end } emit("target", "move", id, { file = "replay-world.lua", line = debug.getinfo(1, "l").currentline }, { x, y, z }) end, replay.slotStorage and slot_storage(env, inst, recorder, replay) or replay.mutableContainer and mutable_storage(inst, recorder, targets, replay.mutableContainer) -- moveTarget: a target, such as a leader, stands at a new point.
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

-- Engine stand-ins for a catchable target. The original Trap component selects and settles it.
trap_target = function(env, recorder, inst, config, target, emit, remove)
    target.IsInLimbo = function() return false end
    target.Remove = function()
        local caller = debug.getinfo(2, "Sl")
        emit("target", "call", "Remove", { file = caller.source:sub(2), line = caller.currentline }, config.id)
        remove()
    end
    if config.trappable then
        target.components.inventoryitem = { trappable = true }
        target.components.perishable = { perishremainingtime = config.perishTime }
    end
end


-- EntityScript:Remove finally retires the entity; SGManager skips invalid entities and their pending events.
trap_lifetime = function(recorder, inst)
    local valid, remove = true, inst.Remove
    recorder.extend(inst, nil, {
        IsValid = function() return valid end,
        Remove = function(self)
            remove(self)
            valid = false
            self:CancelAllPendingTasks()
        end,
    })
end

-- replay.encounter: what a boss asks of the world and does to it (dragonfly.lua). Replay entities tagged `player` are
-- AllPlayers. One with `spawn: 'lavae'` enters the world when SpawnPrefab makes that prefab, in the order listed.
boss_encounter = function(env, recorder, inst, replay, emit, make_target)
    local entity = env.EntityScript
    local function source()
        local caller = debug.getinfo(3, "Sl")
        return { file = caller.source:sub(2), line = caller.currentline }
    end
    local function sink(target, name)
        return function(_, ...)
            local args = table.pack(...)
            for i = 1, args.n do
                if type(args[i]) == "table" and args[i].replayId then args[i] = args[i].replayId end
            end
            emit(target, "call", name, source(), table.unpack(args, 1, args.n))
        end
    end
    env.AllPlayers = {}
    -- Tables keyed by entity are walked in the order of the replay ids, so recordings do not depend on addresses.
    local function ordered(list)
        return setmetatable(list, { __pairs = function(self)
            local keys = {}
            for key in next, self do keys[#keys + 1] = key end
            table.sort(keys, function(a, b) return a.replayId < b.replayId end)
            local index = 0
            return function() index = index + 1 return keys[index], self[keys[index]] end
        end })
    end
    if inst.components.grouptargeter then ordered(inst.components.grouptargeter.targets) end
    if inst.components.rampingspawner then ordered(inst.components.rampingspawner.spawns) end
    for _, name in ipairs({ "rampingspawner", "groundpounder" }) do
        if inst.components[name] then recorder.setReference(inst.components[name], recorder.entityId(inst), "components." .. name) end
    end
    env.TheWorld.Map.IsSurroundedByWater = function() return replay.surroundedByWater == true end
    env.TheWorld.Map.IsLandTileAtPoint = function() return true end
    env.TheWorld.Map.IsDockAtPoint = function() return false end
    env.LaunchAt = function(...) sink("global", "LaunchAt")(nil, ...) end
    env.AwardRadialAchievement = function(name) emit("global", "call", "AwardRadialAchievement", source(), name) end
    local fields = recorder.proxyValues(inst)
    if fields.persists == nil then fields.persists = true end -- entityscript.lua's default.
    env.TheSim.GetTickTime = function() return env.FRAMES end
    recorder.extend(inst, nil, { StartThread = sink("inst", "StartThread") }) -- simutil.lua ErodeAway fades in a thread.
    for _, op in ipairs(recorder.operations) do -- health.lua SetMaxHealth writes maxhealth, which SoftReset reads.
        if op.entity == recorder.entityId(inst) and op.target == "components.health" and op.name == "SetMaxHealth" then
            recorder.proxyValues(inst.components.health).maxhealth = op.args[1]
        end
    end
    if inst.components.moisture then recorder.proxyValues(inst.components.moisture).maxmoisture = 100 end -- moisture.lua's default.
    if inst.components.combat then
        recorder.extend(inst.components.combat, nil, { EnableAreaDamage = sink("components.combat", "EnableAreaDamage") })
    end
    local waiting = {}
    local spawn_prefab = env.SpawnPrefab
    env.SpawnPrefab = function(name, ...)
        local list = waiting[name]
        if list == nil then return spawn_prefab(name, ...) end
        local target = assert(table.remove(list, 1), "No replay entity left to spawn as " .. name)
        emit("global", "call", "SpawnPrefab", source(), name, target.replayId)
        target.enter()
        return target
    end
    return function(config, target)
        target = make_target(config, target)
        local at = "target." .. config.id
        target.GetDistanceSqToPoint = entity.GetDistanceSqToPoint
        target.IsNear = function(self, other, distance)
            return self:GetPosition():DistSq(other:GetPosition()) < distance * distance
        end
        target.replica = target.replica or {}
        if target.components.health then
            target.replica.health = { IsDead = function() return target.components.health:IsDead() end }
            target.components.health.DoFireDamage = sink(at .. ".health", "DoFireDamage")
        end
        if target.components.childspawner then
            target.components.childspawner.StartSpawning = sink(at .. ".childspawner", "StartSpawning")
        end
        if target:HasTag("player") then table.insert(env.AllPlayers, target) end
        if config.spawn then
            local valid, visible = target.entity.IsValid, target.entity.IsVisible
            local present = false
            target.IsValid = function() return present and valid() end
            target.entity.IsValid = target.IsValid
            target.entity.IsVisible = function() return present and visible() end
            target.enter = function() present = true end
            target.Transform.SetPosition = sink(at, "SetPosition")
            target.Transform.SetRotation = sink(at, "SetRotation")
            target.components.combat = { SetTarget = sink(at .. ".combat", "SetTarget") }
            target.components.locomotor = { Clear = sink(at .. ".locomotor", "Clear") }
            target.components.entitytracker = { TrackEntity = sink(at .. ".entitytracker", "TrackEntity") }
            target.LockTargetFn = function(_, chosen)
                emit(at, "call", "LockTargetFn", source(), chosen and chosen.replayId)
            end
            waiting[config.spawn] = waiting[config.spawn] or {}
            table.insert(waiting[config.spawn], target)
        end
        return target
    end
end

-- replay.minds: what a shadow creature reads of the players and the shore (shadowcreature.lua). An entity's `sanity`
-- gives it a sanity component, `area` the topology node it stands on, `lastAttackTime` a combat component that last
-- swung at the recorded entity then, and `spawnedFor` makes it inst.spawnedforplayer. replay.land is where the land ends
-- along x; past it is sea.
player_minds = function(env, recorder, inst, replay, emit, make_target)
    local entity = env.EntityScript
    local function source()
        local caller = debug.getinfo(3, "Sl")
        return { file = caller.source:sub(2), line = caller.currentline }
    end
    if replay.land then
        local function ground(_, x) return x <= replay.land end
        env.TheWorld.Map.IsPassableAtPoint, env.TheWorld.Map.IsVisualGroundAtPoint = ground, ground
    end
    if replay.vaultRoom then
        env.TheWorld.components = { vaultroommanager = { GetVaultRoomId = function() return replay.vaultRoom end } }
        env.TheWorld.Map.IsPointInVaultRoom = function() return true end
    end
    trap_lifetime(recorder, inst)
    local fields, combat, candidates = recorder.proxyValues(inst), inst.components.combat, {}
    fields.replica = { combat = { GetTarget = function() return combat.target end } }
    recorder.extend(combat, nil, {
        -- combat.lua ShareTarget: the nearest in range that `fn` accepts, until maxnum of them took the target. One that
        -- already has a target takes no other (SuggestTarget).
        ShareTarget = function(_, target, range, fn, maxnum)
            local helpers, took, nearest = {}, 0, { table.unpack(candidates) }
            table.sort(nearest, function(a, b)
                return a:GetPosition():DistSq(inst:GetPosition()) < b:GetPosition():DistSq(inst:GetPosition())
            end)
            for _, candidate in ipairs(nearest) do
                if took < maxnum and candidate:HasTag("_combat") and candidate:IsValid()
                    and not (candidate.components.health and candidate.components.health:IsDead())
                    and candidate:GetPosition():DistSq(inst:GetPosition()) <= range * range and fn(candidate) then
                    helpers[#helpers + 1] = candidate.replayId
                    if candidate.suggested == nil then
                        candidate.suggested, took = target, took + 1
                    end
                end
            end
            emit("components.combat", "call", "ShareTarget", source(), target and target.replayId, range, maxnum, helpers)
        end,
    })
    if replay.reflects then
        -- combat.lua GetAttacked of a target that reflects damage pushes "attacked" on its attacker during DoAttack.
        local attack = combat.DoAttack
        recorder.extend(combat, nil, { DoAttack = function(self, target)
            attack(self, target)
            inst:PushEvent("attacked", { attacker = target, damage = 1 })
        end })
    end
    return function(config, target)
        target = make_target(config, target)
        candidates[#candidates + 1] = target
        recorder.setReference(target, 0, "target." .. config.id)
        target.GetDistanceSqToPoint = entity.GetDistanceSqToPoint
        target.GetDistanceSqToInst = entity.GetDistanceSqToInst
        target.GetAngleToPoint = entity.GetAngleToPoint
        target.HasAllTags = function(self, tags)
            for _, tag in ipairs(tags) do
                if not self:HasTag(tag) then return false end
            end
            return true
        end
        target.isplayer = target:HasTag("player")
        target.replica = target.replica or {}
        -- shadowsubmissive.lua takes an attacker's shadowdominance away and gives it back with a task.
        local has_tag, changed = target.HasTag, {}
        target.HasTag = function(self, tag)
            if changed[tag] ~= nil then return changed[tag] end
            return has_tag(self, tag)
        end
        target.AddTag = function(_, tag) emit("target", "call", "AddTag", source(), config.id, tag) changed[tag] = true end
        target.RemoveTag = function(_, tag)
            emit("target", "call", "RemoveTag", source(), config.id, tag)
            changed[tag] = false
        end
        target.DoTaskInTime = function(self, time, fn, ...)
            return env.scheduler:ExecuteInTime(time, fn, nil, self, ...)
        end
        if config.sanity then
            target.crazy = config.sanity.crazy
            local at = "target." .. config.id .. ".sanity"
            target.components.sanity = {
                IsCrazy = function() return target.crazy end,
                DoDelta = recorder.replaySink(inst, at, "DoDelta"),
            }
            target.replica.sanity = target.components.sanity
        end
        if config.area then
            target.components.areaaware = { GetCurrentArea = function() return { id = config.area } end }
        end
        if config.lastAttackTime then
            target.components.combat = {
                laststartattacktime = config.lastAttackTime,
                IsRecentTarget = function(_, other) return other == inst end,
            }
        elseif config.targets then
            target.components.combat = { TargetIs = function(_, other) return other ~= nil and other.replayId == config.targets end }
        end
        if config.spawnedFor then fields.spawnedforplayer = target end
        return target
    end
end

-- replay.thrall: what lunarthrall_plant.lua and its graph reach. An entity's `vine` is what the next
-- SpawnPrefab("lunarthrall_plant_vine_end") returns, in the order listed: its component, graph and AnimState calls are
-- recorded, and its death tells the plant as vineendfn's "death" listener does. `plant: { height, pickable, growable }` is
-- a bush to infest, `height` tall. `thrallTarget` names the combat target of another plant, `electric` gives
-- electricattacks. The freeze, onthaw and unfreeze events change what freezable's IsFrozen and IsThawing answer.
thrall_plants = function(env, recorder, inst, replay, emit, make_target)
    local entity = env.EntityScript
    local targets, waiting = {}, {}
    local function sink(target, name)
        return function(_, ...)
            local caller = debug.getinfo(2, "Sl")
            local args = table.pack(...)
            for i = 1, args.n do
                if type(args[i]) == "table" and args[i].replayId then args[i] = args[i].replayId end
            end
            emit(target, "call", name, { file = caller.source:sub(2), line = caller.currentline }, table.unpack(args, 1, args.n))
        end
    end
    recorder.setReference(inst.components.combat, recorder.entityId(inst), "components.combat")
    -- spawnback's back:ListenForEvent("death", fn, inst): the replay's listeners are the recorded entity's own.
    inst:ListenForEvent("death", function() recorder.sendEvent(inst.back, "death", inst) end)
    -- freezable.lua changes its state before it pushes each event, and Unfreeze pushes "unfreeze" when there is ice.
    local freezable, frozen, thawing = inst.components.freezable, false, false
    inst:ListenForEvent("freeze", function() frozen, thawing = true, false end)
    inst:ListenForEvent("onthaw", function() thawing = true end)
    inst:ListenForEvent("unfreeze", function() frozen, thawing = false, false end)
    local unfreeze = freezable.Unfreeze
    recorder.extend(freezable, nil, {
        IsFrozen = function() return frozen end,
        IsThawing = function() return thawing end,
        Unfreeze = function(self)
            unfreeze(self)
            if frozen then inst:PushEvent("unfreeze") end
        end,
    })
    local spawn_prefab = env.SpawnPrefab
    env.SpawnPrefab = function(name, ...)
        if name ~= "lunarthrall_plant_vine_end" then return spawn_prefab(name, ...) end
        local caller = debug.getinfo(2, "Sl")
        local vine = assert(table.remove(waiting, 1), "No replay vine left to spawn")
        emit("global", "call", "SpawnPrefab", { file = caller.source:sub(2), line = caller.currentline }, name, vine.replayId)
        return vine
    end
    local function make_vine(config, target)
        local at, tags, dead = "target." .. config.id, {}, false
        for _, tag in ipairs(config.vine.stateTags or {}) do tags[tag] = true end
        target.Transform.SetPosition = sink(at .. ".Transform", "SetPosition")
        target.Transform.SetRotation = sink(at .. ".Transform", "SetRotation")
        target.AnimState = { SetMultColour = sink(at .. ".AnimState", "SetMultColour") }
        target.ChooseAction = sink(at, "ChooseAction")
        target.sg = {
            statemem = {},
            HasStateTag = function(_, tag) return tags[tag] == true end,
            RemoveStateTag = sink(at .. ".sg", "RemoveStateTag"),
            GoToState = sink(at .. ".sg", "GoToState"),
        }
        local immediate = sink(at, "PushEventImmediate")
        target.PushEventImmediate = function(self, name, data)
            immediate(self, name, data)
            if name == "electrocute" then
                tags.electrocute = true
                self.sg.statemem.fx = { CancelFlash = sink(at .. ".fx", "CancelFlash") }
            end
        end
        local kill = sink(at .. ".health", "Kill")
        target.components.freezable = { SetRedirectFn = sink(at .. ".freezable", "SetRedirectFn") }
        target.components.health = {
            IsDead = function() return dead end,
            Kill = function(self)
                kill(self)
                dead = true
                inst:vinekilled(target)
            end,
        }
        waiting[#waiting + 1] = target
    end
    local function make_plant(config, target)
        local at, plant = "target." .. config.id, config.plant
        target.AnimState = { GetVisualBB = function() return 0, 0, 1, plant.height end }
        target.AddTag, target.RemoveTag = sink(at, "AddTag"), sink(at, "RemoveTag")
        if plant.pickable then target.components.pickable = { caninteractwith = true } end
        if plant.growable then
            target.components.growable = { Pause = sink(at .. ".growable", "Pause"), Resume = sink(at .. ".growable", "Resume") }
        end
    end
    return function(config, target)
        target = make_target(config, target)
        targets[config.id] = target
        recorder.setReference(target, 0, "target." .. config.id)
        target.GetDistanceSqToPoint = entity.GetDistanceSqToPoint
        target.GetDistanceSqToInst = entity.GetDistanceSqToInst
        if config.vine then make_vine(config, target) end
        if config.plant then make_plant(config, target) end
        if config.combatant then target.components.combat = {} end
        if config.electric then target.components.electricattacks = {} end
        if config.thrallTarget then target.components.combat = { target = assert(targets[config.thrallTarget]) } end
        return target
    end
end

-- replay.slotStorage: a container of that many slots keeps what the source component gives it, as components/container.lua
-- does: GiveItem takes the first empty slot, and every change pushes itemget or itemlose. SpawnPrefab names the entity it
-- answers and gives it the tags `replay.spawnTags` lists for the prefab. `{ store: { prefab, tags, edible, loot } }` puts an
-- item in, whose lootdropper generates `loot`.
-- `{ work: 'SetOnWorkCallback' }` calls the callback that workable setter took. `replay.skinBuild` answers
-- AnimState:GetSkinBuild. A `random` list answers its values in turn, then keeps the last.
slot_storage = function(env, inst, recorder, replay)
    local count, slots = replay.slotStorage, {}
    recorder.extend(inst.AnimState, nil, { GetSkinBuild = function() return replay.skinBuild end })
    local function remove(slot)
        local item = slots[slot]
        slots[slot] = nil
        if item then inst:PushEvent("itemlose", { slot = slot, prev_item = item }) end
        return item
    end
    local close, drop = inst.components.container.Close, inst.components.container.DropEverything
    recorder.extend(inst.components.container, { slots = slots }, {
        IsEmpty = function() return next(slots) == nil end,
        IsFull = function()
            for slot = 1, count do
                if slots[slot] == nil then return false end
            end
            return true
        end,
        GetNumSlots = function() return count end,
        GetItemInSlot = function(_, slot) return slots[slot] end,
        GiveItem = function(_, item)
            for slot = 1, count do
                if slots[slot] == nil then
                    slots[slot] = item
                    inst:PushEvent("itemget", { slot = slot, item = item })
                    return true
                end
            end
            return false
        end,
        RemoveItem = function(_, item)
            for slot = 1, count do
                if slots[slot] == item then return remove(slot) end
            end
            return item
        end,
        RemoveAllItems = function()
            local items = {}
            for slot = 1, count do
                items[#items + 1] = remove(slot)
            end
            return items
        end,
        Close = close,
        DropEverything = function(self, ...)
            drop(self, ...)
            for slot = 1, count do remove(slot) end
        end,
    })
    local spawn = env.SpawnPrefab
    env.SpawnPrefab = function(name, ...)
        local child = spawn(name, ...)
        local fields = recorder.proxyValues(child)
        fields.prefab = name
        for _, tag in ipairs((replay.spawnTags or {})[name] or {}) do child:AddTag(tag) end
        return child
    end
    return function(step)
        if step.work then
            recorder.runWorkCallback(inst, step.work, { components = {} })
            return true
        end
        if not step.store then return false end
        local tags = {}
        for _, tag in ipairs(step.store.tags or {}) do tags[tag] = true end
        inst.components.container:GiveItem({
            prefab = step.store.prefab,
            components = {
                edible = step.store.edible and {} or nil,
                lootdropper = step.store.loot and { GenerateLoot = function() return step.store.loot end } or nil,
            },
            HasTag = function(_, tag) return tags[tag] == true end,
            Remove = recorder.replaySink(inst, "stored." .. step.store.prefab, "Remove"),
        })
        return true
    end
end

-- With slotStorage, an entity's Remove takes it out of the world, and `home` gives it a homeseeker whose home is an entity
-- of that prefab.
catchable = function(emit, make_target, remove_target)
    return function(config, target)
        make_target(config, target)
        target.Remove = function() remove_target(config.id) end
        if config.home then
            target.components.homeseeker = {
                home = { replayId = config.home, prefab = config.home, IsValid = function() return true end },
            }
        end
        return target
    end
end

-- replay.vine: lunarthrall_plant.lua's vines. The entity moves by SetPosition, and each lunarthrall_plant_vine its graph
-- spawns is the real constructor's, with a position, tasks, listeners and validity of its own; the state it is sent to is
-- recorded and answers its frozen and thawing tags, as its own graph is replayed by itself. Both are what later queries
-- find, as `self` and `nub<n>`. Of the entities, `parentPlant: { target, frozen, shocked }` becomes inst.parentplant, `head`
-- is a vine end to pass to makeweak, `item: { nobounce }` lies on the ground, and `combatant` has a combat.
vine_tails = function(env, recorder, inst, replay, emit, make_target)
    local entity, targets, nubs = env.EntityScript, {}, {}
    local function source()
        local caller = debug.getinfo(3, "Sl")
        return { file = caller.source:sub(2), line = caller.currentline }
    end
    local function sink(target, name)
        return function(_, ...)
            local args = table.pack(...)
            for i = 1, args.n do
                if type(args[i]) == "table" and rawget(args[i], "replayId") then args[i] = args[i].replayId end
            end
            emit(target, "call", name, source(), table.unpack(args, 1, args.n))
        end
    end
    env.DeactivateInventoryItemBeforeLaunch = function(item)
        emit("global", "call", "DeactivateInventoryItemBeforeLaunch", source(), item.replayId)
    end
    env.Launch2 = function(item, _, ...) emit("global", "call", "Launch2", source(), item.replayId, ...) end
    env.ErodeAway = recorder.engineCallback(function(tail)
        recorder.recordReplay(tail, "global", "call", "ErodeAway", { file = "prefabs/lunarthrall_plant.lua", line = 0 })
    end, "ErodeAway")
    local set_position = inst.Transform.SetPosition
    recorder.extend(inst.Transform, nil, {
        SetPosition = function(self, x, y, z)
            set_position(self, x, y, z)
            recorder.setPosition({ x, y, z })
        end,
    })
    -- timer.lua hands itself to its tasks, and holds them.
    if inst.components.timer then recorder.setReference(inst.components.timer, recorder.entityId(inst), "components.timer") end
    recorder.extend(inst.components.freezable, nil, { IsFrozen = function() return false end, IsThawing = function() return false end })
    local function candidate(id, object, is_valid)
        return {
            replayId = id, components = {}, IsValid = is_valid,
            GetPosition = function() return env.Vector3(object.Transform:GetWorldPosition()) end,
            HasTag = function(_, tag) return object:HasTag(tag) end, HasAllTags = function(_, tags) for _, tag in ipairs(tags) do if not object:HasTag(tag) then return false end end return true end, HasAnyTag = function(_, tags) for _, tag in ipairs(tags) do if object:HasTag(tag) then return true end end return false end,
        }
    end
    local itself = candidate("self", inst, function() return true end)
    recorder.replayCandidates = function() return { itself, table.unpack(nubs) } end
    recorder.setOnCreate(function(nub)
        local valid, position, state = true, env.Vector3(0, 0, 0), nil
        local add_transform = nub.entity.AddTransform
        recorder.extend(nub.entity, nil, {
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
            IsValid = function() return valid end,
        })
        recorder.extend(nub, nil, {
            DoTaskInTime = function(self, time, fn, ...)
                recorder.recordReplay(nub, "inst", "call", "DoTaskInTime", source(), time, fn, ...)
                return entity.DoTaskInTime(self, time, fn, ...)
            end,
            ListenForEvent = entity.ListenForEvent,
            RemoveEventCallback = entity.RemoveEventCallback,
            GetPosition = function() return env.Vector3(position:Get()) end,
            GetDistanceSqToPoint = entity.GetDistanceSqToPoint,
            GetAngleToPoint = entity.GetAngleToPoint,
            PushEventImmediate = recorder.replaySink(nub, "inst", "PushEventImmediate"),
            IsValid = function() return valid end,
            Remove = function(self)
                recorder.recordReplay(nub, "inst", "call", "Remove", source())
                valid = false
                local on_remove = self.OnRemoveEntity
                if on_remove then on_remove(self) end
            end,
        })
        recorder.extend(nub.sg, nil, {
            GoToState = function(_, name)
                recorder.recordReplay(nub, "sg", "call", "GoToState", source(), name)
                state = name
            end,
            HasStateTag = function(_, tag)
                return tag == "frozen" and state == "sync_frozen" or tag == "thawing" and state == "sync_thaw"
            end,
        })
        nubs[#nubs + 1] = candidate("nub" .. #nubs + 1, nub, function() return valid end)
    end)
    -- PushEvent walks the listening nubs with pairs, whose order follows table addresses. Here it is the order they spawned.
    local by_entity = {
        __pairs = function(listeners)
            local listening, at = {}, 0
            for listener in next, listeners do listening[#listening + 1] = listener end
            table.sort(listening, function(a, b) return recorder.entityId(a) < recorder.entityId(b) end)
            return function()
                at = at + 1
                if listening[at] then return listening[at], listeners[listening[at]] end
            end
        end,
    }
    inst.event_listeners = inst.event_listeners or {}
    for _, listeners in pairs(inst.event_listeners) do setmetatable(listeners, by_entity) end
    setmetatable(inst.event_listeners, {
        __newindex = function(events, event, listeners) rawset(events, event, setmetatable(listeners, by_entity)) end,
    })
    return function(config, target)
        target = make_target(config, target)
        targets[config.id] = target
        local at = "target." .. config.id
        recorder.setReference(target, 0, at)
        target.GetDistanceSqToPoint = entity.GetDistanceSqToPoint
        target.GetDistanceSqToInst = entity.GetDistanceSqToInst
        if config.combatant then target.components.combat = {} end
        if config.electric then target.components.electricattacks = {} end
        if config.item then target.components.inventoryitem = { nobounce = config.item.nobounce } end
        if config.head then
            target.event_listeners = {}
            target.components.combat = { target = targets[config.head.target] }
        end
        if config.parentPlant then
            local plant = config.parentPlant
            target.components.combat = { target = targets[plant.target] }
            target.components.colouradder = { AttachChild = recorder.replaySink(inst, at .. ".colouradder", "AttachChild") }
            target.components.freezable = {
                IsFrozen = function() return plant.frozen == true end,
                Unfreeze = sink(at .. ".freezable", "Unfreeze"),
            }
            target.sg = { HasStateTag = function(_, tag) return tag == "electrocute" and plant.shocked == true end }
            target.PushEventImmediate = sink(at, "PushEventImmediate")
            target.vinekilled = sink(at, "vinekilled")
            target.vineremoved = sink(at, "vineremoved")
            local owner = inst:HasTag("lunarthrall_plant_end") and inst or targets[plant.of]
            owner.parentplant = target
        end
        return target
    end
end

-- replay.army: a bee queen and her guards (beequeen.lua, beeguard.lua). An entity with `guard: { frozen, asleep }` is a
-- beeguard for the queen's commander: its position and queenoffset are kept, the rest of what she does to it recorded.
-- One with `queen: { soldiers }` commands: its commander counts the recorded entity among those soldiers.
bee_army = function(env, recorder, inst, replay, emit, make_target)
    local entity = env.EntityScript
    local function source()
        local caller = debug.getinfo(3, "Sl")
        return { file = caller.source:sub(2), line = caller.currentline }
    end
    local function id_of(value)
        if value == inst then return "self" end
        return type(value) == "table" and rawget(value, "replayId") or value
    end
    local function sink(target, name)
        return function(_, ...)
            local args = table.pack(...)
            for i = 1, args.n do args[i] = id_of(args[i]) end
            emit(target, "call", name, source(), table.unpack(args, 1, args.n))
        end
    end
    local function ordered(list)
        return setmetatable(list, { __pairs = function(self)
            local keys = {}
            for key in next, self do keys[#keys + 1] = key end
            table.sort(keys, function(a, b) return tostring(id_of(a)) < tostring(id_of(b)) end)
            local index = 0
            return function() index = index + 1 return keys[index], self[keys[index]] end
        end })
    end
    if inst.components.commander then
        ordered(inst.components.commander.soldiers)
        recorder.setReference(inst.components.commander, recorder.entityId(inst), "components.commander")
    end
    if inst.components.entitytracker then ordered(inst.components.entitytracker.entities) end
    -- timer.lua hands itself to its tasks, and holds them.
    if inst.components.timer then recorder.setReference(inst.components.timer, recorder.entityId(inst), "components.timer") end
    recorder.extend(inst, nil, {
        GetDistanceSqToInst = entity.GetDistanceSqToInst,
        -- entityscript.lua's, over the scenario's AllPlayers.
        GetNearestPlayer = function()
            local nearest, nearest_sq
            for _, player in ipairs(env.AllPlayers) do
                local distsq = player:GetPosition():DistSq(inst:GetPosition())
                if player:IsValid() and (nearest_sq == nil or distsq < nearest_sq) then
                    nearest, nearest_sq = player, distsq
                end
            end
            return nearest, nearest_sq
        end,
    })
    -- combat.lua keeps when it was last attacked, 0 until then; `lastAttacked` sets it.
    recorder.extend(inst.components.combat, nil, { GetLastAttackedTime = function() return replay.lastAttacked or 0 end })
    return function(config, target)
        target = make_target(config, target)
        local at = "target." .. config.id
        target.GetDistanceSqToInst = entity.GetDistanceSqToInst
        target.GetDistanceSqToPoint = entity.GetDistanceSqToPoint
        target.IsNear = target.IsNear or entity.IsNear
        target.IsAsleep = target.IsAsleep or function() return false end
        target.ShakeCamera = sink(at, "ShakeCamera") -- simutil.lua ShakeAllCameras, over AllPlayers.
        if config.guard then
            local guard, x, y, z = config.guard, table.unpack(config.position)
            target.prefab = "beeguard"
            target.GetPosition = function() return env.Vector3(x, y, z) end
            local set_position, set_rotation = sink(at, "SetPosition"), sink(at, "SetRotation")
            target.Transform = {
                GetWorldPosition = function() return x, y, z end,
                SetPosition = function(self, ...) set_position(self, ...) x, y, z = ... end,
                SetRotation = set_rotation,
            }
            target.components.combat = {
                SetTarget = sink(at .. ".combat", "SetTarget"),
                SuggestTarget = sink(at .. ".combat", "SuggestTarget"),
            }
            local wake, unfreeze = sink(at .. ".sleeper", "WakeUp"), sink(at .. ".freezable", "Unfreeze")
            local asleep, frozen = guard.asleep == true, guard.frozen == true
            target.components.sleeper = {
                IsAsleep = function() return asleep end,
                WakeUp = function(self) wake(self) asleep = false end,
            }
            target.components.freezable = {
                IsFrozen = function() return frozen end,
                Unfreeze = function(self) unfreeze(self) frozen = false end,
            }
            local locations, remember = {}, sink(at .. ".knownlocations", "RememberLocation")
            target.components.knownlocations = {
                GetLocation = function(_, name) return locations[name] end,
                RememberLocation = function(self, name, position, once)
                    remember(self, name, { position.x, position.y, position.z }, once)
                    locations[name] = position
                end,
            }
            -- beeguard.lua OnGotCommander spreads the guards; here each stands on a ring at its own angle.
            if guard.offset then locations.queenoffset = env.Vector3(table.unpack(guard.offset)) end
            target.FocusTarget = sink(at, "FocusTarget")
            local spawned = sink(at, "OnSpawnedGuard")
            target.OnSpawnedGuard = function(self, queen)
                spawned(self, queen)
                queen.components.commander:AddSoldier(self)
            end
        end
        if config.queen then
            local commander = {
                AddSoldier = sink(at .. ".commander", "AddSoldier"),
                RemoveSoldier = sink(at .. ".commander", "RemoveSoldier"),
                GetAllSoldiers = function() return { inst } end,
                IsSoldier = function(_, other) return other == inst end,
            }
            target.components.commander = commander
        end
        return target
    end
end

return replay_world
