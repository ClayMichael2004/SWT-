import { BillingCycle, Subscription, Warranty } from '../types';

export interface PlannedReminder {
  identifier: string;
  itemId: string;
  itemType: 'subscription' | 'warranty';
  milestoneKey: string;
  title: string;
  body: string;
  triggerDate: Date;
  isElapsedAlert?: boolean;
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;

export function parseReminderTime(timeStr?: string): { hour: number; minute: number } {
  if (!timeStr || typeof timeStr !== 'string') {
    return { hour: 9, minute: 0 };
  }
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) {
    return { hour: 9, minute: 0 };
  }
  const hour = Math.max(0, Math.min(23, parseInt(match[1], 10)));
  const minute = Math.max(0, Math.min(59, parseInt(match[2], 10)));
  if (Number.isNaN(hour) || Number.isNaN(minute)) {
    return { hour: 9, minute: 0 };
  }
  return { hour, minute };
}

export function formatReminderTime(hour: number, minute: number): string {
  const h = String(Math.max(0, Math.min(23, hour))).padStart(2, '0');
  const m = String(Math.max(0, Math.min(59, minute))).padStart(2, '0');
  return `${h}:${m}`;
}

export function parseLocalDate(
  dateStr: string,
  hour: number = 0,
  minute: number = 0
): Date | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const d = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}

export function formatLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function calculateLocalDaysUntil(
  dateStr: string,
  now: Date = new Date()
): number {
  const targetMidnight = parseLocalDate(dateStr, 0, 0,);
  if (!targetMidnight) return 0;
  const nowMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0
  );
  return Math.round((targetMidnight.getTime() - nowMidnight.getTime()) / MS_PER_DAY);
}

function addMonthsClamped(baseDate: Date, originalDay: number, months: number): Date {
  const nextMonthIndex = baseDate.getMonth() + months;
  const targetYear = baseDate.getFullYear() + Math.floor(nextMonthIndex / 12);
  const targetMonth = ((nextMonthIndex % 12) + 12) % 12;
  const maxDayInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const clampedDay = Math.min(originalDay, maxDayInMonth);
  return new Date(targetYear, targetMonth, clampedDay, 0, 0, 0, 0);
}

export function advanceBillingDate(
  dateStr: string,
  cycle: BillingCycle,
  now: Date = new Date()
): string {
  const start = parseLocalDate(dateStr, 0, 0);
  if (!start) return dateStr;

  const todayMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0
  );

  const originalDay = start.getDate();
  let cursor = new Date(start.getTime());
  let guard = 0;

  while (cursor.getTime() <= todayMidnight.getTime() && guard < 500) {
    guard += 1;
    switch (cycle) {
      case 'weekly':
        cursor = new Date(
          cursor.getFullYear(),
          cursor.getMonth(),
          cursor.getDate() + 7,
          0,
          0,
          0,
          0
        );
        break;
      case 'monthly':
        cursor = addMonthsClamped(cursor, originalDay, 1);
        break;
      case 'quarterly':
        cursor = addMonthsClamped(cursor, originalDay, 3);
        break;
      case 'yearly':
        cursor = addMonthsClamped(cursor, originalDay, 12);
        break;
      default:
        cursor = addMonthsClamped(cursor, originalDay, 1);
        break;
    }
  }

  return formatLocalIsoDate(cursor);
}

export function buildWarrantyReminders(
  warranty: Warranty,
  defaultReminderTime: string = '09:00',
  now: Date = new Date(),
  dismissedKeys: Set<string> = new Set(),
  firedElapsedKeys: Set<string> = new Set()
): PlannedReminder[] {
  const { hour, minute } = parseReminderTime(warranty.reminderTime || defaultReminderTime);
  const expiryAtTime = parseLocalDate(warranty.expiryDate, hour, minute);
  if (!expiryAtTime) return [];

  const plans: PlannedReminder[] = [];
  const daysUntil = calculateLocalDaysUntil(warranty.expiryDate, now);
  const brandPrefix = warranty.brand && warranty.brand !== 'General' ? `${warranty.brand} ` : '';

  const leadMilestones = [30, 7, 1];
  if (
    typeof warranty.reminderDaysBefore === 'number' &&
    warranty.reminderDaysBefore > 0 &&
    !leadMilestones.includes(warranty.reminderDaysBefore)
  ) {
    leadMilestones.push(warranty.reminderDaysBefore);
    leadMilestones.sort((a, b) => b - a);
  }

  for (const daysBefore of leadMilestones) {
    const milestoneKey = `war_${warranty.id}_${daysBefore}d`;
    if (dismissedKeys.has(milestoneKey)) continue;

    const triggerDate = new Date(expiryAtTime.getTime());
    triggerDate.setDate(triggerDate.getDate() - daysBefore);
    triggerDate.setHours(hour, minute, 0, 0);

    if (triggerDate.getTime() > now.getTime()) {
      plans.push({
        identifier: `swt_${milestoneKey}`,
        itemId: warranty.id,
        itemType: 'warranty',
        milestoneKey,
        title: `🛡️ Warranty Expiring in ${daysBefore} Day${daysBefore === 1 ? '' : 's'}`,
        body: `${brandPrefix}${warranty.itemName} coverage ends on ${warranty.expiryDate}. Tap Snooze or Cancel.`,
        triggerDate,
      });
    }
  }

  const dueKey = `war_${warranty.id}_due`;
  if (!dismissedKeys.has(dueKey)) {
    if (expiryAtTime.getTime() > now.getTime()) {
      plans.push({
        identifier: `swt_${dueKey}`,
        itemId: warranty.id,
        itemType: 'warranty',
        milestoneKey: dueKey,
        title: `⚠️ Warranty Expires Today: ${warranty.itemName}`,
        body: `${brandPrefix}${warranty.itemName} warranty coverage ends today (${warranty.expiryDate}). File any claim before coverage ends.`,
        triggerDate: expiryAtTime,
      });
    } else if (daysUntil === 0 && !firedElapsedKeys.has(dueKey)) {
      plans.push({
        identifier: `swt_${dueKey}`,
        itemId: warranty.id,
        itemType: 'warranty',
        milestoneKey: dueKey,
        title: `⚠️ Warranty Expires Today: ${warranty.itemName}`,
        body: `${brandPrefix}${warranty.itemName} warranty coverage ends today (${warranty.expiryDate}). Tap Snooze or Cancel.`,
        triggerDate: new Date(now.getTime() + 10_000),
        isElapsedAlert: true,
      });
    }
  }

  const elapsedKey = `war_${warranty.id}_elapsed`;
  if (daysUntil < 0 && !dismissedKeys.has(elapsedKey) && !firedElapsedKeys.has(elapsedKey)) {
    const daysAgo = Math.abs(daysUntil);
    plans.push({
      identifier: `swt_${elapsedKey}`,
      itemId: warranty.id,
      itemType: 'warranty',
      milestoneKey: elapsedKey,
      title: `⚠️ Warranty Expired: ${warranty.itemName}`,
      body: `${brandPrefix}${warranty.itemName} coverage ended on ${warranty.expiryDate} (${daysAgo} day${daysAgo === 1 ? '' : 's'} ago). Tap Snooze or Cancel.`,
      triggerDate: new Date(now.getTime() + 5_000),
      isElapsedAlert: true,
    });
  }

  return plans;
}

export function buildSubscriptionReminders(
  sub: Subscription,
  defaultReminderTime: string = '09:00',
  formatAmountFn: (amount: number, currency?: string) => string = (amt, cur) =>
    `${cur || 'USD'} ${amt.toFixed(2)}`,
  now: Date = new Date(),
  dismissedKeys: Set<string> = new Set(),
  firedElapsedKeys: Set<string> = new Set()
): PlannedReminder[] {
  if (!sub.isActive) return [];

  const { hour, minute } = parseReminderTime(sub.reminderTime || defaultReminderTime);
  const dueAtTime = parseLocalDate(sub.nextBillingDate, hour, minute);
  if (!dueAtTime) return [];

  const plans: PlannedReminder[] = [];
  const daysUntil = calculateLocalDaysUntil(sub.nextBillingDate, now);
  const amtText = formatAmountFn(sub.amount || 0, sub.currency);
  const leadDays =
    typeof sub.reminderDaysBefore === 'number' && sub.reminderDaysBefore > 0
      ? sub.reminderDaysBefore
      : 0;

  if (leadDays > 0) {
    const preKey = `sub_${sub.id}_pre_${leadDays}d`;
    if (!dismissedKeys.has(preKey)) {
      const triggerDate = new Date(dueAtTime.getTime());
      triggerDate.setDate(triggerDate.getDate() - leadDays);
      triggerDate.setHours(hour, minute, 0, 0);

      if (triggerDate.getTime() > now.getTime()) {
        plans.push({
          identifier: `swt_${preKey}`,
          itemId: sub.id,
          itemType: 'subscription',
          milestoneKey: preKey,
          title: `💳 ${sub.name} Renews in ${leadDays} Day${leadDays === 1 ? '' : 's'}`,
          body: `${amtText}/${sub.billingCycle} will bill on ${sub.nextBillingDate}. Tap Snooze or Cancel.`,
          triggerDate,
        });
      }
    }
  }

  if (leadDays !== 1) {
    const oneDayKey = `sub_${sub.id}_1d`;
    if (!dismissedKeys.has(oneDayKey)) {
      const triggerDate = new Date(dueAtTime.getTime());
      triggerDate.setDate(triggerDate.getDate() - 1);
      triggerDate.setHours(hour, minute, 0, 0);

      if (triggerDate.getTime() > now.getTime()) {
        plans.push({
          identifier: `swt_${oneDayKey}`,
          itemId: sub.id,
          itemType: 'subscription',
          milestoneKey: oneDayKey,
          title: `💳 ${sub.name} Renews Tomorrow`,
          body: `${amtText}/${sub.billingCycle} is due tomorrow (${sub.nextBillingDate}). Tap Snooze or Cancel.`,
          triggerDate,
        });
      }
    }
  }

  const dueKey = `sub_${sub.id}_due`;
  if (!dismissedKeys.has(dueKey)) {
    if (dueAtTime.getTime() > now.getTime()) {
      plans.push({
        identifier: `swt_${dueKey}`,
        itemId: sub.id,
        itemType: 'subscription',
        milestoneKey: dueKey,
        title: `💳 ${sub.name} Due Today`,
        body: `${amtText}/${sub.billingCycle} renewal is scheduled for today (${sub.nextBillingDate}).`,
        triggerDate: dueAtTime,
      });
    } else if (daysUntil === 0 && !firedElapsedKeys.has(dueKey)) {
      plans.push({
        identifier: `swt_${dueKey}`,
        itemId: sub.id,
        itemType: 'subscription',
        milestoneKey: dueKey,
        title: `💳 ${sub.name} Due Today`,
        body: `${amtText}/${sub.billingCycle} renewal is due today (${sub.nextBillingDate}). Tap Snooze or Cancel.`,
        triggerDate: new Date(now.getTime() + 10_000),
        isElapsedAlert: true,
      });
    }
  }

  if (daysUntil < 0) {
    const elapsedKey = `sub_${sub.id}_elapsed`;
    if (!dismissedKeys.has(elapsedKey) && !firedElapsedKeys.has(elapsedKey)) {
      const daysAgo = Math.abs(daysUntil);
      plans.push({
        identifier: `swt_${elapsedKey}`,
        itemId: sub.id,
        itemType: 'subscription',
        milestoneKey: elapsedKey,
        title: `💳 Payment Due: ${sub.name}`,
        body: `${amtText}/${sub.billingCycle} was due on ${sub.nextBillingDate} (${daysAgo} day${daysAgo === 1 ? '' : 's'} ago). Review or Snooze/Cancel.`,
        triggerDate: new Date(now.getTime() + 5_000),
        isElapsedAlert: true,
      });
    }

    const nextCycleDateStr = advanceBillingDate(sub.nextBillingDate, sub.billingCycle, now);
    const nextCycleAtTime = parseLocalDate(nextCycleDateStr, hour, minute);
    if (nextCycleAtTime && nextCycleAtTime.getTime() > now.getTime()) {
      if (leadDays > 0) {
        const nextPreKey = `sub_${sub.id}_next_pre_${leadDays}d`;
        if (!dismissedKeys.has(nextPreKey)) {
          const nextPreTrigger = new Date(nextCycleAtTime.getTime());
          nextPreTrigger.setDate(nextPreTrigger.getDate() - leadDays);
          nextPreTrigger.setHours(hour, minute, 0, 0);
          if (nextPreTrigger.getTime() > now.getTime()) {
            plans.push({
              identifier: `swt_${nextPreKey}`,
              itemId: sub.id,
              itemType: 'subscription',
              milestoneKey: nextPreKey,
              title: `💳 ${sub.name} Renews in ${leadDays} Day${leadDays === 1 ? '' : 's'}`,
              body: `${amtText}/${sub.billingCycle} upcoming renewal on ${nextCycleDateStr}.`,
              triggerDate: nextPreTrigger,
            });
          }
        }
      }

      const nextDueKey = `sub_${sub.id}_next_due`;
      if (!dismissedKeys.has(nextDueKey)) {
        plans.push({
          identifier: `swt_${nextDueKey}`,
          itemId: sub.id,
          itemType: 'subscription',
          milestoneKey: nextDueKey,
          title: `💳 ${sub.name} Due Today`,
          body: `${amtText}/${sub.billingCycle} renewal is scheduled for today (${nextCycleDateStr}).`,
          triggerDate: nextCycleAtTime,
        });
      }
    }
  }

  return plans;
}
