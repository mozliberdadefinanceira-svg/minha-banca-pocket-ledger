import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { X, Barcode, Camera, Minus, Plus, Trash2, Check, Zap } from "lucide-react";
import PortalModal from "./PortalModal";
import BarcodeScannerModal from "./BarcodeScannerModal";
import { db, useLiveQuery } from "../db/db";
import { useActiveBanca } from "../hooks/useActiveBanca";
import { formatCurrencyWithSymbol, roundAmount } from "../services/localeService";
import { executeCompleteSaleAtomic } from "../services/financialService";
import { validateAccountOperation } from "../services/accessControl";
import { triggerProcessing } from "../lib/processing";
import { triggerCloudSyncImmediate } from "../firebase";
import { checkLilasOperationRequirements, LILAS_WARNING_MESSAGES } from "../services/lilasService";
import {
  addToCart,
  banknotesFor,
  cartTotal,
  computeChange,
  suggestedAmounts,
  type CartLine,
} from "../lib/pdv";

interface Props {
  user: any;
  isOpen: boolean;
  onClose: () => void;
  isSubscribed?: boolean;
  onViewPlans?: () => void;
}

export default function PdvRapidoModal({ user, isOpen, onClose, isSubscribed = true, onViewPlans }: Props) {
  const { activeBancaId, activeBanca, filterByBanca, operator, isOwner, effectivePermissions, ownerHasActivePlan } =
    useActiveBanca(user);
  const country = user?.country;
  const fmt = (v: number) => formatCurrencyWithSymbol(v, country);

  const rawProducts = useLiveQuery(
    () => (isOpen ? db.products.filter((p) => !p.deleted).toArray() : Promise.resolve([] as any[])),
    [isOpen],
    [] as any[],
  );
  const products = useMemo(() => filterByBanca(rawProducts || []), [rawProducts, filterByBanca]);
  const productsRef = useRef(products);
  productsRef.current = products;

  const [cart, setCart] = useState<CartLine[]>([]);
  const [received, setReceived] = useState<number>(0);
  const [code, setCode] = useState("");
  const [camera, setCamera] = useState(false);
  const [lastMsg, setLastMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setCart([]);
      setReceived(0);
      setCode("");
      setLastMsg(null);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  // Stable handler so the camera keeps running between reads.
  const handleCode = useCallback((raw: string) => {
    const c = raw.trim();
    if (!c) return;
    const p = productsRef.current.find(
      (x: any) => (x.barcode && String(x.barcode).trim() === c) || String(x.id) === c,
    ) as any;
    if (!p) {
      setLastMsg({ ok: false, text: `Código ${c} não encontrado no estoque` });
      return;
    }
    setCart((prev) => {
      const inCart = prev.find((l) => l.productId === p.id)?.quantity || 0;
      if (inCart + 1 > (p.quantity || 0)) {
        setLastMsg({ ok: false, text: `${p.name}: estoque insuficiente` });
        return prev;
      }
      setLastMsg({ ok: true, text: `+1 ${p.name}` });
      return addToCart(prev, {
        productId: p.id,
        name: p.name,
        unit: p.unit,
        sellingPrice: p.sellingPrice || 0,
        purchasePrice: p.purchasePrice || 0,
        stock: p.quantity || 0,
      });
    });
  }, []);

  const total = cartTotal(cart);
  const change = computeChange(total, received);
  const notes = banknotesFor(country);
  const suggestions = suggestedAmounts(total, country);

  const setQty = (id: number, q: number) =>
    setCart((prev) =>
      prev
        .map((l) => (l.productId === id ? { ...l, quantity: Math.min(l.stock, Math.max(0, q)) } : l))
        .filter((l) => l.quantity > 0),
    );

  const finish = async () => {
    if (!cart.length || busy) return;
    if (!effectivePermissions.canSell) return alert("Você não tem permissão para realizar vendas nesta banca.");
    const lilas = checkLilasOperationRequirements(user, "new_sale", isOwner, activeBancaId);
    if (!lilas.allowed) return triggerProcessing(lilas.warningMessage || LILAS_WARNING_MESSAGES.new_sale, 4000, "warning");
    if (received > 0 && change < 0) return alert(`Valor recebido insuficiente. Faltam ${fmt(-change)}.`);
    const count = await db.sales.where("bancaId").equals(activeBancaId).filter((s) => !s.deleted).count();
    const v = validateAccountOperation(user, "create_sale", count, isOwner, ownerHasActivePlan,
      activeBanca?.ownerCancellationReason || activeBanca?.lastCancellationReason);
    if (!v.allowed) {
      alert(v.message);
      if (isOwner) onViewPlans?.();
      return;
    }
    setBusy(true);
    try {
      const profit = roundAmount(cart.reduce((s, l) => s + l.quantity * (l.sellingPrice - l.purchasePrice), 0));
      await executeCompleteSaleAtomic({
        cart: cart.map((l) => ({
          productId: l.productId, name: l.name, quantity: l.quantity, unit: l.unit,
          purchasePrice: l.purchasePrice, sellingPrice: l.sellingPrice,
        })),
        totalValue: total,
        amountReceived: received > 0 ? received : total,
        proportionalProfit: profit,
        debtAmount: 0,
        changeDebt: 0,
        bancaId: activeBancaId,
        operator,
        userCountry: country,
        isFastSale: true,
        isSubscribed,
        user,
        ownerHasActivePlan,
        isOwner,
        ownerCancellationReason: activeBanca?.ownerCancellationReason || activeBanca?.lastCancellationReason,
      } as any);
      triggerProcessing(
        change > 0 ? `Venda concluída! Troco: ${fmt(change)}` : "Venda concluída!",
        2500,
        "success",
      );
      setTimeout(() => triggerCloudSyncImmediate().catch(() => {}), 20);
      // Ready for next customer
      setCart([]);
      setReceived(0);
      setLastMsg(null);
      inputRef.current?.focus();
    } catch (e: any) {
      alert(e?.message || "Erro ao processar venda.");
    } finally {
      setBusy(false);
    }
  };

  if (!isOpen) return null;

  return (
    <PortalModal>
      <div className="fixed inset-0 z-50 bg-black/60 flex items-stretch sm:items-center justify-center sm:p-4">
        <div className="bg-white w-full sm:max-w-2xl sm:rounded-3xl flex flex-col max-h-full sm:max-h-[92vh] overflow-hidden shadow-2xl">
          <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-100">
            <h2 className="font-black text-neutral-900 flex items-center gap-2">
              <Zap className="w-5 h-5 text-[#F97316]" /> PDV Rápido
            </h2>
            <button onClick={onClose} className="p-2 rounded-xl hover:bg-neutral-100" aria-label="Fechar PDV">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* Continuous barcode input: USB/Bluetooth scanners type + Enter */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCode(code);
                setCode("");
              }}
              className="flex gap-2"
            >
              <div className="flex-1 relative">
                <Barcode className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
                <input
                  ref={inputRef}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Passe o leitor ou digite o código"
                  aria-label="Código de barras"
                  className="w-full pl-9 pr-3 py-3 border-2 border-orange-200 rounded-xl font-mono text-sm focus:border-[#F97316] outline-none"
                  inputMode="numeric"
                  autoComplete="off"
                />
              </div>
              <button
                type="button"
                onClick={() => setCamera(true)}
                className="px-3 rounded-xl bg-neutral-900 text-white flex items-center gap-1 text-xs font-bold"
              >
                <Camera className="w-4 h-4" /> Câmara
              </button>
            </form>
            {lastMsg && (
              <p className={`text-xs font-bold ${lastMsg.ok ? "text-emerald-600" : "text-red-600"}`}>{lastMsg.text}</p>
            )}

            {/* Cart */}
            <div className="border border-neutral-100 rounded-2xl divide-y divide-neutral-100">
              {cart.length === 0 ? (
                <p className="p-4 text-center text-xs text-neutral-400">
                  Leia os códigos de barras: cada leitura adiciona 1 unidade.
                </p>
              ) : (
                cart.map((l) => (
                  <div key={l.productId} className="flex items-center gap-2 p-2.5">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold truncate">{l.name}</p>
                      <p className="text-[11px] text-neutral-500 font-mono">{fmt(l.sellingPrice)}</p>
                    </div>
                    <button onClick={() => setQty(l.productId, l.quantity - 1)} className="p-1.5 rounded-lg bg-neutral-100" aria-label="Menos">
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-8 text-center text-sm font-black">{l.quantity}</span>
                    <button onClick={() => setQty(l.productId, l.quantity + 1)} className="p-1.5 rounded-lg bg-neutral-100" aria-label="Mais">
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-24 text-right text-xs font-black font-mono">{fmt(l.quantity * l.sellingPrice)}</span>
                    <button onClick={() => setQty(l.productId, 0)} className="p-1.5 text-red-500" aria-label="Remover">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Cash received */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase text-neutral-500">Valor recebido</span>
                <button onClick={() => setReceived(0)} className="text-[11px] font-bold text-neutral-400">Limpar</button>
              </div>
              <input
                type="number"
                step="any"
                value={received || ""}
                onChange={(e) => setReceived(parseFloat(e.target.value) || 0)}
                placeholder={fmt(total)}
                className="w-full py-2.5 px-3 border border-neutral-200 rounded-xl font-mono font-bold text-right"
                aria-label="Valor recebido"
              />
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                {notes.map((n) => (
                  <button
                    key={n}
                    onClick={() => setReceived((r) => roundAmount(r + n))}
                    className="py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-black active:scale-95"
                  >
                    +{fmt(n)}
                  </button>
                ))}
              </div>
              {suggestions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      onClick={() => setReceived(s)}
                      className="px-3 py-1.5 rounded-full bg-neutral-100 text-xs font-bold"
                    >
                      {s === total ? "Valor exato" : fmt(s)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Totals + highlighted change */}
          <div className="border-t border-neutral-100 p-4 space-y-3 bg-neutral-50">
            <div className="flex justify-between text-sm">
              <span className="font-bold text-neutral-600">Total</span>
              <span className="font-black font-mono">{fmt(total)}</span>
            </div>
            <div
              className={`rounded-2xl p-4 text-center ${
                received > 0 && change < 0 ? "bg-red-600 text-white" : "bg-emerald-600 text-white"
              }`}
            >
              <p className="text-[11px] font-black uppercase tracking-widest opacity-90">
                {received > 0 && change < 0 ? "Falta receber" : "Troco a entregar"}
              </p>
              <p className="text-4xl font-black font-mono">{fmt(received > 0 ? Math.abs(change) : 0)}</p>
            </div>
            <button
              disabled={!cart.length || busy}
              onClick={finish}
              className="w-full py-3.5 rounded-xl bg-[#F97316] text-white font-black flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Check className="w-5 h-5" /> {busy ? "A processar..." : "Concluir venda"}
            </button>
          </div>
        </div>
      </div>
      <BarcodeScannerModal
        isOpen={camera}
        continuous
        onClose={() => {
          setCamera(false);
          inputRef.current?.focus();
        }}
        onScan={handleCode}
        title="Leitura contínua — PDV"
      />
    </PortalModal>
  );
}
