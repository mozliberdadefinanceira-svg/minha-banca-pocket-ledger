/**
 * Utility for PIN sanitization, type safety, and detailed authentication logging.
 */

/**
 * Sanitizes any input into a clean string PIN.
 * - Handles numeric inputs (e.g., 1234, 123 -> "0123" if missing leading zero)
 * - Trims whitespace
 * - Ensures empty or null values return ""
 */
export function sanitizePin(pin: any): string {
  if (pin === null || pin === undefined) return "";
  const str = String(pin).trim();
  if (!str) return "";

  // If input is purely digits and has fewer than 4 characters (e.g. stored as number 123),
  // pad with leading zeroes to restore standard 4-digit PIN representation.
  if (/^\d+$/.test(str) && str.length < 4) {
    return str.padStart(4, "0");
  }

  return str;
}

export interface PinComparisonResult {
  match: boolean;
  cleanInput: string;
  cleanStored: string;
  rawInput: any;
  rawStored: any;
  rawInputType: string;
  rawStoredType: string;
}

/**
 * Compares an input PIN against a stored PIN and prints diagnostic logs.
 */
export function comparePins(
  inputPin: any,
  storedPin: any,
  context: string = "PIN Check",
): PinComparisonResult {
  const cleanInput = sanitizePin(inputPin);
  const cleanStored = sanitizePin(storedPin);

  const rawInputType = typeof inputPin;
  const rawStoredType = typeof storedPin;
  const match = cleanStored !== "" && cleanInput !== "" && cleanStored === cleanInput;

  console.log(`🔑 [${context}] PIN Comparison Result:`, {
    match,
    cleanInput: cleanInput ? "****" : "",
    cleanStored: cleanStored ? "****" : "",
    rawInputType,
    rawStoredType,
    details: match
      ? `SUCCESS: PIN verification successful.`
      : `MISMATCH / FAIL: Input PIN did not match stored credentials.`,
  });

  return {
    match,
    cleanInput,
    cleanStored,
    rawInput: inputPin,
    rawStored: storedPin,
    rawInputType,
    rawStoredType,
  };
}

/**
 * Logs key events during PIN retrieval or modification.
 */
export function logPinEvent(event: string, metadata: Record<string, any>): void {
  const safe = Object.fromEntries(Object.entries(metadata).map(([key, value]) => [key, /pin|password|stored|input/i.test(key) ? "[redacted]" : value]));
  console.log(`🛡️ [PIN Security Event: ${event}]`, safe);
}

/**
 * Centralized canonicalization of phone numbers.
 * Enforces a single authoritative format for each country (e.g. +258XXXXXXXXX for Mozambique).
 * All equivalent variations (+258..., 258..., 08..., 8...) resolve to the exact same canonical string.
 */
export function canonicalizePhone(phone: string): string {
  if (!phone) return "";
  const trimmed = String(phone).trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";

  // Mozambique: 9 digits starting with 8 (82, 83, 84, 85, 86, 87)
  if (digits.length === 9 && digits.startsWith("8")) {
    return `+258${digits}`;
  }
  // Mozambique: 10 digits starting with 08 (local format with leading zero)
  if (digits.length === 10 && digits.startsWith("08")) {
    return `+258${digits.substring(1)}`;
  }
  // Mozambique: 12 digits starting with 2588
  if (digits.length === 12 && digits.startsWith("258")) {
    return `+${digits}`;
  }
  // Mozambique: 13 digits starting with 0258
  if (digits.length === 13 && digits.startsWith("0258")) {
    return `+${digits.substring(1)}`;
  }
  // Brazil: 12 or 13 digits starting with 55
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
    return `+${digits}`;
  }
  // Brazil: 10 or 11 digits (DDD + number)
  if (digits.length === 10 || digits.length === 11) {
    return `+55${digits}`;
  }
  // If original string explicitly started with +
  if (trimmed.startsWith("+")) {
    return `+${digits}`;
  }
  // Default to +258 for 9-digit numbers in general
  if (digits.length === 9) {
    return `+258${digits}`;
  }

  return `+${digits}`;
}

/**
 * Normalizes a phone number to its authoritative canonical representation.
 */
export function normalizePhone(phone: string): string {
  return canonicalizePhone(phone);
}

/**
 * Generates all valid format variations of a phone number
 * (e.g. +258841234567, 258841234567, 841234567, 0841234567)
 * to ensure accounts stored under different historical formats in Firestore/Dexie are fully discoverable.
 */
export function getPhoneVariations(phone: string): string[] {
  if (!phone) return [];
  const canonical = canonicalizePhone(phone);
  const variations = new Set<string>();

  if (canonical) {
    variations.add(canonical);
    const digits = canonical.replace(/\D/g, "");
    variations.add(digits);

    // Mozambique variations
    if (canonical.startsWith("+258") && canonical.length === 13) {
      const national9 = canonical.substring(4); // 8XXXXXXXX
      variations.add(national9);
      variations.add(`0${national9}`); // 08XXXXXXXX
      variations.add(`258${national9}`);
    }

    // Brazil variations
    if (canonical.startsWith("+55") && canonical.length >= 13) {
      const national = canonical.substring(3);
      variations.add(national);
      variations.add(`0${national}`);
      variations.add(`55${national}`);
    }
  }

  // Also include the raw sanitized input if not empty
  const rawClean = String(phone)
    .replace(/\s+/g, "")
    .replace(/[^\d+]/g, "");
  if (rawClean) {
    variations.add(rawClean);
    if (rawClean.startsWith("+")) {
      variations.add(rawClean.substring(1));
    }
  }

  return Array.from(variations).filter(Boolean);
}
