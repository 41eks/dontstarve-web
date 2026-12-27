import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { Vector3 } from 'three';
import { ComplexProjectile } from '../../componets/src/complexprojectile';
import { Explosive } from '../../componets/src/explosive';
import { PlanarDamage } from '../../componets/src/planardamage';
import { Weapon } from '../../componets/src/weapon';
import { addComponent } from './components';
import type { EquipmentArtOwner, EquipmentVisualFactory } from './equipmentVisual';
import {
  BOMB_LUNARPLANT_CONFIG as CONFIG,
  type CreateSpinCore as LuaCreateSpinCore,
  type fn as LuaFactory,
  type fxfn as LuaFxFactory,
  type onequip as OnEquip,
  type OnHit as LuaOnHit,
  type OnSpinTicksDirty as LuaOnSpinTicksDirty,
  type onthrown as LuaOnThrown,
  type onunequip as OnUnequip,
  type PlayExplodeSound as LuaPlayExplodeSound,
  type UpdateSpin as LuaUpdateSpin,
} from './generated/bomb_lunarplant.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, recordedFloatEffects, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { AddHandEquippable } from './handEquippable';
import { createArchiveEntity, PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { MakeHauntableLaunch } from './standardcomponents';

export { BOMB_LUNARPLANT_CONFIG } from './generated/bomb_lunarplant.schema';

/** bomb_lunarplant.lua fxfn's prefab. */
export const BOMB_LUNARPLANT_EXPLODE_FX_ID = CONFIG.explosion.fx.prefab;

/** explosive.lua OnBurnt: TheSim:FindEntities(x, y, z, self.explosiverange, nil, { "INLIMBO", "notarget" }). */
const EXPLOSIVE_CANT_TAGS = ['INLIMBO', 'notarget'] as const;

/** Transform:SetTwoFaced. */
const TWO_FACED = 2;

/** The inst of bomb_lunarplant.lua fn: the fields its callbacks keep on it. */
export class BombLunarplantEntity extends ItemEntity {
  ispvp = false;
  /** net_smallbyte "bomb_lunarplant.spinticks"; nothing replicates it here. */
  spinticks = 0;
  spintask?: EntityTask;
  core?: PrefabInstance;
  /** The item world's art, for the spin core; fn sets it. */
  sprites!: SpriteResources;
}
registerItemEntityClass(CONFIG.prefab, (...item) => new BombLunarplantEntity(...item));

function bombEntity(entity: ItemEntity): BombLunarplantEntity {
  if (!(entity instanceof BombLunarplantEntity)) {
    throw new Error(`${entity.prefab} is not a bomb_lunarplant entity`);
  }
  return entity;
}

/** Lua 15-38 */
export const OnHit: LuaOnHit = (inst, attacker, _target) => {
  // Lua 16
  const position = inst.getPosition().clone();

  // Lua 18
  if (inst.components.planardamage === undefined) {
    // Lua 19-20
    addComponent(inst, 'planardamage', PlanarDamage).SetBaseDamage(CONFIG.explosion.planarDamage);
  }

  // Lua 23
  inst.SoundEmitter!.KillSound(CONFIG.thrown.soundName);

  // Lua 25
  const explosive = addComponent(
    inst,
    'explosive',
    Explosive,
    (center: Vector3, radius: number) => inst.TheSim.FindEntities(center, radius, [], EXPLOSIVE_CANT_TAGS),
    dstUnitsToWorld(1),
  );
  // Lua 26: the component takes its range in DST units.
  explosive.explosiverange = CONFIG.explosion.range;
  // Lua 27
  explosive.explosivedamage = CONFIG.explosion.damage;
  // Lua 28
  explosive.lightonexplode = false;
  // Lua 29
  if (bombEntity(inst).ispvp) {
    // Lua 30
    explosive.SetPvpAttacker(attacker);
  } else {
    // Lua 32
    explosive.SetAttacker(attacker);
  }
  // Lua 34
  const fx = inst.worldServices?.fx;
  explosive.OnBurnt();
  // exploding should have removed me

  // Lua 37
  fx?.spawn(BOMB_LUNARPLANT_EXPLODE_FX_ID, position);
};

/** Lua 40-50 */
export const onequip: OnEquip = (_inst, owner) => {
  // Not ported (Lua 41-44): GetSkinBuild; skinprefabs.lua has no bomb_lunarplant skin.
  const { symbol, sourceSymbol, showOnEquip, hideOnEquip } = CONFIG.equip;
  // Lua 46
  owner.AnimState.OverrideSymbol(symbol, CONFIG.swapBuild, sourceSymbol);
  // Lua 48
  owner.AnimState.Show(showOnEquip);
  // Lua 49
  owner.AnimState.Hide(hideOnEquip);
};

/** Lua 52-59 */
export const onunequip: OnUnequip = (_inst, owner) => {
  const { hideOnUnequip, showOnUnequip } = CONFIG.equip;
  // Lua 53
  owner.AnimState.Hide(hideOnUnequip);
  // Lua 54
  owner.AnimState.Show(showOnUnequip);
  // Not ported (Lua 55-58): GetSkinBuild, as in onequip.
};

export const bombLunarplantVisual: EquipmentVisualFactory = inst => {
  let wearer: EquipmentArtOwner | undefined;
  return {
    onequip(owner) {
      wearer = owner;
      onequip(inst, owner);
    },
    onunequip() {
      if (wearer) {
        onunequip(inst, wearer);
        wearer = undefined;
      }
    },
  };
};

/** Lua 64-87 */
export const UpdateSpin: LuaUpdateSpin = (entity, ticks) => {
  const inst = bombEntity(entity);
  const { fxTicks: FX_TICKS, maxColour: MAX_ADD_COLOUR } = CONFIG.spin;
  // Lua 65
  inst.spinticks += ticks;
  // Lua 68
  if (inst.spinticks < FX_TICKS) {
    // Lua 69
    let k = inst.spinticks / FX_TICKS;
    // Lua 70
    k = k * k * MAX_ADD_COLOUR;
    // Lua 71: SetHighlightColour is the source's stand-in for an added colour; SetAddColour is that colour here.
    inst.AnimState.SetAddColour(k, k, k, 0);
    // Lua 72
    inst.AnimState.OverrideMultColour(1, 1, 1, k);
    // Lua 73
    if (inst.core !== undefined) {
      // Lua 74
      inst.core.AnimState.SetAddColour(k, k, k, 0);
      // Lua 75
      inst.core.sprite.setLightOverride(k / 3);
    }
  } else {
    // Lua 78
    inst.AnimState.SetAddColour(MAX_ADD_COLOUR, MAX_ADD_COLOUR, MAX_ADD_COLOUR, 0);
    // Lua 79
    inst.AnimState.OverrideMultColour(1, 1, 1, MAX_ADD_COLOUR);
    // Lua 80
    if (inst.core !== undefined) {
      // Lua 81
      inst.core.AnimState.SetAddColour(MAX_ADD_COLOUR, MAX_ADD_COLOUR, MAX_ADD_COLOUR, 0);
      // Lua 82
      inst.core.sprite.setLightOverride(MAX_ADD_COLOUR / 3);
    }
    // Lua 84
    inst.spintask?.Cancel();
    // Lua 85
    inst.spintask = undefined;
  }
};

/**
 * Lua 89-109. It takes its owner besides the source's no arguments: the core's display is built with the owner's status,
 * so it sleeps and wakes with it.
 */
export const CreateSpinCore = (
  owner: BombLunarplantEntity,
  sprites: SpriteResources,
): ReturnType<LuaCreateSpinCore> => {
  const clip = CONFIG.clips[CONFIG.spin.core.clip].name;
  // Lua 90, 103-105
  const { instance: inst, display } = createArchiveEntity(
    `${CONFIG.prefab}_core`,
    sprites.archive({ animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank }),
    { name: clip },
    `${CONFIG.prefab}_core`,
    core => {
      // Lua 92
      core.addTag('FX');
      // Lua 97
      core.persists = false;
    },
    owner.status,
  );
  // Not ported (Lua 106): bloom is not rendered.
  //   inst.AnimState:SetBloomEffectHandle("shaders/anim.ksh")
  inst.onRemove(() => display.dispose());
  // Lua 108
  return inst;
};

/** Lua 111-124 */
export const OnSpinTicksDirty: LuaOnSpinTicksDirty = entity => {
  const inst = bombEntity(entity);
  // Lua 112
  if (inst.spintask === undefined) {
    // Lua 113
    inst.spintask = inst.DoPeriodicTask(0, () => UpdateSpin(inst, 1));
    // Lua 115: this is never a dedicated server.
    // Lua 118
    inst.core = CreateSpinCore(inst, inst.sprites);
    // Lua 119
    inst.AddChild(inst.core);
    // Lua 120
    inst.core
      .AddFollower()
      .FollowSymbol(inst, CONFIG.spin.core.followSymbol, undefined, undefined, undefined, CONFIG.spin.core.layered);
  }
  // Lua 123
  UpdateSpin(inst, 0);
};

/** Lua 126-151 */
export const onthrown: LuaOnThrown = (entity, attacker) => {
  const inst = bombEntity(entity);
  const { thrown } = CONFIG;
  // Lua 127
  inst.addTag('NOCLICK');
  // Lua 128
  inst.persists = false;

  // Lua 130
  inst.ispvp =
    attacker !== undefined && attacker.isValid() && (attacker.hasTag('player') || attacker.hasTag('possessedbody'));

  // Not ported (Lua 132): bloom is not rendered.
  //   inst.AnimState:SetBloomEffectHandle("shaders/anim.ksh")
  // Launch has turned the inst; SetTwoFaced draws the side it now looks to.
  inst.sprite.setFacingRotation(inst.rotation, TWO_FACED);
  // Lua 133
  inst.AnimState.PlayAnimation(CONFIG.clips[thrown.clip].name, thrown.loop);
  // Lua 134
  inst.sprite.setLightOverride(thrown.lightOverride);

  // Lua 136
  inst.SoundEmitter!.PlaySound(thrown.sound, thrown.soundName);

  // Lua 138
  inst.physics.SetMass(thrown.mass);
  // Lua 139
  inst.physics.SetFriction(thrown.friction);
  // Lua 140
  inst.physics.SetDamping(thrown.damping);
  // Lua 141
  inst.physics.SetCollisionGroup(thrown.collisionGroup);
  // Lua 142-146
  inst.physics.SetCollisionMask(...thrown.collisionMask);
  // Lua 147
  inst.physics.SetCapsule(...thrown.capsule);
  // MakeInventoryPhysics' body is the inventoryphysics component's flight; the thrown inst takes a body of the world.
  const physics = inst.worldServices?.physics;
  if (!physics) {
    throw new Error('A thrown bomb_lunarplant requires the physics world');
  }
  inst.bindPhysics(physics, undefined, true, true);

  // Lua 149
  inst.spinticks = CONFIG.spin.startTicks;
  // Lua 150
  OnSpinTicksDirty(inst);
};

// Not ported (Lua 153-166): ReticuleTargetFn. The reticule component (Lua 191-196) aims a controller's throw, and no
// reticule is ported.
// const ReticuleTargetFn: LuaReticuleTargetFn = () => {
//   // Lua 154: local player = ThePlayer
//   // Lua 155: local ground = TheWorld.Map
//   // Lua 156: local pos = Vector3()
//   // Lua 159: for r = 6.5, 3.5, -.25 do
//   //   Lua 160: pos.x, pos.y, pos.z = player.entity:LocalToWorldSpace(r, 0, 0)
//   //   Lua 161: if ground:IsPassableAtPoint(pos:Get()) and not ground:IsGroundTargetBlocked(pos) then
//   //     Lua 162: return pos
//   //   end
//   // end
//   // Lua 165: return pos
// };

/** Lua 213-233: fn's master components beyond the inventory item's own; runs once per inst. */
export function configureBombLunarplantEntity(entity: ItemEntity): void {
  const inst = bombEntity(entity);
  if (inst.components.complexprojectile) {
    return;
  }
  // Lua 173
  inst.AddSoundEmitter();
  // Lua 180-185, 199
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Not ported (Lua 213): locomotor, which nothing the bomb does reads.

  // Lua 215
  const complexprojectile = addComponent(inst, 'complexprojectile', ComplexProjectile<ItemEntity>);
  // Lua 216
  complexprojectile.SetHorizontalSpeed(dstUnitsToWorld(CONFIG.projectile.speed));
  // Lua 217
  complexprojectile.SetGravity(dstUnitsToWorld(CONFIG.projectile.gravity));
  // Lua 218
  complexprojectile.SetLaunchOffset(new Vector3(...CONFIG.projectile.launchOffset).multiplyScalar(dstUnitsToWorld(1)));
  // Lua 219
  complexprojectile.SetOnLaunch((_inst, attacker) => onthrown(inst, attacker as PrefabInstance | undefined));
  // Lua 220
  complexprojectile.SetOnHit((_inst, attacker, target) => OnHit(inst, attacker as PrefabInstance | undefined, target));

  // Lua 222
  const weapon = addComponent(inst, 'weapon', Weapon<ItemEntity>, () => undefined);
  // Lua 223
  weapon.SetDamage(CONFIG.weapon.damage);
  // Lua 224
  weapon.SetRange(dstUnitsToWorld(CONFIG.weapon.attackRange), dstUnitsToWorld(CONFIG.weapon.hitRange));

  // Lua 226-228: inspectable, inventoryitem and stackable are every item's.

  // Lua 230-232
  const equippable = inst.components.equippable ?? AddHandEquippable(inst);
  // Lua 233
  equippable.equipstack = CONFIG.equipstack;
}

const floatingArt = { floater: CONFIG.floater, effects: recordedFloatEffects(CONFIG.effects) };

export function bombLunarplantPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  /** Lua 168-238 */
  const fn: LuaFactory = () => {
    const inst = bombEntity(world.newItem(CONFIG.prefab));
    const idle = CONFIG.clips[CONFIG.idle].name;
    inst.sprite.resetPresentation({ name: idle, held: !CONFIG.loop, billboard: true });
    // Lua 176
    inst.sprite.setFacingRotation(inst.rotation, TWO_FACED);
    // Lua 187-189
    inst.AnimState.SetBank(CONFIG.bank);
    inst.AnimState.SetBuild(CONFIG.build);
    inst.AnimState.PlayAnimation(idle, CONFIG.loop);
    // Lua 178, 201
    bindItemWorld(inst, world, floatingArt);
    inst.sprites = world.sprites;
    configureBombLunarplantEntity(inst);
    return inst;
  };
  return {
    fn,
    assets: GROUND_ITEM_DEFINITIONS[CONFIG.prefab],
    // UpdateSpin tints and fades the thrown inst.
    assetOptions: { instancedAnimations: 'all', colour: [1, 1, 1], opacity: 1 },
    onSpawned(inst) {
      world.configureItem(inst);
      // Lua 235
      MakeHauntableLaunch(inst);
    },
  };
}

/** Lua 242-244 */
export const PlayExplodeSound: LuaPlayExplodeSound = inst => {
  // Lua 243
  inst.SoundEmitter!.PlaySound(CONFIG.explosion.fx.sound);
};

/** Lua 246-278 */
export const fxfn: LuaFxFactory = () => {
  const { fx } = CONFIG.explosion;
  const clip = CONFIG.clips[fx.clip].name;
  // Lua 247-250
  const inst = new PrefabInstance(BOMB_LUNARPLANT_EXPLODE_FX_ID, new SpriteState({ name: clip, billboard: true }));
  inst.AddSoundEmitter();

  // Lua 254-255
  for (const tag of fx.tags) {
    inst.addTag(tag);
  }

  // Lua 257-259, 274: bank and build are bombLunarplantExplodeFxPrefab's assets; animover removes it.
  inst.sprite.playOnce(clip, () => inst.remove());
  // Not ported (Lua 260-261): bloom is not rendered.
  //   inst.AnimState:SetSymbolBloom("light_beam")
  //   inst.AnimState:SetSymbolBloom("pb_energy_loop")
  // Lua 262-264 are its symbolLightOverrides and symbol override.
  inst.sprite.setSymbolOverride(fx.override.symbol, `${fx.override.build}.zip`, fx.override.source);

  // Lua 272
  inst.DoTaskInTime(0, PlayExplodeSound);

  // Lua 275
  inst.persists = false;

  // Lua 277
  return inst;
};

/** Lua 283: Prefab("bomb_lunarplant_explode_fx", fxfn, assets), spawned through WorldFx. */
export function bombLunarplantExplodeFxPrefab(): PrefabEntityDefinition<PrefabInstance> {
  const { fx } = CONFIG.explosion;
  return {
    fn: () => fxfn(),
    assets: {
      animationArchive: CONFIG.archive,
      buildArchives: fx.archives,
      bank: CONFIG.bank,
      symbolLightOverrides: fx.symbolLightOverrides,
    },
    assetOptions: { instancedAnimations: 'all' },
    targetable: false,
    alwaysActive: true,
    loadsWithDependents: true,
  };
}
