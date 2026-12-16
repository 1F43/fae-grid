/** A Fenwick tree keeps row measurements and pixel lookups logarithmic. */
export class RowOffsets {
  private readonly sums: Float64Array;
  private readonly step: number;

  constructor(keys: readonly string[], height: (key: string) => number) {
    const sums = this.sums = new Float64Array(keys.length + 1);
    this.step = keys.length ? 2 ** Math.floor(Math.log2(keys.length)) : 0;
    for (let i = 1; i < sums.length; i++) {
      sums[i] += height(keys[i - 1]);
      const parent = i + (i & -i);
      if (parent < sums.length) sums[parent] += sums[i];
    }
  }

  adjust(index: number, delta: number) {
    for (let i = index + 1; i < this.sums.length; i += i & -i) this.sums[i] += delta;
  }

  top(index: number) {
    let total = 0;
    for (let i = index; i > 0; i -= i & -i) total += this.sums[i];
    return total;
  }

  at(pixel: number) {
    let index = 0, total = 0;
    for (let step = this.step; step > 0; step >>>= 1) {
      const next = index + step;
      if (next < this.sums.length && total + this.sums[next] <= pixel) {
        total += this.sums[next];
        index = next;
      }
    }
    return index;
  }
}
