import RejectionWhatsAppButton from "./components/RejectionWhatsAppButton";
import { useState, useEffect, useRef, useMemo } from "react";
import { LogOut, Search, Sparkles, Bell, Loader2, AlertTriangle } from "lucide-react";
import { getCancellationNotice } from "./services/accessControl";
import PartnerProgramTab from "./components/PartnerProgramTab";
import AdminPartnerProgramTab from "./components/AdminPartnerProgramTab";
import { motion, AnimatePresence } from "motion/react";
import SalesLanding from "./components/SalesLanding";
import Login from "./components/Login";
import DesktopLeftNav from "./components/DesktopLeftNav";
import DesktopRightNav from "./components/DesktopRightNav";
import MobileTopNav from "./components/MobileTopNav";
import MobileBottomShortcuts from "./components/MobileBottomShortcuts";
import DashboardTab from "./components/DashboardTab";
import StockTab from "./components/StockTab";
import DebtsTab from "./components/DebtsTab";
import HistoryTab from "./components/HistoryTab";
import NewSaleModal from "./components/NewSaleModal";
import Logo from "./components/Logo";
import ProfileTab from "./components/ProfileTab";
import InstallPrompt, { useInstallApp } from "./components/InstallPrompt";
import UpdatePrompt from "./components/UpdatePrompt";
import { AndroidDownloadModal } from "./components/AndroidDownloadModal";
import AdminTab from "./components/AdminTab";
import { AdminLilasManagement } from "./components/AdminLilasManagement";
import { LilasBalanceCard } from "./components/LilasBalanceCard";
import BlockedScreen from "./components/BlockedScreen";
import CheckoutScreen from "./components/CheckoutScreen";
import DemoCountrySelector from "./components/DemoCountrySelector";
import GlobalSearchModal from "./components/GlobalSearchModal";
import PortalModal from "./components/PortalModal";
import NotificationCenterModal from "./components/NotificationCenterModal";
import PrintModal from "./components/PrintModal";
import BancaInvitationBanner from "./components/BancaInvitationBanner";
import BancaSwitcher from "./components/BancaSwitcher";
import { PendingReviewBanner } from "./components/PendingReviewBanner";
import { temporaryAccess } from "./lib/manualPayment";
import { ActiveBancaProvider, useActiveBancaController } from "./hooks/useActiveBanca";
import { forceUnlockScroll } from "./lib/scrollLock";
import { resolveAppTabAction } from "./lib/appNavigation";
import SupportModule from "./components/SupportModule";
import PresentationVideoModal from "./components/PresentationVideoModal";
import {
  subscribeToUserSupportMessages,
  subscribeToAllSupportMessages,
} from "./services/supportService";

import {
  getReadNotificationIds,
  checkAndTriggerSystemNotifications,
  checkAndReleasePendingCommissions,
  subscribeToSystemNotifications,
  SystemNotificationItem,
} from "./services/systemNotificationService";
import { isAdmin } from "./services/subscriptionService";
import { getSubscriptionDetails } from "./services/subscriptionUtils";
import { validateAccountOperation } from "./services/accessControl";
import { executeSyncCycle } from "./services/syncEngine";
import { mergeUserDataSafely } from "./services/profileService";
import {
  resolveEffectiveUserAppearance,
  applyAppearanceToDOM,
  persistAppearanceLocallyForUser,
} from "./services/appearanceService";
import { logSyncInstrumentation, updateSyncState } from "./services/syncState";
import SyncStatusBadge from "./components/SyncStatusBadge";
import {
  startLiveSync,
  auth,
  forceLogoutAndClear,
  triggerCloudSync,
  getCanonicalUid,
  ensureFirebaseAuth,
  updateUserPresence,
  pullDataFromCloud,
  pullDataFromCloudIncrementally,
  isOfflineError,
} from "./firebase";
import { db as dexieDb, useLiveQuery, isolateLocalDataForPhone } from "./db/db";
import { safeLocalStorage } from "./lib/safeStorage";
import { getPhoneVariations } from "./lib/pinUtils";
import { safeParseDate, safeToISOString } from "./lib/dateUtils";

// 6 Modern gradient presets for avatar colors
export const AVATAR_PRESETS = [
  { id: 1, bg: "from-orange-500 to-amber-500", text: "text-white" },
  { id: 2, bg: "from-emerald-500 to-teal-500", text: "text-white" },
  { id: 3, bg: "from-blue-500 to-indigo-500", text: "text-white" },
  { id: 4, bg: "from-purple-500 to-fuchsia-500", text: "text-white" },
  { id: 5, bg: "from-rose-500 to-pink-500", text: "text-white" },
  { id: 6, bg: "from-neutral-700 to-neutral-900", text: "text-white" },
];

function getHeaderTabTitle(tab: string): string {
  switch (tab) {
    case "painel":
      return "PAINEL FINANCEIRO";
    case "estoque":
      return "ESTOQUE DE PRODUTOS";
    case "dividas":
      return "CONTROLO DE DÍVIDAS";
    case "historico":
      return "EXTRATO E HISTÓRICO";
    case "documentos":
      return "DOCUMENTOS E RELATÓRIOS";
    case "configuracoes":
      return "CONFIGURAÇÕES DO SISTEMA";
    case "parceiros":
      return "PROGRAMA DE PARCERIA";
    case "perfil":
      return "MEU PERFIL";
    case "suporte":
      return "SUPORTE E AJUDA";
    case "lilas":
      return "ADMINISTRAÇÃO DE LILAS";
    default:
      return "PAINEL FINANCEIRO";
  }
}

export default function App() {
  const installation = useInstallApp();
  const isDemoRoute =
    typeof window !== "undefined" &&
    (window.location.pathname === "/demo" ||
      window.location.pathname.endsWith("/demo") ||
      window.location.hash === "#/demo" ||
      window.location.hash.includes("demo") ||
      window.location.search.includes("demo"));

  const { embedCountry, isEmbedMode } = useMemo(() => {
    if (typeof window === "undefined") return { embedCountry: null, isEmbedMode: false };
    try {
      const search = new URLSearchParams(window.location.search);
      const hash = new URLSearchParams(window.location.hash.split("?")[1] || "");
      const rawCountry = (search.get("country") || hash.get("country") || "").toUpperCase();
      const country = rawCountry === "BR" ? "BR" : rawCountry === "MZ" ? "MZ" : null;
      const isEmbed = search.get("embed") === "1" || hash.get("embed") === "1";
      return { embedCountry: country, isEmbedMode: isEmbed };
    } catch {
      return { embedCountry: null, isEmbedMode: false };
    }
  }, []);

  const [user, setUser] = useState<any>(() => {
    try {
      const saved = safeLocalStorage.getItem("minha_banca_user");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.phone) {
          const prefs = resolveEffectiveUserAppearance(parsed);
          applyAppearanceToDOM(prefs.primaryColor, prefs.theme);
          return {
            ...parsed,
            primaryColor: prefs.primaryColor,
            theme: prefs.theme,
            preferencesUpdatedAt: prefs.preferencesUpdatedAt,
          };
        }
      }
    } catch (e) {
      console.warn("Failed to parse initial offline user session:", e);
    }
    applyAppearanceToDOM("cinza", "light");
    return null;
  });

  // Keep DOM appearance in sync with active authenticated user
  useEffect(() => {
    if (!user) {
      applyAppearanceToDOM("cinza", "light");
      return;
    }
    const prefs = resolveEffectiveUserAppearance(user);
    applyAppearanceToDOM(prefs.primaryColor, prefs.theme);
  }, [user?.firebaseUid, user?.phone, user?.primaryColor, user?.theme, user?.preferencesUpdatedAt]);

  const [isDemoExited, setIsDemoExited] = useState(false);
  const [authMode, setAuthMode] = useState<null | "login" | "register">(null);
  useEffect(() => {
    if (isDemoRoute) {
      setIsDemoExited(false);
    }
  }, [isDemoRoute]);

  // Auto-setup demo database when accessed directly via embed or country param
  useEffect(() => {
    if (isDemoRoute && embedCountry) {
      let active = true;
      import("./lib/demoData")
        .then(({ setupDemoDatabase }) => setupDemoDatabase(embedCountry as "BR" | "MZ", isEmbedMode))
        .then((demoUser) => {
          if (active && demoUser) {
            setUser(demoUser);
            setLoading(false);
          }
        })
        .catch((err) => {
          console.error("Failed to auto-setup demo database for embed:", err);
        });
      return () => {
        active = false;
      };
    }
  }, [isDemoRoute, embedCountry, isEmbedMode]);

  const isDemoMode = Boolean(
    !isDemoExited && (user?.firebaseUid?.startsWith("demo-uid-") || isDemoRoute),
  );
  const activeBancaState = useActiveBancaController(user);
  const {
    activeBanca,
    isOwner,
    currentMembership,
    filterByBanca,
    isBancaSubscribed,
    memberBancas,
    switchBanca,
  } = activeBancaState;
  const activeBancaLogo =
    activeBanca.logoUrl ||
    currentMembership?.bancaLogoUrl ||
    (isOwner ? user?.avatarPhoto : undefined);
  const [firebaseUser, setFirebaseUser] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<string>("painel");
  const [isNewSaleOpen, setIsNewSaleOpen] = useState(false);

  const handleOpenNewSale = async () => {
    try {
      const currentSalesCount = await dexieDb.sales
        .where("bancaId")
        .equals(activeBanca.id)
        .filter((s) => !s.deleted)
        .count();
      const validation = validateAccountOperation(
        user,
        "create_sale",
        currentSalesCount,
        isOwner,
        activeBanca.ownerHasActivePlan,
        activeBanca.ownerCancellationReason || activeBanca.lastCancellationReason,
      );
      if (!validation.allowed) {
        alert(validation.message);
        if (isOwner) setViewingPlans(true);
        return;
      }
    } catch (e) {
      console.warn("Pre-validation sales check error:", e);
    }
    setIsNewSaleOpen(true);
  };

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isNotificationModalOpen, setIsNotificationModalOpen] = useState(false);
  const [isSupportOpen, setIsSupportOpen] = useState(false);
  const [supportUnreadCount, setSupportUnreadCount] = useState(0);

  // Video Presentation Modal State & Auto-trigger on initial entry
  const [showPresentationVideoModal, setShowPresentationVideoModal] = useState<boolean>(false);
  const [hasAutoOpenedVideoModal, setHasAutoOpenedVideoModal] = useState<boolean>(false);

  // Android Official App Download Modal (Manual trigger from settings/profile only)
  const [showAndroidDownloadModal, setShowAndroidDownloadModal] = useState<boolean>(false);
  const [isPostRegistrationDownload, setIsPostRegistrationDownload] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      // Clean up legacy flag if present
      safeLocalStorage.removeItem("minha_banca_just_registered");

      // Listen for manual event from Settings / Profile
      const handleOpenAndroidDownload = () => {
        setIsPostRegistrationDownload(false);
        setShowAndroidDownloadModal(true);
      };
      window.addEventListener("open-android-download-modal", handleOpenAndroidDownload);
      return () => {
        window.removeEventListener("open-android-download-modal", handleOpenAndroidDownload);
      };
    }
  }, [user?.firebaseUid]);

  useEffect(() => {
    if (!user || hasAutoOpenedVideoModal || isEmbedMode) return;
    const isWatched = Boolean(user.videoPresentationState?.watched);
    if (!isWatched) {
      setShowPresentationVideoModal(true);
      setHasAutoOpenedVideoModal(true);
    }
  }, [
    user?.phone,
    user?.firebaseUid,
    user?.videoPresentationState?.watched,
    hasAutoOpenedVideoModal,
    isEmbedMode,
  ]);

  // Capture referral code from URL search parameters on app mount
  useEffect(() => {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.split("?")[1] || "");
      const getParam = (p: URLSearchParams) =>
        p.get("ref") ||
        p.get("convite") ||
        p.get("invite") ||
        p.get("partner") ||
        p.get("parceiro") ||
        p.get("codigo") ||
        p.get("code") ||
        p.get("p") ||
        p.get("c");

      const refCode = getParam(searchParams) || getParam(hashParams);

      if (refCode && refCode.trim().length >= 4) {
        const cleanRef = refCode.trim().toUpperCase();
        safeLocalStorage.setItem("minha_banca_ref_code", cleanRef);
      }
    } catch (e) {
      console.warn("Error reading URL search params for partner code in App:", e);
    }
  }, []);

  useEffect(() => {
    if (!user?.firebaseUid) return;
    let unsub: (() => void) | null = null;
    if (isAdmin(user)) {
      unsub = subscribeToAllSupportMessages((allMsgs) => {
        const count = allMsgs.filter((m) => m.senderRole === "user" && !m.readByAdmin).length;
        setSupportUnreadCount(count);
      });
    } else {
      unsub = subscribeToUserSupportMessages(user.firebaseUid, (userMsgs) => {
        const count = userMsgs.filter((m) => m.senderRole === "admin" && !m.readByUser).length;
        setSupportUnreadCount(count);
      });
    }
    return () => {
      if (unsub) unsub();
    };
  }, [user?.firebaseUid]);

  // --------------------------------------------------------------------------
  // Realtime Synchronized System Notifications & Commission Engine
  // --------------------------------------------------------------------------
  const [liveNotifications, setLiveNotifications] = useState<SystemNotificationItem[]>([]);

  useEffect(() => {
    if (!user?.firebaseUid) return;
    const isUserAdmin = isAdmin(user);
    const unsub = subscribeToSystemNotifications(user.firebaseUid, isUserAdmin, (items) => {
      setLiveNotifications(items);
    });

    // Check & release commissions past 24h waiting period immediately on mount and every 60s
    checkAndReleasePendingCommissions();
    const interval = setInterval(() => {
      checkAndReleasePendingCommissions();
    }, 60000);

    return () => {
      unsub();
      clearInterval(interval);
    };
  }, [user?.firebaseUid]);

  const [readNotifIds, setReadNotifIds] = useState<Set<string>>(() =>
    getReadNotificationIds(user?.firebaseUid),
  );

  useEffect(() => {
    const handleStorageChange = () => {
      setReadNotifIds(getReadNotificationIds(user?.firebaseUid));
    };
    window.addEventListener("storage", handleStorageChange);
    window.addEventListener("focus", handleStorageChange);
    window.addEventListener("minha_banca_notifications_read_updated", handleStorageChange);
    return () => {
      window.removeEventListener("storage", handleStorageChange);
      window.removeEventListener("focus", handleStorageChange);
      window.removeEventListener("minha_banca_notifications_read_updated", handleStorageChange);
    };
  }, [user?.firebaseUid]);

  const dexieUser = useLiveQuery(() => dexieDb.users.toArray(), [], []);

  useEffect(() => {
    const currentUserDoc =
      dexieUser?.find((u) => u.firebaseUid === user?.firebaseUid) || dexieUser?.[0];
    if (currentUserDoc && currentUserDoc.readNotifications) {
      const dbReadNotifs = currentUserDoc.readNotifications;
      const dbSet = new Set(dbReadNotifs);

      let changed = false;
      if (dbSet.size !== readNotifIds.size) {
        changed = true;
      } else {
        for (const id of dbSet) {
          if (!readNotifIds.has(id)) {
            changed = true;
            break;
          }
        }
      }

      if (changed) {
        setReadNotifIds(dbSet);
        try {
          safeLocalStorage.setItem(
            `minha_banca_read_notifications_v2_${user?.firebaseUid || "v2"}`,
            JSON.stringify(dbReadNotifs),
          );
        } catch (e) {}
      }
    }
  }, [dexieUser, readNotifIds, user?.firebaseUid]);

  const rawDebtsForNotif = useLiveQuery(
    () => dexieDb.debts.filter((d) => !(d as any).deleted && d.status === "pending").toArray(),
    [],
    [],
  );
  const rawProductsForNotif = useLiveQuery(
    () => dexieDb.products.filter((p) => !(p as any).deleted).toArray(),
    [],
    [],
  );

  const debtsForNotif = useMemo(
    () => (rawDebtsForNotif ? filterByBanca(rawDebtsForNotif) : []),
    [rawDebtsForNotif, filterByBanca],
  );
  const productsForNotif = useMemo(
    () => (rawProductsForNotif ? filterByBanca(rawProductsForNotif) : []),
    [rawProductsForNotif, filterByBanca],
  );

  useEffect(() => {
    if (debtsForNotif.length > 0 || productsForNotif.length > 0) {
      checkAndTriggerSystemNotifications(debtsForNotif, productsForNotif, user);
    }
  }, [debtsForNotif, productsForNotif, user]);

  // Synchronized unread badge count from Firebase Real-time + Live state
  const notificationBadgeCount = useMemo(() => {
    // 1. Count unread items from real-time Firebase system notifications
    const unreadSystemCount = liveNotifications.filter(
      (n) => !n.read && !readNotifIds.has(n.id),
    ).length;

    // 2. Count unread operational items not yet synced to Firebase
    let unreadLocalCount = 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = safeToISOString(today).slice(0, 10);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    if (debtsForNotif) {
      for (const d of debtsForNotif) {
        if (!d.dueDate) continue;
        const remaining = Math.max(0, d.totalAmount - d.amountPaid);
        if (remaining <= 0) continue;
        const dDate = safeParseDate(d.dueDate);
        if (!dDate) continue;
        dDate.setHours(0, 0, 0, 0);

        let notifId = "";
        if (dDate < today) notifId = `notif_debt_overdue_${d.id}_${todayStr}`;
        else if (dDate.getTime() === today.getTime())
          notifId = `notif_debt_today_${d.id}_${todayStr}`;
        else if (dDate.getTime() === tomorrow.getTime())
          notifId = `notif_debt_tomorrow_${d.id}_${todayStr}`;

        // Only count if not already in system notifications and not read
        if (
          notifId &&
          !readNotifIds.has(notifId) &&
          !liveNotifications.some((n) => n.id === notifId)
        ) {
          unreadLocalCount++;
        }
      }
    }

    if (productsForNotif) {
      for (const p of productsForNotif) {
        const threshold = p.minStock !== undefined && p.minStock !== null ? p.minStock : 5;
        let notifId = "";
        if (p.quantity <= 0) notifId = `notif_stock_out_${p.id}_${p.quantity}`;
        else if (p.quantity <= threshold) notifId = `notif_stock_low_${p.id}_${p.quantity}`;

        if (
          notifId &&
          !readNotifIds.has(notifId) &&
          !liveNotifications.some((n) => n.id === notifId)
        ) {
          unreadLocalCount++;
        }
      }
    }

    return unreadSystemCount + unreadLocalCount;
  }, [liveNotifications, debtsForNotif, productsForNotif, readNotifIds]);

  const [loading, setLoading] = useState(() => {
    try {
      const saved = safeLocalStorage.getItem("minha_banca_user");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.phone) {
          return false; // Skip the loading screen entirely if an offline session exists
        }
      }
    } catch (e) {}
    return true;
  });
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [viewingPlans, setViewingPlans] = useState(false);
  const [isLoginTransition, setIsLoginTransition] = useState(false);

  // Use a simpler approach: a ref to track if we are in the middle of a manual login
  const manualLoginInProgress = useRef(false);

  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  // Global modal scroll lock

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOnline = () => {
      console.log(
        "App detected internet connection is back online! Triggering background sync and re-establishing live sync...",
      );
      setIsOnline(true);
    };
    const handleOffline = () => {
      console.log("App detected internet connection is offline.");
      setIsOnline(false);
    };
    const handleFocus = () => {
      console.log("App window focus detected. Triggering immediate cloud sync...");
      window.dispatchEvent(new CustomEvent("trigger-cloud-sync-immediate"));
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("focus", handleFocus);

    const handleLilasBalanceUpdated = (e: any) => {
      if (typeof e.detail?.newBalance === "number") {
        setUser((prevUser: any) => {
          if (!prevUser) return prevUser;
          const updated = { ...prevUser, lilasBalance: e.detail.newBalance };
          try {
            safeLocalStorage.setItem("minha_banca_user", JSON.stringify(updated));
          } catch (_) {}
          return updated;
        });
      }
    };
    window.addEventListener("lilas-balance-updated", handleLilasBalanceUpdated as any);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("lilas-balance-updated", handleLilasBalanceUpdated as any);
    };
  }, []);

  // Global processing indicator toast state
  const [processing, setProcessing] = useState<{
    isOpen: boolean;
    message: string;
    type: "success" | "error" | "warning" | "info";
  }>({
    isOpen: false,
    message: "",
    type: "info",
  });

  // Start live sync when user logs in and Firebase Auth is ready
  useEffect(() => {
    let active = true;
    let unsubPromise: Promise<(() => void) | void> | null = null;
    let retryTimeout: NodeJS.Timeout | null = null;

    async function setupSync() {
      logSyncInstrumentation("[SYNC_BOOT]", { rawUid: user?.firebaseUid, phone: user?.phone });
      if (!user || !user.firebaseUid || user.firebaseUid.startsWith("demo-uid-")) {
        updateSyncState({ status: "waiting_auth" });
        return;
      }
      if (!isOnline) {
        updateSyncState({ status: "offline" });
        return;
      }

      // 1. Ensure valid Firebase Auth session exists BEFORE creating listeners
      let currentFirebaseUser = auth.currentUser || firebaseUser;
      if (!currentFirebaseUser) {
        try {
          await ensureFirebaseAuth();
          currentFirebaseUser = auth.currentUser;
        } catch (err) {
          console.warn("[SyncSetup] ensureFirebaseAuth waiting for auth initialization:", err);
        }
      }

      if (!active) return;
      if (!currentFirebaseUser) {
        console.warn("[SyncSetup] Postponing live sync until Firebase Auth session is active.");
        updateSyncState({ status: "waiting_auth" });
        if (retryTimeout) clearTimeout(retryTimeout);
        retryTimeout = setTimeout(() => {
          if (active) setupSync();
        }, 3000);
        return;
      }

      logSyncInstrumentation("[SYNC_AUTH_READY]", { authUid: currentFirebaseUser.uid });

      // 2. Resolve canonicalUid and heal user if needed
      const targetLiveSyncUid = await getCanonicalUid(user.firebaseUid, user.phone);
      if (!active || !targetLiveSyncUid) return;

      logSyncInstrumentation("[SYNC_UID_READY]", { targetUid: targetLiveSyncUid });
      logSyncInstrumentation("[SYNC_BUSINESS_READY]", { bancaId: `banca_${targetLiveSyncUid}` });

      if (user.firebaseUid !== targetLiveSyncUid) {
        console.log(
          `[Identity] Healing user.firebaseUid from ${user.firebaseUid} to canonical ${targetLiveSyncUid}`,
        );
        user.firebaseUid = targetLiveSyncUid;
        handleUserUpdate({ ...user, firebaseUid: targetLiveSyncUid });
      }

      logSyncInstrumentation("[SYNC_ENGINE_START]", { targetUid: targetLiveSyncUid });

      // 3. Trigger background push notifications registration
      import("./lib/pushNotifications")
        .then(({ setupPushNotifications }) => {
          if (active) {
            setupPushNotifications(targetLiveSyncUid).catch((err) => {
              console.warn("Background push registration failed:", err);
            });
          }
        })
        .catch((err) => {
          console.warn("Push notification dynamic import failed:", err);
        });

      // 4. Start real-time snapshot listeners with controlled retry on permission error
      unsubPromise = startLiveSync(
        targetLiveSyncUid,
        (updatedUser) => {
          if (active && !manualLoginInProgress.current) {
            handleUserUpdate(updatedUser);
          }
        },
        async (permErr) => {
          console.warn(
            "[LiveSync] Permission error received from snapshot. Initiating controlled recovery:",
            permErr,
          );
          if (active) {
            try {
              await ensureFirebaseAuth();
              if (active && auth.currentUser) {
                if (retryTimeout) clearTimeout(retryTimeout);
                retryTimeout = setTimeout(() => {
                  if (active) setupSync();
                }, 1000);
              }
            } catch (e) {}
          }
        },
      );

      // 5. Perform incremental pull on setup
      pullDataFromCloudIncrementally(targetLiveSyncUid).catch((pullErr) => {
        if (!isOfflineError(pullErr)) {
          console.warn("Incremental pull on sync setup failed:", pullErr);
        }
      });
    }

    setupSync();

    return () => {
      active = false;
      if (retryTimeout) clearTimeout(retryTimeout);
      if (unsubPromise) {
        unsubPromise
          .then((fn) => {
            if (typeof fn === "function") fn();
          })
          .catch(() => {});
      }
    };
  }, [user?.firebaseUid, firebaseUser?.uid, isOnline]);

  // Automatic Background Sync Engine (Push Outbox & Pull Delta every 15s when online)
  useEffect(() => {
    if (!user?.firebaseUid || user.firebaseUid.startsWith("demo-uid-")) return;
    let active = true;

    let isSyncing = false;
    let hasQueuedSync = false;
    let queuedPushOnly = true;

    const runAutoSync = async (pushOnly = false) => {
      if (!active || !isOnline) return;
      if (isSyncing) {
        hasQueuedSync = true;
        if (!pushOnly) queuedPushOnly = false;
        return;
      }
      isSyncing = true;
      let nextPushOnly = pushOnly;
      try {
        do {
          hasQueuedSync = false;
          queuedPushOnly = true;
          await executeSyncCycle(false, { pushOnly: nextPushOnly });
          nextPushOnly = queuedPushOnly;
        } while (hasQueuedSync && active && isOnline);
      } catch (err) {
        if (!isOfflineError(err)) {
          console.warn("[AutoSync] Background sync cycle failed:", err);
        }
      } finally {
        isSyncing = false;
      }
    };

    runAutoSync(false);
    // Realtime listeners and local writes sync immediately; this is only a lightweight safety net.
    const syncInterval = setInterval(() => runAutoSync(false), 60000);

    // Listen for manual sync triggers from UI
    const handleTrigger = () => {
      runAutoSync(false);
    };
    const handlePushOnlyTrigger = () => {
      runAutoSync(true);
    };
    window.addEventListener("trigger-cloud-sync", handleTrigger);
    window.addEventListener("trigger-cloud-sync-immediate", handleTrigger);
    window.addEventListener("trigger-cloud-push-only", handlePushOnlyTrigger);

    const handleOnline = () => {
      runAutoSync(false);
    };

    window.addEventListener("online", handleOnline);

    return () => {
      active = false;
      clearInterval(syncInterval);
      window.removeEventListener("trigger-cloud-sync", handleTrigger);
      window.removeEventListener("trigger-cloud-sync-immediate", handleTrigger);
      window.removeEventListener("trigger-cloud-push-only", handlePushOnlyTrigger);
      window.removeEventListener("online", handleOnline);
    };
  }, [user?.firebaseUid, isOnline]);

  // Real-time Presence & Heartbeat tracking
  useEffect(() => {
    if (!user?.firebaseUid || user.firebaseUid.startsWith("demo-uid-") || !firebaseUser) return;

    let active = true;

    // 1. Mark as online immediately
    if (isOnline) {
      updateUserPresence(user.firebaseUid, true);
    }

    // 2. Set up a heartbeat interval every 3 minutes (180,000 ms)
    const intervalId = setInterval(() => {
      if (active && isOnline) {
        updateUserPresence(user.firebaseUid, true);
      }
    }, 180000);

    // 3. Handle visibility change (closing / minimizing / leaving the app)
    const handleVisibilityChange = () => {
      if (!user?.firebaseUid) return;
      if (document.visibilityState === "hidden") {
        // Closed/hidden: set offline
        updateUserPresence(user.firebaseUid, false);
      } else if (document.visibilityState === "visible" && isOnline) {
        // Back: set online
        updateUserPresence(user.firebaseUid, true);
        window.dispatchEvent(new CustomEvent("trigger-cloud-sync-immediate"));
      }
    };

    // 4. Handle window close / unload
    const handleBeforeUnload = () => {
      if (user?.firebaseUid) {
        updateUserPresence(user.firebaseUid, false);
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      active = false;
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("beforeunload", handleBeforeUnload);

      // Attempt to mark as offline when logging out or unmounting
      updateUserPresence(user.firebaseUid, false);
    };
  }, [user?.firebaseUid, firebaseUser?.uid, isOnline]);

  useEffect(() => {
    let active = true;
    let authCleanup: (() => void) | null = null;

    async function restoreSession() {
      const { migrateLocalCredentials } = await import("./db/db");
      await migrateLocalCredentials().catch((error) => console.warn("Credential migration will retry", error));
      // Local restoration is independent of auth refresh, DNS and cloud reads.
      if (safeLocalStorage.getItem("force_logged_out") !== "true" && !isDemoRoute) {
        try {
          const saved = JSON.parse(safeLocalStorage.getItem("minha_banca_user") || "null");
          if (saved?.phone && saved?.firebaseUid) {
            const { protectLocalUser } = await import("./lib/localPin");
            const existing = await dexieDb.users.where("phone").equals(saved.phone).first();
            const restored = await protectLocalUser(existing || saved, existing);
            if (existing?.id) await dexieDb.users.put(restored);
            safeLocalStorage.setItem("minha_banca_user", JSON.stringify(restored));
            if (active) { setUser(restored); setLoading(false); }
          }
        } catch (error) { console.warn("Local session restore failed", error); }
      }
      if (!active) return;

      authCleanup = auth.onAuthStateChanged(async (firebaseUser) => {
        if (!active) return;

        // If we are currently handling a manual login, let that process finish its own sync
        if (manualLoginInProgress.current) {
          console.log("Skipping auto-restoration during manual login flow...");
          setFirebaseUser(firebaseUser);
          return;
        }

        setFirebaseUser(firebaseUser);

        if (safeLocalStorage.getItem("force_logged_out") === "true") {
          console.log("Detected force_logged_out flag. Ignoring stale Firebase Auth session.");
          setUser(null);
          if (active) setLoading(false);
          return;
        }

        // 1. FAST-PATH FOR DEMO MODE / DEMO ROUTE
        const savedUserStr = safeLocalStorage.getItem("minha_banca_user");
        if (savedUserStr) {
          try {
            const parsed = JSON.parse(savedUserStr);
            if (parsed && parsed.firebaseUid && parsed.firebaseUid.startsWith("demo-uid-")) {
              console.log(
                "[RestoreSession] Saved session is a demo user. Restoring demo user instantly:",
                parsed.firebaseUid,
              );
              setUser(parsed);
              if (active) setLoading(false);
              return;
            }
          } catch (e) {}
        }

        // If on demo route and no active demo session, show country selector immediately (never block on cloud calls)
        if (isDemoRoute) {
          console.log(
            "[RestoreSession] On demo route with no active demo session. Showing DemoCountrySelector immediately.",
          );
          setUser(null);
          if (active) setLoading(false);
          return;
        }

        if (firebaseUser) {
          const uid = firebaseUser.uid;
          let phoneHint: string | undefined = undefined;
          const saved = safeLocalStorage.getItem("minha_banca_user");
          if (saved) {
            try {
              const local = JSON.parse(saved);
              const authPhone = firebaseUser.email?.split("@")[0] || firebaseUser.phoneNumber || "";
              const samePhone = getPhoneVariations(local.phone || "").some((phone) => getPhoneVariations(authPhone).includes(phone));
              if (local?.firebaseUid && (samePhone || local.firebaseUid === uid)) {
                if (active) { setUser(local); setLoading(false); }
                if (navigator.onLine && !local.firebaseUid.startsWith("demo-uid-")) {
                  getCanonicalUid(uid, local.phone).then((target) => pullDataFromCloudIncrementally(target)).then(() => triggerCloudSync()).catch(() => {});
                }
                return;
              }
            } catch (error) { console.warn("Local session validation failed", error); }
          }

          // The signed-in account decides whose data this device shows.
          if (firebaseUser.email?.includes("@minhabanca.app")) {
            phoneHint = firebaseUser.email.split("@")[0];
            try {
              await isolateLocalDataForPhone(phoneHint);
            } catch (e) {}
          }

          // 1. Check local storage and Dexie for existing session
          const savedUserStr = safeLocalStorage.getItem("minha_banca_user");
          if (!phoneHint && savedUserStr) {
            try {
              const p = JSON.parse(savedUserStr);
              if (p?.phone) phoneHint = p.phone;
            } catch (e) {}
          }

          let targetUid: string;
          try {
            targetUid = await getCanonicalUid(uid, phoneHint);
            console.log("[RestoreSession] Canonical UID resolved:", targetUid);
          } catch (err) {
            console.error("[RestoreSession] Error looking up canonical mapping:", err);
            if (active) setLoading(false);
            return;
          }

          let localUserValid = false;

          if (savedUserStr) {
            try {
              const parsed = JSON.parse(savedUserStr);
              // If on demo route, only allow restoring if it's already a demo session
              if (
                isDemoRoute &&
                parsed &&
                parsed.firebaseUid &&
                !parsed.firebaseUid.startsWith("demo-uid-")
              ) {
                console.log("Skipping real user session restore on demo route.");
              } else if (parsed && active) {
                // Check if parsed user matches uid or targetUid or phone
                let isMatch = parsed.firebaseUid === uid || parsed.firebaseUid === targetUid;
                if (!isMatch && parsed.phone && firebaseUser.email?.includes("@minhabanca.app")) {
                  const emailPhone = firebaseUser.email.split("@")[0];
                  const emailVars = new Set(getPhoneVariations(emailPhone));
                  const userVars = getPhoneVariations(parsed.phone);
                  isMatch = userVars.some((v) => emailVars.has(v));
                }

                if (isMatch) {
                  if (
                    targetUid &&
                    !targetUid.startsWith("demo-uid-") &&
                    parsed.firebaseUid !== targetUid
                  ) {
                    console.log(
                      `[RestoreSession] Upgrading parsed.firebaseUid from ${parsed.firebaseUid} to canonical ${targetUid}`,
                    );
                    parsed.firebaseUid = targetUid;
                    safeLocalStorage.setItem("minha_banca_user", JSON.stringify(parsed));
                  }

                  let existingUser = await dexieDb.users
                    .where("firebaseUid")
                    .equals(parsed.firebaseUid)
                    .first();
                  if (!existingUser && targetUid) {
                    existingUser = await dexieDb.users
                      .where("firebaseUid")
                      .equals(targetUid)
                      .first();
                  }
                  if (!existingUser && parsed.phone) {
                    existingUser = await dexieDb.users.where("phone").equals(parsed.phone).first();
                  }

                  if (existingUser) {
                    if (
                      targetUid &&
                      !targetUid.startsWith("demo-uid-") &&
                      existingUser.firebaseUid !== targetUid
                    ) {
                      existingUser.firebaseUid = targetUid;
                      await dexieDb.users.update(existingUser.id!, { firebaseUid: targetUid });
                    }

                    // Check if local database actually has populated products or sales
                    const localProdsCount = await dexieDb.products
                      .filter((p) => !p.deleted)
                      .count();
                    const localSalesCount = await dexieDb.sales.count();

                    if (
                      !parsed.country ||
                      (parsed.phone?.startsWith("+55") && parsed.country !== "BR")
                    ) {
                      parsed.country = parsed.phone?.startsWith("+55") ? "BR" : "MZ";
                      safeLocalStorage.setItem("minha_banca_user", JSON.stringify(parsed));
                    }

                    setUser(parsed);
                    setLoading(false);
                    localUserValid = true;

                    // Trigger cloud sync in background without blocking interface
                    if (parsed.firebaseUid && !parsed.firebaseUid.startsWith("demo-uid-")) {
                      if (localProdsCount === 0 && localSalesCount === 0) {
                        pullDataFromCloud(targetUid)
                          .then(async () => {
                            const refreshed = await dexieDb.users
                              .where("firebaseUid")
                              .equals(targetUid)
                              .first();
                            if (refreshed && active) setUser(refreshed);
                          })
                          .catch((err) => {
                            console.warn(
                              "[RestoreSession] Background initial pull encountered an error:",
                              err,
                            );
                          });
                      } else {
                        pullDataFromCloudIncrementally(targetUid)
                          .then(() => {
                            triggerCloudSync().catch(() => {});
                          })
                          .catch(() => {
                            triggerCloudSync().catch(() => {});
                          });
                      }
                    }
                  }
                }
              }
            } catch (err) {
              console.error("[RestoreSession] Failed to parse saved user", err);
            }
          }

          // 2. Pull from cloud IF we don't have an active local session (e.g. fresh device or session restoration)
          if (!localUserValid && !targetUid.startsWith("demo-uid-")) {
            console.log(
              "[RestoreSession] No valid local session, pulling complete cloud state for canonical UID:",
              targetUid,
            );
            try {
              const { findAndMergeAuthoritativeUserProfile } =
                await import("./services/profileService");
              const authoritativeUser = await findAndMergeAuthoritativeUserProfile(targetUid);
              if (authoritativeUser && active) {
                if (
                  !authoritativeUser.country ||
                  (authoritativeUser.phone?.startsWith("+55") && authoritativeUser.country !== "BR")
                ) {
                  authoritativeUser.country = authoritativeUser.phone?.startsWith("+55")
                    ? "BR"
                    : "MZ";
                }
                safeLocalStorage.setItem("minha_banca_user", JSON.stringify(authoritativeUser));
                setUser(authoritativeUser);
                setLoading(false);
              }

              pullDataFromCloud(targetUid)
                .then(async (success) => {
                  console.log("[RestoreSession] Background pull from cloud result:", success);
                  if (success && active) {
                    let restoredUser = await dexieDb.users
                      .where("firebaseUid")
                      .equals(targetUid)
                      .first();
                    if (restoredUser && active) {
                      if (
                        !restoredUser.country ||
                        (restoredUser.phone?.startsWith("+55") && restoredUser.country !== "BR")
                      ) {
                        restoredUser.country = restoredUser.phone?.startsWith("+55") ? "BR" : "MZ";
                        await dexieDb.users.update(restoredUser.id!, {
                          country: restoredUser.country,
                        });
                      }
                      handleUserUpdate(restoredUser);
                    }
                  }
                })
                .catch((cloudErr) => {
                  console.warn(
                    "[RestoreSession] Background pull from cloud failed non-fatal:",
                    cloudErr,
                  );
                });
            } catch (cloudErr) {
              console.error("[RestoreSession] Auto-restoration from cloud failed:", cloudErr);
            }
          }
        } else {
          // No Firebase User (possibly offline, or not logged in yet)
          const savedUserStr = safeLocalStorage.getItem("minha_banca_user");
          if (savedUserStr) {
            try {
              const parsed = JSON.parse(savedUserStr);
              if (
                isDemoRoute &&
                parsed &&
                parsed.firebaseUid &&
                !parsed.firebaseUid.startsWith("demo-uid-")
              ) {
                console.log("Skipping offline real user session restore on demo route.");
              } else if (parsed && active) {
                console.log(
                  "[RestoreSession] Running in offline mode with saved user:",
                  parsed.phone,
                );
                if (
                  !parsed.country ||
                  (parsed.phone?.startsWith("+55") && parsed.country !== "BR")
                ) {
                  parsed.country = parsed.phone?.startsWith("+55") ? "BR" : "MZ";
                  safeLocalStorage.setItem("minha_banca_user", JSON.stringify(parsed));
                }
                setUser(parsed);
                if (active) setLoading(false);

                if (parsed.firebaseUid && !parsed.firebaseUid.startsWith("demo-uid-")) {
                  ensureFirebaseAuth()
                    .then((uid) => {
                      console.log(
                        "Background silent re-auth succeeded on session restore. UID:",
                        uid,
                      );
                    })
                    .catch((err) => {
                      console.warn(
                        "Background silent re-auth failed on session restore (expected offline):",
                        err,
                      );
                    });
                }
                return;
              }
            } catch (err) {
              console.error("[RestoreSession] Failed to parse saved user in offline mode:", err);
            }
          }

          // No active offline session either = show login screen (do NOT wipe database)
          console.log(
            "[RestoreSession] No Firebase user and no active session. Going to login screen.",
          );
          setUser(null);
        }

        if (active) setLoading(false);
      });
    }

    restoreSession();

    return () => {
      active = false;
      if (authCleanup) authCleanup();
    };
  }, []);

  // Listen to global processing indicator events
  useEffect(() => {
    const handleProcessing = (e: Event) => {
      const customEvent = e as CustomEvent<{
        message: string;
        duration: number;
        type: "success" | "error" | "warning" | "info";
      }>;
      setProcessing({
        isOpen: true,
        message: customEvent.detail.message,
        type: customEvent.detail.type || "info",
      });

      const timer = setTimeout(() => {
        setProcessing((prev) => ({ ...prev, isOpen: false }));
      }, customEvent.detail.duration);

      return () => clearTimeout(timer);
    };

    window.addEventListener("banca-processing", handleProcessing);
    return () => {
      window.removeEventListener("banca-processing", handleProcessing);
    };
  }, []);

  // Re-evaluate time-bound access without overwriting authoritative payment state.
  const [, setAccessClock] = useState(0);
  useEffect(() => {
    // 30s is enough to end expired access; a 1s tick re-rendered the whole app constantly.
    const timer = setInterval(() => setAccessClock((t) => t + 1), 30000);
    return () => clearInterval(timer);
  }, []);

  const handleLoginSuccess = async (loggedInUser: any) => {
    if (!loggedInUser) return;

    // Clear the force logout flag since we just explicitly logged in
    safeLocalStorage.removeItem("force_logged_out");

    if (loggedInUser.firebaseUid && loggedInUser.firebaseUid.startsWith("demo-uid-")) {
      setIsDemoExited(false);
    }

    // Instant entry path for all users (demo mode and real users alike)
    setUser(loggedInUser);
    setActiveTab("painel");
    setViewingPlans(false);
    setIsLoginTransition(false);
    setLoading(false);
    manualLoginInProgress.current = false;

    // Background routines that DO NOT block user entry
    if (loggedInUser.firebaseUid && !loggedInUser.firebaseUid.startsWith("demo-uid-")) {
      if (loggedInUser.isPartner === true) {
        import("./services/partnerService")
          .then(({ getOrGeneratePartnerCode }) => {
            getOrGeneratePartnerCode(loggedInUser).catch(() => {});
          })
          .catch(() => {});
      }

      // Background cloud sync: reactive Dexie useLiveQuery hooks smoothly reflect updates
      pullDataFromCloudIncrementally(loggedInUser.firebaseUid).catch((syncErr) => {
        if (!isOfflineError(syncErr)) {
          console.warn("Background sync on login error:", syncErr);
        }
      });
    }
  };

  const handleExitDemo = async () => {
    try {
      setLoading(true);
      // 1. Remove demo session markers from localStorage
      safeLocalStorage.removeItem("minha_banca_user");
      safeLocalStorage.removeItem("minha_banca_last_sync_time");
      safeLocalStorage.removeItem("minha_banca_active_banca_id");
      safeLocalStorage.removeItem("minha_banca_last_sync_status");

      // 2. Clean demo data from local Dexie database without touching real user accounts
      try {
        const { clearDemoDataOnly } = await import("./lib/demoData");
        await clearDemoDataOnly();
      } catch (e) {}

      // 3. Clear demo from URL without refreshing
      if (typeof window !== "undefined") {
        const cleanPath = window.location.pathname.replace(/\/demo\/?/, "") || "/";
        window.history.replaceState(null, "", cleanPath);
        if (window.location.hash.includes("demo")) {
          window.location.hash = "";
        }
        if (window.location.search.includes("demo")) {
          const url = new URL(window.location.href);
          url.searchParams.delete("demo");
          window.history.replaceState(null, "", url.pathname);
        }
      }

      // 4. If there was a previous real user backed up, restore it
      const realBackup = safeLocalStorage.getItem("minha_banca_real_user_backup");
      if (realBackup) {
        safeLocalStorage.setItem("minha_banca_user", realBackup);
        safeLocalStorage.removeItem("minha_banca_real_user_backup");
        try {
          const parsed = JSON.parse(realBackup);
          setUser(parsed);
          setIsDemoExited(false);
          setLoading(false);
          return;
        } catch (e) {}
      }

      // 5. Otherwise return directly to login/signup screen
      setIsDemoExited(false);
      setUser(null);
    } catch (err) {
      console.error("Error exiting demo mode:", err);
      setIsDemoExited(false);
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    setShowLogoutConfirm(true);
  };

  const executeLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      // Ensure all pending outbox changes (sales, stock deductions, debt payments) are pushed before logout
      try {
        await Promise.race([
          executeSyncCycle(false),
          new Promise((resolve) => setTimeout(resolve, 4500)),
        ]);
      } catch (syncErr) {
        console.warn("Pre-logout sync flush warning:", syncErr);
      }

      await forceLogoutAndClear();
      setUser(null);
      setShowLogoutConfirm(false);
      window.location.reload();
    } catch (err) {
      console.error("Logout failed:", err);
      setUser(null);
      setShowLogoutConfirm(false);
      window.location.reload();
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleUserUpdate = async (updatedUser: any) => {
    if (!updatedUser) return;

    // 1. Safely merge with current state to prevent dropping existing valid fields (photos, names, etc.)
    setUser((prevUser: any) => {
      const merged = mergeUserDataSafely(prevUser, updatedUser);
      const prefs = resolveEffectiveUserAppearance(merged);
      merged.primaryColor = prefs.primaryColor;
      merged.theme = prefs.theme;
      merged.preferencesUpdatedAt = prefs.preferencesUpdatedAt;

      applyAppearanceToDOM(prefs.primaryColor, prefs.theme);
      persistAppearanceLocallyForUser(
        merged,
        prefs.primaryColor,
        prefs.theme,
        prefs.preferencesUpdatedAt,
      );

      // 2. Persist merged profile to localStorage
      safeLocalStorage.setItem("minha_banca_user", JSON.stringify(merged));

      // 3. Persist to local Dexie database for durable offline storage
      const targetUid = merged.firebaseUid || merged.phone;
      if (targetUid && !targetUid.startsWith("demo-uid-")) {
        dexieDb.users
          .where("firebaseUid")
          .equals(targetUid)
          .first()
          .then(async (existingLocal) => {
            if (!existingLocal && merged.phone) {
              existingLocal = await dexieDb.users.where("phone").equals(merged.phone).first();
            }
            if (existingLocal && existingLocal.id) {
              merged.id = existingLocal.id;
              await dexieDb.users.update(existingLocal.id, merged as any);
            } else {
              const newId = await dexieDb.users.add(merged);
              merged.id = newId;
            }
          })
          .catch((err) => {
            console.warn("Failed to persist user update to Dexie:", err);
          });
      }

      return merged;
    });
  };

  const getInitials = (name: string) => {
    if (!name) return "B";
    return name
      .trim()
      .split(" ")
      .map((n) => n[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
  };

  const handleTabChange = (tab: string) => {
    const action = resolveAppTabAction(tab);
    if (action.type === "open-sale") {
      void handleOpenNewSale();
      return;
    }
    console.log(`Switching tab from ${activeTab} to ${action.tab}`);
    setActiveTab(action.tab);
    forceUnlockScroll();
  };

  // Safety timer to prevent any lingering transition state
  useEffect(() => {
    if (isLoginTransition) {
      const timer = setTimeout(() => {
        setIsLoginTransition(false);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [isLoginTransition]);

  if ((loading || isLoginTransition) && !user) {
    return (
      <div
        className="min-h-screen bg-[#F3EDE2] flex flex-col items-center justify-center space-y-6"
        id="app-loading-state"
      >
        <Logo size={120} className="opacity-80" />
        <div className="flex flex-col items-center space-y-2 text-center px-6">
          <h2 className="text-2xl font-black text-neutral-800 tracking-tight leading-none">
            Minha <span className="text-[#F97316]">Banca</span>
          </h2>
          <p className="text-[10px] font-black text-neutral-400 uppercase tracking-widest">
            A carregar o sistema...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    if (isDemoRoute && !isDemoExited) {
      if (embedCountry) {
        return (
          <div
            className="min-h-screen bg-[#F3EDE2] flex flex-col items-center justify-center space-y-3"
            id="app-loading-embed-demo"
          >
            <Logo size={50} />
            <div className="w-6 h-6 border-2 border-[#F97316] border-t-transparent rounded-full animate-spin" />
          </div>
        );
      }
      return (
        <DemoCountrySelector
          onDemoSuccess={handleLoginSuccess}
          onBackToLogin={() => setIsDemoExited(true)}
        />
      );
    }
    if (!authMode) {
      return (
        <SalesLanding
          onRegister={() => setAuthMode("register")}
          onLogin={() => setAuthMode("login")}
        />
      );
    }
    return <Login key={authMode} initialMode={authMode} onLoginSuccess={handleLoginSuccess} />;
  }

  // Check if user account is blocked by admin
  if (user.blocked) {
    return <div className="flex h-[100dvh] flex-col overflow-auto"><InstallPrompt installation={installation} /><BlockedScreen user={user} onLogout={executeLogout} /></div>;
  }

  // Check if user has an active or trial subscription (excluding the admin)
  const userHasActivePlan = isAdmin(user) || getSubscriptionDetails(user).isActive;

  // Effective subscription:
  // - If user is Owner, requires user's own active plan.
  // - If user is an invited employee/member, inherits the active plan of the banca's Owner!
  const effectiveIsSubscribed = isOwner ? userHasActivePlan : isBancaSubscribed;

  if (viewingPlans) {
    return (
      <div className="flex h-[100dvh] flex-col overflow-hidden">
      <InstallPrompt installation={installation} />
      <div className="min-h-0 flex-1 overflow-auto">
      <CheckoutScreen
        user={user}
        onLogout={executeLogout}
        onSubscriptionActivated={(updatedUser) => {
          handleUserUpdate(updatedUser);
          setViewingPlans(false);
        }}
        onUserUpdate={handleUserUpdate}
        onClose={() => setViewingPlans(false)}
      />
      </div>
      </div>
    );
  }

  return (
    <ActiveBancaProvider value={activeBancaState}>
    <div
      className="h-[100dvh] overscroll-none overflow-hidden bg-[#F3EDE2] text-neutral-800 flex flex-col"
      id="app-authenticated-root"
    >
      {!isDemoMode && <InstallPrompt installation={installation} />}
      {/* 0. PROMINENT RED DEMO EXIT BAR AT THE VERY TOP (Mobile & Desktop) */}
      {isDemoMode && !isEmbedMode && (
        <div
          id="demo-top-bar"
          className="bg-neutral-900 text-white px-3.5 py-2.5 sm:px-6 flex items-center justify-between z-50 border-b-2 border-red-500 shrink-0 shadow-md gap-3"
        >
          <div className="flex items-center space-x-2.5 min-w-0">
            <span className="flex h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
            <div className="flex items-center space-x-2 truncate">
              <span className="text-xs font-black uppercase tracking-wider text-white truncate">
                Modo de Demonstração
              </span>
              <span className="hidden sm:inline text-[11px] font-semibold text-neutral-400 truncate">
                ({user?.country === "BR" ? "Brasil" : "Moçambique"}) • Teste sem compromisso
              </span>
            </div>
          </div>
          <button
            type="button"
            id="btn-sair-conta-demo-topo"
            onClick={handleExitDemo}
            className="bg-red-600 hover:bg-red-700 active:bg-red-800 text-white text-xs font-black uppercase tracking-wider px-3.5 py-2 sm:px-5 sm:py-2 rounded-xl transition-all flex items-center space-x-2 shadow-lg shadow-red-600/30 active:scale-95 cursor-pointer shrink-0"
            title="Sair da demonstração e voltar para a tela de login"
          >
            <LogOut className="w-4 h-4 stroke-[2.5]" />
            <span>SAIR DA CONTA</span>
          </button>
        </div>
      )}

      {/* 1. DESKTOP & TABLET TOP HEADER (Full-Width Top Bar) - ONLY md and larger */}
      <header className="hidden md:flex items-center justify-between bg-white border-b border-neutral-200/80 px-6 py-3 shrink-0 shadow-[0_1px_4px_rgba(0,0,0,0.03)] z-30 gap-4">
        {/* Top-Left: The Single Official Logo */}
        <div className="flex items-center space-x-3 shrink-0">
          <Logo size={38} />
          <div>
            <h1 className="text-sm font-black text-neutral-800 tracking-tight leading-none">
              Minha <span className="text-[#F97316]">Banca</span>
            </h1>
            <span
              className="text-[10px] text-neutral-400 font-bold mt-1.5 block notranslate"
              translate="no"
            >
              {getHeaderTabTitle(activeTab)}
            </span>
          </div>
        </div>

        {/* Top-Center: Desktop Banca Switcher */}
        <div className="max-w-xs w-full">
          <BancaSwitcher user={user} compact={true} onViewPlans={() => setViewingPlans(true)} />
        </div>

        {/* Top-Right: Sync Badge, Notification Bell, Search, Demo Exit, User Widget */}
        <div className="flex items-center space-x-2">
          <SyncStatusBadge user={user} />

          {/* Notification Bell Button Desktop */}
          <button
            onClick={() => setIsNotificationModalOpen(true)}
            className="p-2 mr-1 text-neutral-600 hover:bg-neutral-100 rounded-full relative transition-all cursor-pointer"
            title="Central de Notificações"
          >
            <Bell className="w-5 h-5" />
            {notificationBadgeCount > 0 && (
              <span className="absolute top-1 right-1 w-4 h-4 bg-red-600 text-white text-[9px] font-black rounded-full flex items-center justify-center border-2 border-white animate-pulse">
                {notificationBadgeCount > 99 ? "99+" : notificationBadgeCount}
              </span>
            )}
          </button>

          {/* Search Button Desktop */}
          <button
            onClick={() => setIsSearchOpen(true)}
            className="p-2 mr-3 text-neutral-600 hover:bg-neutral-100 rounded-full transition-all cursor-pointer"
            title="Pesquisar"
          >
            <Search className="w-5 h-5" />
          </button>

          {isDemoMode && !isEmbedMode && (
            <button
              type="button"
              id="btn-sair-conta-demo-desktop-header"
              onClick={handleExitDemo}
              className="bg-red-600 hover:bg-red-700 active:bg-red-800 text-white text-xs font-black uppercase tracking-wider px-3.5 py-2 rounded-xl transition-all flex items-center space-x-1.5 shadow-md shadow-red-600/20 active:scale-95 cursor-pointer mr-2 shrink-0"
              title="Sair da demonstração e voltar para o Login"
            >
              <LogOut className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>SAIR DA CONTA</span>
            </button>
          )}

          {/* Desktop/Tablet top-right active banca widget */}
          <div className="flex items-center space-x-3 select-none" id="desktop-top-avatar-widget">
            <div className="text-right">
              <span
                className="text-xs font-black text-neutral-800 leading-none block truncate max-w-[160px]"
                title={activeBanca?.name}
              >
                {activeBanca?.name}
              </span>
              <span
                className="text-[10px] font-bold text-neutral-400 leading-none block mt-1 notranslate"
                translate="no"
              >
                {isOwner
                  ? "Proprietário"
                  : currentMembership?.role === "manager"
                    ? "Gerente"
                    : "Funcionário"}
              </span>
            </div>
            {activeBancaLogo ? (
              <img
                src={activeBancaLogo}
                alt={activeBanca?.name}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-xl object-cover border-2 border-neutral-100 shadow-xs shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-[#F97316] text-white flex items-center justify-center text-xs font-black border-2 border-neutral-100 shadow-xs shrink-0">
                {getInitials(activeBanca?.name || "Banca")}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* 2. MOBILE TOP NAVIGATION BAR: 6 ABAS (Início | Nova Venda | Estoque | Dívida | Histórico | Opções) */}
      <div className="md:hidden sticky top-0 z-30">
        {isDemoMode && !isEmbedMode && (
          <div className="bg-red-600 text-white px-3 py-1 text-[11px] font-bold flex items-center justify-between shadow-xs">
            <span>Modo Demonstração Ativo</span>
            <button
              type="button"
              onClick={handleExitDemo}
              className="bg-white/20 hover:bg-white/30 text-white px-2 py-0.5 rounded text-[10px] font-black uppercase cursor-pointer"
            >
              Sair
            </button>
          </div>
        )}
        <MobileTopNav
          activeTab={activeTab}
          onTabChange={handleTabChange}
          onNewSaleClick={handleOpenNewSale}
          onOpenSupport={() => setIsSupportOpen(true)}
          supportUnreadCount={supportUnreadCount}
          isAdminUser={isAdmin(user)}
          user={user}
          onViewPlans={() => setViewingPlans(true)}
          isDemoMode={isDemoMode && !isEmbedMode}
          onExitDemo={isEmbedMode ? undefined : handleExitDemo}
        />
      </div>

      {/* 4. MAIN 3-COLUMN LAYOUT (DESKTOP: LEFT NAV | CENTER CONTENT | RIGHT NAV) */}
      <div className="flex-1 flex flex-row min-w-0 overflow-hidden min-h-0 relative">
        {/* DESKTOP LEFT SIDEBAR: Operations */}
        <DesktopLeftNav
          activeTab={activeTab}
          onTabChange={handleTabChange}
          onNewSaleClick={handleOpenNewSale}
        />

        {/* CENTER CONTENT CONTAINER */}
        <div
          className="flex-1 flex flex-col min-w-0 h-full overflow-hidden overscroll-none animate-fade-in bg-[#F3EDE2]"
          id="app-view-layout"
        >
          {/* BANNER DE CONVITES PENDENTES DE BANCAS */}
          <BancaInvitationBanner user={user} />

          {/* BANNER DE COMPROVATIVO EM REVISÃO MANUAL COM CONTAGEM REGRESSIVA */}
          {(user.paymentStatus === "pending_review" || temporaryAccess(user)) && (
            <PendingReviewBanner user={user} onViewPlans={() => setViewingPlans(true)} />
          )}

          {user.paymentStatus === "rejected" && user.lastCancellationReason && (
            <div role="alert" className="shrink-0 border-b border-destructive bg-background px-4 py-3 text-foreground">
              <p className="font-bold text-destructive">Comprovativo rejeitado • Acesso temporário encerrado</p>
              <p className="text-sm break-words">Motivo: {user.lastCancellationReason}</p>
              <p className="text-sm text-muted-foreground">Os seus dados foram preservados. Pode enviar um novo comprovativo.</p>
              <RejectionWhatsAppButton user={user} />
            </div>
          )}

          {!effectiveIsSubscribed &&
            !isAdmin(user) &&
            user.paymentStatus !== "pending_review" &&
            !temporaryAccess(user) &&
            (() => {
              const cancelNotice = getCancellationNotice(user);
              const activeTeamMembership = memberBancas.find(
                (m) => m.status === "active" && m.role !== "owner",
              );
              const isOwnerPlanCancelled =
                !isOwner &&
                (activeBanca.ownerSubscriptionStatus === "cancelled" ||
                  activeBanca.ownerSubscriptionStatus === "canceled" ||
                  activeBanca.ownerSubscriptionStatus === "rejected");

              // 1. Prominent Cancellation Notice (Requirement 3)
              if (cancelNotice.isCancelled || isOwnerPlanCancelled) {
                const displayReason = isOwner
                  ? cancelNotice.reason ||
                    user.lastCancellationReason ||
                    "Não foi possível confirmar o recebimento do pagamento correspondente a esta assinatura."
                  : activeBanca.ownerCancellationReason ||
                    activeBanca.lastCancellationReason ||
                    "A assinatura do proprietário desta banca foi cancelada pelo administrador.";

                return (
                  <div
                    id="cancellation-top-banner"
                    className="bg-red-600 text-white px-4 py-3 sm:px-6 sm:py-3.5 shadow-md flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shrink-0 z-20 border-b-2 border-red-700 animate-fade-in"
                  >
                    <div className="flex items-start space-x-3 min-w-0">
                      <div className="p-1.5 bg-red-700 rounded-xl shrink-0 mt-0.5 shadow-xs">
                        <AlertTriangle className="w-5 h-5 text-white" />
                      </div>
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center space-x-2">
                          <span className="font-black text-sm uppercase tracking-wide">
                            O seu plano foi cancelado
                          </span>
                        </div>
                        <p className="text-xs text-red-100 font-medium">
                          O administrador identificou um problema no comprovativo de pagamento e
                          cancelou esta assinatura.
                        </p>
                        <div className="mt-1.5 py-1 px-2.5 bg-red-800/80 rounded-lg border border-red-400/40 text-xs inline-block">
                          <span className="font-bold text-red-200 uppercase text-[10px] mr-1.5">
                            Motivo:
                          </span>
                          <span className="font-semibold text-white">{displayReason}</span>
                        </div>
                      </div>
                    </div>
                    {isOwner && (
                      <div className="flex items-center space-x-2 shrink-0 self-end md:self-center">
                        <button
                          onClick={() => setViewingPlans(true)}
                          className="bg-white text-red-700 hover:bg-neutral-100 px-4 py-2 rounded-xl transition-all font-black uppercase text-xs shrink-0 cursor-pointer shadow-md active:scale-95"
                        >
                          Escolher Novo Plano
                        </button>
                      </div>
                    )}
                  </div>
                );
              }

              // 2. Standard warning banner for accounts without active plan
              return (
                <div className="bg-amber-500 text-white px-4 py-2 flex items-center justify-between text-xs font-bold shrink-0 z-20 shadow-sm gap-2">
                  <div className="flex items-center space-x-2 truncate mr-2">
                    <Sparkles className="w-4 h-4 shrink-0 text-amber-100" />
                    <span className="truncate">
                      {isOwner
                        ? activeTeamMembership
                          ? `Sua conta pessoal não possui plano ativo. Alterne para a banca "${activeTeamMembership.bancaName}" para operar com a equipa.`
                          : "Sua conta não possui plano ativo. Ative para utilizar todas as funções."
                        : `A banca "${activeBanca.name}" requer que o proprietário (${activeBanca.ownerName || "administrador"}) tenha um plano ativo.`}
                    </span>
                  </div>
                  {isOwner && (
                    <div className="flex items-center space-x-2 shrink-0">
                      {activeTeamMembership && (
                        <button
                          onClick={() => {
                            switchBanca(activeTeamMembership.bancaId);
                          }}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1 rounded-lg transition-all font-black uppercase text-[10px] shrink-0 cursor-pointer shadow-xs active:scale-95"
                        >
                          Ir para {activeTeamMembership.bancaName}
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setViewingPlans(true);
                        }}
                        className="bg-white text-amber-900 px-3 py-1 rounded-lg hover:bg-amber-100 transition-all font-black uppercase text-[10px] shrink-0 cursor-pointer shadow-xs active:scale-95"
                      >
                        Escolher Plano
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

          {/* MAIN CONTAINER VIEWPORT */}
          <main
            className="flex-1 overflow-y-auto overscroll-y-contain px-4 md:px-8 py-6 max-w-7xl w-full mx-auto bg-[#F3EDE2]"
            id="app-main-viewport"
            style={{ paddingBottom: "7rem" }}
          >
            <div key={activeTab} className="animate-fade-in">
              {activeTab === "painel" && (
                <DashboardTab
                  user={user}
                  isSubscribed={effectiveIsSubscribed}
                  onViewPlans={() => setViewingPlans(true)}
                  onNavigateTab={(tab) => handleTabChange(tab)}
                />
              )}
              {activeTab === "estoque" && (
                <StockTab
                  user={user}
                  isSubscribed={effectiveIsSubscribed}
                  onViewPlans={() => setViewingPlans(true)}
                />
              )}
              {activeTab === "dividas" && (
                <DebtsTab
                  user={user}
                  isSubscribed={effectiveIsSubscribed}
                  onViewPlans={() => setViewingPlans(true)}
                />
              )}
              {activeTab === "historico" && <HistoryTab user={user} />}
              {activeTab === "parceiros" && user.role === "admin" && (
                <AdminPartnerProgramTab user={user} />
              )}
              {activeTab === "parceiros" && user.role !== "admin" && (
                <PartnerProgramTab user={user} onUserUpdate={handleUserUpdate} />
              )}
              {activeTab === "documentos" && (
                <ProfileTab
                  user={user}
                  onUserUpdate={handleUserUpdate}
                  onLogout={handleLogout}
                  isDesktop={true}
                  onTabChange={handleTabChange}
                  onViewPlans={() => setViewingPlans(true)}
                  initialSubView="documents"
                  onOpenVideoPresentation={() => setShowPresentationVideoModal(true)}
                />
              )}
              {activeTab === "administracao" && isAdmin(user) && <AdminTab user={user} />}
              {activeTab === "administracao" && !isAdmin(user) && (
                <div className="p-6 text-center text-neutral-500">
                  Acesso negado. Apenas administradores podem aceder a esta área.
                </div>
              )}
              {activeTab === "lilas" && isAdmin(user) && (
                <div className="max-w-7xl mx-auto p-2 sm:p-6">
                  <AdminLilasManagement currentAdminUid={user.firebaseUid || String(user.id)} />
                </div>
              )}
              {activeTab === "lilas" && !isAdmin(user) && (
                <div className="max-w-2xl mx-auto p-4 sm:p-6">
                  <LilasBalanceCard user={user} variant="full" />
                </div>
              )}
              {activeTab === "perfil" && (
                <ProfileTab
                  user={user}
                  onUserUpdate={handleUserUpdate}
                  onLogout={handleLogout}
                  isDesktop={false}
                  onTabChange={handleTabChange}
                  onViewPlans={() => setViewingPlans(true)}
                  onOpenVideoPresentation={() => setShowPresentationVideoModal(true)}
                />
              )}
              {activeTab === "configuracoes" && (
                <ProfileTab
                  user={user}
                  onUserUpdate={handleUserUpdate}
                  onLogout={handleLogout}
                  isDesktop={true}
                  onTabChange={handleTabChange}
                  onViewPlans={() => setViewingPlans(true)}
                  onOpenVideoPresentation={() => setShowPresentationVideoModal(true)}
                />
              )}
            </div>
          </main>

          {/* MOBILE BOTTOM SHORTCUTS: 1. Perfil | 2. Parceiros | 3. Notificações | 4. Pesquisa + 5. Nova Venda */}
          <div className="md:hidden">
            <MobileBottomShortcuts
              activeTab={activeTab}
              onTabChange={handleTabChange}
              onNewSaleClick={handleOpenNewSale}
              onOpenNotifications={() => setIsNotificationModalOpen(true)}
              notificationBadgeCount={notificationBadgeCount}
              onOpenSearch={() => setIsSearchOpen(true)}
              user={user}
            />
          </div>
        </div>

        {/* DESKTOP RIGHT SIDEBAR: Complementary & Settings */}
        <DesktopRightNav
          activeTab={activeTab}
          onTabChange={handleTabChange}
          onOpenSupport={() => setIsSupportOpen(true)}
          supportUnreadCount={supportUnreadCount}
          isAdminUser={isAdmin(user)}
        />
      </div>

      {isSearchOpen && (
        <GlobalSearchModal isOpen={true} onClose={() => setIsSearchOpen(false)} user={user} />
      )}

      {isNotificationModalOpen && (
        <NotificationCenterModal
          isOpen={true}
          onClose={() => setIsNotificationModalOpen(false)}
          onNavigateTab={(tab) => handleTabChange(tab)}
          user={user}
        />
      )}

      <PrintModal user={user} />
      {/* Mount heavy forms only while in use, not during every tab transition. */}
      {isNewSaleOpen && (
        <NewSaleModal
          isOpen={true}
          onClose={() => setIsNewSaleOpen(false)}
          user={user!}
          isSubscribed={effectiveIsSubscribed}
          onViewPlans={() => {
            setIsNewSaleOpen(false);
            setViewingPlans(true);
          }}
        />
      )}

      {/* Support Chat Module */}
      <SupportModule user={user} isOpen={isSupportOpen} onClose={() => setIsSupportOpen(false)} />

      {/* 5. INTEGRATED OFFICAL LOGO PROCESSING INDICATOR (No white card background, transparent, non-blocking) */}
      <AnimatePresence>
        {processing.isOpen && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 flex items-center justify-center pointer-events-none z-50 bg-white/5 backdrop-blur-xs"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.7 }}
                animate={{ opacity: 1, scale: 1.15 }}
                exit={{ opacity: 0, scale: 0.7 }}
                transition={{ type: "spring", damping: 15 }}
                className="flex flex-col items-center justify-center pointer-events-none select-none"
                id="processing-indicator-logo-only"
              >
                {/* Pulsing transparent logo with dynamic soft orange shadow */}
                <Logo
                  size={150}
                  className="animate-pulse drop-shadow-[0_15px_30px_rgba(249,115,22,0.25)]"
                />
                {processing.message && (
                  <span
                    className={`text-[10px] font-black tracking-widest uppercase mt-4 px-4 py-1.5 bg-neutral-900/5 backdrop-blur-xs rounded-full shadow-xs ${
                      processing.type === "success"
                        ? "text-[#22C55E]"
                        : processing.type === "error"
                          ? "text-[#EF4444]"
                          : processing.type === "warning"
                            ? "text-[#F59E0B]"
                            : "text-[#3B82F6]"
                    }`}
                  >
                    {processing.message}
                  </span>
                )}
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* Elegant PWA update prompt banner */}
      <UpdatePrompt />

      {/* Custom Logout Confirmation Dialog */}
      <AnimatePresence>
        {showLogoutConfirm && (
          <PortalModal>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-55"
              id="logout-confirm-overlay"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 10 }}
                transition={{ type: "spring", damping: 20 }}
                className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-xl border border-neutral-100 flex flex-col items-center text-center"
                id="logout-confirm-dialog"
              >
                <div className="w-12 h-12 bg-red-50 text-[#DC2626] rounded-full flex items-center justify-center mb-4">
                  <LogOut className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-neutral-800 mb-1">Terminar Sessão</h3>
                <p className="text-xs text-neutral-500 font-medium leading-relaxed mb-6">
                  Deseja realmente terminar a sessão da sua banca? Será necessário introduzir o PIN
                  cadastrado para acessar novamente.
                </p>
                <div className="flex w-full space-x-2">
                  <button
                    type="button"
                    id="logout-cancel-btn"
                    disabled={isLoggingOut}
                    onClick={() => setShowLogoutConfirm(false)}
                    className={`flex-1 py-3 border border-neutral-200 rounded-xl text-xs font-black text-neutral-500 transition-all ${
                      isLoggingOut
                        ? "opacity-50 cursor-not-allowed"
                        : "hover:bg-neutral-50 active:scale-[0.98] cursor-pointer"
                    }`}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    id="logout-confirm-btn"
                    disabled={isLoggingOut}
                    onClick={executeLogout}
                    className={`flex-1 py-3 text-white text-xs font-black rounded-xl transition-all shadow-md flex items-center justify-center space-x-1.5 ${
                      isLoggingOut
                        ? "bg-red-400 cursor-not-allowed shadow-none"
                        : "bg-[#DC2626] hover:bg-[#DC2626]/90 active:scale-[0.98] shadow-red-100 cursor-pointer"
                    }`}
                  >
                    {isLoggingOut ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>A sair...</span>
                      </>
                    ) : (
                      <span>Sim, Sair</span>
                    )}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          </PortalModal>
        )}
      </AnimatePresence>

      {/* Video Presentation Modal */}
      <PresentationVideoModal
        user={user}
        isOpen={showPresentationVideoModal}
        onClose={() => setShowPresentationVideoModal(false)}
        onUserUpdate={handleUserUpdate}
      />

      {/* Official Android App Download Modal (Requirements 3 & 4) */}
      <AndroidDownloadModal
        isOpen={showAndroidDownloadModal}
        onClose={() => setShowAndroidDownloadModal(false)}
        user={user}
        isPostRegistration={isPostRegistrationDownload}
        onContinueToDashboard={() => setShowAndroidDownloadModal(false)}
      />
    </div>
    </ActiveBancaProvider>
  );
}

// Nova atualização para forçar sincronização com o GitHub - Wed Jul 22 07:48:38 AM UTC 2026
