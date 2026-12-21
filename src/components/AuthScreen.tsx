import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import {
  Barcode,
  Cloud,
  FileSpreadsheet,
  Lock,
  Mail,
  ShieldCheck,
  User as UserIcon,
  WifiOff,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { CURRENT_APP_VERSION } from '../services/updateChecker';
import { PWAInstallButton } from './PWAInstallButton';

type AuthMode = 'login' | 'register' | 'reset';

function mapAuthError(code: string): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Correo o contraseña incorrectos.';
    case 'auth/email-already-in-use':
      return 'Este correo ya está registrado. Intenta iniciar sesión.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/invalid-email':
      return 'Ingresa un correo electrónico válido.';
    case 'auth/operation-not-allowed':
      return 'El acceso con correo y contraseña aún no está activado en Firebase Console (Authentication → Sign-in method → Email/Password). Puedes ingresar con Google mientras lo activas.';
    case 'auth/popup-closed-by-user':
      return 'Se cerró la ventana de inicio de sesión con Google.';
    case 'auth/popup-blocked':
      return 'El navegador bloqueó la ventana emergente. Permite ventanas emergentes e intenta de nuevo.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos. Espera un momento antes de volver a intentar.';
    case 'auth/network-request-failed':
      return 'Sin conexión a internet. Conéctate para iniciar sesión por primera vez.';
    default:
      return 'No se pudo completar el acceso. Intenta nuevamente.';
  }
}

export function AuthScreen() {
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function handleGoogleLogin() {
    setError('');
    setNotice('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      setError(mapAuthError(code));
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      setError('Ingresa tu correo electrónico.');
      return;
    }

    if (mode === 'reset') {
      setLoading(true);
      try {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setNotice(
          `Enviamos un enlace de recuperación a ${trimmedEmail}. Revisa tu bandeja de entrada o correo no deseado (spam). Si te registraste con Google, entra con el botón "Continuar con Google".`
        );
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/user-not-found') {
          setError('No encontramos una cuenta con ese correo electrónico.');
        } else {
          setError(mapAuthError(code));
        }
      } finally {
        setLoading(false);
      }
      return;
    }

    if (password.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    if (mode === 'register') {
      if (!name.trim()) {
        setError('Ingresa tu nombre completo.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Las contraseñas no coinciden.');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        await updateProfile(cred.user, { displayName: name.trim().slice(0, 100) });
        await sendEmailVerification(cred.user);
      } else {
        await signInWithEmailAndPassword(auth, trimmedEmail, password);
      }
    } catch (err: unknown) {
      setError(mapAuthError((err as { code?: string })?.code || ''));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Brand / Value Panel (Desktop) */}
      <aside className="hidden lg:flex lg:w-[46%] bg-slate-900 text-white p-12 flex-col justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-teal-600 flex items-center justify-center">
            <Barcode className="w-5 h-5 text-white" />
          </div>
          <span className="text-xl font-bold tracking-tight">CajaNube</span>
        </div>

        <div className="max-w-md space-y-8">
          <div>
            <h1 className="text-4xl font-bold tracking-tight leading-tight text-balance">
              Control total de tu negocio en Android y PC.
            </h1>
            <p className="mt-4 text-slate-300 text-base leading-relaxed">
              Vende más rápido con escáner de códigos de barra, administra inventarios de abarrotes o ferretería, imprime tickets y sincroniza cada operación en la nube.
            </p>
          </div>

          <div className="space-y-4 border-t border-slate-800 pt-8">
            <div className="flex items-start gap-3">
              <Barcode className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-white">Escáner por cámara y lector USB</p>
                <p className="text-sm text-slate-400">Compatible con códigos EAN-13, UPC y Code-128.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <WifiOff className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-white">Funciona sin conexión a internet</p>
                <p className="text-sm text-slate-400">Cobra offline y sincroniza automáticamente al reconectar.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <FileSpreadsheet className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-white">Tickets térmicos, Excel y PDF</p>
                <p className="text-sm text-slate-400">Cortes de caja diarios y reportes listos para exportar.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-white">Multiusuario con roles y permisos</p>
                <p className="text-sm text-slate-400">Administrador, Gerente, Cajero y Almacenista.</p>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Cloud className="w-4 h-4 text-teal-400" />
          <span>Respaldos automáticos en la nube con sincronización en tiempo real</span>
        </div>
      </aside>

      {/* Right Auth Form */}
      <main className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <div className="flex items-center justify-between mb-8 lg:hidden">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-teal-700 flex items-center justify-center">
                <Barcode className="w-5 h-5 text-white" />
              </div>
              <span className="text-lg font-bold tracking-tight text-slate-900">CajaNube</span>
            </div>
            <PWAInstallButton compact />
          </div>

          <div className="hidden lg:flex justify-end mb-6">
            <PWAInstallButton />
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
            <div className="mb-6">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                {mode === 'login'
                  ? 'Iniciar sesión'
                  : mode === 'register'
                  ? 'Crear cuenta'
                  : 'Recuperar contraseña'}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {mode === 'login'
                  ? 'Accede a tu punto de venta e inventario sincronizado.'
                  : mode === 'register'
                  ? 'Regístrate para configurar tu negocio y equipo.'
                  : 'Te enviaremos un enlace para crear una nueva contraseña.'}
              </p>
            </div>

            {mode !== 'reset' && (
              <>
                <button
                  type="button"
                  onClick={() => void handleGoogleLogin()}
                  disabled={loading}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-3 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 transition-colors disabled:opacity-60"
                >
                  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.8-.07-1.6-.21-2.36H12v4.51h6.45a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.56-5.17 3.56-8.77z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.14-4.06 1.14-3.12 0-5.77-2.11-6.72-4.95H1.27v3.1A12 12 0 0 0 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.29a7.18 7.18 0 0 1 0-4.58v-3.1H1.27a12 12 0 0 0 0 10.78l4.01-3.1z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.94 1.18 15.23 0 12 0A12 12 0 0 0 1.27 6.61l4.01 3.1C6.23 6.86 8.88 4.75 12 4.75z"
                    />
                  </svg>
                  <span>Continuar con Google</span>
                </button>

                <div className="my-5 flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-200" />
                  <span className="text-xs text-slate-500">o con correo electrónico</span>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>
              </>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="auth-name">
                    Nombre completo
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-name"
                      type="text"
                      required
                      maxLength={100}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ej. Carlos Ramírez"
                      className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="auth-email">
                  Correo electrónico
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    maxLength={160}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="negocio@correo.com"
                    autoComplete="email"
                    className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  />
                </div>
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-slate-700" htmlFor="auth-password">
                      Contraseña
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset');
                          setError('');
                          setNotice('');
                        }}
                        className="text-xs font-medium text-teal-700 hover:text-teal-800"
                      >
                        ¿Olvidaste tu contraseña?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-password"
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                    />
                  </div>
                </div>
              )}

              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="auth-confirm">
                    Confirmar contraseña
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="auth-confirm"
                      type="password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repite tu contraseña"
                      autoComplete="new-password"
                      className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                    />
                  </div>
                </div>
              )}

              {error && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2.5 text-xs text-red-800 leading-relaxed">
                  {error}
                </div>
              )}

              {notice && (
                <div className="rounded-lg bg-teal-50 border border-teal-200 px-3 py-2.5 text-xs text-teal-900 leading-relaxed">
                  {notice}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[44px] rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 transition-colors disabled:opacity-60"
              >
                {loading
                  ? 'Procesando...'
                  : mode === 'login'
                  ? 'Entrar'
                  : mode === 'register'
                  ? 'Registrarme y verificar correo'
                  : 'Enviar enlace de recuperación'}
              </button>
            </form>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              {mode === 'login' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError('');
                      setNotice('');
                    }}
                    className="font-semibold text-teal-700 hover:text-teal-800"
                  >
                    Crear cuenta nueva
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('reset');
                      setError('');
                      setNotice('');
                    }}
                    className="hover:text-slate-900"
                  >
                    Olvidé mi contraseña
                  </button>
                </>
              )}
              {mode !== 'login' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setNotice('');
                  }}
                  className="font-semibold text-teal-700 hover:text-teal-800"
                >
                  Volver a iniciar sesión
                </button>
              )}
            </div>
          </div>
          <p className="mt-4 text-center text-xs text-slate-500 font-mono tabular-nums">
            CajaNube POS · Versión v{CURRENT_APP_VERSION}
          </p>
        </div>
      </main>
    </div>
  );
}
