import { WritableSignal } from '../../signals/src/signal';
import type { AnyPrefabInstance } from './prefabInstance';

/** Lua's print: one line of stdout. */
export type Print = (line: string) => void;

/** mainfunctions.lua debug_entity: the entity the console's commands act on. */
let debug_entity: AnyPrefabInstance | undefined;

/** mainfunctions.lua 646-648. */
export function GetDebugEntity(): AnyPrefabInstance | undefined {
  return debug_entity;
}

/** mainfunctions.lua 650-660. */
export function SetDebugEntity(inst: AnyPrefabInstance | undefined): void {
  // Not ported (Lua 651-653, 656): entity:SetSelected, the engine's selection highlight.
  // Lua 654-659
  debug_entity = inst?.isValid() ? inst : undefined;
}

type Entity = Pick<AnyPrefabInstance, 'isValid'> & { entityId?: string; prefab?: string; inlimbo?: boolean };

/** value.IsValid and type(value.IsValid) == "function" */
function isEntity(value: unknown): value is Entity {
  return typeof value === 'object' && value !== null && 'isValid' in value && typeof value.isValid === 'function';
}

/**
 * Lua's tostring. An entity is entityscript.lua 415-417's "GUID - prefab(LIMBO)"; where Lua prints a table's address,
 * this names the object's class and, for a collection, its size.
 */
export function tostring(value: unknown): string {
  if (value === undefined || value === null) {
    return 'nil';
  }
  if (isEntity(value) && value.prefab !== undefined) {
    return `${value.entityId ?? '?'} - ${value.prefab}${value.inlimbo ? '(LIMBO)' : ''}`;
  }
  if (typeof value === 'function') {
    return `function: ${value.name || 'anonymous'}`;
  }
  if (typeof value !== 'object') {
    return String(value);
  }
  // What Lua keeps in the field itself, read without subscribing to it.
  if (value instanceof WritableSignal) {
    return `WritableSignal(${tostring(value.value)})`;
  }
  // vector3.lua Vector3:__tostring
  if ((value as { isVector3?: boolean }).isVector3) {
    const { x, y, z } = value as { x: number; y: number; z: number };
    return `(${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`;
  }
  if (Array.isArray(value)) {
    return `Array(${value.length})`;
  }
  const name = (Object.getPrototypeOf(value) as object | null)?.constructor?.name || 'Object';
  return value instanceof Map || value instanceof Set ? `${name}(${value.size})` : name;
}

/** The loop DumpComponent (Lua 6-17) and DumpEntity (Lua 24-35) share. Lua's tables hold no nil fields. */
function dumpFields(owner: object, indent: string, print: Print): void {
  // An object's own fields: its class's methods and accessors stay on the prototype, so no accessor runs here.
  for (const [name, value] of Object.entries(owner) as [string, unknown][]) {
    if (value === undefined) {
      continue;
    }
    if (typeof value === 'function') {
      // debug.getinfo's source and line have no counterpart in JavaScript; the function's name stands for them.
      print(`${indent}${name} = function - ${value.name || 'anonymous'}`);
    } else if (isEntity(value)) {
      print(`${indent}${name} = ${tostring(value)} (valid:${value.isValid()})`);
    } else {
      print(`${indent}${name} = ${tostring(value)}`);
    }
  }
}

/** debughelpers.lua 5-18. */
export function DumpComponent(comp: object, print: Print): void {
  dumpFields(comp, '      ', print);
}

/** debughelpers.lua 20-42. */
export function DumpEntity(ent: AnyPrefabInstance, print: Print): void {
  // Lua 21
  print(`============ Dumping entity ${tostring(ent)} ============`);
  // Not ported (Lua 22): print(ent.entity:GetDebugString()), which is the engine's.
  // Lua 23
  print('------------------------------------------------------------');
  // Lua 24-35
  dumpFields(ent, '   ', print);
  // Lua 36
  print('------------------------------------------------------------');
  // Lua 37-40
  for (const [i, v] of Object.entries(ent.components) as [string, object | undefined][]) {
    if (v) {
      print(`   Dumping component ${i}`);
      DumpComponent(v, print);
    }
  }
  // Lua 41
  print('============================================================');
}

// Not ported (Lua 44-54): DumpUpvalues(func). JavaScript cannot read a closure's variables, as debug.getupvalue does;
// a debugger shows them under the function's [[Scopes]].
