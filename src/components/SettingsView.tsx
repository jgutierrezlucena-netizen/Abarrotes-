import React, { useState } from 'react';
import { type User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import {
  Barcode,
  CheckCircle2,
  Cloud,
  CreditCard,
  Download,
  KeyRound,
  Landmark,
  Printer,
  RefreshCw,
  Settings as SettingsIcon,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  downloadBackupJson,
  exportProductsToCSV,
  parseBackupJson,
  parseProductsFromCSV,
} from '../lib/exports';
import { formatDateTime, formatMoney, hasRolePermission, makeSafeId, round2 } from '../lib/format';
import { CURRENT_APP_VERSION } from '../services/updateChecker';
import {
  type BackupRecord,
  type Business,
  type BusinessMember,
  type CashSession,
  type Customer,
  type CustomerPayment,
  type PaymentTerminal,
  type Product,
  type Sale,
  type StockMovement,
  type TaxDocument,
  type TaxServiceConfig,
  type TerminalTransaction,
  type UserSettings,
} from '../types/pos';
import { BusinessLocalSettingsCard } from './BusinessLocalSettingsCard';
import { PrinterSettingsPanel, ScannerSettingsPanel } from './HardwareSettingsPanel';
import { PaymentTerminalsPanel } from './PaymentTerminalsPanel';
import { PWAInstallButton } from './PWAInstallButton';
import { SecurityPasswordPanel } from './SecurityPasswordPanel';
import { TaxServicePanel } from './TaxServicePanel';

interface SettingsViewProps {
  user: User;
  business: Business;
  member: BusinessMember;
  products: Product[];
  sales: Sale[];
  sessions: CashSession[];
  backups: BackupRecord[];
  customers?: Customer[];
  customerPayments?: CustomerPayment[];
  stockMovements?: StockMovement[];
  terminals?: PaymentTerminal[];
  terminalTransactions?: TerminalTransaction[];
  taxConfig?: TaxServiceConfig | null;
  taxDocuments?: TaxDocument[];
  isOnline: boolean;
  hasPendingWrites: boolean;
  userSettings: UserSettings;
  onSaveUserSettings: (next: UserSettings) => Promise<void>;
  savingSettings: boolean;
  isSystemAdmin?: boolean;
}

type SettingsTab = 'negocio' | 'impresora' | 'lector' | 'terminales' | 'impuestos' | 'seguridad';

export function SettingsView({
  user,
  business,
  member,
  products,
  sales,
  sessions,
  backups,
  customers = [],
  customerPayments = [],
  stockMovements = [],
  terminals = [],
  terminalTransactions = [],
  taxConfig = null,
  taxDocuments = [],
  isOnline,
  hasPendingWrites,
  userSettings,
  onSaveUserSettings,
  savingSettings,
  isSystemAdmin = false,
}: SettingsViewProps) {
  const canEditSettings = isSystemAdmin || hasRolePermission(member.role, 'settings');
  const canBackup = isSystemAdmin || hasRolePermission(member.role, 'backup');
  const [tab, setTab] = useState<SettingsTab>('negocio');

  const [backingUp, setBackingUp] = useState(false);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function handleManualBackup() {
    if (!canBackup) return;
    setBackingUp(true);
    setNotice('');
    setError('');
    try {
      const completed = sales.filter((s) => s.status === 'completada');
      const totalSalesAmount = round2(completed.reduce((acc, s) => acc + s.total, 0));
      const backupId = makeSafeId('bkp');

      await setDoc(doc(db, 'businesses', business.id, 'backups', backupId), {
        businessId: business.id,
        label: `Respaldo manual (${products.length} prod. · ${completed.length} ventas)`,
        productCount: products.length,
        saleCount: completed.length,
        totalSalesAmount,
        createdByUid: member.uid,
        createdByName: member.displayName,
        source: 'manual',
        createdAt: serverTimestamp(),
      });

      downloadBackupJson(
        business,
        products,
        sales,
        sessions,
        customers,
        customerPayments,
        stockMovements
      );
      setNotice('Respaldo registrado en la nube y copia JSON descargada en tu dispositivo.');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${business.id}/backups`);
      } catch {
        setError('No se pudo completar el respaldo.');
      }
    } finally {
      setBackingUp(false);
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>, mode: 'json' | 'csv') {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canEditSettings) return;
    setImporting(true);
    setNotice('');
    setError('');
    try {
      const text = await file.text();
      let importedProducts = 0;
      let importedCustomers = 0;
      const batch = writeBatch(db);

      if (mode === 'csv') {
        const parsed = parseProductsFromCSV(text).slice(0, 200);
        if (parsed.length === 0) {
          setError('No se encontraron productos válidos en el archivo CSV.');
          return;
        }
        parsed.forEach((p) => {
          const id = makeSafeId('prod');
          batch.set(doc(db, 'businesses', business.id, 'products', id), {
            businessId: business.id,
            ...p,
            active: true,
            createdBy: member.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          importedProducts++;
        });
      } else {
        const { products: jsonProds, customers: jsonCusts } = parseBackupJson(text);
        if (jsonProds.length === 0 && jsonCusts.length === 0) {
          setError('El respaldo JSON no contiene productos ni clientes válidos.');
          return;
        }
        jsonProds.slice(0, 200).forEach((p) => {
          const id = makeSafeId('prod');
          batch.set(doc(db, 'businesses', business.id, 'products', id), {
            businessId: business.id,
            ...p,
            active: true,
            createdBy: member.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          importedProducts++;
        });
        jsonCusts.slice(0, 100).forEach((c) => {
          const id = makeSafeId('cli');
          batch.set(doc(db, 'businesses', business.id, 'customers', id), {
            businessId: business.id,
            ...c,
            totalPurchases: 0,
            purchaseCount: 0,
            active: true,
            createdBy: member.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          importedCustomers++;
        });
      }

      await batch.commit();
      setNotice(
        `Importación completada: ${importedProducts} producto(s)` +
          (importedCustomers > 0 ? ` y ${importedCustomers} cliente(s).` : '.')
      );
    } catch {
      setError('No se pudo leer o importar el archivo. Verifica el formato JSON/CSV.');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl mx-auto w-full pb-24 lg:pb-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">Configuración y hardware</h1>
          <p className="text-sm text-slate-600">
            Ajustes del negocio, respaldos en la nube y preferencias personales de impresora y lector.
          </p>
        </div>

        <div className="inline-flex bg-slate-200/70 p-0.5 rounded-lg self-start sm:self-auto overflow-x-auto max-w-full">
          {(
            [
              { id: 'negocio', label: 'Negocio', icon: SettingsIcon },
              { id: 'impresora', label: 'Impresora', icon: Printer },
              { id: 'lector', label: 'Lector', icon: Barcode },
              { id: 'terminales', label: 'Terminales', icon: CreditCard },
              { id: 'impuestos', label: 'Impuestos', icon: Landmark },
              { id: 'seguridad', label: 'Contraseña', icon: KeyRound },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[38px] px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                tab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {tab === 'impresora' && (
        <PrinterSettingsPanel
          business={business}
          settings={userSettings}
          onSave={onSaveUserSettings}
          saving={savingSettings}
        />
      )}

      {tab === 'lector' && (
        <ScannerSettingsPanel
          settings={userSettings}
          onSave={onSaveUserSettings}
          saving={savingSettings}
        />
      )}

      {tab === 'terminales' && (
        <PaymentTerminalsPanel
          business={business}
          member={member}
          terminals={terminals}
          transactions={terminalTransactions}
          canManage={canEditSettings}
        />
      )}

      {tab === 'impuestos' && (
        <TaxServicePanel
          business={business}
          member={member}
          taxConfig={taxConfig}
          taxDocuments={taxDocuments}
          canManage={canEditSettings}
        />
      )}

      {tab === 'seguridad' && <SecurityPasswordPanel user={user} />}

      {tab === 'negocio' && (
        <>
      {notice && (
        <div className="rounded-lg bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Offline & Sync Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          {isOnline ? (
            <Wifi className="w-5 h-5 text-green-700 mt-0.5 shrink-0" />
          ) : (
            <WifiOff className="w-5 h-5 text-amber-700 mt-0.5 shrink-0" />
          )}
          <div>
            <p className="text-sm font-semibold text-slate-900">
              {isOnline ? 'Conectado y sincronizando en tiempo real' : 'Modo sin conexión activo'}
            </p>
            <p className="text-xs text-slate-600 mt-0.5">
              {hasPendingWrites
                ? 'Hay cambios guardados localmente que se subirán automáticamente en cuanto haya red.'
                : 'Todos tus productos, ventas y cortes están respaldados en la nube y en caché local para uso offline.'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <PWAInstallButton />
          {canBackup && (
            <button
              type="button"
              disabled={backingUp}
              onClick={() => void handleManualBackup()}
              className="min-h-[40px] px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {backingUp ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>Respaldar ahora</span>
            </button>
          )}
        </div>
      </section>

      {/* Business & Logo Settings */}
      <BusinessLocalSettingsCard
        business={business}
        canEdit={canEditSettings}
        title="Datos del negocio, logo y formato de ticket"
        subtitle="Personaliza el logo y los datos que aparecen en el menú y en los tickets."
      />

      {/* Cloud Backups Log */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-teal-700" />
            <h2 className="text-sm font-semibold text-slate-900">Respaldos en la nube e importación</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => exportProductsToCSV(business, products)}
              className="text-xs font-medium text-slate-700 hover:text-slate-900"
            >
              Exportar CSV
            </button>
            <button
              type="button"
              onClick={() =>
                downloadBackupJson(
                  business,
                  products,
                  sales,
                  sessions,
                  customers,
                  customerPayments,
                  stockMovements
                )
              }
              className="text-xs font-medium text-teal-700 hover:text-teal-800"
            >
              Descargar JSON
            </button>
            {canEditSettings && (
              <>
                <label className="cursor-pointer inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{importing ? 'Importando...' : 'Importar CSV'}</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    disabled={importing}
                    onChange={(e) => void handleImportFile(e, 'csv')}
                    className="sr-only"
                  />
                </label>
                <label className="cursor-pointer inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Importar JSON</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    disabled={importing}
                    onChange={(e) => void handleImportFile(e, 'json')}
                    className="sr-only"
                  />
                </label>
              </>
            )}
          </div>
        </div>
        {backups.length === 0 ? (
          <p className="p-6 text-sm text-slate-500 text-center">
            Los respaldos automáticos se registran en cada cierre de caja o al pulsar “Respaldar ahora”.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {backups.map((b) => (
              <div key={b.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                <div>
                  <p className="font-medium text-slate-900">{b.label}</p>
                  <p className="text-xs text-slate-500">
                    {b.source === 'automatico' ? 'Automático' : 'Manual'} · {b.createdByName} ·{' '}
                    {formatDateTime(b.createdAt)}
                  </p>
                </div>
                <span className="font-mono tabular-nums text-xs text-slate-600">
                  {formatMoney(b.totalSalesAmount, business.currency)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
        </>
      )}

      <p className="pt-1 text-xs text-slate-500 font-mono tabular-nums">
        CajaNube POS · Versión v{CURRENT_APP_VERSION}
      </p>
    </div>
  );
}
