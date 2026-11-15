import { useState, useMemo } from "react";
import { db, useLiveQuery } from "../db/db";
import { ShoppingCart, CheckSquare, Square, X, ArrowRight } from "lucide-react";
import { formatCurrencyWithSymbol } from "../services/localeService";
import FastSaleModal from "./FastSaleModal";
import NewSaleModal from "./NewSaleModal";
import PdvRapidoModal from "./PdvRapidoModal";
import { Zap } from "lucide-react";
import { useActiveBanca } from "../hooks/useActiveBanca";
import { checkPlanHasActiveSubscription } from "../services/accessControl";

interface QuickSaleProps {
  user: any;
  isSubscribed?: boolean;
  onViewPlans?: () => void;
}

export default function QuickSale({ user, isSubscribed = true, onViewPlans }: QuickSaleProps) {
  const { filterByBanca, isOwner, isBancaSubscribed, currentMembership, ownerHasActivePlan } =
    useActiveBanca(user);
  const ownerActive = checkPlanHasActiveSubscription(user, ownerHasActivePlan, isOwner);
  const effectiveQuickSubscribed = isOwner
    ? ownerActive
    : isBancaSubscribed ||
      isSubscribed ||
      (currentMembership?.status === "active" && ownerHasActivePlan !== false);

  // Use undefined as default to distinguish initial loading from empty database
  const rawProducts = useLiveQuery(
    () => db.products.filter((p) => !p.deleted).toArray(),
    [],
    undefined,
  );
  const rawSales = useLiveQuery(() => db.sales.filter((s) => !s.deleted).toArray(), [], undefined);

  const products = useMemo(
    () => (rawProducts ? filterByBanca(rawProducts) : undefined),
    [rawProducts, filterByBanca],
  );
  const sales = useMemo(
    () => (rawSales ? filterByBanca(rawSales) : undefined),
    [rawSales, filterByBanca],
  );

  const [isFastModalOpen, setIsFastModalOpen] = useState(false);
  const [fastProduct, setFastProduct] = useState<any>(null);

  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>([]);
  const [isMultiCartOpen, setIsMultiCartOpen] = useState(false);
  const [isPdvOpen, setIsPdvOpen] = useState(false);

  const isLoading = products === undefined || sales === undefined;

  const quickProducts = useMemo(() => {
    if (!products || !products.length) return [];

    // Most sold logic
    const soldCounts: Record<number, number> = {};
    (sales || []).forEach((s) => {
      s.items?.forEach((i) => {
        soldCounts[i.productId] = (soldCounts[i.productId] || 0) + i.quantity;
      });
    });

    const withCount = products.map((p) => ({
      ...p,
      soldCount: soldCounts[p.id!] || 0,
    }));

    // Favorites first, then most sold
    withCount.sort((a, b) => {
      if (a.favorite && !b.favorite) return -1;
      if (!a.favorite && b.favorite) return 1;
      return b.soldCount - a.soldCount;
    });

    return withCount.slice(0, 8);
  }, [products, sales]);

  const selectedProductsList = useMemo(() => {
    if (!products) return [];
    return products.filter((p) => selectedProductIds.includes(p.id!));
  }, [products, selectedProductIds]);

  const toggleSelectProduct = (productId: number) => {
    if (selectedProductIds.includes(productId)) {
      setSelectedProductIds(selectedProductIds.filter((id) => id !== productId));
    } else {
      setSelectedProductIds([...selectedProductIds, productId]);
    }
  };

  return (
    <div className="mb-6 space-y-3 relative" id="quick-sale-widget">
      {/* Header with Mode Toggle */}
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-1.5">
          <ShoppingCart className="w-4 h-4 text-[#F97316]" />
          <span>Venda Rápida & Favoritos</span>
        </h3>

        <div className="flex items-center gap-2">
        <button
          onClick={() => setIsPdvOpen(true)}
          className="px-3 py-1.5 rounded-xl text-xs font-black bg-neutral-900 text-white flex items-center gap-1 active:scale-95"
        >
          <Zap className="w-3.5 h-3.5" />
          <span>PDV Rápido</span>
        </button>
        {!isLoading && quickProducts.length > 0 && (
          <button
            onClick={() => {
              setIsMultiSelectMode(!isMultiSelectMode);
              setSelectedProductIds([]);
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer border active:scale-95 ${
              isMultiSelectMode
                ? "bg-[#F97316] text-white border-[#F97316] shadow-xs"
                : "bg-orange-50/90 hover:bg-orange-100 text-[#F97316] border-orange-200/90 shadow-2xs"
            }`}
          >
            {isMultiSelectMode ? (
              <CheckSquare className="w-3.5 h-3.5" />
            ) : (
              <Square className="w-3.5 h-3.5" />
            )}
            <span>{isMultiSelectMode ? "Modo Múltiplo Ativo" : "Seleção Múltipla"}</span>
          </button>
        )}
        </div>
      </div>

      {/* Loading Skeleton State */}
      {isLoading ? (
        <div className="grid grid-cols-2 min-[380px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-8 gap-2.5 sm:gap-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="h-14 bg-neutral-100/80 rounded-xl animate-pulse border border-neutral-200/60"
            />
          ))}
        </div>
      ) : quickProducts.length === 0 ? (
        /* Empty State Card (Guarantees layout frame persistence) */
        <div className="bg-white border border-dashed border-neutral-200 rounded-xl p-4 text-center">
          <p className="text-xs font-bold text-neutral-700">
            Nenhum artigo disponível para venda rápida.
          </p>
          <p className="text-[11px] text-neutral-400 mt-1">
            Cadastre produtos no estoque e marque favoritos para acesso direto aqui.
          </p>
        </div>
      ) : (
        /* Grid of Products (Responsive & Touch-Friendly) */
        <div className="grid grid-cols-2 min-[380px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-8 gap-2.5 sm:gap-3">
          {quickProducts.map((p) => {
            const isSelected = selectedProductIds.includes(p.id!);
            const isOutOfStock = p.quantity <= 0;

            return (
              <button
                key={p.id}
                onClick={() => {
                  if (isMultiSelectMode) {
                    toggleSelectProduct(p.id!);
                  } else {
                    setFastProduct(p);
                    setIsFastModalOpen(true);
                  }
                }}
                disabled={isOutOfStock && !isMultiSelectMode}
                className={`flex flex-col text-left border rounded-xl p-2.5 shadow-2xs transition-all relative cursor-pointer active:scale-95 min-h-[58px] justify-between ${
                  isSelected
                    ? "border-2 border-[#F97316] bg-orange-50/90 ring-2 ring-[#F97316]/25 shadow-xs"
                    : "bg-orange-50/35 border-orange-200/90 hover:border-[#F97316] hover:bg-orange-50/80 hover:shadow-xs"
                } ${isOutOfStock ? "opacity-50" : ""}`}
              >
                <div className="flex justify-between items-start w-full">
                  <span className="text-[11px] font-bold text-neutral-800 line-clamp-2 leading-tight pr-1">
                    {p.name}
                  </span>
                  {isMultiSelectMode && (
                    <div className="shrink-0 ml-1">
                      {isSelected ? (
                        <CheckSquare className="w-3.5 h-3.5 text-[#F97316]" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-neutral-300" />
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between w-full mt-1.5">
                  <span className="text-[11px] font-black text-emerald-600 font-mono">
                    {formatCurrencyWithSymbol(p.sellingPrice, user?.country)}
                  </span>
                  {isOutOfStock && (
                    <span className="text-[9px] font-bold text-red-500 uppercase tracking-wider">
                      Esgotado
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Floating Action Bar for Multi-Select */}
      {isMultiSelectMode && selectedProductIds.length > 0 && (
        <div className="sticky bottom-20 md:bottom-4 z-30 bg-neutral-900 text-white p-3.5 rounded-2xl shadow-xl flex items-center justify-between animate-fade-in border border-neutral-800">
          <div className="flex items-center space-x-2">
            <span className="w-6 h-6 rounded-full bg-[#F97316] text-white text-xs font-black flex items-center justify-center">
              {selectedProductIds.length}
            </span>
            <span className="text-xs font-bold">
              {selectedProductIds.length === 1
                ? "1 artigo selecionado"
                : `${selectedProductIds.length} artigos selecionados`}
            </span>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => setSelectedProductIds([])}
              className="p-1.5 text-neutral-400 hover:text-white rounded-lg hover:bg-neutral-800 cursor-pointer text-xs"
              title="Limpar seleção"
            >
              <X className="w-4 h-4" />
            </button>

            <button
              onClick={() => setIsMultiCartOpen(true)}
              className="bg-[#F97316] hover:bg-[#F97316]/90 text-white text-xs font-black px-4 py-2 rounded-xl shadow-md flex items-center space-x-1.5 cursor-pointer active:scale-95 transition-all"
            >
              <span>Abrir Carrinho ({selectedProductIds.length})</span>
              <ArrowRight className="w-4 h-4 stroke-[3]" />
            </button>
          </div>
        </div>
      )}

      {/* Fast Sale Single Product Modal */}
      {isFastModalOpen && fastProduct && (
        <FastSaleModal
          isSubscribed={effectiveQuickSubscribed}
          onViewPlans={onViewPlans}
          product={fastProduct}
          user={user}
          isOpen={isFastModalOpen}
          onClose={() => {
            setIsFastModalOpen(false);
            setFastProduct(null);
          }}
        />
      )}

      {isPdvOpen && (
        <PdvRapidoModal
          isOpen={true}
          onClose={() => setIsPdvOpen(false)}
          user={user}
          isSubscribed={effectiveQuickSubscribed}
          onViewPlans={onViewPlans}
        />
      )}

      {/* Multi Product Pre-filled Cart Modal */}
      {isMultiCartOpen && (
        <NewSaleModal
          isOpen={isMultiCartOpen}
          onClose={() => {
            setIsMultiCartOpen(false);
            setSelectedProductIds([]);
            setIsMultiSelectMode(false);
          }}
          user={user}
          initialProducts={selectedProductsList}
          isSubscribed={effectiveQuickSubscribed}
          onViewPlans={onViewPlans}
        />
      )}
    </div>
  );
}
