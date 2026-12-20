import React, { useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  MonitorSmartphone,
  Pencil,
  Power,
  Shield,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { formatMoney, hasRolePermission, isSuperAdmin, toDate } from '../lib/format';
import {
  DEFAULT_MEMBERSHIP_FEATURES,
  DEFAULT_TRIAL_DAYS,
  MEMBERSHIP_PLAN_LABELS,
  MEMBERSHIP_PLAN_PRICES,
  MEMBERSHIP_STATUS_LABELS,
  ROLE_LABELS,
  type Business,
  type BusinessMember,
  type MembershipFeatures,
  type MembershipPlan,
  type MembershipStatus,
  type SystemAdminRecord,
  type UserMembership,
} from '../types/pos';
import { BusinessLocalSettingsCard } from './BusinessLocalSettingsCard';

interface MembershipViewProps {
  business: Business;
  currentMember: BusinessMember;
  members: BusinessMember[];
  memberships: UserMembership[];
  systemAdmins?: SystemAdminRecord[];
  currentUserEmail?: string;
}

const PLAN_LIST: MembershipPlan[] = ['basico', 'estandar', 'pro', 'empresarial', 'personalizado'];
const STATUS_LIST: MembershipStatus[] = ['prueba', 'activa', 'por_vencer', 'vencida', 'suspendida'];

const FEATURE_LABELS: Array<{ key: keyof MembershipFeatures; label: string }> = [
  { key: 'scanner', label: 'Escáner y lector USB/Serial' },
  { key: 'thermalPrint', label: 'Impresión térmica y drivers' },
  { key: 'exports', label: 'Reportes Excel y PDF' },
  { key: 'offline', label: 'Modo offline sincronizado' },
  { key: 'multiUser', label: 'Acceso multiusuario' },
];

function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function addDaysToDate(base: Date, days: number): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

function formatReadableDate(date: Date | null): string {
  if (!date) return 'Sin registro';
  return date.toLocaleDateString('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getDaysElapsed(start: Date | null): number {
  if (!start) return 0;
  const now = new Date();
  const a = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.max(0, Math.floor((b - a) / (1000 * 60 * 60 * 24)));
}

function getDaysRemaining(expiresAt: string): number | null {
  if (!expiresAt) return null;
  const [y, m, d] = expiresAt.split('-').map(Number);
  if (!y || !m || !d) return null;
  const target = new Date(y, m - 1, d).getTime();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

function getStatusColor(status: MembershipStatus): string {
  switch (status) {
    case 'activa':
      return 'text-green-700';
    case 'prueba':
      return 'text-teal-700';
    case 'por_vencer':
      return 'text-amber-700';
    case 'vencida':
    case 'suspendida':
      return 'text-red-700';
  }
}

function resolveEffectiveStatus(status: MembershipStatus, daysLeft: number | null): MembershipStatus {
  if (status === 'suspendida') return 'suspendida';
  if (daysLeft !== null && daysLeft < 0) return 'vencida';
  if (daysLeft !== null && daysLeft <= 1 && status === 'activa') return 'por_vencer';
  return status;
}

function formatDayCounter(daysLeft: number | null): string {
  if (daysLeft === null) return 'Sin vencimiento';
  if (daysLeft > 1) return `${daysLeft} días restantes`;
  if (daysLeft === 1) return '1 día restante';
  if (daysLeft === 0) return 'Vence hoy';
  const ago = Math.abs(daysLeft);
  return ago === 1 ? 'Venció hace 1 día' : `Venció hace ${ago} días`;
}

function buildDefaultMembership(member: BusinessMember, businessId: string): UserMembership {
  const regDate = toDate(member.createdAt) || new Date();
  const startDate = toDateKey(regDate);
  const expiresAt = addDaysToDate(regDate, DEFAULT_TRIAL_DAYS);
  const daysLeft = getDaysRemaining(expiresAt);
  return {
    uid: member.uid,
    businessId,
    email: member.email,
    displayName: member.displayName,
    plan: member.role === 'admin' ? 'pro' : 'estandar',
    status: daysLeft !== null && daysLeft < 0 ? 'vencida' : 'prueba',
    startDate,
    trialDays: DEFAULT_TRIAL_DAYS,
    expiresAt,
    monthlyPrice: 0,
    maxDevices: member.role === 'admin' ? 5 : 2,
    features: { ...DEFAULT_MEMBERSHIP_FEATURES },
    notes: `Prueba gratuita de ${DEFAULT_TRIAL_DAYS} días desde el registro.`,
    updatedBy: member.uid,
  };
}

export function MembershipView({
  business,
  currentMember,
  members,
  memberships,
  systemAdmins = [],
  currentUserEmail = '',
}: MembershipViewProps) {
  const isPrimarySuperAdmin = isSuperAdmin(currentUserEmail);
  const isCurrentUserSystemAdmin =
    isPrimarySuperAdmin || systemAdmins.some((a) => a.uid === currentMember.uid);
  const isAdmin = isCurrentUserSystemAdmin || hasRolePermission(currentMember.role, 'team');

  const systemAdminUidSet = useMemo(() => {
    const set = new Set<string>();
    systemAdmins.forEach((a) => set.add(a.uid));
    return set;
  }, [systemAdmins]);

  const membershipMap = useMemo(() => {
    const map = new Map<string, UserMembership>();
    memberships.forEach((m) => map.set(m.uid, m));
    return map;
  }, [memberships]);

  const myMembership =
    membershipMap.get(currentMember.uid) || buildDefaultMembership(currentMember, business.id);
  const myRegDate = toDate(currentMember.createdAt);
  const myDaysElapsed = getDaysElapsed(myRegDate);
  const myDaysLeft = getDaysRemaining(myMembership.expiresAt);
  const myEffectiveStatus = resolveEffectiveStatus(myMembership.status, myDaysLeft);

  const [editingTarget, setEditingTarget] = useState<BusinessMember | null>(null);
  const [plan, setPlan] = useState<MembershipPlan>('pro');
  const [status, setStatus] = useState<MembershipStatus>('prueba');
  const [trialDays, setTrialDays] = useState(String(DEFAULT_TRIAL_DAYS));
  const [expiresAt, setExpiresAt] = useState('');
  const [monthlyPrice, setMonthlyPrice] = useState('0');
  const [maxDevices, setMaxDevices] = useState('2');
  const [features, setFeatures] = useState<MembershipFeatures>({ ...DEFAULT_MEMBERSHIP_FEATURES });
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [deletingTarget, setDeletingTarget] = useState<BusinessMember | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const openEditor = (target: BusinessMember) => {
    const effective = membershipMap.get(target.uid) || buildDefaultMembership(target, business.id);
    setEditingTarget(target);
    setPlan(effective.plan);
    setStatus(effective.status);
    setTrialDays(String(effective.trialDays ?? DEFAULT_TRIAL_DAYS));
    setExpiresAt(effective.expiresAt || addDaysToDate(new Date(), DEFAULT_TRIAL_DAYS));
    setMonthlyPrice(String(effective.monthlyPrice ?? 0));
    setMaxDevices(String(effective.maxDevices ?? 2));
    setFeatures({ ...effective.features });
    setNotes(effective.notes ?? '');
    setError('');
  };

  const handlePlanChange = (nextPlan: MembershipPlan) => {
    setPlan(nextPlan);
    if (status !== 'prueba' && nextPlan !== 'personalizado') {
      setMonthlyPrice(String(MEMBERSHIP_PLAN_PRICES[nextPlan]));
    }
    if (nextPlan === 'basico') {
      setMaxDevices('1');
      setFeatures({
        scanner: true,
        thermalPrint: true,
        exports: false,
        offline: true,
        multiUser: false,
      });
    } else if (nextPlan === 'estandar') {
      setMaxDevices('2');
      setFeatures({
        scanner: true,
        thermalPrint: true,
        exports: true,
        offline: true,
        multiUser: false,
      });
    } else if (nextPlan === 'pro') {
      setMaxDevices('5');
      setFeatures({ ...DEFAULT_MEMBERSHIP_FEATURES });
    } else if (nextPlan === 'empresarial') {
      setMaxDevices('20');
      setFeatures({ ...DEFAULT_MEMBERSHIP_FEATURES });
    }
  };

  const applyDaysFromToday = (days: number, markAsTrial: boolean) => {
    const clean = Math.max(0, Math.min(3650, Math.round(days)));
    setTrialDays(String(clean));
    setExpiresAt(addDaysToDate(new Date(), clean));
    if (markAsTrial) {
      setStatus('prueba');
      setMonthlyPrice('0');
    } else if (status === 'vencida' || status === 'por_vencer') {
      setStatus('activa');
    }
  };

  async function handleSaveMembership(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin || !editingTarget) return;

    setSaving(true);
    setError('');
    setNotice('');

    const existing = membershipMap.get(editingTarget.uid);
    const ref = doc(db, 'businesses', business.id, 'memberships', editingTarget.uid);
    const cleanPrice = Math.max(0, Math.min(1000000, Number(monthlyPrice) || 0));
    const cleanDevices = Math.max(1, Math.min(500, Math.round(Number(maxDevices) || 1)));
    const cleanTrialDays = Math.max(0, Math.min(3650, Math.round(Number(trialDays) || 0)));
    const regDate = toDate(editingTarget.createdAt) || new Date();
    const startDate = existing?.startDate || toDateKey(regDate);

    try {
      await setDoc(
        ref,
        {
          uid: editingTarget.uid,
          businessId: business.id,
          email: existing?.email ?? editingTarget.email.toLowerCase(),
          displayName: editingTarget.displayName.slice(0, 100),
          plan,
          status,
          startDate,
          trialDays: cleanTrialDays,
          expiresAt: expiresAt.trim().slice(0, 20),
          monthlyPrice: cleanPrice,
          maxDevices: cleanDevices,
          features: {
            scanner: Boolean(features.scanner),
            thermalPrint: Boolean(features.thermalPrint),
            exports: Boolean(features.exports),
            offline: Boolean(features.offline),
            multiUser: Boolean(features.multiUser),
          },
          notes: notes.trim().slice(0, 240),
          updatedBy: currentMember.uid,
          createdAt: existing?.createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: false }
      );
      setNotice(
        `Membresía de ${editingTarget.displayName} actualizada (${MEMBERSHIP_PLAN_LABELS[plan]} · ${MEMBERSHIP_STATUS_LABELS[status]}).`
      );
      setEditingTarget(null);
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          OperationType.WRITE,
          `businesses/${business.id}/memberships/${editingTarget.uid}`
        );
      } catch {
        setError('No se pudo guardar la membresía. Verifica tus permisos de administrador.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(target: BusinessMember) {
    if (!isAdmin) return;
    if (isSuperAdmin(target.email) || target.uid === business.ownerId || target.uid === currentMember.uid) {
      return;
    }
    setBusyUid(target.uid);
    setError('');
    setNotice('');
    try {
      const nextActive = !target.active;
      await updateDoc(doc(db, 'businesses', business.id, 'members', target.uid), {
        active: nextActive,
        updatedAt: serverTimestamp(),
      });
      setNotice(
        `Usuario ${target.displayName} ${nextActive ? 'activado' : 'desactivado'} correctamente.`
      );
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          OperationType.UPDATE,
          `businesses/${business.id}/members/${target.uid}`
        );
      } catch {
        setError('No se pudo actualizar el estado del usuario. Verifica tus permisos.');
      }
    } finally {
      setBusyUid(null);
    }
  }

  async function handleToggleSystemAdmin(target: BusinessMember) {
    if (!isPrimarySuperAdmin || isSuperAdmin(target.email)) return;
    const isCurrentlySysAdmin = systemAdminUidSet.has(target.uid);
    setBusyUid(target.uid);
    setError('');
    setNotice('');

    try {
      if (isCurrentlySysAdmin) {
        await deleteDoc(doc(db, 'admins', target.uid));
        setNotice(`${target.displayName} ya no es Administrador del sistema.`);
      } else {
        const batch = writeBatch(db);
        batch.set(doc(db, 'admins', target.uid), {
          uid: target.uid,
          email: target.email.toLowerCase(),
          displayName: target.displayName.slice(0, 100),
          grantedBy: currentMember.uid,
          createdAt: serverTimestamp(),
        });
        if (target.role !== 'admin' || !target.active) {
          batch.update(doc(db, 'businesses', business.id, 'members', target.uid), {
            role: 'admin',
            active: true,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        setNotice(`${target.displayName} ahora es Administrador del sistema.`);
      }
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          isCurrentlySysAdmin ? OperationType.DELETE : OperationType.WRITE,
          `admins/${target.uid}`
        );
      } catch {
        setError('Solo el Super Admin puede cambiar los administradores del sistema.');
      }
    } finally {
      setBusyUid(null);
    }
  }

  async function handleConfirmDeleteUser() {
    if (!isAdmin || !deletingTarget) return;
    if (
      deletingTarget.uid === business.ownerId ||
      deletingTarget.uid === currentMember.uid ||
      isSuperAdmin(deletingTarget.email)
    ) {
      return;
    }

    setDeleting(true);
    setError('');
    setNotice('');

    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'businesses', business.id, 'members', deletingTarget.uid));
      if (membershipMap.has(deletingTarget.uid)) {
        batch.delete(doc(db, 'businesses', business.id, 'memberships', deletingTarget.uid));
      }
      await batch.commit();
      setNotice(
        `Usuario ${deletingTarget.displayName} eliminado. Todos los productos, ventas y registros del local se conservan intactos.`
      );
      setDeletingTarget(null);
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          OperationType.DELETE,
          `businesses/${business.id}/members/${deletingTarget.uid}`
        );
      } catch {
        setError('No se pudo eliminar el usuario. Verifica tus permisos de administrador.');
      }
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl mx-auto w-full pb-24 lg:pb-8">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Membresía y ajustes del local</h1>
        <p className="text-sm text-slate-600">
          3 días gratis iniciales para cada cuenta, control de vigencia, eliminación de usuarios y personalización del logo del local.
        </p>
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

      {error && !editingTarget && !deletingTarget && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Current User Membership Summary */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 sm:p-6 flex flex-wrap items-start justify-between gap-4 border-b border-slate-200">
          <div>
            <p className="text-xs text-slate-500">
              Mi cuenta · {currentMember.displayName} ·{' '}
              {isPrimarySuperAdmin
                ? 'Super Admin'
                : isCurrentUserSystemAdmin
                ? 'Admin del sistema'
                : ROLE_LABELS[currentMember.role]}
            </p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900">
              Plan {MEMBERSHIP_PLAN_LABELS[myMembership.plan]}
            </h2>
            <p className={`mt-1 text-sm font-semibold ${getStatusColor(myEffectiveStatus)}`}>
              {MEMBERSHIP_STATUS_LABELS[myEffectiveStatus]}
              <span className="font-normal text-slate-600">
                {' '}
                · {formatDayCounter(myDaysLeft)}
                {myMembership.expiresAt ? ` (vence ${myMembership.expiresAt})` : ''}
              </span>
            </p>
            <p className="mt-1.5 text-xs text-slate-500 inline-flex items-center gap-1.5 tabular-nums">
              <Clock className="w-3.5 h-3.5" />
              Registrado el {formatReadableDate(myRegDate)} · {myDaysElapsed}{' '}
              {myDaysElapsed === 1 ? 'día' : 'días'} en la app
            </p>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-xs text-slate-500">Tarifa mensual</p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {myMembership.monthlyPrice > 0
                ? formatMoney(myMembership.monthlyPrice, business.currency)
                : myEffectiveStatus === 'prueba'
                ? `${myMembership.trialDays ?? DEFAULT_TRIAL_DAYS} días gratis`
                : 'Gratis'}
            </p>
            <p className="text-xs text-slate-500 tabular-nums mt-0.5 inline-flex items-center gap-1">
              <MonitorSmartphone className="w-3.5 h-3.5" />
              Hasta {myMembership.maxDevices} dispositivos
            </p>
          </div>
        </div>

        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 bg-slate-50/50">
          {FEATURE_LABELS.map(({ key, label }) => {
            const enabled = myMembership.features[key];
            return (
              <div key={key} className="flex items-center gap-2 text-xs">
                {enabled ? (
                  <Check className="w-4 h-4 text-teal-700 shrink-0" />
                ) : (
                  <X className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                <span className={enabled ? 'text-slate-800 font-medium' : 'text-slate-400 line-through'}>
                  {label}
                </span>
              </div>
            );
          })}
        </div>
        {myMembership.notes && (
          <div className="px-5 py-3 border-t border-slate-100 text-xs text-slate-600">
            Nota: {myMembership.notes}
          </div>
        )}
      </section>

      {/* Independent Per-User Membership Management */}
      {isAdmin ? (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-teal-700" />
                Usuarios, registro y conteo de membresía
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Activa o desactiva accesos, edita días de vigencia, elige administradores del sistema o elimina usuarios sin perder tus registros.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Usuario</th>
                  <th className="py-3 px-4 hidden md:table-cell">Fecha registro</th>
                  <th className="py-3 px-4">Plan y estado</th>
                  <th className="py-3 px-4">Conteo de días</th>
                  <th className="py-3 px-4 text-right hidden sm:table-cell">Tarifa</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {members.map((m) => {
                  const hasDoc = membershipMap.has(m.uid);
                  const mem = membershipMap.get(m.uid) || buildDefaultMembership(m, business.id);
                  const regDate = toDate(m.createdAt);
                  const elapsed = getDaysElapsed(regDate);
                  const daysLeft = getDaysRemaining(mem.expiresAt);
                  const effStatus = resolveEffectiveStatus(mem.status, daysLeft);
                  const isTargetSuper = isSuperAdmin(m.email);
                  const isTargetSysAdmin = isTargetSuper || systemAdminUidSet.has(m.uid);
                  const canToggleActive =
                    !isTargetSuper && m.uid !== business.ownerId && m.uid !== currentMember.uid;
                  const canDelete =
                    !isTargetSuper && m.uid !== business.ownerId && m.uid !== currentMember.uid;
                  const isBusy = busyUid === m.uid;

                  return (
                    <tr key={m.uid} className={`hover:bg-slate-50/70 ${!m.active ? 'bg-slate-50/60' : ''}`}>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">
                          {m.displayName}
                          {isTargetSuper && (
                            <span className="ml-1.5 text-[11px] font-semibold text-teal-700">· Super Admin</span>
                          )}
                          {!isTargetSuper && isTargetSysAdmin && (
                            <span className="ml-1.5 text-[11px] font-semibold text-teal-700">· Admin del sistema</span>
                          )}
                          {!isTargetSuper && m.uid === business.ownerId && (
                            <span className="ml-1.5 text-[11px] font-normal text-slate-600">· Propietario</span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500">
                          {m.email} · {ROLE_LABELS[m.role]} ·{' '}
                          <span className={m.active ? 'text-green-700 font-medium' : 'text-red-700 font-medium'}>
                            {m.active ? 'Activo' : 'Inactivo'}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-400 md:hidden mt-0.5 tabular-nums">
                          Registro: {formatReadableDate(regDate)} ({elapsed} d)
                        </p>
                      </td>
                      <td className="py-3 px-4 hidden md:table-cell text-xs text-slate-700 whitespace-nowrap tabular-nums">
                        <p>{formatReadableDate(regDate)}</p>
                        <p className="text-[11px] text-slate-500">
                          {elapsed} {elapsed === 1 ? 'día' : 'días'} en la app
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-800">
                          {MEMBERSHIP_PLAN_LABELS[mem.plan]}
                        </p>
                        <p className={`text-xs font-semibold ${getStatusColor(effStatus)}`}>
                          {MEMBERSHIP_STATUS_LABELS[effStatus]}
                          {!hasDoc && ' (3 días gratis)'}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs tabular-nums">
                        <p
                          className={`font-semibold ${
                            daysLeft !== null && daysLeft < 0
                              ? 'text-red-700'
                              : daysLeft !== null && daysLeft <= 1
                              ? 'text-amber-700'
                              : 'text-slate-800'
                          }`}
                        >
                          {formatDayCounter(daysLeft)}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500">
                          {mem.expiresAt ? `Vence ${mem.expiresAt}` : 'Ilimitada'}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right hidden sm:table-cell font-mono tabular-nums text-slate-900">
                        {mem.monthlyPrice > 0 ? formatMoney(mem.monthlyPrice, business.currency) : 'Gratis'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditor(m)}
                            className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </button>
                          {canToggleActive && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleActive(m)}
                              className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 disabled:opacity-50 ${
                                m.active
                                  ? 'border-amber-200 bg-white text-amber-800 hover:bg-amber-50'
                                  : 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100'
                              }`}
                              title={m.active ? `Desactivar a ${m.displayName}` : `Activar a ${m.displayName}`}
                            >
                              <Power className="w-3.5 h-3.5" />
                              <span className="hidden xl:inline">
                                {m.active ? 'Desactivar' : 'Activar'}
                              </span>
                            </button>
                          )}
                          {isPrimarySuperAdmin && !isTargetSuper && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleSystemAdmin(m)}
                              className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 disabled:opacity-50 ${
                                systemAdminUidSet.has(m.uid)
                                  ? 'border-teal-700 bg-teal-700 text-white hover:bg-teal-800'
                                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                              title={
                                systemAdminUidSet.has(m.uid)
                                  ? `Quitar Admin del sistema a ${m.displayName}`
                                  : `Hacer a ${m.displayName} Admin del sistema`
                              }
                            >
                              <Shield className="w-3.5 h-3.5" />
                              <span className="hidden xl:inline">
                                {systemAdminUidSet.has(m.uid) ? 'Quitar Admin' : 'Hacer Admin'}
                              </span>
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeletingTarget(m);
                                setError('');
                              }}
                              className="min-h-[36px] px-2.5 rounded-lg border border-red-200 bg-white text-xs font-medium text-red-700 hover:bg-red-50 inline-flex items-center gap-1"
                              title={`Eliminar a ${m.displayName}`}
                              aria-label={`Eliminar a ${m.displayName}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <div className="rounded-xl bg-slate-100 border border-slate-200 px-4 py-3 text-xs text-slate-600 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0" />
          <span>
            Tu membresía inicia con {DEFAULT_TRIAL_DAYS} días gratis y se administra de forma independiente. Si necesitas más días o cambiar de plan, solicita el ajuste al Administrador.
          </span>
        </div>
      )}

      {/* Plans Reference */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">Planes disponibles</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {(['basico', 'estandar', 'pro', 'empresarial'] as MembershipPlan[]).map((p) => {
            const isCurrent = myMembership.plan === p;
            return (
              <div
                key={p}
                className={`bg-white border rounded-xl p-4 flex flex-col justify-between ${
                  isCurrent ? 'border-teal-700' : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      {MEMBERSHIP_PLAN_LABELS[p]}
                    </h3>
                    {isCurrent && (
                      <span className="text-[11px] font-semibold text-teal-700">Tu plan</span>
                    )}
                  </div>
                  <p className="mt-2 text-xl font-bold font-mono tabular-nums text-slate-900">
                    {MEMBERSHIP_PLAN_PRICES[p] > 0
                      ? formatMoney(MEMBERSHIP_PLAN_PRICES[p], business.currency)
                      : 'Gratis'}
                    <span className="text-xs font-sans font-normal text-slate-500"> / mes</span>
                  </p>
                  <ul className="mt-3 space-y-1.5 text-xs text-slate-600">
                    <li>Incluye 3 días gratis de prueba</li>
                    <li>
                      {p === 'basico'
                        ? '1 dispositivo · POS e inventario'
                        : p === 'estandar'
                        ? '2 dispositivos · Excel y PDF'
                        : p === 'pro'
                        ? '5 dispositivos · Multiusuario completo'
                        : '20 dispositivos · Multi-caja avanzado'}
                    </li>
                    <li>Escáner, tickets térmicos y respaldo</li>
                  </ul>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Ajustes del local y logo right inside Membresía */}
      <BusinessLocalSettingsCard
        business={business}
        canEdit={isCurrentUserSystemAdmin || hasRolePermission(currentMember.role, 'settings')}
        title="Ajustes del local y logo"
        subtitle="Agrega el logo de tu negocio y actualiza los datos que se muestran en la app y en tus tickets térmicos."
      />

      {/* Edit Membership Modal */}
      {editingTarget && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4">
          <form
            onSubmit={handleSaveMembership}
            className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 flex flex-col max-h-[92vh]"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Configurar membresía</h2>
                <p className="text-xs text-slate-500">
                  {editingTarget.displayName} · {editingTarget.email}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                  Registrado: {formatReadableDate(toDate(editingTarget.createdAt))} (
                  {getDaysElapsed(toDate(editingTarget.createdAt))} días en la app)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="mem-plan">
                    Plan asignado
                  </label>
                  <select
                    id="mem-plan"
                    value={plan}
                    onChange={(e) => handlePlanChange(e.target.value as MembershipPlan)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    {PLAN_LIST.map((p) => (
                      <option key={p} value={p}>
                        {MEMBERSHIP_PLAN_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="mem-status">
                    Estado
                  </label>
                  <select
                    id="mem-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as MembershipStatus)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    {STATUS_LIST.map((s) => (
                      <option key={s} value={s}>
                        {MEMBERSHIP_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="mem-trial">
                    Días asignados
                  </label>
                  <input
                    id="mem-trial"
                    type="number"
                    min="0"
                    max="3650"
                    value={trialDays}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTrialDays(val);
                      const num = Number(val);
                      if (!Number.isNaN(num) && num >= 0 && num <= 3650) {
                        setExpiresAt(addDaysToDate(new Date(), Math.round(num)));
                      }
                    }}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="mem-exp">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" /> Vence
                    </span>
                  </label>
                  <input
                    id="mem-exp"
                    type="date"
                    value={expiresAt}
                    onChange={(e) => {
                      const nextExp = e.target.value;
                      setExpiresAt(nextExp);
                      const left = getDaysRemaining(nextExp);
                      if (left !== null && left >= 0) setTrialDays(String(left));
                    }}
                    className="w-full min-h-[42px] px-2.5 rounded-lg border border-slate-300 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="mem-price">
                    Tarifa ({business.currency})
                  </label>
                  <input
                    id="mem-price"
                    type="number"
                    min="0"
                    step="1"
                    value={monthlyPrice}
                    onChange={(e) => setMonthlyPrice(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="mem-dev">
                    Dispositivos
                  </label>
                  <input
                    id="mem-dev"
                    type="number"
                    min="1"
                    max="500"
                    value={maxDevices}
                    onChange={(e) => setMaxDevices(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => applyDaysFromToday(3, true)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100"
                >
                  3 días gratis
                </button>
                <button
                  type="button"
                  onClick={() => applyDaysFromToday(7, false)}
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                >
                  7 días
                </button>
                <button
                  type="button"
                  onClick={() => applyDaysFromToday(15, false)}
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                >
                  15 días
                </button>
                <button
                  type="button"
                  onClick={() => applyDaysFromToday(30, false)}
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                >
                  +30 días
                </button>
                <button
                  type="button"
                  onClick={() => applyDaysFromToday(90, false)}
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                >
                  +3 meses
                </button>
                <button
                  type="button"
                  onClick={() => applyDaysFromToday(365, false)}
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                >
                  +1 año
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExpiresAt('');
                    setTrialDays('0');
                    setStatus('activa');
                  }}
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                >
                  Sin vencimiento
                </button>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 mb-2">
                  Módulos habilitados para este usuario
                </span>
                <div className="space-y-2 border border-slate-200 rounded-lg p-3">
                  {FEATURE_LABELS.map(({ key, label }) => (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-3 text-sm text-slate-800 cursor-pointer"
                    >
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={features[key]}
                        onChange={(e) =>
                          setFeatures((prev) => ({ ...prev, [key]: e.target.checked }))
                        }
                        className="w-4 h-4 accent-teal-700"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="mem-notes">
                  Notas de pago o condiciones (opcional)
                </label>
                <textarea
                  id="mem-notes"
                  rows={2}
                  maxLength={240}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ej. Se extendió prueba 7 días adicionales..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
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
                onClick={() => setEditingTarget(null)}
                className="flex-1 min-h-[44px] rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 min-h-[44px] rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60"
              >
                {saving ? 'Guardando...' : 'Guardar membresía'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete User Modal */}
      {deletingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-50 text-red-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900">Eliminar usuario</h2>
                <p className="mt-1 text-sm text-slate-600">
                  ¿Seguro que deseas eliminar a <strong>{deletingTarget.displayName}</strong> ({deletingTarget.email}) de este local?
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  Esta persona perderá acceso, pero todos tus productos, ventas, cajas y respaldos guardados se mantendrán intactos.
                </p>
              </div>
            </div>

            {error && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeletingTarget(null)}
                className="flex-1 min-h-[42px] rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteUser()}
                className="flex-1 min-h-[42px] rounded-lg bg-red-700 text-white text-sm font-semibold hover:bg-red-800 disabled:opacity-60"
              >
                {deleting ? 'Eliminando...' : 'Sí, eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
