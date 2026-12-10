import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { AppNotification, AppSettings, Subscription, Warranty } from '../types';
import {
  buildSubscriptionReminders,
  buildWarrantyReminders,
  PlannedReminder,
} from './reminderScheduler';

export const REMINDER_CHANNEL_ID = 'swt_reminders_v2';
export const ACTIVITY_CHANNEL_ID = 'swt_activity_v1';
export const REMINDER_CATEGORY_ID = 'SWT_REMINDER_ACTIONS';

export const ACTION_SNOOZE_15M = 'SNOOZE_15M';
export const ACTION_SNOOZE_1H = 'SNOOZE_1H';
export const ACTION_CANCEL = 'CANCEL_REMINDER';
export const BACKGROUND_NOTIFICATION_ACTION_TASK = 'SWT_BACKGROUND_NOTIFICATION_ACTION_TASK';

const NOTIFICATIONS_STORAGE_KEY = '@swt_notifications_v1';
const LEGACY_NOTIFICATIONS_STORAGE_KEY = '@swt_vault_notifications_v1';
const DISMISSED_MILESTONES_KEY = '@swt_dismissed_milestones_v1';
const FIRED_ELAPSED_KEY = '@swt_fired_elapsed_v1';
const HANDLED_RESPONSES_KEY = '@swt_handled_responses_v1';

// Configure notification behavior: always show heads-up banner, list entry, play sound, set badge
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    priority: Notifications.AndroidNotificationPriority.MAX,
  }),
});

export interface NotificationPermissionState {
  granted: boolean;
  status: string;
  canAskAgain: boolean;
}

export interface ActiveReminderAlertPayload {
  id: string;
  title: string;
  body: string;
  itemId?: string;
  itemType?: 'subscription' | 'warranty';
  milestoneKey?: string;
  userId?: string;
}

export interface HandleNotificationResponseResult {
  handled: boolean;
  action: 'snooze_15m' | 'snooze_1h' | 'cancel' | 'open_alert' | 'ignored';
  openAlertModal?: boolean;
  payload?: ActiveReminderAlertPayload;
  feedbackMessage?: string;
}

const defaultInitialNotifications: AppNotification[] = [
  {
    id: 'notif_welcome',
    title: 'Welcome to SWT',
    message: 'Your account is ready. Tap the + button to add recurring plans or scan receipts.',
    date: 'Just now',
    type: 'general',
    isRead: false,
  },
];

// In-memory cache + AsyncStorage dedupe set so a single notification response
// triggered across both TaskManager and foreground listener executes only once.
const memoryHandledResponses = new Set<string>();
let channelsInitialized = false;

async function readStringArray(key: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeStringArray(key: string, items: string[]): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(items));
  } catch (e) {
    console.warn(`Failed to write ${key}:`, e);
  }
}

async function getDismissedSet(): Promise<Set<string>> {
  return new Set(await readStringArray(DISMISSED_MILESTONES_KEY));
}

async function addDismissedKeys(keys: string[]): Promise<void> {
  if (!keys.length) return;
  const current = await getDismissedSet();
  keys.forEach((k) => {
    if (k) current.add(k);
  });
  await writeStringArray(DISMISSED_MILESTONES_KEY, Array.from(current));
}

async function clearDismissedAndFiredForPrefix(prefix: string): Promise<void> {
  const [dismissed, fired] = await Promise.all([
    readStringArray(DISMISSED_MILESTONES_KEY),
    readStringArray(FIRED_ELAPSED_KEY),
  ]);
  await Promise.all([
    writeStringArray(
      DISMISSED_MILESTONES_KEY,
      dismissed.filter((k) => !k.startsWith(prefix))
    ),
    writeStringArray(
      FIRED_ELAPSED_KEY,
      fired.filter((k) => !k.startsWith(prefix))
    ),
  ]);
}

async function getFiredElapsedSet(): Promise<Set<string>> {
  return new Set(await readStringArray(FIRED_ELAPSED_KEY));
}

async function addFiredElapsedKeys(keys: string[]): Promise<void> {
  if (!keys.length) return;
  const current = await getFiredElapsedSet();
  keys.forEach((k) => {
    if (k) current.add(k);
  });
  await writeStringArray(FIRED_ELAPSED_KEY, Array.from(current));
}

async function markResponseHandledOnce(
  notificationId: string,
  actionIdentifier: string
): Promise<boolean> {
  if (!notificationId || !actionIdentifier) return true;
  // Never permanently block tapping the notification body itself if user re-opens
  if (actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
    return true;
  }

  const dedupeKey = `${notificationId}:${actionIdentifier}`;
  if (memoryHandledResponses.has(dedupeKey)) {
    return false;
  }
  memoryHandledResponses.add(dedupeKey);

  try {
    const now = Date.now();
    const raw = await AsyncStorage.getItem(HANDLED_RESPONSES_KEY);
    const parsed: Record<string, number> = raw ? JSON.parse(raw) : {};

    // Prune entries older than 24h
    const cleaned: Record<string, number> = {};
    for (const [k, ts] of Object.entries(parsed)) {
      if (typeof ts === 'number' && now - ts < 24 * 60 * 60 * 1000) {
        cleaned[k] = ts;
      }
    }

    if (cleaned[dedupeKey]) {
      return false;
    }

    cleaned[dedupeKey] = now;
    await AsyncStorage.setItem(HANDLED_RESPONSES_KEY, JSON.stringify(cleaned));
    return true;
  } catch {
    return true;
  }
}

function parseScheduledTriggerDate(trigger: any): Date | null {
  if (!trigger || typeof trigger !== 'object') return null;
  const rawVal = trigger.value ?? trigger.timestamp ?? trigger.date;
  if (typeof rawVal === 'number' && rawVal > 0) {
    return new Date(rawVal);
  }
  if (typeof rawVal === 'string') {
    const d = new Date(rawVal);
    if (!Number.isNaN(d.getTime())) return d;
  }
  if (trigger.dateComponents && typeof trigger.dateComponents === 'object') {
    const dc = trigger.dateComponents;
    if (typeof dc.year === 'number' && typeof dc.month === 'number' && typeof dc.day === 'number') {
      return new Date(
        dc.year,
        dc.month - 1,
        dc.day,
        dc.hour || 0,
        dc.minute || 0,
        dc.second || 0
      );
    }
  }
  return null;
}

export interface ExtractedResponsePayload {
  actionIdentifier: string;
  notificationIdentifier: string;
  title: string;
  body: string;
  data: Record<string, any>;
}

export function extractResponsePayload(rawResponse: any): ExtractedResponsePayload | null {
  if (!rawResponse || typeof rawResponse !== 'object') return null;

  const actionIdentifier =
    typeof rawResponse.actionIdentifier === 'string'
      ? rawResponse.actionIdentifier
      : Notifications.DEFAULT_ACTION_IDENTIFIER;

  const notification = rawResponse.notification;
  const request = notification?.request || rawResponse.request;
  if (!request || typeof request !== 'object') return null;

  const notificationIdentifier =
    typeof request.identifier === 'string' ? request.identifier : `notif_${Date.now()}`;
  const content = request.content || {};

  let data: Record<string, any> = {};
  if (content.data && typeof content.data === 'object') {
    data = { ...content.data };
  } else if (typeof content.dataString === 'string' && content.dataString.trim()) {
    // Android NotificationSerializer places local notification data into content.dataString
    try {
      const parsed = JSON.parse(content.dataString);
      if (parsed && typeof parsed === 'object') {
        data = parsed;
      }
    } catch {
      // ignore malformed JSON
    }
  }

  const title =
    (typeof content.title === 'string' && content.title) ||
    (typeof data.title === 'string' && data.title) ||
    'SWT Reminder';

  const body =
    (typeof content.body === 'string' && content.body) ||
    (typeof data.body === 'string' && data.body) ||
    'You have an active subscription or warranty reminder.';

  return {
    actionIdentifier,
    notificationIdentifier,
    title,
    body,
    data,
  };
}

function defaultFormatAmount(amount: number, currency?: string): string {
  const symbols: Record<string, string> = {
    USD: '$',
    EUR: '€',
    KES: 'KSh ',
    GBP: '£',
  };
  const sym = symbols[currency || 'USD'] || '$';
  return `${sym}${(amount || 0).toFixed(2)}`;
}

export const notificationService = {
  // Ensure Android notification channels & Snooze/Cancel action category exist
  ensureChannelsAndCategories: async (): Promise<void> => {
    if (Platform.OS === 'web') return;

    try {
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
          name: 'SWT Expiry & Renewal Reminders',
          description:
            'High-priority heads-up alerts with reminder chime for subscriptions and warranties',
          importance: Notifications.AndroidImportance.MAX,
          sound: 'swt_reminder.wav',
          audioAttributes: {
            usage: Notifications.AndroidAudioUsage.ALARM,
            contentType: Notifications.AndroidAudioContentType.SONIFICATION,
            flags: {
              enforceAudibility: true,
              requestHardwareAudioVideoSynchronization: false,
            },
          },
          enableVibrate: true,
          vibrationPattern: [0, 400, 200, 400, 200, 600],
          enableLights: true,
          lightColor: '#00E599',
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
          showBadge: true,
        });

        await Notifications.setNotificationChannelAsync(ACTIVITY_CHANNEL_ID, {
          name: 'SWT Activity Updates',
          description: 'General account and receipt confirmations',
          importance: Notifications.AndroidImportance.DEFAULT,
          enableVibrate: false,
          showBadge: false,
        });
      }

      await Notifications.setNotificationCategoryAsync(REMINDER_CATEGORY_ID, [
        {
          identifier: ACTION_SNOOZE_15M,
          buttonTitle: 'Snooze 15m',
          options: { opensAppToForeground: false },
        },
        {
          identifier: ACTION_SNOOZE_1H,
          buttonTitle: 'Snooze 1 hr',
          options: { opensAppToForeground: false },
        },
        {
          identifier: ACTION_CANCEL,
          buttonTitle: 'Cancel',
          options: { opensAppToForeground: false, isDestructive: true },
        },
      ]);

      channelsInitialized = true;
    } catch (e) {
      console.warn('Notification channel/category setup error:', e);
    }
  },

  // Check current OS notification permission without prompting
  getPermissionStatus: async (): Promise<NotificationPermissionState> => {
    try {
      if (Platform.OS === 'web') {
        return { granted: false, status: 'denied', canAskAgain: false };
      }
      const res = await Notifications.getPermissionsAsync();
      const iosProvisioned =
        res.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL ||
        res.ios?.status === Notifications.IosAuthorizationStatus.AUTHORIZED;
      return {
        granted: Boolean(res.granted || iosProvisioned),
        status: String(res.status),
        canAskAgain: res.canAskAgain !== false,
      };
    } catch {
      return { granted: false, status: 'undetermined', canAskAgain: true };
    }
  },

  // Request system notification permissions (after channel setup on Android 13+)
  requestPermissions: async (): Promise<NotificationPermissionState> => {
    try {
      if (Platform.OS === 'web') {
        return { granted: false, status: 'denied', canAskAgain: false };
      }
      await notificationService.ensureChannelsAndCategories();

      const existing = await Notifications.getPermissionsAsync();
      if (
        existing.granted ||
        existing.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL ||
        existing.ios?.status === Notifications.IosAuthorizationStatus.AUTHORIZED
      ) {
        return {
          granted: true,
          status: String(existing.status),
          canAskAgain: existing.canAskAgain !== false,
        };
      }

      const requested = await Notifications.requestPermissionsAsync({
        ios: {
          allowAlert: true,
          allowBadge: true,
          allowSound: true,
        },
      });
      const iosOk =
        requested.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL ||
        requested.ios?.status === Notifications.IosAuthorizationStatus.AUTHORIZED;

      return {
        granted: Boolean(requested.granted || iosOk),
        status: String(requested.status),
        canAskAgain: requested.canAskAgain !== false,
      };
    } catch {
      return { granted: false, status: 'error', canAskAgain: false };
    }
  },

  // Initialize channels, category, background action task, and OS permissions
  initializeNotifications: async (): Promise<NotificationPermissionState> => {
    await notificationService.ensureChannelsAndCategories();
    if (Platform.OS !== 'web') {
      try {
        await Notifications.registerTaskAsync(BACKGROUND_NOTIFICATION_ACTION_TASK);
      } catch {
        // Ignore if already registered or running in an environment without TaskManager native module
      }
    }
    return await notificationService.requestPermissions();
  },

  // Post an immediate activity confirmation banner (quiet activity channel)
  postSystemNotification: async (
    title: string,
    body: string,
    data: Record<string, any> = {}
  ): Promise<void> => {
    try {
      if (Platform.OS === 'web') return;
      if (!channelsInitialized) {
        await notificationService.ensureChannelsAndCategories();
      }
      const perm = await notificationService.getPermissionStatus();
      if (!perm.granted) return;

      await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          data,
          sound: true,
        },
        trigger:
          Platform.OS === 'android'
            ? { channelId: ACTIVITY_CHANNEL_ID }
            : null,
      });
    } catch (e) {
      console.warn('System notification delivery notice:', e);
    }
  },

  // Schedule a single planned reminder alarm in OS Notification / AlarmManager
  schedulePlannedReminder: async (
    plan: PlannedReminder,
    userId?: string
  ): Promise<string | null> => {
    try {
      if (Platform.OS === 'web') return null;
      if (!channelsInitialized) {
        await notificationService.ensureChannelsAndCategories();
      }

      const id = await Notifications.scheduleNotificationAsync({
        identifier: plan.identifier,
        content: {
          title: plan.title,
          body: plan.body,
          sound: Platform.OS === 'android' ? 'swt_reminder.wav' : 'swt_reminder.wav',
          priority: Notifications.AndroidNotificationPriority.MAX,
          color: '#00E599',
          categoryIdentifier: REMINDER_CATEGORY_ID,
          sticky: false,
          autoDismiss: true,
          interruptionLevel: 'timeSensitive',
          data: {
            itemId: plan.itemId,
            itemType: plan.itemType,
            milestoneKey: plan.milestoneKey,
            userId: userId || '',
            title: plan.title,
            body: plan.body,
            isReminder: true,
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: plan.triggerDate,
          channelId: REMINDER_CHANNEL_ID,
        },
      });
      return id;
    } catch (e) {
      console.warn(`Failed to schedule reminder ${plan.identifier}:`, e);
      return null;
    }
  },

  // Cancel all OS alarms (including snoozes) associated with a specific item
  cancelItemReminders: async (
    itemType: 'subscription' | 'warranty',
    itemId: string,
    includeSnoozes: boolean = true
  ): Promise<void> => {
    if (Platform.OS === 'web' || !itemId) return;
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      const primaryPrefix = `swt_${itemType === 'subscription' ? 'sub' : 'war'}_${itemId}_`;
      const snoozeMarker = `_${itemId}_`;

      const toCancel = scheduled.filter((req) => {
        const idMatch =
          req.identifier.startsWith(primaryPrefix) ||
          (includeSnoozes &&
            req.identifier.startsWith('swt_snooze_') &&
            req.identifier.includes(snoozeMarker));
        const dataItemId = (req.content?.data as any)?.itemId;
        const dataMatch =
          dataItemId === itemId &&
          (includeSnoozes || !req.identifier.startsWith('swt_snooze_'));
        return idMatch || dataMatch;
      });

      await Promise.all(
        toCancel.map((req) => Notifications.cancelScheduledNotificationAsync(req.identifier))
      );
    } catch (e) {
      console.warn('Failed to cancel item reminders:', e);
    }
  },

  // Schedule all OS reminder milestones for a single warranty
  scheduleWarrantyReminders: async (
    warranty: Warranty,
    defaultReminderTime: string = '09:00',
    userId?: string,
    options?: { forceResetDismissed?: boolean }
  ): Promise<number> => {
    if (Platform.OS === 'web') return 0;

    if (options?.forceResetDismissed) {
      await clearDismissedAndFiredForPrefix(`war_${warranty.id}_`);
    }

    // Cancel existing non-snooze alarms for this warranty before re-arming
    await notificationService.cancelItemReminders('warranty', warranty.id, false);

    const [dismissedKeys, firedElapsedKeys] = await Promise.all([
      getDismissedSet(),
      getFiredElapsedSet(),
    ]);

    const plans = buildWarrantyReminders(
      warranty,
      defaultReminderTime,
      new Date(),
      dismissedKeys,
      firedElapsedKeys
    );

    if (!plans.length) return 0;

    let scheduledCount = 0;
    const elapsedFiredNow: string[] = [];

    for (const plan of plans) {
      const id = await notificationService.schedulePlannedReminder(plan, userId);
      if (id) {
        scheduledCount += 1;
        if (plan.isElapsedAlert) {
          elapsedFiredNow.push(plan.milestoneKey);
        }
      }
    }

    if (elapsedFiredNow.length) {
      await addFiredElapsedKeys(elapsedFiredNow);
    }

    return scheduledCount;
  },

  // Schedule all OS reminder milestones for a single subscription
  scheduleSubscriptionReminders: async (
    sub: Subscription,
    defaultReminderTime: string = '09:00',
    userId?: string,
    options?: { forceResetDismissed?: boolean }
  ): Promise<number> => {
    if (Platform.OS === 'web') return 0;

    if (options?.forceResetDismissed) {
      await clearDismissedAndFiredForPrefix(`sub_${sub.id}_`);
    }

    // Cancel existing non-snooze alarms for this subscription before re-arming
    await notificationService.cancelItemReminders('subscription', sub.id, false);

    if (!sub.isActive) return 0;

    const [dismissedKeys, firedElapsedKeys] = await Promise.all([
      getDismissedSet(),
      getFiredElapsedSet(),
    ]);

    const plans = buildSubscriptionReminders(
      sub,
      defaultReminderTime,
      defaultFormatAmount,
      new Date(),
      dismissedKeys,
      firedElapsedKeys
    );

    if (!plans.length) return 0;

    let scheduledCount = 0;
    const elapsedFiredNow: string[] = [];

    for (const plan of plans) {
      const id = await notificationService.schedulePlannedReminder(plan, userId);
      if (id) {
        scheduledCount += 1;
        if (plan.isElapsedAlert) {
          elapsedFiredNow.push(plan.milestoneKey);
        }
      }
    }

    if (elapsedFiredNow.length) {
      await addFiredElapsedKeys(elapsedFiredNow);
    }

    return scheduledCount;
  },

  // Synchronize OS reminders for all active subscriptions and warranties
  syncAllScheduledReminders: async (
    subscriptions: Subscription[],
    warranties: Warranty[],
    settings: Pick<AppSettings, 'reminderTime' | 'remindersEnabled'>,
    userId?: string
  ): Promise<number> => {
    if (Platform.OS === 'web') return 0;

    await notificationService.ensureChannelsAndCategories();

    if (settings.remindersEnabled === false) {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      await Promise.all(
        scheduled
          .filter((req) => req.identifier.startsWith('swt_'))
          .map((req) => Notifications.cancelScheduledNotificationAsync(req.identifier))
      );
      return 0;
    }

    const perm = await notificationService.getPermissionStatus();
    if (!perm.granted) {
      return 0;
    }

    const defaultTime = settings.reminderTime || '09:00';
    const activeSubIds = new Set(subscriptions.filter((s) => s.isActive).map((s) => s.id));
    const warrantyIds = new Set(warranties.map((w) => w.id));

    // Clean up orphaned alarms for deleted or paused items, preserving active snooze alarms
    try {
      const existing = await Notifications.getAllScheduledNotificationsAsync();
      for (const req of existing) {
        if (req.identifier.startsWith('swt_snooze_')) {
          continue;
        }
        const data = (req.content?.data as any) || {};
        if (req.identifier.startsWith('swt_sub_') || data.itemType === 'subscription') {
          const itemId = data.itemId;
          if (itemId && !activeSubIds.has(itemId)) {
            await Notifications.cancelScheduledNotificationAsync(req.identifier);
          }
        } else if (req.identifier.startsWith('swt_war_') || data.itemType === 'warranty') {
          const itemId = data.itemId;
          if (itemId && !warrantyIds.has(itemId)) {
            await Notifications.cancelScheduledNotificationAsync(req.identifier);
          }
        }
      }
    } catch {
      // ignore cleanup error
    }

    let totalArmed = 0;
    for (const sub of subscriptions) {
      if (!sub.isActive) continue;
      totalArmed += await notificationService.scheduleSubscriptionReminders(
        sub,
        defaultTime,
        userId
      );
    }

    for (const war of warranties) {
      totalArmed += await notificationService.scheduleWarrantyReminders(
        war,
        defaultTime,
        userId
      );
    }

    return await notificationService.getAllScheduledCount();
  },

  // Schedule a Snooze reminder (works from foreground OR closed/killed background task)
  scheduleSnoozeReminder: async (params: {
    title: string;
    body: string;
    delayMinutes: number;
    itemId?: string;
    itemType?: string;
    milestoneKey?: string;
    userId?: string;
  }): Promise<string | null> => {
    if (Platform.OS === 'web') return null;

    await notificationService.ensureChannelsAndCategories();

    const cleanTitle = params.title.startsWith('⏰ Snoozed:')
      ? params.title
      : `⏰ Snoozed: ${params.title}`;
    const triggerDate = new Date(Date.now() + Math.max(1, params.delayMinutes) * 60 * 1000);
    const identifier = `swt_snooze_${params.itemId || 'general'}_${Date.now()}`;

    try {
      return await Notifications.scheduleNotificationAsync({
        identifier,
        content: {
          title: cleanTitle,
          body: params.body,
          sound: 'swt_reminder.wav',
          priority: Notifications.AndroidNotificationPriority.MAX,
          color: '#00E599',
          categoryIdentifier: REMINDER_CATEGORY_ID,
          sticky: false,
          autoDismiss: true,
          interruptionLevel: 'timeSensitive',
          data: {
            itemId: params.itemId || '',
            itemType: params.itemType || '',
            milestoneKey: params.milestoneKey || '',
            userId: params.userId || '',
            title: cleanTitle,
            body: params.body,
            isReminder: true,
            isSnooze: true,
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: triggerDate,
          channelId: REMINDER_CHANNEL_ID,
        },
      });
    } catch (e) {
      console.warn('Failed to schedule snooze reminder:', e);
      return null;
    }
  },

  // Query real scheduled reminders for a specific item
  getScheduledRemindersForItem: async (
    itemType: 'subscription' | 'warranty',
    itemId: string
  ): Promise<Date[]> => {
    if (Platform.OS === 'web' || !itemId) return [];
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      const prefix = `swt_${itemType === 'subscription' ? 'sub' : 'war'}_${itemId}_`;
      const snoozeMarker = `_${itemId}_`;
      const dates: Date[] = [];

      for (const req of scheduled) {
        const dataItemId = (req.content?.data as any)?.itemId;
        const matches =
          req.identifier.startsWith(prefix) ||
          (req.identifier.startsWith('swt_snooze_') && req.identifier.includes(snoozeMarker)) ||
          dataItemId === itemId;
        if (!matches) continue;

        const d = parseScheduledTriggerDate(req.trigger);
        if (d && d.getTime() > Date.now() - 60_000) {
          dates.push(d);
        }
      }

      dates.sort((a, b) => a.getTime() - b.getTime());
      return dates;
    } catch {
      return [];
    }
  },

  // Total real OS alarms scheduled by SWT
  getAllScheduledCount: async (): Promise<number> => {
    if (Platform.OS === 'web') return 0;
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      return scheduled.filter((req) => req.identifier.startsWith('swt_')).length;
    } catch {
      return 0;
    }
  },

  // Cancel all SWT scheduled reminders (used on sign out)
  cancelAllUserReminders: async (): Promise<void> => {
    if (Platform.OS === 'web') return;
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      await Promise.all(
        scheduled
          .filter((req) => req.identifier.startsWith('swt_'))
          .map((req) => Notifications.cancelScheduledNotificationAsync(req.identifier))
      );
    } catch (e) {
      console.warn('Failed to cancel all reminders:', e);
    }
  },

  // Cancel active snoozes or dismiss active banner by item/notification ID
  dismissAndCancelSnooze: async (
    notificationId?: string,
    itemId?: string,
    milestoneKey?: string
  ): Promise<void> => {
    if (Platform.OS === 'web') return;
    try {
      if (notificationId) {
        await Notifications.dismissNotificationAsync(notificationId).catch(() => {});
      }
      if (milestoneKey) {
        await addDismissedKeys([milestoneKey]);
      }
      if (itemId) {
        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        const snoozeMatches = scheduled.filter(
          (req) =>
            req.identifier.startsWith('swt_snooze_') &&
            (req.identifier.includes(`_${itemId}_`) ||
              (req.content?.data as any)?.itemId === itemId)
        );
        await Promise.all(
          snoozeMatches.map((req) =>
            Notifications.cancelScheduledNotificationAsync(req.identifier)
          )
        );
      }
    } catch (e) {
      console.warn('Failed to cancel reminder:', e);
    }
  },

  // Unified handler for notification action taps (works both foreground & background/killed TaskManager)
  handleNotificationResponse: async (
    rawResponse: any
  ): Promise<HandleNotificationResponseResult> => {
    const extracted = extractResponsePayload(rawResponse);
    if (!extracted) {
      return { handled: false, action: 'ignored' };
    }

    const { actionIdentifier, notificationIdentifier, title, body, data } = extracted;
    const isFirstTime = await markResponseHandledOnce(notificationIdentifier, actionIdentifier);
    if (!isFirstTime) {
      return { handled: false, action: 'ignored' };
    }

    const itemId = typeof data.itemId === 'string' ? data.itemId : undefined;
    const itemType =
      data.itemType === 'subscription' || data.itemType === 'warranty'
        ? data.itemType
        : undefined;
    const milestoneKey = typeof data.milestoneKey === 'string' ? data.milestoneKey : undefined;
    const userId = typeof data.userId === 'string' && data.userId ? data.userId : undefined;

    if (actionIdentifier === ACTION_SNOOZE_15M) {
      await Notifications.dismissNotificationAsync(notificationIdentifier).catch(() => {});
      await notificationService.scheduleSnoozeReminder({
        title,
        body,
        delayMinutes: 15,
        itemId,
        itemType,
        milestoneKey,
        userId,
      });
      await notificationService.recordInAppNotificationOnly(
        'Snoozed for 15 minutes',
        `${title} will alert you again in 15 minutes.`,
        itemType === 'subscription' ? 'payment' : itemType === 'warranty' ? 'warranty' : 'general',
        userId,
        { itemId, itemType }
      );
      return {
        handled: true,
        action: 'snooze_15m',
        feedbackMessage: 'Reminder snoozed for 15 minutes',
      };
    }

    if (actionIdentifier === ACTION_SNOOZE_1H) {
      await Notifications.dismissNotificationAsync(notificationIdentifier).catch(() => {});
      await notificationService.scheduleSnoozeReminder({
        title,
        body,
        delayMinutes: 60,
        itemId,
        itemType,
        milestoneKey,
        userId,
      });
      await notificationService.recordInAppNotificationOnly(
        'Snoozed for 1 hour',
        `${title} will alert you again in 1 hour.`,
        itemType === 'subscription' ? 'payment' : itemType === 'warranty' ? 'warranty' : 'general',
        userId,
        { itemId, itemType }
      );
      return {
        handled: true,
        action: 'snooze_1h',
        feedbackMessage: 'Reminder snoozed for 1 hour',
      };
    }

    if (actionIdentifier === ACTION_CANCEL) {
      await notificationService.dismissAndCancelSnooze(
        notificationIdentifier,
        itemId,
        milestoneKey
      );
      return {
        handled: true,
        action: 'cancel',
        feedbackMessage: 'Reminder cancelled',
      };
    }

    // Default tap on the notification body -> open in-app Active Reminder Alert modal
    return {
      handled: true,
      action: 'open_alert',
      openAlertModal: true,
      payload: {
        id: notificationIdentifier,
        title,
        body,
        itemId,
        itemType,
        milestoneKey,
        userId,
      },
    };
  },

  // Append an entry strictly to the in-app notification inbox (without posting another OS banner)
  recordInAppNotificationOnly: async (
    title: string,
    message: string,
    type: 'payment' | 'warranty' | 'scanner' | 'general' = 'general',
    userId?: string,
    extra?: { itemId?: string; itemType?: 'subscription' | 'warranty'; actionable?: boolean }
  ): Promise<AppNotification[]> => {
    const current = await notificationService.loadNotifications(userId);
    const newNotif: AppNotification = {
      id: `notif_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      title,
      message,
      date: 'Just now',
      type,
      isRead: false,
      itemId: extra?.itemId,
      itemType: extra?.itemType,
      actionable: extra?.actionable,
    };
    const updated = [newNotif, ...current].slice(0, 60);
    await notificationService.saveNotifications(updated, userId);
    return updated;
  },

  // Load in-app notifications - strictly isolated per user account
  loadNotifications: async (
    userId?: string,
    options?: { skipWelcome?: boolean }
  ): Promise<AppNotification[]> => {
    try {
      const key = userId ? `@swt_user_notifs_${userId}` : NOTIFICATIONS_STORAGE_KEY;
      const data = await AsyncStorage.getItem(key);
      if (data) {
        return JSON.parse(data);
      }
      if (options?.skipWelcome) {
        return [];
      }
      const initial: AppNotification[] = [
        {
          id: `notif_welcome_${userId || 'usr'}`,
          title: 'Welcome to SWT',
          message: 'Your account is ready. Tap the + button to add recurring plans or scan receipts.',
          date: 'Just now',
          type: 'general',
          isRead: false,
        },
      ];
      await AsyncStorage.setItem(key, JSON.stringify(initial));
      return initial;
    } catch {
      return options?.skipWelcome ? [] : defaultInitialNotifications;
    }
  },

  // Save notifications
  saveNotifications: async (notifs: AppNotification[], userId?: string): Promise<void> => {
    try {
      const key = userId ? `@swt_user_notifs_${userId}` : NOTIFICATIONS_STORAGE_KEY;
      await AsyncStorage.setItem(key, JSON.stringify(notifs));
    } catch (e) {
      console.warn('Failed to save notifications', e);
    }
  },

  // Add new notification and fire quiet system activity notification
  addNotification: async (
    title: string,
    message: string,
    type: 'payment' | 'warranty' | 'scanner' | 'general' = 'general',
    userId?: string
  ): Promise<AppNotification[]> => {
    const current = await notificationService.loadNotifications(userId);
    const newNotif: AppNotification = {
      id: `notif_${Date.now()}`,
      title,
      message,
      date: 'Just now',
      type,
      isRead: false,
    };
    const updated = [newNotif, ...current].slice(0, 60);
    await notificationService.saveNotifications(updated, userId);

    // Trigger quiet activity confirmation in notification tray
    await notificationService.postSystemNotification(title, message, { id: newNotif.id });

    return updated;
  },

  // Mark single notification as read
  markAsRead: async (id: string, userId?: string): Promise<AppNotification[]> => {
    const current = await notificationService.loadNotifications(userId);
    const updated = current.map((n) => (n.id === id ? { ...n, isRead: true } : n));
    await notificationService.saveNotifications(updated, userId);
    return updated;
  },

  // Mark all as read
  markAllAsRead: async (userId?: string): Promise<AppNotification[]> => {
    const current = await notificationService.loadNotifications(userId);
    const updated = current.map((n) => ({ ...n, isRead: true }));
    await notificationService.saveNotifications(updated, userId);
    return updated;
  },

  // Clear all
  clearAll: async (userId?: string): Promise<AppNotification[]> => {
    const key = userId ? `@swt_user_notifs_${userId}` : NOTIFICATIONS_STORAGE_KEY;
    await AsyncStorage.removeItem(key);
    await AsyncStorage.removeItem(LEGACY_NOTIFICATIONS_STORAGE_KEY);
    return [];
  },

  clearUserNotifications: async (userId: string): Promise<void> => {
    await AsyncStorage.multiRemove([
      `@swt_user_notifs_${userId}`,
      DISMISSED_MILESTONES_KEY,
      FIRED_ELAPSED_KEY,
    ]);
  },
};
