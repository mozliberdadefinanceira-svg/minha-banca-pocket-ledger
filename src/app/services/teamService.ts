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
  canViewHistory: true, // MANDATORY for all members
  canEditSettings: false,
  canManageMembers: false,
};

const ACTIVE_BANCA_KEY = "minha_banca_active_banca_id";

/**
 * Sanitizes and enforces logical permission dependencies:
 * - History is MANDATORY for all members (canViewHistory = true).
 * - If canViewStock is false, all stock management sub-permissions and potential profit on stock are forced to false.
 * - If canViewDebts is false, all debt sub-permissions are forced to false.
 * - Lucro Realizado (canViewProfit) and Lucro Potencial (canViewPotentialProfit) are completely independent.
 */
export function sanitizePermissions(p?: Partial<MemberPermissions> | null): MemberPermissions {
  const base: MemberPermissions = {
    ...DEFAULT_EMPLOYEE_PERMISSIONS,
    ...p,
  };

  // Rule 3: History is MANDATORY for all members
  base.canViewHistory = true;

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

  // Default fallback for safe operation
  return sanitizePermissions(DEFAULT_OWNER_PERMISSIONS);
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
          targetName: d.targetName,
          role: d.role || "employee",
          permissions: d.permissions || DEFAULT_EMPLOYEE_PERMISSIONS,
          status: d.status || "pending",
          createdAt: d.createdAt || new Date().toISOString(),
        });
      });
      callback(list);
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
          targetName: d.targetName,
          role: d.role || "employee",
          permissions: d.permissions || DEFAULT_EMPLOYEE_PERMISSIONS,
          status: d.status || "pending",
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

  // 0. Check plan limits for creating bancas
  const limits = getPlanLimits(user);
  let existingBancasCount = 0;
  try {
    const localBancas = await dexieDb.bancas.where("ownerUid").equals(canonicalUid).toArray();
    existingBancasCount = localBancas.length;
  } catch (e) {
    console.warn("Error checking existing bancas count:", e);
  }

  if (existingBancasCount >= limits.maxBancas) {
    const msg =
      limits.maxBancas === 1
        ? "O seu plano permite 1 banca. Para criar outra banca, faça upgrade para um plano que permita mais bancas."
        : `O seu plano permite até ${limits.maxBancas} bancas. Para criar outra banca, faça upgrade para um plano superior.`;
    throw new Error(msg);
  }

  const bancaId = `banca_${canonicalUid}_${Date.now()}`;

  const ownerIsActive = isAdmin(user) || getSubscriptionDetails(user).isActive;

  const newBanca: Banca = {
    id: bancaId,
    name: bancaName.trim(),
    ownerUid: canonicalUid,
    ownerName: user.fullName || user.shopName || "Proprietário",
    ownerPhone: user.phone || "",
    ownerSubscriptionPlan: user.subscriptionPlan || "MENSAL",
    ownerSubscriptionStatus: user.subscriptionStatus || "trial",
    ownerSubscriptionExpiresAt: user.subscriptionExpiresAt || undefined,
    ownerHasActivePlan: ownerIsActive,
    country: user.country || "MZ",
    phone: details?.phone || user.bancaPhone || user.phone || "",
    address: details?.address || user.bancaAddress || "",
    taxId: details?.taxId || user.bancaTaxId || "",
    receiptMessage: details?.receiptMessage || user.receiptMessage || "",
    logoUrl: details?.logoUrl || undefined,
    createdAt: new Date().toISOString(),
    updatedAt: Date.now(),
  };

  const ownerMembership: BancaMembership = {
    id: `mem_${bancaId}_${canonicalUid}`,
    bancaId: bancaId,
    bancaName: newBanca.name,
    userUid: canonicalUid,
    userName: user.fullName || "Proprietário",
    userPhone: user.phone || "",
    userPhotoUrl: user.avatarPhoto || "",
    role: "owner",
    permissions: DEFAULT_OWNER_PERMISSIONS,
    status: "active",
    createdAt: new Date().toISOString(),
    addedByUid: canonicalUid,
    addedByName: user.fullName || "Proprietário",
    ownerSubscriptionPlan: user.subscriptionPlan || "MENSAL",
    ownerSubscriptionStatus: user.subscriptionStatus || "trial",
    ownerSubscriptionExpiresAt: user.subscriptionExpiresAt || undefined,
    ownerHasActivePlan: ownerIsActive,
    updatedAt: Date.now(),
  };

  // 1. Save to Dexie immediately (guarantees instantaneous local success)
  try {
    await dexieDb.bancas.put(newBanca as any);
    await dexieDb.memberships.put(ownerMembership as any);
  } catch (dbErr) {
    console.warn("Local Dexie save warning during createBanca:", dbErr);
  }

  // 2. Sync to Firestore in background / try-catch so it never hangs user interface
  try {
    await Promise.all([
      setDoc(doc(firestoreDb, "bancas", bancaId), cleanForFirestore(newBanca)).catch((e) =>
        console.warn("Firestore banca sync error:", e),
      ),
      setDoc(
        doc(firestoreDb, "bancas", bancaId, "memberships", ownerMembership.id),
        cleanForFirestore(ownerMembership),
      ).catch((e) => console.warn("Firestore membership sync error 1:", e)),
      setDoc(
        doc(firestoreDb, "users", canonicalUid, "memberships", ownerMembership.id),
        cleanForFirestore(ownerMembership),
      ).catch((e) => console.warn("Firestore membership sync error 2:", e)),
    ]);
  } catch (fsErr) {
    console.warn("Cloud sync warning during createBanca:", fsErr);
  }

  // 3. Log audit action
  try {
    await logAuditAction(
      bancaId,
      user,
      "ajuste",
      "Criação de Banca",
      `Banca "${newBanca.name}" criada com sucesso.`,
    );
  } catch (e) {}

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
  const limits = getPlanLimits(owner);

  if (limits.maxMembers === 0) {
    throw new Error(
      "Para convidar membros para gerir a sua banca, é necessário ter pelo menos o plano trimestral.",
    );
  }

  // Count existing active members + pending invitations across all owner's bancas
  let totalMembersCount = 0;
  try {
    const canonicalOwnerUid = owner.firebaseUid || owner.phone || "";
    const ownerBancas = await dexieDb.bancas.where("ownerUid").equals(canonicalOwnerUid).toArray();
    const ownerBancaIds = ownerBancas.map((b) => b.id);
    if (!ownerBancaIds.includes(banca.id)) ownerBancaIds.push(banca.id);

    const allMemberships = await dexieDb.memberships.toArray();
    const activeNonOwnerMembers = allMemberships.filter(
      (m) => ownerBancaIds.includes(m.bancaId) && m.role !== "owner" && m.status === "active",
    );

    const allInvitations = await dexieDb.invitations.toArray();
    const pendingInvitations = allInvitations.filter(
      (i) => ownerBancaIds.includes(i.bancaId) && i.status === "pending",
    );

    totalMembersCount = activeNonOwnerMembers.length + pendingInvitations.length;
  } catch (e) {
    console.warn("Error counting active members for limit verification:", e);
  }

  if (totalMembersCount >= limits.maxMembers) {
    throw new Error(
      `O seu plano permite até ${limits.maxMembers} ${limits.maxMembers === 1 ? "membro" : "membros"}. Para adicionar mais pessoas, escolha um plano superior.`,
    );
  }

  // Also check per-banca seller limit if maxSellersPerBanca exists (e.g. 9 for 2 years plan)
  if (limits.maxSellersPerBanca) {
    try {
      const bancaMembers = await dexieDb.memberships.where("bancaId").equals(banca.id).toArray();
      const nonOwnerInBanca = bancaMembers.filter(
        (m) => m.role !== "owner" && m.status === "active",
      );
      if (nonOwnerInBanca.length >= limits.maxSellersPerBanca) {
        throw new Error(
          `Esta banca atingiu o limite máximo de ${limits.maxSellersPerBanca} vendedores/membros permitidos.`,
        );
      }
    } catch (e) {
      console.warn("Error checking per-banca seller limit:", e);
    }
  }

  const normalized = normalizePhone(targetPhone);
  const invitationId = `inv_${banca.id}_${Date.now()}`;

  let resolvedTargetName = (targetName || "").trim();
  if (!resolvedTargetName) {
    const lookup = await lookupUserByPhone(normalized);
    if (lookup.fullName) {
      resolvedTargetName = lookup.fullName;
    }
  }

  const ownerIsActive = isAdmin(owner) || getSubscriptionDetails(owner).isActive;

  const invitation: BancaInvitation = {
    id: invitationId,
    bancaId: banca.id,
    bancaName: banca.name,
    ownerUid: owner.firebaseUid || "",
    ownerName: owner.fullName || owner.shopName || "Proprietário",
    ownerPhone: owner.phone || "",
    targetPhone: normalized,
    targetName: resolvedTargetName,
    role: role,
    permissions: permissions,
    status: "pending",
    ownerSubscriptionPlan: owner.subscriptionPlan || "MENSAL",
    ownerSubscriptionStatus: owner.subscriptionStatus || "trial",
    ownerSubscriptionExpiresAt: owner.subscriptionExpiresAt || undefined,
    ownerHasActivePlan: ownerIsActive,
    createdAt: new Date().toISOString(),
    updatedAt: Date.now(),
  };

  await setDoc(doc(firestoreDb, "invitations", invitationId), cleanForFirestore(invitation));
  await dexieDb.invitations.put(invitation as any);

  await logAuditAction(
    banca.id,
    owner,
    "ajuste",
    "Convite Enviado",
    `Convite enviado para ${resolvedTargetName || normalized} (${normalized}) com cargo de ${role === "manager" ? "Gerente" : "Funcionário"}.`,
  );

  return invitation;
}

/**
 * Accepts an invitation and links the user to the Banca
 */
export async function acceptInvitation(user: User, invitation: BancaInvitation): Promise<void> {
  const canonicalUid = await getCanonicalUid(user.firebaseUid || "", user.phone);
  const membershipId = `mem_${invitation.bancaId}_${canonicalUid}`;

  const membership: BancaMembership = {
    id: membershipId,
    bancaId: invitation.bancaId,
    bancaName: invitation.bancaName,
    userUid: canonicalUid,
    userName: user.fullName || invitation.targetName || "Membro",
    userPhone: user.phone || "",
    userPhotoUrl: user.avatarPhoto || "",
    role: invitation.role,
    permissions: invitation.permissions,
    status: "active",
    createdAt: new Date().toISOString(),
    addedByUid: invitation.ownerUid || "",
    addedByName: invitation.ownerName || "",
    ownerSubscriptionPlan: invitation.ownerSubscriptionPlan,
    ownerSubscriptionStatus: invitation.ownerSubscriptionStatus,
    ownerSubscriptionExpiresAt: invitation.ownerSubscriptionExpiresAt,
    ownerHasActivePlan: invitation.ownerHasActivePlan ?? true,
    updatedAt: Date.now(),
  };

  // 1. Update invitation status to accepted
  await updateDoc(doc(firestoreDb, "invitations", invitation.id), {
    status: "accepted",
    updatedAt: Date.now(),
  }).catch(() => {});

  // 2. Add membership in banca subcollection & user memberships
  await setDoc(
    doc(firestoreDb, "bancas", invitation.bancaId, "memberships", membershipId),
    cleanForFirestore(membership),
  ).catch(() => {});
  await setDoc(
    doc(firestoreDb, "users", canonicalUid, "memberships", membershipId),
    cleanForFirestore(membership),
  ).catch(() => {});
  if (user.firebaseUid && user.firebaseUid !== canonicalUid) {
    const authMembershipId = `mem_${invitation.bancaId}_${user.firebaseUid}`;
    await setDoc(
      doc(firestoreDb, "users", user.firebaseUid, "memberships", authMembershipId),
      cleanForFirestore({
        ...membership,
        id: authMembershipId,
        userUid: user.firebaseUid,
      }),
    ).catch(() => {});
  }

  // 3. Update Dexie: put membership, update invitation, AND register Banca in dexieDb.bancas
  await dexieDb.memberships.put(membership as any);
  if (user.firebaseUid && user.firebaseUid !== canonicalUid) {
    await dexieDb.memberships
      .put({
        ...membership,
        id: `mem_${invitation.bancaId}_${user.firebaseUid}`,
        userUid: user.firebaseUid,
      } as any)
      .catch(() => {});
  }
  await dexieDb.invitations.update(invitation.id, { status: "accepted" } as any).catch(() => {});

  const memberBanca: Banca = {
    id: invitation.bancaId,
    name: invitation.bancaName,
    ownerUid: invitation.ownerUid || "",
    ownerName: invitation.ownerName || "Proprietário",
    ownerPhone: invitation.ownerPhone || "",
    country: user.country || "MZ",
    ownerSubscriptionPlan: invitation.ownerSubscriptionPlan,
    ownerSubscriptionStatus: invitation.ownerSubscriptionStatus,
    ownerSubscriptionExpiresAt: invitation.ownerSubscriptionExpiresAt,
    ownerHasActivePlan: invitation.ownerHasActivePlan ?? true,
    createdAt: invitation.createdAt,
    updatedAt: Date.now(),
  };
  await dexieDb.bancas.put(memberBanca as any);

  // 4. Switch active banca context immediately for this user and broadcast events
  setActiveBancaId(invitation.bancaId, user.firebaseUid || canonicalUid);

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("membership-updated", {
        detail: {
          bancaId: invitation.bancaId,
          memberUid: canonicalUid,
          permissions: invitation.permissions,
          role: invitation.role,
        },
      }),
    );
    window.dispatchEvent(
      new CustomEvent("banca-changed", { detail: { bancaId: invitation.bancaId } }),
    );
  }

  // 5. Trigger cloud sync to pull all products and data from the owner's banca
  try {
    const { executeSyncCycle } = await import("./syncEngine");
    executeSyncCycle(true).catch(() => {});
  } catch (e) {}

  // 6. Log audit action
  await logAuditAction(
    invitation.bancaId,
    user,
    "ajuste",
    "Membro Entrou na Equipa",
    `${user.fullName} (${user.phone}) aceitou o convite e agora faz parte da equipa como ${invitation.role === "manager" ? "Gerente" : "Funcionário"}.`,
  ).catch(() => {});
}

/**
 * Declines an invitation
 */
export async function declineInvitation(invitationId: string): Promise<void> {
  await updateDoc(doc(firestoreDb, "invitations", invitationId), {
    status: "declined",
    updatedAt: Date.now(),
  });
  await dexieDb.invitations.update(invitationId, { status: "declined" } as any);
}

/**
 * Cancels a sent invitation (by the owner)
 */
export async function cancelInvitation(
  invitationId: string,
  bancaId: string,
  owner: User,
): Promise<void> {
  await dexieDb.invitations.delete(invitationId).catch(() => {});

  await logAuditAction(
    bancaId,
    owner,
    "ajuste",
    "Convite Cancelado",
    `Convite #${invitationId} cancelado pelo proprietário (${owner.fullName || "Proprietário"}).`,
  );

  const firestorePromise = (async () => {
    try {
      await deleteDoc(doc(firestoreDb, "invitations", invitationId));
    } catch (err) {
      console.warn("Firestore deleteDoc cancelInvitation warning:", err);
    }
  })();

  await Promise.race([firestorePromise, new Promise((resolve) => setTimeout(resolve, 3000))]);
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
  const cleanPermissions = sanitizePermissions(permissions);
  const nowMs = Date.now();

  // 1. Immediate local IndexedDB write for zero UI lag
  try {
    await dexieDb.memberships.update(membershipId, {
      permissions: cleanPermissions,
      updatedAt: nowMs,
    });
    // Also update any matching membership in Dexie by userUid or phone in this banca
    const localMatches = await dexieDb.memberships.where("bancaId").equals(bancaId).toArray();
    for (const m of localMatches) {
      if (
        m.userUid === memberUid ||
        (memberPhone && m.userPhone === memberPhone) ||
        m.id === membershipId
      ) {
        await dexieDb.memberships.update(m.id, {
          permissions: cleanPermissions,
          updatedAt: nowMs,
        });
      }
    }
  } catch (e) {
    console.warn("Dexie update error:", e);
  }

  // 2. Dispatch cross-component and cross-tab update event immediately
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("membership-updated", {
        detail: { bancaId, memberUid, memberPhone, membershipId, permissions: cleanPermissions },
      }),
    );
  }

  // 3. Audit log with operator attribution
  await logAuditAction(
    bancaId,
    editor,
    "ajuste",
    "Permissões Atualizadas",
    `Permissões de membro atualizadas por ${editor.fullName || "Proprietário"}.`,
  );

  // 4. Resilient Firestore write across all canonical and user subcollections
  const payload = {
    permissions: cleanPermissions,
    updatedAt: nowMs,
  };

  const firestorePromise = (async () => {
    try {
      // Write to primary membership document in the banca
      await setDoc(
        doc(firestoreDb, "bancas", bancaId, "memberships", membershipId),
        cleanForFirestore(payload),
        { merge: true },
      );

      // Also ensure standard ID document is updated if different
      const standardId = `mem_${bancaId}_${memberUid}`;
      if (standardId !== membershipId) {
        await setDoc(
          doc(firestoreDb, "bancas", bancaId, "memberships", standardId),
          cleanForFirestore(payload),
          { merge: true },
        ).catch(() => {});
      }

      // Write to user's personal memberships subcollection
      if (memberUid) {
        await setDoc(
          doc(firestoreDb, "users", memberUid, "memberships", membershipId),
          cleanForFirestore(payload),
          { merge: true },
        ).catch(() => {});
        if (standardId !== membershipId) {
          await setDoc(
            doc(firestoreDb, "users", memberUid, "memberships", standardId),
            cleanForFirestore(payload),
            { merge: true },
          ).catch(() => {});
        }
      }

      // If phone is known, resolve canonical UID and also mirror update there
      if (memberPhone) {
        try {
          const canonicalUid = await getCanonicalUid(memberUid || "", memberPhone);
          if (canonicalUid && canonicalUid !== memberUid) {
            await setDoc(
              doc(firestoreDb, "users", canonicalUid, "memberships", membershipId),
              cleanForFirestore(payload),
              { merge: true },
            ).catch(() => {});
            await setDoc(
              doc(firestoreDb, "users", canonicalUid, "memberships", standardId),
              cleanForFirestore(payload),
              { merge: true },
            ).catch(() => {});
          }
        } catch (e) {}
      }
    } catch (err) {
      console.warn("Firestore setDoc updateMemberPermissions warning:", err);
    }
  })();

  // Wait max 3 seconds for network, but proceed if offline or slow
  await Promise.race([firestorePromise, new Promise((resolve) => setTimeout(resolve, 3000))]);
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
  const cleanPermissions = sanitizePermissions(permissions);
  const nowMs = Date.now();

  try {
    await dexieDb.memberships.update(membershipId, {
      role,
      permissions: cleanPermissions,
      updatedAt: nowMs,
    });
    const localMatches = await dexieDb.memberships.where("bancaId").equals(bancaId).toArray();
    for (const m of localMatches) {
      if (
        m.userUid === memberUid ||
        (memberPhone && m.userPhone === memberPhone) ||
        m.id === membershipId
      ) {
        await dexieDb.memberships.update(m.id, {
          role,
          permissions: cleanPermissions,
          updatedAt: nowMs,
        });
      }
    }
  } catch (e) {
    console.warn("Dexie update error:", e);
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("membership-updated", {
        detail: {
          bancaId,
          memberUid,
          memberPhone,
          membershipId,
          role,
          permissions: cleanPermissions,
        },
      }),
    );
  }

  await logAuditAction(
    bancaId,
    editor,
    "ajuste",
    "Cargo Alterado",
    `Cargo do membro alterado para ${role === "manager" ? "Gerente" : "Funcionário"} por ${editor.fullName || "Proprietário"}.`,
  );

  const payload = {
    role,
    permissions: cleanPermissions,
    updatedAt: nowMs,
  };

  const firestorePromise = (async () => {
    try {
      await setDoc(
        doc(firestoreDb, "bancas", bancaId, "memberships", membershipId),
        cleanForFirestore(payload),
        { merge: true },
      );
      const standardId = `mem_${bancaId}_${memberUid}`;
      if (standardId !== membershipId) {
        await setDoc(
          doc(firestoreDb, "bancas", bancaId, "memberships", standardId),
          cleanForFirestore(payload),
          { merge: true },
        ).catch(() => {});
      }
      if (memberUid) {
        await setDoc(
          doc(firestoreDb, "users", memberUid, "memberships", membershipId),
          cleanForFirestore(payload),
          { merge: true },
        ).catch(() => {});
        if (standardId !== membershipId) {
          await setDoc(
            doc(firestoreDb, "users", memberUid, "memberships", standardId),
            cleanForFirestore(payload),
            { merge: true },
          ).catch(() => {});
        }
      }
      if (memberPhone) {
        try {
          const canonicalUid = await getCanonicalUid(memberUid || "", memberPhone);
          if (canonicalUid && canonicalUid !== memberUid) {
            await setDoc(
              doc(firestoreDb, "users", canonicalUid, "memberships", membershipId),
              cleanForFirestore(payload),
              { merge: true },
            ).catch(() => {});
            await setDoc(
              doc(firestoreDb, "users", canonicalUid, "memberships", standardId),
              cleanForFirestore(payload),
              { merge: true },
            ).catch(() => {});
          }
        } catch (e) {}
      }
    } catch (err) {
      console.warn("Firestore setDoc updateMemberRole warning:", err);
    }
  })();

  await Promise.race([firestorePromise, new Promise((resolve) => setTimeout(resolve, 3000))]);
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
  const membershipId = targetMembershipId || `mem_${bancaId}_${memberUid}`;

  // 1. Delete locally from Dexie first
  try {
    await dexieDb.memberships.delete(membershipId);
    const localMatches = await dexieDb.memberships.where("bancaId").equals(bancaId).toArray();
    for (const m of localMatches) {
      if (
        m.userUid === memberUid ||
        (memberPhone && m.userPhone === memberPhone) ||
        m.id === membershipId
      ) {
        await dexieDb.memberships.delete(m.id);
      }
    }
  } catch (e) {}

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("membership-updated", {
        detail: { bancaId, memberUid, removed: true },
      }),
    );
  }

  // 2. Log audit action
  await logAuditAction(
    bancaId,
    editor,
    "ajuste",
    "Membro Removido",
    `Membro removido da equipa por ${editor.fullName || "Proprietário"}.`,
  );

  // 3. Firestore background delete with fallback
  const firestorePromise = (async () => {
    try {
      await deleteDoc(doc(firestoreDb, "bancas", bancaId, "memberships", membershipId));
      const standardId = `mem_${bancaId}_${memberUid}`;
      if (standardId !== membershipId) {
        await deleteDoc(doc(firestoreDb, "bancas", bancaId, "memberships", standardId)).catch(
          () => {},
        );
      }
      if (memberUid) {
        await deleteDoc(doc(firestoreDb, "users", memberUid, "memberships", membershipId)).catch(
          () => {},
        );
        if (standardId !== membershipId) {
          await deleteDoc(doc(firestoreDb, "users", memberUid, "memberships", standardId)).catch(
            () => {},
          );
        }
      }
      if (memberPhone) {
        try {
          const canonicalUid = await getCanonicalUid(memberUid || "", memberPhone);
          if (canonicalUid && canonicalUid !== memberUid) {
            await deleteDoc(
              doc(firestoreDb, "users", canonicalUid, "memberships", membershipId),
            ).catch(() => {});
            await deleteDoc(
              doc(firestoreDb, "users", canonicalUid, "memberships", standardId),
            ).catch(() => {});
          }
        } catch (e) {}
      }
    } catch (err) {
      console.warn("Firestore deleteDoc removeMember warning:", err);
    }
  })();

  await Promise.race([firestorePromise, new Promise((resolve) => setTimeout(resolve, 3000))]);
}

/**
 * Leave a banca as an employee (Renúncia)
 */
export async function leaveBanca(user: User, bancaId: string): Promise<void> {
  const canonicalUid = await getCanonicalUid(user.firebaseUid || "");
  const membershipId = `mem_${bancaId}_${canonicalUid}`;

  // 1. Log audit action
  await logAuditAction(
    bancaId,
    user,
    "ajuste",
    "Renúncia de Cargo",
    `${user.fullName || "Membro"} (${user.phone || "Sem telefone"}) renunciou ao cargo e saiu voluntariamente da equipa.`,
  );

  // 2. Delete locally
  await dexieDb.memberships.delete(membershipId).catch(() => {});

  // 3. Switch active banca context back to personal banca
  setActiveBancaId(`banca_${canonicalUid}`);

  // 4. Firestore delete
  const firestorePromise = (async () => {
    try {
      await deleteDoc(doc(firestoreDb, "bancas", bancaId, "memberships", membershipId));
      await deleteDoc(doc(firestoreDb, "users", canonicalUid, "memberships", membershipId)).catch(
        () => {},
      );
    } catch (err) {
      console.warn("Firestore deleteDoc leaveBanca warning:", err);
    }
  })();

  await Promise.race([firestorePromise, new Promise((resolve) => setTimeout(resolve, 3000))]);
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
