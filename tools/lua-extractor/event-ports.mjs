/** What becomes of a Lua event in TS: which are reported in another way, and which no TS code pushes yet. */
import { readdirSync, readFileSync } from 'node:fs';

const ANIMATION =
  "the engine's event has no TS pusher after a plain PlayAnimation: pass fn as the `complete` of inst.sprite.playOnce(clip, complete), or bind inst.AnimState.BindPlayback first, which pushes it";
const NETWORK =
  'it reports a replicated net variable, which the single-process port does not have: call fn where the port writes the value';

/** How the port writes a listener of an event that TS does not push, or undefined for an ordinary event. */
export function eventPort(event) {
  if (event === 'animover' || event === 'animqueueover') {
    return ANIMATION;
  }
  return event?.endsWith('dirty') ? NETWORK : undefined;
}

const PUSH = /(?:push\w*|emit\w*|dispatch\w*)(?:\?\.)?\(\s*(?:[\w.]+,\s*)?((?:[^;(){}]*\? *)?'\w+'(?: *: *'\w+')?)/gi;
let pushed;

/** Whether some TS source pushes the event. */
export function isPushed(event) {
  if (!pushed) {
    pushed = new Set();
    for (const text of tsSources()) {
      for (const [, names] of text.matchAll(PUSH)) {
        names.match(/'\w+'/g).forEach(name => pushed.add(name.slice(1, -1)));
      }
    }
  }
  return pushed.has(event);
}

/** The text of every TS source of the project, without tests and generated files. */
export function* tsSources() {
  for (const folder of ['packages', 'src']) {
    for (const file of sources(new URL(`../../${folder}/`, import.meta.url))) {
      yield readFileSync(file, 'utf8');
    }
  }
}

function* sources(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!['node_modules', 'tests', 'dist', 'generated'].includes(entry.name)) {
        yield* sources(new URL(`${entry.name}/`, folder));
      }
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      yield new URL(entry.name, folder);
    }
  }
}
