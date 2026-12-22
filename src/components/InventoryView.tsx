import React, { useMemo, useRef, useState } from 'react';
import { Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  deleteDoc,
  doc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeftRight,
  Barcode,
  Camera,
  CloudOff,
  FileSpreadsheet,
  FileText,
  Minus,
  Package,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { exportInventoryToExcel, exportInventoryToPDF, exportProductsToCSV } from '../lib/exports';
import {
  buildCategoryList,
  formatDateTime,
  formatMoney,
  formatNumber,
  getCategoryLabel,
  hasRolePermission,
  makeSafeId,
  round2,
  slugifyCategoryId,
} from '../lib/format';
import { getSampleProductsForMode } from '../lib/sampleCatalog';
import {
  findDuplicateProduct,
  formatCorrelativeSku,
  getMaxOrderNumber,
  loadPendingProducts,
  registerProductWithSequence,
  savePendingProducts,
  updatePendingProductItem,
} from '../services/productRegistration';
import {
  STOCK_MOVEMENT_LABELS,
  UNIT_LABELS,
  type Business,
  type BusinessMember,
  type CategoryRecord,
  type Product,
  type ProductCategory,
  type ProductUnit,
  type StockMovement,
  type StockMovementType,
} from '../types/pos';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface InventoryViewProps {
  business: Business;
  member: BusinessMember;
  products: Product[];
  categories: CategoryRecord[];
  stockMovements?: StockMovement[];
  pendingOfflineCount?: number;
  onPendingProductsChanged?: () => void;
}

interface ProductFormState {
  id?: string;
  barcode: string;
  sku: string;
  name: string;
  category: ProductCategory;
  subcategory: string;
  unit: ProductUnit;
  costPrice: string;
  salePrice: string;
  wholesalePrice: string;
  stock: string;
  minStock: string;
  supplier: string;
}

const EMPTY_FORM: ProductFormState = {
  barcode: '',
  sku: '',
  name: '',
  category: 'abarrotes',
  subcategory: '',
  unit: 'pza',
  costPrice: '',
  salePrice: '',
  wholesalePrice: '',
  stock: '0',
  minStock: '5',
  supplier: '',
};

const ALL_UNITS = Object.keys(UNIT_LABELS) as ProductUnit[];

const PRODUCT_CAMERA_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.CODE_128,
];

export function InventoryView({
  business,
  member,
  products,
  categories,
  stockMovements = [],
  pendingOfflineCount = 0,
  onPendingProductsChanged,
}: InventoryViewProps) {
  const canWrite = hasRolePermission(member.role, 'inventory_write');
  const canDelete = hasRolePermission(member.role, 'inventory_delete');

  const categoryList = useMemo(() => buildCategoryList(categories), [categories]);

  const [invTab, setInvTab] = useState<'catalogo' | 'kardex'>('catalogo');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'todos' | ProductCategory>('todos');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [catSaving, setCatSaving] = useState(false);
  const [catError, setCatError] = useState('');
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [scannerTarget, setScannerTarget] = useState<'search' | 'form' | null>(null);
  const [kardexTarget, setKardexTarget] = useState<Product | null>(null);
  const [kardexType, setKardexType] = useState<StockMovementType>('entrada_compra');
  const [kardexQty, setKardexQty] = useState('1');
  const [kardexUnitCost, setKardexUnitCost] = useState('');
  const [kardexSupplier, setKardexSupplier] = useState('');
  const [kardexReason, setKardexReason] = useState('');
  const [kardexSaving, setKardexSaving] = useState(false);
  const [duplicateQty, setDuplicateQty] = useState('1');
  const [addingDuplicateStock, setAddingDuplicateStock] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'todos' && p.category !== categoryFilter) return false;
      if (onlyLowStock && p.stock > p.minStock) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.subcategory || '').toLowerCase().includes(q) ||
        p.supplier.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter, onlyLowStock]);

  const stats = useMemo(() => {
    const totalValue = products.reduce((acc, p) => acc + p.costPrice * Math.max(0, p.stock), 0);
    const lowStock = products.filter((p) => p.stock > 0 && p.stock <= p.minStock).length;
    const outOfStock = products.filter((p) => p.stock <= 0).length;
    return { total: products.length, totalValue, lowStock, outOfStock };
  }, [products]);

  const nextSkuPreview = useMemo(
    () => formatCorrelativeSku(getMaxOrderNumber(products) + 1),
    [products]
  );

  const duplicateMatch = useMemo(() => {
    if (!modalOpen) return null;
    return findDuplicateProduct({
      products,
      barcode: form.barcode,
      sku: form.sku,
      excludeId: form.id,
    });
  }, [modalOpen, products, form.barcode, form.sku, form.id]);

  const editingProduct = useMemo(
    () => (form.id ? products.find((p) => p.id === form.id) || null : null),
    [products, form.id]
  );

  const openCreate = (prefillBarcode = '') => {
    setForm({
      ...EMPTY_FORM,
      barcode: prefillBarcode,
      sku: '',
      category: business.categoryMode === 'ferreteria' ? 'ferreteria' : 'abarrotes',
    });
    setDuplicateQty('1');
    setError('');
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setForm({
      id: p.id,
      barcode: p.barcode,
      sku: p.sku,
      name: p.name,
      category: p.category,
      subcategory: p.subcategory || '',
      unit: p.unit,
      costPrice: String(p.costPrice),
      salePrice: String(p.salePrice),
      wholesalePrice: p.wholesalePrice ? String(p.wholesalePrice) : '',
      stock: String(p.stock),
      minStock: String(p.minStock),
      supplier: p.supplier,
    });
    setDuplicateQty('1');
    setError('');
    setModalOpen(true);
  };

  async function handleDuplicateAddStock() {
    if (!canWrite || !duplicateMatch) return;
    const target = duplicateMatch.product;
    const qty = round2(Math.max(0.01, Number(duplicateQty) || 1));
    setAddingDuplicateStock(true);
    setError('');
    try {
      if (target.pendingSync) {
        updatePendingProductItem(business.id, target.id, (item) => ({
          ...item,
          draft: {
            ...item.draft,
            stock: round2(item.draft.stock + qty),
          },
        }));
        onPendingProductsChanged?.();
      } else {
        await updateDoc(doc(db, 'businesses', business.id, 'products', target.id), {
          stock: increment(qty),
          updatedAt: serverTimestamp(),
        });
      }
      setNotice(
        `Se sumaron +${formatNumber(qty)} ${UNIT_LABELS[target.unit]} a "${target.name}".`
      );
      setModalOpen(false);
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          OperationType.UPDATE,
          `businesses/${business.id}/products/${target.id}`
        );
      } catch {
        setError('No se pudo sumar stock al producto existente.');
      }
    } finally {
      setAddingDuplicateStock(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!canWrite) return;

    const existingDuplicate = findDuplicateProduct({
      products,
      barcode: form.barcode,
      sku: form.sku,
      excludeId: form.id,
    });
    if (existingDuplicate) {
      setError('');
      return;
    }

    const name = form.name.trim();
    if (!name) {
      setError('Ingresa el nombre del producto.');
      return;
    }

    const costPrice = Math.max(0, Number(form.costPrice) || 0);
    const salePrice = Math.max(0, Number(form.salePrice) || 0);
    const wholesalePrice = Math.max(0, Number(form.wholesalePrice) || 0);
    const stock = Number(form.stock) || 0;
    const minStock = Math.max(0, Number(form.minStock) || 0);
    const subcategory = form.subcategory.trim().slice(0, 60);

    setSaving(true);
    setError('');
    try {
      if (form.id) {
        if (editingProduct?.pendingSync) {
          updatePendingProductItem(business.id, form.id, (item) => ({
            ...item,
            draft: {
              barcode: form.barcode.trim().slice(0, 64),
              customSku:
                form.sku.trim() === item.tempSku ? '' : form.sku.trim().slice(0, 40),
              name: name.slice(0, 140),
              category: form.category,
              subcategory,
              unit: form.unit,
              costPrice,
              salePrice,
              wholesalePrice,
              stock,
              minStock,
              supplier: form.supplier.trim().slice(0, 120),
            },
          }));
          onPendingProductsChanged?.();
          setNotice('Producto pendiente actualizado en cola local.');
        } else {
          const ref = doc(db, 'businesses', business.id, 'products', form.id);
          await updateDoc(ref, {
            barcode: form.barcode.trim().slice(0, 64),
            sku: form.sku.trim().slice(0, 40),
            name: name.slice(0, 140),
            category: form.category,
            subcategory,
            unit: form.unit,
            costPrice,
            salePrice,
            wholesalePrice,
            stock,
            minStock,
            supplier: form.supplier.trim().slice(0, 120),
            active: true,
            updatedAt: serverTimestamp(),
          });
          setNotice('Producto actualizado.');
        }
      } else {
        const res = await registerProductWithSequence({
          businessId: business.id,
          uid: member.uid,
          existingMaxOrderNumber: getMaxOrderNumber(products),
          draft: {
            barcode: form.barcode.trim().slice(0, 64),
            customSku: form.sku.trim().slice(0, 40),
            name: name.slice(0, 140),
            category: form.category,
            subcategory,
            unit: form.unit,
            costPrice,
            salePrice,
            wholesalePrice,
            stock,
            minStock,
            supplier: form.supplier.trim().slice(0, 120),
          },
        });

        if (res.mode === 'queued_offline') {
          onPendingProductsChanged?.();
          setNotice(
            `Sin internet: "${name}" guardado en cola local (${res.sku}). Su SKU correlativo se asignará al sincronizar.`
          );
        } else {
          setNotice(
            `Producto agregado al inventario (${res.sku}${res.orderNumber ? ` · Orden #${res.orderNumber}` : ''}).`
          );
        }
      }
      setModalOpen(false);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/products`);
      } catch {
        setError('No se pudo guardar el producto. Verifica tu rol y conexión.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveKardex(e: React.FormEvent) {
    e.preventDefault();
    if (!canWrite || !kardexTarget) return;
    const qty = round2(Number(kardexQty) || 0);
    if (qty <= 0) {
      setError('Ingresa una cantidad mayor a cero.');
      return;
    }

    const isPositive = kardexType === 'entrada_compra' || kardexType === 'ajuste_positivo';
    const prevStock = kardexTarget.stock;
    const nextStock = round2(isPositive ? prevStock + qty : prevStock - qty);
    const unitCost = round2(Math.max(0, Number(kardexUnitCost) || kardexTarget.costPrice));

    setKardexSaving(true);
    setError('');
    try {
      const batch = writeBatch(db);
      const movId = makeSafeId('kdx');
      batch.set(doc(db, 'businesses', business.id, 'stockMovements', movId), {
        businessId: business.id,
        productId: kardexTarget.id,
        productName: kardexTarget.name.slice(0, 140),
        type: kardexType,
        quantity: qty,
        previousStock: prevStock,
        newStock: nextStock,
        unitCost,
        supplier: kardexSupplier.trim().slice(0, 120),
        reason: kardexReason.trim().slice(0, 240),
        createdByUid: member.uid,
        createdByName: member.displayName.slice(0, 100),
        createdAt: serverTimestamp(),
      });

      const prodUpdates: Record<string, unknown> = {
        stock: nextStock,
        updatedAt: serverTimestamp(),
      };
      if (kardexType === 'entrada_compra' && unitCost > 0) {
        prodUpdates.costPrice = unitCost;
      }
      batch.update(doc(db, 'businesses', business.id, 'products', kardexTarget.id), prodUpdates);
      await batch.commit();

      setNotice(
        `${STOCK_MOVEMENT_LABELS[kardexType]} registrada para "${kardexTarget.name}" (${prevStock} → ${nextStock} ${UNIT_LABELS[kardexTarget.unit]}).`
      );
      setKardexTarget(null);
      setKardexQty('1');
      setKardexUnitCost('');
      setKardexSupplier('');
      setKardexReason('');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/stockMovements`);
      } catch {
        setError('No se pudo registrar el movimiento de inventario.');
      }
    } finally {
      setKardexSaving(false);
    }
  }

  async function handleQuickStock(product: Product, delta: number) {
    if (!canWrite) return;
    if (product.pendingSync) {
      updatePendingProductItem(business.id, product.id, (item) => ({
        ...item,
        draft: {
          ...item.draft,
          stock: round2(item.draft.stock + delta),
        },
      }));
      onPendingProductsChanged?.();
      return;
    }
    try {
      await updateDoc(doc(db, 'businesses', business.id, 'products', product.id), {
        stock: increment(delta),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `businesses/${business.id}/products/${product.id}`);
    }
  }

  async function handleDelete(product: Product) {
    if (!canDelete) return;
    if (product.pendingSync) {
      const queue = loadPendingProducts(business.id).filter((q) => q.tempId !== product.id);
      savePendingProducts(business.id, queue);
      onPendingProductsChanged?.();
      setNotice(`Se quitó "${product.name}" de la cola local.`);
      return;
    }
    try {
      await deleteDoc(doc(db, 'businesses', business.id, 'products', product.id));
      setNotice(`Se eliminó "${product.name}".`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `businesses/${business.id}/products/${product.id}`);
    }
  }

  async function handleLoadSampleCatalog() {
    if (!canWrite) return;
    setSeeding(true);
    setError('');
    try {
      const templates = getSampleProductsForMode(business.categoryMode);
      const batch = writeBatch(db);
      templates.forEach((tpl) => {
        const ref = doc(db, 'businesses', business.id, 'products', makeSafeId('prod'));
        batch.set(ref, {
          businessId: business.id,
          ...tpl,
          active: true,
          createdBy: member.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      setNotice(`Se cargaron ${templates.length} productos de ejemplo.`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/products`);
      } catch {
        setError('No se pudo cargar el catálogo de ejemplo.');
      }
    } finally {
      setSeeding(false);
    }
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    const clean = newCatName.trim();
    if (!clean) return;
    const id = slugifyCategoryId(clean);
    setCatSaving(true);
    setCatError('');
    try {
      const existing = categories.find((c) => c.id === id);
      const ref = doc(db, 'businesses', business.id, 'categories', id);
      if (existing) {
        await updateDoc(ref, {
          name: clean.slice(0, 60),
          active: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          businessId: business.id,
          name: clean.slice(0, 60),
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setNewCatName('');
      setNotice(`Categoría "${clean}" guardada.`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/categories/${id}`);
      } catch {
        setCatError('No se pudo guardar la categoría.');
      }
    } finally {
      setCatSaving(false);
    }
  }

  async function handleRenameCategory(catId: string) {
    if (!canWrite) return;
    const clean = editingCatName.trim();
    if (!clean) return;
    setCatSaving(true);
    setCatError('');
    try {
      const existing = categories.find((c) => c.id === catId);
      const ref = doc(db, 'businesses', business.id, 'categories', catId);
      if (existing) {
        await updateDoc(ref, {
          name: clean.slice(0, 60),
          active: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          businessId: business.id,
          name: clean.slice(0, 60),
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setEditingCatId(null);
      setEditingCatName('');
      setNotice(`Categoría actualizada a "${clean}".`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/categories/${catId}`);
      } catch {
        setCatError('No se pudo actualizar la categoría.');
      }
    } finally {
      setCatSaving(false);
    }
  }

  async function handleDeleteCategory(catId: string, catName: string) {
    if (!canWrite || catId === 'otros') return;
    setCatSaving(true);
    setCatError('');
    try {
      const batch = writeBatch(db);
      const existing = categories.find((c) => c.id === catId);
      const catRef = doc(db, 'businesses', business.id, 'categories', catId);
      if (existing) {
        batch.update(catRef, {
          name: existing.name,
          active: false,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(catRef, {
          businessId: business.id,
          name: catName.slice(0, 60),
          active: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // Reassign any products using the deleted category to 'otros'
      const affected = products.filter((p) => p.category === catId);
      affected.forEach((p) => {
        batch.update(doc(db, 'businesses', business.id, 'products', p.id), {
          category: 'otros',
          updatedAt: serverTimestamp(),
        });
      });

      await batch.commit();
      if (categoryFilter === catId) setCategoryFilter('todos');
      setNotice(
        affected.length > 0
          ? `Categoría "${catName}" eliminada (${affected.length} productos movidos a Otros).`
          : `Categoría "${catName}" eliminada.`
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/categories/${catId}`);
      } catch {
        setCatError('No se pudo eliminar la categoría.');
      }
    } finally {
      setCatSaving(false);
    }
  }

  const formMargin = useMemo(() => {
    const cost = Number(form.costPrice) || 0;
    const sale = Number(form.salePrice) || 0;
    if (sale <= 0) return null;
    return (((sale - cost) / sale) * 100).toFixed(1);
  }, [form.costPrice, form.salePrice]);

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl mx-auto w-full pb-24 lg:pb-8">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Inventario de productos</h1>
          <p className="text-sm text-slate-600">
            Abarrotes, ferretería y otros · Códigos de barra, precios y existencias en tiempo real.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-slate-200/70 p-0.5 rounded-lg">
            <button
              type="button"
              onClick={() => setInvTab('catalogo')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                invTab === 'catalogo' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Catálogo
            </button>
            <button
              type="button"
              onClick={() => setInvTab('kardex')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                invTab === 'kardex' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Kardex ({stockMovements.length})
            </button>
          </div>
          <button
            type="button"
            onClick={() => exportProductsToCSV(business, products)}
            className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-slate-600" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => exportInventoryToExcel(business, products)}
            className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => exportInventoryToPDF(business, products)}
            className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5 text-red-700" />
            <span>PDF</span>
          </button>
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => {
                  setCatError('');
                  setCatModalOpen(true);
                }}
                className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 inline-flex items-center gap-1.5"
              >
                <Tags className="w-3.5 h-3.5 text-teal-700" />
                <span>Categorías</span>
              </button>
              <button
                type="button"
                onClick={() => openCreate()}
                className="min-h-[40px] px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Nuevo producto</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 divide-x divide-slate-200">
        <div className="p-4">
          <p className="text-xs text-slate-500">Productos registrados</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatNumber(stats.total, 0)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Valor en costo</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatMoney(stats.totalValue, business.currency)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Stock bajo</p>
          <p className={`mt-1 text-2xl font-bold font-mono tabular-nums ${stats.lowStock > 0 ? 'text-amber-700' : 'text-slate-900'}`}>
            {stats.lowStock}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Agotados</p>
          <p className={`mt-1 text-2xl font-bold font-mono tabular-nums ${stats.outOfStock > 0 ? 'text-red-700' : 'text-slate-900'}`}>
            {stats.outOfStock}
          </p>
        </div>
      </div>

      {pendingOfflineCount > 0 && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 flex items-center gap-2">
          <CloudOff className="w-4 h-4 shrink-0 text-amber-700" />
          <span>
            {pendingOfflineCount}{' '}
            {pendingOfflineCount === 1
              ? 'producto guardado en cola local con SKU temporal.'
              : 'productos guardados en cola local con SKU temporal.'}{' '}
            Su correlativo definitivo se asignará al volver el internet.
          </span>
        </div>
      )}

      {notice && (
        <div className="rounded-lg bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-900 flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Cerrar aviso">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {invTab === 'kardex' ? (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">
              Historial de entradas, compras y mermas (Kardex)
            </h2>
          </div>
          {stockMovements.length === 0 ? (
            <p className="p-8 text-sm text-slate-500 text-center">
              Aún no hay movimientos registrados. Usa el botón de entrada/ajuste en cualquier producto del catálogo.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Fecha</th>
                    <th className="py-3 px-4">Producto</th>
                    <th className="py-3 px-4">Tipo</th>
                    <th className="py-3 px-4 text-right">Cantidad</th>
                    <th className="py-3 px-4 text-right hidden sm:table-cell">Stock Ant. → Nuevo</th>
                    <th className="py-3 px-4 hidden md:table-cell">Proveedor / Motivo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {stockMovements.map((m) => {
                    const isPos = m.type === 'entrada_compra' || m.type === 'ajuste_positivo';
                    return (
                      <tr key={m.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {formatDateTime(m.createdAt)}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900">{m.productName}</td>
                        <td className={`py-3 px-4 text-xs font-medium ${isPos ? 'text-green-700' : 'text-red-700'}`}>
                          {STOCK_MOVEMENT_LABELS[m.type]}
                        </td>
                        <td className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${isPos ? 'text-green-700' : 'text-red-700'}`}>
                          {isPos ? '+' : '-'}{formatNumber(m.quantity)}
                        </td>
                        <td className="py-3 px-4 text-right hidden sm:table-cell font-mono tabular-nums text-xs text-slate-600">
                          {formatNumber(m.previousStock)} → {formatNumber(m.newStock)}
                        </td>
                        <td className="py-3 px-4 hidden md:table-cell text-xs text-slate-500">
                          {[m.supplier, m.reason].filter(Boolean).join(' · ') || m.createdByName}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <>
      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, código de barras, SKU o proveedor..."
            className="w-full min-h-[42px] pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>
        <button
          type="button"
          onClick={() => setScannerTarget('search')}
          className="min-h-[42px] px-3.5 rounded-lg bg-slate-900 text-white text-xs font-medium inline-flex items-center justify-center gap-2 hover:bg-slate-800 whitespace-nowrap"
        >
          <Barcode className="w-4 h-4" />
          <span>Escanear</span>
        </button>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'todos' | ProductCategory)}
          className="min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
        >
          <option value="todos">Todas las categorías</option>
          {categoryList.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setOnlyLowStock((prev) => !prev)}
          className={`min-h-[42px] px-3.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors ${
            onlyLowStock
              ? 'border-amber-600 bg-amber-50 text-amber-900'
              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          Solo stock bajo
        </button>
      </div>

      {/* Empty state with explicit seed option */}
      {products.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <Package className="w-10 h-10 text-slate-300 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900">Tu inventario está vacío</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Agrega tu primer producto con código de barras o carga ejemplos reales de abarrotes, ferretería y papelería para probar de inmediato.
          </p>
          {canWrite && (
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => openCreate()}
                className="min-h-[42px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Agregar producto
              </button>
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleLoadSampleCatalog()}
                className="min-h-[42px] px-4 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 inline-flex items-center gap-2 disabled:opacity-60"
              >
                <Sparkles className="w-4 h-4 text-teal-700" />
                {seeding ? 'Cargando...' : 'Cargar catálogo de ejemplo'}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Producto</th>
                  <th className="py-3 px-4 hidden md:table-cell">Código / SKU</th>
                  <th className="py-3 px-4 hidden sm:table-cell">Categoría</th>
                  <th className="py-3 px-4 text-right hidden lg:table-cell">Costo</th>
                  <th className="py-3 px-4 text-right">Precio</th>
                  <th className="py-3 px-4 text-right">Existencia</th>
                  {canWrite && <th className="py-3 px-4 text-right">Acciones</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                      Sin resultados para los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  filtered.map((p) => {
                    const isOut = p.stock <= 0;
                    const isLow = !isOut && p.stock <= p.minStock;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">{p.name}</p>
                          <p className="text-xs text-slate-500 md:hidden font-mono">
                            {p.barcode || p.sku || 'Sin código'} · {getCategoryLabel(p.category, categories)}
                          </p>
                          {p.supplier && (
                            <p className="text-xs text-slate-400 hidden md:block truncate max-w-[260px]">
                              {p.supplier}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 hidden md:table-cell font-mono text-xs text-slate-600">
                          {p.barcode || '—'}
                          {p.sku && (
                            <span className="block text-slate-400">
                              {p.sku}
                              {p.orderNumber ? ` · #${p.orderNumber}` : ''}
                            </span>
                          )}
                          {p.pendingSync && (
                            <span className="block text-[10px] text-amber-700 font-sans">
                              Pendiente sync (temporal)
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 hidden sm:table-cell text-xs text-slate-600">
                          {getCategoryLabel(p.category, categories)}
                          {p.subcategory && (
                            <span className="block text-[11px] text-slate-400">{p.subcategory}</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right hidden lg:table-cell font-mono tabular-nums text-xs text-slate-600">
                          {formatMoney(p.costPrice, business.currency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatMoney(p.salePrice, business.currency)}
                          {(p.wholesalePrice || 0) > 0 && (
                            <span className="block text-[10px] font-normal text-teal-700">
                              May: {formatMoney(p.wholesalePrice || 0, business.currency)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canWrite && (
                              <button
                                type="button"
                                onClick={() => void handleQuickStock(p, -1)}
                                className="hidden sm:inline-flex w-7 h-7 items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100"
                                aria-label="Restar 1"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                            )}
                            <span
                              className={`font-mono tabular-nums text-xs font-semibold min-w-[60px] text-right ${
                                isOut ? 'text-red-700' : isLow ? 'text-amber-700' : 'text-slate-900'
                              }`}
                            >
                              {formatNumber(p.stock)} {UNIT_LABELS[p.unit]}
                              {isOut && <span className="block text-[10px]">Agotado</span>}
                              {isLow && <span className="block text-[10px]">Bajo</span>}
                            </span>
                            {canWrite && (
                              <button
                                type="button"
                                onClick={() => void handleQuickStock(p, 1)}
                                className="hidden sm:inline-flex w-7 h-7 items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100"
                                aria-label="Sumar 1"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                        {canWrite && (
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setKardexTarget(p);
                                  setKardexType('entrada_compra');
                                  setKardexQty('1');
                                  setKardexUnitCost(String(p.costPrice || ''));
                                  setKardexSupplier(p.supplier || '');
                                  setKardexReason('');
                                  setError('');
                                }}
                                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-teal-700 hover:bg-teal-50"
                                title="Entrada de compra / merma / ajuste (Kardex)"
                                aria-label="Movimiento Kardex"
                              >
                                <ArrowLeftRight className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEdit(p)}
                                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                                aria-label="Editar producto"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(p)}
                                  className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"
                                  aria-label="Eliminar producto"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      {/* Product Create/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4">
          <form
            onSubmit={handleSave}
            className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 flex flex-col max-h-[92vh]"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {form.id ? 'Editar producto' : 'Nuevo producto'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="prod-barcode">
                    Código de barras
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      ref={barcodeInputRef}
                      id="prod-barcode"
                      type="text"
                      autoFocus={!form.id}
                      maxLength={64}
                      value={form.barcode}
                      onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.stopPropagation();
                          nameInputRef.current?.focus();
                        }
                      }}
                      placeholder="Escanea o escribe el código"
                      className="flex-1 min-w-0 min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="button"
                      onClick={() => setScannerTarget('form')}
                      className="min-h-[42px] px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-800 whitespace-nowrap shrink-0"
                      aria-label="Cámara"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Cámara</span>
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="prod-sku">
                    SKU / Clave interna
                    {editingProduct?.orderNumber ? ` (Orden #${editingProduct.orderNumber})` : ''}
                  </label>
                  <input
                    id="prod-sku"
                    type="text"
                    maxLength={40}
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    placeholder={!form.id ? `Automático (${nextSkuPreview})` : 'SKU-000001'}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              {duplicateMatch && (
                <div className="rounded-xl border border-amber-300 bg-amber-50/90 p-3.5 space-y-2.5">
                  <div>
                    <p className="text-xs font-semibold text-amber-900">
                      Producto ya registrado (coincide{' '}
                      {duplicateMatch.matchedBy === 'both'
                        ? 'código de barras y SKU'
                        : duplicateMatch.matchedBy === 'barcode'
                        ? 'código de barras'
                        : 'SKU'}
                      )
                    </p>
                    <p className="text-sm font-semibold text-slate-900 mt-0.5">
                      {duplicateMatch.product.name}
                    </p>
                    <p className="text-xs font-mono text-slate-600 mt-0.5">
                      {duplicateMatch.product.barcode
                        ? `Cód: ${duplicateMatch.product.barcode}`
                        : 'Sin código'}{' '}
                      · SKU: {duplicateMatch.product.sku || '—'} · Stock:{' '}
                      <strong className="text-slate-900">
                        {formatNumber(duplicateMatch.product.stock)}{' '}
                        {UNIT_LABELS[duplicateMatch.product.unit]}
                      </strong>{' '}
                      · {formatMoney(duplicateMatch.product.salePrice, business.currency)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-1.5">
                      <input
                        type="number"
                        min="0.01"
                        step="0.1"
                        value={duplicateQty}
                        onChange={(e) => setDuplicateQty(e.target.value)}
                        aria-label="Cantidad a sumar"
                        className="w-20 min-h-[36px] px-2.5 rounded-lg border border-amber-300 bg-white text-xs font-mono tabular-nums text-slate-900"
                      />
                      <button
                        type="button"
                        disabled={addingDuplicateStock}
                        onClick={() => void handleDuplicateAddStock()}
                        className="min-h-[36px] px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-60 inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Sumar stock</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEdit(duplicateMatch.product)}
                      className="min-h-[36px] px-3 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-1"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Abrir para editar</span>
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="prod-name">
                  Nombre del producto *
                </label>
                <input
                  ref={nameInputRef}
                  id="prod-name"
                  type="text"
                  required
                  maxLength={140}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ej. Martillo 16 oz / Leche entera 1 L"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="prod-category">
                    Categoría
                  </label>
                  <select
                    id="prod-category"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value as ProductCategory })}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {categoryList.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="prod-unit">
                    Unidad de medida
                  </label>
                  <select
                    id="prod-unit"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value as ProductUnit })}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {ALL_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {UNIT_LABELS[u]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="prod-subcat">
                  Subcategoría (opcional)
                </label>
                <input
                  id="prod-subcat"
                  type="text"
                  maxLength={60}
                  value={form.subcategory}
                  onChange={(e) => setForm({ ...form, subcategory: e.target.value })}
                  placeholder="Ej. Lácteos, Tornillería, Cables..."
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="prod-cost">
                    Costo ({business.currency})
                  </label>
                  <input
                    id="prod-cost"
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.costPrice}
                    onChange={(e) => setForm({ ...form, costPrice: e.target.value })}
                    placeholder="0.00"
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="prod-price">
                    Venta ({business.currency}) *
                  </label>
                  <input
                    id="prod-price"
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    value={form.salePrice}
                    onChange={(e) => setForm({ ...form, salePrice: e.target.value })}
                    placeholder="0.00"
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="prod-wholesale">
                    Mayorista (opc.)
                  </label>
                  <input
                    id="prod-wholesale"
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.wholesalePrice}
                    onChange={(e) => setForm({ ...form, wholesalePrice: e.target.value })}
                    placeholder="0.00"
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              {formMargin !== null && (
                <p className="text-xs text-slate-600 tabular-nums">
                  Margen estimado de ganancia:{' '}
                  <span className="font-mono font-semibold text-teal-800">{formMargin}%</span>
                </p>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="prod-stock">
                    Existencia actual
                  </label>
                  <input
                    id="prod-stock"
                    type="number"
                    step="0.1"
                    value={form.stock}
                    onChange={(e) => setForm({ ...form, stock: e.target.value })}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="prod-min">
                    Alerta stock mínimo
                  </label>
                  <input
                    id="prod-min"
                    type="number"
                    min="0"
                    step="0.1"
                    value={form.minStock}
                    onChange={(e) => setForm({ ...form, minStock: e.target.value })}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="prod-supplier">
                  Proveedor (opcional)
                </label>
                <input
                  id="prod-supplier"
                  type="text"
                  maxLength={120}
                  value={form.supplier}
                  onChange={(e) => setForm({ ...form, supplier: e.target.value })}
                  placeholder="Nombre del distribuidor"
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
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
                onClick={() => setModalOpen(false)}
                className="flex-1 min-h-[44px] rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || Boolean(duplicateMatch)}
                className="flex-1 min-h-[44px] rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-50"
              >
                {saving ? 'Guardando...' : form.id ? 'Guardar cambios' : 'Crear producto'}
              </button>
            </div>
          </form>
        </div>
      )}

      {catModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 flex flex-col max-h-[88vh]">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Gestionar categorías</h2>
                <p className="text-xs text-slate-500">
                  Crea, edita o elimina categorías de tu catálogo de productos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCatModalOpen(false);
                  setEditingCatId(null);
                }}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Cerrar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <form onSubmit={handleAddCategory} className="flex gap-2">
                <input
                  type="text"
                  maxLength={60}
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Nueva categoría (ej. Mascotas, Panadería)"
                  className="flex-1 min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
                <button
                  type="submit"
                  disabled={catSaving || !newCatName.trim()}
                  className="min-h-[42px] px-4 rounded-lg bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 disabled:opacity-60 whitespace-nowrap"
                >
                  Agregar
                </button>
              </form>

              {catError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
                  {catError}
                </div>
              )}

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {categoryList.map((cat) => {
                  const prodCount = products.filter((p) => p.category === cat.id).length;
                  const isEditing = editingCatId === cat.id;
                  return (
                    <div key={cat.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      {isEditing ? (
                        <div className="flex-1 flex items-center gap-2">
                          <input
                            type="text"
                            autoFocus
                            maxLength={60}
                            value={editingCatName}
                            onChange={(e) => setEditingCatName(e.target.value)}
                            className="flex-1 min-h-[36px] px-2.5 rounded-md border border-teal-600 text-sm focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={catSaving}
                            onClick={() => void handleRenameCategory(cat.id)}
                            className="min-h-[36px] px-3 rounded-md bg-teal-700 text-white text-xs font-semibold"
                          >
                            Guardar
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCatId(null)}
                            className="min-h-[36px] px-2 text-xs text-slate-600"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate">{cat.name}</p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {prodCount} {prodCount === 1 ? 'producto' : 'productos'}
                              {cat.id === 'otros' ? ' · Predeterminada' : ''}
                            </p>
                          </div>
                          <div className="inline-flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCatId(cat.id);
                                setEditingCatName(cat.name);
                              }}
                              className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                              aria-label={`Editar ${cat.name}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {cat.id !== 'otros' && (
                              <button
                                type="button"
                                disabled={catSaving}
                                onClick={() => void handleDeleteCategory(cat.id, cat.name)}
                                className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"
                                aria-label={`Eliminar ${cat.name}`}
                                title="Eliminar (productos se moverán a Otros)"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setCatModalOpen(false)}
                className="min-h-[40px] px-4 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}

      {kardexTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={handleSaveKardex}
            className="w-full max-w-md bg-white rounded-xl border border-slate-200 p-6 space-y-4"
          >
            <div>
              <h2 className="text-base font-semibold text-slate-900">Entrada / Ajuste (Kardex)</h2>
              <p className="text-xs text-slate-600 mt-1">
                {kardexTarget.name} · Stock actual:{' '}
                <strong className="font-mono">
                  {formatNumber(kardexTarget.stock)} {UNIT_LABELS[kardexTarget.unit]}
                </strong>
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="kdx-type">
                Tipo de movimiento
              </label>
              <select
                id="kdx-type"
                value={kardexType}
                onChange={(e) => setKardexType(e.target.value as StockMovementType)}
                className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              >
                <option value="entrada_compra">Entrada de mercadería (Compra a proveedor)</option>
                <option value="merma">Merma / Producto dañado o vencido</option>
                <option value="ajuste_positivo">Ajuste manual positivo (+)</option>
                <option value="ajuste_negativo">Ajuste manual negativo (-)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="kdx-qty">
                  Cantidad ({UNIT_LABELS[kardexTarget.unit]})
                </label>
                <input
                  id="kdx-qty"
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  value={kardexQty}
                  onChange={(e) => setKardexQty(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                />
              </div>
              {kardexType === 'entrada_compra' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="kdx-cost">
                    Costo unit. ({business.currency})
                  </label>
                  <input
                    id="kdx-cost"
                    type="number"
                    min="0"
                    step="0.01"
                    value={kardexUnitCost}
                    onChange={(e) => setKardexUnitCost(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                  />
                </div>
              )}
            </div>

            {kardexType === 'entrada_compra' && (
              <input
                type="text"
                maxLength={120}
                value={kardexSupplier}
                onChange={(e) => setKardexSupplier(e.target.value)}
                placeholder="Proveedor (opcional)"
                className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 text-xs"
              />
            )}

            <input
              type="text"
              maxLength={240}
              value={kardexReason}
              onChange={(e) => setKardexReason(e.target.value)}
              placeholder="Nota o motivo (ej. Factura #123, empaque roto...)"
              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 text-xs"
            />

            {error && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
                {error}
              </div>
            )}

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setKardexTarget(null)}
                className="flex-1 min-h-[42px] rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={kardexSaving}
                className="flex-1 min-h-[42px] rounded-lg bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60"
              >
                {kardexSaving ? 'Guardando...' : 'Registrar movimiento'}
              </button>
            </div>
          </form>
        </div>
      )}

      {scannerTarget && (
        <BarcodeScannerModal
          title={
            scannerTarget === 'form'
              ? 'Leer código de barras'
              : 'Escanear código de barras'
          }
          subtitle={
            scannerTarget === 'form'
              ? 'Apunta la cámara al código (EAN-13, EAN-8, UPC-A o Code 128).'
              : undefined
          }
          formats={scannerTarget === 'form' ? PRODUCT_CAMERA_FORMATS : undefined}
          onDetected={(code) => {
            if (scannerTarget === 'form') {
              setForm((prev) => ({ ...prev, barcode: code }));
              setTimeout(() => nameInputRef.current?.focus(), 60);
            } else {
              const found = products.find(
                (p) => p.barcode.toLowerCase() === code.toLowerCase()
              );
              if (found) {
                setSearch(code);
              } else if (canWrite) {
                openCreate(code);
              } else {
                setSearch(code);
              }
            }
            setScannerTarget(null);
          }}
          onClose={() => setScannerTarget(null)}
        />
      )}
    </div>
  );
}
