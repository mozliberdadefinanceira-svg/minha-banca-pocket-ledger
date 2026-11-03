import { db } from "../db/db";
import { roundAmount } from "./localeService";

export interface StockChangeResult {
  success: boolean;
  productId: number;
  productName: string;
  previousQty: number;
  newQty: number;
  error?: string;
}

/**
 * Atomically deduz a quantidade de um produto diretamente no banco de dados Dexie
 * usando transação de escrita para evitar condições de corrida entre vendas e sincronização.
 */
export async function deductProductStockAtomic(
  productId: number,
  quantityToDeduct: number,
): Promise<StockChangeResult> {
  const qty = Number(quantityToDeduct);
  if (isNaN(qty) || qty <= 0) {
    return {
      success: false,
      productId,
      productName: "",
      previousQty: 0,
      newQty: 0,
      error: "Quantidade inválida",
    };
  }

  return await db.transaction("rw", db.products, async () => {
    const product = await db.products.get(productId);
    if (!product) {
      return {
        success: false,
        productId,
        productName: "",
        previousQty: 0,
        newQty: 0,
        error: "Produto não encontrado",
      };
    }

    const currentQty = Number(product.quantity) || 0;
    const newQty = Math.max(0, roundAmount(currentQty - qty));

    await db.products.update(productId, {
      quantity: newQty,
      updatedAt: Date.now(),
    });

    return {
      success: true,
      productId,
      productName: product.name,
      previousQty: currentQty,
      newQty,
    };
  });
}

/**
 * Atomically deduz a quantidade de múltiplos produtos em uma ÚNICA transação Dexie de alta velocidade.
 * Evita bloqueios repetitivos de disco ao finalizar vendas com múltiplos itens no carrinho.
 */
export async function deductProductStockBatch(
  items: { productId: number; quantity: number }[],
): Promise<StockChangeResult[]> {
  if (!items || items.length === 0) return [];

  return await db.transaction("rw", db.products, async () => {
    const results: StockChangeResult[] = [];

    for (const item of items) {
      const qty = Number(item.quantity);
      if (isNaN(qty) || qty <= 0) {
        results.push({
          success: false,
          productId: item.productId,
          productName: "",
          previousQty: 0,
          newQty: 0,
          error: "Quantidade inválida",
        });
        continue;
      }

      const product = await db.products.get(item.productId);
      if (!product) {
        results.push({
          success: false,
          productId: item.productId,
          productName: "",
          previousQty: 0,
          newQty: 0,
          error: "Produto não encontrado",
        });
        continue;
      }

      const currentQty = Number(product.quantity) || 0;
      const newQty = Math.max(0, roundAmount(currentQty - qty));

      await db.products.update(item.productId, {
        quantity: newQty,
        updatedAt: Date.now(),
      });

      results.push({
        success: true,
        productId: item.productId,
        productName: product.name,
        previousQty: currentQty,
        newQty,
      });
    }

    return results;
  });
}

/**
 * Atomically restaura a quantidade de um produto (ex: cancelamento/estorno de venda).
 */
export async function restoreProductStockAtomic(
  productId: number,
  quantityToRestore: number,
): Promise<StockChangeResult> {
  const qty = Number(quantityToRestore);
  if (isNaN(qty) || qty <= 0) {
    return {
      success: false,
      productId,
      productName: "",
      previousQty: 0,
      newQty: 0,
      error: "Quantidade inválida",
    };
  }

  return await db.transaction("rw", db.products, async () => {
    const product = await db.products.get(productId);
    if (!product) {
      return {
        success: false,
        productId,
        productName: "",
        previousQty: 0,
        newQty: 0,
        error: "Produto não encontrado",
      };
    }

    const currentQty = Number(product.quantity) || 0;
    const newQty = roundAmount(currentQty + qty);

    await db.products.update(productId, {
      quantity: newQty,
      updatedAt: Date.now(),
    });

    return {
      success: true,
      productId,
      productName: product.name,
      previousQty: currentQty,
      newQty,
    };
  });
}

/**
 * Atomically repõe estoque (ex: entrada de mercadoria).
 */
export async function replenishProductStockAtomic(
  productId: number,
  quantityToAdd: number,
  options?: { purchasePrice?: number; sellingPrice?: number },
): Promise<StockChangeResult> {
  const qty = Number(quantityToAdd);
  if (isNaN(qty) || qty <= 0) {
    return {
      success: false,
      productId,
      productName: "",
      previousQty: 0,
      newQty: 0,
      error: "Quantidade inválida",
    };
  }

  return await db.transaction("rw", db.products, async () => {
    const product = await db.products.get(productId);
    if (!product) {
      return {
        success: false,
        productId,
        productName: "",
        previousQty: 0,
        newQty: 0,
        error: "Produto não encontrado",
      };
    }

    const currentQty = Number(product.quantity) || 0;
    const newQty = roundAmount(currentQty + qty);

    const updates: any = {
      quantity: newQty,
      updatedAt: Date.now(),
    };

    if (options?.purchasePrice !== undefined && options.purchasePrice > 0) {
      updates.purchasePrice = options.purchasePrice;
    }
    if (options?.sellingPrice !== undefined && options.sellingPrice > 0) {
      updates.sellingPrice = options.sellingPrice;
    }

    await db.products.update(productId, updates);

    return {
      success: true,
      productId,
      productName: product.name,
      previousQty: currentQty,
      newQty,
    };
  });
}
