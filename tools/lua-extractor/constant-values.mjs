/**
 * The values of the constants that a scaffold's code reads, `TUNING.PIG_HEALTH` and `FOODTYPE.VEGGIE`, which
 * lua-signatures.mjs gets by running the scripts. The code has the value; the Lua source above it has the name.
 */
import { luaSignatures } from './lua-signatures.mjs';
import { walkLua } from './lua-source.mjs';

/** The number of a frame and the angles, as the calculation that gives them. `DEGREES` is an import. */
const CALCULATED = new Map([
  ['FRAMES', '(1 / 30)'],
  ['PI', 'Math.PI'],
  ['PI2', '(2 * Math.PI)'],
  ['TWOPI', '(2 * Math.PI)'],
]);
/** The project's EquipmentKind for the Lua slots. It has none for EQUIPSLOTS.BEARD. */
const EQUIPMENT_KINDS = new Map([
  ['EQUIPSLOTS.HANDS', 'hand'],
  ['EQUIPSLOTS.BODY', 'body'],
  ['EQUIPSLOTS.HEAD', 'head'],
]);

/** TUNING names of a length or speed in DST units, `DIVINING_MAXDIST`, which the port converts; not `WALK_SPEED_MULT`. */
const LENGTH = /(?:DIST|DISTANCE|DISTSQ|DSQ|RANGE|RADIUS|SPEED|HEIGHT|OFFSET|SPACING|(?:^|[._])RAD)(?=$|[._])/;
const FACTOR = /MULT|SCALE|PERCENT|CHANCE|ANGLE|DAMAGE|TIME/;

/** `TUNING.PIG_HEALTH` for a chain of named fields on a global; undefined for any other expression. */
export function globalPath(node) {
  if (node.type === 'Identifier') {
    return node.isLocal ? undefined : node.name;
  }
  const base = node.type === 'MemberExpression' && node.indexer === '.' ? globalPath(node.base) : undefined;
  return base && `${base}.${node.identifier.name}`;
}

const isConstantPath = path => /^[A-Z][A-Z0-9_]*\./.test(path ?? '');

/** Whether an expression reads a field of a table of constants, `TUNING.X` or `2 * TUNING.X`. */
export function readsConstant(node) {
  let found = false;
  walkLua(node, part => {
    found ||= part.type === 'MemberExpression' && isConstantPath(globalPath(part));
  });
  return found;
}

const assignments = new Map();
/** The paths that a file assigns, which are no constants there. */
function assignedPaths(source) {
  if (!assignments.has(source)) {
    const found = source.matchAll(/(?:^|[\s;,])([A-Z][A-Z0-9_]*(?:\.\w+)*)[ \t]*=(?!=)/g);
    assignments.set(source, new Set([...found].map(([, path]) => path)));
  }
  return assignments.get(source);
}

/**
 * The constant that `node` reads, as a binding whose name is its value: `{ name: '250', kind: 'number', type: 'number',
 * constant: 'TUNING.PIG_HEALTH' }`, with `setting` when a world setting can change it. `ACTIONS.CHOP` is the action's
 * name, and `EQUIPSLOTS.HANDS` the project's `hand`. Numbers outside TUNING are ids and masks, which the project has its
 * own of. Undefined for them, for any other node, and until loadLuaConstants has run the scripts under `luaRoot`.
 * A length is undefined too, unless the caller converts it (`inDstUnits`).
 */
export function constantValue(node, luaRoot, source, inDstUnits = false) {
  const path = ['Identifier', 'MemberExpression'].includes(node.type) ? globalPath(node) : undefined;
  if (path === undefined || assignedPaths(source).has(path)) {
    return undefined;
  }
  if (CALCULATED.has(path)) {
    return { name: CALCULATED.get(path), kind: 'number', type: 'number', constant: path };
  }
  const [table, field, ...nested] = path.split('.');
  const found = isConstantPath(path) ? luaSignatures(luaRoot)?.constant(path) : undefined;
  if (!found) {
    return undefined;
  }
  if (table === 'EQUIPSLOTS') {
    const kind = EQUIPMENT_KINDS.get(path);
    return kind && { name: JSON.stringify(kind), kind: 'string', type: 'string', constant: path };
  }
  if (table === 'ACTIONS' && found.type === 'Action' && !nested.length) {
    return { name: JSON.stringify(field), type: 'Action', constant: path };
  }
  const { type, value, setting } = found;
  if (
    value === undefined ||
    (type !== 'string' && table !== 'TUNING') ||
    (type === 'number' && !Number.isFinite(value))
  ) {
    return undefined;
  }
  if (type === 'number' && !inDstUnits && LENGTH.test(path) && !FACTOR.test(path)) {
    return undefined;
  }
  // `-(-1)` and `x - -1`.
  const name = type === 'number' && value < 0 ? `(${value})` : JSON.stringify(value);
  return { name, kind: type, type, constant: path, setting };
}

/** A note for each constant in `node` whose value is only the default of a world setting. */
export function settingNotes(node, luaRoot, source) {
  const paths = new Set();
  walkLua(node, part => {
    const found = constantValue(part, luaRoot, source);
    if (found?.setting) {
      paths.add(found.constant);
    }
  });
  return [...paths].map(path => `// Constant: a world setting can change ${path}; the value is the default.`);
}
