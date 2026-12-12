import { protectLocalUser, withoutPlaintextPin } from "../lib/localPin";
import { User, VideoPresentationState } from "../types";
import { db as dexieDb } from "../db/db";
import {
  db as firestoreDb,
  auth,
  getDocWithTimeout,
  setDocWithTimeout,
  getDocsWithTimeout,
} from "../firebase";
import { ADMIN_PHONES } from "../lib/country";
import { doc, collection, query, where, limit } from "@/app/shims/firestore";
import { getPhoneVariations, sanitizePin, canonicalizePhone } from "../lib/pinUtils";
import { safeLocalStorage } from "../lib/safeStorage";
import { isAdmin } from "./subscriptionService";

export interface UserRoleInfo {
  roleType: "admin" | "owner" | "manager" | "employee" | "member";
  title: string;
  badgeLabel: string;
  badgeColor: string;
  description: string;
  isSystemAdmin: boolean;
  isBancaOwner: boolean;
}

/**
 * Checks if a string has non-empty, non-placeholder content
 */
function isValidStr(val: any): boolean {
  if (val === undefined || val === null) return false;
  const str = String(val).trim();
  return (
    str !== "" &&
    str !== "Sem nome" &&
    str !== "undefined" &&
    str !== "null" &&
    str !== "[object Object]"
  );
}

/**
 * Safely merges two user records.
 * GUARANTEE: Valid, non-empty values from either record are NEVER destroyed.
 * Prevents empty strings, null, undefined, or partial snapshots from wiping existing data.
 */
export function mergeUserDataSafely(
  existingUser: Partial<User> | null | undefined,
  incomingData: Partial<User> | any,
): User {
  if (!existingUser && !incomingData) {
    return {} as User;
  }
  const existing = (existingUser as any)?.profile
    ? { ...(existingUser as any).profile, ...existingUser }
    : existingUser;
  const incoming = (incomingData as any)?.profile
    ? { ...(incomingData as any).profile, ...incomingData }
    : incomingData;

  if (!existing) {
    return { ...incoming } as User;
  }
  if (!incoming) {
    return { ...existing } as User;
  }

  // 1. Full Name: Preserve valid name
  const fullName = isValidStr(incoming.fullName)
    ? String(incoming.fullName).trim()
    : isValidStr(existing.fullName)
      ? String(existing.fullName).trim()
      : "";

  // 2. Shop Name: Preserve valid shop name
  const shopName = isValidStr(incoming.shopName)
    ? String(incoming.shopName).trim()
    : isValidStr(existing.shopName)
      ? String(existing.shopName).trim()
      : "";

  // 3. Phone: Preserve valid formatted phone
  const phone = isValidStr(incoming.phone)
    ? String(incoming.phone).trim()
    : isValidStr(existing.phone)
      ? String(existing.phone).trim()
      : "";

  // 4. Avatar Photo: CRITICAL - never lose a photo to an empty/missing string
  let avatarPhoto = existing.avatarPhoto || "";
  if (isValidStr(incoming.avatarPhoto) && String(incoming.avatarPhoto).trim().length > 10) {
    avatarPhoto = String(incoming.avatarPhoto).trim();
  }

  // 5. PIN: Preserve valid PIN
  const pin = isValidStr(incoming.pin)
    ? String(incoming.pin).trim()
    : isValidStr(existing.pin)
      ? String(existing.pin).trim()
      : "";

  // 6. Firebase UID: Prefer real Auth UID (non-phone format)
  let firebaseUid = existing.firebaseUid || "";
  if (isValidStr(incoming.firebaseUid)) {
    const incUid = String(incoming.firebaseUid).trim();
    if (!incUid.startsWith("+")) {
      firebaseUid = incUid;
    } else if (!firebaseUid) {
      firebaseUid = incUid;
    }
  }

  // 7. Country: Detect based on phone prefix if available
  const country = (
    phone.startsWith("+55") ? "BR" : incoming.country || existing.country || "MZ"
  ) as "MZ" | "BR";

  // 8. Subscription: Check for explicit cancellation and preserve cancellation state
  const isTargetAdmin = isAdmin(incoming) || isAdmin(existing);

  const isIncomingCancelled =
    !isTargetAdmin &&
    (incoming.subscriptionStatus === "cancelled" ||
      incoming.subscriptionStatus === "canceled" ||
      incoming.subscriptionStatus === "rejected" ||
      incoming.subscriptionStatus === "rejeitado" ||
      Boolean(incoming.isCancelled) === true);

  const isExistingCancelled =
    !isTargetAdmin &&
    (existing.subscriptionStatus === "cancelled" ||
      existing.subscriptionStatus === "canceled" ||
      existing.subscriptionStatus === "rejected" ||
      existing.subscriptionStatus === "rejeitado" ||
      Boolean(existing.isCancelled) === true);

  // Check temporal validity of any potential re-activation:
  // A cancelled subscription can ONLY be re-activated if there is a verified new activation
  // timestamp that is strictly newer than the confirmed cancellation date.
  const cancelTimeMs = isExistingCancelled
    ? existing.lastCancelledAt
      ? new Date(existing.lastCancelledAt).getTime()
      : 0
    : 0;

  const incomingActivationTimeMs =
    incoming.temporaryAccessStartedAt ||
    incoming.subscriptionStartedAt ||
    incoming.subscriptionActivatedAt
      ? new Date(
          incoming.temporaryAccessStartedAt ||
            incoming.subscriptionStartedAt ||
            incoming.subscriptionActivatedAt,
        ).getTime()
      : 0;

  const isGenuineNewActivation =
    isExistingCancelled && incomingActivationTimeMs > cancelTimeMs && cancelTimeMs > 0;

  let subscriptionPlan =
    incoming.subscriptionPlan !== undefined ? incoming.subscriptionPlan : existing.subscriptionPlan;
  let subscriptionStatus =
    incoming.subscriptionStatus !== undefined
      ? incoming.subscriptionStatus
      : existing.subscriptionStatus;
  let subscriptionExpiresAt =
    incoming.subscriptionExpiresAt !== undefined
      ? incoming.subscriptionExpiresAt
      : existing.subscriptionExpiresAt;
  let subscriptionStartedAt =
    incoming.subscriptionStartedAt !== undefined
      ? incoming.subscriptionStartedAt
      : existing.subscriptionStartedAt;
  let isCancelled =
    incoming.isCancelled !== undefined
      ? Boolean(incoming.isCancelled)
      : Boolean(existing.isCancelled);

  if (isTargetAdmin) {
    subscriptionPlan = "bianual";
    subscriptionStatus = "active";
    subscriptionExpiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    isCancelled = false;
  } else if (isIncomingCancelled || (isExistingCancelled && !isGenuineNewActivation)) {
    // Cancellation wins over stale active states
    subscriptionPlan = "none";
    subscriptionStatus = "cancelled";
    subscriptionExpiresAt = new Date(Date.now() - 1000).toISOString();
    isCancelled = true;
  } else {
    // If not cancelled, ensure a past expiration date is not revived by an older timestamp
    const nowTime = Date.now();
    const existingExpTime = existing.subscriptionExpiresAt
      ? new Date(existing.subscriptionExpiresAt).getTime()
      : 0;
    const incomingExpTime = incoming.subscriptionExpiresAt
      ? new Date(incoming.subscriptionExpiresAt).getTime()
      : 0;
    const existingUpdatedAt = Number(existing.updatedAt) || 0;
    const incomingUpdatedAt = Number(incoming.updatedAt) || 0;

    if (
      existingExpTime > 0 &&
      existingExpTime <= nowTime &&
      incomingExpTime > nowTime &&
      incomingUpdatedAt < existingUpdatedAt
    ) {
      // Stale incoming cache trying to revive an expired plan -> reject!
      subscriptionExpiresAt = existing.subscriptionExpiresAt;
      subscriptionStatus = "expired";
    }
  }

  const lastCancellationReason = isIncomingCancelled
    ? incoming.lastCancellationReason || "Cancelamento administrativo da assinatura."
    : existing.lastCancellationReason || incoming.lastCancellationReason || null;
  const lastCancelledAt = isIncomingCancelled
    ? incoming.lastCancelledAt || new Date().toISOString()
    : existing.lastCancelledAt || incoming.lastCancelledAt || null;
  const lastCancelledByAdmin = isIncomingCancelled
    ? incoming.lastCancelledByAdmin || "Administrador"
    : existing.lastCancelledByAdmin || incoming.lastCancelledByAdmin || null;

  // 9. Onboarding answers
  const onboardingAnswers = {
    ...(existing.onboardingAnswers || {}),
    ...(incoming.onboardingAnswers || {}),
  };

  // 10. Dates
  const createdAt = existing.createdAt || incoming.createdAt || new Date();
  const updatedAt = Math.max(
    existing.updatedAt ? Number(existing.updatedAt) : 0,
    incoming.updatedAt ? Number(incoming.updatedAt) : Date.now(),
  );

  // 11. Appearance Preferences (Primary Color & Theme)
  const existingPrefTime = Number(existing.preferencesUpdatedAt || existing.updatedAt || 0);
  const incomingPrefTime = Number(incoming.preferencesUpdatedAt || incoming.updatedAt || 0);
  const preferIncomingPrefs = incomingPrefTime >= existingPrefTime;

  const rawPrimaryColor = preferIncomingPrefs
    ? incoming.primaryColor || existing.primaryColor
    : existing.primaryColor || incoming.primaryColor;
  const primaryColor = (
    rawPrimaryColor === "roxo" || rawPrimaryColor === "rosa" || rawPrimaryColor === "cinza"
      ? rawPrimaryColor
      : "cinza"
  ) as "cinza" | "roxo" | "rosa";

  const rawTheme = preferIncomingPrefs
    ? incoming.theme || existing.theme
    : existing.theme || incoming.theme;
  const theme = (
    rawTheme === "dark" || rawTheme === "system" || rawTheme === "light" ? rawTheme : "light"
  ) as "light" | "dark" | "system";

  const preferencesUpdatedAt = Math.max(existingPrefTime, incomingPrefTime);

  return {
    ...existing,
    ...incoming,
    fullName,
    shopName,
    phone,
    avatarPhoto,
    avatarId: Number(incoming.avatarId) || Number(existing.avatarId) || 1,
    pin,
    country,
    firebaseUid,
    subscriptionPlan,
    subscriptionStatus,
    subscriptionExpiresAt,
    subscriptionStartedAt,
    isCancelled,
    lastCancellationReason,
    lastCancelledAt,
    lastCancelledByAdmin,
    onboardingAnswers,
    ownerName: isValidStr(incoming.ownerName) ? incoming.ownerName : existing.ownerName || "",
    bancaPhone: isValidStr(incoming.bancaPhone) ? incoming.bancaPhone : existing.bancaPhone || "",
    bancaAddress: isValidStr(incoming.bancaAddress)
      ? incoming.bancaAddress
      : existing.bancaAddress || "",
    bancaTaxId: isValidStr(incoming.bancaTaxId) ? incoming.bancaTaxId : existing.bancaTaxId || "",
    receiptMessage: isValidStr(incoming.receiptMessage)
      ? incoming.receiptMessage
      : existing.receiptMessage || "",
    partnerCode: isValidStr(incoming.partnerCode)
      ? incoming.partnerCode
      : existing.partnerCode || "",
    partnerCodeAliases: incoming.partnerCodeAliases || existing.partnerCodeAliases || [],
    primaryColor,
    theme,
    preferencesUpdatedAt,

    // Sistema de Lilas
    lilasBalance:
      incoming.lilasBalance !== undefined
        ? Number(incoming.lilasBalance)
        : existing.lilasBalance !== undefined
          ? Number(existing.lilasBalance)
          : 0,
    lilasTotalEarned:
      incoming.lilasTotalEarned !== undefined
        ? Number(incoming.lilasTotalEarned)
        : existing.lilasTotalEarned !== undefined
          ? Number(existing.lilasTotalEarned)
          : 0,
    lilasTotalSpent:
      incoming.lilasTotalSpent !== undefined
        ? Number(incoming.lilasTotalSpent)
        : existing.lilasTotalSpent !== undefined
          ? Number(existing.lilasTotalSpent)
          : 0,
    lilasCountry: incoming.lilasCountry || existing.lilasCountry || (country as "MZ" | "BR"),
    lilasUpdatedAt: Math.max(
      Number(existing.lilasUpdatedAt || 0),
      Number(incoming.lilasUpdatedAt || 0),
    ),

    // Vídeo de Apresentação e Tutorial
    videoPresentationState: (() => {
      const exVid = (existing.videoPresentationState || {}) as Partial<VideoPresentationState>;
      const inVid = (incoming.videoPresentationState || {}) as Partial<VideoPresentationState>;
      if (!exVid.videoId && !inVid.videoId) return undefined;
      return {
        videoId: inVid.videoId || exVid.videoId || "PV6FmxNDB7g",
        started: Boolean(inVid.started || exVid.started),
        progressSeconds: Math.max(
          Number(inVid.progressSeconds || 0),
          Number(exVid.progressSeconds || 0),
        ),
        durationSeconds: Math.max(
          Number(inVid.durationSeconds || 0),
          Number(exVid.durationSeconds || 0),
        ),
        completed: Boolean(inVid.completed || exVid.completed),
        watched: Boolean(inVid.watched || exVid.watched),
        watchedAt: inVid.watchedAt || exVid.watchedAt || null,
        lastViewedAt: Math.max(Number(inVid.lastViewedAt || 0), Number(exVid.lastViewedAt || 0)),
      };
    })(),

    createdAt,
    updatedAt,
    id: existing.id || incoming.id,
  };
}

// In-flight deduplication and short TTL cache for authoritative profile lookups
const inFlightProfilePromises = new Map<string, Promise<User | null>>();
const profileCache = new Map<string, { user: User | null; timestamp: number }>();
const PROFILE_CACHE_TTL_MS = 20000; // 20 seconds cache

export function clearProfileCache() {
  profileCache.clear();
  inFlightProfilePromises.clear();
}

/**
 * Searches and merges all candidate profile documents across Firestore, Dexie, and localStorage.
 * Guarantee: Gathers all profile pieces (photo, name, phone, banca, pin) into one authoritative profile.
 */
export async function findAndMergeAuthoritativeUserProfile(
  uidOrPhone: string,
  fallbackPhone?: string,
  fallbackPin?: string,
  forceRefresh = false,
): Promise<User | null> {
  const cacheKey = `${uidOrPhone || ""}_${fallbackPhone || ""}_${fallbackPin || ""}`;

  if (!forceRefresh) {
    const cached = profileCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < PROFILE_CACHE_TTL_MS) {
      return cached.user;
    }

    if (inFlightProfilePromises.has(cacheKey)) {
      return inFlightProfilePromises.get(cacheKey)!;
    }
  }

  const lookupPromise = (async () => {
    try {
      const result = await doFindAndMergeAuthoritativeUserProfile(
        uidOrPhone,
        fallbackPhone,
        fallbackPin,
      );
      profileCache.set(cacheKey, { user: result, timestamp: Date.now() });
      return result;
    } finally {
      inFlightProfilePromises.delete(cacheKey);
    }
  })();

  inFlightProfilePromises.set(cacheKey, lookupPromise);
  return lookupPromise;
}

async function doFindAndMergeAuthoritativeUserProfile(
  uidOrPhone: string,
  fallbackPhone?: string,
  fallbackPin?: string,
): Promise<User | null> {
  // Helper to check phone match safely
  const phonesMatch = (p1?: string, p2?: string): boolean => {
    if (!p1 || !p2) return false;
    const d1 = String(p1).replace(/\D/g, "");
    const d2 = String(p2).replace(/\D/g, "");
    if (!d1 || !d2) return false;
    if (d1 === d2) return true;
    if (d1.length >= 9 && d2.length >= 9) {
      return d1.slice(-9) === d2.slice(-9);
    }
    return d1.endsWith(d2) || d2.endsWith(d1);
  };

  const targetPhone = canonicalizePhone(
    fallbackPhone || (uidOrPhone.startsWith("+") ? uidOrPhone : ""),
  );

  const candidateKeys = new Set<string>();

  // 1. Collect candidate identifiers strictly for this identity
  if (uidOrPhone) {
    candidateKeys.add(uidOrPhone);
  }
  // Only include auth.currentUser if its phone matches or if targetPhone is not known yet
  if (auth.currentUser?.uid) {
    const curEmail = auth.currentUser.email || "";
    const curPhone =
      auth.currentUser.phoneNumber ||
      (curEmail.includes("@minhabanca.app") ? curEmail.split("@")[0] : "");
    if (!targetPhone || !curPhone || phonesMatch(targetPhone, curPhone)) {
      candidateKeys.add(auth.currentUser.uid);
    }
  }

  if (targetPhone) {
    candidateKeys.add(targetPhone);
    const variations = getPhoneVariations(targetPhone);
    variations.forEach((v) => candidateKeys.add(v));
  }

  let existingCanonicalUid = "";

  // Check phone mapping doc to discover mapped UID concurrently
  if (targetPhone) {
    try {
      const pVars = getPhoneVariations(targetPhone);
      const mappingResults = await Promise.all(
        pVars.map(async (pVar) => {
          try {
            const mapSnap = await getDocWithTimeout(
              doc(firestoreDb, "phone_mappings", pVar),
              10000,
            );
            if (mapSnap && mapSnap.exists()) {
              const mapData = mapSnap.data();
              const mappedUid = mapData?.uid;
              const mapPhone = mapData?.phone;
              if (mappedUid && !mappedUid.startsWith("demo-uid-")) {
                if (!mapPhone || phonesMatch(targetPhone, mapPhone)) {
                  return mappedUid as string;
                }
              }
            }
          } catch (e) {}
          return null;
        }),
      );

      mappingResults.forEach((mappedUid) => {
        if (mappedUid) {
          candidateKeys.add(mappedUid);
          if (!existingCanonicalUid) {
            existingCanonicalUid = mappedUid;
          }
        }
      });
    } catch (e) {
      console.warn("[ProfileService] Mapping lookup non-fatal:", e);
    }
  }

  // 2. Concurrently fetch all candidate Firestore documents
  let networkError: any = null;
  const chunks: any[] = [];
  await Promise.all(
    Array.from(candidateKeys).map(async (key) => {
      try {
        const snap = await getDocWithTimeout(doc(firestoreDb, "users", key), 10000);
        if (snap && snap.exists()) {
          const sData = snap.data();
          const docPhone = sData?.phone || sData?.profile?.phone;
          // Security isolation: only add chunk if phone matches or is not specified
          if (!targetPhone || !docPhone || phonesMatch(targetPhone, docPhone)) {
            chunks.push({ ...sData, _docId: snap.id });
          } else {
            console.warn(
              `[ProfileService] Discarding foreign doc ${snap.id} with phone ${docPhone} for target phone ${targetPhone}`,
            );
          }
        }
      } catch (err) {
        networkError = err;
      }
    }),
  );

  // If no chunks found yet and phone is known, query users collection using all variations
  if (chunks.length === 0 && targetPhone) {
    try {
      const variations = getPhoneVariations(targetPhone);
      const qPromises = variations.map(async (pVar) => {
        try {
          const q = query(collection(firestoreDb, "users"), where("phone", "==", pVar), limit(2));
          const qSnap = await getDocsWithTimeout(q, 10000);
          if (qSnap && !qSnap.empty) {
            qSnap.docs.forEach((d: any) => {
              const dData = d.data();
              const dPhone = dData?.phone || dData?.profile?.phone;
              if (!dPhone || phonesMatch(targetPhone, dPhone)) {
                chunks.push({ ...dData, _docId: d.id });
              }
            });
          }
        } catch (e) {}
      });
      await Promise.all(qPromises);
    } catch (e) {
      networkError = e;
    }
  }

  // Fallback to Admin SDK server profile lookup if client queries found nothing
  if (chunks.length === 0 && (targetPhone || uidOrPhone)) {
    try {
      const serverRes = await fetch("/api/get-user-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: targetPhone, uid: uidOrPhone, pin: fallbackPin }),
      });
      if (serverRes.ok) {
        const sData: any = await serverRes.json();
        if (sData?.success && sData?.user) {
          const uPhone = sData.user.phone || sData.user.profile?.phone;
          if (!targetPhone || !uPhone || phonesMatch(targetPhone, uPhone)) {
            chunks.push({ ...sData.user, _docId: sData.uid || uidOrPhone });
          }
        }
      }
    } catch (_) {}
  }

  // 3. Collect local Dexie user strictly matching targetPhone or uidOrPhone
  let localDexieUser: any = null;
  try {
    if (targetPhone) {
      const phoneVars = getPhoneVariations(targetPhone);
      for (const pVar of phoneVars) {
        localDexieUser = await dexieDb.users.where("phone").equals(pVar).first();
        if (localDexieUser) break;
      }
    }
    if (!localDexieUser && uidOrPhone) {
      localDexieUser = await dexieDb.users.where("firebaseUid").equals(uidOrPhone).first();
      if (
        localDexieUser &&
        targetPhone &&
        localDexieUser.phone &&
        !phonesMatch(targetPhone, localDexieUser.phone)
      ) {
        localDexieUser = null; // Do not use foreign user
      }
    }
  } catch (e) {}

  if (localDexieUser) {
    chunks.push(localDexieUser);
  }

  // 4. Collect localStorage user strictly if it matches this user
  try {
    const savedStr = safeLocalStorage.getItem("minha_banca_user");
    if (savedStr) {
      const parsed = JSON.parse(savedStr);
      if (parsed) {
        const pPhone = parsed.phone;
        const matchesPhone = targetPhone && pPhone && phonesMatch(targetPhone, pPhone);
        const matchesUid = uidOrPhone && parsed.firebaseUid === uidOrPhone;
        if (
          matchesPhone ||
          (matchesUid && (!targetPhone || !pPhone || phonesMatch(targetPhone, pPhone)))
        ) {
          chunks.push(parsed);
        }
      }
    }
  } catch (e) {}

  if (chunks.length === 0) {
    if (networkError) throw networkError;
    return null;
  }

  // 5. Progressively merge all verified chunks into one robust profile
  let merged: User = {} as User;
  for (const chunk of chunks) {
    merged = mergeUserDataSafely(merged, chunk);
  }

  // Double check that the merged identity never adopts a foreign phone number
  if (targetPhone) {
    merged.phone = targetPhone;
  }

  // Ensure fallback values if specified
  if (targetPhone && !merged.phone) {
    merged.phone = targetPhone;
  }
  if (fallbackPin && !merged.pin) {
    merged.pin = sanitizePin(fallbackPin);
  }

  // Determine the true authoritative Firebase Auth UID (Single Canonical UID per Account)
  // 1. If phone_mappings already has a canonical UID registered, that UID is IMMUTABLE and SOVEREIGN!
  // 2. If merged data from cloud or local has a valid non-phone UID, preserve it.
  // 3. Fallback to auth.currentUser?.uid only for brand-new registrations.
  let authoritativeUid = existingCanonicalUid;

  if (!authoritativeUid) {
    for (const chunk of chunks) {
      const cUid = chunk.firebaseUid || chunk._docId;
      if (cUid && !cUid.startsWith("+") && isNaN(Number(cUid)) && !cUid.startsWith("demo-uid-")) {
        authoritativeUid = cUid;
        break;
      }
    }
  }

  if (!authoritativeUid) {
    authoritativeUid =
      auth.currentUser?.uid ||
      (!merged.firebaseUid?.startsWith("+") && isNaN(Number(merged.firebaseUid))
        ? merged.firebaseUid
        : "") ||
      (!uidOrPhone.startsWith("+") && isNaN(Number(uidOrPhone)) ? uidOrPhone : "") ||
      merged.phone;
  }

  merged.firebaseUid = authoritativeUid;

  // 6. Persist healed profile to Firestore, Dexie, and localStorage
  try {
    // Write to Firestore primary user doc
    if (
      authoritativeUid &&
      authoritativeUid !== "demo-uid-mz" &&
      authoritativeUid !== "demo-uid-br" &&
      auth.currentUser?.uid === authoritativeUid
    ) {
      const writeDocRef = doc(firestoreDb, "users", authoritativeUid);
      await setDocWithTimeout(writeDocRef, withoutPlaintextPin(merged), { merge: true }, 4000).catch((e) => {
        console.warn("[ProfileService] Write merged profile non-fatal:", e);
      });

      // Update phone mapping - ONLY establish or update with authoritativeUid
      if (merged.phone) {
        const variations = getPhoneVariations(merged.phone);
        await Promise.all(
          variations.map((pVar) =>
            setDocWithTimeout(
              doc(firestoreDb, "phone_mappings", pVar),
              { uid: authoritativeUid, phone: merged.phone },
              { merge: true },
              3000,
            ).catch(() => {}),
          ),
        );
      }
    }
  } catch (err) {
    console.warn("[ProfileService] Cloud sync during profile merge non-fatal:", err);
  }

  // Profile merging never enrolls a new PIN over an existing local verifier.
  merged = await protectLocalUser(merged, localDexieUser);
  // Save to Dexie
  try {
    if (localDexieUser && localDexieUser.id) {
      merged.id = localDexieUser.id;
      await dexieDb.users.update(localDexieUser.id, merged as any);
    } else {
      const newId = await dexieDb.users.add(merged);
      merged.id = newId;
    }
  } catch (e) {
    console.warn("[ProfileService] Dexie update non-fatal:", e);
  }

  // Save to localStorage
  safeLocalStorage.setItem("minha_banca_user", JSON.stringify(merged));

  return merged;
}

/**
 * Resolves user role and access level information
 */
export function getUserRoleInfo(
  user: User | null | undefined,
  activeBanca: any,
  currentMembership: any,
): UserRoleInfo {
  if (!user) {
    return {
      roleType: "member",
      title: "Membro",
      badgeLabel: "MEMBRO",
      badgeColor: "bg-neutral-100 text-neutral-700 border-neutral-200",
      description: "Conta sem banca ativa vinculada",
      isSystemAdmin: false,
      isBancaOwner: false,
    };
  }

  // 1. Check System Admin
  const isSysAdmin =
    ADMIN_PHONES.includes(user.phone || "") ||
    (user as any).role === "admin" ||
    (user as any).isAdmin === true;

  if (isSysAdmin) {
    return {
      roleType: "admin",
      title: "Administrador do Sistema",
      badgeLabel: "ADMINISTRADOR",
      badgeColor: "bg-amber-100 text-amber-900 border-amber-300 font-black",
      description: "Gestão total da plataforma, suporte global e supervisão de bancas",
      isSystemAdmin: true,
      isBancaOwner: true,
    };
  }

  // 2. Check Banca Owner
  const isOwner =
    activeBanca?.ownerUid === user.firebaseUid ||
    activeBanca?.ownerUid === user.phone ||
    activeBanca?.id === `banca_${user.firebaseUid}` ||
    activeBanca?.id === `banca-${user.firebaseUid}` ||
    activeBanca?.id === "banca_default" ||
    (!currentMembership && !activeBanca?.ownerUid);

  if (isOwner) {
    return {
      roleType: "owner",
      title: "Proprietário da Banca",
      badgeLabel: "PROPRIETÁRIO",
      badgeColor: "bg-blue-100 text-blue-900 border-blue-300 font-bold",
      description: "Titular responsável pela banca, finanças e membros da equipa",
      isSystemAdmin: false,
      isBancaOwner: true,
    };
  }

  // 3. Check Team Roles
  if (currentMembership?.role === "manager") {
    return {
      roleType: "manager",
      title: "Gerente da Banca",
      badgeLabel: "GERENTE",
      badgeColor: "bg-emerald-100 text-emerald-900 border-emerald-300 font-bold",
      description: "Gestor operacional com permissões avançadas na banca",
      isSystemAdmin: false,
      isBancaOwner: false,
    };
  }

  if (currentMembership?.role === "employee") {
    return {
      roleType: "employee",
      title: "Funcionário da Banca",
      badgeLabel: "FUNCIONÁRIO",
      badgeColor: "bg-indigo-100 text-indigo-900 border-indigo-300 font-bold",
      description: "Operador autorizado para vendas e movimentações comerciais",
      isSystemAdmin: false,
      isBancaOwner: false,
    };
  }

  return {
    roleType: "member",
    title: "Membro da Equipa",
    badgeLabel: "MEMBRO",
    badgeColor: "bg-neutral-100 text-neutral-800 border-neutral-300 font-medium",
    description: "Utilizador associado às operações da banca",
    isSystemAdmin: false,
    isBancaOwner: false,
  };
}
