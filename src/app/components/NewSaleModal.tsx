import { getCurrencyLabel, formatCurrencyWithSymbol, roundAmount, formatQty } from "../lib/country";
import { getCountryDate, getDefaultDebtDueDate, parseDateInput } from "../services/localeService";
import {
  calculateSaleTotals,
  calculateProportionalRealizedProfit,
} from "../services/calculationService";
import { useState, useMemo, useEffect, FormEvent } from "react";
import { usePrintStore } from "../lib/printService";
import { motion, AnimatePresence } from "motion/react";
import {
  X,
  Search,
  ShoppingCart,
  Calculator,
  User,
  Phone,
  Calendar,
  AlertCircle,
  Plus,
  Check,
  Barcode,
  Tag,
  Loader2,
} from "lucide-react";
import { db, useLiveQuery } from "../db/db";

import { Product, SaleItem } from "../types";
import { triggerProcessing } from "../lib/processing";
import { executeCompleteSaleAtomic } from "../services/financialService";
import { validateAccountOperation } from "../services/accessControl";
import { useActiveBanca } from "../hooks/useActiveBanca";
import {
  checkLilasOperationRequirements,
  recordEligibleLilasOperationConcluded,
  formatLilas,
  LILAS_WARNING_MESSAGES,
} from "../services/lilasService";
import BarcodeScannerModal from "./BarcodeScannerModal";
import PortalModal from "./PortalModal";

interface NewSaleModalProps {
  isSubscribed?: boolean;
  onViewPlans?: () => void;
  initialProduct?: any;
  initialProducts?: any[];
  isOpen: boolean;
  onClose: () => void;
  user: import("../types").User;
}

export default function NewSaleModal({
  isOpen,
  onClose,
  user,
  initialProduct,
  initialProducts,
  isSubscribed = true,
  onViewPlans,
}: NewSaleModalProps) {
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
  const [searchQuery, setSearchQuery] = useState("");
  const [cart, setCart] = useState<SaleItem[]>([]);

  // Barcode / Simulator state
  const [showBarcodeSim, setShowBarcodeSim] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  // Reverse Calculator states
  const [calcItem, setCalcItem] = useState<SaleItem | null>(null);
  const [calcTargetValue, setCalcTargetValue] = useState("");

  // Checkout states
  const [step, setStep] = useState<"cart" | "payment">("cart");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [amountPaid, setAmountPaid] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");

  // Custom debt expiration date: default today + 2 days
  const defaultDueDate = useMemo(() => {
    return getDefaultDebtDueDate(user?.country);
  }, [user?.country]);
  const [dueDate, setDueDate] = useState(() => getDefaultDebtDueDate(user?.country));

  // Sem Troco toggle
  const [semTroco, setSemTroco] = useState(false);
  const [trocoEntregueAgora, setTrocoEntregueAgora] = useState("");

  // Estados para inputs temporários e preço personalizado para evitar remoção automática ao apagar
  const [tempQuantities, setTempQuantities] = useState<Record<number, string>>({});
  const [tempValueAdjustments, setTempValueAdjustments] = useState<Record<number, string>>({});
  const [editingPriceProductId, setEditingPriceProductId] = useState<number | null>(null);

  const handleBarcodeScan = (barcode: string) => {
    const product = products.find((p) => p.barcode === barcode);
    if (product) {
      addToCart(product);
      triggerProcessing(`Produto ${product.name} adicionado.`, 1500, "success");
      setIsScannerOpen(false);
    } else {
      triggerProcessing("Produto não cadastrado.", 2000, "error");
    }
  };

  // Reset completo dos estados de venda e cache local ao abrir ou fechar o modal
  const resetAllStates = () => {
    setSearchQuery("");
    setShowBarcodeSim(false);
    setIsScannerOpen(false);
    setCalcItem(null);
    setCalcTargetValue("");
    setStep("cart");
    setAmountPaid("");
    setCustomerName("");
    setCustomerPhone("");
    setDueDate(defaultDueDate);
    setSemTroco(false);
    setTrocoEntregueAgora("");
    setTempQuantities({});
    setTempValueAdjustments({});
    setEditingPriceProductId(null);

    if (isOpen && initialProducts && initialProducts.length > 0) {
      setCart(
        initialProducts.map((p) => ({
          productId: p.id!,
          name: p.name,
          quantity: 1,
          unit: p.unit,
          purchasePrice: p.purchasePrice,
          sellingPrice: p.sellingPrice,
        })),
      );
    } else if (isOpen && initialProduct) {
      setCart([
        {
          productId: initialProduct.id!,
          name: initialProduct.name,
          quantity: 1,
          unit: initialProduct.unit,
          purchasePrice: initialProduct.purchasePrice,
          sellingPrice: initialProduct.sellingPrice,
        },
      ]);
    } else {
      setCart([]);
    }
  };

  useEffect(() => {
    resetAllStates();
  }, [isOpen, initialProduct, initialProducts]);

  // Sincronizar inputs temporários com o carrinho para manter consistência sem perda de reatividade
  useEffect(() => {
    setTempQuantities((prevQ) => {
      let changed = false;
      const newTempQ = { ...prevQ };
      cart.forEach((item) => {
        if (newTempQ[item.productId] === undefined) {
          newTempQ[item.productId] = item.quantity.toString();
          changed = true;
        }
      });
      Object.keys(newTempQ).forEach((key) => {
        const id = parseInt(key);
        if (!cart.some((item) => item.productId === id)) {
          delete newTempQ[id];
          changed = true;
        }
      });
      return changed ? newTempQ : prevQ;
    });

    setTempValueAdjustments((prevV) => {
      let changed = false;
      const newTempV = { ...prevV };
      cart.forEach((item) => {
        if (newTempV[item.productId] === undefined) {
          newTempV[item.productId] = (item.quantity * item.sellingPrice).toFixed(2);
          changed = true;
        }
      });
      Object.keys(newTempV).forEach((key) => {
        const id = parseInt(key);
        if (!cart.some((item) => item.productId === id)) {
          delete newTempV[id];
          changed = true;
        }
      });
      return changed ? newTempV : prevV;
    });
  }, [cart]);

  // Fetch products from Dexie live and strictly isolate by active banca
  const rawProducts = useLiveQuery(
    () => db.products.filter((p) => !p.deleted).toArray(),
    [],
    [] as Product[],
  );
  const products = useMemo(() => filterByBanca(rawProducts), [rawProducts, filterByBanca]);

  // Filtering products by search
  const filteredProducts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(query) ||
        (p.barcode && p.barcode.toLowerCase().includes(query)),
    );
  }, [products, searchQuery]);

  // Totals calculations using centralized calculation service
  const { totalValue, totalPotentialProfit } = useMemo(() => calculateSaleTotals(cart), [cart]);

  const formatCurrencyValue = (val: any): string => {
    if (val === null || val === undefined) return "0,00";
    const num = typeof val === "number" ? val : parseFloat(val);
    if (isNaN(num) || !isFinite(num)) return "0,00";
    return formatCurrencyWithSymbol(num, user?.country);
  };

  const hasStockErrors = useMemo(() => {
    return cart.some((item) => {
      const prod = products.find((p) => p.id === item.productId);
      return prod ? item.quantity > prod.quantity : false;
    });
  }, [cart, products]);

  const hasCartErrors = useMemo(() => {
    return cart.some((item) => {
      if (item.quantity <= 0 || isNaN(item.quantity)) return true;
      const prod = products.find((p) => p.id === item.productId);
      return prod ? item.quantity > prod.quantity : false;
    });
  }, [cart, products]);

  // CART ACTIONS
  const addToCart = (product: Product) => {
    if (product.quantity <= 0) return; // out of stock

    const existingIndex = cart.findIndex((item) => item.productId === product.id);
    if (existingIndex > -1) {
      const currentQty = cart[existingIndex].quantity;
      const updated = [...cart];
      updated[existingIndex].quantity = currentQty + 1;
      setCart(updated);
    } else {
      const newItem: SaleItem = {
        productId: product.id!,
        name: product.name,
        quantity: 1,
        unit: product.unit,
        purchasePrice: product.purchasePrice,
        sellingPrice: product.sellingPrice,
      };
      setCart([...cart, newItem]);
    }
  };

  const updateCartQuantity = (productId: number, qty: number) => {
    const originalProd = products.find((p) => p.id === productId);
    if (!originalProd) return;

    // Permitir valor 0 ou positivo sem remover o produto do carrinho automaticamente.
    const safeQty = Math.max(0, qty);
    setCart(
      cart.map((item) => (item.productId === productId ? { ...item, quantity: safeQty } : item)),
    );
  };

  const removeFromCart = (productId: number) => {
    setCart(cart.filter((item) => item.productId !== productId));
  };

  // REVERSE CALCULATION APPLY
  const handleApplyReverseCalculation = (e: FormEvent) => {
    e.preventDefault();
    const targetValNum = parseFloat(calcTargetValue);
    if (!calcItem || isNaN(targetValNum) || targetValNum <= 0) return;

    // Quantity = Target Value / Selling Price (precise floating point)
    const computedQty = targetValNum / calcItem.sellingPrice;

    // Check if within product stock limit
    const originalProd = products.find((p) => p.id === calcItem.productId);
    if (originalProd) {
      const finalQty = Math.min(computedQty, originalProd.quantity);

      const inCartIndex = cart.findIndex((item) => item.productId === calcItem.productId);
      if (inCartIndex > -1) {
        const updated = [...cart];
        updated[inCartIndex].quantity = finalQty;
        setCart(updated);
      } else {
        setCart([...cart, { ...calcItem, quantity: finalQty }]);
      }
    }

    setCalcItem(null);
    setCalcTargetValue("");
  };

  // CHECKOUT SUBMISSION
  const handleCheckoutSubmit = async (e: FormEvent) => {
    e.preventDefault();

    if (isSubmitting) return;

    if (!effectivePermissions.canSell) {
      alert("Você não tem permissão para realizar vendas nesta banca.");
      return;
    }

    // Verificação da estrutura de Lilas para membros e funcionários convidados
    const lilasSaleCheck = checkLilasOperationRequirements(
      user,
      "new_sale",
      isOwner,
      activeBanca.id,
    );
    if (!lilasSaleCheck.allowed) {
      triggerProcessing(
        lilasSaleCheck.warningMessage || LILAS_WARNING_MESSAGES.new_sale,
        4000,
        "warning",
      );
      return;
    }

    const canSellInBanca = isOwner
      ? true
      : isBancaSubscribed ||
        isSubscribed ||
        (currentMembership?.status === "active" && ownerHasActivePlan !== false);
    if (!canSellInBanca) {
      triggerProcessing(
        isOwner
          ? "Ative um plano para utilizar esta função."
          : "O proprietário desta banca precisa de ter um plano ativo para realizar vendas.",
        3000,
        "info",
      );
      if (isOwner && onViewPlans) onViewPlans();
      return;
    }

    if (cart.length === 0) return;

    const existingSalesCount = await db.sales
      .where("bancaId")
      .equals(activeBanca.id)
      .filter((s) => !s.deleted)
      .count();
    const saleValidation = validateAccountOperation(
      user,
      "create_sale",
      existingSalesCount,
      isOwner,
      ownerHasActivePlan,
      activeBanca.ownerCancellationReason || activeBanca.lastCancellationReason,
    );
    if (!saleValidation.allowed) {
      alert(saleValidation.message);
      if (isOwner && onViewPlans) onViewPlans();
      return;
    }

    const invalidItems = cart.filter((item) => item.quantity <= 0);
    if (invalidItems.length > 0) {
      alert(
        "Por favor, defina quantidades válidas maiores que zero para todos os produtos antes de finalizar a venda.",
      );
      return;
    }

    const paidVal = parseFloat(amountPaid);
    const amountReceived = isNaN(paidVal) ? 0 : roundAmount(paidVal);

    // Proportional profit based on real amount received
    const proportionalProfit = calculateProportionalRealizedProfit(
      totalValue,
      totalPotentialProfit,
      amountReceived,
    );

    // Dívida do cliente (se pagou menos)
    const debtAmount = roundAmount(Math.max(0, totalValue - amountReceived));
    if (debtAmount > 0) {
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

      const lilasDebtCheck = checkLilasOperationRequirements(
        user,
        "create_debt",
        isOwner,
        activeBanca.id,
      );
      if (!lilasDebtCheck.allowed) {
        triggerProcessing(
          lilasDebtCheck.warningMessage || LILAS_WARNING_MESSAGES.create_debt,
          4000,
          "warning",
        );
        return;
      }
    }

    // Troco Pendente (se pagou mais e ativou "sem troco")
    const fullChange =
      amountReceived > totalValue && semTroco ? roundAmount(amountReceived - totalValue) : 0;
    const trocoDeliveredNow =
      fullChange > 0
        ? Math.min(fullChange, Math.max(0, roundAmount(parseFloat(trocoEntregueAgora) || 0)))
        : 0;
    const changeDebt = roundAmount(fullChange - trocoDeliveredNow);

    // Validation
    if (hasStockErrors) {
      alert("Quantidade insuficiente em estoque. Não é possível finalizar a venda.");
      return;
    }

    if (semTroco && !customerName.trim()) {
      alert("Informe o nome do cliente para registrar o troco pendente.");
      return;
    }

    if (debtAmount > 0 && !customerName.trim()) {
      alert("Por favor, indique o Nome do Cliente para registar a dívida.");
      return;
    }

    try {
      setIsSubmitting(true);

      const parsedSaleDueDate =
        debtAmount > 0 ? parseDateInput(dueDate) || parseDateInput(defaultDueDate) : undefined;

      // 1. Executar toda a operação de venda (estoque, venda, dívida, troco, histórico e métricas) numa ÚNICA transação atômica local (<10ms)
      const { saleId, stockResults } = await executeCompleteSaleAtomic({
        cart,
        totalValue,
        amountReceived,
        proportionalProfit,
        debtAmount,
        changeDebt,
        trocoDeliveredNow: changeDebt > 0 ? trocoDeliveredNow : 0,
        customerName: customerName.trim() || undefined,
        customerPhone: customerPhone.trim() || undefined,
        dueDate: parsedSaleDueDate,
        bancaId: activeBanca.id,
        operator,
        userCountry: user?.country,
        isFastSale: false,
        isSubscribed,
        user,
        ownerHasActivePlan,
        isOwner,
        ownerCancellationReason:
          activeBanca.ownerCancellationReason || activeBanca.lastCancellationReason,
      });

      // Contagem e consumo automático de Lilas para funcionários convidados (ciclo de 5)
      if (!isOwner && user?.firebaseUid) {
        recordEligibleLilasOperationConcluded({
          userUid: user.firebaseUid,
          operation: "new_sale",
          operationId: `sale_${saleId}`,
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

      const cleanCustName = customerName.trim();
      const cleanCustPhone = customerPhone.trim();
      const cartSnapshot = [...cart];

      // 2. Fechar modal e atualizar UI IMEDIATAMENTE
      resetAllStates();

      const saleDoc = {
        type: "recibo_venda",
        number: `VD${Date.now().toString().slice(-6)}`,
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
          sale: {
            id: saleId,
            items: cartSnapshot,
            totalValue,
            amountPaid: amountReceived,
            amountOwed: debtAmount,
            trocoOwed: changeDebt,
            discount: 0,
            customerName: cleanCustName,
            customerPhone: cleanCustPhone,
          },
          operator: user?.fullName,
        },
      };

      let successMsg = "Venda concluída com sucesso.";
      if (debtAmount > 0) {
        successMsg =
          user?.country === "BR"
            ? "Novo fiado criado com sucesso."
            : "Nova dívida criada com sucesso.";
      }

      triggerProcessing(successMsg, 2000, "success");
      onClose();
      usePrintStore.getState().openPrintModal(saleDoc);

      // 3. Notificações em segundo plano; a gravação local e a sincronização já foram iniciadas.
      setTimeout(() => {
        try {
          stockResults.forEach((result) => {
            if (result.success) {
              const original = products.find((p) => p.id === result.productId);
              const newQty = result.newQty;
              if (newQty === 0) {
                fetch("/api/notify-event", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    eventName: "OUT_OF_STOCK",
                    uid: user?.firebaseUid,
                    data: { productName: original?.name || result.productName },
                  }),
                }).catch(() => {});
              } else if (original && newQty <= (original.minStock ?? 5)) {
                fetch("/api/notify-event", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    eventName: "LOW_STOCK",
                    uid: user?.firebaseUid,
                    data: {
                      productName: original.name,
                      quantity: newQty,
                      minStock: original.minStock ?? 5,
                      unit: original.unit || "unidade",
                    },
                  }),
                }).catch(() => {});
              }
            }
          });

          if (debtAmount > 0) {
            fetch("/api/notify-event", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                eventName: "DEBT_REGISTERED",
                uid: user?.firebaseUid,
                data: {
                  customerName: cleanCustName,
                  amount: debtAmount,
                  currency: user?.country === "BR" ? "BRL" : "MZN",
                },
              }),
            }).catch(() => {});
          }
        } catch (e) {}

        (async () => {
          try {
            const countryToday = getCountryDate(new Date(), user?.country);
            const startOfToday = new Date(
              countryToday.getFullYear(),
              countryToday.getMonth(),
              countryToday.getDate(),
              0,
              0,
              0,
              0,
            );
            const startOfYesterday = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000);
            // Only today and yesterday are needed for these milestones; avoid scanning years of sales.
            const recentSales = await db.sales
              .where("timestamp")
              .aboveOrEqual(startOfYesterday)
              .toArray();
            const todaySales = filterByBanca(recentSales).filter((s) => !s.deleted);

            const salesToday = todaySales.filter(
              (s) => getCountryDate(s.timestamp, user?.country) >= startOfToday,
            );
            const isFirstSale = salesToday.length === 1;

            const totalSalesToday = salesToday.reduce((sum, s) => sum + s.totalValue, 0);
            const dailyTarget = parseFloat(user?.onboardingAnswers?.dailyTarget || "2000");
            const hitTarget =
              totalSalesToday >= dailyTarget && totalSalesToday - totalValue < dailyTarget;

            const endOfYesterdayThisTime = new Date(countryToday.getTime() - 24 * 60 * 60 * 1000);

            const salesYesterdaySameTime = todaySales.filter((s) => {
              const t = getCountryDate(s.timestamp, user?.country);
              return t >= startOfYesterday && t <= endOfYesterdayThisTime;
            });

            const totalYesterdaySameTime = salesYesterdaySameTime.reduce(
              (sum, s) => sum + s.totalValue,
              0,
            );
            const grewFaster =
              totalSalesToday > totalYesterdaySameTime &&
              totalSalesToday - totalValue <= totalYesterdaySameTime &&
              totalYesterdaySameTime > 0;

            let milestoneType = "regular";
            if (isFirstSale) {
              milestoneType = "first";
            } else if (hitTarget) {
              milestoneType = "target";
            } else if (grewFaster) {
              milestoneType = "comparison";
            }

            fetch("/api/notify-event", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                eventName: "SALE_COMPLETED",
                uid: user?.firebaseUid,
                data: {
                  totalSalesToday,
                  currency: user?.country === "BR" ? "BRL" : "MZN",
                  milestoneType,
                },
              }),
            }).catch(() => {});
          } catch (milestoneErr) {}
        })();
      }, 20);
    } catch (err: any) {
      console.error(err);
      alert(err?.message || "Erro ao processar venda.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBarcodeMockScan = (barcodeOrProduct: string | Product) => {
    let product: Product | undefined;
    if (typeof barcodeOrProduct === "string") {
      product = products.find((p) => p.barcode === barcodeOrProduct);
    } else {
      product = barcodeOrProduct;
    }

    if (product) {
      addToCart(product);
      triggerProcessing(`Produto ${product.name} adicionado via scanner.`, 2000, "success");
    } else {
      triggerProcessing("Produto não encontrado.", 2000, "error");
    }
    setShowBarcodeSim(false);
  };

  if (!isOpen) return null;

  return (
    <PortalModal>
      <div
        id="new-sale-modal-overlay"
        className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-50 animate-fade-in"
      >
        {/* Click outside backdrop close helper */}
        <div className="absolute inset-0" onClick={onClose}></div>

        <motion.div
          initial={{ scale: 0.95, y: 30, opacity: 0 }}
          animate={{ scale: 1, y: 0, opacity: 1 }}
          exit={{ scale: 0.95, y: 30, opacity: 0 }}
          transition={{ type: "spring", damping: 25 }}
          id="new-sale-modal-body"
          className="bg-white rounded-3xl w-full max-w-4xl h-[90dvh] md:h-[80dvh] flex flex-col md:flex-row overflow-hidden relative z-10 shadow-2xl border border-neutral-100"
        >
          {/* LEFT COLUMN: Search & Product Selection */}
          <div className="w-full md:w-3/5 p-5 flex flex-col border-b md:border-b-0 md:border-r border-neutral-100 h-1/2 md:h-full overflow-hidden">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-md font-bold text-neutral-800 flex items-center space-x-1.5">
                <ShoppingCart className="w-5 h-5 text-[#F97316]" />
                <span>Registar Venda</span>
              </h3>
            </div>

            {/* Product Search Box with Integrated Barcode/Camera Icon */}
            <div className="relative rounded-xl shadow-xs mb-4">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Search className="h-4 w-4 text-neutral-400" />
              </div>
              <input
                id="product-search-input"
                type="text"
                placeholder="Pesquisar produto pelo nome ou código..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="block w-full pl-9 pr-10 py-2.5 border border-neutral-200 bg-white rounded-xl text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#F97316] focus:border-transparent text-xs font-semibold"
              />
              <button
                type="button"
                onClick={() => setIsScannerOpen(true)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-neutral-400 hover:text-[#F97316] transition-colors cursor-pointer"
                title="Ler Código de Barras"
              >
                <Barcode className="w-5 h-5" />
              </button>
            </div>

            {/* Products List Scroll Container */}
            <div
              className="flex-1 overflow-y-auto min-h-0 space-y-2 pr-1"
              id="sale-products-picker-list"
            >
              {showBarcodeSim ? (
                // Barcode Simulator View
                <div className="bg-neutral-50 rounded-2xl p-4 border border-dashed border-neutral-300 text-center space-y-3">
                  <Barcode className="w-12 h-12 text-neutral-400 mx-auto" />
                  <div>
                    <h4 className="text-xs font-bold text-neutral-700">
                      Scanner de Código de Barras
                    </h4>
                    <p className="text-[10px] text-neutral-400 mt-1">Digite ou leia o código:</p>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Código de Barras"
                      className="flex-1 px-3 py-2 border rounded-lg text-xs"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleBarcodeMockScan(e.currentTarget.value);
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => alert("Scanner não implementado")}
                      className="p-2 bg-neutral-100 rounded-lg text-neutral-600 text-xs font-bold"
                    >
                      📷
                    </button>
                  </div>
                  <div className="text-[10px] text-neutral-400">ou toque num produto:</div>
                  <div className="grid grid-cols-2 gap-2 max-h-40 overflow-y-auto p-1">
                    {products.map((p) => (
                      <button
                        key={p.id}
                        onClick={() => handleBarcodeMockScan(p)}
                        className="p-2 border border-neutral-200 hover:border-[#F97316] bg-white rounded-xl text-left text-[11px] font-bold text-neutral-700 hover:text-[#F97316] cursor-pointer"
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="p-8 text-center text-xs text-neutral-400 font-medium">
                  Nenhum produto correspondente.
                </div>
              ) : (
                filteredProducts.map((p) => {
                  const isOutOfStock = p.quantity <= 0;
                  return (
                    <div
                      key={p.id}
                      id={`picker-item-${p.id}`}
                      onClick={() => !isOutOfStock && addToCart(p)}
                      className={`p-3 border rounded-xl flex items-center justify-between transition-all ${
                        isOutOfStock
                          ? "bg-neutral-50 border-neutral-100 opacity-60 cursor-not-allowed"
                          : "border-neutral-200 hover:border-[#F97316]/50 hover:bg-[#D9C19E]/5 cursor-pointer active:scale-[0.99]"
                      }`}
                    >
                      <div className="min-w-0 pr-3">
                        <div className="flex items-center space-x-1.5">
                          <span className="font-bold text-xs text-neutral-800 truncate">
                            {p.name}
                          </span>
                          <span className="text-[9px] text-neutral-400 font-bold uppercase shrink-0">
                            ({p.unit})
                          </span>
                        </div>
                        <div className="text-[10px] text-neutral-400 mt-0.5">
                          Estoque:{" "}
                          <strong
                            className={p.quantity <= 5 ? "text-[#DC2626]" : "text-neutral-600"}
                          >
                            {formatQty(p.quantity, user?.country)}
                          </strong>{" "}
                          • Preço:{" "}
                          <strong className="text-neutral-700 font-mono">
                            {formatCurrencyWithSymbol(p.sellingPrice, user?.country)}
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center space-x-1">
                        {/* Reverse Calculation Quick Button */}
                        <button
                          type="button"
                          id={`btn-reverse-calc-${p.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            const initialItem: SaleItem = {
                              productId: p.id!,
                              name: p.name,
                              quantity: 1,
                              unit: p.unit,
                              purchasePrice: p.purchasePrice,
                              sellingPrice: p.sellingPrice,
                            };
                            setCalcItem(initialItem);
                            setCalcTargetValue("");
                          }}
                          className="p-1.5 bg-[#D9C19E]/20 hover:bg-[#D9C19E]/40 text-neutral-700 hover:text-[#F97316] rounded-lg transition-all cursor-pointer"
                          title="Vender por valor fixo (Cálculo Inverso)"
                        >
                          <Calculator className="w-3.5 h-3.5" />
                        </button>

                        <div className="w-6 h-6 rounded-full bg-[#F97316]/10 text-[#F97316] flex items-center justify-center shrink-0">
                          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: Cart & Finalization Form */}
          <div className="w-full md:w-2/5 p-5 flex flex-col h-1/2 md:h-full bg-neutral-50 overflow-y-auto">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3 mb-4">
              <h4 className="text-xs font-bold text-neutral-400 uppercase tracking-widest flex items-center space-x-1">
                <span>Carrinho de Compra</span>
                <span className="w-5 h-5 rounded-full bg-[#F97316] text-white text-[9px] flex items-center justify-center font-bold">
                  {cart.length}
                </span>
              </h4>
              <button
                onClick={onClose}
                className="p-1 rounded-full hover:bg-neutral-200 text-neutral-400 hover:text-neutral-600 cursor-pointer md:hidden"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Cart Items Scroll list */}
            <div className="space-y-3 mb-4 pr-1" id="sale-cart-list">
              {cart.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 text-neutral-400 space-y-2">
                  <ShoppingCart className="w-8 h-8 opacity-40 text-[#F97316]" />
                  <span className="text-xs font-bold">Carrinho vazio</span>
                  <span className="text-[10px] text-neutral-400">
                    Selecione produtos na tabela à esquerda para iniciar.
                  </span>
                </div>
              ) : (
                cart.map((item) => {
                  const profit = item.quantity * (item.sellingPrice - item.purchasePrice);
                  const itemTotal = item.quantity * item.sellingPrice;
                  const originalProd = products.find((p) => p.id === item.productId);
                  const hasItemStockError = originalProd
                    ? item.quantity > originalProd.quantity
                    : false;

                  return (
                    <div
                      key={item.productId}
                      id={`cart-item-${item.productId}`}
                      className="bg-white p-3 rounded-xl border border-neutral-100 shadow-xs relative"
                    >
                      <div className="flex justify-between items-start">
                        <div className="min-w-0 pr-4">
                          <h5 className="text-xs font-bold text-neutral-800 truncate">
                            {item.name}
                          </h5>

                          <div className="flex items-center flex-wrap gap-2 mt-0.5">
                            <p className="text-[10px] text-neutral-400 font-bold">
                              {formatCurrencyWithSymbol(item.sellingPrice, user?.country)} /{" "}
                              {item.unit}
                              {effectivePermissions.canViewProfit && (
                                <>
                                  {" "}
                                  • Lucro:{" "}
                                  <span
                                    className={profit < 0 ? "text-[#DC2626]" : "text-[#16A34A]"}
                                  >
                                    {formatCurrencyValue(profit)}
                                  </span>
                                </>
                              )}
                            </p>
                            {step === "cart" && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingPriceProductId(
                                    editingPriceProductId === item.productId
                                      ? null
                                      : item.productId,
                                  )
                                }
                                className="text-[9px] font-black text-[#F97316] hover:text-[#F97316]/80 flex items-center space-x-0.5 bg-orange-50 px-1.5 py-0.5 rounded border border-orange-100/50 cursor-pointer active:scale-95 transition-all"
                                title="Definir preço personalizado para esta venda"
                              >
                                <Tag className="w-2.5 h-2.5" />
                                <span>
                                  {editingPriceProductId === item.productId
                                    ? "Fechar"
                                    : "Ajustar Preço"}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                        {step === "cart" && (
                          <button
                            type="button"
                            onClick={() => removeFromCart(item.productId)}
                            className="text-neutral-400 hover:text-[#DC2626] p-0.5 cursor-pointer rounded-lg hover:bg-neutral-100"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Preço Personalizado unitário para esta venda */}
                      {step === "cart" && editingPriceProductId === item.productId && (
                        <div className="mt-2.5 p-2 bg-amber-50/50 border border-amber-100 rounded-lg space-y-2">
                          <span className="block text-[9px] font-bold text-neutral-500 uppercase tracking-wider">
                            Preço Personalizado por {item.unit} (`${getCurrencyLabel(user?.country)}
                            `)
                          </span>
                          <div className="flex items-center space-x-2">
                            <input
                              type="text"
                              placeholder="Preço Personalizado"
                              value={item.sellingPrice === 0 ? "" : item.sellingPrice.toString()}
                              onChange={(e) => {
                                const textVal = e.target.value;
                                if (textVal === "" || /^[0-9]+[.,]?[0-9]*$/.test(textVal)) {
                                  const normalizedText = textVal.replace(",", ".");
                                  const numericVal = parseFloat(normalizedText);
                                  const newPrice = isNaN(numericVal) ? 0 : numericVal;

                                  setCart((prevCart) =>
                                    prevCart.map((cItem) => {
                                      if (cItem.productId === item.productId) {
                                        const updatedItem = { ...cItem, sellingPrice: newPrice };
                                        // Sincroniza o valor total correspondente com base no novo preço unitário
                                        setTempValueAdjustments((prev) => ({
                                          ...prev,
                                          [item.productId]: (cItem.quantity * newPrice).toFixed(2),
                                        }));
                                        return updatedItem;
                                      }
                                      return cItem;
                                    }),
                                  );
                                }
                              }}
                              onBlur={() => {
                                if (item.sellingPrice <= 0) {
                                  alert("Informe um preço unitário válido.");
                                  const original = products.find((p) => p.id === item.productId);
                                  if (original) {
                                    setCart((prevCart) =>
                                      prevCart.map((cItem) => {
                                        if (cItem.productId === item.productId) {
                                          const restoredPrice = original.sellingPrice;
                                          setTempValueAdjustments((prev) => ({
                                            ...prev,
                                            [item.productId]: (
                                              cItem.quantity * restoredPrice
                                            ).toFixed(2),
                                          }));
                                          return { ...cItem, sellingPrice: restoredPrice };
                                        }
                                        return cItem;
                                      }),
                                    );
                                  }
                                }
                              }}
                              className="flex-1 px-2.5 py-1.5 bg-white border border-neutral-200 rounded-lg text-xs font-bold font-mono text-neutral-800 focus:ring-1 focus:ring-[#F97316] outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const original = products.find((p) => p.id === item.productId);
                                if (original) {
                                  setCart((prevCart) =>
                                    prevCart.map((cItem) => {
                                      if (cItem.productId === item.productId) {
                                        const restoredPrice = original.sellingPrice;
                                        setTempValueAdjustments((prev) => ({
                                          ...prev,
                                          [item.productId]: (
                                            cItem.quantity * restoredPrice
                                          ).toFixed(2),
                                        }));
                                        return { ...cItem, sellingPrice: restoredPrice };
                                      }
                                      return cItem;
                                    }),
                                  );
                                }
                                setEditingPriceProductId(null);
                              }}
                              className="px-2 py-1.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-500 hover:text-neutral-700 text-[10px] font-bold rounded-lg transition-colors cursor-pointer"
                              title="Restaurar preço normal cadastrado no estoque"
                            >
                              Restaurar
                            </button>
                          </div>
                        </div>
                      )}

                      {step === "cart" ? (
                        <div className="mt-3 pt-2.5 border-t border-neutral-100 grid grid-cols-2 gap-3">
                          {/* Qtd field */}
                          <div>
                            <span className="text-[10px] font-bold text-neutral-400 block mb-1">
                              Qtd ({item.unit})
                            </span>
                            <div className="flex items-center border border-neutral-200 rounded-lg overflow-hidden h-8 bg-neutral-50">
                              <button
                                type="button"
                                onClick={() => {
                                  const newQty = Math.max(0, item.quantity - 1);
                                  updateCartQuantity(item.productId, newQty);
                                  setTempQuantities((prev) => ({
                                    ...prev,
                                    [item.productId]: newQty.toString(),
                                  }));
                                  setTempValueAdjustments((prev) => ({
                                    ...prev,
                                    [item.productId]: (newQty * item.sellingPrice).toFixed(2),
                                  }));
                                }}
                                className="px-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 font-bold text-xs h-full cursor-pointer transition-colors"
                              >
                                -
                              </button>
                              <input
                                type="text"
                                value={tempQuantities[item.productId] ?? ""}
                                onChange={(e) => {
                                  const textVal = e.target.value;
                                  if (textVal === "" || /^[0-9]+[.,]?[0-9]*$/.test(textVal)) {
                                    const normalizedText = textVal.replace(",", ".");
                                    setTempQuantities((prev) => ({
                                      ...prev,
                                      [item.productId]: textVal,
                                    }));

                                    if (textVal === "") {
                                      setTempValueAdjustments((prev) => ({
                                        ...prev,
                                        [item.productId]: "",
                                      }));
                                      setCart((prevCart) =>
                                        prevCart.map((cItem) =>
                                          cItem.productId === item.productId
                                            ? { ...cItem, quantity: 0 }
                                            : cItem,
                                        ),
                                      );
                                      return;
                                    }

                                    const numericVal = parseFloat(normalizedText);
                                    if (!isNaN(numericVal) && numericVal >= 0) {
                                      setCart((prevCart) =>
                                        prevCart.map((cItem) => {
                                          if (cItem.productId === item.productId) {
                                            setTempValueAdjustments((prev) => ({
                                              ...prev,
                                              [item.productId]: (
                                                numericVal * cItem.sellingPrice
                                              ).toFixed(2),
                                            }));
                                            return { ...cItem, quantity: numericVal };
                                          }
                                          return cItem;
                                        }),
                                      );
                                    } else {
                                      setCart((prevCart) =>
                                        prevCart.map((cItem) =>
                                          cItem.productId === item.productId
                                            ? { ...cItem, quantity: 0 }
                                            : cItem,
                                        ),
                                      );
                                    }
                                  }
                                }}
                                onBlur={() => {
                                  const currentText = tempQuantities[item.productId] || "";
                                  if (currentText.trim() === "") {
                                    return; // Remain empty without triggering alert
                                  }
                                  const numericVal = parseFloat(currentText.replace(",", "."));
                                  if (isNaN(numericVal) || numericVal <= 0) {
                                    alert("Informe uma quantidade válida.");
                                    setTempQuantities((prev) => ({
                                      ...prev,
                                      [item.productId]: "1",
                                    }));
                                    setTempValueAdjustments((prev) => ({
                                      ...prev,
                                      [item.productId]: item.sellingPrice.toFixed(2),
                                    }));
                                    setCart((prevCart) =>
                                      prevCart.map((cItem) =>
                                        cItem.productId === item.productId
                                          ? { ...cItem, quantity: 1 }
                                          : cItem,
                                      ),
                                    );
                                  }
                                }}
                                className="w-full text-center text-xs font-bold font-mono text-neutral-800 bg-transparent h-full outline-none p-0 border-none focus:ring-0"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const newQty = item.quantity + 1;
                                  updateCartQuantity(item.productId, newQty);
                                  setTempQuantities((prev) => ({
                                    ...prev,
                                    [item.productId]: newQty.toString(),
                                  }));
                                  setTempValueAdjustments((prev) => ({
                                    ...prev,
                                    [item.productId]: (newQty * item.sellingPrice).toFixed(2),
                                  }));
                                }}
                                className="px-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 font-bold text-xs h-full cursor-pointer transition-colors"
                              >
                                +
                              </button>
                            </div>
                          </div>

                          {/* Valor field */}
                          <div>
                            <span className="text-[10px] font-bold text-neutral-400 block mb-1">
                              Ajustar por Valor (`${getCurrencyLabel(user?.country)}`)
                            </span>
                            <input
                              type="text"
                              value={tempValueAdjustments[item.productId] ?? ""}
                              onChange={(e) => {
                                const textVal = e.target.value;
                                if (textVal === "" || /^[0-9]+[.,]?[0-9]*$/.test(textVal)) {
                                  const normalizedText = textVal.replace(",", ".");
                                  setTempValueAdjustments((prev) => ({
                                    ...prev,
                                    [item.productId]: textVal,
                                  }));

                                  if (textVal === "") {
                                    setTempQuantities((prev) => ({
                                      ...prev,
                                      [item.productId]: "",
                                    }));
                                    setCart((prevCart) =>
                                      prevCart.map((cItem) =>
                                        cItem.productId === item.productId
                                          ? { ...cItem, quantity: 0 }
                                          : cItem,
                                      ),
                                    );
                                    return;
                                  }

                                  const numericVal = parseFloat(normalizedText);
                                  if (!isNaN(numericVal) && numericVal >= 0) {
                                    const computedQty =
                                      item.sellingPrice > 0 ? numericVal / item.sellingPrice : 0;
                                    const roundedQty = computedQty;

                                    setCart((prevCart) =>
                                      prevCart.map((cItem) => {
                                        if (cItem.productId === item.productId) {
                                          setTempQuantities((prev) => ({
                                            ...prev,
                                            [item.productId]: roundedQty.toFixed(2),
                                          }));
                                          return { ...cItem, quantity: roundedQty };
                                        }
                                        return cItem;
                                      }),
                                    );
                                  } else {
                                    setCart((prevCart) =>
                                      prevCart.map((cItem) =>
                                        cItem.productId === item.productId
                                          ? { ...cItem, quantity: 0 }
                                          : cItem,
                                      ),
                                    );
                                  }
                                }
                              }}
                              onBlur={() => {
                                const currentText = tempValueAdjustments[item.productId] || "";
                                if (currentText.trim() === "") {
                                  return; // Remain empty without triggering alert or auto-fill
                                }
                                const numericVal = parseFloat(currentText.replace(",", "."));
                                if (isNaN(numericVal) || numericVal <= 0) {
                                  alert("Informe um valor de venda válido.");
                                  setTempQuantities((prev) => ({ ...prev, [item.productId]: "1" }));
                                  setTempValueAdjustments((prev) => ({
                                    ...prev,
                                    [item.productId]: item.sellingPrice.toFixed(2),
                                  }));
                                  setCart((prevCart) =>
                                    prevCart.map((cItem) =>
                                      cItem.productId === item.productId
                                        ? { ...cItem, quantity: 1 }
                                        : cItem,
                                    ),
                                  );
                                }
                              }}
                              className="w-full px-2.5 border border-neutral-200 rounded-lg text-xs font-bold font-mono text-neutral-800 h-8 focus:ring-2 focus:ring-[#F97316] outline-none transition-all"
                              placeholder={getCurrencyLabel(user?.country)}
                            />
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2.5 flex justify-between items-center text-xs text-neutral-500">
                          <span>
                            Qtd:{" "}
                            <strong className="text-neutral-700">
                              {formatQty(item.quantity, user?.country)} {item.unit}
                            </strong>
                          </span>
                          <span className="font-bold text-neutral-800 font-mono">
                            {formatCurrencyValue(itemTotal)}
                          </span>
                        </div>
                      )}

                      {/* Alerta de Prejuízo */}
                      {item.sellingPrice < item.purchasePrice && (
                        <div className="mt-2 text-[10px] font-bold text-[#DC2626] bg-red-50 border border-red-100 p-2 rounded-lg leading-snug flex items-center space-x-1">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Esta venda gera prejuízo de{" "}
                            {formatCurrencyValue(item.purchasePrice - item.sellingPrice)} por
                            unidade.
                          </span>
                        </div>
                      )}

                      {/* Stock Error alert inside the item */}
                      {hasItemStockError && originalProd && (
                        <div className="mt-2 text-[10px] font-bold text-red-600 flex items-center space-x-1 bg-red-50 border border-red-100 p-1.5 rounded-lg leading-snug">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Quantidade insuficiente em estoque. Disponível:{" "}
                            {formatQty(originalProd.quantity, user?.country)} {item.unit}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* CHECKOUT CALCULATOR FORM */}
            {cart.length > 0 && (
              <div className="pt-3 border-t border-neutral-200" id="checkout-container">
                {step === "cart" ? (
                  <div className="space-y-4">
                    {/* Grand Totals summary */}
                    <div className="bg-white p-3 rounded-xl border border-neutral-100 text-xs font-bold space-y-2.5 shadow-xs">
                      <div className="flex justify-between items-center text-sm font-black text-neutral-800">
                        <span>Valor Total a Pagar:</span>
                        <span className="text-[#F97316] font-mono text-base font-black">
                          {formatCurrencyValue(totalValue)}
                        </span>
                      </div>
                      {totalPotentialProfit < 0 ? (
                        <div className="border-t border-red-100 pt-2 text-[#DC2626]">
                          <div className="flex justify-between items-center">
                            <span className="text-neutral-500">Prejuízo Total Estimado:</span>
                            <span className="font-bold font-mono text-xs">
                              {formatCurrencyValue(Math.abs(totalPotentialProfit))}
                            </span>
                          </div>
                          <div className="mt-2 text-[10px] font-bold text-[#DC2626] bg-red-50 border border-red-100/50 p-2 rounded-lg flex items-center space-x-1">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Esta venda gera prejuízo de{" "}
                              {formatCurrencyValue(Math.abs(totalPotentialProfit))}.
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="flex justify-between items-center border-t border-neutral-100 pt-2 text-[#16A34A]">
                          <span className="text-neutral-500">Lucro Total Previsto:</span>
                          <span className="font-bold font-mono">
                            {formatCurrencyValue(totalPotentialProfit)}
                          </span>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={hasCartErrors}
                      onClick={() => setStep("payment")}
                      className={`w-full py-3.5 rounded-xl font-bold text-xs shadow-md transition-all flex items-center justify-center space-x-1.5 ${
                        hasCartErrors
                          ? "bg-neutral-300 text-neutral-500 cursor-not-allowed shadow-none"
                          : "bg-[#F97316] text-white hover:bg-[#F97316]/95 shadow-[#F97316]/20 cursor-pointer active:scale-95"
                      }`}
                    >
                      <span>Continuar para Pagamento</span>
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleCheckoutSubmit} className="space-y-4" id="checkout-form">
                    <div className="flex justify-between items-center text-sm font-black text-neutral-800 bg-white p-3 rounded-xl border border-neutral-100 shadow-xs">
                      <span>Total da Venda:</span>
                      <span className="text-[#F97316] font-mono">
                        {formatCurrencyValue(totalValue)}
                      </span>
                    </div>

                    {/* Checkout fields */}
                    <div className="space-y-2">
                      {/* 1. Value paid by customer */}
                      <div>
                        <div className="flex justify-between items-center mb-1">
                          <label
                            htmlFor="chk-paid"
                            className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider"
                          >
                            Valor Pago pelo Cliente
                          </label>
                          <button
                            type="button"
                            id="btn-valor-exato"
                            onClick={() => setAmountPaid(totalValue.toFixed(2))}
                            className="py-1 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black rounded-lg transition-colors cursor-pointer shadow-xs active:scale-95"
                          >
                            [ Valor Exato: {formatCurrencyValue(totalValue)} ]
                          </button>
                        </div>
                        <div className="relative rounded-xl shadow-xs">
                          <input
                            id="chk-paid"
                            type="number"
                            step="any"
                            min="0"
                            inputMode="decimal"
                            placeholder="Introduza valor recebido"
                            value={amountPaid}
                            onChange={(e) => setAmountPaid(e.target.value)}
                            className="block w-full px-3 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-xs font-bold font-mono"
                          />
                        </div>
                      </div>

                      {/* Real-time Troco and Falta Pagar summary */}
                      {amountPaid !== "" && !isNaN(parseFloat(amountPaid)) && (
                        <div className="p-3 rounded-xl border border-neutral-100 bg-neutral-50/50 flex justify-between items-center text-xs font-bold">
                          {parseFloat(amountPaid) >= totalValue ? (
                            <>
                              <span className="text-neutral-500">Troco a Devolver:</span>
                              <span className="text-[#16A34A] font-mono font-black text-sm">
                                {formatCurrencyValue(
                                  roundAmount(parseFloat(amountPaid) - totalValue),
                                )}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="text-neutral-500">Falta Pagar:</span>
                              <span className="text-[#DC2626] font-mono font-black text-sm">
                                {formatCurrencyValue(
                                  roundAmount(totalValue - parseFloat(amountPaid)),
                                )}
                              </span>
                            </>
                          )}
                        </div>
                      )}

                      {/* Conditional warning if partial / unpaid */}
                      {amountPaid !== "" && parseFloat(amountPaid) < totalValue && (
                        <div
                          className="bg-amber-50 border border-amber-200 text-amber-800 p-2.5 rounded-xl text-[10px] space-y-1 leading-normal"
                          id="partial-warning"
                        >
                          <div className="flex items-center space-x-1 font-bold text-amber-700">
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>Venda Fiado (Parcial/Completo)</span>
                          </div>
                          <p>
                            Faltam pagar{" "}
                            <strong className="font-mono">
                              {formatCurrencyValue(
                                roundAmount(totalValue - (parseFloat(amountPaid) || 0)),
                              )}
                            </strong>
                            . Será registado como dívida do cliente.
                          </p>
                        </div>
                      )}

                      {/* 2. Customer Name (Required if partial/debt, Optional for fully paid sales) */}
                      <div>
                        <label
                          htmlFor="chk-cust-name"
                          className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1"
                        >
                          Nome do Cliente{" "}
                          {amountPaid !== "" && parseFloat(amountPaid) < totalValue ? (
                            <span className="text-[#DC2626] font-black">
                              * (Obrigatório para fiado)
                            </span>
                          ) : (
                            <span className="text-neutral-400 font-normal lowercase">
                              (opcional)
                            </span>
                          )}
                        </label>
                        <div className="relative rounded-xl shadow-xs">
                          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                            <User className="h-4 w-4 text-neutral-400" />
                          </div>
                          <input
                            id="chk-cust-name"
                            type="text"
                            required={amountPaid !== "" && parseFloat(amountPaid) < totalValue}
                            placeholder={
                              amountPaid !== "" && parseFloat(amountPaid) < totalValue
                                ? "Ex: Manuel Langa *"
                                : "Ex: João (opcional)"
                            }
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            className="block w-full pl-9 pr-3 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-xs font-semibold"
                          />
                        </div>
                      </div>

                      {/* 3. Customer Phone & Expiration (Optional, only for debts) */}
                      {amountPaid !== "" && parseFloat(amountPaid) < totalValue && (
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label
                              htmlFor="chk-cust-phone"
                              className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1"
                            >
                              Telemóvel Cliente
                            </label>
                            <div className="relative rounded-xl">
                              <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none">
                                <Phone className="h-3.5 w-3.5 text-neutral-400" />
                              </div>
                              <input
                                id="chk-cust-phone"
                                type="tel"
                                placeholder={user?.country === "MZ" ? "841234567" : "11999999999"}
                                value={customerPhone}
                                onChange={(e) =>
                                  setCustomerPhone(
                                    e.target.value.replace(/\D/g, "").substring(0, 9),
                                  )
                                }
                                className="block w-full pl-8 pr-2 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-xs font-mono"
                              />
                            </div>
                          </div>
                          <div>
                            <label
                              htmlFor="chk-cust-due"
                              className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1"
                            >
                              Vencimento
                            </label>
                            <div className="relative rounded-xl">
                              <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none">
                                <Calendar className="h-3.5 w-3.5 text-neutral-400" />
                              </div>
                              <input
                                id="chk-cust-due"
                                type="date"
                                value={dueDate}
                                onChange={(e) => setDueDate(e.target.value)}
                                className="block w-full pl-8 pr-2 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-xs font-bold"
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {/* 4. Sem Troco Toggle (lack of change) */}
                      {amountPaid !== "" && parseFloat(amountPaid) > totalValue && (
                        <div className="bg-white p-3 rounded-xl border border-neutral-100 shadow-xs flex items-center justify-between">
                          <div>
                            <span className="text-xs font-bold text-neutral-700 block">
                              Sem Troco Disponível?
                            </span>
                            <span className="text-[9px] text-neutral-400 block">
                              O troco em falta de{" "}
                              <strong className="font-mono text-[#F97316]">
                                {formatCurrencyValue(parseFloat(amountPaid) - totalValue)}
                              </strong>{" "}
                              fica como lembrete (não entra nem sai da caixa).
                            </span>
                          </div>
                          <button
                            type="button"
                            id="toggle-sem-troco"
                            onClick={() => setSemTroco(!semTroco)}
                            className={`w-10 h-6 rounded-full p-1 transition-colors duration-200 focus:outline-none cursor-pointer ${
                              semTroco ? "bg-[#F97316]" : "bg-neutral-200"
                            }`}
                          >
                            <div
                              className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform duration-200 ${
                                semTroco ? "translate-x-4" : "translate-x-0"
                              }`}
                            />
                          </button>
                        </div>
                      )}

                      {semTroco && amountPaid !== "" && parseFloat(amountPaid) > totalValue && (
                        <div>
                          <label
                            htmlFor="troco-entregue-agora"
                            className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1"
                          >
                            Quanto conseguiu entregar agora?
                          </label>
                          <input
                            id="troco-entregue-agora"
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.01"
                            placeholder="0"
                            value={trocoEntregueAgora}
                            onChange={(e) => setTrocoEntregueAgora(e.target.value)}
                            className="block w-full px-3 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-xs"
                          />
                          <span className="text-[10px] text-neutral-500 block mt-1">
                            Fica a dever:{" "}
                            <strong className="font-mono text-[#F97316]">
                              {formatCurrencyValue(
                                Math.max(
                                  0,
                                  roundAmount(
                                    parseFloat(amountPaid) -
                                      totalValue -
                                      Math.max(0, parseFloat(trocoEntregueAgora) || 0),
                                  ),
                                ),
                              )}
                            </strong>
                          </span>
                        </div>
                      )}

                      {/* Customer Name required for Sem Troco */}
                      {semTroco && amountPaid !== "" && parseFloat(amountPaid) >= totalValue && (
                        <div>
                          <label
                            htmlFor="chk-cust-name-troco"
                            className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1"
                          >
                            Nome do Cliente <span className="text-[#DC2626]">*</span>
                          </label>
                          <div className="relative rounded-xl shadow-xs">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                              <User className="h-4 w-4 text-neutral-400" />
                            </div>
                            <input
                              id="chk-cust-name-troco"
                              type="text"
                              required
                              placeholder="Ex: Manuel Langa"
                              value={customerName}
                              onChange={(e) => setCustomerName(e.target.value)}
                              className="block w-full pl-9 pr-3 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-xs"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex space-x-2">
                      <button
                        type="button"
                        onClick={() => setStep("cart")}
                        className="flex-1 bg-neutral-100 text-neutral-600 font-bold py-3.5 rounded-xl text-xs cursor-pointer"
                      >
                        Voltar
                      </button>
                      <button
                        type="submit"
                        id="checkout-submit-button"
                        disabled={isSubmitting}
                        className={`flex-[2] py-3.5 rounded-xl font-bold text-xs shadow-md transition-all flex items-center justify-center space-x-1.5 ${
                          isSubmitting
                            ? "bg-[#F97316]/70 text-white cursor-not-allowed shadow-none"
                            : "bg-[#F97316] text-white hover:bg-[#F97316]/95 shadow-[#F97316]/20 cursor-pointer active:scale-95"
                        }`}
                      >
                        {isSubmitting ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Finalizando...</span>
                          </>
                        ) : (
                          <>
                            <Check className="w-4 h-4 stroke-[3]" />
                            <span>Finalizar Venda</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </motion.div>

        {/* REVERSE CALCULATION POPUP/DIALOG */}
        <AnimatePresence>
          {calcItem && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[60]"
            >
              <div className="absolute inset-0" onClick={() => setCalcItem(null)}></div>
              <motion.div
                initial={{ scale: 0.95 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0.95 }}
                className="bg-white rounded-3xl p-6 w-full max-w-sm relative z-10 shadow-2xl border border-neutral-100 text-left"
                id="reverse-calculator-modal"
              >
                <h3 className="text-sm font-bold text-neutral-800 mb-1 flex items-center space-x-1.5">
                  <Calculator className="w-5 h-5 text-[#F97316]" />
                  <span>Cálculo Inverso</span>
                </h3>
                <p className="text-[11px] text-neutral-400 leading-normal mb-4">
                  Introduza o valor que o cliente quer gastar em{" "}
                  <strong className="text-neutral-700">{calcItem.name}</strong>. O sistema calcula a
                  quantidade exata com base no preço de{" "}
                  <strong className="text-neutral-700 font-mono">
                    {formatCurrencyWithSymbol(calcItem.sellingPrice, user?.country)}/{calcItem.unit}
                  </strong>
                  .
                </p>

                <form onSubmit={handleApplyReverseCalculation} className="space-y-4">
                  <div>
                    <label
                      htmlFor="rev-value"
                      className="block text-xs font-bold text-neutral-400 uppercase tracking-wider mb-1"
                    >
                      Valor Desejado ({getCurrencyLabel(user?.country)})
                    </label>
                    <input
                      id="rev-value"
                      type="number"
                      step="any"
                      required
                      min="0.1"
                      inputMode="decimal"
                      placeholder="Ex: 150.00"
                      value={calcTargetValue}
                      onChange={(e) => setCalcTargetValue(e.target.value)}
                      className="block w-full px-4 py-3 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-bold font-mono"
                    />
                  </div>

                  {calcTargetValue && !isNaN(parseFloat(calcTargetValue)) && (
                    <div className="bg-[#D9C19E]/10 p-3 rounded-xl border border-[#D9C19E]/20 text-xs font-bold text-neutral-700 flex justify-between items-center">
                      <span>Quantidade calculada:</span>
                      <span className="text-[#F97316] font-mono">
                        {formatQty(
                          parseFloat(calcTargetValue) / calcItem.sellingPrice,
                          user?.country,
                        )}{" "}
                        {calcItem.unit}
                      </span>
                    </div>
                  )}

                  <div className="flex space-x-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setCalcItem(null)}
                      className="flex-1 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 font-bold py-3 rounded-xl transition-all text-xs cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      id="apply-reverse-calc-btn"
                      className="flex-1 bg-[#F97316] text-white font-bold py-3 rounded-xl transition-all text-xs cursor-pointer shadow-sm shadow-[#F97316]/25"
                    >
                      Confirmar & Adicionar
                    </button>
                  </div>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Barcode Scanner Modal */}
        <BarcodeScannerModal
          isOpen={isScannerOpen}
          onClose={() => setIsScannerOpen(false)}
          onScan={handleBarcodeScan}
          title="Escaneie o Código do Produto"
        />
      </div>
    </PortalModal>
  );
}
