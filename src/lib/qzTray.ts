import { formatDateTime, formatMoney } from './format';
import {
  PAYMENT_LABELS,
  TAX_ID_LABEL_BY_COUNTRY,
  UNIT_LABELS,
  type Business,
  type Sale,
  type TaxDocument,
  type TaxServiceConfig,
  type TerminalTransaction,
  type UserSettings,
} from '../types/pos';

export const QZ_TRAY_SCRIPT_URL = 'https://cdn.jsdelivr.net/npm/qz-tray@2.2.4/qz-tray.js';
export const DEFAULT_QZ_PRINTER_NAME = 'POS-80(copy of 1)';
export const QZ_TRAY_COLUMNS = 48;

const QZ_SETTINGS_STORAGE_KEY = 'cajanube_qz_tray_settings_v1';

export interface QzTraySettings {
  enabled: boolean;
  printerName: string;
}

export function loadQzTraySettings(): QzTraySettings {
  try {
    const raw = localStorage.getItem(QZ_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { enabled: false, printerName: DEFAULT_QZ_PRINTER_NAME };
    }
    const parsed = JSON.parse(raw) as Partial<QzTraySettings>;
    const printerName =
      typeof parsed.printerName === 'string' && parsed.printerName.trim()
        ? parsed.printerName.trim().slice(0, 120)
        : DEFAULT_QZ_PRINTER_NAME;
    return {
      enabled: Boolean(parsed.enabled),
      printerName,
    };
  } catch {
    return { enabled: false, printerName: DEFAULT_QZ_PRINTER_NAME };
  }
}

export function saveQzTraySettings(next: QzTraySettings): QzTraySettings {
  const normalized: QzTraySettings = {
    enabled: Boolean(next.enabled),
    printerName: next.printerName.trim().slice(0, 120) || DEFAULT_QZ_PRINTER_NAME,
  };
  try {
    localStorage.setItem(QZ_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota errors
  }
  return normalized;
}

export interface QzGlobalApi {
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
}

function getQzGlobal(): QzGlobalApi | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { qz?: QzGlobalApi }).qz;
}

export async function ensureQzTrayLoaded(timeoutMs = 4500): Promise<QzGlobalApi> {
  const existing = getQzGlobal();
  if (existing?.websocket && existing?.printers && existing?.configs && existing?.print) {
    return existing;
  }

  if (typeof document === 'undefined') {
    throw new Error('QZ Tray no está disponible fuera del navegador o escritorio.');
  }

  await new Promise<void>((resolve, reject) => {
    const scriptSelector = `script[src="${QZ_TRAY_SCRIPT_URL}"]`;
    const found = document.querySelector<HTMLScriptElement>(scriptSelector);
    const timer = window.setTimeout(() => {
      reject(new Error('No se pudo cargar la librería de QZ Tray (verifica tu conexión a internet).'));
    }, timeoutMs);

    const finish = () => {
      window.clearTimeout(timer);
      if (getQzGlobal()?.websocket) {
        resolve();
      } else {
        reject(new Error('La librería de QZ Tray no respondió correctamente.'));
      }
    };

    if (found) {
      if (getQzGlobal()?.websocket) {
        window.clearTimeout(timer);
        resolve();
        return;
      }
      found.addEventListener('load', finish, { once: true });
      found.addEventListener(
        'error',
        () => {
          window.clearTimeout(timer);
          reject(new Error('No se pudo cargar qz-tray.js desde el CDN.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = QZ_TRAY_SCRIPT_URL;
    script.defer = true;
    script.onload = finish;
    script.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('No se pudo cargar qz-tray.js desde el CDN.'));
    };
    document.head.appendChild(script);
  });

  const loaded = getQzGlobal();
  if (!loaded) {
    throw new Error('QZ Tray no está inicializado.');
  }
  return loaded;
}

/**
 * Normalizes text to safe ISO-8859-1 (Latin-1) printable characters (0x20-0x7E, 0xA0-0xFF).
 */
function toIso88591(input: string): string {
  let out = '';
  for (const ch of input) {
    const code = ch.charCodeAt(0);
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      out += ch;
    } else if (ch === '—' || ch === '–') {
      out += '-';
    } else if (ch === '•') {
      out += '*';
    } else {
      const stripped = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const sCode = stripped.charCodeAt(0);
      out += sCode >= 0x20 && sCode <= 0x7e ? stripped : ' ';
    }
  }
  return out;
}

function wrapLines(text: string, cols: number): string[] {
  const clean = toIso88591(text).trim();
  if (!clean) return [''];
  const words = clean.split(/\s+/);
  const result: string[] = [];
  let current = '';
  for (const word of words) {
    if (word.length > cols) {
      if (current) {
        result.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += cols) {
        result.push(word.slice(i, i + cols));
      }
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > cols && current) {
      result.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) result.push(current);
  return result;
}

function pairLine(left: string, right: string, cols: number): string {
  const l = toIso88591(left);
  const r = toIso88591(right);
  if (l.length + r.length + 1 <= cols) {
    return l + ' '.repeat(cols - l.length - r.length) + r;
  }
  const maxLeft = Math.max(1, cols - r.length - 1);
  return `${l.slice(0, maxLeft)} ${r}`;
}

function centerLine(text: string, cols: number): string {
  const clean = toIso88591(text).trim().slice(0, cols);
  const pad = Math.max(0, Math.floor((cols - clean.length) / 2));
  return `${' '.repeat(pad)}${clean}`;
}

export function buildQzPlainTextReceipt(params: {
  business: Business;
  sale: Sale;
  settings: UserSettings;
  taxConfig?: TaxServiceConfig | null;
  taxDoc?: TaxDocument | null;
  terminalTx?: TerminalTransaction | null;
}): string {
  const { business, sale, settings, taxConfig, taxDoc, terminalTx } = params;
  const cols = QZ_TRAY_COLUMNS;
  const divider = '-'.repeat(cols);
  const copies = Math.max(1, Math.min(5, settings.copies || 1));
  const payloads: string[] = [];

  for (let copy = 0; copy < copies; copy += 1) {
    const lines: string[] = [];

    wrapLines((business.ticketHeader || business.name).toUpperCase(), cols).forEach((l) =>
      lines.push(centerLine(l, cols))
    );
    if (settings.showBusinessMeta && business.address) {
      wrapLines(business.address, cols).forEach((l) => lines.push(centerLine(l, cols)));
    }
    if (settings.showBusinessMeta && business.phone) {
      lines.push(centerLine(`Tel: ${business.phone}`, cols));
    }
    if (settings.showBusinessMeta && taxConfig?.taxId) {
      lines.push(
        centerLine(`${TAX_ID_LABEL_BY_COUNTRY[taxConfig.country]}: ${taxConfig.taxId}`, cols)
      );
    }

    lines.push(divider);
    lines.push(pairLine('Folio:', sale.folio, cols));
    lines.push(pairLine('Fecha:', formatDateTime(sale.createdAt), cols));
    lines.push(pairLine('Atendió:', sale.cashierName, cols));
    lines.push(pairLine('Pago:', PAYMENT_LABELS[sale.paymentMethod], cols));
    if (sale.customerName) {
      lines.push(pairLine('Cliente:', sale.customerName, cols));
    }
    if (terminalTx) {
      lines.push(pairLine('Terminal:', terminalTx.terminalName, cols));
      if (terminalTx.authCode || terminalTx.cardLast4) {
        const auth = `${terminalTx.authCode || 'OK'}${terminalTx.cardLast4 ? ` *${terminalTx.cardLast4}` : ''}`;
        lines.push(pairLine('Autorización:', auth, cols));
      }
    }
    if (taxDoc) {
      lines.push(pairLine(`Factura (${taxDoc.authority}):`, `${taxDoc.series}-${taxDoc.folio}`, cols));
    }
    if (sale.isDelivery) {
      lines.push(pairLine('Entrega:', 'DELIVERY / ENVÍO', cols));
      if (sale.deliveryCustomerName) lines.push(toIso88591(`Cliente: ${sale.deliveryCustomerName}`));
      if (sale.deliveryCustomerPhone) lines.push(toIso88591(`Tel: ${sale.deliveryCustomerPhone}`));
      if (sale.deliveryAddress) {
        wrapLines(`Dir: ${sale.deliveryAddress}`, cols).forEach((l) => lines.push(l));
      }
    }
    if (sale.status === 'cancelada') {
      lines.push(centerLine('*** TICKET CANCELADO ***', cols));
      if (sale.cancelledByName) lines.push(toIso88591(`Por: ${sale.cancelledByName}`));
      if (sale.cancelReason) {
        wrapLines(`Motivo: ${sale.cancelReason}`, cols).forEach((l) => lines.push(l));
      }
    }

    lines.push(divider);
    lines.push(pairLine('CANT / ARTÍCULO', 'IMPORTE', cols));

    for (const item of sale.items) {
      const amt = formatMoney(item.subtotal, business.currency);
      const wrapped = wrapLines(item.name, Math.max(12, cols - amt.length - 1));
      wrapped.forEach((w, idx) => {
        if (idx === 0) {
          lines.push(pairLine(w, amt, cols));
        } else {
          lines.push(w);
        }
      });
      lines.push(
        toIso88591(
          `  ${item.quantity} ${UNIT_LABELS[item.unit]} x ${formatMoney(item.unitPrice, business.currency)}`
        )
      );
    }

    lines.push(divider);
    lines.push(pairLine('Subtotal', formatMoney(sale.subtotal, business.currency), cols));
    if (sale.discountAmount > 0) {
      lines.push(
        pairLine('Descuento', `-${formatMoney(sale.discountAmount, business.currency)}`, cols)
      );
    }
    if (sale.taxAmount > 0) {
      lines.push(
        pairLine(
          `Impuesto (${business.taxRate}%)`,
          formatMoney(sale.taxAmount, business.currency),
          cols
        )
      );
    }
    if (sale.isDelivery) {
      lines.push(
        pairLine('Delivery / Envío', formatMoney(sale.deliveryFee || 0, business.currency), cols)
      );
    }
    lines.push(pairLine('TOTAL', formatMoney(sale.total, business.currency), cols));

    if (sale.paymentMethod === 'fiado') {
      lines.push(centerLine('Cargado a cuenta corriente (Fiado)', cols));
    } else {
      lines.push(pairLine('Pagado', formatMoney(sale.amountPaid, business.currency), cols));
      if (sale.changeAmount > 0) {
        lines.push(pairLine('Cambio', formatMoney(sale.changeAmount, business.currency), cols));
      }
    }

    lines.push(divider);
    wrapLines(business.ticketFooter || '¡Gracias por su compra!', cols).forEach((l) =>
      lines.push(centerLine(l, cols))
    );
    lines.push(centerLine('Emitido con CajaNube POS', cols));

    const drawerCmd = settings.openDrawer && copy === 0 ? '\x1B\x70\x00\x19\xFA' : '';
    const cutCmd = '\x1D\x56\x00';
    payloads.push(`\x1B\x40${lines.join('\n')}\n\n\n\n${drawerCmd}${cutCmd}`);
  }

  return payloads.join('');
}

export function buildQzTestTicketText(businessName: string, printerName: string): string {
  const cols = QZ_TRAY_COLUMNS;
  const divider = '-'.repeat(cols);
  const nowStr = new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(new Date());

  const lines = [
    centerLine((businessName || 'CAJANUBE POS').toUpperCase(), cols),
    centerLine('PRUEBA DE IMPRESIÓN QZ TRAY', cols),
    divider,
    pairLine('Impresora:', printerName || DEFAULT_QZ_PRINTER_NAME, cols),
    pairLine('Ancho:', '80 mm (48 columnas)', cols),
    pairLine('Codificación:', 'ISO-8859-1', cols),
    pairLine('Fecha:', nowStr, cols),
    divider,
    pairLine('Martillo 16 oz', '$145.00', cols),
    pairLine('Leche entera 1 L', '$28.00', cols),
    divider,
    pairLine('TOTAL PRUEBA', '$173.00', cols),
    divider,
    centerLine('Caracteres: á é í ó ú ñ Ñ ¡ ¿', cols),
    centerLine('Conexión directa silenciosa OK', cols),
  ];

  return `\x1B\x40${lines.join('\n')}\n\n\n\n\x1D\x56\x00`;
}

async function resolveTargetPrinter(qz: QzGlobalApi, configuredName: string): Promise<string> {
  const trimmed = configuredName.trim();
  if (trimmed && qz.printers?.find) {
    try {
      const found = await qz.printers.find(trimmed);
      if (typeof found === 'string' && found.trim()) {
        return found.trim();
      }
      if (Array.isArray(found) && found.length > 0 && typeof found[0] === 'string') {
        return found[0];
      }
    } catch {
      // Configured printer not matched; fall back to default printer
    }
  }

  if (qz.printers?.getDefault) {
    const def = await qz.printers.getDefault();
    if (typeof def === 'string' && def.trim()) {
      return def.trim();
    }
  }

  throw new Error('No se encontró ninguna impresora configurada ni predeterminada en QZ Tray.');
}

export async function printPlainTextWithQzTray(
  plainEscPosPayload: string,
  configuredPrinterName?: string
): Promise<{ printerName: string }> {
  const qz = await ensureQzTrayLoaded();

  if (!qz.websocket?.connect || !qz.configs?.create || !qz.print) {
    throw new Error('La API de QZ Tray no está completa en esta ventana.');
  }

  const active = qz.websocket.isActive ? qz.websocket.isActive() : false;
  if (!active) {
    await qz.websocket.connect();
  }

  const settings = loadQzTraySettings();
  const targetPrinter = await resolveTargetPrinter(
    qz,
    configuredPrinterName ?? settings.printerName
  );

  const config = qz.configs.create(targetPrinter, {
    encoding: 'ISO-8859-1',
  });

  await qz.print(config, [
    {
      type: 'raw',
      format: 'command',
      flavor: 'plain',
      data: plainEscPosPayload,
    },
  ]);

  return { printerName: targetPrinter };
}
