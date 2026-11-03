/**
 * Safe date parsing and formatting utilities to prevent "RangeError: Invalid time value".
 */

export function safeParseDate(val: any): Date | null {
  if (val === null || val === undefined || val === "") return null;
  if (val instanceof Date) {
    return isNaN(val.getTime()) ? null : val;
  }
  if (typeof val === "object") {
    if (typeof val.toDate === "function") {
      try {
        const d = val.toDate();
        return isNaN(d.getTime()) ? null : d;
      } catch {
        return null;
      }
    }
    if (typeof val.seconds === "number") {
      const d = new Date(val.seconds * 1000);
      return isNaN(d.getTime()) ? null : d;
    }
    if (typeof val._seconds === "number") {
      const d = new Date(val._seconds * 1000);
      return isNaN(d.getTime()) ? null : d;
    }
  }
  try {
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

export function safeToISOString(val: any, fallback?: string): string {
  const d = safeParseDate(val);
  if (d) {
    try {
      return d.toISOString();
    } catch {
      // Fall through to fallback
    }
  }
  if (fallback !== undefined) return fallback;
  return new Date().toISOString();
}

export function safeFormatDate(
  val: any,
  locale = "pt-PT",
  options?: Intl.DateTimeFormatOptions,
  fallback = "",
): string {
  const d = safeParseDate(val);
  if (!d) return fallback;
  try {
    return d.toLocaleDateString(locale, options);
  } catch {
    return fallback;
  }
}

export function safeFormatDateTime(
  val: any,
  locale = "pt-PT",
  options?: Intl.DateTimeFormatOptions,
  fallback = "",
): string {
  const d = safeParseDate(val);
  if (!d) return fallback;
  try {
    return d.toLocaleString(locale, options);
  } catch {
    return fallback;
  }
}

export function safeFormatTime(
  val: any,
  locale = "pt-PT",
  options?: Intl.DateTimeFormatOptions,
  fallback = "",
): string {
  const d = safeParseDate(val);
  if (!d) return fallback;
  try {
    return d.toLocaleTimeString(locale, options);
  } catch {
    return fallback;
  }
}
