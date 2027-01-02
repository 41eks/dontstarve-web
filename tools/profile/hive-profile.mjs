import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const call = (...values) => ({ call: values });
const run = (component, method, ...values) => ({ run: [component, method, 'self', ...values] });
const event = name => ({ event: [name] });
const init = { taskAt: [0, 1] };
const watch = (key, value) => ({ watch: [key, value] });
const haunt = random => ({ ...run('hauntable', 'SetOnHauntFn'), random });

export function hiveProfile(prefab, instance) {
  const bee = prefab === 'beehive';
  const prefix = prefab.toUpperCase();
  const hit = run('combat', 'SetOnHit', 'item:attacker:', 10);
  const near = run('playerprox', 'SetOnPlayerNear', 'skilltree-target');
  const tuning = [
    `${prefix}_RELEASE_TIME`,
    `${prefix}_REGEN_TIME`,
    'HAUNT_CHANCE_HALF',
    ...(bee ? ['SPRING_COMBAT_MOD'] : []),
  ];
  const master = (name, seed, steps, options = {}) => ({
    name,
    master: true,
    seed,
    state: { season: 'autumn', isday: true, iswinter: false },
    queries: {
      health: { IsDead: false },
      childspawner: { CanSpawn: true },
      combat: { CanTarget: true },
      freezable: { IsFrozen: false },
    },
    tuning,
    steps,
    ...options,
  });
  const profile = {
    file: `prefabs/${prefab}.lua`,
    scenes: standardScenes(prefab, {
      chains: ['combat', ...(bee ? ['freeze'] : []), 'ignite', 'sinking'],
      // MakeLargeBurnable burns for 30 s.
      burnFor: 960,
      prefabFiles: [
        `prefabs/${prefab}.lua`,
        'prefabs/bee.lua',
        'prefabs/honey.lua',
        'prefabs/honeycomb.lua',
        'prefabs/stinger.lua',
      ],
      animations: {
        [prefab]: [`${prefab}.zip`],
        bee: ['bee.zip'],
        honey: ['honey.zip'],
        honeycomb: ['honeycomb.zip'],
        stinger: ['stinger.zip'],
      },
      // The brains of the bees it lets out.
      extraModules: [
        'components/lootdropper',
        ...['chaseandattack', 'runaway', 'wander', 'doaction', 'findflower', 'panic'].map(name => `behaviours/${name}`),
      ],
    }),
    requires: ['simutil'],
    scenarios: [
      { name: 'client', master: false, seed: 42 },
      master('master', 42, []),
      master('master-combat', 43, [
        call('OnEntityWake'),
        call('OnEntitySleep'),
        ...(bee
          ? [init, watch('isday', false), watch('isday', true), event('freeze'), event('onthaw'), event('unfreeze')]
          : [near]),
        hit,
        event('death'),
        run('burnable', 'SetOnIgniteFn'),
        haunt(0.1),
      ]),
      ...(bee
        ? [
            master('master-spring', 44, [watch('season', 'summer'), watch('season', 'spring')], {
              state: { season: 'spring', isday: false, iswinter: false },
            }),
            master('master-winter', 45, [init, watch('isday', false), watch('isday', true)], {
              state: { season: 'winter', isday: true, iswinter: true },
            }),
            master('master-frozen', 46, [init], {
              queries: { freezable: { IsFrozen: true } },
            }),
          ]
        : [master('master-skill', 44, [near, run('playerprox', 'SetOnPlayerNear')], { activeSkill: 'wormwood_bugs' })]),
      master('master-lethal-hit', 46, [event('death'), hit], { queries: { health: { IsDead: true } } }),
      master('master-ignite', 47, [run('burnable', 'SetOnIgniteFn')]),
      master('master-haunt-target', 48, [haunt(0.95), haunt(0.1)], { findEntities: [{ hidden: true }, {}] }),
      master('master-haunt-no-target', 49, [haunt(0.1)], {
        findEntities: [{}],
        queries: {
          childspawner: { CanSpawn: true },
          combat: { CanTarget: false },
        },
      }),
      master('master-disabled', 50, [], { tuningOverrides: { [`${prefix}_ENABLED`]: false } }),
      master('master-preload', 51, [
        call('OnPreLoad'),
        {
          ...call('OnPreLoad', {
            childspawner: {
              timetonextspawn: 99,
              timetonextregen: 5,
              spawning: true,
              regening: false,
            },
          }),
          observeArgument: 1,
        },
        { ...call('OnPreLoad', { childspawner: {}, worldsettingstimer: { timers: {} } }), observeArgument: 1 },
      ]),
    ],
    typeImports: [
      [instance, `../${prefab}`],
      ['PrefabInstance', '../prefabInstance'],
      ['EntityPersistData', '../saveRecord'],
      ['WorldSeason', '@dontstarve-web/signals'],
      ['Haunter', '../../../componets/src/hauntable'],
    ],
  };

  function config(snapshot) {
    const [client, master, combat] = snapshot.recordings;
    const [animation] = animAssets(client);
    const [bank] = args(client, 'AnimState', 'SetBank');
    const [build] = args(client, 'AnimState', 'SetBuild');
    const [radius, height] = args(client, 'Physics', 'SetCapsule');
    const [idleAnimation, loop] = args(client, 'AnimState', 'PlayAnimation');
    const clipFacings = facings(client);
    const catalog = snapshotClips(snapshot, animation, bank, clipFacings);
    if (loop !== true || Object.keys(catalog.clipsNotInBank).length || catalog.dynamicClips.length) {
      throw new Error(`Expected a looping idle and all Lua clips in ${bank}`);
    }
    const child = 'components.childspawner';
    const read = (target, name) => args(master, target, name)[0];
    const value = (target, name) => written(master, target, name);
    const [snowSymbol, snowBuild, snowSource] = args(client, 'AnimState', 'OverrideSymbol');
    const [fxPrefab, fxOffset] = args(master, 'components.burnable', 'AddBurnFX');
    const timers = Object.fromEntries(
      ops(master, 'components.worldsettingstimer', 'AddTimer').map(({ args: [name, duration, enabled] }) => [
        name,
        { duration, enabled },
      ]),
    );
    const sounds = Object.fromEntries(
      ops(combat, 'SoundEmitter', 'PlaySound').map(({ args: [event, handle] }) => [
        event.split('/').at(-1),
        { event, ...(handle ? { handle } : {}) },
      ]),
    );
    return {
      archive: archiveName(animation),
      bank,
      build,
      idleAnimation,
      facings: clipFacings,
      ...catalog,
      physics: { radius, height },
      minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
      tags: tags(client),
      components: firstArgs(ops(master, 'inst', 'AddComponent')),
      snow: { symbol: snowSymbol, build: snowBuild, source: snowSource, layer: args(client, 'AnimState', 'Hide')[0] },
      health: read('components.health', 'SetMaxHealth'),
      childSpawner: {
        ...(bee ? { child: value(child, 'childname') } : { unusedChildSpawnerField: value(child, 'childspawner') }),
        maxChildren: read(child, 'SetMaxChildren'),
        spawnPeriod: read(child, 'SetSpawnPeriod'),
        regenPeriod: read(child, 'SetRegenPeriod'),
        emergencyChild: value(child, 'emergencychildname'),
        emergencyPerPlayer: value(child, 'emergencychildrenperplayer'),
        emergencyEnabled: value(child, 'canemergencyspawn'),
        maxEmergencyChildren: read(child, 'SetMaxEmergencyChildren'),
        emergencyRadius: read(child, 'SetEmergencyRadius'),
      },
      timers,
      tuning: master.tuning,
      loot: read('components.lootdropper', 'SetLoot'),
      burnable: {
        time: read('components.burnable', 'SetBurnTime'),
        level: read('components.burnable', 'SetFXLevel'),
        fxPrefab,
        fxOffset: [fxOffset.x, fxOffset.y, fxOffset.z],
      },
      propagator: propagator([master, combat], bee ? 'large' : 'medium'),
      hauntValue: read('components.hauntable', 'SetHauntValue'),
      hauntTarget: (() => {
        const [, , , radius, must, cant, oneOf] = args(
          snapshot.recordings.find(entry => entry.scenario.name === 'master-haunt-target'),
          'global',
          'FindEntities',
          { entity: 0 },
        );
        return { radius, must, cant, oneOf };
      })(),
      sounds,
      ...(bee
        ? {
            frozen: (() => {
              const [symbol, build, source] = ops(combat, 'AnimState', 'OverrideSymbol')[1].args;
              return { symbol, build, source };
            })(),
            lunarHail: {
              work: read('components.lunarhailbuildup', 'SetTotalWorkAmount'),
              moonGlass: read('components.lunarhailbuildup', 'SetMoonGlassAmount'),
            },
          }
        : {
            proximity: args(master, 'components.playerprox', 'SetDist'),
            aliveMode: read('components.playerprox', 'SetPlayerAliveMode'),
            exemptSkill: args(
              snapshot.recordings.find(entry => entry.scenario.name === 'master-skill'),
              'components.skilltreeupdater',
              'IsActivated',
              { entity: null },
            )[0],
          }),
    };
  }
  function signatures(snapshot) {
    const voidCallback = { parameters: [instance], returnType: 'void' };
    const registration = (target, name, rest = [], returnType = 'void', state) => ({
      target,
      name,
      kind: 'call',
      parameters: [instance, ...rest],
      returnType,
      state,
    });
    return emitPrefabSignatures([snapshot], {
      typeImports: profile.typeImports,
      staticContracts: prefabContract(instance, [['DoTaskInTime', voidCallback]]),
      localContracts: bee ? { StartSpawning: voidCallback, StopSpawning: voidCallback } : {},
      registrations: [
        ...persistRegistrations(instance, ['OnPreLoad']),
        ...['OnEntityWake', 'OnEntitySleep'].map(name => ({ target: 'inst', name, kind: 'write', ...voidCallback })),
        registration('components.burnable', 'SetOnIgniteFn'),
        registration('components.combat', 'SetOnHit', ['PrefabInstance | undefined', 'number']),
        registration('components.hauntable', 'SetOnHauntFn', ['Haunter'], 'boolean'),
        ...(bee ? [] : [registration('components.playerprox', 'SetOnPlayerNear', ['PrefabInstance | undefined'])]),
      ],
    });
  }
  return { prefab, profile, config, signatures };
}
