/** Lua's `x = SpawnPrefab(id)` as code: the TS spawner takes the position that Lua gives the entity in a later statement. */
import { COLLAPSE_SIZES, isWorldFx as isWorldFxId } from './lua-api-types.mjs';
import { stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { isInstance, valueCode } from './scaffold-types.mjs';
import { ownerMember } from './ts-components.mjs';
import { variableOf } from './lua-bindings.mjs';

/** What the global `SpawnPrefab` returns, and so the type of a name or field that holds it. */
export const SPAWNED = Object.freeze({ kind: 'entity', type: 'PrefabInstance | undefined', optional: true });

/** A vector expression as code, or undefined if a part of it is not known. */
function vectorCode(node, { bindingOf, read, hole }) {
  const entity = methodCall(node, 'GetPosition')?.entity;
  if (entity) {
    const binding = bindingOf(entity);
    return isInstance(binding) ? `${read(binding)}.getPosition()` : undefined;
  }
  const written = valueCode(
    node,
    bindingOf,
    read,
    Object.assign(() => '', hole),
    'vector',
  );
  return written.open || !written.named ? undefined : written.code;
}

/**
 * A coordinate of a position that the code has read. It is in world units, so it has no `kind`: arithmetic with the DST
 * lengths of the Lua keeps its hole.
 */
const COORDINATE = Object.freeze({ type: 'number', coordinate: true });

/**
 * `local x, y, z = e.Transform:GetWorldPosition()` of a known entity, or `v:Get()` of a known vector: `{ code, names }` with the bindings of its names,
 * or undefined. `isFree(name)` says whether the code can declare the name.
 */
export function positionLocals({ variables, init }, { bindingOf, read, hole, isFree }) {
  const source = init.length === 1 ? methodCall(init[0], 'GetWorldPosition', 'Transform')?.entity : undefined;
  const entity = source && bindingOf(source);
  const got = init.length === 1 && !source ? methodCall(init[0], 'Get') : undefined;
  const vector = got?.args.length === 0 ? vectorCode(got.entity, { bindingOf, read, hole }) : undefined;
  const names = variables.map(({ name }) => name);
  if (
    (!isInstance(entity) && vector === undefined) ||
    names.length < 2 ||
    names.length > 3 ||
    new Set(names).size !== names.length ||
    !names.every(isFree)
  ) {
    return undefined;
  }
  const fields = names.map((name, index) => (name === 'xyz'[index] ? name : `${'xyz'[index]}: ${name}`));
  return {
    code: `let { ${fields.join(', ')} } = ${vector ?? `${read(entity)}.getPosition()`};`,
    names: names.map(name => ({ ...COORDINATE, name })),
  };
}

/** The prefab of `SpawnPrefab(id)`. A call with a skin is another: the TS spawner takes none. */
function spawnedPrefab(node) {
  return node?.type === 'CallExpression' &&
    node.base.type === 'Identifier' &&
    node.base.name === 'SpawnPrefab' &&
    !node.base.isLocal &&
    node.arguments.length === 1
    ? node.arguments[0]
    : undefined;
}

/** The statement `target.Transform:SetScale(x, y, z)` in `fn` with number literals: `{ statement, scale }`. */
function scaleStatement(fn, target) {
  let found;
  walkLua(fn, node => {
    const call = node.type === 'CallStatement' ? methodCall(node.expression, 'SetScale', 'Transform') : undefined;
    if (call && call.args.length === 3 && isSame(call.entity, target)) {
      const values = call.args.map(arg =>
        arg.type === 'NumericLiteral'
          ? String(arg.value)
          : arg.type === 'UnaryExpression' && arg.operator === '-' && arg.argument.type === 'NumericLiteral'
            ? `-${arg.argument.value}`
            : undefined,
      );
      found = values.includes(undefined) ? found : { statement: node, scale: `[${values.join(', ')}]` };
    }
  });
  return found;
}

/** The statement `target:SetMaterial("x")` in `fn` with a literal material: `{ statement, material }`. */
function materialStatement(fn, target) {
  let found;
  walkLua(fn, node => {
    const call = node.type === 'CallStatement' ? methodCall(node.expression, 'SetMaterial') : undefined;
    const [material] = call?.args ?? [];
    if (call && call.args.length === 1 && isSame(call.entity, target) && material.type === 'StringLiteral') {
      found = { statement: node, material: stringValue(material) };
    }
  });
  return found;
}

/** A number literal, or a negated one, as code. */
function numberCode(node) {
  if (node?.type === 'NumericLiteral') {
    return String(node.value);
  }
  return node?.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'NumericLiteral'
    ? `-${node.argument.value}`
    : undefined;
}

/**
 * The statements of `fn` that tie `target` to other entities, which WorldFx.attach takes:
 * `target.entity:SetParent(p.entity)`, `target.entity:AddFollower()` and
 * `target.Follower:FollowSymbol(t.GUID, "symbol", x, y, z)` with number literals. `{ parent, follow, statements }`, where
 * `parent` and `follow.target` are nodes; undefined when it has neither, or a call of these shapes takes other arguments.
 */
function attachment(fn, target) {
  let parent;
  let follow;
  let addFollower;
  let other = false;
  const statements = [];
  walkLua(fn, node => {
    if (node.type !== 'CallStatement') {
      return;
    }
    const setParent = methodCall(node.expression, 'SetParent', 'entity');
    const add = methodCall(node.expression, 'AddFollower', 'entity');
    const symbol = methodCall(node.expression, 'FollowSymbol', 'Follower');
    const [first, name, ...offset] = (setParent ?? symbol)?.args ?? [];
    if (setParent && isSame(setParent.entity, target)) {
      const ok = setParent.args.length === 1 && first.type === 'MemberExpression' && first.identifier.name === 'entity';
      other ||= !ok || parent !== undefined;
      parent = ok ? first.base : parent;
      statements.push(node);
    } else if (add && isSame(add.entity, target)) {
      other ||= add.args.length !== 0 || addFollower;
      addFollower = true;
      statements.push(node);
    } else if (symbol && isSame(symbol.entity, target)) {
      const xyz = offset.map(numberCode);
      const ok =
        first?.type === 'MemberExpression' &&
        first.identifier.name === 'GUID' &&
        name?.type === 'StringLiteral' &&
        xyz.length <= 3 &&
        !xyz.includes(undefined);
      other ||= !ok || follow !== undefined;
      follow = ok ? { target: first.base, symbol: stringValue(name), xyz } : follow;
      statements.push(node);
    }
  });
  if (other || (!parent && !follow) || !!follow !== !!addFollower) {
    return undefined;
  }
  return { parent, follow, statements };
}

/**
 * Whether world_fx.ts plays the prefab, an fx.lua effect or a structure collapse: its spawner returns no entity, and no
 * other one knows the prefab. `luaRoot` is the DST scripts directory.
 */
function isWorldFxPrefab(prefab, luaRoot) {
  return (prefab.type === 'StringLiteral' && isWorldFxId(stringValue(prefab), luaRoot)) || !!collapseSize(prefab);
}

/** The size WorldFx.collapse takes for a structure_collapse_fx.lua prefab, or undefined for another one. */
const collapseSize = prefab => (prefab.type === 'StringLiteral' ? COLLAPSE_SIZES.get(stringValue(prefab)) : undefined);

/** `x.field:Method(...)` or `x:Method(...)`, without `field`: `{ entity: x, args }`. */
function methodCall(node, method, field) {
  if (
    node?.type !== 'CallExpression' ||
    node.base.type !== 'MemberExpression' ||
    node.base.indexer !== ':' ||
    node.base.identifier.name !== method
  ) {
    return undefined;
  }
  const receiver = node.base.base;
  if (!field) {
    return { entity: receiver, args: node.arguments };
  }
  return receiver.type === 'MemberExpression' && receiver.identifier.name === field
    ? { entity: receiver.base, args: node.arguments }
    : undefined;
}

/**
 * `child.entity:SetParent(parent.entity)` as `child.entityParent = parent`, and nil as undefined, for a known child. A
 * parent that is not known is a hole.
 */
export function parentAssignment(node, { bindingOf, read, hole }) {
  const call = methodCall(node, 'SetParent', 'entity');
  const child = call && bindingOf(call.entity);
  if (!isInstance(child) || call.args.length !== 1) {
    return undefined;
  }
  const [entity] = call.args;
  const target = `${read(child)}.entityParent`;
  if (entity.type === 'NilLiteral') {
    return { code: `${target} = undefined;` };
  }
  const isEntity = entity.type === 'MemberExpression' && entity.identifier.name === 'entity';
  const parent = isEntity ? bindingOf(entity.base) : undefined;
  return isInstance(parent)
    ? { code: `${target} = ${read(parent)};` }
    : { code: `${target} = ${hole(node.loc.start.line, 'PrefabInstance')};`, open: true };
}

/** Whether two nodes are the same variable, or the same field of one. */
function isSame(node, other) {
  if (node.type === 'MemberExpression' && other.type === 'MemberExpression') {
    return node.indexer === '.' && node.identifier.name === other.identifier.name && isSame(node.base, other.base);
  }
  const id = variableOf(node);
  return id !== undefined && id === variableOf(other);
}

/** The statements that run after `statement` inside the function `body`, up to the loop it is in: one list per block. */
function followingBlocks(body, statement) {
  const index = body.findIndex(({ range }) => range[0] <= statement.range[0] && statement.range[1] <= range[1]);
  const found = body[index];
  const rest = body.slice(index + 1);
  if (!found || found === statement) {
    return [rest];
  }
  if (found.type === 'IfStatement' || found.type === 'DoStatement') {
    const blocks = found.clauses?.map(clause => clause.body) ?? [found.body];
    const inner = blocks.find(block =>
      block.some(({ range }) => range[0] <= statement.range[0] && statement.range[1] <= range[1]),
    );
    return inner ? [...followingBlocks(inner, statement), rest] : [];
  }
  return found.body ? followingBlocks(found.body, statement) : [];
}

/** The body of `if x then` or `if x ~= nil then` without another branch. */
function presentBody(statement, target) {
  if (statement.type !== 'IfStatement' || statement.clauses.length !== 1) {
    return undefined;
  }
  const { condition, body } = statement.clauses[0];
  const tested =
    condition.type === 'BinaryExpression' && condition.operator === '~=' && condition.right.type === 'NilLiteral'
      ? condition.left
      : condition;
  return isSame(tested, target) ? body : undefined;
}

/**
 * The first statement in `statements` that places `target`: `{ at }` is the call's arguments for `SetPosition` and
 * `{ parent }` the entity for `SetParent`. A statement that assigns it or may leave the block ends the search with null.
 */
function placement(statements, target) {
  for (const statement of statements) {
    const position = methodCall(statement.expression, 'SetPosition', 'Transform');
    if (position && isSame(position.entity, target)) {
      return { statement, at: position.args };
    }
    const parent = methodCall(statement.expression, 'SetParent', 'entity');
    if (parent && isSame(parent.entity, target)) {
      const [entity] = parent.args;
      return { statement, parent: entity?.type === 'MemberExpression' ? entity.base : undefined };
    }
    const present = presentBody(statement, target);
    if (present) {
      const inner = placement(present, target);
      if (inner !== undefined) {
        return inner;
      }
    } else if (
      !['CallStatement', 'LocalStatement', 'AssignmentStatement'].includes(statement.type) ||
      statement.variables?.some(variable => isSame(variable, target))
    ) {
      return null;
    }
  }
  return undefined;
}

/** What a function does to its own variables, apart from the functions inside it. */
function functionFacts(fn) {
  const positions = new Map();
  const changed = new Set();
  const declared = new Map();
  const inner = [];
  walkLua(fn, node => {
    if (node !== fn && node.type === 'FunctionDeclaration') {
      inner.push(node.range);
    }
  });
  const isInside = ({ range }) => inner.some(([start, end]) => start <= range[0] && range[1] <= end);
  walkLua(fn, node => {
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach(variable => changed.add(variableOf(variable)));
    }
    if (node.type === 'LocalStatement') {
      node.variables.forEach(variable => declared.set(variableOf(variable), node.range[0]));
    }
    const moves = methodCall(node, 'SetPosition', 'Transform') ?? methodCall(node, 'Teleport', 'Physics');
    if (moves) {
      changed.add(variableOf(moves.entity));
    }
    if (node.type === 'LocalStatement' && node.variables.length === 3 && node.init.length === 1 && !isInside(node)) {
      const source = methodCall(node.init[0], 'GetWorldPosition', 'Transform')?.entity;
      if (source) {
        node.variables.forEach((variable, index) => positions.set(variableOf(variable), { source, index, node }));
      }
    }
  });
  changed.delete(undefined);
  return { positions, changed, declared };
}

/**
 * Writes the statements of the function `fn` that spawn a prefab. `bindingOf(node)` finds what is known of a node,
 * `read(binding)` writes it, `hole` is the one of scaffoldFunctionBody, `entities()` lists the known names and
 * `ownWorld()` is the `world` parameter of a function that makes an entity.
 */
export function createSpawnWriter(fn, { bindingOf, read, hole, ownWorld, entities, luaRoot }) {
  const isWorldFx = prefab => isWorldFxPrefab(prefab, luaRoot);
  let facts;
  let spawnStart;
  const placed = new Map();
  // Statements a spawn took besides its position: fx:SetMaterial, fx.Transform:SetScale.
  const materials = new Map();
  /** A fact about a variable holds at the spawn only if nothing in the function changes it. */
  const isFixed = node => node.type === 'Identifier' && !facts.changed.has(variableOf(node));
  /** Its name means the same variable at the spawn: it is not declared after it. */
  const isKnown = node => isFixed(node) && !(facts.declared.get(variableOf(node)) > spawnStart);
  const positionOf = node => {
    const binding = isKnown(node) ? bindingOf(node) : undefined;
    return isInstance(binding) && !binding.optional && !binding.unbound ? `${read(binding)}.getPosition()` : undefined;
  };
  const vector = node => {
    const binding = isKnown(node) ? bindingOf(node) : undefined;
    return binding?.kind === 'vector' && !binding.optional ? read(binding) : undefined;
  };
  const argumentsPosition = args => {
    if (args.length === 1) {
      const entity = methodCall(args[0], 'GetWorldPosition', 'Transform')?.entity;
      if (entity) {
        return positionOf(entity);
      }
      const got = methodCall(args[0], 'Get')?.entity;
      const source = got && methodCall(got, 'GetPosition')?.entity;
      return source ? positionOf(source) : got && vector(got);
    }
    if (args.length !== 3) {
      return undefined;
    }
    const parts = args.map(arg => (isFixed(arg) ? facts.positions.get(variableOf(arg)) : undefined));
    if (parts.every((part, index) => part && part.node === parts[0].node && part.index === index)) {
      return positionOf(parts[0].source);
    }
    const isVector = args.every(
      (arg, index) =>
        arg.type === 'MemberExpression' && arg.identifier.name === 'xyz'[index] && isSame(arg.base, args[0].base),
    );
    return isVector ? vector(args[0].base) : undefined;
  };
  /** `{ code, statement }` of the position; `statement` is the SetPosition that only repeats it. */
  const position = (statement, target) => {
    const [own, ...outer] = followingBlocks(fn.body, statement);
    for (const [index, block] of [own ?? [], ...outer].entries()) {
      const found = placement(block, target);
      if (found) {
        const code = found.at ? argumentsPosition(found.at) : found.parent && positionOf(found.parent);
        return { code, statement: code && found.at && index === 0 ? found.statement : undefined };
      }
      if (found === null) {
        break;
      }
    }
    return {};
  };
  /**
   * The call that spawns `prefab` at the position `at`, as code: `{ code, open }`. An effect of world_fx.ts goes through
   * the world of an entity, and any other prefab through the global SpawnPrefab.
   */
  const spawnCall = (prefab, at, world, line, material, scale) => {
    const name = bindingOf(prefab);
    const id =
      prefab.type === 'StringLiteral'
        ? JSON.stringify(stringValue(prefab))
        : name?.kind === 'string'
          ? read(name)
          : undefined;
    if (!isWorldFx(prefab)) {
      return {
        code: `SpawnPrefab(${id ?? hole(line, 'string')}, ${at ?? hole(line, 'Vector3')})`,
        open: id === undefined || at === undefined,
      };
    }
    const own = world ? undefined : ownWorld();
    const services = world ? `${read(world)}.worldServices?.` : `${own ?? hole(line, 'PrefabWorldContext')}.`;
    const size = collapseSize(prefab);
    if (size) {
      // structure_collapse_fx.lua: the material the spawner then sets (fx:SetMaterial) picks its sound.
      const extra = material ? `, ${JSON.stringify(material)}` : '';
      return {
        code: `${services}fx?.collapse?.(${JSON.stringify(size)}, ${at ?? hole(line, 'Vector3')}${extra})`,
        open: !(world || own) || at === undefined,
      };
    }
    // WorldFx.spawn takes the scale the spawner then gives the effect's Transform.
    const scaled = scale ? `, ${scale}` : '';
    return {
      code: `${services}fx?.spawn(${id ?? hole(line, 'string')}, ${at ?? hole(line, 'Vector3')}${scaled})`,
      open: !(world || own) || id === undefined || at === undefined,
    };
  };
  /** A known entity at the spawn, as code, or undefined. */
  const entityCode = node => {
    const binding = node && isKnown(node) ? bindingOf(node) : undefined;
    return isInstance(binding) && !binding.optional && !binding.unbound ? read(binding) : undefined;
  };
  /** `fx?.attach?.(id, { parent, follow, scale })`, or undefined when an entity it is tied to is not known. */
  const attachCall = (prefab, { parent, follow }, world, line, scale) => {
    const own = world ? undefined : ownWorld();
    if (prefab.type !== 'StringLiteral' || !(world || own)) {
      return undefined;
    }
    const services = world ? `${read(world)}.worldServices?.` : `${own}.`;
    const parentCode = parent && entityCode(parent);
    const followTarget = follow && entityCode(follow.target);
    if ((parent && !parentCode) || (follow && !followTarget)) {
      return undefined;
    }
    const parts = [
      ...(parentCode ? [`parent: ${parentCode}`] : []),
      ...(follow
        ? [
            `follow: { ${[
              `target: ${followTarget}`,
              `symbol: ${JSON.stringify(follow.symbol)}`,
              ...follow.xyz.map((value, index) => `${'xyz'[index]}: ${value}`).filter(part => !part.endsWith(': 0')),
            ].join(', ')} }`,
          ]
        : []),
      ...(scale ? [`scale: ${scale}`] : []),
    ];
    return { code: `${services}fx?.attach?.(${JSON.stringify(stringValue(prefab))}, { ${parts.join(', ')} })` };
  };
  /** `setPosition(x, 0, z)` for three arguments, with a hole for each that is neither a read coordinate nor 0. */
  const setPosition = args => {
    const parts = args.map(arg => {
      const binding = bindingOf(arg);
      return binding?.coordinate ? binding.name : arg.type === 'NumericLiteral' && arg.value === 0 ? '0' : undefined;
    });
    const written = parts.map((part, index) => part ?? hole(args[index].loc.start.line, 'number'));
    return { code: `setPosition(${written.join(', ')})`, open: parts.includes(undefined) };
  };
  /** The position of a call that runs here, where nothing can have changed it since. */
  const positionHere = args => {
    const got = args.length === 1 ? methodCall(args[0], 'Get') : undefined;
    const vectorHere = got?.args.length === 0 ? vectorCode(got.entity, { bindingOf, read, hole }) : undefined;
    return vectorHere ?? argumentsPosition(args);
  };
  return {
    /**
     * The call statement `x.Transform:SetPosition(...)` as code, of a known entity to a known position. For
     * `SpawnPrefab(id).Transform:SetPosition(x, y, z)` the chain stays: the spawner also needs the position, where it
     * registers the entity, and returns it for `setPosition`. An effect of world_fx.ts, whose spawner returns nothing,
     * and a position that is one value are the spawn at that position. Undefined for any other.
     */
    place(statement) {
      const move = methodCall(statement.expression, 'SetPosition', 'Transform');
      const parented = methodCall(statement.expression, 'SetParent', 'entity');
      facts ??= functionFacts(fn);
      spawnStart = statement.range[0];
      // SpawnPrefab(id).entity:SetParent(p.entity) of an effect: WorldFx.attach with that parent.
      const chained = parented && spawnedPrefab(parented.entity);
      const [parentEntity] = parented?.args ?? [];
      if (chained && isWorldFx(chained) && !collapseSize(chained) && parented.args.length === 1) {
        const known = entities().filter(binding => isInstance(binding) && !binding.optional);
        const world = known.find(binding => !binding.unbound);
        const parent =
          parentEntity.type === 'MemberExpression' && parentEntity.identifier.name === 'entity'
            ? parentEntity.base
            : undefined;
        const call = parent && attachCall(chained, { parent }, world, statement.loc.start.line);
        return call && { code: `${call.code};` };
      }
      if (!move) {
        return undefined;
      }
      const prefab = spawnedPrefab(move.entity);
      if (prefab) {
        const known = entities().filter(binding => isInstance(binding) && !binding.optional);
        // Three coordinates without an entity to spawn at stay the draft of the chain.
        if (!known.length && (isWorldFx(prefab) || move.args.length === 3)) {
          return undefined;
        }
        const world = known.find(binding => !binding.unbound);
        const call = spawnCall(prefab, positionHere(move.args), world, statement.loc.start.line);
        if (move.args.length !== 3 || isWorldFx(prefab)) {
          return { ...call, code: `${call.code};` };
        }
        const moved = setPosition(move.args);
        return { code: `${call.code}?.${moved.code};`, open: call.open || moved.open };
      }
      const entity = bindingOf(move.entity);
      if (!isInstance(entity)) {
        return undefined;
      }
      const moved = move.args.length === 3 ? setPosition(move.args) : undefined;
      if (moved && !moved.open) {
        return { code: `${read(entity)}.${moved.code};` };
      }
      const at = positionHere(move.args);
      return at && { code: `${read(entity)}.copyPosition(${at});` };
    },
    /** The SetPosition that a spawn written before it has made. */
    placedBy: statement => placed.get(statement),
    /** `{ line, part }` of `fx:SetMaterial(...)` or `fx.Transform:SetScale(...)` that a spawn written before it took. */
    takenBy: statement => materials.get(statement),
    /**
     * `target = SpawnPrefab(id)`: `{ code }` of the value, or `{ statement }` for an effect of world_fx.ts that the Lua
     * only places. Undefined for an effect when no entity in scope leads to the world, or when the Lua goes on to use it.
     */
    write(statement, target, value) {
      const prefab = spawnedPrefab(value);
      const holder = target.type === 'MemberExpression' ? bindingOf(target.base) : undefined;
      const known = [holder, ...entities()].filter(binding => isInstance(binding) && !binding.optional);
      // A prefab's fn gets its world from the port: its own entity has none yet (create-entity.mjs).
      const world = known.find(binding => !binding.unbound);
      if (!prefab || (!known.length && isWorldFx(prefab))) {
        return undefined;
      }
      facts ??= functionFacts(fn);
      spawnStart = statement.range[0];
      const line = value.loc.start.line;
      const at = position(statement, target);
      if (isWorldFx(prefab)) {
        let uses = 0;
        walkLua(fn, node => {
          uses += node.type === 'Identifier' && isSame(node, target) ? 1 : 0;
        });
        // A collapse may also have its material set, `fx:SetMaterial("wood")`, which WorldFx.collapse takes, and
        // another effect its scale, `fx.Transform:SetScale(x, y, z)`, which WorldFx.spawn takes.
        const setMaterial = collapseSize(prefab) ? materialStatement(fn, target) : undefined;
        const setScale = collapseSize(prefab) ? undefined : scaleStatement(fn, target);
        // Or it is tied to entities, fx.entity:SetParent and fx.Follower:FollowSymbol, which WorldFx.attach takes.
        const attached = !collapseSize(prefab) && !at.statement ? attachment(fn, target) : undefined;
        if (statement.type === 'LocalStatement' && attached) {
          if (uses !== 1 + attached.statements.length + (setScale ? 1 : 0)) {
            return undefined;
          }
          const call = attachCall(prefab, attached, world, line, setScale?.scale);
          if (!call) {
            return undefined;
          }
          for (const taken of [...attached.statements, ...(setScale ? [setScale.statement] : [])]) {
            materials.set(taken, { line, part: 'attachment fx.attach' });
          }
          return { statement: `${call.code};` };
        }
        if (statement.type !== 'LocalStatement' || !at.statement || uses !== 2 + (setMaterial || setScale ? 1 : 0)) {
          return undefined;
        }
        placed.set(at.statement, line);
        if (setMaterial) {
          materials.set(setMaterial.statement, { line, part: 'material fx.collapse' });
        }
        if (setScale) {
          materials.set(setScale.statement, { line, part: 'scale fx.spawn' });
        }
        const call = spawnCall(prefab, at.code, world, line, setMaterial?.material, setScale?.scale);
        return { statement: `${call.code};` };
      }
      if (at.statement) {
        placed.set(at.statement, line);
      }
      return spawnCall(prefab, at.code, world, line);
    },
  };
}

/** The instances that only unported prefabs have, by the variable that holds one: each callback's first parameter, or local. */
export function fieldOwners(callbacks) {
  const owners = new Map();
  for (const [fn, { instance }] of callbacks) {
    if (instance?.members.every(({ from }) => !from)) {
      owners.set(variableOf(fn.type === 'Identifier' ? fn : fn.parameters[0]), instance);
    }
  }
  return owners;
}

/** Every assignment to a field in the file: name → `[{ target, value }]`. */
export function fieldWrites(chunk) {
  const writes = new Map();
  walkLua(chunk, node => {
    if (node.type !== 'AssignmentStatement') {
      return;
    }
    node.variables.forEach((target, index) => {
      if (target.type === 'MemberExpression') {
        const { name } = target.identifier;
        writes.set(name, [...(writes.get(name) ?? []), { target, value: node.init[index] }]);
      }
    });
  });
  return writes;
}

/**
 * Declares the fields of unported prefabs that only ever hold a spawned prefab or nil: sets `spawned`, their names, on
 * the members of the callbacks' instances and `fields`, what scaffoldFunctionBody knows of them, on the instances.
 */
export function declareSpawnedFields(chunk, callbacks, luaRoot) {
  const owners = fieldOwners(callbacks);
  for (const [name, found] of fieldWrites(chunk)) {
    const isSpawned = ({ value }) => spawnedPrefab(value) && !isWorldFxPrefab(spawnedPrefab(value), luaRoot);
    const taken = ['PrefabInstance', 'ItemEntity'].some(owner => ownerMember(`${owner}.${name}`));
    if (
      taken ||
      !found.some(isSpawned) ||
      !found.every(({ value }) => value?.type === 'NilLiteral' || spawnedPrefab(value))
    ) {
      continue;
    }
    for (const { target } of found.filter(isSpawned)) {
      for (const member of owners.get(variableOf(target.base))?.members ?? []) {
        (member.spawned ??= new Set()).add(name);
      }
    }
  }
  for (const instance of owners.values()) {
    const [first, ...others] = instance.members.map(({ spawned }) => spawned ?? new Set());
    const shared = [...first].filter(name => others.every(names => names.has(name)));
    instance.fields = new Map(shared.map(name => [name, SPAWNED]));
  }
}
