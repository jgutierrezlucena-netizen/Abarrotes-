import type { Timestamp } from 'firebase/firestore';
import { CATEGORY_LABELS, SUPER_ADMIN_EMAIL, type CategoryRecord } from '../types/pos';

export function isSuperAdmin(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}

export function slugifyCategoryId(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return base || `cat_${Date.now().toString(36)}`;
}

export function buildCategoryList(customCategories: CategoryRecord[] = []): Array<{ id: string; name: string; isCustom: boolean }> {
  const map = new Map<string, { id: string; name: string; isCustom: boolean }>();
  Object.entries(CATEGORY_LABELS).forEach(([id, name]) => {
    map.set(id, { id, name, isCustom: false });
  });
  customCategories.forEach((cat) => {
    if (!cat.active) {
      map.delete(cat.id);
    } else {
      map.set(cat.id, { id: cat.id, name: cat.name, isCustom: true });
    }
  });
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

export function getCategoryLabel(categoryId: string, customCategories: CategoryRecord[] = []): string {
  const custom = customCategories.find((c) => c.id === categoryId && c.active);
  if (custom) return custom.name;
  return CATEGORY_LABELS[categoryId] || categoryId;
}

export function formatMoney(amount: number, currency = 'MXN'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: currency || 'MXN',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    return `$${safe.toFixed(2)}`;
  }
}

export function formatNumber(value: number, maxDecimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('es-MX', {
    maximumFractionDigits: maxDecimals,
  }).format(safe);
}

export function getTodayDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'object' && 'toDate' in value && typeof (value as Timestamp).toDate === 'function') {
    return (value as Timestamp).toDate();
  }
  return null;
}

export function formatDateTime(value: unknown): string {
  const d = toDate(value);
  if (!d) return 'Pendiente de sincronizar';
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatTime(value: unknown): string {
  const d = toDate(value);
  if (!d) return '--:--';
  return new Intl.DateTimeFormat('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatShortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
  }).format(new Date(y, m - 1, d));
}

export function emailToKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export function makeSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'id';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${cleanPrefix}_${rand}`;
}

export function makeFolio(): string {
  const now = new Date();
  const datePart = `${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const randPart = Math.floor(1000 + Math.random() * 9000);
  return `T-${datePart}-${randPart}`;
}

export function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function hasRolePermission(
  role: 'admin' | 'gerente' | 'cajero' | 'almacenista' | null | undefined,
  permission: 'pos' | 'inventory_write' | 'inventory_delete' | 'cash' | 'cancel_sale' | 'reports' | 'team' | 'settings' | 'backup'
): boolean {
  if (!role) return false;
  switch (permission) {
    case 'pos':
    case 'cash':
      return role === 'admin' || role === 'gerente' || role === 'cajero';
    case 'inventory_write':
      return role === 'admin' || role === 'gerente' || role === 'almacenista';
    case 'inventory_delete':
    case 'cancel_sale':
      return role === 'admin' || role === 'gerente';
    case 'reports':
      return true;
    case 'backup':
      return role === 'admin' || role === 'gerente' || role === 'cajero';
    case 'team':
    case 'settings':
      return role === 'admin';
    default:
      return false;
  }
}
