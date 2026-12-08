import { BillingCycle, Subscription, Warranty } from '../types';
import {
  calculateLocalDaysUntil,
  formatLocalIsoDate,
  parseLocalDate,
} from './reminderScheduler';

export interface UpcomingEntry {
  id: string;
  kind: 'subscription' | 'warranty';
  title: string;
  date: string;
  daysUntil: number;
  subscription?: Subscription;
  warranty?: Warranty;
}

export function toMonthlyCost(amount: number, cycle: BillingCycle): number {
  const val = Number(amount) || 0;
  switch (cycle) {
    case 'weekly':
      return val * (52 / 12);
    case 'monthly':
      return val;
    case 'quarterly':
      return val / 3;
    case 'yearly':
      return val / 12;
    default:
      return val;
  }
}

export function toYearlyCost(amount: number, cycle: BillingCycle): number {
  const val = Number(amount) || 0;
  switch (cycle) {
    case 'weekly':
      return val * 52;
    case 'monthly':
      return val * 12;
    case 'quarterly':
      return val * 4;
    case 'yearly':
      return val;
    default:
      return val * 12;
  }
}

export function computeBudgetSharePct(
  itemMonthlyCost: number,
  totalMonthlyCost: number
): number {
  if (!totalMonthlyCost || totalMonthlyCost <= 0 || !itemMonthlyCost || itemMonthlyCost <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((itemMonthlyCost / totalMonthlyCost) * 100));
}

export function sortSubscriptionsByUrgency(
  subs: Subscription[],
  now: Date = new Date()
): Subscription[] {
  return [...subs].sort((a, b) => {
    if (a.isActive !== b.isActive) {
      return a.isActive ? -1 : 1;
    }
    const dA = calculateLocalDaysUntil(a.nextBillingDate, now);
    const dB = calculateLocalDaysUntil(b.nextBillingDate, now);
    return dA - dB;
  });
}

export function sortWarrantiesByUrgency(
  wars: Warranty[],
  now: Date = new Date()
): Warranty[] {
  return [...wars].sort((a, b) => {
    const dA = calculateLocalDaysUntil(a.expiryDate, now);
    const dB = calculateLocalDaysUntil(b.expiryDate, now);
    const activeA = dA >= 0;
    const activeB = dB >= 0;
    if (activeA !== activeB) {
      return activeA ? -1 : 1;
    }
    if (activeA && activeB) {
      return dA - dB; // soonest expiring first
    }
    return dB - dA; // most recently expired first
  });
}

export function getUpcomingItemsNext30Days(
  subs: Subscription[],
  wars: Warranty[],
  now: Date = new Date()
): UpcomingEntry[] {
  const entries: UpcomingEntry[] = [];

  for (const sub of subs) {
    if (!sub.isActive) continue;
    const days = calculateLocalDaysUntil(sub.nextBillingDate, now);
    if (days >= -7 && days <= 30) {
      entries.push({
        id: `sub_${sub.id}`,
        kind: 'subscription',
        title: `${sub.name} renewal`,
        date: sub.nextBillingDate,
        daysUntil: days,
        subscription: sub,
      });
    }
  }

  for (const war of wars) {
    const days = calculateLocalDaysUntil(war.expiryDate, now);
    if (days >= -7 && days <= 30) {
      entries.push({
        id: `war_${war.id}`,
        kind: 'warranty',
        title: `${war.itemName} coverage`,
        date: war.expiryDate,
        daysUntil: days,
        warranty: war,
      });
    }
  }

  entries.sort((a, b) => a.daysUntil - b.daysUntil);
  return entries;
}

export function computeNext30DaysDueTotal(
  subs: Subscription[],
  convertFn: (amt: number, fromCurr: string) => number,
  now: Date = new Date()
): number {
  let sum = 0;
  for (const sub of subs) {
    if (!sub.isActive) continue;
    const days = calculateLocalDaysUntil(sub.nextBillingDate, now);
    if (days >= -7 && days <= 30) {
      sum += convertFn(sub.amount || 0, sub.currency || 'USD');
    }
  }
  return Math.round(sum * 100) / 100;
}

export function normalizeFlexibleDate(input: string): string | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  // Accept YYYY-MM-DD, YYYY-M-D, YYYY/MM/DD, YYYY/M/D (plus optional T... suffix)
  const match = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (!match) return null;

  const padded = `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  const parsed = parseLocalDate(padded, 0, 0);
  if (!parsed) return null;
  return formatLocalIsoDate(parsed);
}
