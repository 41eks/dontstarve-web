// Scaffold from components/spidermutator.lua.

/** The mutator item: one of it is used up (stackable:Get():Remove()), or the item itself is removed. */
export interface SpiderMutatorInst {
  readonly components: { stackable?: { Consume(): unknown } };
  remove(): unknown;
}

/** The spider Mutate writes to: its prefab, the mutation fields the mutate state reads, and the event it is sent. */
export interface MutatedSpider<Giver = unknown> {
  readonly prefab: string;
  mutation_target?: string;
  mutator_giver?: Giver;
  PushEvent(event: 'mutate'): void;
}

/**
 * Lua 1-3: components/spidermutator.lua `SpiderMutator`.
 */
export class SpiderMutator<Inst extends SpiderMutatorInst = SpiderMutatorInst> {
  declare inst: Inst;
  mutation_target?: string;

  constructor(inst: Inst) {
    // Lua 2: self.inst = inst
    this.inst = inst;
  }

  /** Lua 5-7. */
  SetMutationTarget(target: string): void {
    // Lua 6: self.mutation_target = target
    this.mutation_target = target;
  }

  /** Lua 9-11. */
  CanMutate(spider: { readonly prefab: string }): boolean {
    // Lua 10: return spider.prefab ~= self.mutation_target
    return spider.prefab !== this.mutation_target;
  }

  /** Lua 13-41. */
  Mutate<Giver>(spider: MutatedSpider<Giver>, skip_event?: boolean, giver?: Giver): void {
    // Not ported (Lua 14-25): a held spider (its inventoryitem.owner set) is replaced in its owner's slot by a new
    // mutation_target that follows the giver. It needs inventory.lua's GetItemSlot and GiveItem(inst, slot) on the
    // player inventory and on container, which the TS inventory does not have (its GiveItem takes no slot). Until then
    // MUTATE_SPIDER on a held spider takes the branch below.
    // if spider.components.inventoryitem and spider.components.inventoryitem.owner ~= nil then
    //     local owner = spider.components.inventoryitem.owner
    //     local new_spider = SpawnPrefab(self.mutation_target)
    //     local component_name = owner.components.inventory ~= nil and "inventory" or "container"
    //     local slot = owner.components[component_name]:GetItemSlot(spider)
    //     owner.components[component_name]:RemoveItem(spider)
    //     spider:Remove()
    //     owner.components[component_name]:GiveItem(new_spider, slot)
    //     new_spider.components.follower:SetLeader(giver)
    // else
    // Lua 27: spider.mutation_target = self.mutation_target
    spider.mutation_target = this.mutation_target;
    // Lua 28: spider.mutator_giver = giver
    spider.mutator_giver = giver;
    if (
      // Lua 30: not skip_event
      !skip_event
    ) {
      // Lua 31: spider:PushEvent("mutate")
      spider.PushEvent('mutate');
    }
    if (
      // Lua 36: self.inst.components.stackable
      this.inst.components.stackable !== undefined
    ) {
      // Lua 37: self.inst.components.stackable:Get():Remove()
      this.inst.components.stackable.Consume();
    } else {
      // Lua 39: self.inst:Remove()
      this.inst.remove();
    }
  }
}
