import type { SpawnRequest } from './save/reroll';
import { CHARACTERS } from '@dontstarve-web/prefab/characters';
import { initialSave } from './save/initialSave';
import { world } from './physics';
// The world's Ents exist before the player: its temperature looks for heaters as it is added.
import './prefabWorld';
import { turfMap, worldTopology } from './building';
import { FindVisualNodeAtPoint } from '@dontstarve-web/prefab/topology';

const character = CHARACTERS[initialSave.players.local.prefab];
const playerPrefab = character.create(`${import.meta.env.BASE_URL}dst/data/anim`, world, {
  areaaware: {
    FindVisualNodeAtPoint: point => FindVisualNodeAtPoint(turfMap, worldTopology, point),
  },
});
await playerPrefab.display.artLoaded();
playerPrefab.instance.setPosition(...initialSave.players.local.transform.position);
playerPrefab.instance.tileTracker.sync();
playerPrefab.physics.Teleport();

export const player = playerPrefab.model;
export const playerInstance = playerPrefab.instance;
export const playerDisplay = playerPrefab.display;
/** inst.Physics of the player; the binding keeps `playerBody`. */
export const playerPhysics = playerPrefab.physics;
export const playerBody = playerPrefab.body;
/** The application ends the logical entity, then releases its display before the scene's shared resources. */
export function disposePlayer(): void {
  playerInstance.remove();
  playerDisplay.dispose();
}

/**
 * networking.lua SpawnNewPlayerOnServerFromSim, Lua 252-258: a new player gets the lobby's clothing and base. A save
 * imported without the player's record never went through the lobby, so it passes none: no clothing and, as
 * SetSkinName makes of an empty name, the character's default base. Not ported (Lua 259): skin overrides, which only a
 * reroll from a skinned character carries.
 */
export function SpawnNewPlayerSkins(request: Omit<SpawnRequest, 'char'>): void {
  // Lua 252
  const skinner = playerInstance.components.skinner!;
  // Lua 253
  skinner.SetClothing(request.clothing_body);
  // Lua 254
  skinner.SetClothing(request.clothing_hand);
  // Lua 255
  skinner.SetClothing(request.clothing_legs);
  // Lua 256
  skinner.SetClothing(request.clothing_feet);
  // Lua 257
  skinner.SetSkinName(request.skin_base ?? '');
  // Lua 258
  skinner.SetSkinMode('normal_skin');
}
