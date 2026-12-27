import * as THREE from 'three';
import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { CombatActor } from '../../componets/src/combat';
import { Projectile, type ProjectileOwner, type ProjectileTarget } from '../../componets/src/projectile';
import { addComponent } from './components';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { WorldFx } from './world_fx';

export const SPIDER_WEB_SPIT_ID = 'spider_web_spit' as const;
export const SPIDER_WEB_SPIT_ACIDINFUSED_ID = 'spider_web_spit_acidinfused' as const;
export type SpiderWebSpitId = typeof SPIDER_WEB_SPIT_ID | typeof SPIDER_WEB_SPIT_ACIDINFUSED_ID;

/** spider_web_spit.lua: bank and build spider_spit, clip idle, four-faced. */
const ART = { archive: 'spider_spit.zip', bank: 'spider_spit', anim: 'idle', facings: 4 } as const;

/** TheWorld as the spit reads it: the acid-infused spit's round_puff_fx_sm. */
export interface SpiderWebSpitWorld {
  fx: Pick<WorldFx, 'spawn'>;
}

export class SpiderWebSpitInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { projectile: Projectile<SpiderWebSpitInstance> };
  // conventions-allow instance-method: Transform:SetFourFaced draws the heading with four facings
  override setRotation(degrees: number) {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, ART.facings);
  }
}

/** Lua 18-20 */
function OnThrown(inst: SpiderWebSpitInstance): void {
  inst.ListenForEvent('entitysleep', () => inst.remove());
}

/** Lua 22-28 */
function AcidInfused_Explode(inst: SpiderWebSpitInstance, fx_target: PrefabInstance, world: SpiderWebSpitWorld): void {
  if (fx_target.isValid()) {
    world.fx.spawn('round_puff_fx_sm', fx_target.getPosition());
  }

  inst.remove();
}

/** Lua 30-32. The projectile hits a ProjectileTarget, which is a spawned PrefabInstance. */
function AcidInfused_OnHit(
  inst: SpiderWebSpitInstance,
  attacker: CombatActor | undefined,
  target: ProjectileTarget | undefined,
  world: SpiderWebSpitWorld,
): void {
  void attacker;
  AcidInfused_Explode(inst, (target as PrefabInstance | undefined) ?? inst, world);
}

/** Lua 34-36 */
function AcidInfused_OnMiss(
  inst: SpiderWebSpitInstance,
  attacker: CombatActor | undefined,
  target: ProjectileTarget,
  world: SpiderWebSpitWorld,
): void {
  void [attacker, target];
  AcidInfused_Explode(inst, inst, world);
}

/**
 * Lua 38-74. The projectile component flies its own point and the inst's transform and visibility follow it each
 * frame, as Physics moves the source entity.
 */
function fn(prefab: SpiderWebSpitId): SpiderWebSpitInstance {
  const inst = new SpiderWebSpitInstance(prefab, new SpriteState({ name: ART.anim, billboard: true }));
  inst.AddSoundEmitter();
  // Not ported (Lua 46): MakeProjectilePhysics; the projectile component moves the spit, and nothing collides with it.
  inst.sprite.setFacingRotation(inst.rotation, ART.facings);
  // SetBank / SetBuild("spider_spit") are the definition's assets; PlayAnimation("idle").
  inst.sprite.start(ART.anim);
  inst.addTag('projectile');

  inst.persists = false;

  const projectile = addComponent(inst, 'projectile', Projectile<SpiderWebSpitInstance>);
  projectile.SetSpeed(dstUnitsToWorld(20));
  projectile.SetHoming(false);
  projectile.SetHitDist(dstUnitsToWorld(1));
  projectile.SetOnHitFn(() => inst.remove());
  projectile.SetOnMissFn(() => inst.remove());
  projectile.SetOnThrownFn(OnThrown);

  inst.StartUpdatingComponent({
    OnUpdate: dt => {
      if (inst.isRemoved || !projectile.IsThrown()) {
        return;
      }
      projectile.Update(dt);
      if (inst.isRemoved) {
        return;
      }
      inst.copyPosition(projectile.position);
      inst.sprite.setVisible(projectile.visible);
    },
  });
  inst.onRemove(() => projectile.Stop());
  return inst;
}

/** Lua 76-88 */
function fn_acidinfused(world: SpiderWebSpitWorld): SpiderWebSpitInstance {
  const inst = fn(SPIDER_WEB_SPIT_ACIDINFUSED_ID);

  inst.components.projectile.SetRange(dstUnitsToWorld(12));
  inst.components.projectile.SetOnHitFn((spit, attacker, target) => AcidInfused_OnHit(spit, attacker, target, world));
  inst.components.projectile.SetOnMissFn((spit, attacker, target) => AcidInfused_OnMiss(spit, attacker, target, world));

  return inst;
}

const definition = (create: () => SpiderWebSpitInstance): PrefabEntityDefinition<SpiderWebSpitInstance> => ({
  fn: create,
  assets: { animationArchive: ART.archive, buildArchives: [ART.archive], bank: ART.bank },
  // Transient: drawn wherever it flies and never a mouse target; entitysleep removes it once thrown.
  targetable: false,
});

/** Lua 90-92: the spider spitter's projectile and its acid-infused variant. */
export function spiderWebSpitPrefabs(
  world: SpiderWebSpitWorld,
): Readonly<Record<SpiderWebSpitId, PrefabEntityDefinition<SpiderWebSpitInstance>>> {
  return {
    [SPIDER_WEB_SPIT_ID]: definition(() => fn(SPIDER_WEB_SPIT_ID)),
    [SPIDER_WEB_SPIT_ACIDINFUSED_ID]: definition(() => fn_acidinfused(world)),
  };
}

export const spiderWebSpitRegistration = {
  create: spiderWebSpitPrefabs,
  families: { spiderWebSpits: definePrefabIds([]) },
};

/**
 * weapon.lua LaunchProjectile (Lua 129-145) for the spitter's weapon: SpawnPrefab(self.projectile) at the attacker,
 * projectile:Throw(weapon, target, attacker), which in Lua turns the spit to face the target (RotateToTarget's
 * FacePoint), then DelayVisibility(weapon.projectiledelay). `spawn` is the world's SpawnPrefab.
 */
export function LaunchSpiderWebSpit(
  spawn: (prefab: string, position: THREE.Vector3) => PrefabInstance | undefined,
  prefab: string,
  owner: ProjectileOwner & { readonly projectiledelay?: number },
  target: ProjectileTarget,
  attacker: CombatActor,
): Projectile<SpiderWebSpitInstance> {
  const { x, z } = attacker.getPosition();
  const inst = spawn(prefab, new THREE.Vector3(x, 0, z));
  if (!(inst instanceof SpiderWebSpitInstance)) {
    throw new Error(`Unable to spawn ${prefab}`);
  }
  const projectile = inst.components.projectile;
  projectile.position.set(x, 0, z);
  projectile.Throw(owner, target, attacker);
  inst.FacePoint(target.getPosition());
  if (owner.projectiledelay !== undefined) {
    projectile.DelayVisibility(owner.projectiledelay);
  }
  return projectile;
}
