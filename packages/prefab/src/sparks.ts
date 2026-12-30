// Scaffold from prefabs/sparks.lua.
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { UpdateLooper } from '../../componets/src/updatelooper';
import { animationLengths } from './animationTimings';
import { addComponent, removeComponent } from './components';
import type { PrefabLocalLight } from './localLight';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEventPath } from './sound';
import type { SoundEmitter } from './soundEmitter';
import { SpawnPrefab } from './SpawnPrefab';

/** Lua 56-60. */
const LIGHT: PrefabLocalLight = {
  radius: dstUnitsToWorld(2),
  falloff: 1,
  intensity: 0.9,
  colour: [235 / 255, 121 / 255, 12 / 255],
};

/** The builds MakeSparks is called with, which name both their archive and the nameless entity StartFX makes. */
type SparksBuild = 'elec_hit_fx' | 'elec_immune_fx';

class ElecSparksInstance extends PrefabInstance {
  declare SoundEmitter: SoundEmitter;
  i = 0.9;
  sound?: boolean;
  sound_to_play?: SoundEventPath;
  killfx?: boolean;
  task?: EntityTask;
}

/** The networked proxy, which flashes its target and spawns the entity that is drawn. */
export class SparksInstance extends PrefabInstance {
  /** net_tinybyte "_rand": which of the three clips plays. */
  _rand = 0;
  target?: PrefabInstance;
  flash = 0;
  blink = 0;
  intensity = 0;
  /** Lua 169: inst.AlignToTarget, set in fn. */
  declare AlignToTarget: (target: PrefabInstance, attacker: PrefabInstance, flash?: boolean) => void;
}

/** Lua 1-18: `local function onupdate`. */
function onupdate(inst: ElecSparksInstance, dt: number): void {
  // Lua 2-6
  if (inst.sound) {
    inst.SoundEmitter.PlaySound(inst.sound_to_play ?? 'dontstarve/characters/wx78/spark');
    inst.sound = undefined;
    inst.sound_to_play = undefined;
  }

  // Lua 8-9
  inst.light.set({ ...LIGHT, intensity: inst.i });
  inst.i -= dt * 2;
  // Lua 10
  if (inst.i <= 0) {
    // Lua 11-16
    if (inst.killfx) {
      inst.remove();
    } else {
      inst.task!.Cancel();
      inst.task = undefined;
    }
  }
}

/** Lua 20-27: `local function OnAnimOver`. */
function OnAnimOver(inst: ElecSparksInstance): void {
  // Lua 21
  if (inst.task === undefined) {
    // Lua 22
    inst.remove();
  } else {
    // Lua 24-25
    inst.RemoveEventCallback('animover', OnAnimOver);
    inst.killfx = true;
  }
}

/** Lua 29-68: `local function StartFX`; the CreateEntity() in it is fxfn. */
function StartFX(proxy: SparksInstance, animindex: number, build: SparksBuild, sound?: SoundEventPath): void {
  // Lua 30, 49: SetFromProxy. Lua 44-47: nothing parents the electric hit sparks.
  const inst = SpawnPrefab(build, proxy.getPosition()) as ElecSparksInstance | undefined;
  if (inst === undefined) {
    return;
  }
  inst.setScale(proxy.scale.x, proxy.scale.y, proxy.scale.z);
  // Lua 53
  inst.AnimState.PlayAnimation(`sparks_${animindex}`);
  // Lua 64
  inst.sound_to_play = sound;
}

/** Lua 30-67: the entity StartFX creates, up to what depends on its proxy. */
function fxfn(build: SparksBuild): ElecSparksInstance {
  // Lua 30-42
  const inst = new ElecSparksInstance(build, new SpriteState({ name: 'sparks_1', billboard: true }));
  inst.addTag('FX');
  // Lua 34: SetCanSleep(false) is the definition's alwaysActive.
  inst.persists = false;
  inst.AddSoundEmitter();

  // Lua 51-52: the bank and build are the definition's assets.
  const playback = new AnimPlayback(animationLengths(`${build}.zip`), event => inst.PushEvent(event));
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  // Not ported (Lua 54): bloom is not rendered.
  //   inst.AnimState:SetBloomEffectHandle("shaders/anim.ksh")

  // Lua 56-60
  inst.light.set(LIGHT);

  // Lua 62-65
  const dt = 1 / 20;
  inst.sound = true;
  inst.task = inst.DoPeriodicTask(dt, () => onupdate(inst, dt));

  // Lua 67
  inst.ListenForEvent('animover', OnAnimOver);
  return inst;
}

/** Lua 70-78: `local function OnRemoveFlash`. */
function OnRemoveFlash(inst: SparksInstance): void {
  const target = inst.target!;
  // Lua 71
  if (target.components.colouradder === undefined && target.isValid()) {
    // Lua 72-76
    if (target.components.freezable !== undefined) {
      target.components.freezable.UpdateTint();
    } else {
      target.AnimState.SetAddColour(0, 0, 0, 0);
    }
  }
}

/** Lua 80-104: `local function OnUpdateFlash`. */
function OnUpdateFlash(inst: SparksInstance): void {
  const target = inst.target!;
  // Lua 81: every entity here has an AnimState.
  if (!target.isValid()) {
    // Lua 82-83
    inst.OnRemoveEntity = undefined;
    removeComponent(inst, 'updatelooper');
  } else if (inst.flash > 0.1) {
    // Lua 85-87
    inst.flash -= 0.08;
    inst.blink = inst.blink < 3 ? inst.blink + 1 : 0;
    const c = inst.flash * (inst.blink < 2 ? inst.intensity : inst.intensity * 0.25);
    // Lua 88-92
    if (target.components.colouradder !== undefined) {
      target.components.colouradder.PushColour(inst, c, c, c, 0);
    } else {
      target.AnimState.SetAddColour(c, c, c, 0);
    }
  } else {
    // Lua 94-100
    if (target.components.colouradder !== undefined) {
      target.components.colouradder.PopColour(inst);
    } else if (target.components.freezable !== undefined) {
      target.components.freezable.UpdateTint();
    } else {
      target.AnimState.SetAddColour(0, 0, 0, 0);
    }
    // Lua 101-102
    inst.OnRemoveEntity = undefined;
    removeComponent(inst, 'updatelooper');
  }
}

/** Lua 106-126: `local function AlignToTarget`. NOTE: attacker could be a projectile. */
function AlignToTarget(inst: SparksInstance, target: PrefabInstance, attacker: PrefabInstance, flash?: boolean): void {
  // Lua 108-111
  const { x, y, z } = target.getPosition();
  const { x: x1, z: z1 } = attacker.getPosition();
  const dx = x1 - x;
  const dz = z1 - z;
  const len = Math.sqrt(dx * dx + dz * dz);
  // Lua 112-113
  const r = len !== 0 ? (target.getPhysicsRadius(0) + dstUnitsToWorld(0.2)) / len : 0;
  inst.setPosition(x + dx * r, y + dstUnitsToWorld(1), z + dz * r);

  // Lua 115
  if (flash && inst.components.updatelooper === undefined) {
    // Lua 116-120
    inst.OnRemoveEntity = OnRemoveFlash as typeof inst.OnRemoveEntity;
    inst.target = target;
    inst.flash = 1;
    inst.blink = 0;
    inst.intensity = target.hasTag('largecreature') ? 0.1 : 0.2;

    // Lua 122-124
    addComponent(inst, 'updatelooper', UpdateLooper).AddOnUpdateFn(OnUpdateFlash);
    OnUpdateFlash(inst);
  }
}

/** Lua 128-175: `local function MakeSparks`: the prefab, and the entity it creates. */
function MakeSparks(
  name: string,
  build: SparksBuild,
  sound?: SoundEventPath,
): Record<string, PrefabEntityDefinition<PrefabInstance>> {
  // Lua 129-132: the proxy draws nothing; its assets load the art of the entity it creates.
  const archive = `${build}.zip`;
  const assets = { animationArchive: archive, buildArchives: [archive], bank: build };

  /** Lua 144-172: `local function fn`. */
  function fn(): SparksInstance {
    // Lua 145-148
    const inst = new SparksInstance(name, new SpriteState({ name: 'sparks_1', none: true, billboard: true }));
    // Lua 150
    inst.addTag('FX');

    // Lua 152
    inst.setScale(2, 2, 2);
    // Not ported (Lua 158-162): single simulation.

    // Lua 164-165
    inst.persists = false;
    inst.DoTaskInTime(1, inst => inst.remove());

    // Lua 167, and OnRandDirty (Lua 134-142), which the net variable's change runs.
    inst._rand = 1 + Math.floor(Math.random() * 3);
    // Lua 140: --Delay one frame in case we are about to be removed
    inst.DoTaskInTime(0, inst => StartFX(inst, inst._rand, build, sound));

    // Lua 169
    inst.AlignToTarget = (target, attacker, flash) => AlignToTarget(inst, target, attacker, flash);

    // Lua 171
    return inst;
  }

  // Lua 174
  return {
    [name]: { fn, assets, targetable: false, alwaysActive: true, loadsWithDependents: true },
    [build]: { fn: () => fxfn(build), assets, targetable: false, alwaysActive: true },
  };
}

/** Lua 177-179. */
export function sparksPrefabs(): Record<string, PrefabEntityDefinition<PrefabInstance>> {
  return {
    // Not ported (Lua 177): no ported prefab spawns "sparks".
    //   MakeSparks("sparks", "sparks")
    ...MakeSparks('electrichitsparks', 'elec_hit_fx'),
    ...MakeSparks(
      'electrichitsparks_electricimmune',
      'elec_immune_fx',
      'dontstarve/common/together/electricity/electrocute_immune',
    ),
  };
}
