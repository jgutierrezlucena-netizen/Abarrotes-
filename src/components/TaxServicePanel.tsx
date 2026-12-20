import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  Download,
  FileJson,
  FileSpreadsheet,
  Landmark,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { formatDateTime, formatMoney } from '../lib/format';
import {
  DEFAULT_TAX_CONFIG,
  TAX_COUNTRY_DEFAULT_AUTHORITY,
  TAX_COUNTRY_LABELS,
  TAX_DOC_STATUS_LABELS,
  TAX_ID_LABEL_BY_COUNTRY,
  type Business,
  type BusinessMember,
  type TaxCountry,
  type TaxDocument,
  type TaxDocumentStatus,
  type TaxEnvironment,
  type TaxServiceConfig,
} from '../types/pos';

interface TaxServicePanelProps {
  business: Business;
  member: BusinessMember;
  taxConfig: TaxServiceConfig | null;
  taxDocuments: TaxDocument[];
  canManage: boolean;
}

const COUNTRIES: TaxCountry[] = ['MX', 'CO', 'PE', 'CL', 'AR', 'EC', 'ES', 'OTRO'];

function getDocStatusColor(status: TaxDocumentStatus): string {
  switch (status) {
    case 'timbrada':
      return 'text-green-700';
    case 'enviada':
      return 'text-teal-700';
    case 'pendiente_envio':
      return 'text-amber-700';
    case 'error':
    case 'cancelada':
    default:
      return 'text-red-700';
  }
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function TaxServicePanel({
  business,
  member,
  taxConfig,
  taxDocuments,
  canManage,
}: TaxServicePanelProps) {
  const [draft, setDraft] = useState<TaxServiceConfig>(
    taxConfig || DEFAULT_TAX_CONFIG(business.id, member.uid, business.taxRate || 0)
  );
  const [syncBusinessTaxRate, setSyncBusinessTaxRate] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setDraft(taxConfig || DEFAULT_TAX_CONFIG(business.id, member.uid, business.taxRate || 0));
  }, [taxConfig, business.id, member.uid, business.taxRate]);

  const taxIdLabel = TAX_ID_LABEL_BY_COUNTRY[draft.country];

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    setError('');
    setNotice('');

    const cleanEndpoint = draft.apiEndpoint.trim().slice(0, 240);
    if (cleanEndpoint && !/^https?:\/\//i.test(cleanEndpoint)) {
      setError('La URL del servicio fiscal o PAC debe comenzar con https:// o http://.');
      return;
    }

    const cleanRate = Math.max(0, Math.min(50, Number(draft.defaultTaxRate) || 0));
    const cleanNextFolio = Math.max(1, Math.min(100000000, Math.round(Number(draft.nextFolio) || 1)));
    const nowIso = new Date().toISOString();
    const isConfigured = Boolean(draft.taxId.trim() && draft.legalName.trim());

    setSaving(true);
    try {
      await setDoc(doc(db, 'businesses', business.id, 'taxConfig', 'default'), {
        businessId: business.id,
        enabled: Boolean(draft.enabled),
        country: draft.country,
        authority: draft.authority,
        pacProvider: draft.pacProvider.trim().slice(0, 80),
        environment: draft.environment,
        taxId: draft.taxId.trim().toUpperCase().slice(0, 40),
        legalName: draft.legalName.trim().slice(0, 160),
        fiscalRegime: draft.fiscalRegime.trim().slice(0, 120),
        postalCode: draft.postalCode.trim().slice(0, 20),
        defaultTaxRate: cleanRate,
        autoIssueInvoice: Boolean(draft.autoIssueInvoice),
        invoiceSeries: (draft.invoiceSeries.trim() || 'FA').toUpperCase().slice(0, 16),
        nextFolio: cleanNextFolio,
        apiEndpoint: cleanEndpoint,
        clientIdPublic: draft.clientIdPublic.trim().slice(0, 120),
        connectionStatus: draft.enabled && isConfigured ? 'configurado' : 'no_configurado',
        lastTestedAt: draft.lastTestedAt || '',
        lastSyncAt: nowIso,
        updatedBy: member.uid,
        updatedAt: serverTimestamp(),
      });

      if (syncBusinessTaxRate) {
        await updateDoc(doc(db, 'businesses', business.id), {
          taxRate: cleanRate,
          updatedAt: serverTimestamp(),
        });
      }

      setNotice('Configuración del servicio de impuestos guardada y sincronizada.');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/taxConfig/default`);
      } catch {
        setError('No se pudo guardar la configuración fiscal. Verifica tus permisos de administrador.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    setError('');
    setNotice('');
    if (!draft.taxId.trim() || !draft.legalName.trim()) {
      setError(`Completa al menos tu ${taxIdLabel} y Razón social antes de probar la conexión.`);
      return;
    }

    setTesting(true);
    const nowIso = new Date().toISOString();
    let status: TaxServiceConfig['connectionStatus'] = 'configurado';
    let message = `Datos fiscales validados para ${draft.authority} (${draft.environment}).`;

    if (draft.apiEndpoint.trim()) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        await fetch(draft.apiEndpoint.trim(), {
          method: 'GET',
          mode: 'no-cors',
          signal: controller.signal,
        });
        clearTimeout(timer);
        message = `Conexión verificada hacia el endpoint de ${draft.pacProvider || draft.authority}.`;
      } catch {
        status = 'error';
        message = 'No se pudo alcanzar la URL configurada. Verifica el enlace o tu conexión a internet.';
      }
    }

    setDraft((prev) => ({
      ...prev,
      connectionStatus: status,
      lastTestedAt: nowIso,
    }));

    if (status === 'error') {
      setError(message);
    } else {
      setNotice(message);
    }
    setTesting(false);
  }

  async function handleUpdateDocStatus(docItem: TaxDocument, nextStatus: TaxDocumentStatus) {
    try {
      await updateDoc(doc(db, 'businesses', business.id, 'taxDocuments', docItem.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${business.id}/taxDocuments/${docItem.id}`);
    }
  }

  function handleExportFiscalJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      business: {
        name: business.name,
        taxId: draft.taxId,
        legalName: draft.legalName,
        authority: draft.authority,
        country: draft.country,
        environment: draft.environment,
        fiscalRegime: draft.fiscalRegime,
        postalCode: draft.postalCode,
      },
      documents: taxDocuments.map((d) => ({
        folio: d.folio,
        series: d.series,
        dateKey: d.dateKey,
        customerTaxId: d.customerTaxId,
        customerName: d.customerName,
        customerEmail: d.customerEmail,
        subtotal: d.subtotal,
        taxAmount: d.taxAmount,
        total: d.total,
        currency: d.currency,
        status: d.status,
        externalUuid: d.externalUuid,
      })),
    };
    downloadFile(
      `lote_fiscal_${draft.authority}_${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
  }

  function handleExportFiscalCsv() {
    const header = [
      'Fecha',
      'Serie',
      'Folio',
      'Autoridad',
      'Entorno',
      'ID Fiscal Receptor',
      'Nombre Receptor',
      'Correo Receptor',
      'Subtotal',
      'Impuesto',
      'Total',
      'Moneda',
      'Estado',
      'UUID Externo',
    ];
    const rows = taxDocuments.map((d) =>
      [
        d.dateKey,
        d.series,
        d.folio,
        d.authority,
        d.environment,
        d.customerTaxId,
        d.customerName,
        d.customerEmail,
        d.subtotal.toFixed(2),
        d.taxAmount.toFixed(2),
        d.total.toFixed(2),
        d.currency,
        TAX_DOC_STATUS_LABELS[d.status],
        d.externalUuid,
      ]
        .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
        .join(',')
    );
    downloadFile(
      `reporte_fiscal_${draft.authority}_${new Date().toISOString().slice(0, 10)}.csv`,
      '\uFEFF' + [header.join(','), ...rows].join('\n'),
      'text/csv;charset=utf-8;'
    );
  }

  const pendingCount = taxDocuments.filter((d) => d.status === 'pendiente_envio').length;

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
      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Fiscal Configuration Form */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Landmark className="w-4 h-4 text-teal-700" />
              <span>Conexión con servicio de impuestos / facturación electrónica</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compatible con SAT (México), DIAN (Colombia), SUNAT (Perú), SII (Chile), AFIP (Argentina), SRI (Ecuador), AEAT (España) o API personalizada.
            </p>
          </div>
          <span
            className={`text-xs font-semibold ${
              draft.connectionStatus === 'configurado'
                ? 'text-green-700'
                : draft.connectionStatus === 'error'
                ? 'text-red-700'
                : 'text-slate-500'
            }`}
          >
            {draft.connectionStatus === 'configurado'
              ? 'Configurado'
              : draft.connectionStatus === 'error'
              ? 'Revisar conexión'
              : 'Sin configurar'}
          </span>
        </div>

        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-[11px] text-amber-900 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Por seguridad, no ingreses certificados digitales privados (CSD .key/.cer), contraseñas fiscales ni llaves API secretas aquí. Configúralas en tu PAC o servidor fiscal y usa este panel para sincronizar datos, series, colas de facturación y exportación para tu contador.
          </span>
        </div>

        {!canManage && (
          <div className="rounded-lg bg-slate-100 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600">
            Solo el Administrador puede modificar la conexión con el servicio de impuestos.
          </div>
        )}

        <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50/70 text-sm text-slate-800 cursor-pointer">
          <span className="font-medium">Habilitar registro y cola de facturación fiscal en el POS</span>
          <input
            type="checkbox"
            disabled={!canManage}
            checked={draft.enabled}
            onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
            className="w-4 h-4 accent-teal-700"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tax-country">
              País / Autoridad fiscal
            </label>
            <select
              id="tax-country"
              disabled={!canManage}
              value={draft.country}
              onChange={(e) => {
                const c = e.target.value as TaxCountry;
                setDraft({
                  ...draft,
                  country: c,
                  authority: TAX_COUNTRY_DEFAULT_AUTHORITY[c],
                });
              }}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50"
            >
              {COUNTRIES.map((c) => (
                <option key={c} value={c}>
                  {TAX_COUNTRY_LABELS[c]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tax-env">
              Entorno
            </label>
            <select
              id="tax-env"
              disabled={!canManage}
              value={draft.environment}
              onChange={(e) => setDraft({ ...draft, environment: e.target.value as TaxEnvironment })}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50"
            >
              <option value="pruebas">Pruebas (Sandbox)</option>
              <option value="produccion">Producción</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tax-pac">
              Proveedor / PAC (opcional)
            </label>
            <input
              id="tax-pac"
              type="text"
              disabled={!canManage}
              maxLength={80}
              value={draft.pacProvider}
              onChange={(e) => setDraft({ ...draft, pacProvider: e.target.value })}
              placeholder="Ej. Facturapi, Finkok, Siigo..."
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tax-id">
              {taxIdLabel} del negocio
            </label>
            <input
              id="tax-id"
              type="text"
              disabled={!canManage}
              maxLength={40}
              value={draft.taxId}
              onChange={(e) => setDraft({ ...draft, taxId: e.target.value.toUpperCase() })}
              placeholder="Ej. XAXX010101000"
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono uppercase disabled:bg-slate-50"
            />
          </div>

          <div className="sm:col-span-1 lg:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tax-legal">
              Razón social / Nombre fiscal
            </label>
            <input
              id="tax-legal"
              type="text"
              disabled={!canManage}
              maxLength={160}
              value={draft.legalName}
              onChange={(e) => setDraft({ ...draft, legalName: e.target.value })}
              placeholder="Nombre legal registrado ante hacienda"
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tax-cp">
              Código postal fiscal
            </label>
            <input
              id="tax-cp"
              type="text"
              disabled={!canManage}
              maxLength={20}
              value={draft.postalCode}
              onChange={(e) => setDraft({ ...draft, postalCode: e.target.value })}
              placeholder="Ej. 06600"
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono disabled:bg-slate-50"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tax-regime">
              Régimen fiscal / Obligación
            </label>
            <input
              id="tax-regime"
              type="text"
              disabled={!canManage}
              maxLength={120}
              value={draft.fiscalRegime}
              onChange={(e) => setDraft({ ...draft, fiscalRegime: e.target.value })}
              placeholder="Ej. 626 - Régimen Simplificado de Confianza"
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tax-rate">
              Tasa impuesto (%)
            </label>
            <input
              id="tax-rate"
              type="number"
              disabled={!canManage}
              min="0"
              max="50"
              step="0.5"
              value={draft.defaultTaxRate}
              onChange={(e) => setDraft({ ...draft, defaultTaxRate: Number(e.target.value) || 0 })}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums disabled:bg-slate-50"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tax-series">
                Serie
              </label>
              <input
                id="tax-series"
                type="text"
                disabled={!canManage}
                maxLength={16}
                value={draft.invoiceSeries}
                onChange={(e) => setDraft({ ...draft, invoiceSeries: e.target.value.toUpperCase() })}
                className="w-full min-h-[42px] px-2.5 rounded-lg border border-slate-300 text-sm font-mono uppercase disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tax-folio">
                Folio sig.
              </label>
              <input
                id="tax-folio"
                type="number"
                disabled={!canManage}
                min="1"
                value={draft.nextFolio}
                onChange={(e) => setDraft({ ...draft, nextFolio: Number(e.target.value) || 1 })}
                className="w-full min-h-[42px] px-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums disabled:bg-slate-50"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tax-endpoint">
              URL del API / Conector fiscal (opcional)
            </label>
            <input
              id="tax-endpoint"
              type="url"
              disabled={!canManage}
              maxLength={240}
              value={draft.apiEndpoint}
              onChange={(e) => setDraft({ ...draft, apiEndpoint: e.target.value })}
              placeholder="https://api.tu-servidor-fiscal.com/v1/status"
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="tax-client">
              ID público de integración / Usuario técnico
            </label>
            <input
              id="tax-client"
              type="text"
              disabled={!canManage}
              maxLength={120}
              value={draft.clientIdPublic}
              onChange={(e) => setDraft({ ...draft, clientIdPublic: e.target.value })}
              placeholder="Sin contraseñas ni llaves privadas"
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono disabled:bg-slate-50"
            />
          </div>
        </div>

        <div className="space-y-2 border border-slate-200 rounded-lg p-3">
          <label className="flex items-center justify-between gap-3 text-sm text-slate-800 cursor-pointer">
            <span>Marcar automáticamente cada venta para facturación fiscal</span>
            <input
              type="checkbox"
              disabled={!canManage}
              checked={draft.autoIssueInvoice}
              onChange={(e) => setDraft({ ...draft, autoIssueInvoice: e.target.checked })}
              className="w-4 h-4 accent-teal-700"
            />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm text-slate-800 cursor-pointer">
            <span>Aplicar esta tasa de impuesto al Punto de Venta</span>
            <input
              type="checkbox"
              disabled={!canManage}
              checked={syncBusinessTaxRate}
              onChange={(e) => setSyncBusinessTaxRate(e.target.checked)}
              className="w-4 h-4 accent-teal-700"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <p className="text-[11px] text-slate-500">
            {draft.lastSyncAt
              ? `Última actualización: ${formatDateTime(draft.lastSyncAt)}`
              : 'Aún no se ha sincronizado con el servicio fiscal.'}
          </p>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={testing}
                onClick={() => void handleTestConnection()}
                className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
                <span>{testing ? 'Probando...' : 'Probar conexión'}</span>
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-60"
              >
                {saving ? 'Guardando...' : 'Guardar configuración fiscal'}
              </button>
            </div>
          )}
        </div>
      </form>

      {/* Tax Documents Queue */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Comprobantes fiscales ({taxDocuments.length})
              {pendingCount > 0 && (
                <span className="ml-2 text-xs font-medium text-amber-700">
                  · {pendingCount} pendientes
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Exporta el lote para timbrado masivo en tu PAC o contabilidad.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={taxDocuments.length === 0}
              onClick={handleExportFiscalJson}
              className="min-h-[36px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <FileJson className="w-3.5 h-3.5 text-teal-700" />
              <span>Exportar JSON</span>
            </button>
            <button
              type="button"
              disabled={taxDocuments.length === 0}
              onClick={handleExportFiscalCsv}
              className="min-h-[36px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
              <span>CSV Contador</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Folio</th>
                <th className="py-3 px-4">Receptor</th>
                <th className="py-3 px-4 hidden md:table-cell">Entidad</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-4">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
              {taxDocuments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    <Download className="w-6 h-6 text-slate-300 mx-auto mb-1.5" />
                    No hay comprobantes en cola. Al habilitar el servicio fiscal podrás enviar ventas a facturar desde el Punto de Venta.
                  </td>
                </tr>
              ) : (
                taxDocuments.slice(0, 50).map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900">
                      {d.series}-{d.folio}
                      <span className="block font-sans font-normal text-[11px] text-slate-500">
                        {d.dateKey}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      <p className="font-medium text-slate-900">
                        {d.customerName || 'Público en general'}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {d.customerTaxId || 'XAXX010101000'}
                      </p>
                    </td>
                    <td className="py-3 px-4 hidden md:table-cell text-xs text-slate-600">
                      {d.authority} · {d.environment === 'produccion' ? 'Prod.' : 'Pruebas'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatMoney(d.total, d.currency)}
                    </td>
                    <td className="py-3 px-4">
                      {canManage && d.status === 'pendiente_envio' ? (
                        <button
                          type="button"
                          onClick={() => void handleUpdateDocStatus(d, 'timbrada')}
                          className="min-h-[32px] px-2.5 rounded-md border border-teal-200 bg-teal-50 text-xs font-medium text-teal-800 hover:bg-teal-100"
                        >
                          Marcar timbrada
                        </button>
                      ) : (
                        <span className={`text-xs font-semibold ${getDocStatusColor(d.status)}`}>
                          {TAX_DOC_STATUS_LABELS[d.status]}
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
    </div>
  );
}
