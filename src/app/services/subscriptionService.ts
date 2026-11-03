import { User } from "../types";
import { isAdmin as checkIsAdmin } from "../firebase";

export const TEST_CODE = "MB-7D-X8F4P2";

const ADMIN_UIDS = ["AeFhlkWG5MgTinLV9MsDNyVjqER2"];
const ADMIN_EMAILS = ["mtchiwass@gmail.com", "oliviaarlindo105@gmail.com"];
const ADMIN_PHONES_LIST = [
  "+258840773823",
  "258840773823",
  "840773823",
  "+258840000000",
  "258840000000",
  "840000000",
  "+5511999999999",
  "5511999999999",
];

export const isAdmin = (user: User | null | undefined | string | any): boolean => {
  if (!user) return false;

  // If string passed directly (UID, email, or phone)
  if (typeof user === "string") {
    const val = user.trim();
    if (ADMIN_UIDS.includes(val)) return true;
    if (ADMIN_EMAILS.includes(val.toLowerCase())) return true;
    const cleanDigits = val.replace(/\D/g, "");
    if (
      ADMIN_PHONES_LIST.some((p) => p.replace(/\D/g, "") === cleanDigits && cleanDigits.length >= 8)
    )
      return true;
    if (val.toLowerCase().includes("@minhabanca.app")) {
      const emailUser = val.toLowerCase().split("@")[0].replace(/\D/g, "");
      if (
        ["840773823", "840000000", "5511999999999"].some(
          (p) => emailUser.endsWith(p) || p.endsWith(emailUser),
        )
      )
        return true;
    }
    return checkIsAdmin(val);
  }

  const userAny = user as any;
  const uid = userAny.firebaseUid || userAny.uid || userAny.id || "";
  if (ADMIN_UIDS.includes(String(uid))) return true;

  const email = (userAny.email || userAny.profile?.email || "").toLowerCase();
  if (ADMIN_EMAILS.includes(email)) return true;
  if (email.includes("@minhabanca.app")) {
    const emailUser = email.split("@")[0].replace(/\D/g, "");
    if (
      ["840773823", "840000000", "5511999999999"].some(
        (p) => emailUser.endsWith(p) || p.endsWith(emailUser),
      )
    )
      return true;
  }

  const phone = userAny.phone || userAny.phoneNumber || userAny.profile?.phone || "";
  const cleanPhone = String(phone).replace(/\D/g, "");
  if (ADMIN_PHONES_LIST.some((p) => p.replace(/\D/g, "") === cleanPhone && cleanPhone.length >= 8))
    return true;

  if (userAny.role === "admin" || userAny.isAdmin === true || userAny.isSuperAdmin === true)
    return true;
  if (userAny.profile?.role === "admin" || userAny.profile?.isAdmin === true) return true;

  return checkIsAdmin(phone);
};

export const validateTestCode = (code: string): boolean => {
  return code.trim() === TEST_CODE;
};

export const calculatePlanExpiryDate = (
  planId: string,
  activationDateInput?: Date | string | number | null,
  customDays?: number,
): Date => {
  const activationDate = activationDateInput ? new Date(activationDateInput) : new Date();
  const validActivation = !isNaN(activationDate.getTime()) ? activationDate : new Date();

  const expiryDate = new Date(validActivation.getTime());
  const normalized = (planId || "").toLowerCase().replace("plano_", "").trim();

  if (customDays && customDays > 0) {
    expiryDate.setDate(expiryDate.getDate() + customDays);
    return expiryDate;
  }

  if (["teste", "test", "trial", "7", "7days", "semanal"].includes(normalized)) {
    expiryDate.setDate(expiryDate.getDate() + 7);
  } else if (["teste_15", "15days", "15"].includes(normalized)) {
    expiryDate.setDate(expiryDate.getDate() + 15);
  } else if (["teste_30", "30days"].includes(normalized)) {
    expiryDate.setDate(expiryDate.getDate() + 30);
  } else if (["mensal", "monthly", "1", "1_mes", "1mes"].includes(normalized)) {
    const currentDay = expiryDate.getDate();
    expiryDate.setMonth(expiryDate.getMonth() + 1);
    if (expiryDate.getDate() !== currentDay) {
      expiryDate.setDate(0);
    }
  } else if (
    ["trimestral", "quarterly", "3", "3months", "3_meses", "3meses", "tri"].includes(normalized)
  ) {
    const currentDay = expiryDate.getDate();
    expiryDate.setMonth(expiryDate.getMonth() + 3);
    if (expiryDate.getDate() !== currentDay) {
      expiryDate.setDate(0);
    }
  } else if (
    ["semestral", "semiannual", "half_year", "6", "6months", "6_meses", "6meses", "sem"].includes(
      normalized,
    )
  ) {
    const currentDay = expiryDate.getDate();
    expiryDate.setMonth(expiryDate.getMonth() + 6);
    if (expiryDate.getDate() !== currentDay) {
      expiryDate.setDate(0);
    }
  } else if (
    ["anual", "annual", "12", "12_meses", "12meses", "1_ano", "1ano"].includes(normalized)
  ) {
    const currentDay = expiryDate.getDate();
    expiryDate.setMonth(expiryDate.getMonth() + 12);
    if (expiryDate.getDate() !== currentDay) {
      expiryDate.setDate(0);
    }
  } else if (
    [
      "bianual",
      "dois_anos",
      "2years",
      "two_years",
      "2_anos",
      "biennial",
      "2anos",
      "dois anos",
      "24",
      "24_meses",
    ].includes(normalized)
  ) {
    const currentDay = expiryDate.getDate();
    expiryDate.setMonth(expiryDate.getMonth() + 24);
    if (expiryDate.getDate() !== currentDay) {
      expiryDate.setDate(0);
    }
  } else {
    // Default fallback (1 month)
    const currentDay = expiryDate.getDate();
    expiryDate.setMonth(expiryDate.getMonth() + 1);
    if (expiryDate.getDate() !== currentDay) {
      expiryDate.setDate(0);
    }
  }

  return expiryDate;
};

/**
 * Calculates the exact new expiration date for a plan activation or renewal.
 *
 * CORE MATHEMATICAL RULE:
 * - If the user currently has an ACTIVE plan (future expiration date > now):
 *   NEW_EXPIRATION = CURRENT_EXPIRATION + NEW_PLAN_DURATION
 *   (Existing paid time is 100% preserved and extended).
 *
 * - If the user is NEW or their plan has ALREADY EXPIRED (expiration date <= now or null):
 *   NEW_EXPIRATION = NOW + NEW_PLAN_DURATION
 */
export const calculateRenewalExpiry = (
  existingExpiresAt: string | Date | number | null | undefined,
  newPlanId: string,
  customDays?: number,
): {
  newExpiryDate: Date;
  isRenewal: boolean;
  baseDate: Date;
  daysAdded: number;
} => {
  let parsedCurrentExp: Date | null = null;
  if (existingExpiresAt) {
    try {
      if (typeof (existingExpiresAt as any).toDate === "function") {
        parsedCurrentExp = (existingExpiresAt as any).toDate();
      } else if ((existingExpiresAt as any).seconds !== undefined) {
        parsedCurrentExp = new Date((existingExpiresAt as any).seconds * 1000);
      } else {
        const d = new Date(existingExpiresAt as any);
        if (!isNaN(d.getTime())) parsedCurrentExp = d;
      }
    } catch (e) {
      parsedCurrentExp = null;
    }
  }

  const now = new Date();
  const isCurrentlyActive =
    parsedCurrentExp !== null &&
    !isNaN(parsedCurrentExp.getTime()) &&
    parsedCurrentExp.getTime() > now.getTime();

  // Base date is current expiry if active, or today if expired / new
  const baseDate =
    isCurrentlyActive && parsedCurrentExp ? new Date(parsedCurrentExp.getTime()) : now;
  const newExpiryDate = calculatePlanExpiryDate(newPlanId, baseDate, customDays);

  const diffTime = newExpiryDate.getTime() - baseDate.getTime();
  const daysAdded = Math.round(diffTime / (1000 * 60 * 60 * 24));

  return {
    newExpiryDate,
    isRenewal: isCurrentlyActive,
    baseDate,
    daysAdded,
  };
};

/**
 * Validates and preserves the real subscription expiry. Never alters genuine history.
 */
export const getCorrectedSubscriptionExpiry = (user: any): Date | null => {
  if (!user) return null;
  return null; // Never automatically mutate or alter the real user subscription dates
};

export const getPlanExpirationDate = (
  planId: string,
  activationDateInput?: string | Date | null,
): Date => {
  return calculatePlanExpiryDate(planId, activationDateInput || new Date());
};

export const verifyPaymentProof = async (proofData: {
  image?: string;
  mimeType?: string;
  text?: string;
  expectedAmount: number;
  expectedRecipient: string;
  expectedPlan: string;
  country: "MZ" | "BR";
}) => {
  try {
    const response = await fetch("/api/verify-payment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(proofData),
    });

    if (!response.ok) {
      throw new Error("Falha na verificação de pagamento.");
    }

    return await response.json();
  } catch (err) {
    console.error("Subscription Service Error:", err);
    throw err;
  }
};
