local scenario = ...
local operations = {}
local proxies, proxy_values, proxy_methods, replay_clock = {}, {}, {}
local task_callbacks, work_callbacks, item_callbacks = {}, {}, {}
-- boatringdata:SetRadius by entity, which boatring:GetRadius reads back (boat.lua OnLoadPostPass).
local ring_radius = {}
local engine_callbacks, float_settings, item_skins = {}, {}, {}
local event_callbacks, periodic_callbacks, next_tasks = {}, {}, {} local source_component_loader local extra_listeners, collision_callbacks, recorded_inst, environment = {}, {}, nil, nil local api_on_capture local api_on_missing local updating, on_create, world_answers = {}, nil, {} local api_component_updates -- world_answers: what a step made a worldReturns method answer from then on. updating: the updatelooper components update.lua would update; on_create: the replay's hook on each new entity (replay.looper).
local world_watchers, animation_setters = {}, {} -- animation_setters: a `currentAnimation` step's clip, by entity.
local component_callbacks, entity_fields = {}, {}
local vector3, physics_radius_override, stackable_methods, create_entity
local next_entity = 0
-- Where the recorded entity stands: scenario.position, or a `position` step.
local position = scenario.position or { 0, 0, 0 }
local lunar_hail_workable, brain_modules = false, {}
local function location(info)
    return {
        file = assert(info.source:match("^@(.+)$"), "expected a named Lua source"),
        line = info.currentline,
    }
end

local function capture(value)
    local kind = type(value) if api_on_capture then api_on_capture(value) end -- The type run's hook (api.setOnCapture).
    if kind == "nil" then
        return { kind = "nil" }
    elseif kind == "function" then
        if engine_callbacks[value] then
            return { kind = "engineCallback", name = engine_callbacks[value] }
        end
        local info = debug.getinfo(value, "S")
        return {
            kind = "callback",
            file = location(info).file,
            startLine = info.linedefined,
            endLine = info.lastlinedefined,
        }
    elseif kind == "table" then
        if proxies[value] then
            return proxies[value]
        end; if scenario.replay and (scenario.replay.mutableContainer or scenario.replay.entityIds) and rawget(value, "replayId") ~= nil then return { kind = "entity", id = value.replayId } end -- entityIds: a replay target written to a field is its replay ID (SGspider_water's _fishtarget).
        local copy = {}
        for key, member in pairs(value) do
            copy[type(key) == "table" and tostring(key):find("^table: ") and (proxies[key] and proxies[key].kind .. ":" .. proxies[key].entity or "table") or key] = capture(member) -- A table as a key (SourceModifierList's source) is named after its entity: without a __tostring it has only its address, which differs in each run.
        end
        return copy
    end
    assert(kind == "string" or kind == "number" or kind == "boolean", "unsupported value: " .. kind)
    return value
end

local function append(entity, target, kind, name, source, ...)
    local args = {}
    for i = 1, select("#", ...) do
        args[i] = capture(select(i, ...))
    end
    operations[#operations + 1] = {
        kind = kind,
        entity = entity,
        target = target,
        name = name,
        args = args, returns = replay_clock and scenario.replay.traceEngineReturns and kind == "call" and ({ AddTag=true, RemoveTag=true, Stop=true, WalkInDirection=true, PlayFootstep=true })[name] and {} or nil,
        source = source, tick = replay_clock and replay_clock.tick(),
    }
end

local function record(entity, target, kind, name, ...)
    append(entity, target, kind, name, location(debug.getinfo(3, "Sl")), ...)
end

local function proxy(entity, target, values, methods)
    local object = setmetatable({}, {
        __index = function(object, key)
            if methods[key] then
                return methods[key]
            end
            local value = values[key] if value == nil and api_on_missing then return api_on_missing(object, key) end return value -- The type run's exploration stand-ins (api.setOnMissing).
        end,
        __newindex = function(_, key, value)
            values[key] = value
            if replay_clock and target == "inst" and replay_clock.untracedWrites[key] then return end if debug.getinfo(2, "S").source == "@fixture" then return end
            record(entity, target, "write", key, value)
        end,
    })
    proxies[object] = { kind = "reference", entity = entity, target = target }
    proxy_values[object], proxy_methods[object] = values, methods
    return object
end
-- These methods are configuration sinks for the pilot. Queries require explicit semantics.
local function recorded_methods(entity, target, names)
    local methods = {}
    for _, name in ipairs(names) do
        methods[name] = function(_, ...)
            record(entity, target, "call", name, ...)
        end
    end
    return methods
end

local component_methods = {
    lootdropper = { "SetLoot", "SetLootSetupFn", "SetChanceLootTable", "AddChanceLoot", "SpawnLootPrefab", "DropLoot", "SetFlingTarget", "AddRandomLoot" },
    locomotor = { "SetTriggersCreep", "EnableGroundSpeedMultiplier", "SetAllowPlatformHopping" }, occupier = {}, placer = {}, halloweenmoonmutable = { "SetPrefabMutated", "SetConversionOverrideFn", "SetOnMutateFn" },
    lunarhailbuildup = { "SetTotalWorkAmount", "SetMoonGlassAmount" },
    inspectable = { "RecordViews" }, container = { "WidgetSetup", "Close", "DropEverything", "DropItem" }, container_proxy = { "Close", "SetCanBeOpened", "SetMaster", "SetOnOpenFn", "SetOnCloseFn", "GetMaster" }, maprevealable = { "SetIconPrefab", "SetIcon" }, embarker = {}, pointofinterest = { "SetHeight" }, -- sculptures.lua.
    workable = { "SetWorkAction", "SetMaxWork", "SetWorkLeft", "SetOnWorkCallback", "SetOnFinishCallback", "SetWorkable", "SetRequiresToughWork", "SetOnLoadFn", "WorkedBy", "SetShouldRecoilFn" },
    ghostgestalter = {},
    burnable = { "SetFXLevel", "FixFX", "SetBurnTime", "AddBurnFX", "SetOnIgniteFn", "SetOnExtinguishFn", "SetOnBurntFn" }, explosive = { "SetOnExplodeFn" },
    propagator = { "SetOnFlashPoint" },
    hauntable = { "SetOnHauntFn", "SetHauntValue" },
    -- componentutil.lua MakeRoseTarget_CreateFuel / _IncreasedHorror.
    roseinspectable = { "SetOnResidueActivated", "SetForcedInduceCooldownOnActivate" },
    sittable = {}, transparentonsanity = { "ForceUpdate" }, shadowsubmissive = {}, grower = { "Reset" }, crop = { "SetOnMatureFn", "SetOnWitheredFn", "SetOnHarvestFn" }, -- farmplot.lua, plant_normal.lua.
    savedrotation = {}, furnituredecor = {}, -- furniture_decor_items.lua: onputonfurniture is a field write.
    health = { "SetMaxHealth", "SetInvincible", "Kill", "StartRegen", "SetPercent", "SetCurrentHealth", "SetAbsorptionAmountFromPlayer", "SetMinHealth", "StopRegen" }, damagetyperesist = { "AddResist" }, planarentity = {}, gestaltcapturable = { "SetLevel", "SetIsPlanar", "SetOnCapturedFn", "SetEnabled" }, -- lunar_grazer.lua.
    playerprox = { "SetDist", "SetOnPlayerNear", "SetOnPlayerFar", "SetPlayerAliveMode" },
    combat = { "SetOnHit", "SetDefaultDamage", "SetRetargetFunction", "SetKeepTargetFunction", "SetTarget", "ShareTarget", "SetHurtSound", "SetRange", "SetAttackPeriod", "StartAttack", "TryAttack", "DoAttack", "SetHitArc" },
    teleporter = { "SetEnabled" },
    pickable = { "SetUp", "Pick", "Regen", "Pause", "Resume", "WatchWorldState", "StopWatchingWorldState" },
    witherable = {},
    growable = { "SetStage", "StartGrowing", "StopGrowing" },
    simplemagicgrower = { "SetLastStage" },
    waxable = { "SetWaxfn", "SetNeedsSpray" },
    -- sewing_mannequin.lua: configured by field writes, except trader's accept test.
    talker = {}, wintertreegiftable = {}, stalkerinspectable = { "SetNameOverride" }, -- player_common.lua; nightmarelight.lua.
    stageactor = {},
    inventory = { "DropEverything" },
    trader = { "SetAbleToAcceptTest", "SetAcceptTest", "Enable", "Disable" },
    activatable = {},
    colouradder = {},
    weapon = { "SetDamage", "SetOnAttack" },
    damagetypebonus = { "AddBonus" },
    finiteuses = { "SetMaxUses", "SetUses", "SetOnFinished", "SetConsumption", "SetModifyUseConsumption", "Use" },
    tool = { "SetAction", "EnableToughWork" },
    shadowlevel = { "SetDefaultLevel" },
    inventoryitem = { "ChangeImageName", "SetSinks", "InheritMoisture", "SetOnPutInInventoryFn", "SetOnDroppedFn", "TryToSink", "IsHeld", "RemoveFromOwner", "SetLanded" },
    equippable = { "SetOnEquip", "SetOnUnequip" },
    floater = { "SetSize", "SetVerticalOffset", "SetScale", "SetBankSwapOnFloat", "SetSwapData", "SetIsObstacle", "OnLandedServer", "OnNoLongerLandedServer" }, acidlevel = { "SetIgnoreAcidRainTicks", "SetPercent", "SetOnStopIsAcidRainingFn", "SetOnStopIsRainingFn", "SetOverrideAcidRainTickFn" },
    bloomer = {},
    -- rabbithouse.lua: Configure and CancelSpawning, then worldsettingsutil.lua's external timer fields and
    -- worldsettingstimer:AddTimer.
    spawner = { "Configure", "CancelSpawning", "SetOnKilledFn" },
    worldsettingstimer = { "AddTimer", "StartTimer" },
    childspawner = { "SetRegenPeriod", "SetSpawnPeriod", "SetMaxChildren", "SetMaxEmergencyChildren",
        "SetEmergencyRadius", "StartSpawning", "StopSpawning", "ReleaseAllChildren", "SetRareChild", "StartRegen", "StopRegen", "SetSpawnedFn" },
    timer = {}, savedscale = {}, plantresearchable = { "SetResearchFn" }, farmsoildrinker = {}, farmplanttendable = { "SetTendable", "TendTo" }, -- weed_plants.lua.
    sanityaura = {}, cooker = {}, storytellingprop = {}, damagereflect = { "SetDefaultDamage" },
    moonaltarlinktarget = { "TryEstablishLink" },
    prototyper = {},
    -- walls.lua.
    repairable = {},
    repairer = {}, heavyobstaclephysics = { "SetRadius", "MakeSmallObstacle" }, submersible = {}, symbolswapdata = { "SetData" }, -- and moon_altar_pieces.lua.
    deployable = { "SetDeployMode", "SetDeploySpacing" },
    fuel = {}, sleepingbag = {}, unwrappable = { "SetOnWrappedFn", "SetOnUnwrappedFn", "SetPeekContainer", "SetUnwrapDelayFn", "Unwrap" }, bundlemaker = { "SetBundlingPrefabs", "SetOnStartBundlingFn", "SetSkinData" }, -- bedroll.lua; bundle.lua.
    stackable = {},
    tradable = {}, cookable = { "SetOnCookedFn" }, perishable = { "SetPerishTime", "StopPerishing", "StartPerishing", "SetOnPerishFn", "SetPercent", "SetLocalMultiplier" }, -- fossil_piece.lua; rabbit.lua.
    deployhelper = {},
    constructionsite = { "SetConstructionPrefab", "SetOnConstructedFn", "Enable", "Disable", "ForceStopConstruction", "DropAllMaterials" },
    -- birdcage.lua.
    occupiable = {},
    shelf = { "SetOnShelfItem", "SetOnTakeItem", "PutItemOnShelf" },
    sleeper = { "SetSleepTest", "SetWakeTest", "WakeUp", "SetResistance" },
    -- beefalo.lua.
    planardamage = { "SetBaseDamage", "AddBonus", "RemoveBonus" }, forgerepairable = { "SetRepairMaterial", "SetOnRepaired" }, forgerepair = { "SetRepairMaterial", "SetOnRepaired" }, lunarplant_tentacle_weapon = {}, -- and pickaxe_lunarplant.lua.
    beard = { "EnableGrowth" },
    brushable = { "SetOnBrushed", "SetBrushable" },
    eater = { "SetDiet", "SetAbsorptionModifiers", "SetOnEatFn" },
    knownlocations = { "RememberLocation", "ForgetLocation" }, spellcaster = { "SetSpellFn" }, -- staff_tornado.lua.
    leader = {},
    follower = { "SetLeader", "DisableLeashing", "IsNearLeader" },
    periodicspawner = { "SetPrefab", "SetRandomTimes", "SetDensityInRange", "SetMinimumSpacing", "SetSpawnTestFn", "SetOnSpawnFn", "Start", "TrySpawn" },
    rideable = { "SetRequiredObedience", "SetCustomRiderTest", "SetSaddleable", "SetShouldSave", "Buck" },
    hunger = { "SetMax", "SetRate", "SetPercent", "SetOverrideStarveFn", "Pause" },
    domesticatable = { "SetDomesticationTrigger", "SetMinObedience", "DeltaDomestication", "DeltaObedience", "DeltaTendency", "TryBecomeDomesticated", "PauseDomesticationDecay" },
    freezable = { "SetShatterFXLevel", "SetResistance", "AddShatterFX", "Unfreeze" }, acidinfusible = { "SetFXLevel", "SetMultipliers" },
    saltlicker = { "SetUp" },
    herdmember = { "Enable", "SetHerdPrefab" },
    uniqueid = {},
    beefalometrics = {},
    drownable = { "CheckDrownable" }, homeseeker = {}, explosiveresist = {}, moisture = { "DoDelta" }, damagetracker = {}, groundpounder = { "UseRingMode" }, grouptargeter = {}, healthtrigger = { "AddTrigger" }, rampingspawner = {}, stuckdetection = { "SetTimeToStuck" }, stunnable = {}, commander = { "SetTrackingDistance" }, epicscare = { "SetRange" }, entitytracker = { "TrackEntity", "ForgetEntity" },
    skinner_beefalo = { "ClearAllClothing" },
    named = { "SetName" },
    writeable = { "SetDefaultWriteable", "SetAutomaticDescriptionEnabled", "SetWriteableDistance", "SetOnWrittenFn", "SetOnWritingEndedFn" },
    hitchable = { "Unhitch" },
    colourtweener = { "StartTween" },
    markable_proxy = {},
    -- nightlight.lua.
    fueled = { "SetSections", "SetTakeFuelFn", "SetUpdateFn", "SetSectionCallback" },
    -- hotspring.lua.
    heater = { "SetThermics" },
    bathbombable = { "SetOnBathBombedFn" },
    watersource = {}, fishable = { "AddFish", "SetRespawnTime", "Freeze", "Unfreeze" }, slipperyfeettarget = { "SetSlipperyRate" },
    bathingpool = { "SetRadius", "SetOnStartBeingOccupiedBy", "SetOnStopBeingOccupiedBy" },
    -- trap_starfish.lua.
    mine = { "SetRadius", "SetAlignment", "SetReusable" },
    -- boat.lua create_common_pre / create_master_pst, walkingplank.lua.
    walkableplatform = {},
    healthsyncer = {},
    waterphysics = {},
    reticule = {},
    boattrail = {},
    boatringdata = { "SetRadius", "SetNumSegments" },
    hull = { "SetRadius", "SetBoatLip", "AttachEntityToBoat", "SetPlank", "OnDeployed" },
    boatring = {},
    hullhealth = {},
    boatphysics = { "SetHalting" },
    boatdrifter = {},
    walkingplank = {},
    edible = { "SetOnEatenFn" }, oar = {}, vasedecoration = {}, electricattacks = { "AddSource" },
}
-- With scenario.taskHandles, DoTaskInTime and DoPeriodicTask return a handle whose Cancel is recorded. The other
-- profiles' recordings keep the nil they were written with.
local function task_handle(entity, seconds) -- seconds: a DoTaskInTime delay, which NextTime answers from time 0 (GetTaskRemaining).
    return scenario.taskHandles and proxy(entity, "task", {}, (function() local methods = recorded_methods(entity, "task", { "Cancel" }) methods.NextTime = function() return seconds end return methods end)()) or nil
end

-- The inst an occupiable holds, as scenario.occupant describes it.
local occupant, occupied
local function occupant_inst()
    if occupant == nil then
        local state = scenario.occupant
        next_entity = next_entity + 1
        local id = next_entity
        local tags = {}
        for _, tag in ipairs(state.tags or {}) do tags[tag] = true end
        local components = {
            inventoryitem = proxy(id, "components.inventoryitem", {}, recorded_methods(id, "components.inventoryitem", { "OnDropped" })),
            perishable = proxy(id, "components.perishable", {}, recorded_methods(id, "components.perishable", { "SetPercent" })),
            sleeper = state.sleeper and {} or nil,
            sanityaura = state.aura and { GetBaseAura = function() return state.aura end } or nil,
        }
        getmetatable(components.perishable).__index = function(_, key)
            return key == "GetPercent" and function() return state.percent end
                or recorded_methods(id, "components.perishable", { key })[key]
        end
        local values = {
            prefab = state.prefab, sounds = state.sounds, components = components, _infused_eaten = state.infused,
            Transform = proxy(id, "Transform", {}, recorded_methods(id, "Transform", { "SetPosition" })),
        }
        local methods = recorded_methods(id, "inst", { "Remove", "UpdateBrillianceVisual", "PutOnBrillianceCooldown" })
        if state.position then
            methods.GetPosition = function() return vector3(table.unpack(state.position)) end
        end
        if state.combat then
            components.combat = proxy(id, "components.combat", {}, recorded_methods(id, "components.combat", { "GetAttacked" }))
        end
        if state.registerDevice then
            methods.RegisterDevice = recorded_methods(id, "inst", { "RegisterDevice" }).RegisterDevice
        end
        methods.HasTag = function(_, tag) return tags[tag] == true end
        methods.IsValid = function() return true end
        methods.IsOnBrillianceCooldown = function() return state.cooldown == true end
        occupant = proxy(id, "inst", values, methods)
    end
    return occupant
end

-- Callback arguments by name: `self`, the `occupant`, the entity's `lootdropper`, `item:<prefab>:<foodtype>`, or `prefab:<name>`, which that prefab's fn builds.
local api_source_prefab local argument_items = {} local doer_tasks = {} local spawned, removal_listeners = {}, {} -- spawned: the last SpawnPrefab child of each name. local sleeper_inst, doer_inst -- `sleeper`: the entity a sleepingbag puts to sleep; only its AnimState overrides are recorded.
local function callback_argument(inst, value)
    if value == "self" then return inst end local key_prefab, key_kind = tostring(value):match("^key:([^:]+):(%l+)$") if key_prefab ~= nil then if argument_items[value] == nil then next_entity = next_entity + 1 argument_items[value] = proxy(next_entity, "inst", { prefab = key_prefab, components = { klaussackkey = key_kind ~= "none" and { truekey = key_kind == "true" or nil } or nil } }, recorded_methods(next_entity, "inst", { "Remove" })) proxy_methods[argument_items[value]].IsValid = function() return key_kind ~= "removed" end end return argument_items[value] end local source_prefab = tostring(value):match("^prefab:(.+)$") if source_prefab ~= nil then argument_items[value] = argument_items[value] or api_source_prefab(source_prefab) return argument_items[value] end if value == "sleeper" then if sleeper_inst == nil then next_entity = next_entity + 1 local id = next_entity sleeper_inst = proxy(id, "inst", { components = scenario.sleeperTemperature and { temperature = proxy(id, "components.temperature", {}, { GetCurrent = function() return scenario.sleeperTemperature end, SetTemperature = recorded_methods(id, "components.temperature", { "SetTemperature" }).SetTemperature }) } or nil, AnimState = proxy(id, "AnimState", {}, recorded_methods(id, "AnimState", { "OverrideSymbol", "OverrideItemSkinSymbol", "ClearOverrideSymbol" })) }, {}) end return sleeper_inst end if value == "doer" then if doer_inst == nil then next_entity = next_entity + 1 local id = next_entity local doer = scenario.doer or {} local methods = recorded_methods(id, "inst", { "PushEvent" }) if doer.name then methods.GetDisplayName = function() return doer.name end end methods.DoTaskInTime = function(_, seconds, callback, ...) record(id, "inst", "call", "DoTaskInTime", seconds, callback, ...) doer_tasks[#doer_tasks + 1] = { callback = callback, args = table.pack(...) } end methods.HasTag = function(_, tag) for _, own in ipairs(doer.tags or {}) do if own == tag then return true end end return false end if doer.inventory then methods.IsValid = function() return true end end if doer.position then methods.GetPosition = function() return vector3(table.unpack(doer.position)) end end doer_inst = proxy(id, "inst", { prefab = doer.prefab, userid = doer.userid, components = { health = doer.health and (function() local health = proxy(id, "components.health", { currenthealth = doer.health }, {}) proxy_methods[health].DoDelta = function(_, amount, ...) record(id, "components.health", "call", "DoDelta", amount, ...) proxy_values[health].currenthealth = proxy_values[health].currenthealth + amount end return health end)() or nil, attuner = doer.attuner and {} or nil, inventory = doer.hat and proxy(id, "components.inventory", {}, { GetEquippedItem = function() return callback_argument(inst, "item:" .. doer.hat .. ":") end, DropItem = recorded_methods(id, "components.inventory", { "DropItem" }).DropItem }) or doer.inventory and proxy(id, "components.inventory", {}, recorded_methods(id, "components.inventory", { "GiveItem" })) or nil, leader = doer.leader and proxy(id, "components.leader", {}, recorded_methods(id, "components.leader", { "AddFollower" })) or nil, sanity = doer.sanity and proxy(id, "components.sanity", {}, recorded_methods(id, "components.sanity", { "DoDelta" })) or nil, skilltreeupdater = doer.skills and { IsActivated = function(_, skill) record(id, "components.skilltreeupdater", "call", "IsActivated", skill) for _, own in ipairs(doer.skills) do if own == skill then return true end end return false end } or nil }, SoundEmitter = proxy(id, "SoundEmitter", {}, recorded_methods(id, "SoundEmitter", { "PlaySound" })), Transform = { GetWorldPosition = function() return table.unpack(doer.position or { 0, 0, 0 }) end } }, methods) end return doer_inst end if value == "catcher" then next_entity = next_entity + 1 local id = next_entity return proxy(id, "inst", { components = { inventory = proxy(id, "components.inventory", {}, recorded_methods(id, "components.inventory", { "GiveItem" })) } }, {}) end -- `doer`: a bundle unwrapper, a repairer, an eater or a spider a mutator changes (scenario.doer.prefab); only its sounds, events and task registrations are recorded, and with scenario.doer.leader its leader:AddFollower, with scenario.doer.inventory its inventory:GiveItem. `catcher`: a worker whose inventory:GiveItem is recorded, such as a bug net catching a bee.
    if value == "occupant" then return occupant_inst() end if value == "sanity-observer" then local observer = assert(scenario.sanityObserver, "sanityObserver fixture") return { components = { sanity = observer.crazy ~= nil and { IsCrazy = function() return observer.crazy end } or nil }, replica = { sanity = { IsInsanityMode = function() return observer.insanity end, GetPercentNetworked = function() return observer.percent end } }, HasTag = function(_, tag) for _, own in ipairs(observer.tags or {}) do if tag == own then return true end end return false end } end
    -- `point:x,y,z`: a Vector3, such as the point an ondeploy receives.
    local x, y, z = tostring(value):match("^point:([^,]+),([^,]+),([^,]+)$")
    if x ~= nil then return vector3(tonumber(x), tonumber(y), tonumber(z)) end local gone gone, x, y, z = tostring(value):match("^(%l+):([^,]+),([^,]+),([^,]+)$") if gone ~= "target" and gone ~= "removed" then x = nil end if x ~= nil then next_entity = next_entity + 1 local at = vector3(tonumber(x), tonumber(y), tonumber(z)) return proxy(next_entity, "inst", { Transform = { GetWorldPosition = function() return at:Get() end } }, { GetPosition = function() return at end, IsValid = function() return gone == "target" end }) end -- `target:x,y,z`: an entity standing there, such as a spell target; `removed:x,y,z`: one that is no longer valid.
    if value == "lootdropper" then
        local lootdropper = inst.components.lootdropper
        proxy_values[lootdropper].inst = inst; return lootdropper
    end
    if value == "skilltree-target" then
        next_entity = next_entity + 1
        local id = next_entity
        return proxy(id, "inst", { components = {
            skilltreeupdater = { IsActivated = function(_, skill)
                record(id, "components.skilltreeupdater", "call", "IsActivated", skill)
                return skill == scenario.activeSkill
            end },
        } }, {})
    end
    local living = tostring(value):match("^entity:(.*)$") if living ~= nil then if argument_items[value] == nil then argument_items[value] = create_entity() local living_tags, living_components = living:match("^([^:]*):?(.*)$") for tag in living_tags:gmatch("[^,]+") do argument_items[value]:AddTag(tag) end if living_components ~= "" then argument_items[value].entity:AddTransform() end for component in living_components:gmatch("[^,]+") do argument_items[value]:AddComponent(component) end end return argument_items[value] end local tagged = tostring(value):match("^tagged:(.*)$") if tagged ~= nil then if argument_items[value] == nil then next_entity = next_entity + 1 local id, set = next_entity, {} for tag in tagged:gmatch("[^,]+") do set[tag] = true end argument_items[value] = proxy(id, "inst", { Transform = { GetWorldPosition = function() return 0, 0, 0 end, GetRotation = function() return 0 end } }, { HasTag = function(_, tag) record(id, "inst", "call", "HasTag", tag) return set[tag] == true end }) end return argument_items[value] end local prefab, foodtype = tostring(value):match("^item:([^:]*):(.*)$") local equipslot if prefab == nil then prefab, equipslot = tostring(value):match("^equip:([^:]*):(.*)$") end -- `tagged:<tag>,...`: an entity with those tags whose HasTag is recorded, such as glommer's leader; it stands at the origin facing 0 (shadow_leech's daywalker).
    if prefab == nil then return value end
    if argument_items[value] == nil then
        next_entity = next_entity + 1
        argument_items[value] = proxy(next_entity, "inst", {
            prefab = prefab,
            components = { edible = foodtype ~= nil and foodtype ~= "" and { foodtype = foodtype, hungervalue = scenario.itemHunger } or nil, equippable = equipslot and { equipslot = equipslot } or nil, inventoryitem = scenario.itemsHeld and { GetGrandOwner = function() return inst end } or nil }, -- itemsHeld: the entity holds the item, as after trader:AcceptGift gave it. itemHunger: its edible.hungervalue.
        }, recorded_methods(next_entity, "inst", { "Remove", "Hide", "Show" })) -- SGglommer goo hides and shows the spawned fuel.
    end
    return argument_items[value]
end

create_entity = function()
    next_entity = next_entity + 1
    local entity = next_entity
    local components, tags = {}, {}
    -- inst.GUID: the recorded entity id, so a skin init_fn passing it can be matched to its entity.
    local fields = { components = components, GUID = entity }
    local methods = recorded_methods(entity, "inst", {
        "SetDeploySmartRadius", "SetStateGraph", "ListenForEvent", "RemoveEventCallback", "Remove", "Hide", "Show", "SetMaterial", "SetPrefabNameOverride",
        "AddPlatformFollower", "SetClientSideInventoryImageOverride",
    }) for name, value in pairs(scenario.instanceQueries or {}) do methods[name] = function(_, ...) record(entity, "inst", "call", name, ...) return value end end for _, name in ipairs(scenario.instanceMethods or {}) do methods[name] = function(_, ...) record(entity, "inst", "call", name, ...) end end -- instanceMethods: a profile's further recorded inst methods (player_common.lua AddInherentAction).
    methods.SetPhysicsRadiusOverride = physics_radius_override(entity, fields); methods.SetPrefabName = function(_, name) record(entity, "inst", "call", "SetPrefabName", name) fields.prefab = name end; methods.GetPhysicsRadius = function(self, default) return fields.physicsradiusoverride or (self.Physics ~= nil and self.Physics:GetRadius()) or default end -- EntityScript.
    methods.WatchWorldState = function(_, name, callback)
        record(entity, "inst", "call", "WatchWorldState", name, callback)
        local watchers = world_watchers[entity] or {}
        watchers[name] = callback
        world_watchers[entity] = watchers
    end
    methods.StopWatchingWorldState = function(_, name, callback)
        record(entity, "inst", "call", "StopWatchingWorldState", name, callback)
        world_watchers[entity][name] = nil
    end
    methods.PushEvent = function(_, name, data)
        record(entity, "inst", "call", "PushEvent", name, data) if scenario.dispatchEvents then for _, listener in ipairs((extra_listeners[entity] or {})[name] or {}) do listener(proxy_values[fields.entity].owner, data) end end -- dispatchEvents: with sourceComponents, the listeners the entity registered on itself run, as in entityscript.lua (stewer.lua hears container.lua).
    end
    methods.GetSkinBuild = methods.GetSkinBuild or function() return item_skins[entity] end -- instanceQueries answers first.
    methods.GetSkinName = methods.GetSkinBuild
    methods.ListenForEvent = function(_, name, callback, ...)
        record(entity, "inst", "call", "ListenForEvent", name, callback, ...)
        local listeners = event_callbacks[entity] or {}
        listeners[name] = callback; if (scenario.sourceComponents or scenario.allListeners) and select("#", ...) == 0 then local entry = extra_listeners[entity] or {} extra_listeners[entity] = entry entry[name] = entry[name] or {} table.insert(entry[name], callback) end if scenario.removeEvents and name == "onremove" and (...) ~= nil then local source = proxies[(...)].entity removal_listeners[source] = removal_listeners[source] or {} table.insert(removal_listeners[source], callback) end -- allListeners: every listener the entity registers on itself runs, in order (wilson.lua EmptyBeard after OnPlayerDeath). removeEvents: another entity's Remove runs the onremove listeners registered on it (beequeenhive.lua OnHiveRemoved).
        event_callbacks[entity] = listeners
    end
    methods.DoPeriodicTask = function(_, period, callback, initialdelay, ...)
        record(entity, "inst", "call", "DoPeriodicTask", period, callback, initialdelay, ...)
        periodic_callbacks[entity] = { callback = callback, args = table.pack(...) }
        return task_handle(entity)
    end
    local removed = false if scenario.removeInvalidates then local remove = methods.Remove methods.Remove = function(...) remove(...) removed = true end end if scenario.removeEvents then local remove = methods.Remove methods.Remove = function(self) remove(self) local listeners = removal_listeners[entity] or {} removal_listeners[entity] = nil for _, listener in ipairs(listeners) do listener(self) end end end engine_callbacks[methods.Remove] = "inst.Remove" -- removeInvalidates: IsValid is false once the entity removed itself, as in the engine.
    engine_callbacks[methods.ListenForEvent] = "inst.ListenForEvent"
    methods.DoTaskInTime = function(_, seconds, callback, ...)
        record(entity, "inst", "call", "DoTaskInTime", seconds, callback, ...)
        local tasks = task_callbacks[entity] or {}
        local at_time = tasks[seconds] or {}
        local task = { callback = callback, args = table.pack(...) }
        at_time[#at_time + 1] = task
        next_tasks[entity] = task
        tasks[seconds] = at_time
        task_callbacks[entity] = tasks
        return task_handle(entity, seconds)
    end
    methods.IsValid = function() return not removed end
    methods.IsAsleep = function() return scenario.asleep == true end; methods.IsInLimbo = function() return false end
    methods.GetPosition = function() return vector3(table.unpack(position)) end
    methods.GetCurrentPlatform = function() return scenario.platform end -- platform: true for an entity on a boat (spiderden.lua OnLoadPostPass).
    methods.RemoveComponent = function(_, name)
        record(entity, "inst", "call", "RemoveComponent", name)
        local removing = components[name] components[name] = nil for _, module in ipairs(scenario.sourceComponents or {}) do if module == name and removing ~= nil and removing.OnRemoveFromEntity then removing:OnRemoveFromEntity() end end -- EntityScript:RemoveComponent.
    end
    methods.SetBrain = function(_, brain)
        -- The brain class is a Lua table with cycles. Its Lua entry is already loaded by the profile.
        if brain == nil then record(entity, "inst", "call", "SetBrain", nil) return end; assert(type(brain) == "table", "expected a brain class")
        record(entity, "inst", "call", "SetBrain", table.unpack(brain_modules[brain] or {}))
    end
    methods.RemoveTag = function(_, tag)
        record(entity, "inst", "call", "RemoveTag", tag)
        tags[tag] = nil
    end
    methods.AddTag = function(_, tag)
        record(entity, "inst", "call", "AddTag", tag)
        tags[tag] = true
    end
    methods.HasTag = function(_, tag)
        record(entity, "inst", "call", "HasTag", tag)
        return tags[tag] == true end; methods.HasAnyTag = function(_, ...) for _, tag in ipairs(type((...)) == "table" and (...) or { ... }) do if tags[tag] then return true end end return false
    end methods.HasOneOfTags = methods.HasAnyTag methods.HasAllTags = function(_, ...) for _, tag in ipairs(type((...)) == "table" and (...) or { ... }) do if not tags[tag] then return false end end return true end -- entityscript.lua:594.
    methods.AddComponent = function(self, name)
        for _, module in ipairs(scenario.sourceComponents or {}) do if module == name then record(entity, "inst", "call", "AddComponent", name) if scenario.componentUpdates then api_component_updates(self, entity, components, name) elseif name == "amphibiouscreature" or name == "embarker" or name == "updatelooper" or name == "complexprojectile" then local fields = entity_fields[self] fields.replica = fields.replica or {} fields.StartUpdatingComponent = function(_, component) record(entity, "inst", "call", "StartUpdatingComponent", name) if name == "updatelooper" or name == "complexprojectile" then updating[#updating + 1] = component end end fields.StopUpdatingComponent = function(_, component) record(entity, "inst", "call", "StopUpdatingComponent", name) for i = #updating, 1, -1 do if updating[i] == component then table.remove(updating, i) end end end end local class = source_component_loader("components/" .. name) if class.WatchWorldState == nil then class.WatchWorldState = function(component, var, fn) component.inst:WatchWorldState(var, fn) world_watchers[entity][var] = setmetatable({}, { __call = function(_, _, value) return fn(component, value) end }) end end --[[ entityscript.lua 42 ComponentWatchWorldState: the watcher runs on the component. ]] local component = class(self) components[name] = component if scenario.componentReferences then proxies[component] = { kind = "reference", entity = entity, target = "components." .. name } end return component end end; local names = component_methods[name] if scenario.componentMethods and scenario.componentMethods[name] then names = { table.unpack(names or {}) } for _, method in ipairs(scenario.componentMethods[name]) do names[#names + 1] = method end end assert(names or api_on_missing, "unsupported component: " .. name) names = names or {} -- componentMethods: a profile's further components and recorded component methods.
        record(entity, "inst", "call", "AddComponent", name)
        local target = "components." .. name
        local component_calls = name == "stackable" and stackable_methods(entity, target) or recorded_methods(entity, target, names); if name == "lootdropper" then component_calls.SetChanceLootTable = function(component, loot) record(entity, target, "call", "SetChanceLootTable", loot) proxy_values[component].chanceloottable = loot end end -- lootdropper.lua keeps the table name.
        if name == "workable" then
            component_calls.SetMaxWork = function(component, value)
                record(entity, target, "call", "SetMaxWork", value)
                proxy_values[component].maxwork = math.max(1, value or 10)
            end
            local callbacks = {}
            work_callbacks[entity] = callbacks
            for _, setter in ipairs({ "SetOnWorkCallback", "SetOnFinishCallback", "SetOnLoadFn" }) do
                component_calls[setter] = function(_, callback)
                    record(entity, target, "call", setter, callback)
                    callbacks[setter] = callback
                end
            end
        elseif name == "werebeast" or name == "weapon" or name == "equippable" or name == "inventoryitem" then
            local callbacks = item_callbacks[entity] or {}
            item_callbacks[entity] = callbacks
            local setters = name == "werebeast" and { "SetOnWereFn", "SetOnNormalFn" } or name == "equippable" and { "SetOnEquip", "SetOnUnequip", "SetOnEquipToModel" } or name == "weapon" and { "SetOnAttack" } or { "SetOnDroppedFn" }
            for _, setter in ipairs(setters) do
                component_calls[setter] = function(_, callback)
                    record(entity, target, "call", setter, callback)
                    callbacks[setter] = callback
                end
            end
        elseif name == "timer" then
            local timers = {}
            component_calls.TimerExists = function(_, timer) return timers[timer] ~= nil end; component_calls.GetTimeLeft = function(_, timer) return timers[timer] end
            component_calls.StartTimer = function(_, timer, seconds)
                record(entity, target, "call", "StartTimer", timer, seconds)
                timers[timer] = seconds
            end
            component_calls.StopTimer = function(_, timer)
                record(entity, target, "call", "StopTimer", timer)
                timers[timer] = nil
            end
        elseif name == "floater" then
            component_calls.IsFloating = function() return false end
            local settings = {}
            float_settings[entity] = settings
            for _, setter in ipairs(names) do
                component_calls[setter] = function(_, ...)
                    record(entity, target, "call", setter, ...)
                    settings[#settings + 1] = { setter, table.pack(...) }
                end
            end
        elseif name == "beard" then
            component_calls.AddCallback = function(_, days, callback)
                record(entity, target, "call", "AddCallback", days, callback)
                component_callbacks[target .. ".AddCallback" .. days .. entity] = callback
            end
        elseif name == "occupiable" then
            component_calls.GetOccupant = function() return occupied and occupant_inst() or nil end
            component_calls.IsOccupied = function() return occupied == true end
            component_calls.Harvest = function()
                record(entity, target, "call", "Harvest")
                occupied = false
                return occupant_inst()
            end
        elseif name == "boatringdata" then
            component_calls.SetRadius = function(_, radius)
                record(entity, target, "call", "SetRadius", radius)
                ring_radius[entity] = radius
            end
        elseif name == "boatring" then
            component_calls.GetRadius = function() return ring_radius[entity] end
        elseif name == "combat" then local component_target = target local state = { inst = self, target = nil, defaultdamage = 0, attackperiod = 2, attackrange = 3, laststartattacktime = 0 } local function argument(target) if target == nil then return nil end return target.replayId or target end component_calls.SetTarget = function(_, target) record(entity, component_target, "call", "SetTarget", argument(target)) state.target = target if target ~= nil then self:PushEvent("newcombattarget", { target = target }) end end component_calls.SetDefaultDamage = function(_, value) record(entity, component_target, "call", "SetDefaultDamage", value) state.defaultdamage = value end component_calls.SetRange = function(_, range, hit) record(entity, component_target, "call", "SetRange", range, hit) state.attackrange = range end component_calls.SetAttackPeriod = function(_, period) record(entity, component_target, "call", "SetAttackPeriod", period) state.attackperiod = period end component_calls.StartAttack = function() record(entity, component_target, "call", "StartAttack") end component_calls.SetRetargetFunction = function(_, period, fn) record(entity, component_target, "call", "SetRetargetFunction", period, fn) state.retargetperiod, state.targetfn = period, fn end component_calls.SetKeepTargetFunction = function(_, fn) record(entity, component_target, "call", "SetKeepTargetFunction", fn) state.keeptargetfn = fn end --[[ combat.lua SetKeepTargetFunction: keeptargetfn, which a replay callback step calls ]] component_calls.TryAttack = function(_, target) target = target or state.target record(entity, component_target, "call", "TryAttack", argument(target)) if self.sg ~= nil and self.sg:HasStateTag("attack") then return true end if target ~= nil then self:PushEvent("doattack", { target = target }) return true end return false end component_calls.DoAttack = function(_, target) target = target or state.target record(entity, component_target, "call", "DoAttack", argument(target)) end components[name] = proxy(entity, target, state, component_calls) elseif name == "health" then -- attackrange 3 is combat.lua:29's default, which SetRange replaces.
            -- components/health.lua: the queries follow the recorded health; no callback runs by itself.
            local current, maximum = 100, 100
            component_calls.SetMaxHealth = function(_, value)
                record(entity, target, "call", "SetMaxHealth", value)
                current, maximum = value, value
            end
            component_calls.SetCurrentHealth = function(_, value)
                record(entity, target, "call", "SetCurrentHealth", value)
                current = value
            end
            component_calls.SetPercent = function(_, ...)
                record(entity, target, "call", "SetPercent", ...)
                current = (...) * maximum
            end
            component_calls.GetPercent = function() return current / maximum end
            component_calls.IsDead = function() return current <= 0 end
        elseif name == "stackable" then
            -- stackable:Get() of a single: the inst itself.
            component_calls.Get = function()
                record(entity, target, "call", "Get")
                return self
            end
        elseif name == "sleeper" then
            component_calls.IsAsleep = function() return scenario.asleep == true end
        elseif name == "inventory" then
            local slot
            component_calls.GiveItem = function(_, item)
                record(entity, target, "call", "GiveItem", item)
                slot = item
            end
            local equipped = {} component_calls.Equip = function(_, item) record(entity, target, "call", "Equip", item) equipped[item.components.equippable.equipslot or "hands"] = item end component_calls.GetEquippedItem = function(_, equipslot) return equipped[equipslot] end component_calls.GetItemInSlot = function() return slot end component_calls.ForEachItem = function(_, fn) if slot ~= nil then fn(slot) end end component_calls.RemoveItemBySlot = function(_, index) local item = slot slot = nil record(entity, target, "call", "RemoveItemBySlot", index) return item end component_calls.DropItem = function(_, item, ...) record(entity, target, "call", "DropItem", item, ...) end component_calls.DropEverything = function(_, ...) record(entity, target, "call", "DropEverything", ...) end component_calls.TransferInventory = function(_, other) record(entity, target, "call", "TransferInventory", other) end component_calls.Unequip = function(_, equipslot) record(entity, target, "call", "Unequip", equipslot) local item = equipped[equipslot] equipped[equipslot] = nil return item end
        elseif name == "bathbombable" then
            -- components/bathbombable.lua: prefab callbacks read its two state fields.
            local state, onbathbombed = { can_be_bathbombed = true, is_bathbombed = false }, nil
            component_calls.SetOnBathBombedFn = function(_, callback)
                record(entity, target, "call", "SetOnBathBombedFn", callback)
                onbathbombed = callback
            end
            component_calls.DisableBathBombing = function()
                record(entity, target, "call", "DisableBathBombing")
                state.can_be_bathbombed, state.is_bathbombed = false, false
            end
            component_calls.Reset = function()
                record(entity, target, "call", "Reset")
                state.can_be_bathbombed, state.is_bathbombed = true, false
            end
            -- The prefab's OnLoad and the sandbox both call it, so the call itself is not recorded.
            component_calls.OnBathBombed = function()
                state.can_be_bathbombed, state.is_bathbombed = false, true
                onbathbombed(components[name].inst)
            end
            state.inst = self
            components[name] = proxy(entity, target, state, component_calls)
        elseif name == "mine" then
            -- components/mine.lua: Reset, Spring, Explode and Deactivate set issprung and inactive and run the callbacks the
            -- prefab registered. Reset's StartTesting asks testtimefn for the test period, recorded as its return;
            -- MineTest's periodic search is not run.
            local callbacks = {}
            for _, setter in ipairs({ "SetOnExplodeFn", "SetOnResetFn", "SetOnSprungFn", "SetOnDeactivateFn", "SetTestTimeFn" }) do
                component_calls[setter] = function(_, callback)
                    record(entity, target, "call", setter, callback)
                    callbacks[setter] = callback
                end
            end
            local state = { issprung = false, inactive = true, inst = self }
            component_calls.Reset = function()
                record(entity, target, "call", "Reset")
                state.issprung, state.inactive = false, false
                if callbacks.SetOnResetFn ~= nil then callbacks.SetOnResetFn(self) end
                local testtimefn = callbacks.SetTestTimeFn
                if testtimefn ~= nil then
                    local info = debug.getinfo(testtimefn, "S")
                    append(entity, target, "return", "testtimefn", { file = info.source:match("^@(.+)$"), line = info.linedefined }, testtimefn(self))
                end
            end
            component_calls.Spring = function()
                record(entity, target, "call", "Spring")
                state.issprung, state.inactive = true, false
                if callbacks.SetOnSprungFn ~= nil then callbacks.SetOnSprungFn(self) end
            end
            component_calls.Explode = function(_, victim)
                record(entity, target, "call", "Explode", victim)
                state.issprung, state.inactive = true, false
                if callbacks.SetOnExplodeFn ~= nil then callbacks.SetOnExplodeFn(self, victim) end
            end
            component_calls.Deactivate = function()
                record(entity, target, "call", "Deactivate")
                state.issprung, state.inactive = false, true
                if callbacks.SetOnDeactivateFn ~= nil then callbacks.SetOnDeactivateFn(self) end
            end
            components[name] = proxy(entity, target, state, component_calls)
        elseif name == "bathingpool" then
            -- No occupant can be recorded: entering a pool runs the player stategraph.
            component_calls.ForEachOccupant = function(_, callback, ...)
                record(entity, target, "call", "ForEachOccupant", callback, ...)
            end
            local radius
            component_calls.SetRadius = function(_, value)
                record(entity, target, "call", "SetRadius", value)
                radius = value
            end
            component_calls.GetRadius = function() return radius end
        elseif name == "lootdropper" and scenario.lootEntities then
            -- The scenario uses a fixed loot list and no probabilistic loot tables.
            local loot
            component_calls.SetLoot = function(_, items)
                record(entity, target, "call", "SetLoot", items)
                loot = items
            end
            component_calls.GenerateLoot = function()
                record(entity, target, "call", "GenerateLoot")
                return assert(loot, "GenerateLoot requires a recorded fixed loot list")
            end
            component_calls.SpawnLootPrefab = function(_, ...)
                record(entity, target, "call", "SpawnLootPrefab", ...)
                next_entity = next_entity + 1
                local loot = next_entity
                return proxy(loot, "inst", {
                    Transform = proxy(loot, "Transform", {}, {
                        GetWorldPosition = function() return 0, 0, 0 end,
                        SetScale = function(_, ...) record(loot, "Transform", "call", "SetScale", ...) end,
                    }),
                    Physics = proxy(loot, "Physics", {}, recorded_methods(loot, "Physics", { "Teleport" })),
                }, {})
            end
        elseif name == "constructionsite" then
            -- components/constructionsite.lua: one material, up to the plan's amount.
            local materials = {}
            component_calls.AddMaterial = function(_, material, num)
                record(entity, target, "call", "AddMaterial", material, num)
                local held = materials[material] or 0
                local delta = math.min(num, scenario.planAmount - held)
                materials[material] = held + delta
                return num - delta
            end
            component_calls.RemoveMaterial = function(_, material, num)
                record(entity, target, "call", "RemoveMaterial", material, num)
                num = math.min(num, materials[material] or 0)
                materials[material] = (materials[material] or 0) - num
                return num
            end
            component_calls.GetMaterialCount = function(_, material) return materials[material] or 0 end
            component_calls.GetSlotCount = function() return (select(2, next(materials))) or 0 end
        elseif name == "burnable" then
            local burning, light_radius = false, scenario.lightRadius
            component_calls.Extinguish = function()
                record(entity, target, "call", "Extinguish")
                burning = false
            end
            component_calls.Ignite = function()
                record(entity, target, "call", "Ignite")
                burning = true
            end
            component_calls.IsBurning = function() return burning end if scenario.burnFxData then local fxdata = {} component_calls.fxdata = fxdata component_calls.AddBurnFX = function(_, prefab, offset, ...) record(entity, target, "call", "AddBurnFX", prefab, offset, ...) local index = #fxdata + 1 fxdata[index] = proxy(entity, target .. ".fxdata" .. index, { prefab = prefab, x = offset.x, y = offset.y, z = offset.z }, {}) end end -- burnFxData: burnable.lua's list of registered fires, whose offsets prefabskin.lua campfire_init_fn rewrites before FixFX.
            component_calls.GetLargestLightRadius = function() return light_radius end
        elseif name == "fueled" then
            -- components/fueled.lua: the section queries follow the recorded fuel level; no callback runs by itself.
            local fuel, sections = 0, 1
            local state = { maxfuel = 0 }
            component_calls.SetSections = function(_, value)
                record(entity, target, "call", "SetSections", value)
                sections = value
            end
            component_calls.InitializeFuelLevel = function(_, value)
                record(entity, target, "call", "InitializeFuelLevel", value)
                fuel = value
            end
            component_calls.MakeEmpty = function()
                record(entity, target, "call", "MakeEmpty")
                fuel = 0
            end
            component_calls.IsEmpty = function() return fuel <= 0 end
            component_calls.GetPercent = function() return state.maxfuel > 0 and fuel / state.maxfuel or 0 end
            component_calls.GetCurrentSection = function(self)
                return fuel <= 0 and 0 or math.min(math.floor(self:GetPercent() * sections) + 1, sections)
            end
            component_calls.GetSectionPercent = function(self)
                return self:GetPercent() * sections - self:GetCurrentSection() + 1
            end
            components[name] = proxy(entity, target, state, component_calls)
        elseif name == "lunarhailbuildup" then
            component_calls.IsBuildupWorkable = function()
                return lunar_hail_workable
            end
        elseif name == "childspawner" then
            -- Only constructor timer inputs are simulated here. Lua owns the prefab's decision to release children.
            local periods = { Spawn = { 20, 2 }, Regen = { 20, 2 } }
            for _, kind in ipairs({ "Spawn", "Regen" }) do
                local setter = "Set" .. kind .. "Period"
                component_calls[setter] = function(_, period, variance)
                    if variance == nil then
                        record(entity, target, "call", setter, period)
                    else
                        record(entity, target, "call", setter, period, variance)
                    end
                    periods[kind] = { period, variance or period * 0.1 }
                    math.random() -- SetSpawnPeriod / SetRegenPeriod sample the internal deadline.
                end
                component_calls["GetTimeToNext" .. kind] = function()
                    local period, variance = table.unpack(periods[kind])
                    return period + (math.random() * 2 - 1) * variance
                end
            end
            component_calls.SetMaxChildren = function(self, max)
                record(entity, target, "call", "SetMaxChildren", max)
                proxy_values[self].maxchildren = max
                proxy_values[self].childreninside = max
            end
            component_calls.SetMaxEmergencyChildren = function(self, max)
                record(entity, target, "call", "SetMaxEmergencyChildren", max)
                proxy_values[self].maxemergencychildren = max
                proxy_values[self].emergencychildreninside = max
            end
            component_calls.IsFull = function(self) return self.childreninside >= self.maxchildren end
            component_calls.IsEmergencyFull = function(self) return self.emergencychildreninside >= self.maxemergencychildren end; component_calls.SpawnChild = function(_, name, prefab) local child = create_entity(); if prefab ~= nil then record(entity, target, "call", "SpawnChild", name, child, prefab) else record(entity, target, "call", "SpawnChild", name, child) end; return child end; component_calls.CanSpawn = function() return true end
            components[name] = proxy(entity, target, { inst = self, childreninside = 1, regening = true, maxchildren = 0, maxemergencychildren = 0, emergencychildreninside = 0, childrenoutside = {} }, component_calls)
        elseif name == "playerprox" then
            -- SetPlayerAliveMode(inst.components.playerprox.AliveModes.AliveOnly): the enum the constructor passes.
            component_calls.AliveModes = { AliveOnly = "AliveOnly" }
        end
        if name == "childspawner" or name == "sleepingbag" or name == "trap" or name == "amphibiouscreature" or name == "acidinfusible" or name == "fueled" or name == "firedetector" or name == "hauntable" or name == "constructionsite" or name == "lootdropper"
            or name == "shelf" or name == "gestaltcapturable" or name == "trader" or name == "sleeper" or name == "plantresearchable"
            or name == "periodicspawner" or name == "preserver" or name == "halloweenmoonmutable" or name == "hunger" or name == "domesticatable" or name == "eater" or name == "combat" or name == "playerprox" or name == "burnable" or name == "unwrappable" or name == "bundlemaker" or name == "crop" or name == "finiteuses" or name == "spellcaster" or name == "forgerepairable" or name == "forgerepair" or name == "explosive" or name == "edible" or name == "cookable" or name == "inventoryitem" or name == "perishable" or name == "colouraddersync" or name == "drownable" or name == "frostybreather" or name == "follower" or name == "circuitnode" or name == "portablestructure" or (name == "container_proxy" and scenario.pocketDimensions) then
            for method, call in pairs(component_calls) do
                if method:match("^Set") then
                    component_calls[method] = function(component, ...)
                        component_callbacks[target .. "." .. method .. entity] = (...); if name == "burnable" and method == "SetOnBurntFn" then proxy_values[component].onburnt = (...) end
                        return call(component, ...)
                    end
                end
            end
        end
        if name == "container" and scenario.containerItems then local function hold(items) local held = {} for i, item in ipairs(items or {}) do local tagged = {} for _, tag in ipairs(item.tags or {}) do tagged[tag] = true end held[i] = { prefab = item.prefab, components = { container = item.contents and { FindItem = function(_, fn) for _, inner in ipairs(hold(item.contents)) do if fn(inner) then return inner end end end } or nil }, HasTag = function(_, tag) return tagged[tag] == true end } end return held end component_calls.FindItems = function(_, fn) local found = {} for _, item in ipairs(hold(scenario.containerItems)) do if fn(item) then found[#found + 1] = item end end record(entity, target, "call", "FindItems", fn, #found) return found end end for method, value in pairs(scenario.queries and scenario.queries[name] or {}) do -- containerItems: what the container holds, `contents` nested in an item; FindItems runs the Lua filter over it and records how many it found.
            if value == "nil" then value = nil end if type(value) == "string" and (value:match("^tagged:") or value:match("^point:")) then value = callback_argument(self, value) end -- `tagged:<tag>,...`: the query answers an entity with those tags, such as an item's GetGrandOwner.
            local recorded = false for _, listed in ipairs(component_methods[name] or {}) do recorded = recorded or listed == method end component_calls[method] = function(_, ...) if recorded then record(entity, target, "call", method, ...) end return value end -- A recorded method keeps its call operation, such as follower:IsNearLeader(7).
        end
        local component = components[name] or proxy(entity, target, { inst = self }, component_calls)
        for field, value in pairs(scenario.componentFields and scenario.componentFields[name] or {}) do
            proxy_values[component][field] = value
        end
        components[name] = component
        return component
    end
    methods.SpawnChild = function(_, name)
        local child = create_entity()
        record(entity, "inst", "call", "SpawnChild", name, child)
        return child
    end

    local engine_methods = recorded_methods(entity, "entity", { "SetPristine", "SetParent", "SetAABB", "SetCanSleep", "Hide" }) local parent engine_methods.SetParent = function(_, ...) parent = (...) record(entity, "entity", "call", "SetParent", ...) end engine_methods.GetParent = function() return parent and proxy_values[parent] and proxy_values[parent].owner end engine_methods.AddFollower = function() record(entity, "entity", "call", "AddFollower") local follower = proxy(entity, "Follower", {}, recorded_methods(entity, "Follower", { "FollowSymbol", "StopFollowing" })) fields.Follower = follower return follower end
    local engine_objects = {
        Transform = { "SetNoFaced", "SetTwoFaced", "SetFourFaced", "SetSixFaced", "SetEightFaced", "SetPosition", "SetScale", "SetRotation", "SetFromProxy" },
        AnimState = {
            "SetBank", "SetBuild", "PlayAnimation", "PushAnimation", "SetLightOverride",
            "ClearOverrideSymbol", "OverrideSymbol", "SetFinalOffset", "Hide", "HideSymbol",
            -- prefabskin.lua init_fns: basic_init_fn SetSkin, and the item skin symbols of a child.
            "SetSkin", "OverrideItemSkinSymbol", "Show", "SetRayTestOnBB",
            "SetBankAndPlayAnimation", "SetFrame", "SetTime", "Pause", "AnimateWhilePaused", "SetOceanBlendParams", "SetLayer", "SetSortOrder", "SetFloatParams", "SetOrientation", "ClearAllOverrideSymbols", "SetAddColour", "SetScale", "SetSymbolLightOverride",
            "AddOverrideBuild", "ClearOverrideBuild", "ClearSymbolBloom", "SetMultColour", "OverrideMultColour", "UsePointFiltering", "SetInheritsSortKey", "SetClientsideBuildOverride", "SetSymbolMultColour", "SetBloomEffectHandle", "ClearBloomEffectHandle", "SetSymbolAddColour", "SetSymbolBloom", "SetErosionParams", "SetDeltaTimeMultiplier",
        },
        MiniMapEntity = { "SetIcon", "SetCanUseCache", "SetDrawOverFogOfWar", "SetEnabled", "SetPriority" },
        PhysicsWaker = { "SetTimeBetweenWakeTests" },
        DynamicShadow = { "SetSize", "Enable" },
        Light = { "Enable", "SetFalloff", "SetIntensity", "SetColour", "SetRadius", "EnableClientModulation" },
        Physics = { "SetMass", "SetCollisionGroup", "SetCollisionMask", "SetCapsule", "SetFriction", "SetDamping", "CollidesWith", "ClearCollidesWith", "ClearCollisionMask", "SetRestitution", "SetSphere", "SetCollisionCallback", "SetDontRemoveOnSleep", "Teleport", "SetCollides", "SetCylinder", "SetTriangleMesh", "SetMotorVel", "SetMotorVelOverride", "ClearMotorVelOverride", "SetVel", "SetActive", "ClearLocalCollisionMask", "Stop" },
        SoundEmitter = { "PlaySound", "PlaySoundWithParams", "KillSound", "PlayingSound", "SetParameter" },
        Network = {},
    } for name, names in pairs(scenario.engineObjects or {}) do local listed = { table.unpack(engine_objects[name] or {}) } for _, method in ipairs(names) do listed[#listed + 1] = method end engine_objects[name] = listed end -- engineObjects: a profile's further engine objects and recorded methods (the player's LightWatcher).
    for name, names in pairs(engine_objects) do
        local method = "Add" .. name
        engine_methods[method] = function()
            record(entity, "entity", "call", method)
            local methods = recorded_methods(entity, name, names)
            if name == "Transform" then
                methods.GetWorldPosition = function() return table.unpack(position) end
                local rotation = 0
                methods.SetRotation = function(_, value)
                    record(entity, name, "call", "SetRotation", value)
                    rotation = value
                end
                methods.GetRotation = function() return rotation end
            elseif name == "AnimState" then
                local current
                methods.PlayAnimation = function(_, ...)
                    record(entity, name, "call", "PlayAnimation", ...)
                    current = (...)
                end
                methods.GetCurrentAnimationNumFrames = function()
                    local frames = scenario.animationFrames and scenario.animationFrames[current]
                    return (assert(frames, "no frame count for " .. tostring(current)))
                end
                methods.IsCurrentAnimation = function(_, clip) return current == clip end animation_setters[entity] = function(clip) current = clip end
                methods.GetCurrentAnimationFrame = function() return scenario.currentFrame or 0 end
                methods.GetCurrentAnimationLength = function() return scenario.animationLengths and assert(scenario.animationLengths[current], current) or scenario.animationLength end -- animationLengths: seconds by clip.
                methods.GetCurrentAnimationTime = function() return scenario.currentAnimationTime or 0 end
                methods.GetBuild = function() return scenario.currentBuild end methods.GetBankHash = function() return scenario.currentBank end
            elseif name == "Light" then local enabled = true methods.Enable = function(_, value) record(entity, name, "call", "Enable", value) enabled = value end methods.IsEnabled = function() return enabled end elseif name == "SoundEmitter" then local named = {} methods.PlaySound = function(_, ...) local arguments = table.pack(...) record(entity, name, "call", "PlaySound", table.unpack(arguments, 1, arguments.n)) if arguments[2] ~= nil then named[arguments[2]] = arguments[1] end end methods.PlaySoundWithParams = function(_, ...) record(entity, name, "call", "PlaySoundWithParams", ...) end methods.KillSound = function(_, sound_name) record(entity, name, "call", "KillSound", sound_name) named[sound_name] = nil end methods.PlayingSound = function(_, sound_name) return named[sound_name] ~= nil end methods.SetParameter = function(_, sound_name, parameter, value) record(entity, name, "call", "SetParameter", sound_name, parameter, value) end methods.KillAllSounds = function() record(entity, name, "call", "KillAllSounds") named = {} end elseif name == "Physics" then
                -- Obstacle profiles set mass to zero before their callbacks query it.
                local mass
                methods.SetMass = function(_, value)
                    record(entity, name, "call", "SetMass", value)
                    mass = value
                end
                local active = true
                methods.SetActive = function(_, value)
                    record(entity, name, "call", "SetActive", value)
                    active = value
                end
                methods.IsActive = function() return active end methods.SetCollisionCallback = function(_, fn) record(entity, name, "call", "SetCollisionCallback", fn) collision_callbacks[entity] = fn end
                methods.GetMass = function() return mass or 0 end; local collision_mask = 0 local function mask_call(method, update) methods[method] = function(_, ...) record(entity, name, "call", method, ...) local groups = table.pack(...) for i = 1, groups.n do if math.type(groups[i]) ~= "integer" then return end end collision_mask = update(collision_mask, groups) end end mask_call("SetCollisionMask", function(_, groups) local mask = 0 for i = 1, groups.n do mask = mask | groups[i] end return mask end) mask_call("CollidesWith", function(mask, groups) return mask | groups[1] end) mask_call("ClearCollidesWith", function(mask, groups) return mask & ~groups[1] end) mask_call("ClearCollisionMask", function() return 0 end) methods.GetCollisionMask = function() return collision_mask end; local radius methods.SetCapsule = function(_, value, height) record(entity, name, "call", "SetCapsule", value, height) radius = value end; methods.GetRadius = function() return radius end -- GetCollisionMask: the COLLISION groups these setters OR together.
            end
            local object = proxy(entity, name, {}, methods)
            fields[name] = object
            return object
        end
    end
    if scenario.stategraph then
        local sg_methods = recorded_methods(entity, "sg", { "GoToState" })
        sg_methods.HasStateTag = function() return false end sg_methods.HasAnyStateTag = sg_methods.HasStateTag sg_methods.HasState = sg_methods.HasStateTag
        fields.sg = proxy(entity, "sg", { currentstate = { name = "idle" }, statemem = proxy(entity, "sg.statemem", {}, {}), mem = proxy(entity, "sg.mem", {}, {}) }, sg_methods)
    end
    fields.entity = proxy(entity, "entity", {}, engine_methods)
    local inst = proxy(entity, "inst", fields, methods) proxy_values[fields.entity].owner = inst -- GetParent answers the inst whose entity SetParent was given.
    entity_fields[inst] = fields if on_create then on_create(inst) end
    return inst
end

local resolve_prefab api_source_prefab = function(name) local child = resolve_prefab(name) entity_fields[child].prefab, entity_fields[child].persists = name, true return child end -- persists: EntityScript's default.

local api = {
    operations = operations,
    setVector3 = function(constructor)
        vector3 = constructor
    end,
    -- TheSim:FindEntities answers with the scenario's entities: `workable` says whether each can be worked; `position`,
    -- `hidden`, `placer` and `parented` are what a query about players reads.
    -- AllPlayers for simutil.lua's FindClosestPlayer* queries: scenario.players gives each player's position and
    -- whether it is a ghost. The query's distance check and the player passed on are recorded through the entity.
    players = function()
        local players = {}
        for i, state in ipairs(scenario.players or {}) do
            next_entity = next_entity + 1
            local id = next_entity
            local px, py, pz = table.unpack(state.position or { 0, 0, 0 })
            players[i] = proxy(id, "inst", {
                prefab = "wilson",
                components = {},
                replica = {},
                entity = { IsVisible = function() return true end, IsValid = function() return true end }, Transform = { GetWorldPosition = function() return px, py, pz end }, -- faceentity.lua faces a player found by FindPlayersInRangeSq.
            }, {
                IsValid = function() return true end, GetPosition = function() return vector3(px, py, pz) end, GetPhysicsRadius = function(_, default) return state.physicsRadius or default end, GetBufferedAction = function() if not state.trading then return nil end environment.ACTIONS.USEITEMON = environment.ACTIONS.USEITEMON or { kind = "symbol", name = "ACTIONS.USEITEMON" } return { target = recorded_inst, action = environment.ACTIONS.USEITEMON } end, -- GetPhysicsRadius: chaseandattack.lua:85.
                HasTag = function(_, tag) return tag == "player" or (tag == "playerghost" and state.ghost == true) end,
                GetDistanceSqToPoint = function(_, x, _, z)
                    if type(x) == "table" then x, z = x.x, x.z end
                    return (px - x) * (px - x) + (pz - z) * (pz - z)
                end,
            })
        end
        return players
    end,
    findEntities = function(found)
        return function(_, x, y, z, radius, must, cant, oneof)
            record(0, "global", "call", "FindEntities", x, y, z, radius, must, cant, oneof)
            local entities = {} local found = scenario.findEntitiesCalls and (table.remove(scenario.findEntitiesCalls, 1) or {}) or found -- findEntitiesCalls: one answer list per call, in order.
            for i, state in ipairs(found or {}) do
                next_entity = next_entity + 1
                local id = next_entity
                local workable = proxy(id, "components.workable", {}, {
                    CanBeWorked = function() return state.workable end,
                    Destroy = function(_, worker)
                        record(id, "components.workable", "call", "Destroy", worker)
                    end,
                })
                -- `attackable`: a combat target whose CanBeAttacked answers it; GetAttacked is recorded.
                local combat = state.attackable ~= nil and proxy(id, "components.combat", {}, {
                    CanBeAttacked = function() return state.attackable end,
                    GetAttacked = function(_, ...) record(id, "components.combat", "call", "GetAttacked", ...) end,
                }) or nil
                -- doareasleep (mandrake_inactive.lua:21-45): `frozen`, `stuck`, `fossilized` answer the checks; `mount`
                -- gives a rider whose mount's PushEvent is recorded; `sleeper` and `grogginess` record their Add* call.
                local function query(name, method, value)
                    return value ~= nil and proxy(id, "components." .. name, {}, { [method] = function() return value end }) or nil
                end local declared = {} for name, component in pairs(state.components or {}) do local target, answers = "components." .. name, {} for method, value in pairs(component.returns or {}) do answers[method] = function(_, ...) record(id, target, "call", method, ...) return value end end declared[name] = proxy(id, target, component.fields or {}, answers) end -- `components: { name: { fields, returns } }`: components with these fields, and recorded methods answering these values.
                local mount = state.mount and proxy(id + 1000, "inst", {}, recorded_methods(id + 1000, "inst", { "PushEvent" })) or nil
                local rider = state.mount and proxy(id, "components.rider", {}, { GetMount = function() return mount end }) or nil
                local sleeper = state.sleeper and proxy(id, "components.sleeper", {}, recorded_methods(id, "components.sleeper", { "AddSleepiness" })) or nil
                local grogginess = state.grogginess and proxy(id, "components.grogginess", {}, recorded_methods(id, "components.grogginess", { "AddGrogginess" })) or nil
                if state.doer then
                    entities[i] = callback_argument(nil, "doer")
                else
                entities[i] = proxy(id, "inst", {
                    components = { burnable = state.burning ~= nil and { burning = state.burning } or nil,
                        workable = workable, placer = state.placer and {} or nil, combat = combat,
                        freezable = query("freezable", "IsFrozen", state.frozen), health = state.dead ~= nil and proxy(id, "components.health", {}, { IsDead = function() return state.dead end, IsInvincible = function() return false end }) or nil,
                        pinnable = query("pinnable", "IsStuck", state.stuck),
                        fossilizable = query("fossilizable", "IsFossilized", state.fossilized),
                        rider = rider, sleeper = sleeper, grogginess = grogginess,
                    },
                    Transform = {
                        GetWorldPosition = function() return table.unpack(state.position or { 0, 0, 0 }) end,
                    }, Light = state.lightRadius and { GetCalculatedRadius = function() return state.lightRadius end } or nil, -- farm_plants.lua IsTooDarkToGrow.
                    entity = {
                        IsVisible = function() return not state.hidden end,
                        GetParent = function() return state.parented and {} or nil end,
                    }, isplayer = table.concat(state.tags or {}, " "):find("%f[%w_]player%f[^%w_]") ~= nil,
                }, { Remove = function() record(id, "inst", "call", "Remove") end, GetPhysicsRadius = function(_, default) return state.physicsRadius or default end, DoTaskInTime = function(_, time, callback) record(id, "inst", "call", "DoTaskInTime", time, callback) end, IsValid = function() return true end, IsInLimbo = function() return state.inlimbo == true end, GetWetMultiplier = function() return 1 end, GetDistanceSqToPoint = function(_, x, _, z) local px, _, pz = table.unpack(state.position or { 0, 0, 0 }) return (px - x) * (px - x) + (pz - z) * (pz - z) end, HasTag = function(_, tag) if tag == "INLIMBO" then return state.inlimbo == true end for _, own in ipairs(state.tags or {}) do if own == tag then return true end end return false end, PushEvent = function(_, name, data) record(id, "inst", "call", "PushEvent", name, data) end }) for name, component in pairs(declared) do entities[i].components[name] = component end
                end
            end
            return entities
        end
    end,
    shakeAllCameras = function(...)
        record(0, "global", "call", "ShakeAllCameras", ...)
    end, sortedChoice = function(choices) local names, threshold = {}, 0 for name, weight in pairs(choices) do names[#names + 1] = name threshold = threshold + weight end table.sort(names) threshold = math.random() * threshold local picked for _, name in ipairs(names) do threshold = threshold - choices[name] picked = name if threshold <= 0 then break end end record(0, "global", "call", "weighted_random_choice", choices, picked) return picked end, -- scenario.sortedChoices: util.lua's weighted_random_choice in key order, since pairs() order differs between runs.
    playerRangeQuery = function(get_distance_sq)
        return function(x, y, z, rangesq)
            record(0, "global", "call", "IsAnyPlayerInRangeSq", x, y, z, rangesq)
            return get_distance_sq() < rangesq
        end
    end,
    runPeriodicTask = function(inst)
        local task = assert(periodic_callbacks[proxies[inst].entity], "no periodic task")
        task.callback(inst, table.unpack(task.args, 1, task.args.n))
    end,
    -- The doer's oldest pending DoTaskInTime callback, such as the area sleep an eaten mandrake schedules.
    runDoerTask = function()
        local task = assert(table.remove(doer_tasks, 1), "no doer task")
        task.callback(doer_inst, table.unpack(task.args, 1, task.args.n))
    end,
    -- The newest one-shot task of the last spawned `name`, such as the area sleep a cooked mandrake schedules.
    spawnedEntity = function(name) return assert(spawned[name], "no spawned " .. name) end, runSpawnedTask = function(name)
        local child = assert(spawned[name], "no spawned " .. name)
        local entity = proxies[child].entity
        local task = assert(next_tasks[entity], "no new one-shot task on " .. name)
        next_tasks[entity] = nil
        task.callback(child, table.unpack(task.args, 1, task.args.n))
    end,
    runNextTask = function(inst)
        local entity = proxies[inst].entity
        local task = assert(next_tasks[entity], "no new one-shot task")
        next_tasks[entity] = nil
        task.callback(inst, table.unpack(task.args, 1, task.args.n))
    end,
    sendEvent = function(inst, name, source, data)
        assert(event_callbacks[proxies[inst].entity][name], name)(source, data)
    end,
    runWorkCallback = function(inst, setter, worker, ...)
        assert(work_callbacks[proxies[inst].entity][setter], setter)(inst, worker, ...)
    end,
    -- A callback a component setter took, with named arguments (callback_argument).
    runComponentCallback = function(inst, name, setter, ...)
        local args = table.pack(...)
        for i = 1, args.n do
            args[i] = callback_argument(inst, args[i])
        end
        local key = "components." .. name .. "." .. setter .. proxies[inst].entity
        local callback = assert(component_callbacks[key], key)
        return callback, callback(table.unpack(args, 1, args.n))
    end,
    -- A callback a component field holds, with the same named arguments.
    runComponentField = function(inst, name, field, ...)
        local args = table.pack(...)
        for i = 1, args.n do args[i] = callback_argument(inst, args[i]) end
        local callback = inst.components[name][field]
        return callback, callback(table.unpack(args, 1, args.n))
    end,
    -- A component field the callbacks read, set without recording a write.
    setComponentField = function(inst, name, field, value)
        proxy_values[name == "inst" and inst or inst.components[name]][field] = callback_argument(inst, value) -- Named arguments, such as a `tagged:` leader, including entity fields.
    end,
    setCurrentAnimation = function(inst, clip) animation_setters[proxies[inst].entity](clip) end, setChildrenOutside = function(inst, children) local outside = {} for _, names in ipairs(children) do local child = create_entity() for _, name in ipairs(names) do child:AddComponent(name) end outside[child] = child end proxy_values[inst.components.childspawner].childrenoutside = outside end, setOccupied = function(value) -- childrenOutside: childspawner.childrenoutside[child] = child, each child with the listed components.
        occupied = value
    end,
    argument = callback_argument,
    observed = function(inst, distance)
        append(proxies[inst].entity, "observer", "call", "IsNear", location(debug.getinfo(3, "Sl")), distance)
    end,
    setPosition = function(value)
        position = value
    end,
    -- TheWorld.Map: the scenario's answers about the ground under a point.
    worldComponents = function(components) for name, value in pairs(components or {}) do if type(value) == "table" and type(value[1]) == "string" then components[name] = recorded_methods(0, "TheWorld.components." .. name, value) for method, answer in pairs(scenario.worldReturns or {}) do local call = components[name][method] if call ~= nil then components[name][method] = function(...) call(...) if world_answers[method] ~= nil then return world_answers[method] end if answer == "self" then return recorded_inst end return answer end end end end end return components end, map = {
        IsPointInVirtualRoomSet = function() return false end, IsPointInAnyVault = function() return false end, CanPointHaveAcidRain = function() return scenario.noAcidRain ~= true end, IsAboveGroundAtPoint = function() return scenario.ground == "above" end, GetEntitiesOnTileAtPoint = function(_, x, y, z) record(0, "TheWorld.Map", "call", "GetEntitiesOnTileAtPoint", x, y, z) local entities = {} for i = 1, scenario.tilePlants or 0 do entities[i] = { HasTag = function(_, tag) return tag == "farm_plant" end } end return entities end, -- tilePlants: how many farm_plant entities share the tile (farm_plants.lua OvercrowdingStressTest).
        IsVisualGroundAtPoint = function() return scenario.ground ~= nil end, IsPassableAtPoint = function() return scenario.ground ~= nil end, IsPointNearHole = function(_, pt) if scenario.holes == nil then return false end record(0, "TheWorld.Map", "call", "IsPointNearHole", pt) return table.remove(scenario.holes, 1) == true end, GetPlatformAtPoint = function() return nil end, IsWagPunkArenaBarrierUp = function() return false end, GetVirtualRoomSetHashes = function() return {} end, IsPointInVaultRoom = function() return false end, GetTileAtPoint = function() if scenario.tile then environment.WORLD_TILES[scenario.tile] = environment.GROUND[scenario.tile] end return environment.WORLD_TILES[scenario.tile or "INVALID"] end, CanTillSoilAtPoint = function(_, x, y, z) record(0, "TheWorld.Map", "call", "CanTillSoilAtPoint", x, y, z) return scenario.canTill == true end, CollapseSoilAtPoint = function(_, x, y, z) record(0, "TheWorld.Map", "call", "CollapseSoilAtPoint", x, y, z) end, -- FindValidPositionByFan tests (spiderden.lua SpawnQueen). holes: IsPointNearHole's answers, in order, then false.
    },
    wall = function(name)
        return function(_, x, y, z) record(0, "Pathfinder", "call", name, x, y, z) end
    end,
    globalCall = function(name)
        local call = function(...) record(0, "global", "call", name, ...) end engine_callbacks[call] = name return call
    end,
    netVariable = function(current)
        -- Integer net variables start at zero.
        return proxy(0, "net", {}, {
            set = function(_, value) current = value end,
            set_local = function(_, value) current = value end,
            value = function() return current end, push = function() record(0, "net", "call", "push") end,
        })
    end,
    worldEvent = function(_, name, data)
        record(0, "TheWorld", "call", "PushEvent", name, data)
    end,
    runWorldWatcher = function(inst, name, value)
        assert(world_watchers[proxies[inst].entity][name], name)(inst, value)
    end,
    initSkin = function(inst, skin, equipped_scenario)
        if equipped_scenario or scenario.skinNames then -- skinNames: the engine names the skin before init_fn (bundle.lua's GetSkinName).
            item_skins[proxies[inst].entity] = skin.name
        end
        if skin.init_fn ~= nil then skin.init_fn(inst, nil) end -- A character's base skin has none: skinner.lua reads its builds.
    end,
    runFloater = function(inst, floater)
        for _, entry in ipairs(float_settings[proxies[inst].entity]) do
            floater[entry[1]](floater, table.unpack(entry[2], 1, entry[2].n))
        end
        floater:SwitchToFloatAnim()
        floater:OnLandedClient()
    end,
    runItemCallback = function(inst, setter, ...)
        assert(item_callbacks[proxies[inst].entity][setter], setter)(inst, ...)
    end,
    runTask = function(inst, seconds, index)
        local tasks = task_callbacks[proxies[inst].entity][seconds]
        assert(tasks and (index or #tasks == 1), "expected one task at delay " .. seconds)
        local task = assert(tasks[index or 1], "no task at delay " .. seconds .. ", index " .. tostring(index))
        task.callback(inst, table.unpack(task.args, 1, task.args.n))
    end,
    -- Values a callback the sandbox invoked returned, such as inspectable.getstatus's status. The sandbox is the
    -- caller, so the source is where the callback is defined in the prefab file rather than a sandbox.lua line that
    -- moves whenever the sandbox changes.
    recordReturn = function(inst, target, name, callback, value, ...)
        local info = debug.getinfo(callback, "S")
        local source = {
            file = assert(info.source:match("^@(.+)$"), "expected a named Lua source"),
            line = info.linedefined,
        }
        append(proxies[inst].entity, target, "return", name, source, value, ...)
    end,
    setLunarHailWorkable = function(value)
        lunar_hail_workable = value
    end,
    setSharedLootTable = function(name, loot)
        record(0, "global", "call", "SetSharedLootTable", name, loot)
    end,
    createEntity = create_entity, setWorldReturns = function(answers) for method, answer in pairs(answers) do world_answers[method] = answer end end, setOnCreate = function(fn) on_create = fn end, updatingComponents = function() return updating end, engineCallback = function(fn, name) engine_callbacks[fn] = name return fn end,
    -- The engine names an entity once its fn has returned.
    setPrefab = function(inst, name)
        entity_fields[inst].prefab = name recorded_inst = inst
    end,
    setSourceComponentLoader = function(load) source_component_loader = load end, setPrefabResolver = function(resolve)
        resolve_prefab = resolve
    end,
    -- The global SpawnPrefab: the child's constructor records first, then the spawn names it at the call site.
    spawnPrefab = function(name, ...)
        -- A scenario's spawnStubs also stand in for what the constructor spawns (boat.lua's burnable_locator_medium).
        local child
        for _, stub in ipairs(scenario.spawnStubs or {}) do
            if child == nil and name:find(stub) == 1 then
                child = create_entity()
                child.entity:AddTransform(); proxy_methods[child].SetFxTarget = recorded_methods(proxies[child].entity, "inst", { "SetFxTarget" }).SetFxTarget; proxy_methods[child].Petrify = recorded_methods(proxies[child].entity, "inst", { "Petrify" }).Petrify; for _, method in ipairs(scenario.spawnStubMethods or {}) do proxy_methods[child][method] = recorded_methods(proxies[child].entity, "inst", { method })[method] end if scenario.spawnStubAnimState then child.entity:AddAnimState() end if scenario.spawnStubPhysics then child.entity:AddPhysics() end for _, creature in ipairs(scenario.creatureStubs or {}) do if name == creature then local id = proxies[child].entity proxy_methods[child].GetNearestPlayer = function() return nil end proxy_values[child].prefab = name proxy_values[child].sg = proxy(id, "sg", {}, recorded_methods(id, "sg", { "GoToState" })) proxy_methods[proxy_values[child].sg].HasState = function() return true end end end for _, component in ipairs((scenario.spawnComponents or {})[name] or {}) do child:AddComponent(component) end -- creatureStubs: a spawned creature's sg and nearest player (sculptures.lua Reanimate). spawnComponents: components of a stub's prefab a callback calls, such as a slime's stackable.
            end
        end
        child = child or resolve_prefab(name)
        record(0, "global", "call", "SpawnPrefab", name, child, table.unpack({ ... })); if replay_clock and scenario.replay and (scenario.replay.trap or scenario.replay.traceEngineReturns) then operations[#operations].returns = { capture(child) } end
        spawned[name] = child
        return child
    end,
    spawnSaveRecord = function(saved) local child = api_source_prefab(saved.prefab) record(0, "global", "call", "SpawnSaveRecord", saved.prefab, child) return child end, entityId = function(entity)
        return assert(proxies[entity], "constructor did not return a recorded entity").entity
    end,
}

-- EntityScript:SetPhysicsRadiusOverride writes the field MakeObstaclePhysics reads.
physics_radius_override = function(entity, fields)
    return function(_, radius)
        record(entity, "inst", "call", "SetPhysicsRadiusOverride", radius)
        fields.physicsradiusoverride = radius
    end
end

-- stackable:Get() gives the deploy callback one entity that it can remove.
stackable_methods = function(entity, target)
    return {
        Get = function()
            record(entity, target, "call", "Get")
            return create_entity()
        end, StackSize = function() return 1 end, SetStackSize = recorded_methods(entity, target, { "SetStackSize" }).SetStackSize,
    }
end

-- The class table may contain cycles. Record the module identity handed to SetBrain instead.
-- Type recording: the recorded target of a proxy, the Vector3 class, a required module's name, a sandbox global's name.
local module_names, global_names = {}, nil
api.proxyInfo = function(value) return proxies[value] end api.setOnCapture = function(fn) api_on_capture = fn end api.setOnMissing = function(fn) api_on_missing = fn end api.environment = function() return environment end
api.vector3Class = function() return vector3 end
api.moduleName = function(value) return module_names[value] end
api.setEnvironment = function(env)
    environment = env
    -- A new global marks the names stale; the env's own reads and writes are unchanged.
    setmetatable(env, { __newindex = function(t, key, value) global_names = nil rawset(t, key, value) end })
end
api.globalName = function(value)
    if environment == nil then
        return nil
    end
    if global_names == nil then
        global_names = {}
        for key, member in pairs(environment) do
            if type(key) == "string" and type(member) == "table" and global_names[member] == nil and key ~= "_G" then
                global_names[member] = key
            end
        end
    end
    return global_names[value]
end

api.loadedModule = function(name, value)
    if type(value) == "table" and module_names[value] == nil then
        module_names[value] = name
    end
    if name:match("^brains/") and type(value) == "table" and brain_modules[value] == nil then
        brain_modules[value] = { name .. ".lua" }
    end
    return value
end

-- A separate sink keeps execution stimuli and their engine effects out of the constructor recording.
api.beginReplay = function(clock)
    operations = {}
    replay_clock = clock
    return operations
end

api.extend = function(object, values, methods)
    for name, value in pairs(values or {}) do
        proxy_values[object][name] = value
    end
    for name, method in pairs(methods or {}) do
        if proxy_methods[object] == nil then object[name] = method else proxy_methods[object][name] = method end -- An original component (sourceComponents) takes the method itself.
    end
end

api.recordReplay = function(inst, target, kind, name, source, ...)
    append(api.entityId(inst), target, kind, name, source, ...)
    return operations[#operations]
end

api.collisionCallback = function(inst) return collision_callbacks[api.entityId(inst)] end api.replaySink = function(inst, target, name)
    return recorded_methods(api.entityId(inst), target, { name })[name]
end

-- The values a proxy holds, such as the constructor's writes to sg.mem.
api.proxyValues = function(object) return proxy_values[object] end api.setReference = function(object, entity, target) proxies[object] = { kind = "reference", entity = entity, target = target } end -- An original component that task arguments name, instead of its fields.

api.replayListeners = function(inst)
    local listeners = {}
    for name, fn in pairs(event_callbacks[api.entityId(inst)] or {}) do
        listeners[name] = { [inst] = extra_listeners[api.entityId(inst)] and extra_listeners[api.entityId(inst)][name] or { fn } }
    end
    return listeners
end

-- The runtime files: their functions are the recorder's engine stand-ins, not original Lua.
local RUNTIME_FILES = {
    ["recorder.lua"] = true, ["sandbox.lua"] = true, ["replay.lua"] = true, ["replay-world.lua"] = true,
    ["graph-environment.lua"] = true, ["stategraph-declarations.lua"] = true, ["types.lua"] = true,
}

local function source_file(info)
    return info.source:match("^@(.+)$")
end

-- A call argument or return value. Entities are their recorded reference or replay ID, functions their source, and
-- class instances (a graph, a brain, a behaviour node, a buffered action) their class, so no address or cycle reaches
-- the snapshot. Plain tables keep two levels of fields.
local function describe(value, classes, depth)
    local kind = type(value)
    if kind == "nil" then
        return { kind = "nil" }
    elseif kind == "function" then
        local info = debug.getinfo(value, "S")
        local file = source_file(info)
        if file == nil then
            return { kind = "cFunction" }
        elseif RUNTIME_FILES[file] then
            return { kind = "engineFunction" }
        end
        return { kind = "luaFunction", file = file, startLine = info.linedefined, endLine = info.lastlinedefined }
    elseif kind == "table" then
        if proxies[value] then
            return proxies[value]
        elseif rawget(value, "replayId") ~= nil then
            return { kind = "entity", id = value.replayId }
        elseif vector3 ~= nil and getmetatable(value) == vector3 then
            return { kind = "Vector3", x = value.x, y = value.y, z = value.z }
        end
        local metatable = getmetatable(value)
        if metatable ~= nil then
            for name, class in pairs(classes) do
                if metatable == class or (type(value.is_a) == "function" and value:is_a(class)) then
                    return { kind = "object", class = name, name = type(rawget(value, "name")) == "string" and value.name or nil }
                end
            end
            return { kind = "object" }
        end
        if depth >= 2 then
            return { kind = "table" }
        end
        local copy = {}
        for key, member in pairs(value) do
            if type(key) == "string" or type(key) == "number" then
                copy[key] = describe(member, classes, depth + 1)
            end
        end
        return copy
    end
    return value
end

local function frame_depth()
    local depth = 3
    while debug.getinfo(depth + 1, "") do
        depth = depth + 1
    end
    return depth
end

-- The debug hook's call, tail call and return events under a replay, called from a hook wrapper: level 3 is the
-- function the event belongs to. A call of a Lua function from `traced(file)` appends a functionCall operation with
-- its caller, arguments and tick; its return adds the returned values. `skip` holds the graph callbacks and node visits
-- that have their own operations. A recorder stand-in that records a call operation gets that operation's returns.
api.traceCalls = function(inst, traced, skip, classes)
    local entity = api.entityId(inst)
    local stack = {}
    -- The first frame from `level` on (counted from here, so one more than the trace function counts) in original Lua.
    local function caller_of(level)
        while true do
            local info = debug.getinfo(level, "Sl")
            if info == nil then
                return nil
            end
            local file = source_file(info)
            if file ~= nil and not RUNTIME_FILES[file] then
                return { file = file, line = info.currentline, ["function"] = info.linedefined }
            end
            level = level + 1
        end
    end
    return function(event)
        if event == "return" then
            local top = stack[#stack]
            if top == nil or debug.getinfo(3, "f").func ~= top.func or frame_depth() ~= top.depth then
                return
            end
            local info = debug.getinfo(3, "r")
            local returns = {}
            for i = 1, info.ntransfer do
                returns[i] = describe(select(2, debug.getlocal(3, info.ftransfer + i - 1)), classes, 0)
            end
            local depth = top.depth
            while stack[#stack] and stack[#stack].depth == depth do
                local entry = table.remove(stack)
                if entry.op then
                    entry.op.returns = returns
                elseif operations[entry.count + 1] and operations[entry.count + 1].kind == "call" and (#returns > 0 or scenario.traceVoidReturns == true) then
                    operations[entry.count + 1].returns = returns
                end
            end
            return
        end
        local info = debug.getinfo(3, "Sfu")
        local file = source_file(info)
        if event == "tail call" and stack[#stack] and stack[#stack].depth == frame_depth() then
            -- The traced frame was replaced: its returns are the tail-called function's.
            stack[#stack].func = info.func
        end
        local outer = debug.getinfo(4, "S") if file == nil or info.linedefined == 0 or (skip[info.func] and outer ~= nil and RUNTIME_FILES[source_file(outer) or ""]) then -- Only the replay's wrapper invokes a graph callback or node visit as such; a direct call from Lua is a function call.
            return
        end
        if RUNTIME_FILES[file] then
            -- A recorder stand-in called directly from original Lua: its call operation gets the returns.
            local direct = event == "call" and debug.getinfo(4, "S")
            local caller = direct and source_file(direct)
            if caller and not RUNTIME_FILES[caller] and (traced(caller) or scenario.replay.traceEngineReturns) then
                stack[#stack + 1] = { func = info.func, depth = frame_depth(), count = #operations }
            end
            return
        end
        local component = file:match("^components/")
        if not traced(file) and not component then
            return
        end
        local caller = caller_of(5)
        if component and not (caller and traced(caller.file)) then
            return
        end
        local args = {}
        for i = 1, info.nparams do
            args[i] = describe(select(2, debug.getlocal(3, i)), classes, 0)
        end
        if info.isvararg then
            local i = 1
            while true do
                local name, value = debug.getlocal(3, -i)
                if name == nil then
                    break
                end
                args[info.nparams + i] = describe(value, classes, 0)
                i = i + 1
            end
        end
        local op = {
            kind = "functionCall",
            entity = entity,
            target = "function",
            name = debug.getinfo(3, "n").name or "?",
            ["function"] = { kind = "luaFunction", file = file, startLine = info.linedefined, endLine = info.lastlinedefined },
            caller = caller,
            args = args,
            source = caller and { file = caller.file, line = caller.line } or { file = file, line = info.linedefined },
            tick = replay_clock and replay_clock.tick(),
        }
        operations[#operations + 1] = op
        stack[#stack + 1] = { func = info.func, depth = frame_depth(), op = op }
    end
end

-- The spawned child's periodic task, such as forcefieldfx's light update. Declared here, after every recorded line.
function api.runSpawnedPeriodicTask(name)
    local child = assert(spawned[name], "no spawned " .. name)
    local periodic = assert(periodic_callbacks[proxies[child].entity], "no periodic task on " .. name)
    periodic.callback(child, table.unpack(periodic.args, 1, periodic.args.n))
end

-- `ticks` frames of a launched complexprojectile, as update.lua runs them: the entity's periodic task, the component
-- updates, then the physics step, which moves the body along +x (the heading of a launch towards +x) and up by the motor
-- velocity OnUpdate set. The flight starts where Launch teleported the entity and ends once nothing updates it.
function api.fly(inst, ticks, dt)
    local entity = proxies[inst].entity
    local function last(name)
        for i = #operations, 1, -1 do
            local op = operations[i]
            if op.entity == entity and op.target == "Physics" and op.name == name then return op.args end
        end
    end
    position = { table.unpack(last("Teleport") or position) }
    for _ = 1, ticks do
        if #updating == 0 then return end
        if periodic_callbacks[entity] then api.runPeriodicTask(inst) end
        for _, component in ipairs({ table.unpack(updating) }) do component:OnUpdate(dt) end
        local motor = last("SetMotorVel")
        position = { position[1] + motor[1] * dt, position[2] + motor[2] * dt, position[3] - motor[3] * dt }
    end
end

-- scenario.componentUpdates: what the original components of sourceComponents ask of their entity. Each one's
-- StartUpdatingComponent is recorded under its own name (replay.looper runs the updates), `replica` is there for the
-- components that mirror into it, health's and equippable's replica setters are recorded, and the entity is visible unless `hidden`.
api_component_updates = function(inst, entity, components, name)
    local fields = entity_fields[inst]
    fields.replica = fields.replica or {}
    if name == "health" then
        fields.replica.health = recorded_methods(entity, "replica.health", {
            "SetMax", "SetCurrent", "SetIsDead", "SetIsTakingFireDamage", "SetIsTakingFireDamageLow",
            "SetLunarBurnFlags", "SetPenalty", "SetCanMurder", "SetCanHeal",
        })
    end if name == "equippable" then fields.replica.equippable = recorded_methods(entity, "replica.equippable", { "SetEquipSlot", "SetPreventUnequipping" }) end if name == "container" then fields.replica.container = recorded_methods(entity, "replica.container", { "SetCanBeOpened", "SetSkipOpenSnd", "SetSkipCloseSnd", "WidgetSetup", "AddOpener", "RemoveOpener" }) end
    proxy_methods[fields.entity].IsVisible = function() return scenario.hidden ~= true end
    local function name_of(component)
        for key, value in pairs(components) do
            if value == component then return key end
        end
        return name -- A constructor starts its updates before AddComponent stores it.
    end
    fields.StartUpdatingComponent = function(_, component)
        record(entity, "inst", "call", "StartUpdatingComponent", name_of(component))
        updating[#updating + 1] = component
    end
    fields.StopUpdatingComponent = function(_, component)
        record(entity, "inst", "call", "StopUpdatingComponent", name_of(component))
        for i = #updating, 1, -1 do
            if updating[i] == component then table.remove(updating, i) end
        end
    end
    fields.AddOrRemoveTag = function(self, tag, add)
        if add then self:AddTag(tag) else self:RemoveTag(tag) end
    end
    if name == "talker" then -- Its lines run in scheduler.lua's threads (replay.scheduler); what it broadcasts is recorded.
        fields.StartThread = function(self, fn) return environment.StartThread(fn, self.GUID) end
        environment.TheNet.Talker = function(_, message) record(entity, "TheNet", "call", "Talker", message) end
    end
end

return api
