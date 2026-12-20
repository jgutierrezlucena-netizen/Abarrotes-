import React, { useState } from 'react';
import {
  EmailAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  updatePassword,
  type User,
} from 'firebase/auth';
import { CheckCircle2, Eye, EyeOff, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../firebase';

interface SecurityPasswordPanelProps {
  user: User;
}

function mapPasswordError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'La contraseña actual no es correcta. Verifica e intenta de nuevo.';
    case 'auth/weak-password':
      return 'La nueva contraseña es muy débil. Usa al menos 6 caracteres (recomendado 8+ con números y letras).';
    case 'auth/requires-recent-login':
      return 'Por seguridad, vuelve a iniciar sesión e intenta cambiar tu contraseña nuevamente.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos seguidos. Espera unos minutos antes de volver a intentar.';
    case 'auth/provider-already-linked':
      return 'Tu cuenta ya tiene una contraseña vinculada. Usa el formulario de cambio de contraseña.';
    case 'auth/popup-closed-by-user':
      return 'Se cerró la ventana de verificación de Google antes de completar el cambio.';
    case 'auth/network-request-failed':
      return 'Sin conexión a internet. Necesitas red para cambiar tu contraseña.';
    default:
      return 'No se pudo actualizar la contraseña. Intenta de nuevo o usa el envío por correo.';
  }
}

export function SecurityPasswordPanel({ user }: SecurityPasswordPanelProps) {
  const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
  const hasGoogleProvider = user.providerData.some((p) => p.providerId === 'google.com');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);

  const [saving, setSaving] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!user.email) {
      setError('Tu cuenta no tiene un correo electrónico asociado.');
      return;
    }

    if (newPassword.length < 6) {
      setError('La nueva contraseña debe tener al menos 6 caracteres.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('La nueva contraseña y la confirmación no coinciden.');
      return;
    }

    if (hasPasswordProvider && !currentPassword) {
      setError('Ingresa tu contraseña actual para confirmar tu identidad.');
      return;
    }

    if (hasPasswordProvider && currentPassword === newPassword) {
      setError('La nueva contraseña debe ser diferente a la actual.');
      return;
    }

    setSaving(true);
    try {
      if (hasPasswordProvider) {
        const credential = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, credential);
        await updatePassword(user, newPassword);
        setNotice('Tu contraseña se actualizó correctamente. Ya puedes usarla en tu próximo inicio de sesión.');
      } else {
        // Google-only account: reauthenticate with Google and link email/password credential
        await reauthenticateWithPopup(user, googleProvider);
        const credential = EmailAuthProvider.credential(user.email, newPassword);
        await linkWithCredential(user, credential);
        setNotice(
          'Contraseña creada y vinculada a tu cuenta. Ahora puedes iniciar sesión tanto con Google como con tu correo y contraseña.'
        );
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(mapPasswordError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleSendResetEmail() {
    if (!user.email) return;
    setSendingReset(true);
    setError('');
    setNotice('');
    try {
      await sendPasswordResetEmail(auth, user.email);
      setNotice(
        `Enviamos un enlace para restablecer tu contraseña a ${user.email}. Revisa tu bandeja de entrada o spam.`
      );
    } catch (err) {
      setError(mapPasswordError(err));
    } finally {
      setSendingReset(false);
    }
  }

  return (
    <div className="space-y-6 max-w-2xl">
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

      {/* Account info summary */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-teal-700 mt-0.5 shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Seguridad de tu cuenta</h2>
            <p className="text-xs text-slate-600 mt-0.5">{user.email}</p>
            <p className="text-xs text-slate-500 mt-1">
              Métodos activos:{' '}
              {[
                hasPasswordProvider ? 'Correo y contraseña' : null,
                hasGoogleProvider ? 'Google' : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'Sesión activa'}
            </p>
          </div>
        </div>
      </section>

      {/* Change / Create Password Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <KeyRound className="w-4 h-4 text-teal-700" />
          <span>
            {hasPasswordProvider ? 'Cambiar contraseña' : 'Crear contraseña para tu cuenta'}
          </span>
        </div>

        <p className="text-xs text-slate-600">
          {hasPasswordProvider
            ? 'Por tu seguridad, confirma tu contraseña actual antes de guardar una nueva.'
            : 'Tu cuenta inició con Google. Al crear una contraseña podrás verificar tu identidad con Google y acceder también con correo y contraseña.'}
        </p>

        {hasPasswordProvider && (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sec-current-pw">
              Contraseña actual
            </label>
            <div className="relative">
              <input
                id="sec-current-pw"
                type={showCurrent ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Tu contraseña actual"
                className="w-full min-h-[44px] pl-3 pr-10 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800"
                aria-label={showCurrent ? 'Ocultar contraseña actual' : 'Mostrar contraseña actual'}
              >
                {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sec-new-pw">
              Nueva contraseña
            </label>
            <div className="relative">
              <input
                id="sec-new-pw"
                type={showNew ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="w-full min-h-[44px] pl-3 pr-10 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800"
                aria-label={showNew ? 'Ocultar nueva contraseña' : 'Mostrar nueva contraseña'}
              >
                {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sec-confirm-pw">
              Confirmar nueva contraseña
            </label>
            <input
              id="sec-confirm-pw"
              type={showNew ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repite la contraseña"
              className="w-full min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={sendingReset}
            onClick={() => void handleSendResetEmail()}
            className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>
              {sendingReset ? 'Enviando enlace...' : 'Enviar enlace por correo'}
            </span>
          </button>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[42px] px-5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60"
          >
            {saving
              ? 'Actualizando...'
              : hasPasswordProvider
              ? 'Guardar nueva contraseña'
              : 'Crear contraseña'}
          </button>
        </div>
      </form>
    </div>
  );
}
