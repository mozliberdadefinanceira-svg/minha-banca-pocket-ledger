import { db as firestoreDb, getCanonicalUid, getDocWithTimeout } from "../firebase";
import {
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
} from "@/app/shims/firestore";
import { db as dexieDb } from "../db/db";
import {
  User,
  Banca,
  BancaMembership,
  BancaInvitation,
  MemberPermissions,
  FinancialLog,
} from "../types";
import { safeLocalStorage } from "../lib/safeStorage";
import { normalizePhone, getPhoneVariations } from "../lib/pinUtils";
import { getPlanLimits, getSubscriptionDetails } from "./subscriptionUtils";
import { isAdmin } from "./subscriptionService";
import { supabase } from "@/integrations/supabase/client";
import { withNetworkTimeout } from "../lib/networkTimeout";

async function runTeamAction<T>(action: string, payload: Record<string, unknown>): Promise<T> {
  const { data, error } = await withNetworkTimeout(
    supabase.rpc("app_team_action", { _action: action, _payload: payload as any }),
  );
  if (error) {
    const message = String(error.message || "Não foi possível concluir a ação.");
    if (/fetch|network|failed to fetch/i.test(message)) {
      throw new Error("Sem internet. Ligue-se à internet para concluir esta ação de equipa.");
    }
    throw new Error(message.replace(/^P0001:\s*/, ""));
  }
  return data as T;
}

export function isInvitationPending(invitation: BancaInvitation): boolean {
  if (invitation.status !== "pending") return false;
  if (!invitation.expiresAt) return true;
  const expiry = new Date(invitation.expiresAt).getTime();
  return Number.isFinite(expiry) && expiry > Date.now();
}

export function getInvitationShareUrl(invitation: BancaInvitation): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://minha-banca-app.lovable.app";
  return `${origin}/?invite=${encodeURIComponent(invitation.id)}`;
}

export function getInvitationWhatsAppUrl(invitation: BancaInvitation): string {
  const phone = invitation.targetPhone.replace(/\D/g, "");
  const text = `${invitation.ownerName} convidou você para gerir a banca "${invitation.bancaName}" no Minha Banca. Entre ou crie a sua conta com este telefone e aceite o convite: ${getInvitationShareUrl(invitation)}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

/**
 * Sanitizes object by removing any undefined keys recursively before sending to Firestore
 */
function cleanForFirestore<T extends Record<string, any>>(obj: T): T {
  const result: any = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      if (
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        !(value instanceof Date)
      ) {
        result[key] = cleanForFirestore(value);
      } else {
        result[key] = value;
      }
    }
  }
  return result;
}

export const DEFAULT_OWNER_PERMISSIONS: MemberPermissions = {
  canSell: true,
  canViewStock: true,
  canAddProduct: true,
  canEditProduct: true,
  canDeleteProduct: true,
  canChangeStock: true,
  canReplenishStock: true,
  canAdjustStock: true,
  canViewDebts: true,
  canManageDebts: true,
  canCreateDebt: true,
  canReceiveDebtPayment: true,
  canViewProfit: true,
  canViewPotentialProfit: true,
  canDeposit: true,
  canWithdraw: true,
  canWithdrawDeposit: true,
  canViewHistory: true,
  canEditSettings: true,
  canManageMembers: true,
};

export const DEFAULT_MANAGER_PERMISSIONS: MemberPermissions = {
  canSell: true,
  canViewStock: true,
  canAddProduct: true,
  canEditProduct: true,
  canDeleteProduct: true,
  canChangeStock: true,
  canReplenishStock: true,
  canAdjustStock: true,
  canViewDebts: true,
  canManageDebts: true,
  canCreateDebt: true,
  canReceiveDebtPayment: true,
  canViewProfit: true,
  canViewPotentialProfit: true,
  canDeposit: true,
  canWithdraw: true,
  canWithdrawDeposit: true,
  canViewHistory: true,
  canEditSettings: false,
  canManageMembers: false,
};

export const DEFAULT_EMPLOYEE_PERMISSIONS: MemberPermissions = {
  canSell: true,
  canViewStock: true,
  canAddProduct: false,
  canEditProduct: false,
  canDeleteProduct: false,
  canChangeStock: true,
  canReplenishStock: true,
  canAdjustStock: true,
  canViewDebts: true,
  canManageDebts: true,
  canCreateDebt: true,
  canReceiveDebtPayment: true,
  canViewProfit: false,
  canViewPotentialProfit: false,
  canDeposit: true,
  canWithdraw: false,
  canWithdrawDeposit: false,
  canViewHistory: true,
  canEditSettings: false,
  canManageMembers: false,
};

const ACTIVE_BANCA_KEY = "minha_banca_active_banca_id";

/**
 * Sanitizes and enforces logical permission dependencies:
 * - Explicit history permission is preserved.
 * - If canViewStock is false, all stock management sub-permissions and potential profit on stock are forced to false.
 * - If canViewDebts is false, all debt sub-permissions are forced to false.
 * - Lucro Realizado (canViewProfit) and Lucro Potencial (canViewPotentialProfit) are completely independent.
 */
export function sanitizePermissions(p?: Partial<MemberPermissions> | null): MemberPermissions {
  const base: MemberPermissions = {
    ...DEFAULT_EMPLOYEE_PERMISSIONS,
    ...p,
  };

  // Explicit history access is chosen by the owner.

  // Rule 2: Logical Stock Dependencies
  if (!base.canViewStock) {
    base.canAddProduct = false;
    base.canEditProduct = false;
    base.canDeleteProduct = false;
    base.canChangeStock = false;
    base.canReplenishStock = false;
    base.canAdjustStock = false;
    base.canViewPotentialProfit = false;
  }

  // Rule 2: Logical Debt Dependencies
  if (!base.canViewDebts) {
    base.canManageDebts = false;
    base.canCreateDebt = false;
    base.canReceiveDebtPayment = false;
  }

  // Cash movement dependencies
  if (!base.canWithdrawDeposit) {
    base.canWithdraw = false;
    base.canDeposit = false;
  }

  return base;
}

/**
 * Gets the current active banca ID from localStorage or derives from user
 */
export function getActiveBancaId(user?: User | null): string {
  if (typeof window !== "undefined") {
    if (user?.firebaseUid) {
      const userKey = `${ACTIVE_BANCA_KEY}_${user.firebaseUid}`;
      const savedUserBanca = safeLocalStorage.getItem(userKey);
      if (savedUserBanca && savedUserBanca.trim()) {
        return savedUserBanca.trim();
      }
    }
    const saved = safeLocalStorage.getItem(ACTIVE_BANCA_KEY);
    if (saved && saved.trim()) {
      return saved.trim();
    }
  }
  return user?.firebaseUid ? `banca_${user.firebaseUid}` : "banca_default";
}

/**
 * Sets the active banca in localStorage and triggers storage/change events
 */
export function setActiveBancaId(bancaId: string, userUid?: string): void {
  if (typeof window !== "undefined") {
    safeLocalStorage.setItem(ACTIVE_BANCA_KEY, bancaId);
    if (userUid) {
      safeLocalStorage.setItem(`${ACTIVE_BANCA_KEY}_${userUid}`, bancaId);
    }
    window.dispatchEvent(new CustomEvent("banca-changed", { detail: { bancaId } }));
  }
}

/**
 * Resolves effective permissions for a user given their role/membership in the active banca
 */
export function getEffectivePermissions(
  user?: User | null,
  activeBanca?: Banca | null,
  membership?: BancaMembership | null,
): MemberPermissions {
  if (!user) return sanitizePermissions(DEFAULT_OWNER_PERMISSIONS);

  // If user is owner of the banca or in personal account mode, they have full permissions
  if (
    !activeBanca ||
    activeBanca.ownerUid === user.firebaseUid ||
    activeBanca.id === `banca_${user.firebaseUid}`
  ) {
    return sanitizePermissions(DEFAULT_OWNER_PERMISSIONS);
  }

  // If user has explicit membership, return configured permissions sanitized
  if (membership && membership.status === "active") {
    if (membership.role === "owner") return sanitizePermissions(DEFAULT_OWNER_PERMISSIONS);
    return sanitizePermissions({
      ...DEFAULT_EMPLOYEE_PERMISSIONS,
      ...membership.permissions,
    });
  }

  // No active membership means no permissions in somebody else's banca.
  return {
    ...sanitizePermissions({
      canSell: false,
      canViewStock: false,
      canViewDebts: false,
      canViewProfit: false,
      canEditSettings: false,
      canManageMembers: false,
    }),
    canViewHistory: false,
  };
}

/**
 * Subscribes to all Bancas owned by or accessible to a user
 */
export function subscribeToUserBancas(
  userUid: string,
  callback: (bancas: Banca[]) => void,
): () => void {
  if (!userUid) return () => {};

  const q = query(collection(firestoreDb, "bancas"), where("ownerUid", "==", userUid));
  const unsub = onSnapshot(
    q,
    async (snapshot) => {
      const list: Banca[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        list.push({
          id: docSnap.id,
          name: d.name || "Minha Banca",
          ownerUid: d.ownerUid,
          ownerName: d.ownerName || "",
          ownerPhone: d.ownerPhone || "",
          country: d.country || "MZ",
          phone: d.phone || "",
          address: d.address || "",
          taxId: d.taxId || "",
          receiptMessage: d.receiptMessage || "",
          logoUrl: d.logoUrl || d.bancaLogoUrl || "",
          identityColor: d.identityColor,
          ownerSubscriptionPlan: d.ownerSubscriptionPlan,
          ownerSubscriptionStatus: d.ownerSubscriptionStatus,
          ownerSubscriptionExpiresAt: d.ownerSubscriptionExpiresAt,
          ownerHasActivePlan: d.ownerHasActivePlan,
          createdAt: d.createdAt || new Date().toISOString(),
          updatedAt: d.updatedAt || Date.now(),
        });
      });

      // Update local Dexie table for instant offline access
      if (list.length > 0) {
        await dexieDb.bancas
          .bulkPut(list as any)
          .catch((e) => console.warn("Failed bulkPut bancas in Dexie:", e));
      }
      // Clean up local bancas owned by user that were removed remotely
      try {
        const localBancas = await dexieDb.bancas.where("ownerUid").equals(userUid).toArray();
        const remoteIds = new Set(list.map((b) => b.id));
        const toDelete = localBancas.filter((b) => !remoteIds.has(b.id)).map((b) => b.id);
        if (toDelete.length > 0) {
          await dexieDb.bancas.bulkDelete(toDelete);
        }
      } catch (e) {}

      callback(list);
    },
    (err) => {
      console.warn("subscribeToUserBancas snapshot error:", err);
    },
  );

  return unsub;
}

/**
 * Subscribes to all Memberships of a user (bancas where the user is an employee/manager)
 */
export function subscribeToUserMemberships(
  userUid: string,
  callback: (memberships: BancaMembership[]) => void,
): () => void {
  if (!userUid) return () => {};

  const q = query(collection(firestoreDb, "users", userUid, "memberships"));
  const unsub = onSnapshot(
    q,
    async (snapshot) => {
      const list: BancaMembership[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        list.push({
          id: docSnap.id,
          bancaId: d.bancaId,
          bancaName: d.bancaName || "Banca",
          userUid: d.userUid || userUid,
          userName: d.userName || "",
          userPhone: d.userPhone || "",
          userPhotoUrl:
            d.userPhotoUrl || d.userAvatarPhoto || d.avatarPhoto || d.photoUrl || d.photoURL || "",
          bancaLogoUrl: d.bancaLogoUrl || d.logoUrl || "",
          identityColor: d.identityColor,
          role: d.role || "employee",
          permissions: d.permissions || DEFAULT_EMPLOYEE_PERMISSIONS,
          status: d.status || "active",
          createdAt: d.createdAt || new Date().toISOString(),
          addedByUid: d.addedByUid,
          addedByName: d.addedByName,
          ownerSubscriptionPlan: d.ownerSubscriptionPlan,
          ownerSubscriptionStatus: d.ownerSubscriptionStatus,
          ownerSubscriptionExpiresAt: d.ownerSubscriptionExpiresAt,
          ownerHasActivePlan: d.ownerHasActivePlan,
          updatedAt: d.updatedAt || Date.now(),
        });
      });

      if (list.length > 0) {
        await dexieDb.memberships
          .bulkPut(list as any)
          .catch((e) => console.warn("Failed bulkPut memberships in Dexie:", e));

        // Clean up local memberships that were revoked or deleted remotely ONLY when an authoritative list was returned
        try {
          const localMemberships = await dexieDb.memberships
            .where("userUid")
            .equals(userUid)
            .toArray();
          const remoteMemIds = new Set(list.map((m) => m.id));
          const toDeleteMem = localMemberships
            .filter((m) => !remoteMemIds.has(m.id))
            .map((m) => m.id);
          if (toDeleteMem.length > 0) {
            await dexieDb.memberships.bulkDelete(toDeleteMem);
          }
        } catch (e) {}
      }

      callback(list);
    },
    (err) => {
      console.warn("subscribeToUserMemberships snapshot error:", err);
    },
  );

  return unsub;
}

/**
 * Subscribes to all members of a specific Banca
 */
export function subscribeToBancaMembers(
  bancaId: string,
  callback: (members: BancaMembership[]) => void,
): () => void {
  if (!bancaId) return () => {};

  const colRef = collection(firestoreDb, "bancas", bancaId, "memberships");
  const unsub = onSnapshot(
    colRef,
    async (snapshot) => {
      const list: BancaMembership[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        list.push({
          id: docSnap.id,
          bancaId: bancaId,
          bancaName: d.bancaName || "Banca",
          userUid: d.userUid,
          userName: d.userName || "",
          userPhone: d.userPhone || "",
          userPhotoUrl:
            d.userPhotoUrl || d.userAvatarPhoto || d.avatarPhoto || d.photoUrl || d.photoURL || "",
          bancaLogoUrl: d.bancaLogoUrl || d.logoUrl || "",
          identityColor: d.identityColor,
          role: d.role || "employee",
          permissions: d.permissions || DEFAULT_EMPLOYEE_PERMISSIONS,
          status: d.status || "active",
          createdAt: d.createdAt || new Date().toISOString(),
          addedByUid: d.addedByUid,
          addedByName: d.addedByName,
          ownerSubscriptionPlan: d.ownerSubscriptionPlan,
          ownerSubscriptionStatus: d.ownerSubscriptionStatus,
          ownerSubscriptionExpiresAt: d.ownerSubscriptionExpiresAt,
          ownerHasActivePlan: d.ownerHasActivePlan,
          updatedAt: d.updatedAt || Date.now(),
        });
      });

      callback(list);

      // Asynchronously resolve missing user profile photos from users collection if needed
      const missingPhotos = list.filter((m) => !m.userPhotoUrl && m.userUid);
      if (missingPhotos.length > 0) {
        Promise.all(
          missingPhotos.map(async (m) => {
            try {
              const uDoc = await getDocWithTimeout(doc(firestoreDb, "users", m.userUid), 3000);
              if (uDoc && uDoc.exists() && uDoc.data()?.avatarPhoto) {
                m.userPhotoUrl = uDoc.data().avatarPhoto;
              }
            } catch (e) {
              // Ignore lookup errors
            }
          }),
        ).then(() => {
          callback([...list]);
        });
      }
    },
    (err) => {
      console.warn("subscribeToBancaMembers snapshot error:", err);
    },
  );

  return unsub;
}

/**
 * Subscribes to pending invitations for a specific phone number
 */
export function subscribeToPendingInvitationsForPhone(
  phone: string,
  callback: (invitations: BancaInvitation[]) => void,
): () => void {
  if (!phone) return () => {};
  const normalized = normalizePhone(phone);

  const q = query(
    collection(firestoreDb, "invitations"),
    where("targetPhone", "==", normalized),
    where("status", "==", "pending"),
  );

  const unsub = onSnapshot(
    q,
    (snapshot) => {
      const list: BancaInvitation[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        list.push({
          id: docSnap.id,
          bancaId: d.bancaId,
          bancaName: d.bancaName || "Banca",
          ownerUid: d.ownerUid,
          ownerName: d.ownerName || "Proprietário",
          ownerPhone: d.ownerPhone || "",
          targetPhone: d.targetPhone,
          targetUid: d.targetUid,
          targetName: d.targetName,
          role: d.role || "employee",
          permissions: d.permissions || DEFAULT_EMPLOYEE_PERMISSIONS,
          status: d.status || "pending",
          expiresAt: d.expiresAt,
          createdAt: d.createdAt || new Date().toISOString(),
        });
      });
      callback(list.filter(isInvitationPending));
    },
    (err) => {
      console.warn("subscribeToPendingInvitationsForPhone snapshot error:", err);
    },
  );

  return unsub;
}

/**
 * Subscribes to invitations sent by a specific Banca
 */
export function subscribeToSentInvitationsForBanca(
  bancaId: string,
  callback: (invitations: BancaInvitation[]) => void,
): () => void {
  if (!bancaId) return () => {};

  const q = query(collection(firestoreDb, "invitations"), where("bancaId", "==", bancaId));

  const unsub = onSnapshot(
    q,
    (snapshot) => {
      const list: BancaInvitation[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        list.push({
          id: docSnap.id,
          bancaId: d.bancaId,
          bancaName: d.bancaName || "Banca",
          ownerUid: d.ownerUid,
          ownerName: d.ownerName || "Proprietário",
          ownerPhone: d.ownerPhone || "",
          targetPhone: d.targetPhone,
          targetUid: d.targetUid,
          targetName: d.targetName,
          role: d.role || "employee",
          permissions: d.permissions || DEFAULT_EMPLOYEE_PERMISSIONS,
          status: d.status || "pending",
          expiresAt: d.expiresAt,
          createdAt: d.createdAt || new Date().toISOString(),
        });
      });
      callback(list);
    },
    (err) => {
      console.warn("subscribeToSentInvitationsForBanca snapshot error:", err);
    },
  );

  return unsub;
}

/**
 * Creates a new Banca owned by the user
 */
export async function createBanca(
  user: User,
  bancaName: string,
  details?: Partial<Banca>,
): Promise<Banca> {
  const canonicalUid = user.firebaseUid || user.phone || "unknown";
  const created = await runTeamAction<Banca>("create_banca", {
    name: bancaName.trim(),
    phone: details?.phone || user.bancaPhone || user.phone || "",
    address: details?.address || "",
    taxId: details?.taxId || "",
    receiptMessage: details?.receiptMessage || user.receiptMessage || "",
    logoUrl: details?.logoUrl || "",
    identityColor: details?.identityColor || "#2563EB",
  });
  const newBanca: Banca = { ...created, syncStatus: "synced" };
  const ownerMembership: BancaMembership = {
    id: `mem_${created.id}_${canonicalUid}`,
    bancaId: created.id,
    bancaName: created.name,
    userUid: canonicalUid,
    userName: user.fullName || "Proprietário",
    userPhone: user.phone || "",
    userPhotoUrl: user.avatarPhoto || "",
    bancaLogoUrl: created.logoUrl,
    role: "owner",
    permissions: DEFAULT_OWNER_PERMISSIONS,
    status: "active",
    createdAt: created.createdAt,
    addedByUid: canonicalUid,
    addedByName: user.fullName || "Proprietário",
    ownerSubscriptionPlan: created.ownerSubscriptionPlan,
    ownerSubscriptionStatus: created.ownerSubscriptionStatus,
    ownerSubscriptionExpiresAt: created.ownerSubscriptionExpiresAt,
    ownerHasActivePlan: created.ownerHasActivePlan,
    updatedAt: Date.now(),
    syncStatus: "synced",
  };
  await dexieDb.transaction("rw", [dexieDb.bancas, dexieDb.memberships], async () => {
    await dexieDb.bancas.put(newBanca as any);
    await dexieDb.memberships.put(ownerMembership as any);
  });
  await logAuditAction(created.id, user, "ajuste", "Criação de Banca", `Banca "${created.name}" criada com sucesso.`);
  return newBanca;
}

/**
 * Updates an existing Banca's details
 */
export async function updateBanca(
  bancaId: string,
  updates: Partial<Banca>,
  user?: User,
): Promise<void> {
  const cleanUpdates = cleanForFirestore({
    ...updates,
    updatedAt: Date.now(),
  });

  await updateDoc(doc(firestoreDb, "bancas", bancaId), cleanUpdates);
  await dexieDb.bancas.update(bancaId, cleanUpdates as any);

  if (user) {
    await logAuditAction(
      bancaId,
      user,
      "ajuste",
      "Atualização da Banca",
      `Dados da banca atualizados por ${user.fullName}.`,
    );
  }
}

/**
 * Looks up user name automatically by phone in local Dexie and remote Firestore
 */
export async function lookupUserByPhone(
  phone: string,
): Promise<{ fullName?: string; exists: boolean }> {
  if (!phone) return { exists: false };
  const normalized = normalizePhone(phone);
  const phoneVars = getPhoneVariations(normalized);

  // 1. Try local Dexie users
  for (const pVar of phoneVars) {
    try {
      const local = await dexieDb.users.where("phone").equals(pVar).first();
      if (local && (local.fullName || local.shopName)) {
        return { fullName: (local.fullName || local.shopName || "").trim(), exists: true };
      }
    } catch (e) {}
  }

  // 2. Try Firestore phone_mappings or users
  try {
    for (const pVar of phoneVars) {
      const mappingRef = doc(firestoreDb, "phone_mappings", pVar);
      const snap = await getDocWithTimeout(mappingRef, 2500);
      if (snap && snap.exists()) {
        const data = snap.data();
        if (data.canonicalUid) {
          const uSnap = await getDocWithTimeout(doc(firestoreDb, "users", data.canonicalUid), 2500);
          if (uSnap && uSnap.exists()) {
            const uData = uSnap.data();
            const name = uData.fullName || uData.shopName;
            if (name) return { fullName: name.trim(), exists: true };
          }
        }
        if (data.fullName || data.shopName) {
          return { fullName: (data.fullName || data.shopName).trim(), exists: true };
        }
      }
    }

    for (const pVar of phoneVars) {
      const userDocRef = doc(firestoreDb, "users", pVar);
      const userSnap = await getDocWithTimeout(userDocRef, 2500);
      if (userSnap && userSnap.exists()) {
        const uData = userSnap.data();
        const name = uData.fullName || uData.shopName;
        if (name) return { fullName: name.trim(), exists: true };
      }
    }
  } catch (err) {
    console.warn("lookupUserByPhone error:", err);
  }

  return { exists: false };
}

/**
 * Sends a phone invitation to join a Banca
 */
export async function inviteMember(
  owner: User,
  banca: Banca,
  targetPhone: string,
  role: "employee" | "manager",
  permissions: MemberPermissions,
  targetName?: string,
): Promise<BancaInvitation> {
  const invitation = await runTeamAction<BancaInvitation>("invite", {
    bancaId: banca.id,
    targetPhone: normalizePhone(targetPhone),
    role,
    permissions: sanitizePermissions(permissions),
    targetName: targetName || "",
  });
  await dexieDb.invitations.put({ ...invitation, syncStatus: "synced" } as any);
  await logAuditAction(
    banca.id,
    owner,
    "ajuste",
    "Convite Enviado",
    `Convite enviado para ${invitation.targetName || invitation.targetPhone} com validade de 7 dias.`,
  );
  return invitation;
}

/**
 * Accepts an invitation and links the user to the Banca
 */
export async function acceptInvitation(user: User, invitation: BancaInvitation): Promise<void> {
  const canonicalUid = await getCanonicalUid(user.firebaseUid || "", user.phone);
  const result = await runTeamAction<{ membership: BancaMembership }>("accept", {
    invitationId: invitation.id,
  });
  const membership = result.membership;
  if (!membership) throw new Error("A banca não devolveu o acesso do membro.");
  await dexieDb.memberships.put({ ...membership, syncStatus: "synced" } as any);
  await dexieDb.invitations.put({ ...invitation, status: "accepted", targetUid: canonicalUid } as any);
  const memberBanca: Banca = {
    id: membership.bancaId,
    name: membership.bancaName,
    ownerUid: invitation.ownerUid,
    ownerName: invitation.ownerName,
    ownerPhone: invitation.ownerPhone,
    country: user.country || "MZ",
    logoUrl: membership.bancaLogoUrl,
    identityColor: membership.identityColor,
    ownerSubscriptionPlan: membership.ownerSubscriptionPlan,
    ownerSubscriptionStatus: membership.ownerSubscriptionStatus,
    ownerSubscriptionExpiresAt: membership.ownerSubscriptionExpiresAt,
    ownerHasActivePlan: membership.ownerHasActivePlan,
    createdAt: invitation.createdAt,
    updatedAt: Date.now(),
    syncStatus: "synced",
  };
  await dexieDb.bancas.put(memberBanca as any);
  setActiveBancaId(membership.bancaId, user.firebaseUid || canonicalUid);
  window.dispatchEvent(new CustomEvent("membership-updated", {
    detail: { bancaId: membership.bancaId, memberUid: canonicalUid, permissions: membership.permissions, role: membership.role },
  }));
  const { executeSyncCycle } = await import("./syncEngine");
  await executeSyncCycle(true).catch(() => {});
}

/**
 * Declines an invitation
 */
export async function declineInvitation(invitationId: string): Promise<void> {
  const result = await runTeamAction<{ invitation: BancaInvitation }>("decline", { invitationId });
  await dexieDb.invitations.put({ ...result.invitation, syncStatus: "synced" } as any);
}

/**
 * Cancels a sent invitation (by the owner)
 */
export async function cancelInvitation(
  invitationId: string,
  bancaId: string,
  owner: User,
): Promise<void> {
  const result = await runTeamAction<{ invitation: BancaInvitation }>("cancel", { invitationId });
  await dexieDb.invitations.put({ ...result.invitation, syncStatus: "synced" } as any);
  await logAuditAction(bancaId, owner, "ajuste", "Convite Cancelado", `Convite cancelado pelo proprietário.`);
}

export async function resendInvitation(invitationId: string): Promise<BancaInvitation> {
  const result = await runTeamAction<{ invitation: BancaInvitation }>("resend", { invitationId });
  await dexieDb.invitations.put({ ...result.invitation, syncStatus: "synced" } as any);
  return result.invitation;
}

/**
 * Updates a member's permissions with immediate local Dexie write, multi-ID Firestore propagation,
 * and real-time custom event dispatch.
 */
export async function updateMemberPermissions(
  bancaId: string,
  memberUid: string,
  permissions: MemberPermissions,
  editor: User,
  targetMembershipId?: string,
  memberPhone?: string,
): Promise<void> {
  const membershipId = targetMembershipId || `mem_${bancaId}_${memberUid}`;
  const existing = await dexieDb.memberships.get(membershipId);
  const membership = await runTeamAction<BancaMembership>("update_member", {
    bancaId,
    memberUid,
    role: existing?.role === "manager" ? "manager" : "employee",
    permissions: sanitizePermissions(permissions),
  });
  await dexieDb.memberships.put({ ...membership, syncStatus: "synced" } as any);
  window.dispatchEvent(new CustomEvent("membership-updated", {
    detail: { bancaId, memberUid, memberPhone, membershipId, permissions: membership.permissions },
  }));
  await logAuditAction(bancaId, editor, "ajuste", "Permissões Atualizadas", `Permissões atualizadas por ${editor.fullName || "Proprietário"}.`);
}

/**
 * Updates a member's role and permissions with multi-target propagation
 */
export async function updateMemberRole(
  bancaId: string,
  memberUid: string,
  role: "employee" | "manager",
  permissions: MemberPermissions,
  editor: User,
  targetMembershipId?: string,
  memberPhone?: string,
): Promise<void> {
  const membershipId = targetMembershipId || `mem_${bancaId}_${memberUid}`;
  const membership = await runTeamAction<BancaMembership>("update_member", {
    bancaId,
    memberUid,
    role,
    permissions: sanitizePermissions(permissions),
  });
  await dexieDb.memberships.put({ ...membership, syncStatus: "synced" } as any);
  window.dispatchEvent(new CustomEvent("membership-updated", {
    detail: { bancaId, memberUid, memberPhone, membershipId, role, permissions: membership.permissions },
  }));
  await logAuditAction(bancaId, editor, "ajuste", "Cargo Alterado", `Cargo alterado para ${role === "manager" ? "Gerente" : "Funcionário"}.`);
}

/**
 * Removes a member from the Banca
 */
export async function removeMember(
  bancaId: string,
  memberUid: string,
  editor: User,
  targetMembershipId?: string,
  memberPhone?: string,
): Promise<void> {
  const membership = await runTeamAction<BancaMembership>("remove", { bancaId, memberUid });
  await dexieDb.memberships.put({ ...membership, syncStatus: "synced" } as any);
  window.dispatchEvent(new CustomEvent("membership-updated", {
    detail: { bancaId, memberUid, memberPhone, removed: true },
  }));
  await logAuditAction(bancaId, editor, "ajuste", "Membro Removido", `Acesso removido; vendas e histórico preservados.`);
}

export async function suspendMember(
  bancaId: string,
  memberUid: string,
  editor: User,
): Promise<void> {
  const membership = await runTeamAction<BancaMembership>("suspend", { bancaId, memberUid });
  await dexieDb.memberships.put({ ...membership, syncStatus: "synced" } as any);
  window.dispatchEvent(new CustomEvent("membership-updated", {
    detail: { bancaId, memberUid, suspended: true },
  }));
  await logAuditAction(bancaId, editor, "ajuste", "Membro Suspenso", `Acesso suspenso; vendas e histórico preservados.`);
}

/**
 * Leave a banca as an employee (Renúncia)
 */
export async function leaveBanca(user: User, bancaId: string): Promise<void> {
  const canonicalUid = await getCanonicalUid(user.firebaseUid || "", user.phone);
  const membership = await runTeamAction<BancaMembership>("leave", { bancaId, memberUid: canonicalUid });
  await dexieDb.memberships.put({ ...membership, syncStatus: "synced" } as any);
  setActiveBancaId(`banca_${canonicalUid}`, user.firebaseUid || canonicalUid);
  window.dispatchEvent(new CustomEvent("membership-updated", { detail: { bancaId, memberUid: canonicalUid, removed: true } }));
}

/**
 * Records an audit trail log in the financial/activity history for the banca
 */
export async function logAuditAction(
  bancaId: string,
  user: User,
  type: FinancialLog["type"],
  title: string,
  description: string,
): Promise<void> {
  try {
    const roleLabel = user.isAdmin ? "Administrador" : "Membro";
    const auditRecord: FinancialLog = {
      timestamp: new Date(),
      type: type,
      title: `[${user.fullName || "Usuário"}] ${title}`,
      description: description,
      amount: 0,
      profitImpact: 0,
      balanceImpact: 0,
      bancaId: bancaId,
      operatorUid: user.firebaseUid,
      operatorName: user.fullName,
      operatorPhone: user.phone,
      operatorRole: roleLabel,
      syncStatus: "pending",
      updatedAt: Date.now(),
    };

    await dexieDb.history.add(auditRecord as any);
  } catch (e) {
    console.warn("Failed to log audit action:", e);
  }
}

/**
 * Synchronizes updated user profile photo across all membership records in Firestore and Dexie
 */
export async function syncUserPhotoToMemberships(userUid: string, photoUrl: string): Promise<void> {
  if (!userUid || !photoUrl) return;
  try {
    const canonicalUid = await getCanonicalUid(userUid);
    const userMemsSnap = await getDocs(
      collection(firestoreDb, "users", canonicalUid, "memberships"),
    );
    const updates: Promise<void>[] = [];
    userMemsSnap.forEach((docSnap: any) => {
      const d = docSnap.data();
      const bancaId = d.bancaId;
      const memId = docSnap.id;
      if (memId) {
        updates.push(
          setDoc(
            doc(firestoreDb, "users", canonicalUid, "memberships", memId),
            { userPhotoUrl: photoUrl },
            { merge: true },
          ),
        );
        if (bancaId) {
          updates.push(
            setDoc(
              doc(firestoreDb, "bancas", bancaId, "memberships", memId),
              { userPhotoUrl: photoUrl },
              { merge: true },
            ),
          );
        }
        dexieDb.memberships.update(memId, { userPhotoUrl: photoUrl } as any).catch(() => {});
      }
    });
    await Promise.all(updates);
  } catch (err) {
    console.warn("Failed to sync user photo to memberships:", err);
  }
}
