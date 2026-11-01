/**
 * Utility helpers for device origin detection and relative timestamp formatting
 */

export function detectDeviceOrigin(): string {
  if (typeof window === 'undefined') return 'Servidor';

  const ua = navigator.userAgent;
  const isStandalone = 
    window.matchMedia('(display-mode: standalone)').matches || 
    (navigator as any).standalone === true ||
    document.referrer.includes('android-app://');

  let os = 'Dispositivo';
  if (/Android/i.test(ua)) os = 'Celular Android';
  else if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Windows/i.test(ua)) os = 'Computador Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'Mac OS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = '';
  if (/Edg/i.test(ua)) browser = 'Edge';
  else if (/Chrome/i.test(ua)) browser = 'Chrome';
  else if (/Safari/i.test(ua)) browser = 'Safari';
  else if (/Firefox/i.test(ua)) browser = 'Firefox';

  if (isStandalone) {
    return `${os} (PWA instalado)`;
  }

  if (browser) {
    return `${os} (${browser})`;
  }

  return os;
}

export function getRelativeTime(timestamp: string | number | Date | null | undefined): string {
  if (!timestamp) return 'Nunca';

  let time: number;
  if (timestamp instanceof Date) {
    time = timestamp.getTime();
  } else if (typeof timestamp === 'number') {
    time = timestamp;
  } else {
    time = new Date(timestamp).getTime();
  }

  if (isNaN(time) || time <= 0) return 'Nunca';

  const now = Date.now();
  const diffMs = now - time;
  if (diffMs < 0) return 'agora mesmo';

  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 5) return 'agora mesmo';
  if (diffSec < 60) return `há ${diffSec} segundos`;

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return diffMin === 1 ? 'há 1 minuto' : `há ${diffMin} minutos`;
  }

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return diffHours === 1 ? 'há 1 hora' : `há ${diffHours} horas`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) {
    return diffDays === 1 ? 'há 1 dia' : `há ${diffDays} dias`;
  }

  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) {
    return diffMonths === 1 ? 'há 1 mês' : `há ${diffMonths} meses`;
  }

  const diffYears = Math.floor(diffDays / 365);
  return diffYears === 1 ? 'há 1 ano' : `há ${diffYears} anos`;
}
