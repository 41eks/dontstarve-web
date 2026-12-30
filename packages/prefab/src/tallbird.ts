// Scaffold from prefabs/tallbird.lua, of which only CanMakeNewHome is ported.
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Combat } from '../../componets/src/combat';
import type { PrefabInstance } from './prefabInstance';
import { TheSim } from './TheSim';
import { TheWorld } from './TheWorld';
import { WORLD_TILES } from './turfMap';

/** TUNING.TALLBIRD_MAKE_NEST_RADIUS, in DST units. */
const TALLBIRD_MAKE_NEST_RADIUS = 2;

/** `Prefab("tallbird")` as CanMakeNewHome reads it. Replace it with a class when porting the prefab. */
export interface TallbirdInstance extends PrefabInstance {
  readonly components: PrefabInstance['components'] & { combat: Combat };
  /** Lua 244: MakeNewHome and brains/tallbirdbrain.lua call it as inst:CanMakeNewHome(). */
  CanMakeNewHome?(inst: TallbirdInstance): boolean | undefined;
}

// Not ported (Lua 1-24, 257): the brain, assets, loot, targeting constants and Prefab("tallbird"), which wait for the tallbird itself.
// Lua 1: local brain = require "brains/tallbirdbrain"
// Lua 3-7: local assets =
//   {
//   Asset("ANIM", "anim/ds_tallbird_basic.zip"),
//   Asset("SOUND", "sound/tallbird.fsb"),
//   }
// Lua 9-13: local prefabs =
//   {
//   "meat",
//   "tallbirdcorpse",
//   }
// Lua 15: local loot = { "meat", "meat" }
// Lua 16: local MAX_CHASEAWAY_DIST = 32
// Lua 17: local MAX_CHASE_DIST = 256
// Lua 19: local RETARGET_MUST_TAGS = { "_combat", "_health" }
// Lua 20: local RETARGET_PIG_MUST_TAGS = { "pig", "_combat", "_health" }
// Lua 21: local RETARGET_CANT_TAGS = { "tallbird" }
// Lua 22: local RETARGET_WEREPIG_CANT_TAGS = { "werepig" }
// Lua 23: local RETARGET_ONEOF_TAGS = { "character", "monster" }
// Lua 24: local RETARGET_ANIMAL_ONEOF_TAGS = { "character", "animal", "monster" }
// Lua 257: return Prefab("tallbird", fn, assets, prefabs)

// /** Lua 25-58: `local function Retarget`. */
// export function Retarget(inst: PrefabInstance): PrefabInstance | undefined {
//   void [inst];
//   // Lua 26-32: local function IsValidTarget is scaffolded as the module function IsValidTarget below; it closes over the enclosing function's locals.
//   // Lua 33-57: return --Threat to nest
//   //   inst.components.homeseeker ~= nil and
//   //   inst.components.homeseeker:HasHome() and
//   //   FindEntity(
//   //   inst.components.homeseeker.home,
//   //   SpringCombatMod(TUNING.TALLBIRD_DEFEND_DIST),
//   //   IsValidTarget,
//   //   RETARGET_MUST_TAGS,
//   //   RETARGET_CANT_TAGS,
//   //   RETARGET_ANIMAL_ONEOF_TAGS)
//   //   or --Nearby pigman (Why the hatred for pigs? It's expensive!)
//   //   FindEntity(
//   //   inst,
//   //   SpringCombatMod(TUNING.TALLBIRD_TARGET_DIST),
//   //   IsValidTarget,
//   //   RETARGET_PIG_MUST_TAGS,
//   //   RETARGET_WEREPIG_CANT_TAGS)
//   //   or --Nearby character or monster
//   //   FindEntity(
//   //   inst,
//   //   SpringCombatMod(TUNING.TALLBIRD_TARGET_DIST),
//   //   IsValidTarget,
//   //   RETARGET_MUST_TAGS,
//   //   RETARGET_CANT_TAGS,
//   //   RETARGET_ONEOF_TAGS)
//   // Units: SpringCombatMod(TUNING.TALLBIRD_DEFEND_DIST) (FindEntity argument 2) is in DST units; write dstUnitsToWorld(SpringCombatMod(TUNING.TALLBIRD_DEFEND_DIST)).
//   // Units: TUNING.TALLBIRD_DEFEND_DIST is in DST units; write dstUnitsToWorld(TUNING.TALLBIRD_DEFEND_DIST).
//   // Units: SpringCombatMod(TUNING.TALLBIRD_TARGET_DIST) (FindEntity argument 2) is in DST units; write dstUnitsToWorld(SpringCombatMod(TUNING.TALLBIRD_TARGET_DIST)).
//   // Units: TUNING.TALLBIRD_TARGET_DIST is in DST units; write dstUnitsToWorld(TUNING.TALLBIRD_TARGET_DIST).
//   // JS draft: return ((((inst.components.homeseeker !== undefined) && inst.components.homeseeker!.HasHome()) ? FindEntity(inst.components.homeseeker!.home, SpringCombatMod(TUNING.TALLBIRD_DEFEND_DIST), IsValidTarget, RETARGET_MUST_TAGS, RETARGET_CANT_TAGS, RETARGET_ANIMAL_ONEOF_TAGS) : FindEntity(inst, SpringCombatMod(TUNING.TALLBIRD_TARGET_DIST), IsValidTarget, RETARGET_PIG_MUST_TAGS, RETARGET_WEREPIG_CANT_TAGS)) ?? FindEntity(inst, SpringCombatMod(TUNING.TALLBIRD_TARGET_DIST), IsValidTarget, RETARGET_MUST_TAGS, RETARGET_CANT_TAGS, RETARGET_ONEOF_TAGS));
//   return TODO<PrefabInstance | undefined>(33);
// }

// /** Lua 26-32: `local function IsValidTarget`. Declared inside another function: it closes over that function's locals. */
// export function IsValidTarget(guy: PrefabInstance): boolean {
//   void [guy];
//   // Lua 27-31: return not guy.components.health:IsDead()
//   //   and inst.components.combat:CanTarget(guy)
//   //   --smallbirds that aren't companions are parented
//   //   --to other tallbirds, so don't target them!
//   //   and (not inst:HasTag("smallbird") or inst:HasTag("companion"))
//   // JS draft: return ((!guy.components.health!.IsDead() && inst.components.combat!.CanTarget(guy)) && (!inst.hasTag("smallbird") || inst.hasTag("companion")));
//   return TODO<boolean>(27);
// }

// /** Lua 60-72: `local function KeepTarget`. */
// export function KeepTarget(inst: TallbirdInstance, target: PrefabInstance): boolean {
//   void [inst, target];
//   // Lua 61: local home = inst.components.homeseeker ~= nil and inst.components.homeseeker.home or nil
//   // JS draft: let home = ((inst.components.homeseeker !== undefined) ? inst.components.homeseeker!.home : undefined);
//   let home = TODO<Home | undefined>(61);
//   void [home];
//   // Lua 65-71: return home == nil or
//   //   inst:IsNear(home,
//   //   target == home.thief and
//   //   home.components.pickable ~= nil and
//   //   not home.components.pickable:CanBePicked() and
//   //   SpringCombatMod(MAX_CHASE_DIST) or
//   //   SpringCombatMod(MAX_CHASEAWAY_DIST))
//   // Units: target == home.thief and home.components.pickable ~= nil and not home.components.pickable:CanBePicked() and SpringCombatMod(MAX_CHASE_DIST) or SpringCombatMod(MAX_CHASEAWAY_DIST) (IsNear argument 2) is in DST units; write dstUnitsToWorld(target == home.thief and home.components.pickable ~= nil and not home.components.pickable:CanBePicked() and SpringCombatMod(MAX_CHASE_DIST) or SpringCombatMod(MAX_CHASEAWAY_DIST)).
//   // JS draft: return ((home === undefined) || inst.IsNear(home, ((((target === home.thief) && (home.components.pickable !== undefined)) && !home.components.pickable!.CanBePicked()) ? SpringCombatMod(MAX_CHASE_DIST) : SpringCombatMod(MAX_CHASEAWAY_DIST))));
//   return TODO<boolean>(65);
// }

// /** Lua 74-76: `local function ShouldSleep`. */
// export function ShouldSleep(inst: PrefabInstance): boolean {
//   void [inst];
//   // Lua 75: return TheWorld.state.isnight and inst.components.combat.target == nil
//   // JS draft: return (TheWorld.state.isnight && (inst.components.combat!.target === undefined));
//   return TODO<boolean>(75);
// }

// /** Lua 78-80: `local function ShouldWake`. */
// export function ShouldWake(inst: PrefabInstance): boolean {
//   void [inst];
//   // Lua 79: return not TheWorld.state.isnight or inst.components.combat.target ~= nil
//   // JS draft: return (!TheWorld.state.isnight || (inst.components.combat!.target !== undefined));
//   return TODO<boolean>(79);
// }

// /** Lua 82-122: `local function OnAttacked`. */
// export function OnAttacked(inst: TallbirdInstance, data: EventData<'attacked'>): void {
//   void [inst, data];
//   if (
//     // Lua 83: data.attacker == nil
//     data.attacker === undefined
//   ) {
//     // Lua 84: return
//     return;
//   }
//   // Lua 87: local current_target = inst.components.combat.target
//   let current_target = inst.components.combat.target;
//   if (
//     // Lua 89: current_target == data.attacker
//     (current_target as unknown) === data.attacker
//   ) {
//     // Lua 91: inst._last_attacker = current_target
//     // JS draft: inst._last_attacker = current_target;
//     TODO<void>(91);
//     // Lua 92: inst._last_attacked_time = GetTime()
//     inst._last_attacked_time = GetTime();
//     // Lua 93: return
//     return;
//   }
//   if (
//     // Lua 96: current_target ~= nil
//     current_target !== undefined
//   ) {
//     // Lua 97: local home = inst.components.homeseeker ~= nil and inst.components.homeseeker.home or nil
//     // JS draft: let home = ((inst.components.homeseeker !== undefined) ? inst.components.homeseeker!.home : undefined);
//     let home = TODO<Home | undefined>(97);
//     if (
//       // Lua 98-101: home ~= nil and
//       //   current_target == home.thief and
//       //   home.components.pickable ~= nil and
//       //   home.components.pickable:CanBePicked()
//       home !== undefined &&
//       // JS draft: (current_target === home.thief)
//       current_target === TODO<unknown>(99) &&
//       // JS draft: (home.components.pickable !== undefined)
//       TODO<Pickable | undefined>(100) !== undefined &&
//       // JS draft: home.components.pickable!.CanBePicked()
//       TODO<boolean>(101)
//     ) {
//       // Lua 103: return
//       return;
//     }
//     // Lua 106: local time = GetTime()
//     let time = GetTime();
//     if (
//       // Lua 107-108: inst._last_attacker == current_target and
//       //   inst._last_attacked_time + TUNING.TALLBIRD_ATTACK_AGGRO_TIMEOUT >= time
//       (inst._last_attacker as unknown) === current_target &&
//       // JS draft: ((inst._last_attacked_time + TUNING.TALLBIRD_ATTACK_AGGRO_TIMEOUT) >= time)
//       TODO<number>(108) + 2 >= time
//     ) {
//       // Lua 110: return
//       return;
//     }
//     // Lua 114: inst.components.combat:SetTarget(data.attacker)
//     inst.components.combat.SetTarget(data.attacker);
//     // Lua 115: inst._last_attacker = data.attacker
//     inst._last_attacker = data.attacker!;
//     // Lua 116: inst._last_attacked_time = time
//     inst._last_attacked_time = time;
//   } else if (
//     // Lua 118: inst.components.combat:SuggestTarget(data.attacker)
//     inst.components.combat.SuggestTarget(data.attacker)
//   ) {
//     // Lua 119: inst._last_attacker = data.attacker
//     inst._last_attacker = data.attacker!;
//     // Lua 120: inst._last_attacked_time = GetTime()
//     inst._last_attacked_time = GetTime();
//   }
// }

/** Lua 124. */
const MAKE_NEXT_EXCLUDE_TAGS = ['tallbird'];

/** Lua 126-132: `local function CanMakeNewHome`. */
export function CanMakeNewHome(inst: TallbirdInstance): boolean | undefined {
  // Lua 127
  if (inst.components.homeseeker === undefined && !inst.components.combat.HasTarget()) {
    // Lua 128
    const { x, y, z } = inst.getPosition();
    // Lua 129
    const tile = TheWorld.Map.GetTileAtPoint(x, y, z);
    // Lua 130
    return (
      (tile === WORLD_TILES.ROCKY || tile === WORLD_TILES.DIRT) &&
      TheSim.CountEntities(x, y, z, dstUnitsToWorld(TALLBIRD_MAKE_NEST_RADIUS), undefined, MAKE_NEXT_EXCLUDE_TAGS) === 0
    );
  }
  // Lua 132: no value, which the callers take as false.
  return undefined;
}

// /** Lua 134-144: `local function MakeNewHome`. */
// export function MakeNewHome(inst: TallbirdInstance): boolean | undefined {
//   void [inst];
//   if (
//     // Lua 135: inst:CanMakeNewHome()
//     inst.CanMakeNewHome!(inst)
//   ) {
//     // Lua 136: local nest = SpawnPrefab("tallbirdnest")
//     let nest = SpawnPrefab('tallbirdnest', inst.getPosition());
//     // Lua 137: nest.Transform:SetPosition(inst.Transform:GetWorldPosition())
//     // Ported: the position SpawnPrefab takes (Lua 136).
//     // Lua 138: nest.components.pickable:MakeEmpty()
//     nest!.components.pickable!.MakeEmpty();
//     // Lua 139: nest.components.childspawner:TakeOwnership(inst)
//     // JS draft: nest.components.childspawner!.TakeOwnership(inst);
//     TODO<void>(139);
//     // Lua 140: nest.components.childspawner:SetMaxChildren(1)
//     nest!.components.childspawner!.SetMaxChildren(1);
//     // Lua 141: nest:StartNesting()
//     // JS draft: nest.StartNesting();
//     TODO<void>(141);
//     // Lua 142: return true
//     return true;
//   }
//   // Lua 144: fill the fallthrough return.
//   return TODO<boolean | undefined>(144);
// }

// /** Lua 146-153: `local function OnEntitySleep`. */
// export function OnEntitySleep<DataTypeUnknown>(inst: TallbirdInstance, data: DataTypeUnknown): void {
//   void [inst, data];
//   // Lua 147: inst.entitysleeping = true
//   inst.entitysleeping = true;
//   if (
//     // Lua 148: inst.pending_spawn_smallbird
//     inst.pending_spawn_smallbird
//   ) {
//     // Lua 149: local smallbird = SpawnPrefab("smallbird")
//     // JS draft: let smallbird = SpawnPrefab("smallbird");
//     let smallbird = SpawnPrefab('smallbird', TODO<Vector3>(149));
//     // Lua 150: smallbird:PushEvent("SetUpSpringSmallBird", {smallbird=smallbird, tallbird=inst})
//     smallbird!.PushEvent('SetUpSpringSmallBird', TODO<unknown>(150));
//     // Lua 151: inst.pending_spawn_smallbird = false
//     inst.pending_spawn_smallbird = false;
//   }
// }

// /** Lua 155-157: `local function OnEntityWake`. */
// export function OnEntityWake<DataTypeUnknown>(inst: TallbirdInstance, data: DataTypeUnknown): void {
//   void [inst, data];
//   // Lua 156: inst.entitysleeping = false
//   inst.entitysleeping = false;
// }

// /** Lua 159-255: `local function fn`. `world` is TheWorld, a global in the Lua. */
// export function fn(world: PrefabWorld): TallbirdInstance {
//   // Lua 160: local inst = CreateEntity()
//   let inst = CreateEntity(world) as TallbirdInstance;
//   // Lua 162: inst.entity:AddTransform()
//   inst.AddTransform();
//   // Lua 163: inst.entity:AddAnimState()
//   // API map: entity:AddAnimState is inst.AddAnimState(), which does nothing as inst.AnimState is made on first use; an fn with archive art declares it with inst.sprite.setAnimState(inst.AnimState.json, sprites.archives), sprites being the fn's SpriteResources.
//   inst.AddAnimState();
//   // Lua 164: inst.entity:AddSoundEmitter()
//   inst.AddSoundEmitter();
//   // Lua 165: inst.entity:AddDynamicShadow()
//   // JS draft: inst.entity.AddDynamicShadow();
//   TODO<void>(165);
//   // Lua 166: inst.entity:AddNetwork()
//   // JS draft: inst.entity.AddNetwork();
//   TODO<void>(166);
//   // Lua 168: MakeCharacterPhysics(inst, 10, .5)
//   MakeCharacterPhysics(inst, 10, 0.5);
//   // Lua 170: inst.DynamicShadow:SetSize(2.75, 1)
//   // JS draft: inst.DynamicShadow.SetSize(2.75, 1);
//   TODO<void>(170);
//   // Lua 172: inst.Transform:SetFourFaced()
//   // JS draft: inst.Transform.SetFourFaced();
//   TODO<void>(172);
//   // Lua 175: inst:AddTag("tallbird")
//   inst.addTag('tallbird');
//   // Lua 176: inst:AddTag("animal")
//   inst.addTag('animal');
//   // Lua 177: inst:AddTag("largecreature")
//   inst.addTag('largecreature');
//   // Lua 179: inst.AnimState:SetBank("tallbird")
//   inst.AnimState.SetBank('tallbird');
//   // Lua 180: inst.AnimState:SetBuild("ds_tallbird_basic")
//   inst.AnimState.SetBuild('ds_tallbird_basic');
//   // Lua 181: inst.AnimState:PlayAnimation("idle")
//   inst.AnimState.PlayAnimation('idle');
//   // Lua 182: inst.AnimState:Hide("beakfull")
//   // JS draft: inst.AnimState.Hide("beakfull");
//   TODO<void>(182);
//   // Lua 183: inst.scrapbook_hide = {"beakfull"}
//   TODO<void>(183);
//   // Lua 185: inst.entity:SetPristine()
//   // JS draft: inst.entity.SetPristine();
//   TODO<void>(185);
//   if (
//     // Lua 187: not TheWorld.ismastersim
//     !(
//       // JS draft: TheWorld.ismastersim
//       TODO<boolean>(187)
//     )
//   ) {
//     // Lua 188: return inst
//     return inst;
//   }
//   // Lua 191: inst.override_combat_fx_height = "high"
//   inst.override_combat_fx_height = 'high';
//   // Lua 192: inst._last_attacker = nil
//   inst._last_attacker = undefined;
//   // Lua 193: inst._last_attacked_time = nil
//   inst._last_attacked_time = undefined;
//   // Lua 195: inst:AddComponent("locomotor")
//   // API map: TS constructs LocoMotor(inst, options?).
//   addComponent(inst, 'locomotor', LocoMotor);
//   // Lua 196: inst.components.locomotor.walkspeed = 7
//   inst.components.locomotor.walkspeed = dstUnitsToWorld(7);
//   // Lua 198: inst:SetStateGraph("SGtallbird")
//   // JS draft: inst.SetStateGraph("SGtallbird");
//   TODO<void>(198);
//   // Lua 200: inst:AddComponent("lootdropper")
//   addComponent(inst, 'lootdropper', LootDropper);
//   // Lua 201: inst.components.lootdropper:SetLoot(loot)
//   // JS draft: inst.components.lootdropper!.SetLoot(loot);
//   inst.components.lootdropper.SetLoot(
//     TODO<Parameters<TallbirdInstance['components']['lootdropper']['SetLoot']>[0]>(201),
//   );
//   // Lua 204: inst:AddComponent("health")
//   // API map: TS constructs Health(inst, maxhealth?).
//   addComponent(inst, 'health', Health);
//   // Lua 205: inst.components.health:SetMaxHealth(TUNING.TALLBIRD_HEALTH)
//   inst.components.health.SetMaxHealth(800);
//   // Lua 209: inst:AddComponent("combat")
//   addComponent(inst, 'combat', Combat);
//   // Lua 210: inst.components.combat.hiteffectsymbol = "head"
//   inst.components.combat.hiteffectsymbol = 'head';
//   // Lua 211: inst.components.combat:SetDefaultDamage(TUNING.TALLBIRD_DAMAGE)
//   inst.components.combat.SetDefaultDamage(50);
//   // Lua 212: inst.components.combat:SetAttackPeriod(TUNING.TALLBIRD_ATTACK_PERIOD)
//   inst.components.combat.SetAttackPeriod(2);
//   // Lua 213: inst.components.combat:SetRetargetFunction(3, Retarget)
//   // JS draft: inst.components.combat!.SetRetargetFunction(3, Retarget);
//   inst.components.combat.SetRetargetFunction(
//     3,
//     TODO<Parameters<TallbirdInstance['components']['combat']['SetRetargetFunction']>[1]>(213),
//   );
//   // Lua 214: inst.components.combat:SetKeepTargetFunction(KeepTarget)
//   inst.components.combat.SetKeepTargetFunction(KeepTarget);
//   // Lua 215: inst.components.combat:SetRange(TUNING.TALLBIRD_ATTACK_RANGE)
//   // Units: TUNING.TALLBIRD_ATTACK_RANGE (SetRange argument 1) is in DST units; write dstUnitsToWorld(TUNING.TALLBIRD_ATTACK_RANGE).
//   // JS draft: inst.components.combat!.SetRange(TUNING.TALLBIRD_ATTACK_RANGE);
//   TODO<void>(215);
//   // Lua 217: MakeLargeBurnableCharacter(inst, "head")
//   MakeLargeBurnableCharacter(inst, 'head');
//   // Lua 218: MakeLargeFreezableCharacter(inst, "head")
//   MakeLargeFreezableCharacter(inst, 'head');
//   // Lua 219: MakeHauntablePanic(inst)
//   MakeHauntablePanic(inst);
//   // Lua 222: inst:AddComponent("knownlocations")
//   addComponent(inst, 'knownlocations', KnownLocations);
//   // Lua 224: inst:AddComponent("leader")
//   addComponent(inst, 'leader', Leader);
//   // Lua 228: inst:AddComponent("eater")
//   addComponent(inst, 'eater', Eater);
//   // Lua 229: inst.components.eater:SetDiet({ FOODGROUP.OMNI }, { FOODGROUP.OMNI })
//   inst.components.eater.SetDiet(
//     TODO<Parameters<TallbirdInstance['components']['eater']['SetDiet']>[0]>(229),
//     TODO<Parameters<TallbirdInstance['components']['eater']['SetDiet']>[1]>(229),
//   );
//   // Lua 232: inst:AddComponent("sleeper")
//   // API map: TS constructs Sleeper(inst, random?, unitsPerMeter?).
//   addComponent(inst, 'sleeper', Sleeper, undefined, WORLD_SCALE);
//   // Lua 233: inst.components.sleeper.watchlight = true
//   inst.components.sleeper.watchlight = true;
//   // Lua 234: inst.components.sleeper:SetResistance(3)
//   inst.components.sleeper.SetResistance(3);
//   // Lua 235: inst.components.sleeper.testperiod = GetRandomWithVariance(6, 2)
//   // JS draft: inst.components.sleeper!.testperiod = GetRandomWithVariance(6, 2);
//   inst.components.sleeper.testperiod = TODO<number>(235);
//   // Lua 236: inst.components.sleeper:SetSleepTest(ShouldSleep)
//   inst.components.sleeper.SetSleepTest(ShouldSleep);
//   // Lua 237: inst.components.sleeper:SetWakeTest(ShouldWake)
//   inst.components.sleeper.SetWakeTest(ShouldWake);
//   // Lua 240: inst:AddComponent("inspectable")
//   addComponent(inst, 'inspectable', Inspectable);
//   // Lua 244: inst.CanMakeNewHome = CanMakeNewHome
//   // API map: brains/tallbirdbrain.lua reads inst.CanMakeNewHome. No TS code does yet.
//   inst.CanMakeNewHome = CanMakeNewHome;
//   // Lua 245: inst.MakeNewHome = MakeNewHome
//   // API map: stategraphs/SGtallbird.lua reads inst.MakeNewHome. No TS code does yet.
//   inst.MakeNewHome = MakeNewHome;
//   // Lua 247: inst:SetBrain(brain)
//   // JS draft: inst.SetBrain(brain);
//   TODO<void>(247);
//   // Lua 249: inst:ListenForEvent("attacked", OnAttacked)
//   // API map: inst.ListenForEvent('attacked', OnAttacked) dispatches OnAttacked(inst, data) with data: EventData<'attacked'>. The pusher registers the data shape in EntityEventData.
//   inst.ListenForEvent('attacked', OnAttacked);
//   // Lua 251: inst:ListenForEvent("entitysleep", OnEntitySleep)
//   // API map: inst.ListenForEvent('entitysleep', OnEntitySleep) dispatches OnEntitySleep(inst, data) with data: EventData<'entitysleep'>. The pusher registers the data shape in EntityEventData.
//   inst.ListenForEvent('entitysleep', OnEntitySleep);
//   // Lua 252: inst:ListenForEvent("entitywake", OnEntityWake)
//   // API map: inst.ListenForEvent('entitywake', OnEntityWake) dispatches OnEntityWake(inst, data) with data: EventData<'entitywake'>. The pusher registers the data shape in EntityEventData.
//   inst.ListenForEvent('entitywake', OnEntityWake);
//   // Lua 254: return inst
//   return inst;
// }
