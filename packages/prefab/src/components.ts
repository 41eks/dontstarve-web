import type { UpdatingComponent, WallUpdatingComponent } from './update';
import { isDerivedTags, type DerivedTags } from '../../componets/src/derivedTags';

/** EntityScript:AddComponent / RemoveComponent. inst.components is the component registry. */
type Owner = {
  readonly components: object;
  /** EntityScript:StopUpdatingComponent, which RemoveComponent calls. */
  StopUpdatingComponent(cmp: UpdatingComponent): void;
  /** Present on entities that support wall updates. */
  StopWallUpdatingComponent?(cmp: WallUpdatingComponent): void;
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

/** entityreplica.lua 5-26 REPLICATABLE_COMPONENTS: the components whose presence an entity's tags advertise. */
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
 * entityreplica.lua:34 EntityScript:ReplicateComponent: `_<name>` marks a replicatable component, as
 * TheSim:FindEntities must-tags such as combat's `_combat` find it; a `__<name>` placeholder (prefabs that add the
 * component later declare it in their pristine state) is cleared.
 */
function ReplicateComponent(self: Owner, name: string): void {
  // Lua 35: not REPLICATABLE_COMPONENTS[name]
  if (!REPLICATABLE_COMPONENTS.has(name)) {
    // Lua 36: return
    return;
  }
  // Lua 39: TheWorld.ismastersim, which the game always is.
  // Lua 40: self:AddTag("_"..name)
  self.addTag?.(`_${name}`);
  // Lua 41: self:HasTag("__"..name)
  if (self.hasTag?.(`__${name}`)) {
    // Lua 42: self:RemoveTag("__"..name)
    self.removeTag?.(`__${name}`);
    // Lua 43: return
    return;
  }
  // Not ported (Lua 47-59): the client replica object; the game reads the components themselves.
  //   if rawget(self.replica, "_")[name] ~= nil then
  //     print("replica "..name.." already exists! "..debugstack_oneline(3))
  //   end
  //   local filename = name.."_replica"
  //   local cmp = Replicas[filename]
  //   if cmp == nil then
  //     cmp = require("components/"..filename)
  //     Replicas[filename] = cmp
  //   end
  //   assert(cmp ~= nil, "replica "..name.." does not exist!")
  //   rawset(self.replica._, name, cmp(self))
}

/** entityreplica.lua:62 EntityScript:UnreplicateComponent: `__<name>` keeps the removed component's replica declared. */
function UnreplicateComponent(self: Owner, name: string): void {
  // Lua 63: rawget(self.replica, "_")[name] ~= nil and TheWorld.ismastersim. The replica exists exactly when
  // ReplicateComponent made one for a replicatable component, and the game is always the master sim.
  if (REPLICATABLE_COMPONENTS.has(name)) {
    // Lua 64: self:RemoveTag("_"..name)
    self.removeTag?.(`_${name}`);
    // Lua 65: self:AddTag("__"..name)
    self.addTag?.(`__${name}`);
  }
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
 * entityscript.lua:610 EntityScript:AddComponent(name): `new Component(self, ...args)` is stored under the name the
 * entity declares for it. The component class and its constructor arguments stand in for LoadComponent's
 * `require("components/" .. name)`. An existing component is returned unchanged. The game also hooks the component
 * into the entity: its derived tags, and its teardown when the entity is removed (OnRemoveEntity, else its
 * OnRemoveFromEntity or task teardown), after which it stays on `inst.components`.
 */
export function addComponent<
  Inst extends Owner,
  Name extends ComponentName<Inst>,
  T extends Declared<Inst, Name>,
  A extends unknown[],
>(self: Inst, name: Name, Component: new (inst: Inst, ...args: A) => T, ...args: A): T {
  if (self.isRemoved) {
    throw new Error(`Cannot add ${name} to a removed entity`);
  }
  // Not ported (Lua 611): component names are the entity's declared keys, so no lowercase shadow is kept.
  //   local lower_name = string.lower(name)
  // Lua 612: self.lower_components_shadow[lower_name] ~= nil, read as self.components[name].
  // Lua 614: local existingcmp = self.components[lower_name]
  const existingcmp: unknown = Reflect.get(self.components, name);
  if (existingcmp) {
    // Not ported (Lua 613): the duplicate warning.
    //   print("component "..name.." already exists on entity "..tostring(self).."!"..debugstack_oneline(3))
    // Not ported (Lua 615-622): the case-insensitive search for an existing component.
    //   if existingcmp == nil then
    //     for k, v in pairs(self.components) do
    //       if string.lower(k) == lower_name then
    //         existingcmp = v
    //         break
    //       end
    //     end
    //   end
    // Lua 623: return existingcmp
    return existingcmp as T;
  }
  // Not ported (Lua 626-629): the caller passes the component class.
  //   local cmp = LoadComponent(name)
  //   if not cmp then
  //     error("component ".. name .. " does not exist!")
  //   end
  // Lua 631: self:ReplicateComponent(name)
  ReplicateComponent(self, name);
  // Lua 633: local loadedcmp = cmp(self)
  const loadedcmp = new Component(self, ...args);
  // Lua 634: self.components[name] = loadedcmp
  Reflect.set(self.components, name, loadedcmp);
  // Not ported (Lua 635): see Lua 611.
  //   self.lower_components_shadow[lower_name] = true
  // Not ported (Lua 637-641): mods.
  //   local postinitfns = ModManager:GetPostInitFns("ComponentPostInit", name)
  //   for _, fn in ipairs(postinitfns) do
  //     fn(loadedcmp, self)
  //   end
  // Not ported (Lua 643): componentactions.ts collects actions from self.components on each query.
  //   self:RegisterComponentActions(name)
  self.onComponentAdded?.(name, loadedcmp);
  if (isDerivedTags(loadedcmp) && self.addTagSource) {
    const stopTags = self.addTagSource(loadedcmp);
    let sources = tagSources.get(self);
    if (!sources) {
      tagSources.set(self, (sources = new Map()));
    }
    sources.set(name, stopTags);
  }
  let callbacks = removals.get(self);
  if (!callbacks) {
    removals.set(self, (callbacks = new Map()));
  }
  const entityCallbacks = callbacks;
  callbacks.set(
    name,
    self.onRemove(() => {
      entityCallbacks.delete(name);
      const removed: Lifecycle = loadedcmp;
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
  // Lua 645: return loadedcmp
  return loadedcmp;
}

/**
 * entityscript.lua:648 EntityScript:RemoveComponent(name): the registration goes before the component's
 * OnRemoveFromEntity (or its task teardown) runs, and the game's hooks from addComponent go with it.
 */
export function removeComponent<Inst extends Owner>(self: Inst, name: ComponentName<Inst>): void {
  // Lua 649: local cmp = self.components[name]
  const cmp: unknown = Reflect.get(self.components, name);
  // Lua 650: cmp
  if (cmp && typeof cmp === 'object') {
    const component: Lifecycle = cmp;
    // Lua 651: self:StopUpdatingComponent(cmp)
    self.StopUpdatingComponent(cmp);
    // Lua 652: self:StopWallUpdatingComponent(cmp)
    self.StopWallUpdatingComponent?.(cmp);
    // Lua 653: self.components[name] = nil
    Reflect.deleteProperty(self.components, name);
    // Not ported (Lua 654): see AddComponent's Lua 611.
    //   self.lower_components_shadow[string.lower(name)] = nil
    tagSources.get(self)?.get(name)?.();
    tagSources.get(self)?.delete(name);
    const callbacks = removals.get(self);
    callbacks?.get(name)?.();
    callbacks?.delete(name);
    if (callbacks?.size === 0) {
      removals.delete(self);
    }
    // Lua 656: cmp.OnRemoveFromEntity, after the entity's removal tore the component down only once, and with
    // OnRemoveEntity, then the task teardown, for a component that has no OnRemoveFromEntity.
    if (tornDown.has(component)) {
      // The entity's removal already tore it down.
    } else if (self.isRemoved && component.OnRemoveEntity) {
      component.OnRemoveEntity();
    } else if (component.OnRemoveFromEntity) {
      // Lua 657: cmp:OnRemoveFromEntity()
      component.OnRemoveFromEntity();
    } else {
      component.dispose?.();
    }
    // Lua 660: self:UnreplicateComponent(name)
    UnreplicateComponent(self, name);
    // Not ported (Lua 661): see AddComponent's Lua 643.
    //   self:UnregisterComponentActions(name)
  }
}
