// The parameters a Lua function gets when the project calls it back: a function stored in an entity slot that
// PrefabInstance declares (`inst.OnEntitySleep = fn`, called as `OnEntitySleep(inst)`), or passed to a method of a
// ported component (`equippable:SetOnEquip(fn)`, called as `(inst, owner)`). The TS checker reads the declared
// callback type, through aliases and type parameters (which read as their constraints), and each parameter becomes
// one of the types the solver tells apart: an entity, a number, a string or a boolean; anything else is unknown.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PREFAB_INSTANCE = 'packages/prefab/src/prefabInstance.ts';

let checker;
let program;
let entityType;
let itemType;
/** One program over the files a callback type can come from, with the package's own options. */
function load(path) {
  const full = join(root, path);
  if (!program?.getSourceFile(full)) {
    const config = ts.readConfigFile(join(root, 'packages/prefab/tsconfig.json'), ts.sys.readFile);
    const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, join(root, 'packages/prefab'));
    const files = new Set([...(program?.getRootFileNames() ?? []), join(root, PREFAB_INSTANCE), full]);
    program = ts.createProgram({ rootNames: [...files], options: { ...options, noEmit: true }, oldProgram: program });
    checker = program.getTypeChecker();
    // Types of the old checker do not compare with the new one's.
    entityType = undefined;
  }
  return program.getSourceFile(full);
}

const ITEM_ENTITY = 'packages/inventory/src/entity.ts';
const classType = (path, name) => {
  const node = load(path).statements.find(s => ts.isClassDeclaration(s) && s.name?.text === name);
  return checker.getDeclaredTypeOfSymbol(checker.getSymbolAtLocation(node.name));
};

/** Whether a declared type is a view of an entity: a PrefabInstance fits it, or it names only members of one or of an item. */
function isEntity(type) {
  if (!entityType) {
    load(ITEM_ENTITY);
    entityType = classType(PREFAB_INSTANCE, 'PrefabInstance');
    itemType = classType(ITEM_ENTITY, 'ItemEntity');
  }
  const names = checker.getPropertiesOfType(type).map(property => property.name);
  // A view that asks more of a component than the base declares still only names an entity's members.
  return (
    names.length > 0 &&
    (checker.isTypeAssignableTo(entityType, type) ||
      names.every(name => checker.getPropertyOfType(entityType, name) || checker.getPropertyOfType(itemType, name)))
  );
}
/** The solver's name for a declared parameter type, or 'unknown'. */
function simpleType(type) {
  const constraint = type.isTypeParameter() ? (checker.getBaseConstraintOfType(type) ?? type) : type;
  const parts = (constraint.isUnion() ? constraint.types : [constraint]).filter(
    part => !(part.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Void)),
  );
  if (!parts.length) {
    return 'unknown';
  }
  const kinds = new Set(
    parts.map(part => {
      if (part.flags & ts.TypeFlags.NumberLike) {
        return 'number';
      }
      if (part.flags & ts.TypeFlags.StringLike) {
        return 'string';
      }
      if (part.flags & ts.TypeFlags.BooleanLike) {
        return 'boolean';
      }
      // An entity, whatever narrower view of one the project names (`EquippableInst`, `SleeperInst`).
      return isEntity(part) ? 'PrefabInstance' : 'unknown';
    }),
  );
  return kinds.size === 1 ? [...kinds][0] : 'unknown';
}

/** The parameters of the one call signature of a function type, as simple types; undefined for other types. */
function signatureParameters(type, self) {
  const callable = (type.isUnion() ? type.types : [type]).filter(part => part.getCallSignatures().length);
  const signatures = callable.flatMap(part => part.getCallSignatures());
  if (signatures.length !== 1) {
    return undefined;
  }
  const types = signatures[0].parameters.flatMap(parameter => {
    const declared = checker.getTypeOfSymbol(parameter);
    // A rest parameter of a tuple (`LuaFn<[inst: Inst, owner: Owner]>`) is that many parameters.
    const isRest =
      parameter.valueDeclaration &&
      ts.isParameter(parameter.valueDeclaration) &&
      parameter.valueDeclaration.dotDotDotToken;
    return isRest && checker.isTupleType(declared) ? checker.getTypeArguments(declared) : [declared];
  });
  // `inst: this` in a PrefabInstance slot is the entity itself.
  return types.map(type => (self && type.isThisType ? 'PrefabInstance' : simpleType(type)));
}

function classMember(path, className, name) {
  const source = load(path);
  const node = source?.statements.find(s => ts.isClassDeclaration(s) && s.name?.text === className);
  const symbol = node && checker.getSymbolAtLocation(node.name);
  const type = symbol && checker.getDeclaredTypeOfSymbol(symbol);
  return type && checker.getPropertyOfType(type, name);
}

const slots = new Map();
/**
 * The parameters PrefabInstance calls the function of an entity slot with, for a slot it declares as an optional
 * method or a function property (`OnEntitySleep(inst: this)`, `OnSave(inst: this, data)`); undefined otherwise.
 */
export function slotParameters(name) {
  if (!slots.has(name)) {
    const member = classMember(PREFAB_INSTANCE, 'PrefabInstance', name);
    const declaration = member?.valueDeclaration;
    const isCallback =
      declaration &&
      (ts.isMethodDeclaration(declaration) || ts.isPropertyDeclaration(declaration)) &&
      !!declaration.questionToken &&
      !(ts.isMethodDeclaration(declaration) && declaration.body);
    slots.set(name, isCallback ? signatureParameters(checker.getTypeOfSymbol(member), true) : undefined);
  }
  return slots.get(name);
}

const methods = new Map();
/**
 * The parameters a ported component calls a function back with, when it is the `index`th argument of `method` of
 * the class `className` in `path`: the declared function type of that parameter. Undefined when the parameter is not
 * a function type with one signature.
 */
export function callbackParameters(path, className, method, index) {
  const key = `${path}#${className}.${method}#${index}`;
  if (!methods.has(key)) {
    const member = classMember(path, className, method);
    const signatures = member ? checker.getTypeOfSymbol(member).getCallSignatures() : [];
    const parameter = signatures.length === 1 ? signatures[0].parameters[index] : undefined;
    methods.set(key, parameter ? signatureParameters(checker.getTypeOfSymbol(parameter), false) : undefined);
  }
  return methods.get(key);
}
