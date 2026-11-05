import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { X, ZoomIn, ZoomOut, Download, CheckCircle2, XCircle } from "lucide-react";
import PortalModal from "./PortalModal";
import { canReviewReceipt, receiptStatus } from "../lib/receiptReview";

export default function ReceiptProofViewer({ receipt, busy, rejecting, reason, onReason, onClose, onRejectMode, onApprove, onReject }: {
  receipt: any; busy: boolean; rejecting: boolean; reason: string; onReason: (value: string) => void;
  onClose: () => void; onRejectMode: () => void; onApprove: () => void; onReject: () => void;
}) {
  const [zoom, setZoom] = useState(0);
  const [fileUrl, setFileUrl] = useState("");
  const [fileError, setFileError] = useState("");
  const raw = receipt.fileData || receipt.image || "";
  const mime = receipt.fileType || receipt.mimeType || (raw.startsWith("data:application/pdf") ? "application/pdf" : "image/jpeg");
  const isPdf = mime.includes("pdf");
  useEffect(() => {
    setZoom(0); setFileError(""); setFileUrl("");
    if (!raw) return;
    let url = "";
    try {
      if (raw.startsWith("data:")) {
        const bytes = Uint8Array.from(atob(raw.split(",")[1] || ""), (c) => c.charCodeAt(0));
        url = URL.createObjectURL(new Blob([bytes], { type: mime }));
        setFileUrl(url);
      } else if (/^https?:\/\//.test(raw)) setFileUrl(raw);
      else setFileError("Não foi possível ler este ficheiro. O texto enviado permanece disponível abaixo.");
    } catch { setFileError("O ficheiro guardado está incompleto ou inválido."); }
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [raw, mime]);
  const pending = canReviewReceipt(receipt);
  return <PortalModal><div className="fixed inset-0 z-[10000] bg-foreground/60 flex items-center justify-center p-2 sm:p-5">
    <section role="dialog" aria-modal="true" aria-label={rejecting ? "Rejeitar comprovativo" : "Ver comprovativo"} className="bg-background text-foreground border border-border rounded-lg w-full max-w-4xl max-h-[94dvh] flex flex-col">
      <header className="p-4 border-b border-border flex justify-between items-start gap-2">
        <div className="min-w-0 space-y-1"><h2 className="text-lg font-bold">{rejecting ? "Rejeitar comprovativo" : "Comprovativo de pagamento"}</h2>
          <p className="font-semibold break-words">Titular: {receipt.holderName || "Não informado no comprovativo antigo"}</p>
          <p className="text-sm text-muted-foreground break-words">{receipt.userPhone} · {receipt.planName || receipt.planId} · {receiptStatus(receipt)}</p></div>
        <Button variant="ghost" size="icon" aria-label="Fechar comprovativo" disabled={busy} onClick={onClose}><X /></Button>
      </header>
      <div className="overflow-y-auto p-4 space-y-4 min-h-0">
        {(receipt.textContent || receipt.text) && <div><h3 className="font-semibold mb-2">Texto completo do comprovativo</h3><pre className="font-mono text-sm whitespace-pre-wrap break-words select-text bg-muted p-3 rounded border border-border">{receipt.textContent || receipt.text}</pre></div>}
        {fileError && <p role="alert" className="text-destructive">{fileError}</p>}
        {fileUrl && <div className="space-y-2">
          <div className="flex justify-between gap-2 items-center"><h3 className="font-semibold">{isPdf ? "Comprovativo em PDF" : "Imagem original"}</h3>
            <div className="flex items-center gap-1">
              {!isPdf && <><Button variant="outline" size="icon" title="Diminuir zoom" aria-label="Diminuir zoom" onClick={() => setZoom(Math.max(0, zoom - 1))} disabled={zoom === 0}><ZoomOut /></Button><span className="text-xs w-10 text-center">{[100,150,200,300][zoom]}%</span><Button variant="outline" size="icon" title="Aumentar zoom" aria-label="Aumentar zoom" onClick={() => setZoom(Math.min(3, zoom + 1))} disabled={zoom === 3}><ZoomIn /></Button></>}
              <Button asChild variant="outline" size="icon"><a href={fileUrl} download={receipt.fileName || (isPdf ? "comprovativo.pdf" : "comprovativo.jpg")} aria-label="Baixar comprovativo" title="Baixar comprovativo"><Download /></a></Button>
            </div>
          </div>
          {isPdf ? <iframe title="PDF do comprovativo" src={fileUrl} className="w-full h-[60dvh] border border-border rounded" /> : <div className="overflow-auto max-h-[60dvh] border border-border bg-muted rounded"><img src={fileUrl} alt="Imagem original do comprovativo" onError={() => setFileError("Não foi possível abrir a imagem guardada.")} className={`${["w-full", "w-[150%]", "w-[200%]", "w-[300%]"][zoom]} max-w-none h-auto`} /></div>}
        </div>}
        {!raw && !(receipt.textContent || receipt.text) && <p className="text-muted-foreground">Esta conta escolheu um plano, mas ainda não enviou um comprovativo.</p>}
        {receipt.rejectionReason && <p className="text-destructive break-words">Motivo da rejeição: {receipt.rejectionReason}</p>}
        {rejecting && <div className="space-y-2"><label htmlFor="manual-rejection-reason" className="font-semibold">Motivo da rejeição (obrigatório)</label><textarea id="manual-rejection-reason" value={reason} onChange={(e) => onReason(e.target.value)} maxLength={1000} rows={4} className="w-full rounded border border-input bg-background p-3" /><p className="text-sm text-muted-foreground">O cliente será informado e perderá o acesso temporário imediatamente. Os dados serão preservados.</p></div>}
      </div>
      {pending && <footer className="p-4 border-t border-border flex flex-wrap justify-end gap-2">
        <Button variant="destructive" disabled={busy || (rejecting && !reason.trim())} onClick={rejecting ? onReject : onRejectMode}><XCircle />{busy ? "A guardar..." : "Rejeitar comprovativo"}</Button>
        {!rejecting && <Button disabled={busy} onClick={onApprove}><CheckCircle2 />{busy ? "A aprovar..." : "Aprovar comprovativo"}</Button>}
      </footer>}
    </section>
  </div></PortalModal>;
}