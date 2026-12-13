import { isDerivedTags, type DerivedTags } from '../../componets/src/derivedTags';

/** EntityScript:AddComponent / RemoveComponent. inst.components is the component registry. */
type Owner = {
  readonly components: object;
  onRemove(remove: () => void): () => void;
  readonly isRemoved: boolean;
  /** The entity's tags read a component's derived tags while it is added; see componets/src/derivedTags.ts. */
  addTagSource?(source: DerivedTags): () => void;
  /** The entity is told of each component it is given, as a loaded item gives a late component its saved record. */
  onComponentAdded?(name: string, component: object): void;
  /** The entity's own tags, which carry the replica tags of its replicatable components. */
  addTag?(tag: string): void;
  removeTag?(tag: string): void;
  hasTag?(tag: string): boolean;
};

/** entityreplica.lua REPLICATABLE_COMPONENTS: the components whose presence an entity's tags advertise. */
const REPLICATABLE_COMPONENTS: ReadonlySet<string> = new Set([
  'builder',
  'combat',
  'container',
  'constructionsite',
  'equippable',
  'fishingrod',
  'follower',
  'health',
  'hunger',
  'inventory',
  'inventoryitem',
  'moisture',
  'named',
  'oceanfishingrod',
  'rider',
  'sanity',
  'sheltered',
  'stackable',
  'writeable',
]);

/**
 * EntityScript:ReplicateComponent on the master sim: `_<name>` marks a replicatable component, as
 * TheSim:FindEntities must-tags such as combat's `_combat` find it; a `__<name>` placeholder (prefabs that add the
 * component later declare it on the client) is cleared.
 */
function ReplicateComponent(inst: Owner, name: string): void {
  if (!REPLICATABLE_COMPONENTS.has(name)) {
    return;
  }
  inst.addTag?.(`_${name}`);
  if (inst.hasTag?.(`__${name}`)) {
    inst.removeTag?.(`__${name}`);
  }
}

/** EntityScript:UnreplicateComponent: the component is gone, and `__<name>` keeps its replica slot declared. */
function UnreplicateComponent(inst: Owner, name: string): void {
  if (!REPLICATABLE_COMPONENTS.has(name)) {
    return;
  }
  inst.removeTag?.(`_${name}`);
  inst.addTag?.(`__${name}`);
}
type Lifecycle = { dispose?(): void; OnRemoveEntity?(): void; OnRemoveFromEntity?(): void };
export type ComponentName<Inst extends Owner> = keyof Inst['components'] & string;
type Declared<Inst extends Owner, Name extends ComponentName<Inst>> = NonNullable<Inst['components'][Name]>;

// Only the entity-removal subscription lives here; inst.components holds the components themselves.
const removals = new WeakMap<Owner, Map<string, () => void>>();
/** The derived-tag registrations RemoveComponent ends; entity removal leaves them, as the components keep no tags then. */
const tagSources = new WeakMap<Owner, Map<string, () => void>>();
/** Components the entity's removal already tore down; a later RemoveComponent only unregisters them. */
const tornDown = new WeakSet<object>();

/**
 * inst:AddComponent(name): `new Component(inst, ...args)` is stored under the name the entity declares for it, as
 * `require("components/" .. name)` resolves the class in Lua. An existing component is returned unchanged. When the
 * entity is removed its components get OnRemoveEntity (or their task teardown) and stay on `inst.components`.
 */
export function addComponent<
  Inst extends Owner,
  Name extends ComponentName<Inst>,
  T extends Declared<Inst, Name>,
  A extends unknown[],
>(inst: Inst, name: Name, Component: new (inst: Inst, ...args: A) => T, ...args: A): T {
  if (inst.isRemoved) {
    throw new Error(`Cannot add ${name} to a removed entity`);
  }
  // inst.components[name], the registry the entity declares by name.
  const existing: unknown = Reflect.get(inst.components, name);
  if (existing) {
    return existing as T;
  }
  // EntityScript:AddComponent replicates before the component's constructor runs.
  ReplicateComponent(inst, name);
  const component = new Component(inst, ...args);
  Reflect.set(inst.components, name, component);
  inst.onComponentAdded?.(name, component);
  if (isDerivedTags(component) && inst.addTagSource) {
    const stopTags = inst.addTagSource(component);
    let sources = tagSources.get(inst);
    if (!sources) {
      tagSources.set(inst, (sources = new Map()));
    }
    sources.set(name, stopTags);
  }
  let callbacks = removals.get(inst);
  if (!callbacks) {
    removals.set(inst, (callbacks = new Map()));
  }
  const entityCallbacks = callbacks;
  callbacks.set(
    name,
    inst.onRemove(() => {
      entityCallbacks.delete(name);
      const removed: Lifecycle = component;
      tornDown.add(removed);
      if (removed.OnRemoveEntity) {
        removed.OnRemoveEntity();
      } else if (removed.OnRemoveFromEntity) {
        removed.OnRemoveFromEntity();
      } else {
        removed.dispose?.();
      }
    }),
  );
  return component;
}

/** RemoveComponent deletes the registration before invoking the component's OnRemoveFromEntity (or its teardown). */
export function removeComponent<Inst extends Owner>(inst: Inst, name: ComponentName<Inst>): void {
  const registered: unknown = Reflect.get(inst.components, name);
  if (!registered || typeof registered !== 'object') {
    return;
  }
  const component: Lifecycle = registered;
  Reflect.deleteProperty(inst.components, name);
  tagSources.get(inst)?.get(name)?.();
  tagSources.get(inst)?.delete(name);
  const callbacks = removals.get(inst);
  callbacks?.get(name)?.();
  callbacks?.delete(name);
  if (callbacks?.size === 0) {
    removals.delete(inst);
  }
  if (tornDown.has(component)) {
    // The entity's removal already tore it down.
  } else if (inst.isRemoved && component.OnRemoveEntity) {
    component.OnRemoveEntity();
  } else if (component.OnRemoveFromEntity) {
    component.OnRemoveFromEntity();
  } else {
    component.dispose?.();
  }
  UnreplicateComponent(inst, name);
}
