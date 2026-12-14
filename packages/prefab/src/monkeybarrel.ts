import { SpriteState } from '@dontstarve-web/display';
import { createEffect, untrack, WorldContentKey, type ReadonlySignal } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { addComponent } from './components';
import { ChildSpawner, type ChildSpawnerChild } from '../../componets/src/childspawner';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import { Inspectable } from '../../componets/src/inspectable';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { Workable } from '../../componets/src/workable';
import {
  WorldSettings_ChildSpawner_PreLoad,
  WorldSettings_ChildSpawner_RegenPeriod,
  WorldSettings_ChildSpawner_SpawnPeriod,
} from './worldsettingsutil';
import { MONKEYBARREL_CONFIG as CONFIG } from './generated/monkeybarrel.schema';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import { definePrefabIds } from './prefabRegistration';
import { groundLootSpawner } from './groundPrefab';
import { DefaultBurnFn, DefaultBurntFn, DefaultExtinguishFn, MakeObstaclePhysics } from './standardcomponents';
import { BurnableBinding } from './treeFire';
import type { PlantPrefabWorld } from './worldContext';
import type { WorldEventEmitter } from './worldContext';

export const MONKEYBARREL_ID = CONFIG.prefab;
export const MONKEYBARREL_ANIMATION_ARCHIVE = CONFIG.archive;
/** The barrel's shared loot table, registered once as the Lua file does at load. */
SetSharedLootTable(
  CONFIG.loot.table,
  CONFIG.loot.entries as unknown as import('../../componets/src/lootdropper').ChanceLootTable,
);

/** What the scene injects into the barrel beyond the plant services. */
export interface MonkeyBarrelWorld extends PlantPrefabWorld {
  /** TheWorld.net's warnquake, which the source listens to. */
  worldEvents?: Pick<WorldEventEmitter, 'on'>;
  spawnPrefab?: (prefab: string, position: Vector3) => PrefabInstance | undefined;
}

/** A monkey child: the monkey prefab is not ported, so only what the barrel's callbacks use. */
export interface MonkeyChild extends ChildSpawnerChild<MonkeyBarrelInstance> {
  readonly components: {
    homeseeker?: { GoHome(): void };
    inventory?: { DropEverything(ondeath: boolean, keepequip: boolean): void };
  };
  PushEvent?(name: string, data?: unknown): void;
}

/** monkeybarrel.lua fn's inst fields. */
export class MonkeyBarrelInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    childspawner: ChildSpawner<MonkeyBarrelInstance, MonkeyChild>;
    worldsettingstimer: import('../../componets/src/worldsettingstimer').WorldSettingsTimer<
      import('../../componets/src/childspawner').ChildSpawnerTimerName
    >;
    lootdropper: LootDropper;
    workable: Workable<MonkeyBarrelInstance>;
    hauntable: Hauntable;
    inspectable: Inspectable;
  };
  /** inst.shake: the periodic rattle task. */
  shake?: EntityTask;
  /** inst.task: the delayed safetospawn task. */
  task?: EntityTask;
  /** TheWorld.state.isacidraining, watched by the source. */
  isacidraining?: ReadonlySignal<boolean>;
  world!: MonkeyBarrelWorld;
}

/** util.lua GetRandomWithVariance. */
function GetRandomWithVariance(base: number, variance: number): number {
  return base + (Math.random() * 2 - 1) * variance;
}

/** monkeybarrel.lua shake: a random rattle clip pushed into idle. */
function shake(inst: MonkeyBarrelInstance): void {
  inst.AnimState.PlayAnimation(Math.random() > 0.5 ? 'move1' : 'move2');
  inst.AnimState.PushAnimation('idle');
  // Not ported: SoundEmitter:PlaySound("dontstarve/creatures/monkey/barrel_rattle"), unmapped in src/sound.ts.
}

/** monkeybarrel.lua enqueueShake: replace the periodic rattle. */
function enqueueShake(inst: MonkeyBarrelInstance): void {
  inst.shake?.Cancel();
  inst.shake = inst.DoPeriodicTask(GetRandomWithVariance(CONFIG.shake.base, CONFIG.shake.variance), () => shake(inst));
}

/** monkeybarrel.lua onhammered: stop the rattle, drop the loot, collapse and remove. */
function onhammered(inst: MonkeyBarrelInstance): void {
  if (inst.shake !== undefined) {
    inst.shake.Cancel();
    inst.shake = undefined;
  }
  inst.components.lootdropper.DropLoot();
  // SpawnPrefab("collapse_small") and fx:SetMaterial("wood"): the collapse FX is not registered in the project.
  inst.world.spawnPrefab?.('collapse_small', new Vector3(inst.position.x, 0, inst.position.z));
  inst.remove();
}

/** monkeybarrel.lua onhit: release the children, play the hit, and rattle. */
function onhit(inst: MonkeyBarrelInstance): void {
  inst.components.childspawner?.ReleaseAllChildren();
  inst.AnimState.PlayAnimation('hit');
  inst.AnimState.PushAnimation('idle', false);
  enqueueShake(inst);
}

/** monkeybarrel.lua pushsafetospawn. */
function pushsafetospawn(inst: MonkeyBarrelInstance): void {
  inst.task = undefined;
  inst.PushEvent('safetospawn');
}

/** monkeybarrel.lua ReturnChildren: send every outside child home and wait before allowing spawns. */
function ReturnChildren(inst: MonkeyBarrelInstance): void {
  for (const child of inst.components.childspawner?.childrenoutside ?? []) {
    child.components.homeseeker?.GoHome();
    child.PushEvent?.('gohome');
  }
  if (inst.task === undefined) {
    inst.task = inst.DoTaskInTime(
      CONFIG.dangerDelay.min + Math.random() * (CONFIG.dangerDelay.max - CONFIG.dangerDelay.min),
      () => pushsafetospawn(inst),
    );
  }
}

/** monkeybarrel.lua OnIgniteFn: the shake loop and all children released. */
function OnIgniteFn(inst: MonkeyBarrelInstance): void {
  inst.AnimState.PlayAnimation('shake', true);
  if (inst.shake !== undefined) {
    inst.shake.Cancel();
    inst.shake = undefined;
  }
  inst.components.childspawner?.ReleaseAllChildren();
}

/** monkeybarrel.lua ongohome: a returning child drops what it carries. */
function ongohome(_inst: MonkeyBarrelInstance, child: MonkeyChild): void {
  child.components.inventory?.DropEverything(false, false);
}

/** monkeybarrel.lua onsafetospawn: acid rain keeps the barrel waiting; otherwise spawning resumes. */
function onsafetospawn(inst: MonkeyBarrelInstance): void {
  if (inst.isacidraining?.get()) {
    if (inst.task !== undefined) {
      inst.task.Cancel();
      inst.task = undefined;
    }
    inst.task = inst.DoTaskInTime(
      CONFIG.dangerDelay.min + Math.random() * (CONFIG.dangerDelay.max - CONFIG.dangerDelay.min),
      () => pushsafetospawn(inst),
    );
  } else if (inst.components.childspawner !== undefined) {
    inst.components.childspawner.StartSpawning();
  }
}

/** monkeybarrel.lua onacidrainresponse: recheck before pushing the danger. */
function onacidrainresponse(inst: MonkeyBarrelInstance): void {
  if (inst.isacidraining?.get()) {
    inst.PushEvent('monkeydanger');
  }
}

/** monkeybarrel.lua ondanger: stop spawning and call the children home. */
function ondanger(inst: MonkeyBarrelInstance): void {
  if (inst.components.childspawner !== undefined) {
    inst.components.childspawner.StopSpawning();
    ReturnChildren(inst);
  }
}

/** The `isacidraining` watcher's callback: respond a few seconds later. */
function OnIsAcidRaining(inst: MonkeyBarrelInstance): void {
  inst.DoTaskInTime(CONFIG.acidResponseDelay.base + CONFIG.acidResponseDelay.span * Math.random(), () =>
    onacidrainresponse(inst),
  );
}

/** monkeybarrel.lua OnHaunt: a chance to release the children against a nearby target. */
function OnHaunt(inst: MonkeyBarrelInstance): boolean {
  const spawner = inst.components.childspawner;
  if (spawner === undefined || !spawner.CanSpawn() || Math.random() > CONFIG.hauntable.chanceHalf) {
    return false;
  }
  const [target] = inst.TheSim.FindEntities(
    inst.position,
    dstUnitsToWorld(25),
    ['_combat'],
    ['playerghost', 'INLIMBO'],
    ['character', 'monster'],
  );
  if (target !== undefined) {
    onhit(inst);
    return true;
  }
  return false;
}

/** monkeybarrel.lua OnPreLoad: an old save carries the spawner's timers in its spawner record. */
function OnPreLoad(inst: MonkeyBarrelInstance, data: EntityPersistData): void {
  WorldSettings_ChildSpawner_PreLoad(inst, data, CONFIG.childspawner.spawnPeriod, CONFIG.childspawner.regenPeriod);
}

/** monkeybarrel.lua fn. */
function fn(world: MonkeyBarrelWorld): MonkeyBarrelInstance {
  const inst = new MonkeyBarrelInstance(
    MONKEYBARREL_ID,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true }),
  );
  // MakeObstaclePhysics(inst, 1) is the definition's physics: it adds the blocker tag and the capsule.
  inst.world = world;
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  inst.addTag('cavedweller');

  const Spawner: new (
    home: MonkeyBarrelInstance,
    scheduler: GameTimeScheduler,
  ) => ChildSpawner<MonkeyBarrelInstance, MonkeyChild> = ChildSpawner;
  const childspawner = addComponent(inst, 'childspawner', Spawner, world.scheduler);
  childspawner.SetRegenPeriod(CONFIG.childspawner.regenPeriod);
  childspawner.SetSpawnPeriod(CONFIG.childspawner.spawnPeriod);
  const maxChildren: number = CONFIG.childspawner.maxChildren;
  if (maxChildren === 0) {
    childspawner.SetMaxChildren(0);
  } else {
    childspawner.SetMaxChildren(
      CONFIG.childspawner.minChildren +
        Math.floor(Math.random() * (CONFIG.childspawner.maxChildren - CONFIG.childspawner.minChildren + 1)),
    );
  }
  const enabled: boolean = CONFIG.childspawner.enabled;
  WorldSettings_ChildSpawner_SpawnPeriod(inst, CONFIG.childspawner.spawnPeriod, enabled);
  WorldSettings_ChildSpawner_RegenPeriod(inst, CONFIG.childspawner.regenPeriod, enabled);
  if (!enabled) {
    childspawner.childreninside = 0;
  }
  childspawner.StartRegen();
  childspawner.childname = CONFIG.childspawner.childname;
  childspawner.StartSpawning();
  childspawner.ongohome = child => ongohome(inst, child);
  // childspawner:SetSpawnedFn(shake): a spawned monkey rattles the barrel. The monkey prefab is not ported, so the
  // spawn function answers nothing.
  childspawner.ConfigureSpawning(() => undefined, CONFIG.childspawner.spawnPeriod);

  const lootdropper = addComponent(inst, 'lootdropper', LootDropper, groundLootSpawner(world));
  lootdropper.SetChanceLootTable(CONFIG.loot.table);

  const workable = addComponent(inst, 'workable', Workable<MonkeyBarrelInstance>);
  workable.SetWorkAction(CONFIG.workable.action);
  workable.SetWorkLeft(CONFIG.workable.workLeft);
  workable.SetOnFinishCallback(() => onhammered(inst));
  workable.SetOnWorkCallback(() => onhit(inst));

  inst.ListenForEvent('monkeydanger', () => ondanger(inst));
  // TheWorld.net's warnquake, which the source listens to as an entity source.
  world.worldEvents?.on('warnquake', () => ondanger(inst));
  const acid = world.getWatchWorldContent?.(WorldContentKey.IsAcidRaining, stop => inst.onRemove(stop));
  inst.isacidraining = acid;
  if (acid !== undefined) {
    let previous = acid.value;
    inst.onRemove(
      createEffect(() => {
        const raining = acid.get();
        if (raining !== previous) {
          previous = raining;
          untrack(() => OnIsAcidRaining(inst));
        }
      }),
    );
  }
  inst.ListenForEvent('safetospawn', () => onsafetospawn(inst));

  addComponent(inst, 'inspectable', Inspectable);

  const burn = new BurnableBinding(
    inst,
    {
      propagator: CONFIG.propagator,
      burnTime: CONFIG.burnable.burnTime,
      fxLevel: CONFIG.burnable.fxLevel,
      onIgnite: () => DefaultBurnFn(inst),
      onExtinguish: () => DefaultExtinguishFn(inst),
      onBurnt: () => DefaultBurntFn(inst, world),
    },
    world,
  );
  inst.onRemove(() => burn.dispose());
  inst.ListenForEvent('onignite', () => OnIgniteFn(inst));

  const hauntable = addComponent(inst, 'hauntable', Hauntable, world.scheduler);
  hauntable.SetHauntValue(CONFIG.hauntable.hauntValue);
  hauntable.SetOnHauntFn(() => OnHaunt(inst));

  enqueueShake(inst);

  inst.OnPreLoad = OnPreLoad;
  return inst;
}

/** The monkeybarrel Prefab monkeybarrel.lua returns. */
export function monkeybarrelPrefabs(
  world: MonkeyBarrelWorld,
): Readonly<Record<typeof MONKEYBARREL_ID, PrefabEntityDefinition<MonkeyBarrelInstance>>> {
  return {
    [MONKEYBARREL_ID]: {
      fn: () => fn(world),
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
      physics: { make: MakeObstaclePhysics, radius: CONFIG.physics.radius },
      minimapIcon: CONFIG.minimapIcon,
    },
  };
}

export const monkeybarrelRegistration = {
  create: monkeybarrelPrefabs,
  families: { monkeybarrels: definePrefabIds([MONKEYBARREL_ID], true) },
};
