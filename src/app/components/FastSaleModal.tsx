import { useState, useEffect } from "react";
import { motion } from "motion/react";
import { X, ShoppingCart, Check, Tag, Plus, Minus } from "lucide-react";
import { usePrintStore } from "../lib/printService";
import { Product } from "../types";
import { formatCurrencyWithSymbol, roundAmount, formatQty } from "../services/localeService";
import { calculateUnitProfit } from "../services/calculationService";
import { triggerProcessing } from "../lib/processing";
import { triggerCloudSyncImmediate } from "../firebase";
import { db } from "../db/db";
import { executeCompleteSaleAtomic } from "../services/financialService";
import { validateAccountOperation } from "../services/accessControl";
import PortalModal from "./PortalModal";
import { useActiveBanca } from "../hooks/useActiveBanca";
import {
  checkLilasOperationRequirements,
  recordEligibleLilasOperationConcluded,
  formatLilas,
  LILAS_WARNING_MESSAGES,
} from "../services/lilasService";

interface FastSaleModalProps {
  isSubscribed?: boolean;
  onViewPlans?: () => void;
  product: Product;
  user: any;
  isOpen: boolean;
  onClose: () => void;
}

export default function FastSaleModal({
  product,
  user,
  isOpen,
  onClose,
  isSubscribed = true,
  onViewPlans,
}: FastSaleModalProps) {
  const {
    activeBancaId,
    activeBanca,
    effectivePermissions,
    operator,
    isOwner,
    isBancaSubscribed,
    currentMembership,
    ownerHasActivePlan,
  } = useActiveBanca(user);
  const unitPrice = product?.sellingPrice || 0;
  const purchasePrice = product?.purchasePrice || 0;

  // Primary states
  const [quantity, setQuantity] = useState<number>(1);
  const [totalValue, setTotalValue] = useState<number>(unitPrice);
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [showDiscount, setShowDiscount] = useState<boolean>(false);
  const [amountPaid, setAmountPaid] = useState<string>(unitPrice.toString());
  const [customerName, setCustomerName] = useState<string>("");

  // Track active input mode to avoid circular state update loops
  const [lastModified, setLastModified] = useState<"qty" | "total">("qty");

  // Initialize or reset when product/modal opens
  useEffect(() => {
    if (isOpen && product) {
      setQuantity(1);
      setTotalValue(unitPrice);
      setDiscountValue(0);
      setShowDiscount(false);
      setAmountPaid(unitPrice.toString());
      setCustomerName("");
      setLastModified("qty");
    }
  }, [isOpen, product, unitPrice]);

  if (!isOpen || !product) return null;

  // Handlers for Intelligent side-by-side inputs
  const handleQuantityChange = (newQty: number) => {
    const qty = Math.max(0, newQty);
    setQuantity(qty);
    setLastModified("qty");
    const computedTotal = roundAmount(Math.max(0, qty * unitPrice - discountValue));
    setTotalValue(computedTotal);
    setAmountPaid(computedTotal.toString());
  };

  const handleTotalValueChange = (newTotal: number) => {
    const tot = Math.max(0, newTotal);
    setTotalValue(tot);
    setLastModified("total");
    if (unitPrice > 0) {
      const computedQty = roundAmount((tot + discountValue) / unitPrice);
      setQuantity(computedQty);
    }
    setAmountPaid(tot.toString());
  };

  const handleDiscountChange = (newDiscount: number) => {
    const disc = Math.max(0, newDiscount);
    setDiscountValue(disc);
    if (lastModified === "qty") {
      const computedTotal = roundAmount(Math.max(0, quantity * unitPrice - disc));
      setTotalValue(computedTotal);
      setAmountPaid(computedTotal.toString());
    } else {
      if (unitPrice > 0) {
        const computedQty = roundAmount((totalValue + disc) / unitPrice);
        setQuantity(computedQty);
      }
    }
  };

  // Financial calculations
  const rawSubtotal = roundAmount(quantity * unitPrice);
  const finalTotal = roundAmount(Math.max(0, totalValue));
  const rawProfit = roundAmount(quantity * calculateUnitProfit(unitPrice, purchasePrice));
  const finalProfit = roundAmount(Math.max(0, rawProfit - discountValue));

  const numAmountPaid = parseFloat(amountPaid) || finalTotal;
  const change = Math.max(0, roundAmount(numAmountPaid - finalTotal));

  const handleConfirmSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectivePermissions.canSell) {
      alert("Você não tem permissão para realizar vendas nesta banca.");
      return;
    }
    // Verificação de Lilas para funcionários convidados
    const lilasCheck = checkLilasOperationRequirements(user, "new_sale", isOwner, activeBancaId);
    if (!lilasCheck.allowed) {
      triggerProcessing(
        lilasCheck.warningMessage || LILAS_WARNING_MESSAGES.new_sale,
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
      if (isOwner) onViewPlans?.();
      return;
    }

    const existingSalesCount = await db.sales
      .where("bancaId")
      .equals(activeBancaId)
      .filter((s) => !s.deleted)
      .count();
    const saleValidation = validateAccountOperation(
      user,
      "create_sale",
      existingSalesCount,
      isOwner,
      ownerHasActivePlan,
      activeBanca?.ownerCancellationReason || activeBanca?.lastCancellationReason,
    );
    if (!saleValidation.allowed) {
      alert(saleValidation.message);
      if (isOwner && onViewPlans) onViewPlans();
      return;
    }

    if (quantity <= 0) {
      alert("Informe uma quantidade válida superior a zero.");
      return;
    }
    if (quantity > product.quantity) {
      alert(
        `Quantidade em estoque insuficiente. Disponível: ${formatQty(product.quantity, user?.country)} ${product.unit}`,
      );
      return;
    }

    try {
      const effectiveSellingPrice = quantity > 0 ? roundAmount(finalTotal / quantity) : unitPrice;
      const saleItemsList = [
        {
          productId: product.id!,
          name: product.name,
          quantity,
          unit: product.unit,
          purchasePrice,
          sellingPrice: effectiveSellingPrice,
        },
      ];

      const { saleId } = await executeCompleteSaleAtomic({
        cart: saleItemsList,
        totalValue: finalTotal,
        amountReceived: numAmountPaid,
        proportionalProfit: finalProfit,
        debtAmount: 0,
        changeDebt: 0,
        discount: discountValue > 0 ? discountValue : undefined,
        customerName: customerName.trim() || undefined,
        bancaId: activeBancaId,
        operator,
        userCountry: user?.country,
        isFastSale: true,
        isSubscribed,
        user,
        ownerHasActivePlan,
        isOwner,
        ownerCancellationReason:
          activeBanca?.ownerCancellationReason || activeBanca?.lastCancellationReason,
      });

      // Contagem e consumo automático de Lilas para funcionários convidados (ciclo de 5)
      if (!isOwner && user?.firebaseUid) {
        recordEligibleLilasOperationConcluded({
          userUid: user.firebaseUid,
          operation: "new_sale",
          operationId: `sale_${saleId}`,
          isOwner: false,
          bancaId: activeBancaId,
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
            items: [
              {
                productId: product.id!,
                name: product.name,
                quantity,
                unit: product.unit,
                purchasePrice,
                sellingPrice: effectiveSellingPrice,
                subtotal: finalTotal,
              },
            ],
            customerName: customerName.trim(),
            totalValue: finalTotal,
            amountPaid: finalTotal,
            amountOwed: 0,
            trocoOwed: 0,
            discount: discountValue > 0 ? discountValue : 0,
          },
          operator: user?.fullName,
        },
      };

      triggerProcessing("Venda rápida concluída com sucesso!", 1500, "success");
      onClose();
      usePrintStore.getState().openPrintModal(saleDoc);
      setTimeout(() => {
        triggerCloudSyncImmediate().catch(() => {});
      }, 20);
    } catch (err: any) {
      console.error("Error executing quick sale:", err);
      alert(err?.message || "Erro ao processar venda rápida.");
    }
  };

  if (!isOpen) return null;

  return (
    <PortalModal>
      <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 md:p-6 z-50 overflow-y-auto animate-fade-in">
        <div className="absolute inset-0" onClick={onClose} />
        <motion.div
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.95, opacity: 0 }}
          className="bg-white rounded-3xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] w-full max-w-sm md:max-w-lg max-h-[90dvh] flex flex-col relative z-10 shadow-2xl border border-neutral-100 my-auto overflow-y-auto"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-neutral-100 pb-2.5">
            <div className="flex items-center space-x-2">
              <div className="p-2 bg-orange-50 text-[#F97316] rounded-xl">
                <ShoppingCart className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-xs font-black text-neutral-800 uppercase tracking-wider">
                  Venda Rápida
                </h3>
                <p className="text-[10px] text-neutral-400 font-bold">{product.name}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-600 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Product Stock & Unit Price Banner */}
          <div className="bg-neutral-50 p-2.5 rounded-2xl border border-neutral-100 flex items-center justify-between text-xs">
            <div>
              <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide block">
                Estoque Disponível
              </span>
              <span className="font-bold text-neutral-700">
                {formatQty(product.quantity, user?.country)} {product.unit}
              </span>
            </div>
            <div className="text-right">
              <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wide block">
                Preço Unitário
              </span>
              <span className="font-mono font-black text-emerald-600">
                {formatCurrencyWithSymbol(unitPrice, user?.country)}
              </span>
            </div>
          </div>

          {/* SIDE-BY-SIDE FIELDS: Quantidade & Valor */}
          <form onSubmit={handleConfirmSale} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              {/* Campo 1: Quantidade */}
              <div className="space-y-1">
                <label className="block text-[10px] font-bold text-neutral-500 uppercase tracking-wider">
                  Quantidade
                </label>
                <div className="flex items-center space-x-1">
                  <button
                    type="button"
                    onClick={() => handleQuantityChange(roundAmount(quantity - 1))}
                    className="w-8 h-9 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-black rounded-xl flex items-center justify-center cursor-pointer active:scale-95 transition-all shrink-0"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    max={product.quantity}
                    value={quantity || ""}
                    onChange={(e) => handleQuantityChange(parseFloat(e.target.value) || 0)}
                    className="w-full text-center py-2 px-1 border border-neutral-200 rounded-xl text-xs font-black font-mono focus:ring-2 focus:ring-[#F97316] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleQuantityChange(roundAmount(quantity + 1))}
                    className="w-8 h-9 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-black rounded-xl flex items-center justify-center cursor-pointer active:scale-95 transition-all shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Campo 2: Valor Total */}
              <div className="space-y-1">
                <label className="block text-[10px] font-bold text-neutral-500 uppercase tracking-wider">
                  Valor Total
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={totalValue || ""}
                    onChange={(e) => handleTotalValueChange(parseFloat(e.target.value) || 0)}
                    className="w-full py-2 px-3 border border-neutral-200 rounded-xl text-xs font-black font-mono focus:ring-2 focus:ring-[#F97316] outline-none text-right text-emerald-600 bg-emerald-50/20"
                  />
                </div>
              </div>
            </div>

            {/* Quick Step Buttons for Quantity */}
            <div className="flex gap-1 overflow-x-auto pb-0.5">
              {[0.5, 1, 2, 5].map((stepVal) => (
                <button
                  key={stepVal}
                  type="button"
                  onClick={() => handleQuantityChange(stepVal)}
                  className={`px-2 py-0.5 text-[9px] font-bold rounded-lg border transition-all cursor-pointer ${
                    quantity === stepVal
                      ? "bg-[#F97316] text-white border-[#F97316]"
                      : "bg-white text-neutral-600 border-neutral-200 hover:bg-neutral-50"
                  }`}
                >
                  {stepVal} {product.unit}
                </button>
              ))}
            </div>

            {/* Desconto Toggle & Controls */}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowDiscount(!showDiscount)}
                className="flex items-center space-x-1.5 text-[11px] font-bold text-[#F97316] hover:underline cursor-pointer"
              >
                <Tag className="w-3.5 h-3.5" />
                <span>{showDiscount ? "Ocultar Desconto" : "+ Adicionar Desconto"}</span>
              </button>

              {showDiscount && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  className="mt-2 p-2.5 bg-orange-50/60 border border-orange-100 rounded-2xl space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-neutral-600 uppercase">
                      Valor do Desconto:
                    </span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={discountValue || ""}
                      onChange={(e) => handleDiscountChange(parseFloat(e.target.value) || 0)}
                      placeholder="0"
                      className="w-24 px-2 py-1 border border-neutral-200 bg-white rounded-lg text-xs font-bold font-mono focus:ring-2 focus:ring-[#F97316] outline-none text-right"
                    />
                  </div>

                  <div className="space-y-1 pt-1 border-t border-orange-100/80 text-[10px]">
                    <div className="flex justify-between text-neutral-500">
                      <span>Preço Original:</span>
                      <span className="font-mono">
                        {formatCurrencyWithSymbol(rawSubtotal, user?.country)}
                      </span>
                    </div>
                    <div className="flex justify-between text-neutral-800 font-bold">
                      <span>Novo Preço (Com Desconto):</span>
                      <span className="font-mono text-[#F97316]">
                        {formatCurrencyWithSymbol(finalTotal, user?.country)}
                      </span>
                    </div>
                    {effectivePermissions.canViewPotentialProfit && (
                      <div className="flex justify-between text-emerald-700 font-bold">
                        <span>Lucro Previsto:</span>
                        <span className="font-mono">
                          {formatCurrencyWithSymbol(finalProfit, user?.country)}
                        </span>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </div>

            {/* Valor Recebido & Troco */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div>
                <label className="block text-[10px] font-bold text-neutral-500 uppercase tracking-wider mb-0.5">
                  Valor Recebido
                </label>
                <input
                  type="number"
                  step="any"
                  value={amountPaid}
                  onChange={(e) => setAmountPaid(e.target.value)}
                  placeholder={finalTotal.toString()}
                  className="w-full py-1.5 px-2.5 border border-neutral-200 rounded-xl text-xs font-bold font-mono focus:ring-2 focus:ring-[#F97316] outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-neutral-500 uppercase tracking-wider mb-0.5">
                  Troco a Entregar
                </label>
                <div className="py-1.5 px-2.5 bg-neutral-100 rounded-xl text-xs font-mono font-bold text-neutral-800 text-right">
                  {formatCurrencyWithSymbol(change, user?.country)}
                </div>
              </div>
            </div>

            {/* Nome do Cliente (Opcional) */}
            <div>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Nome do cliente (opcional)"
                className="w-full py-1.5 px-2.5 border border-neutral-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#F97316] outline-none"
              />
            </div>

            {/* Action Button: Concluir Venda */}
            <button
              type="submit"
              className="w-full bg-[#F97316] hover:bg-[#F97316]/90 text-white font-black py-3 px-4 rounded-xl shadow-md shadow-orange-100 transition-all cursor-pointer flex items-center justify-center space-x-2 text-xs active:scale-[0.98] mt-2"
            >
              <Check className="w-4 h-4 stroke-[3]" />
              <span>Concluir Venda</span>
            </button>
          </form>
        </motion.div>
      </div>
    </PortalModal>
  );
}
