import type { Vector3 } from 'three';
import { SpriteState, type ArchiveSpriteSource } from '@dontstarve-web/display';
import { PrefabInstance } from './prefabInstance';

/**
 * The inst of a fire that Burnable:SpawnFX spawns on its owner. The owner draws it, so it has no model of its own in
 * the scene: its world position is its follower's, or else its owner's, whose child it is. Its prefab puts it in the Ents with TheSim.track once
 * it has its components, so that heat is found there.
 */
export class FireInstance extends PrefabInstance {
  private readonly owner: PrefabInstance;
  constructor(
    prefab: string,
    clip: { readonly name: string; readonly billboard?: boolean },
    source: ArchiveSpriteSource,
    owner: PrefabInstance,
  ) {
    super(prefab, new SpriteState({ ...clip, plainClips: source }), undefined, owner.status);
    this.owner = owner;
    this.persists = false;
    owner.AddChild(this);
  }
  /** Transform:GetWorldPosition of the child. */
  // conventions-allow instance-method: overrides the engine's Transform query, which has no Lua function
  override getPosition(): Vector3 {
    return this.Follower?.getPosition() ?? this.owner.getPosition();
  }
}
