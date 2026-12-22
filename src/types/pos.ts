export type BusinessCategoryMode = 'abarrotes' | 'ferreteria' | 'mixto' | 'otros';

export type MemberRole = 'admin' | 'gerente' | 'cajero' | 'almacenista';

export const SUPER_ADMIN_EMAIL = 'jgutierrezlucena@gmail.com';

export type DefaultProductCategory =
  | 'abarrotes'
  | 'ferreteria'
  | 'bebidas'
  | 'limpieza'
  | 'herramientas'
  | 'electrico'
  | 'plomeria'
  | 'papeleria'
  | 'farmacia'
  | 'otros';

export type ProductCategory = string;

export interface CategoryRecord {
  id: string;
  businessId: string;
  name: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SystemAdminRecord {
  uid: string;
  email: string;
  displayName: string;
  grantedBy: string;
  createdAt?: unknown;
}

export type ProductUnit = 'pza' | 'kg' | 'gr' | 'lt' | 'mt' | 'caja' | 'paq' | 'bulto' | 'par';

export type PaymentMethod = 'efectivo' | 'tarjeta' | 'transferencia' | 'fiado' | 'mixto';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  defaultBusinessId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Business {
  id: string;
  name: string;
  categoryMode: BusinessCategoryMode;
  currency: string;
  taxRate: number;
  ticketHeader: string;
  ticketFooter: string;
  address: string;
  phone: string;
  logoDataUrl?: string;
  ownerId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BusinessMember {
  uid: string;
  businessId: string;
  email: string;
  displayName: string;
  role: MemberRole;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BusinessInvite {
  id: string;
  businessId: string;
  businessName: string;
  email: string;
  role: MemberRole;
  status: 'pending' | 'accepted' | 'revoked';
  invitedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Product {
  id: string;
  businessId: string;
  barcode: string;
  sku: string;
  name: string;
  category: ProductCategory;
  subcategory?: string;
  unit: ProductUnit;
  costPrice: number;
  salePrice: number;
  wholesalePrice?: number;
  stock: number;
  minStock: number;
  supplier: string;
  active: boolean;
  orderNumber?: number;
  pendingSync?: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SaleLineItem {
  productId: string;
  barcode: string;
  name: string;
  unit: ProductUnit;
  category: ProductCategory;
  quantity: number;
  unitPrice: number;
  costPrice: number;
  subtotal: number;
}

export interface Sale {
  id: string;
  businessId: string;
  folio: string;
  cashSessionId: string;
  cashierUid: string;
  cashierName: string;
  paymentMethod: PaymentMethod;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  subtotal: number;
  taxAmount: number;
  discountAmount: number;
  total: number;
  amountPaid: number;
  changeAmount: number;
  itemCount: number;
  items: SaleLineItem[];
  notes: string;
  isDelivery?: boolean;
  deliveryFee?: number;
  deliveryAddress?: string;
  deliveryCustomerName?: string;
  deliveryCustomerPhone?: string;
  cancelledAt?: string;
  cancelledByUid?: string;
  cancelledByName?: string;
  cancelReason?: string;
  status: 'completada' | 'cancelada';
  dateKey: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CashSession {
  id: string;
  businessId: string;
  status: 'abierta' | 'cerrada';
  openedByUid: string;
  openedByName: string;
  openingAmount: number;
  expectedCash: number;
  countedCash: number;
  difference: number;
  totalSalesCash: number;
  totalSalesCard: number;
  totalSalesTransfer: number;
  totalSalesFiado?: number;
  totalSalesCount: number;
  totalDeposits: number;
  totalWithdrawals: number;
  closedByUid: string;
  closedByName: string;
  notes: string;
  openedAt?: unknown;
  closedAt: string;
  updatedAt?: unknown;
}

export interface CashMovement {
  id: string;
  businessId: string;
  sessionId: string;
  type: 'entrada' | 'salida';
  amount: number;
  reason: string;
  userUid: string;
  userName: string;
  createdAt?: unknown;
}

export interface BackupRecord {
  id: string;
  businessId: string;
  label: string;
  productCount: number;
  saleCount: number;
  totalSalesAmount: number;
  createdByUid: string;
  createdByName: string;
  source: 'automatico' | 'manual';
  createdAt?: unknown;
}

export const CATEGORY_LABELS: Record<string, string> = {
  abarrotes: 'Abarrotes',
  ferreteria: 'Ferretería',
  bebidas: 'Bebidas',
  limpieza: 'Limpieza',
  herramientas: 'Herramientas',
  electrico: 'Eléctrico',
  plomeria: 'Plomería',
  papeleria: 'Papelería',
  farmacia: 'Farmacia',
  otros: 'Otros',
};

export const UNIT_LABELS: Record<ProductUnit, string> = {
  pza: 'Pza',
  kg: 'Kg',
  gr: 'Gr',
  lt: 'Lt',
  mt: 'Mt',
  caja: 'Caja',
  paq: 'Paq',
  bulto: 'Bulto',
  par: 'Par',
};

export const ROLE_LABELS: Record<MemberRole, string> = {
  admin: 'Administrador',
  gerente: 'Gerente',
  cajero: 'Cajero',
  almacenista: 'Almacenista',
};

export const ROLE_DESCRIPTIONS: Record<MemberRole, string> = {
  admin: 'Acceso total: ventas, inventario, caja, reportes, usuarios, respaldos y configuración.',
  gerente: 'Ventas, inventario, caja, cancelaciones y reportes completos.',
  cajero: 'Punto de venta, escáner, tickets, control de caja y consulta de inventario.',
  almacenista: 'Alta, edición y control de existencias de inventario.',
};

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
  fiado: 'Fiado',
  mixto: 'Mixto',
};

export const MODE_LABELS: Record<BusinessCategoryMode, string> = {
  abarrotes: 'Abarrotes y Tienda',
  ferreteria: 'Ferretería y Materiales',
  mixto: 'Mixto (Abarrotes + Ferretería)',
  otros: 'Comercio General / Otros',
};

export type AppView =
  | 'pos'
  | 'inventory'
  | 'customers'
  | 'cash'
  | 'reports'
  | 'membership'
  | 'team'
  | 'settings';

export type MembershipPlan = 'basico' | 'estandar' | 'pro' | 'empresarial' | 'personalizado';
export type MembershipStatus = 'activa' | 'prueba' | 'por_vencer' | 'vencida' | 'suspendida';

export interface MembershipFeatures {
  scanner: boolean;
  thermalPrint: boolean;
  exports: boolean;
  offline: boolean;
  multiUser: boolean;
}

export interface UserMembership {
  uid: string;
  businessId: string;
  email: string;
  displayName: string;
  plan: MembershipPlan;
  status: MembershipStatus;
  startDate?: string;
  trialDays?: number;
  expiresAt: string;
  monthlyPrice: number;
  maxDevices: number;
  features: MembershipFeatures;
  notes: string;
  updatedBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const DEFAULT_TRIAL_DAYS = 3;

export type PaperSize = '58mm' | '80mm' | 'a4' | 'etiqueta_50x25';
export type TicketFontSize = 'pequeno' | 'normal' | 'grande' | 'extra_grande';
export type TicketFontFamily = 'mono' | 'sans';
export type PrintTone = 'suave' | 'normal' | 'oscuro' | 'ultra_oscuro';
export type PrintToneSound = 'silencio' | 'bip_corto' | 'doble_bip' | 'exito';
export type ScannerMode = 'hid' | 'serial' | 'camara';
export type ScannerSuffix = 'enter' | 'tab' | 'ninguno';
export type ScanToneSound = 'bip_agudo' | 'doble_bip' | 'campana' | 'suave' | 'silencio';

export interface UserSettings {
  uid: string;
  businessId: string;
  paperSize: PaperSize;
  fontSize: TicketFontSize;
  fontFamily: TicketFontFamily;
  printTone: PrintTone;
  boldAll: boolean;
  printToneSound: PrintToneSound;
  copies: number;
  autoCut: boolean;
  openDrawer: boolean;
  showBusinessMeta: boolean;
  showBarcodeFolio: boolean;
  selectedDriverId: string;
  scannerMode: ScannerMode;
  scannerSuffix: ScannerSuffix;
  scannerPrefixStrip: string;
  scannerBurstMs: number;
  scannerAutoAdd: boolean;
  scanTone: ScanToneSound;
  soundVolume: number;
  vibrateOnScan: boolean;
  updatedAt?: unknown;
}

export const DEFAULT_USER_SETTINGS = (uid: string, businessId: string): UserSettings => ({
  uid,
  businessId,
  paperSize: '80mm',
  fontSize: 'normal',
  fontFamily: 'mono',
  printTone: 'normal',
  boldAll: false,
  printToneSound: 'bip_corto',
  copies: 1,
  autoCut: true,
  openDrawer: false,
  showBusinessMeta: true,
  showBarcodeFolio: true,
  selectedDriverId: 'epson-tm',
  scannerMode: 'hid',
  scannerSuffix: 'enter',
  scannerPrefixStrip: '',
  scannerBurstMs: 120,
  scannerAutoAdd: true,
  scanTone: 'bip_agudo',
  soundVolume: 65,
  vibrateOnScan: true,
});

export const DEFAULT_MEMBERSHIP_FEATURES: MembershipFeatures = {
  scanner: true,
  thermalPrint: true,
  exports: true,
  offline: true,
  multiUser: true,
};

export const MEMBERSHIP_PLAN_LABELS: Record<MembershipPlan, string> = {
  basico: 'Básico',
  estandar: 'Estándar',
  pro: 'Pro Negocio',
  empresarial: 'Empresarial',
  personalizado: 'Personalizado',
};

export const MEMBERSHIP_PLAN_PRICES: Record<MembershipPlan, number> = {
  basico: 0,
  estandar: 199,
  pro: 349,
  empresarial: 599,
  personalizado: 0,
};

export const MEMBERSHIP_STATUS_LABELS: Record<MembershipStatus, string> = {
  activa: 'Activa',
  prueba: 'En prueba',
  por_vencer: 'Por vencer',
  vencida: 'Vencida',
  suspendida: 'Suspendida',
};

export const PAPER_SIZE_LABELS: Record<PaperSize, string> = {
  '58mm': '58 mm (Térmico compacto)',
  '80mm': '80 mm (Térmico estándar)',
  a4: 'Carta / A4 (Normal)',
  etiqueta_50x25: '50 × 25 mm (Etiqueta)',
};

export const FONT_SIZE_LABELS: Record<TicketFontSize, string> = {
  pequeno: 'Pequeña (9 px)',
  normal: 'Normal (11 px)',
  grande: 'Grande (13 px)',
  extra_grande: 'Extra grande (15 px)',
};

export const PRINT_TONE_LABELS: Record<PrintTone, string> = {
  suave: 'Suave (ahorro térmico)',
  normal: 'Normal',
  oscuro: 'Oscuro (alto contraste)',
  ultra_oscuro: 'Ultra oscuro (cabezal gastado)',
};

export const PRINT_TONE_SOUND_LABELS: Record<PrintToneSound, string> = {
  silencio: 'Silencio',
  bip_corto: 'Bip corto',
  doble_bip: 'Doble bip',
  exito: 'Tono de éxito',
};

export const SCAN_TONE_LABELS: Record<ScanToneSound, string> = {
  bip_agudo: 'Bip agudo (clásico)',
  doble_bip: 'Doble bip',
  campana: 'Campana',
  suave: 'Tono suave',
  silencio: 'Silencio',
};

export const SCANNER_MODE_LABELS: Record<ScannerMode, string> = {
  hid: 'USB / Bluetooth (Teclado HID)',
  serial: 'Serial / Web Serial API',
  camara: 'Cámara del dispositivo',
};

// --- Payment Terminals & Sync ---
export type TerminalProvider =
  | 'mercadopago'
  | 'clip'
  | 'stripe_terminal'
  | 'square'
  | 'sumup'
  | 'zettle'
  | 'verifone'
  | 'ingenico'
  | 'generico_usb';

export type TerminalConnectionType = 'nube_api' | 'bluetooth' | 'usb_serial' | 'wifi_lan';
export type TerminalStatus = 'conectada' | 'sincronizando' | 'desconectada' | 'error';

export interface PaymentTerminal {
  id: string;
  businessId: string;
  name: string;
  provider: TerminalProvider;
  connectionType: TerminalConnectionType;
  deviceId: string;
  endpointUrl: string;
  merchantRef: string;
  status: TerminalStatus;
  autoSyncSales: boolean;
  lastSyncAt: string;
  lastError: string;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type TerminalTxStatus = 'aprobado' | 'pendiente_sync' | 'rechazado' | 'cancelado';

export interface TerminalTransaction {
  id: string;
  businessId: string;
  terminalId: string;
  terminalName: string;
  provider: TerminalProvider;
  saleId: string;
  folio: string;
  amount: number;
  currency: string;
  status: TerminalTxStatus;
  authCode: string;
  cardLast4: string;
  cardBrand: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const TERMINAL_PROVIDER_LABELS: Record<TerminalProvider, string> = {
  mercadopago: 'Mercado Pago Point',
  clip: 'Clip (Plus / Pro / Total)',
  stripe_terminal: 'Stripe Terminal',
  square: 'Square Terminal / Reader',
  sumup: 'SumUp Air / Solo',
  zettle: 'PayPal Zettle',
  verifone: 'Verifone (USB / Red)',
  ingenico: 'Ingenico (USB / Red)',
  generico_usb: 'Lector genérico / Serial / LAN',
};

export const TERMINAL_CONNECTION_LABELS: Record<TerminalConnectionType, string> = {
  nube_api: 'Nube / API del proveedor',
  bluetooth: 'Bluetooth (Móvil / Tablet)',
  usb_serial: 'USB / Puerto Serial',
  wifi_lan: 'Wi‑Fi / Red local (IP)',
};

export const TERMINAL_STATUS_LABELS: Record<TerminalStatus, string> = {
  conectada: 'Conectada',
  sincronizando: 'Sincronizando',
  desconectada: 'Desconectada',
  error: 'Error de conexión',
};

export const TERMINAL_TX_STATUS_LABELS: Record<TerminalTxStatus, string> = {
  aprobado: 'Aprobado',
  pendiente_sync: 'Pendiente de sync',
  rechazado: 'Rechazado',
  cancelado: 'Cancelado',
};

// --- Tax Service / Electronic Invoicing ---
export type TaxCountry = 'MX' | 'CO' | 'PE' | 'CL' | 'AR' | 'EC' | 'ES' | 'OTRO';
export type TaxAuthority = 'SAT' | 'DIAN' | 'SUNAT' | 'SII' | 'AFIP' | 'SRI' | 'AEAT' | 'PERSONALIZADO';
export type TaxEnvironment = 'pruebas' | 'produccion';
export type TaxConnectionStatus = 'no_configurado' | 'configurado' | 'error';

export interface TaxServiceConfig {
  businessId: string;
  enabled: boolean;
  country: TaxCountry;
  authority: TaxAuthority;
  pacProvider: string;
  environment: TaxEnvironment;
  taxId: string;
  legalName: string;
  fiscalRegime: string;
  postalCode: string;
  defaultTaxRate: number;
  autoIssueInvoice: boolean;
  invoiceSeries: string;
  nextFolio: number;
  apiEndpoint: string;
  clientIdPublic: string;
  connectionStatus: TaxConnectionStatus;
  lastTestedAt: string;
  lastSyncAt: string;
  updatedBy: string;
  updatedAt?: unknown;
}

export type TaxDocumentStatus = 'pendiente_envio' | 'enviada' | 'timbrada' | 'error' | 'cancelada';

export interface TaxDocument {
  id: string;
  businessId: string;
  saleId: string;
  folio: string;
  series: string;
  authority: TaxAuthority;
  environment: TaxEnvironment;
  customerTaxId: string;
  customerName: string;
  customerEmail: string;
  subtotal: number;
  taxAmount: number;
  total: number;
  currency: string;
  status: TaxDocumentStatus;
  externalUuid: string;
  notes: string;
  dateKey: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const TAX_COUNTRY_LABELS: Record<TaxCountry, string> = {
  MX: 'México (SAT / CFDI 4.0)',
  CO: 'Colombia (DIAN)',
  PE: 'Perú (SUNAT)',
  CL: 'Chile (SII)',
  AR: 'Argentina (AFIP / ARCA)',
  EC: 'Ecuador (SRI)',
  ES: 'España (AEAT / Verifactu)',
  OTRO: 'Otro país / API personalizada',
};

export const TAX_COUNTRY_DEFAULT_AUTHORITY: Record<TaxCountry, TaxAuthority> = {
  MX: 'SAT',
  CO: 'DIAN',
  PE: 'SUNAT',
  CL: 'SII',
  AR: 'AFIP',
  EC: 'SRI',
  ES: 'AEAT',
  OTRO: 'PERSONALIZADO',
};

export const TAX_ID_LABEL_BY_COUNTRY: Record<TaxCountry, string> = {
  MX: 'RFC',
  CO: 'NIT',
  PE: 'RUC',
  CL: 'RUT',
  AR: 'CUIT',
  EC: 'RUC',
  ES: 'NIF / CIF',
  OTRO: 'ID Fiscal',
};

export const TAX_DOC_STATUS_LABELS: Record<TaxDocumentStatus, string> = {
  pendiente_envio: 'Pendiente de envío',
  enviada: 'Enviada al servicio',
  timbrada: 'Timbrada / Autorizada',
  error: 'Error',
  cancelada: 'Cancelada',
};

export const DEFAULT_TAX_CONFIG = (businessId: string, uid: string, taxRate = 0): TaxServiceConfig => ({
  businessId,
  enabled: false,
  country: 'MX',
  authority: 'SAT',
  pacProvider: '',
  environment: 'pruebas',
  taxId: '',
  legalName: '',
  fiscalRegime: '',
  postalCode: '',
  defaultTaxRate: taxRate,
  autoIssueInvoice: false,
  invoiceSeries: 'FA',
  nextFolio: 1,
  apiEndpoint: '',
  clientIdPublic: '',
  connectionStatus: 'no_configurado',
  lastTestedAt: '',
  lastSyncAt: '',
  updatedBy: uid,
});

// --- Customers & Fiado (Cuenta Corriente) ---
export interface Customer {
  id: string;
  businessId: string;
  name: string;
  phone: string;
  address: string;
  notes: string;
  creditLimit: number;
  pendingBalance: number;
  totalPurchases: number;
  purchaseCount: number;
  active: boolean;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CustomerPayment {
  id: string;
  businessId: string;
  customerId: string;
  customerName: string;
  amount: number;
  paymentMethod: 'efectivo' | 'tarjeta' | 'transferencia';
  cashSessionId: string;
  notes: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
}

// --- Simple Kardex / Stock Movements ---
export type StockMovementType =
  | 'entrada_compra'
  | 'merma'
  | 'ajuste_positivo'
  | 'ajuste_negativo';

export interface StockMovement {
  id: string;
  businessId: string;
  productId: string;
  productName: string;
  type: StockMovementType;
  quantity: number;
  previousStock: number;
  newStock: number;
  unitCost: number;
  supplier: string;
  reason: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
}

export const STOCK_MOVEMENT_LABELS: Record<StockMovementType, string> = {
  entrada_compra: 'Entrada (Compra)',
  merma: 'Merma / Daño',
  ajuste_positivo: 'Ajuste (+)',
  ajuste_negativo: 'Ajuste (-)',
};

