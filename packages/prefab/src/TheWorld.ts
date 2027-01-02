import type { WorldTopology } from './topology';
import {
  createSignal,
  EventEmitter,
  getWatchWorldContent,
  getWorldStates,
  peekWorldContent,
  type WorldStates,
} from '@dontstarve-web/signals';
import { Pathfinder } from './pathfinder';
import type { TurfMap } from './turfMap';
import type { WorldComponents, WorldEvents } from './worldContext';

/**
 * worldstate.lua in a cave: the clock and moon events set only the `cave` variables, so these keep their first values.
 */
const CAVE_STATES = {
  phase: createSignal('night'),
  isday: createSignal(false),
  isdusk: createSignal(false),
  isnight: createSignal(true),
  moonphase: createSignal('new'),
  iswaxingmoon: createSignal(true),
  isfullmoon: createSignal(false),
  isnewmoon: createSignal(false),
} satisfies Partial<{ [K in keyof WorldStates]: unknown }> as Pick<
  WorldStates,
  'phase' | 'isday' | 'isdusk' | 'isnight' | 'moonphase' | 'iswaxingmoon' | 'isfullmoon' | 'isnewmoon'
>;

/**
 * TheWorld.state: worldstate.lua's variables under their Lua names, each a signal of the bound world, read with `value`
 * or, in an effect or memo, `get()`. One the project publishes no source for, such as `remainingdaysinseason`, is not here.
 */
class WorldState {
  /** WatchWorldState over a source the world bound with bindWorldContent, as a signal of the caller's own. */
  readonly watch = getWatchWorldContent;
  /** The current value of such a source. */
  readonly peek = peekWorldContent;

  private readonly iscave: () => boolean;

  constructor(iscave: () => boolean) {
    this.iscave = iscave;
  }

  private get surface(): Pick<WorldStates, keyof typeof CAVE_STATES> {
    return this.iscave() ? CAVE_STATES : getWorldStates();
  }

  get phase(): WorldStates['phase'] {
    return this.surface.phase;
  }
  get isday(): WorldStates['isday'] {
    return this.surface.isday;
  }
  get isdusk(): WorldStates['isdusk'] {
    return this.surface.isdusk;
  }
  get isnight(): WorldStates['isnight'] {
    return this.surface.isnight;
  }
  get cycles(): WorldStates['cycles'] {
    return getWorldStates().cycles;
  }
  get moonphase(): WorldStates['moonphase'] {
    return this.surface.moonphase;
  }
  get iswaxingmoon(): WorldStates['iswaxingmoon'] {
    return this.surface.iswaxingmoon;
  }
  get isfullmoon(): WorldStates['isfullmoon'] {
    return this.surface.isfullmoon;
  }
  get isnewmoon(): WorldStates['isnewmoon'] {
    return this.surface.isnewmoon;
  }
  get nightmarephase(): WorldStates['nightmarephase'] {
    return getWorldStates().nightmarephase;
  }
  get season(): WorldStates['season'] {
    return getWorldStates().season;
  }
  get isautumn(): WorldStates['isautumn'] {
    return getWorldStates().isautumn;
  }
  get iswinter(): WorldStates['iswinter'] {
    return getWorldStates().iswinter;
  }
  get isspring(): WorldStates['isspring'] {
    return getWorldStates().isspring;
  }
  get issummer(): WorldStates['issummer'] {
    return getWorldStates().issummer;
  }
  get precipitation(): WorldStates['precipitation'] {
    return getWorldStates().precipitation;
  }
  get israining(): WorldStates['israining'] {
    return getWorldStates().israining;
  }
  get issnowing(): WorldStates['issnowing'] {
    return getWorldStates().issnowing;
  }
  get isacidraining(): WorldStates['isacidraining'] {
    return getWorldStates().isacidraining;
  }
  get issnowcovered(): WorldStates['issnowcovered'] {
    return getWorldStates().issnowcovered;
  }
  get iswet(): WorldStates['iswet'] {
    return getWorldStates().iswet;
  }
  get temperature(): WorldStates['temperature'] {
    return getWorldStates().temperature;
  }
  get moisture(): WorldStates['moisture'] {
    return getWorldStates().moisture;
  }
  get moistureceil(): WorldStates['moistureceil'] {
    return getWorldStates().moistureceil;
  }
  get precipitationrate(): WorldStates['precipitationrate'] {
    return getWorldStates().precipitationrate;
  }
  get snowlevel(): WorldStates['snowlevel'] {
    return getWorldStates().snowlevel;
  }
  get wetness(): WorldStates['wetness'] {
    return getWorldStates().wetness;
  }
  get cavephase(): WorldStates['phase'] {
    return getWorldStates().phase;
  }
  get iscaveday(): WorldStates['isday'] {
    return getWorldStates().isday;
  }
  get iscavedusk(): WorldStates['isdusk'] {
    return getWorldStates().isdusk;
  }
  get iscavenight(): WorldStates['isnight'] {
    return getWorldStates().isnight;
  }
  get cavemoonphase(): WorldStates['moonphase'] {
    return getWorldStates().moonphase;
  }
  get iscavewaxingmoon(): WorldStates['iswaxingmoon'] {
    return getWorldStates().iswaxingmoon;
  }
  get iscavefullmoon(): WorldStates['isfullmoon'] {
    return getWorldStates().isfullmoon;
  }
  get iscavenewmoon(): WorldStates['isnewmoon'] {
    return getWorldStates().isnewmoon;
  }
}

/**
 * The Lua's global TheWorld, of which `Map`, `topology`, `Pathfinder`, `components`, `state`, the tags and the events are ported
 * here. There is one, as there
 * is one `scheduler`: whoever builds a world binds it, and prefabs, components, brains and stategraphs read it where
 * the Lua does.
 */
class World {
  private map?: TurfMap;
  private pathfinder?: Pathfinder;
  private worldtopology?: Pick<WorldTopology, 'nodes' | 'GetNodeIdAtPoint'>;
  private events = new EventEmitter<WorldEvents>();
  private readonly tags = new Set<string>();
  private worldcomponents: WorldComponents = {};

  readonly state = new WorldState(() => this.HasTag('cave'));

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

  /** TheWorld.topology. Reading it before a world binds one is an error, as with Map. */
  get topology(): Pick<WorldTopology, 'nodes' | 'GetNodeIdAtPoint'> {
    if (!this.worldtopology) {
      throw new Error('TheWorld.topology is read before a world binds it');
    }
    return this.worldtopology;
  }

  /** The world's topology from now on. */
  BindTopology(topology: Pick<WorldTopology, 'nodes' | 'GetNodeIdAtPoint'>): void {
    this.worldtopology = topology;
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
