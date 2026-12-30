import type { AttunableProxy, Attuner } from './attuner';
import type { EntityEventListener, PrefabInstance } from '../../prefab/src/prefabInstance';
import { prefabInstance } from '../../prefab/src/prefabInstance';
import type { EventData } from './entityEvents';
import type { LuaFn } from './luaFn';
import { TheWorld } from '../../prefab/src/TheWorld';

/** constants.lua EQUIVALENT_ATTUNABLE_TAGS: tags that replace each other. */
const EQUIVALENT_ATTUNABLE_TAGS: Readonly<Record<string, string>> = {
  remoteresurrector: 'gravestoneresurrector',
  gravestoneresurrector: 'remoteresurrector',
};

/** What attunes: a player with a userid and an `attuner`. */
export type AttunablePlayer = PrefabInstance & {
  readonly userid?: string;
  readonly components: { readonly attuner?: Attuner };
};
/** What actions and the respawn read of any target's attunable. */
export interface AttunableTarget {
  GetAttunableTag(): string | undefined;
  LinkToPlayer(player: import('../../prefab/src/player_common').PlayerInstance, isloading?: boolean): AttuneResult;
}
export type AttuneResult = readonly [success: boolean, reason?: string];
export interface AttunableSaveData {
  readonly links: readonly string[];
}
type LinkFn<Inst, Player> = LuaFn<[inst: Inst, player: Player, isloading: boolean | undefined]>;

declare module './entityEvents' {
  interface EntityEventData {
    /** attunable.lua LinkToPlayer: the player attuned to an entity of `prefab`. */
    attuned: { readonly prefab: string; readonly tag?: string; readonly isloading?: boolean };
  }
}

/**
 * Lua 1-46: components/attunable.lua. `SpawnPrefab("attunable_classified")` is given by the prefab that adds the
 * component; AllPlayers is the project's one player, `worldServices.player`.
 */
export class Attunable<Inst extends PrefabInstance = PrefabInstance, Player extends AttunablePlayer = AttunablePlayer> {
  readonly inst: Inst;
  private readonly spawnClassified: () => AttunableProxy;
  /** self.attuned_players: player → its attunable_classified. */
  private readonly attuned_players = new Map<PrefabInstance, AttunableProxy>();
  /** self.attuned_userids: attuned players who are not in the world. */
  private readonly attuned_userids = new Set<string>();
  private attunable_tag?: string;
  onattunecostfn?: LuaFn<[inst: Inst, player: Player], AttuneResult>;
  onlinkfn?: LinkFn<Inst, Player>;
  onunlinkfn?: LinkFn<Inst, Player>;
  private stopPlayerJoined?: () => void;

  constructor(inst: Inst, spawnClassified: () => AttunableProxy) {
    // Lua 2
    this.inst = inst;
    this.spawnClassified = spawnClassified;
    // Not ported (Lua 4): only clients find what they are attuned to by its GUID tag.
    //   inst:AddTag("ATTUNABLE_ID_"..tostring(inst.GUID))
    // Lua 45: inst:ListenForEvent("ms_playerjoined", self.onplayerjoined, TheWorld)
    this.stopPlayerJoined = TheWorld.ListenForEvent('ms_playerjoined', this.onplayerjoined);
  }

  /** Lua 20-31. */
  private readonly onplayerattuned: EntityEventListener<PrefabInstance, EventData<'attuned'>> = (player, data) => {
    // Lua 21
    let same_type = data.prefab === this.inst.prefab;
    // Lua 22-26
    if (
      !same_type &&
      data.tag !== undefined &&
      this.attunable_tag !== undefined &&
      (data.tag === this.attunable_tag || data.tag === EQUIVALENT_ATTUNABLE_TAGS[this.attunable_tag])
    ) {
      same_type = true;
    }
    // Lua 27-30: attuning to another of the same type releases this one.
    if (same_type) {
      this.UnlinkFromPlayer(player as Player, data.isloading);
    }
  };

  /** Lua 33-36. */
  private readonly onplayerremoved: EntityEventListener<PrefabInstance> = player => {
    this.attuned_userids.add((player as Player).userid!);
    this.attuned_players.delete(player);
  };

  /** Lua 38-43. */
  private readonly onplayerjoined = (player: PrefabInstance): void => {
    const { userid } = player as Player;
    // Lua 39-42
    if (userid !== undefined && this.attuned_userids.delete(userid)) {
      this.LinkToPlayer(player as Player, true);
    }
  };

  /** Lua 48-58. */
  OnRemoveEntity(): void {
    // Not ported (Lua 49): the clients' GUID tag.
    // Lua 50
    this.stopPlayerJoined?.();
    this.stopPlayerJoined = undefined;
    // Lua 51-57
    for (const player of [...this.attuned_players.keys()]) {
      this.UnlinkFromPlayer(player as Player);
    }
  }

  // Lua 60: Attunable.OnRemoveFromEntity = Attunable.OnRemoveEntity
  OnRemoveFromEntity(): void {
    this.OnRemoveEntity();
  }

  /** Lua 62-64. */
  GetAttunableTag(): string | undefined {
    return this.attunable_tag;
  }

  /** Lua 66-68. */
  SetAttunableTag(tag: string): void {
    this.attunable_tag = tag;
  }

  /** Lua 70-72. */
  SetOnAttuneCostFn(fn: typeof this.onattunecostfn): void {
    this.onattunecostfn = fn;
  }

  /** Lua 74-76. */
  SetOnLinkFn(fn: typeof this.onlinkfn): void {
    this.onlinkfn = fn;
  }

  /** Lua 78-80. */
  SetOnUnlinkFn(fn: typeof this.onunlinkfn): void {
    this.onunlinkfn = fn;
  }

  /** Lua 82-84. */
  IsAttuned(player: PrefabInstance): boolean {
    return this.attuned_players.has(player);
  }

  /** Lua 86-91. */
  CanAttune(player: Player): boolean {
    return !!player.userid && player.components.attuner !== undefined && !this.IsAttuned(player);
  }

  /** Lua 93-119. */
  LinkToPlayer(player: Player, isloading?: boolean): AttuneResult {
    // Lua 94-96
    if (!this.CanAttune(player)) {
      return [false];
    }
    // Lua 98-103
    if (!isloading && this.onattunecostfn !== undefined) {
      const [success, reason] = this.onattunecostfn(this.inst, player);
      if (!success) {
        return [false, reason];
      }
    }
    // Lua 105
    const proxy = this.spawnClassified();
    this.attuned_players.set(player, proxy);
    // Lua 106-108
    if (this.attunable_tag !== undefined) {
      proxy.addTag(this.attunable_tag);
    }
    // Lua 109
    proxy.AttachToPlayer(player, this.inst);
    // Lua 111: any other of its type releases the player, as it is not listening here yet.
    player.PushEvent('attuned', { prefab: this.inst.prefab, tag: this.attunable_tag, isloading });
    // Lua 112-113
    this.inst.ListenForEvent('onremove', this.onplayerremoved, player);
    this.inst.ListenForEvent('attuned', this.onplayerattuned, player);
    // Lua 115-117
    this.onlinkfn?.(this.inst, player, isloading);
    // Lua 118
    return [true];
  }

  /** Lua 121-135. */
  UnlinkFromPlayer(player: Player, isloading?: boolean): void {
    // Lua 122-124
    const proxy = this.attuned_players.get(player);
    if (proxy === undefined) {
      return;
    }
    // Lua 126-127
    proxy.remove();
    this.attuned_players.delete(player);
    // Lua 129-130
    this.inst.RemoveEventCallback('onremove', this.onplayerremoved as EntityEventListener, player);
    this.inst.RemoveEventCallback('attuned', this.onplayerattuned as EntityEventListener, player);
    // Lua 132-134
    this.onunlinkfn?.(this.inst, player, isloading);
  }

  /** Lua 137-146. */
  OnSave(): AttunableSaveData | undefined {
    const userids = [...this.attuned_players.keys()].map(player => (player as Player).userid!);
    userids.push(...this.attuned_userids);
    return userids.length > 0 ? { links: userids } : undefined;
  }

  /** Lua 148-164. */
  OnLoad(data: AttunableSaveData | undefined): void {
    // Lua 151-155: for i, v in ipairs(AllPlayers) do
    const player = prefabInstance<Player>(this.inst.worldServices?.player);
    // Lua 156-162
    for (const userid of data?.links ?? []) {
      if (player !== undefined && player.userid === userid) {
        this.LinkToPlayer(player, true);
      } else {
        this.attuned_userids.add(userid);
      }
    }
  }

  // Not ported (Lua 166-180): GetDebugString.
}
