import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  CATEGORY_LABELS,
  PAYMENT_LABELS,
  UNIT_LABELS,
  type Business,
  type CashSession,
  type Customer,
  type CustomerPayment,
  type Product,
  type ProductUnit,
  type Sale,
  type StockMovement,
} from '../types/pos';
import { formatDateTime, formatMoney, getTodayDateKey } from './format';

export function exportSalesToExcel(business: Business, sales: Sale[], rangeLabel: string): void {
  const rows = sales.map((s) => ({
    Folio: s.folio,
    Fecha: formatDateTime(s.createdAt),
    Cajero: s.cashierName,
    Método: PAYMENT_LABELS[s.paymentMethod],
    Artículos: s.itemCount,
    Subtotal: s.subtotal,
    Descuento: s.discountAmount,
    Impuesto: s.taxAmount,
    Entrega: s.isDelivery ? 'Delivery' : 'Mostrador',
    'Costo Delivery': s.isDelivery ? (s.deliveryFee || 0) : 0,
    Cliente: s.customerName || s.deliveryCustomerName || '',
    'Cliente / Teléfono': s.isDelivery
      ? [s.deliveryCustomerName, s.deliveryCustomerPhone].filter(Boolean).join(' · ')
      : (s.customerPhone || ''),
    'Dirección Entrega': s.isDelivery ? (s.deliveryAddress || '') : '',
    Total: s.total,
    Pagado: s.amountPaid,
    Cambio: s.changeAmount,
    Estado: s.status === 'completada' ? 'Completada' : 'Cancelada',
    'Cancelada por': s.cancelledByName || '',
    'Motivo cancelación': s.cancelReason || '',
    Notas: s.notes,
  }));

  const detailRows: Record<string, string | number>[] = [];
  sales.forEach((s) => {
    s.items.forEach((item) => {
      detailRows.push({
        Folio: s.folio,
        Fecha: s.dateKey,
        Producto: item.name,
        Código: item.barcode,
        Categoría: CATEGORY_LABELS[item.category] || item.category,
        Cantidad: item.quantity,
        Unidad: UNIT_LABELS[item.unit],
        'Precio Unitario': item.unitPrice,
        Subtotal: item.subtotal,
        Estado: s.status === 'completada' ? 'Completada' : 'Cancelada',
      });
    });
  });

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Mensaje: 'Sin ventas en el periodo' }]);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Ventas');

  const wsDetails = XLSX.utils.json_to_sheet(detailRows.length > 0 ? detailRows : [{ Mensaje: 'Sin detalle' }]);
  XLSX.utils.book_append_sheet(wb, wsDetails, 'Detalle');

  const safeName = business.name.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'CajaNube';
  XLSX.writeFile(wb, `${safeName}_Ventas_${rangeLabel}_${getTodayDateKey()}.xlsx`);
}

export function exportInventoryToExcel(business: Business, products: Product[]): void {
  const rows = products.map((p) => ({
    'Código de Barras': p.barcode,
    SKU: p.sku,
    Producto: p.name,
    Categoría: CATEGORY_LABELS[p.category] || p.category,
    Subcategoría: p.subcategory || '',
    Unidad: UNIT_LABELS[p.unit],
    Costo: p.costPrice,
    'Precio Venta': p.salePrice,
    'Precio Mayorista': p.wholesalePrice || 0,
    Margen: p.salePrice > 0 ? Number((((p.salePrice - p.costPrice) / p.salePrice) * 100).toFixed(1)) : 0,
    Existencia: p.stock,
    'Stock Mínimo': p.minStock,
    'Valor Inventario': Number((p.costPrice * Math.max(0, p.stock)).toFixed(2)),
    Proveedor: p.supplier,
    Estado: p.stock <= 0 ? 'Agotado' : p.stock <= p.minStock ? 'Stock bajo' : 'Disponible',
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Mensaje: 'Sin productos' }]);
  XLSX.utils.book_append_sheet(wb, ws, 'Inventario');

  const safeName = business.name.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'CajaNube';
  XLSX.writeFile(wb, `${safeName}_Inventario_${getTodayDateKey()}.xlsx`);
}

export function exportCashSessionsToExcel(business: Business, sessions: CashSession[]): void {
  const rows = sessions.map((s) => ({
    Estado: s.status === 'abierta' ? 'Abierta' : 'Cerrada',
    'Abierta por': s.openedByName,
    Apertura: formatDateTime(s.openedAt),
    'Fondo Inicial': s.openingAmount,
    'Ventas Efectivo': s.totalSalesCash,
    'Ventas Tarjeta': s.totalSalesCard,
    'Ventas Transferencia': s.totalSalesTransfer,
    Entradas: s.totalDeposits,
    Salidas: s.totalWithdrawals,
    'Efectivo Esperado': s.expectedCash,
    'Efectivo Contado': s.countedCash,
    Diferencia: s.difference,
    'Cerrada por': s.closedByName,
    Cierre: s.closedAt || 'En curso',
    Notas: s.notes,
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Mensaje: 'Sin cortes registrados' }]);
  XLSX.utils.book_append_sheet(wb, ws, 'Cortes de Caja');

  const safeName = business.name.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'CajaNube';
  XLSX.writeFile(wb, `${safeName}_Caja_${getTodayDateKey()}.xlsx`);
}

export function exportSalesToPDF(business: Business, sales: Sale[], rangeLabel: string): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const activeSales = sales.filter((s) => s.status === 'completada');
  const totalAmount = activeSales.reduce((acc, s) => acc + s.total, 0);
  const totalCash = activeSales.filter((s) => s.paymentMethod === 'efectivo').reduce((acc, s) => acc + s.total, 0);
  const totalCard = activeSales.filter((s) => s.paymentMethod === 'tarjeta').reduce((acc, s) => acc + s.total, 0);
  const totalTransfer = activeSales.filter((s) => s.paymentMethod === 'transferencia').reduce((acc, s) => acc + s.total, 0);

  const cancelledSales = sales.filter((s) => s.status === 'cancelada');
  const totalDelivery = activeSales
    .filter((s) => s.isDelivery)
    .reduce((acc, s) => acc + (s.deliveryFee || 0), 0);

  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text(business.name, 14, 12);
  doc.setFontSize(10);
  doc.text(`Reporte de Ventas · ${rangeLabel}`, 14, 19);
  doc.text(`Generado: ${new Date().toLocaleString('es-MX')}`, 14, 24);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.text(`Total vendido: ${formatMoney(totalAmount, business.currency)}`, 14, 37);
  doc.text(`Tickets: ${activeSales.length} · Canceladas: ${cancelledSales.length}`, 80, 37);
  doc.text(`Efectivo: ${formatMoney(totalCash, business.currency)}`, 14, 43);
  doc.text(`Tarjeta: ${formatMoney(totalCard, business.currency)}`, 72, 43);
  doc.text(`Transferencia: ${formatMoney(totalTransfer, business.currency)}`, 130, 43);
  doc.text(`Total Delivery: ${formatMoney(totalDelivery, business.currency)}`, 14, 49);

  autoTable(doc, {
    startY: 54,
    head: [['Folio', 'Fecha', 'Entrega', 'Método', 'Delivery', 'Total', 'Estado']],
    body: sales.map((s) => [
      s.folio,
      formatDateTime(s.createdAt),
      s.isDelivery ? 'Delivery' : 'Mostrador',
      PAYMENT_LABELS[s.paymentMethod],
      s.isDelivery ? formatMoney(s.deliveryFee || 0, business.currency) : '—',
      formatMoney(s.total, business.currency),
      s.status === 'completada'
        ? 'Completada'
        : `Cancelada${s.cancelReason ? ` (${s.cancelReason.slice(0, 18)})` : ''}`,
    ]),
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      4: { halign: 'right' },
      5: { halign: 'right' },
    },
  });

  const safeName = business.name.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'CajaNube';
  doc.save(`${safeName}_Ventas_${rangeLabel}_${getTodayDateKey()}.pdf`);
}

export function exportInventoryToPDF(business: Business, products: Product[]): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const totalValue = products.reduce((acc, p) => acc + p.costPrice * Math.max(0, p.stock), 0);
  const lowCount = products.filter((p) => p.stock <= p.minStock).length;

  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, 297, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text(`${business.name} — Reporte de Inventario`, 14, 11);
  doc.setFontSize(9.5);
  doc.text(
    `Productos: ${products.length}  ·  Stock bajo/agotado: ${lowCount}  ·  Valor en costo: ${formatMoney(totalValue, business.currency)}  ·  ${new Date().toLocaleString('es-MX')}`,
    14,
    18
  );

  autoTable(doc, {
    startY: 30,
    head: [['Código', 'Producto', 'Categoría', 'Unidad', 'Costo', 'Venta', 'Stock', 'Mín.', 'Estado']],
    body: products.map((p) => [
      p.barcode || p.sku || '—',
      p.name,
      CATEGORY_LABELS[p.category] || p.category,
      UNIT_LABELS[p.unit],
      formatMoney(p.costPrice, business.currency),
      formatMoney(p.salePrice, business.currency),
      String(p.stock),
      String(p.minStock),
      p.stock <= 0 ? 'Agotado' : p.stock <= p.minStock ? 'Bajo' : 'OK',
    ]),
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
    },
  });

  const safeName = business.name.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'CajaNube';
  doc.save(`${safeName}_Inventario_${getTodayDateKey()}.pdf`);
}

export function downloadBackupJson(
  business: Business,
  products: Product[],
  sales: Sale[],
  cashSessions: CashSession[],
  customers: Customer[] = [],
  customerPayments: CustomerPayment[] = [],
  stockMovements: StockMovement[] = []
): void {
  const payload = {
    app: 'CajaNube POS',
    version: 2,
    exportedAt: new Date().toISOString(),
    business,
    products,
    sales,
    cashSessions,
    customers,
    customerPayments,
    stockMovements,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = business.name.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'CajaNube';
  a.href = url;
  a.download = `${safeName}_Respaldo_${getTodayDateKey()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value: string | number | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportProductsToCSV(business: Business, products: Product[]): void {
  const header = [
    'barcode',
    'sku',
    'name',
    'category',
    'subcategory',
    'unit',
    'costPrice',
    'salePrice',
    'wholesalePrice',
    'stock',
    'minStock',
    'supplier',
  ];
  const lines = [
    header.join(','),
    ...products.map((p) =>
      [
        escapeCsvCell(p.barcode),
        escapeCsvCell(p.sku),
        escapeCsvCell(p.name),
        escapeCsvCell(p.category),
        escapeCsvCell(p.subcategory || ''),
        escapeCsvCell(p.unit),
        escapeCsvCell(p.costPrice),
        escapeCsvCell(p.salePrice),
        escapeCsvCell(p.wholesalePrice || 0),
        escapeCsvCell(p.stock),
        escapeCsvCell(p.minStock),
        escapeCsvCell(p.supplier),
      ].join(',')
    ),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = business.name.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'CajaNube';
  a.href = url;
  a.download = `${safeName}_Productos_${getTodayDateKey()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const VALID_UNITS = new Set<ProductUnit>(['pza', 'kg', 'gr', 'lt', 'mt', 'caja', 'paq', 'bulto', 'par']);

export interface ParsedBackupProduct {
  barcode: string;
  sku: string;
  name: string;
  category: string;
  subcategory: string;
  unit: ProductUnit;
  costPrice: number;
  salePrice: number;
  wholesalePrice: number;
  stock: number;
  minStock: number;
  supplier: string;
}

export interface ParsedBackupCustomer {
  name: string;
  phone: string;
  address: string;
  notes: string;
  creditLimit: number;
  pendingBalance: number;
}

function parseCsvRow(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function normalizeUnit(raw: unknown): ProductUnit {
  const u = String(raw || 'pza').trim().toLowerCase() as ProductUnit;
  return VALID_UNITS.has(u) ? u : 'pza';
}

function normalizeCategoryId(raw: unknown): string {
  const s = String(raw || 'otros')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return s || 'otros';
}

export function parseProductsFromCSV(text: string): ParsedBackupProduct[] {
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvRow(lines[0]).map((h) => h.toLowerCase().trim());
  const idx = (names: string[]) => headers.findIndex((h) => names.includes(h));

  const iBarcode = idx(['barcode', 'codigo', 'código', 'codigo de barras', 'código de barras']);
  const iSku = idx(['sku', 'clave']);
  const iName = idx(['name', 'nombre', 'producto']);
  const iCat = idx(['category', 'categoria', 'categoría']);
  const iSub = idx(['subcategory', 'subcategoria', 'subcategoría']);
  const iUnit = idx(['unit', 'unidad']);
  const iCost = idx(['costprice', 'costo', 'precio costo']);
  const iSale = idx(['saleprice', 'precio', 'precio venta', 'venta']);
  const iWhole = idx(['wholesaleprice', 'mayorista', 'precio mayorista', 'oferta']);
  const iStock = idx(['stock', 'existencia']);
  const iMin = idx(['minstock', 'stock minimo', 'stock mínimo', 'minimo']);
  const iSup = idx(['supplier', 'proveedor']);

  const products: ParsedBackupProduct[] = [];
  for (let r = 1; r < lines.length; r++) {
    const cols = parseCsvRow(lines[r]);
    const name = (iName >= 0 ? cols[iName] : cols[2] || '').trim().slice(0, 140);
    if (!name) continue;
    products.push({
      barcode: (iBarcode >= 0 ? cols[iBarcode] : cols[0] || '').trim().slice(0, 64),
      sku: (iSku >= 0 ? cols[iSku] : cols[1] || '').trim().slice(0, 40),
      name,
      category: normalizeCategoryId(iCat >= 0 ? cols[iCat] : cols[3]),
      subcategory: (iSub >= 0 ? cols[iSub] : '').trim().slice(0, 60),
      unit: normalizeUnit(iUnit >= 0 ? cols[iUnit] : 'pza'),
      costPrice: Math.max(0, Number(iCost >= 0 ? cols[iCost] : 0) || 0),
      salePrice: Math.max(0, Number(iSale >= 0 ? cols[iSale] : 0) || 0),
      wholesalePrice: Math.max(0, Number(iWhole >= 0 ? cols[iWhole] : 0) || 0),
      stock: Number(iStock >= 0 ? cols[iStock] : 0) || 0,
      minStock: Math.max(0, Number(iMin >= 0 ? cols[iMin] : 5) || 0),
      supplier: (iSup >= 0 ? cols[iSup] : '').trim().slice(0, 120),
    });
  }
  return products;
}

export function parseBackupJson(raw: string): {
  products: ParsedBackupProduct[];
  customers: ParsedBackupCustomer[];
} {
  const parsed = JSON.parse(raw) as {
    products?: Array<Record<string, unknown>>;
    customers?: Array<Record<string, unknown>>;
  };
  const products: ParsedBackupProduct[] = Array.isArray(parsed.products)
    ? parsed.products
        .map((p) => ({
          barcode: String(p.barcode || '').trim().slice(0, 64),
          sku: String(p.sku || '').trim().slice(0, 40),
          name: String(p.name || '').trim().slice(0, 140),
          category: normalizeCategoryId(p.category),
          subcategory: String(p.subcategory || '').trim().slice(0, 60),
          unit: normalizeUnit(p.unit),
          costPrice: Math.max(0, Number(p.costPrice) || 0),
          salePrice: Math.max(0, Number(p.salePrice) || 0),
          wholesalePrice: Math.max(0, Number(p.wholesalePrice) || 0),
          stock: Number(p.stock) || 0,
          minStock: Math.max(0, Number(p.minStock) || 0),
          supplier: String(p.supplier || '').trim().slice(0, 120),
        }))
        .filter((p) => p.name.length > 0)
    : [];

  const customers: ParsedBackupCustomer[] = Array.isArray(parsed.customers)
    ? parsed.customers
        .map((c) => ({
          name: String(c.name || '').trim().slice(0, 120),
          phone: String(c.phone || '').trim().slice(0, 40),
          address: String(c.address || '').trim().slice(0, 240),
          notes: String(c.notes || '').trim().slice(0, 240),
          creditLimit: Math.max(0, Number(c.creditLimit) || 0),
          pendingBalance: Math.max(0, Number(c.pendingBalance) || 0),
        }))
        .filter((c) => c.name.length > 0)
    : [];

  return { products, customers };
}
