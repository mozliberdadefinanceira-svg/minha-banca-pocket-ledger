import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { RefreshCw, X, Sparkles } from 'lucide-react';
import { recordAppUpdate } from '../config/version';

export default function UpdatePrompt() {
  const [isVisible, setIsVisible] = useState(false);
  const [swRegistration, setSwRegistration] = useState<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    const handleUpdateAvailable = (e: any) => {
      console.log('Detected PWA service worker update is ready.');
      setSwRegistration(e.detail);
      setIsVisible(true);
    };

    window.addEventListener('sw-update-available', handleUpdateAvailable);

    // Also poll/check if a service worker is already waiting on mount
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((reg) => {
        if (reg && reg.waiting) {
          console.log('Service Worker is already in waiting state on mount.');
          setSwRegistration(reg);
          setIsVisible(true);
        }
      });
    }

    return () => {
      window.removeEventListener('sw-update-available', handleUpdateAvailable);
    };
  }, []);

  const handleUpdateClick = () => {
    recordAppUpdate();

    if (swRegistration && swRegistration.waiting) {
      // Send skip waiting message
      swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
    
    // Fallback or secondary: hard reload to fetch fresh code
    setTimeout(() => {
      window.location.reload();
    }, 200);
  };

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          initial={{ opacity: 0, y: 50, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 50, scale: 0.95 }}
          className="fixed bottom-24 md:bottom-8 left-4 right-4 md:left-auto md:right-8 md:w-96 bg-neutral-900 text-white rounded-2xl shadow-2xl z-50 p-4 border border-neutral-800 flex flex-col space-y-3"
          id="pwa-update-banner"
        >
          <div className="flex items-start justify-between space-x-3">
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 bg-orange-500/10 text-orange-500 rounded-xl flex items-center justify-center shrink-0 border border-orange-500/20">
                <Sparkles className="w-5 h-5 text-[#F97316] animate-pulse" />
              </div>
              <div className="text-left">
                <h4 className="text-xs font-black text-white tracking-wide leading-none">
                  Uma nova versão está disponível.
                </h4>
                <p className="text-[10px] text-neutral-400 mt-1.5 leading-normal">
                  Uma atualização do Minha Banca foi publicada com melhorias de estabilidade.
                </p>
              </div>
            </div>
            <button 
              onClick={() => setIsVisible(false)}
              className="p-1 rounded-full hover:bg-neutral-800 text-neutral-500 hover:text-white transition-colors cursor-pointer"
              title="Dispensar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <button
            onClick={handleUpdateClick}
            className="w-full bg-[#F97316] text-white text-xs font-black py-2.5 px-4 rounded-xl shadow-md hover:bg-[#F97316]/90 transition-all cursor-pointer flex items-center justify-center space-x-2"
            id="pwa-update-btn-action"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Atualizar agora</span>
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
