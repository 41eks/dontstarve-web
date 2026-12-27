// Scaffold from prefabs/attunable_classified.lua.
import { SpriteState } from '@dontstarve-web/display';
import type { AttunableProxy, Attuner } from '../../componets/src/attuner';
import { PrefabInstance } from './prefabInstance';

/** The player an attunable_classified is parented to. */
type AttunerPlayer = PrefabInstance & { readonly components: { attuner?: Attuner } };

export class AttunableClassifiedInstance extends PrefabInstance implements AttunableProxy {
  source_guid?: PrefabInstance;
  _parent?: AttunerPlayer;
  AttachToPlayer!: AttunableProxy['AttachToPlayer'];
  IsAttunableType!: AttunableProxy['IsAttunableType'];
}

/** Lua 1-5. */
function OnRemoveEntity(inst: AttunableClassifiedInstance): void {
  inst._parent?.components.attuner?.UnregisterAttunedSource(inst);
}

/** Lua 7-15. */
function RegisterAttunableToPlayer(inst: AttunableClassifiedInstance, player: AttunerPlayer): void {
  // Lua 8: inst._parent = inst.entity:GetParent()
  inst._parent = player;
  // Lua 11-14
  if (player.components.attuner !== undefined) {
    player.components.attuner.RegisterAttunedSource(inst);
    inst.onRemove(() => OnRemoveEntity(inst));
  }
}

/** Lua 17-22. */
function AttachToPlayer(inst: AttunableClassifiedInstance, player: AttunerPlayer, source: PrefabInstance): void {
  // Not ported (Lua 18): single simulation. inst.Network:SetClassifiedTarget(player)
  // Lua 19: inst.entity:SetParent(player.entity)
  player.AddChild(inst);
  // Lua 20: inst.source_guid:set(source.GUID)
  inst.source_guid = source;
  // Lua 21
  RegisterAttunableToPlayer(inst, player);
}

/** Lua 24-26. */
function IsAttunableType(inst: AttunableClassifiedInstance, tag: string): boolean {
  return inst.hasTag(tag);
}

/** Lua 28-55. */
export function fn(): AttunableClassifiedInstance {
  const inst = new AttunableClassifiedInstance('attunable_classified', new SpriteState({ name: '', billboard: false }));
  // Lua 32: inst.entity:Hide()
  inst.Hide();
  // Lua 33
  inst.addTag('CLASSIFIED');
  // Lua 41
  inst.IsAttunableType = tag => IsAttunableType(inst, tag);
  // Not ported (Lua 43-47): clients register the proxy once its values arrive.
  // Lua 49
  inst.persists = false;
  // Lua 51
  inst.AttachToPlayer = (player, source) => AttachToPlayer(inst, player, source);
  return inst;
}
