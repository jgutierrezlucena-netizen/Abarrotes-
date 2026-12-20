import React, { useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { emailToKey, formatDateTime, hasRolePermission, isSuperAdmin } from '../lib/format';
import {
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  type Business,
  type BusinessInvite,
  type BusinessMember,
  type MemberRole,
} from '../types/pos';

interface TeamRolesViewProps {
  business: Business;
  member: BusinessMember;
  members: BusinessMember[];
  invites: BusinessInvite[];
  isSystemAdmin?: boolean;
}

const ALL_ROLES: MemberRole[] = ['admin', 'gerente', 'cajero', 'almacenista'];

export function TeamRolesView({
  business,
  member,
  members,
  invites,
  isSystemAdmin = false,
}: TeamRolesViewProps) {
  const isAdmin = isSystemAdmin || hasRolePermission(member.role, 'team');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<MemberRole>('cajero');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdmin) return;
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Ingresa un correo electrónico válido.');
      return;
    }

    setSubmitting(true);
    setError('');
    setNotice('');
    const inviteId = `${business.id}__${emailToKey(cleanEmail)}`;

    try {
      await setDoc(doc(db, 'businessInvites', inviteId), {
        businessId: business.id,
        businessName: business.name,
        email: cleanEmail,
        role: inviteRole,
        status: 'pending',
        invitedBy: member.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setInviteEmail('');
      setNotice(
        `Invitación creada para ${cleanEmail}. Cuando inicie sesión y verifique su correo, verá la opción para unirse con rol de ${ROLE_LABELS[inviteRole]}.`
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businessInvites/${inviteId}`);
      } catch {
        setError('No se pudo crear la invitación. Verifica que el correo no esté ya invitado.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleChangeRole(target: BusinessMember, nextRole: MemberRole) {
    if (!isAdmin || target.uid === business.ownerId || isSuperAdmin(target.email)) return;
    try {
      await updateDoc(doc(db, 'businesses', business.id, 'members', target.uid), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });
      setNotice(`Rol de ${target.displayName} actualizado a ${ROLE_LABELS[nextRole]}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${business.id}/members/${target.uid}`);
    }
  }

  async function handleToggleActive(target: BusinessMember) {
    if (!isAdmin || target.uid === business.ownerId || isSuperAdmin(target.email)) return;
    try {
      await updateDoc(doc(db, 'businesses', business.id, 'members', target.uid), {
        active: !target.active,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${business.id}/members/${target.uid}`);
    }
  }

  async function handleDeleteInvite(invite: BusinessInvite) {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'businessInvites', invite.id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `businessInvites/${invite.id}`);
    }
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl mx-auto w-full pb-24 lg:pb-8">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">Usuarios, roles y permisos</h1>
        <p className="text-sm text-slate-600">
          Acceso multiusuario seguro con permisos diferenciados para tu equipo.
        </p>
      </div>

      {/* Role Reference Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {ALL_ROLES.map((role) => (
          <div key={role} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
              <span>{ROLE_LABELS[role]}</span>
            </div>
            <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{ROLE_DESCRIPTIONS[role]}</p>
          </div>
        ))}
      </div>

      {notice && (
        <div className="rounded-lg bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-900">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Invite Form (Admin only) */}
      {isAdmin ? (
        <form onSubmit={handleInvite} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <UserPlus className="w-4 h-4 text-teal-700" />
            <span>Invitar nuevo usuario</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="email"
              required
              maxLength={160}
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="empleado@correo.com"
              className="sm:col-span-1 min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as MemberRole)}
              className="min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {ALL_ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[42px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60"
            >
              {submitting ? 'Enviando...' : 'Autorizar usuario'}
            </button>
          </div>
          <p className="text-xs text-slate-500">
            El empleado solo debe registrarse con Google o con su correo y contraseña (verificado) usando ese mismo correo electrónico para unirse automáticamente.
          </p>
        </form>
      ) : (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900">
          Solo los usuarios con rol <strong>Administrador</strong> pueden invitar o cambiar permisos del equipo.
        </div>
      )}

      {/* Active Members */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
          <Users className="w-4 h-4 text-slate-500" />
          <h2 className="text-sm font-semibold text-slate-900">
            Equipo actual ({members.length})
          </h2>
        </div>
        <div className="divide-y divide-slate-100">
          {members.map((m) => {
            const isOwner = m.uid === business.ownerId;
            const isPrimarySuper = isSuperAdmin(m.email);
            const isProtected = isOwner || isPrimarySuper;
            return (
              <div
                key={m.uid}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">
                    {m.displayName}{' '}
                    {isPrimarySuper && (
                      <span className="text-xs font-normal text-teal-700">· Super Admin</span>
                    )}
                    {isOwner && !isPrimarySuper && (
                      <span className="text-xs font-normal text-teal-700">· Propietario</span>
                    )}
                    {!m.active && <span className="text-xs font-normal text-red-700">· Suspendido</span>}
                  </p>
                  <p className="text-xs text-slate-500 truncate">{m.email}</p>
                </div>

                <div className="flex items-center gap-2">
                  {isAdmin && !isProtected ? (
                    <>
                      <select
                        value={m.role}
                        onChange={(e) => void handleChangeRole(m, e.target.value as MemberRole)}
                        className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800"
                      >
                        {ALL_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(m)}
                        className="min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {m.active ? 'Suspender' : 'Reactivar'}
                      </button>
                    </>
                  ) : (
                    <span className="text-xs font-medium text-slate-700">
                      {isPrimarySuper ? 'Super Admin del sistema' : ROLE_LABELS[m.role]}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Invites */}
      {invites.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Invitaciones enviadas</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {invites.map((inv) => (
              <div key={inv.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div>
                  <p className="font-medium text-slate-900">{inv.email}</p>
                  <p className="text-xs text-slate-500">
                    {ROLE_LABELS[inv.role]} ·{' '}
                    {inv.status === 'pending'
                      ? 'Pendiente de registro'
                      : inv.status === 'accepted'
                      ? 'Aceptada'
                      : 'Revocada'}{' '}
                    · {formatDateTime(inv.createdAt)}
                  </p>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteInvite(inv)}
                    className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700"
                    aria-label="Eliminar invitación"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
