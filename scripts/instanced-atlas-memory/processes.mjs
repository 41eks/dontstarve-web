import { readdirSync, readFileSync } from 'node:fs';

/** Chromium processes below this node process, by `--type` (the browser itself is "browser"), with their RSS. */
export function chromiumProcesses() {
  if (process.platform !== 'linux') {
    return undefined;
  }
  const parents = new Map(),
    info = new Map();
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) {
      continue;
    }
    try {
      const stat = readFileSync(`/proc/${name}/stat`, 'utf8');
      // The command name may hold spaces and parentheses: fields start after the last ")".
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      const pid = Number(name);
      parents.set(pid, Number(fields[1]));
      const cmdline = readFileSync(`/proc/${name}/cmdline`, 'utf8');
      const rss = /VmRSS:\s+(\d+) kB/.exec(readFileSync(`/proc/${name}/status`, 'utf8'));
      info.set(pid, { cmdline, rssBytes: rss ? Number(rss[1]) * 1024 : 0 });
    } catch {
      // Exited while reading.
    }
  }
  const byType = {};
  for (const [pid, { cmdline, rssBytes }] of info) {
    let ancestor = parents.get(pid);
    while (ancestor && ancestor !== process.pid) {
      ancestor = parents.get(ancestor);
    }
    if (ancestor !== process.pid || !/chrom/i.test(cmdline)) {
      continue;
    }
    const type = /--type=([a-z-]+)/.exec(cmdline)?.[1] ?? 'browser';
    byType[type] = (byType[type] ?? 0) + rssBytes;
  }
  return byType;
}

/** Samples the Chromium processes every `interval` ms until stopped; returns the timeline and per-type peaks. */
export function sampleProcesses(started, interval = 500) {
  const timeline = [],
    peaks = {};
  const sample = () => {
    const byType = chromiumProcesses();
    if (!byType) {
      return;
    }
    timeline.push({ ms: Date.now() - started, ...byType });
    for (const [type, bytes] of Object.entries(byType)) {
      if (!peaks[type] || bytes > peaks[type].bytes) {
        peaks[type] = { bytes, ms: Date.now() - started };
      }
    }
  };
  const timer = setInterval(sample, interval);
  sample();
  return {
    stop() {
      clearInterval(timer);
      sample();
      return { timeline, peaks, final: timeline.at(-1) };
    },
  };
}
