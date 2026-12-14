import { peekWorldContent, WorldContentKey } from '@dontstarve-web/signals';
import type { TileInfo } from './groundTiles';
import { hasSoundEvent } from './sound';
import type { SoundEmitter } from './soundEmitter';
import type { ReadonlyVector3 } from './transform';
import type { PlatformEntity } from './walkablePlatformMap';
import type { PrefabWorldContext } from './worldContext';

/** TheWorld as PlayFootstep reads it: the map under the inst and the GroundCreep, which a world may lack. */
export type FootstepWorld = Partial<Pick<PrefabWorldContext, 'groundMap' | 'groundCreep'>>;

/** The inst whose footstep PlayFootstep plays: what it reads of the entity, its stategraph and its world. */
export interface FootstepInst {
  readonly SoundEmitter?: Pick<SoundEmitter, 'PlaySound'>;
  hasTag(tag: string): boolean;
  /** inst:footstepoverridefn(volume, ispredicted): true when it played the footstep itself. */
  footstepoverridefn?(volume: number | undefined, ispredicted: boolean | undefined): boolean;
  GetCurrentPlatform(): Pick<PlatformEntity, 'walksound' | 'second_walk_sound'> | undefined;
  GetCurrentTileType(): readonly [tile: number, tileinfo: TileInfo | undefined] | undefined;
  readonly sg?: { hasStateTag(tag: string): boolean };
  getPosition(): ReadonlyVector3;
  readonly worldServices?: FootstepWorld;
}

/** sound:PlaySound(path, nil, volume): FMOD plays nothing for an event its project lacks. */
function PlaySound(sound: Pick<SoundEmitter, 'PlaySound'>, path: string, volume: number): void {
  if (hasSoundEvent(path)) {
    sound.PlaySound(path, undefined, volume);
  }
}

/**
 * worldtiledefs.lua PlayFootstep: the footstep for the platform, ground creep, snow, mud or tile under the inst, sized
 * by its smallcreature / largecreature tag. `ispredicted` only concerns a network client, which the port has none of.
 */
export function PlayFootstep(inst: FootstepInst, volume?: number, ispredicted?: boolean): void {
  // Lua 90
  const sound = inst.SoundEmitter;
  // Lua 91
  if (sound !== undefined) {
    //override sounds
    // Lua 93
    if (inst.hasTag('gelblobbed')) {
      // Lua 94
      PlaySound(sound, 'dontstarve/movement/walk_goop', volume ?? 1);
      // Lua 95
      return;
    } else if (
      // Lua 96
      inst.footstepoverridefn &&
      inst.footstepoverridefn(volume, ispredicted)
    ) {
      // Lua 97
      return;
    }

    // Lua 100
    const my_platform = inst.GetCurrentPlatform();

    // Not ported (Lua 102): no ported locomotor has temporary ground tiles, so TempGroundTile is always nil.
    //   local tile = inst.components.locomotor ~= nil and inst.components.locomotor:TempGroundTile() or nil
    // Lua 103: GetTileInfo(nil) is nil.
    let tileinfo: TileInfo | undefined;

    // Lua 105
    const size_inst = inst;
    // Not ported (Lua 106-112): riding is not ported (no rider component), so the size is always the inst's own; the
    // roads that also read isplayer (Lua 150) are not ported either.
    //   local isplayer = inst:HasTag("player")
    //   if isplayer then
    //       local rider = inst.components.rider or inst.replica.rider
    //       if rider ~= nil and rider:IsRiding() then
    //           size_inst = rider:GetMount() or inst
    //       end
    //   end

    // Lua 114
    if (my_platform !== undefined) {
      const running = inst.sg !== undefined && inst.sg.hasStateTag('running');
      const sizesuffix = size_inst.hasTag('smallcreature')
        ? '_small'
        : size_inst.hasTag('largecreature')
          ? '_large'
          : '';
      // Lua 115-124
      PlaySound(
        sound,
        (running
          ? `dontstarve/movement/run_${my_platform.walksound}`
          : `dontstarve/movement/walk_${my_platform.walksound}`) + sizesuffix,
        volume ?? 1,
      );
      // Lua 125
      if (my_platform.second_walk_sound) {
        // Lua 126-135
        PlaySound(
          sound,
          (running
            ? `dontstarve/movement/run_${my_platform.second_walk_sound}`
            : `dontstarve/movement/walk_${my_platform.second_walk_sound}`) + sizesuffix,
          volume ?? 1,
        );
      }
    } else {
      // Lua 138
      const position = inst.getPosition();
      // Lua 139
      let soundpath: string | undefined;
      // Lua 141
      if (tileinfo === undefined) {
        //no temp ground tile from locomotor
        //see if we're walking on web/snow/mud
        // Lua 144
        const current = inst.GetCurrentTileType();
        tileinfo = current?.[1];
        // Lua 145
        if (current !== undefined && tileinfo !== undefined) {
          // Lua 146: a world without a GroundCreep has no creep.
          const oncreep = inst.worldServices?.groundCreep?.OnCreep(position) ?? false;
          // Lua 147-148: TheWorld.state.snowlevel and wetness; a standalone world has neither.
          const onsnow = !tileinfo.nogroundoverlays && (peekWorldContent(WorldContentKey.SnowLevel) ?? 0) > 0.15;
          const onmud = !tileinfo.nogroundoverlays && (peekWorldContent(WorldContentKey.Wetness) ?? 0) > 15;

          // Not ported (Lua 150-154): roads (RoadManager) are not ported, so no player is on one.
          //   if isplayer and not oncreep and RoadManager and RoadManager:IsOnRoad(x, 0, z) then
          //       tile = WORLD_TILES.ROAD
          //       tileinfo = GetTileInfo(WORLD_TILES.ROAD) or tileinfo
          //   end

          // Lua 156-160
          soundpath =
            (oncreep ? 'dontstarve/movement/run_web' : undefined) ||
            (onsnow ? tileinfo.snowsound : undefined) ||
            (onmud ? tileinfo.mudsound : undefined) ||
            undefined;
        }
      }

      // Lua 164-167
      const sizesuffix = size_inst.hasTag('smallcreature')
        ? '_small'
        : size_inst.hasTag('largecreature')
          ? '_large'
          : '';

      // Lua 169
      if (soundpath || tileinfo) {
        // Not ported (Lua 170-173): the hot rocks trap (TrapFumaroleUtil) is not ported, so there is none to sizzle.
        //   local hotrocks = TrapFumaroleUtil.GetTrapAtXZ(x, z)
        //   if hotrocks ~= nil then
        //       sound:PlaySoundWithParams("dontstarve/movement/run_hotrocks"..sizesuffix, ...)
        //   end

        // Lua 175
        if (soundpath) {
          //web/snow/mud sounds
          // Lua 177
          PlaySound(sound, soundpath + sizesuffix, volume ?? 1);
        } else if (tileinfo) {
          //run/walk sounds
          // Lua 180
          soundpath =
            inst.sg && inst.sg.hasStateTag('running') && tileinfo.runsound ? tileinfo.runsound : tileinfo.walksound;
          // Lua 196: a tile without footstep sounds plays nothing.
          if (soundpath !== undefined) {
            PlaySound(sound, soundpath + sizesuffix, volume ?? 1);
          }
        }
      }
    }
  }
}
