import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Check, Copy, Download, Laptop, Share, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Device = "android" | "ios" | "desktop";
const INSTALLED_KEY = "mb-app-installed";
// In-app browsers (WhatsApp, Facebook, Instagram…) cannot install apps.
export const isInAppBrowser = (ua: string) => /WhatsApp|FBAN|FBAV|FB_IAB|Instagram|Line\/|; wv\)/i.test(ua);
interface BrowserInstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// Capture the one-shot browser event before signup/login completes.
export function useInstallApp() {
  const promptEvent = useRef<BrowserInstallEvent | null>(null);
  const [canPrompt, setCanPrompt] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [device, setDevice] = useState<Device>("android");
  const [installedElsewhere, setInstalledElsewhere] = useState(false);
  const [inApp, setInApp] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)");
    const checkInstalled = () => setInstalled(
      Capacitor.isNativePlatform() || standalone.matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
    );
    checkInstalled();
    setInApp(isInAppBrowser(navigator.userAgent));
    try { if (localStorage.getItem(INSTALLED_KEY) === "1") setInstalledElsewhere(true); } catch { /* ignore */ }
    const nav = navigator as Navigator & { getInstalledRelatedApps?: () => Promise<unknown[]> };
    nav.getInstalledRelatedApps?.().then((apps) => { if (apps.length) setInstalledElsewhere(true); }).catch(() => {});
    setDevice(/iPad|iPhone|iPod/.test(navigator.userAgent) ? "ios" : /Android/.test(navigator.userAgent) ? "android" : "desktop");
    const capturePrompt = (event: Event) => {
      event.preventDefault();
      promptEvent.current = event as BrowserInstallEvent;
      setCanPrompt(true);
      // The browser only offers this event when the app is NOT installed.
      setInstalledElsewhere(false);
      try { localStorage.removeItem(INSTALLED_KEY); } catch { /* ignore */ }
    };
    const onInstalled = () => {
      promptEvent.current = null;
      setCanPrompt(false);
      setInstalled(true);
      setInstalledElsewhere(true);
      try { localStorage.setItem(INSTALLED_KEY, "1"); } catch { /* ignore */ }
      setShowGuide(false);
    };
    const openGuide = () => setShowGuide(true);
    window.addEventListener("beforeinstallprompt", capturePrompt);
    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener("open-pwa-install-modal", openGuide);
    standalone.addEventListener("change", checkInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", capturePrompt);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener("open-pwa-install-modal", openGuide);
      standalone.removeEventListener("change", checkInstalled);
    };
  }, []);

  const install = async () => {
    if (busy) return;
    if (installedElsewhere || inApp) { setShowGuide(true); return; }
    const event = promptEvent.current;
    if (!event) {
      setShowGuide(true);
      return;
    }
    promptEvent.current = null;
    setCanPrompt(false);
    setBusy(true);
    try {
      await event.prompt();
      const { outcome } = await event.userChoice;
      // Only appinstalled/standalone confirms installation, not accepting the dialog.
      if (outcome === "dismissed") setShowGuide(true);
    } catch {
      setShowGuide(true);
    } finally {
      setBusy(false);
    }
  };

  return { installed, installedElsewhere, inApp, busy, canPrompt, showGuide, setShowGuide, device, setDevice, install };
}

export default function InstallPrompt({ installation }: { installation: ReturnType<typeof useInstallApp> }) {
  const { installed, installedElsewhere, inApp, busy, canPrompt, showGuide, setShowGuide, device, setDevice, install } = installation;
  const [copyState, setCopyState] = useState<"idle" | "copied" | "manual">("idle");
  const [appLink, setAppLink] = useState("");
  useEffect(() => {
    if (showGuide) {
      setAppLink(window.location.href);
      setCopyState("idle");
    }
  }, [showGuide]);
  const copyAppLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyState("copied");
    } catch {
      setAppLink(window.location.href);
      setCopyState("manual");
    }
  };
  if (installed) return null;
  const openInChrome = () => {
    const url = window.location.href;
    if (device === "android") {
      window.location.href = `intent://${url.replace(/^https?:\/\//, "")}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;
    } else copyAppLink();
  };
  const openApp = () => { window.open(window.location.origin + "/", "_blank"); };
  const label = installedElsewhere ? "Abrir aplicativo" : inApp ? "Abrir no navegador" : busy ? "A abrir…" : "Instalar aplicativo";

  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-3 py-2 text-foreground" id="pwa-install-banner">
        <div className="flex min-w-0 items-center gap-2">
          <img src="/icons/icon-192.png" alt="" className="size-7 shrink-0 rounded-md" />
          <span className="text-xs font-semibold">Minha Banca</span>
        </div>
        <Button size="sm" onClick={install} disabled={busy} id="pwa-install-btn-action">
          <Download aria-hidden="true" />{label}
        </Button>
      </div>
      <Dialog open={showGuide} onOpenChange={setShowGuide}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] overflow-y-auto rounded-lg sm:max-w-md" id="pwa-guide-modal">
          <DialogHeader>
            <DialogTitle>{installedElsewhere ? "Minha Banca já está instalado" : inApp ? "Abra no navegador para instalar" : "Instalar Minha Banca"}</DialogTitle>
            <DialogDescription>{installedElsewhere ? "Abra o aplicativo pelo ícone Minha Banca no seu ecrã inicial ou ambiente de trabalho." : inApp ? "O WhatsApp e outras apps não permitem instalar. Abra o link no Chrome (Android/computador) ou Safari (iPhone)." : "A instalação precisa da sua confirmação no navegador."}</DialogDescription>
          </DialogHeader>
          {installedElsewhere && <Button onClick={openApp}>Abrir aplicativo</Button>}
          {inApp && !installedElsewhere && <div className="space-y-2">
            {device === "android" && <Button className="w-full" onClick={openInChrome}>Abrir no Chrome</Button>}
            <Button variant="outline" className="w-full" onClick={copyAppLink}>{copyState === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copyState === "copied" ? "Link copiado!" : "Copiar link"}</Button>
            {device === "ios" && <p className="text-xs text-muted-foreground">No WhatsApp toque em ⋯ / Partilhar → <strong>Abrir no Safari</strong>, ou cole o link no Safari.</p>}
            {copyState === "manual" && <input aria-label="Link da aplicação" readOnly value={appLink} onFocus={(e) => e.currentTarget.select()} className="w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground" />}
          </div>}
          <div className="grid grid-cols-3 gap-1" role="tablist" aria-label="Dispositivo">
            {([
              ["android", "Android", Smartphone], ["ios", "iPhone/iPad", Share], ["desktop", "Computador", Laptop],
            ] as const).map(([value, label, Icon]) => (
              <Button key={value} role="tab" aria-selected={device === value} variant={device === value ? "secondary" : "ghost"} size="sm" className="gap-1 px-1" onClick={() => setDevice(value)}>
                <Icon aria-hidden="true" />{label}
              </Button>
            ))}
          </div>
          <ol className="list-decimal space-y-3 pl-5 text-sm text-foreground">
            {device === "ios" ? <>
              <li>Abra o Minha Banca no Safari e toque em <strong>Partilhar</strong>.</li>
              <li>Escolha <strong>Adicionar ao ecrã inicial / Tela de Início</strong> e confirme em <strong>Adicionar</strong>.</li>
            </> : device === "android" ? <>
              <li>Abra o Minha Banca no Chrome ou Edge e toque no menu <strong>⋮</strong>.</li>
              <li>Escolha <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong> e confirme.</li>
            </> : <>
              <li>No Chrome ou Edge, clique no ícone de instalação na barra de endereço ou abra o menu <strong>⋮</strong>.</li>
              <li>Escolha <strong>Instalar Minha Banca</strong>. No Safari do Mac, use <strong>Ficheiro → Adicionar à Dock</strong>.</li>
            </>}
          </ol>
          {device === "ios" && (
            <div className="space-y-3 border-l-4 border-primary bg-muted p-3 text-sm text-foreground">
              <p><strong>Não aparece a opção de instalar?</strong> Se estiver no Chrome ou noutro navegador e não vir <strong>“Adicionar à Tela de Início / Ecrã Principal”</strong>, abra o link diretamente no <strong>Safari</strong>.</p>
              <p className="text-xs text-muted-foreground">Copie o link abaixo, abra o Safari e cole-o na barra de endereço. Depois siga os passos acima.</p>
              <Button variant="outline" className="w-full" onClick={copyAppLink}>
                {copyState === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {copyState === "copied" ? "Link copiado!" : "Copiar link da aplicação"}
              </Button>
              <span role="status" className="sr-only">{copyState === "copied" ? "Link da aplicação copiado." : ""}</span>
              {copyState === "manual" && <div className="space-y-2">
                <p role="status" className="text-xs">O navegador não permitiu copiar automaticamente. Toque no link, selecione e copie:</p>
                <input aria-label="Link da aplicação" readOnly value={appLink} onFocus={(event) => event.currentTarget.select()} className="w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground" />
              </div>}
            </div>
          )}
          <p className="text-xs text-muted-foreground">Se estiver num navegador dentro de WhatsApp ou Facebook, abra primeiro o link no navegador do dispositivo.</p>
          {canPrompt && <Button onClick={install} disabled={busy}><Download />Instalar aplicativo</Button>}
          <Button variant="outline" onClick={() => setShowGuide(false)}>Continuar no navegador</Button>
        </DialogContent>
      </Dialog>
    </>
  );
}