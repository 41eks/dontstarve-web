import { definePrefabIds } from './prefabRegistration';
import * as THREE from 'three';
import { SpriteState } from '@dontstarve-web/display';
import { addComponent } from './components';
import type { CombatActor } from '../../componets/src/combat';
import { Projectile, type ProjectileOwner, type ProjectileTarget } from '../../componets/src/projectile';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { MakeInventoryPhysics, MoveByMotor, RemovePhysicsColliders, WORLD_SCALE } from './standardcomponents';
import { SpawnPrefab } from './SpawnPrefab';

export const FIRE_PROJECTILE_ID = 'fire_projectile' as const;
export const ICE_PROJECTILE_ID = 'ice_projectile' as const;
export type StaffProjectileId = typeof FIRE_PROJECTILE_ID | typeof ICE_PROJECTILE_ID;

// staff_projectile.lua: SetSpeed(50).
const SPEED = 50 * WORLD_SCALE;

export class StaffProjectileInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { projectile: Projectile<StaffProjectileInstance> };
}

/** OnHitFire: an unlit target gets a fire_fail_fx where the projectile met its edge; then Remove. */
function OnHitFire(inst: StaffProjectileInstance, target: ProjectileTarget | undefined): void {
  if (
    target &&
    !target.isRemoved &&
    !(target.components as { burnable?: { IsBurning(): boolean } }).burnable?.IsBurning()
  ) {
    const radius = target.getPhysicsRadius() + 0.2 * WORLD_SCALE;
    const centre = target.getPosition(),
      position = inst.position;
    const point = new THREE.Vector3(centre.x, 0, centre.z);
    const dx = position.x - centre.x,
      dz = position.z - centre.z;
    if (dx !== 0 || dz !== 0) {
      const k = radius / Math.hypot(dx, dz);
      point.x += dx * k;
      point.z += dz * k;
    }
    point.x += (Math.random() * 2 - 1) * 0.2 * WORLD_SCALE;
    point.z += (Math.random() * 2 - 1) * 0.2 * WORLD_SCALE;
    SpawnPrefab('fire_fail_fx', point);
  }
  inst.remove();
}

/** OnHitIce: a target that cannot freeze shatters a level 2 shatter fx where it stands; then Remove. */
function OnHitIce(inst: StaffProjectileInstance, target: ProjectileTarget | undefined): void {
  if (target && !target.isRemoved && !target.hasTag('freezable')) {
    const { x, y, z } = target.getPosition();
    SpawnPrefab('shatter', new THREE.Vector3(x, y, z))?.SetLevel(2);
  }
  inst.remove();
}

/** staff_projectile.lua fire(): common("fire_spin_loop", bloom, 1) with OnHitFire. */
function fire(): StaffProjectileInstance {
  const inst = common(FIRE_PROJECTILE_ID, 'fire_spin_loop', true, 1);
  inst.components.projectile.SetOnHitFn((_inst, _attacker, target) => OnHitFire(inst, target));
  return inst;
}

/** staff_projectile.lua ice(): common("ice_spin_loop") with OnHitIce. */
function ice(): StaffProjectileInstance {
  const inst = common(ICE_PROJECTILE_ID, 'ice_spin_loop', false, undefined);
  inst.components.projectile.SetOnHitFn((_inst, _attacker, target) => OnHitIce(inst, target));
  return inst;
}

/** staff_projectile.lua common(anim, bloom, lightoverride). */
function common(
  prefab: StaffProjectileId,
  anim: string,
  bloom: boolean,
  lightoverride: number | undefined,
): StaffProjectileInstance {
  const inst = new StaffProjectileInstance(prefab, new SpriteState({ name: anim, billboard: true }));
  MakeInventoryPhysics(inst);
  RemovePhysicsColliders(inst);
  MoveByMotor(inst);
  // SetBank("projectile"), SetBuild("staff_projectile"), PlayAnimation(anim, true), SetLightOverride(lightoverride).
  inst.sprite.start(anim);
  if (bloom) {
    inst.sprite.setAnimState(inst.AnimState.json);
    inst.AnimState.SetBloomEffectHandle();
  }
  if (lightoverride !== undefined) {
    inst.sprite.setLightOverride(lightoverride);
  }
  inst.addTag('projectile');
  inst.persists = false;
  const projectile = addComponent(inst, 'projectile', Projectile<StaffProjectileInstance>);
  projectile.SetSpeed(SPEED);
  projectile.SetOnHitFn(() => inst.remove());
  projectile.SetOnMissFn(() => inst.remove());
  return inst;
}

/** The Prefabs staff_projectile.lua returns: the fire and ice staffs' projectiles. */
export function staffProjectilePrefabs(): Readonly<
  Record<StaffProjectileId, PrefabEntityDefinition<StaffProjectileInstance>>
> {
  return {
    [FIRE_PROJECTILE_ID]: {
      fn: () => fire(),
      assets: { animationArchive: 'staff_projectile.zip', buildArchives: ['staff_projectile.zip'], bank: 'projectile' },
      // Transient: drawn wherever it flies and never a mouse target.
      targetable: false,
      alwaysActive: true,
    },
    [ICE_PROJECTILE_ID]: {
      fn: () => ice(),
      assets: { animationArchive: 'staff_projectile.zip', buildArchives: ['staff_projectile.zip'], bank: 'projectile' },
      // Transient: drawn wherever it flies and never a mouse target.
      targetable: false,
      alwaysActive: true,
    },
  };
}

export const staffProjectileRegistration = {
  create: staffProjectilePrefabs,
  families: { staffProjectiles: definePrefabIds([]) },
};

/**
 * weapon.lua LaunchProjectile (Lua 129-145): SpawnPrefab(self.projectile) at the attacker, projectile:Throw(weapon,
 * target, attacker), then DelayVisibility(weapon.projectiledelay).
 */
export function LaunchProjectile(
  prefab: StaffProjectileId,
  owner: ProjectileOwner & { readonly projectiledelay?: number },
  target: ProjectileTarget,
  attacker: CombatActor,
): StaffProjectileInstance {
  const inst = SpawnPrefab(prefab, attacker.getPosition().clone());
  if (!(inst instanceof StaffProjectileInstance)) {
    throw new Error(`Unable to spawn ${prefab}`);
  }
  const projectile = inst.components.projectile;
  projectile.Throw(owner, target, attacker);
  if (owner.projectiledelay !== undefined) {
    projectile.DelayVisibility(owner.projectiledelay);
  }
  return inst;
}
