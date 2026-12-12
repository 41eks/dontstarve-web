import os from 'node:os';
import { largestPage, summarize } from './atlas.mjs';
import { creatureProfileMarkdown } from './creatures.mjs';
import { mb, seconds, size } from './format.mjs';
import { mainThreadHeapMarkdown } from './heap.mjs';
import { signalMemoryMarkdown } from './signals.mjs';

/** One save's measurement as plain text on stdout. */
export function printText(options, result) {
  const { appearances, total, pageCount, composed, accumulation, partTables, avoided } = summarize(result);
  const { batches, frameTiming, processes, peak } = result;
  const lines = [
    `save: ${result.save}   loaded in ${result.loadMs === undefined ? '(not loaded)' : seconds(result.loadMs)}`,
    `composed atlas pages and part tables now: ${size(total)} in ${pageCount} pages for ${composed} appearances ` +
      `and ${partTables.length} part tables ` +
      `(${result.appearances.length - composed - partTables.length} seen without either, ${result.queued} queued)`,
    `part tables: ${size(partTables.reduce((sum, { bytes }) => sum + bytes, 0))} instead of ${size(avoided)} composed` +
      (partTables.length
        ? ` (${partTables.map(({ builds, animation }) => `${builds.join('+') || '?'} / ${animation}`).join(', ')})`
        : ''),
    `composed atlas pages at the peak: ${size(peak.bytes)} at ${seconds(peak.ms)}`,
    `transient accumulation target while composing the largest page: ${size(accumulation)}`,
    `InstancedMesh batches: ${batches.meshes} meshes, ${batches.instances} drawn of ${batches.capacity} slots, ` +
      `${size(batches.attributeBytes ?? 0)} of instance attributes`,
  ];
  if (frameTiming) {
    lines.push(
      `${frameTiming.frames} rendered frames in ${seconds(frameTiming.sampleMs)} (${frameTiming.fps.toFixed(1)} FPS)`,
    );
  }
  if (processes.final) {
    for (const type of ['gpu-process', 'renderer']) {
      if (processes.peaks[type]) {
        lines.push(
          `${type} RSS: peak ${size(processes.peaks[type].bytes)} at ${seconds(processes.peaks[type].ms)}, ` +
            `final ${size(processes.final[type] ?? 0)}`,
        );
      }
    }
  }
  if (result.renderer) {
    lines.push(
      `renderer after GC: RSS ${result.renderer.rssAfterGc ? size(result.renderer.rssAfterGc) : '?'}, ` +
        `private footprint ${size(result.renderer.privateFootprint)}: ` +
        result.renderer.allocators.map(({ path, bytes }) => `${path} ${size(bytes)}`).join(', '),
    );
  }
  if (result.mainThreadHeap) {
    const { afterGc, peaks, sites, profile } = result.mainThreadHeap;
    lines.push(
      `main-thread V8 used heap: sampled peak ${size(peaks.usedSize.bytes)} at ${seconds(peaks.usedSize.ms)}, ` +
        `after full GC ${size(afterGc.usedSize)}; live allocation profile: ${profile}`,
      ...sites.slice(0, 5).map(({ site, bytes }) => `  ${size(bytes)}  ${site}`),
    );
  }
  if (result.mainThreadHeap?.signals) {
    const { count, estimatedBytes } = result.mainThreadHeap.signals.total;
    lines.push(`live signals: ${count}, estimated base implementation size ${size(estimatedBytes)}`);
  }
  for (const spot of result.creatures ?? []) {
    lines.push(
      `next to ${spot.group} of ${spot.total} ${spot.prefab} (${spot.awake} awake): ${spot.frames.fps} FPS, ` +
        `p95 ${spot.frames.p95} ms; updateAABB outside World.step ${spot.offStepAabbMsPerSec} ms/s, ` +
        `src/scenePrefabs ${spot.scenePrefabsMsPerSec} ms/s`,
    );
  }
  lines.push(
    '',
    `${'MB'.padStart(8)} ${'pages'.padStart(5)} ${'page size'.padStart(11)} ${'frames'.padStart(6)} ` +
      `${'ents'.padStart(5)} ${'parts'.padStart(5)} ${'table KB'.padStart(8)}  build / clip`,
  );
  const listed = appearances.filter(({ composed }) => composed);
  for (const appearance of options.top > 0 ? listed.slice(0, options.top) : listed) {
    lines.push(
      `${mb(appearance.bytes).padStart(8)} ${String(appearance.pages.length).padStart(5)} ` +
        `${largestPage(appearance.pages).padStart(11)} ${String(appearance.frames).padStart(6)} ` +
        `${String(appearance.entities).padStart(5)} ${String(appearance.maxParts).padStart(5)} ` +
        `${(appearance.partTableBytes / 1024).toFixed(0).padStart(8)}  ` +
        `${appearance.builds.join('+') || '?'} / ${appearance.animation}`,
    );
  }
  if (result.problems.length) {
    lines.push('', 'problems:', ...result.problems.map(problem => `  ${problem}`));
  }
  process.stdout.write(`${lines.join('\n')}\n\n`);
}

/** The Markdown report of every measured save. */
export function markdown(options, results) {
  const cpu = os.cpus()[0]?.model ?? 'unknown CPU';
  const lines = [
    '# InstancedMesh 帧率与内存分析',
    '',
    `由 \`node scripts/instanced-atlas-memory.mjs ${process.argv.slice(2).join(' ')}\` 生成。`,
    '',
    '## 环境',
    '',
    `- 主机：${os.hostname()}，${cpu} × ${os.cpus().length}，内存 ${(os.totalmem() / 1024 ** 3).toFixed(1)} GB，${os.platform()} ${os.release()}`,
    `- 浏览器：${options.headed ? 'Chromium' : 'headless Chromium'} ${results[0]?.browser ?? '?'}，GL：${results[0]?.gl ?? '?'}`,
    `- 报告生成时间（UTC）：${new Date().toISOString()}`,
    `- 使用 Vite 测试服务。加载存档后原地采样 ${seconds(options.settle)}，按游戏场景的渲染调用次数计算 FPS。`,
    '- 合成页按 WebGL RGBA8 每纹素 4 字节估算。浏览器进程 RSS 是驻留系统内存，单独列出。',
    '- “零件表”：合成页达到 16 MB（`PART_TABLE_COMPOSED_BYTES`）的外观改为按零件实例化，每帧每个零件槽一行 48 字节（矩阵、UV 矩形、页号）；其余外观的零件表是估算值。',
    '',
    '## 概览',
    '',
    '| 存档 | 加载 | 分辨率 | 帧数／采样时长 | 平均 FPS | P95 帧时 | 合成页与零件表（稳定后） | 零件表（代替的合成页） | 峰值 | 合成中临时目标 | 实例属性 | GPU 进程 RSS 峰值／稳定 | 渲染进程 RSS 峰值／稳定 | 问题 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const result of results) {
    const summary = summarize(result);
    const { frameTiming } = result;
    const p95 = frameTiming?.p95FrameMs;
    const rss = type =>
      result.processes.peaks?.[type]
        ? `${size(result.processes.peaks[type].bytes)}（${seconds(result.processes.peaks[type].ms)}）／${size(result.processes.final?.[type] ?? 0)}`
        : '-';
    lines.push(
      `| ${result.save} | ${result.loadMs === undefined ? '未完成' : seconds(result.loadMs)} | ` +
        (frameTiming
          ? `${frameTiming.width} × ${frameTiming.height} | ${frameTiming.frames}／${seconds(frameTiming.sampleMs)} | ` +
            `${frameTiming.fps.toFixed(1)} | ${p95 === undefined ? '-' : `${p95.toFixed(1)} ms`} | `
          : '- | - | - | - | ') +
        `${size(summary.total)}，${summary.pageCount} 页，${summary.composed} 个外观 | ` +
        `${summary.partTables.length} 个，${size(summary.partTables.reduce((sum, { bytes }) => sum + bytes, 0))}（${size(summary.avoided)}） | ` +
        `${size(result.peak.bytes)}（${seconds(result.peak.ms)}） | ${size(summary.accumulation)} | ` +
        `${size(result.batches.attributeBytes ?? 0)} | ${rss('gpu-process')} | ${rss('renderer')} | ` +
        `${result.problems.length ? result.problems.join('；') : '无'} |`,
    );
  }
  for (const result of results) {
    const summary = summarize(result);
    lines.push(
      '',
      `## ${result.save}`,
      '',
      `稳定后：${summary.composed} 个外观有合成页，${summary.partTables.length} 个按零件表绘制，另有 ${result.appearances.length - summary.composed - summary.partTables.length} 个只出现过、两者都没有；合成队列剩余 ${result.queued} 个；` +
        `实例化通道保留 ${result.retained ?? '?'} 个实体，当前绘制 ${result.batches.instances ?? 0} 个实例。`,
      '',
    );
    if (result.renderer) {
      lines.push(
        '### 渲染进程内存（按分配器，稳定后）',
        '',
        `完整 GC 之后：RSS ${result.renderer.rssAfterGc ? size(result.renderer.rssAfterGc) : '?'}，私有内存 ${size(result.renderer.privateFootprint)}。各分配器向系统占用的大小（memory-infra \`size\`）；ArrayBuffer 分区包含已释放但未归还系统的空间，worker 也在渲染进程内。`,
        '',
        '| 分配器 | 大小 | memory-infra 路径 |',
        '| --- | --- | --- |',
        ...result.renderer.allocators.map(({ path, name, bytes }) => `| ${name} | ${size(bytes)} | \`${path}\` |`),
        '',
      );
    }
    if (result.mainThreadHeap) {
      lines.push(...mainThreadHeapMarkdown(result.mainThreadHeap, options.heapSettle));
      if (result.mainThreadHeap.signals) {
        lines.push(...signalMemoryMarkdown(result.mainThreadHeap.signals));
      }
    }
    if (result.creatures) {
      lines.push(...creatureProfileMarkdown(result.creatures));
    }
    lines.push(
      '### 按 build 汇总',
      '',
      '| build | 合成页 | 页数 | 外观数 | 使用实体 | 零件表估算 |',
      '| --- | --- | --- | --- | --- | --- |',
    );
    for (const build of summary.builds.slice(0, options.top > 0 ? options.top : undefined)) {
      lines.push(
        `| ${build.name} | ${size(build.bytes)} | ${build.pages} | ${build.appearances} | ${build.entities} | ${size(build.partTableBytes)} |`,
      );
    }
    if (summary.partTables.length) {
      lines.push(
        '',
        '### 按零件表绘制的外观',
        '',
        '| 零件表 | 代替的合成页 | 帧数 | 零件槽 | 使用实体 | build／clip |',
        '| --- | --- | --- | --- | --- | --- |',
        ...[...summary.partTables]
          .sort((a, b) => b.avoidedBytes - a.avoidedBytes)
          .map(
            appearance =>
              `| ${size(appearance.bytes)} | ${size(appearance.avoidedBytes)} | ${appearance.frames} | ` +
              `${appearance.maxParts} | ${appearance.entities} | ${appearance.builds.join('+') || '?'}／${appearance.animation} |`,
          ),
      );
    }
    lines.push(
      '',
      '### 外观（按合成页大小）',
      '',
      '| 合成页 | 占比 | 页数 | 最大页 | 帧数 | 使用实体 | 每实体 | 每帧零件 | 零件表估算 | build／clip |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    );
    const composed = summary.appearances.filter(({ composed }) => composed);
    for (const appearance of composed.slice(0, options.top > 0 ? options.top : undefined)) {
      lines.push(
        `| ${size(appearance.bytes)} | ${summary.total ? ((appearance.bytes / summary.total) * 100).toFixed(1) : 0}% | ` +
          `${appearance.pages.length} | ${largestPage(appearance.pages)} | ${appearance.frames} | ${appearance.entities} | ` +
          `${appearance.entities ? size(appearance.bytes / appearance.entities) : '无人使用'} | ${appearance.maxParts} | ` +
          `${size(appearance.partTableBytes)} | ${appearance.builds.join('+') || '?'}／${appearance.animation} |`,
      );
    }
    const changes = result.timeline.filter(
      (sample, index, all) => index === 0 || sample.bytes !== all[index - 1].bytes,
    );
    lines.push(
      '',
      '### 合成页总量时间线（变化点）',
      '',
      '| 时间 | 合成页 | 页数 | 排队 |',
      '| --- | --- | --- | --- |',
      ...changes
        .slice(0, 40)
        .map(({ ms, bytes, pages, queued }) => `| ${seconds(ms)} | ${size(bytes)} | ${pages} | ${queued} |`),
    );
    if (changes.length > 40) {
      lines.push(`| … | 共 ${changes.length} 个变化点 | | |`);
    }
  }
  return `${lines.join('\n')}\n`;
}
