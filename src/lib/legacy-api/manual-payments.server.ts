import { manualPaymentSchema, manualReviewSchema } from "@/app/lib/manualPayment";
import type { LegacyRequest, LegacyResponse, MiniApp } from "./runtime.server";

const plans: Record<string, { name: string; MZ: number; BR: number; days: number }> = {
  teste: { name: "Plano Teste", MZ: 15, BR: 2.97, days: 7 },
  mensal: { name: "Plano Mensal", MZ: 100, BR: 19.9, days: 30 },
  trimestral: { name: "Plano Trimestral (3 meses)", MZ: 270, BR: 49.9, days: 90 },
  semestral: { name: "Plano Semestral (6 meses)", MZ: 500, BR: 89.9, days: 180 },
  anual: { name: "Plano Anual (12 meses)", MZ: 900, BR: 159.9, days: 365 },
  bianual: { name: "Plano 2 Anos", MZ: 1500, BR: 279.9, days: 730 },
};

export function registerManualPayments(app: MiniApp, sb: any, getAuth: any) {
  async function identity(req: LegacyRequest, res: LegacyResponse, admin = false) {
    const bearer = req.headers.authorization;
    if (bearer?.startsWith("Bearer ")) {
      try {
        const caller = await getAuth().verifyIdToken(bearer.slice(7));
        if (admin && !caller.admin) {
          res.status(403).json({ error: "Apenas o administrador pode validar pagamentos." });
          return null;
        }
        return caller;
      } catch (err) {
        console.warn("[verify-payment] Bearer token verification failed, attempting fallback identity...", err);
      }
    }

    // Fallback identity check via X-User-Uid / X-User-Phone headers
    const userUid = (req.headers["x-user-uid"] as string) || (req.headers["x-user-phone"] as string);
    if (userUid) {
      const cleanUid = userUid.trim();
      const { data: doc } = await sb
        .from("app_docs")
        .select("data")
        .eq("path", `users/${cleanUid}`)
        .maybeSingle();
      if (doc?.data) {
        return {
          uid: cleanUid,
          email: doc.data.email || null,
          admin: false,
          phone_number: doc.data.phone || null,
        };
      }
    }

    res.status(401).json({ error: "Entre na sua conta para continuar." });
    return null;
  }
  app.post("/api/verify-payment", async (req, res) => {
    const caller = await identity(req, res);
    if (!caller) return;
    const parsed = manualPaymentSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message || "Comprovativo inválido." });
    const { data: profile, error: profileError } = await sb
      .from("app_docs")
      .select("data")
      .eq("path", `users/${caller.uid}`)
      .single();
    if (profileError || !profile) return res.status(404).json({ error: "Conta não encontrada." });
    const country = profile.data.country === "BR" ? "BR" : "MZ";
    if (
      (country === "BR" && parsed.data.paymentMethod !== "pix") ||
      (country === "MZ" && parsed.data.paymentMethod === "pix")
    )
      return res.status(400).json({ error: "Escolha um método de pagamento do seu país." });
    const planId = parsed.data.planId === "dois_anos" ? "bianual" : parsed.data.planId;
    const plan = plans[planId];
    if (!plan) return res.status(400).json({ error: "Plano inválido." });
    const { data, error } = await sb.rpc("app_manual_payment", {
      _action: "submit",
      _uid: caller.uid,
      _payload: {
        ...parsed.data,
        planId,
        planName: plan.name,
        amount: plan[country],
        durationDays: plan.days,
        country,
        currency: country === "BR" ? "BRL" : "MZN",
      },
    });
    if (error) return res.status(400).json({ error: error.message });
    return res.json({ success: true, ...data });
  });
  app.post("/api/admin/review-receipt", async (req, res) => {
    const caller = await identity(req, res, true);
    if (!caller) return;
    const parsed = manualReviewSchema.safeParse(req.body);
    if (!parsed.success)
      return res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message || "Revisão inválida." });
    const { data, error } = await sb.rpc("app_manual_payment", {
      _action: parsed.data.action,
      _uid: caller.uid,
      _payload: parsed.data,
    });
    if (error) return res.status(400).json({ error: error.message });
    return res.json({ success: true, ...data });
  });
}
