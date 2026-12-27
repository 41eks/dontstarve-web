import { SpriteState } from '@dontstarve-web/display';
import { WaveManager, type WaveWorld } from '../../componets/src/wavemanager';
import { addComponent } from './components';
import { PrefabInstance } from './prefabInstance';

/** prefabs/forest.lua: TheWorld of the surface. So far it hosts only the world components that update as its own. */
export class ForestInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { wavemanager: WaveManager };
}

/** Lua 605-636, the statements the game reaches. The world's other components are still made by the scene. */
function common_postinit(inst: ForestInstance, world: WaveWorld): void {
  // Not ported here: the WaveComponent, whose waves the ocean renderer draws, and ambientlighting.
  // Not ported here (Lua 626-630, 632): dynamicmusic, ambientsound, dsp, colourcube, hallucinations and
  // moonstormlightningmanager.
  // Lua 631: inst:AddComponent("wavemanager")
  addComponent(inst, 'wavemanager', WaveManager, world);
}

/** The forest world's inst; the scene removes it when the session ends. cave.lua adds no wavemanager. */
export function createForest(world: WaveWorld): ForestInstance {
  const inst = new ForestInstance('forest', new SpriteState({ name: '', none: true }));
  inst.persists = false;
  common_postinit(inst, world);
  return inst;
}
