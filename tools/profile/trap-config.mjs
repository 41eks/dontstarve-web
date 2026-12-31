import {
  animAssets,
  archiveName,
  args,
  bankClips,
  clipSeconds,
  facings,
  ops,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'ItemEntity';
const tuning = [
  'TRAP_USES',
  'TOTAL_DAY_TIME',
  'HAUNT_CHANCE_ALWAYS',
  'HAUNT_COOLDOWN_SMALL',
  'LAUNCH_SPEED_SMALL',
  'HAUNT_TINY',
];
const componentMethods = { trap: ['SetOnHarvestFn'], inventoryitem: ['RemoveFromOwner'], finiteuses: ['Use'] };
const target = {
  id: 'rabbit',
  prefab: 'rabbit',
  tags: ['canbetrapped'],
  position: [1, 0, 0],
  trappable: true,
  perishTime: 4,
};
const invoke = (...componentCall) => ({ componentCall });
const begin = { event: 'ondropped' };
const search = { advance: 20 };
const finish = { animationDone: 'animover' };
const tick = { advance: 1 };
const close = [{ advance: 17 }, finish, tick];
const rustle = [{ advance: 66 }, finish, tick];
const harvest = [invoke('trap', 'Harvest'), tick];
const master = (name, seed, options) => ({ name, seed, master: true, componentMethods, ...options });
const replay = (name, steps, options = {}) =>
  master(name, 42, {
    sourceComponents: ['finiteuses', 'trap', 'timer'],
    spawnStubs: ['rabbit', 'spoiled_food'],
    ...options,
    replay: {
      world: true,
      scheduler: true,
      trap: true,
      random: 0.5,
      sources: [
        'components/trap.lua',
        'components/finiteuses.lua',
        'components/timer.lua',
        'prefabs/wortox_soul_common.lua',
      ],
      entities: options.entities ?? [target],
      steps,
    },
  });

const profile = {
  file: 'prefabs/trap.lua',
  scenes: standardScenes('trap', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/trap.lua'],
    animations: { trap: ['trap.zip'] },
  }),
  requires: ['class'],
  typeImports: [[instance, '@dontstarve-web/inventory']],
  scenarios: [
    { name: 'client', master: false, seed: 42 },
    master('master', 42, {
      declarations: true,
      skins: true,
      skinInventoryNames: true,
      tuning,
      steps: [{ event: ['floater_startfloating'] }, { event: ['floater_stopfloating'] }],
    }),
    master('master-used-up', 43, { steps: [{ run: ['finiteuses', 'SetOnFinished', 'self'] }] }),
    master('master-quagmire', 44, { gameMode: 'quagmire', steps: [{ run: ['trap', 'SetOnHarvestFn', 'self'] }] }),
    replay('awake-catch-and-harvest', [begin, search, ...close, ...rustle, ...harvest]),
    replay('awake-safe-disarm', [begin, search, ...close, ...harvest], {
      entities: [{ ...target, id: 'safe', trappable: false }],
    }),
    replay('asleep-catch', [begin, search], { asleep: true }),
    replay('restore-full-then-empty', [
      invoke('trap', 'OnLoad', { sprung: true, loot: 'rabbit' }),
      tick,
      ...rustle,
      ...harvest,
      invoke('trap', 'OnLoad', { sprung: true }),
      tick,
    ]),
    replay('target-lost-before-close', [begin, search, { removeTarget: 'rabbit' }, ...close]),
    replay('last-use-still-delivers-loot', [invoke('finiteuses', 'SetUses', 1), begin, search, ...close, ...harvest]),
    replay('starvation-timer', [begin, search, ...close, { advance: 121 }]),
  ],
};

function config(snapshot) {
  const [client, master] = snapshot.recordings;
  const [archive] = animAssets(client);
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [initialClip, loop = false] = ops(client, 'AnimState', 'PlayAnimation')[0].args;
  const clipData = snapshotClips(snapshot, archive, bank, facings(client));
  if (Object.keys(clipData.clipsNotInBank).length || clipData.dynamicClips.length) {
    throw new Error('The trap plays a clip that cannot be resolved in its bank');
  }
  const skins = Object.fromEntries(
    master.skins.map(({ name, operations, spawned }) => {
      const [skin, icon] = operations;
      if (
        spawned.length ||
        operations.length !== 2 ||
        icon.name !== 'ChangeImageName' ||
        icon.args[0] !== name ||
        skin.name !== 'SetSkin' ||
        skin.args[1] !== build
      ) {
        throw new Error(`Unexpected trap skin declaration for ${name}`);
      }
      return [name, `dynamic/${skin.args[0]}.zip`];
    }),
  );
  const playthrough = snapshot.recordings.find(record => record.scenario.name === 'awake-catch-and-harvest').replay;
  const range = playthrough.operations.find(op => op.name === 'FindEntities').args[0].radius;
  const period = playthrough.operations.find(op => op.name === 'DoPeriodicTask').args[0];
  return {
    archive: archiveName(archive),
    detection: { range, period },
    bank,
    build,
    initialClip,
    loop,
    facings: facings(client),
    ...clipData,
    clipSeconds: clipSeconds(bankClips(archive, bank), snapshot.prefab),
    tags: tags(client, snapshot.file),
    skins,
    minimapIcon: args(client, 'MiniMapEntity', 'SetIcon')[0],
    sounds: written(master, 'inst', 'sounds'),
    maxUses: args(master, 'components.finiteuses', 'SetMaxUses')[0],
    targetTag: written(master, 'components.trap', 'targettag'),
    baitSortOrder: written(master, 'components.trap', 'baitsortorder'),
    floater: {
      size: args(client, 'components.floater', 'SetSize')[0],
      verticalOffset: args(client, 'components.floater', 'SetVerticalOffset')[0],
      scale: args(client, 'components.floater', 'SetScale')[0],
    },
    physics: {
      mass: args(client, 'Physics', 'SetMass')[0],
      radius: args(client, 'Physics', 'SetSphere')[0],
      friction: args(client, 'Physics', 'SetFriction')[0],
      damping: args(client, 'Physics', 'SetDamping'),
      restitution: args(client, 'Physics', 'SetRestitution')[0],
      group: args(client, 'Physics', 'SetCollisionGroup')[0],
      mask: args(client, 'Physics', 'SetCollisionMask'),
    },
    tuning: master.tuning,
  };
}

function signatures(snapshot) {
  const callback = { parameters: [instance], returnType: 'void' };
  const prefab = emitPrefabSignatures([snapshot], {
    staticContracts: prefabContract(instance),
    registrations: [],
    typeImports: profile.typeImports,
    localContracts: { onharvested: callback, on_float: callback, on_not_float: callback, on_usedup: callback },
  });
  const callbacks = snapshot.declarations.functions
    .filter(fn => fn.file === 'stategraphs/SGtrap.lua')
    .map(fn => {
      const selector = fn.scaffold.split('#')[1];
      return `  '${selector}': ${fn.signature.replace('type LuaSignature = ', '').replace('inst: unknown', 'inst: Inst')}`;
    });
  return [prefab, 'export interface TrapCallbacks<Inst> {', ...callbacks, '}'].join('\n');
}

export default { prefab: 'trap', profile, config, signatures };
