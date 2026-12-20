import React, { useEffect, useRef, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { CheckCircle2, ImagePlus, Store, Trash2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { compressLogoFile } from '../lib/logo';
import { MODE_LABELS, type Business, type BusinessCategoryMode } from '../types/pos';

interface BusinessLocalSettingsCardProps {
  business: Business;
  canEdit: boolean;
  title?: string;
  subtitle?: string;
}

export function BusinessLocalSettingsCard({
  business,
  canEdit,
  title = 'Ajustes del local y logo',
  subtitle = 'El logo y los datos se reflejan en el menú, tickets térmicos y reportes.',
}: BusinessLocalSettingsCardProps) {
  const [name, setName] = useState(business.name);
  const [categoryMode, setCategoryMode] = useState<BusinessCategoryMode>(business.categoryMode);
  const [currency, setCurrency] = useState(business.currency);
  const [taxRate, setTaxRate] = useState(String(business.taxRate));
  const [ticketHeader, setTicketHeader] = useState(business.ticketHeader);
  const [ticketFooter, setTicketFooter] = useState(business.ticketFooter);
  const [phone, setPhone] = useState(business.phone);
  const [address, setAddress] = useState(business.address);
  const [logoDataUrl, setLogoDataUrl] = useState(business.logoDataUrl || '');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(business.name);
    setCategoryMode(business.categoryMode);
    setCurrency(business.currency);
    setTaxRate(String(business.taxRate));
    setTicketHeader(business.ticketHeader);
    setTicketFooter(business.ticketFooter);
    setPhone(business.phone);
    setAddress(business.address);
    setLogoDataUrl(business.logoDataUrl || '');
  }, [business]);

  async function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    setUploadingLogo(true);
    try {
      const compressed = await compressLogoFile(file, 220);
      setLogoDataUrl(compressed);
      setNotice('Logo cargado. Pulsa “Guardar ajustes del local” para aplicarlo.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el logo.');
    } finally {
      setUploadingLogo(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setNotice('');
    setError('');
    try {
      await updateDoc(doc(db, 'businesses', business.id), {
        name: name.trim().slice(0, 120) || business.name,
        categoryMode,
        currency: currency.trim().slice(0, 10) || 'MXN',
        taxRate: Math.max(0, Math.min(50, Number(taxRate) || 0)),
        ticketHeader: ticketHeader.trim().slice(0, 200),
        ticketFooter: ticketFooter.trim().slice(0, 200),
        phone: phone.trim().slice(0, 40),
        address: address.trim().slice(0, 200),
        logoDataUrl: logoDataUrl || '',
        updatedAt: serverTimestamp(),
      });
      setNotice('Ajustes del local y logo guardados y sincronizados.');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `businesses/${business.id}`);
      } catch {
        setError('No se pudieron guardar los ajustes del local.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSave}
      className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
    >
      <div>
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Store className="w-4 h-4 text-teal-700" />
          <span>{title}</span>
        </div>
        <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
      </div>

      {!canEdit && (
        <div className="rounded-lg bg-slate-100 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">
          Solo el <strong>Administrador</strong> puede editar los datos del local y el logo después del registro inicial.
        </div>
      )}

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

      {/* Logo del local */}
      <div className="flex flex-wrap items-center gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
        <div className="w-20 h-20 rounded-xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
          {logoDataUrl ? (
            <img
              src={logoDataUrl}
              alt="Logo del local"
              className="w-full h-full object-contain p-1"
            />
          ) : (
            <Store className="w-8 h-8 text-slate-300" />
          )}
        </div>

        <div className="flex-1 min-w-[200px] space-y-2">
          <p className="text-sm font-semibold text-slate-900">Logo del negocio</p>
          <p className="text-xs text-slate-500">
            Formato PNG, JPG o WebP. Se optimiza automáticamente para PC, Android y tickets térmicos.
          </p>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void handleLogoChange(e)}
                className="hidden"
                aria-label="Subir logo del negocio"
              />
              <button
                type="button"
                disabled={uploadingLogo}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[38px] px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>{uploadingLogo ? 'Optimizando...' : logoDataUrl ? 'Cambiar logo' : 'Agregar logo'}</span>
              </button>
              {logoDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setLogoDataUrl('');
                    setNotice('Logo quitado. Pulsa “Guardar ajustes del local” para confirmar.');
                  }}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Quitar</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor={`biz-name-${title}`}>
            Nombre del local
          </label>
          <input
            id={`biz-name-${title}`}
            type="text"
            required
            disabled={!canEdit}
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor={`biz-mode-${title}`}>
            Giro principal
          </label>
          <select
            id={`biz-mode-${title}`}
            disabled={!canEdit}
            value={categoryMode}
            onChange={(e) => setCategoryMode(e.target.value as BusinessCategoryMode)}
            className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50"
          >
            {(Object.keys(MODE_LABELS) as BusinessCategoryMode[]).map((m) => (
              <option key={m} value={m}>
                {MODE_LABELS[m]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor={`biz-curr-${title}`}>
            Moneda (ISO)
          </label>
          <select
            id={`biz-curr-${title}`}
            disabled={!canEdit}
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm disabled:bg-slate-50"
          >
            {['MXN', 'USD', 'COP', 'PEN', 'ARS', 'CLP', 'GTQ', 'EUR'].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor={`biz-tax-${title}`}>
            Impuesto / IVA (%)
          </label>
          <input
            id={`biz-tax-${title}`}
            type="number"
            min="0"
            max="50"
            step="0.5"
            disabled={!canEdit}
            value={taxRate}
            onChange={(e) => setTaxRate(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums disabled:bg-slate-50"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor={`biz-phone-${title}`}>
            Teléfono del local
          </label>
          <input
            id={`biz-phone-${title}`}
            type="text"
            maxLength={40}
            disabled={!canEdit}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor={`biz-addr-${title}`}>
            Dirección del local
          </label>
          <input
            id={`biz-addr-${title}`}
            type="text"
            maxLength={200}
            disabled={!canEdit}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor={`biz-head-${title}`}>
            Encabezado del ticket
          </label>
          <input
            id={`biz-head-${title}`}
            type="text"
            maxLength={200}
            disabled={!canEdit}
            value={ticketHeader}
            onChange={(e) => setTicketHeader(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor={`biz-foot-${title}`}>
            Pie de página del ticket
          </label>
          <input
            id={`biz-foot-${title}`}
            type="text"
            maxLength={200}
            disabled={!canEdit}
            value={ticketFooter}
            onChange={(e) => setTicketFooter(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50"
          />
        </div>
      </div>

      {canEdit && (
        <button
          type="submit"
          disabled={saving}
          className="min-h-[44px] px-5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60"
        >
          {saving ? 'Guardando...' : 'Guardar ajustes del local'}
        </button>
      )}
    </form>
  );
}
