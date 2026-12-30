// Scaffold from prefabs/electric_charged_fx.lua.
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { UpdateLooper } from '../../componets/src/updatelooper';
import { animationLengths } from './animationTimings';
import { addComponent, removeComponent } from './components';
import type { PrefabLocalLight } from './localLight';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { SpawnPrefab } from './SpawnPrefab';

export const ELECTRIC_CHARGED_FX_ID = 'electricchargedfx';
/** The nameless entity StartFX makes, after its bank and build. */
export const ELEC_CHARGED_FX_ID = 'elec_charged_fx';
const ARCHIVE = 'elec_charged_fx.zip';
const CLIP = 'discharged';

/** Lua 59-63. */
const LIGHT: PrefabLocalLight = {
  radius: dstUnitsToWorld(2),
  falloff: 1,
  intensity: 0.9,
  colour: [235 / 255, 121 / 255, 12 / 255],
};

class ElecChargedFxInstance extends PrefabInstance {
  declare SoundEmitter: SoundEmitter;
  i = 0.9;
  sound?: boolean;
  killfx?: boolean;
  task?: EntityTask;
}

/** The networked proxy, which flashes its target and spawns the entity that is drawn. */
export class ElectricChargedFxInstance extends PrefabInstance {
  target?: PrefabInstance;
  flash = 0;
  blink = 0;
  /** Lua 144: inst.SetTarget, set in fn. */
  declare SetTarget: (target: PrefabInstance) => void;
}

/** Lua 6-22: `local function onupdate`. */
function onupdate(inst: ElecChargedFxInstance, dt: number): void {
  // Lua 7-10
  if (inst.sound) {
    inst.SoundEmitter.PlaySound('dontstarve/characters/wx78/spark');
    inst.sound = undefined;
  }

  // Lua 12-13
  inst.light.set({ ...LIGHT, intensity: inst.i });
  inst.i -= dt * 2;
  // Lua 14
  if (inst.i <= 0) {
    // Lua 15-20
    if (inst.killfx) {
      inst.remove();
    } else {
      inst.task!.Cancel();
      inst.task = undefined;
    }
  }
}

/** Lua 24-31: `local function OnAnimOver`. */
function OnAnimOver(inst: ElecChargedFxInstance): void {
  // Lua 25
  if (inst.task === undefined) {
    // Lua 26
    inst.remove();
  } else {
    // Lua 28-29
    inst.RemoveEventCallback('animover', OnAnimOver);
    inst.killfx = true;
  }
}

/** Lua 33-71: `local function StartFX`; the CreateEntity() in it is fxfn. */
function StartFX(proxy: ElectricChargedFxInstance): void {
  // Lua 48, 52: SetFromProxy; the proxy is at its parent's origin.
  const parent = proxy.entityParent;
  const inst = SpawnPrefab(ELEC_CHARGED_FX_ID, (parent ?? proxy).getPosition());
  // Lua 49-51
  if (inst !== undefined && parent !== undefined) {
    inst.entityParent = parent;
    // The engine moves a child with its parent; entityParent does not.
    addComponent(inst, 'updatelooper', UpdateLooper).AddPostUpdateFn(() => inst.copyPosition(parent.getPosition()));
  }
}

/** Lua 34-70: the entity StartFX creates, up to what depends on its proxy. */
function fxfn(): ElecChargedFxInstance {
  // Lua 34-46
  const inst = new ElecChargedFxInstance(ELEC_CHARGED_FX_ID, new SpriteState({ name: CLIP, billboard: true }));
  inst.addTag('FX');
  // Lua 38: SetCanSleep(false) is the definition's alwaysActive.
  inst.persists = false;
  inst.AddSoundEmitter();

  // Lua 54-56: the bank and build are electricChargedFxPrefabs' below.
  const playback = new AnimPlayback(animationLengths(ARCHIVE), event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  inst.AnimState.PlayAnimation(CLIP);
  // Not ported (Lua 57): bloom is not rendered.
  //   inst.AnimState:SetBloomEffectHandle("shaders/anim.ksh")

  // Lua 59-63
  inst.light.set(LIGHT);

  // Lua 65-68
  const dt = 1 / 20;
  inst.sound = true;
  inst.task = inst.DoPeriodicTask(dt, () => onupdate(inst, dt));

  // Lua 70
  inst.ListenForEvent('animover', OnAnimOver);
  return inst;
}

/** Lua 73-81: `local function OnRemoveFlash`. */
function OnRemoveFlash(inst: ElectricChargedFxInstance): void {
  const target = inst.target!;
  // Lua 74
  if (target.components.colouradder === undefined && target.isValid()) {
    // Lua 75-79
    if (target.components.freezable !== undefined) {
      target.components.freezable.UpdateTint();
    } else {
      target.AnimState.SetAddColour(0, 0, 0, 0);
    }
  }
}

/** Lua 83-107: `local function OnUpdateFlash`. */
function OnUpdateFlash(inst: ElectricChargedFxInstance): void {
  const target = inst.target!;
  // Lua 84
  if (!target.isValid()) {
    // Lua 85-86
    inst.OnRemoveEntity = undefined;
    removeComponent(inst, 'updatelooper');
  } else if (inst.flash > 0.1) {
    // Lua 88-90
    inst.flash -= 0.07;
    inst.blink = inst.blink < 3 ? inst.blink + 1 : 0;
    const c = inst.blink < 2 ? inst.flash * 0.25 : 0;
    // Lua 91-95
    if (target.components.colouradder !== undefined) {
      target.components.colouradder.PushColour(inst, c, c, c, 0);
    } else {
      target.AnimState.SetAddColour(c, c, c, 0);
    }
  } else {
    // Lua 97-103
    if (target.components.colouradder !== undefined) {
      target.components.colouradder.PopColour(inst);
    } else if (target.components.freezable !== undefined) {
      target.components.freezable.UpdateTint();
    } else {
      target.AnimState.SetAddColour(0, 0, 0, 0);
    }
    // Lua 104-105
    inst.OnRemoveEntity = undefined;
    removeComponent(inst, 'updatelooper');
  }
}

/** Lua 109-122: `local function SetTarget`. */
function SetTarget(inst: ElectricChargedFxInstance, target: PrefabInstance): void {
  // Lua 110
  inst.entityParent = target;

  // Lua 112
  if (inst.components.updatelooper === undefined) {
    // Lua 113-116
    inst.OnRemoveEntity = OnRemoveFlash as typeof inst.OnRemoveEntity;
    inst.target = target;
    inst.flash = 1;
    inst.blink = 0;

    // Lua 118-120
    addComponent(inst, 'updatelooper', UpdateLooper).AddOnUpdateFn(OnUpdateFlash);
    OnUpdateFlash(inst);
  }
}

/** Lua 124-147: `local function fn`. */
function fn(): ElectricChargedFxInstance {
  // Lua 125-128
  const inst = new ElectricChargedFxInstance(
    ELECTRIC_CHARGED_FX_ID,
    new SpriteState({ name: CLIP, none: true, billboard: true }),
  );
  // Lua 130
  inst.addTag('FX');

  // Lua 133: --Delay one frame in case we are about to be removed
  inst.DoTaskInTime(0, StartFX);
  // Not ported (Lua 135-139): single simulation.

  // Lua 141-142
  inst.persists = false;
  inst.DoTaskInTime(1, inst => inst.remove());

  // Lua 144
  inst.SetTarget = target => SetTarget(inst, target);

  // Lua 146
  return inst;
}

/** Lua 149: Prefab("electricchargedfx", fn, assets), and the entity it creates. */
export function electricChargedFxPrefabs(): Record<string, PrefabEntityDefinition<PrefabInstance>> {
  // The proxy draws nothing; its assets load the art of the entity it creates.
  const assets = { animationArchive: ARCHIVE, buildArchives: [ARCHIVE], bank: 'elec_charged_fx' };
  return {
    [ELECTRIC_CHARGED_FX_ID]: { fn, assets, targetable: false, alwaysActive: true, loadsWithDependents: true },
    [ELEC_CHARGED_FX_ID]: { fn: fxfn, assets, targetable: false, alwaysActive: true },
  };
}
