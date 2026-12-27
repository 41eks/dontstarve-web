import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/** net_bool(GUID, name, dirtyevent): setting another value pushes `dirtyevent` at the inst. There is one simulation. */
export class NetBool {
  private readonly inst: PrefabInstance;
  private readonly dirtyevent: string;
  private current = false;

  constructor(inst: PrefabInstance, dirtyevent: string) {
    this.inst = inst;
    this.dirtyevent = dirtyevent;
  }

  value(): boolean {
    return this.current;
  }

  set(value: boolean): void {
    if (this.current !== value) {
      this.current = value;
      this.inst.PushEvent(this.dirtyevent);
    }
  }
}
