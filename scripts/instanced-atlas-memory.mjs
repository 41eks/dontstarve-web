#!/usr/bin/env node
/**
 * GPU memory of the instanced sprite pass while a save loads and once it runs, plus scene frame timing after load.
 *
 *     node scripts/instanced-atlas-memory.mjs
 *     node scripts/instanced-atlas-memory.mjs --save Cluster_1/Caves.json --top 40
 *     node scripts/instanced-atlas-memory.mjs --save Cluster_1/Master.json --save Cluster_1/Caves.json \
 *       --report analysis/instanced-mesh-vram.md
 *     node scripts/instanced-atlas-memory.mjs --json > instanced-memory.json
 *
 * Options:
 *   --save <path>    a save below public/saves; repeat to measure several (default: the active session, like the game)
 *   --top <n>        appearances to list, largest first (default 25; 0 lists all)
 *   --settle <ms>    time to keep running after the game has loaded (default 15000: unused appearances are released
 *                    after 10 s, see InstancedSpriteAtlases.releaseUnused)
 *   --port <n>       port of the vite test server this script starts (default 4199)
 *   --report <file>  also write a Markdown report (environment, timeline peaks, appearances, builds)
 *   --json           print the whole measurement as JSON instead of tables
 *   --headed         show the browser
 *   --hardware       use Chromium with EGL hardware acceleration on Linux
 *   --trace-dir DIR  record 5 seconds of Chrome trace with JS samples per save, after the measurement
 *   --heap-profile-dir DIR  profile the main-thread heap in a separate browser run per save
 *   --heap-settle <ms>      time after load before GC in the heap run (default 40000, for delayed atlas releases)
 *   --signal-memory        count live signals in a separate run and measure representative instance sizes
 *   --creature-profile     in a separate run per save, time frames and CPU-profile next to the densest rabbit and
 *                          beefalo groups
 *
 * What it measures. Appearances are decided at runtime (bank, build, clip, symbol overrides, hidden symbols), so the
 * script loads the real game in headless Chromium rather than estimating from the art. Before the game modules load
 * it wraps InstancedSpriteAtlases (every appearance, and after each compose step and release the bytes of all composed
 * pages, giving a timeline and its peak) and InstancedArchiveSprites (the entities each appearance is shown or drawn
 * for). After settling it reads every appearance's pages (RGBA8, 4 bytes per texel) and the InstancedBufferAttributes
 * of the scene's batches. Per appearance it also estimates a part-instanced alternative: one table row of 48 bytes
 * (matrix, UV rectangle, page) per drawn part per frame, from the frames it resolved while composing.
 *
 * After load, the script timestamps returned scene render calls during the settle window. On Linux it samples the
 * browser's GPU and renderer process RSS from /proc every 500 ms. With SwiftShader, GPU-process RSS includes textures
 * held in system memory. With hardware acceleration, RSS and WebGL atlas allocation estimates describe different
 * memory measurements.
 *
 * Once settled it requests a Chrome memory-infra dump and splits the renderer process by allocator: the main V8 heap,
 * ArrayBuffer backing stores (`partition_alloc/partitions/array_buffer`, including freed space not yet returned),
 * Blink's buffer partition, decoded images (`cc/image_memory`), 2D canvases, malloc and shared memory. The renderer
 * process also runs the workers, so their heaps count there.
 *
 * Composing a page also takes a half-float accumulation target (8 bytes per texel) for that page only; the largest is
 * reported as the transient peak. The "世界生成中" page's OffscreenCanvas worker is stubbed out: a GPU process crash
 * while it renders takes the tab down, which would end the measurement instead of reporting it.
 *
 * The measurements live in scripts/instanced-atlas-memory/: atlas.mjs (the run above), heap.mjs, signals.mjs and
 * creatures.mjs (the separate runs), with the browser, process, trace and renderer-memory helpers beside them and
 * report.mjs for the text and Markdown output.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { measureAtlases } from './instanced-atlas-memory/atlas.mjs';
import { measureCreatures } from './instanced-atlas-memory/creatures.mjs';
import { startServer } from './instanced-atlas-memory/game.mjs';
import { measureHeap } from './instanced-atlas-memory/heap.mjs';
import { parseArgs } from './instanced-atlas-memory/options.mjs';
import { markdown, printText } from './instanced-atlas-memory/report.mjs';
import { createSignalMemoryRun } from './instanced-atlas-memory/signals.mjs';

const options = parseArgs(process.argv.slice(2));
for (const directory of [options.traceDir, options.heapProfileDir]) {
  if (directory) {
    mkdirSync(directory, { recursive: true });
  }
}
const server = await startServer(options.port);
const measureSignalMemory = createSignalMemoryRun(options, server.url);
const results = [];
try {
  for (const save of options.saves) {
    const prefix = `${results.length + 1}-${basename(save ?? 'active-session', '.json')}`;
    const tracePath = options.traceDir && join(options.traceDir, `${prefix}.trace.json.gz`);
    const result = await measureAtlases(options, save, server.url, tracePath);
    if (options.heapProfileDir && result.loadMs !== undefined) {
      try {
        result.mainThreadHeap = await measureHeap(
          options,
          save,
          server.url,
          join(options.heapProfileDir, `${prefix}.heapprofile`),
        );
      } catch (error) {
        result.problems.push(`could not profile the main-thread heap: ${String(error).split('\n')[0]}`);
      }
    }
    if (options.signalMemory && result.mainThreadHeap) {
      try {
        result.mainThreadHeap.signals = await measureSignalMemory(save, result.mainThreadHeap.sites);
      } catch (error) {
        result.problems.push(`could not measure live signals: ${String(error).split('\n')[0]}`);
      }
    }
    if (options.creatureProfile && result.loadMs !== undefined) {
      try {
        result.creatures = await measureCreatures(options, save, server.url);
      } catch (error) {
        result.problems.push(`could not profile next to creatures: ${String(error).split('\n')[0]}`);
      }
    }
    results.push(result);
    if (!options.json) {
      printText(options, result);
    }
  }
} finally {
  server.stop();
}
if (options.json) {
  process.stdout.write(`${JSON.stringify(results.length === 1 ? results[0] : results, null, 2)}\n`);
}
if (options.report) {
  writeFileSync(options.report, markdown(options, results));
  (options.json ? process.stderr : process.stdout).write(`report written to ${options.report}\n`);
}
