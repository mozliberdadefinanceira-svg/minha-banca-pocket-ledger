import { formatCurrencyWithSymbol, roundAmount } from "../lib/country";
import { formatQty, getDefaultDebtDueDate, parseDateInput } from "../services/localeService";
import { useState, useMemo, FormEvent } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Receipt, Printer, Search, Plus, X, ShoppingCart, Trash2, Phone } from "lucide-react";
import { db, useLiveQuery, recalculateFinancialMetrics } from "../db/db";
import { Debt, Product, SaleItem, Sale } from "../types";
import PortalModal from "./PortalModal";
import { triggerProcessing } from "../lib/processing";
import { usePrintStore } from "../lib/printService";
import { triggerCloudSyncImmediate } from "../firebase";
import BarcodeScannerModal from "./BarcodeScannerModal";
import { increaseDebtProducts, executeCompleteSaleAtomic } from "../services/financialService";
import { useActiveBanca } from "../hooks/useActiveBanca";
import {
  checkLilasOperationRequirements,
  recordEligibleLilasOperationConcluded,
  formatLilas,
  LILAS_WARNING_MESSAGES,
} from "../services/lilasService";
import { safeFormatDate, safeToISOString } from "../lib/dateUtils";
import { validateAccountOperation } from "../services/accessControl";

export default function DebtsTab({
  user,
  isSubscribed = true,
  onViewPlans,
}: {
  user: import("../types").User;
  isSubscribed?: boolean;
  onViewPlans?: () => void;
}) {
  const {
    activeBanca,
    effectivePermissions,
    operator,
    filterByBanca,
    isOwner,
    isBancaSubscribed,
    currentMembership,
    ownerHasActivePlan,
  } = useActiveBanca(user);
  const canManageDebtsInBanca = isOwner
    ? true
    : isBancaSubscribed ||
      isSubscribed ||
      (currentMembership?.status === "active" && ownerHasActivePlan !== false);

  const checkDebtsPlanAccess = (): boolean => {
    if (!canManageDebtsInBanca) {
      triggerProcessing(
        isOwner
          ? "Ative um plano para utilizar esta função."
          : "O proprietário desta banca precisa de ter um plano ativo.",
        3000,
        "info",
      );
      if (isOwner && onViewPlans) onViewPlans();
      return false;
    }
    return true;
  };
  const [filter, _setFilter] = useState<
    "todas" | "vence_hoje" | "vence_em_breve" | "atrasadas" | "extra" | "troco" | "pagas"
  >("todas");

  const handlePrintDebts = () => {
    const debtDoc = {
      type: "relatorio_dividas",
      number: `DIV${Date.now().toString().slice(-6)}`,
      timestamp: new Date(),
      data: {
        shop: {
          name: user?.shopName,
          owner: user?.ownerName,
          taxId: user?.bancaTaxId,
          address: user?.bancaAddress,
          phone: user?.bancaPhone || user?.phone,
          message: user?.receiptMessage,
        },
        debts: filteredDebts,
        operator: user?.fullName,
      },
    };
    usePrintStore.getState().openPrintModal(debtDoc);
  };

  const [searchQuery, setSearchQuery] = useState("");

  // Barcode scanner states
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerTarget, _setScannerTarget] = useState<"main" | "modal">("main");

  const handleBarcodeScan = (barcode: string) => {
    if (scannerTarget === "main") {
      setSearchQuery(barcode);
    } else {
      const exists = products.some((p) => p.barcode === barcode);
      if (exists) {
        setProductSearchQuery(barcode);
      } else {
        triggerProcessing("Produto não cadastrado.", 2500, "error");
      }
    }
    setIsScannerOpen(false);
  };

  // Create debt modal states
  const defaultDueDate = useMemo(() => {
    return getDefaultDebtDueDate(user?.country);
  }, [user?.country]);

  const [showAddModal, setShowAddModal] = useState(false);
  const [tempQuantities, setTempQuantities] = useState<Record<number, string>>({});
  const [tempValueAdjustments, setTempValueAdjustments] = useState<Record<number, string>>({});

  const [newDebtType, _setNewDebtType] = useState<"cliente" | "extra">("cliente");
  const [debtCustName, setDebtCustName] = useState("");
  const [debtCustPhone, setDebtCustPhone] = useState("");
  const [debtCustDueDate, setDebtCustDueDate] = useState(() =>
    getDefaultDebtDueDate(user?.country),
  );
  const [debtCustUpfront, setDebtCustUpfront] = useState("");
  const [productSearchQuery, setProductSearchQuery] = useState("");
  const [debtCart, setDebtCart] = useState<SaleItem[]>([]);

  const [extraName, setExtraName] = useState("");
  const [extraPhone, setExtraPhone] = useState("");
  const [extraDueDate, setExtraDueDate] = useState(() => getDefaultDebtDueDate(user?.country));
  const [extraAmount, setExtraAmount] = useState("");
  const [extraReason, setExtraReason] = useState("");

  const [increasingDebt, setIncreasingDebt] = useState<Debt | null>(null);
  const [increaseCart, setIncreaseCart] = useState<SaleItem[]>([]);
  const [increaseProductSearchQuery, setIncreaseProductSearchQuery] = useState("");
  const [increaseCustomerName, setIncreaseCustomerName] = useState<string>("");
  const [increaseCustomerPhone, setIncreaseCustomerPhone] = useState<string>("");
  const [increaseDueDate, setIncreaseDueDate] = useState<string>("");
  const [tempIncreaseQuantities, setTempIncreaseQuantities] = useState<Record<number, string>>({});
  const [tempIncreaseValueAdjustments, setTempIncreaseValueAdjustments] = useState<
    Record<number, string>
  >({});

  const [payingDebt, setPayingDebt] = useState<Debt | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);

  const rawDebts = useLiveQuery(
    async () => {
      const all = await db.debts.filter((d) => !d.deleted).toArray();
      return all.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    },
    [],
    [],
  );
  const rawProducts = useLiveQuery(() => db.products.filter((p) => !p.deleted).toArray(), [], []);

  const debts = useMemo(() => filterByBanca(rawDebts), [rawDebts, filterByBanca]);
  const products = useMemo(() => filterByBanca(rawProducts), [rawProducts, filterByBanca]);

  const debtSummary = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let totalAmountInDebts = 0;
    let overdueAmount = 0;
    let activeDebtsCount = 0;
    let overdueDebtsCount = 0;
    const uniqueDebtors = new Set<string>();

    for (const d of debts) {
      const remaining = Math.max(0, roundAmount(d.totalAmount - (d.amountPaid || 0)));
      if (d.status !== "paid" && remaining > 0.01) {
        totalAmountInDebts += remaining;
        activeDebtsCount++;
        if (d.customerName) uniqueDebtors.add(d.customerName.trim().toLowerCase());

        if (d.dueDate) {
          const dDate = new Date(d.dueDate);
          dDate.setHours(0, 0, 0, 0);
          if (dDate < today) {
            overdueAmount += remaining;
            overdueDebtsCount++;
          }
        }
      }
    }

    return {
      totalAmountInDebts,
      overdueAmount,
      debtorsCount: uniqueDebtors.size,
      activeDebtsCount,
      overdueDebtsCount,
    };
  }, [debts]);

  const [showSuggestions, setShowSuggestions] = useState(false);

  const existingCustomers = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of debts) {
      if (d.customerName) {
        map.set(d.customerName.trim(), d.customerPhone || map.get(d.customerName.trim()) || "");
      }
    }
    return Array.from(map.entries()).map(([name, phone]) => ({ name, phone }));
  }, [debts]);

  const customerSuggestions = useMemo(() => {
    if (!debtCustName.trim()) return [];
    const q = debtCustName.toLowerCase();
    return existingCustomers.filter(
      (c) => c.name.toLowerCase().includes(q) && c.name.toLowerCase() !== q,
    );
  }, [debtCustName, existingCustomers]);

  const handleUpdateQuantity = (productId: number, qty: number) => {
    const orig = products.find((p) => p.id === productId);
    const maxQty = orig ? orig.quantity : Infinity;
    const safeQty = Math.max(0, Math.min(qty, maxQty));
    setDebtCart(
      debtCart.map((item) =>
        item.productId === productId ? { ...item, quantity: parseFloat(safeQty.toFixed(3)) } : item,
      ),
    );
  };
  const handleUpdateValue = (productId: number, valueAmount: number) => {
    const item = debtCart.find((i) => i.productId === productId);
    if (item && item.sellingPrice > 0) {
      handleUpdateQuantity(productId, valueAmount / item.sellingPrice);
    }
  };

  const handleUpdateQuantityForIncrease = (productId: number, qty: number) => {
    const orig = products.find((p) => p.id === productId);
    const maxQty = orig ? orig.quantity : Infinity;
    const safeQty = Math.max(0, Math.min(qty, maxQty));
    setIncreaseCart(
      increaseCart.map((item) =>
        item.productId === productId ? { ...item, quantity: parseFloat(safeQty.toFixed(3)) } : item,
      ),
    );
  };
  const handleUpdateValueForIncrease = (productId: number, valueAmount: number) => {
    const item = increaseCart.find((i) => i.productId === productId);
    if (item && item.sellingPrice > 0) {
      handleUpdateQuantityForIncrease(productId, valueAmount / item.sellingPrice);
    }
  };

  const handleSelectProductForIncrease = (p: Product) => {
    const existing = increaseCart.find((item) => item.productId === p.id);
    if (existing) {
      if (existing.quantity < p.quantity) {
        setIncreaseCart(
          increaseCart.map((item) =>
            item.productId === p.id ? { ...item, quantity: item.quantity + 1 } : item,
          ),
        );
      }
    } else {
      setIncreaseCart([
        ...increaseCart,
        {
          productId: p.id!,
          name: p.name,
          quantity: 1,
          unit: p.unit || "un",
          purchasePrice: p.purchasePrice,
          sellingPrice: p.sellingPrice,
        },
      ]);
    }
  };

  const handleCreateDebtSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectivePermissions.canManageDebts) {
      alert("Você não tem permissão para gerir ou registar dívidas nesta banca.");
      return;
    }
    if (!checkDebtsPlanAccess()) return;
    if (newDebtType === "cliente") {
      const validCart = debtCart.filter((item) => item.quantity > 0);
      if (validCart.length === 0) {
        alert("Carrinho vazio.");
        return;
      }
      if (!debtCustName.trim()) {
        alert("O nome do cliente é obrigatório.");
        return;
      }
      try {
        const totalValue = roundAmount(
          validCart.reduce((sum, item) => sum + roundAmount(item.quantity * item.sellingPrice), 0),
        );
        const totalPotentialProfit = roundAmount(
          validCart.reduce(
            (sum, item) =>
              sum + roundAmount(item.quantity * (item.sellingPrice - item.purchasePrice)),
            0,
          ),
        );
        const upfrontPaid = roundAmount(parseFloat(debtCustUpfront) || 0);
        if (upfrontPaid >= totalValue && totalValue > 0) {
          alert("Utilize Nova Venda para pagamentos totais.");
          return;
        }
        const debtAmount = roundAmount(totalValue - upfrontPaid);
        const proportionalProfit =
          totalValue > 0 ? roundAmount(totalPotentialProfit * (upfrontPaid / totalValue)) : 0;
        const parsedClientDueDate =
          parseDateInput(debtCustDueDate) || parseDateInput(defaultDueDate);

        const { mergedIntoExistingDebt } = await executeCompleteSaleAtomic({
          cart: validCart,
          totalValue,
          amountReceived: upfrontPaid,
          proportionalProfit,
          debtAmount,
          changeDebt: 0,
          customerName: debtCustName.trim(),
          customerPhone: debtCustPhone.trim() || undefined,
          dueDate: parsedClientDueDate,
          bancaId: activeBanca.id,
          operator,
          userCountry: user?.country,
          isFastSale: false,
          mergeExistingCustomerDebt: true,
          isSubscribed,
          user,
          ownerHasActivePlan,
          isOwner,
          ownerCancellationReason:
            activeBanca.ownerCancellationReason || activeBanca.lastCancellationReason,
        });

        setDebtCart([]);
        setDebtCustName("");
        setDebtCustPhone("");
        setDebtCustDueDate(defaultDueDate);
        setDebtCustUpfront("");
        setProductSearchQuery("");
        setShowAddModal(false);

        triggerProcessing(
          mergedIntoExistingDebt
            ? "Dívida atualizada e produtos somados com sucesso."
            : "Nova dívida criada com sucesso.",
          2500,
          "success",
        );

        setTimeout(() => {
          triggerCloudSyncImmediate().catch(() => {});
        }, 20);
      } catch (err: any) {
        console.error(err);
        alert(err?.message || "Erro ao registar a dívida de cliente.");
      }
    } else {
      const existingDebtsCount = await db.debts
        .where("bancaId")
        .equals(activeBanca.id)
        .filter((d) => !d.deleted)
        .count();
      const debtValidation = validateAccountOperation(
        user,
        "create_debt",
        existingDebtsCount,
        isOwner,
        ownerHasActivePlan,
        activeBanca.ownerCancellationReason || activeBanca.lastCancellationReason,
      );
      if (!debtValidation.allowed) {
        alert(debtValidation.message);
        if (isOwner && onViewPlans) onViewPlans();
        return;
      }

      const valNum = roundAmount(parseFloat(extraAmount));
      if (!extraName.trim() || isNaN(valNum) || valNum <= 0 || !extraReason.trim()) {
        alert("Preencha os campos obrigatórios.");
        return;
      }
      try {
        const now = new Date();
        const nowMs = now.getTime();
        const parsedExtraDueDate = parseDateInput(extraDueDate) || parseDateInput(defaultDueDate);
        await db.transaction("rw", [db.debts, db.history], async () => {
          const debtId = await db.debts.add({
            type: "extra",
            customerName: extraName.trim(),
            customerPhone: extraPhone.trim() || undefined,
            totalAmount: valNum,
            amountPaid: 0,
            dueDate: parsedExtraDueDate,
            status: "pending",
            reason: extraReason.trim(),
            timestamp: now,
            bancaId: activeBanca.id,
            operatorUid: operator.operatorUid,
            operatorName: operator.operatorName,
            operatorPhone: operator.operatorPhone,
            operatorRole: operator.operatorRole,
            syncStatus: "pending",
            updatedAt: nowMs,
          });
          await db.history.add({
            timestamp: now,
            type: "ajuste",
            title: "Nova Dívida Extra Registada",
            description: `Compromisso financeiro extra com ${extraName.trim()}: ${extraReason.trim()}`,
            amount: 0,
            balanceImpact: 0,
            profitImpact: 0,
            debtId,
            bancaId: activeBanca.id,
            operatorUid: operator.operatorUid,
            operatorName: operator.operatorName,
            operatorPhone: operator.operatorPhone,
            operatorRole: operator.operatorRole,
            syncStatus: "pending",
            updatedAt: nowMs,
          });
        });
        setExtraName("");
        setExtraPhone("");
        setExtraDueDate(defaultDueDate);
        setExtraAmount("");
        setExtraReason("");
        setShowAddModal(false);
        setTimeout(() => {
          triggerCloudSyncImmediate().catch(() => {});
        }, 20);
      } catch (err) {
        console.error(err);
        alert("Erro ao criar a dívida extra.");
      }
    }
  };

  const handleConfirmIncreaseDebt = async () => {
    if (!effectivePermissions.canManageDebts) {
      alert("Você não tem permissão para gerir ou alterar dívidas nesta banca.");
      return;
    }

    // Verificação de Lilas para criação/aumento de dívida
    const lilasCheck = checkLilasOperationRequirements(
      user,
      "create_debt",
      isOwner,
      activeBanca?.id,
    );
    if (!lilasCheck.allowed) {
      triggerProcessing(
        lilasCheck.warningMessage || LILAS_WARNING_MESSAGES.create_debt,
        4000,
        "warning",
      );
      return;
    }

    if (!checkDebtsPlanAccess()) return;
    if (!increasingDebt) return;
    if (!increaseCustomerName.trim()) {
      alert("O nome do cliente é obrigatório.");
      return;
    }
    const validIncreaseCart = increaseCart.filter(
      (item) => item.quantity > 0 && item.sellingPrice >= 0,
    );
    if (validIncreaseCart.length === 0) {
      alert("Adicione pelo menos um produto ao carrinho.");
      return;
    }
    try {
      const parsedDueDate = increaseDueDate ? new Date(increaseDueDate) : undefined;
      await increaseDebtProducts(
        increasingDebt.id!,
        validIncreaseCart,
        user?.country,
        increaseCustomerName.trim(),
        increaseCustomerPhone.trim(),
        parsedDueDate,
      );

      // Contagem e consumo automático de Lilas para funcionários convidados (ciclo de 5)
      if (!isOwner && user?.firebaseUid) {
        recordEligibleLilasOperationConcluded({
          userUid: user.firebaseUid,
          operation: "create_debt",
          operationId: `debt_${increasingDebt.id}_${Date.now()}`,
          isOwner: false,
          bancaId: activeBanca?.id,
          bancaName: activeBanca?.name,
          ownerUid: activeBanca?.ownerUid,
        })
          .then((res) => {
            if (res.consumed && res.lilasDiscounted > 0) {
              triggerProcessing(
                `0,01 Lila consumida (5 operações concluídas). Saldo: ${formatLilas(res.newBalance)}.`,
                4000,
                "info",
              );
            }
          })
          .catch((e) => console.warn("[Lilas] Erro no registro de consumo:", e));
      }

      triggerProcessing("Aumento de dívida registado com sucesso.", 2500, "success");
      setIncreasingDebt(null);
    } catch (err: any) {
      console.error(err);
      alert(err.message || "Erro ao salvar o aumento da dívida.");
    }
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectivePermissions.canManageDebts) {
      alert("Você não tem permissão para receber pagamentos de dívidas nesta banca.");
      return;
    }

    // Verificação de Lilas para pagamento/recebimento de dívida
    const lilasCheck = checkLilasOperationRequirements(user, "pay_debt", isOwner, activeBanca?.id);
    if (!lilasCheck.allowed) {
      triggerProcessing(
        lilasCheck.warningMessage || LILAS_WARNING_MESSAGES.pay_debt,
        4000,
        "warning",
      );
      return;
    }

    if (!checkDebtsPlanAccess()) return;
    if (!payingDebt) return;
    if (isSubmittingPayment) return;

    const payVal = parseFloat(paymentAmount);
    if (isNaN(payVal) || payVal <= 0) {
      alert("Valor inválido.");
      return;
    }
    const remaining = roundAmount(payingDebt.totalAmount - payingDebt.amountPaid);
    if (payVal > remaining) {
      alert("Valor superior ao saldo devedor.");
      return;
    }

    // Rapid double-click protection (Idempotency)
    const isDuplicateRecent = (payingDebt.paymentHistory || []).some(
      (p) =>
        Math.abs(Number(p.amountPaid) - payVal) < 0.001 &&
        Date.now() - new Date(p.timestamp).getTime() < 3000,
    );
    if (isDuplicateRecent) {
      return;
    }

    setIsSubmittingPayment(true);
    try {
      const now = new Date();
      const nowMs = now.getTime();

      const txResult = await db.transaction(
        "rw",
        [db.products, db.sales, db.debts, db.history, db.metrics],
        async () => {
          const updatedDebt = await db.debts.get(payingDebt.id!);
          if (!updatedDebt) throw new Error("Dívida não encontrada");

          const isTrocoDebt = updatedDebt.type === "minha";
          const isExtraDebt = updatedDebt.type === "extra";

          // 1. Gather all items from debt or linked sale
          let originalSaleValue = updatedDebt.totalAmount;
          let debtItems =
            updatedDebt.items && updatedDebt.items.length > 0
              ? [...updatedDebt.items]
              : payingDebt.items
                ? [...payingDebt.items]
                : [];
          let sale: Sale | undefined;

          const rawSaleId = updatedDebt.saleId ?? (payingDebt as any).saleId;
          if (rawSaleId !== undefined && rawSaleId !== null) {
            sale =
              (await db.sales.get(Number(rawSaleId))) || (await db.sales.get(rawSaleId as any));
          }
          if (!sale && updatedDebt.reason) {
            const match = updatedDebt.reason.match(/#(\d+)/);
            if (match) {
              sale = await db.sales.get(Number(match[1]));
            }
          }
          if (sale && !isTrocoDebt) {
            originalSaleValue = sale.totalValue || updatedDebt.totalAmount;
            if (debtItems.length === 0 && sale.items && sale.items.length > 0) {
              debtItems = [...sale.items];
            }
          }

          // Enrich items with product catalog to ensure purchasePrice and sellingPrice exist
          const allProducts = await db.products.toArray();
          const productMap = new Map<number, Product>();
          allProducts.forEach((p) => {
            if (p.id) productMap.set(p.id, p);
          });

          const enrichedItems = debtItems.map((item) => {
            const prod = item.productId
              ? productMap.get(item.productId)
              : allProducts.find(
                  (p) => p.name?.trim().toLowerCase() === item.name?.trim().toLowerCase(),
                );
            const purchasePrice =
              typeof item.purchasePrice === "number" && item.purchasePrice > 0
                ? item.purchasePrice
                : prod
                  ? Number(prod.purchasePrice) || 0
                  : 0;
            const sellingPrice =
              typeof item.sellingPrice === "number" && item.sellingPrice > 0
                ? item.sellingPrice
                : prod
                  ? Number(prod.sellingPrice) || 0
                  : 0;
            return {
              ...item,
              purchasePrice,
              sellingPrice,
            };
          });

          // 2. Exact proportional profit calculation based on real items (only for client debts)
          let totalPotentialProfit = 0;
          if (!isTrocoDebt && !isExtraDebt) {
            if (enrichedItems.length > 0) {
              totalPotentialProfit = roundAmount(
                enrichedItems.reduce(
                  (sum, item) =>
                    sum +
                    roundAmount(
                      (item.quantity || 1) *
                        Math.max(0, (item.sellingPrice || 0) - (item.purchasePrice || 0)),
                    ),
                  0,
                ) - (sale?.discount || 0),
              );
            } else if (sale && sale.items && sale.items.length > 0) {
              totalPotentialProfit = roundAmount(
                sale.items.reduce((sum, item) => {
                  const prod = item.productId ? productMap.get(item.productId) : undefined;
                  const pPrice =
                    typeof item.purchasePrice === "number" && item.purchasePrice > 0
                      ? item.purchasePrice
                      : prod
                        ? Number(prod.purchasePrice) || 0
                        : 0;
                  const sPrice =
                    typeof item.sellingPrice === "number" && item.sellingPrice > 0
                      ? item.sellingPrice
                      : prod
                        ? Number(prod.sellingPrice) || 0
                        : 0;
                  return sum + roundAmount((item.quantity || 1) * Math.max(0, sPrice - pPrice));
                }, 0) - (sale.discount || 0),
              );
            }
          }

          const totalBase =
            sale && sale.totalValue > 0 && !isTrocoDebt
              ? sale.totalValue
              : updatedDebt.totalAmount || payVal;
          const priorPaid = (updatedDebt.paymentHistory || []).reduce(
            (sum, p) => sum + (Number(p.amountPaid) || 0),
            0,
          );
          let alreadyAllocated = 0;
          if (!isTrocoDebt && !isExtraDebt) {
            if (sale && typeof sale.profitAllocated === "number") {
              alreadyAllocated = sale.profitAllocated;
            } else if (totalBase > 0) {
              alreadyAllocated = roundAmount(totalPotentialProfit * (priorPaid / totalBase));
            }
          }

          const isFinalPayment = roundAmount(priorPaid + payVal) >= updatedDebt.totalAmount - 0.01;
          let profitImpact = 0;
          if (!isTrocoDebt && !isExtraDebt && totalBase > 0 && totalPotentialProfit > 0) {
            const proportionalProfit = roundAmount(totalPotentialProfit * (payVal / totalBase));
            const remainingUnrealizedProfit = Math.max(
              0,
              roundAmount(totalPotentialProfit - alreadyAllocated),
            );
            profitImpact = isFinalPayment
              ? remainingUnrealizedProfit
              : Math.min(remainingUnrealizedProfit, proportionalProfit);
          }

          // 3. Update linked sale if present
          if (sale && sale.id) {
            if (isTrocoDebt) {
              await db.sales.update(sale.id, {
                trocoOwed: Math.max(0, roundAmount((sale.trocoOwed || 0) - payVal)),
                updatedAt: nowMs,
              });
            } else if (!isExtraDebt) {
              const newSalePaid = roundAmount((sale.amountPaid || 0) + payVal);
              const newProfitAllocated = roundAmount((sale.profitAllocated || 0) + profitImpact);
              await db.sales.update(sale.id, {
                amountPaid: newSalePaid,
                amountOwed: roundAmount(Math.max(0, sale.totalValue - newSalePaid)),
                profitAllocated: newProfitAllocated,
                status: newSalePaid >= sale.totalValue - 0.01 ? "fully_paid" : "partially_paid",
                updatedAt: nowMs,
              });
            }
          }

          // 4. Stable payment record for debt
          const uniquePayId = `pay_${nowMs}_${Math.random().toString(36).substring(2, 9)}`;
          const rawNewPaidTotal = roundAmount(priorPaid + payVal);
          const isSettled = isFinalPayment || rawNewPaidTotal >= updatedDebt.totalAmount - 0.01;
          const newPaidTotal = isSettled ? updatedDebt.totalAmount : rawNewPaidTotal;
          const recalculatedStatus = isSettled ? "paid" : "pending";
          const remainingAfter = isSettled
            ? 0
            : Math.max(0, roundAmount(updatedDebt.totalAmount - newPaidTotal));

          const paymentRecord = {
            id: uniquePayId,
            amountPaid: payVal,
            timestamp: now,
            remaining: remainingAfter,
          };

          const newHistory = [...(updatedDebt.paymentHistory || []), paymentRecord];

          await db.debts.update(updatedDebt.id!, {
            amountPaid: newPaidTotal,
            status: recalculatedStatus,
            paymentHistory: newHistory,
            items: enrichedItems.length > 0 ? enrichedItems : updatedDebt.items,
            settledAt: isSettled ? updatedDebt.settledAt || now : undefined,
            paidAt: isSettled ? updatedDebt.paidAt || now : updatedDebt.paidAt,
            bancaId: updatedDebt.bancaId || activeBanca.id,
            updatedAt: nowMs,
          });

          // 5. Complete and authoritative history log
          const itemsSummary =
            enrichedItems.length > 0
              ? enrichedItems
                  .map(
                    (i) => `${i.name} (${formatQty(i.quantity, user?.country)} ${i.unit || "un"})`,
                  )
                  .join(", ")
              : "";

          const logType = isTrocoDebt ? "troco_pago" : "pagamento_divida";
          const logBalanceImpact = isTrocoDebt ? 0 : payVal;

          const historyTitle = isTrocoDebt
            ? isSettled
              ? `Troco entregue — ${updatedDebt.customerName}`
              : `Troco entregue (parcial) — ${updatedDebt.customerName}`
            : isSettled
              ? `Dívida Paga — ${updatedDebt.customerName}`
              : `Pagamento de Dívida — ${updatedDebt.customerName}`;

          const historyDescription = isTrocoDebt
            ? `Troco entregue a ${updatedDebt.customerName}: ${formatCurrencyWithSymbol(payVal, user?.country)}. Troco restante: ${formatCurrencyWithSymbol(remainingAfter, user?.country)}.`
            : itemsSummary
              ? `${updatedDebt.customerName} pagou ${formatCurrencyWithSymbol(payVal, user?.country)} (${itemsSummary}). Saldo restante: ${formatCurrencyWithSymbol(remainingAfter, user?.country)}.`
              : `Pagamento de ${updatedDebt.customerName}: ${formatCurrencyWithSymbol(payVal, user?.country)}. Saldo restante: ${formatCurrencyWithSymbol(remainingAfter, user?.country)}.`;

          await db.history.add({
            timestamp: now,
            type: logType,
            title: historyTitle,
            description: historyDescription,
            amount: payVal,
            balanceImpact: logBalanceImpact,
            profitImpact: profitImpact,
            saleId: updatedDebt.saleId,
            debtId: updatedDebt.id,
            paymentId: uniquePayId,
            customerName: updatedDebt.customerName,
            items: enrichedItems,
            paidAt: now,
            debtCreatedAt: updatedDebt.timestamp,
            bancaId: activeBanca.id,
            operatorUid: operator.operatorUid,
            operatorName: operator.operatorName,
            operatorPhone: operator.operatorPhone,
            operatorRole: operator.operatorRole,
            updatedAt: nowMs,
          });

          if (logBalanceImpact !== 0 || profitImpact !== 0) {
            const currentMetrics = await db.metrics.get(1);
            const nextBal = Math.max(
              0,
              roundAmount((currentMetrics?.availableBalance || 0) + logBalanceImpact),
            );
            const nextProf = Math.max(
              0,
              roundAmount((currentMetrics?.totalProfit || 0) + profitImpact),
            );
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
            updatedDebt,
            enrichedItems,
            originalSaleValue,
            remainingAfter,
            isSettled,
            profitImpact,
          };
        },
      );

      const {
        updatedDebt,
        enrichedItems,
        originalSaleValue,
        remainingAfter,
        isSettled,
        profitImpact,
      } = txResult;

      // Contagem e consumo automático de Lilas para funcionários convidados (ciclo de 5)
      if (!isOwner && user?.firebaseUid) {
        recordEligibleLilasOperationConcluded({
          userUid: user.firebaseUid,
          operation: "pay_debt",
          operationId: `pay_${updatedDebt.id}_${nowMs}`,
          isOwner: false,
          bancaId: activeBanca.id,
          bancaName: activeBanca.name,
          ownerUid: activeBanca.ownerUid,
        })
          .then((res) => {
            if (res.consumed && res.lilasDiscounted > 0) {
              triggerProcessing(
                `0,01 Lila consumida (5 operações concluídas). Saldo: ${formatLilas(res.newBalance)}.`,
                4000,
                "info",
              );
            }
          })
          .catch((e) => console.warn("[Lilas] Erro no registro de consumo:", e));
      }

      // 6. Generate payment receipt and close modal immediately
      const debtDoc = {
        type: "recibo_pagamento",
        number: `PG${Date.now().toString().slice(-6)}`,
        timestamp: new Date(),
        data: {
          shop: {
            name: user?.shopName,
            owner: user?.ownerName,
            taxId: user?.bancaTaxId,
            address: user?.bancaAddress,
            phone: user?.bancaPhone || user?.phone,
            message: user?.receiptMessage,
          },
          payment: {
            customerName: updatedDebt.customerName,
            customerPhone: updatedDebt.customerPhone,
            items: enrichedItems,
            originalSaleValue: originalSaleValue,
            debtTotalBefore: remaining,
            amountPaid: payVal,
            remaining: remainingAfter,
            isSettled,
            profitAllocated: profitImpact,
            reason: updatedDebt.reason,
          },
          operator: user?.fullName,
        },
      };

      setPayingDebt(null);
      setPaymentAmount("");
      usePrintStore.getState().openPrintModal(debtDoc);

      // 7. Recalculate authoritative metrics & trigger background sync
      setTimeout(() => {
        recalculateFinancialMetrics().catch(() => {});
        triggerCloudSyncImmediate().catch(() => {});
      }, 20);
    } catch (err) {
      console.error(err);
      alert("Erro ao registar pagamento.");
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  const filteredDebts = useMemo(() => {
    let list = debts;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const inThreeDays = new Date(today);
    inThreeDays.setDate(inThreeDays.getDate() + 3);

    if (filter === "pagas") {
      list = list.filter(
        (d) =>
          d.status === "paid" || (d.totalAmount > 0 && (d.amountPaid || 0) >= d.totalAmount - 0.01),
      );
    } else {
      // For all other filters, ONLY show pending debts that have a positive remaining balance (> 0.01)
      list = list.filter((d) => d.status !== "paid" && d.totalAmount - (d.amountPaid || 0) > 0.01);

      if (filter === "vence_hoje") {
        list = list.filter((d) => {
          if (!d.dueDate) return false;
          const dDate = new Date(d.dueDate);
          dDate.setHours(0, 0, 0, 0);
          return dDate.getTime() === today.getTime();
        });
      } else if (filter === "vence_em_breve") {
        list = list.filter((d) => {
          if (!d.dueDate) return false;
          const dDate = new Date(d.dueDate);
          dDate.setHours(0, 0, 0, 0);
          return dDate > today && dDate <= inThreeDays;
        });
      } else if (filter === "atrasadas") {
        list = list.filter((d) => {
          if (!d.dueDate) return false;
          const dDate = new Date(d.dueDate);
          dDate.setHours(0, 0, 0, 0);
          return dDate < today;
        });
      } else if (filter === "extra") {
        list = list.filter((d) => d.type === "extra");
      } else if (filter === "troco") {
        list = list.filter((d) => d.type === "minha");
      } else if (filter === "todas") {
        // Troco que a banca deve é um lembrete à parte, não uma dívida do cliente
        list = list.filter((d) => d.type !== "minha");
      }
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (d) =>
          d.customerName.toLowerCase().includes(q) ||
          (d.customerPhone && d.customerPhone.includes(q)),
      );
    }
    return list;
  }, [debts, filter, searchQuery]);

  const handleTotalPaymentDirect = async (debt: Debt) => {
    if (!effectivePermissions.canManageDebts) {
      alert("Você não tem permissão para liquidar ou receber pagamentos de dívidas nesta banca.");
      return;
    }
    if (!checkDebtsPlanAccess()) return;
    const remaining = Math.max(0, roundAmount(debt.totalAmount - (debt.amountPaid || 0)));
    setPayingDebt(debt);
    setPaymentAmount(remaining.toString());
  };

  if (!effectivePermissions.canViewDebts) {
    return (
      <div id="debts-tab" className="space-y-6 pb-24">
        <div className="flex flex-col items-center justify-center p-12 bg-white border border-neutral-200 rounded-3xl text-center shadow-xs">
          <div className="w-16 h-16 bg-amber-50 text-amber-500 rounded-2xl flex items-center justify-center mb-4">
            <Receipt className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-bold text-neutral-800">Acesso Restrito às Dívidas</h3>
          <p className="text-xs text-neutral-500 max-w-sm mt-2 leading-relaxed">
            As suas permissões nesta banca não autorizam a consulta ou gestão do módulo de dívidas e
            fiados.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div id="debts-tab" className="space-y-6 pb-24">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <span className="text-xs font-bold text-neutral-400 uppercase tracking-widest">
            Controlo Financeiro
          </span>
          <h2 className="text-2xl font-black text-neutral-800 leading-tight">Dívidas & Fiados</h2>
        </div>
        <div className="flex space-x-2">
          <button
            onClick={handlePrintDebts}
            className="p-3 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-xl transition-all cursor-pointer active:scale-95 flex items-center space-x-2"
            title="Imprimir/Exportar Dívidas"
          >
            <Printer className="w-5 h-5" />
            <span className="text-xs font-bold hidden sm:inline">Relatório</span>
          </button>
          {effectivePermissions.canManageDebts && (
            <button
              onClick={async () => {
                if (!checkDebtsPlanAccess()) return;
                const existingDebtsCount = await db.debts
                  .where("bancaId")
                  .equals(activeBanca.id)
                  .filter((d) => !d.deleted)
                  .count();
                const debtValidation = validateAccountOperation(
                  user,
                  "create_debt",
                  existingDebtsCount,
                  isOwner,
                  ownerHasActivePlan,
                  activeBanca.ownerCancellationReason || activeBanca.lastCancellationReason,
                );
                if (!debtValidation.allowed) {
                  triggerProcessing(debtValidation.message, 4500, "warning");
                  if (isOwner && onViewPlans) onViewPlans();
                  return;
                }
                const initialDue = getDefaultDebtDueDate(user?.country);
                setDebtCart([]);
                setDebtCustName("");
                setDebtCustPhone("");
                setDebtCustDueDate(initialDue);
                setDebtCustUpfront("");
                setProductSearchQuery("");
                setExtraName("");
                setExtraPhone("");
                setExtraDueDate(initialDue);
                setExtraAmount("");
                setExtraReason("");
                setShowAddModal(true);
              }}
              className="bg-[#F97316] text-white hover:bg-[#F97316]/95 py-3 px-4 rounded-xl font-bold text-sm shadow-md transition-all cursor-pointer flex items-center space-x-1.5"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>Nova Dívida</span>
            </button>
          )}
        </div>
      </div>

      {/* Modern Debt Summary Panel */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        <div className="bg-white px-3 py-2.5 rounded-lg border border-neutral-200 shadow-xs flex flex-col justify-center transition-all hover:shadow-sm">
          <span className="text-[9px] sm:text-[10px] font-bold text-neutral-500 uppercase tracking-widest truncate mb-0.5">
            Valor em Dívidas
          </span>
          <span className="text-sm sm:text-base font-black text-neutral-900 font-mono truncate tracking-tight">
            {formatCurrencyWithSymbol(debtSummary.totalAmountInDebts, user?.country)}
          </span>
        </div>
        <div className="bg-red-50/30 px-3 py-2.5 rounded-lg border border-red-100 shadow-xs flex flex-col justify-center transition-all hover:shadow-sm">
          <span className="text-[9px] sm:text-[10px] font-bold text-red-500 uppercase tracking-widest truncate mb-0.5">
            Vencidas (Valor)
          </span>
          <span className="text-sm sm:text-base font-black text-red-600 font-mono truncate tracking-tight">
            {formatCurrencyWithSymbol(debtSummary.overdueAmount, user?.country)}
          </span>
        </div>
        <div className="bg-white px-3 py-2.5 rounded-lg border border-neutral-200 shadow-xs flex flex-col justify-center transition-all hover:shadow-sm">
          <span className="text-[9px] sm:text-[10px] font-bold text-neutral-500 uppercase tracking-widest truncate mb-0.5">
            Devedores
          </span>
          <span className="text-sm sm:text-base font-black text-neutral-900 font-mono truncate tracking-tight">
            {debtSummary.debtorsCount}
          </span>
        </div>
        <div className="bg-white px-3 py-2.5 rounded-lg border border-neutral-200 shadow-xs flex flex-col justify-center transition-all hover:shadow-sm">
          <span className="text-[9px] sm:text-[10px] font-bold text-neutral-500 uppercase tracking-widest truncate mb-0.5">
            Dívidas Ativas
          </span>
          <span className="text-sm sm:text-base font-black text-neutral-900 font-mono truncate tracking-tight">
            {debtSummary.activeDebtsCount}
          </span>
        </div>
        <div className="bg-amber-50/30 px-3 py-2.5 rounded-lg border border-amber-100 shadow-xs flex flex-col justify-center transition-all hover:shadow-sm col-span-2 sm:col-span-1">
          <span className="text-[9px] sm:text-[10px] font-bold text-amber-500 uppercase tracking-widest truncate mb-0.5">
            Vencidas (Qtd)
          </span>
          <span className="text-sm sm:text-base font-black text-amber-600 font-mono truncate tracking-tight">
            {debtSummary.overdueDebtsCount}
          </span>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        {/* Horizontal Scrollable Chips */}
        <div className="flex bg-orange-50/60 p-1.5 rounded-xl border border-orange-200/80 shrink-0 overflow-x-auto whitespace-nowrap scrollbar-hide shadow-2xs space-x-1.5 w-full sm:w-auto">
          {[
            {
              id: "todas",
              label: "Todas",
              inactive:
                "bg-white text-neutral-700 border border-orange-200/80 hover:bg-orange-50 hover:text-[#F97316]",
              active: "bg-[#F97316] text-white border border-[#F97316] shadow-sm",
            },
            {
              id: "vence_hoje",
              label: "Vencem Hoje",
              inactive:
                "bg-amber-50/90 text-amber-800 border border-amber-300/90 hover:bg-amber-100",
              active: "bg-amber-500 text-white border-2 border-[#F97316] shadow-sm",
            },
            {
              id: "vence_em_breve",
              label: "Vencem em Breve",
              inactive:
                "bg-amber-50/75 text-amber-700 border border-amber-200/90 hover:bg-amber-100",
              active: "bg-amber-500 text-white border-2 border-[#F97316] shadow-sm",
            },
            {
              id: "atrasadas",
              label: "Atrasadas",
              inactive: "bg-red-50/95 text-red-700 border border-red-300/90 hover:bg-red-100",
              active: "bg-red-600 text-white border-2 border-[#F97316] shadow-sm",
            },
            {
              id: "extra",
              label: "Extras",
              inactive:
                "bg-purple-50/90 text-purple-700 border border-purple-200/90 hover:bg-purple-100",
              active: "bg-purple-600 text-white border-2 border-[#F97316] shadow-sm",
            },
            {
              id: "troco",
              label: "Troco",
              inactive: "bg-blue-50/90 text-blue-700 border border-blue-200/90 hover:bg-blue-100",
              active: "bg-blue-600 text-white border-2 border-[#F97316] shadow-sm",
            },
            {
              id: "pagas",
              label: "Pagas",
              inactive:
                "bg-emerald-50/90 text-emerald-700 border border-emerald-300/90 hover:bg-emerald-100",
              active: "bg-emerald-600 text-white border-2 border-[#F97316] shadow-sm",
            },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => _setFilter(f.id as any)}
              className={`px-3.5 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center shrink-0 active:scale-95 ${
                filter === f.id ? f.active : f.inactive
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-auto sm:max-w-xs flex-1">
          <input
            type="text"
            placeholder="Pesquisar por cliente..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 border border-neutral-200 rounded-xl text-xs outline-none focus:ring-2 focus:ring-[#F97316]"
          />
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-neutral-400" />
        </div>
      </div>

      {filter === "todas" &&
        (() => {
          const trocos = debts.filter(
            (d) => d.type === "minha" && d.status !== "paid" && d.totalAmount - d.amountPaid > 0.009,
          );
          if (trocos.length === 0) return null;
          return (
            <div className="mb-4 rounded-xl border border-orange-200 bg-orange-50 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-orange-700 mb-1">
                Lembretes de troco (não contam na caixa)
              </div>
              <ul className="space-y-1">
                {trocos.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="min-w-0 truncate text-orange-900">
                      A banca deve{" "}
                      <strong className="font-mono">
                        {formatCurrencyWithSymbol(d.totalAmount - d.amountPaid, user?.country)}
                      </strong>{" "}
                      a {d.customerName}
                    </span>
                    {effectivePermissions.canManageDebts && (
                      <button
                        type="button"
                        onClick={() => _setFilter("troco")}
                        className="shrink-0 text-[11px] font-bold text-orange-700 underline cursor-pointer"
                      >
                        Ver
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          );
        })()}

      <div className="space-y-4">
        {filteredDebts.length === 0 ? (
          <div className="text-center p-8 text-neutral-400">Nenhuma dívida encontrada.</div>
        ) : (
          filteredDebts.map((debt) => {
            const isPaid = debt.status === "paid";
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const isOverdue = !isPaid && debt.dueDate && new Date(debt.dueDate) < today;
            const remaining = Math.max(0, debt.totalAmount - debt.amountPaid);

            return (
              <div
                key={debt.id}
                className={`bg-white border rounded-xl p-3 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 hover:shadow-sm transition-all relative overflow-hidden ${
                  isPaid
                    ? "border-l-4 border-l-green-500 border-neutral-200"
                    : isOverdue
                      ? "border-l-4 border-l-red-500 border-neutral-200"
                      : "border-l-4 border-l-amber-400 border-neutral-200"
                }`}
              >
                <div className="flex flex-col flex-1 min-w-0 pr-2">
                  <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                    <span
                      className="text-sm font-bold text-neutral-900 truncate max-w-[220px]"
                      title={debt.customerName}
                    >
                      {debt.customerName}
                    </span>
                    {isPaid ? (
                      <span className="px-2 py-0.5 rounded-md bg-green-50 text-green-700 text-[10px] font-bold border border-green-200/60">
                        Pago
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 text-[10px] font-bold border border-amber-200/60">
                        Pendente
                      </span>
                    )}
                    {isOverdue && (
                      <span className="px-2 py-0.5 rounded-md bg-red-50 text-red-700 text-[10px] font-bold border border-red-200/60">
                        Vencida
                      </span>
                    )}
                  </div>

                  <div className="flex items-center space-x-3 text-[11px] text-neutral-500 mt-1 flex-wrap">
                    <span>Data: {safeFormatDate(debt.timestamp, "pt-PT") || "Recente"}</span>
                    {debt.dueDate && <span>• Venc: {safeFormatDate(debt.dueDate, "pt-PT")}</span>}
                    {debt.customerPhone && <span>• Tel: {debt.customerPhone}</span>}
                    {debt.operatorName && <span>• Por: {debt.operatorName}</span>}
                  </div>

                  {/* Products breakdown - compact */}
                  {debt.items && debt.items.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-neutral-100 w-full">
                      <div className="flex flex-wrap gap-1.5 items-center">
                        {debt.items.map((item, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center space-x-1 bg-neutral-100 text-neutral-800 px-2 py-0.5 rounded text-[10px] font-medium"
                          >
                            <span className="font-semibold">{item.name}</span>
                            <span className="text-neutral-500">
                              ({formatQty(item.quantity, user?.country)}x)
                            </span>
                            <span className="font-mono text-neutral-600">
                              (
                              {formatCurrencyWithSymbol(
                                item.quantity * item.sellingPrice,
                                user?.country,
                              )}
                              )
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {debt.type === "minha" && !isPaid && (
                    <div className="text-[12px] font-bold text-orange-700 mt-1">
                      Lembrete: a banca deve {formatCurrencyWithSymbol(remaining, user?.country)} a{" "}
                      {debt.customerName}
                    </div>
                  )}
                  {debt.reason && (
                    <div className="text-[11px] text-neutral-500 mt-1 italic truncate">
                      Obs: {debt.reason}
                    </div>
                  )}
                </div>

                <div className="flex sm:flex-col justify-between sm:justify-center items-end shrink-0 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-neutral-100 gap-2">
                  <div className="text-left sm:text-right">
                    <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                      Restante
                    </div>
                    <div className="text-base sm:text-lg font-black text-neutral-900 font-mono">
                      {formatCurrencyWithSymbol(remaining, user?.country)}
                    </div>
                    {debt.amountPaid > 0 && !isPaid && (
                      <div className="text-[10px] text-neutral-500 font-medium">
                        Pago: {formatCurrencyWithSymbol(debt.amountPaid, user?.country)}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-1.5 flex-wrap items-center">
                    {debt.customerPhone && (
                      <a
                        href={`tel:${debt.customerPhone.replace(/\s+/g, "")}`}
                        className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200/80 rounded-lg text-[11px] font-bold flex items-center space-x-1 cursor-pointer transition-colors shadow-2xs"
                        title={`Ligar para ${debt.customerName} (${debt.customerPhone})`}
                      >
                        <Phone className="w-3 h-3 stroke-[2.5]" />
                        <span>Ligar</span>
                      </a>
                    )}
                    {effectivePermissions.canManageDebts && !isPaid && (
                      <button
                        onClick={() => handleTotalPaymentDirect(debt)}
                        className="px-2.5 py-1 bg-green-600 text-white rounded-lg text-[11px] font-bold hover:bg-green-700 shadow-xs cursor-pointer transition-colors"
                      >
                        {debt.type === "minha" ? "Entregar troco" : "Receber"}
                      </button>
                    )}
                    {effectivePermissions.canManageDebts && debt.type === "cliente" && !isPaid && (
                      <button
                        onClick={() => {
                          if (!checkDebtsPlanAccess()) return;
                          setIncreasingDebt(debt);
                          setIncreaseCart([]);
                          setIncreaseProductSearchQuery("");
                          setIncreaseCustomerName(debt.customerName || "");
                          setIncreaseCustomerPhone(debt.customerPhone || "");
                          setIncreaseDueDate(
                            debt.dueDate ? safeToISOString(debt.dueDate, "").split("T")[0] : "",
                          );
                        }}
                        className="px-2.5 py-1 bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200/80 rounded-lg text-[11px] font-bold flex items-center space-x-1 cursor-pointer transition-colors shadow-2xs"
                        title={`Aumentar dívida de ${debt.customerName}`}
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>Aumentar Dívida</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* DETAILED MANUALLY CREATE DEBT MODAL */}
      <AnimatePresence>
        {showAddModal && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 md:p-6 z-50 overflow-y-auto"
            >
              <div className="absolute inset-0" onClick={() => setShowAddModal(false)}></div>
              <motion.div
                initial={{ y: 30, opacity: 0, scale: 0.95 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: 30, opacity: 0, scale: 0.95 }}
                className="bg-white rounded-3xl w-full max-w-5xl h-auto min-h-0 md:min-h-[500px] max-h-[90dvh] relative z-10 shadow-2xl border border-neutral-100 flex flex-col my-auto"
              >
                {/* Header */}
                <div className="flex items-center justify-between p-5 border-b border-neutral-100 shrink-0">
                  <h3 className="text-lg font-black text-neutral-800 flex items-center space-x-2">
                    <Receipt className="w-5 h-5 text-[#F97316]" />
                    <span>Nova Dívida</span>
                  </h3>
                  <button
                    onClick={() => setShowAddModal(false)}
                    className="p-2 rounded-full hover:bg-neutral-100 text-neutral-400 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
                  {/* Left Column: Form & Search */}
                  <div className="w-full md:w-1/2 p-5 border-b md:border-b-0 md:border-r border-neutral-100 overflow-y-auto flex flex-col gap-5 bg-neutral-50/30">
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-1.5">
                          Nome do Cliente *
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            required
                            value={debtCustName}
                            onChange={(e) => {
                              setDebtCustName(e.target.value);
                              setShowSuggestions(true);
                            }}
                            onFocus={() => setShowSuggestions(true)}
                            className="block w-full px-4 py-3 border border-neutral-200 rounded-xl text-neutral-800 text-sm focus:ring-2 focus:ring-[#F97316] outline-none shadow-xs bg-white font-medium"
                            placeholder="Nome do cliente (digite para sugerir)..."
                          />
                          {showSuggestions && customerSuggestions.length > 0 && (
                            <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-neutral-200 rounded-xl shadow-lg z-25 max-h-48 overflow-y-auto divide-y divide-neutral-100">
                              {customerSuggestions.map((c, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => {
                                    setDebtCustName(c.name);
                                    if (c.phone) setDebtCustPhone(c.phone);
                                    setShowSuggestions(false);
                                  }}
                                  className="w-full text-left px-4 py-2.5 text-xs font-bold text-neutral-800 hover:bg-orange-50 transition-colors flex justify-between items-center cursor-pointer"
                                >
                                  <span>{c.name}</span>
                                  {c.phone && (
                                    <span className="text-neutral-400 font-normal">{c.phone}</span>
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-1.5">
                            Telefone
                          </label>
                          <input
                            type="tel"
                            value={debtCustPhone}
                            onChange={(e) => setDebtCustPhone(e.target.value)}
                            className="block w-full px-4 py-3 border border-neutral-200 rounded-xl text-neutral-800 text-sm focus:ring-2 focus:ring-[#F97316] outline-none shadow-xs bg-white font-medium"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-1.5">
                            Vencimento
                          </label>
                          <input
                            type="date"
                            value={debtCustDueDate}
                            onChange={(e) => setDebtCustDueDate(e.target.value)}
                            className="block w-full px-4 py-3 border border-neutral-200 rounded-xl text-neutral-800 text-sm focus:ring-2 focus:ring-[#F97316] outline-none shadow-xs bg-white font-medium"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex-1 flex flex-col min-h-[250px]">
                      <label className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-2">
                        Pesquisar Produtos
                      </label>
                      <div className="relative mb-3 shrink-0">
                        <input
                          type="text"
                          placeholder="Digite para procurar..."
                          value={productSearchQuery}
                          onChange={(e) => setProductSearchQuery(e.target.value)}
                          className="block w-full pl-10 pr-4 py-3 border border-neutral-200 rounded-xl text-neutral-800 text-sm focus:ring-2 focus:ring-[#F97316] outline-none bg-white shadow-xs"
                        />
                        <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-3.5" />
                      </div>

                      <div className="flex-1 overflow-y-auto border border-neutral-200 rounded-xl bg-white shadow-xs">
                        {products.filter(
                          (p) =>
                            !productSearchQuery.trim() ||
                            p.name.toLowerCase().includes(productSearchQuery.toLowerCase()),
                        ).length === 0 ? (
                          <div className="p-4 text-center text-xs text-neutral-400 font-medium">
                            Nenhum produto encontrado.
                          </div>
                        ) : (
                          <div className="divide-y divide-neutral-100">
                            {products
                              .filter(
                                (p) =>
                                  !productSearchQuery.trim() ||
                                  p.name.toLowerCase().includes(productSearchQuery.toLowerCase()),
                              )
                              .map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  disabled={p.quantity <= 0}
                                  onClick={() => {
                                    const existing = debtCart.find(
                                      (item) => item.productId === p.id,
                                    );
                                    if (existing && existing.quantity < p.quantity) {
                                      setDebtCart(
                                        debtCart.map((item) =>
                                          item.productId === p.id
                                            ? { ...item, quantity: item.quantity + 1 }
                                            : item,
                                        ),
                                      );
                                    } else if (!existing) {
                                      setDebtCart([
                                        ...debtCart,
                                        {
                                          productId: p.id!,
                                          name: p.name,
                                          quantity: 1,
                                          unit: p.unit || "un",
                                          purchasePrice: p.purchasePrice,
                                          sellingPrice: p.sellingPrice,
                                        },
                                      ]);
                                    }
                                  }}
                                  className={`w-full flex items-center justify-between p-3 text-left transition-colors cursor-pointer ${p.quantity > 0 ? "hover:bg-orange-50/50" : "opacity-50 cursor-not-allowed"}`}
                                >
                                  <div>
                                    <div className="text-sm font-bold text-neutral-800 truncate max-w-[200px]">
                                      {p.name}
                                    </div>
                                    <div className="text-xs text-neutral-500">
                                      {formatCurrencyWithSymbol(p.sellingPrice, user?.country)} /{" "}
                                      {p.unit || "un"}
                                    </div>
                                  </div>
                                  <div className="text-right">
                                    <div className="text-xs font-bold text-neutral-400">
                                      Estoque
                                    </div>
                                    <div className="text-sm font-black text-neutral-700">
                                      {formatQty(p.quantity, user?.country)}
                                    </div>
                                  </div>
                                </button>
                              ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Cart & Totals */}
                  <div className="w-full md:w-1/2 p-5 flex flex-col bg-white">
                    <label className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-3">
                      Carrinho ({debtCart.length})
                    </label>

                    <div className="flex-1 overflow-y-auto mb-4 border border-neutral-100 rounded-xl bg-neutral-50/30 p-2 space-y-2">
                      {debtCart.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-neutral-400">
                          <ShoppingCart className="w-8 h-8 mb-2 opacity-50" />
                          <p className="text-sm font-medium">Nenhum produto adicionado</p>
                        </div>
                      ) : (
                        debtCart.map((item) => {
                          const orig = products.find((p) => p.id === item.productId);
                          const maxQty = orig ? orig.quantity : Infinity;
                          const itemTotal = item.quantity * item.sellingPrice;

                          return (
                            <div
                              key={item.productId}
                              className="bg-white p-3 rounded-xl border border-neutral-200 shadow-xs"
                            >
                              <div className="flex justify-between items-start mb-3">
                                <div>
                                  <span className="font-bold text-neutral-800 text-sm block truncate max-w-[220px]">
                                    {item.name}
                                  </span>
                                  <span className="text-xs text-neutral-500">
                                    {formatCurrencyWithSymbol(item.sellingPrice, user?.country)} /{" "}
                                    {item.unit || "un"}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDebtCart(
                                      debtCart.filter((i) => i.productId !== item.productId),
                                    )
                                  }
                                  className="text-neutral-400 hover:text-red-500 p-1.5 rounded-full hover:bg-red-50 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>

                              <div className="grid grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1">
                                    Quantidade
                                  </label>
                                  <div className="flex items-center h-9 border border-neutral-200 rounded-lg overflow-hidden bg-neutral-50">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        item.quantity > 1
                                          ? handleUpdateQuantity(item.productId, item.quantity - 1)
                                          : setDebtCart(
                                              debtCart.filter(
                                                (i) => i.productId !== item.productId,
                                              ),
                                            )
                                      }
                                      className="px-3 h-full hover:bg-neutral-200 text-neutral-600 font-bold cursor-pointer transition-colors"
                                    >
                                      -
                                    </button>
                                    <input
                                      type="number"
                                      value={tempQuantities[item.productId] ?? item.quantity}
                                      onChange={(e) => {
                                        setTempQuantities({
                                          ...tempQuantities,
                                          [item.productId]: e.target.value,
                                        });
                                        const val = parseFloat(e.target.value);
                                        if (!isNaN(val)) handleUpdateQuantity(item.productId, val);
                                      }}
                                      className="w-full text-center text-sm font-bold font-mono text-neutral-800 h-full border-none outline-none focus:ring-0 bg-transparent p-0"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        item.quantity < maxQty &&
                                        handleUpdateQuantity(item.productId, item.quantity + 1)
                                      }
                                      className="px-3 h-full hover:bg-neutral-200 text-neutral-600 font-bold cursor-pointer transition-colors"
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold text-[#F97316] uppercase tracking-wider mb-1">
                                    Subtotal
                                  </label>
                                  <input
                                    type="number"
                                    value={
                                      tempValueAdjustments[item.productId] ??
                                      parseFloat(itemTotal.toFixed(2))
                                    }
                                    onChange={(e) => {
                                      setTempValueAdjustments({
                                        ...tempValueAdjustments,
                                        [item.productId]: e.target.value,
                                      });
                                      const val = parseFloat(e.target.value);
                                      if (!isNaN(val)) handleUpdateValue(item.productId, val);
                                    }}
                                    className="w-full px-3 h-9 border border-[#F97316]/30 bg-[#F97316]/5 rounded-lg text-sm font-bold font-mono text-neutral-800 focus:ring-1 focus:ring-[#F97316] outline-none"
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    <div className="border-t border-neutral-100 pt-4 shrink-0">
                      <div className="flex justify-between items-center mb-5">
                        <span className="text-sm font-bold text-neutral-500">Valor Total</span>
                        <span className="text-2xl font-black text-neutral-900 font-mono">
                          {formatCurrencyWithSymbol(
                            debtCart.reduce((s, i) => s + i.quantity * i.sellingPrice, 0),
                            user?.country,
                          )}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => handleCreateDebtSubmit(e as any)}
                        disabled={debtCart.length === 0}
                        className="w-full py-4 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-xl font-bold text-sm shadow-md shadow-[#F97316]/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        Registrar Dívida
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* AUMENTAR DÍVIDA MODAL */}
      <AnimatePresence>
        {increasingDebt && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 md:p-6 z-50 overflow-y-auto"
            >
              <div className="absolute inset-0" onClick={() => setIncreasingDebt(null)}></div>
              <motion.div
                initial={{ y: 30, opacity: 0, scale: 0.95 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: 30, opacity: 0, scale: 0.95 }}
                className="bg-white rounded-3xl w-full max-w-5xl h-auto min-h-0 md:min-h-[500px] max-h-[90dvh] relative z-10 shadow-2xl border border-neutral-100 flex flex-col my-auto"
              >
                {/* Header */}
                <div className="flex items-center justify-between p-5 border-b border-neutral-100 shrink-0">
                  <h3 className="text-lg font-black text-neutral-800 flex items-center space-x-2">
                    <Plus className="w-5 h-5 text-[#F97316]" />
                    <span>Aumentar Dívida</span>
                  </h3>
                  <button
                    onClick={() => setIncreasingDebt(null)}
                    className="p-2 rounded-full hover:bg-neutral-100 text-neutral-400 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
                  {/* Left Column: Form & Product Search */}
                  <div className="w-full md:w-1/2 p-5 border-b md:border-b-0 md:border-r border-neutral-100 overflow-y-auto flex flex-col gap-5 bg-neutral-50/30">
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-1.5">
                          Nome do Cliente *
                        </label>
                        <input
                          type="text"
                          required
                          value={increaseCustomerName}
                          onChange={(e) => setIncreaseCustomerName(e.target.value)}
                          className="block w-full px-4 py-3 border border-neutral-200 rounded-xl text-neutral-800 text-sm focus:ring-2 focus:ring-[#F97316] outline-none shadow-xs bg-white font-medium"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-1.5">
                            Telefone
                          </label>
                          <input
                            type="tel"
                            value={increaseCustomerPhone}
                            onChange={(e) => setIncreaseCustomerPhone(e.target.value)}
                            className="block w-full px-4 py-3 border border-neutral-200 rounded-xl text-neutral-800 text-sm focus:ring-2 focus:ring-[#F97316] outline-none shadow-xs bg-white font-medium"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-1.5">
                            Vencimento
                          </label>
                          <input
                            type="date"
                            value={increaseDueDate}
                            onChange={(e) => setIncreaseDueDate(e.target.value)}
                            className="block w-full px-4 py-3 border border-neutral-200 rounded-xl text-neutral-800 text-sm focus:ring-2 focus:ring-[#F97316] outline-none shadow-xs bg-white font-medium"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex-1 flex flex-col min-h-[250px]">
                      <label className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-2">
                        Adicionar Novos Produtos
                      </label>
                      <div className="relative mb-3 shrink-0">
                        <input
                          type="text"
                          placeholder="Digite para procurar..."
                          value={increaseProductSearchQuery}
                          onChange={(e) => setIncreaseProductSearchQuery(e.target.value)}
                          className="block w-full pl-10 pr-4 py-3 border border-neutral-200 rounded-xl text-neutral-800 text-sm focus:ring-2 focus:ring-[#F97316] outline-none bg-white shadow-xs"
                        />
                        <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-3.5" />
                      </div>

                      <div className="flex-1 overflow-y-auto border border-neutral-200 rounded-xl bg-white shadow-xs">
                        {products.filter(
                          (p) =>
                            !increaseProductSearchQuery.trim() ||
                            p.name.toLowerCase().includes(increaseProductSearchQuery.toLowerCase()),
                        ).length === 0 ? (
                          <div className="p-4 text-center text-xs text-neutral-400 font-medium">
                            Nenhum produto encontrado.
                          </div>
                        ) : (
                          <div className="divide-y divide-neutral-100">
                            {products
                              .filter(
                                (p) =>
                                  !increaseProductSearchQuery.trim() ||
                                  p.name
                                    .toLowerCase()
                                    .includes(increaseProductSearchQuery.toLowerCase()),
                              )
                              .map((p) => {
                                const limit = p.quantity;
                                return (
                                  <button
                                    key={p.id}
                                    type="button"
                                    disabled={limit <= 0}
                                    onClick={() => handleSelectProductForIncrease(p)}
                                    className={`w-full flex items-center justify-between p-3 text-left transition-colors cursor-pointer ${limit > 0 ? "hover:bg-orange-50/50" : "opacity-50 cursor-not-allowed"}`}
                                  >
                                    <div>
                                      <div className="text-sm font-bold text-neutral-800 truncate max-w-[200px]">
                                        {p.name}
                                      </div>
                                      <div className="text-xs text-neutral-500">
                                        {formatCurrencyWithSymbol(p.sellingPrice, user?.country)} /{" "}
                                        {p.unit || "un"}
                                      </div>
                                    </div>
                                    <div className="text-right">
                                      <div className="text-xs font-bold text-neutral-400">
                                        Em Estoque
                                      </div>
                                      <div className="text-sm font-black text-neutral-700">
                                        {formatQty(limit, user?.country)}
                                      </div>
                                    </div>
                                  </button>
                                );
                              })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Cart & Financial Summary */}
                  <div className="w-full md:w-1/2 p-5 flex flex-col bg-white">
                    <label className="block text-xs font-bold text-neutral-500 uppercase tracking-wider mb-3">
                      Novas Compras a Acrescentar ({increaseCart.length})
                    </label>

                    <div className="flex-1 overflow-y-auto mb-4 border border-neutral-100 rounded-xl bg-neutral-50/30 p-2 space-y-2">
                      {increaseCart.length === 0 ? (
                        <div className="h-full flex flex-col items-center justify-center text-neutral-400 p-6 text-center">
                          <ShoppingCart className="w-10 h-10 mb-2 opacity-40 text-[#F97316]" />
                          <p className="text-sm font-bold text-neutral-600">
                            Selecione os produtos ao lado
                          </p>
                          <p className="text-xs text-neutral-400 mt-1">
                            Estes novos itens serão somados à dívida em aberto.
                          </p>
                        </div>
                      ) : (
                        increaseCart.map((item) => {
                          const orig = products.find((p) => p.id === item.productId);
                          const maxQty = orig ? orig.quantity : Infinity;
                          const itemTotal = item.quantity * item.sellingPrice;

                          return (
                            <div
                              key={item.productId}
                              className="bg-white p-3 rounded-xl border border-neutral-200 shadow-xs"
                            >
                              <div className="flex justify-between items-start mb-3">
                                <div>
                                  <span className="font-bold text-neutral-800 text-sm block truncate max-w-[220px]">
                                    {item.name}
                                  </span>
                                  <span className="text-xs text-neutral-500">
                                    {formatCurrencyWithSymbol(item.sellingPrice, user?.country)} /{" "}
                                    {item.unit || "un"}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setIncreaseCart(
                                      increaseCart.filter((i) => i.productId !== item.productId),
                                    )
                                  }
                                  className="text-neutral-400 hover:text-red-500 p-1.5 rounded-full hover:bg-red-50 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>

                              <div className="grid grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1">
                                    Quantidade
                                  </label>
                                  <div className="flex items-center h-9 border border-neutral-200 rounded-lg overflow-hidden bg-neutral-50">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        item.quantity > 1
                                          ? handleUpdateQuantityForIncrease(
                                              item.productId,
                                              item.quantity - 1,
                                            )
                                          : setIncreaseCart(
                                              increaseCart.filter(
                                                (i) => i.productId !== item.productId,
                                              ),
                                            )
                                      }
                                      className="px-3 h-full hover:bg-neutral-200 text-neutral-600 font-bold cursor-pointer transition-colors"
                                    >
                                      -
                                    </button>
                                    <input
                                      type="number"
                                      value={
                                        tempIncreaseQuantities[item.productId] ?? item.quantity
                                      }
                                      onChange={(e) => {
                                        setTempIncreaseQuantities({
                                          ...tempIncreaseQuantities,
                                          [item.productId]: e.target.value,
                                        });
                                        const val = parseFloat(e.target.value);
                                        if (!isNaN(val))
                                          handleUpdateQuantityForIncrease(item.productId, val);
                                      }}
                                      className="w-full text-center text-sm font-bold font-mono text-neutral-800 h-full border-none outline-none focus:ring-0 bg-transparent p-0"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        item.quantity < maxQty &&
                                        handleUpdateQuantityForIncrease(
                                          item.productId,
                                          item.quantity + 1,
                                        )
                                      }
                                      className="px-3 h-full hover:bg-neutral-200 text-neutral-600 font-bold cursor-pointer transition-colors"
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold text-[#F97316] uppercase tracking-wider mb-1">
                                    Subtotal
                                  </label>
                                  <input
                                    type="number"
                                    value={
                                      tempIncreaseValueAdjustments[item.productId] ??
                                      parseFloat(itemTotal.toFixed(2))
                                    }
                                    onChange={(e) => {
                                      setTempIncreaseValueAdjustments({
                                        ...tempIncreaseValueAdjustments,
                                        [item.productId]: e.target.value,
                                      });
                                      const val = parseFloat(e.target.value);
                                      if (!isNaN(val))
                                        handleUpdateValueForIncrease(item.productId, val);
                                    }}
                                    className="w-full px-3 h-9 border border-[#F97316]/30 bg-[#F97316]/5 rounded-lg text-sm font-bold font-mono text-neutral-800 focus:ring-1 focus:ring-[#F97316] outline-none"
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    <div className="border-t border-neutral-100 pt-4 shrink-0 space-y-4">
                      {/* Accurate Debt Breakdown */}
                      <div className="bg-amber-50/40 rounded-xl p-3 border border-amber-200/60 space-y-2">
                        <div className="flex justify-between items-center text-xs font-bold text-neutral-600">
                          <span>Saldo Devedor Atual:</span>
                          <span className="font-mono text-neutral-800">
                            {formatCurrencyWithSymbol(
                              Math.max(
                                0,
                                increasingDebt.totalAmount - (increasingDebt.amountPaid || 0),
                              ),
                              user?.country,
                            )}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-xs font-bold text-neutral-600">
                          <span>Novos Produtos Adicionados:</span>
                          <span className="font-mono text-amber-600">
                            +{" "}
                            {formatCurrencyWithSymbol(
                              increaseCart.reduce((s, i) => s + i.quantity * i.sellingPrice, 0),
                              user?.country,
                            )}
                          </span>
                        </div>
                        <div className="border-t border-amber-200/80 pt-2 flex justify-between items-center">
                          <span className="text-sm font-black text-neutral-900">
                            Novo Saldo Devedor:
                          </span>
                          <span className="text-xl font-black text-amber-600 font-mono">
                            {formatCurrencyWithSymbol(
                              Math.max(
                                0,
                                increasingDebt.totalAmount - (increasingDebt.amountPaid || 0),
                              ) + increaseCart.reduce((s, i) => s + i.quantity * i.sellingPrice, 0),
                              user?.country,
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="flex space-x-3">
                        <button
                          type="button"
                          onClick={() => setIncreasingDebt(null)}
                          className="flex-1 py-3 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 rounded-xl font-bold text-sm transition-all cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmIncreaseDebt}
                          disabled={increaseCart.length === 0}
                          className="flex-1 py-3 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-xl font-bold text-sm shadow-md shadow-[#F97316]/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          Confirmar Aumento
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* PAYMENT MODAL */}
      <AnimatePresence>
        {payingDebt && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto"
            >
              <div className="absolute inset-0" onClick={() => setPayingDebt(null)}></div>
              <motion.div
                initial={{ y: 30, opacity: 0, scale: 0.95 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: 30, opacity: 0, scale: 0.95 }}
                className="bg-white rounded-3xl w-full max-w-md p-6 relative z-10 shadow-2xl border border-neutral-100 flex flex-col my-auto"
              >
                <div className="flex items-center justify-between mb-5">
                  <h3 className="text-lg font-black text-neutral-800">
                    {payingDebt.type === "minha" ? "Entregar Troco ao Cliente" : "Receber Pagamento"}
                  </h3>
                  <button
                    onClick={() => setPayingDebt(null)}
                    className="p-2 rounded-full hover:bg-neutral-100 text-neutral-400 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="bg-neutral-50 rounded-2xl p-4 mb-5 border border-neutral-200">
                  <div className="text-xs font-bold text-neutral-500 mb-1">Cliente</div>
                  <div className="text-sm font-black text-neutral-800 mb-3">
                    {payingDebt.customerName}
                  </div>

                  <div className="text-xs font-bold text-neutral-500 mb-1">
                    {payingDebt.type === "minha" ? "Troco que a banca ainda deve" : "Saldo Devedor"}
                  </div>
                  <div className="text-xl font-black text-[#F97316] font-mono">
                    {formatCurrencyWithSymbol(
                      Math.max(0, payingDebt.totalAmount - payingDebt.amountPaid),
                      user?.country,
                    )}
                  </div>
                </div>

                <form onSubmit={handlePaymentSubmit}>
                  <div className="mb-6">
                    <label className="block text-xs font-bold text-neutral-500 mb-2">
                      Valor a Pagar
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      required
                      value={paymentAmount}
                      onChange={(e) => setPaymentAmount(e.target.value)}
                      className="block w-full px-4 py-3 border border-neutral-200 rounded-xl text-neutral-800 text-lg font-mono focus:ring-2 focus:ring-[#F97316] outline-none shadow-xs"
                      autoFocus
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmittingPayment}
                    className="w-full py-4 bg-[#16A34A] hover:bg-[#15803d] disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl font-bold text-sm shadow-md shadow-green-100 transition-all cursor-pointer flex items-center justify-center space-x-2"
                  >
                    {isSubmittingPayment ? (
                      <span>Processando pagamento...</span>
                    ) : (
                      <span>{payingDebt.type === "minha" ? "Confirmar entrega" : "Confirmar Pagamento"}</span>
                    )}
                  </button>
                </form>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* Barcode Scanner Modal */}
      <BarcodeScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScan={handleBarcodeScan}
        title={scannerTarget === "main" ? "Pesquisar Cliente/Dívida" : "Escanear Código de Barras"}
      />
    </div>
  );
}
