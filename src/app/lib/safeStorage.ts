import { withoutPlaintextPin } from "./localPin";
const memoryStorage: Record<string, string> = {};

export const safeLocalStorage = {
  getItem(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      console.warn("LocalStorage is blocked or unavailable, using in-memory fallback.", e);
      return memoryStorage[key] || null;
    }
  },
  setItem(key: string, value: string): void {
    if (key === "minha_banca_user" || key === "minha_banca_real_user_backup") {
      try { value = JSON.stringify(withoutPlaintextPin(JSON.parse(value))); } catch { return; }
    }
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      console.warn("LocalStorage is blocked or unavailable, using in-memory fallback.", e);
      memoryStorage[key] = value;
    }
  },
  removeItem(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch (e) {
      console.warn("LocalStorage is blocked or unavailable, using in-memory fallback.", e);
      delete memoryStorage[key];
    }
  },
};
