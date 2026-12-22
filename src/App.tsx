import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  BarChart3,
  Barcode,
  CloudOff,
  CreditCard,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Settings,
  ShoppingBag,
  UserCheck,
  Users,
  Wallet,
  Wifi,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { CashControlView } from './components/CashControlView';
import { CustomersView } from './components/CustomersView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InventoryView } from './components/InventoryView';
import { MembershipView } from './components/MembershipView';
import { OnboardingBusiness } from './components/OnboardingBusiness';
import { POSView } from './components/POSView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { TeamRolesView } from './components/TeamRolesView';
import { UpdateBanner } from './components/UpdateBanner';
import { VerifyEmailScreen } from './components/VerifyEmailScreen';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { hasRolePermission, isSuperAdmin, toDate } from './lib/format';
import {
  getMaxOrderNumber,
  loadPendingProducts,
  pendingItemToProduct,
  syncPendingProductsQueue,
  type PendingProductQueueItem,
} from './services/productRegistration';
import { CURRENT_APP_VERSION } from './services/updateChecker';
import {
  DEFAULT_USER_SETTINGS,
  ROLE_LABELS,
  type AppView,
  type BackupRecord,
  type Business,
  type BusinessInvite,
  type BusinessMember,
  type CashMovement,
  type CashSession,
  type CategoryRecord,
  type Customer,
  type CustomerPayment,
  type PaymentTerminal,
  type Product,
  type Sale,
  type StockMovement,
  type SystemAdminRecord,
  type TaxDocument,
  type TaxServiceConfig,
  type TerminalTransaction,
  type UserMembership,
  type UserSettings,
} from './types/pos';

function readCachedUserSettings(uid: string, businessId: string): UserSettings | null {
  try {
    const raw = localStorage.getItem(`cajanube_settings_${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserSettings>;
    if (parsed.uid !== uid || parsed.businessId !== businessId) return null;
    return {
      ...DEFAULT_USER_SETTINGS(uid, businessId),
      ...parsed,
      uid,
      businessId,
    };
  } catch {
    return null;
  }
}

function writeCachedUserSettings(settings: UserSettings) {
  try {
    const { updatedAt: _omit, ...serializable } = settings;
    void _omit;
    localStorage.setItem(`cajanube_settings_${settings.uid}`, JSON.stringify(serializable));
  } catch {
    // ignore storage quota errors
  }
}

function readCachedLastBusinessId(uid: string): string | null {
  try {
    return localStorage.getItem(`cajanube_last_biz_${uid}`) || null;
  } catch {
    return null;
  }
}

function writeCachedLastBusinessId(uid: string, businessId: string) {
  try {
    localStorage.setItem(`cajanube_last_biz_${uid}`, businessId);
  } catch {
    // ignore
  }
}

function readCachedBusiness(businessId: string): Business | null {
  try {
    const raw = localStorage.getItem(`cajanube_biz_${businessId}`);
    return raw ? (JSON.parse(raw) as Business) : null;
  } catch {
    return null;
  }
}

function writeCachedBusiness(biz: Business) {
  try {
    const { createdAt: _c, updatedAt: _u, ...rest } = biz;
    void _c;
    void _u;
    localStorage.setItem(`cajanube_biz_${biz.id}`, JSON.stringify(rest));
  } catch {
    // ignore
  }
}

function readCachedProducts(businessId: string): Product[] {
  try {
    const raw = localStorage.getItem(`cajanube_products_${businessId}`);
    return raw ? (JSON.parse(raw) as Product[]) : [];
  } catch {
    return [];
  }
}

function writeCachedProducts(businessId: string, list: Product[]) {
  try {
    const compact = list.map(({ createdAt: _c, updatedAt: _u, ...rest }) => {
      void _c;
      void _u;
      return rest;
    });
    localStorage.setItem(`cajanube_products_${businessId}`, JSON.stringify(compact));
  } catch {
    // ignore quota errors
  }
}

function sortByDateDesc<T extends { createdAt?: unknown; openedAt?: unknown }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const da = toDate(a.createdAt ?? a.openedAt)?.getTime() ?? Date.now();
    const dbTime = toDate(b.createdAt ?? b.openedAt)?.getTime() ?? Date.now();
    return dbTime - da;
  });
}

function CajaNubeApp() {
  const isOnline = useOnlineStatus();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [verifiedTick, setVerifiedTick] = useState(0);

  const [bootLoading, setBootLoading] = useState(false);
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [pendingInvites, setPendingInvites] = useState<BusinessInvite[]>([]);

  const [business, setBusiness] = useState<Business | null>(null);
  const [currentMember, setCurrentMember] = useState<BusinessMember | null>(null);
  const [members, setMembers] = useState<BusinessMember[]>([]);
  const [sentInvites, setSentInvites] = useState<BusinessInvite[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [systemAdmins, setSystemAdmins] = useState<SystemAdminRecord[]>([]);
  const [isSelfSystemAdmin, setIsSelfSystemAdmin] = useState(false);
  const [sales, setSales] = useState<Sale[]>([]);
  const [sessions, setSessions] = useState<CashSession[]>([]);
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerPayments, setCustomerPayments] = useState<CustomerPayment[]>([]);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [paymentTerminals, setPaymentTerminals] = useState<PaymentTerminal[]>([]);
  const [terminalTransactions, setTerminalTransactions] = useState<TerminalTransaction[]>([]);
  const [taxConfig, setTaxConfig] = useState<TaxServiceConfig | null>(null);
  const [taxDocuments, setTaxDocuments] = useState<TaxDocument[]>([]);
  const [memberships, setMemberships] = useState<UserMembership[]>([]);
  const [userSettings, setUserSettings] = useState<UserSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [pendingProducts, setPendingProducts] = useState<PendingProductQueueItem[]>([]);

  const [activeView, setActiveView] = useState<AppView>('pos');
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  // 1. Auth readiness gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setBusinessId(null);
        setBusiness(null);
        setCurrentMember(null);
        setPendingInvites([]);
        setProducts([]);
        setCategories([]);
        setSystemAdmins([]);
        setIsSelfSystemAdmin(false);
        setSales([]);
        setSessions([]);
        setMovements([]);
        setBackups([]);
        setCustomers([]);
        setCustomerPayments([]);
        setStockMovements([]);
        setPaymentTerminals([]);
        setTerminalTransactions([]);
        setTaxConfig(null);
        setTaxDocuments([]);
        setMemberships([]);
        setUserSettings(null);
        setPendingProducts([]);
      }
    });
    return unsub;
  }, []);

  // 2. Resolve user's default business & pending invites once verified
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;
    let cancelled = false;
    setBootLoading(true);

    const cachedBizId = readCachedLastBusinessId(user.uid);
    if (cachedBizId) {
      setBusinessId(cachedBizId);
      const cachedBiz = readCachedBusiness(cachedBizId);
      if (cachedBiz) setBusiness(cachedBiz);
      const cachedProds = readCachedProducts(cachedBizId);
      if (cachedProds.length > 0) setProducts(cachedProds);
    }

    const resolveWorkspace = async () => {
      try {
        const profileSnap = await getDoc(doc(db, 'userProfiles', user.uid));
        let resolvedBizId = profileSnap.exists()
          ? (profileSnap.data()?.defaultBusinessId as string | undefined)
          : undefined;

        if (resolvedBizId) {
          const memberSnap = await getDoc(doc(db, 'businesses', resolvedBizId, 'members', user.uid));
          if (memberSnap.exists() && memberSnap.data()?.active === true) {
            writeCachedLastBusinessId(user.uid, resolvedBizId);
            if (!cancelled) {
              setBusinessId(resolvedBizId);
              setBootLoading(false);
            }
            return;
          }
        }

        // Recover previously owned business so users never lose products or repeat onboarding
        if (cachedBizId) {
          try {
            const cachedMember = await getDoc(doc(db, 'businesses', cachedBizId, 'members', user.uid));
            if (cachedMember.exists() && cachedMember.data()?.active === true) {
              if (!cancelled) {
                setBusinessId(cachedBizId);
                setBootLoading(false);
              }
              return;
            }
          } catch {
            if (!navigator.onLine) {
              if (!cancelled) {
                setBusinessId(cachedBizId);
                setBootLoading(false);
              }
              return;
            }
          }
        }

        const ownedSnap = await getDocs(
          query(collection(db, 'businesses'), where('ownerId', '==', user.uid), limit(5))
        );
        if (!ownedSnap.empty) {
          resolvedBizId = ownedSnap.docs[0].id;
          writeCachedLastBusinessId(user.uid, resolvedBizId);
          if (!cancelled) {
            setBusinessId(resolvedBizId);
            setBootLoading(false);
          }
          return;
        }

        const email = (user.email || '').trim().toLowerCase();
        if (email) {
          const q = query(
            collection(db, 'businessInvites'),
            where('email', '==', email),
            limit(20)
          );
          const snap = await getDocs(q);
          const invites = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<BusinessInvite, 'id'>) }))
            .filter((inv) => inv.status === 'pending');
          if (!cancelled) setPendingInvites(invites);
        }

        if (!cancelled) {
          try {
            localStorage.removeItem(`cajanube_last_biz_${user.uid}`);
          } catch {
            // ignore
          }
          setBusinessId(null);
        }
      } catch (err) {
        // Offline cold boot fallback: keep cached workspace & products intact
        if (cachedBizId && !cancelled) {
          setBusinessId(cachedBizId);
        }
        if (navigator.onLine) {
          try {
            handleFirestoreError(err, OperationType.GET, `userProfiles/${user.uid}`);
          } catch {
            // handled cleanly
          }
        }
      } finally {
        if (!cancelled) setBootLoading(false);
      }
    };

    void resolveWorkspace();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, verifiedTick]);

  // 3. Real-time Firestore listeners (offline cache + instant cloud sync)
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !businessId) return;
    const unsubs: Array<() => void> = [];
    const uid = user.uid;

    unsubs.push(
      onSnapshot(
        doc(db, 'businesses', businessId),
        (snap) => {
          if (snap.exists()) {
            const bizData = { id: snap.id, ...(snap.data() as Omit<Business, 'id'>) };
            setBusiness(bizData);
            writeCachedBusiness(bizData);
            writeCachedLastBusinessId(uid, snap.id);
            setHasPendingWrites(snap.metadata.hasPendingWrites);
          }
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, `businesses/${businessId}`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'businesses', businessId, 'members', uid),
        (snap) => {
          if (snap.exists()) {
            const m = snap.data() as BusinessMember;
            setCurrentMember(m);
            if (!isSuperAdmin(user.email) && !hasRolePermission(m.role, 'pos')) {
              setActiveView('inventory');
            }
          }
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, `businesses/${businessId}/members/${uid}`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'businesses', businessId, 'members'),
        (snap) => {
          setMembers(snap.docs.map((d) => d.data() as BusinessMember));
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/members`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'businesses', businessId, 'products'),
          where('businessId', '==', businessId),
          limit(500)
        ),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Product, 'id'>) }))
            .sort((a, b) => a.name.localeCompare(b.name, 'es'));
          setProducts(list);
          writeCachedProducts(businessId, list);
          if (snap.metadata.hasPendingWrites) setHasPendingWrites(true);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/products`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'businesses', businessId, 'categories'),
          where('businessId', '==', businessId),
          limit(100)
        ),
        (snap) => {
          const list = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<CategoryRecord, 'id'>),
          }));
          setCategories(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/categories`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'businesses', businessId, 'sales'),
          where('businessId', '==', businessId),
          limit(300)
        ),
        (snap) => {
          const list = sortByDateDesc(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Sale, 'id'>) }))
          );
          setSales(list);
          setHasPendingWrites(snap.metadata.hasPendingWrites);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/sales`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'businesses', businessId, 'cashSessions'),
          where('businessId', '==', businessId),
          limit(100)
        ),
        (snap) => {
          const list = sortByDateDesc(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CashSession, 'id'>) }))
          );
          setSessions(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/cashSessions`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'businesses', businessId, 'cashMovements'),
          where('businessId', '==', businessId),
          limit(200)
        ),
        (snap) => {
          const list = sortByDateDesc(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CashMovement, 'id'>) }))
          );
          setMovements(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/cashMovements`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'businesses', businessId, 'backups'),
          where('businessId', '==', businessId),
          limit(50)
        ),
        (snap) => {
          const list = sortByDateDesc(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BackupRecord, 'id'>) }))
          );
          setBackups(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/backups`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'businesses', businessId, 'customers'),
          where('businessId', '==', businessId),
          limit(300)
        ),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<Customer, 'id'>) }))
            .sort((a, b) => a.name.localeCompare(b.name, 'es'));
          setCustomers(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/customers`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'businesses', businessId, 'customerPayments'),
          where('businessId', '==', businessId),
          limit(300)
        ),
        (snap) => {
          const list = sortByDateDesc(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomerPayment, 'id'>) }))
          );
          setCustomerPayments(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/customerPayments`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'businesses', businessId, 'stockMovements'),
          where('businessId', '==', businessId),
          limit(300)
        ),
        (snap) => {
          const list = sortByDateDesc(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StockMovement, 'id'>) }))
          );
          setStockMovements(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/stockMovements`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'businesses', businessId, 'paymentTerminals'),
          where('businessId', '==', businessId),
          limit(50)
        ),
        (snap) => {
          const list = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentTerminal, 'id'>) }))
            .sort((a, b) => a.name.localeCompare(b.name, 'es'));
          setPaymentTerminals(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/paymentTerminals`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'businesses', businessId, 'terminalTransactions'),
          where('businessId', '==', businessId),
          limit(200)
        ),
        (snap) => {
          const list = sortByDateDesc(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TerminalTransaction, 'id'>) }))
          );
          setTerminalTransactions(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/terminalTransactions`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'businesses', businessId, 'taxConfig', 'default'),
        (snap) => {
          if (snap.exists()) {
            setTaxConfig(snap.data() as TaxServiceConfig);
          } else {
            setTaxConfig(null);
          }
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, `businesses/${businessId}/taxConfig/default`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'businesses', businessId, 'taxDocuments'),
          where('businessId', '==', businessId),
          limit(200)
        ),
        (snap) => {
          const list = sortByDateDesc(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TaxDocument, 'id'>) }))
          );
          setTaxDocuments(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/taxDocuments`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'businessInvites'),
          where('invitedBy', '==', uid),
          limit(50)
        ),
        (snap) => {
          const list = sortByDateDesc(
            snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<BusinessInvite, 'id'>) }))
              .filter((inv) => inv.businessId === businessId)
          );
          setSentInvites(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, 'businessInvites');
        }
      )
    );

    // Hydrate cached per-user settings immediately for offline boot
    const cached = readCachedUserSettings(uid, businessId);
    setUserSettings(cached || DEFAULT_USER_SETTINGS(uid, businessId));

    unsubs.push(
      onSnapshot(
        doc(db, 'businesses', businessId, 'userSettings', uid),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as Partial<UserSettings>;
            const merged: UserSettings = {
              ...DEFAULT_USER_SETTINGS(uid, businessId),
              ...data,
              uid,
              businessId,
            };
            setUserSettings(merged);
            writeCachedUserSettings(merged);
          }
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, `businesses/${businessId}/userSettings/${uid}`);
        }
      )
    );

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, user, businessId]);

  // 4. Per-user memberships listener & system admins listener
  const currentMemberRole = currentMember?.role;
  const userIsPrimarySuperAdmin = isSuperAdmin(user?.email);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;
    if (userIsPrimarySuperAdmin) {
      setIsSelfSystemAdmin(true);
      return;
    }
    return onSnapshot(
      doc(db, 'admins', user.uid),
      (snap) => {
        setIsSelfSystemAdmin(snap.exists());
      },
      () => {
        setIsSelfSystemAdmin(false);
      }
    );
  }, [authReady, user, userIsPrimarySuperAdmin]);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;
    if (!userIsPrimarySuperAdmin && !isSelfSystemAdmin) {
      setSystemAdmins([]);
      return;
    }
    return onSnapshot(
      query(collection(db, 'admins'), limit(100)),
      (snap) => {
        setSystemAdmins(snap.docs.map((d) => d.data() as SystemAdminRecord));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'admins');
      }
    );
  }, [authReady, user, userIsPrimarySuperAdmin, isSelfSystemAdmin]);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !businessId || !currentMemberRole) return;
    const uid = user.uid;

    if (currentMemberRole === 'admin' || userIsPrimarySuperAdmin || isSelfSystemAdmin) {
      return onSnapshot(
        query(
          collection(db, 'businesses', businessId, 'memberships'),
          where('businessId', '==', businessId),
          limit(100)
        ),
        (snap) => {
          setMemberships(snap.docs.map((d) => d.data() as UserMembership));
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `businesses/${businessId}/memberships`);
        }
      );
    }

    return onSnapshot(
      doc(db, 'businesses', businessId, 'memberships', uid),
      (snap) => {
        if (snap.exists()) {
          setMemberships([snap.data() as UserMembership]);
        } else {
          setMemberships([]);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `businesses/${businessId}/memberships/${uid}`);
      }
    );
  }, [authReady, user, businessId, currentMemberRole, userIsPrimarySuperAdmin, isSelfSystemAdmin]);

  async function handleSaveUserSettings(next: UserSettings) {
    if (!user || !businessId) return;
    const normalized: UserSettings = {
      uid: user.uid,
      businessId,
      paperSize: next.paperSize,
      fontSize: next.fontSize,
      fontFamily: next.fontFamily,
      printTone: next.printTone,
      boldAll: Boolean(next.boldAll),
      printToneSound: next.printToneSound,
      copies: Math.max(1, Math.min(5, Math.round(Number(next.copies) || 1))),
      autoCut: Boolean(next.autoCut),
      openDrawer: Boolean(next.openDrawer),
      showBusinessMeta: Boolean(next.showBusinessMeta),
      showBarcodeFolio: Boolean(next.showBarcodeFolio),
      selectedDriverId: (next.selectedDriverId || '').slice(0, 64),
      scannerMode: next.scannerMode,
      scannerSuffix: next.scannerSuffix,
      scannerPrefixStrip: (next.scannerPrefixStrip || '').slice(0, 20),
      scannerBurstMs: Math.max(20, Math.min(1000, Math.round(Number(next.scannerBurstMs) || 120))),
      scannerAutoAdd: Boolean(next.scannerAutoAdd),
      scanTone: next.scanTone,
      soundVolume: Math.max(0, Math.min(100, Math.round(Number(next.soundVolume) || 0))),
      vibrateOnScan: Boolean(next.vibrateOnScan),
    };

    setSavingSettings(true);
    setUserSettings(normalized);
    writeCachedUserSettings(normalized);

    try {
      await setDoc(doc(db, 'businesses', businessId, 'userSettings', user.uid), {
        ...normalized,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      if (navigator.onLine) {
        handleFirestoreError(err, OperationType.WRITE, `businesses/${businessId}/userSettings/${user.uid}`);
      }
    } finally {
      setSavingSettings(false);
    }
  }

  const activeSession = useMemo(
    () => sessions.find((s) => s.status === 'abierta') || null,
    [sessions]
  );

  // Load offline pending products for active business and auto-sync when online
  useEffect(() => {
    if (!businessId) {
      setPendingProducts([]);
      return;
    }
    setPendingProducts(loadPendingProducts(businessId));
  }, [businessId]);

  useEffect(() => {
    if (
      !isOnline ||
      !authReady ||
      !user ||
      !user.emailVerified ||
      !businessId ||
      !currentMember?.active
    ) {
      return;
    }
    const canWriteInventory =
      isSuperAdmin(user.email) ||
      isSelfSystemAdmin ||
      hasRolePermission(currentMember.role, 'inventory_write');
    if (!canWriteInventory || pendingProducts.length === 0) return;

    let cancelled = false;
    const runSync = async () => {
      try {
        const res = await syncPendingProductsQueue({
          businessId,
          uid: user.uid,
          existingMaxOrderNumber: getMaxOrderNumber(products),
        });
        if (!cancelled) {
          setPendingProducts(res.remaining);
        }
      } catch {
        // Keep queue intact for next retry
      }
    };
    void runSync();

    return () => {
      cancelled = true;
    };
  }, [
    isOnline,
    authReady,
    user,
    businessId,
    currentMember,
    isSelfSystemAdmin,
    pendingProducts.length,
    products,
  ]);

  const mergedProducts = useMemo(() => {
    if (pendingProducts.length === 0) return products;
    return [...pendingProducts.map(pendingItemToProduct), ...products].sort((a, b) =>
      a.name.localeCompare(b.name, 'es')
    );
  }, [pendingProducts, products]);

  // Loading state
  if (!authReady || bootLoading) {
    return (
      <div className="h-full bg-slate-50 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-slate-600">
          <div className="w-10 h-10 rounded-xl bg-teal-700 text-white flex items-center justify-center">
            <Barcode className="w-5 h-5" />
          </div>
          <p className="text-sm font-medium">Cargando CajaNube...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  if (!user.emailVerified) {
    return (
      <VerifyEmailScreen
        user={user}
        onVerified={() => setVerifiedTick((t) => t + 1)}
      />
    );
  }

  if (!businessId) {
    return (
      <OnboardingBusiness
        user={user}
        pendingInvites={pendingInvites}
        onCompleted={(id) => setBusinessId(id)}
      />
    );
  }

  if (!business || !currentMember) {
    return (
      <div className="h-full bg-slate-50 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-slate-600">
          <RefreshCw className="w-6 h-6 animate-spin text-teal-700" />
          <p className="text-sm font-medium">Sincronizando tu negocio...</p>
        </div>
      </div>
    );
  }

  if (!currentMember.active) {
    return (
      <div className="h-full bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
          <h1 className="text-lg font-semibold text-slate-900">Acceso suspendido</h1>
          <p className="text-sm text-slate-600">
            Tu usuario está desactivado en <strong>{business.name}</strong>. Solicita al administrador reactivar tu cuenta.
          </p>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="min-h-[42px] px-4 rounded-lg bg-slate-900 text-white text-sm font-medium"
          >
            Cerrar sesión
          </button>
        </div>
      </div>
    );
  }

  const effectiveSettings =
    userSettings && userSettings.uid === user.uid && userSettings.businessId === business.id
      ? userSettings
      : DEFAULT_USER_SETTINGS(user.uid, business.id);

  const isAdminUser = userIsPrimarySuperAdmin || isSelfSystemAdmin;
  const navItems: Array<{ id: AppView; label: string; icon: typeof ShoppingBag; show: boolean }> = [
    { id: 'pos', label: 'Vender', icon: ShoppingBag, show: isAdminUser || hasRolePermission(currentMember.role, 'pos') },
    { id: 'inventory', label: 'Inventario', icon: Package, show: true },
    { id: 'customers', label: 'Clientes', icon: UserCheck, show: true },
    { id: 'cash', label: 'Caja', icon: Wallet, show: isAdminUser || hasRolePermission(currentMember.role, 'cash') },
    { id: 'reports', label: 'Reportes', icon: BarChart3, show: true },
    { id: 'membership', label: 'Membresía', icon: CreditCard, show: true },
    { id: 'team', label: 'Usuarios', icon: Users, show: true },
    { id: 'settings', label: 'Ajustes', icon: Settings, show: true },
  ];

  const visibleNav = navItems.filter((item) => item.show);
  const viewTitles: Record<AppView, string> = {
    pos: 'Punto de Venta',
    inventory: 'Inventario',
    customers: 'Clientes y Fiado',
    cash: 'Control de Caja',
    reports: 'Reportes de Ventas',
    membership: 'Membresía',
    team: 'Usuarios y Roles',
    settings: 'Configuración y Hardware',
  };

  return (
    <div className="h-full bg-slate-50 flex flex-col lg:flex-row overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-[240px] bg-slate-900 text-slate-300 flex-col shrink-0 no-print">
        <div className="h-14 px-5 flex items-center gap-2.5 border-b border-slate-800">
          {business.logoDataUrl ? (
            <img
              src={business.logoDataUrl}
              alt={business.name}
              className="w-8 h-8 rounded-lg bg-white object-contain p-0.5 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-teal-600 text-white flex items-center justify-center shrink-0">
              <Barcode className="w-4 h-4" />
            </div>
          )}
          <span className="text-base font-bold text-white tracking-tight truncate">
            {business.name || 'CajaNube'}
          </span>
        </div>

        <div className="px-4 py-3 border-b border-slate-800">
          <p className="text-xs font-semibold text-white truncate">{business.name}</p>
          <p className="text-[11px] text-slate-400 truncate mt-0.5">
            {currentMember.displayName} · {ROLE_LABELS[currentMember.role]}
          </p>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveView(id)}
              className={`w-full min-h-[42px] px-3 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap ${
                activeView === id
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-800 space-y-2">
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="w-full min-h-[40px] px-3 rounded-lg flex items-center gap-3 text-xs font-medium text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Cerrar sesión</span>
          </button>
          <p className="px-3 text-[11px] text-slate-500 font-mono tabular-nums">
            Versión v{CURRENT_APP_VERSION}
          </p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Top Bar (compact 52px on mobile, 56px on desktop) */}
        <header className="h-[52px] lg:h-14 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            {business.logoDataUrl ? (
              <img
                src={business.logoDataUrl}
                alt={business.name}
                className="lg:hidden w-7 h-7 rounded-md bg-white border border-slate-200 object-contain p-0.5 shrink-0"
              />
            ) : (
              <div className="lg:hidden w-7 h-7 rounded-md bg-teal-700 text-white flex items-center justify-center shrink-0">
                <Barcode className="w-4 h-4" />
              </div>
            )}
            <h1 className="text-sm lg:text-base font-semibold text-slate-900 truncate">
              {viewTitles[activeView]}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${
                !isOnline
                  ? 'text-amber-700'
                  : hasPendingWrites || pendingProducts.length > 0
                  ? 'text-teal-700'
                  : 'text-green-700'
              }`}
              title={
                !isOnline
                  ? 'Trabajando sin conexión. Los datos se subirán automáticamente al volver la red.'
                  : hasPendingWrites || pendingProducts.length > 0
                  ? 'Sincronizando cambios pendientes...'
                  : 'Conectado y sincronizado en la nube'
              }
            >
              {!isOnline ? (
                <CloudOff className="w-4 h-4 shrink-0" />
              ) : hasPendingWrites || pendingProducts.length > 0 ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Wifi className="w-4 h-4 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {!isOnline
                  ? 'Modo offline'
                  : hasPendingWrites || pendingProducts.length > 0
                  ? 'Sincronizando'
                  : 'En línea'}
              </span>
            </div>

            <PWAInstallButton compact />
          </div>
        </header>

        {/* Active View Content */}
        <main
          className={`flex-1 min-h-0 ${
            activeView === 'pos' ? 'flex flex-col overflow-hidden' : 'overflow-y-auto'
          }`}
        >
          {activeView === 'pos' && (
            <POSView
              business={business}
              member={currentMember}
              products={mergedProducts}
              categories={categories}
              customers={customers}
              terminals={paymentTerminals}
              taxConfig={taxConfig}
              activeSession={activeSession}
              userSettings={effectiveSettings}
              onGoToCash={() => setActiveView('cash')}
              onGoToInventory={() => setActiveView('inventory')}
              onGoToCustomers={() => setActiveView('customers')}
              onSaleCompleted={() => undefined}
            />
          )}
          {activeView === 'inventory' && (
            <InventoryView
              business={business}
              member={currentMember}
              products={mergedProducts}
              categories={categories}
              stockMovements={stockMovements}
              pendingOfflineCount={pendingProducts.length}
              onPendingProductsChanged={() => {
                if (businessId) setPendingProducts(loadPendingProducts(businessId));
              }}
            />
          )}
          {activeView === 'customers' && (
            <CustomersView
              business={business}
              member={currentMember}
              customers={customers}
              payments={customerPayments}
              sales={sales}
              activeSession={activeSession}
              isSystemAdmin={isAdminUser}
            />
          )}
          {activeView === 'cash' && (
            <CashControlView
              business={business}
              member={currentMember}
              activeSession={activeSession}
              sessions={sessions}
              movements={movements}
            />
          )}
          {activeView === 'reports' && (
            <ReportsView
              business={business}
              member={currentMember}
              sales={sales}
              categories={categories}
              userSettings={effectiveSettings}
              isSystemAdmin={isAdminUser}
            />
          )}
          {activeView === 'membership' && (
            <MembershipView
              business={business}
              currentMember={currentMember}
              members={members}
              memberships={memberships}
              systemAdmins={systemAdmins}
              currentUserEmail={user.email || ''}
            />
          )}
          {activeView === 'team' && (
            <TeamRolesView
              business={business}
              member={currentMember}
              members={members}
              invites={sentInvites}
              isSystemAdmin={isAdminUser}
            />
          )}
          {activeView === 'settings' && (
            <SettingsView
              user={user}
              business={business}
              member={currentMember}
              products={mergedProducts}
              sales={sales}
              sessions={sessions}
              backups={backups}
              customers={customers}
              customerPayments={customerPayments}
              stockMovements={stockMovements}
              terminals={paymentTerminals}
              terminalTransactions={terminalTransactions}
              taxConfig={taxConfig}
              taxDocuments={taxDocuments}
              isOnline={isOnline}
              hasPendingWrites={hasPendingWrites || pendingProducts.length > 0}
              userSettings={effectiveSettings}
              onSaveUserSettings={handleSaveUserSettings}
              savingSettings={savingSettings}
              isSystemAdmin={isAdminUser}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (Thumb zone, <= 15% sticky height combined with 52px header) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 h-16 pb-safe no-print">
        {(
          [
            { id: 'pos', label: 'Vender', icon: ShoppingBag, show: isAdminUser || hasRolePermission(currentMember.role, 'pos') },
            { id: 'inventory', label: 'Inventario', icon: Package, show: true },
            { id: 'cash', label: 'Caja', icon: Wallet, show: isAdminUser || hasRolePermission(currentMember.role, 'cash') },
            { id: 'reports', label: 'Reportes', icon: BarChart3, show: true },
          ] as const
        )
          .filter((t) => t.show)
          .map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveView(id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium min-h-[44px] ${
                activeView === id ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          ))}
        <button
          type="button"
          onClick={() => setMobileMoreOpen(true)}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium min-h-[44px] ${
            activeView === 'customers' ||
            activeView === 'membership' ||
            activeView === 'team' ||
            activeView === 'settings'
              ? 'text-teal-700'
              : 'text-slate-500'
          }`}
        >
          <Menu className="w-5 h-5" />
          <span>Más</span>
        </button>
      </nav>

      {/* Mobile More Drawer */}
      {mobileMoreOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-slate-900/50 flex flex-col justify-end no-print">
          <div className="bg-white rounded-t-2xl border-t border-slate-200 p-5 pb-safe space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">{business.name}</p>
                <p className="text-xs text-slate-500">
                  {currentMember.displayName} · {ROLE_LABELS[currentMember.role]} ·{' '}
                  <span className="font-mono tabular-nums">v{CURRENT_APP_VERSION}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Cerrar menú"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setActiveView('customers');
                setMobileMoreOpen(false);
              }}
              className="w-full min-h-[48px] px-3 rounded-lg flex items-center gap-3 text-sm font-medium text-slate-800 hover:bg-slate-100"
            >
              <UserCheck className="w-5 h-5 text-teal-700" />
              <span>Clientes y fiado</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveView('membership');
                setMobileMoreOpen(false);
              }}
              className="w-full min-h-[48px] px-3 rounded-lg flex items-center gap-3 text-sm font-medium text-slate-800 hover:bg-slate-100"
            >
              <CreditCard className="w-5 h-5 text-teal-700" />
              <span>Membresía</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveView('team');
                setMobileMoreOpen(false);
              }}
              className="w-full min-h-[48px] px-3 rounded-lg flex items-center gap-3 text-sm font-medium text-slate-800 hover:bg-slate-100"
            >
              <Users className="w-5 h-5 text-teal-700" />
              <span>Usuarios y roles</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveView('settings');
                setMobileMoreOpen(false);
              }}
              className="w-full min-h-[48px] px-3 rounded-lg flex items-center gap-3 text-sm font-medium text-slate-800 hover:bg-slate-100"
            >
              <Settings className="w-5 h-5 text-teal-700" />
              <span>Configuración y hardware</span>
            </button>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="w-full min-h-[48px] px-3 rounded-lg flex items-center gap-3 text-sm font-medium text-red-700 hover:bg-red-50"
            >
              <LogOut className="w-5 h-5" />
              <span>Cerrar sesión</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <div className="h-dvh flex flex-col overflow-hidden bg-white pt-safe">
        <UpdateBanner />
        <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50">
          <CajaNubeApp />
        </div>
      </div>
    </ErrorBoundary>
  );
}
