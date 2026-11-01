// Auto-generated build version config - updated by scripts/inject_sw_version.js
export const APP_VERSION = "1.0.3";
export const APP_BUILD_ID = "1792864344046";
export const APP_BUILD_DATE = "2026-10-24T17:52:24.046Z";

export interface AppVersionDetails {
  version: string;
  buildId: string;
  buildDate: string;
  environment: 'Produção' | 'Preview';
  lastUpdateFormatted: string;
  lastUpdateTimestamp: number;
}

export function getAppEnvironment(): 'Produção' | 'Preview' {
  if (typeof window === 'undefined') return 'Produção';
  const host = window.location.hostname.toLowerCase();
  
  if (
    host.includes('ais-dev') || 
    host.includes('ais-pre') || 
    host.includes('localhost') || 
    host.includes('127.0.0.1')
  ) {
    return 'Preview';
  }
  return 'Produção';
}

export function getAppVersionInfo(): AppVersionDetails {
  const lastUpdateTs = Number(APP_BUILD_ID) || Date.now();

  const d = new Date(lastUpdateTs);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const lastUpdateFormatted = `${day}/${month}/${year} às ${hours}:${minutes}`;

  return {
    version: APP_VERSION,
    buildId: APP_BUILD_ID,
    buildDate: APP_BUILD_DATE,
    environment: getAppEnvironment(),
    lastUpdateFormatted,
    lastUpdateTimestamp: lastUpdateTs
  };
}

export function recordAppUpdate(): AppVersionDetails {
  if (typeof window !== 'undefined') {
    localStorage.removeItem('minha_banca_last_app_update');
    localStorage.setItem('minha_banca_app_version', APP_VERSION);
    localStorage.setItem('minha_banca_app_build', APP_BUILD_ID);
  }
  return getAppVersionInfo();
}
