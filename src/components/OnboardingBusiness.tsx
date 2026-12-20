import React, { useState } from 'react';
import { signOut, type User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Building2, LogOut, Store, UserCheck, Wrench } from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { makeSafeId } from '../lib/format';
import {
  DEFAULT_MEMBERSHIP_FEATURES,
  DEFAULT_TRIAL_DAYS,
  MODE_LABELS,
  ROLE_LABELS,
  type BusinessCategoryMode,
  type BusinessInvite,
} from '../types/pos';

function formatDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

function addDaysKey(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return formatDateKey(d);
}

interface OnboardingBusinessProps {
  user: User;
  pendingInvites: BusinessInvite[];
  onCompleted: (businessId: string) => void;
}

const CURRENCIES = [
  { code: 'MXN', label: 'MXN — Peso mexicano' },
  { code: 'USD', label: 'USD — Dólar estadounidense' },
  { code: 'COP', label: 'COP — Peso colombiano' },
  { code: 'PEN', label: 'PEN — Sol peruano' },
  { code: 'ARS', label: 'ARS — Peso argentino' },
  { code: 'CLP', label: 'CLP — Peso chileno' },
  { code: 'GTQ', label: 'GTQ — Quetzal guatemalteco' },
  { code: 'EUR', label: 'EUR — Euro' },
];

export function OnboardingBusiness({
  user,
  pendingInvites,
  onCompleted,
}: OnboardingBusinessProps) {
  const [name, setName] = useState('');
  const [categoryMode, setCategoryMode] = useState<BusinessCategoryMode>('mixto');
  const [currency, setCurrency] = useState('MXN');
  const [taxRate, setTaxRate] = useState('0');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleCreateBusiness(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Escribe el nombre de tu negocio.');
      return;
    }
    setSubmitting(true);
    setError('');

    const businessId = makeSafeId('biz');
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Propietario').slice(0, 100);
    const email = (user.email || '').trim().toLowerCase();
    const parsedTax = Math.max(0, Math.min(50, Number(taxRate) || 0));

    try {
      const batch = writeBatch(db);
      const bizRef = doc(db, 'businesses', businessId);
      const memberRef = doc(db, 'businesses', businessId, 'members', user.uid);
      const membershipRef = doc(db, 'businesses', businessId, 'memberships', user.uid);
      const profileRef = doc(db, 'userProfiles', user.uid);
      const profileSnap = await getDoc(profileRef);
      const startDate = formatDateKey(new Date());
      const expiresAt = addDaysKey(DEFAULT_TRIAL_DAYS);

      batch.set(bizRef, {
        name: cleanName.slice(0, 120),
        categoryMode,
        currency,
        taxRate: parsedTax,
        ticketHeader: cleanName.slice(0, 120),
        ticketFooter: '¡Gracias por su compra! Vuelva pronto.',
        address: address.trim().slice(0, 200),
        phone: phone.trim().slice(0, 40),
        logoDataUrl: '',
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(memberRef, {
        uid: user.uid,
        businessId,
        email,
        displayName,
        role: 'admin',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(membershipRef, {
        uid: user.uid,
        businessId,
        email,
        displayName,
        plan: 'pro',
        status: 'prueba',
        startDate,
        trialDays: DEFAULT_TRIAL_DAYS,
        expiresAt,
        monthlyPrice: 0,
        maxDevices: 5,
        features: { ...DEFAULT_MEMBERSHIP_FEATURES },
        notes: 'Prueba gratuita inicial de 3 días.',
        updatedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (profileSnap.exists()) {
        batch.update(profileRef, {
          displayName,
          defaultBusinessId: businessId,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(profileRef, {
          uid: user.uid,
          email,
          displayName,
          defaultBusinessId: businessId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      try {
        localStorage.setItem(`cajanube_last_biz_${user.uid}`, businessId);
      } catch {
        // ignore storage errors
      }
      onCompleted(businessId);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${businessId}`);
      } catch (wrapped) {
        setError(
          wrapped instanceof Error
            ? 'No se pudo crear el negocio. Verifica tu conexión e inténtalo de nuevo.'
            : 'Error al guardar.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAcceptInvite(invite: BusinessInvite) {
    setSubmitting(true);
    setError('');
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Usuario').slice(0, 100);
    const email = (user.email || '').trim().toLowerCase();

    try {
      const batch = writeBatch(db);
      const memberRef = doc(db, 'businesses', invite.businessId, 'members', user.uid);
      const membershipRef = doc(db, 'businesses', invite.businessId, 'memberships', user.uid);
      const inviteRef = doc(db, 'businessInvites', invite.id);
      const profileRef = doc(db, 'userProfiles', user.uid);
      const profileSnap = await getDoc(profileRef);
      const startDate = formatDateKey(new Date());
      const expiresAt = addDaysKey(DEFAULT_TRIAL_DAYS);

      batch.set(memberRef, {
        uid: user.uid,
        businessId: invite.businessId,
        email,
        displayName,
        role: invite.role,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(membershipRef, {
        uid: user.uid,
        businessId: invite.businessId,
        email,
        displayName,
        plan: 'estandar',
        status: 'prueba',
        startDate,
        trialDays: DEFAULT_TRIAL_DAYS,
        expiresAt,
        monthlyPrice: 0,
        maxDevices: 2,
        features: { ...DEFAULT_MEMBERSHIP_FEATURES },
        notes: 'Prueba gratuita inicial de 3 días.',
        updatedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.update(inviteRef, {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });

      if (profileSnap.exists()) {
        batch.update(profileRef, {
          displayName,
          defaultBusinessId: invite.businessId,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(profileRef, {
          uid: user.uid,
          email,
          displayName,
          defaultBusinessId: invite.businessId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      try {
        localStorage.setItem(`cajanube_last_biz_${user.uid}`, invite.businessId);
      } catch {
        // ignore storage errors
      }
      onCompleted(invite.businessId);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businessInvites/${invite.id}`);
      } catch {
        setError('No se pudo aceptar la invitación. Intenta de nuevo.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Configura tu espacio de trabajo
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Crea tu negocio o únete al equipo si recibiste una invitación.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 bg-white rounded-lg"
          >
            <LogOut className="w-3.5 h-3.5" />
            Salir
          </button>
        </div>

        {pendingInvites.length > 0 && (
          <section className="bg-white border border-teal-200 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-teal-700" />
              Invitaciones pendientes para {user.email}
            </h2>
            <div className="mt-3 divide-y divide-slate-100">
              {pendingInvites.map((inv) => (
                <div key={inv.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{inv.businessName}</p>
                    <p className="text-xs text-slate-500">Rol asignado: {ROLE_LABELS[inv.role]}</p>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleAcceptInvite(inv)}
                    className="min-h-[40px] px-4 py-2 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 transition-colors disabled:opacity-60"
                  >
                    Unirme al equipo
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        <form onSubmit={handleCreateBusiness} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Building2 className="w-4 h-4 text-teal-700" />
            <span>Crear nuevo negocio</span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="biz-name">
              Nombre comercial del negocio
            </label>
            <input
              id="biz-name"
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Abarrotes y Ferretería El Sol"
              className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-2">
              Giro principal del negocio
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(['abarrotes', 'ferreteria', 'mixto', 'otros'] as BusinessCategoryMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setCategoryMode(m)}
                  className={`min-h-[48px] px-4 py-3 rounded-lg border text-left flex items-center gap-3 transition-colors ${
                    categoryMode === m
                      ? 'border-teal-700 bg-teal-50 text-teal-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {m === 'ferreteria' ? (
                    <Wrench className="w-4 h-4 shrink-0" />
                  ) : (
                    <Store className="w-4 h-4 shrink-0" />
                  )}
                  <span className="text-sm font-medium">{MODE_LABELS[m]}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="biz-currency">
                Moneda
              </label>
              <select
                id="biz-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="biz-tax">
                IVA / Impuesto incluido o extra (%)
              </label>
              <input
                id="biz-tax"
                type="number"
                min="0"
                max="50"
                step="0.5"
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="biz-phone">
                Teléfono para ticket (opcional)
              </label>
              <input
                id="biz-phone"
                type="tel"
                maxLength={40}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Ej. 55 1234 5678"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="biz-address">
                Dirección para ticket (opcional)
              </label>
              <input
                id="biz-address"
                type="text"
                maxLength={200}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Calle y número, colonia"
                className="w-full min-h-[44px] px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2.5 text-xs text-red-800">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 transition-colors disabled:opacity-60"
          >
            {submitting ? 'Creando negocio...' : 'Crear mi negocio y empezar a vender'}
          </button>
        </form>
      </div>
    </div>
  );
}
