/** One saved cell of a DataGrid: its tile coordinates and value. */
export type DataGridEntry<T> = [x: number, y: number, data: T];

/**
 * datagrid.lua DataGrid: sparse data by tile. The Lua's tile coordinates start at 0; the project's cells are signed, so
 * the grid also takes its lowest one.
 */
export class DataGrid<T> {
  readonly grid = new Map<number, T>();
  readonly width: number;
  readonly height: number;
  private readonly min: number;

  constructor(width: number, height: number, min = 0) {
    this.width = width;
    this.height = height;
    this.min = min;
  }

  GetIndex(x: number, y: number): number {
    return (y - this.min) * this.width + (x - this.min);
  }

  GetXYFromIndex(index: number): [x: number, y: number] {
    return [(index % this.width) + this.min, Math.floor(index / this.width) + this.min];
  }

  GetDataAtPoint(x: number, y: number): T | undefined {
    return this.GetDataAtIndex(this.GetIndex(x, y));
  }

  SetDataAtPoint(x: number, y: number, data: T | undefined): void {
    this.SetDataAtIndex(this.GetIndex(x, y), data);
  }

  GetDataAtIndex(index: number): T | undefined {
    return this.grid.get(index);
  }

  SetDataAtIndex(index: number, data: T | undefined): void {
    if (data === undefined) {
      this.grid.delete(index);
    } else {
      this.grid.set(index, data);
    }
  }

  /** The cells by coordinates: an index depends on the size of the map, which is not part of the grid's save. */
  Save(): DataGridEntry<T>[] {
    return Array.from(this.grid, ([index, data]) => [...this.GetXYFromIndex(index), data]);
  }

  Load(grid: readonly Readonly<DataGridEntry<T>>[]): void {
    this.grid.clear();
    for (const [x, y, data] of grid) {
      this.SetDataAtPoint(x, y, data);
    }
  }
}
