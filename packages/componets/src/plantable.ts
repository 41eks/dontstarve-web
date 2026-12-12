/**
 * components/plantable.lua, from `pnpm extract:lua --scaffold components/plantable.lua`: what a seed grows into on a
 * farm plot. grower:PlantItem reads `product` (a prefab, or a function of the seed that picks one) and `growtime`.
 */
export class Plantable<Inst = unknown> {
  readonly inst: Inst;
  /** plantable.growtime: seconds the crop takes to mature, before the farm plot's growrate. */
  growtime = 120;
  /** plantable.product: nil plants the seed's own prefab. */
  product?: string | ((inst: Inst) => string);

  constructor(inst: Inst) {
    this.inst = inst;
  }
}
