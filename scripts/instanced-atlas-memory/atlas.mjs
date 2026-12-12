/** The main run: instanced atlas pages, scene frames and process memory of one save, and their per-save summary. */
import { recordChromeTrace } from './chrome-trace.mjs';
import { gameCanvas, launchBrowser, openGameFixture, startGame, watchGameProblems } from './game.mjs';
import { chromiumProcesses, sampleProcesses } from './processes.mjs';
import { rendererAllocators } from './renderer-memory.mjs';

/**
 * One browser run of `save`: the instanced atlas probe while it loads, scene frame timing and process RSS while it
 * settles, then the renderer allocators and, with `tracePath`, a Chrome trace.
 */
export async function measureAtlases(options, save, baseUrl, tracePath) {
  const browser = await launchBrowser(options);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const problems = watchGameProblems(page);
    await openGameFixture(page, save, baseUrl);
    const started = Date.now();
    const processes = sampleProcesses(started);
    await page.evaluate(
      async ({ atlasesUrl, passUrl }) => {
        const { InstancedSpriteAtlases } = await import(atlasesUrl);
        const { InstancedArchiveSprites } = await import(passUrl);
        const probe = {
          appearances: new Map(),
          timeline: [],
          peak: { bytes: 0, ms: 0 },
          atlases: undefined,
          pass: undefined,
          frameTimes: undefined,
        };
        window.__instancedProbe = probe;
        const t0 = performance.now();
        // The bytes of every composed page and part table in the cache, after each compose step and release.
        const record = atlases => {
          let bytes = 0,
            pages = 0;
          for (const appearance of atlases.appearances.values()) {
            for (const { width, height } of appearance.pages ?? []) {
              bytes += width * height * 4;
              pages++;
            }
            bytes += appearance.parts?.bytes ?? 0;
          }
          const ms = performance.now() - t0;
          if (bytes > probe.peak.bytes) {
            probe.peak = { bytes, ms, pages };
          }
          const last = probe.timeline.at(-1);
          if (!last || last.bytes !== bytes || ms - last.ms >= 1000) {
            probe.timeline.push({ ms, bytes, pages, queued: atlases.composing.size });
          }
        };
        const { request, step, releaseUnused } = InstancedSpriteAtlases.prototype;
        InstancedSpriteAtlases.prototype.request = function (key, animation, resolve) {
          probe.atlases = this;
          const appearance = request.call(this, key, animation, resolve);
          const seen = probe.appearances.get(key) ?? { key, appearance, requests: 0 };
          seen.appearance = appearance;
          seen.requests++;
          probe.appearances.set(key, seen);
          return appearance;
        };
        InstancedSpriteAtlases.prototype.step = function (...args) {
          const result = step.apply(this, args);
          record(this);
          return result;
        };
        InstancedSpriteAtlases.prototype.releaseUnused = function (...args) {
          const released = releaseUnused.apply(this, args);
          if (released.length) {
            record(this);
          }
          return released;
        };
        const { render } = InstancedArchiveSprites.prototype;
        InstancedArchiveSprites.prototype.render = function (...args) {
          probe.pass = this;
          return render.apply(this, args);
        };
        window.addEventListener(
          'game:lighting-ready',
          ({ detail: lighting }) => {
            const render = lighting.render;
            lighting.render = function (...args) {
              const result = render.apply(this, args);
              probe.frameTimes?.push(performance.now());
              return result;
            };
          },
          { once: true },
        );
      },
      {
        atlasesUrl: '/packages/animation/src/instancedSpriteAtlases.ts',
        passUrl: '/packages/animation/src/instancedArchiveSprites.ts',
      },
    );
    let loadMs, frameTiming;
    try {
      await startGame(page);
      await page.locator(gameCanvas).waitFor({ timeout: 600_000 });
      loadMs = Date.now() - started;
      if (options.settle > 0) {
        frameTiming = await page.evaluate(async settle => {
          const probe = window.__instancedProbe;
          const canvas = document.querySelector('canvas[data-game-canvas]');
          const frames = [];
          const start = performance.now();
          probe.frameTimes = frames;
          await new Promise(resolve => setTimeout(resolve, settle));
          probe.frameTimes = undefined;
          const sampleMs = performance.now() - start;
          const intervals = frames.slice(1).map((time, index) => time - frames[index]);
          const sorted = [...intervals].sort((a, b) => a - b);
          return {
            width: canvas.width,
            height: canvas.height,
            frames: frames.length,
            sampleMs,
            fps: (frames.length * 1000) / sampleMs,
            p95FrameMs: sorted[Math.ceil(sorted.length * 0.95) - 1],
            intervals,
          };
        }, options.settle);
        if (!frameTiming.frames) {
          problems.push('no scene frames rendered during the sampling window');
        }
      }
    } catch (error) {
      const phase = loadMs === undefined ? 'did not finish loading' : 'could not sample scene frames';
      problems.push(`${phase}: ${String(error).split('\n')[0]}`);
    }
    const pageResult = await page
      .evaluate(
        async ({ universalUrl }) => {
          const probe = window.__instancedProbe;
          // Entities that show or still draw each appearance now (InstancedArchiveSprites.usedAppearances).
          const users = new Map();
          for (const entry of probe.pass?.retained ?? []) {
            for (const appearance of new Set([entry.appearance, entry.ready])) {
              if (appearance) {
                users.set(appearance, (users.get(appearance) ?? 0) + 1);
              }
            }
          }
          const cached = new Set(probe.atlases?.appearances.values() ?? []);
          const appearances = [];
          for (const { key, appearance, requests } of probe.appearances.values()) {
            const pages = (appearance.pages ?? []).map(({ width, height }) => ({ width, height }));
            // Shared sprite materials are named "<prefix>:<build name>" (ArchiveSpriteAssets.loadBuild).
            const builds = new Set();
            let resolvedFrames = 0,
              parts = 0,
              maxParts = 0;
            for (const frame of appearance.frames) {
              if (!frame) {
                continue;
              }
              resolvedFrames++;
              parts += frame.length;
              maxParts = Math.max(maxParts, frame.length);
              for (const sprite of frame) {
                for (const material of sprite.materials) {
                  if (material?.name) {
                    builds.add(material.name.split(':').pop());
                  }
                }
              }
            }
            const frames = appearance.animation.frames.length;
            appearances.push({
              key,
              builds: [...builds],
              animation: appearance.animation.name,
              frames,
              requests,
              entities: users.get(appearance) ?? 0,
              cached: cached.has(appearance),
              composed: Boolean(appearance.pages),
              // Drawn from a part table instead (PART_TABLE_COMPOSED_BYTES): its real bytes, and what composing it
              // would have taken.
              partTable: Boolean(appearance.parts),
              avoidedBytes: appearance.parts?.composedBytes ?? 0,
              pages,
              bytes:
                pages.reduce((sum, { width, height }) => sum + width * height * 4, 0) + (appearance.parts?.bytes ?? 0),
              accumulationBytes: Math.max(0, ...pages.map(({ width, height }) => width * height * 8)),
              maxParts: appearance.parts?.slots ?? maxParts,
              // Scaled to every frame when only some were resolved.
              partTableBytes:
                appearance.parts?.bytes ?? (resolvedFrames ? Math.round((parts / resolvedFrames) * frames * 48) : 0),
            });
          }
          const { scene, renderer } = await import(universalUrl);
          let meshes = 0,
            instances = 0,
            capacity = 0,
            attributeBytes = 0;
          scene.traverse(object => {
            if (!object.isInstancedMesh) {
              return;
            }
            meshes++;
            instances += object.count;
            capacity += object.instanceMatrix.count;
            attributeBytes += object.instanceMatrix.array.byteLength;
            for (const attribute of Object.values(object.geometry.attributes)) {
              if (attribute.isInstancedBufferAttribute) {
                attributeBytes += attribute.array.byteLength;
              }
            }
          });
          const gl = renderer.getContext();
          const debug = gl.getExtension('WEBGL_debug_renderer_info');
          return {
            appearances,
            queued: probe.atlases?.composing.size ?? 0,
            retained: probe.pass?.retained.size ?? 0,
            timeline: probe.timeline,
            peak: probe.peak,
            batches: { meshes, instances, capacity, attributeBytes },
            gl: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
          };
        },
        { universalUrl: '/src/universal.ts' },
      )
      .catch(error => {
        problems.push(`could not read the page: ${String(error).split('\n')[0]}`);
        return undefined;
      });
    const memory = processes.stop();
    let renderer;
    if (loadMs !== undefined) {
      try {
        renderer = await rendererAllocators(browser, page);
        // RSS samples during the settle window include garbage; this one follows the full GC.
        renderer.rssAfterGc = chromiumProcesses()?.renderer;
      } catch (error) {
        problems.push(`could not dump renderer memory: ${String(error).split('\n')[0]}`);
      }
    }
    // Profiling has its own window so it does not affect the frame timing or RSS samples above.
    if (tracePath && loadMs !== undefined && pageResult) {
      try {
        await recordChromeTrace(browser, page, tracePath);
      } catch (error) {
        problems.push(`could not record Chrome trace: ${String(error).split('\n')[0]}`);
      }
    }
    return {
      save: save ?? '(active session)',
      browser: browser.version(),
      loadMs,
      frameTiming,
      processes: memory,
      renderer,
      problems,
      ...(pageResult ?? { appearances: [], timeline: [], peak: { bytes: 0, ms: 0 }, batches: {}, queued: 0 }),
    };
  } finally {
    await browser.close();
  }
}

/** Appearances largest first, their totals and the per-build rollup. */
export function summarize(result) {
  const appearances = [...result.appearances].sort((a, b) => b.bytes - a.bytes);
  const total = appearances.reduce((sum, { bytes }) => sum + bytes, 0);
  const builds = new Map();
  for (const appearance of appearances) {
    const name = appearance.builds.join('+') || '?';
    const build = builds.get(name) ?? { name, bytes: 0, pages: 0, appearances: 0, entities: 0, partTableBytes: 0 };
    build.bytes += appearance.bytes;
    build.pages += appearance.pages.length;
    build.appearances += appearance.composed || appearance.partTable ? 1 : 0;
    build.entities += appearance.entities;
    build.partTableBytes += appearance.composed || appearance.partTable ? appearance.partTableBytes : 0;
    builds.set(name, build);
  }
  const partTables = appearances.filter(({ partTable }) => partTable);
  return {
    appearances,
    total,
    partTables,
    avoided: partTables.reduce((sum, { avoidedBytes }) => sum + avoidedBytes, 0),
    pageCount: appearances.reduce((sum, { pages }) => sum + pages.length, 0),
    composed: appearances.filter(({ composed }) => composed).length,
    accumulation: Math.max(0, ...appearances.map(({ accumulationBytes }) => accumulationBytes)),
    builds: [...builds.values()].filter(({ bytes }) => bytes > 0).sort((a, b) => b.bytes - a.bytes),
  };
}

export function largestPage(pages) {
  const largest = pages.reduce((best, page) => (page.width * page.height > best.width * best.height ? page : best), {
    width: 0,
    height: 0,
  });
  return largest.width ? `${largest.width}x${largest.height}` : '-';
}
