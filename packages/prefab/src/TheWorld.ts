import { EventEmitter, getWatchWorldContent, peekWorldContent } from '@dontstarve-web/signals';
import { Pathfinder } from './pathfinder';
import type { TurfMap } from './turfMap';
import type { WorldComponents, WorldEvents } from './worldContext';

/**
 * The Lua's global TheWorld, of which `Map`, `Pathfinder`, `components`, `state`, the tags and the events are ported
 * here. There is one, as there
 * is one `scheduler`: whoever builds a world binds it, and prefabs, components, brains and stategraphs read it where
 * the Lua does.
 */
class World {
  private map?: TurfMap;
  private pathfinder?: Pathfinder;
  private events = new EventEmitter<WorldEvents>();
  private readonly tags = new Set<string>();
  private worldcomponents: WorldComponents = {};

  /**
   * TheWorld.state, over the sources the world bound with bindWorldContent: `watch` is WatchWorldState, as a signal of
   * the caller's own, and `peek` reads the current value.
   */
  readonly state = { watch: getWatchWorldContent, peek: peekWorldContent } as const;

  /** TheWorld.components: those the current world has. One it was not given is undefined, as the Lua's is nil. */
  get components(): Readonly<WorldComponents> {
    return this.worldcomponents;
  }

  /** TheWorld:AddComponent, with the component its maker built. It stays until the next world's Reset. */
  AddComponent<Name extends keyof WorldComponents>(
    name: Name,
    component: NonNullable<WorldComponents[Name]>,
  ): NonNullable<WorldComponents[Name]> {
    this.worldcomponents[name] = component;
    return component;
  }

  /** TheWorld.Map. Reading it before a world binds one is an error, not an empty world. */
  get Map(): TurfMap {
    if (!this.map) {
      throw new Error('TheWorld.Map is read before a world binds its map');
    }
    return this.map;
  }

  /** TheWorld.Pathfinder, over the bound map. */
  get Pathfinder(): Pathfinder {
    if (!this.pathfinder) {
      throw new Error('TheWorld.Pathfinder is read before a world binds its map');
    }
    return this.pathfinder;
  }

  /**
   * The world's map from now on, with a Pathfinder of its own that has no walls yet; the returned function unbinds
   * them, unless another world has bound its own since.
   */
  BindMap(map: TurfMap): () => void {
    this.map = map;
    this.pathfinder = new Pathfinder(map);
    return () => {
      if (this.map === map) {
        this.map = undefined;
        this.pathfinder = undefined;
      }
    };
  }

  /** world.lua MakeWorld: a new world inst, with the `tags` its prefab gives it and neither listeners nor components yet. */
  Reset(tags: readonly string[] = []): void {
    this.events = new EventEmitter();
    this.worldcomponents = {};
    this.tags.clear();
    for (const tag of tags) {
      this.tags.add(tag);
    }
  }

  /** TheWorld:HasTag, such as "cave". */
  HasTag(tag: string): boolean {
    return this.tags.has(tag);
  }

  /** TheWorld:PushEvent. */
  PushEvent<Name extends keyof WorldEvents>(event: Name, data: WorldEvents[Name]): void {
    this.events.emit(event, data);
  }

  /** inst:ListenForEvent(event, fn, TheWorld); the returned function is RemoveEventCallback, which the listener owns. */
  ListenForEvent<Name extends keyof WorldEvents>(event: Name, fn: (data: WorldEvents[Name]) => void): () => void {
    return this.events.on(event, fn);
  }
}

export const TheWorld = new World();
