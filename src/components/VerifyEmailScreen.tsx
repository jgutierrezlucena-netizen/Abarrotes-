import { useState } from 'react';
import { sendEmailVerification, signOut, type User } from 'firebase/auth';
import { CheckCircle2, LogOut, MailCheck, RefreshCw } from 'lucide-react';
import { auth } from '../firebase';

interface VerifyEmailScreenProps {
  user: User;
  onVerified: () => void;
}

export function VerifyEmailScreen({ user, onVerified }: VerifyEmailScreenProps) {
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function handleResend() {
    setSending(true);
    setError('');
    setMessage('');
    try {
      await sendEmailVerification(user);
      setMessage('Se envió un nuevo correo de verificación. Revisa tu bandeja de entrada o spam.');
    } catch {
      setError('Espera un minuto antes de volver a solicitar el correo.');
    } finally {
      setSending(false);
    }
  }

  async function handleCheckVerified() {
    setChecking(true);
    setError('');
    setMessage('');
    try {
      await user.reload();
      await user.getIdToken(true);
      if (auth.currentUser?.emailVerified) {
        onVerified();
      } else {
        setError('Tu correo aún no aparece verificado. Abre el enlace que enviamos y vuelve a intentar.');
      }
    } catch {
      setError('No se pudo verificar el estado. Revisa tu conexión.');
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 sm:p-8 text-center">
        <div className="w-12 h-12 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto mb-4">
          <MailCheck className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Verifica tu correo electrónico</h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Enviamos un enlace de confirmación a{' '}
          <span className="font-semibold text-slate-900">{user.email}</span>. Para proteger tus datos e inventario, confirma tu correo antes de continuar.
        </p>

        {message && (
          <div className="mt-4 rounded-lg bg-teal-50 border border-teal-200 px-3 py-2.5 text-xs text-teal-900">
            {message}
          </div>
        )}
        {error && (
          <div className="mt-4 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-900">
            {error}
          </div>
        )}

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheckVerified()}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 transition-colors disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{checking ? 'Verificando...' : 'Ya verifiqué mi correo'}</span>
          </button>

          <button
            type="button"
            disabled={sending}
            onClick={() => void handleResend()}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 transition-colors disabled:opacity-60"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{sending ? 'Enviando...' : 'Reenviar enlace de verificación'}</span>
          </button>

          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 text-xs font-medium text-slate-500 hover:text-slate-900"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>
    </div>
  );
}
