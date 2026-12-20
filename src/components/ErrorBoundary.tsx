import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
  isQuota: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isQuota: false };
  }

  static getDerivedStateFromError(error: Error): State {
    const raw = error?.message || 'Error inesperado en la aplicación.';
    let friendly = raw;
    let isQuota = raw.toLowerCase().includes('quota exceeded');
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed.error) {
        isQuota = isQuota || parsed.error.toLowerCase().includes('quota exceeded');
        if (isQuota) {
          friendly =
            'Se alcanzó el límite diario gratuito de operaciones en la nube. El cupo se restablece mañana a medianoche (hora del Pacífico).';
        } else if (parsed.error.toLowerCase().includes('permission')) {
          friendly = `Sin permisos para la operación (${parsed.operationType || 'acceso'}) en ${parsed.path || 'datos'}. Verifica tu rol o que tu correo esté verificado.`;
        } else {
          friendly = parsed.error;
        }
      }
    } catch {
      // keep raw message
    }
    return { hasError: true, message: friendly, isQuota };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center">
            <div className="w-12 h-12 rounded-lg bg-red-50 text-red-700 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-semibold text-slate-900">
              {this.state.isQuota ? 'Límite diario alcanzado' : 'Ocurrió un problema'}
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '', isQuota: false });
                window.location.reload();
              }}
              className="mt-5 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-teal-700 text-white text-sm font-medium hover:bg-teal-800 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Recargar aplicación
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
