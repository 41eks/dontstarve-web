import { isDeepStrictEqual } from 'node:util';

import { firstArgs, one, ops } from './config-helpers.mjs';
import { standardScenes } from './standard-scenes.mjs';

/** The profile of the pig head, which profiles.mjs does not list: its scenarios are those of record.mjs. */
export const PIGHEAD_PROFILE = {
  file: 'prefabs/stickheads.lua',
  scenes: standardScenes('pighead', {
    chains: ['blast', 'fire', 'sinking'],
    prefabFiles: [
      'prefabs/stickheads.lua',
      'prefabs/flies.lua',
      'prefabs/pigskin.lua',
      'prefabs/ash.lua',
      'prefabs/veggies.lua',
    ],
    animations: {
      pig_head: ['pig_head.zip'],
      flies: ['flies.zip'],
      pigskin: ['pigskin.zip'],
      ashes: ['ash.zip'],
      farm_plant_seeds: ['farm_plant_seeds.zip'],
    },
  }),
};

function requireSame(values, name) {
  if (values.length === 0 || values.some(value => !isDeepStrictEqual(value, values[0]))) {
    throw new Error(`${name} differs across the applicable scenarios`);
  }
  return values[0];
}

function positiveNumber(recording, target, name) {
  const { args } = one(recording, target, name);
  if (args.length !== 1 || !Number.isFinite(args[0]) || args[0] <= 0) {
    throw new Error(`Expected a positive ${target}.${name} in ${recording.scenario.name}`);
  }
  return args[0];
}

function readAppearance(recording) {
  const { assets, entity, operations, scenario } = recording;
  const prefix = operations.slice(0, operations.indexOf(one(recording, 'entity', 'SetPristine')));
  const initial = { scenario, entity, operations: prefix };
  const bank = one(initial, 'AnimState', 'SetBank').args;
  const build = one(initial, 'AnimState', 'SetBuild').args;
  const idle = one(initial, 'AnimState', 'PlayAnimation').args;
  const [asset] = assets;
  if (
    assets.length !== 1 ||
    asset?.type !== 'ANIM' ||
    build.length !== 1 ||
    typeof build[0] !== 'string' ||
    !/^[\w-]+$/.test(build[0]) ||
    asset.path !== `anim/${build[0]}.zip` ||
    bank.length !== 1 ||
    typeof bank[0] !== 'string' ||
    !bank[0] ||
    idle.length !== 1 ||
    typeof idle[0] !== 'string'
  ) {
    throw new Error('Expected one animation archive containing the recorded bank and build');
  }
  return { archive: asset.path.slice('anim/'.length), bank: bank[0], idleAnimation: idle[0] };
}

function readComponents(recording) {
  const workAction = one(recording, 'components.workable', 'SetWorkAction').args;
  const workLeft = one(recording, 'components.workable', 'SetWorkLeft');
  if (
    !isDeepStrictEqual(workAction, [{ kind: 'symbol', name: 'ACTIONS.HAMMER' }]) ||
    workLeft.args.length !== 1 ||
    !workLeft.literalArgument ||
    !Number.isSafeInteger(workLeft.args[0]) ||
    workLeft.args[0] <= 0
  ) {
    throw new Error(`Expected HAMMER and a positive integer literal for SetWorkLeft in ${recording.scenario.name}`);
  }

  const burnTime = positiveNumber(recording, 'components.burnable', 'SetBurnTime');
  const fxLevel = positiveNumber(recording, 'components.burnable', 'SetFXLevel');
  const [child] = one(recording, 'inst', 'SpawnChild').args;
  if (child !== 'flies') {
    throw new Error(`No stick head child display mapping for ${child}`);
  }
  return {
    child,
    workable: { action: workAction[0].name.slice('ACTIONS.'.length), workLeft: workLeft.args[0] },
    burnable: { burnTime, fxLevel },
  };
}

export function stickHeadConfig({ prefab, recordings }) {
  try {
    const appearance = requireSame(recordings.map(readAppearance), 'initial art and animation');
    const tags = requireSame(
      recordings.map(recording => firstArgs(ops(recording, 'inst', 'AddTag'))),
      'constructor tags',
    );
    const components = requireSame(
      recordings.filter(recording => recording.scenario.master).map(readComponents),
      'component settings',
    );
    const fullMoon = recordings.find(recording => recording.scenario.master && recording.scenario.fullMoon);
    const plays = ops(fullMoon, 'AnimState', 'PlayAnimation');
    const [idleAwake, loop] = one(fullMoon, 'AnimState', 'PushAnimation').args;
    const wakeAnimation = plays[1]?.args[0];
    if (
      plays.length !== 2 ||
      plays[1].args.length !== 1 ||
      typeof wakeAnimation !== 'string' ||
      typeof idleAwake !== 'string' ||
      loop !== false
    ) {
      throw new Error('Expected the full-moon constructor to play a wake clip and queue a one-shot idle clip');
    }
    return { ...appearance, wakeAnimation, idleAwake, tags, ...components };
  } catch (error) {
    throw new Error(`${prefab}: ${error.message}`, { cause: error });
  }
}
