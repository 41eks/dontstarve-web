import type { TurfMap } from './turfMap';

/**
 * The Lua's global TheWorld, of which only `Map` is ported here. There is one, as there is one `scheduler`: whoever
 * builds a world binds its map, and prefabs, components, brains and stategraphs read it where the Lua does.
 */
class World {
  private map?: TurfMap;

  /** TheWorld.Map. Reading it before a world binds one is an error, not an empty world. */
  get Map(): TurfMap {
    if (!this.map) {
      throw new Error('TheWorld.Map is read before a world binds its map');
    }
    return this.map;
  }

  /** The world's map from now on; the returned function unbinds it, unless another world has bound its own since. */
  BindMap(map: TurfMap): () => void {
    this.map = map;
    return () => {
      if (this.map === map) {
        this.map = undefined;
      }
    };
  }
}

export const TheWorld = new World();
