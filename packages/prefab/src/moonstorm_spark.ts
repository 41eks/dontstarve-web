import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { ItemEntity } from '@dontstarve-web/inventory';
import { createSignal, readonlySignal } from '@dontstarve-web/signals';
import { addComponent, removeComponent } from './components';
import { IsEntityElectricImmune } from '../../componets/src/componentutil';
import { ElectricAttacks } from '../../componets/src/electricattacks';
import { LocoMotor } from '../../componets/src/locomotor';
import { Perishable } from '../../componets/src/perishable';
import { Workable } from '../../componets/src/workable';
import { SporeStateGraph, type SporeStateInst } from '../../stategraphs/src/SGspore';
import { MOONSTORM_SPARK_CONFIG as CONFIG } from './generated/moonstorm_spark.schema';
import type { ItemPrefabWorld } from './groundPrefab';
import type { ItemPrefabDefinition } from './groundItems';
import type { PrefabLocalLight } from './localLight';
import { definePrefabIds } from './prefabRegistration';
import type { EntityTask, PrefabEntityDefinition } from './prefabInstance';
import { TheSim } from './TheSim';

export const MOONSTORM_SPARK_ID = CONFIG.prefab;
export const MOONSTORM_SPARK_ARCHIVE = CONFIG.archive;
const { clips } = CONFIG;
const SPARK_MUST_TAGS = ['_combat'];
const SPARK_CANT_TAGS = [
  'playerghost',
  'INLIMBO',
  'flight',
  'invisible',
  'notarget',
  'noattack',
  'moonstorm_static',
  'wall',
  'structure',
];
const CHARGE_MUST_TAGS = ['moonsparkchargeable'];

/** moonstorm_spark.lua's Light values, with the source radius converted to scene units. */
export const MOONSTORM_SPARK_LIGHT: PrefabLocalLight = {
  radius: dstUnitsToWorld(CONFIG.light.radius),
  intensity: CONFIG.light.intensity,
  falloff: CONFIG.light.falloff,
  colour: CONFIG.light.colour,
};

/** The light at another source radius, as dospark's blink widens and narrows it. */
function lightAt(radius: number): PrefabLocalLight {
  return { ...MOONSTORM_SPARK_LIGHT, radius: dstUnitsToWorld(radius) };
}

/** The item world plus the shared perish clock the spark's perishable reads. */
export interface MoonstormSparkWorld extends ItemPrefabWorld {
  perishClock?: import('@dontstarve-web/signals').PerishClock;
}

/** moonstorm_spark.lua fn: the flying spark, in the narrowed floating / discharge / disappearance scope. */
export class MoonstormSparkInstance extends ItemEntity implements SporeStateInst {
  declare readonly components: ItemEntity['components'] & {
    workable: Workable<MoonstormSparkInstance>;
    perishable: Perishable;
    electricattacks: ElectricAttacks;
    locomotor: LocoMotor;
  };
  /** inst.sparktask: the pending discharge task, cancelled while held or asleep. */
  sparktask?: EntityTask;
  /** SGspore: the graph the prefab sets. */
  declare sg?: ReturnType<typeof SporeStateGraph>;
  /** The logical animation playback whose animover events reach the graph. */
  declare animstate: AnimPlayback;
  declare readonly SoundEmitter: import('./soundEmitter').SoundEmitter;
  declare readonly DynamicShadow: import('./dynamicShadow').DynamicShadow;
}

/** moonstorm_spark.lua dospark2: after the blast the light narrows back. */
function dospark2(inst: MoonstormSparkInstance): void {
  inst.light.set(lightAt(1.5));
}

/** The wet multiplier of the blast: no entity keeps wetness here, so every target counts as dry. */
const GetWetMultiplier = (_target: unknown): number => 1;

/**
 * moonstorm_spark.lua dospark1: the light widens, every combatable creature in 4 units is shocked (electrically,
 * unless immune or insulated), every chargeable receiver is charged, and the next discharge is scheduled.
 */
function dospark1(inst: MoonstormSparkInstance, spark: (inst: MoonstormSparkInstance) => void): void {
  inst.light.set(lightAt(2));
  for (const target of TheSim.FindEntities(
    inst.position.x,
    inst.position.y,
    inst.position.z,
    dstUnitsToWorld(4),
    SPARK_MUST_TAGS,
    SPARK_CANT_TAGS,
  )) {
    const combat = target.components.combat;
    if (
      !target.hasTag('INLIMBO') &&
      !(target.components.health?.IsDead() ?? false) &&
      combat !== undefined &&
      combat.CanBeAttacked()
    ) {
      const damage_mult = IsEntityElectricImmune(target as never)
        ? 1
        : CONFIG.electricDamageMultiplier + CONFIG.electricWetDamageMultiplier * GetWetMultiplier(target);
      combat.GetAttacked(inst, damage_mult * CONFIG.damage, undefined, 'electric');
      const hauntable = target.components.hauntable as
        | { panicable?: boolean; Panic(seconds: number): void }
        | undefined;
      if (hauntable?.panicable) {
        hauntable.Panic(2);
      }
    }
  }
  for (const target of TheSim.FindEntities(
    inst.position.x,
    inst.position.y,
    inst.position.z,
    dstUnitsToWorld(4),
    CHARGE_MUST_TAGS,
  )) {
    const chargeable = (target.components as { moonsparkchargeable?: { DoSpark(inst: unknown): void } })
      .moonsparkchargeable;
    chargeable?.DoSpark(inst);
  }
  inst.DoTaskInTime(0.5, () => dospark2(inst));
  inst.sparktask = inst.DoTaskInTime(
    CONFIG.timing.sparkDelay.base + Math.random() * CONFIG.timing.sparkDelay.variance,
    () => spark(inst),
  );
}

/**
 * moonstorm_spark.lua dospark: spawn the shock fx (not ported) and run the blast 5 frames later. The Lua prints a
 * debug stack when the spark is in limbo; there is no console output here.
 */
function dospark(inst: MoonstormSparkInstance): void {
  // Not ported: inst:SpawnChild("moonstorm_spark_shock_fx") - the shock fx prefab is not ported.
  inst.sparktask = inst.DoTaskInTime(CONFIG.timing.blastInterval, () => dospark1(inst, dospark));
}

/**
 * moonstorm_spark.lua depleted: a spark off the map disappears at once; otherwise it becomes unworkable, pushes death
 * for the SG and removes itself after 3 seconds.
 */
function depleted(inst: MoonstormSparkInstance): void {
  if (inst.inlimbo) {
    inst.remove();
  } else {
    inst.components.workable.SetWorkable(false);
    inst.PushEvent('death');
    inst.persists = false;
    inst.DoTaskInTime(3, () => inst.remove());
  }
}

/**
 * moonstorm_spark.lua fn, narrowed to the floating, discharge and disappearing branches: the art, light, flying
 * physics, tags, the spark task, the perishable that depletes it, and the electric source. Not ported here: the
 * inventory item's pickup / drop callbacks, the NET workable, the brain and its follow behaviour, the hauntable, the
 * inspectable, the scrapbook fields, and the moonstorm manager.
 */
function fn(world: MoonstormSparkWorld): MoonstormSparkInstance {
  const inst = world.newItem(MOONSTORM_SPARK_ID, (...item) => new MoonstormSparkInstance(...item));
  inst.sprite.resetPresentation({ name: clips[CONFIG.initialClip].name });
  inst.animstate = new AnimPlayback(new Map(Object.entries(CONFIG.clipSeconds)), event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.AnimState.PlayAnimation(clips[CONFIG.initialClip].name, CONFIG.initialLoop);
  inst.AddSoundEmitter();
  // Lua 160, 171, 179
  const shadow = inst.AddDynamicShadow();
  shadow.Enable(false);
  shadow.SetSize(0.8, 0.5);
  inst.light.set(MOONSTORM_SPARK_LIGHT);
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {});
  locomotor.walkspeed = dstUnitsToWorld(CONFIG.walkSpeed);

  // The NET workable only feeds depleted's SetWorkable(false); its finish callback (onworked, the pickup branch) is
  // not ported in this scope.
  const workable = addComponent(inst, 'workable', Workable<MoonstormSparkInstance>);
  workable.SetWorkAction('NET');
  workable.SetWorkLeft(CONFIG.workable.workLeft);

  const wet = createSignal(false);
  const perishable = addComponent(
    inst,
    'perishable',
    Perishable,
    readonlySignal(wet),
    world.perishClock === undefined ? undefined : { perishClock: world.perishClock },
  );
  perishable.SetPerishTime(CONFIG.perish.time);
  perishable.StartPerishing();
  // The component types its on-perish callback for any perishable inst; this closes over the spark's own.
  perishable.perishfn = () => depleted(inst);

  const electricattacks = addComponent(inst, 'electricattacks', ElectricAttacks, () =>
    removeComponent(inst, 'electricattacks'),
  );
  electricattacks.AddSource(inst);

  inst.SetStateGraph(entity => SporeStateGraph(entity));
  inst.sparktask = inst.DoTaskInTime(
    CONFIG.timing.sparkDelay.base + Math.random() * CONFIG.timing.sparkDelay.variance,
    () => dospark(inst),
  );
  return inst;
}

/** The moonstorm spark Prefab moonstorm_spark.lua returns. */
export function moonstormSparkPrefabs(world: MoonstormSparkWorld): Record<string, ItemPrefabDefinition> {
  return {
    [MOONSTORM_SPARK_ID]: {
      fn: () => fn(world),
      assets: { animationArchive: CONFIG.archive, buildArchives: [CONFIG.archive], bank: CONFIG.bank },
    },
  };
}

export const moonstormSparkRegistration = {
  create: moonstormSparkPrefabs,
  families: { moonstormSparks: definePrefabIds([MOONSTORM_SPARK_ID], true) },
};

export type { PrefabEntityDefinition };
