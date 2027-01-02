import { isDeepStrictEqual } from 'node:util';

import {
  animAssets,
  archiveName,
  args,
  bankClips,
  facings,
  ops,
  persistRegistrations,
  prefabContract,
  propagator,
  snapshotClips,
  written,
} from './config-helpers.mjs';
import { inventoryPhysics } from './bundle-config.mjs';
import { launchHaunt } from './held-item.mjs';
import { emitPrefabSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { standardScenes } from './standard-scenes.mjs';

// prefabs/blueprint.lua makes one prefab per learnable recipe with MakeSpecificBlueprint, `bundlewrap_blueprint` (whose
// recipe is TECH.LOST, so rare) among them, and the random `blueprint` with MakeAnyBlueprint. SetPrefabName names every
// one of them `blueprint`: a saved one is spawned as a random blueprint, and its OnLoad gives it its recipe back. No
// stategraph, brain or skin.
/** A learner whose builder answers KnowsRecipe and CanLearn, then teacher:Teach(learner). */
const teach = (knows, learn, setup = '') => ({
  fixture: `local inst, argument = ...
    local learner = argument("entity:player")
    TaughtRecipes = {}
    learner.components.builder = {
      KnowsRecipe = function(_, recipe, ignore_tempbonus) assert(ignore_tempbonus == true) return ${knows} end,
      CanLearn = function(_, recipe) return ${learn} end,
      UnlockRecipe = function(_, recipe) learner:PushEvent("unlocked:" .. recipe) end,
    }
    ${setup}
    local ok, reason = inst.components.teacher:Teach(learner)
    learner:PushEvent("taught", { ok = ok, reason = reason })`,
});
const tuning = ['LAUNCH_SPEED_SMALL', 'HAUNT_CHANCE_ALWAYS', 'HAUNT_TINY', 'HAUNT_CHANCE_HALF', 'HAUNT_SMALL'];
const load = data => ({ call: ['OnLoad', data] });
/** The hauntable's reaction with every math.random() at `roll`, for a haunter whose builder knows all or nothing. */
const haunt = (roll, knows = false) => ({
  fixture: `local inst, argument = ...
    local haunter = argument("entity:player")
    haunter.components.builder = {
      KnowsRecipe = function() return ${knows} end,
      CanLearn = function() return true end,
    }
    -- physics.lua's Launch throws it; only that it was thrown is of interest here.
    Launch = function(_, launcher, speed) launcher:PushEvent("launched", { speed = speed }) end
    local random = math.random
    math.random = function(bound)
      if bound == nil then return ${roll} end
      haunter:PushEvent("choosing", { from = bound })
      return 1
    end
    haunter:PushEvent("haunted", { result = inst.components.hauntable.onhaunt(inst, haunter) })
    math.random = random`,
});

const base = { seed: 42, sourceComponents: ['teacher', 'erasablepaper'] };
const haunted = {
  ...base,
  sourceComponents: [...base.sourceComponents, 'hauntable'],
  instanceMethods: ['AddOrRemoveTag'],
};

const profile = {
  file: 'prefabs/blueprint.lua',
  scenes: standardScenes('bundlewrap_blueprint', {
    chains: ['sinking'],
    prefabFiles: ['prefabs/blueprint.lua'],
    animations: { blueprint: ['blueprint.zip'], blueprint_rare: ['blueprint_rare.zip'] },
  }),
  // `pairs` walks AllRecipes in the order of its names, so the random choices of a seed are the same in every run.
  stubs: {
    'blueprint/engine': `local next_pairs = pairs
      function pairs(t)
        if t ~= rawget(_G, "AllRecipes") then return next_pairs(t) end
        local names = {}
        for name in next_pairs(t) do names[#names + 1] = name end
        table.sort(names)
        local i = 0
        return function() i = i + 1 if names[i] ~= nil then return names[i], t[names[i]] end end
      end
      -- Where a player stands says what it can learn: x 0 anything, x 1 nothing new, x 2 nothing at all.
      for _, player in next_pairs(rawget(_G, "AllPlayers") or {}) do
        player.components.builder = {
          KnowsRecipe = function() return player:GetPosition().x == 1 end,
          CanLearn = function() return player:GetPosition().x ~= 2 end,
        }
      end`,
  },
  requires: ['class', 'strings', 'stringutil', 'simutil', 'gamemodes', 'recipes'],
  scenarios: [
    { name: 'client', master: false, ...base },
    { name: 'master', master: true, ...base, tuning, skins: true, steps: [{ save: true }] },
    { name: 'teach', master: true, ...base, steps: [teach(false, true)] },
    { name: 'teach-known', master: true, ...base, steps: [teach(true, true)] },
    { name: 'teach-cantlearn', master: true, ...base, steps: [teach(false, false)] },
    {
      name: 'teach-no-recipe',
      master: true,
      ...base,
      steps: [teach(false, true, 'inst.components.teacher:SetRecipe(nil)')],
    },
    { name: 'status', master: true, ...base, steps: [{ returns: ['inspectable', 'getstatus'] }] },
    {
      name: 'load-rare',
      master: true,
      ...base,
      steps: [load({ recipetouse: 'bundlewrap', is_rare: true }), { save: true }],
    },
    // The two an entity saved as `blueprint` loads into: it is spawned as a random common blueprint first.
    ...[
      ['any', []],
      ['any-load-common', [load({ recipetouse: 'rope' }), { save: true }]],
      ['any-load-rare', [load({ recipetouse: 'bundlewrap', is_rare: true }), { save: true }]],
      ['any-load-unknown', [load({ recipetouse: 'no_such_recipe' })]],
      ['any-load-empty', [load({})]],
      ['any-status', [{ returns: ['inspectable', 'getstatus'] }]],
    ].map(([name, steps]) => ({ name, prefab: 'blueprint', master: true, ...base, players: [], steps })),
    ...[
      ['any-unknown', 0],
      ['any-known', 1],
      ['any-cantlearn', 2],
    ].map(([name, x]) => ({
      name,
      prefab: 'blueprint',
      master: true,
      ...base,
      players: [{ position: [x, 0, 0] }],
    })),
    // The propagator's second draw.
    { name: 'any-seed', prefab: 'blueprint', master: true, ...base, seed: 43, players: [] },
    // OnHaunt after a launch: a common blueprint turns into another recipe of its tab on a roll of .5 or less.
    { name: 'haunt-common', prefab: 'blueprint', master: true, ...haunted, players: [], steps: [haunt(0.4)] },
    { name: 'haunt-common-missed', prefab: 'blueprint', master: true, ...haunted, players: [], steps: [haunt(0.6)] },
    {
      name: 'haunt-common-known',
      prefab: 'blueprint',
      master: true,
      ...haunted,
      players: [],
      steps: [haunt(0.4, true)],
    },
    { name: 'haunt-rare', master: true, ...haunted, steps: [haunt(0.4)] },
  ],
  typeImports: [
    ['BlueprintInstance', '../blueprint'],
    ['PrefabInstance', '../prefabInstance'],
    ['EntityPersistData', '../saveRecord'],
    ['Recipe', '../../../componets/src/recipes'],
  ],
};

function find(snapshot, name) {
  const recording = snapshot.recordings.find(({ scenario }) => scenario.name === name);
  if (!recording) {
    throw new Error(`Missing ${name} recording`);
  }
  return recording;
}

/** The last bank, build and image an entity took, with the archive its bank is in. */
function art(recording) {
  const last = (target, name) => ops(recording, target, name).at(-1).args[0];
  const build = last('AnimState', 'SetBuild');
  const archive = `${build}.zip`;
  if (!animAssets(recording).map(archiveName).includes(archive)) {
    throw new Error(`The blueprint does not list ${archive}`);
  }
  return {
    archive,
    bank: last('AnimState', 'SetBank'),
    build,
    image: last('components.inventoryitem', 'ChangeImageName'),
  };
}

function config(snapshot) {
  const client = find(snapshot, 'client');
  const master = find(snapshot, 'master');
  const common = find(snapshot, 'any');
  if (master.skins.length) {
    throw new Error('blueprint.lua has no skins in skinprefabs.lua');
  }
  const [clip, loop = false] = args(master, 'AnimState', 'PlayAnimation');
  const rare = art(master);
  const plain = art(common);
  const clips = snapshotClips(snapshot, `anim/${plain.archive}`, plain.bank, facings(client));
  const rareClips = bankClips(`anim/${rare.archive}`, rare.bank);
  if (!Object.hasOwn(clips.clips, clip) || !rareClips.has(clip)) {
    throw new Error('A blueprint bank has no idle clip');
  }
  const loaded = find(snapshot, 'any-load-rare');
  if (!isDeepStrictEqual(art(loaded), rare)) {
    throw new Error('OnLoad of a rare blueprint draws other art than its constructor');
  }
  const removed = ops(loaded, 'inst', 'RemoveComponent').map(op => op.args[0]);
  if (
    !isDeepStrictEqual(removed, ['burnable', 'propagator']) ||
    ops(master, 'components.burnable', 'SetBurnTime').length
  ) {
    throw new Error('Expected a rare blueprint not to burn');
  }
  const status = name =>
    find(snapshot, name).operations.find(op => op.kind === 'return' && op.name === 'getstatus').args[0];
  return {
    prefab: args(master, 'inst', 'SetPrefabName')[0],
    specific: { prefab: snapshot.prefab, recipe: written(master, 'inst', 'recipetouse') },
    facings: facings(client),
    idle: clip,
    loop,
    common: plain,
    rare,
    pickupSound: written(master, 'inst', 'pickupsound'),
    scrapbookProxy: written(master, 'inst', 'scrapbook_proxy'),
    scrapbookSpeechStatus: written(common, 'inst', 'scrapbook_speechstatus'),
    physics: inventoryPhysics(client),
    floater: {
      size: args(client, 'components.floater', 'SetSize')[0],
      scale: args(client, 'components.floater', 'SetScale')[0],
    },
    fuel: written(master, 'components.fuel', 'fuelvalue'),
    burnable: {
      fxLevel: args(common, 'components.burnable', 'SetFXLevel')[0],
      burnTime: args(common, 'components.burnable', 'SetBurnTime')[0],
      propagator: propagator([common, find(snapshot, 'any-seed')], 'small'),
    },
    haunt: launchHaunt(master),
    // OnHaunt: a new recipe of the same tab on a roll of chance or less.
    hauntRecipe: { chance: master.tuning.HAUNT_CHANCE_HALF, value: master.tuning.HAUNT_SMALL },
    status: { rare: status('status'), common: status('any-status') },
    ...clips,
  };
}

function signatures(snapshot) {
  const instance = 'BlueprintInstance';
  return emitPrefabSignatures([snapshot], {
    typeImports: profile.typeImports,
    staticContracts: prefabContract(instance),
    registrations: persistRegistrations(instance, ['OnSave', 'OnLoad']),
    localContracts: {
      getstatus: { parameters: [instance], returnType: 'string' },
      OnTeach: { parameters: [instance, 'PrefabInstance'], returnType: 'void' },
      CanBlueprintRandomRecipe: { parameters: ['Recipe'], returnType: 'boolean' },
      CanBlueprintSpecificRecipe: { parameters: ['Recipe'], returnType: 'boolean' },
      OnHaunt: { parameters: [instance, 'PrefabInstance'], returnType: 'boolean' },
      fn: { parameters: ['boolean | undefined'], returnType: instance },
      MakeAnyBlueprint: { parameters: [], returnType: instance },
      MakeSpecificBlueprint: { parameters: ['string'], returnType: `() => ${instance}` },
    },
  });
}

export default { prefab: 'bundlewrap_blueprint', profile, config, signatures };
