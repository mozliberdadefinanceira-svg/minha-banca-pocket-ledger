import { db } from "../db/db";
import { setActiveBancaId } from "../services/teamService";
import { User, Product, Sale, Debt } from "../types";

// Helper to calculate relative dates
const now = new Date();
const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

const getRelativeDate = (days: number, hours: number = 0, minutes: number = 0) => {
  const d = new Date(today);
  d.setDate(d.getDate() + days);
  d.setHours(d.getHours() + hours);
  d.setMinutes(d.getMinutes() + minutes);
  return d;
};

/**
 * Clears demo records specifically from local Dexie database without wiping real user records.
 * Can be scoped to a single country so MZ and BR demos don't delete each other.
 */
export async function clearDemoDataOnly(country?: "MZ" | "BR"): Promise<void> {
  try {
    const targetUid = country ? `demo-uid-${country.toLowerCase()}` : null;
    const targetBanca = country ? `demo-banca-${country.toLowerCase()}` : null;

    if (targetUid && targetBanca) {
      await db.users.filter((u) => u.firebaseUid === targetUid).delete();
      await db.products
        .filter((p) => p.operatorUid === targetUid || p.bancaId === targetBanca)
        .delete();
      await db.sales
        .filter((s) => s.operatorUid === targetUid || s.bancaId === targetBanca)
        .delete();
      await db.debts
        .filter((d) => d.operatorUid === targetUid || d.bancaId === targetBanca)
        .delete();
      await db.history
        .filter((h) => h.operatorUid === targetUid || h.bancaId === targetBanca)
        .delete();
      await db.bancas.filter((b) => b.id === targetBanca).delete();
    } else {
      await db.users.filter((u) => !!u.firebaseUid?.startsWith("demo-uid-")).delete();
      await db.products
        .filter(
          (p) =>
            !!(p as any).isDemo ||
            !!p.operatorUid?.startsWith("demo-uid-") ||
            !!p.bancaId?.startsWith("demo-banca-"),
        )
        .delete();
      await db.sales
        .filter(
          (s) =>
            !!(s as any).isDemo ||
            !!s.operatorUid?.startsWith("demo-uid-") ||
            !!s.bancaId?.startsWith("demo-banca-"),
        )
        .delete();
      await db.debts
        .filter(
          (d) =>
            !!(d as any).isDemo ||
            !!d.operatorUid?.startsWith("demo-uid-") ||
            !!d.bancaId?.startsWith("demo-banca-"),
        )
        .delete();
      await db.history
        .filter(
          (h) =>
            !!(h as any).isDemo ||
            !!h.operatorUid?.startsWith("demo-uid-") ||
            !!h.bancaId?.startsWith("demo-banca-"),
        )
        .delete();
    }
  } catch (e) {
    console.warn("Error clearing demo data:", e);
  }
}

export async function setupDemoDatabase(
  country: "MZ" | "BR",
  isEmbed: boolean = false,
): Promise<User> {
  // 1. Back up existing real user session so demo mode never replaces it permanently (when not embedded).
  if (!isEmbed) {
    const existingUserStr = localStorage.getItem("minha_banca_user");
    if (existingUserStr) {
      try {
        const parsed = JSON.parse(existingUserStr);
        if (parsed.firebaseUid && !parsed.firebaseUid.startsWith("demo-uid-")) {
          localStorage.setItem("minha_banca_real_user_backup", existingUserStr);
        }
      } catch (e) {}
    }
  }

  // 2. Clean previous demo records for this country specifically
  await clearDemoDataOnly(country);

  // 3. Define User Profile based on the chosen country
  const demoUser: User = {
    id: country === "MZ" ? 10001 : 10002,
    fullName: country === "MZ" ? "António Muchanga" : "Antônio da Silva",
    shopName: country === "MZ" ? "Banca do António" : "Mercadinho do Toninho",
    phone: country === "MZ" ? "+258841234567" : "+5511999999999",
    pin: "0000",
    onboardingAnswers: {
      "Como descreve o seu negócio?":
        country === "MZ" ? "Banca informal em mercado" : "Mercadinho de bairro",
      "Qual é o seu maior desafio financeiro?": "Controle de fluxo de caixa e dívidas de clientes",
    },
    createdAt: getRelativeDate(-30),
    avatarId: 1,
    avatarPhoto:
      country === "MZ"
        ? "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=150&h=150&fit=crop&crop=face&q=80"
        : "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&h=150&fit=crop&crop=face&q=80",
    firebaseUid: `demo-uid-${country.toLowerCase()}`,
    country: country,
    subscriptionPlan: "Plano Anual - Demo",
    subscriptionStatus: "active",
    // Lifetime demo plan: never expires
    subscriptionExpiresAt: "2099-12-31T23:59:59.999Z",
    usedTestCode: true,
    updatedAt: Date.now(),
  };

  const demoBancaId = `demo-banca-${country.toLowerCase()}`;

  // Put the demo user to Dexie DB (put avoids duplicate id constraint errors)
  await db.users.put(demoUser);

  // Register the demo banca and make it the active banca so all demo data is visible
  await db.bancas.put({
    id: demoBancaId,
    name: demoUser.shopName,
    ownerUid: demoUser.firebaseUid,
    createdAt: new Date() as any,
  } as any);
  setActiveBancaId(demoBancaId, demoUser.firebaseUid);

  // 4. Populate Products with strict demo isolation tags
  const productsData =
    country === "MZ"
      ? [
          {
            name: "Arroz Top Quality 5kg",
            barcode: "5601234567890",
            quantity: 45,
            unit: "pacote",
            purchasePrice: 350,
            sellingPrice: 450,
            minStock: 10,
          },
          {
            name: "Óleo de Cozinha Palmo 1L",
            barcode: "5601234567891",
            quantity: 12,
            unit: "garrafa",
            purchasePrice: 110,
            sellingPrice: 150,
            minStock: 5,
          },
          {
            name: "Farinha de Milho Nacional 10kg",
            barcode: "5601234567892",
            quantity: 2,
            unit: "saco",
            purchasePrice: 380,
            sellingPrice: 480,
            minStock: 5,
          },
          {
            name: "Açúcar Branco Nacional 1kg",
            barcode: "5601234567893",
            quantity: 8,
            unit: "pacote",
            purchasePrice: 75,
            sellingPrice: 95,
            minStock: 10,
          },
          {
            name: "Feijão Manteiga 1kg",
            barcode: "5601234567894",
            quantity: 15,
            unit: "kg",
            purchasePrice: 90,
            sellingPrice: 125,
            minStock: 5,
          },
          {
            name: "Sabão Azul Limpo 1kg",
            barcode: "5601234567895",
            quantity: 85,
            unit: "unidade",
            purchasePrice: 35,
            sellingPrice: 50,
            minStock: 15,
          },
          {
            name: "Coca-Cola Garrafa 1.5L",
            barcode: "5601234567896",
            quantity: 4,
            unit: "garrafa",
            purchasePrice: 70,
            sellingPrice: 95,
            minStock: 10,
          },
          {
            name: "Sumo Santal 1L",
            barcode: "5601234567897",
            quantity: 0,
            unit: "pacote",
            purchasePrice: 85,
            sellingPrice: 115,
            minStock: 5,
          },
          {
            name: "Massa Esparguete 500g",
            barcode: "5601234567898",
            quantity: 60,
            unit: "pacote",
            purchasePrice: 30,
            sellingPrice: 45,
            minStock: 10,
          },
          {
            name: "Leite Gordo Parmalat 1L",
            barcode: "5601234567899",
            quantity: 22,
            unit: "pacote",
            purchasePrice: 85,
            sellingPrice: 110,
            minStock: 8,
          },
          {
            name: "Cerveja Laurentina Preta 330ml",
            barcode: "5601234567900",
            quantity: 24,
            unit: "garrafa",
            purchasePrice: 50,
            sellingPrice: 75,
            minStock: 12,
          },
          {
            name: "Detergente Omo 500g",
            barcode: "5601234567901",
            quantity: 3,
            unit: "pacote",
            purchasePrice: 85,
            sellingPrice: 120,
            minStock: 5,
          },
          {
            name: "Tomate Fresco 1kg",
            barcode: "",
            quantity: 18,
            unit: "kg",
            purchasePrice: 60,
            sellingPrice: 90,
            minStock: 8,
          },
          {
            name: "Cebola Nacional 1kg",
            barcode: "",
            quantity: 25,
            unit: "kg",
            purchasePrice: 40,
            sellingPrice: 65,
            minStock: 8,
          },
          {
            name: "Batata Reno 1kg",
            barcode: "",
            quantity: 35,
            unit: "kg",
            purchasePrice: 50,
            sellingPrice: 75,
            minStock: 10,
          },
        ]
      : [
          {
            name: "Arroz Prato Fino 5kg",
            barcode: "7891234567890",
            quantity: 40,
            unit: "pacote",
            purchasePrice: 22,
            sellingPrice: 32,
            minStock: 8,
          },
          {
            name: "Feijão Carioca Camil 1kg",
            barcode: "7891234567891",
            quantity: 15,
            unit: "pacote",
            purchasePrice: 6,
            sellingPrice: 10,
            minStock: 5,
          },
          {
            name: "Óleo de Soja Liza 900ml",
            barcode: "7891234567892",
            quantity: 2,
            unit: "garrafa",
            purchasePrice: 5.5,
            sellingPrice: 8.5,
            minStock: 5,
          },
          {
            name: "Café Melitta 500g",
            barcode: "7891234567893",
            quantity: 18,
            unit: "pacote",
            purchasePrice: 14,
            sellingPrice: 21,
            minStock: 5,
          },
          {
            name: "Açúcar Refinado Caravelas 1kg",
            barcode: "7891234567894",
            quantity: 35,
            unit: "pacote",
            purchasePrice: 3.5,
            sellingPrice: 5.5,
            minStock: 10,
          },
          {
            name: "Leite Integral Italac 1L",
            barcode: "7891234567895",
            quantity: 50,
            unit: "caixa",
            purchasePrice: 3.8,
            sellingPrice: 5.8,
            minStock: 12,
          },
          {
            name: "Refrigerante Coca-Cola 2L",
            barcode: "7891234567896",
            quantity: 4,
            unit: "garrafa",
            purchasePrice: 7,
            sellingPrice: 11,
            minStock: 10,
          },
          {
            name: "Suco de Uva Aurora 1L",
            barcode: "7891234567897",
            quantity: 0,
            unit: "garrafa",
            purchasePrice: 12,
            sellingPrice: 18,
            minStock: 5,
          },
          {
            name: "Sabão em Pó Omo 1.6kg",
            barcode: "7891234567898",
            quantity: 3,
            unit: "caixa",
            purchasePrice: 18,
            sellingPrice: 26,
            minStock: 5,
          },
          {
            name: "Detergente Líquido Ypê 500ml",
            barcode: "7891234567899",
            quantity: 100,
            unit: "garrafa",
            purchasePrice: 1.8,
            sellingPrice: 2.8,
            minStock: 15,
          },
          {
            name: "Creme Dental Colgate 90g",
            barcode: "7891234567900",
            quantity: 25,
            unit: "unidade",
            purchasePrice: 3,
            sellingPrice: 5.5,
            minStock: 6,
          },
          {
            name: "Sabonete Rexona 84g",
            barcode: "7891234567901",
            quantity: 60,
            unit: "unidade",
            purchasePrice: 1.5,
            sellingPrice: 2.8,
            minStock: 10,
          },
          {
            name: "Amaciante Downy 500ml",
            barcode: "7891234567902",
            quantity: 8,
            unit: "garrafa",
            purchasePrice: 11,
            sellingPrice: 17,
            minStock: 5,
          },
          {
            name: "Cerveja Heineken Long Neck",
            barcode: "7891234567903",
            quantity: 24,
            unit: "garrafa",
            purchasePrice: 4.5,
            sellingPrice: 7.5,
            minStock: 10,
          },
        ];

  const addedProducts: Product[] = [];
  for (const p of productsData) {
    const prod: Product = {
      name: p.name,
      barcode: p.barcode || undefined,
      quantity: p.quantity,
      unit: p.unit,
      purchasePrice: p.purchasePrice,
      sellingPrice: p.sellingPrice,
      minStock: p.minStock,
      isDemo: true,
      operatorUid: demoUser.firebaseUid,
      bancaId: demoBancaId,
      updatedAt: Date.now(),
    } as any;
    const generatedId = await db.products.add(prod);
    prod.id = generatedId;
    addedProducts.push(prod);
  }

  // Customers
  const customers =
    country === "MZ"
      ? [
          { name: "Mateus Tembe", phone: "+258829876543" },
          { name: "Sofia Matsinhe", phone: "+258854567890" },
          { name: "Jonas Chirindza", phone: "+258873210987" },
          { name: "Maria Macuácua", phone: "+258849990000" },
        ]
      : [
          { name: "Mateus Santos", phone: "+5511987654321" },
          { name: "Sofia Menezes", phone: "+5521955555555" },
          { name: "Jonas Oliveira", phone: "+5531932109876" },
          { name: "Maria Souza", phone: "+5511999990000" },
        ];

  // History: initial capital deposit
  const initialCapital = country === "MZ" ? 15000 : 2500;
  await db.history.add({
    timestamp: getRelativeDate(-14, 8, 0),
    type: "deposito",
    title: "Abertura de Caixa",
    description: "Depósito inicial de capital de giro na banca.",
    amount: initialCapital,
    balanceImpact: initialCapital,
    profitImpact: 0,
    isDemo: true,
    operatorUid: demoUser.firebaseUid,
    bancaId: demoBancaId,
    updatedAt: Date.now(),
  } as any);

  // History: stock expense
  const initialStockExpense = country === "MZ" ? -8000 : -1200;
  await db.history.add({
    timestamp: getRelativeDate(-14, 9, 0),
    type: "saque",
    title: "Compra de Estoque Inicial",
    description: "Aquisição de mercadorias para revenda física.",
    amount: initialStockExpense,
    balanceImpact: initialStockExpense,
    profitImpact: 0,
    isDemo: true,
    operatorUid: demoUser.firebaseUid,
    bancaId: demoBancaId,
    updatedAt: Date.now(),
  } as any);

  // Generate sales for days
  for (let i = 13; i >= 0; i--) {
    const saleDate = getRelativeDate(-i, 11 + (i % 3), 15 * (i % 4));

    const shuffledProducts = [...addedProducts].sort(() => 0.5 - Math.random());
    const itemsCount = 1 + (i % 3);
    const selectedProds = shuffledProducts.slice(0, itemsCount);

    const items = selectedProds.map((prod) => {
      const quantity = 1 + Math.floor(Math.random() * 2);
      return {
        productId: prod.id!,
        name: prod.name,
        quantity,
        unit: prod.unit,
        purchasePrice: prod.purchasePrice,
        sellingPrice: prod.sellingPrice,
      };
    });

    const totalValue = items.reduce((sum, item) => sum + item.sellingPrice * item.quantity, 0);
    const totalCost = items.reduce((sum, item) => sum + item.purchasePrice * item.quantity, 0);
    const potentialProfit = totalValue - totalCost;

    let status: "fully_paid" | "partially_paid" | "full_debt" = "fully_paid";
    let amountPaid = totalValue;
    let amountOwed = 0;
    let customerName = undefined;
    let customerPhone = undefined;

    if (i === 7 || i === 3) {
      status = "partially_paid";
      amountPaid = Math.floor(totalValue * 0.4);
      amountOwed = totalValue - amountPaid;
      const cust = customers[i % customers.length];
      customerName = cust.name;
      customerPhone = cust.phone;
    } else if (i === 10 || i === 5 || i === 1) {
      status = "full_debt";
      amountPaid = 0;
      amountOwed = totalValue;
      const cust = customers[(i + 1) % customers.length];
      customerName = cust.name;
      customerPhone = cust.phone;
    }

    const profitAllocated = totalValue > 0 ? potentialProfit * (amountPaid / totalValue) : 0;
    const baseSaleId = country === "MZ" ? 100000 : 200000;
    const saleId = baseSaleId + i * 100 + Math.floor(Math.random() * 90);

    const saleDoc: Sale = {
      id: saleId,
      timestamp: saleDate,
      items,
      totalValue,
      amountPaid,
      amountOwed,
      trocoOwed: 0,
      profitAllocated,
      status,
      customerName,
      customerPhone,
      dueDate: amountOwed > 0 ? getRelativeDate(-i + 7) : undefined,
      syncStatus: "synced",
      isDemo: true,
      operatorUid: demoUser.firebaseUid,
      bancaId: demoBancaId,
      updatedAt: Date.now(),
    } as any;

    await db.sales.put(saleDoc);

    if (amountPaid > 0) {
      await db.history.add({
        timestamp: saleDate,
        type: amountPaid === totalValue ? "venda" : "venda_parcial",
        title: `Venda #${saleId}`,
        description: `Registo de venda de artigos. Cliente: ${customerName || "Consumidor Final"}.`,
        amount: amountPaid,
        balanceImpact: amountPaid,
        profitImpact: profitAllocated,
        isDemo: true,
        operatorUid: demoUser.firebaseUid,
        bancaId: demoBancaId,
        updatedAt: Date.now(),
      } as any);
    }

    if (amountOwed > 0 && customerName) {
      const baseDebtId = country === "MZ" ? 300000 : 400000;
      const debtId = baseDebtId + i * 100 + Math.floor(Math.random() * 90);
      const debtDoc: Debt = {
        id: debtId,
        type: "cliente",
        customerName,
        customerPhone,
        totalAmount: amountOwed,
        amountPaid: 0,
        dueDate: getRelativeDate(-i + 7),
        status: "pending",
        reason: `Dívida da venda #${saleId}`,
        saleId,
        timestamp: saleDate,
        items,
        paymentHistory: [],
        isDemo: true,
        operatorUid: demoUser.firebaseUid,
        bancaId: demoBancaId,
        updatedAt: Date.now(),
      } as any;
      await db.debts.put(debtDoc);
    }
  }

  // Specific debt states
  const debtsList = [
    {
      cust: customers[0],
      total: country === "MZ" ? 600 : 50,
      paid: 0,
      due: getRelativeDate(7),
      status: "pending",
      reason: "Dívida criada hoje para teste",
      time: getRelativeDate(0, -2),
    },
    {
      cust: customers[1],
      total: country === "MZ" ? 850 : 75,
      paid: 0,
      due: getRelativeDate(1),
      status: "pending",
      reason: "Produtos diversos para pagar amanhã",
      time: getRelativeDate(-6),
    },
    {
      cust: customers[2],
      total: country === "MZ" ? 450 : 40,
      paid: 0,
      due: getRelativeDate(0),
      status: "pending",
      reason: "Arroz e Sabão comprados a prazo",
      time: getRelativeDate(-7),
    },
    {
      cust: customers[3],
      total: country === "MZ" ? 1200 : 110,
      paid: 0,
      due: getRelativeDate(-1),
      status: "pending",
      reason: "Bebidas diversas para evento familiar",
      time: getRelativeDate(-8),
    },
    {
      cust: customers[0],
      total: country === "MZ" ? 1500 : 130,
      paid: 0,
      due: getRelativeDate(-7),
      status: "pending",
      reason: "Detergentes e Óleo a prazo",
      time: getRelativeDate(-14),
    },
    {
      cust: customers[1],
      total: country === "MZ" ? 2400 : 220,
      paid: 0,
      due: getRelativeDate(-30),
      status: "pending",
      reason: "Massa e Farinha de Milho",
      time: getRelativeDate(-37),
    },
  ];

  const baseFixedDebtId = country === "MZ" ? 350000 : 450000;
  for (let idx = 0; idx < debtsList.length; idx++) {
    const d = debtsList[idx];
    await db.debts.put({
      id: baseFixedDebtId + idx + 1,
      type: "cliente",
      customerName: d.cust.name,
      customerPhone: d.cust.phone,
      totalAmount: d.total,
      amountPaid: d.paid,
      dueDate: d.due,
      status: d.status,
      reason: d.reason,
      timestamp: d.time,
      isDemo: true,
      operatorUid: demoUser.firebaseUid,
      bancaId: demoBancaId,
      updatedAt: Date.now(),
    } as any);
  }

  // Keep a separate demo session marker only if not in embed mode
  if (!isEmbed) {
    localStorage.setItem("minha_banca_demo_user", JSON.stringify(demoUser));
    localStorage.setItem("minha_banca_session_mode", "demo");
    localStorage.setItem("minha_banca_user", JSON.stringify(demoUser));
  } else {
    try {
      sessionStorage.setItem(`minha_banca_demo_user_${country}`, JSON.stringify(demoUser));
    } catch (e) {}
  }

  return demoUser;
}
