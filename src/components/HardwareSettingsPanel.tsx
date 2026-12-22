import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Cable,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FileCode2,
  Printer,
  Usb,
  Volume2,
  X,
} from 'lucide-react';
import { playPrintTone, playScanTone, triggerScanVibration } from '../lib/audio';
import {
  THERMAL_PRINTER_DRIVERS,
  downloadDriverProfilePackage,
  downloadEscPosTestFile,
  downloadWindowsDriverScript,
  type DriverConnection,
  type DriverOS,
} from '../lib/printerDrivers';
import {
  DEFAULT_QZ_PRINTER_NAME,
  buildQzTestTicketText,
  loadQzTraySettings,
  printPlainTextWithQzTray,
  printVisualImageWithQzTray,
  renderVisualTestTicketBase64,
  saveQzTraySettings,
} from '../lib/qzTray';
import { getReceiptColumns } from '../lib/receiptShare';
import { getPrintAdaptersStatus } from '../lib/thermalPrintAdapter';
import {
  FONT_SIZE_LABELS,
  PAPER_SIZE_LABELS,
  PRINT_TONE_LABELS,
  PRINT_TONE_SOUND_LABELS,
  SCANNER_MODE_LABELS,
  SCAN_TONE_LABELS,
  type Business,
  type PaperSize,
  type PrintTone,
  type PrintToneSound,
  type ScanToneSound,
  type ScannerMode,
  type ScannerSuffix,
  type TicketFontFamily,
  type TicketFontSize,
  type UserSettings,
} from '../types/pos';
import { getReceiptStyleClasses } from './ReceiptModal';

interface PrinterSettingsPanelProps {
  business: Business;
  settings: UserSettings;
  onSave: (next: UserSettings) => Promise<void>;
  saving: boolean;
}

export function PrinterSettingsPanel({
  business,
  settings,
  onSave,
  saving,
}: PrinterSettingsPanelProps) {
  const [draft, setDraft] = useState<UserSettings>(settings);
  const [osFilter, setOsFilter] = useState<'todos' | DriverOS>('todos');
  const [connFilter, setConnFilter] = useState<'todos' | DriverConnection>('todos');
  const [savedMsg, setSavedMsg] = useState('');
  const initialQz = useMemo(() => loadQzTraySettings(), []);
  const [qzEnabled, setQzEnabled] = useState(initialQz.enabled);
  const [qzPrinterName, setQzPrinterName] = useState(initialQz.printerName);
  const [qzUseVisualDesign, setQzUseVisualDesign] = useState(initialQz.useVisualDesign);
  const [qzTesting, setQzTesting] = useState(false);
  const [qzNotice, setQzNotice] = useState<{ text: string; type: 'success' | 'warning' } | null>(
    null
  );

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const filteredDrivers = useMemo(() => {
    return THERMAL_PRINTER_DRIVERS.filter((d) => {
      if (osFilter !== 'todos' && !d.os.includes(osFilter)) return false;
      if (connFilter !== 'todos' && !d.connections.includes(connFilter)) return false;
      return true;
    });
  }, [osFilter, connFilter]);

  const activeDriver =
    filteredDrivers.find((d) => d.id === draft.selectedDriverId) ||
    THERMAL_PRINTER_DRIVERS.find((d) => d.id === draft.selectedDriverId) ||
    filteredDrivers[0] ||
    THERMAL_PRINTER_DRIVERS[0];

  const previewClasses = getReceiptStyleClasses(draft);
  const previewCols = getReceiptColumns(draft.paperSize);
  const printAdapters = useMemo(() => getPrintAdaptersStatus(), [qzEnabled]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const savedQz = saveQzTraySettings({
      enabled: qzEnabled,
      printerName: qzPrinterName,
      useVisualDesign: qzUseVisualDesign,
    });
    setQzPrinterName(savedQz.printerName);
    await onSave(draft);
    setSavedMsg('Configuración de impresora guardada para tu usuario.');
    setTimeout(() => setSavedMsg(''), 3500);
  };

  const handleQzTestPrint = async () => {
    playPrintTone(draft.printToneSound, draft.soundVolume);
    const savedQz = saveQzTraySettings({
      enabled: qzEnabled,
      printerName: qzPrinterName,
      useVisualDesign: qzUseVisualDesign,
    });
    setQzPrinterName(savedQz.printerName);
    setQzTesting(true);
    setQzNotice(null);
    try {
      if (savedQz.useVisualDesign) {
        const base64Png = await renderVisualTestTicketBase64(
          business,
          draft,
          savedQz.printerName
        );
        const res = await printVisualImageWithQzTray(base64Png, savedQz.printerName, 1);
        setQzNotice({
          type: 'success',
          text: `Ticket de prueba visual enviado a "${res.printerName}" vía QZ Tray (576 px B/N alto contraste).`,
        });
      } else {
        const payload = buildQzTestTicketText(business.name, savedQz.printerName);
        const res = await printPlainTextWithQzTray(payload, savedQz.printerName);
        setQzNotice({
          type: 'success',
          text: `Ticket de prueba ESC/POS enviado a "${res.printerName}" vía QZ Tray (ISO-8859-1, 48 cols).`,
        });
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'QZ Tray no está conectado.';
      setQzNotice({
        type: 'warning',
        text: `QZ Tray apagado o sin conexión (${detail}). Se abrió window.print() como respaldo.`,
      });
      window.print();
    } finally {
      setQzTesting(false);
    }
  };

  const handleTestPrint = () => {
    if (qzEnabled) {
      void handleQzTestPrint();
      return;
    }
    playPrintTone(draft.printToneSound, draft.soundVolume);
    setQzNotice({
      type: 'warning',
      text: 'QZ Tray está apagado. Se abrió la impresión del sistema (window.print()) como respaldo.',
    });
    window.print();
  };

  return (
    <div className="space-y-6">
      {savedMsg && (
        <div className="rounded-lg bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        <form
          onSubmit={handleSave}
          className="xl:col-span-3 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Printer className="w-4 h-4 text-teal-700" />
            <span>Impresora térmica, papel, letra y tonos</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="pr-paper">
                Tipo / ancho de papel
              </label>
              <select
                id="pr-paper"
                value={draft.paperSize}
                onChange={(e) => setDraft({ ...draft, paperSize: e.target.value as PaperSize })}
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              >
                {(Object.keys(PAPER_SIZE_LABELS) as PaperSize[]).map((p) => (
                  <option key={p} value={p}>
                    {PAPER_SIZE_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="pr-font-size">
                Tamaño de letra
              </label>
              <select
                id="pr-font-size"
                value={draft.fontSize}
                onChange={(e) => setDraft({ ...draft, fontSize: e.target.value as TicketFontSize })}
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              >
                {(Object.keys(FONT_SIZE_LABELS) as TicketFontSize[]).map((f) => (
                  <option key={f} value={f}>
                    {FONT_SIZE_LABELS[f]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="pr-family">
                Tipografía del ticket
              </label>
              <select
                id="pr-family"
                value={draft.fontFamily}
                onChange={(e) => setDraft({ ...draft, fontFamily: e.target.value as TicketFontFamily })}
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              >
                <option value="mono">Monoespaciada térmica (ESC/POS)</option>
                <option value="sans">Sans compacta (alta legibilidad)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="pr-tone">
                Tono / densidad de impresión
              </label>
              <select
                id="pr-tone"
                value={draft.printTone}
                onChange={(e) => setDraft({ ...draft, printTone: e.target.value as PrintTone })}
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              >
                {(Object.keys(PRINT_TONE_LABELS) as PrintTone[]).map((t) => (
                  <option key={t} value={t}>
                    {PRINT_TONE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="pr-sound">
                Tono de aviso al imprimir
              </label>
              <div className="flex gap-2">
                <select
                  id="pr-sound"
                  value={draft.printToneSound}
                  onChange={(e) =>
                    setDraft({ ...draft, printToneSound: e.target.value as PrintToneSound })
                  }
                  className="flex-1 min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  {(Object.keys(PRINT_TONE_SOUND_LABELS) as PrintToneSound[]).map((s) => (
                    <option key={s} value={s}>
                      {PRINT_TONE_SOUND_LABELS[s]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => playPrintTone(draft.printToneSound, draft.soundVolume)}
                  className="min-h-[42px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Probar</span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="pr-copies">
                Copias
              </label>
              <input
                id="pr-copies"
                type="number"
                min="1"
                max="5"
                value={draft.copies}
                onChange={(e) =>
                  setDraft({ ...draft, copies: Math.max(1, Math.min(5, Number(e.target.value) || 1)) })
                }
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="flex items-center justify-between gap-3 text-sm text-slate-700 border border-slate-200 rounded-lg px-3 py-2.5 cursor-pointer">
              <span>Negrita reforzada</span>
              <input
                type="checkbox"
                checked={draft.boldAll}
                onChange={(e) => setDraft({ ...draft, boldAll: e.target.checked })}
                className="w-4 h-4 accent-teal-700"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm text-slate-700 border border-slate-200 rounded-lg px-3 py-2.5 cursor-pointer">
              <span>Corte automático</span>
              <input
                type="checkbox"
                checked={draft.autoCut}
                onChange={(e) => setDraft({ ...draft, autoCut: e.target.checked })}
                className="w-4 h-4 accent-teal-700"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm text-slate-700 border border-slate-200 rounded-lg px-3 py-2.5 cursor-pointer">
              <span>Abrir cajón de dinero</span>
              <input
                type="checkbox"
                checked={draft.openDrawer}
                onChange={(e) => setDraft({ ...draft, openDrawer: e.target.checked })}
                className="w-4 h-4 accent-teal-700"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm text-slate-700 border border-slate-200 rounded-lg px-3 py-2.5 cursor-pointer">
              <span>Código de barras del folio</span>
              <input
                type="checkbox"
                checked={draft.showBarcodeFolio}
                onChange={(e) => setDraft({ ...draft, showBarcodeFolio: e.target.checked })}
                className="w-4 h-4 accent-teal-700"
              />
            </label>
            <label className="sm:col-span-2 flex items-center justify-between gap-3 text-sm text-slate-700 border border-slate-200 rounded-lg px-3 py-2.5 cursor-pointer">
              <span>Mostrar dirección y teléfono del negocio en el ticket</span>
              <input
                type="checkbox"
                checked={draft.showBusinessMeta}
                onChange={(e) => setDraft({ ...draft, showBusinessMeta: e.target.checked })}
                className="w-4 h-4 accent-teal-700"
              />
            </label>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">Imprimir directo con QZ Tray</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Envía tickets directo a tu térmica de 80 mm sin abrir el cuadro de Windows.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={qzEnabled}
                aria-label="Imprimir directo con QZ Tray"
                onClick={() => {
                  const next = !qzEnabled;
                  setQzEnabled(next);
                  saveQzTraySettings({
                    enabled: next,
                    printerName: qzPrinterName,
                    useVisualDesign: qzUseVisualDesign,
                  });
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-1 ${
                  qzEnabled ? 'bg-teal-700' : 'bg-slate-300'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    qzEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200/80">
              <div>
                <p className="text-sm font-medium text-slate-900">
                  Usar diseño visual (más oscuro y fiel)
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Renderiza en blanco y negro de alto contraste (576 px) respetando tono, grosor y márgenes; si se apaga, usa ESC/POS con doble pasada.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={qzUseVisualDesign}
                aria-label="Usar diseño visual (más oscuro y fiel)"
                onClick={() => {
                  const nextVisual = !qzUseVisualDesign;
                  setQzUseVisualDesign(nextVisual);
                  saveQzTraySettings({
                    enabled: qzEnabled,
                    printerName: qzPrinterName,
                    useVisualDesign: nextVisual,
                  });
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-teal-600 focus:ring-offset-1 ${
                  qzUseVisualDesign ? 'bg-teal-700' : 'bg-slate-300'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    qzUseVisualDesign ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="pr-qz-printer">
                  Nombre de impresora (80 mm)
                </label>
                <input
                  id="pr-qz-printer"
                  type="text"
                  value={qzPrinterName}
                  onChange={(e) => {
                    const value = e.target.value;
                    setQzPrinterName(value);
                    saveQzTraySettings({
                      enabled: qzEnabled,
                      printerName: value,
                      useVisualDesign: qzUseVisualDesign,
                    });
                  }}
                  onBlur={() => {
                    if (!qzPrinterName.trim()) {
                      setQzPrinterName(DEFAULT_QZ_PRINTER_NAME);
                      saveQzTraySettings({
                        enabled: qzEnabled,
                        printerName: DEFAULT_QZ_PRINTER_NAME,
                        useVisualDesign: qzUseVisualDesign,
                      });
                    }
                  }}
                  placeholder={DEFAULT_QZ_PRINTER_NAME}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="button"
                  disabled={qzTesting}
                  onClick={() => void handleQzTestPrint()}
                  className="w-full min-h-[42px] px-3.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100 disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                >
                  <Printer className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>{qzTesting ? 'Conectando QZ Tray...' : 'Probar impresión QZ Tray'}</span>
                </button>
              </div>
            </div>

            {qzNotice && (
              <div
                className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${
                  qzNotice.type === 'warning'
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-teal-50 border-teal-200 text-teal-900'
                }`}
              >
                {qzNotice.type === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-teal-700 mt-0.5" />
                )}
                <span>{qzNotice.text}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2.5 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60"
            >
              {saving ? 'Guardando...' : 'Guardar ajustes de impresora'}
            </button>
            <button
              type="button"
              onClick={handleTestPrint}
              className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 inline-flex items-center gap-2"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimir prueba</span>
            </button>
            <button
              type="button"
              onClick={() =>
                downloadEscPosTestFile({
                  businessName: business.name,
                  paperSize: draft.paperSize,
                  tone: draft.printTone,
                  openDrawer: draft.openDrawer,
                  autoCut: draft.autoCut,
                })
              }
              className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 inline-flex items-center gap-2"
            >
              <FileCode2 className="w-4 h-4" />
              <span>Archivo ESC/POS (.bin)</span>
            </button>
          </div>
        </form>

        {/* Live Receipt Preview */}
        <section className="xl:col-span-2 bg-slate-100 border border-slate-200 rounded-xl p-5 flex flex-col items-center justify-center">
          <p className="text-xs font-medium text-slate-500 mb-3">
            Vista previa en vivo · {draft.paperSize} ({previewCols} cols) · {draft.fontSize} · tono {draft.printTone}
          </p>
          <div
            id="thermal-receipt-print"
            data-paper={draft.paperSize}
            data-tone={draft.printTone}
            className={`w-full ${previewClasses.widthStyle} ${previewClasses.fontFamilyStyle} ${previewClasses.fontSizeStyle} ${previewClasses.toneStyle} ${previewClasses.boldStyle} bg-white border border-slate-300 p-4 leading-relaxed`}
          >
            <div className="text-center border-b border-dashed border-slate-400 pb-2">
              {business.logoDataUrl && (
                <img
                  src={business.logoDataUrl}
                  alt={business.name}
                  className="mx-auto mb-1.5 max-h-12 max-w-[120px] object-contain"
                />
              )}
              <p className="text-[1.15em] font-bold uppercase">
                {business.ticketHeader || business.name}
              </p>
              {draft.showBusinessMeta && business.address && (
                <p className="text-[0.85em] opacity-80">{business.address}</p>
              )}
              {draft.showBusinessMeta && business.phone && (
                <p className="text-[0.85em] opacity-80">Tel: {business.phone}</p>
              )}
            </div>
            <div className="py-2 border-b border-dashed border-slate-400 space-y-1 text-[0.9em]">
              <div className="flex justify-between">
                <span>Folio:</span>
                <span>T-PRUEBA-001</span>
              </div>
              <div className="flex justify-between">
                <span>Martillo 16 oz</span>
                <span>$145.00</span>
              </div>
              <div className="flex justify-between">
                <span>Leche entera 1 L</span>
                <span>$28.00</span>
              </div>
            </div>
            <div className="py-2 flex justify-between font-bold text-[1.2em]">
              <span>TOTAL</span>
              <span>$173.00</span>
            </div>
            <p className="text-center text-[0.85em] opacity-75 pt-1">
              {business.ticketFooter || '¡Gracias por su compra!'}
            </p>
            {draft.showBarcodeFolio && (
              <p className="text-center text-[0.8em] tracking-[0.2em] pt-2">||||| ||| |||| |||</p>
            )}
          </div>
        </section>
      </div>

      {/* Multi-Printer Thermal Drivers Dropdown Selector */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Drivers y perfiles para impresoras térmicas
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Selecciona tu impresora en el desplegable para descargar su perfil, el asistente de Windows (.bat) o abrir el driver oficial.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-1">
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="driver-os">
              Sistema operativo
            </label>
            <select
              id="driver-os"
              value={osFilter}
              onChange={(e) => setOsFilter(e.target.value as 'todos' | DriverOS)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800"
            >
              <option value="todos">Todos los sistemas</option>
              <option value="windows">Windows</option>
              <option value="android">Android</option>
              <option value="linux">Linux / CUPS</option>
              <option value="macos">macOS</option>
            </select>
          </div>
          <div className="md:col-span-1">
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="driver-conn">
              Conexión
            </label>
            <select
              id="driver-conn"
              value={connFilter}
              onChange={(e) => setConnFilter(e.target.value as 'todos' | DriverConnection)}
              className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800"
            >
              <option value="todos">Todas las conexiones</option>
              <option value="usb">USB</option>
              <option value="bluetooth">Bluetooth</option>
              <option value="red">Red / Ethernet</option>
            </select>
          </div>
          <div className="md:col-span-1">
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="driver-select">
              Seleccionar driver / marca
            </label>
            <select
              id="driver-select"
              value={activeDriver.id}
              onChange={(e) => setDraft({ ...draft, selectedDriverId: e.target.value })}
              className="w-full min-h-[42px] px-3 rounded-lg border border-teal-600 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {filteredDrivers.length === 0 ? (
                <option value={activeDriver.id}>{activeDriver.brand}</option>
              ) : (
                filteredDrivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.brand} ({d.version})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="text-base font-semibold text-slate-900">{activeDriver.brand}</h4>
              <p className="text-xs text-slate-500 font-mono mt-0.5">{activeDriver.version}</p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                const updated = { ...draft, selectedDriverId: activeDriver.id };
                setDraft(updated);
                await onSave(updated);
                setSavedMsg(`Driver "${activeDriver.brand}" guardado para tu usuario.`);
                setTimeout(() => setSavedMsg(''), 3500);
              }}
              className="min-h-[38px] px-3.5 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-60"
            >
              {draft.selectedDriverId === settings.selectedDriverId
                ? 'Guardar como predeterminado'
                : 'Aplicar y guardar driver'}
            </button>
          </div>

          <p className="text-xs sm:text-sm text-slate-700 font-medium">{activeDriver.models}</p>
          <p className="text-xs text-slate-600 leading-relaxed">{activeDriver.notes}</p>
          <p className="text-xs text-slate-500">
            Papel: {activeDriver.paperSizes.join(', ')} · SO: {activeDriver.os.join(', ')} ·{' '}
            {activeDriver.connections.join(', ')}
          </p>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                downloadDriverProfilePackage({
                  driver: activeDriver,
                  paperSize: draft.paperSize,
                  fontSize: draft.fontSize,
                  tone: draft.printTone,
                  openDrawer: draft.openDrawer,
                  autoCut: draft.autoCut,
                  businessName: business.name,
                })
              }
              className="min-h-[40px] px-3.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Descargar perfil</span>
            </button>
            {activeDriver.os.includes('windows') && (
              <button
                type="button"
                onClick={() => downloadWindowsDriverScript(activeDriver, draft.paperSize)}
                className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
              >
                <Usb className="w-3.5 h-3.5" />
                <span>Asistente Win (.bat)</span>
              </button>
            )}
            <a
              href={activeDriver.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-teal-800 hover:bg-teal-50 inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Driver oficial</span>
            </a>
          </div>
        </div>
      </section>

      {/* Silent Thermal Print Adapters (PC Electron / QZ Tray & Android Bluetooth / RawBT) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-2">
              <Cpu className="w-4 h-4 text-teal-700" />
              <span>Adaptadores de impresión silenciosa (PC y Android)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Interfaces ESC/POS listas para 80 mm USB en PC (Electron / QZ Tray) y 58 mm Bluetooth en Android (APK / RawBT).
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-600 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded-md">
            Formato activo: {draft.paperSize} · {previewCols} cols
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {printAdapters.map((adapter) => (
            <div
              key={adapter.id}
              className={`rounded-lg border p-3.5 space-y-1.5 ${
                adapter.available
                  ? 'border-teal-200 bg-teal-50/40'
                  : 'border-slate-200 bg-slate-50/60'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-900">{adapter.name}</p>
                  <p className="text-[11px] text-slate-500">{adapter.platformLabel}</p>
                </div>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${
                    adapter.available
                      ? 'bg-teal-100 text-teal-800'
                      : 'bg-slate-200/80 text-slate-600'
                  }`}
                >
                  {adapter.available ? 'Disponible' : 'Listo para puente'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 leading-snug">{adapter.description}</p>
              <p className="text-[10px] font-mono text-slate-500">
                Papel sugerido: {adapter.recommendedPaper}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

interface ScannerSettingsPanelProps {
  settings: UserSettings;
  onSave: (next: UserSettings) => Promise<void>;
  saving: boolean;
}

function detectSymbology(code: string): string {
  if (/^\d{13}$/.test(code)) return 'EAN-13';
  if (/^\d{12}$/.test(code)) return 'UPC-A';
  if (/^\d{8}$/.test(code)) return 'EAN-8';
  if (/^[A-Za-z0-9\-.$/+% ]+$/.test(code) && code.length <= 24) return 'Code-128 / Code-39';
  return 'QR / Alfanumérico';
}

export function ScannerSettingsPanel({
  settings,
  onSave,
  saving,
}: ScannerSettingsPanelProps) {
  const [draft, setDraft] = useState<UserSettings>(settings);
  const [savedMsg, setSavedMsg] = useState('');
  const [testInput, setTestInput] = useState('');
  const [lastScan, setLastScan] = useState<{ code: string; source: string; time: string } | null>(
    null
  );
  const [serialConnected, setSerialConnected] = useState(false);
  const [serialStatus, setSerialStatus] = useState('');
  const readerRef = useRef<{ cancel: () => Promise<void> } | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const hasWebSerial =
    typeof navigator !== 'undefined' &&
    'serial' in navigator &&
    typeof (navigator as unknown as { serial?: { requestPort?: unknown } }).serial?.requestPort ===
      'function';

  const registerTestScan = (raw: string, source: string) => {
    let clean = raw.trim();
    if (draft.scannerPrefixStrip && clean.startsWith(draft.scannerPrefixStrip)) {
      clean = clean.slice(draft.scannerPrefixStrip.length);
    }
    if (!clean) return;
    playScanTone(draft.scanTone, draft.soundVolume);
    triggerScanVibration(draft.vibrateOnScan);
    setLastScan({
      code: clean,
      source,
      time: new Date().toLocaleTimeString('es-MX'),
    });
    setTestInput('');
  };

  async function handleConnectSerial() {
    if (!hasWebSerial) {
      setSerialStatus(
        'Tu navegador no admite Web Serial. Usa Chrome/Edge en PC o cambia a modo USB/Bluetooth (HID).'
      );
      return;
    }
    try {
      const serial = (
        navigator as unknown as {
          serial: {
            requestPort: () => Promise<{
              open: (opts: { baudRate: number }) => Promise<void>;
              readable: ReadableStream<Uint8Array> | null;
              close: () => Promise<void>;
            }>;
          };
        }
      ).serial;
      const port = await serial.requestPort();
      await port.open({ baudRate: 9600 });
      setSerialConnected(true);
      setSerialStatus('Lector serial conectado correctamente. Escanea un código para probar.');

      if (port.readable) {
        const reader = port.readable.getReader();
        readerRef.current = { cancel: () => reader.cancel() };
        const decoder = new TextDecoder();
        let buffer = '';
        void (async () => {
          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              if (value) {
                buffer += decoder.decode(value, { stream: true });
                if (buffer.includes('\n') || buffer.includes('\r')) {
                  const parts = buffer.split(/[\r\n]+/);
                  const completed = parts.slice(0, -1);
                  buffer = parts[parts.length - 1] || '';
                  completed.forEach((c) => registerTestScan(c, 'Puerto Serial'));
                }
              }
            }
          } catch {
            setSerialConnected(false);
          }
        })();
      }
    } catch {
      setSerialStatus('No se seleccionó ningún lector serial o se canceló la conexión.');
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    await onSave(draft);
    setSavedMsg('Configuración del lector de códigos guardada para tu usuario.');
    setTimeout(() => setSavedMsg(''), 3500);
  }

  return (
    <div className="space-y-6">
      {savedMsg && (
        <div className="rounded-lg bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        <form
          onSubmit={handleSave}
          className="xl:col-span-3 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Barcode className="w-4 h-4 text-teal-700" />
            <span>Conexión y comportamiento del lector</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(['hid', 'serial', 'camara'] as ScannerMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDraft({ ...draft, scannerMode: m })}
                className={`min-h-[48px] px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                  draft.scannerMode === m
                    ? 'border-teal-700 bg-teal-50 text-teal-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {SCANNER_MODE_LABELS[m]}
              </button>
            ))}
          </div>

          {draft.scannerMode === 'serial' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-700 inline-flex items-center gap-1.5">
                  <Cable className="w-4 h-4 text-teal-700" />
                  <span>
                    {serialConnected ? 'Lector Serial conectado' : 'Conectar lector por cable Serial / USB-COM'}
                  </span>
                </p>
                {!serialConnected ? (
                  <button
                    type="button"
                    onClick={() => void handleConnectSerial()}
                    className="min-h-[36px] px-3.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                  >
                    Vincular lector
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      void readerRef.current?.cancel();
                      setSerialConnected(false);
                      setSerialStatus('Lector desconectado.');
                    }}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700"
                  >
                    Desconectar
                  </button>
                )}
              </div>
              {serialStatus && <p className="text-xs text-slate-600">{serialStatus}</p>}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sc-suffix">
                Sufijo al terminar lectura
              </label>
              <select
                id="sc-suffix"
                value={draft.scannerSuffix}
                onChange={(e) => setDraft({ ...draft, scannerSuffix: e.target.value as ScannerSuffix })}
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              >
                <option value="enter">Enter (recomendado)</option>
                <option value="tab">Tab</option>
                <option value="ninguno">Ninguno</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sc-prefix">
                Prefijo a quitar (opcional)
              </label>
              <input
                id="sc-prefix"
                type="text"
                maxLength={20}
                value={draft.scannerPrefixStrip}
                onChange={(e) => setDraft({ ...draft, scannerPrefixStrip: e.target.value })}
                placeholder="Ej. ]C1"
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sc-burst">
                Velocidad ráfaga (ms)
              </label>
              <input
                id="sc-burst"
                type="number"
                min="20"
                max="1000"
                value={draft.scannerBurstMs}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    scannerBurstMs: Math.max(20, Math.min(1000, Number(e.target.value) || 120)),
                  })
                }
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sc-tone">
                Tono al escanear
              </label>
              <div className="flex gap-2">
                <select
                  id="sc-tone"
                  value={draft.scanTone}
                  onChange={(e) => setDraft({ ...draft, scanTone: e.target.value as ScanToneSound })}
                  className="flex-1 min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  {(Object.keys(SCAN_TONE_LABELS) as ScanToneSound[]).map((t) => (
                    <option key={t} value={t}>
                      {SCAN_TONE_LABELS[t]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    playScanTone(draft.scanTone, draft.soundVolume);
                    triggerScanVibration(draft.vibrateOnScan);
                  }}
                  className="min-h-[42px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Probar</span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sc-vol">
                Volumen ({draft.soundVolume}%)
              </label>
              <input
                id="sc-vol"
                type="range"
                min="0"
                max="100"
                step="5"
                value={draft.soundVolume}
                onChange={(e) => setDraft({ ...draft, soundVolume: Number(e.target.value) })}
                className="w-full mt-2 accent-teal-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-center justify-between gap-3 text-sm text-slate-700 border border-slate-200 rounded-lg px-3 py-2.5 cursor-pointer">
              <span>Agregar directo al ticket</span>
              <input
                type="checkbox"
                checked={draft.scannerAutoAdd}
                onChange={(e) => setDraft({ ...draft, scannerAutoAdd: e.target.checked })}
                className="w-4 h-4 accent-teal-700"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm text-slate-700 border border-slate-200 rounded-lg px-3 py-2.5 cursor-pointer">
              <span>Vibrar al leer (Android)</span>
              <input
                type="checkbox"
                checked={draft.vibrateOnScan}
                onChange={(e) => setDraft({ ...draft, vibrateOnScan: e.target.checked })}
                className="w-4 h-4 accent-teal-700"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60"
          >
            {saving ? 'Guardando...' : 'Guardar ajustes del lector'}
          </button>
        </form>

        {/* Live Barcode Reader Test Pad */}
        <section className="xl:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Prueba de lectura en vivo</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Dispara tu lector USB o Bluetooth aquí (o escribe un código y pulsa Enter) para comprobar la lectura y el tono.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              registerTestScan(testInput, draft.scannerMode === 'serial' ? 'Serial' : 'USB / Bluetooth');
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={testInput}
              onChange={(e) => setTestInput(e.target.value)}
              placeholder="Haz clic y escanea un código..."
              className="flex-1 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-slate-50 font-mono text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            {testInput && (
              <button
                type="button"
                onClick={() => setTestInput('')}
                className="p-2 text-slate-400 hover:text-slate-700"
                aria-label="Limpiar"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </form>

          {lastScan ? (
            <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-4 space-y-1.5">
              <p className="text-xs text-teal-800 font-medium">Última lectura detectada</p>
              <p className="text-lg font-bold font-mono text-slate-900 break-all">{lastScan.code}</p>
              <p className="text-xs text-slate-600">
                Tipo: {detectSymbology(lastScan.code)} · {lastScan.code.length} dígitos ·{' '}
                {lastScan.source} · {lastScan.time}
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
              Esperando lectura de prueba...
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
