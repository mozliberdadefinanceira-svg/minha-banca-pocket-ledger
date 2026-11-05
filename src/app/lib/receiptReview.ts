export function hasReceiptProof(receipt: any): boolean {
  return Boolean(receipt?.textContent?.trim() || receipt?.fileData || receipt?.text?.trim() || receipt?.image);
}

export function canReviewReceipt(receipt: any): boolean {
  return hasReceiptProof(receipt) && ["pending_review", "pending", "error", "approved_ia", "rejected_ia"].includes(receipt.status);
}

export function receiptForReview(receipts: any[]): any | undefined {
  const newest = [...receipts].sort((a, b) => new Date(b.timestamp || b.createdAt || 0).getTime() - new Date(a.timestamp || a.createdAt || 0).getTime());
  return newest.find(canReviewReceipt) || newest.find(hasReceiptProof) || newest[0];
}

export function receiptStatus(receipt: any): string {
  if (receipt.status === "confirmed") return "Aprovado";
  if (receipt.status === "cancelled") return "Rejeitado";
  return hasReceiptProof(receipt) ? "Pendente • Revisão manual" : "Comprovativo não enviado";
}