import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { Vector3 } from 'three';
import { TILE_SIZE } from './tile';

// dontstarve.fev file_index is zero-based; these vgmstream stream IDs are one-based.
const sounds = {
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
  'dontstarve/creatures/werepig/howl': {
    bank: 'pig',
    streams: [30, 31, 32, 33],
    playMode: 'randomNoRepeat',
    loop: false,
    volume: 0.3981071710586548,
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
    streams: [1221, 1222, 1223, 1224],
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
    streams: [1221, 1222, 1223, 1224],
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
    streams: [10],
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
    streams: [100, 102, 103, 104, 105, 106, 97, 98, 99],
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
  'aqol/new_test/metal': { bank: 'aqol', streams: [18, 19, 20, 21], loop: false, volume: 0.5623413324356079 },
  'aqol/new_test/rock': {
    bank: 'aqol',
    streams: [42, 41, 40, 39, 38, 37],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: 0.1458333283662796,
  },
  'aqol/new_test/vegetation_firm': {
    bank: 'aqol',
    streams: [24, 22, 23],
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: 0.1458333283662796,
  },
  'aqol/new_test/vegetation_grassy': {
    bank: 'aqol',
    streams: [33, 32, 31, 30, 29],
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
  'aqol/new_test/paper': { bank: 'aqol', streams: [9, 8, 10], loop: false, pitchOctaves: 0.02083333395421505 },
  // craftingmenu_pinbar.lua / pinslot.lua, dontstarve.fev sounddefs 25, 28, 68 and 120.
  'dontstarve/HUD/click_move': { bank: 'sfx', streams: [82], loop: false, volume: 0.5888436436653137 },
  'dontstarve/HUD/click_negative': { bank: 'sfx', streams: [83], loop: false, volume: 0.5888436436653137 },
  'dontstarve/HUD/recipe_ready': { bank: 'common', streams: [38], loop: false, volume: 0.2089296132326126 },
  'dontstarve/HUD/research_available': { bank: 'common', streams: [39], loop: false, volume: 0.2951209247112274 },
  'dontstarve/HUD/collect_resource': { bank: 'sfx', streams: [441], loop: false, volume: 0.23442287743091583 },
  // atrium_fence.lua: dontstarve.fev sounddefs 2315 and 2436.
  'dontstarve/common/together/atrium/gate_spike': {
    bank: 'together',
    streams: [898, 899, 900, 901, 902],
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: 0.1458333283662796,
  },
  'dontstarve/common/together/atrium/retract': {
    bank: 'together',
    streams: [906, 907, 908, 909, 910],
    loop: false,
    volume: 0.5527133941650391,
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
    streams: [332, 333, 334, 335, 336],
    layers: [{ bank: 'common', streams: [326, 327, 328, 329, 330, 331] }],
    loop: false,
    volume: 0.5623413324356079,
  },
  // sculptures.lua DoStruggle and MakeFixed → dontstarve.fev sounddefs 2354, 2356 and 2123.
  'dontstarve/common/together/sculptures/shake': {
    bank: 'sfx',
    streams: [846, 857, 859, 860, 861, 862, 863, 864, 865, 847, 848, 849, 850, 851, 852, 853, 854, 855, 856, 858],
    loop: false,
    volume: 0.3162277638912201,
    playMode: 'randomNoRepeat',
    layers: [
      {
        bank: 'sfx',
        streams: [
          866, 877, 888, 895, 896, 897, 898, 899, 900, 867, 868, 869, 870, 871, 872, 873, 874, 875, 876, 878, 879, 880,
          881, 882, 883, 884, 885, 886, 887, 889, 890, 891, 892, 893, 894,
        ],
        playMode: 'randomNoRepeat',
      },
      { bank: 'sfx', streams: [445, 446, 447, 448, 449, 450, 451, 452], playMode: 'randomNoRepeat' },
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
    playMode: 'randomNoRepeat',
    layers: [{ bank: 'turnoftides', streams: [913, 914], playMode: 'randomNoRepeat' }],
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
      { bank: 'turnoftides', streams: [913, 914], playMode: 'randomNoRepeat' },
    ],
  },
  // spiderden.lua OnUpgrade → webber2.fev, imported by scripts/import-spiderden-sounds.py.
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
    streams: [753, 757, 758, 759, 760, 761, 762, 763, 764, 754, 755, 756],
    loop: false,
    volume: 0.17782793939113617,
    pitchOctaves: -0.1666666716337204,
    playMode: 'randomNoRepeat',
  },
  // SGstagehand.lua → dontstarve.fev sounddefs 1361, 1362 and 2415+2188+2416.
  'dontstarve/creatures/together/stagehand/hit': {
    bank: 'sfx',
    streams: [
      995, 996, 997, 998, 999, 1000, 1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010, 1011, 1012, 1013, 1014,
      1015, 1016, 1017, 1018, 1019, 1020, 1021, 1022,
    ],
    loop: false,
    volume: 0.20206914842128754,
    pitchOctaves: 0.0625,
  },
  'dontstarve/creatures/together/stagehand/awake_pre': {
    bank: 'sfx',
    streams: [975, 976, 977, 978, 979, 980, 981, 982, 983, 984, 985, 986, 987, 988, 989, 990, 991, 992, 993, 994],
    loop: false,
    volume: 0.3548133969306946,
    pitchOctaves: 0.2083333283662796,
  },
  'dontstarve/creatures/together/stagehand/footstep': {
    bank: 'sanity',
    streams: [28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42],
    loop: false,
    volume: 0.1729816347360611,
    layers: [
      { bank: 'sfx', streams: [971, 972, 973, 974] },
      { bank: 'sanity', streams: [28, 30, 31, 32, 33, 34, 35, 36, 37, 39, 40, 41, 42] },
    ],
  },
  // lightflier.lua / SGlightflier.lua -> grotto.fev sounddefs 87+88 / 83 / 81; file_index + 1.
  'grotto/creatures/light_bug/fly_LP': {
    bank: 'grotto_sfx',
    streams: [356, 357, 358, 359, 360, 361, 362, 363, 364, 365, 366],
    loop: true,
    volume: 0.117489755153656,
    spawn: { minSeconds: 0.001, maxSeconds: 0.001, maxSpawned: 1 },
    layers: [
      {
        bank: 'grotto_sfx',
        streams: [351, 352, 353, 354, 355],
        spawn: { minSeconds: 0.001, maxSeconds: 0.001, maxSpawned: 1 },
      },
    ],
  },
  'grotto/creatures/light_bug/hit': {
    bank: 'grotto_sfx',
    streams: [347, 348, 349, 350],
    loop: false,
    volume: 0.2540972828865051,
  },
  'grotto/creatures/light_bug/death': {
    bank: 'grotto_sfx',
    streams: [341, 342, 343, 344, 345, 346],
    loop: false,
    volume: 0.2540972828865051,
  },
  // archive_centipede.lua husk playidle2 → grotto.fev sounddefs 142 + 145, two simultaneous layers over
  // electric_LP_thunderbird_DSH-001..017 (grotto_sfx file_index 317–333).
  'grotto/creatures/centipede/electricity/idle2': {
    bank: 'grotto_sfx',
    streams: [318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334],
    loop: false,
    volume: 0.4570882022380829,
    layers: [
      {
        bank: 'grotto_sfx',
        streams: [318, 319, 320, 321, 322, 323, 324, 325, 326, 327, 328, 329, 330, 331, 332, 333, 334],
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
  // SGwilson portal jump: dontstarve.fev sounddef 2210; together file_index 1487–1491.
  'dontstarve/creatures/together/toad_stool/infection_post': {
    bank: 'together',
    streams: [1488, 1489, 1490, 1491, 1492],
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
    streams: [70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93],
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
    streams: [75, 76, 77, 78, 79, 80, 81],
    loop: true,
    volume: 0.05623413249850273,
    spawn: { minSeconds: 0.5, maxSeconds: 0.7, maxSpawned: 2 },
  },
  // grass.lua → dontstarve.fev sounddef 19 → wilson file_index 115–118.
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
      { bank: 'sfx', streams: [10] },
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
    streams: [116, 117, 118, 119],
    loop: false,
    volume: 0.3981071710586548,
  },
  // cave_fern.lua picksound → dontstarve.fev sounddef 83 (Harvest_Plant.wav) → wilson file_index 66, + 1.
  'dontstarve/wilson/pickup_plants': { bank: 'wilson', streams: [67], loop: false, volume: 0.5623413324356079 },
  // SGwilson.lua dolongaction → dontstarve.fev sounddefs 1758/1759, two layers.
  // Short whooshes are triggered by build_loop cycles; raw sample looping repeats too quickly.
  'dontstarve/wilson/make_trap': {
    bank: 'wilson',
    streams: [71, 72, 73, 74, 75],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.02500000037252903,
    fadeOut: 0.2,
    spawn: { minSeconds: 0, maxSeconds: 0.01, maxSpawned: 1 },
    layers: [
      { bank: 'wilson', streams: [76, 77, 78, 79, 80], spawn: { minSeconds: 0, maxSeconds: 0.1, maxSpawned: 1 } },
    ],
  },
  // flower_cave.lua onpickedfn → dontstarve.fev sounddef 1023 → wilson file_index 66.
  'dontstarve/wilson/pickup_lightbulb': {
    bank: 'wilson',
    streams: [67],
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
  'dontstarve/common/cookingpot_close': { bank: 'common', streams: [340], loop: false, volume: 0.25118863582611084 },
  'dontstarve/common/cookingpot_finish': { bank: 'common', streams: [301], loop: false, volume: 0.3548133969306946 },
  // torch.lua → dontstarve.fev sound definitions 42/44 → file_index + 1.
  'dontstarve/wilson/torch_swing': { bank: 'wilson', streams: [95, 96], loop: false, volume: 0.2818382978439331 },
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
    layers: [{ bank: 'grotto_sfx', streams: [545, 546, 547, 548, 549, 550, 551, 552, 553, 554, 555, 556] }],
  },
  // fire.lua → dontstarve.fev sounddefs 1762 / 1765 / 1766, three simultaneous layers.
  'dontstarve/common/campfire': {
    bank: 'common',
    streams: [149, 150, 151, 152],
    loop: true,
    layers: [
      { bank: 'common', streams: [153, 154, 155, 156] },
      { bank: 'common', streams: [158, 159, 160, 161] },
    ],
  },
  // fire.lua firelevels 5–6 → dontstarve.fev sounddef 78 → common file_index 324 and 157–159 (+ 1).
  'dontstarve/common/forestfire': {
    bank: 'common',
    streams: [325, 158, 159, 160],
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
  // tent.lua → dontstarve.fev sounddefs 1334 (eleven tent_sleep_loop variants, sfx file_index 394–404), 171 and 172.
  'dontstarve/common/tent_sleep': {
    bank: 'sfx',
    streams: [395, 396, 397, 398, 399, 400, 401, 402, 403, 404, 405],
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
    streams: [309, 310, 311, 312, 313, 314, 315, 316],
    loop: false,
    volume: 0.5623413324356079,
  },
  'dontstarve/movement/slip_fall_whoop': {
    bank: 'sfx',
    streams: [332, 333, 334, 335],
    loop: false,
    volume: 0.2818382978439331,
    fadeOut: 0.2,
  },
  'dontstarve/movement/slip_fall_thud': {
    bank: 'sfx',
    streams: [336, 337, 338, 339, 340],
    loop: false,
    volume: 0.2818382978439331,
    fadeOut: 0.2,
  },
  'dontstarve/characters/wilson/hurt': {
    bank: 'wilson',
    streams: [107, 108, 109],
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
  // statueruins.lua / atrium_statue.lua DoFx → dontstarve.fev sounddef 908 (ghost_spawn), common file_index 204 + 1.
  'dontstarve/common/ghost_spawn': { bank: 'common', streams: [205], loop: false, volume: 0.3162277638912201 },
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
  // fx.lua die_fx → dontstarve.fev common/deathpoof (sounddef 476, common file_index 186) + 1.
  'dontstarve/common/deathpoof': { bank: 'common', streams: [187], loop: false, volume: 0.25118863582611084 },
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
    streams: [115],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.0833333358168602,
  },
  'dontstarve/wilson/dig': { bank: 'wilson', streams: [64, 65, 66], loop: false, volume: 0.5623413324356079 },
  // SGwilson.lua pour → farming.fev common/watering_can/use → farming file_index 152–155.
  'farming/common/watering_can/use': {
    bank: 'farming',
    streams: [153, 154, 155, 156],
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
  // file_index + 1. headbutt (sounddef 67, bank stuff) belongs to the unported attack timeline.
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
    streams: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24],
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
    streams: [14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25],
    loop: false,
    volume: 0.07079457491636276,
    pitchOctaves: 0.0,
    spawn: { minSeconds: 0.001, maxSeconds: 0.001, maxSpawned: 2 },
  },
  // FEV simple-event pitch is -0.25 octaves (sniff: 0); its sounddef spawns every 700-720 ms, and SGmole's sleeping
  // state kills it 15 frames after starting it, so one sample sounds per sleep_loop.
  'dontstarve_DLC001/creatures/mole/sleep': {
    bank: 'mole',
    streams: [14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25],
    loop: false,
    volume: 0.07079457491636276,
    pitchOctaves: -0.25,
    spawn: { minSeconds: 0.7, maxSeconds: 0.72, maxSpawned: 1 },
  },
  // farmplantable.lua / SGwilson.lua → dontstarve.fev (file_index + 1).
  // fertilizer.lua → dontstarve.fev common/fertilize, sounddef 1300, sfx file_index 122–125.
  'dontstarve/common/fertilize': {
    bank: 'sfx',
    streams: [123, 124, 125, 126],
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
    volume: 0.5623413324356079,
    pitchOctaves: -0.0416666679084301,
  },
  'dontstarve/wilson/plant_seeds': { bank: 'wilson', streams: [23], loop: false, volume: 0.19952623546123505 },
  'dontstarve/common/farm_harvestable': { bank: 'common', streams: [82], loop: false, volume: 0.3548133969306946 },
  'dontstarve/wilson/eat': {
    bank: 'wilson',
    streams: [112, 113, 114],
    loop: false,
    volume: 0.5623413324356079,
    spawn: { minSeconds: 0.038, maxSeconds: 0.6, maxSpawned: 1 },
  },
  // SGwilson.lua DoEatSound → dontstarve.fev sounddef 1712 → sfx file_index 1286.
  'dontstarve/wilson/sip': { bank: 'sfx', streams: [1287], loop: false, volume: 0.25118863582611084 },
  // phonograph.lua → dontstarve.fev → gramaphone banks (file_index + 1).
  'dontstarve/music/gramaphone_ragtime': {
    bank: 'gramaphone',
    streams: [10],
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
    streams: [7],
    loop: true,
    volume: 0.25118863582611084,
    fadeOut: 2,
  },
  'dontstarve/music/gramaphone_efs': {
    bank: 'gramaphone',
    streams: [9],
    loop: true,
    volume: 0.25118863582611084,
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
    streams: [12],
    loop: false,
    volume: 0.25118863582611084,
    fadeOut: 2,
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
    streams: [9],
    loop: false,
    volume: 0.10715193301439285,
    layers: [{ bank: 'farming', streams: [10] }],
  },
  'dontstarve/common/staff_star_create': { bank: 'common', streams: [273], loop: false, volume: 0.5011872053146362 },
  'dontstarve/common/staff_star_LP': {
    bank: 'common',
    streams: [274],
    loop: true,
    volume: 0.1258925348520279,
    spawn: { minSeconds: 0.2, maxSeconds: 0.4, maxSpawned: 3 },
  },
  'dontstarve/wilson/use_gemstaff': { bank: 'common', streams: [284], loop: false, volume: 0.2818382978439331 },
  'dontstarve/common/staffteleport': { bank: 'common', streams: [284], loop: false, volume: 0.5011872053146362 },
  // freezable / commonstates frozen states, shatter.lua and SGwilson's ice staff swing → dontstarve.fev sounddefs 511, 512
  // (freeze_thaw_LP_V2, looped under the "thawing" name), 530 and 561; file_index + 1.
  'dontstarve/common/freezecreature': {
    bank: 'common',
    streams: [342],
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: -0.125,
  },
  'dontstarve/common/freezethaw': {
    bank: 'common',
    streams: [343],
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
    streams: [1278, 1279, 1280],
    loop: false,
    volume: 0.42904219031333923,
    pitchOctaves: 0.0,
  },
  // dragonfurnace.lua → dontstarve.fev: fire_LP is sounddefs 2207 / 2208 / 2209, three simultaneous looping layers
  // (DSS_Chiminea_Fire_layer1..3, together file_index 1159–1161); place is sounddef 1365 (file_index 1162); light is
  // sounddef 1886 (dragonfly_hurt_voice_1..5, together file_index 0–4) over 2083 (fireball_explo, sfx 1259) and 2087
  // (firestaff_swing_1..4, sfx 1260–1263).
  'dontstarve/common/together/dragonfly_furnace/fire_LP': {
    bank: 'together',
    streams: [1160],
    loop: true,
    volume: 0.36391502618789673,
    pitchOctaves: -0.1041666641831398,
    fadeOut: 0.2,
    layers: [
      { bank: 'together', streams: [1161] },
      { bank: 'together', streams: [1162] },
    ],
  },
  'dontstarve/common/together/dragonfly_furnace/place': {
    bank: 'together',
    streams: [1163],
    loop: false,
    volume: 0.5623413324356079,
    pitchOctaves: 0.02083333395421505,
  },
  'dontstarve/common/together/dragonfly_furnace/light': {
    bank: 'together',
    streams: [1, 2, 3, 4, 5],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.1041666641831398,
    layers: [
      { bank: 'sfx', streams: [1260] },
      { bank: 'sfx', streams: [1261, 1262, 1263, 1264] },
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
    streams: [60, 61, 62],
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
    volume: 0.5011872053146362,
    pitchOctaves: 0.4166666567325592,
  },
  // trident.lua / SGwilson.lua play_strum and fx.lua crab_king_waterspout → hookline_2.fev sounddefs 43 / 32
  // (trident_gnarwail_DST-001..003 at file_index 302–304; waterspike_V2_crabking_DST-001..015 at 286–300), each + 1.
  'hookline_2/characters/trident_attack': {
    bank: 'hookline_2',
    streams: [303, 304, 305],
    loop: false,
    volume: 0.2426610141992569,
  },
  'hookline_2/creatures/boss/crabking/waterspout': {
    bank: 'hookline_2',
    streams: [287, 288, 289, 290, 291, 292, 293, 294, 295, 296, 297, 298, 299, 300, 301],
    loop: false,
    volume: 0.3981071710586548,
  },
  // staff.lua → dontstarve.fev sounddefs 926 / 980 / 981 / 982, file_index + 1.
  'dontstarve/common/staff_dissassemble': { bank: 'common', streams: [272], loop: false, volume: 0.5011872053146362 },
  'dontstarve/common/destroy_magic': { bank: 'common', streams: [189], loop: false, volume: 0.7079457640647888 },
  'dontstarve/common/destroy_clothing': { bank: 'common', streams: [188], loop: false, volume: 0.5623413324356079 },
  'dontstarve/common/destroy_tool': { bank: 'common', streams: [190], loop: false, volume: 0.7079457640647888 },
  // staff.lua onfinished → sounddef 917 → gem_shatter.wav, zero-based file_index 202.
  'dontstarve/common/gem_shatter': { bank: 'common', streams: [203], loop: false, volume: 0.3548133969306946 },
  // FEV has three simultaneous layers, each with one sound definition.
  'dontstarve/common/staff_coldlight_LP': {
    bank: 'sfx',
    streams: [796],
    loop: true,
    volume: 0.229086771607399,
    fadeOut: 0.4,
    layers: [
      { bank: 'sfx', streams: [797] },
      { bank: 'common', streams: [158] },
    ],
  },
  'dontstarve/wilson/hit': {
    bank: 'sfx',
    streams: [423, 424],
    loop: false,
    volume: 0.25118863582611084,
    pitchOctaves: 0.0416666679084301,
  },
  // armor_snurtleshell.lua / SGwilson.lua shell_enter → dontstarve.fev movement/foley/hideshell: sounddef 859 (impact_shell_4.wav), sfx file_index 143.
  'dontstarve/movement/foley/hideshell': {
    bank: 'sfx',
    streams: [144],
    loop: false,
    volume: 0.223872110247612,
    pitchOctaves: -0.25,
  },
  // armor_snurtleshell.lua OnBlocked → dontstarve.fev wilson/hit_armour: two simultaneous layers, sounddef 1763
  // (chop_tree_V2_1..3, common file_index 336–338) and 1768 (chop_tree_1..5, 331–335), file_index + 1.
  'dontstarve/wilson/hit_armour': {
    bank: 'common',
    streams: [337, 338, 339],
    loop: false,
    volume: 0.5623413324356079,
    layers: [{ bank: 'common', streams: [332, 333, 334, 335, 336] }],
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
    streams: [337, 339, 338],
    loop: false,
    volume: 0.5623413324356079,
    layers: [{ bank: 'sfx', streams: [1246, 1247, 1248, 1249, 1237, 1242, 1243, 1244, 1245, 1238, 1239, 1240, 1241] }],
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
  // mushtree.lua / mushtree_moon.lua → dontstarve.fev wilson/use_axe_mushroom: sounddef 2183, sfx file_index 1252–1254, each + 1.
  'dontstarve/wilson/use_axe_mushroom': {
    bank: 'sfx',
    streams: [1253, 1254, 1255],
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
    streams: [291, 292, 293, 294],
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
    streams: [303, 304, 305],
    loop: false,
    volume: 0.5011872053146362,
  },
  // moonbutterfly.lua / moontree.lua → dontstarve.fev sounddefs 91 / 92 / 130, file_index + 1.
  'dontstarve/wilson/plant_tree': { bank: 'wilson', streams: [24], loop: false, volume: 0.25118863582611084 },
  'dontstarve/forest/treeGrow': { bank: 'forest', streams: [6], loop: false, volume: 0.2818382978439331 },
  'dontstarve/forest/treeGrowFromWilt': { bank: 'forest', streams: [8], loop: false, volume: 0.2818382978439331 },
  // marbleshrub.lua statedata → dontstarve.fev common/together/marble_shrub/grow and wilt_to_grow: Tree_grow / Tree_wilttogrow
  // (forest file_index 5 / 7), DST_Meat_Effigy_Attune_on (together 1429) and spiderqueen_footstep_1..4 (spider 122–125), each + 1.
  'dontstarve/common/together/marble_shrub/grow': {
    bank: 'forest',
    streams: [6],
    loop: false,
    volume: 0.45185595750808716,
    layers: [
      { bank: 'together', streams: [1430] },
      { bank: 'spider', streams: [123, 124, 125, 126] },
    ],
  },
  'dontstarve/common/together/marble_shrub/wilt_to_grow': {
    bank: 'forest',
    streams: [8],
    loop: false,
    volume: 0.4623810350894928,
    layers: [
      { bank: 'together', streams: [1430] },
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
    volume: 0.7079457640647888,
  },
  'dontstarve/common/lightning_rod_craft': { bank: 'common', streams: [181], loop: false, volume: 0.5623413324356079 },
  // SGwormhole.lua → dontstarve.fev sounddefs 464 / 465 (teleportworm_open / _close, common file_index 285 / 284) and
  // 1775 (teleportworm_idle_LP, sfx file_index 390), each + 1, with the events' volumes. The idle event's second layer,
  // sounddef 1776, spawns one of teleportworm_idle_brth_1..3 (sfx file_index 391–393) every 1.6 s.
  'dontstarve/common/teleportworm/open': { bank: 'common', streams: [286], loop: false, volume: 0.5011872053146362 },
  'dontstarve/common/teleportworm/close': { bank: 'common', streams: [285], loop: false, volume: 0.5011872053146362 },
  // wormhole.lua OnActivate / StartTravelSound and player_classified OnWormholeTravelDirty → dontstarve.fev sounddefs 470
  // (teleportworm_swallow, common file_index 286) and 466 (teleportworm_travel, common file_index 287), each + 1.
  'dontstarve/common/teleportworm/swallow': { bank: 'common', streams: [287], loop: false, volume: 0.2818382978439331 },
  'dontstarve/common/teleportworm/travel': { bank: 'common', streams: [288], loop: false, volume: 0.2818382978439331 },
  'dontstarve/common/teleportworm/idle': {
    bank: 'sfx',
    streams: [391],
    loop: true,
    volume: 0.25118863582611084,
    fadeOut: 0.2,
    layers: [{ bank: 'sfx', streams: [392, 393, 394], spawn: { minSeconds: 1.6, maxSeconds: 1.6, maxSpawned: 1 } }],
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
    streams: [104, 111, 112],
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
  // sculptingtable.lua onbuilt → dontstarve.fev sounddef sfx/together/sculpting_table/sculpting_station_craft-01.wav → sfx stream 910.
  'dontstarve/common/together/sculpting_table/craft': {
    bank: 'sfx',
    streams: [910],
    loop: false,
    volume: 0.5623413324356079,
  },
  // sculptingtable.lua onturnon -> dontstarve.fev sounddef 1373, sfx file_index 910.
  'dontstarve/common/together/sculpting_table/proximity_LP': {
    bank: 'sfx',
    streams: [911],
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
          869, 894, 870, 871, 872, 873, 874, 875, 876, 877, 878, 879, 880, 881, 882, 883, 884, 885, 886, 887, 888, 889,
          890, 891, 892, 893,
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
    streams: [89, 90, 91, 92, 93, 94, 95, 96],
    loop: false,
    volume: 0.4390358626842499,
    pitchOctaves: -0.1041666641831398,
    layers: [
      { bank: 'turnoftides', streams: [97, 98, 99, 100, 101, 102, 103, 104] },
      { bank: 'turnoftides', streams: [40, 41] },
      {
        bank: 'turnoftides',
        streams: [
          869, 894, 870, 871, 872, 873, 874, 875, 876, 877, 878, 879, 880, 881, 882, 883, 884, 885, 886, 887, 888, 889,
          890, 891, 892, 893,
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
      { bank: 'turnoftides', streams: [97, 98, 99, 100, 101, 102, 103, 104] },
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
  // 2367 (water_movement_1..5) and 2366 (place), together file_index 1324–1328, 1336–1341 (+ 1).
  'dontstarve/common/together/moondial/fill': {
    bank: 'together',
    streams: [1325, 1326, 1327, 1328],
    loop: false,
    volume: 0.1258925348520279,
  },
  // moon_fissure.lua delayed_transition → turnoftides.fev common/together/moon_fissure/crack_open: sounddef 54,
  // crack_open_moon_fissure_DST-001..006, turnoftides file_index 690–695 (+ 1).
  'turnoftides/common/together/moon_fissure/crack_open': {
    bank: 'turnoftides',
    streams: [691, 692, 693, 694, 695, 696],
    loop: false,
    volume: 0.3162277638912201,
  },
  // moon_altar.lua places the three pieces and starts, uses and stops its prototyper.
  'hookline_2/common/moon_alter/idol/place1': {
    bank: 'hookline_2',
    streams: [388],
    loop: false,
    volume: 0.3935500681400299,
  },
  'hookline_2/common/moon_alter/idol/place2': {
    bank: 'hookline_2',
    streams: [389],
    loop: false,
    volume: 0.3935500681400299,
  },
  'hookline_2/common/moon_alter/idol/place3': {
    bank: 'hookline_2',
    streams: [390],
    loop: false,
    volume: 0.3935500681400299,
  },
  'hookline_2/common/moon_alter/idol/prox_pre': {
    bank: 'hookline_2',
    streams: [393],
    loop: false,
    volume: 0.19054606556892395,
  },
  'hookline_2/common/moon_alter/idol/prox_pst': {
    bank: 'hookline_2',
    streams: [392],
    loop: false,
    volume: 0.19054606556892395,
  },
  'hookline_2/common/moon_alter/idol/use': {
    bank: 'hookline_2',
    streams: [396, 398, 397],
    loop: false,
    volume: 0.21134890615940094,
    pitchOctaves: -0.1041666641831398,
  },
  'hookline_2/common/moon_alter/idol/LP': {
    bank: 'hookline_2',
    streams: [385],
    loop: true,
    volume: 0.6060382127761841,
    fadeOut: 0.8,
    layers: [
      { bank: 'hookline_2', streams: [386] },
      { bank: 'hookline_2', streams: [387] },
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
    streams: [493, 494, 495, 496],
    loop: false,
    volume: 0.3162277638912201,
  },
  'turnoftides/common/together/water/hotspring/small_splash': {
    bank: 'turnoftides',
    streams: [279, 280, 281, 282, 283, 284, 285, 286, 287, 288, 289, 290, 291, 292, 293],
    loop: false,
    volume: 0.3162277638912201,
  },
  'turnoftides/common/together/water/hotspring/bathbomb': {
    bank: 'turnoftides',
    streams: [497, 498, 499, 500, 501],
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/common/together/moondial/full_LP': {
    bank: 'together',
    streams: [1329],
    loop: true,
    volume: 0.21232444047927856,
    fadeOut: 0.2,
  },
  'dontstarve/common/together/moondial/water_movement': {
    bank: 'together',
    streams: [1338, 1339, 1340, 1341, 1342],
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/common/together/moondial/craft': {
    bank: 'together',
    streams: [1337],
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
        streams: [857, 859, 861, 862, 863, 864, 865, 847, 848, 849, 850, 851, 852, 853, 854, 855, 856, 858],
      },
    ],
  },
  // moonbase.lua OnRepaired → dontstarve.fev sounddefs 2380 / 2354 / 2319, three simultaneous layers.
  'dontstarve/common/together/moonbase/repair': {
    bank: 'wilson',
    streams: [124],
    loop: false,
    layers: [
      {
        bank: 'sfx',
        streams: [846, 857, 859, 860, 861, 862, 863, 864, 865, 847, 848, 849, 850, 851, 852, 853, 854, 855, 856, 858],
      },
      { bank: 'sfx', streams: [1274] },
    ],
  },
  // positronbeam.lua → FEV defs 2154–2156 (same file, adjacent intensity bands) + 2344.
  // FEV layer 1 volume envelope, EPRP points 357–359; layer 0 has no envelope.
  'dontstarve/common/together/moonbase/beam': {
    bank: 'sfx',
    streams: [790],
    loop: true,
    volume: 0.17338040471076965,
    fadeOut: 0.8,
    layers: [{ bank: 'sfx', streams: [794] }],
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
    streams: [792],
    loop: false,
    volume: 0.3981071710586548,
    pitchOctaves: 0.1041666641831398,
  },
  'dontstarve/common/together/moonbase/beam_stop': {
    bank: 'sfx',
    streams: [795],
    loop: false,
    volume: 0.3981071710586548,
  },
  'dontstarve/common/together/moonbase/beam_stop_fail': {
    bank: 'sfx',
    streams: [793],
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
    streams: [25],
    loop: true,
    volume: 0.3981071710586548,
    fadeOut: 2,
  },
  'dontstarve/music/music_epicfight_moonbase_b': {
    bank: 'music',
    streams: [26],
    loop: true,
    volume: 0.3981071710586548,
    fadeOut: 2,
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
  'dontstarve/common/destroy_stone': { bank: 'common', streams: [61], loop: false, volume: 0.7079457640647888 },
  'dontstarve/common/destroy_straw': { bank: 'common', streams: [63], loop: false, volume: 0.5623413324356079 },
  // butterfly.lua OnWorked → FEV sounddef 183 → zero-based file_index 21–23.
  'dontstarve/common/butterfly_trap': {
    bank: 'common',
    streams: [22, 23, 24],
    loop: false,
    volume: 0.3548133969306946,
  },
  // birdcage.lua → dontstarve.fev sounddefs 307 (bird_wingflap_1..6, birds file_index 25–30) and 1338 (Birdcage_craft, sfx file_index 345).
  'dontstarve/birds/wingflap_cage': {
    bank: 'birds',
    streams: [26, 27, 28, 29, 30, 31],
    loop: false,
    volume: 0.016884958371520042,
  },
  'dontstarve/common/birdcage_craft': { bank: 'sfx', streams: [346], loop: false, volume: 0.5623413324356079 },
  // birds.lua BIRD_SOUNDS.chirp → sounddefs 304 / 305 / 306 (birds) and 2175 (together canary_chirp_dst_1..12), file_index + 1.
  'dontstarve/birds/chirp_crow': { bank: 'birds', streams: [14, 15, 16], loop: false, volume: 0.03780071437358856 },
  'dontstarve/birds/chirp_robin': { bank: 'birds', streams: [4, 5, 6], loop: false, volume: 0.03780071437358856 },
  'dontstarve/birds/chirp_junco': { bank: 'birds', streams: [1, 2, 3], loop: false, volume: 0.03780071437358856 },
  'dontstarve/birds/chirp_canary': {
    bank: 'together',
    streams: [748, 749, 750, 751, 752, 753, 754, 755, 756, 757, 758, 759],
    loop: false,
    volume: 0.031081359833478928,
  },
  // birdcage.lua DoSickAnimationTask → dontstarve.fev sounddef 1370 (canary_cough_dst_1..6).
  'dontstarve/creatures/together/canary/cough': {
    bank: 'together',
    streams: [760, 761, 762, 763, 764, 765],
    loop: false,
    volume: 0.3162277638912201,
  },
  // birds.lua BIRD_SOUNDS.death → sounddefs 3171+3170 / 3169+3170 / 3196+3170 (chirp over bird_fall_drop_dead, sfx file_index 126–128)
  // and 2177+1370 (canary_death_2 over canary_cough_dst_4..6, together file_index 762–766).
  'dontstarve/birds/death_crow': {
    bank: 'birds',
    streams: [14, 15, 16],
    loop: false,
    volume: 0.5011872053146362,
    layers: [{ bank: 'sfx', streams: [127, 128, 129] }],
  },
  'dontstarve/birds/death_robin': {
    bank: 'birds',
    streams: [4, 5, 6],
    loop: false,
    volume: 0.3548133969306946,
    layers: [{ bank: 'sfx', streams: [127, 128, 129] }],
  },
  'dontstarve/birds/death_junco': {
    bank: 'birds',
    streams: [1, 2, 3],
    loop: false,
    volume: 0.5011872053146362,
    layers: [{ bank: 'sfx', streams: [127, 128, 129] }],
  },
  'dontstarve/birds/death_canary': {
    bank: 'together',
    streams: [766, 767],
    loop: false,
    volume: 0.018302060663700104,
    layers: [{ bank: 'together', streams: [763, 764, 765] }],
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
  // birds.lua health.murdersound → sounddef 168 (Impact_bloody_short_1..4, sfx file_index 418–421).
  'dontstarve/wilson/hit_animal': {
    bank: 'sfx',
    streams: [419, 420, 421, 422],
    loop: false,
    volume: 0.2818382978439331,
  },
  // bundle.lua OnWrapped / OnUnwrapped → dontstarve.fev common/together/packaged (together file_index 1453).
  'dontstarve/common/together/packaged': {
    bank: 'together',
    streams: [1453],
    loop: false,
    volume: 0.223872110247612,
    pitchOctaves: -0.1041666641831398,
  },
  // bundle.lua skin_wrap_sound of bundle_metal → skin_sfx.fev common/bundle_metal_wrap (skin_sfx file_index 12).
  'skin_sfx/common/bundle_metal_wrap': {
    bank: 'skin_sfx',
    streams: [12],
    loop: false,
    volume: 0.2426610141992569,
  },
  // SGwilson.lua bedroll → dontstarve.fev wilson/use_bedroll (sfx file_index 345).
  'dontstarve/wilson/use_bedroll': {
    bank: 'sfx',
    streams: [345],
    loop: false,
    volume: 0.1412537544965744,
  },
  // SGwilson.lua shave → dontstarve.fev sounddef 82 (sfx/wilson/Shave_1..6.wav) → wilson file_index 87–92.
  'dontstarve/wilson/shave_LP': {
    bank: 'wilson',
    streams: [88, 89, 90, 91, 92, 93],
    loop: true,
    volume: 0.3162277638912201,
    fadeOut: 0.2,
    spawn: { minSeconds: 0.4, maxSeconds: 0.52, maxSpawned: 1 },
  },
  // SGwilson.lua toolbroke → dontstarve.fev sounddef 65 (sfx/wilson/Tool_Break.wav) → wilson file_index 93.
  'dontstarve/wilson/use_break': { bank: 'wilson', streams: [94], loop: false, volume: 0.19952623546123505 },
  'dontstarve/wilson/use_pick_rock': { bank: 'wilson', streams: [124], loop: false, volume: 0.4466835856437683 },
  // rock_break_fx.lua → dontstarve.fev sounddef 84 → wilson file_index 24 (Stone_break.wav).
  'dontstarve/wilson/rock_break': { bank: 'wilson', streams: [25], loop: false, volume: 0.25118863582611084 },
  'dontstarve/common/icebox_open': { bank: 'sfx', streams: [383], loop: false, volume: 0.5623413324356079 },
  'dontstarve/common/icebox_close': { bank: 'sfx', streams: [382], loop: false, volume: 0.5623413324356079 },
  'dontstarve/wilson/chest_open': { bank: 'wilson', streams: [15], loop: false, volume: 0.3981071710586548 },
  'dontstarve/wilson/chest_close': { bank: 'wilson', streams: [14], loop: false, volume: 0.3981071710586548 },
  // SGwilson.lua attack / quicktele → dontstarve.fev sounddef 39 (attack_whoosh_weapon_1..4), sfx file_index 1229–1232.
  'dontstarve/wilson/attack_weapon': {
    bank: 'sfx',
    streams: [1230, 1231, 1232, 1233],
    loop: false,
    volume: 0.12661932408809662,
  },
  // SGwilson.lua attack, firestaff → dontstarve.fev sounddef 624 (firestaff_swing_1..4) → sfx file_index 1260–1263.
  'dontstarve/wilson/attack_firestaff': {
    bank: 'sfx',
    streams: [1261, 1262, 1263, 1264],
    loop: false,
    volume: 0.3162277638912201,
  },
  // staff.lua onattack_red → sounddef 625 (fireball_explo.wav) → sfx file_index 1259.
  'dontstarve/wilson/fireball_explo': { bank: 'sfx', streams: [1260], loop: false, volume: 0.3162277638912201 },
  // SGwilson.lua attack punch / toolpunch → dontstarve.fev sounddef 441 → sfx file_index 1220–1223.
  'dontstarve/wilson/attack_whoosh': {
    bank: 'sfx',
    streams: [1221, 1222, 1223, 1224],
    loop: false,
    volume: 0.12302687764167786,
  },
  // SGwilson.lua attack, "shadow" weapons → sounddef 513 → sfx file_index 1224–1228.
  'dontstarve/wilson/attack_nightsword': {
    bank: 'sfx',
    streams: [1225, 1226, 1227, 1228, 1229],
    loop: false,
    volume: 0.43651583790779114,
  },
  'dontstarve/common/together/reskin_tool': {
    bank: 'sfx',
    streams: [827, 828, 829, 830, 831, 832],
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
    streams: [356],
    loop: true,
    layers: [
      { bank: 'sfx', streams: [357] },
      { bank: 'sfx', streams: [358] },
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
    streams: [481, 482, 483, 484],
    loop: false,
    volume: 0.3162277638912201,
  },
  'dontstarve/common/use_book_close': {
    bank: 'sfx',
    streams: [347, 348, 349, 350],
    loop: false,
    volume: 0.3162277638912201,
  },
  // SGwilson.lua play_flute → dontstarve.fev wilson/flute_LP → sounddef 88 → wilson ReedFlute_1..7 (file_index 80–86).
  // Sounddef 88 chooses a different note on each spawn, every 340–400 ms, with at most 5 at once.
  'dontstarve/wilson/flute_LP': {
    bank: 'wilson',
    streams: [81, 82, 83, 84, 85, 86, 87],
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
    streams: [303, 304, 305],
    loop: false,
    volume: 0.3548133969306946,
  },
  'dontstarve/common/fishingpole_baitsplash': {
    bank: 'common',
    streams: [302],
    loop: false,
    volume: 0.3548133969306946,
  },
  'dontstarve/common/fishingpole_fishinwater': {
    bank: 'common',
    streams: [306, 307, 308],
    loop: false,
    volume: 0.3235936462879181,
    spawn: { minSeconds: 0.015, maxSeconds: 0.05, maxSpawned: 3 },
  },
  'dontstarve/common/fishingpole_fishcaught': {
    bank: 'common',
    streams: [309, 310, 311],
    loop: false,
    volume: 0.3548133969306946,
  },
  'dontstarve/common/fishingpole_fishland': {
    bank: 'common',
    streams: [312, 313, 314],
    loop: false,
    volume: 0.040738027542829514,
  },
  'dontstarve/common/fishingpole_lostrod': { bank: 'common', streams: [316], loop: false, volume: 0.3548133969306946 },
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
    volume: 0.248313307762146,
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
    streams: [257, 258, 259, 260],
    loop: false,
    volume: 0.03548133745789528,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_carpet_large': {
    bank: 'sfx',
    streams: [257, 258, 259, 260],
    loop: false,
    volume: 0.03548133745789528,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_carpet_small': {
    bank: 'sfx',
    streams: [257, 258, 259, 260],
    loop: false,
    volume: 0.02818382903933525,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_cavesbridge': {
    bank: 'sfx',
    streams: [158, 159, 160, 161, 162, 154, 155, 156, 157],
    loop: false,
    volume: 0.223872110247612,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_cavesbridge_large': {
    bank: 'sfx',
    streams: [159, 160, 161, 162, 154, 155, 156, 157, 158],
    loop: false,
    volume: 0.5011872053146362,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_cavesbridge_small': {
    bank: 'sfx',
    streams: [158, 159, 160, 161, 162, 154, 155, 156, 157],
    loop: false,
    volume: 0.3548133969306946,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_dirt': {
    bank: 'sfx',
    streams: [261, 262, 263, 264],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_dirt_large': {
    bank: 'sfx',
    streams: [261, 262, 263, 264],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_dirt_small': {
    bank: 'sfx',
    streams: [261, 262, 263, 264],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_grass': {
    bank: 'sfx',
    streams: [265, 266, 267, 268],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_grass_large': {
    bank: 'sfx',
    streams: [265, 266, 267, 268],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_grass_small': {
    bank: 'sfx',
    streams: [265, 266, 267, 268],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_horseshoes': {
    bank: 'sfx',
    streams: [303, 304, 305, 306, 307, 308, 302],
    loop: false,
    volume: 0.223872110247612,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_ice': {
    bank: 'sfx',
    streams: [269, 270, 271],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_ice_large': {
    bank: 'sfx',
    streams: [269, 270, 271],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_ice_small': {
    bank: 'sfx',
    streams: [269, 270, 271],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_iceslab': {
    bank: 'sfx',
    streams: [319, 320, 321, 322, 323, 324, 317, 318],
    loop: false,
    volume: 0.5623413324356079,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_iceslab_large': {
    bank: 'sfx',
    streams: [317, 318, 319, 320, 321, 322, 323, 324],
    loop: false,
    volume: 0.7943282127380371,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_iceslab_small': {
    bank: 'sfx',
    streams: [317, 318, 319, 320, 321, 322, 323, 324],
    loop: false,
    volume: 0.3162277638912201,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_marble': {
    bank: 'sfx',
    streams: [272, 273, 274, 275],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_marble_large': {
    bank: 'sfx',
    streams: [272, 273, 274, 275],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_marble_small': {
    bank: 'sfx',
    streams: [272, 273, 274, 275],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_marsh': {
    bank: 'sfx',
    streams: [1216, 1217, 1218, 1219, 1220],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_marsh_large': {
    bank: 'sfx',
    streams: [1216, 1217, 1218, 1219, 1220],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_marsh_small': {
    bank: 'sfx',
    streams: [1216, 1217, 1218, 1219, 1220],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_moss': {
    bank: 'sfx',
    streams: [276, 277, 278, 279],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_moss_large': {
    bank: 'sfx',
    streams: [276, 277, 278, 279],
    loop: false,
    volume: 0.11220184713602066,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_moss_small': {
    bank: 'sfx',
    streams: [276, 277, 278, 279],
    loop: false,
    volume: 0.07943282276391983,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_mud': {
    bank: 'sfx',
    streams: [280, 281, 282, 283],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_mud_large': {
    bank: 'sfx',
    streams: [280, 281, 282, 283],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_mud_small': {
    bank: 'sfx',
    streams: [280, 281, 282, 283],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_sand': {
    bank: 'sfx',
    streams: [261],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_sand_large': {
    bank: 'sfx',
    streams: [261],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_sand_small': {
    bank: 'sfx',
    streams: [261],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_snow': {
    bank: 'sfx',
    streams: [284, 285, 286],
    loop: false,
    volume: 0.11220184713602066,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_snow_large': {
    bank: 'sfx',
    streams: [284, 285, 286],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_snow_small': {
    bank: 'sfx',
    streams: [284, 285, 286],
    loop: false,
    volume: 0.07943282276391983,
    pitchOctaves: 0.375,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_tallgrass': {
    bank: 'sfx',
    streams: [287, 288, 289, 290],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_tallgrass_large': {
    bank: 'sfx',
    streams: [287, 288, 289, 290],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_tallgrass_small': {
    bank: 'sfx',
    streams: [287, 288, 289, 290],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_wagdock': {
    bank: 'sfx',
    streams: [783, 784, 785, 782, 343, 344, 341, 342],
    loop: false,
    volume: 0.2818382978439331,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_wagdock_large': {
    bank: 'sfx',
    streams: [783, 784, 785, 782, 343, 344, 341, 342],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_wagdock_small': {
    bank: 'sfx',
    streams: [788, 789, 786, 787, 343, 344, 341, 342],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_water': {
    bank: 'sfx',
    streams: [261],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_water_large': {
    bank: 'sfx',
    streams: [261],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_water_small': {
    bank: 'sfx',
    streams: [261],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_web': {
    bank: 'sfx',
    streams: [291, 292, 293],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_web_large': {
    bank: 'sfx',
    streams: [291, 292, 293],
    loop: false,
    volume: 0.11220184713602066,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_web_small': {
    bank: 'sfx',
    streams: [291, 292, 293],
    loop: false,
    volume: 0.07943282276391983,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_wood': {
    bank: 'sfx',
    streams: [294, 295, 296, 297],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_wood_large': {
    bank: 'sfx',
    streams: [294, 295, 296, 297],
    loop: false,
    volume: 0.2818382978439331,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_wood_small': {
    bank: 'sfx',
    streams: [294, 295, 296, 297],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_woods': {
    bank: 'sfx',
    streams: [298, 299, 300, 301],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_woods_large': {
    bank: 'sfx',
    streams: [298, 299, 300, 301],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/run_woods_small': {
    bank: 'sfx',
    streams: [298, 299, 300, 301],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_carpet': {
    bank: 'sfx',
    streams: [257, 258, 259, 260],
    loop: false,
    volume: 0.03548133745789528,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_carpet_large': {
    bank: 'sfx',
    streams: [257, 258, 259, 260],
    loop: false,
    volume: 0.03548133745789528,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_carpet_small': {
    bank: 'sfx',
    streams: [257, 258, 259, 260],
    loop: false,
    volume: 0.025118865072727203,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_cavesbridge': {
    bank: 'sfx',
    streams: [153, 160, 161, 162, 154, 155, 156, 157, 158, 159],
    loop: false,
    volume: 0.19952623546123505,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_cavesbridge_large': {
    bank: 'sfx',
    streams: [157, 158, 159, 160, 161, 162, 154, 155, 156],
    loop: false,
    volume: 0.15848931670188904,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_cavesbridge_small': {
    bank: 'sfx',
    streams: [157, 158, 159, 160, 161, 162, 154, 155, 156],
    loop: false,
    volume: 0.3548133969306946,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_dirt': {
    bank: 'sfx',
    streams: [261, 262, 263, 264],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_dirt_large': {
    bank: 'sfx',
    streams: [261, 262, 263, 264],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_dirt_small': {
    bank: 'sfx',
    streams: [261, 262, 263, 264],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_goop': {
    bank: 'sfx',
    streams: [291, 292, 293],
    loop: false,
    volume: 0.11220184713602066,
    pitchOctaves: -0.3541666567325592,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_grass': {
    bank: 'sfx',
    streams: [265, 266, 267, 268],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_grass_large': {
    bank: 'sfx',
    streams: [265, 266, 267, 268],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_grass_small': {
    bank: 'sfx',
    streams: [265, 266, 267, 268],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_ice': {
    bank: 'sfx',
    streams: [269, 270, 271],
    loop: false,
    volume: 0.10000000149011612,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_ice_large': {
    bank: 'sfx',
    streams: [269, 270, 271],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_ice_small': {
    bank: 'sfx',
    streams: [269, 270, 271],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_iceslab': {
    bank: 'sfx',
    streams: [317, 318, 319, 320, 321, 322, 323, 324],
    loop: false,
    volume: 0.5623413324356079,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_iceslab_large': {
    bank: 'sfx',
    streams: [318, 319, 320, 321, 322, 323, 324, 317],
    loop: false,
    volume: 0.7943282127380371,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_iceslab_small': {
    bank: 'sfx',
    streams: [323, 324, 317, 318, 319, 320, 321, 322],
    loop: false,
    volume: 0.223872110247612,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_marble': {
    bank: 'sfx',
    streams: [272, 273, 274, 275],
    loop: false,
    volume: 0.10000000149011612,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_marble_large': {
    bank: 'sfx',
    streams: [272, 273, 274, 275],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_marble_small': {
    bank: 'sfx',
    streams: [272, 273, 274, 275],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_marsh': {
    bank: 'sfx',
    streams: [1216, 1217, 1218, 1219, 1220],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_marsh_large': {
    bank: 'sfx',
    streams: [1216, 1217, 1218, 1219, 1220],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_marsh_small': {
    bank: 'sfx',
    streams: [1216, 1217, 1218, 1219, 1220],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_moss': {
    bank: 'sfx',
    streams: [276, 277, 278, 279],
    loop: false,
    volume: 0.08912509679794312,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_moss_large': {
    bank: 'sfx',
    streams: [276, 277, 278, 279],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_moss_small': {
    bank: 'sfx',
    streams: [276, 277, 278, 279],
    loop: false,
    volume: 0.05623413249850273,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_mud': {
    bank: 'sfx',
    streams: [280, 281, 282, 283],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_mud_large': {
    bank: 'sfx',
    streams: [280, 281, 282, 283],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_mud_small': {
    bank: 'sfx',
    streams: [280, 281, 282, 283],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_sand': {
    bank: 'sfx',
    streams: [261],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_sand_large': {
    bank: 'sfx',
    streams: [261],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_sand_small': {
    bank: 'sfx',
    streams: [261],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_snow': {
    bank: 'sfx',
    streams: [284, 285, 286],
    loop: false,
    volume: 0.07943282276391983,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_snow_large': {
    bank: 'sfx',
    streams: [284, 285, 286],
    loop: false,
    volume: 0.07943282276391983,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_snow_small': {
    bank: 'sfx',
    streams: [284, 285, 286],
    loop: false,
    volume: 0.05623413249850273,
    pitchOctaves: 0.375,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_tallgrass': {
    bank: 'sfx',
    streams: [287, 288, 289, 290],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_tallgrass_large': {
    bank: 'sfx',
    streams: [287, 288, 289, 290],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_tallgrass_small': {
    bank: 'sfx',
    streams: [287, 288, 289, 290],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_wagdock': {
    bank: 'sfx',
    streams: [785, 786, 787, 784, 342, 344, 341, 343],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_wagdock_large': {
    bank: 'sfx',
    streams: [785, 786, 787, 784, 342, 344, 341, 343],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_wagdock_small': {
    bank: 'sfx',
    streams: [783, 784, 785, 782, 343, 344, 341, 342],
    loop: false,
    volume: 0.08912509679794312,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_water': {
    bank: 'sfx',
    streams: [261],
    loop: false,
    volume: 0.1412537544965744,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_water_large': {
    bank: 'sfx',
    streams: [261],
    loop: false,
    volume: 0.19952623546123505,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_water_small': {
    bank: 'sfx',
    streams: [261],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_web': {
    bank: 'sfx',
    streams: [291, 292, 293],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_web_large': {
    bank: 'sfx',
    streams: [291, 292, 293],
    loop: false,
    volume: 0.11220184713602066,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_web_small': {
    bank: 'sfx',
    streams: [291, 292, 293],
    loop: false,
    volume: 0.07943282276391983,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_wood': {
    bank: 'sfx',
    streams: [294, 295, 296, 297],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_wood_large': {
    bank: 'sfx',
    streams: [294, 295, 296, 297],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_wood_small': {
    bank: 'sfx',
    streams: [294, 295, 296, 297],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_woods': {
    bank: 'sfx',
    streams: [298, 299, 300, 301],
    loop: false,
    volume: 0.11220184713602066,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_woods_large': {
    bank: 'sfx',
    streams: [298, 299, 300, 301],
    loop: false,
    volume: 0.1412537544965744,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/movement/walk_woods_small': {
    bank: 'sfx',
    streams: [298, 299, 300, 301],
    loop: false,
    volume: 0.08912509679794312,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  // combat.lua GetImpactSound: import-impact-sounds.py.
  'dontstarve/impacts/impact_clay_armour_dull': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_clay_armour_sharp': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_clay_object_dull': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_clay_object_sharp': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_clay_wall_dull': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_clay_wall_sharp': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_dreadstone_armour_dull': {
    bank: 'sfx',
    streams: [652, 654, 655, 653],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_dreadstone_armour_sharp': {
    bank: 'sfx',
    streams: [657, 658, 659, 656],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_lrg_dull': {
    bank: 'sfx',
    streams: [134, 131, 132, 133],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_lrg_sharp': {
    bank: 'sfx',
    streams: [421, 422, 419, 420],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_med_dull': {
    bank: 'sfx',
    streams: [131, 132, 133, 134],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_med_sharp': {
    bank: 'sfx',
    streams: [421, 422, 419, 420],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_sml_dull': {
    bank: 'sfx',
    streams: [131, 132, 133, 134],
    loop: false,
    volume: 0.18620871007442474,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_sml_sharp': {
    bank: 'sfx',
    streams: [421, 422, 419, 420],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_wet_dull': {
    bank: 'sfx',
    streams: [145, 146, 147, 148],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_flesh_wet_sharp': {
    bank: 'sfx',
    streams: [149, 150, 151, 152],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_forcefield_armour_dull': {
    bank: 'sfx',
    streams: [1281],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_forcefield_armour_sharp': {
    bank: 'sfx',
    streams: [1281],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_fur_armour_dull': {
    bank: 'sfx',
    streams: [1271, 1272, 1273],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_fur_armour_sharp': {
    bank: 'sfx',
    streams: [1271, 1272, 1273],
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
    streams: [17, 18, 19],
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
    streams: [17, 18, 19],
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
    streams: [20, 21, 22, 23],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_insect_lrg_sharp': {
    bank: 'sfx',
    streams: [24, 25, 26, 27],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_insect_med_dull': {
    bank: 'sfx',
    streams: [20, 21, 22, 23],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_insect_med_sharp': {
    bank: 'sfx',
    streams: [24, 25, 26, 27],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_insect_sml_dull': {
    bank: 'sfx',
    streams: [20, 21, 22, 23],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_insect_sml_sharp': {
    bank: 'sfx',
    streams: [24, 25, 26, 27],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_lunarplant_armour_dull': {
    bank: 'sfx',
    streams: [774, 775, 776, 773],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_lunarplant_armour_sharp': {
    bank: 'sfx',
    streams: [777, 778, 779, 780],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_marble_armour_dull': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_marble_armour_sharp': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_marble_wall_dull': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_marble_wall_sharp': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_mech_lrg_dull': {
    bank: 'sfx',
    streams: [135, 136, 137],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.1875,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_mech_lrg_sharp': {
    bank: 'sfx',
    streams: [138, 139, 140],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.1875,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_mech_med_dull': {
    bank: 'sfx',
    streams: [135, 136, 137],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.0208333320915699,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_mech_med_sharp': {
    bank: 'sfx',
    streams: [138, 139, 140],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.0208333320915699,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_metal_armour_dull': {
    bank: 'sfx',
    streams: [135, 136, 137],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_metal_armour_sharp': {
    bank: 'sfx',
    streams: [138, 139, 140],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_mound_lrg_dull': {
    bank: 'sfx',
    streams: [17, 18, 19],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_mound_lrg_sharp': {
    bank: 'sfx',
    streams: [17, 18, 19],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_sanity_armour_dull': {
    bank: 'common',
    streams: [344, 345, 346, 347, 348],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_sanity_armour_sharp': {
    bank: 'common',
    streams: [344, 345, 346, 347, 348],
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
    streams: [912, 913, 914, 915],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_shadowcloth_armour_sharp': {
    bank: 'sfx',
    streams: [918, 919, 916, 917],
    loop: false,
    volume: 0.23442287743091583,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_shell_armour_dull': {
    bank: 'sfx',
    streams: [141, 142, 143, 144],
    loop: false,
    volume: 0.4168693721294403,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_shell_armour_sharp': {
    bank: 'sfx',
    streams: [141, 142, 143, 144],
    loop: false,
    volume: 0.4168693721294403,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_shell_med_dull': {
    bank: 'sfx',
    streams: [141, 142, 143, 144],
    loop: false,
    volume: 0.4168693721294403,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_shell_med_sharp': {
    bank: 'sfx',
    streams: [141, 142, 143, 144],
    loop: false,
    volume: 0.4168693721294403,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_armour_dull': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_armour_sharp': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_lrg_dull': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.1041666641831398,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_lrg_sharp': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.1041666641831398,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_med_dull': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_med_sharp': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_object_dull': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_object_sharp': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_sml_dull': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.0833333358168602,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_sml_sharp': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: 0.0833333358168602,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_wall_dull': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_stone_wall_sharp': {
    bank: 'sfx',
    streams: [1268, 1269, 1270],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_straw_armour_dull': {
    bank: 'sfx',
    streams: [1271, 1272, 1273],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_straw_armour_sharp': {
    bank: 'sfx',
    streams: [1271, 1272, 1273],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_straw_wall_dull': {
    bank: 'sfx',
    streams: [1271, 1272, 1273],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_straw_wall_sharp': {
    bank: 'sfx',
    streams: [1271, 1272, 1273],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.125,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_tree_lrg_dull': {
    bank: 'sfx',
    streams: [1275, 1276, 1277],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_tree_lrg_sharp': {
    bank: 'sfx',
    streams: [1275, 1276, 1277],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_tree_med_dull': {
    bank: 'sfx',
    streams: [1275, 1276, 1277],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_tree_med_sharp': {
    bank: 'sfx',
    streams: [1275, 1276, 1277],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_vegetable_med_dull': {
    bank: 'sfx',
    streams: [388],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.0833333358168602,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_vegetable_med_sharp': {
    bank: 'sfx',
    streams: [388],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.0833333358168602,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_vegetable_sml_dull': {
    bank: 'sfx',
    streams: [388],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_vegetable_sml_sharp': {
    bank: 'sfx',
    streams: [388],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_wood_armour_dull': {
    bank: 'sfx',
    streams: [1275, 1276, 1277],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_wood_armour_sharp': {
    bank: 'sfx',
    streams: [1275, 1276, 1277],
    loop: false,
    volume: 0.2951209247112274,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_wood_wall_dull': {
    bank: 'sfx',
    streams: [1275, 1276, 1277],
    loop: false,
    volume: 0.2951209247112274,
    pitchOctaves: -0.25,
    playMode: 'randomNoRepeat',
  },
  'dontstarve/impacts/impact_wood_wall_sharp': {
    bank: 'sfx',
    streams: [1275, 1276, 1277],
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
    streams: [67],
    loop: false,
    volume: 0.19952623546123505,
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
  const event = sounds[path];
  return [event, ...('layers' in event ? event.layers : [])];
}

function soundFiles(layer: SoundLayer): string[] {
  return layer.streams.map(stream => `${layer.bank}.fsb-${stream}.wav`);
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

export async function PreloadSounds(...paths: SoundEventPath[]): Promise<void> {
  const audio = getContext();
  if (!audio) {
    return;
  }
  const files = [...new Set(paths.flatMap(path => soundLayers(path).flatMap(soundFiles)))];
  // Keep startup audio fetches below Chromium's concurrent loader limit while archives and minimap assets load.
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(8, files.length) }, async () => {
      while (audio === context && next < files.length) {
        const filename = files[next++];
        try {
          await loadSound(filename, audio);
        } catch (error) {
          if (audio === context) {
            console.warn(`Unable to prepare ${filename}`, error);
          }
        }
      }
    }),
  );
}

/** Decode every registered event, including layers and variants, before the scene starts. */
export function PrewarmSounds(): Promise<void> {
  return PreloadSounds(...(Object.keys(sounds) as SoundEventPath[]));
}

/** Optional ground position enables distance attenuation; all sounds use the overall volume multiplier. */
export function PlaySound(path: SoundEventPath, position?: ReadonlyVector3, offsetSeconds = 0): SoundHandle {
  const audio = getContext();
  const layers = soundLayers(path);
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
  let remaining = filenames.length;
  let stopped = false;
  const gain = audio?.createGain();
  const definition = sounds[path];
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
      if (name !== 'intensity' || !envelopes) {
        return;
      }
      const x = Math.max(0, Math.min(1, value));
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
  const start = (buffer: AudioBuffer, layerIndex: number) => {
    if (stopped || audio !== context) {
      return;
    }
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.loop = sounds[path].loop && !spawns[layerIndex];
    const event = sounds[path];
    if ('pitchOctaves' in event && event.pitchOctaves !== 0) {
      source.playbackRate.value = 2 ** event.pitchOctaves;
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
        stopped = true;
        playing.delete(handle);
        soundGains.delete(handle);
        gain?.disconnect();
        for (const layer of layerGains) {
          layer.disconnect();
        }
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
    } else {
      void loadSound(filename, audio)
        .then(buffer => start(buffer, layerIndex))
        .catch((error: unknown) => {
          handle.stop();
          if (audio === context) {
            console.warn(`Unable to play ${path}`, error);
          }
        });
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
  requests.clear();
  listener.set(0, 0, 0);
}
