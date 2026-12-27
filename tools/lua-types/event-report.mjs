// Prints where each event's data comes from for the prefabs named, against EntityEventData (events.mjs).
//   node tools/lua-types/event-report.mjs [--prefab <id>]... [--event <name>]... [--json <file>]
// Without --prefab, every entity; without --event, every event a named prefab hears, or with no prefab every event.
import { writeFileSync } from 'node:fs';

import { eventReport, prefabSetup, scanEvents } from './events.mjs';

const ISSUES = {
  'data-absent': 'declared required, pushed without data',
  'required-absent': 'declared required, left out or nil',
  'required-maybe-nil': 'declared required, the type table finds a value that may be nil (check the path)',
  'undeclared-field': 'pushed, not declared',
  'read-not-pushed': 'read by a listener, neither pushed nor declared: nil from this event',
  'undeclared-event': 'not in EntityEventData',
};

const short = at => at.replace(/^(components|prefabs|stategraphs|brains|behaviours)\//, '');

/** The report of one event as text. */
export function reportText(report, prefab) {
  const { declared } = report;
  const lines = [
    `== ${report.event}${prefab ? ` → ${prefab}` : ''}  (${declared ? `EntityEventData in ${declared.file}${declared.optional ? ', data optional' : ''}` : 'not declared'})`,
    `  ${report.pushes.length} pushes reach it${report.excluded.length ? `, ${report.excluded.length} do not:` : ''}`,
  ];
  for (const excluded of report.excluded) {
    lines.push(`      not: ${short(excluded.at)} (${excluded.receiver})`);
  }
  const shapes = new Map();
  for (const push of report.pushes) {
    const key = push.fields ? 'table' : push.data;
    shapes.set(key, [...(shapes.get(key) ?? []), push]);
  }
  for (const [kind, pushes] of shapes) {
    if (kind !== 'table') {
      lines.push(
        `  ${kind === 'none' ? 'no data' : kind === 'forward' ? 'forwards its own data' : 'data not a table'}: ${pushes.map(push => short(push.at) + (push.text ? ` (${push.text})` : '')).join(', ')}`,
      );
    }
  }
  const tables = report.pushes.filter(push => push.fields).length;
  lines.push('  fields:');
  for (const field of report.fields) {
    const declaredText = field.declared ? (field.declared.optional ? 'optional' : 'required') : 'undeclared';
    const parts = [`${field.name.padEnd(16)} ${declaredText.padEnd(10)} given by ${field.given.length}/${tables}`];
    const literalNil = field.nil.filter(nil => nil.type === 'undefined');
    const maybeNil = field.nil.filter(nil => nil.type !== 'undefined');
    if (literalNil.length) {
      parts.push(`nil: ${literalNil.map(nil => short(nil.at)).join(', ')}`);
    }
    if (maybeNil.length) {
      parts.push(`may be nil: ${maybeNil.map(nil => `${short(nil.at)} (${nil.type})`).join(', ')}`);
    }
    if (field.untyped.length) {
      parts.push(`type unknown at ${field.untyped.length}`);
    }
    if (field.readBy.length) {
      parts.push(`read by ${field.readBy.map(short).join(', ')}`);
    }
    lines.push(`    ${parts.join('; ')}`);
  }
  if (report.listeners.length) {
    lines.push('  listeners:');
    for (const listener of report.listeners) {
      const reads = [...listener.reads.keys()];
      lines.push(
        `    ${short(listener.at)} ${listener.kind}${reads.length ? ` reads ${reads.join(', ')}` : ''}${listener.guarded ? '; tests the data itself' : ''}`,
      );
    }
  }
  if (report.issues.length) {
    lines.push('  issues:');
    for (const issue of report.issues) {
      lines.push(
        `    ${issue.kind}${issue.field ? ` ${issue.field}` : ''}: ${ISSUES[issue.kind]}${issue.at.length ? ` — ${issue.at.map(short).join(', ')}` : ''}`,
      );
    }
  }
  return lines.join('\n');
}

const toJSON = report => ({
  ...report,
  listeners: report.listeners.map(listener => ({ ...listener, reads: Object.fromEntries(listener.reads) })),
  pushes: report.pushes.map(push => ({ ...push, fields: push.fields && Object.fromEntries(push.fields) })),
  declared: report.declared && {
    ...report.declared,
    fields: report.declared.fields && Object.fromEntries(report.declared.fields),
  },
});

if (import.meta.url === `file://${process.argv[1]}`) {
  const sourceRoot = process.env.DST_LUA_ROOT;
  if (!sourceRoot) {
    throw new Error('Set DST_LUA_ROOT to the DST scripts directory');
  }
  const args = process.argv.slice(2);
  const values = flag => args.flatMap((arg, i) => (arg === flag ? [args[i + 1]] : []));
  const scans = scanEvents(sourceRoot);
  const prefabs = values('--prefab');
  const out = [];
  for (const prefab of prefabs.length ? prefabs : [undefined]) {
    const setup = prefab && prefabSetup(scans, prefab);
    if (setup && !setup.files.size) {
      throw new Error(`No prefab file defines ${prefab}`);
    }
    const events = values('--event').length
      ? values('--event')
      : [...new Set(scans.flatMap(scan => scan.listeners.map(listener => listener.event)))].sort();
    for (const event of events) {
      const report = eventReport(scans, event, { setup, sourceRoot });
      if (!values('--event').length && setup && !report.listeners.length) {
        continue;
      }
      out.push({ prefab, report });
      console.log(reportText(report, prefab));
    }
  }
  if (scanEvents.skipped.length) {
    console.log(`\nnot read: ${scanEvents.skipped.join('; ')}`);
  }
  const json = values('--json')[0];
  if (json) {
    writeFileSync(
      json,
      JSON.stringify(
        out.map(({ prefab, report }) => ({ prefab, ...toJSON(report) })),
        null,
        1,
      ),
    );
  }
}
