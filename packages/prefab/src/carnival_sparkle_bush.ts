// Scaffold from prefabs/carnival_sparkle_bush.lua.
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { SIESTAHUT_CONFIG } from './generated/siestahut.schema';
import { PrefabInstance } from './prefabInstance';

const { skinFx: CONFIG } = SIESTAHUT_CONFIG;

/**
 * Lua 8-31 and 37-55: `fn` and its first task, `PlayAnim`. The Lua spawns a networked proxy, and each client that draws
 * makes a local entity at it, which goes with it. With one simulation the two are this entity, which plays from its
 * spawning rather than from the next tick. It only plays clips, so what it follows draws it, without a display of its own;
 * `owner` is what the spawner parents it to.
 *
 * Not ported (Lua 33-35): DisableNetwork, which nothing calls.
 */
export function spawnCarnivalSparkleBush(owner: PrefabInstance, sprites: SpriteResources): PrefabInstance {
  const inst = new PrefabInstance(
    CONFIG.prefab,
    new SpriteState({
      name: CONFIG.clip,
      billboard: true,
      // Lua 21-22
      plainClips: sprites.archive({
        animationArchive: CONFIG.archive,
        buildArchives: [CONFIG.archive],
        bank: CONFIG.bank,
      }),
    }),
    undefined,
    owner.status,
  );
  // Lua 11, 43
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  // Lua 14, 47
  inst.persists = false;
  // Lua 23-25
  inst.AnimState.SetScale(...CONFIG.scale);
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.clip].name, CONFIG.loop);
  // Lua 26: SetFinalOffset(1); a follower that only plays clips is always drawn in front of what it follows.
  return inst;
}
