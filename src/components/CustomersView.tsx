import React, { useMemo, useState } from 'react';
import { doc, increment, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  History,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  formatDateTime,
  formatMoney,
  hasRolePermission,
  makeSafeId,
  round2,
} from '../lib/format';
import { buildWhatsAppHref } from '../lib/receiptShare';
import {
  PAYMENT_LABELS,
  type Business,
  type BusinessMember,
  type CashSession,
  type Customer,
  type CustomerPayment,
  type Sale,
} from '../types/pos';

interface CustomersViewProps {
  business: Business;
  member: BusinessMember;
  customers: Customer[];
  payments: CustomerPayment[];
  sales: Sale[];
  activeSession: CashSession | null;
  isSystemAdmin?: boolean;
}

interface CustomerFormState {
  id?: string;
  name: string;
  phone: string;
  address: string;
  notes: string;
  creditLimit: string;
}

const EMPTY_FORM: CustomerFormState = {
  name: '',
  phone: '',
  address: '',
  notes: '',
  creditLimit: '0',
};

export function CustomersView({
  business,
  member,
  customers,
  payments,
  sales,
  activeSession,
  isSystemAdmin = false,
}: CustomersViewProps) {
  const canManage = isSystemAdmin || hasRolePermission(member.role, 'pos');

  const [search, setSearch] = useState('');
  const [onlyDebt, setOnlyDebt] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<CustomerFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [payTarget, setPayTarget] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'efectivo' | 'tarjeta' | 'transferencia'>('efectivo');
  const [payNotes, setPayNotes] = useState('');
  const [payAddToCash, setPayAddToCash] = useState(true);
  const [paying, setPaying] = useState(false);

  const [historyTarget, setHistoryTarget] = useState<Customer | null>(null);

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (!c.active) return false;
      if (onlyDebt && c.pendingBalance <= 0) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q)
      );
    });
  }, [customers, search, onlyDebt]);

  const stats = useMemo(() => {
    const active = customers.filter((c) => c.active);
    const withDebt = active.filter((c) => c.pendingBalance > 0);
    const totalDebt = round2(withDebt.reduce((acc, c) => acc + c.pendingBalance, 0));
    const totalPayments = round2(payments.reduce((acc, p) => acc + p.amount, 0));
    return {
      total: active.length,
      withDebt: withDebt.length,
      totalDebt,
      totalPayments,
    };
  }, [customers, payments]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setError('');
    setModalOpen(true);
  };

  const openEdit = (c: Customer) => {
    setForm({
      id: c.id,
      name: c.name,
      phone: c.phone,
      address: c.address,
      notes: c.notes,
      creditLimit: String(c.creditLimit || 0),
    });
    setError('');
    setModalOpen(true);
  };

  async function handleSaveCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    const name = form.name.trim();
    if (!name) {
      setError('Ingresa el nombre del cliente.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const creditLimit = round2(Math.max(0, Number(form.creditLimit) || 0));
      if (form.id) {
        await updateDoc(doc(db, 'businesses', business.id, 'customers', form.id), {
          name: name.slice(0, 120),
          phone: form.phone.trim().slice(0, 40),
          address: form.address.trim().slice(0, 240),
          notes: form.notes.trim().slice(0, 240),
          creditLimit,
          updatedAt: serverTimestamp(),
        });
        setNotice(`Cliente "${name}" actualizado.`);
      } else {
        const customerId = makeSafeId('cli');
        await setDoc(doc(db, 'businesses', business.id, 'customers', customerId), {
          businessId: business.id,
          name: name.slice(0, 120),
          phone: form.phone.trim().slice(0, 40),
          address: form.address.trim().slice(0, 240),
          notes: form.notes.trim().slice(0, 240),
          creditLimit,
          pendingBalance: 0,
          totalPurchases: 0,
          purchaseCount: 0,
          active: true,
          createdBy: member.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Cliente "${name}" registrado.`);
      }
      setModalOpen(false);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/customers`);
      } catch {
        setError('No se pudo guardar el cliente. Verifica tus permisos.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleRegisterPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage || !payTarget) return;
    const amount = round2(Number(payAmount) || 0);
    if (amount <= 0) {
      setError('Ingresa un monto de abono mayor a cero.');
      return;
    }

    setPaying(true);
    setError('');
    setNotice('');
    try {
      const batch = writeBatch(db);
      const payId = makeSafeId('abo');
      const useCashSession = Boolean(activeSession && payAddToCash && payMethod === 'efectivo');

      batch.set(doc(db, 'businesses', business.id, 'customerPayments', payId), {
        businessId: business.id,
        customerId: payTarget.id,
        customerName: payTarget.name.slice(0, 120),
        amount,
        paymentMethod: payMethod,
        cashSessionId: useCashSession && activeSession ? activeSession.id : '',
        notes: payNotes.trim().slice(0, 240),
        createdByUid: member.uid,
        createdByName: member.displayName.slice(0, 100),
        createdAt: serverTimestamp(),
      });

      const nextBalance = round2(Math.max(0, payTarget.pendingBalance - amount));
      batch.update(doc(db, 'businesses', business.id, 'customers', payTarget.id), {
        pendingBalance: nextBalance,
        updatedAt: serverTimestamp(),
      });

      if (useCashSession && activeSession) {
        const moveId = makeSafeId('mov');
        batch.set(doc(db, 'businesses', business.id, 'cashMovements', moveId), {
          businessId: business.id,
          sessionId: activeSession.id,
          type: 'entrada',
          amount,
          reason: `Abono fiado: ${payTarget.name}`.slice(0, 200),
          userUid: member.uid,
          userName: member.displayName.slice(0, 100),
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'businesses', business.id, 'cashSessions', activeSession.id), {
          totalDeposits: increment(amount),
          expectedCash: increment(amount),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setNotice(
        `Abono de ${formatMoney(amount, business.currency)} registrado para ${payTarget.name}. Saldo restante: ${formatMoney(nextBalance, business.currency)}.`
      );
      setPayTarget(null);
      setPayAmount('');
      setPayNotes('');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/customerPayments`);
      } catch {
        setError('No se pudo registrar el abono.');
      }
    } finally {
      setPaying(false);
    }
  }

  const historySales = useMemo(() => {
    if (!historyTarget) return [];
    const normPhone = historyTarget.phone.replace(/\D/g, '');
    const normName = historyTarget.name.trim().toLowerCase();
    return sales.filter((s) => {
      if (s.customerId && s.customerId === historyTarget.id) return true;
      if (normPhone && (s.customerPhone || s.deliveryCustomerPhone || '').replace(/\D/g, '') === normPhone) return true;
      if (normName && (s.customerName || s.deliveryCustomerName || '').trim().toLowerCase() === normName) return true;
      return false;
    });
  }, [historyTarget, sales]);

  const historyPayments = useMemo(() => {
    if (!historyTarget) return [];
    return payments.filter((p) => p.customerId === historyTarget.id);
  }, [historyTarget, payments]);

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl mx-auto w-full pb-24 lg:pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Clientes y fiado</h1>
          <p className="text-sm text-slate-600">
            Directorio con WhatsApp, historial de compras, cuenta corriente y registro de abonos.
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreate}
            className="min-h-[42px] px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo cliente</span>
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 divide-x divide-slate-200">
        <div className="p-4">
          <p className="text-xs text-slate-500">Clientes activos</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">{stats.total}</p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Con saldo pendiente</p>
          <p className={`mt-1 text-2xl font-bold font-mono tabular-nums ${stats.withDebt > 0 ? 'text-amber-700' : 'text-slate-900'}`}>
            {stats.withDebt}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Total por cobrar (Fiado)</p>
          <p className={`mt-1 text-2xl font-bold font-mono tabular-nums ${stats.totalDebt > 0 ? 'text-amber-700' : 'text-slate-900'}`}>
            {formatMoney(stats.totalDebt, business.currency)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Abonos registrados</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-teal-800">
            {formatMoney(stats.totalPayments, business.currency)}
          </p>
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
      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar cliente por nombre, teléfono o dirección..."
            className="w-full min-h-[42px] pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>
        <button
          type="button"
          onClick={() => setOnlyDebt((prev) => !prev)}
          className={`min-h-[42px] px-3.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors ${
            onlyDebt
              ? 'border-amber-600 bg-amber-50 text-amber-900'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          Solo con fiado pendiente
        </button>
      </div>

      {/* Customer List */}
      {customers.filter((c) => c.active).length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <Users className="w-10 h-10 text-slate-300 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900">Aún no hay clientes registrados</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Agrega a tus clientes frecuentes para venderles al fiado (cuenta corriente), llevar su historial y enviarles comprobantes por WhatsApp.
          </p>
          {canManage && (
            <button
              type="button"
              onClick={openCreate}
              className="min-h-[42px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Registrar primer cliente
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Cliente</th>
                  <th className="py-3 px-4 hidden md:table-cell">Teléfono / WhatsApp</th>
                  <th className="py-3 px-4 text-right hidden sm:table-cell">Compras</th>
                  <th className="py-3 px-4 text-right">Saldo pendiente</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      Sin clientes que coincidan con el filtro.
                    </td>
                  </tr>
                ) : (
                  filtered.map((c) => {
                    const waHref = c.phone
                      ? buildWhatsAppHref(
                          c.phone,
                          c.pendingBalance > 0
                            ? `Hola ${c.name}, te saludamos de ${business.name}. Tu saldo pendiente actual es de ${formatMoney(c.pendingBalance, business.currency)}. ¡Gracias!`
                            : `Hola ${c.name}, te saludamos de ${business.name}.`
                        )
                      : '';
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">{c.name}</p>
                          {c.address && (
                            <p className="text-xs text-slate-500 truncate max-w-[260px]">{c.address}</p>
                          )}
                          <p className="text-xs text-slate-500 md:hidden font-mono">
                            {c.phone || 'Sin teléfono'}
                          </p>
                        </td>
                        <td className="py-3 px-4 hidden md:table-cell text-xs font-mono text-slate-700">
                          {c.phone || '—'}
                        </td>
                        <td className="py-3 px-4 text-right hidden sm:table-cell font-mono tabular-nums text-xs text-slate-600">
                          {formatMoney(c.totalPurchases, business.currency)}
                          <span className="block text-[11px] text-slate-400">
                            {c.purchaseCount} {c.purchaseCount === 1 ? 'compra' : 'compras'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                          <span className={c.pendingBalance > 0 ? 'text-amber-700' : 'text-slate-400'}>
                            {formatMoney(c.pendingBalance, business.currency)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            {canManage && c.pendingBalance > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPayTarget(c);
                                  setPayAmount(c.pendingBalance.toFixed(2));
                                  setPayMethod('efectivo');
                                  setPayNotes('');
                                  setError('');
                                }}
                                className="min-h-[34px] px-2.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 text-xs font-semibold hover:bg-teal-100 whitespace-nowrap"
                              >
                                Abonar
                              </button>
                            )}
                            {waHref && (
                              <a
                                href={waHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-green-700 hover:bg-green-50"
                                title="Enviar mensaje por WhatsApp"
                                aria-label="WhatsApp"
                              >
                                <MessageCircle className="w-4 h-4" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => setHistoryTarget(c)}
                              className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                              title="Ver historial"
                              aria-label="Historial"
                            >
                              <History className="w-4 h-4" />
                            </button>
                            {canManage && (
                              <button
                                type="button"
                                onClick={() => openEdit(c)}
                                className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                                title="Editar cliente"
                                aria-label="Editar"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create/Edit Customer Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4">
          <form
            onSubmit={handleSaveCustomer}
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 flex flex-col max-h-[92vh]"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {form.id ? 'Editar cliente' : 'Nuevo cliente'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="cli-name">
                  Nombre completo *
                </label>
                <input
                  id="cli-name"
                  type="text"
                  required
                  maxLength={120}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ej. María López"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="cli-phone">
                  Teléfono / WhatsApp
                </label>
                <input
                  id="cli-phone"
                  type="tel"
                  maxLength={40}
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="Ej. 5215512345678"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="cli-addr">
                  Dirección
                </label>
                <input
                  id="cli-addr"
                  type="text"
                  maxLength={240}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Calle, número, colonia"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="cli-limit">
                  Límite de crédito ({business.currency}, opcional)
                </label>
                <input
                  id="cli-limit"
                  type="number"
                  min="0"
                  step="10"
                  value={form.creditLimit}
                  onChange={(e) => setForm({ ...form, creditLimit: e.target.value })}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="cli-notes">
                  Notas (opcional)
                </label>
                <textarea
                  id="cli-notes"
                  rows={2}
                  maxLength={240}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Referencia, horario de entrega..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>
            <div className="p-4 border-t border-slate-200 flex gap-2.5">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex-1 min-h-[42px] rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 min-h-[42px] rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60"
              >
                {saving ? 'Guardando...' : form.id ? 'Guardar' : 'Crear cliente'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Abono Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={handleRegisterPayment}
            className="w-full max-w-md bg-white rounded-xl border border-slate-200 p-6 space-y-4"
          >
            <div>
              <h2 className="text-base font-semibold text-slate-900">Registrar abono</h2>
              <p className="text-xs text-slate-600 mt-1">
                {payTarget.name} · Saldo actual:{' '}
                <strong className="font-mono text-amber-700">
                  {formatMoney(payTarget.pendingBalance, business.currency)}
                </strong>
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="pay-amount">
                Monto del abono ({business.currency})
              </label>
              <input
                id="pay-amount"
                type="number"
                required
                min="0.5"
                step="0.5"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 text-base font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">Método de pago</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'efectivo', label: 'Efectivo', icon: Banknote },
                    { id: 'tarjeta', label: 'Tarjeta', icon: CreditCard },
                    { id: 'transferencia', label: 'Transf.', icon: Smartphone },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPayMethod(id)}
                    className={`min-h-[40px] px-2 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 ${
                      payMethod === id
                        ? 'border-teal-700 bg-teal-50 text-teal-900'
                        : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {activeSession && payMethod === 'efectivo' && (
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={payAddToCash}
                  onChange={(e) => setPayAddToCash(e.target.checked)}
                  className="w-4 h-4 accent-teal-700"
                />
                <span>Sumar este abono como entrada en la caja abierta</span>
              </label>
            )}

            <input
              type="text"
              maxLength={240}
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              placeholder="Nota del abono (opcional)"
              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-teal-600"
            />

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="flex-1 min-h-[42px] rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={paying}
                className="flex-1 min-h-[42px] rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60"
              >
                {paying ? 'Registrando...' : 'Guardar abono'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* History Modal */}
      {historyTarget && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4">
          <div className="w-full sm:max-w-xl bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 flex flex-col max-h-[88vh]">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{historyTarget.name}</h2>
                <p className="text-xs text-slate-500">
                  Saldo pendiente:{' '}
                  <strong className="font-mono text-amber-700">
                    {formatMoney(historyTarget.pendingBalance, business.currency)}
                  </strong>
                  {' · '}Compras: {historySales.length} · Abonos: {historyPayments.length}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-5">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  Compras registradas
                </h3>
                {historySales.length === 0 ? (
                  <p className="text-xs text-slate-500">Sin compras vinculadas todavía.</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {historySales.map((s) => (
                      <div key={s.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-mono font-semibold text-slate-900">{s.folio}</p>
                          <p className="text-slate-500">
                            {formatDateTime(s.createdAt)} · {PAYMENT_LABELS[s.paymentMethod]}
                            {s.status === 'cancelada' ? ' · Cancelada' : ''}
                          </p>
                        </div>
                        <span className="font-mono font-semibold tabular-nums text-slate-900">
                          {formatMoney(s.total, business.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">
                  Abonos realizados
                </h3>
                {historyPayments.length === 0 ? (
                  <p className="text-xs text-slate-500">Sin abonos registrados todavía.</p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {historyPayments.map((p) => (
                      <div key={p.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-medium text-slate-900">
                            {PAYMENT_LABELS[p.paymentMethod]} · {p.createdByName}
                          </p>
                          <p className="text-slate-500">
                            {formatDateTime(p.createdAt)}
                            {p.notes ? ` · ${p.notes}` : ''}
                          </p>
                        </div>
                        <span className="font-mono font-semibold tabular-nums text-teal-800">
                          -{formatMoney(p.amount, business.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="p-4 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setHistoryTarget(null)}
                className="min-h-[40px] px-4 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
