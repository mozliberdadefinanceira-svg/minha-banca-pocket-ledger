import React, { useState, useEffect } from 'react';
import { 
  Info, 
  Globe, 
  Building2, 
  User, 
  MapPin, 
  Calendar, 
  Code, 
  ShieldCheck, 
  RefreshCw, 
  CheckCircle2, 
  DownloadCloud,
  Smartphone
} from 'lucide-react';
import { triggerProcessing } from '../lib/processing';
import { 
  getAppVersionInfo, 
  recordAppUpdate, 
  AppVersionDetails, 
  APP_BUILD_ID, 
  APP_VERSION 
} from '../config/version';

export const AboutSection: React.FC = () => {
  const [isChecking, setIsChecking] = useState(false);
  const [versionInfo, setVersionInfo] = useState<AppVersionDetails>(() => getAppVersionInfo());
  const [hasUpdateAvailable, setHasUpdateAvailable] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<'idle' | 'checking' | 'available' | 'updated'>('idle');

  useEffect(() => {
    setVersionInfo(getAppVersionInfo());

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((reg) => {
        if (reg && reg.waiting) {
          setHasUpdateAvailable(true);
          setUpdateStatus('available');
        }
      });
    }

    const handleUpdateAvailable = () => {
      setHasUpdateAvailable(true);
      setUpdateStatus('available');
    };
    
    window.addEventListener('sw-update-available', handleUpdateAvailable);
    return () => {
      window.removeEventListener('sw-update-available', handleUpdateAvailable);
    };
  }, []);

  const handleCheckForUpdates = async () => {
    if (isChecking) return;
    
    setIsChecking(true);
    setUpdateStatus('checking');
    
    try {
      // 1. Fetch real version from Cloudflare bypass cache
      const response = await fetch('/version.json?t=' + Date.now(), { 
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
      });
      
      if (response.ok) {
        const cloudVersion: any = await response.json();
        
        if (cloudVersion.buildId && cloudVersion.buildId !== APP_BUILD_ID) {
          // Update found!
          setHasUpdateAvailable(true);
          setUpdateStatus('available');
          
          if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg) {
              await reg.update();
            }
          }
          
          // Auto trigger update processing UI
          triggerProcessing('Nova versão disponível! A preparar instalação...', 2000, 'success');
          
          setTimeout(() => {
            handleApplyUpdate();
          }, 2000);
          
          return;
        }
      }
    } catch (e) {
      console.warn('Failed to fetch version.json directly:', e);
    }

    // 2. Fallback SW check
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update();
          if (reg.waiting || reg.installing) {
            setHasUpdateAvailable(true);
            setUpdateStatus('available');
            
            triggerProcessing('Nova versão disponível! A preparar instalação...', 2000, 'success');
            setTimeout(() => {
              handleApplyUpdate();
            }, 2000);
            return;
          }
        }
      } catch (err) {
        console.error('Error during SW update check:', err);
      }
    }

    // No updates found
    setTimeout(() => {
      setIsChecking(false);
      setUpdateStatus('updated');
      triggerProcessing('A sua aplicação já está na versão mais recente.', 2500, 'success');
      
      setTimeout(() => setUpdateStatus('idle'), 3000);
    }, 800);
  };

  const handleApplyUpdate = async () => {
    const updatedDetails = recordAppUpdate();
    setVersionInfo(updatedDetails);
    triggerProcessing('A instalar nova versão e a atualizar cache...', 2000, 'success');
    
    if ('serviceWorker' in navigator) {
      try {
        const registrations = await navigator.serviceWorker.getRegistrations();
        for (const registration of registrations) {
          await registration.unregister();
        }
      } catch (e) {
        console.error('Error unregistering service workers:', e);
      }
    }

    if ('caches' in window) {
      try {
        const keys = await caches.keys();
        for (const key of keys) {
          await caches.delete(key);
        }
      } catch (e) {
        console.error('Error clearing caches:', e);
      }
    }

    setTimeout(() => {
      window.location.reload();
    }, 1500);
  };

  return (
    <div className="bg-white rounded-2xl border border-neutral-200 p-5 shadow-xs space-y-5" id="about-minha-banca-section">
      {/* Header */}
      <div className="border-b border-neutral-100 pb-3 flex items-center justify-between">
        <div className="flex items-center space-x-2.5">
          <div className="p-2 bg-orange-50 text-[#F97316] rounded-xl shrink-0">
            <Info className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-xs font-black text-neutral-800 uppercase tracking-wider">
              Sobre o Minha Banca
            </h3>
            <p className="text-[10px] text-neutral-400">Informações institucionais e oficiais do aplicativo</p>
          </div>
        </div>
        <span className="px-2.5 py-1 bg-orange-50 text-[#F97316] border border-orange-200/60 text-[10px] font-black rounded-lg">
          v{APP_VERSION}
        </span>
      </div>

      {/* Main Identity Hero */}
      <div className="bg-gradient-to-br from-neutral-900 to-neutral-800 text-white p-4.5 rounded-xl shadow-xs space-y-1.5">
        <div className="flex items-center justify-between">
          <h4 className="text-base font-black tracking-tight text-white flex items-center space-x-2">
            <span>Minha Banca</span>
          </h4>
          <span className="text-[10px] font-black uppercase tracking-widest bg-white/10 text-orange-300 px-2 py-0.5 rounded-md border border-white/10">
            Oficial
          </span>
        </div>
        <p className="text-xs text-neutral-300 font-medium leading-relaxed">
          Gestão simples e profissional para o seu negócio.
        </p>
      </div>

      {/* Details Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        
        {/* Brand / Company */}
        <div className="p-3 bg-neutral-50/80 rounded-xl border border-neutral-100 flex items-start space-x-3">
          <div className="p-2 bg-white text-neutral-600 rounded-lg shadow-xs border border-neutral-100 shrink-0">
            <Building2 className="w-4 h-4 text-[#F97316]" />
          </div>
          <div className="min-w-0">
            <span className="text-[9.5px] font-black text-neutral-400 uppercase tracking-wider block">
              Desenvolvido por
            </span>
            <p className="text-xs font-black text-neutral-800 truncate mt-0.5">
              DUCMA
            </p>
          </div>
        </div>

        {/* Creator */}
        <div className="p-3 bg-neutral-50/80 rounded-xl border border-neutral-100 flex items-start space-x-3">
          <div className="p-2 bg-white text-neutral-600 rounded-lg shadow-xs border border-neutral-100 shrink-0">
            <User className="w-4 h-4 text-[#F97316]" />
          </div>
          <div className="min-w-0">
            <span className="text-[9.5px] font-black text-neutral-400 uppercase tracking-wider block">
              Criado por
            </span>
            <p className="text-xs font-black text-neutral-800 truncate mt-0.5">
              Mano Tchiwass
            </p>
          </div>
        </div>

        {/* Origin */}
        <div className="p-3 bg-neutral-50/80 rounded-xl border border-neutral-100 flex items-start space-x-3">
          <div className="p-2 bg-white text-neutral-600 rounded-lg shadow-xs border border-neutral-100 shrink-0">
            <MapPin className="w-4 h-4 text-[#F97316]" />
          </div>
          <div className="min-w-0">
            <span className="text-[9.5px] font-black text-neutral-400 uppercase tracking-wider block">
              Origem
            </span>
            <p className="text-xs font-black text-neutral-800 truncate mt-0.5">
              🇲ℤ Moçambique
            </p>
            <p className="text-[10px] text-neutral-500 font-medium truncate">
              Distrito de Massinga, Moçambique
            </p>
          </div>
        </div>

        {/* Launch Markets */}
        <div className="p-3 bg-neutral-50/80 rounded-xl border border-neutral-100 flex items-start space-x-3">
          <div className="p-2 bg-white text-neutral-600 rounded-lg shadow-xs border border-neutral-100 shrink-0">
            <Globe className="w-4 h-4 text-[#F97316]" />
          </div>
          <div className="min-w-0">
            <span className="text-[9.5px] font-black text-neutral-400 uppercase tracking-wider block">
              Mercados de Lançamento
            </span>
            <div className="flex items-center space-x-2 mt-1">
              <span className="inline-flex items-center space-x-1 px-2 py-0.5 bg-white border border-neutral-200 rounded-md text-[11px] font-bold text-neutral-800 shadow-2xs">
                <span>🇲ℤ</span>
                <span>Moçambique</span>
              </span>
              <span className="inline-flex items-center space-x-1 px-2 py-0.5 bg-white border border-neutral-200 rounded-md text-[11px] font-bold text-neutral-800 shadow-2xs">
                <span>🇧🇷</span>
                <span>Brasil</span>
              </span>
            </div>
          </div>
        </div>

        {/* Launch Date */}
        <div className="p-3 bg-neutral-50/80 rounded-xl border border-neutral-100 flex items-start space-x-3">
          <div className="p-2 bg-white text-neutral-600 rounded-lg shadow-xs border border-neutral-100 shrink-0">
            <Calendar className="w-4 h-4 text-[#F97316]" />
          </div>
          <div className="min-w-0">
            <span className="text-[9.5px] font-black text-neutral-400 uppercase tracking-wider block">
              Lançamento
            </span>
            <p className="text-xs font-black text-neutral-800 truncate mt-0.5">
              Agosto de 2026
            </p>
          </div>
        </div>

        {/* App Version (Dynamic) */}
        <div className="p-3 bg-neutral-50/80 rounded-xl border border-neutral-100 flex items-start space-x-3">
          <div className="p-2 bg-white text-neutral-600 rounded-lg shadow-xs border border-neutral-100 shrink-0">
            <Code className="w-4 h-4 text-[#F97316]" />
          </div>
          <div className="min-w-0">
            <span className="text-[9.5px] font-black text-neutral-400 uppercase tracking-wider block">
              Versão do Aplicativo
            </span>
            <p className="text-xs font-mono font-black text-neutral-800 truncate mt-0.5">
              {versionInfo.version} <span className="text-[10px] text-neutral-400 font-normal">(Build: {versionInfo.buildId.slice(-6)})</span>
            </p>
          </div>
        </div>

      </div>

      {/* Integrated Update Section */}
      <div className="p-4 bg-orange-50/40 rounded-xl border border-orange-200/70 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-white text-[#F97316] rounded-lg shadow-2xs border border-orange-200/80 shrink-0">
              <RefreshCw className={`w-4 h-4 ${isChecking ? 'animate-spin' : ''}`} />
            </div>
            <div>
              <span className="text-[10px] font-black text-orange-900 uppercase tracking-wider block">
                Atualização do Sistema
              </span>
              <p className="text-xs font-bold text-neutral-700 mt-0.5">
                Última atualização: <span className="font-semibold text-neutral-900">{versionInfo.lastUpdateFormatted}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-1.5">
            {updateStatus === 'checking' && (
              <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-2.5 py-0.5 rounded-md border border-amber-300/60 flex items-center gap-1">
                <div className="w-2.5 h-2.5 border-2 border-amber-700 border-t-transparent rounded-full animate-spin"></div>
                A verificar...
              </span>
            )}
            {updateStatus === 'updated' && (
              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-md border border-emerald-300/60 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Atualizado
              </span>
            )}
            {updateStatus === 'available' && (
              <span className="text-[10px] font-bold text-orange-800 bg-orange-200 px-2.5 py-0.5 rounded-md border border-orange-300/60 flex items-center gap-1 animate-pulse">
                <DownloadCloud className="w-3.5 h-3.5 text-[#F97316]" />
                Nova versão pronta
              </span>
            )}
            {updateStatus === 'idle' && (
              <span className="text-[9.5px] font-bold text-neutral-500 bg-white border border-neutral-200 px-2 py-0.5 rounded-md">
                {versionInfo.environment}
              </span>
            )}
          </div>
        </div>

        {hasUpdateAvailable ? (
          <button
            type="button"
            onClick={handleApplyUpdate}
            className="w-full flex items-center justify-center space-x-2 bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-black py-2.5 px-4 rounded-xl transition-all shadow-md active:scale-[0.98] cursor-pointer animate-pulse"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Instalar Nova Versão Agora</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleCheckForUpdates}
            disabled={isChecking}
            className={`w-full flex items-center justify-center space-x-2 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-black py-2.5 px-4 rounded-xl transition-all shadow-xs cursor-pointer ${isChecking ? 'opacity-70' : 'active:scale-[0.98]'}`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
            <span>{isChecking ? 'A verificar no Cloudflare...' : 'Verificar Atualizações'}</span>
          </button>
        )}

        {/* PWA Installation Option in Settings */}
        <div className="pt-2 border-t border-neutral-100">
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('open-android-download-modal'));
              }
            }}
            className="w-full flex items-center justify-between p-3 bg-orange-50 hover:bg-orange-100/70 border border-orange-200 rounded-xl text-xs font-bold text-neutral-800 transition-all cursor-pointer group"
          >
            <div className="flex items-center gap-2.5 text-left">
              <div className="w-8 h-8 rounded-lg bg-[#F97316] text-white flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <span className="block font-black text-neutral-900">Instalar Aplicação (PWA)</span>
                <span className="text-[10px] text-neutral-500 font-medium">Instale no seu telemóvel ou computador</span>
              </div>
            </div>
            <div className="flex items-center gap-1 text-[#EA580C] text-xs font-bold shrink-0">
              <Smartphone className="w-3.5 h-3.5" />
              <span>Ver Instruções</span>
            </div>
          </button>
        </div>
      </div>

      {/* Footer Copyright */}
      <div className="pt-3 border-t border-neutral-100 text-center space-y-1">
        <p className="text-[11px] font-bold text-neutral-600 flex items-center justify-center space-x-1">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>© 2026 DUCMA. Todos os direitos reservados.</span>
        </p>
      </div>
    </div>
  );
};
