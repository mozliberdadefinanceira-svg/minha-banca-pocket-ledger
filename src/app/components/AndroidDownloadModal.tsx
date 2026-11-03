import React, { useState, useEffect } from "react";
import { Smartphone, Share, Laptop, X, ShieldCheck, Sparkles, Info } from "lucide-react";
import Logo from "./Logo";
import { safeLocalStorage } from "../lib/safeStorage";

interface AndroidDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  user?: any;
  isPostRegistration?: boolean;
  onContinueToDashboard?: () => void;
}

export const AndroidDownloadModal: React.FC<AndroidDownloadModalProps> = ({
  isOpen,
  onClose,
  isPostRegistration = false,
  onContinueToDashboard,
}) => {
  const [activeTab, setActiveTab] = useState<"android" | "ios" | "desktop">("android");
  const [installPromptEvent, setInstallPromptEvent] = useState<any>(null);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    };
  }, []);

  if (!isOpen) return null;

  const handleInstallClick = async () => {
    if (installPromptEvent) {
      installPromptEvent.prompt();
      const { outcome } = await installPromptEvent.userChoice;
      if (outcome === "accepted") {
        onClose();
      }
      setInstallPromptEvent(null);
    } else {
      alert(
        'Para instalar, abra o menu do seu navegador (três pontos) e selecione "Instalar aplicação" ou "Adicionar ao ecrã inicial".',
      );
    }
  };

  const handleContinue = () => {
    safeLocalStorage.setItem("minha_banca_pwa_dismissed", "true");
    if (onContinueToDashboard) {
      onContinueToDashboard();
    } else {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-neutral-900/75 backdrop-blur-xs overflow-y-auto">
      <div
        className="w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-neutral-100 overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-200"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pwa-modal-title"
      >
        {/* Header Visual com Identidade Oficial */}
        <div className="bg-gradient-to-br from-[#F97316] via-[#EA580C] to-[#C2410C] p-6 text-white relative overflow-hidden">
          <div className="absolute top-0 right-0 w-48 h-48 bg-white/10 rounded-full blur-2xl -mr-12 -mt-12 pointer-events-none" />
          <div className="relative z-10 flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="p-2.5 bg-white rounded-2xl shadow-md shrink-0">
                <Logo size={48} />
              </div>
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/25 text-white text-[10px] font-black uppercase tracking-wider mb-1">
                  <Smartphone className="w-3 h-3" />
                  Aplicação PWA
                </div>
                <h2
                  id="pwa-modal-title"
                  className="text-xl sm:text-2xl font-black tracking-tight leading-tight"
                >
                  Instalar Minha Banca
                </h2>
                <p className="text-xs text-orange-100 mt-0.5 font-medium">
                  {isPostRegistration
                    ? "A sua conta foi criada com sucesso! Adicione ao ecrã inicial para acesso rápido."
                    : "Aceda ao seu negócio diretamente a partir do ecrã inicial, com suporte offline."}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded-full bg-white/20 hover:bg-white/30 text-white transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Corpo do Modal com Aviso de Desenvolvimento Nativo e Abas */}
        <div className="p-5 sm:p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Aviso sobre o aplicativo nativo em desenvolvimento */}
          <div className="p-3.5 bg-amber-50 border border-amber-200/80 rounded-2xl flex items-start gap-3">
            <Info className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 space-y-1">
              <p className="font-black">Aplicativo Nativo em Desenvolvimento</p>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                O aplicativo nativo oficial está em desenvolvimento avançado. Em breve poderá
                receber e instalar a nova aplicação nativa. Enquanto isso, utilize e instale a
                versão PWA (Progressive Web App) abaixo, que funciona exatamente como um aplicativo
                no seu telemóvel ou computador.
              </p>
            </div>
          </div>

          {/* Seletor de Dispositivo */}
          <div className="space-y-2 pt-1">
            <span className="text-[11px] font-bold text-neutral-500 uppercase tracking-wider block">
              Escolha o seu dispositivo para ver as instruções de instalação PWA:
            </span>
            <div className="grid grid-cols-3 gap-2 bg-neutral-100 p-1.5 rounded-2xl">
              <button
                onClick={() => setActiveTab("android")}
                className={`py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  activeTab === "android"
                    ? "bg-white text-neutral-900 shadow-sm"
                    : "text-neutral-500 hover:text-neutral-900"
                }`}
              >
                <Smartphone className="w-3.5 h-3.5 text-[#F97316]" />
                <span>Android</span>
              </button>

              <button
                onClick={() => setActiveTab("ios")}
                className={`py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  activeTab === "ios"
                    ? "bg-white text-neutral-900 shadow-sm"
                    : "text-neutral-500 hover:text-neutral-900"
                }`}
              >
                <Share className="w-3.5 h-3.5 text-blue-500" />
                <span>iPhone / iPad</span>
              </button>

              <button
                onClick={() => setActiveTab("desktop")}
                className={`py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  activeTab === "desktop"
                    ? "bg-white text-neutral-900 shadow-sm"
                    : "text-neutral-500 hover:text-neutral-900"
                }`}
              >
                <Laptop className="w-3.5 h-3.5 text-emerald-600" />
                <span>Computador</span>
              </button>
            </div>
          </div>

          {/* Instruções Conforme a Aba Selecionada */}
          <div className="bg-neutral-50 rounded-2xl p-4.5 border border-neutral-200/80 space-y-4 text-left">
            {activeTab === "android" && (
              <div className="space-y-3 text-xs text-neutral-700">
                <div className="font-bold text-neutral-900 flex items-center gap-2">
                  <span className="w-5 h-5 bg-orange-100 text-[#F97316] rounded-full flex items-center justify-center text-[10px] font-black shrink-0">
                    1
                  </span>
                  No Google Chrome ou Edge no Android:
                </div>
                <p className="text-[11px] text-neutral-600 pl-7 leading-relaxed">
                  Abra o menu do navegador (três pontos verticais no canto superior direito).
                </p>

                <div className="font-bold text-neutral-900 flex items-center gap-2 pt-1">
                  <span className="w-5 h-5 bg-orange-100 text-[#F97316] rounded-full flex items-center justify-center text-[10px] font-black shrink-0">
                    2
                  </span>
                  Selecione "Instalar aplicação" ou "Adicionar ao ecrã inicial":
                </div>
                <p className="text-[11px] text-neutral-600 pl-7 leading-relaxed">
                  Confirme para colocar o ícone oficial do Minha Banca diretamente no seu ecrã
                  principal.
                </p>

                {installPromptEvent && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleInstallClick}
                      className="w-full py-3 px-4 bg-[#F97316] hover:bg-[#EA580C] text-white font-black text-xs rounded-xl shadow-md transition-all cursor-pointer flex items-center justify-center gap-2"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Instalar Aplicação PWA Agora</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeTab === "ios" && (
              <div className="space-y-3 text-xs text-neutral-700">
                <div className="font-bold text-neutral-900 flex items-center gap-2">
                  <span className="w-5 h-5 bg-orange-100 text-[#F97316] rounded-full flex items-center justify-center text-[10px] font-black shrink-0">
                    1
                  </span>
                  No navegador Safari no iPhone ou iPad:
                </div>
                <p className="text-[11px] text-neutral-600 pl-7 leading-relaxed">
                  Toque no ícone{" "}
                  <strong className="text-neutral-900 flex items-center gap-1 inline-flex">
                    Partilhar <Share className="w-3 h-3 text-blue-500" />
                  </strong>{" "}
                  localizado na barra inferior do Safari.
                </p>

                <div className="font-bold text-neutral-900 flex items-center gap-2 pt-1">
                  <span className="w-5 h-5 bg-orange-100 text-[#F97316] rounded-full flex items-center justify-center text-[10px] font-black shrink-0">
                    2
                  </span>
                  Selecione "Ecrã Principal" (Add to Home Screen):
                </div>
                <p className="text-[11px] text-neutral-600 pl-7 leading-relaxed">
                  Toque em <strong className="text-neutral-900">Adicionar</strong> no canto superior
                  direito para concluir. O ícone aparecerá no seu ecrã.
                </p>
              </div>
            )}

            {activeTab === "desktop" && (
              <div className="space-y-3 text-xs text-neutral-700">
                <div className="font-bold text-neutral-900 flex items-center gap-2">
                  <span className="w-5 h-5 bg-orange-100 text-[#F97316] rounded-full flex items-center justify-center text-[10px] font-black shrink-0">
                    1
                  </span>
                  No computador (Chrome, Edge ou Brave):
                </div>
                <p className="text-[11px] text-neutral-600 pl-7 leading-relaxed">
                  Procure o ícone de instalação (um monitor com uma seta para baixo ou '+') na barra
                  de endereço URL à direita.
                </p>

                <div className="font-bold text-neutral-900 flex items-center gap-2 pt-1">
                  <span className="w-5 h-5 bg-orange-100 text-[#F97316] rounded-full flex items-center justify-center text-[10px] font-black shrink-0">
                    2
                  </span>
                  Alternativa pelo Menu:
                </div>
                <p className="text-[11px] text-neutral-600 pl-7 leading-relaxed">
                  Abra o menu do navegador (três pontos) e clique em{" "}
                  <strong className="text-neutral-900">Instalar Minha Banca...</strong>.
                </p>
              </div>
            )}
          </div>

          {/* Vantagens do PWA */}
          <div className="p-3.5 bg-emerald-50 border border-emerald-200/80 rounded-2xl flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="text-xs text-emerald-900 space-y-0.5">
              <p className="font-bold">Vantagens da Instalação PWA:</p>
              <p className="text-[11px] text-emerald-800 leading-relaxed">
                Funciona offline sem internet, abre em ecrã inteiro sem barras do navegador e poupa
                dados móveis.
              </p>
            </div>
          </div>
        </div>

        {/* Rodapé de Ações */}
        <div className="p-4 sm:p-5 bg-neutral-50 border-t border-neutral-100 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleContinue}
            className="w-full py-3 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-bold rounded-xl transition-all cursor-pointer text-center"
          >
            {isPostRegistration ? "Continuar no navegador" : "Entendi, fechar"}
          </button>
        </div>
      </div>
    </div>
  );
};
