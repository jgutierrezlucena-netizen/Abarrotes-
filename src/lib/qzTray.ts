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
export const QZ_VISUAL_WIDTH_80MM = 576;
export const QZ_VISUAL_WIDTH_58MM = 384;

const QZ_SETTINGS_STORAGE_KEY = 'cajanube_qz_tray_settings_v1';

export interface QzTraySettings {
  enabled: boolean;
  printerName: string;
  useVisualDesign: boolean;
}

export function loadQzTraySettings(): QzTraySettings {
  try {
    const raw = localStorage.getItem(QZ_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return {
        enabled: false,
        printerName: DEFAULT_QZ_PRINTER_NAME,
        useVisualDesign: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<QzTraySettings>;
    const printerName =
      typeof parsed.printerName === 'string' && parsed.printerName.trim()
        ? parsed.printerName.trim().slice(0, 120)
        : DEFAULT_QZ_PRINTER_NAME;
    return {
      enabled: Boolean(parsed.enabled),
      printerName,
      useVisualDesign:
        typeof parsed.useVisualDesign === 'boolean' ? parsed.useVisualDesign : true,
    };
  } catch {
    return {
      enabled: false,
      printerName: DEFAULT_QZ_PRINTER_NAME,
      useVisualDesign: true,
    };
  }
}

export function saveQzTraySettings(next: QzTraySettings): QzTraySettings {
  const normalized: QzTraySettings = {
    enabled: Boolean(next.enabled),
    printerName: next.printerName.trim().slice(0, 120) || DEFAULT_QZ_PRINTER_NAME,
    useVisualDesign: Boolean(next.useVisualDesign),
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
      reject(
        new Error('No se pudo cargar la librería de QZ Tray (verifica tu conexión a internet).')
      );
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

const ESC_POS_PLAIN_INIT = '\x1B\x40\x1B\x45\x01\x1B\x47\x01';
const ESC_POS_PLAIN_CUT = '\x1D\x56\x00';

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
    payloads.push(
      `${ESC_POS_PLAIN_INIT}${lines.join('\n')}\n\n\n\n${drawerCmd}${ESC_POS_PLAIN_CUT}`
    );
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
    pairLine('Modo:', 'Texto ESC/POS negrita + doble pasada', cols),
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

  return `${ESC_POS_PLAIN_INIT}${lines.join('\n')}\n\n\n\n${ESC_POS_PLAIN_CUT}`;
}

interface VisualRow {
  kind: 'text' | 'divider' | 'spacer' | 'barcode' | 'logo';
  text?: string;
  right?: string;
  center?: boolean;
  fontSize?: number;
  bold?: boolean;
  extraBold?: boolean;
  gapAfter?: number;
  barcodeValue?: string;
  image?: HTMLImageElement;
}

function getVisualFontSpec(settings: UserSettings) {
  const width =
    settings.paperSize === '58mm' || settings.paperSize === 'etiqueta_50x25'
      ? QZ_VISUAL_WIDTH_58MM
      : QZ_VISUAL_WIDTH_80MM;

  const baseSize =
    settings.fontSize === 'pequeno'
      ? 18
      : settings.fontSize === 'normal'
      ? 21
      : settings.fontSize === 'grande'
      ? 24
      : 27;

  const family =
    settings.fontFamily === 'sans'
      ? '"Plus Jakarta Sans", Arial, Helvetica, sans-serif'
      : '"JetBrains Mono", "Courier New", Consolas, monospace';

  const marginX =
    settings.paperSize === 'etiqueta_50x25' ? 14 : settings.paperSize === '58mm' ? 16 : 22;
  const marginY = settings.paperSize === 'etiqueta_50x25' ? 16 : 24;

  const toneDarkBoost =
    settings.printTone === 'suave'
      ? 0
      : settings.printTone === 'normal'
      ? 1
      : settings.printTone === 'oscuro'
      ? 2
      : 3;

  const bwThreshold =
    settings.printTone === 'suave'
      ? 130
      : settings.printTone === 'normal'
      ? 175
      : settings.printTone === 'oscuro'
      ? 210
      : 232;

  const defaultWeight =
    settings.boldAll || settings.printTone === 'oscuro' || settings.printTone === 'ultra_oscuro'
      ? '700'
      : '600';

  const strokeReinforcePx =
    settings.boldAll && settings.printTone === 'ultra_oscuro'
      ? 0.9
      : settings.boldAll || settings.printTone === 'ultra_oscuro'
      ? 0.65
      : settings.printTone === 'oscuro'
      ? 0.4
      : 0;

  return {
    width,
    baseSize,
    family,
    marginX,
    marginY,
    toneDarkBoost,
    bwThreshold,
    defaultWeight,
    strokeReinforcePx,
  };
}

function wrapVisualCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = text.trim();
  if (!clean) return [''];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else if (ctx.measureText(word).width > maxWidth && !current) {
      let slice = '';
      for (const ch of word) {
        if (ctx.measureText(slice + ch).width > maxWidth && slice) {
          lines.push(slice);
          slice = ch;
        } else {
          slice += ch;
        }
      }
      current = slice;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function binarizeCanvasToHighContrastBW(canvas: HTMLCanvasElement, threshold: number): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;

  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3];
    if (alpha < 20) {
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = 255;
      continue;
    }
    const luminance = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const value = luminance < threshold ? 0 : 255;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
    data[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
}

function renderVisualRowsToBase64(rows: VisualRow[], settings: UserSettings): string {
  const spec = getVisualFontSpec(settings);
  const lineGap = Math.max(7, Math.round(spec.baseSize * 0.38));

  let totalHeight = spec.marginY * 2 + 12;
  for (const row of rows) {
    if (row.kind === 'divider') {
      totalHeight += 20;
    } else if (row.kind === 'spacer') {
      totalHeight += row.gapAfter ?? 12;
    } else if (row.kind === 'barcode') {
      totalHeight += 76;
    } else if (row.kind === 'logo' && row.image) {
      const maxLogoW = Math.min(240, spec.width - spec.marginX * 2);
      const scale = Math.min(1, maxLogoW / Math.max(1, row.image.width), 92 / Math.max(1, row.image.height));
      totalHeight += Math.round(row.image.height * scale) + 14;
    } else {
      const sz = row.fontSize || spec.baseSize;
      totalHeight += sz + (row.gapAfter ?? lineGap);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = spec.width;
  canvas.height = Math.max(160, totalHeight);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible para renderizar ticket visual.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let y = spec.marginY;

  for (const row of rows) {
    if (row.kind === 'logo' && row.image) {
      const maxLogoW = Math.min(240, spec.width - spec.marginX * 2);
      const scale = Math.min(
        1,
        maxLogoW / Math.max(1, row.image.width),
        92 / Math.max(1, row.image.height)
      );
      const drawW = Math.round(row.image.width * scale);
      const drawH = Math.round(row.image.height * scale);
      ctx.drawImage(row.image, Math.round((spec.width - drawW) / 2), y, drawW, drawH);
      y += drawH + 14;
      continue;
    }

    if (row.kind === 'divider') {
      ctx.save();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = spec.toneDarkBoost >= 2 ? 2.5 : 2;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      ctx.moveTo(spec.marginX, y + 8);
      ctx.lineTo(spec.width - spec.marginX, y + 8);
      ctx.stroke();
      ctx.restore();
      y += 20;
      continue;
    }

    if (row.kind === 'spacer') {
      y += row.gapAfter ?? 12;
      continue;
    }

    if (row.kind === 'barcode' && row.barcodeValue) {
      const bars = row.barcodeValue.split('').flatMap((ch) => {
        const code = ch.charCodeAt(0);
        return [
          { w: ((code % 3) + 1) * 2, dark: true },
          { w: (((code >> 1) % 2) + 1) * 2, dark: false },
          { w: (((code >> 2) % 2) + 1) * 2, dark: true },
        ];
      });
      const slice = bars.slice(0, 48);
      const totalBarW = slice.reduce((acc, b) => acc + b.w, 0);
      let bx = Math.round((spec.width - totalBarW) / 2);
      ctx.fillStyle = '#000000';
      for (const b of slice) {
        if (b.dark) {
          ctx.fillRect(bx, y + 4, b.w, 42);
        }
        bx += b.w;
      }
      ctx.font = `700 ${Math.max(15, spec.baseSize - 4)}px ${spec.family}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(row.barcodeValue, spec.width / 2, y + 50);
      y += 76;
      continue;
    }

    const sz = row.fontSize || spec.baseSize;
    const isBold = Boolean(row.bold || row.extraBold || settings.boldAll);
    const weight = row.extraBold ? '800' : isBold ? '700' : spec.defaultWeight;
    ctx.font = `${weight} ${sz}px ${spec.family}`;
    ctx.fillStyle = '#000000';
    ctx.strokeStyle = '#000000';
    ctx.textBaseline = 'top';

    const drawTextWithThickness = (text: string, x: number, ty: number) => {
      ctx.fillText(text, x, ty);
      const extraWidth = row.extraBold ? Math.max(0.65, spec.strokeReinforcePx) : spec.strokeReinforcePx;
      if (extraWidth > 0) {
        ctx.lineWidth = extraWidth;
        ctx.strokeText(text, x, ty);
      }
    };

    if (row.center) {
      ctx.textAlign = 'center';
      drawTextWithThickness(row.text || '', spec.width / 2, y);
    } else {
      ctx.textAlign = 'left';
      drawTextWithThickness(row.text || '', spec.marginX, y);
      if (row.right) {
        ctx.textAlign = 'right';
        drawTextWithThickness(row.right, spec.width - spec.marginX, y);
      }
    }

    y += sz + (row.gapAfter ?? lineGap);
  }

  binarizeCanvasToHighContrastBW(canvas, spec.bwThreshold);

  const dataUrl = canvas.toDataURL('image/png');
  return dataUrl.replace(/^data:image\/png;base64,/, '');
}

export async function renderVisualReceiptBase64(params: {
  business: Business;
  sale: Sale;
  settings: UserSettings;
  taxConfig?: TaxServiceConfig | null;
  taxDoc?: TaxDocument | null;
  terminalTx?: TerminalTransaction | null;
}): Promise<string> {
  const { business, sale, settings, taxConfig, taxDoc, terminalTx } = params;
  const spec = getVisualFontSpec(settings);
  const contentWidth = spec.width - spec.marginX * 2;

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas no disponible para renderizar ticket.');

  const rows: VisualRow[] = [];

  if (business.logoDataUrl) {
    const logoImg = await loadImageElement(business.logoDataUrl);
    if (logoImg) {
      rows.push({ kind: 'logo', image: logoImg });
    }
  }

  const titleSize = spec.baseSize + 6;
  mctx.font = `800 ${titleSize}px ${spec.family}`;
  wrapVisualCanvasText(mctx, (business.ticketHeader || business.name).toUpperCase(), contentWidth).forEach(
    (line) => {
      rows.push({
        kind: 'text',
        text: line,
        center: true,
        fontSize: titleSize,
        extraBold: true,
        gapAfter: 6,
      });
    }
  );

  const metaSize = Math.max(15, spec.baseSize - 3);
  mctx.font = `${spec.defaultWeight} ${metaSize}px ${spec.family}`;
  if (settings.showBusinessMeta && business.address) {
    wrapVisualCanvasText(mctx, business.address, contentWidth).forEach((line) => {
      rows.push({ kind: 'text', text: line, center: true, fontSize: metaSize, gapAfter: 5 });
    });
  }
  if (settings.showBusinessMeta && business.phone) {
    rows.push({
      kind: 'text',
      text: `Tel: ${business.phone}`,
      center: true,
      fontSize: metaSize,
      gapAfter: 5,
    });
  }
  if (settings.showBusinessMeta && taxConfig?.taxId) {
    rows.push({
      kind: 'text',
      text: `${TAX_ID_LABEL_BY_COUNTRY[taxConfig.country]}: ${taxConfig.taxId}`,
      center: true,
      fontSize: metaSize,
      bold: true,
      gapAfter: 5,
    });
  }

  rows.push({ kind: 'divider' });

  const infoSize = Math.max(16, spec.baseSize - 2);
  rows.push({ kind: 'text', text: 'Folio:', right: sale.folio, fontSize: infoSize, bold: true });
  rows.push({ kind: 'text', text: 'Fecha:', right: formatDateTime(sale.createdAt), fontSize: infoSize });
  rows.push({
    kind: 'text',
    text: 'Atendió:',
    right: sale.cashierName.slice(0, 24),
    fontSize: infoSize,
  });
  rows.push({
    kind: 'text',
    text: 'Pago:',
    right: PAYMENT_LABELS[sale.paymentMethod],
    fontSize: infoSize,
    bold: true,
  });
  if (sale.customerName) {
    rows.push({
      kind: 'text',
      text: 'Cliente:',
      right: sale.customerName.slice(0, 24),
      fontSize: infoSize,
    });
  }
  if (terminalTx) {
    rows.push({
      kind: 'text',
      text: 'Terminal:',
      right: terminalTx.terminalName.slice(0, 22),
      fontSize: infoSize,
    });
    if (terminalTx.authCode || terminalTx.cardLast4) {
      const auth = `${terminalTx.authCode || 'OK'}${terminalTx.cardLast4 ? ` *${terminalTx.cardLast4}` : ''}`;
      rows.push({ kind: 'text', text: 'Autorización:', right: auth, fontSize: infoSize });
    }
  }
  if (taxDoc) {
    rows.push({
      kind: 'text',
      text: `Factura (${taxDoc.authority}):`,
      right: `${taxDoc.series}-${taxDoc.folio}`,
      fontSize: infoSize,
    });
  }
  if (sale.isDelivery) {
    rows.push({ kind: 'text', text: 'Entrega:', right: 'DELIVERY', fontSize: infoSize, bold: true });
    if (sale.deliveryCustomerName) {
      rows.push({ kind: 'text', text: `Cliente: ${sale.deliveryCustomerName}`, fontSize: infoSize });
    }
    if (sale.deliveryCustomerPhone) {
      rows.push({ kind: 'text', text: `Tel: ${sale.deliveryCustomerPhone}`, fontSize: infoSize });
    }
    if (sale.deliveryAddress) {
      mctx.font = `${spec.defaultWeight} ${infoSize}px ${spec.family}`;
      wrapVisualCanvasText(mctx, `Dir: ${sale.deliveryAddress}`, contentWidth).forEach((line) =>
        rows.push({ kind: 'text', text: line, fontSize: infoSize })
      );
    }
  }
  if (sale.status === 'cancelada') {
    rows.push({
      kind: 'text',
      text: '*** TICKET CANCELADO ***',
      center: true,
      fontSize: spec.baseSize,
      extraBold: true,
    });
  }

  rows.push({ kind: 'divider' });
  rows.push({
    kind: 'text',
    text: 'CANT / ARTÍCULO',
    right: 'IMPORTE',
    fontSize: infoSize,
    bold: true,
    gapAfter: 10,
  });

  for (const item of sale.items) {
    const amt = formatMoney(item.subtotal, business.currency);
    mctx.font = `700 ${spec.baseSize}px ${spec.family}`;
    const amtWidth = mctx.measureText(amt).width + 18;
    const itemNameLines = wrapVisualCanvasText(mctx, item.name, Math.max(180, contentWidth - amtWidth));

    itemNameLines.forEach((line, idx) => {
      rows.push({
        kind: 'text',
        text: line,
        right: idx === 0 ? amt : undefined,
        fontSize: spec.baseSize,
        bold: idx === 0,
        gapAfter: 4,
      });
    });

    rows.push({
      kind: 'text',
      text: `  ${item.quantity} ${UNIT_LABELS[item.unit]} x ${formatMoney(item.unitPrice, business.currency)}`,
      fontSize: Math.max(15, spec.baseSize - 3),
      gapAfter: 9,
    });
  }

  rows.push({ kind: 'divider' });
  rows.push({
    kind: 'text',
    text: 'Subtotal',
    right: formatMoney(sale.subtotal, business.currency),
    fontSize: infoSize,
  });
  if (sale.discountAmount > 0) {
    rows.push({
      kind: 'text',
      text: 'Descuento',
      right: `-${formatMoney(sale.discountAmount, business.currency)}`,
      fontSize: infoSize,
    });
  }
  if (sale.taxAmount > 0) {
    rows.push({
      kind: 'text',
      text: `Impuesto (${business.taxRate}%)`,
      right: formatMoney(sale.taxAmount, business.currency),
      fontSize: infoSize,
    });
  }
  if (sale.isDelivery) {
    rows.push({
      kind: 'text',
      text: 'Delivery / Envío',
      right: formatMoney(sale.deliveryFee || 0, business.currency),
      fontSize: infoSize,
    });
  }

  const totalSize = spec.baseSize + 7;
  rows.push({ kind: 'spacer', gapAfter: 4 });
  rows.push({
    kind: 'text',
    text: 'TOTAL',
    right: formatMoney(sale.total, business.currency),
    fontSize: totalSize,
    extraBold: true,
    gapAfter: 10,
  });

  if (sale.paymentMethod === 'fiado') {
    rows.push({
      kind: 'text',
      text: 'Cargado a cuenta corriente (Fiado)',
      center: true,
      fontSize: metaSize,
      bold: true,
    });
  } else {
    rows.push({
      kind: 'text',
      text: 'Pagado',
      right: formatMoney(sale.amountPaid, business.currency),
      fontSize: infoSize,
    });
    if (sale.changeAmount > 0) {
      rows.push({
        kind: 'text',
        text: 'Cambio',
        right: formatMoney(sale.changeAmount, business.currency),
        fontSize: infoSize,
        bold: true,
      });
    }
  }

  rows.push({ kind: 'divider' });
  mctx.font = `${spec.defaultWeight} ${metaSize}px ${spec.family}`;
  wrapVisualCanvasText(mctx, business.ticketFooter || '¡Gracias por su compra!', contentWidth).forEach(
    (line) => rows.push({ kind: 'text', text: line, center: true, fontSize: metaSize, gapAfter: 6 })
  );

  if (settings.showBarcodeFolio) {
    rows.push({ kind: 'barcode', barcodeValue: sale.folio });
  }

  rows.push({
    kind: 'text',
    text: 'Emitido con CajaNube POS',
    center: true,
    fontSize: Math.max(14, spec.baseSize - 5),
    gapAfter: 10,
  });

  return renderVisualRowsToBase64(rows, settings);
}

export async function renderVisualTestTicketBase64(
  business: Business,
  settings: UserSettings,
  printerName: string
): Promise<string> {
  const spec = getVisualFontSpec(settings);
  const contentWidth = spec.width - spec.marginX * 2;
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas no disponible para prueba visual.');

  const nowStr = new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(new Date());

  const rows: VisualRow[] = [];
  if (business.logoDataUrl) {
    const logoImg = await loadImageElement(business.logoDataUrl);
    if (logoImg) {
      rows.push({ kind: 'logo', image: logoImg });
    }
  }

  const titleSize = spec.baseSize + 6;
  mctx.font = `800 ${titleSize}px ${spec.family}`;
  wrapVisualCanvasText(mctx, (business.ticketHeader || business.name).toUpperCase(), contentWidth).forEach(
    (line) => {
      rows.push({
        kind: 'text',
        text: line,
        center: true,
        fontSize: titleSize,
        extraBold: true,
        gapAfter: 6,
      });
    }
  );

  const infoSize = Math.max(16, spec.baseSize - 2);
  rows.push({
    kind: 'text',
    text: 'PRUEBA VISUAL QZ TRAY (80 mm)',
    center: true,
    fontSize: infoSize,
    bold: true,
  });
  rows.push({ kind: 'divider' });
  rows.push({
    kind: 'text',
    text: 'Impresora:',
    right: (printerName || DEFAULT_QZ_PRINTER_NAME).slice(0, 22),
    fontSize: infoSize,
    bold: true,
  });
  rows.push({
    kind: 'text',
    text: 'Resolución:',
    right: `${spec.width} px (B/N alto contraste)`,
    fontSize: infoSize,
  });
  rows.push({
    kind: 'text',
    text: 'Tono / Grosor:',
    right: `${settings.printTone}${settings.boldAll ? ' + negrita' : ''}`,
    fontSize: infoSize,
  });
  rows.push({ kind: 'text', text: 'Fecha:', right: nowStr, fontSize: infoSize });
  rows.push({ kind: 'divider' });
  rows.push({ kind: 'text', text: 'Martillo 16 oz', right: '$145.00', fontSize: spec.baseSize, bold: true });
  rows.push({ kind: 'text', text: 'Leche entera 1 L', right: '$28.00', fontSize: spec.baseSize, bold: true });
  rows.push({ kind: 'divider' });
  rows.push({
    kind: 'text',
    text: 'TOTAL PRUEBA',
    right: '$173.00',
    fontSize: spec.baseSize + 7,
    extraBold: true,
    gapAfter: 10,
  });
  rows.push({ kind: 'divider' });
  rows.push({ kind: 'barcode', barcodeValue: 'T-PRUEBA-001' });
  rows.push({
    kind: 'text',
    text: 'Diseño visual oscuro y fiel OK',
    center: true,
    fontSize: infoSize,
    bold: true,
  });

  return renderVisualRowsToBase64(rows, settings);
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

async function connectAndResolvePrinter(configuredPrinterName?: string) {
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

  return { qz, targetPrinter };
}

export async function printPlainTextWithQzTray(
  plainEscPosPayload: string,
  configuredPrinterName?: string
): Promise<{ printerName: string }> {
  const { qz, targetPrinter } = await connectAndResolvePrinter(configuredPrinterName);

  const config = qz.configs!.create!(targetPrinter, {
    encoding: 'ISO-8859-1',
  });

  await qz.print!(config, [
    {
      type: 'raw',
      format: 'command',
      flavor: 'plain',
      data: plainEscPosPayload,
    },
  ]);

  return { printerName: targetPrinter };
}

export async function printVisualImageWithQzTray(
  base64Png: string,
  configuredPrinterName?: string,
  copies = 1
): Promise<{ printerName: string }> {
  const { qz, targetPrinter } = await connectAndResolvePrinter(configuredPrinterName);

  const config = qz.configs!.create!(targetPrinter, {
    copies: Math.max(1, Math.min(5, copies)),
    margins: 0,
    colorType: 'blackwhite',
    interpolation: 'nearest-neighbor',
    scaleContent: true,
  });

  await qz.print!(config, [
    {
      type: 'pixel',
      format: 'image',
      flavor: 'base64',
      data: base64Png,
    },
  ]);

  return { printerName: targetPrinter };
}
