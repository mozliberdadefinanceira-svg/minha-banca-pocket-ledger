import { db, recalculateFinancialMetrics } from "../db/db";
import { SaleItem, Sale, Debt, FinancialLog } from "../types";
import { roundAmount } from "./localeService";
import { formatCurrencyWithSymbol } from "../lib/country";
import { triggerCloudSyncImmediate } from "../firebase";
import {
  restoreProductStockAtomic,
  deductProductStockAtomic,
  StockChangeResult,
} from "./stockService";
import { validateAccountOperation } from "./accessControl";

export interface CompleteSaleParams {
  cart: SaleItem[];
  totalValue: number;
  amountReceived: number;
  proportionalProfit: number;
  debtAmount: number;
  changeDebt: number;
  /** Troco entregue na hora (parcial) — só lembrete, não mexe na caixa */
  trocoDeliveredNow?: number;
  discount?: number;
  customerName?: string;
  customerPhone?: string;
  dueDate?: Date;
  bancaId: string;
  operator: {
    operatorUid: string;
    operatorName: string;
    operatorPhone: string;
    operatorRole: string;
  };
  userCountry?: string;
  isFastSale?: boolean;
  mergeExistingCustomerDebt?: boolean;
  isSubscribed?: boolean;
  user?: any;
  ownerHasActivePlan?: boolean;
  isOwner?: boolean;
  ownerCancellationReason?: string;
}

export interface CompleteSaleResult {
  saleId: number;
  debtId?: number;
  trocoDebtId?: number;
  stockResults: StockChangeResult[];
  mergedIntoExistingDebt?: boolean;
}

/**
 * Executes the complete sale pipeline (stock deduction, sale record, client debt if any,
 * troco debt if any, financial history log, and immediate financial metrics update)
 * inside a SINGLE atomic IndexedDB/Dexie transaction for <10ms local execution.
 */
export async function executeCompleteSaleAtomic(
  params: CompleteSaleParams,
): Promise<CompleteSaleResult> {
  const {
    cart,
    totalValue,
    amountReceived,
    proportionalProfit,
    debtAmount,
    changeDebt,
    trocoDeliveredNow = 0,
    discount = 0,
    customerName,
    customerPhone,
    dueDate,
    bancaId,
    operator,
    userCountry,
    isFastSale = false,
    mergeExistingCustomerDebt = false,
    isSubscribed,
    user,
    ownerHasActivePlan,
    isOwner = true,
    ownerCancellationReason,
  } = params;

  const bancaHasPlan = Boolean(ownerHasActivePlan || isSubscribed);
  const cleanCustName = (customerName || "").trim();
  const cleanCustPhone = (customerPhone || "").trim() || undefined;
  const now = new Date();
  const nowMs = now.getTime();

  const result = await db.transaction(
    "rw",
    [db.products, db.sales, db.debts, db.history, db.metrics],
    async () => {
      const existingSalesCount = await db.sales
        .where("bancaId")
        .equals(bancaId)
        .filter((s) => !s.deleted)
        .count();
      const saleValidation = validateAccountOperation(
        user,
        "create_sale",
        existingSalesCount,
        isOwner,
        bancaHasPlan,
        ownerCancellationReason,
      );
      if (!saleValidation.allowed) {
        throw new Error(saleValidation.message);
      }

      const stockResults: StockChangeResult[] = [];

      // 1. Validate & Deduct Stock Atomically
      for (const item of cart) {
        const qty = Number(item.quantity);
        if (isNaN(qty) || qty <= 0) {
          throw new Error(`Quantidade inválida para o produto ${item.name}`);
        }
        const product = await db.products.get(item.productId);
        if (!product) {
          throw new Error(`Produto "${item.name}" não encontrado no estoque.`);
        }
        const currentQty = Number(product.quantity) || 0;
        if (qty > currentQty + 0.0001) {
          throw new Error(
            `Quantidade insuficiente em estoque para "${product.name}". Disponível: ${currentQty}`,
          );
        }
        const newQty = Math.max(0, roundAmount(currentQty - qty));
        await db.products.update(item.productId, {
          quantity: newQty,
          updatedAt: nowMs,
        });
        stockResults.push({
          success: true,
          productId: item.productId,
          productName: product.name,
          previousQty: currentQty,
          newQty,
        });
      }

      // 2. Create Sale Record
      const saleStatus: Sale["status"] =
        debtAmount > 0 ? (amountReceived <= 0 ? "full_debt" : "partially_paid") : "fully_paid";

      const actualCashReceived = roundAmount(Math.min(totalValue, amountReceived));

      const saleRecord: Sale = {
        timestamp: now,
        items: cart,
        totalValue,
        amountPaid: amountReceived,
        amountOwed: debtAmount,
        trocoOwed: changeDebt,
        profitAllocated: proportionalProfit,
        initialPaid: actualCashReceived,
        initialProfit: proportionalProfit,
        discount: discount > 0 ? discount : undefined,
        status: saleStatus,
        customerName: cleanCustName || undefined,
        customerPhone: cleanCustPhone,
        dueDate: debtAmount > 0 ? dueDate : undefined,
        bancaId,
        operatorUid: operator.operatorUid,
        operatorName: operator.operatorName,
        operatorPhone: operator.operatorPhone,
        operatorRole: operator.operatorRole,
        syncStatus: "pending",
        updatedAt: nowMs,
      };

      const saleId = await db.sales.add(saleRecord);

      // 3. Register or Merge Client Debt (if debtAmount > 0)
      let debtId: number | undefined = undefined;
      let mergedIntoExistingDebt = false;

      if (debtAmount > 0) {
        if (!mergedIntoExistingDebt) {
          const existingDebtsCount = await db.debts
            .where("bancaId")
            .equals(bancaId)
            .filter((d) => !d.deleted)
            .count();
          const debtValidation = validateAccountOperation(
            user,
            "create_debt",
            existingDebtsCount,
            isOwner,
            bancaHasPlan,
            ownerCancellationReason,
          );
          if (!debtValidation.allowed) {
            throw new Error(debtValidation.message);
          }
        }

        if (mergeExistingCustomerDebt && cleanCustName) {
          const allPending = await db.debts
            .where("status")
            .equals("pending")
            .filter(
              (d) =>
                !d.deleted &&
                (d.bancaId === bancaId || (!d.bancaId && bancaId.includes("default"))) &&
                d.type === "cliente" &&
                d.customerName.trim().toLowerCase() === cleanCustName.toLowerCase(),
            )
            .toArray();
          const existingDebt = allPending[0];
          if (existingDebt && existingDebt.id) {
            const mergedItemsMap = new Map<number, SaleItem>();
            for (const it of existingDebt.items || []) {
              mergedItemsMap.set(it.productId, { ...it });
            }
            for (const it of cart) {
              if (mergedItemsMap.has(it.productId)) {
                const ex = mergedItemsMap.get(it.productId)!;
                ex.quantity = roundAmount(ex.quantity + it.quantity);
              } else {
                mergedItemsMap.set(it.productId, { ...it });
              }
            }
            const newTotalAmount = roundAmount(existingDebt.totalAmount + debtAmount);
            await db.debts.update(existingDebt.id, {
              totalAmount: newTotalAmount,
              status: "pending",
              settledAt: undefined,
              items: Array.from(mergedItemsMap.values()),
              customerPhone: cleanCustPhone || existingDebt.customerPhone,
              dueDate: dueDate || existingDebt.dueDate,
              timestamp: now,
              updatedAt: nowMs,
              bancaId,
              operatorUid: operator.operatorUid,
              operatorName: operator.operatorName,
              operatorPhone: operator.operatorPhone,
              operatorRole: operator.operatorRole,
            });
            debtId = existingDebt.id;
            mergedIntoExistingDebt = true;
          }
        }

        if (!mergedIntoExistingDebt) {
          const debtRecord: Debt = {
            type: "cliente",
            customerName: cleanCustName || "Cliente",
            customerPhone: cleanCustPhone,
            totalAmount: debtAmount,
            amountPaid: 0,
            status: "pending",
            reason: `Venda #${saleId}`,
            saleId,
            timestamp: now,
            items: cart,
            dueDate,
            paymentHistory: [],
            bancaId,
            operatorUid: operator.operatorUid,
            operatorName: operator.operatorName,
            operatorPhone: operator.operatorPhone,
            operatorRole: operator.operatorRole,
            syncStatus: "pending",
            updatedAt: nowMs,
          };
          debtId = await db.debts.add(debtRecord);
        }
      }

      // 4. Register Pending Change / Troco Debt (if changeDebt > 0)
      let trocoDebtId: number | undefined = undefined;
      if (changeDebt > 0) {
        trocoDebtId = await db.debts.add({
          type: "minha",
          customerName: cleanCustName || "Cliente",
          customerPhone: cleanCustPhone,
          totalAmount: roundAmount(changeDebt + Math.max(0, trocoDeliveredNow)),
          amountPaid: roundAmount(Math.max(0, trocoDeliveredNow)),
          paymentHistory:
            trocoDeliveredNow > 0
              ? [
                  {
                    id: `pay_${nowMs}_troco_inicial`,
                    amountPaid: roundAmount(trocoDeliveredNow),
                    timestamp: now,
                    remaining: changeDebt,
                  },
                ]
              : [],
          status: "pending",
          reason: `Troco pendente da venda #${saleId}`,
          saleId,
          timestamp: now,
          bancaId,
          operatorUid: operator.operatorUid,
          operatorName: operator.operatorName,
          operatorPhone: operator.operatorPhone,
          operatorRole: operator.operatorRole,
          syncStatus: "pending",
          updatedAt: nowMs,
        });
      }

      // 5. Register Financial History Log
      const balanceImpact = roundAmount(Math.min(totalValue, amountReceived));
      let historyTitle = cleanCustName
        ? `${isFastSale ? "Venda Rápida" : "Venda"} #${saleId} — ${cleanCustName}`
        : `${isFastSale ? "Venda Rápida" : "Venda Realizada"} #${saleId}`;

      if (mergedIntoExistingDebt) {
        historyTitle = "Dívida Atualizada (Acréscimo)";
      }

      const historyDescription =
        debtAmount > 0
          ? `${cleanCustName || "Cliente"} levou produtos no valor de ${formatCurrencyWithSymbol(totalValue, userCountry)} e pagou ${formatCurrencyWithSymbol(amountReceived, userCountry)}. Dívida criada: ${formatCurrencyWithSymbol(debtAmount, userCountry)}.`
          : cleanCustName
            ? `Venda de ${cart.length} produto(s) para o cliente ${cleanCustName}.`
            : `Venda de ${cart.length} produto(s).`;

      const historyRecord: FinancialLog = {
        timestamp: now,
        type: debtAmount > 0 ? "venda_parcial" : "venda",
        title: historyTitle,
        description: historyDescription,
        amount: totalValue,
        balanceImpact,
        profitImpact: proportionalProfit,
        saleId,
        debtId,
        items: cart,
        customerName: cleanCustName || undefined,
        bancaId,
        operatorUid: operator.operatorUid,
        operatorName: operator.operatorName,
        operatorPhone: operator.operatorPhone,
        operatorRole: operator.operatorRole,
        syncStatus: "pending",
        updatedAt: nowMs,
      };

      await db.history.add({ ...historyRecord, _metricsHandled: true } as any);

      // 6. Update Financial Metrics Immediately in the Same Transaction
      if (balanceImpact !== 0 || proportionalProfit !== 0) {
        const currentMetrics = await db.metrics.get(1);
        const prevBal = currentMetrics?.availableBalance || 0;
        const prevProf = currentMetrics?.totalProfit || 0;
        const nextBal = Math.max(0, roundAmount(prevBal + balanceImpact));
        const nextProf = Math.max(0, roundAmount(prevProf + proportionalProfit));
        await db.metrics.put({
          id: 1,
          availableBalance: nextBal,
          totalProfit: nextProf,
          workingCapital: Math.max(0, roundAmount(nextBal - nextProf)),
          updatedAt: nowMs,
          syncStatus: "synced",
          _isCloudWrite: true,
        } as any);
      }

      return {
        saleId,
        debtId,
        trocoDebtId,
        stockResults,
        mergedIntoExistingDebt,
      };
    },
  );

  triggerCloudSyncImmediate();
  return result;
}

/**
 * Undo a sale within 24 hours of creation.
 * Returns stock, removes financial logs, and deletes any associated customer or troco debts.
 */
export async function undoSale(saleId: number): Promise<void> {
  const sale = await db.sales.get(saleId);
  if (!sale) {
    throw new Error("Venda não encontrada.");
  }

  // 1. Devolver os produtos ao estoque de forma atômica
  for (const item of sale.items) {
    await restoreProductStockAtomic(item.productId, item.quantity);
  }

  // 2. Deletar dívidas do cliente e trocos pendentes associados
  const debts = await db.debts.toArray();
  const trocoReasonPrefix = `Troco pendente da venda #${saleId}`;
  const associatedDebts = debts.filter(
    (d) =>
      d.saleId === saleId ||
      (d.type === "minha" && d.reason && d.reason.includes(trocoReasonPrefix)),
  );
  const associatedDebtIds = new Set(associatedDebts.map((d) => d.id).filter(Boolean));
  for (const d of associatedDebts) {
    if (d.id !== undefined) {
      await db.debts.delete(d.id);
    }
  }

  // 3. Deletar os logs do histórico financeiro associados
  const historyLogs = await db.history.toArray();
  const relatedLogs = historyLogs.filter(
    (log) =>
      log.saleId === saleId ||
      (log.debtId !== undefined && associatedDebtIds.has(log.debtId)) ||
      log.title.includes(`#${saleId}`) ||
      log.description.includes(`#${saleId}`) ||
      (log.type === "venda" &&
        Math.abs(new Date(log.timestamp).getTime() - new Date(sale.timestamp).getTime()) < 10000),
  );

  for (const log of relatedLogs) {
    if (log.id !== undefined) {
      await db.history.delete(log.id);
    }
  }

  // 4. Deletar o próprio registro da venda
  await db.sales.delete(saleId);

  // 5. Recalcular métricas financeiras imediatamente
  await recalculateFinancialMetrics();

  // Trigger real-time background cloud synchronization
  triggerCloudSyncImmediate();
}

/**
 * Undo specific items of a sale within 24 hours of creation.
 * Returns stock, adjusts sale totalValue, amountPaid, amountOwed, profitAllocated,
 * updates or deletes associated customer debts, and adds an audit/reversion log.
 */
export async function undoSaleItems(
  saleId: number,
  itemsToUndo: { productId: number; quantity: number }[],
): Promise<void> {
  const sale = await db.sales.get(saleId);
  if (!sale) {
    throw new Error("Venda não encontrada.");
  }

  // 1. Devolver os produtos ao estoque de forma atômica
  for (const undoItem of itemsToUndo) {
    if (undoItem.quantity <= 0) continue;
    await restoreProductStockAtomic(undoItem.productId, undoItem.quantity);
  }

  // 2. Calcular novos itens da venda
  const updatedItems: SaleItem[] = [];
  let returnedValue = 0;
  let returnedProfit = 0;

  for (const item of sale.items) {
    const undoMatch = itemsToUndo.find((u) => u.productId === item.productId);
    const qtyToUndo = undoMatch ? Math.min(undoMatch.quantity, item.quantity) : 0;

    const newQty = roundAmount(item.quantity - qtyToUndo);
    returnedValue += roundAmount(qtyToUndo * item.sellingPrice);
    returnedProfit += roundAmount(qtyToUndo * (item.sellingPrice - item.purchasePrice));

    if (newQty > 0) {
      updatedItems.push({
        ...item,
        quantity: newQty,
      });
    }
  }

  // Se todos os itens foram desfeitos, fazemos o desfazer total
  if (updatedItems.length === 0) {
    await undoSale(saleId);
    return;
  }

  const oldTotal = sale.totalValue;
  const newTotal = roundAmount(oldTotal - returnedValue);

  // Reembolsar o cliente se o valor já pago exceder o novo total
  const excessPaid = Math.max(0, sale.amountPaid - newTotal);
  const refundAmount = roundAmount(excessPaid);
  const newAmountPaid = roundAmount(sale.amountPaid - refundAmount);

  // Ajuste proporcional do lucro
  const newTotalPotentialProfit = roundAmount(
    updatedItems.reduce(
      (sum, item) => sum + roundAmount(item.quantity * (item.sellingPrice - item.purchasePrice)),
      0,
    ),
  );
  const newProfitAllocated =
    newTotal > 0 ? roundAmount(newTotalPotentialProfit * (newAmountPaid / newTotal)) : 0;
  const profitReduction = roundAmount(sale.profitAllocated - newProfitAllocated);

  const newDebtAmount = roundAmount(Math.max(0, newTotal - newAmountPaid));

  // Atualizar a venda
  await db.sales.update(saleId, {
    items: updatedItems,
    totalValue: newTotal,
    amountPaid: newAmountPaid,
    amountOwed: newDebtAmount,
    profitAllocated: newProfitAllocated,
    status:
      newDebtAmount > 0 ? (newAmountPaid <= 0 ? "full_debt" : "partially_paid") : "fully_paid",
    updatedAt: Date.now(),
  });

  // Atualizar ou deletar dívidas associadas
  const debts = await db.debts.toArray();
  const associatedDebts = debts.filter((d) => d.saleId === saleId && d.type === "cliente");

  for (const d of associatedDebts) {
    if (newDebtAmount <= 0) {
      await db.debts.delete(d.id!);
    } else {
      await db.debts.update(d.id!, {
        items: updatedItems,
        totalAmount: newDebtAmount,
        status: "pending",
        updatedAt: Date.now(),
      });
    }
  }

  // Registrar log de atividade (estorno parcial)
  await db.history.add({
    timestamp: new Date(),
    type: "saque",
    title: `Desfazer Parcial da Venda #${saleId}`,
    description: `Devolução parcial de artigos. Valor devolvido ao cliente: ${refundAmount}. Lucro estornado: ${profitReduction}.`,
    amount: -refundAmount,
    balanceImpact: -refundAmount,
    profitImpact: -profitReduction,
    saleId,
    bancaId: sale.bancaId,
    updatedAt: Date.now(),
  });

  await recalculateFinancialMetrics();
  triggerCloudSyncImmediate();
}

/**
 * Undo a debt entirely.
 * If it has a saleId, it delegates to undoSale (which returns stock and deletes both sale and debt).
 * If not, it deletes the debt, returns the stock of its items (if any), and removes its history.
 */
export async function undoDebt(debtId: number): Promise<void> {
  const debt = await db.debts.get(debtId);
  if (!debt) {
    throw new Error("Dívida não encontrada.");
  }

  if (debt.saleId) {
    // If it has an associated sale, undo the entire sale to keep stock and cash 100% consistent
    await undoSale(debt.saleId);
    return;
  }

  // 1. Return stock of items if manually registered (atomically)
  if (debt.items && debt.items.length > 0) {
    for (const item of debt.items) {
      await restoreProductStockAtomic(item.productId, item.quantity);
    }
  }

  // 2. Remove financial history logs of creation
  const historyLogs = await db.history.toArray();
  const relatedLogs = historyLogs.filter(
    (log) =>
      log.debtId === debtId ||
      (log.description.includes(debt.customerName) &&
        Math.abs(new Date(log.timestamp).getTime() - new Date(debt.timestamp).getTime()) < 15000),
  );
  for (const log of relatedLogs) {
    await db.history.delete(log.id!);
  }

  // 3. Delete the debt itself
  await db.debts.delete(debtId);
  await recalculateFinancialMetrics();
  triggerCloudSyncImmediate();
}

/**
 * Undo a specific payment made towards a debt.
 * Subtracts the payment from amountPaid, updates status to pending, and deletes the corresponding financial history log.
 */
export async function undoDebtPayment(debtId: number, paymentIndex: number): Promise<void> {
  const debt = await db.debts.get(debtId);
  if (!debt) {
    throw new Error("Dívida não encontrada.");
  }

  if (!debt.paymentHistory || !debt.paymentHistory[paymentIndex]) {
    throw new Error("Pagamento não encontrado no histórico desta dívida.");
  }

  const paymentToUndo = debt.paymentHistory[paymentIndex];
  const newAmountPaid = roundAmount(debt.amountPaid - paymentToUndo.amountPaid);
  const updatedHistory = debt.paymentHistory.filter((_, i) => i !== paymentIndex);

  // 1. Update the Debt status and history
  await db.debts.update(debtId, {
    amountPaid: newAmountPaid,
    status: "pending", // Reverting a payment means it is pending again
    paymentHistory: updatedHistory,
    settledAt: undefined,
    updatedAt: Date.now(),
  });

  // 2. Delete the associated history log of type 'pagamento_divida'
  const logs = await db.history.toArray();
  const matchLog = logs.find(
    (log) =>
      log.type === "pagamento_divida" &&
      log.amount === paymentToUndo.amountPaid &&
      Math.abs(new Date(log.timestamp).getTime() - new Date(paymentToUndo.timestamp).getTime()) <
        20000,
  );
  const revertedProfit = matchLog?.profitImpact ? Number(matchLog.profitImpact) : 0;
  if (matchLog) {
    await db.history.delete(matchLog.id!);
  }

  // 3. Update db.metrics via authoritative recalculation
  await recalculateFinancialMetrics();

  // 4. Update associated Sale amount paid/owed/profit if exists
  if (debt.saleId) {
    const sale = await db.sales.get(debt.saleId);
    if (sale) {
      const updatedPaidInSale = roundAmount(
        Math.max(0, (sale.amountPaid || 0) - paymentToUndo.amountPaid),
      );
      const updatedProfitInSale = roundAmount(
        Math.max(0, (sale.profitAllocated || 0) - revertedProfit),
      );
      await db.sales.update(sale.id!, {
        amountPaid: updatedPaidInSale,
        amountOwed: roundAmount(Math.max(0, sale.totalValue - updatedPaidInSale)),
        profitAllocated: updatedProfitInSale,
        status: updatedPaidInSale >= sale.totalValue ? "fully_paid" : "partially_paid",
      });
    }
  }

  triggerCloudSyncImmediate();
}

/**
 * Aumentar Dívida: Adiciona novos produtos à dívida existente de um cliente.
 * Trabalha estritamente sobre o saldo devedor atual, sem alterar vendas antigas e sem marcar como paga automaticamente.
 */
export async function increaseDebtProducts(
  debtId: number,
  addedItems: SaleItem[],
  userCountry?: string,
  newCustomerName?: string,
  newCustomerPhone?: string,
  newDueDate?: Date,
): Promise<void> {
  const debt = await db.debts.get(debtId);
  if (!debt) {
    throw new Error("Dívida não encontrada.");
  }

  const validNewItems = addedItems.filter((item) => item.quantity > 0 && item.sellingPrice >= 0);
  if (validNewItems.length === 0) {
    throw new Error("Adicione pelo menos um produto para aumentar a dívida.");
  }

  // 1. Atualizar estoque dos produtos adicionados (subtrair da quantidade do estoque)
  for (const item of validNewItems) {
    if (item.productId) {
      await deductProductStockAtomic(item.productId, item.quantity);
    }
  }

  // 2. Calcular o valor total dos novos produtos adicionados
  const addedCost = roundAmount(
    validNewItems.reduce((sum, item) => sum + roundAmount(item.quantity * item.sellingPrice), 0),
  );

  // 3. Mesclar os novos itens na lista de itens da dívida
  const mergedItemsMap = new Map<number, SaleItem>();
  for (const item of debt.items || []) {
    mergedItemsMap.set(item.productId, { ...item });
  }
  for (const item of validNewItems) {
    if (mergedItemsMap.has(item.productId)) {
      const existing = mergedItemsMap.get(item.productId)!;
      existing.quantity = roundAmount(existing.quantity + item.quantity);
      existing.sellingPrice = item.sellingPrice;
    } else {
      mergedItemsMap.set(item.productId, { ...item });
    }
  }
  const updatedItemsList = Array.from(mergedItemsMap.values());

  // 4. Atualizar a Dívida (totalAmount = totalAmount antigo + custo dos novos produtos)
  const newTotalAmount = roundAmount(debt.totalAmount + addedCost);

  // REGRA ESTRITA: O estado da dívida NUNCA é alterado para 'paid' ao aumentar a dívida. Mantém 'pending'.
  await db.debts.update(debtId, {
    items: updatedItemsList,
    totalAmount: newTotalAmount,
    status: "pending",
    settledAt: undefined,
    updatedAt: Date.now(),
    ...(newCustomerName !== undefined && { customerName: newCustomerName }),
    ...(newCustomerPhone !== undefined && { customerPhone: newCustomerPhone }),
    ...(newDueDate !== undefined && { dueDate: newDueDate }),
  });

  // 5. REGRA ESTRITA DE HISTÓRICO:
  // A venda original (saleId) PERMANECE INTACTA como registro histórico.
  await db.history.add({
    timestamp: new Date(),
    type: "ajuste",
    title: "Aumento de Dívida",
    description: `Novos produtos adicionados à dívida de ${newCustomerName || debt.customerName} (+${formatCurrencyWithSymbol(addedCost, userCountry)}).`,
    amount: addedCost,
    balanceImpact: 0,
    profitImpact: 0,
    bancaId: debt.bancaId,
    operatorUid: debt.operatorUid,
    operatorName: debt.operatorName,
    operatorPhone: debt.operatorPhone,
    operatorRole: debt.operatorRole,
    updatedAt: Date.now(),
  });

  // 6. Sincronização em tempo real
  triggerCloudSyncImmediate();
}

/**
 * Edit products in an existing debt.
 * Calculates stock difference, updates product quantity, adjusts debt totalAmount and remaining balances.
 */
export async function editDebtProducts(
  debtId: number,
  updatedItems: SaleItem[],
  userCountry?: string,
  newReason?: string,
  newDiscount?: number,
  newCustomerName?: string,
  newCustomerPhone?: string,
  newDueDate?: Date,
): Promise<void> {
  const debt = await db.debts.get(debtId);
  if (!debt) {
    throw new Error("Dívida não encontrada.");
  }

  const oldItems = debt.items || [];
  const oldQtyMap = new Map(oldItems.map((it) => [it.productId, it.quantity]));
  const newQtyMap = new Map(updatedItems.map((it) => [it.productId, it.quantity]));

  const allProductIds = Array.from(new Set([...oldQtyMap.keys(), ...newQtyMap.keys()]));

  // 1. Update Stock based on quantity differences
  for (const productId of allProductIds) {
    const oldQty = oldQtyMap.get(productId) || 0;
    const newQty = newQtyMap.get(productId) || 0;
    const delta = roundAmount(newQty - oldQty);

    if (delta > 0) {
      await deductProductStockAtomic(productId, delta);
    } else if (delta < 0) {
      await restoreProductStockAtomic(productId, Math.abs(delta));
    }
  }

  // 2. Calculate values and differences
  let newTotal = roundAmount(
    updatedItems.reduce((sum, item) => sum + roundAmount(item.quantity * item.sellingPrice), 0),
  );
  if (newDiscount && newDiscount > 0) {
    newTotal = roundAmount(Math.max(0, newTotal - newDiscount));
  }

  const oldTotal = roundAmount(
    oldItems.reduce((sum, item) => sum + roundAmount(item.quantity * item.sellingPrice), 0),
  );
  const diff = roundAmount(newTotal - oldTotal);

  const newTotalAmount = roundAmount(debt.totalAmount + diff);
  const newRemaining = roundAmount(newTotalAmount - debt.amountPaid);

  // 3. Update the Debt document
  await db.debts.update(debtId, {
    items: updatedItems,
    totalAmount: newTotalAmount,
    status: newRemaining <= 0 ? "paid" : "pending",
    settledAt: newRemaining <= 0 ? new Date() : undefined,
    ...(newReason !== undefined && { reason: newReason }),
    ...(newCustomerName !== undefined && { customerName: newCustomerName }),
    ...(newCustomerPhone !== undefined && { customerPhone: newCustomerPhone }),
    ...(newDueDate !== undefined && { dueDate: newDueDate }),
  });

  // 4. Update the associated Sale document if exists
  if (debt.saleId) {
    const sale = await db.sales.get(debt.saleId);
    if (sale) {
      // Sale total is also updated to reflect the new cart
      // We must preserve the original amountPaid by the customer
      const newSaleTotalValue = roundAmount(sale.totalValue + diff);
      const newSaleAmountOwed = roundAmount(Math.max(0, newSaleTotalValue - sale.amountPaid));

      await db.sales.update(sale.id!, {
        items: updatedItems,
        totalValue: newSaleTotalValue,
        amountOwed: newSaleAmountOwed,
        status: sale.amountPaid >= newSaleTotalValue ? "fully_paid" : "partially_paid",
        ...(newDiscount !== undefined && { discount: newDiscount }),
        ...(newCustomerName !== undefined && { customerName: newCustomerName }),
        ...(newCustomerPhone !== undefined && { customerPhone: newCustomerPhone }),
      });
    }
  }

  // 5. Add a balance adjustment audit log so cash accounts remain 100% pristine
  await db.history.add({
    timestamp: new Date(),
    type: "ajuste",
    title: "Ajuste de Artigos da Dívida",
    description: `Dívida de ${newCustomerName || debt.customerName} foi atualizada. Diferença de valor: ${diff > 0 ? "+" : ""}${diff} ${userCountry === "BR" ? "R$" : "MZN"}.`,
    amount: diff,
    balanceImpact: 0, // No instant cash received, only debt value was modified
    profitImpact: 0,
    bancaId: debt.bancaId,
    operatorUid: debt.operatorUid,
    operatorName: debt.operatorName,
    operatorPhone: debt.operatorPhone,
    operatorRole: debt.operatorRole,
    updatedAt: Date.now(),
  });

  triggerCloudSyncImmediate();
}
