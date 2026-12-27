import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { PlaySound, type SoundEventPath, type SoundHandle } from './sound';

/**
 * inst.entity:AddSoundEmitter(). Named sounds live in slots and every sound follows the entity's transform.
 * The emitter belongs to the engine, so what the scripts cannot show is an assumption: replaying a name replaces its slot
 * (the scripts always kill first or test PlayingSound). Scripts that create an entity only to PlaySound and Remove it
 * (yoth_knightwarningsound.lua, wormwarning.lua) show that an unnamed one-shot outlives its entity.
 */
export class SoundEmitter {
  /**
   * Where a sound starts: a position, or the entity's Transform:GetWorldPosition, asked as each sound starts (a held
   * item's is its holder's). Unset for an emitter at the listener, which no distance attenuates.
   */
  private readonly position?: ReadonlyVector3 | (() => ReadonlyVector3);
  private readonly named = new Map<string, SoundHandle>();
  private readonly unnamed = new Set<SoundHandle>();
  private volumeMultiplier = 1;
  /** The volume each live sound was given, which the multiplier scales. */
  private readonly volumes = new WeakMap<SoundHandle, number>();

  constructor(position?: ReadonlyVector3 | (() => ReadonlyVector3)) {
    this.position = position;
  }

  /** PlaySound(path, name, volume, ispredicted): `ispredicted` only concerns a network client, which the port has none of. */
  PlaySound(path: SoundEventPath, name?: string | null, volume?: number | null): void {
    this.play(path, name, volume);
  }

  /** PlaySoundWithParams(path, params, volume, ispredicted) has no name. */
  PlaySoundWithParams(
    path: SoundEventPath,
    params?: Readonly<Record<string, number>> | null,
    volume?: number | null,
  ): void {
    const handle = this.play(path, undefined, volume);
    for (const [param, value] of Object.entries(params ?? {})) {
      handle.setParameter?.(param, value);
    }
  }

  /** The engine updates the emitter's attenuation as its entity moves, even while the listener stands still. */
  UpdatePosition(): void {
    if (!this.position) {
      return;
    }
    for (const handle of this.named.values()) {
      handle.updatePosition?.();
    }
    for (const handle of this.unnamed) {
      handle.updatePosition?.();
    }
  }

  KillSound(name: string): void {
    this.named.get(name)?.stop();
    this.named.delete(name);
  }

  KillAllSounds(): void {
    for (const handle of [...this.named.values(), ...this.unnamed]) {
      handle.stop();
    }
    this.named.clear();
    this.unnamed.clear();
  }

  PlayingSound(name: string): boolean {
    return this.named.get(name)?.isPlaying() ?? false;
  }

  SetVolume(name: string, volume: number): void {
    const handle = this.named.get(name);
    if (handle) {
      this.volumes.set(handle, volume);
      handle.setVolume(volume * this.volumeMultiplier);
    }
  }

  SetParameter(name: string, parameter: string, value: number): void {
    this.named.get(name)?.setParameter?.(parameter, value);
  }

  /**
   * It scales the sounds played after it (fx.lua sets it as the fx is made) and those still playing, as
   * transparentonsanity.lua fades a shadow's voice with its body.
   */
  OverrideVolumeMultiplier(multiplier: number): void {
    if (multiplier === this.volumeMultiplier) {
      return;
    }
    this.volumeMultiplier = multiplier;
    for (const handle of [...this.named.values(), ...this.unnamed]) {
      handle.setVolume((this.volumes.get(handle) ?? 1) * multiplier);
    }
  }

  /** Nothing can reach a named or looping sound once its entity is gone. */
  OnRemoveEntity(): void {
    for (const handle of this.named.values()) {
      handle.stop();
    }
    this.named.clear();
    for (const handle of this.unnamed) {
      if (handle.looping) {
        handle.stop();
      }
    }
    this.unnamed.clear();
  }

  private play(path: SoundEventPath, name: string | null | undefined, volume: number | null | undefined): SoundHandle {
    for (const handle of this.unnamed) {
      if (!handle.isPlaying()) {
        this.unnamed.delete(handle);
      }
    }
    if (name) {
      this.KillSound(name);
    }
    const handle = PlaySound(path, typeof this.position === 'function' ? this.position() : this.position);
    if (typeof this.position === 'function') {
      handle.setPositionSource?.(this.position);
    }
    if (volume != null) {
      this.volumes.set(handle, volume);
    }
    if (volume != null || this.volumeMultiplier !== 1) {
      handle.setVolume((volume ?? 1) * this.volumeMultiplier);
    }
    if (name) {
      this.named.set(name, handle);
    } else {
      this.unnamed.add(handle);
    }
    return handle;
  }
}
