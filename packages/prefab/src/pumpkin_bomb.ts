import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { Vector3 } from 'three';
import { ComplexProjectile } from '../../componets/src/complexprojectile';
import { Explosive, type ExplosiveKnockbackData, type ExplosiveTarget } from '../../componets/src/explosive';
import { LootDropper } from '../../componets/src/lootdropper';
import { COLLISION } from '../../componets/src/physicsState';
import { Weapon } from '../../componets/src/weapon';
import { addComponent } from './components';
import type { EquipmentArtOwner, EquipmentVisualFactory, EquipmentVisualItem } from './equipmentVisual';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { AddHandEquippable } from './handEquippable';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { MakeHauntableLaunch } from './standardcomponents';
import { SpawnPrefab } from './SpawnPrefab';

export const PUMPKIN_BOMB_ID = 'pumpkin_bomb';
export const PUMPKIN_BOMB_EXPLODE_FX_ID = 'pumpkin_bomb_explode_fx';
const ARCHIVE = 'pumpkin_bomb.zip';

/** tuning.lua 9840-9843; the range is in DST units, as explosive.lua takes it. */
const PUMPKIN_BOMB_RANGE = 3.5;
const PUMPKIN_BOMB_DAMAGE = 50;
const PUMPKIN_BOMB_SEED_CHANCE = 0.1;
const PUMPKIN_BOMB_BUILDING_DAMAGE = 4;

/** Lua 15-21 */
const EXPLOSION_KNOCKBACK_DATA: ExplosiveKnockbackData = {
  forcelanded: false,
  forcepvp: true,
  radius: PUMPKIN_BOMB_RANGE,
  strengthmult: 1,
};

/** The inst of pumpkin_bomb.lua fn: the fields its callbacks keep on it. */
export class PumpkinBombEntity extends ItemEntity {
  ispvp = false;
  /** For worm_boss, which is not ported; fn sets it. */
  ExplodeOnChew!: typeof ExplodeOnChew;
}
registerItemEntityClass(PUMPKIN_BOMB_ID, (...item) => new PumpkinBombEntity(...item));

function bombEntity(entity: ItemEntity): PumpkinBombEntity {
  if (!(entity instanceof PumpkinBombEntity)) {
    throw new Error(`${entity.prefab} is not a pumpkin_bomb entity`);
  }
  return entity;
}

/** Lua 25-44: explodes immediately. */
function ConfigureExplosive(
  inst: PumpkinBombEntity,
  attacker: PrefabInstance | undefined,
  explodetarget: ExplosiveTarget | undefined,
): void {
  // Lua 26: TryLuckRoll is the plain chance, as there is no luck stat.
  if (Math.random() < PUMPKIN_BOMB_SEED_CHANCE) {
    // Lua 27-28
    addComponent(inst, 'lootdropper', LootDropper).SpawnLootPrefab('pumpkin_seeds');
  }
  // Lua 30
  const explosive = addComponent(inst, 'explosive', Explosive);
  // Lua 31: the component takes its range in DST units.
  explosive.explosiverange = PUMPKIN_BOMB_RANGE;
  // Lua 32
  explosive.explosivedamage = PUMPKIN_BOMB_DAMAGE;
  // Lua 33
  explosive.buildingdamage = PUMPKIN_BOMB_BUILDING_DAMAGE;
  // Lua 34
  explosive.lightonexplode = false;
  // Lua 35
  if (attacker !== undefined) {
    // Lua 36
    if (inst.ispvp) {
      // Lua 37
      explosive.SetPvpAttacker(attacker);
    } else {
      // Lua 39
      explosive.SetAttacker(attacker);
    }
  }
  // Lua 42
  explosive.SetKnockbackData(EXPLOSION_KNOCKBACK_DATA);
  // Lua 43
  explosive.OnBurnt(explodetarget);
}

/** Lua 46-48: for worm_boss */
export function ExplodeOnChew(inst: PumpkinBombEntity, explodetarget?: ExplosiveTarget): void {
  // Lua 47
  ConfigureExplosive(inst, undefined, explodetarget);
}

/** Lua 50-59 */
function OnHit(inst: PumpkinBombEntity, attacker: PrefabInstance | undefined): void {
  // Lua 51
  const position = inst.getPosition().clone();
  // Lua 53
  inst.SoundEmitter!.KillSound('toss');
  // Lua 55
  ConfigureExplosive(inst, attacker, undefined);
  // exploding should have removed me

  // Lua 58
  SpawnPrefab(PUMPKIN_BOMB_EXPLODE_FX_ID, position);
}

/** Lua 61-71 */
function OnEquip(_inst: EquipmentVisualItem, owner: EquipmentArtOwner): void {
  // Not ported (Lua 62-65): GetSkinBuild; skinprefabs.lua has no pumpkin_bomb skin.
  // Lua 67
  owner.AnimState.OverrideSymbol('swap_object', PUMPKIN_BOMB_ID, 'swap_pumpkin_bomb');
  // Lua 69
  owner.AnimState.Show('ARM_carry');
  // Lua 70
  owner.AnimState.Hide('ARM_normal');
}

/** Lua 73-80 */
function OnUnequip(_inst: EquipmentVisualItem, owner: EquipmentArtOwner): void {
  // Lua 74
  owner.AnimState.Hide('ARM_carry');
  // Lua 75
  owner.AnimState.Show('ARM_normal');
  // Not ported (Lua 76-79): GetSkinBuild, as in OnEquip.
}

export const pumpkinBombVisual: EquipmentVisualFactory = inst => {
  let wearer: EquipmentArtOwner | undefined;
  return {
    onequip(owner) {
      wearer = owner;
      OnEquip(inst, owner);
    },
    onunequip() {
      if (wearer) {
        OnUnequip(inst, wearer);
        wearer = undefined;
      }
    },
  };
};

/** Lua 82-103 */
function onthrown(inst: PumpkinBombEntity, attacker: PrefabInstance | undefined): void {
  // Lua 83
  inst.addTag('NOCLICK');
  // Lua 84
  inst.persists = false;

  // Lua 86
  inst.ispvp = attacker !== undefined && attacker.isValid() && attacker.HasOneOfTags(['player', 'possessedbody']);

  // Lua 88
  inst.AnimState.PlayAnimation('spin_loop', true);
  // Lua 89
  inst.SetTwoFaced();

  // Lua 91
  inst.SoundEmitter!.PlaySound('hallowednights2025/pumpkin/throw', 'toss');

  // Lua 93
  inst.physics.SetMass(1);
  // Lua 94
  inst.physics.SetFriction(0);
  // Lua 95
  inst.physics.SetDamping(0);
  // Lua 96
  inst.physics.SetCollisionGroup(COLLISION.CHARACTERS);
  // Lua 97-101
  inst.physics.SetCollisionMask(COLLISION.GROUND, COLLISION.OBSTACLES, COLLISION.ITEMS);
  // Lua 102
  inst.physics.SetCapsule(0.2, 0.2);
  // MakeInventoryPhysics' body is the inventoryphysics component's flight; the thrown inst takes a body of the world.
  const physics = inst.worldServices?.physics;
  if (!physics) {
    throw new Error('A thrown pumpkin_bomb requires the physics world');
  }
  inst.bindPhysics(physics, undefined, true, true);
}

// Not ported (Lua 105-118): the reticule component (Lua 142-147) aims a controller's throw, and no reticule is ported.
// /** Lua 105-118: `local function ReticuleTargetFn`. */
// export function ReticuleTargetFn(): Vector3 {
//   // Lua 106: local player = ThePlayer
//   // JS draft: let player = ThePlayer;
//   let player = TODO<PrefabInstance | undefined>(106);
//   void [player];
//   // Lua 107: local ground = TheWorld.Map
//   // JS draft: let ground = TheWorld.Map;
//   let ground = TODO<TurfMap>(107);
//   void [ground];
//   // Lua 108: local pos = Vector3()
//   // JS draft: let pos = new Vector3();
//   let pos = TODO<Vector3>(108);
//   // Lua 111: for r = 6.5, 3.5, -.25
//   for (let r = 6.5; r >= 3.5; r -= 0.25) {
//     void [r];
//     // Lua 112: pos.x, pos.y, pos.z = player.entity:LocalToWorldSpace(r, 0, 0)
//     TODO<void>(112);
//     if (
//       // Lua 113: ground:IsPassableAtPoint(pos:Get()) and not ground:IsGroundTargetBlocked(pos)
//       // JS draft: ground.IsPassableAtPoint(...pos.toArray())
//       TODO<boolean>(113) &&
//       !(
//         // JS draft: ground.IsGroundTargetBlocked(pos)
//         TODO<boolean>(113)
//       )
//     ) {
//       // Lua 114: return pos
//       return pos;
//     }
//   }
//   // Lua 117: return pos
//   return pos;
// }

/** Lua 162-185: fn's master components beyond the inventory item's own; runs once per inst. */
export function configurePumpkinBombEntity(entity: ItemEntity): void {
  const inst = bombEntity(entity);
  if (inst.components.complexprojectile) {
    return;
  }
  // Lua 125
  inst.AddSoundEmitter();
  // Lua 130-134, 150
  for (const tag of ['explosive', 'projectile', 'complexprojectile', 'weapon']) {
    inst.addTag(tag);
  }

  // Not ported (Lua 160): scrapbook_weapondamage; there is no scrapbook.

  // Lua 162-164: inspectable, inventoryitem and stackable are every item's.

  // Lua 166
  const complexprojectile = addComponent(inst, 'complexprojectile', ComplexProjectile<ItemEntity>);
  // Lua 167
  complexprojectile.SetHorizontalSpeed(dstUnitsToWorld(15));
  // Lua 168
  complexprojectile.SetGravity(dstUnitsToWorld(-35));
  // Lua 169
  complexprojectile.SetLaunchOffset(new Vector3(0.25, 1, 0).multiplyScalar(dstUnitsToWorld(1)));
  // Lua 170
  complexprojectile.SetOnLaunch((_inst, attacker) => onthrown(inst, attacker as PrefabInstance | undefined));
  // Lua 171
  complexprojectile.SetOnHit((_inst, attacker) => OnHit(inst, attacker as PrefabInstance | undefined));

  // Lua 173
  const weapon = addComponent(inst, 'weapon', Weapon<ItemEntity>, () => undefined);
  // Lua 174
  weapon.SetDamage(0);
  // Lua 175
  weapon.SetRange(dstUnitsToWorld(8), dstUnitsToWorld(10));

  // Lua 177-179
  const equippable = inst.components.equippable ?? AddHandEquippable(inst);
  // Lua 180
  equippable.equipstack = true;

  // Lua 182
  inst.ExplodeOnChew = ExplodeOnChew;
}

export function pumpkinBombPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  /** Lua 120-187 */
  const fn = (): PumpkinBombEntity => {
    const inst = bombEntity(world.newItem(PUMPKIN_BOMB_ID));
    inst.sprite.resetPresentation({ name: 'idle', held: true, billboard: true });
    // Lua 136-138
    inst.AnimState.SetBank(PUMPKIN_BOMB_ID);
    inst.AnimState.SetBuild(PUMPKIN_BOMB_ID);
    inst.AnimState.PlayAnimation('idle');
    // Lua 139
    inst.AnimState.SetSymbolLightOverride('glow', 1);
    // Lua 140
    inst.AnimState.SetSymbolBloom('glow');
    // Lua 128, 152
    bindItemWorld(inst, world);
    configurePumpkinBombEntity(inst);
    return inst;
  };
  return {
    fn,
    assets: GROUND_ITEM_DEFINITIONS[PUMPKIN_BOMB_ID],
    assetOptions: { instancedAnimations: 'all' },
    onSpawned(inst) {
      world.configureItem(inst);
      // Lua 184
      MakeHauntableLaunch(inst);
    },
  };
}

/** Lua 191-194 */
function PlayExplodeSound(inst: PrefabInstance): void {
  // Lua 192
  inst.SoundEmitter!.PlaySound('dontstarve/common/blackpowder_explo');
  // Lua 193
  inst.SoundEmitter!.PlaySound('terraria1/mini_eyeofterror/egg_crack');
}

// Not ported (Lua 196-298): the six or seven pieces of pumpkin the effect tosses on the client. They bounce as bodies of
// their own and only decorate.
// /** Lua 196-218: `local function CreatePumpkinChunk`. `world` is TheWorld, a global in the Lua. */
// export function CreatePumpkinChunk(world: PrefabWorld): PrefabInstance {
//   // Lua 197: local inst = CreateEntity()
//   let inst = CreateEntity(world);
//   // Lua 200: inst.entity:AddTransform()
//   inst.AddTransform();
//   // Lua 201: inst.entity:AddAnimState()
//   // API map: entity:AddAnimState is inst.AddAnimState(), which does nothing as inst.AnimState is made on first use; an fn with archive art declares it with inst.sprite.setAnimState(inst.AnimState.json, sprites.archives), sprites being the fn's SpriteResources.
//   inst.AddAnimState();
//   // Lua 202: inst.entity:AddPhysics()
//   // JS draft: inst.entity.AddPhysics();
//   TODO<void>(202);
//   // Lua 204: inst.Physics:SetMass(1)
//   inst.physics.SetMass(1);
//   // Lua 205: inst.Physics:SetFriction(.4)
//   inst.physics.SetFriction(0.4);
//   // Lua 206: inst.Physics:SetDamping(0)
//   inst.physics.SetDamping(0);
//   // Lua 207: inst.Physics:SetRestitution(.5)
//   inst.physics.SetRestitution(0.5);
//   // Lua 208: inst.Physics:SetCollisionMask(COLLISION.WORLD)
//   // JS draft: inst.Physics.SetCollisionMask(COLLISION.WORLD);
//   TODO<void>(208);
//   // Lua 209: inst.Physics:SetSphere(.5)
//   inst.physics.SetSphere(0.5);
//   // Lua 211: MakeInventoryPhysics(inst)
//   MakeInventoryPhysics(inst);
//   // Lua 212: inst:AddTag("FX")
//   inst.addTag('FX');
//   // Lua 214: inst.AnimState:SetBank("pumpkin_bomb")
//   inst.AnimState.SetBank('pumpkin_bomb');
//   // Lua 215: inst.AnimState:SetBuild("pumpkin_bomb")
//   inst.AnimState.SetBuild('pumpkin_bomb');
//   // Lua 217: return inst
//   return inst;
// }

// /** Lua 220-236: `local function CreateSplash`. `world` is TheWorld, a global in the Lua. */
// export function CreateSplash(world: PrefabWorld): PrefabInstance {
//   // Lua 221: local inst = CreateEntity()
//   let inst = CreateEntity(world);
//   // Lua 224: inst.entity:AddTransform()
//   inst.AddTransform();
//   // Lua 225: inst.entity:AddAnimState()
//   // API map: entity:AddAnimState is inst.AddAnimState(), which does nothing as inst.AnimState is made on first use; an fn with archive art declares it with inst.sprite.setAnimState(inst.AnimState.json, sprites.archives), sprites being the fn's SpriteResources.
//   inst.AddAnimState();
//   // Lua 226: inst.entity:AddSoundEmitter()
//   inst.AddSoundEmitter();
//   // Lua 228: inst:AddTag("FX")
//   inst.addTag('FX');
//   // Lua 230: inst.AnimState:SetBank("splash")
//   inst.AnimState.SetBank('splash');
//   // Lua 231: inst.AnimState:SetBuild("splash")
//   inst.AnimState.SetBuild('splash');
//   // Lua 232: inst.AnimState:PlayAnimation("splash")
//   inst.AnimState.PlayAnimation('splash');
//   // Lua 233: inst.AnimState:SetFinalOffset(1)
//   // JS draft: inst.AnimState.SetFinalOffset(1);
//   TODO<void>(233);
//   // Lua 235: return inst
//   return inst;
// }

// /** Lua 238-254: `local function fx_TestChunkFloat`. */
// export function fx_TestChunkFloat(inst: PrefabInstance): void {
//   void [inst];
//   if (
//     // Lua 239: ShouldEntitySink(inst, true)
//     // JS draft: ShouldEntitySink(inst, true)
//     TODO<boolean>(239)
//   ) {
//     // Lua 240: local splash = CreateSplash()
//     let splash = CreateSplash(inst.worldServices as PrefabWorld) as PrefabInstance;
//     // Lua 241: splash.Transform:SetPosition(inst.Transform:GetWorldPosition())
//     splash.copyPosition(inst.getPosition());
//     // Lua 242: splash.SoundEmitter:PlaySound("turnoftides/common/together/water/splash/bird")
//     splash.SoundEmitter!.PlaySound('turnoftides/common/together/water/splash/bird');
//     // Lua 246: inst.front_fx = Floater.sSpawnPooledFloatFxFront()
//     // JS draft: inst.front_fx = Floater.sSpawnPooledFloatFxFront();
//     TODO<void>(246);
//     // Lua 247: inst.front_fx.entity:SetParent(inst.entity)
//     // JS draft: inst.front_fx.entity.SetParent(inst.entity);
//     TODO<void>(247);
//     // Lua 248: inst.front_fx.AnimState:PlayAnimation("idle_front_small", true)
//     // JS draft: inst.front_fx.AnimState.PlayAnimation("idle_front_small", true);
//     TODO<void>(248);
//     // Lua 250: inst.back_fx = Floater.sSpawnPooledFloatFxBack()
//     // JS draft: inst.back_fx = Floater.sSpawnPooledFloatFxBack();
//     TODO<void>(250);
//     // Lua 251: inst.back_fx.entity:SetParent(inst.entity)
//     // JS draft: inst.back_fx.entity.SetParent(inst.entity);
//     TODO<void>(251);
//     // Lua 252: inst.back_fx.AnimState:PlayAnimation("idle_back_small", true)
//     // JS draft: inst.back_fx.AnimState.PlayAnimation("idle_back_small", true);
//     TODO<void>(252);
//   }
// }

// /** Lua 256-264: `local function fx_DoErode`. */
// export function fx_DoErode(inst: PrefabInstance): void {
//   void [inst];
//   // Lua 257: ErodeAway(inst)
//   // JS draft: ErodeAway(inst);
//   TODO<void>(257);
//   if (
//     // Lua 258: inst.front_fx
//     // JS draft: inst.front_fx
//     TODO<boolean>(258)
//   ) {
//     // Lua 259: ErodeAway(inst.front_fx)
//     // JS draft: ErodeAway(inst.front_fx);
//     TODO<void>(259);
//   }
//   if (
//     // Lua 261: inst.back_fx
//     // JS draft: inst.back_fx
//     TODO<boolean>(261)
//   ) {
//     // Lua 262: ErodeAway(inst.back_fx)
//     // JS draft: ErodeAway(inst.back_fx);
//     TODO<void>(262);
//   }
// }

// /** Lua 266-293: `local function fx_TossChunks`. */
// export function fx_TossChunks(inst: PrefabInstance): void {
//   void [inst];
//   // Lua 267: local x, _, z = inst.Transform:GetWorldPosition()
//   let { x, y: _, z } = inst.getPosition();
//   void [x, _, z];
//   // Lua 268: local networkid = inst.Network:GetNetworkID()
//   // JS draft: let networkid = inst.Network.GetNetworkID();
//   let networkid = TODO<number>(268);
//   void [networkid];
//   // Lua 269: local prng = PRNG_Uniform(math.floor(x + 0.5) * math.floor(z + 0.5) * networkid)
//   // JS draft: let prng = PRNG_Uniform(((Math.floor((x + 0.5)) * Math.floor((z + 0.5))) * networkid));
//   let prng = TODO<unknown>(269);
//   void [prng];
//   // Lua 270: local chunkcount = prng:RandInt(6, 7)
//   // JS draft: let chunkcount = prng.RandInt(6, 7);
//   let chunkcount = TODO<number>(270);
//   // Lua 271: local theta0 = prng:Rand() * TWOPI
//   // JS draft: let theta0 = (prng.Rand() * PI2);
//   let theta0 = TODO<number>(271) * PI2;
//   // Lua 272: local delta = TWOPI / chunkcount
//   let delta = PI2 / chunkcount;
//   // Lua 273: local radius = 0.5
//   // Units: radius 0.5 is a length in DST units; write dstUnitsToWorld(0.5).
//   // JS draft: let radius = 0.5;
//   let radius = TODO<number>(273);
//   void [radius];
//   // Lua 274: local vars = { 1, 2, 3, 4, 5, 6, prng:RandInt(6), prng:RandInt(6) }
//   let vars = TODO<unknown[]>(274);
//   void [vars];
//   // Lua 275: for i = 1, chunkcount
//   for (let i = 1, last = chunkcount; i <= last; i++) {
//     void [i];
//     // Lua 276: local theta = theta0 + (i + prng:Rand() * 0.5) * delta
//     // JS draft: let theta = (theta0 + ((i + (prng.Rand() * 0.5)) * delta));
//     let theta = theta0 + (i + TODO<number>(276)) * delta;
//     // Lua 277: local cos_theta = math.cos(theta)
//     let cos_theta = Math.cos(theta);
//     void [cos_theta];
//     // Lua 278: local sin_theta = math.sin(theta)
//     let sin_theta = Math.sin(theta);
//     void [sin_theta];
//     // Lua 279: local speed = 3 + prng:Rand() * 1
//     // JS draft: let speed = (3 + (prng.Rand() * 1));
//     let speed = TODO<number>(279);
//     void [speed];
//     // Lua 280: local chunk = CreatePumpkinChunk()
//     let chunk = CreatePumpkinChunk(inst.worldServices as PrefabWorld) as PrefabInstance;
//     if (
//       // Lua 281: prng:Rand() < .5
//       // JS draft: (prng.Rand() < 0.5)
//       TODO<number>(281) < 0.5
//     ) {
//       // Lua 282: chunk.AnimState:SetScale(-1, 1)
//       chunk.AnimState.SetScale(-1, 1);
//     }
//     if (
//       // Lua 284: not TryTeleportToLaunchPos(chunk, x + cos_theta * radius, 0.5, z - sin_theta * radius)
//       !(
//         // JS draft: TryTeleportToLaunchPos(chunk, (x + (cos_theta * radius)), 0.5, (z - (sin_theta * radius)))
//         TODO<boolean>(284)
//       )
//     ) {
//       // Lua 285: chunk.Physics:Teleport(x, 0.5, z)
//       // JS draft: chunk.Physics.Teleport(x, 0.5, z);
//       TODO<void>(285);
//     }
//     // Lua 287: chunk.Physics:SetVel(speed * cos_theta, 4 + prng:Rand() * 3, -speed * sin_theta)
//     // JS draft: chunk.Physics.SetVel((speed * cos_theta), (4 + (prng.Rand() * 3)), (-speed * sin_theta));
//     TODO<void>(287);
//     // Lua 288: local var = table.remove(vars, prng:RandInt(#vars))
//     // JS draft: let _var = vars.splice(prng.RandInt(vars.length) - 1, 1)[0];
//     let _var = TODO<unknown>(288);
//     void [_var];
//     // Lua 289: chunk.AnimState:PlayAnimation("debris_0"..tostring(var))
//     // JS draft: chunk.AnimState.PlayAnimation(`debris_0${tostring(_var)}`);
//     chunk.AnimState.PlayAnimation(TODO<string>(289));
//     // Lua 290: chunk:DoTaskInTime((12 + prng:RandInt(0, 2)) * FRAMES, fx_TestChunkFloat)
//     // JS draft: chunk.DoTaskInTime(((12 + prng.RandInt(0, 2)) * FRAMES), fx_TestChunkFloat);
//     TODO<void>(290);
//     // Lua 291: chunk:DoTaskInTime(1.5 + prng:Rand() * .25, fx_DoErode)
//     // JS draft: chunk.DoTaskInTime((1.5 + (prng.Rand() * 0.25)), fx_DoErode);
//     TODO<void>(291);
//   }
// }

// /** Lua 295-298: `local function fx_OnEntityWake`. */
// export function fx_OnEntityWake(inst: PrefabInstance): void {
//   void [inst];
//   // Lua 296: fx_TossChunks(inst)
//   // JS draft: fx_TossChunks(inst);
//   TODO<void>(296);
//   // Lua 297: inst.OnEntityWake = nil
//   inst.OnEntityWake = undefined;
// }

/** Lua 300-331 */
function fxfn(): PrefabInstance {
  // Lua 301-311: bank and build are pumpkinBombExplodeFxPrefab's assets.
  const inst = new PrefabInstance(PUMPKIN_BOMB_EXPLODE_FX_ID, new SpriteState({ name: 'used', billboard: true }));
  inst.AddSoundEmitter();

  // Lua 308-309
  inst.addTag('FX');
  inst.addTag('NOCLICK');

  // Not ported (Lua 315-317): fx_OnEntityWake, above.
  //   if not TheNet:IsDedicated() then
  //     inst.OnEntityWake = fx_OnEntityWake
  //   end

  // Lua 326
  inst.DoTaskInTime(0, PlayExplodeSound);
  // Lua 313, 327
  inst.sprite.playOnce('used', () => inst.remove());
  // Lua 328
  inst.persists = false;

  // Lua 330
  return inst;
}

/** Lua 336: Prefab("pumpkin_bomb_explode_fx", fxfn, assets). */
export function pumpkinBombExplodeFxPrefab(): PrefabEntityDefinition<PrefabInstance> {
  return {
    fn: () => fxfn(),
    assets: { animationArchive: ARCHIVE, buildArchives: [ARCHIVE], bank: PUMPKIN_BOMB_ID },
    assetOptions: { instancedAnimations: 'all' },
    targetable: false,
    alwaysActive: true,
    loadsWithDependents: true,
  };
}
