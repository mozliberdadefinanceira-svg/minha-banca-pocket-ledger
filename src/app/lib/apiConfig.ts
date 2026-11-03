import { Capacitor } from "@capacitor/core";
import { safeLocalStorage } from "./safeStorage";

/**
 * URL base do backend para quando a aplicação estiver a rodar nativamente no Android.
 * No PWA no navegador, o caminho relativo '/api/...' é utilizado diretamente.
 */
const DEFAULT_REMOTE_API_BASE = "https://minhabanca.pages.dev";

export function getApiBaseUrl(): string {
  // Se estiver a rodar na Web (PWA), usa o mesmo host
  if (!Capacitor.isNativePlatform()) {
    return "";
  }

  // 1. Variável de ambiente Vite (se configurada)
  const envUrl = (import.meta as any).env?.VITE_API_BASE_URL;
  if (envUrl && typeof envUrl === "string" && envUrl.trim().length > 0) {
    return envUrl.trim().replace(/\/+$/, "");
  }

  // 2. Override manual salvo nas configurações locais (se o usuário/admin alterar)
  try {
    const saved = safeLocalStorage.getItem("mb_custom_api_url");
    if (saved && saved.startsWith("http")) {
      return saved.trim().replace(/\/+$/, "");
    }
  } catch {
    // ignorar
  }

  // 3. Fallback de produção do Cloudflare Pages
  return DEFAULT_REMOTE_API_BASE;
}

/**
 * Converte um caminho relativo de API (ex: '/api/verify-payment') para a URL correta
 * dependendo de estar a correr no PWA (web) ou no Android (Capacitor).
 */
export function getApiUrl(endpoint: string): string {
  const cleanEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const base = getApiBaseUrl();
  return base ? `${base}${cleanEndpoint}` : cleanEndpoint;
}

/**
 * Inicializa um interceptor transparente de fetch no Android para redirecionar chamadas
 * relativas de /api/ para o backend remoto de forma universal e segura, sem quebrar chamadas locais ou Firebase.
 */
export function setupNativeApiInterceptor(): void {
  if (typeof window === "undefined") return;
  if (!Capacitor.isNativePlatform()) return;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    try {
      if (typeof input === "string") {
        if (input.startsWith("/api/") || input.startsWith("api/")) {
          const fullUrl = getApiUrl(input.startsWith("/") ? input : `/${input}`);
          return await originalFetch(fullUrl, init);
        }
      } else if (input instanceof URL) {
        if (input.pathname.startsWith("/api/")) {
          const fullUrl = getApiUrl(input.pathname + input.search);
          return await originalFetch(fullUrl, init);
        }
      } else if (input instanceof Request) {
        const urlStr = input.url;
        if (urlStr.startsWith("/") && urlStr.startsWith("/api/")) {
          const fullUrl = getApiUrl(urlStr);
          const newRequest = new Request(fullUrl, input);
          return await originalFetch(newRequest, init);
        }
      }
    } catch (e) {
      console.warn("[NativeApiInterceptor] Error rewriting relative API fetch:", e);
    }

    return originalFetch(input, init);
  };

  console.log(
    "[NativeApiInterceptor] Interceptor ativo para chamadas nativas Android. Base:",
    getApiBaseUrl(),
  );
}
