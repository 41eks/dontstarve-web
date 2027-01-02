import type { PlayerWithInventory } from '../../prefab/src/player_common';
import { TheWorld } from '../../prefab/src/TheWorld';
import { FRAMES } from '../../stategraphs/src/stategraph';

// playerspawner.lua 81-107. The local session ends with the scene when a replacement is selected.
function PlayerRemove(player: PlayerWithInventory, DeleteUserSession: () => void) {
  player.DoTaskInTime(0, () => {
    player.Hide();
    DeleteUserSession();
  });
}

// Lua 131-149
function OnPlayerDespawn(player: PlayerWithInventory, cb: () => void) {
  player._despawning = true;
  player.controllerEnabled = false;
  player.locomotor?.stop();
  // Not ported (Lua 137-141): local fx = SpawnPrefab(fxoverride or "spawn_fx_medium_static")
  player.components.colourtweener!.StartTween([0, 0, 0, 1], 13 * FRAMES, cb);
}

export class PlayerSpawner {
  private readonly unlisten: () => void;
  private disposed = false;
  constructor(DeleteUserSession: () => void) {
    // Lua 151-153 OnPlayerDespawnAndDelete
    this.unlisten = TheWorld.ListenForEvent('ms_playerdespawnanddelete', player => {
      if (player._despawning) {
        return;
      }
      OnPlayerDespawn(player, () => {
        delete player._despawning;
        if (!this.disposed) {
          PlayerRemove(player, () => {
            if (!this.disposed) {
              DeleteUserSession();
            }
          });
        }
      });
    });
  }
  // playerspawner.lua 238-300. The local world uses the fixed portal spawn mode.
  SpawnAtLocation(
    inst: Pick<typeof TheWorld, 'PushEvent'>,
    player: PlayerWithInventory,
    x: number,
    y: number,
    z: number,
    isloading: boolean,
  ) {
    // Not ported (Lua 239-262): migrations arrive through the shard link. if player.migration ~= nil then ... end
    player.setPosition(x, y, z);
    player.physics.Teleport();
    player.components.areaaware?.UpdatePosition(player.getPosition());
    // Not ported (Lua 273-282): SpawnPrefab("spawnlight_multiplayer"), player:AddDebuff("spawnprotectionbuff", ...)
    if (isloading) {
      player.AnimState.SetMultColour(0, 0, 0, 1);
      player.Hide();
      player.controllerEnabled = false;
      // Not ported (Lua 287-290): local fx = SpawnPrefab("spawn_fx_medium_static")
      player.DoTaskInTime(6 * FRAMES, () => {
        player.Show();
        player.components.colourtweener!.StartTween([1, 1, 1, 1], 19 * FRAMES, () => {
          player.controllerEnabled = true;
        });
      });
    } else {
      inst.PushEvent('ms_newplayercharacterspawned', { player });
    }
  }
  /**
   * Lua 44-48, 302. Not ported (Lua 50-77): the registered points, as no spawnpoint_multiplayer or spawnpoint_master is
   * imported; without one the Lua gives the world's origin.
   */
  GetAnySpawnPoint(): [x: number, y: number, z: number] {
    console.log('No registered spawn points');
    return [0, 0, 0];
  }
  dispose() {
    this.disposed = true;
    this.unlisten();
  }
}
