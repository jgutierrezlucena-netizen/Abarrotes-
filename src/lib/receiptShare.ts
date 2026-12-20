import { formatDateTime, formatMoney } from './format';
import {
  PAYMENT_LABELS,
  UNIT_LABELS,
  type Business,
  type Sale,
  type UserSettings,
} from '../types/pos';

export function getReceiptColumns(paperSize: UserSettings['paperSize']): number {
  if (paperSize === '58mm') return 32;
  if (paperSize === '80mm') return 48;
  if (paperSize === 'etiqueta_50x25') return 28;
  return 64;
}

export function buildWhatsAppReceiptText(business: Business, sale: Sale): string {
  const lines: string[] = [];
  lines.push(`*${business.ticketHeader || business.name}*`);
  if (business.address) lines.push(business.address);
  if (business.phone) lines.push(`Tel: ${business.phone}`);
  lines.push('------------------------');
  lines.push(`*Folio:* ${sale.folio}`);
  lines.push(`*Fecha:* ${formatDateTime(sale.createdAt)}`);
  lines.push(`*Pago:* ${PAYMENT_LABELS[sale.paymentMethod]}`);
  if (sale.customerName) lines.push(`*Cliente:* ${sale.customerName}`);
  if (sale.isDelivery) {
    lines.push(`*Entrega:* Envío / Delivery`);
    if (sale.deliveryAddress) lines.push(`*Dir:* ${sale.deliveryAddress}`);
  }
  if (sale.status === 'cancelada') {
    lines.push('*ESTADO: CANCELADO*');
  }
  lines.push('------------------------');
  sale.items.forEach((item) => {
    lines.push(
      `${item.quantity} ${UNIT_LABELS[item.unit]} ${item.name} — ${formatMoney(item.subtotal, business.currency)}`
    );
  });
  lines.push('------------------------');
  lines.push(`Subtotal: ${formatMoney(sale.subtotal, business.currency)}`);
  if (sale.discountAmount > 0) {
    lines.push(`Descuento: -${formatMoney(sale.discountAmount, business.currency)}`);
  }
  if (sale.taxAmount > 0) {
    lines.push(`Impuesto: ${formatMoney(sale.taxAmount, business.currency)}`);
  }
  if (sale.isDelivery) {
    lines.push(`Envío / Delivery: ${formatMoney(sale.deliveryFee || 0, business.currency)}`);
  }
  lines.push(`*TOTAL: ${formatMoney(sale.total, business.currency)}*`);
  if (sale.paymentMethod === 'fiado') {
    lines.push('_(Registrado en cuenta corriente / Fiado)_');
  } else {
    lines.push(`Pagado: ${formatMoney(sale.amountPaid, business.currency)}`);
    if (sale.changeAmount > 0) {
      lines.push(`Cambio: ${formatMoney(sale.changeAmount, business.currency)}`);
    }
  }
  lines.push('');
  lines.push(business.ticketFooter || '¡Gracias por su compra!');
  return lines.join('\n');
}

export function buildWhatsAppHref(rawPhone: string | undefined, message: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  const encoded = encodeURIComponent(message);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(' ');
  const result: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      result.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) result.push(line);
  return result.length ? result : [''];
}

export async function downloadReceiptAsPng(
  business: Business,
  sale: Sale,
  settings: UserSettings
): Promise<void> {
  const is58 = settings.paperSize === '58mm';
  const width = is58 ? 420 : 540;
  const pad = 28;
  const contentW = width - pad * 2;
  const lineH = 22;

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas no disponible');

  const lines: Array<{ text: string; right?: string; bold?: boolean; center?: boolean; size?: number; color?: string; divider?: boolean }> = [];

  lines.push({ text: (business.ticketHeader || business.name).toUpperCase(), bold: true, center: true, size: 18 });
  if (business.address) {
    mctx.font = '13px monospace';
    wrapCanvasText(mctx, business.address, contentW).forEach((l) =>
      lines.push({ text: l, center: true, size: 13, color: '#334155' })
    );
  }
  if (business.phone) lines.push({ text: `Tel: ${business.phone}`, center: true, size: 13, color: '#334155' });
  lines.push({ text: '', divider: true });
  lines.push({ text: 'Folio:', right: sale.folio, bold: true });
  lines.push({ text: 'Fecha:', right: formatDateTime(sale.createdAt) });
  lines.push({ text: 'Atendió:', right: sale.cashierName.slice(0, 24) });
  lines.push({ text: 'Pago:', right: PAYMENT_LABELS[sale.paymentMethod] });
  if (sale.customerName) lines.push({ text: 'Cliente:', right: sale.customerName.slice(0, 24) });
  if (sale.isDelivery) {
    lines.push({ text: 'Entrega:', right: 'DELIVERY / ENVÍO', bold: true });
    if (sale.deliveryAddress) {
      mctx.font = '12px monospace';
      wrapCanvasText(mctx, `Dir: ${sale.deliveryAddress}`, contentW).forEach((l) =>
        lines.push({ text: l, size: 12, color: '#334155' })
      );
    }
  }
  if (sale.status === 'cancelada') {
    lines.push({ text: '*** TICKET CANCELADO ***', bold: true, center: true, color: '#b91c1c' });
  }
  lines.push({ text: '', divider: true });
  lines.push({ text: 'CANT / ARTÍCULO', right: 'IMPORTE', bold: true });

  mctx.font = '13px monospace';
  sale.items.forEach((item) => {
    const wrapped = wrapCanvasText(mctx, item.name, contentW - 110);
    wrapped.forEach((wLine, idx) => {
      lines.push({
        text: wLine,
        right: idx === 0 ? formatMoney(item.subtotal, business.currency) : undefined,
        bold: idx === 0,
      });
    });
    lines.push({
      text: `  ${item.quantity} ${UNIT_LABELS[item.unit]} x ${formatMoney(item.unitPrice, business.currency)}`,
      size: 12,
      color: '#475569',
    });
  });

  lines.push({ text: '', divider: true });
  lines.push({ text: 'Subtotal', right: formatMoney(sale.subtotal, business.currency) });
  if (sale.discountAmount > 0) {
    lines.push({ text: 'Descuento', right: `-${formatMoney(sale.discountAmount, business.currency)}` });
  }
  if (sale.taxAmount > 0) {
    lines.push({ text: `Impuesto (${business.taxRate}%)`, right: formatMoney(sale.taxAmount, business.currency) });
  }
  if (sale.isDelivery) {
    lines.push({ text: 'Envío / Delivery', right: formatMoney(sale.deliveryFee || 0, business.currency) });
  }
  lines.push({ text: 'TOTAL', right: formatMoney(sale.total, business.currency), bold: true, size: 18 });
  if (sale.paymentMethod === 'fiado') {
    lines.push({ text: 'Cargo a cuenta corriente (Fiado)', center: true, size: 12, color: '#92400e' });
  } else {
    lines.push({ text: 'Pagado', right: formatMoney(sale.amountPaid, business.currency) });
    if (sale.changeAmount > 0) {
      lines.push({ text: 'Cambio', right: formatMoney(sale.changeAmount, business.currency) });
    }
  }
  lines.push({ text: '', divider: true });
  mctx.font = '13px monospace';
  wrapCanvasText(mctx, business.ticketFooter || '¡Gracias por su compra!', contentW).forEach((l) =>
    lines.push({ text: l, center: true, size: 13, color: '#334155' })
  );
  lines.push({ text: 'Emitido con CajaNube POS', center: true, size: 11, color: '#94a3b8' });

  const height = pad * 2 + lines.reduce((acc, l) => acc + (l.divider ? 16 : (l.size ? l.size + 10 : lineH)), 0) + 12;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas no disponible');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);

  let y = pad + 16;
  for (const l of lines) {
    if (l.divider) {
      ctx.save();
      ctx.strokeStyle = '#94a3b8';
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(pad, y - 6);
      ctx.lineTo(width - pad, y - 6);
      ctx.stroke();
      ctx.restore();
      y += 16;
      continue;
    }
    const size = l.size || 13;
    ctx.font = `${l.bold ? 'bold ' : ''}${size}px monospace`;
    ctx.fillStyle = l.color || '#0f172a';
    if (l.center) {
      ctx.textAlign = 'center';
      ctx.fillText(l.text, width / 2, y);
    } else {
      ctx.textAlign = 'left';
      ctx.fillText(l.text, pad, y);
      if (l.right) {
        ctx.textAlign = 'right';
        ctx.fillText(l.right, width - pad, y);
      }
    }
    y += size + 10;
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('No se pudo generar la imagen');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Ticket_${sale.folio}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
