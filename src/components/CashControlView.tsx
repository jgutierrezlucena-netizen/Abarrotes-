import React, { useState } from 'react';
import { doc, increment, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  CheckCircle2,
  FileSpreadsheet,
  Lock,
  Unlock,
  Wallet,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { exportCashSessionsToExcel } from '../lib/exports';
import {
  formatDateTime,
  formatMoney,
  hasRolePermission,
  makeSafeId,
  round2,
} from '../lib/format';
import type {
  Business,
  BusinessMember,
  CashMovement,
  CashSession,
} from '../types/pos';

interface CashControlViewProps {
  business: Business;
  member: BusinessMember;
  activeSession: CashSession | null;
  sessions: CashSession[];
  movements: CashMovement[];
}

export function CashControlView({
  business,
  member,
  activeSession,
  sessions,
  movements,
}: CashControlViewProps) {
  const canOperate = hasRolePermission(member.role, 'cash');

  const [openingInput, setOpeningInput] = useState('500');
  const [movementType, setMovementType] = useState<'entrada' | 'salida'>('entrada');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementReason, setMovementReason] = useState('');
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [countedInput, setCountedInput] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const sessionMovements = activeSession
    ? movements.filter((m) => m.sessionId === activeSession.id)
    : [];

  async function handleOpenCash(e: React.FormEvent) {
    e.preventDefault();
    if (!canOperate) return;
    const amount = round2(Math.max(0, Number(openingInput) || 0));
    setSubmitting(true);
    setError('');
    const sessionId = makeSafeId('cash');

    try {
      await setDoc(doc(db, 'businesses', business.id, 'cashSessions', sessionId), {
        businessId: business.id,
        status: 'abierta',
        openedByUid: member.uid,
        openedByName: member.displayName,
        openingAmount: amount,
        expectedCash: amount,
        countedCash: 0,
        difference: 0,
        totalSalesCash: 0,
        totalSalesCard: 0,
        totalSalesTransfer: 0,
        totalSalesFiado: 0,
        totalSalesCount: 0,
        totalDeposits: 0,
        totalWithdrawals: 0,
        closedByUid: '',
        closedByName: '',
        notes: '',
        openedAt: serverTimestamp(),
        closedAt: '',
        updatedAt: serverTimestamp(),
      });
      setNotice('Caja abierta correctamente.');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/cashSessions`);
      } catch {
        setError('No se pudo abrir la caja. Intenta de nuevo.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddMovement(e: React.FormEvent) {
    e.preventDefault();
    if (!canOperate || !activeSession) return;
    const amount = round2(Number(movementAmount) || 0);
    const reason = movementReason.trim();
    if (amount <= 0) {
      setError('Ingresa un monto mayor a cero.');
      return;
    }
    if (!reason) {
      setError('Describe brevemente el motivo del movimiento.');
      return;
    }

    setSubmitting(true);
    setError('');
    const moveId = makeSafeId('mov');

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'businesses', business.id, 'cashMovements', moveId), {
        businessId: business.id,
        sessionId: activeSession.id,
        type: movementType,
        amount,
        reason: reason.slice(0, 200),
        userUid: member.uid,
        userName: member.displayName,
        createdAt: serverTimestamp(),
      });

      const sessionRef = doc(db, 'businesses', business.id, 'cashSessions', activeSession.id);
      if (movementType === 'entrada') {
        batch.update(sessionRef, {
          totalDeposits: increment(amount),
          expectedCash: increment(amount),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(sessionRef, {
          totalWithdrawals: increment(amount),
          expectedCash: increment(-amount),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setMovementAmount('');
      setMovementReason('');
      setNotice(
        movementType === 'entrada' ? 'Entrada de efectivo registrada.' : 'Salida de efectivo registrada.'
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/cashMovements`);
      } catch {
        setError('No se pudo registrar el movimiento.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCloseCash(e: React.FormEvent) {
    e.preventDefault();
    if (!canOperate || !activeSession) return;
    const counted = round2(Math.max(0, Number(countedInput) || 0));
    const diff = round2(counted - activeSession.expectedCash);

    setSubmitting(true);
    setError('');
    try {
      const batch = writeBatch(db);
      const sessionRef = doc(db, 'businesses', business.id, 'cashSessions', activeSession.id);
      batch.update(sessionRef, {
        status: 'cerrada',
        countedCash: counted,
        difference: diff,
        closedByUid: member.uid,
        closedByName: member.displayName,
        notes: closeNotes.trim().slice(0, 300),
        closedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });

      // Automatic backup metadata log on cash closing
      const backupRef = doc(db, 'businesses', business.id, 'backups', makeSafeId('bkp'));
      batch.set(backupRef, {
        businessId: business.id,
        label: `Cierre de caja (${formatMoney(activeSession.totalSalesCash + activeSession.totalSalesCard + activeSession.totalSalesTransfer, business.currency)})`,
        productCount: 0,
        saleCount: activeSession.totalSalesCount,
        totalSalesAmount: round2(
          activeSession.totalSalesCash +
            activeSession.totalSalesCard +
            activeSession.totalSalesTransfer
        ),
        createdByUid: member.uid,
        createdByName: member.displayName,
        source: 'automatico',
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setShowCloseModal(false);
      setCountedInput('');
      setCloseNotes('');
      setNotice('Corte de caja realizado y respaldo automático registrado en la nube.');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `businesses/${business.id}/cashSessions`);
      } catch {
        setError('No se pudo cerrar la caja.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  const countedPreview = Number(countedInput);
  const diffPreview =
    activeSession && countedInput !== '' && !Number.isNaN(countedPreview)
      ? round2(countedPreview - activeSession.expectedCash)
      : null;

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl mx-auto w-full pb-24 lg:pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Control de caja</h1>
          <p className="text-sm text-slate-600">
            Apertura de turno, entradas, salidas de efectivo y corte diario con arqueo.
          </p>
        </div>
        <button
          type="button"
          onClick={() => exportCashSessionsToExcel(business, sessions)}
          className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
        >
          <FileSpreadsheet className="w-4 h-4 text-teal-700" />
          <span>Exportar cortes (.xlsx)</span>
        </button>
      </div>

      {notice && (
        <div className="rounded-lg bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      {!activeSession ? (
        <section className="bg-white border border-slate-200 rounded-xl p-6 max-w-lg">
          <div className="flex items-center gap-2.5 mb-3">
            <Wallet className="w-5 h-5 text-slate-500" />
            <h2 className="text-base font-semibold text-slate-900">Caja cerrada</h2>
          </div>
          <p className="text-sm text-slate-600 mb-5">
            Inicia el turno indicando el fondo de efectivo con el que arrancas en caja para llevar el control exacto de cobros y cambios.
          </p>

          {canOperate ? (
            <form onSubmit={handleOpenCash} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="opening-amt">
                  Fondo inicial ({business.currency})
                </label>
                <input
                  id="opening-amt"
                  type="number"
                  min="0"
                  step="0.5"
                  required
                  value={openingInput}
                  onChange={(e) => setOpeningInput(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 text-base font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[46px] rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Unlock className="w-4 h-4" />
                <span>{submitting ? 'Abriendo caja...' : 'Abrir turno de caja'}</span>
              </button>
            </form>
          ) : (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5">
              Tu rol actual ({member.role}) no tiene permisos para abrir o cerrar caja.
            </p>
          )}
        </section>
      ) : (
        <div className="space-y-5">
          {/* Active Session Summary */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Turno activo</h2>
                <p className="text-xs text-slate-500">
                  Abierto por {activeSession.openedByName} · {formatDateTime(activeSession.openedAt)}
                </p>
              </div>
              {canOperate && (
                <button
                  type="button"
                  onClick={() => {
                    setCountedInput(activeSession.expectedCash.toFixed(2));
                    setShowCloseModal(true);
                  }}
                  className="min-h-[40px] px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Realizar corte y cerrar caja</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200">
              <div className="p-4">
                <p className="text-xs text-slate-500">Efectivo esperado</p>
                <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-teal-800">
                  {formatMoney(activeSession.expectedCash, business.currency)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  Fondo: {formatMoney(activeSession.openingAmount, business.currency)}
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-slate-500">Ventas en efectivo</p>
                <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                  {formatMoney(activeSession.totalSalesCash, business.currency)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  {activeSession.totalSalesCount} tickets en turno
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-slate-500">Tarjeta y transferencia</p>
                <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
                  {formatMoney(
                    activeSession.totalSalesCard + activeSession.totalSalesTransfer,
                    business.currency
                  )}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                  T: {formatMoney(activeSession.totalSalesCard, business.currency)} · Tr:{' '}
                  {formatMoney(activeSession.totalSalesTransfer, business.currency)}
                  {(activeSession.totalSalesFiado || 0) > 0
                    ? ` · Fiado: ${formatMoney(activeSession.totalSalesFiado || 0, business.currency)}`
                    : ''}
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-slate-500">Entradas / Salidas</p>
                <p className="mt-1 text-sm font-mono tabular-nums text-green-700 font-semibold">
                  +{formatMoney(activeSession.totalDeposits, business.currency)}
                </p>
                <p className="text-sm font-mono tabular-nums text-red-700 font-semibold">
                  -{formatMoney(activeSession.totalWithdrawals, business.currency)}
                </p>
              </div>
            </div>
          </section>

          {/* Cash Movements */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
            {canOperate && (
              <form
                onSubmit={handleAddMovement}
                className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit"
              >
                <h3 className="text-sm font-semibold text-slate-900">Registrar movimiento</h3>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMovementType('entrada')}
                    className={`min-h-[42px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                      movementType === 'entrada'
                        ? 'border-green-700 bg-green-50 text-green-800'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <ArrowDownCircle className="w-4 h-4" />
                    Entrada
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovementType('salida')}
                    className={`min-h-[42px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                      movementType === 'salida'
                        ? 'border-red-700 bg-red-50 text-red-800'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <ArrowUpCircle className="w-4 h-4" />
                    Salida
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="mov-amt">
                    Monto ({business.currency})
                  </label>
                  <input
                    id="mov-amt"
                    type="number"
                    required
                    min="0.5"
                    step="0.5"
                    value={movementAmount}
                    onChange={(e) => setMovementAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="mov-reason">
                    Concepto / motivo
                  </label>
                  <input
                    id="mov-reason"
                    type="text"
                    required
                    maxLength={200}
                    value={movementReason}
                    onChange={(e) => setMovementReason(e.target.value)}
                    placeholder={
                      movementType === 'entrada'
                        ? 'Ej. Refuerzo de cambio'
                        : 'Ej. Pago a proveedor de pan'
                    }
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[42px] rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60"
                >
                  Guardar {movementType}
                </button>
              </form>
            )}

            <section
              className={`${
                canOperate ? 'lg:col-span-3' : 'lg:col-span-5'
              } bg-white border border-slate-200 rounded-xl overflow-hidden`}
            >
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">Movimientos del turno</h3>
              </div>
              {sessionMovements.length === 0 ? (
                <p className="p-6 text-sm text-slate-500 text-center">
                  No hay entradas ni salidas registradas en este turno.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {sessionMovements.map((m) => (
                    <div key={m.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">{m.reason}</p>
                        <p className="text-xs text-slate-500">
                          {m.type === 'entrada' ? 'Entrada' : 'Salida'} · {m.userName} ·{' '}
                          {formatDateTime(m.createdAt)}
                        </p>
                      </div>
                      <span
                        className={`font-mono tabular-nums font-semibold shrink-0 ${
                          m.type === 'entrada' ? 'text-green-700' : 'text-red-700'
                        }`}
                      >
                        {m.type === 'entrada' ? '+' : '-'}
                        {formatMoney(m.amount, business.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Historical Cash Closings */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">Historial de cortes de caja</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Apertura</th>
                <th className="py-3 px-4">Responsable</th>
                <th className="py-3 px-4 text-right">Ventas</th>
                <th className="py-3 px-4 text-right hidden sm:table-cell">Esperado</th>
                <th className="py-3 px-4 text-right hidden sm:table-cell">Contado</th>
                <th className="py-3 px-4 text-right">Diferencia</th>
                <th className="py-3 px-4">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
              {sessions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Aún no hay turnos registrados.
                  </td>
                </tr>
              ) : (
                sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {formatDateTime(s.openedAt)}
                    </td>
                    <td className="py-3 px-4 text-slate-700">{s.openedByName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      {formatMoney(
                        s.totalSalesCash + s.totalSalesCard + s.totalSalesTransfer,
                        business.currency
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 hidden sm:table-cell">
                      {formatMoney(s.expectedCash, business.currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 hidden sm:table-cell">
                      {s.status === 'cerrada' ? formatMoney(s.countedCash, business.currency) : '—'}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                        s.status !== 'cerrada'
                          ? 'text-slate-400'
                          : s.difference < 0
                          ? 'text-red-700'
                          : s.difference > 0
                          ? 'text-amber-700'
                          : 'text-green-700'
                      }`}
                    >
                      {s.status === 'cerrada' ? formatMoney(s.difference, business.currency) : '—'}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700">
                      {s.status === 'abierta' ? 'Abierta' : 'Cerrada'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Close Cash Modal */}
      {showCloseModal && activeSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={handleCloseCash}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div>
              <h2 className="text-base font-semibold text-slate-900">Corte y cierre de caja</h2>
              <p className="text-xs text-slate-500 mt-1">
                Efectivo esperado en sistema:{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {formatMoney(activeSession.expectedCash, business.currency)}
                </span>
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="counted-cash">
                Efectivo contado físicamente ({business.currency})
              </label>
              <input
                id="counted-cash"
                type="number"
                required
                min="0"
                step="0.5"
                value={countedInput}
                onChange={(e) => setCountedInput(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 text-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            {diffPreview !== null && (
              <div
                className={`rounded-lg px-3.5 py-2.5 text-xs flex justify-between font-medium ${
                  diffPreview === 0
                    ? 'bg-green-50 border border-green-200 text-green-800'
                    : diffPreview > 0
                    ? 'bg-amber-50 border border-amber-200 text-amber-900'
                    : 'bg-red-50 border border-red-200 text-red-800'
                }`}
              >
                <span>
                  {diffPreview === 0
                    ? 'Caja cuadrada exacta'
                    : diffPreview > 0
                    ? 'Sobrante detectado'
                    : 'Faltante detectado'}
                </span>
                <span className="font-mono tabular-nums font-bold">
                  {formatMoney(diffPreview, business.currency)}
                </span>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="close-notes">
                Observaciones (opcional)
              </label>
              <textarea
                id="close-notes"
                rows={2}
                maxLength={300}
                value={closeNotes}
                onChange={(e) => setCloseNotes(e.target.value)}
                placeholder="Notas del corte o entrega de turno..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowCloseModal(false)}
                className="flex-1 min-h-[44px] rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 min-h-[44px] rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-60"
              >
                {submitting ? 'Cerrando...' : 'Confirmar cierre'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
