export function clampQuantity(quantity: number): number {
  return Math.min(11, Math.max(0, quantity));
}
