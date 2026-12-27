/** components/symbolswapdata.lua: the build and symbol equipment can use to depict the item. */
export class SymbolSwapData {
  build?: string;
  symbol?: string;
  is_skinned?: boolean;

  constructor(_inst: object) {}

  SetData(build: string, symbol: string, isSkinned?: boolean): void {
    this.build = build;
    this.symbol = symbol;
    this.is_skinned = isSkinned;
  }
}
