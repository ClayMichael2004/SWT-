import React, { createContext, useContext, useState, useEffect } from 'react';
import { Subscription, Warranty, DashboardStats, SpendingCategory } from '../types';
import { INITIAL_SUBSCRIPTIONS, INITIAL_WARRANTIES } from '../data/mockData';

interface AppContextType {
  subscriptions: Subscription[];
  warranties: Warranty[];
  isPrivacyMasked: boolean;
  togglePrivacyMask: () => void;
  isOffline: boolean;
  toggleOfflineMode: () => void;
  activeCurrency: string;
  setActiveCurrency: (curr: string) => void;
  stats: DashboardStats;
  spendingCategories: SpendingCategory[];
  addSubscription: (sub: Omit<Subscription, 'id'>) => void;
  toggleSubscriptionActive: (id: string) => void;
  deleteSubscription: (id: string) => void;
  addWarranty: (war: Omit<Warranty, 'id' | 'totalDurationDays' | 'daysRemaining'>) => void;
  deleteWarranty: (id: string) => void;
  formatMoney: (amount: number) => string;
  // Modal Triggers
  isAddSubModalOpen: boolean;
  setIsAddSubModalOpen: (open: boolean) => void;
  isAddWarModalOpen: boolean;
  setIsAddWarModalOpen: (open: boolean) => void;
  selectedClaimWarranty: Warranty | null;
  setSelectedClaimWarranty: (war: Warranty | null) => void;
  isLocked: boolean;
  unlockApp: () => void;
  lockApp: () => void;
  unlockVault: () => void;
  lockVault: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [subscriptions, setSubscriptions] = useState<Subscription[]>(INITIAL_SUBSCRIPTIONS);
  const [warranties, setWarranties] = useState<Warranty[]>(INITIAL_WARRANTIES);
  const [isPrivacyMasked, setIsPrivacyMasked] = useState<boolean>(false);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [activeCurrency, setActiveCurrency] = useState<string>('USD');
  const [isLocked, setIsLocked] = useState<boolean>(false);

  // Modals
  const [isAddSubModalOpen, setIsAddSubModalOpen] = useState(false);
  const [isAddWarModalOpen, setIsAddWarModalOpen] = useState(false);
  const [selectedClaimWarranty, setSelectedClaimWarranty] = useState<Warranty | null>(null);

  const togglePrivacyMask = () => setIsPrivacyMasked((prev) => !prev);
  const toggleOfflineMode = () => setIsOffline((prev) => !prev);
  const unlockApp = () => setIsLocked(false);
  const lockApp = () => setIsLocked(true);

  // Currency symbols
  const currencySymbols: Record<string, string> = {
    USD: '$',
    EUR: '€',
    GBP: '£',
    KES: 'KSh ',
  };

  const formatMoney = (amount: number): string => {
    if (isPrivacyMasked) return '••••';
    const sym = currencySymbols[activeCurrency] || '$';
    return `${sym}${amount.toFixed(2)}`;
  };

  // Calculate dynamic stats
  const activeSubs = subscriptions.filter((s) => s.isActive);
  const monthlyBurn = activeSubs.reduce((acc, sub) => {
    if (sub.billingCycle === 'yearly') return acc + sub.amount / 12;
    if (sub.billingCycle === 'quarterly') return acc + sub.amount / 3;
    if (sub.billingCycle === 'weekly') return acc + sub.amount * 4.33;
    return acc + sub.amount;
  }, 0);

  const activeWarrantiesCount = warranties.filter((w) => w.daysRemaining > 0).length;
  const expiringWarrantiesCount = warranties.filter((w) => w.daysRemaining > 0 && w.daysRemaining <= 30).length;
  const renewalsNext7DaysCount = activeSubs.filter((s) => {
    // For demo purposes, consider subs renewing on or before Nov 11 as next 7 days
    return s.nextBillingDate <= '2026-11-11';
  }).length;

  const stats: DashboardStats = {
    monthlyBurn: parseFloat(monthlyBurn.toFixed(2)),
    annualBurn: parseFloat((monthlyBurn * 12).toFixed(2)),
    activeSubscriptionsCount: activeSubs.length,
    activeWarrantiesCount,
    expiringWarrantiesCount,
    renewalsNext7DaysCount,
  };

  // Spending categories breakdown
  const categoryTotals: Record<string, number> = {};
  activeSubs.forEach((sub) => {
    categoryTotals[sub.category] = (categoryTotals[sub.category] || 0) + sub.amount;
  });

  const categoryColors: Record<string, string> = {
    DevOps: '#3B82F6',
    Streaming: '#E50914',
    Productivity: '#10A37F',
    Fitness: '#A855F7',
    Utilities: '#F59E0B',
  };

  const spendingCategories: SpendingCategory[] = Object.keys(categoryTotals).map((cat) => ({
    name: cat,
    amount: categoryTotals[cat],
    percentage: monthlyBurn > 0 ? Math.round((categoryTotals[cat] / monthlyBurn) * 100) : 0,
    color: categoryColors[cat] || '#00E599',
  }));

  const addSubscription = (sub: Omit<Subscription, 'id'>) => {
    const newSub: Subscription = {
      ...sub,
      id: `sub-${Date.now()}`,
    };
    setSubscriptions((prev) => [newSub, ...prev]);
  };

  const toggleSubscriptionActive = (id: string) => {
    setSubscriptions((prev) =>
      prev.map((s) => (s.id === id ? { ...s, isActive: !s.isActive } : s))
    );
  };

  const deleteSubscription = (id: string) => {
    setSubscriptions((prev) => prev.filter((s) => s.id !== id));
  };

  const addWarranty = (war: Omit<Warranty, 'id' | 'totalDurationDays' | 'daysRemaining'>) => {
    const pDate = new Date(war.purchaseDate);
    const eDate = new Date(war.expiryDate);
    const diffTime = eDate.getTime() - pDate.getTime();
    const totalDays = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
    const now = new Date('2026-11-04');
    const remainingTime = eDate.getTime() - now.getTime();
    const daysRem = Math.ceil(remainingTime / (1000 * 60 * 60 * 24));

    const newWar: Warranty = {
      ...war,
      id: `war-${Date.now()}`,
      totalDurationDays: totalDays,
      daysRemaining: daysRem,
    };
    setWarranties((prev) => [newWar, ...prev]);
  };

  const deleteWarranty = (id: string) => {
    setWarranties((prev) => prev.filter((w) => w.id !== id));
  };

  return (
    <AppContext.Provider
      value={{
        subscriptions,
        warranties,
        isPrivacyMasked,
        togglePrivacyMask,
        isOffline,
        toggleOfflineMode,
        activeCurrency,
        setActiveCurrency,
        stats,
        spendingCategories,
        addSubscription,
        toggleSubscriptionActive,
        deleteSubscription,
        addWarranty,
        deleteWarranty,
        formatMoney,
        isAddSubModalOpen,
        setIsAddSubModalOpen,
        isAddWarModalOpen,
        setIsAddWarModalOpen,
        selectedClaimWarranty,
        setSelectedClaimWarranty,
        isLocked,
        unlockApp,
        lockApp,
        unlockVault: unlockApp,
        lockVault: lockApp,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within an AppProvider');
  return context;
};
