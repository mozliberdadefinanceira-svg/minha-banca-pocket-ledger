import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';

/**
 * Inicializa os recursos nativos do Android via Capacitor.
 * Se o app estiver a correr na Web/PWA, as chamadas são silenciosamente ignoradas.
 */
export async function initNativeBridge(): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  try {
    // 1. Configurar barra de status nativa
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#F97316' });
  } catch (err) {
    console.warn('[NativeBridge] StatusBar config notice:', err);
  }

  try {
    // 2. Esconder a SplashScreen suavemente após a inicialização
    setTimeout(async () => {
      try {
        await SplashScreen.hide({ fadeOutDuration: 300 });
      } catch (err) {
        console.warn('[NativeBridge] SplashScreen hide notice:', err);
      }
    }, 600);
  } catch (err) {
    console.warn('[NativeBridge] SplashScreen notice:', err);
  }

  try {
    // 3. Gerir o botão "Voltar" (Hardware Back Button) do Android
    App.addListener('backButton', ({ canGoBack }) => {
      // Dispara um evento personalizado para que modais abertos no React possam se fechar
      const customBackEvent = new CustomEvent('native-back-pressed', { cancelable: true });
      const wasPrevented = !window.dispatchEvent(customBackEvent);

      if (wasPrevented) {
        // Algum modal ou componente interceptou o evento e fechou-se
        return;
      }

      // Se houver histórico de navegação
      if (canGoBack && window.history.length > 1) {
        window.history.back();
      } else {
        // Minimizar a app em vez de fechar abruptamente se estiver na tela inicial
        App.minimizeApp().catch(() => {
          App.exitApp();
        });
      }
    });
  } catch (err) {
    console.warn('[NativeBridge] BackButton listener notice:', err);
  }
}
