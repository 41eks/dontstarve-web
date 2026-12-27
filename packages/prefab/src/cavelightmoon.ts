import type { WorldPhase } from '@dontstarve-web/signals';
import {
  cavelightDefinition,
  CreateCavelight,
  fadeto,
  lightParams,
  showlight,
  WatchLightState,
  type CavelightInstance,
  type CavelightWorld,
} from './cavelight';
import { definePrefabIds } from './prefabRegistration';
import type { PrefabEntityDefinition } from './prefabInstance';

export const CAVELIGHTMOON_IDS = ['cavelightmoon', 'cavelightmoon_small', 'cavelightmoon_tiny'] as const;
export type CavelightmoonId = (typeof CAVELIGHTMOON_IDS)[number];

const moonlight_params = {
  day: lightParams({
    radius: 2,
    intensity: 0.2,
    falloff: 0.9,
    colour: [10 / 255, 120 / 255, 255 / 255],
    time: 2,
  }),
  dusk: lightParams({
    radius: 3,
    intensity: 0.5,
    falloff: 0.6,
    colour: [40 / 255, 164 / 255, 255 / 255],
    time: 4,
  }),
  night: lightParams({
    radius: 4,
    intensity: 0.7,
    falloff: 0.5,
    colour: [90 / 255, 195 / 255, 255 / 255],
    time: 6,
  }),
  fullmoon: lightParams({
    radius: 6,
    intensity: 0.9,
    falloff: 0.3,
    colour: [120 / 255, 225 / 255, 255 / 255],
    time: 4,
  }),
  off: lightParams({ radius: 0, intensity: 0, falloff: 1, colour: [0, 0, 0], time: 6 }),
};
type MoonlightPhase = keyof typeof moonlight_params;

/** Lua 121-138. */
function OnLightPhaseDirty(inst: CavelightInstance): void {
  const phase_name = inst.widthscale < 0.5 && inst._lightphase === 'day' ? 'off' : inst._lightphase;
  fadeto(inst, moonlight_params[phase_name as MoonlightPhase]);
}

/** Lua 141-143 and 166-168: the narrow shafts are off by day, and a full moon lights the night. */
function phasename(inst: CavelightInstance, cavephase: WorldPhase): MoonlightPhase {
  return cavephase === 'day' && inst.widthscale < 0.5
    ? 'off'
    : cavephase === 'night' && inst._moon?.value.phase === 'full'
      ? 'fullmoon'
      : cavephase;
}

/** Lua 140-149. */
function OnCavePhase(inst: CavelightInstance, cavephase: WorldPhase): void {
  inst._lightphase = phasename(inst, cavephase);
  OnLightPhaseDirty(inst);
}

/** Lua 151-159. */
function OnCaveFullMoon(inst: CavelightInstance, fullmoon: boolean): void {
  if (fullmoon) {
    inst._lightphase = 'fullmoon';
    OnLightPhaseDirty(inst);
  }
}

/** Lua 161-190. */
function OnInit(inst: CavelightInstance): void {
  const cavephase = inst._cavephase;
  const moon = inst._moon;
  if (cavephase) {
    WatchLightState(
      inst,
      () => cavephase.get(),
      phase => OnCavePhase(inst, phase),
    );
    if (moon) {
      WatchLightState(
        inst,
        () => cavephase.get() === 'night' && moon.get().phase === 'full',
        fullmoon => OnCaveFullMoon(inst, fullmoon),
      );
    }
    inst._lightphase = phasename(inst, cavephase.value);
  }
  showlight(inst, moonlight_params[inst._lightphase as MoonlightPhase]);
}

// Not ported (Lua 192-208): cavelightmoon's molebat spawner, which a player near the shaft sets off.
// function onvacate(inst: CavelightInstance, child: PrefabInstance): void {
//   // Lua 193: child.sg:GoToState("fall")
//   // Lua 195: child.components.combat:SuggestTarget(inst._player_spawn_target)
// }
// function on_player_near(inst: CavelightInstance, player: PrefabInstance): void {
//   // Lua 201: inst._player_spawn_target = player
//   // Lua 202: inst.components.spawner:SpawnWithDelay(5 + math.random() * 5)
// }
// function OnPreLoad(inst: CavelightInstance, data: EntityPersistData): void {
//   // Lua 207: WorldSettings_Spawner_PreLoad(inst, data, TUNING.MOLEBAT_ALLY_COOLDOWN * 2)
// }

/** Lua 210-270. SetMultColour (Lua 224) never shows: pushparams' OverrideMultColour replaces it. */
function common_fn(prefab: CavelightmoonId, world: CavelightWorld, widthscale: number): CavelightInstance {
  const inst = CreateCavelight(
    prefab,
    world,
    widthscale,
    widthscale > 0.5 ? moonlight_params.day : moonlight_params.off,
  );
  inst.addTag('daylight');
  inst.addTag('FX');
  inst.addTag('NOCLICK');
  inst.addTag('sinkhole');
  inst._lightphase = widthscale > 0.5 ? 'day' : 'off';
  inst.DoTaskInTime(0, OnInit);
  // Not ported (Lua 255-267): is_spawner's molebat spawner and playerprox.
  //   inst:AddComponent("spawner")
  //   WorldSettings_Spawner_SpawnDelay(inst, TUNING.MOLEBAT_ALLY_COOLDOWN * 2, TUNING.MOLEBAT_ENABLED)
  //   inst.components.spawner:Configure("molebat", TUNING.MOLEBAT_ALLY_COOLDOWN * 2)
  //   inst.components.spawner.onvacate = onvacate
  //   inst.components.spawner:CancelSpawning()
  //   inst:AddComponent("playerprox")
  //   inst.components.playerprox:SetDist(5, 10)
  //   inst.components.playerprox:SetOnPlayerNear(on_player_near)
  //   inst.OnPreLoad = OnPreLoad
  return inst;
}

/** The Prefabs cavelightmoon.lua returns. None saves anything the project keeps. */
export function cavelightmoonPrefabs(
  world: CavelightWorld,
): Readonly<Record<CavelightmoonId, PrefabEntityDefinition<CavelightInstance>>> {
  return {
    cavelightmoon: cavelightDefinition(() => common_fn('cavelightmoon', world, 0.7)),
    cavelightmoon_small: cavelightDefinition(() => common_fn('cavelightmoon_small', world, 0.4)),
    cavelightmoon_tiny: cavelightDefinition(() => common_fn('cavelightmoon_tiny', world, 0.2)),
  };
}

export const cavelightmoonRegistration = {
  create: cavelightmoonPrefabs,
  families: { cavelightmoons: definePrefabIds(CAVELIGHTMOON_IDS, true) },
};
