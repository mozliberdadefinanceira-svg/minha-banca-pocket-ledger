export interface User {
  paymentStatus?: string;
  temporaryPlan?: string;
  temporaryAccessStartedAt?: string;
  temporaryAccessExpiresAt?: string;
  pinCode?: string;
  passcode?: string;
  senha?: string;
  password?: string;
  lastBackupStatus?: "success" | "error" | "in_progress";
  lastBackupDate?: string;
  id?: number;
  fullName: string;
  shopName: string;
  phone: string; // stored as "+258XXXXXXXXX" or "+55XXXXXXXXXXX"
  pin?: string; // Legacy remote input only; local persistence removes plaintext.
  localPinVerifier?: import("./lib/localPin").LocalPinVerifier;
  onboardingAnswers: Record<string, string>;
  createdAt: Date;
  avatarId?: number;
  lastShopNameChangeDate?: Date | string;
  avatarPhoto?: string; // Base64 data URL for customized profile photo
  firebaseUid?: string; // Unique identifier for cloud isolation
  country?: "MZ" | "BR"; // Optional for backward compatibility, required for new users
  isAdmin?: boolean; // Admin user flag
  role?: string; // e.g. 'admin' or 'user'
  email?: string; // User email if available
  blocked?: boolean; // Admin block flag
  blockedReason?: string; // Optional reason for blocking
  blockedAt?: string; // ISO date of when the block was applied
  subscriptionPlan?: string;
  subscriptionStatus?: string;
  subscriptionExpiresAt?: string;
  subscriptionStartedAt?: string;
  lastCancellationReason?: string;
  lastCancelledAt?: string;
  lastCancelledByAdmin?: string;
  isCancelled?: boolean;
  usedTestCode?: boolean;
  updatedAt?: number;
  ownerName?: string;
  bancaPhone?: string;
  bancaAddress?: string;
  bancaTaxId?: string;
  receiptMessage?: string;
  adminViewed?: boolean;
  online?: boolean;
  lastActive?: number;
  lastConnection?: number;
  lastSyncAt?: number | string;
  lastSyncDevice?: string;
  pendingProductsCount?: number;
  pendingSalesCount?: number;
  pendingDebtsCount?: number;
  pendingHistoryCount?: number;
  pendingDocumentsCount?: number;
  productsCount?: number;
  totalStockUnits?: number;
  salesCount?: number;
  debtsCount?: number;
  totalSold?: number;
  accumulatedProfit?: number;
  lastSaleDate?: string;
  lastProductDate?: string;
  readNotifications?: string[];
  partnerCodeAliases?: string[];
  appVersion?: string;
  appBuild?: string;
  lastAppUpdateAt?: string;
  lastAppUpdateTimestamp?: number;
  environment?: "Produção" | "Preview";
  lastRealActivityAt?: number | string;
  lastRealActivityType?: string;
  lastRealActivityDesc?: string;
  lastStockChangeAt?: number | string;
  lastDebtPaymentAt?: number | string;
  salesCount24h?: number;
  salesCount7d?: number;
  salesCount30d?: number;
  activeDaysCount30d?: number;
  partnerCode?: string;
  isPartner?: boolean;
  partnerActivatedAt?: string;
  referredByPartnerCode?: string;
  referredByPartnerUid?: string;
  primaryColor?: "cinza" | "roxo" | "rosa";
  theme?: "light" | "dark" | "system";
  preferencesUpdatedAt?: number;

  // Vídeo de Apresentação e Tutorial
  videoPresentationState?: VideoPresentationState;

  // Lilas Rewards & Balance
  lilasBalance?: number;
  lilasTotalEarned?: number;
  lilasTotalSpent?: number;
  lilasDebt?: number;
  lilasAdminAssignedTotal?: number;
  lilasTotalPurchased?: number;
  lilasCountry?: string;
  lilasUpdatedAt?: number;
  lilasEligibleOpsCount?: number;

  // Partner Payout Configurations (Persistent)
  partnerPayoutPix?: PartnerPayoutPixConfig;
  partnerPayoutMZ?: PartnerPayoutMZConfig;

  // Código DUCMA Único de Transferência de Lilas
  ducmaCode?: string; // Ex: "DUCMA-7K4P9X"
  primaryBancaName?: string;
  primaryBancaId?: string;
}

export interface PartnerPayoutPixConfig {
  beneficiaryName: string;
  keyType: "cpf" | "cnpj" | "email" | "phone" | "random";
  key: string;
  updatedAt: string;
}

export interface PartnerPayoutMZConfig {
  beneficiaryName: string;
  method: "mpesa" | "emola";
  phone: string;
  updatedAt: string;
}

export interface VideoPresentationState {
  videoId: string;
  started?: boolean;
  progressSeconds?: number;
  durationSeconds?: number;
  completed?: boolean;
  watched?: boolean;
  watchedAt?: number | string | null;
  lastViewedAt?: number;
}

export type PartnerLevel = "Bronze" | "Prata" | "Ouro" | "Elite";

export type ReferralStatus =
  | "conta_criada"
  | "aguardando_pagamento"
  | "assinatura_confirmada"
  | "recompensa_disponivel"
  | "recompensa_paga"
  | "pagamento_rejeitado";

export type RewardType = "primeira_assinatura" | "renovacao" | "indicacao_seguinte";

export type RewardStatus = "disponivel" | "pago" | "pendente" | "cancelado";

export type WithdrawalStatus =
  "solicitado" | "em_processamento" | "pago" | "rejeitado" | "pendente";

export interface CrossBorderPartnerConfig {
  crossBorderCommissionsEnabled: boolean; // Enabled: cross-border commissions credited in payer currency
  exchangeRateMZtoBR?: number; // Future use (e.g. MT to BRL)
  exchangeRateBRtoMZ?: number; // Future use (e.g. BRL to MT)
  commissionRate1st?: number; // Future use
  commissionRateRenewal?: number; // Future use
  updatedAt?: string;
}

export interface ReferralItem {
  paymentReviewStatus?: string;
  rejectionReason?: string;
  pendingReceiptId?: string;
  id: string; // referredUid
  referredUid: string;
  referredPhone: string;
  referredName: string; // Full name of the person (required by rule, banca name is NOT shown in guests list)
  referredShopName?: string; // Optional internal reference, NOT shown in guests table
  referredCountry?: "MZ" | "BR"; // Country of the referred account
  partnerUid: string;
  uid?: string;
  userUid?: string;
  partnerCode: string;
  partnerCountry?: "MZ" | "BR"; // Country of the partner account
  isCrossBorder?: boolean; // True when partnerCountry !== referredCountry
  commissionEligible?: boolean; // True for all valid invitations (domestic and international)
  status: ReferralStatus;
  crossBorderNotice?: string;
  createdAt: string; // Registration / invite creation date
  invitedAt?: string;
  accountCreatedAt?: string;
  paymentCurrency?: string; // Currency of confirmed payment ('MT' | 'R$' | 'MZN' | 'BRL')

  // Individual guest subscription history (saved permanently per person)
  firstSubscriptionPaid?: boolean;
  firstSubscriptionDate?: string;
  firstSubscriptionAmount?: number;
  firstSubscriptionReward?: number;
  firstSubscriptionCurrency?: string;
  firstSubscriptionPaymentId?: string;
  firstSubscriptionPlanName?: string;

  // Subsequent subscriptions / renewals
  totalRenewalsCount?: number;
  subsequentSubscriptionsCount?: number;
  subsequentRewardsAmount?: number;
  totalRewardsAmount?: number;
  totalPaidAmount?: number;

  lastPaymentDate?: string;
  lastPaymentAmount?: number;
  lastPaymentReward?: number;
  lastPaymentCurrency?: string;
  planName?: string;
  wasFirstPaidReferral?: boolean; // Legacy/backward compatibility flag
}

export interface RewardItem {
  id: string; // reward_${paymentId}_${partnerUid}
  partnerUid: string;
  partnerCode: string;
  referredUid: string;
  referredName: string; // Full name of the guest
  referredShopName?: string;
  referredCountry?: "MZ" | "BR";
  partnerCountry?: "MZ" | "BR";
  isCrossBorder?: boolean;
  paymentId: string;
  planId: string;
  planName: string;
  paymentAmount: number;
  currency: string;
  currencyCode?: "MZN" | "BRL";
  type: RewardType; // 'primeira_assinatura' (50%) or 'renovacao' (20%)
  commissionRate: number; // 0.50 or 0.20
  rewardAmount: number;
  status: RewardStatus;
  unlockAt?: string;
  cancelledAt?: string;
  cancellationReason?: string;
  cancelledBy?: string;
  previousStatus?: RewardStatus;
  subscriptionCancelled?: boolean;
  subscriptionCancellationReason?: string;
  subscriptionCancelledAt?: string;
  paidOutBeforeCancellation?: boolean;
  reversalStatus?: "reverted" | "already_paid_retained" | "none";
  reversedAmount?: number;
  retainedUsedAmount?: number;
  createdAt: string;
}

export interface WithdrawalItem {
  id: string;
  partnerUid: string;
  uid?: string;
  userUid?: string;
  partnerCode: string;
  partnerName: string;
  partnerPhone: string;
  partnerCountry?: "MZ" | "BR";
  amount: number;
  currency: string;
  currencyCode?: "MZN" | "BRL";
  paymentMethod: "mpesa" | "emola" | "bank" | "pix";
  paymentDetails: string;
  beneficiaryName?: string;
  pixKeyType?: "cpf" | "cnpj" | "email" | "phone" | "random";
  pixKey?: string;
  status: WithdrawalStatus;
  requestedAt: string;
  processedAt?: string;
  paidAt?: string;
  approvedByAdminUid?: string;
  approvedByAdminName?: string;
  rejectedByAdminUid?: string;
  rejectedByAdminName?: string;
  notes?: string;
  feeAmount?: number;
  includesConvertedFunds?: boolean;
}

export interface PartnerConversionItem {
  id: string; // conv_${partnerUid}_${operationId}
  operationId: string;
  partnerUid: string;
  partnerCode: string;
  partnerName: string;
  partnerPhone?: string;
  partnerCountry: "MZ" | "BR";
  fromCurrency: "MZN" | "BRL";
  fromAmount: number;
  toCurrency: "MZN" | "BRL";
  toAmount: number;
  exchangeRate: number; // 10 for BRL->MZN, 0.1 for MZN->BRL
  exchangeRateDisplay: string; // '1 BRL = 10 MZN'
  feesIncluded: boolean;
  status: "completed";
  createdAt: string;
  convertedAt?: string;
}

export interface AdminVaultMetrics {
  countryCode: "MZ" | "BR";
  currencyCode: "MZN" | "BRL";
  currencySymbol: "MT" | "R$";
  grossInflow: number; // Confirmed subscription payments in this currency
  conversionsIn: number; // Funds entering this vault from partner conversions
  conversionsOut: number; // Funds leaving this vault from partner conversions
  paidWithdrawalsAmount: number;
  processingWithdrawalsAmount: number;
  saldoDaCaixa: number; // Total vault balance: grossInflow + conversionsIn - conversionsOut - paidWithdrawalsAmount
  commPending24h: number;
  saldoDisponivelParceiros: number;
  saquesEmProcessamento: number;
  pertenceAosParceiros: number;
  parteDaPlataforma: number; // Net platform revenue: grossInflow - totalComissoesGeradas
  totalComissoesGeradas: number;
}

export interface PartnerSummary {
  partnerCode: string;
  partnerLink: string;
  saldoDisponivel: number;
  saldoPendente: number;
  saquesPendentes: number;
  totalGanho: number;
  saldoDisponivelMZN: number;
  saldoDisponivelBRL: number;
  saldoPendenteMZN: number;
  saldoPendenteBRL: number;
  saquesPendentesMZN: number;
  saquesPendentesBRL: number;
  totalGanhoMZN: number;
  totalGanhoBRL: number;
  comissoesRenovacaoMZN?: number;
  comissoesRenovacaoBRL?: number;
  totalConvertidoDeMZN?: number;
  totalConvertidoParaMZN?: number;
  totalConvertidoDeBRL?: number;
  totalConvertidoParaBRL?: number;
  conversionsCount?: number;
  clientesCadastrados: number; // Total de pessoas convidadas (contas criadas)
  clientesAtivados: number; // Total de convidados com 1ª assinatura paga concluída
  clientesAtivos: number;
  totalPrimeirasAssinaturas?: number;
  comissoesPrimeiraAssinatura?: number;
  renovacoes: number; // Total de renovações / posteriores
  comissoesRenovacao: number; // Total ganho em renovações (20%)
  hasUsedFirstReferralBonus?: boolean; // Kept as optional for backward compatibility
  nivel: PartnerLevel;
  proximoNivel: PartnerLevel | "Máximo";
  faltamParaProximoNivel: number;
  progressoPercentual: number;
  currency: string;
}

export interface Product {
  favorite?: boolean;
  priceHistory?: { oldPrice: number; newPrice: number; timestamp: number }[];
  deleted?: boolean;
  deletedAt?: number;
  id?: number;
  name: string;
  barcode?: string;
  quantity: number; // current physical quantity
  unit: string; // e.g., "kg", "unidade", "pacote"
  purchasePrice: number; // cost price (including per-unit acquisition expenses)
  sellingPrice: number; // selling price
  expense?: number; // optional acquisition expenses (transport, delivery, loading, etc.)
  baseInvestment?: number; // optional raw purchase amount without extra expenses
  minStock?: number; // minimum stock threshold for alerts
  bancaId?: string;
  operatorUid?: string;
  operatorName?: string;
  operatorPhone?: string;
  operatorRole?: string;
  updatedByMemberUid?: string;
  updatedByMemberName?: string;
  docId?: string;
  _docId?: string;
  appliedOpIds?: string[];
  updatedAt?: number;
  syncStatus?: "pending" | "synced" | "error" | "quota_exceeded";
  // The system calculates potential profit and current stock value dynamically
}

export interface SaleItem {
  productId: number;
  name: string;
  quantity: number;
  unit: string;
  purchasePrice: number;
  sellingPrice: number;
}

export interface Sale {
  deleted?: boolean;
  deletedAt?: number;
  id?: number;
  timestamp: Date; // date and time of sale
  items: SaleItem[];
  totalValue: number; // total value of the items (Venda Total)
  amountPaid: number; // amount actually received from customer
  amountOwed: number; // amount customer still owes (Dívida)
  trocoOwed: number; // amount we owe to customer (Troco Pendente)
  profitAllocated: number; // profit realized proportionally to amountPaid
  initialPaid?: number; // amount paid at the moment of sale creation
  initialProfit?: number; // profit realized at the moment of sale creation
  status: "fully_paid" | "partially_paid" | "full_debt";
  discount?: number; // optional discount applied to the sale
  customerName?: string;
  customerPhone?: string;
  dueDate?: Date;
  bancaId?: string;
  operatorUid?: string;
  operatorName?: string;
  operatorPhone?: string;
  operatorRole?: string;
  syncStatus?: "pending" | "synced" | "error" | "quota_exceeded";
  updatedAt?: number;
}

export interface Debt {
  deleted?: boolean;
  deletedAt?: number;
  id?: number;
  type: "cliente" | "minha" | "extra";
  customerName: string;
  customerPhone?: string; // optional
  totalAmount: number;
  amountPaid: number;
  dueDate?: Date;
  status: "pending" | "paid";
  reason?: string; // required for extra, description for troco or client debt
  saleId?: number; // link to sale if client debt
  timestamp: Date;
  debtCreatedAt?: Date; // immutable original creation date
  paidAt?: Date; // date when debt was settled
  items?: SaleItem[]; // products involved in this debt
  paymentHistory?: { id?: string; timestamp: Date; amountPaid: number; remaining: number }[];
  settledAt?: Date; // when the debt was fully paid/settled
  bancaId?: string;
  operatorUid?: string;
  operatorName?: string;
  operatorPhone?: string;
  operatorRole?: string;
  updatedAt?: number;
  syncStatus?: "pending" | "synced" | "error" | "quota_exceeded";
}

export interface FinancialMetrics {
  id?: number;
  availableBalance: number;
  totalProfit: number;
  workingCapital: number;
  updatedAt?: number;
  syncStatus?: "pending" | "synced" | "error" | "quota_exceeded";
  _isCloudWrite?: boolean;
}

export interface FinancialLog {
  id?: number;
  paymentId?: string; // Stable unique identifier for payment movements
  debtId?: number; // Linked debt ID
  timestamp: Date;
  paidAt?: Date; // Specific moment when payment was received
  debtCreatedAt?: Date; // Preserved original date when debt was created
  customerName?: string;
  type:
    | "venda"
    | "venda_parcial"
    | "pagamento_divida"
    | "deposito"
    | "saque"
    | "troco_pago"
    | "ajuste"
    | "reposicao_estoque";
  title: string;
  description: string;
  amount: number; // transaction amount (positive or negative)
  profitImpact: number; // visual impact on overall profit tracker
  balanceImpact: number; // visual impact on available balance tracker
  saleId?: number;
  items?: SaleItem[];
  replenishmentDetails?: {
    productId: number;
    productName: string;
    quantityAdded: number;
    unit: string;
    previousQuantity?: number;
    newQuantity?: number;
  };
  bancaId?: string;
  operatorUid?: string;
  operatorName?: string;
  operatorPhone?: string;
  operatorRole?: string;
  updatedAt?: number;
  syncStatus?: "pending" | "synced" | "error" | "quota_exceeded";
}

export interface DashboardStats {
  availableBalance: number;
  workingCapital: number; // availableBalance - totalProfit
  totalProfit: number;
}

export interface GeneratedDocument {
  id?: number;
  type:
    | "recibo_venda"
    | "extrato_movimentacoes"
    | "relatorio_vendas"
    | "relatorio_estoque"
    | "relatorio_dividas"
    | "fecho_caixa";
  number: string;
  timestamp: Date;
  period: string;
  dateRange?: { start?: string; end?: string };
  saleId?: number;
  data: any;
  bancaId?: string;
  updatedAt?: number;
  syncStatus?: "pending" | "synced" | "error" | "quota_exceeded";
}

export interface OnboardingQuestion {
  id: number;
  question: string;
  options: string[];
}

export type OutboxState =
  | "PENDING"
  | "IN_FLIGHT"
  | "SYNCED"
  | "RETRYABLE_ERROR"
  | "FATAL_ERROR"
  | "QUOTA_EXCEEDED"
  | "PERMISSION_ERROR";

export type SyncLogType =
  "outbox_state" | "firestore_response" | "firestore_snapshot" | "cloud_pull";
export type SyncLogCategory = "outbox" | "write" | "snapshot" | "pull";
export type SyncLogStatus = "success" | "error" | "warning" | "info";
export type SnapshotOrigin = "cache" | "server";

export interface SyncLogEntry {
  id?: number;
  timestamp: number;
  type: SyncLogType;
  category: SyncLogCategory;
  status: SyncLogStatus;
  collectionName?: string;
  docId?: string;
  operation?: "create" | "update" | "delete" | "read" | "snapshot" | "state_change" | "batch_write";
  outboxState?: OutboxState;
  origin?: SnapshotOrigin | "local" | "cloud";
  hasPendingWrites?: boolean;
  itemCount?: number;
  durationMs?: number;
  error?: string;
  errorCode?: string;
  details?: string;
  targetUid?: string;
  bancaId?: string;
}

export interface OutboxOperation {
  id?: number;
  operationId?: string; // Stable UUID/key for idempotency
  userId?: string;
  bancaId?: string;
  collection: string;
  docId: string; // Document ID to update in Firestore
  operation: "create" | "update" | "delete";
  payload: any;
  state?: OutboxState;
  attempts?: number;
  lastAttemptAt?: number;
  lastError?: string;
  timestamp: number;
  createdAt?: number;
}

export interface MemberPermissions {
  canSell: boolean; // Pode vender / registrar vendas (PDV)
  canViewStock: boolean; // Pode ver listagem de estoque
  canAddProduct: boolean; // Pode cadastrar novos produtos
  canEditProduct: boolean; // Pode editar preço e dados de produtos
  canDeleteProduct: boolean; // Pode excluir produtos do estoque
  canReplenishStock: boolean; // Pode repor estoque de mercadorias
  canAdjustStock: boolean; // Pode fazer ajustes / perdas de estoque
  canChangeStock?: boolean; // Compatibilidade legada
  canViewDebts: boolean; // Pode visualizar lista de dívidas e fiados
  canManageDebts: boolean; // Pode criar, aumentar e receber pagamentos de dívidas
  canCreateDebt?: boolean; // Compatibilidade legada
  canReceiveDebtPayment?: boolean; // Compatibilidade legada
  canViewProfit: boolean; // Pode visualizar lucros e relatórios financeiros
  canViewPotentialProfit: boolean; // Pode visualizar lucro unitário e previsto nos produtos e PDV
  canDeposit: boolean; // Pode registrar entradas e depósitos de caixa
  canWithdraw: boolean; // Pode registrar saques e retiradas de caixa
  canWithdrawDeposit?: boolean; // Compatibilidade legada
  canViewHistory: boolean; // Pode visualizar extrato e auditoria de caixa
  canEditSettings: boolean; // Pode editar dados da banca e configurações
  canManageMembers: boolean; // Pode convidar e gerenciar membros da equipa
}

export interface Banca {
  id: string; // "banca_{id}" ou uid
  name: string;
  ownerUid: string;
  ownerName: string;
  ownerPhone: string;
  ownerSubscriptionPlan?: string;
  ownerSubscriptionStatus?: string;
  ownerSubscriptionExpiresAt?: string;
  ownerHasActivePlan?: boolean;
  ownerCancellationReason?: string;
  lastCancellationReason?: string;
  lastCancelledAt?: string;
  country?: "MZ" | "BR";
  phone?: string;
  address?: string;
  taxId?: string;
  receiptMessage?: string;
  logoUrl?: string;
  identityColor?: string;
  ducmaCode?: string; // Código DUCMA associado à banca principal
  isPrimary?: boolean; // Verdadeiro se for a banca principal da conta
  createdAt: Date | string;
  updatedAt?: number;
  syncStatus?: "pending" | "synced";
}

export interface BancaMembership {
  id: string; // "mem_{bancaId}_{userUid}"
  bancaId: string;
  bancaName: string;
  userUid: string;
  userName: string;
  userPhone: string;
  userPhotoUrl?: string;
  bancaLogoUrl?: string;
  identityColor?: string;
  role: "owner" | "manager" | "employee";
  permissions: MemberPermissions;
  status: "active" | "invited" | "declined" | "suspended" | "removed";
  createdAt: Date | string;
  addedByUid?: string;
  addedByName?: string;
  ownerSubscriptionPlan?: string;
  ownerSubscriptionStatus?: string;
  ownerSubscriptionExpiresAt?: string;
  ownerHasActivePlan?: boolean;
  ownerCancellationReason?: string;
  lastCancellationReason?: string;
  updatedAt?: number;
  syncStatus?: "pending" | "synced";
}

export interface BancaInvitation {
  id: string; // "inv_{bancaId}_{timestamp}"
  bancaId: string;
  bancaName: string;
  ownerUid: string;
  ownerName: string;
  ownerPhone: string;
  targetPhone: string;
  targetUid?: string;
  targetName?: string;
  role: "employee" | "manager";
  permissions: MemberPermissions;
  status: "pending" | "accepted" | "declined" | "cancelled" | "expired";
  expiresAt?: string;
  ownerSubscriptionPlan?: string;
  ownerSubscriptionStatus?: string;
  ownerSubscriptionExpiresAt?: string;
  ownerHasActivePlan?: boolean;
  createdAt: Date | string;
  updatedAt?: number;
  syncStatus?: "pending" | "synced";
}

export interface OperatorAttribution {
  operatorUid?: string;
  operatorName?: string;
  operatorPhone?: string;
  operatorRole?: string;
  bancaId?: string;
}

// ==========================================
// SISTEMA DE LILAS — CRÉDITOS OPERACIONAIS
// ==========================================

export type LilasMovementType = "credit" | "debit" | "bonus" | "adjustment" | "initial";

export type LilasOperationType =
  | "sale"
  | "debt_create"
  | "debt_payment"
  | "purchase"
  | "reversal"
  | "transfer_sent"
  | "transfer_received"
  | "admin_grant"
  | "admin_assignment"
  | "owner_grant"
  | "manual_adjustment"
  | "bonus"
  | "system"
  | "initial";

export interface LilasMovement {
  id: string; // Ex: "lila_mov_{timestamp}_{random}"
  userUid: string; // UID do funcionário ou membro convidado
  type: LilasMovementType;
  amount: number; // Quantidade de Lilas (ex: 1, 0.5, 0.10)
  balanceBefore: number;
  balanceAfter: number;
  createdAt: string; // ISO string
  timestamp: number;
  operationType?: LilasOperationType;
  operationId?: string; // ID da venda, dívida ou transferência correspondente
  bancaId?: string;
  bancaName?: string;
  ownerUid?: string; // UID do proprietário da banca onde a operação ocorreu
  description: string;
  transferId?: string;
  counterpartName?: string;
  counterpartBancaName?: string;
  counterpartDucmaCode?: string;
  transferDirection?: "sent" | "received";
}

export interface DucmaCodeRecord {
  code: string; // Formato oficial: DUCMA-XXXXXX
  userUid: string;
  userName: string;
  primaryBancaId: string;
  primaryBancaName: string;
  createdAt: string;
  updatedAt?: string;
}

export interface DucmaRecipientInfo {
  ducmaCode: string;
  userUid: string;
  fullName: string;
  primaryBancaName: string;
  primaryBancaId: string;
}

export interface LilasTransfer {
  id: string; // trf_lilas_{timestamp}_{random}
  senderUid: string;
  senderName: string;
  senderDucmaCode: string;
  senderPrimaryBancaName: string;
  recipientUid: string;
  recipientName: string;
  recipientDucmaCode: string;
  recipientPrimaryBancaName: string;
  amount: number;
  status: "completed" | "failed";
  createdAt: string;
  timestamp: number;
}

export type LilasOperation =
  | "access_banca"
  | "product_create"
  | "product_edit"
  | "stock_increase"
  | "stock_decrease"
  | "product_delete"
  | "product_view"
  | "new_sale"
  | "create_debt"
  | "pay_debt";

export interface LilasReferenceRate {
  country: "MZ" | "BR";
  currency: "MT" | "R$";
  currencyCode: "MZN" | "BRL";
  rate: number; // 50 em MZ, 10 em BR
  formattedRate: string;
  label: string;
}

export interface LilasPurchaseReceipt {
  id: string;
  type: "lilas_purchase" | "subscription";
  userId: string;
  userName: string;
  userPhone?: string;
  userDucmaCode?: string;
  userCountry?: "MZ" | "BR";
  amount: number;
  currency: string;
  lilasAmount: number;
  referenceRate: number;
  paymentMethod: string;
  targetDetails?: string;
  status: "pending" | "confirmed" | "rejected" | "cancelled";
  receiptUrl?: string;
  receiptText?: string;
  transactionId?: string;
  credited?: boolean;
  aiVerified?: boolean;
  aiVerificationResult?: any;
  createdAt: string;
  timestamp: number;
  approvedAt?: string;
  approvedBy?: string;
  adminConfirmed?: boolean;
  adminConfirmedAt?: string;
  adminConfirmedBy?: string;
  rejectedReason?: string;
  rejectedAt?: string;
  rejectedBy?: string;
  cancelledReason?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  timeline?: Array<{
    timestamp: string;
    action: string;
    message?: string;
    actor?: string;
  }>;
}

export interface LilasAdminOperation {
  id: string;
  operationType:
    "direct_assignment" | "manual_confirmation" | "purchase_reversal" | "debt_adjustment";
  adminUid?: string;
  adminName?: string;
  targetUserUid: string;
  targetUserName: string;
  targetUserPhone?: string;
  targetUserCountry: "MZ" | "BR";
  assignedAmount?: number;
  debtCompensated?: number;
  netAvailableAdded?: number;
  revertedAmount?: number;
  debtCreated?: number;
  balanceBefore: number;
  balanceAfter: number;
  remainingDebt: number;
  monetaryEquivalent?: number;
  currency: "MT" | "R$";
  reason?: string;
  receiptId?: string;
  timestamp: number;
  createdAt: string;
}
