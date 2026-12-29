import type { UpdatingComponent } from './update';
import { addComponent } from './components';
import { createEffect, createSignal, watchSignal } from '@dontstarve-web/signals';
import type { ArchiveSpriteSource } from '@dontstarve-web/display';
import type { BurnFX } from '../../componets/src/burnable';
import { Heater } from '../../componets/src/heater';
import { FireFX, type FireFXInst, type FireFXLevel, type FireFXLight } from '../../componets/src/firefx';
import { spawnLightEntity } from './localLight';
import { FireInstance } from './fireInstance';
import { TheSim } from './TheSim';
import type { PrefabInstance, PrefabComponents } from './prefabInstance';
import { PlaySound, type SoundEventPath, type SoundHandle } from './sound';
import { TILE_SIZE } from './tile';

export const FIRE_ID = 'fire';
export const FIRE_ARCHIVE = 'fire.zip';
/** fire.lua SetBank("fire"), SetBuild("fire"). */
export const FIRE_ART = { animationArchive: FIRE_ARCHIVE, buildArchives: [FIRE_ARCHIVE], bank: 'fire' };
/**
 * Every level loops, so the shared batches draw them all; SetFinalOffset(FINALOFFSET_MAX) is the depth offset the
 * owner's effect declaration gives it, drawn in the offset batches. It stays attached to an owner that may move.
 */
export const FIRE_ART_OPTIONS = { instancedAnimations: 'all', dynamicParent: true } as const;

/** fire.lua 12: heats, by level. */
const HEATS: readonly number[] = [30, 70, 120, 180, 220, 240];
/** fire.lua 14-16: GetHeatFn. */
export function GetFireHeat(level: number | undefined): number {
  return HEATS[(level ?? 0) - 1] ?? 20;
}

/** fire.lua firelevels. Its controlled-burn clips and extinguishsoundtest are not ported. */
const FIRE_LEVELS: readonly FireFXLevel[] = [
  {
    anim: 'level1',
    sound: 'dontstarve/common/campfire',
    radius: 2,
    intensity: 0.75,
    falloff: 0.33,
    colour: [197 / 255, 197 / 255, 170 / 255],
    soundintensity: 0.1,
  },
  {
    anim: 'level2',
    sound: 'dontstarve/common/campfire',
    radius: 3,
    intensity: 0.8,
    falloff: 0.33,
    colour: [1, 1, 192 / 255],
    soundintensity: 0.3,
  },
  {
    anim: 'level3',
    sound: 'dontstarve/common/campfire',
    radius: 4,
    intensity: 0.8,
    falloff: 0.33,
    colour: [1, 1, 192 / 255],
    soundintensity: 0.6,
  },
  {
    anim: 'level4',
    sound: 'dontstarve/common/campfire',
    radius: 5,
    intensity: 0.9,
    falloff: 0.25,
    colour: [1, 190 / 255, 121 / 255],
    soundintensity: 1,
  },
  {
    anim: 'level4',
    sound: 'dontstarve/common/forestfire',
    radius: 6,
    intensity: 0.9,
    falloff: 0.2,
    colour: [1, 190 / 255, 121 / 255],
    soundintensity: 1,
  },
  {
    anim: 'level5',
    sound: 'dontstarve/common/forestfire',
    radius: 7,
    intensity: 0.9,
    falloff: 0.2,
    colour: [1, 190 / 255, 121 / 255],
    soundintensity: 1,
  },
];

// A child is shown for as long as it exists; its removal takes the declaration away.
const SHOWN = createSignal(true);
let nextId = 0;

/**
 * fire.lua, spawned by its owner's Burnable:SpawnFX. Every burnable here adds it without a follow symbol, so it is the
 * owner's child (AddChild) at the owner's origin and drawn after it; SetBloomEffectHandle has no renderer here.
 */
export class Fire implements BurnFX, FireFXInst {
  readonly instance: FireInstance;
  /** The fx is the inst its firefx sees; the component is stored on, and torn down with, the fx's prefab instance. */
  get components(): PrefabComponents {
    return this.instance.components;
  }
  get isRemoved(): boolean {
    return this.instance.isRemoved;
  }
  onRemove(remove: () => void): () => void {
    return this.instance.onRemove(remove);
  }
  StartUpdatingComponent(cmp: UpdatingComponent): void {
    this.instance.StartUpdatingComponent(cmp);
  }
  StopUpdatingComponent(cmp: UpdatingComponent): void {
    this.instance.StopUpdatingComponent(cmp);
  }
  private readonly owner: PrefabInstance;
  private readonly key = `${FIRE_ID}:${nextId++}`;
  private readonly sounds = new Map<string, SoundHandle>();
  private readonly cleanups: (() => void)[] = [];

  constructor(source: ArchiveSpriteSource, owner: PrefabInstance) {
    this.owner = owner;
    // It only plays and queues clips: its owner draws it from the fire's shared frames, with no display of its own.
    const instance = new FireInstance(FIRE_ID, { name: FIRE_LEVELS[0].anim, billboard: true }, source, owner);
    instance.addTag('FX');
    instance.addTag('HASHEATER');
    this.instance = instance;
    instance.onRemove(() => this.OnRemoveEntity());
    owner.sprite.attachFx(this.key, { sprite: instance.sprite, active: SHOWN, sortLayer: 2 });
    const firefx = addComponent(this, 'firefx', FireFX);
    firefx.levels = FIRE_LEVELS;
    // Lua 88-89
    addComponent(instance, 'heater', Heater).SetHeatFn(() => GetFireHeat(firefx.level));
    TheSim.track(instance);
    // OnEntitySleep / OnEntityWake follow the owner's tile with the child.
    const status = watchSignal(owner.status, stop => this.cleanups.push(stop));
    createEffect(() => {
      const value = status.get();
      if (value === 'asleep') {
        firefx.OnEntitySleep();
      } else if (value === 'active') {
        firefx.OnEntityWake();
      }
    });
  }

  Remove(): void {
    this.instance.remove();
  }

  private OnRemoveEntity(): void {
    this.cleanups.splice(0).forEach(stop => stop());
    for (const sound of this.sounds.values()) {
      sound.stop();
    }
    this.sounds.clear();
    this.owner.sprite.detachFx(this.key);
  }

  /** fire.lua's levels have no going-out clip, so Extinguish never asks for this. */
  RemoveOnAnimOver(): void {
    this.Remove();
  }

  PlayAnimation(name: string, loop = false): void {
    this.instance.AnimState.PlayAnimation(name, loop);
  }
  PushAnimation(name: string, loop = false): void {
    this.instance.AnimState.PushAnimation(name, loop);
  }

  PlaySound(path: SoundEventPath, name?: string): void {
    const sound = PlaySound(path, this.owner.position);
    if (name === undefined) {
      return;
    }
    this.sounds.get(name)?.stop();
    this.sounds.set(name, sound);
  }
  KillSound(name: string): void {
    this.sounds.get(name)?.stop();
    this.sounds.delete(name);
  }
  PlayingSound(name: string): boolean {
    return this.sounds.get(name)?.isPlaying?.() ?? false;
  }
  SetSoundParameter(name: string, parameter: string, value: number): void {
    this.sounds.get(name)?.setParameter?.(parameter, value);
  }
  IsAsleep(): boolean {
    return this.owner.status.value === 'asleep';
  }

  /** SpawnPrefab("firefx_light"): its radius is in DST units. */
  SpawnLight(): FireFXLight {
    const light = spawnLightEntity('firefx_light');
    return {
      set: json => light.instance.light.set(json && { ...json, radius: json.radius * (TILE_SIZE / 4) }),
      // FireFX parents it to this entity, then Burnable:SpawnFX AttachLightTo(inst), the owner that spawned this fire.
      SetParent: target => light.setParent(target === this ? this.instance : this.owner),
      Remove: () => light.remove(),
    };
  }
}
