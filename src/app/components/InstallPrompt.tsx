import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Download, X, Share, Smartphone, Laptop, HelpCircle } from "lucide-react";
import { safeLocalStorage } from "../lib/safeStorage";
import { Capacitor } from "@capacitor/core";

export default function InstallPrompt() {
  const isNative = typeof window !== "undefined" && Capacitor.isNativePlatform();

  const [isVisible, setIsVisible] = useState(false);
  const [installPromptEvent, setInstallPromptEvent] = useState<any>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [activeGuideTab, setActiveGuideTab] = useState<"android" | "ios" | "desktop">("android");

  useEffect(() => {
    if (isNative) {
      setIsStandalone(true);
      setIsVisible(false);
      return;
    }

    // 1. Detect standalone PWA mode
    const checkStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as any).standalone === true;

    setIsStandalone(checkStandalone);

    // 2. Detect device type
    const ua = navigator.userAgent || "";
    const isIOSDevice = /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream;
    const isAndroidDevice = /Android/.test(ua);

    if (isIOSDevice) {
      setActiveGuideTab("ios");
    } else if (isAndroidDevice) {
      setActiveGuideTab("android");
    } else {
      setActiveGuideTab("desktop");
    }

    // 3. Check if user dismissed previously
    const dismissed = safeLocalStorage.getItem("minha_banca_pwa_dismissed");
    if (checkStandalone || dismissed === "true") {
      setIsVisible(false);
    } else {
      // Show after a brief delay
      const timer = setTimeout(() => {
        setIsVisible(true);
      }, 3500);
      return () => clearTimeout(timer);
    }

    // 4. Capture beforeinstallprompt event
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e);
      if (!checkStandalone && safeLocalStorage.getItem("minha_banca_pwa_dismissed") !== "true") {
        setIsVisible(true);
      }
    };

    const handleAppInstalled = () => {
      setIsStandalone(true);
      setIsVisible(false);
      setInstallPromptEvent(null);
    };

    const handleOpenModalEvent = () => {
      setShowGuideModal(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener("open-pwa-install-modal", handleOpenModalEvent);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener("open-pwa-install-modal", handleOpenModalEvent);
    };
  }, [isNative]);

  const handleInstallClick = async () => {
    if (installPromptEvent) {
      installPromptEvent.prompt();
      const { outcome } = await installPromptEvent.userChoice;
      if (outcome === "accepted") {
        setIsVisible(false);
        setInstallPromptEvent(null);
      }
    } else {
      setShowGuideModal(true);
    }
  };

  const handleDismiss = () => {
    safeLocalStorage.setItem("minha_banca_pwa_dismissed", "true");
    setIsVisible(false);
  };

  if (isNative || isStandalone) {
    return null;
  }

  return (
    <>
      {/* Elegante Banner PWA na Primeira Entrada */}
      <AnimatePresence>
        {isVisible && !showGuideModal && (
          <motion.div
            initial={{ opacity: 0, y: 60, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 60, scale: 0.95 }}
            className="fixed bottom-20 md:bottom-6 left-4 right-4 md:left-auto md:right-6 md:w-[420px] bg-white border border-orange-200 rounded-3xl shadow-2xl z-50 p-5 flex flex-col space-y-4"
            id="pwa-install-banner"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <img
                  src="/icons/icon-192.png"
                  alt="Minha Banca Logo"
                  className="w-14 h-14 rounded-2xl object-cover shadow-md border border-neutral-100 shrink-0"
                />
                <div>
                  <h4 className="text-sm font-black text-neutral-900 leading-tight">
                    Agora pode instalar o Minha Banca no seu dispositivo!
                  </h4>
                  <p className="text-[11px] text-neutral-500 mt-1 leading-relaxed">
                    Instale o Minha Banca no seu telemóvel ou computador para aceder ao seu negócio
                    de forma mais prática, diretamente a partir do ecrã inicial.
                  </p>
                </div>
              </div>
              <button
                onClick={handleDismiss}
                className="p-1.5 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-700 transition-colors cursor-pointer shrink-0"
                title="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                onClick={handleInstallClick}
                className="col-span-2 bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-black py-3 px-4 rounded-2xl shadow-md shadow-orange-500/20 transition-all cursor-pointer flex items-center justify-center gap-2"
                id="pwa-install-btn-action"
              >
                <Download className="w-4 h-4 stroke-[2.5]" />
                <span>Instalar Aplicativo Agora</span>
              </button>

              <button
                onClick={() => setShowGuideModal(true)}
                className="bg-neutral-100 hover:bg-neutral-200 text-neutral-700 text-[11px] font-bold py-2.5 px-3 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                <HelpCircle className="w-3.5 h-3.5 text-neutral-500" />
                <span>Ver Instruções</span>
              </button>

              <button
                onClick={handleDismiss}
                className="bg-white border border-neutral-200 hover:bg-neutral-50 text-neutral-600 text-[11px] font-bold py-2.5 px-3 rounded-xl transition-all cursor-pointer"
              >
                Continuar no Navegador
              </button>
            </div>

            <div className="flex items-center justify-between pt-1 border-t border-neutral-100 text-[10px] text-neutral-400">
              <span>Acesso rápido e funcionamento offline</span>
              <button
                onClick={handleDismiss}
                className="hover:text-neutral-700 underline font-medium cursor-pointer"
              >
                Não mostrar novamente
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal Completo de Instruções e Seleção de Dispositivo */}
      <AnimatePresence>
        {showGuideModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-neutral-900/70 backdrop-blur-xs flex items-center justify-center z-50 p-4 overflow-y-auto"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl border border-neutral-100 p-6 shadow-2xl max-w-md w-full space-y-5 my-auto"
              id="pwa-guide-modal"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-orange-50 text-[#F97316] rounded-2xl flex items-center justify-center shadow-xs">
                    <Smartphone className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-neutral-900">
                      Instalação do Minha Banca
                    </h3>
                    <p className="text-[11px] text-neutral-400">
                      Escolha o seu dispositivo para ver os passos
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setShowGuideModal(false)}
                  className="p-1.5 rounded-full hover:bg-neutral-100 text-neutral-400 hover:text-neutral-700 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Seletor de Dispositivo (Requirement 4: Ver instruções para outro dispositivo) */}
              <div className="space-y-2">
                <span className="text-[11px] font-bold text-neutral-500 uppercase tracking-wider block">
                  Dispositivo detetado / selecionado:
                </span>
                <div className="grid grid-cols-3 gap-2 bg-neutral-100 p-1 rounded-2xl">
                  <button
                    onClick={() => setActiveGuideTab("android")}
                    className={`py-2 px-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      activeGuideTab === "android"
                        ? "bg-white text-neutral-900 shadow-sm"
                        : "text-neutral-500 hover:text-neutral-900"
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5 text-[#F97316]" />
                    <span>Android</span>
                  </button>

                  <button
                    onClick={() => setActiveGuideTab("ios")}
                    className={`py-2 px-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      activeGuideTab === "ios"
                        ? "bg-white text-neutral-900 shadow-sm"
                        : "text-neutral-500 hover:text-neutral-900"
                    }`}
                  >
                    <Share className="w-3.5 h-3.5 text-blue-500" />
                    <span>iPhone / iPad</span>
                  </button>

                  <button
                    onClick={() => setActiveGuideTab("desktop")}
                    className={`py-2 px-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      activeGuideTab === "desktop"
                        ? "bg-white text-neutral-900 shadow-sm"
                        : "text-neutral-500 hover:text-neutral-900"
                    }`}
                  >
                    <Laptop className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Computador</span>
                  </button>
                </div>
              </div>

              {/* Conteúdo das Instruções por Dispositivo */}
              <div className="bg-neutral-50 rounded-2xl p-4 border border-neutral-200/80 space-y-3.5 text-left">
                {activeGuideTab === "android" && (
                  <div className="space-y-3 text-xs text-neutral-700">
                    <div className="font-bold text-neutral-900 flex items-center gap-1.5">
                      <span className="w-5 h-5 bg-orange-100 text-[#F97316] rounded-full flex items-center justify-center text-[10px]">
                        1
                      </span>
                      No navegador Google Chrome / Edge no Android:
                    </div>
                    <p className="text-[11px] text-neutral-600 pl-6 leading-relaxed">
                      Toque no botão{" "}
                      <strong className="text-neutral-900">Instalar Aplicativo</strong> abaixo (se
                      disponível) ou abra o menu do navegador (três pontos verticais no canto
                      superior direito).
                    </p>
                    <div className="font-bold text-neutral-900 flex items-center gap-1.5 pt-1">
                      <span className="w-5 h-5 bg-orange-100 text-[#F97316] rounded-full flex items-center justify-center text-[10px]">
                        2
                      </span>
                      Selecione "Instalar aplicação" ou "Adicionar ao ecrã inicial":
                    </div>
                    <p className="text-[11px] text-neutral-600 pl-6 leading-relaxed">
                      Confirme a instalação para colocar o ícone oficial do Minha Banca diretamente
                      no seu ecrã principal.
                    </p>
                  </div>
                )}

                {activeGuideTab === "ios" && (
                  <div className="space-y-3 text-xs text-neutral-700">
                    <div className="font-bold text-neutral-900 flex items-center gap-1.5">
                      <span className="w-5 h-5 bg-orange-100 text-[#F97316] rounded-full flex items-center justify-center text-[10px]">
                        1
                      </span>
                      No navegador Safari no iPhone ou iPad:
                    </div>
                    <p className="text-[11px] text-neutral-600 pl-6 leading-relaxed">
                      Toque no botão{" "}
                      <strong className="text-neutral-900 flex items-center gap-1">
                        Partilhar <Share className="w-3 h-3 text-blue-500" />
                      </strong>{" "}
                      na barra inferior do Safari.
                    </p>
                    <div className="font-bold text-neutral-900 flex items-center gap-1.5 pt-1">
                      <span className="w-5 h-5 bg-orange-100 text-[#F97316] rounded-full flex items-center justify-center text-[10px]">
                        2
                      </span>
                      Selecione "Ecrã Principal" (Add to Home Screen):
                    </div>
                    <p className="text-[11px] text-neutral-600 pl-6 leading-relaxed">
                      Toque em <strong>Adicionar</strong> no canto superior direito. O Minha Banca
                      ficará instalado como uma aplicação autónoma.
                    </p>
                  </div>
                )}

                {activeGuideTab === "desktop" && (
                  <div className="space-y-3 text-xs text-neutral-700">
                    <div className="font-bold text-neutral-900 flex items-center gap-1.5">
                      <span className="w-5 h-5 bg-orange-100 text-[#F97316] rounded-full flex items-center justify-center text-[10px]">
                        1
                      </span>
                      No computador (Chrome, Edge ou Brave):
                    </div>
                    <p className="text-[11px] text-neutral-600 pl-6 leading-relaxed">
                      Procure o ícone de instalação (um monitor com uma seta para baixo ou um ícone
                      de '+' ) na barra de endereço URL à direita.
                    </p>
                    <div className="font-bold text-neutral-900 flex items-center gap-1.5 pt-1">
                      <span className="w-5 h-5 bg-orange-100 text-[#F97316] rounded-full flex items-center justify-center text-[10px]">
                        2
                      </span>
                      Alternativa pelo Menu:
                    </div>
                    <p className="text-[11px] text-neutral-600 pl-6 leading-relaxed">
                      Abra o menu do navegador (três pontos) e clique em{" "}
                      <strong>Instalar Minha Banca...</strong>.
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-1">
                {installPromptEvent && activeGuideTab === "android" && (
                  <button
                    onClick={() => {
                      setShowGuideModal(false);
                      handleInstallClick();
                    }}
                    className="w-full bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-black py-3 px-4 rounded-xl shadow-md transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    <span>Instalar Agora Automaticamente</span>
                  </button>
                )}

                <button
                  onClick={() => {
                    setShowGuideModal(false);
                    setIsVisible(false);
                    safeLocalStorage.setItem("minha_banca_pwa_dismissed", "true");
                  }}
                  className="w-full bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-bold py-3 rounded-xl transition-colors cursor-pointer"
                >
                  Continuar no Navegador
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
