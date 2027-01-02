import { readFileSync } from 'node:fs';

import { clipCatalog } from './clip-scan.mjs';
import { animAssets, args, facings, ops, tags } from './config-helpers.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { defineScene } from './scene-definition.mjs';
import { byName, entered } from './spider-profile.mjs';
import { standardScenes } from './standard-scenes.mjs';

/** One of the construction's operations as text, without its source line. */
const text = ({ kind, target, name, args: values }) => JSON.stringify([kind, target, name, values]);

/** What `actual` has more of than `expected`, by name. */
function extra(actual, expected) {
  const left = expected.map(text);
  return actual
    .filter(op => {
      const at = left.indexOf(text(op));
      if (at >= 0) {
        left.splice(at, 1);
      }
      return at < 0;
    })
    .map(op => op.name);
}

const construction = ({ entity, operations }) => operations.filter(op => op.entity === entity);

/** What nightmare_common_postinit and nightmare_master_postinit do on top of the constructor, in any order. */
const NIGHTMARE = {
  client: ['SetBuild', 'AddTag', 'AddTag'],
  master: [
    'SetBuild',
    'AddTag',
    'AddTag',
    'AddComponent',
    'SetFXLevel',
    'SetMultipliers',
    'kind',
    'SetChanceLootTable',
  ],
};

/** clockwork_common.lua MakeHealthRegen, which only the normal postinits call. */
export const HEALTH_REGEN = ['ListenForEvent', 'ListenForEvent'];

/**
 * standard-combat, and `firestaff-burns` for the chain `fire`: its propagator takes no heat (standardcomponents.lua
 * MakeMediumBurnableCharacter and MakeLargeBurnableCharacter), so no star lights it. A player's fire staff does (staff.lua
 * onattack_red), it burns out alive, and neither the one beside it nor the one far off catches fire.
 */
export function clockworkScenes(prefab, prefabFile, { prefabFiles = [], animations, chains = ['combat', 'freeze'] }) {
  const options = {
    // The brains use Leash and FaceEntity without requiring them; lootdropper.lua defines SetSharedLootTable.
    extraModules: ['components/lootdropper', 'behaviours/leash', 'behaviours/faceentity'],
    prefabFiles: [
      prefabFile,
      'prefabs/fx.lua',
      'prefabs/gears.lua',
      'prefabs/gem.lua',
      'prefabs/nightmarefuel.lua',
      'prefabs/thulecite_pieces.lua',
      ...prefabFiles,
    ],
    animations: {
      gears: ['gears.zip'],
      gems: ['gems.zip'],
      nightmarefuel: ['nightmarefuel.zip'],
      thulecite_pieces: ['thulecite_pieces.zip'],
      ...animations,
    },
  };
  return [
    // It sinks until it has been washed ashore.
    ...standardScenes(prefab, { chains, sinkFor: 400, ...options }),
    defineScene('firestaff-burns', 42, {
      noEvent: true,
      entities: [
        { id: 'subject', prefab, position: [0, 0, 0] },
        { id: 'near', prefab, position: [-3, 0, 0] },
        { id: 'far', prefab, position: [80, 0, 0] },
        { id: 'staff', prefab: 'firestaff' },
        {
          id: 'attacker',
          player: true,
          tags: ['character'],
          health: 1000,
          damage: 10,
          radius: 0.5,
          position: [7, 0, 0],
          inventory: true,
        },
      ],
      steps: [
        { equip: ['staff', 'attacker'] },
        { advance: 5 },
        { attack: ['attacker', 'subject'] },
        // Lit within 10, it burns for 8 s, a rook for 10.
        { advance: 330 },
      ],
      ...options,
      extraModules: ['tiledefs', 'recipes', 'ocean_util', 'prefabutil', ...options.extraModules],
      prefabFiles: [
        ...options.prefabFiles,
        'prefabs/staff.lua',
        'prefabs/staff_projectile.lua',
        'prefabs/character_fire.lua',
        'prefabs/firefx_light.lua',
      ],
      animations: {
        ...options.animations,
        staffs: ['staffs.zip'],
        projectile: ['staff_projectile.zip'],
        fire_large_character: ['fire_large_character.zip'],
      },
      calls: { burnable: ['Ignite', 'Extinguish'], health: ['DoFireDamage'], combat: ['ShareTarget'] },
      quiet: ['percentusedchange', 'firedamage'],
    }),
  ];
}

/**
 * `<piece>_nightmare` of prefabs/<piece>.lua: the constructor, stategraph, brain and callbacks of `<piece>`, whose
 * profile `base` records and checks them. This one records what the nightmare postinits change, fails when the rest of
 * the construction is not that of `base`, and replays `replays` of it for the sound paths. `voiced` are the fields the
 * postinit writes beside `kind`, `normal` the calls of the normal postinits.
 */
export function nightmareClockworkProfile({ base, replays, voiced, normal, scene }) {
  const piece = base.prefab;
  const prefab = `${piece}_nightmare`;
  const names = ['client', 'master', ...replays.map(name => `replay-${name}`)];

  function config(snapshot) {
    const recordings = byName(snapshot);
    const { client, master } = recordings;
    const plainSnapshot = JSON.parse(readFileSync(profileSnapshotFile(piece), 'utf8'));
    const plain = byName(plainSnapshot);
    const same = (actual, expected, what) => {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(`Unexpected ${prefab} ${what}: ${JSON.stringify(actual)}, not ${JSON.stringify(expected)}`);
      }
    };
    const differs = (name, added, removed) => {
      const [own, others] = [construction(recordings[name]), construction(plain[name])];
      same(extra(own, others).sort(), [...added].sort(), `${name} additions`);
      same(extra(others, own).sort(), [...removed].sort(), `${name} omissions`);
    };
    differs('client', NIGHTMARE.client, normal.client);
    differs('master', [...NIGHTMARE.master, ...voiced], normal.master);
    for (const name of replays) {
      same(entered(recordings[`replay-${name}`]), entered(plain[`replay-${name}`]), `states of ${name}`);
    }
    const [bank] = args(client, 'AnimState', 'SetBank');
    const [build] = args(client, 'AnimState', 'SetBuild');
    same(animAssets(client).includes(`anim/${build}.zip`), true, 'build asset');
    // The base's profile answers for the clips its bank does not have, those of the bishop's shot fx: no others here.
    const missing = ({ clipPlays }) =>
      Object.keys(clipCatalog({ plays: clipPlays, bankClips: base.clips(), facings: facings(client) }).clipsNotInBank);
    const known = missing(plainSnapshot);
    same(
      missing(snapshot).filter(clip => !known.includes(clip)),
      [],
      'clips not in the bank',
    );
    // The postinit's write follows the constructor's.
    const last = name => ops(master, 'inst', name, { kind: 'write' }).at(-1).args[0];
    const [table] = args(master, 'components.lootdropper', 'SetChanceLootTable');
    const loot = ops(master, 'global', 'SetSharedLootTable', { entity: 0 }).find(op => op.args[0] === table).args[1];
    return {
      prefab,
      buildArchive: `${build}.zip`,
      bank,
      build,
      tags: tags(client),
      kind: last('kind'),
      ...Object.fromEntries(voiced.map(name => [name, last(name)])),
      acidinfusible: {
        fxLevel: args(master, 'components.acidinfusible', 'SetFXLevel')[0],
        multipliers: args(master, 'components.acidinfusible', 'SetMultipliers')[0],
      },
      loot: { table, entries: loot },
    };
  }

  const { scenarios, ...profile } = base.profile;
  return {
    prefab,
    profile: {
      ...profile,
      scenarios: scenarios.filter(({ name }) => names.includes(name)).map(scenario => ({ ...scenario, prefab })),
      scenes: clockworkScenes(prefab, `prefabs/${piece}.lua`, scene),
    },
    config,
    signatures: base.signatures,
  };
}
