import { Product, SaleItem } from "../types";
import { roundAmount } from "./localeService";

/**
 * SERVIÇO CENTRAL DE CÁLCULO FINANCEIRO E DE ESTOQUE
 *
 * Regras Oficiais do Sistema Minha Banca:
 * 1. Custo unitário real = Investimento total ÷ Quantidade comprada
 * 2. Lucro por unidade = Preço de venda unitário - Custo unitário real
 * 3. Valor total investido no produto = Quantidade em estoque × Custo unitário real
 * 4. Valor potencial de venda = Quantidade em estoque × Preço de venda unitário
 * 5. Lucro potencial = (Preço de venda unitário - Custo unitário real) × Quantidade em estoque
 *
 * Durante a Venda:
 * - Lucro do item = Quantidade vendida × (Preço de venda - Custo unitário)
 * - Lucro da venda = Soma do lucro dos itens - Desconto aplicado
 */

/**
 * Calcula o custo unitário real a partir do investimento total, despesas adicionais e quantidade comprada
 * Exemplo: Investimento 600 MT + Despesa 100 MT com 20 kg = Custo unitário real de 35 MT/kg
 */
export function calculateUnitCost(
  totalInvestment: number,
  quantityBought: number,
  expense: number = 0,
): number {
  if (!quantityBought || quantityBought <= 0 || isNaN(quantityBought)) return 0;
  const inv = Number(totalInvestment) || 0;
  const exp = Number(expense) || 0;
  const totalCost = inv + exp;
  return roundAmount(totalCost / quantityBought);
}

/**
 * Calcula o lucro por unidade (pode ser negativo em caso de prejuízo real)
 */
export function calculateUnitProfit(sellingPrice: number, unitCost: number): number {
  const sell = Number(sellingPrice) || 0;
  const cost = Number(unitCost) || 0;
  return roundAmount(sell - cost);
}

/**
 * Calcula o valor investido no estoque atual de um produto
 */
export function calculateProductStockInvestment(quantity: number, unitCost: number): number {
  const qty = Number(quantity) || 0;
  const cost = Number(unitCost) || 0;
  return roundAmount(qty * cost);
}

/**
 * Calcula o valor potencial de venda do estoque atual de um produto
 */
export function calculateProductPotentialRevenue(quantity: number, sellingPrice: number): number {
  const qty = Number(quantity) || 0;
  const price = Number(sellingPrice) || 0;
  return roundAmount(qty * price);
}

/**
 * Calcula o lucro potencial do estoque atual de um produto
 * (Preço de Venda - Custo Unitário) × Quantidade
 */
export function calculateProductPotentialProfit(
  quantity: number,
  sellingPrice: number,
  unitCost: number,
): number {
  const qty = Number(quantity) || 0;
  const unitProfit = calculateUnitProfit(sellingPrice, unitCost);
  return roundAmount(qty * unitProfit);
}

/**
 * Resumo detalhado do lote durante o cadastro ou edição de um produto
 */
export interface LotCalculationSummary {
  quantity: number;
  totalInvestment: number;
  expense: number;
  totalCostOfLot: number;
  unitSellingPrice: number;
  unitCost: number;
  unitProfit: number;
  potentialRevenue: number;
  expectedTotalProfit: number;
  isLoss: boolean;
}

/**
 * Calcula o resumo do lote baseado nas respostas do formulário
 * - Quantidade comprada (ex: 20 kg)
 * - Investimento total nas quantidades (ex: 600 MT)
 * - Despesas adicionais (ex: 100 MT de transporte/carregamento)
 * - Preço de venda por unidade (ex: 60 MT/kg)
 *
 * Lucro correto = Venda total - Investimento total - Despesas
 * Exemplo: 1.200 - 600 - 100 = 500 MT
 */
export function calculateLotSummary(
  quantityInput: number | string,
  totalInvestmentInput: number | string,
  unitSellingPriceInput: number | string,
  expenseInput?: number | string,
): LotCalculationSummary {
  const quantity = Math.max(0, Number(quantityInput) || 0);
  const totalInvestment = Math.max(0, Number(totalInvestmentInput) || 0);
  const expense = Math.max(0, Number(expenseInput) || 0);
  const unitSellingPrice = Math.max(0, Number(unitSellingPriceInput) || 0);

  const totalCostOfLot = roundAmount(totalInvestment + expense);
  const unitCost = quantity > 0 ? calculateUnitCost(totalInvestment, quantity, expense) : 0;
  const unitProfit = calculateUnitProfit(unitSellingPrice, unitCost);
  const potentialRevenue = calculateProductPotentialRevenue(quantity, unitSellingPrice);
  const expectedTotalProfit = roundAmount(potentialRevenue - totalCostOfLot);

  return {
    quantity,
    totalInvestment: roundAmount(totalInvestment),
    expense: roundAmount(expense),
    totalCostOfLot,
    unitSellingPrice: roundAmount(unitSellingPrice),
    unitCost,
    unitProfit,
    potentialRevenue,
    expectedTotalProfit,
    isLoss: expectedTotalProfit < 0,
  };
}

/**
 * Audita e repara com segurança produtos cujo custo unitário foi incorretamente salvo
 * como o valor total do lote (ex: purchasePrice = 600 em vez de 30 para 20 unidades).
 */
export async function auditAndRepairAllProducts(dbInstance: any): Promise<number> {
  if (!dbInstance?.products) return 0;
  try {
    const products: Product[] = await dbInstance.products.toArray();
    let repairedCount = 0;

    for (const p of products) {
      if (p.deleted) continue;

      const qty = Number(p.quantity) || 0;
      const cost = Number(p.purchasePrice) || 0;
      const sell = Number(p.sellingPrice) || 0;

      // Heurística de segurança: Se o custo unitário cadastrado for superior ao preço de venda,
      // a quantidade for maior que 1, e a divisão (custo ÷ quantidade) resultar em valor inferior ao preço de venda,
      // detectamos inequivocamente que o utilizador digitou o investimento total no campo de custo.
      if (cost > sell && qty > 1 && sell > 0) {
        const proportionalCost = roundAmount(cost / qty);
        if (proportionalCost <= sell * 1.5) {
          await dbInstance.products.update(p.id!, {
            purchasePrice: proportionalCost,
            updatedAt: Date.now(),
          });
          repairedCount++;
          console.log(
            `[Audit] Produto "${p.name}" corrigido: Custo unitário ajustado de ${cost} para ${proportionalCost} (Qtd: ${qty})`,
          );
        }
      }
    }

    return repairedCount;
  } catch (err) {
    console.error("[Audit] Erro ao auditar produtos:", err);
    return 0;
  }
}

export interface StockSummary {
  totalProducts: number;
  totalPhysicalQuantity: number;
  totalStockCost: number; // Custo Total de Compra / Investimento Total em Estoque
  totalPotentialRevenue: number; // Valor Potencial de Venda Total
  totalPotentialProfit: number; // Lucro Potencial Total (pode incluir itens com prejuízo real)
}

/**
 * Calcula o resumo global de todo o inventário
 */
export function calculateStockSummary(products: Product[]): StockSummary {
  const activeProducts = products.filter((p) => !p.deleted);

  let totalPhysicalQuantity = 0;
  let totalStockCost = 0;
  let totalPotentialRevenue = 0;
  let totalPotentialProfit = 0;

  for (const p of activeProducts) {
    const qty = Number(p.quantity) || 0;
    const cost = Number(p.purchasePrice) || 0;
    const price = Number(p.sellingPrice) || 0;

    totalPhysicalQuantity += qty;
    totalStockCost += calculateProductStockInvestment(qty, cost);
    totalPotentialRevenue += calculateProductPotentialRevenue(qty, price);
    totalPotentialProfit += calculateProductPotentialProfit(qty, price, cost);
  }

  return {
    totalProducts: activeProducts.length,
    totalPhysicalQuantity: roundAmount(totalPhysicalQuantity),
    totalStockCost: roundAmount(totalStockCost),
    totalPotentialRevenue: roundAmount(totalPotentialRevenue),
    totalPotentialProfit: roundAmount(totalPotentialProfit),
  };
}

/**
 * Calcula o novo custo médio ponderado na reposição/aumento de estoque
 */
export function calculateReplenishedWeightedCost(
  currentQty: number,
  currentUnitCost: number,
  addedQty: number,
  newPurchaseTotal: number | null,
): { newQty: number; newUnitCost: number } {
  const cQty = Math.max(0, Number(currentQty) || 0);
  const cCost = Math.max(0, Number(currentUnitCost) || 0);
  const aQty = Math.max(0, Number(addedQty) || 0);
  const newQty = roundAmount(cQty + aQty);

  if (newPurchaseTotal === null || isNaN(newPurchaseTotal) || newPurchaseTotal <= 0) {
    // Apenas aumenta quantidade física mantendo o custo unitário atual
    return { newQty, newUnitCost: cCost };
  }

  const currentTotalCost = cQty * cCost;
  const newTotalCost = currentTotalCost + Number(newPurchaseTotal);
  const newUnitCost = newQty > 0 ? roundAmount(newTotalCost / newQty) : 0;

  return { newQty, newUnitCost };
}

/**
 * Resultado do cálculo proporcional ao diminuir/retirar quantidade de estoque
 */
export interface DecreasedStockResult {
  newQty: number;
  deductedInvestment: number;
  newBaseInvestment: number;
  deductedExpense: number;
  newExpense: number;
  newUnitCost: number;
  remainingPotentialProfit: number;
  remainingPotentialRevenue: number;
}

/**
 * Calcula a redução proporcional de estoque e investimento
 * Exemplo:
 * Produto: Açúcar | Qtd: 20 kg | Investimento: 1.800 MT | Venda: 100 MT/kg
 * Retirada de 5 kg:
 * - Reduz 5 kg -> Restam 15 kg
 * - Investimento deduzido proporcional: (1.800 / 20) * 5 = 450 MT
 * - Novo investimento restante: 1.350 MT
 * - Custo unitário mantido: 90 MT/kg
 * - Lucro potencial restante: 15 * 100 - 1350 = 150 MT
 */
export function calculateDecreasedStock(
  currentQty: number,
  currentUnitCost: number,
  qtyToRemove: number,
  sellingPrice: number,
  currentBaseInvestment?: number,
  currentExpense?: number,
): DecreasedStockResult {
  const cQty = Math.max(0, Number(currentQty) || 0);
  const cUnitCost = Math.max(0, Number(currentUnitCost) || 0);
  const rQty = Math.max(0, Math.min(cQty, Number(qtyToRemove) || 0));
  const newQty = roundAmount(Math.max(0, cQty - rQty));
  const sellPrice = Math.max(0, Number(sellingPrice) || 0);

  const baseInv =
    currentBaseInvestment !== undefined && currentBaseInvestment > 0
      ? currentBaseInvestment
      : roundAmount(cQty * cUnitCost);

  const expense = Number(currentExpense) || 0;

  // Proporção de retirada
  const ratioRemoved = cQty > 0 ? rQty / cQty : 0;
  const deductedInvestment = roundAmount(baseInv * ratioRemoved);
  const newBaseInvestment = Math.max(0, roundAmount(baseInv - deductedInvestment));

  const deductedExpense = roundAmount(expense * ratioRemoved);
  const newExpense = Math.max(0, roundAmount(expense - deductedExpense));

  // Custo unitário recalculado fielmente
  const newUnitCost =
    newQty > 0 ? roundAmount((newBaseInvestment + newExpense) / newQty) : cUnitCost;

  const remainingPotentialRevenue = roundAmount(newQty * sellPrice);
  const remainingPotentialProfit = roundAmount(
    remainingPotentialRevenue - (newBaseInvestment + newExpense),
  );

  return {
    newQty,
    deductedInvestment,
    newBaseInvestment,
    deductedExpense,
    newExpense,
    newUnitCost,
    remainingPotentialProfit,
    remainingPotentialRevenue,
  };
}

/**
 * Totais de uma venda ou carrinho
 */
export interface SaleCalculationResult {
  subtotal: number;
  discount: number;
  totalValue: number;
  totalCost: number;
  totalPotentialProfit: number;
  amountReceived: number;
  debtAmount: number;
  changeAmount: number;
  profitAllocated: number;
}

/**
 * Calcula os totais financeiros de uma venda com suporte a descontos, pagamentos parciais e dívidas
 */
export function calculateSaleTotals(
  items: SaleItem[],
  discount: number = 0,
  amountPaidInput?: number | string,
): SaleCalculationResult {
  const cleanDiscount = Math.max(0, Number(discount) || 0);

  let subtotal = 0;
  let totalCost = 0;

  for (const item of items) {
    const qty = Number(item.quantity) || 0;
    const sellPrice = Number(item.sellingPrice) || 0;
    const costPrice = Number(item.purchasePrice) || 0;

    subtotal += roundAmount(qty * sellPrice);
    totalCost += roundAmount(qty * costPrice);
  }

  subtotal = roundAmount(subtotal);
  totalCost = roundAmount(totalCost);

  const totalValue = roundAmount(Math.max(0, subtotal - cleanDiscount));
  const totalPotentialProfit = roundAmount(totalValue - totalCost);

  const parsedPaid =
    amountPaidInput !== undefined ? parseFloat(String(amountPaidInput)) : totalValue;
  const amountReceived = isNaN(parsedPaid) ? 0 : roundAmount(parsedPaid);

  const debtAmount = roundAmount(Math.max(0, totalValue - amountReceived));
  const changeAmount = roundAmount(Math.max(0, amountReceived - totalValue));

  // Proporção de lucro realizado sobre o valor efetivamente recebido
  const profitAllocated = calculateProportionalRealizedProfit(
    totalValue,
    totalPotentialProfit,
    amountReceived,
  );

  return {
    subtotal,
    discount: cleanDiscount,
    totalValue,
    totalCost,
    totalPotentialProfit,
    amountReceived,
    debtAmount,
    changeAmount,
    profitAllocated,
  };
}

/**
 * Calcula o lucro proporcional realizado baseado no valor efetivamente pago pelo cliente
 */
export function calculateProportionalRealizedProfit(
  totalValue: number,
  totalPotentialProfit: number,
  amountReceived: number,
): number {
  if (totalValue <= 0) return roundAmount(totalPotentialProfit);
  const effectivePaid = roundAmount(Math.min(Math.max(0, amountReceived), totalValue));
  return roundAmount(totalPotentialProfit * (effectivePaid / totalValue));
}
