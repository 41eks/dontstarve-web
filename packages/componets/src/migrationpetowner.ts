import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { LuaFn } from './luaFn';

/** components/migrationpetowner.lua: the pet that migrates alongside an inventory item. */
export class MigrationPetOwner<Inst extends PrefabInstance = PrefabInstance> {
  readonly inst: Inst;
  private get_pet_fn?: LuaFn<[inst: Inst], PrefabInstance | undefined>;

  // Lua 1-8
  constructor(inst: Inst) {
    this.inst = inst;
  }

  // Lua 10-12. The list of pets a petfn may return (Lua 19-20, 32) is not ported: no ported item has several.
  SetPetFn(petfn: LuaFn<[inst: Inst], PrefabInstance | undefined>): void {
    this.get_pet_fn = petfn;
  }

  // Lua 14-24
  GetPet(): PrefabInstance | undefined {
    return this.get_pet_fn?.(this.inst);
  }

  // Lua 26-35
  GetAllPets(): PrefabInstance[] | undefined {
    const pet = this.GetPet();
    return pet === undefined ? undefined : [pet];
  }
}
