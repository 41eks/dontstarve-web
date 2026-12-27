/**
 * --heap-profile-dir: a separate browser run per save that samples the page's main-thread heap while it loads and
 * settles, then records the allocation sites still live after a full GC.
 */
import { closeSync, openSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { mb, seconds } from './format.mjs';
import { gameCanvas, launchBrowser, openGameFixture, root, startGame, watchGameProblems } from './game.mjs';

const pollMs = 500;
const samplingInterval = 32 * 1024;
const measurements = ['usedSize', 'totalSize', 'backingStorageSize', 'embedderHeapUsedSize'];

function allocationSites(profile, root) {
  const sites = new Map();
  const visit = node => {
    if (node.selfSize) {
      const { functionName, url, lineNumber, columnNumber } = node.callFrame;
      const path = URL.canParse(url) ? new URL(url).pathname.replace(`/@fs${root}`, '') : url;
      const location = path && lineNumber >= 0 ? `${path}:${lineNumber + 1}:${columnNumber + 1}` : path;
      const site = `${functionName || '(anonymous)'}${location ? ` (${location})` : ''}`;
      sites.set(site, (sites.get(site) ?? 0) + node.selfSize);
    }
    for (const child of node.children) {
      visit(child);
    }
  };
  visit(profile.head);
  return [...sites].map(([site, bytes]) => ({ site, bytes })).sort((a, b) => b.bytes - a.bytes);
}

export async function writeHeapSnapshot(session, path) {
  const fd = openSync(path, 'wx');
  let writeError;
  const addChunk = ({ chunk }) => {
    if (!writeError) {
      try {
        writeFileSync(fd, chunk);
      } catch (error) {
        writeError = error;
      }
    }
  };
  session.on('HeapProfiler.addHeapSnapshotChunk', addChunk);
  try {
    await session.send('HeapProfiler.takeHeapSnapshot');
    if (writeError) {
      throw writeError;
    }
  } finally {
    session.off('HeapProfiler.addHeapSnapshotChunk', addChunk);
    closeSync(fd);
  }
}

/** Profile only the page target's isolate. Worker targets and GPU allocations are outside its heap. */
async function profileMainThreadHeap({ page, start, loaded, settle, path, root }) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('HeapProfiler.startSampling', { samplingInterval });
    const started = performance.now();
    const timeline = [];
    const read = async phase => {
      const usage = await session.send('Runtime.getHeapUsage');
      const sample = { ms: Math.round(performance.now() - started), phase, ...usage };
      timeline.push(sample);
      return sample;
    };
    const baseline = await read('baseline');
    let phase = 'loading';
    let pending, pollError;
    const timer = setInterval(() => {
      if (!pending && !pollError) {
        pending = read(phase)
          .catch(error => {
            pollError = error;
          })
          .finally(() => {
            pending = undefined;
          });
      }
    }, pollMs);
    let load;
    try {
      await start();
      await loaded();
      phase = 'settling';
      load = await read('loaded');
      await delay(settle);
    } finally {
      clearInterval(timer);
      await pending;
    }
    if (pollError) {
      throw pollError;
    }
    const beforeGc = await read('beforeGc');
    const gameSamples = timeline.slice(1);
    const peaks = Object.fromEntries(
      measurements.map(metric => {
        const peak = gameSamples.reduce((best, point) => (point[metric] > best[metric] ? point : best));
        return [metric, { bytes: peak[metric], ms: peak.ms, phase: peak.phase }];
      }),
    );
    await session.send('HeapProfiler.collectGarbage');
    const afterGc = await read('afterGc');
    const { profile } = await session.send('HeapProfiler.stopSampling');
    const sites = allocationSites(profile, root);
    if (!sites.length) {
      throw new Error('Chrome returned no live heap allocation samples');
    }
    writeFileSync(path, JSON.stringify(profile));
    return {
      profile: basename(path),
      pollMs,
      samplingInterval,
      sampleCount: profile.samples.length,
      baseline,
      load,
      beforeGc,
      afterGc,
      peaks,
      sites,
      timeline,
    };
  } finally {
    await session.detach();
  }
}

const HEAP_METRICS = [
  ['usedSize', 'V8 已用堆'],
  ['totalSize', 'V8 已分配堆'],
  ['backingStorageSize', 'ArrayBuffer 与外部字符串后备存储'],
  ['embedderHeapUsedSize', 'Blink 已用 GC 堆'],
];

export async function measureHeap(options, save, baseUrl, path) {
  const browser = await launchBrowser(options);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const problems = watchGameProblems(page);
    await openGameFixture(page, save, baseUrl);
    const heap = await profileMainThreadHeap({
      page,
      start: () => startGame(page),
      loaded: () => page.locator(gameCanvas).waitFor({ timeout: 600_000 }),
      settle: options.heapSettle,
      path,
      root,
    });
    if (problems.length) {
      throw new Error(problems.join('; '));
    }
    return heap;
  } finally {
    await browser.close();
  }
}

export function mainThreadHeapMarkdown(heap, settle) {
  const { profile, pollMs, samplingInterval, sampleCount, baseline, load, beforeGc, afterGc, peaks, sites } = heap;
  return [
    '### 主线程内存',
    '',
    `独立启动同一存档，每 ${pollMs} ms 查询页面主线程 isolate，加载完成后继续采样 ${seconds(settle)}。峰值取游戏 bootstrap 开始后的观测值。后台 worker、GPU 与渲染进程 RSS 由其他指标衡量。`,
    '',
    '| 指标（MiB） | 启动前 | 加载完成 | 观测峰值（启动后时间） | 稳定后 GC 前 | 完整 GC 后 |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...HEAP_METRICS.map(
      ([metric, name]) =>
        `| ${name} | ${mb(baseline[metric])} | ${mb(load[metric])} | ${mb(peaks[metric].bytes)}（${seconds(peaks[metric].ms)}） | ` +
        `${mb(beforeGc[metric])} | ${mb(afterGc[metric])} |`,
    ),
    '',
    `完整 GC 后的 V8 存活对象分配位置按估算字节排序，平均采样间隔为 ${samplingInterval / 1024} KiB，共 ${sampleCount} 个样本。完整分配栈见 \`${profile}\`。`,
    '',
    '| 分配位置 | 估算存活大小（MiB） |',
    '| --- | ---: |',
    ...sites.slice(0, 15).map(({ site, bytes }) => `| ${site.replaceAll('|', '&#124;')} | ${mb(bytes)} |`),
    '',
  ];
}
