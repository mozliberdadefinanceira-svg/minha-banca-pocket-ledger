import { roundAmount } from "../services/localeService";

/** Notes/coins in circulation, used for quick "received" buttons. */
export const BANKNOTES: Record<"MZ" | "BR", number[]> = {
  MZ: [20, 50, 100, 200, 500, 1000],
  BR: [2, 5, 10, 20, 50, 100, 200],
};

export function banknotesFor(country?: string): number[] {
  return BANKNOTES[country === "BR" ? "BR" : "MZ"];
}

/** Change to give back; negative means the customer still owes money. */
export function computeChange(total: number, received: number): number {
  return roundAmount(received - total);
}

/** Smallest note-based amounts that cover the total (for "suggested" buttons). */
export function suggestedAmounts(total: number, country?: string): number[] {
  if (total <= 0) return [];
  const notes = banknotesFor(country);
  const out = new Set<number>([roundAmount(total)]);
  for (const n of notes) {
    const v = Math.ceil(total / n) * n;
    if (v >= total) out.add(roundAmount(v));
  }
  return [...out].sort((a, b) => a - b).slice(0, 4);
}

export interface CartLine {
  productId: number;
  name: string;
  unit: string;
  quantity: number;
  sellingPrice: number;
  purchasePrice: number;
  stock: number;
}

/** Adds one unit of a product to the cart (used by each barcode read). */
export function addToCart(cart: CartLine[], p: Omit<CartLine, "quantity">): CartLine[] {
  const i = cart.findIndex((l) => l.productId === p.productId);
  if (i === -1) return [...cart, { ...p, quantity: 1 }];
  return cart.map((l, j) => (j === i ? { ...l, quantity: l.quantity + 1 } : l));
}

export function cartTotal(cart: CartLine[]): number {
  return roundAmount(cart.reduce((s, l) => s + l.quantity * l.sellingPrice, 0));
}
