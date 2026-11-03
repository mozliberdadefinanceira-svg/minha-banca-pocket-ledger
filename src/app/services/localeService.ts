export type CountryCode = "MZ" | "BR";

export interface LocaleConfig {
  locale: string;
  currencyCode: string;
  currencySymbol: string;
  businessLabel: string;
  symbolPosition: "prefix" | "suffix";
}

const LOCALE_CONFIGS: Record<CountryCode, LocaleConfig> = {
  MZ: {
    locale: "pt-MZ",
    currencyCode: "MZN",
    currencySymbol: "MZN",
    businessLabel: "banca",
    symbolPosition: "suffix",
  },
  BR: {
    locale: "pt-BR",
    currencyCode: "BRL",
    currencySymbol: "R$",
    businessLabel: "loja",
    symbolPosition: "prefix",
  },
};

export function getLocaleConfig(country?: string): LocaleConfig {
  const code = (country === "BR" ? "BR" : "MZ") as CountryCode;
  return LOCALE_CONFIGS[code];
}

export function roundAmount(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function formatNumber(amount: number = 0, country?: string): string {
  const config = getLocaleConfig(country);
  const rounded = roundAmount(amount || 0);
  return (rounded || 0).toLocaleString(config.locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatQty(amount: number = 0, country?: string): string {
  if (amount === undefined || amount === null || isNaN(amount)) return "0,00";
  const config = getLocaleConfig(country);
  const rounded = roundAmount(amount || 0);
  return (rounded || 0).toLocaleString(config.locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatCurrency(amount: number = 0, country?: string): string {
  const config = getLocaleConfig(country);
  const rounded = roundAmount(amount || 0);
  return (rounded || 0).toLocaleString(config.locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatCurrencyWithSymbol(amount: number, country?: string): string {
  const config = getLocaleConfig(country);
  const formatted = formatCurrency(amount, country);
  return config.symbolPosition === "prefix"
    ? `${config.currencySymbol}\u00A0${formatted}`
    : `${formatted}\u00A0${config.currencySymbol}`;
}

/**
 * Resolves a date adjusted to the target country's timezone.
 * 'BR' uses America/Sao_Paulo (UTC-3), 'MZ' uses Africa/Maputo (UTC+2).
 * Returns a Date object whose local time components match the country's local time.
 */
export function getCountryDate(d: any, country?: string): Date {
  let dateObj: Date;
  if (!d) {
    dateObj = new Date();
  } else if (d instanceof Date) {
    dateObj = d;
  } else if (typeof d === "object") {
    if (typeof d.toDate === "function") {
      dateObj = d.toDate();
    } else if (typeof d.toMillis === "function") {
      dateObj = new Date(d.toMillis());
    } else if ("seconds" in d && typeof d.seconds === "number") {
      dateObj = new Date(
        d.seconds * 1000 + (d.nanoseconds ? Math.floor(d.nanoseconds / 1000000) : 0),
      );
    } else if ("_seconds" in d && typeof d._seconds === "number") {
      dateObj = new Date(d._seconds * 1000);
    } else {
      dateObj = new Date(d);
    }
  } else if (typeof d === "number") {
    dateObj = new Date(d);
  } else if (typeof d === "string") {
    const num = Number(d);
    dateObj = !isNaN(num) && num > 100000000000 ? new Date(num) : new Date(d);
  } else {
    dateObj = new Date(d);
  }

  if (isNaN(dateObj.getTime())) return new Date();

  const tz = country === "BR" ? "America/Sao_Paulo" : "Africa/Maputo";
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hour12: false,
    });
    const parts = formatter.formatToParts(dateObj);
    const map: Record<string, number> = {};
    parts.forEach((p) => {
      if (p.type !== "literal") {
        map[p.type] = parseInt(p.value, 10);
      }
    });
    return new Date(map.year, map.month - 1, map.day, map.hour, map.minute, map.second);
  } catch (e) {
    // Fallback using fixed timezone offsets (BR is UTC-3, MZ is UTC+2)
    const offset = country === "BR" ? -3 : 2;
    const utc = dateObj.getTime() + dateObj.getTimezoneOffset() * 60000;
    return new Date(utc + 3600000 * offset);
  }
}

export function formatDecimalsInText(text: string, country?: string): string {
  if (!text) return "";
  const decimalSep = country === "BR" ? "," : ".";
  return text.replace(/(\d)\.(\d)/g, `$1${decimalSep}$2`);
}

/**
 * Retorna a data padrão de vencimento para novas dívidas (Data Atual + 2 dias)
 * no formato YYYY-MM-DD para preenchimento de inputs HTML do tipo date.
 */
export function getDefaultDebtDueDate(country?: string): string {
  const d = getCountryDate(new Date(), country);
  d.setDate(d.getDate() + 2);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Converte com segurança string YYYY-MM-DD em objeto Date evitando variações indevidas de fuso horário
 */
export function parseDateInput(dateStr?: string): Date | undefined {
  if (!dateStr || !dateStr.trim()) return undefined;
  const parts = dateStr.split("-");
  if (parts.length === 3) {
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
      return new Date(year, month, day, 12, 0, 0);
    }
  }
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? undefined : d;
}
