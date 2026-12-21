import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Bluetooth,
  Download,
  FileCode2,
  MessageCircle,
  Printer,
  X,
} from 'lucide-react';
import { playPrintTone } from '../lib/audio';
import { formatDateTime, formatMoney } from '../lib/format';
import {
  buildWhatsAppHref,
  buildWhatsAppReceiptText,
  downloadReceiptAsPng,
  getReceiptColumns,
} from '../lib/receiptShare';
import {
  buildRawBtHref,
  downloadEscPosReceiptBin,
  executeSilentOrBrowserPrint,
  getRecommendedPrintAdapter,
} from '../lib/thermalPrintAdapter';
import {
  DEFAULT_USER_SETTINGS,
  PAYMENT_LABELS,
  TAX_ID_LABEL_BY_COUNTRY,
  UNIT_LABELS,
  type Business,
  type Sale,
  type TaxDocument,
  type TaxServiceConfig,
  type TerminalTransaction,
  type UserSettings,
} from '../types/pos';

interface ReceiptModalProps {
  business: Business;
  sale: Sale;
  settings?: UserSettings;
  taxConfig?: TaxServiceConfig | null;
  taxDoc?: TaxDocument | null;
  terminalTx?: TerminalTransaction | null;
  onCancelSale?: () => void;
  onClose: () => void;
}

function BarcodeStrip({ value }: { value: string }) {
  const bars = value.split('').flatMap((ch, idx) => {
    const code = ch.charCodeAt(0);
    return [
      { w: (code % 3) + 1, dark: true, k: `${idx}-a` },
      { w: ((code >> 1) % 2) + 1, dark: false, k: `${idx}-b` },
      { w: ((code >> 2) % 2) + 1, dark: true, k: `${idx}-c` },
    ];
  });
  return (
    <div className="flex flex-col items-center pt-2">
      <div className="flex items-stretch h-8" aria-hidden="true">
        {bars.slice(0, 42).map((b) => (
          <div
            key={b.k}
            style={{
              width: `${b.w}px`,
              backgroundColor: b.dark ? '#000000' : 'transparent',
            }}
          />
        ))}
      </div>
      <span className="text-[9px] tracking-widest mt-0.5">{value}</span>
    </div>
  );
}

export function getReceiptStyleClasses(settings: UserSettings) {
  const widthStyle =
    settings.paperSize === '58mm'
      ? 'max-w-[220px]'
      : settings.paperSize === '80mm'
      ? 'max-w-[300px]'
      : settings.paperSize === 'etiqueta_50x25'
      ? 'max-w-[200px]'
      : 'max-w-[460px]';

  const fontSizeStyle =
    settings.fontSize === 'pequeno'
      ? 'text-[9px]'
      : settings.fontSize === 'normal'
      ? 'text-[11px]'
      : settings.fontSize === 'grande'
      ? 'text-[13px]'
      : 'text-[15px]';

  const fontFamilyStyle = settings.fontFamily === 'sans' ? 'font-sans' : 'font-mono';

  const toneStyle =
    settings.printTone === 'suave'
      ? 'text-slate-600'
      : settings.printTone === 'normal'
      ? 'text-slate-900'
      : settings.printTone === 'oscuro'
      ? 'text-black contrast-125'
      : 'text-black font-semibold contrast-150';

  const boldStyle = settings.boldAll ? 'font-bold' : '';

  return { widthStyle, fontSizeStyle, fontFamilyStyle, toneStyle, boldStyle };
}

export function ReceiptModal({
  business,
  sale,
  settings,
  taxConfig,
  taxDoc,
  terminalTx,
  onCancelSale,
  onClose,
}: ReceiptModalProps) {
  const cfg = settings || DEFAULT_USER_SETTINGS(sale.cashierUid, business.id);
  const { widthStyle, fontSizeStyle, fontFamilyStyle, toneStyle, boldStyle } =
    getReceiptStyleClasses(cfg);

  const cols = getReceiptColumns(cfg.paperSize);
  const activeAdapter = getRecommendedPrintAdapter();
  const [printNotice, setPrintNotice] = useState<{ message: string; isWarning: boolean } | null>(
    null
  );
  const [printing, setPrinting] = useState(false);

  const printJob = useMemo(
    () => ({
      business,
      sale,
      settings: cfg,
      taxConfig,
      taxDoc,
      terminalTx,
    }),
    [business, sale, cfg, taxConfig, taxDoc, terminalTx]
  );

  const rawBtHref = useMemo(() => buildRawBtHref(printJob), [printJob]);

  const waHref = buildWhatsAppHref(
    sale.customerPhone || sale.deliveryCustomerPhone,
    buildWhatsAppReceiptText(business, sale)
  );

  const handlePrint = async () => {
    playPrintTone(cfg.printToneSound, cfg.soundVolume);
    setPrinting(true);
    setPrintNotice(null);
    try {
      const result = await executeSilentOrBrowserPrint(printJob);
      if (result.adapterId !== 'browser' || result.usedFallback) {
        setPrintNotice({
          message: result.message,
          isWarning: Boolean(result.usedFallback),
        });
      }
    } finally {
      setPrinting(false);
    }
  };

  const handleDownloadImage = () => {
    void downloadReceiptAsPng(business, sale, cfg);
  };

  const handleDownloadEscPos = () => {
    downloadEscPosReceiptBin(printJob);
    setPrintNotice({
      message: `Archivo ESC/POS (${cols} cols) descargado.`,
      isWarning: false,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="no-print flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Ticket de venta</h3>
            <p className="text-[11px] text-slate-500">
              Papel {cfg.paperSize} ({cols} cols) · {cfg.copies} {cfg.copies === 1 ? 'copia' : 'copias'} ·{' '}
              {activeAdapter.isSilent ? activeAdapter.name : `Tono ${cfg.printTone}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Cerrar ticket"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 bg-slate-50 flex justify-center">
          <div
            id="thermal-receipt-print"
            data-paper={cfg.paperSize}
            data-tone={cfg.printTone}
            className={`w-full ${widthStyle} ${fontFamilyStyle} ${fontSizeStyle} ${toneStyle} ${boldStyle} bg-white border border-slate-200 p-4 leading-relaxed`}
          >
            <div className="text-center border-b border-dashed border-slate-400 pb-3">
              {business.logoDataUrl && (
                <img
                  src={business.logoDataUrl}
                  alt={business.name}
                  className="mx-auto mb-2 max-h-14 max-w-[140px] object-contain"
                />
              )}
              <p className="text-[1.2em] font-bold uppercase tracking-tight">
                {business.ticketHeader || business.name}
              </p>
              {cfg.showBusinessMeta && business.address && (
                <p className="mt-0.5 text-[0.88em] opacity-85">{business.address}</p>
              )}
              {cfg.showBusinessMeta && business.phone && (
                <p className="text-[0.88em] opacity-85">Tel: {business.phone}</p>
              )}
              {cfg.showBusinessMeta && taxConfig?.taxId && (
                <p className="text-[0.86em] opacity-85 font-semibold">
                  {TAX_ID_LABEL_BY_COUNTRY[taxConfig.country]}: {taxConfig.taxId}
                </p>
              )}
            </div>

            <div className="py-2.5 border-b border-dashed border-slate-400 space-y-0.5 text-[0.9em]">
              <div className="flex justify-between">
                <span>Folio:</span>
                <span className="font-semibold tabular-nums">{sale.folio}</span>
              </div>
              <div className="flex justify-between">
                <span>Fecha:</span>
                <span>{formatDateTime(sale.createdAt)}</span>
              </div>
              <div className="flex justify-between">
                <span>Atendió:</span>
                <span className="truncate max-w-[160px]">{sale.cashierName}</span>
              </div>
              <div className="flex justify-between">
                <span>Pago:</span>
                <span>{PAYMENT_LABELS[sale.paymentMethod]}</span>
              </div>
              {sale.customerName && (
                <div className="flex justify-between">
                  <span>Cliente:</span>
                  <span className="truncate max-w-[160px]">{sale.customerName}</span>
                </div>
              )}
              {terminalTx && (
                <>
                  <div className="flex justify-between">
                    <span>Terminal:</span>
                    <span className="truncate max-w-[160px]">{terminalTx.terminalName}</span>
                  </div>
                  {(terminalTx.authCode || terminalTx.cardLast4) && (
                    <div className="flex justify-between">
                      <span>Autorización:</span>
                      <span className="tabular-nums">
                        {terminalTx.authCode || 'OK'}
                        {terminalTx.cardLast4 ? ` · ••••${terminalTx.cardLast4}` : ''}
                      </span>
                    </div>
                  )}
                </>
              )}
              {taxDoc && (
                <div className="flex justify-between">
                  <span>Factura ({taxDoc.authority}):</span>
                  <span className="tabular-nums">{taxDoc.series}-{taxDoc.folio}</span>
                </div>
              )}
              {sale.isDelivery && (
                <div className="pt-1 border-t border-dotted border-slate-300 space-y-0.5">
                  <div className="flex justify-between font-bold">
                    <span>Entrega:</span>
                    <span>DELIVERY</span>
                  </div>
                  {sale.deliveryCustomerName && (
                    <p className="text-[0.88em]">Cliente: {sale.deliveryCustomerName}</p>
                  )}
                  {sale.deliveryCustomerPhone && (
                    <p className="text-[0.88em]">Tel: {sale.deliveryCustomerPhone}</p>
                  )}
                  {sale.deliveryAddress && (
                    <p className="text-[0.88em] break-words">Dir: {sale.deliveryAddress}</p>
                  )}
                </div>
              )}
              {sale.status === 'cancelada' && (
                <div className="text-center font-bold text-red-700 pt-1 space-y-0.5">
                  <p>*** TICKET CANCELADO ***</p>
                  {sale.cancelledByName && (
                    <p className="text-[0.82em] font-normal">Por: {sale.cancelledByName}</p>
                  )}
                  {sale.cancelReason && (
                    <p className="text-[0.82em] font-normal">Motivo: {sale.cancelReason}</p>
                  )}
                </div>
              )}
            </div>

            <div className="py-2.5 border-b border-dashed border-slate-400 space-y-2">
              <div className="flex justify-between text-[0.9em] font-bold">
                <span>CANT / ARTÍCULO</span>
                <span>IMPORTE</span>
              </div>
              {sale.items.map((item, idx) => (
                <div key={`${item.productId}-${idx}`}>
                  <div className="flex justify-between gap-2">
                    <span className="flex-1 break-words">{item.name}</span>
                    <span className="tabular-nums shrink-0 font-semibold">
                      {formatMoney(item.subtotal, business.currency)}
                    </span>
                  </div>
                  <p className="text-[0.85em] opacity-75 tabular-nums">
                    {item.quantity} {UNIT_LABELS[item.unit]} x{' '}
                    {formatMoney(item.unitPrice, business.currency)}
                  </p>
                </div>
              ))}
            </div>

            <div className="py-2.5 border-b border-dashed border-slate-400 space-y-1">
              <div className="flex justify-between tabular-nums">
                <span>Subtotal</span>
                <span>{formatMoney(sale.subtotal, business.currency)}</span>
              </div>
              {sale.discountAmount > 0 && (
                <div className="flex justify-between tabular-nums">
                  <span>Descuento</span>
                  <span>-{formatMoney(sale.discountAmount, business.currency)}</span>
                </div>
              )}
              {sale.taxAmount > 0 && (
                <div className="flex justify-between tabular-nums">
                  <span>Impuesto ({business.taxRate}%)</span>
                  <span>{formatMoney(sale.taxAmount, business.currency)}</span>
                </div>
              )}
              {sale.isDelivery && (
                <div className="flex justify-between tabular-nums">
                  <span>Delivery</span>
                  <span>{formatMoney(sale.deliveryFee || 0, business.currency)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-[1.25em] pt-1 border-t border-slate-300 tabular-nums">
                <span>TOTAL</span>
                <span>{formatMoney(sale.total, business.currency)}</span>
              </div>
              {sale.paymentMethod === 'fiado' ? (
                <p className="text-center text-[0.88em] font-semibold text-amber-800 pt-1">
                  Cargado a cuenta corriente (Fiado)
                </p>
              ) : (
                <>
                  <div className="flex justify-between text-[0.9em] tabular-nums pt-0.5">
                    <span>Pagado</span>
                    <span>{formatMoney(sale.amountPaid, business.currency)}</span>
                  </div>
                  {sale.changeAmount > 0 && (
                    <div className="flex justify-between text-[0.9em] tabular-nums">
                      <span>Cambio</span>
                      <span>{formatMoney(sale.changeAmount, business.currency)}</span>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="pt-3 text-center text-[0.9em] space-y-1">
              <p>{business.ticketFooter || '¡Gracias por su compra!'}</p>
              {cfg.showBarcodeFolio && <BarcodeStrip value={sale.folio} />}
              <p className="text-[0.75em] opacity-60 pt-1">Emitido con CajaNube POS</p>
            </div>
          </div>
        </div>

        <div className="no-print p-4 border-t border-slate-200 space-y-2">
          {printNotice && (
            <div
              className={`text-[11px] rounded-lg border px-2.5 py-2 flex items-start gap-2 ${
                printNotice.isWarning
                  ? 'text-amber-900 bg-amber-50 border-amber-300'
                  : 'text-teal-800 bg-teal-50 border-teal-200'
              }`}
            >
              {printNotice.isWarning && (
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
              )}
              <span>{printNotice.message}</span>
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={printing}
              onClick={() => void handlePrint()}
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 transition-colors disabled:opacity-60"
            >
              <Printer className="w-4 h-4" />
              <span>{printing ? 'Imprimiendo...' : activeAdapter.isSilent ? 'Imprimir directo' : 'Imprimir'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadImage}
              className="min-h-[44px] px-3.5 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50"
              title="Descargar comprobante como imagen PNG"
            >
              <Download className="w-4 h-4" />
              <span>Imagen</span>
            </button>
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-3.5 inline-flex items-center justify-center gap-1.5 rounded-lg border border-green-200 bg-green-50 text-green-800 text-xs font-semibold hover:bg-green-100"
              title="Compartir comprobante por WhatsApp"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp</span>
            </a>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleDownloadEscPos}
              className="flex-1 min-h-[38px] px-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-xs font-medium hover:bg-slate-100"
              title="Descargar comandos térmicos ESC/POS para 58 mm / 80 mm"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>ESC/POS (.bin)</span>
            </button>
            <a
              href={rawBtHref}
              className="flex-1 min-h-[38px] px-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-xs font-medium hover:bg-slate-100"
              title="Imprimir por Bluetooth 58 mm en Android vía RawBT"
            >
              <Bluetooth className="w-3.5 h-3.5" />
              <span>Bluetooth RawBT</span>
            </a>
          </div>
          <div className="flex gap-2">
            {onCancelSale && sale.status === 'completada' && (
              <button
                type="button"
                onClick={onCancelSale}
                className="flex-1 min-h-[40px] px-3.5 inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-white text-red-700 text-xs font-semibold hover:bg-red-50"
                title="Cancelar esta venta"
              >
                <Ban className="w-4 h-4" />
                <span>Cancelar venta</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[40px] px-4 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50"
            >
              Listo
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
