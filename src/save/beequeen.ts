import { BEEGUARD_CONFIG } from '../../packages/prefab/src/generated/beeguard.schema';
import { BEEQUEEN_CONFIG } from '../../packages/prefab/src/generated/beequeen.schema';
import type { EntityPersistData } from '../../packages/prefab/src/saveRecord';
import { componentParser, type PrefabComponentParser } from './prefabComponents';
import { array, fail, integer, number, object, string } from './validation';

/** What the queen's and a guard's components save alike; a field Lua leaves nil stays absent. */
function parseBee(
  { health, knownlocations, sleeper, freezable }: Record<string, unknown>,
  path: string,
  maximum: number,
  context: Parameters<PrefabComponentParser>[2],
): EntityPersistData {
  const state = componentParser({ keys: ['health', 'knownlocations'], componentHealth: true })(
    {
      ...(health === undefined ? {} : { health }),
      ...(knownlocations === undefined ? {} : { knownlocations }),
    },
    path,
    context,
  );
  if (state.health !== undefined && 'maxhealth' in state.health) {
    number(state.health.maxhealth, `${path}.health.maxhealth`, maximum, maximum);
  }
  for (const [key, value] of Object.entries({ sleeper, freezable })) {
    if (value !== undefined) {
      const resist = object(value, `${path}.${key}`, ['extraresist']);
      state[key as 'sleeper' | 'freezable'] = {
        extraresist: number(resist.extraresist, `${path}.${key}.extraresist`, 0),
      };
    }
  }
  return state;
}

/** beequeen.lua OnSave (boost) and her components' records. */
export const parseBeeQueenComponents: PrefabComponentParser = (value, path, context) => {
  const { boost, timer, explosiveresist, ...rest } = object(value, path, [
    'boost',
    'health',
    'knownlocations',
    'timer',
    'sleeper',
    'freezable',
    'explosiveresist',
  ]);
  const state: EntityPersistData = {
    ...parseBee(rest, path, BEEQUEEN_CONFIG.tuning.BEEQUEEN_HEALTH, context),
    ...(timer === undefined
      ? {}
      : componentParser({ keys: ['timer'], timers: { spawnguards_cd: 60, focustarget_cd: 60 } })(
          { timer },
          path,
          context,
        )),
  };
  if (boost !== undefined) {
    // BoostCommanderRange's 80 at most, and saved only above the default 40.
    state.boost = integer(boost, `${path}.boost`, 41, 80);
  }
  if (explosiveresist !== undefined) {
    const resist = object(explosiveresist, `${path}.explosiveresist`, ['resistance']);
    state.explosiveresist = { resistance: integer(resist.resistance, `${path}.explosiveresist.resistance`, 1, 100) };
  }
  return state;
};

/** beeguard.lua's component records, with the queen entitytracker names; OnSave's friendid is not ported. */
export const parseBeeGuardComponents: PrefabComponentParser = (value, path, context) => {
  const { entitytracker, ...rest } = object(value, path, [
    'health',
    'knownlocations',
    'entitytracker',
    'sleeper',
    'freezable',
  ]);
  const state = parseBee(rest, path, BEEGUARD_CONFIG.tuning.BEEGUARD_HEALTH, context);
  if (entitytracker !== undefined) {
    const tracker = object(entitytracker, `${path}.entitytracker`, ['entities']);
    state.entitytracker = {
      entities: array(tracker.entities, `${path}.entitytracker.entities`, 1).map((entry, i) => {
        const field = `${path}.entitytracker.entities[${i}]`;
        const item = object(entry, field, ['name', 'GUID']);
        if (item.name !== 'queen') {
          fail(`${field}.name`, 'expected queen');
        }
        return {
          name: 'queen',
          GUID:
            typeof item.GUID === 'string' ? string(item.GUID, `${field}.GUID`) : integer(item.GUID, `${field}.GUID`),
        };
      }),
    };
  }
  return state;
};
