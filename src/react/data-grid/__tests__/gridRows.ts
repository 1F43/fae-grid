/** Supplies make rows for tests that share this fixture. */

export interface StressRow { id: string; symbol: string; price: number; offscreenValue: number }
export const makeRows = (count: number): StressRow[] => Array.from({ length: count }, (_, index) => ({
  id: `row-${index}`,
  symbol: `SYMBOL-${index}`,
  price: index + .25,
  offscreenValue: index,
}));

