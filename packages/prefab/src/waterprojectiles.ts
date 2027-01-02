import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { Vector3 } from 'three';
import { ComplexProjectile } from '../../componets/src/complexprojectile';
import { LocoMotor } from '../../componets/src/locomotor';
import { WateryProtection } from '../../componets/src/wateryprotection';
import { addComponent } from './components';
import { SNOWBALL_CONFIG as CONFIG } from './generated/snowball.schema';
import type * as Lua from './generated/snowball.schema';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { SpawnPrefab } from './SpawnPrefab';

/**
 * prefabs/waterprojectiles.lua: the Ice Flingomatic's snowball. Not ported: the water balloon, the ink, the bile and the
 * water streak (Lua 58-93, 101-105, 194-402), which nothing here throws.
 */
export const SNOWBALL_ID = CONFIG.prefab;

/** prefabs/waterprojectiles.lua snowball_fn's `inst`. */
export class SnowballInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    complexprojectile: ComplexProjectile<SnowballInstance>;
    wateryprotection: WateryProtection<SnowballInstance>;
    locomotor: LocoMotor;
  };
}

/** Lua 95-99: `local function OnHitSnow`. */
const OnHitSnow: Lua.OnHitSnow = inst => {
  // Lua 96
  SpawnPrefab(CONFIG.hitFx, inst.getPosition());
  // Lua 97
  inst.components.wateryprotection.SpreadProtection(inst);
  // Lua 98
  inst.remove();
};

/** Lua 107-168: `local function common_fn`, for what is not an inventory item. SetBank / SetBuild are the definition's assets. */
function common_fn(anim: string, tag: string): SnowballInstance {
  // Lua 108-113
  const inst = new SnowballInstance(SNOWBALL_ID, new SpriteState({ name: anim, billboard: true }));
  inst.AddSoundEmitter();
  // Not ported (Lua 115-116): the water balloon's inventory physics.
  //   if isinventoryitem then
  //     MakeInventoryPhysics(inst)
  // Lua 118-125
  const { physics } = CONFIG;
  inst.physics.SetMass(physics.mass);
  inst.physics.SetFriction(physics.friction);
  inst.physics.SetDamping(physics.damping);
  inst.physics.SetCollisionGroup(physics.collisionGroup);
  inst.physics.SetCollisionMask(...physics.collisionMask);
  inst.physics.SetCapsule(physics.radius, physics.height);
  inst.physics.SetDontRemoveOnSleep(true); // so the object can land and put out the fire, also an optimization due to how this moves through the world
  // Lua 128-130
  inst.addTag(tag);
  // Lua 133-134
  inst.addTag('projectile');
  inst.addTag('complexprojectile');
  // Lua 139-140
  inst.AnimState.PlayAnimation(anim, true);
  // Not ported (Lua 141-152): the clip lists of the ink and the water streak.
  // Lua 161-165
  addComponent(inst, 'locomotor', LocoMotor);
  addComponent(inst, 'wateryprotection', WateryProtection<SnowballInstance>);
  addComponent(inst, 'complexprojectile', ComplexProjectile<SnowballInstance>);
  // Lua 167
  return inst;
}

/** Lua 170-192: `local function snowball_fn`. */
const snowball_fn: Lua.snowball_fn = () => {
  // Lua 171
  const inst = common_fn(CONFIG.clips[CONFIG.initialClip].name, 'NOCLICK');
  // Lua 177
  inst.persists = false;
  // Lua 179-182
  const { complexprojectile, wateryprotection } = inst.components;
  complexprojectile.SetHorizontalSpeed(dstUnitsToWorld(CONFIG.complexprojectile.horizontalSpeed));
  complexprojectile.SetGravity(dstUnitsToWorld(CONFIG.complexprojectile.gravity));
  complexprojectile.SetLaunchOffset(
    new Vector3(...CONFIG.complexprojectile.launchOffset).multiplyScalar(dstUnitsToWorld(1)),
  );
  complexprojectile.SetOnHit(OnHitSnow);
  // Lua 184-189
  wateryprotection.extinguishheatpercent = CONFIG.wateryprotection.extinguishheatpercent;
  wateryprotection.temperaturereduction = CONFIG.wateryprotection.temperaturereduction;
  wateryprotection.witherprotectiontime = CONFIG.wateryprotection.witherprotectiontime;
  wateryprotection.addcoldness = CONFIG.wateryprotection.addcoldness;
  for (const tag of CONFIG.wateryprotection.ignoretags) {
    wateryprotection.AddIgnoreTag(tag);
  }
  // Lua 191
  return inst;
};

/** Lua 404: Prefab("snowball", snowball_fn, ...). */
export function waterProjectilePrefabs(): Record<typeof SNOWBALL_ID, PrefabEntityDefinition<SnowballInstance>> {
  return {
    [SNOWBALL_ID]: {
      fn: () => snowball_fn(),
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      physics: { declared: true, followBody: true, followHeight: true },
      targetable: false,
    },
  };
}

/** inst.persists = false: no save holds one, and only an Ice Flingomatic launches it. */
export const waterProjectileRegistration = {
  create: waterProjectilePrefabs,
  families: { waterProjectiles: definePrefabIds([]) },
};
