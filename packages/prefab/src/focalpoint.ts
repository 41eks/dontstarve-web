import { SpriteState } from '@dontstarve-web/display';
import { FocalPoint } from '../../componets/src/focalpoint';
import { addComponent } from './components';
import type { FocusCamera } from './followcamera';
import { PrefabInstance } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';

export class FocalPointInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { focalpoint: FocalPoint };
  declare SoundEmitter: SoundEmitter;
}

/**
 * prefabs/focalpoint.lua: TheFocalPoint, parented to the player, whose focalpoint component offsets the camera. Its
 * sounds are heard at the listener. Not ported: playeractivated and playerdeactivated (Lua 22-23), as the one player is
 * there from the start, and the deprecated PushTempFocus (Lua 28).
 */
export function focalpoint(player: PrefabInstance, camera: FocusCamera): FocalPointInstance {
  const inst = new FocalPointInstance('focalpoint', new SpriteState({ name: '', none: true }));
  inst.AddSoundEmitter({ atListener: true });
  // Lua 18
  inst.addTag('CLASSIFIED');
  // Lua 20
  inst.persists = false;
  // Lua 8: AttachToEntity
  inst.entityParent = player;
  // Lua 25
  addComponent(inst, 'focalpoint', FocalPoint, camera);
  return inst;
}
