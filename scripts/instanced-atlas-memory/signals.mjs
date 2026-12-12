/**
 * --signal-memory: live signal counts in a separate run per save, sized by instances measured once per script run
 * in a heap snapshot of the same Chromium.
 */
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { mb } from './format.mjs';
import { gameCanvas, launchBrowser, openGameFixture, root, startGame, watchGameProblems } from './game.mjs';
import { writeHeapSnapshot } from './heap.mjs';

async function installSignalMemoryProbe(page) {
  await page.addInitScript(() => {
    const widths = { plain: 1, watched: 1, memo: 1, lazy: 1 };
    const references = { plain: [], watched: [], memo: [], lazy: [] };
    globalThis.__signalMemoryProbe = (kind, ...members) => {
      if (members.length !== widths[kind]) {
        throw new Error(`Unexpected signal probe registration for ${kind}`);
      }
      for (const member of members) {
        references[kind].push(new WeakRef(member));
      }
    };
    globalThis.__countLiveSignals = () => {
      const count = kind => {
        const refs = references[kind];
        const width = widths[kind];
        let alive = 0;
        for (let i = 0; i < refs.length; i += width) {
          for (let j = i; j < i + width; j++) {
            if (refs[j].deref()) {
              alive++;
              break;
            }
          }
        }
        return alive;
      };
      let lazyDeclared = 0;
      let lazyUndeclared = 0;
      for (const ref of references.lazy) {
        const lazy = ref.deref();
        if (lazy?.declared) {
          lazyDeclared++;
        } else if (lazy) {
          lazyUndeclared++;
        }
      }
      // A declared LazySignal owns an ordinary backing signal in addition to its public API; a memo holds its own value.
      return {
        plain: count('plain') - lazyDeclared,
        watched: count('watched'),
        memo: count('memo'),
        lazyDeclared,
        lazyUndeclared,
      };
    };
  });
}

async function countLiveSignals(page) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('HeapProfiler.collectGarbage');
    const counts = await page.evaluate(() => globalThis.__countLiveSignals());
    if (Object.values(counts).some(count => !Number.isSafeInteger(count) || count < 0) || !counts.plain) {
      throw new Error('Invalid live signal counts from the fixture');
    }
    return counts;
  } finally {
    await session.detach();
  }
}

async function captureSignalCalibration(page, { baseUrl, signalUrl, lazyUrl, snapshotPath }) {
  const url = baseUrl + '/signal-memory-calibration';
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(url);
  await page.evaluate(
    async ({ signalUrl, lazyUrl }) => {
      const { createSignal, createMemo, watchSignal } = await import(signalUrl);
      const { LazySignal } = await import(lazyUrl);
      const stop = () => {};
      const source = { get: () => 0, value: 0 };
      // Populate enough instances for V8 to settle the object layout used by the factories.
      globalThis.__signalCalibration = Array.from({ length: 256 }, () => {
        const declared = new LazySignal(0);
        declared.get();
        return [createSignal(0), watchSignal(source, stop), createMemo(source.get), declared, new LazySignal(0)];
      });
    },
    { signalUrl, lazyUrl },
  );
  const session = await page.context().newCDPSession(page);
  try {
    await writeHeapSnapshot(session, snapshotPath);
  } finally {
    await session.detach();
  }
}

function summarizeSignalMemory(counts, calibration, sites) {
  const kinds = {};
  let count = 0;
  let estimatedBytes = 0;
  for (const [kind, live] of Object.entries(counts)) {
    const sample = calibration.kinds[kind];
    if (sample?.count !== 256 || !(sample.p50Bytes > 0)) {
      throw new Error(`Unexpected signal calibration for ${kind}`);
    }
    const representativeBytes = sample.p50Bytes;
    kinds[kind] = { count: live, representativeBytes, estimatedBytes: live * representativeBytes };
    count += live;
    estimatedBytes += kinds[kind].estimatedBytes;
  }
  // The uninstrumented game profile gives an independent estimate of direct allocations in the signal implementation.
  const sampledModuleBytes = sites
    .filter(({ site }) => /\bpackages\/signals\/src\/(?:lazySignal|signal)\.(?:js|ts):\d/.test(site))
    .reduce((sum, { bytes }) => sum + bytes, 0);
  return { total: { count, estimatedBytes }, kinds, sampledModuleBytes };
}

async function measureSignalCalibration(options, baseUrl) {
  const directory = mkdtempSync(join(options.heapProfileDir, '.signal-memory-'));
  const snapshotPath = join(directory, 'calibration.heapsnapshot');
  try {
    const browser = await launchBrowser(options);
    try {
      const page = await browser.newPage();
      await captureSignalCalibration(page, {
        baseUrl,
        signalUrl: '/packages/signals/src/signal.ts',
        lazyUrl: '/packages/signals/src/lazySignal.ts',
        snapshotPath,
      });
    } finally {
      await browser.close();
    }
    const { stdout } = await promisify(execFile)(process.execPath, [
      join(root, 'scripts/heap-snapshot-analyze.mjs'),
      snapshotPath,
      '--signals',
    ]);
    return JSON.parse(stdout);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

async function measureSignalCounts(options, save, baseUrl) {
  const browser = await launchBrowser(options);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const problems = watchGameProblems(page);
    await installSignalMemoryProbe(page);
    await openGameFixture(page, save, baseUrl);
    await startGame(page);
    await page.locator(gameCanvas).waitFor({ timeout: 600_000 });
    await delay(options.heapSettle);
    const counts = await countLiveSignals(page);
    if (problems.length) {
      throw new Error(problems.join('; '));
    }
    return counts;
  } finally {
    await browser.close();
  }
}

/**
 * Live signals of each save after a full GC, estimated from the heap profile's `sites`. The calibration run happens
 * once, on the first call.
 */
export function createSignalMemoryRun(options, baseUrl) {
  let calibration;
  return async (save, sites) => {
    calibration ??= await measureSignalCalibration(options, baseUrl);
    const counts = await measureSignalCounts(options, save, baseUrl);
    return summarizeSignalMemory(counts, calibration, sites);
  };
}

export function signalMemoryMarkdown({ total, kinds, sampledModuleBytes }) {
  const rows = [
    ['合计', total],
    ['普通 signal', kinds.plain],
    ['watchSignal', kinds.watched],
    ['createMemo', kinds.memo],
    ['已声明的 LazySignal（含底层 signal）', kinds.lazyDeclared],
    ['未声明的 LazySignal', kinds.lazyUndeclared],
  ];
  return [
    '### Signal 内存（完整 GC 后）',
    '',
    '独立启动同一存档，以弱引用统计存活实例。每类在同版本 Chromium 中构造 256 个实例，从小型堆快照取实现开销的中位数。基础总量按实测数量乘以典型大小估算，业务值、用户回调、独立 effect 对象和额外订阅开销另计。',
    '',
    '| 类型 | 存活数量 | 典型实现开销（B／个） | 估算基础总量（MiB） |',
    '| --- | ---: | ---: | ---: |',
    ...rows.map(
      ([name, { count, estimatedBytes, representativeBytes }]) =>
        `| ${name} | ${count} | ${representativeBytes ?? '-'} | ${mb(estimatedBytes)} |`,
    ),
    '',
    `原始游戏堆中，直接归于 signal 实现文件的存活分配采样估计为 ${mb(sampledModuleBytes)} MiB，覆盖依赖登记及 effect 等分配点。`,
    '',
  ];
}
