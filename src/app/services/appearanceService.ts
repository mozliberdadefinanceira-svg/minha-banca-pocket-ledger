import { doc } from "@/app/shims/firestore";
import { db as dexieDb } from "../db/db";
import { db as firestoreDb, setDoc, getCanonicalUid, triggerCloudSync } from "../firebase";
import { safeLocalStorage } from "../lib/safeStorage";
import { canonicalizePhone } from "../lib/pinUtils";

export type PrimaryColorId = "cinza" | "roxo" | "rosa";
export type ThemeMode = "light" | "dark" | "system";

export interface PrimaryColorOption {
  id: PrimaryColorId;
  label: string;
  hex: string;
  description: string;
  textOnPrimary: string;
}

export interface ThemeOption {
  id: ThemeMode;
  label: string;
  description: string;
}

export const PRIMARY_COLOR_OPTIONS: PrimaryColorOption[] = [
  {
    id: "cinza",
    label: "Cinza",
    hex: "#808080",
    description: "Neutro, elegante e equilibrado para o dia a dia",
    textOnPrimary: "#FFFFFF",
  },
  {
    id: "roxo",
    label: "Violeta",
    hex: "#7F00FF",
    description: "Moderno, vibrante e de forte presença visual",
    textOnPrimary: "#FFFFFF",
  },
  {
    id: "rosa",
    label: "Rosa",
    hex: "#FF97CF",
    description: "Suave, acolhedor e com contraste otimizado",
    textOnPrimary: "#1F121A",
  },
];

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: "light",
    label: "Claro",
    description: "Mantém a aparência clara padrão com a cor principal escolhida",
  },
  {
    id: "dark",
    label: "Escuro",
    description: "Fundos escuros suaves com textos claros e boa legibilidade",
  },
  {
    id: "system",
    label: "Automático",
    description: "Acompanha automaticamente a preferência de tema do dispositivo",
  },
];

export function normalizePrimaryColor(val?: string | null): PrimaryColorId {
  if (!val) return "cinza";
  const clean = String(val).trim().toLowerCase();
  if (clean === "roxo" || clean === "violeta" || clean === "#7f00ff") return "roxo";
  if (clean === "rosa" || clean === "#ff97cf") return "rosa";
  if (clean === "cinza" || clean === "#808080") return "cinza";
  return "cinza";
}

export function normalizeThemeMode(val?: string | null): ThemeMode {
  if (!val) return "light";
  const clean = String(val).trim().toLowerCase();
  if (clean === "dark" || clean === "escuro") return "dark";
  if (clean === "system" || clean === "auto" || clean === "automatico" || clean === "automático")
    return "system";
  return "light";
}

export function getPrimaryColorOption(colorId?: string | null): PrimaryColorOption {
  const normalized = normalizePrimaryColor(colorId);
  return PRIMARY_COLOR_OPTIONS.find((c) => c.id === normalized) || PRIMARY_COLOR_OPTIONS[0];
}

function getUidStorageKey(uid: string): string {
  return `minha_banca_appearance_uid_${uid}`;
}

function getPhoneStorageKey(phone: string): string {
  const clean = canonicalizePhone(phone);
  return `minha_banca_appearance_phone_${clean}`;
}

export interface StoredAppearancePrefs {
  primaryColor: PrimaryColorId;
  theme: ThemeMode;
  preferencesUpdatedAt: number;
}

export function getStoredAppearanceForUser(user?: any): StoredAppearancePrefs | null {
  if (!user) return null;
  try {
    if (user.firebaseUid) {
      const rawUid = safeLocalStorage.getItem(getUidStorageKey(user.firebaseUid));
      if (rawUid) {
        const parsed = JSON.parse(rawUid);
        if (parsed && parsed.primaryColor) {
          return {
            primaryColor: normalizePrimaryColor(parsed.primaryColor),
            theme: normalizeThemeMode(parsed.theme),
            preferencesUpdatedAt: Number(parsed.preferencesUpdatedAt) || 0,
          };
        }
      }
    }
    if (user.phone) {
      const rawPhone = safeLocalStorage.getItem(getPhoneStorageKey(user.phone));
      if (rawPhone) {
        const parsed = JSON.parse(rawPhone);
        if (parsed && parsed.primaryColor) {
          return {
            primaryColor: normalizePrimaryColor(parsed.primaryColor),
            theme: normalizeThemeMode(parsed.theme),
            preferencesUpdatedAt: Number(parsed.preferencesUpdatedAt) || 0,
          };
        }
      }
    }
  } catch (e) {
    console.warn("[Appearance] Failed to read stored appearance:", e);
  }
  return null;
}

export function persistAppearanceLocallyForUser(
  user: any,
  primaryColor: PrimaryColorId,
  theme: ThemeMode,
  preferencesUpdatedAt: number = Date.now(),
) {
  if (!user) return;
  const payload: StoredAppearancePrefs = {
    primaryColor: normalizePrimaryColor(primaryColor),
    theme: normalizeThemeMode(theme),
    preferencesUpdatedAt,
  };
  try {
    if (user.firebaseUid) {
      safeLocalStorage.setItem(getUidStorageKey(user.firebaseUid), JSON.stringify(payload));
    }
    if (user.phone) {
      safeLocalStorage.setItem(getPhoneStorageKey(user.phone), JSON.stringify(payload));
    }
  } catch (e) {
    console.warn("[Appearance] Failed to persist appearance locally:", e);
  }
}

export function resolveEffectiveUserAppearance(user?: any): {
  primaryColor: PrimaryColorId;
  theme: ThemeMode;
  preferencesUpdatedAt: number;
} {
  if (!user) {
    return { primaryColor: "cinza", theme: "light", preferencesUpdatedAt: 0 };
  }

  const localStored = getStoredAppearanceForUser(user);
  const userPrefTime = Number(user.preferencesUpdatedAt || 0);
  const storedPrefTime = Number(localStored?.preferencesUpdatedAt || 0);

  // If local storage has a newer explicit preference timestamp (e.g. offline edit before cloud sync), prefer it
  if (localStored && storedPrefTime > userPrefTime) {
    return {
      primaryColor: localStored.primaryColor,
      theme: localStored.theme,
      preferencesUpdatedAt: storedPrefTime,
    };
  }

  // If user record has explicit primaryColor/theme from Firestore/Dexie
  if (user.primaryColor || user.theme) {
    const resolved = {
      primaryColor: normalizePrimaryColor(user.primaryColor),
      theme: normalizeThemeMode(user.theme),
      preferencesUpdatedAt: userPrefTime || Date.now(),
    };
    persistAppearanceLocallyForUser(
      user,
      resolved.primaryColor,
      resolved.theme,
      resolved.preferencesUpdatedAt,
    );
    return resolved;
  }

  // Fallback to localStored if present
  if (localStored) {
    return localStored;
  }

  // Existing accounts without saved preferences default automatically to Cinza (#808080) and Claro ('light')
  return {
    primaryColor: "cinza",
    theme: "light",
    preferencesUpdatedAt: 0,
  };
}

let systemThemeMediaQuery: MediaQueryList | null = null;
let systemThemeListener: ((e: MediaQueryListEvent) => void) | null = null;

export function getEffectiveTheme(themeMode: ThemeMode): "light" | "dark" {
  if (themeMode === "dark") return "dark";
  if (themeMode === "light") return "light";
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

export function applyAppearanceToDOM(primaryColor?: string | null, themeMode?: string | null) {
  if (typeof document === "undefined") return;

  const normalizedColor = normalizePrimaryColor(primaryColor);
  const normalizedThemeMode = normalizeThemeMode(themeMode);
  const effectiveTheme = getEffectiveTheme(normalizedThemeMode);

  const root = document.documentElement;
  root.setAttribute("data-primary-color", normalizedColor);
  root.setAttribute("data-theme-mode", normalizedThemeMode);
  root.setAttribute("data-theme", effectiveTheme);

  if (effectiveTheme === "dark") {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }

  // Update theme-color meta tag for mobile browsers / PWA status bar
  try {
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute("content", effectiveTheme === "dark" ? "#121212" : "#F3EDE2");
    }
  } catch (e) {}

  // Manage system theme change listener when in 'system' mode
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    if (systemThemeMediaQuery && systemThemeListener) {
      try {
        systemThemeMediaQuery.removeEventListener("change", systemThemeListener);
      } catch (e) {}
      systemThemeListener = null;
    }

    if (normalizedThemeMode === "system") {
      systemThemeMediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
      systemThemeListener = (event: MediaQueryListEvent) => {
        const nextEffective = event.matches ? "dark" : "light";
        root.setAttribute("data-theme", nextEffective);
        if (nextEffective === "dark") {
          root.classList.add("dark");
        } else {
          root.classList.remove("dark");
        }
        try {
          const metaThemeColor = document.querySelector('meta[name="theme-color"]');
          if (metaThemeColor) {
            metaThemeColor.setAttribute(
              "content",
              nextEffective === "dark" ? "#121212" : "#F3EDE2",
            );
          }
        } catch (e) {}
      };
      try {
        systemThemeMediaQuery.addEventListener("change", systemThemeListener);
      } catch (e) {}
    }
  }
}

export async function saveUserAppearancePreferences(
  user: any,
  updates: { primaryColor?: PrimaryColorId; theme?: ThemeMode },
  onUserUpdate?: (updatedUser: any) => void,
): Promise<any> {
  if (!user) return null;

  const current = resolveEffectiveUserAppearance(user);
  const nextPrimaryColor = updates.primaryColor
    ? normalizePrimaryColor(updates.primaryColor)
    : current.primaryColor;
  const nextTheme = updates.theme ? normalizeThemeMode(updates.theme) : current.theme;
  const now = Date.now();

  // 1. Apply immediately to DOM
  applyAppearanceToDOM(nextPrimaryColor, nextTheme);

  // 2. Build updated user object
  const updatedUser = {
    ...user,
    primaryColor: nextPrimaryColor,
    theme: nextTheme,
    preferencesUpdatedAt: now,
    updatedAt: now,
  };

  // 3. Persist per-UID and per-phone in localStorage + active session
  persistAppearanceLocallyForUser(updatedUser, nextPrimaryColor, nextTheme, now);
  try {
    safeLocalStorage.setItem("minha_banca_user", JSON.stringify(updatedUser));
  } catch (e) {}

  // 4. Notify React state immediately
  if (onUserUpdate) {
    onUserUpdate(updatedUser);
  }

  // 5. Update local Dexie DB
  try {
    if (updatedUser.id) {
      await dexieDb.users.update(updatedUser.id, {
        primaryColor: nextPrimaryColor,
        theme: nextTheme,
        preferencesUpdatedAt: now,
        updatedAt: now,
      } as any);
    } else {
      const firstUser = await dexieDb.users.toCollection().first();
      if (firstUser && firstUser.id) {
        await dexieDb.users.update(firstUser.id, {
          primaryColor: nextPrimaryColor,
          theme: nextTheme,
          preferencesUpdatedAt: now,
          updatedAt: now,
        } as any);
      }
    }
  } catch (e) {
    console.warn("[Appearance] Dexie update warning:", e);
  }

  // 6. Sync to Cloud Firestore for multi-device synchronization (skip demo accounts)
  const rawUid = updatedUser.firebaseUid || updatedUser.phone;
  if (rawUid && !String(rawUid).startsWith("demo-uid-")) {
    try {
      const canonicalUid = await getCanonicalUid(rawUid, updatedUser.phone);
      const targetUid = canonicalUid || rawUid;
      if (targetUid) {
        await setDoc(
          doc(firestoreDb, "users", targetUid),
          {
            primaryColor: nextPrimaryColor,
            theme: nextTheme,
            preferencesUpdatedAt: now,
            updatedAt: now,
          },
          { merge: true },
        );
      }
    } catch (err) {
      console.warn(
        "[Appearance] Offline or deferred cloud write for preferences, queuing sync:",
        err,
      );
      triggerCloudSync();
    }
  }

  return updatedUser;
}
