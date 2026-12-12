/**
 * Frame timing and a CPU profile next to the densest group of each creature prefab, after the player is teleported
 * there. The spawn point of a save is usually quiet, so per-creature world queries (walkable tests, obstacle grids)
 * only show up here.
 *
 * `offStepAabbMsPerSec` is the time spent in cannon's Body.updateAABB outside World.step: the physics step refreshes
 * the AABBs it needs, so time outside it means some query is recomputing bounding boxes itself, usually by walking
 * every registered body. Before 2ba2e6ad the rabbits' walkable test did that on every frame (563 ms/s on the n100).
 *
 * --creature-profile runs it in a separate browser per save.
 */
import { gameCanvas, launchBrowser, openGameFixture, startGame, watchGameProblems } from './game.mjs';

/** Creature prefabs profiled by default: the rabbits' walkable test and the beefalo herd's obstacle grid. */
const CREATURE_PROFILE_PREFABS = ['rabbit', 'beefalo'];

const GROUP_RADIUS = 30;
const SETTLE_MS = 6000;
const SAMPLE_MS = 5000;
const SAMPLING_INTERVAL_US = 200;

/** Teleports the player next to the densest group of `prefab`; undefined when the save has none of it. */
async function moveNextToGroup(page, prefab) {
  return page.evaluate(
    async ({ prefab, radius }) => {
      const { prefabs } = await import('/src/prefabWorld.ts');
      const { playerInstance, playerPhysics } = await import('/src/player.ts');
      const members = [...prefabs.instances(prefab)];
      let center;
      let group = 0;
      for (const a of members) {
        const count = members.filter(b => a.getPosition().distanceTo(b.getPosition()) < radius).length;
        if (count > group) {
          center = a.getPosition().clone();
          group = count;
        }
      }
      if (!center) {
        return undefined;
      }
      playerInstance.setPosition(center.x + 6, 0, center.z + 6);
      playerPhysics.Teleport();
      return { total: members.length, group, at: [Math.round(center.x), Math.round(center.z)] };
    },
    { prefab, radius: GROUP_RADIUS },
  );
}

async function awakeCount(page, prefab) {
  return page.evaluate(async prefab => {
    const { prefabs } = await import('/src/prefabWorld.ts');
    return [...prefabs.instances(prefab)].filter(inst => inst.status.value === 'active').length;
  }, prefab);
}

/** Average FPS, p95 and longest rAF interval over `ms`. */
async function frameTiming(page, ms) {
  return page.evaluate(async ms => {
    const times = [];
    let last = performance.now();
    const end = last + ms;
    while (last < end) {
      const now = await new Promise(requestAnimationFrame);
      times.push(now - last);
      last = now;
    }
    times.sort((a, b) => a - b);
    const round = value => Math.round(value * 10) / 10;
    return {
      frames: times.length,
      fps: round(1000 / (times.reduce((sum, time) => sum + time, 0) / times.length)),
      p95: round(times[Math.floor(times.length * 0.95)]),
      max: round(times.at(-1)),
    };
  }, ms);
}

function location(callFrame) {
  const { functionName, url, lineNumber } = callFrame;
  const path = URL.canParse(url) ? new URL(url).pathname.replace(/^\/@fs/, '') : url;
  const file = path.replace(/^.*\/node_modules\/\.vite\/deps\//, 'deps/').replace(/^.*?\/(src|packages)\//, '$1/');
  return `${functionName || '(anonymous)'} ${file}${lineNumber >= 0 ? `:${lineNumber + 1}` : ''}`;
}

const isCannon = callFrame => /cannon-es/.test(callFrame.url);

/** Inclusive time per function, cannon AABB refreshes outside World.step, and time under src/scenePrefabs. */
function summarizeProfile(profile, top) {
  const nodes = new Map(profile.nodes.map(node => [node.id, node]));
  const parents = new Map();
  for (const node of profile.nodes) {
    for (const child of node.children ?? []) {
      parents.set(child, node.id);
    }
  }
  const seconds = (profile.endTime - profile.startTime) / 1e6;
  const sampleMs = (profile.endTime - profile.startTime) / profile.samples.length / 1000;
  const inclusive = new Map();
  let offStepAabb = 0;
  let scenePrefabs = 0;
  for (const sample of profile.samples) {
    const seen = new Set();
    let aabb = false;
    let inStep = false;
    let inScenePrefabs = false;
    for (let id = sample; id !== undefined; id = parents.get(id)) {
      const { callFrame } = nodes.get(id);
      const name = location(callFrame);
      if (!seen.has(name)) {
        seen.add(name);
        inclusive.set(name, (inclusive.get(name) ?? 0) + sampleMs);
      }
      aabb ||= isCannon(callFrame) && callFrame.functionName === 'updateAABB';
      inStep ||= isCannon(callFrame) && callFrame.functionName === 'internalStep';
      inScenePrefabs ||= /\/src\/scenePrefabs\//.test(callFrame.url);
    }
    if (aabb && !inStep) {
      offStepAabb += sampleMs;
    }
    if (inScenePrefabs) {
      scenePrefabs += sampleMs;
    }
  }
  const perSecond = ms => Math.round((ms / seconds) * 10) / 10;
  return {
    offStepAabbMsPerSec: perSecond(offStepAabb),
    scenePrefabsMsPerSec: perSecond(scenePrefabs),
    top: [...inclusive]
      .filter(([name]) => !/^\((root|program|idle|garbage collector)\)/.test(name))
      .sort((a, b) => b[1] - a[1])
      .slice(0, top)
      .map(([name, ms]) => ({ name, msPerSec: perSecond(ms) })),
  };
}

async function cpuProfile(page, ms) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Profiler.enable');
    await session.send('Profiler.setSamplingInterval', { interval: SAMPLING_INTERVAL_US });
    await session.send('Profiler.start');
    await new Promise(resolve => setTimeout(resolve, ms));
    const { profile } = await session.send('Profiler.stop');
    return profile;
  } finally {
    await session.detach();
  }
}

/**
 * For each prefab present in the loaded game on `page`: teleport next to its densest group, let the tiles there wake,
 * then time frames and record a CPU profile. Prefabs the save does not hold are skipped.
 */
async function profileNearCreatures({ page, prefabs = CREATURE_PROFILE_PREFABS, top = 25 }) {
  const spots = [];
  for (const prefab of prefabs) {
    const group = await moveNextToGroup(page, prefab);
    if (!group) {
      continue;
    }
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
    const awake = await awakeCount(page, prefab);
    const frames = await frameTiming(page, SAMPLE_MS);
    const profile = summarizeProfile(await cpuProfile(page, SAMPLE_MS), top);
    spots.push({ prefab, ...group, awake, frames, ...profile });
  }
  return spots;
}

export async function measureCreatures(options, save, baseUrl) {
  const browser = await launchBrowser(options);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const problems = watchGameProblems(page);
    await openGameFixture(page, save, baseUrl);
    await startGame(page);
    await page.locator(gameCanvas).waitFor({ timeout: 600_000 });
    const spots = await profileNearCreatures({ page, top: options.top > 0 ? options.top : 25 });
    if (problems.length) {
      throw new Error(problems.join('; '));
    }
    return spots;
  } finally {
    await browser.close();
  }
}

export function creatureProfileMarkdown(spots) {
  const lines = [
    '### 生物群旁的帧时与 CPU 剖析',
    '',
    '玩家传送到该 prefab 最密集的一群旁边（30 单位内），等 6 s 让地块唤醒，再采 5 s 帧时和 5 s CPU 剖析。' +
      '“步外 AABB”是 cannon `Body.updateAABB` 在 `World.step` 之外的耗时，正常应接近 0；' +
      '偏高说明有查询在逐个遍历碰撞体重算包围盒。',
    '',
  ];
  if (!spots.length) {
    return [...lines, '存档中没有要剖析的生物。', ''];
  }
  lines.push(
    '| prefab | 总数／群内／唤醒 | 位置 | 平均 FPS | P95 帧时 | 最长帧 | 步外 AABB | src/scenePrefabs |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...spots.map(
      spot =>
        `| ${spot.prefab} | ${spot.total}／${spot.group}／${spot.awake} | ${spot.at.join(', ')} | ${spot.frames.fps} | ` +
        `${spot.frames.p95} ms | ${spot.frames.max} ms | ${spot.offStepAabbMsPerSec} ms/s | ${spot.scenePrefabsMsPerSec} ms/s |`,
    ),
    '',
  );
  for (const spot of spots) {
    lines.push(
      `#### ${spot.prefab} 群旁热点（含子调用，每秒毫秒）`,
      '',
      '| ms/s | 函数 |',
      '| --- | --- |',
      ...spot.top.map(({ name, msPerSec }) => `| ${msPerSec} | \`${name}\` |`),
      '',
    );
  }
  return lines;
}
