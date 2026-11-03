import { useState, useMemo, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Bell,
  X,
  AlertTriangle,
  Clock,
  Phone,
  TrendingDown,
  PackageX,
  CheckCircle2,
  ArrowRight,
  CheckCheck,
  Eye,
  BellRing,
  Bot,
  Sparkles,
  ChevronRight,
  CreditCard,
  Coins,
  DollarSign,
  UserCheck,
  ShieldAlert,
} from "lucide-react";
import { db, useLiveQuery } from "../db/db";
import { User } from "../types";
import { formatCurrencyWithSymbol } from "../lib/country";
import { useActiveBanca } from "../hooks/useActiveBanca";
import PortalModal from "./PortalModal";
import {
  getReadNotificationIds,
  markNotificationsAsReadInFirebase,
  deleteUserSystemNotifications,
  subscribeToSystemNotifications,
  SystemNotificationItem,
  requestNotificationPermission,
} from "../services/systemNotificationService";
import { generateSmartAlerts, IMPORTANCE_CONFIG } from "../services/smartAlertsService";
import { safeParseDate, safeFormatDate, safeToISOString } from "../lib/dateUtils";
import { isAdmin } from "../services/subscriptionService";

interface NotificationCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateTab: (
    tab:
      | "dividas"
      | "estoque"
      | "historico"
      | "vendas"
      | "configuracoes"
      | "parceiros"
      | "administracao"
      | "lilas",
  ) => void;
  user?: User;
}

export type CategoryFilter =
  | "todas"
  | "nao_lidas"
  | "alertas_ia"
  | "dividas"
  | "estoque"
  | "pagamentos"
  | "lilas"
  | "comissoes";

export default function NotificationCenterModal({
  isOpen,
  onClose,
  onNavigateTab,
  user,
}: NotificationCenterModalProps) {
  const { filterByBanca, activeBanca, effectivePermissions } = useActiveBanca(user || null);
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>("todas");
  const [permissionState, setPermissionState] = useState<string>("default");
  const [systemNotifications, setSystemNotifications] = useState<SystemNotificationItem[]>([]);
  const [isDeletingNotifications, setIsDeletingNotifications] = useState(false);
  const isUserAdmin = isAdmin(user);

  // 1. Subscribe to Firebase Real-time system_notifications collection
  useEffect(() => {
    if (!user?.firebaseUid) return;
    const unsub = subscribeToSystemNotifications(user.firebaseUid, isUserAdmin, (items) => {
      setSystemNotifications(items);
    });
    return () => unsub();
  }, [user?.firebaseUid, isUserAdmin]);

  // Read state from Dexie/Local cache
  const localUserArr = useLiveQuery(() => db.users.toArray(), [], []);
  const currentUserDoc = useMemo(() => {
    if (!localUserArr || localUserArr.length === 0) return null;
    return localUserArr.find((u) => u.firebaseUid === user?.firebaseUid) || localUserArr[0];
  }, [localUserArr, user?.firebaseUid]);

  const readNotifIds = useMemo(() => {
    if (currentUserDoc && currentUserDoc.readNotifications) {
      return new Set<string>(currentUserDoc.readNotifications);
    }
    return getReadNotificationIds(user?.firebaseUid);
  }, [currentUserDoc, user?.firebaseUid]);

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setPermissionState(Notification.permission);
    }
  }, [isOpen]);

  // Local live queries for operational fallback items
  const rawDebts = useLiveQuery(
    () => db.debts.filter((d) => !(d as any).deleted && d.status === "pending").toArray(),
    [],
    [],
  );
  const rawProducts = useLiveQuery(
    () => db.products.filter((p) => !(p as any).deleted).toArray(),
    [],
    [],
  );
  const rawSales = useLiveQuery(
    () => db.sales.filter((s) => !(s as any).deleted).toArray(),
    [],
    [],
  );
  const rawLogs = useLiveQuery(() => db.history.toArray(), [], []);

  const debts = useMemo(() => filterByBanca(rawDebts), [rawDebts, filterByBanca]);
  const products = useMemo(() => filterByBanca(rawProducts), [rawProducts, filterByBanca]);
  const sales = useMemo(() => filterByBanca(rawSales), [rawSales, filterByBanca]);
  const logs = useMemo(() => filterByBanca(rawLogs), [rawLogs, filterByBanca]);

  // Smart Assistant Alerts
  const { alerts: smartAlerts, summary: smartSummary } = useMemo(() => {
    return generateSmartAlerts({
      products: products || [],
      sales: sales || [],
      debts: debts || [],
      logs: logs || [],
      user,
      permissions: effectivePermissions,
      activeBanca,
      readNotificationIds: readNotifIds,
    });
  }, [products, sales, debts, logs, user, effectivePermissions, activeBanca, readNotifIds]);

  // Operational items mapped from debts & products
  const operationalItems = useMemo(() => {
    const list: SystemNotificationItem[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = safeToISOString(today).slice(0, 10);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    if (debts && debts.length > 0) {
      for (const d of debts) {
        if (!d.dueDate) continue;
        const remaining = Math.max(0, d.totalAmount - d.amountPaid);
        if (remaining <= 0) continue;
        const dDate = safeParseDate(d.dueDate);
        if (!dDate) continue;
        dDate.setHours(0, 0, 0, 0);
        const phoneClean = d.customerPhone ? d.customerPhone.trim() : undefined;

        if (dDate < today) {
          const daysOverdue = Math.floor(
            (today.getTime() - dDate.getTime()) / (1000 * 60 * 60 * 24),
          );
          const id = `notif_debt_overdue_${d.id}_${todayStr}`;
          list.push({
            id,
            targetUserUid: user?.firebaseUid || "",
            type: "debt_overdue",
            category: "dividas",
            title: "Dívida Vencida (Atraso)",
            body: `A dívida de ${formatCurrencyWithSymbol(remaining, user?.country)} (${d.customerName}) está vencida há ${daysOverdue} dia(s).`,
            read: readNotifIds.has(id),
            delivered: true,
            osNotified: true,
            createdAt: String(d.dueDate || new Date().toISOString()),
            debtId: d.id,
            userPhone: phoneClean,
            userName: d.customerName,
            amount: remaining,
            actionTab: "dividas",
          });
        } else if (dDate.getTime() === today.getTime()) {
          const id = `notif_debt_today_${d.id}_${todayStr}`;
          list.push({
            id,
            targetUserUid: user?.firebaseUid || "",
            type: "debt_due_today",
            category: "dividas",
            title: "Dívida Vence Hoje!",
            body: `O fiado de ${formatCurrencyWithSymbol(remaining, user?.country)} (${d.customerName}) vence hoje.`,
            read: readNotifIds.has(id),
            delivered: true,
            osNotified: true,
            createdAt: String(d.dueDate || new Date().toISOString()),
            debtId: d.id,
            userPhone: phoneClean,
            userName: d.customerName,
            amount: remaining,
            actionTab: "dividas",
          });
        } else if (dDate.getTime() === tomorrow.getTime()) {
          const id = `notif_debt_tomorrow_${d.id}_${todayStr}`;
          list.push({
            id,
            targetUserUid: user?.firebaseUid || "",
            type: "debt_due_tomorrow",
            category: "dividas",
            title: "Dívida Vence Amanhã",
            body: `Lembrete: O fiado de ${formatCurrencyWithSymbol(remaining, user?.country)} (${d.customerName}) vence amanhã.`,
            read: readNotifIds.has(id),
            delivered: true,
            osNotified: true,
            createdAt: String(d.dueDate || new Date().toISOString()),
            debtId: d.id,
            userPhone: phoneClean,
            userName: d.customerName,
            amount: remaining,
            actionTab: "dividas",
          });
        }
      }
    }

    if (products && products.length > 0) {
      for (const p of products) {
        const threshold = p.minStock !== undefined && p.minStock !== null ? p.minStock : 5;
        if (p.quantity <= 0) {
          const id = `notif_stock_out_${p.id}_${todayStr}`;
          list.push({
            id,
            targetUserUid: user?.firebaseUid || "",
            type: "product_out_of_stock",
            category: "estoque",
            title: "Produto Esgotado!",
            body: `O produto "${p.name}" está sem unidades em estoque. Reponha urgentemente.`,
            read: readNotifIds.has(id),
            delivered: true,
            osNotified: true,
            createdAt: todayStr,
            productId: p.id,
            actionTab: "estoque",
          });
        } else if (p.quantity <= threshold) {
          const id = `notif_stock_low_${p.id}_${todayStr}`;
          list.push({
            id,
            targetUserUid: user?.firebaseUid || "",
            type: "product_low_stock",
            category: "estoque",
            title: "Nível de Estoque Baixo",
            body: `Restam apenas ${p.quantity} ${p.unit || "un"}(s) de "${p.name}" (Mínimo: ${threshold}).`,
            read: readNotifIds.has(id),
            delivered: true,
            osNotified: true,
            createdAt: todayStr,
            productId: p.id,
            actionTab: "estoque",
          });
        }
      }
    }

    return list;
  }, [debts, products, user, readNotifIds]);

  // Unified merged list (Firebase system_notifications + Operational items, deduplicated by ID)
  const unifiedNotifications = useMemo(() => {
    const map = new Map<string, SystemNotificationItem>();

    // 1. Operational items first
    operationalItems.forEach((item) => {
      map.set(item.id, item);
    });

    // 2. Firebase official system notifications override/augment
    systemNotifications.forEach((item) => {
      const isRead = item.read === true || readNotifIds.has(item.id);
      map.set(item.id, {
        ...item,
        read: isRead,
      });
    });

    const arr = Array.from(map.values());
    // Sort newest first
    arr.sort((a, b) => {
      const timeA = new Date(a.createdAt).getTime() || 0;
      const timeB = new Date(b.createdAt).getTime() || 0;
      return timeB - timeA;
    });

    return arr;
  }, [operationalItems, systemNotifications, readNotifIds]);

  // Unread count
  const unreadCount = useMemo(() => {
    const unreadSystem = unifiedNotifications.filter((n) => !n.read).length;
    return unreadSystem + smartSummary.unread;
  }, [unifiedNotifications, smartSummary.unread]);

  // --------------------------------------------------------------------------
  // MANDATORY REQUIREMENT 2: AUTOMATIC MARK-AS-VIEWED ON MODAL OPEN
  // When the notifications tab is opened:
  // All notifications that were available in that opening and presented in the list
  // are marked as viewed, and the state is saved to Firebase immediately.
  // Future notifications arriving after this opening remain as new until viewed.
  // --------------------------------------------------------------------------
  const openedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      openedAtRef.current = null;
      return;
    }

    // Wait for the first real snapshot/list before locking this opening. Otherwise
    // an empty initial render would permanently skip notifications loaded async.
    if (openedAtRef.current !== null || unifiedNotifications.length === 0) return;
    const nowTime = Date.now();
    openedAtRef.current = nowTime;

    // Capture IDs of notifications present in this opening that are unread
    const unreadIdsToMark = unifiedNotifications.filter((n) => !n.read).map((n) => n.id);

    if (unreadIdsToMark.length > 0) {
      // Mark as read in Firebase (syncs to server and all other devices)
      markNotificationsAsReadInFirebase(unreadIdsToMark, user?.firebaseUid).catch((err) => {
        console.warn("[NotificationCenterModal] Auto mark-as-read non-fatal issue:", err);
      });
    }

    // Also mark smart alerts as read locally
    if (smartAlerts.length > 0) {
      const unreadSmartIds = smartAlerts.filter((a) => !readNotifIds.has(a.id)).map((a) => a.id);
      if (unreadSmartIds.length > 0) {
        const nextSet = new Set(readNotifIds);
        unreadSmartIds.forEach((id) => nextSet.add(id));
        markNotificationsAsReadInFirebase(unreadSmartIds, user?.firebaseUid).catch(() => {});
      }
    }
  }, [isOpen, unifiedNotifications, user?.firebaseUid, smartAlerts, readNotifIds]);

  // Category counts
  const debtsCount = useMemo(
    () => unifiedNotifications.filter((n) => n.category === "dividas").length,
    [unifiedNotifications],
  );
  const stockCount = useMemo(
    () => unifiedNotifications.filter((n) => n.category === "estoque").length,
    [unifiedNotifications],
  );
  const paymentsCount = useMemo(
    () => unifiedNotifications.filter((n) => n.category === "pagamentos").length,
    [unifiedNotifications],
  );
  const lilasCount = useMemo(
    () => unifiedNotifications.filter((n) => n.category === "lilas").length,
    [unifiedNotifications],
  );
  const comissoesCount = useMemo(
    () =>
      unifiedNotifications.filter((n) => n.category === "comissoes" || n.category === "saques")
        .length,
    [unifiedNotifications],
  );

  // Filtered Notifications
  const filteredNotifications = useMemo(() => {
    if (activeCategory === "nao_lidas") return unifiedNotifications.filter((n) => !n.read);
    if (activeCategory === "dividas")
      return unifiedNotifications.filter((n) => n.category === "dividas");
    if (activeCategory === "estoque")
      return unifiedNotifications.filter((n) => n.category === "estoque");
    if (activeCategory === "pagamentos")
      return unifiedNotifications.filter((n) => n.category === "pagamentos");
    if (activeCategory === "lilas")
      return unifiedNotifications.filter((n) => n.category === "lilas");
    if (activeCategory === "comissoes")
      return unifiedNotifications.filter(
        (n) => n.category === "comissoes" || n.category === "saques",
      );
    return unifiedNotifications;
  }, [unifiedNotifications, activeCategory]);

  const handleMarkAllAsRead = () => {
    const allIds = [...unifiedNotifications.map((n) => n.id), ...smartAlerts.map((a) => a.id)];
    markNotificationsAsReadInFirebase(allIds, user?.firebaseUid);
  };

  const handleMarkSingleAsRead = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    markNotificationsAsReadInFirebase([id], user?.firebaseUid);
  };

  const handleDeleteAllNotifications = async () => {
    if (!user?.firebaseUid || isDeletingNotifications) return;
    const confirmed = window.confirm(
      "Tem a certeza de que deseja eliminar todas as notificações? Esta ação não poderá ser desfeita.",
    );
    if (!confirmed) return;

    setIsDeletingNotifications(true);
    try {
      await deleteUserSystemNotifications(user.firebaseUid);
      setSystemNotifications([]);
    } catch (error) {
      console.warn("[NotificationCenterModal] Failed to delete notifications:", error);
    } finally {
      setIsDeletingNotifications(false);
    }
  };

  const handleNotificationClick = (notif: SystemNotificationItem) => {
    if (!notif.read) {
      markNotificationsAsReadInFirebase([notif.id], user?.firebaseUid);
    }

    if (notif.actionTab) {
      onNavigateTab(notif.actionTab);
      onClose();
      return;
    }

    if (notif.category === "dividas") {
      onNavigateTab("dividas");
      onClose();
    } else if (notif.category === "estoque") {
      onNavigateTab("estoque");
      onClose();
    } else if (notif.category === "lilas") {
      onNavigateTab("lilas");
      onClose();
    } else if (notif.category === "pagamentos") {
      if (isUserAdmin) {
        onNavigateTab("administracao");
      } else {
        onNavigateTab("configuracoes");
      }
      onClose();
    } else if (notif.category === "comissoes" || notif.category === "saques") {
      onNavigateTab("parceiros");
      onClose();
    }
  };

  const handleSmartAlertAction = (
    tab?: "dividas" | "estoque" | "historico" | "vendas" | "configuracoes",
  ) => {
    if (tab) {
      onNavigateTab(tab);
      onClose();
    }
  };

  const handleEnableSystemNotifications = async () => {
    const res = await requestNotificationPermission();
    setPermissionState(res);
    if (res === "granted" && user?.firebaseUid) {
      import("../lib/pushNotifications").then(({ setupPushNotifications }) => {
        setupPushNotifications(user.firebaseUid!);
      });
    }
  };

  if (!isOpen) return null;

  return (
    <PortalModal>
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50"
        >
          <div className="absolute inset-0" onClick={onClose} />

          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 10 }}
            className="relative bg-white w-full max-w-lg rounded-3xl shadow-2xl border border-neutral-100 overflow-hidden z-10 flex flex-col max-h-[90vh]"
          >
            {/* Modal Header */}
            <div className="px-5 py-4 bg-white border-b border-neutral-100 flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 bg-orange-50 text-[#F97316] rounded-2xl relative">
                  <Bell className="w-5 h-5 stroke-[2.5]" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-600 text-white text-[9px] font-black rounded-full flex items-center justify-center border-2 border-white animate-pulse">
                      {unreadCount}
                    </span>
                  )}
                </div>
                <div>
                  <h3 className="text-base font-black text-neutral-800 leading-tight flex items-center gap-1.5">
                    Central de Notificações
                  </h3>
                  <p className="text-[11px] font-bold text-neutral-400 mt-0.5">
                    {unreadCount > 0
                      ? `${unreadCount} notificação(ões) nova(s) • Sincronizado`
                      : "Todas as notificações visualizadas • Firebase em tempo real"}
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-2">
                {systemNotifications.length > 0 && (
                  <button
                    onClick={handleDeleteAllNotifications}
                    disabled={isDeletingNotifications}
                    className="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 disabled:opacity-50 text-red-600 text-[11px] font-bold rounded-xl transition-colors cursor-pointer disabled:cursor-wait"
                    title="Eliminar todas as notificações"
                  >
                    {isDeletingNotifications ? "A eliminar..." : "Eliminar todas"}
                  </button>
                )}
                {unreadCount > 0 && (
                  <button
                    onClick={handleMarkAllAsRead}
                    className="px-2.5 py-1.5 bg-orange-50 hover:bg-orange-100 text-[#F97316] text-[11px] font-bold rounded-xl flex items-center space-x-1 transition-colors cursor-pointer"
                    title="Marcar todas as notificações como lidas"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Marcar lidas</span>
                  </button>
                )}

                <button
                  onClick={onClose}
                  className="p-1.5 text-neutral-400 hover:text-neutral-600 hover:bg-neutral-100 rounded-full transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Category Filter Tabs */}
            <div className="px-4 py-2.5 bg-neutral-50/80 border-b border-neutral-100 flex items-center space-x-1.5 overflow-x-auto shrink-0 no-scrollbar">
              <button
                onClick={() => setActiveCategory("todas")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1.5 ${
                  activeCategory === "todas"
                    ? "bg-[#F97316] text-white shadow-xs"
                    : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200/80"
                }`}
              >
                <span>Todas</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                    activeCategory === "todas"
                      ? "bg-white/20 text-white"
                      : "bg-neutral-100 text-neutral-700"
                  }`}
                >
                  {unifiedNotifications.length + smartSummary.total}
                </span>
              </button>

              <button
                onClick={() => setActiveCategory("nao_lidas")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1.5 ${
                  activeCategory === "nao_lidas"
                    ? "bg-red-600 text-white shadow-xs"
                    : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200/80"
                }`}
              >
                <span>Não lidas</span>
                {unreadCount > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                      activeCategory === "nao_lidas"
                        ? "bg-white/20 text-white"
                        : "bg-red-500 text-white"
                    }`}
                  >
                    {unreadCount}
                  </span>
                )}
              </button>

              <button
                onClick={() => setActiveCategory("alertas_ia")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1.5 ${
                  activeCategory === "alertas_ia"
                    ? "bg-gradient-to-r from-orange-600 to-amber-600 text-white shadow-xs"
                    : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200/80"
                }`}
              >
                <Bot className="w-3.5 h-3.5" />
                <span>Alertas IA</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                    activeCategory === "alertas_ia"
                      ? "bg-white/20 text-white"
                      : "bg-orange-100 text-[#F97316]"
                  }`}
                >
                  {smartSummary.total}
                </span>
              </button>

              {debtsCount > 0 && (
                <button
                  onClick={() => setActiveCategory("dividas")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1.5 ${
                    activeCategory === "dividas"
                      ? "bg-[#F97316] text-white shadow-xs"
                      : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200/80"
                  }`}
                >
                  <span>Dívidas</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                      activeCategory === "dividas"
                        ? "bg-white/20 text-white"
                        : "bg-red-100 text-red-700"
                    }`}
                  >
                    {debtsCount}
                  </span>
                </button>
              )}

              {stockCount > 0 && (
                <button
                  onClick={() => setActiveCategory("estoque")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1.5 ${
                    activeCategory === "estoque"
                      ? "bg-[#F97316] text-white shadow-xs"
                      : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200/80"
                  }`}
                >
                  <span>Estoque</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                      activeCategory === "estoque"
                        ? "bg-white/20 text-white"
                        : "bg-orange-100 text-orange-700"
                    }`}
                  >
                    {stockCount}
                  </span>
                </button>
              )}

              {paymentsCount > 0 && (
                <button
                  onClick={() => setActiveCategory("pagamentos")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1.5 ${
                    activeCategory === "pagamentos"
                      ? "bg-[#F97316] text-white shadow-xs"
                      : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200/80"
                  }`}
                >
                  <span>Pagamentos</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                      activeCategory === "pagamentos"
                        ? "bg-white/20 text-white"
                        : "bg-blue-100 text-blue-700"
                    }`}
                  >
                    {paymentsCount}
                  </span>
                </button>
              )}

              {lilasCount > 0 && (
                <button
                  onClick={() => setActiveCategory("lilas")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1.5 ${
                    activeCategory === "lilas"
                      ? "bg-purple-700 text-white shadow-xs"
                      : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200/80"
                  }`}
                >
                  <span>Lilas</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                      activeCategory === "lilas"
                        ? "bg-white/20 text-white"
                        : "bg-purple-100 text-purple-700"
                    }`}
                  >
                    {lilasCount}
                  </span>
                </button>
              )}

              {comissoesCount > 0 && (
                <button
                  onClick={() => setActiveCategory("comissoes")}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap flex items-center space-x-1.5 ${
                    activeCategory === "comissoes"
                      ? "bg-emerald-700 text-white shadow-xs"
                      : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200/80"
                  }`}
                >
                  <span>Parceiros</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                      activeCategory === "comissoes"
                        ? "bg-white/20 text-white"
                        : "bg-emerald-100 text-emerald-700"
                    }`}
                  >
                    {comissoesCount}
                  </span>
                </button>
              )}
            </div>

            {/* Enable Push Notifications Banner */}
            {permissionState !== "granted" && (
              <div className="bg-amber-50 border-b border-amber-100 px-4 py-2 flex items-center justify-between text-xs">
                <div className="flex items-center space-x-2 text-amber-800">
                  <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
                  <span className="font-medium">Ativar notificações na barra do celular?</span>
                </div>
                <button
                  onClick={handleEnableSystemNotifications}
                  className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-black rounded-lg transition-colors cursor-pointer"
                >
                  Ativar
                </button>
              </div>
            )}

            {/* Notification List */}
            <div className="p-4 overflow-y-auto space-y-3 flex-1 min-h-[250px] max-h-[60vh]">
              {/* SMART ALERTS SECTION */}
              {(activeCategory === "todas" || activeCategory === "alertas_ia") &&
                smartAlerts.length > 0 && (
                  <div className="space-y-2 mb-4 border-b border-neutral-100 pb-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-1.5 text-xs font-black text-neutral-800 uppercase tracking-wider">
                        <Sparkles className="w-3.5 h-3.5 text-[#F97316]" />
                        <span>Alertas Inteligentes da Banca</span>
                      </div>
                      <span className="text-[10px] text-neutral-400 font-bold">
                        {smartAlerts.length} relatório(s)
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {smartAlerts.map((sa) => {
                        const cfg = IMPORTANCE_CONFIG[sa.importance];
                        const isRead = readNotifIds.has(sa.id);

                        return (
                          <div
                            key={sa.id}
                            className={`p-3.5 rounded-2xl border transition-all flex flex-col space-y-2 ${cfg.borderColor} ${
                              isRead ? "opacity-70" : "opacity-100 shadow-2xs"
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span
                                className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${cfg.badgeBg} ${cfg.badgeText}`}
                              >
                                {cfg.label}
                              </span>
                              <div className="flex items-center space-x-2">
                                <span className="text-[10px] text-neutral-400 uppercase font-mono font-bold">
                                  {sa.category}
                                </span>
                                {!isRead && (
                                  <button
                                    onClick={(e) => handleMarkSingleAsRead(sa.id, e)}
                                    title="Marcar como visualizada"
                                    className="p-1 text-neutral-400 hover:text-[#F97316] hover:bg-black/5 rounded-lg transition-colors cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5 text-[#F97316]" />
                                  </button>
                                )}
                              </div>
                            </div>

                            <h5 className="text-xs font-extrabold text-neutral-900 leading-tight">
                              {sa.title}
                            </h5>

                            <p className="text-[11px] text-neutral-600 leading-relaxed font-medium">
                              {sa.explanation}
                            </p>

                            {sa.actionTab && (
                              <button
                                onClick={() => handleSmartAlertAction(sa.actionTab)}
                                className="self-start text-[11px] font-bold text-[#F97316] hover:text-[#ea580c] flex items-center space-x-1 cursor-pointer pt-1"
                              >
                                <span>{sa.actionLabel || "Ver Detalhes"}</span>
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

              {/* UNIFIED REAL NOTIFICATIONS LIST */}
              {activeCategory !== "alertas_ia" &&
              filteredNotifications.length === 0 &&
              smartAlerts.length === 0 ? (
                <div className="text-center py-12 px-4 flex flex-col items-center justify-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <CheckCircle2 className="w-6 h-6 stroke-[2.5]" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-neutral-800">
                      {activeCategory === "nao_lidas"
                        ? "Nenhuma notificação nova"
                        : "Sem notificações registradas"}
                    </h4>
                    <p className="text-xs text-neutral-400 font-medium max-w-xs mt-1">
                      {activeCategory === "nao_lidas"
                        ? "Todas as suas notificações foram visualizadas."
                        : "O histórico de notificações da sua conta está em dia."}
                    </p>
                  </div>
                </div>
              ) : (
                activeCategory !== "alertas_ia" &&
                filteredNotifications.map((notif) => {
                  const isRead = notif.read;
                  const isLilas = notif.category === "lilas";
                  const isReward = notif.category === "comissoes" || notif.category === "saques";
                  const isPayment = notif.category === "pagamentos";
                  const isDebt = notif.category === "dividas";
                  const isStock = notif.category === "estoque";

                  let iconElement = <Bell className="w-4 h-4 stroke-[2.5]" />;
                  let iconBgClass = "bg-orange-100 text-[#F97316]";

                  if (isLilas) {
                    iconElement = <Coins className="w-4 h-4 stroke-[2.5]" />;
                    iconBgClass = "bg-purple-100 text-purple-700";
                  } else if (isReward) {
                    iconElement = <DollarSign className="w-4 h-4 stroke-[2.5]" />;
                    iconBgClass = "bg-emerald-100 text-emerald-700";
                  } else if (isPayment) {
                    iconElement = <CreditCard className="w-4 h-4 stroke-[2.5]" />;
                    iconBgClass = "bg-blue-100 text-blue-700";
                  } else if (isDebt) {
                    iconElement =
                      notif.type === "debt_overdue" ? (
                        <AlertTriangle className="w-4 h-4 stroke-[2.5]" />
                      ) : (
                        <Clock className="w-4 h-4 stroke-[2.5]" />
                      );
                    iconBgClass =
                      notif.type === "debt_overdue"
                        ? "bg-red-100 text-red-700"
                        : "bg-orange-100 text-orange-700";
                  } else if (isStock) {
                    iconElement =
                      notif.type === "product_out_of_stock" ? (
                        <PackageX className="w-4 h-4 stroke-[2.5]" />
                      ) : (
                        <TrendingDown className="w-4 h-4 stroke-[2.5]" />
                      );
                    iconBgClass =
                      notif.type === "product_out_of_stock"
                        ? "bg-red-100 text-red-700"
                        : "bg-amber-100 text-amber-700";
                  } else if (notif.type === "new_user") {
                    iconElement = <UserCheck className="w-4 h-4 stroke-[2.5]" />;
                    iconBgClass = "bg-indigo-100 text-indigo-700";
                  } else if (notif.type?.includes("reject")) {
                    iconElement = <ShieldAlert className="w-4 h-4 stroke-[2.5]" />;
                    iconBgClass = "bg-red-100 text-red-700";
                  }

                  const formattedDate = notif.createdAt
                    ? safeFormatDate(new Date(notif.createdAt), "pt-PT") ||
                      new Date(notif.createdAt).toLocaleDateString()
                    : "";

                  return (
                    <div
                      key={notif.id}
                      onClick={() => handleNotificationClick(notif)}
                      className={`p-3.5 rounded-2xl border transition-all flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 cursor-pointer ${
                        isRead
                          ? "bg-neutral-50/70 border-neutral-200/60 opacity-80 hover:opacity-100"
                          : "bg-white border-orange-200 text-neutral-900 shadow-xs ring-1 ring-orange-200/60"
                      }`}
                    >
                      <div className="flex items-start space-x-3 flex-1 min-w-0">
                        {/* Status Icon */}
                        <div
                          className={`p-2.5 rounded-xl shrink-0 mt-0.5 relative ${isRead ? "bg-neutral-100 text-neutral-500" : iconBgClass}`}
                        >
                          {iconElement}
                          {!isRead && (
                            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-red-600 rounded-full border-2 border-white animate-pulse" />
                          )}
                        </div>

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center space-x-2 flex-wrap">
                            <span
                              className={`text-xs font-black tracking-tight ${isRead ? "text-neutral-700" : "text-neutral-900"}`}
                            >
                              {notif.title}
                            </span>

                            {!isRead ? (
                              <span className="text-[9px] font-black uppercase px-1.5 py-0.2 rounded-md bg-red-600 text-white">
                                Nova
                              </span>
                            ) : (
                              <span className="text-[9px] font-bold uppercase px-1.5 py-0.2 rounded-md bg-neutral-200 text-neutral-600">
                                Visualizada
                              </span>
                            )}

                            {formattedDate && (
                              <span className="text-[9px] font-bold text-neutral-400">
                                {formattedDate}
                              </span>
                            )}
                          </div>

                          <p className="text-[11px] font-medium text-neutral-600 leading-snug">
                            {notif.body}
                          </p>
                        </div>
                      </div>

                      {/* Action Buttons */}
                      <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end pt-2 sm:pt-0 border-t sm:border-t-0 border-black/5">
                        {!isRead && (
                          <button
                            onClick={(e) => handleMarkSingleAsRead(notif.id, e)}
                            title="Marcar como visualizada"
                            className="p-1.5 text-neutral-400 hover:text-[#F97316] hover:bg-black/5 rounded-lg transition-colors cursor-pointer"
                          >
                            <Eye className="w-4 h-4 text-[#F97316]" />
                          </button>
                        )}

                        {notif.userPhone && (
                          <a
                            href={`tel:${notif.userPhone.replace(/\s+/g, "")}`}
                            onClick={(e) => e.stopPropagation()}
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black tracking-wider uppercase flex items-center space-x-1 shadow-xs transition-colors cursor-pointer"
                            title={`Ligar (${notif.userPhone})`}
                          >
                            <Phone className="w-3.5 h-3.5 stroke-[2.5]" />
                            <span>Ligar</span>
                          </a>
                        )}

                        {notif.category === "dividas" ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleNotificationClick(notif);
                            }}
                            className="px-3 py-1.5 bg-white hover:bg-neutral-100 text-neutral-800 border border-neutral-200/90 rounded-xl text-xs font-bold flex items-center space-x-1 shadow-2xs transition-colors cursor-pointer"
                          >
                            <span>Ver Dívida</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : notif.category === "estoque" ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleNotificationClick(notif);
                            }}
                            className="px-3 py-1.5 bg-white hover:bg-neutral-100 text-neutral-800 border border-neutral-200/90 rounded-xl text-xs font-bold flex items-center space-x-1 shadow-2xs transition-colors cursor-pointer"
                          >
                            <span>Repor Estoque</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : notif.category === "lilas" ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleNotificationClick(notif);
                            }}
                            className="px-3 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200/90 rounded-xl text-xs font-bold flex items-center space-x-1 transition-colors cursor-pointer"
                          >
                            <span>Ver Lilas</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleNotificationClick(notif);
                            }}
                            className="px-3 py-1.5 bg-white hover:bg-neutral-100 text-neutral-800 border border-neutral-200/90 rounded-xl text-xs font-bold flex items-center space-x-1 shadow-2xs transition-colors cursor-pointer"
                          >
                            <span>Detalhes</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-3.5 bg-neutral-50 border-t border-neutral-100 flex items-center justify-between text-xs text-neutral-500 font-medium shrink-0">
              <span className="font-bold">
                {unreadCount > 0
                  ? `${unreadCount} não visualizada(s) de ${unifiedNotifications.length + smartSummary.total}`
                  : `${unifiedNotifications.length + smartSummary.total} notificações registradas`}
              </span>
              <button
                onClick={onClose}
                className="px-4 py-1.5 bg-neutral-200/80 hover:bg-neutral-300/80 text-neutral-700 rounded-xl font-bold cursor-pointer transition-colors"
              >
                Fechar
              </button>
            </div>
          </motion.div>
        </motion.div>
      </AnimatePresence>
    </PortalModal>
  );
}
