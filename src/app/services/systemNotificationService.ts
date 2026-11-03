import { User, Debt, Product, RewardItem } from "../types";
import { safeLocalStorage } from "../lib/safeStorage";
import { db as dexieDb } from "../db/db";
import { safeParseDate, safeToISOString } from "../lib/dateUtils";
import {
  doc,
  collection,
  setDoc,
  getDoc,
  query,
  where,
  updateDoc,
  onSnapshot,
  writeBatch,
  QueryDocumentSnapshot,
  arrayUnion,
  Unsubscribe,
} from "@/app/shims/firestore";
import { db as firestoreDb, getDocsWithTimeout } from "../firebase";
import { formatPartnerCurrency, normalizeCurrencyCode } from "./partnerService";

const NOTIFIED_TAGS_KEY = "minha_banca_notified_system_tags_v2";
const READ_NOTIFS_KEY = "minha_banca_read_notifications_v2";

export interface SystemNotificationItem {
  id: string;
  targetUserUid: string;
  targetRole?: string;
  title: string;
  body: string;
  type: string;
  category:
    "vendas" | "dividas" | "pagamentos" | "lilas" | "comissoes" | "saques" | "estoque" | "sistema";
  tag?: string;
  read: boolean;
  readAt?: string | null;
  delivered: boolean;
  osNotified: boolean;
  osNotifiedAt?: string | null;
  createdAt: string;
  receiptId?: string;
  withdrawalId?: string;
  rewardId?: string;
  debtId?: number | string;
  productId?: number | string;
  amount?: number;
  currency?: string;
  userName?: string;
  userPhone?: string;
  actionTab?:
    | "dividas"
    | "estoque"
    | "historico"
    | "vendas"
    | "configuracoes"
    | "parceiros"
    | "lilas"
    | "administracao";
  [key: string]: any;
}

// ----------------------------------------------------------------------------
// Stable Deterministic ID Generator (Idempotency Key)
// ----------------------------------------------------------------------------
export function getStableNotificationId(prefix: string, entityId: any, extra?: any): string {
  const p = String(prefix || "")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_");
  const e = String(entityId || "")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_");
  const ex =
    extra !== undefined && extra !== null && String(extra).trim() !== ""
      ? `_${String(extra)
          .toLowerCase()
          .replace(/[^a-z0-9_]/g, "_")}`
      : "";
  return `notif_${p}_${e}${ex}`;
}

// ----------------------------------------------------------------------------
// Read notifications cache storage helpers
// ----------------------------------------------------------------------------
export function getReadNotificationIds(userUid?: string): Set<string> {
  try {
    const key = userUid ? `${READ_NOTIFS_KEY}_${userUid}` : READ_NOTIFS_KEY;
    const raw = safeLocalStorage.getItem(key);
    if (!raw) {
      // Fallback to legacy key if exists
      const legacyRaw = safeLocalStorage.getItem(
        userUid
          ? `minha_banca_read_notifications_v1_${userUid}`
          : "minha_banca_read_notifications_v1",
      );
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        return new Set<string>(Array.isArray(parsed) ? parsed : []);
      }
      return new Set<string>();
    }
    const parsed = JSON.parse(raw);
    return new Set<string>(Array.isArray(parsed) ? parsed : []);
  } catch (e) {
    return new Set<string>();
  }
}

export function saveReadNotificationIds(idsSet: Set<string>, userUid?: string): void {
  try {
    const arr = Array.from(idsSet);
    const key = userUid ? `${READ_NOTIFS_KEY}_${userUid}` : READ_NOTIFS_KEY;
    safeLocalStorage.setItem(key, JSON.stringify(arr));

    // Also save to Dexie local cache
    dexieDb.users
      .toArray()
      .then((users) => {
        const targetUser = userUid ? users.find((u) => u.firebaseUid === userUid) : users[0];
        if (targetUser && targetUser.id) {
          dexieDb.users.update(targetUser.id, { readNotifications: arr, updatedAt: Date.now() });
        }
      })
      .catch((e) =>
        console.warn("[SystemNotification] Failed to save readNotifications to dexie", e),
      );

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("minha_banca_notifications_read_updated", { detail: arr }),
      );
    }
  } catch (e) {
    console.error("[SystemNotification] Failed to save read notification IDs", e);
  }
}

// ----------------------------------------------------------------------------
// Mark Notifications as Read in Firebase (Synced across all devices)
// ----------------------------------------------------------------------------
export async function markNotificationsAsReadInFirebase(
  notificationIds: string[],
  userUid?: string,
): Promise<void> {
  if (!notificationIds || notificationIds.length === 0) return;

  const nowISO = new Date().toISOString();
  const currentSet = getReadNotificationIds(userUid);
  notificationIds.forEach((id) => currentSet.add(id));

  // 1. Immediate local cache update
  saveReadNotificationIds(currentSet, userUid);

  // 2. Persist to Firestore system_notifications docs
  try {
    const batch = writeBatch(firestoreDb);
    let count = 0;
    for (const id of notificationIds) {
      if (!id) continue;
      const notifRef = doc(firestoreDb, "system_notifications", id);
      batch.update(notifRef, {
        read: true,
        readAt: nowISO,
      });
      count++;
      if (count >= 400) break; // Firestore limit per batch is 500
    }
    if (count > 0) {
      await batch.commit();
    }
  } catch (err) {
    console.warn("[SystemNotification] Batch update in Firestore non-fatal issue:", err);
  }

  // 3. Persist to User document in Firestore if userUid is provided
  if (userUid && userUid !== "ADMIN") {
    try {
      const userRef = doc(firestoreDb, "users", userUid);
      await updateDoc(userRef, {
        readNotifications: arrayUnion(...notificationIds),
      });
    } catch (uErr) {
      // Non-fatal if user doc doesn't exist yet or offline
    }
  }
}

export async function deleteUserSystemNotifications(userUid: string): Promise<void> {
  if (!userUid) return;
  const snapshot = await getDocsWithTimeout(
    query(collection(firestoreDb, "system_notifications"), where("targetUserUid", "==", userUid)),
    10000,
  );
  if (!snapshot || snapshot.empty) return;

  const batch = writeBatch(firestoreDb);
  snapshot.docs.forEach((notificationDoc: QueryDocumentSnapshot) =>
    batch.delete(notificationDoc.ref),
  );
  await batch.commit();

  saveReadNotificationIds(new Set(), userUid);
  cachedNotifications = cachedNotifications.filter((item) => item.targetUserUid !== userUid);
  subscribers.forEach((subscriber) => subscriber(cachedNotifications));
}

export function markNotificationAsRead(id: string, userUid?: string): Set<string> {
  markNotificationsAsReadInFirebase([id], userUid).catch(() => {});
  const current = getReadNotificationIds(userUid);
  current.add(id);
  return current;
}

export function markAllNotificationsAsRead(allIds: string[], userUid?: string): Set<string> {
  markNotificationsAsReadInFirebase(allIds, userUid).catch(() => {});
  const current = getReadNotificationIds(userUid);
  allIds.forEach((id) => current.add(id));
  return current;
}

// ----------------------------------------------------------------------------
// OS Push / Banner Notification Helpers
// ----------------------------------------------------------------------------
function getNotifiedTags(): Record<string, number> {
  try {
    const raw = safeLocalStorage.getItem(NOTIFIED_TAGS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveNotifiedTag(tag: string) {
  try {
    const tags = getNotifiedTags();
    tags[tag] = Date.now();
    safeLocalStorage.setItem(NOTIFIED_TAGS_KEY, JSON.stringify(tags));
  } catch (e) {
    console.error("[SystemNotification] Failed to save notification tag:", e);
  }
}

export function hasBeenNotifiedRecently(tag: string, cooldownMs = 12 * 60 * 60 * 1000): boolean {
  const tags = getNotifiedTags();
  const lastTime = tags[tag];
  if (!lastTime) return false;
  return Date.now() - lastTime < cooldownMs;
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "denied";
  }
  if (Notification.permission === "granted") {
    return "granted";
  }
  if (Notification.permission !== "denied") {
    const res = await Notification.requestPermission();
    return res;
  }
  return Notification.permission;
}

export async function sendSystemNotification(options: {
  title: string;
  body: string;
  tag: string;
  icon?: string;
  url?: string;
}): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !("Notification" in window) ||
    Notification.permission !== "granted"
  ) {
    return false;
  }

  if (hasBeenNotifiedRecently(options.tag)) {
    return false;
  }

  const iconUrl = options.icon || "/icons/icon-192.png";
  const notificationOptions: NotificationOptions = {
    body: options.body,
    icon: iconUrl,
    badge: "/favicon-32x32.png",
    tag: options.tag,
    data: { url: options.url || "/" },
  };

  try {
    if ("serviceWorker" in navigator) {
      try {
        const reg = await navigator.serviceWorker.ready;
        if (reg && reg.showNotification) {
          await reg.showNotification(options.title, notificationOptions);
          saveNotifiedTag(options.tag);
          return true;
        }
      } catch (err) {
        console.warn("[SystemNotification] SW ready failed, falling back:", err);
      }
    }

    // Fallback to standard web Notification constructor
    const notif = new Notification(options.title, notificationOptions);
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
    saveNotifiedTag(options.tag);
    return true;
  } catch (err) {
    console.warn("[SystemNotification] System notification trigger error:", err);
    return false;
  }
}

// ----------------------------------------------------------------------------
// Idempotent Deterministic Notification Creator
// ----------------------------------------------------------------------------
export async function createOrUpdateSystemNotification(params: {
  id: string;
  targetUserUid: string;
  title: string;
  body: string;
  type: string;
  category?:
    "vendas" | "dividas" | "pagamentos" | "lilas" | "comissoes" | "saques" | "estoque" | "sistema";
  tag?: string;
  targetRole?: string;
  receiptId?: string;
  withdrawalId?: string;
  rewardId?: string;
  debtId?: number | string;
  productId?: number | string;
  amount?: number;
  currency?: string;
  userName?: string;
  userPhone?: string;
  actionUrl?: string;
  actionTab?:
    | "dividas"
    | "estoque"
    | "historico"
    | "vendas"
    | "configuracoes"
    | "parceiros"
    | "lilas"
    | "administracao";
  metadata?: Record<string, any>;
}): Promise<void> {
  if (!params.id || !params.targetUserUid) return;

  const notifRef = doc(firestoreDb, "system_notifications", params.id);
  try {
    const existingSnap = await getDoc(notifRef);
    if (existingSnap.exists()) {
      // Document already exists! Preserve read state and osNotified!
      // Never overwrite read: true with read: false!
      const data = existingSnap.data();
      const updates: Record<string, any> = {};
      if (!data.title && params.title) updates.title = params.title;
      if (!data.body && params.body) updates.body = params.body;
      if (!data.category && params.category) updates.category = params.category;
      if (Object.keys(updates).length > 0) {
        await updateDoc(notifRef, updates);
      }
      return;
    }

    // Document does not exist: create it cleanly
    const nowISO = new Date().toISOString();
    const newDoc: SystemNotificationItem = {
      id: params.id,
      targetUserUid: params.targetUserUid,
      targetRole: params.targetRole || (params.targetUserUid === "ADMIN" ? "admin" : "user"),
      title: params.title,
      body: params.body,
      type: params.type,
      category: params.category || "sistema",
      tag: params.tag || params.id,
      read: false,
      readAt: null,
      delivered: true,
      osNotified: false,
      osNotifiedAt: null,
      createdAt: nowISO,
      ...(params.receiptId ? { receiptId: params.receiptId } : {}),
      ...(params.withdrawalId ? { withdrawalId: params.withdrawalId } : {}),
      ...(params.rewardId ? { rewardId: params.rewardId } : {}),
      ...(params.debtId !== undefined ? { debtId: params.debtId } : {}),
      ...(params.productId !== undefined ? { productId: params.productId } : {}),
      ...(params.amount !== undefined ? { amount: params.amount } : {}),
      ...(params.currency ? { currency: params.currency } : {}),
      ...(params.userName ? { userName: params.userName } : {}),
      ...(params.userPhone ? { userPhone: params.userPhone } : {}),
      ...(params.actionUrl ? { actionUrl: params.actionUrl } : {}),
      ...(params.actionTab ? { actionTab: params.actionTab } : {}),
      ...(params.metadata || {}),
    };

    await setDoc(notifRef, newDoc);

    // Notify local in-memory listeners
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("minha_banca_system_notification_added", { detail: newDoc }),
      );
    }
  } catch (err) {
    console.warn(`[SystemNotification] Could not create notification ${params.id}:`, err);
  }
}

// ----------------------------------------------------------------------------
// Realtime Sync Engine & Subscribers Manager
// ----------------------------------------------------------------------------
type NotificationsCallback = (items: SystemNotificationItem[]) => void;
const subscribers = new Set<NotificationsCallback>();
let cachedNotifications: SystemNotificationItem[] = [];
let activeListenerUnsub: Unsubscribe | null = null;
let activeListenerKey = "";

export function subscribeToSystemNotifications(
  userUid: string,
  isAdminUser: boolean,
  callback: NotificationsCallback,
): () => void {
  subscribers.add(callback);
  // Emit current cache immediately
  if (cachedNotifications.length > 0) {
    callback(cachedNotifications);
  }

  // Ensure listener is running
  startSystemNotificationRealtimeSync(userUid, isAdminUser);

  return () => {
    subscribers.delete(callback);
  };
}

export function startSystemNotificationRealtimeSync(userUid: string, isAdminUser: boolean = false) {
  if (!userUid) return;

  const listenerKey = `${userUid}_${isAdminUser}`;
  if (activeListenerKey === listenerKey && activeListenerUnsub) {
    return; // Already listening to the exact same user
  }

  // Clean up previous listener if user changed
  if (activeListenerUnsub) {
    try {
      activeListenerUnsub();
    } catch (e) {}
    activeListenerUnsub = null;
  }

  activeListenerKey = listenerKey;
  let isInitialSnapshot = true;

  try {
    // Listen for notifications targeted at userUid OR all ADMINs
    const targetUids = isAdminUser ? [userUid, "ADMIN", "admin"] : [userUid, "all"];
    const qUserNotifs = query(
      collection(firestoreDb, "system_notifications"),
      where("targetUserUid", "in", targetUids),
    );

    activeListenerUnsub = onSnapshot(
      qUserNotifs,
      (snapshot) => {
        const items: SystemNotificationItem[] = [];
        const userReadSet = getReadNotificationIds(userUid);

        snapshot.forEach((docSnap) => {
          const raw = docSnap.data() as any;
          const id = docSnap.id || raw.id;
          const isRead = raw.read === true || userReadSet.has(id);

          items.push({
            id,
            targetUserUid: raw.targetUserUid || raw.targetUserId || userUid,
            targetRole: raw.targetRole,
            title: raw.title || "Notificação",
            body: raw.body || raw.message || "",
            type: raw.type || "info",
            category: raw.category || "sistema",
            tag: raw.tag || id,
            read: isRead,
            readAt: raw.readAt || (isRead ? raw.createdAt : null),
            delivered: raw.delivered ?? true,
            osNotified: raw.osNotified ?? true,
            osNotifiedAt: raw.osNotifiedAt || null,
            createdAt: raw.createdAt || new Date().toISOString(),
            receiptId: raw.receiptId,
            withdrawalId: raw.withdrawalId,
            rewardId: raw.rewardId,
            debtId: raw.debtId,
            productId: raw.productId,
            amount: raw.amount,
            currency: raw.currency,
            userName: raw.userName,
            userPhone: raw.userPhone,
            actionUrl: raw.actionUrl,
            actionTab: raw.actionTab,
          });
        });

        // Sort newest first
        items.sort((a, b) => {
          const timeA = new Date(a.createdAt).getTime() || 0;
          const timeB = new Date(b.createdAt).getTime() || 0;
          return timeB - timeA;
        });

        cachedNotifications = items;
        subscribers.forEach((cb) => {
          try {
            cb(items);
          } catch (e) {
            console.warn("[SystemNotification] Subscriber error:", e);
          }
        });

        // Handle OS bar notification only for genuine new additions during active session!
        if (!isInitialSnapshot) {
          snapshot.docChanges().forEach((change) => {
            if (change.type === "added") {
              const notif = change.doc.data() as any;
              const notifId = change.doc.id;
              const tag = notif.tag || `sys-notif-${notifId}`;
              const createdTime = new Date(notif.createdAt).getTime() || 0;
              const isVeryRecent = Date.now() - createdTime < 5 * 60 * 1000;

              // Only fire OS push/banner if unread, not already notified to OS, and recent!
              if (
                !notif.read &&
                !notif.osNotified &&
                isVeryRecent &&
                !hasBeenNotifiedRecently(tag)
              ) {
                sendSystemNotification({
                  title: notif.title || "Minha Banca",
                  body: notif.body || notif.message || "Nova notificação",
                  tag,
                  url: notif.actionUrl || "/",
                }).then((sent) => {
                  if (sent) {
                    // Mark osNotified in Firestore so it's never re-sent across reloads/reinstalls!
                    updateDoc(doc(firestoreDb, "system_notifications", notifId), {
                      osNotified: true,
                      osNotifiedAt: new Date().toISOString(),
                    }).catch(() => {});
                  }
                });
              }
            }
          });
        }

        isInitialSnapshot = false;
      },
      (err) => {
        console.warn("[SystemNotification] Listener issue:", err);
      },
    );
  } catch (err) {
    console.warn("[SystemNotification] Failed to start listener:", err);
  }
}

// ----------------------------------------------------------------------------
// Operational Checker (Debts & Stock) with Persistent Deterministic IDs
// ----------------------------------------------------------------------------
export async function checkAndTriggerSystemNotifications(
  debts: Debt[],
  products: Product[],
  user?: User,
) {
  if (!user?.firebaseUid) return;
  const userUid = user.firebaseUid;
  const currencySymbol = user.country === "BR" ? "R$" : "MT";

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayStr = safeToISOString(today).slice(0, 10);

  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  // 1. Check Debts
  if (debts && debts.length > 0) {
    for (const d of debts) {
      if (!d.dueDate || d.status === "paid" || (d as any).deleted) continue;
      const remaining = Math.max(0, d.totalAmount - d.amountPaid);
      if (remaining <= 0) continue;

      const dDate = safeParseDate(d.dueDate);
      if (!dDate) continue;
      dDate.setHours(0, 0, 0, 0);

      const formattedAmount = `${remaining.toLocaleString("pt-MZ")} ${currencySymbol}`;

      if (dDate < today) {
        const daysOverdue = Math.floor((today.getTime() - dDate.getTime()) / (1000 * 60 * 60 * 24));
        const stableId = getStableNotificationId("debt_overdue", d.id ?? 0, todayStr);
        await createOrUpdateSystemNotification({
          id: stableId,
          targetUserUid: userUid,
          title: "🚨 Dívida Vencida (Atraso)!",
          body: `O fiado de ${d.customerName} (${formattedAmount}) está em atraso há ${daysOverdue} dia(s).`,
          type: "debt_overdue",
          category: "dividas",
          tag: stableId,
          debtId: d.id,
          amount: remaining,
          actionTab: "dividas",
        });
      } else if (dDate.getTime() === today.getTime()) {
        const stableId = getStableNotificationId("debt_today", d.id ?? 0, todayStr);
        await createOrUpdateSystemNotification({
          id: stableId,
          targetUserUid: userUid,
          title: "⏰ Dívida Vence Hoje!",
          body: `Lembrete: O fiado de ${d.customerName} (${formattedAmount}) vence HOJE.`,
          type: "debt_due_today",
          category: "dividas",
          tag: stableId,
          debtId: d.id,
          amount: remaining,
          actionTab: "dividas",
        });
      } else if (dDate.getTime() === tomorrow.getTime()) {
        const stableId = getStableNotificationId("debt_tomorrow", d.id ?? 0, todayStr);
        await createOrUpdateSystemNotification({
          id: stableId,
          targetUserUid: userUid,
          title: "📅 Dívida Vence Amanhã",
          body: `Atenção: O fiado de ${d.customerName} (${formattedAmount}) vence amanhã.`,
          type: "debt_due_tomorrow",
          category: "dividas",
          tag: stableId,
          debtId: d.id,
          amount: remaining,
          actionTab: "dividas",
        });
      }
    }
  }

  // 2. Check Stock
  if (products && products.length > 0) {
    for (const p of products) {
      if ((p as any).deleted) continue;
      const threshold = p.minStock !== undefined && p.minStock !== null ? p.minStock : 5;

      if (p.quantity <= 0) {
        const stableId = getStableNotificationId("stock_out", p.id ?? 0, String(p.quantity));
        await createOrUpdateSystemNotification({
          id: stableId,
          targetUserUid: userUid,
          title: "⚠️ Produto Esgotado!",
          body: `O produto "${p.name}" ficou sem estoque! Reponha imediatamente.`,
          type: "product_out_of_stock",
          category: "estoque",
          tag: stableId,
          productId: p.id,
          actionTab: "estoque",
        });
      } else if (p.quantity <= threshold) {
        const stableId = getStableNotificationId("stock_low", p.id ?? 0, String(p.quantity));
        await createOrUpdateSystemNotification({
          id: stableId,
          targetUserUid: userUid,
          title: "📦 Nível de Estoque Baixo",
          body: `"${p.name}" tem apenas ${p.quantity} ${p.unit}(s) restante(s).`,
          type: "product_low_stock",
          category: "estoque",
          tag: stableId,
          productId: p.id,
          actionTab: "estoque",
        });
      }
    }
  }
}

// ============================================================================
// 1. ADMIN NOTIFICATION DISPATCHERS (Using Stable Deterministic IDs)
// ============================================================================

export async function notifyAdminNewUserRegistered(newUser: Partial<User>) {
  if (!newUser) return;
  const userUid = newUser.firebaseUid || newUser.id || newUser.phone || "novoutilizador";
  const stableId = getStableNotificationId("new_user", userUid);

  const name = newUser.fullName || newUser.shopName || "Novo utilizador";
  const countryLabel = newUser.country === "BR" ? "Brasil 🇧🇷" : "Moçambique 🇲🇿";
  const bodyText = `Nova conta criada! ${name} acabou de se registar no Minha Banca (${countryLabel}).`;

  await createOrUpdateSystemNotification({
    id: stableId,
    targetUserUid: "ADMIN",
    targetRole: "admin",
    title: "👤 Nova Conta Criada!",
    body: bodyText,
    type: "new_user",
    category: "sistema",
    tag: stableId,
  });
}

export async function notifyAdminNewReceiptUploaded(receipt: {
  id: string;
  userName?: string;
  userPhone?: string;
  amount: number;
  currency?: string;
  planName?: string;
}) {
  const stableId = getStableNotificationId("receipt_new", receipt.id);
  const curr = receipt.currency || "MT";
  const bodyText = `Novo comprovativo recebido. Um pagamento de ${receipt.amount} ${curr} enviado por ${receipt.userName || receipt.userPhone || "Cliente"} aguarda verificação.`;

  await createOrUpdateSystemNotification({
    id: stableId,
    targetUserUid: "ADMIN",
    targetRole: "admin",
    title: "💳 Novo Comprovativo Recebido",
    body: bodyText,
    type: "new_receipt",
    category: "pagamentos",
    tag: stableId,
    receiptId: receipt.id,
    amount: receipt.amount,
    currency: curr,
    userName: receipt.userName,
    userPhone: receipt.userPhone,
  });
}

export async function notifyAdminIaApprovedReceipt(receipt: {
  id: string;
  userName?: string;
  userPhone?: string;
  amount: number;
  currency?: string;
  autoActivated?: boolean;
}) {
  const stableId = getStableNotificationId("receipt_ia_approved", receipt.id);
  const curr = receipt.currency || "MT";
  const actionStatus = receipt.autoActivated
    ? "A conta foi ativada automaticamente."
    : "Ainda é necessária uma validação final do administrador.";

  const bodyText = `Comprovativo aprovado pela IA. O pagamento de ${receipt.amount} ${curr} de ${receipt.userName || "Cliente"} foi validado. ${actionStatus}`;

  await createOrUpdateSystemNotification({
    id: stableId,
    targetUserUid: "ADMIN",
    targetRole: "admin",
    title: "🤖 Comprovativo Aprovado pela IA",
    body: bodyText,
    type: "ia_approved",
    category: "pagamentos",
    tag: stableId,
    receiptId: receipt.id,
    amount: receipt.amount,
    currency: curr,
    userName: receipt.userName,
    userPhone: receipt.userPhone,
  });
}

export async function notifyAdminIaRejectedReceipt(
  receipt: {
    id: string;
    userName?: string;
    userPhone?: string;
    amount?: number;
    currency?: string;
  },
  realReason: string,
) {
  const stableId = getStableNotificationId("receipt_ia_rejected", receipt.id);
  const reasonText = realReason ? realReason.trim() : "Não atende aos critérios exigidos do plano.";
  const bodyText = `Comprovativo rejeitado pela IA. Motivo: ${reasonText}`;

  await createOrUpdateSystemNotification({
    id: stableId,
    targetUserUid: "ADMIN",
    targetRole: "admin",
    title: "⚠️ Comprovativo Rejeitado pela IA",
    body: bodyText,
    type: "ia_rejected",
    category: "pagamentos",
    tag: stableId,
    receiptId: receipt.id,
    userName: receipt.userName,
    userPhone: receipt.userPhone,
  });
}

export async function notifyAdminPaymentConfirmedAndActivated(
  receiptId: string,
  user: Partial<User>,
) {
  const stableId = getStableNotificationId("payment_confirmed", receiptId);
  const userName = user.fullName || user.shopName || user.phone || "Cliente";
  const bodyText = `Pagamento confirmado! A conta de ${userName} foi ativada com sucesso.`;

  await createOrUpdateSystemNotification({
    id: stableId,
    targetUserUid: "ADMIN",
    targetRole: "admin",
    title: "✅ Pagamento Confirmado e Conta Ativada",
    body: bodyText,
    type: "payment_confirmed",
    category: "pagamentos",
    tag: stableId,
    receiptId,
  });
}

// ============================================================================
// 2. PARTNER / REFERRER NOTIFICATION DISPATCHERS
// ============================================================================

export async function notifyReferrerInviteeSignedUp(
  partnerUid: string,
  inviteeUser: Partial<User>,
) {
  if (!partnerUid) return;
  const inviteeUid = inviteeUser.firebaseUid || inviteeUser.id || inviteeUser.phone || "convidado";
  const stableId = getStableNotificationId("referral_signup", partnerUid, inviteeUid);

  const inviteeName = inviteeUser.fullName || inviteeUser.shopName || "Convidado";
  const bodyText = `Boa notícia! O seu convidado ${inviteeName} criou uma conta no Minha Banca com sucesso.`;

  await createOrUpdateSystemNotification({
    id: stableId,
    targetUserUid: partnerUid,
    title: "🎉 Novo Convidado Registado!",
    body: bodyText,
    type: "referral_signup",
    category: "comissoes",
    tag: stableId,
    actionTab: "parceiros",
  });
}

export async function notifyPartnerFirstPaymentApproved(
  partnerUid: string,
  inviteeName: string,
  paymentAmount: number,
  rewardAmount: number,
  currencyCode: string,
  rewardId?: string,
) {
  if (!partnerUid) return;
  const stableId = getStableNotificationId(
    "reward_first",
    rewardId || `${partnerUid}_${inviteeName}_${paymentAmount}`,
  );

  const paymentFormatted = formatPartnerCurrency(paymentAmount, currencyCode);
  const rewardFormatted = formatPartnerCurrency(rewardAmount, currencyCode);

  const bodyText = `Parabéns! O seu convidado ${inviteeName} teve um pagamento aprovado de ${paymentFormatted}. Você ganhou uma comissão de ${rewardFormatted}, que ficará disponível após o período de espera de 24h.`;

  await createOrUpdateSystemNotification({
    id: stableId,
    targetUserUid: partnerUid,
    title: "🎉 Parabéns! Comissão Gerada",
    body: bodyText,
    type: "partner_reward",
    category: "comissoes",
    tag: stableId,
    rewardId,
    amount: rewardAmount,
    currency: currencyCode,
    actionTab: "parceiros",
  });
}

export async function notifyPartnerRenewalPaymentApproved(
  partnerUid: string,
  inviteeName: string,
  paymentAmount: number,
  rewardAmount: number,
  currencyCode: string,
  rewardId?: string,
) {
  if (!partnerUid) return;
  const stableId = getStableNotificationId(
    "reward_renewal",
    rewardId || `${partnerUid}_${inviteeName}_${paymentAmount}`,
  );

  const paymentFormatted = formatPartnerCurrency(paymentAmount, currencyCode);
  const rewardFormatted = formatPartnerCurrency(rewardAmount, currencyCode);

  const bodyText = `Parabéns! O seu convidado ${inviteeName} teve uma renovação aprovada de ${paymentFormatted}. Você ganhou uma comissão de ${rewardFormatted} (20%), que ficará disponível após o período de espera de 24h.`;

  await createOrUpdateSystemNotification({
    id: stableId,
    targetUserUid: partnerUid,
    title: "🔄 Comissão de Renovação Gerada",
    body: bodyText,
    type: "partner_reward",
    category: "comissoes",
    tag: stableId,
    rewardId,
    amount: rewardAmount,
    currency: currencyCode,
    actionTab: "parceiros",
  });
}

// ============================================================================
// 3. WITHDRAWAL NOTIFICATION DISPATCHERS
// ============================================================================

export async function notifyAdminWithdrawalRequested(
  partnerName: string,
  amount: number,
  currencyCode: string,
  withdrawalId: string,
  paymentMethod?: string,
) {
  const stableId = getStableNotificationId("wd_req", withdrawalId);
  const amountFormatted = formatPartnerCurrency(amount, currencyCode);
  const methodLabel =
    paymentMethod === "pix"
      ? " via Pix"
      : paymentMethod === "mpesa"
        ? " via M-Pesa"
        : paymentMethod === "emola"
          ? " via e-Mola"
          : "";
  const bodyText = `${partnerName} solicitou um saque de ${amountFormatted}${methodLabel}. O saque está pendente de pagamento.`;

  await createOrUpdateSystemNotification({
    id: stableId,
    targetUserUid: "ADMIN",
    targetRole: "admin",
    title: "💸 Nova Solicitação de Saque",
    body: bodyText,
    type: "withdrawal_request",
    category: "saques",
    withdrawalId,
    tag: stableId,
    amount,
    currency: currencyCode,
  });
}

export async function notifyPartnerWithdrawalApproved(
  partnerUid: string,
  amount: number,
  currencyCode: string,
  withdrawalId: string,
) {
  if (!partnerUid) return;
  const stableId = getStableNotificationId("wd_appr", withdrawalId);
  const amountFormatted = formatPartnerCurrency(amount, currencyCode);
  const bodyText = `Seu saque de ${amountFormatted} foi pago com sucesso.`;

  await createOrUpdateSystemNotification({
    id: stableId,
    targetUserUid: partnerUid,
    title: "✅ Saque Pago",
    body: bodyText,
    type: "withdrawal_approved",
    category: "saques",
    withdrawalId,
    tag: stableId,
    amount,
    currency: currencyCode,
    actionTab: "parceiros",
  });
}

export async function notifyPartnerWithdrawalRejected(
  partnerUid: string,
  amount: number,
  currencyCode: string,
  reason: string,
  withdrawalId: string,
) {
  if (!partnerUid) return;
  const stableId = getStableNotificationId("wd_rej", withdrawalId);
  const amountFormatted = formatPartnerCurrency(amount, currencyCode);
  const reasonText = reason ? reason.trim() : "Dados de pagamento inconsistentes";
  const bodyText = `Seu saque de ${amountFormatted} foi rejeitado. Motivo: ${reasonText}. O valor retornou ao seu saldo disponível.`;

  await createOrUpdateSystemNotification({
    id: stableId,
    targetUserUid: partnerUid,
    title: "⚠️ Solicitação de Saque Rejeitada",
    body: bodyText,
    type: "withdrawal_rejected",
    category: "saques",
    withdrawalId,
    tag: stableId,
    amount,
    currency: currencyCode,
    actionTab: "parceiros",
  });
}

// ============================================================================
// 4. COMMISSIONS RELEASE ENGINE
// ============================================================================

export async function checkAndReleasePendingCommissions(): Promise<number> {
  const nowISO = new Date().toISOString();
  let releasedCount = 0;

  try {
    const qPending = query(collection(firestoreDb, "rewards"), where("status", "==", "pendente"));
    const snap = await getDocsWithTimeout(qPending, 6000);
    if (!snap || snap.empty) return 0;

    for (const docSnap of snap.docs) {
      const reward = { id: docSnap.id, ...docSnap.data() } as RewardItem;
      if (reward.unlockAt && reward.unlockAt <= nowISO) {
        // Transition reward status to 'disponivel'
        await updateDoc(doc(firestoreDb, "rewards", reward.id), {
          status: "disponivel",
          unlockedAt: nowISO,
        });

        releasedCount++;

        // Dispatch individual notification for this specific commission item with stable ID
        const partnerUid = reward.partnerUid;
        if (partnerUid) {
          const currCode = normalizeCurrencyCode(reward.currencyCode || reward.currency);
          const amountFormatted = formatPartnerCurrency(reward.rewardAmount, currCode);
          const stableId = getStableNotificationId("reward_unlocked", reward.id);
          const bodyText = `Boa notícia! Os seus ${amountFormatted} de comissão já estão disponíveis para saque.`;

          await createOrUpdateSystemNotification({
            id: stableId,
            targetUserUid: partnerUid,
            title: "💰 Comissão Disponível para Saque! 🎉",
            body: bodyText,
            type: "reward_unlocked",
            category: "comissoes",
            rewardId: reward.id,
            tag: stableId,
            amount: reward.rewardAmount,
            currency: currCode,
            actionTab: "parceiros",
          });
        }
      }
    }
  } catch (err) {
    console.warn("[SystemNotification] Error in checkAndReleasePendingCommissions:", err);
  }

  return releasedCount;
}
