import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import {
  AccountDeletionReceipt,
  AuthTokens,
  AuthUser,
  CreateSubscriptionPayload,
  CreateWarrantyPayload,
  PresignedUploadResponse,
  Subscription,
  SubscriptionSummary,
  UpdateSubscriptionPayload,
  UpdateWarrantyPayload,
  Warranty,
} from '../types';

const ENV_API_URL = (process.env.EXPO_PUBLIC_API_URL || '').trim().replace(/\/+$/, '');

const DEFAULT_BASE_URL =
  ENV_API_URL || (typeof __DEV__ !== 'undefined' && __DEV__ ? 'http://localhost:8080' : '');

let currentBaseUrl = DEFAULT_BASE_URL;
let authToken: string | null = null;
let refreshToken: string | null = null;
let onTokensRefreshedCb: ((tokens: AuthTokens | null) => Promise<void> | void) | null = null;
let inFlightRefresh: Promise<AuthTokens | null> | null = null;

const REQUEST_TIMEOUT_MS = 30000;
const AUTH_SKIP_REFRESH_ENDPOINTS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/register',
  '/api/v1/auth/refresh',
  '/api/v1/auth/logout',
  '/api/v1/auth/forgot-password',
  '/api/v1/auth/reset-password',
]);

export const setApiBaseUrl = (url: string) => {
  currentBaseUrl = url.trim().replace(/\/+$/, '');
};

export const getApiBaseUrl = () => currentBaseUrl;

export const setAuthToken = (token: string | null) => {
  authToken = token;
};

export const getAuthToken = () => authToken;

export const setRefreshToken = (token: string | null) => {
  refreshToken = token;
};

export const getRefreshToken = () => refreshToken;

export const setOnTokensRefreshed = (
  cb: ((tokens: AuthTokens | null) => Promise<void> | void) | null
) => {
  onTokensRefreshedCb = cb;
};

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
  };
}

async function performSingleFlightRefresh(): Promise<AuthTokens | null> {
  if (!refreshToken) return null;
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    const tokenToUse = refreshToken;
    if (!tokenToUse) return null;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      const res = await fetch(`${currentBaseUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: tokenToUse }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        authToken = null;
        refreshToken = null;
        if (onTokensRefreshedCb) await onTokensRefreshedCb(null);
        return null;
      }

      const json = (await res.json()) as ApiResponse<AuthTokens>;
      if (!json.success || !json.data?.access_token) {
        authToken = null;
        refreshToken = null;
        if (onTokensRefreshedCb) await onTokensRefreshedCb(null);
        return null;
      }

      authToken = json.data.access_token;
      refreshToken = json.data.refresh_token || refreshToken;
      const updatedTokens: AuthTokens = {
        ...json.data,
        refresh_token: refreshToken,
      };
      if (onTokensRefreshedCb) {
        await onTokensRefreshedCb(updatedTokens);
      }
      return updatedTokens;
    } catch {
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  skipRetry: boolean = false
): Promise<T> {
  if (!currentBaseUrl) {
    throw new ApiError(0, 'CLOUD_NOT_CONFIGURED', 'Cloud sync endpoint is not configured.');
  }
  const url = `${currentBaseUrl}${endpoint}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      signal: options.signal || controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }

  // Transparent single-flight 401 token refresh
  if (
    response.status === 401 &&
    !skipRetry &&
    !AUTH_SKIP_REFRESH_ENDPOINTS.has(endpoint) &&
    refreshToken
  ) {
    const refreshed = await performSingleFlightRefresh();
    if (refreshed?.access_token) {
      return request<T>(endpoint, options, true);
    }
  }

  const text = await response.text();
  let json: ApiResponse<T>;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiError(
      response.status,
      'INVALID_RESPONSE',
      `Invalid server response (${response.status}): ${text.slice(0, 100)}`
    );
  }

  if (!response.ok || !json.success) {
    const code = json?.error?.code || `HTTP_${response.status}`;
    const errorMsg = json?.error?.message || `HTTP ${response.status}: Request failed`;
    throw new ApiError(response.status, code, errorMsg);
  }

  return json.data as T;
}

function normalizeAuthUser(raw: any): AuthUser {
  if (!raw) return raw;
  const email = String(raw.email || '').trim().toLowerCase();
  const emailLocal = email.split('@')[0] || 'User';
  const rawFirst = raw.firstName ?? raw.first_name ?? '';
  const rawLast = raw.lastName ?? raw.last_name ?? '';
  const rawUsername = raw.username ?? '';
  return {
    id: String(raw.id || ''),
    email,
    firstName: rawFirst || emailLocal.charAt(0).toUpperCase() + emailLocal.slice(1),
    lastName: rawLast || '',
    username: rawUsername || emailLocal.toLowerCase(),
    currency: raw.currency || 'USD',
    created_at: raw.created_at,
  };
}

function normalizeSubscription(item: any): Subscription {
  return {
    id: item.id || `sub_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    backendId: item.id,
    synced: true,
    userId: item.user_id,
    name: item.name,
    category: item.category || 'General',
    amount: typeof item.amount === 'number' ? item.amount : parseFloat(item.amount) || 0,
    currency: item.currency || 'USD',
    billingCycle: item.billing_cycle || 'monthly',
    nextBillingDate: item.next_billing_date
      ? item.next_billing_date.split('T')[0]
      : new Date().toISOString().split('T')[0],
    reminderDaysBefore:
      typeof item.reminder_days_before === 'number' ? item.reminder_days_before : 3,
    reminderTime: item.reminder_time || '09:00',
    isActive: typeof item.is_active === 'boolean' ? item.is_active : true,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
  };
}

function normalizeWarranty(item: any): Warranty {
  const purchaseStr = item.purchase_date
    ? item.purchase_date.split('T')[0]
    : item.purchaseDate || new Date().toISOString().split('T')[0];
  const expiryStr = item.expiry_date
    ? item.expiry_date.split('T')[0]
    : item.expiryDate || new Date().toISOString().split('T')[0];

  const pDate = new Date(purchaseStr);
  const eDate = new Date(expiryStr);
  const today = new Date();
  const totalDays = Math.max(
    1,
    Math.round((eDate.getTime() - pDate.getTime()) / (1000 * 60 * 60 * 24))
  );
  const daysRem = Math.round((eDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  return {
    id: item.id || `war_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    backendId: item.id,
    synced: true,
    userId: item.user_id,
    itemName: item.item_name || item.itemName || 'Protected Item',
    brand: item.brand || '',
    model: item.model || '',
    price: typeof item.price === 'number' ? item.price : parseFloat(item.price) || 0,
    serialNumber: item.serial_number || item.serialNumber || '',
    purchaseDate: purchaseStr,
    expiryDate: expiryStr,
    reminderDaysBefore:
      typeof item.reminder_days_before === 'number' ? item.reminder_days_before : 30,
    reminderTime: item.reminder_time || '09:00',
    receiptUrl: item.receipt_url || item.receiptUrl || '',
    supportContact: item.support_contact || item.supportContact || '',
    supportUrl: item.support_url || item.supportUrl || '',
    notes: item.notes || '',
    totalDurationDays: totalDays,
    daysRemaining: daysRem,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
  };
}

function toRFC3339Date(dateStr?: string): string {
  if (!dateStr) return new Date().toISOString();
  if (dateStr.includes('T')) return dateStr;
  return `${dateStr}T00:00:00Z`;
}

export const api = {
  getAuthToken,
  setAuthToken,
  getRefreshToken,
  setRefreshToken,
  setOnTokensRefreshed,
  setApiBaseUrl,
  getApiBaseUrl,

  // Health
  checkHealth: async (overrideBaseUrl?: string, timeoutMs: number = 25000): Promise<boolean> => {
    const targetUrl = (overrideBaseUrl ?? currentBaseUrl).trim().replace(/\/+$/, '');
    if (!targetUrl) return false;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(`${targetUrl}/healthz`, {
        method: 'GET',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      return res.ok;
    } catch {
      if (!overrideBaseUrl && Platform.OS === 'android' && currentBaseUrl.includes('localhost')) {
        try {
          const fallbackUrl = currentBaseUrl.replace('localhost', '10.0.2.2');
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 2500);
          const res = await fetch(`${fallbackUrl}/healthz`, {
            method: 'GET',
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          if (res.ok) {
            currentBaseUrl = fallbackUrl;
            return true;
          }
        } catch {
          // ignore
        }
      }
      return false;
    }
  },

  // Auth
  register: async (
    email: string,
    password: string,
    currency: string = 'USD',
    profile?: { first_name?: string; last_name?: string; username?: string }
  ): Promise<AuthUser> => {
    const raw = await request<any>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        currency,
        ...(profile?.first_name ? { first_name: profile.first_name } : {}),
        ...(profile?.last_name ? { last_name: profile.last_name } : {}),
        ...(profile?.username ? { username: profile.username } : {}),
      }),
    });
    return normalizeAuthUser(raw);
  },

  login: async (
    email: string,
    password: string
  ): Promise<{ user: AuthUser; tokens: AuthTokens }> => {
    const data = await request<{ user: any; tokens: AuthTokens }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (data?.tokens?.access_token) {
      setAuthToken(data.tokens.access_token);
    }
    if (data?.tokens?.refresh_token) {
      setRefreshToken(data.tokens.refresh_token);
    }
    return {
      user: normalizeAuthUser(data.user),
      tokens: data.tokens,
    };
  },

  refresh: async (token: string): Promise<AuthTokens> => {
    const tokens = await request<AuthTokens>('/api/v1/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: token }),
    });
    if (tokens?.access_token) {
      setAuthToken(tokens.access_token);
    }
    if (tokens?.refresh_token) {
      setRefreshToken(tokens.refresh_token);
    }
    return tokens;
  },

  logout: async (token: string): Promise<void> => {
    await request<{ logged_out: boolean }>('/api/v1/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: token }),
    });
  },

  logoutAll: async (): Promise<void> => {
    await request<{ logged_out_all: boolean }>('/api/v1/auth/logout-all', {
      method: 'POST',
    });
  },

  changePassword: async (currentPassword: string, newPassword: string): Promise<void> => {
    await request<{ password_updated: boolean }>('/api/v1/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
      }),
    });
  },

  forgotPassword: async (email: string): Promise<{ sent: boolean; message: string }> => {
    return request<{ sent: boolean; message: string }>('/api/v1/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });
  },

  resetPasswordWithOtp: async (
    email: string,
    otp: string,
    newPassword: string
  ): Promise<{ user: AuthUser; tokens: AuthTokens }> => {
    const data = await request<{ user: any; tokens: AuthTokens }>(
      '/api/v1/auth/reset-password',
      {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: otp.trim(),
          new_password: newPassword,
        }),
      }
    );
    if (data?.tokens?.access_token) {
      setAuthToken(data.tokens.access_token);
    }
    if (data?.tokens?.refresh_token) {
      setRefreshToken(data.tokens.refresh_token);
    }
    return {
      user: normalizeAuthUser(data.user),
      tokens: data.tokens,
    };
  },

  deleteAccount: async (
    password: string,
    confirmation: string
  ): Promise<AccountDeletionReceipt> => {
    return request<AccountDeletionReceipt>('/api/v1/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({
        password,
        confirmation,
      }),
    });
  },

  registerPushToken: async (expoPushToken: string, platform: string): Promise<void> => {
    await request<{ registered: boolean }>('/api/v1/devices/push-token', {
      method: 'POST',
      body: JSON.stringify({
        expo_push_token: expoPushToken,
        platform,
      }),
    });
  },

  unregisterPushToken: async (expoPushToken: string): Promise<void> => {
    await request<{ unregistered: boolean }>('/api/v1/devices/push-token', {
      method: 'DELETE',
      body: JSON.stringify({
        expo_push_token: expoPushToken,
      }),
    });
  },

  // Subscriptions
  listSubscriptions: async (limit?: number, offset?: number): Promise<Subscription[]> => {
    const params =
      limit !== undefined || offset !== undefined
        ? `?limit=${limit ?? 50}&offset=${offset ?? 0}`
        : '';
    const raw = await request<any[]>(`/api/v1/subscriptions${params}`, { method: 'GET' });
    return (raw || []).map(normalizeSubscription);
  },

  getSubscriptionSummary: async (): Promise<SubscriptionSummary> => {
    return request<SubscriptionSummary>('/api/v1/subscriptions/summary', { method: 'GET' });
  },

  getSubscription: async (id: string): Promise<Subscription> => {
    const raw = await request<any>(`/api/v1/subscriptions/${id}`, { method: 'GET' });
    return normalizeSubscription(raw);
  },

  createSubscription: async (payload: CreateSubscriptionPayload): Promise<Subscription> => {
    const formattedPayload = {
      ...payload,
      next_billing_date: toRFC3339Date(payload.next_billing_date),
    };
    const raw = await request<any>('/api/v1/subscriptions', {
      method: 'POST',
      body: JSON.stringify(formattedPayload),
    });
    return normalizeSubscription(raw);
  },

  updateSubscription: async (
    id: string,
    payload: UpdateSubscriptionPayload
  ): Promise<Subscription> => {
    const formattedPayload: any = { ...payload };
    if (payload.next_billing_date) {
      formattedPayload.next_billing_date = toRFC3339Date(payload.next_billing_date);
    }
    const raw = await request<any>(`/api/v1/subscriptions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(formattedPayload),
    });
    return normalizeSubscription(raw);
  },

  deleteSubscription: async (id: string): Promise<void> => {
    await request<void>(`/api/v1/subscriptions/${id}`, { method: 'DELETE' });
  },

  // Warranties
  listWarranties: async (limit?: number, offset?: number): Promise<Warranty[]> => {
    const params =
      limit !== undefined || offset !== undefined
        ? `?limit=${limit ?? 50}&offset=${offset ?? 0}`
        : '';
    const raw = await request<any[]>(`/api/v1/warranties${params}`, { method: 'GET' });
    return (raw || []).map(normalizeWarranty);
  },

  getWarranty: async (id: string): Promise<Warranty> => {
    const raw = await request<any>(`/api/v1/warranties/${id}`, { method: 'GET' });
    return normalizeWarranty(raw);
  },

  createWarranty: async (payload: CreateWarrantyPayload): Promise<Warranty> => {
    const formattedPayload = {
      ...payload,
      purchase_date: toRFC3339Date(payload.purchase_date),
      expiry_date: toRFC3339Date(payload.expiry_date),
    };
    const raw = await request<any>('/api/v1/warranties', {
      method: 'POST',
      body: JSON.stringify(formattedPayload),
    });
    return normalizeWarranty(raw);
  },

  updateWarranty: async (id: string, payload: UpdateWarrantyPayload): Promise<Warranty> => {
    const formattedPayload: any = { ...payload };
    if (payload.purchase_date) {
      formattedPayload.purchase_date = toRFC3339Date(payload.purchase_date);
    }
    if (payload.expiry_date) {
      formattedPayload.expiry_date = toRFC3339Date(payload.expiry_date);
    }
    const raw = await request<any>(`/api/v1/warranties/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(formattedPayload),
    });
    return normalizeWarranty(raw);
  },

  deleteWarranty: async (id: string): Promise<void> => {
    await request<void>(`/api/v1/warranties/${id}`, { method: 'DELETE' });
  },

  // Presigned S3/Storage Upload
  getPresignedUpload: async (
    filename: string,
    contentType: string
  ): Promise<PresignedUploadResponse> => {
    return request<PresignedUploadResponse>('/api/v1/warranties/presigned-upload', {
      method: 'POST',
      body: JSON.stringify({
        filename,
        content_type: contentType,
      }),
    });
  },

  uploadReceiptFile: async (
    localUri: string,
    fileName: string,
    contentType: string
  ): Promise<string> => {
    const presigned = await api.getPresignedUpload(fileName, contentType);
    const result = await FileSystem.uploadAsync(presigned.upload_url, localUri, {
      httpMethod: 'PUT',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: {
        'Content-Type': contentType,
      },
    });
    if (result.status < 200 || result.status >= 300) {
      throw new Error(`Receipt upload failed with status ${result.status}`);
    }
    return presigned.public_url;
  },
};
