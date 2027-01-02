import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { Vector3 } from 'three';
import { TILE_SIZE } from './tile';
import PREFAB_SOUNDS from './prefabSounds.json' with { type: 'json' };
import { PrefabDependencies } from './prefabDependencies';

// dontstarve.fev file_index is zero-based; these vgmstream stream IDs are one-based.
const sounds = {
  // winona_spotlight.lua: dontstarve.fev common/together/spot_light and catapult, and meta4.fev winona_spotlight.
  'dontstarve/common/together/catapult/hit': {
    bank: 'sfx',
    streams: [595, 596, 597, 598, 599, 600],
    loop: false,
    volume: 0.7943282127380371,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/common/together/spot_light/electricity': {
    bank: 'sfx',
    streams: [960, 961, 962, 963, 964, 965, 966, 967, 968, 969],
    loop: false,
    volume: 0.5623413324356079,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/common/together/spot_light/on': {
    bank: 'sfx',
    streams: [989, 990, 991],
    loop: false,
    volume: 0.5623413324356079,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/common/together/spot_light/on_hum_LP': {
    bank: 'sfx',
    streams: [970],
    loop: true,
    volume: 0.0467735156416893,
    pitchOctaves: -0.02083333395421505,
  },
  'dontstarve/common/together/spot_light/place': {
    bank: 'sfx',
    streams: [992],
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve/common/together/spot_light/destroy': {
    bank: 'sfx',
    streams: [959],
    loop: false,
    volume: 0.6569011211395264,
  },
  'meta4/winona_spotlight/collapse': { bank: 'meta4', streams: [352], loop: false, volume: 0.6569011211395264 },
  'meta4/winona_spotlight/deploy': { bank: 'meta4', streams: [353], loop: false, volume: 0.7079457640647888 },
  'meta4/winona_battery/battery_low_collapse': {
    bank: 'meta4',
    streams: [339],
    loop: false,
    volume: 0.5623413324356079,
  },
  'meta4/winona_battery/battery_low_deploy': { bank: 'meta4', streams: [342], loop: false, volume: 0.5623413324356079 },
  'meta4/winona_battery/battery_level_1_f19': {
    bank: 'meta4',
    streams: [343],
    loop: false,
    volume: 0.5623413324356079,
  },
  'meta4/winona_battery/battery_level_2_f19': {
    bank: 'meta4',
    streams: [344],
    loop: false,
    volume: 0.5623413324356079,
  },
  'meta4/winona_battery/battery_level_3_f19': {
    bank: 'meta4',
    streams: [345],
    loop: false,
    volume: 0.5623413324356079,
  },
  'meta4/winona_battery/battery_level_4_f19': {
    bank: 'meta4',
    streams: [346],
    loop: false,
    volume: 0.5623413324356079,
  },
  'meta4/winona_battery/battery_level_5_f19': {
    bank: 'meta4',
    streams: [347],
    loop: false,
    volume: 0.5623413324356079,
  },
  'meta4/winona_battery/battery_level_6_f19': {
    bank: 'meta4',
    streams: [348],
    loop: false,
    volume: 0.5623413324356079,
  },
  // winona_battery_low.lua: dontstarve.fev common/together/battery. on_LP's four sounddefs (2820 to 2823)
  // each cover a range of `intensity` and crossfade where the ranges overlap, linearly here. Its FMOD Lowpass and Highpass
  // filters (EPRP 367 to 369) are not modelled.
  'dontstarve/common/together/battery/place': { bank: 'sfx', streams: [478], loop: false, volume: 0.7943282127380371 },
  'dontstarve/common/together/battery/up': { bank: 'sfx', streams: [994], loop: false, volume: 0.5339492559432983 },
  'dontstarve/common/together/battery/down': { bank: 'sfx', streams: [993], loop: false, volume: 0.5495408773422241 },
  'dontstarve/common/together/battery/on_LP': {
    bank: 'sfx',
    streams: [473],
    loop: true,
    volume: 0.10471285134553909,
    layers: [
      { bank: 'sfx', streams: [474] },
      { bank: 'sfx', streams: [475] },
      { bank: 'sfx', streams: [476] },
    ],
    intensity: [
      [
        [0, 1],
        [0.1215, 1],
        [0.3, 0],
      ],
      [
        [0.1215, 0],
        [0.3, 1],
        [0.4454, 1],
        [0.6243, 0],
      ],
      [
        [0.4454, 0],
        [0.6243, 1],
        [0.7053, 1],
        [0.8582, 0],
      ],
      [
        [0.7053, 0],
        [0.8582, 1],
      ],
    ],
  },
  // Sounddefs 170 and 171; the third layer's 178, add_nightmarefuel, sounds once as the loop starts and is left out.
  'meta4/winona_battery/nightmarefuel_powered': {
    bank: 'meta4',
    streams: [21],
    loop: true,
    volume: 0.3981071710586548,
    fadeOut: 1,
    layers: [{ bank: 'meta4', streams: [540] }],
  },
  // firesuppressor.lua and SGfiresuppressor.lua: dontstarve_DLC001.fev common.
  'dontstarve_DLC001/common/machine_fuel': {
    bank: 'lightninggoat',
    streams: [48, 46, 47],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.223872110247612,
    layers: [
      { bank: 'stuff', streams: [33, 34, 35, 36, 37], playMode: 'randomNoRepeat' },
      { bank: 'bearger', streams: [33, 34, 35], playMode: 'randomNoRepeat' },
    ],
  },
  'dontstarve_DLC001/common/firesupressor_on': {
    bank: 'stuff',
    streams: [41],
    loop: false,
    volume: 0.19952623546123505,
  },
  'dontstarve_DLC001/common/firesupressor_off': {
    bank: 'stuff',
    streams: [40],
    loop: false,
    volume: 0.19498446583747864,
  },
  'dontstarve_DLC001/common/firesupressor_idle': {
    bank: 'stuff',
    streams: [38],
    loop: true,
    volume: 0.07079457491636276,
  },
  'dontstarve_DLC001/common/firesupressor_chuff': {
    bank: 'stuff',
    streams: [33, 34, 35, 36, 37],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.09015711396932602,
  },
  'dontstarve_DLC001/common/firesupressor_warningbell': {
    bank: 'stuff',
    streams: [19],
    loop: false,
    volume: 0.1798870861530304,
  },
  'dontstarve_DLC001/common/firesupressor_spin': {
    bank: 'stuff',
    streams: [44],
    loop: false,
    volume: 0.1412537544965744,
  },
  'dontstarve_DLC001/common/firesupressor_shoot': {
    bank: 'stuff',
    streams: [42, 43],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.19952623546123505,
  },
  'dontstarve_DLC001/common/firesupressor_craft': {
    bank: 'stuff',
    streams: [32],
    loop: false,
    volume: 0.17782793939113617,
  },
  // merm.lua and SGmerm.lua: dontstarve.fev creatures/merm, of merm.fsb and wurt.fsb, and characters/wurt/merm.
  // Nothing plays its sounds.talk (characters/wurt/merm/warrior/talk).
  'dontstarve/creatures/merm/attack': {
    bank: 'merm',
    streams: [1, 2, 3, 4, 5, 6, 7],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/merm/death': {
    bank: 'merm',
    streams: [8, 9, 10, 11],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: -0.0416666679084301,
  },
  'dontstarve/creatures/merm/hurt': {
    bank: 'merm',
    streams: [12, 14, 15, 16, 17, 18, 19, 20, 21, 13],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/creatures/merm/sleep': {
    bank: 'merm',
    streams: [32, 33, 34, 35, 36, 37, 38, 39],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.1258925348520279,
    pitchOctaves: -0.0416666679084301,
  },
  'dontstarve/creatures/merm/eat': {
    bank: 'wurt',
    streams: [79, 86, 80, 81, 82, 83, 84, 85],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.06309573352336884,
    pitchOctaves: 0.1041666641831398,
  },
  'dontstarve/creatures/merm/mermummy_attack': {
    bank: 'merm',
    streams: [1, 3, 2, 4],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6309573650360107,
    pitchOctaves: -0.3125,
  },
  // The FEV playlist also has bat.fsb 55, 67 ms of silence: one idle in six says nothing, which a one-bank list lacks.
  'dontstarve/creatures/merm/mermummy_idle': {
    bank: 'merm',
    streams: [24, 28, 27, 26, 25],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
    pitchOctaves: -0.3125,
  },
  'dontstarve/characters/wurt/merm/warrior/yell': {
    bank: 'wurt',
    streams: [65, 67, 66],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.23442287743091583,
  },
  'dontstarve/characters/wurt/merm/buff': {
    bank: 'quagmire',
    streams: [241],
    loop: false,
    volume: 0.3162277638912201,
    layers: [
      { bank: 'quagmire', streams: [242, 244, 243], playMode: 'randomNoRepeat' },
      { bank: 'sfx', streams: [408, 409, 410, 411, 412], playMode: 'randomNoRepeat' },
      { bank: 'sfx', streams: [404, 407, 405, 406], playMode: 'randomNoRepeat' },
    ],
  },
  'dontstarve/characters/wurt/merm/transform_pre': {
    bank: 'wurt',
    streams: [5],
    loop: false,
    volume: 0.5495408773422241,
    pitchOctaves: -0.1666666716337204,
    layers: [
      { bank: 'wurt', streams: [8] },
      { bank: 'wurt', streams: [10] },
      { bank: 'wurt', streams: [61, 64, 62, 63], playMode: 'randomNoRepeat' },
    ],
  },
  // commonstates.lua PlayMiningFX on something frozen.
  'dontstarve_DLC001/common/iceboulder_hit': {
    bank: 'stuff',
    streams: [20, 21, 22, 23, 24],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  'dontstarve/creatures/bunnyman/idle_med': {
    bank: 'bunnyman',
    streams: [44, 45, 46, 47],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve/creatures/bunnyman/angry_idle': {
    bank: 'bunnyman',
    streams: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve/creatures/bunnyman/happy': {
    bank: 'bunnyman',
    streams: [26, 27, 28, 29, 30],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve/creatures/bunnyman/death': {
    bank: 'bunnyman',
    streams: [21, 22, 23, 24],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/creatures/bunnyman/attack': {
    bank: 'bunnyman',
    streams: [10, 11, 12, 13, 14, 15],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/bunnyman/bite': {
    bank: 'bunnyman',
    streams: [16, 17, 18, 19, 20],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/bunnyman/eat': {
    bank: 'bunnyman',
    streams: [25],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.19952623546123505,
  },
  // SGrocky.lua → dontstarve.fev creatures/rocklobster. PlayLobSound's `size` (0 at ROCKY_MIN_SCALE, 1 at ROCKY_MAX_SCALE)
  // drives a pitch envelope (EPRP y .5416667 → .4791667 on FMOD Designer's ±4 octaves, .5 being unchanged): four
  // semitones up for the smallest to two down for the largest. `explode` takes the parameter without an envelope.
  'dontstarve/creatures/rocklobster/idle': {
    bank: 'rocklobster',
    streams: [44, 47, 48, 49, 50, 51, 52, 53, 54, 45, 46],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: -0.125,
    fadeOut: 0.2,
    layers: [
      {
        bank: 'rocklobster',
        streams: [2, 3, 4, 5, 6, 7, 8, 9, 10],
        playMode: 'randomNoRepeat',
      },
    ],
    sizePitch: [
      [0, 1 / 3],
      [1, -1 / 6],
    ],
  },
  'dontstarve/creatures/rocklobster/foley': {
    bank: 'rocklobster',
    streams: [55, 56, 57, 58, 59, 60, 61],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.17782793939113617,
    fadeOut: 0.2,
    layers: [
      {
        bank: 'rocklobster',
        streams: [11, 12, 13, 14, 15, 16, 17, 18],
        playMode: 'randomNoRepeat',
      },
    ],
    sizePitch: [
      [0, 1 / 3],
      [1, -1 / 6],
    ],
  },
  'dontstarve/creatures/rocklobster/taunt': {
    bank: 'rocklobster',
    streams: [72, 73, 74, 75, 76],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7079457640647888,
    fadeOut: 0.2,
    layers: [
      {
        bank: 'rocklobster',
        streams: [2, 3, 4, 5, 6, 7, 8, 9, 10],
        playMode: 'randomNoRepeat',
      },
    ],
    sizePitch: [
      [0, 1 / 3],
      [1, -1 / 6],
    ],
  },
  'dontstarve/creatures/rocklobster/attack': {
    bank: 'rocklobster',
    streams: [19, 20, 21, 22, 23, 24, 25],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5011872053146362,
    fadeOut: 0.2,
    layers: [
      {
        bank: 'rocklobster',
        streams: [2, 3, 4, 5, 6, 7, 8, 9, 10],
        playMode: 'randomNoRepeat',
      },
    ],
    sizePitch: [
      [0, 1 / 3],
      [1, -1 / 6],
    ],
  },
  'dontstarve/creatures/rocklobster/hide': {
    bank: 'rocklobster',
    streams: [31],
    loop: false,
    volume: 0.3162277638912201,
    fadeOut: 0.2,
    layers: [
      {
        bank: 'rocklobster',
        streams: [55, 56, 57, 58, 59, 60, 61],
        playMode: 'randomNoRepeat',
      },
      { bank: 'sfx', streams: [853, 856, 855, 854], playMode: 'randomNoRepeat' },
    ],
    sizePitch: [
      [0, 1 / 3],
      [1, -1 / 6],
    ],
  },
  'dontstarve/creatures/rocklobster/sleep': {
    bank: 'rocklobster',
    streams: [62, 64, 65, 66, 67, 68, 69, 70, 71, 63],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.17782793939113617,
    fadeOut: 0.2,
    layers: [
      {
        bank: 'rocklobster',
        streams: [2, 3, 4, 5, 6, 7, 8, 9, 10],
        playMode: 'randomNoRepeat',
      },
    ],
    sizePitch: [
      [0, 1 / 3],
      [1, -1 / 6],
    ],
  },
  'dontstarve/creatures/rocklobster/clawsnap_small': {
    bank: 'rocklobster',
    streams: [32, 33, 35],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
  },
  'dontstarve/creatures/rocklobster/clawsnap': {
    bank: 'rocklobster',
    streams: [32, 33, 35],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: 0.25,
  },
  'dontstarve/creatures/rocklobster/attack_whoosh': {
    bank: 'sfx',
    streams: [1249, 1250, 1251, 1252],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: -0.125,
  },
  'dontstarve/creatures/rocklobster/hurt': {
    bank: 'rocklobster',
    streams: [37, 38, 39, 40, 41, 42, 43],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6309573650360107,
    fadeOut: 0.2,
    layers: [
      {
        bank: 'rocklobster',
        streams: [11, 12, 13, 14, 15, 16, 17, 18],
        playMode: 'randomNoRepeat',
      },
    ],
    sizePitch: [
      [0, 1 / 3],
      [1, -1 / 6],
    ],
  },
  'dontstarve/creatures/rocklobster/death': {
    bank: 'rocklobster',
    streams: [26, 27, 28, 29, 30],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6309573650360107,
    fadeOut: 0.2,
    layers: [
      {
        bank: 'rocklobster',
        streams: [2, 3, 4, 5, 6, 7, 8, 9, 10],
        playMode: 'randomNoRepeat',
      },
    ],
    sizePitch: [
      [0, 1 / 3],
      [1, -1 / 6],
    ],
  },
  'dontstarve/creatures/rocklobster/explode': {
    bank: 'rocklobster',
    streams: [55, 56, 57, 58, 59, 60, 61],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
    fadeOut: 0.2,
    layers: [
      {
        bank: 'rocklobster',
        streams: [31],
      },
    ],
  },
  'dontstarve/creatures/rocklobster/footstep': {
    bank: 'rocklobster',
    streams: [32, 33, 34, 35, 36],
    loop: false,
    volume: 0.19952623546123505,
  },
  'dontstarve/creatures/bunnyman/hurt': {
    bank: 'bunnyman',
    streams: [35, 36, 37, 38, 39, 40, 41, 42, 43],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/bunnyman/hop': {
    bank: 'bunnyman',
    streams: [31, 32, 33, 34],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.01412537507712841,
  },
  'dontstarve/creatures/bunnyman/sleep': {
    bank: 'bunnyman',
    streams: [55, 56, 57, 58, 59],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.10000000149011612,
  },
  'dontstarve/pig/attack': {
    bank: 'pig',
    streams: [7],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3435579538345337,
  },
  'dontstarve/pig/eat': {
    pitchOctaves: 0.1041666642,
    bank: 'pig',
    streams: [18],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3845917880535126,
  },
  'dontstarve/pig/grunt': {
    bank: 'pig',
    streams: [15, 16, 17, 18, 19, 20],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/pig/oink': {
    bank: 'pig',
    streams: [6, 7, 8],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.37975195050239563,
  },
  'dontstarve/common/together/armor/cactus': {
    bank: 'sfx',
    streams: [469, 472, 470, 471],
    playMode: 'randomNoRepeat',
    layers: [{ bank: 'sfx', streams: [465, 468, 466, 467], playMode: 'randomNoRepeat' }],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/pig/scream': {
    bank: 'sfx',
    streams: [815, 820, 816, 817, 818, 819],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/pig/sleep': {
    bank: 'pig',
    streams: [9, 10, 11, 12],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.10000000149011612,
  },
  'dontstarve/beefalo/chew': {
    bank: 'beefalo',
    streams: [49, 50, 51, 52, 53, 54],
    loop: false,
    volume: 0.19952623546123505,
  },
  'dontstarve/creatures/werepig/attack': {
    bank: 'pig',
    streams: [21, 22, 23, 24],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/creatures/werepig/grunt': {
    bank: 'pig',
    streams: [25, 26, 27, 28, 29],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/werepig/howl': {
    bank: 'pig',
    streams: [30, 31, 32, 33],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/werepig/hurt': {
    bank: 'pig',
    streams: [35, 36, 37],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/creatures/werepig/idle': {
    bank: 'pig',
    streams: [38, 39, 40],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/creatures/werepig/sleep': {
    bank: 'pig',
    streams: [9, 10, 11, 12],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve/creatures/werepig/transformToPig': {
    bank: 'pig',
    streams: [48],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/werepig/transformToWere': {
    bank: 'pig',
    streams: [49],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/monkey/eat': {
    bank: 'monkey',
    streams: [21, 22, 23, 24, 25, 26, 27, 28],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.1412537544965744,
  },
  'dontstarve/creatures/monkey/chest_pound': {
    bank: 'monkey',
    streams: [9, 10, 11, 12, 13, 14, 15, 16],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve/creatures/monkey/idle': {
    bank: 'monkey',
    streams: [37, 41, 42, 43, 44, 45, 46, 47, 48, 38, 39, 40],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.223872110247612,
  },
  'dontstarve/creatures/monkey/taunt': {
    bank: 'monkey',
    streams: [49, 50, 51, 52, 53, 54, 55],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/monkey/throw': {
    bank: 'sfx',
    streams: [1249, 1250, 1251, 1252],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.11220184713602066,
  },
  'dontstarve/creatures/monkey/sleep': {
    bank: 'monkey',
    streams: [56, 57, 58, 59],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.1258925348520279,
  },
  'dontstarve/creatures/monkey/attack': {
    bank: 'monkey',
    streams: [1, 2, 3, 4, 5, 6, 7, 8],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/monkey/hurt': {
    bank: 'monkey',
    streams: [29, 30, 31, 32, 33, 34, 35, 36],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/creatures/monkey/death': {
    bank: 'monkey',
    streams: [17, 18, 19, 20],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/creatures/monkey_nightmare/eat': {
    bank: 'monkey',
    streams: [76, 77, 78, 79, 80],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.1412537544965744,
  },
  'dontstarve/creatures/monkey_nightmare/chest_pound': {
    pitchOctaves: -0.04166666791,
    bank: 'monkey',
    streams: [9, 10, 11, 12, 13, 14, 15, 16],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve/creatures/monkey_nightmare/idle': {
    bank: 'monkey',
    streams: [86, 87, 88, 89, 90],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.223872110247612,
  },
  'dontstarve/creatures/monkey_nightmare/taunt': {
    bank: 'monkey',
    streams: [91, 92, 93, 94, 95],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/monkey_nightmare/throw': {
    bank: 'sfx',
    streams: [1249, 1250, 1251, 1252],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.11220184713602066,
  },
  'dontstarve/creatures/monkey_nightmare/sleep': {
    bank: 'monkey',
    streams: [96, 97, 98, 99],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.1258925348520279,
  },
  'dontstarve/creatures/monkey_nightmare/attack': {
    bank: 'monkey',
    streams: [68, 69, 70, 71],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/monkey_nightmare/hurt': {
    bank: 'monkey',
    streams: [81, 82, 83, 84, 85],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/creatures/monkey_nightmare/death': {
    bank: 'monkey',
    streams: [72, 73, 74, 75],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },

  // SGtrap.lua close and rustle; dontstarve.fev sounddefs 22 and 23.
  'dontstarve/common/trap_close': {
    bank: 'common',
    streams: [291, 292, 293],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7079457640647888,
  },
  'dontstarve/common/trap_rustle': {
    bank: 'common',
    streams: [294, 295, 296, 297],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5011872053146362,
  },
  // chester.lua and SGchester.lua: FEV stream mapping verified by import-chester-sounds.py.
  'dontstarve/creatures/chester/hurt': {
    bank: 'chester',
    streams: [13, 14, 15, 16, 17, 18, 19, 20],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/chester/pant': {
    bank: 'chester',
    streams: [29, 39, 40, 41, 42, 43, 44, 45, 46, 30, 31, 32, 33, 34, 35, 36, 37, 38],
    loop: false,
    volume: 0.05623413249850273,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/chester/death': {
    bank: 'chester',
    streams: [10, 11, 12],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/chester/open': {
    bank: 'chester',
    streams: [24, 25, 26, 27, 28],
    loop: false,
    volume: 0.25118863582611084,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/chester/close': {
    bank: 'chester',
    streams: [5, 6, 7],
    loop: false,
    volume: 0.25118863582611084,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/chester/pop': {
    bank: 'chester',
    streams: [47],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/chester/boing': {
    bank: 'chester',
    streams: [1, 2, 3, 4],
    loop: false,
    volume: 0.06309573352336884,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/chester/lick': {
    bank: 'chester',
    streams: [21, 22, 23],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/chester/raise': {
    bank: 'chester',
    streams: [48],
    loop: false,
    volume: 0.3548133969306946,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/hutch/bounce': {
    bank: 'together',
    streams: [27, 30, 31, 32, 33, 34, 35, 36, 37, 28, 29],
    loop: false,
    volume: 0.03981071710586548,
    pitchOctaves: 0.1041666641831398,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/hutch/clap': {
    bank: 'together',
    streams: [148, 149, 150, 151, 152],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.1041666641831398,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/hutch/sleep': {
    bank: 'together',
    streams: [189, 190, 191, 192, 193],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.0625,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/hutch/hit': {
    bank: 'together',
    streams: [51, 54, 55, 56, 57, 58, 59, 60, 61, 52, 53],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: -0.0416666679084301,
  },
  'dontstarve/creatures/together/hutch/pant': {
    bank: 'together',
    streams: [
      70, 81, 92, 94, 95, 96, 97, 98, 99, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 82, 83, 84, 85, 86, 87, 88, 89, 90,
      91, 93,
    ],
    loop: false,
    volume: 0.10000000149011612,
    pitchOctaves: 0.0625,
  },
  'dontstarve/creatures/together/hutch/death': {
    bank: 'together',
    streams: [48, 49, 50],
    loop: false,
    volume: 0.3548133969306946,
  },
  'dontstarve/creatures/together/hutch/open': {
    bank: 'together',
    streams: [65, 66, 67, 68, 69],
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve/creatures/together/hutch/close': {
    bank: 'together',
    streams: [38, 40, 41, 42, 43, 44, 45, 46, 47, 39],
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve/creatures/together/hutch/pop': {
    bank: 'sfx',
    streams: [3],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/hutch/lick': {
    bank: 'together',
    streams: [62, 63, 64],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.1041666641831398,
  },
  'dontstarve/creatures/together/hutch/land_hit': {
    bank: 'together',
    streams: [51, 54, 55, 56, 57, 58, 59, 60, 61, 52, 53],
    loop: false,
    volume: 0.1258925348520279,
  },
  'dontstarve/creatures/together/hutch/land': {
    bank: 'together',
    streams: [137, 138, 139, 140, 141, 142, 143, 144],
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/creatures/together/hutch/one_man_band': {
    bank: 'together',
    streams: [147],
    loop: true,
    volume: 0.17782793939113617,
    fadeOut: 1,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/hutch/light_on': {
    bank: 'together',
    streams: [146],
    loop: false,
    volume: 0.223872110247612,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/hutch/light_off': {
    bank: 'together',
    streams: [145],
    loop: false,
    volume: 0.223872110247612,
    playMode: 'randomNoRepeat',
  },
  'maxwell_rework/shadow_magic/storage_void_LP': {
    bank: 'maxwell_rework',
    streams: [50],
    loop: true,
    volume: 0.7943282127380371,
    playMode: 'randomNoRepeat',
  },
  'maxwell_rework/magician_chest/open': {
    bank: 'maxwell_rework',
    streams: [9, 10, 11],
    loop: false,
    volume: 0.7943282127380371,
    playMode: 'randomNoRepeat',
  },
  'maxwell_rework/magician_chest/close': {
    bank: 'maxwell_rework',
    streams: [7, 5, 6],
    loop: false,
    volume: 0.7943282127380371,
    playMode: 'randomNoRepeat',
  },
  'maxwell_rework/magician_chest/place': {
    bank: 'maxwell_rework',
    streams: [12],
    loop: false,
    volume: 0.7943282127380371,
    playMode: 'randomNoRepeat',
  },
  'maxwell_rework/magician_chest/curtain_lp': {
    bank: 'maxwell_rework',
    streams: [8],
    loop: true,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  // SGwilson.lua DoTalkSound → dontstarve.fev sounddefs 1584 and 46.
  'dontstarve/characters/wortox/talk_LP': {
    bank: 'wortox',
    streams: [
      154, 155, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139,
      140, 141, 142, 143, 144, 145, 146, 147, 148, 149, 150, 151, 152, 153,
    ],
    loop: false,
    volume: 0.1412537544965744,
    fadeOut: 0.5,
    spawn: { minSeconds: 0.042, maxSeconds: 0.07, maxSpawned: 1 },
  },
  'dontstarve/characters/wilson/talk_LP': {
    bank: 'wilson',
    streams: [113, 115, 116, 117, 118, 119, 110, 111, 112],
    loop: false,
    volume: 0.25118863582611084,
    fadeOut: 0.2,
    spawn: { minSeconds: 0.042, maxSeconds: 0.07, maxSpawned: 1 },
  },
  // rabbit.lua inst.sounds and SGrabbit hop → dontstarve.fev sounddefs 20, 173, 531, 532 and 32 → rabbit.fsb.
  'dontstarve/rabbit/scream': { bank: 'rabbit', streams: [5, 6, 7, 8], loop: false, volume: 0.1412537544965744 },
  // rabbit.lua beardsounds → sounddefs 1899 and 1900, the same rabbit.fsb waveforms as scream and scream_short.
  'dontstarve/rabbit/beardscream': { bank: 'rabbit', streams: [5, 6, 7, 8], loop: false, volume: 0.1412537544965744 },
  'dontstarve/rabbit/beardscream_short': {
    bank: 'rabbit',
    streams: [9, 10, 11, 12],
    loop: false,
    volume: 0.1412537544965744,
  },
  'dontstarve/rabbit/scream_short': {
    bank: 'rabbit',
    streams: [9, 10, 11, 12],
    loop: false,
    volume: 0.1412537544965744,
  },
  'dontstarve/rabbit/winterscream': {
    bank: 'rabbit',
    streams: [5, 6, 7, 8],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.1041666641831398,
  },
  'dontstarve/rabbit/winterscream_short': {
    bank: 'rabbit',
    streams: [9, 10, 11, 12],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.1041666641831398,
  },
  'dontstarve/rabbit/hop': { bank: 'rabbit', streams: [1, 2, 3, 4], loop: false, volume: 0.10000000149011612 },
  // SGBeefalo.lua → dontstarve.fev → beefalo.fsb (one-based stream IDs).
  'dontstarve/beefalo/walk': { bank: 'beefalo', streams: [60, 61, 62], loop: false, volume: 0.11220184713602066 },
  'dontstarve/beefalo/grunt': { bank: 'beefalo', streams: [56, 57, 58], loop: false, volume: 0.17782793939113617 },
  'dontstarve/beefalo/yell': { bank: 'beefalo', streams: [63], loop: false, volume: 0.3162277638912201 },
  'dontstarve/beefalo/angry': { bank: 'beefalo', streams: [48], loop: false, volume: 0.3162277638912201 },
  'dontstarve/beefalo/tail_swish': {
    bank: 'beefalo',
    streams: [88, 89, 90, 91],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.05000000074505806,
  },
  'dontstarve/beefalo/curious': { bank: 'beefalo', streams: [55], loop: false, volume: 0.3162277638912201 },
  'dontstarve/beefalo/sleep': {
    bank: 'beefalo',
    streams: [56, 57, 58],
    loop: false,
    volume: 0.10000000149011612,
    pitchOctaves: -0.0625,
  },
  'dontstarve/beefalo/hairgrow_vocal': { bank: 'beefalo', streams: [87], loop: false, volume: 0.2818382978439331 },
  'dontstarve/beefalo/hairgrow_pop': { bank: 'beefalo', streams: [59], loop: false, volume: 0.3162277638912201 },
  // constants.lua PICKUPSOUNDS, resolved from aqol.fev and dontstarve.fev.
  'aqol/new_test/wood': { bank: 'aqol', streams: [25, 26, 27, 28], loop: false, volume: 0.5011872053146362 },
  'aqol/new_test/gem': { bank: 'aqol', streams: [16, 17, 14, 15], loop: false, volume: 0.5011872053146362 },
  'aqol/new_test/cloth': { bank: 'aqol', streams: [11, 12, 13], loop: false, volume: 0.3548133969306946 },
  'aqol/new_test/metal': { bank: 'aqol', streams: [18, 19, 20, 21], loop: false, volume: 0.5011872053146362 },
  'aqol/new_test/rock': {
    bank: 'aqol',
    streams: [41, 40, 39, 38, 37, 36],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: 0.1458333283662796,
  },
  'aqol/new_test/vegetation_firm': {
    bank: 'aqol',
    streams: [24, 22, 23],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: 0.1458333283662796,
  },
  'aqol/new_test/vegetation_grassy': {
    bank: 'aqol',
    streams: [32, 31, 30, 29],
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: 0.0625,
  },
  'aqol/new_test/squidgy': {
    bank: 'aqol',
    streams: [6, 5, 4, 7],
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: 0.1041666641831398,
  },
  'aqol/new_test/grainy': {
    bank: 'aqol',
    streams: [1, 3, 2],
    loop: false,
    volume: 0.3548133969306946,
    pitchOctaves: 0.0416666679084301,
  },
  'aqol/new_test/paper': { bank: 'aqol', streams: [9, 8, 10], loop: false, pitchOctaves: 0.125 },
  // craftingmenu_pinbar.lua / pinslot.lua, dontstarve.fev sounddefs 25, 28, 68 and 120.
  // moisturemeter.lua: DLC001 common sound definitions 98 and 99.
  'dontstarve_DLC001/common/HUD_wet_open': { bank: 'stuff', streams: [28], loop: false, volume: 0.25118863582611084 },
  'dontstarve_DLC001/common/HUD_wet_close': { bank: 'stuff', streams: [27], loop: false, volume: 0.25118863582611084 },
  // iceover.lua (dontstarve.fev sounddefs 561-564) and heatover.lua (dontstarve_DLC001.fev sounddefs 100-103).
  'dontstarve/winter/freeze_1st': { bank: 'common', streams: [10], loop: false, volume: 0.19952623546123505 },
  'dontstarve/winter/freeze_2nd': { bank: 'common', streams: [11], loop: false, volume: 0.223872110247612 },
  'dontstarve/winter/freeze_3rd': { bank: 'common', streams: [12], loop: false, volume: 0.25118863582611084 },
  'dontstarve/winter/freeze_4th': { bank: 'common', streams: [13], loop: false, volume: 0.2818382978439331 },
  'dontstarve_DLC001/common/HUD_hot_level1': { bank: 'stuff', streams: [46], loop: false, volume: 0.2818382978439331 },
  'dontstarve_DLC001/common/HUD_hot_level2': { bank: 'stuff', streams: [47], loop: false, volume: 0.2818382978439331 },
  'dontstarve_DLC001/common/HUD_hot_level3': { bank: 'stuff', streams: [48], loop: false, volume: 0.2818382978439331 },
  'dontstarve_DLC001/common/HUD_hot_level4': {
    bank: 'amb_stream',
    streams: [124],
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve/HUD/click_move': { bank: 'sfx', streams: [73], loop: false, volume: 0.4466835856437683 },
  'dontstarve/HUD/click_negative': { bank: 'sfx', streams: [74], loop: false, volume: 0.5011872053146362 },
  // statusdisplays.lua WerenessDelta and wandaagebadge.lua Pulse: dontstarve.fev sounddefs 507 and 508.
  'dontstarve/HUD/health_up': { bank: 'sfx', streams: [59], loop: false, volume: 0.2089296132326126 },
  'dontstarve/HUD/health_down': {
    bank: 'sfx',
    streams: [58],
    loop: false,
    volume: 0.2089296132326126,
    pitchOctaves: -0.0416666679084301,
  },
  // wandaagebadge.lua "pulse_loop": wanda2.fev sounddefs 36 and 37.
  'wanda2/characters/wanda/up_health_LP': {
    bank: 'wanda2',
    streams: [107],
    loop: true,
    volume: 0.5128613710403442,
    fadeIn: 0.9,
    fadeOut: 1.5,
  },
  'wanda2/characters/wanda/down_health_LP': {
    bank: 'wanda2',
    streams: [20],
    loop: true,
    volume: 0.5128613710403442,
    fadeIn: 0.9,
    fadeOut: 1.5,
  },
  'dontstarve/HUD/recipe_ready': { bank: 'common', streams: [38], loop: false, volume: 0.2089296132326126 },
  'dontstarve/HUD/research_available': { bank: 'common', streams: [39], loop: false, volume: 0.2951209247112274 },
  'dontstarve/HUD/collect_resource': { bank: 'sfx', streams: [438], loop: false, volume: 0.23442287743091583 },
  // atrium_fence.lua: dontstarve.fev sounddefs 2315 and 2436.
  'dontstarve/common/together/atrium/gate_spike': {
    bank: 'together',
    streams: [902, 903, 904, 905, 906],
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: 0.1458333283662796,
  },
  'dontstarve/common/together/atrium/retract': {
    bank: 'together',
    streams: [910, 911, 912, 913, 914],
    loop: false,
    volume: 0.5527133941650391,
  },
  // wardrobe.lua: dontstarve.fev sounddefs 1220 to 1223, and 1336 for the craft.
  'dontstarve/common/wardrobe_active': { bank: 'together', streams: [1575], loop: false, volume: 0.7943282127380371 },
  'dontstarve/common/wardrobe_open': {
    bank: 'together',
    streams: [1589, 1590, 1591],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 1,
  },
  'dontstarve/common/wardrobe_close': {
    bank: 'together',
    streams: [1581, 1582, 1583],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7897688746452332,
  },
  'dontstarve/common/wardrobe_hit': {
    bank: 'together',
    streams: [1584, 1585, 1586, 1587, 1588],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7989139556884766,
  },
  'dontstarve/common/wardrobe_craft': { bank: 'sfx', streams: [403], loop: false, volume: 0.5623413324356079 },
  // klaus_sack.lua onuseklauskey.
  'dontstarve/creatures/together/klaus/chain_foley': {
    bank: 'together',
    streams: [1235, 1239, 1236, 1237, 1238],
    loop: false,
    volume: 0.25322115421295166,
    pitchOctaves: -0.1666666716337204,
    layers: [
      { bank: 'together', streams: [1240, 1241, 1242, 1243, 1244] },
      { bank: 'together', streams: [1338] },
    ],
  },
  'dontstarve/creatures/together/klaus/lock_break': {
    bank: 'together',
    streams: [1255],
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: -0.0416666679084301,
  },
  // SGdeer.lua and deer.lua. scratch and grrr belong to the gemmed deer.
  'dontstarve/creatures/together/deer/footstep': {
    bank: 'beefalo',
    streams: [60, 61, 62],
    loop: false,
    volume: 0.07079457491636276,
    pitchOctaves: 0.4166666567325592,
    layers: [
      { bank: 'deerclops', streams: [32, 33, 34] },
      { bank: 'sfx', streams: [266, 267, 268] },
    ],
  },
  'dontstarve/creatures/together/deer/footstep_run': {
    bank: 'beefalo',
    streams: [60, 61, 62],
    loop: false,
    volume: 0.21428905427455902,
    pitchOctaves: 0.4166666567325592,
    layers: [{ bank: 'deerclops', streams: [33, 32, 34] }],
  },
  // deer_fx.lua's loops: dontstarve.fev sounddefs 1857-1859, 2193, 2106 (ice), 2295, 2294, 2292, 2194, 2106 (fire), 1877 (charge), 1879.
  'dontstarve/creatures/together/deer/fx/ice_circle_LP': {
    bank: 'together',
    streams: [721],
    loop: true,
    volume: 0.25118863582611084,
    pitchOctaves: -0.0416666679084301,
    fadeOut: 0.8,
    layers: [
      { bank: 'together', streams: [720] },
      { bank: 'together', streams: [719, 721, 720] },
      { bank: 'common', streams: [186] },
      { bank: 'together', streams: [1412] },
    ],
  },
  'dontstarve/creatures/together/deer/fx/fire_circle_LP': {
    bank: 'together',
    streams: [1411],
    loop: true,
    volume: 0.25118863582611084,
    pitchOctaves: -0.0416666679084301,
    fadeOut: 0.8,
    layers: [
      { bank: 'together', streams: [1410] },
      { bank: 'together', streams: [1409] },
      { bank: 'common', streams: [186] },
      { bank: 'together', streams: [1412] },
    ],
  },
  'dontstarve/creatures/together/deer/fx/charge_LP': {
    bank: 'together',
    streams: [1395],
    loop: true,
    volume: 0.25118863582611084,
    pitchOctaves: -0.0416666679084301,
    fadeIn: 0.2,
    fadeOut: 0.5,
  },
  'dontstarve/creatures/together/deer/fx/steam_LP': {
    bank: 'together',
    streams: [1402],
    loop: true,
    volume: 0.25118863582611084,
    pitchOctaves: -0.0416666679084301,
    fadeOut: 0.8,
  },
  'dontstarve/creatures/together/deer/curious': {
    bank: 'together',
    streams: [1367, 1368, 1369, 1370, 1371, 1372, 1373, 1374, 1375],
    loop: false,
    volume: 0.15631476044654846,
  },
  'dontstarve/creatures/together/deer/eat': {
    bank: 'beefalo',
    streams: [84, 78, 79, 80, 81, 82, 83],
    loop: false,
    volume: 0.05623413249850273,
    pitchOctaves: 0.2083333283662796,
  },
  'dontstarve/creatures/together/deer/hit': {
    bank: 'together',
    streams: [1380, 1381, 1382, 1383, 1384, 1385, 1386, 1387, 1388],
    loop: false,
    volume: 0.223872110247612,
  },
  'dontstarve/creatures/together/deer/grrr': {
    bank: 'together',
    streams: [1376, 1377, 1378, 1379],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: 0.1041666641831398,
  },
  'dontstarve/creatures/together/deer/scratch': {
    bank: 'tallbird',
    streams: [25, 26, 27],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.4166666567325592,
  },
  'dontstarve/creatures/together/deer/huff': {
    bank: 'together',
    streams: [1349, 1350, 1351, 1352],
    loop: false,
    volume: 0.10000000149011612,
  },
  'dontstarve/creatures/together/deer/swish': {
    bank: 'wilson',
    streams: [71, 72, 73, 74, 75, 76],
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: -0.0625,
  },
  'dontstarve/creatures/together/deer/taunt': {
    bank: 'together',
    streams: [1403, 1404, 1405, 1406, 1407, 1408],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: 0.1041666641831398,
  },
  'dontstarve/creatures/together/deer/bodyfall': {
    bank: 'wilson',
    streams: [2],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.2083333283662796,
  },
  'dontstarve/creatures/together/deer/bodyfall_2': {
    bank: 'wilson',
    streams: [2],
    loop: false,
    volume: 0.17782793939113617,
    layers: [{ bank: 'sfx', streams: [175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185] }],
  },
  'dontstarve/creatures/together/deer/chain': {
    bank: 'together',
    streams: [1353, 1358, 1359, 1360, 1361, 1362, 1363, 1364, 1365, 1366, 1354, 1355, 1356, 1357],
    loop: false,
    volume: 0.14791083335876465,
  },
  'dontstarve/creatures/together/deer/chain_idle': {
    bank: 'together',
    streams: [1353, 1358, 1359, 1360, 1361, 1362, 1363, 1364, 1365, 1366, 1354, 1355, 1356, 1357],
    loop: false,
    volume: 0.15310874581336975,
    pitchOctaves: 0.1041666641831398,
  },
  // mushroom_light.lua sounds_1 and sounds_2.
  'dontstarve/common/together/mushroom_lamp/lantern_1_on': {
    bank: 'together',
    streams: [1347],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/common/together/mushroom_lamp/craft_1': {
    bank: 'sfx',
    streams: [799],
    loop: false,
    volume: 1.0,
    pitchOctaves: 0.2083333283662796,
  },
  'dontstarve/common/together/mushroom_lamp/lantern_2_on': {
    bank: 'together',
    streams: [1348],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/common/together/mushroom_lamp/change_colour': {
    bank: 'sfx',
    streams: [801],
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/common/together/mushroom_lamp/craft_2': {
    bank: 'sfx',
    streams: [800],
    loop: false,
    volume: 1.0,
    pitchOctaves: 0.2083333283662796,
  },
  // livingtree.lua onworked / onworkfinish: dontstarve.fev sounddefs 1073, 1074 and 1780 + 1781.
  'dontstarve/creatures/leif/livingtree_hit': {
    bank: 'leif',
    streams: [18, 19, 20, 21, 22, 23],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: 0.125,
  },
  'dontstarve/creatures/leif/livingtree_die': {
    bank: 'leif',
    streams: [14, 15, 16, 17],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: 0.125,
  },
  'dontstarve/characters/woodie/beaver_chop_tree': {
    bank: 'common',
    streams: [335, 336, 337, 338, 339],
    layers: [{ bank: 'common', streams: [329, 330, 331, 332, 333, 334] }],
    loop: false,
    volume: 0.5623413324356079,
  },
  // sculptures.lua DoStruggle and MakeFixed → dontstarve.fev sounddefs 2354, 2356 and 2123.
  'dontstarve/common/together/sculptures/shake': {
    bank: 'sfx',
    streams: [870, 881, 883, 884, 885, 886, 887, 888, 889, 871, 872, 873, 874, 875, 876, 877, 878, 879, 880, 882],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
    layers: [
      {
        bank: 'sfx',
        streams: [
          890, 901, 912, 919, 920, 921, 922, 923, 924, 891, 892, 893, 894, 895, 896, 897, 898, 899, 900, 902, 903, 904,
          905, 906, 907, 908, 909, 910, 911, 913, 914, 915, 916, 917, 918,
        ],
        playMode: 'randomNoRepeat',
      },
      { bank: 'sfx', streams: [442, 443, 444, 445, 446, 447, 448, 449], playMode: 'randomNoRepeat' },
    ],
  },
  // gargoyles.lua PlayFX → dontstarve.fev sounddefs 2055, 2349 and 2245. The playlist of 2349 also
  // has together.fsb 201, a seventh take of the same voice, which a one-bank list lacks.
  'dontstarve/common/together/petrified/post': {
    bank: 'beefalo',
    streams: [59],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
    layers: [
      { bank: 'leif', streams: [29, 28, 30, 31, 32, 33], playMode: 'randomNoRepeat' },
      { bank: 'together', streams: [845, 847, 848, 849, 850, 851, 846], playMode: 'randomNoRepeat' },
    ],
  },
  // carrat.lua carratsounds, turnoftides.fev
  'turnoftides/creatures/together/carrat/idle': {
    bank: 'turnoftides',
    streams: [459, 462, 460, 461],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25852349400520325,
  },
  'turnoftides/creatures/together/carrat/hit': {
    bank: 'turnoftides',
    streams: [455, 458, 456, 457],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25852349400520325,
  },
  'turnoftides/creatures/together/carrat/sleep': {
    bank: 'turnoftides',
    streams: [463, 469, 464, 465, 466, 467, 468],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.17080476880073547,
  },
  'turnoftides/creatures/together/carrat/death': {
    pitchOctaves: 0.2083333284,
    bank: 'turnoftides',
    streams: [443],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4027170240879059,
  },
  'turnoftides/creatures/together/carrat/emerge': {
    bank: 'turnoftides',
    streams: [453, 454],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4027170240879059,
  },
  'turnoftides/creatures/together/carrat/submerge': {
    bank: 'turnoftides',
    streams: [474],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4027170240879059,
  },
  'turnoftides/creatures/together/carrat/eat': {
    bank: 'turnoftides',
    streams: [444, 452, 445, 446, 447, 448, 449, 450, 451],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4027170240879059,
  },
  'turnoftides/creatures/together/carrat/stunned': {
    bank: 'turnoftides',
    streams: [470, 471, 472, 473],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4027170240879059,
  },
  'turnoftides/creatures/together/carrat/reaction': {
    bank: 'turnoftides',
    streams: [475, 492, 476, 477, 478, 479, 480, 481, 482, 483, 484, 485, 486, 487, 488, 489, 490, 491],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4027170240879059,
  },
  // fruitdragon.lua fruit_dragon_sounds and combat:SetHurtSound → turnoftides.fev, imported by
  // scripts/import-fruitdragon-sounds.py.
  'turnoftides/creatures/together/fruit_dragon/attack': {
    bank: 'turnoftides',
    streams: [510, 517, 511, 512, 513, 514, 515, 516],
    loop: false,
    volume: 0.21627184748649597,
    playMode: 'randomNoRepeat',
  },
  'turnoftides/creatures/together/fruit_dragon/attack_fire': {
    bank: 'turnoftides',
    streams: [510, 517, 511, 512, 513, 514, 515, 516],
    loop: false,
    volume: 0.21627184748649597,
    playMode: 'randomNoRepeat',
    layers: [{ bank: 'turnoftides', streams: [431, 432, 433, 434, 435, 436], playMode: 'randomNoRepeat' }],
  },
  'turnoftides/creatures/together/fruit_dragon/challenge': {
    bank: 'turnoftides',
    streams: [510, 517, 511, 512, 513, 514, 515, 516],
    loop: false,
    volume: 0.21627184748649597,
    playMode: 'randomNoRepeat',
    layers: [
      { bank: 'turnoftides', streams: [559, 567, 560, 561, 562, 563, 564, 565, 566], playMode: 'randomNoRepeat' },
    ],
  },
  'turnoftides/creatures/together/fruit_dragon/challenge_pre': {
    bank: 'turnoftides',
    streams: [508, 509],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: 0.1041666641831398,
    playMode: 'randomNoRepeat',
    layers: [{ bank: 'turnoftides', streams: [909, 910], playMode: 'randomNoRepeat' }],
  },
  'turnoftides/creatures/together/fruit_dragon/death': {
    bank: 'turnoftides',
    streams: [518, 522, 519, 520, 521],
    loop: false,
    volume: 0.17782793939113617,
    playMode: 'randomNoRepeat',
  },
  'turnoftides/creatures/together/fruit_dragon/eat': {
    bank: 'turnoftides',
    streams: [523, 525, 526, 527, 528, 529, 530, 531, 532, 533, 524],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: 0.0625,
    playMode: 'randomNoRepeat',
  },
  'turnoftides/creatures/together/fruit_dragon/hit': {
    bank: 'turnoftides',
    streams: [534, 538, 535, 536, 537],
    loop: false,
    volume: 0.2137962132692337,
    playMode: 'randomNoRepeat',
  },
  'turnoftides/creatures/together/fruit_dragon/idle': {
    bank: 'turnoftides',
    streams: [539, 540, 541, 542, 543, 544, 545, 546, 547, 548],
    loop: false,
    volume: 0.07762470841407776,
    playMode: 'randomNoRepeat',
  },
  'turnoftides/creatures/together/fruit_dragon/sleep': {
    bank: 'turnoftides',
    streams: [549, 554, 550, 551, 552, 553],
    loop: false,
    volume: 0.033113110810518265,
    playMode: 'randomNoRepeat',
  },
  'turnoftides/creatures/together/fruit_dragon/stretch': {
    bank: 'turnoftides',
    streams: [555, 556, 557, 558],
    loop: false,
    volume: 0.17782793939113617,
    playMode: 'randomNoRepeat',
    layers: [
      { bank: 'turnoftides', streams: [508, 509], playMode: 'randomNoRepeat' },
      { bank: 'turnoftides', streams: [909, 910], playMode: 'randomNoRepeat' },
    ],
  },
  // rook.lua soundpath / effortsound and SGrook.lua, and OnGroundFx_Client's stone_drop → dontstarve.fev, imported by
  // import-stagehand-sounds.py --prefab rook.
  'dontstarve/creatures/rook/idle': {
    bank: 'chess',
    streams: [95, 96, 97],
    loop: false,
    volume: 0.07079457491636276,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook/pawground': {
    bank: 'chess',
    streams: [117, 118, 119],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: -0.0833333358168602,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook/charge_LP': {
    bank: 'chess',
    streams: [92],
    loop: true,
    volume: 0.223872110247612,
  },
  'dontstarve/creatures/rook/explo': {
    bank: 'chess',
    streams: [26],
    loop: false,
    volume: 0.223872110247612,
    pitchOctaves: -0.0833333358168602,
  },
  'dontstarve/creatures/rook/voice': {
    bank: 'chess',
    streams: [127, 128, 129, 130],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook/bounce': {
    bank: 'chess',
    streams: [88, 89, 90, 91],
    loop: false,
    volume: 0.17782793939113617,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook/land': {
    bank: 'chess',
    streams: [98, 99, 100, 101],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook/hurt': {
    bank: 'chess',
    streams: [98, 99, 100, 101],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook/liedown': {
    bank: 'chess',
    streams: [94],
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/creatures/rook/sleep': {
    bank: 'chess',
    streams: [120, 121, 122],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.0416666679084301,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook/steam': {
    bank: 'chess',
    streams: [131, 132, 133, 134],
    loop: false,
    volume: 0.223872110247612,
    playMode: 'randomNoRepeat',
  },
  // The nightmare postinits of knight.lua, rook.lua and bishop.lua → dontstarve.fev, imported by
  // import-stagehand-sounds.py --prefab nightmare_clockwork.
  'dontstarve/creatures/knight_nightmare/idle': {
    bank: 'chess',
    streams: [52, 53, 54],
    loop: false,
    volume: 0.07079457491636276,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight_nightmare/voice': {
    bank: 'chess',
    streams: [59, 60, 61],
    loop: false,
    volume: 0.3548133969306946,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight_nightmare/pawground': {
    bank: 'chess',
    streams: [62, 63, 64],
    loop: false,
    volume: 0.25118863582611084,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight_nightmare/hurt': {
    bank: 'chess',
    streams: [55, 56, 57, 58],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight_nightmare/attack': {
    bank: 'chess',
    streams: [42, 43, 44, 45],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight_nightmare/land': {
    bank: 'chess',
    streams: [55, 56, 57, 58],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight_nightmare/bounce': {
    bank: 'chess',
    streams: [46, 47, 48, 49],
    loop: false,
    volume: 0.17782793939113617,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight_nightmare/liedown': {
    bank: 'chess',
    streams: [51],
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/creatures/knight_nightmare/sleep': {
    bank: 'chess',
    streams: [65, 66, 67],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.0416666679084301,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight_nightmare/death': {
    bank: 'chess',
    streams: [50],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: -0.0416666679084301,
  },
  'dontstarve/creatures/rook_nightmare/idle': {
    bank: 'chess',
    streams: [95, 96, 97],
    loop: false,
    volume: 0.07079457491636276,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook_nightmare/pawground': {
    bank: 'chess',
    streams: [117, 118, 119],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: -0.1666666716337204,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook_nightmare/charge_LP': {
    bank: 'chess',
    streams: [102],
    loop: true,
    volume: 0.3548133969306946,
  },
  'dontstarve/creatures/rook_nightmare/explo': {
    bank: 'chess',
    streams: [26],
    loop: false,
    volume: 0.223872110247612,
    pitchOctaves: -0.0833333358168602,
  },
  'dontstarve/creatures/rook_nightmare/voice': {
    bank: 'chess',
    streams: [113, 114, 115, 116],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook_nightmare/bounce': {
    bank: 'chess',
    streams: [88, 89, 90, 91],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook_nightmare/land': {
    bank: 'chess',
    streams: [98, 99, 100, 101],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook_nightmare/hurt': {
    bank: 'chess',
    streams: [98, 99, 100, 101],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook_nightmare/liedown': {
    bank: 'chess',
    streams: [94],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: -0.125,
  },
  'dontstarve/creatures/rook_nightmare/sleep': {
    bank: 'chess',
    streams: [120, 121, 122],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.1666666716337204,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/rook_nightmare/rattle': {
    bank: 'chess',
    streams: [103, 105, 106, 107, 108, 109, 110, 111, 112, 104],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.1666666716337204,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop_nightmare/idle': {
    bank: 'chess',
    streams: [23, 24, 25],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: -0.0833333358168602,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop_nightmare/voice': {
    bank: 'chess',
    streams: [15, 16, 17],
    loop: false,
    volume: 0.25118863582611084,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop_nightmare/hurt': {
    bank: 'chess',
    streams: [11, 12, 13, 14],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop_nightmare/charge': {
    bank: 'chess',
    streams: [5, 6, 7],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop_nightmare/shoot': {
    bank: 'chess',
    streams: [18],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/bishop_nightmare/land': {
    bank: 'chess',
    streams: [11, 12, 13, 14],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop_nightmare/liedown': {
    bank: 'chess',
    streams: [22],
    loop: false,
    volume: 0.08912509679794312,
  },
  'dontstarve/creatures/bishop_nightmare/bounce': {
    bank: 'chess',
    streams: [1, 2, 3, 4],
    loop: false,
    volume: 0.17782793939113617,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop_nightmare/sleep': {
    bank: 'chess',
    streams: [23, 24, 25],
    loop: false,
    volume: 0.08912509679794312,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop_nightmare/death': {
    bank: 'chess',
    streams: [50],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.0833333358168602,
  },
  'dontstarve/creatures/bishop_nightmare/rattle': {
    bank: 'chess',
    streams: [103, 105, 106, 107, 108, 109, 110, 111, 112, 104],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  // bishop.lua soundpath / effortsound and SGbishop.lua, and bishop_charge.lua's shotexplo → dontstarve.fev, imported by
  // import-stagehand-sounds.py --prefab bishop.
  'dontstarve/creatures/bishop/idle': {
    bank: 'chess',
    streams: [23, 24, 25],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: -0.0833333358168602,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop/voice': {
    bank: 'chess',
    streams: [8, 9, 10],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop/hurt': {
    bank: 'chess',
    streams: [11, 12, 13, 14],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop/charge': {
    bank: 'chess',
    streams: [5, 6, 7],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop/shoot': {
    bank: 'chess',
    streams: [18],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/bishop/shotexplo': {
    bank: 'chess',
    streams: [19, 20, 21],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop/land': {
    bank: 'chess',
    streams: [11, 12, 13, 14],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop/liedown': {
    bank: 'chess',
    streams: [22],
    loop: false,
    volume: 0.08912509679794312,
  },
  'dontstarve/creatures/bishop/bounce': {
    bank: 'chess',
    streams: [1, 2, 3, 4],
    loop: false,
    volume: 0.17782793939113617,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop/sleep': {
    bank: 'chess',
    streams: [23, 24, 25],
    loop: false,
    volume: 0.08912509679794312,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/bishop/death': {
    bank: 'chess',
    streams: [50],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.0833333358168602,
  },
  // warg.lua sounds → dontstarve_DLC001.fev, and SGwarg.lua chewing → rifts3.fev, imported by import-stagehand-sounds.py --prefab warg.
  'dontstarve_DLC001/creatures/vargr/idle': {
    bank: 'vargr',
    streams: [55, 56, 57, 58, 59, 60],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.17782793939113617,
  },
  'dontstarve_DLC001/creatures/vargr/howl': {
    bank: 'vargr',
    streams: [51, 52, 53, 54],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: -0.125,
  },
  'dontstarve_DLC001/creatures/vargr/hit': {
    bank: 'vargr',
    streams: [46, 47, 48, 49, 50],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
    pitchOctaves: -0.125,
  },
  'dontstarve_DLC001/creatures/vargr/attack': {
    bank: 'vargr',
    streams: [38, 39, 40, 41, 42, 43, 44],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  'dontstarve_DLC001/creatures/vargr/death': {
    bank: 'vargr',
    streams: [45],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3548133969306946,
  },
  'dontstarve_DLC001/creatures/vargr/sleep': {
    bank: 'vargr',
    streams: [61, 62, 63, 64, 65, 66, 67, 68],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.1412537544965744,
  },
  'rifts3/chewing/warg': {
    bank: 'rifts3_AMB',
    streams: [42, 41, 38, 39, 40, 35, 36, 37],
    playMode: 'randomNoRepeat',
    loop: false,
  },
  // dragonfly.lua and SGdragonfly.lua -> dontstarve_DLC001.fev, imported by import-stagehand-sounds.py --prefab dragonfly.
  'dontstarve_DLC001/creatures/dragonfly/angry': {
    bank: 'dragonfly',
    streams: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve_DLC001/creatures/dragonfly/blink': {
    bank: 'dragonfly',
    streams: [10],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.08912509679794312,
  },
  'dontstarve_DLC001/creatures/dragonfly/buttstomp': {
    bank: 'dragonfly',
    streams: [27, 28],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: 0.1666666716337204,
  },
  'dontstarve_DLC001/creatures/dragonfly/buttstomp_voice': {
    bank: 'dragonfly',
    streams: [11, 13, 14, 15, 16, 17, 18, 19, 20, 12],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve_DLC001/creatures/dragonfly/death': {
    bank: 'dragonfly',
    streams: [21, 22, 23],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve_DLC001/creatures/dragonfly/firedup': {
    bank: 'dragonfly',
    streams: [29, 31, 32, 33, 34, 35, 36, 37, 38, 30],
    playMode: 'randomNoRepeat',
    loop: true,
    volume: 0.223872110247612,
    pitchOctaves: -0.625,
    fadeIn: 0.2,
    spawn: { minSeconds: 0.05, maxSeconds: 0.1, maxSpawned: 4 },
  },
  'dontstarve_DLC001/creatures/dragonfly/fly': {
    bank: 'dragonfly',
    streams: [29, 31, 32, 33, 34, 35, 36, 37, 38, 30],
    playMode: 'randomNoRepeat',
    loop: true,
    volume: 0.08912509679794312,
    fadeIn: 0.2,
    spawn: { minSeconds: 0.08, maxSeconds: 0.12, maxSpawned: 2 },
  },
  'dontstarve_DLC001/creatures/dragonfly/hurt': {
    bank: 'dragonfly',
    streams: [39, 40, 41, 42, 43],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve_DLC001/creatures/dragonfly/land': {
    bank: 'dragonfly',
    streams: [44],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve_DLC001/creatures/dragonfly/punchimpact': {
    bank: 'dragonfly',
    streams: [27, 28],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: -0.0833333358168602,
  },
  'dontstarve_DLC001/creatures/dragonfly/sleep': {
    bank: 'dragonfly',
    streams: [45, 46, 47, 48],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.08912509679794312,
  },
  'dontstarve_DLC001/creatures/dragonfly/sleep_pre': {
    bank: 'dragonfly',
    streams: [49, 50, 51, 52, 53, 54, 55, 56],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.1412537544965744,
  },
  'dontstarve_DLC001/creatures/dragonfly/swipe': {
    bank: 'dragonfly',
    streams: [58, 59, 60, 61, 62],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve_DLC001/creatures/dragonfly/vomit': {
    bank: 'dragonfly',
    streams: [63, 64, 65],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve_DLC001/creatures/dragonfly/vomitrumble': {
    bank: 'dragonfly',
    streams: [66, 71, 72, 73, 74, 75, 76, 77, 78, 67, 68, 69, 70],
    playMode: 'randomNoRepeat',
    loop: true,
    volume: 0.1412537544965744,
    fadeIn: 0.1,
    spawn: { minSeconds: 0.1, maxSeconds: 0.25, maxSpawned: 3 },
  },
  'dontstarve_DLC001/creatures/dragonfly/wake': {
    bank: 'dragonfly',
    streams: [79, 80, 81],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  // ruins_bat.lua onattack -> dontstarve.fev, imported by import-stagehand-sounds.py --prefab ruins_bat.
  'dontstarve/common/shadowTentacleAttack_1': {
    bank: 'common',
    streams: [107],
    loop: false,
    volume: 0.6309573650360107,
    pitchOctaves: -0.25,
  },
  'dontstarve/common/shadowTentacleAttack_2': {
    bank: 'common',
    streams: [205],
    loop: false,
    volume: 0.4466835856437683,
  },
  // nightstick.lua onequip -> dontstarve_DLC001.fev, imported by import-stagehand-sounds.py --prefab nightstick.
  'dontstarve_DLC001/common/morningstar': {
    bank: 'stuff',
    streams: [26],
    loop: true,
    volume: 0.07943282276391983,
  },
  // staff_tornado.lua -> dontstarve_DLC001.fev, imported by import-stagehand-sounds.py --prefab tornado.
  'dontstarve_DLC001/common/tornado': {
    bank: 'buzzard',
    streams: [29],
    playMode: 'randomNoRepeat',
    loop: true,
    volume: 0.10000000149011612,
    pitchOctaves: -0.125,
    spawn: { minSeconds: 0.05, maxSeconds: 0.1, maxSpawned: 6 },
  },
  // fruitfly.lua friendlysounds -> farming.fev, imported by import-stagehand-sounds.py --prefab friendlyfruitfly. LP is the
  // wings with the voice, one line after another, over them.
  'farming/creatures/fruitfly/LP': {
    bank: 'farming',
    streams: [124],
    loop: true,
    volume: 0.16218100488185883,
    pitchOctaves: 0.2708333432674408,
    fadeIn: 0.2,
    fadeOut: 0.2,
    layers: [
      {
        bank: 'farming',
        streams: [117, 120, 118, 119],
        playMode: 'randomNoRepeat',
        spawn: { minSeconds: 0.001, maxSeconds: 0.001, maxSpawned: 1 },
      },
    ],
  },
  'farming/creatures/fruitfly/hit': {
    bank: 'farming',
    streams: [125, 130, 126, 127, 128, 129],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
    pitchOctaves: 0.2708333432674408,
  },
  'farming/creatures/fruitfly/die': {
    bank: 'farming',
    streams: [121, 123, 122],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
    pitchOctaves: 0.375,
  },
  'farming/creatures/fruitfly/sleep': {
    bank: 'farming',
    streams: [131, 134, 132, 133],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
    pitchOctaves: 0.2708333432674408,
  },
  // fruitfly.lua sounds and minionsounds -> farming.fev, imported by import-stagehand-sounds.py --prefab lordfruitfly:
  // the same streams at other pitches. attack is a swing with a voice at once.
  'farming/creatures/lord_fruitfly/LP': {
    bank: 'farming',
    streams: [124],
    loop: true,
    volume: 0.16218100488185883,
    pitchOctaves: -0.125,
    fadeIn: 0.2,
    fadeOut: 0.2,
    layers: [
      {
        bank: 'farming',
        streams: [117, 120, 118, 119],
        playMode: 'randomNoRepeat',
        spawn: { minSeconds: 0.001, maxSeconds: 0.001, maxSpawned: 1 },
      },
    ],
  },
  'farming/creatures/lord_fruitfly/hit': {
    bank: 'farming',
    streams: [125, 130, 126, 127, 128, 129],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
  },
  'farming/creatures/lord_fruitfly/attack': {
    bank: 'farming',
    streams: [102, 103, 104, 105, 106, 107, 108],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5754399299621582,
    pitchOctaves: 0.0625,
    layers: [
      {
        bank: 'farming',
        streams: [92, 101, 93, 94, 95, 96, 97, 98, 99, 100],
        playMode: 'randomNoRepeat',
      },
    ],
  },
  'farming/creatures/lord_fruitfly/die': {
    bank: 'farming',
    streams: [121, 123, 122],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
    pitchOctaves: -0.125,
  },
  'farming/creatures/lord_fruitfly/sleep': {
    bank: 'farming',
    streams: [131, 134, 132, 133],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
    pitchOctaves: -0.2291666716337204,
  },
  'farming/creatures/lord_fruitfly/spin': {
    bank: 'farming',
    streams: [135, 146, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
    pitchOctaves: -0.1041666641831398,
  },
  'farming/creatures/lord_fruitfly/plant_attack': {
    bank: 'farming',
    streams: [39, 40, 41, 42],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
    pitchOctaves: 0.625,
  },
  'farming/creatures/minion_fruitfly/LP': {
    bank: 'farming',
    streams: [124],
    loop: true,
    volume: 0.16218100488185883,
    pitchOctaves: 0.4583333432674408,
    fadeIn: 0.2,
    fadeOut: 0.2,
    layers: [
      {
        bank: 'farming',
        streams: [117, 120, 118, 119],
        playMode: 'randomNoRepeat',
        spawn: { minSeconds: 0.001, maxSeconds: 0.001, maxSpawned: 1 },
      },
    ],
  },
  'farming/creatures/minion_fruitfly/hit': {
    bank: 'farming',
    streams: [125, 130, 126, 127, 128, 129],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
    pitchOctaves: 0.5833333134651184,
  },
  'farming/creatures/minion_fruitfly/attack': {
    bank: 'farming',
    streams: [102, 103, 104, 105, 106, 107, 108],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5754399299621582,
    pitchOctaves: 0.6458333134651184,
    layers: [
      {
        bank: 'farming',
        streams: [92, 101, 93, 94, 95, 96, 97, 98, 99, 100],
        playMode: 'randomNoRepeat',
      },
    ],
  },
  'farming/creatures/minion_fruitfly/die': {
    bank: 'farming',
    streams: [121, 123, 122],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
    pitchOctaves: 0.4583333432674408,
  },
  'farming/creatures/minion_fruitfly/sleep': {
    bank: 'farming',
    streams: [131, 134, 132, 133],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
    pitchOctaves: 0.3541666567325592,
  },
  'farming/creatures/minion_fruitfly/spin': {
    bank: 'farming',
    streams: [135, 146, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
    pitchOctaves: 0.4791666567325592,
  },
  'farming/creatures/minion_fruitfly/plant_attack': {
    bank: 'farming',
    streams: [39, 40, 41, 42],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
    pitchOctaves: 1,
  },
  // SGlavae.lua -> dontstarve.fev, imported by import-stagehand-sounds.py --prefab lavae.
  'dontstarve/creatures/together/lavae/jump': {
    bank: 'together',
    streams: [1300, 1301, 1302, 1303],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/lavae/attack': {
    bank: 'together',
    streams: [1272, 1273, 1274, 1275],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/lavae/land': {
    bank: 'together',
    streams: [1304, 1305, 1306, 1307],
    loop: false,
    volume: 0.19952623546123505,
  },
  'dontstarve/creatures/together/lavae/taunt': {
    bank: 'together',
    streams: [1325, 1326, 1327, 1328],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/lavae/move': {
    bank: 'together',
    streams: [215, 216, 217, 218, 219, 220, 221],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: 0.02083333395421505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/lavae/sizzle_snow': {
    bank: 'together',
    streams: [1317, 1318, 1319, 1320],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/lavae/death': {
    bank: 'together',
    streams: [1283, 1284, 1285, 1286],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/lavae/frozen': {
    bank: 'together',
    streams: [1295],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/together/lavae/shatter': {
    bank: 'together',
    streams: [1312],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/together/lavae/sleep': {
    bank: 'together',
    streams: [1321, 1322, 1323, 1324],
    loop: false,
    volume: 0.19952623546123505,
  },
  // knight.lua kind and SGknight.lua -> dontstarve.fev, imported by import-stagehand-sounds.py --prefab knight.
  'dontstarve/creatures/knight/idle': {
    bank: 'chess',
    streams: [52, 53, 54],
    loop: false,
    volume: 0.07079457491636276,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight/voice': {
    bank: 'chess',
    streams: [68, 69, 70],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight/pawground': {
    bank: 'chess',
    streams: [62, 63, 64],
    loop: false,
    volume: 0.25118863582611084,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight/hurt': {
    bank: 'chess',
    streams: [55, 56, 57, 58],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight/attack': {
    bank: 'chess',
    streams: [42, 43, 44, 45],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight/land': {
    bank: 'chess',
    streams: [55, 56, 57, 58],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight/bounce': {
    bank: 'chess',
    streams: [46, 47, 48, 49],
    loop: false,
    volume: 0.17782793939113617,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight/liedown': {
    bank: 'chess',
    streams: [51],
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/creatures/knight/sleep': {
    bank: 'chess',
    streams: [65, 66, 67],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.0416666679084301,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/knight/death': {
    bank: 'chess',
    streams: [50],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: -0.0416666679084301,
  },
  'dontstarve/common/stone_drop': {
    bank: 'common',
    streams: [61],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: 0.5,
  },
  // hound.lua sounds, played by SGhound.lua and combat:SetHurtSound → dontstarve.fev creatures/hound and
  // clayhound/howl, and SGhound.lua chewing → rifts3.fev, imported by import-stagehand-sounds.py --prefab hound.
  // houndmound.lua OnEntityWake → dontstarve.fev sounddefs 2322 and 2323.
  'dontstarve/creatures/hound/mound_LP': {
    bank: 'hound',
    streams: [62],
    loop: true,
    volume: 0.17782793939113617,
    fadeOut: 0.2,
    layers: [{ bank: 'hound', streams: [63] }],
  },
  'dontstarve/creatures/hound/pant': {
    bank: 'hound',
    streams: [43, 44, 45, 46, 47, 48, 49],
    loop: false,
    volume: 0.04466835781931877,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/hound/attack': {
    bank: 'hound',
    streams: [1, 2, 3, 4, 5, 6],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/hound/bite': {
    bank: 'hound',
    streams: [33],
    loop: false,
    volume: 0.1412537544965744,
  },
  'dontstarve/creatures/hound/bark': {
    bank: 'hound',
    streams: [7, 8, 9, 10, 11, 12, 13, 14, 15],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/hound/death': {
    bank: 'hound',
    streams: [16, 17, 18],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/hound/sleep': {
    bank: 'hound',
    streams: [50, 52, 53, 54, 55, 56, 57, 58, 59, 51],
    loop: false,
    volume: 0.08912509679794312,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/hound/growl': {
    bank: 'hound',
    streams: [25, 27, 28, 29, 30, 31, 32, 33, 34, 26],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/hound/hurt': {
    bank: 'hound',
    streams: [35, 36, 37, 38, 39, 40, 41, 42],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
  },
  // hound.lua DoFireExplosion.
  'dontstarve/creatures/hound/firehound_explo': {
    bank: 'hound',
    streams: [60],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  // hound.lua DoIceExplosion.
  'dontstarve/creatures/hound/icehound_explo': {
    bank: 'hound',
    streams: [61],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/together/clayhound/howl': {
    bank: 'hound',
    streams: [140, 141, 142, 143, 144, 145],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: 0.0625,
    playMode: 'randomNoRepeat',
  },
  // hound.lua sounds_mutated, turnoftides.fev
  'turnoftides/creatures/together/mutated_hound/pant': {
    bank: 'turnoftides',
    streams: [12, 13, 14, 15, 16, 17, 18],
    loop: false,
    volume: 0.007079457864165306,
    pitchOctaves: -0.2083333283662796,
    playMode: 'randomNoRepeat',
  },
  'turnoftides/creatures/together/mutated_hound/attack': {
    bank: 'turnoftides',
    streams: [731, 738, 732, 733, 734, 735, 736, 737],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'turnoftides/creatures/together/mutated_hound/bite': {
    bank: 'turnoftides',
    streams: [739, 746, 740, 741, 742, 743, 744, 745],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'turnoftides/creatures/together/mutated_hound/bark': {
    bank: 'turnoftides',
    streams: [731, 738, 732, 733, 734, 735, 736, 737],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'turnoftides/creatures/together/mutated_hound/death': {
    bank: 'turnoftides',
    streams: [759, 761, 760],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'turnoftides/creatures/together/mutated_hound/growl': {
    bank: 'turnoftides',
    streams: [762, 771, 763, 764, 765, 766, 767, 768, 769, 770],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'turnoftides/creatures/together/mutated_hound/hurt': {
    bank: 'turnoftides',
    streams: [772, 776, 773, 774, 775],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  // SGhound.lua corpse_prerift_mutate
  'turnoftides/creatures/together/mutated_hound/mutate': {
    bank: 'turnoftides',
    streams: [777, 781, 778, 779, 780],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'turnoftides/creatures/together/mutated_hound/punch': {
    bank: 'turnoftides',
    streams: [787, 798, 788, 789, 790, 791, 792, 793, 794, 795, 796, 797],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
    layers: [
      {
        bank: 'turnoftides',
        streams: [747, 748, 749, 750, 751, 752, 753, 754, 755, 756, 757, 758],
        playMode: 'randomNoRepeat',
      },
    ],
  },
  'lunarhail_event/creatures/lunar_mutation/mutate_crack_thump': {
    bank: 'lunarhail_event',
    streams: [37, 38, 39],
    loop: false,
    volume: 0.4466835856437683,
    playMode: 'randomNoRepeat',
    layers: [{ bank: 'lunarhail_event', streams: [25, 23, 28], playMode: 'randomNoRepeat' }],
  },
  'dontstarve/movement/body_fall': {
    bank: 'together',
    streams: [421, 422, 423, 424, 425, 426, 427, 428, 429, 430, 431, 432, 433, 434],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  'rifts3/chewing/hounds': {
    bank: 'rifts3',
    streams: [59, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 44],
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: 0.02083333395421505,
    playMode: 'randomNoRepeat',
    spawn: { minSeconds: 0.001, maxSeconds: 0.01, maxSpawned: 1 },
  },
  // spider.lua SoundPath and SGspider.lua → dontstarve.fev creatures/spider, imported by import-stagehand-sounds.py --prefab spider.
  'dontstarve/creatures/spider/die': {
    bank: 'spider',
    streams: [81, 82, 83],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/spider/walk_spider': {
    bank: 'spider',
    streams: [106, 107, 108, 109, 110],
    loop: false,
    volume: 0.10000000149011612,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/spider/scream': {
    bank: 'spider',
    streams: [94, 95, 96, 97, 98, 99, 100],
    loop: false,
    volume: 0.5623413324356079,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/spider/eat': {
    bank: 'spider',
    streams: [84, 85, 86, 87, 88, 89],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/spider/Attack': {
    bank: 'spider',
    streams: [127],
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve/creatures/spider/attack_grunt': {
    bank: 'spider',
    streams: [75, 77, 80, 68, 70, 71, 72],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/spider/hit_response': {
    bank: 'sfx',
    streams: [418, 419, 416, 417],
    loop: false,
    volume: 0.5623413324356079,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/spider/fallAsleep': {
    bank: 'spider',
    streams: [90],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/spider/sleeping': {
    bank: 'spider',
    streams: [101, 102, 103, 104, 105],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/spider/wakeUp': {
    bank: 'spider',
    streams: [111, 112, 113],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  // SGspider.lua dropper_enter → dontstarve.fev creatures/spider/descend, imported by import-stagehand-sounds.py
  // --prefab spider_dropper.
  'dontstarve/creatures/spider/descend': {
    bank: 'spider',
    streams: [120, 121, 122],
    loop: false,
    volume: 0.1412537544965744,
  },
  // spider.lua SoundPath for spider_spitter and SGspider.lua (spitter_attack's spit_web and spit_voice) →
  // dontstarve.fev creatures/cavespider, imported by import-stagehand-sounds.py --prefab spider_spitter.
  'dontstarve/creatures/cavespider/die': {
    pitchOctaves: -0.25,
    bank: 'spider',
    streams: [81, 82, 83],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/cavespider/walk_spider': {
    bank: 'spider',
    streams: [106, 107, 108, 109, 110],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.10000000149011612,
  },
  'dontstarve/creatures/cavespider/scream': {
    pitchOctaves: -0.25,
    bank: 'spider',
    streams: [94, 95, 96, 97, 98, 99, 100],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve/creatures/cavespider/eat': {
    pitchOctaves: -0.25,
    bank: 'spider',
    streams: [84, 85, 86, 87, 88, 89],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve/creatures/cavespider/Attack': {
    bank: 'spider',
    streams: [127],
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve/creatures/cavespider/attack_grunt': {
    pitchOctaves: -0.25,
    bank: 'spider',
    streams: [75, 77, 80, 68, 70, 71, 72],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/cavespider/hit_response': {
    bank: 'sfx',
    streams: [418, 419, 416, 417],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve/creatures/cavespider/fallAsleep': {
    pitchOctaves: -0.25,
    bank: 'spider',
    streams: [90],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/cavespider/sleeping': {
    pitchOctaves: -0.25,
    bank: 'spider',
    streams: [101, 102, 103, 104, 105],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.19952623546123505,
  },
  'dontstarve/creatures/cavespider/wakeUp': {
    pitchOctaves: -0.25,
    bank: 'spider',
    streams: [111, 112, 113],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/cavespider/spit_web': {
    pitchOctaves: -0.20000000298023224,
    bank: 'spider',
    streams: [127],
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve/creatures/cavespider/spit_voice': {
    pitchOctaves: -0.25,
    bank: 'spider',
    streams: [117, 118, 119],
    loop: false,
    volume: 0.5623413324356079,
  },
  // fx.lua round_puff_fx_sm, the acid-infused spider_web_spit's hit → dontstarve.fev characters/woodie/moose/hit,
  // imported by import-stagehand-sounds.py --prefab spider_spitter.
  'dontstarve/characters/woodie/moose/hit': {
    bank: 'together',
    streams: [1703, 1712, 1704, 1705, 1706, 1707, 1708, 1709, 1710, 1711],
    playMode: 'randomNoRepeat',
    layers: [{ bank: 'together', streams: [671, 675, 672, 673, 674], playMode: 'randomNoRepeat' }],
    loop: false,
    volume: 0.4466835856437683,
  },
  // spider.lua SoundPath for the spider_moon tag → turnoftides.fev creatures/together/spider_moon (the FEV names
  // Attack, fallAsleep and wakeUp in lower case), and moonspider_spike.lua's spike and break, imported by
  // import-stagehand-sounds.py --prefab spider_moon.
  'turnoftides/creatures/together/spider_moon/die': {
    bank: 'turnoftides',
    streams: [931, 933, 932],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.17179083824157715,
  },
  'turnoftides/creatures/together/spider_moon/walk_spider': {
    bank: 'turnoftides',
    streams: [371, 375, 372, 373, 374],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.10964781790971756,
    pitchOctaves: 0.2083333283662796,
  },
  'turnoftides/creatures/together/spider_moon/scream': {
    bank: 'turnoftides',
    streams: [944, 950, 945, 946, 947, 948, 949],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.272270143032074,
  },
  'turnoftides/creatures/together/spider_moon/eat': {
    bank: 'turnoftides',
    streams: [934, 939, 935, 936, 937, 938],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.13803842663764954,
  },
  'turnoftides/creatures/together/spider_moon/Attack': {
    bank: 'turnoftides',
    streams: [922, 921, 923, 924, 925, 926, 927, 928, 929, 930, 916, 917, 918, 919, 920],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.16032454371452332,
  },
  'turnoftides/creatures/together/spider_moon/attack_grunt': {
    bank: 'turnoftides',
    streams: [922, 921, 923, 924, 925, 926, 927, 928, 929, 930, 916, 917, 918, 919, 920],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.272270143032074,
  },
  'turnoftides/creatures/together/spider_moon/hit_response': {
    bank: 'turnoftides',
    streams: [944, 950, 945, 946, 947, 948, 949],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: 0.2083333283662796,
  },
  'turnoftides/creatures/together/spider_moon/fallAsleep': {
    bank: 'turnoftides',
    streams: [940],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.13803842663764954,
  },
  'turnoftides/creatures/together/spider_moon/sleeping': {
    bank: 'turnoftides',
    streams: [951, 955, 952, 953, 954],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.10471285134553909,
    pitchOctaves: 0.25,
  },
  'turnoftides/creatures/together/spider_moon/wakeUp': {
    bank: 'turnoftides',
    streams: [974, 975, 976],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.10000000149011612,
  },
  'turnoftides/creatures/together/spider_moon/spike': {
    bank: 'turnoftides',
    streams: [964, 970, 965, 966, 967, 968, 969],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.21134890615940094,
    layers: [{ bank: 'turnoftides', streams: [21], playMode: 'randomNoRepeat' }],
  },
  'turnoftides/creatures/together/spider_moon/break': {
    bank: 'turnoftides',
    streams: [956, 963, 957, 958, 959, 960, 961, 962],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.28510183095932007,
    pitchOctaves: 0.2083333283662796,
    layers: [{ bank: 'turnoftides', streams: [21], playMode: 'randomNoRepeat' }],
  },
  // SGspider_water.lua SoundPath → waterlogged1.fev creatures/spider_water, moving's dash walk_water_med, mutate's
  // webber2 common/mutate and fx.lua splash_green / ocean_splash_small1, imported by
  // import-stagehand-sounds.py --prefab spider_water.
  'waterlogged1/creatures/spider_water/die': {
    pitchOctaves: -0.03333333134651184,
    bank: 'waterlogged1',
    streams: [32, 33, 34],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.23988328874111176,
  },
  'waterlogged1/creatures/spider_water/walk_spider': {
    bank: 'waterlogged1',
    streams: [12, 13, 14, 15, 16],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.06025595963001251,
  },
  'waterlogged1/creatures/spider_water/walk_water': {
    bank: 'waterlogged1',
    streams: [41, 42, 43, 44, 45],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.06309573352336884,
  },
  'waterlogged1/creatures/spider_water/eat': {
    pitchOctaves: -0.03333333134651184,
    bank: 'waterlogged1',
    streams: [35, 36, 37, 38, 39, 40],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.16982436180114746,
  },
  'waterlogged1/creatures/spider_water/scream': {
    pitchOctaves: -0.03333333134651184,
    bank: 'waterlogged1',
    streams: [46, 47, 48, 49, 50, 51, 52],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.34276777505874634,
  },
  'waterlogged1/creatures/spider_water/Attack': {
    pitchOctaves: -0.03333333134651184,
    bank: 'waterlogged1',
    streams: [24],
    loop: false,
    volume: 0.3388441503047943,
  },
  'waterlogged1/creatures/spider_water/attack_grunt': {
    pitchOctaves: -0.03333333134651184,
    bank: 'waterlogged1',
    streams: [25, 26, 27, 28, 29, 30, 31],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.23988328874111176,
  },
  'waterlogged1/creatures/spider_water/fallAsleep': {
    pitchOctaves: -0.03333333134651184,
    bank: 'waterlogged1',
    streams: [],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.23988328874111176,
  },
  'waterlogged1/creatures/spider_water/sleeping': {
    bank: 'waterlogged1',
    streams: [53, 54, 55, 56, 57],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.12022644281387329,
  },
  'waterlogged1/creatures/spider_water/wakeUp': {
    pitchOctaves: -0.03333333134651184,
    bank: 'waterlogged1',
    streams: [58, 59, 60],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.23988328874111176,
  },
  'turnoftides/common/together/water/swim/walk_water_med': {
    bank: 'turnoftides',
    streams: [355, 351, 356, 357, 358, 359, 365, 364, 363, 362, 361, 360, 354, 353, 352],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.08128305524587631,
  },
  'turnoftides/common/together/water/splash/medium': {
    bank: 'turnoftides',
    streams: [26, 39, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'turnoftides/common/together/water/splash/jump_small': {
    pitchOctaves: 0.2083333283662796,
    bank: 'turnoftides',
    streams: [279, 293, 280, 281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'turnoftides/common/together/water/splash/bird': {
    pitchOctaves: 0.375,
    bank: 'turnoftides',
    streams: [279, 293, 280, 281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.13182567059993744,
  },
  'webber2/common/mutate': {
    bank: 'webber2',
    streams: [10, 17, 11, 12, 13, 14, 15, 16],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2426610141992569,
  },
  // spider.lua SoundPath for spider_healer, SGspider.lua and DoHeal → webber1.fev creatures/spider_cannonfodder,
  // imported by import-stagehand-sounds.py --prefab spider_healer.
  'webber1/creatures/spider_cannonfodder/die': {
    pitchOctaves: -0.03333333134651184,
    bank: 'webber1',
    streams: [28, 29, 30],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.23988328874111176,
  },
  'webber1/creatures/spider_cannonfodder/walk_spider': {
    pitchOctaves: -0.03333333134651184,
    bank: 'webber1',
    streams: [8, 9, 10, 11, 12],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.06025595963001251,
  },
  'webber1/creatures/spider_cannonfodder/scream': {
    pitchOctaves: -0.03333333134651184,
    bank: 'webber1',
    streams: [57, 58, 59, 60, 61, 62, 63],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.34276777505874634,
  },
  'webber1/creatures/spider_cannonfodder/eat': {
    pitchOctaves: -0.03333333134651184,
    bank: 'webber1',
    streams: [36, 37, 38, 39, 40],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.16982436180114746,
  },
  'webber1/creatures/spider_cannonfodder/Attack': {
    pitchOctaves: -0.03333333134651184,
    bank: 'webber1',
    streams: [20],
    loop: false,
    volume: 0.3388441503047943,
  },
  'webber1/creatures/spider_cannonfodder/attack_grunt': {
    pitchOctaves: -0.03333333134651184,
    bank: 'webber1',
    streams: [21, 22, 23, 24, 25, 26, 27],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.23988328874111176,
  },
  'webber1/creatures/spider_cannonfodder/hit_response': {
    pitchOctaves: -0.03333333134651184,
    bank: 'webber1',
    streams: [18, 19, 16, 17],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3388441503047943,
  },
  'webber1/creatures/spider_cannonfodder/fallAsleep': {
    pitchOctaves: -0.03333333134651184,
    bank: 'webber1',
    streams: [53],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.23988328874111176,
  },
  'webber1/creatures/spider_cannonfodder/sleeping': {
    pitchOctaves: -0.0416666679084301,
    bank: 'webber1',
    streams: [48, 49, 50, 51, 52],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.12022644281387329,
  },
  'webber1/creatures/spider_cannonfodder/wakeUp': {
    pitchOctaves: -0.03333333134651184,
    bank: 'webber1',
    streams: [54, 55, 56],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.23988328874111176,
  },
  'webber1/creatures/spider_cannonfodder/heal': {
    pitchOctaves: -0.03333333134651184,
    bank: 'webber1',
    streams: [41, 42, 43],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.23988328874111176,
  },
  'webber1/creatures/spider_cannonfodder/heal_fartcloud': {
    pitchOctaves: -0.03333333134651184,
    bank: 'webber1',
    streams: [44, 45, 46, 47],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  // spider.lua SoundPath for spider_warrior and SGspider.lua → dontstarve.fev creatures/spiderwarrior, imported by
  // import-stagehand-sounds.py --prefab spider_warrior. FMOD looks events up without case: Lua's Jump is the FEV's jump.
  'dontstarve/creatures/spiderwarrior/die': {
    pitchOctaves: -0.05000000074505806,
    bank: 'spider',
    streams: [81, 82, 83],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/spiderwarrior/walk_spider': {
    bank: 'spider',
    streams: [106, 107, 108, 109, 110],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.10000000149011612,
  },
  'dontstarve/creatures/spiderwarrior/scream': {
    pitchOctaves: -0.05000000074505806,
    bank: 'spider',
    streams: [94, 95, 96, 97, 98, 99, 100],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve/creatures/spiderwarrior/eat': {
    pitchOctaves: -0.05000000074505806,
    bank: 'spider',
    streams: [84, 85, 86, 87, 88, 89],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve/creatures/spiderwarrior/Attack': {
    bank: 'spider',
    streams: [127],
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve/creatures/spiderwarrior/attack_grunt': {
    pitchOctaves: -0.05000000074505806,
    bank: 'spider',
    streams: [75, 77, 80, 68, 70, 71, 72],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/spiderwarrior/Jump': {
    bank: 'spider',
    streams: [91, 92, 93],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve/creatures/spiderwarrior/hit_response': {
    bank: 'sfx',
    streams: [418, 419, 416, 417],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve/creatures/spiderwarrior/fallAsleep': {
    pitchOctaves: -0.05000000074505806,
    bank: 'spider',
    streams: [90],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/spiderwarrior/sleeping': {
    pitchOctaves: -0.05000000074505806,
    bank: 'spider',
    streams: [101, 102, 103, 104, 105],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.19952623546123505,
  },
  'dontstarve/creatures/spiderwarrior/wakeUp': {
    pitchOctaves: -0.05000000074505806,
    bank: 'spider',
    streams: [111, 112, 113],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  // spiderden.lua and bedazzlement.lua → dontstarve.fev and webber2.fev, imported by scripts/import-spiderden-sounds.py.
  'dontstarve/creatures/spider/spiderLair_grow': {
    bank: 'spider',
    streams: [2],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/spider/spiderLair_hit': {
    bank: 'spider',
    streams: [5, 6, 7],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/spider/spiderLair_destroy': {
    bank: 'spider',
    streams: [4],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/spider/spidernest_LP': {
    bank: 'spider',
    streams: [3],
    loop: true,
    volume: 0.08912509679794312,
    pitchOctaves: -0.05000000074505806,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/spiderqueen/legburst': {
    bank: 'spider',
    streams: [8, 9, 10],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'webber2/common/spiderden/in': {
    bank: 'webber2',
    streams: [9, 8],
    loop: false,
    volume: 0.2426610141992569,
    playMode: 'randomNoRepeat',
    layers: [
      { bank: 'webber2', streams: [4, 7, 6, 5], playMode: 'randomNoRepeat' },
      { bank: 'webber2', streams: [3, 2], playMode: 'randomNoRepeat' },
    ],
  },
  'webber2/common/spiderden/out': {
    bank: 'webber2',
    streams: [9, 8],
    loop: false,
    volume: 0.2426610141992569,
    playMode: 'randomNoRepeat',
    layers: [
      { bank: 'webber2', streams: [4, 7, 6, 5], playMode: 'randomNoRepeat' },
      { bank: 'webber2', streams: [3, 2], playMode: 'randomNoRepeat' },
      { bank: 'webber2', streams: [1], playMode: 'randomNoRepeat' },
    ],
  },
  'webber2/common/spiderden/downgrade': {
    bank: 'webber2',
    streams: [18],
    loop: false,
    volume: 0.2426610141992569,
    playMode: 'randomNoRepeat',
    layers: [{ bank: 'webber2', streams: [20], playMode: 'randomNoRepeat' }],
  },
  'webber2/common/spiderden/bedazzle': {
    bank: 'webber2',
    streams: [26, 28, 27],
    loop: false,
    volume: 0.2426610141992569,
    playMode: 'randomNoRepeat',
  },
  // spiderden.lua OnUpgrade, imported with the above.
  'webber2/common/spiderden_upgrade': {
    bank: 'webber2',
    streams: [21, 23, 22],
    loop: false,
    volume: 0.38459181785583496,
    playMode: 'randomNoRepeat',
    layers: [{ bank: 'webber2', streams: [25, 24], playMode: 'randomNoRepeat' }],
  },
  // fossil_mound.lua and fossil_piece.lua → dontstarve.fev sounddef 2301.
  'dontstarve/creatures/together/fossil/repair': {
    bank: 'sfx',
    streams: [754, 758, 759, 760, 761, 762, 763, 764, 765, 755, 756, 757],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.1666666716337204,
    playMode: 'randomNoRepeat',
  },
  // SGglommer.lua → dontstarve_DLC001.fev creatures/glommer.
  'dontstarve_DLC001/creatures/glommer/flap': {
    bank: 'glommer',
    streams: [31, 32, 33, 34],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.3333333432674408,
  },
  'dontstarve_DLC001/creatures/glommer/idle_voice': {
    bank: 'glommer',
    streams: [60, 61, 62, 63, 64, 65, 66, 67],
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve_DLC001/creatures/glommer/vomit_voice': {
    bank: 'glommer',
    streams: [76, 77, 78, 79, 80, 81],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve_DLC001/creatures/glommer/vomit_liquid': {
    bank: 'glommer',
    streams: [75],
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve_DLC001/creatures/glommer/bounce_voice': {
    bank: 'glommer',
    streams: [42, 44, 45, 46, 47, 48, 49, 50, 51, 43],
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve_DLC001/creatures/glommer/bounce_ground': {
    bank: 'glommer',
    streams: [35, 36, 37, 38, 39, 40, 41],
    loop: false,
    volume: 0.223872110247612,
  },
  'dontstarve_DLC001/creatures/glommer/hurt_voice': {
    bank: 'glommer',
    streams: [60, 61, 62, 63, 64, 65, 66, 67],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.125,
  },
  'dontstarve_DLC001/creatures/glommer/die_voice': {
    bank: 'glommer',
    streams: [52, 53, 54, 55],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve_DLC001/creatures/glommer/die_ground': {
    bank: 'glommer',
    streams: [56, 57, 58, 59],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve_DLC001/creatures/glommer/sleep_voice': {
    bank: 'glommer',
    streams: [68, 69, 70, 71, 72, 73, 74],
    loop: false,
    volume: 0.08912509679794312,
  },
  // beef_bell.lua inst._sound, rung by SGwilson's use_beef_bell → yotb_2021.fev sounddef 25.
  'yotb_2021/common/cow_bell': {
    bank: 'yotb_2021',
    streams: [36, 37, 38],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2426610141992569,
  },
  // beequeen.lua, beeguard.lua, honey_trail.lua and their stategraphs, imported by import-stagehand-sounds.py --prefab beequeen.
  'dontstarve/creatures/together/bee_queen/enter': {
    bank: 'together',
    streams: [610],
    loop: false,
    volume: 0.4466835856437683,
  },
  'dontstarve/creatures/together/bee_queen/taunt': {
    bank: 'together',
    streams: [641, 642, 643, 644, 645, 646, 647],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3655948042869568,
    layers: [{ bank: 'together', streams: [616, 618, 617], playMode: 'randomNoRepeat' }],
  },
  'dontstarve/creatures/together/bee_queen/breath': {
    bank: 'together',
    streams: [623, 624, 625, 626],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.17782793939113617,
  },
  'dontstarve/creatures/together/bee_queen/hit': {
    bank: 'together',
    streams: [632, 633, 634, 635, 636, 637, 638, 639, 640],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.17782793939113617,
  },
  'dontstarve/creatures/together/bee_queen/attack_pre': {
    bank: 'together',
    streams: [627, 628, 629, 630, 631],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.319521427154541,
    pitchOctaves: -0.0625,
    layers: [{ bank: 'sfx', streams: [413] }],
  },
  'dontstarve/creatures/together/bee_queen/attack': {
    bank: 'together',
    streams: [1578],
    loop: false,
    volume: 0.2582260072231293,
    layers: [
      { bank: 'sfx', streams: [1296, 1298, 1297], playMode: 'randomNoRepeat' },
      { bank: 'together', streams: [1505, 1506, 1507, 1508, 1509, 1510], playMode: 'randomNoRepeat' },
    ],
  },
  'dontstarve/creatures/together/bee_queen/spawn': {
    bank: 'together',
    streams: [611, 612, 613, 614, 615],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  'dontstarve/creatures/together/bee_queen/sleep': {
    bank: 'together',
    streams: [623, 624, 625, 626],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: -0.1041666641831398,
  },
  'dontstarve/creatures/together/bee_queen/honey_drip': {
    bank: 'beefalo',
    streams: [38, 39, 40, 41],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.1041666641831398,
  },
  'dontstarve/creatures/together/bee_queen/beeguard/hurt': {
    bank: 'bee',
    streams: [10, 11, 12, 13],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.1462177187204361,
    pitchOctaves: 0.0833333358168602,
    layers: [{ bank: 'chester', streams: [13, 14, 15, 16, 17, 18, 19, 20], playMode: 'randomNoRepeat' }],
  },
  'dontstarve/creatures/together/bee_queen/beeguard/death': {
    bank: 'bee',
    streams: [8, 9],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.1496235728263855,
    pitchOctaves: -0.0833333358168602,
    layers: [{ bank: 'together', streams: [100, 101, 105], playMode: 'randomNoRepeat' }],
  },
  'dontstarve/creatures/together/bee_queen/beeguard/puff': {
    bank: 'sfx',
    streams: [3],
    loop: false,
    volume: 0.2786121070384979,
    pitchOctaves: 0.0833333358168602,
    layers: [
      { bank: 'common', streams: [137, 138, 139, 140, 141, 142, 143], playMode: 'randomNoRepeat' },
      { bank: 'common', streams: [244] },
    ],
  },
  'dontstarve/creatures/together/bee_queen/wings_LP': {
    bank: 'together',
    streams: [619, 620, 621, 622],
    playMode: 'randomNoRepeat',
    loop: true,
    volume: 0.19952623546123505,
    pitchOctaves: 0.0625,
    fadeOut: 0.1,
    spawn: { minSeconds: 0.001, maxSeconds: 0.252, maxSpawned: 1 },
    fadeIn: 0.1,
  },
  // beequeenhive.lua OnWorked.
  'dontstarve/creatures/together/bee_queen/hive_hit': {
    bank: 'sfx',
    streams: [10],
    loop: false,
    volume: 0.17782793939113617,
    layers: [
      { bank: 'bee', streams: [24] },
      { bank: 'krampus', streams: [47, 48, 49], playMode: 'randomNoRepeat' },
      { bank: 'monkey', streams: [100, 101, 102], playMode: 'randomNoRepeat' },
    ],
  },
  // beequeenhive.lua OnHiveGrowthTimer.
  'dontstarve/creatures/together/bee_queen/hive_grow': {
    bank: 'together',
    streams: [127, 129, 130, 131, 132, 133, 134, 135, 136, 128],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.17782793939113617,
    layers: [
      { bank: 'spider', streams: [2] },
      { bank: 'together', streams: [1510] },
    ],
  },
  // SGstagehand.lua → dontstarve.fev sounddefs 1361, 1362 and 2415+2188+2416.
  'dontstarve/creatures/together/stagehand/hit': {
    bank: 'sfx',
    streams: [
      1045, 1019, 1020, 1021, 1022, 1023, 1024, 1025, 1026, 1027, 1028, 1029, 1030, 1031, 1032, 1033, 1034, 1035, 1036,
      1037, 1038, 1039, 1040, 1041, 1042, 1043, 1044, 1046,
    ],
    loop: false,
    volume: 0.20206914842128754,
    pitchOctaves: 0.0625,
  },
  'dontstarve/creatures/together/stagehand/awake_pre': {
    bank: 'sfx',
    streams: [
      999, 1000, 1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010, 1011, 1012, 1013, 1014, 1015, 1016, 1017,
      1018,
    ],
    loop: false,
    volume: 0.3548133969306946,
    pitchOctaves: 0.2083333283662796,
  },
  'dontstarve/creatures/together/stagehand/footstep': {
    bank: 'sanity',
    streams: [28, 35, 36, 37, 38, 39, 40, 41, 42, 29, 30, 31, 32, 33, 34],
    loop: false,
    volume: 0.1729816347360611,
    layers: [
      { bank: 'sfx', streams: [995, 996, 997, 998] },
      { bank: 'sanity', streams: [28, 35, 36, 37, 39, 40, 41, 42, 30, 31, 32, 33, 34] },
    ],
  },
  // lightflier.lua / SGlightflier.lua -> grotto.fev sounddefs 87+88 / 83 / 81; file_index + 1.
  'grotto/creatures/light_bug/fly_LP': {
    bank: 'grotto_sfx',
    streams: [356, 366, 357, 358, 359, 360, 361, 362, 363, 364, 365],
    loop: true,
    volume: 0.117489755153656,
    spawn: { minSeconds: 0.001, maxSeconds: 0.001, maxSpawned: 1 },
    layers: [
      {
        bank: 'grotto_sfx',
        streams: [351, 355, 352, 353, 354],
        spawn: { minSeconds: 0.001, maxSeconds: 0.001, maxSpawned: 1 },
      },
    ],
  },
  'grotto/creatures/light_bug/hit': {
    bank: 'grotto_sfx',
    streams: [347, 350, 348, 349],
    loop: false,
    volume: 0.2540972828865051,
  },
  'grotto/creatures/light_bug/death': {
    bank: 'grotto_sfx',
    streams: [341, 346, 342, 343, 344, 345],
    loop: false,
    volume: 0.2540972828865051,
  },
  // archive_centipede.lua husk playidle2 → grotto.fev sounddefs 142 + 145, two simultaneous layers over
  // electric_LP_thunderbird_DSH-001..017 (grotto_sfx file_index 317–333).
  'grotto/creatures/centipede/electricity/idle2': {
    bank: 'grotto_sfx',
    streams: [318, 334, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333],
    loop: false,
    volume: 0.4570882022380829,
    layers: [
      {
        bank: 'grotto_sfx',
        streams: [318, 334, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333],
      },
    ],
  },
  // husk OnHealthDelta → sounddef 152 (low_to_med_archive_centipede_DST, file_index 91) / 151 (med_to_full, file_index 123).
  'grotto/creatures/centipede/low_to_med': {
    bank: 'grotto_sfx',
    streams: [92],
    loop: false,
    volume: 0.5495408773422241,
  },
  'grotto/creatures/centipede/med_to_full': {
    bank: 'grotto_sfx',
    streams: [124],
    loop: false,
    volume: 0.5495408773422241,
  },
  // SGwilson portal_jumpout, sounddef 516, wilson file_index 1.
  'dontstarve/movement/bodyfall_dirt': { bank: 'wilson', streams: [2], loop: false, volume: 0.2818382978439331 },
  // SGwilson portal jump: dontstarve.fev sounddef 2210; together file_index 1493–1497.
  'dontstarve/creatures/together/toad_stool/infection_post': {
    bank: 'together',
    streams: [1495, 1496, 1497, 1498, 1494],
    loop: false,
    volume: 0.3162277638912201,
    fadeOut: 0.5,
  },
  // sounddefs 2886 + 2722: soul spawn plus Fire_addFuelFlare, two simultaneous layers.
  'dontstarve/characters/wortox/soul/spawn': {
    bank: 'wortox',
    streams: [118],
    loop: false,
    volume: 0.3162277638912201,
    layers: [{ bank: 'common', streams: [67] }],
  },
  // sounddef 2885: soul_hop_OUT_wortox_DST-001..024, file_index 69–92.
  'dontstarve/characters/wortox/soul/hop_out': {
    bank: 'wortox',
    streams: [70, 93, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92],
    loop: false,
    volume: 0.3162277638912201,
  },
  // scienceprototyper.lua / magicprototyper.lua → dontstarve.fev sounddefs 244/245/619/944; file_index + 1.
  'dontstarve/common/researchmachine_lvl1_idle_LP': {
    bank: 'common',
    streams: [248],
    loop: true,
    volume: 0.15848931670188904,
    fadeOut: 0.555,
  },
  'dontstarve/common/researchmachine_lvl2_idle_LP': {
    bank: 'common',
    streams: [249],
    loop: true,
    volume: 0.15848931670188904,
    fadeOut: 0.555,
  },
  'dontstarve/common/researchmachine_lvl3_idle_LP': {
    bank: 'common',
    streams: [251],
    loop: true,
    volume: 0.15848931670188904,
    fadeOut: 0.975,
  },
  'dontstarve/common/researchmachine_lvl4_idle_LP': {
    bank: 'common',
    streams: [213],
    loop: true,
    volume: 0.10000000149011612,
    pitchOctaves: -0.25,
    fadeOut: 0.555,
  },
  // magicprototyper.lua onactivate / doonact → dontstarve.fev sounddefs 620/618/945/947; file_index + 1.
  'dontstarve/common/researchmachine_lvl3_run': {
    bank: 'common',
    streams: [253],
    loop: false,
    volume: 0.7079457640647888,
  },
  'dontstarve/common/researchmachine_lvl3_ding': {
    bank: 'common',
    streams: [250],
    loop: false,
    volume: 0.7079457640647888,
  },
  'dontstarve/common/researchmachine_lvl4_run': {
    bank: 'common',
    streams: [214],
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/common/researchmachine_lvl4_ding': {
    bank: 'common',
    streams: [250],
    loop: false,
    volume: 0.7079457640647888,
    pitchOctaves: 0.25,
  },
  // rock_avocado_bush.lua picksound → dontstarve.fev sounddef 86 → wilson file_index 19–21.
  'dontstarve/wilson/harvest_berries': {
    bank: 'wilson',
    streams: [20, 21, 22],
    loop: false,
    volume: 0.19952623546123505,
  },
  // lichen.lua onpickedfn → dontstarve.fev sounddef 1022 → wilson file_index 19–21 (Harvest_berries_1..3), with the event's own volume and pitch.
  'dontstarve/wilson/pickup_lichen': {
    bank: 'wilson',
    streams: [20, 21, 22],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
  },
  // flies.lua → dontstarve.fev sounddef 56 → common file_index 74–80 (Flies_soothed_DST_-001..007).
  'dontstarve/common/flies': {
    bank: 'common',
    streams: [81, 75, 76, 77, 78, 79, 80],
    loop: true,
    volume: 0.04466835781931877,
    spawn: { minSeconds: 0.5, maxSeconds: 0.7, maxSpawned: 2 },
  },
  // grass.lua → dontstarve.fev sounddef 19 → wilson file_index 128–131.
  // SGgrassgekko.lua scare / regrow_tail / emerge and its death and sleep timelines, and grassgekko.lua
  // combat:SetHurtSound -> dontstarve.fev creatures/together/grass_gekko; file_index + 1.
  'dontstarve/creatures/together/grass_gekko/tail_off': {
    bank: 'together',
    streams: [106, 116, 117, 118, 119, 120, 121, 122, 123, 107, 108, 109, 110, 111, 112, 113, 114, 115],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: 0.1041666641831398,
  },
  'dontstarve/creatures/together/grass_gekko/tail_regrow': {
    bank: 'together',
    streams: [127, 129, 130, 131, 132, 133, 134, 135, 136, 128],
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve/creatures/together/grass_gekko/emerge': {
    bank: 'together',
    streams: [106, 116, 117, 118, 119, 120, 121, 122, 123, 107, 108, 109, 110, 111, 112, 113, 114, 115],
    layers: [
      { bank: 'beefalo', streams: [59] },
      { bank: 'sfx', streams: [3] },
    ],
    loop: false,
    volume: 0.17782793939113617,
  },
  'dontstarve/creatures/together/grass_gekko/hit': {
    bank: 'together',
    streams: [106, 116, 117, 118, 119, 120, 121, 122, 123, 107, 108, 109, 110, 111, 112, 113, 114, 115],
    loop: false,
    volume: 0.17782793939113617,
  },
  'dontstarve/creatures/together/grass_gekko/death': {
    bank: 'together',
    streams: [100, 101, 102, 103, 104],
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve/creatures/together/grass_gekko/body_fall': {
    bank: 'wilson',
    streams: [2],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: 0.1666666716337204,
  },
  'dontstarve/creatures/together/grass_gekko/sleep_pre': {
    bank: 'together',
    streams: [124, 125, 126],
    loop: false,
    volume: 0.19952623546123505,
  },
  'dontstarve/creatures/together/grass_gekko/sleep': {
    bank: 'mctusky',
    streams: [23, 16, 17, 18, 19, 20, 21, 22],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.1041666641831398,
  },
  'dontstarve/wilson/pickup_reeds': {
    bank: 'wilson',
    streams: [129, 130, 131, 132],
    loop: false,
    volume: 0.3981071710586548,
  },
  // cave_fern.lua picksound → dontstarve.fev sounddef 83 (Harvest_Plant.wav) → wilson file_index 79, + 1.
  'dontstarve/wilson/pickup_plants': { bank: 'wilson', streams: [80], loop: false, volume: 0.5623413324356079 },
  // SGwilson.lua dolongaction → dontstarve.fev sounddefs 1758/1759, two layers.
  // Short whooshes are triggered by build_loop cycles; raw sample looping repeats too quickly.
  'dontstarve/wilson/make_trap': {
    bank: 'wilson',
    streams: [84, 85, 86, 87, 88],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.02500000037252903,
    fadeOut: 0.2,
    spawn: { minSeconds: 0, maxSeconds: 0.01, maxSpawned: 1 },
    layers: [
      { bank: 'wilson', streams: [89, 90, 91, 92, 93], spawn: { minSeconds: 0, maxSeconds: 0.1, maxSpawned: 1 } },
    ],
  },
  // flower_cave.lua onpickedfn → dontstarve.fev sounddef 1023 → wilson file_index 79.
  'dontstarve/wilson/pickup_lightbulb': {
    bank: 'wilson',
    streams: [80],
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: -0.5,
  },
  // cookpot.lua → dontstarve.fev sounddefs 246 / 353 / 203 (file_index + 1).
  'dontstarve/common/cookingpot_rattle': {
    bank: 'common',
    streams: [49, 50, 51, 52, 53, 54, 55],
    loop: true,
    volume: 0.25118863582611084,
    spawn: { minSeconds: 0.4, maxSeconds: 0.5, maxSpawned: 2 },
  },
  'dontstarve/common/cookingpot_open': { bank: 'common', streams: [344], loop: false, volume: 0.25118863582611084 },
  // Cookingpot_boil_lyr1_LP and Cookingpot_boil_lyr2_LP.
  'dontstarve/common/cookingpot': {
    bank: 'common',
    streams: [302],
    loop: true,
    volume: 0.25118863582611084,
    fadeOut: 0.5,
    layers: [{ bank: 'common', streams: [303] }],
  },
  'dontstarve/common/cook_pot_craft': { bank: 'sfx', streams: [369], loop: false, volume: 0.5623413324356079 },
  'dontstarve/common/cookingpot_close': { bank: 'common', streams: [343], loop: false, volume: 0.25118863582611084 },
  'dontstarve/common/cookingpot_finish': { bank: 'common', streams: [304], loop: false, volume: 0.3548133969306946 },
  // torch.lua → dontstarve.fev sound definitions 42/44 → file_index + 1.
  'dontstarve/wilson/torch_swing': { bank: 'wilson', streams: [108, 109], loop: false, volume: 0.2818382978439331 },
  // gunpowder.lua / explode_small.lua → dontstarve.fev sounddefs 614 (fuse loop, common file_index 146) and 615
  // (blackpowder_explo_1..3, file_index 143–145), each + 1 for vgmstream.
  'dontstarve/common/blackpowder_fuse_LP': { bank: 'common', streams: [147], loop: true, volume: 0.25118863582611084 },
  // slurtlehole.lua OnEntityWake / OnDoKilled → dontstarve.fev sounddefs 827 / 828, slurtle file_index 48 / 5.
  'dontstarve/creatures/slurtle/mound_LP': {
    bank: 'slurtle',
    streams: [49],
    loop: true,
    volume: 0.1412537544965744,
    pitchOctaves: -0.375,
  },
  'dontstarve/creatures/slurtle/mound_explode': {
    bank: 'slurtle',
    streams: [6],
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: -0.3333333432674408,
  },
  // SGworm.lua → dontstarve.fev creatures/worm, imported by import-stagehand-sounds.py --prefab worm.
  'dontstarve/creatures/worm/emerge': {
    bank: 'tentacle',
    streams: [6],
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: -0.0625,
  },
  'dontstarve/creatures/worm/retract': {
    bank: 'tentacle',
    streams: [7],
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve/creatures/worm/lure_emerge': {
    bank: 'tentacle',
    streams: [6],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: 0.25,
  },
  'dontstarve/creatures/worm/lure_retract': {
    bank: 'tentacle',
    streams: [7],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: 0.25,
  },
  'dontstarve/creatures/worm/bite': {
    bank: 'worm',
    streams: [1, 2],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/worm/death': {
    bank: 'worm',
    streams: [3, 4],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/worm/eat': {
    bank: 'worm',
    streams: [10, 11, 12, 13, 14],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/worm/hurt': {
    bank: 'worm',
    streams: [15, 16, 17, 18, 19],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/worm/move': {
    bank: 'worm',
    streams: [25],
    loop: true,
    volume: 0.4466835856437683,
    pitchOctaves: -0.25,
  },
  'dontstarve/creatures/worm/dirt': {
    bank: 'worm',
    streams: [20, 21, 22, 23, 24],
    loop: false,
    volume: 0.02238721214234829,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  // SGLeif.lua and pinecone.lua's taunt_VO → dontstarve.fev creatures/leif, imported by import-stagehand-sounds.py
  // --prefab leif. The play mode of every event but swipe is not verified, so none is declared.
  'dontstarve/creatures/leif/foley': {
    bank: 'leif',
    streams: [51, 53, 54, 55, 56, 57, 58, 59, 60, 52],
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve/creatures/leif/attack_VO': {
    bank: 'leif',
    streams: [1, 6, 7, 8, 9, 10, 11, 12, 13, 2, 3, 4, 5],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/leif/swipe': {
    bank: 'sfx',
    streams: [413, 414, 415],
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: -0.1666666716337204,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/leif/hurt_VO': {
    bank: 'leif',
    streams: [18, 19, 20, 21, 22, 23],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/leif/transform_VO': {
    bank: 'leif',
    streams: [34, 35, 36, 37, 38, 39, 40],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/leif/walk_vo': {
    bank: 'leif',
    streams: [41, 43, 44, 45, 46, 47, 48, 49, 50, 42],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/leif/footstep': {
    bank: 'leif',
    streams: [61, 62, 63, 64, 65, 66],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/creatures/leif/taunt_VO': {
    bank: 'leif',
    streams: [28, 29, 30, 31, 32, 33],
    loop: false,
    volume: 0.3981071710586548,
  },
  // SGslurtle.lua, slurtle.lua and explode_small.lua → dontstarve.fev creatures/slurtle, imported by
  // import-stagehand-sounds.py --prefab snurtle. The rattle's sound instance loops, as mound_LP's does.
  'dontstarve/creatures/slurtle/idle': {
    bank: 'slurtle',
    streams: [7, 17, 18, 19, 20, 21, 22, 23, 24, 8, 9, 10, 11, 12, 13, 14, 15, 16],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/slurtle/taunt': {
    bank: 'slurtle',
    streams: [38, 41, 42, 43, 44, 45, 46, 47, 48, 39, 40],
    loop: false,
    volume: 0.3981071710586548,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/slurtle/hide': {
    bank: 'slurtle',
    streams: [26, 27, 28, 29, 30],
    loop: false,
    volume: 0.1258925348520279,
    pitchOctaves: 0.0625,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/slurtle/emerge': {
    bank: 'slurtle',
    streams: [31, 32, 33, 34, 35],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/slurtle/bite': {
    bank: 'slurtle',
    streams: [2, 3, 4, 5],
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: -0.0833333358168602,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/slurtle/eat': {
    bank: 'slurtle',
    streams: [2, 3, 4, 5],
    loop: false,
    volume: 0.10000000149011612,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/slurtle/slide_out': {
    bank: 'slurtle',
    streams: [31, 32, 33, 34, 35],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/slurtle/slide_in': {
    bank: 'slurtle',
    streams: [26, 27, 28, 29, 30],
    loop: false,
    volume: 0.10000000149011612,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/slurtle/death': {
    bank: 'slurtle',
    streams: [36, 37],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/slurtle/rattle': {
    bank: 'slurtle',
    streams: [25],
    loop: true,
    volume: 0.1258925348520279,
  },
  'dontstarve/creatures/slurtle/shatter': {
    bank: 'slurtle',
    streams: [1],
    loop: false,
    volume: 0.19952623546123505,
  },
  'dontstarve/creatures/slurtle/explode': {
    bank: 'slurtle',
    streams: [6],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/common/blackpowder_explo': {
    bank: 'common',
    streams: [144, 145, 146],
    loop: false,
    volume: 0.7943282127380371,
  },
  // fence.lua ondeploywall → dontstarve.fev sounddef 472 (place_structure_wood.wav), common file_index 232.
  // walls.lua buildsound → dontstarve.fev sounddefs 474 / 473, common file_index 230 / 231.
  'dontstarve/common/place_structure_stone': {
    bank: 'common',
    streams: [231],
    loop: false,
    volume: 0.5011872053146362,
  },
  'dontstarve/common/place_structure_straw': {
    bank: 'common',
    streams: [232],
    loop: false,
    volume: 0.5011872053146362,
  },
  'dontstarve/common/place_structure_wood': { bank: 'common', streams: [233], loop: false, volume: 0.5011872053146362 },
  'dontstarve/common/fireOut': { bank: 'common', streams: [198], loop: false, volume: 0.1412537544965744 },
  // fx.lua halloween_moonpuff → dontstarve.fev sounddef 63 (Fire_addFuelFlare.wav), common file_index 66.
  'dontstarve/common/fireAddFuel': {
    bank: 'common',
    streams: [67],
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: 0.0416666679084301,
  },
  // firefx.lua SetLevel ignite sounds → dontstarve.fev sounddefs 77 / 76, the same Fire_addFuelFlare.wav (file_index 66).
  'dontstarve/common/fireBurstSmall': { bank: 'common', streams: [67], loop: false, volume: 0.6309573650360107 },
  'dontstarve/common/fireBurstLarge': {
    bank: 'common',
    streams: [67],
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: -0.1666666716337204,
  },
  // grottowaterfallsoundcontroller.lua → grotto.fev common/waterfall_LP: sounddef 41 (waterfall_grotto_DST_LP-004, grotto_sfx file_index 556)
  // plus sounddef 99 (waterfall_condensed_LP_DST-001..012, file_index 544–555), each + 1.
  'grotto/common/waterfall_LP': {
    bank: 'grotto_sfx',
    streams: [557],
    loop: true,
    volume: 0.07762470841407776,
    fadeOut: 0.8,
    layers: [{ bank: 'grotto_sfx', streams: [545, 556, 546, 547, 548, 549, 550, 551, 552, 553, 554, 555] }],
  },
  // fire.lua → dontstarve.fev sounddefs 1762 / 1765 / 1766, three simultaneous layers.
  'dontstarve/common/campfire': {
    bank: 'common',
    streams: [152, 149, 150, 151],
    loop: true,
    layers: [
      { bank: 'common', streams: [153, 154, 155, 156] },
      { bank: 'common', streams: [158, 159, 160, 161] },
    ],
  },
  // character_fire.lua firelevels → dontstarve.fev sounddef 41 → common file_index 156 (+ 1).
  'dontstarve/common/treefire': {
    bank: 'common',
    streams: [157],
    playMode: 'randomNoRepeat',
    loop: true,
    volume: 0.3548133969306946,
  },
  // fire.lua firelevels 5–6 → dontstarve.fev sounddef 78 → common file_index 327 and 157–159 (+ 1).
  'dontstarve/common/forestfire': {
    bank: 'common',
    streams: [328, 158, 159, 160],
    loop: true,
    volume: 0.5011872053146362,
  },
  // evergreens.lua chop_down_burnt_tree → dontstarve.fev sounddef 118 → forest file_index 4 (+ 1).
  'dontstarve/forest/treeCrumble': { bank: 'forest', streams: [5], loop: false, volume: 0.2818382978439331 },
  // livinglog.lua onignite → dontstarve.fev sounddef 631 → leif file_index 66–69 (livinglog_burn_1..4).
  'dontstarve/creatures/leif/livinglog_burn': {
    bank: 'leif',
    streams: [67, 68, 69, 70],
    loop: false,
    volume: 0.2818382978439331,
  },
  // saltbox.lua → saltydog.fev sounddefs 25 to 27 (open_, close_ and place_saltbox_DST, file_index 151, 150 and 152).
  'saltydog/common/saltbox/open': { bank: 'saltydog', streams: [152], loop: false, volume: 0.3801893889904022 },
  'saltydog/common/saltbox/close': { bank: 'saltydog', streams: [151], loop: false, volume: 0.3845917880535126 },
  'saltydog/common/saltbox/place': { bank: 'saltydog', streams: [153], loop: false, volume: 0.5401321053504944 },
  // tent.lua → dontstarve.fev sounddefs 1323 (tent_craft_2, common file_index 183), 1334 (eleven tent_sleep_loop
  // variants, sfx file_index 391–401), 171 and 172.
  'dontstarve/common/tent_craft': { bank: 'common', streams: [184], loop: false, volume: 0.5623413324356079 },
  // tent.lua siestahut → dontstarve.fev sounddef 1320 (siesta_canopy_craft, common file_index 182).
  'dontstarve/common/lean_to_craft': { bank: 'common', streams: [183], loop: false, volume: 0.3981071710586548 },
  'dontstarve/common/tent_sleep': {
    bank: 'sfx',
    streams: [392, 395, 396, 397, 398, 399, 400, 401, 402, 393, 394],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.2291666716337204,
  },
  'dontstarve/common/tent_dis_pre': { bank: 'common', streams: [103], loop: false, volume: 0.3548133969306946 },
  'dontstarve/common/tent_dis_twirl': { bank: 'common', streams: [104], loop: false, volume: 0.3548133969306946 },
  // pigking.lua / SGpigking.lua → dontstarve.fev sounddefs 73 / 71 / 72 → pig file_index 0 / 1 / 2.
  'dontstarve/pig/PigKingThrowGold': { bank: 'pig', streams: [1], loop: false, volume: 0.2818382978439331 },
  'dontstarve/pig/PigKingHappy': { bank: 'pig', streams: [2], loop: false, volume: 0.5623413324356079 },
  'dontstarve/pig/PigKingReject': { bank: 'pig', streams: [3], loop: false, volume: 0.5623413324356079 },
  // shadowcreature.lua / SGshadowcreature.lua: inst.sounds for crawlinghorror (creature1) and terrorbeak (creature2),
  // dontstarve.fev sanity/creature<n>/* mapped by fev-events.py.
  'dontstarve/sanity/creature1/appear': {
    bank: 'sanity',
    streams: [53, 54, 55, 56, 57],
    loop: false,
    volume: 0.22516454756259918,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/sanity/creature1/attack': {
    bank: 'sanity',
    streams: [63, 58, 59, 60, 61, 62],
    loop: false,
    volume: 0.48417237401008606,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/sanity/creature1/attack_grunt': {
    bank: 'sanity',
    streams: [64, 71, 65, 66, 67, 68, 69, 70],
    loop: false,
    volume: 0.6309573650360107,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/sanity/creature1/die': {
    bank: 'sanity',
    streams: [72, 79, 73, 74, 75, 76, 77, 78, 80],
    loop: false,
    volume: 0.42904219031333923,
    pitchOctaves: -0.25,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/sanity/creature1/dissappear': {
    bank: 'sanity',
    streams: [53, 54, 55, 56, 57],
    loop: false,
    volume: 0.8175230622291565,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/sanity/creature1/idle': {
    bank: 'sanity',
    streams: [81, 88, 82, 83, 84, 85, 86, 87],
    loop: false,
    volume: 0.6165950298309326,
    pitchOctaves: -0.25,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/sanity/creature1/taunt': {
    bank: 'sanity',
    streams: [89, 93, 90, 91, 92, 94],
    loop: false,
    volume: 0.8175230622291565,
    pitchOctaves: -0.25,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/sanity/creature2/appear': {
    bank: 'sanity',
    streams: [53, 54, 55, 56, 57],
    loop: false,
    volume: 0.21256902813911438,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/sanity/creature2/attack': {
    bank: 'sanity',
    streams: [95, 100, 96, 97, 98, 99],
    loop: false,
    volume: 0.4897788166999817,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/sanity/creature2/attack_grunt': {
    bank: 'sanity',
    streams: [101, 114, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113],
    loop: false,
    volume: 0.5888436436653137,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/sanity/creature2/die': {
    bank: 'sanity',
    streams: [115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125],
    loop: false,
    volume: 0.4677351415157318,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/sanity/creature2/dissappear': {
    bank: 'sanity',
    streams: [53, 54, 55, 56, 57],
    loop: false,
    volume: 0.8175230622291565,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/sanity/creature2/idle': {
    bank: 'sanity',
    streams: [132, 147, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146],
    loop: false,
    volume: 0.5011872053146362,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/sanity/creature2/taunt': {
    bank: 'sanity',
    streams: [148, 149, 150, 151, 152, 153, 154, 155, 157, 156],
    loop: false,
    volume: 0.5128613710403442,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  // nightmarecreature.lua ruinsnightmare, SGruinsnightmare.lua and ruinsnightmare_horn_attack.lua. The FEV has no
  // creature3/death, which SGruinsnightmare disappear asks for.
  'dontstarve/sanity/creature3/appear': {
    bank: 'sanity',
    streams: [53, 54, 55, 56, 57],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.21256902813911438,
    pitchOctaves: -0.0833333358168602,
    fadeOut: 0.2,
    layers: [{ bank: 'sanity', streams: [183, 184, 186, 185], playMode: 'randomNoRepeat' }],
  },
  'dontstarve/sanity/creature3/attack': {
    bank: 'sanity',
    streams: [159],
    loop: false,
    volume: 0.15848931670188904,
    fadeOut: 0.7,
  },
  'dontstarve/sanity/creature3/attack_grunt': {
    bank: 'sanity',
    streams: [101, 114, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: -0.125,
    fadeOut: 0.2,
  },
  'dontstarve/sanity/creature3/die': {
    bank: 'sanity',
    streams: [165, 164],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.1412537544965744,
    fadeOut: 0.7,
  },
  'dontstarve/sanity/creature3/dissappear': {
    bank: 'sanity',
    streams: [53, 54, 55, 56, 57],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.223872110247612,
    pitchOctaves: -0.0625,
    fadeOut: 0.2,
    layers: [{ bank: 'sanity', streams: [183, 184, 186, 185], playMode: 'randomNoRepeat' }],
  },
  'dontstarve/sanity/creature3/horn_collide': {
    bank: 'sanity',
    streams: [160, 163, 161, 162],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: 0.1041666641831398,
    fadeOut: 0.7,
  },
  'dontstarve/sanity/creature3/horn_slice': {
    bank: 'sanity',
    streams: [159],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.1041666641831398,
    fadeOut: 0.7,
    layers: [{ bank: 'sanity', streams: [177, 178, 179], playMode: 'randomNoRepeat' }],
  },
  'dontstarve/sanity/creature3/idle': {
    bank: 'sanity',
    streams: [167, 170, 171, 172, 168, 169],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.11220184713602066,
    fadeOut: 0.2,
  },
  'dontstarve/sanity/creature3/movement': {
    bank: 'sanity',
    streams: [177, 178, 179],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6309573650360107,
    fadeOut: 0.4,
  },
  'dontstarve/sanity/creature3/movement_pst': {
    bank: 'sanity',
    streams: [173, 175, 176, 174],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6309573650360107,
    fadeOut: 0.2,
  },
  'dontstarve/sanity/creature3/taunt': {
    bank: 'sanity',
    streams: [182, 181, 180],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.15848931670188904,
    fadeOut: 0.2,
  },
  // nightmarerock / SGnightmarerock.lua → dontstarve.fev sounddefs 1777 (ghostup) / 1779 (down) layered with 1778 (rockup_1..4),
  // sanity file_index 47 / 46 / 48–51 (+ 1).
  'dontstarve/sanity/shadowrock_up': {
    bank: 'sanity',
    streams: [48],
    loop: false,
    volume: 0.2818382978439331,
    fadeOut: 0.2,
    layers: [{ bank: 'sanity', streams: [49, 50, 51, 52] }],
  },
  'dontstarve/sanity/shadowrock_reveal': {
    bank: 'sanity',
    streams: [48],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: 0.375,
    fadeOut: 0.2,
    layers: [{ bank: 'sanity', streams: [49, 50, 51, 52] }],
  },
  'dontstarve/sanity/shadowrock_down': {
    bank: 'sanity',
    streams: [47],
    loop: false,
    volume: 0.223872110247612,
    fadeOut: 0.2,
    layers: [{ bank: 'sanity', streams: [49, 50, 51, 52] }],
  },
  'dontstarve/sanity/shadowrock_conseal': {
    bank: 'sanity',
    streams: [47],
    loop: false,
    volume: 0.223872110247612,
    pitchOctaves: 0.375,
    fadeOut: 0.2,
    layers: [{ bank: 'sanity', streams: [49, 50, 51, 52] }],
  },
  // SGwilson.lua slip states → dontstarve.fev sounddefs 1689 / 3070 / 3069 (sfx file_index + 1) and 47 (wilson hurt).
  'dontstarve/movement/iceslab_slipping': {
    bank: 'sfx',
    streams: [310, 311, 312, 313, 306, 307, 308, 309],
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve/movement/slip_fall_whoop': {
    bank: 'sfx',
    streams: [331, 332, 329, 330],
    loop: false,
    volume: 0.2818382978439331,
    fadeOut: 0.2,
  },
  'dontstarve/movement/slip_fall_thud': {
    bank: 'sfx',
    streams: [333, 334, 335, 336, 337],
    loop: false,
    volume: 0.2818382978439331,
    fadeOut: 0.2,
    layers: [{ bank: 'together', streams: [421, 422, 423, 424, 425, 426, 427, 428, 429, 430, 431, 432, 433, 434] }],
  },
  // electric_charged_fx.lua and sparks.lua → dontstarve.fev sounddefs 903 and 3164.
  'dontstarve/characters/wx78/spark': {
    bank: 'wx78',
    streams: [2, 3, 4, 5, 6],
    loop: false,
    volume: 0.17782793939113617,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/common/together/electricity/electrocute_immune': {
    bank: 'sfx',
    streams: [1148, 1150, 1149],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/characters/woodie/yawn': {
    bank: 'woodie',
    streams: [160],
    loop: false,
    volume: 0.3548133969306946,
  },
  'dontstarve/characters/wortox/yawn': {
    bank: 'wortox',
    streams: [127],
    loop: false,
    volume: 0.19952623546123505,
  },
  'wanda2/characters/wanda/yawn': {
    bank: 'wanda2',
    streams: [118],
    loop: false,
    volume: 0.2540972828865051,
  },
  'dontstarve/characters/wilson/hurt': {
    bank: 'wilson',
    streams: [120, 121, 122],
    loop: false,
    volume: 0.3162277638912201,
  },
  // SGwilson.lua death → dontstarve.fev wilson/death (sounddef 15, DST_death_body_fall_v2.wav, wilson file_index 35)
  // and waxwell.lua soundsname "maxwell" → characters/maxwell/death_voice (sounddef 758, maxwell file_index 91); each + 1.
  'dontstarve/wilson/death': { bank: 'wilson', streams: [36], loop: false, volume: 0.5623413324356079 },
  'dontstarve/characters/maxwell/death_voice': {
    bank: 'maxwell',
    streams: [92],
    loop: false,
    volume: 0.3548133969306946,
  },
  // SGwilson.lua amulet_rebirth → dontstarve.fev common/rebirth_amulet_raise (sounddef 281, ResurectAmulet_raise_1, common file_index 86)
  // and rebirth_amulet_poof (sounddef 282, ResurectAmulet_poof_1, file_index 85); each + 1.
  'dontstarve/common/rebirth_amulet_raise': { bank: 'common', streams: [87], loop: false, volume: 0.7079457640647888 },
  'dontstarve/common/rebirth_amulet_poof': { bank: 'common', streams: [86], loop: false, volume: 0.7943282127380371 },
  // resurrectionstatue.lua onlink / onunlink → dontstarve.fev sounddefs 2238 / 1786, together file_index 1433 / 1432 + 1.
  'dontstarve/common/together/meat_effigy_attune/on': {
    bank: 'together',
    streams: [1434],
    loop: false,
    volume: 0.5339492559432983,
  },
  'dontstarve/common/together/meat_effigy_attune/off': {
    bank: 'together',
    streams: [1433],
    loop: false,
    volume: 0.5339492559432983,
  },
  // SGwilson.lua rebirth → dontstarve.fev sounddef 69 (RebirthExplosion), common file_index 84 + 1.
  'dontstarve/common/rebirth': { bank: 'common', streams: [85], loop: false, volume: 0.7079457640647888 },
  // statusdisplays.lua effigybreaksound → dontstarve.fev sounddef 1150, together file_index 1265 + 1.
  'dontstarve/creatures/together/lavae/egg_deathcrack': {
    bank: 'together',
    streams: [1266],
    loop: false,
    volume: 0.3548133969306946,
  },
  // statueruins.lua / atrium_statue.lua DoFx → dontstarve.fev sounddef 908 (ghost_spawn), common file_index 204 + 1.
  'dontstarve/common/ghost_spawn': { bank: 'common', streams: [205], loop: false, volume: 0.3162277638912201 },
  // statueruins.lua OnEntityWake → dontstarve.fev sounddef 936 (telebase_hum_LP), common file_index 275 + 1.
  'dontstarve/common/floating_statue_hum': {
    bank: 'common',
    streams: [276],
    loop: true,
    volume: 0.07943282276391983,
    pitchOctaves: -0.25,
    fadeIn: 0.1,
  },
  // nightmarelight.lua / nightmarefissure.lua → dontstarve.fev sounddefs 984–988 and 1052–1054, cave_mem file_index 3–6 + 1.
  'dontstarve/cave/nightmare_spawner_close': {
    bank: 'cave_mem',
    streams: [5],
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve/cave/nightmare_spawner_warning_LP': {
    bank: 'cave_mem',
    streams: [4],
    loop: true,
    volume: 0.11220184713602066,
    pitchOctaves: -0.125,
  },
  'dontstarve/cave/nightmare_spawner_open_warning': {
    bank: 'cave_mem',
    streams: [7],
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve/cave/nightmare_spawner_open_LP': {
    bank: 'cave_mem',
    streams: [4],
    loop: true,
    volume: 0.11220184713602066,
  },
  'dontstarve/cave/nightmare_spawner_open': {
    bank: 'cave_mem',
    streams: [6],
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve/cave/nightmare_fissure_open_warning': {
    bank: 'cave_mem',
    streams: [7],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: -0.125,
  },
  'dontstarve/cave/nightmare_fissure_open_LP': {
    bank: 'cave_mem',
    streams: [4],
    loop: true,
    volume: 0.11220184713602066,
  },
  'dontstarve/cave/nightmare_fissure_open': {
    bank: 'cave_mem',
    streams: [6],
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: -0.25,
  },
  // nightmarefissure.lua OnFissureMinedFinished → dontstarve.fev sounddefs 2133 (Stone_break), 2134 (stone_hit_1..3)
  // and 2057 (blackpowder_explo_1..3).
  'dontstarve/impacts/lava_arena/fossilized_break': {
    bank: 'wilson',
    streams: [25],
    loop: false,
    volume: 0.47588279843330383,
    pitchOctaves: 0.0625,
    layers: [
      { bank: 'together', streams: [907, 909, 908] },
      { bank: 'common', streams: [144, 146, 145] },
    ],
  },
  // fx.lua die_fx → dontstarve.fev common/deathpoof (sounddef 476, common file_index 186) + 1.
  'dontstarve/common/deathpoof': { bank: 'common', streams: [187], loop: false, volume: 0.19952623546123505 },
  // SGwilsonghost.lua appear/hit (no "girl" tag) → dontstarve.fev ghost/ghost_howl: two simultaneous layers, sounddef 1889
  // (Ghost_howl_1..4, ghost file_index 11–14) and 1891 (Ghost_howl_5..8, 15–18), each + 1.
  'dontstarve/ghost/ghost_howl': {
    bank: 'ghost',
    streams: [12, 13, 14, 15],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.0833333358168602,
    layers: [{ bank: 'ghost', streams: [16, 17, 18, 19] }],
  },
  // SGwilsonghost.lua haunt_pre → dontstarve.fev ghost/ghost_haunt: sounddef 1094 (Ghost_haunt_1..5, ghost file_index 6–10), each + 1.
  'dontstarve/ghost/ghost_haunt': {
    bank: 'ghost',
    streams: [7, 8, 9, 10, 11],
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve/wilson/equip_item_gold': {
    bank: 'wilson',
    streams: [128],
    loop: false,
    volume: 0.15848931670188904,
    pitchOctaves: 0.0833333358168602,
  },
  'dontstarve/wilson/dig': { bank: 'wilson', streams: [77, 78, 79], loop: false, volume: 0.5623413324356079 },
  // SGwilson.lua pour → farming.fev common/watering_can/use → farming file_index 152–155.
  'farming/common/watering_can/use': {
    bank: 'farming',
    streams: [153, 156, 154, 155],
    loop: false,
    volume: 0.2426610141992569,
    pitchOctaves: 0.0,
  },
  // wateringcan.lua OnFill → turnoftides.fev common/together/water/emerge/small → turnoftides file_index 184–193.
  'turnoftides/common/together/water/emerge/small': {
    bank: 'turnoftides',
    streams: [185, 186, 187, 188, 189, 190, 191, 192, 193, 194],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.125,
  },
  'dontstarve_DLC001/creatures/mole/emerge': {
    bank: 'mole',
    streams: [2, 3, 4],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: 0.0,
  },
  // SGlightninggoat.lua / lightninggoat.lua → dontstarve_DLC001.fev creatures/lightninggoat sounddefs 25–37, lightninggoat.fsb
  // file_index + 1, and headbutt, sounddef 67 of stuff.fsb, by import-stagehand-sounds.py --prefab lightninggoat.
  'dontstarve_DLC001/creatures/lightninggoat/bleet': {
    bank: 'lightninggoat',
    streams: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: 0.0,
  },
  'dontstarve_DLC001/creatures/lightninggoat/jump': {
    bank: 'lightninggoat',
    streams: [10],
    loop: false,
    volume: 0.10000000149011612,
    pitchOctaves: 0.0,
  },
  'dontstarve_DLC001/creatures/lightninggoat/chew': {
    bank: 'lightninggoat',
    streams: [16, 11, 17, 18, 19, 20, 21, 22, 23, 24, 12, 13, 14, 15],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.0,
  },
  'dontstarve_DLC001/creatures/lightninggoat/death': {
    bank: 'lightninggoat',
    streams: [25, 26, 27],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.0,
  },
  'dontstarve_DLC001/creatures/lightninggoat/headbutt': {
    bank: 'stuff',
    streams: [15, 16, 17, 18],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: -0.125,
  },
  'dontstarve_DLC001/creatures/lightninggoat/hoof': {
    bank: 'lightninggoat',
    streams: [28, 29, 30],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: 0.0,
  },
  'dontstarve_DLC001/creatures/lightninggoat/hurt': {
    bank: 'lightninggoat',
    streams: [31, 32, 33, 34],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.0,
  },
  'dontstarve_DLC001/creatures/lightninggoat/jacobshorn': {
    bank: 'lightninggoat',
    streams: [35, 36, 37, 38, 39],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.0,
  },
  'dontstarve_DLC001/creatures/lightninggoat/shocked_bleet': {
    bank: 'lightninggoat',
    streams: [40, 41, 42, 43, 44, 45],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.0,
  },
  'dontstarve_DLC001/creatures/lightninggoat/shocked_electric': {
    bank: 'lightninggoat',
    streams: [46, 47, 48],
    loop: false,
    volume: 0.4466835856437683,
    pitchOctaves: 0.0,
  },
  'dontstarve_DLC001/creatures/lightninggoat/sleep': {
    bank: 'lightninggoat',
    streams: [49, 50, 51, 52, 53, 54, 55, 56],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.0,
  },
  'dontstarve_DLC001/creatures/lightninggoat/taunt': {
    bank: 'lightninggoat',
    streams: [57, 58, 59, 60, 61, 62],
    loop: false,
    volume: 0.4466835856437683,
    pitchOctaves: 0.0,
  },
  // SGmole.lua → dontstarve_DLC001.fev sounddefs 12–18 / 68–70; file_index + 1.
  'dontstarve_DLC001/creatures/mole/death': {
    bank: 'mole',
    streams: [1],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.125,
  },
  'dontstarve_DLC001/creatures/mole/emerge_voice': {
    bank: 'mole',
    streams: [5, 6, 7],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
  },
  'dontstarve_DLC001/creatures/mole/hurt': {
    bank: 'mole',
    streams: [8, 9, 10],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.125,
  },
  'dontstarve_DLC001/creatures/mole/move': {
    bank: 'mole',
    streams: [26],
    loop: true,
    volume: 0.1412537544965744,
    pitchOctaves: -0.25,
  },
  'dontstarve_DLC001/creatures/mole/retract': {
    bank: 'mole',
    streams: [2, 3, 4],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: 0.0,
  },
  'dontstarve_DLC001/creatures/mole/jump': {
    bank: 'mole',
    streams: [11],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
  },
  'dontstarve_DLC001/creatures/mole/pickup': {
    bank: 'mole',
    streams: [12, 13],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.1666666716337204,
  },
  'dontstarve_DLC001/creatures/mole/sniff': {
    bank: 'mole',
    streams: [14, 18, 19, 20, 21, 22, 23, 24, 25, 15, 16, 17],
    loop: false,
    volume: 0.07079457491636276,
    pitchOctaves: 0.0,
    spawn: { minSeconds: 0.001, maxSeconds: 0.001, maxSpawned: 2 },
  },
  // FEV simple-event pitch is -0.25 octaves (sniff: 0); its sounddef spawns every 700-720 ms, and SGmole's sleeping
  // state kills it 15 frames after starting it, so one sample sounds per sleep_loop.
  'dontstarve_DLC001/creatures/mole/sleep': {
    bank: 'mole',
    streams: [14, 18, 19, 20, 21, 22, 23, 24, 25, 15, 16, 17],
    loop: false,
    volume: 0.07079457491636276,
    pitchOctaves: -0.25,
    spawn: { minSeconds: 0.7, maxSeconds: 0.72, maxSpawned: 1 },
  },
  // farmplantable.lua / SGwilson.lua → dontstarve.fev (file_index + 1).
  // fertilizer.lua → dontstarve.fev common/fertilize, sounddef 1300, sfx file_index 115–118.
  'dontstarve/common/fertilize': {
    bank: 'sfx',
    streams: [116, 117, 118, 119],
    loop: false,
    volume: 0.3548133969306946,
    pitchOctaves: -0.0625,
  },
  'dontstarve/common/plant': {
    bank: 'common',
    streams: [170, 171, 172, 173, 174],
    loop: false,
    volume: 0.5623413324356079,
  },
  // farmplot.lua OnBuilt / grower onplantfn and plant_normal.lua onmatured → dontstarve.fev sounddefs 2292
  // (farm_basic_craft, common file_index 177), 2289 (farm_improved_craft, 178), 90 (Plant_seeds, wilson 22) and 151
  // (Plant_Is_harvestable, common 81), file_index + 1.
  'dontstarve/common/farm_basic_craft': { bank: 'common', streams: [178], loop: false, volume: 0.5623413324356079 },
  'dontstarve/common/farm_improved_craft': {
    bank: 'common',
    streams: [179],
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: -0.0416666679084301,
  },
  'dontstarve/wilson/plant_seeds': { bank: 'wilson', streams: [23], loop: false, volume: 0.19952623546123505 },
  'dontstarve/common/farm_harvestable': { bank: 'common', streams: [82], loop: false, volume: 0.3548133969306946 },
  'dontstarve/wilson/eat': {
    bank: 'wilson',
    streams: [125, 126, 127],
    loop: false,
    volume: 0.5623413324356079,
    spawn: { minSeconds: 0.038, maxSeconds: 0.26, maxSpawned: 1 },
  },
  // SGwilson.lua DoEatSound → dontstarve.fev sounddef 1712 → sfx file_index 1317.
  'dontstarve/wilson/sip': { bank: 'sfx', streams: [1318], loop: false, volume: 0.25118863582611084 },
  // phonograph.lua → dontstarve.fev → gramaphone banks (file_index + 1).
  'dontstarve/music/gramaphone_ragtime': {
    bank: 'gramaphone',
    streams: [11],
    loop: true,
    volume: 0.18197008967399597,
    fadeOut: 2,
  },
  'dontstarve/music/gramaphone_creepyforest': {
    bank: 'gramaphone',
    streams: [4],
    loop: true,
    volume: 0.25118863582611084,
    fadeOut: 2,
  },
  'dontstarve/music/gramaphone_drstyle': {
    bank: 'gramaphone',
    streams: [8],
    loop: true,
    volume: 0.25118863582611084,
    fadeOut: 2,
  },
  'dontstarve/music/gramaphone_efs': {
    bank: 'gramaphone',
    streams: [10],
    loop: true,
    volume: 0.25118863582611084,
    fadeOut: 2,
  },
  'dontstarve/music/gramaphone_wintersfeast2026': {
    bank: 'gramaphone',
    streams: [5],
    loop: true,
    volume: 0.3162277638912201,
    fadeOut: 2,
  },
  'dontstarve/music/gramaphone_hallowednights': {
    bank: 'music_frontend_hallowednights2024',
    streams: [1],
    loop: true,
    volume: 0.7943282127380371,
    fadeOut: 2,
  },
  'dontstarve/music/gramaphone_end': {
    bank: 'gramaphone',
    streams: [13],
    loop: false,
    volume: 0.25118863582611084,
    fadeOut: 2,
  },
  // farm_plant_defs.lua sounds, imported by import-farm-plant-sounds.py.
  'farming/common/farm/grow_full': {
    bank: 'farming',
    streams: [2],
    loop: false,
    volume: 0.33496543765068054,
    pitchOctaves: -0.1041666641831398,
  },
  'farming/common/farm/rot': {
    bank: 'farming',
    streams: [8, 7, 6, 5],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.30902954936027527,
    pitchOctaves: -0.1041666641831398,
    layers: [{ bank: 'farming', streams: [61, 62, 63, 64, 65, 66, 67], playMode: 'randomNoRepeat' }],
  },
  'farming/common/farm/asparagus/grow_oversized': {
    bank: 'farming',
    streams: [33, 38, 34, 35, 36, 37],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4897788166999817,
  },
  'farming/common/farm/carrot/grow_oversized': {
    bank: 'farming',
    streams: [43, 48, 44, 45, 46, 47],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4897788166999817,
  },
  'farming/common/farm/garlic/grow_oversized': {
    bank: 'farming',
    streams: [49, 54, 50, 51, 52, 53],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4897788166999817,
  },
  'farming/common/farm/pepper/grow_oversized': {
    bank: 'farming',
    streams: [55, 60, 56, 57, 58, 59],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4897788166999817,
  },
  'farming/common/farm/potato/grow_oversized': {
    bank: 'farming',
    streams: [27, 32, 28, 29, 30, 31],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4897788166999817,
  },
  'farming/common/farm/pumpkin/grow_oversized': {
    bank: 'farming',
    streams: [70, 75, 71, 72, 73, 74],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4897788166999817,
  },
  'farming/common/farm/tomato/grow_oversized': {
    bank: 'farming',
    streams: [76, 81, 77, 78, 79, 80],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4897788166999817,
  },
  'farming/common/farm/plow/drill_pre': { bank: 'farming', streams: [90], loop: false, volume: 0.2426610141992569 },
  'farming/common/farm/plow/LP': {
    bank: 'farming',
    streams: [82, 83, 84],
    loop: true,
    volume: 0.3890451490879059,
    fadeOut: 0.8,
    spawn: { minSeconds: 0.001, maxSeconds: 0.001, maxSpawned: 1 },
    layers: [
      { bank: 'farming', streams: [85] },
      { bank: 'farming', streams: [86] },
      { bank: 'farming', streams: [87] },
      { bank: 'farming', streams: [88] },
    ],
  },
  'farming/common/farm/plow/collapse': { bank: 'farming', streams: [89], loop: false, volume: 0.3801893889904022 },
  'farming/common/farm/plow/dirt_puff': {
    bank: 'farming',
    streams: [3],
    loop: false,
    volume: 0.10715193301439285,
    layers: [{ bank: 'farming', streams: [4] }],
  },
  // The staff's parameter picks a skin's extra sound above 0; at 0 only this layer plays, at its volume envelope's 0.5.
  'dontstarve/common/staff_star_create': {
    bank: 'common',
    streams: [273],
    loop: false,
    volume: 1,
    intensity: [[[0, 0.5011872053146362]]],
  },
  'dontstarve/common/staff_star_LP': {
    bank: 'common',
    streams: [274],
    loop: true,
    volume: 0.1258925348520279,
    spawn: { minSeconds: 0.2, maxSeconds: 0.4, maxSpawned: 3 },
  },
  'dontstarve/wilson/use_gemstaff': { bank: 'common', streams: [284], loop: false, volume: 0.2818382978439331 },
  // As staff_star_create: the layer plays at its volume envelope's 0.5 while the parameter is 0.
  'dontstarve/common/staffteleport': {
    bank: 'common',
    streams: [284],
    loop: false,
    volume: 1,
    fadeOut: 0.2,
    intensity: [[[0, 0.5011872053146362]]],
  },
  // freezable / commonstates frozen states, shatter.lua and SGwilson's ice staff swing → dontstarve.fev sounddefs 511, 512
  // (freeze_thaw_LP_V2, looped under the "thawing" name), 530 and 561; file_index + 1.
  'dontstarve/common/freezecreature': {
    bank: 'common',
    streams: [345],
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: -0.125,
  },
  'dontstarve/common/freezethaw': {
    bank: 'common',
    streams: [346],
    loop: true,
    volume: 0.17782793939113617,
    pitchOctaves: 0.0,
    spawn: { minSeconds: 0.56, maxSeconds: 0.68, maxSpawned: 3 },
  },
  'dontstarve/common/break_iceblock': {
    bank: 'common',
    streams: [208],
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: 0.0,
  },
  'dontstarve/wilson/attack_icestaff': {
    bank: 'sfx',
    streams: [1309, 1311, 1310],
    loop: false,
    volume: 0.4466835856437683,
    pitchOctaves: 0.0,
    fadeOut: 0.1,
  },
  // dragonfurnace.lua → dontstarve.fev: fire_LP is sounddefs 2207 / 2208 / 2209, three simultaneous looping layers
  // (DSS_Chiminea_Fire_layer1..3, together file_index 1163–1165); place is sounddef 1365 (file_index 1166); light is
  // sounddef 1886 (dragonfly_hurt_voice_1..5, together file_index 0–4) over 2083 (fireball_explo, sfx 1290) and 2087
  // (firestaff_swing_1..4, sfx 1291–1294).
  'dontstarve/common/together/dragonfly_furnace/fire_LP': {
    bank: 'together',
    streams: [1164],
    loop: true,
    volume: 0.36391502618789673,
    pitchOctaves: -0.1041666641831398,
    fadeOut: 0.2,
    layers: [
      { bank: 'together', streams: [1165] },
      { bank: 'together', streams: [1166] },
    ],
  },
  'dontstarve/common/together/dragonfly_furnace/place': {
    bank: 'together',
    streams: [1167],
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: 0.02083333395421505,
  },
  'dontstarve/common/together/dragonfly_furnace/light': {
    bank: 'together',
    streams: [1, 5, 4, 3, 2],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.1041666641831398,
    layers: [
      { bank: 'sfx', streams: [1291] },
      { bank: 'sfx', streams: [1292, 1293, 1294, 1295] },
    ],
  },
  // SGwilson.lua jumpin → wanda1.fev sounddef 5 (MakeWhoosh2_3, wanda1 file_index 6), + 1.
  'wanda1/wanda/jump_whoosh': {
    bank: 'wanda1',
    streams: [7],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.1041666641831398,
  },
  // OnIncinerateItems → qol1.fev sounddef 46: dragonflyfurnace_incinerate_DST_-001..003 (qol1 file_index 59–61).
  'qol1/dragonfly_furnace/incinerate': {
    bank: 'qol1',
    streams: [60, 62, 61],
    loop: false,
    volume: 0.7943282127380371,
    pitchOctaves: 0.0,
  },
  // blinkstaff.lua presound / postsound → dontstarve.fev sounddef 925 (sfx/objects/teleportstaff), common file_index 283 + 1.
  // The event's volume (-6 dB) and pitch (+5 semitones).
  'dontstarve/common/staff_blink': {
    bank: 'common',
    streams: [284],
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: 0.4166666567325592,
    fadeOut: 0.1,
  },
  // trident.lua / SGwilson.lua play_strum and fx.lua crab_king_waterspout → hookline_2.fev sounddefs 43 / 32
  // (trident_gnarwail_DST-001..003 at file_index 296–298; waterspike_V2_crabking_DST at 280–295), each + 1.
  'hookline_2/characters/trident_attack': {
    bank: 'hookline_2',
    streams: [299, 297, 298],
    loop: false,
    volume: 0.2426610141992569,
  },
  'hookline_2/creatures/boss/crabking/waterspout': {
    bank: 'hookline_2',
    streams: [281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292, 293, 294, 295, 296],
    loop: false,
    volume: 0.3981071710586548,
  },
  // staff.lua → dontstarve.fev sounddefs 926 / 980 / 981 / 982, file_index + 1.
  'dontstarve/common/staff_dissassemble': { bank: 'common', streams: [272], loop: false, volume: 0.5011872053146362 },
  'dontstarve/common/destroy_magic': { bank: 'common', streams: [189], loop: false, volume: 0.7079457640647888 },
  'dontstarve/common/destroy_clothing': { bank: 'common', streams: [188], loop: false, volume: 0.5623413324356079 },
  'dontstarve/common/destroy_tool': { bank: 'common', streams: [190], loop: false, volume: 0.4466835856437683 },
  // staff.lua onfinished → sounddef 917 → gem_shatter.wav, zero-based file_index 202.
  'dontstarve/common/gem_shatter': { bank: 'common', streams: [203], loop: false, volume: 0.3548133969306946 },
  // FEV has three simultaneous layers, each with one sound definition.
  'dontstarve/common/staff_coldlight_LP': {
    bank: 'sfx',
    streams: [797],
    loop: true,
    volume: 0.229086771607399,
    fadeOut: 0.4,
    layers: [
      { bank: 'sfx', streams: [798] },
      { bank: 'common', streams: [158] },
    ],
  },
  'dontstarve/wilson/hit': {
    bank: 'sfx',
    streams: [420, 421],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: 0.0416666679084301,
  },
  // armor_snurtleshell.lua / SGwilson.lua shell_enter → dontstarve.fev movement/foley/hideshell: sounddef 859 (impact_shell_4.wav), sfx file_index 136.
  'dontstarve/movement/foley/hideshell': {
    bank: 'sfx',
    streams: [137],
    loop: false,
    volume: 0.223872110247612,
    pitchOctaves: -0.25,
  },
  // armor_snurtleshell.lua OnBlocked → dontstarve.fev wilson/hit_armour: two simultaneous layers, sounddef 1763
  // (chop_tree_V2_1..3, common file_index 339–341) and 1768 (chop_tree_1..5, 331–335), file_index + 1.
  'dontstarve/wilson/hit_armour': {
    bank: 'common',
    streams: [340, 342, 341],
    loop: false,
    volume: 0.5623413324356079,
    layers: [{ bank: 'common', streams: [335, 336, 337, 338, 339] }],
  },
  'dontstarve/common/destroy_smoke': {
    bank: 'common',
    streams: [56, 57, 58, 59],
    loop: false,
    volume: 0.5623413324356079,
    layers: [
      { bank: 'common', streams: [62] },
      { bank: 'common', streams: [187] },
    ],
  },
  'dontstarve/common/destroy_wood': { bank: 'common', streams: [64], loop: false, volume: 0.7079457640647888 },
  // axe.lua / moontree.lua → dontstarve.fev use_axe_tree: sounddefs 1763 (common) + 1764 (sfx), file_index + 1.
  'dontstarve/wilson/use_axe_tree': {
    bank: 'common',
    streams: [340, 342, 341],
    loop: false,
    volume: 0.5623413324356079,
    layers: [{ bank: 'sfx', streams: [1277, 1278, 1279, 1280, 1268, 1273, 1274, 1275, 1276, 1269, 1270, 1271, 1272] }],
  },
  // moontree.lua on_chop_tree_down → dontstarve.fev treeFall: tree_fall_1.wav, forest file_index 8.
  'dontstarve/forest/treeFall': { bank: 'forest', streams: [9], loop: false, volume: 0.2818382978439331 },
  // mushrooms.lua opentaskfn / closetaskfn → dontstarve.fev common/mushroom_up and mushroom_down: sounddefs 616 / 617,
  // common file_index 223–225 / 220–222, each + 1.
  'dontstarve/common/mushroom_up': {
    bank: 'common',
    streams: [224, 225, 226],
    loop: false,
    volume: 0.7079457640647888,
  },
  'dontstarve/common/mushroom_down': {
    bank: 'common',
    streams: [221, 222, 223],
    loop: false,
    volume: 0.7079457640647888,
  },
  // mushtree.lua / mushtree_moon.lua → dontstarve.fev wilson/use_axe_mushroom: sounddef 2183, sfx file_index 1283–1285, each + 1.
  'dontstarve/wilson/use_axe_mushroom': {
    bank: 'sfx',
    streams: [1284, 1285, 1286],
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: -0.125,
  },
  // mushtree.lua workfinishcallback uses the event spelled `forest/treefall`; the FEV event is treeFall (tree_fall_1.wav).
  'dontstarve/forest/treefall': { bank: 'forest', streams: [9], loop: false },
  // mushtree.lua DoGrow / startchange → dontstarve.fev cave/mushtree_tall_grow_1..3 and _shrink: sounddefs 1186 / 1189 / 1190 / 1191,
  // together file_index 290–293 / 294–297 / 298–301 / 302–304, each + 1.
  'dontstarve/cave/mushtree_tall_grow_1': {
    bank: 'together',
    streams: [294, 291, 292, 293],
    loop: false,
    volume: 0.5011872053146362,
  },
  'dontstarve/cave/mushtree_tall_grow_2': {
    bank: 'together',
    streams: [295, 296, 297, 298],
    loop: false,
    volume: 0.5011872053146362,
  },
  'dontstarve/cave/mushtree_tall_grow_3': {
    bank: 'together',
    streams: [299, 300, 301, 302],
    loop: false,
    volume: 0.5011872053146362,
  },
  'dontstarve/cave/mushtree_tall_shrink': {
    bank: 'together',
    streams: [304, 305, 303],
    loop: false,
    volume: 0.5011872053146362,
  },
  // moonbutterfly.lua / moontree.lua → dontstarve.fev sounddefs 91 / 92 / 130, file_index + 1.
  'dontstarve/wilson/plant_tree': { bank: 'wilson', streams: [24], loop: false, volume: 0.25118863582611084 },
  'dontstarve/forest/treeGrow': { bank: 'forest', streams: [6], loop: false, volume: 0.2818382978439331 },
  'dontstarve/forest/treeGrowFromWilt': { bank: 'forest', streams: [8], loop: false, volume: 0.2818382978439331 },
  // marbleshrub.lua statedata → dontstarve.fev common/together/marble_shrub/grow and wilt_to_grow: Tree_grow / Tree_wilttogrow
  // (forest file_index 5 / 7), DST_Meat_Effigy_Attune_on (together 1433) and spiderqueen_footstep_1..4 (spider 122–125), each + 1.
  'dontstarve/common/together/marble_shrub/grow': {
    bank: 'forest',
    streams: [6],
    loop: false,
    volume: 0.45185595750808716,
    layers: [
      { bank: 'together', streams: [1434] },
      { bank: 'spider', streams: [123, 124, 125, 126] },
    ],
  },
  'dontstarve/common/together/marble_shrub/wilt_to_grow': {
    bank: 'forest',
    streams: [8],
    loop: false,
    volume: 0.4623810350894928,
    layers: [
      { bank: 'together', streams: [1434] },
      { bank: 'spider', streams: [123, 124, 125, 126] },
    ],
  },
  // evergreens.lua GrowOld → dontstarve.fev sounddef 127 → forest file_index 6.
  'dontstarve/forest/treeWilt': { bank: 'forest', streams: [7], loop: false, volume: 0.2818382978439331 },
  // smoke_plant.lua → dontstarve_DLC001.fev sounddef 2 → amb_stream file_index 98 (+ 1); fade-in 0.5 s is not played.
  'dontstarve_DLC001/summer/smolder': {
    bank: 'amb_stream',
    streams: [99],
    loop: true,
    playMode: 'randomNoRepeat',
    volume: 0.117489755153656,
  },
  // fx.lua leaf FX → dontstarve_DLC001.fev sounddef 39 → amb_stream file_index 88–97.
  'dontstarve_DLC001/fall/leaf_rustle': {
    bank: 'amb_stream',
    streams: [89, 91, 92, 93, 94, 95, 96, 97, 98, 90],
    loop: false,
    volume: 0.05623413249850273,
  },
  // winterometer.lua onbuilt → dontstarve.fev sounddef 1331 (Thermal_measurer_craft.wav) → common file_index 175.
  'dontstarve/common/winter_meter_craft': { bank: 'common', streams: [176], loop: false, volume: 0.5623413324356079 },
  // lightningrod.lua dozap / onbuilt → dontstarve.fev sounddefs 651 (lightningrod_1..3) and 1328 (lightning_rod_craft),
  // common file_index 208–210 and 180, each + 1.
  'dontstarve/common/lightningrod': {
    bank: 'common',
    streams: [209, 210, 211],
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve/common/lightning_rod_craft': { bank: 'common', streams: [181], loop: false, volume: 0.5623413324356079 },
  // SGwormhole.lua → dontstarve.fev sounddefs 464 / 465 (teleportworm_open / _close, common file_index 285 / 284) and
  // 1775 (teleportworm_idle_LP, sfx file_index 387), each + 1, with the events' volumes. The idle event's second layer,
  // sounddef 1776, spawns one of teleportworm_idle_brth_1..3 (sfx file_index 388–390) every 1.6 s.
  'dontstarve/common/teleportworm/open': { bank: 'common', streams: [286], loop: false, volume: 0.5011872053146362 },
  'dontstarve/common/teleportworm/close': { bank: 'common', streams: [285], loop: false, volume: 0.5011872053146362 },
  // wormhole.lua OnActivate / StartTravelSound and player_classified OnWormholeTravelDirty → dontstarve.fev sounddefs 470
  // (teleportworm_swallow, common file_index 286) and 466 (teleportworm_travel, common file_index 287), each + 1.
  'dontstarve/common/teleportworm/swallow': { bank: 'common', streams: [287], loop: false, volume: 0.2818382978439331 },
  'dontstarve/common/teleportworm/travel': { bank: 'common', streams: [288], loop: false, volume: 0.2818382978439331 },
  'dontstarve/common/teleportworm/idle': {
    bank: 'sfx',
    streams: [388],
    loop: true,
    volume: 0.25118863582611084,
    fadeOut: 0.2,
    layers: [{ bank: 'sfx', streams: [389, 391, 390], spawn: { minSeconds: 1.6, maxSeconds: 1.6, maxSpawned: 1 } }],
  },
  // bee.lua workersounds and killersounds: both kinds share the bee bank waveforms.
  'dontstarve/bee/bee_fly_LP': { bank: 'bee', streams: [14, 15], loop: true, volume: 0.1258925348520279 },
  'dontstarve/bee/bee_attack': { bank: 'bee', streams: [10, 11, 12, 13], loop: false, volume: 0.2818382978439331 },
  'dontstarve/bee/bee_hurt': {
    bank: 'bee',
    streams: [10, 11, 13],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: 0.125,
  },
  'dontstarve/bee/bee_death': {
    bank: 'bee',
    streams: [8, 9],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: 0.10000000149011612,
  },
  'dontstarve/bee/bee_takeoff': { bank: 'bee', streams: [22, 23], loop: false, volume: 0.223872110247612 },
  'dontstarve/bee/killerbee_fly_LP': {
    bank: 'bee',
    streams: [14, 15],
    loop: true,
    volume: 0.1258925348520279,
    pitchOctaves: 0.1041666641831398,
  },
  'dontstarve/bee/killerbee_attack': {
    bank: 'bee',
    streams: [10, 11, 12, 13],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: 0.1041666641831398,
  },
  'dontstarve/bee/killerbee_hurt': {
    bank: 'bee',
    streams: [10, 11, 13],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: 0.1875,
  },
  'dontstarve/bee/killerbee_death': { bank: 'bee', streams: [8, 9], loop: false, volume: 0.25118863582611084 },
  'dontstarve/bee/killerbee_takeoff': {
    bank: 'bee',
    streams: [22, 23],
    loop: false,
    volume: 0.223872110247612,
    pitchOctaves: 0.1041666641831398,
  },
  // SGbee.lua catchbreath's tired loop.
  'dontstarve/bee/bee_tired_LP': {
    bank: 'bee',
    streams: [19, 20, 21],
    loop: true,
    volume: 0.11220184713602066,
    pitchOctaves: 0.125,
    spawn: { minSeconds: 0.5, maxSeconds: 0.55, maxSpawned: 1 },
  },
  // beehive.lua and wasphive.lua: both hive loops use the same FEV waveforms.
  'dontstarve/bee/bee_hive_LP': {
    bank: 'bee',
    streams: [16, 17, 18],
    loop: true,
    volume: 0.07943282276391983,
    pitchOctaves: -0.0833333358168602,
  },
  'dontstarve/bee/killerbee_hive_LP': {
    bank: 'bee',
    streams: [16, 17, 18],
    loop: true,
    volume: 0.07943282276391983,
    pitchOctaves: -0.0833333358168602,
  },
  'dontstarve/bee/beehive_hit': {
    bank: 'bee',
    streams: [25, 26, 27],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: 0.125,
  },
  'dontstarve/bee/beehive_destroy': {
    bank: 'bee',
    streams: [24],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: 0.125,
  },
  // trap_starfish.lua on_reset and do_snap → turnoftides.fev sounddefs 91 (ArmMove) and 92 / 93 (spikes, then snap),
  // turnoftides file_index + 1.
  'turnoftides/creatures/together/starfishtrap/idle': {
    bank: 'turnoftides',
    streams: [57, 61, 58, 59, 60],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.15310874581336975,
  },
  'turnoftides/creatures/together/starfishtrap/trap': {
    bank: 'turnoftides',
    streams: [67, 68, 69, 70],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
    layers: [{ bank: 'turnoftides', streams: [62, 66, 63, 64, 65], playMode: 'randomNoRepeat' }],
  },
  // chessjunk.lua OnRepaired → dontstarve.fev sounddefs 990 (rook_nightmare_rattle_10 / _8 / _9, chess file_index
  // 103 / 110 / 111) and 989 (chess_resurect, common file_index 161), each + 1.
  'dontstarve/common/chesspile_repair': {
    bank: 'chess',
    streams: [111, 112, 104],
    loop: false,
    volume: 0.7079457640647888,
    pitchOctaves: -0.125,
  },
  'dontstarve/common/chesspile_ressurect': { bank: 'common', streams: [162], loop: false, volume: 0.7079457640647888 },
  // lightning.lua → dontstarve.fev sounddef 612 (thunder_close_1..4), forest_stream file_index 93–96 + 1.
  'dontstarve/rain/thunder_close': {
    bank: 'forest_stream',
    streams: [94, 95, 96, 97],
    loop: false,
    volume: 0.40738028287887573,
  },
  // thunder_far.lua PlayThunderSound, which weather.lua spawns for a strike-less thunder.
  'dontstarve/rain/thunder_far': {
    bank: 'forest_stream',
    streams: [98, 99, 100, 101],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.305492103099823,
  },
  // weather.lua / caveweather.lua StartUmbrellaRainSound → dontstarve.fev sounddefs 593 (umbrella_rain_LP) and 1201
  // (DST_cave_umbrella_V2); both play until KillSound.
  'dontstarve/rain/rain_on_umbrella': {
    bank: 'forest_stream',
    streams: [144],
    loop: true,
    volume: 0.3981071710586548,
  },
  'dontstarve/cave/cave_rain_on_umbrella': {
    bank: 'cave_AMB',
    streams: [54],
    loop: true,
    volume: 0.7079457640647888,
  },
  // weather.lua / caveweather.lua StartBarrierSound → meta2.fev sounddef 12.
  'meta2/voidcloth_umbrella/barrier_amb': {
    bank: 'meta2',
    streams: [22],
    loop: true,
    volume: 0.5623413324356079,
    fadeOut: 0.2,
  },
  // voidcloth_umbrella.lua CLIENT_TriggerFX, turnon and turnoff → meta2.fev.
  'meta2/voidcloth_umbrella/barrier_activate': {
    bank: 'meta2',
    streams: [25, 26],
    loop: false,
    volume: 0.7079457640647888,
    playMode: 'randomNoRepeat',
  },
  'meta2/voidcloth_umbrella/barrier_lp': {
    bank: 'meta2',
    streams: [27],
    loop: true,
    volume: 0.5011872053146362,
  },
  'meta2/voidcloth_umbrella/barrier_close': {
    bank: 'meta2',
    streams: [23, 24],
    loop: false,
    volume: 0.7079457640647888,
    pitchOctaves: 0.02083333395421505,
    playMode: 'randomNoRepeat',
  },
  // sculptingtable.lua onbuilt → dontstarve.fev sounddef sfx/together/sculpting_table/sculpting_station_craft-01.wav → sfx stream 934.
  'dontstarve/common/together/sculpting_table/craft': {
    bank: 'sfx',
    streams: [934],
    loop: false,
    volume: 0.5623413324356079,
  },
  // sculptingtable.lua onturnon -> dontstarve.fev sounddef 1373, sfx file_index 934.
  'dontstarve/common/together/sculpting_table/proximity_LP': {
    bank: 'sfx',
    streams: [935],
    loop: true,
    volume: 0.09527961909770966,
    pitchOctaves: -1 / 6,
  },
  // dock_kit.lua on_deploy PlaySoundWithParams(intensity = .8) → turnoftides.fev common/together/boat/damage: four layers,
  // sounddefs 160 (armoured_1..8), 165 (cargo_1..8), 128 (kickdrum_1..2), 142 (woodbreak_DST-001..026), turnoftides
  // file_index + 1. Volume envelopes (EPRP 24–25, 26–28, 29–30, 10 + 31) are linear in `intensity`; the layer-0
  // "FMOD Highpass Simple" filter envelope (EPRP 22–23) is not modelled.
  'dontstarve/common/together/boat/damage': {
    bank: 'turnoftides',
    streams: [89, 90, 91, 92, 93, 94, 95, 96],
    loop: false,
    layers: [
      { bank: 'turnoftides', streams: [97, 98, 99, 100, 101, 102, 103, 104] },
      { bank: 'turnoftides', streams: [40, 41] },
      {
        bank: 'turnoftides',
        streams: [
          865, 890, 866, 867, 868, 869, 870, 871, 872, 873, 874, 875, 876, 877, 878, 879, 880, 881, 882, 883, 884, 885,
          886, 887, 888, 889,
        ],
      },
    ],
    intensity: [
      [
        [0, 0.041763],
        [0.993251, 0],
      ],
      [
        [0, 0.01],
        [0.257593, 0],
        [0.986502, 1],
      ],
      [
        [0, 0.23],
        [0.990921, 0.67],
      ],
      [
        [0, 0],
        [0.994521, 0.41],
      ],
    ],
  },
  // boat.lua wood_fn sounds.creak / damage / sink, played by SGboat.lua snapping and postsinkfn → turnoftides.fev
  // common/together/boat: creak sounddef 166 (boat_creak 1..10); damage the four layers of dock_kit's event above, with
  // this event's volume and pitch; sink sounddefs 159 (Sinking_Log / Rowboat), 165 (cargo_1..8) and 129
  // (slurtle_explode), turnoftides file_index + 1. Sink's layers play at constant volume: PlaySoundWithParams passes
  // no parameter to it.
  'turnoftides/common/together/boat/creak': {
    bank: 'turnoftides',
    streams: [121, 130, 129, 128, 127, 126, 125, 124, 123, 122],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.04786301031708717,
    pitchOctaves: -0.2083333283662796,
  },
  'turnoftides/common/together/boat/damage': {
    bank: 'turnoftides',
    streams: [89, 96, 95, 94, 93, 92, 91, 90],
    loop: false,
    volume: 0.4390358626842499,
    pitchOctaves: -0.1041666641831398,
    layers: [
      { bank: 'turnoftides', streams: [97, 104, 103, 102, 101, 100, 99, 98] },
      { bank: 'turnoftides', streams: [40, 41] },
      {
        bank: 'turnoftides',
        streams: [
          865, 890, 866, 867, 868, 869, 870, 871, 872, 873, 874, 875, 876, 877, 878, 879, 880, 881, 882, 883, 884, 885,
          886, 887, 888, 889,
        ],
      },
    ],
    intensity: [
      [
        [0, 0.041763],
        [0.993251, 0],
      ],
      [
        [0, 0.01],
        [0.257593, 0],
        [0.986502, 1],
      ],
      [
        [0, 0.23],
        [0.990921, 0.67],
      ],
      [
        [0, 0],
        [0.994521, 0.41],
      ],
    ],
  },
  'turnoftides/common/together/boat/sink': {
    bank: 'turnoftides',
    streams: [115, 117, 116, 120, 119, 118],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3801893889904022,
    pitchOctaves: -0.0625,
    layers: [
      { bank: 'turnoftides', streams: [97, 104, 103, 102, 101, 100, 99, 98] },
      { bank: 'turnoftides', streams: [21] },
    ],
  },
  // SGwilson.lua hop_timelines hop_loop and hop_land_sound → turnoftides.fev common/together/boat/jump: sounddef 171
  // (boatjump_whoosh_1..5); jump_on: sounddef 162 (boatjump_land_wood_1, _3), turnoftides file_index + 1.
  'turnoftides/common/together/boat/jump': {
    bank: 'turnoftides',
    streams: [144, 148, 147, 146, 145],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.3125,
  },
  'turnoftides/common/together/boat/jump_on': {
    bank: 'turnoftides',
    streams: [142, 143],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  // SGboat.lua place → turnoftides.fev common/together/boat/place: sounddef 194 (place_boat_DST, file_index 404 + 1).
  'turnoftides/common/together/boat/place': {
    bank: 'turnoftides',
    streams: [405],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  // SGboat.lua place → turnoftides.fev common/together/water/splash/large: sounddef 11 (DSS_splashes_large_01..15,
  // file_index 263–277 + 1).
  'turnoftides/common/together/water/splash/large': {
    bank: 'turnoftides',
    streams: [264, 278, 265, 266, 267, 268, 269, 270, 271, 272, 273, 274, 275, 276, 277],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: -0.1041666641831398,
  },
  // moondial.lua / SGmoondial.lua → dontstarve.fev sounddefs 2361 (fill_2_1..4), 2362/2363 (full_LP, one sample),
  // 2367 (water_movement_1..5) and 2366 (place), together file_index 1328–1332, 1340–1345 (+ 1).
  'dontstarve/common/together/moondial/fill': {
    bank: 'together',
    streams: [1329, 1330, 1331, 1332],
    loop: false,
    volume: 0.1258925348520279,
  },
  // moon_fissure.lua delayed_transition → turnoftides.fev common/together/moon_fissure/crack_open: sounddef 54,
  // crack_open_moon_fissure_DST-001..006, turnoftides file_index 690–695 (+ 1).
  'turnoftides/common/together/moon_fissure/crack_open': {
    bank: 'turnoftides',
    streams: [691, 696, 692, 693, 694, 695],
    loop: false,
    volume: 0.3162277638912201,
  },
  // moon_altar.lua places the three pieces and starts, uses and stops its prototyper.
  'hookline_2/common/moon_alter/idol/place1': {
    bank: 'hookline_2',
    streams: [382],
    loop: false,
    volume: 0.3935500681400299,
  },
  'hookline_2/common/moon_alter/idol/place2': {
    bank: 'hookline_2',
    streams: [383],
    loop: false,
    volume: 0.3935500681400299,
  },
  'hookline_2/common/moon_alter/idol/place3': {
    bank: 'hookline_2',
    streams: [384],
    loop: false,
    volume: 0.3935500681400299,
  },
  'hookline_2/common/moon_alter/idol/prox_pre': {
    bank: 'hookline_2',
    streams: [387],
    loop: false,
    volume: 0.19054606556892395,
  },
  'hookline_2/common/moon_alter/idol/prox_pst': {
    bank: 'hookline_2',
    streams: [386],
    loop: false,
    volume: 0.19054606556892395,
  },
  'hookline_2/common/moon_alter/idol/use': {
    bank: 'hookline_2',
    streams: [390, 392, 391],
    loop: false,
    volume: 0.21134890615940094,
    pitchOctaves: -0.1041666641831398,
  },
  'hookline_2/common/moon_alter/idol/LP': {
    bank: 'hookline_2',
    streams: [379],
    loop: true,
    volume: 0.6060382127761841,
    fadeOut: 0.8,
    layers: [
      { bank: 'hookline_2', streams: [380] },
      { bank: 'hookline_2', streams: [381] },
    ],
  },
  'moonstorm/common/moonstorm/spark_attack': {
    bank: 'moonstorm',
    streams: [17, 19, 18],
    loop: false,
    volume: 0.5908809900283813,
  },
  // support_pillar.lua → meta2.fev sounddefs 22 (collapse) and 23 (quake).
  'meta2/pillar/pillar_collapse': {
    bank: 'meta2',
    streams: [11, 13, 12],
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: -0.0416666679084301,
  },
  'meta2/pillar/pillar_quake': { bank: 'meta2', streams: [14, 16, 15], loop: false, volume: 0.3162277638912201 },
  // nightlight.lua → dontstarve.fev sounddef 515, and nightlight_flame.lua's 2006 with 2007 and 2008.
  'dontstarve/common/nightmareAddFuel': {
    bank: 'common',
    streams: [107],
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: 0.0416666679084301,
  },
  'dontstarve/common/nightlight': {
    bank: 'sanity',
    streams: [44],
    loop: true,
    layers: [
      { bank: 'sanity', streams: [45] },
      { bank: 'sanity', streams: [46] },
    ],
  },
  // nightmaregrowth.lua → grotto.fev sounddefs 80 with 85 (crack) and 82 (grow).
  'grotto/common/nightmare_growth/crack': {
    bank: 'grotto_sfx',
    streams: [501, 505, 502, 503, 504],
    loop: false,
    volume: 0.2426610141992569,
    layers: [{ bank: 'grotto_sfx', streams: [340] }],
  },
  'grotto/common/nightmare_growth/grow': {
    bank: 'grotto_sfx',
    streams: [506, 509, 507, 508],
    loop: false,
    volume: 0.2426610141992569,
  },
  // hotspring.lua → turnoftides.fev sounddefs 201 (refill), 202 (glassify), 10 (small_splash) and 203 (bathbomb).
  'turnoftides/common/together/water/hotspring/refill': {
    bank: 'turnoftides',
    streams: [505, 506, 507],
    loop: false,
    volume: 0.3162277638912201,
  },
  'turnoftides/common/together/water/hotspring/glassify': {
    bank: 'turnoftides',
    streams: [493, 496, 494, 495],
    loop: false,
    volume: 0.3162277638912201,
  },
  'turnoftides/common/together/water/hotspring/small_splash': {
    bank: 'turnoftides',
    streams: [279, 293, 280, 281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292],
    loop: false,
    volume: 0.3162277638912201,
  },
  'turnoftides/common/together/water/hotspring/bathbomb': {
    bank: 'turnoftides',
    streams: [497, 501, 498, 499, 500],
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/common/together/moondial/full_LP': {
    bank: 'together',
    streams: [1333],
    loop: true,
    volume: 0.21232444047927856,
    fadeOut: 0.2,
  },
  'dontstarve/common/together/moondial/water_movement': {
    bank: 'together',
    streams: [1342, 1343, 1344, 1345, 1346],
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/common/together/moondial/craft': {
    bank: 'together',
    streams: [1341],
    loop: false,
    volume: 0.25118863582611084,
  },
  // moonbase.lua / sculptingtable.lua → dontstarve.fev sounddefs 2381 + 2355, two simultaneous layers.
  // place_structure_wood (common file_index 232) + one of 18 Medium_rock_impact variants (sfx file_index + 1).
  'dontstarve/common/together/moonbase/moonstaff_place': {
    bank: 'common',
    streams: [233],
    loop: false,
    volume: 0.5623413324356079,
    layers: [
      {
        bank: 'sfx',
        streams: [881, 883, 885, 886, 887, 888, 889, 871, 872, 873, 874, 875, 876, 877, 878, 879, 880, 882],
      },
    ],
  },
  // moonbase.lua OnRepaired → dontstarve.fev sounddefs 2380 / 2354 / 2319, three simultaneous layers.
  'dontstarve/common/together/moonbase/repair': {
    bank: 'wilson',
    streams: [137],
    loop: false,
    layers: [
      {
        bank: 'sfx',
        streams: [870, 881, 883, 884, 885, 886, 887, 888, 889, 871, 872, 873, 874, 875, 876, 877, 878, 879, 880, 882],
      },
      { bank: 'sfx', streams: [1305] },
    ],
  },
  // positronbeam.lua → FEV defs 2154–2156 (same file, adjacent intensity bands) + 2344.
  // FEV layer 1 volume envelope, EPRP points 357–359; layer 0 has no envelope.
  'dontstarve/common/together/moonbase/beam': {
    bank: 'sfx',
    streams: [791],
    loop: true,
    volume: 0.17338040471076965,
    fadeOut: 0.8,
    layers: [{ bank: 'sfx', streams: [795] }],
    intensity: [
      null,
      [
        [0, 0.63589698],
        [0.526735, 0.702564],
        [0.69965899, 1],
      ],
    ],
  },
  'dontstarve/common/together/moonbase/beam_level_up': {
    bank: 'sfx',
    streams: [793],
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: 0.1041666641831398,
  },
  'dontstarve/common/together/moonbase/beam_stop': {
    bank: 'sfx',
    streams: [796],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/common/together/moonbase/beam_stop_fail': {
    bank: 'sfx',
    streams: [794],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: -0.0625,
  },
  // weather.lua StartAmbientRainSound → dontstarve.fev AMB/rain: sounddefs 2019 / 2018 / 2017 are
  // amb_rain_heavy / medium / light_LP (forest_stream file_index 73 / 75 / 74, checked with `-m -s`).
  // `intensity` volume envelopes are EPRP points 6,14,15 (heavy), 6,16,17 (medium) and 3,18,9 (light).
  'dontstarve/AMB/rain': {
    bank: 'forest_stream',
    streams: [74],
    loop: true,
    volume: 0.31988951563835144,
    fadeOut: 0.2,
    layers: [
      { bank: 'forest_stream', streams: [76] },
      { bank: 'forest_stream', streams: [75] },
    ],
    intensity: [
      [
        [0, 0],
        [0.404372, 0],
        [0.696721, 1],
      ],
      [
        [0, 0],
        [0.342896, 1],
        [0.500662, 1],
      ],
      [
        [0, 1],
        [0.381457, 1],
        [0.598485, 1],
      ],
    ],
  },
  // dynamicmusic.lua's Wilson branch: defs 2266 / 2267. Wigfrid's parameter-gated opera layer stays off.
  'dontstarve/music/music_epicfight_moonbase': {
    bank: 'music',
    streams: [29],
    loop: true,
    volume: 0.3981071710586548,
    fadeOut: 2,
  },
  'dontstarve/music/music_epicfight_moonbase_b': {
    bank: 'music',
    streams: [30],
    loop: true,
    volume: 0.3981071710586548,
    fadeOut: 2,
  },
  // dynamicmusic.lua StartOcean: turnoftides.fev sounddef 195. The `intensity` parameter runs from 0 to 2 and its envelope
  // over that range as 0 to 1 (EPRP points 10, 94 and 95), here in the parameter's own units; it seeks at 0.1 a second.
  'turnoftides/music/sailing': {
    bank: 'turnoftides_music',
    streams: [2],
    loop: true,
    volume: 0.15848931670188904,
    intensity: [
      [
        [0, 0],
        [0.204778, 0],
        [0.998862, 1],
      ],
    ],
    intensitySeek: 0.1,
  },
  // dontstarve.fev sounddefs 264 / 265: zero-based file_index 59 / 60.
  'dontstarve/common/destroy_metal': { bank: 'common', streams: [60], loop: false, volume: 0.5623413324356079 },
  // structure_collapse_fx.lua pot → dontstarve.fev sounddef 927, common file_index 266–270.
  'dontstarve/common/destroy_pot': {
    bank: 'common',
    streams: [267, 268, 269, 270, 271],
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve/common/destroy_stone': { bank: 'common', streams: [61], loop: false, volume: 0.5623413324356079 },
  'dontstarve/common/destroy_straw': { bank: 'common', streams: [63], loop: false, volume: 0.4466835856437683 },
  // butterfly.lua OnWorked → FEV sounddef 183 → zero-based file_index 21–23.
  'dontstarve/common/butterfly_trap': {
    bank: 'common',
    streams: [22, 23, 24],
    loop: false,
    volume: 0.17782793939113617,
  },
  // birdcage.lua → dontstarve.fev sounddefs 307 (bird_wingflap_1..6, birds file_index 25–30) and 1338 (Birdcage_craft, sfx file_index 342).
  'dontstarve/birds/wingflap_cage': {
    bank: 'birds',
    streams: [26, 27, 28, 29, 30, 31],
    loop: false,
    volume: 0.016884958371520042,
  },
  'dontstarve/common/birdcage_craft': { bank: 'sfx', streams: [343], loop: false, volume: 0.5623413324356079 },
  // birds.lua BIRD_SOUNDS.chirp → sounddefs 304 / 305 / 306 (birds) and 2175 (together canary_chirp_dst_1..12), file_index + 1.
  'dontstarve/birds/chirp_crow': { bank: 'birds', streams: [14, 15, 16], loop: false, volume: 0.03780071437358856 },
  'dontstarve/birds/chirp_robin': { bank: 'birds', streams: [4, 5, 6], loop: false, volume: 0.03780071437358856 },
  'dontstarve/birds/chirp_junco': { bank: 'birds', streams: [1, 2, 3], loop: false, volume: 0.03780071437358856 },
  'dontstarve/birds/chirp_canary': {
    bank: 'together',
    streams: [750, 753, 754, 755, 756, 757, 758, 759, 760, 761, 751, 752],
    loop: false,
    volume: 0.031081359833478928,
  },
  // birdcage.lua DoSickAnimationTask → dontstarve.fev sounddef 1370 (canary_cough_dst_1..6).
  'dontstarve/creatures/together/canary/cough': {
    bank: 'together',
    streams: [762, 763, 764, 765, 766, 767],
    loop: false,
    volume: 0.3162277638912201,
  },
  // birds.lua BIRD_SOUNDS.death → sounddefs 3171+3170 / 3169+3170 / 3196+3170 (chirp over bird_fall_drop_dead, sfx file_index 119–121)
  // and, for the canary, 2178 alone (canary_death_2_1 and _2, together file_index 767–768).
  'dontstarve/birds/death_crow': {
    bank: 'birds',
    streams: [14, 16, 15],
    loop: false,
    volume: 0.5011872053146362,
    layers: [{ bank: 'sfx', streams: [120, 121, 122] }],
  },
  'dontstarve/birds/death_robin': {
    bank: 'birds',
    streams: [4, 5, 6],
    loop: false,
    volume: 0.3548133969306946,
    layers: [{ bank: 'sfx', streams: [120, 121, 122] }],
  },
  'dontstarve/birds/death_junco': {
    bank: 'birds',
    streams: [1, 3, 2],
    loop: false,
    volume: 0.5011872053146362,
    layers: [{ bank: 'sfx', streams: [120, 121, 122] }],
  },
  'dontstarve/birds/death_canary': {
    bank: 'together',
    streams: [768, 769],
    loop: false,
    volume: 0.018302060663700104,
  },
  // birds.lua BIRD_SOUNDS.takeoff / flyin (SGbird flyaway, glide) → sounddefs 2164+2179 (birds file_index 24, 31–34) and 503
  // (bird_flyinflap_1..4, birds file_index 20–23).
  'dontstarve/birds/takeoff_canary': {
    bank: 'birds',
    streams: [25],
    loop: false,
    volume: 0.02615170367062092,
    layers: [{ bank: 'birds', streams: [32, 33, 34, 35] }],
  },
  'dontstarve/birds/flyin': { bank: 'birds', streams: [21, 22, 23, 24], loop: false, volume: 0.010653688572347164 },
  // birds.lua health.murdersound → sounddef 168 (Impact_bloody_short_1..4, sfx file_index 415–418).
  'dontstarve/wilson/hit_animal': {
    bank: 'sfx',
    streams: [418, 419, 416, 417],
    loop: false,
    volume: 0.2818382978439331,
  },
  // bundle.lua OnWrapped / OnUnwrapped → dontstarve.fev common/together/packaged (together file_index 1456).
  'dontstarve/common/together/packaged': {
    bank: 'together',
    streams: [1457],
    loop: false,
    volume: 0.223872110247612,
    pitchOctaves: -0.1041666641831398,
  },
  // bundle.lua skin_wrap_sound of bundle_metal → skin_sfx.fev common/bundle_metal_wrap (skin_sfx file_index 15).
  'skin_sfx/common/bundle_metal_wrap': {
    bank: 'skin_sfx',
    streams: [16],
    loop: false,
    volume: 0.2426610141992569,
  },
  // furniture_tables.lua OnDecorGiven → wintersfeast2019.fev sounddef 18 (food_winters_feast_table_DST-001..006.wav).
  'wintersfeast2019/winters_feast/table/food': {
    bank: 'wintersfeast2019',
    streams: [86, 91, 87, 88, 89, 90],
    loop: false,
    volume: 0.2426610141992569,
  },
  // furniture_tables.lua OnBuilt → dontstarve.fev sounddef 1036 (repair_furniture_stone_1..3.wav, common file_index 244–246).
  'dontstarve/common/repair_stonefurniture': {
    bank: 'common',
    streams: [245, 246, 247],
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: -0.0625,
  },
  // SGwilson.lua bedroll → dontstarve.fev wilson/use_bedroll (sfx file_index 342).
  'dontstarve/wilson/use_bedroll': {
    bank: 'sfx',
    streams: [342],
    loop: false,
    volume: 0.1412537544965744,
  },
  // SGwilson.lua shave → dontstarve.fev sounddef 82 (sfx/wilson/Shave_1..6.wav) → wilson file_index 100–105.
  'dontstarve/wilson/shave_LP': {
    bank: 'wilson',
    streams: [101, 102, 103, 104, 105, 106],
    loop: true,
    volume: 0.3162277638912201,
    fadeOut: 0.2,
    spawn: { minSeconds: 0.4, maxSeconds: 0.52, maxSpawned: 1 },
  },
  // SGwilson.lua toolbroke → dontstarve.fev sounddef 65 (sfx/wilson/Tool_Break.wav) → wilson file_index 106.
  'dontstarve/wilson/use_break': { bank: 'wilson', streams: [107], loop: false, volume: 0.19952623546123505 },
  'dontstarve/wilson/use_pick_rock': { bank: 'wilson', streams: [137], loop: false, volume: 0.4466835856437683 },
  // rock_break_fx.lua → dontstarve.fev sounddef 84 → wilson file_index 24 (Stone_break.wav).
  'dontstarve/wilson/rock_break': { bank: 'wilson', streams: [25], loop: false, volume: 0.25118863582611084 },
  // icebox.lua fn and onbuilt → dontstarve.fev sounddefs 2327 (ice_box_running, common file_index 206) and 1317
  // (ice_box_craft, common file_index 179).
  'dontstarve/common/ice_box_LP': {
    bank: 'common',
    streams: [207],
    loop: true,
    volume: 0.05623413249850273,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/common/icebox_craft': {
    bank: 'common',
    streams: [180],
    loop: false,
    volume: 0.5623413324356079,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/common/icebox_open': { bank: 'sfx', streams: [380], loop: false, volume: 0.5623413324356079 },
  'dontstarve/common/icebox_close': { bank: 'sfx', streams: [379], loop: false, volume: 0.5623413324356079 },
  // icebox_coffin_bat_fx.lua → dontstarve.fev sounddef 3267 (bat_wingflap_1, 6-11, 2-5; bat file_index 25, 32-35, 26-31).
  'dontstarve/creatures/bat/flap': {
    bank: 'bat',
    streams: [26, 33, 34, 35, 36, 27, 28, 29, 30, 31, 32],
    loop: false,
    volume: 0.25118863582611084,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/wilson/chest_open': { bank: 'wilson', streams: [15], loop: false, volume: 0.3981071710586548 },
  'dontstarve/wilson/chest_close': { bank: 'wilson', streams: [14], loop: false, volume: 0.3981071710586548 },
  // SGwilson.lua attack / quicktele → dontstarve.fev sounddef 39 (attack_whoosh_weapon_1..4), sfx file_index 1257–1260.
  'dontstarve/wilson/attack_weapon': {
    bank: 'sfx',
    streams: [1258, 1259, 1260, 1261],
    loop: false,
    volume: 0.12661932408809662,
  },
  // SGwilson.lua attack, firestaff → dontstarve.fev sounddef 624 (firestaff_swing_1..4) → sfx file_index 1291–1294.
  'dontstarve/wilson/attack_firestaff': {
    bank: 'sfx',
    streams: [1292, 1293, 1294, 1295],
    loop: false,
    volume: 0.3162277638912201,
    fadeOut: 0.1,
  },
  // staff.lua onattack_red → sounddef 625 (fireball_explo.wav) → sfx file_index 1290.
  'dontstarve/wilson/fireball_explo': { bank: 'sfx', streams: [1291], loop: false, volume: 0.3162277638912201 },
  // SGwilson.lua attack punch / toolpunch → dontstarve.fev sounddef 441 → sfx file_index 1248–1251.
  'dontstarve/wilson/attack_whoosh': {
    bank: 'sfx',
    streams: [1249, 1250, 1251, 1252],
    loop: false,
    volume: 0.12302687764167786,
  },
  // SGwilson.lua attack, "shadow" weapons → sounddef 513 → sfx file_index 1252–1256.
  'dontstarve/wilson/attack_nightsword': {
    bank: 'sfx',
    streams: [1253, 1254, 1255, 1256, 1257],
    loop: false,
    volume: 0.43651583790779114,
  },
  'dontstarve/common/together/reskin_tool': {
    bank: 'sfx',
    streams: [829, 830, 831, 832, 833, 834],
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: 0.02083333395421505,
  },
  'terraria1/skins/terraprisma_summon': { bank: 'terraria1', streams: [238], loop: false, volume: 0.7079457640647888 },
  'terraria1/skins/spectrepaintbrush': {
    bank: 'terraria1',
    streams: [241, 242, 243],
    loop: false,
    volume: 0.2540972828865051,
  },
  // FEV spawn_vines group: three simultaneous idle layers + one-shot variants.
  'dontstarve/common/together/spawn_vines/spawnportal_idle': {
    bank: 'sfx',
    streams: [353],
    loop: true,
    layers: [
      { bank: 'sfx', streams: [354] },
      { bank: 'sfx', streams: [355] },
    ],
  },
  'dontstarve/common/together/spawn_vines/spawnportal_jacob': {
    bank: 'common',
    streams: [94, 95, 96],
    loop: false,
    volume: 0.10964781790971756,
    pitchOctaves: 0.0416666679084301,
  },
  'dontstarve/common/together/spawn_vines/spawnportal_spawning': {
    bank: 'common',
    streams: [102],
    loop: true,
    volume: 0.6309573650360107,
    pitchOctaves: -0.25,
  },
  'dontstarve/common/together/spawn_vines/spawnportal_shake': {
    bank: 'common',
    streams: [101],
    loop: false,
    volume: 0.3548133969306946,
  },
  'dontstarve/common/together/spawn_vines/spawnportal_open': {
    bank: 'common',
    streams: [97],
    loop: false,
    volume: 0.5011872053146362,
  },
  // SGwilson.lua book2 → dontstarve.fev sounddefs 1301 / 1280 / 902 (file_index + 1).
  'dontstarve/common/use_book_light': {
    bank: 'together',
    streams: [482, 483, 484, 485],
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/common/use_book_close': {
    bank: 'sfx',
    streams: [344, 345, 346, 347],
    loop: false,
    volume: 0.3162277638912201,
  },
  // SGwilson.lua play_flute → dontstarve.fev wilson/flute_LP → sounddef 88 → wilson ReedFlute_1..7 (file_index 93–99).
  // Sounddef 88 chooses a different note on each spawn, every 340–400 ms, with at most 5 at once.
  'dontstarve/wilson/flute_LP': {
    bank: 'wilson',
    streams: [94, 95, 96, 97, 98, 99, 100],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
    fadeOut: 0.4,
    spawn: { minSeconds: 0.34, maxSeconds: 0.4, maxSpawned: 5 },
  },
  'dontstarve/common/book_spell': { bank: 'common', streams: [148], loop: false, volume: 0.15848931670188904 },
  // books.lua layer_sound / book_fx.lua OnFail → wickerbottom_rework.fev sounddefs 17+23 / 16.
  'wickerbottom_rework/book_spells/silviculture': {
    bank: 'wickerbottom_rework',
    streams: [13],
    loop: false,
    volume: 0.5011872053146362,
    layers: [{ bank: 'wickerbottom_rework', streams: [20] }],
  },
  // books.lua layer_sound → wickerbottom_rework.fev sounddefs 13 / 19 (book_tentacles_DST-001, book_web_sparkle).
  'wickerbottom_rework/book_spells/tentacles': {
    bank: 'wickerbottom_rework',
    streams: [16],
    loop: false,
    volume: 0.5011872053146362,
    layers: [{ bank: 'wickerbottom_rework', streams: [20] }],
  },
  // fx.lua fx_book_rain → wickerbottom_rework.fev sounddefs 9 / 20 (file_index 9 / 10 → book_rain_DST, book_rain_sparkle).
  'wickerbottom_rework/book_spells/rain': {
    bank: 'wickerbottom_rework',
    streams: [10],
    loop: false,
    volume: 0.2426610141992569,
    layers: [{ bank: 'wickerbottom_rework', streams: [11] }],
  },
  // bookstation.lua onactivate → wickerbottom_rework.fev bookstation/craft → sounddef 25, file_index 20–22.
  'wickerbottom_rework/bookstation/craft': {
    bank: 'wickerbottom_rework',
    streams: [21, 22, 23],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  // bookstation.lua onbuilt → wickerbottom_rework.fev bookstation/place → sounddef 24 (bookstation_place_DST_v2, file_index 23).
  'wickerbottom_rework/bookstation/place': {
    bank: 'wickerbottom_rework',
    streams: [24],
    loop: false,
    volume: 0.5011872053146362,
  },
  // fx.lua fx_book_moon → wickerbottom_rework.fev book_spells/moon sounddefs 6 / 21 (file_index 7 / 8 → book_moon_DST, book_moon_sparkle).
  'wickerbottom_rework/book_spells/moon': {
    bank: 'wickerbottom_rework',
    streams: [8],
    loop: false,
    volume: 0.2426610141992569,
    layers: [{ bank: 'wickerbottom_rework', streams: [9] }],
  },
  'wickerbottom_rework/book_spells/fail': {
    bank: 'wickerbottom_rework',
    streams: [3],
    loop: false,
    volume: 0.3548133969306946,
  },
  // SGwilson.lua fishing states → dontstarve.fev sounddefs 232 / 235 / 236 / 233 / 234 / 349 (common file_index + 1).
  // fishingpole_strain is absent from every FEV, so the engine plays nothing for it.
  'dontstarve/common/fishingpole_cast': {
    bank: 'common',
    streams: [306, 307, 308],
    loop: false,
    volume: 0.3548133969306946,
  },
  'dontstarve/common/fishingpole_baitsplash': {
    bank: 'common',
    streams: [305],
    loop: false,
    volume: 0.3548133969306946,
  },
  'dontstarve/common/fishingpole_fishinwater': {
    bank: 'common',
    streams: [309, 310, 311],
    loop: false,
    volume: 0.3235936462879181,
    spawn: { minSeconds: 0.015, maxSeconds: 0.05, maxSpawned: 3 },
  },
  'dontstarve/common/fishingpole_fishcaught': {
    bank: 'common',
    streams: [312, 313, 314],
    loop: false,
    volume: 0.3548133969306946,
  },
  'dontstarve/common/fishingpole_fishland': {
    bank: 'common',
    streams: [315, 316, 317],
    loop: false,
    volume: 0.040738027542829514,
  },
  'dontstarve/common/fishingpole_lostrod': { bank: 'common', streams: [319], loop: false, volume: 0.3548133969306946 },
  // tentacle.lua Asset("SOUND", "sound/tentacle.fsb"), played by SGtentacle.lua → dontstarve.fev sounddefs 146, 89,
  // 165, 147, 167, 166, 1935 and 2745; file_index + 1. The splat is frog's landing and wilson's 1manband waveforms.
  'dontstarve/tentacle/tentacle_attack': {
    bank: 'tentacle',
    streams: [1, 2, 3, 4, 5],
    loop: false,
    volume: 0.7079457640647888,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/tentacle/tentacle_emerge': {
    bank: 'tentacle',
    streams: [6],
    loop: false,
    volume: 0.7079457640647888,
  },
  'dontstarve/tentacle/tentacle_emerge_VO': {
    bank: 'tentacle',
    streams: [9, 10, 11, 12],
    loop: false,
    volume: 0.5011872053146362,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/tentacle/tentacle_disappear': {
    bank: 'tentacle',
    streams: [7],
    loop: false,
    volume: 0.7079457640647888,
  },
  'dontstarve/tentacle/tentacle_death_VO': {
    bank: 'tentacle',
    streams: [13, 14, 15, 16],
    loop: false,
    volume: 0.5011872053146362,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/tentacle/tentacle_hurt_VO': {
    bank: 'tentacle',
    streams: [17, 18, 19, 20],
    loop: false,
    volume: 0.5011872053146362,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/tentacle/tentacle_rumble_LP': {
    bank: 'tentacle',
    streams: [8],
    loop: true,
    volume: 0.19952623546123505,
    fadeOut: 1,
  },
  'dontstarve/tentacle/tentacle_splat': {
    bank: 'frog',
    streams: [15, 18, 17, 16],
    loop: false,
    volume: 0.45185595750808716,
    pitchOctaves: -0.014583331532776356,
    fadeOut: 1,
    playMode: 'randomNoRepeat',
    layers: [{ bank: 'wilson', streams: [10, 11], playMode: 'randomNoRepeat' }],
  },
  // worldtiledefs.lua PlayFootstep: import-footstep-sounds.py.
  'dontstarve/movement/run_carpet': {
    bank: 'sfx',
    streams: [254, 255, 256, 257],
    loop: false,
    volume: 0.03548133745789528,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_carpet_large': {
    bank: 'sfx',
    streams: [254, 255, 256, 257],
    loop: false,
    volume: 0.03548133745789528,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_carpet_small': {
    bank: 'sfx',
    streams: [254, 255, 256, 257],
    loop: false,
    volume: 0.02818382903933525,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_cavesbridge': {
    bank: 'sfx',
    streams: [151, 152, 153, 154, 155, 147, 148, 149, 150],
    loop: false,
    volume: 0.223872110247612,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_cavesbridge_large': {
    bank: 'sfx',
    streams: [152, 153, 154, 155, 147, 148, 149, 150, 151],
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_cavesbridge_small': {
    bank: 'sfx',
    streams: [151, 152, 153, 154, 155, 147, 148, 149, 150],
    loop: false,
    volume: 0.3548133969306946,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_dirt': {
    bank: 'sfx',
    streams: [258, 259, 260, 261],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_dirt_large': {
    bank: 'sfx',
    streams: [258, 259, 260, 261],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_dirt_small': {
    bank: 'sfx',
    streams: [258, 259, 260, 261],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_grass': {
    bank: 'sfx',
    streams: [262, 263, 264, 265],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_grass_large': {
    bank: 'sfx',
    streams: [262, 263, 264, 265],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_grass_small': {
    bank: 'sfx',
    streams: [262, 263, 264, 265],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_horseshoes': {
    bank: 'sfx',
    streams: [300, 301, 302, 303, 304, 305, 299],
    loop: false,
    volume: 0.223872110247612,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_ice': {
    bank: 'sfx',
    streams: [266, 267, 268],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_ice_large': {
    bank: 'sfx',
    streams: [266, 267, 268],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_ice_small': {
    bank: 'sfx',
    streams: [266, 267, 268],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_iceslab': {
    bank: 'sfx',
    streams: [316, 317, 318, 319, 320, 321, 314, 315],
    loop: false,
    volume: 0.5623413324356079,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_iceslab_large': {
    bank: 'sfx',
    streams: [314, 315, 316, 317, 318, 319, 320, 321],
    loop: false,
    volume: 0.7943282127380371,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_iceslab_small': {
    bank: 'sfx',
    streams: [314, 315, 316, 317, 318, 319, 320, 321],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_marble': {
    bank: 'sfx',
    streams: [269, 270, 271, 272],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_marble_large': {
    bank: 'sfx',
    streams: [269, 270, 271, 272],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_marble_small': {
    bank: 'sfx',
    streams: [269, 270, 271, 272],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_marsh': {
    bank: 'sfx',
    streams: [1244, 1245, 1246, 1247, 1248],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_marsh_large': {
    bank: 'sfx',
    streams: [1244, 1245, 1246, 1247, 1248],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_marsh_small': {
    bank: 'sfx',
    streams: [1244, 1245, 1246, 1247, 1248],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_moss': {
    bank: 'sfx',
    streams: [273, 274, 275, 276],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_moss_large': {
    bank: 'sfx',
    streams: [273, 274, 275, 276],
    loop: false,
    volume: 0.11220184713602066,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_moss_small': {
    bank: 'sfx',
    streams: [273, 274, 275, 276],
    loop: false,
    volume: 0.07943282276391983,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_mud': {
    bank: 'sfx',
    streams: [277, 278, 279, 280],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_mud_large': {
    bank: 'sfx',
    streams: [277, 278, 279, 280],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_mud_small': {
    bank: 'sfx',
    streams: [277, 278, 279, 280],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_sand': {
    bank: 'sfx',
    streams: [258],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_sand_large': {
    bank: 'sfx',
    streams: [258],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_sand_small': {
    bank: 'sfx',
    streams: [258],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_snow': {
    bank: 'sfx',
    streams: [281, 282, 283],
    loop: false,
    volume: 0.11220184713602066,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_snow_large': {
    bank: 'sfx',
    streams: [281, 282, 283],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_snow_small': {
    bank: 'sfx',
    streams: [281, 282, 283],
    loop: false,
    volume: 0.07943282276391983,
    pitchOctaves: 0.375,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_tallgrass': {
    bank: 'sfx',
    streams: [284, 285, 286, 287],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_tallgrass_large': {
    bank: 'sfx',
    streams: [284, 285, 286, 287],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_tallgrass_small': {
    bank: 'sfx',
    streams: [284, 285, 286, 287],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_wagdock': {
    bank: 'sfx',
    streams: [784, 785, 786, 783, 340, 341, 338, 339],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_wagdock_large': {
    bank: 'sfx',
    streams: [784, 785, 786, 783, 340, 341, 338, 339],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_wagdock_small': {
    bank: 'sfx',
    streams: [789, 790, 787, 788, 340, 341, 338, 339],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_water': {
    bank: 'sfx',
    streams: [258],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_water_large': {
    bank: 'sfx',
    streams: [258],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_water_small': {
    bank: 'sfx',
    streams: [258],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_web': {
    bank: 'sfx',
    streams: [288, 289, 290],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_web_large': {
    bank: 'sfx',
    streams: [288, 289, 290],
    loop: false,
    volume: 0.11220184713602066,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_web_small': {
    bank: 'sfx',
    streams: [288, 289, 290],
    loop: false,
    volume: 0.07943282276391983,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_wood': {
    bank: 'sfx',
    streams: [291, 292, 293, 294],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_wood_large': {
    bank: 'sfx',
    streams: [291, 292, 293, 294],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_wood_small': {
    bank: 'sfx',
    streams: [291, 292, 293, 294],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_woods': {
    bank: 'sfx',
    streams: [295, 296, 297, 298],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_woods_large': {
    bank: 'sfx',
    streams: [295, 296, 297, 298],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_woods_small': {
    bank: 'sfx',
    streams: [295, 296, 297, 298],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_carpet': {
    bank: 'sfx',
    streams: [254, 255, 256, 257],
    loop: false,
    volume: 0.03548133745789528,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_carpet_large': {
    bank: 'sfx',
    streams: [254, 255, 256, 257],
    loop: false,
    volume: 0.03548133745789528,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_carpet_small': {
    bank: 'sfx',
    streams: [254, 255, 256, 257],
    loop: false,
    volume: 0.025118865072727203,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_cavesbridge': {
    bank: 'sfx',
    streams: [146, 153, 154, 155, 147, 148, 149, 150, 151, 152],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_cavesbridge_large': {
    bank: 'sfx',
    streams: [150, 151, 152, 153, 154, 155, 147, 148, 149],
    loop: false,
    volume: 0.15848931670188904,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_cavesbridge_small': {
    bank: 'sfx',
    streams: [150, 151, 152, 153, 154, 155, 147, 148, 149],
    loop: false,
    volume: 0.3548133969306946,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_dirt': {
    bank: 'sfx',
    streams: [258, 259, 260, 261],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_dirt_large': {
    bank: 'sfx',
    streams: [258, 259, 260, 261],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_dirt_small': {
    bank: 'sfx',
    streams: [258, 259, 260, 261],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_goop': {
    bank: 'sfx',
    streams: [288, 289, 290],
    loop: false,
    volume: 0.11220184713602066,
    pitchOctaves: -0.3541666567325592,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_grass': {
    bank: 'sfx',
    streams: [262, 263, 264, 265],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_grass_large': {
    bank: 'sfx',
    streams: [262, 263, 264, 265],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_grass_small': {
    bank: 'sfx',
    streams: [262, 263, 264, 265],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_ice': {
    bank: 'sfx',
    streams: [266, 267, 268],
    loop: false,
    volume: 0.10000000149011612,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_ice_large': {
    bank: 'sfx',
    streams: [266, 267, 268],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_ice_small': {
    bank: 'sfx',
    streams: [266, 267, 268],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_iceslab': {
    bank: 'sfx',
    streams: [314, 315, 316, 317, 318, 319, 320, 321],
    loop: false,
    volume: 0.5623413324356079,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_iceslab_large': {
    bank: 'sfx',
    streams: [315, 316, 317, 318, 319, 320, 321, 314],
    loop: false,
    volume: 0.7943282127380371,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_iceslab_small': {
    bank: 'sfx',
    streams: [320, 321, 314, 315, 316, 317, 318, 319],
    loop: false,
    volume: 0.223872110247612,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_marble': {
    bank: 'sfx',
    streams: [269, 270, 271, 272],
    loop: false,
    volume: 0.10000000149011612,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_marble_large': {
    bank: 'sfx',
    streams: [269, 270, 271, 272],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_marble_small': {
    bank: 'sfx',
    streams: [269, 270, 271, 272],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_marsh': {
    bank: 'sfx',
    streams: [1244, 1245, 1246, 1247, 1248],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_marsh_large': {
    bank: 'sfx',
    streams: [1244, 1245, 1246, 1247, 1248],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_marsh_small': {
    bank: 'sfx',
    streams: [1244, 1245, 1246, 1247, 1248],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_moss': {
    bank: 'sfx',
    streams: [273, 274, 275, 276],
    loop: false,
    volume: 0.08912509679794312,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_moss_large': {
    bank: 'sfx',
    streams: [273, 274, 275, 276],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_moss_small': {
    bank: 'sfx',
    streams: [273, 274, 275, 276],
    loop: false,
    volume: 0.05623413249850273,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_mud': {
    bank: 'sfx',
    streams: [277, 278, 279, 280],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_mud_large': {
    bank: 'sfx',
    streams: [277, 278, 279, 280],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_mud_small': {
    bank: 'sfx',
    streams: [277, 278, 279, 280],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_sand': {
    bank: 'sfx',
    streams: [258],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_sand_large': {
    bank: 'sfx',
    streams: [258],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_sand_small': {
    bank: 'sfx',
    streams: [258],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_snow': {
    bank: 'sfx',
    streams: [281, 282, 283],
    loop: false,
    volume: 0.07943282276391983,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_snow_large': {
    bank: 'sfx',
    streams: [281, 282, 283],
    loop: false,
    volume: 0.07943282276391983,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_snow_small': {
    bank: 'sfx',
    streams: [281, 282, 283],
    loop: false,
    volume: 0.05623413249850273,
    pitchOctaves: 0.375,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_tallgrass': {
    bank: 'sfx',
    streams: [284, 285, 286, 287],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_tallgrass_large': {
    bank: 'sfx',
    streams: [284, 285, 286, 287],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_tallgrass_small': {
    bank: 'sfx',
    streams: [284, 285, 286, 287],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_wagdock': {
    bank: 'sfx',
    streams: [786, 787, 788, 785, 339, 341, 338, 340],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_wagdock_large': {
    bank: 'sfx',
    streams: [786, 787, 788, 785, 339, 341, 338, 340],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_wagdock_small': {
    bank: 'sfx',
    streams: [784, 785, 786, 783, 340, 341, 338, 339],
    loop: false,
    volume: 0.08912509679794312,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_water': {
    bank: 'sfx',
    streams: [258],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_water_large': {
    bank: 'sfx',
    streams: [258],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_water_small': {
    bank: 'sfx',
    streams: [258],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_web': {
    bank: 'sfx',
    streams: [288, 289, 290],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_web_large': {
    bank: 'sfx',
    streams: [288, 289, 290],
    loop: false,
    volume: 0.11220184713602066,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_web_small': {
    bank: 'sfx',
    streams: [288, 289, 290],
    loop: false,
    volume: 0.07943282276391983,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_wood': {
    bank: 'sfx',
    streams: [291, 292, 293, 294],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_wood_large': {
    bank: 'sfx',
    streams: [291, 292, 293, 294],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_wood_small': {
    bank: 'sfx',
    streams: [291, 292, 293, 294],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_woods': {
    bank: 'sfx',
    streams: [295, 296, 297, 298],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_woods_large': {
    bank: 'sfx',
    streams: [295, 296, 297, 298],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_woods_small': {
    bank: 'sfx',
    streams: [295, 296, 297, 298],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  // combat.lua GetImpactSound: import-impact-sounds.py.
  'dontstarve/impacts/impact_clay_armour_dull': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_clay_armour_sharp': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_clay_object_dull': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_clay_object_sharp': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_clay_wall_dull': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_clay_wall_sharp': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_dreadstone_armour_dull': {
    bank: 'sfx',
    streams: [649, 651, 652, 650],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_dreadstone_armour_sharp': {
    bank: 'sfx',
    streams: [654, 655, 656, 653],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_lrg_dull': {
    bank: 'sfx',
    streams: [127, 124, 125, 126],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_lrg_sharp': {
    bank: 'sfx',
    streams: [418, 419, 416, 417],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_med_dull': {
    bank: 'sfx',
    streams: [124, 125, 126, 127],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_med_sharp': {
    bank: 'sfx',
    streams: [418, 419, 416, 417],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_sml_dull': {
    bank: 'sfx',
    streams: [124, 125, 126, 127],
    loop: false,
    volume: 0.18620871007442474,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_sml_sharp': {
    bank: 'sfx',
    streams: [418, 419, 416, 417],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_wet_dull': {
    bank: 'sfx',
    streams: [138, 139, 140, 141],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_wet_sharp': {
    bank: 'sfx',
    streams: [142, 143, 144, 145],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_forcefield_armour_dull': {
    bank: 'sfx',
    streams: [1312],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_forcefield_armour_sharp': {
    bank: 'sfx',
    streams: [1312],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_fur_armour_dull': {
    bank: 'sfx',
    streams: [1302, 1303, 1304],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_fur_armour_sharp': {
    bank: 'sfx',
    streams: [1302, 1303, 1304],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_ghost_med_dull': {
    bank: 'sanity',
    streams: [187, 188],
    loop: false,
    volume: 0.1496235728263855,
    pitchOctaves: 0.25,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_ghost_med_sharp': {
    bank: 'sanity',
    streams: [187, 188],
    loop: false,
    volume: 0.1496235728263855,
    pitchOctaves: 0.25,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_hive_lrg_dull': {
    bank: 'sfx',
    streams: [10, 11, 12],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_hive_lrg_sharp': {
    bank: 'bee',
    streams: [25, 26, 27],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_hive_med_dull': {
    bank: 'sfx',
    streams: [10, 11, 12],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_hive_med_sharp': {
    bank: 'bee',
    streams: [25, 26, 27],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_insect_lrg_dull': {
    bank: 'sfx',
    streams: [13, 14, 15, 16],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_insect_lrg_sharp': {
    bank: 'sfx',
    streams: [17, 18, 19, 20],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_insect_med_dull': {
    bank: 'sfx',
    streams: [13, 14, 15, 16],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_insect_med_sharp': {
    bank: 'sfx',
    streams: [17, 18, 19, 20],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_insect_sml_dull': {
    bank: 'sfx',
    streams: [13, 14, 15, 16],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_insect_sml_sharp': {
    bank: 'sfx',
    streams: [17, 18, 19, 20],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_lunarplant_armour_dull': {
    bank: 'sfx',
    streams: [775, 776, 777, 774],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_lunarplant_armour_sharp': {
    bank: 'sfx',
    streams: [778, 779, 780, 781],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_marble_armour_dull': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_marble_armour_sharp': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_marble_wall_dull': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_marble_wall_sharp': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_mech_lrg_dull': {
    bank: 'sfx',
    streams: [128, 129, 130],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.1875,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_mech_lrg_sharp': {
    bank: 'sfx',
    streams: [131, 132, 133],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.1875,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_mech_med_dull': {
    bank: 'sfx',
    streams: [128, 129, 130],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.0208333320915699,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_mech_med_sharp': {
    bank: 'sfx',
    streams: [131, 132, 133],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.0208333320915699,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_metal_armour_dull': {
    bank: 'sfx',
    streams: [128, 129, 130],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_metal_armour_sharp': {
    bank: 'sfx',
    streams: [131, 132, 133],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_mound_lrg_dull': {
    bank: 'sfx',
    streams: [10, 11, 12],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_mound_lrg_sharp': {
    bank: 'sfx',
    streams: [10, 11, 12],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_sanity_armour_dull': {
    bank: 'common',
    streams: [347, 348, 349, 350, 351],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_sanity_armour_sharp': {
    bank: 'common',
    streams: [347, 348, 349, 350, 351],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_shadow_med_dull': {
    bank: 'sanity',
    streams: [187, 188],
    loop: false,
    volume: 0.33113113045692444,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_shadow_med_sharp': {
    bank: 'sanity',
    streams: [187, 188],
    loop: false,
    volume: 0.33113113045692444,
    fadeOut: 0.2,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_shadowcloth_armour_dull': {
    bank: 'sfx',
    streams: [936, 937, 938, 939],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_shadowcloth_armour_sharp': {
    bank: 'sfx',
    streams: [942, 943, 940, 941],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_shell_armour_dull': {
    bank: 'sfx',
    streams: [134, 135, 136, 137],
    loop: false,
    volume: 0.4168693721294403,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_shell_armour_sharp': {
    bank: 'sfx',
    streams: [134, 135, 136, 137],
    loop: false,
    volume: 0.4168693721294403,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_shell_med_dull': {
    bank: 'sfx',
    streams: [134, 135, 136, 137],
    loop: false,
    volume: 0.4168693721294403,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_shell_med_sharp': {
    bank: 'sfx',
    streams: [134, 135, 136, 137],
    loop: false,
    volume: 0.4168693721294403,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_armour_dull': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_armour_sharp': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_lrg_dull': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.1041666641831398,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_lrg_sharp': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.1041666641831398,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_med_dull': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_med_sharp': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_object_dull': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_object_sharp': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_sml_dull': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.0833333358168602,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_sml_sharp': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.0833333358168602,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_wall_dull': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_wall_sharp': {
    bank: 'sfx',
    streams: [1299, 1300, 1301],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_straw_armour_dull': {
    bank: 'sfx',
    streams: [1302, 1303, 1304],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_straw_armour_sharp': {
    bank: 'sfx',
    streams: [1302, 1303, 1304],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_straw_wall_dull': {
    bank: 'sfx',
    streams: [1302, 1303, 1304],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_straw_wall_sharp': {
    bank: 'sfx',
    streams: [1302, 1303, 1304],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_tree_lrg_dull': {
    bank: 'sfx',
    streams: [1306, 1307, 1308],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_tree_lrg_sharp': {
    bank: 'sfx',
    streams: [1306, 1307, 1308],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_tree_med_dull': {
    bank: 'sfx',
    streams: [1306, 1307, 1308],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_tree_med_sharp': {
    bank: 'sfx',
    streams: [1306, 1307, 1308],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_vegetable_med_dull': {
    bank: 'sfx',
    streams: [385],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.0833333358168602,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_vegetable_med_sharp': {
    bank: 'sfx',
    streams: [385],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.0833333358168602,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_vegetable_sml_dull': {
    bank: 'sfx',
    streams: [385],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_vegetable_sml_sharp': {
    bank: 'sfx',
    streams: [385],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_wood_armour_dull': {
    bank: 'sfx',
    streams: [1306, 1307, 1308],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_wood_armour_sharp': {
    bank: 'sfx',
    streams: [1306, 1307, 1308],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_wood_wall_dull': {
    bank: 'sfx',
    streams: [1306, 1307, 1308],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_wood_wall_sharp': {
    bank: 'sfx',
    streams: [1306, 1307, 1308],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  // mandrake_inactive.lua, mandrake_active.lua and SGMandrake.lua: dontstarve.fev creatures/mandrake, verified by
  // import-mandrake-sounds.py. plant, pop and pullout use FEV play mode 4, which fev-events.py leaves unverified, so
  // they pick a stream at random.
  'dontstarve/creatures/mandrake/death': {
    bank: 'mandrake',
    streams: [1, 2, 3],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/mandrake/footstep': {
    bank: 'mandrake',
    streams: [37, 38, 39, 40],
    loop: false,
    volume: 0.17782793939113617,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/mandrake/hit': {
    bank: 'mandrake',
    streams: [8, 9, 10, 11, 12, 13, 14, 15],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/mandrake/plant': {
    bank: 'mandrake',
    streams: [16, 17, 18, 19],
    loop: false,
    volume: 0.2818382978439331,
  },
  'dontstarve/creatures/mandrake/plant_dirt': {
    bank: 'mandrake',
    streams: [20],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/creatures/mandrake/pop': {
    bank: 'wilson',
    streams: [80],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
  },
  'dontstarve/creatures/mandrake/pullout': {
    bank: 'mandrake',
    streams: [21, 22, 23],
    loop: false,
    volume: 0.19952623546123505,
  },
  'dontstarve/creatures/mandrake/walk': {
    bank: 'mandrake',
    streams: [4, 6, 24, 33, 34, 35, 36, 25, 26, 27, 28, 29, 30, 31, 32],
    loop: false,
    volume: 0.17782793939113617,
    playMode: 'randomNoRepeat',
  },
  // wanda.lua, SGwilson.lua and pocketwatch*.lua: Wanda, her ageing and her watches (wanda1.fev, wanda2.fev).
  'wanda1/wanda/portal_entrance_pre': { bank: 'wanda1', streams: [2], loop: false, volume: 0.2426610141992569 },
  'wanda1/wanda/portal_entrance_pst': { bank: 'wanda1', streams: [3], loop: false, volume: 0.2426610141992569 },
  'wanda1/wanda/portal_exit_pre': { bank: 'wanda1', streams: [4], loop: false, volume: 0.2426610141992569 },
  'wanda1/wanda/portal_exit_pst': { bank: 'wanda1', streams: [5], loop: false, volume: 0.2426610141992569 },
  'wanda1/wanda/rewindtime_rebirth': { bank: 'wanda1', streams: [6], loop: false, volume: 0.3162277638912201 },
  'wanda2/characters/wanda/older_transition': {
    bank: 'wanda2',
    streams: [67, 66],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4027170240879059,
  },
  'wanda2/characters/wanda/younger_transition': {
    bank: 'wanda2',
    streams: [169, 170],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4027170240879059,
  },
  'wanda2/characters/wanda/hurt': {
    bank: 'wanda2',
    streams: [29, 30, 31],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
  },
  'wanda2/characters/wanda/death_voice': {
    bank: 'wanda2',
    streams: [21, 22],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2426610141992569,
    layers: [{ bank: 'wanda2', streams: [197] }],
  },
  'wanda2/characters/wanda/watch/heal': {
    bank: 'wanda2',
    streams: [25, 28, 27, 26],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6839116215705872,
  },
  'wanda2/characters/wanda/watch/MarkPosition': {
    bank: 'wanda2',
    streams: [168, 165, 166, 167],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6493816375732422,
    fadeOut: 0.8,
  },
  'wanda2/characters/wanda/watch/pocketwatch_parts/idle2': {
    bank: 'wanda2',
    streams: [94, 97, 96, 95],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2426610141992569,
    fadeOut: 0.8,
  },
  'wanda2/characters/wanda/watch/recall': {
    bank: 'wanda2',
    streams: [72, 69, 70, 71, 68],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5888436436653137,
  },
  'wanda2/characters/wanda/watch/warp': {
    bank: 'wanda2',
    streams: [37, 32, 38, 39, 33, 34, 35, 36],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.1412537544965744,
  },
  'wanda2/characters/wanda/watch/weapon/attack': {
    bank: 'wanda2',
    streams: [10, 13, 11, 12],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3630780577659607,
    pitchOctaves: -0.0416666679084301,
  },
  'wanda2/characters/wanda/watch/weapon/pre': {
    bank: 'wanda2',
    streams: [75, 74, 76, 77, 73],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3935500681400299,
  },
  'wanda2/characters/wanda/watch/weapon/pre_shadow': {
    bank: 'wanda2',
    streams: [81, 82, 79, 80, 78],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3935500681400299,
  },
  'wanda2/characters/wanda/watch/weapon/pst': {
    bank: 'wanda2',
    streams: [85, 84, 86, 87, 83],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3467368483543396,
  },
  'wanda2/characters/wanda/watch/weapon/pst_shadow': {
    bank: 'wanda2',
    streams: [92, 91, 88, 89, 90],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3467368483543396,
  },
  'wanda2/characters/wanda/watch/weapon/shadow_attack': {
    bank: 'wanda2',
    streams: [16, 15, 17, 18, 14],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: -0.125,
    layers: [{ bank: 'wanda2', streams: [6] }],
  },
  'dontstarve/common/telebase_gemplace': { bank: 'common', streams: [275], loop: false, volume: 0.3162277638912201 },
  'wanda2/characters/wanda/talk_LP': {
    bank: 'wanda2',
    streams: [
      133, 132, 131, 130, 129, 128, 127, 126, 125, 124, 123, 122, 121, 120, 119, 118, 117, 116, 115, 114, 113, 112, 111,
      110, 109, 108,
    ],
    loop: false,
    volume: 0.2540972828865051,
    fadeOut: 0.5,
    spawn: { minSeconds: 0.042, maxSeconds: 0.07, maxSpawned: 1 },
  },
  'wanda2/characters/wanda/talk_old_LP': {
    bank: 'wanda2',
    streams: [65, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64],
    loop: false,
    volume: 0.2540972828865051,
    fadeOut: 0.5,
    spawn: { minSeconds: 0.042, maxSeconds: 0.07, maxSpawned: 1 },
  },
  'wanda2/characters/wanda/talk_young_LP': {
    bank: 'wanda2',
    streams: [
      171, 172, 173, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 193,
      194, 195, 196,
    ],
    loop: false,
    volume: 0.2540972828865051,
    fadeOut: 0.5,
    spawn: { minSeconds: 0.042, maxSeconds: 0.07, maxSpawned: 1 },
  },
  'wanda2/characters/wanda/watch/portal_LP': {
    bank: 'wanda2',
    streams: [160],
    loop: true,
    volume: 0.2426610141992569,
    fadeOut: 1.5,
    layers: [
      {
        bank: 'wanda2',
        streams: [162, 163, 161],
        playMode: 'randomNoRepeat',
        spawn: { minSeconds: 0.001, maxSeconds: 0.001, maxSpawned: 1 },
      },
      { bank: 'wanda2', streams: [164] },
    ],
  },
  'wanda2/characters/wanda/watch/pocketwatch_parts/idle1_LP': {
    bank: 'wanda2',
    streams: [93],
    loop: true,
    volume: 0.2426610141992569,
    fadeOut: 0.8,
  },
  'dontstarve/wilson/hungry': { bank: 'wilson', streams: [81, 82, 83], loop: false, volume: 0.223872110247612 },
  // fx.lua sounds (import-fx-sounds.py).
  'moonstorm/characters/wagstaff/thumper/steam': {
    bank: 'moonstorm',
    streams: [594, 591, 592, 593, 588, 589, 590],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.31260794401168823,
  },
  'moonstorm/creatures/mutated_robin/bile_shoot_splash': {
    bank: 'moonstorm',
    streams: [286, 288, 287],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
  },
  'dontstarve/frog/splash': { bank: 'common', streams: [305], loop: false, volume: 0.2818382978439331 },
  'dontstarve/creatures/pengull/splash': {
    bank: 'common',
    streams: [312, 313, 314],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: -0.02500000037252903,
  },
  'dontstarve/maxwell/shadowmax_despawn': {
    bank: 'maxwell',
    streams: [94],
    loop: false,
    volume: 0.7079457640647888,
    pitchOctaves: 0.125,
  },
  'dontstarve/common/spawn/spawnportal_spawnplayer': {
    bank: 'common',
    streams: [48],
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve_DLC001/common/firesupressor_impact': {
    bank: 'stuff',
    streams: [39],
    loop: false,
    volume: 0.1412537544965744,
  },
  'dontstarve/creatures/deerclops/ice_small': {
    bank: 'deerclops',
    streams: [23, 24, 25, 26],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve_DLC001/common/shocked': {
    bank: 'lightninggoat',
    streams: [46, 47, 48],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
    pitchOctaves: -0.0833333358168602,
  },
  'dontstarve_DLC001/creatures/bearger/dustpoof': {
    bank: 'bearger',
    streams: [17, 18, 19, 16],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.223872110247612,
  },
  'dontstarve_DLC001/creatures/bearger/swhoosh': {
    bank: 'bearger',
    streams: [33, 34, 35, 36],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'meta2/woodie/ground_fx': {
    bank: 'meta2',
    streams: [1, 3, 4, 5, 6, 7, 8, 2],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6309573650360107,
    pitchOctaves: 0.0833333358168602,
    fadeOut: 0.1,
  },
  'dontstarve/common/lava_arena/portal_player': {
    bank: 'lava_arena',
    streams: [591, 592, 593],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7943282127380371,
    pitchOctaves: 0.1041666641831398,
  },
  'dontstarve/common/revive': {
    bank: 'lava_arena',
    streams: [586],
    loop: false,
    volume: 0.5922430753707886,
    pitchOctaves: 0.02083333395421505,
  },
  'dontstarve_DLC001/characters/wathgrithr/valhalla': {
    bank: 'wathgrithr',
    streams: [3, 4, 5, 6, 7],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.08912509679794312,
  },
  'dontstarve/characters/wendy/small_ghost/wisp': {
    bank: 'sfx',
    streams: [1217, 1221, 1220, 1219, 1218],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.04365158453583717,
  },
  'dontstarve/characters/wendy/abigail/buff/gen': {
    bank: 'sfx',
    streams: [1185, 1190],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25118863582611084,
    layers: [{ bank: 'sfx', streams: [1222, 1227, 1226, 1225, 1223, 1224], playMode: 'randomNoRepeat' }],
  },
  'dontstarve/characters/wendy/abigail/buff/shield': {
    bank: 'sfx',
    streams: [1186, 1191],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25118863582611084,
    layers: [{ bank: 'sfx', streams: [1222, 1227, 1226, 1225, 1223, 1224], playMode: 'randomNoRepeat' }],
  },
  'dontstarve/characters/wendy/abigail/buff/attack': {
    bank: 'sfx',
    streams: [1187, 1192],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25118863582611084,
    layers: [{ bank: 'sfx', streams: [1222, 1227, 1226, 1225, 1223, 1224], playMode: 'randomNoRepeat' }],
  },
  'dontstarve/characters/wendy/abigail/buff/speed': {
    bank: 'sfx',
    streams: [1188, 1193],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25118863582611084,
    layers: [{ bank: 'sfx', streams: [1222, 1227, 1226, 1225, 1223, 1224], playMode: 'randomNoRepeat' }],
  },
  'dontstarve/characters/wendy/abigail/buff/retaliation': {
    bank: 'sfx',
    streams: [1189, 1194],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25118863582611084,
    layers: [{ bank: 'sfx', streams: [1222, 1227, 1226, 1225, 1223, 1224], playMode: 'randomNoRepeat' }],
  },
  'meta5/abigail/abigail_shadow_buff': {
    bank: 'meta5',
    streams: [216],
    loop: false,
    layers: [{ bank: 'meta5', streams: [320] }],
  },
  'meta5/abigail/abigail_lunar_buff': { bank: 'meta5', streams: [214], loop: false, volume: 0.7079457640647888 },
  'dontstarve/common/flies_appear': {
    bank: 'common',
    streams: [68, 69, 70, 71, 72, 73, 74],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25118863582611084,
    fadeOut: 2,
  },
  'dontstarve/common/together/diseased/small': {
    bank: 'together',
    streams: [814, 816, 817, 818, 819, 820, 821, 822, 823, 815],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3388441503047943,
    fadeOut: 2,
    layers: [
      { bank: 'together', streams: [824, 825, 826, 827, 828, 829, 830], playMode: 'randomNoRepeat' },
      { bank: 'deerclops', streams: [36, 37, 38], playMode: 'randomNoRepeat' },
    ],
  },
  'dontstarve/common/together/diseased/big': {
    bank: 'together',
    streams: [814, 816, 817, 818, 819, 820, 821, 822, 823, 815],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3388441503047943,
    fadeOut: 2,
    layers: [
      { bank: 'common', streams: [187] },
      { bank: 'together', streams: [824, 825, 826, 827, 828, 829, 830], playMode: 'randomNoRepeat' },
      { bank: 'deerclops', streams: [36, 37, 38], playMode: 'randomNoRepeat' },
    ],
  },
  'dontstarve/creatures/together/antlion/sfx/sand_to_glass': {
    bank: 'deerclops',
    streams: [20, 21, 22],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3002617359161377,
    pitchOctaves: 0.1666666716337204,
    layers: [
      { bank: 'deerclops', streams: [36, 37, 38], playMode: 'randomNoRepeat' },
      { bank: 'together', streams: [1183, 1184, 1185, 1186, 1187, 1188, 1189], playMode: 'randomNoRepeat' },
    ],
  },
  'dontstarve/common/dust_blowaway': {
    bank: 'common',
    streams: [194, 195, 196, 197],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.07943282276391983,
  },
  'dontstarve/common/together/infection_burst': {
    bank: 'together',
    streams: [1495, 1496, 1497, 1498, 1494],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
    fadeOut: 0.5,
    layers: [{ bank: 'wilson', streams: [10, 11], playMode: 'randomNoRepeat' }],
  },
  'dontstarve/quagmire/common/portal/spawn': {
    bank: 'quagmire',
    streams: [242, 244, 243],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5011872053146362,
  },
  'dontstarve/quagmire/common/cooking/salt_shake': {
    bank: 'quagmire',
    streams: [304, 315, 305, 306, 307, 308, 309, 310, 311, 312, 313, 314],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
    layers: [
      {
        bank: 'quagmire',
        streams: [305, 304, 306, 307, 308, 309, 310, 311, 312, 313, 314, 315],
        playMode: 'randomNoRepeat',
      },
    ],
  },
  'turnoftides/common/together/water/splash/small': {
    bank: 'turnoftides',
    streams: [279, 293, 280, 281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/creatures/monkey/poopsplat': {
    bank: 'monkey',
    streams: [100, 101, 102],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2818382978439331,
  },
  'dangerous_sea/creatures/water_plant/burr_burst': {
    bank: 'dangerous_sea',
    streams: [104, 105, 106, 107, 108],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7328245043754578,
    pitchOctaves: 0.1041666641831398,
    layers: [
      { bank: 'dangerous_sea', streams: [111, 112, 113, 114, 115, 116], playMode: 'randomNoRepeat' },
      { bank: 'dangerous_sea', streams: [26, 27, 28, 29, 30], playMode: 'randomNoRepeat' },
    ],
  },
  'dangerous_sea/creatures/water_plant/grow': {
    bank: 'dangerous_sea',
    streams: [117, 118],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.13182567059993744,
    layers: [
      { bank: 'dangerous_sea', streams: [119, 120, 121, 122, 123], playMode: 'randomNoRepeat' },
      { bank: 'dangerous_sea', streams: [26, 27, 28, 29, 30], playMode: 'randomNoRepeat' },
      { bank: 'dangerous_sea', streams: [109, 110], playMode: 'randomNoRepeat' },
    ],
  },
  'summerevent/cannon/fire1': {
    bank: 'summerevent',
    streams: [157, 163, 158, 159, 160, 161, 162],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4731512665748596,
    layers: [
      { bank: 'summerevent', streams: [55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66], playMode: 'randomNoRepeat' },
    ],
  },
  'summerevent/cannon/fire2': {
    bank: 'summerevent',
    streams: [67, 68],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4731512665748596,
    layers: [
      { bank: 'summerevent', streams: [55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66], playMode: 'randomNoRepeat' },
      { bank: 'summerevent', streams: [72, 76, 73, 74, 75], playMode: 'randomNoRepeat' },
    ],
  },
  'summerevent/cannon/fire3': {
    bank: 'summerevent',
    streams: [55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4731512665748596,
    layers: [{ bank: 'summerevent', streams: [69, 71, 70], playMode: 'randomNoRepeat' }],
  },
  'turnoftides/common/together/moon_glass/mine': {
    bank: 'turnoftides',
    streams: [697],
    loop: false,
    volume: 0.5308844447135925,
    layers: [
      { bank: 'turnoftides', streams: [698, 700, 699], playMode: 'randomNoRepeat' },
      { bank: 'turnoftides', streams: [698, 700, 699], playMode: 'randomNoRepeat' },
      { bank: 'turnoftides', streams: [1047] },
    ],
  },
  'wanda2/characters/wanda/watch/weapon/shadow_hit_old': {
    bank: 'wanda2',
    streams: [98, 105, 99, 100, 101, 102, 103, 104],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.486967533826828,
    layers: [
      { bank: 'wanda2', streams: [7] },
      { bank: 'wanda2', streams: [6] },
    ],
  },
  'wanda2/characters/wanda/watch/weapon/nightmare_FX': {
    bank: 'wanda2',
    streams: [3, 4, 5],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5655877590179443,
    pitchOctaves: 0.1666666716337204,
  },
  'wanda2/characters/wanda/watch/weapon/shadow_hit': {
    bank: 'wanda2',
    streams: [98, 105, 99, 100, 101, 102, 103, 104],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.60953688621521,
    pitchOctaves: 0.2083333283662796,
    layers: [{ bank: 'wanda2', streams: [6] }],
  },
  'waterlogged1/common/use_figjam': {
    bank: 'waterlogged1',
    streams: [1, 2, 3, 4],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2426610141992569,
    pitchOctaves: -0.125,
  },
  'ancientguardian_rework/minotaur2/blood_splurt_small': {
    bank: 'ancientguardian_rework',
    streams: [3, 4, 5, 6, 7, 8],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.15848931670188904,
    pitchOctaves: 0.0833333358168602,
  },
  'monkeyisland/wonkycurse/curse_fx': {
    bank: 'monkeyisland',
    streams: [99, 100, 101, 102],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2426610141992569,
  },
  'meta4/mortars/cannonball_hit': {
    bank: 'meta4',
    streams: [202, 204, 205, 201, 203],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
  },
  'meta4/mortars/cannonball_hit_wood': {
    bank: 'meta4',
    streams: [202, 204, 205, 201, 203],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
  },
  'meta4/mortars/cannonball_hit_ice': {
    bank: 'meta4',
    streams: [202, 204, 205, 201, 203],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
  },
  // ocean_trawler.lua onopen / onclose and SGoceantrawler.lua.
  'monkeyisland/trawlingpole/open': {
    bank: 'monkeyisland',
    streams: [224, 225, 226],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  'monkeyisland/trawlingpole/close': {
    bank: 'monkeyisland',
    streams: [220, 219, 218],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  'monkeyisland/trawlingpole/place': {
    bank: 'monkeyisland',
    streams: [227, 228, 229],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  'monkeyisland/trawlingpole/hit': {
    bank: 'monkeyisland',
    streams: [233, 234, 235, 236],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  'monkeyisland/trawlingpole/lower': {
    bank: 'monkeyisland',
    streams: [221, 222, 223],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  'monkeyisland/trawlingpole/raise': {
    bank: 'monkeyisland',
    streams: [230, 231, 232],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  'monkeyisland/trawlingpole/shake': {
    bank: 'monkeyisland',
    streams: [233, 234, 235, 236],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  'monkeyisland/trawlingpole/overload': {
    bank: 'monkeyisland',
    streams: [215, 216, 217],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6309573650360107,
  },
  'monkeyisland/dock/break': {
    bank: 'monkeyisland',
    streams: [103, 104, 105],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7943282127380371,
    layers: [
      { bank: 'monkeyisland', streams: [365, 366, 367, 368, 369, 370], playMode: 'randomNoRepeat' },
      { bank: 'monkeyisland', streams: [341, 342, 343, 344], playMode: 'randomNoRepeat' },
    ],
  },
  'wickerbottom_rework/book_spells/researchstation': {
    bank: 'wickerbottom_rework',
    streams: [12],
    loop: false,
    volume: 0.2426610141992569,
    layers: [{ bank: 'wickerbottom_rework', streams: [20] }],
  },
  'wickerbottom_rework/book_spells/temp': {
    bank: 'wickerbottom_rework',
    streams: [15],
    loop: false,
    volume: 0.2426610141992569,
    layers: [{ bank: 'wickerbottom_rework', streams: [20] }],
  },
  'wickerbottom_rework/book_spells/bees': {
    bank: 'wickerbottom_rework',
    streams: [1],
    loop: false,
    volume: 0.2426610141992569,
    layers: [{ bank: 'wickerbottom_rework', streams: [11] }],
  },
  'wickerbottom_rework/book_spells/fire': {
    bank: 'wickerbottom_rework',
    streams: [4],
    loop: false,
    volume: 0.2426610141992569,
    layers: [{ bank: 'wickerbottom_rework', streams: [20] }],
  },
  'wickerbottom_rework/book_spells/light': {
    bank: 'wickerbottom_rework',
    streams: [6],
    loop: false,
    volume: 0.2426610141992569,
    layers: [{ bank: 'wickerbottom_rework', streams: [20] }],
  },
  'wickerbottom_rework/book_spells/light_upgrade': {
    bank: 'wickerbottom_rework',
    streams: [7],
    loop: false,
    volume: 0.2426610141992569,
    layers: [{ bank: 'wickerbottom_rework', streams: [20] }],
  },
  'wickerbottom_rework/book_spells/birds': {
    bank: 'wickerbottom_rework',
    streams: [2],
    loop: false,
    volume: 0.25118863582611084,
    layers: [{ bank: 'wickerbottom_rework', streams: [9] }],
  },
  'wickerbottom_rework/book_spells/sleep': {
    bank: 'wickerbottom_rework',
    streams: [14],
    loop: false,
    volume: 0.25118863582611084,
    layers: [{ bank: 'wickerbottom_rework', streams: [9] }],
  },
  'wickerbottom_rework/book_spells/fish': {
    bank: 'wickerbottom_rework',
    streams: [5],
    loop: false,
    volume: 0.2426610141992569,
    layers: [{ bank: 'wickerbottom_rework', streams: [9] }],
  },
  'wickerbottom_rework/fence_rotator/use': {
    bank: 'wickerbottom_rework',
    streams: [25, 26],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: 0.0416666679084301,
  },
  'meta4/turfraiser_helm/raise_turf': {
    bank: 'meta4',
    streams: [321, 317, 318, 319, 320, 314, 315, 316],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5011872053146362,
  },
  'lunarhail_event/gestalt/moonshard_smoke_pull': {
    bank: 'lunarhail_event',
    streams: [130, 131, 132],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6309573650360107,
    layers: [{ bank: 'lunarhail_event', streams: [126, 125], playMode: 'randomNoRepeat' }],
  },
  'rifts/lunarthrall_bomb/throw': {
    bank: 'rifts',
    streams: [84, 85, 86],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7943282127380371,
  },
  'rifts/lunarthrall_bomb/explode': {
    bank: 'rifts',
    streams: [81, 82, 83],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7943282127380371,
    layers: [{ bank: 'rifts', streams: [18, 19, 20], playMode: 'randomNoRepeat' }],
  },
  // SGlunarthrall_plant_vine.lua → rifts.fev lunarthrall.
  'rifts/lunarthrall/vine_breach': {
    bank: 'rifts',
    streams: [17],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
  },
  'rifts/lunarthrall/vine_attack': {
    bank: 'rifts',
    streams: [21, 22, 23, 24, 25],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3548133969306946,
    layers: [{ bank: 'rifts', streams: [12, 13, 14, 15, 16], playMode: 'randomNoRepeat' }],
  },
  'rifts/lunarthrall/vine_death': {
    bank: 'rifts',
    streams: [136, 137, 138],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3548133969306946,
    pitchOctaves: 0.125,
  },
  'rifts/lunarthrall/vine_spawn': {
    bank: 'rifts',
    streams: [142, 146, 147, 143, 144, 145],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
    fadeOut: 0,
  },
  'rifts/lunarthrall/vine_retract': {
    bank: 'rifts',
    streams: [4, 5, 6],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.0625,
    layers: [
      { bank: 'rifts', streams: [7, 8, 9, 10, 11], playMode: 'randomNoRepeat' },
      { bank: 'rifts', streams: [142, 146, 147, 143, 144, 145], playMode: 'randomNoRepeat' },
    ],
  },
  // SGlunarthrall_plant.lua → rifts.fev lunarthrall.
  'rifts/lunarthrall/spawn': {
    bank: 'rifts',
    streams: [126, 127, 128],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6309573650360107,
  },
  'rifts/lunarthrall/hit': {
    bank: 'rifts',
    streams: [119, 121, 122, 120],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
  },
  'rifts/lunarthrall/attack': {
    bank: 'rifts',
    streams: [113, 114, 115],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6309573650360107,
  },
  'rifts/lunarthrall/death': {
    bank: 'rifts',
    streams: [116, 117, 118],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  'rifts/lunarthrall/tired_pre': {
    bank: 'rifts',
    streams: [132, 133, 134, 135],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6309573650360107,
  },
  'rifts/lunarthrall/rustle_wakeup_LP': {
    bank: 'rifts',
    streams: [123, 124, 125],
    playMode: 'randomNoRepeat',
    loop: true,
    volume: 0.5623413324356079,
    fadeOut: 0.1,
  },
  'rifts/fx/planar_resist_fx': {
    bank: 'rifts',
    streams: [153, 154, 155, 156],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: 0.0833333358168602,
  },
  'meta2/wormwood/animation_dropdown': {
    bank: 'meta2',
    streams: [56, 57, 58],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
  },
  // pumpkin_bomb.lua
  'hallowednights2025/pumpkin/throw': {
    bank: 'hallowednights2025',
    streams: [10, 11],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7079457640647888,
  },
  'terraria1/mini_eyeofterror/egg_crack': {
    bank: 'terraria1',
    streams: [119, 120, 121],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3548133969306946,
    layers: [{ bank: 'terraria1', streams: [68, 69, 70, 71, 72], playMode: 'randomNoRepeat' }],
  },
  // flamethrower_fx.lua
  'rifts3/mutated_varg/blast_lp': {
    bank: 'rifts3',
    streams: [148, 147, 146],
    playMode: 'randomNoRepeat',
    loop: true,
    volume: 1,
    fadeIn: 0.1,
    fadeOut: 0.1,
  },
  'rifts3/mutated_varg/blast_pst': {
    bank: 'rifts3',
    streams: [155, 156, 157],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
  },
  'rifts3/wagpunk_armor/upgrade': {
    bank: 'rifts3',
    streams: [193, 194, 195],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3548133969306946,
  },
  'rifts3/wagpunk_armor/downgrade': {
    bank: 'rifts3',
    streams: [189, 188, 187],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve_DLC001/common/iceboulder_smash': {
    bank: 'stuff',
    streams: [25],
    loop: false,
    volume: 0.2818382978439331,
  },
  'qol1/wax_spray/effect': {
    bank: 'qol1',
    streams: [189, 188],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5011872053146362,
  },
  'qol1/daywalker_scrappy/pile_destroy': {
    bank: 'qol1',
    streams: [162, 166, 167, 163, 164, 165],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: 0.1041666641831398,
  },
  'qol1/chest_upgrade/poof': { bank: 'qol1', streams: [168], loop: false, volume: 0.4466835856437683 },
  'meta4/shadow_merm/spawn_poof': {
    bank: 'meta4',
    streams: [15],
    loop: false,
    volume: 0.2540972828865051,
    layers: [{ bank: 'meta4', streams: [558, 557, 556], playMode: 'randomNoRepeat' }],
  },
  'meta4/shadow_merm/smacked_poof': {
    bank: 'meta4',
    streams: [606, 607, 605],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
  },
  'meta4/wurt/water_shield': {
    bank: 'meta4',
    streams: [573, 570, 569, 572, 571],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2540972828865051,
    pitchOctaves: 0.0833333358168602,
    layers: [
      { bank: 'meta4', streams: [22, 25, 26, 23, 24], playMode: 'randomNoRepeat' },
      { bank: 'meta4', streams: [29, 28, 27, 30], playMode: 'randomNoRepeat' },
    ],
  },
  'rifts4/beefalo_revive/player_debuff': {
    bank: 'rifts4',
    streams: [289, 291, 292, 290],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'meta5/wortox/ttheart_in_f31': {
    bank: 'meta5',
    streams: [446],
    loop: false,
    volume: 0.4466835856437683,
    layers: [
      { bank: 'meta5', streams: [390, 397, 398, 399, 391, 392, 393, 394, 395, 396], playMode: 'randomNoRepeat' },
      { bank: 'meta5', streams: [69, 70, 71], playMode: 'randomNoRepeat' },
      { bank: 'meta5', streams: [254, 255, 256], playMode: 'randomNoRepeat' },
    ],
  },
  'rifts4/mimic/item_become_poof': {
    bank: 'rifts4',
    streams: [132, 134, 135, 136, 137, 133],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2426610141992569,
    pitchOctaves: -0.0416666679084301,
  },
  'rifts5/wagdrone_rolling/collide': {
    bank: 'rifts5',
    streams: [252, 255, 256, 253, 254],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7943282127380371,
    fadeOut: 0.8,
    layers: [
      { bank: 'rifts5', streams: [252, 255, 256, 253, 254, 7, 9, 8], playMode: 'randomNoRepeat' },
      { bank: 'rifts5', streams: [252, 255, 256, 253, 254, 2, 4, 3, 5, 7, 6], playMode: 'randomNoRepeat' },
      { bank: 'rifts5', streams: [81, 76, 78, 82], playMode: 'randomNoRepeat' },
      { bank: 'rifts5', streams: [252, 255, 256, 253, 254], playMode: 'randomNoRepeat' },
    ],
  },
  'rifts5/hermit_island/whirlpool_up_s': {
    bank: 'rifts5',
    streams: [71, 72, 73],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5011872053146362,
    fadeOut: 0.8,
    layers: [{ bank: 'rifts5', streams: [359, 360], playMode: 'randomNoRepeat' }],
  },
  'rifts5/hermit_island/whirlpool_up_m': {
    bank: 'rifts5',
    streams: [74, 73, 72],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6309573650360107,
    fadeOut: 0.8,
    layers: [{ bank: 'rifts5', streams: [357, 358], playMode: 'randomNoRepeat' }],
  },
  'rifts5/hermit_island/whirlpool_up_l': {
    bank: 'rifts5',
    streams: [73, 74, 75],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.6309573650360107,
    fadeOut: 0.8,
    layers: [{ bank: 'rifts5', streams: [355, 356], playMode: 'randomNoRepeat' }],
  },
  'rifts5/wagstaff_boss/missile_explode': {
    bank: 'rifts5',
    streams: [300, 301, 302],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7079457640647888,
    pitchOctaves: 0.1041666641831398,
  },
  'dontstarve/creatures/together/stalker/shield': {
    bank: 'together',
    streams: [995],
    loop: false,
    volume: 0.41162335872650146,
    pitchOctaves: -0.1041666641831398,
    fadeOut: 1,
    layers: [
      { bank: 'together', streams: [1535, 1536, 1537], playMode: 'randomNoRepeat' },
      { bank: 'sfx', streams: [3] },
    ],
  },
  'lunarhail_event/creatures/lunar_buzzard/flame_extinguish_S': {
    bank: 'lunarhail_event',
    streams: [137, 136, 135, 134],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: -0.0416666679084301,
    fadeOut: 0.3,
  },
  'lunarhail_event/creatures/lunar_buzzard/flame_extinguish_M': {
    bank: 'lunarhail_event',
    streams: [137, 136, 135, 134],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: -0.0833333358168602,
    fadeOut: 0.3,
  },
  'lunarhail_event/creatures/lunar_buzzard/flame_extinguish_L': {
    bank: 'lunarhail_event',
    streams: [137, 136, 135, 134],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7943282127380371,
    pitchOctaves: -0.125,
    fadeOut: 0.3,
  },
  // SGshadowthrall_horns.lua sounds.
  'rifts2/thrall_horns/smack': {
    bank: 'rifts2',
    streams: [138, 139, 140, 137],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7079457640647888,
  },
  'rifts2/thrall_horns/appear_f46': {
    bank: 'rifts2',
    streams: [160, 162, 163, 161],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.7943282127380371,
  },
  'rifts2/thrall_horns/jump_f5': {
    bank: 'rifts2',
    streams: [96, 98, 97],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  // The second layer's volume envelope is constant at 0.8.
  'rifts2/thrall_horns/jump_f31': {
    bank: 'rifts2',
    streams: [99],
    loop: false,
    volume: 0.5623413324356079,
    layers: [{ bank: 'rifts2', streams: [160, 162, 163, 161], playMode: 'randomNoRepeat' }],
    intensity: [null, [[0, 0.8]]],
  },
  'rifts2/thrall_horns/spit_f14': {
    bank: 'rifts2',
    streams: [102, 103, 104],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  'rifts2/thrall_horns/spit_f46': {
    bank: 'rifts2',
    streams: [100, 101],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  // SGshadowthrall_horns.lua plays it as "devour_loop" until KillSound; stream 18 is teleportworm_idle_LP.
  'rifts2/thrall_horns/wormhole_amb': {
    bank: 'rifts2',
    streams: [9],
    loop: true,
    volume: 0.3981071710586548,
    fadeOut: 0.2,
    layers: [{ bank: 'rifts2', streams: [159] }],
  },
  'rifts2/thrall_generic/appear_cloth': {
    bank: 'rifts2',
    streams: [141, 144, 145, 146, 142, 143],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3548133969306946,
  },
  'rifts2/thrall_generic/vocalization_death': {
    bank: 'rifts2',
    streams: [95, 94],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'rifts2/thrall_generic/death_cloth': {
    bank: 'rifts2',
    streams: [72, 75, 76, 73, 74],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'rifts2/thrall_generic/death_pop': {
    bank: 'rifts2',
    streams: [77, 79, 80, 81, 78],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.17782793939113617,
  },
  'rifts2/thrall_generic/vocalization_hit': {
    bank: 'rifts2',
    streams: [105, 111, 110, 109, 108, 107, 106, 112],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  'rifts2/thrall_generic/vocalization_small': {
    bank: 'rifts2',
    streams: [113, 116, 115, 114, 119, 118, 117],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  // SGshadowthrall_hands.lua sounds. The run's wind plays as "running" until KillSound.
  'rifts2/thrall_hands/appear': {
    bank: 'rifts2',
    streams: [147, 148, 149],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 1,
  },
  'rifts2/thrall_hands/footstep': {
    bank: 'rifts2',
    streams: [153, 156, 157, 158, 154, 155],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
  },
  'rifts2/thrall_hands/footstep_run': {
    bank: 'rifts2',
    streams: [131, 133, 134, 135, 136, 132],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5011872053146362,
  },
  'rifts2/thrall_hands/running_wind_lp': {
    bank: 'rifts2',
    streams: [130],
    loop: true,
    volume: 0.11220184713602066,
    pitchOctaves: 0.0833333358168602,
    fadeIn: 0.2,
    fadeOut: 0.2,
  },
  'rifts2/thrall_generic/vocalization_big': {
    bank: 'rifts2',
    streams: [105, 111, 110, 109, 108, 107, 106, 112],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
  },
  // SGshadow_leech.lua: daywalker.fev leech events of daywalker.fsb. walk is a single looping wave the run states
  // kill by its walkloop slot; suck's sounddef spawns its next wave 1-22 ms apart until attached's onexit kills it.
  'daywalker/leech/die': { bank: 'daywalker', streams: [34, 36, 35], loop: false, volume: 0.2426610141992569 },
  'daywalker/leech/fall_off': { bank: 'daywalker', streams: [59, 61, 62, 60], loop: false, volume: 0.4466835856437683 },
  'daywalker/leech/leap': { bank: 'daywalker', streams: [59, 61, 62, 60], loop: false, volume: 0.7079457640647888 },
  'daywalker/leech/suck': {
    bank: 'daywalker',
    streams: [39, 40, 41, 37, 38],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5623413324356079,
    spawn: { minSeconds: 0.001, maxSeconds: 0.022, maxSpawned: 1 },
  },
  'daywalker/leech/vocalization': {
    bank: 'daywalker',
    streams: [42, 49, 50, 51, 52, 43, 44, 45, 46, 47, 48],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3548133969306946,
    pitchOctaves: -0.0416666679084301,
  },
  'daywalker/leech/walk': {
    bank: 'daywalker',
    streams: [53, 55, 56, 57, 58, 54],
    playMode: 'randomNoRepeat',
    loop: true,
    volume: 0.5011872053146362,
  },
  // SGshadow_leech.lua death: dontstarve.fev sanity/death_pop, two together.fsb sounddefs and one of sfx.fsb.
  'dontstarve/sanity/death_pop': {
    bank: 'together',
    streams: [1531, 1532, 1533, 1534],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: 0.1041666641831398,
    fadeOut: 1,
    layers: [
      { bank: 'together', streams: [1535, 1536, 1537], playMode: 'randomNoRepeat' },
      { bank: 'sfx', streams: [3], playMode: 'randomNoRepeat' },
    ],
  },
  // woodie.lua, SGwilson.lua, lucy.lua: Woodie, his were forms and Lucy.
  'dontstarve/characters/woodie/hurt': {
    bank: 'woodie',
    streams: [127, 128, 129, 130, 131],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/characters/woodie/death_voice': {
    bank: 'woodie',
    streams: [98],
    loop: false,
    volume: 0.3548133969306946,
  },
  'dontstarve/characters/woodie/hurt_beaver': {
    bank: 'woodie',
    streams: [93, 94, 95, 96, 97],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/characters/woodie/lucy_transform': {
    bank: 'woodie',
    streams: [26],
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/characters/woodie/lucy_warn_1': {
    bank: 'woodie',
    streams: [27],
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve/characters/woodie/lucy_warn_2': {
    bank: 'woodie',
    streams: [28],
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve/characters/woodie/lucy_warn_3': {
    bank: 'woodie',
    streams: [29],
    loop: false,
    volume: 0.25118863582611084,
  },
  'dontstarve/characters/woodie/moose/bounce': {
    bank: 'woodie',
    streams: [31, 34, 32, 33],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4441196620464325,
    layers: [
      { bank: 'together', streams: [1446, 1447, 1448], playMode: 'randomNoRepeat' },
      { bank: 'wilson', streams: [123] },
    ],
  },
  'dontstarve/characters/woodie/moose/death_voice': {
    bank: 'woodie',
    streams: [133],
    loop: false,
    volume: 0.3548133969306946,
  },
  'dontstarve/characters/woodie/moose/footstep': {
    bank: 'together',
    streams: [676, 677, 678, 679, 680, 681, 682],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: 0.4166666567325592,
  },
  'dontstarve/characters/woodie/moose/hurt': {
    bank: 'woodie',
    streams: [46, 47, 48, 49, 50, 51, 52, 53, 54],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/characters/woodie/moose/punch': {
    bank: 'together',
    streams: [1703, 1712, 1704, 1705, 1706, 1707, 1708, 1709, 1710, 1711],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.4466835856437683,
  },
  'dontstarve/characters/woodie/moose/roar': {
    bank: 'woodie',
    streams: [146],
    loop: false,
    volume: 0.4441196620464325,
  },
  'dontstarve/characters/woodie/moose/slide': {
    bank: 'together',
    streams: [1713, 1720, 1714, 1715, 1716, 1717, 1718, 1719],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.17782793939113617,
  },
  'dontstarve/characters/woodie/goose/death_voice': {
    bank: 'woodie',
    streams: [132],
    loop: false,
    volume: 0.3548133969306946,
  },
  'dontstarve/characters/woodie/goose/flap': {
    bank: 'woodie',
    streams: [134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.305492103099823,
    pitchOctaves: 0.3125,
    spawn: { minSeconds: 0.003, maxSeconds: 0.042, maxSpawned: 1 },
  },
  'dontstarve/characters/woodie/goose/honk_LP': {
    bank: 'woodie',
    streams: [55, 76, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75],
    playMode: 'randomNoRepeat',
    loop: true,
    volume: 0.5854637622833252,
    spawn: { minSeconds: 0.2, maxSeconds: 1.2, maxSpawned: 1 },
  },
  'dontstarve/characters/woodie/goose/hurt': {
    bank: 'woodie',
    streams: [37, 38, 39, 40, 41, 42, 43, 44, 45],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.1041666641831398,
  },
  'dontstarve/music/music_hoedown': {
    bank: 'music',
    streams: [43],
    loop: true,
    volume: 0.13489629328250885,
    fadeOut: 2,
  },
  'dontstarve/music/music_hoedown_moose': {
    bank: 'together',
    streams: [13],
    loop: true,
    volume: 0.2818382978439331,
    fadeOut: 2,
  },
  'dontstarve/music/music_hoedown_goose': {
    bank: 'together',
    streams: [12],
    loop: true,
    volume: 0.2818382978439331,
    fadeOut: 2,
  },
  'dontstarve/characters/woodie/talk_LP': {
    bank: 'woodie',
    streams: [
      120, 121, 122, 124, 125, 126, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 111, 112, 113, 114, 115, 116, 117,
      118, 119, 99, 110,
    ],
    loop: false,
    volume: 0.2818382978439331,
    fadeOut: 0.2,
    spawn: { minSeconds: 0.042, maxSeconds: 0.07, maxSpawned: 1 },
  },
  'dontstarve/characters/woodie/lucytalk_LP': {
    bank: 'woodie',
    streams: [17, 7, 18, 19, 20, 21, 22, 23, 24, 25, 8, 9, 10, 11, 12, 13, 14, 15, 16],
    loop: false,
    volume: 0.1412537544965744,
    fadeOut: 0.2,
    spawn: { minSeconds: 0.5, maxSeconds: 0.6, maxSpawned: 1 },
  },
  'meta4/shadow_snap/snap': {
    bank: 'meta4',
    streams: [303],
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: 0.0833333358168602,
  },
  'wolfgang1/mightygym/item_removed': {
    bank: 'wolfgang1',
    streams: [26, 25, 27, 28],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.2426610141992569,
  },
  'dontstarve_DLC001/fall/leaf_rustle_spawn_grow': {
    bank: 'amb_stream',
    streams: [89, 93, 92, 91, 90],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.5011872053146362,
    fadeOut: 0.2,
    layers: [
      { bank: 'deciduous', streams: [61, 63, 62], playMode: 'randomNoRepeat' },
      { bank: 'amb_stream', streams: [125, 127, 126, 128], playMode: 'randomNoRepeat' },
      { bank: 'amb_stream', streams: [89] },
    ],
  },
  'dontstarve_DLC001/fall/leaf_rustle_sfx_os': {
    bank: 'amb_stream',
    streams: [89, 91, 92, 93, 94, 95, 96, 97, 98, 90],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3162277638912201,
  },
} as const;
export type SoundEventPath = keyof typeof sounds;
/** Whether the FMOD project has `path`: a script that builds an event name plays nothing for one it lacks. */
export function hasSoundEvent(path: string): path is SoundEventPath {
  return Object.hasOwn(sounds, path);
}
export interface SoundHandle {
  stop(): void;
  /** SoundEmitter:PlayingSound for this handle. */
  isPlaying(): boolean;
  /** SoundEmitter:SetVolume, multiplied with overall volume and distance attenuation. */
  setVolume(volume: number): void;
  setParameter?(name: string, value: number): void;
  /** SoundEmitter reads the current world position even when the entity changes its parent. */
  setPositionSource?(position: () => ReadonlyVector3): void;
  updatePosition?(): void;
  /** The event's loop flag: nothing ends a looping sound but stop(). */
  readonly looping?: boolean;
}
export const SOUND_MAX_DISTANCE = TILE_SIZE * 8;
const SOUND_VOLUME = 0.7;

/** Full volume within one tile, inverse-square falloff, then silence at the cutoff. */
export function inverseSquareAttenuation(
  position: ReadonlyVector3,
  listenerPosition: Vector3,
  referenceDistance = TILE_SIZE,
  maxDistance = SOUND_MAX_DISTANCE,
): number {
  const distanceSquared = position.distanceToSquared(listenerPosition);
  if (distanceSquared >= maxDistance * maxDistance) {
    return 0;
  }
  const referenceSquared = referenceDistance * referenceDistance;
  return referenceSquared / Math.max(referenceSquared, distanceSquared);
}

let context: AudioContext | undefined;
const buffers = new Map<string, AudioBuffer>();
const requests = new Map<string, Promise<AudioBuffer>>();
const playing = new Set<SoundHandle>();
type SoundGain = { position?: ReadonlyVector3 | (() => ReadonlyVector3); gain: GainNode; volume: number };
const soundGains = new Map<SoundHandle, SoundGain>();
const listener = new Vector3();

function updateGain({ position, gain, volume }: SoundGain): void {
  const point = typeof position === 'function' ? position() : position;
  gain.gain.value = SOUND_VOLUME * volume * (point ? inverseSquareAttenuation(point, listener) : 1);
}

/**
 * TheFocalPoint.Transform:GetWorldPosition(): where the listener hears from, which UpdateSoundListener keeps at the
 * player. A read-only view; it changes as the listener moves.
 */
export function GetSoundListenerPosition(): ReadonlyVector3 {
  return listener;
}

/** Low-level listener update; the scene sound scheduler subscribes to player position. */
export function UpdateSoundListener(position: ReadonlyVector3): void {
  listener.copy(position);
  for (const sound of soundGains.values()) {
    updateGain(sound);
  }
}

function unlock(): void {
  if (context?.state === 'suspended') {
    void context.resume().catch(() => undefined);
  }
}

function getContext(): AudioContext | undefined {
  if (typeof AudioContext === 'undefined') {
    return undefined;
  }
  if (!context) {
    context = new AudioContext();
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', unlock, true);
      window.addEventListener('keydown', unlock, true);
    }
  }
  return context;
}

type Envelope = readonly (readonly [number, number])[];

/** Per-layer FEV `intensity` volume envelopes; `null` layers play at constant volume. */
function intensityEnvelopes(path: SoundEventPath): readonly (Envelope | null)[] | undefined {
  const event = sounds[path];
  return 'intensity' in event ? event.intensity : undefined;
}

/** The FEV `size` pitch envelope, in octaves, which every layer of the event follows. */
function sizePitchEnvelope(path: SoundEventPath): Envelope | undefined {
  const event = sounds[path];
  return 'sizePitch' in event ? event.sizePitch : undefined;
}

/** FEV envelope points are linear between neighbours and hold the first/last value outside them. */
function evaluateEnvelope(points: Envelope, x: number): number {
  const next = points.findIndex(point => point[0] >= x);
  if (next === 0) {
    return points[0][1];
  }
  if (next < 0) {
    return points[points.length - 1][1];
  }
  const [a, b] = [points[next - 1], points[next]];
  return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
}

/** A sounddef's spawn time and maximum spawned sounds (`fev-events.py --properties`). */
interface SoundSpawn {
  readonly minSeconds: number;
  readonly maxSeconds: number;
  readonly maxSpawned: number;
}

interface SoundLayer {
  readonly bank: string;
  readonly streams: readonly number[];
  readonly playMode?: 'randomNoRepeat';
  readonly spawn?: SoundSpawn;
}

function soundLayers(path: SoundEventPath): readonly SoundLayer[] {
  // Widened to the shared shape: narrowing the whole `sounds` union with `in` exceeds TypeScript's union limit.
  const event: SoundLayer & { readonly layers?: readonly SoundLayer[] } = sounds[path];
  return [event, ...(event.layers ?? [])];
}

/**
 * Banks FSB5 stores as PCM16, mirrored as `.wav`; the other banks' Vorbis streams are mirrored, not re-encoded, as
 * `.ogg` (`scripts/mirror-sounds.py` checks this list).
 */
const PCM_BANKS: ReadonlySet<string> = new Set([
  'aqol',
  'maxwell_rework',
  'meta4',
  'meta5',
  'monkeyisland',
  'qol1',
  'rifts',
  'rifts3',
  'skin_sfx',
  'wolfgang1',
  'wurt',
]);

function soundFiles(layer: SoundLayer): string[] {
  const extension = PCM_BANKS.has(layer.bank) ? 'wav' : 'ogg';
  return layer.streams.map(stream => `${layer.bank}.fsb-${stream}.${extension}`);
}

function loadSound(filename: string, audio: AudioContext): Promise<AudioBuffer> {
  let request = requests.get(filename);
  if (!request) {
    request = (async () => {
      const response = await fetch(`${import.meta.env.BASE_URL}dst/data/sound/${filename}`);
      if (!response.ok) {
        throw new Error(`Unable to load ${filename}: ${response.status}`);
      }
      const buffer = await audio.decodeAudioData(await response.arrayBuffer());
      if (audio === context) {
        buffers.set(filename, buffer);
        const loops = waitingLoops.get(filename);
        waitingLoops.delete(filename);
        loops?.forEach(start => start());
      }
      return buffer;
    })();
    requests.set(filename, request);
    void request.catch(() => {
      if (requests.get(filename) === request) {
        requests.delete(filename);
      }
    });
  }
  return request;
}

// Keep audio fetches below Chromium's concurrent loader limit while archives and minimap assets load, however many
// prefabs wake at once.
const MAX_SOUND_LOADS = 8;
let soundLoads = 0;
const queuedSoundLoads: (() => void)[] = [];

async function queueSound(filename: string, audio: AudioContext): Promise<void> {
  const pending = requests.get(filename);
  if (pending) {
    await pending;
    return;
  }
  if (soundLoads >= MAX_SOUND_LOADS) {
    await new Promise<void>(resolve => queuedSoundLoads.push(resolve));
  }
  soundLoads++;
  try {
    if (audio === context && !buffers.has(filename)) {
      await loadSound(filename, audio);
    }
  } finally {
    soundLoads--;
    queuedSoundLoads.shift()?.();
  }
}

export async function PreloadSounds(...paths: SoundEventPath[]): Promise<void> {
  const audio = getContext();
  if (!audio) {
    return;
  }
  const files = [...new Set(paths.flatMap(path => soundLayers(path).flatMap(soundFiles)))];
  await Promise.all(
    files.map(filename =>
      queueSound(filename, audio).catch((error: unknown) => {
        if (audio === context) {
          console.warn(`Unable to prepare ${filename}`, error);
        }
      }),
    ),
  );
}

/**
 * The events the world needs from the start: the shared components' and stategraphs', every event no single prefab
 * owns, those of the shard's world (`forest` or `cave`), and the player's character with its dependencies, the
 * effects it spawns (`scripts/generate-prefab-sounds.mjs`).
 */
export function PrewarmSounds(world: string, character: string): Promise<void> {
  return Promise.all([
    PreloadSounds(
      ...(PREFAB_SOUNDS.global as SoundEventPath[]).concat((prefabSounds[world] ?? []) as SoundEventPath[]),
    ),
    LoadPrefabSounds(character),
  ]).then(() => undefined);
}

const prefabSounds: Readonly<Record<string, readonly string[]>> = PREFAB_SOUNDS.prefabs;
const requestedPrefabSounds = new Set<string>();

/**
 * Load the events a prefab owns, with those of the prefabs its Lua names, as the engine loads a Prefab's assets with
 * its `prefabs` dependencies. Until they are decoded the prefab's events sound nothing.
 */
export function LoadPrefabSounds(prefab: string): Promise<void> {
  const events: SoundEventPath[] = [];
  const visit = (name: string) => {
    if (requestedPrefabSounds.has(name)) {
      return;
    }
    requestedPrefabSounds.add(name);
    events.push(...((prefabSounds[name] ?? []) as SoundEventPath[]));
    PrefabDependencies(name).forEach(visit);
  };
  visit(prefab);
  return events.length ? PreloadSounds(...events) : Promise.resolve();
}

/** Looping sources asked for before their waveform was decoded, by file: each starts once it is. */
const waitingLoops = new Map<string, Set<() => void>>();

/** Optional ground position enables distance attenuation; all sounds use the overall volume multiplier. */
export function PlaySound(path: SoundEventPath, position?: ReadonlyVector3, offsetSeconds = 0): SoundHandle {
  const audio = getContext();
  const layers = soundLayers(path);
  // An FEV event whose sounddefs name no waveform (waterlogged1's spider_water/fallAsleep) sounds nothing and is over
  // as soon as it starts.
  if (layers.every(layer => layer.streams.length === 0)) {
    return { looping: false, isPlaying: () => false, setVolume() {}, stop() {} };
  }
  const filesByLayer = layers.map(soundFiles);
  const previousIndices = layers.map(() => -1);
  function selectFile(layerIndex: number): string {
    const files = filesByLayer[layerIndex];
    if (files.length === 1) {
      return files[0];
    }
    const previous = layers[layerIndex].playMode === 'randomNoRepeat' ? previousIndices[layerIndex] : -1;
    const choices = previous < 0 ? files.length : files.length - 1;
    let index = Math.floor(Math.random() * choices);
    if (previous >= 0 && index >= previous) {
      index++;
    }
    previousIndices[layerIndex] = index;
    return files[index];
  }
  const filenames = layers.map((_, index) => selectFile(index));
  const sources = new Set<AudioBufferSourceNode>();
  const layerGains: GainNode[] = [];
  const envelopes = intensityEnvelopes(path);
  const sizePitch = sizePitchEnvelope(path);
  /** The FEV parameter's seek speed: how much `intensity` moves toward a set value each second, 0 for at once. */
  const intensitySeek = (sounds[path] as { readonly intensitySeek?: number }).intensitySeek ?? 0;
  let seek = { from: 0, to: 0, start: 0 };
  function seekIntensity(to: number, now: number): void {
    const moved = Math.min(Math.abs(seek.to - seek.from), (now - seek.start) * intensitySeek);
    const from = seek.from + Math.sign(seek.to - seek.from) * moved;
    seek = { from, to, start: now };
    envelopes?.forEach((points, index) => {
      const layer = layerGains[index]?.gain;
      if (!points || !layer) {
        return;
      }
      layer.cancelScheduledValues(now);
      layer.setValueAtTime(evaluateEnvelope(points, from), now);
      // The envelope is linear between its points, so a ramp to each one passed follows it.
      const passed = points.map(point => point[0]).filter(x => (x - from) * (x - to) < 0);
      for (const x of [...(to < from ? passed.reverse() : passed), to]) {
        layer.linearRampToValueAtTime(evaluateEnvelope(points, x), now + Math.abs(x - from) / intensitySeek);
      }
    });
  }
  let remaining = filenames.length;
  let stopped = false;
  const gain = audio?.createGain();
  const definition = sounds[path];
  let playbackRate = 'pitchOctaves' in definition ? 2 ** definition.pitchOctaves : 1;
  const eventVolume = 'volume' in definition ? definition.volume : 1;
  /** The FEV event's fade-out time: stopping the event fades it to silence over it, as FMOD's EventInstance stop does. */
  const fadeOut: number = 'fadeOut' in definition ? definition.fadeOut : 0;
  /**
   * A layer whose sounddef spawns starts another of its waveforms after each spawn interval while fewer than its
   * maximum are sounding; at the maximum, the next interval starts when one of them ends. Such an event lasts until it
   * is stopped.
   */
  const spawns = layers.map(layer => layer.spawn);
  const spawning = spawns.some(Boolean);
  const spawnTimers = new Set<ReturnType<typeof setTimeout>>();
  const layerSources = filenames.map(() => new Set<AudioBufferSourceNode>());
  const waiting = new Set<number>();
  const stopWaiting: (() => void)[] = [];
  const sound: SoundGain | undefined = gain ? { position, gain, volume: eventVolume } : undefined;
  const handle: SoundHandle = {
    looping: sounds[path].loop || spawning,
    isPlaying: () => !stopped && audio !== undefined,
    setVolume(volume) {
      if (!Number.isFinite(volume) || volume < 0) {
        throw new RangeError('Invalid sound volume');
      }
      if (!sound) {
        return;
      }
      sound.volume = volume * eventVolume;
      updateGain(sound);
    },
    setPositionSource(position) {
      if (sound) {
        sound.position = position;
        updateGain(sound);
      }
    },
    updatePosition() {
      if (sound) {
        updateGain(sound);
      }
    },
    setParameter(name, value) {
      if (!Number.isFinite(value)) {
        throw new RangeError('Invalid sound parameter');
      }
      const x = Math.max(0, Math.min(1, value));
      if (name === 'size' && sizePitch) {
        playbackRate = 2 ** evaluateEnvelope(sizePitch, x);
        for (const source of sources) {
          source.playbackRate.value = playbackRate;
        }
        return;
      }
      if (name !== 'intensity' || !envelopes) {
        return;
      }
      if (intensitySeek > 0 && audio) {
        seekIntensity(x, audio.currentTime);
        return;
      }
      envelopes.forEach((points, index) => {
        if (points && layerGains[index]) {
          layerGains[index].gain.value = evaluateEnvelope(points, x);
        }
      });
    },
    stop() {
      if (stopped) {
        return;
      }
      stopped = true;
      for (const stop of stopWaiting) {
        stop();
      }
      for (const timer of spawnTimers) {
        clearTimeout(timer);
      }
      spawnTimers.clear();
      playing.delete(handle);
      soundGains.delete(handle);
      if (fadeOut > 0 && gain && audio?.state === 'running' && sources.size > 0) {
        const now = audio.currentTime;
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0, now + fadeOut);
        let fading = sources.size;
        for (const source of sources) {
          source.onended = () => {
            source.disconnect();
            if (--fading === 0) {
              for (const layer of layerGains) {
                layer.disconnect();
              }
              gain.disconnect();
            }
          };
          source.stop(now + fadeOut);
        }
        sources.clear();
        return;
      }
      for (const source of sources) {
        source.onended = null;
        source.stop();
        source.disconnect();
      }
      sources.clear();
      for (const layer of layerGains) {
        layer.disconnect();
      }
      gain?.disconnect();
    },
  };
  if (!audio) {
    return handle;
  }
  playing.add(handle);
  if (gain && sound) {
    soundGains.set(handle, sound);
    updateGain(sound);
    gain.connect(audio.destination);
  }
  const finish = () => {
    stopped = true;
    playing.delete(handle);
    soundGains.delete(handle);
    gain?.disconnect();
    for (const layer of layerGains) {
      layer.disconnect();
    }
  };
  const start = (buffer: AudioBuffer, layerIndex: number) => {
    if (stopped || audio !== context) {
      return;
    }
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.loop = sounds[path].loop && !spawns[layerIndex];
    if (playbackRate !== 1) {
      source.playbackRate.value = playbackRate;
    }
    source.connect(layerGains[layerIndex] ?? gain!);
    sources.add(source);
    layerSources[layerIndex].add(source);
    source.onended = () => {
      sources.delete(source);
      layerSources[layerIndex].delete(source);
      source.disconnect();
      if (waiting.delete(layerIndex)) {
        scheduleSpawn(layerIndex);
      }
      if (!spawning && --remaining === 0) {
        finish();
      }
    };
    if (offsetSeconds > 0 && buffer.duration > 0) {
      source.start(0, offsetSeconds % buffer.duration);
    } else {
      source.start();
    }
  };
  const play = (filename: string, layerIndex: number) => {
    const buffer = buffers.get(filename);
    if (buffer) {
      start(buffer, layerIndex);
    } else if (sounds[path].loop && !spawning) {
      // A prefab's fn starts its loop before the entity wakes and its sounds load; in the engine its bank already is.
      const loops = waitingLoops.get(filename) ?? new Set();
      waitingLoops.set(filename, loops);
      const startLoop = () => start(buffers.get(filename)!, layerIndex);
      loops.add(startLoop);
      stopWaiting.push(() => loops.delete(startLoop));
    } else if (!spawning && --remaining === 0) {
      // As in the engine, a waveform whose bank is not loaded sounds nothing: a prefab's load once one of its
      // entities wakes (LoadPrefabSounds), and the event is not delayed until it arrives.
      finish();
    }
  };
  const scheduleSpawn = (layerIndex: number) => {
    const spawn = spawns[layerIndex]!;
    const delay = spawn.minSeconds + Math.random() * (spawn.maxSeconds - spawn.minSeconds);
    const timer = setTimeout(() => {
      spawnTimers.delete(timer);
      if (stopped) {
        return;
      }
      if (layerSources[layerIndex].size < spawn.maxSpawned) {
        play(selectFile(layerIndex), layerIndex);
        scheduleSpawn(layerIndex);
      } else {
        waiting.add(layerIndex);
      }
    }, delay * 1000);
    spawnTimers.add(timer);
  };
  spawns.forEach((spawn, layerIndex) => {
    if (spawn) {
      scheduleSpawn(layerIndex);
    }
  });
  if (envelopes) {
    for (let i = 0; i < filenames.length; i++) {
      const layer = audio.createGain();
      layer.connect(gain!);
      layerGains.push(layer);
    }
    handle.setParameter?.('intensity', 0);
  }
  for (const [layerIndex, filename] of filenames.entries()) {
    play(filename, layerIndex);
  }
  return handle;
}

/** Release the shared audio service when the game is closed. */
export function DisposeSounds(): void {
  for (const sound of playing) {
    sound.stop();
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  }
  void context?.close().catch(() => undefined);
  context = undefined;
  buffers.clear();
  waitingLoops.clear();
  requests.clear();
  requestedPrefabSounds.clear();
  listener.set(0, 0, 0);
}
