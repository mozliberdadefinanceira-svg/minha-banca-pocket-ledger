import { useState, FormEvent, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Package,
  TrendingUp,
  Eye,
  Printer,
  EyeOff,
  Plus,
  Edit2,
  Trash2,
  PlusCircle,
  MinusCircle,
  X,
  AlertCircle,
  Search,
  Barcode,
  Star,
  History,
  PackageCheck,
  Info,
  HelpCircle,
  Calculator,
  CheckCircle2,
  ArrowRight,
  Scale,
  ShieldAlert,
} from "lucide-react";
import { db, useLiveQuery } from "../db/db";
import { Product, Sale, User, FinancialLog } from "../types";
import { triggerProcessing } from "../lib/processing";
import { usePrintStore } from "../lib/printService";
import { getEnabledUnits } from "../lib/units";
import { triggerCloudSyncImmediate } from "../firebase";
import {
  getLocaleConfig,
  formatCurrencyWithSymbol,
  roundAmount,
  formatQty,
  formatDecimalsInText,
} from "../services/localeService";
import { safeFormatDate, safeFormatTime } from "../lib/dateUtils";
import {
  calculateUnitCost,
  calculateUnitProfit,
  calculateProductStockInvestment,
  calculateProductPotentialProfit,
  calculateStockSummary,
  calculateReplenishedWeightedCost,
  calculateDecreasedStock,
  calculateLotSummary,
  auditAndRepairAllProducts,
} from "../services/calculationService";
import BarcodeScannerModal from "./BarcodeScannerModal";
import PortalModal from "./PortalModal";
import { useActiveBanca } from "../hooks/useActiveBanca";
import { validateAccountOperation } from "../services/accessControl";

export default function StockTab({
  user,
  isSubscribed = true,
  onViewPlans,
}: {
  user: User;
  isSubscribed?: boolean;
  onViewPlans?: () => void;
}) {
  const {
    activeBanca,
    operator,
    effectivePermissions,
    filterByBanca,
    isOwner,
    isBancaSubscribed,
    currentMembership,
    ownerHasActivePlan,
  } = useActiveBanca(user);
  const canManageStockInBanca = isOwner
    ? true
    : isBancaSubscribed ||
      isSubscribed ||
      (currentMembership?.status === "active" && ownerHasActivePlan !== false);

  const checkStockPlanAccess = (): boolean => {
    if (!canManageStockInBanca) {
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
  const [hideValues, setHideValues] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);

  const localeConfig = getLocaleConfig(user?.country);

  // Helper to format currency consistently
  const formatCurrencyValue = (val: number): string => {
    return formatCurrencyWithSymbol(val, user?.country);
  };

  // Specific action modals
  const [replenishProduct, setReplenishProduct] = useState<Product | null>(null);
  const [replenishQty, setReplenishQty] = useState("");
  const [replenishValue, setReplenishValue] = useState("");

  const [decreaseProduct, setDecreaseProduct] = useState<Product | null>(null);
  const [decreaseQty, setDecreaseQty] = useState("");
  const [decreaseReason, setDecreaseReason] = useState("");

  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [deleteProduct, setDeleteProduct] = useState<Product | null>(null);

  // Calculator modal state (Remaining Stock Calculator)
  const [showCalculator, setShowCalculator] = useState(false);
  const [calcName, setCalcName] = useState("");
  const [calcInvest, setCalcInvest] = useState("");
  const [calcBought, setCalcBought] = useState("");
  const [calcRemaining, setCalcRemaining] = useState("");

  // Purchase Evaluator modal state (Avaliar Compra de Estoque)
  const [showPurchaseEvaluator, setShowPurchaseEvaluator] = useState(false);
  const [evalProductName, setEvalProductName] = useState("");
  const [evalTotalCost, setEvalTotalCost] = useState("");
  const [evalQuantity, setEvalQuantity] = useState("");
  const [evalUnit, setEvalUnit] = useState("unidade");
  const [evalExpense, setEvalExpense] = useState("");
  const [evalSellingPrice, setEvalSellingPrice] = useState("");

  // Form states for New / Edit Product
  const [pName, setPName] = useState("");
  const [pQty, setPQty] = useState("");
  const [pUnit, setPUnit] = useState("unidade");
  const [pCost, setPCost] = useState("");
  const [pExpense, setPExpense] = useState("");
  const [pPrice, setPPrice] = useState("");
  const [pMinStock, setPMinStock] = useState("5");
  const [pBarcode, setPBarcode] = useState("");

  // Contextual field help state
  const [activeHelpField, setActiveHelpField] = useState<string | null>(null);

  const FIELD_HELP_DATA: Record<
    string,
    { title: string; purpose: string; instruction: string; systemUse?: string; example?: string }
  > = {
    name: {
      title: "Nome do Produto",
      purpose:
        "Identificar o artigo no estoque físico, nas vendas rápidas, recibos e relatórios da banca.",
      instruction: "Digite o nome claro do produto com marca, tamanho ou especificação.",
      systemUse:
        "Permite pesquisar, selecionar no caixa, gerar comprovantes e controlar o histórico de saídas.",
      example: "Ex: Sal Nacional 1kg, Arroz 25kg, Refrigerante 330ml.",
    },
    qty: {
      title: "Quantidade Comprada",
      purpose:
        "Registar o volume total de unidades ou peso físico adquirido neste lote de compras.",
      instruction: "Informe a quantidade total que comprou para dar entrada no estoque.",
      systemUse:
        "Adiciona ao estoque disponível e serve de divisor para calcular o custo unitário e lucro real.",
      example: "Ex: 20 (se comprou 20 unidades ou 20 kg).",
    },
    unit: {
      title: "Unidade de Medida",
      purpose: "Definir como o produto é fracionado, vendido e quantificado ao cliente.",
      instruction: "Selecione a unidade correspondente (unidade, kg, litro, pacote, caixa, etc.).",
      systemUse:
        "Exibe a unidade correta nos recibos e permite quantidades decimais para produtos vendidos a granel.",
      example: "Ex: 'kg' para produtos por peso ou 'unidade' para itens embalados.",
    },
    cost: {
      title: "Investimento Total",
      purpose:
        "Registar o valor total em dinheiro que você gastou para comprar TODO o lote de produtos.",
      instruction:
        "Informe o valor total pago por todas as quantidades juntas (NÃO o valor de apenas uma unidade).",
      systemUse:
        "O sistema divide o investimento pela quantidade para apurar o custo real médio e a margem líquida.",
      example: "Ex: Se comprou 20 unidades e pagou 600 MT no total da compra, digite 600.",
    },
    expense: {
      title: "Despesas Adicionais",
      purpose:
        "Incluir custos operacionais extras ocorridos para trazer o produto até a banca (transporte, entrega, carregamento).",
      instruction:
        "Informe o valor total gasto em despesas desta compra (deixe em branco ou 0 se não houver).",
      systemUse:
        "Soma ao investimento total do lote, compondo o custo unitário real e descontando do lucro final.",
      example: "Ex: 100 MT pagos ao transporte/chapa para trazer o lote até a banca.",
    },
    price: {
      title: "Preço de Venda Unitário",
      purpose: "Definir o valor cobrado ao cliente por cada unidade ou kg vendido na banca.",
      instruction: "Informe o preço unitário que o cliente pagará ao comprar 1 unidade ou 1 kg.",
      systemUse:
        "Utilizado no ponto de venda (PDV) para cobrar o cliente e calcular o lucro esperado por item.",
      example: "Ex: 60 MT por unidade.",
    },
    barcode: {
      title: "Código de Barras",
      purpose:
        "Possibilitar a leitura e venda instantânea do produto apontando a câmara do celular.",
      instruction:
        "Digite o código numérico da embalagem ou clique no ícone da câmara para ler automaticamente.",
      systemUse: "Localiza o produto no caixa em menos de 1 segundo sem precisar digitar o nome.",
      example: "Ex: 7891234567890 (opcional).",
    },
    minStock: {
      title: "Estoque Mínimo",
      purpose:
        "Definir a margem de segurança para alertar que o produto está acabando antes que falte na banca.",
      instruction:
        "Informe o número mínimo de unidades restantes para disparar o aviso de reposição.",
      systemUse:
        "Quando o estoque físico atingir ou ficar abaixo desse número, o produto recebe alerta visual no painel.",
      example: "Ex: 5 (o sistema avisa quando restarem 5 ou menos itens).",
    },
  };

  const renderFieldHelp = (fieldKey: string) => {
    const info = FIELD_HELP_DATA[fieldKey];
    if (!info) return null;
    const isOpen = activeHelpField === fieldKey;

    return (
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setActiveHelpField(isOpen ? null : fieldKey);
        }}
        className={`ml-1.5 p-1 rounded-lg transition-all cursor-pointer inline-flex items-center ${
          isOpen
            ? "bg-[#F97316] text-white shadow-xs"
            : "text-neutral-400 hover:text-[#F97316] hover:bg-orange-50"
        }`}
        title={`Ajuda: ${info.title}`}
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
    );
  };

  const renderFieldHelpBox = (fieldKey: string) => {
    const info = FIELD_HELP_DATA[fieldKey];
    if (!info || activeHelpField !== fieldKey) return null;

    return (
      <motion.div
        initial={{ opacity: 0, y: -4, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -4, scale: 0.98 }}
        transition={{ duration: 0.15 }}
        className="w-full bg-neutral-900 text-white p-3.5 rounded-2xl shadow-lg border border-neutral-700/80 mb-2 overflow-hidden text-left"
      >
        <div className="flex items-center justify-between border-b border-neutral-800 pb-1.5 mb-2.5">
          <span className="font-black text-[#F97316] flex items-center space-x-1.5 text-xs tracking-tight uppercase">
            <Info className="w-3.5 h-3.5 text-[#F97316]" />
            <span>{info.title}</span>
          </span>
          <button
            type="button"
            onClick={() => setActiveHelpField(null)}
            className="text-neutral-400 hover:text-white p-1 rounded-lg hover:bg-neutral-800 cursor-pointer transition-colors"
            title="Fechar ajuda"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="space-y-1.5 text-[11px] leading-relaxed text-neutral-200">
          <p>
            <strong className="text-white font-bold">📌 Para que serve:</strong> {info.purpose}
          </p>
          <p>
            <strong className="text-white font-bold">📝 O que informar:</strong> {info.instruction}
          </p>
          {info.systemUse && (
            <p>
              <strong className="text-white font-bold">⚙️ Como o sistema utiliza:</strong>{" "}
              {info.systemUse}
            </p>
          )}
          {info.example && (
            <div className="bg-neutral-800/90 text-amber-300 p-2 rounded-xl border border-neutral-700/60 font-mono text-[10px] mt-1.5">
              💡 {info.example}
            </div>
          )}
        </div>
      </motion.div>
    );
  };

  // Dynamic Units State
  const [activeUnits, setActiveUnits] = useState(() => getEnabledUnits());

  useEffect(() => {
    const refreshUnits = () => {
      const enabled = getEnabledUnits();
      setActiveUnits(enabled);
      // Auto-select first enabled unit if current is not in the list
      if (enabled.length > 0 && !enabled.some((u) => u.id === pUnit)) {
        setPUnit(enabled[0].id);
      }
    };
    window.addEventListener("minha_banca_units_updated", refreshUnits);
    return () => window.removeEventListener("minha_banca_units_updated", refreshUnits);
  }, [pUnit]);

  // Self-healing: Audit and repair any products with lot-level purchasePrice errors
  useEffect(() => {
    auditAndRepairAllProducts(db).catch((err) => console.error("Audit products error:", err));
  }, []);

  // Fetch products, sales and history reactively
  const rawProducts = useLiveQuery(() => db.products.toArray(), [], [] as Product[]);
  const rawSales = useLiveQuery(() => db.sales.toArray(), [], [] as Sale[]);
  const rawHistoryLogs = useLiveQuery(() => db.history.toArray(), [], [] as FinancialLog[]);

  const products = useMemo(() => {
    const list = filterByBanca(rawProducts);
    const seenIds = new Set<string>();
    const seenDocIds = new Set<string>();
    const deduplicated: Product[] = [];
    for (const p of list) {
      if (!p) continue;
      const strId = String(p.id);
      const docId = p.docId ? String(p.docId) : undefined;
      if (seenIds.has(strId)) continue;
      if (docId && seenDocIds.has(docId)) continue;
      seenIds.add(strId);
      if (docId) seenDocIds.add(docId);
      deduplicated.push(p);
    }
    return deduplicated;
  }, [rawProducts, filterByBanca]);
  const sales = useMemo(() => filterByBanca(rawSales), [rawSales, filterByBanca]);
  const historyLogs = useMemo(() => filterByBanca(rawHistoryLogs), [rawHistoryLogs, filterByBanca]);
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);

  const handlePrintStock = () => {
    const stockDoc = {
      type: "relatorio_estoque",
      number: `EST${Date.now().toString().slice(-6)}`,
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
        products: filteredProducts,
        operator: user?.fullName,
      },
    };
    usePrintStore.getState().openPrintModal(stockDoc);
  };

  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<"all" | "low_stock" | "favorites" | string>("all");
  const [sortBy, setSortBy] = useState<"recent" | "oldest" | "first_created" | "last_created">(
    "recent",
  );

  // Barcode scan states
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<"search" | "add_form" | "edit_form">("search");

  const handleBarcodeScan = (barcode: string) => {
    if (scannerTarget === "search") {
      const exists = products.some((p) => p.barcode === barcode);
      if (exists) {
        setSearchQuery(barcode);
      } else {
        triggerProcessing("Produto não cadastrado.", 2500, "error");
      }
    } else if (scannerTarget === "add_form") {
      setPBarcode(barcode);
    } else if (scannerTarget === "edit_form") {
      setPBarcode(barcode);
    }
    setIsScannerOpen(false);
  };

  const handleToggleFavorite = async (product: Product) => {
    try {
      const nextFav = !product.favorite;
      await db.products.update(product.id!, {
        favorite: nextFav,
        updatedAt: Date.now(),
      });
      triggerProcessing(
        nextFav ? "Produto adicionado aos Favoritos." : "Produto removido dos Favoritos.",
        1500,
        "success",
      );
      triggerCloudSyncImmediate();
    } catch (err) {
      console.error("Error toggling favorite:", err);
    }
  };

  // Distinct units present in product list for filtering
  const availableUnits = useMemo(() => {
    const unitsSet = new Set<string>();
    products.forEach((p) => {
      if (p.unit && !p.deleted) unitsSet.add(p.unit.toLowerCase());
    });
    return Array.from(unitsSet);
  }, [products]);

  // Compute related sales metrics per product
  const getProductSalesStats = (productId: number) => {
    let totalQtySold = 0;
    let totalSalesVal = 0;
    sales.forEach((sale) => {
      const item = sale.items?.find((i) => i.productId === productId);
      if (item) {
        totalQtySold += Number(item.quantity) || 0;
        totalSalesVal += (Number(item.quantity) || 0) * (Number(item.sellingPrice) || 0);
      }
    });
    return { totalQtySold, totalSalesVal };
  };

  // Filter and sort products reactively
  const filteredProducts = useMemo(() => {
    let result = products.filter((p) => !p.deleted);

    // 1. Search Query filter
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      result = result.filter(
        (p) => p.name.toLowerCase().includes(q) || (p.barcode && p.barcode.includes(q)),
      );
    }

    // 2. Category / Status Filter
    if (filterType === "low_stock") {
      result = result.filter((p) => p.quantity <= (p.minStock !== undefined ? p.minStock : 5));
    } else if (filterType === "favorites") {
      result = result.filter((p) => p.favorite === true);
    } else if (filterType !== "all") {
      result = result.filter((p) => p.unit?.toLowerCase() === filterType.toLowerCase());
    }

    // 3. Sorting
    result.sort((a, b) => {
      if (sortBy === "recent") {
        const timeA = Number(a.id) || 0;
        const timeB = Number(b.id) || 0;
        return timeB - timeA;
      }
      if (sortBy === "oldest") {
        const timeA = Number(a.id) || 0;
        const timeB = Number(b.id) || 0;
        return timeA - timeB;
      }
      if (sortBy === "first_created") {
        const idA = Number(a.id) || 0;
        const idB = Number(b.id) || 0;
        return idA - idB;
      }
      if (sortBy === "last_created") {
        const idA = Number(a.id) || 0;
        const idB = Number(b.id) || 0;
        return idB - idA;
      }
      return 0;
    });

    return result;
  }, [products, searchQuery, filterType, sortBy]);

  // Calculate stats using centralized calculation service
  const stockSummary = useMemo(() => calculateStockSummary(products), [products]);
  const { totalProducts, totalPhysicalQuantity, totalStockCost, totalPotentialProfit } =
    stockSummary;

  // Helper to compute associated debt value for each product
  const getProductAssociatedDebt = (productId: number) => {
    let debtValue = 0;
    sales.forEach((sale) => {
      // If the sale is unpaid/partially paid and contains this product
      if (sale.amountOwed > 0 && sale.status !== "fully_paid") {
        const item = (sale.items || []).find((i) => i.productId === productId);
        if (item) {
          // Proportion of the sale value that is unpaid
          const unpaidRatio = sale.amountOwed / sale.totalValue;
          // Product cost portion in the unpaid ratio
          const itemTotalVal = item.quantity * item.sellingPrice;
          debtValue += itemTotalVal * unpaidRatio;
        }
      }
    });
    return debtValue;
  };

  // ACTIONS
  const handleCreateProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectivePermissions.canAddProduct) {
      alert("Você não tem permissão para cadastrar novos produtos nesta banca.");
      return;
    }
    if (!checkStockPlanAccess()) return;

    const currentProductsCount = rawProducts.filter(
      (p) => !p.deleted && p.bancaId === activeBanca.id,
    ).length;
    const prodValidation = validateAccountOperation(
      user,
      "create_product",
      currentProductsCount,
      isOwner,
      ownerHasActivePlan,
      activeBanca.ownerCancellationReason || activeBanca.lastCancellationReason,
    );
    if (!prodValidation.allowed) {
      triggerProcessing(prodValidation.message, 4500, "warning");
      if (isOwner && onViewPlans) onViewPlans();
      return;
    }

    if (!pName.trim() || !pQty || !pCost || !pPrice) return;

    const qty = parseFloat(pQty);
    const totalInvestment = parseFloat(pCost);
    const expense = pExpense.trim() !== "" ? parseFloat(pExpense) || 0 : 0;
    const unitCost = calculateUnitCost(totalInvestment, qty, expense);
    const sellPrice = parseFloat(pPrice);

    if (
      isNaN(qty) ||
      qty <= 0 ||
      isNaN(totalInvestment) ||
      totalInvestment < 0 ||
      isNaN(sellPrice) ||
      sellPrice < 0 ||
      isNaN(expense) ||
      expense < 0
    ) {
      alert(
        "Por favor, preencha valores válidos para quantidade, investimento, despesas e preço de venda.",
      );
      return;
    }

    const newProduct: Product = {
      name: pName.trim(),
      barcode: pBarcode.trim() || undefined,
      quantity: qty,
      unit: pUnit,
      purchasePrice: unitCost,
      sellingPrice: sellPrice,
      expense: expense > 0 ? expense : undefined,
      baseInvestment: totalInvestment,
      minStock: pMinStock ? parseFloat(pMinStock) : undefined,
      bancaId: activeBanca.id,
      operatorUid: operator.operatorUid,
      operatorName: operator.operatorName,
      operatorPhone: operator.operatorPhone,
      operatorRole: operator.operatorRole,
      updatedAt: Date.now(),
    };

    await db.products.add(newProduct);

    // Log the initial stock loading in financial logs
    await db.history.add({
      timestamp: new Date(),
      type: "ajuste",
      title: "Registo de Novo Produto",
      description: `Stock inicial de ${formatQty(qty, user?.country)} ${pUnit} de ${pName.trim()} (Investimento: ${formatCurrencyWithSymbol(totalInvestment, user?.country)}${expense > 0 ? ` + Despesas: ${formatCurrencyWithSymbol(expense, user?.country)}` : ""} | Custo Real: ${formatCurrencyWithSymbol(unitCost, user?.country)})`,
      amount: 0,
      balanceImpact: 0,
      profitImpact: 0,
      bancaId: activeBanca.id,
      operatorUid: operator.operatorUid,
      operatorName: operator.operatorName,
      operatorPhone: operator.operatorPhone,
      operatorRole: operator.operatorRole,
    });

    triggerProcessing("Produto cadastrado com sucesso.", 2000, "success");
    triggerCloudSyncImmediate();

    // Reset forms and close
    setPName("");
    setPQty("");
    setPUnit("unidade");
    setPCost("");
    setPExpense("");
    setPPrice("");
    setPMinStock("5");
    setPBarcode("");
    setActiveHelpField(null);
    setShowAddModal(false);
  };

  const handleEditProductSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectivePermissions.canEditProduct) {
      alert("Você não tem permissão para editar produtos nesta banca.");
      return;
    }
    if (!checkStockPlanAccess()) return;
    if (!editProduct || !pName.trim() || !pQty || !pCost || !pPrice) return;

    const qty = parseFloat(pQty);
    const totalInvestment = parseFloat(pCost);
    const expense = pExpense.trim() !== "" ? parseFloat(pExpense) || 0 : 0;
    const unitCost = calculateUnitCost(totalInvestment, qty, expense);
    const sellPrice = parseFloat(pPrice);
    const mStock = pMinStock ? parseFloat(pMinStock) : undefined;
    const cleanName = pName.trim();
    const cleanBarcode = pBarcode.trim() || undefined;

    if (
      isNaN(qty) ||
      qty < 0 ||
      isNaN(totalInvestment) ||
      totalInvestment < 0 ||
      isNaN(sellPrice) ||
      sellPrice < 0 ||
      isNaN(expense) ||
      expense < 0
    ) {
      alert(
        "Por favor, preencha valores válidos para quantidade, investimento, despesas e preço de venda.",
      );
      return;
    }

    const updates: Partial<Product> = {
      updatedAt: Date.now(),
      operatorUid: operator.operatorUid,
      operatorName: operator.operatorName,
      operatorRole: operator.operatorRole,
    };
    if (editProduct.name !== cleanName) updates.name = cleanName;
    if (editProduct.barcode !== cleanBarcode) updates.barcode = cleanBarcode;
    if (editProduct.quantity !== qty) updates.quantity = qty;
    if (editProduct.unit !== pUnit) updates.unit = pUnit;
    if (editProduct.purchasePrice !== unitCost) updates.purchasePrice = unitCost;
    if (editProduct.sellingPrice !== sellPrice) updates.sellingPrice = sellPrice;
    if (editProduct.expense !== (expense > 0 ? expense : undefined))
      updates.expense = expense > 0 ? expense : undefined;
    if (editProduct.baseInvestment !== totalInvestment) updates.baseInvestment = totalInvestment;
    if (editProduct.minStock !== mStock) updates.minStock = mStock;

    if (Object.keys(updates).length > 3) {
      await db.products.update(editProduct.id!, updates);
      triggerProcessing("Alterações guardadas com sucesso.", 2000, "success");
      triggerCloudSyncImmediate();
    } else {
      triggerProcessing("Nenhuma alteração detetada.", 1500, "info");
    }

    setEditProduct(null);
    setPName("");
    setPQty("");
    setPUnit("unidade");
    setPCost("");
    setPExpense("");
    setPPrice("");
    setPMinStock("5");
    setPBarcode("");
    setActiveHelpField(null);
  };

  const handleReplenishSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectivePermissions.canChangeStock && !effectivePermissions.canReplenishStock) {
      alert("Você não tem permissão para repor estoque nesta banca.");
      return;
    }
    if (!checkStockPlanAccess()) return;
    const qtyToAdd = parseFloat(replenishQty);
    if (!replenishProduct || isNaN(qtyToAdd) || qtyToAdd <= 0) return;

    const currentQty = replenishProduct.quantity;
    const currentUnitCost = replenishProduct.purchasePrice || 0;
    const valOfNewPurchase = replenishValue.trim() !== "" ? parseFloat(replenishValue) : null;

    const { newQty, newUnitCost } = calculateReplenishedWeightedCost(
      currentQty,
      currentUnitCost,
      qtyToAdd,
      valOfNewPurchase,
    );

    await db.products.update(replenishProduct.id!, {
      quantity: newQty,
      purchasePrice: newUnitCost,
      updatedAt: Date.now(),
      operatorUid: operator.operatorUid,
      operatorName: operator.operatorName,
      operatorRole: operator.operatorRole,
    });

    // Log the replenish action
    const descriptionText =
      valOfNewPurchase !== null
        ? `Adicionado +${formatQty(qtyToAdd, user?.country)} ${replenishProduct.unit} ao produto ${replenishProduct.name} (Compra: ${formatCurrencyWithSymbol(valOfNewPurchase, user?.country)} | Novo Custo Unitário: ${formatCurrencyWithSymbol(newUnitCost, user?.country)})`
        : `Adicionado +${formatQty(qtyToAdd, user?.country)} ${replenishProduct.unit} ao produto ${replenishProduct.name}`;

    await db.history.add({
      timestamp: new Date(),
      type: "reposicao_estoque",
      title: "Reposição de Estoque",
      description: descriptionText,
      amount: valOfNewPurchase || 0,
      balanceImpact: 0,
      profitImpact: 0,
      bancaId: activeBanca.id,
      operatorUid: operator.operatorUid,
      operatorName: operator.operatorName,
      operatorPhone: operator.operatorPhone,
      operatorRole: operator.operatorRole,
      replenishmentDetails: {
        productId: replenishProduct.id!,
        productName: replenishProduct.name,
        quantityAdded: qtyToAdd,
        unit: replenishProduct.unit,
        previousQuantity: currentQty,
        newQuantity: newQty,
      },
    });

    triggerProcessing("Produto atualizado com sucesso.", 2000, "success");
    triggerCloudSyncImmediate();

    setReplenishQty("");
    setReplenishValue("");
    setReplenishProduct(null);
  };

  const handleDecreaseSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectivePermissions.canChangeStock && !effectivePermissions.canAdjustStock) {
      alert("Você não tem permissão para abater estoque nesta banca.");
      return;
    }
    if (!checkStockPlanAccess()) return;
    const qtyToRemove = parseFloat(decreaseQty);
    if (!decreaseProduct || isNaN(qtyToRemove) || qtyToRemove <= 0) return;

    if (qtyToRemove > decreaseProduct.quantity) {
      alert(
        `A quantidade a diminuir (${qtyToRemove}) não pode ser superior ao estoque atual (${decreaseProduct.quantity} ${decreaseProduct.unit}).`,
      );
      return;
    }

    const currentQty = decreaseProduct.quantity;
    const currentUnitCost = decreaseProduct.purchasePrice || 0;
    const currentBaseInv =
      decreaseProduct.baseInvestment !== undefined && decreaseProduct.baseInvestment > 0
        ? decreaseProduct.baseInvestment
        : roundAmount(currentQty * currentUnitCost);
    const currentExp = decreaseProduct.expense || 0;

    const result = calculateDecreasedStock(
      currentQty,
      currentUnitCost,
      qtyToRemove,
      decreaseProduct.sellingPrice,
      currentBaseInv,
      currentExp,
    );

    await db.products.update(decreaseProduct.id!, {
      quantity: result.newQty,
      baseInvestment: result.newBaseInvestment,
      expense: result.newExpense > 0 ? result.newExpense : undefined,
      purchasePrice: result.newUnitCost,
      updatedAt: Date.now(),
      operatorUid: operator.operatorUid,
      operatorName: operator.operatorName,
      operatorRole: operator.operatorRole,
    });

    // Log the stock decrease
    const reasonText = decreaseReason.trim() ? ` (Motivo: ${decreaseReason.trim()})` : "";
    const descriptionText = `Redução de ${formatQty(qtyToRemove, user?.country)} ${decreaseProduct.unit} de ${decreaseProduct.name} (Investimento deduzido: ${formatCurrencyWithSymbol(result.deductedInvestment, user?.country)}${result.deductedExpense > 0 ? ` + Despesas deduzidas: ${formatCurrencyWithSymbol(result.deductedExpense, user?.country)}` : ""} | Estoque restante: ${formatQty(result.newQty, user?.country)} ${decreaseProduct.unit})${reasonText}`;

    await db.history.add({
      timestamp: new Date(),
      type: "ajuste",
      title: "Redução de Estoque",
      description: descriptionText,
      amount: 0,
      balanceImpact: 0,
      profitImpact: 0,
      bancaId: activeBanca.id,
      operatorUid: operator.operatorUid,
      operatorName: operator.operatorName,
      operatorPhone: operator.operatorPhone,
      operatorRole: operator.operatorRole,
    });

    triggerProcessing("Estoque reduzido com sucesso.", 2000, "success");
    triggerCloudSyncImmediate();

    setDecreaseQty("");
    setDecreaseReason("");
    setDecreaseProduct(null);
  };

  const handleDeleteConfirm = async () => {
    if (!effectivePermissions.canDeleteProduct) {
      alert("Você não tem permissão para eliminar produtos desta banca.");
      return;
    }
    if (!checkStockPlanAccess()) return;
    if (!deleteProduct) return;
    await db.products.delete(deleteProduct.id!);

    // Log deletion
    await db.history.add({
      timestamp: new Date(),
      type: "ajuste",
      title: "Produto Eliminado",
      description: `Removido do inventário: ${deleteProduct.name}`,
      amount: 0,
      balanceImpact: 0,
      profitImpact: 0,
      bancaId: activeBanca.id,
      operatorUid: operator.operatorUid,
      operatorName: operator.operatorName,
      operatorPhone: operator.operatorPhone,
      operatorRole: operator.operatorRole,
    });

    triggerProcessing("Produto removido com sucesso.", 2000, "success");
    triggerCloudSyncImmediate();

    setDeleteProduct(null);
  };

  const openEditModal = (p: Product) => {
    if (!checkStockPlanAccess()) return;
    setEditProduct(p);
    setPName(p.name);
    setPQty(p.quantity.toString());
    setPUnit(p.unit);

    // Pure investment and expense
    if (p.baseInvestment !== undefined && p.baseInvestment > 0) {
      setPCost(p.baseInvestment.toString());
    } else {
      const totalRawCost = calculateProductStockInvestment(p.quantity, p.purchasePrice);
      const rawCost = p.expense ? Math.max(0, roundAmount(totalRawCost - p.expense)) : totalRawCost;
      setPCost(
        rawCost > 0 ? rawCost.toString() : p.purchasePrice ? p.purchasePrice.toString() : "",
      );
    }
    setPExpense(p.expense ? p.expense.toString() : "");
    setPPrice(p.sellingPrice.toString());
    setPMinStock(p.minStock !== undefined ? p.minStock.toString() : "5");
    setPBarcode(p.barcode || "");
    setActiveHelpField(null);
  };

  const openReplenishModal = (p: Product) => {
    if (!checkStockPlanAccess()) return;
    setReplenishProduct(p);
    setReplenishQty("");
    setReplenishValue("");
  };

  const openDecreaseModal = (p: Product) => {
    if (!checkStockPlanAccess()) return;
    setDecreaseProduct(p);
    setDecreaseQty("");
    setDecreaseReason("");
  };

  if (!effectivePermissions.canViewStock) {
    return (
      <div id="stock-tab" className="space-y-6 pb-24">
        <div className="bg-white border border-neutral-200 rounded-3xl p-8 text-center max-w-lg mx-auto my-12 shadow-xs space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-neutral-100 text-neutral-400 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-8 h-8 text-neutral-400" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-black text-neutral-900">Acesso Restrito ao Estoque</h3>
            <p className="text-xs text-neutral-500 max-w-xs mx-auto">
              Sua conta de operador na banca <strong>{activeBanca.name}</strong> não tem permissão
              para visualizar o inventário de produtos.
            </p>
          </div>
          <div className="p-3 bg-neutral-50 border border-neutral-200/60 rounded-xl text-[11px] text-neutral-600 font-medium">
            Contacte o proprietário ou administrador da banca caso necessite de acesso ao estoque.
          </div>
        </div>
      </div>
    );
  }

  const canSeeStockProfit = !!effectivePermissions.canViewPotentialProfit;

  return (
    <div id="stock-tab" className="space-y-6 pb-24">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <span className="text-xs font-bold text-neutral-400 uppercase tracking-widest">
            Gestão de Inventário
          </span>
          <h2 className="text-2xl font-black text-neutral-800 leading-tight">Estoque da Banca</h2>
        </div>

        <div className="flex items-center space-x-2">
          {/* Calculadora de Estoque Restante */}
          {canSeeStockProfit && (
            <button
              onClick={() => setShowCalculator(true)}
              className="p-2.5 sm:p-3 bg-[#16A34A]/10 hover:bg-[#16A34A]/20 text-[#16A34A] rounded-xl transition-all cursor-pointer active:scale-95 flex items-center space-x-1.5 border border-[#16A34A]/20"
              title="Calculadora de Estoque Restante"
            >
              <TrendingUp className="w-4 h-4 sm:w-5 sm:h-5" />
              <span className="text-xs font-bold hidden lg:inline">Valor Restante</span>
            </button>
          )}

          {/* NOVO: Avaliar Compra de Estoque */}
          {effectivePermissions.canAddProduct && (
            <button
              onClick={() => {
                setEvalProductName("");
                setEvalTotalCost("");
                setEvalQuantity("");
                setEvalUnit("unidade");
                setEvalExpense("");
                setEvalSellingPrice("");
                setShowPurchaseEvaluator(true);
              }}
              className="p-2.5 sm:p-3 bg-amber-50 hover:bg-amber-100 text-amber-700 rounded-xl transition-all cursor-pointer active:scale-95 flex items-center space-x-1.5 border border-amber-200/80 shadow-2xs"
              title="Avaliar Compra de Estoque (Simulador de Lucro)"
            >
              <Calculator className="w-4 h-4 sm:w-5 sm:h-5 text-[#F97316]" />
              <span className="text-xs font-black hidden sm:inline">Avaliar Compra</span>
            </button>
          )}

          {/* Relatório PDF */}
          <button
            onClick={handlePrintStock}
            className="p-2.5 sm:p-3 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-xl transition-all cursor-pointer active:scale-95 flex items-center space-x-1.5 border border-blue-200/70"
            title="Imprimir/Exportar Estoque"
          >
            <Printer className="w-4 h-4 sm:w-5 sm:h-5" />
            <span className="text-xs font-bold hidden md:inline">Relatório PDF</span>
          </button>

          {/* Ocultar / Mostrar Valores */}
          <button
            id="btn-hide-values-toggle"
            onClick={() => setHideValues(!hideValues)}
            className="p-2.5 sm:p-3 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 rounded-xl transition-all cursor-pointer active:scale-95 border border-neutral-200/60"
            title={hideValues ? "Mostrar Valores" : "Ocultar Valores"}
          >
            {hideValues ? (
              <EyeOff className="w-4 h-4 sm:w-5 sm:h-5 text-[#F97316]" />
            ) : (
              <Eye className="w-4 h-4 sm:w-5 sm:h-5" />
            )}
          </button>

          {/* Novo Produto */}
          {effectivePermissions.canAddProduct && (
            <button
              id="btn-add-product-trigger"
              onClick={() => {
                if (!checkStockPlanAccess()) return;
                const currentProductsCount = rawProducts.filter(
                  (p) => !p.deleted && p.bancaId === activeBanca.id,
                ).length;
                const prodValidation = validateAccountOperation(
                  user,
                  "create_product",
                  currentProductsCount,
                  isOwner,
                  ownerHasActivePlan,
                  activeBanca.ownerCancellationReason || activeBanca.lastCancellationReason,
                );
                if (!prodValidation.allowed) {
                  triggerProcessing(prodValidation.message, 4500, "warning");
                  if (isOwner && onViewPlans) onViewPlans();
                  return;
                }
                // Ensure fields are blank
                setPName("");
                setPQty("");
                setPUnit("unidade");
                setPCost("");
                setPExpense("");
                setPPrice("");
                setPMinStock("5");
                setPBarcode("");
                setActiveHelpField(null);
                setShowAddModal(true);
              }}
              className="bg-[#F97316] text-white hover:bg-[#F97316]/95 py-2.5 sm:py-3 px-3.5 sm:px-4 rounded-xl font-bold text-xs sm:text-sm shadow-md shadow-[#F97316]/20 transition-all cursor-pointer flex items-center space-x-1.5 active:scale-95 shrink-0"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>Novo Produto</span>
            </button>
          )}
        </div>
      </div>

      {/* INVENTORY METRIC TILES */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4" id="stock-metrics-grid">
        <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-xs">
          <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block">
            Total de Artigos
          </span>
          <span className="text-xl font-black text-neutral-800 mt-1 block">{totalProducts}</span>
        </div>

        <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-xs">
          <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block">
            Quantidade Física
          </span>
          <span className="text-xl font-black text-neutral-800 mt-1 block">
            {formatQty(totalPhysicalQuantity, user?.country)}{" "}
            <span className="text-xs text-neutral-400 font-normal">itens</span>
          </span>
        </div>

        <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-xs relative">
          <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block">
            Custo Total de Compra
          </span>
          <span className="text-xl font-black text-neutral-800 mt-1 block font-mono">
            {hideValues
              ? `•••• ${localeConfig.currencySymbol}`
              : formatCurrencyValue(totalStockCost)}
          </span>
        </div>

        <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-xs">
          <span className="text-[10px] font-bold text-[#16A34A] uppercase tracking-wider block">
            Lucro Potencial
          </span>
          <span className="text-xl font-black text-[#16A34A] mt-1 block font-mono">
            {!canSeeStockProfit
              ? "••••"
              : hideValues
                ? `•••• ${localeConfig.currencySymbol}`
                : formatCurrencyValue(totalPotentialProfit)}
          </span>
        </div>
      </div>

      {/* SEARCH AND CONTROLS (SEARCH, FILTERS, SORTING) */}
      {products.length > 0 && (
        <div className="space-y-3" id="stock-controls-container">
          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            {/* Search Input */}
            <div className="relative flex-1 rounded-xl shadow-xs" id="stock-search-container">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Search className="h-4 w-4 text-neutral-400" />
              </div>
              <input
                id="stock-search-input"
                type="text"
                placeholder="Pesquisar produtos pelo nome ou código..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="block w-full pl-9 pr-10 py-2.5 border border-neutral-200 bg-white rounded-xl text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-xs transition-all shadow-xs"
              />
              <button
                type="button"
                onClick={() => {
                  setScannerTarget("search");
                  setIsScannerOpen(true);
                }}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-neutral-400 hover:text-[#F97316] transition-colors cursor-pointer"
                title="Pesquisar por Código de Barras"
              >
                <Barcode className="w-5 h-5" />
              </button>
            </div>

            {/* Sorting Select */}
            <div className="flex items-center space-x-2 shrink-0">
              <span className="text-xs font-bold text-neutral-500 hidden sm:inline whitespace-nowrap">
                Ordenar por:
              </span>
              <select
                id="stock-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="bg-white border border-neutral-200 text-neutral-800 text-xs font-bold py-2.5 px-3 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#F97316] shadow-xs cursor-pointer w-full md:w-auto"
              >
                <option value="recent">Mais recentes</option>
                <option value="oldest">Mais antigos</option>
                <option value="first_created">Primeiro cadastrado</option>
                <option value="last_created">Último cadastrado</option>
              </select>
            </div>
          </div>

          {/* Quick Filters */}
          <div
            className="flex items-center space-x-2 overflow-x-auto pb-1 text-xs no-scrollbar"
            id="stock-filter-chips"
          >
            <button
              onClick={() => setFilterType("all")}
              className={`px-3.5 py-2 rounded-xl font-black transition-all shrink-0 cursor-pointer active:scale-95 ${
                filterType === "all"
                  ? "bg-[#F97316] text-white border border-[#F97316] shadow-sm"
                  : "bg-orange-50/90 text-[#F97316] border border-orange-200/90 hover:bg-orange-100 shadow-2xs"
              }`}
            >
              Todos ({products.filter((p) => !p.deleted).length})
            </button>

            <button
              onClick={() => setFilterType("low_stock")}
              className={`px-3.5 py-2 rounded-xl font-black transition-all shrink-0 flex items-center space-x-1.5 cursor-pointer active:scale-95 ${
                filterType === "low_stock"
                  ? "bg-red-600 text-white border-2 border-[#F97316] shadow-sm"
                  : "bg-red-50/95 text-red-700 border border-red-300/90 hover:bg-red-100 shadow-2xs"
              }`}
            >
              <AlertCircle className="w-3.5 h-3.5" />
              <span>
                Estoque baixo (
                {
                  products.filter(
                    (p) => !p.deleted && p.quantity <= (p.minStock !== undefined ? p.minStock : 5),
                  ).length
                }
                )
              </span>
            </button>

            <button
              onClick={() => setFilterType("favorites")}
              className={`px-3.5 py-2 rounded-xl font-black transition-all shrink-0 flex items-center space-x-1.5 cursor-pointer active:scale-95 ${
                filterType === "favorites"
                  ? "bg-amber-500 text-white border-2 border-[#F97316] shadow-sm"
                  : "bg-amber-50/95 text-amber-800 border border-amber-300/90 hover:bg-amber-100 shadow-2xs"
              }`}
            >
              <Star className="w-3.5 h-3.5 fill-current" />
              <span>Favoritos ({products.filter((p) => !p.deleted && p.favorite).length})</span>
            </button>

            {availableUnits.map((u) => {
              const count = products.filter(
                (p) => !p.deleted && p.unit?.toLowerCase() === u,
              ).length;
              return (
                <button
                  key={u}
                  onClick={() => setFilterType(u)}
                  className={`px-3.5 py-2 rounded-xl font-bold capitalize transition-all shrink-0 cursor-pointer active:scale-95 ${
                    filterType === u
                      ? "bg-[#F97316] text-white border border-[#F97316] shadow-sm font-black"
                      : "bg-orange-50/70 text-neutral-800 border border-orange-200/90 hover:bg-orange-100/80 hover:border-[#F97316] shadow-2xs"
                  }`}
                >
                  {u} ({count})
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* PRODUCTS LIST */}
      <div className="bg-white border border-neutral-200 rounded-2xl shadow-xs overflow-hidden">
        {products.length === 0 ? (
          <div
            className="p-12 text-center flex flex-col items-center justify-center space-y-3"
            id="empty-stock-state"
          >
            <div className="w-14 h-14 bg-neutral-100 rounded-full flex items-center justify-center text-neutral-400">
              <Package className="w-8 h-8" />
            </div>
            <h3 className="text-md font-bold text-neutral-700">Nenhum produto em estoque</h3>
            <p className="text-xs text-neutral-400 max-w-xs leading-relaxed">
              Comece por registar os produtos da sua {localeConfig.businessLabel}. Introduza o
              estoque físico, preço de compra e preço de venda.
            </p>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div
            className="p-12 text-center flex flex-col items-center justify-center space-y-3"
            id="empty-stock-search-state"
          >
            <div className="w-14 h-14 bg-neutral-100 rounded-full flex items-center justify-center text-neutral-400">
              <Search className="w-8 h-8" />
            </div>
            <h3 className="text-md font-bold text-neutral-700">Nenhum produto encontrado</h3>
            <p className="text-xs text-neutral-400 max-w-xs leading-relaxed">
              {searchQuery.trim()
                ? `Não encontramos nenhum produto com o termo "${searchQuery}". Tente pesquisar por outro nome.`
                : "Nenhum produto encontrado para o filtro selecionado."}
            </p>
          </div>
        ) : (
          <div>
            {/* DESKTOP TABLE VIEW (With Sticky Header) */}
            <div className="hidden md:block overflow-x-auto max-h-[70vh]">
              <table className="w-full text-left border-collapse" id="stock-desktop-table">
                <thead className="sticky top-0 z-20 bg-neutral-50 border-b border-neutral-200 shadow-2xs">
                  <tr className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider">
                    <th className="py-3.5 px-4 w-12 text-center">#</th>
                    <th className="py-3.5 px-4">Produto</th>
                    <th className="py-3.5 px-4 text-center">Estoque restante</th>
                    <th className="py-3.5 px-4 text-right">Valor investido restante</th>
                    <th className="py-3.5 px-4 text-center">Vendas</th>
                    <th className="py-3.5 px-4 text-right">Lucro</th>
                    <th className="py-3.5 px-4 text-right">Dívidas</th>
                    <th className="py-3.5 px-4 text-center w-52">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 text-xs">
                  {filteredProducts.map((product, index) => {
                    const unitCost = product.purchasePrice || 0;
                    const unitProfit = calculateUnitProfit(product.sellingPrice, unitCost);
                    const profitRemaining = calculateProductPotentialProfit(
                      product.quantity,
                      product.sellingPrice,
                      unitCost,
                    );
                    const associatedDebt = getProductAssociatedDebt(product.id!);
                    const minStockVal = product.minStock !== undefined ? product.minStock : 5;
                    const isLowStock = product.quantity <= minStockVal;
                    const currentInvested = calculateProductStockInvestment(
                      product.quantity,
                      unitCost,
                    );
                    const salesStats = getProductSalesStats(product.id!);

                    return (
                      <tr
                        key={product.id}
                        className={`hover:bg-neutral-50/80 transition-colors ${
                          isLowStock ? "bg-red-50/20" : ""
                        }`}
                      >
                        {/* Number # */}
                        <td className="py-3 px-4 text-center font-bold text-neutral-400 text-[11px]">
                          {index + 1}
                        </td>

                        {/* Product Name & Details */}
                        <td className="py-3 px-4 min-w-[200px]">
                          <div className="flex items-center space-x-2">
                            <span className="font-bold text-neutral-800 truncate block max-w-[180px] lg:max-w-[240px]">
                              {product.name}
                            </span>
                            <span className="px-2 py-0.5 bg-neutral-100 text-neutral-600 rounded-md text-[10px] font-bold uppercase shrink-0">
                              {product.unit}
                            </span>
                          </div>
                          <div className="flex items-center space-x-2 mt-0.5">
                            {isLowStock && (
                              <span className="inline-flex items-center space-x-1 px-1.5 py-0.2 bg-red-100 text-red-700 rounded text-[9px] font-bold uppercase">
                                <AlertCircle className="w-2.5 h-2.5 text-red-500 shrink-0" />
                                <span>Estoque baixo</span>
                              </span>
                            )}
                            {product.barcode && (
                              <span className="text-[10px] text-neutral-400 font-mono">
                                Cód: {product.barcode}
                              </span>
                            )}
                            {(product.updatedByMemberName || product.operatorName) && (
                              <span className="text-[10px] text-neutral-500">
                                Por: {product.updatedByMemberName || product.operatorName}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Estoque restante */}
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`font-black text-sm block ${
                              isLowStock ? "text-[#DC2626]" : "text-neutral-800"
                            }`}
                          >
                            {formatQty(product.quantity, user?.country)}
                          </span>
                          <span className="text-[10px] text-neutral-400">{product.unit}</span>
                        </td>

                        {/* Valor investido restante */}
                        <td className="py-3 px-4 text-right font-mono font-bold text-neutral-700">
                          {hideValues
                            ? `•••• ${localeConfig.currencySymbol}`
                            : formatCurrencyValue(currentInvested)}
                        </td>

                        {/* Vendas */}
                        <td className="py-3 px-4 text-center">
                          <span className="font-bold text-neutral-800 block">
                            {formatQty(salesStats.totalQtySold, user?.country)} {product.unit}
                          </span>
                          <span className="text-[10px] text-neutral-400 font-mono block">
                            {hideValues ? "••••" : formatCurrencyValue(salesStats.totalSalesVal)}
                          </span>
                        </td>

                        {/* Lucro */}
                        <td className="py-3 px-4 text-right">
                          <span
                            className={`font-mono font-bold block ${
                              profitRemaining >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"
                            }`}
                          >
                            {!canSeeStockProfit
                              ? "••••"
                              : hideValues
                                ? `•••• ${localeConfig.currencySymbol}`
                                : `${profitRemaining >= 0 ? "+" : ""}${formatCurrencyValue(profitRemaining)}`}
                          </span>
                          <span className="text-[10px] text-neutral-400 font-mono block">
                            {!canSeeStockProfit
                              ? "••••"
                              : hideValues
                                ? "••••"
                                : `${formatCurrencyValue(unitProfit)}/un`}
                          </span>
                        </td>

                        {/* Dívidas */}
                        <td className="py-3 px-4 text-right">
                          {associatedDebt > 0 ? (
                            <span className="text-[#DC2626] font-mono font-bold">
                              {hideValues ? "••••" : formatCurrencyValue(associatedDebt)}
                            </span>
                          ) : (
                            <span className="text-neutral-300 font-mono">—</span>
                          )}
                        </td>

                        {/* Ações (Aumentar -> Diminuir -> Histórico -> Editar -> Eliminar -> Favoritar) */}
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          <div className="inline-flex items-center space-x-1">
                            {/* 1. Aumentar estoque */}
                            {(effectivePermissions.canChangeStock ||
                              effectivePermissions.canReplenishStock) && (
                              <button
                                id={`p-action-replenish-${product.id}`}
                                type="button"
                                onClick={() => openReplenishModal(product)}
                                className="p-2 text-[#16A34A] hover:bg-[#16A34A]/10 rounded-lg transition-colors cursor-pointer active:scale-95"
                                title="Aumentar estoque"
                              >
                                <PlusCircle className="w-4 h-4" />
                              </button>
                            )}

                            {/* 2. Diminuir estoque */}
                            {(effectivePermissions.canChangeStock ||
                              effectivePermissions.canAdjustStock) && (
                              <button
                                id={`p-action-decrease-${product.id}`}
                                type="button"
                                onClick={() => openDecreaseModal(product)}
                                className="p-2 text-[#DC2626] hover:bg-red-50 rounded-lg transition-colors cursor-pointer active:scale-95"
                                title="Diminuir estoque"
                              >
                                <MinusCircle className="w-4 h-4" />
                              </button>
                            )}

                            {/* 3. Histórico de reposição */}
                            <button
                              id={`p-action-replenish-history-${product.id}`}
                              type="button"
                              onClick={() => {
                                setHistoryProduct(product);
                              }}
                              className="p-2 text-neutral-600 hover:text-[#F97316] hover:bg-[#F97316]/10 rounded-lg transition-colors cursor-pointer active:scale-95"
                              title="Histórico de reposições"
                            >
                              <History className="w-4 h-4" />
                            </button>

                            {/* 4. Editar */}
                            {effectivePermissions.canEditProduct && (
                              <button
                                id={`p-action-edit-${product.id}`}
                                type="button"
                                onClick={() => openEditModal(product)}
                                className="p-2 text-neutral-600 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer active:scale-95"
                                title="Editar produto"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                            )}

                            {/* 5. Eliminar */}
                            {effectivePermissions.canDeleteProduct && (
                              <button
                                id={`p-action-delete-${product.id}`}
                                type="button"
                                onClick={() => {
                                  if (!checkStockPlanAccess()) return;
                                  setDeleteProduct(product);
                                }}
                                className="p-2 text-neutral-400 hover:text-[#DC2626] hover:bg-red-50 rounded-lg transition-colors cursor-pointer active:scale-95"
                                title="Eliminar produto"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}

                            {/* 6. Favoritar */}
                            <button
                              id={`p-fav-trigger-${product.id}`}
                              type="button"
                              onClick={() => handleToggleFavorite(product)}
                              className={`p-2 rounded-lg transition-all cursor-pointer active:scale-95 ${
                                product.favorite
                                  ? "text-amber-500 bg-amber-50 hover:bg-amber-100"
                                  : "text-neutral-300 hover:text-amber-500 hover:bg-neutral-100"
                              }`}
                              title={
                                product.favorite
                                  ? "Remover dos favoritos"
                                  : "Adicionar aos favoritos"
                              }
                            >
                              <Star
                                className={`w-4 h-4 ${product.favorite ? "fill-amber-500 text-amber-500" : ""}`}
                              />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* MOBILE CARDS VIEW */}
            <div className="block md:hidden divide-y divide-neutral-100" id="stock-mobile-cards">
              {filteredProducts.map((product, index) => {
                const unitCost = product.purchasePrice || 0;
                const profitRemaining = calculateProductPotentialProfit(
                  product.quantity,
                  product.sellingPrice,
                  unitCost,
                );
                const associatedDebt = getProductAssociatedDebt(product.id!);
                const minStockVal = product.minStock !== undefined ? product.minStock : 5;
                const isLowStock = product.quantity <= minStockVal;
                const currentInvested = calculateProductStockInvestment(product.quantity, unitCost);
                const salesStats = getProductSalesStats(product.id!);

                return (
                  <div
                    key={product.id}
                    className={`p-4 transition-colors space-y-3 ${
                      isLowStock ? "bg-red-50/20" : ""
                    }`}
                  >
                    {/* Top Row: Number & Name & Status */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start space-x-2 flex-1 min-w-0">
                        <span className="px-2 py-0.5 bg-neutral-100 text-neutral-600 rounded-md text-[11px] font-bold shrink-0 mt-0.5">
                          #{index + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center space-x-1.5 flex-wrap">
                            <h4 className="text-sm font-bold text-neutral-900 truncate">
                              {product.name}
                            </h4>
                            <span className="px-2 py-0.5 bg-neutral-100 text-neutral-500 rounded-full text-[10px] font-bold uppercase tracking-wider">
                              {product.unit}
                            </span>
                          </div>
                          {(product.updatedByMemberName || product.operatorName) && (
                            <span className="block text-[10px] text-neutral-500 mt-0.5">
                              Por: {product.updatedByMemberName || product.operatorName}
                            </span>
                          )}
                          {isLowStock && (
                            <span className="inline-flex items-center space-x-1 px-1.5 py-0.5 bg-red-100 text-red-700 rounded text-[9px] font-bold uppercase mt-1">
                              <AlertCircle className="w-3 h-3 text-red-500 shrink-0" />
                              <span>
                                Estoque baixo ({formatQty(product.quantity, user?.country)}{" "}
                                restante)
                              </span>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Favorite Button on Mobile Card Header */}
                      <button
                        type="button"
                        onClick={() => handleToggleFavorite(product)}
                        className={`p-2 rounded-xl shrink-0 transition-all cursor-pointer active:scale-95 ${
                          product.favorite
                            ? "text-amber-500 bg-amber-50"
                            : "text-neutral-300 hover:text-amber-500 bg-neutral-50"
                        }`}
                        title={
                          product.favorite ? "Remover dos Favoritos" : "Adicionar aos Favoritos"
                        }
                      >
                        <Star
                          className={`w-4 h-4 ${product.favorite ? "fill-amber-500 text-amber-500" : ""}`}
                        />
                      </button>
                    </div>

                    {/* Metrics Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-neutral-50/80 p-3 rounded-xl border border-neutral-100">
                      <div>
                        <span className="text-[10px] font-bold text-neutral-400 uppercase block">
                          Estoque restante
                        </span>
                        <span
                          className={`font-black text-sm font-mono block mt-0.5 ${isLowStock ? "text-[#DC2626]" : "text-neutral-800"}`}
                        >
                          {formatQty(product.quantity, user?.country)}{" "}
                          <span className="text-[10px] font-normal text-neutral-500">
                            {product.unit}
                          </span>
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold text-neutral-400 uppercase block">
                          Investido
                        </span>
                        <span className="font-bold text-xs font-mono text-neutral-700 block mt-0.5">
                          {hideValues ? "••••" : formatCurrencyValue(currentInvested)}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold text-neutral-400 uppercase block">
                          Vendas
                        </span>
                        <span className="font-bold text-xs font-mono text-neutral-700 block mt-0.5">
                          {formatQty(salesStats.totalQtySold, user?.country)} {product.unit}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold text-neutral-400 uppercase block">
                          Lucro Potencial
                        </span>
                        <span
                          className={`font-bold text-xs font-mono block mt-0.5 ${profitRemaining >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}
                        >
                          {!canSeeStockProfit
                            ? "••••"
                            : hideValues
                              ? "••••"
                              : formatCurrencyValue(profitRemaining)}
                        </span>
                      </div>

                      {associatedDebt > 0 && (
                        <div className="col-span-2 border-t border-neutral-200/60 pt-1.5 mt-1 flex justify-between items-center text-xs">
                          <span className="text-[10px] font-bold text-red-600 uppercase">
                            Dívidas Associadas:
                          </span>
                          <span className="font-mono font-bold text-red-600">
                            {hideValues ? "••••" : formatCurrencyValue(associatedDebt)}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Mobile Action Buttons Bar (Order: Aumentar -> Diminuir -> Histórico -> Editar -> Eliminar -> Favoritar) */}
                    <div className="flex items-center justify-between gap-1 pt-1 border-t border-neutral-100">
                      {/* 1. Aumentar estoque */}
                      {(effectivePermissions.canChangeStock ||
                        effectivePermissions.canReplenishStock) && (
                        <button
                          type="button"
                          onClick={() => openReplenishModal(product)}
                          className="flex-1 py-2 px-1 bg-[#16A34A]/10 hover:bg-[#16A34A]/20 text-[#16A34A] rounded-xl font-bold text-[11px] flex items-center justify-center space-x-1 cursor-pointer transition-colors active:scale-95"
                        >
                          <PlusCircle className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">Aumentar</span>
                        </button>
                      )}

                      {/* 2. Diminuir estoque */}
                      {(effectivePermissions.canChangeStock ||
                        effectivePermissions.canAdjustStock) && (
                        <button
                          type="button"
                          onClick={() => openDecreaseModal(product)}
                          className="flex-1 py-2 px-1 bg-red-50 hover:bg-red-100 text-[#DC2626] rounded-xl font-bold text-[11px] flex items-center justify-center space-x-1 cursor-pointer transition-colors active:scale-95"
                        >
                          <MinusCircle className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">Diminuir</span>
                        </button>
                      )}

                      {/* 3. Histórico de reposição */}
                      <button
                        type="button"
                        onClick={() => {
                          setHistoryProduct(product);
                        }}
                        className="p-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 rounded-xl cursor-pointer transition-colors active:scale-95 shrink-0"
                        title="Histórico de Reposições"
                      >
                        <History className="w-4 h-4" />
                      </button>

                      {/* 4. Editar */}
                      {effectivePermissions.canEditProduct && (
                        <button
                          type="button"
                          onClick={() => openEditModal(product)}
                          className="p-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 rounded-xl cursor-pointer transition-colors active:scale-95 shrink-0"
                          title="Editar Artigo"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                      )}

                      {/* 5. Eliminar */}
                      {effectivePermissions.canDeleteProduct && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!checkStockPlanAccess()) return;
                            setDeleteProduct(product);
                          }}
                          className="p-2 bg-red-50 hover:bg-red-100 text-[#DC2626] rounded-xl cursor-pointer transition-colors active:scale-95 shrink-0"
                          title="Eliminar Artigo"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}

                      {/* 6. Favoritar */}
                      <button
                        type="button"
                        onClick={() => handleToggleFavorite(product)}
                        className={`p-2 rounded-xl cursor-pointer transition-colors active:scale-95 shrink-0 ${
                          product.favorite
                            ? "text-amber-500 bg-amber-50"
                            : "text-neutral-400 bg-neutral-100 hover:text-amber-500"
                        }`}
                        title="Favoritar"
                      >
                        <Star
                          className={`w-4 h-4 ${product.favorite ? "fill-amber-500 text-amber-500" : ""}`}
                        />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* SLIDE-UP CREATE PRODUCT MODAL */}
      <AnimatePresence>
        {showAddModal && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 md:p-6 z-50 overflow-y-auto"
            >
              {/* Click outside target closure */}
              <div className="absolute inset-0" onClick={() => setShowAddModal(false)}></div>

              <motion.div
                initial={{ y: 30, opacity: 0, scale: 0.95 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: 30, opacity: 0, scale: 0.95 }}
                id="add-product-modal"
                className="bg-white rounded-3xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] w-full max-w-md md:max-w-2xl lg:max-w-3xl max-h-[90dvh] flex flex-col relative z-10 shadow-2xl border border-neutral-100 my-auto"
              >
                <div className="flex items-center justify-between border-b border-neutral-100 pb-3 mb-4 shrink-0">
                  <h3 className="text-md font-bold text-neutral-800 flex items-center space-x-2">
                    <Package className="w-5 h-5 text-[#F97316]" />
                    <span>Novo Produto</span>
                  </h3>
                  <button
                    onClick={() => setShowAddModal(false)}
                    className="p-1 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-600 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form
                  onSubmit={handleCreateProduct}
                  className="flex-1 overflow-y-auto space-y-4 pr-1"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div className="md:col-span-2">
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="prod-name"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Nome do produto *
                        </label>
                        {renderFieldHelp("name")}
                      </div>
                      {renderFieldHelpBox("name")}
                      <input
                        id="prod-name"
                        type="text"
                        required
                        placeholder="Ex: Sal Nacional 1kg"
                        value={pName}
                        onChange={(e) => setPName(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm"
                      />
                    </div>

                    <div>
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="prod-qty"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Quantidade comprada *
                        </label>
                        {renderFieldHelp("qty")}
                      </div>
                      {renderFieldHelpBox("qty")}
                      <input
                        id="prod-qty"
                        type="number"
                        step="any"
                        required
                        min="0.001"
                        placeholder="Ex: 20"
                        value={pQty}
                        onChange={(e) => setPQty(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-bold"
                      />
                    </div>

                    <div>
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="prod-unit"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Unidade de medida *
                        </label>
                        {renderFieldHelp("unit")}
                      </div>
                      {renderFieldHelpBox("unit")}
                      <select
                        id="prod-unit"
                        value={pUnit}
                        onChange={(e) => setPUnit(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-bold bg-white"
                      >
                        {activeUnits.map((unit) => (
                          <option key={unit.id} value={unit.id}>
                            {unit.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="prod-cost"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Investimento total *
                        </label>
                        {renderFieldHelp("cost")}
                      </div>
                      {renderFieldHelpBox("cost")}
                      <input
                        id="prod-cost"
                        type="number"
                        step="any"
                        required
                        min="0"
                        placeholder={`Ex: 600 ${localeConfig.currencySymbol}`}
                        value={pCost}
                        onChange={(e) => setPCost(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-mono font-bold"
                      />
                    </div>

                    <div>
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="prod-expense"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Despesas adicionais
                        </label>
                        {renderFieldHelp("expense")}
                      </div>
                      {renderFieldHelpBox("expense")}
                      <input
                        id="prod-expense"
                        type="number"
                        step="any"
                        min="0"
                        placeholder={`Ex: 100 ${localeConfig.currencySymbol} (opcional)`}
                        value={pExpense}
                        onChange={(e) => setPExpense(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-mono font-bold"
                      />
                    </div>

                    <div>
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="prod-price"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Preço de venda *
                        </label>
                        {renderFieldHelp("price")}
                      </div>
                      {renderFieldHelpBox("price")}
                      <input
                        id="prod-price"
                        type="number"
                        step="any"
                        required
                        min="0"
                        placeholder={`Ex: 60 ${localeConfig.currencySymbol}`}
                        value={pPrice}
                        onChange={(e) => setPPrice(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-mono font-bold"
                      />
                    </div>

                    <div>
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="prod-barcode"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Código de barras
                        </label>
                        {renderFieldHelp("barcode")}
                      </div>
                      {renderFieldHelpBox("barcode")}
                      <div className="flex gap-2">
                        <input
                          id="prod-barcode"
                          type="text"
                          placeholder="Ler ou digitar código"
                          value={pBarcode || ""}
                          onChange={(e) => setPBarcode(e.target.value)}
                          className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setScannerTarget("add_form");
                            setIsScannerOpen(true);
                          }}
                          className="p-2.5 bg-neutral-100 hover:bg-[#F97316]/10 text-neutral-600 hover:text-[#F97316] rounded-xl cursor-pointer transition-colors"
                          title="Escanear com a Câmara"
                        >
                          <Barcode className="w-5 h-5" />
                        </button>
                      </div>
                    </div>

                    <div className="md:col-span-2">
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="prod-min-stock"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Estoque mínimo
                        </label>
                        {renderFieldHelp("minStock")}
                      </div>
                      {renderFieldHelpBox("minStock")}
                      <input
                        id="prod-min-stock"
                        type="number"
                        min="0"
                        placeholder="Ex: 5"
                        value={pMinStock}
                        onChange={(e) => setPMinStock(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-bold"
                      />
                    </div>
                  </div>

                  {/* Real-time Calculation Breakdown Card */}
                  {(parseFloat(pQty) > 0 ||
                    parseFloat(pCost) > 0 ||
                    parseFloat(pPrice) > 0 ||
                    parseFloat(pExpense) > 0) &&
                    (() => {
                      const summary = calculateLotSummary(pQty, pCost, pPrice, pExpense);

                      return (
                        <div
                          className={`rounded-2xl p-4 border transition-all ${summary.isLoss ? "bg-red-50/90 border-red-200" : "bg-emerald-50/90 border-emerald-200/80"} space-y-3`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center space-x-1.5 text-xs font-bold text-neutral-700">
                              <Info className="w-4 h-4 text-[#F97316]" />
                              <span>
                                {summary.isLoss
                                  ? "Prejuízo Total Esperado:"
                                  : "Lucro Total Esperado:"}
                              </span>
                            </div>
                            <span
                              className={`text-xl font-black font-mono ${summary.isLoss ? "text-[#DC2626]" : "text-[#16A34A]"}`}
                            >
                              {summary.expectedTotalProfit > 0 ? "+" : ""}
                              {formatCurrencyValue(summary.expectedTotalProfit)}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 pt-2 border-t border-neutral-200/60">
                            <div className="bg-white/95 p-2.5 rounded-xl border border-neutral-100 shadow-2xs">
                              <span className="text-[10px] font-bold text-neutral-400 uppercase block truncate">
                                Venda Possível
                              </span>
                              <span className="text-xs font-black text-neutral-800 font-mono block mt-0.5">
                                {formatCurrencyValue(summary.potentialRevenue)}
                              </span>
                              <span className="text-[9px] text-neutral-400 block truncate">
                                {summary.quantity} × {formatCurrencyValue(summary.unitSellingPrice)}
                              </span>
                            </div>

                            <div className="bg-white/95 p-2.5 rounded-xl border border-neutral-100 shadow-2xs">
                              <span className="text-[10px] font-bold text-neutral-400 uppercase block truncate">
                                Investimento
                              </span>
                              <span className="text-xs font-black text-neutral-800 font-mono block mt-0.5">
                                {formatCurrencyValue(summary.totalInvestment)}
                              </span>
                              <span className="text-[9px] text-neutral-400 block truncate">
                                Compra de {summary.quantity} {pUnit}
                              </span>
                            </div>

                            <div className="bg-white/95 p-2.5 rounded-xl border border-neutral-100 shadow-2xs">
                              <span className="text-[10px] font-bold text-neutral-400 uppercase block truncate">
                                Despesas Extras
                              </span>
                              <span
                                className={`text-xs font-black font-mono block mt-0.5 ${summary.expense > 0 ? "text-[#DC2626]" : "text-neutral-800"}`}
                              >
                                {formatCurrencyValue(summary.expense)}
                              </span>
                              <span className="text-[9px] text-neutral-400 block truncate">
                                Transporte / Entrega
                              </span>
                            </div>

                            <div className="bg-white/95 p-2.5 rounded-xl border border-neutral-100 shadow-2xs">
                              <span className="text-[10px] font-bold text-neutral-400 uppercase block truncate">
                                Custo Real /{pUnit}
                              </span>
                              <span className="text-xs font-black text-neutral-800 font-mono block mt-0.5">
                                {formatCurrencyValue(summary.unitCost)}
                              </span>
                              <span className="text-[9px] text-neutral-400 block truncate">
                                {summary.totalCostOfLot > 0 && summary.quantity > 0
                                  ? `${summary.totalCostOfLot} ÷ ${summary.quantity}`
                                  : "0"}
                              </span>
                            </div>

                            <div className="bg-white/95 p-2.5 rounded-xl border border-neutral-100 shadow-2xs">
                              <span className="text-[10px] font-bold text-neutral-400 uppercase block truncate">
                                {summary.unitProfit >= 0 ? "Lucro" : "Prejuízo"} /{pUnit}
                              </span>
                              <span
                                className={`text-xs font-black font-mono block mt-0.5 ${summary.unitProfit >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}
                              >
                                {summary.unitProfit > 0 ? "+" : ""}
                                {formatCurrencyValue(summary.unitProfit)}
                              </span>
                              <span className="text-[9px] text-neutral-400 block truncate">
                                {summary.unitCost > 0
                                  ? `${summary.unitSellingPrice} - ${summary.unitCost}`
                                  : "0"}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                  <button
                    type="submit"
                    id="prod-save-btn"
                    className="w-full bg-[#F97316] text-white font-bold py-3.5 rounded-xl shadow-sm hover:bg-[#F97316]/90 transition-all cursor-pointer text-sm"
                  >
                    Registar Produto
                  </button>
                </form>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* CALCULATOR MODAL */}
      <AnimatePresence>
        {showCalculator && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
            >
              <div className="absolute inset-0" onClick={() => setShowCalculator(false)}></div>
              <motion.div
                initial={{ scale: 0.95 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0.95 }}
                className="bg-white rounded-3xl p-6 w-full max-w-sm relative z-10 shadow-xl border border-neutral-100"
              >
                <div className="flex items-center justify-between border-b border-neutral-100 pb-3 mb-4">
                  <h3 className="text-md font-bold text-neutral-800">Calculadora de Estoque</h3>
                  <button
                    onClick={() => setShowCalculator(false)}
                    className="p-1 text-neutral-400 hover:text-neutral-600 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1">
                      Nome do Produto (opcional)
                    </label>
                    <input
                      type="text"
                      placeholder="Nome do Produto"
                      value={calcName}
                      onChange={(e) => setCalcName(e.target.value)}
                      className="w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1">
                      Valor Total Investido
                    </label>
                    <input
                      type="number"
                      placeholder="Valor Total Investido"
                      value={calcInvest}
                      onChange={(e) => setCalcInvest(e.target.value)}
                      className="w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#F97316] font-mono"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1">
                        Qtd Comprada
                      </label>
                      <input
                        type="number"
                        placeholder="Quantidade"
                        value={calcBought}
                        onChange={(e) => setCalcBought(e.target.value)}
                        className="w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#F97316] font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1">
                        Qtd Restante
                      </label>
                      <input
                        type="number"
                        placeholder="Restante"
                        value={calcRemaining}
                        onChange={(e) => setCalcRemaining(e.target.value)}
                        className="w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#F97316] font-mono"
                      />
                    </div>
                  </div>

                  {/* Real-time calculated results card */}
                  <div className="bg-neutral-50 p-4 rounded-2xl border border-neutral-100 space-y-2 animate-fade-in">
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-neutral-500 font-medium">Custo por Unidade:</span>
                      <span className="font-bold text-neutral-800 font-mono">
                        {calcInvest && calcBought && parseFloat(calcBought) > 0
                          ? formatCurrencyValue(parseFloat(calcInvest) / parseFloat(calcBought))
                          : "---"}
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-neutral-500 font-medium">Investimento Restante:</span>
                      <span className="font-black text-[#16A34A] font-mono">
                        {calcInvest && calcBought && calcRemaining && parseFloat(calcBought) > 0
                          ? formatCurrencyValue(
                              (parseFloat(calcInvest) / parseFloat(calcBought)) *
                                parseFloat(calcRemaining),
                            )
                          : "---"}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      onClick={() => {
                        const inv = parseFloat(calcInvest);
                        const bought = parseFloat(calcBought);
                        const rem = parseFloat(calcRemaining);
                        if (inv && bought && rem && bought > 0) {
                          const calculatedRemainingInvest = roundAmount((inv / bought) * rem);
                          triggerProcessing(
                            `Investimento Restante: ${formatCurrencyWithSymbol(calculatedRemainingInvest, user?.country)}`,
                            2000,
                            "info",
                          );
                        }
                      }}
                      className="bg-neutral-800 text-white py-3 px-2 rounded-xl font-bold text-xs cursor-pointer hover:bg-neutral-700 transition-colors"
                    >
                      Calcular
                    </button>
                    <button
                      onClick={() => {
                        setCalcName("");
                        setCalcInvest("");
                        setCalcBought("");
                        setCalcRemaining("");
                      }}
                      className="bg-neutral-100 hover:bg-neutral-200 text-neutral-600 py-3 px-2 rounded-xl font-bold text-xs cursor-pointer transition-colors"
                    >
                      Limpar
                    </button>
                    <button
                      onClick={() => {
                        const inv = parseFloat(calcInvest) || 0;
                        const bought = parseFloat(calcBought) || 0;
                        const rem = parseFloat(calcRemaining) || 0;

                        let targetQty = calcRemaining.trim() !== "" ? calcRemaining : calcBought;
                        let targetInvest = calcInvest;

                        // Se o utilizador informou compra e restante, calculamos o investimento correspondente à quantidade restante
                        if (bought > 0 && inv > 0 && rem > 0) {
                          const calculatedRemainingInvest = roundAmount((inv / bought) * rem);
                          targetInvest = calculatedRemainingInvest.toString();
                          targetQty = rem.toString();
                        }

                        const currentProductsCount = rawProducts.filter(
                          (p) => !p.deleted && p.bancaId === activeBanca.id,
                        ).length;
                        const prodValidation = validateAccountOperation(
                          user,
                          "create_product",
                          currentProductsCount,
                          isOwner,
                          ownerHasActivePlan,
                          activeBanca.ownerCancellationReason || activeBanca.lastCancellationReason,
                        );
                        if (!prodValidation.allowed) {
                          triggerProcessing(prodValidation.message, 4500, "warning");
                          if (isOwner && onViewPlans) onViewPlans();
                          return;
                        }

                        setPName(calcName);
                        setPQty(targetQty);
                        setPCost(targetInvest);
                        setShowCalculator(false);
                        setShowAddModal(true);
                      }}
                      className="bg-[#F97316] hover:bg-[#F97316]/90 text-white py-3 px-2 rounded-xl font-bold text-xs cursor-pointer transition-colors"
                    >
                      Usar Dados
                    </button>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* NOVO: AVALIAR COMPRA DE ESTOQUE (SIMULADOR INTELIGENTE) */}
      <AnimatePresence>
        {showPurchaseEvaluator && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 md:p-6 z-50 overflow-y-auto"
            >
              <div
                className="absolute inset-0"
                onClick={() => setShowPurchaseEvaluator(false)}
              ></div>

              <motion.div
                initial={{ y: 25, opacity: 0, scale: 0.95 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: 25, opacity: 0, scale: 0.95 }}
                className="bg-white rounded-3xl p-5 sm:p-6 w-full max-w-lg md:max-w-xl max-h-[92vh] flex flex-col relative z-10 shadow-2xl border border-neutral-100 my-auto"
              >
                {/* Modal Header */}
                <div className="flex items-center justify-between border-b border-neutral-100 pb-3 mb-4 shrink-0">
                  <div className="flex items-center space-x-2.5">
                    <div className="p-2 bg-amber-100 text-amber-700 rounded-xl">
                      <Calculator className="w-5 h-5 text-[#F97316]" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-neutral-800">
                        Avaliar Compra de Estoque
                      </h3>
                      <p className="text-[11px] text-neutral-400">
                        Simulador de viabilidade antes de realizar a compra
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setShowPurchaseEvaluator(false)}
                    className="p-1.5 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-700 cursor-pointer transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Modal Body */}
                <div className="flex-1 overflow-y-auto space-y-4 pr-1">
                  {/* Notice Banner */}
                  <div className="p-3 bg-amber-50/80 border border-amber-200/70 rounded-2xl flex items-start space-x-2.5">
                    <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <p className="text-[11px] text-amber-900 leading-relaxed font-medium">
                      Esta ferramenta é apenas uma <strong>calculadora de análise</strong>. Ela não
                      altera o estoque, vendas nem os registos da sua banca.
                    </p>
                  </div>

                  {/* Form Inputs Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-neutral-700 uppercase tracking-wider mb-1">
                        Nome do produto{" "}
                        <span className="text-neutral-400 font-normal lowercase">(opcional)</span>
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: Fardo de Açúcar 20kg"
                        value={evalProductName}
                        onChange={(e) => setEvalProductName(e.target.value)}
                        className="w-full px-3.5 py-2.5 border border-neutral-200 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-neutral-700 uppercase tracking-wider mb-1">
                        Investimento na compra *
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder={`Ex: 1200 ${localeConfig.currencySymbol}`}
                        value={evalTotalCost}
                        onChange={(e) => setEvalTotalCost(e.target.value)}
                        className="w-full px-3.5 py-2.5 border border-neutral-200 rounded-xl text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-neutral-700 uppercase tracking-wider mb-1">
                        Quantidade a comprar *
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          step="any"
                          min="0.001"
                          placeholder="Ex: 20"
                          value={evalQuantity}
                          onChange={(e) => setEvalQuantity(e.target.value)}
                          className="w-full px-3.5 py-2.5 border border-neutral-200 rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                        />
                        <select
                          value={evalUnit}
                          onChange={(e) => setEvalUnit(e.target.value)}
                          className="px-2.5 py-2.5 border border-neutral-200 rounded-xl text-xs font-bold bg-white text-neutral-700 shrink-0"
                        >
                          {activeUnits.map((unit) => (
                            <option key={unit.id} value={unit.id}>
                              {unit.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-neutral-700 uppercase tracking-wider mb-1">
                        Despesas extras{" "}
                        <span className="text-neutral-400 font-normal lowercase">
                          (transporte, etc.)
                        </span>
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder={`Ex: 150 ${localeConfig.currencySymbol}`}
                        value={evalExpense}
                        onChange={(e) => setEvalExpense(e.target.value)}
                        className="w-full px-3.5 py-2.5 border border-neutral-200 rounded-xl text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-neutral-700 uppercase tracking-wider mb-1">
                        Preço de venda previsto /{evalUnit}
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder={`Ex: 90 ${localeConfig.currencySymbol}`}
                        value={evalSellingPrice}
                        onChange={(e) => setEvalSellingPrice(e.target.value)}
                        className="w-full px-3.5 py-2.5 border border-neutral-200 rounded-xl text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                      />
                    </div>
                  </div>

                  {/* Calculations Engine */}
                  {(() => {
                    const costNum = parseFloat(evalTotalCost) || 0;
                    const qtyNum = parseFloat(evalQuantity) || 0;
                    const expenseNum = parseFloat(evalExpense) || 0;
                    const sellingPriceNum = parseFloat(evalSellingPrice) || 0;

                    const baseCostPerUnit = qtyNum > 0 ? costNum / qtyNum : 0;
                    const totalInvested = costNum + expenseNum;
                    const realCostPerUnit = qtyNum > 0 ? totalInvested / qtyNum : 0;

                    const priceMin = realCostPerUnit > 0 ? roundAmount(realCostPerUnit * 1.2) : 0;
                    const priceRec = realCostPerUnit > 0 ? roundAmount(realCostPerUnit * 1.4) : 0;
                    const priceMax = realCostPerUnit > 0 ? roundAmount(realCostPerUnit * 1.7) : 0;

                    const potentialRevenue = sellingPriceNum * qtyNum;
                    const estimatedProfit = potentialRevenue - totalInvested;
                    const profitPerUnit = sellingPriceNum - realCostPerUnit;
                    const profitMargin =
                      sellingPriceNum > 0 ? (profitPerUnit / sellingPriceNum) * 100 : 0;

                    if (qtyNum <= 0 || costNum <= 0) {
                      return (
                        <div className="bg-neutral-50 p-4 rounded-2xl border border-dashed border-neutral-200 text-center py-6">
                          <Calculator className="w-8 h-8 text-neutral-300 mx-auto mb-1.5" />
                          <p className="text-xs font-bold text-neutral-500">
                            Preencha o investimento e a quantidade
                          </p>
                          <p className="text-[11px] text-neutral-400 mt-0.5">
                            O sistema calculará instantaneamente o custo unitário e sugestões de
                            preço.
                          </p>
                        </div>
                      );
                    }

                    return (
                      <div className="space-y-3.5 animate-in fade-in duration-200">
                        {/* Cost & Investment Summary */}
                        <div className="bg-neutral-900 text-white p-4 rounded-2xl space-y-3 shadow-md">
                          <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
                            <span className="text-[10px] font-black uppercase tracking-wider text-[#F97316] flex items-center space-x-1.5">
                              <Scale className="w-3.5 h-3.5" />
                              <span>Custos Calculados</span>
                            </span>
                            <span className="text-[11px] text-neutral-400 font-medium">
                              Total investido:{" "}
                              <strong className="text-white font-mono">
                                {formatCurrencyValue(totalInvested)}
                              </strong>
                            </span>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-left">
                            <div className="bg-neutral-800/90 p-2.5 rounded-xl border border-neutral-700/50">
                              <span className="text-[9px] font-bold text-neutral-400 uppercase block">
                                Custo Base /{evalUnit}
                              </span>
                              <span className="text-xs font-black text-white font-mono block mt-0.5">
                                {formatCurrencyValue(baseCostPerUnit)}
                              </span>
                              <span className="text-[9px] text-neutral-400 block truncate">
                                {costNum} ÷ {qtyNum}
                              </span>
                            </div>

                            <div className="bg-neutral-800/90 p-2.5 rounded-xl border border-neutral-700/50">
                              <span className="text-[9px] font-bold text-neutral-400 uppercase block">
                                Despesa /{evalUnit}
                              </span>
                              <span
                                className={`text-xs font-black font-mono block mt-0.5 ${expenseNum > 0 ? "text-amber-400" : "text-neutral-400"}`}
                              >
                                {formatCurrencyValue(qtyNum > 0 ? expenseNum / qtyNum : 0)}
                              </span>
                              <span className="text-[9px] text-neutral-400 block truncate">
                                {expenseNum > 0 ? `${expenseNum} ÷ ${qtyNum}` : "Sem despesa"}
                              </span>
                            </div>

                            <div className="bg-neutral-800/90 p-2.5 rounded-xl border border-[#F97316]/40 col-span-2 sm:col-span-1">
                              <span className="text-[9px] font-bold text-[#F97316] uppercase block">
                                Custo Real /{evalUnit}
                              </span>
                              <span className="text-xs font-black text-amber-300 font-mono block mt-0.5">
                                {formatCurrencyValue(realCostPerUnit)}
                              </span>
                              <span className="text-[9px] text-neutral-400 block truncate">
                                Base + Despesas
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Pricing Suggestions (Clickable!) */}
                        <div className="space-y-1.5">
                          <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider block">
                            Sugestões de Preço de Venda{" "}
                            <span className="lowercase font-normal text-neutral-400">
                              (toque para aplicar)
                            </span>
                            :
                          </span>
                          <div className="grid grid-cols-3 gap-2">
                            <button
                              type="button"
                              onClick={() => setEvalSellingPrice(priceMin.toString())}
                              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer active:scale-95 ${
                                sellingPriceNum === priceMin
                                  ? "bg-orange-500 text-white border-orange-500 shadow-xs"
                                  : "bg-white hover:bg-orange-50 border-neutral-200 text-neutral-800"
                              }`}
                            >
                              <span
                                className={`text-[9px] font-bold uppercase block ${sellingPriceNum === priceMin ? "text-orange-100" : "text-neutral-400"}`}
                              >
                                Mínimo (+20%)
                              </span>
                              <span className="text-xs font-black font-mono block mt-0.5">
                                {formatCurrencyValue(priceMin)}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setEvalSellingPrice(priceRec.toString())}
                              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer active:scale-95 ${
                                sellingPriceNum === priceRec
                                  ? "bg-[#16A34A] text-white border-[#16A34A] shadow-xs"
                                  : "bg-emerald-50/70 hover:bg-emerald-100/70 border-emerald-200 text-emerald-900"
                              }`}
                            >
                              <span
                                className={`text-[9px] font-bold uppercase block ${sellingPriceNum === priceRec ? "text-emerald-100" : "text-emerald-600"}`}
                              >
                                Recomendado (+40%)
                              </span>
                              <span className="text-xs font-black font-mono block mt-0.5">
                                {formatCurrencyValue(priceRec)}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setEvalSellingPrice(priceMax.toString())}
                              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer active:scale-95 ${
                                sellingPriceNum === priceMax
                                  ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                                  : "bg-white hover:bg-blue-50 border-neutral-200 text-neutral-800"
                              }`}
                            >
                              <span
                                className={`text-[9px] font-bold uppercase block ${sellingPriceNum === priceMax ? "text-blue-100" : "text-neutral-400"}`}
                              >
                                Maior Margem (+70%)
                              </span>
                              <span className="text-xs font-black font-mono block mt-0.5">
                                {formatCurrencyValue(priceMax)}
                              </span>
                            </button>
                          </div>
                        </div>

                        {/* Analysis Breakdown with Selected Selling Price */}
                        {sellingPriceNum > 0 && (
                          <div className="space-y-3 pt-1">
                            {/* Comparison Strip */}
                            <div className="bg-neutral-50 p-3.5 rounded-2xl border border-neutral-200/80 space-y-2">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-neutral-500 font-medium">
                                  Comparativo Unitário:
                                </span>
                                <span className="font-bold font-mono text-neutral-800">
                                  {formatCurrencyValue(realCostPerUnit)}{" "}
                                  <span className="text-neutral-400 text-[10px]">custo</span> ➔{" "}
                                  {formatCurrencyValue(sellingPriceNum)}{" "}
                                  <span className="text-neutral-400 text-[10px]">venda</span>
                                </span>
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-neutral-200/60 text-left">
                                <div className="bg-white p-2 rounded-xl border border-neutral-100">
                                  <span className="text-[9px] font-bold text-neutral-400 uppercase block">
                                    Lucro /{evalUnit}
                                  </span>
                                  <span
                                    className={`text-xs font-black font-mono block mt-0.5 ${profitPerUnit >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}
                                  >
                                    {profitPerUnit > 0 ? "+" : ""}
                                    {formatCurrencyValue(profitPerUnit)}
                                  </span>
                                </div>

                                <div className="bg-white p-2 rounded-xl border border-neutral-100">
                                  <span className="text-[9px] font-bold text-neutral-400 uppercase block">
                                    Margem
                                  </span>
                                  <span
                                    className={`text-xs font-black font-mono block mt-0.5 ${profitMargin >= 20 ? "text-[#16A34A]" : profitMargin > 0 ? "text-amber-600" : "text-[#DC2626]"}`}
                                  >
                                    {profitMargin.toFixed(1)}%
                                  </span>
                                </div>

                                <div className="bg-white p-2 rounded-xl border border-neutral-100">
                                  <span className="text-[9px] font-bold text-neutral-400 uppercase block">
                                    Total Venda
                                  </span>
                                  <span className="text-xs font-black text-neutral-800 font-mono block mt-0.5">
                                    {formatCurrencyValue(potentialRevenue)}
                                  </span>
                                </div>

                                <div className="bg-white p-2 rounded-xl border border-neutral-100">
                                  <span className="text-[9px] font-bold text-neutral-400 uppercase block">
                                    Lucro Total
                                  </span>
                                  <span
                                    className={`text-xs font-black font-mono block mt-0.5 ${estimatedProfit >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}
                                  >
                                    {estimatedProfit > 0 ? "+" : ""}
                                    {formatCurrencyValue(estimatedProfit)}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Recommendation Verdict Box */}
                            {(() => {
                              if (estimatedProfit <= 0 || profitMargin <= 0) {
                                return (
                                  <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl flex items-start space-x-2.5 animate-fade-in">
                                    <AlertCircle className="w-5 h-5 text-[#DC2626] shrink-0 mt-0.5" />
                                    <div>
                                      <h4 className="text-xs font-black text-[#DC2626] uppercase tracking-wide">
                                        🔴 Veredito: Não Recomendado
                                      </h4>
                                      <p className="text-xs text-red-800 mt-0.5 font-medium leading-relaxed">
                                        Não recomendado. Com este custo e este preço de venda, o
                                        produto poderá gerar prejuízo.
                                      </p>
                                    </div>
                                  </div>
                                );
                              }

                              if (profitMargin < 20) {
                                return (
                                  <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-2xl flex items-start space-x-2.5 animate-fade-in">
                                    <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                                    <div>
                                      <h4 className="text-xs font-black text-amber-800 uppercase tracking-wide">
                                        🟡 Veredito: Atenção / Margem Baixa
                                      </h4>
                                      <p className="text-xs text-amber-900 mt-0.5 font-medium leading-relaxed">
                                        Atenção. A margem de lucro é baixa. Avalie o preço de compra
                                        antes de avançar.
                                      </p>
                                    </div>
                                  </div>
                                );
                              }

                              return (
                                <div className="p-3.5 bg-emerald-50 border border-emerald-300 rounded-2xl flex items-start space-x-2.5 animate-fade-in">
                                  <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0 mt-0.5" />
                                  <div>
                                    <h4 className="text-xs font-black text-[#16A34A] uppercase tracking-wide">
                                      🟢 Veredito: Boa Oportunidade
                                    </h4>
                                    <p className="text-xs text-emerald-900 mt-0.5 font-medium leading-relaxed">
                                      Boa oportunidade. Este produto apresenta uma margem de lucro
                                      saudável.
                                    </p>
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Modal Actions Footer */}
                <div className="pt-3.5 border-t border-neutral-100 mt-4 shrink-0 flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEvalProductName("");
                      setEvalTotalCost("");
                      setEvalQuantity("");
                      setEvalUnit("unidade");
                      setEvalExpense("");
                      setEvalSellingPrice("");
                    }}
                    className="py-2.5 px-3 rounded-xl bg-neutral-100 hover:bg-neutral-200 text-neutral-600 font-bold text-xs cursor-pointer transition-colors"
                  >
                    Limpar
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const costNum = parseFloat(evalTotalCost) || 0;
                      const qtyNum = parseFloat(evalQuantity) || 0;
                      if (costNum > 0 && qtyNum > 0) {
                        const currentProductsCount = rawProducts.filter(
                          (p) => !p.deleted && p.bancaId === activeBanca.id,
                        ).length;
                        const prodValidation = validateAccountOperation(
                          user,
                          "create_product",
                          currentProductsCount,
                          isOwner,
                          ownerHasActivePlan,
                          activeBanca.ownerCancellationReason || activeBanca.lastCancellationReason,
                        );
                        if (!prodValidation.allowed) {
                          triggerProcessing(prodValidation.message, 4500, "warning");
                          if (isOwner && onViewPlans) onViewPlans();
                          return;
                        }

                        setPName(evalProductName);
                        setPQty(evalQuantity);
                        setPUnit(evalUnit);
                        setPCost(evalTotalCost);
                        setPExpense(evalExpense);
                        setPPrice(evalSellingPrice);
                        setShowPurchaseEvaluator(false);
                        setShowAddModal(true);
                      } else {
                        setShowPurchaseEvaluator(false);
                      }
                    }}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#F97316] hover:bg-[#F97316]/90 text-white font-bold text-xs cursor-pointer transition-all shadow-sm flex items-center justify-center space-x-1.5"
                  >
                    <span>Transferir para Novo Cadastro</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* REPLENISH STOCK DIALOG */}
      <AnimatePresence>
        {replenishProduct && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
            >
              <div className="absolute inset-0" onClick={() => setReplenishProduct(null)}></div>
              <motion.div
                initial={{ scale: 0.95 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0.95 }}
                className="bg-white rounded-3xl p-6 w-full max-w-sm relative z-10 shadow-xl border border-neutral-100 text-left"
                id="replenish-modal"
              >
                <h3 className="text-md font-bold text-neutral-800 mb-2 flex items-center space-x-2">
                  <PlusCircle className="w-5 h-5 text-[#F97316]" />
                  <span>Aumentar Estoque</span>
                </h3>
                <p className="text-xs text-neutral-400 leading-normal mb-4">
                  Adicione estoque físico extra para{" "}
                  <strong className="text-neutral-700">{replenishProduct.name}</strong> (Quantidade
                  atual: {formatQty(replenishProduct.quantity, user?.country)}{" "}
                  {replenishProduct.unit}).
                </p>

                <form onSubmit={handleReplenishSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="rep-qty"
                      className="block text-xs font-bold text-neutral-400 uppercase tracking-wider mb-1"
                    >
                      Quantidade a Adicionar
                    </label>
                    <div className="relative rounded-xl flex items-center">
                      <input
                        id="rep-qty"
                        type="number"
                        step="any"
                        required
                        min="0.1"
                        placeholder="Ex: 10"
                        value={replenishQty}
                        onChange={(e) => setReplenishQty(e.target.value)}
                        className="block w-full px-4 py-3 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-bold"
                      />
                      <span className="absolute right-4 font-bold text-neutral-400 text-xs uppercase">
                        {replenishProduct.unit}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="rep-val"
                      className="block text-xs font-bold text-neutral-400 uppercase tracking-wider mb-1"
                    >
                      Quanto investiu nesta nova compra? (Opcional)
                    </label>
                    <div className="relative rounded-xl flex items-center">
                      <input
                        id="rep-val"
                        type="number"
                        step="any"
                        min="0"
                        placeholder={`Ex: 500 (Opcional)`}
                        value={replenishValue}
                        onChange={(e) => setReplenishValue(e.target.value)}
                        className="block w-full px-4 py-3 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-mono font-bold"
                      />
                      <span className="absolute right-4 font-bold text-neutral-400 text-xs">
                        {localeConfig.currencySymbol}
                      </span>
                    </div>
                  </div>

                  {parseFloat(replenishQty) > 0 &&
                    (() => {
                      const qtyToAdd = parseFloat(replenishQty) || 0;
                      const valOfNewPurchase =
                        replenishValue.trim() !== "" ? parseFloat(replenishValue) : null;
                      const { newQty, newUnitCost } = calculateReplenishedWeightedCost(
                        replenishProduct.quantity,
                        replenishProduct.purchasePrice || 0,
                        qtyToAdd,
                        valOfNewPurchase,
                      );

                      return (
                        <div className="bg-neutral-50 p-3.5 rounded-xl border border-neutral-200/80 space-y-2 text-xs">
                          <div className="flex justify-between items-center text-neutral-600">
                            <span>Novo Estoque Total:</span>
                            <strong className="text-neutral-800 font-bold">
                              {formatQty(newQty, user?.country)} {replenishProduct.unit}
                            </strong>
                          </div>
                          <div className="flex justify-between items-center text-neutral-600">
                            <span>Novo Custo Unitário Médio:</span>
                            <strong className="text-neutral-800 font-mono font-bold">
                              {formatCurrencyValue(newUnitCost)}
                            </strong>
                          </div>
                        </div>
                      );
                    })()}

                  <div className="flex space-x-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setReplenishProduct(null)}
                      className="flex-1 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 font-bold py-3 rounded-xl transition-all text-xs cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="flex-1 bg-[#F97316] text-white font-bold py-3 rounded-xl transition-all text-xs cursor-pointer shadow-sm shadow-[#F97316]/25"
                    >
                      Confirmar Entrada
                    </button>
                  </div>
                </form>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* DECREASE STOCK DIALOG */}
      <AnimatePresence>
        {decreaseProduct && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
            >
              <div className="absolute inset-0" onClick={() => setDecreaseProduct(null)}></div>
              <motion.div
                initial={{ scale: 0.95 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0.95 }}
                className="bg-white rounded-3xl p-6 w-full max-w-sm sm:max-w-md relative z-10 shadow-xl border border-neutral-100 text-left"
                id="decrease-modal"
              >
                <h3 className="text-md font-bold text-neutral-800 mb-2 flex items-center space-x-2">
                  <MinusCircle className="w-5 h-5 text-[#DC2626]" />
                  <span>Diminuir Estoque</span>
                </h3>
                <p className="text-xs text-neutral-400 leading-normal mb-4">
                  Retire quantidades do estoque de{" "}
                  <strong className="text-neutral-700">{decreaseProduct.name}</strong>. O
                  investimento e os lucros serão reduzidos proporcionalmente de forma automática.
                </p>

                <div className="bg-neutral-50 p-3 rounded-2xl border border-neutral-200/70 mb-4 flex items-center justify-between text-xs">
                  <span className="text-neutral-500 font-medium">Estoque Físico Atual:</span>
                  <span className="font-black text-neutral-800 font-mono text-sm">
                    {formatQty(decreaseProduct.quantity, user?.country)} {decreaseProduct.unit}
                  </span>
                </div>

                <form onSubmit={handleDecreaseSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="dec-qty"
                      className="block text-xs font-bold text-neutral-700 uppercase tracking-wider mb-1"
                    >
                      Quantas quantidades deseja retirar do estoque? *
                    </label>
                    <div className="relative rounded-xl flex items-center">
                      <input
                        id="dec-qty"
                        type="number"
                        step="any"
                        required
                        min="0.01"
                        max={decreaseProduct.quantity}
                        placeholder="Ex: 5"
                        value={decreaseQty}
                        onChange={(e) => setDecreaseQty(e.target.value)}
                        className="block w-full px-4 py-3 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-bold"
                      />
                      <span className="absolute right-4 font-bold text-neutral-400 text-xs uppercase">
                        {decreaseProduct.unit}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="dec-reason"
                      className="block text-xs font-bold text-neutral-700 uppercase tracking-wider mb-1"
                    >
                      Motivo da Retirada (Opcional)
                    </label>
                    <input
                      id="dec-reason"
                      type="text"
                      placeholder="Ex: Quebra, avaria, consumo próprio, devolução..."
                      value={decreaseReason}
                      onChange={(e) => setDecreaseReason(e.target.value)}
                      className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-xs"
                    />
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {["Quebra/Avaria", "Consumo Próprio", "Validade", "Ajuste de Balanço"].map(
                        (tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setDecreaseReason(tag)}
                            className="text-[10px] bg-neutral-100 hover:bg-neutral-200 text-neutral-600 px-2 py-0.5 rounded-md font-medium cursor-pointer transition-colors"
                          >
                            {tag}
                          </button>
                        ),
                      )}
                    </div>
                  </div>

                  {parseFloat(decreaseQty) > 0 &&
                    (() => {
                      const qtyToRemove = parseFloat(decreaseQty) || 0;
                      const currentQty = decreaseProduct.quantity;
                      const currentUnitCost = decreaseProduct.purchasePrice || 0;
                      const currentBaseInv =
                        decreaseProduct.baseInvestment !== undefined &&
                        decreaseProduct.baseInvestment > 0
                          ? decreaseProduct.baseInvestment
                          : roundAmount(currentQty * currentUnitCost);
                      const currentExp = decreaseProduct.expense || 0;

                      const result = calculateDecreasedStock(
                        currentQty,
                        currentUnitCost,
                        qtyToRemove,
                        decreaseProduct.sellingPrice,
                        currentBaseInv,
                        currentExp,
                      );

                      return (
                        <div className="bg-orange-50/60 p-3.5 rounded-2xl border border-orange-200/80 space-y-2 text-xs">
                          <div className="flex justify-between items-center text-neutral-600">
                            <span>Novo Estoque Restante:</span>
                            <strong className="text-neutral-800 font-bold">
                              {formatQty(result.newQty, user?.country)} {decreaseProduct.unit}
                            </strong>
                          </div>
                          <div className="flex justify-between items-center text-neutral-600">
                            <span>Investimento Deduzido:</span>
                            <strong className="text-[#DC2626] font-mono font-bold">
                              -{formatCurrencyValue(result.deductedInvestment)}
                            </strong>
                          </div>
                          <div className="flex justify-between items-center text-neutral-600">
                            <span>Investimento Restante:</span>
                            <strong className="text-neutral-800 font-mono font-bold">
                              {formatCurrencyValue(result.newBaseInvestment)}
                            </strong>
                          </div>
                          <div className="flex justify-between items-center text-neutral-600 border-t border-orange-200/60 pt-1.5">
                            <span>Lucro Potencial Restante:</span>
                            <strong
                              className={`font-mono font-bold ${result.remainingPotentialProfit >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}
                            >
                              {formatCurrencyValue(result.remainingPotentialProfit)}
                            </strong>
                          </div>
                        </div>
                      );
                    })()}

                  <div className="flex space-x-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setDecreaseProduct(null)}
                      className="flex-1 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 font-bold py-3 rounded-xl transition-all text-xs cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="flex-1 bg-[#DC2626] text-white font-bold py-3 rounded-xl transition-all text-xs cursor-pointer shadow-sm shadow-red-200"
                    >
                      Confirmar Redução
                    </button>
                  </div>
                </form>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* EDIT PRODUCT DIALOG */}
      <AnimatePresence>
        {editProduct && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 md:p-6 z-50 overflow-y-auto"
            >
              <div className="absolute inset-0" onClick={() => setEditProduct(null)}></div>
              <motion.div
                initial={{ scale: 0.95, y: 30, opacity: 0 }}
                animate={{ scale: 1, y: 0, opacity: 1 }}
                exit={{ scale: 0.95, y: 30, opacity: 0 }}
                className="bg-white rounded-3xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] w-full max-w-md md:max-w-2xl lg:max-w-3xl max-h-[90dvh] flex flex-col relative z-10 shadow-2xl border border-neutral-100 my-auto"
                id="edit-product-modal-container"
              >
                <div className="flex items-center justify-between border-b border-neutral-100 pb-3 mb-4 shrink-0">
                  <h3 className="text-md font-bold text-neutral-800 flex items-center space-x-2">
                    <Edit2 className="w-5 h-5 text-[#F97316]" />
                    <span>Editar Produto</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditProduct(null)}
                    className="p-1 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-600 cursor-pointer transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <form
                  onSubmit={handleEditProductSubmit}
                  className="flex-1 overflow-y-auto space-y-4 pr-1"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div className="md:col-span-2">
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="edit-name"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Nome do produto *
                        </label>
                        {renderFieldHelp("name")}
                      </div>
                      {renderFieldHelpBox("name")}
                      <input
                        id="edit-name"
                        type="text"
                        required
                        placeholder="Ex: Sal Nacional 1kg"
                        value={pName}
                        onChange={(e) => setPName(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-semibold"
                      />
                    </div>

                    <div>
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="edit-qty"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Quantidade comprada *
                        </label>
                        {renderFieldHelp("qty")}
                      </div>
                      {renderFieldHelpBox("qty")}
                      <input
                        id="edit-qty"
                        type="number"
                        step="any"
                        required
                        min="0"
                        placeholder="Ex: 20"
                        value={pQty}
                        onChange={(e) => setPQty(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-bold"
                      />
                    </div>

                    <div>
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="edit-unit"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Unidade de medida *
                        </label>
                        {renderFieldHelp("unit")}
                      </div>
                      {renderFieldHelpBox("unit")}
                      <select
                        id="edit-unit"
                        value={pUnit}
                        onChange={(e) => setPUnit(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-bold bg-white"
                      >
                        {activeUnits.map((unit) => (
                          <option key={unit.id} value={unit.id}>
                            {unit.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="edit-cost"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Investimento total *
                        </label>
                        {renderFieldHelp("cost")}
                      </div>
                      {renderFieldHelpBox("cost")}
                      <input
                        id="edit-cost"
                        type="number"
                        step="any"
                        required
                        min="0"
                        placeholder={`Ex: 600 ${localeConfig.currencySymbol}`}
                        value={pCost}
                        onChange={(e) => setPCost(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-mono font-bold"
                      />
                    </div>

                    <div>
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="edit-expense"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Despesas adicionais
                        </label>
                        {renderFieldHelp("expense")}
                      </div>
                      {renderFieldHelpBox("expense")}
                      <input
                        id="edit-expense"
                        type="number"
                        step="any"
                        min="0"
                        placeholder={`Ex: 100 ${localeConfig.currencySymbol} (opcional)`}
                        value={pExpense}
                        onChange={(e) => setPExpense(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-mono font-bold"
                      />
                    </div>

                    <div>
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="edit-price"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Preço de venda *
                        </label>
                        {renderFieldHelp("price")}
                      </div>
                      {renderFieldHelpBox("price")}
                      <input
                        id="edit-price"
                        type="number"
                        step="any"
                        required
                        min="0"
                        placeholder={`Ex: 60 ${localeConfig.currencySymbol}`}
                        value={pPrice}
                        onChange={(e) => setPPrice(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-mono font-bold"
                      />
                    </div>

                    <div>
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="edit-barcode"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Código de barras
                        </label>
                        {renderFieldHelp("barcode")}
                      </div>
                      {renderFieldHelpBox("barcode")}
                      <div className="flex gap-2">
                        <input
                          id="edit-barcode"
                          type="text"
                          placeholder="Ler ou digitar código"
                          value={pBarcode || ""}
                          onChange={(e) => setPBarcode(e.target.value)}
                          className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setScannerTarget("edit_form");
                            setIsScannerOpen(true);
                          }}
                          className="p-2.5 bg-neutral-100 hover:bg-[#F97316]/10 text-neutral-600 hover:text-[#F97316] rounded-xl cursor-pointer transition-colors shrink-0"
                          title="Escanear com a Câmara"
                        >
                          <Barcode className="w-5 h-5" />
                        </button>
                      </div>
                    </div>

                    <div className="md:col-span-2">
                      <div className="flex items-center mb-1">
                        <label
                          htmlFor="edit-min-stock"
                          className="block text-xs font-bold text-neutral-700 uppercase tracking-wider"
                        >
                          Estoque mínimo
                        </label>
                        {renderFieldHelp("minStock")}
                      </div>
                      {renderFieldHelpBox("minStock")}
                      <input
                        id="edit-min-stock"
                        type="number"
                        min="0"
                        placeholder="Ex: 5"
                        value={pMinStock}
                        onChange={(e) => setPMinStock(e.target.value)}
                        className="block w-full px-4 py-2.5 border border-neutral-200 rounded-xl text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-bold"
                      />
                    </div>
                  </div>

                  {/* Real-time Calculation Breakdown Card */}
                  {(parseFloat(pQty) > 0 ||
                    parseFloat(pCost) > 0 ||
                    parseFloat(pPrice) > 0 ||
                    parseFloat(pExpense) > 0) &&
                    (() => {
                      const summary = calculateLotSummary(pQty, pCost, pPrice, pExpense);

                      return (
                        <div
                          className={`rounded-2xl p-4 border transition-all ${summary.isLoss ? "bg-red-50/90 border-red-200" : "bg-emerald-50/90 border-emerald-200/80"} space-y-3`}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center space-x-1.5 text-xs font-bold text-neutral-700">
                              <Info className="w-4 h-4 text-[#F97316]" />
                              <span>
                                {summary.isLoss
                                  ? "Prejuízo Total Esperado:"
                                  : "Lucro Total Esperado:"}
                              </span>
                            </div>
                            <span
                              className={`text-xl font-black font-mono ${summary.isLoss ? "text-[#DC2626]" : "text-[#16A34A]"}`}
                            >
                              {summary.expectedTotalProfit > 0 ? "+" : ""}
                              {formatCurrencyValue(summary.expectedTotalProfit)}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 pt-2 border-t border-neutral-200/60">
                            <div className="bg-white/95 p-2.5 rounded-xl border border-neutral-100 shadow-2xs">
                              <span className="text-[10px] font-bold text-neutral-400 uppercase block truncate">
                                Venda Possível
                              </span>
                              <span className="text-xs font-black text-neutral-800 font-mono block mt-0.5">
                                {formatCurrencyValue(summary.potentialRevenue)}
                              </span>
                              <span className="text-[9px] text-neutral-400 block truncate">
                                {summary.quantity} × {formatCurrencyValue(summary.unitSellingPrice)}
                              </span>
                            </div>

                            <div className="bg-white/95 p-2.5 rounded-xl border border-neutral-100 shadow-2xs">
                              <span className="text-[10px] font-bold text-neutral-400 uppercase block truncate">
                                Investimento
                              </span>
                              <span className="text-xs font-black text-neutral-800 font-mono block mt-0.5">
                                {formatCurrencyValue(summary.totalInvestment)}
                              </span>
                              <span className="text-[9px] text-neutral-400 block truncate">
                                Compra de {summary.quantity} {pUnit}
                              </span>
                            </div>

                            <div className="bg-white/95 p-2.5 rounded-xl border border-neutral-100 shadow-2xs">
                              <span className="text-[10px] font-bold text-neutral-400 uppercase block truncate">
                                Despesas Extras
                              </span>
                              <span
                                className={`text-xs font-black font-mono block mt-0.5 ${summary.expense > 0 ? "text-[#DC2626]" : "text-neutral-800"}`}
                              >
                                {formatCurrencyValue(summary.expense)}
                              </span>
                              <span className="text-[9px] text-neutral-400 block truncate">
                                Transporte / Entrega
                              </span>
                            </div>

                            <div className="bg-white/95 p-2.5 rounded-xl border border-neutral-100 shadow-2xs">
                              <span className="text-[10px] font-bold text-neutral-400 uppercase block truncate">
                                Custo Real /{pUnit}
                              </span>
                              <span className="text-xs font-black text-neutral-800 font-mono block mt-0.5">
                                {formatCurrencyValue(summary.unitCost)}
                              </span>
                              <span className="text-[9px] text-neutral-400 block truncate">
                                {summary.totalCostOfLot > 0 && summary.quantity > 0
                                  ? `${summary.totalCostOfLot} ÷ ${summary.quantity}`
                                  : "0"}
                              </span>
                            </div>

                            <div className="bg-white/95 p-2.5 rounded-xl border border-neutral-100 shadow-2xs">
                              <span className="text-[10px] font-bold text-neutral-400 uppercase block truncate">
                                {summary.unitProfit >= 0 ? "Lucro" : "Prejuízo"} /{pUnit}
                              </span>
                              <span
                                className={`text-xs font-black font-mono block mt-0.5 ${summary.unitProfit >= 0 ? "text-[#16A34A]" : "text-[#DC2626]"}`}
                              >
                                {summary.unitProfit > 0 ? "+" : ""}
                                {formatCurrencyValue(summary.unitProfit)}
                              </span>
                              <span className="text-[9px] text-neutral-400 block truncate">
                                {summary.unitCost > 0
                                  ? `${summary.unitSellingPrice} - ${summary.unitCost}`
                                  : "0"}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                  <div className="flex space-x-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditProduct(null)}
                      className="flex-1 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 font-bold py-3 rounded-xl transition-all text-xs cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="flex-1 bg-[#F97316] text-white font-bold py-3 rounded-xl transition-all text-xs cursor-pointer shadow-sm shadow-[#F97316]/25"
                    >
                      Guardar Alterações
                    </button>
                  </div>
                </form>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* DELETE SAFETY DIALOG */}
      <AnimatePresence>
        {deleteProduct && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
            >
              <div className="absolute inset-0" onClick={() => setDeleteProduct(null)}></div>
              <motion.div
                initial={{ scale: 0.95 }}
                animate={{ scale: 1 }}
                exit={{ scale: 0.95 }}
                className="bg-white rounded-3xl p-6 w-full max-w-sm relative z-10 shadow-xl border border-neutral-100 text-left"
                id="delete-confirm-dialog"
              >
                <div className="w-12 h-12 bg-red-100 text-[#DC2626] rounded-full flex items-center justify-center mb-4">
                  <AlertCircle className="w-6 h-6" />
                </div>

                <h3 className="text-md font-bold text-neutral-800 mb-2">
                  Eliminar {deleteProduct.name}?
                </h3>
                <p className="text-xs text-neutral-400 leading-relaxed mb-6">
                  Esta ação é irreversível. O produto será removido permanentemente do estoque e não
                  poderá vender esta referência. Históricos de vendas anteriores associados serão
                  mantidos por motivos de contabilidade.
                </p>

                <div className="flex space-x-2">
                  <button
                    type="button"
                    onClick={() => setDeleteProduct(null)}
                    className="flex-1 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 font-bold py-3.5 rounded-xl transition-all text-xs cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    id="confirm-delete-btn"
                    onClick={handleDeleteConfirm}
                    className="flex-1 bg-[#DC2626] text-white font-bold py-3.5 rounded-xl transition-all text-xs cursor-pointer shadow-sm shadow-red-200"
                  >
                    Eliminar Produto
                  </button>
                </div>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* HISTÓRICO DE REPOSIÇÕES DO PRODUTO MODAL */}
      <AnimatePresence>
        {historyProduct && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto"
            >
              <div className="absolute inset-0" onClick={() => setHistoryProduct(null)}></div>
              <motion.div
                initial={{ y: 20, opacity: 0, scale: 0.95 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: 20, opacity: 0, scale: 0.95 }}
                className="bg-white rounded-3xl p-5 sm:p-6 w-full max-w-lg relative z-10 shadow-2xl border border-neutral-100 my-auto text-left"
              >
                <div className="flex items-center justify-between border-b border-neutral-100 pb-3 mb-4">
                  <div className="flex items-center space-x-2">
                    <div className="w-9 h-9 rounded-xl bg-orange-50 text-[#F97316] flex items-center justify-center font-bold">
                      <History className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-md font-bold text-neutral-800">{historyProduct.name}</h3>
                      <p className="text-xs text-neutral-400">Histórico de Reposições de Estoque</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setHistoryProduct(null)}
                    className="p-1 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-600 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="max-h-[60vh] overflow-y-auto pr-1 space-y-3">
                  {(() => {
                    const productReplenishments = historyLogs
                      .filter((log) => {
                        if (log.type === "reposicao_estoque") {
                          if (log.replenishmentDetails?.productId === historyProduct.id)
                            return true;
                          if (
                            log.replenishmentDetails?.productName.toLowerCase() ===
                            historyProduct.name.toLowerCase()
                          )
                            return true;
                        }
                        if (log.title.includes("Stock") || log.type === "ajuste") {
                          return log.description
                            .toLowerCase()
                            .includes(historyProduct.name.toLowerCase());
                        }
                        return false;
                      })
                      .sort(
                        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
                      );

                    if (productReplenishments.length === 0) {
                      return (
                        <div className="p-8 text-center bg-neutral-50 rounded-2xl border border-dashed border-neutral-200">
                          <Package className="w-8 h-8 text-neutral-300 mx-auto mb-2" />
                          <p className="text-xs font-bold text-neutral-600">
                            Nenhuma reposição registrada
                          </p>
                          <p className="text-[11px] text-neutral-400 mt-1">
                            Sempre que reposicionar estoque para este artigo, o evento será exibido
                            aqui.
                          </p>
                        </div>
                      );
                    }

                    return productReplenishments.map((log, idx) => {
                      const formattedDate =
                        safeFormatDate(log.timestamp, "pt-MZ", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                        }) || "";
                      const formattedTime =
                        safeFormatTime(log.timestamp, "pt-MZ", {
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                        }) || "";
                      const details = log.replenishmentDetails;

                      return (
                        <div
                          key={log.id || idx}
                          className="bg-neutral-50 border border-neutral-100 rounded-2xl p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className="text-[#F97316] flex items-center space-x-1">
                              <PackageCheck className="w-4 h-4" />
                              <span>
                                +{details ? formatQty(details.quantityAdded, user?.country) : ""}{" "}
                                {details ? details.unit : historyProduct.unit}
                              </span>
                            </span>
                            <span className="text-neutral-400 font-mono text-[10px]">
                              {formattedDate} às {formattedTime}
                            </span>
                          </div>
                          <p className="text-xs text-neutral-600 leading-relaxed">
                            {formatDecimalsInText(log.description, user?.country)}
                          </p>
                          {log.amount > 0 && (
                            <div className="text-[11px] font-mono text-neutral-500 font-bold border-t border-neutral-200/50 pt-1 flex justify-between">
                              <span>Valor de Compra:</span>
                              <span className="text-neutral-800">
                                {formatCurrencyWithSymbol(log.amount, user?.country)}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    });
                  })()}
                </div>

                <div className="mt-5 pt-3 border-t border-neutral-100 flex justify-end">
                  <button
                    onClick={() => setHistoryProduct(null)}
                    className="w-full bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-bold py-2.5 rounded-xl text-xs cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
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
        title={scannerTarget === "search" ? "Pesquisar pelo Código" : "Escanear Código de Barras"}
      />
    </div>
  );
}
