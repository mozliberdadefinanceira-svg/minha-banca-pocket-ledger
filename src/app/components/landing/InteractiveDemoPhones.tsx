import React, { useState } from "react";
import { Sparkles, CheckCircle, ArrowRight, ZoomIn, ZoomOut, Smartphone } from "lucide-react";

interface InteractiveDemoPhonesProps {
  onRegister: () => void;
}

function SinglePhoneSimulator({
  country,
  onRegister,
}: {
  country: "MZ" | "BR";
  onRegister: () => void;
}) {
  const isMZ = country === "MZ";
  const currencySymbol = isMZ ? "MT" : "R$";
  const flag = isMZ ? "🇲🇿" : "🇧🇷";
  const countryName = isMZ ? "Moçambique" : "Brasil";

  const [zoomLevel, setZoomLevel] = useState<number>(100);

  return (
    <div className="flex flex-col items-center w-full max-w-[360px] sm:max-w-[400px] mx-auto">
      {/* Top Banner Tag and Country Header */}
      <div className="w-full flex items-center justify-between mb-3 px-1">
        <div className="flex items-center space-x-2">
          <span className="text-xl sm:text-2xl" role="img" aria-label={countryName}>
            {flag}
          </span>
          <div>
            <h4 className="text-xs sm:text-sm font-black text-neutral-900 leading-tight">
              {countryName} ({currencySymbol})
            </h4>
            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 inline-block">
              ● Aplicativo Original
            </span>
          </div>
        </div>

        {/* Zoom controls */}
        <div
          className="flex items-center space-x-1 bg-white border border-neutral-200 rounded-xl px-2 py-1 shadow-xs"
          title="Ajustar zoom da demonstração"
        >
          <button
            type="button"
            onClick={() => setZoomLevel((prev) => Math.max(75, prev - 15))}
            className="p-1 hover:bg-neutral-100 rounded text-neutral-600 cursor-pointer transition-all"
            title="Reduzir zoom"
            aria-label="Reduzir zoom"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10px] font-mono font-bold text-neutral-700 min-w-[32px] text-center select-none">
            {zoomLevel}%
          </span>
          <button
            type="button"
            onClick={() => setZoomLevel((prev) => Math.min(125, prev + 15))}
            className="p-1 hover:bg-neutral-100 rounded text-neutral-600 cursor-pointer transition-all"
            title="Aumentar zoom"
            aria-label="Aumentar zoom"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Smartphone Chassis */}
      <div className="w-full bg-neutral-900 p-2.5 sm:p-3.5 rounded-[38px] sm:rounded-[44px] shadow-2xl border-4 border-neutral-800 relative">
        {/* Dynamic Island / Speaker notch */}
        <div className="absolute top-4 sm:top-5 left-1/2 -translate-x-1/2 w-24 sm:w-28 h-3.5 sm:h-4 bg-black rounded-full z-30 flex items-center justify-center space-x-2 shadow-inner pointer-events-none">
          <div className="w-2 sm:w-2.5 h-2 sm:h-2.5 rounded-full bg-neutral-800 border border-neutral-700" />
          <div className="w-1 sm:w-1.5 h-1 sm:h-1.5 rounded-full bg-blue-900/60" />
        </div>

        {/* Phone Screen Container with Embedded Original Demo App */}
        <div className="w-full h-[580px] sm:h-[640px] bg-[#F3EDE2] rounded-[28px] sm:rounded-[34px] overflow-hidden relative shadow-inner">
          <iframe
            src={`/demo?country=${country}&embed=1`}
            title={`Minha Banca - Versão de ${countryName}`}
            className="w-full h-full border-0 bg-[#F3EDE2] select-none"
            style={{
              transform: `scale(${zoomLevel / 100})`,
              transformOrigin: "top center",
              width: `${100 / (zoomLevel / 100)}%`,
              height: `${100 / (zoomLevel / 100)}%`,
            }}
          />
        </div>
      </div>

      {/* Under Phone Explanation & Direct Registration CTA */}
      <div className="w-full mt-3 text-center space-y-2 px-1">
        <p className="text-[10px] sm:text-[11px] text-neutral-500 font-medium">
          👆 Navegue pelo aplicativo original acima. Toque em qualquer aba para testar em{" "}
          {countryName} ({currencySymbol}).
        </p>
        <button
          type="button"
          onClick={onRegister}
          className="w-full py-2.5 sm:py-3 px-4 bg-neutral-900 hover:bg-neutral-800 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md active:scale-98 cursor-pointer flex items-center justify-center space-x-1.5"
        >
          <span>
            Quero Começar em {countryName} {flag}
          </span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export default function InteractiveDemoPhones({ onRegister }: InteractiveDemoPhonesProps) {
  return (
    <section
      className="py-12 sm:py-16 bg-[#f6f9f7] border-y border-neutral-200/80"
      id="demonstracao-interativa"
    >
      <div className="max-w-5xl mx-auto px-4 sm:px-6">
        {/* Section Header */}
        <div className="text-center max-w-3xl mx-auto mb-10 space-y-3">
          <span className="inline-block text-xs font-black uppercase tracking-wider px-3.5 py-1 bg-emerald-100 text-emerald-800 rounded-full border border-emerald-200">
            Demonstração do Aplicativo Original
          </span>
          <h2 className="text-2xl sm:text-4xl font-black text-neutral-900 tracking-tight leading-tight">
            Conheça o Minha Banca por dentro{" "}
            <span className="text-[#0f8f3d]">antes de abrir sua conta</span>.
          </h2>
          <p className="text-xs sm:text-base text-neutral-600 leading-relaxed font-medium">
            Navegue livremente no aplicativo original abaixo com dados de teste vitalícios de
            Moçambique e do Brasil. Teste todas as funções, relatórios, caixa, estoque e dívidas
            diretamente no celular.
          </p>
        </div>

        {/* 2 Phones Side-by-Side Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start justify-items-center">
          {/* Phone 1: Moçambique */}
          <SinglePhoneSimulator country="MZ" onRegister={onRegister} />

          {/* Phone 2: Brasil */}
          <SinglePhoneSimulator country="BR" onRegister={onRegister} />
        </div>

        {/* Central Trust Banner */}
        <div className="mt-10 sm:mt-12 p-4 sm:p-5 bg-white border border-neutral-200 rounded-2xl max-w-3xl mx-auto text-center space-y-2.5 shadow-xs">
          <div className="flex items-center justify-center space-x-2 text-emerald-700 font-bold text-xs">
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Dados 100% seguros e independentes. Ao criar a sua conta, os dados da sua loja serão
              privados e exclusivos seus.
            </span>
          </div>
          <div className="pt-1">
            <button
              type="button"
              onClick={onRegister}
              className="inline-flex items-center justify-center space-x-2 bg-[#0f8f3d] hover:bg-[#0b7a35] text-white px-5 sm:px-6 py-2.5 sm:py-3 rounded-xl text-xs sm:text-sm font-black uppercase tracking-wider shadow-lg shadow-emerald-700/20 transition-all cursor-pointer active:scale-95"
            >
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>Gostei do Aplicativo, Quero Criar Minha Conta</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
