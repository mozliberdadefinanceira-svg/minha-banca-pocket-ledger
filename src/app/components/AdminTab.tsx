import { Button } from "@/components/ui/button";
import { useState, useEffect, useMemo } from "react";
import {
  Users,
  ShieldAlert,
  Search,
  X,
  CheckCircle2,
  AlertCircle,
  Calendar,
  Phone,
  HelpCircle,
  Clock,
  Settings2,
  FileText,
  Check,
  Sparkles,
  Coins,
  Trash2,
  Copy,
  Share2,
  Bell,
  Eye,
  SlidersHorizontal,
  ChevronDown,
  Info,
  History,
  Activity,
  Wifi,
  RefreshCw,
  AlertTriangle,
  XCircle,
} from "lucide-react";
import { doc, onSnapshot, collection, getDocs, query, where } from "@/app/shims/firestore";
import {
  getAllUsersFromCloud,
  getAllReceiptsFromCloud,
  adminUpdateUserBlockInCloud,
  db as firestoreDb,
  auth,
  ensureFirebaseAuth,
  handleFirestoreError,
  isQuotaError,
  OperationType,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  getDocWithTimeout,
  getDocsWithTimeout,
} from "../firebase";
import { safeLocalStorage } from "../lib/safeStorage";
import CheckoutSettingsTab from "./CheckoutSettingsTab";
import { User } from "../types";
import { ADMIN_PHONE } from "../lib/country";
import { triggerProcessing } from "../lib/processing";
import { calculateRenewalExpiry } from "../services/subscriptionService";
import {
  safeParseDate,
  safeFormatDate,
  safeFormatDateTime,
  safeFormatTime,
} from "../lib/dateUtils";
import {
  getSubscriptionDetails,
  getUserAccountState,
  getPlanDetails,
} from "../services/subscriptionUtils";
import {
  processPartnerRewardForPayment,
  reversePartnerRewardForPayment,
} from "../services/partnerService";
import PortalModal from "./PortalModal";
import { AdminLilasManagement } from "./AdminLilasManagement";
import {
  approveLilasPurchaseReceipt,
  rejectLilasPurchaseReceipt,
  formatLilas,
} from "../services/lilasService";
import {
  createOrUpdateSystemNotification,
  getStableNotificationId,
} from "../services/systemNotificationService";
import { deduplicateUsers } from "../lib/stringUtils";

interface AdminTabProps {
  user: User;
}

export default function AdminTab({ user: _user }: AdminTabProps) {
  const [subTab, setSubTab] = useState<
    "users" | "checkout" | "audits" | "preActivations" | "system" | "syncLogs" | "lilas"
  >("users");
  const [isAuthReady, setIsAuthReady] = useState(false);

  useEffect(() => {
    // Eagerly ensure Firebase authentication is ready in installed PWAs / standalone windows
    ensureFirebaseAuth()
      .then(() => setIsAuthReady(true))
      .catch((e) => console.warn("Admin ensureFirebaseAuth error:", e));

    const unsubAuth = auth.onAuthStateChanged((firebaseUser) => {
      if (firebaseUser) {
        setIsAuthReady(true);
      }
    });
    return () => unsubAuth();
  }, []);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending_payment":
        return (
          <span className="inline-flex items-center justify-center space-x-1 bg-neutral-100 text-neutral-600 px-2 py-1 rounded text-[9px] font-bold border border-neutral-200 text-center leading-tight">
            <span>Aguardando Envio</span>
          </span>
        );
      case "pending":
        return (
          <span className="inline-flex items-center justify-center space-x-1 bg-amber-50 text-amber-700 px-2 py-1 rounded text-[9px] font-bold border border-amber-100 text-center leading-tight">
            <span>Pendente (Manual)</span>
          </span>
        );
      case "pending_review":
        return (
          <span className="inline-flex items-center justify-center bg-primary text-primary-foreground px-3 py-2 rounded text-xs font-black border border-primary text-center">
            <span>PENDENTE • Revisão Manual</span>
          </span>
        );
      case "approved_ia":
        return (
          <span className="inline-flex items-center justify-center space-x-1 bg-green-50 text-green-700 px-2 py-1 rounded text-[9px] font-bold border border-green-100 text-center leading-tight">
            <span>Aprovado (IA)</span>
          </span>
        );
      case "rejected_ia":
        return (
          <span className="inline-flex items-center justify-center space-x-1 bg-red-50 text-red-700 px-2 py-1 rounded text-[9px] font-bold border border-red-100 text-center leading-tight">
            <span>Rejeitado (IA)</span>
          </span>
        );
      case "error":
        return (
          <span className="inline-flex items-center justify-center space-x-1 bg-rose-50 text-rose-700 px-2 py-1 rounded text-[9px] font-bold border border-rose-200 text-center leading-tight">
            <span>Erro na Análise</span>
          </span>
        );
      case "confirmed":
        return (
          <span className="inline-flex items-center justify-center space-x-1 bg-[#F97316]/10 text-[#F97316] px-2 py-1 rounded text-[9px] font-bold border border-[#F97316]/20 text-center leading-tight">
            <span>Confirmado (Admin)</span>
          </span>
        );
      case "cancelled":
        return (
          <span className="inline-flex items-center justify-center space-x-1 bg-neutral-800 text-neutral-200 px-2 py-1 rounded text-[9px] font-bold border border-neutral-700 text-center leading-tight">
            <span>Cancelado / Recusado</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center justify-center space-x-1 bg-neutral-100 text-neutral-600 px-2 py-1 rounded text-[9px] font-bold border border-neutral-200 text-center leading-tight">
            <span>{status}</span>
          </span>
        );
    }
  };

  // Zoom & Lightbox states
  const [zoomImageSrc, setZoomImageSrc] = useState<string | null>(null);
  const [zoomScale, setZoomScale] = useState<number>(1);
  const [zoomPosition, setZoomPosition] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDraggingZoom, setIsDraggingZoom] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setZoomImageSrc(null);
      }
    };
    if (zoomImageSrc) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [zoomImageSrc]);

  // Tab 1: Users State (cached for instant load without 0 count delay)
  const [users, setUsers] = useState<User[]>(() => {
    try {
      const cached = safeLocalStorage.getItem("admin_cached_users");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [loading, setLoading] = useState<boolean>(() => {
    try {
      const cached = safeLocalStorage.getItem("admin_cached_users");
      return !cached;
    } catch (e) {
      return true;
    }
  });
  const [_quotaExceeded, _setQuotaExceeded] = useState(false);
  const [_quotaErrorMessage, _setQuotaErrorMessage] = useState("");
  const [_currentPage, _setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<
    | "all"
    | "mz"
    | "br"
    | "active"
    | "expired"
    | "in_use"
    | "no_use"
    | "abandoned"
    | "activity_active"
    | "activity_low"
    | "blocked"
    | "noPlan"
    | "teste"
    | "mensal"
    | "anual"
    | "bianual"
    | "plano_ativo"
    | "plano_teste"
    | "pagamento_em_analise"
    | "aguardando_pagamento"
    | "novo_utilizador"
    | "plano_expirado"
  >("all");
  const [selectedUserForDetails, setSelectedUserForDetails] = useState<User | null>(null);
  const [detailsTab, setDetailsTab] = useState<
    "id" | "plan" | "activity" | "devices" | "onboarding"
  >("id");
  const [userToBlock, setUserToBlock] = useState<User | null>(null);
  const [blockReason, setBlockReason] = useState("");
  const [blockError, setBlockError] = useState("");
  const [copiedDemoLink, setCopiedDemoLink] = useState(false);

  // Tab 3: Receipt Audits State (cached for instant load)
  const [receipts, setReceipts] = useState<any[]>(() => {
    try {
      const cached = safeLocalStorage.getItem("admin_cached_receipts");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [receiptFilter, setReceiptFilter] = useState<
    "all" | "pending" | "approved_ia" | "confirmed" | "rejected_ia" | "error" | "cancelled"
  >("all");
  const [selectedReceipt, setSelectedReceipt] = useState<any | null>(null);
  const [selectedAuditUser, setSelectedAuditUser] = useState<any | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [showRejectDialog, setShowRejectDialog] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [adminNotesTemp, setAdminNotesTemp] = useState("");

  // Manual Plan Renewal Modal States
  const [userToRenew, setUserToRenew] = useState<User | null>(null);
  const [renewalPlan, setRenewalPlan] = useState<
    | "teste"
    | "teste_15"
    | "teste_30"
    | "mensal"
    | "trimestral"
    | "semestral"
    | "anual"
    | "bianual"
    | "custom"
  >("trimestral");
  const [customRenewalDays, setCustomRenewalDays] = useState<number>(90);
  const [renewalAdminNotes, setRenewalAdminNotes] = useState<string>("");
  const [isRenewing, setIsRenewing] = useState<boolean>(false);

  // Subscription Cancellation Modal States (Requirement 3 & 4)
  const [subscriptionToCancel, setSubscriptionToCancel] = useState<{
    user: Partial<User>;
    receipt?: any;
  } | null>(null);
  const [cancellationPreset, setCancellationPreset] = useState<string>("preset_3");
  const [cancellationReasonText, setCancellationReasonText] = useState<string>(
    "Não foi possível confirmar o recebimento do pagamento correspondente a esta assinatura. Por esse motivo, a assinatura foi cancelada.",
  );
  const [isConfirmingCancel, setIsConfirmingCancel] = useState<boolean>(false);
  const [cancellationLoading, setCancellationLoading] = useState<boolean>(false);
  const [cancellationError, setCancellationError] = useState<string>("");

  // Advanced Search & Sorting States
  const [advSearchCity, setAdvSearchCity] = useState("");
  const [advSearchPlan, setAdvSearchPlan] = useState("all");
  const [advSearchStatus, setAdvSearchStatus] = useState("all");
  const [sorting, setSorting] = useState<
    | "newest"
    | "oldest"
    | "highest_revenue"
    | "lowest_revenue"
    | "most_active"
    | "least_active"
    | "most_sales"
    | "most_sales_30d"
    | "online_first"
  >("newest");
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  // Real-time live stats state for the currently selected user details modal
  const [liveStats, setLiveStats] = useState<any>(null);
  const [loadingLiveStats] = useState(false);

  // Administrative action logs
  const [adminLogs, setAdminLogs] = useState<any[]>([]);

  // Synchronization logs states
  const [syncLogs, setSyncLogs] = useState<any[]>([]);
  const [syncLogsSearch, setSyncLogsSearch] = useState("");
  const [syncLogsTypeFilter, setSyncLogsTypeFilter] = useState<string>("all");
  const [syncLogsStatusFilter, setSyncLogsStatusFilter] = useState<string>("all");
  const [loadingSyncLogs, setLoadingSyncLogs] = useState(false);
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);

  const handleClearSyncLogs = async () => {
    setLoadingSyncLogs(true);
    try {
      const snap = await getDocs(collection(firestoreDb, "sync_logs"));
      const batch = writeBatch(firestoreDb);
      snap.forEach((docSnap) => {
        batch.delete(docSnap.ref);
      });
      await batch.commit();
      triggerProcessing("Logs limpos com sucesso!", 2000, "success");
      setConfirmClearLogs(false);
    } catch (err) {
      console.error("Erro ao limpar logs de sincronização:", err);
      triggerProcessing("Erro ao limpar logs.", 2000, "error");
    } finally {
      setLoadingSyncLogs(false);
    }
  };

  // Function to determine online status
  const isUserOnline = (u: User) => {
    if (u.online === true) {
      const getMs = (dateVal: any) => {
        if (!dateVal) return 0;
        if (dateVal instanceof Date) return dateVal.getTime();
        if (typeof dateVal === "string") return new Date(dateVal).getTime();
        if (typeof dateVal === "number") return dateVal;
        if (dateVal.seconds) return dateVal.seconds * 1000;
        if (typeof dateVal.toDate === "function") return dateVal.toDate().getTime();
        return 0;
      };
      const lastAct = getMs(u.lastActive);
      if (lastAct > 0) {
        const diff = Date.now() - lastAct;
        if (diff < 300000) return true; // 5 minutos
      }
    }
    return false;
  };

  // Helper to generate or get user usage statistics
  const getUserStats = (u: User) => {
    const pendingProds = Number((u as any).pendingProductsCount) || 0;
    const pendingSales = Number((u as any).pendingSalesCount) || 0;
    const pendingDebts = Number((u as any).pendingDebtsCount) || 0;
    const pendingDocs = Number((u as any).pendingDocumentsCount) || 0;
    const pendingHist = Number((u as any).pendingHistoryCount) || 0;
    const lastSyncAt = (u as any).lastSyncAt;

    const productsCount =
      (u as any).productsCount !== undefined
        ? Number((u as any).productsCount) || 0
        : Number((u as any).totalProductsCount) || pendingProds || 0;

    const totalStockUnits =
      (u as any).totalStockUnits !== undefined
        ? Number((u as any).totalStockUnits) || 0
        : Number((u as any).totalStockQuantity) || 0;

    const salesCount =
      (u as any).salesCount !== undefined
        ? Number((u as any).salesCount) || 0
        : Number((u as any).totalSalesCount) || pendingSales || 0;

    const debtsCount =
      (u as any).debtsCount !== undefined
        ? Number((u as any).debtsCount) || 0
        : Number((u as any).totalDebtsCount) || pendingDebts || 0;

    const totalSold =
      (u as any).totalSold !== undefined
        ? Number((u as any).totalSold) || 0
        : Number((u as any).totalSoldValue) || 0;
    const availableBalance = Number((u as any).availableBalance) || 0;
    const accumulatedProfit = Number((u as any).accumulatedProfit) || 0;
    const lastSaleDate = (u as any).lastSaleDate || undefined;
    const lastProductDate = (u as any).lastProductDate || undefined;

    const getMs = (d: any) => {
      if (!d) return 0;
      if (typeof d === "number") return d;
      const parsed = new Date(d).getTime();
      return isNaN(parsed) ? 0 : parsed;
    };

    // Calculate the most accurate timestamp of real user operational activity
    const explicitRealActivityAt = getMs(u.lastRealActivityAt);
    const lastSaleMs = getMs(lastSaleDate);
    const lastProductMs = getMs(lastProductDate);
    const lastStockMs = getMs((u as any).lastStockChangeAt);
    const lastDebtMs = getMs((u as any).lastDebtPaymentAt);
    const lastSyncMs = lastSyncAt ? getMs(lastSyncAt) : 0;
    const lastActiveMs = getMs((u as any).lastActive);
    const updatedAtMs = getMs((u as any).updatedAt);

    // Primary real activity = sales, products, stock, debts, explicit log
    const primaryRealActivityTime = Math.max(
      explicitRealActivityAt,
      lastSaleMs,
      lastProductMs,
      lastStockMs,
      lastDebtMs,
    );

    // Overall activity timestamp (including sync and connection)
    const lastActivityTime = Math.max(
      primaryRealActivityTime,
      lastSyncMs,
      lastActiveMs,
      updatedAtMs,
    );

    const totalRealOps =
      productsCount + salesCount + debtsCount + pendingProds + pendingSales + pendingDebts;
    const isNoUsage = totalRealOps === 0 && totalSold === 0 && primaryRealActivityTime === 0;

    let noUsageReason = "";
    if (isNoUsage) {
      noUsageReason =
        "Criou conta, mas nunca cadastrou produtos, vendas, dívidas ou realizou movimentações";
    }

    // Days since last real operation (if never operated, calculate from creation)
    const creationMs = getMs(u.createdAt) || Date.now();
    const effectiveOpTime =
      primaryRealActivityTime > 0 ? primaryRealActivityTime : lastActivityTime;
    const daysSinceActivity =
      effectiveOpTime > 0
        ? Math.floor((Date.now() - effectiveOpTime) / (1000 * 60 * 60 * 24))
        : Math.floor((Date.now() - creationMs) / (1000 * 60 * 60 * 24));

    const sales24h = Number(u.salesCount24h) || 0;
    const sales7d = Number(u.salesCount7d) || 0;
    const sales30d = Number(u.salesCount30d) || 0;
    const activeDays30d = Number(u.activeDaysCount30d) || (sales7d > 0 ? Math.min(sales7d, 7) : 0);

    // Strict classification logic based on real operations:
    // 1. Sem Utilização: 0 produtos, 0 vendas, 0 dívidas, 0 operações
    // 2. Abandonada: Teve uso no passado, mas está sem atividade real há 15+ dias
    // 3. Ativa: Atividade nos últimos 5 dias, OU nos últimos 6-10 dias com histórico consistente (>= 3 dias ativos / >= 3 vendas nos últimos 30d)
    // 4. Pouca Atividade: Teve uso, mas última atividade entre 6 e 14 dias atrás (ou uso esporádico)
    let isAbandoned = false;
    let isActive = false;
    let isLowActivity = false;
    let activityCategory: "active" | "low_activity" | "no_usage" | "abandoned" = "no_usage";
    let activityLabel = "Sem Utilização";
    let activityBadgeClass = "bg-neutral-100 text-neutral-600 border-neutral-200";
    let activityReason = noUsageReason;

    if (isNoUsage) {
      activityCategory = "no_usage";
      activityLabel = "Sem Utilização";
      activityBadgeClass = "bg-neutral-100 text-neutral-600 border-neutral-200";
      activityReason = "Criou conta mas nunca realizou operações";
    } else if (daysSinceActivity >= 15) {
      isAbandoned = true;
      activityCategory = "abandoned";
      activityLabel = "Abandonada";
      activityBadgeClass = "bg-red-100 text-red-800 border-red-200";
      activityReason = `Inativa há ${daysSinceActivity} dias (Teve ${salesCount} vendas e ${productsCount} prods)`;
    } else if (
      daysSinceActivity <= 5 ||
      (daysSinceActivity <= 10 && (activeDays30d >= 3 || sales30d >= 3))
    ) {
      isActive = true;
      activityCategory = "active";
      activityLabel = "Ativa";
      activityBadgeClass = "bg-emerald-100 text-emerald-800 border-emerald-200";
      activityReason =
        daysSinceActivity === 0
          ? "Atividade realizada hoje"
          : daysSinceActivity === 1
            ? "Atividade realizada ontem"
            : `Atividade há ${daysSinceActivity} dias`;
    } else {
      isLowActivity = true;
      activityCategory = "low_activity";
      activityLabel = "Pouca Atividade";
      activityBadgeClass = "bg-amber-100 text-amber-800 border-amber-200";
      activityReason = `Última atividade há ${daysSinceActivity} dias (Uso esporádico)`;
    }

    const sub = getSubscriptionDetails(u);
    const expDate = u.subscriptionExpiresAt ? new Date(u.subscriptionExpiresAt) : null;
    const daysRemaining = expDate
      ? Math.ceil((expDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24))
      : 999;
    const isSyncPending =
      pendingProds > 0 ||
      pendingSales > 0 ||
      pendingDebts > 0 ||
      pendingDocs > 0 ||
      pendingHist > 0;

    let healthStatus: "excellent" | "low_activity" | "needs_attention" = "excellent";
    if (
      isAbandoned ||
      isSyncPending ||
      !sub.isActive ||
      (sub.isActive && daysRemaining <= 7) ||
      isNoUsage
    ) {
      healthStatus = "needs_attention";
    } else if (isLowActivity || (daysSinceActivity > 7 && daysSinceActivity <= 14)) {
      healthStatus = "low_activity";
    } else {
      healthStatus = "excellent";
    }

    return {
      productsCount,
      totalStockUnits,
      salesCount,
      debtsCount,
      totalSold,
      availableBalance,
      accumulatedProfit,
      lastSaleDate,
      lastProductDate,
      lastSyncDate: lastSyncAt
        ? safeParseDate(lastSyncAt)?.toISOString()
        : u.updatedAt
          ? safeParseDate(u.updatedAt)?.toISOString()
          : undefined,
      lastLoginDate: u.lastActive
        ? safeParseDate(u.lastActive)?.toISOString()
        : u.updatedAt
          ? safeParseDate(u.updatedAt - 3600000)?.toISOString()
          : undefined,
      lastRealActivityAt: primaryRealActivityTime > 0 ? primaryRealActivityTime : undefined,
      lastRealActivityType:
        u.lastRealActivityType || (lastSaleDate ? "sale" : lastProductDate ? "product" : undefined),
      lastRealActivityDesc:
        u.lastRealActivityDesc ||
        (lastSaleDate
          ? `Venda em ${safeFormatDate(lastSaleDate) || ""}`
          : lastProductDate
            ? `Produto em ${safeFormatDate(lastProductDate) || ""}`
            : undefined),
      salesCount24h: sales24h,
      salesCount7d: sales7d,
      salesCount30d: sales30d,
      activeDaysCount30d: activeDays30d,
      activityCategory,
      activityLabel,
      activityBadgeClass,
      activityReason,
      isNoUsage,
      noUsageReason,
      isAbandoned,
      isActive,
      isLowActivity,
      lastActivityTime,
      primaryRealActivityTime,
      healthStatus,
      daysSinceActivity,
    };
  };

  // Helper for real subscription status indicators (Active, Test, Review, Awaiting, New, Expired)
  const getSubscriptionStatusIndicator = (u: User) => {
    return getUserAccountState(u, receipts);
  };

  // Log administrative actions to settings collection
  const logAdminAction = async (
    action: string,
    userName: string,
    userId: string,
    reason: string,
  ) => {
    try {
      const adminEmail = auth.currentUser?.email || "admin@minhabanca.app";
      const timestamp = new Date().toISOString();
      const logId = `admin_log_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      await setDoc(doc(firestoreDb, "settings", logId), {
        id: logId,
        type: "admin_action_log",
        timestamp,
        action,
        userName,
        userId,
        reason: reason || "Nenhum motivo fornecido.",
        actor: adminEmail,
      });
    } catch (e) {
      console.error("Failed to log admin action", e);
    }
  };

  const metrics = useMemo(() => {
    let inUseCount = 0;
    let noUseCount = 0;
    let activeActivityCount = 0;
    let lowActivityCount = 0;
    let activeSubCount = 0;
    let expiredSubCount = 0;
    let neverSubscribedCount = 0;
    let trialSubCount = 0;
    let pendingAnalysisCount = 0;
    let awaitingPaymentCount = 0;
    let newUserCount = 0;
    let neverUsedCount = 0;
    let abandonedCount = 0;
    let totalProductsCount = 0;
    let totalStockUnitsSum = 0;
    let totalSalesCount = 0;
    let totalRevenueSum = 0;

    users.forEach((u) => {
      const stats = getUserStats(u);
      totalProductsCount += stats.productsCount || 0;
      totalStockUnitsSum += stats.totalStockUnits || 0;
      totalSalesCount += stats.salesCount || 0;
      totalRevenueSum += stats.totalSold || 0;

      if (stats.activityCategory === "active") {
        activeActivityCount++;
        inUseCount++;
      } else if (stats.activityCategory === "low_activity") {
        lowActivityCount++;
        inUseCount++;
      } else if (stats.activityCategory === "abandoned") {
        abandonedCount++;
        inUseCount++;
      } else if (stats.activityCategory === "no_usage") {
        noUseCount++;
        neverUsedCount++;
      }

      const accountState = getUserAccountState(u, receipts);
      switch (accountState.state) {
        case "plano_ativo":
          activeSubCount++;
          break;
        case "plano_teste":
          activeSubCount++;
          trialSubCount++;
          break;
        case "pagamento_em_analise":
          pendingAnalysisCount++;
          break;
        case "aguardando_pagamento":
          awaitingPaymentCount++;
          break;
        case "novo_utilizador":
          newUserCount++;
          neverSubscribedCount++;
          break;
        case "plano_expirado":
          expiredSubCount++;
          break;
      }
    });

    return {
      total: users.length,
      mzCount: users.filter((u) => u.country === "MZ").length,
      brCount: users.filter((u) => u.country === "BR").length,
      inUseCount,
      noUseCount,
      activeActivityCount,
      lowActivityCount,
      activeSubCount,
      expiredSubCount,
      neverSubscribedCount,
      trialSubCount,
      pendingAnalysisCount,
      awaitingPaymentCount,
      newUserCount,
      neverUsedCount,
      abandonedCount,
      blockedCount: users.filter((u) => u.blocked).length,
      totalProductsCount,
      totalStockUnitsSum,
      totalSalesCount,
      totalRevenueSum,
    };
  }, [users, receipts]);

  // Dynamic alerts for administration warnings and inactive accounts
  const smartAlerts = useMemo(() => {
    const alerts: {
      type: "warning" | "danger" | "info";
      message: string;
      count: number;
      actionFilter: () => void;
    }[] = [];

    // Calculate actual pending/delayed syncs
    const pendingSyncCount = users.filter(
      (u) =>
        !!(
          (u.pendingSalesCount && u.pendingSalesCount > 0) ||
          (u.pendingProductsCount && u.pendingProductsCount > 0) ||
          (u.pendingDebtsCount && u.pendingDebtsCount > 0) ||
          (u.pendingDocumentsCount && u.pendingDocumentsCount > 0) ||
          (u.pendingHistoryCount && u.pendingHistoryCount > 0)
        ),
    ).length;
    if (pendingSyncCount > 0) {
      alerts.push({
        type: "warning",
        message: `${pendingSyncCount} bancas possuem sincronização pendente com o servidor (Dados locais ainda não sincronizados).`,
        count: pendingSyncCount,
        actionFilter: () => {
          setSorting("most_active");
          setShowAdvancedFilters(true);
        },
      });
    }

    // Calculate trial accounts expiring within 48h
    const trialExpiringCount = users.filter((u) => {
      const sub = getSubscriptionDetails(u);
      if (sub.isActive && sub.normalizedPlan === "TESTE" && u.subscriptionExpiresAt) {
        const remaining = new Date(u.subscriptionExpiresAt).getTime() - Date.now();
        return remaining > 0 && remaining < 1000 * 60 * 60 * 48;
      }
      return false;
    }).length;
    if (trialExpiringCount > 0) {
      alerts.push({
        type: "info",
        message: `${trialExpiringCount} contas em Período de Teste expiram em menos de 48 horas.`,
        count: trialExpiringCount,
        actionFilter: () => {
          setFilter("teste");
          setSorting("newest");
        },
      });
    }

    // Calculate blocked clients
    if (metrics.blockedCount > 0) {
      alerts.push({
        type: "danger",
        message: `Existem ${metrics.blockedCount} bancas bloqueadas administrativamente no momento.`,
        count: metrics.blockedCount,
        actionFilter: () => setFilter("blocked"),
      });
    }

    // Calculate clients who never used the app
    const unusedCount = users.filter((u) => {
      const stats = getUserStats(u);
      return stats.isNoUsage;
    }).length;
    if (unusedCount > 0) {
      alerts.push({
        type: "warning",
        message: `${unusedCount} bancas criaram conta mas ainda não cadastraram produtos ou vendas (Sem Utilização).`,
        count: unusedCount,
        actionFilter: () => {
          setAdvSearchStatus("never_used");
          setShowAdvancedFilters(true);
        },
      });
    }

    return alerts;
  }, [users, metrics]);

  const handleCopyDemoLink = () => {
    const demoUrl = `${window.location.origin}/demo`;
    navigator.clipboard
      .writeText(demoUrl)
      .then(() => {
        setCopiedDemoLink(true);
        setTimeout(() => setCopiedDemoLink(false), 2000);
      })
      .catch((err) => {
        console.error("Failed to copy text: ", err);
      });
  };

  const handleShareDemoLink = () => {
    const demoUrl = `${window.location.origin}/demo`;
    if (navigator.share) {
      navigator
        .share({
          title: "Minha Banca - Demonstração",
          text: "Veja como o APP Minha Banca funciona no dia a dia. Escolha o seu país para explorar a demonstração.",
          url: demoUrl,
        })
        .catch((err) => {
          console.error("Error sharing:", err);
        });
    } else {
      handleCopyDemoLink();
    }
  };

  // Tab 3: Receipt Audits Functions
  const markReceiptAsViewed = async (receiptId: string) => {
    try {
      await updateDoc(doc(firestoreDb, "receipts", receiptId), {
        adminViewed: true,
      });
    } catch (e) {
      console.error("Failed to mark receipt as viewed", e);
    }
  };

  const markUserAsViewed = async (userId: string) => {
    try {
      await updateDoc(doc(firestoreDb, "users", userId), {
        adminViewed: true,
      });
      setUsers((prev) =>
        prev.map((usr) => (usr.firebaseUid === userId ? { ...usr, adminViewed: true } : usr)),
      );
    } catch (e) {
      console.error("Failed to mark user as viewed", e);
    }
  };

  const markAllUsersAsViewed = async () => {
    const unviewed = users.filter((u) => !u.adminViewed && u.firebaseUid);
    if (unviewed.length === 0) return;
    try {
      await Promise.all(
        unviewed.map(async (u) => {
          if (!u.firebaseUid) return;
          await updateDoc(doc(firestoreDb, "users", u.firebaseUid), {
            adminViewed: true,
          });
        }),
      );
      setUsers((prev) => prev.map((usr) => ({ ...usr, adminViewed: true })));
    } catch (e) {
      console.error("Failed to mark all users as viewed", e);
    }
  };

  const markAllReceiptsAsViewed = async () => {
    const unviewed = receipts.filter(
      (r) =>
        (r.status === "pending_review" ||
          r.status === "pending" ||
          r.status === "pending_payment") &&
        !r.adminViewed &&
        r.id,
    );
    if (unviewed.length === 0) return;
    try {
      await Promise.all(
        unviewed.map(async (r) => {
          if (!r.id) return;
          await updateDoc(doc(firestoreDb, "receipts", r.id), {
            adminViewed: true,
          });
        }),
      );
      setReceipts((prev) => prev.map((rec) => ({ ...rec, adminViewed: true })));
    } catch (e) {
      console.error("Failed to mark all receipts as viewed", e);
    }
  };

  const duplicateReceipts = useMemo(() => {
    if (!selectedReceipt || !selectedReceipt.iaResult || !selectedReceipt.iaResult.transactionId)
      return [];
    return receipts.filter(
      (r) =>
        r.id !== selectedReceipt.id &&
        r.iaResult?.transactionId === selectedReceipt.iaResult.transactionId,
    );
  }, [selectedReceipt, receipts]);

  const unviewedUsersCount = useMemo(() => {
    return users.filter((u) => !u.adminViewed).length;
  }, [users]);

  const unviewedReceiptsCount = useMemo(() => {
    return receipts.filter(
      (r) =>
        r.type !== "lilas_purchase" &&
        (r.status === "pending_review" ||
          r.status === "pending" ||
          r.status === "pending_payment") &&
        !r.adminViewed,
    ).length;
  }, [receipts]);

  const pendingSalesUsersCount = useMemo(() => {
    return users.filter((u) => u.pendingSalesCount && u.pendingSalesCount > 0).length;
  }, [users]);

  const pendingCount = useMemo(() => {
    return unviewedUsersCount + unviewedReceiptsCount + pendingSalesUsersCount;
  }, [unviewedUsersCount, unviewedReceiptsCount, pendingSalesUsersCount]);

  // Filtered Sync Logs for real-time monitoring
  const filteredSyncLogs = useMemo(() => {
    return syncLogs.filter((log) => {
      const matchesSearch =
        !syncLogsSearch ||
        log.phone?.toLowerCase().includes(syncLogsSearch.toLowerCase()) ||
        log.shopName?.toLowerCase().includes(syncLogsSearch.toLowerCase()) ||
        log.details?.toLowerCase().includes(syncLogsSearch.toLowerCase()) ||
        log.uid?.toLowerCase().includes(syncLogsSearch.toLowerCase());

      const matchesType = syncLogsTypeFilter === "all" || log.type === syncLogsTypeFilter;
      const matchesStatus = syncLogsStatusFilter === "all" || log.status === syncLogsStatusFilter;

      return matchesSearch && matchesType && matchesStatus;
    });
  }, [syncLogs, syncLogsSearch, syncLogsTypeFilter, syncLogsStatusFilter]);

  // Active Users with real-time activities today (strictly deduplicated by canonical UID)
  const activeUsersToday = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();

    const normalizePhoneLocal = (p: string) => (p ? p.replace(/[^0-9]/g, "").slice(-9) : "");
    const adminPhoneNorm = normalizePhoneLocal(ADMIN_PHONE);

    // Key map strictly by canonical user UID or phone
    const activeMap = new Map<string, { user: User; events: string[] }>();

    // 1. Scan users for direct active timestamps of today
    users.forEach((u) => {
      const uPhoneNorm = normalizePhoneLocal(u.phone || "");
      const uid = u.firebaseUid || (u as any).id;
      if (!uid) return;
      if (uPhoneNorm === adminPhoneNorm || (auth.currentUser && uid === auth.currentUser.uid))
        return;

      const lastAct = u.lastActive || 0;
      const lastSync = Number(u.lastSyncAt) || 0;
      const upAt = u.updatedAt || 0;

      if (lastAct >= todayMs || lastSync >= todayMs || upAt >= todayMs) {
        const events: string[] = [];
        if (lastSync >= todayMs) {
          events.push("Sincronizou dados");
        }
        const diff = Date.now() - lastAct;
        if (u.online === true && lastAct > 0 && diff < 300000) {
          events.push("Sessão ativa (Online)");
        } else if (lastAct >= todayMs) {
          events.push("Ligou-se ao sistema");
        }

        activeMap.set(uid, {
          user: u,
          events,
        });
      }
    });

    // 2. Scan real-time logs of today to capture precise actions and ensure full coverage
    syncLogs.forEach((log) => {
      if (log.timestamp >= todayMs) {
        const logPhoneNorm = normalizePhoneLocal(log.phone || "");
        if (
          logPhoneNorm === adminPhoneNorm ||
          (auth.currentUser && log.uid === auth.currentUser.uid)
        )
          return;

        // Match user canonically in users array
        const matchedUser = users.find(
          (usr) =>
            (log.uid && (usr.firebaseUid === log.uid || (usr as any).id === log.uid)) ||
            (logPhoneNorm && normalizePhoneLocal(usr.phone || "") === logPhoneNorm),
        );

        const canonicalUid =
          matchedUser?.firebaseUid || (matchedUser as any)?.id || log.uid || logPhoneNorm;
        if (!canonicalUid) return;

        let existing = activeMap.get(canonicalUid);
        if (!existing) {
          const userObj: User =
            matchedUser ||
            ({
              firebaseUid: canonicalUid,
              shopName: log.shopName || "Banca Sem Nome",
              phone: log.phone || "",
              fullName: "Utilizador",
              country: log.phone?.startsWith("+55") ? "BR" : "MZ",
            } as any);
          existing = { user: userObj, events: [] };
          activeMap.set(canonicalUid, existing);
        }

        let eventDesc = "";
        if (log.type === "sync_to_cloud") {
          eventDesc = "Sincronizou dados";
        } else if (log.type === "pull_from_cloud") {
          eventDesc = "Restaurou dados (Cópia)";
        } else if (log.type === "incremental_pull") {
          eventDesc = "Sincronização de fundo";
        } else if (log.type === "connection_state") {
          eventDesc =
            log.details && log.details.includes("iniciada") ? "Iniciou Sessão" : "Terminou Sessão";
        }

        if (eventDesc && !existing.events.includes(eventDesc)) {
          existing.events.push(eventDesc);
        }
      }
    });

    return Array.from(activeMap.values());
  }, [users, syncLogs]);

  // Filtered and Sorted Users for display
  const filteredUsers = useMemo(() => {
    let list = users.filter((u) => {
      // 1. Search Query
      if (searchQuery.trim() !== "") {
        const query = searchQuery.toLowerCase();
        const matchesShop = u.shopName?.toLowerCase().includes(query);
        const matchesFull = u.fullName?.toLowerCase().includes(query);
        const matchesPhone = u.phone?.toLowerCase().includes(query);
        if (!matchesShop && !matchesFull && !matchesPhone) {
          return false;
        }
      }

      // 2. Tab Filter
      const details = getSubscriptionDetails(u);
      const accountState = getUserAccountState(u, receipts);
      const stats = getUserStats(u);
      switch (filter) {
        case "plano_ativo":
          return accountState.state === "plano_ativo";
        case "plano_teste":
        case "teste":
          return accountState.state === "plano_teste";
        case "active":
          return accountState.state === "plano_ativo" || accountState.state === "plano_teste";
        case "pagamento_em_analise":
          return accountState.state === "pagamento_em_analise";
        case "aguardando_pagamento":
          return accountState.state === "aguardando_pagamento";
        case "novo_utilizador":
        case "noPlan":
          return accountState.state === "novo_utilizador";
        case "plano_expirado":
        case "expired":
          return accountState.state === "plano_expirado";
        case "activity_active":
          return stats.activityCategory === "active";
        case "activity_low":
          return stats.activityCategory === "low_activity";
        case "in_use":
          return stats.activityCategory === "active" || stats.activityCategory === "low_activity";
        case "no_use":
          return stats.activityCategory === "no_usage";
        case "abandoned":
          return stats.activityCategory === "abandoned";
        case "mensal":
          return details.isActive && details.normalizedPlan === "MENSAL";
        case "anual":
          return details.isActive && details.normalizedPlan === "ANUAL";
        case "bianual":
          return details.isActive && details.normalizedPlan === "DOIS_ANOS";
        case "blocked":
          return !!u.blocked;
        case "mz":
          return u.country === "MZ";
        case "br":
          return u.country === "BR";
        case "all":
        default:
          return true;
      }
    });

    // 3. Advanced Filters
    if (advSearchCity) {
      const q = advSearchCity.toLowerCase();
      list = list.filter(
        (u) =>
          u.country?.toLowerCase() === q ||
          getUserCountryInfo(u).name.toLowerCase().includes(q) ||
          (u as any).bancaAddress?.toLowerCase().includes(q) ||
          (u as any).bancaTaxId?.toLowerCase().includes(q),
      );
    }

    if (advSearchPlan && advSearchPlan !== "all") {
      list = list.filter((u) => {
        const sub = getSubscriptionDetails(u);
        return sub.normalizedPlan === advSearchPlan.toUpperCase();
      });
    }

    if (advSearchStatus && advSearchStatus !== "all") {
      list = list.filter((u) => {
        const sub = getSubscriptionDetails(u);
        const online = isUserOnline(u);
        const stats = getUserStats(u);

        if (advSearchStatus === "active") return sub.isActive && !u.blocked;
        if (advSearchStatus === "expired") return !sub.isActive && !u.blocked;
        if (advSearchStatus === "blocked") return !!u.blocked;
        if (advSearchStatus === "online") return online;
        if (advSearchStatus === "offline") return !online;
        if (advSearchStatus === "trial") return sub.isActive && sub.normalizedPlan === "TESTE";
        if (advSearchStatus === "activity_active") return stats.activityCategory === "active";
        if (advSearchStatus === "activity_low") return stats.activityCategory === "low_activity";
        if (advSearchStatus === "activity_abandoned") return stats.activityCategory === "abandoned";
        if (advSearchStatus === "inactive_30") {
          const effectiveTime =
            stats.primaryRealActivityTime ||
            stats.lastActivityTime ||
            (u.updatedAt ? new Date(u.updatedAt).getTime() : new Date(u.createdAt).getTime());
          return Date.now() - effectiveTime > 1000 * 60 * 60 * 24 * 30;
        }
        if (advSearchStatus === "never_used") return stats.activityCategory === "no_usage";
        return true;
      });
    }

    // 4. Smart Sorting
    list.sort((a, b) => {
      const statsA = getUserStats(a);
      const statsB = getUserStats(b);
      const onlineA = isUserOnline(a);
      const onlineB = isUserOnline(b);

      switch (sorting) {
        case "oldest":
          return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        case "highest_revenue":
          return statsB.totalSold - statsA.totalSold;
        case "lowest_revenue":
          return statsA.totalSold - statsB.totalSold;
        case "most_active": {
          const actA =
            statsA.primaryRealActivityTime ||
            statsA.lastActivityTime ||
            (a.updatedAt ? new Date(a.updatedAt).getTime() : new Date(a.createdAt).getTime());
          const actB =
            statsB.primaryRealActivityTime ||
            statsB.lastActivityTime ||
            (b.updatedAt ? new Date(b.updatedAt).getTime() : new Date(b.createdAt).getTime());
          return actB - actA;
        }
        case "least_active": {
          const inactA =
            statsA.primaryRealActivityTime ||
            statsA.lastActivityTime ||
            (a.updatedAt ? new Date(a.updatedAt).getTime() : new Date(a.createdAt).getTime());
          const inactB =
            statsB.primaryRealActivityTime ||
            statsB.lastActivityTime ||
            (b.updatedAt ? new Date(b.updatedAt).getTime() : new Date(b.createdAt).getTime());
          return inactA - inactB;
        }
        case "most_sales_30d":
          return (statsB.salesCount30d || 0) - (statsA.salesCount30d || 0);
        case "most_sales":
          return statsB.salesCount - statsA.salesCount;
        case "online_first":
          if (onlineA && !onlineB) return -1;
          if (!onlineA && onlineB) return 1;
          return 0;
        case "newest":
        default:
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
    });

    return list;
  }, [users, searchQuery, filter, advSearchCity, advSearchPlan, advSearchStatus, sorting]);

  // Group receipts by user
  const groupedAuditUsers = useMemo(() => {
    const groups: Record<
      string,
      {
        userId: string;
        userName: string;
        userPhone: string;
        userCountry: string;
        latestReceipt: any;
        receipts: any[];
        pendingCount: number;
        hasUnviewedPending: boolean;
      }
    > = {};

    receipts.forEach((r) => {
      // Excluir comprovantes de Lilas da área de assinaturas de planos
      if (r.type === "lilas_purchase") return;

      // Find the user associated with this receipt canonically to group them correctly and prevent duplication
      const matchedUser = users.find(
        (u) =>
          (u.firebaseUid && r.userId && u.firebaseUid === r.userId) ||
          (u.phone &&
            r.userPhone &&
            u.phone.replace(/[^0-9]/g, "") === r.userPhone.replace(/[^0-9]/g, "")),
      );

      const key = matchedUser?.firebaseUid || r.userId || r.userPhone || "unknown";

      if (!groups[key]) {
        groups[key] = {
          userId: matchedUser?.firebaseUid || r.userId || "",
          userName: matchedUser?.shopName || matchedUser?.fullName || r.userName || "Sem titular",
          userPhone: matchedUser?.phone || r.userPhone || "",
          userCountry: matchedUser?.country || r.userCountry || "MZ",
          latestReceipt: r,
          receipts: [],
          pendingCount: 0,
          hasUnviewedPending: false,
        };
      }

      groups[key].receipts.push(r);

      // Count pending (including 'pending' and 'pending_payment')
      if (
        r.status === "pending_review" ||
        r.status === "pending" ||
        r.status === "pending_payment"
      ) {
        groups[key].pendingCount++;
        if (!r.adminViewed) {
          groups[key].hasUnviewedPending = true;
        }
      }

      // Update latest receipt if this one is newer
      if (
        new Date(r.timestamp).getTime() > new Date(groups[key].latestReceipt.timestamp).getTime()
      ) {
        groups[key].latestReceipt = r;
        groups[key].userName =
          matchedUser?.shopName || matchedUser?.fullName || r.userName || groups[key].userName;
        groups[key].userPhone = matchedUser?.phone || r.userPhone || groups[key].userPhone;
        groups[key].userCountry = matchedUser?.country || r.userCountry || groups[key].userCountry;
      }
    });

    let list = Object.values(groups);

    // Filter based on receiptFilter
    if (receiptFilter !== "all") {
      list = list.filter((g) =>
        g.receipts.some((r) => {
          if (receiptFilter === "pending") {
            return (
              r.status === "pending_review" ||
              r.status === "pending" ||
              r.status === "pending_payment" ||
              r.status === "pending_review"
            );
          }
          return r.status === receiptFilter;
        }),
      );
    }

    // Sort by latest receipt timestamp descending
    list.sort(
      (a, b) =>
        Number(b.pendingCount > 0) - Number(a.pendingCount > 0) ||
        new Date(b.latestReceipt.timestamp).getTime() -
          new Date(a.latestReceipt.timestamp).getTime(),
    );

    return list;
  }, [receipts, users, receiptFilter]);

  // Handle selectedReceipt adminNotesTemp sync
  useEffect(() => {
    if (selectedReceipt) {
      setAdminNotesTemp(selectedReceipt.adminNotes || "");
    } else {
      setAdminNotesTemp("");
    }
  }, [selectedReceipt]);

  // Tab 4: Pre-activations State & Manual Selectors
  const [preActivations, setPreActivations] = useState<any[]>([]);
  const [prePhone, setPrePhone] = useState("");
  const [prePlan, setPrePlan] = useState<
    "teste" | "trimestral" | "semestral" | "anual" | "bianual"
  >("trimestral");
  const [preLoading, setPreLoading] = useState(false);
  const [manualSelectPlan, setManualSelectPlan] = useState<
    "teste" | "trimestral" | "semestral" | "anual" | "bianual"
  >("trimestral");

  // Deduplicate users ensuring strictly 1 record per unique user/UID/Phone
  const deduplicateUsersList = (rawUsers: any[]): User[] => {
    const normalizePhone = (p: any) =>
      p
        ? String(p)
            .replace(/[^0-9]/g, "")
            .slice(-9)
        : "";
    const adminPhoneNorm = normalizePhone(ADMIN_PHONE);

    const filtered = rawUsers.filter((u) => {
      const uid = u.firebaseUid || u.id;
      if (!uid) return false;
      const uPhoneNorm = normalizePhone(u.phone);
      if (uPhoneNorm === adminPhoneNorm || (auth.currentUser && uid === auth.currentUser.uid))
        return false;
      return true;
    });

    const uniqueUsers = deduplicateUsers(filtered);

    const getMs = (dateVal: any) => {
      if (!dateVal) return 0;
      if (dateVal instanceof Date) return dateVal.getTime();
      if (typeof dateVal === "string") return new Date(dateVal).getTime();
      if (typeof dateVal === "number") return dateVal;
      if (dateVal.seconds) return dateVal.seconds * 1000;
      if (typeof dateVal.toDate === "function") return dateVal.toDate().getTime();
      const parsed = new Date(dateVal).getTime();
      return isNaN(parsed) ? 0 : parsed;
    };

    uniqueUsers.sort((a, b) => getMs(b.createdAt) - getMs(a.createdAt));
    return uniqueUsers;
  };

  // Load Users from Cloud (with fallback to server API)
  const loadUsers = async () => {
    if (users.length === 0) setLoading(true);
    try {
      const data = await getAllUsersFromCloud();
      if (data && data.length > 0) {
        const uniqueUsers = deduplicateUsersList(data);
        setUsers(uniqueUsers);
        safeLocalStorage.setItem("admin_cached_users", JSON.stringify(uniqueUsers));
      }
    } catch (err) {
      if (isQuotaError(err)) {
        handleFirestoreError(err, OperationType.GET, "users");
      } else {
        console.warn("Failed to load users:", err);
      }
    } finally {
      setLoading(false);
    }
  };

  // Load Receipts from Cloud (with fallback to server API)
  const loadReceipts = async () => {
    try {
      const list = await getAllReceiptsFromCloud();
      if (list && list.length > 0) {
        setReceipts(list);
        safeLocalStorage.setItem("admin_cached_receipts", JSON.stringify(list));
      }
    } catch (e) {
      console.warn("Failed to load receipts:", e);
    }
  };

  // Initial load on mount regardless of auth listener timing
  useEffect(() => {
    loadUsers();
    loadReceipts();
  }, []);

  // Sync Receipts List in real-time
  useEffect(() => {
    const unsub = onSnapshot(
      collection(firestoreDb, "receipts"),
      (snap) => {
        const list: any[] = [];
        snap.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() });
        });
        // Sort: most recent first
        list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        setReceipts(list);
        safeLocalStorage.setItem("admin_cached_receipts", JSON.stringify(list));
      },
      (err) => {
        if (isQuotaError(err)) {
          handleFirestoreError(err, OperationType.GET, "receipts");
        } else {
          try {
            handleFirestoreError(err, OperationType.GET, "receipts");
          } catch (e) {
            console.warn("AdminTab receipts listener error:", e);
          }
        }
      },
    );
    return () => unsub();
  }, [isAuthReady]);

  const [isSyncingStats, setIsSyncingStats] = useState(() => users.length === 0);

  // Real-time synchronization of the users list WITH robust subcollection stats
  useEffect(() => {
    if (users.length === 0) {
      setLoading(true);
      setIsSyncingStats(true);
    }

    const unsub = onSnapshot(
      collection(firestoreDb, "users"),
      async (snap) => {
        const data: any[] = [];
        snap.forEach((docSnap) => {
          const docData = docSnap.data();
          data.push({
            ...docData,
            firebaseUid: docSnap.id,
            createdAt: docData.createdAt ? new Date(docData.createdAt) : new Date(),
          });
        });

        if (data.length > 0) {
          const uniqueUsers = deduplicateUsersList(data);
          setUsers(uniqueUsers);
          safeLocalStorage.setItem("admin_cached_users", JSON.stringify(uniqueUsers));
        }
        setLoading(false);
        setIsSyncingStats(false);
      },
      (err) => {
        if (isQuotaError(err)) {
          handleFirestoreError(err, OperationType.GET, "users");
        } else {
          const errMsg = err?.message || String(err);
          if (
            err?.code === "unavailable" ||
            errMsg.toLowerCase().includes("temporarily unavailable") ||
            errMsg.toLowerCase().includes("offline")
          ) {
            console.warn("AdminTab users real-time sync transient issue:", errMsg);
          } else {
            console.warn("AdminTab users real-time sync issue:", errMsg);
          }
        }
        // On real-time listener error, fallback to loadUsers
        loadUsers();
        setLoading(false);
        setIsSyncingStats(false);
      },
    );

    return () => unsub();
  }, [isAuthReady]);

  // Tab navigation viewed notifications triggers
  useEffect(() => {
    if (subTab === "users" && users.length > 0) {
      const unviewedCount = users.filter((u) => !u.adminViewed).length;
      if (unviewedCount > 0) {
        const timer = setTimeout(() => {
          markAllUsersAsViewed();
        }, 1500);
        return () => clearTimeout(timer);
      }
    }
  }, [subTab, users]);

  useEffect(() => {
    if (subTab === "audits" && receipts.length > 0) {
      const unviewedCount = receipts.filter(
        (r) =>
          (r.status === "pending_review" ||
            r.status === "pending" ||
            r.status === "pending_payment") &&
          !r.adminViewed,
      ).length;
      if (unviewedCount > 0) {
        const timer = setTimeout(() => {
          markAllReceiptsAsViewed();
        }, 1500);
        return () => clearTimeout(timer);
      }
    }
  }, [subTab, receipts]);

  // Synchronize admin action logs in real-time
  useEffect(() => {
    if (!isAuthReady) return;
    const unsub = onSnapshot(
      collection(firestoreDb, "settings"),
      (snap) => {
        const list: any[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          if (data && data.type === "admin_action_log") {
            list.push(data);
          }
        });
        // Sort newest first
        list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        setAdminLogs(list);
      },
      (err) => {
        if (isQuotaError(err)) {
          handleFirestoreError(err, OperationType.GET, "settings");
        } else {
          const errMsg = err?.message || String(err);
          if (
            err?.code === "unavailable" ||
            errMsg.toLowerCase().includes("temporarily unavailable") ||
            errMsg.toLowerCase().includes("offline")
          ) {
            console.warn("AdminTab logs listener transient issue:", errMsg);
          } else {
            console.warn("AdminTab logs listener issue:", errMsg);
          }
        }
      },
    );
    return () => unsub();
  }, [isAuthReady]);

  // Synchronize sync logs in real-time
  useEffect(() => {
    if (!isAuthReady || (subTab !== "syncLogs" && subTab !== "users")) return;
    setLoadingSyncLogs(true);
    const unsub = onSnapshot(
      collection(firestoreDb, "sync_logs"),
      (snap) => {
        const list: any[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          if (data) {
            list.push({ id: docSnap.id, ...data });
          }
        });
        // Sort newest first by timestamp
        list.sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));
        setSyncLogs(list);
        setLoadingSyncLogs(false);
      },
      (err) => {
        if (isQuotaError(err)) {
          handleFirestoreError(err, OperationType.GET, "sync_logs");
        } else {
          const errMsg = err?.message || String(err);
          if (
            err?.code === "unavailable" ||
            errMsg.toLowerCase().includes("temporarily unavailable") ||
            errMsg.toLowerCase().includes("offline")
          ) {
            console.warn("AdminTab syncLogs listener transient issue:", errMsg);
          } else {
            console.warn("AdminTab syncLogs listener issue:", errMsg);
          }
        }
        setLoadingSyncLogs(false);
      },
    );
    return () => unsub();
  }, [isAuthReady, subTab]);

  // Load real-time stats for the selected user details "Ficha"
  useEffect(() => {
    if (!selectedUserForDetails || !selectedUserForDetails.firebaseUid || !firestoreDb) {
      setLiveStats(null);
      return;
    }

    const uid = selectedUserForDetails.firebaseUid;
    const baseStats = getUserStats(selectedUserForDetails);
    setLiveStats(baseStats);

    let isMounted = true;

    const fetchDetailedLiveStats = async () => {
      try {
        const prodsSnap = await getDocs(collection(firestoreDb, "users", uid, "products"));
        let realProdCount = 0;
        let realStockUnits = 0;
        let lastProdDate: string | undefined = undefined;

        prodsSnap.forEach((docSnap) => {
          const p = docSnap.data();
          if (!p.deleted) {
            realProdCount++;
            const qty = Number(p.quantity) || Number(p.stock) || Number(p.qtd) || 0;
            realStockUnits += qty;
            if (p.updatedAt) {
              const pDate = new Date(p.updatedAt).toISOString();
              if (!lastProdDate || pDate > lastProdDate) lastProdDate = pDate;
            }
          }
        });

        const salesSnap = await getDocs(collection(firestoreDb, "users", uid, "sales"));
        let realSalesCount = 0;
        let realTotalSold = 0;
        let realProfit = 0;
        let lastSaleDate: string | undefined = undefined;

        salesSnap.forEach((docSnap) => {
          const s = docSnap.data();
          realSalesCount++;
          realTotalSold += Number(s.totalValue) || 0;
          realProfit += Number(s.profitAllocated) || 0;
          if (s.timestamp) {
            const sDate = new Date(s.timestamp).toISOString();
            if (!lastSaleDate || sDate > lastSaleDate) lastSaleDate = sDate;
          }
        });

        if (isMounted) {
          setLiveStats((prev: any) => {
            if (!prev) return prev;
            const finalProds = realProdCount;
            const finalStock = realStockUnits;
            const finalSales = realSalesCount;
            const finalSold = realTotalSold;
            const finalProfit = realProfit;
            const hasActivity =
              finalProds > 0 ||
              finalSales > 0 ||
              finalSold > 0 ||
              (prev.debtsCount || 0) > 0 ||
              !!prev.lastSyncDate;
            return {
              ...prev,
              productsCount: finalProds,
              totalStockUnits: finalStock,
              salesCount: finalSales,
              totalSold: finalSold,
              accumulatedProfit: finalProfit,
              lastProductDate: lastProdDate || prev.lastProductDate,
              lastSaleDate: lastSaleDate || prev.lastSaleDate,
              isNoUsage: !hasActivity,
              noUsageReason: !hasActivity ? prev.noUsageReason : "",
            };
          });
        }
      } catch (e) {
        console.warn("Could not fetch detailed live stats:", e);
      }
    };

    fetchDetailedLiveStats();

    return () => {
      isMounted = false;
    };
  }, [selectedUserForDetails, firestoreDb]);

  // Helper to accurately classify country
  const getUserCountryInfo = (u: User) => {
    const p = u.phone || "";
    if (p.startsWith("+55") || u.country === "BR") {
      return { flag: "🇧🇷", name: "Brasil", code: "BR" };
    }
    return { flag: "🇲🇿", name: "Moçambique", code: "MZ" };
  };

  // Safe phone display
  const formatPhoneNicely = (u: User) => {
    const p = u.phone || "";
    if (!p) return "Sem número";
    return p;
  };

  const formatCreationTime = (createdAt: any) => {
    if (!createdAt) return "";
    const date = new Date(createdAt);
    const now = new Date();

    // Check if today
    if (date.toDateString() === now.toDateString()) {
      return `hoje às ${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    }

    // Check if yesterday
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) {
      return `ontem às ${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    }

    // Otherwise
    return `no dia ${date.toLocaleDateString()}`;
  };

  // Block account logic
  const handleBlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userToBlock) return;

    if (blockReason.trim().length === 0) {
      setBlockError("Por favor, indique um motivo obrigatório para o bloqueio.");
      return;
    }

    try {
      if (!userToBlock.firebaseUid) throw new Error("Missing firebaseUid");
      const success = await adminUpdateUserBlockInCloud(userToBlock.firebaseUid, true, blockReason);
      if (success) {
        setUsers((prev) =>
          prev.map((u) =>
            u.firebaseUid === userToBlock.firebaseUid
              ? {
                  ...u,
                  blocked: true,
                  blockedReason: blockReason,
                  blockedAt: new Date().toISOString(),
                }
              : u,
          ),
        );
        setUserToBlock(null);
        setBlockReason("");
        setBlockError("");
        triggerProcessing("Utilizador bloqueado com sucesso.", 2000, "success");
        logAdminAction(
          "Conta bloqueada",
          userToBlock.shopName || userToBlock.fullName,
          userToBlock.firebaseUid,
          blockReason,
        );
      } else {
        setBlockError("Falha ao gravar no servidor Firestore. Tente novamente.");
      }
    } catch (e) {
      setBlockError("Ocorreu um erro ao bloquear. Detalhes no console.");
    }
  };

  // Unblock account logic
  const handleUnblock = async (targetUser: User) => {
    if (!targetUser.firebaseUid) return;
    try {
      const success = await adminUpdateUserBlockInCloud(targetUser.firebaseUid, false);
      if (success) {
        setUsers((prev) =>
          prev.map((u) =>
            u.firebaseUid === targetUser.firebaseUid
              ? { ...u, blocked: false, blockedReason: "", blockedAt: "" }
              : u,
          ),
        );
        triggerProcessing("Utilizador desbloqueado com sucesso.", 2000, "success");
        logAdminAction(
          "Conta desbloqueada",
          targetUser.shopName || targetUser.fullName,
          targetUser.firebaseUid,
          "Conta desbloqueada pelo administrador.",
        );
      }
    } catch (e) {
      console.error("Failed to unblock user:", e);
    }
  };

  // Sync Pre-Activations List
  useEffect(() => {
    if (!isAuthReady || subTab !== "preActivations") return;
    const unsub = onSnapshot(
      collection(firestoreDb, "pre_activations"),
      (snap) => {
        const list: any[] = [];
        snap.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() });
        });
        // Sort by createdAt descending
        list.sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
        );
        setPreActivations(list);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.GET, "pre_activations");
        } catch (e) {
          console.error("Error listening to pre_activations:", e);
        }
      },
    );
    return () => unsub();
  }, [isAuthReady, subTab]);

  // Create Pre-Activation
  const handleCreatePreActivation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prePhone.trim()) {
      alert("Por favor, digite um número de telefone.");
      return;
    }

    let phoneNum = prePhone.trim();
    if (!phoneNum.startsWith("+")) {
      alert(
        "O número de telefone deve incluir o indicativo internacional (ex: +258 para Moçambique ou +55 para Brasil).",
      );
      return;
    }

    setPreLoading(true);
    try {
      const docRef = doc(firestoreDb, "pre_activations", phoneNum);
      await setDoc(docRef, {
        phone: phoneNum,
        planId: prePlan,
        activated: false,
        createdAt: new Date().toISOString(),
      });
      setPrePhone("");
      triggerProcessing("Pré-ativação adicionada com sucesso!", 2000, "success");
    } catch (err) {
      console.error("Error creating pre-activation:", err);
      alert("Erro ao salvar pré-ativação.");
    } finally {
      setPreLoading(false);
    }
  };

  // Delete Pre-Activation
  const handleDeletePreActivation = async (id: string) => {
    if (!window.confirm("Pretende remover esta pré-ativação?")) return;
    try {
      await deleteDoc(doc(firestoreDb, "pre_activations", id));
      triggerProcessing("Pré-ativação removida com sucesso.", 2000, "success");
    } catch (err) {
      console.error("Error removing pre-activation:", err);
    }
  };

  // Manual Plan Activation for existing users
  const handleActivatePlanManually = async (
    targetUserUid: string,
    planId: "teste" | "mensal" | "trimestral" | "semestral" | "anual" | "bianual",
  ) => {
    setLoading(true);
    try {
      const targetUser = users.find((u) => u.firebaseUid === targetUserUid);
      const { newExpiryDate, isRenewal } = calculateRenewalExpiry(
        targetUser?.subscriptionExpiresAt,
        planId,
      );
      const expiresAtISO = newExpiryDate.toISOString();
      const startedAtISO =
        isRenewal && targetUser?.subscriptionStartedAt
          ? targetUser.subscriptionStartedAt
          : new Date().toISOString();

      const planDef = getPlanDetails(planId);
      const isBR = targetUser?.country === "BR";
      const planPrice = planId === "teste" ? 0 : isBR ? planDef.priceBR : planDef.priceMZ;

      const batch = writeBatch(firestoreDb);
      const userRef = doc(firestoreDb, "users", targetUserUid);

      batch.update(userRef, {
        subscriptionPlan: planId,
        subscriptionStatus: planId === "teste" ? "trial" : "active",
        subscriptionExpiresAt: expiresAtISO,
        subscriptionStartedAt: startedAtISO,
        blocked: false,
        blockedReason: null,
        blockedAt: null,
        usedTestCode: planId === "teste" ? true : targetUser?.usedTestCode || false,
        updatedAt: Date.now(),
      });

      // Find any pending receipts for this user and approve them
      const pendingReceipts = receipts.filter(
        (r) =>
          r.userId === targetUserUid &&
          (r.status === "pending_review" ||
            r.status === "pending" ||
            r.status === "pending_payment"),
      );
      pendingReceipts.forEach((r) => {
        batch.update(doc(firestoreDb, "receipts", r.id), {
          status: "confirmed",
          "iaResult.approved": true,
          "iaResult.explanation": "Aprovado automaticamente pela ativação manual do administrador.",
        });
      });

      // Register payment in receipts collection (Financial history)
      const actReceiptId = `rec_admin_act_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const actReceiptRef = doc(firestoreDb, "receipts", actReceiptId);
      batch.set(actReceiptRef, {
        id: actReceiptId,
        userId: targetUserUid,
        userPhone: targetUser?.phone || "",
        userName: targetUser?.shopName || targetUser?.fullName || "Utilizador",
        userCountry: targetUser?.country || "MZ",
        planId,
        planName: planDef.name,
        amount: planPrice,
        currency: isBR ? "BRL" : "MZN",
        status: "confirmed",
        timestamp: new Date().toISOString(),
        paymentMethod: "ADMIN_MANUAL_ACTIVATION",
        adminNotes: `Ativação manual do plano ${planDef.name} efetuada pelo administrador.`,
        iaResult: {
          approved: true,
          confidence: 1.0,
          explanation: `Ativação manual autorizada pelo administrador. Validade até ${newExpiryDate.toLocaleDateString("pt-PT")}`,
        },
        timeline: [
          {
            timestamp: new Date().toISOString(),
            action: isRenewal ? "renovacao_manual_admin" : "ativacao_manual_admin",
            message: `Plano ${planDef.name} ativado manualmente pelo administrador até ${newExpiryDate.toLocaleDateString("pt-PT")}.`,
            actor: "administrador",
          },
        ],
      });

      await batch.commit();

      setSelectedUserForDetails(null);
      triggerProcessing(
        `Plano ${planId.toUpperCase()} ativado manualmente com sucesso!`,
        2500,
        "success",
      );
      loadUsers();
      const targetUsr = users.find((u) => u.firebaseUid === targetUserUid);
      logAdminAction(
        "Plano alterado",
        targetUsr?.shopName || targetUsr?.fullName || "Utilizador",
        targetUserUid,
        `Ativação manual do plano ${planId.toUpperCase()}.`,
      );

      // Process partner reward for this manual activation (idempotent 50% 1st sub / 20% renewals, 48h pending balance)
      try {
        if (targetUserUid && planId !== "teste" && planPrice > 0) {
          processPartnerRewardForPayment({
            referredUid: targetUserUid,
            paymentId: actReceiptId,
            paymentAmount: planPrice,
            planId,
            planName: planDef.name,
            currency: isBR ? "R$" : "MT",
          }).catch((pErr) =>
            console.warn("[Admin] Partner reward processing notice on manual activation:", pErr),
          );
        }
      } catch (rewardErr) {
        console.warn("[Admin] Failed to trigger partner reward on manual activation:", rewardErr);
      }
    } catch (err) {
      console.error("Error manually activating plan:", err);
      alert("Ocorreu um erro ao ativar o plano.");
    } finally {
      setLoading(false);
    }
  };

  // Comprehensive Manual Plan Renewal / Extension
  const handleExecuteRenewal = async () => {
    if (!userToRenew || !userToRenew.firebaseUid) return;
    setIsRenewing(true);
    try {
      const targetUid = userToRenew.firebaseUid;
      const targetUser = users.find((u) => u.firebaseUid === targetUid) || userToRenew;

      // Calculate duration days
      let daysToAdd = 90;
      let targetPlanName = "trimestral";
      let targetStatus = "active";

      if (renewalPlan === "teste") {
        daysToAdd = 7;
        targetPlanName = "teste";
        targetStatus = "trial";
      } else if (renewalPlan === "teste_15") {
        daysToAdd = 15;
        targetPlanName = "teste";
        targetStatus = "trial";
      } else if (renewalPlan === "teste_30") {
        daysToAdd = 30;
        targetPlanName = "teste";
        targetStatus = "trial";
      } else if (renewalPlan === "trimestral") {
        daysToAdd = 90;
        targetPlanName = "trimestral";
        targetStatus = "active";
      } else if (renewalPlan === "semestral") {
        daysToAdd = 180;
        targetPlanName = "semestral";
        targetStatus = "active";
      } else if (renewalPlan === "anual") {
        daysToAdd = 365;
        targetPlanName = "anual";
        targetStatus = "active";
      } else if (renewalPlan === "bianual") {
        daysToAdd = 730;
        targetPlanName = "bianual";
        targetStatus = "active";
      } else if (renewalPlan === "custom") {
        daysToAdd = Math.max(1, Number(customRenewalDays) || 90);
        targetPlanName =
          daysToAdd >= 730
            ? "bianual"
            : daysToAdd >= 365
              ? "anual"
              : daysToAdd >= 180
                ? "semestral"
                : "trimestral";
        targetStatus = "active";
      }

      // Check current expiration and calculate new expiry using the golden rule: CURRENT_EXPIRY + DURATION
      const { newExpiryDate, isRenewal } = calculateRenewalExpiry(
        targetUser.subscriptionExpiresAt,
        targetPlanName,
        daysToAdd,
      );
      const newExpISO = newExpiryDate.toISOString();
      const startedAtISO =
        isRenewal && targetUser.subscriptionStartedAt
          ? targetUser.subscriptionStartedAt
          : new Date().toISOString();

      const planDef = getPlanDetails(targetPlanName);
      const isBR = targetUser?.country === "BR";
      let planPrice = 0;
      if (targetPlanName !== "teste") {
        if (renewalPlan === "custom") {
          const baseQuarterly = isBR ? 49.9 : 270;
          planPrice = isBR
            ? Math.round((baseQuarterly / 90) * daysToAdd * 100) / 100
            : Math.round((baseQuarterly / 90) * daysToAdd);
        } else {
          planPrice = isBR ? planDef.priceBR : planDef.priceMZ;
        }
      }

      const batch = writeBatch(firestoreDb);
      const userRef = doc(firestoreDb, "users", targetUid);

      batch.update(userRef, {
        subscriptionPlan: targetPlanName,
        subscriptionStatus: targetStatus,
        subscriptionExpiresAt: newExpISO,
        subscriptionStartedAt: startedAtISO,
        blocked: false,
        blockedReason: null,
        blockedAt: null,
        usedTestCode: targetPlanName === "teste" ? true : targetUser.usedTestCode || false,
        updatedAt: Date.now(),
      });

      // Find any pending receipts for this user and mark confirmed
      const pendingReceipts = receipts.filter(
        (r) =>
          r.userId === targetUid &&
          (r.status === "pending_review" ||
            r.status === "pending" ||
            r.status === "pending_payment"),
      );
      pendingReceipts.forEach((r) => {
        batch.update(doc(firestoreDb, "receipts", r.id), {
          status: "confirmed",
          "iaResult.approved": true,
          "iaResult.explanation": `Renovação manual executada pelo administrador (+${daysToAdd} dias).`,
        });
      });

      // Add audit receipt entry
      const renewalReceiptId = `rec_admin_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const renewalReceiptRef = doc(firestoreDb, "receipts", renewalReceiptId);
      batch.set(renewalReceiptRef, {
        id: renewalReceiptId,
        userId: targetUid,
        userPhone: targetUser.phone || "",
        userName: targetUser.shopName || targetUser.fullName || "Utilizador",
        userCountry: targetUser.country || "MZ",
        planId: targetPlanName,
        planName: planDef.name,
        amount: planPrice,
        currency: isBR ? "BRL" : "MZN",
        status: "confirmed",
        timestamp: new Date().toISOString(),
        paymentMethod: "ADMIN_RENEWAL",
        adminNotes:
          renewalAdminNotes.trim() ||
          `Renovação manual de +${daysToAdd} dias efetuada pelo administrador.`,
        iaResult: {
          approved: true,
          confidence: 1.0,
          explanation: `Renovação administrativa manual autorizada (+${daysToAdd} dias). Nova validade: ${newExpiryDate.toLocaleDateString("pt-PT")}`,
        },
        timeline: [
          {
            timestamp: new Date().toISOString(),
            action: "renovacao_manual_admin",
            message: `Plano ${planDef.name} renovado manualmente por ${daysToAdd} dias. Validade estendida até ${newExpiryDate.toLocaleDateString("pt-PT")}.`,
            actor: "administrador",
          },
        ],
      });

      await batch.commit();

      const userName =
        targetUser.shopName || targetUser.fullName || targetUser.phone || "Utilizador";
      logAdminAction(
        "Renovação de Plano",
        userName,
        targetUid,
        `Renovação manual (${daysToAdd} dias - ${targetPlanName.toUpperCase()}) até ${newExpiryDate.toLocaleDateString("pt-PT")}. Nota: ${renewalAdminNotes || "N/A"}`,
      );

      triggerProcessing(
        `Plano renovado com sucesso! Nova validade: ${newExpiryDate.toLocaleDateString("pt-PT")}`,
        3000,
        "success",
      );
      setUserToRenew(null);
      setSelectedUserForDetails(null);
      loadUsers();

      // Process partner reward for this manual renewal (idempotent 50% 1st sub / 20% renewals, 48h pending balance)
      try {
        if (targetUid && targetPlanName !== "teste" && planPrice > 0) {
          processPartnerRewardForPayment({
            referredUid: targetUid,
            paymentId: renewalReceiptId,
            paymentAmount: planPrice,
            planId: targetPlanName,
            planName: planDef.name,
            currency: isBR ? "R$" : "MT",
          }).catch((pErr) =>
            console.warn("[Admin] Partner reward processing notice on manual renewal:", pErr),
          );
        }
      } catch (rewardErr) {
        console.warn("[Admin] Failed to trigger partner reward on manual renewal:", rewardErr);
      }
    } catch (err) {
      console.error("Error executing manual renewal:", err);
      alert("Erro ao processar a renovação manual do plano.");
    } finally {
      setIsRenewing(false);
    }
  };

  // Save administrative notes independently
  const handleSaveAdminNotes = async () => {
    if (!selectedReceipt) return;
    setAuditLoading(true);
    try {
      const existingTimeline = Array.isArray(selectedReceipt.timeline)
        ? selectedReceipt.timeline
        : [];
      const updatedTimeline = [
        ...existingTimeline,
        {
          timestamp: new Date().toISOString(),
          action: "nota_interna",
          message: adminNotesTemp.trim()
            ? `Administrador guardou notas administrativas: "${adminNotesTemp}"`
            : "Administrador limpou as notas administrativas.",
          actor: "administrador",
        },
      ];

      await updateDoc(doc(firestoreDb, "receipts", selectedReceipt.id), {
        adminNotes: adminNotesTemp,
        timeline: updatedTimeline,
      });

      // Update selectedReceipt state locally so the timeline updates in real-time
      setSelectedReceipt({
        ...selectedReceipt,
        adminNotes: adminNotesTemp,
        timeline: updatedTimeline,
      });

      triggerProcessing("Notas guardadas com sucesso.", 2000, "success");
    } catch (err) {
      console.error("Error saving admin notes:", err);
      alert("Erro ao guardar notas administrativas.");
    } finally {
      setAuditLoading(false);
    }
  };

  // Manual Receipt Approval
  const handleApproveReceipt = async (receipt: any) => {
    setAuditLoading(true);
    try {
      if (receipt.type === "lilas_purchase") {
        const res = await approveLilasPurchaseReceipt(receipt.id, auth.currentUser?.uid);
        setSelectedReceipt(null);
        triggerProcessing(
          `Compra de ${formatLilas(res.creditedAmount)} aprovada com sucesso!`,
          3000,
          "success",
        );
        logAdminAction(
          "Compra de Lilas confirmada",
          receipt.userName || "Cliente",
          receipt.userId || "",
          `${formatLilas(res.creditedAmount)} creditadas na conta.`,
        );
        return;
      }

      if (!auth.currentUser) throw new Error("Sessão inválida");
      const token = await auth.currentUser.getIdToken();
      const response = await fetch("/api/admin/review-receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ receiptId: receipt.id, action: "approve" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível aprovar.");
      setUsers((prev) =>
        prev.map((u) => (u.firebaseUid === receipt.userId ? { ...u, ...result.user } : u)),
      );
      setReceipts((prev) =>
        prev.map((r) =>
          r.id === receipt.id
            ? { ...r, status: "confirmed", approvedAt: new Date().toISOString() }
            : r,
        ),
      );
      setSelectedReceipt(null);
      triggerProcessing("Pagamento aprovado. O período contratado começa agora.", 3000, "success");
    } catch (err) {
      console.error("Error approving receipt:", err);
      alert(err instanceof Error ? err.message : "Ocorreu um erro ao aprovar o pagamento.");
    } finally {
      setAuditLoading(false);
    }
  };

  const handleRejectReceipt = async (receipt: any) => {
    setAuditLoading(true);
    try {
      const tempReason = rejectionReason.trim();
      const nowISO = new Date().toISOString();
      const expiredISO = new Date(Date.now() - 1000).toISOString();
      const adminIdentifier =
        auth.currentUser?.email ||
        auth.currentUser?.phoneNumber ||
        auth.currentUser?.uid ||
        "Administrador";

      if (receipt.type === "lilas_purchase") {
        await rejectLilasPurchaseReceipt(receipt.id, tempReason, auth.currentUser?.uid);
        setSelectedReceipt(null);
        triggerProcessing("Comprovativo de Lilas rejeitado.", 3000, "info");
        logAdminAction(
          "Compra de Lilas rejeitada",
          receipt.userName || "Cliente",
          receipt.userId || "",
          `Motivo: ${tempReason}`,
        );
        return;
      }

      if (!rejectionReason.trim()) throw new Error("Informe o motivo da rejeição.");
      if (!auth.currentUser) throw new Error("Sessão inválida");
      const token = await auth.currentUser.getIdToken();
      const response = await fetch("/api/admin/review-receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          receiptId: receipt.id,
          action: "reject",
          reason: rejectionReason.trim(),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível rejeitar.");
      setUsers((prev) =>
        prev.map((u) => (u.firebaseUid === receipt.userId ? { ...u, ...result.user } : u)),
      );
      setReceipts((prev) =>
        prev.map((r) =>
          r.id === receipt.id ? { ...r, status: "cancelled", rejectionReason: tempReason } : r,
        ),
      );
      setSelectedReceipt(null);
      setShowRejectDialog(false);
      setRejectionReason("");
      triggerProcessing(
        "Pagamento rejeitado. Cliente e parceiro notificados; dados preservados.",
        3000,
        "success",
      );
    } catch (err) {
      console.error("Error rejecting receipt:", err);
      triggerProcessing(
        err instanceof Error ? err.message : "Erro ao rejeitar comprovante.",
        3000,
        "error",
      );
    } finally {
      setAuditLoading(false);
    }
  };

  // Pre-configured cancellation messages (Requirement 4)
  const CANCELLATION_PRESET_MAP: Record<string, string> = {
    preset_1:
      "O comprovativo de pagamento apresentado já foi utilizado anteriormente e não pode ser aceite novamente para esta assinatura.",
    preset_2:
      "O comprovativo apresentado foi considerado inválido após verificação. Por esse motivo, a assinatura foi cancelada.",
    preset_3:
      "Não foi possível confirmar o recebimento do pagamento correspondente a esta assinatura. Por esse motivo, a assinatura foi cancelada.",
    custom: "",
  };

  const openCancelSubscriptionModal = (user: Partial<User>, receipt?: any) => {
    setSubscriptionToCancel({ user, receipt });
    setCancellationPreset("preset_3");
    setCancellationReasonText(CANCELLATION_PRESET_MAP.preset_3);
    setIsConfirmingCancel(false);
    setCancellationError("");
  };

  const handleCancelSubscription = (receipt: any) => {
    const targetUser = users.find(
      (u) => u.firebaseUid === receipt.userId || u.phone === receipt.userPhone,
    ) || {
      firebaseUid: receipt.userId,
      fullName: receipt.userName,
      shopName: receipt.userName,
      phone: receipt.userPhone,
      country: receipt.userCountry,
    };
    openCancelSubscriptionModal(targetUser, receipt);
  };

  const executeSubscriptionCancellation = async () => {
    if (!subscriptionToCancel || !subscriptionToCancel.user) return;
    const finalReason = cancellationReasonText.trim();
    if (!finalReason) {
      setCancellationError("Por favor, informe o motivo obrigatório do cancelamento.");
      return;
    }

    setCancellationLoading(true);
    setCancellationError("");

    const targetUser = subscriptionToCancel.user;
    const targetReceipt = subscriptionToCancel.receipt;
    const targetUserId =
      targetUser.firebaseUid || (targetReceipt?.userId ? String(targetReceipt.userId) : "");
    const userPhone = targetUser.phone || targetReceipt?.userPhone || "";
    const adminIdentifier =
      auth.currentUser?.email ||
      auth.currentUser?.phoneNumber ||
      auth.currentUser?.uid ||
      "Administrador";
    const nowISO = new Date().toISOString();

    try {
      const batch = writeBatch(firestoreDb);

      // 1. Permanently update user in Firestore: users/{targetUserId}
      if (targetUserId) {
        const userRef = doc(firestoreDb, "users", targetUserId);
        batch.update(userRef, {
          subscriptionPlan: "none",
          subscriptionStatus: "cancelled",
          subscriptionExpiresAt: new Date(Date.now() - 1000).toISOString(),
          lastCancellationReason: finalReason,
          lastCancelledAt: nowISO,
          lastCancelledByAdmin: adminIdentifier,
          updatedAt: Date.now(),
        });
      }

      // Also update users/{userPhone} if it exists as a separate document in phone-keyed collections
      if (userPhone && userPhone !== targetUserId) {
        try {
          const phoneUserRef = doc(firestoreDb, "users", userPhone);
          const pSnap = await getDocWithTimeout(phoneUserRef, 2000);
          if (pSnap && pSnap.exists()) {
            batch.update(phoneUserRef, {
              subscriptionPlan: "none",
              subscriptionStatus: "cancelled",
              subscriptionExpiresAt: new Date(Date.now() - 1000).toISOString(),
              lastCancellationReason: finalReason,
              lastCancelledAt: nowISO,
              lastCancelledByAdmin: adminIdentifier,
              updatedAt: Date.now(),
            });
          }
        } catch (e) {}
      }

      // 2. Update receipt if associated
      if (targetReceipt?.id) {
        const existingTimeline = Array.isArray(targetReceipt.timeline)
          ? targetReceipt.timeline
          : [];
        batch.update(doc(firestoreDb, "receipts", targetReceipt.id), {
          status: "cancelled",
          cancellationReason: finalReason,
          cancelledAt: nowISO,
          cancelledBy: adminIdentifier,
          timeline: [
            ...existingTimeline,
            {
              timestamp: nowISO,
              action: "cancelamento_manual",
              message: `Assinatura cancelada e acesso revogado pelo administrador (${adminIdentifier}). Motivo: ${finalReason}`,
              actor: adminIdentifier,
            },
          ],
          updatedAt: Date.now(),
        });
      } else if (targetUserId) {
        // If cancellation from user card without a specific receipt, cancel active receipts
        try {
          const userRecsSnap = await getDocsWithTimeout(
            query(collection(firestoreDb, "receipts"), where("userId", "==", targetUserId)),
            3500,
          );
          if (userRecsSnap && !userRecsSnap.empty) {
            userRecsSnap.forEach((rDoc: any) => {
              const rData = rDoc.data();
              if (
                rData.status === "confirmed" ||
                rData.status === "approved_ia" ||
                rData.status === "pending"
              ) {
                const existingTimeline = Array.isArray(rData.timeline) ? rData.timeline : [];
                batch.update(rDoc.ref, {
                  status: "cancelled",
                  cancellationReason: finalReason,
                  cancelledAt: nowISO,
                  cancelledBy: adminIdentifier,
                  timeline: [
                    ...existingTimeline,
                    {
                      timestamp: nowISO,
                      action: "cancelamento_manual",
                      message: `Assinatura cancelada e acesso revogado pelo administrador (${adminIdentifier}). Motivo: ${finalReason}`,
                      actor: adminIdentifier,
                    },
                  ],
                  updatedAt: Date.now(),
                });
              }
            });
          }
        } catch (e) {}
      }

      // 3. Update all bancas owned by this user so members inherit revocation in real time
      if (targetUserId) {
        try {
          const bancasSnap = await getDocsWithTimeout(
            query(collection(firestoreDb, "bancas"), where("ownerUid", "==", targetUserId)),
            3500,
          );
          if (bancasSnap && !bancasSnap.empty) {
            bancasSnap.forEach((bDoc: any) => {
              batch.update(bDoc.ref, {
                ownerHasActivePlan: false,
                ownerSubscriptionStatus: "cancelled",
                ownerSubscriptionPlan: "none",
                ownerSubscriptionExpiresAt: new Date(Date.now() - 1000).toISOString(),
                lastCancellationReason: finalReason,
                lastCancelledAt: nowISO,
                updatedAt: Date.now(),
              });
            });
          }
        } catch (e) {}
      }

      await batch.commit();

      // 4. Reverse partner commissions (Idempotent per Requirement 7 & 8)
      try {
        await reversePartnerRewardForPayment({
          referredUid: targetUserId,
          paymentId: targetReceipt?.transactionId || targetReceipt?.id,
          reason: finalReason,
          adminIdentifier,
        });
      } catch (revErr) {
        console.warn("Could not reverse partner reward on subscription cancellation:", revErr);
      }

      // Notify backend API endpoint for server-side persistence and backup file synchronization
      auth.currentUser
        ?.getIdToken()
        .then((adminToken) => {
          fetch("/api/admin/cancel-subscription", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
            },
            body: JSON.stringify({
              uid: targetUserId,
              phone: userPhone,
              allDocIds: [targetUserId, userPhone].filter(Boolean),
              reason: finalReason,
            }),
          }).catch((apiErr) => console.warn("Backend cancel-subscription sync non-fatal:", apiErr));
        })
        .catch(() => {});

      // 5. Notify the customer politely with stable ID
      try {
        const notifId = getStableNotificationId("sub_cancelled", targetReceipt?.id || targetUserId);
        await createOrUpdateSystemNotification({
          id: notifId,
          targetUserUid: targetUserId,
          title: "⚠️ Assinatura Cancelada",
          body: `A sua assinatura foi cancelada pelo administrador. Motivo: ${finalReason}. Aceda às configurações para renovar ou fale com o suporte.`,
          type: "subscription_cancelled",
          category: "sistema",
          tag: notifId,
          receiptId: targetReceipt?.id,
          actionTab: "configuracoes",
        });
      } catch (notifErr) {
        console.warn("Could not send cancellation notification:", notifErr);
      }

      // 6. Update local state
      setUsers((prev) =>
        prev.map((u) => {
          if (
            u.firebaseUid === targetUserId ||
            String(u.id) === String(targetUserId) ||
            (userPhone && u.phone === userPhone)
          ) {
            return {
              ...u,
              subscriptionPlan: "none",
              subscriptionStatus: "cancelled",
              subscriptionExpiresAt: new Date(Date.now() - 1000).toISOString(),
              lastCancellationReason: finalReason,
              lastCancelledAt: nowISO,
              lastCancelledByAdmin: adminIdentifier,
            };
          }
          return u;
        }),
      );

      if (targetReceipt?.id) {
        setReceipts((prev) =>
          prev.map((r) => {
            if (r.id === targetReceipt.id) {
              return {
                ...r,
                status: "cancelled",
                cancellationReason: finalReason,
                cancelledAt: nowISO,
                cancelledBy: adminIdentifier,
              };
            }
            return r;
          }),
        );
      }

      // Update selectedUserForDetails if open
      setSelectedUserForDetails((prev) => {
        if (!prev) return null;
        if (prev.firebaseUid === targetUserId || (userPhone && prev.phone === userPhone)) {
          return {
            ...prev,
            subscriptionPlan: "none",
            subscriptionStatus: "cancelled",
            subscriptionExpiresAt: new Date(Date.now() - 1000).toISOString(),
            lastCancellationReason: finalReason,
            lastCancelledAt: nowISO,
            lastCancelledByAdmin: adminIdentifier,
          };
        }
        return prev;
      });

      setSelectedReceipt(null);
      setSubscriptionToCancel(null);
      setIsConfirmingCancel(false);
      triggerProcessing(
        "Assinatura cancelada com sucesso e comissões revertidas.",
        3000,
        "success",
      );
      logAdminAction(
        "Assinatura cancelada",
        targetUser.shopName || targetUser.fullName || "Cliente",
        targetUserId,
        `Motivo: ${finalReason} | Admin: ${adminIdentifier}`,
      );
    } catch (err) {
      console.error("Error cancelling subscription:", err);
      setCancellationError("Ocorreu um erro ao cancelar a assinatura. Verifique a consola.");
    } finally {
      setCancellationLoading(false);
    }
  };

  return (
    <div
      className="space-y-6 flex-1 flex flex-col overflow-y-auto p-4 md:p-6"
      id="admin-panel-container"
    >
      {/* HEADER SECTION */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-neutral-100 pb-5 shrink-0">
        <div>
          <h2 className="text-xl font-black text-neutral-800 tracking-tight flex items-center space-x-2">
            <span className="w-5 h-5 flex items-center justify-center bg-[#F97316] text-white rounded-full text-[10px] font-black">
              A
            </span>
            <span>Área de Administração</span>
            {pendingCount > 0 && (
              <span className="bg-red-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full ml-2 animate-pulse">
                {pendingCount} Alertas
              </span>
            )}
          </h2>
          <p className="text-xs text-neutral-400 mt-1">
            Gestão completa de utilizadores, subscrições de planos, códigos promocionais de teste e
            revisão manual de comprovativos.
          </p>
        </div>

        {subTab === "users" && (
          <Button
            onClick={loadUsers}
            disabled={loading}
            className="px-4 py-2 bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-50 text-white rounded-xl text-xs font-black tracking-wider uppercase transition-all shadow-md shadow-orange-500/10 flex items-center space-x-2 cursor-pointer"
          >
            {loading ? (
              <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
            ) : null}
            <span>Sincronizar Lista</span>
          </Button>
        )}
      </div>

      {/* SUBTAB BAR */}
      <div className="flex bg-orange-50/60 p-1.5 rounded-xl border border-orange-200/80 mb-6 shrink-0 overflow-x-auto whitespace-nowrap scrollbar-hide shadow-2xs space-x-1.5">
        <Button
          onClick={() => setSubTab("users")}
          className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center space-x-2 shrink-0 active:scale-95 ${
            subTab === "users"
              ? "bg-[#F97316] text-white border border-[#F97316] shadow-sm"
              : "bg-white text-neutral-700 border border-orange-200/80 hover:bg-orange-100/70 hover:text-[#F97316]"
          }`}
        >
          <div className="relative flex items-center space-x-1.5">
            <Users className="w-4 h-4" />
            {unviewedUsersCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 bg-[#DC2626] text-white text-[8px] w-3.5 h-3.5 rounded-full flex items-center justify-center font-bold">
                {unviewedUsersCount}
              </span>
            )}
          </div>
          <span>Bancas</span>
          {pendingSalesUsersCount > 0 && (
            <span className="text-[8px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full font-bold ml-1 hidden sm:inline-block">
              {pendingSalesUsersCount} vendas
            </span>
          )}
        </Button>
        <Button
          onClick={() => setSubTab("checkout")}
          className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center space-x-2 shrink-0 active:scale-95 ${
            subTab === "checkout"
              ? "bg-[#F97316] text-white border border-[#F97316] shadow-sm"
              : "bg-white text-neutral-700 border border-orange-200/80 hover:bg-orange-100/70 hover:text-[#F97316]"
          }`}
        >
          <Settings2 className="w-4 h-4" />
          <span>Checkout</span>
        </Button>
        <Button
          onClick={() => setSubTab("audits")}
          className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center space-x-2 relative shrink-0 active:scale-95 ${
            subTab === "audits"
              ? "bg-[#F97316] text-white border border-[#F97316] shadow-sm"
              : "bg-white text-neutral-700 border border-orange-200/80 hover:bg-orange-100/70 hover:text-[#F97316]"
          }`}
        >
          <div className="relative">
            <Bell className="w-4 h-4" />
            {unviewedReceiptsCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 bg-[#DC2626] text-white text-[8px] w-3.5 h-3.5 rounded-full flex items-center justify-center font-bold">
                {unviewedReceiptsCount}
              </span>
            )}
          </div>
          <span>Auditoria</span>
        </Button>
        <Button
          onClick={() => setSubTab("preActivations")}
          className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center space-x-2 shrink-0 active:scale-95 ${
            subTab === "preActivations"
              ? "bg-[#F97316] text-white border border-[#F97316] shadow-sm"
              : "bg-white text-neutral-700 border border-orange-200/80 hover:bg-orange-100/70 hover:text-[#F97316]"
          }`}
        >
          <Sparkles
            className={`w-4 h-4 ${subTab === "preActivations" ? "animate-pulse text-white" : "text-[#F97316]"}`}
          />
          <span>Pré-Ativação</span>
        </Button>
        <Button
          onClick={() => setSubTab("system")}
          className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center space-x-2 shrink-0 active:scale-95 ${
            subTab === "system"
              ? "bg-[#F97316] text-white border border-[#F97316] shadow-sm"
              : "bg-white text-neutral-700 border border-orange-200/80 hover:bg-orange-100/70 hover:text-[#F97316]"
          }`}
        >
          <Info className="w-4 h-4" />
          <span>Sistema</span>
        </Button>
        <Button
          onClick={() => setSubTab("lilas")}
          className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center space-x-2 shrink-0 active:scale-95 ${
            subTab === "lilas"
              ? "bg-purple-700 text-white border border-purple-700 shadow-sm"
              : "bg-white text-neutral-700 border border-orange-200/80 hover:bg-orange-100/70 hover:text-[#F97316]"
          }`}
        >
          <Coins
            className={`w-4 h-4 ${subTab === "lilas" ? "text-yellow-300 animate-pulse" : "text-purple-600"}`}
          />
          <span>Gestão de Lilas</span>
        </Button>
        <Button
          onClick={() => setSubTab("syncLogs")}
          className={`px-4 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center space-x-2 shrink-0 active:scale-95 ${
            subTab === "syncLogs"
              ? "bg-[#F97316] text-white border border-[#F97316] shadow-sm"
              : "bg-white text-neutral-700 border border-orange-200/80 hover:bg-orange-100/70 hover:text-[#F97316]"
          }`}
        >
          <Activity
            className={`w-4 h-4 ${subTab === "syncLogs" ? "text-white animate-pulse" : "text-emerald-600"}`}
          />
          <span>Logs</span>
        </Button>
      </div>

      {subTab === "checkout" && <CheckoutSettingsTab />}

      {subTab === "lilas" && (
        <AdminLilasManagement users={users} currentAdminUid={auth.currentUser?.uid} />
      )}

      {/* SUBTAB 1: USERS LIST */}
      {subTab === "users" && (
        <>
          {/* METRICS GRID */}
          <div
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-7 gap-3"
            id="admin-stats-grid"
          >
            {isSyncingStats ? (
              Array.from({ length: 14 }).map((_, idx) => (
                <div
                  key={idx}
                  className="bg-white rounded-2xl p-4 border border-neutral-200 border-t-4 animate-pulse"
                >
                  <div className="h-2.5 bg-neutral-200 rounded w-1/2 mb-3"></div>
                  <div className="h-6 bg-neutral-200 rounded w-1/4"></div>
                </div>
              ))
            ) : (
              <>
                <div
                  onClick={() => setFilter("all")}
                  className={`bg-white rounded-2xl p-4 border border-t-4 border-t-neutral-800 relative overflow-hidden shadow-xs cursor-pointer hover:shadow-md transition-all ${filter === "all" ? "border-neutral-800 ring-2 ring-neutral-800/20" : "border-neutral-200"}`}
                >
                  <span className="text-[9px] font-black uppercase tracking-widest text-neutral-400 block mb-1">
                    Registadas
                  </span>
                  <p className="text-xl font-black text-neutral-800">{metrics.total}</p>
                </div>
                <div
                  onClick={() => setFilter("activity_active")}
                  className={`bg-white rounded-2xl p-4 border border-t-4 border-t-emerald-500 relative overflow-hidden shadow-xs cursor-pointer hover:shadow-md transition-all ${filter === "activity_active" ? "border-emerald-500 ring-2 ring-emerald-500/20" : "border-neutral-200"}`}
                >
                  <span className="text-[9px] font-black uppercase tracking-widest text-emerald-600 block mb-1">
                    Contas Ativas 🟢
                  </span>
                  <p className="text-xl font-black text-emerald-700">
                    {metrics.activeActivityCount}
                  </p>
                </div>
                <div
                  onClick={() => setFilter("activity_low")}
                  className={`bg-white rounded-2xl p-4 border border-t-4 border-t-amber-400 relative overflow-hidden shadow-xs cursor-pointer hover:shadow-md transition-all ${filter === "activity_low" ? "border-amber-400 ring-2 ring-amber-400/20" : "border-neutral-200"}`}
                >
                  <span className="text-[9px] font-black uppercase tracking-widest text-amber-600 block mb-1">
                    Pouca Atividade 🟡
                  </span>
                  <p className="text-xl font-black text-amber-700">{metrics.lowActivityCount}</p>
                </div>
                <div
                  onClick={() => setFilter("no_use")}
                  className={`bg-white rounded-2xl p-4 border border-t-4 border-t-neutral-400 relative overflow-hidden shadow-xs cursor-pointer hover:shadow-md transition-all ${filter === "no_use" ? "border-neutral-500 ring-2 ring-neutral-500/20" : "border-neutral-200"}`}
                >
                  <span className="text-[9px] font-black uppercase tracking-widest text-neutral-500 block mb-1">
                    Sem Utilização ⚠️
                  </span>
                  <p className="text-xl font-black text-neutral-700">{metrics.noUseCount}</p>
                </div>
                <div
                  onClick={() => setFilter("abandoned")}
                  className={`bg-white rounded-2xl p-4 border border-t-4 border-t-red-800 relative overflow-hidden shadow-xs cursor-pointer hover:shadow-md transition-all ${filter === "abandoned" ? "border-red-800 ring-2 ring-red-800/20" : "border-neutral-200"}`}
                >
                  <span className="text-[9px] font-black uppercase tracking-widest text-red-800 block mb-1">
                    Abandonadas 👻
                  </span>
                  <p className="text-xl font-black text-red-900">{metrics.abandonedCount}</p>
                </div>
                <div
                  onClick={() => setFilter("active")}
                  className={`bg-white rounded-2xl p-4 border border-t-4 border-t-green-500 relative overflow-hidden shadow-xs cursor-pointer hover:shadow-md transition-all ${filter === "active" ? "border-green-500 ring-2 ring-green-500/20" : "border-neutral-200"}`}
                >
                  <span className="text-[9px] font-black uppercase tracking-widest text-emerald-600 block mb-1">
                    Assinaturas Ativas
                  </span>
                  <p className="text-xl font-black text-emerald-700">{metrics.activeSubCount}</p>
                </div>
                <div
                  onClick={() => setFilter("expired")}
                  className={`bg-white rounded-2xl p-4 border border-t-4 border-t-red-500 relative overflow-hidden shadow-xs cursor-pointer hover:shadow-md transition-all ${filter === "expired" ? "border-red-500 ring-2 ring-red-500/20" : "border-neutral-200"}`}
                >
                  <span className="text-[9px] font-black uppercase tracking-widest text-red-500 block mb-1">
                    Expiradas 🔴
                  </span>
                  <p className="text-xl font-black text-red-600">{metrics.expiredSubCount}</p>
                </div>
                <div
                  onClick={() => setFilter("noPlan")}
                  className={`bg-white rounded-2xl p-4 border border-t-4 border-t-neutral-400 relative overflow-hidden shadow-xs cursor-pointer hover:shadow-md transition-all ${filter === "noPlan" ? "border-neutral-600 ring-2 ring-neutral-600/20" : "border-neutral-200"}`}
                >
                  <span className="text-[9px] font-black uppercase tracking-widest text-neutral-500 block mb-1">
                    Sem Plano ⚪
                  </span>
                  <p className="text-xl font-black text-neutral-700">
                    {metrics.neverSubscribedCount}
                  </p>
                </div>
                <div
                  onClick={() => setFilter("teste")}
                  className={`bg-white rounded-2xl p-4 border border-t-4 border-t-orange-400 relative overflow-hidden shadow-xs cursor-pointer hover:shadow-md transition-all ${filter === "teste" ? "border-orange-400 ring-2 ring-orange-400/20" : "border-neutral-200"}`}
                >
                  <span className="text-[9px] font-black uppercase tracking-widest text-orange-600 block mb-1">
                    Em Teste 🎁
                  </span>
                  <p className="text-xl font-black text-orange-700">{metrics.trialSubCount}</p>
                </div>
                <div
                  onClick={() => setFilter("blocked")}
                  className={`bg-white rounded-2xl p-4 border border-t-4 border-t-red-600 relative overflow-hidden shadow-xs cursor-pointer hover:shadow-md transition-all ${filter === "blocked" ? "border-red-600 ring-2 ring-red-600/20" : "border-neutral-200"}`}
                >
                  <span className="text-[9px] font-black uppercase tracking-widest text-red-600 block mb-1">
                    Bloqueadas 🔒
                  </span>
                  <p className="text-xl font-black text-red-700">{metrics.blockedCount}</p>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-neutral-200 border-t-4 border-t-green-600 relative overflow-hidden shadow-xs">
                  <span className="text-[9px] font-black uppercase tracking-widest text-green-600 block mb-1">
                    Clientes Online 🟢
                  </span>
                  <p className="text-xl font-black text-green-700">
                    {users.filter((u) => isUserOnline(u)).length}
                  </p>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-neutral-200 border-t-4 border-t-blue-500 relative overflow-hidden shadow-xs">
                  <span className="text-[9px] font-black uppercase tracking-widest text-blue-600 block mb-1">
                    Produtos Cadastrados 📦
                  </span>
                  <p className="text-xl font-black text-blue-700">{metrics.totalProductsCount}</p>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-neutral-200 border-t-4 border-t-purple-500 relative overflow-hidden shadow-xs">
                  <span className="text-[9px] font-black uppercase tracking-widest text-purple-600 block mb-1">
                    Vendas Realizadas 🛒
                  </span>
                  <p className="text-xl font-black text-purple-700">{metrics.totalSalesCount}</p>
                </div>
                <div className="bg-white rounded-2xl p-4 border border-neutral-200 border-t-4 border-t-[#F97316] col-span-2 relative overflow-hidden shadow-xs">
                  <span className="text-[9px] font-black uppercase tracking-widest text-[#F97316] block mb-1">
                    Faturamento Real Total 💰
                  </span>
                  <p className="text-xl font-black text-neutral-800 font-mono">
                    MT{" "}
                    {(metrics?.totalRevenueSum || 0).toLocaleString("pt-PT", {
                      maximumFractionDigits: 0,
                    })}
                  </p>
                </div>
              </>
            )}
          </div>
          {/* SMART ALERTS SECTION */}
          {smartAlerts.length > 0 && (
            <div className="space-y-2" id="admin-smart-alerts-container">
              {smartAlerts.map((alert, index) => (
                <div
                  key={index}
                  onClick={alert.actionFilter}
                  className={`flex items-center justify-between p-3.5 rounded-2xl border text-xs font-semibold cursor-pointer hover:shadow-xs transition-all ${
                    alert.type === "danger"
                      ? "bg-red-50/70 border-red-100 text-red-800"
                      : alert.type === "warning"
                        ? "bg-amber-50/70 border-amber-100 text-amber-800"
                        : "bg-blue-50/70 border-blue-100 text-blue-800"
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <span className="text-base">
                      {alert.type === "danger" ? "🚨" : alert.type === "warning" ? "⚠️" : "🔔"}
                    </span>
                    <span>{alert.message}</span>
                  </div>
                  <span className="text-[9px] font-black uppercase tracking-widest underline decoration-2 hover:no-underline shrink-0">
                    Filtrar e Resolver →
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* SHARE DEMO CARD */}
          <div
            className="bg-white rounded-2xl border border-neutral-200 p-5 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
            id="admin-share-demo-card"
          >
            <div className="space-y-1">
              <div className="flex items-center space-x-2">
                <span className="p-1.5 bg-orange-50 text-[#F97316] rounded-lg">
                  <Share2 className="w-4 h-4 animate-pulse" />
                </span>
                <h3 className="text-sm font-bold text-neutral-800">Partilhar Demonstração</h3>
              </div>
              <p className="text-xs text-neutral-400 font-medium">
                Envie o acesso direto à demonstração do APP Minha Banca para potenciais clientes.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                onClick={handleCopyDemoLink}
                className="flex-grow sm:flex-grow-0 px-4 py-2.5 border border-neutral-200 hover:bg-neutral-50 active:scale-95 text-neutral-700 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center space-x-1.5 cursor-pointer"
              >
                {copiedDemoLink ? (
                  <Check className="w-3.5 h-3.5 text-green-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedDemoLink ? "Copiado!" : "Copiar Link"}</span>
              </Button>
              <Button
                onClick={handleShareDemoLink}
                className="flex-grow sm:flex-grow-0 px-4 py-2.5 bg-[#F97316] hover:bg-[#EA580C] active:scale-95 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md shadow-orange-500/10 flex items-center justify-center space-x-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Partilhar</span>
              </Button>
            </div>
          </div>

          {/* ATIVIDADE DIÁRIA (HOJE) SECTION */}
          <div
            className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4 shadow-xs"
            id="admin-daily-activity-today"
          >
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
              <div className="space-y-0.5">
                <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-1.5">
                  <Activity className="w-4 h-4 text-[#F97316] animate-pulse" />
                  <span>Atividade Diária Real (Hoje) ({activeUsersToday.length})</span>
                </h3>
                <p className="text-[10px] text-neutral-400 font-medium">
                  Contas que movimentaram o aplicativo hoje (sessão ligada, sincronização real de
                  dados ou restauros). Sem simulação.
                </p>
              </div>
              <div className="text-[9px] font-bold text-neutral-500 bg-neutral-100 px-2 py-1 rounded-lg shrink-0">
                Hoje:{" "}
                {new Date().toLocaleDateString("pt-PT", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </div>
            </div>

            {activeUsersToday.length === 0 ? (
              <div className="text-center py-6 text-neutral-400 text-xs font-semibold flex flex-col items-center justify-center space-y-1 bg-neutral-50 rounded-xl border border-dashed border-neutral-200">
                <Activity className="w-6 h-6 text-neutral-300 stroke-1" />
                <span>Nenhuma banca registou atividade real hoje até ao momento.</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {activeUsersToday.map(({ user, events }, idx) => {
                  const online = isUserOnline(user);
                  return (
                    <div
                      key={
                        user.firebaseUid
                          ? `active-user-${user.firebaseUid}`
                          : `active-user-${user.phone || idx}`
                      }
                      className="bg-neutral-50/40 hover:bg-neutral-50 border border-neutral-200 p-3.5 rounded-xl transition-all hover:shadow-2xs space-y-2 flex flex-col justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-extrabold text-neutral-800 text-[11px] truncate max-w-[150px]">
                            {user.shopName || "Banca Sem Nome"}
                          </span>
                          <span
                            className={`inline-flex items-center space-x-1 text-[8px] font-black uppercase px-1.5 py-0.5 rounded ${
                              online
                                ? "bg-green-100 text-green-700"
                                : "bg-neutral-100 text-neutral-500"
                            }`}
                          >
                            <span
                              className={`w-1 h-1 rounded-full ${online ? "bg-green-500 animate-pulse" : "bg-neutral-400"}`}
                            ></span>
                            <span>{online ? "Online" : "Offline"}</span>
                          </span>
                        </div>
                        <div className="text-[9px] text-neutral-400 font-mono font-bold">
                          {user.phone || "Sem telefone"}
                        </div>
                      </div>

                      <div className="space-y-1 pt-1.5 border-t border-neutral-200/50">
                        <span className="text-[8px] font-black text-neutral-400 uppercase tracking-widest block">
                          Ações Executadas:
                        </span>
                        {events.length === 0 ? (
                          <span className="text-[9px] text-neutral-500 font-medium italic">
                            Atividade de consulta de ecrã
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {events.map((evt, idx) => (
                              <span
                                key={idx}
                                className="text-[9px] bg-white border border-neutral-250 text-neutral-600 font-bold px-1.5 py-0.5 rounded-md shadow-3xs"
                              >
                                {evt}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* SEARCH AND FILTERS */}
          <div
            className="bg-white rounded-2xl border border-neutral-200 p-4 space-y-4 shadow-xs"
            id="admin-filters-section"
          >
            <div className="flex flex-col md:flex-row gap-4">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-3.5" />
                <input
                  type="text"
                  placeholder="Pesquisar por banca, titular ou telefone..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-neutral-50 hover:bg-neutral-100 focus:bg-white border border-neutral-100 hover:border-neutral-200 focus:border-[#F97316] text-xs font-medium px-4 py-3 pl-10 rounded-xl outline-none transition-all placeholder:text-neutral-400 text-neutral-700"
                />
              </div>

              <div className="flex gap-2">
                <Button
                  onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
                  className={`px-4 py-3 border text-xs font-bold rounded-xl flex items-center space-x-1.5 transition-all cursor-pointer ${
                    showAdvancedFilters
                      ? "bg-orange-50 border-orange-200 text-[#F97316]"
                      : "bg-neutral-50 border-neutral-200 hover:bg-neutral-100 text-neutral-600"
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Filtros e Ordenação Avançada</span>
                  <ChevronDown
                    className={`w-3 h-3 transition-transform ${showAdvancedFilters ? "rotate-180" : ""}`}
                  />
                </Button>
              </div>
            </div>

            {/* Advanced Filters Panel */}
            {showAdvancedFilters && (
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 p-4 bg-neutral-50 rounded-2xl border border-neutral-100 animate-fade-in text-xs">
                {/* City/Address/NUIT search */}
                <div className="space-y-1">
                  <label className="text-[9px] font-black text-neutral-400 uppercase tracking-widest block">
                    Localidade / Endereço / NUIT
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: Maputo, BR, NUIT..."
                    value={advSearchCity}
                    onChange={(e) => setAdvSearchCity(e.target.value)}
                    className="w-full bg-white hover:bg-neutral-100 focus:bg-white border border-neutral-200 px-3 py-2.5 rounded-xl text-xs outline-none focus:ring-1 focus:ring-[#F97316] text-neutral-700"
                  />
                </div>

                {/* Plan Selection */}
                <div className="space-y-1">
                  <label className="text-[9px] font-black text-neutral-400 uppercase tracking-widest block">
                    Plano Contratado
                  </label>
                  <select
                    value={advSearchPlan}
                    onChange={(e) => setAdvSearchPlan(e.target.value)}
                    className="w-full bg-white hover:bg-neutral-100 border border-neutral-200 px-3 py-2.5 rounded-xl text-xs font-bold text-neutral-700 outline-none focus:ring-1 focus:ring-[#F97316]"
                  >
                    <option value="all">Todos os Planos</option>
                    <option value="teste">Teste (7 Dias)</option>
                    <option value="trimestral">Trimestral</option>
                    <option value="semestral">Semestral</option>
                    <option value="anual">Anual</option>
                    <option value="bianual">2 Anos (Dois Anos)</option>
                  </select>
                </div>

                {/* Subscription Status Filter */}
                <div className="space-y-1">
                  <label className="text-[9px] font-black text-neutral-400 uppercase tracking-widest block">
                    Estado de Utilização / Conexão
                  </label>
                  <select
                    value={advSearchStatus}
                    onChange={(e) => setAdvSearchStatus(e.target.value)}
                    className="w-full bg-white hover:bg-neutral-100 border border-neutral-200 px-3 py-2.5 rounded-xl text-xs font-bold text-neutral-700 outline-none focus:ring-1 focus:ring-[#F97316]"
                  >
                    <option value="all">Qualquer Estado</option>
                    <option value="active">🟢 Ativos (Sem Bloqueio)</option>
                    <option value="expired">🔴 Assinaturas Expiradas</option>
                    <option value="blocked">🔒 Contas Bloqueadas</option>
                    <option value="online">🟢 Clientes Online</option>
                    <option value="offline">⚪ Clientes Offline</option>
                    <option value="trial">🎁 Período de Teste</option>
                    <option value="inactive_30">⚠️ Inativos (Mais de 30 Dias)</option>
                    <option value="never_used">❌ Nunca Utilizaram App</option>
                  </select>
                </div>

                {/* Smart Sorting */}
                <div className="space-y-1">
                  <label className="text-[9px] font-black text-neutral-400 uppercase tracking-widest block">
                    Ordenação Inteligente
                  </label>
                  <select
                    value={sorting}
                    onChange={(e) => setSorting(e.target.value as any)}
                    className="w-full bg-white hover:bg-neutral-100 border border-neutral-200 px-3 py-2.5 rounded-xl text-xs font-bold text-neutral-700 outline-none focus:ring-1 focus:ring-[#F97316]"
                  >
                    <option value="newest">📅 Data de Cadastro (Mais Recente)</option>
                    <option value="oldest">📅 Data de Cadastro (Mais Antiga)</option>
                    <option value="highest_revenue">💰 Maior Faturamento</option>
                    <option value="lowest_revenue">💰 Menor Faturamento</option>
                    <option value="most_active">⚡ Última Atividade Recente</option>
                    <option value="least_active">⚡ Inativos Há Mais Tempo</option>
                    <option value="most_sales">🛒 Maior Volume de Vendas</option>
                    <option value="online_first">🟢 Conexão Online Primeiro</option>
                  </select>
                </div>
              </div>
            )}

            <div
              className="flex items-center gap-2 overflow-x-auto pb-1.5 max-w-full"
              id="admin-tab-filter-container"
            >
              <Button
                onClick={() => setFilter("all")}
                className={`px-4 py-2 text-[11px] font-black uppercase tracking-wider rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 ${filter === "all" ? "bg-neutral-900 text-white shadow-md" : "bg-neutral-100 hover:bg-neutral-200 text-neutral-600"}`}
              >
                Todas ({metrics.total})
              </Button>
              <Button
                onClick={() => setFilter("activity_active")}
                className={`px-4 py-2 text-[11px] font-black uppercase tracking-wider rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 ${filter === "activity_active" ? "bg-emerald-600 text-white shadow-md" : "bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200"}`}
              >
                🟢 Ativas ({metrics.activeActivityCount})
              </Button>
              <Button
                onClick={() => setFilter("activity_low")}
                className={`px-4 py-2 text-[11px] font-black uppercase tracking-wider rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 ${filter === "activity_low" ? "bg-amber-600 text-white shadow-md" : "bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200"}`}
              >
                🟡 Pouca Atividade ({metrics.lowActivityCount})
              </Button>
              <Button
                onClick={() => setFilter("no_use")}
                className={`px-4 py-2 text-[11px] font-black uppercase tracking-wider rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 ${filter === "no_use" ? "bg-neutral-700 text-white shadow-md" : "bg-neutral-100 hover:bg-neutral-200 text-neutral-700 border border-neutral-300"}`}
              >
                ⚠️ Sem Uso ({metrics.noUseCount})
              </Button>
              <Button
                onClick={() => setFilter("abandoned")}
                className={`px-4 py-2 text-[11px] font-black uppercase tracking-wider rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 ${filter === "abandoned" ? "bg-red-800 text-white shadow-md" : "bg-red-50 hover:bg-red-100 text-red-800 border border-red-200"}`}
              >
                👻 Abandonadas ({metrics.abandonedCount})
              </Button>
              <Button
                onClick={() => setFilter("plano_ativo")}
                className={`px-4 py-2 text-[11px] font-black uppercase tracking-wider rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 ${filter === "plano_ativo" ? "bg-teal-600 text-white shadow-md" : "bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200"}`}
              >
                Assinatura Ativa (
                {
                  users.filter((u) => getUserAccountState(u, receipts).state === "plano_ativo")
                    .length
                }
                )
              </Button>
              <Button
                onClick={() => setFilter("plano_teste")}
                className={`px-4 py-2 text-[11px] font-black uppercase tracking-wider rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 ${filter === "plano_teste" ? "bg-violet-600 text-white shadow-md" : "bg-violet-50 hover:bg-violet-100 text-violet-800 border border-violet-200"}`}
              >
                🟣 Teste ({metrics.trialSubCount})
              </Button>
              <Button
                onClick={() => setFilter("pagamento_em_analise")}
                className={`px-4 py-2 text-[11px] font-black uppercase tracking-wider rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 ${filter === "pagamento_em_analise" ? "bg-amber-600 text-white shadow-md" : "bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200"}`}
              >
                🟡 Em Análise ({metrics.pendingAnalysisCount})
              </Button>
              <Button
                onClick={() => setFilter("aguardando_pagamento")}
                className={`px-4 py-2 text-[11px] font-black uppercase tracking-wider rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 ${filter === "aguardando_pagamento" ? "bg-sky-600 text-white shadow-md" : "bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200"}`}
              >
                🔵 Aguardando ({metrics.awaitingPaymentCount})
              </Button>
              <Button
                onClick={() => setFilter("novo_utilizador")}
                className={`px-4 py-2 text-[11px] font-black uppercase tracking-wider rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 ${filter === "novo_utilizador" ? "bg-slate-700 text-white shadow-md" : "bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300"}`}
              >
                ⚪ Novos ({metrics.newUserCount})
              </Button>
              <Button
                onClick={() => setFilter("plano_expirado")}
                className={`px-4 py-2 text-[11px] font-black uppercase tracking-wider rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 ${filter === "plano_expirado" ? "bg-red-600 text-white shadow-md" : "bg-red-50 hover:bg-red-100 text-red-800 border border-red-200"}`}
              >
                🔴 Expiradas ({metrics.expiredSubCount})
              </Button>
              <Button
                onClick={() => setFilter("blocked")}
                className={`px-4 py-2 text-[11px] font-black uppercase tracking-wider rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 ${filter === "blocked" ? "bg-rose-900 text-white shadow-md" : "bg-neutral-100 hover:bg-neutral-200 text-neutral-600"}`}
              >
                🔒 Bloqueadas ({metrics.blockedCount})
              </Button>
            </div>
          </div>

          {/* DESKTOP VIEW: ADVANCED TABLE WITH STICKY HEADERS & STICKY ACTIONS */}
          <div className="hidden md:flex flex-col bg-white rounded-2xl border border-neutral-200 overflow-hidden shadow-xs flex-1">
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse min-w-[1050px]">
                <thead className="sticky top-0 z-30 bg-neutral-50/95 backdrop-blur-xs border-b border-neutral-200 text-[10px] font-black uppercase tracking-wider text-neutral-400 select-none">
                  <tr>
                    <th className="px-5 py-3.5 sticky left-0 z-40 bg-neutral-50/95 backdrop-blur-xs border-r border-neutral-200/80 shadow-[2px_0_6px_rgba(0,0,0,0.03)] min-w-[260px]">
                      Banca / Titular / Telefone
                    </th>
                    <th className="px-4 py-3.5 min-w-[170px]">País & Sincronização</th>
                    <th className="px-4 py-3.5 min-w-[220px]">Auditoria de Atividade</th>
                    <th className="px-4 py-3.5 min-w-[180px]">Métricas & Faturamento</th>
                    <th className="px-4 py-3.5 min-w-[160px]">Plano & Status</th>
                    <th className="px-5 py-3.5 sticky right-0 z-40 bg-neutral-50/95 backdrop-blur-xs text-right border-l border-neutral-200/80 shadow-[-2px_0_6px_rgba(0,0,0,0.03)] min-w-[210px]">
                      Ações
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 text-xs text-neutral-700 font-medium">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-16 text-center text-neutral-400 font-bold">
                        Nenhum utilizador encontrado com os filtros atuais.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u, uIdx) => {
                      const cInfo = getUserCountryInfo(u);
                      const { isActive } = getSubscriptionDetails(u);
                      const showWhatsAppInactive = !isActive && !u.blocked && u.phone;
                      const showWhatsAppActive = isActive && !u.blocked && u.phone;
                      const firstName = u.fullName ? u.fullName.split(" ")[0] : "utilizador";
                      const creationTime = formatCreationTime(u.createdAt);
                      const messageInactive = `Olá, ${firstName} 👋 Sou do suporte do APP Minha Banca.\n\nVi que criou a sua conta ${creationTime}, mas ainda não conseguiu avançar.\n\nFicou com alguma dúvida ou encontrou alguma dificuldade? Posso ajudar 😊`;
                      const messageActive = `Olá, ${firstName} 👋 Tudo bem?\n\nSou do suporte do APP Minha Banca. Passando apenas para saber se está a conseguir usar o aplicativo normalmente e se existe alguma dificuldade ou dúvida que precisa de ajuda. 😊`;
                      const whatsappLinkInactive = showWhatsAppInactive
                        ? `https://wa.me/${u.phone ? u.phone.replace(/[^0-9]/g, "") : ""}?text=${encodeURIComponent(messageInactive)}`
                        : "";
                      const whatsappLinkActive = showWhatsAppActive
                        ? `https://wa.me/${u.phone ? u.phone.replace(/[^0-9]/g, "") : ""}?text=${encodeURIComponent(messageActive)}`
                        : "";
                      const online = isUserOnline(u);
                      const stats = getUserStats(u);
                      const lastSyncTime = u.lastSyncAt
                        ? new Date(u.lastSyncAt)
                        : u.updatedAt
                          ? new Date(u.updatedAt)
                          : new Date(u.createdAt);
                      const hasPendingData = !!(
                        (u.pendingSalesCount && u.pendingSalesCount > 0) ||
                        (u.pendingProductsCount && u.pendingProductsCount > 0) ||
                        (u.pendingDebtsCount && u.pendingDebtsCount > 0) ||
                        (u.pendingDocumentsCount && u.pendingDocumentsCount > 0) ||
                        (u.pendingHistoryCount && u.pendingHistoryCount > 0)
                      );

                      const subDetails = getSubscriptionDetails(u);
                      const subInd = getSubscriptionStatusIndicator(u);

                      return (
                        <tr
                          key={
                            u.firebaseUid
                              ? `user-row-${u.firebaseUid}`
                              : `user-row-${u.phone || uIdx}`
                          }
                          className="hover:bg-neutral-50/70 transition-all group"
                        >
                          {/* STICKY LEFT COLUMN: SHOP IDENTIFICATION */}
                          <td className="px-5 py-3.5 sticky left-0 z-20 bg-white group-hover:bg-neutral-50/90 transition-all border-r border-neutral-100 shadow-[2px_0_6px_rgba(0,0,0,0.03)]">
                            <div className="flex items-center space-x-3">
                              <div className="relative shrink-0">
                                <div className="w-10 h-10 bg-[#F97316]/10 text-[#F97316] rounded-xl flex items-center justify-center font-black uppercase text-xs border border-[#F97316]/20">
                                  {u.shopName ? u.shopName[0] : "B"}
                                </div>
                                <span
                                  className={`absolute -bottom-1 -right-1 w-3 h-3 rounded-full border-2 border-white flex items-center justify-center ${
                                    online ? "bg-green-500" : "bg-neutral-300"
                                  }`}
                                  title={online ? "Online agora" : "Offline"}
                                >
                                  {online && (
                                    <span className="absolute w-2 h-2 rounded-full bg-green-400 animate-ping" />
                                  )}
                                </span>
                              </div>
                              <div className="min-w-0">
                                <p className="font-extrabold text-neutral-900 leading-tight flex items-center gap-1.5 truncate">
                                  <span className="truncate">{u.shopName || "Sem Nome"}</span>
                                  {!u.adminViewed && (
                                    <span className="text-[8px] bg-orange-100 text-orange-600 px-1.5 py-0.5 rounded font-black uppercase tracking-wider shrink-0">
                                      Novo
                                    </span>
                                  )}
                                </p>
                                <span className="text-[10px] text-neutral-500 font-semibold truncate block mt-0.5">
                                  {u.fullName || "Sem titular"}
                                </span>
                                <div className="flex items-center gap-1.5 mt-1">
                                  <span className="font-mono text-[10px] text-neutral-600 font-bold">
                                    {formatPhoneNicely(u)}
                                  </span>
                                  <span
                                    className={`text-[8px] font-black uppercase px-1 py-0.2 rounded ${
                                      online
                                        ? "bg-green-100 text-green-700"
                                        : "bg-neutral-100 text-neutral-500"
                                    }`}
                                  >
                                    {online ? "Online" : "Offline"}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* PAÍS & SINCRONIZAÇÃO */}
                          <td className="px-4 py-3.5">
                            <div className="space-y-1">
                              <div className="flex items-center space-x-1.5">
                                <span className="text-sm">{cInfo.flag}</span>
                                <span className="font-bold text-neutral-700 text-xs">
                                  {cInfo.name}
                                </span>
                              </div>
                              <p className="text-[10px] text-neutral-400 font-mono flex items-center gap-1">
                                <Clock className="w-3 h-3 text-neutral-300 shrink-0" />
                                <span>
                                  {lastSyncTime.toLocaleDateString()}{" "}
                                  {lastSyncTime.toLocaleTimeString([], {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </span>
                              </p>
                              {hasPendingData ? (
                                <span className="inline-flex items-center text-[8px] font-black text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.2 rounded">
                                  ⚠️ Pendências
                                </span>
                              ) : (
                                <span className="inline-flex items-center text-[8px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded">
                                  ✓ Sincronizado
                                </span>
                              )}
                            </div>
                          </td>

                          {/* AUDITORIA DE ATIVIDADE */}
                          <td className="px-4 py-3.5">
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={`inline-flex items-center text-[9px] font-black px-2 py-0.5 rounded border ${stats.activityBadgeClass}`}
                                >
                                  {stats.activityLabel}
                                </span>
                                {stats.daysSinceActivity !== undefined && (
                                  <span className="text-[9px] text-neutral-500 font-semibold bg-neutral-100 px-1.5 py-0.5 rounded">
                                    {stats.daysSinceActivity === 0
                                      ? "Hoje"
                                      : `${stats.daysSinceActivity}d sem op.`}
                                  </span>
                                )}
                              </div>
                              <p
                                className="text-[10px] text-neutral-600 font-medium leading-tight line-clamp-1"
                                title={stats.activityReason}
                              >
                                {stats.activityReason}
                              </p>
                              {stats.lastRealActivityDesc && (
                                <p
                                  className="text-[9px] text-neutral-500 font-mono flex items-center gap-1 line-clamp-1"
                                  title={stats.lastRealActivityDesc}
                                >
                                  <Activity className="w-3 h-3 text-neutral-400 shrink-0" />
                                  <span>{stats.lastRealActivityDesc}</span>
                                </p>
                              )}
                            </div>
                          </td>

                          {/* MÉTRICAS & FATURAMENTO */}
                          <td className="px-4 py-3.5">
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="text-neutral-400 font-semibold">Vendas 30d:</span>
                                <strong className="text-neutral-800 font-mono">
                                  {stats.salesCount30d || stats.salesCount || 0}
                                </strong>
                              </div>
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="text-neutral-400 font-semibold">Produtos:</span>
                                <span className="font-mono text-neutral-700 font-bold">
                                  {stats.productsCount || 0}{" "}
                                  <span className="text-[8px] text-neutral-400">
                                    ({stats.totalStockUnits || 0} un)
                                  </span>
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-[10px] pt-1 border-t border-neutral-100">
                                <span className="text-neutral-400 font-semibold">Faturamento:</span>
                                <strong className="text-neutral-900 font-mono font-bold">
                                  MT{" "}
                                  {(stats.totalSold || 0).toLocaleString("pt-PT", {
                                    maximumFractionDigits: 0,
                                  })}
                                </strong>
                              </div>
                            </div>
                          </td>

                          {/* PLANO & STATUS */}
                          <td className="px-4 py-3.5">
                            <div className="space-y-1">
                              <span
                                className={`inline-block px-2 py-0.5 text-[8px] font-black uppercase rounded ${
                                  subInd.planName.toLowerCase().includes("teste")
                                    ? "bg-orange-100 text-orange-700"
                                    : subInd.planName.toLowerCase().includes("mensal")
                                      ? "bg-blue-100 text-blue-700"
                                      : subInd.planName.toLowerCase().includes("anual")
                                        ? "bg-purple-100 text-purple-700"
                                        : "bg-neutral-100 text-neutral-600"
                                }`}
                              >
                                {subInd.planName.toUpperCase()}
                              </span>
                              <div>
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold border ${subInd.badgeClass}`}
                                >
                                  {subInd.label}
                                </span>
                              </div>
                              {subDetails.expiresDate && (
                                <p className="text-[9px] text-neutral-400 font-mono">
                                  Exp: {safeFormatDate(subDetails.expiresDate) || "-"}
                                </p>
                              )}
                            </div>
                          </td>

                          {/* STICKY RIGHT COLUMN: ACTIONS */}
                          <td className="px-5 py-3.5 sticky right-0 z-20 bg-white group-hover:bg-neutral-50/90 transition-all text-right border-l border-neutral-100 shadow-[-2px_0_6px_rgba(0,0,0,0.03)]">
                            <div className="flex items-center justify-end space-x-1.5 flex-wrap gap-y-1">
                              <Button
                                onClick={() => {
                                  setSelectedUserForDetails(u);
                                  setDetailsTab("id");
                                  setLiveStats(getUserStats(u));
                                  if (!u.adminViewed && u.firebaseUid) {
                                    markUserAsViewed(u.firebaseUid);
                                  }
                                }}
                                className="px-2.5 py-1.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-[10px] font-black uppercase transition-all cursor-pointer shadow-xs flex items-center gap-1"
                                title="Ver Ficha Completa do Cliente"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Ficha</span>
                              </Button>

                              <Button
                                onClick={() => {
                                  setUserToRenew(u);
                                  const currPlan = (u.subscriptionPlan || "").toLowerCase();
                                  if (currPlan.includes("teste")) setRenewalPlan("teste");
                                  else if (currPlan.includes("semestral"))
                                    setRenewalPlan("semestral");
                                  else if (currPlan.includes("anual") && !currPlan.includes("bi"))
                                    setRenewalPlan("anual");
                                  else if (
                                    currPlan.includes("bianual") ||
                                    currPlan.includes("dois")
                                  )
                                    setRenewalPlan("bianual");
                                  else setRenewalPlan("trimestral");
                                  setCustomRenewalDays(90);
                                  setRenewalAdminNotes("");
                                }}
                                className="px-2.5 py-1.5 bg-[#F97316]/10 hover:bg-[#F97316] text-[#F97316] hover:text-white border border-[#F97316]/20 rounded-xl text-[10px] font-black uppercase transition-all cursor-pointer flex items-center gap-1 shadow-xs"
                                title="Renovar ou Ativar Plano Manualmente"
                              >
                                <Calendar className="w-3 h-3" />
                                <span>Renovar</span>
                              </Button>

                              {u.blocked ? (
                                <Button
                                  onClick={() => handleUnblock(u)}
                                  className="px-2.5 py-1.5 bg-green-50 hover:bg-green-100 text-green-700 border border-green-200 rounded-xl text-[10px] font-black uppercase transition-all cursor-pointer"
                                  title="Desbloquear Conta"
                                >
                                  Desbloquear
                                </Button>
                              ) : (
                                <Button
                                  onClick={() => setUserToBlock(u)}
                                  className="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-[#DC2626] border border-red-200 rounded-xl text-[10px] font-black uppercase transition-all cursor-pointer"
                                  title="Bloquear Acesso"
                                >
                                  Bloquear
                                </Button>
                              )}

                              {showWhatsAppInactive && (
                                <a
                                  href={whatsappLinkInactive}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-[10px] font-black uppercase transition-all cursor-pointer flex items-center justify-center shadow-xs"
                                  title="Contactar via WhatsApp"
                                >
                                  <Phone className="w-3.5 h-3.5" />
                                </a>
                              )}

                              {showWhatsAppActive && (
                                <a
                                  href={whatsappLinkActive}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-[10px] font-black uppercase transition-all cursor-pointer flex items-center justify-center shadow-xs"
                                  title="Contactar via WhatsApp"
                                >
                                  <Phone className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* MOBILE VIEW: MODERN VERTICAL ADMINISTRATIVE CARDS (NO HORIZONTAL SCROLL) */}
          <div className="block md:hidden space-y-3.5" id="admin-mobile-user-cards">
            {filteredUsers.length === 0 ? (
              <div className="bg-white rounded-2xl border border-neutral-200 p-8 text-center text-neutral-400 font-bold text-xs">
                Nenhum utilizador encontrado com os filtros atuais.
              </div>
            ) : (
              filteredUsers.map((u, uIdx) => {
                const cInfo = getUserCountryInfo(u);
                const { isActive } = getSubscriptionDetails(u);
                const showWhatsAppInactive = !isActive && !u.blocked && u.phone;
                const showWhatsAppActive = isActive && !u.blocked && u.phone;
                const firstName = u.fullName ? u.fullName.split(" ")[0] : "utilizador";
                const creationTime = formatCreationTime(u.createdAt);
                const messageInactive = `Olá, ${firstName} 👋 Sou do suporte do APP Minha Banca.\n\nVi que criou a sua conta ${creationTime}, mas ainda não conseguiu avançar.\n\nFicou com alguma dúvida ou encontrou alguma dificuldade? Posso ajudar 😊`;
                const messageActive = `Olá, ${firstName} 👋 Tudo bem?\n\nSou do suporte do APP Minha Banca. Passando apenas para saber se está a conseguir usar o aplicativo normalmente e se existe alguma dificuldade ou dúvida que precisa de ajuda. 😊`;
                const whatsappLinkInactive = showWhatsAppInactive
                  ? `https://wa.me/${u.phone ? u.phone.replace(/[^0-9]/g, "") : ""}?text=${encodeURIComponent(messageInactive)}`
                  : "";
                const whatsappLinkActive = showWhatsAppActive
                  ? `https://wa.me/${u.phone ? u.phone.replace(/[^0-9]/g, "") : ""}?text=${encodeURIComponent(messageActive)}`
                  : "";
                const online = isUserOnline(u);
                const stats = getUserStats(u);
                const lastSyncTime = u.lastSyncAt
                  ? new Date(u.lastSyncAt)
                  : u.updatedAt
                    ? new Date(u.updatedAt)
                    : new Date(u.createdAt);
                const subInd = getSubscriptionStatusIndicator(u);

                return (
                  <div
                    key={
                      u.firebaseUid
                        ? `user-card-mob-${u.firebaseUid}`
                        : `user-card-mob-${u.phone || uIdx}`
                    }
                    className="bg-white rounded-2xl border border-neutral-200/90 p-4 shadow-xs space-y-3.5"
                  >
                    {/* Top Row: Shop Avatar, Name, Badges */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center space-x-3 min-w-0">
                        <div className="relative shrink-0">
                          <div className="w-11 h-11 bg-[#F97316]/10 text-[#F97316] rounded-2xl flex items-center justify-center font-black uppercase text-sm border border-[#F97316]/20">
                            {u.shopName ? u.shopName[0] : "B"}
                          </div>
                          <span
                            className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-white flex items-center justify-center ${
                              online ? "bg-green-500" : "bg-neutral-300"
                            }`}
                          >
                            {online && (
                              <span className="absolute w-2 h-2 rounded-full bg-green-400 animate-ping" />
                            )}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <h4 className="font-extrabold text-neutral-900 text-sm leading-tight truncate flex items-center gap-1.5">
                            <span className="truncate">{u.shopName || "Sem Nome"}</span>
                            {!u.adminViewed && (
                              <span className="text-[8px] bg-orange-100 text-orange-600 px-1.5 py-0.5 rounded font-black uppercase shrink-0">
                                Novo
                              </span>
                            )}
                          </h4>
                          <p className="text-xs text-neutral-500 font-semibold truncate mt-0.5">
                            {u.fullName || "Sem titular"}
                          </p>
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-neutral-600 mt-0.5">
                            <Phone className="w-3 h-3 text-neutral-400 shrink-0" />
                            <span>{formatPhoneNicely(u)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`px-2 py-0.5 text-[8px] font-black uppercase rounded ${
                            subInd.planName.toLowerCase().includes("teste")
                              ? "bg-orange-100 text-orange-700"
                              : subInd.planName.toLowerCase().includes("mensal")
                                ? "bg-blue-100 text-blue-700"
                                : subInd.planName.toLowerCase().includes("anual")
                                  ? "bg-purple-100 text-purple-700"
                                  : "bg-neutral-100 text-neutral-600"
                          }`}
                        >
                          {subInd.planName.toUpperCase()}
                        </span>
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded text-[8px] font-bold border ${subInd.badgeClass}`}
                        >
                          {subInd.label}
                        </span>
                      </div>
                    </div>

                    {/* Activity State & Geographic Details */}
                    <div className="bg-neutral-50 p-2.5 rounded-xl border border-neutral-100 space-y-1.5">
                      <div className="flex items-center justify-between text-[10px]">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-[8px] font-black uppercase border px-1.5 py-0.5 rounded ${stats.activityBadgeClass}`}
                          >
                            {stats.activityLabel}
                          </span>
                          <span className="text-neutral-500 font-medium truncate max-w-[150px]">
                            {stats.activityReason}
                          </span>
                        </div>
                        <span className="text-neutral-500 font-semibold text-[10px] shrink-0">
                          {cInfo.flag} {cInfo.name}
                        </span>
                      </div>
                      {stats.lastRealActivityDesc && (
                        <p className="text-[9px] text-neutral-500 font-mono flex items-center gap-1 truncate">
                          <Activity className="w-3 h-3 text-neutral-400 shrink-0" />
                          <span className="truncate">{stats.lastRealActivityDesc}</span>
                        </p>
                      )}
                    </div>

                    {/* KPI 3-Column Grid */}
                    <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
                      <div className="bg-neutral-50/80 p-2 rounded-xl border border-neutral-100">
                        <span className="text-neutral-400 block text-[8px] uppercase font-bold">
                          Vendas 30d
                        </span>
                        <strong className="text-neutral-800 font-mono text-xs">
                          {stats.salesCount30d || stats.salesCount || 0}
                        </strong>
                      </div>
                      <div className="bg-neutral-50/80 p-2 rounded-xl border border-neutral-100">
                        <span className="text-neutral-400 block text-[8px] uppercase font-bold">
                          Produtos
                        </span>
                        <strong className="text-neutral-800 font-mono text-xs">
                          {stats.productsCount || 0}
                        </strong>
                      </div>
                      <div className="bg-neutral-50/80 p-2 rounded-xl border border-neutral-100">
                        <span className="text-neutral-400 block text-[8px] uppercase font-bold">
                          Faturamento
                        </span>
                        <strong className="text-neutral-900 font-mono text-xs">
                          MT{" "}
                          {(stats.totalSold || 0).toLocaleString("pt-PT", {
                            maximumFractionDigits: 0,
                          })}
                        </strong>
                      </div>
                    </div>

                    {/* Meta info & Synchronization */}
                    <div className="flex items-center justify-between text-[9px] text-neutral-400 font-medium px-1">
                      <span>Sinc: {lastSyncTime.toLocaleDateString()}</span>
                      <span>
                        v{(u as any).appVersion || "1.0.3"} • {(u as any).environment || "Produção"}
                      </span>
                    </div>

                    {/* Action Bar (Finger friendly) */}
                    <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-neutral-100">
                      <Button
                        onClick={() => {
                          setSelectedUserForDetails(u);
                          setDetailsTab("id");
                          setLiveStats(getUserStats(u));
                          if (!u.adminViewed && u.firebaseUid) {
                            markUserAsViewed(u.firebaseUid);
                          }
                        }}
                        className="py-2.5 px-2 bg-neutral-900 hover:bg-neutral-800 active:scale-95 text-white rounded-xl text-[10px] font-black uppercase tracking-wider text-center transition-all cursor-pointer flex items-center justify-center gap-1 shadow-xs"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Ficha</span>
                      </Button>

                      <Button
                        onClick={() => {
                          setUserToRenew(u);
                          const currPlan = (u.subscriptionPlan || "").toLowerCase();
                          if (currPlan.includes("teste")) setRenewalPlan("teste");
                          else if (currPlan.includes("semestral")) setRenewalPlan("semestral");
                          else if (currPlan.includes("anual") && !currPlan.includes("bi"))
                            setRenewalPlan("anual");
                          else if (currPlan.includes("bianual") || currPlan.includes("dois"))
                            setRenewalPlan("bianual");
                          else setRenewalPlan("trimestral");
                          setCustomRenewalDays(90);
                          setRenewalAdminNotes("");
                        }}
                        className="py-2.5 px-2 bg-[#F97316] hover:bg-[#EA580C] active:scale-95 text-white rounded-xl text-[10px] font-black uppercase tracking-wider text-center transition-all cursor-pointer flex items-center justify-center gap-1 shadow-xs"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Renovar</span>
                      </Button>

                      {u.blocked ? (
                        <Button
                          onClick={() => handleUnblock(u)}
                          className="py-2.5 px-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-[10px] font-black uppercase tracking-wider text-center transition-all cursor-pointer flex items-center justify-center"
                        >
                          <span>Desbloquear</span>
                        </Button>
                      ) : (
                        <Button
                          onClick={() => setUserToBlock(u)}
                          className="py-2.5 px-2 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-xl text-[10px] font-black uppercase tracking-wider text-center transition-all cursor-pointer flex items-center justify-center"
                        >
                          <span>Bloquear</span>
                        </Button>
                      )}
                    </div>

                    {(showWhatsAppInactive || showWhatsAppActive) && (
                      <a
                        href={showWhatsAppInactive ? whatsappLinkInactive : whatsappLinkActive}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-[10px] font-black uppercase tracking-wider text-center transition-all flex items-center justify-center gap-1.5 shadow-xs"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>Contactar via WhatsApp</span>
                      </a>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {/* SUBTAB 3: RECEIPT AUDIT TRAIL */}
      {subTab === "audits" && (
        <div className="space-y-4 flex-1 flex flex-col overflow-hidden">
          {/* Filters Bar */}
          <div className="flex space-x-1 bg-white p-2 rounded-2xl border border-neutral-200 shrink-0 max-w-2xl overflow-x-auto">
            {[
              { id: "all", label: "Todos" },
              { id: "pending", label: "Pendentes" },

              { id: "error", label: "Erros" },
              { id: "confirmed", label: "Confirmados" },
              { id: "cancelled", label: "Cancelados" },
            ].map((opt) => (
              <Button
                key={opt.id}
                onClick={() => setReceiptFilter(opt.id as any)}
                className={`px-3 py-2 text-[10px] font-black uppercase tracking-wider rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                  receiptFilter === opt.id
                    ? "bg-[#F97316] text-white shadow-md shadow-orange-500/10"
                    : "text-neutral-500 hover:text-neutral-700 bg-neutral-50 hover:bg-neutral-100"
                }`}
              >
                {opt.label}
              </Button>
            ))}
          </div>

          {/* Receipts list - Desktop Table / Mobile Cards */}
          <div className="bg-white rounded-2xl border border-neutral-200 overflow-hidden flex-1 flex flex-col">
            {/* Desktop Table View */}
            <div className="hidden md:block overflow-y-auto flex-1">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-neutral-50/50 border-b border-neutral-200 text-[10px] font-black uppercase tracking-wider text-neutral-400">
                    <th className="px-6 py-4">Banca / Utilizador</th>
                    <th className="px-6 py-4">Operação & Plano</th>
                    <th className="px-6 py-4">Valores (Esperado / Pago)</th>
                    <th className="px-6 py-4">Conferência Manual</th>
                    <th className="px-6 py-4">Status</th>
                    <th className="px-6 py-4 text-right">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 text-xs text-neutral-600 font-medium">
                  {groupedAuditUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-neutral-400 font-bold">
                        Nenhum comprovante de pagamento registado.
                      </td>
                    </tr>
                  ) : (
                    groupedAuditUsers.map((g, gIdx) => {
                      const r = g.latestReceipt;
                      const isAiApproved = r.iaResult?.approved;
                      const isRenewal =
                        r.operationType === "renovacao" ||
                        (r.operationTypeLabel &&
                          r.operationTypeLabel.toLowerCase().includes("renov"));
                      const currencySymbol =
                        (r.userCountry || g.userCountry) === "BR" ? "R$" : "MT";
                      const expAmount =
                        r.expectedAmount !== undefined ? r.expectedAmount : r.amount || 0;
                      const paidAmount =
                        r.extractedAmount !== undefined
                          ? r.extractedAmount
                          : r.paidAmount !== undefined
                            ? r.paidAmount
                            : r.iaResult?.amount || 0;

                      return (
                        <tr
                          key={
                            g.userId
                              ? `audit-user-${g.userId}`
                              : `audit-user-phone-${g.userPhone || gIdx}`
                          }
                          className={`hover:bg-neutral-50/35 transition-all ${g.hasUnviewedPending ? "bg-orange-50/20" : ""}`}
                        >
                          <td className="px-6 py-4">
                            <div className="flex items-center space-x-3">
                              <div className="shrink-0">
                                {!g.hasUnviewedPending ? (
                                  <div
                                    className="w-7 h-7 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-400"
                                    title="Visualizado"
                                  >
                                    <Eye className="w-4 h-4" />
                                  </div>
                                ) : (
                                  <div
                                    className="w-7 h-7 rounded-full bg-orange-100 flex items-center justify-center text-[#F97316] animate-pulse"
                                    title="Novo Envio"
                                  >
                                    <Bell className="w-3.5 h-3.5" />
                                  </div>
                                )}
                              </div>
                              <div>
                                <p className="font-bold text-neutral-800 flex items-center gap-2">
                                  <span>{r.holderName || g.userName || "Sem titular"}</span>
                                  {!g.hasUnviewedPending ? (
                                    <span className="inline-flex items-center text-[8px] font-black uppercase text-neutral-400 bg-neutral-50 border border-neutral-100 px-1 rounded-md">
                                      Visualizado
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center text-[8px] font-black uppercase text-orange-600 bg-orange-50 border border-orange-100 px-1 rounded-md animate-pulse">
                                      Novo
                                    </span>
                                  )}
                                </p>
                                <span className="text-[10px] text-neutral-400 block mt-0.5">
                                  {g.userPhone} (
                                  {(g.userCountry || "MZ") === "BR" ? "Brasil 🇧🇷" : "Moçambique 🇲🇿"}
                                  )
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="space-y-1">
                              <div>
                                {isRenewal ? (
                                  <span className="inline-flex items-center space-x-1 bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded text-[8px] font-black uppercase border border-indigo-200">
                                    <RefreshCw className="w-2.5 h-2.5 mr-0.5 animate-spin-slow" />
                                    <span>Renovação</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center space-x-1 bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded text-[8px] font-black uppercase border border-emerald-200">
                                    <Sparkles className="w-2.5 h-2.5 mr-0.5" />
                                    <span>Nova Ativação</span>
                                  </span>
                                )}
                              </div>
                              <span className="font-bold uppercase text-[#F97316] text-[11px] block">
                                Plano {r.planId || r.planName || "Trimestral"}
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="space-y-0.5 font-mono text-[11px]">
                              <div className="text-neutral-500 font-medium">
                                Esperado:{" "}
                                <span className="font-bold text-neutral-800">
                                  {expAmount} {currencySymbol}
                                </span>
                              </div>
                              <div className="text-neutral-500 font-medium">
                                Conferido:{" "}
                                <span
                                  className={`font-bold ${paidAmount >= expAmount ? "text-green-600" : "text-neutral-800"}`}
                                >
                                  {paidAmount} {currencySymbol}
                                </span>
                              </div>
                              <span className="text-[9px] text-neutral-400 font-sans block">
                                {g.receipts.length} envio(s)
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex flex-col space-y-1 max-w-[240px]">
                              <div className="flex items-center space-x-1.5">
                                {isAiApproved ? (
                                  <span className="inline-flex items-center space-x-1 bg-green-50 text-green-700 px-2 py-0.5 rounded text-[9px] font-bold border border-green-100">
                                    <span>VÁLIDO (AUTO)</span>
                                  </span>
                                ) : r.status === "error" ? (
                                  <span className="inline-flex items-center space-x-1 bg-rose-50 text-rose-700 px-2 py-0.5 rounded text-[9px] font-bold border border-rose-200">
                                    <span>ERRO TÉCNICO</span>
                                  </span>
                                ) : r.status === "rejected_ia" ? (
                                  <span className="inline-flex items-center space-x-1 bg-red-50 text-red-700 px-2 py-0.5 rounded text-[9px] font-bold border border-red-100">
                                    <span>REJEITADO (IA)</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center space-x-1 bg-amber-50 text-amber-700 px-2 py-0.5 rounded text-[9px] font-bold border border-amber-100">
                                    <span>VERIF. MANUAL</span>
                                  </span>
                                )}
                              </div>
                              <span
                                className="text-[10px] text-neutral-500 truncate block"
                                title={r.iaResult?.explanation || "Auditoria regular."}
                              >
                                {r.iaResult?.explanation || "Auditoria regular."}
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex flex-col space-y-1 items-start">
                              {getStatusBadge(r.status)}
                              {g.pendingCount > 0 && r.status !== "pending" && (
                                <span className="text-[9px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                                  +{g.pendingCount} pendente
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-4 text-right">
                            <Button
                              onClick={() => {
                                setSelectedAuditUser(g);
                                // mark all pending and pending_payment as viewed for this user
                                g.receipts.forEach((rcpt) => {
                                  if (
                                    (rcpt.status === "pending_review" ||
                                      rcpt.status === "pending" ||
                                      rcpt.status === "pending_payment") &&
                                    !rcpt.adminViewed
                                  ) {
                                    markReceiptAsViewed(rcpt.id);
                                  }
                                });
                              }}
                              className="px-3 py-1.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer inline-flex items-center space-x-1"
                            >
                              <span>Ver Histórico</span>
                            </Button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards View */}
            <div className="block md:hidden overflow-y-auto flex-1 p-4 space-y-4 bg-neutral-50/50">
              {groupedAuditUsers.length === 0 ? (
                <div className="text-center py-12 text-neutral-400 font-bold text-xs bg-white rounded-2xl border border-neutral-100">
                  Nenhum comprovante de pagamento registado.
                </div>
              ) : (
                groupedAuditUsers.map((g, gIdx) => {
                  const r = g.latestReceipt;
                  const isAiApproved = r.iaResult?.approved;
                  const isRenewal =
                    r.operationType === "renovacao" ||
                    (r.operationTypeLabel && r.operationTypeLabel.toLowerCase().includes("renov"));
                  const currencySymbol = (r.userCountry || g.userCountry) === "BR" ? "R$" : "MT";
                  const expAmount =
                    r.expectedAmount !== undefined ? r.expectedAmount : r.amount || 0;
                  const paidAmount =
                    r.extractedAmount !== undefined
                      ? r.extractedAmount
                      : r.paidAmount !== undefined
                        ? r.paidAmount
                        : r.iaResult?.amount || 0;

                  return (
                    <div
                      key={
                        g.userId
                          ? `audit-card-${g.userId}`
                          : `audit-card-phone-${g.userPhone || gIdx}`
                      }
                      className={`bg-white rounded-2xl border ${g.hasUnviewedPending ? "border-[#F97316]/40 shadow-orange-500/5" : "border-neutral-200 shadow-xs"} p-4 space-y-3`}
                    >
                      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2">
                        <div className="flex items-start space-x-2.5 min-w-0">
                          <div className="shrink-0 mt-0.5">
                            {!g.hasUnviewedPending ? (
                              <div className="w-7 h-7 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-400">
                                <Eye className="w-4 h-4" />
                              </div>
                            ) : (
                              <div className="w-7 h-7 rounded-full bg-orange-100 flex items-center justify-center text-[#F97316] animate-pulse">
                                <Bell className="w-3.5 h-3.5" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <h4 className="font-bold text-neutral-800 text-xs flex items-center gap-2 flex-wrap">
                              <span className="truncate">
                                {r.holderName || g.userName || "Sem titular"}
                              </span>
                              {!g.hasUnviewedPending ? (
                                <span className="text-[8px] font-black uppercase text-neutral-400 bg-neutral-50 border border-neutral-100 px-1 rounded">
                                  Visto
                                </span>
                              ) : (
                                <span className="text-[8px] font-black uppercase text-orange-600 bg-orange-50 border border-orange-100 px-1 rounded animate-pulse">
                                  Novo
                                </span>
                              )}
                            </h4>
                            <span className="text-[10px] text-neutral-400 block mt-0.5 truncate">
                              {g.userPhone} (
                              {(g.userCountry || "MZ") === "BR" ? "Brasil 🇧🇷" : "Moçambique 🇲🇿"})
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-col items-start sm:items-end space-y-1 shrink-0">
                          {getStatusBadge(r.status)}
                          {g.pendingCount > 0 && r.status !== "pending" && (
                            <span className="text-[9px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 text-center">
                              +{g.pendingCount} pendente
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[10px] pt-1.5 border-t border-neutral-100">
                        <div>
                          <span className="text-neutral-400 font-semibold block">Operação:</span>
                          {isRenewal ? (
                            <span className="inline-flex items-center text-[8px] font-black text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200 uppercase">
                              Renovação de Plano
                            </span>
                          ) : (
                            <span className="inline-flex items-center text-[8px] font-black text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 uppercase">
                              Nova Ativação
                            </span>
                          )}
                        </div>
                        <div>
                          <span className="text-neutral-400 font-semibold block">
                            Plano Requisitado:
                          </span>
                          <span className="font-bold text-[#F97316] uppercase">
                            Plano {r.planId || r.planName}
                          </span>
                        </div>
                        <div>
                          <span className="text-neutral-400 font-semibold block">
                            Esperado vs Pago:
                          </span>
                          <span className="font-mono font-bold text-neutral-800 block">
                            {expAmount} {currencySymbol} / {paidAmount} {currencySymbol}
                          </span>
                        </div>
                        <div>
                          <span className="text-neutral-400 font-semibold block">
                            Total de Envios:
                          </span>
                          <span className="font-mono font-bold text-neutral-800 block">
                            {g.receipts.length} comprovante(s)
                          </span>
                        </div>
                      </div>

                      <div className="bg-neutral-50/80 p-2.5 rounded-xl border border-neutral-150 text-[10px] space-y-1">
                        <div className="flex items-center space-x-1 font-bold text-neutral-700">
                          <Sparkles
                            className={`w-3.5 h-3.5 shrink-0 ${isAiApproved ? "text-green-600" : r.status === "error" || r.status === "rejected_ia" ? "text-red-500" : "text-amber-500"}`}
                          />
                          <span className="uppercase text-[8px] tracking-wider shrink-0">
                            Revisão do Comprovativo:
                          </span>
                          {isAiApproved ? (
                            <span className="text-[8px] text-green-700 bg-green-50 px-1 rounded font-black shrink-0">
                              OK
                            </span>
                          ) : r.status === "error" ? (
                            <span className="text-[8px] text-rose-700 bg-rose-50 px-1 rounded font-black shrink-0">
                              ERRO
                            </span>
                          ) : r.status === "rejected_ia" ? (
                            <span className="text-[8px] text-red-700 bg-red-50 px-1 rounded font-black shrink-0">
                              RECUSADO
                            </span>
                          ) : (
                            <span className="text-[8px] text-amber-700 bg-amber-50 px-1 rounded font-black shrink-0">
                              MANUAL
                            </span>
                          )}
                        </div>
                        <p className="text-neutral-500 text-[10px] line-clamp-2 leading-tight">
                          {r.iaResult?.explanation || "Verificação de pagamento rotineira."}
                        </p>
                      </div>

                      <div className="flex justify-end pt-2">
                        <Button
                          onClick={() => {
                            setSelectedAuditUser(g);
                            g.receipts.forEach((rcpt) => {
                              if (
                                (rcpt.status === "pending_review" ||
                                  rcpt.status === "pending" ||
                                  rcpt.status === "pending_payment") &&
                                !rcpt.adminViewed
                              ) {
                                markReceiptAsViewed(rcpt.id);
                              }
                            });
                          }}
                          className="w-full py-2 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-[10px] font-black uppercase tracking-wider text-center transition-all cursor-pointer"
                        >
                          Ver Histórico Completo
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === "preActivations" && (
        <div className="flex-1 flex flex-col md:flex-row gap-6 p-4 overflow-y-auto">
          {/* Column 1: Add New Pre-Activation Form */}
          <div className="w-full md:w-1/3 bg-white border border-neutral-200 rounded-3xl p-6 h-fit shadow-xs space-y-4">
            <div>
              <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-1.5">
                <Sparkles className="w-5 h-5 text-[#F97316]" />
                <span>Nova Pré-Ativação</span>
              </h3>
              <p className="text-[10px] text-neutral-400 mt-1">
                Registe o número de telefone de um comerciante associado a um plano antes que ele
                crie a conta.
              </p>
            </div>

            <form onSubmit={handleCreatePreActivation} className="space-y-4">
              <div className="space-y-1">
                <label className="text-[9px] font-black text-neutral-400 uppercase tracking-widest block">
                  Número de Telefone (Formato Internacional)
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-neutral-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={prePhone}
                    onChange={(e) => setPrePhone(e.target.value)}
                    placeholder="Ex: +258841234567 ou +5511999999999"
                    className="w-full bg-neutral-50 hover:bg-neutral-100 focus:bg-white border border-neutral-200 pl-9 pr-3 py-2.5 rounded-xl text-xs outline-none focus:ring-1 focus:ring-[#F97316]"
                  />
                </div>
                <span className="text-[9px] text-neutral-400 block mt-0.5">
                  Nota: Inclua sempre o indicativo do país (ex: +258 ou +55).
                </span>
              </div>

              <div className="space-y-1">
                <label className="text-[9px] font-black text-neutral-400 uppercase tracking-widest block">
                  Selecione o Plano a Associar
                </label>
                <select
                  value={prePlan}
                  onChange={(e) => setPrePlan(e.target.value as any)}
                  className="w-full bg-neutral-50 hover:bg-neutral-100 focus:bg-white border border-neutral-200 px-3 py-2.5 rounded-xl text-xs font-bold text-neutral-700 outline-none focus:ring-1 focus:ring-[#F97316]"
                >
                  <option value="trimestral">Plano Trimestral (90 Dias)</option>
                  <option value="semestral">Plano Semestral (180 Dias)</option>
                  <option value="anual">Plano Anual (365 Dias)</option>
                  <option value="bianual">Plano de 2 Anos (730 Dias)</option>
                </select>
              </div>

              <Button
                type="submit"
                disabled={preLoading}
                className="w-full py-2.5 bg-[#F97316] hover:bg-[#EA580C] disabled:opacity-50 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md shadow-orange-500/10 cursor-pointer"
              >
                {preLoading ? "Gravando..." : "Criar Pré-Ativação"}
              </Button>
            </form>
          </div>

          {/* Column 2: Active Pre-Activations List */}
          <div className="flex-1 bg-white border border-neutral-200 rounded-3xl p-6 flex flex-col shadow-xs min-h-[400px]">
            <div className="mb-4">
              <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-1.5">
                <Clock className="w-5 h-5 text-neutral-500" />
                <span>Pré-Ativações</span>
              </h3>
              <p className="text-[10px] text-neutral-400 mt-1">
                Lista de números registados que serão ativados automaticamente na criação da conta.
              </p>
            </div>

            <div className="flex-1 overflow-y-auto max-h-[500px] space-y-2">
              {preActivations.length === 0 ? (
                <div className="text-center py-12 text-neutral-400 text-xs font-bold">
                  Nenhum número pré-ativado de momento.
                </div>
              ) : (
                preActivations.map((p) => (
                  <div
                    key={p.id}
                    className="flex justify-between items-center bg-neutral-50 p-3.5 rounded-2xl border border-neutral-100 hover:border-neutral-200 transition-all"
                  >
                    <div>
                      <div className="flex items-center space-x-2">
                        <span className="font-mono text-xs font-bold text-neutral-800">
                          {p.phone}
                        </span>
                        {p.activated ? (
                          <span className="text-[8px] font-black uppercase bg-green-100 text-green-700 px-1.5 py-0.5 rounded-md">
                            Ativado
                          </span>
                        ) : (
                          <span className="text-[8px] font-black uppercase bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-md animate-pulse">
                            Pendente
                          </span>
                        )}
                      </div>
                      <div className="text-[9px] text-neutral-400 mt-1 font-semibold">
                        <span>
                          Plano: <strong className="text-neutral-600 uppercase">{p.planId}</strong>
                        </span>
                        <span className="mx-2">•</span>
                        <span>Registado em: {safeFormatDate(p.createdAt) || "-"}</span>
                      </div>
                    </div>

                    {!p.activated && (
                      <Button
                        onClick={() => handleDeletePreActivation(p.id)}
                        className="p-1.5 text-neutral-400 hover:text-red-500 hover:bg-red-50 rounded-xl transition-all cursor-pointer"
                        title="Remover pré-ativação"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === "system" && (
        <div className="flex-1 flex flex-col md:flex-row gap-6 p-4 overflow-y-auto bg-neutral-50/30">
          {/* Column 1: Atualizações do Sistema */}
          <div className="w-full md:w-1/2 bg-white border border-neutral-200 rounded-3xl p-6 shadow-xs space-y-6 flex flex-col">
            <div>
              <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-2">
                <Info className="w-5 h-5 text-[#F97316]" />
                <span>Atualizações do Sistema</span>
              </h3>
              <p className="text-[10px] text-neutral-400 mt-1">
                Status, versão instalada e registro de melhorias do Minha Banca.
              </p>
            </div>

            {/* Current version badge card */}
            <div className="bg-neutral-50 rounded-2xl border border-neutral-100 p-4 relative overflow-hidden flex items-center justify-between">
              <div>
                <span className="text-[8px] font-black uppercase tracking-widest text-neutral-400 block mb-0.5">
                  Versão Atual Instalada
                </span>
                <p className="text-2xl font-black text-neutral-800">Versão 2.4.3</p>
                <p className="text-[10px] text-neutral-500 font-bold mt-1">
                  Atualizado em: <span className="text-neutral-700">19/07/2026 às 11:45</span>
                </p>
              </div>
              <div className="bg-green-100 text-green-700 px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider shadow-xs animate-pulse">
                Ativo & Otimizado
              </div>
            </div>

            {/* Improvement List */}
            <div className="space-y-3">
              <span className="text-[9px] font-black text-neutral-400 uppercase tracking-widest block">
                Lista de Melhorias Implementadas
              </span>
              <div className="bg-neutral-50/50 rounded-2xl border border-neutral-100 p-4 space-y-3">
                <div className="flex items-start space-x-2.5">
                  <div className="w-1.5 h-1.5 rounded-full bg-[#F97316] mt-1.5 shrink-0" />
                  <div className="text-xs">
                    <p className="font-bold text-neutral-700">
                      Correção de Sincronização do Admin e Filtros Modernizados
                    </p>
                    <p className="text-[10px] text-neutral-400 font-medium">
                      Correção robusta do "loop de pendências" nos dispositivos ao forçar
                      reavaliação limpa e migração do layout de Dívidas para chips horizontais
                      otimizados para telemóveis.
                    </p>
                  </div>
                </div>
                <div className="flex items-start space-x-2.5">
                  <div className="w-1.5 h-1.5 rounded-full bg-green-600 mt-1.5 shrink-0" />
                  <div className="text-xs">
                    <p className="font-bold text-neutral-700">
                      Sincronização Paralela Ultrarrápida
                    </p>
                    <p className="text-[10px] text-neutral-400 font-medium">
                      Paralelização simultânea inteligente dos lotes de sincronização (Dexie DB para
                      Firestore) e controle de concorrência com travas de estado.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Version History Timeline */}
            <div className="space-y-3 flex-1 overflow-y-auto max-h-[220px] pr-1">
              <span className="text-[9px] font-black text-neutral-400 uppercase tracking-widest block">
                Histórico de Versões
              </span>
              <div className="relative border-l border-neutral-200 pl-4 ml-1 space-y-4">
                <div className="relative">
                  <div className="absolute -left-[20.5px] top-1 w-2.5 h-2.5 rounded-full bg-neutral-300 border border-white" />
                  <p className="text-[10px] font-black text-neutral-600 uppercase">Versão 2.4.2</p>
                  <p className="text-[9px] text-neutral-400 font-semibold">19/07/2026 às 11:30</p>
                  <p className="text-[10px] text-neutral-500 font-medium mt-0.5">
                    Otimização profunda do fluxo do Dexie e correção inicial do conflito
                    local/nuvem.
                  </p>
                </div>
                <div className="relative">
                  <div className="absolute -left-[20.5px] top-1 w-2.5 h-2.5 rounded-full bg-neutral-300 border border-white" />
                  <p className="text-[10px] font-black text-neutral-600 uppercase">Versão 2.4.1</p>
                  <p className="text-[9px] text-neutral-400 font-semibold">19/07/2026 às 10:44</p>
                  <p className="text-[10px] text-neutral-500 font-medium mt-0.5">
                    Implantação de gráficos estatísticos em tempo real de uso e subaba de sistema.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Column 2: Histórico Administrativo */}
          <div className="flex-1 bg-white border border-neutral-200 rounded-3xl p-6 flex flex-col shadow-xs min-h-[400px]">
            <div className="mb-4">
              <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-2">
                <History className="w-5 h-5 text-neutral-500" />
                <span>Histórico de Ações Administrativas</span>
              </h3>
              <p className="text-[10px] text-neutral-400 mt-1">
                Registro permanente e auditável de todas as intervenções executadas no sistema.
              </p>
            </div>

            <div className="flex-1 overflow-y-auto max-h-[500px] space-y-2 pr-1">
              {adminLogs.length === 0 ? (
                <div className="text-center py-16 text-neutral-400 text-xs font-bold flex flex-col items-center justify-center space-y-2">
                  <History className="w-8 h-8 text-neutral-300 stroke-1" />
                  <span>Nenhuma ação administrativa registrada ainda no histórico.</span>
                </div>
              ) : (
                adminLogs.map((log) => (
                  <div
                    key={log.id}
                    className="bg-neutral-50 p-4 rounded-2xl border border-neutral-100 hover:border-neutral-200 transition-all text-xs"
                  >
                    <div className="flex justify-between items-start">
                      <div className="space-y-0.5">
                        <div className="flex items-center space-x-2">
                          <span
                            className={`px-2 py-0.5 text-[8px] font-black uppercase rounded-md ${
                              log.action?.includes("bloque")
                                ? "bg-red-100 text-red-700"
                                : log.action?.includes("Plano")
                                  ? "bg-blue-100 text-blue-700"
                                  : "bg-green-100 text-green-700"
                            }`}
                          >
                            {log.action}
                          </span>
                          <span className="font-bold text-neutral-700">{log.userName}</span>
                        </div>
                        <p className="text-[10px] text-neutral-500 font-semibold">
                          ID Utilizador:{" "}
                          <span className="font-mono font-bold text-neutral-600">{log.userId}</span>
                        </p>
                      </div>
                      <span className="font-mono text-[9px] text-neutral-400 font-bold shrink-0">
                        {safeFormatDateTime(log.timestamp, "pt-PT", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        }) || "-"}
                      </span>
                    </div>

                    <div className="mt-2 text-[10px] text-neutral-600 bg-white/70 border border-neutral-100 rounded-xl p-2 font-medium">
                      <strong className="text-neutral-400 uppercase text-[8px] block mb-0.5">
                        Motivo/Detalhes
                      </strong>
                      {log.reason}
                    </div>

                    <div className="mt-1.5 flex items-center justify-end text-[9px] text-neutral-400 font-bold">
                      <span>
                        Executado por: <span className="text-neutral-500">{log.actor}</span>
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === "syncLogs" && (
        <div className="flex-1 flex flex-col gap-6 p-4 overflow-y-auto bg-neutral-50/30">
          {/* HEADER AND QUICK STATS */}
          <div className="bg-white border border-neutral-200 rounded-3xl p-6 shadow-xs space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div>
                <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-2">
                  <Activity className="w-5 h-5 text-emerald-500 animate-pulse" />
                  <span>Logs de Sincronização em Tempo Real</span>
                </h3>
                <p className="text-[10px] text-neutral-400 mt-1">
                  Rastreabilidade e auditoria completa de eventos de sincronização (sucessos e
                  falhas) e horários de conexão de utilizadores.
                </p>
              </div>

              {/* CLEAN LOGS BUTTON */}
              <div className="shrink-0 flex items-center space-x-2">
                {confirmClearLogs ? (
                  <div className="flex items-center space-x-2 bg-red-50 p-1.5 rounded-xl border border-red-100">
                    <span className="text-[9px] text-red-600 font-bold px-1.5">Tem a certeza?</span>
                    <Button
                      onClick={handleClearSyncLogs}
                      className="px-2 py-1 bg-red-600 hover:bg-red-700 text-white rounded-lg text-[9px] font-bold transition-all cursor-pointer"
                    >
                      Sim, Limpar
                    </Button>
                    <Button
                      onClick={() => setConfirmClearLogs(false)}
                      className="px-2 py-1 bg-neutral-200 hover:bg-neutral-300 text-neutral-700 rounded-lg text-[9px] font-bold transition-all cursor-pointer"
                    >
                      Cancelar
                    </Button>
                  </div>
                ) : (
                  <Button
                    onClick={() => setConfirmClearLogs(true)}
                    className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200/50 rounded-xl text-xs font-bold transition-all flex items-center space-x-1.5 cursor-pointer shadow-xs"
                    title="Limpar todos os logs"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Limpar Histórico</span>
                  </Button>
                )}
              </div>
            </div>

            {/* METRICS ROW */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-neutral-50 border border-neutral-150 p-4 rounded-2xl">
                <p className="text-[9px] font-black uppercase tracking-wider text-neutral-400">
                  Total de Eventos
                </p>
                <p className="text-xl font-extrabold text-neutral-800 mt-1">
                  {filteredSyncLogs.length}
                </p>
                <div className="flex items-center space-x-1.5 text-[9px] text-neutral-400 mt-1 font-semibold">
                  <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-ping"></span>
                  <span>Atualizações automáticas</span>
                </div>
              </div>

              <div className="bg-emerald-50/40 border border-emerald-100 p-4 rounded-2xl">
                <p className="text-[9px] font-black uppercase tracking-wider text-emerald-600">
                  Sucessos
                </p>
                <p className="text-xl font-extrabold text-emerald-700 mt-1">
                  {syncLogs.filter((l) => l.status === "success").length}
                </p>
                <p className="text-[9px] text-emerald-600/70 mt-1 font-bold">
                  Operações concluídas
                </p>
              </div>

              <div className="bg-red-50/40 border border-red-100 p-4 rounded-2xl">
                <p className="text-[9px] font-black uppercase tracking-wider text-red-600">
                  Falhas / Avisos
                </p>
                <p className="text-xl font-extrabold text-red-700 mt-1">
                  {syncLogs.filter((l) => l.status === "failure").length}
                </p>
                <p className="text-[9px] text-red-600/70 mt-1 font-bold">
                  Problemas de conectividade
                </p>
              </div>

              <div className="bg-blue-50/40 border border-blue-100 p-4 rounded-2xl">
                <p className="text-[9px] font-black uppercase tracking-wider text-blue-600">
                  Utilizadores Ativos
                </p>
                <p className="text-xl font-extrabold text-blue-700 mt-1">
                  {users.filter((u) => isUserOnline(u)).length}
                </p>
                <p className="text-[9px] text-blue-600/70 mt-1 font-bold">Ligados em tempo real</p>
              </div>
            </div>

            {/* FILTERS SECTION */}
            <div className="flex flex-col md:flex-row gap-3 pt-2 border-t border-neutral-100">
              <div className="flex-1 relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Pesquisar por telefone, loja, detalhes ou UID..."
                  value={syncLogsSearch}
                  onChange={(e) => setSyncLogsSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 bg-neutral-50 hover:bg-neutral-100 focus:bg-white border border-neutral-200 focus:border-[#F97316] rounded-2xl text-xs outline-none transition-all placeholder:text-neutral-400 font-medium"
                />
                {syncLogsSearch && (
                  <Button
                    onClick={() => setSyncLogsSearch("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-0.5 hover:bg-neutral-200 rounded-full text-neutral-400 hover:text-neutral-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </Button>
                )}
              </div>

              {/* Filter Type */}
              <div className="w-full md:w-48">
                <select
                  value={syncLogsTypeFilter}
                  onChange={(e) => setSyncLogsTypeFilter(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 hover:bg-neutral-100 border border-neutral-200 focus:border-[#F97316] rounded-2xl text-xs outline-none font-semibold text-neutral-600 cursor-pointer"
                >
                  <option value="all">Todos os tipos</option>
                  <option value="sync_to_cloud">Sincronização de Envio (Upload)</option>
                  <option value="pull_from_cloud">Sincronização Absoluta (Download)</option>
                  <option value="incremental_pull">Sincronização de Fundo (Incremental)</option>
                  <option value="connection_state">Estados de Ligação / Presença</option>
                </select>
              </div>

              {/* Filter Status */}
              <div className="w-full md:w-40">
                <select
                  value={syncLogsStatusFilter}
                  onChange={(e) => setSyncLogsStatusFilter(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 hover:bg-neutral-100 border border-neutral-200 focus:border-[#F97316] rounded-2xl text-xs outline-none font-semibold text-neutral-600 cursor-pointer"
                >
                  <option value="all">Todos os estados</option>
                  <option value="success">Apenas Sucessos</option>
                  <option value="failure">Apenas Falhas / Avisos</option>
                </select>
              </div>
            </div>
          </div>

          {/* EVENTS LIST / FEED */}
          <div className="bg-white border border-neutral-200 rounded-3xl p-6 shadow-xs flex flex-col flex-1 min-h-[350px]">
            <h4 className="text-xs font-black text-neutral-700 uppercase tracking-wider mb-4 flex items-center space-x-1.5">
              <span>Fluxo de Atividades Sincronizadas</span>
              <span className="text-[10px] bg-neutral-100 text-neutral-500 px-2 py-0.5 rounded-full font-bold">
                {filteredSyncLogs.length} mostrados
              </span>
            </h4>

            <div className="flex-1 overflow-y-auto max-h-[600px] space-y-3 pr-1">
              {loadingSyncLogs && filteredSyncLogs.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-neutral-400 space-y-3">
                  <span className="w-8 h-8 border-3 border-[#F97316]/20 border-t-[#F97316] rounded-full animate-spin"></span>
                  <span className="text-xs font-bold">A carregar registo de atividades...</span>
                </div>
              ) : filteredSyncLogs.length === 0 ? (
                <div className="text-center py-20 text-neutral-400 text-xs font-bold flex flex-col items-center justify-center space-y-2">
                  <Activity className="w-8 h-8 text-neutral-300 stroke-1" />
                  <span>Nenhum evento de sincronização encontrado com os filtros atuais.</span>
                </div>
              ) : (
                filteredSyncLogs.map((log) => {
                  const logDate = new Date(log.timestamp);
                  const isPresence = log.type === "connection_state";
                  const isUpload = log.type === "sync_to_cloud";
                  const isDownload = log.type === "pull_from_cloud";

                  return (
                    <div
                      key={log.id}
                      className={`p-4 rounded-2xl border transition-all text-xs flex flex-col md:flex-row gap-4 justify-between items-start ${
                        log.status === "failure"
                          ? "bg-red-50/20 border-red-100 hover:border-red-200"
                          : "bg-neutral-50/50 border-neutral-100 hover:border-neutral-200"
                      }`}
                    >
                      {/* Left Block: Icon & Description */}
                      <div className="flex items-start space-x-3 flex-1 min-w-0">
                        <div className="shrink-0 mt-0.5">
                          {log.status === "failure" ? (
                            <div className="p-2 bg-red-100 text-red-700 rounded-xl">
                              <AlertCircle className="w-4 h-4" />
                            </div>
                          ) : isPresence ? (
                            <div className="p-2 bg-blue-100 text-blue-700 rounded-xl">
                              <Wifi className="w-4 h-4" />
                            </div>
                          ) : (
                            <div className="p-2 bg-emerald-100 text-emerald-700 rounded-xl">
                              <CheckCircle2 className="w-4 h-4" />
                            </div>
                          )}
                        </div>

                        <div className="space-y-1 flex-1 min-w-0">
                          {/* User Header */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {log.shopName && (
                              <span className="font-extrabold text-neutral-800 tracking-tight">
                                {log.shopName}
                              </span>
                            )}
                            {log.phone && (
                              <span className="font-bold text-neutral-500 font-mono text-[10px]">
                                ({log.phone})
                              </span>
                            )}

                            {/* Log Type Badge */}
                            <span
                              className={`px-2 py-0.5 text-[8px] font-black uppercase rounded-md ${
                                isPresence
                                  ? "bg-blue-100 text-blue-700"
                                  : isUpload
                                    ? "bg-orange-100 text-orange-700"
                                    : isDownload
                                      ? "bg-purple-100 text-purple-700"
                                      : "bg-amber-100 text-amber-700"
                              }`}
                            >
                              {isPresence
                                ? "Presença"
                                : isUpload
                                  ? "Envio"
                                  : isDownload
                                    ? "Restauro"
                                    : "Fundo"}
                            </span>

                            {/* Status Badge */}
                            <span
                              className={`px-1.5 py-0.5 text-[8px] font-black uppercase rounded-md ${
                                log.status === "success"
                                  ? "bg-green-100 text-green-700"
                                  : "bg-red-100 text-red-700"
                              }`}
                            >
                              {log.status === "success" ? "Sucesso" : "Falha"}
                            </span>
                          </div>

                          {/* Detail Message */}
                          <p className="text-[11px] text-neutral-600 font-semibold leading-relaxed break-words">
                            {log.details}
                          </p>

                          {/* Expandable Error Message */}
                          {log.error && (
                            <div className="mt-2 bg-red-50 border border-red-100 p-2.5 rounded-xl font-mono text-[9px] text-red-700 font-bold max-w-full overflow-x-auto whitespace-pre-wrap leading-tight">
                              <span className="block text-[8px] uppercase font-black text-red-400 mb-0.5">
                                Erro Técnico Detalhado
                              </span>
                              {log.error}
                            </div>
                          )}

                          {/* User ID reference for audits */}
                          <div className="text-[9px] text-neutral-400 font-bold pt-1">
                            <span>UID do Dispositivo: </span>
                            <span className="font-mono font-extrabold text-neutral-500 select-all">
                              {log.uid}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Right Block: Timestamp */}
                      <div className="shrink-0 flex md:flex-col items-end justify-between md:justify-start w-full md:w-auto pt-2 md:pt-0 border-t md:border-t-0 border-neutral-100">
                        <span className="font-mono text-[10px] text-neutral-500 font-black">
                          {logDate.toLocaleTimeString("pt-PT", {
                            hour: "2-digit",
                            minute: "2-digit",
                            second: "2-digit",
                          })}
                        </span>
                        <span className="font-mono text-[9px] text-neutral-400 font-bold mt-0.5">
                          {logDate.toLocaleDateString("pt-PT")}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CANCEL SUBSCRIPTION & REVERSE COMMISSIONS (Requirement 3 & 4) */}
      {subscriptionToCancel && (
        <PortalModal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs animate-fade-in">
            <div className="bg-white rounded-3xl border border-red-200 max-w-lg w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
              {/* Header */}
              <div className="flex justify-between items-start pb-3 border-b border-neutral-100">
                <div className="flex items-center space-x-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-red-50 border border-red-100 flex items-center justify-center text-[#DC2626] shrink-0">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-neutral-900 uppercase tracking-tight flex items-center gap-1.5">
                      <span>Cancelamento de Assinatura</span>
                      <span className="text-[10px] px-2 py-0.5 bg-red-100 text-red-800 rounded-md font-mono">
                        Ação Administrativa
                      </span>
                    </h3>
                    <p className="text-[11px] text-neutral-500 font-medium mt-0.5">
                      {subscriptionToCancel.user.shopName ||
                        subscriptionToCancel.user.fullName ||
                        "Utilizador"}{" "}
                      • {subscriptionToCancel.user.phone || "Sem telefone"}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  onClick={() => {
                    if (!cancellationLoading) {
                      setSubscriptionToCancel(null);
                      setIsConfirmingCancel(false);
                      setCancellationError("");
                    }
                  }}
                  disabled={cancellationLoading}
                  className="p-1 hover:bg-neutral-100 rounded-lg text-neutral-400 hover:text-neutral-600 cursor-pointer disabled:opacity-40"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              {/* Account summary banner */}
              <div className="bg-neutral-50 border border-neutral-100 rounded-2xl p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between items-center text-neutral-600">
                  <span className="text-[10px] uppercase font-bold text-neutral-400">
                    Plano Atual:
                  </span>
                  <span className="font-bold text-neutral-900">
                    {
                      getPlanDetails(
                        subscriptionToCancel.user.subscriptionPlan ||
                          subscriptionToCancel.receipt?.planId,
                      ).name
                    }
                  </span>
                </div>
                {subscriptionToCancel.receipt?.id && (
                  <div className="flex justify-between items-center text-neutral-600">
                    <span className="text-[10px] uppercase font-bold text-neutral-400">
                      ID Comprovativo:
                    </span>
                    <span className="font-mono text-[10px] text-neutral-700">
                      {subscriptionToCancel.receipt.id}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center text-neutral-600">
                  <span className="text-[10px] uppercase font-bold text-neutral-400">
                    Responsável:
                  </span>
                  <span className="font-mono text-[10px] font-bold text-[#F97316]">
                    {auth.currentUser?.email || auth.currentUser?.phoneNumber || "Administrador"}
                  </span>
                </div>
              </div>

              {/* Preconfigured Message Selector (Requirement 4) */}
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest block">
                  Selecione o Motivo do Cancelamento
                </label>
                <div className="space-y-2">
                  {[
                    {
                      id: "preset_1",
                      title: "Opção 1 — Comprovativo já utilizado",
                      text: CANCELLATION_PRESET_MAP.preset_1,
                    },
                    {
                      id: "preset_2",
                      title: "Opção 2 — Comprovativo falsificado ou inválido",
                      text: CANCELLATION_PRESET_MAP.preset_2,
                    },
                    {
                      id: "preset_3",
                      title: "Opção 3 — Pagamento não recebido",
                      text: CANCELLATION_PRESET_MAP.preset_3,
                    },
                    { id: "custom", title: "Outro motivo — Mensagem personalizada", text: "" },
                  ].map((opt) => (
                    <label
                      key={opt.id}
                      onClick={() => {
                        setCancellationPreset(opt.id);
                        if (opt.id !== "custom") {
                          setCancellationReasonText(opt.text);
                        }
                        setIsConfirmingCancel(false);
                      }}
                      className={`flex items-start space-x-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition-all ${
                        cancellationPreset === opt.id
                          ? "bg-orange-50/70 border-[#F97316] text-neutral-900 shadow-2xs"
                          : "bg-white border-neutral-200 text-neutral-600 hover:bg-neutral-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="cancellation_preset"
                        checked={cancellationPreset === opt.id}
                        onChange={() => {}}
                        className="mt-0.5 text-[#F97316] focus:ring-[#F97316]"
                      />
                      <span className="font-bold text-xs">{opt.title}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Reason Textarea (Editable by admin per Requirement 4) */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label className="text-[10px] font-black text-neutral-500 uppercase tracking-widest">
                    Texto do Motivo{" "}
                    {cancellationPreset === "custom"
                      ? "(Obrigatório)"
                      : "(Editável antes de confirmar)"}
                  </label>
                  <span className="text-[9px] text-neutral-400 font-medium">
                    Será guardado e exibido ao cliente
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={cancellationReasonText}
                  onChange={(e) => {
                    setCancellationReasonText(e.target.value);
                    setIsConfirmingCancel(false);
                  }}
                  placeholder="Escreva claramente o motivo do cancelamento..."
                  className="w-full bg-neutral-50 hover:bg-neutral-100 focus:bg-white border border-neutral-200 p-3 rounded-xl text-xs font-medium outline-none focus:ring-1 focus:ring-red-500 focus:border-red-500 text-neutral-800 leading-relaxed"
                />
              </div>

              {/* Effects info box */}
              <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-3 space-y-1.5 text-[11px] text-amber-900">
                <span className="font-black text-[10px] uppercase tracking-wider block text-amber-800">
                  Efeitos Reais Imediatos:
                </span>
                <ul className="list-disc list-inside space-y-0.5 text-[11px] text-amber-950/80">
                  <li>O plano é revogado na nuvem e em todos os dispositivos sincronizados.</li>
                  <li>Funcionalidades protegidas (vendas, estoque, dívidas) são bloqueadas.</li>
                  <li>
                    Comissões de parceiro pendentes e disponíveis desta assinatura são revertidas.
                  </li>
                  <li>
                    Comissões já sacadas permanecem auditadas no histórico sem saldo negativo.
                  </li>
                  <li>A conta do utilizador e dados históricos anteriores são preservados.</li>
                </ul>
              </div>

              {cancellationError && (
                <div className="p-3 bg-red-50 border border-red-200 text-[#DC2626] rounded-xl text-xs font-bold flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{cancellationError}</span>
                </div>
              )}

              {/* Confirmation Step (Requirement 4) */}
              {isConfirmingCancel && (
                <div className="p-3.5 bg-red-50 border-2 border-red-400 rounded-2xl text-red-900 space-y-2 animate-fade-in">
                  <div className="flex items-center gap-1.5 font-black text-xs text-red-700">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                    <span>Confirmação Final Obrigatória</span>
                  </div>
                  <p className="text-[11px] text-red-800 leading-relaxed">
                    Tem a certeza de que deseja cancelar esta assinatura? Confirme que revisou o
                    motivo acima. Esta ação revoga imediatamente as permissões e reverte as
                    comissões.
                  </p>
                </div>
              )}

              {/* Actions Footer */}
              <div className="flex justify-end items-center space-x-2 pt-2 border-t border-neutral-100">
                <Button
                  type="button"
                  onClick={() => {
                    if (isConfirmingCancel) {
                      setIsConfirmingCancel(false);
                    } else {
                      setSubscriptionToCancel(null);
                      setCancellationError("");
                    }
                  }}
                  disabled={cancellationLoading}
                  className="px-4 py-2 text-neutral-500 hover:bg-neutral-100 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40"
                >
                  {isConfirmingCancel ? "Voltar e Rever Motivo" : "Fechar"}
                </Button>

                {!isConfirmingCancel ? (
                  <Button
                    type="button"
                    onClick={() => {
                      if (!cancellationReasonText.trim()) {
                        setCancellationError(
                          "Por favor, informe o motivo obrigatório do cancelamento.",
                        );
                        return;
                      }
                      setCancellationError("");
                      setIsConfirmingCancel(true);
                    }}
                    disabled={cancellationLoading}
                    className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-red-500/20 cursor-pointer transition-all flex items-center space-x-1.5"
                  >
                    <span>Rever e Confirmar Cancelamento</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={executeSubscriptionCancellation}
                    disabled={cancellationLoading}
                    className="px-5 py-2.5 bg-[#DC2626] hover:bg-red-800 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-red-600/20 cursor-pointer transition-all flex items-center space-x-1.5"
                  >
                    {cancellationLoading && (
                      <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span>
                    )}
                    <span>
                      {cancellationLoading ? "A Cancelar..." : "Confirmar Cancelamento Definitivo"}
                    </span>
                  </Button>
                )}
              </div>
            </div>
          </div>
        </PortalModal>
      )}

      {/* MODAL 1: USER BLOCK MODIF */}
      {userToBlock && (
        <PortalModal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-fade-in">
            <div className="bg-white rounded-3xl border border-neutral-200 max-w-md w-full p-6 shadow-xl space-y-4">
              <div className="flex justify-between items-start pb-2 border-b border-neutral-100">
                <div>
                  <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider flex items-center space-x-1.5">
                    <ShieldAlert className="w-4.5 h-4.5 text-[#DC2626]" />
                    <span>Bloquear Utilizador</span>
                  </h3>
                  <p className="text-[10px] text-neutral-400 mt-1">
                    Insira o motivo formal para revogar os acessos.
                  </p>
                </div>
                <Button
                  onClick={() => setUserToBlock(null)}
                  className="p-1 hover:bg-neutral-100 rounded-lg text-neutral-400 hover:text-neutral-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              <form onSubmit={handleBlockSubmit} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-black text-neutral-400 uppercase tracking-widest block">
                    Motivo do Bloqueio (Obrigatório)
                  </label>
                  <textarea
                    rows={3}
                    value={blockReason}
                    onChange={(e) => setBlockReason(e.target.value)}
                    placeholder="Ex: Assinatura pendente de regularização ou violação dos termos..."
                    className="w-full bg-neutral-50 hover:bg-neutral-100 focus:bg-white border border-neutral-200 p-3 rounded-xl text-xs outline-none focus:ring-1 focus:ring-[#F97316] focus:border-[#F97316]"
                  />
                </div>

                {blockError && (
                  <div className="p-3 bg-red-50 border border-red-100 text-[#DC2626] rounded-xl text-xs font-bold flex items-center space-x-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{blockError}</span>
                  </div>
                )}

                <div className="flex justify-end space-x-2 pt-2 border-t border-neutral-100">
                  <Button
                    type="button"
                    onClick={() => setUserToBlock(null)}
                    className="px-4 py-2 text-neutral-500 hover:bg-neutral-100 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    className="px-5 py-2 bg-[#DC2626] hover:bg-red-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-red-500/10 cursor-pointer transition-all"
                  >
                    Bloquear Acesso
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </PortalModal>
      )}

      {/* MODAL 2: USER DETAILS (MODERN TABBED INSPECTOR) */}
      {selectedUserForDetails && (
        <PortalModal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/40 backdrop-blur-xs animate-fade-in">
            <div className="bg-white rounded-3xl border border-neutral-200 max-w-xl w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
              {/* Modal Header */}
              <div className="flex justify-between items-start pb-3 border-b border-neutral-100 shrink-0">
                <div className="flex items-center space-x-3">
                  <div className="w-11 h-11 rounded-2xl bg-[#F97316]/10 text-[#F97316] flex items-center justify-center text-base font-black uppercase border border-[#F97316]/20">
                    {selectedUserForDetails.shopName ? selectedUserForDetails.shopName[0] : "B"}
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-black text-neutral-900 leading-tight flex items-center gap-1.5">
                      <span>{selectedUserForDetails.shopName || "Sem Nome"}</span>
                      <span className="text-sm">
                        {getUserCountryInfo(selectedUserForDetails).flag}
                      </span>
                    </h3>
                    <p className="text-[11px] text-neutral-500 font-semibold mt-0.5">
                      {selectedUserForDetails.fullName || "Sem titular cadastrado"}
                    </p>
                  </div>
                </div>
                <Button
                  onClick={() => setSelectedUserForDetails(null)}
                  className="p-1.5 hover:bg-neutral-100 rounded-xl text-neutral-400 hover:text-neutral-700 transition-all cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </Button>
              </div>

              {/* Navigation Tabs */}
              <div className="flex items-center space-x-1 bg-neutral-100 p-1 rounded-2xl shrink-0 overflow-x-auto no-scrollbar">
                <Button
                  type="button"
                  onClick={() => setDetailsTab("id")}
                  className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap cursor-pointer flex-1 ${
                    detailsTab === "id"
                      ? "bg-white text-neutral-900 shadow-xs"
                      : "text-neutral-500 hover:text-neutral-800"
                  }`}
                >
                  Identificação
                </Button>
                <Button
                  type="button"
                  onClick={() => setDetailsTab("activity")}
                  className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap cursor-pointer flex-1 ${
                    detailsTab === "activity"
                      ? "bg-white text-neutral-900 shadow-xs"
                      : "text-neutral-500 hover:text-neutral-800"
                  }`}
                >
                  Atividade & KPIs
                </Button>
                <Button
                  type="button"
                  onClick={() => setDetailsTab("plan")}
                  className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap cursor-pointer flex-1 ${
                    detailsTab === "plan"
                      ? "bg-white text-neutral-900 shadow-xs"
                      : "text-neutral-500 hover:text-neutral-800"
                  }`}
                >
                  Plano & Acesso
                </Button>
                <Button
                  type="button"
                  onClick={() => setDetailsTab("devices")}
                  className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap cursor-pointer flex-1 ${
                    detailsTab === "devices"
                      ? "bg-white text-neutral-900 shadow-xs"
                      : "text-neutral-500 hover:text-neutral-800"
                  }`}
                >
                  Dispositivos
                </Button>
                <Button
                  type="button"
                  onClick={() => setDetailsTab("onboarding")}
                  className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap cursor-pointer flex-1 ${
                    detailsTab === "onboarding"
                      ? "bg-white text-neutral-900 shadow-xs"
                      : "text-neutral-500 hover:text-neutral-800"
                  }`}
                >
                  Onboarding
                </Button>
              </div>

              {/* Tab Body */}
              <div className="space-y-4 text-xs overflow-y-auto flex-1 pr-1">
                {/* TAB 1: IDENTIFICAÇÃO */}
                {detailsTab === "id" && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="bg-neutral-50 border border-neutral-100 rounded-2xl p-3">
                        <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block mb-1">
                          Telefone / Contacto
                        </span>
                        <p className="font-mono font-bold text-neutral-800 text-sm flex items-center">
                          <Phone className="w-3.5 h-3.5 mr-1.5 text-neutral-400" />
                          <span>{formatPhoneNicely(selectedUserForDetails)}</span>
                        </p>
                      </div>

                      <div className="bg-neutral-50 border border-neutral-100 rounded-2xl p-3">
                        <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block mb-1">
                          País & Região
                        </span>
                        <p className="font-bold text-neutral-800 text-sm flex items-center gap-1.5">
                          <span>{getUserCountryInfo(selectedUserForDetails).flag}</span>
                          <span>{getUserCountryInfo(selectedUserForDetails).name}</span>
                        </p>
                      </div>

                      <div className="bg-neutral-50 border border-neutral-100 rounded-2xl p-3">
                        <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block mb-1">
                          Código PIN de Acesso
                        </span>
                        <p className="font-mono font-bold text-neutral-800 text-sm">
                          {selectedUserForDetails.pin || "Não configurado"}
                        </p>
                      </div>

                      <div className="bg-neutral-50 border border-neutral-100 rounded-2xl p-3">
                        <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block mb-1">
                          Data de Criação
                        </span>
                        <p className="font-mono font-semibold text-neutral-800 text-xs flex items-center">
                          <Clock className="w-3.5 h-3.5 mr-1 text-neutral-400" />
                          <span>
                            {safeFormatDateTime(selectedUserForDetails.createdAt) || "Desconhecida"}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="bg-neutral-50 border border-neutral-100 rounded-2xl p-3.5 space-y-1 text-[11px]">
                      <div className="flex justify-between items-center text-neutral-600">
                        <span>Firebase UID:</span>
                        <strong className="font-mono text-[10px] text-neutral-800 truncate max-w-[220px]">
                          {selectedUserForDetails.firebaseUid || "Local"}
                        </strong>
                      </div>
                      <div className="flex justify-between items-center text-neutral-600">
                        <span>Última Sincronização:</span>
                        <strong className="font-mono text-[10px] text-[#F97316]">
                          {safeFormatDateTime(selectedUserForDetails.lastSyncAt) || "Nunca"}
                        </strong>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: ATIVIDADE & KPIS */}
                {detailsTab === "activity" && (
                  <div className="space-y-3">
                    {loadingLiveStats ? (
                      <div className="bg-neutral-50 rounded-2xl border border-neutral-100 p-8 flex flex-col items-center justify-center space-y-2">
                        <div className="w-6 h-6 border-2 border-[#F97316] border-t-transparent rounded-full animate-spin" />
                        <span className="text-xs text-[#F97316] font-bold">
                          A carregar métricas da conta...
                        </span>
                      </div>
                    ) : liveStats ? (
                      <div className="space-y-3">
                        {/* Classification banner */}
                        <div className="bg-neutral-50 rounded-2xl border border-neutral-100 p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center text-xs font-black px-2.5 py-1 rounded-xl border ${liveStats.activityBadgeClass}`}
                            >
                              {liveStats.activityLabel}
                            </span>
                            {liveStats.daysSinceActivity !== undefined && (
                              <span className="text-[10px] text-neutral-600 font-semibold bg-white px-2.5 py-1 rounded-lg border border-neutral-200">
                                {liveStats.daysSinceActivity === 0
                                  ? "Operou hoje"
                                  : `${liveStats.daysSinceActivity} dias sem atividade`}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-neutral-600 font-medium">
                            {liveStats.activityReason}
                          </p>
                        </div>

                        {/* Frequency metrics */}
                        <div className="bg-white p-3.5 rounded-2xl border border-neutral-200/90 shadow-xs space-y-2">
                          <span className="text-[9px] text-neutral-400 font-black uppercase tracking-wider block">
                            Frequência Operacional de Vendas
                          </span>
                          <div className="grid grid-cols-4 gap-2 text-center text-[10px]">
                            <div className="bg-neutral-50 p-2 rounded-xl border border-neutral-100">
                              <span className="text-neutral-400 block text-[8px] uppercase font-bold">
                                Últimas 24h
                              </span>
                              <strong className="text-neutral-800 font-mono text-sm">
                                {liveStats.salesCount24h || 0}
                              </strong>
                            </div>
                            <div className="bg-neutral-50 p-2 rounded-xl border border-neutral-100">
                              <span className="text-neutral-400 block text-[8px] uppercase font-bold">
                                Últimos 7d
                              </span>
                              <strong className="text-neutral-800 font-mono text-sm">
                                {liveStats.salesCount7d || 0}
                              </strong>
                            </div>
                            <div className="bg-neutral-50 p-2 rounded-xl border border-neutral-100">
                              <span className="text-neutral-400 block text-[8px] uppercase font-bold">
                                Últimos 30d
                              </span>
                              <strong className="text-neutral-800 font-mono text-sm">
                                {liveStats.salesCount30d || 0}
                              </strong>
                            </div>
                            <div className="bg-neutral-50 p-2 rounded-xl border border-neutral-100">
                              <span className="text-neutral-400 block text-[8px] uppercase font-bold">
                                Dias Ativos
                              </span>
                              <strong className="text-emerald-700 font-mono text-sm">
                                {liveStats.activeDaysCount30d || 0}
                              </strong>
                            </div>
                          </div>
                        </div>

                        {/* Volume & Revenue KPIs */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div className="bg-white p-3 rounded-2xl border border-neutral-200 text-center shadow-xs">
                            <span className="text-[8px] text-neutral-400 font-bold block uppercase">
                              Produtos
                            </span>
                            <p className="text-sm font-black text-neutral-800 font-mono">
                              {liveStats.productsCount || 0}
                            </p>
                          </div>
                          <div className="bg-white p-3 rounded-2xl border border-neutral-200 text-center shadow-xs">
                            <span className="text-[8px] text-neutral-400 font-bold block uppercase">
                              Estoque
                            </span>
                            <p className="text-sm font-black text-blue-600 font-mono">
                              {liveStats.totalStockUnits || 0}{" "}
                              <span className="text-[9px] font-bold text-blue-400">un</span>
                            </p>
                          </div>
                          <div className="bg-white p-3 rounded-2xl border border-neutral-200 text-center shadow-xs">
                            <span className="text-[8px] text-neutral-400 font-bold block uppercase">
                              Vendas Totais
                            </span>
                            <p className="text-sm font-black text-neutral-800 font-mono">
                              {liveStats.salesCount || 0}
                            </p>
                          </div>
                          <div className="bg-white p-3 rounded-2xl border border-neutral-200 text-center shadow-xs">
                            <span className="text-[8px] text-neutral-400 font-bold block uppercase">
                              Dívidas
                            </span>
                            <p className="text-sm font-black text-neutral-800 font-mono">
                              {liveStats.debtsCount || 0}
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="bg-white p-3 rounded-2xl border border-neutral-200 shadow-xs">
                            <span className="text-[8px] text-neutral-400 font-bold block uppercase">
                              Faturamento Histórico
                            </span>
                            <p className="text-sm font-black text-neutral-900 font-mono mt-0.5">
                              MT{" "}
                              {(liveStats?.totalSold || 0).toLocaleString("pt-PT", {
                                maximumFractionDigits: 0,
                              })}
                            </p>
                          </div>
                          <div className="bg-white p-3 rounded-2xl border border-neutral-200 shadow-xs">
                            <span className="text-[8px] text-neutral-400 font-bold block uppercase">
                              Lucro Acumulado
                            </span>
                            <p className="text-sm font-black text-emerald-600 font-mono mt-0.5">
                              MT{" "}
                              {(liveStats?.accumulatedProfit || 0).toLocaleString("pt-PT", {
                                maximumFractionDigits: 0,
                              })}
                            </p>
                          </div>
                        </div>

                        {/* Operation Timeline */}
                        <div className="bg-neutral-50 p-3.5 rounded-2xl border border-neutral-100 space-y-1.5 text-[11px]">
                          {liveStats.lastRealActivityDesc && (
                            <div className="flex justify-between items-center text-neutral-700">
                              <span>Última Operação Real:</span>
                              <strong className="font-mono text-neutral-900">
                                {liveStats.lastRealActivityDesc}
                              </strong>
                            </div>
                          )}
                          <div className="flex justify-between items-center text-neutral-600">
                            <span>Último Produto Cadastrado:</span>
                            <strong className="font-mono text-neutral-700">
                              {safeFormatDate(liveStats.lastProductDate) || "Sem registros"}
                            </strong>
                          </div>
                          <div className="flex justify-between items-center text-neutral-600">
                            <span>Última Venda Realizada:</span>
                            <strong className="font-mono text-neutral-700">
                              {safeFormatDate(liveStats.lastSaleDate) || "Sem registros"}
                            </strong>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-neutral-50 rounded-2xl border border-neutral-100 p-6 text-center text-neutral-400 text-xs font-bold">
                        Nenhum dado estatístico disponível.
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 3: PLANO & ACESSO */}
                {detailsTab === "plan" && (
                  <div className="space-y-3.5">
                    {(() => {
                      const subInd = getSubscriptionStatusIndicator(selectedUserForDetails!);
                      return (
                        <div className="bg-neutral-50 rounded-2xl border border-neutral-100 p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] text-neutral-400 font-black uppercase tracking-wider">
                              Estado da Assinatura
                            </span>
                            <span
                              className={`px-2.5 py-1 text-[9px] font-black uppercase rounded-lg ${
                                subInd.planName.toLowerCase().includes("teste")
                                  ? "bg-orange-100 text-orange-700"
                                  : subInd.planName.toLowerCase().includes("mensal")
                                    ? "bg-blue-100 text-blue-700"
                                    : subInd.planName.toLowerCase().includes("anual")
                                      ? "bg-purple-100 text-purple-700"
                                      : "bg-neutral-100 text-neutral-600"
                              }`}
                            >
                              {subInd.planName.toUpperCase()}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border ${subInd.badgeClass}`}
                            >
                              {subInd.label}
                            </span>
                            {selectedUserForDetails.subscriptionExpiresAt && (
                              <span className="text-[10px] text-neutral-500 font-mono">
                                Expira em:{" "}
                                {safeFormatDate(selectedUserForDetails.subscriptionExpiresAt) ||
                                  "-"}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Block state banner if blocked */}
                    {selectedUserForDetails.blocked && (
                      <div className="bg-red-50 border border-red-200/80 rounded-2xl p-4 space-y-2">
                        <div className="flex items-center text-[#DC2626] font-bold">
                          <ShieldAlert className="w-4 h-4 mr-1.5" />
                          <span>Conta Bloqueada pelo Administrador</span>
                        </div>
                        <div className="text-[11px] text-neutral-600 leading-relaxed">
                          <strong className="text-neutral-700 block">Motivo do bloqueio:</strong>
                          <span>{selectedUserForDetails.blockedReason || "Não fornecido"}</span>
                        </div>
                        {selectedUserForDetails.blockedAt && (
                          <div className="text-[10px] text-neutral-400 font-bold uppercase tracking-wider flex items-center font-mono">
                            <Calendar className="w-3.5 h-3.5 mr-1" />
                            <span>
                              Bloqueado em:{" "}
                              {safeFormatDate(selectedUserForDetails.blockedAt) || "-"}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Cancellation state banner if cancelled */}
                    {(selectedUserForDetails.subscriptionStatus === "cancelled" ||
                      selectedUserForDetails.subscriptionStatus === "canceled") && (
                      <div className="bg-red-50 border border-red-200/90 rounded-2xl p-4 space-y-2.5">
                        <div className="flex items-center text-[#DC2626] font-black text-xs uppercase tracking-wide">
                          <AlertTriangle className="w-4 h-4 mr-1.5 shrink-0" />
                          <span>Assinatura Cancelada pelo Administrador</span>
                        </div>
                        <div className="text-xs text-neutral-700 leading-relaxed bg-white/80 p-3 rounded-xl border border-red-100">
                          <strong className="text-neutral-900 block text-[10px] uppercase font-bold text-neutral-400 mb-0.5">
                            Motivo Registado:
                          </strong>
                          <span>
                            {selectedUserForDetails.lastCancellationReason ||
                              "Cancelamento administrativo da assinatura."}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-3 text-[10px] text-neutral-500 font-mono pt-1">
                          {selectedUserForDetails.lastCancelledAt && (
                            <span>
                              Data: {safeFormatDateTime(selectedUserForDetails.lastCancelledAt)}
                            </span>
                          )}
                          {selectedUserForDetails.lastCancelledByAdmin && (
                            <span>Admin: {selectedUserForDetails.lastCancelledByAdmin}</span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Cancel Subscription Action if not currently cancelled */}
                    {selectedUserForDetails.subscriptionStatus !== "cancelled" &&
                      selectedUserForDetails.subscriptionStatus !== "canceled" && (
                        <div className="bg-red-50/60 border border-red-200/70 rounded-2xl p-4 space-y-2.5">
                          <div className="flex items-center text-[#DC2626] font-bold text-xs uppercase tracking-wider">
                            <XCircle className="w-4 h-4 mr-1.5 shrink-0" />
                            <span>Revogação Administrativa</span>
                          </div>
                          <p className="text-[11px] text-neutral-600 leading-relaxed">
                            Cancele imediatamente a assinatura desta conta, bloqueando operações
                            comerciais protegidas e revertendo comissões associadas de parceiro.
                          </p>
                          <Button
                            type="button"
                            onClick={() => openCancelSubscriptionModal(selectedUserForDetails)}
                            className="w-full py-2.5 px-4 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-sm transition-all cursor-pointer flex items-center justify-center space-x-1.5"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>Cancelar Assinatura</span>
                          </Button>
                        </div>
                      )}

                    {/* Quick Activation Form */}
                    <div className="bg-orange-50/60 border border-orange-200/70 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center text-[#F97316] font-bold">
                        <Sparkles className="w-4 h-4 mr-1.5 text-[#F97316]" />
                        <span>Ativação Rápida de Assinatura</span>
                      </div>
                      <p className="text-[11px] text-neutral-600 leading-relaxed">
                        Ative imediatamente qualquer plano na nuvem para desbloquear o acesso deste
                        cliente.
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                        <select
                          value={manualSelectPlan}
                          onChange={(e) => setManualSelectPlan(e.target.value as any)}
                          className="flex-1 px-3 py-2 bg-white border border-neutral-200 rounded-xl text-xs font-bold text-neutral-700 focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                        >
                          <option value="trimestral">Plano Trimestral (90 Dias)</option>
                          <option value="semestral">Plano Semestral (180 Dias)</option>
                          <option value="anual">Plano Anual (365 Dias)</option>
                          <option value="bianual">Plano de 2 Anos (730 Dias)</option>
                        </select>
                        <Button
                          type="button"
                          onClick={() => {
                            if (selectedUserForDetails?.firebaseUid) {
                              handleActivatePlanManually(
                                selectedUserForDetails.firebaseUid,
                                manualSelectPlan,
                              );
                            }
                          }}
                          className="px-4 py-2.5 bg-[#F97316] hover:bg-[#EA580C] text-white font-black uppercase tracking-wider rounded-xl text-[10px] shadow-sm transition-all cursor-pointer shrink-0"
                        >
                          Ativar Agora
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 4: DISPOSITIVOS & VERSÃO */}
                {detailsTab === "devices" && (
                  <div className="space-y-3">
                    <div className="bg-neutral-50 border border-neutral-100 rounded-2xl p-3.5 space-y-2.5">
                      <div className="grid grid-cols-2 gap-2 text-[10px]">
                        <div className="bg-white p-2.5 rounded-xl border border-neutral-100">
                          <span className="text-neutral-400 font-bold block uppercase text-[8px]">
                            Versão Instalada
                          </span>
                          <span className="font-bold text-neutral-900 font-mono text-sm">
                            v{(selectedUserForDetails as any).appVersion || "1.0.3"}
                          </span>
                        </div>
                        <div className="bg-white p-2.5 rounded-xl border border-neutral-100">
                          <span className="text-neutral-400 font-bold block uppercase text-[8px]">
                            Ambiente
                          </span>
                          <span
                            className={`inline-block font-black uppercase text-[10px] px-2 py-0.5 rounded-md mt-0.5 ${
                              ((selectedUserForDetails as any).environment || "Produção") ===
                              "Produção"
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {(selectedUserForDetails as any).environment || "Produção"}
                          </span>
                        </div>
                      </div>

                      <div className="bg-white p-3 rounded-xl border border-neutral-100 flex items-center justify-between text-[10px]">
                        <div>
                          <span className="text-neutral-400 font-bold block uppercase text-[8px]">
                            Última Atualização do App
                          </span>
                          <span className="font-mono font-bold text-neutral-800">
                            {safeFormatDateTime(
                              (selectedUserForDetails as any).lastAppUpdateTimestamp ||
                                (selectedUserForDetails as any).lastAppUpdateAt,
                              "pt-PT",
                            ) || "Não registrada"}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-neutral-400 font-bold block uppercase text-[8px]">
                            Build
                          </span>
                          <span className="font-mono text-neutral-600 font-bold">
                            {((selectedUserForDetails as any).appBuild || "1786529667367").slice(
                              -8,
                            )}
                          </span>
                        </div>
                      </div>
                    </div>

                    {(selectedUserForDetails as any).devices &&
                    Object.keys((selectedUserForDetails as any).devices).length > 0 ? (
                      <div className="space-y-2">
                        <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block">
                          Dispositivos Vinculados
                        </span>
                        <div className="space-y-1.5">
                          {Object.entries((selectedUserForDetails as any).devices).map(
                            ([devId, devInfo]: [string, any]) => (
                              <div
                                key={devId}
                                className="flex justify-between items-center text-xs bg-neutral-50 px-3 py-2.5 rounded-xl border border-neutral-100"
                              >
                                <span className="font-semibold text-neutral-700">
                                  {devInfo.userAgent?.includes("Mobile")
                                    ? "📱 Smartphone / Tablet"
                                    : "💻 Computador / Web"}
                                </span>
                                <div className="flex items-center space-x-2 font-mono text-[11px]">
                                  <span
                                    className={
                                      devInfo.appVersion === "1.0.3"
                                        ? "text-green-600 font-bold"
                                        : "text-orange-500 font-bold"
                                    }
                                  >
                                    v{devInfo.appVersion || "?"}
                                  </span>
                                  <span className="text-neutral-300">|</span>
                                  <span className="text-neutral-500">
                                    {safeFormatDate(devInfo.lastUpdateDate, "pt-PT") || "---"}
                                  </span>
                                </div>
                              </div>
                            ),
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="bg-neutral-50 rounded-2xl border border-neutral-100 p-4 text-center text-neutral-400 text-xs font-bold">
                        Nenhum dispositivo secundário registrado.
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 5: ONBOARDING */}
                {detailsTab === "onboarding" && (
                  <div>
                    {selectedUserForDetails.onboardingAnswers &&
                    Object.keys(selectedUserForDetails.onboardingAnswers).length > 0 ? (
                      <div className="bg-neutral-50 rounded-2xl border border-neutral-100 p-4 space-y-3">
                        {Object.entries(selectedUserForDetails.onboardingAnswers).map(
                          ([q, ans], idx) => (
                            <div
                              key={idx}
                              className="space-y-1 pb-2.5 border-b border-neutral-200/60 last:border-0 last:pb-0"
                            >
                              <span className="text-[11px] font-bold text-neutral-500 block leading-tight flex items-start">
                                <HelpCircle className="w-3.5 h-3.5 text-neutral-400 mr-1.5 shrink-0 mt-0.5" />
                                <span>{q}</span>
                              </span>
                              <p className="font-bold text-neutral-800 pl-5 text-xs">{ans}</p>
                            </div>
                          ),
                        )}
                      </div>
                    ) : (
                      <div className="bg-neutral-50 rounded-2xl border border-neutral-100 p-8 text-center text-neutral-400 text-xs font-bold">
                        Nenhuma resposta de onboarding registada para esta conta.
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-2 pt-3 border-t border-neutral-100 shrink-0">
                <Button
                  type="button"
                  onClick={() => {
                    setUserToRenew(selectedUserForDetails);
                    const currPlan = (selectedUserForDetails.subscriptionPlan || "").toLowerCase();
                    if (currPlan.includes("teste")) setRenewalPlan("teste");
                    else if (currPlan.includes("semestral")) setRenewalPlan("semestral");
                    else if (currPlan.includes("anual") && !currPlan.includes("bi"))
                      setRenewalPlan("anual");
                    else if (currPlan.includes("bianual") || currPlan.includes("dois"))
                      setRenewalPlan("bianual");
                    else setRenewalPlan("trimestral");
                    setCustomRenewalDays(90);
                    setRenewalAdminNotes("");
                  }}
                  className="px-4 py-2.5 bg-[#F97316]/10 hover:bg-[#F97316] text-[#F97316] hover:text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1.5 border border-[#F97316]/20 shadow-xs"
                >
                  <Calendar className="w-4 h-4" />
                  <span>Painel de Renovação</span>
                </Button>

                <Button
                  onClick={() => setSelectedUserForDetails(null)}
                  className="px-5 py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md transition-all cursor-pointer text-center"
                >
                  Fechar Ficha
                </Button>
              </div>
            </div>
          </div>
        </PortalModal>
      )}

      {/* MODAL: MANUAL PLAN RENEWAL & EXTENSION */}
      {userToRenew && (
        <PortalModal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-fade-in">
            <div className="bg-white rounded-3xl border border-neutral-200 max-w-lg w-full p-6 shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto">
              <div className="flex justify-between items-start pb-3 border-b border-neutral-100">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-[#F97316] block font-mono">
                    Gestão Administrativa
                  </span>
                  <h3 className="text-base font-black text-neutral-800 uppercase tracking-tight flex items-center gap-2 mt-0.5">
                    <Calendar className="w-5 h-5 text-[#F97316]" />
                    <span>Renovação Manual de Plano</span>
                  </h3>
                </div>
                <Button
                  onClick={() => setUserToRenew(null)}
                  className="p-1.5 hover:bg-neutral-100 rounded-full text-neutral-400 hover:text-neutral-600 transition-all cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              {/* Target User Info */}
              <div className="bg-neutral-50 rounded-2xl p-4 border border-neutral-100 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-black uppercase tracking-widest text-neutral-400">
                    Utilizador
                  </span>
                  <span className="text-[10px] font-bold text-neutral-500">
                    {userToRenew.country === "BR" ? "Brasil 🇧🇷" : "Moçambique 🇲🇿"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-black text-neutral-800">
                      {userToRenew.shopName || "Sem Nome"}
                    </h4>
                    <p className="text-xs text-neutral-500 font-semibold">
                      {userToRenew.fullName || "Sem Titular"} •{" "}
                      <span className="font-mono">{userToRenew.phone}</span>
                    </p>
                  </div>
                  {(() => {
                    const accState = getUserAccountState(userToRenew, receipts);
                    return (
                      <span
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border ${accState.badgeClass}`}
                      >
                        {accState.label}
                      </span>
                    );
                  })()}
                </div>
              </div>

              {/* Plan Choice Selector */}
              <div className="space-y-3">
                <label className="block text-xs font-black uppercase tracking-wider text-neutral-700">
                  Selecione o Período / Plano
                </label>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <Button
                    type="button"
                    onClick={() => setRenewalPlan("trimestral")}
                    className={`p-3 rounded-xl border text-left font-bold transition-all cursor-pointer ${
                      renewalPlan === "trimestral"
                        ? "border-[#F97316] bg-orange-50/50 text-[#F97316] ring-1 ring-[#F97316]"
                        : "border-neutral-200 hover:bg-neutral-50 text-neutral-700"
                    }`}
                  >
                    <div className="text-[11px] font-black uppercase">Trimestral (90 Dias)</div>
                    <div className="text-[9px] text-neutral-400 font-normal mt-0.5">
                      3 Meses completos
                    </div>
                  </Button>

                  <Button
                    type="button"
                    onClick={() => setRenewalPlan("semestral")}
                    className={`p-3 rounded-xl border text-left font-bold transition-all cursor-pointer ${
                      renewalPlan === "semestral"
                        ? "border-[#F97316] bg-orange-50/50 text-[#F97316] ring-1 ring-[#F97316]"
                        : "border-neutral-200 hover:bg-neutral-50 text-neutral-700"
                    }`}
                  >
                    <div className="text-[11px] font-black uppercase">Semestral (180 Dias)</div>
                    <div className="text-[9px] text-neutral-400 font-normal mt-0.5">
                      6 Meses completos
                    </div>
                  </Button>

                  <Button
                    type="button"
                    onClick={() => setRenewalPlan("anual")}
                    className={`p-3 rounded-xl border text-left font-bold transition-all cursor-pointer ${
                      renewalPlan === "anual"
                        ? "border-[#F97316] bg-orange-50/50 text-[#F97316] ring-1 ring-[#F97316]"
                        : "border-neutral-200 hover:bg-neutral-50 text-neutral-700"
                    }`}
                  >
                    <div className="text-[11px] font-black uppercase">Anual (365 Dias)</div>
                    <div className="text-[9px] text-neutral-400 font-normal mt-0.5">
                      12 Meses completos
                    </div>
                  </Button>

                  <Button
                    type="button"
                    onClick={() => setRenewalPlan("bianual")}
                    className={`p-3 rounded-xl border text-left font-bold transition-all cursor-pointer ${
                      renewalPlan === "bianual"
                        ? "border-[#F97316] bg-orange-50/50 text-[#F97316] ring-1 ring-[#F97316]"
                        : "border-neutral-200 hover:bg-neutral-50 text-neutral-700"
                    }`}
                  >
                    <div className="text-[11px] font-black uppercase">2 Anos (730 Dias)</div>
                    <div className="text-[9px] text-neutral-400 font-normal mt-0.5">24 Meses</div>
                  </Button>

                  <Button
                    type="button"
                    onClick={() => setRenewalPlan("custom")}
                    className={`p-3 rounded-xl border text-left font-bold transition-all cursor-pointer ${
                      renewalPlan === "custom"
                        ? "border-[#F97316] bg-orange-50/50 text-[#F97316] ring-1 ring-[#F97316]"
                        : "border-neutral-200 hover:bg-neutral-50 text-neutral-700"
                    }`}
                  >
                    <div className="text-[11px] font-black uppercase">Personalizado</div>
                    <div className="text-[9px] text-neutral-400 font-normal mt-0.5">
                      Definir número de dias
                    </div>
                  </Button>
                </div>

                {renewalPlan === "custom" && (
                  <div className="bg-neutral-50 p-3 rounded-xl border border-neutral-200 space-y-1.5 animate-fade-in">
                    <label className="block text-[11px] font-bold text-neutral-600">
                      Número de dias a adicionar:
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="1"
                        max="3650"
                        value={customRenewalDays}
                        onChange={(e) =>
                          setCustomRenewalDays(Math.max(1, parseInt(e.target.value) || 1))
                        }
                        className="w-32 px-3 py-2 bg-white border border-neutral-200 rounded-lg text-sm font-bold text-neutral-800 focus:outline-none focus:ring-2 focus:ring-[#F97316]"
                      />
                      <span className="text-xs text-neutral-500 font-semibold">
                        dias de validade
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Real-time Calculation Preview */}
              {(() => {
                let daysToAdd = 90;
                let targetPlanName = "trimestral";
                if (renewalPlan === "teste") {
                  daysToAdd = 7;
                  targetPlanName = "teste";
                } else if (renewalPlan === "teste_15") {
                  daysToAdd = 15;
                  targetPlanName = "teste";
                } else if (renewalPlan === "teste_30") {
                  daysToAdd = 30;
                  targetPlanName = "teste";
                } else if (renewalPlan === "trimestral") {
                  daysToAdd = 90;
                  targetPlanName = "trimestral";
                } else if (renewalPlan === "semestral") {
                  daysToAdd = 180;
                  targetPlanName = "semestral";
                } else if (renewalPlan === "anual") {
                  daysToAdd = 365;
                  targetPlanName = "anual";
                } else if (renewalPlan === "bianual") {
                  daysToAdd = 730;
                  targetPlanName = "bianual";
                } else if (renewalPlan === "custom") {
                  daysToAdd = Math.max(1, Number(customRenewalDays) || 90);
                  targetPlanName =
                    daysToAdd >= 730
                      ? "bianual"
                      : daysToAdd >= 365
                        ? "anual"
                        : daysToAdd >= 180
                          ? "semestral"
                          : "trimestral";
                }

                const { newExpiryDate, isRenewal, baseDate } = calculateRenewalExpiry(
                  userToRenew.subscriptionExpiresAt,
                  targetPlanName,
                  daysToAdd,
                );

                return (
                  <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-4 space-y-2">
                    <div className="flex items-center text-emerald-800 font-bold text-xs uppercase tracking-wider">
                      <Sparkles className="w-4 h-4 mr-1.5 text-emerald-600" />
                      <span>Previsão da Nova Validade</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                      <div>
                        <span className="text-[10px] text-emerald-700/80 font-bold block">
                          Ponto de Partida
                        </span>
                        <p className="font-bold text-neutral-800 mt-0.5">
                          {isRenewal
                            ? `Expiração atual (${safeFormatDate(baseDate, "pt-PT")})`
                            : `Hoje (${safeFormatDate(new Date(), "pt-PT")})`}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] text-emerald-700/80 font-bold block">
                          Adicionar
                        </span>
                        <p className="font-bold text-emerald-700 mt-0.5">+{daysToAdd} dias</p>
                      </div>
                    </div>
                    <div className="pt-2 border-t border-emerald-200/60 flex items-center justify-between">
                      <span className="text-[11px] font-black text-neutral-700 uppercase">
                        Nova Data de Expiração:
                      </span>
                      <span className="text-sm font-black text-emerald-700 font-mono">
                        {safeFormatDate(newExpiryDate, "pt-PT", {
                          day: "2-digit",
                          month: "long",
                          year: "numeric",
                        })}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Administrative Reason / Notes */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-neutral-600">
                  Motivo / Observações Administrativas (Opcional):
                </label>
                <textarea
                  rows={2}
                  value={renewalAdminNotes}
                  onChange={(e) => setRenewalAdminNotes(e.target.value)}
                  placeholder="Ex.: Pagamento confirmado por transferência bancária direta / Cortesia especial..."
                  className="w-full px-3 py-2 text-xs bg-neutral-50 border border-neutral-200 rounded-xl text-neutral-800 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#F97316] resize-none"
                />
              </div>

              {/* Modal Actions */}
              <div className="flex justify-end gap-2 pt-3 border-t border-neutral-100">
                <Button
                  type="button"
                  onClick={() => setUserToRenew(null)}
                  disabled={isRenewing}
                  className="px-4 py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  onClick={handleExecuteRenewal}
                  disabled={isRenewing}
                  className="px-5 py-2.5 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer shadow-md shadow-orange-500/20 disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isRenewing ? (
                    <span>A Processar...</span>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Confirmar Renovação Manual</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </PortalModal>
      )}

      {/* MODAL 4: USER AUDIT HISTORY */}
      {selectedAuditUser && (
        <PortalModal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-fade-in">
            <div className="bg-white rounded-3xl border border-neutral-200 max-w-2xl w-full p-6 shadow-xl space-y-5 max-h-[90vh] flex flex-col">
              <div className="flex justify-between items-start pb-2 border-b border-neutral-100 shrink-0">
                <div>
                  <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider">
                    Histórico de Auditoria do Utilizador
                  </h3>
                  <p className="text-[10px] text-neutral-400 mt-0.5">
                    Conta:{" "}
                    <span className="font-bold text-neutral-700">
                      {selectedAuditUser.userName || "Sem Titular"}
                    </span>{" "}
                    | Telefone/Conta:{" "}
                    <span className="font-mono text-neutral-700">
                      {selectedAuditUser.userPhone}
                    </span>{" "}
                    | ID:{" "}
                    <span className="font-mono text-neutral-500">
                      {selectedAuditUser.userId || "N/D"}
                    </span>
                  </p>
                </div>
                <Button
                  onClick={() => setSelectedAuditUser(null)}
                  className="p-1 hover:bg-neutral-100 rounded-lg text-neutral-400 hover:text-neutral-600 transition-all cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              <div className="overflow-y-auto space-y-4 flex-1 pr-2">
                {selectedAuditUser.receipts
                  .sort(
                    (a: any, b: any) =>
                      new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
                  )
                  .map((r: any) => {
                    const isAiApproved = r.iaResult?.approved;
                    const isRenewal =
                      r.operationType === "renovacao" ||
                      (r.operationTypeLabel &&
                        r.operationTypeLabel.toLowerCase().includes("renov"));
                    const currSymbol =
                      (r.userCountry || selectedAuditUser.userCountry) === "BR" ? "R$" : "MT";
                    const expVal =
                      r.expectedAmount !== undefined ? r.expectedAmount : r.amount || 0;
                    const paidVal =
                      r.extractedAmount !== undefined
                        ? r.extractedAmount
                        : r.paidAmount !== undefined
                          ? r.paidAmount
                          : r.iaResult?.amount || 0;

                    return (
                      <div
                        key={r.id}
                        className="bg-neutral-50 border border-neutral-150 rounded-2xl p-4 space-y-3 relative overflow-hidden"
                      >
                        {/* Status accent border */}
                        <div
                          className={`absolute left-0 top-0 bottom-0 w-1.5 ${
                            r.status === "approved_ia"
                              ? "bg-green-500"
                              : r.status === "error"
                                ? "bg-rose-500"
                                : r.status === "rejected_ia"
                                  ? "bg-red-500"
                                  : r.status === "confirmed"
                                    ? "bg-[#F97316]"
                                    : r.status === "cancelled"
                                      ? "bg-neutral-800"
                                      : r.status === "pending" || r.status === "pending_review"
                                        ? "bg-amber-400"
                                        : "bg-neutral-300"
                          }`}
                        ></div>

                        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-2 pl-2">
                          <div>
                            <div className="flex items-center space-x-2">
                              {isRenewal ? (
                                <span className="inline-flex items-center space-x-1 bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded text-[8px] font-black uppercase border border-indigo-200">
                                  <RefreshCw className="w-2.5 h-2.5 mr-0.5" />
                                  <span>Renovação de Plano</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center space-x-1 bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded text-[8px] font-black uppercase border border-emerald-200">
                                  <Sparkles className="w-2.5 h-2.5 mr-0.5" />
                                  <span>Nova Ativação</span>
                                </span>
                              )}
                              <span className="text-[10px] text-neutral-500 font-bold">
                                {safeFormatDateTime(r.timestamp, "pt-PT", {
                                  dateStyle: "short",
                                  timeStyle: "medium",
                                }) || ""}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center space-x-2">
                            {r.adminViewed && (
                              <span className="flex items-center text-[8px] font-bold text-blue-500 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-100 uppercase tracking-wider">
                                <Check className="w-2.5 h-2.5 mr-0.5" />
                                Visto
                              </span>
                            )}
                            {getStatusBadge(r.status)}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[10px] pl-2 pt-1 border-t border-neutral-200/60">
                          <div>
                            <span className="text-neutral-400 font-semibold block">
                              Plano Requisitado:
                            </span>
                            <span className="font-bold text-[#F97316] uppercase">
                              Plano {r.planId || r.planName}
                            </span>
                          </div>
                          <div>
                            <span className="text-neutral-400 font-semibold block">
                              Valor Esperado:
                            </span>
                            <span className="font-mono font-bold text-neutral-800">
                              {expVal} {currSymbol}
                            </span>
                          </div>
                          <div>
                            <span className="text-neutral-400 font-semibold block">
                              Valor Pago (Extraído):
                            </span>
                            <span
                              className={`font-mono font-bold ${paidVal >= expVal ? "text-green-700" : "text-neutral-800"}`}
                            >
                              {paidVal} {currSymbol}
                            </span>
                          </div>
                        </div>

                        <div className="bg-white p-2.5 rounded-xl border border-neutral-200 text-[10px] space-y-1 ml-2">
                          <div className="flex items-center space-x-1 font-bold text-neutral-700">
                            <Sparkles
                              className={`w-3.5 h-3.5 shrink-0 ${isAiApproved ? "text-green-600" : r.status === "error" || r.status === "rejected_ia" ? "text-red-500" : "text-amber-500"}`}
                            />
                            <span className="uppercase text-[8px] tracking-wider shrink-0">
                              Resultado da IA:
                            </span>
                            {isAiApproved ? (
                              <span className="text-[8px] text-green-700 bg-green-50 px-1 rounded font-black shrink-0">
                                APROVADO
                              </span>
                            ) : r.status === "error" ? (
                              <span className="text-[8px] text-rose-700 bg-rose-50 px-1 rounded font-black shrink-0">
                                ERRO TÉCNICO
                              </span>
                            ) : r.status === "rejected_ia" ? (
                              <span className="text-[8px] text-red-700 bg-red-50 px-1 rounded font-black shrink-0">
                                REJEITADO
                              </span>
                            ) : (
                              <span className="text-[8px] text-amber-700 bg-amber-50 px-1 rounded font-black shrink-0">
                                MANUAL
                              </span>
                            )}
                          </div>
                          <p className="text-neutral-600 text-[10px] leading-relaxed">
                            {r.iaResult?.explanation || "Aguardando verificação e auditoria."}
                          </p>
                        </div>

                        <div className="flex justify-end pt-1 pl-2">
                          <Button
                            onClick={() => setSelectedReceipt(r)}
                            className="px-4 py-2 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-[10px] font-black uppercase tracking-wider text-center transition-all cursor-pointer inline-flex items-center space-x-1.5"
                          >
                            <Eye className="w-3.5 h-3.5 mr-1" />
                            <span>Auditar Detalhes do Registro</span>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
              </div>

              <div className="flex justify-end pt-3 border-t border-neutral-100 shrink-0">
                <Button
                  onClick={() => setSelectedAuditUser(null)}
                  className="px-5 py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer"
                >
                  Fechar Histórico
                </Button>
              </div>
            </div>
          </div>
        </PortalModal>
      )}

      {/* MODAL 3: AUDIT PAYMENT RECEIPT DETAILS */}
      {selectedReceipt && (
        <PortalModal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-fade-in">
            <div className="bg-white rounded-3xl border border-neutral-200 max-w-xl w-full p-6 shadow-xl space-y-5 max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-start pb-2 border-b border-neutral-100">
                <div>
                  <h3 className="text-sm font-black text-neutral-800 uppercase tracking-wider">
                    Auditoria de Ativação / Renovação
                  </h3>
                  <p className="text-[10px] text-neutral-400 mt-0.5">
                    Analise os detalhes completos da solicitação e execute a auditoria.
                  </p>
                </div>
                <Button
                  onClick={() => {
                    setSelectedReceipt(null);
                    setShowRejectDialog(false);
                  }}
                  className="p-1 hover:bg-neutral-100 rounded-lg text-neutral-400 hover:text-neutral-600 transition-all cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
              <div className="space-y-4 text-xs">
                {/* Metadata & Operation Type */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-neutral-50 p-4 rounded-2xl border border-neutral-100">
                  <div>
                    <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block">
                      Titular do Comprovativo & Conta
                    </span>
                    <p className="font-bold text-neutral-800 mt-0.5 text-sm">
                      {selectedReceipt.holderName || selectedReceipt.userName || "Sem Titular"}
                    </p>
                    <p className="text-[10px] text-neutral-600 font-mono mt-0.5 font-bold">
                      Tel / Conta:{" "}
                      {selectedReceipt.userPhone || selectedReceipt.accountNumber || "N/D"}
                    </p>
                    <p className="text-[9px] text-neutral-400 font-mono truncate">
                      UID: {selectedReceipt.userId || "N/D"}
                    </p>
                    <p className="text-[10px] text-neutral-500 mt-0.5">
                      {selectedReceipt.userCountry === "BR" ? "Brasil 🇧🇷" : "Moçambique 🇲🇿"}
                    </p>
                  </div>
                  <div>
                    <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block">
                      Tipo de Operação
                    </span>
                    <div className="mt-1">
                      {selectedReceipt.operationType === "renovacao" ||
                      (selectedReceipt.operationTypeLabel &&
                        selectedReceipt.operationTypeLabel.toLowerCase().includes("renov")) ? (
                        <span className="inline-flex items-center space-x-1.5 bg-indigo-50 text-indigo-700 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border border-indigo-200">
                          <RefreshCw className="w-3 h-3 mr-0.5 animate-spin-slow" />
                          <span>Renovação de Plano</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center space-x-1.5 bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border border-emerald-200">
                          <Sparkles className="w-3 h-3 mr-0.5" />
                          <span>Nova Ativação</span>
                        </span>
                      )}
                    </div>
                    <p className="font-bold text-[#F97316] uppercase mt-2">
                      {selectedReceipt.planName || `Plano ${selectedReceipt.planId}`}
                    </p>
                    <p className="text-[10px] text-neutral-500 mt-0.5">
                      {selectedReceipt.duration || "30 dias"}
                    </p>
                  </div>
                </div>

                {/* Financial Comparison Cards */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-neutral-50 p-3 rounded-2xl border border-neutral-200 text-center">
                    <span className="text-[9px] font-black uppercase tracking-wider text-neutral-400 block">
                      Valor Esperado
                    </span>
                    <span className="font-mono text-base font-black text-neutral-800 mt-0.5 block">
                      {selectedReceipt.expectedAmount !== undefined
                        ? selectedReceipt.expectedAmount
                        : selectedReceipt.amount || 0}{" "}
                      {selectedReceipt.userCountry === "BR" ? "R$" : "MT"}
                    </span>
                  </div>
                  <div className="bg-neutral-50 p-3 rounded-2xl border border-neutral-200 text-center">
                    <span className="text-[9px] font-black uppercase tracking-wider text-neutral-400 block">
                      Valor Conferido pelo Administrador
                    </span>
                    <span
                      className={`font-mono text-base font-black mt-0.5 block ${
                        (selectedReceipt.extractedAmount ||
                          selectedReceipt.paidAmount ||
                          selectedReceipt.iaResult?.amount ||
                          0) >= (selectedReceipt.expectedAmount || selectedReceipt.amount || 0)
                          ? "text-green-600"
                          : "text-neutral-800"
                      }`}
                    >
                      {selectedReceipt.extractedAmount !== undefined
                        ? selectedReceipt.extractedAmount
                        : selectedReceipt.paidAmount !== undefined
                          ? selectedReceipt.paidAmount
                          : selectedReceipt.iaResult?.amount || 0}{" "}
                      {selectedReceipt.userCountry === "BR" ? "R$" : "MT"}
                    </span>
                  </div>
                </div>

                {/* Timestamp */}
                <div className="bg-neutral-50/70 px-3 py-2 rounded-xl border border-neutral-150 flex items-center justify-between text-[10px]">
                  <span className="text-neutral-400 font-bold uppercase tracking-wider">
                    Data e Hora da Solicitação:
                  </span>
                  <span className="font-bold text-neutral-700">
                    {selectedReceipt.timestamp
                      ? safeFormatDateTime(selectedReceipt.timestamp, "pt-PT", {
                          dateStyle: "full",
                          timeStyle: "medium",
                        }) || "N/D"
                      : "N/D"}
                  </span>
                </div>

                {/* Status Banner */}
                <div
                  className={`p-3.5 rounded-xl border flex items-center justify-between ${
                    selectedReceipt.status === "approved_ia"
                      ? "bg-green-50 border-green-200"
                      : selectedReceipt.status === "rejected_ia"
                        ? "bg-red-50 border-red-200"
                        : selectedReceipt.status === "error"
                          ? "bg-rose-50 border-rose-200"
                          : selectedReceipt.status === "confirmed"
                            ? "bg-[#F97316]/10 border-[#F97316]/20"
                            : selectedReceipt.status === "cancelled"
                              ? "bg-neutral-800 text-white border-neutral-700"
                              : "bg-amber-50 border-amber-200"
                  }`}
                >
                  <div className="space-y-0.5 flex-1">
                    <span
                      className={`text-[10px] font-black uppercase tracking-widest block ${
                        selectedReceipt.status === "approved_ia"
                          ? "text-green-700"
                          : selectedReceipt.status === "rejected_ia"
                            ? "text-red-700"
                            : selectedReceipt.status === "error"
                              ? "text-rose-700"
                              : selectedReceipt.status === "confirmed"
                                ? "text-[#F97316]"
                                : selectedReceipt.status === "cancelled"
                                  ? "text-neutral-300"
                                  : "text-amber-700"
                      }`}
                    >
                      Estado Atual da Solicitação
                    </span>
                    <p
                      className={`font-bold ${selectedReceipt.status === "cancelled" ? "text-white" : "text-neutral-800"}`}
                    >
                      {selectedReceipt.status === "pending_payment"
                        ? "Aguardando Envio do Comprovante"
                        : selectedReceipt.status === "pending"
                          ? "Comprovante Enviado (Análise Pendente / Manual)"
                          : selectedReceipt.status === "pending_review"
                            ? "Revisão Manual Necessária"
                            : selectedReceipt.status === "approved_ia"
                              ? "Aprovado Automaticamente pela IA"
                              : selectedReceipt.status === "rejected_ia"
                                ? "Rejeitado Automaticamente pela IA"
                                : selectedReceipt.status === "error"
                                  ? "Erro Técnico na Análise da IA (Encaminhado para Auditoria)"
                                  : selectedReceipt.status === "confirmed"
                                    ? "Confirmado Manualmente pelo Administrador"
                                    : selectedReceipt.status === "cancelled"
                                      ? "Cancelado / Recusado Manualmente"
                                      : selectedReceipt.status}
                    </p>
                  </div>
                </div>

                {/* Duplicate Check Alert */}
                {duplicateReceipts.length > 0 && (
                  <div className="bg-red-50 border border-red-200 p-3 rounded-xl flex items-start space-x-2">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="text-[10px] font-black text-red-700 uppercase tracking-widest block">
                        Possível Comprovante Duplicado
                      </span>
                      <p className="text-[10px] text-red-600 mt-0.5 font-medium">
                        Este ID de transação ({selectedReceipt.iaResult.transactionId}) já foi
                        utilizado em outro(s) {duplicateReceipts.length} pagamento(s).
                      </p>
                    </div>
                  </div>
                )}

                {/* AI Analysis Details */}
                {selectedReceipt.iaResult &&
                  typeof selectedReceipt.iaResult.approved !== "undefined" && (
                    <div className="space-y-2">
                      <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block flex items-center space-x-1">
                        <Sparkles className="w-3 h-3 text-[#F97316]" />
                        <span>Análise Inteligente (IA)</span>
                      </span>

                      <div className="bg-neutral-50 p-4 rounded-xl border border-neutral-200 space-y-3">
                        <div className="bg-white p-3 rounded-lg border border-neutral-200">
                          <span className="text-[9px] font-black uppercase tracking-wider text-neutral-400 block mb-1">
                            Motivo / Parecer da Decisão:
                          </span>
                          <p className="text-[11px] text-neutral-700 leading-relaxed font-semibold">
                            {selectedReceipt.iaResult.explanation ||
                              "Nenhum parecer detalhado emitido."}
                          </p>
                        </div>

                        <div className="grid grid-cols-2 gap-y-3 gap-x-4 pt-2 border-t border-neutral-200/60 text-[10px]">
                          <div>
                            <span className="text-neutral-400 block mb-0.5">Valor Encontrado:</span>
                            <div className="flex items-center space-x-1.5">
                              <span className="font-bold text-neutral-800 font-mono">
                                {selectedReceipt.iaResult.amount !== undefined
                                  ? selectedReceipt.iaResult.amount
                                  : "N/D"}
                              </span>
                              {selectedReceipt.iaResult.amountMatches ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
                              ) : (
                                <AlertCircle className="w-3.5 h-3.5 text-red-500" />
                              )}
                            </div>
                          </div>

                          <div>
                            <span className="text-neutral-400 block mb-0.5">
                              Beneficiário Encontrado:
                            </span>
                            <div className="flex items-center space-x-1.5">
                              <span
                                className="font-bold text-neutral-800 truncate"
                                title={selectedReceipt.iaResult.recipientName || "N/D"}
                              >
                                {selectedReceipt.iaResult.recipientName || "N/D"}
                              </span>
                              {selectedReceipt.iaResult.recipientMatches ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0" />
                              ) : (
                                <AlertCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                              )}
                            </div>
                          </div>

                          <div>
                            <span className="text-neutral-400 block mb-0.5">ID Transação:</span>
                            <span className="font-bold text-neutral-800 font-mono">
                              {selectedReceipt.iaResult.transactionId || "N/D"}
                            </span>
                          </div>

                          <div>
                            <span className="text-neutral-400 block mb-0.5">Alerta de Fraude:</span>
                            <span
                              className={`font-bold ${selectedReceipt.iaResult.potentialFraud ? "text-red-600" : "text-green-600"}`}
                            >
                              {selectedReceipt.iaResult.potentialFraud ? "SIM" : "NÃO"}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                {/* SMS copy pasted text */}
                {selectedReceipt.textContent && (
                  <div className="space-y-1">
                    <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block">
                      SMS / Texto Copiado
                    </span>
                    <div className="bg-neutral-50 p-3 rounded-xl border border-neutral-200 font-mono text-[10px] whitespace-pre-wrap select-all max-h-32 overflow-y-auto">
                      {selectedReceipt.textContent}
                    </div>
                  </div>
                )}

                {/* Uploaded Receipt Image Preview */}
                {selectedReceipt.fileData && (
                  <div className="space-y-1.5">
                    <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block">
                      Imagem do Comprovante
                    </span>
                    <div className="border border-neutral-200 rounded-2xl overflow-hidden bg-neutral-100 flex justify-center p-2 max-h-80">
                      {selectedReceipt.fileType?.includes("pdf") ? (
                        <div className="p-8 text-center space-y-2">
                          <FileText className="w-12 h-12 text-neutral-400 mx-auto" />
                          <p className="text-xs text-neutral-500 font-bold">
                            Documento em formato PDF
                          </p>
                          <a
                            href={selectedReceipt.fileData}
                            download={selectedReceipt.fileName || "comprovante.pdf"}
                            className="inline-block px-4 py-2 bg-neutral-900 text-white rounded-lg text-[10px] font-black uppercase"
                          >
                            Baixar PDF
                          </a>
                        </div>
                      ) : (
                        <img
                          src={selectedReceipt.fileData}
                          alt="Comprovante"
                          className="max-h-80 object-contain rounded-lg cursor-zoom-in hover:opacity-95 transition-all"
                          onClick={() => {
                            setZoomImageSrc(selectedReceipt.fileData);
                            setZoomScale(1);
                            setZoomPosition({ x: 0, y: 0 });
                          }}
                          referrerPolicy="no-referrer"
                        />
                      )}
                    </div>
                  </div>
                )}

                {/* Timeline Section */}
                {selectedReceipt.timeline && selectedReceipt.timeline.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block">
                      Histórico de Ações
                    </span>
                    <div className="bg-neutral-50 p-3 rounded-xl border border-neutral-200 text-[10px] space-y-2">
                      {selectedReceipt.timeline.map((entry: any, i: number) => (
                        <div key={i} className="flex gap-2">
                          <span className="font-mono text-neutral-400 shrink-0">
                            {safeFormatTime(entry.timestamp, "pt-PT", {
                              hour: "2-digit",
                              minute: "2-digit",
                            }) || ""}
                          </span>
                          <span className="font-bold text-neutral-800 uppercase shrink-0 min-w-[70px]">
                            {entry.actor}:
                          </span>
                          <span className="text-neutral-600">{entry.message}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Admin Notes */}
                <div className="space-y-1">
                  <span className="text-[9px] text-neutral-400 font-black uppercase tracking-widest block flex items-center justify-between">
                    <span>Notas Administrativas (Internas)</span>
                  </span>
                  <textarea
                    value={adminNotesTemp}
                    onChange={(e) => setAdminNotesTemp(e.target.value)}
                    className="w-full bg-neutral-50 p-3 rounded-xl border border-neutral-200 text-[11px] outline-none focus:ring-1 focus:ring-[#F97316] min-h-[80px]"
                    placeholder="Adicione observações apenas visíveis para administradores..."
                  />
                  <div className="flex justify-end mt-1">
                    <Button
                      onClick={handleSaveAdminNotes}
                      className="px-3 py-1.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-lg text-[10px] font-black uppercase transition-all"
                    >
                      Guardar Nota Interna
                    </Button>
                  </div>
                </div>

                {/* Rejection input area */}
                {showRejectDialog && (
                  <div className="bg-red-50 border border-red-100 p-4 rounded-2xl space-y-3 animate-fade-in">
                    <span className="text-[10px] font-black text-red-700 uppercase tracking-widest block">
                      Motivo da Rejeição (Obrigatório)
                    </span>
                    <input
                      type="text"
                      maxLength={1000}
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      placeholder="Ex: Valor incorreto ou beneficiário inválido"
                      className="w-full bg-white border border-neutral-200 p-2.5 rounded-xl text-xs outline-none focus:ring-1 focus:ring-[#DC2626]"
                    />
                    <div className="flex justify-end space-x-2">
                      <Button
                        onClick={() => setShowRejectDialog(false)}
                        className="px-3 py-1.5 bg-neutral-200 text-neutral-600 rounded-lg text-[10px] font-black uppercase"
                      >
                        Cancelar
                      </Button>
                      <Button
                        onClick={() => handleRejectReceipt(selectedReceipt)}
                        disabled={auditLoading || !rejectionReason.trim()}
                        className="px-3 py-1.5 bg-[#DC2626] text-white rounded-lg text-[10px] font-black uppercase shadow-md shadow-red-500/10"
                      >
                        {auditLoading ? "Gravando..." : "Confirmar Rejeição"}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
              {/* Actions Footer */}
              <div className="flex justify-between items-center pt-3 border-t border-neutral-100 flex-wrap gap-2">
                {/* Left action if not cancelled: Cancel */}
                {selectedReceipt.status !== "cancelled" ? (
                  <Button
                    onClick={() => {
                      setShowRejectDialog(true);
                      setRejectionReason("");
                    }}
                    disabled={auditLoading}
                    className="px-4 py-2.5 bg-red-50 hover:bg-red-100 text-[#DC2626] rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer"
                  >
                    Cancelar Plano
                  </Button>
                ) : (
                  <div />
                )}

                {/* Right actions: Approve / Reject / Confirm */}
                <div className="flex space-x-2">
                  {selectedReceipt.status !== "cancelled" &&
                    selectedReceipt.status !== "confirmed" &&
                    !showRejectDialog && (
                      <Button
                        onClick={() => setShowRejectDialog(true)}
                        className="px-4 py-2.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-600 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer"
                      >
                        Rejeitar
                      </Button>
                    )}
                  {selectedReceipt.status !== "cancelled" &&
                    selectedReceipt.status !== "confirmed" &&
                    !showRejectDialog && (
                      <Button
                        onClick={() => handleApproveReceipt(selectedReceipt)}
                        disabled={auditLoading}
                        className="px-5 py-2.5 bg-green-600 hover:bg-green-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-md shadow-green-500/10 transition-all cursor-pointer"
                      >
                        {auditLoading ? "Processando..." : "Confirmar Pagamento"}
                      </Button>
                    )}
                  <Button
                    onClick={() => setSelectedReceipt(null)}
                    className="px-5 py-2.5 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer"
                  >
                    Fechar Auditoria
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </PortalModal>
      )}

      {/* LIGHTBOX MODAL WITH ZOOM & DRAG CONTROLS */}
      {zoomImageSrc && (
        <PortalModal>
          <div
            className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/90 backdrop-blur-md animate-fade-in p-4 select-none"
            onClick={() => setZoomImageSrc(null)}
          >
            {/* Header Controls */}
            <div
              className="absolute top-4 right-4 flex items-center space-x-3 z-[110]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center bg-neutral-900/80 border border-neutral-700 rounded-xl p-1.5 space-x-2 shadow-lg">
                <Button
                  onClick={() => setZoomScale((s) => Math.min(s + 0.25, 4))}
                  className="p-2 hover:bg-neutral-800 rounded-lg text-white font-bold text-sm transition-all cursor-pointer"
                  title="Zoom +"
                >
                  +
                </Button>
                <span className="text-white text-[11px] font-mono px-1 font-bold">
                  {Math.round(zoomScale * 100)}%
                </span>
                <Button
                  onClick={() => setZoomScale((s) => Math.max(s - 0.25, 0.5))}
                  className="p-2 hover:bg-neutral-800 rounded-lg text-white font-bold text-sm transition-all cursor-pointer"
                  title="Zoom -"
                >
                  -
                </Button>
                <div className="h-4 w-px bg-neutral-700" />
                <Button
                  onClick={() => {
                    setZoomScale(1);
                    setZoomPosition({ x: 0, y: 0 });
                  }}
                  className="px-2.5 py-1.5 hover:bg-neutral-800 rounded-lg text-white text-[10px] font-bold uppercase transition-all cursor-pointer"
                  title="Reset"
                >
                  Reset
                </Button>
              </div>

              <Button
                onClick={() => setZoomImageSrc(null)}
                className="p-2.5 bg-neutral-900/85 border border-neutral-700 hover:bg-neutral-800 text-white rounded-xl shadow-lg cursor-pointer transition-all"
                title="Fechar (ESC)"
              >
                <X className="w-5 h-5" />
              </Button>
            </div>

            {/* Draggable Image Stage */}
            <div
              className="relative flex-1 w-full flex items-center justify-center overflow-hidden cursor-grab active:cursor-grabbing"
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => {
                e.preventDefault();
                setIsDraggingZoom(true);
                setDragStart({ x: e.clientX - zoomPosition.x, y: e.clientY - zoomPosition.y });
              }}
              onMouseMove={(e) => {
                if (!isDraggingZoom) return;
                setZoomPosition({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
              }}
              onMouseUp={() => setIsDraggingZoom(false)}
              onMouseLeave={() => setIsDraggingZoom(false)}
              onTouchStart={(e) => {
                const touch = e.touches[0];
                setIsDraggingZoom(true);
                setDragStart({
                  x: touch.clientX - zoomPosition.x,
                  y: touch.clientY - zoomPosition.y,
                });
              }}
              onTouchMove={(e) => {
                if (!isDraggingZoom) return;
                const touch = e.touches[0];
                setZoomPosition({ x: touch.clientX - dragStart.x, y: touch.clientY - dragStart.y });
              }}
              onTouchEnd={() => setIsDraggingZoom(false)}
            >
              <img
                src={zoomImageSrc}
                alt="Comprovante ampliado"
                className="max-h-[85vh] max-w-[90vw] object-contain transition-transform duration-75 select-none pointer-events-none"
                style={{
                  transform: `translate(${zoomPosition.x}px, ${zoomPosition.y}px) scale(${zoomScale})`,
                }}
                referrerPolicy="no-referrer"
              />
            </div>

            {/* Info Banner */}
            <div className="absolute bottom-4 text-center text-neutral-400 text-[10px] font-bold uppercase tracking-wider">
              Arraste para mover • Use os botões no topo para zoom
            </div>
          </div>
        </PortalModal>
      )}
    </div>
  );
}
