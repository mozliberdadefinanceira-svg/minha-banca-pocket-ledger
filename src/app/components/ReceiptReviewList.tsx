import { Button } from "@/components/ui/button";
import { Eye, XCircle, CheckCircle2 } from "lucide-react";
import { canReviewReceipt, receiptForReview, receiptStatus } from "../lib/receiptReview";

export default function ReceiptReviewList({ groups, busy, onView, onReject, onApprove }: {
  groups: any[]; busy: boolean; onView: (receipt: any) => void;
  onReject: (receipt: any) => void; onApprove: (receipt: any) => void;
}) {
  return <div className="flex-1 overflow-y-auto space-y-3 p-3">
    {groups.length === 0 && <p className="py-12 text-center text-muted-foreground">Nenhum comprovativo registado.</p>}
    {groups.map((group) => {
      const receipt = receiptForReview(group.receipts);
      if (!receipt) return null;
      const pending = canReviewReceipt(receipt);
      return <article key={group.userId || group.userPhone} className="rounded-lg border border-border bg-card p-4 text-card-foreground space-y-3">
        <div className="flex flex-wrap justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <p className="font-semibold break-words">Titular: {receipt.holderName || "Não informado no comprovativo antigo"}</p>
            {receipt.aiVerified && <p className="text-xs font-bold text-emerald-700">✓ IA conferiu nome, número e valor</p>}
            {receipt.aiDoubtful && <p className="text-xs font-bold text-amber-700">⚠ Duvidoso: {(receipt.aiVerification?.reasons || []).join(" ")}</p>}
            <p className="text-sm text-muted-foreground break-words">{group.userName} · {group.userPhone}</p>
          </div>
          <span className={`self-start rounded px-2 py-1 text-xs font-bold ${pending ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
            {pending && !receipt.adminViewed ? "Novo · " : ""}{receiptStatus(receipt)}
          </span>
        </div>
        <p className="text-sm break-words">{receipt.planName || `Plano ${receipt.planId || "não informado"}`} · {receipt.amount ?? receipt.expectedAmount ?? "—"} {group.userCountry === "BR" ? "R$" : "MT"}</p>
        {receipt.rejectionReason && <p className="text-sm text-destructive break-words">Motivo: {receipt.rejectionReason}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <Button variant="outline" onClick={() => onView(receipt)} disabled={busy}><Eye />Ver comprovativo</Button>
          <Button variant="destructive" onClick={() => onReject(receipt)} disabled={busy || !pending}><XCircle />Rejeitar</Button>
          <Button onClick={() => onApprove(receipt)} disabled={busy || !pending}><CheckCircle2 />Aprovar</Button>
        </div>
      </article>;
    })}
  </div>;
}