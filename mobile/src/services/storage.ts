import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppSettings, AuthTokens, AuthUser, Subscription, Warranty } from '../types';
import {
  deriveBackendPassword,
  generateSecureSyncSecret,
  hashPin,
  isLegacyPinHash,
  verifyPin,
} from '../utils/crypto';
import { secureStore } from './secureStore';

const STORAGE_KEYS = {
  SUBSCRIPTIONS: '@swt_subscriptions_v1',
  WARRANTIES: '@swt_warranties_v1',
  SETTINGS: '@swt_settings_v1',
  AUTH_USER: '@swt_auth_user_v1',
  AUTH_TOKENS: '@swt_auth_tokens_v1',
  REGISTERED_USERS: '@swt_registered_users_v1',
  LAST_SIGNED_IN_USER_ID: '@swt_last_signed_in_user_v1',
  LAST_ACTIVE_AT: '@swt_last_active_at_v1',
  LEGACY_SUBSCRIPTIONS: '@swt_vault_subscriptions_v1',
  LEGACY_WARRANTIES: '@swt_vault_warranties_v1',
  LEGACY_SETTINGS: '@swt_vault_settings_v1',
  LEGACY_AUTH_USER: '@swt_vault_auth_user_v1',
  LEGACY_AUTH_TOKENS: '@swt_vault_auth_tokens_v1',
  LEGACY_REGISTERED_USERS: '@swt_vault_registered_users_v1',
};

const ENV_API_URL = (process.env.EXPO_PUBLIC_API_URL || '').trim().replace(/\/+$/, '');

export const defaultSettings: AppSettings = {
  theme: 'dark',
  currency: 'USD',
  backendUrl: ENV_API_URL || (typeof __DEV__ !== 'undefined' && __DEV__ ? 'http://localhost:8080' : ''),
  biometricsEnabled: true,
  autoLockMinutes: 15, // Always locks on cold reopen, plus 15m warm background window
  offlineMode: false,
  reminderTime: '09:00',
  remindersEnabled: true,
};

function sanitizeUserForAsyncStorage(user: AuthUser): AuthUser {
  const { pin: _pin, pinHash: _pinHash, backendPassword: _bp, ...safeUser } = user;
  return safeUser;
}

export const storage = {
  // Subscriptions - strictly isolated per user account
  loadSubscriptions: async (userId?: string): Promise<Subscription[]> => {
    try {
      if (userId) {
        const userKey = `@swt_user_subs_${userId}`;
        const data = await AsyncStorage.getItem(userKey);
        return data ? JSON.parse(data) : [];
      }
      const data =
        (await AsyncStorage.getItem(STORAGE_KEYS.SUBSCRIPTIONS)) ||
        (await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_SUBSCRIPTIONS));
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  saveSubscriptions: async (subs: Subscription[], userId?: string): Promise<void> => {
    try {
      const targetUserId = userId || (subs.length > 0 ? subs[0].userId : undefined);
      if (targetUserId) {
        const taggedSubs = subs.map((s) => ({ ...s, userId: targetUserId }));
        await AsyncStorage.setItem(`@swt_user_subs_${targetUserId}`, JSON.stringify(taggedSubs));
      } else {
        await AsyncStorage.setItem(STORAGE_KEYS.SUBSCRIPTIONS, JSON.stringify(subs));
      }
    } catch (e) {
      console.warn('Failed to save subscriptions', e);
    }
  },

  // Warranties - strictly isolated per user account
  loadWarranties: async (userId?: string): Promise<Warranty[]> => {
    try {
      if (userId) {
        const userKey = `@swt_user_warranties_${userId}`;
        const data = await AsyncStorage.getItem(userKey);
        return data ? JSON.parse(data) : [];
      }
      const data =
        (await AsyncStorage.getItem(STORAGE_KEYS.WARRANTIES)) ||
        (await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_WARRANTIES));
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  saveWarranties: async (warranties: Warranty[], userId?: string): Promise<void> => {
    try {
      const targetUserId = userId || (warranties.length > 0 ? warranties[0].userId : undefined);
      if (targetUserId) {
        const taggedWars = warranties.map((w) => ({ ...w, userId: targetUserId }));
        await AsyncStorage.setItem(`@swt_user_warranties_${targetUserId}`, JSON.stringify(taggedWars));
      } else {
        await AsyncStorage.setItem(STORAGE_KEYS.WARRANTIES, JSON.stringify(warranties));
      }
    } catch (e) {
      console.warn('Failed to save warranties', e);
    }
  },

  // Settings
  loadSettings: async (): Promise<AppSettings> => {
    try {
      const data =
        (await AsyncStorage.getItem(STORAGE_KEYS.SETTINGS)) ||
        (await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_SETTINGS));
      if (!data) return defaultSettings;
      const parsed = JSON.parse(data);
      const merged: AppSettings = { ...defaultSettings, ...parsed };
      const savedUrl = (parsed?.backendUrl || '').trim();
      const isLocalhostUrl = /^https?:\/\/(localhost|10\.0\.2\.2)(:\d+)?$/i.test(savedUrl);
      if (ENV_API_URL && (!savedUrl || isLocalhostUrl)) {
        merged.backendUrl = ENV_API_URL;
      } else if (!ENV_API_URL && typeof __DEV__ !== 'undefined' && !__DEV__ && isLocalhostUrl) {
        merged.backendUrl = '';
      }
      if (
        (parsed?.autoLockMinutes === 5 || parsed?.autoLockMinutes === 10080) &&
        !parsed?.sessionLockConfigured
      ) {
        merged.autoLockMinutes = 15;
        merged.sessionLockConfigured = true;
        await AsyncStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(merged));
      }
      return merged;
    } catch {
      return defaultSettings;
    }
  },

  saveSettings: async (settings: Partial<AppSettings>): Promise<AppSettings> => {
    try {
      const current = await storage.loadSettings();
      const updated = { ...current, ...settings };
      await AsyncStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(updated));
      return updated;
    } catch {
      return defaultSettings;
    }
  },

  // User Accounts & Registration
  loadRegisteredUsers: async (): Promise<AuthUser[]> => {
    try {
      const data =
        (await AsyncStorage.getItem(STORAGE_KEYS.REGISTERED_USERS)) ||
        (await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_REGISTERED_USERS));
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  registerUser: async (
    newUser: Omit<AuthUser, 'id'>,
    options?: { id?: string; syncSecret?: string }
  ): Promise<AuthUser> => {
    const users = await storage.loadRegisteredUsers();
    const existing = users.find(
      (u) =>
        u.email.toLowerCase() === newUser.email.toLowerCase() ||
        (u.username && newUser.username && u.username.toLowerCase() === newUser.username.toLowerCase())
    );
    if (existing) {
      throw new Error('An account with this email or username already exists.');
    }

    const id = options?.id || `usr_${Date.now()}`;
    if (newUser.pin) {
      const pinHash = hashPin(newUser.pin, id);
      await secureStore.saveUserPinHash(id, pinHash);
    }
    const syncSecret =
      options?.syncSecret ||
      (newUser.pin ? deriveBackendPassword(newUser.email, newUser.pin) : generateSecureSyncSecret());
    await secureStore.saveUserSyncSecret(id, syncSecret);

    const safeCreated = sanitizeUserForAsyncStorage({
      ...newUser,
      id,
      created_at: newUser.created_at || new Date().toISOString(),
    });

    const updated = [...users, safeCreated];
    await AsyncStorage.setItem(STORAGE_KEYS.REGISTERED_USERS, JSON.stringify(updated));
    await storage.saveLastSignedInUserId(id);
    await storage.saveAuth(safeCreated, null);
    return safeCreated;
  },

  verifyUserPin: (user: AuthUser, inputPin: string): boolean => {
    if (user.pinHash) {
      return verifyPin(inputPin, user.id, user.pinHash);
    }
    if (user.pin) {
      return user.pin === inputPin;
    }
    return false;
  },

  // Preferred async PIN verification checking Keystore/Keychain first and auto-upgrading legacy hashes
  verifyUserPinSecure: async (user: AuthUser, inputPin: string): Promise<boolean> => {
    const secureHash = await secureStore.loadUserPinHash(user.id);
    if (secureHash) {
      const ok = verifyPin(inputPin, user.id, secureHash);
      if (ok && isLegacyPinHash(secureHash)) {
        await secureStore.saveUserPinHash(user.id, hashPin(inputPin, user.id));
      }
      return ok;
    }

    // Legacy fallback: hash or plaintext previously stored in AsyncStorage
    let ok = false;
    if (user.pinHash) {
      ok = verifyPin(inputPin, user.id, user.pinHash);
    } else if (user.pin) {
      ok = user.pin === inputPin;
    }

    if (ok) {
      // Transparently migrate verified credential into PBKDF2 in hardware-backed storage & scrub AsyncStorage
      await secureStore.saveUserPinHash(user.id, hashPin(inputPin, user.id));
      try {
        const users = await storage.loadRegisteredUsers();
        const cleaned = users.map((u) => (u.id === user.id ? sanitizeUserForAsyncStorage(u) : u));
        await AsyncStorage.setItem(STORAGE_KEYS.REGISTERED_USERS, JSON.stringify(cleaned));
      } catch {
        // non-fatal cleanup error
      }
    }
    return ok;
  },

  updateUserPin: async (userId: string, newPin: string): Promise<AuthUser | null> => {
    try {
      const users = await storage.loadRegisteredUsers();
      const targetIdx = users.findIndex((u) => u.id === userId);
      if (targetIdx === -1) return null;

      const pinHash = hashPin(newPin, userId);
      await secureStore.saveUserPinHash(userId, pinHash);

      const safeUser = sanitizeUserForAsyncStorage(users[targetIdx]);
      const updatedUsers = [...users];
      updatedUsers[targetIdx] = safeUser;
      await AsyncStorage.setItem(STORAGE_KEYS.REGISTERED_USERS, JSON.stringify(updatedUsers));

      const currentAuth = await storage.loadAuth();
      if (currentAuth.user?.id === userId) {
        await storage.saveAuth(safeUser, currentAuth.tokens);
      }
      return safeUser;
    } catch (e) {
      console.warn('Failed to update user PIN', e);
      return null;
    }
  },

  getUserSyncSecret: async (userId: string): Promise<string | null> => {
    return secureStore.loadUserSyncSecret(userId);
  },

  setUserSyncSecret: async (userId: string, secret: string): Promise<void> => {
    await secureStore.saveUserSyncSecret(userId, secret);
  },

  getOrCreateSyncSecret: async (userId: string): Promise<string> => {
    const existing = await secureStore.loadUserSyncSecret(userId);
    if (existing) return existing;
    const generated = generateSecureSyncSecret();
    await secureStore.saveUserSyncSecret(userId, generated);
    return generated;
  },

  upsertRecoveredUser: async (params: {
    id?: string;
    email: string;
    pin: string;
    currency?: string;
    syncSecret: string;
    firstName?: string;
    lastName?: string;
    username?: string;
  }): Promise<AuthUser> => {
    const cleanEmail = params.email.trim().toLowerCase();
    const users = await storage.loadRegisteredUsers();
    const existingIdx = users.findIndex((u) => u.email.toLowerCase() === cleanEmail);

    if (existingIdx !== -1) {
      const target = users[existingIdx];
      await secureStore.saveUserPinHash(target.id, hashPin(params.pin, target.id));
      await secureStore.saveUserSyncSecret(target.id, params.syncSecret);
      const safeUser = sanitizeUserForAsyncStorage({
        ...target,
        firstName: params.firstName?.trim() || target.firstName,
        lastName: params.lastName !== undefined ? params.lastName.trim() : target.lastName,
        username: params.username?.trim().toLowerCase() || target.username,
        currency: params.currency || target.currency || 'USD',
      });
      const updatedUsers = [...users];
      updatedUsers[existingIdx] = safeUser;
      await AsyncStorage.setItem(STORAGE_KEYS.REGISTERED_USERS, JSON.stringify(updatedUsers));
      await storage.saveLastSignedInUserId(safeUser.id);
      return safeUser;
    }

    const emailLocal = cleanEmail.split('@')[0] || 'User';
    const displayFirst =
      params.firstName?.trim() || emailLocal.charAt(0).toUpperCase() + emailLocal.slice(1);
    const id = params.id || `usr_${Date.now()}`;
    await secureStore.saveUserPinHash(id, hashPin(params.pin, id));
    await secureStore.saveUserSyncSecret(id, params.syncSecret);

    const safeCreated = sanitizeUserForAsyncStorage({
      id,
      email: cleanEmail,
      firstName: displayFirst,
      lastName: params.lastName?.trim() || '',
      username: (params.username || emailLocal).toLowerCase(),
      currency: params.currency || 'USD',
      created_at: new Date().toISOString(),
    });
    await AsyncStorage.setItem(
      STORAGE_KEYS.REGISTERED_USERS,
      JSON.stringify([...users, safeCreated])
    );
    await storage.saveLastSignedInUserId(id);
    return safeCreated;
  },

  deleteLocalUser: async (userId: string): Promise<void> => {
    try {
      await secureStore.deleteUserPinHash(userId);
      await secureStore.deleteUserSyncSecret(userId);
      await secureStore.clearAuthTokens();

      const keysToRemove = [
        `@swt_user_subs_${userId}`,
        `@swt_user_warranties_${userId}`,
        `@swt_sync_queue_v1_${userId}`,
        `@swt_user_notifs_${userId}`,
        STORAGE_KEYS.AUTH_USER,
        STORAGE_KEYS.AUTH_TOKENS,
        STORAGE_KEYS.LAST_ACTIVE_AT,
        STORAGE_KEYS.LEGACY_AUTH_USER,
        STORAGE_KEYS.LEGACY_AUTH_TOKENS,
      ];
      await AsyncStorage.multiRemove(keysToRemove);

      const users = await storage.loadRegisteredUsers();
      const remaining = users.filter((u) => u.id !== userId);
      if (remaining.length > 0) {
        await AsyncStorage.setItem(STORAGE_KEYS.REGISTERED_USERS, JSON.stringify(remaining));
      } else {
        await AsyncStorage.removeItem(STORAGE_KEYS.REGISTERED_USERS);
      }

      const lastId = await storage.loadLastSignedInUserId();
      if (lastId === userId) {
        if (remaining.length > 0) {
          await storage.saveLastSignedInUserId(remaining[0].id);
        } else {
          await AsyncStorage.removeItem(STORAGE_KEYS.LAST_SIGNED_IN_USER_ID);
        }
      }
    } catch (e) {
      console.warn('Failed to erase local user vault', e);
    }
  },

  saveLastSignedInUserId: async (userId: string): Promise<void> => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.LAST_SIGNED_IN_USER_ID, userId);
    } catch {
      // ignore
    }
  },

  loadLastSignedInUserId: async (): Promise<string | null> => {
    try {
      return await AsyncStorage.getItem(STORAGE_KEYS.LAST_SIGNED_IN_USER_ID);
    } catch {
      return null;
    }
  },

  // Auth User & Session (tokens stored in SecureStore; legacy AsyncStorage tokens migrated & scrubbed)
  loadAuth: async (): Promise<{ user: AuthUser | null; tokens: AuthTokens | null }> => {
    try {
      const userStr =
        (await AsyncStorage.getItem(STORAGE_KEYS.AUTH_USER)) ||
        (await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_AUTH_USER));

      let tokens = await secureStore.loadAuthTokens();
      if (!tokens) {
        const legacyTokensStr =
          (await AsyncStorage.getItem(STORAGE_KEYS.AUTH_TOKENS)) ||
          (await AsyncStorage.getItem(STORAGE_KEYS.LEGACY_AUTH_TOKENS));
        if (legacyTokensStr) {
          tokens = JSON.parse(legacyTokensStr) as AuthTokens;
          await secureStore.saveAuthTokens(tokens);
          await AsyncStorage.removeItem(STORAGE_KEYS.AUTH_TOKENS);
          await AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH_TOKENS);
        }
      }

      return {
        user: userStr ? JSON.parse(userStr) : null,
        tokens,
      };
    } catch {
      return { user: null, tokens: null };
    }
  },

  saveAuth: async (user: AuthUser | null, tokens: AuthTokens | null): Promise<void> => {
    try {
      if (user) {
        const safeUser = sanitizeUserForAsyncStorage(user);
        await AsyncStorage.setItem(STORAGE_KEYS.AUTH_USER, JSON.stringify(safeUser));
      } else {
        await AsyncStorage.removeItem(STORAGE_KEYS.AUTH_USER);
        await AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH_USER);
      }

      if (tokens) {
        await secureStore.saveAuthTokens(tokens);
      } else {
        await secureStore.clearAuthTokens();
      }
      // Scrub legacy plaintext token keys if present
      await AsyncStorage.removeItem(STORAGE_KEYS.AUTH_TOKENS);
      await AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH_TOKENS);
    } catch (e) {
      console.warn('Failed to save auth to storage', e);
    }
  },

  // Session inactivity tracking for Biometric / PIN app lock
  loadLastActiveAt: async (): Promise<number | null> => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEYS.LAST_ACTIVE_AT);
      if (!raw) return null;
      const num = Number(raw);
      return Number.isFinite(num) && num > 0 ? num : null;
    } catch {
      return null;
    }
  },

  saveLastActiveAt: async (timestamp: number = Date.now()): Promise<void> => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.LAST_ACTIVE_AT, String(timestamp));
    } catch (e) {
      console.warn('Failed to save last active timestamp', e);
    }
  },

  clearLastActiveAt: async (): Promise<void> => {
    try {
      await AsyncStorage.removeItem(STORAGE_KEYS.LAST_ACTIVE_AT);
    } catch {
      // ignore
    }
  },

  // Clear active session (Sign out, preserving registered accounts & local vaults)
  signOut: async (): Promise<void> => {
    try {
      await AsyncStorage.removeItem(STORAGE_KEYS.AUTH_USER);
      await AsyncStorage.removeItem(STORAGE_KEYS.AUTH_TOKENS);
      await AsyncStorage.removeItem(STORAGE_KEYS.LAST_ACTIVE_AT);
      await AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH_USER);
      await AsyncStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH_TOKENS);
      await secureStore.clearAuthTokens();
    } catch (e) {
      console.warn('Failed to sign out', e);
    }
  },

  // Clear All Data (full local wipe across all users, queues, and Keystore/Keychain entries)
  clearAll: async (): Promise<void> => {
    try {
      const users = await storage.loadRegisteredUsers();
      for (const u of users) {
        await secureStore.deleteUserPinHash(u.id);
        await secureStore.deleteUserSyncSecret(u.id);
      }
      await secureStore.clearAuthTokens();

      const allKeys = await AsyncStorage.getAllKeys();
      const swtKeys = allKeys.filter((k) => k.startsWith('@swt_'));
      if (swtKeys.length > 0) {
        await AsyncStorage.multiRemove(swtKeys);
      }
    } catch (e) {
      console.warn('Failed to clear storage', e);
    }
  },
};
