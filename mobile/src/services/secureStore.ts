import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { AuthTokens } from '../types';

const AUTH_TOKENS_KEY = 'swt_auth_tokens_v1';
const PIN_HASH_PREFIX = 'swt_pin_hash_v1_';
const SYNC_SECRET_PREFIX = 'swt_sync_secret_v1_';

let secureStoreAvailable: boolean | null = null;

function normalizeKey(key: string): string {
  // SecureStore only allows [A-Za-z0-9._-]
  return key.replace(/[^A-Za-z0-9._-]/g, '_');
}

async function canUseHardwareStore(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  if (secureStoreAvailable !== null) return secureStoreAvailable;
  try {
    secureStoreAvailable = await SecureStore.isAvailableAsync();
  } catch {
    secureStoreAvailable = false;
  }
  return secureStoreAvailable;
}

export async function getSecureItem(key: string): Promise<string | null> {
  const safeKey = normalizeKey(key);
  if (await canUseHardwareStore()) {
    try {
      return await SecureStore.getItemAsync(safeKey);
    } catch {
      // Fall through only if hardware store throws unexpectedly
    }
  }
  return AsyncStorage.getItem(`@swt_sec_${safeKey}`);
}

export async function setSecureItem(key: string, value: string): Promise<void> {
  const safeKey = normalizeKey(key);
  if (await canUseHardwareStore()) {
    await SecureStore.setItemAsync(safeKey, value, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
    return;
  }
  await AsyncStorage.setItem(`@swt_sec_${safeKey}`, value);
}

export async function deleteSecureItem(key: string): Promise<void> {
  const safeKey = normalizeKey(key);
  if (await canUseHardwareStore()) {
    try {
      await SecureStore.deleteItemAsync(safeKey);
    } catch {
      // ignore missing entry
    }
  }
  try {
    await AsyncStorage.removeItem(`@swt_sec_${safeKey}`);
  } catch {
    // ignore
  }
}

export const secureStore = {
  saveAuthTokens: async (tokens: AuthTokens | null): Promise<void> => {
    if (!tokens) {
      await deleteSecureItem(AUTH_TOKENS_KEY);
      return;
    }
    await setSecureItem(AUTH_TOKENS_KEY, JSON.stringify(tokens));
  },

  loadAuthTokens: async (): Promise<AuthTokens | null> => {
    try {
      const raw = await getSecureItem(AUTH_TOKENS_KEY);
      return raw ? (JSON.parse(raw) as AuthTokens) : null;
    } catch {
      return null;
    }
  },

  clearAuthTokens: async (): Promise<void> => {
    await deleteSecureItem(AUTH_TOKENS_KEY);
  },

  saveUserPinHash: async (userId: string, pinHash: string): Promise<void> => {
    await setSecureItem(`${PIN_HASH_PREFIX}${userId}`, pinHash);
  },

  loadUserPinHash: async (userId: string): Promise<string | null> => {
    return getSecureItem(`${PIN_HASH_PREFIX}${userId}`);
  },

  deleteUserPinHash: async (userId: string): Promise<void> => {
    await deleteSecureItem(`${PIN_HASH_PREFIX}${userId}`);
  },

  saveUserSyncSecret: async (userId: string, secret: string): Promise<void> => {
    await setSecureItem(`${SYNC_SECRET_PREFIX}${userId}`, secret);
  },

  loadUserSyncSecret: async (userId: string): Promise<string | null> => {
    return getSecureItem(`${SYNC_SECRET_PREFIX}${userId}`);
  },

  deleteUserSyncSecret: async (userId: string): Promise<void> => {
    await deleteSecureItem(`${SYNC_SECRET_PREFIX}${userId}`);
  },
};
