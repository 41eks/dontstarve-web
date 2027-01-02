import { definePrefabIds } from './prefabRegistration';
import { FX_LUA_PREFABS } from './generated/fxDefinitions';
import { GARGOYLE_HOUNDATK_CONFIG } from './generated/gargoyle_houndatk.schema';
import { GARGOYLE_HOUNDDEATH_CONFIG } from './generated/gargoyle_hounddeath.schema';
import { GARGOYLE_WEREPIGATK_CONFIG } from './generated/gargoyle_werepigatk.schema';
import { GARGOYLE_WEREPIGDEATH_CONFIG } from './generated/gargoyle_werepigdeath.schema';
import { GARGOYLE_WEREPIGHOWL_CONFIG } from './generated/gargoyle_werepighowl.schema';
import { SpriteState } from '@dontstarve-web/display';
import { BOMB_LUNARPLANT_EXPLODE_FX_ID, bombLunarplantExplodeFxPrefab } from './bomb_lunarplant';
import { PUMPKIN_BOMB_EXPLODE_FX_ID, pumpkinBombExplodeFxPrefab } from './pumpkin_bomb';
import { LIGHTNING_ID, lightningPrefab } from './lightning';
import { THUNDER_CLOSE_ID, thunderClosePrefab } from './thunder_close';
import { THUNDER_FAR_ID, thunderFarPrefab } from './thunder_far';
import { voidclothUmbrellaFxPrefabs } from './voidcloth_umbrella';
import { electricChargedFxPrefabs } from './electric_charged_fx';
import { sparksPrefabs } from './sparks';
import { PlaySound, type SoundEventPath } from './sound';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';

const FRAMES = 1 / 30;

const OWN_COLOUR = { colour: [1, 1, 1], opacity: 1 } as const;

interface FxDefinition {
  /** The build's archive, fx.lua `build`; also the clip's unless `animArchive` names another. */
  readonly archive: string;
  /** The archive of fx.lua `bank` when the clip is not in the build's (ocean_splash_small1: splash_weregoose_fx). */
  readonly animArchive?: string;
  readonly bank: string;
  /** The clip, or fx.lua's function that picks one for each effect. */
  readonly anim: string | (() => string);
  readonly sound?: SoundEventPath;
  /** fx.lua `sounddelay`: seconds before `sound` plays. */
  readonly soundDelay?: number;
  /** fx.lua `sound2` and `sounddelay2`, a second sound with its own delay. */
  readonly sound2?: SoundEventPath;
  readonly sound2Delay?: number;
  /**
   * fx.lua's Transform:SetFourFaced (its default), SetSixFaced or SetEightFaced: TurnFx turns the view as a
   * faced transform does, and an effect left unturned needs none. Unset on an entry that is not faced (fx.lua `nofaced`, or not from fx.lua).
   */
  readonly facings?: 4 | 6 | 8;
  readonly opacity?: number;
  readonly scale?: number;
  /** fx.lua `transform`, or AnimState:SetScale(x, y) in the entry's fn, asked for each effect. */
  readonly animScale?: () => readonly [number, number];
  readonly tint?: readonly [number, number, number];
  /** fx.lua `bloom`: AnimState:SetBloomEffectHandle. */
  readonly bloom?: boolean;
  /** AnimState:SetFinalOffset: drawn after what shares its foot point, or before it when negative. */
  readonly finalOffset?: number;
  /** Frames between animover and Remove, as wortox_portal_fx.lua's DoTaskInTime(2 * FRAMES). */
  readonly lingerFrames?: number;
  readonly tags?: readonly string[];
  /** AnimState:OverrideSymbol(symbol, build, source) in the entry's fn. */
  readonly overrideSymbol?: readonly [symbol: string, build: string, source: string];
  /** AnimState:Hide(layer) in the entry's fn. */
  readonly hideLayers?: readonly string[];
  /** shatterfx.lua levels: the clip waits for SetLevel, which plays levels[level - 1]. */
  readonly levels?: readonly string[];
  /** fx.lua GroundOrientation: SetOrientation(OnGround) and SetLayer(LAYER_BACKGROUND), flat under what stands on it. */
  readonly ground?: boolean;
  /** A DoTaskInTime(frames * FRAMES, inst.Remove) that removes it if its animover has not, as boat_water_fx.lua's. */
  readonly removeAfterFrames?: number;
  /** The entry's `fn` calls AnimState:SetMultColour, so the sprite has a colour of its own to change. */
  readonly ownColour?: boolean;
  /** What the entry's `fn` does beyond the fields above. Its tasks end with the effect, as `onrecyclefn` ends them. */
  readonly fn?: (inst: PrefabInstance) => void;
}

/** fx.lua: SetScale(math.random() < .5 and scale or -scale, scale). */
const RandomFlip = (scale: number): readonly [number, number] => [Math.random() < 0.5 ? scale : -scale, scale];

const WANDA_ATTACK_FX = {
  archive: 'pocketwatch_weapon_fx.zip',
  bank: 'pocketwatch_weapon_fx',
  facings: 4,
  finalOffset: 1,
} as const;

/** fx.lua chestupgrade_stacksize_fx's fn: the dust turns from blue to green, and fades once the chest has changed. */
function FadeChestUpgrade(inst: PrefabInstance): void {
  // treasurechest.lua waits as long before it changes the chest [CUHIDERFRAMES].
  const total_hide_frames = 6;
  const [gmin, gmax] = [0.75, 1];
  const [bmin, bmax] = [1, 0.6];
  const [amin, amax] = [1, 0];
  const r = 0.5;
  const length = 48;
  inst.AnimState.SetMultColour(r, gmin, bmin, amin);
  // The source's thread: each Yield() resumes it on the next tick.
  let t = 0;
  const fadetask = inst.DoPeriodicTask(FRAMES, () => {
    t++;
    if (t >= length + total_hide_frames) {
      inst.AnimState.SetMultColour(r, gmax, bmax, amax);
      fadetask.Cancel();
      return;
    }
    const p = Math.min(1, t / length);
    const gc = (gmax - gmin) * p + gmin;
    const bc = (bmax - bmin) * p + bmin;
    const ac = (amax - amin) * Math.max(0, (t - total_hide_frames) / length) + amin;
    inst.AnimState.SetMultColour(r, gc, bc, ac);
  });
}

const CHESTUPGRADE_STACKSIZE_FX = {
  archive: 'cavein_dust_fx.zip',
  bank: 'cavein_dust_fx',
  anim: 'dust_low',
  sound: 'qol1/chest_upgrade/poof',
  sound2: 'wolfgang1/mightygym/item_removed',
  sound2Delay: 6 * FRAMES,
  facings: 4,
  finalOffset: 3,
  ownColour: true,
  fn: FadeChestUpgrade,
} as const;

/**
 * gargoyles.lua makefx(data): PlayFX's local entity. The networked proxy that makes it a tick later, and is removed after
 * a second, is not needed: the effect is its own entity here.
 */
const gargoyleFx = ({
  fx,
}: {
  readonly fx: {
    readonly archives: readonly [string, string];
    readonly bank: string;
    readonly clip: string;
    readonly sound: SoundEventPath;
  };
}) => ({ archive: fx.archives[1], animArchive: fx.archives[0], bank: fx.bank, anim: fx.clip, sound: fx.sound });

const WEREGOOSE_SPLASH = {
  archive: 'splash_water_drop.zip',
  animArchive: 'splash_weregoose_fx.zip',
  bank: 'splash_weregoose_fx',
  facings: 4,
} as const;

/**
 * prefabs/fx.lua entries that play one animation at a world position, optionally play a sound and remove
 * themselves on animover. `opacity` is fx.lua's `tintalpha`.
 */
const FX_PREFABS = {
  // fx.lua entries the generator maps field by field (generated/fxDefinitions.ts); the ones below win.
  ...FX_LUA_PREFABS,
  // shadowwaxwell.lua despawn_fx_fn: statue_transition's clip with a sound of its own (DoDespawnFxSound).
  shadow_despawn: {
    archive: 'statue_ruins_fx.zip',
    bank: 'statue_ruins_fx',
    anim: 'transform_nightmare',
    sound: 'dontstarve/maxwell/shadowmax_despawn',
    opacity: 0.5,
    tags: ['NOCLICK'],
  },
  // wortox_portal_fx.lua: wilson bank, wortox_portal build, animover + 2 FRAMES.
  wortox_portal_jumpin_fx: {
    archive: 'wortox_portal.zip',
    bank: 'wilson',
    anim: 'wortox_portal_jumpin',
    finalOffset: 3,
    lingerFrames: 2,
  },
  wortox_portal_jumpout_fx: {
    archive: 'wortox_portal.zip',
    bank: 'wilson',
    anim: 'wortox_portal_jumpout',
    finalOffset: 3,
    lingerFrames: 2,
  },
  // explode_small.lua MakeExplosion(): bank/build `explode`, clip `small`, blackpowder_explo sound.
  explode_small: {
    archive: 'explode.zip',
    bank: 'explode',
    anim: 'small',
    sound: 'dontstarve/common/blackpowder_explo',
  },
  // explode_small.lua explode_small_slurtle and explode_small_slurtlehole: MakeExplosion with their own sounds.
  explode_small_slurtle: {
    archive: 'explode.zip',
    bank: 'explode',
    anim: 'small',
    sound: 'dontstarve/creatures/slurtle/explode',
    bloom: true,
  },
  explode_small_slurtlehole: {
    archive: 'explode.zip',
    bank: 'explode',
    anim: 'small',
    sound: 'dontstarve/creatures/slurtle/mound_explode',
    bloom: true,
  },
  // staff_projectile.lua OnHitFire → fx.lua fire_fail_fx: bank/build fire_fail_fx, clip fx, fireOut sound.
  fire_fail_fx: { archive: 'fire_fail_fx.zip', bank: 'fire_fail_fx', anim: 'fx', sound: 'dontstarve/common/fireOut' },
  // fx.lua halloween_moonpuff: bank fx_moon_tea, build moon_tea_fx, clip puff, FinalOffset3, fireAddFuel.
  halloween_moonpuff: {
    archive: 'moon_tea_fx.zip',
    bank: 'fx_moon_tea',
    anim: 'puff',
    sound: 'dontstarve/common/fireAddFuel',
    bloom: true,
    finalOffset: 3,
  },
  // fx.lua splash_green: Transform:SetScale(2, 2, 2) and SetFinalOffset(1). SGspider_water's hop states spawn it.
  splash_green: {
    archive: 'pond_splash_fx.zip',
    bank: 'pond_splash_fx',
    anim: 'pond_splash',
    sound: 'turnoftides/common/together/water/splash/medium',
    scale: 2,
    finalOffset: 1,
  },
  // fx.lua ocean_splash_small1: bank splash_weregoose_fx, build splash_water_drop, SetFinalOffset(3). Not ported:
  // SetOceanBlendParams(TUNING.OCEAN_SHADER.EFFECT_TINT_AMOUNT), the ocean tint no ported world FX takes.
  ocean_splash_small1: {
    archive: 'splash_water_drop.zip',
    animArchive: 'splash_weregoose_fx.zip',
    bank: 'splash_weregoose_fx',
    anim: 'stationary_small',
    sound: 'turnoftides/common/together/water/splash/bird',
    finalOffset: 3,
  },
  // fx.lua ocean_splash_med1 / med2, SGbeeguard's spawnin over water, and ocean_splash_ripple1 / ripple2, where
  // beequeen.lua would drip honey. Not ported: SetOceanBlendParams, and the ripples' LAYER_WORLD_BACKGROUND.
  ocean_splash_med1: {
    archive: 'splash_water_drop.zip',
    animArchive: 'splash_weregoose_fx.zip',
    bank: 'splash_weregoose_fx',
    anim: 'stationary',
    sound: 'turnoftides/common/together/water/splash/bird',
    finalOffset: 3,
    facings: 4,
  },
  ocean_splash_med2: {
    archive: 'splash_water_drop.zip',
    animArchive: 'splash_weregoose_fx.zip',
    bank: 'splash_weregoose_fx',
    anim: 'stationary2',
    sound: 'turnoftides/common/together/water/splash/bird',
    finalOffset: 3,
    facings: 4,
  },
  ocean_splash_ripple1: {
    archive: 'splash_water_drop.zip',
    animArchive: 'splash_weregoose_fx.zip',
    bank: 'splash_weregoose_fx',
    anim: 'no_splash',
    facings: 4,
  },
  ocean_splash_ripple2: {
    archive: 'splash_water_drop.zip',
    animArchive: 'splash_weregoose_fx.zip',
    bank: 'splash_weregoose_fx',
    anim: 'no_splash2',
    facings: 4,
  },
  // fx.lua bee_poof_big: a beeguard turning puffy. Not ported: sound2's volume, .6.
  bee_poof_big: {
    archive: 'bee_poof.zip',
    bank: 'bee_poof',
    anim: 'anim',
    sound: 'dontstarve/common/deathpoof',
    sound2: 'dontstarve/creatures/together/bee_queen/beeguard/puff',
    facings: 4,
    scale: 1.4,
    finalOffset: 1,
  },
  // fx.lua spider_mutate_fx (nofaced): SGspider_water's mutate state spawns it.
  spider_mutate_fx: { archive: 'mutate_fx.zip', bank: 'mutate_fx', anim: 'mutate' },
  // fx.lua dreadstone_spawn_fx (nofaced): SetMultColour(0, 0, 0, 1) and SetFinalOffset(1). nightmarefissure.lua.
  dreadstone_spawn_fx: {
    archive: 'mutate_fx.zip',
    bank: 'mutate_fx',
    anim: 'mutate',
    tint: [0, 0, 0],
    finalOffset: 1,
  },
  // prefabs/fireringfx.lua: the dragonfly's ground pound. The proxy and the entity PlayRingAnim draws are one here, so
  // the proxy's DoTaskInTime(3, inst.Remove) has nothing left to remove.
  firering_fx: {
    archive: 'dragonfly_ring_fx.zip',
    bank: 'dragonfly_ring_fx',
    anim: 'idle',
    bloom: true,
    ground: true,
    finalOffset: 3,
  },
  // prefabs/boat_water_fx.lua: OnGround, removed on animover or after 80 frames. Not ported: SetOceanBlendParams and
  // boattrailmover, whose Setup SGspider_water never calls, so it never moves the wake.
  boat_water_fx: {
    archive: 'boat_water_fx2.zip',
    bank: 'boat_water_fx',
    anim: 'idle_loop_1',
    ground: true,
    removeAfterFrames: 80,
    tags: ['NOBLOCK', 'ignorewalkableplatforms'],
  },
  // fx.lua mole_move_fx: bank mole_fx, build mole_move_fx, clip move (SGmole.lua's SpawnMoveFx).
  mole_move_fx: { archive: 'mole_move_fx.zip', bank: 'mole_fx', anim: 'move' },
  // shatter.lua PlayShatterAnim: bank/build frozen_shatter, FinalOffset3, break_iceblock; shatterfx:SetLevel picks the
  // clip (shatterlevels) and animover removes it.
  shatter: {
    archive: 'frozen_shatter.zip',
    bank: 'frozen_shatter',
    anim: 'tiny',
    sound: 'dontstarve/common/break_iceblock',
    finalOffset: 3,
    levels: ['tiny', 'small', 'medium', 'large', 'huge'],
  },
  // fx.lua sand_puff_large_front / _back (blinkstaff SetFX): bank/build sand_puff, clip forage_out, scale 1.5; the
  // front hides the back layer, plays deathpoof and has FinalOffset2; the back hides the front layer.
  sand_puff_large_front: {
    archive: 'sand_puff.zip',
    bank: 'sand_puff',
    anim: 'forage_out',
    sound: 'dontstarve/common/deathpoof',
    scale: 1.5,
    finalOffset: 2,
    hideLayers: ['back'],
  },
  sand_puff_large_back: {
    archive: 'sand_puff.zip',
    bank: 'sand_puff',
    anim: 'forage_out',
    scale: 1.5,
    hideLayers: ['front'],
  },
  // fx.lua planar_resist_fx / planar_hit_fx (planarentity.lua): a random size, mirrored half of the time.
  planar_resist_fx: {
    archive: 'planar_resist_fx.zip',
    bank: 'planar_resist_fx',
    anim: 'deflect',
    sound: 'rifts/fx/planar_resist_fx',
    facings: 4,
    animScale: () => RandomFlip(0.8 + Math.random() * 0.4),
  },
  planar_hit_fx: {
    archive: 'planar_damage_fx.zip',
    bank: 'planar_damage_fx',
    anim: 'damage2',
    facings: 4,
    finalOffset: 7,
    animScale: () => RandomFlip(1.2 + Math.random() * 0.2),
  },
  // brokentool.lua PlayBrokenAnim. Its MakeInventoryPhysics is not ported: the art stays where the tool broke.
  brokentool: { archive: 'broken_tool.zip', bank: 'broketool', anim: 'used' },
  // fx.lua oldager_become_younger_back_fx (nofaced): FinalOffsetNegative1, behind Wanda.
  oldager_become_younger_back_fx: {
    archive: 'wanda_time_fx.zip',
    bank: 'wanda_time_fx',
    anim: 'younger_bottom',
    finalOffset: -1,
  },
  // fx.lua pocketwatch_heal_fx (nofaced, FinalOffset1): on whom the ageless watch heals.
  pocketwatch_heal_fx: {
    archive: 'pocketwatch_casting_fx.zip',
    bank: 'pocketwatch_cast_fx',
    anim: 'pocketwatch_heal_fx',
    bloom: true,
    finalOffset: 1,
  },
  // fx.lua pocketwatch_ground_fx: under whom the second chance watch revives.
  pocketwatch_ground_fx: {
    archive: 'pocketwatch_casting_fx.zip',
    bank: 'pocketwatch_cast_fx',
    anim: 'pocketwatch_ground',
    bloom: true,
    ground: true,
  },
  // fx.lua wanda_attack_*: where a shadow weapon of a grown Wanda lands.
  wanda_attack_pocketwatch_old_fx: {
    ...WANDA_ATTACK_FX,
    anim: () => `idle_big_${1 + Math.floor(Math.random() * 3)}`,
    sound: 'wanda2/characters/wanda/watch/weapon/shadow_hit_old',
  },
  wanda_attack_pocketwatch_normal_fx: {
    ...WANDA_ATTACK_FX,
    anim: () => `idle_med_${1 + Math.floor(Math.random() * 3)}`,
    sound: 'wanda2/characters/wanda/watch/weapon/nightmare_FX',
  },
  wanda_attack_shadowweapon_old_fx: {
    ...WANDA_ATTACK_FX,
    anim: () => `idle_big_${1 + Math.floor(Math.random() * 3)}`,
    sound: 'wanda2/characters/wanda/watch/weapon/shadow_hit',
    hideLayers: ['white'],
  },
  wanda_attack_shadowweapon_normal_fx: {
    ...WANDA_ATTACK_FX,
    anim: () => `idle_med_${1 + Math.floor(Math.random() * 3)}`,
    sound: 'wanda2/characters/wanda/watch/weapon/nightmare_FX',
  },
  // fx.lua weregoose_*: spawned where he stands, as their fn leaves a parent at once. Not ported: SetOceanBlendParams, and
  // the ripples' LAYER_WORLD_BACKGROUND.
  weregoose_feathers1: { archive: 'weregoose_fx.zip', bank: 'weregoose_fx', anim: 'trail1', facings: 4 },
  weregoose_feathers2: { archive: 'weregoose_fx.zip', bank: 'weregoose_fx', anim: 'trail2', facings: 4 },
  weregoose_feathers3: { archive: 'weregoose_fx.zip', bank: 'weregoose_fx', anim: 'trail3', facings: 4 },
  weregoose_splash: { ...WEREGOOSE_SPLASH, anim: 'idle', sound: 'turnoftides/common/together/water/splash/bird' },
  weregoose_splash_med1: {
    ...WEREGOOSE_SPLASH,
    anim: 'stationary',
    sound: 'turnoftides/common/together/water/splash/bird',
  },
  weregoose_splash_med2: {
    ...WEREGOOSE_SPLASH,
    anim: 'stationary2',
    sound: 'turnoftides/common/together/water/splash/bird',
  },
  weregoose_splash_less1: {
    ...WEREGOOSE_SPLASH,
    anim: 'stationary_small',
    sound: 'turnoftides/common/together/water/splash/bird',
  },
  weregoose_splash_less2: {
    ...WEREGOOSE_SPLASH,
    anim: 'stationary_small2',
    sound: 'turnoftides/common/together/water/splash/bird',
  },
  weregoose_ripple1: { ...WEREGOOSE_SPLASH, anim: 'no_splash' },
  weregoose_ripple2: { ...WEREGOOSE_SPLASH, anim: 'no_splash2' },
  weregoose_transform_fx: {
    archive: 'werebeaver_fx.zip',
    animArchive: 'weregoose_fx.zip',
    bank: 'weregoose_fx',
    anim: 'transform_back',
    sound: 'dontstarve/common/deathpoof',
    facings: 4,
    overrideSymbol: ['were_fur01', 'weregoose_fx', 'were_fur01'],
  },
  // fx.lua crater_steam_fx1..4 / slow_steam_fx1..5 (hotspring.lua push_special_idle): bank = build, anim steam<N>, FinalOffset1.
  crater_steam_fx1: { archive: 'crater_steam.zip', bank: 'crater_steam', anim: 'steam1', finalOffset: 1 },
  crater_steam_fx2: { archive: 'crater_steam.zip', bank: 'crater_steam', anim: 'steam2', finalOffset: 1 },
  crater_steam_fx3: { archive: 'crater_steam.zip', bank: 'crater_steam', anim: 'steam3', finalOffset: 1 },
  crater_steam_fx4: { archive: 'crater_steam.zip', bank: 'crater_steam', anim: 'steam4', finalOffset: 1 },
  slow_steam_fx1: { archive: 'slow_steam.zip', bank: 'slow_steam', anim: 'steam1', finalOffset: 1 },
  slow_steam_fx2: { archive: 'slow_steam.zip', bank: 'slow_steam', anim: 'steam2', finalOffset: 1 },
  slow_steam_fx3: { archive: 'slow_steam.zip', bank: 'slow_steam', anim: 'steam3', finalOffset: 1 },
  slow_steam_fx4: { archive: 'slow_steam.zip', bank: 'slow_steam', anim: 'steam4', finalOffset: 1 },
  slow_steam_fx5: { archive: 'slow_steam.zip', bank: 'slow_steam', anim: 'steam5', finalOffset: 1 },
  // fx.lua chestupgrade_stacksize_fx (treasurechest.lua OnUpgrade), and the taller one of the dragonfly chest.
  chestupgrade_stacksize_fx: CHESTUPGRADE_STACKSIZE_FX,
  chestupgrade_stacksize_taller_fx: { ...CHESTUPGRADE_STACKSIZE_FX, animScale: () => [1, 1.3] },
  // gargoyles.lua makefx, as OnPetrified spawns it.
  gargoyle_houndatk_fx: gargoyleFx(GARGOYLE_HOUNDATK_CONFIG),
  gargoyle_hounddeath_fx: gargoyleFx(GARGOYLE_HOUNDDEATH_CONFIG),
  gargoyle_werepigatk_fx: gargoyleFx(GARGOYLE_WEREPIGATK_CONFIG),
  gargoyle_werepigdeath_fx: gargoyleFx(GARGOYLE_WEREPIGDEATH_CONFIG),
  gargoyle_werepighowl_fx: gargoyleFx(GARGOYLE_WEREPIGHOWL_CONFIG),
} as const satisfies Record<string, FxDefinition>;
/**
 * lightning.lua, thunder_close.lua, thunder_far.lua, bomb_lunarplant.lua and pumpkin_bomb.lua have modules of their own
 * (lightning.ts, thunder_close.ts, thunder_far.ts, bomb_lunarplant.ts, pumpkin_bomb.ts).
 */
export type WorldFxPrefab =
  | keyof typeof FX_PREFABS
  | typeof LIGHTNING_ID
  | typeof THUNDER_CLOSE_ID
  | typeof THUNDER_FAR_ID
  | typeof BOMB_LUNARPLANT_EXPLODE_FX_ID
  | typeof PUMPKIN_BOMB_EXPLODE_FX_ID;

/** structure_collapse_fx.lua: its sounds come from the material the spawner then sets. */
const COLLAPSE = { archive: 'structure_collapse_fx.zip', bank: 'collapse', finalOffset: 3, tags: ['NOCLICK'] };
const COLLAPSE_PREFABS = {
  collapse_small: { ...COLLAPSE, anim: 'collapse_small' },
  collapse_big: { ...COLLAPSE, anim: 'collapse_large' },
} as const satisfies Record<string, FxDefinition>;
type CollapsePrefab = keyof typeof COLLAPSE_PREFABS;
export type CollapseMaterial = 'wood' | 'metal' | 'stone' | 'rock' | 'straw' | 'pot' | 'none';

/** collapse_small and collapse_big: `inst.material`, set by whoever spawns the fx in the same tick. */
export class CollapseFxInstance extends PrefabInstance {
  material?: CollapseMaterial;
  SetMaterial!: (material: CollapseMaterial | undefined) => void;
}

/** structure_collapse_fx.lua SetMaterial. */
function SetMaterial(inst: CollapseFxInstance, material: CollapseMaterial | undefined): void {
  inst.material = material;
}

/** structure_collapse_fx.lua playfx's sounds, a tick after the spawn so that the material is known; rock has its own. */
function playfx(inst: CollapseFxInstance): void {
  const { material } = inst;
  if (material === 'none') {
    return;
  }
  PlaySound('dontstarve/common/destroy_smoke', inst.position);
  if (material !== undefined) {
    PlaySound(
      material === 'rock' ? 'dontstarve/wilson/rock_break' : `dontstarve/common/destroy_${material}`,
      inst.position,
    );
  }
}

/** shatter: it plays nothing until SetLevel. */
export class ShatterFxInstance extends PrefabInstance {
  SetLevel!: (level: number) => void;
}

/** shatter.lua SetLevel: min(level, #levels) picks the clip; it is removed on its animover. */
function SetLevel(inst: ShatterFxInstance, level: number): void {
  const { levels } = FX_PREFABS.shatter;
  const anim = levels[Math.max(1, Math.min(level, levels.length)) - 1];
  inst.sprite.playOnce(anim, () => inst.remove());
}

export function isWorldFx(prefab: string): prefab is WorldFxPrefab {
  return (
    Object.hasOwn(FX_PREFABS, prefab) ||
    prefab === LIGHTNING_ID ||
    prefab === THUNDER_CLOSE_ID ||
    prefab === THUNDER_FAR_ID ||
    prefab === BOMB_LUNARPLANT_EXPLODE_FX_ID ||
    prefab === PUMPKIN_BOMB_EXPLODE_FX_ID
  );
}

function define(prefab: string, definition: FxDefinition): PrefabEntityDefinition<PrefabInstance> {
  const {
    archive,
    animArchive = archive,
    bank,
    anim: animOf,
    sound,
    soundDelay = 0,
    sound2,
    sound2Delay = 0,
    opacity = 1,
    scale,
    animScale,
    tint = [1, 1, 1],
    bloom,
    finalOffset,
    lingerFrames,
    tags,
    overrideSymbol,
    hideLayers,
    levels,
    ground,
    removeAfterFrames,
    ownColour,
    fn,
  } = definition;
  return {
    fn: (_position, sprites) => {
      const anim = typeof animOf === 'string' ? animOf : animOf();
      // One with levels plays nothing until SetLevel, whose clip is then drawn even while the art loads.
      const sprite = new SpriteState({ name: anim, billboard: true, none: levels !== undefined });
      const inst = create(prefab, sprite);
      inst.persists = false;
      inst.addTag('FX');
      for (const tag of tags ?? []) {
        inst.addTag(tag);
      }
      if (scale !== undefined) {
        inst.setScale(scale);
      }
      if (animScale) {
        inst.sprite.setAnimScale(...animScale());
      }
      if (bloom || overrideSymbol) {
        inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
      }
      if (bloom) {
        inst.AnimState.SetBloomEffectHandle();
      }
      if (finalOffset !== undefined && finalOffset < 0) {
        inst.sprite.setBehindFoot(true);
      } else if (finalOffset) {
        inst.sprite.setDepthOffset(true);
      }
      if (overrideSymbol) {
        inst.AnimState.OverrideSymbol(...overrideSymbol);
      }
      for (const layer of hideLayers ?? []) {
        inst.sprite.hideLayer(layer);
      }
      if (ground) {
        inst.sprite.setGround(0);
      }
      if (removeAfterFrames !== undefined) {
        inst.DoTaskInTime(removeAfterFrames * FRAMES, inst => inst.remove());
      }
      if (!levels) {
        inst.sprite.playOnce(anim, () => {
          if (!lingerFrames) {
            inst.remove();
            return;
          }
          inst.DoTaskInTime(lingerFrames * FRAMES, inst => inst.remove());
        });
      }
      fn?.(inst);
      return inst;
    },
    assets: {
      animationArchive: animArchive,
      buildArchives: [archive],
      bank,
      multColour: [tint[0], tint[1], tint[2], opacity],
    },
    // A one-shot that only plays its clip in the archive's tint is drawn by the shared batches; hidden layers make the
    // frame the entity's own, which the batches cannot share, and ground art lies flat outside them.
    ...(hideLayers || ground || overrideSymbol
      ? {}
      : { assetOptions: { instancedAnimations: 'all' as const, ...(ownColour ? OWN_COLOUR : {}) } }),
    targetable: false,
    alwaysActive: true,
    loadsWithDependents: true,
    onSpawned:
      sound || sound2
        ? inst => {
            // MakeFx: DoTaskInTime(t.sounddelay or 0, PlaySound, t.sound), and the same for sound2.
            for (const [path, delay] of [
              [sound, soundDelay],
              [sound2, sound2Delay],
            ] as const) {
              if (!path) {
                continue;
              }
              if (delay > 0) {
                inst.DoTaskInTime(delay, inst => PlaySound(path, inst.position));
              } else {
                PlaySound(path, inst.position);
              }
            }
          }
        : undefined,
  };
}

/** The entity of one effect, with what the source's fn puts on a collapse or a shatter. */
function create(prefab: string, sprite: SpriteState): PrefabInstance {
  if (Object.hasOwn(COLLAPSE_PREFABS, prefab)) {
    const inst = new CollapseFxInstance(prefab, sprite);
    inst.SetMaterial = material => SetMaterial(inst, material);
    inst.DoTaskInTime(0, () => playfx(inst));
    return inst;
  }
  if (prefab === 'shatter') {
    const inst = new ShatterFxInstance(prefab, sprite);
    inst.SetLevel = level => SetLevel(inst, level);
    return inst;
  }
  return new PrefabInstance(prefab, sprite);
}

/** fx.lua MakeFx: the Transform method of an entry's facings. */
const SET_FACED = { 4: 'SetFourFaced', 6: 'SetSixFaced', 8: 'SetEightFaced' } as const;

/** Transform:SetRotation of an effect, in degrees: it then shows the view of the facings its entry has. */
export function TurnFx(inst: PrefabInstance, rotation: number): void {
  const facings = (FX_PREFABS as Readonly<Record<string, FxDefinition>>)[inst.prefab]?.facings;
  if (facings) {
    inst[SET_FACED[facings]]();
  }
  inst.setRotation(rotation);
}

/** The transient effects fx.lua and its siblings return, always awake for the moment they play: they draw wherever they are spawned. */
export function worldFxPrefabs(): Readonly<
  Record<WorldFxPrefab | CollapsePrefab, PrefabEntityDefinition<PrefabInstance>>
> {
  const prefabs = Object.fromEntries(
    Object.entries<FxDefinition>({ ...FX_PREFABS, ...COLLAPSE_PREFABS }).map(([prefab, definition]) => [
      prefab,
      define(prefab, definition),
    ]),
  ) as Record<WorldFxPrefab | CollapsePrefab, PrefabEntityDefinition<PrefabInstance>>;
  prefabs[LIGHTNING_ID] = lightningPrefab();
  prefabs[THUNDER_CLOSE_ID] = thunderClosePrefab();
  prefabs[THUNDER_FAR_ID] = thunderFarPrefab();
  prefabs[BOMB_LUNARPLANT_EXPLODE_FX_ID] = bombLunarplantExplodeFxPrefab();
  prefabs[PUMPKIN_BOMB_EXPLODE_FX_ID] = pumpkinBombExplodeFxPrefab();
  return { ...prefabs, ...voidclothUmbrellaFxPrefabs(), ...electricChargedFxPrefabs(), ...sparksPrefabs() };
}

export const worldFxRegistration = {
  create: worldFxPrefabs,
  families: {
    worldFx: definePrefabIds([], ['wortox_portal_jumpin_fx', 'wortox_portal_jumpout_fx', 'halloween_moonpuff']),
  },
};
