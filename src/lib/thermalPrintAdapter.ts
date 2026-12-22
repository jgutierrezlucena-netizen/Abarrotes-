import { formatDateTime, formatMoney } from './format';
import {
  buildQzPlainTextReceipt,
  loadQzTraySettings,
  printPlainTextWithQzTray,
  printVisualImageWithQzTray,
  renderVisualReceiptBase64,
} from './qzTray';
import { getReceiptColumns } from './receiptShare';
import {
  PAYMENT_LABELS,
  TAX_ID_LABEL_BY_COUNTRY,
  UNIT_LABELS,
  type Business,
  type PaperSize,
  type Sale,
  type TaxDocument,
  type TaxServiceConfig,
  type TerminalTransaction,
  type UserSettings,
} from '../types/pos';

export type ThermalPrintPlatform =
  | 'electron'
  | 'qz_tray'
  | 'android_apk'
  | 'android_rawbt'
  | 'browser';

export interface ThermalPrintJob {
  business: Business;
  sale: Sale;
  settings: UserSettings;
  taxConfig?: TaxServiceConfig | null;
  taxDoc?: TaxDocument | null;
  terminalTx?: TerminalTransaction | null;
}

export interface ThermalPrintResult {
  ok: boolean;
  adapterId: ThermalPrintPlatform;
  message: string;
  usedFallback?: boolean;
}

export interface ThermalPrintAdapter {
  id: ThermalPrintPlatform;
  name: string;
  platformLabel: string;
  recommendedPaper: string;
  isSilent: boolean;
  description: string;
  isAvailable: () => boolean;
  print: (job: ThermalPrintJob) => Promise<ThermalPrintResult>;
}

declare global {
  interface Window {
    electronAPI?: {
      printEscPos?: (payload: {
        bytes: number[];
        paperSize: PaperSize;
        copies: number;
      }) => Promise<{ ok: boolean; error?: string }>;
    };
    qz?: {
      websocket?: {
        isActive?: () => boolean;
        connect?: (opts?: Record<string, unknown>) => Promise<void>;
      };
      configs?: {
        create?: (printer: string, opts?: Record<string, unknown>) => unknown;
      };
      printers?: {
        getDefault?: () => Promise<string>;
        find?: (query?: string) => Promise<string | string[]>;
      };
      print?: (config: unknown, data: unknown[]) => Promise<void>;
    };
    AndroidPrinter?: {
      printRawBase64?: (
        base64: string,
        paperSize: PaperSize,
        copies: number
      ) => boolean | { ok: boolean; error?: string };
    };
    Capacitor?: {
      getPlatform?: () => string;
      isNativePlatform?: () => boolean;
    };
  }
}

function toAscii(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function wrapText(text: string, maxLen: number): string[] {
  const clean = toAscii(text).trim();
  if (!clean) return [''];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (word.length > maxLen) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxLen) {
        lines.push(word.slice(i, i + maxLen));
      }
      continue;
    }
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxLen && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function pairLine(left: string, right: string, cols: number): string {
  const l = toAscii(left);
  const r = toAscii(right);
  if (l.length + r.length + 1 <= cols) {
    return l + ' '.repeat(cols - l.length - r.length) + r;
  }
  const availableLeft = Math.max(1, cols - r.length - 1);
  return l.slice(0, availableLeft) + ' ' + r;
}

function centerLine(text: string, cols: number): string {
  const clean = toAscii(text).trim().slice(0, cols);
  const pad = Math.max(0, Math.floor((cols - clean.length) / 2));
  return ' '.repeat(pad) + clean;
}

/**
 * Generates an ESC/POS raw byte buffer sized to 32 columns (58 mm) or 48 columns (80 mm).
 * Compatible with Electron USB bridges, QZ Tray raw printing, Android Bluetooth APK WebView, and RawBT.
 */
export function buildEscPosReceiptBytes(job: ThermalPrintJob): Uint8Array {
  const { business, sale, settings, taxConfig, taxDoc, terminalTx } = job;
  const cols = getReceiptColumns(settings.paperSize);
  const divider = '-'.repeat(cols);
  const chunks: number[] = [];

  const pushBytes = (...values: number[]) => {
    for (const v of values) chunks.push(v);
  };
  const pushText = (text: string) => {
    const ascii = toAscii(text);
    for (let i = 0; i < ascii.length; i += 1) {
      chunks.push(ascii.charCodeAt(i));
    }
  };
  const pushLine = (text = '') => {
    pushText(text);
    pushBytes(0x0a);
  };

  const copies = Math.max(1, Math.min(5, settings.copies || 1));

  for (let copy = 0; copy < copies; copy += 1) {
    // Initialize printer
    pushBytes(0x1b, 0x40);
    // Optional emphasize / bold all
    if (settings.boldAll) pushBytes(0x1b, 0x45, 0x01);

    // Header
    pushBytes(0x1b, 0x61, 0x01); // center
    pushBytes(0x1b, 0x45, 0x01); // bold
    wrapText((business.ticketHeader || business.name).toUpperCase(), cols).forEach(pushLine);
    if (!settings.boldAll) pushBytes(0x1b, 0x45, 0x00);

    if (settings.showBusinessMeta && business.address) {
      wrapText(business.address, cols).forEach(pushLine);
    }
    if (settings.showBusinessMeta && business.phone) {
      pushLine(`Tel: ${business.phone}`);
    }
    if (settings.showBusinessMeta && taxConfig?.taxId) {
      pushLine(`${TAX_ID_LABEL_BY_COUNTRY[taxConfig.country]}: ${taxConfig.taxId}`);
    }

    pushBytes(0x1b, 0x61, 0x00); // left
    pushLine(divider);

    // Metadata
    pushLine(pairLine('Folio:', sale.folio, cols));
    pushLine(pairLine('Fecha:', formatDateTime(sale.createdAt), cols));
    pushLine(pairLine('Atendio:', sale.cashierName, cols));
    pushLine(pairLine('Pago:', PAYMENT_LABELS[sale.paymentMethod], cols));
    if (sale.customerName) {
      pushLine(pairLine('Cliente:', sale.customerName, cols));
    }
    if (terminalTx) {
      pushLine(pairLine('Terminal:', terminalTx.terminalName, cols));
      if (terminalTx.authCode || terminalTx.cardLast4) {
        const auth = `${terminalTx.authCode || 'OK'}${terminalTx.cardLast4 ? ` *${terminalTx.cardLast4}` : ''}`;
        pushLine(pairLine('Autorizacion:', auth, cols));
      }
    }
    if (taxDoc) {
      pushLine(pairLine(`Factura (${taxDoc.authority}):`, `${taxDoc.series}-${taxDoc.folio}`, cols));
    }
    if (sale.isDelivery) {
      pushLine(pairLine('Entrega:', 'DELIVERY / ENVIO', cols));
      if (sale.deliveryCustomerName) pushLine(`Cliente: ${sale.deliveryCustomerName}`);
      if (sale.deliveryCustomerPhone) pushLine(`Tel: ${sale.deliveryCustomerPhone}`);
      if (sale.deliveryAddress) {
        wrapText(`Dir: ${sale.deliveryAddress}`, cols).forEach(pushLine);
      }
    }
    if (sale.status === 'cancelada') {
      pushLine(centerLine('*** TICKET CANCELADO ***', cols));
      if (sale.cancelledByName) pushLine(`Por: ${sale.cancelledByName}`);
      if (sale.cancelReason) wrapText(`Motivo: ${sale.cancelReason}`, cols).forEach(pushLine);
    }

    pushLine(divider);
    pushBytes(0x1b, 0x45, 0x01);
    pushLine(pairLine('CANT / ARTICULO', 'IMPORTE', cols));
    if (!settings.boldAll) pushBytes(0x1b, 0x45, 0x00);

    // Items
    for (const item of sale.items) {
      const amt = formatMoney(item.subtotal, business.currency);
      const wrapped = wrapText(item.name, Math.max(12, cols - amt.length - 1));
      wrapped.forEach((line, idx) => {
        if (idx === 0) {
          pushLine(pairLine(line, amt, cols));
        } else {
          pushLine(line);
        }
      });
      pushLine(`  ${item.quantity} ${UNIT_LABELS[item.unit]} x ${formatMoney(item.unitPrice, business.currency)}`);
    }

    pushLine(divider);
    pushLine(pairLine('Subtotal', formatMoney(sale.subtotal, business.currency), cols));
    if (sale.discountAmount > 0) {
      pushLine(pairLine('Descuento', `-${formatMoney(sale.discountAmount, business.currency)}`, cols));
    }
    if (sale.taxAmount > 0) {
      pushLine(pairLine(`Impuesto (${business.taxRate}%)`, formatMoney(sale.taxAmount, business.currency), cols));
    }
    if (sale.isDelivery) {
      pushLine(pairLine('Delivery / Envio', formatMoney(sale.deliveryFee || 0, business.currency), cols));
    }

    pushBytes(0x1b, 0x45, 0x01);
    pushLine(pairLine('TOTAL', formatMoney(sale.total, business.currency), cols));
    if (!settings.boldAll) pushBytes(0x1b, 0x45, 0x00);

    if (sale.paymentMethod === 'fiado') {
      pushLine(centerLine('Cargado a cuenta corriente (Fiado)', cols));
    } else {
      pushLine(pairLine('Pagado', formatMoney(sale.amountPaid, business.currency), cols));
      if (sale.changeAmount > 0) {
        pushLine(pairLine('Cambio', formatMoney(sale.changeAmount, business.currency), cols));
      }
    }

    pushLine(divider);
    pushBytes(0x1b, 0x61, 0x01);
    wrapText(business.ticketFooter || 'Gracias por su compra!', cols).forEach(pushLine);
    pushLine('Emitido con CajaNube POS');
    pushBytes(0x1b, 0x64, 0x03); // feed 3 lines

    if (settings.openDrawer && copy === 0) {
      pushBytes(0x1b, 0x70, 0x00, 0x19, 0xfa);
    }
    if (settings.autoCut) {
      pushBytes(0x1d, 0x56, 0x42, 0x03);
    }
  }

  return new Uint8Array(chunks);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function buildRawBtHref(job: ThermalPrintJob): string {
  const bytes = buildEscPosReceiptBytes(job);
  return `rawbt:base64,${bytesToBase64(bytes)}`;
}

export function downloadEscPosReceiptBin(job: ThermalPrintJob): void {
  const bytes = buildEscPosReceiptBytes(job);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Ticket_${job.sale.folio}_${job.settings.paperSize}.bin`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function isAndroidPlatform(): boolean {
  if (typeof window !== 'undefined' && window.Capacitor?.getPlatform?.() === 'android') {
    return true;
  }
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent);
}

export function getDefaultPaperSizeForPlatform(): PaperSize {
  return isAndroidPlatform() ? '58mm' : '80mm';
}

export const ElectronUsbAdapter: ThermalPrintAdapter = {
  id: 'electron',
  name: 'Electron USB (PC)',
  platformLabel: 'PC · Electron IPC',
  recommendedPaper: '80 mm (48 cols)',
  isSilent: true,
  description: 'Envía comandos ESC/POS directamente por USB sin abrir el diálogo del navegador.',
  isAvailable: () =>
    typeof window !== 'undefined' && typeof window.electronAPI?.printEscPos === 'function',
  print: async (job) => {
    if (!window.electronAPI?.printEscPos) {
      return {
        ok: false,
        adapterId: 'electron',
        message: 'Puente Electron USB no detectado.',
        usedFallback: true,
      };
    }
    const bytes = buildEscPosReceiptBytes(job);
    const res = await window.electronAPI.printEscPos({
      bytes: Array.from(bytes),
      paperSize: job.settings.paperSize,
      copies: job.settings.copies || 1,
    });
    if (!res.ok) {
      return {
        ok: false,
        adapterId: 'electron',
        message: res.error || 'No se pudo imprimir en Electron USB.',
      };
    }
    return {
      ok: true,
      adapterId: 'electron',
      message: `Ticket enviado por Electron USB (${getReceiptColumns(job.settings.paperSize)} cols).`,
    };
  },
};

export const QzTrayAdapter: ThermalPrintAdapter = {
  id: 'qz_tray',
  name: 'QZ Tray (PC)',
  platformLabel: 'PC · USB / LAN (80 mm)',
  recommendedPaper: '80 mm (576 px / 48 cols)',
  isSilent: true,
  description:
    'Impresión silenciosa vía QZ Tray en imagen B/N de alto contraste (576 px) o texto plano ESC/POS (ISO-8859-1, 48 cols).',
  isAvailable: () => {
    if (typeof window === 'undefined' || isAndroidPlatform()) return false;
    const cfg = loadQzTraySettings();
    return cfg.enabled || Boolean(window.qz?.print);
  },
  print: async (job) => {
    const qzSettings = loadQzTraySettings();
    try {
      if (qzSettings.useVisualDesign) {
        const base64Png = await renderVisualReceiptBase64(job);
        const res = await printVisualImageWithQzTray(
          base64Png,
          qzSettings.printerName,
          job.settings.copies || 1
        );
        return {
          ok: true,
          adapterId: 'qz_tray',
          message: `Ticket enviado en diseño visual (576 px B/N) a "${res.printerName}" vía QZ Tray.`,
        };
      }
      const plainTicket = buildQzPlainTextReceipt(job);
      const res = await printPlainTextWithQzTray(plainTicket, qzSettings.printerName);
      return {
        ok: true,
        adapterId: 'qz_tray',
        message: `Ticket enviado en texto ESC/POS (ISO-8859-1, 48 cols) a "${res.printerName}" vía QZ Tray.`,
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'QZ Tray no está conectado.';
      return {
        ok: false,
        adapterId: 'qz_tray',
        usedFallback: true,
        message: `No se pudo conectar con QZ Tray (${detail}).`,
      };
    }
  },
};

export const AndroidBluetoothApkAdapter: ThermalPrintAdapter = {
  id: 'android_apk',
  name: 'Android Bluetooth (APK)',
  platformLabel: 'Android · WebView NAT',
  recommendedPaper: '58 mm (32 cols)',
  isSilent: true,
  description: 'Envía el ticket en Base64 al puente Bluetooth nativo del contenedor APK.',
  isAvailable: () =>
    typeof window !== 'undefined' &&
    typeof window.AndroidPrinter?.printRawBase64 === 'function',
  print: async (job) => {
    if (!window.AndroidPrinter?.printRawBase64) {
      return {
        ok: false,
        adapterId: 'android_apk',
        message: 'Puente Bluetooth Android no detectado.',
        usedFallback: true,
      };
    }
    const base64 = bytesToBase64(buildEscPosReceiptBytes(job));
    const res = window.AndroidPrinter.printRawBase64(
      base64,
      job.settings.paperSize,
      job.settings.copies || 1
    );
    const ok = typeof res === 'boolean' ? res : res.ok;
    if (!ok) {
      return {
        ok: false,
        adapterId: 'android_apk',
        message: (typeof res === 'object' && res.error) || 'Error en impresora Bluetooth Android.',
      };
    }
    return {
      ok: true,
      adapterId: 'android_apk',
      message: `Ticket enviado por Bluetooth Android (${getReceiptColumns(job.settings.paperSize)} cols).`,
    };
  },
};

export const AndroidRawBtAdapter: ThermalPrintAdapter = {
  id: 'android_rawbt',
  name: 'RawBT Bluetooth (Android)',
  platformLabel: 'Android · App RawBT',
  recommendedPaper: '58 mm (32 cols)',
  isSilent: false,
  description: 'Abre el enlace rawbt: con comandos ESC/POS para impresoras Bluetooth en Android.',
  isAvailable: () => isAndroidPlatform() && !AndroidBluetoothApkAdapter.isAvailable(),
  print: async (job) => {
    const href = buildRawBtHref(job);
    const link = document.createElement('a');
    link.href = href;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return {
      ok: true,
      adapterId: 'android_rawbt',
      message: 'Comprobante enviado a RawBT (Bluetooth 58 mm).',
    };
  },
};

export const BrowserPrintAdapter: ThermalPrintAdapter = {
  id: 'browser',
  name: 'Impresión del navegador',
  platformLabel: 'Web universal',
  recommendedPaper: '58 mm / 80 mm / A4',
  isSilent: false,
  description: 'Utiliza la vista de impresión nativa del sistema operativo (Ctrl+P).',
  isAvailable: () => typeof window !== 'undefined' && typeof window.print === 'function',
  print: async () => {
    window.print();
    return {
      ok: true,
      adapterId: 'browser',
      message: 'Diálogo de impresión abierto.',
    };
  },
};

export const THERMAL_PRINT_ADAPTERS: ThermalPrintAdapter[] = [
  ElectronUsbAdapter,
  QzTrayAdapter,
  AndroidBluetoothApkAdapter,
  AndroidRawBtAdapter,
  BrowserPrintAdapter,
];

export function getPrintAdaptersStatus() {
  return THERMAL_PRINT_ADAPTERS.map((adapter) => ({
    id: adapter.id,
    name: adapter.name,
    platformLabel: adapter.platformLabel,
    recommendedPaper: adapter.recommendedPaper,
    isSilent: adapter.isSilent,
    description: adapter.description,
    available: adapter.isAvailable(),
  }));
}

export function getRecommendedPrintAdapter(): ThermalPrintAdapter {
  if (isAndroidPlatform()) {
    if (AndroidBluetoothApkAdapter.isAvailable()) return AndroidBluetoothApkAdapter;
    if (AndroidRawBtAdapter.isAvailable()) return AndroidRawBtAdapter;
    return BrowserPrintAdapter;
  }
  const qzSettings = loadQzTraySettings();
  if (qzSettings.enabled) return QzTrayAdapter;
  if (ElectronUsbAdapter.isAvailable()) return ElectronUsbAdapter;
  return BrowserPrintAdapter;
}

export async function executeSilentOrBrowserPrint(
  job: ThermalPrintJob
): Promise<ThermalPrintResult> {
  const preferred = getRecommendedPrintAdapter();
  if (preferred.id === 'browser') {
    window.print();
    const qzSettings = loadQzTraySettings();
    const isDesktop = !isAndroidPlatform();
    return {
      ok: true,
      adapterId: 'browser',
      usedFallback: isDesktop && !qzSettings.enabled,
      message:
        isDesktop && !qzSettings.enabled
          ? 'QZ Tray está desactivado. Se abrió la impresión del sistema (window.print()) como respaldo.'
          : 'Diálogo de impresión del sistema abierto.',
    };
  }

  const result = await preferred.print(job);
  if (!result.ok) {
    window.print();
    return {
      ok: true,
      adapterId: 'browser',
      usedFallback: true,
      message: `${result.message} Se usó window.print() como respaldo.`,
    };
  }
  return result;
}
