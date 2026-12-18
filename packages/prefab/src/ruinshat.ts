import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { createSignal, readonlySignal, type EquipmentOwner } from '@dontstarve-web/signals';
import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { Armor } from '../../componets/src/armor';
import { ShadowLevel } from '../../componets/src/shadowlevel';
import { addComponent } from './components';
import { wornOwner } from './equipmentVisual';
import { createArchiveEntity, PrefabInstance, type EntityTask } from './prefabInstance';
import { MakeHauntableLaunch } from './standardcomponents';
import { TILE_SIZE } from './tile';
import { RUINSHAT_CONFIG, type RuinsHatAttackedData } from './generated/ruinshat.schema';

export const RUINSHAT_ID = 'ruinshat';

/** The sempre-active signal of an effect that its own removal detaches; fire's and the nightmare light's alike. */
const ALWAYS_ACTIVE = readonlySignal(createSignal(true));

/** forcefieldfx.lua 7: local MAX_LIGHT_FRAME = 6. */
const MAX_LIGHT_FRAME = 6;

/**
 * forcefieldfx.lua's fields: the netvars and the task. `_lightowner` and `_key` are where its light is declared and
 * drawn, the wearer and the slot of its sprite, as entity:SetParent and AddChild attach it.
 */
export class ForcefieldFxEntity extends PrefabInstance {
  _lightframe = 0;
  _islighton = true;
  _lighttask?: EntityTask;
  _removetask?: EntityTask;
  _lightowner?: PrefabInstance;
  _key = '';
}

/**
 * prefabs/hats.lua's ruins hat (Lua 426-554): the ancient crown's armor, its shadow level and the forcefield it rolls
 * for when its wearer is attacked. The shared hat art, layers and skin table are hats.ts's; this file is the ruins
 * callbacks only. The hat is a Prefab("ruinshat") of hats.lua, without a stategraph or brain.
 */
export class RuinsHatEntity extends ItemEntity {
  /** inst._fx, inst._task and inst._owner: the forcefield, its timer and the wearer. */
  _fx?: ForcefieldFxEntity;
  _task?: EntityTask;
  _owner?: EquipmentOwner;
  /** inst.procfn, inst.onattach and inst.ondetach, assigned in fns.ruins. */
  procfn?: (owner: EquipmentOwner, data: RuinsHatAttackedData | undefined) => void;
  onattach?: (owner: EquipmentOwner) => void;
  ondetach?: () => void;
  /** The listener handles: RemoveEventCallback's stops for the attacked, onremove and armordamaged events. */
  _stopattacked?: () => void;
  _stopownerremove?: () => void;
  _stoparmordamaged?: () => void;
}
registerItemEntityClass(RUINSHAT_ID, (...item) => new RuinsHatEntity(...item));

/** The hat's own inst, which the inventory constructs for every ruinshat. */
function ruinsHatEntity(entity: ItemEntity): RuinsHatEntity {
  if (!(entity instanceof RuinsHatEntity)) {
    throw new Error(`${entity.prefab} is not a ruinshat entity`);
  }
  return entity;
}

/** hats.lua 426-429: ruinshat_fxanim. */
export function ruinshat_fxanim(inst: RuinsHatEntity): void {
  inst._fx?.sprite.playOnce(RUINSHAT_CONFIG.forcefield.clips.hit);
  inst._fx?.sprite.pushAnimation(RUINSHAT_CONFIG.forcefield.clips.idle);
}

/** hats.lua 431-433: ruinshat_oncooldown. */
export function ruinshat_oncooldown(inst: RuinsHatEntity): void {
  inst._task = undefined;
}

/** hats.lua 435-452: ruinshat_unproc. */
export function ruinshat_unproc(inst: RuinsHatEntity): void {
  if (!inst.hasTag('forcefield')) {
    return;
  }
  inst.removeTag('forcefield');
  if (inst._fx !== undefined) {
    kill_fx(inst._fx);
    inst._fx = undefined;
  }
  inst._stoparmordamaged?.();
  inst._stoparmordamaged = undefined;
  const armor = inst.components.armor;
  armor?.SetAbsorption(RUINSHAT_CONFIG.armor.absorption);
  if (armor) {
    armor.ontakedamage = undefined;
  }
  inst._task?.Cancel();
  if (inst.worldServices?.scheduler) {
    inst._task = inst.DoTaskInTime(RUINSHAT_CONFIG.proc.cooldown, ruinshat_oncooldown);
  }
}

/** hats.lua 454-475: ruinshat_proc. */
export function ruinshat_proc(inst: RuinsHatEntity, owner: EquipmentOwner): void {
  inst.addTag('forcefield');
  if (inst._fx !== undefined) {
    kill_fx(inst._fx);
  }
  const worn = wornOwner(owner);
  // An owner that draws no equipment has no sprite or light parent for the child fx; the armor effects still run.
  inst._fx = worn ? SpawnForcefieldFx(worn.presentation.lightParent, worn.presentation.hats.sprites) : undefined;
  inst._stoparmordamaged = inst._fx ? inst.ListenForEvent('armordamaged', ruinshat_fxanim) : undefined;

  const armor = inst.components.armor;
  if (!armor) {
    throw new Error('The ruins hat has no armor');
  }
  armor.SetAbsorption(RUINSHAT_CONFIG.proc.absorption);
  armor.ontakedamage = (_inst, damage) => {
    const sanity = owner.components?.sanity;
    if (sanity) {
      sanity.DoDelta?.(-damage * RUINSHAT_CONFIG.proc.sanityPerDamage, false);
    }
  };
  inst._task?.Cancel();
  if (inst.worldServices?.scheduler) {
    inst._task = inst.DoTaskInTime(RUINSHAT_CONFIG.proc.duration, ruinshat_unproc);
  }
}

/** hats.lua 477-483: tryproc. TryLuckRoll is the plain chance: the project has no luck stat. */
export function tryproc(inst: RuinsHatEntity, owner: EquipmentOwner, data: RuinsHatAttackedData | undefined): void {
  if (inst._task === undefined && !data?.redirected && Math.random() <= RUINSHAT_CONFIG.proc.chance) {
    ruinshat_proc(inst, owner);
  }
}

/** hats.lua 485-488: ruins_onunequip, after the shared hat art's unequip. */
export function ruins_onunequip(inst: RuinsHatEntity): void {
  inst.ondetach?.();
}

/** hats.lua 490-493: ruins_onequip, after the shared opentop art. */
export function ruins_onequip(inst: RuinsHatEntity, owner: EquipmentOwner): void {
  inst.onattach?.(owner);
}

/** hats.lua 495-502: ruins_custom_init's tags. */
export function ruins_custom_init(inst: RuinsHatEntity): void {
  for (const tag of RUINSHAT_CONFIG.tags) {
    inst.addTag(tag);
  }
}

/** hats.lua 504-509: ruins_onremove. */
export function ruins_onremove(inst: RuinsHatEntity): void {
  if (inst._fx !== undefined) {
    kill_fx(inst._fx);
    inst._fx = undefined;
  }
}

/** forcefieldfx.lua 9-27: OnUpdateLight. */
export function OnUpdateLight(inst: ForcefieldFxEntity, dframes: number): void {
  let done: boolean;
  if (inst._islighton) {
    const frame = inst._lightframe + dframes;
    done = frame >= MAX_LIGHT_FRAME;
    inst._lightframe = done ? MAX_LIGHT_FRAME : frame;
  } else {
    const frame = inst._lightframe - dframes;
    done = frame <= 0;
    inst._lightframe = done ? 0 : frame;
  }
  SetLight(inst);
  if (done) {
    inst._lighttask?.Cancel();
    inst._lighttask = undefined;
  }
}

/** forcefieldfx.lua 29-34: OnLightDirty. */
export function OnLightDirty(inst: ForcefieldFxEntity): void {
  if (inst._lighttask === undefined && inst.worldServices?.scheduler) {
    inst._lighttask = inst.DoPeriodicTask(RUINSHAT_CONFIG.forcefield.updatePeriod, () => OnUpdateLight(inst, 1));
  }
  OnUpdateLight(inst, 0);
}

/** inst.Light:SetRadius(3 * frame / MAX_LIGHT_FRAME) with the fn's intensity, falloff and colour. */
function SetLight(inst: ForcefieldFxEntity): void {
  const { light } = RUINSHAT_CONFIG.forcefield;
  inst.light.set({
    radius: ((light.maxRadius * inst._lightframe) / MAX_LIGHT_FRAME) * (TILE_SIZE / 4),
    intensity: light.intensity,
    falloff: light.falloff,
    colour: light.colour,
  });
  inst._lightowner?.light.declare(inst._key, inst.light.json);
}

/** forcefieldfx.lua 36-41: kill_fx. */
export function kill_fx(inst: ForcefieldFxEntity): void {
  inst.sprite.playOnce(RUINSHAT_CONFIG.forcefield.clips.close);
  inst._islighton = false;
  OnLightDirty(inst);
  if (inst.worldServices?.scheduler) {
    inst._removetask = inst.DoTaskInTime(RUINSHAT_CONFIG.forcefield.removeDelay, child => child.remove());
  } else {
    inst.remove();
  }
}

let nextForcefield = 0;

/**
 * forcefieldfx.lua fn: the FX child SpawnPrefab returns, drawn over its wearer's sprite, with its light declared on
 * the wearer and its opening loop playing.
 */
export function SpawnForcefieldFx(owner: PrefabInstance, sprites: SpriteResources): ForcefieldFxEntity {
  const config = RUINSHAT_CONFIG.forcefield;
  const key = `ruinshat-forcefield:${nextForcefield++}`;
  const source = sprites.archive(
    { animationArchive: config.archive, buildArchives: [config.archive], bank: config.bank },
    { dynamicParent: true, pickable: false },
  );
  const fx = new ForcefieldFxEntity(
    'forcefieldfx',
    new SpriteState({ name: config.clips.open, billboard: true }),
    undefined,
    owner.status,
  );
  const { display } = createArchiveEntity(
    'forcefieldfx',
    source,
    { name: config.clips.open, billboard: true, instance: fx },
    'forcefieldfx',
    instance => {
      instance.addTag('FX');
      instance.persists = false;
      instance.sprite.playOnce(config.clips.open);
      instance.sprite.pushAnimation(config.clips.idle, true);
    },
  );
  fx._key = key;
  fx._lightowner = owner;
  // Transform:SetPosition(0, 0.2, 0), a local offset on the wearer.
  fx.setPosition(config.offset[0], config.offset[1], config.offset[2]);
  if (owner.worldServices?.scheduler) {
    fx.BindScheduler(owner.worldServices.scheduler);
  }
  // Not ported (Lua forcefieldfx.lua 57): the "dontstarve/wilson/forcefield_LP" loop is not in the sound catalog.
  owner.AddChild(fx);
  owner.sprite.attachFx(key, { sprite: fx.sprite, display, active: ALWAYS_ACTIVE, sortLayer: 0 });
  fx.onRemove(() => {
    owner.sprite.detachFx(key);
    owner.light.declare(key, undefined);
    display.dispose();
    fx._lighttask?.Cancel();
    fx._removetask?.Cancel();
  });
  SetLight(fx);
  OnLightDirty(fx);
  return fx;
}

/**
 * hats.lua fns.ruins' master half: ruins_custom_init's tags, armor, shadowlevel, MakeHauntableLaunch, the three
 * callback fields and OnRemoveEntity = ruins_onremove. The inventory configures an inst again on equip and commit,
 * so components are added once.
 */
export function configureRuinsHatEntity(entity: ItemEntity): void {
  const inst = ruinsHatEntity(entity);
  ruins_custom_init(inst);
  if (!inst.components.armor) {
    const armor = addComponent(inst, 'armor', Armor);
    armor.InitCondition(RUINSHAT_CONFIG.armor.condition, RUINSHAT_CONFIG.armor.absorption);
  }
  if (!inst.components.shadowlevel) {
    addComponent(inst, 'shadowlevel', ShadowLevel).SetDefaultLevel(RUINSHAT_CONFIG.shadowLevel);
  }
  // MakeHauntableLaunch's cooldown runs on the world's scheduler, so an inst gets it once bound to a world.
  if (inst.worldServices?.scheduler && !inst.components.hauntable) {
    const { chance, speed, cooldown, value } = RUINSHAT_CONFIG.haunt;
    MakeHauntableLaunch(inst, chance, speed, cooldown, value);
  }
  inst.procfn = (owner, data) => tryproc(inst, owner, data);
  inst.onattach = owner => {
    if (inst._owner !== undefined) {
      inst._stopattacked?.();
      inst._stopownerremove?.();
    }
    inst._stopattacked = owner.ListenForEvent?.('attacked', (_inst, data) =>
      inst.procfn?.(owner, data as RuinsHatAttackedData | undefined),
    );
    inst._stopownerremove = owner.ListenForEvent?.('onremove', () => inst.ondetach?.());
    inst._owner = owner;
    inst._fx = undefined;
  };
  inst.ondetach = () => {
    ruinshat_unproc(inst);
    if (inst._owner !== undefined) {
      inst._stopattacked?.();
      inst._stopattacked = undefined;
      inst._stopownerremove?.();
      inst._stopownerremove = undefined;
      inst._owner = undefined;
      inst._fx = undefined;
    }
  };
  inst.OnRemoveEntity = () => ruins_onremove(inst);
}
