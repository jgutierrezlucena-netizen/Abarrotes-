import React, { useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Bluetooth,
  CheckCircle2,
  CreditCard,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Usb,
  Wifi,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { formatDateTime, formatMoney, makeSafeId } from '../lib/format';
import {
  TERMINAL_CONNECTION_LABELS,
  TERMINAL_PROVIDER_LABELS,
  TERMINAL_STATUS_LABELS,
  TERMINAL_TX_STATUS_LABELS,
  type Business,
  type BusinessMember,
  type PaymentTerminal,
  type TerminalConnectionType,
  type TerminalProvider,
  type TerminalStatus,
  type TerminalTransaction,
  type TerminalTxStatus,
} from '../types/pos';

interface PaymentTerminalsPanelProps {
  business: Business;
  member: BusinessMember;
  terminals: PaymentTerminal[];
  transactions: TerminalTransaction[];
  canManage: boolean;
}

const PROVIDERS: TerminalProvider[] = [
  'mercadopago',
  'clip',
  'stripe_terminal',
  'square',
  'sumup',
  'zettle',
  'verifone',
  'ingenico',
  'generico_usb',
];

const CONNECTIONS: TerminalConnectionType[] = ['nube_api', 'bluetooth', 'usb_serial', 'wifi_lan'];

function getStatusTextColor(status: TerminalStatus): string {
  switch (status) {
    case 'conectada':
      return 'text-green-700';
    case 'sincronizando':
      return 'text-teal-700';
    case 'error':
      return 'text-red-700';
    case 'desconectada':
    default:
      return 'text-slate-500';
  }
}

function getTxStatusTextColor(status: TerminalTxStatus): string {
  switch (status) {
    case 'aprobado':
      return 'text-green-700';
    case 'pendiente_sync':
      return 'text-amber-700';
    case 'rechazado':
    case 'cancelado':
    default:
      return 'text-red-700';
  }
}

export function PaymentTerminalsPanel({
  business,
  member,
  terminals,
  transactions,
  canManage,
}: PaymentTerminalsPanelProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PaymentTerminal | null>(null);

  const [name, setName] = useState('');
  const [provider, setProvider] = useState<TerminalProvider>('mercadopago');
  const [connectionType, setConnectionType] = useState<TerminalConnectionType>('nube_api');
  const [deviceId, setDeviceId] = useState('');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [merchantRef, setMerchantRef] = useState('');
  const [autoSyncSales, setAutoSyncSales] = useState(true);
  const [active, setActive] = useState(true);

  const [saving, setSaving] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [deletingTarget, setDeletingTarget] = useState<PaymentTerminal | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const openCreate = () => {
    setEditing(null);
    setName('');
    setProvider('mercadopago');
    setConnectionType('nube_api');
    setDeviceId('');
    setEndpointUrl('');
    setMerchantRef('');
    setAutoSyncSales(true);
    setActive(true);
    setError('');
    setModalOpen(true);
  };

  const openEdit = (t: PaymentTerminal) => {
    setEditing(t);
    setName(t.name);
    setProvider(t.provider);
    setConnectionType(t.connectionType);
    setDeviceId(t.deviceId);
    setEndpointUrl(t.endpointUrl);
    setMerchantRef(t.merchantRef);
    setAutoSyncSales(t.autoSyncSales);
    setActive(t.active);
    setError('');
    setModalOpen(true);
  };

  async function handleSaveTerminal(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Ingresa un nombre para identificar la máquina de pago.');
      return;
    }

    const cleanEndpoint = endpointUrl.trim().slice(0, 240);
    if (cleanEndpoint && !/^https?:\/\//i.test(cleanEndpoint)) {
      setError('La URL del puente o API debe comenzar con https:// o http://.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    const id = editing?.id || makeSafeId('term');

    try {
      const ref = doc(db, 'businesses', business.id, 'paymentTerminals', id);
      if (editing) {
        await updateDoc(ref, {
          name: cleanName.slice(0, 80),
          provider,
          connectionType,
          deviceId: deviceId.trim().slice(0, 80),
          endpointUrl: cleanEndpoint,
          merchantRef: merchantRef.trim().slice(0, 80),
          autoSyncSales,
          active,
          updatedAt: serverTimestamp(),
        });
        setNotice(`Terminal "${cleanName}" actualizada correctamente.`);
      } else {
        await setDoc(ref, {
          businessId: business.id,
          name: cleanName.slice(0, 80),
          provider,
          connectionType,
          deviceId: deviceId.trim().slice(0, 80),
          endpointUrl: cleanEndpoint,
          merchantRef: merchantRef.trim().slice(0, 80),
          status: 'desconectada' as TerminalStatus,
          autoSyncSales,
          lastSyncAt: '',
          lastError: '',
          active,
          createdBy: member.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setNotice(`Terminal "${cleanName}" agregada. Pulsa "Sincronizar" para verificar su conexión.`);
      }
      setModalOpen(false);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/paymentTerminals/${id}`);
      } catch {
        setError('No se pudo guardar la terminal. Verifica tus permisos de administrador.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSyncTerminal(terminal: PaymentTerminal) {
    setSyncingId(terminal.id);
    setNotice('');
    setError('');
    const ref = doc(db, 'businesses', business.id, 'paymentTerminals', terminal.id);
    const nowIso = new Date().toISOString();

    let nextStatus: TerminalStatus = 'conectada';
    let lastError = '';

    try {
      if (terminal.connectionType === 'usb_serial') {
        const nav = navigator as Navigator & {
          serial?: { requestPort: () => Promise<{ open: (opts: { baudRate: number }) => Promise<void>; close: () => Promise<void> }> };
        };
        if (nav.serial) {
          const port = await nav.serial.requestPort();
          await port.open({ baudRate: 9600 });
          await port.close();
          nextStatus = 'conectada';
        } else {
          nextStatus = 'error';
          lastError = 'Este navegador no soporta Web Serial (usa Chrome o Edge en PC/Android).';
        }
      } else if (terminal.connectionType === 'bluetooth') {
        const nav = navigator as Navigator & {
          bluetooth?: { requestDevice: (opts: { acceptAllDevices: boolean }) => Promise<{ name?: string }> };
        };
        if (nav.bluetooth) {
          await nav.bluetooth.requestDevice({ acceptAllDevices: true });
          nextStatus = 'conectada';
        } else {
          nextStatus = 'error';
          lastError = 'Web Bluetooth no disponible en este navegador. Sincronización manual habilitada.';
        }
      } else if (terminal.endpointUrl) {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          await fetch(terminal.endpointUrl, {
            method: 'GET',
            mode: 'no-cors',
            signal: controller.signal,
          });
          clearTimeout(timer);
          nextStatus = 'conectada';
        } catch {
          nextStatus = 'error';
          lastError = 'No hubo respuesta del puente o API en la URL configurada.';
        }
      } else {
        // Cloud / manual sync registration across devices
        nextStatus = navigator.onLine ? 'conectada' : 'desconectada';
        if (!navigator.onLine) {
          lastError = 'Sin conexión a internet. Se sincronizará al volver la red.';
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('no port selected') || msg.toLowerCase().includes('cancelled')) {
        nextStatus = 'desconectada';
        lastError = 'Selección de dispositivo cancelada.';
      } else {
        nextStatus = 'error';
        lastError = 'No se pudo completar la conexión directa con el dispositivo.';
      }
    }

    try {
      await updateDoc(ref, {
        status: nextStatus,
        lastSyncAt: nowIso,
        lastError: lastError.slice(0, 200),
        updatedAt: serverTimestamp(),
      });
      if (nextStatus === 'conectada') {
        setNotice(`Terminal "${terminal.name}" sincronizada correctamente.`);
      } else {
        setError(lastError || `No se pudo conectar "${terminal.name}".`);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${business.id}/paymentTerminals/${terminal.id}`);
    } finally {
      setSyncingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!canManage || !deletingTarget) return;
    try {
      await deleteDoc(doc(db, 'businesses', business.id, 'paymentTerminals', deletingTarget.id));
      setNotice(`Terminal "${deletingTarget.name}" eliminada.`);
      setDeletingTarget(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `businesses/${business.id}/paymentTerminals/${deletingTarget.id}`);
    }
  }

  async function handleUpdateTxStatus(tx: TerminalTransaction, nextStatus: TerminalTxStatus) {
    try {
      await updateDoc(doc(db, 'businesses', business.id, 'terminalTransactions', tx.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${business.id}/terminalTransactions/${tx.id}`);
    }
  }

  const getConnIcon = (conn: TerminalConnectionType) => {
    switch (conn) {
      case 'bluetooth':
        return <Bluetooth className="w-3.5 h-3.5 text-slate-500" />;
      case 'usb_serial':
        return <Usb className="w-3.5 h-3.5 text-slate-500" />;
      case 'wifi_lan':
      case 'nube_api':
      default:
        return <Wifi className="w-3.5 h-3.5 text-slate-500" />;
    }
  };

  return (
    <div className="space-y-6">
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
      {error && !modalOpen && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Terminals List */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-teal-700" />
              <span>Máquinas de pago y datáfonos sincronizados</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Conecta terminales Mercado Pago Point, Clip, Stripe, Square, SumUp, Verifone o lectores USB/Bluetooth para registrar cobros con tarjeta en el POS.
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={openCreate}
              className="min-h-[40px] px-3.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Agregar terminal</span>
            </button>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-100 text-[11px] text-slate-600">
          Nota de seguridad: Las llaves privadas o tokens secretos de tu proveedor de pagos no se guardan en el navegador; aquí solo se almacena el ID de terminal, comercio y estado de sincronización.
        </div>

        {terminals.length === 0 ? (
          <div className="p-8 text-center">
            <CreditCard className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-800">Sin terminales configuradas</p>
            <p className="text-xs text-slate-500 mt-1">
              {canManage
                ? 'Agrega tu máquina de pago para seleccionarla y sincronizar cobros con tarjeta al vender.'
                : 'Solicita al administrador configurar las máquinas de pago del local.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {terminals.map((t) => (
              <div
                key={t.id}
                className="px-5 py-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <p className="text-sm font-semibold text-slate-900">{t.name}</p>
                    <span className={`text-xs font-semibold ${getStatusTextColor(t.status)}`}>
                      · {TERMINAL_STATUS_LABELS[t.status]}
                    </span>
                    {!t.active && (
                      <span className="text-xs text-slate-400">· Deshabilitada</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 flex flex-wrap items-center gap-1.5">
                    {getConnIcon(t.connectionType)}
                    <span>{TERMINAL_PROVIDER_LABELS[t.provider]}</span>
                    <span>· {TERMINAL_CONNECTION_LABELS[t.connectionType]}</span>
                    {t.deviceId && <span className="font-mono">· ID: {t.deviceId}</span>}
                  </p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {t.lastSyncAt
                      ? `Última sincronización: ${formatDateTime(t.lastSyncAt)}`
                      : 'Pendiente de primera sincronización'}
                    {t.autoSyncSales ? ' · Sync automático en ventas' : ''}
                  </p>
                  {t.lastError && (
                    <p className="text-[11px] text-red-700">{t.lastError}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={syncingId === t.id}
                    onClick={() => void handleSyncTerminal(t)}
                    className="min-h-[38px] px-3 rounded-lg border border-teal-200 bg-teal-50 text-xs font-medium text-teal-800 hover:bg-teal-100 inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingId === t.id ? 'animate-spin' : ''}`} />
                    <span>{syncingId === t.id ? 'Sincronizando...' : 'Sincronizar'}</span>
                  </button>
                  {canManage && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEdit(t)}
                        className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingTarget(t)}
                        className="min-h-[38px] px-2.5 rounded-lg border border-red-200 bg-white text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center"
                        aria-label={`Eliminar terminal ${t.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Synced Card Transactions Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">
            Transacciones sincronizadas de terminales ({transactions.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Folio</th>
                <th className="py-3 px-4">Terminal</th>
                <th className="py-3 px-4 hidden sm:table-cell">Autorización</th>
                <th className="py-3 px-4 text-right">Monto</th>
                <th className="py-3 px-4">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Aún no hay cobros registrados desde máquinas de pago.
                  </td>
                </tr>
              ) : (
                transactions.slice(0, 50).map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900">
                      {tx.folio}
                      <span className="block font-sans font-normal text-[11px] text-slate-500">
                        {formatDateTime(tx.createdAt)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      <p className="font-medium text-slate-900">{tx.terminalName}</p>
                      <p className="text-[11px] text-slate-500">
                        {TERMINAL_PROVIDER_LABELS[tx.provider]}
                        {tx.cardLast4 ? ` · •••• ${tx.cardLast4}` : ''}
                      </p>
                    </td>
                    <td className="py-3 px-4 hidden sm:table-cell font-mono text-xs text-slate-700">
                      {tx.authCode || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatMoney(tx.amount, tx.currency)}
                    </td>
                    <td className="py-3 px-4">
                      {tx.status === 'pendiente_sync' ? (
                        <button
                          type="button"
                          onClick={() => void handleUpdateTxStatus(tx, 'aprobado')}
                          className="min-h-[32px] px-2.5 rounded-md border border-teal-200 bg-teal-50 text-xs font-medium text-teal-800 hover:bg-teal-100"
                        >
                          Confirmar aprobado
                        </button>
                      ) : (
                        <span className={`text-xs font-semibold ${getTxStatusTextColor(tx.status)}`}>
                          {TERMINAL_TX_STATUS_LABELS[tx.status]}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add/Edit Terminal Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4">
          <form
            onSubmit={handleSaveTerminal}
            className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 flex flex-col max-h-[92vh]"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                {editing ? 'Editar máquina de pago' : 'Conectar máquina de pago'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tm-name">
                  Nombre identificador
                </label>
                <input
                  id="tm-name"
                  type="text"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ej. Terminal Caja Principal"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tm-prov">
                    Marca / Proveedor
                  </label>
                  <select
                    id="tm-prov"
                    value={provider}
                    onChange={(e) => setProvider(e.target.value as TerminalProvider)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    {PROVIDERS.map((p) => (
                      <option key={p} value={p}>
                        {TERMINAL_PROVIDER_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tm-conn">
                    Tipo de conexión
                  </label>
                  <select
                    id="tm-conn"
                    value={connectionType}
                    onChange={(e) => setConnectionType(e.target.value as TerminalConnectionType)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    {CONNECTIONS.map((c) => (
                      <option key={c} value={c}>
                        {TERMINAL_CONNECTION_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tm-dev">
                    No. de serie / ID de terminal
                  </label>
                  <input
                    id="tm-dev"
                    type="text"
                    maxLength={80}
                    value={deviceId}
                    onChange={(e) => setDeviceId(e.target.value)}
                    placeholder="Ej. PAX_A910_0042"
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tm-merch">
                    ID público de comercio (opcional)
                  </label>
                  <input
                    id="tm-merch"
                    type="text"
                    maxLength={80}
                    value={merchantRef}
                    onChange={(e) => setMerchantRef(e.target.value)}
                    placeholder="Sin llaves secretas"
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tm-url">
                  URL del puente local / API (opcional)
                </label>
                <input
                  id="tm-url"
                  type="url"
                  maxLength={240}
                  value={endpointUrl}
                  onChange={(e) => setEndpointUrl(e.target.value)}
                  placeholder="https://mi-puente-local/api/cobro"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>

              <div className="space-y-2 border border-slate-200 rounded-lg p-3">
                <label className="flex items-center justify-between gap-3 text-sm text-slate-800 cursor-pointer">
                  <span>Sincronizar automáticamente cobros con tarjeta desde el POS</span>
                  <input
                    type="checkbox"
                    checked={autoSyncSales}
                    onChange={(e) => setAutoSyncSales(e.target.checked)}
                    className="w-4 h-4 accent-teal-700"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 text-sm text-slate-800 cursor-pointer">
                  <span>Terminal habilitada en caja</span>
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="w-4 h-4 accent-teal-700"
                  />
                </label>
              </div>

              {error && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
                  {error}
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-200 flex gap-2.5">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex-1 min-h-[44px] rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 min-h-[44px] rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60"
              >
                {saving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Agregar terminal'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-sm bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Eliminar terminal</h3>
            <p className="text-sm text-slate-600">
              ¿Eliminar <strong>{deletingTarget.name}</strong>? El historial de cobros ya registrados se conserva.
            </p>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setDeletingTarget(null)}
                className="flex-1 min-h-[40px] rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                className="flex-1 min-h-[40px] rounded-lg bg-red-700 text-white text-sm font-semibold hover:bg-red-800"
              >
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
