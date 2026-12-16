// The version is never written by hand: every build stamps its own moment
// (__MB_BUILD_ID__, set in vite.config.ts) and publishes the same value in
// /version.json, so each address shows the version that is really live there.
declare const __MB_BUILD_ID__: string | undefined;

/** "2026.12.16.1432": the build's date and time in Maputo (UTC+2, no clock changes). */
export function versionFromBuild(buildId: string | number): string {
  const at = Number(buildId);
  if (!Number.isFinite(at) || at <= 0) return "0";
  const local = new Date(at + 2 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${local.getUTCFullYear()}.${pad(local.getUTCMonth() + 1)}.${pad(local.getUTCDate())}.${pad(local.getUTCHours())}${pad(local.getUTCMinutes())}`;
}

export const APP_BUILD_ID = typeof __MB_BUILD_ID__ === "string" && __MB_BUILD_ID__ ? __MB_BUILD_ID__ : "0";
export const APP_VERSION = versionFromBuild(APP_BUILD_ID);
export const APP_BUILD_DATE = APP_BUILD_ID === "0" ? "" : new Date(Number(APP_BUILD_ID)).toISOString();

const BUILD_KEY = "minha_banca_app_build";
const VERSION_KEY = "minha_banca_app_version";
const RECEIVED_KEY = "minha_banca_app_received_at";

export interface AppVersionDetails {
  version: string;
  buildId: string;
  buildDate: string;
  environment: "Produção" | "Preview";
  lastUpdateFormatted: string;
  lastUpdateTimestamp: number;
}

export function getAppEnvironment(): "Produção" | "Preview" {
  if (typeof window === "undefined") return "Produção";
  const host = window.location.hostname.toLowerCase();
  if (host.includes("localhost") || host.includes("127.0.0.1") || /(^|\.)(id-)?preview/.test(host)) return "Preview";
  return "Produção";
}

export function formatDateTime(at: number): string {
  const d = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Remembers when this device first ran the current build, which is the moment it
 * received the update. Returns that moment (null where storage is unavailable).
 */
export function noteRunningBuild(now: number = Date.now()): number | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = Number(localStorage.getItem(RECEIVED_KEY) || "0");
    if (localStorage.getItem(BUILD_KEY) === APP_BUILD_ID && stored > 0) return stored;
    localStorage.setItem(BUILD_KEY, APP_BUILD_ID);
    localStorage.setItem(VERSION_KEY, APP_VERSION);
    localStorage.setItem(RECEIVED_KEY, String(now));
    return now;
  } catch {
    return null;
  }
}

export function getAppVersionInfo(): AppVersionDetails {
  const receivedAt = noteRunningBuild() ?? (Number(APP_BUILD_ID) || Date.now());
  return {
    version: APP_VERSION,
    buildId: APP_BUILD_ID,
    buildDate: APP_BUILD_DATE,
    environment: getAppEnvironment(),
    lastUpdateFormatted: formatDateTime(receivedAt),
    lastUpdateTimestamp: receivedAt,
  };
}
