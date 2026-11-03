import { isAdmin } from "../services/subscriptionService";

export function normalizeShopNameForCode(shopName: string): string {
  if (!shopName) return "";

  // 1. Remove accents
  const noAccents = shopName.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  // 2. Uppercase
  const upper = noAccents.toUpperCase();

  // 3. Replace spaces with hyphens, remove multiple consecutive hyphens
  const withHyphens = upper.replace(/\s+/g, "-");

  // 4. Remove all characters that are not A-Z, 0-9, or hyphens
  const cleaned = withHyphens.replace(/[^A-Z0-9-]/g, "");

  // 5. Clean up any trailing or leading hyphens
  const finalCode = cleaned.replace(/^-+|-+$/g, "");

  return finalCode;
}

export function deduplicateUsers<T extends Record<string, any>>(users: T[]): T[] {
  if (!Array.isArray(users)) return [];
  const normalizePhone = (p: any) =>
    p
      ? String(p)
          .replace(/[^0-9]/g, "")
          .slice(-9)
      : "";

  const userMap = new Map<string, T>();
  const phoneToKeyMap = new Map<string, string>();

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

  const isPlanActive = (u: any): boolean => {
    if (!u) return false;
    const status = String(u.subscriptionStatus || "").toLowerCase();
    const plan = String(u.subscriptionPlan || "").toLowerCase();
    if (
      status === "cancelled" ||
      status === "canceled" ||
      status === "revoked" ||
      u.isCancelled === true ||
      plan === "none"
    ) {
      return false;
    }
    const expMs = getMs(u.subscriptionExpiresAt);
    if (expMs > 0) return expMs > Date.now();
    return (
      ["active", "paid", "trial", "approved"].includes(status) && plan !== "none" && plan !== ""
    );
  };

  users.forEach((u) => {
    if (!u) return;
    const rawUid = String(u.firebaseUid || u.id || "").trim();
    if (!rawUid) return;
    const phoneNorm = normalizePhone(u.phone);

    // Determine canonical key: prefer firebaseUid if it's a real Auth UID (not starting with + and length >= 20)
    let canonicalKey = rawUid;
    let oldKeyToDelete: string | null = null;

    if (phoneNorm && phoneToKeyMap.has(phoneNorm)) {
      canonicalKey = phoneToKeyMap.get(phoneNorm)!;
    } else if (phoneNorm) {
      for (const [k, existing] of userMap.entries()) {
        if (normalizePhone((existing as any).phone) === phoneNorm) {
          canonicalKey = k;
          break;
        }
      }
    }

    const isRawAuthUid = rawUid.length >= 20 && !rawUid.startsWith("+");
    const isCanonicalPhone = canonicalKey.startsWith("+") || canonicalKey.length < 20;
    if (isRawAuthUid && isCanonicalPhone) {
      oldKeyToDelete = canonicalKey;
      canonicalKey = rawUid;
    }

    if (oldKeyToDelete && userMap.has(oldKeyToDelete)) {
      const oldObj = userMap.get(oldKeyToDelete)!;
      userMap.delete(oldKeyToDelete);
      userMap.set(canonicalKey, oldObj);
      if (phoneNorm) phoneToKeyMap.set(phoneNorm, canonicalKey);
    }

    const existing = userMap.get(canonicalKey);
    if (!existing) {
      userMap.set(canonicalKey, {
        ...u,
        firebaseUid: canonicalKey.startsWith("+") ? u.firebaseUid || canonicalKey : canonicalKey,
      });
      if (phoneNorm) phoneToKeyMap.set(phoneNorm, canonicalKey);
    } else {
      // Smart Merge: Guarantee non-empty valid fields are preserved
      const merged: any = { ...existing, ...u };

      // Preserve shopName & fullName
      const isValidName = (s: any) =>
        s && typeof s === "string" && s.trim() !== "" && s.trim() !== "Sem nome";
      if (!isValidName(u.shopName) && isValidName(existing.shopName)) {
        merged.shopName = existing.shopName;
      }
      if (!isValidName(u.fullName) && isValidName(existing.fullName)) {
        merged.fullName = existing.fullName;
      }
      if (!u.phone && existing.phone) {
        merged.phone = existing.phone;
      }

      // Preserve Subscription Status
      const isTargetAdmin = isAdmin(existing) || isAdmin(u);
      if (isTargetAdmin) {
        merged.subscriptionStatus = "active";
        merged.subscriptionPlan = "bianual";
        merged.isCancelled = false;
        merged.lastCancellationReason = null;
      } else {
        const existingIsCancelled =
          existing.subscriptionStatus === "cancelled" || existing.isCancelled === true;
        const uIsCancelled = u.subscriptionStatus === "cancelled" || u.isCancelled === true;

        if (uIsCancelled || existingIsCancelled) {
          merged.subscriptionStatus = "cancelled";
          merged.subscriptionPlan = "none";
          merged.isCancelled = true;
          merged.lastCancellationReason =
            u.lastCancellationReason || existing.lastCancellationReason || "Assinatura cancelada";
          merged.lastCancelledAt =
            u.lastCancelledAt || existing.lastCancelledAt || new Date().toISOString();
          merged.subscriptionExpiresAt = new Date(Date.now() - 1000).toISOString();
        } else {
          const existingActive = isPlanActive(existing);
          const uActive = isPlanActive(u);

          if (existingActive && !uActive) {
            merged.subscriptionPlan = existing.subscriptionPlan;
            merged.subscriptionStatus = existing.subscriptionStatus;
            merged.subscriptionExpiresAt = existing.subscriptionExpiresAt;
            merged.subscriptionStartedAt = existing.subscriptionStartedAt;
          } else if (existingActive && uActive) {
            const expExisting = getMs(existing.subscriptionExpiresAt);
            const expU = getMs(u.subscriptionExpiresAt);
            if (expExisting > expU) {
              merged.subscriptionPlan = existing.subscriptionPlan;
              merged.subscriptionStatus = existing.subscriptionStatus;
              merged.subscriptionExpiresAt = existing.subscriptionExpiresAt;
            }
          }
        }
      }

      // Preserve highest operational counts if present
      merged.productsCount = Math.max(
        Number((existing as any).productsCount || 0),
        Number((u as any).productsCount || 0),
      );
      merged.salesCount = Math.max(
        Number((existing as any).salesCount || 0),
        Number((u as any).salesCount || 0),
      );
      merged.totalStockUnits = Math.max(
        Number((existing as any).totalStockUnits || 0),
        Number((u as any).totalStockUnits || 0),
      );
      merged.totalSold = Math.max(
        Number((existing as any).totalSold || 0),
        Number((u as any).totalSold || 0),
      );
      merged.debtsCount = Math.max(
        Number((existing as any).debtsCount || 0),
        Number((u as any).debtsCount || 0),
      );

      // Earliest createdAt
      const cExisting = getMs(existing.createdAt);
      const cU = getMs(u.createdAt);
      if (cExisting > 0 && (cU === 0 || cExisting < cU)) {
        merged.createdAt = existing.createdAt;
      }

      // Latest activity / sync
      const sExisting = getMs((existing as any).lastSyncAt);
      const sU = getMs((u as any).lastSyncAt);
      if (sExisting > sU) {
        merged.lastSyncAt = (existing as any).lastSyncAt;
      }

      userMap.set(canonicalKey, merged);
      if (phoneNorm) phoneToKeyMap.set(phoneNorm, canonicalKey);
    }
  });

  return Array.from(userMap.values());
}
