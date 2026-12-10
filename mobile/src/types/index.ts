export type BillingCycle = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export interface Subscription {
  id: string;
  backendId?: string;
  synced?: boolean;
  userId?: string;
  name: string;
  category: string;
  amount: number;
  currency: string;
  billingCycle: BillingCycle;
  nextBillingDate: string; // ISO date YYYY-MM-DD
  reminderDaysBefore: number;
  reminderTime?: string; // "HH:MM" 24h local time
  isActive: boolean;
  logoUrl?: string;
  brandColor?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateSubscriptionPayload {
  name: string;
  category: string;
  amount: number;
  currency?: string;
  billing_cycle: BillingCycle;
  next_billing_date?: string;
  reminder_days_before?: number;
  reminder_time?: string;
  client_id?: string;
}

export interface UpdateSubscriptionPayload {
  name?: string;
  category?: string;
  amount?: number;
  currency?: string;
  billing_cycle?: BillingCycle;
  next_billing_date?: string;
  reminder_days_before?: number;
  reminder_time?: string;
  is_active?: boolean;
}

export interface Warranty {
  id: string;
  backendId?: string;
  synced?: boolean;
  userId?: string;
  itemName: string;
  brand: string;
  price?: number;
  model?: string;
  serialNumber: string;
  purchaseDate: string; // ISO date YYYY-MM-DD
  expiryDate: string; // ISO date YYYY-MM-DD
  reminderDaysBefore?: number;
  reminderTime?: string; // "HH:MM" 24h local time
  receiptUrl?: string;
  supportContact?: string;
  supportUrl?: string;
  notes?: string;
  totalDurationDays: number;
  daysRemaining: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateWarrantyPayload {
  item_name: string;
  brand?: string;
  model?: string;
  serial_number?: string;
  price?: number;
  purchase_date: string;
  expiry_date: string;
  reminder_days_before?: number;
  reminder_time?: string;
  receipt_url?: string;
  support_contact?: string;
  support_url?: string;
  notes?: string;
  client_id?: string;
}

export interface UpdateWarrantyPayload {
  item_name?: string;
  brand?: string;
  model?: string;
  serial_number?: string;
  price?: number;
  purchase_date?: string;
  expiry_date?: string;
  reminder_days_before?: number;
  reminder_time?: string;
  receipt_url?: string;
  support_contact?: string;
  support_url?: string;
  notes?: string;
}

export interface PresignedUploadResponse {
  upload_url: string;
  key: string;
  public_url: string;
  expires_in: number;
}

export interface SubscriptionSummary {
  total_count: number;
  active_count: number;
  monthly_burn_rate_by_currency: Record<string, number>;
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  expires_at?: string;
  token_type?: string;
  expires_in?: number;
}

export interface AuthUser {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  pin?: string;
  pinHash?: string;
  backendPassword?: string;
  currency: string;
  created_at?: string;
}

export interface AccountDeletionReceipt {
  deleted: boolean;
  deleted_at: string;
  subscriptions_removed: boolean;
  warranties_removed: boolean;
  receipts_removed: number;
  sessions_revoked: boolean;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  currency: 'USD' | 'EUR' | 'KES' | 'GBP';
  backendUrl: string;
  biometricsEnabled: boolean;
  autoLockMinutes: number;
  sessionLockConfigured?: boolean;
  offlineMode: boolean;
  reminderTime: string;
  remindersEnabled: boolean;
}

export interface ScannedReceiptData {
  imageUri: string;
  fileType?: 'image' | 'pdf';
  fileName?: string;
  merchant?: string;
  amount?: number;
  currency?: string;
  date?: string;
  serialNumber?: string;
  confidence: number;
  rawText?: string;
}

export interface SpendingCategory {
  name: string;
  amount: number;
  percentage: number;
  color?: string;
}

export interface DashboardStats {
  monthlyBurn: number;
  annualBurn: number;
  activeSubscriptionsCount: number;
  activeWarrantiesCount: number;
  expiringWarrantiesCount: number;
  renewalsNext7DaysCount: number;
}
export type VaultStats = DashboardStats;

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  date: string;
  type: 'payment' | 'warranty' | 'scanner' | 'general';
  isRead: boolean;
  itemId?: string;
  itemType?: 'subscription' | 'warranty';
  actionable?: boolean;
}
