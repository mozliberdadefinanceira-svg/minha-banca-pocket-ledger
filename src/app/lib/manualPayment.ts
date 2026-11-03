import { z } from "zod";

export const REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000;
export const manualPaymentSchema = z
  .object({
    planId: z.enum(["teste", "mensal", "trimestral", "semestral", "anual", "bianual", "dois_anos"]),
    holderName: z.string().trim().min(2, "Informe o nome do titular do comprovativo.").max(150),
    text: z.string().trim().max(10000).default(""),
    image: z.string().max(7500000).nullable().optional(),
    mimeType: z
      .enum(["image/jpeg", "image/png", "image/webp", "application/pdf"])
      .nullable()
      .optional(),
    fileName: z.string().max(255).default(""),
    paymentMethod: z.enum(["pix", "mpesa", "mmola", "banco"]),
  })
  .superRefine((data, ctx) => {
    if (!data.text && !data.image)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Envie uma imagem/PDF ou o texto/ID da transação.",
      });
    if (
      data.image &&
      (!data.mimeType ||
        !data.image.startsWith(`data:${data.mimeType};base64,`) ||
        !/^data:[^;]+;base64,[A-Za-z0-9+/=]+$/.test(data.image))
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "O ficheiro do comprovativo é inválido.",
      });
    }
  });

export const manualReviewSchema = z
  .object({
    receiptId: z
      .string()
      .regex(/^receipt_[a-zA-Z0-9_-]+$/)
      .max(200),
    action: z.enum(["approve", "reject"]),
    reason: z.string().trim().max(1000).default(""),
  })
  .refine(
    (data) => data.action !== "reject" || data.reason.length > 0,
    "Informe o motivo da rejeição.",
  );

export function temporaryAccess(user: any, now = Date.now()) {
  const expires = new Date(user?.temporaryAccessExpiresAt || 0).getTime();
  return (
    user?.paymentStatus === "pending_review" &&
    Number.isFinite(expires) &&
    expires > now &&
    !!user?.temporaryPlan
  );
}

export function commissionForApprovedPayment(amount: number, renewal: boolean, depth: 1 | 2) {
  const rate = depth === 1 ? (renewal ? 0.2 : 0.5) : renewal ? 0.05 : 0.1;
  return { rate, amount: Math.round(amount * rate * 100) / 100 };
}
