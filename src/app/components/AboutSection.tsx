import { useEffect, useState } from "react";
import { Building2, CheckCircle2, Download, Info, RefreshCw, WifiOff } from "lucide-react";
import { APP_VERSION, formatDateTime, noteRunningBuild } from "../config/version";
import { applyAppUpdate, checkForAppUpdate, type UpdateCheck } from "../lib/appUpdate";
import { WhatsAppSupportButton } from "./WhatsAppSupportButton";

export function AboutSection() {
  const [receivedAt, setReceivedAt] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateCheck | null>(null);

  useEffect(() => {
    setReceivedAt(noteRunningBuild());
  }, []);

  const handleCheck = async () => {
    if (checking) return;
    setChecking(true);
    setResult(null);
    try {
      setResult(await checkForAppUpdate());
    } catch {
      setResult({ status: "unknown" });
    } finally {
      setChecking(false);
    }
  };

  return (
    <section
      className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs space-y-4"
      id="about-minha-banca-section"
      aria-labelledby="about-minha-banca-title"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-neutral-100 pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="shrink-0 rounded-xl bg-orange-50 p-2 text-[#F97316]">
            <Info className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h3 id="about-minha-banca-title" className="text-sm font-black uppercase leading-tight tracking-wider text-neutral-800">
              Sobre o Minha Banca
            </h3>
            <p className="mt-0.5 text-[11px] text-neutral-400">Versão e atualizações</p>
          </div>
        </div>
        <span data-testid="app-version" className="shrink-0 rounded-lg border border-orange-200/60 bg-orange-50 px-2.5 py-1 font-mono text-[10px] font-black text-[#F97316]">
          v{APP_VERSION}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-neutral-100 bg-neutral-50/80 p-3">
          <Download className="mb-2 h-4 w-4 text-emerald-600" />
          <span className="block text-[10px] font-black uppercase tracking-wider text-neutral-400">Última atualização recebida</span>
          <p className="mt-0.5 text-xs font-black text-neutral-800" data-testid="app-received-at">
            {receivedAt ? formatDateTime(receivedAt) : "—"}
          </p>
        </div>
        <div className="rounded-xl border border-neutral-100 bg-neutral-50/80 p-3">
          <Building2 className="mb-2 h-4 w-4 text-[#F97316]" />
          <span className="block text-[10px] font-black uppercase tracking-wider text-neutral-400">Desenvolvido por</span>
          <p className="mt-0.5 text-xs font-black text-neutral-800">DUCMA · Moçambique</p>
        </div>
      </div>

      <button
        type="button"
        onClick={handleCheck}
        disabled={checking}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-xs font-black text-neutral-800 transition-colors hover:bg-neutral-50 disabled:opacity-60 cursor-pointer"
      >
        <RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
        {checking ? "A procurar..." : "Procurar atualização"}
      </button>

      {result?.status === "ready" && (
        <div role="status" className="space-y-2 rounded-xl bg-orange-50 p-3">
          <p className="text-xs font-bold text-orange-900">Há uma atualização nova à espera de ser instalada.</p>
          <button
            type="button"
            onClick={() => applyAppUpdate(result.registration)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F97316] px-4 py-2.5 text-xs font-black text-white hover:bg-[#EA580C] cursor-pointer"
          >
            <Download className="h-4 w-4" />
            Atualizar agora
          </button>
        </div>
      )}
      {result?.status === "current" && (
        <p role="status" className="flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Já tem a versão mais recente (v{APP_VERSION}){receivedAt ? `, recebida em ${formatDateTime(receivedAt)}` : ""}.
          </span>
        </p>
      )}
      {result?.status === "offline" && (
        <p role="status" className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Sem internet. Ligue-se para procurar atualizações.</span>
        </p>
      )}
      {result?.status === "unknown" && (
        <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
          Não foi possível verificar agora. Tente de novo daqui a pouco.
        </p>
      )}

      <p className="border-t border-neutral-100 pt-3 text-center text-[11px] font-bold text-neutral-600">
        © 2026 DUCMA. Todos os direitos reservados.
      </p>

      <WhatsAppSupportButton />
    </section>
  );
}
