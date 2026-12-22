import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { Camera, Keyboard, X } from 'lucide-react';
import { playScanTone, triggerScanVibration } from '../lib/audio';
import type { ScanToneSound } from '../types/pos';

interface BarcodeScannerModalProps {
  title?: string;
  subtitle?: string;
  formats?: Html5QrcodeSupportedFormats[];
  scanTone?: ScanToneSound;
  soundVolume?: number;
  vibrateOnScan?: boolean;
  onDetected: (code: string) => void;
  onClose: () => void;
}

const DEFAULT_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.QR_CODE,
];

export function BarcodeScannerModal({
  title = 'Escanear código de barras',
  subtitle = 'Apunta la cámara al código de barras (EAN-13, UPC, Code-128 o QR).',
  formats,
  scanTone = 'bip_agudo',
  soundVolume = 65,
  vibrateOnScan = true,
  onDetected,
  onClose,
}: BarcodeScannerModalProps) {
  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [active, setActive] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const handledRef = useRef(false);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const formatsRef = useRef(formats || DEFAULT_FORMATS);

  useEffect(() => {
    let mounted = true;
    const regionId = 'barcode-scanner-region';

    const start = async () => {
      try {
        const scanner = new Html5Qrcode(regionId, {
          formatsToSupport: formatsRef.current,
          verbose: false,
        });
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode: 'environment' },
          { fps: 12, qrbox: { width: 240, height: 140 } },
          (decodedText) => {
            if (!mounted || handledRef.current) return;
            const clean = decodedText.trim();
            if (!clean) return;
            handledRef.current = true;
            playScanTone(scanTone, soundVolume);
            triggerScanVibration(vibrateOnScan);
            void scanner
              .stop()
              .catch(() => undefined)
              .finally(() => {
                onDetectedRef.current(clean);
              });
          },
          () => {
            // ignore frame read errors
          }
        );
        if (mounted) setActive(true);
      } catch {
        if (mounted) {
          setCameraError(
            'No se pudo acceder a la cámara. Verifica los permisos del navegador o escribe el código manualmente abajo (compatible también con lectores USB/Bluetooth).'
          );
        }
      }
    };

    void start();

    return () => {
      mounted = false;
      const instance = scannerRef.current;
      if (instance && instance.isScanning) {
        void instance.stop().catch(() => undefined);
      }
    };
  }, [scanTone, soundVolume, vibrateOnScan]);

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = manualCode.trim();
    if (!clean) return;
    playScanTone(scanTone, soundVolume);
    triggerScanVibration(vibrateOnScan);
    onDetected(clean);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-teal-700" />
            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Cerrar escáner"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative bg-slate-900 rounded-xl overflow-hidden min-h-[220px] flex items-center justify-center">
            <div id="barcode-scanner-region" className="w-full" />
            {!active && !cameraError && (
              <p className="absolute inset-0 flex items-center justify-center text-xs text-slate-300 px-6 text-center">
                Iniciando cámara...
              </p>
            )}
            {cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center bg-slate-900">
                <Keyboard className="w-7 h-7 text-slate-400 mb-2" />
                <p className="text-xs text-slate-200 leading-relaxed">{cameraError}</p>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-500 text-center">{subtitle}</p>

          <form onSubmit={handleManualSubmit} className="flex gap-2">
            <input
              type="text"
              autoFocus
              maxLength={64}
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="O escribe / escanea con lector USB..."
              className="flex-1 min-h-[44px] px-3 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              Usar
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
