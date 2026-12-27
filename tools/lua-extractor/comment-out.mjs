/**
 * `--unported <name>`: comment out whole functions of a formatted scaffold, as AGENTS.md asks for a function the port
 * does not implement. Each named module function (`function Name(`), class method (`Name(`, `private Name(`,
 * `static Name(`) or source-function scaffold (`export const Name: LuaSignature = ...`) is commented out from its doc
 * comment through its closing brace, keeping the code's indentation after `//`.
 */

// The start of a function or method definition at the start of a line, and the TS name it defines.
const DEFINITION =
  /^(?<indent>\s*)(?:(?:export\s+)?function\s+(?<fn>[\w$]+)\s*[<(]|export\s+const\s+(?<const>[\w$]+)\s*[:=]|(?:(?:private|static|async|get|set)\s+)*(?<method>[\w$]+)\s*\()/;

/** Each definition in `lines` with its name, indentation and line index. */
function definitions(lines) {
  return lines.flatMap((line, index) => {
    const match = DEFINITION.exec(line);
    if (!match) {
      return [];
    }
    const { indent, fn, const: constant, method } = match.groups;
    // A method is a definition only at class-member indentation, where a call statement cannot start a line.
    const name = fn ?? constant ?? (indent.length > 0 && line.trimEnd().endsWith('{') ? method : undefined);
    return name && !['if', 'for', 'while', 'switch', 'catch', 'function', 'return'].includes(name)
      ? [{ name, indent, index }]
      : [];
  });
}

/** The line range [start, end] of the definition at `index`: its doc comment through its closing brace. */
function range(lines, { indent, index }) {
  let end = index;
  while (end < lines.length && lines[end] !== `${indent}}` && lines[end] !== `${indent}};`) {
    end++;
  }
  if (end === lines.length) {
    throw new Error(`No closing brace for the definition at line ${index + 1}`);
  }
  let start = index;
  if (lines[start - 1]?.trim().endsWith('*/')) {
    start--;
    while (start > 0 && !lines[start].trim().startsWith('/**')) {
      start--;
    }
  }
  return [start, end];
}

/** `text` with each function in `names` commented out whole. Throws for a name the scaffold does not define. */
export function commentOutFunctions(text, names) {
  if (!names.length) {
    return text;
  }
  const lines = text.split('\n');
  const found = definitions(lines);
  for (const name of names) {
    const matches = found.filter(definition => definition.name === name);
    if (matches.length !== 1) {
      const available = [...new Set(found.map(definition => definition.name))].join(', ');
      throw new Error(
        matches.length
          ? `--unported ${name} names ${matches.length} definitions; use the suffixed name of one`
          : `--unported ${name}: the scaffold defines no such function. Available: ${available}`,
      );
    }
    const [start, end] = range(lines, matches[0]);
    const { indent } = matches[0];
    for (let i = start; i <= end; i++) {
      if (lines[i].trim()) {
        lines[i] = `${indent}// ${lines[i].slice(indent.length)}`;
      }
    }
  }
  return lines.join('\n');
}
