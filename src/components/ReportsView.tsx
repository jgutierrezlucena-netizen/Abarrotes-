import { useMemo, useState } from 'react';
import { doc, increment, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
  Truck,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { exportSalesToExcel, exportSalesToPDF } from '../lib/exports';
import {
  formatDateTime,
  formatMoney,
  formatShortDate,
  getCategoryLabel,
  getTodayDateKey,
  hasRolePermission,
  round2,
} from '../lib/format';
import {
  PAYMENT_LABELS,
  type Business,
  type BusinessMember,
  type CategoryRecord,
  type ProductCategory,
  type Sale,
  type UserSettings,
} from '../types/pos';
import { ReceiptModal } from './ReceiptModal';

interface ReportsViewProps {
  business: Business;
  member: BusinessMember;
  sales: Sale[];
  categories?: CategoryRecord[];
  userSettings?: UserSettings;
  isSystemAdmin?: boolean;
}

type DateRange = 'hoy' | '7d' | '30d' | 'todo';
type StatusFilter = 'todas' | 'completada' | 'cancelada' | 'delivery';

const RANGE_LABELS: Record<DateRange, string> = {
  hoy: 'Hoy',
  '7d': '7 días',
  '30d': '30 días',
  todo: 'Todo',
};

const STATUS_FILTER_LABELS: Record<StatusFilter, string> = {
  todas: 'Todas',
  completada: 'Completadas',
  cancelada: 'Canceladas',
  delivery: 'Delivery',
};

export function ReportsView({
  business,
  member,
  sales,
  categories = [],
  userSettings,
  isSystemAdmin = false,
}: ReportsViewProps) {
  const canCancel = isSystemAdmin || hasRolePermission(member.role, 'cancel_sale');
  const [range, setRange] = useState<DateRange>('7d');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('todas');
  const [search, setSearch] = useState('');
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Sale | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [cancelError, setCancelError] = useState('');

  const rangeSales = useMemo(() => {
    const today = getTodayDateKey();
    const now = new Date();
    const cutoffDate = (daysAgo: number) => {
      const d = new Date(now);
      d.setDate(d.getDate() - daysAgo);
      return getTodayDateKey(d);
    };
    const minKey = range === 'hoy' ? today : range === '7d' ? cutoffDate(6) : range === '30d' ? cutoffDate(29) : '';
    const q = search.trim().toLowerCase();

    return sales.filter((s) => {
      if (minKey && s.dateKey < minKey) return false;
      if (!q) return true;
      return (
        s.folio.toLowerCase().includes(q) ||
        s.cashierName.toLowerCase().includes(q) ||
        (s.deliveryCustomerName || '').toLowerCase().includes(q) ||
        (s.cancelReason || '').toLowerCase().includes(q) ||
        PAYMENT_LABELS[s.paymentMethod].toLowerCase().includes(q)
      );
    });
  }, [sales, range, search]);

  const filteredSales = useMemo(() => {
    if (statusFilter === 'completada') return rangeSales.filter((s) => s.status === 'completada');
    if (statusFilter === 'cancelada') return rangeSales.filter((s) => s.status === 'cancelada');
    if (statusFilter === 'delivery') return rangeSales.filter((s) => Boolean(s.isDelivery));
    return rangeSales;
  }, [rangeSales, statusFilter]);

  const metrics = useMemo(() => {
    const valid = rangeSales.filter((s) => s.status === 'completada');
    const cancelled = rangeSales.filter((s) => s.status === 'cancelada');
    const total = valid.reduce((acc, s) => acc + s.total, 0);
    const cancelledTotal = cancelled.reduce((acc, s) => acc + s.total, 0);
    const deliverySales = valid.filter((s) => s.isDelivery);
    const deliveryTotalFee = deliverySales.reduce((acc, s) => acc + (s.deliveryFee || 0), 0);
    const ticketCount = valid.length;
    const avgTicket = ticketCount > 0 ? total / ticketCount : 0;
    const totalCost = valid.reduce(
      (acc, s) => acc + s.items.reduce((ia, item) => ia + (item.costPrice || 0) * item.quantity, 0),
      0
    );
    const estimatedProfit = total - deliveryTotalFee - totalCost;
    const cash = valid.filter((s) => s.paymentMethod === 'efectivo').reduce((acc, s) => acc + s.total, 0);
    const card = valid.filter((s) => s.paymentMethod === 'tarjeta').reduce((acc, s) => acc + s.total, 0);
    const transfer = valid
      .filter((s) => s.paymentMethod === 'transferencia')
      .reduce((acc, s) => acc + s.total, 0);
    const fiado = valid
      .filter((s) => s.paymentMethod === 'fiado')
      .reduce((acc, s) => acc + s.total, 0);
    return {
      total,
      ticketCount,
      avgTicket,
      estimatedProfit,
      cash,
      card,
      transfer,
      fiado,
      cancelledCount: cancelled.length,
      cancelledTotal,
      deliveryCount: deliverySales.length,
      deliveryTotalFee,
    };
  }, [rangeSales]);

  const dailyChartData = useMemo(() => {
    const map = new Map<string, number>();
    filteredSales
      .filter((s) => s.status === 'completada')
      .forEach((s) => {
        map.set(s.dateKey, round2((map.get(s.dateKey) || 0) + s.total));
      });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([dateKey, total]) => ({
        fecha: formatShortDate(dateKey),
        total,
      }));
  }, [filteredSales]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<ProductCategory, number>();
    filteredSales
      .filter((s) => s.status === 'completada')
      .forEach((s) => {
        s.items.forEach((item) => {
          map.set(item.category, round2((map.get(item.category) || 0) + item.subtotal));
        });
      });
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [filteredSales]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; revenue: number }>();
    filteredSales
      .filter((s) => s.status === 'completada')
      .forEach((s) => {
        s.items.forEach((item) => {
          const prev = map.get(item.productId) || { name: item.name, qty: 0, revenue: 0 };
          map.set(item.productId, {
            name: item.name,
            qty: round2(prev.qty + item.quantity),
            revenue: round2(prev.revenue + item.subtotal),
          });
        });
      });
    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8);
  }, [filteredSales]);

  const openCancelModal = (sale: Sale) => {
    setSelectedSale(null);
    setCancelTarget(sale);
    setCancelReason('');
    setCancelError('');
  };

  async function handleConfirmCancelSale() {
    if (!canCancel || !cancelTarget || cancelTarget.status === 'cancelada') return;
    const reasonClean = cancelReason.trim().slice(0, 240);
    setCancellingId(cancelTarget.id);
    setCancelError('');
    setNotice('');
    try {
      const batch = writeBatch(db);
      const nextNote = [
        cancelTarget.notes,
        `Cancelada por ${member.displayName}${reasonClean ? `: ${reasonClean}` : ''}`,
      ]
        .filter(Boolean)
        .join(' · ')
        .slice(0, 240);
      batch.update(doc(db, 'businesses', business.id, 'sales', cancelTarget.id), {
        status: 'cancelada',
        notes: nextNote,
        cancelledAt: new Date().toISOString(),
        cancelledByUid: member.uid,
        cancelledByName: member.displayName.slice(0, 100),
        cancelReason: reasonClean,
        updatedAt: serverTimestamp(),
      });
      // Restore stock on products
      cancelTarget.items.forEach((item) => {
        batch.update(doc(db, 'businesses', business.id, 'products', item.productId), {
          stock: increment(item.quantity),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      setNotice(
        `Venta ${cancelTarget.folio} cancelada y guardada en el historial de ventas canceladas. El inventario fue restaurado.`
      );
      setCancelTarget(null);
      setCancelReason('');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `businesses/${business.id}/sales/${cancelTarget.id}`);
      } catch {
        setCancelError('No se pudo cancelar la venta. Verifica tus permisos.');
      }
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto w-full pb-24 lg:pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Reportes de ventas</h1>
          <p className="text-sm text-slate-600">
            Resumen diario, desglose por categoría y exportación a Excel y PDF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-slate-200/70 p-0.5 rounded-lg">
            {(['hoy', '7d', '30d', 'todo'] as DateRange[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  range === r ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {RANGE_LABELS[r]}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => exportSalesToExcel(business, filteredSales, RANGE_LABELS[range])}
            className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => exportSalesToPDF(business, filteredSales, RANGE_LABELS[range])}
            className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5 text-red-700" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-900 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 divide-x divide-slate-200">
        <div className="p-4">
          <p className="text-xs text-slate-500">Ventas netas</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatMoney(metrics.total, business.currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            Efectivo: {formatMoney(metrics.cash, business.currency)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Tickets y delivery</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {metrics.ticketCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            {metrics.deliveryCount} delivery · {formatMoney(metrics.deliveryTotalFee, business.currency)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Canceladas guardadas</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-red-700">
            {metrics.cancelledCount}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            Monto: {formatMoney(metrics.cancelledTotal, business.currency)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Utilidad bruta est.</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-teal-800">
            {formatMoney(metrics.estimatedProfit, business.currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
            T: {formatMoney(metrics.card, business.currency)} · Tr: {formatMoney(metrics.transfer, business.currency)}
            {metrics.fiado > 0 ? ` · Fiado: ${formatMoney(metrics.fiado, business.currency)}` : ''}
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Ventas por día</h2>
          {dailyChartData.length === 0 ? (
            <div className="h-[240px] flex items-center justify-center text-sm text-slate-500">
              No hay ventas completadas en el periodo seleccionado.
            </div>
          ) : (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="fecha" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={54} />
                  <Tooltip
                    formatter={(val: unknown) => [formatMoney(Number(val) || 0, business.currency), 'Ventas']}
                    contentStyle={{
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="total" fill="#0F766E" radius={[4, 4, 0, 0]} maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Ventas por categoría</h2>
          {categoryBreakdown.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">Sin datos de categorías.</p>
          ) : (
            <div className="space-y-3.5">
              {categoryBreakdown.map(([cat, amount]) => {
                const pct = metrics.total > 0 ? Math.min(100, (amount / metrics.total) * 100) : 0;
                return (
                  <div key={cat}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-slate-800">{getCategoryLabel(cat, categories)}</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        {formatMoney(amount, business.currency)}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-teal-700"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Top Selling Products */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-3.5">Productos más vendidos</h2>
        {topProducts.length === 0 ? (
          <p className="text-sm text-slate-500 py-4 text-center">Sin productos vendidos en este periodo.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
            {topProducts.map((p, idx) => {
              const maxRev = topProducts[0]?.revenue || 1;
              const pct = Math.min(100, (p.revenue / maxRev) * 100);
              return (
                <div key={`${p.name}-${idx}`}>
                  <div className="flex items-center justify-between text-xs gap-2 mb-1">
                    <span className="font-medium text-slate-800 truncate">
                      {idx + 1}. {p.name}
                    </span>
                    <span className="font-mono tabular-nums text-slate-700 shrink-0">
                      {p.qty} uds · {formatMoney(p.revenue, business.currency)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-teal-600"
                      style={{ width: `${Math.max(5, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Sales Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-900">Historial de tickets</h2>
            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg">
              {(['todas', 'completada', 'cancelada', 'delivery'] as StatusFilter[]).map((sf) => (
                <button
                  key={sf}
                  type="button"
                  onClick={() => setStatusFilter(sf)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                    statusFilter === sf
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {STATUS_FILTER_LABELS[sf]}
                  {sf === 'cancelada' && metrics.cancelledCount > 0 ? ` (${metrics.cancelledCount})` : ''}
                </button>
              ))}
            </div>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar folio, cliente, motivo..."
              className="w-full min-h-[36px] pl-8 pr-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Folio</th>
                <th className="py-3 px-4 hidden sm:table-cell">Fecha</th>
                <th className="py-3 px-4 hidden md:table-cell">Entrega / Cajero</th>
                <th className="py-3 px-4">Método</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-4">Estado</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
              {filteredSales.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No hay ventas que coincidan con este filtro.
                  </td>
                </tr>
              ) : (
                filteredSales.map((s) => (
                  <tr
                    key={s.id}
                    className={`hover:bg-slate-50/70 ${s.status === 'cancelada' ? 'bg-red-50/25' : ''}`}
                  >
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900">
                      {s.folio}
                      <span className="block sm:hidden font-sans font-normal text-slate-500">
                        {formatDateTime(s.createdAt)}
                      </span>
                      {s.isDelivery && (
                        <span className="mt-0.5 inline-flex md:hidden items-center gap-1 font-sans text-[11px] font-medium text-teal-700">
                          <Truck className="w-3 h-3" />
                          Delivery ({formatMoney(s.deliveryFee || 0, business.currency)})
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 hidden sm:table-cell text-xs text-slate-600 whitespace-nowrap">
                      {formatDateTime(s.createdAt)}
                    </td>
                    <td className="py-3 px-4 hidden md:table-cell text-xs text-slate-600">
                      <p className="font-medium text-slate-800">{s.cashierName}</p>
                      {s.isDelivery ? (
                        <p className="text-[11px] text-teal-700 inline-flex items-center gap-1 tabular-nums">
                          <Truck className="w-3 h-3 shrink-0" />
                          Delivery · {formatMoney(s.deliveryFee || 0, business.currency)}
                          {s.deliveryCustomerName ? ` · ${s.deliveryCustomerName}` : ''}
                        </p>
                      ) : (
                        <p className="text-[11px] text-slate-400">Mostrador</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      {PAYMENT_LABELS[s.paymentMethod]}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatMoney(s.total, business.currency)}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <p
                        className={`font-medium ${
                          s.status === 'cancelada' ? 'text-red-700' : 'text-green-700'
                        }`}
                      >
                        {s.status === 'cancelada' ? 'Cancelada' : 'Completada'}
                      </p>
                      {s.status === 'cancelada' && (s.cancelReason || s.cancelledByName) && (
                        <p className="text-[11px] text-slate-500 max-w-[180px] truncate" title={s.cancelReason || ''}>
                          {s.cancelReason || `Por ${s.cancelledByName}`}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSelectedSale(s)}
                          className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                          title="Ver / imprimir ticket"
                          aria-label="Imprimir ticket"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        {canCancel && s.status === 'completada' && (
                          <button
                            type="button"
                            disabled={cancellingId === s.id}
                            onClick={() => openCancelModal(s)}
                            className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                            title="Cancelar venta y devolver stock"
                            aria-label="Cancelar venta"
                          >
                            <Ban className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selectedSale && (
        <ReceiptModal
          business={business}
          sale={selectedSale}
          settings={userSettings}
          onCancelSale={
            canCancel && selectedSale.status === 'completada'
              ? () => openCancelModal(selectedSale)
              : undefined
          }
          onClose={() => setSelectedSale(null)}
        />
      )}

      {/* Cancel Sale Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-50 text-red-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">Cancelar venta</h3>
                <p className="mt-1 text-sm text-slate-600">
                  Folio <strong className="font-mono">{cancelTarget.folio}</strong> ·{' '}
                  <strong className="font-mono">{formatMoney(cancelTarget.total, business.currency)}</strong>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  La venta quedará guardada en el historial de <strong>Canceladas</strong> y se devolverán los productos al inventario.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="cancel-reason">
                Motivo de la cancelación (opcional)
              </label>
              <textarea
                id="cancel-reason"
                rows={2}
                maxLength={240}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Ej. Error de cobro, cliente cambió de opinión..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            {cancelError && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
                {cancelError}
              </div>
            )}

            <div className="flex gap-2.5">
              <button
                type="button"
                disabled={Boolean(cancellingId)}
                onClick={() => setCancelTarget(null)}
                className="flex-1 min-h-[42px] rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={Boolean(cancellingId)}
                onClick={() => void handleConfirmCancelSale()}
                className="flex-1 min-h-[42px] rounded-lg bg-red-700 text-white text-sm font-semibold hover:bg-red-800 disabled:opacity-60"
              >
                {cancellingId ? 'Cancelando...' : 'Confirmar cancelación'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
