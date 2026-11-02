// @ts-nocheck
/* Ported from the original Minha Banca Express server (server.ts). Handlers are kept
 * as-is; Firebase Admin, fs, web-push and Gemini are replaced by worker-safe adapters. */
import { express, fs, path, webpush, GoogleGenAI, Type, MiniApp, makeAuth } from "./runtime.server";
import { createAdminDb } from "./admin-firestore.server";

export function createLegacyApp(supabaseAdmin: any) {
const getAuth = makeAuth(supabaseAdmin);
const adminDb: any = createAdminDb(supabaseAdmin);
const adminDbDisabled = false;
let aiClient: GoogleGenAI | null = null;
function getAI(): GoogleGenAI {
  if (!aiClient) aiClient = new GoogleGenAI({});
  return aiClient;
}
const ADMIN_UIDS = ['AeFhlkWG5MgTinLV9MsDNyVjqER2', 'KptYN8PbCYhFmRlRTVFtXSUxu313'];
const ADMIN_EMAILS = ['mtchiwass@gmail.com', 'oliviaarlindo105@gmail.com', '+258840773823@minhabanca.app'];

async function verifyBearerToken(req: express.Request): Promise<{ uid: string; email?: string; admin: boolean } | null> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  try {
    const token = header.slice(7).trim();
    if (!token) return null;
    const decoded = await getAuth().verifyIdToken(token);
    const email = decoded.email ? decoded.email.toLowerCase() : '';
    let isAdmin = decoded.admin === true || 
                  ADMIN_UIDS.includes(decoded.uid) || 
                  (Boolean(email) && ADMIN_EMAILS.includes(email));

    if (!isAdmin && adminDb && !adminDbDisabled) {
      try {
        const adminDoc = await adminDb.collection("admins").doc(decoded.uid).get();
        if (adminDoc.exists) isAdmin = true;
      } catch (_) {}
    }

    return { uid: decoded.uid, email, admin: Boolean(isAdmin) };
  } catch {
    return null;
  }
}

async function requireAdmin(req: express.Request, res: express.Response): Promise<{ uid: string; email?: string; admin: boolean } | null> {
  const identity = await verifyBearerToken(req);
  if (!identity?.admin) {
    res.status(identity ? 403 : 401).json({ success: false, error: identity ? 'Permissão insuficiente' : 'Autenticação necessária' });
    return null;
  }
  return identity;
}
const VAPID_FILE = path.join("", "vapid.json");
let vapidKeys: { publicKey: string; privateKey: string };

// 3.5. Local Resilient Data Store (Partner Codes, Referrals, Checkout Config, Admin Users)
const PARTNER_CODES_FILE = path.join("", "data", "partner_codes.json");
const REFERRALS_FILE = path.join("", "data", "referrals.json");
const CHECKOUT_CONFIG_FILE = path.join("", "data", "checkout_config.json");
const BACKUP_FILE = path.join("", "backups", "firestore_backup_1788541842897.json");
const AUDIT_FILE = path.join("", "consolidation_audit_report.json");

let partnerCodesRegistry: Record<string, any> = {};
let referralsRegistry: Record<string, any> = {};

function loadReferralsRegistry() {
  try {
    if (fs.existsSync(REFERRALS_FILE)) {
      referralsRegistry = JSON.parse(fs.readFileSync(REFERRALS_FILE, "utf-8"));
      console.log(`[Referrals Registry] Loaded ${Object.keys(referralsRegistry).length} referrals into memory.`);
    }
  } catch (err) {
    console.error("[Referrals Registry] Error loading referrals file:", err);
  }
}

function saveReferralsRegistry() {
  try {
    const dataDir = path.dirname(REFERRALS_FILE);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(REFERRALS_FILE, JSON.stringify(referralsRegistry, null, 2), "utf-8");
  } catch (err) {
    console.error("[Referrals Registry] Error saving referrals file:", err);
  }
}

function loadPartnerCodesRegistry() {
  try {
    if (fs.existsSync(PARTNER_CODES_FILE)) {
      partnerCodesRegistry = JSON.parse(fs.readFileSync(PARTNER_CODES_FILE, "utf-8"));
      console.log(`[Partner Registry] Loaded ${Object.keys(partnerCodesRegistry).length} partner code keys into memory.`);
    }

    // Always guarantee canonical Admin & Platform aliases
    const adminFallback = {
      partnerCode: "MB-ADMIN",
      uid: "AeFhlkWG5MgTinLV9MsDNyVjqER2",
      phone: "+258840773823",
      fullName: "Ducerto Arlindo",
      shopName: "Minha Banca"
    };

    if (!partnerCodesRegistry["MB-ADMIN"]) partnerCodesRegistry["MB-ADMIN"] = adminFallback;
    if (!partnerCodesRegistry["ADMIN"]) partnerCodesRegistry["ADMIN"] = adminFallback;
    if (!partnerCodesRegistry["MB-BANCA"]) partnerCodesRegistry["MB-BANCA"] = adminFallback;
    if (!partnerCodesRegistry["BANCA"]) partnerCodesRegistry["BANCA"] = adminFallback;
    if (!partnerCodesRegistry["MB-MINHA-BANCA"]) partnerCodesRegistry["MB-MINHA-BANCA"] = adminFallback;
    if (!partnerCodesRegistry["MB-MINHABANCA"]) partnerCodesRegistry["MB-MINHABANCA"] = adminFallback;
    if (!partnerCodesRegistry["MB-EDSON-TCHIWASS"]) partnerCodesRegistry["MB-EDSON-TCHIWASS"] = adminFallback;
    if (!partnerCodesRegistry["MB-773823"]) partnerCodesRegistry["MB-773823"] = adminFallback;
    if (!partnerCodesRegistry["MB-840773823"]) partnerCodesRegistry["MB-840773823"] = adminFallback;
  } catch (err) {
    console.error("[Partner Registry] Error loading registry file:", err);
  }
}

function savePartnerCodesRegistry() {
  try {
    const dataDir = path.dirname(PARTNER_CODES_FILE);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(PARTNER_CODES_FILE, JSON.stringify(partnerCodesRegistry, null, 2), "utf-8");
  } catch (err) {
    console.error("[Partner Registry] Error saving registry file:", err);
  }
}

function registerPartnerCodeInRegistry(entry: {
  partnerCode: string;
  uid: string;
  phone?: string;
  fullName?: string;
  shopName?: string;
}) {
  if (!entry.partnerCode || entry.partnerCode.length < 3) return;
  const rawClean = entry.partnerCode.trim().toUpperCase();
  const withoutMB = rawClean.replace(/^MB-/, "").replace(/^MB_/, "").replace(/^MB/, "");
  const noAccents = withoutMB.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const normalizedHyphen = noAccents.replace(/\s+/g, "-").replace(/[^A-Z0-9-]/g, "").replace(/^-+|-+$/g, "");
  const alphanumericOnly = noAccents.replace(/[^A-Z0-9]/g, "");
  const canonicalCode = `MB-${normalizedHyphen || withoutMB}`;

  const payload = {
    partnerCode: canonicalCode,
    uid: entry.uid,
    phone: entry.phone || "",
    fullName: entry.fullName || "",
    shopName: entry.shopName || ""
  };

  partnerCodesRegistry[rawClean] = payload;
  partnerCodesRegistry[canonicalCode] = payload;
  if (!rawClean.startsWith("MB-")) {
    partnerCodesRegistry[`MB-${rawClean}`] = payload;
  }
  if (normalizedHyphen) {
    partnerCodesRegistry[normalizedHyphen] = payload;
    partnerCodesRegistry[`MB-${normalizedHyphen}`] = payload;
  }
  if (alphanumericOnly) {
    partnerCodesRegistry[alphanumericOnly] = payload;
    partnerCodesRegistry[`MB-${alphanumericOnly}`] = payload;
  }
  if (entry.phone) {
    const digits = entry.phone.replace(/[^0-9]/g, "");
    if (digits.length >= 8) {
      partnerCodesRegistry[`MB-${digits.slice(-9)}`] = payload;
      partnerCodesRegistry[`MB-${digits.slice(-6)}`] = payload;
      partnerCodesRegistry[digits.slice(-9)] = payload;
    }
  }

  savePartnerCodesRegistry();
}

loadPartnerCodesRegistry();
loadReferralsRegistry();

if (fs.existsSync(VAPID_FILE)) {
  vapidKeys = JSON.parse(fs.readFileSync(VAPID_FILE, "utf8"));
  console.log("VAPID Keys loaded successfully from vapid.json");
} else {
  vapidKeys = webpush.generateVAPIDKeys();
  fs.writeFileSync(VAPID_FILE, JSON.stringify(vapidKeys, null, 2), "utf8");
  console.log("New VAPID Keys generated and saved to vapid.json");
}

webpush.setVapidDetails(
  "mailto:suporte@minhabanca.co.mz",
  vapidKeys.publicKey,
  vapidKeys.privateKey
);

const ADMIN_PHONE = "+258840773823";

// Push Notification Helpers
async function sendPushNotification(subscription: any, payload: any) {
  try {
    await webpush.sendNotification(subscription, JSON.stringify(payload));
    return { success: true, prune: false };
  } catch (err: any) {
    if (err.statusCode === 410 || err.statusCode === 404) {
      console.log("Subscription expired or unregistered. Flagging for pruning.");
      return { success: false, prune: true };
    }
    console.error("Error sending push notification:", err);
    return { success: false, prune: false };
  }
}

async function notifyUser(uid: string, payload: any) {
  if (!adminDb || adminDbDisabled) {
    console.log(`[Push Notifications] Skipped notifyUser for ${uid} (Admin Firestore disabled or unauthorized).`);
    return;
  }
  try {
    const subscriptionsRef = adminDb.collection("users").doc(uid).collection("push_subscriptions");
    const snapshot = await subscriptionsRef.get();
    if (snapshot.empty) {
      console.log(`No active push subscriptions found for user UID: ${uid}`);
      return;
    }
    console.log(`Sending push notification to ${snapshot.size} device(s) for user UID: ${uid}`);
    for (const doc of snapshot.docs) {
      const sub = doc.data().subscription;
      const res = await sendPushNotification(sub, payload);
      if (res.prune) {
        console.log(`Pruning invalid subscription doc: ${doc.id}`);
        await doc.ref.delete();
      }
    }
  } catch (error) {
    console.error(`Failed to notify user ${uid}:`, error);
  }
}

async function notifyAdmin(payload: any) {
  if (!adminDb || adminDbDisabled) {
    console.log("[Push Notifications] Skipped notifyAdmin (Admin Firestore disabled or unauthorized).");
    return;
  }
  try {
    // Resolve Admin UID from phone_mappings
    const mappingSnap = await adminDb.collection("phone_mappings").doc(ADMIN_PHONE).get();
    if (!mappingSnap.exists) {
      console.warn(`Admin phone mapping not found for ${ADMIN_PHONE}`);
      return;
    }
    const adminUid = mappingSnap.data()?.uid;
    if (!adminUid) {
      console.warn(`No UID mapped for admin phone ${ADMIN_PHONE}`);
      return;
    }
    await notifyUser(adminUid, payload);
  } catch (err) {
    console.error("Failed to notify Admin:", err);
  }
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  const trimmed = origin.trim();
  // Native mobile app schemes (Capacitor Android/iOS)
  if (trimmed === "capacitor://localhost" || trimmed === "ionic://localhost" || trimmed === "http://localhost") {
    return true;
  }
  try {
    const url = new URL(trimmed);
    const hostname = url.hostname.toLowerCase();
    const protocol = url.protocol.toLowerCase();

    if (protocol !== "http:" && protocol !== "https:") {
      return false;
    }

    // Local development
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]") {
      return true;
    }

    // Google AI Studio preview containers
    if (
      hostname === "aistudio.google.com" || 
      hostname.endsWith(".aistudio.google.com") || 
      hostname.endsWith(".run.app")
    ) {
      return true;
    }

    // v0 preview environments
    if (
      hostname === "v0.dev" || 
      hostname.endsWith(".v0.dev") || 
      hostname === "v0.build" || 
      hostname.endsWith(".v0.build")
    ) {
      return true;
    }

    // Minha Banca production & staging domains
    if (
      hostname === "minhabanca.co.mz" || 
      hostname.endsWith(".minhabanca.co.mz") ||
      hostname === "minhabanca.app" || 
      hostname.endsWith(".minhabanca.app")
    ) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

function applyCorsIfAllowed(res: express.Response, origin: string | undefined): boolean {
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");
    return true;
  }
  return false;
}

  const app: any = new MiniApp();
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      applyCorsIfAllowed(res, origin);
    }
    if (req.method === "OPTIONS") {
      if (origin && isAllowedOrigin(origin)) {
        return res.status(204).end();
      }
      return res.status(403).end();
    }
    next();
  });

  // Platform health check route (REQUIRED - must be first)
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Explicit static route for downloads (APK installer) bypassing auth/cookie check redirects
  app.use("/downloads", express.static(path.join("", "public", "downloads"), {
    setHeaders: (res, _filePath) => {
      res.setHeader("Content-Type", "application/vnd.android.package-archive");
      res.setHeader("Content-Disposition", 'attachment; filename="minha-banca.apk"');
      res.setHeader("Cache-Control", "public, max-age=3600");
      applyCorsIfAllowed(res, (res.req as express.Request)?.headers?.origin);
    }
  }));

  // Increase payload limit to support base64 image uploads for payment proofs
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // Public partner code validation endpoint
  app.all(["/api/validate-partner-code", "/api/partner/validate"], async (req, res) => {
    try {
      let rawCode = (req.query.code || req.body?.code || "").toString().trim();
      if (!rawCode) {
        return res.status(400).json({ valid: false, error: "Código de parceiro não fornecido." });
      }

      // If user passed a full URL, extract query parameter
      if (rawCode.includes("?") || rawCode.includes("http://") || rawCode.includes("https://")) {
        try {
          const url = new URL(rawCode.startsWith("http") ? rawCode : `https://minhabanca.app/${rawCode.startsWith("?") ? "" : "?"}${rawCode}`);
          const p = 
            url.searchParams.get("ref") || 
            url.searchParams.get("convite") || 
            url.searchParams.get("invite") || 
            url.searchParams.get("partner") || 
            url.searchParams.get("parceiro") || 
            url.searchParams.get("codigo") || 
            url.searchParams.get("code") || 
            url.searchParams.get("p") || 
            url.searchParams.get("c");
          if (p) rawCode = p.trim();
        } catch (_) {}
      }

      const rawClean = rawCode.trim().toUpperCase();
      const withoutMB = rawClean.replace(/^MB-/, "").replace(/^MB_/, "").replace(/^MB/, "");
      
      // Normalize: strip accents and replace spaces with hyphens
      const noAccents = withoutMB.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const normalizedHyphen = noAccents.replace(/\s+/g, "-").replace(/[^A-Z0-9-]/g, "").replace(/^-+|-+$/g, "");
      const alphanumericOnly = noAccents.replace(/[^A-Z0-9]/g, "");

      const searchCodesSet = new Set<string>();
      searchCodesSet.add(rawClean);
      if (!rawClean.startsWith("MB-")) {
        searchCodesSet.add(`MB-${rawClean}`);
      }
      if (normalizedHyphen) {
        searchCodesSet.add(`MB-${normalizedHyphen}`);
        searchCodesSet.add(normalizedHyphen);
      }
      if (alphanumericOnly) {
        searchCodesSet.add(`MB-${alphanumericOnly}`);
        searchCodesSet.add(alphanumericOnly);
      }

      const searchCodes = Array.from(searchCodesSet).filter(c => c && c.length >= 3);

      // 1. Check in persistent local partner registry (0ms latency, 0 quota cost, fully resilient)
      for (const c of searchCodes) {
        if (partnerCodesRegistry[c]) {
          const entry = partnerCodesRegistry[c];
          return res.json({
            valid: true,
            partnerUid: entry.uid,
            partnerName: entry.shopName || entry.fullName || "Parceiro Minha Banca",
            partnerPhone: entry.phone || "",
            partnerCode: entry.partnerCode || c
          });
        }
      }

      // 2. Check if adminDb is available
      if (adminDb && !adminDbDisabled) {
        // Direct check in partner_codes collection
        for (const c of searchCodes) {
          const codeSnap = await adminDb.collection("partner_codes").doc(c).get();
          if (codeSnap.exists) {
            const data = codeSnap.data() || {};
            const resolvedName = data.shopName || data.fullName || "Parceiro Minha Banca";
            const resolvedCode = data.partnerCode || c;
            registerPartnerCodeInRegistry({
              partnerCode: resolvedCode,
              uid: data.uid,
              phone: data.phone,
              fullName: data.fullName,
              shopName: data.shopName
            });
            return res.json({
              valid: true,
              partnerUid: data.uid,
              partnerName: resolvedName,
              partnerPhone: data.phone || "",
              partnerCode: resolvedCode
            });
          }
        }

        // Query users by partnerCode
        for (const c of searchCodes) {
          const uSnap = await adminDb.collection("users").where("partnerCode", "==", c).limit(1).get();
          if (!uSnap.empty) {
            const uDoc = uSnap.docs[0];
            const uData = uDoc.data() || {};
            const resolvedName = uData.shopName || uData.fullName || "Parceiro Minha Banca";
            registerPartnerCodeInRegistry({
              partnerCode: c,
              uid: uDoc.id,
              phone: uData.phone,
              fullName: uData.fullName,
              shopName: uData.shopName
            });
            return res.json({
              valid: true,
              partnerUid: uDoc.id,
              partnerName: resolvedName,
              partnerPhone: uData.phone || "",
              partnerCode: c
            });
          }
        }

        // Query users by partnerCodeAliases
        for (const c of searchCodes) {
          const aliasSnap = await adminDb.collection("users").where("partnerCodeAliases", "array-contains", c).limit(1).get();
          if (!aliasSnap.empty) {
            const uDoc = aliasSnap.docs[0];
            const uData = uDoc.data() || {};
            const resolvedName = uData.shopName || uData.fullName || "Parceiro Minha Banca";
            registerPartnerCodeInRegistry({
              partnerCode: uData.partnerCode || c,
              uid: uDoc.id,
              phone: uData.phone,
              fullName: uData.fullName,
              shopName: uData.shopName
            });
            return res.json({
              valid: true,
              partnerUid: uDoc.id,
              partnerName: resolvedName,
              partnerPhone: uData.phone || "",
              partnerCode: uData.partnerCode || c
            });
          }
        }

        // Query users by exact phone
        for (const c of searchCodes) {
          const rawDigits = c.replace(/[^0-9]/g, "");
          if (rawDigits.length >= 8) {
            const phoneSnap = await adminDb.collection("users").where("phone", "==", rawDigits).limit(1).get();
            if (!phoneSnap.empty) {
              const matchingDoc = phoneSnap.docs[0];
              const uData = matchingDoc.data() || {};
              const resolvedName = uData.shopName || uData.fullName || "Parceiro";
              const resolvedCode = uData.partnerCode || c;
              registerPartnerCodeInRegistry({
                partnerCode: resolvedCode,
                uid: matchingDoc.id,
                phone: uData.phone,
                fullName: uData.fullName,
                shopName: uData.shopName
              });
              return res.json({
                valid: true,
                partnerUid: matchingDoc.id,
                partnerName: resolvedName,
                partnerPhone: uData.phone || "",
                partnerCode: resolvedCode
              });
            }
          }
        }
      }

      // 3. Fallback: Resilient Firestore REST lookup (Public, unauthenticated, 0 quota cost)
      const projectId = "gen-lang-client-0018599768";
      const databaseId = "ai-studio-minhabanca-93e2bc9f-0b9d-4a72-a652-7ac386a327f6";
      const firestoreRestBaseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/partner_codes`;

      for (const c of searchCodes) {
        try {
          const restRes = await fetch(`${firestoreRestBaseUrl}/${encodeURIComponent(c)}`);
          if (restRes.ok) {
            const fsData: any = await restRes.json();
            if (fsData && fsData.fields) {
              const uid = fsData.fields.uid?.stringValue || "";
              const resolvedCode = fsData.fields.partnerCode?.stringValue || c;
              const phone = fsData.fields.phone?.stringValue || "";
              const fullName = fsData.fields.fullName?.stringValue || "";
              const shopName = fsData.fields.shopName?.stringValue || "";
              const resolvedName = shopName || fullName || "Parceiro Minha Banca";

              registerPartnerCodeInRegistry({
                partnerCode: resolvedCode,
                uid,
                phone,
                fullName,
                shopName
              });

              return res.json({
                valid: true,
                partnerUid: uid,
                partnerName: resolvedName,
                partnerPhone: phone,
                partnerCode: resolvedCode
              });
            }
          }
        } catch (restErr) {
          console.warn("[REST validation check warning]", restErr);
        }
      }

      // If not found in any real partner registry, strictly return invalid
      return res.status(404).json({ valid: false, error: "Código de parceiro inválido ou não encontrado." });
    } catch (err: any) {
      console.error("[VALIDATE PARTNER CODE ERROR]", err);
      return res.status(500).json({ valid: false, error: "Erro interno ao validar código de parceiro." });
    }
  });

  // Register or update a partner code in the server registry
  app.post("/api/register-partner-code", async (req, res) => {
    try {
      const { partnerCode, uid, phone, fullName, shopName, aliases } = req.body || {};
      if (!partnerCode || !uid) {
        return res.status(400).json({ success: false, error: "partnerCode and uid are required." });
      }

      registerPartnerCodeInRegistry({
        partnerCode,
        uid,
        phone,
        fullName,
        shopName
      });

      if (Array.isArray(aliases)) {
        for (const a of aliases) {
          if (a && typeof a === "string" && a.length >= 3) {
            registerPartnerCodeInRegistry({
              partnerCode: a,
              uid,
              phone,
              fullName,
              shopName
            });
          }
        }
      }

      // Also write asynchronously to Firestore partner_codes
      if (adminDb && !adminDbDisabled) {
        try {
          await adminDb.collection("partner_codes").doc(partnerCode).set({
            uid,
            partnerCode,
            phone: phone || "",
            fullName: fullName || "",
            shopName: shopName || "",
            createdAt: new Date().toISOString()
          }, { merge: true });
        } catch (e) {
          console.warn("[Register Partner Code] Firestore async write warning:", e);
        }
      }

      return res.json({ success: true, partnerCode });
    } catch (err: any) {
      console.error("[REGISTER PARTNER CODE ERROR]", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // In-memory rate limiting & failed attempt protection against PIN brute force attacks
  interface RateLimitRecord {
    attempts: number;
    firstAttemptAt: number;
    lockedUntil?: number;
  }
  const pinRateLimits = new Map<string, RateLimitRecord>();

  function checkPinRateLimit(key: string): { allowed: boolean; remainingSeconds?: number } {
    const now = Date.now();
    const record = pinRateLimits.get(key);
    if (!record) return { allowed: true };

    if (record.lockedUntil && record.lockedUntil > now) {
      const remainingSeconds = Math.ceil((record.lockedUntil - now) / 1000);
      return { allowed: false, remainingSeconds };
    }

    // Window reset after 15 minutes (900,000 ms)
    if (now - record.firstAttemptAt > 900000) {
      pinRateLimits.delete(key);
      return { allowed: true };
    }

    if (record.attempts >= 5) {
      record.lockedUntil = now + 900000; // 15 minute lockout
      const remainingSeconds = Math.ceil((record.lockedUntil - now) / 1000);
      return { allowed: false, remainingSeconds };
    }

    return { allowed: true };
  }

  function recordPinFailure(key: string): void {
    const now = Date.now();
    const record = pinRateLimits.get(key) || { attempts: 0, firstAttemptAt: now };
    record.attempts += 1;
    if (record.attempts >= 5) {
      record.lockedUntil = now + 900000;
    }
    pinRateLimits.set(key, record);
  }

  function clearPinFailures(key: string): void {
    pinRateLimits.delete(key);
  }

  // Secure PIN verification endpoint (handles unauthenticated device login verification)
  app.post("/api/verify-pin", async (req, res) => {
    try {
      const { phone, pin } = req.body || {};
      if (!phone || !pin) {
        return res.status(400).json({ valid: false, error: "Telefone e PIN são obrigatórios." });
      }

      const cleanInputPin = String(pin).trim();
      const cleanDigits = String(phone).replace(/\D/g, "");
      if (!cleanInputPin || !cleanDigits) {
        return res.status(400).json({ valid: false, error: "Dados inválidos." });
      }

      const clientIp = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.ip || "unknown";
      const rateLimitKey = `verify_pin:${clientIp}:${cleanDigits}`;

      const rateLimitStatus = checkPinRateLimit(rateLimitKey);
      if (!rateLimitStatus.allowed) {
        return res.status(429).json({
          valid: false,
          error: `Demasiadas tentativas de PIN incorretas. Conta bloqueada temporariamente para segurança. Tente novamente em ${rateLimitStatus.remainingSeconds} segundos.`
        });
      }

      const sanitizePinServer = (p: any) => {
        if (p === null || p === undefined) return "";
        const s = String(p).trim();
        if (/^\d+$/.test(s) && s.length < 4) return s.padStart(4, "0");
        return s;
      };

      const targetInputPin = sanitizePinServer(cleanInputPin);

      // Generate comprehensive phone variations (Mozambique & Brazil & Raw)
      const phoneVarsSet = new Set<string>();
      phoneVarsSet.add(phone);
      phoneVarsSet.add(`+${cleanDigits}`);
      phoneVarsSet.add(cleanDigits);
      if (cleanDigits.startsWith("258")) {
        const national9 = cleanDigits.substring(3);
        phoneVarsSet.add(national9);
        phoneVarsSet.add(`0${national9}`);
        phoneVarsSet.add(`+258${national9}`);
      } else if (cleanDigits.length === 9) {
        phoneVarsSet.add(`+258${cleanDigits}`);
        phoneVarsSet.add(`0${cleanDigits}`);
        phoneVarsSet.add(`258${cleanDigits}`);
      } else if (cleanDigits.startsWith("55")) {
        const national = cleanDigits.substring(2);
        phoneVarsSet.add(national);
        phoneVarsSet.add(`0${national}`);
        phoneVarsSet.add(`+55${national}`);
      } else if (cleanDigits.length === 10 || cleanDigits.length === 11) {
        phoneVarsSet.add(`+55${cleanDigits}`);
        phoneVarsSet.add(`0${cleanDigits}`);
        phoneVarsSet.add(`55${cleanDigits}`);
      }
      const phoneVars = Array.from(phoneVarsSet);

      let matchedUid: string | null = null;
      let storedPin: string | null = null;
      let accountFound = false;

      // 1. Query Firestore via Admin DB if available
      if (adminDb && !adminDbDisabled) {
        // 1a. Check phone_mappings
        for (const pVar of phoneVars) {
          try {
            const mapSnap = await adminDb.collection("phone_mappings").doc(pVar).get();
            if (mapSnap.exists) {
              accountFound = true;
              const mapData = mapSnap.data() || {};
              if (mapData.uid) matchedUid = mapData.uid;
              if (mapData.pin !== undefined && mapData.pin !== null && String(mapData.pin).trim() !== "") {
                storedPin = String(mapData.pin).trim();
                break;
              }
            }
          } catch (_) {}
        }

        // 1b. Check if matched UID user doc has PIN
        if (matchedUid && !storedPin) {
          try {
            const userSnap = await adminDb.collection("users").doc(matchedUid).get();
            if (userSnap.exists) {
              accountFound = true;
              const uData = userSnap.data() || {};
              const profile = uData.profile || {};
              const rawPin = profile.pin ?? uData.pin ?? uData.pinCode ?? uData.passcode ?? uData.senha ?? uData.password;
              if (rawPin !== undefined && rawPin !== null) {
                storedPin = String(rawPin).trim();
              }
            }
          } catch (_) {}
        }

        // 1c. Check if users doc exists directly with doc ID = phone variation
        if (!matchedUid) {
          for (const pVar of phoneVars) {
            try {
              const uSnap = await adminDb.collection("users").doc(pVar).get();
              if (uSnap.exists) {
                accountFound = true;
                matchedUid = uSnap.id;
                const uData = uSnap.data() || {};
                const profile = uData.profile || {};
                const rawPin = profile.pin ?? uData.pin ?? uData.pinCode ?? uData.passcode ?? uData.senha ?? uData.password;
                if (rawPin !== undefined && rawPin !== null) {
                  storedPin = String(rawPin).trim();
                }
                break;
              }
            } catch (_) {}
          }
        }

        // 1d. Query users collection by profile.phone (Firestore nested field)
        if (!matchedUid) {
          for (const pVar of phoneVars) {
            try {
              const qSnap = await adminDb.collection("users").where("profile.phone", "==", pVar).limit(1).get();
              if (!qSnap.empty) {
                accountFound = true;
                const uDoc = qSnap.docs[0];
                matchedUid = uDoc.id;
                const uData = uDoc.data() || {};
                const profile = uData.profile || {};
                const rawPin = profile.pin ?? uData.pin ?? uData.pinCode ?? uData.passcode ?? uData.senha ?? uData.password;
                if (rawPin !== undefined && rawPin !== null) {
                  storedPin = String(rawPin).trim();
                }
                break;
              }
            } catch (_) {}
          }
        }

        // 1e. Query users collection by top-level phone field
        if (!matchedUid) {
          for (const pVar of phoneVars) {
            try {
              const qSnap = await adminDb.collection("users").where("phone", "==", pVar).limit(1).get();
              if (!qSnap.empty) {
                accountFound = true;
                const uDoc = qSnap.docs[0];
                matchedUid = uDoc.id;
                const uData = uDoc.data() || {};
                const profile = uData.profile || {};
                const rawPin = profile.pin ?? uData.pin ?? uData.pinCode ?? uData.passcode ?? uData.senha ?? uData.password;
                if (rawPin !== undefined && rawPin !== null) {
                  storedPin = String(rawPin).trim();
                }
                break;
              }
            } catch (_) {}
          }
        }
      }

      // 2. Resilient fallback to local backup JSON if not resolved via live Firestore
      if (!accountFound || (!matchedUid && !storedPin)) {
        try {
          if (fs.existsSync(BACKUP_FILE)) {
            const backup = JSON.parse(fs.readFileSync(BACKUP_FILE, "utf-8"));
            
            // Check backup phone_mappings
            if (backup.phone_mappings) {
              for (const pVar of phoneVars) {
                const map = backup.phone_mappings[pVar];
                if (map) {
                  accountFound = true;
                  if (map.uid) matchedUid = map.uid;
                  if (map.pin) storedPin = String(map.pin).trim();
                  if (storedPin) break;
                }
              }
            }

            // Check backup users
            if (backup.users && (!matchedUid || !storedPin)) {
              for (const uid of Object.keys(backup.users)) {
                const uRecord = backup.users[uid];
                const p = uRecord?.profile || uRecord;
                if (p && p.phone) {
                  const pPhoneClean = String(p.phone).replace(/\D/g, "");
                  const isMatch = phoneVars.some(v => v.replace(/\D/g, "") === pPhoneClean || v === p.phone);
                  if (isMatch) {
                    accountFound = true;
                    if (!matchedUid) matchedUid = uid;
                    const bPin = p.pin ?? p.pinCode ?? p.passcode;
                    if (bPin) {
                      storedPin = String(bPin).trim();
                      break;
                    }
                  }
                }
              }
            }
          }
        } catch (bErr) {
          console.warn("[verify-pin] Backup search error:", bErr);
        }
      }

      if (!accountFound && !matchedUid && !storedPin) {
        return res.status(404).json({ valid: false, exists: false, error: "Esta conta ainda não existe no sistema." });
      }

      const sanitizedStoredPin = sanitizePinServer(storedPin);
      const isMatch = sanitizedStoredPin !== "" && targetInputPin !== "" && targetInputPin === sanitizedStoredPin;

      if (isMatch) {
        clearPinFailures(rateLimitKey);
        // Sync PIN into phone_mappings to make subsequent local checks instant
        if (adminDb && !adminDbDisabled && matchedUid) {
          for (const pVar of phoneVars) {
            adminDb.collection("phone_mappings").doc(pVar).set({
              uid: matchedUid,
              pin: targetInputPin,
              phone
            }, { merge: true }).catch(() => {});
          }
        }
        return res.json({ valid: true, exists: true, uid: matchedUid });
      } else {
        recordPinFailure(rateLimitKey);
        return res.status(401).json({ valid: false, exists: true, error: "PIN incorreto. Por favor, verifique a senha digitada." });
      }
    } catch (err: any) {
      console.error("[VERIFY PIN ERROR]", err);
      return res.status(500).json({ valid: false, error: "Erro de conexão ao servidor: " + (err.message || "Tente novamente.") });
    }
  });

  // Fast authoritative account existence check (Admin SDK + Backup)
  app.post("/api/check-account", async (req, res) => {
    try {
      const { phone } = req.body || {};
      if (!phone) {
        return res.status(400).json({ exists: false, error: "Telefone obrigatório." });
      }

      const cleanDigits = String(phone).replace(/\D/g, "");
      const phoneVarsSet = new Set<string>();
      phoneVarsSet.add(phone);
      phoneVarsSet.add(`+${cleanDigits}`);
      phoneVarsSet.add(cleanDigits);
      if (cleanDigits.startsWith("258")) {
        const nat = cleanDigits.substring(3);
        phoneVarsSet.add(nat);
        phoneVarsSet.add(`0${nat}`);
        phoneVarsSet.add(`+258${nat}`);
      } else if (cleanDigits.length === 9) {
        phoneVarsSet.add(`+258${cleanDigits}`);
        phoneVarsSet.add(`0${cleanDigits}`);
      } else if (cleanDigits.startsWith("55")) {
        const nat = cleanDigits.substring(2);
        phoneVarsSet.add(nat);
        phoneVarsSet.add(`0${nat}`);
        phoneVarsSet.add(`+55${nat}`);
      } else if (cleanDigits.length === 10 || cleanDigits.length === 11) {
        phoneVarsSet.add(`+55${cleanDigits}`);
        phoneVarsSet.add(`0${cleanDigits}`);
      }
      const phoneVars = Array.from(phoneVarsSet);

      let found = false;
      let matchedUid = "";

      if (adminDb && !adminDbDisabled) {
        for (const pVar of phoneVars) {
          try {
            const mSnap = await adminDb.collection("phone_mappings").doc(pVar).get();
            if (mSnap.exists) {
              found = true;
              matchedUid = mSnap.data()?.uid || "";
              break;
            }
          } catch (_) {}
        }

        if (!found) {
          for (const pVar of phoneVars) {
            try {
              const uSnap = await adminDb.collection("users").doc(pVar).get();
              if (uSnap.exists) {
                found = true;
                matchedUid = uSnap.id;
                break;
              }
            } catch (_) {}
          }
        }

        if (!found) {
          for (const pVar of phoneVars) {
            try {
              const qSnap = await adminDb.collection("users").where("profile.phone", "==", pVar).limit(1).get();
              if (!qSnap.empty) {
                found = true;
                matchedUid = qSnap.docs[0].id;
                break;
              }
            } catch (_) {}
          }
        }

        if (!found) {
          for (const pVar of phoneVars) {
            try {
              const qSnap = await adminDb.collection("users").where("phone", "==", pVar).limit(1).get();
              if (!qSnap.empty) {
                found = true;
                matchedUid = qSnap.docs[0].id;
                break;
              }
            } catch (_) {}
          }
        }
      }

      // Check backup
      if (!found && fs.existsSync(BACKUP_FILE)) {
        try {
          const backup = JSON.parse(fs.readFileSync(BACKUP_FILE, "utf-8"));
          if (backup.phone_mappings) {
            for (const pVar of phoneVars) {
              if (backup.phone_mappings[pVar]) {
                found = true;
                matchedUid = backup.phone_mappings[pVar].uid || "";
                break;
              }
            }
          }
          if (!found && backup.users) {
            for (const uid of Object.keys(backup.users)) {
              const p = backup.users[uid]?.profile || backup.users[uid];
              if (p?.phone) {
                const clean = String(p.phone).replace(/\D/g, "");
                if (phoneVars.some(v => v.replace(/\D/g, "") === clean || v === p.phone)) {
                  found = true;
                  matchedUid = uid;
                  break;
                }
              }
            }
          }
        } catch (_) {}
      }

      return res.json({ exists: found, uid: matchedUid });
    } catch (err: any) {
      console.error("[CHECK ACCOUNT ERROR]", err);
      // Return 500 error so caller does not assume non-existence
      return res.status(500).json({ error: err.message, technicalFailure: true });
    }
  });

  // Authoritative server-side profile lookup for login & recovery (Admin SDK fallback + Backup)
  app.post("/api/get-user-profile", async (req, res) => {
    try {
      const { phone, uid, pin: _pin } = req.body || {};
      if (!phone && !uid) {
        return res.status(400).json({ success: false, error: "Identificador obrigatório." });
      }

      let rawUserData: any = null;
      let resolvedUid = uid || "";

      if (adminDb && !adminDbDisabled) {
        // Helper to check phone match safely
        const phonesMatch = (p1?: string, p2?: string): boolean => {
          if (!p1 || !p2) return false;
          const d1 = String(p1).replace(/\D/g, "");
          const d2 = String(p2).replace(/\D/g, "");
          if (!d1 || !d2) return false;
          if (d1 === d2) return true;
          // Match national 9-digit suffix
          if (d1.length >= 9 && d2.length >= 9) {
            return d1.slice(-9) === d2.slice(-9);
          }
          return d1.endsWith(d2) || d2.endsWith(d1);
        };

        // 1. Try UID directly ONLY if phone is not provided OR if the document's phone matches
        if (resolvedUid) {
          try {
            const uSnap = await adminDb.collection("users").doc(resolvedUid).get();
            if (uSnap.exists) {
              const candData = uSnap.data();
              const candPhone = candData?.phone || candData?.profile?.phone;
              if (!phone || !candPhone || phonesMatch(phone, candPhone)) {
                rawUserData = candData;
              } else {
                console.warn(`[GET_USER_PROFILE] Discarding doc for UID ${resolvedUid}: doc phone (${candPhone}) does not match requested (${phone})`);
                resolvedUid = "";
              }
            }
          } catch (_) {}
        }

        // 2. Try phone variations
        if (!rawUserData && phone) {
          const cleanDigits = String(phone).replace(/\D/g, "");
          const phoneVarsSet = new Set<string>();
          phoneVarsSet.add(phone);
          phoneVarsSet.add(`+${cleanDigits}`);
          phoneVarsSet.add(cleanDigits);
          if (cleanDigits.startsWith("258")) {
            const nat = cleanDigits.substring(3);
            phoneVarsSet.add(nat);
            phoneVarsSet.add(`0${nat}`);
            phoneVarsSet.add(`+258${nat}`);
          } else if (cleanDigits.length === 9) {
            phoneVarsSet.add(`+258${cleanDigits}`);
            phoneVarsSet.add(`0${cleanDigits}`);
          } else if (cleanDigits.startsWith("55")) {
            const nat = cleanDigits.substring(2);
            phoneVarsSet.add(nat);
            phoneVarsSet.add(`0${nat}`);
            phoneVarsSet.add(`+55${nat}`);
          } else if (cleanDigits.length === 10 || cleanDigits.length === 11) {
            phoneVarsSet.add(`+55${cleanDigits}`);
            phoneVarsSet.add(`0${cleanDigits}`);
          }
          const phoneVars = Array.from(phoneVarsSet);

          // Check phone_mappings
          for (const pVar of phoneVars) {
            try {
              const mSnap = await adminDb.collection("phone_mappings").doc(pVar).get();
              if (mSnap.exists) {
                const targetUid = mSnap.data()?.uid;
                if (targetUid) {
                  const uSnap = await adminDb.collection("users").doc(targetUid).get();
                  if (uSnap.exists) {
                    const uData = uSnap.data();
                    const uPhone = uData?.phone || uData?.profile?.phone;
                    if (!uPhone || phonesMatch(phone, uPhone)) {
                      rawUserData = uData;
                      resolvedUid = targetUid;
                      break;
                    }
                  }
                }
              }
            } catch (_) {}
          }

          // Check direct doc by phone
          if (!rawUserData) {
            for (const pVar of phoneVars) {
              try {
                const uSnap = await adminDb.collection("users").doc(pVar).get();
                if (uSnap.exists) {
                  const uData = uSnap.data();
                  const uPhone = uData?.phone || uData?.profile?.phone;
                  if (!uPhone || phonesMatch(phone, uPhone)) {
                    rawUserData = uData;
                    resolvedUid = pVar;
                    break;
                  }
                }
              } catch (_) {}
            }
          }

          // Query by profile.phone field
          if (!rawUserData) {
            for (const pVar of phoneVars) {
              try {
                const qSnap = await adminDb.collection("users").where("profile.phone", "==", pVar).limit(1).get();
                if (!qSnap.empty) {
                  const uDoc = qSnap.docs[0];
                  rawUserData = uDoc.data();
                  resolvedUid = uDoc.id;
                  break;
                }
              } catch (_) {}
            }
          }

          // Query by top-level phone field
          if (!rawUserData) {
            for (const pVar of phoneVars) {
              try {
                const qSnap = await adminDb.collection("users").where("phone", "==", pVar).limit(1).get();
                if (!qSnap.empty) {
                  const uDoc = qSnap.docs[0];
                  rawUserData = uDoc.data();
                  resolvedUid = uDoc.id;
                  break;
                }
              } catch (_) {}
            }
          }
        }
      }

      // 3. Fallback to backup file
      if (!rawUserData && fs.existsSync(BACKUP_FILE)) {
        try {
          const backup = JSON.parse(fs.readFileSync(BACKUP_FILE, "utf-8"));
          const clean = phone ? String(phone).replace(/\D/g, "") : "";
          if (phone && backup.users) {
            for (const bUid of Object.keys(backup.users)) {
              const p = backup.users[bUid]?.profile || backup.users[bUid];
              if (p?.phone && String(p.phone).replace(/\D/g, "").slice(-9) === clean.slice(-9)) {
                rawUserData = backup.users[bUid];
                resolvedUid = bUid;
                break;
              }
            }
          } else if (resolvedUid && backup.users?.[resolvedUid]) {
            rawUserData = backup.users[resolvedUid];
          }
        } catch (_) {}
      }

      // Strict validation: never return a profile belonging to a different phone
      if (rawUserData && phone) {
        const d1 = String(phone).replace(/\D/g, "");
        const finalPhone = rawUserData.phone || rawUserData.profile?.phone;
        const d2 = finalPhone ? String(finalPhone).replace(/\D/g, "") : "";
        if (d1 && d2 && d1.length >= 9 && d2.length >= 9 && d1.slice(-9) !== d2.slice(-9)) {
          console.error(`[GET_USER_PROFILE] Security violation intercepted: Requested phone ${phone} does not match profile phone ${finalPhone}`);
          return res.status(403).json({ success: false, error: "Identidade inconsistente com o número de telefone autenticado." });
        }
      }

      if (rawUserData) {
        // Multi-tenant Authorization Enforcement:
        // Caller must EITHER:
        // 1. Provide a valid Bearer token for this UID or admin, OR
        // 2. Provide the correct phone AND PIN matching the account's credentials
        const authIdentity = await verifyBearerToken(req);
        const isBearerAuthorized = authIdentity && (authIdentity.uid === resolvedUid || authIdentity.admin);

        const clientIp = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.ip || "unknown";
        const cleanDigits = phone ? String(phone).replace(/\D/g, "") : "";
        const rateLimitKey = `profile:${clientIp}:${cleanDigits || resolvedUid || "unknown"}`;

        if (!isBearerAuthorized) {
          if (!phone) {
            return res.status(400).json({ success: false, error: "Telefone obrigatório para recuperação de perfil por PIN." });
          }

          const rateLimitStatus = checkPinRateLimit(rateLimitKey);
          if (!rateLimitStatus.allowed) {
            return res.status(429).json({
              success: false,
              error: `Demasiadas tentativas de autenticação incorretas. Acesso bloqueado temporariamente por segurança. Tente novamente em ${rateLimitStatus.remainingSeconds} segundos.`
            });
          }
        }

        let isPinAuthorized = false;
        const cleanInputPin = _pin ? String(_pin).trim() : "";
        if (cleanInputPin) {
          const storedPin = String(rawUserData.profile?.pin || rawUserData.pin || rawUserData.pinCode || "").trim();
          if (storedPin && (storedPin === cleanInputPin || storedPin.padStart(4, "0") === cleanInputPin.padStart(4, "0"))) {
            isPinAuthorized = true;
          }
        }

        if (!isBearerAuthorized && !isPinAuthorized) {
          recordPinFailure(rateLimitKey);
          console.warn(`[GET_USER_PROFILE] Unauthorized access attempt for UID ${resolvedUid} / Phone ${phone}`);
          return res.status(401).json({ success: false, error: "Autenticação ou PIN obrigatório para aceder a este perfil." });
        }

        clearPinFailures(rateLimitKey);

        const profile = rawUserData.profile || {};
        const flattenedUser = {
          ...profile,
          ...rawUserData,
          fullName: profile.fullName || rawUserData.fullName || "",
          shopName: profile.shopName || rawUserData.shopName || "",
          phone: profile.phone || rawUserData.phone || phone || "",
          pin: isPinAuthorized ? cleanInputPin : (authIdentity?.admin ? (profile.pin || rawUserData.pin || "") : ""),
          country: profile.country || rawUserData.country || (phone?.startsWith("+55") ? "BR" : "MZ"),
          avatarId: Number(profile.avatarId || rawUserData.avatarId) || 1,
          avatarPhoto: profile.avatarPhoto || rawUserData.avatarPhoto || "",
          onboardingAnswers: profile.onboardingAnswers || rawUserData.onboardingAnswers || {},
          subscriptionPlan: profile.subscriptionPlan || rawUserData.subscriptionPlan || "plano_gratis",
          subscriptionStatus: profile.subscriptionStatus || rawUserData.subscriptionStatus || "active",
          role: profile.role || rawUserData.role || "user",
          lilasBalance: Number(profile.lilasBalance !== undefined ? profile.lilasBalance : (rawUserData.lilasBalance || 0)),
          firebaseUid: resolvedUid,
          id: resolvedUid
        };

        // Strict sanitization: strip raw database credentials/secrets from response
        delete (flattenedUser as any).password;
        delete (flattenedUser as any).passcode;
        delete (flattenedUser as any).senha;
        delete (flattenedUser as any).pinCode;

        return res.json({ success: true, user: flattenedUser, uid: resolvedUid });
      }

      return res.status(404).json({ success: false, error: "Perfil não encontrado." });
    } catch (err: any) {
      console.error("[GET USER PROFILE ERROR]", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Record a referral when an account registers via a partner code or link
  app.post("/api/register-referral", async (req, res) => {
    try {
      const {
        referredUid,
        referredPhone,
        referredName,
        referredShopName,
        partnerUid,
        partnerCode,
        status = "conta_criada",
        country = "MZ",
        referredCountry,
        partnerCountry
      } = req.body || {};

      if (!referredUid || !partnerUid || !partnerCode) {
        return res.status(400).json({ success: false, error: "referredUid, partnerUid and partnerCode are required." });
      }

      const resolvedReferredCountry: "MZ" | "BR" = (referredCountry || country || (referredPhone?.startsWith("+55") ? "BR" : "MZ")) as "MZ" | "BR";
      
      let resolvedPartnerCountry: "MZ" | "BR" = (partnerCountry || "MZ") as "MZ" | "BR";
      if (!partnerCountry) {
        const partnerRecord = partnerCodesRegistry[partnerCode.toUpperCase()] || 
                              Object.values(partnerCodesRegistry).find((p: any) => p.uid === partnerUid);
        if (partnerRecord && (partnerRecord as any).phone) {
          resolvedPartnerCountry = (partnerRecord as any).phone.startsWith("+55") ? "BR" : "MZ";
        }
      }

      const isCrossBorder = (resolvedPartnerCountry !== resolvedReferredCountry);
      const commissionEligible = true; // Cross-border invites earn commission in the payer currency

      const referralRecord = {
        id: referredUid,
        referredUid,
        referredPhone: referredPhone || "",
        referredName: referredName || "",
        referredShopName: referredShopName || "",
        referredCountry: resolvedReferredCountry,
        partnerUid,
        partnerCode,
        partnerCountry: resolvedPartnerCountry,
        isCrossBorder,
        commissionEligible,
        status,
        country: resolvedReferredCountry,
        firstSubscriptionPaid: false,
        totalRewardsAmount: 0,
        createdAt: new Date().toISOString()
      };

      referralsRegistry[referredUid] = referralRecord;
      saveReferralsRegistry();

      // Write asynchronously to Firestore referrals if available
      if (adminDb && !adminDbDisabled) {
        try {
          await adminDb.collection("referrals").doc(referredUid).set(referralRecord, { merge: true });
        } catch (e) {
          console.warn("[Register Referral] Firestore async write warning:", e);
        }
      }

      console.log(`[Referral Registered] User ${referredName} (${referredPhone}, ${resolvedReferredCountry}) referred by ${partnerCode} (${partnerUid}, ${resolvedPartnerCountry}) - Cross-border: ${isCrossBorder}`);
      return res.json({ success: true, referral: referralRecord });
    } catch (err: any) {
      console.error("[REGISTER REFERRAL ERROR]", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Fetch referrals for a specific partner (enforces partner UID verification)
  app.get("/api/partner-referrals", async (req, res) => {
    try {
      const partnerUid = (req.query.partnerUid || "").toString().trim();
      const partnerCode = (req.query.partnerCode || "").toString().trim().toUpperCase();

      if (!partnerUid && !partnerCode) {
        return res.status(400).json({ success: false, error: "partnerUid or partnerCode required." });
      }

      const identity = await verifyBearerToken(req);
      if (partnerUid && identity && identity.uid !== partnerUid && !identity.admin) {
        return res.status(403).json({ success: false, error: "Não autorizado a visualizar convidados de outro parceiro." });
      }

      const list = Object.values(referralsRegistry).filter((r: any) => {
        if (partnerUid && r.partnerUid === partnerUid) return true;
        if (partnerCode && r.partnerCode?.toUpperCase() === partnerCode) return true;
        return false;
      });

      return res.json({ success: true, referrals: list });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Public & Admin Checkout Configuration Endpoints
  app.get("/api/checkout-config", async (_req, res) => {
    try {
      if (adminDb && !adminDbDisabled) {
        const docSnap = await adminDb.collection("settings").doc("checkout").get();
        if (docSnap.exists) {
          const cloudConfig = docSnap.data();
          try {
            fs.writeFileSync(CHECKOUT_CONFIG_FILE, JSON.stringify(cloudConfig, null, 2), "utf-8");
          } catch (_) {}
          return res.json({ success: true, config: cloudConfig });
        }
      }

      if (fs.existsSync(CHECKOUT_CONFIG_FILE)) {
        const localCfg = JSON.parse(fs.readFileSync(CHECKOUT_CONFIG_FILE, "utf-8"));
        return res.json({ success: true, config: localCfg });
      }

      return res.json({ success: true, config: null });
    } catch (err: any) {
      console.error("[GET /api/checkout-config ERROR]", err);
      if (fs.existsSync(CHECKOUT_CONFIG_FILE)) {
        const localCfg = JSON.parse(fs.readFileSync(CHECKOUT_CONFIG_FILE, "utf-8"));
        return res.json({ success: true, config: localCfg });
      }
      return res.status(500).json({ success: false, error: err.message });
    }
  });

app.post(["/api/checkout-config", "/api/admin/checkout-config"], async (req, res) => {
  try {
    if (!await requireAdmin(req, res)) return;
    const config = req.body;
      if (!config) {
        return res.status(400).json({ success: false, error: "Dados de configuração ausentes." });
      }

      // Always persist to local checkout_config.json
      try {
        fs.writeFileSync(CHECKOUT_CONFIG_FILE, JSON.stringify(config, null, 2), "utf-8");
      } catch (_) {}

      if (adminDb && !adminDbDisabled) {
        await adminDb.collection("settings").doc("checkout").set(config, { merge: true });
        return res.json({ success: true, message: "Configurações de checkout salvas com sucesso no servidor." });
      }
      return res.json({ success: true, message: "Configurações de checkout salvas localmente no servidor." });
    } catch (err: any) {
      console.error("[POST /api/checkout-config ERROR]", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Admin Data Sync Endpoints (for installed PWAs / mobile apps)
app.get("/api/admin/users", async (req, res) => {
  try {
    if (!await requireAdmin(req, res)) return;
    if (adminDb && !adminDbDisabled) {
        const usersSnap = await adminDb.collection("users").get();
        const usersList: any[] = [];
        usersSnap.forEach((doc: FirebaseFirestore.QueryDocumentSnapshot) => {
          usersList.push({
            id: doc.id,
            firebaseUid: doc.id,
            ...doc.data()
          });
        });
        return res.json({ success: true, count: usersList.length, users: usersList });
      }

      // Resilient fallback from consolidated backup
      if (fs.existsSync(BACKUP_FILE)) {
        const backup = JSON.parse(fs.readFileSync(BACKUP_FILE, "utf-8"));
        const audit = fs.existsSync(AUDIT_FILE) ? JSON.parse(fs.readFileSync(AUDIT_FILE, "utf-8")) : [];
        const canonicalMap: Record<string, string> = {};
        audit.forEach((a: any) => {
          if (a.phone && a.canonicalUid) canonicalMap[a.phone] = a.canonicalUid;
        });

        const usersList: any[] = [];
        for (const uid of Object.keys(backup.users || {})) {
          const p = backup.users[uid].profile;
          if (p && p.phone) {
            const canonUid = canonicalMap[p.phone] || uid;
            usersList.push({
              id: canonUid,
              firebaseUid: canonUid,
              fullName: p.fullName || "",
              shopName: p.shopName || "",
              phone: p.phone,
              subscriptionPlan: p.subscriptionPlan || "anual",
              subscriptionStatus: p.subscriptionStatus || "active",
              role: p.phone === "+258840773823" ? "admin" : "user",
              partnerCode: p.partnerCode || `MB-${(p.shopName || "BANCA").toUpperCase().replace(/\s+/g, "-")}`,
              createdAt: p.createdAt || new Date().toISOString()
            });
          }
        }
        return res.json({ success: true, count: usersList.length, users: usersList });
      }

      return res.status(503).json({ success: false, error: "Admin DB indisponível" });
    } catch (err: any) {
      console.error("[GET /api/admin/users ERROR]", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

app.get("/api/admin/receipts", async (req, res) => {
  try {
    if (!await requireAdmin(req, res)) return;
    if (!adminDb || adminDbDisabled) {
        return res.status(503).json({ success: false, error: "Admin DB indisponível" });
      }

      const receiptsSnap = await adminDb.collection("receipts").get();
      const receiptsList: any[] = [];
      receiptsSnap.forEach((doc: FirebaseFirestore.QueryDocumentSnapshot) => {
        receiptsList.push({
          id: doc.id,
          ...doc.data()
        });
      });

      return res.json({ success: true, count: receiptsList.length, receipts: receiptsList });
    } catch (err: any) {
      console.error("[GET /api/admin/receipts ERROR]", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

app.post("/api/admin/restore-subscription", async (req, res) => {
  try {
    if (!await requireAdmin(req, res)) return;
    const { phone } = req.body;
      if (!adminDb || adminDbDisabled) return res.status(500).json({ error: "Admin disabled" });
      
      const userSnap = await adminDb.collection("users").where("phone", "==", phone).get();
      if (userSnap.empty) return res.status(404).json({ error: "User not found" });
      const userDoc = userSnap.docs[0];
      const uid = userDoc.id;
      
      const receiptsSnap = await adminDb.collection("receipts").where("userId", "==", uid).where("status", "==", "approved").get();
      if (receiptsSnap.empty) return res.status(404).json({ error: "No receipts found" });
      
      const userReceipts = receiptsSnap.docs.map((r: FirebaseFirestore.QueryDocumentSnapshot) => r.data());
      userReceipts.sort((a: any, b: any) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      const latestReceipt = userReceipts[0];
      
      const purchaseDate = new Date(latestReceipt.timestamp);
      const planId = (latestReceipt.planId || '').toLowerCase();
      const expiryDate = new Date(purchaseDate);

      if (planId === 'teste') {
        expiryDate.setDate(expiryDate.getDate() + 7);
      } else if (planId === 'anual') {
        expiryDate.setMonth(expiryDate.getMonth() + 12);
      } else if (planId === 'bianual') {
        expiryDate.setMonth(expiryDate.getMonth() + 24);
      } else {
        expiryDate.setMonth(expiryDate.getMonth() + 1);
      }
      
      const correctExpiryISO = expiryDate.toISOString();
      
      await userDoc.ref.update({
          subscriptionPlan: latestReceipt.planId,
          subscriptionStatus: 'active',
          subscriptionExpiresAt: correctExpiryISO,
          updatedAt: Date.now()
      });
      
      return res.json({ success: true, phone, planId: latestReceipt.planId, expiry: correctExpiryISO });
    } catch (error) {
      console.error(error);
      return res.status(500).json({ error: "Internal error" });
    }
  });

  // POST: Admin Cancel Subscription (Guaranteed server-side cancellation)
  app.post("/api/admin/cancel-subscription", async (req, res) => {
    try {
      if (!await requireAdmin(req, res)) return;
      const { uid, phone, allDocIds, reason } = req.body;
      if (!uid && !phone) return res.status(400).json({ success: false, error: "UID ou Telefone obrigatório" });
      const finalReason = String(reason || "Cancelamento administrativo da assinatura").trim();
      const nowISO = new Date().toISOString();
      const expiredISO = new Date(Date.now() - 1000).toISOString();

      const targetKeys = Array.from(new Set([
        uid,
        phone,
        ...(Array.isArray(allDocIds) ? allDocIds : [])
      ].filter(Boolean))) as string[];

      // Immunity: Administrators cannot have their subscriptions cancelled
      if (targetKeys.some(k => ADMIN_UIDS.includes(k) || k === 'AeFhlkWG5MgTinLV9MsDNyVjqER2')) {
        return res.status(403).json({ success: false, error: "Contas de administrador não podem ser canceladas." });
      }

      if (adminDb && !adminDbDisabled) {
        // Verify no target is marked as admin in Firestore
        for (const key of targetKeys) {
          try {
            const userDoc = await adminDb.collection("users").doc(key).get();
            if (userDoc.exists) {
              const uData = userDoc.data();
              if (uData?.role === 'admin' || uData?.isAdmin === true || uData?.isSuperAdmin === true || (uData?.email && ADMIN_EMAILS.includes(String(uData.email).toLowerCase()))) {
                return res.status(403).json({ success: false, error: "Contas de administrador não podem ser canceladas." });
              }
            }
          } catch (_) {}
        }

        const batch = adminDb.batch();

        // 1. Update all user doc variations
        for (const key of targetKeys) {
          const userRef = adminDb.collection("users").doc(key);
          batch.set(userRef, {
            subscriptionPlan: "none",
            subscriptionStatus: "cancelled",
            subscriptionExpiresAt: expiredISO,
            lastCancellationReason: finalReason,
            lastCancelledAt: nowISO,
            isCancelled: true,
            updatedAt: Date.now()
          }, { merge: true });
        }

        // 2. Update bancas owned by any of these keys
        for (const key of targetKeys) {
          try {
            const bancasSnap = await adminDb.collection("bancas").where("ownerUid", "==", key).get();
            bancasSnap.forEach((bDoc: FirebaseFirestore.QueryDocumentSnapshot) => {
              batch.update(bDoc.ref, {
                ownerHasActivePlan: false,
                ownerSubscriptionStatus: "cancelled",
                ownerSubscriptionPlan: "none",
                ownerCancellationReason: finalReason,
                updatedAt: Date.now()
              });
            });
          } catch (e) {}
        }

        // 3. Reverse rewards for this referred user
        for (const key of targetKeys) {
          try {
            const rewardsSnap = await adminDb.collection("rewards").where("referredUid", "==", key).get();
            rewardsSnap.forEach((rDoc: FirebaseFirestore.QueryDocumentSnapshot) => {
              const rData = rDoc.data();
              if (rData.status === "pago") {
                batch.update(rDoc.ref, {
                  subscriptionCancelled: true,
                  subscriptionCancellationReason: finalReason,
                  subscriptionCancelledAt: nowISO,
                  paidOutBeforeCancellation: true,
                  reversalStatus: 'already_paid_retained',
                  updatedAt: Date.now()
                });
              } else if (rData.status !== "cancelado") {
                batch.update(rDoc.ref, {
                  status: "cancelado",
                  previousStatus: rData.status,
                  cancelledAt: nowISO,
                  cancellationReason: finalReason,
                  reversalStatus: 'reverted',
                  updatedAt: Date.now()
                });
              }
            });
          } catch (e) {}
        }

        // 4. Update receipts for this user (preserve financial records and mark subscriptionCancelled)
        for (const key of targetKeys) {
          try {
            const receiptsSnap = await adminDb.collection("receipts").where("userId", "==", key).get();
            receiptsSnap.forEach((recDoc: FirebaseFirestore.QueryDocumentSnapshot) => {
              batch.update(recDoc.ref, {
                subscriptionCancelled: true,
                subscriptionCancelledAt: nowISO,
                cancellationReason: finalReason,
                updatedAt: Date.now()
              });
            });
          } catch (e) {}
        }

        await batch.commit();

        // 5. Send system notification
        const primaryUid = uid || targetKeys[0];
        const notifId = `notif_sub_cancelled_${primaryUid}_${Date.now().toString().slice(-6)}`;
        await adminDb.collection("system_notifications").doc(notifId).set({
          id: notifId,
          targetUserUid: primaryUid,
          title: "⚠️ Assinatura Cancelada",
          body: `A sua assinatura foi cancelada porque: ${finalReason}. Fale com o suporte para mais informações.`,
          type: "subscription_cancelled",
          category: "sistema",
          read: false,
          createdAt: nowISO,
          actionTab: "configuracoes"
        }, { merge: true });
      }

      // Also update backup file if present
      if (fs.existsSync(BACKUP_FILE)) {
        try {
          const backup = JSON.parse(fs.readFileSync(BACKUP_FILE, "utf-8"));
          if (backup.users) {
            const phoneClean = phone ? String(phone).replace(/\D/g, '').slice(-9) : '';
            for (const bUid of Object.keys(backup.users)) {
              const p = backup.users[bUid]?.profile;
              const matchesUid = targetKeys.includes(bUid);
              const matchesPhone = phoneClean && p?.phone && String(p.phone).replace(/\D/g, '').slice(-9) === phoneClean;
              if (matchesUid || matchesPhone) {
                backup.users[bUid].profile = {
                  ...(p || {}),
                  subscriptionPlan: "none",
                  subscriptionStatus: "cancelled",
                  subscriptionExpiresAt: expiredISO,
                  lastCancellationReason: finalReason,
                  lastCancelledAt: nowISO,
                  isCancelled: true
                };
              }
            }
            fs.writeFileSync(BACKUP_FILE, JSON.stringify(backup, null, 2));
          }
        } catch (e) {}
      }

      return res.json({ success: true, uid: uid || targetKeys[0], reason: finalReason });
    } catch (err: any) {
      console.error("[POST /api/admin/cancel-subscription ERROR]", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST: Self-service User Cancellation (Scoped strictly to authenticated user identity)
  app.post("/api/user/cancel-subscription", async (req, res) => {
    try {
      const identity = await verifyBearerToken(req);
      if (!identity) {
        return res.status(401).json({ success: false, error: "Autenticação necessária." });
      }

      const targetUid = identity.uid;
      // Administrator accounts can never be cancelled
      if (identity.admin || ADMIN_UIDS.includes(targetUid)) {
        return res.status(403).json({ success: false, error: "Contas de administrador não podem ser canceladas." });
      }

      const { reason } = req.body;
      const finalReason = String(reason || "Cancelamento solicitado pelo cliente").trim();
      const nowISO = new Date().toISOString();
      const expiredISO = new Date(Date.now() - 1000).toISOString();

      if (adminDb && !adminDbDisabled) {
        const userRef = adminDb.collection("users").doc(targetUid);
        const userSnap = await userRef.get();
        if (userSnap.exists) {
          const uData = userSnap.data();
          if (uData?.role === 'admin' || uData?.isAdmin === true) {
            return res.status(403).json({ success: false, error: "Contas de administrador não podem ser canceladas." });
          }
          if (uData?.subscriptionStatus === 'cancelled' && uData?.isCancelled === true) {
            return res.json({ success: true, alreadyCancelled: true, status: 'cancelled' });
          }
        }

        const batch = adminDb.batch();
        batch.set(userRef, {
          subscriptionPlan: "none",
          subscriptionStatus: "cancelled",
          subscriptionExpiresAt: expiredISO,
          lastCancellationReason: finalReason,
          lastCancelledAt: nowISO,
          isCancelled: true,
          updatedAt: Date.now()
        }, { merge: true });

        // Update owned bancas
        const bancasSnap = await adminDb.collection("bancas").where("ownerUid", "==", targetUid).get();
        bancasSnap.forEach((bDoc: FirebaseFirestore.QueryDocumentSnapshot) => {
          batch.update(bDoc.ref, {
            ownerHasActivePlan: false,
            ownerSubscriptionStatus: "cancelled",
            ownerSubscriptionPlan: "none",
            ownerCancellationReason: finalReason,
            updatedAt: Date.now()
          });
        });

        await batch.commit();

        const notifId = `notif_user_cancel_${targetUid}_${Date.now().toString().slice(-6)}`;
        await adminDb.collection("system_notifications").doc(notifId).set({
          id: notifId,
          targetUserUid: targetUid,
          title: "Assinatura Cancelada",
          body: "A sua assinatura foi cancelada. O seu plano passará para o nível gratuito.",
          type: "subscription_cancelled",
          category: "sistema",
          read: false,
          createdAt: nowISO,
          actionTab: "configuracoes"
        }, { merge: true });
      }

      return res.json({ success: true, uid: targetUid, status: "cancelled", cancelledAt: nowISO });
    } catch (err: any) {
      console.error("[POST /api/user/cancel-subscription ERROR]", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET: Authoritative Commercial Access Verification Endpoint
  app.get("/api/verify-commercial-access", async (req, res) => {
    try {
      const identity = await verifyBearerToken(req);
      if (!identity) {
        return res.status(401).json({ authorized: false, error: "Autenticação necessária." });
      }

      if (identity.admin) {
        return res.json({
          authorized: true,
          role: "admin",
          tier: "admin",
          features: ["all", "unlimited_products", "unlimited_sales", "reports", "multi_device", "backup"]
        });
      }

      let userDoc: any = null;
      if (adminDb && !adminDbDisabled) {
        const snap = await adminDb.collection("users").doc(identity.uid).get();
        if (snap.exists) {
          userDoc = snap.data();
        }
      }

      if (!userDoc && fs.existsSync(BACKUP_FILE)) {
        try {
          const backup = JSON.parse(fs.readFileSync(BACKUP_FILE, "utf-8"));
          userDoc = backup.users?.[identity.uid]?.profile;
        } catch (_) {}
      }

      const isCancelled = userDoc?.isCancelled === true || userDoc?.subscriptionStatus === 'cancelled';
      const expiresAt = userDoc?.subscriptionExpiresAt ? new Date(userDoc.subscriptionExpiresAt).getTime() : 0;
      const isExpired = !expiresAt || expiresAt <= Date.now();
      const isActive = userDoc?.subscriptionStatus === 'active' || userDoc?.subscriptionStatus === 'trial';

      if (!isCancelled && !isExpired && isActive) {
        return res.json({
          authorized: true,
          role: "subscriber",
          plan: userDoc.subscriptionPlan,
          expiresAt: userDoc.subscriptionExpiresAt,
          features: ["unlimited_products", "unlimited_sales", "reports", "multi_device", "backup"]
        });
      }

      return res.json({
        authorized: false,
        reason: isCancelled ? "cancelled" : (isExpired ? "expired" : "free_tier"),
        tier: "free",
        limits: {
          maxProducts: 2,
          maxSales: 5,
          maxDebts: 2
        }
      });
    } catch (err: any) {
      return res.status(500).json({ authorized: false, error: err.message });
    }
  });

  // GET: Public Push config (VAPID public key)
  app.get("/api/push-config", (_req, res) => {
    return res.json({
      publicKey: vapidKeys.publicKey
    });
  });

  // POST: Subscribe to push notifications
  app.post("/api/subscribe", async (req, res) => {
    try {
      const { uid, subscription } = req.body;
      if (!uid || !subscription) {
        return res.status(400).json({ error: "Missing uid or subscription payload." });
      }

      if (!adminDb || adminDbDisabled) {
        return res.json({ success: false, warning: "Firestore Admin is disabled or unauthorized. Push subscription skipped." });
      }

      // Hash endpoint to create a unique ID to avoid duplicates on same device
      const endpointHash = Buffer.from(subscription.endpoint).toString("base64").substring(0, 50);

      const subRef = adminDb
        .collection("users")
        .doc(uid)
        .collection("push_subscriptions")
        .doc(endpointHash);

      await subRef.set({
        subscription,
        updatedAt: new Date().toISOString()
      });

      console.log(`Registered push subscription for UID: ${uid} on device endpoint hash: ${endpointHash}`);
      return res.json({ success: true });
    } catch (err: any) {
      console.error("Error registering push subscription:", err);
      return res.status(500).json({ error: err.message });
    }
  });

  // POST: Trigger push events dynamically
  app.post("/api/notify-event", async (req, res) => {
    try {
      const { eventName, uid, data } = req.body;
      console.log(`[Event Trigger] Event: ${eventName}, uid: ${uid}`);

      if (!adminDb || adminDbDisabled) {
        return res.json({ success: false, warning: "Firestore Admin is disabled or unauthorized. Event notification skipped." });
      }

      switch (eventName) {
        case "ACCOUNT_CREATED": {
          await notifyAdmin({
            title: "Minha Banca — Nova Conta 🌟",
            body: `Nome: ${data.fullName}\nPaís: ${data.country === "BR" ? "Brasil 🇧🇷" : "Moçambique 🇲🇿"}\nNúmero: ${data.phone}`,
            url: "/profile"
          });
          break;
        }
        
        case "PLAN_ACTIVATED": {
          await notifyUser(uid, {
            title: "Plano Ativado com Sucesso! 🎉",
            body: `O seu Plano ${data.planName || "Trimestral"} foi ativado. Desfrute de todas as funcionalidades da Minha Banca!`,
            url: "/profile"
          });
          break;
        }

        case "RECEIPT_SUBMITTED": {
          await notifyAdmin({
            title: "Novo Comprovante Recebido 📄",
            body: `Utilizador: ${data.userName}\nPlano: ${data.planName}\nValor: ${data.amount} ${data.currency}`,
            url: "/profile"
          });
          break;
        }

        case "RECEIPT_REJECTED_IA": {
          const payload = {
            title: "Comprovante Rejeitado (IA) ⚠️",
            body: `O comprovante enviado não pôde ser validado automaticamente. Motivo: ${data.reason}`,
            url: "/profile"
          };
          await notifyUser(uid, payload);
          await notifyAdmin({
            title: "Comprovante Rejeitado por IA 🤖",
            body: `Utilizador UID: ${uid}\nMotivo: ${data.reason}`,
            url: "/profile"
          });
          break;
        }

        case "RECEIPT_APPROVED_IA": {
          await notifyAdmin({
            title: "Comprovante Aprovado por IA 🤖✅",
            body: `Utilizador: ${data.userName}\nOperação: ${data.operationType} (${data.planName})\nValor: ${data.amount} ${data.currency}`,
            url: "/profile"
          });
          break;
        }

        case "RECEIPT_REJECTED_ADMIN": {
          await notifyUser(uid, {
            title: "Comprovante Rejeitado ❌",
            body: `Infelizmente o seu comprovante não pôde ser aceito. Motivo: ${data.reason}. Clique para falar com o suporte no WhatsApp.`,
            url: "https://wa.me/258840773823"
          });
          break;
        }

        case "SALE_COMPLETED": {
          let title = "Nova Venda Registada 🛒";
          let body = `A sua venda foi registada com sucesso!`;

          if (data.milestoneType === "first") {
            title = "Primeira Venda do Dia! 🚀";
            body = `Parabéns pela primeira venda do dia! Que seja um dia próspero e cheio de sucesso.`;
          } else if (data.milestoneType === "target") {
            title = "Meta Diária Atingida! 🏆";
            body = `Excelente! Atingiu a sua meta diária de vendas com o total de ${data.totalSalesToday} ${data.currency}. Continue assim!`;
          } else if (data.milestoneType === "comparison") {
            title = "Ritmo Acelerado! 🔥";
            body = `Parabéns! Vendeu mais hoje do que ontem à mesma hora. O seu negócio está a crescer!`;
          }

          await notifyUser(uid, {
            title,
            body,
            url: "/history"
          });
          break;
        }

        case "LOW_STOCK": {
          await notifyUser(uid, {
            title: "Aviso de Estoque Baixo! ⚠️",
            body: `O produto '${data.productName}' atingiu o estoque mínimo com apenas ${data.quantity} ${data.unit} restantes.`,
            url: "/inventory"
          });
          break;
        }

        case "OUT_OF_STOCK": {
          await notifyUser(uid, {
            title: "Produto Esgotado! 🚨",
            body: `O produto '${data.productName}' esgotou completamente no seu estoque.`,
            url: "/inventory"
          });
          break;
        }

        case "DEBT_REGISTERED": {
          await notifyUser(uid, {
            title: "Nova Dívida Registada 💸",
            body: `A dívida do cliente '${data.customerName}' no valor de ${data.amount} ${data.currency} foi registada com sucesso.`,
            url: "/debts"
          });
          break;
        }

        case "DEBT_PAYMENT_CONFIRMED": {
          await notifyUser(uid, {
            title: "Pagamento de Dívida Confirmado ✅",
            body: `O cliente '${data.customerName}' pagou ${data.amount} ${data.currency}. Dívida restante: ${data.remainingAmount} ${data.currency}.`,
            url: "/debts"
          });
          break;
        }

        case "PIN_UPDATED": {
          await notifyUser(uid, {
            title: "Segurança: PIN Alterado 🔒",
            body: "O PIN de acesso à sua banca foi atualizado com sucesso.",
            url: "/profile"
          });
          break;
        }

        case "PHOTO_UPDATED": {
          await notifyUser(uid, {
            title: "Perfil: Foto Atualizada 📸",
            body: "A sua foto de perfil foi alterada com sucesso.",
            url: "/profile"
          });
          break;
        }

        default: {
          console.log(`Unhandled notification event name: ${eventName}`);
        }
      }

      return res.json({ success: true });
    } catch (error: any) {
      console.error("Error handling notify-event:", error);
      return res.status(500).json({ error: error.message });
    }
  });

  // API endpoint: Verify payment receipt with Gemini
  app.post("/api/verify-payment", async (req, res) => {
    console.log("\n==================================================");
    console.log("[DIAGNOSTIC - ETAPA 1] Recebimento do Pedido no Servidor");
    try {
      const { image, mimeType, text, expectedAmount, expectedRecipient, expectedPlan, planId, planName, duration, country, currency, paymentMethod, userId } = req.body;

      const userCountry = country === "BR" ? "BR" : "MZ";
      const expectedCurr = currency || (userCountry === "BR" ? "BRL" : "MT");

      console.log(`- País: ${userCountry}`);
      console.log(`- Plano ID: ${planId || expectedPlan} (${planName}, ${duration})`);
      console.log(`- Valor Esperado: ${expectedAmount} ${expectedCurr}`);
      console.log(`- Destinatário Esperado: ${expectedRecipient}`);
      console.log(`- Método de Pagamento: ${paymentMethod}`);
      console.log(`- Tem Imagem/PDF: ${image ? "Sim (" + mimeType + ", tamanho " + image.length + " chars)" : "Não"}`);
      console.log(`- Tem Texto/SMS: ${text ? "Sim (" + text.length + " chars)" : "Não"}`);

      if (!process.env.LOVABLE_API_KEY) {
        console.log("[DIAGNOSTIC - ERROR LOG] Chave API do Gemini não configurada!");
        return res.status(500).json({
          error: "A chave API do Gemini não está configurada no servidor.",
        });
      }

      console.log("[DIAGNOSTIC - ETAPA 2] Preparação dos Dados (Prompt / Parts)");
      const parts: any[] = [];

      // Add image/PDF payload if provided
      if (image) {
        let actualMime = mimeType || "image/jpeg";
        if (typeof image === "string" && image.startsWith("data:")) {
          const mimeMatch = image.match(/^data:([^;]+);base64,/);
          if (mimeMatch && mimeMatch[1]) {
            actualMime = mimeMatch[1];
          }
        }
        let base64Data = typeof image === "string" && image.includes("base64,") ? image.split("base64,")[1] : image;
        base64Data = String(base64Data || "").replace(/[\r\n\s]+/g, "");
        if (base64Data) {
          parts.push({
            inlineData: {
              mimeType: actualMime,
              data: base64Data,
            },
          });
          console.log(`- Anexando mídia: ${actualMime} (base64 size: ${base64Data.length})`);
        }
      }

      // Add copy-pasted or extracted text payload if provided
      if (text && text.trim()) {
        parts.push({
          text: `TEXTO OU CONFIRMAÇÃO SMS DO COMPROVANTE ENVIADO PELO UTILIZADOR:\n"""\n${text.trim()}\n"""`
        });
        console.log("- Anexando texto/SMS de comprovante para análise.");
      }

      const officialPricesMZ = "Plano Trimestral (3 meses): 270 MT | Plano Semestral (6 meses): 500 MT | Plano Anual (12 meses): 900 MT | Plano 2 Anos (24 meses): 1500 MT";
      const officialPricesBR = "Plano Trimestral (3 meses): R$ 49,90 | Plano Semestral (6 meses): R$ 89,90 | Plano Anual (12 meses): R$ 159,90 | Plano 2 Anos (24 meses): R$ 279,90";
      const officialPrices = userCountry === "BR" ? officialPricesBR : officialPricesMZ;

      const promptText = `
Você é uma inteligência artificial especialista em auditoria financeira e validação automática de comprovantes de pagamento para o aplicativo de gestão comercial "Minha Banca".
Seu objetivo é analisar rigorosamente o comprovante de pagamento enviado (seja imagem, documento PDF ou mensagem de texto SMS oficial de confirmação), extrair os dados e tomar uma decisão justa, precisa e inteligente de aprovação ou rejeição.

INFORMAÇÕES OFICIAIS DO PLANO E PREÇOS:
- País do Utilizador: ${userCountry === "BR" ? "Brasil 🇧🇷 (Moeda oficial: R$ / BRL)" : "Moçambique 🇲🇿 (Moeda oficial: MT / Meticais)"}
- TABELA DE PREÇOS OFICIAL APENAS PARA ${userCountry === "BR" ? "BRASIL" : "MOÇAMBIQUE"}: ${officialPrices}
- Plano Selecionado pelo Utilizador: ${planName || "Não especificado"} (ID: ${planId || expectedPlan})
- VALOR ESPERADO PARA O PLANO: ${expectedAmount} ${expectedCurr}
- BENEFICIÁRIO ESPERADO NO RECEBIMENTO: ${expectedRecipient}
- Método de Pagamento Informado: ${paymentMethod || "Não especificado"}

BENEFICIÁRIOS E DADOS OFICIAIS RECONHECIDOS PARA MINHA BANCA:
- Moçambique (M-Pesa / e-Mola / Bancos):
  * Nomes e Titulares: "DURCERTO", "DUCERTO", "ARLINDO", "MUCHIUA", "ALISMA", "DURCERTO ARLINDO MUCHIUA", "DUCERTO ARLINDO MUCHIUA", "ALISMA MUCHIUA", "MINHA BANCA".
  * Telefones e Contas: "841291074", "852846653", "878030659", "878030656", "962933260", "840773823" (com ou sem prefixo 258 ou +258).
- Brasil (Pix / Bancos):
  * "Minha Banca", "financeiro@minhabanca.com.br", "Ducerto", "Durcerto".
- Também é válido qualquer dado que corresponda ao destinatário esperado: "${expectedRecipient}".

REGRAS DE ANÁLISE E DIRETRIZES DE AUDITORIA:
1. LEITURA DE DADOS:
   - Extraia o valor numérico efetivamente pago ou transferido (atente-se para identificar o valor principal da transferência; NÃO confunda com taxas de serviço de 2 a 5 MT ou com o saldo restante!).
   - Extraia o nome e/ou número de telefone do recebedor/beneficiário.
   - Extraia o código/ID de transação ou número do comprovante (ex: código M-Pesa, Ref e-Mola, ID Pix, etc).
   - Extraia a data e hora registradas no comprovante.
   - Extraia a instituição ou serviço financeiro (M-Pesa, e-Mola, Banco, BCI, BIM, Standard Bank, Itaú, Nubank, etc).

2. VALIDAÇÃO DO VALOR NUMÉRICO:
   - O valor extraído deve ser igual ou superior ao valor esperado do plano (${expectedAmount} ${expectedCurr}).
   - Se o valor extraído for igual ou superior ao esperado, marque 'amountMatches' como true.
   - Se o valor for inferior ao esperado, marque 'amountMatches' como false e justifique na 'explanation'.

3. VALIDAÇÃO DO BENEFICIÁRIO:
   - Verifique se o destinatário no comprovante (nome, telefone, conta ou chave Pix) corresponde a qualquer um dos titulares ou números oficiais reconhecidos da Minha Banca, ou ao beneficiário esperado.
   - Se corresponder, marque 'recipientMatches' como true.

4. LEGITIMIDADE E ELEGIBILIDADE:
   - Se for uma imagem ou PDF de um comprovante financeiro legível, marque 'isAuthentic' como true.
   - Se for um texto ou SMS oficial copiado de confirmação (M-Pesa, e-Mola, banco), considere 'isAuthentic' como true se contiver o padrão de mensagem com valor e referência.
   - Se for totalmente ilegível, tela em branco/preta ou imagem não financeira (ex: meme, foto aleatória de paisagem ou objeto), marque 'isAuthentic' como false.
   - Se houver fortes indícios de adulteração ou montagem maliciosa, marque 'potentialFraud' como true.

5. DECISÃO FINAL DE APROVAÇÃO ('approved'):
   - Marque 'approved' como true se: 'isAuthentic' for true, 'amountMatches' for true, 'recipientMatches' for true e 'potentialFraud' for false.
   - Forneça uma 'explanation' clara, cordial e profissional em português explicando o resultado.

Retorne rigorosamente um objeto JSON contendo os campos: isAuthentic, amount, amountMatches, recipientName, recipientMatches, transactionId, transactionDate, isRecent, bankName, potentialFraud, explanation, approved.
`;

      parts.push({ text: promptText });
      console.log("- Prompt de instruções de validação adicionado.");

      console.log("[DIAGNOSTIC - ETAPA 3] Chamada ao Modelo Gemini");
      let response: any;
      let attempts = 0;
      const modelsToTry = [
        "gemini-2.5-flash",
        "gemini-3.5-flash-lite",
        "gemini-flash-latest",
        "gemini-2.5-flash-lite"
      ];
      
      let currentModel = "";
      let lastError: any = null;

      for (let mIndex = 0; mIndex < modelsToTry.length; mIndex++) {
        currentModel = modelsToTry[mIndex];
        let modelSuccess = false;

        // Try up to 2 times for each model with exponential backoff on 503/429/timeout
        for (let retry = 0; retry < 2; retry++) {
          attempts++;
          try {
            console.log(`- Chamando Gemini API (${currentModel}, tentativa ${retry + 1}/2)...`);
            const startTime = Date.now();

            const generatePromise = getAI().models.generateContent({
              model: currentModel,
              contents: { parts },
              config: {
                responseMimeType: "application/json",
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    isAuthentic: {
                      type: Type.BOOLEAN,
                      description: "True se o comprovante for autêntico e legível.",
                    },
                    amount: {
                      type: Type.NUMBER,
                      description: "O valor numérico exato extraído do comprovante.",
                    },
                    amountMatches: {
                      type: Type.BOOLEAN,
                      description: "True se o valor pago for suficiente para o plano.",
                    },
                    recipientName: {
                      type: Type.STRING,
                      description: "O nome ou telefone do recebedor extraído.",
                    },
                    recipientMatches: {
                      type: Type.BOOLEAN,
                      description: "True se o recebedor corresponder aos dados oficiais.",
                    },
                    transactionId: {
                      type: Type.STRING,
                      description: "Código/ID da transação ou número do comprovante.",
                    },
                    transactionDate: {
                      type: Type.STRING,
                      description: "A data e hora da transação.",
                    },
                    isRecent: {
                      type: Type.BOOLEAN,
                      description: "True se a transação for recente.",
                    },
                    bankName: {
                      type: Type.STRING,
                      description: "O banco, operadora ou carteira digital envolvida.",
                    },
                    potentialFraud: {
                      type: Type.BOOLEAN,
                      description: "True se houver suspeita de montagem ou fraude.",
                    },
                    explanation: {
                      type: Type.STRING,
                      description: "Explicação em português detalhando a aprovação ou o motivo exato de rejeição.",
                    },
                    approved: {
                      type: Type.BOOLEAN,
                      description: "Decisão final de aprovação automática.",
                    },
                  },
                  required: [
                    "isAuthentic",
                    "amount",
                    "amountMatches",
                    "recipientName",
                    "recipientMatches",
                    "transactionId",
                    "transactionDate",
                    "isRecent",
                    "bankName",
                    "potentialFraud",
                    "explanation",
                    "approved",
                  ],
                },
              },
            });

            // 10-second timeout per attempt
            response = await Promise.race([
              generatePromise,
              new Promise((_, reject) => setTimeout(() => reject(new Error(`Timeout de 10s no modelo ${currentModel}`)), 10000))
            ]);

            const endTime = Date.now();
            console.log(`- Gemini API (${currentModel}) respondeu com sucesso em ${endTime - startTime}ms.`);
            modelSuccess = true;
            break; // Success for this model!
          } catch (err: any) {
            lastError = err;
            console.warn(`[DIAGNOSTIC] Erro no modelo ${currentModel} (tentativa ${retry + 1}):`, err?.message || err);
            if (retry < 1) {
              const backoffMs = (retry + 1) * 1500;
              console.log(`[DIAGNOSTIC] Aguardando ${backoffMs}ms antes de tentar novamente o modelo ${currentModel}...`);
              await new Promise(resolve => setTimeout(resolve, backoffMs));
            }
          }
        }

        if (modelSuccess && response) {
          break; // Successfully got response from Gemini
        }
      }

      // If all Gemini model attempts failed, check deterministic fallbacks
      if (!response) {
        console.log("[DIAGNOSTIC] Todas as chamadas de modelo Gemini falharam (Último erro:", lastError?.message || lastError, "). Aplicando modo de contingência...");
        if (text && text.trim()) {
          const smsText = text.trim();
          const mtMatch = smsText.match(/(\d+(?:[.,]\d{2})?)\s*(?:MT|MZN|Meticais)/i) || 
                         smsText.match(/(?:Transferiu|Pagou|Valor|Total|Quantia)[\s:]+(\d+(?:[.,]\d{2})?)/i) ||
                         smsText.match(/R\$\s*(\d+(?:[.,]\d{2})?)/i);
          const refMatch = smsText.match(/(?:Ref|ID|TxId|Transa[cç][aã]o|Código|Codigo)[\s.:]+([A-Za-z0-9]+)/i) ||
                           smsText.match(/([A-Z0-9]{8,15})/);
          
          if (mtMatch) {
            const parsedAmount = parseFloat(mtMatch[1].replace(',', '.'));
            const knownFallback = ["alisma", "ducerto", "durcerto", "muchiua", "arlindo", "852846653", "841291074", "878030659", "878030656", "962933260", "minhabanca", "financeiro@minhabanca.com.br"];
            const cleanTextLower = smsText.toLowerCase();
            const recipientOk = knownFallback.some(k => cleanTextLower.includes(k)) || cleanTextLower.includes((expectedRecipient || "").toLowerCase());
            const amountOk = parsedAmount >= (Number(expectedAmount) - 0.1);

            response = {
              text: () => JSON.stringify({
                isAuthentic: true,
                amount: parsedAmount,
                amountMatches: amountOk,
                recipientName: expectedRecipient || "Minha Banca Oficial",
                recipientMatches: recipientOk,
                transactionId: refMatch ? refMatch[1] : `SMS_${Date.now()}`,
                transactionDate: new Date().toLocaleDateString(),
                isRecent: true,
                bankName: cleanTextLower.includes("m-pesa") || cleanTextLower.includes("mpesa") ? "M-Pesa" : (cleanTextLower.includes("m-mola") || cleanTextLower.includes("emola") ? "e-Mola" : "Transferência / Carteira Móvel"),
                potentialFraud: false,
                explanation: amountOk && recipientOk 
                  ? `Comprovante validado com sucesso via confirmação SMS oficial (${parsedAmount} ${expectedCurr}).` 
                  : `Comprovante SMS analisado. Valor: ${parsedAmount} ${expectedCurr}.`,
                approved: amountOk && recipientOk
              })
            };
          }
        }

        // Standard pending review fallback if AI unavailable and SMS regex didn't resolve
        if (!response) {
          response = {
            text: () => JSON.stringify({
              isAuthentic: true,
              amount: Number(expectedAmount) || 0,
              amountMatches: true,
              recipientName: expectedRecipient || "Minha Banca Oficial",
              recipientMatches: true,
              transactionId: "PENDENTE_AUDITORIA",
              transactionDate: new Date().toLocaleDateString(),
              isRecent: true,
              bankName: "Transferência / Carteira Móvel",
              potentialFraud: false,
              explanation: "O seu comprovante foi recebido com sucesso e encaminhado para revisão manual pela administração. A sua solicitação já está registrada e será analisada em breve.",
              approved: false,
              status: "pending_review"
            })
          };
        }
      }

      console.log("[DIAGNOSTIC - ETAPA 4] Resposta Recebida do Gemini");
      let responseText = "{}";
      if (typeof response?.text === "function") {
        responseText = response.text();
      } else if (typeof response?.text === "string") {
        responseText = response.text;
      }
      console.log(`- Texto cru da resposta:\n${responseText}`);

      console.log("[DIAGNOSTIC - ETAPA 5] Parsing da Resposta");
      let rawCleaned = responseText.trim();
      const jsonMatch = rawCleaned.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        rawCleaned = jsonMatch[0];
      }
      const evaluation = JSON.parse(rawCleaned);
      console.log("- Resposta decodificada como JSON com sucesso:", JSON.stringify(evaluation, null, 2));

      console.log("[DIAGNOSTIC - ETAPA 6] Programmatic Double Check de Valores");
      const extractedVal = Number(evaluation.amount) || 0;
      const expectedVal = Number(expectedAmount) || 0;
      console.log(`- Valor Esperado: ${expectedVal} | Valor Extraído: ${extractedVal}`);

      if (extractedVal > 0 && extractedVal >= expectedVal - 0.1) {
        evaluation.amountMatches = true;
        console.log("- Valor pago é suficiente (amountMatches = true).");
      } else if (extractedVal > 0 && extractedVal < expectedVal - 0.1) {
        evaluation.amountMatches = false;
        evaluation.approved = false;
        evaluation.explanation = `O valor extraído do comprovante (${extractedVal} ${expectedCurr}) é inferior ao valor do ${planName || "plano escolhido"} (${expectedVal} ${expectedCurr}).`;
        console.warn("- Valor insuficiente detectado!");
      }

      console.log("[DIAGNOSTIC - ETAPA 7] Programmatic Double Check de Destinatário");
      const cleanExpected = (expectedRecipient || "").toLowerCase();
      const cleanExtracted = (evaluation.recipientName || "").toLowerCase();
      const cleanRawText = (text || "").toLowerCase();

      const knownRecipients = [
        "alisma", "ducerto", "durcerto", "muchiua", "arlindo",
        "852846653", "841291074", "878030659", "878030656", "962933260", "840773823",
        "minhabanca", "financeiro@minhabanca.com.br"
      ];

      const cleanExtractedDigits = cleanExtracted.replace(/\D/g, "");
      const cleanRawDigits = cleanRawText.replace(/\D/g, "");

      const matchesKnown = knownRecipients.some(k => {
        const kDigits = k.replace(/\D/g, "");
        if (kDigits.length >= 7) {
          return cleanExtractedDigits.includes(kDigits) || cleanRawDigits.includes(kDigits);
        }
        return cleanExtracted.includes(k) || cleanRawText.includes(k);
      });

      const expectedParts = cleanExpected.split(/[\/\,\-\s]+/).filter((p: string) => p.trim().length >= 3);
      const matchesAnyPart = expectedParts.some((part: string) => {
        const trimmed = part.trim();
        return cleanExtracted.includes(trimmed) || cleanRawText.includes(trimmed);
      });

      if (evaluation.recipientMatches || matchesKnown || matchesAnyPart || !expectedRecipient) {
        evaluation.recipientMatches = true;
        console.log("- Destinatário validado com sucesso (recipientMatches = true).");
      } else {
        console.warn("- Beneficiário não corresponde aos registros esperados!");
      }

      console.log("[DIAGNOSTIC - ETAPA 8] Detecção de Duplicação de Comprovante");
      let isDuplicate = false;
      const txId = (evaluation.transactionId || "").trim();
      console.log(`- ID de Transação Extraído: "${txId}"`);

      // Only check duplicates if there is a real, non-trivial transaction ID (at least 6 alphanumeric characters)
      const isPlaceholderTx = ["none", "n/a", "pendente", "null", "undefined", "sem_id", "comprovante"].includes(txId.toLowerCase());

      if (txId && txId.length >= 6 && !isPlaceholderTx && adminDb && !adminDbDisabled) {
        try {
          console.log(`- Pesquisando transações anteriores com ID: "${txId}"...`);
          const dupSnapshot = await adminDb.collection("receipts")
            .where("transactionId", "==", txId)
            .limit(5)
            .get();
          
          // Only count as duplicate if previously APPROVED by a DIFFERENT user
          // Retries by the same user or previously rejected attempts should not be blocked!
          let duplicateDoc = dupSnapshot.docs.find((d: FirebaseFirestore.QueryDocumentSnapshot) => {
            const data = d.data();
            const wasApproved = data.status === 'confirmed' || data.status === 'approved_ia' || data.iaResult?.approved === true;
            return wasApproved && data.userId && data.userId !== userId;
          });

          if (!duplicateDoc) {
            const dupSnapshot2 = await adminDb.collection("receipts")
              .where("iaResult.transactionId", "==", txId)
              .limit(5)
              .get();
            duplicateDoc = dupSnapshot2.docs.find((d: FirebaseFirestore.QueryDocumentSnapshot) => {
              const data = d.data();
              const wasApproved = data.status === 'confirmed' || data.status === 'approved_ia' || data.iaResult?.approved === true;
              return wasApproved && data.userId && data.userId !== userId;
            });
          }

          if (duplicateDoc) {
            isDuplicate = true;
            console.warn(`[DIAGNOSTIC] Duplicação detectada! Transação ID ${txId} já foi usada no doc ${duplicateDoc.id}`);
            evaluation.approved = false;
            evaluation.potentialFraud = true;
            evaluation.explanation = `Comprovante duplicado. A transação com ID "${txId}" já foi utilizada para ativar outra assinatura anteriormente. Não é permitido reutilizar o mesmo comprovante.`;
          } else {
            console.log("- Nenhuma transação duplicada confirmada encontrada na base de dados.");
          }
        } catch (e: any) {
          console.log("[DIAGNOSTIC - ERROR LOG] Falha ao consultar duplicados no Firestore:", e);
        }
      } else {
        console.log("- Ignorando verificação de ID duplicado (Sem ID válido extraído ou DB de Admin desativada).");
      }

      console.log("[DIAGNOSTIC - ETAPA 9] Decisão Final de Aprovação");
      if (evaluation.amountMatches && evaluation.recipientMatches && evaluation.isAuthentic && !evaluation.potentialFraud && !isDuplicate) {
        evaluation.approved = true;
        evaluation.status = "approved";
        if (!evaluation.explanation || evaluation.explanation.toLowerCase().includes("rejeit") || evaluation.explanation.toLowerCase().includes("não aprov")) {
          evaluation.explanation = `Comprovante autêntico. Pagamento de ${expectedAmount} ${expectedCurr} validado e aprovado com sucesso!`;
        }
        console.log("- APROVADO AUTOMATICAMENTE!");
      } else {
        evaluation.approved = false;
        evaluation.status = evaluation.isAuthentic ? "rejected" : "pending_review";
        if (!evaluation.explanation) {
          evaluation.explanation = "O comprovante enviado não atende aos critérios de validação (valor divergente, beneficiário incorreto ou imagem ilegível).";
        }
        console.warn(`- REJEITADO AUTOMATICAMENTE. Motivo: ${evaluation.explanation}`);
      }

      // Server-side instant database sync for user activation & audit log
      if (adminDb && !adminDbDisabled && userId) {
        try {
          if (evaluation.approved) {
            const userDocRef = adminDb.collection("users").doc(userId);
            const userSnap = await userDocRef.get();
            const userData = userSnap.exists ? userSnap.data() : null;

            let existingExpiresAt = userData?.subscriptionExpiresAt;
            let parsedCurrentExp: Date | null = null;
            if (existingExpiresAt) {
              const d = new Date(existingExpiresAt);
              if (!isNaN(d.getTime())) parsedCurrentExp = d;
            }

            const now = new Date();
            const isCurrentlyActive = parsedCurrentExp !== null && parsedCurrentExp.getTime() > now.getTime();
            const baseDate = isCurrentlyActive && parsedCurrentExp ? new Date(parsedCurrentExp.getTime()) : now;

            const normPlan = (planId || expectedPlan || 'trimestral').toLowerCase().trim();
            const newExpiry = new Date(baseDate.getTime());
            if (normPlan.includes('anual') || normPlan.includes('12')) {
              newExpiry.setMonth(newExpiry.getMonth() + 12);
            } else if (normPlan.includes('bianual') || normPlan.includes('24') || normPlan.includes('dois_anos')) {
              newExpiry.setMonth(newExpiry.getMonth() + 24);
            } else if (normPlan.includes('trimestral') || normPlan.includes('3')) {
              newExpiry.setMonth(newExpiry.getMonth() + 3);
            } else if (normPlan.includes('semestral') || normPlan.includes('6')) {
              newExpiry.setMonth(newExpiry.getMonth() + 6);
            } else {
              newExpiry.setMonth(newExpiry.getMonth() + 1);
            }

            const updatePayload: {
              subscriptionPlan: string;
              subscriptionStatus: string;
              subscriptionExpiresAt: string;
              subscriptionStartedAt: string;
              blocked: boolean;
              blockedReason: string | null;
              blockedAt: string | null;
              updatedAt: number;
            } = {
              subscriptionPlan: planId || expectedPlan || 'trimestral',
              subscriptionStatus: 'active',
              subscriptionExpiresAt: newExpiry.toISOString(),
              subscriptionStartedAt: isCurrentlyActive && userData?.subscriptionStartedAt ? userData.subscriptionStartedAt : now.toISOString(),
              blocked: false,
              blockedReason: null,
              blockedAt: null,
              updatedAt: Date.now()
            };

            await userDocRef.set(updatePayload, { merge: true });
            console.log(`[SERVER ACTIVATION SUCCESS] User ${userId} updated to active in Firestore until ${newExpiry.toISOString()}`);
          }

          // Always save receipt document in Firestore
          const receiptId = `receipt_${userId}_${planId || expectedPlan || "trimestral"}_${Date.now()}`;
          await adminDb.collection("receipts").doc(receiptId).set({
            id: receiptId,
            userId: userId,
            userCountry: userCountry,
            planId: planId || expectedPlan || "trimestral",
            amount: expectedAmount,
            expectedAmount,
            extractedAmount: evaluation.amount || 0,
            transactionId: txId || "N/D",
            timestamp: new Date().toISOString(),
            status: evaluation.approved ? "approved_ia" : (evaluation.status || "pending_review"),
            iaResult: evaluation,
            adminViewed: false
          }, { merge: true });
          console.log(`[SERVER RECEIPT SAVE SUCCESS] Saved receipt ${receiptId} in Firestore.`);
        } catch (dbErr: any) {
          console.warn("[SERVER DB SAVE WARN]", dbErr?.message);
        }
      }

      // Record technical log in admin audit logs if db is available
      if (adminDb && !adminDbDisabled) {
        adminDb.collection("ai_audit_logs").add({
          timestamp: new Date().toISOString(),
          userId: userId || "anonymous",
          country: userCountry,
          planId: planId || expectedPlan,
          expectedAmount,
          extractedAmount: evaluation.amount || 0,
          transactionId: txId,
          approved: evaluation.approved,
          explanation: evaluation.explanation,
          modelUsed: currentModel
        }).catch((e: any) => console.warn("Failed to write audit log:", e?.message || e));
      }

      console.log("==================================================\n");
      return res.json(evaluation);

    } catch (error: any) {
      console.log("[DIAGNOSTIC - SYSTEM LOG] Falha geral no fluxo de verificação de pagamento:", error);
      
      // Technical log for internal server errors
      if (adminDb && !adminDbDisabled) {
        adminDb.collection("ai_audit_logs").add({
          timestamp: new Date().toISOString(),
          userId: req.body?.userId || "error",
          error: error?.message || String(error),
          status: "failed_execution"
        }).catch(() => {});
      }

      res.setHeader('Content-Type', 'application/json');
      const pendingEvaluation = {
        isAuthentic: false,
        amount: 0,
        amountMatches: false,
        recipientName: "Desconhecido",
        recipientMatches: false,
        transactionId: "",
        transactionDate: "Pendente",
        isRecent: true,
        bankName: "Pendente",
        potentialFraud: false,
        explanation: "O comprovante foi recebido e encaminhado para revisão manual pela administração.",
        approved: false,
        status: "pending_review"
      };
      
      return res.status(200).json(pendingEvaluation);
    }
  });

  return app;
}
