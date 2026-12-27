import type { LuaFn } from './luaFn';

interface SpawnedObject {
  readonly entityId?: string;
}

export interface ObjectSpawnerSave {
  objects: (string | number)[];
}

export class ObjectSpawner<Inst = object, ObjectType extends SpawnedObject = SpawnedObject> {
  private readonly owned: ObjectType[] = [];
  onnewobjectfn?: LuaFn<[inst: Inst, object: ObjectType]>;

  readonly inst: Inst;
  private readonly spawn: (prefab: string, skin?: string) => ObjectType | undefined;
  constructor(inst: Inst, spawn: (prefab: string, skin?: string) => ObjectType | undefined) {
    this.inst = inst;
    this.spawn = spawn;
  }

  get objects(): readonly ObjectType[] {
    return this.owned;
  }

  TakeOwnership(object: ObjectType): void {
    if (!this.owned.includes(object)) {
      this.owned.push(object);
      this.onnewobjectfn?.(this.inst, object);
    }
  }

  ReleaseObject(object: ObjectType): void {
    const index = this.owned.indexOf(object);
    if (index >= 0) {
      this.owned.splice(index, 1);
    }
  }

  SpawnObject(prefab: string, skin?: string): ObjectType | undefined {
    const object = this.spawn(prefab, skin);
    if (object) {
      this.TakeOwnership(object);
    }
    return object;
  }

  OnSave(): ObjectSpawnerSave | undefined {
    const objects = this.owned.flatMap(object => (object.entityId === undefined ? [] : [object.entityId]));
    return objects.length ? { objects } : undefined;
  }

  LoadPostPass(find: (id: string) => ObjectType | undefined, data: ObjectSpawnerSave): void {
    for (const id of data.objects) {
      const object = find(String(id));
      if (object) {
        this.TakeOwnership(object);
      }
    }
  }
}
