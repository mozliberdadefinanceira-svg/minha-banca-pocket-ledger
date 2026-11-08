import { describe, it, expect } from "vitest";
import { banknotesFor, computeChange, suggestedAmounts, addToCart, cartTotal } from "../app/lib/pdv";

describe("PDV rápido", () => {
  it("usa cédulas de Meticais em Moçambique e de Reais no Brasil", () => {
    expect(banknotesFor("MZ")).toEqual([20, 50, 100, 200, 500, 1000]);
    expect(banknotesFor("BR")).toEqual([2, 5, 10, 20, 50, 100, 200]);
  });
  it("calcula o troco e indica quando falta dinheiro", () => {
    expect(computeChange(135, 200)).toBe(65);
    expect(computeChange(49.9, 50)).toBe(0.1);
    expect(computeChange(100, 50)).toBe(-50);
  });
  it("sugere valores que cobrem o total", () => {
    expect(suggestedAmounts(135, "MZ")).toEqual([135, 140, 150, 200]);
  });
  it("cada leitura do mesmo código soma uma unidade", () => {
    const p = { productId: 1, name: "Arroz", unit: "un", sellingPrice: 50, purchasePrice: 40, stock: 9 };
    const cart = addToCart(addToCart([], p), p);
    expect(cart[0].quantity).toBe(2);
    expect(cartTotal(cart)).toBe(100);
  });
});
