import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, increment, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  AlertCircle,
  Barcode,
  Banknote,
  CreditCard,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Smartphone,
  Store,
  Trash2,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { playScanTone, triggerScanVibration } from '../lib/audio';
import {
  buildCategoryList,
  formatMoney,
  formatNumber,
  getCategoryLabel,
  getTodayDateKey,
  makeFolio,
  makeSafeId,
  round2,
} from '../lib/format';

function formatPriceCLP(amount: number, currency = 'CLP'): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const code = (currency || 'CLP').toUpperCase();
  const locale = code === 'CLP' ? 'es-CL' : 'es-MX';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(safe);
  } catch {
    return `$${safe.toLocaleString('es-CL')}`;
  }
}
import {
  PAYMENT_LABELS,
  TAX_ID_LABEL_BY_COUNTRY,
  UNIT_LABELS,
  type Business,
  type BusinessMember,
  type CashSession,
  type CategoryRecord,
  type Customer,
  type PaymentMethod,
  type PaymentTerminal,
  type Product,
  type ProductCategory,
  type Sale,
  type SaleLineItem,
  type TaxDocument,
  type TaxServiceConfig,
  type TerminalTransaction,
  type UserSettings,
} from '../types/pos';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { ReceiptModal } from './ReceiptModal';

interface POSViewProps {
  business: Business;
  member: BusinessMember;
  products: Product[];
  categories?: CategoryRecord[];
  customers?: Customer[];
  terminals?: PaymentTerminal[];
  taxConfig?: TaxServiceConfig | null;
  activeSession: CashSession | null;
  userSettings: UserSettings;
  onGoToCash: () => void;
  onGoToInventory: () => void;
  onGoToCustomers?: () => void;
  onSaleCompleted: (sale: Sale) => void;
}

export function POSView({
  business,
  member,
  products,
  categories = [],
  customers = [],
  terminals = [],
  taxConfig = null,
  activeSession,
  userSettings,
  onGoToCash,
  onGoToInventory,
  onGoToCustomers,
  onSaleCompleted,
}: POSViewProps) {
  const categoryOptions = useMemo(() => buildCategoryList(categories), [categories]);
  const activeTerminals = useMemo(() => terminals.filter((t) => t.active), [terminals]);
  const activeCustomers = useMemo(() => customers.filter((c) => c.active), [customers]);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'todos' | ProductCategory>('todos');
  const [cart, setCart] = useState<SaleLineItem[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('efectivo');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [isDelivery, setIsDelivery] = useState(false);
  const [deliveryFeeInput, setDeliveryFeeInput] = useState('0');
  const [deliveryCustomerName, setDeliveryCustomerName] = useState('');
  const [deliveryCustomerPhone, setDeliveryCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [selectedTerminalId, setSelectedTerminalId] = useState('');
  const [cardAuthCode, setCardAuthCode] = useState('');
  const [cardLast4, setCardLast4] = useState('');
  const [requestTaxInvoice, setRequestTaxInvoice] = useState(Boolean(taxConfig?.enabled && taxConfig?.autoIssueInvoice));
  const [customerTaxId, setCustomerTaxId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [discountInput, setDiscountInput] = useState('0');
  const [amountPaidInput, setAmountPaidInput] = useState('');
  const [notes, setNotes] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'info'; text: string } | null>(null);
  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);
  const [receiptTerminalTx, setReceiptTerminalTx] = useState<TerminalTransaction | null>(null);
  const [receiptTaxDoc, setReceiptTaxDoc] = useState<TaxDocument | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!selectedTerminalId && activeTerminals.length > 0) {
      setSelectedTerminalId(activeTerminals[0].id);
    }
  }, [activeTerminals, selectedTerminalId]);

  useEffect(() => {
    if (taxConfig?.enabled && taxConfig.autoIssueInvoice) {
      setRequestTaxInvoice(true);
    }
  }, [taxConfig?.enabled, taxConfig?.autoIssueInvoice]);

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeProducts.filter((p) => {
      if (selectedCategory !== 'todos' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
      );
    });
  }, [activeProducts, search, selectedCategory]);

  const addProductToCart = (product: Product) => {
    setFeedback(null);
    setCart((prev) => {
      const existingIdx = prev.findIndex((i) => i.productId === product.id);
      if (existingIdx >= 0) {
        const next = [...prev];
        const qty = round2(next[existingIdx].quantity + 1);
        next[existingIdx] = {
          ...next[existingIdx],
          quantity: qty,
          subtotal: round2(qty * next[existingIdx].unitPrice),
        };
        return next;
      }
      return [
        ...prev,
        {
          productId: product.id,
          barcode: product.barcode,
          name: product.name,
          unit: product.unit,
          category: product.category,
          quantity: 1,
          unitPrice: product.salePrice,
          costPrice: product.costPrice,
          subtotal: round2(product.salePrice),
        },
      ];
    });
  };

  const handleBarcodeMatch = (rawCode: string) => {
    let stripped = rawCode.trim();
    if (userSettings.scannerPrefixStrip && stripped.startsWith(userSettings.scannerPrefixStrip)) {
      stripped = stripped.slice(userSettings.scannerPrefixStrip.length);
    }
    const clean = stripped.toLowerCase();
    if (!clean) return false;
    const match = activeProducts.find(
      (p) => p.barcode.toLowerCase() === clean || p.sku.toLowerCase() === clean
    );
    if (match) {
      playScanTone(userSettings.scanTone, userSettings.soundVolume);
      triggerScanVibration(userSettings.vibrateOnScan);
      if (userSettings.scannerAutoAdd) {
        addProductToCart(match);
        setSearch('');
        setFeedback({ type: 'info', text: `Agregado: ${match.name}` });
      } else {
        setSearch(match.barcode || match.name);
        setFeedback({ type: 'info', text: `Encontrado: ${match.name} (toca para agregar)` });
      }
      return true;
    }
    setFeedback({
      type: 'error',
      text: `No se encontró un producto con el código "${stripped}". Puedes darlo de alta en Inventario.`,
    });
    return false;
  };

  // USB / Bluetooth hardware barcode scanner wedge support
  useEffect(() => {
    let buffer = '';
    let lastTime = 0;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    const burstMs = Math.max(20, Math.min(1000, userSettings.scannerBurstMs || 120));
    const suffix = userSettings.scannerSuffix;

    const clearTimer = () => {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (isInput && target !== searchInputRef.current) return;

      const now = Date.now();
      if (now - lastTime > burstMs) {
        buffer = '';
      }
      lastTime = now;

      const isSuffixKey =
        (suffix === 'enter' && e.key === 'Enter') || (suffix === 'tab' && e.key === 'Tab');

      if (isSuffixKey && buffer.length >= 4 && !isInput) {
        e.preventDefault();
        clearTimer();
        handleBarcodeMatch(buffer);
        buffer = '';
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !isInput) {
        buffer += e.key;
        if (suffix === 'ninguno') {
          clearTimer();
          flushTimer = setTimeout(() => {
            if (buffer.length >= 4) {
              handleBarcodeMatch(buffer);
              buffer = '';
            }
          }, burstMs);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimer();
      window.removeEventListener('keydown', onKeyDown);
    };
  });

  const updateCartQty = (productId: string, nextQty: number) => {
    if (nextQty <= 0 || Number.isNaN(nextQty)) {
      setCart((prev) => prev.filter((item) => item.productId !== productId));
      return;
    }
    const cleanQty = round2(nextQty);
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? { ...item, quantity: cleanQty, subtotal: round2(cleanQty * item.unitPrice) }
          : item
      )
    );
  };

  const totals = useMemo(() => {
    const subtotal = round2(cart.reduce((acc, item) => acc + item.subtotal, 0));
    const discount = round2(Math.max(0, Math.min(subtotal, Number(discountInput) || 0)));
    const taxable = Math.max(0, subtotal - discount);
    const taxAmount = round2(taxable * ((business.taxRate || 0) / 100));
    const deliveryFee = isDelivery ? round2(Math.max(0, Number(deliveryFeeInput) || 0)) : 0;
    const total = round2(taxable + taxAmount + deliveryFee);
    const itemCount = round2(cart.reduce((acc, item) => acc + item.quantity, 0));
    return { subtotal, discount, taxAmount, deliveryFee, total, itemCount };
  }, [cart, discountInput, business.taxRate, isDelivery, deliveryFeeInput]);

  const paidAmount = useMemo(() => {
    if (paymentMethod !== 'efectivo' && !amountPaidInput) return totals.total;
    const parsed = Number(amountPaidInput);
    if (!amountPaidInput || Number.isNaN(parsed)) return totals.total;
    return round2(Math.max(0, parsed));
  }, [amountPaidInput, paymentMethod, totals.total]);

  const changeAmount = round2(Math.max(0, paidAmount - totals.total));

  const toggleCartWholesale = (productId: string) => {
    const product = activeProducts.find((p) => p.id === productId);
    if (!product || !(product.wholesalePrice && product.wholesalePrice > 0)) return;
    setCart((prev) =>
      prev.map((item) => {
        if (item.productId !== productId) return item;
        const usingWholesale = item.unitPrice === product.wholesalePrice;
        const nextPrice = usingWholesale ? product.salePrice : (product.wholesalePrice || product.salePrice);
        return {
          ...item,
          unitPrice: nextPrice,
          subtotal: round2(item.quantity * nextPrice),
        };
      })
    );
  };

  const selectedCustomer = useMemo(
    () => activeCustomers.find((c) => c.id === selectedCustomerId) || null,
    [activeCustomers, selectedCustomerId]
  );

  async function handleCheckout() {
    if (cart.length === 0) return;
    if (paymentMethod === 'fiado' && !selectedCustomer) {
      setFeedback({ type: 'error', text: 'Selecciona un cliente para registrar la venta como Fiado.' });
      return;
    }
    if (paymentMethod === 'efectivo' && amountPaidInput && Number(amountPaidInput) < totals.total) {
      setFeedback({ type: 'error', text: 'El monto recibido es menor al total a cobrar.' });
      return;
    }

    setProcessing(true);
    setFeedback(null);

    const saleId = makeSafeId('sale');
    const folio = makeFolio();
    const dateKey = getTodayDateKey();

    const salePayload = {
      businessId: business.id,
      folio,
      cashSessionId: activeSession?.id || '',
      cashierUid: member.uid,
      cashierName: member.displayName,
      paymentMethod,
      customerId: selectedCustomer?.id || '',
      customerName: selectedCustomer?.name || '',
      customerPhone: selectedCustomer?.phone || '',
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      discountAmount: totals.discount,
      total: totals.total,
      amountPaid: paymentMethod === 'fiado' ? 0 : paidAmount,
      changeAmount: paymentMethod === 'fiado' ? 0 : changeAmount,
      itemCount: totals.itemCount,
      items: cart,
      notes: notes.trim().slice(0, 240),
      isDelivery,
      deliveryFee: totals.deliveryFee,
      deliveryAddress: isDelivery ? (deliveryAddress.trim() || selectedCustomer?.address || '').slice(0, 240) : '',
      deliveryCustomerName: isDelivery ? (deliveryCustomerName.trim() || selectedCustomer?.name || '').slice(0, 120) : '',
      deliveryCustomerPhone: isDelivery ? (deliveryCustomerPhone.trim() || selectedCustomer?.phone || '').slice(0, 40) : '',
      status: 'completada' as const,
      dateKey,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'businesses', business.id, 'sales', saleId), salePayload);

      cart.forEach((item) => {
        const prodRef = doc(db, 'businesses', business.id, 'products', item.productId);
        batch.update(prodRef, {
          stock: increment(-item.quantity),
          updatedAt: serverTimestamp(),
        });
      });

      if (selectedCustomer) {
        const custRef = doc(db, 'businesses', business.id, 'customers', selectedCustomer.id);
        const custUpdates: Record<string, unknown> = {
          totalPurchases: increment(totals.total),
          purchaseCount: increment(1),
          updatedAt: serverTimestamp(),
        };
        if (paymentMethod === 'fiado') {
          custUpdates.pendingBalance = increment(totals.total);
        }
        batch.update(custRef, custUpdates);
      }

      if (activeSession) {
        const sessionRef = doc(db, 'businesses', business.id, 'cashSessions', activeSession.id);
        const sessionUpdates: Record<string, unknown> = {
          totalSalesCount: increment(1),
          updatedAt: serverTimestamp(),
        };
        if (paymentMethod === 'efectivo') {
          sessionUpdates.totalSalesCash = increment(totals.total);
          sessionUpdates.expectedCash = increment(totals.total);
        } else if (paymentMethod === 'tarjeta') {
          sessionUpdates.totalSalesCard = increment(totals.total);
        } else if (paymentMethod === 'transferencia') {
          sessionUpdates.totalSalesTransfer = increment(totals.total);
        } else if (paymentMethod === 'fiado') {
          sessionUpdates.totalSalesFiado = increment(totals.total);
        } else {
          sessionUpdates.totalSalesCash = increment(totals.total);
          sessionUpdates.expectedCash = increment(totals.total);
        }
        batch.update(sessionRef, sessionUpdates);
      }

      const selectedTerminal =
        paymentMethod === 'tarjeta'
          ? activeTerminals.find((t) => t.id === selectedTerminalId) || activeTerminals[0] || null
          : null;

      let createdTerminalTx: TerminalTransaction | null = null;
      if (selectedTerminal && selectedTerminal.autoSyncSales) {
        const txId = makeSafeId('ttx');
        const txPayload = {
          businessId: business.id,
          terminalId: selectedTerminal.id,
          terminalName: selectedTerminal.name,
          provider: selectedTerminal.provider,
          saleId,
          folio,
          amount: totals.total,
          currency: business.currency,
          status: (cardAuthCode.trim() ? 'aprobado' : 'pendiente_sync') as TerminalTransaction['status'],
          authCode: cardAuthCode.trim().slice(0, 40),
          cardLast4: cardLast4.replace(/\D/g, '').slice(0, 4),
          cardBrand: '',
          createdBy: member.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        batch.set(doc(db, 'businesses', business.id, 'terminalTransactions', txId), txPayload);
        createdTerminalTx = { id: txId, ...txPayload, createdAt: new Date(), updatedAt: new Date() };
      }

      let createdTaxDoc: TaxDocument | null = null;
      if (taxConfig?.enabled && requestTaxInvoice) {
        const taxDocId = makeSafeId('taxd');
        const taxPayload = {
          businessId: business.id,
          saleId,
          folio,
          series: (taxConfig.invoiceSeries || 'FA').toUpperCase().slice(0, 16),
          authority: taxConfig.authority,
          environment: taxConfig.environment,
          customerTaxId: customerTaxId.trim().toUpperCase().slice(0, 40),
          customerName: customerName.trim().slice(0, 160),
          customerEmail: customerEmail.trim().slice(0, 160),
          subtotal: totals.subtotal,
          taxAmount: totals.taxAmount,
          total: totals.total,
          currency: business.currency,
          status: 'pendiente_envio' as const,
          externalUuid: '',
          notes: notes.trim().slice(0, 240),
          dateKey,
          createdBy: member.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        batch.set(doc(db, 'businesses', business.id, 'taxDocuments', taxDocId), taxPayload);
        createdTaxDoc = { id: taxDocId, ...taxPayload, createdAt: new Date(), updatedAt: new Date() };
      }

      await batch.commit();

      const createdSale: Sale = {
        id: saleId,
        ...salePayload,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      setReceiptTerminalTx(createdTerminalTx);
      setReceiptTaxDoc(createdTaxDoc);
      setReceiptSale(createdSale);
      onSaleCompleted(createdSale);
      setCart([]);
      setDiscountInput('0');
      setAmountPaidInput('');
      setCardAuthCode('');
      setCardLast4('');
      setCustomerTaxId('');
      setCustomerName('');
      setCustomerEmail('');
      setRequestTaxInvoice(Boolean(taxConfig?.enabled && taxConfig?.autoIssueInvoice));
      setIsDelivery(false);
      setSelectedCustomerId('');
      setDeliveryFeeInput('0');
      setDeliveryCustomerName('');
      setDeliveryCustomerPhone('');
      setDeliveryAddress('');
      setNotes('');
      setMobileCartOpen(false);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/sales/${saleId}`);
      } catch {
        setFeedback({
          type: 'error',
          text: 'No se pudo registrar la venta. Verifica tus permisos o si tu sesión está activa.',
        });
      }
    } finally {
      setProcessing(false);
    }
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = search.trim();
    if (!q) return;
    if (handleBarcodeMatch(q)) return;
    if (filteredProducts.length === 1) {
      addProductToCart(filteredProducts[0]);
      setSearch('');
    }
  }

  const renderCartPanel = () => (
    <div className="flex flex-col h-full bg-white">
      <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Ticket actual</h2>
          <p className="text-xs text-slate-500 tabular-nums">
            {totals.itemCount} {totals.itemCount === 1 ? 'artículo' : 'artículos'}
            {activeSession ? ' · Caja abierta' : ' · Sin turno de caja'}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {cart.length > 0 && (
            <button
              type="button"
              onClick={() => setCart([])}
              className="px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md"
            >
              Vaciar
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileCartOpen(false)}
            className="lg:hidden min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            aria-label="Cerrar ticket"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 px-4">
        {cart.length === 0 ? (
          <div className="py-12 text-center">
            <ShoppingCart className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
            <p className="text-sm font-medium text-slate-700">Tu ticket está vacío</p>
            <p className="text-xs text-slate-500 mt-1">
              Toca un producto o escanea un código de barras para empezar.
            </p>
          </div>
        ) : (
          cart.map((item) => (
            <div key={item.productId} className="py-3 flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">{item.name}</p>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {formatMoney(item.unitPrice, business.currency)} / {UNIT_LABELS[item.unit]}
                  </p>
                </div>
                <p className="text-sm font-semibold font-mono tabular-nums text-slate-900 shrink-0">
                  {formatMoney(item.subtotal, business.currency)}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center border border-slate-200 rounded-lg overflow-hidden">
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.productId, item.quantity - 1)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-700 hover:bg-slate-100"
                    aria-label="Disminuir cantidad"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="number"
                    step={item.unit === 'kg' || item.unit === 'lt' || item.unit === 'mt' ? '0.1' : item.unit === 'gr' ? '10' : '1'}
                    min="0.01"
                    value={item.quantity}
                    onChange={(e) => updateCartQty(item.productId, Number(e.target.value))}
                    className="w-14 text-center text-xs font-mono tabular-nums text-slate-900 focus:outline-none"
                    aria-label="Cantidad"
                  />
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.productId, item.quantity + 1)}
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-700 hover:bg-slate-100"
                    aria-label="Aumentar cantidad"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                {(() => {
                  const prod = activeProducts.find((p) => p.id === item.productId);
                  if (!prod || !(prod.wholesalePrice && prod.wholesalePrice > 0)) return null;
                  const isWholesale = item.unitPrice === prod.wholesalePrice;
                  return (
                    <button
                      type="button"
                      onClick={() => toggleCartWholesale(item.productId)}
                      className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
                        isWholesale
                          ? 'border-teal-700 bg-teal-50 text-teal-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {isWholesale ? 'Mayorista' : 'Oferta'}
                    </button>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => updateCartQty(item.productId, 0)}
                  className="p-2 text-slate-400 hover:text-red-700 rounded-md"
                  aria-label="Quitar artículo"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Checkout Footer */}
      <div className="border-t border-slate-200 p-4 space-y-3 bg-slate-50/70">
        <div>
          <span className="block text-xs font-medium text-slate-600 mb-1.5">Método de pago</span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {(
              [
                { id: 'efectivo', icon: Banknote },
                { id: 'tarjeta', icon: CreditCard },
                { id: 'transferencia', icon: Smartphone },
                { id: 'fiado', icon: UserCheck },
              ] as const
            ).map(({ id, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setPaymentMethod(id)}
                className={`min-h-[40px] px-2 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                  paymentMethod === id
                    ? 'border-teal-700 bg-teal-50 text-teal-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{PAYMENT_LABELS[id]}</span>
              </button>
            ))}
          </div>
          {paymentMethod === 'fiado' && (
            <div className="mt-2 space-y-1.5 rounded-lg border border-amber-200 bg-amber-50/70 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-amber-900" htmlFor="pos-customer">
                  Cliente para fiado *
                </label>
                {onGoToCustomers && (
                  <button
                    type="button"
                    onClick={onGoToCustomers}
                    className="text-[11px] font-semibold text-teal-800 underline underline-offset-2"
                  >
                    Gestionar clientes
                  </button>
                )}
              </div>
              <select
                id="pos-customer"
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="w-full min-h-[36px] px-2.5 rounded-md border border-amber-300 bg-white text-xs text-slate-800"
              >
                <option value="">Selecciona un cliente...</option>
                {activeCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.pendingBalance > 0
                      ? ` (Debe ${formatMoney(c.pendingBalance, business.currency)})`
                      : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1" htmlFor="pos-discount">
              Descuento ({business.currency})
            </label>
            <input
              id="pos-discount"
              type="number"
              min="0"
              step="0.5"
              value={discountInput}
              onChange={(e) => setDiscountInput(e.target.value)}
              className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
          {paymentMethod === 'efectivo' && (
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1" htmlFor="pos-paid">
                Recibido ({business.currency})
              </label>
              <input
                id="pos-paid"
                type="number"
                min="0"
                step="0.5"
                placeholder={totals.total.toFixed(2)}
                value={amountPaidInput}
                onChange={(e) => setAmountPaidInput(e.target.value)}
                className="w-full min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          )}
        </div>

        {paymentMethod === 'efectivo' && totals.total > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setAmountPaidInput(totals.total.toFixed(2))}
              className="px-2.5 py-1 text-[11px] font-mono font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            >
              Exacto
            </button>
            {[50, 100, 200, 500, 1000].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setAmountPaidInput(String(amt))}
                className="px-2.5 py-1 text-[11px] font-mono font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
              >
                ${amt}
              </button>
            ))}
          </div>
        )}

        {paymentMethod === 'tarjeta' && activeTerminals.length > 0 && (
          <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5">
            <label className="block text-[11px] font-medium text-slate-600" htmlFor="pos-term">
              Terminal de pago
            </label>
            <select
              id="pos-term"
              value={selectedTerminalId}
              onChange={(e) => setSelectedTerminalId(e.target.value)}
              className="w-full min-h-[36px] px-2 rounded-md border border-slate-300 bg-white text-xs text-slate-800"
            >
              {activeTerminals.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                maxLength={40}
                value={cardAuthCode}
                onChange={(e) => setCardAuthCode(e.target.value)}
                placeholder="Cód. autorización"
                className="w-full min-h-[34px] px-2 rounded-md border border-slate-200 text-xs font-mono"
              />
              <input
                type="text"
                maxLength={4}
                value={cardLast4}
                onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="Últimos 4 dígitos"
                className="w-full min-h-[34px] px-2 rounded-md border border-slate-200 text-xs font-mono"
              />
            </div>
          </div>
        )}

        {taxConfig?.enabled && (
          <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5">
            <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <span>Registrar para factura ({taxConfig.authority})</span>
              <input
                type="checkbox"
                checked={requestTaxInvoice}
                onChange={(e) => setRequestTaxInvoice(e.target.checked)}
                className="w-4 h-4 accent-teal-700"
              />
            </label>
            {requestTaxInvoice && (
              <div className="space-y-1.5 pt-1">
                <input
                  type="text"
                  maxLength={40}
                  value={customerTaxId}
                  onChange={(e) => setCustomerTaxId(e.target.value.toUpperCase())}
                  placeholder={`${TAX_ID_LABEL_BY_COUNTRY[taxConfig.country]} receptor (opcional)`}
                  className="w-full min-h-[32px] px-2 rounded-md border border-slate-200 text-xs font-mono uppercase"
                />
                <input
                  type="text"
                  maxLength={160}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Razón social / Nombre (opcional)"
                  className="w-full min-h-[32px] px-2 rounded-md border border-slate-200 text-xs"
                />
                <input
                  type="email"
                  maxLength={160}
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="Correo para factura (opcional)"
                  className="w-full min-h-[32px] px-2 rounded-md border border-slate-200 text-xs"
                />
              </div>
            )}
          </div>
        )}

        {/* Delivery vs Mostrador selector */}
        <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setIsDelivery(false)}
              className={`min-h-[34px] px-2 rounded-md border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                !isDelivery
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Store className="w-3.5 h-3.5" />
              <span>Mostrador</span>
            </button>
            <button
              type="button"
              onClick={() => setIsDelivery(true)}
              className={`min-h-[34px] px-2 rounded-md border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                isDelivery
                  ? 'border-teal-700 bg-teal-50 text-teal-900'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Truck className="w-3.5 h-3.5" />
              <span>Delivery</span>
            </button>
          </div>
          {isDelivery && (
            <div className="space-y-1.5 pt-1">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-0.5" htmlFor="pos-delivery-fee">
                  Costo del delivery ({business.currency})
                </label>
                <input
                  id="pos-delivery-fee"
                  type="number"
                  min="0"
                  step="0.5"
                  value={deliveryFeeInput}
                  onChange={(e) => setDeliveryFeeInput(e.target.value)}
                  className="w-full min-h-[36px] px-2.5 rounded-md border border-slate-300 text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  maxLength={120}
                  value={deliveryCustomerName}
                  onChange={(e) => setDeliveryCustomerName(e.target.value)}
                  placeholder="Cliente (opcional)"
                  className="w-full min-h-[32px] px-2 rounded-md border border-slate-200 text-xs"
                />
                <input
                  type="tel"
                  maxLength={40}
                  value={deliveryCustomerPhone}
                  onChange={(e) => setDeliveryCustomerPhone(e.target.value)}
                  placeholder="Teléfono (opcional)"
                  className="w-full min-h-[32px] px-2 rounded-md border border-slate-200 text-xs"
                />
              </div>
              <input
                type="text"
                maxLength={240}
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="Dirección de entrega (opcional)"
                className="w-full min-h-[32px] px-2 rounded-md border border-slate-200 text-xs"
              />
            </div>
          )}
        </div>

        <input
          type="text"
          maxLength={240}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Nota opcional del ticket..."
          className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
        />

        <div className="pt-2 border-t border-slate-200 space-y-1 text-xs">
          <div className="flex justify-between text-slate-600 tabular-nums">
            <span>Subtotal</span>
            <span className="font-mono">{formatMoney(totals.subtotal, business.currency)}</span>
          </div>
          {totals.discount > 0 && (
            <div className="flex justify-between text-slate-600 tabular-nums">
              <span>Descuento</span>
              <span className="font-mono">-{formatMoney(totals.discount, business.currency)}</span>
            </div>
          )}
          {totals.taxAmount > 0 && (
            <div className="flex justify-between text-slate-600 tabular-nums">
              <span>Impuesto ({business.taxRate}%)</span>
              <span className="font-mono">{formatMoney(totals.taxAmount, business.currency)}</span>
            </div>
          )}
          {isDelivery && (
            <div className="flex justify-between text-slate-600 tabular-nums">
              <span>Delivery</span>
              <span className="font-mono">{formatMoney(totals.deliveryFee, business.currency)}</span>
            </div>
          )}
          <div className="flex justify-between items-baseline text-slate-900 pt-1">
            <span className="text-sm font-semibold">Total</span>
            <span className="text-xl font-bold font-mono tabular-nums">
              {formatMoney(totals.total, business.currency)}
            </span>
          </div>
          {paymentMethod === 'efectivo' && amountPaidInput && Number(amountPaidInput) >= totals.total && (
            <div className="flex justify-between text-teal-800 font-semibold tabular-nums">
              <span>Cambio</span>
              <span className="font-mono">{formatMoney(changeAmount, business.currency)}</span>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={cart.length === 0 || processing}
          onClick={() => void handleCheckout()}
          className="w-full min-h-[48px] rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 transition-colors disabled:opacity-50"
        >
          {processing
            ? 'Registrando venta...'
            : `Cobrar ${formatMoney(totals.total, business.currency)}`}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
      {/* Left: Catalog + Scanner */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {!activeSession && (
          <div className="mx-4 mt-4 px-4 py-2.5 rounded-lg bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>La caja aún no está abierta. Abre tu turno para llevar el arqueo exacto.</span>
            </div>
            <button
              type="button"
              onClick={onGoToCash}
              className="font-semibold underline underline-offset-2 hover:text-amber-950 whitespace-nowrap"
            >
              Abrir caja
            </button>
          </div>
        )}

        {/* Search & Barcode bar */}
        <div className="p-4 border-b border-slate-200 bg-white space-y-3">
          <form onSubmit={handleSearchSubmit} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar producto o escanear código de barras..."
                className="w-full min-h-[44px] pl-9 pr-3 rounded-lg border border-slate-300 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="min-h-[44px] px-4 rounded-lg bg-slate-900 text-white text-sm font-medium inline-flex items-center gap-2 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Barcode className="w-4 h-4" />
              <span className="hidden sm:inline">Escanear</span>
            </button>
          </form>

          {/* Category segmented filter */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('todos')}
              className={`min-h-[34px] px-3 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                selectedCategory === 'todos'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Todos
            </button>
            {categoryOptions.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`min-h-[34px] px-3 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedCategory === cat.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {feedback && (
            <div
              className={`rounded-lg px-3 py-2 text-xs flex items-center justify-between gap-2 ${
                feedback.type === 'error'
                  ? 'bg-red-50 border border-red-200 text-red-800'
                  : 'bg-teal-50 border border-teal-200 text-teal-900'
              }`}
            >
              <span>{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="text-current opacity-70 hover:opacity-100"
                aria-label="Cerrar aviso"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Product List (Compact Rows) */}
        <div className="flex-1 overflow-y-auto px-3 py-2.5 sm:p-4 pb-36 lg:pb-6">
          {activeProducts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-md mx-auto mt-6">
              <Barcode className="w-9 h-9 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-semibold text-slate-900">Aún no hay productos</h3>
              <p className="mt-1.5 text-sm text-slate-600">
                Registra tus productos o carga un catálogo inicial de abarrotes y ferretería desde la sección de Inventario.
              </p>
              <button
                type="button"
                onClick={onGoToInventory}
                className="mt-4 min-h-[42px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800"
              >
                Ir a Inventario
              </button>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No hay productos que coincidan con tu búsqueda.
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-[8px] overflow-hidden divide-y divide-slate-200">
              {filteredProducts.map((product) => {
                const isLow = product.stock <= product.minStock && product.stock > 0;
                const isOut = product.stock <= 0;
                const inCart = cart.find((c) => c.productId === product.id);
                const categoryName = getCategoryLabel(product.category, categories);
                const codeLabel = product.barcode || product.sku || 'Sin código';
                return (
                  <div
                    key={product.id}
                    className={`min-h-[56px] max-h-[64px] px-[12px] py-[8px] rounded-[8px] flex items-center justify-between gap-2.5 transition-colors ${
                      inCart ? 'bg-teal-50/50' : 'bg-white hover:bg-slate-50/80'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => addProductToCart(product)}
                      className="flex-1 min-w-0 text-left focus:outline-none"
                    >
                      <p className="text-[14px] font-semibold text-slate-900 leading-tight truncate">
                        {product.name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 leading-tight truncate tabular-nums">
                        <span>{categoryName}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono">{codeLabel}</span>
                        <span aria-hidden="true"> · </span>
                        <span
                          className={
                            isOut
                              ? 'text-red-700 font-medium'
                              : isLow
                              ? 'text-amber-700 font-medium'
                              : 'text-slate-500'
                          }
                        >
                          {isOut
                            ? 'Agotado'
                            : isLow
                            ? `Bajo ${formatNumber(product.stock)} ${UNIT_LABELS[product.unit]}`
                            : `Stock ${formatNumber(product.stock)} ${UNIT_LABELS[product.unit]}`}
                        </span>
                      </p>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[14px] font-bold font-mono tabular-nums text-slate-900 whitespace-nowrap">
                        {formatPriceCLP(product.salePrice, business.currency)}
                      </span>

                      {inCart ? (
                        <div className="inline-flex items-center border border-teal-600/40 bg-white rounded-[8px] overflow-hidden shrink-0">
                          <button
                            type="button"
                            onClick={() => updateCartQty(product.id, inCart.quantity - 1)}
                            className="w-7 h-7 flex items-center justify-center text-slate-700 hover:bg-slate-100"
                            aria-label={`Quitar uno de ${product.name}`}
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="min-w-[24px] px-1 text-center text-xs font-bold font-mono tabular-nums text-teal-800">
                            {formatNumber(inCart.quantity)}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(product.id, inCart.quantity + 1)}
                            className="w-7 h-7 flex items-center justify-center text-teal-700 hover:bg-teal-50"
                            aria-label={`Agregar uno más de ${product.name}`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => addProductToCart(product)}
                          className="w-8 h-8 rounded-[8px] bg-teal-700 text-white hover:bg-teal-800 inline-flex items-center justify-center shrink-0 transition-colors"
                          aria-label={`Agregar ${product.name}`}
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right: Desktop Cart Sidebar */}
      <aside className="hidden lg:flex lg:w-[370px] xl:w-[400px] border-l border-slate-200 flex-col min-h-0">
        {renderCartPanel()}
      </aside>

      {/* Mobile Fixed Bottom Checkout Bar (above bottom tab bar) */}
      {!mobileCartOpen && (
        <div className="lg:hidden fixed bottom-16 left-0 right-0 z-30 bg-white border-t border-slate-200 px-3 py-2 shadow-[0_-2px_10px_rgba(15,23,42,0.06)] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              if (cart.length > 0) setMobileCartOpen(true);
            }}
            className="min-w-0 text-left flex-1 focus:outline-none"
          >
            <span className="block text-[11px] text-slate-500 leading-tight tabular-nums">
              {cart.length > 0
                ? `Total · ${formatNumber(totals.itemCount)} ${totals.itemCount === 1 ? 'artículo' : 'artículos'} · Ver ticket`
                : 'Total del ticket'}
            </span>
            <span className="block text-base font-bold font-mono tabular-nums text-slate-900 leading-tight">
              {business.currency.toUpperCase() === 'CLP'
                ? formatPriceCLP(totals.total, business.currency)
                : formatMoney(totals.total, business.currency)}
            </span>
          </button>

          <button
            type="button"
            disabled={cart.length === 0 || processing}
            onClick={() => setMobileCartOpen(true)}
            className="min-h-[42px] px-5 rounded-[8px] bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-45 shrink-0 inline-flex items-center gap-1.5 transition-colors"
          >
            <ShoppingCart className="w-4 h-4 shrink-0" />
            <span>Cobrar</span>
          </button>
        </div>
      )}

      {/* Mobile Cart Sheet */}
      {mobileCartOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-slate-900/50 flex flex-col justify-end">
          <div className="h-[88vh] bg-white rounded-t-2xl overflow-hidden flex flex-col">
            {renderCartPanel()}
          </div>
        </div>
      )}

      {scannerOpen && (
        <BarcodeScannerModal
          scanTone={userSettings.scanTone}
          soundVolume={userSettings.soundVolume}
          vibrateOnScan={userSettings.vibrateOnScan}
          onDetected={(code) => {
            setScannerOpen(false);
            handleBarcodeMatch(code);
          }}
          onClose={() => setScannerOpen(false)}
        />
      )}

      {receiptSale && (
        <ReceiptModal
          business={business}
          sale={receiptSale}
          settings={userSettings}
          taxConfig={taxConfig}
          taxDoc={receiptTaxDoc}
          terminalTx={receiptTerminalTx}
          onClose={() => {
            setReceiptSale(null);
            setReceiptTaxDoc(null);
            setReceiptTerminalTx(null);
          }}
        />
      )}
    </div>
  );
}
