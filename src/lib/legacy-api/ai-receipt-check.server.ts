import { streamResponse, GatewayError } from "@lovable.dev/ai-gateway";

export type ReceiptFacts = {
  isPaymentReceipt: boolean;
  amount: number | null;
  currency: string;
  recipientName: string;
  recipientNumber: string;
  payerName: string;
  transactionId: string;
  notes: string;
};

export type Expected = {
  amount: number;
  currency: "MZN" | "BRL";
  recipientName: string;
  recipientNumber: string;
};

const norm = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").trim();
const digits = (s: string) => s.replace(/\D/g, "");

/** Pure rule: first name, destination number and amount must all match. */
export function compareReceipt(f: ReceiptFacts, e: Expected) {
  const reasons: string[] = [];
  if (!f.isPaymentReceipt) reasons.push("Não parece um comprovativo de pagamento.");
  const first = norm(e.recipientName).split(/\s+/)[0] || "";
  const gotName = norm(f.recipientName);
  if (!first || !gotName.split(/\s+/).includes(first)) reasons.push("Primeiro nome do destinatário não confere.");
  const want = digits(e.recipientNumber);
  const got = digits(f.recipientNumber);
  if (want && !(got && (got.endsWith(want) || want.endsWith(got)) && got.length >= Math.min(6, want.length)))
    reasons.push("Número de destino não confere.");
  if (f.amount == null || f.amount + 0.009 < e.amount) reasons.push("Valor inferior ao do plano.");
  if (f.currency && !["", e.currency].includes(f.currency.toUpperCase())) reasons.push("Moeda diferente.");
  return { match: reasons.length === 0, reasons };
}

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["isPaymentReceipt", "amount", "currency", "recipientName", "recipientNumber", "payerName", "transactionId", "notes"],
  properties: {
    isPaymentReceipt: { type: "boolean" },
    amount: { type: ["number", "null"] },
    currency: { type: "string", description: "MZN, BRL or empty" },
    recipientName: { type: "string" },
    recipientNumber: { type: "string", description: "Destination phone, account, NIB or PIX key" },
    payerName: { type: "string" },
    transactionId: { type: "string" },
    notes: { type: "string" },
  },
};

export async function readReceipt(input: { text: string; fileData: string; fileType: string; fileName: string }): Promise<ReceiptFacts | null> {
  const content: any[] = [
    {
      type: "input_text",
      text: "Extraia os dados deste comprovativo de pagamento (M-Pesa, e-Mola, banco moçambicano ou PIX). Devolva JSON. Use string vazia quando não souber.\n\nTexto enviado:\n" + (input.text || "(nenhum)"),
    },
  ];
  if (input.fileData?.startsWith("data:")) {
    if (input.fileType === "application/pdf")
      content.push({ type: "input_file", file_data: input.fileData, filename: input.fileName || "comprovativo.pdf" });
    else content.push({ type: "input_image", image_url: input.fileData, detail: "high" });
  }
  try {
    const stream = await streamResponse({
      model: "openai/gpt-6-astra",
      input: [{ role: "user", content }],
      text: { format: { type: "json_schema", name: "receipt", schema, strict: true } },
    } as any);
    let out = "";
    for await (const ev of stream as any) {
      if (ev.type === "response.output_text.delta") out += ev.delta;
    }
    return JSON.parse(out) as ReceiptFacts;
  } catch (err) {
    console.warn("[ai-receipt] failed", err instanceof GatewayError ? err.code : err);
    return null;
  }
}
