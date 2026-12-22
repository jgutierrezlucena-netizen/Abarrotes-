import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { makeSafeId } from '../lib/format';
import type { Product, ProductCategory, ProductUnit } from '../types/pos';

export interface PendingProductDraft {
  barcode: string;
  customSku: string;
  name: string;
  category: ProductCategory;
  subcategory: string;
  unit: ProductUnit;
  costPrice: number;
  salePrice: number;
  wholesalePrice: number;
  stock: number;
  minStock: number;
  supplier: string;
}

export interface PendingProductQueueItem {
  tempId: string;
  tempSku: string;
  businessId: string;
  createdBy: string;
  queuedAt: string;
  draft: PendingProductDraft;
}

export interface DuplicateMatch {
  product: Product;
  matchedBy: 'barcode' | 'sku' | 'both';
}

export interface RegisterProductResult {
  mode: 'synced' | 'queued_offline';
  productId: string;
  sku: string;
  orderNumber?: number;
  pendingItem?: PendingProductQueueItem;
}

const PENDING_QUEUE_PREFIX = 'cajanube_pending_products_';
const syncingLocks = new Set<string>();

export function formatCorrelativeSku(seq: number): string {
  const safeSeq = Math.max(1, Math.floor(seq));
  return `SKU-${String(safeSeq).padStart(6, '0')}`;
}

export function getMaxOrderNumber(products: Product[]): number {
  let max = 0;
  for (const p of products) {
    if (typeof p.orderNumber === 'number' && Number.isFinite(p.orderNumber) && p.orderNumber > max) {
      max = p.orderNumber;
    }
  }
  return max;
}

export function loadPendingProducts(businessId: string): PendingProductQueueItem[] {
  if (!businessId) return [];
  try {
    const raw = localStorage.getItem(`${PENDING_QUEUE_PREFIX}${businessId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PendingProductQueueItem[]) : [];
  } catch {
    return [];
  }
}

export function savePendingProducts(businessId: string, items: PendingProductQueueItem[]): void {
  if (!businessId) return;
  try {
    if (items.length === 0) {
      localStorage.removeItem(`${PENDING_QUEUE_PREFIX}${businessId}`);
    } else {
      localStorage.setItem(`${PENDING_QUEUE_PREFIX}${businessId}`, JSON.stringify(items));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function pendingItemToProduct(item: PendingProductQueueItem): Product {
  return {
    id: item.tempId,
    businessId: item.businessId,
    barcode: item.draft.barcode,
    sku: item.draft.customSku || item.tempSku,
    name: item.draft.name,
    category: item.draft.category,
    subcategory: item.draft.subcategory,
    unit: item.draft.unit,
    costPrice: item.draft.costPrice,
    salePrice: item.draft.salePrice,
    wholesalePrice: item.draft.wholesalePrice,
    stock: item.draft.stock,
    minStock: item.draft.minStock,
    supplier: item.draft.supplier,
    active: true,
    pendingSync: true,
    createdBy: item.createdBy,
    createdAt: item.queuedAt,
    updatedAt: item.queuedAt,
  };
}

export function updatePendingProductItem(
  businessId: string,
  tempId: string,
  updater: (item: PendingProductQueueItem) => PendingProductQueueItem
): PendingProductQueueItem[] {
  const queue = loadPendingProducts(businessId);
  const next = queue.map((item) => (item.tempId === tempId ? updater(item) : item));
  savePendingProducts(businessId, next);
  return next;
}

export function findDuplicateProduct(params: {
  products: Product[];
  barcode: string;
  sku: string;
  excludeId?: string;
}): DuplicateMatch | null {
  const { products, barcode, sku, excludeId } = params;
  const barcodeNorm = barcode.trim().toLowerCase();
  const skuNorm = sku.trim().toLowerCase();

  if (!barcodeNorm && !skuNorm) return null;

  for (const product of products) {
    if (excludeId && product.id === excludeId) continue;
    const pBarcode = (product.barcode || '').trim().toLowerCase();
    const pSku = (product.sku || '').trim().toLowerCase();

    const barcodeMatch = Boolean(barcodeNorm && pBarcode && pBarcode === barcodeNorm);
    const skuMatch = Boolean(skuNorm && pSku && pSku === skuNorm);

    if (barcodeMatch || skuMatch) {
      return {
        product,
        matchedBy: barcodeMatch && skuMatch ? 'both' : barcodeMatch ? 'barcode' : 'sku',
      };
    }
  }

  return null;
}

function isNetworkOrOfflineError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return true;
  }
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';

  return (
    code.includes('unavailable') ||
    code.includes('failed-precondition') ||
    code.includes('deadline-exceeded') ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('unavailable')
  );
}

async function runCreateProductTransaction(params: {
  businessId: string;
  uid: string;
  draft: PendingProductDraft;
  existingMaxOrderNumber: number;
}): Promise<{ productId: string; orderNumber: number; sku: string }> {
  const { businessId, uid, draft, existingMaxOrderNumber } = params;
  const counterRef = doc(db, 'businesses', businessId, 'counters', 'products');
  const productId = makeSafeId('prod');
  const productRef = doc(db, 'businesses', businessId, 'products', productId);

  return runTransaction(db, async (tx) => {
    const counterSnap = await tx.get(counterRef);
    const currentSeq = counterSnap.exists()
      ? Math.max(0, Math.floor(Number(counterSnap.data()?.lastSeq || 0)))
      : Math.max(0, Math.floor(existingMaxOrderNumber));

    const nextSeq = currentSeq + 1;
    const assignedSku = draft.customSku.trim().slice(0, 40) || formatCorrelativeSku(nextSeq);

    if (counterSnap.exists()) {
      tx.update(counterRef, {
        lastSeq: nextSeq,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      tx.set(counterRef, {
        businessId,
        lastSeq: nextSeq,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
    }

    tx.set(productRef, {
      businessId,
      barcode: draft.barcode.trim().slice(0, 64),
      sku: assignedSku,
      name: draft.name.trim().slice(0, 140),
      category: draft.category,
      subcategory: draft.subcategory.trim().slice(0, 60),
      unit: draft.unit,
      costPrice: draft.costPrice,
      salePrice: draft.salePrice,
      wholesalePrice: draft.wholesalePrice,
      stock: draft.stock,
      minStock: draft.minStock,
      supplier: draft.supplier.trim().slice(0, 120),
      active: true,
      orderNumber: nextSeq,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      productId,
      orderNumber: nextSeq,
      sku: assignedSku,
    };
  });
}

function enqueueOfflineProduct(
  businessId: string,
  uid: string,
  draft: PendingProductDraft
): PendingProductQueueItem {
  const queue = loadPendingProducts(businessId);
  const nextTempNum = queue.length + 1;
  const item: PendingProductQueueItem = {
    tempId: makeSafeId('temp_prod'),
    tempSku: `TEMP-${String(nextTempNum).padStart(4, '0')}`,
    businessId,
    createdBy: uid,
    queuedAt: new Date().toISOString(),
    draft,
  };
  savePendingProducts(businessId, [...queue, item]);
  return item;
}

export async function registerProductWithSequence(params: {
  businessId: string;
  uid: string;
  draft: PendingProductDraft;
  existingMaxOrderNumber: number;
}): Promise<RegisterProductResult> {
  const { businessId, uid, draft, existingMaxOrderNumber } = params;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const pendingItem = enqueueOfflineProduct(businessId, uid, draft);
    return {
      mode: 'queued_offline',
      productId: pendingItem.tempId,
      sku: draft.customSku.trim() || pendingItem.tempSku,
      pendingItem,
    };
  }

  try {
    const res = await runCreateProductTransaction({
      businessId,
      uid,
      draft,
      existingMaxOrderNumber,
    });
    return {
      mode: 'synced',
      productId: res.productId,
      sku: res.sku,
      orderNumber: res.orderNumber,
    };
  } catch (err) {
    if (isNetworkOrOfflineError(err)) {
      const pendingItem = enqueueOfflineProduct(businessId, uid, draft);
      return {
        mode: 'queued_offline',
        productId: pendingItem.tempId,
        sku: draft.customSku.trim() || pendingItem.tempSku,
        pendingItem,
      };
    }
    handleFirestoreError(err, OperationType.WRITE, `businesses/${businessId}/products`);
  }
}

export async function syncPendingProductsQueue(params: {
  businessId: string;
  uid: string;
  existingMaxOrderNumber: number;
}): Promise<{
  synced: Array<{ tempId: string; productId: string; sku: string; orderNumber: number }>;
  remaining: PendingProductQueueItem[];
}> {
  const { businessId, uid, existingMaxOrderNumber } = params;
  if (!businessId || !uid || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { synced: [], remaining: loadPendingProducts(businessId) };
  }
  if (syncingLocks.has(businessId)) {
    return { synced: [], remaining: loadPendingProducts(businessId) };
  }

  const initialQueue = loadPendingProducts(businessId);
  if (initialQueue.length === 0) {
    return { synced: [], remaining: [] };
  }

  syncingLocks.add(businessId);
  const synced: Array<{ tempId: string; productId: string; sku: string; orderNumber: number }> = [];
  let maxOrder = existingMaxOrderNumber;

  try {
    for (const item of initialQueue) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) break;
      try {
        const res = await runCreateProductTransaction({
          businessId,
          uid,
          draft: item.draft,
          existingMaxOrderNumber: maxOrder,
        });
        maxOrder = Math.max(maxOrder, res.orderNumber);
        synced.push({
          tempId: item.tempId,
          productId: res.productId,
          sku: res.sku,
          orderNumber: res.orderNumber,
        });

        const currentQueue = loadPendingProducts(businessId);
        savePendingProducts(
          businessId,
          currentQueue.filter((q) => q.tempId !== item.tempId)
        );
      } catch (err) {
        if (isNetworkOrOfflineError(err)) {
          break;
        }
        handleFirestoreError(err, OperationType.WRITE, `businesses/${businessId}/products`);
      }
    }
  } finally {
    syncingLocks.delete(businessId);
  }

  return {
    synced,
    remaining: loadPendingProducts(businessId),
  };
}
