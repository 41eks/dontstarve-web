import { DRAGONFLY_CONFIG } from '../../packages/prefab/src/generated/dragonfly.schema';
import type { EntityPersistData } from '../../packages/prefab/src/saveRecord';
import { array, fail, integer, number, object, string } from './validation';

/** dragonfly.lua OnSave (playercombat) and its components' records; a field Lua leaves nil stays absent. */
export function parseDragonflyComponents(value: unknown, path: string): EntityPersistData {
  const data = object(value, path, [
    'playercombat',
    'health',
    'knownlocations',
    'moisture',
    'rampingspawner',
    'timer',
    'sleeper',
    'freezable',
    'explosiveresist',
  ]);
  if (data.playercombat !== undefined && data.playercombat !== true) {
    fail(`${path}.playercombat`, 'expected true');
  }
  const state: EntityPersistData = data.playercombat === true ? { playercombat: true } : {};
  if (data.health !== undefined) {
    const health = object(data.health, `${path}.health`, ['health', 'penalty', 'maxhealth']);
    const maxhealth =
      health.maxhealth === undefined
        ? DRAGONFLY_CONFIG.tuning.DRAGONFLY_HEALTH
        : number(health.maxhealth, `${path}.health.maxhealth`, 1);
    state.health = {
      health: number(health.health, `${path}.health.health`, 0, maxhealth),
      maxhealth,
      ...(health.penalty === undefined ? {} : { penalty: number(health.penalty, `${path}.health.penalty`, 0, 1) }),
    };
  }
  if (data.moisture !== undefined) {
    const moisture = object(data.moisture, `${path}.moisture`, ['moisture']);
    state.moisture = { moisture: number(moisture.moisture, `${path}.moisture.moisture`, 0, 100) };
  }
  if (data.rampingspawner !== undefined) {
    const p = `${path}.rampingspawner`;
    const ramping = object(data.rampingspawner, p, ['current_wave', 'wave_num', 'spawning_on', 'spawns']);
    if (typeof ramping.spawning_on !== 'boolean') {
      fail(`${p}.spawning_on`, 'expected boolean');
    }
    state.rampingspawner = {
      current_wave: integer(ramping.current_wave, `${p}.current_wave`, 0),
      wave_num: integer(ramping.wave_num, `${p}.wave_num`, 0),
      spawning_on: ramping.spawning_on as boolean,
      ...(ramping.spawns === undefined
        ? {}
        : { spawns: array(ramping.spawns, `${p}.spawns`, 100).map((id, i) => string(id, `${p}.spawns[${i}]`)) }),
    };
  }
  if (data.knownlocations !== undefined) {
    const locations = object(data.knownlocations, `${path}.knownlocations`, ['locations']);
    state.knownlocations = {
      locations: array(locations.locations, `${path}.knownlocations.locations`, 20).map((entry, i) => {
        const p = `${path}.knownlocations.locations[${i}]`,
          point = object(entry, p, ['name', 'x', 'y', 'z']);
        return {
          name: string(point.name, `${p}.name`),
          x: number(point.x, `${p}.x`, -1e6, 1e6),
          y: number(point.y, `${p}.y`, -1e6, 1e6),
          z: number(point.z, `${p}.z`, -1e6, 1e6),
        };
      }),
    };
  }
  if (data.timer !== undefined) {
    const timer = object(data.timer, `${path}.timer`, ['timers']);
    const timers = object(timer.timers, `${path}.timer.timers`, ['groundpound_cd']);
    const cooldown = object(timers.groundpound_cd, `${path}.timer.timers.groundpound_cd`, [
      'timeleft',
      'paused',
      'initial_time',
    ]);
    if (typeof cooldown.paused !== 'boolean') {
      fail(`${path}.timer.timers.groundpound_cd.paused`, 'expected boolean');
    }
    const initial_time = number(cooldown.initial_time, `${path}.timer.timers.groundpound_cd.initial_time`, 0);
    state.timer = {
      timers: {
        groundpound_cd: {
          timeleft: number(cooldown.timeleft, `${path}.timer.timers.groundpound_cd.timeleft`, 0, initial_time),
          paused: cooldown.paused,
          initial_time,
        },
      },
    };
  }
  for (const key of ['sleeper', 'freezable'] as const) {
    if (data[key] !== undefined) {
      const resist = object(data[key], `${path}.${key}`, ['extraresist']);
      state[key] = { extraresist: number(resist.extraresist, `${path}.${key}.extraresist`, 0) };
    }
  }
  if (data.explosiveresist !== undefined) {
    const resist = object(data.explosiveresist, `${path}.explosiveresist`, ['resistance']);
    state.explosiveresist = { resistance: integer(resist.resistance, `${path}.explosiveresist.resistance`, 1, 100) };
  }
  return state;
}
