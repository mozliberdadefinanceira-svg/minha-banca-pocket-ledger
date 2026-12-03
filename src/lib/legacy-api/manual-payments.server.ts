import { manualPaymentSchema, manualReviewSchema } from "@/app/lib/manualPayment";
import { compareReceipt, readReceipt } from "./ai-receipt-check.server";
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
        console.warn("[verify-payment] Bearer token verification failed", err);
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
    if (data?.alreadySubmitted) return res.json({ success: true, ...data });
    const ai = await aiCheck(data.receiptId, parsed.data, plan, planId, country);
    return res.json({ success: true, ...data, ...(ai?.user ? { user: ai.user } : {}), aiVerified: !!ai?.match, aiReasons: ai?.reasons || [] });
  });

  async function aiCheck(receiptId: string, input: any, plan: { MZ: number; BR: number; days: number }, planId: string, country: "MZ" | "BR") {
    try {
      const { data: cfgDoc } = await sb.from("app_docs").select("data").eq("path", "settings/checkout").maybeSingle();
      const c = cfgDoc?.data?.[country]?.[planId] || cfgDoc?.data?.[country]?.trimestral || {};
      const m = input.paymentMethod;
      const recipientName = country === "BR" ? c.titular || "Minha Banca Brasil"
        : m === "mpesa" ? c.mpesaName || "DURCERTO" : m === "mmola" ? c.mmolaName || "DUCERTO ARLINDO" : c.bancoName || "DUCERTO ARLINDO MUCHIUA";
      const recipientNumber = country === "BR" ? c.pixKey || "financeiro@minhabanca.com.br"
        : m === "mpesa" ? c.mpesaPhone || "841291074" : m === "mmola" ? c.mmolaPhone || "878030659" : c.bancoNumber || "962933260";
      const facts = await readReceipt({ text: input.text || "", fileData: input.image || "", fileType: input.mimeType || "", fileName: input.fileName || "" });
      const expected = { amount: plan[country], currency: (country === "BR" ? "BRL" : "MZN") as "MZN" | "BRL", recipientName, recipientNumber: country === "BR" && recipientNumber.includes("@") ? "" : recipientNumber };
      const result = facts ? compareReceipt(facts, expected) : { match: false, reasons: ["A IA não conseguiu ler o comprovativo."] };
      if (facts?.transactionId) {
        const { data: dup } = await sb.from("app_docs").select("path").eq("root", "receipts").neq("path", `receipts/${receiptId}`).eq("data->aiVerification->facts->>transactionId", facts.transactionId).limit(1);
        if (dup?.length) { result.match = false; result.reasons.push("Número da transação já usado noutro comprovativo."); }
      }
      const now = new Date();
      const { data: rDoc } = await sb.from("app_docs").select("data").eq("path", `receipts/${receiptId}`).single();
      const r = rDoc.data;
      const timeline = [...(r.timeline || []), { timestamp: now.toISOString(), action: result.match ? "verificacao_ia_ok" : "verificacao_ia_duvidosa", actor: "ia", message: result.match ? "IA conferiu nome, número e valor. Acesso total até confirmação do administrador." : "IA marcou como duvidoso: " + result.reasons.join(" ") }];
      await sb.from("app_docs").update({ data: { ...r, aiVerified: result.match, aiDoubtful: !result.match, aiVerification: { ...result, facts, expected, checkedAt: now.toISOString() }, timeline } }).eq("path", `receipts/${receiptId}`);
      if (!result.match) return { ...result, user: null as any };
      const { data: uDoc } = await sb.from("app_docs").select("data").eq("path", `users/${r.userId}`).single();
      // Matched: full access until admin confirms (capped at the plan length); official period still starts on approval.
      const user = { ...uDoc.data, temporaryAccessExpiresAt: new Date(now.getTime() + plan.days * 86400000).toISOString(), aiVerifiedPayment: true, updatedAt: now.getTime() };
      await sb.from("app_docs").update({ data: user }).eq("path", `users/${r.userId}`);
      await pendingCommissions(receiptId, r, user);
      return { ...result, user };
    } catch (err) {
      console.warn("[ai-receipt] check failed", err);
      return null;
    }
  }
  // AI-verified payments show the partner commission as pending and locked until the admin decides.
  async function pendingCommissions(receiptId: string, r: any, u: any) {
    if (r.planId === "teste") return;
    const { data: ref } = await sb.from("app_docs").select("data").eq("path", `referrals/${r.userId}`).maybeSingle();
    const first = u.referredByPartnerUid || ref?.data?.partnerUid;
    if (!first || first === r.userId) return;
    const { data: prior } = await sb.from("app_docs").select("path").eq("root", "rewards").eq("data->>referredUid", r.userId).neq("data->>status", "cancelado").limit(1);
    const renewal = !!prior?.length;
    const { data: p1 } = await sb.from("app_docs").select("data").eq("path", `users/${first}`).maybeSingle();
    const chain: [string, 1 | 2][] = [[first, 1]];
    const second = p1?.data?.referredByPartnerUid;
    if (second && second !== r.userId) chain.push([second, 2]);
    for (const [uid, depth] of chain) {
      const { data: p } = await sb.from("app_docs").select("data").eq("path", `users/${uid}`).maybeSingle();
      const rate = depth === 1 ? (renewal ? 0.2 : 0.5) : renewal ? 0.05 : 0.1;
      const id = `reward_${receiptId}_${uid}`;
      await sb.from("app_docs").upsert({ path: `rewards/${id}`, data: {
        id, uid, partnerUid: uid, partnerCode: p?.data?.partnerCode, referredUid: r.userId, referredName: u.fullName || u.shopName,
        referredCountry: u.country, partnerCountry: p?.data?.country, paymentId: receiptId, receiptId, planId: r.planId, planName: r.planName,
        paymentAmount: r.amount, currency: r.currency === "BRL" ? "R$" : "MT", currencyCode: r.currency,
        type: renewal ? "renovacao" : "primeira_assinatura", commissionRate: rate, rewardAmount: Math.round(r.amount * rate * 100) / 100,
        status: "pendente", awaitingAdminValidation: true, unlockAt: "2999-12-31T00:00:00.000Z", createdAt: new Date().toISOString(),
      } }, { onConflict: "path", ignoreDuplicates: true });
    }
  }

  async function settleCommissions(receiptId: string, action: "approve" | "reject", reason = "") {
    const { data: rows } = await sb.from("app_docs").select("path,data").eq("root", "rewards").eq("data->>receiptId", receiptId).eq("data->>awaitingAdminValidation", "true");
    const now = new Date().toISOString();
    for (const row of rows || []) {
      const data = action === "approve"
        ? { ...row.data, awaitingAdminValidation: false, unlockAt: now, validatedAt: now }
        : { ...row.data, awaitingAdminValidation: false, status: "cancelado", cancelledAt: now, cancellationReason: reason || "Comprovativo rejeitado pelo administrador" };
      await sb.from("app_docs").update({ data }).eq("path", row.path);
      if (action === "reject") {
        const id = `commission_cancelled_${receiptId}_${row.data.uid}`;
        await sb.from("app_docs").upsert({ path: `system_notifications/${id}`, data: {
          id, targetUserUid: row.data.uid, title: "Comissão cancelada",
          body: `A comissão de ${row.data.rewardAmount} ${row.data.currency} (${row.data.referredName || "indicado"}) foi cancelada porque o comprovativo foi rejeitado. Motivo: ${reason}`,
          type: "commission_cancelled", category: "parceiros", actionTab: "parceiros", createdAt: now, read: false,
        } }, { onConflict: "path" });
      }
    }
  }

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
    await settleCommissions(parsed.data.receiptId, parsed.data.action, parsed.data.reason);
    return res.json({ success: true, ...data });
  });
}
