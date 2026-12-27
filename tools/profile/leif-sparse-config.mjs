import {
  assertChecks,
  attacked,
  done,
  leifConfig,
  leifScenarios,
  leifSource,
  near,
  reader,
  signatures,
  tuning,
} from './leif-profile.mjs';

const { master, replay } = leifScenarios('leif_sparse');

/** prefabs/leif.lua sparse_fn: the leif of the lumpy evergreens, common_fn with leif_lumpy_build. */
const profile = {
  ...leifSource,
  scenarios: [
    { name: 'client', prefab: 'leif_sparse', master: false, seed: 42, uiStrings: true },
    master('master', 42, { tuning }),
    replay('replay-fight', 61, {
      declarations: true,
      entities: [near],
      steps: [{ advance: 2 }, attacked(), { advance: 80 }, done('animover'), { advance: 60 }],
    }),
  ],
};

function config(snapshot) {
  assertChecks(snapshot.prefab, {
    'fights as the leif does': [reader(snapshot).states('fight') === 'idle,hit,attack,idle,attack'],
  });
  return leifConfig(snapshot);
}

export default { prefab: 'leif_sparse', profile, config, signatures };
