import {
  animAssets,
  archiveName,
  args,
  facings,
  firstArgs,
  ops,
  prefabContract,
  snapshotClips,
  tags,
  written,
} from './config-helpers.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

const instance = 'SculptureInstance';
const prefab = 'sculpture_knightbody';
const status = { returns: ['inspectable', 'getstatus'] };
const workleft = value => ({ set: ['workable', 'workleft', value] });
const moon = (phase, value) => ({ watch: [phase, value] });
/** The knight bank's jiggle: 12 frames at 30 fps, which DoStruggle reads as GetCurrentAnimationLength. */
const JIGGLE_SECONDS = 12 / 30;
const master = (name, options = {}) => ({
  name,
  prefab,
  master: true,
  seed: 42,
  taskHandles: true,
  animationLength: JIGGLE_SECONDS,
  ...options,
});
/** A covered sculpture loaded as finished: onworkload's MakeFixed. */
const loadFixed = [workleft(10), { work: ['SetOnLoadFn'] }];

const profile = {
  file: 'prefabs/sculptures.lua',
  scenes: standardScenes('sculpture_knightbody', {
    chains: ['blast'],
    prefabFiles: ['prefabs/sculptures.lua'],
    animations: { knight: ['sculpture_knight.zip'] },
    extraModules: ['components/lootdropper'],
  }),
  scenarios: [
    { name: 'client', prefab, master: false, seed: 42 },
    master('master', { steps: [workleft(6), status] }),
    // Mining the cover off drops the loot; the piece repairs it; mining a finished sculpture to the cover again and
    // finishing it spawns the knight head beside it instead of loot.
    master('uncover-repair-mine', {
      spawnStubs: ['sculpture_knighthead'],
      steps: [
        workleft(6),
        { work: ['SetOnFinishCallback'] },
        status,
        { field: ['repairable', 'checkmaterialfn', 'self', 'item:sculpture_knighthead:'] },
        { field: ['repairable', 'checkmaterialfn', 'self', 'item:sculpture_bishophead:'] },
        workleft(10),
        { field: ['repairable', 'onrepaired', 'self'] },
        status,
        { work: ['SetOnWorkCallback', 5, 1] },
        { work: ['SetOnFinishCallback'] },
      ],
    }),
    // A full moon makes a finished sculpture struggle; the moon setting stops it; working it while it struggles
    // reanimates a knight.
    master('fullmoon-struggle', {
      tuning: ['SCULPTURE_COVERED_WORK', 'SCULPTURE_COMPLETE_WORK'],
      spawnStubs: ['knight'],
      creatureStubs: ['knight'],
      steps: [
        ...loadFixed,
        moon('isfullmoon', true),
        status,
        { task: true },
        { task: true },
        moon('isfullmoon', false),
        moon('isfullmoon', true),
        { work: ['SetOnWorkCallback', 9, 1] },
      ],
    }),
    // The shadow chess roar reanimates a finished sculpture as a shadow knight with two gears.
    master('roar', {
      spawnStubs: ['shadow_knight'],
      creatureStubs: ['shadow_knight'],
      steps: [...loadFixed, { call: ['OnEntityWake'] }, { event: ['shadowchessroar'] }],
    }),
    // A new moon also starts the struggle; an asleep sculpture does not struggle (OnEntitySleep is CheckMorph too).
    master('newmoon', { steps: [...loadFixed, moon('isnewmoon', true)] }),
    master('newmoon-asleep', {
      asleep: true,
      steps: [...loadFixed, moon('isnewmoon', true), { call: ['OnEntitySleep'] }],
    }),
    // onworkload: a broken sculpture, and a covered one with work in between, which keeps its pose.
    master('load-broken', { steps: [workleft(0), { work: ['SetOnLoadFn'] }, status] }),
    master('load-covered', { steps: [workleft(3), { work: ['SetOnLoadFn'] }, status] }),
  ],
  typeImports: [
    ['WorkableOnWorkFn', '../../../componets/src/workable'],
    ['WorkableOnFinishFn', '../../../componets/src/workable'],
    ['Vector3', 'three'],
    ['RepairItem', '../../../componets/src/repairable'],
    [instance, '../sculptures'],
  ],
};

const same = (actual, expected, what) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected sculpture_knightbody ${what}: ${JSON.stringify(actual)}`);
  }
};
const plays = recording => ops(recording, 'AnimState', 'PlayAnimation').map(op => op.args);
const pushes = recording => ops(recording, 'AnimState', 'PushAnimation').map(op => op.args);
const returned = (recording, target, name) => firstArgs(ops(recording, target, name, { kind: 'return' }));
const sounds = recording => firstArgs(ops(recording, 'SoundEmitter', 'PlaySound'));
const tasks = recording => ops(recording, 'inst', 'DoTaskInTime').map(op => op.args);
const spawned = recording => firstArgs(ops(recording, 'global', 'SpawnPrefab', { entity: 0 }));
const lootSpawns = recording => firstArgs(ops(recording, 'components.lootdropper', 'SpawnLootPrefab'));
const after = (recording, name) => {
  const start = recording.operations.findIndex(op => op.name === name && op.entity === recording.entity);
  return { ...recording, operations: recording.operations.slice(start + 1) };
};

function config(snapshot) {
  const find = name => {
    const recording = snapshot.recordings.find(candidate => candidate.scenario.name === name);
    if (!recording) {
      throw new Error(`No sculpture_knightbody scenario ${name}`);
    }
    return recording;
  };
  const client = find('client');
  const [bank] = args(client, 'AnimState', 'SetBank');
  const [build] = args(client, 'AnimState', 'SetBuild');
  const [animation] = animAssets(client);
  same(animation, `anim/${build}.zip`, 'archive');
  const [[initialClip, ...initialLoop]] = plays(client);
  same([initialLoop, written(client, 'inst', 'scrapbook_anim')], [[], initialClip], 'initial clip');
  const clipFacings = facings(client);
  const scale = args(client, 'Transform', 'SetScale');
  same([clipFacings, scale, args(client, 'AnimState', 'SetFinalOffset')], [4, [1, 1, 1], [1]], 'transform');
  same(args(client, 'inst', 'SetPrefabName'), [prefab], 'prefab name');
  const [minimapIcon] = args(client, 'MiniMapEntity', 'SetIcon');
  same(minimapIcon, `${prefab}_fixed.png`, 'minimap icon');
  const [pointOfInterestHeight] = args(client, 'components.pointofinterest', 'SetHeight');

  // workable: MINE, a complete sculpture's work and the cover's.
  const master = find('master');
  const [maxWork] = args(master, 'components.workable', 'SetMaxWork');
  const [coveredWork] = args(master, 'components.workable', 'SetWorkLeft');
  const fullmoon = find('fullmoon-struggle');
  same(
    [maxWork, coveredWork],
    [fullmoon.tuning.SCULPTURE_COMPLETE_WORK, fullmoon.tuning.SCULPTURE_COVERED_WORK],
    'work counts',
  );
  same(args(master, 'components.workable', 'SetWorkAction')[0].name, 'ACTIONS.MINE', 'work action');
  same(returned(master, 'components.inspectable', 'getstatus'), ['COVERED'], 'covered status');

  // Uncovered: med, repairable by the knight's own piece; repaired: jiggle then the held fixed pose; mined back to the
  // cover and finished: the knight head beside it instead of loot.
  const cycle = find('uncover-repair-mine');
  const breakSound = sounds(cycle)[0];
  same(
    [plays(cycle).slice(1), pushes(cycle)],
    [[['med'], ['jiggle'], ['med']], [['fixed', false]]],
    'uncover, repair and mine poses',
  );
  same(
    returned(cycle, 'components.inspectable', 'getstatus'),
    ['UNCOVERED', 'FINISHED'],
    'uncovered and finished statuses',
  );
  same(returned(cycle, 'components.repairable', 'checkmaterialfn'), [true, false], 'checkpiece');
  const [repairMaterial] = ops(cycle, 'components.repairable', 'repairmaterial', { kind: 'write' }).map(
    op => op.args[0],
  );
  same(firstArgs(ops(cycle, 'components.workable', 'workleft', { kind: 'write' })), [0], 'covered strike');
  same(ops(cycle, 'components.lootdropper', 'DropLoot').length, 1, 'uncover loot');
  const [[, , searchRadius, attempts, checkLos, ignoreWalls]] = ops(cycle, 'global', 'FindWalkableOffset', {
    entity: 0,
  }).map(op => op.args);
  const [physicsRadius, physicsHeight] = args(client, 'Physics', 'SetCapsule');
  same(
    [physicsHeight, searchRadius, attempts, checkLos, ignoreWalls],
    [2, physicsRadius + 0.1, 60, false, false],
    'head search',
  );
  const [[piece, pieceEntity]] = ops(cycle, 'global', 'SpawnPrefab', { entity: 0 }).map(op => op.args);
  same(piece, 'sculpture_knighthead', 'piece');
  const pieceOffset = args(cycle, 'Transform', 'SetPosition', { entity: pieceEntity.entity });
  const shakeSound = sounds(cycle)[1];

  // The full moon's struggle: a first jiggle after math.random(), then each after the jiggle's length, with
  // math.random() + 0.6 more after the last of a run of max(1, math.random(3) - 1).
  const [[firstDelay], ...repeats] = tasks(fullmoon);
  if (!(firstDelay >= 0 && firstDelay < 1)) {
    throw new Error(`Unexpected sculpture_knightbody first struggle delay ${firstDelay}`);
  }
  for (const [delay] of repeats.slice(0, 2)) {
    const extra = delay - JIGGLE_SECONDS - 0.6;
    if (!(extra >= 0 && extra < 1)) {
      throw new Error(`Unexpected sculpture_knightbody struggle delay ${delay}`);
    }
  }
  same(returned(fullmoon, 'components.inspectable', 'getstatus'), ['READY'], 'ready status');
  same(firstArgs(ops(fullmoon, 'task', 'Cancel')), [undefined, undefined], 'struggle cancels');

  // Reanimate: the sketch and unlock, the transform clip, no collisions or clicks, eroding after 2 seconds, and the
  // knight in taunt; the shadow chess roar forces a shadow knight and two gears.
  const reanimate = after(fullmoon, 'SetOnWorkCallback');
  const [[unlockEvent, unlock]] = ops(fullmoon, 'TheWorld', 'PushEvent', { entity: 0 }).map(op => op.args);
  same(unlockEvent, 'ms_unlockchesspiece', 'unlock event');
  const [sketch] = lootSpawns(fullmoon);
  const [creature] = spawned(fullmoon);
  const [reanimateClip] = plays(reanimate).at(-1);
  const erode = tasks(fullmoon).at(-1);
  same(erode, [2, { kind: 'engineCallback', name: 'ErodeAway' }], 'erode');
  same(
    [tags(reanimate), written(reanimate, 'inst', 'persists'), ops(reanimate, 'Physics', 'ClearCollisionMask').length],
    [['NOCLICK'], false, 1],
    'reanimated state',
  );
  const creatureState = args(fullmoon, 'sg', 'GoToState', { entity: 2 })[0];
  const roar = find('roar');
  const [shadowCreature] = spawned(roar);
  same([lootSpawns(roar), shadowCreature], [[sketch, 'gears', 'gears'], `shadow_${creature}`], 'roar');
  same(args(roar, 'sg', 'GoToState', { entity: 2 }), [creatureState], 'shadow creature state');

  // A new moon starts the struggle; asleep, CheckMorph does not.
  same(tasks(find('newmoon')).length, 1, 'new moon struggle');
  same(tasks(find('newmoon-asleep')).length, 0, 'asleep sculpture');
  // onworkload: med with the repairable when broken; a covered sculpture keeps its constructor pose.
  same(
    [plays(find('load-broken')).slice(1), returned(find('load-broken'), 'components.inspectable', 'getstatus')],
    [[['med']], ['UNCOVERED']],
    'loaded broken',
  );
  same(plays(find('load-covered')).slice(1), [], 'loaded covered');

  const [[lootTableName, lootTable]] = ops(client, 'global', 'SetSharedLootTable', { entity: 0 }).map(op => op.args);
  same(args(master, 'components.lootdropper', 'SetChanceLootTable'), [lootTableName], 'loot table');
  const { clips, clipsNotInBank, dynamicClips } = snapshotClips(snapshot, animation, bank, clipFacings);
  return {
    archive: archiveName(animation),
    bank,
    build,
    facings: clipFacings,
    finalOffset: 1,
    scale: scale[0],
    initialClip,
    clips,
    clipsNotInBank,
    dynamicClips,
    tags: tags(client),
    physicsRadius,
    minimapIcon,
    pointOfInterestHeight,
    scrapbookSpecialInfo: written(client, 'inst', 'scrapbook_specialinfo'),
    workAction: 'MINE',
    hauntCooldown: written(master, 'components.hauntable', 'cooldown'),
    maxWork,
    coveredWork,
    lootTable: lootTable.map(([prefab, chance]) => ({ prefab, chance })),
    repairMaterial,
    piece,
    pieceSearch: { extraRadius: 0.1, attempts, fallbackOffset: pieceOffset },
    sounds: { break: breakSound, shake: shakeSound },
    struggle: { clip: 'jiggle', firstDelay: [0, 1], extraDelay: 0.6, randomDelay: 1, runCounts: 3 },
    reanimate: {
      clip: reanimateClip,
      unlock,
      sketch,
      creature,
      shadowCreature,
      shadowLoot: ['gears', 'gears'],
      creatureState,
      erodeDelay: erode[0],
      aggroRange: 20,
    },
  };
}

const call = parameters => ({ parameters, returnType: 'void' });
function signatures(snapshot) {
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: [],
    localContracts: {
      onworked: call([instance, `Parameters<WorkableOnWorkFn<${instance}>>[1]`, 'number']),
      DoStruggle: call([instance, 'number']),
      StartStruggle: call([instance]),
      StopStruggle: call([instance]),
      CheckMorph: call([instance]),
      MakeFixed: call([instance]),
      checkpiece: { parameters: [instance, 'RepairItem'], returnType: 'true | readonly [false, string]' },
      MakeBroken: call([instance]),
      getstatus: { parameters: [instance], returnType: 'string' },
      NoHoles: { parameters: ['Vector3'], returnType: 'boolean' },
      onworkfinished: call([instance, `Parameters<WorkableOnFinishFn<${instance}>>[1]`]),
      onworkload: call([instance]),
      onshadowchessroar: call([instance]),
      Reanimate: call([instance, 'unknown']),
      fn: { parameters: [], returnType: instance },
    },
  });
}

export default { prefab, profile, config, signatures };
