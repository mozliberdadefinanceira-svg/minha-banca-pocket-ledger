import { Building2, Info, MessageCircle, ShieldCheck } from "lucide-react";
import { APP_VERSION, getAppVersionInfo } from "../config/version";

export function AboutSection() {
  const versionInfo = getAppVersionInfo();

  return (
    <section
      className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs space-y-4"
      id="about-minha-banca-section"
      aria-labelledby="about-minha-banca-title"
    >
      <div className="flex items-center justify-between gap-3 border-b border-neutral-100 pb-3">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-orange-50 p-2 text-[#F97316]">
            <Info className="h-5 w-5" />
          </span>
          <div>
            <h3 id="about-minha-banca-title" className="text-sm font-black uppercase tracking-wider text-neutral-800">
              Sobre o Minha Banca
            </h3>
            <p className="mt-0.5 text-[11px] text-neutral-400">Versão e contacto oficial</p>
          </div>
        </div>
        <span className="rounded-lg border border-orange-200/60 bg-orange-50 px-2.5 py-1 text-[10px] font-black text-[#F97316]">
          v{APP_VERSION}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-neutral-100 bg-neutral-50/80 p-3">
          <Building2 className="mb-2 h-4 w-4 text-[#F97316]" />
          <span className="block text-[10px] font-black uppercase tracking-wider text-neutral-400">Desenvolvido por</span>
          <p className="mt-0.5 text-xs font-black text-neutral-800">DUCMA · Moçambique</p>
        </div>
        <div className="rounded-xl border border-neutral-100 bg-neutral-50/80 p-3">
          <ShieldCheck className="mb-2 h-4 w-4 text-emerald-600" />
          <span className="block text-[10px] font-black uppercase tracking-wider text-neutral-400">Versão instalada</span>
          <p className="mt-0.5 break-all font-mono text-xs font-bold text-neutral-800">
            {versionInfo.version} · {versionInfo.buildId.slice(-6)}
          </p>
        </div>
      </div>

      <a
        href="https://wa.me/258840773823?text=Ol%C3%A1%2C%20preciso%20de%20ajuda%20com%20o%20Minha%20Banca."
        target="_blank"
        rel="noreferrer"
        className="flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-black text-emerald-800 transition-colors hover:bg-emerald-100"
      >
        <MessageCircle className="h-4 w-4" />
        Contacto: +258 84 077 3823
      </a>

      <p className="border-t border-neutral-100 pt-3 text-center text-[11px] font-bold text-neutral-600">
        © 2026 DUCMA. Todos os direitos reservados.
      </p>
    </section>
  );
}
