import { useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import Logo from "./Logo";
import { setupDemoDatabase } from "../lib/demoData";

interface DemoCountrySelectorProps {
  onDemoSuccess: (user: any) => void;
  onBackToLogin?: () => void;
}

export default function DemoCountrySelector({
  onDemoSuccess,
  onBackToLogin,
}: DemoCountrySelectorProps) {
  const [loading, setLoading] = useState<boolean>(false);
  const [selectedCountry, setSelectedCountry] = useState<"MZ" | "BR" | null>(null);

  const handleSelectCountry = async (country: "MZ" | "BR") => {
    if (loading) return;
    setLoading(true);
    setSelectedCountry(country);
    try {
      const demoUser = await Promise.race([
        setupDemoDatabase(country),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error("A preparação da demonstração demorou demasiado.")),
            15000,
          ),
        ),
      ]);
      onDemoSuccess(demoUser);
    } catch (err) {
      console.error("Error starting direct demo:", err);
      setLoading(false);
      setSelectedCountry(null);
      window.alert("Não foi possível abrir a demonstração. Verifique a ligação e tente novamente.");
    }
  };

  return (
    <div
      className="min-h-screen bg-[#F3EDE2] flex items-center justify-center p-4 md:p-6"
      id="demo-country-selector-screen"
    >
      <div className="max-w-md w-full bg-white rounded-3xl border border-neutral-100 p-6 md:p-8 shadow-xl relative overflow-hidden flex flex-col items-center">
        {/* Decorative corner glow */}
        <div className="absolute -top-10 -right-10 w-32 h-32 bg-[#F97316]/5 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute -bottom-10 -left-10 w-32 h-32 bg-emerald-500/5 rounded-full blur-2xl pointer-events-none" />

        {/* Logo and App Title */}
        <div className="flex flex-col items-center space-y-2 mb-6 text-center select-none">
          <Logo size={90} className="drop-shadow-[0_4px_12px_rgba(249,115,22,0.12)]" />
          <h2 className="text-xl font-black text-neutral-800 tracking-tight leading-none mt-2">
            Minha <span className="text-[#F97316]">Banca</span>
          </h2>
          <span className="text-[9px] font-black tracking-widest text-[#F97316] uppercase bg-[#F97316]/10 px-2.5 py-1 rounded-full flex items-center space-x-1">
            <Sparkles className="w-3 h-3 animate-pulse" />
            <span>Versão de Demonstração</span>
          </span>
        </div>

        {/* Informational Message */}
        <div className="text-center space-y-3 mb-8">
          <h3 className="text-base font-bold text-neutral-800">Escolha o seu país</h3>
          <p className="text-xs text-neutral-500 font-medium leading-relaxed max-w-sm">
            Veja como o APP Minha Banca funciona no dia a dia. Escolha o seu país para explorar a
            demonstração.
          </p>
        </div>

        {/* Interactive Selection Cards */}
        <div className="w-full space-y-3">
          {/* Mozambique Card */}
          <button
            onClick={() => !loading && handleSelectCountry("MZ")}
            disabled={loading}
            className={`w-full text-left p-4.5 rounded-2xl border transition-all flex items-center justify-between cursor-pointer group ${
              loading && selectedCountry === "MZ"
                ? "border-[#F97316] bg-orange-50/20"
                : "border-neutral-200 hover:border-[#F97316] hover:bg-neutral-50 active:scale-[0.98]"
            } ${loading && selectedCountry !== "MZ" ? "opacity-40 cursor-not-allowed" : ""}`}
          >
            <div className="flex items-center space-x-4">
              <span className="text-3xl select-none" role="img" aria-label="Moçambique">
                🇲🇿
              </span>
              <div>
                <h4 className="text-xs font-black text-neutral-800 uppercase tracking-wider">
                  Moçambique
                </h4>
                <p className="text-[10px] text-neutral-400 font-medium mt-0.5">
                  Moeda MT • Dívidas • Português Adaptado
                </p>
              </div>
            </div>
            {loading && selectedCountry === "MZ" ? (
              <span className="w-4.5 h-4.5 border-2 border-[#F97316] border-t-transparent rounded-full animate-spin" />
            ) : (
              <ArrowRight className="w-4 h-4 text-neutral-300 group-hover:text-[#F97316] group-hover:translate-x-1 transition-all" />
            )}
          </button>

          {/* Brazil Card */}
          <button
            onClick={() => !loading && handleSelectCountry("BR")}
            disabled={loading}
            className={`w-full text-left p-4.5 rounded-2xl border transition-all flex items-center justify-between cursor-pointer group ${
              loading && selectedCountry === "BR"
                ? "border-[#F97316] bg-orange-50/20"
                : "border-neutral-200 hover:border-[#F97316] hover:bg-neutral-50 active:scale-[0.98]"
            } ${loading && selectedCountry !== "BR" ? "opacity-40 cursor-not-allowed" : ""}`}
          >
            <div className="flex items-center space-x-4">
              <span className="text-3xl select-none" role="img" aria-label="Brasil">
                🇧🇷
              </span>
              <div>
                <h4 className="text-xs font-black text-neutral-800 uppercase tracking-wider">
                  Brasil
                </h4>
                <p className="text-[10px] text-neutral-400 font-medium mt-0.5">
                  Moeda R$ • Fiados • Português do Brasil
                </p>
              </div>
            </div>
            {loading && selectedCountry === "BR" ? (
              <span className="w-4.5 h-4.5 border-2 border-[#F97316] border-t-transparent rounded-full animate-spin" />
            ) : (
              <ArrowRight className="w-4 h-4 text-neutral-300 group-hover:text-[#F97316] group-hover:translate-x-1 transition-all" />
            )}
          </button>
        </div>

        {/* Voltar para Login / Criar Conta */}
        {onBackToLogin && (
          <button
            type="button"
            onClick={onBackToLogin}
            disabled={loading}
            className="mt-6 text-xs font-bold text-neutral-500 hover:text-neutral-800 transition-colors py-2 px-4 rounded-xl hover:bg-neutral-100 cursor-pointer"
          >
            ← Voltar para Login / Criar Conta
          </button>
        )}

        {/* Transparent Non-blocking status text */}
        {loading && (
          <p className="text-[10px] font-black text-neutral-400 tracking-widest uppercase mt-4 animate-pulse">
            A preparar o seu ambiente...
          </p>
        )}
      </div>
    </div>
  );
}
