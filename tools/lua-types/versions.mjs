// Assignment versions and narrowing: which assignments of a parameter or local can reach each read of it, and what
// the conditions around the read narrow its value to. Each assignment of a variable is a version of it (a parameter's
// value on entry is version 0), so `local a = x a = Vector3() return a` reads only the second, and a read in
// `if x ~= nil then … end` is no nil.
//
// The walk follows execution order through each function: the branches of an `if` merge where they meet, a branch that
// returns does not reach what follows (`if not x then return end`), and a loop is entered with every assignment its
// body makes already possible. A closure reads an enclosing function's variable at any of its versions, and a variable
// a closure assigns, or any variable of a function with a goto, has its reads at every version.
//
// Narrowing comes from `x`, `not x`, `x ~= nil`, `x == nil` and `type(x) == "<type>"`, combined with `and`, `or` and
// `not`, in the branches of an `if`, the body of a `while`, and the right side of `and` and `or`.
import { childNodes, stringValue } from '../lua-extractor/lua-eval.mjs';
import { walkLua } from '../lua-extractor/lua-source.mjs';

/**
 * The versions of the variables of `functions` (node → entry). `ownerOf(binding)` is the id of the function that
 * declares a binding (bindings.get(identifier)), undefined for one that is no parameter or local of a function.
 * Returns
 *   defs:  identifier that assigns a variable → its version (1, 2, … in source order)
 *   reads: identifier that reads a variable → { versions: number[] | null (every version), narrow?: string }, where
 *          narrow is 'truthy', 'nonnil' or 'type:<Lua type>'
 */
export function assignVersions(chunk, functions, bindings, ownerOf) {
  const defs = new Map();
  const reads = new Map();
  const gotoFunctions = new Set();
  // The variables whose reads see every version.
  const unversioned = new Set();
  const counts = new Map();
  walkLua(chunk, (node, within) => {
    const entry = within && functions.get(within);
    for (const identifier of definedBy(node)) {
      const binding = bindings.get(identifier);
      if (!binding || !ownerOf(binding)) {
        continue;
      }
      const version = (counts.get(binding) ?? 0) + 1;
      counts.set(binding, version);
      defs.set(identifier, version);
      if (ownerOf(binding) !== entry?.id) {
        unversioned.add(binding);
      }
    }
    if (node.type === 'GotoStatement' && entry) {
      gotoFunctions.add(entry.id);
    }
  });

  for (const [node, entry] of functions) {
    analyze(node, entry);
  }
  return { defs, reads };

  function analyze(fn, entry) {
    const own = binding => !gotoFunctions.has(entry.id) && ownerOf(binding) === entry.id && !unversioned.has(binding);
    const defsIn = new Map();
    /** The versions each variable of the function gets anywhere in `node`, but in nested functions. */
    function assignedIn(node) {
      if (!defsIn.has(node)) {
        const found = new Map();
        const visit = child => {
          for (const identifier of definedBy(child)) {
            const binding = bindings.get(identifier);
            if (binding && own(binding)) {
              found.set(binding, new Set([...(found.get(binding) ?? []), defs.get(identifier)]));
            }
          }
          if (child.type !== 'FunctionDeclaration' || child === node) {
            childNodes(child).forEach(visit);
          }
        };
        visit(node);
        defsIn.set(node, found);
      }
      return defsIn.get(node);
    }

    const state = { defs: new Map(), narrows: new Map() };
    fn.parameters.forEach(param => {
      const binding = bindings.get(param);
      if (binding) {
        state.defs.set(binding, new Set([0]));
      }
    });
    block(fn.body, state);

    function block(statements, start) {
      let current = clone(start);
      for (const statement of statements) {
        if (!current) {
          // Unreachable code still has reads: they see what was possible before the block.
          current = clone(start);
        }
        current = step(statement, current);
      }
      return current;
    }

    /** The state after `node` from the state before it, null where no path goes on. */
    function step(node, st) {
      switch (node.type) {
        case 'LocalStatement':
          node.init.forEach(init => expr(init, st));
          node.variables.forEach(variable => define(variable, st));
          return st;
        case 'AssignmentStatement':
          node.init.forEach(init => expr(init, st));
          node.variables.forEach(variable => {
            if (variable.type === 'Identifier') {
              define(variable, st);
            } else {
              expr(variable, st);
            }
          });
          return st;
        case 'FunctionDeclaration':
          if (node.identifier?.type === 'Identifier') {
            define(node.identifier, st);
          } else if (node.identifier) {
            expr(node.identifier, st);
          }
          return st;
        case 'IfStatement': {
          let rest = st;
          const outs = [];
          let otherwise = false;
          for (const clause of node.clauses) {
            if (clause.type === 'ElseClause') {
              outs.push(block(clause.body, rest));
              otherwise = true;
              break;
            }
            expr(clause.condition, rest);
            outs.push(block(clause.body, narrowed(rest, narrowsOf(clause.condition, true))));
            rest = narrowed(rest, narrowsOf(clause.condition, false));
          }
          if (!otherwise) {
            outs.push(rest);
          }
          return merge(outs);
        }
        case 'WhileStatement': {
          const entry = enterLoop(node, st);
          expr(node.condition, entry);
          block(node.body, narrowed(entry, narrowsOf(node.condition, true)));
          return entry;
        }
        case 'RepeatStatement': {
          const entry = enterLoop(node, st);
          const end = block(node.body, entry);
          expr(node.condition, end ?? entry);
          return entry;
        }
        case 'ForNumericStatement':
        case 'ForGenericStatement': {
          (node.iterators ?? [node.start, node.end, node.step]).filter(Boolean).forEach(init => expr(init, st));
          const entry = enterLoop(node, st);
          const inner = clone(entry);
          (node.variables ?? [node.variable]).forEach(variable => define(variable, inner));
          block(node.body, inner);
          return entry;
        }
        case 'DoStatement':
          return block(node.body, st);
        case 'ReturnStatement':
          node.arguments.forEach(arg => expr(arg, st));
          return null;
        case 'BreakStatement':
        case 'GotoStatement':
          return null;
        default:
          childNodes(node).forEach(child => expr(child, st));
          return st;
      }
    }

    /** A loop is entered with every assignment its body makes possible, and none of the narrowing they undo. */
    function enterLoop(node, st) {
      const entry = clone(st);
      for (const [binding, versions] of assignedIn(node)) {
        entry.defs.set(binding, new Set([...(entry.defs.get(binding) ?? []), ...versions]));
        entry.narrows.delete(binding);
      }
      return entry;
    }

    function define(identifier, st) {
      const binding = bindings.get(identifier);
      if (binding && own(binding) && defs.has(identifier)) {
        st.defs.set(binding, new Set([defs.get(identifier)]));
        st.narrows.delete(binding);
      }
    }

    /** Record the reads of an expression, in the order Lua evaluates it. */
    function expr(node, st) {
      if (!node) {
        return;
      }
      if (node.type === 'Identifier') {
        const binding = bindings.get(node);
        if (!binding || !ownerOf(binding)) {
          return;
        }
        if (own(binding) && st.defs.has(binding)) {
          const narrow = st.narrows.get(binding);
          reads.set(node, { versions: [...st.defs.get(binding)].sort((a, b) => a - b), ...(narrow ? { narrow } : {}) });
        } else {
          reads.set(node, { versions: null });
        }
        return;
      }
      if (node.type === 'FunctionDeclaration') {
        // A nested function is its own walk; its name is a field or global here.
        if (node.identifier && node.identifier.type !== 'Identifier') {
          expr(node.identifier, st);
        }
        return;
      }
      if (node.type === 'LogicalExpression') {
        expr(node.left, st);
        expr(node.right, narrowed(st, narrowsOf(node.left, node.operator === 'and')));
        return;
      }
      childNodes(node).forEach(child => expr(child, st));
    }

    /** What `condition` being truthy (`truth`) or falsy says of the function's variables: binding → narrow. */
    function narrowsOf(condition, truth) {
      const found = new Map();
      const variable = node => {
        const binding = node?.type === 'Identifier' && bindings.get(node);
        return binding && own(binding) ? binding : undefined;
      };
      switch (condition.type) {
        case 'Identifier': {
          const binding = variable(condition);
          if (binding && truth) {
            found.set(binding, 'truthy');
          }
          break;
        }
        case 'UnaryExpression':
          if (condition.operator === 'not') {
            return narrowsOf(condition.argument, !truth);
          }
          break;
        case 'BinaryExpression': {
          const { left, right, operator } = condition;
          if (operator !== '==' && operator !== '~=') {
            break;
          }
          // `x ~= nil` is true, or `x == nil` false: x is no nil.
          const sure = (operator === '~=') === truth;
          const [nilSide, other] = left.type === 'NilLiteral' ? [left, right] : [right, left];
          if (nilSide.type === 'NilLiteral' && variable(other) && sure) {
            found.set(variable(other), 'nonnil');
            break;
          }
          // `type(x) == "string"` is true, or `type(x) ~= "string"` false: x is a string.
          const [call, literal] = left.type === 'CallExpression' ? [left, right] : [right, left];
          const name = stringValue(literal);
          const isType =
            call.type === 'CallExpression' &&
            call.base.type === 'Identifier' &&
            call.base.name === 'type' &&
            !call.base.isLocal &&
            call.arguments.length === 1;
          if (isType && name && variable(call.arguments[0]) && operator === (truth ? '==' : '~=')) {
            found.set(variable(call.arguments[0]), `type:${name}`);
          }
          break;
        }
        case 'LogicalExpression': {
          // Both sides of a true `and` are true; both sides of a false `or` are false.
          if ((condition.operator === 'and') === truth) {
            for (const side of [condition.left, condition.right]) {
              for (const [binding, narrow] of narrowsOf(side, truth)) {
                found.set(binding, narrow);
              }
            }
          }
          break;
        }
      }
      return found;
    }
  }
}

/** The identifiers a statement assigns as variables, in source order. */
function definedBy(node) {
  switch (node.type) {
    case 'LocalStatement':
    case 'AssignmentStatement':
      return node.variables.filter(variable => variable.type === 'Identifier');
    case 'FunctionDeclaration':
      return node.identifier?.type === 'Identifier' ? [node.identifier] : [];
    case 'ForNumericStatement':
      return [node.variable];
    case 'ForGenericStatement':
      return node.variables;
    default:
      return [];
  }
}

function clone(st) {
  return (
    st && { defs: new Map([...st.defs].map(([binding, set]) => [binding, new Set(set)])), narrows: new Map(st.narrows) }
  );
}

function narrowed(st, narrows) {
  const next = clone(st);
  for (const [binding, narrow] of narrows) {
    next.narrows.set(binding, narrow);
  }
  return next;
}

/** Where branches meet: any version of each, and only the narrowing all agree on. */
function merge(states) {
  const live = states.filter(Boolean);
  if (!live.length) {
    return null;
  }
  const [first, ...rest] = live;
  const result = clone(first);
  for (const st of rest) {
    for (const [binding, versions] of st.defs) {
      result.defs.set(binding, new Set([...(result.defs.get(binding) ?? []), ...versions]));
    }
    for (const [binding, narrow] of result.narrows) {
      if (st.narrows.get(binding) !== narrow) {
        result.narrows.delete(binding);
      }
    }
  }
  // A narrowing a state lacks the variable of says nothing either.
  for (const st of rest) {
    for (const binding of [...result.narrows.keys()]) {
      if (!st.narrows.has(binding)) {
        result.narrows.delete(binding);
      }
    }
  }
  return result;
}
