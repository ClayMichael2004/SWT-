import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AuthTokens,
  AuthUser,
  CreateSubscriptionPayload,
  CreateWarrantyPayload,
  Subscription,
  UpdateSubscriptionPayload,
  UpdateWarrantyPayload,
  Warranty,
} from '../types';
import { api, ApiError } from './api';
import { storage } from './storage';
import { deriveBackendPassword } from '../utils/crypto';

export interface PendingSyncTask {
  id: string;
  entityType: 'subscription' | 'warranty';
  action: 'create' | 'update' | 'delete';
  item: any;
  timestamp: number;
  attempts?: number;
}

const QUEUE_KEY_PREFIX = '@swt_sync_queue_v1_';
const MAX_TASK_ATTEMPTS = 6;
const PASSIVE_PULL_COOLDOWN_MS = 30_000;

export const getBackendSecret = deriveBackendPassword;

function inferMimeTypeFromUri(uri: string): { fileName: string; contentType: string } {
  const clean = uri.split('?')[0].toLowerCase();
  if (clean.endsWith('.pdf')) return { fileName: 'receipt.pdf', contentType: 'application/pdf' };
  if (clean.endsWith('.png')) return { fileName: 'receipt.png', contentType: 'image/png' };
  if (clean.endsWith('.webp')) return { fileName: 'receipt.webp', contentType: 'image/webp' };
  if (clean.endsWith('.heic') || clean.endsWith('.heif')) {
    return { fileName: 'receipt.heic', contentType: 'image/heic' };
  }
  return { fileName: 'receipt.jpg', contentType: 'image/jpeg' };
}

async function resolveRemoteReceiptUrl(receiptUrl?: string): Promise<string | undefined> {
  if (!receiptUrl) return undefined;
  const trimmed = receiptUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  // Local device files cannot be stored in DB receipt_url directly; upload via presigned S3 PUT
  if (trimmed.startsWith('file://') || trimmed.startsWith('content://')) {
    try {
      const { fileName, contentType } = inferMimeTypeFromUri(trimmed);
      return await api.uploadReceiptFile(trimmed, fileName, contentType);
    } catch {
      // Storage may be unavailable offline; omit local URI so record sync still succeeds
      return undefined;
    }
  }
  return undefined;
}

export interface SessionResult {
  ok: boolean;
  errorCode?: string;
  errorReason?: string;
}

function describeSyncError(err: unknown): { errorCode: string; errorReason: string } {
  if (err instanceof ApiError) {
    if (err.code === 'CLOUD_NOT_CONFIGURED') {
      return {
        errorCode: 'CLOUD_NOT_CONFIGURED',
        errorReason: 'Cloud server URL is not set in this build.',
      };
    }
    if (err.code === 'USER_EXISTS' || err.status === 409) {
      return {
        errorCode: 'ACCOUNT_EXISTS_RESET_NEEDED',
        errorReason: 'This email is already in cloud. Use Forgot PIN -> Email code to reconnect.',
      };
    }
    if (err.status === 400) {
      return {
        errorCode: err.code || 'VALIDATION_ERROR',
        errorReason: err.message || 'Check your account email format.',
      };
    }
    if (err.status === 401) {
      return {
        errorCode: 'UNAUTHORIZED',
        errorReason: 'Cloud login mismatch. Reset via email code in Settings or Login.',
      };
    }
    if (err.status === 429) {
      return {
        errorCode: 'RATE_LIMITED',
        errorReason: 'Too many attempts. Waiting a moment before retrying.',
      };
    }
    return {
      errorCode: err.code || `HTTP_${err.status}`,
      errorReason: err.message || 'Cloud server could not process sync right now.',
    };
  }
  const msg = err instanceof Error ? err.message : '';
  if (msg.toLowerCase().includes('abort')) {
    return {
      errorCode: 'TIMEOUT',
      errorReason: 'Server is waking up — will retry automatically.',
    };
  }
  return {
    errorCode: 'NETWORK_ERROR',
    errorReason: 'No internet connection. Changes are saved safely on this phone.',
  };
}

const HEALTH_CACHE_MS = 60_000;

class SyncService {
  private isSyncing = false;
  private queueLocks = new Map<string, Promise<void>>();
  private inFlightSession = new Map<string, Promise<SessionResult>>();
  private lastPullByUser = new Map<string, number>();
  private lastErrorByUser = new Map<string, { errorCode: string; errorReason: string }>();
  private lastHealthyAt = 0;
  private tokenCallbackBound = false;

  private bindTokenCallback(user: AuthUser) {
    if (this.tokenCallbackBound) return;
    this.tokenCallbackBound = true;
    api.setOnTokensRefreshed(async (tokens: AuthTokens | null) => {
      const auth = await storage.loadAuth();
      const targetUser = auth.user || user;
      await storage.saveAuth(targetUser, tokens);
    });
  }

  // Serializes all queue read-modify-write operations per user to prevent enqueue vs flushQueue races
  private async withQueueLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.queueLocks.get(userId) || Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((res) => {
      release = res;
    });
    const chained = prev.then(() => next);
    this.queueLocks.set(userId, chained);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.queueLocks.get(userId) === chained) {
        this.queueLocks.delete(userId);
      }
    }
  }

  async getQueue(userId: string): Promise<PendingSyncTask[]> {
    try {
      const data = await AsyncStorage.getItem(`${QUEUE_KEY_PREFIX}${userId}`);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  async hasPendingTasks(userId: string): Promise<boolean> {
    const queue = await this.getQueue(userId);
    return queue.length > 0;
  }

  async saveQueue(userId: string, queue: PendingSyncTask[]): Promise<void> {
    try {
      if (queue.length === 0) {
        await AsyncStorage.removeItem(`${QUEUE_KEY_PREFIX}${userId}`);
      } else {
        await AsyncStorage.setItem(`${QUEUE_KEY_PREFIX}${userId}`, JSON.stringify(queue));
      }
    } catch (e) {
      console.warn('Failed to save sync queue', e);
    }
  }

  async enqueue(
    userId: string,
    task: Omit<PendingSyncTask, 'id' | 'timestamp' | 'attempts'>
  ): Promise<void> {
    return this.withQueueLock(userId, async () => {
      const queue = await this.getQueue(userId);
      const targetId = task.item?.id;

      if (targetId) {
        if (task.action === 'update') {
          // If an unsynced create is still queued for this item, merge edits into that create
          const pendingCreateIdx = queue.findIndex(
            (q) =>
              q.entityType === task.entityType &&
              q.action === 'create' &&
              q.item?.id === targetId
          );
          if (pendingCreateIdx !== -1) {
            queue[pendingCreateIdx] = {
              ...queue[pendingCreateIdx],
              item: { ...queue[pendingCreateIdx].item, ...task.item },
              timestamp: Date.now(),
            };
            await this.saveQueue(userId, queue);
            return;
          }

          // Otherwise coalesce consecutive updates for the same item
          const pendingUpdateIdx = queue.findIndex(
            (q) =>
              q.entityType === task.entityType &&
              q.action === 'update' &&
              q.item?.id === targetId
          );
          if (pendingUpdateIdx !== -1) {
            queue[pendingUpdateIdx] = {
              ...queue[pendingUpdateIdx],
              item: task.item,
              timestamp: Date.now(),
            };
            await this.saveQueue(userId, queue);
            return;
          }
        } else if (task.action === 'delete') {
          // If never created on the server yet, simply drop the pending create/update tasks
          const hadPendingCreate = queue.some(
            (q) =>
              q.entityType === task.entityType &&
              q.action === 'create' &&
              q.item?.id === targetId
          );
          if (hadPendingCreate && !task.item?.backendId) {
            const filtered = queue.filter(
              (q) => !(q.entityType === task.entityType && q.item?.id === targetId)
            );
            await this.saveQueue(userId, filtered);
            return;
          }
        }
      }

      queue.push({
        ...task,
        id: `task_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        timestamp: Date.now(),
        attempts: 0,
      });
      await this.saveQueue(userId, queue);
    });
  }

  getLastError(userId: string): { errorCode: string; errorReason: string } | undefined {
    return this.lastErrorByUser.get(userId);
  }

  clearLastError(userId: string): void {
    this.lastErrorByUser.delete(userId);
  }

  async ensureBackendSession(
    user: AuthUser,
    pin?: string,
    options?: { isNewUser?: boolean; forceRefresh?: boolean }
  ): Promise<boolean> {
    const res = await this.ensureBackendSessionDetailed(user, pin, options);
    return res.ok;
  }

  private async ensureBackendSessionDetailed(
    user: AuthUser,
    pin?: string,
    options?: { isNewUser?: boolean; forceRefresh?: boolean }
  ): Promise<SessionResult> {
    const inflight = this.inFlightSession.get(user.id);
    if (inflight && !options?.forceRefresh) {
      return inflight;
    }

    const promise = (async (): Promise<SessionResult> => {
      this.bindTokenCallback(user);
      if (!api.getApiBaseUrl()) {
        const res = {
          ok: false,
          errorCode: 'CLOUD_NOT_CONFIGURED',
          errorReason: 'Cloud server URL is not set in this build.',
        };
        this.lastErrorByUser.set(user.id, { errorCode: res.errorCode, errorReason: res.errorReason });
        return res;
      }

      const recentlyHealthy =
        !options?.forceRefresh &&
        this.lastHealthyAt > 0 &&
        Date.now() - this.lastHealthyAt < HEALTH_CACHE_MS;
      const isOnline = recentlyHealthy ? true : await api.checkHealth(undefined, 25000);
      if (!isOnline) {
        this.lastHealthyAt = 0;
        const res = {
          ok: false,
          errorCode: 'SERVER_UNREACHABLE',
          errorReason: 'Cloud server is waking up or unreachable right now.',
        };
        this.lastErrorByUser.set(user.id, { errorCode: res.errorCode, errorReason: res.errorReason });
        return res;
      }
      if (!recentlyHealthy) {
        this.lastHealthyAt = Date.now();
      }

      if (!options?.forceRefresh && !options?.isNewUser) {
        const storedAuth = await storage.loadAuth();
        if (storedAuth.user?.id === user.id && storedAuth.tokens?.access_token) {
          api.setAuthToken(storedAuth.tokens.access_token);
          if (storedAuth.tokens.refresh_token) {
            api.setRefreshToken(storedAuth.tokens.refresh_token);
          }
          this.lastErrorByUser.delete(user.id);
          return { ok: true };
        }
      }

      let syncSecret = user.backendPassword || (await storage.getUserSyncSecret(user.id));
      if (!syncSecret) {
        if (pin) {
          syncSecret = deriveBackendPassword(user.email, pin);
          await storage.setUserSyncSecret(user.id, syncSecret);
        } else {
          syncSecret = await storage.getOrCreateSyncSecret(user.id);
        }
      }

      // Fresh signups register directly first instead of wasting 2 failed /login calls against rate limits
      if (options?.isNewUser) {
        try {
          await api.register(user.email, syncSecret, user.currency || 'USD');
          const loginRes = await api.login(user.email, syncSecret);
          if (loginRes?.tokens?.access_token) {
            await storage.saveAuth(user, loginRes.tokens);
            this.lastErrorByUser.delete(user.id);
            return { ok: true };
          }
        } catch (regErr) {
          if (!(regErr instanceof ApiError && regErr.status === 409)) {
            const described = describeSyncError(regErr);
            this.lastErrorByUser.set(user.id, described);
            return { ok: false, ...described };
          }
          // 409 USER_EXISTS: try logging in with our sync secret or fallback below
          try {
            const loginRes = await api.login(user.email, syncSecret);
            if (loginRes?.tokens?.access_token) {
              await storage.saveAuth(user, loginRes.tokens);
              this.lastErrorByUser.delete(user.id);
              return { ok: true };
            }
          } catch {
            const res = {
              ok: false,
              errorCode: 'ACCOUNT_EXISTS_RESET_NEEDED',
              errorReason: 'This email is already registered in cloud. Use Forgot PIN -> Email code to reconnect.',
            };
            this.lastErrorByUser.set(user.id, { errorCode: res.errorCode, errorReason: res.errorReason });
            return res;
          }
        }
      }

      try {
        const loginRes = await api.login(user.email, syncSecret);
        if (loginRes?.tokens?.access_token) {
          await storage.saveAuth(user, loginRes.tokens);
          this.lastErrorByUser.delete(user.id);
          return { ok: true };
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401 && pin) {
          const canonicalSecret = deriveBackendPassword(user.email, pin);
          if (canonicalSecret !== syncSecret) {
            try {
              const canonicalLogin = await api.login(user.email, canonicalSecret);
              if (canonicalLogin?.tokens?.access_token) {
                await storage.setUserSyncSecret(user.id, canonicalSecret);
                await storage.saveAuth(user, canonicalLogin.tokens);
                this.lastErrorByUser.delete(user.id);
                return { ok: true };
              }
            } catch {
              // continue to registration attempt
            }
          }
        }

        try {
          await api.register(user.email, syncSecret, user.currency || 'USD');
          const loginRes = await api.login(user.email, syncSecret);
          if (loginRes?.tokens?.access_token) {
            await storage.saveAuth(user, loginRes.tokens);
            this.lastErrorByUser.delete(user.id);
            return { ok: true };
          }
        } catch (regErr) {
          const described = describeSyncError(regErr);
          console.warn('Backend user registration / login notice:', described.errorCode, regErr);
          this.lastErrorByUser.set(user.id, described);
          return { ok: false, ...described };
        }
      }

      const fallback = {
        errorCode: 'AUTH_FAILED',
        errorReason: 'Could not authenticate with cloud server.',
      };
      this.lastErrorByUser.set(user.id, fallback);
      return { ok: false, ...fallback };
    })();

    this.inFlightSession.set(user.id, promise);
    try {
      return await promise;
    } finally {
      if (this.inFlightSession.get(user.id) === promise) {
        this.inFlightSession.delete(user.id);
      }
    }
  }

  // Upgrades a legacy random device-bound sync secret to the deterministic email+PIN credential
  // so future reinstalls/new devices can sign back in with email + PIN cleanly.
  async migrateLegacySyncSecretIfNeeded(user: AuthUser, pin: string): Promise<boolean> {
    if (!pin) return false;
    const canonicalSecret = deriveBackendPassword(user.email, pin);
    const storedSecret = await storage.getUserSyncSecret(user.id);
    if (!storedSecret || storedSecret === canonicalSecret) {
      return false;
    }

    const session = await this.ensureBackendSessionDetailed(user, pin);
    if (!session.ok) {
      return false;
    }

    try {
      await api.changePassword(storedSecret, canonicalSecret);
      await storage.setUserSyncSecret(user.id, canonicalSecret);
      try {
        const freshLogin = await api.login(user.email, canonicalSecret);
        if (freshLogin?.tokens?.access_token) {
          await storage.saveAuth(user, freshLogin.tokens);
        } else {
          await storage.saveAuth(user, null);
        }
      } catch {
        await storage.saveAuth(user, null);
        api.setAuthToken(null);
        api.setRefreshToken(null);
      }
      return true;
    } catch {
      return false;
    }
  }

  private async flushQueueLocked(user: AuthUser): Promise<{ flushedAll: boolean; processedCount: number }> {
    const queue = await this.getQueue(user.id);
    if (queue.length === 0) return { flushedAll: true, processedCount: 0 };

    const remainingTasks: PendingSyncTask[] = [];
    const localToBackendId = new Map<string, string>();
    let processedCount = 0;

    for (const task of queue) {
      try {
        if (task.entityType === 'subscription') {
          if (task.action === 'create') {
            const payload: CreateSubscriptionPayload = {
              name: task.item.name,
              category: task.item.category,
              amount: task.item.amount,
              currency: task.item.currency || user.currency || 'USD',
              billing_cycle: task.item.billingCycle,
              next_billing_date: task.item.nextBillingDate,
              reminder_days_before: task.item.reminderDaysBefore,
              reminder_time: task.item.reminderTime || '09:00',
              client_id: task.item.id,
            };
            const created = await api.createSubscription(payload);
            if (task.item?.id && created.id) {
              localToBackendId.set(task.item.id, created.id);
            }
            const localSubs = await storage.loadSubscriptions(user.id);
            const updated = localSubs.map((s) =>
              s.id === task.item.id ? { ...s, backendId: created.id, synced: true } : s
            );
            await storage.saveSubscriptions(updated, user.id);
            processedCount++;
          } else if (task.action === 'update') {
            let backendId =
              task.item.backendId ||
              (task.item.id ? localToBackendId.get(task.item.id) : undefined) ||
              (task.item.id?.includes('-') ? task.item.id : undefined);
            if (!backendId && task.item?.id) {
              const localSubs = await storage.loadSubscriptions(user.id);
              backendId = localSubs.find((s) => s.id === task.item.id)?.backendId;
            }
            if (backendId) {
              const payload: UpdateSubscriptionPayload = {
                name: task.item.name,
                category: task.item.category,
                amount: task.item.amount,
                currency: task.item.currency || user.currency || 'USD',
                billing_cycle: task.item.billingCycle,
                next_billing_date: task.item.nextBillingDate,
                reminder_days_before: task.item.reminderDaysBefore,
                reminder_time: task.item.reminderTime || '09:00',
                is_active: task.item.isActive,
              };
              await api.updateSubscription(backendId, payload);
              processedCount++;
            }
          } else if (task.action === 'delete') {
            let backendId =
              task.item.backendId ||
              (task.item.id ? localToBackendId.get(task.item.id) : undefined) ||
              (task.item.id?.includes('-') ? task.item.id : undefined);
            if (!backendId && task.item?.id) {
              const localSubs = await storage.loadSubscriptions(user.id);
              backendId = localSubs.find((s) => s.id === task.item.id)?.backendId;
            }
            if (backendId) {
              await api.deleteSubscription(backendId);
              processedCount++;
            }
          }
        } else if (task.entityType === 'warranty') {
          if (task.action === 'create') {
            const remoteReceipt = await resolveRemoteReceiptUrl(task.item.receiptUrl);
            const payload: CreateWarrantyPayload = {
              item_name: task.item.itemName,
              brand: task.item.brand,
              model: task.item.model,
              serial_number: task.item.serialNumber,
              price: task.item.price,
              purchase_date: task.item.purchaseDate,
              expiry_date: task.item.expiryDate,
              reminder_days_before: task.item.reminderDaysBefore,
              reminder_time: task.item.reminderTime || '09:00',
              receipt_url: remoteReceipt,
              support_contact: task.item.supportContact,
              support_url: task.item.supportUrl,
              notes: task.item.notes,
              client_id: task.item.id,
            };
            const created = await api.createWarranty(payload);
            if (task.item?.id && created.id) {
              localToBackendId.set(task.item.id, created.id);
            }
            const localWars = await storage.loadWarranties(user.id);
            const updated = localWars.map((w) =>
              w.id === task.item.id
                ? {
                    ...w,
                    backendId: created.id,
                    synced: true,
                    receiptUrl: w.receiptUrl || created.receiptUrl,
                  }
                : w
            );
            await storage.saveWarranties(updated, user.id);
            processedCount++;
          } else if (task.action === 'update') {
            let backendId =
              task.item.backendId ||
              (task.item.id ? localToBackendId.get(task.item.id) : undefined) ||
              (task.item.id?.includes('-') ? task.item.id : undefined);
            if (!backendId && task.item?.id) {
              const localWars = await storage.loadWarranties(user.id);
              backendId = localWars.find((w) => w.id === task.item.id)?.backendId;
            }
            if (backendId) {
              const remoteReceipt = await resolveRemoteReceiptUrl(task.item.receiptUrl);
              const payload: UpdateWarrantyPayload = {
                item_name: task.item.itemName,
                brand: task.item.brand,
                model: task.item.model,
                serial_number: task.item.serialNumber,
                price: task.item.price,
                purchase_date: task.item.purchaseDate,
                expiry_date: task.item.expiryDate,
                reminder_days_before: task.item.reminderDaysBefore,
                reminder_time: task.item.reminderTime || '09:00',
                ...(remoteReceipt !== undefined ? { receipt_url: remoteReceipt } : {}),
                support_contact: task.item.supportContact,
                support_url: task.item.supportUrl,
                notes: task.item.notes,
              };
              await api.updateWarranty(backendId, payload);
              processedCount++;
            }
          } else if (task.action === 'delete') {
            let backendId =
              task.item.backendId ||
              (task.item.id ? localToBackendId.get(task.item.id) : undefined) ||
              (task.item.id?.includes('-') ? task.item.id : undefined);
            if (!backendId && task.item?.id) {
              const localWars = await storage.loadWarranties(user.id);
              backendId = localWars.find((w) => w.id === task.item.id)?.backendId;
            }
            if (backendId) {
              await api.deleteWarranty(backendId);
              processedCount++;
            }
          }
        }
      } catch (err) {
        console.warn(`Sync task failed: ${task.entityType} ${task.action}`, err);
        const attempts = (task.attempts || 0) + 1;
        const isPermanentValidationErr =
          err instanceof ApiError &&
          err.status >= 400 &&
          err.status < 500 &&
          err.status !== 401 &&
          err.status !== 429;
        if (!isPermanentValidationErr && attempts < MAX_TASK_ATTEMPTS) {
          remainingTasks.push({ ...task, attempts });
        }
      }
    }

    await this.saveQueue(user.id, remainingTasks);
    return { flushedAll: remainingTasks.length === 0, processedCount };
  }

  async flushQueue(user: AuthUser, pin?: string): Promise<boolean> {
    const hasSession = await this.ensureBackendSession(user, pin);
    if (!hasSession) return false;

    const result = await this.withQueueLock(user.id, async () => this.flushQueueLocked(user));
    return result.flushedAll;
  }

  async flushAndGetLatest(
    user: AuthUser,
    pin?: string
  ): Promise<{
    isOnline: boolean;
    flushedAll: boolean;
    processedCount: number;
    remainingCount: number;
    subscriptions: Subscription[];
    warranties: Warranty[];
    errorCode?: string;
    errorReason?: string;
  }> {
    const session = await this.ensureBackendSessionDetailed(user, pin);
    if (!session.ok) {
      const [subs, wars, q] = await Promise.all([
        storage.loadSubscriptions(user.id),
        storage.loadWarranties(user.id),
        this.getQueue(user.id),
      ]);
      return {
        isOnline: false,
        flushedAll: q.length === 0,
        processedCount: 0,
        remainingCount: q.length,
        subscriptions: subs,
        warranties: wars,
        errorCode: session.errorCode,
        errorReason: session.errorReason,
      };
    }

    const res = await this.withQueueLock(user.id, async () => this.flushQueueLocked(user));
    const [subs, wars, q] = await Promise.all([
      storage.loadSubscriptions(user.id),
      storage.loadWarranties(user.id),
      this.getQueue(user.id),
    ]);
    return {
      isOnline: true,
      flushedAll: res.flushedAll,
      processedCount: res.processedCount,
      remainingCount: q.length,
      subscriptions: subs,
      warranties: wars,
    };
  }

  // Cooldown-aware background sync so foreground transitions stay gentle on Render Free / Neon Free
  async syncIfNeeded(
    user: AuthUser,
    opts?: { forcePull?: boolean; minIntervalMs?: number }
  ): Promise<{
    didSync: boolean;
    isOnline: boolean;
    flushedCount: number;
    subscriptions: Subscription[];
    warranties: Warranty[];
    errorCode?: string;
    errorReason?: string;
  }> {
    const minIntervalMs = opts?.minIntervalMs ?? PASSIVE_PULL_COOLDOWN_MS;
    const hasPending = await this.hasPendingTasks(user.id);
    const lastPull = this.lastPullByUser.get(user.id) || 0;
    const pullDue = Boolean(opts?.forcePull) || Date.now() - lastPull >= minIntervalMs;

    if (!hasPending && !pullDue) {
      const [subs, wars] = await Promise.all([
        storage.loadSubscriptions(user.id),
        storage.loadWarranties(user.id),
      ]);
      return {
        didSync: false,
        isOnline: true,
        flushedCount: 0,
        subscriptions: subs,
        warranties: wars,
      };
    }

    if (hasPending && !pullDue) {
      const flushed = await this.flushAndGetLatest(user);
      return {
        didSync: flushed.processedCount > 0,
        isOnline: flushed.isOnline,
        flushedCount: flushed.processedCount,
        subscriptions: flushed.subscriptions,
        warranties: flushed.warranties,
        errorCode: flushed.errorCode,
        errorReason: flushed.errorReason,
      };
    }

    const pendingBefore = (await this.getQueue(user.id)).length;
    const res = await this.syncAll(user);
    const pendingAfter = (await this.getQueue(user.id)).length;
    return {
      didSync: res.isOnline,
      isOnline: res.isOnline,
      flushedCount: Math.max(0, pendingBefore - pendingAfter),
      subscriptions: res.subscriptions,
      warranties: res.warranties,
      errorCode: res.errorCode,
      errorReason: res.errorReason,
    };
  }

  async syncAll(
    user: AuthUser,
    pin?: string,
    options?: { isNewUser?: boolean }
  ): Promise<{
    subscriptions: Subscription[];
    warranties: Warranty[];
    isOnline: boolean;
    errorCode?: string;
    errorReason?: string;
  }> {
    if (this.isSyncing) {
      const [localSubs, localWars] = await Promise.all([
        storage.loadSubscriptions(user.id),
        storage.loadWarranties(user.id),
      ]);
      return { subscriptions: localSubs, warranties: localWars, isOnline: false };
    }

    this.isSyncing = true;
    try {
      let session = await this.ensureBackendSessionDetailed(user, pin, {
        isNewUser: options?.isNewUser,
      });
      let localSubs = await storage.loadSubscriptions(user.id);
      let localWars = await storage.loadWarranties(user.id);

      if (!session.ok) {
        return {
          subscriptions: localSubs,
          warranties: localWars,
          isOnline: false,
          errorCode: session.errorCode,
          errorReason: session.errorReason,
        };
      }

      // Single serialized flush inside already-verified session
      await this.withQueueLock(user.id, async () => this.flushQueueLocked(user));

      localSubs = await storage.loadSubscriptions(user.id);
      localWars = await storage.loadWarranties(user.id);

      let remoteSubs: Subscription[];
      let remoteWars: Warranty[];
      try {
        [remoteSubs, remoteWars] = await Promise.all([
          api.listSubscriptions(),
          api.listWarranties(),
        ]);
      } catch (listErr) {
        if (listErr instanceof ApiError && listErr.status === 401) {
          await storage.saveAuth(user, null);
          api.setAuthToken(null);
          api.setRefreshToken(null);
          session = await this.ensureBackendSessionDetailed(user, pin, { forceRefresh: true });
          if (!session.ok) {
            return {
              subscriptions: localSubs,
              warranties: localWars,
              isOnline: false,
              errorCode: session.errorCode,
              errorReason: session.errorReason,
            };
          }
          [remoteSubs, remoteWars] = await Promise.all([
            api.listSubscriptions(),
            api.listWarranties(),
          ]);
        } else {
          throw listErr;
        }
      }

      // O(N + M) subscription reconciliation via Map indexes
      const syncedSubsById = new Map<string, Subscription>();
      const syncedSubsBySignature = new Map<string, Subscription>();
      for (const rSub of remoteSubs) {
        syncedSubsById.set(rSub.id, rSub);
        const sig = `${rSub.name.trim().toLowerCase()}::${rSub.billingCycle}`;
        if (!syncedSubsBySignature.has(sig)) {
          syncedSubsBySignature.set(sig, rSub);
        }
      }

      const updatedLocalSubs: Subscription[] = [];
      for (const lSub of localSubs) {
        const sig = `${lSub.name.trim().toLowerCase()}::${lSub.billingCycle}`;
        const matchingRemote =
          (lSub.backendId ? syncedSubsById.get(lSub.backendId) : undefined) ||
          syncedSubsBySignature.get(sig);

        if (matchingRemote && syncedSubsById.has(matchingRemote.id)) {
          updatedLocalSubs.push({
            ...lSub,
            backendId: matchingRemote.id,
            synced: true,
          });
          syncedSubsById.delete(matchingRemote.id);
        } else if (!lSub.synced) {
          try {
            const created = await api.createSubscription({
              name: lSub.name,
              category: lSub.category,
              amount: lSub.amount,
              currency: lSub.currency || user.currency || 'USD',
              billing_cycle: lSub.billingCycle,
              next_billing_date: lSub.nextBillingDate,
              reminder_days_before: lSub.reminderDaysBefore,
              reminder_time: lSub.reminderTime || '09:00',
              client_id: lSub.id,
            });
            updatedLocalSubs.push({
              ...lSub,
              backendId: created.id,
              synced: true,
            });
          } catch {
            updatedLocalSubs.push(lSub);
          }
        } else {
          updatedLocalSubs.push(lSub);
        }
      }

      for (const [, remainingRemote] of syncedSubsById) {
        updatedLocalSubs.push({
          ...remainingRemote,
          userId: user.id,
          synced: true,
        });
      }

      // O(N + M) warranty reconciliation via Map indexes
      const syncedWarsById = new Map<string, Warranty>();
      const syncedWarsBySerial = new Map<string, Warranty>();
      const syncedWarsByName = new Map<string, Warranty>();
      for (const rWar of remoteWars) {
        syncedWarsById.set(rWar.id, rWar);
        if (rWar.serialNumber) {
          syncedWarsBySerial.set(rWar.serialNumber.trim(), rWar);
        }
        const nameKey = rWar.itemName.trim().toLowerCase();
        if (!syncedWarsByName.has(nameKey)) {
          syncedWarsByName.set(nameKey, rWar);
        }
      }

      const updatedLocalWars: Warranty[] = [];
      for (const lWar of localWars) {
        const matchingRemote =
          (lWar.backendId ? syncedWarsById.get(lWar.backendId) : undefined) ||
          (lWar.serialNumber ? syncedWarsBySerial.get(lWar.serialNumber.trim()) : undefined) ||
          syncedWarsByName.get(lWar.itemName.trim().toLowerCase());

        if (matchingRemote && syncedWarsById.has(matchingRemote.id)) {
          updatedLocalWars.push({
            ...lWar,
            backendId: matchingRemote.id,
            synced: true,
            receiptUrl: lWar.receiptUrl || matchingRemote.receiptUrl,
          });
          syncedWarsById.delete(matchingRemote.id);
        } else if (!lWar.synced) {
          try {
            const remoteReceipt = await resolveRemoteReceiptUrl(lWar.receiptUrl);
            const created = await api.createWarranty({
              item_name: lWar.itemName,
              brand: lWar.brand,
              model: lWar.model,
              serial_number: lWar.serialNumber,
              price: lWar.price,
              purchase_date: lWar.purchaseDate,
              expiry_date: lWar.expiryDate,
              reminder_days_before: lWar.reminderDaysBefore,
              reminder_time: lWar.reminderTime || '09:00',
              receipt_url: remoteReceipt,
              support_contact: lWar.supportContact,
              support_url: lWar.supportUrl,
              notes: lWar.notes,
              client_id: lWar.id,
            });
            updatedLocalWars.push({
              ...lWar,
              backendId: created.id,
              synced: true,
              receiptUrl: lWar.receiptUrl || created.receiptUrl,
            });
          } catch {
            updatedLocalWars.push(lWar);
          }
        } else {
          updatedLocalWars.push(lWar);
        }
      }

      for (const [, remainingRemote] of syncedWarsById) {
        updatedLocalWars.push({
          ...remainingRemote,
          userId: user.id,
          synced: true,
        });
      }

      await storage.saveSubscriptions(updatedLocalSubs, user.id);
      await storage.saveWarranties(updatedLocalWars, user.id);
      this.lastPullByUser.set(user.id, Date.now());
      this.lastErrorByUser.delete(user.id);

      return {
        subscriptions: updatedLocalSubs,
        warranties: updatedLocalWars,
        isOnline: true,
      };
    } catch (e) {
      this.lastHealthyAt = 0;
      const described = describeSyncError(e);
      console.warn('SyncAll background notice:', described.errorCode, e);
      this.lastErrorByUser.set(user.id, described);
      const [localSubs, localWars] = await Promise.all([
        storage.loadSubscriptions(user.id),
        storage.loadWarranties(user.id),
      ]);
      return {
        subscriptions: localSubs,
        warranties: localWars,
        isOnline: false,
        errorCode: described.errorCode,
        errorReason: described.errorReason,
      };
    } finally {
      this.isSyncing = false;
    }
  }
}

export const syncService = new SyncService();
