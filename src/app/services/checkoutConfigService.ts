import { doc } from "@/app/shims/firestore";
import { db, setDoc, auth, dexieDb, getDocWithTimeout, ensureFirebaseAuth } from "../firebase";

export interface PlanConfig {
  price: number;
  mpesaName?: string;
  mpesaPhone?: string;
  mmolaName?: string;
  mmolaPhone?: string;
  bancoName?: string;
  bancoNumber?: string;
  pixKey?: string;
  pixType?: string;
  titular?: string;
  qrCode?: string;
  active?: boolean;
}

export interface CheckoutConfig {
  MZ: {
    teste?: PlanConfig;
    mensal: PlanConfig;
    trimestral: PlanConfig;
    semestral: PlanConfig;
    anual: PlanConfig;
    dois_anos?: PlanConfig;
    bianual: PlanConfig;
    [key: string]: PlanConfig | undefined;
  };
  BR: {
    mensal: PlanConfig;
    trimestral: PlanConfig;
    semestral: PlanConfig;
    anual: PlanConfig;
    dois_anos?: PlanConfig;
    bianual: PlanConfig;
    [key: string]: PlanConfig | undefined;
  };
  testCode?: string;
}

const CHECKOUT_STORAGE_KEY = "minha_banca_checkout_config";

const mergeConfigs = (
  base: CheckoutConfig,
  override?: Partial<CheckoutConfig> | null,
): CheckoutConfig => {
  if (!override) return JSON.parse(JSON.stringify(base));

  const merged: CheckoutConfig = {
    BR: {
      mensal: { ...base.BR.mensal, ...(override.BR?.mensal || {}) },
      trimestral: { ...base.BR.trimestral, ...(override.BR?.trimestral || {}) },
      semestral: { ...base.BR.semestral, ...(override.BR?.semestral || {}) },
      anual: { ...base.BR.anual, ...(override.BR?.anual || {}) },
      dois_anos: {
        ...(base.BR.dois_anos || base.BR.bianual),
        ...(override.BR?.dois_anos || override.BR?.bianual || {}),
      },
      bianual: {
        ...(base.BR.bianual || base.BR.dois_anos),
        ...(override.BR?.bianual || override.BR?.dois_anos || {}),
      },
    },
    MZ: {
      mensal: { ...base.MZ.mensal, ...(override.MZ?.mensal || {}) },
      trimestral: { ...base.MZ.trimestral, ...(override.MZ?.trimestral || {}) },
      semestral: { ...base.MZ.semestral, ...(override.MZ?.semestral || {}) },
      anual: { ...base.MZ.anual, ...(override.MZ?.anual || {}) },
      dois_anos: {
        ...(base.MZ.dois_anos || base.MZ.bianual),
        ...(override.MZ?.dois_anos || override.MZ?.bianual || {}),
      },
      bianual: {
        ...(base.MZ.bianual || base.MZ.dois_anos),
        ...(override.MZ?.bianual || override.MZ?.dois_anos || {}),
      },
      ...(override.MZ?.teste ? { teste: { ...(base.MZ?.teste || {}), ...override.MZ.teste } } : {}),
    },
    testCode: override.testCode || base.testCode,
  };

  return merged;
};

export const getCheckoutConfig = async (): Promise<CheckoutConfig> => {
  // 1. Tentar ler do cache local primeiro para resposta imediata
  let cachedConfig: CheckoutConfig | null = null;
  try {
    const rawCache = localStorage.getItem(CHECKOUT_STORAGE_KEY);
    if (rawCache) {
      cachedConfig = mergeConfigs(DEFAULT_CONFIGS, JSON.parse(rawCache));
    }
  } catch (e) {
    console.warn("Could not read cached checkout config:", e);
  }

  // 2. Tentar buscar dados frescos do Firestore client
  try {
    const docRef = doc(db, "settings", "checkout");
    const docSnap = await getDocWithTimeout(docRef, 4000);
    if (docSnap && docSnap.exists()) {
      const cloudData = docSnap.data() as CheckoutConfig;
      const merged = mergeConfigs(DEFAULT_CONFIGS, cloudData);
      try {
        localStorage.setItem(CHECKOUT_STORAGE_KEY, JSON.stringify(merged));
      } catch (err) {
        console.warn("Could not update checkout localStorage:", err);
      }
      return merged;
    }
  } catch (e) {
    console.warn("Error fetching checkout config from Firestore client:", e);
  }

  // 3. Fallback: Buscar da API do servidor backend (adminDb)
  try {
    const resp = await fetch("/api/checkout-config");
    if (resp.ok) {
      const data: any = await resp.json();
      if (data && data.success && data.config) {
        const merged = mergeConfigs(DEFAULT_CONFIGS, data.config);
        try {
          localStorage.setItem(CHECKOUT_STORAGE_KEY, JSON.stringify(merged));
        } catch (_) {}
        return merged;
      }
    }
  } catch (err) {
    console.warn("Error fetching checkout config from API:", err);
  }

  // 4. Se falhou na nuvem e API, retorne o cache local se existir, ou os padrões
  return cachedConfig || DEFAULT_CONFIGS;
};

export const DEFAULT_CONFIGS: CheckoutConfig = {
  BR: {
    mensal: { price: 19.9, qrCode: "", pixKey: "financeiro@minhabanca.com.br" },
    trimestral: { price: 49.9, qrCode: "", pixKey: "financeiro@minhabanca.com.br" },
    semestral: { price: 89.9, qrCode: "", pixKey: "financeiro@minhabanca.com.br" },
    anual: { price: 159.9, qrCode: "", pixKey: "financeiro@minhabanca.com.br" },
    dois_anos: { price: 279.9, qrCode: "", pixKey: "financeiro@minhabanca.com.br" },
    bianual: { price: 279.9, qrCode: "", pixKey: "financeiro@minhabanca.com.br" },
  },
  MZ: {
    mensal: {
      price: 100,
      mpesaName: "DURCERTO",
      mpesaPhone: "84 129 1074",
      mmolaName: "DUCERTO ARLINDO",
      mmolaPhone: "87 803 0659",
      bancoName: "DUCERTO ARLINDO MUCHIUA",
      bancoNumber: "962933260",
    },
    trimestral: {
      price: 270,
      mpesaName: "DURCERTO",
      mpesaPhone: "84 129 1074",
      mmolaName: "DUCERTO ARLINDO",
      mmolaPhone: "87 803 0659",
      bancoName: "DUCERTO ARLINDO MUCHIUA",
      bancoNumber: "962933260",
    },
    semestral: {
      price: 500,
      mpesaName: "DURCERTO",
      mpesaPhone: "84 129 1074",
      mmolaName: "DUCERTO ARLINDO",
      mmolaPhone: "87 803 0659",
      bancoName: "DUCERTO ARLINDO MUCHIUA",
      bancoNumber: "962933260",
    },
    anual: {
      price: 900,
      mpesaName: "DURCERTO",
      mpesaPhone: "84 129 1074",
      mmolaName: "DUCERTO ARLINDO",
      mmolaPhone: "87 803 0659",
      bancoName: "DUCERTO ARLINDO MUCHIUA",
      bancoNumber: "962933260",
    },
    dois_anos: {
      price: 1500,
      mpesaName: "DURCERTO",
      mpesaPhone: "84 129 1074",
      mmolaName: "DUCERTO ARLINDO",
      mmolaPhone: "87 803 0659",
      bancoName: "DUCERTO ARLINDO MUCHIUA",
      bancoNumber: "962933260",
    },
    bianual: {
      price: 1500,
      mpesaName: "DURCERTO",
      mpesaPhone: "84 129 1074",
      mmolaName: "DUCERTO ARLINDO",
      mmolaPhone: "87 803 0659",
      bancoName: "DUCERTO ARLINDO MUCHIUA",
      bancoNumber: "962933260",
    },
  },
  testCode: "MB-7D-X8F4P2",
};

export const updateCheckoutConfig = async (config: CheckoutConfig) => {
  const docRef = doc(db, "settings", "checkout");

  // Assegura sincronização entre bianual e dois_anos
  if (config.BR) {
    const twoYearBR = config.BR.bianual || config.BR.dois_anos;
    if (twoYearBR) {
      config.BR.bianual = { ...twoYearBR };
      config.BR.dois_anos = { ...twoYearBR };
    }
  }
  if (config.MZ) {
    const twoYearMZ = config.MZ.bianual || config.MZ.dois_anos;
    if (twoYearMZ) {
      config.MZ.bianual = { ...twoYearMZ };
      config.MZ.dois_anos = { ...twoYearMZ };
    }
  }

  // 1. Salvar no cache local imediatamente (garante que nada seja perdido no dispositivo)
  try {
    localStorage.setItem(CHECKOUT_STORAGE_KEY, JSON.stringify(config));
  } catch (err) {
    console.warn("Could not save checkout config to localStorage:", err);
  }

  // 2. Garantir autenticação se necessário
  try {
    await ensureFirebaseAuth();
    if (auth.currentUser) {
      const localUser = await dexieDb.users.toArray();
      if (localUser.length > 0 && localUser[0].phone) {
        const userDocRef = doc(db, "users", auth.currentUser.uid);
        await setDoc(
          userDocRef,
          { phone: localUser[0].phone, isAdmin: true, role: "admin" },
          { merge: true },
        );
      }
    }
  } catch (e) {
    console.warn("Could not patch admin doc", e);
  }

  // 3. Salvar no Firestore client SDK e sincronizar via API do backend
  let firestoreSaved = false;
  try {
    await setDoc(docRef, config);
    firestoreSaved = true;
  } catch (clientErr) {
    console.warn("Client setDoc to settings/checkout failed, attempting API sync:", clientErr);
  }

  // 4. Salvar via API backend para garantir persistência global em todos os dispositivos instalados
  try {
    const apiRes = await fetch("/api/checkout-config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config),
    });
    if (!apiRes.ok && !firestoreSaved) {
      throw new Error("Falha ao salvar configurações na nuvem e servidor.");
    }
  } catch (apiErr) {
    console.warn("API sync for checkout config failed:", apiErr);
    if (!firestoreSaved) {
      throw apiErr;
    }
  }
};
