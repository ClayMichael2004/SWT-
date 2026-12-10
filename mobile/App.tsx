import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal as RNModal,
  Platform,
  useWindowDimensions,
  KeyboardAvoidingView,
  Image,
  ActivityIndicator,
  RefreshControl,
  AppState,
  Linking,
  Share,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Network from 'expo-network';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';

import { Icon } from './src/icons/Icon';
import { AppDialogConfig, AppDialogModal } from './src/components/AppDialog';
import { AppSheet } from './src/components/AppSheet';
import { DatePickerField } from './src/components/DatePickerField';
import { LandingScreen } from './src/components/LandingScreen';
import { darkTheme, lightTheme, Theme } from './src/theme/theme';
import {
  BillingCycle,
  Subscription,
  Warranty,
  AppSettings,
  AuthUser,
  AppNotification,
} from './src/types';
import { api, ApiError, setApiBaseUrl } from './src/services/api';
import { storage, defaultSettings } from './src/services/storage';
import { scannerService, SmartReceiptAnalysis, ScanProgressCallback } from './src/services/scanner';
import {
  notificationService,
  NotificationPermissionState,
  ActiveReminderAlertPayload,
} from './src/services/notificationService';
import {
  advanceBillingDate,
  calculateLocalDaysUntil,
  formatLocalIsoDate,
  formatReminderTime,
  parseLocalDate,
  parseReminderTime,
} from './src/services/reminderScheduler';
import {
  computeBudgetSharePct,
  computeNext30DaysDueTotal,
  getUpcomingItemsNext30Days,
  normalizeFlexibleDate,
  sortSubscriptionsByUrgency,
  sortWarrantiesByUrgency,
  toMonthlyCost,
  toYearlyCost,
} from './src/services/financeMath';
import { getBackendSecret, syncService } from './src/services/syncService';
import {
  AUTO_LOCK_OPTIONS,
  formatAutoLockLabel,
  shouldLockForInactivity,
} from './src/services/sessionLock';
import { injectGlobalScrollbarHiding, noScrollbarProps } from './src/utils/scrollStyles';

// Single source of truth for zero-scrollbar configuration
const noScrollProps = noScrollbarProps;

export const EXCHANGE_RATES: Record<string, number> = {
  USD: 1.0,
  EUR: 0.92,
  GBP: 0.79,
  KES: 130.0,
};

export function convertCurrency(
  amount: number,
  fromCurrency: string,
  toCurrency: string
): number {
  if (!amount || fromCurrency === toCurrency) return amount;
  const fromRate = EXCHANGE_RATES[fromCurrency] || 1.0;
  const toRate = EXCHANGE_RATES[toCurrency] || 1.0;
  const inUSD = amount / fromRate;
  const converted = inUSD * toRate;
  return Math.round(converted * 100) / 100;
}

function formatCurrency(amount: number, currency: string = 'USD'): string {
  const symbols: Record<string, string> = {
    USD: '$',
    EUR: '€',
    KES: 'KSh ',
    GBP: '£',
  };
  const sym = symbols[currency] || '$';
  const parts = (amount || 0).toFixed(2).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sym}${parts.join('.')}`;
}

function calculateDaysUntil(dateStr: string): number {
  return calculateLocalDaysUntil(dateStr);
}

function formatScheduledDateLabel(date: Date): string {
  try {
    return date.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return date.toISOString();
  }
}

function formatHumanDate(dateStr?: string): string {
  if (!dateStr) return '';
  const d = parseLocalDate(dateStr, 0, 0);
  if (!d) return dateStr;
  try {
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: 'numeric' }),
    });
  } catch {
    return dateStr;
  }
}

function formatRelativeDays(days: number): string {
  if (days < 0) {
    const abs = Math.abs(days);
    return `${abs}d overdue`;
  }
  if (days === 0) return 'Due today';
  if (days === 1) return 'Tomorrow';
  return `In ${days}d`;
}

function MainApp() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();

  // Authentication & Flow State
  const [authScreen, setAuthScreen] = useState<'landing' | 'login' | 'signup'>('landing');
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);

  // Sign In Form State
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPin, setLoginPin] = useState('');
  const [loginError, setLoginError] = useState('');
  const [biometricAvailable, setBiometricAvailable] = useState(false);

  // Sign Up Form State
  const [regEmail, setRegEmail] = useState('');
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPin, setRegPin] = useState('');
  const [regConfirmPin, setRegConfirmPin] = useState('');
  const [regError, setRegError] = useState('');
  const [regDuplicateEmail, setRegDuplicateEmail] = useState('');

  // Account Deletion Modal State
  const [deleteAccountModalVisible, setDeleteAccountModalVisible] = useState(false);
  const [deletePin, setDeletePin] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteAccountError, setDeleteAccountError] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  // Main App Navigation & Theme
  const [activeTab, setActiveTab] = useState<'Home' | 'Subscriptions' | 'Warranties' | 'Insights'>('Home');
  const [dark, setDark] = useState(true);
  const [masked, setMasked] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(defaultSettings);
  const [isLoading, setIsLoading] = useState(true);

  // Real User Records
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [warranties, setWarranties] = useState<Warranty[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  // OS Reminder & Notification State
  const [notifPermission, setNotifPermission] = useState<NotificationPermissionState>({
    granted: true,
    status: 'undetermined',
    canAskAgain: true,
  });
  const [scheduledAlarmsCount, setScheduledAlarmsCount] = useState(0);
  const [itemScheduledDates, setItemScheduledDates] = useState<Date[]>([]);
  const [activeReminderAlert, setActiveReminderAlert] = useState<ActiveReminderAlertPayload | null>(null);

  // Fingerprint / Biometric App Lock State
  const [isAppLocked, setIsAppLocked] = useState(false);
  const [hasFingerprintHardware, setHasFingerprintHardware] = useState(false);
  const [biometricLabel, setBiometricLabel] = useState('Fingerprint');
  const [lockPin, setLockPin] = useState('');
  const [lockError, setLockError] = useState('');
  const [lockFailedAttempts, setLockFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState(0);
  const [lockoutRemainingSec, setLockoutRemainingSec] = useState(0);
  const [isUnlockingBio, setIsUnlockingBio] = useState(false);
  const [showLockPinInput, setShowLockPinInput] = useState(false);
  const [hasPendingSync, setHasPendingSync] = useState(false);

  const suppressAutoLockRef = useRef(false);
  const autoPromptedLockRef = useRef(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasOnlineRef = useRef<boolean | null>(null);

  // Search & Filter
  const [subFilter, setSubFilter] = useState<'All' | 'Active' | 'Paused'>('All');
  const [subQuery, setSubQuery] = useState('');
  const [warrantyFilter, setWarrantyFilter] = useState<'All' | 'Covered' | 'Ending soon'>('All');
  const [warrantyQuery, setWarrantyQuery] = useState('');

  // Modals
  const [activeModal, setActiveModal] = useState<'add' | 'settings' | 'subDetail' | 'warDetail' | 'notifications' | null>(null);
  const [selectedSub, setSelectedSub] = useState<Subscription | null>(null);
  const [selectedWarranty, setSelectedWarranty] = useState<Warranty | null>(null);
  const [copiedSerial, setCopiedSerial] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [dialog, setDialog] = useState<AppDialogConfig | null>(null);
  const showDialog = useCallback((cfg: AppDialogConfig) => setDialog(cfg), []);
  const closeDialog = useCallback(() => setDialog(null), []);

  // Plus (+) Button Add Flow State
  // Step 1: 'category' (Subscription vs Warranty)
  // Step 2: 'method' (Scan vs Manual)
  // Step 3: 'review' (Extracted OCR review or manual input)
  const [addFlowStep, setAddFlowStep] = useState<'category' | 'method' | 'review'>('category');
  const [addType, setAddType] = useState<'subscription' | 'warranty'>('subscription');
  const [addMethod, setAddMethod] = useState<'scan' | 'manual'>('scan');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scannedData, setScannedData] = useState<SmartReceiptAnalysis | null>(null);

  // PIN Reset Modal State (Email OTP + local Fingerprint fallback)
  const [resetPinModalVisible, setResetPinModalVisible] = useState(false);
  const [resetStep, setResetStep] = useState<'email' | 'verify' | 'fingerprint'>('email');
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetPinUser, setResetPinUser] = useState<AuthUser | null>(null);
  const [resetNewPin, setResetNewPin] = useState('');
  const [resetConfirmPin, setResetConfirmPin] = useState('');
  const [resetPinError, setResetPinError] = useState('');
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [otpResendSeconds, setOtpResendSeconds] = useState(0);
  const [isResettingPin, setIsResettingPin] = useState(false);

  // Background Tasks & Loading States for UI/UX Feedback
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isBiometricLoading, setIsBiometricLoading] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [isSavingRecord, setIsSavingRecord] = useState(false);
  const [isDeletingRecord, setIsDeletingRecord] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'device'>('idle');
  const [cloudSyncNote, setCloudSyncNote] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [scanStatus, setScanStatus] = useState('Analyzing document and extracting details...');
  const [scanStageIndex, setScanStageIndex] = useState(1);

  // Form Fields for Add / Confirmation
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState('Work');
  const [formAmount, setFormAmount] = useState('');
  const [formCycle, setFormCycle] = useState<BillingCycle>('monthly');
  const [formDate, setFormDate] = useState(new Date().toISOString().split('T')[0]);
  const [formBrand, setFormBrand] = useState('');
  const [formSerial, setFormSerial] = useState('');
  const [formExpiryDate, setFormExpiryDate] = useState('');
  const [formReminderTime, setFormReminderTime] = useState('09:00');
  const [formReminderDays, setFormReminderDays] = useState<number>(3);

  const theme: Theme = dark ? darkTheme : lightTheme;

  // Show transient toast without race truncation
  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2600);
  };

  // Safe area top spacing with generous breathing room
  const topSafePadding = Math.max(insets.top + 20, Platform.OS === 'android' ? 52 : 44);
  const horizontalPadding = Math.min(22, Math.max(16, width * 0.05));
  const bottomBarPadding = Math.max(insets.bottom, 16);

  const refreshAlarmStats = useCallback(async () => {
    const [perm, count] = await Promise.all([
      notificationService.getPermissionStatus(),
      notificationService.getAllScheduledCount(),
    ]);
    setNotifPermission(perm);
    setScheduledAlarmsCount(count);
    return { perm, count };
  }, []);

  const handleRequestNotificationPermission = useCallback(async () => {
    const perm = await notificationService.requestPermissions();
    setNotifPermission(perm);
    if (!perm.granted) {
      if (!perm.canAskAgain && Platform.OS !== 'web') {
        showDialog({
          title: 'Enable Notifications',
          message: 'Notifications are turned off in phone settings. Allow them to receive renewal banners and reminder chimes.',
          tone: 'warning',
          icon: 'bell',
          actions: [
            { label: 'Not now', variant: 'secondary' },
            {
              label: 'Open Settings',
              variant: 'primary',
              onPress: () => {
                Linking.openSettings().catch(() => {});
              },
            },
          ],
        });
      } else {
        showToast('Notification permission is needed to alert you.');
      }
      return perm;
    }

    if (isAuthenticated && authUser) {
      const count = await notificationService.syncAllScheduledReminders(
        subscriptions,
        warranties,
        settings,
        authUser.id
      );
      setScheduledAlarmsCount(count);
      showToast(`Alerts enabled · ${count} reminder${count === 1 ? '' : 's'} scheduled`);
    } else {
      showToast('Reminder notifications enabled!');
    }
    return perm;
  }, [authUser, isAuthenticated, settings, subscriptions, warranties]);

  // Fingerprint-first authentication helper (reused for Login & App Lock)
  const authenticateWithFingerprint = useCallback(
    async (promptMessage: string): Promise<LocalAuthentication.LocalAuthenticationResult> => {
      const bioSupported = await LocalAuthentication.hasHardwareAsync();
      const bioEnrolled = await LocalAuthentication.isEnrolledAsync();
      if (!bioSupported || !bioEnrolled) {
        return { success: false, error: 'not_enrolled' };
      }

      let securityLevel: LocalAuthentication.BiometricsSecurityLevel = 'weak';
      if (Platform.OS === 'android') {
        try {
          const enrolledLevel = await LocalAuthentication.getEnrolledLevelAsync();
          if (enrolledLevel >= LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG) {
            securityLevel = 'strong';
          }
        } catch {
          // fallback to weak
        }
      }

      return await LocalAuthentication.authenticateAsync({
        promptMessage,
        promptSubtitle: 'Verify with your fingerprint',
        cancelLabel: 'Use 6-digit PIN',
        fallbackLabel: 'Use 6-digit PIN',
        disableDeviceFallback: true,
        biometricsSecurityLevel: securityLevel,
      });
    },
    []
  );

  // Lock screen: unlock via Fingerprint
  const handleUnlockWithBiometrics = useCallback(async () => {
    if (isUnlockingBio) return;
    setIsUnlockingBio(true);
    setLockError('');
    try {
      const res = await authenticateWithFingerprint('Unlock SWT');
      if (res.success) {
        await storage.saveLastActiveAt(Date.now());
        setIsAppLocked(false);
        setShowLockPinInput(false);
        setLockPin('');
        setLockFailedAttempts(0);
        setLockoutUntil(0);
        setLockoutRemainingSec(0);
        showToast('Unlocked');
      } else if (res.error === 'not_enrolled' || res.error === 'not_available') {
        setShowLockPinInput(true);
        setLockError('No fingerprint enrolled. Enter your 6-digit PIN.');
      } else if (res.error === 'lockout') {
        setShowLockPinInput(true);
        setLockError('Too many fingerprint attempts. Use your 6-digit PIN.');
      } else if (res.error === 'user_cancel' || res.error === 'user_fallback') {
        setShowLockPinInput(true);
      } else if (res.error !== 'app_cancel' && res.error !== 'system_cancel') {
        setLockError('Fingerprint not recognized. Try again or use PIN.');
      }
    } catch {
      setShowLockPinInput(true);
      setLockError('Fingerprint unavailable. Enter your 6-digit PIN.');
    } finally {
      setIsUnlockingBio(false);
    }
  }, [authenticateWithFingerprint, isUnlockingBio]);

  // Lock screen: unlock via 6-digit PIN fallback
  const handleLockPinUnlock = async () => {
    const now = Date.now();
    if (lockoutUntil > now) {
      return;
    }
    if (!lockPin || lockPin.length !== 6) {
      setLockError('Enter your 6-digit PIN.');
      return;
    }
    if (authUser && (await storage.verifyUserPinSecure(authUser, lockPin))) {
      const unlockedPin = lockPin;
      await storage.saveLastActiveAt(Date.now());
      setIsAppLocked(false);
      setShowLockPinInput(false);
      setLockPin('');
      setLockError('');
      setLockFailedAttempts(0);
      setLockoutUntil(0);
      setLockoutRemainingSec(0);
      showToast('Unlocked');
      syncService.migrateLegacySyncSecretIfNeeded(authUser, unlockedPin).catch(() => {});
    } else {
      const nextAttempts = lockFailedAttempts + 1;
      setLockFailedAttempts(nextAttempts);
      setLockPin('');
      if (nextAttempts >= 5) {
        const until = Date.now() + 30_000;
        setLockoutUntil(until);
        setLockoutRemainingSec(30);
        setLockFailedAttempts(0);
        setShowLockPinInput(true);
        setLockError('Too many attempts. Try again in 30s.');
      } else {
        setLockError(`Incorrect PIN (${5 - nextAttempts} left).`);
      }
    }
  };

  // Live 30s lockout countdown for lock screen PIN fallback
  useEffect(() => {
    if (!lockoutUntil || lockoutUntil <= Date.now()) {
      setLockoutRemainingSec(0);
      return;
    }
    const tick = () => {
      const remaining = Math.ceil((lockoutUntil - Date.now()) / 1000);
      if (remaining <= 0) {
        setLockoutRemainingSec(0);
        setLockoutUntil(0);
        setLockError('');
      } else {
        setLockoutRemainingSec(remaining);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [lockoutUntil]);

  // 60s countdown for Email OTP resend cooldown
  useEffect(() => {
    if (otpResendSeconds <= 0) return;
    const timer = setTimeout(() => {
      setOtpResendSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [otpResendSeconds]);

  // Initialize App
  const initializeApp = useCallback(async () => {
    try {
      const bioSupported = await LocalAuthentication.hasHardwareAsync();
      const bioEnrolled = await LocalAuthentication.isEnrolledAsync();
      const bioTypes = bioSupported
        ? await LocalAuthentication.supportedAuthenticationTypesAsync().catch(() => [])
        : [];
      const supportsFingerprint = bioTypes.includes(
        LocalAuthentication.AuthenticationType.FINGERPRINT
      );
      setHasFingerprintHardware(bioSupported && supportsFingerprint);
      setBiometricAvailable(bioSupported && bioEnrolled);
      setBiometricLabel(
        supportsFingerprint
          ? 'Fingerprint'
          : bioTypes.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)
          ? 'Face ID'
          : 'Biometrics'
      );

      const savedSettings = await storage.loadSettings();
      setSettings(savedSettings);
      setDark(savedSettings.theme === 'dark');
      setApiBaseUrl(savedSettings.backendUrl);

      const perm = await notificationService.initializeNotifications();
      setNotifPermission(perm);

      const auth = await storage.loadAuth();
      if (auth.user) {
        setAuthUser(auth.user);
        setIsAuthenticated(true);

        const lastActiveAt = await storage.loadLastActiveAt();
        const shouldLock = shouldLockForInactivity({
          lastActiveAt,
          autoLockMinutes: savedSettings.autoLockMinutes,
          now: Date.now(),
          isColdStart: true,
        });
        if (shouldLock) {
          autoPromptedLockRef.current = false;
          setShowLockPinInput(false);
          setIsAppLocked(true);
        } else {
          setIsAppLocked(false);
          await storage.saveLastActiveAt(Date.now());
        }

        // Load isolated user records locally first (instant, 0ms offline availability)
        const [localSubs, localWars, localNotifs, pending] = await Promise.all([
          storage.loadSubscriptions(auth.user.id),
          storage.loadWarranties(auth.user.id),
          notificationService.loadNotifications(auth.user.id),
          syncService.hasPendingTasks(auth.user.id),
        ]);
        setSubscriptions(localSubs);
        setWarranties(localWars);
        setNotifications(localNotifs);
        setHasPendingSync(pending);

        const armed = await notificationService.syncAllScheduledReminders(
          localSubs,
          localWars,
          savedSettings,
          auth.user.id
        );
        setScheduledAlarmsCount(armed);

        // Immediate background cloud sync if internet is available upon opening the app
        syncService.syncAll(auth.user).then(async (res) => {
          if (res.isOnline) {
            setSubscriptions(res.subscriptions);
            setWarranties(res.warranties);
            setHasPendingSync(await syncService.hasPendingTasks(auth.user!.id));
            setCloudSyncStatus('synced');
            setCloudSyncNote('');
            const syncedCount = await notificationService.syncAllScheduledReminders(
              res.subscriptions,
              res.warranties,
              savedSettings,
              auth.user?.id
            );
            setScheduledAlarmsCount(syncedCount);
          } else if (res.errorReason) {
            setCloudSyncStatus('device');
            setCloudSyncNote(res.errorReason);
          }
        }).catch(() => {});
      } else {
        setAuthUser(null);
        setIsAuthenticated(false);
        setIsAppLocked(false);
        setSubscriptions([]);
        setWarranties([]);
        setNotifications([]);
        setScheduledAlarmsCount(await notificationService.getAllScheduledCount());
        const existingLocalUsers = await storage.loadRegisteredUsers();
        if (existingLocalUsers.length > 0) {
          const lastId = await storage.loadLastSignedInUserId();
          const preferredUser =
            (lastId ? existingLocalUsers.find((u) => u.id === lastId) : undefined) ||
            existingLocalUsers[0];
          if (preferredUser?.email) {
            setLoginIdentifier(preferredUser.email);
          }
          setAuthScreen('login');
        }
      }
    } catch (e) {
      console.warn('Initialization notice:', e);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    injectGlobalScrollbarHiding();
    initializeApp();
  }, [initializeApp]);

  // Helper to flush offline queue & sync records cleanly into React state
  const runBackgroundSync = useCallback(
    async (opts?: { forcePull?: boolean; showSyncedToast?: boolean }) => {
      if (!authUser) return;
      try {
        const res = await syncService.syncIfNeeded(authUser, {
          forcePull: opts?.forcePull,
        });
        const pendingNow = await syncService.hasPendingTasks(authUser.id);
        setHasPendingSync(pendingNow);
        if (res.isOnline && res.didSync) {
          setSubscriptions(res.subscriptions);
          setWarranties(res.warranties);
          setCloudSyncStatus('synced');
          setCloudSyncNote('');
          const syncedCount = await notificationService.syncAllScheduledReminders(
            res.subscriptions,
            res.warranties,
            settings,
            authUser.id
          );
          setScheduledAlarmsCount(syncedCount);
          if (opts?.showSyncedToast && res.flushedCount > 0) {
            showToast('Synced to cloud');
          }
        } else if (!res.isOnline && res.errorReason) {
          setCloudSyncStatus('device');
          setCloudSyncNote(res.errorReason);
        }
      } catch {
        // Silent in background
      }
    },
    [authUser, settings]
  );

  // Listen for AppState foregrounding + OS notification arrival / action taps
  useEffect(() => {
    if (Platform.OS === 'web') return;

    const appStateSub = AppState.addEventListener('change', async (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        if (isAuthenticated && !isAppLocked && !suppressAutoLockRef.current) {
          await storage.saveLastActiveAt(Date.now());
        }
        return;
      }

      if (nextState === 'active') {
        refreshAlarmStats().catch(() => {});
        if (isAuthenticated && !isAppLocked) {
          const lastActiveAt = await storage.loadLastActiveAt();
          const shouldLock = shouldLockForInactivity({
            lastActiveAt,
            autoLockMinutes: settings.autoLockMinutes,
            now: Date.now(),
            isColdStart: false,
            suppressAutoLock: suppressAutoLockRef.current,
          });
          if (shouldLock) {
            autoPromptedLockRef.current = false;
            setShowLockPinInput(false);
            setIsAppLocked(true);
          } else {
            await storage.saveLastActiveAt(Date.now());
            runBackgroundSync({ showSyncedToast: true }).catch(() => {});
          }
        }
      }
    });

    const receivedSub = Notifications.addNotificationReceivedListener(async (notification) => {
      const content = notification.request?.content;
      const rawData = (content?.data as Record<string, any>) || {};
      const title = content?.title || rawData.title || 'SWT Reminder';
      const body = content?.body || rawData.body || '';
      const isReminder = Boolean(rawData.isReminder);
      const targetUserId = (typeof rawData.userId === 'string' && rawData.userId) || authUser?.id;

      if (isReminder) {
        if (targetUserId) {
          const updatedNotifs = await notificationService.recordInAppNotificationOnly(
            title,
            body,
            rawData.itemType === 'subscription' ? 'payment' : rawData.itemType === 'warranty' ? 'warranty' : 'general',
            targetUserId,
            {
              itemId: typeof rawData.itemId === 'string' ? rawData.itemId : undefined,
              itemType: rawData.itemType,
              actionable: true,
            }
          );
          if (targetUserId === authUser?.id) {
            setNotifications(updatedNotifs);
          }
        }
        setActiveReminderAlert({
          id: notification.request.identifier,
          title,
          body,
          itemId: typeof rawData.itemId === 'string' ? rawData.itemId : undefined,
          itemType: rawData.itemType,
          milestoneKey: typeof rawData.milestoneKey === 'string' ? rawData.milestoneKey : undefined,
          userId: targetUserId,
        });
        refreshAlarmStats().catch(() => {});
      }
    });

    const processResponse = async (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const result = await notificationService.handleNotificationResponse(response);
      if (!result.handled) return;

      if (result.feedbackMessage) {
        showToast(result.feedbackMessage);
      }
      if (result.openAlertModal && result.payload) {
        setActiveReminderAlert(result.payload);
      }
      if (authUser?.id) {
        const latestNotifs = await notificationService.loadNotifications(authUser.id);
        setNotifications(latestNotifs);
      }
      refreshAlarmStats().catch(() => {});
    };

    const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
      processResponse(response).catch(() => {});
    });

    // Check if the app was cold-launched by tapping a notification banner
    Notifications.getLastNotificationResponseAsync()
      .then((lastResponse) => {
        if (lastResponse) {
          processResponse(lastResponse).catch(() => {});
        }
      })
      .catch(() => {});

    return () => {
      appStateSub.remove();
      receivedSub.remove();
      responseSub.remove();
    };
  }, [authUser?.id, isAppLocked, isAuthenticated, refreshAlarmStats, runBackgroundSync, settings.autoLockMinutes]);

  // Automatic sync as soon as connectivity returns
  useEffect(() => {
    if (Platform.OS === 'web' || !isAuthenticated || !authUser) return;

    let active = true;
    Network.getNetworkStateAsync()
      .then((state) => {
        if (!active) return;
        wasOnlineRef.current = Boolean(state.isConnected) && state.isInternetReachable !== false;
      })
      .catch(() => {});

    const netSub = Network.addNetworkStateListener((state) => {
      const online = Boolean(state.isConnected) && state.isInternetReachable !== false;
      const wasOnline = wasOnlineRef.current;
      wasOnlineRef.current = online;
      if (online && (wasOnline === false || hasPendingSync)) {
        runBackgroundSync({ showSyncedToast: true }).catch(() => {});
      }
    });

    return () => {
      active = false;
      netSub.remove();
    };
  }, [authUser, hasPendingSync, isAuthenticated, runBackgroundSync]);

  // Bounded backoff retry strictly while offline changes remain queued (0 requests when idle)
  useEffect(() => {
    if (!isAuthenticated || !authUser || !hasPendingSync) return;

    let cancelled = false;
    let delayMs = 15_000;
    let retries = 0;
    const MAX_BACKOFF_RETRIES = 4;
    const NON_TRANSIENT_ERRORS = new Set([
      'ACCOUNT_EXISTS_RESET_NEEDED',
      'CLOUD_NOT_CONFIGURED',
      'VALIDATION_ERROR',
      'UNAUTHORIZED',
    ]);
    let timer: ReturnType<typeof setTimeout>;

    const attemptFlush = async () => {
      if (cancelled) return;
      retries++;
      try {
        const res = await syncService.flushAndGetLatest(authUser);
        if (cancelled) return;
        if (res.isOnline) {
          setSubscriptions(res.subscriptions);
          setWarranties(res.warranties);
          setHasPendingSync(res.remainingCount > 0);
          setCloudSyncStatus(res.remainingCount === 0 ? 'synced' : 'device');
          setCloudSyncNote('');
          if (res.processedCount > 0 && res.remainingCount === 0) {
            showToast('Synced to cloud');
          }
          if (res.remainingCount === 0) return;
        } else {
          if (res.errorReason) {
            setCloudSyncStatus('device');
            setCloudSyncNote(res.errorReason);
          }
          if (res.errorCode && NON_TRANSIENT_ERRORS.has(res.errorCode)) {
            return;
          }
        }
      } catch {
        // retry on transient failure within retry budget
      }
      if (!cancelled && retries < MAX_BACKOFF_RETRIES) {
        delayMs = Math.min(120_000, delayMs * 2);
        timer = setTimeout(attemptFlush, delayMs);
      }
    };

    timer = setTimeout(attemptFlush, delayMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [authUser, hasPendingSync, isAuthenticated]);

  // Automatically trigger Fingerprint dialog once when the lock screen opens
  useEffect(() => {
    if (
      Platform.OS !== 'web' &&
      isAuthenticated &&
      isAppLocked &&
      biometricAvailable &&
      settings.biometricsEnabled !== false &&
      !autoPromptedLockRef.current
    ) {
      autoPromptedLockRef.current = true;
      const timer = setTimeout(() => {
        handleUnlockWithBiometrics().catch(() => {});
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [
    isAuthenticated,
    isAppLocked,
    biometricAvailable,
    settings.biometricsEnabled,
    handleUnlockWithBiometrics,
  ]);

  // Query live OS scheduled reminders whenever opening an item detail sheet
  useEffect(() => {
    if (activeModal === 'warDetail' && selectedWarranty) {
      notificationService
        .getScheduledRemindersForItem('warranty', selectedWarranty.id)
        .then(setItemScheduledDates)
        .catch(() => setItemScheduledDates([]));
    } else if (activeModal === 'subDetail' && selectedSub) {
      notificationService
        .getScheduledRemindersForItem('subscription', selectedSub.id)
        .then(setItemScheduledDates)
        .catch(() => setItemScheduledDates([]));
    } else {
      setItemScheduledDates([]);
    }
  }, [activeModal, selectedWarranty, selectedSub, scheduledAlarmsCount]);

  // Unread notifications count
  const unreadCount = useMemo(() => {
    return notifications.filter((n) => !n.isRead).length;
  }, [notifications]);

  // Currency conversion & masking helper
  const formatDisplayCurrency = (amount?: number, fromCurrency?: string) => {
    if (amount === undefined || amount === null) return '';
    if (masked) return '••••';
    const targetCurrency = settings.currency;
    const sourceCurrency = fromCurrency || targetCurrency;
    const converted = convertCurrency(amount, sourceCurrency, targetCurrency);
    return formatCurrency(converted, targetCurrency);
  };

  const displayAmount = (val: string | number, itemCurrency?: string) => {
    if (masked) return '••••';
    if (typeof val === 'number') {
      return formatDisplayCurrency(val, itemCurrency);
    }
    return val;
  };

  // Monthly subscription spending calculation (normalized across all cycles)
  const monthlyTotal = useMemo(() => {
    let total = 0;
    subscriptions.forEach((sub) => {
      if (!sub.isActive) return;
      const convertedAmt = convertCurrency(
        sub.amount || 0,
        sub.currency || settings.currency,
        settings.currency
      );
      total += toMonthlyCost(convertedAmt, sub.billingCycle);
    });
    return total;
  }, [subscriptions, settings.currency]);

  // Exact yearly subscription commitment
  const annualTotal = useMemo(() => {
    let total = 0;
    subscriptions.forEach((sub) => {
      if (!sub.isActive) return;
      const convertedAmt = convertCurrency(
        sub.amount || 0,
        sub.currency || settings.currency,
        settings.currency
      );
      total += toYearlyCost(convertedAmt, sub.billingCycle);
    });
    return total;
  }, [subscriptions, settings.currency]);

  // Real accumulated hardware / warranty assets value
  const totalHardwareValue = useMemo(() => {
    let sum = 0;
    warranties.forEach((w) => {
      if (w.price && w.price > 0) {
        sum += convertCurrency(w.price, (w as any).currency || settings.currency, settings.currency);
      }
    });
    return sum;
  }, [warranties, settings.currency]);

  // Active Warranties count
  const activeWarrantiesCount = useMemo(() => {
    return warranties.filter((w) => calculateDaysUntil(w.expiryDate) >= 0).length;
  }, [warranties]);

  // Real Category Breakdown for Analytics (normalized to monthly spend)
  const categoryStats = useMemo(() => {
    const map: Record<string, number> = {};
    let totalSpend = 0;

    subscriptions.forEach((s) => {
      if (!s.isActive) return;
      const cat = s.category || 'Other';
      const converted = convertCurrency(
        s.amount || 0,
        s.currency || settings.currency,
        settings.currency
      );
      const monthlyNormalized = toMonthlyCost(converted, s.billingCycle);
      map[cat] = (map[cat] || 0) + monthlyNormalized;
      totalSpend += monthlyNormalized;
    });

    if (totalSpend === 0) {
      return [];
    }

    return Object.keys(map)
      .map((cat) => ({
        name: cat,
        amount: map[cat],
        pct: Math.round((map[cat] / totalSpend) * 100),
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [subscriptions, settings.currency]);

  // Real Upcoming Items (overdue -7d through +30d, sorted soonest first)
  const upcomingNext30Days = useMemo(() => {
    return getUpcomingItemsNext30Days(subscriptions, warranties);
  }, [subscriptions, warranties]);

  // Real total scheduled to bill in the next 30 days
  const next30DaysDueTotal = useMemo(() => {
    return computeNext30DaysDueTotal(subscriptions, (amt, fromCurr) =>
      convertCurrency(amt, fromCurr || settings.currency, settings.currency)
    );
  }, [subscriptions, settings.currency]);

  // Urgency-sorted lists for Home Dashboard
  const urgentSubscriptions = useMemo(() => {
    return sortSubscriptionsByUrgency(subscriptions);
  }, [subscriptions]);

  const urgentWarranties = useMemo(() => {
    return sortWarrantiesByUrgency(warranties);
  }, [warranties]);

  // ==========================================
  // AUTHENTICATION LOGIC
  // ==========================================

  // Sign In with PIN (supports both on-device cache AND fresh-install cloud recovery)
  const handlePinSignIn = async () => {
    setLoginError('');
    if (!loginPin || loginPin.length !== 6) {
      setLoginError('Please enter your 6-digit PIN.');
      return;
    }

    setIsLoggingIn(true);
    try {
      const users = await storage.loadRegisteredUsers();
      let matchedUser: AuthUser | undefined;
      const enteredPin = loginPin;

      if (loginIdentifier.trim()) {
        const idLower = loginIdentifier.trim().toLowerCase();
        for (const u of users) {
          const matchesIdentity =
            u.email.toLowerCase() === idLower ||
            (u.username && u.username.toLowerCase() === idLower);
          if (matchesIdentity && (await storage.verifyUserPinSecure(u, enteredPin))) {
            matchedUser = u;
            break;
          }
        }
      } else {
        for (const u of users) {
          if (await storage.verifyUserPinSecure(u, enteredPin)) {
            matchedUser = u;
            break;
          }
        }
      }

      if (matchedUser) {
        api.setAuthToken(null);
        api.setRefreshToken(null);
        setCloudSyncStatus('syncing');
        setCloudSyncNote('');
        setAuthUser(matchedUser);
        setIsAuthenticated(true);
        setIsAppLocked(false);
        await storage.saveLastSignedInUserId(matchedUser.id);
        await storage.saveAuth(matchedUser, null);
        await storage.saveLastActiveAt(Date.now());

        const userSubs = await storage.loadSubscriptions(matchedUser.id);
        const userWars = await storage.loadWarranties(matchedUser.id);
        const userNotifs = await notificationService.loadNotifications(matchedUser.id, {
          skipWelcome: userSubs.length > 0 || userWars.length > 0,
        });
        setSubscriptions(userSubs);
        setWarranties(userWars);
        setNotifications(userNotifs);

        setLoginPin('');
        setLoginIdentifier('');
        showToast(`Welcome back, ${matchedUser.firstName}!`);

        const perm = await notificationService.initializeNotifications();
        setNotifPermission(perm);
        const armed = await notificationService.syncAllScheduledReminders(
          userSubs,
          userWars,
          settings,
          matchedUser.id
        );
        setScheduledAlarmsCount(armed);

        syncService.migrateLegacySyncSecretIfNeeded(matchedUser, enteredPin).catch(() => {});

        syncService.syncAll(matchedUser, enteredPin).then(async (res) => {
          if (res.isOnline) {
            setSubscriptions(res.subscriptions);
            setWarranties(res.warranties);
            setCloudSyncStatus('synced');
            setCloudSyncNote('');
            const syncedCount = await notificationService.syncAllScheduledReminders(
              res.subscriptions,
              res.warranties,
              settings,
              matchedUser!.id
            );
            setScheduledAlarmsCount(syncedCount);
          } else if (res.errorReason) {
            setCloudSyncStatus('device');
            setCloudSyncNote(res.errorReason);
          }
        }).catch(() => {});
        return;
      }

      // No local match (e.g. fresh reinstall or new phone): authenticate directly with cloud API
      const trimmedEmail = loginIdentifier.trim().toLowerCase();
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
        setLoginError('Enter your account email and 6-digit PIN to sign in.');
        return;
      }

      const cloudPass = getBackendSecret(trimmedEmail, enteredPin);
      const loginRes = await api.login(trimmedEmail, cloudPass);

      const recoveredUser = await storage.upsertRecoveredUser({
        id: loginRes.user.id,
        email: trimmedEmail,
        pin: enteredPin,
        currency: loginRes.user.currency || 'USD',
        syncSecret: cloudPass,
        firstName: loginRes.user.firstName,
        lastName: loginRes.user.lastName,
        username: loginRes.user.username,
      });
      await storage.saveAuth(recoveredUser, loginRes.tokens);
      await storage.saveLastActiveAt(Date.now());

      setAuthUser(recoveredUser);
      setIsAuthenticated(true);
      setIsAppLocked(false);
      setCloudSyncStatus('syncing');
      setCloudSyncNote('');

      const syncRes = await syncService.syncAll(recoveredUser, enteredPin);
      const hasItems = syncRes.subscriptions.length > 0 || syncRes.warranties.length > 0;
      const recoveredNotifs = await notificationService.loadNotifications(recoveredUser.id, {
        skipWelcome: hasItems,
      });
      setSubscriptions(syncRes.subscriptions);
      setWarranties(syncRes.warranties);
      setNotifications(recoveredNotifs);
      setHasPendingSync(await syncService.hasPendingTasks(recoveredUser.id));

      const perm = await notificationService.initializeNotifications();
      setNotifPermission(perm);
      const armed = await notificationService.syncAllScheduledReminders(
        syncRes.subscriptions,
        syncRes.warranties,
        settings,
        recoveredUser.id
      );
      setScheduledAlarmsCount(armed);

      if (syncRes.isOnline) {
        setCloudSyncStatus('synced');
        setCloudSyncNote('');
      } else {
        setCloudSyncStatus('device');
        setCloudSyncNote(syncRes.errorReason || '');
      }

      setLoginPin('');
      setLoginIdentifier('');
      showToast(`Welcome back, ${recoveredUser.firstName}!`);
    } catch (err: any) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setLoginError(
            "Incorrect email or PIN. If this account was created before this update, tap 'Reset via Email' below to reconnect."
          );
        } else if (err.status === 429) {
          setLoginError(err.message || 'Too many failed attempts. Wait a few minutes or reset via email.');
        } else if (err.code === 'CLOUD_NOT_CONFIGURED') {
          setLoginError('Cloud server URL is not set in this build.');
        } else {
          setLoginError(err.message || 'Sign in failed. Please check your details.');
        }
      } else {
        setLoginError('Could not reach the server. Check your internet connection to restore your account.');
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  // Sign In with Biometrics (Fingerprint prioritized)
  const handleBiometricAuth = async () => {
    setIsBiometricLoading(true);
    try {
      const result = await authenticateWithFingerprint('Unlock SWT with Fingerprint');

      if (result.success) {
        const users = await storage.loadRegisteredUsers();
        if (users.length > 0) {
          let user: AuthUser | undefined;
          const typedId = loginIdentifier.trim().toLowerCase();
          if (typedId) {
            user = users.find(
              (u) =>
                u.email.toLowerCase() === typedId ||
                (u.username && u.username.toLowerCase() === typedId)
            );
            if (!user) {
              setLoginError('No local account matches that email or username.');
              return;
            }
          } else {
            const lastUserId = await storage.loadLastSignedInUserId();
            user = (lastUserId ? users.find((u) => u.id === lastUserId) : undefined) || users[0];
          }
          api.setAuthToken(null);
          api.setRefreshToken(null);
          setCloudSyncStatus('syncing');
          setCloudSyncNote('');
          setAuthUser(user);
          setIsAuthenticated(true);
          setIsAppLocked(false);
          await storage.saveLastSignedInUserId(user.id);
          await storage.saveAuth(user, null);
          await storage.saveLastActiveAt(Date.now());

          // Load isolated user records
          const userSubs = await storage.loadSubscriptions(user.id);
          const userWars = await storage.loadWarranties(user.id);
          const userNotifs = await notificationService.loadNotifications(user.id);
          setSubscriptions(userSubs);
          setWarranties(userWars);
          setNotifications(userNotifs);

          showToast(`Unlocked for ${user.firstName}`);

          const perm = await notificationService.initializeNotifications();
          setNotifPermission(perm);
          const armed = await notificationService.syncAllScheduledReminders(
            userSubs,
            userWars,
            settings,
            user.id
          );
          setScheduledAlarmsCount(armed);

          // Seamless background sync with PostgreSQL if internet is available
          syncService.syncAll(user).then(async (res) => {
            if (res.isOnline) {
              setSubscriptions(res.subscriptions);
              setWarranties(res.warranties);
              setCloudSyncStatus('synced');
              setCloudSyncNote('');
              const syncedCount = await notificationService.syncAllScheduledReminders(
                res.subscriptions,
                res.warranties,
                settings,
                user.id
              );
              setScheduledAlarmsCount(syncedCount);
            } else if (res.errorReason) {
              setCloudSyncStatus('device');
              setCloudSyncNote(res.errorReason);
            }
          }).catch(() => {});
        } else {
          setLoginError('No user account found. Please sign up first.');
        }
      }
    } catch (err: any) {
      showDialog({
        title: 'Verification Notice',
        message: 'Fingerprint verification was not completed.',
        tone: 'info',
        icon: 'lock',
        actions: [{ label: 'OK', variant: 'primary' }],
      });
    } finally {
      setIsBiometricLoading(false);
    }
  };

  // Registration (verifies email uniqueness with cloud API BEFORE creating local session)
  const handleRegister = async () => {
    setRegError('');
    setRegDuplicateEmail('');
    const trimmedEmail = regEmail.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
      setRegError('Please enter a valid email address.');
      return;
    }
    if (!regFullName.trim()) {
      setRegError('Please enter your full name.');
      return;
    }
    const cleanUsername = regUsername.trim().toLowerCase();
    if (!cleanUsername) {
      setRegError('Please choose a username.');
      return;
    }
    if (!regPin || regPin.length !== 6 || !/^\d+$/.test(regPin)) {
      setRegError('PIN must be exactly 6 digits.');
      return;
    }
    if (regPin !== regConfirmPin) {
      setRegError('The confirmation PIN does not match.');
      return;
    }

    setIsRegistering(true);
    try {
      const existingUsers = await storage.loadRegisteredUsers();
      const duplicateLocalEmail = existingUsers.find(
        (u) => u.email.toLowerCase() === trimmedEmail
      );
      if (duplicateLocalEmail) {
        setRegError('An account with this email already exists on this phone. Log in instead.');
        setRegDuplicateEmail(trimmedEmail);
        return;
      }
      const duplicateLocalUsername = existingUsers.find(
        (u) => u.username && u.username.toLowerCase() === cleanUsername
      );
      if (duplicateLocalUsername) {
        setRegError('That username is already taken on this phone.');
        return;
      }

      const nameParts = regFullName.trim().split(/\s+/);
      const firstName = nameParts[0] || 'User';
      const lastName = nameParts.slice(1).join(' ') || '';
      const targetCurrency = settings.currency || 'USD';
      const cloudPassword = getBackendSecret(trimmedEmail, regPin);

      // Register in cloud first so duplicate emails are strictly rejected before any local account creation
      const cloudUser = await api.register(trimmedEmail, cloudPassword, targetCurrency, {
        first_name: firstName,
        last_name: lastName,
        username: cleanUsername,
      });
      const loginRes = await api.login(trimmedEmail, cloudPassword);

      setSubscriptions([]);
      setWarranties([]);
      setNotifications([]);
      setCloudSyncStatus('synced');
      setCloudSyncNote('');

      const created = await storage.registerUser(
        {
          email: trimmedEmail,
          firstName,
          lastName,
          username: cleanUsername,
          pin: regPin,
          currency: cloudUser.currency || targetCurrency,
        },
        {
          id: cloudUser.id || loginRes.user?.id,
          syncSecret: cloudPassword,
        }
      );

      await storage.saveAuth(created, loginRes.tokens);
      setAuthUser(created);
      setIsAuthenticated(true);
      setIsAppLocked(false);
      await storage.saveLastActiveAt(Date.now());

      const [userSubs, userWars, userNotifs] = await Promise.all([
        storage.loadSubscriptions(created.id),
        storage.loadWarranties(created.id),
        notificationService.loadNotifications(created.id),
      ]);
      setSubscriptions(userSubs);
      setWarranties(userWars);
      setNotifications(userNotifs);
      setHasPendingSync(false);

      setRegEmail('');
      setRegFullName('');
      setRegUsername('');
      setRegPin('');
      setRegConfirmPin('');
      setRegDuplicateEmail('');

      showToast(`Account created! Welcome, ${firstName}.`);

      const perm = await notificationService.initializeNotifications();
      setNotifPermission(perm);
      setScheduledAlarmsCount(0);
    } catch (e: any) {
      if (e instanceof ApiError) {
        if (e.status === 409 || e.code === 'USER_EXISTS') {
          setRegError('An account with this email already exists. Log in instead to restore your items.');
          setRegDuplicateEmail(trimmedEmail);
        } else if (e.code === 'CLOUD_NOT_CONFIGURED') {
          setRegError('Cloud server URL is not set in this build.');
        } else {
          setRegError(e.message || 'Registration could not be completed.');
        }
      } else {
        setRegError('Internet connection is required to verify your email and create your account.');
      }
    } finally {
      setIsRegistering(false);
    }
  };

  const triggerSyncFlush = useCallback(async (user: AuthUser) => {
    setHasPendingSync(true);
    setCloudSyncStatus('syncing');
    try {
      const res = await syncService.flushAndGetLatest(user);
      setHasPendingSync(res.remainingCount > 0);
      if (res.isOnline) {
        setSubscriptions(res.subscriptions);
        setWarranties(res.warranties);
        setCloudSyncStatus(res.remainingCount === 0 ? 'synced' : 'device');
        setCloudSyncNote('');
      } else if (res.errorReason) {
        setCloudSyncStatus('device');
        setCloudSyncNote(res.errorReason);
      }
    } catch {
      setCloudSyncStatus('device');
    }
  }, []);

  const handleSignOut = async () => {
    const signedOutEmail = authUser?.email || '';
    const currentAuth = await storage.loadAuth();
    if (currentAuth.tokens?.refresh_token) {
      await api.logout(currentAuth.tokens.refresh_token).catch(() => {});
    }
    await notificationService.cancelAllUserReminders();
    await storage.signOut();
    api.setAuthToken(null);
    api.setRefreshToken(null);
    setCloudSyncStatus('idle');
    setCloudSyncNote('');
    setIsAuthenticated(false);
    setIsAppLocked(false);
    setShowLockPinInput(false);
    setHasPendingSync(false);
    setLockPin('');
    setLockError('');
    setLockFailedAttempts(0);
    setLockoutUntil(0);
    setAuthUser(null);
    setSubscriptions([]);
    setWarranties([]);
    setNotifications([]);
    setScheduledAlarmsCount(0);
    setLoginIdentifier(signedOutEmail);
    setAuthScreen('login');
    setActiveModal(null);
    showToast('Signed out');
  };

  // Permanent GDPR/CCPAAccount Deletion (erases cloud account, S3 receipts, tokens, and local vault)
  const handleDeleteAccount = async () => {
    setDeleteAccountError('');
    if (!authUser) return;
    if (!deletePin || deletePin.length !== 6 || !/^\d{6}$/.test(deletePin)) {
      setDeleteAccountError('Enter your 6-digit PIN to authorize deletion.');
      return;
    }
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      setDeleteAccountError('Type DELETE to confirm permanent account deletion.');
      return;
    }

    setIsDeletingAccount(true);
    try {
      const pinValid = await storage.verifyUserPinSecure(authUser, deletePin);
      if (!pinValid) {
        setDeleteAccountError('Incorrect 6-digit PIN.');
        return;
      }

      const hasSession = await syncService.ensureBackendSession(authUser, deletePin);
      if (!hasSession) {
        setDeleteAccountError(
          'Internet connection is required to permanently delete your cloud account and data.'
        );
        return;
      }

      const canonicalSecret = getBackendSecret(authUser.email, deletePin);
      const storedSecret = (await storage.getUserSyncSecret(authUser.id)) || canonicalSecret;

      let receipt;
      try {
        receipt = await api.deleteAccount(storedSecret, 'DELETE');
      } catch (err: any) {
        if (err instanceof ApiError && err.status === 401 && storedSecret !== canonicalSecret) {
          receipt = await api.deleteAccount(canonicalSecret, 'DELETE');
        } else {
          throw err;
        }
      }

      if (!receipt?.deleted) {
        setDeleteAccountError('Could not confirm account deletion. Please try again.');
        return;
      }

      for (const war of warranties) {
        if (war.receiptUrl) {
          await scannerService.deletePersistedReceipt(war.receiptUrl).catch(() => {});
        }
      }
      await notificationService.cancelAllUserReminders();
      await notificationService.clearUserNotifications(authUser.id);
      await storage.deleteLocalUser(authUser.id);

      api.setAuthToken(null);
      api.setRefreshToken(null);
      setDeleteAccountModalVisible(false);
      setDeletePin('');
      setDeleteConfirmText('');
      setDeleteAccountError('');
      setActiveModal(null);
      setIsAuthenticated(false);
      setIsAppLocked(false);
      setShowLockPinInput(false);
      setHasPendingSync(false);
      setCloudSyncStatus('idle');
      setCloudSyncNote('');
      setAuthUser(null);
      setSubscriptions([]);
      setWarranties([]);
      setNotifications([]);
      setScheduledAlarmsCount(0);

      const remainingUsers = await storage.loadRegisteredUsers();
      setLoginIdentifier(remainingUsers[0]?.email || '');
      setAuthScreen(remainingUsers.length > 0 ? 'login' : 'landing');
      showToast('Account and all data permanently deleted');
    } catch (err: any) {
      if (err instanceof ApiError) {
        setDeleteAccountError(err.message || 'Could not delete account right now.');
      } else {
        setDeleteAccountError(
          'Internet connection is required to permanently delete your cloud account and data.'
        );
      }
    } finally {
      setIsDeletingAccount(false);
    }
  };

  // Pull-to-refresh handler for authenticated screen
  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (authUser) {
        const res = await syncService.syncAll(authUser);
        setSubscriptions(res.subscriptions);
        setWarranties(res.warranties);
        setHasPendingSync(await syncService.hasPendingTasks(authUser.id));
        const localNotifs = await notificationService.loadNotifications(authUser.id);
        setNotifications(localNotifs);
        const armed = await notificationService.syncAllScheduledReminders(
          res.subscriptions,
          res.warranties,
          settings,
          authUser.id
        );
        setScheduledAlarmsCount(armed);
        showToast(res.isOnline ? 'Synced to cloud' : 'Up to date');
      } else {
        showToast('Up to date');
      }
    } catch {
      showToast('Could not refresh');
    } finally {
      setIsRefreshing(false);
    }
  };

  // ==========================================
  // PLUS (+) FLOW & SCANNER LOGIC
  // ==========================================

  const handleOpenAddModal = (presetMethod?: 'scan' | 'manual') => {
    setEditingItemId(null);
    setAddFlowStep('category');
    setAddType('subscription');
    setAddMethod(presetMethod || 'scan');
    setScannedData(null);
    setFormName('');
    setFormAmount('');
    setFormBrand('');
    setFormSerial('');
    setFormCategory('Work');
    setFormCycle('monthly');
    setFormDate(formatLocalIsoDate(new Date()));
    const expD = new Date();
    expD.setFullYear(expD.getFullYear() + 1);
    setFormExpiryDate(formatLocalIsoDate(expD));
    setFormReminderTime(settings.reminderTime || '09:00');
    setFormReminderDays(3);
    setActiveModal('add');
  };

  const handleOpenEditSubscription = (sub: Subscription) => {
    setEditingItemId(sub.id);
    setAddType('subscription');
    setAddMethod('manual');
    setAddFlowStep('review');
    setScannedData(null);
    setFormName(sub.name);
    setFormAmount(String(sub.amount || ''));
    setFormCategory(sub.category || 'Work');
    setFormCycle(sub.billingCycle || 'monthly');
    setFormDate(sub.nextBillingDate || formatLocalIsoDate(new Date()));
    setFormReminderDays(typeof sub.reminderDaysBefore === 'number' ? sub.reminderDaysBefore : 3);
    setFormReminderTime(sub.reminderTime || settings.reminderTime || '09:00');
    setActiveModal('add');
  };

  const handleOpenEditWarranty = (war: Warranty) => {
    setEditingItemId(war.id);
    setAddType('warranty');
    setAddMethod('manual');
    setAddFlowStep('review');
    setScannedData(
      war.receiptUrl
        ? {
            imageUri: war.receiptUrl,
            fileType: war.receiptUrl.toLowerCase().endsWith('.pdf') ? 'pdf' : 'image',
            confidence: 1,
            ocrSucceeded: true,
            itemType: 'warranty',
            category: 'Other',
            billingCycle: 'yearly',
            nextBillingDate: war.expiryDate,
            brand: war.brand || '',
            expiryDate: war.expiryDate,
          }
        : null
    );
    setFormName(war.itemName);
    setFormBrand(war.brand || '');
    setFormAmount(war.price ? String(war.price) : '');
    setFormSerial(war.serialNumber || '');
    setFormDate(war.purchaseDate || formatLocalIsoDate(new Date()));
    setFormExpiryDate(war.expiryDate || formatLocalIsoDate(new Date()));
    setFormReminderTime(war.reminderTime || settings.reminderTime || '09:00');
    setActiveModal('add');
  };

  const handleMarkSubscriptionPaid = async (sub: Subscription) => {
    const todayIso = formatLocalIsoDate(new Date());
    const referenceDate =
      calculateDaysUntil(sub.nextBillingDate) <= 0
        ? new Date()
        : parseLocalDate(sub.nextBillingDate, 0, 0) || new Date();
    const nextDate = advanceBillingDate(sub.nextBillingDate, sub.billingCycle, referenceDate);
    const updatedSub: Subscription = {
      ...sub,
      nextBillingDate: nextDate === todayIso && sub.billingCycle !== 'weekly' ? advanceBillingDate(nextDate, sub.billingCycle, parseLocalDate(nextDate, 0, 0) || new Date()) : nextDate,
      updatedAt: new Date().toISOString(),
    };
    const updated = subscriptions.map((s) => (s.id === sub.id ? updatedSub : s));
    setSubscriptions(updated);
    setSelectedSub(updatedSub);
    await storage.saveSubscriptions(updated, authUser?.id);

    if (authUser) {
      await syncService.enqueue(authUser.id, {
        entityType: 'subscription',
        action: 'update',
        item: updatedSub,
      });
      triggerSyncFlush(authUser).catch(() => {});
    }

    if (updatedSub.isActive && settings.remindersEnabled !== false && notifPermission.granted) {
      await notificationService.scheduleSubscriptionReminders(
        updatedSub,
        updatedSub.reminderTime || settings.reminderTime || '09:00',
        authUser?.id,
        { forceResetDismissed: true }
      );
    }
    await refreshAlarmStats();
    showToast(`Marked paid · Next ${formatHumanDate(updatedSub.nextBillingDate)}`);
  };

  const handleShareWarrantyClaim = async (war: Warranty) => {
    const days = calculateDaysUntil(war.expiryDate);
    const hasRemoteReceipt = Boolean(
      war.receiptUrl && (war.receiptUrl.startsWith('http://') || war.receiptUrl.startsWith('https://'))
    );
    const summaryText = [
      `Warranty Summary — ${war.itemName}`,
      war.brand ? `Brand: ${war.brand}` : null,
      war.serialNumber ? `Serial: ${war.serialNumber}` : null,
      `Purchased: ${formatHumanDate(war.purchaseDate)}`,
      `Ends: ${formatHumanDate(war.expiryDate)} (${days >= 0 ? `${days}d left` : 'Expired'})`,
      war.price ? `Price: ${formatDisplayCurrency(war.price, (war as any).currency)}` : null,
      hasRemoteReceipt ? `Receipt: ${war.receiptUrl}` : null,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      if (war.receiptUrl && !hasRemoteReceipt && Platform.OS !== 'web') {
        const info = await FileSystem.getInfoAsync(war.receiptUrl).catch(() => ({ exists: false }));
        if (info.exists && (await Sharing.isAvailableAsync())) {
          await Sharing.shareAsync(war.receiptUrl, {
            dialogTitle: `Receipt — ${war.itemName}`,
          });
          return;
        }
      }
      await Share.share({
        title: `Warranty — ${war.itemName}`,
        message: summaryText,
      });
    } catch {
      showToast('Could not share right now');
    }
  };

  const handleExportBackup = async () => {
    try {
      const payload = {
        app: 'SWT',
        exportedAt: new Date().toISOString(),
        account: authUser ? { email: authUser.email, username: authUser.username, currency: settings.currency } : null,
        subscriptions,
        warranties,
      };
      const jsonText = JSON.stringify(payload, null, 2);
      if (Platform.OS !== 'web' && FileSystem.documentDirectory) {
        const filename = `swt_backup_${formatLocalIsoDate(new Date())}.json`;
        const fileUri = `${FileSystem.documentDirectory}${filename}`;
        await FileSystem.writeAsStringAsync(fileUri, jsonText);
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(fileUri, {
            mimeType: 'application/json',
            dialogTitle: 'Export SWT Backup',
          });
          return;
        }
      }
      await Share.share({
        title: 'SWT Backup JSON',
        message: jsonText,
      });
    } catch {
      showToast('Could not export backup');
    }
  };

  const handleStartPinReset = async () => {
    setResetPinError('');
    setResetOtp('');
    setResetNewPin('');
    setResetConfirmPin('');
    setResetStep('email');

    const users = await storage.loadRegisteredUsers();
    const idTrim = loginIdentifier.trim();
    const idLower = idTrim.toLowerCase();
    const localMatch =
      (idLower
        ? users.find(
            (u) =>
              u.email.toLowerCase() === idLower ||
              (u.username && u.username.toLowerCase() === idLower)
          )
        : undefined) || users[0];

    setResetPinUser(localMatch || null);
    setResetEmail(idTrim.includes('@') ? idLower : localMatch?.email || '');
    setResetPinModalVisible(true);
  };

  const handleSendResetOtp = async () => {
    setResetPinError('');
    const cleanEmail = resetEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setResetPinError('Enter the email address for your account.');
      return;
    }

    setIsSendingOtp(true);
    try {
      await api.forgotPassword(cleanEmail);
      setOtpResendSeconds(60);
      setResetStep('verify');
      showToast('Check your email for a 6-digit code');
    } catch (err: any) {
      if (err instanceof ApiError) {
        if (err.code === 'CLOUD_NOT_CONFIGURED' || err.code === 'EMAIL_NOT_CONFIGURED') {
          setResetPinError(
            'Email reset is not active on the server yet. Add BREVO_API_KEY and MAIL_FROM_EMAIL on Render.'
          );
        } else {
          setResetPinError(err.message);
        }
      } else {
        setResetPinError('Could not reach the server. Check your internet connection.');
      }
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleSwitchToFingerprintReset = async () => {
    setResetPinError('');
    if (!biometricAvailable) {
      setResetPinError('No fingerprint is enrolled on this phone.');
      return;
    }
    const users = await storage.loadRegisteredUsers();
    if (users.length === 0) {
      setResetPinError('No local account found on this phone. Use Email code instead.');
      return;
    }
    const cleanEmail = resetEmail.trim().toLowerCase();
    const targetUser =
      (cleanEmail ? users.find((u) => u.email.toLowerCase() === cleanEmail) : undefined) ||
      resetPinUser ||
      users[0];

    const authRes = await authenticateWithFingerprint('Verify fingerprint to reset your SWT PIN');
    if (authRes.success) {
      setResetPinUser(targetUser);
      setResetNewPin('');
      setResetConfirmPin('');
      setResetStep('fingerprint');
    } else if (authRes.error !== 'user_cancel' && authRes.error !== 'app_cancel') {
      setResetPinError('Fingerprint verification was not completed.');
    }
  };

  const handleConfirmOtpPinReset = async () => {
    setResetPinError('');
    const cleanEmail = resetEmail.trim().toLowerCase();
    const cleanOtp = resetOtp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setResetPinError('Enter the 6-digit code from your email.');
      return;
    }
    if (!resetNewPin || resetNewPin.length !== 6 || !/^\d{6}$/.test(resetNewPin)) {
      setResetPinError('New PIN must be exactly 6 digits.');
      return;
    }
    if (resetNewPin !== resetConfirmPin) {
      setResetPinError('PIN confirmation does not match.');
      return;
    }

    setIsResettingPin(true);
    try {
      const canonicalSecret = getBackendSecret(cleanEmail, resetNewPin);
      const res = await api.resetPasswordWithOtp(cleanEmail, cleanOtp, canonicalSecret);

      const recoveredUser = await storage.upsertRecoveredUser({
        id: res.user?.id,
        email: cleanEmail,
        pin: resetNewPin,
        currency: res.user?.currency || 'USD',
        syncSecret: canonicalSecret,
        firstName: res.user?.firstName,
        lastName: res.user?.lastName,
        username: res.user?.username,
      });
      await storage.saveAuth(recoveredUser, res.tokens);

      setAuthUser(recoveredUser);
      setIsAuthenticated(true);
      setIsAppLocked(false);
      await storage.saveLastActiveAt(Date.now());

      const [localSubs, localWars, localNotifs] = await Promise.all([
        storage.loadSubscriptions(recoveredUser.id),
        storage.loadWarranties(recoveredUser.id),
        notificationService.loadNotifications(recoveredUser.id, { skipWelcome: true }),
      ]);
      setSubscriptions(localSubs);
      setWarranties(localWars);
      setNotifications(localNotifs);

      setResetPinModalVisible(false);
      setResetOtp('');
      setResetNewPin('');
      setResetConfirmPin('');
      setLoginPin('');
      setCloudSyncStatus('syncing');
      setCloudSyncNote('');

      showToast('PIN reset! Restoring your items...');

      const perm = await notificationService.initializeNotifications();
      setNotifPermission(perm);

      syncService
        .syncAll(recoveredUser, resetNewPin)
        .then(async (syncRes) => {
          if (syncRes.isOnline) {
            setSubscriptions(syncRes.subscriptions);
            setWarranties(syncRes.warranties);
            setCloudSyncStatus('synced');
            setCloudSyncNote('');
            const armed = await notificationService.syncAllScheduledReminders(
              syncRes.subscriptions,
              syncRes.warranties,
              settings,
              recoveredUser.id
            );
            setScheduledAlarmsCount(armed);
          } else if (syncRes.errorReason) {
            setCloudSyncStatus('device');
            setCloudSyncNote(syncRes.errorReason);
          }
        })
        .catch(() => {});
    } catch (err: any) {
      if (err instanceof ApiError) {
        setResetPinError(err.message);
      } else {
        setResetPinError('Could not complete reset. Check your internet and try again.');
      }
    } finally {
      setIsResettingPin(false);
    }
  };

  const handleConfirmPinReset = async () => {
    setResetPinError('');
    if (!resetNewPin || resetNewPin.length !== 6 || !/^\d{6}$/.test(resetNewPin)) {
      setResetPinError('New PIN must be exactly 6 digits.');
      return;
    }
    if (resetNewPin !== resetConfirmPin) {
      setResetPinError('PIN confirmation does not match.');
      return;
    }
    if (!resetPinUser) return;

    setIsResettingPin(true);
    try {
      const targetUser = resetPinUser;
      const oldSecret = await storage.getUserSyncSecret(targetUser.id);
      const canonicalSecret = getBackendSecret(targetUser.email, resetNewPin);

      const updated = await storage.updateUserPin(targetUser.id, resetNewPin);
      if (!updated) {
        setResetPinError('Could not update PIN. Please try again.');
        return;
      }

      if (oldSecret && oldSecret !== canonicalSecret) {
        try {
          const hasSession = await syncService.ensureBackendSession(updated);
          if (hasSession) {
            await api.changePassword(oldSecret, canonicalSecret);
            await storage.setUserSyncSecret(targetUser.id, canonicalSecret);
            await storage.saveAuth(updated, null);
          }
        } catch {
          // non-fatal when offline; next PIN sign-in or lock unlock retries migration
        }
      }

      setResetPinModalVisible(false);
      setResetPinUser(null);
      setResetNewPin('');
      setResetConfirmPin('');
      setLoginPin('');
      showToast('6-digit PIN updated! You can log in now.');
    } finally {
      setIsResettingPin(false);
    }
  };

  // Launch Camera, Photo Picker, or PDF Document Picker for OCR & Intelligent Extraction
  const handleStartScan = async (source: 'camera' | 'gallery' | 'pdf') => {
    suppressAutoLockRef.current = true;
    setIsScanning(true);
    setScanStageIndex(1);
    setScanStatus(
      source === 'camera'
        ? 'Opening camera viewfinder...'
        : source === 'gallery'
        ? 'Opening photo library...'
        : 'Opening PDF file selector...'
    );
    try {
      const onProgress: ScanProgressCallback = (stage, statusText) => {
        setScanStatus(statusText);
        if (stage === 'selecting') setScanStageIndex(1);
        else if (stage === 'preparing') setScanStageIndex(2);
        else if (stage === 'ocr') setScanStageIndex(3);
        else if (stage === 'parsing') setScanStageIndex(4);
        else if (stage === 'complete') setScanStageIndex(5);
      };

      let result: SmartReceiptAnalysis | null = null;
      if (source === 'camera') {
        result = await scannerService.takePhoto(onProgress);
      } else if (source === 'gallery') {
        result = await scannerService.pickImage(onProgress);
      } else {
        result = await scannerService.pickPdfDocument(onProgress);
      }

      if (result) {
        setScannedData(result);
        setFormName(result.merchant || result.brand || '');
        setFormBrand(result.brand || '');
        if (result.amount) {
          setFormAmount(result.amount.toString());
        }
        if (result.serialNumber) {
          setFormSerial(result.serialNumber);
        }
        if (result.category) {
          setFormCategory(result.category);
        }
        if (result.billingCycle) {
          setFormCycle(result.billingCycle);
        }

        if (addType === 'subscription') {
          // For subscriptions: formDate is the upcoming payment date
          setFormDate(result.nextBillingDate || result.date || formatLocalIsoDate(new Date()));
        } else {
          // For warranties: formDate is the purchase date, formExpiryDate is coverage expiration
          setFormDate(result.date || formatLocalIsoDate(new Date()));
          if (result.expiryDate) {
            setFormExpiryDate(result.expiryDate);
          } else {
            const expD = new Date();
            expD.setFullYear(expD.getFullYear() + 1);
            setFormExpiryDate(formatLocalIsoDate(expD));
          }
        }

        // Advance directly to confirmation / review step
        setAddFlowStep('review');
        showToast(
          result.ocrSucceeded === false
            ? 'Receipt saved — enter details below'
            : `Scanned ${result.merchant || 'receipt'}${result.amount ? ` · ${formatCurrency(result.amount, settings.currency)}` : ''}`
        );
      } else {
        showToast('Scan cancelled');
      }
    } catch (e: any) {
      showDialog({
        title: 'Scanner Notice',
        message: e?.message || 'Could not scan that file. You can enter the details below.',
        tone: 'warning',
        icon: 'file',
        actions: [{ label: 'Enter manually', variant: 'primary' }],
      });
      setAddFlowStep('review');
    } finally {
      setIsScanning(false);
      setTimeout(() => {
        suppressAutoLockRef.current = false;
      }, 800);
    }
  };

  // Save Item (From Scan, Manual Input, or Edit)
  const handleConfirmAndSaveItem = async () => {
    if (!formName.trim()) {
      showDialog({
        title: 'Name Required',
        message: 'Enter a name for this record before saving.',
        tone: 'warning',
        icon: 'file',
        actions: [{ label: 'OK', variant: 'primary' }],
      });
      return;
    }

    const normalizedPrimaryDate = normalizeFlexibleDate(formDate);
    if (!normalizedPrimaryDate) {
      showDialog({
        title: 'Invalid Date',
        message: `Pick or enter a valid ${addType === 'subscription' ? 'next billing date' : 'purchase date'}.`,
        tone: 'warning',
        icon: 'clock',
        actions: [{ label: 'OK', variant: 'primary' }],
      });
      return;
    }

    setIsSavingRecord(true);
    try {
      if (addType === 'subscription') {
        const amt = parseFloat(formAmount);
        if (isNaN(amt) || amt <= 0) {
          showDialog({
            title: 'Amount Required',
            message: 'Enter a valid subscription price greater than zero.',
            tone: 'warning',
            icon: 'card',
            actions: [{ label: 'OK', variant: 'primary' }],
          });
          setIsSavingRecord(false);
          return;
        }

        const parsedTime = parseReminderTime(formReminderTime);
        const normalizedTime = formatReminderTime(parsedTime.hour, parsedTime.minute);
        const existingSub = editingItemId ? subscriptions.find((s) => s.id === editingItemId) : undefined;

        const savedSub: Subscription = existingSub
          ? {
              ...existingSub,
              name: formName.trim(),
              category: formCategory,
              amount: amt,
              currency: existingSub.currency || settings.currency,
              billingCycle: formCycle,
              nextBillingDate: normalizedPrimaryDate,
              reminderDaysBefore: formReminderDays,
              reminderTime: normalizedTime,
              updatedAt: new Date().toISOString(),
            }
          : {
              id: `sub_${Date.now()}`,
              userId: authUser?.id,
              name: formName.trim(),
              category: formCategory,
              amount: amt,
              currency: settings.currency,
              billingCycle: formCycle,
              nextBillingDate: normalizedPrimaryDate,
              reminderDaysBefore: formReminderDays,
              reminderTime: normalizedTime,
              isActive: true,
            };

        const updated = existingSub
          ? subscriptions.map((s) => (s.id === existingSub.id ? savedSub : s))
          : [savedSub, ...subscriptions];
        setSubscriptions(updated);
        await storage.saveSubscriptions(updated, authUser?.id);
        if (existingSub) {
          setSelectedSub(savedSub);
        }

        // Offline-First Outbox Sync: Enqueue task & trigger cloud sync in background
        if (authUser) {
          await syncService.enqueue(authUser.id, {
            entityType: 'subscription',
            action: existingSub ? 'update' : 'create',
            item: savedSub,
          });
          triggerSyncFlush(authUser).catch(() => {});
        }

        // Request permission if needed and arm real OS reminder alarms
        const perm = await notificationService.requestPermissions();
        setNotifPermission(perm);
        let armedForSub = 0;
        if (perm.granted && settings.remindersEnabled !== false && savedSub.isActive) {
          armedForSub = await notificationService.scheduleSubscriptionReminders(
            savedSub,
            normalizedTime,
            authUser?.id,
            { forceResetDismissed: true }
          );
        }
        await refreshAlarmStats();

        setEditingItemId(null);
        setActiveModal(null);
        setActiveTab('Subscriptions');
        showToast(
          !perm.granted
            ? `Saved ${savedSub.name}`
            : armedForSub > 0
            ? `${existingSub ? 'Updated' : 'Added'} ${savedSub.name}`
            : `${existingSub ? 'Updated' : 'Added'} ${savedSub.name}`
        );
      } else {
        // Warranty
        const normalizedExpiry = normalizeFlexibleDate(formExpiryDate);
        if (!normalizedExpiry) {
          showDialog({
            title: 'Invalid Expiry Date',
            message: 'Pick or enter a valid warranty expiry date.',
            tone: 'warning',
            icon: 'clock',
            actions: [{ label: 'OK', variant: 'primary' }],
          });
          setIsSavingRecord(false);
          return;
        }

        const parsedTime = parseReminderTime(formReminderTime);
        const normalizedTime = formatReminderTime(parsedTime.hour, parsedTime.minute);
        const priceVal = parseFloat(formAmount) || 0;
        const existingWar = editingItemId ? warranties.find((w) => w.id === editingItemId) : undefined;
        const purchaseLocal = parseLocalDate(normalizedPrimaryDate, 0, 0);
        const expiryLocal = parseLocalDate(normalizedExpiry, 0, 0);
        const totalDuration =
          purchaseLocal && expiryLocal
            ? Math.max(1, Math.round((expiryLocal.getTime() - purchaseLocal.getTime()) / (1000 * 60 * 60 * 24)))
            : 365;

        const savedWar: Warranty = existingWar
          ? {
              ...existingWar,
              itemName: formName.trim(),
              brand: formBrand.trim() || 'General',
              price: priceVal,
              serialNumber: formSerial.trim(),
              purchaseDate: normalizedPrimaryDate,
              expiryDate: normalizedExpiry,
              reminderTime: normalizedTime,
              receiptUrl: scannedData?.imageUri || existingWar.receiptUrl || '',
              totalDurationDays: totalDuration,
              daysRemaining: calculateDaysUntil(normalizedExpiry),
              updatedAt: new Date().toISOString(),
            }
          : {
              id: `war_${Date.now()}`,
              userId: authUser?.id,
              itemName: formName.trim(),
              brand: formBrand.trim() || 'General',
              price: priceVal,
              serialNumber: formSerial.trim(),
              purchaseDate: normalizedPrimaryDate,
              expiryDate: normalizedExpiry,
              reminderTime: normalizedTime,
              receiptUrl: scannedData?.imageUri || '',
              notes: '',
              totalDurationDays: totalDuration,
              daysRemaining: calculateDaysUntil(normalizedExpiry),
            };

        const updated = existingWar
          ? warranties.map((w) => (w.id === existingWar.id ? savedWar : w))
          : [savedWar, ...warranties];
        setWarranties(updated);
        await storage.saveWarranties(updated, authUser?.id);
        if (existingWar) {
          setSelectedWarranty(savedWar);
        }

        // Offline-First Outbox Sync: Enqueue task & trigger cloud sync in background
        if (authUser) {
          await syncService.enqueue(authUser.id, {
            entityType: 'warranty',
            action: existingWar ? 'update' : 'create',
            item: savedWar,
          });
          triggerSyncFlush(authUser).catch(() => {});
        }

        // Request permission if needed and arm real OS reminder alarms
        const perm = await notificationService.requestPermissions();
        setNotifPermission(perm);
        if (perm.granted && settings.remindersEnabled !== false) {
          await notificationService.scheduleWarrantyReminders(
            savedWar,
            normalizedTime,
            authUser?.id,
            { forceResetDismissed: true }
          );
        }
        await refreshAlarmStats();

        setEditingItemId(null);
        setActiveModal(null);
        setActiveTab('Warranties');
        showToast(`${existingWar ? 'Updated' : 'Saved'} ${savedWar.itemName}`);
      }
    } finally {
      setIsSavingRecord(false);
    }
  };

  // Toggle pause subscription
  const handleTogglePause = async (sub: Subscription) => {
    const toggledSub = { ...sub, isActive: !sub.isActive };
    const updated = subscriptions.map((s) => (s.id === sub.id ? toggledSub : s));
    setSubscriptions(updated);
    await storage.saveSubscriptions(updated, authUser?.id);
    setSelectedSub((prev) => (prev && prev.id === sub.id ? toggledSub : prev));

    if (authUser) {
      await syncService.enqueue(authUser.id, {
        entityType: 'subscription',
        action: 'update',
        item: toggledSub,
      });
      triggerSyncFlush(authUser).catch(() => {});
    }

    if (!toggledSub.isActive) {
      await notificationService.cancelItemReminders('subscription', sub.id);
    } else if (settings.remindersEnabled !== false && notifPermission.granted) {
      await notificationService.scheduleSubscriptionReminders(
        toggledSub,
        settings.reminderTime || '09:00',
        authUser?.id,
        { forceResetDismissed: true }
      );
    }
    await refreshAlarmStats();
    showToast(`${sub.name} is now ${toggledSub.isActive ? 'active' : 'paused'}`);
  };

  // Delete subscription
  const handleDeleteSubscription = async (id: string) => {
    setIsDeletingRecord(true);
    try {
      const subToDelete = subscriptions.find((s) => s.id === id);
      const updated = subscriptions.filter((s) => s.id !== id);
      setSubscriptions(updated);
      await storage.saveSubscriptions(updated, authUser?.id);
      await notificationService.cancelItemReminders('subscription', id);
      await refreshAlarmStats();
      if (authUser && subToDelete) {
        await syncService.enqueue(authUser.id, {
          entityType: 'subscription',
          action: 'delete',
          item: subToDelete,
        });
        triggerSyncFlush(authUser).catch(() => {});
      }
      setSelectedSub(null);
      setActiveModal(null);
      showToast('Subscription deleted');
    } finally {
      setIsDeletingRecord(false);
    }
  };

  // Delete warranty
  const handleDeleteWarranty = async (id: string) => {
    setIsDeletingRecord(true);
    try {
      const warToDelete = warranties.find((w) => w.id === id);
      const updated = warranties.filter((w) => w.id !== id);
      setWarranties(updated);
      await storage.saveWarranties(updated, authUser?.id);
      await notificationService.cancelItemReminders('warranty', id);
      if (warToDelete?.receiptUrl) {
        await scannerService.deletePersistedReceipt(warToDelete.receiptUrl);
      }
      await refreshAlarmStats();
      if (authUser && warToDelete) {
        await syncService.enqueue(authUser.id, {
          entityType: 'warranty',
          action: 'delete',
          item: warToDelete,
        });
        triggerSyncFlush(authUser).catch(() => {});
      }
      setSelectedWarranty(null);
      setActiveModal(null);
      showToast('Warranty record deleted');
    } finally {
      setIsDeletingRecord(false);
    }
  };

  // Copy serial number
  const copySerial = async (serial: string) => {
    await Clipboard.setStringAsync(serial);
    setCopiedSerial(serial);
    showToast('Serial number copied to clipboard');
    setTimeout(() => setCopiedSerial(''), 2500);
  };

  // Notifications modal interactions
  const handleMarkNotificationRead = async (id: string) => {
    const updated = await notificationService.markAsRead(id, authUser?.id);
    setNotifications(updated);
  };

  const handleMarkAllNotificationsRead = async () => {
    const updated = await notificationService.markAllAsRead(authUser?.id);
    setNotifications(updated);
    showToast('All notifications marked as read');
  };

  // Filtered & urgency-sorted lists
  const visibleSubscriptions = useMemo(() => {
    const filtered = subscriptions.filter((sub) => {
      const matchFilter =
        subFilter === 'All'
          ? true
          : subFilter === 'Active'
          ? sub.isActive
          : !sub.isActive;
      const matchQuery =
        !subQuery.trim() ||
        sub.name.toLowerCase().includes(subQuery.toLowerCase()) ||
        sub.category.toLowerCase().includes(subQuery.toLowerCase());
      return matchFilter && matchQuery;
    });
    return sortSubscriptionsByUrgency(filtered);
  }, [subscriptions, subFilter, subQuery]);

  const visibleWarranties = useMemo(() => {
    const filtered = warranties.filter((war) => {
      const days = calculateDaysUntil(war.expiryDate);
      let matchFilter = true;
      if (warrantyFilter === 'Covered') {
        matchFilter = days >= 0;
      } else if (warrantyFilter === 'Ending soon') {
        matchFilter = days >= 0 && days <= 30;
      }
      const matchQuery =
        !warrantyQuery.trim() ||
        war.itemName.toLowerCase().includes(warrantyQuery.toLowerCase()) ||
        war.brand.toLowerCase().includes(warrantyQuery.toLowerCase()) ||
        war.serialNumber.toLowerCase().includes(warrantyQuery.toLowerCase());
      return matchFilter && matchQuery;
    });
    return sortWarrantiesByUrgency(filtered);
  }, [warranties, warrantyFilter, warrantyQuery]);

  // Subscription Comparisons for Subscriptions Page (monthly-normalized across all cycles)
  const subComparisons = useMemo(() => {
    const activeSubs = subscriptions.filter((s) => s.isActive);
    const pool = activeSubs.length >= 2 ? activeSubs : subscriptions;
    if (pool.length < 2) return null;

    const sorted = [...pool].sort((a, b) => {
      const aMonthly = toMonthlyCost(
        convertCurrency(a.amount, a.currency || settings.currency, settings.currency),
        a.billingCycle
      );
      const bMonthly = toMonthlyCost(
        convertCurrency(b.amount, b.currency || settings.currency, settings.currency),
        b.billingCycle
      );
      return bMonthly - aMonthly;
    });

    const highest = sorted[0];
    const lowest = sorted[sorted.length - 1];
    const monthlyCount = subscriptions.filter((s) => s.billingCycle === 'monthly').length;
    const yearlyCount = subscriptions.filter((s) => s.billingCycle === 'yearly').length;
    const weeklyCount = subscriptions.filter((s) => s.billingCycle === 'weekly').length;
    const quarterlyCount = subscriptions.filter((s) => s.billingCycle === 'quarterly').length;

    return {
      highest,
      lowest,
      monthlyCount,
      yearlyCount,
      weeklyCount,
      quarterlyCount,
      sorted,
    };
  }, [subscriptions, settings.currency]);

  // =========================================================================
  // VIEW: LANDING PAGE
  // =========================================================================
  if (!isAuthenticated && authScreen === 'landing') {
    return (
      <LandingScreen
        onLogin={() => setAuthScreen('login')}
        onSignup={() => setAuthScreen('signup')}
      />
    );
  }

  // =========================================================================
  // VIEW: LOGIN SCREEN (Exact Neumorphic Soft UI of login.jpg)
  // =========================================================================
  if (!isAuthenticated && authScreen === 'login') {
    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.neumorphicRoot, { backgroundColor: '#EEF2F6' }]}
      >
        <StatusBar style="dark" />

        {/* Top Safe Area Bar with Back Chevron */}
        <View style={[styles.neumorphicTopBar, { paddingTop: topSafePadding }]}>
          <TouchableOpacity
            style={styles.neumorphicBackBtn}
            onPress={() => setAuthScreen('landing')}
            activeOpacity={0.7}
          >
            <Icon name="arrowLeft" size={24} color="#151922" />
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={[styles.neumorphicScroll, { paddingBottom: Math.max(insets.bottom + 20, 30) }]}
          keyboardShouldPersistTaps="handled"
          {...noScrollProps}
        >
          {/* Brand Header */}
          <View style={styles.neumorphicBrandContainer}>
            <Text style={styles.neumorphicScriptLogo}>SWT</Text>
            <Text style={styles.neumorphicTagline}>Welcome back</Text>
          </View>

          {/* Error Banner */}
          {loginError ? (
            <View style={styles.neumorphicErrorBox}>
              <Text style={styles.neumorphicErrorText}>{loginError}</Text>
            </View>
          ) : null}

          {/* Neumorphic Inset Pill Inputs */}
          <View style={styles.neumorphicInputContainer}>
            <TextInput
              style={styles.neumorphicPillInput}
              placeholder="Email or username"
              placeholderTextColor="#8E9AA8"
              value={loginIdentifier}
              onChangeText={(t) => {
                setLoginIdentifier(t);
                if (loginError) setLoginError('');
              }}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <View style={styles.neumorphicInputContainer}>
            <TextInput
              style={styles.neumorphicPillInput}
              placeholder="6-digit PIN"
              placeholderTextColor="#8E9AA8"
              value={loginPin}
              onChangeText={(t) => {
                setLoginPin(t);
                if (loginError) setLoginError('');
              }}
              keyboardType="number-pad"
              maxLength={6}
              secureTextEntry
            />
          </View>

          {/* Primary Log In Pill Button */}
          <TouchableOpacity
            style={[styles.neumorphicPrimaryBtn, isLoggingIn && { opacity: 0.75 }]}
            onPress={handlePinSignIn}
            disabled={isLoggingIn}
            activeOpacity={0.8}
          >
            {isLoggingIn ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <ActivityIndicator size="small" color="#151922" />
                <Text style={styles.neumorphicPrimaryBtnText}>Verifying PIN...</Text>
              </View>
            ) : (
              <Text style={styles.neumorphicPrimaryBtnText}>Log In</Text>
            )}
          </TouchableOpacity>

          {/* Forgotten Details Link */}
          <TouchableOpacity
            style={styles.neumorphicForgotBtn}
            onPress={handleStartPinReset}
          >
            <Text style={styles.neumorphicForgotText}>
              Forgotten your PIN? <Text style={{ fontWeight: '700' }}>Reset via Email</Text>
            </Text>
          </TouchableOpacity>

          {/* Divider */}
          <View style={styles.neumorphicDividerRow}>
            <View style={styles.neumorphicDividerLine} />
            <Text style={styles.neumorphicDividerText}>or</Text>
            <View style={styles.neumorphicDividerLine} />
          </View>

          {/* Biometric Alternative Pill */}
          {biometricAvailable && (
            <TouchableOpacity
              style={[styles.neumorphicAltBtn, isBiometricLoading && { opacity: 0.75 }]}
              onPress={handleBiometricAuth}
              disabled={isBiometricLoading}
              activeOpacity={0.8}
            >
              {isBiometricLoading ? (
                <>
                  <ActivityIndicator size="small" color="#151922" />
                  <Text style={styles.neumorphicAltBtnText}>Verifying {biometricLabel}...</Text>
                </>
              ) : (
                <>
                  <Icon name={hasFingerprintHardware ? 'fingerprint' : 'lock'} size={18} color="#151922" />
                  <Text style={styles.neumorphicAltBtnText}>Log in with {biometricLabel}</Text>
                </>
              )}
            </TouchableOpacity>
          )}

          {/* Bottom Link: Sign Up */}
          <View style={styles.neumorphicBottomNavRow}>
            <Text style={styles.neumorphicBottomNavText}>Don't have an account? </Text>
            <TouchableOpacity onPress={() => setAuthScreen('signup')}>
              <Text style={styles.neumorphicBottomNavHighlight}>Sign up</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>

        {/* PIN Reset Modal (Email OTP or local Fingerprint fallback) */}
        <RNModal
          visible={resetPinModalVisible}
          animationType="fade"
          transparent
          statusBarTranslucent
          onRequestClose={() => setResetPinModalVisible(false)}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.alertDialogOverlay}
          >
            <TouchableOpacity
              style={StyleSheet.absoluteFill}
              activeOpacity={1}
              onPress={() => setResetPinModalVisible(false)}
            />
            <View style={[styles.alertDialogCard, { backgroundColor: '#FFFFFF', borderColor: '#D8DFE8' }]}>
              <TouchableOpacity
                style={styles.dialogCloseCornerBtn}
                onPress={() => setResetPinModalVisible(false)}
                activeOpacity={0.7}
              >
                <Icon name="x" size={16} color="#5A6577" />
              </TouchableOpacity>
              <View style={styles.alertDialogIconWrap}>
                <Icon name="lock" size={24} color="#00b377" />
              </View>

              {resetStep === 'email' && (
                <>
                  <Text style={[styles.alertDialogTitle, { color: '#151922' }]}>Reset Your PIN</Text>
                  <Text style={[styles.alertDialogBody, { color: '#5A6577' }]}>
                    Enter your account email and we will send you a 6-digit verification code.
                  </Text>

                  {resetPinError ? (
                    <View style={[styles.lockErrorBox, { marginTop: 12 }]}>
                      <Text style={styles.lockErrorText}>{resetPinError}</Text>
                    </View>
                  ) : null}

                  <TextInput
                    style={[styles.formInput, { width: '100%', marginTop: 14, backgroundColor: '#F3F6FA', color: '#151922', borderColor: '#D8DFE8' }]}
                    placeholder="Email address"
                    placeholderTextColor="#8E9AA8"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={resetEmail}
                    onChangeText={(t) => {
                      setResetEmail(t);
                      if (resetPinError) setResetPinError('');
                    }}
                  />

                  <View style={{ width: '100%', gap: 8, marginTop: 16 }}>
                    <TouchableOpacity
                      style={[styles.primaryBtn, { backgroundColor: '#151922' }, isSendingOtp && { opacity: 0.7 }]}
                      onPress={handleSendResetOtp}
                      disabled={isSendingOtp}
                    >
                      <Text style={[styles.primaryBtnText, { color: '#FFFFFF' }]}>
                        {isSendingOtp ? 'Sending Code...' : 'Send 6-Digit Code'}
                      </Text>
                    </TouchableOpacity>

                    {biometricAvailable && resetPinUser ? (
                      <TouchableOpacity
                        style={[styles.secondaryBtn, { backgroundColor: '#F3F6FA', borderColor: '#D8DFE8' }]}
                        onPress={handleSwitchToFingerprintReset}
                      >
                        <Text style={[styles.secondaryBtnText, { color: '#151922' }]}>
                          Or reset with {biometricLabel}
                        </Text>
                      </TouchableOpacity>
                    ) : null}

                    <TouchableOpacity
                      style={[styles.secondaryBtn, { backgroundColor: '#F3F6FA', borderColor: '#D8DFE8' }]}
                      onPress={() => setResetPinModalVisible(false)}
                    >
                      <Text style={[styles.secondaryBtnText, { color: '#5A6577' }]}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}

              {resetStep === 'verify' && (
                <>
                  <Text style={[styles.alertDialogTitle, { color: '#151922' }]}>Enter Email Code</Text>
                  <Text style={[styles.alertDialogBody, { color: '#5A6577' }]}>
                    Enter the 6-digit code sent to {resetEmail.trim().toLowerCase()} and choose a new PIN.
                  </Text>

                  {resetPinError ? (
                    <View style={[styles.lockErrorBox, { marginTop: 12 }]}>
                      <Text style={styles.lockErrorText}>{resetPinError}</Text>
                    </View>
                  ) : null}

                  <TextInput
                    style={[styles.formInput, { width: '100%', marginTop: 14, backgroundColor: '#F3F6FA', color: '#151922', borderColor: '#D8DFE8', textAlign: 'center', letterSpacing: 6, fontWeight: '700' }]}
                    placeholder="6-digit email code"
                    placeholderTextColor="#8E9AA8"
                    keyboardType="number-pad"
                    maxLength={6}
                    value={resetOtp}
                    onChangeText={(t) => {
                      setResetOtp(t.replace(/[^0-9]/g, ''));
                      if (resetPinError) setResetPinError('');
                    }}
                  />
                  <TextInput
                    style={[styles.formInput, { width: '100%', marginTop: 10, backgroundColor: '#F3F6FA', color: '#151922', borderColor: '#D8DFE8' }]}
                    placeholder="New 6-digit PIN"
                    placeholderTextColor="#8E9AA8"
                    keyboardType="number-pad"
                    maxLength={6}
                    secureTextEntry
                    value={resetNewPin}
                    onChangeText={(t) => {
                      setResetNewPin(t.replace(/[^0-9]/g, ''));
                      if (resetPinError) setResetPinError('');
                    }}
                  />
                  <TextInput
                    style={[styles.formInput, { width: '100%', marginTop: 10, backgroundColor: '#F3F6FA', color: '#151922', borderColor: '#D8DFE8' }]}
                    placeholder="Confirm new PIN"
                    placeholderTextColor="#8E9AA8"
                    keyboardType="number-pad"
                    maxLength={6}
                    secureTextEntry
                    value={resetConfirmPin}
                    onChangeText={(t) => {
                      setResetConfirmPin(t.replace(/[^0-9]/g, ''));
                      if (resetPinError) setResetPinError('');
                    }}
                  />

                  <View style={{ width: '100%', gap: 8, marginTop: 16 }}>
                    <TouchableOpacity
                      style={[styles.primaryBtn, { backgroundColor: '#151922' }, isResettingPin && { opacity: 0.7 }]}
                      onPress={handleConfirmOtpPinReset}
                      disabled={isResettingPin}
                    >
                      <Text style={[styles.primaryBtnText, { color: '#FFFFFF' }]}>
                        {isResettingPin ? 'Verifying & Restoring...' : 'Verify & Reset PIN'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.secondaryBtn, { backgroundColor: '#F3F6FA', borderColor: '#D8DFE8' }, (otpResendSeconds > 0 || isSendingOtp) && { opacity: 0.6 }]}
                      onPress={handleSendResetOtp}
                      disabled={otpResendSeconds > 0 || isSendingOtp}
                    >
                      <Text style={[styles.secondaryBtnText, { color: '#151922' }]}>
                        {otpResendSeconds > 0 ? `Resend code (${otpResendSeconds}s)` : 'Resend code'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.secondaryBtn, { backgroundColor: '#F3F6FA', borderColor: '#D8DFE8' }]}
                      onPress={() => setResetPinModalVisible(false)}
                    >
                      <Text style={[styles.secondaryBtnText, { color: '#5A6577' }]}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}

              {resetStep === 'fingerprint' && (
                <>
                  <Text style={[styles.alertDialogTitle, { color: '#151922' }]}>Set New 6-Digit PIN</Text>
                  <Text style={[styles.alertDialogBody, { color: '#5A6577' }]}>
                    Verified for {resetPinUser?.email || 'your account'}. Choose a new 6-digit PIN.
                  </Text>

                  {resetPinError ? (
                    <View style={[styles.lockErrorBox, { marginTop: 12 }]}>
                      <Text style={styles.lockErrorText}>{resetPinError}</Text>
                    </View>
                  ) : null}

                  <TextInput
                    style={[styles.formInput, { width: '100%', marginTop: 14, backgroundColor: '#F3F6FA', color: '#151922', borderColor: '#D8DFE8' }]}
                    placeholder="New 6-digit PIN"
                    placeholderTextColor="#8E9AA8"
                    keyboardType="number-pad"
                    maxLength={6}
                    secureTextEntry
                    value={resetNewPin}
                    onChangeText={(t) => {
                      setResetNewPin(t.replace(/[^0-9]/g, ''));
                      if (resetPinError) setResetPinError('');
                    }}
                  />
                  <TextInput
                    style={[styles.formInput, { width: '100%', marginTop: 10, backgroundColor: '#F3F6FA', color: '#151922', borderColor: '#D8DFE8' }]}
                    placeholder="Confirm 6-digit PIN"
                    placeholderTextColor="#8E9AA8"
                    keyboardType="number-pad"
                    maxLength={6}
                    secureTextEntry
                    value={resetConfirmPin}
                    onChangeText={(t) => {
                      setResetConfirmPin(t.replace(/[^0-9]/g, ''));
                      if (resetPinError) setResetPinError('');
                    }}
                  />

                  <View style={{ width: '100%', gap: 8, marginTop: 16 }}>
                    <TouchableOpacity
                      style={[styles.primaryBtn, { backgroundColor: '#151922' }, isResettingPin && { opacity: 0.7 }]}
                      onPress={handleConfirmPinReset}
                      disabled={isResettingPin}
                    >
                      <Text style={[styles.primaryBtnText, { color: '#FFFFFF' }]}>
                        {isResettingPin ? 'Updating PIN...' : 'Save New PIN'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.secondaryBtn, { backgroundColor: '#F3F6FA', borderColor: '#D8DFE8' }]}
                      onPress={() => setResetPinModalVisible(false)}
                    >
                      <Text style={[styles.secondaryBtnText, { color: '#5A6577' }]}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
          </KeyboardAvoidingView>
        </RNModal>
        <AppDialogModal config={dialog} theme={lightTheme} onDismiss={closeDialog} />
      </KeyboardAvoidingView>
    );
  }

  // =========================================================================
  // VIEW: SIGN UP SCREEN (Exact Neumorphic Soft UI of signup1.jpg)
  // =========================================================================
  if (!isAuthenticated && authScreen === 'signup') {
    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.neumorphicRoot, { backgroundColor: '#EEF2F6' }]}
      >
        <StatusBar style="dark" />

        {/* Top Safe Area Bar with Back Chevron */}
        <View style={[styles.neumorphicTopBar, { paddingTop: topSafePadding }]}>
          <TouchableOpacity
            style={styles.neumorphicBackBtn}
            onPress={() => setAuthScreen('landing')}
            activeOpacity={0.7}
          >
            <Icon name="arrowLeft" size={24} color="#151922" />
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={[styles.neumorphicScroll, { paddingBottom: Math.max(insets.bottom + 20, 30) }]}
          keyboardShouldPersistTaps="handled"
          {...noScrollProps}
        >
          {/* Brand Header */}
          <View style={styles.neumorphicBrandContainer}>
            <Text style={styles.neumorphicScriptLogo}>SWT</Text>
            <Text style={styles.neumorphicTagline}>Create your account</Text>
          </View>

          {/* Error Banner */}
          {regError ? (
            <View style={styles.neumorphicErrorBox}>
              <Text style={styles.neumorphicErrorText}>{regError}</Text>
              {regDuplicateEmail ? (
                <TouchableOpacity
                  style={{
                    marginTop: 10,
                    backgroundColor: '#151922',
                    borderRadius: 16,
                    paddingVertical: 9,
                    paddingHorizontal: 14,
                    alignSelf: 'center',
                  }}
                  onPress={() => {
                    setLoginIdentifier(regDuplicateEmail);
                    setRegError('');
                    setRegDuplicateEmail('');
                    setAuthScreen('login');
                  }}
                  activeOpacity={0.8}
                >
                  <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                    Log in with this email
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}

          {/* Pill 1: Email Address */}
          <View style={styles.neumorphicInputContainer}>
            <TextInput
              style={styles.neumorphicPillInput}
              placeholder="Email address"
              placeholderTextColor="#8E9AA8"
              value={regEmail}
              onChangeText={(t) => {
                setRegEmail(t);
                if (regError) setRegError('');
              }}
              autoCapitalize="none"
              keyboardType="email-address"
              autoCorrect={false}
            />
          </View>

          {/* Pill 2: Full Name */}
          <View style={styles.neumorphicInputContainer}>
            <TextInput
              style={styles.neumorphicPillInput}
              placeholder="Full name"
              placeholderTextColor="#8E9AA8"
              value={regFullName}
              onChangeText={(t) => {
                setRegFullName(t);
                if (regError) setRegError('');
              }}
            />
          </View>

          {/* Pill 3: Username */}
          <View style={styles.neumorphicInputContainer}>
            <TextInput
              style={styles.neumorphicPillInput}
              placeholder="Username"
              placeholderTextColor="#8E9AA8"
              value={regUsername}
              onChangeText={(t) => {
                setRegUsername(t);
                if (regError) setRegError('');
              }}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          {/* Pill 4: 6-digit PIN */}
          <View style={styles.neumorphicInputContainer}>
            <TextInput
              style={styles.neumorphicPillInput}
              placeholder="6-digit Security PIN"
              placeholderTextColor="#8E9AA8"
              value={regPin}
              onChangeText={(t) => {
                setRegPin(t);
                if (regError) setRegError('');
              }}
              keyboardType="number-pad"
              maxLength={6}
              secureTextEntry
            />
          </View>

          {/* Pill 5: Confirm PIN */}
          <View style={styles.neumorphicInputContainer}>
            <TextInput
              style={styles.neumorphicPillInput}
              placeholder="Confirm 6-digit PIN"
              placeholderTextColor="#8E9AA8"
              value={regConfirmPin}
              onChangeText={(t) => {
                setRegConfirmPin(t);
                if (regError) setRegError('');
              }}
              keyboardType="number-pad"
              maxLength={6}
              secureTextEntry
            />
            {regPin.length === 6 && regConfirmPin.length === 6 && (
              <View style={styles.pinMatchBadge}>
                {regPin === regConfirmPin ? (
                  <Text style={styles.pinMatchSuccess}>✓ PINs match</Text>
                ) : (
                  <Text style={styles.pinMatchFail}>✕ Does not match</Text>
                )}
              </View>
            )}
          </View>

          {/* Primary Sign Up Pill Button */}
          <TouchableOpacity
            style={[styles.neumorphicPrimaryBtn, isRegistering && { opacity: 0.75 }]}
            onPress={handleRegister}
            disabled={isRegistering}
            activeOpacity={0.8}
          >
            {isRegistering ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <ActivityIndicator size="small" color="#151922" />
                <Text style={styles.neumorphicPrimaryBtnText}>Creating Account...</Text>
              </View>
            ) : (
              <Text style={styles.neumorphicPrimaryBtnText}>Sign Up</Text>
            )}
          </TouchableOpacity>

          {/* Divider */}
          <View style={styles.neumorphicDividerRow}>
            <View style={styles.neumorphicDividerLine} />
            <Text style={styles.neumorphicDividerText}>or</Text>
            <View style={styles.neumorphicDividerLine} />
          </View>

          {/* Bottom Link: Log In */}
          <View style={styles.neumorphicBottomNavRow}>
            <Text style={styles.neumorphicBottomNavText}>Already have an account? </Text>
            <TouchableOpacity onPress={() => setAuthScreen('login')}>
              <Text style={styles.neumorphicBottomNavHighlight}>Log in</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
        <AppDialogModal config={dialog} theme={lightTheme} onDismiss={closeDialog} />
      </KeyboardAvoidingView>
    );
  }

  // =========================================================================
  // VIEW: BIOMETRIC / FINGERPRINT APP LOCK SCREEN
  // =========================================================================
  if (isAuthenticated && isAppLocked) {
    const bioReady = biometricAvailable && settings.biometricsEnabled !== false;
    const isPinLockedOut = lockoutRemainingSec > 0;
    const pinVisible = showLockPinInput || !bioReady || isPinLockedOut || Boolean(lockError);
    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.root, { backgroundColor: theme.bg }]}
      >
        <StatusBar style={dark ? 'light' : 'dark'} />
        <ScrollView
          contentContainerStyle={[
            styles.lockScreenScroll,
            {
              paddingTop: Math.max(insets.top + 28, 56),
              paddingBottom: Math.max(insets.bottom + 24, 36),
              paddingHorizontal: horizontalPadding,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          {...noScrollProps}
        >
          <View style={styles.lockHeaderWrap}>
            <View style={styles.lockShieldBadge}>
              <Icon name={hasFingerprintHardware ? 'fingerprint' : 'lock'} size={34} color="#00e599" />
            </View>
            <Text style={[styles.lockTitle, { color: theme.text }]}>
              {authUser?.firstName ? `Welcome back, ${authUser.firstName}` : 'Unlock SWT'}
            </Text>
            <Text style={[styles.lockSubtitle, { color: theme.text2 }]}>
              Verify your identity to continue
            </Text>
          </View>

          <View style={[styles.lockCard, { backgroundColor: theme.surface, borderColor: theme.line }]}>
            {bioReady ? (
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: theme.accent, width: '100%' }, isUnlockingBio && { opacity: 0.75 }]}
                onPress={handleUnlockWithBiometrics}
                disabled={isUnlockingBio}
                activeOpacity={0.8}
              >
                {isUnlockingBio ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <ActivityIndicator size="small" color={theme.accentText} />
                    <Text style={[styles.primaryBtnText, { color: theme.accentText }]}>
                      Checking {biometricLabel.toLowerCase()}...
                    </Text>
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Icon name={hasFingerprintHardware ? 'fingerprint' : 'lock'} size={20} color={theme.accentText} />
                    <Text style={[styles.primaryBtnText, { color: theme.accentText }]}>
                      Unlock with {biometricLabel}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            ) : (
              <Text style={[styles.lockInfoBannerText, { color: theme.text2, textAlign: 'center', flex: undefined }]}>
                Enter your 6-digit PIN to unlock
              </Text>
            )}

            {bioReady && !pinVisible ? (
              <TouchableOpacity
                style={[styles.secondaryBtn, { backgroundColor: theme.surface2, borderColor: theme.line, width: '100%' }]}
                onPress={() => setShowLockPinInput(true)}
                activeOpacity={0.8}
              >
                <Text style={[styles.secondaryBtnText, { color: theme.text }]}>
                  Use 6-digit PIN instead
                </Text>
              </TouchableOpacity>
            ) : null}

            {pinVisible && (
              <>
                {bioReady && (
                  <View style={styles.lockDividerRow}>
                    <View style={[styles.lockDividerLine, { backgroundColor: theme.line }]} />
                    <Text style={[styles.lockDividerText, { color: theme.text3 }]}>OR ENTER PIN</Text>
                    <View style={[styles.lockDividerLine, { backgroundColor: theme.line }]} />
                  </View>
                )}

                {lockError ? (
                  <View style={styles.lockErrorBox}>
                    <Text style={styles.lockErrorText}>
                      {isPinLockedOut
                        ? `Too many attempts. Try again in ${lockoutRemainingSec}s.`
                        : lockError}
                    </Text>
                  </View>
                ) : null}

                <TextInput
                  style={[styles.formInput, styles.lockPinInput, { backgroundColor: theme.surface2, color: theme.text, borderColor: theme.line }]}
                  placeholder="••••••"
                  placeholderTextColor={theme.text3}
                  value={lockPin}
                  onChangeText={(t) => {
                    setLockPin(t.replace(/[^0-9]/g, ''));
                    if (lockError && !isPinLockedOut) setLockError('');
                  }}
                  keyboardType="number-pad"
                  maxLength={6}
                  secureTextEntry
                  editable={!isPinLockedOut}
                  onSubmitEditing={handleLockPinUnlock}
                />

                <TouchableOpacity
                  style={[
                    styles.secondaryBtn,
                    { backgroundColor: theme.surface2, borderColor: theme.line, width: '100%' },
                    (isPinLockedOut || lockPin.length !== 6) && { opacity: 0.6 },
                  ]}
                  onPress={handleLockPinUnlock}
                  disabled={isPinLockedOut}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.secondaryBtnText, { color: theme.text }]}>
                    {isPinLockedOut ? `Try again in ${lockoutRemainingSec}s` : 'Unlock'}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>

          <TouchableOpacity
            style={styles.lockSignOutBtn}
            onPress={() => {
              showDialog({
                title: 'Sign out?',
                message: 'Signing out clears scheduled reminders on this phone.',
                tone: 'danger',
                icon: 'lock',
                actions: [
                  { label: 'Cancel', variant: 'secondary' },
                  { label: 'Sign out', variant: 'danger', onPress: handleSignOut },
                ],
              });
            }}
          >
            <Text style={[styles.lockSignOutText, { color: theme.text3 }]}>
              Switch account
            </Text>
          </TouchableOpacity>
        </ScrollView>
        <AppDialogModal config={dialog} theme={theme} onDismiss={closeDialog} />
      </KeyboardAvoidingView>
    );
  }

  // =========================================================================
  // VIEW: MAIN APPLICATION (AUTHENTICATED)
  // =========================================================================
  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <StatusBar style={dark ? 'light' : 'dark'} />

      {/* TOP APP BAR: Ample Safe Spacing from Frame and Notch */}
      <View
        style={[
          styles.topbar,
          {
            paddingTop: topSafePadding,
            paddingHorizontal: horizontalPadding,
            borderBottomColor: theme.line,
            backgroundColor: theme.bg,
          },
        ]}
      >
        {/* Left: User Avatar (opens Settings) */}
        <TouchableOpacity
          style={[styles.avatar, { backgroundColor: theme.surface2, borderColor: theme.line }]}
          onPress={() => setActiveModal('settings')}
          activeOpacity={0.7}
        >
          <Text style={[styles.avatarText, { color: theme.text }]}>
            {authUser?.firstName
              ? `${authUser.firstName[0]}${authUser.lastName ? authUser.lastName[0] : ''}`
              : 'SW'}
          </Text>
        </TouchableOpacity>

        {/* Right Action Icons: Notification Bell and Privacy Eye Only */}
        <View style={styles.topRightActions}>
          <TouchableOpacity
            style={[styles.iconBtn, { backgroundColor: theme.surface }]}
            onPress={() => setActiveModal('notifications')}
            activeOpacity={0.7}
          >
            <Icon name="bell" size={18} color={theme.text2} />
            {unreadCount > 0 && (
              <View style={styles.unreadBadge}>
                <Text style={styles.unreadBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.iconBtn, { backgroundColor: theme.surface }]}
            onPress={() => setMasked((prev) => !prev)}
            activeOpacity={0.7}
          >
            <Icon name={masked ? 'eyeOff' : 'eye'} size={18} color={theme.text2} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Toast Confirmation */}
      {toastMessage && (
        <View style={[styles.toastContainer, { backgroundColor: theme.surface2, borderColor: theme.line }]}>
          <Icon name="check" size={14} color="#00e599" />
          <Text style={[styles.toastText, { color: theme.text }]}>{toastMessage}</Text>
        </View>
      )}

      {/* MAIN VIEW CONTENT */}
      {isLoading ? (
        <View style={styles.centerLoading}>
          <ActivityIndicator size="large" color="#00e599" />
          <Text style={[styles.loadingText, { color: theme.text2 }]}>Loading your records...</Text>
        </View>
      ) : (
        <ScrollView
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              tintColor="#00e599"
              colors={['#00e599']}
            />
          }
          contentContainerStyle={[
            styles.scrollContent,
            { paddingHorizontal: horizontalPadding, paddingBottom: 110 + insets.bottom },
          ]}
          {...noScrollProps}
        >
          {/* TAB 1: HOME OVERVIEW */}
          {activeTab === 'Home' && (
            <View>
              {/* Notification Permission Warning Banner */}
              {!notifPermission.granted && (
                <View style={[styles.permWarningCard, { backgroundColor: 'rgba(239,68,68,0.10)', borderColor: 'rgba(239,68,68,0.35)' }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                    <Icon name="bell" size={18} color="#ef4444" />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.permWarningTitle, { color: theme.text }]}>
                        Notifications are off
                      </Text>
                      <Text style={[styles.permWarningSub, { color: theme.text2 }]}>
                        Turn them on to get reminded before bills or warranties end.
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    style={styles.permWarningBtn}
                    onPress={handleRequestNotificationPermission}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.permWarningBtnText}>Turn On</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* At-a-Glance Summary Strip */}
              <View style={styles.homeStripRow}>
                <View style={[styles.homeStripCard, { backgroundColor: theme.surface, borderColor: theme.line }]}>
                  <Text style={[styles.homeStripLabel, { color: theme.text3 }]}>Monthly</Text>
                  <Text style={[styles.homeStripValue, { color: theme.text }]} numberOfLines={1}>
                    {displayAmount(monthlyTotal)}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.homeStripCard, { backgroundColor: theme.surface, borderColor: theme.line }]}
                  onPress={() => setActiveTab('Insights')}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.homeStripLabel, { color: theme.text3 }]}>Due soon</Text>
                  <Text style={[styles.homeStripValue, { color: upcomingNext30Days.length > 0 ? '#00e599' : theme.text }]}>
                    {upcomingNext30Days.length}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.homeStripCard, { backgroundColor: theme.surface, borderColor: theme.line }]}
                  onPress={() => setActiveTab('Warranties')}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.homeStripLabel, { color: theme.text3 }]}>Protected</Text>
                  <Text style={[styles.homeStripValue, { color: theme.text }]}>
                    {activeWarrantiesCount}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Quick Actions */}
              <View style={[styles.quickAddRow, { marginTop: 12 }]}>
                <TouchableOpacity
                  style={[styles.quickAddCard, { backgroundColor: theme.surface, borderColor: theme.line }]}
                  onPress={() => handleOpenAddModal('scan')}
                  activeOpacity={0.7}
                >
                  <Icon name="camera" size={20} color="#00e599" />
                  <Text style={[styles.quickAddTitle, { color: theme.text }]}>Scan receipt</Text>
                  <Text style={[styles.quickAddSub, { color: theme.text2 }]}>Photo or PDF</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.quickAddCard, { backgroundColor: theme.surface, borderColor: theme.line }]}
                  onPress={() => handleOpenAddModal('manual')}
                  activeOpacity={0.7}
                >
                  <Icon name="plus" size={20} color={theme.text} />
                  <Text style={[styles.quickAddTitle, { color: theme.text }]}>Add manually</Text>
                  <Text style={[styles.quickAddSub, { color: theme.text2 }]}>Type it in</Text>
                </TouchableOpacity>
              </View>

              {/* Active Subscriptions Summary (sorted by soonest/overdue) */}
              <View style={{ marginTop: 22 }}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.sectionTitle, { color: theme.text }]}>Upcoming bills</Text>
                  <TouchableOpacity onPress={() => setActiveTab('Subscriptions')}>
                    <Text style={[styles.seeAllText, { color: '#00e599' }]}>See all</Text>
                  </TouchableOpacity>
                </View>

                {urgentSubscriptions.length === 0 ? (
                  <View style={[styles.emptyContainer, { borderColor: theme.line }]}>
                    <Icon name="card" size={28} color={theme.text3} />
                    <Text style={[styles.emptyTitle, { color: theme.text }]}>No subscriptions yet</Text>
                    <Text style={[styles.emptySub, { color: theme.text2 }]}>
                      Tap + to scan a receipt or add a recurring bill.
                    </Text>
                  </View>
                ) : (
                  <View style={{ gap: 10 }}>
                    {urgentSubscriptions.slice(0, 3).map((sub) => {
                      const days = calculateDaysUntil(sub.nextBillingDate);
                      const dueBadge = !sub.isActive ? 'Paused' : formatRelativeDays(days);
                      const badgeColor =
                        !sub.isActive
                          ? theme.text3
                          : days <= 0
                          ? '#ef4444'
                          : days <= 7
                          ? theme.warning
                          : '#00e599';
                      return (
                        <TouchableOpacity
                          key={sub.id}
                          style={[styles.subCard, { backgroundColor: theme.surface, borderColor: theme.line }]}
                          onPress={() => {
                            setSelectedSub(sub);
                            setActiveModal('subDetail');
                          }}
                          activeOpacity={0.7}
                        >
                          <View style={[styles.subLogoCircle, { backgroundColor: theme.surface2 }]}>
                            <Text style={[styles.subLogoText, { color: theme.text }]}>
                              {sub.name ? sub.name[0].toUpperCase() : 'S'}
                            </Text>
                          </View>
                          <View style={{ flex: 1, paddingHorizontal: 12 }}>
                            <Text style={[styles.subName, { color: theme.text }]} numberOfLines={1}>
                              {sub.name}
                            </Text>
                            <Text style={[styles.subCycle, { color: theme.text2 }]}>
                              {sub.billingCycle} · {formatHumanDate(sub.nextBillingDate)}
                            </Text>
                          </View>
                          <View style={{ alignItems: 'flex-end', gap: 3 }}>
                            <Text style={[styles.subAmount, { color: theme.text }]}>
                              {displayAmount(sub.amount, sub.currency)}
                            </Text>
                            <Text style={{ fontSize: 12, fontWeight: '600', color: badgeColor }}>
                              {dueBadge}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>

              {/* Warranties Summary (sorted soonest expiring first) */}
              <View style={{ marginTop: 24 }}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.sectionTitle, { color: theme.text }]}>Warranties</Text>
                  <TouchableOpacity onPress={() => setActiveTab('Warranties')}>
                    <Text style={[styles.seeAllText, { color: '#00e599' }]}>See all</Text>
                  </TouchableOpacity>
                </View>

                {urgentWarranties.length === 0 ? (
                  <View style={[styles.emptyContainer, { borderColor: theme.line }]}>
                    <Icon name="shield" size={28} color={theme.text3} />
                    <Text style={[styles.emptyTitle, { color: theme.text }]}>No warranties yet</Text>
                    <Text style={[styles.emptySub, { color: theme.text2 }]}>
                      Save receipts and expiry dates in one place.
                    </Text>
                  </View>
                ) : (
                  <View style={{ gap: 10 }}>
                    {urgentWarranties.slice(0, 3).map((war) => {
                      const days = calculateDaysUntil(war.expiryDate);
                      return (
                        <TouchableOpacity
                          key={war.id}
                          style={[styles.warCard, { backgroundColor: theme.surface, borderColor: theme.line }]}
                          onPress={() => {
                            setSelectedWarranty(war);
                            setActiveModal('warDetail');
                          }}
                          activeOpacity={0.7}
                        >
                          <View style={[styles.warIconBadge, { backgroundColor: theme.surface2 }]}>
                            <Icon name="shield" size={18} color="#00e599" />
                          </View>
                          <View style={{ flex: 1, paddingHorizontal: 10 }}>
                            <Text style={[styles.warTitle, { color: theme.text }]} numberOfLines={1}>
                              {war.itemName}
                            </Text>
                            <Text style={[styles.warBrand, { color: theme.text2 }]}>
                              {war.brand && war.brand !== 'General' ? war.brand : 'Warranty'}
                              {war.price ? ` · ${formatDisplayCurrency(war.price, (war as any).currency)}` : ''}
                            </Text>
                          </View>
                          <Text style={[styles.warDaysText, { color: days < 0 ? '#ef4444' : days <= 30 ? theme.warning : '#00e599' }]}>
                            {days < 0 ? 'Expired' : days === 0 ? 'Ends today' : `${days}d left`}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>
            </View>
          )}

          {/* TAB 2: SUBSCRIPTIONS */}
          {activeTab === 'Subscriptions' && (
            <View>
              <View style={styles.pageHeader}>
                <Text style={[styles.pageTitle, { color: theme.text }]}>Subscriptions</Text>
              </View>

              {/* Search Bar */}
              <View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.line }]}>
                <Icon name="search" size={18} color={theme.text3} />
                <TextInput
                  style={[styles.searchInput, { color: theme.text }]}
                  placeholder="Search subscriptions..."
                  placeholderTextColor={theme.text3}
                  value={subQuery}
                  onChangeText={setSubQuery}
                  clearButtonMode="while-editing"
                />
              </View>

              {/* Filter Pills */}
              <View style={styles.filterPillsRow}>
                {(['All', 'Active', 'Paused'] as const).map((filter) => (
                  <TouchableOpacity
                    key={filter}
                    style={[
                      styles.filterPill,
                      subFilter === filter
                        ? { backgroundColor: theme.accent, borderColor: theme.accent }
                        : { backgroundColor: theme.surface, borderColor: theme.line },
                    ]}
                    onPress={() => setSubFilter(filter)}
                  >
                    <Text
                      style={[
                        styles.filterPillText,
                        { color: subFilter === filter ? theme.accentText : theme.text2 },
                      ]}
                    >
                      {filter}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Subscriptions List */}
              {visibleSubscriptions.length === 0 ? (
                <View style={[styles.emptyContainer, { borderColor: theme.line }]}>
                  <Text style={[styles.emptyTitle, { color: theme.text }]}>No subscriptions found</Text>
                  <Text style={[styles.emptySub, { color: theme.text2 }]}>
                    Tap + below to add a subscription.
                  </Text>
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  {visibleSubscriptions.map((sub) => (
                    <TouchableOpacity
                      key={sub.id}
                      style={[styles.subCard, { backgroundColor: theme.surface, borderColor: theme.line }]}
                      onPress={() => {
                        setSelectedSub(sub);
                        setActiveModal('subDetail');
                      }}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.subLogoCircle, { backgroundColor: theme.surface2 }]}>
                        <Text style={[styles.subLogoText, { color: theme.text }]}>
                          {sub.name ? sub.name[0].toUpperCase() : 'S'}
                        </Text>
                      </View>
                      <View style={{ flex: 1, paddingHorizontal: 12 }}>
                        <Text style={[styles.subName, { color: theme.text }]} numberOfLines={1}>
                          {sub.name}
                        </Text>
                        <Text style={[styles.subCycle, { color: theme.text2 }]}>
                          {sub.category} · {sub.billingCycle} · {formatHumanDate(sub.nextBillingDate)}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 6 }}>
                        <Text style={[styles.subAmount, { color: theme.text }]}>
                          {displayAmount(sub.amount, sub.currency)}
                        </Text>
                        <View
                          style={[
                            styles.statusTag,
                            { backgroundColor: sub.isActive ? 'rgba(0,229,153,0.12)' : 'rgba(142,154,168,0.12)' },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusTagText,
                              { color: sub.isActive ? '#00e599' : theme.text3 },
                            ]}
                          >
                            {sub.isActive ? 'Active' : 'Paused'}
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              {/* Compact Top vs Lowest Summary */}
              {subComparisons && (
                <View style={[styles.comparisonCard, { backgroundColor: theme.surface, borderColor: theme.line, marginTop: 18 }]}>
                  <Text style={[styles.comparisonTitle, { color: theme.text }]}>Quick compare</Text>
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                    <View style={[styles.miniStatBox, { backgroundColor: theme.surface2, borderColor: theme.line }]}>
                      <Text style={[styles.miniStatLabel, { color: theme.text3 }]}>Highest</Text>
                      <Text style={[styles.miniStatValue, { color: theme.text }]} numberOfLines={1}>
                        {subComparisons.highest.name}
                      </Text>
                      <Text style={[styles.miniStatSub, { color: '#00e599' }]}>
                        {formatDisplayCurrency(subComparisons.highest.amount, subComparisons.highest.currency)}/{subComparisons.highest.billingCycle}
                      </Text>
                    </View>

                    <View style={[styles.miniStatBox, { backgroundColor: theme.surface2, borderColor: theme.line }]}>
                      <Text style={[styles.miniStatLabel, { color: theme.text3 }]}>Lowest</Text>
                      <Text style={[styles.miniStatValue, { color: theme.text }]} numberOfLines={1}>
                        {subComparisons.lowest.name}
                      </Text>
                      <Text style={[styles.miniStatSub, { color: theme.text2 }]}>
                        {formatDisplayCurrency(subComparisons.lowest.amount, subComparisons.lowest.currency)}/{subComparisons.lowest.billingCycle}
                      </Text>
                    </View>
                  </View>
                </View>
              )}
            </View>
          )}

          {/* TAB 3: WARRANTIES */}
          {activeTab === 'Warranties' && (
            <View>
              <View style={styles.pageHeader}>
                <Text style={[styles.pageTitle, { color: theme.text }]}>Warranties</Text>
              </View>

              {/* Search Box */}
              <View style={[styles.searchBox, { backgroundColor: theme.surface, borderColor: theme.line }]}>
                <Icon name="search" size={18} color={theme.text3} />
                <TextInput
                  style={[styles.searchInput, { color: theme.text }]}
                  placeholder="Search item, brand, or serial..."
                  placeholderTextColor={theme.text3}
                  value={warrantyQuery}
                  onChangeText={setWarrantyQuery}
                  clearButtonMode="while-editing"
                />
              </View>

              {/* Filter Pills */}
              <View style={styles.filterPillsRow}>
                {(['All', 'Covered', 'Ending soon'] as const).map((mode) => (
                  <TouchableOpacity
                    key={mode}
                    style={[
                      styles.filterPill,
                      warrantyFilter === mode
                        ? { backgroundColor: theme.accent, borderColor: theme.accent }
                        : { backgroundColor: theme.surface, borderColor: theme.line },
                    ]}
                    onPress={() => setWarrantyFilter(mode)}
                  >
                    <Text
                      style={[
                        styles.filterPillText,
                        { color: warrantyFilter === mode ? theme.accentText : theme.text2 },
                      ]}
                    >
                      {mode}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Warranties List */}
              {visibleWarranties.length === 0 ? (
                <View style={[styles.emptyContainer, { borderColor: theme.line }]}>
                  <Text style={[styles.emptyTitle, { color: theme.text }]}>No warranties found</Text>
                  <Text style={[styles.emptySub, { color: theme.text2 }]}>
                    Tap + below to scan a receipt or add an item.
                  </Text>
                </View>
              ) : (
                <View style={{ gap: 12 }}>
                  {visibleWarranties.map((war) => {
                    const days = calculateDaysUntil(war.expiryDate);
                    const isExpiring = days >= 0 && days <= 30;
                    const isExpired = days < 0;

                    return (
                      <TouchableOpacity
                        key={war.id}
                        style={[styles.warCardClickable, { backgroundColor: theme.surface, borderColor: theme.line }]}
                        onPress={() => {
                          setSelectedWarranty(war);
                          setActiveModal('warDetail');
                        }}
                        activeOpacity={0.7}
                      >
                        <View style={styles.warCardHeader}>
                          <View style={[styles.warIconBadge, { backgroundColor: theme.surface2 }]}>
                            <Icon name="shield" size={18} color="#00e599" />
                          </View>
                          <View style={{ flex: 1, paddingHorizontal: 10 }}>
                            <Text style={[styles.warTitle, { color: theme.text }]} numberOfLines={1}>
                              {war.itemName}
                            </Text>
                            <Text style={[styles.warBrand, { color: theme.text2 }]}>
                              {war.brand && war.brand !== 'General' ? war.brand : 'Warranty'}
                              {war.price ? ` · ${formatDisplayCurrency(war.price, (war as any).currency)}` : ''}
                            </Text>
                          </View>
                          <View style={[styles.statusTag, { backgroundColor: isExpired ? 'rgba(239,68,68,0.12)' : isExpiring ? 'rgba(245,158,11,0.12)' : 'rgba(0,229,153,0.12)' }]}>
                            <Text style={[styles.statusTagText, { color: isExpired ? '#ef4444' : isExpiring ? theme.warning : '#00e599' }]}>
                              {isExpired ? 'Expired' : days === 0 ? 'Today' : `${days}d left`}
                            </Text>
                          </View>
                        </View>

                        {war.serialNumber ? (
                          <View style={[styles.warCardMetaRow, { borderTopColor: theme.line }]}>
                            <Text style={[styles.warSerialText, { color: theme.text3 }]} numberOfLines={1}>
                              Serial: {war.serialNumber}
                            </Text>
                            <Text style={[styles.warDetailsHint, { color: theme.text3 }]}>
                              Ends {formatHumanDate(war.expiryDate)}
                            </Text>
                          </View>
                        ) : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {/* TAB 4: INSIGHTS (Clean 2x2 Grid, Consistent Alignment & Plain Copy) */}
          {activeTab === 'Insights' && (
            <View>
              <View style={styles.pageHeader}>
                <Text style={[styles.pageTitle, { color: theme.text }]}>Insights</Text>
              </View>

              {/* Uniform 2x2 Summary Grid */}
              <View style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={[styles.analyticMiniCard, { backgroundColor: theme.surface, borderColor: theme.line }]}>
                    <Text style={[styles.metricLabel, { color: theme.text3 }]}>Monthly</Text>
                    <Text style={[styles.analyticMiniValue, { color: theme.text }]} numberOfLines={1}>
                      {displayAmount(monthlyTotal)}
                    </Text>
                    <Text style={[styles.metricSub, { color: theme.text2 }]}>
                      {subscriptions.filter((s) => s.isActive).length} active plan{subscriptions.filter((s) => s.isActive).length === 1 ? '' : 's'}
                    </Text>
                  </View>

                  <View style={[styles.analyticMiniCard, { backgroundColor: theme.surface, borderColor: theme.line }]}>
                    <Text style={[styles.metricLabel, { color: theme.text3 }]}>Yearly</Text>
                    <Text style={[styles.analyticMiniValue, { color: theme.text }]} numberOfLines={1}>
                      {displayAmount(annualTotal)}
                    </Text>
                    <Text style={[styles.metricSub, { color: theme.text2 }]}>
                      Estimated total
                    </Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={[styles.analyticMiniCard, { backgroundColor: theme.surface, borderColor: theme.line }]}>
                    <Text style={[styles.metricLabel, { color: theme.text3 }]}>Due in 30 days</Text>
                    <Text style={[styles.analyticMiniValue, { color: '#00e599' }]} numberOfLines={1}>
                      {displayAmount(next30DaysDueTotal)}
                    </Text>
                    <Text style={[styles.metricSub, { color: theme.text2 }]}>
                      {upcomingNext30Days.length} upcoming item{upcomingNext30Days.length === 1 ? '' : 's'}
                    </Text>
                  </View>

                  <View style={[styles.analyticMiniCard, { backgroundColor: theme.surface, borderColor: theme.line }]}>
                    <Text style={[styles.metricLabel, { color: theme.text3 }]}>Protected</Text>
                    <Text style={[styles.analyticMiniValue, { color: '#00e599' }]} numberOfLines={1}>
                      {displayAmount(totalHardwareValue)}
                    </Text>
                    <Text style={[styles.metricSub, { color: theme.text2 }]}>
                      {activeWarrantiesCount} active warrant{activeWarrantiesCount === 1 ? 'y' : 'ies'}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Category Spending */}
              <View style={[styles.analyticsCard, { backgroundColor: theme.surface, borderColor: theme.line, marginTop: 14 }]}>
                <Text style={[styles.sectionTitle, { color: theme.text, marginBottom: 14 }]}>
                  By category
                </Text>
                {categoryStats.length === 0 ? (
                  <Text style={{ color: theme.text2, fontSize: 13 }}>
                    Add a subscription to see spending by category.
                  </Text>
                ) : (
                  categoryStats.map((cat, idx) => (
                    <View
                      key={cat.name}
                      style={[
                        styles.catProgressRow,
                        idx === categoryStats.length - 1 && { marginBottom: 0 },
                      ]}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <Text style={[styles.catName, { color: theme.text }]}>{cat.name}</Text>
                        <Text style={[styles.catPct, { color: theme.text2 }]}>
                          {displayAmount(cat.amount)}/mo · {cat.pct}%
                        </Text>
                      </View>
                      <View style={[styles.catProgressBar, { backgroundColor: theme.soft }]}>
                        <View style={[styles.catProgressFill, { width: `${cat.pct}%`, backgroundColor: '#00e599' }]} />
                      </View>
                    </View>
                  ))
                )}
              </View>

              {/* Upcoming */}
              <View style={[styles.analyticsCard, { backgroundColor: theme.surface, borderColor: theme.line, marginTop: 14 }]}>
                <Text style={[styles.sectionTitle, { color: theme.text, marginBottom: 10 }]}>
                  Coming up
                </Text>

                {upcomingNext30Days.length === 0 ? (
                  <Text style={{ color: theme.text2, fontSize: 13 }}>
                    Nothing due in the next 30 days.
                  </Text>
                ) : (
                  <View>
                    {upcomingNext30Days.map((entry, idx) => {
                      const badgeText = formatRelativeDays(entry.daysUntil);
                      const badgeColor =
                        entry.daysUntil <= 0
                          ? '#ef4444'
                          : entry.daysUntil <= 7
                          ? theme.warning
                          : '#00e599';
                      return (
                        <TouchableOpacity
                          key={entry.id}
                          style={[
                            styles.upcomingRow,
                            { borderColor: theme.line },
                            idx === upcomingNext30Days.length - 1 && { borderBottomWidth: 0, paddingBottom: 0 },
                          ]}
                          onPress={() => {
                            if (entry.subscription) {
                              setSelectedSub(entry.subscription);
                              setActiveModal('subDetail');
                            } else if (entry.warranty) {
                              setSelectedWarranty(entry.warranty);
                              setActiveModal('warDetail');
                            }
                          }}
                          activeOpacity={0.75}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, paddingRight: 10 }}>
                            <Icon
                              name={entry.kind === 'subscription' ? 'card' : 'shield'}
                              size={15}
                              color={entry.kind === 'subscription' ? '#00e599' : theme.warning}
                            />
                            <Text style={[styles.upcomingName, { color: theme.text }]} numberOfLines={1}>
                              {entry.title}
                            </Text>
                          </View>
                          <Text style={[styles.upcomingDate, { color: badgeColor, fontWeight: '600' }]}>
                            {badgeText} · {formatHumanDate(entry.date)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>
            </View>
          )}
        </ScrollView>
      )}

      {/* FLOATING GLASS BOTTOM NAVIGATION BAR */}
      <View
        style={[
          styles.bottomNavContainer,
          {
            bottom: bottomBarPadding,
            left: Math.max(14, (width - 440) / 2),
            right: Math.max(14, (width - 440) / 2),
          },
        ]}
      >
        <View style={[styles.bottomNavBar, { backgroundColor: theme.surface, borderColor: theme.line }]}>
          <TouchableOpacity style={styles.navItem} onPress={() => setActiveTab('Home')} activeOpacity={0.7}>
            <Icon name="home" size={20} color={activeTab === 'Home' ? theme.text : theme.text3} />
            <Text style={[styles.navLabel, { color: activeTab === 'Home' ? theme.text : theme.text3 }]}>Home</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.navItem} onPress={() => setActiveTab('Subscriptions')} activeOpacity={0.7}>
            <Icon name="card" size={20} color={activeTab === 'Subscriptions' ? theme.text : theme.text3} />
            <Text style={[styles.navLabel, { color: activeTab === 'Subscriptions' ? theme.text : theme.text3 }]}>
              Subscriptions
            </Text>
          </TouchableOpacity>

          {/* Elevated Center Plus FAB */}
          <View style={styles.fabWrapper}>
            <TouchableOpacity
              style={[styles.centerFab, { backgroundColor: theme.accent, borderColor: theme.bg }]}
              onPress={() => handleOpenAddModal()}
              activeOpacity={0.8}
            >
              <Icon name="plus" size={22} color={theme.accentText} />
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.navItem} onPress={() => setActiveTab('Warranties')} activeOpacity={0.7}>
            <Icon name="shield" size={20} color={activeTab === 'Warranties' ? theme.text : theme.text3} />
            <Text style={[styles.navLabel, { color: activeTab === 'Warranties' ? theme.text : theme.text3 }]}>
              Warranties
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.navItem} onPress={() => setActiveTab('Insights')} activeOpacity={0.7}>
            <Icon name="chart" size={20} color={activeTab === 'Insights' ? theme.text : theme.text3} />
            <Text style={[styles.navLabel, { color: activeTab === 'Insights' ? theme.text : theme.text3 }]}>
              Insights
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ========================================================================= */}
      {/* MODAL 1: PLUS (+) ADD FLOW                                                */}
      {/* ========================================================================= */}
      <AppSheet
        visible={activeModal === 'add'}
        onClose={() => {
          setEditingItemId(null);
          setActiveModal(null);
        }}
        title={
          editingItemId
            ? `Edit ${addType === 'subscription' ? 'subscription' : 'warranty'}`
            : addFlowStep === 'category'
            ? 'Add item'
            : addFlowStep === 'method'
            ? `Add ${addType === 'subscription' ? 'subscription' : 'warranty'}`
            : 'Check details'
        }
        subtitle={
          editingItemId
            ? 'Update details below'
            : addFlowStep === 'category'
            ? 'Choose what to track'
            : addFlowStep === 'method'
            ? 'Choose how to add it'
            : 'Make sure everything looks right'
        }
        onBack={
          addFlowStep !== 'category' && !editingItemId
            ? () => setAddFlowStep(addFlowStep === 'review' ? 'method' : 'category')
            : undefined
        }
        theme={theme}
        maxHeight={Math.min(height * 0.9, 740)}
        bottomInset={insets.bottom}
        keyboardAvoiding
        overlayDialog={dialog}
        onDismissDialog={closeDialog}
      >

            <ScrollView contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled" {...noScrollProps}>
              {/* STEP 1: CHOOSE CATEGORY (Subscription vs Warranty) */}
              {addFlowStep === 'category' && (
                <View style={{ gap: 14 }}>
                  <TouchableOpacity
                    style={[styles.flowChoiceCard, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                    onPress={() => {
                      setAddType('subscription');
                      if (addMethod === 'manual') {
                        setAddFlowStep('review');
                      } else {
                        setAddFlowStep('method');
                      }
                    }}
                    activeOpacity={0.7}
                  >
                    <View style={styles.flowChoiceIcon}>
                      <Icon name="card" size={24} color="#00e599" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.flowChoiceTitle, { color: theme.text }]}>Subscription</Text>
                      <Text style={[styles.flowChoiceSub, { color: theme.text2 }]}>
                        Streaming, apps, gym, internet, and recurring bills
                      </Text>
                    </View>
                    <Icon name="chevron" size={18} color={theme.text3} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.flowChoiceCard, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                    onPress={() => {
                      setAddType('warranty');
                      if (addMethod === 'manual') {
                        setAddFlowStep('review');
                      } else {
                        setAddFlowStep('method');
                      }
                    }}
                    activeOpacity={0.7}
                  >
                    <View style={styles.flowChoiceIcon}>
                      <Icon name="shield" size={24} color="#00e599" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.flowChoiceTitle, { color: theme.text }]}>Warranty</Text>
                      <Text style={[styles.flowChoiceSub, { color: theme.text2 }]}>
                        Electronics, appliances, and purchase receipts
                      </Text>
                    </View>
                    <Icon name="chevron" size={18} color={theme.text3} />
                  </TouchableOpacity>
                </View>
              )}

              {/* STEP 2: CHOOSE METHOD (Scan Document vs Manual Input) */}
              {addFlowStep === 'method' && (
                isScanning ? (
                  <View style={[styles.scanningHudContainer, { backgroundColor: theme.surface2, borderColor: theme.line }]}>
                    <View style={styles.scanningPulseRing}>
                      <ActivityIndicator size="large" color="#00e599" />
                    </View>

                    <Text style={[styles.scanningHudTitle, { color: theme.text }]}>
                      Reading receipt...
                    </Text>
                    <Text style={[styles.scanningHudStatus, { color: '#00e599' }]}>
                      {scanStatus}
                    </Text>

                    {/* Step-by-Step Progress Pipeline */}
                    <View style={styles.scanningStepsRow}>
                      <View style={[styles.scanningStepBadge, scanStageIndex >= 1 && styles.scanningStepBadgeActive]}>
                        <Text style={[styles.scanningStepBadgeText, scanStageIndex >= 1 && styles.scanningStepBadgeTextActive]}>
                          1. Photo
                        </Text>
                      </View>
                      <View style={[styles.scanningStepDivider, scanStageIndex >= 3 && styles.scanningStepDividerActive]} />
                      <View style={[styles.scanningStepBadge, scanStageIndex >= 3 && styles.scanningStepBadgeActive]}>
                        <Text style={[styles.scanningStepBadgeText, scanStageIndex >= 3 && styles.scanningStepBadgeTextActive]}>
                          2. Reading
                        </Text>
                      </View>
                      <View style={[styles.scanningStepDivider, scanStageIndex >= 4 && styles.scanningStepDividerActive]} />
                      <View style={[styles.scanningStepBadge, scanStageIndex >= 4 && styles.scanningStepBadgeActive]}>
                        <Text style={[styles.scanningStepBadgeText, scanStageIndex >= 4 && styles.scanningStepBadgeTextActive]}>
                          3. Details
                        </Text>
                      </View>
                    </View>

                    <Text style={[styles.scanningHudTip, { color: theme.text3 }]}>
                      Hold the receipt flat in good light.
                    </Text>
                  </View>
                ) : (
                  <View style={{ gap: 14 }}>
                    <TouchableOpacity
                      style={[styles.flowChoiceCard, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                      onPress={() => handleStartScan('camera')}
                      activeOpacity={0.7}
                    >
                      <View style={styles.flowChoiceIcon}>
                        <Icon name="camera" size={24} color="#00e599" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.flowChoiceTitle, { color: theme.text }]}>Take photo</Text>
                        <Text style={[styles.flowChoiceSub, { color: theme.text2 }]}>
                          Snap a paper receipt
                        </Text>
                      </View>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.flowChoiceCard, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                      onPress={() => handleStartScan('gallery')}
                      activeOpacity={0.7}
                    >
                      <View style={styles.flowChoiceIcon}>
                        <Icon name="file" size={24} color="#00e599" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.flowChoiceTitle, { color: theme.text }]}>Choose from photos</Text>
                        <Text style={[styles.flowChoiceSub, { color: theme.text2 }]}>
                          Pick an image or screenshot
                        </Text>
                      </View>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.flowChoiceCard, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                      onPress={() => handleStartScan('pdf')}
                      activeOpacity={0.7}
                    >
                      <View style={styles.flowChoiceIcon}>
                        <Icon name="file" size={24} color="#f87171" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.flowChoiceTitle, { color: theme.text }]}>Upload PDF</Text>
                        <Text style={[styles.flowChoiceSub, { color: theme.text2 }]}>
                          Choose a receipt or invoice file
                        </Text>
                      </View>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.flowChoiceCard, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                      onPress={() => {
                        setAddMethod('manual');
                        setAddFlowStep('review');
                      }}
                      activeOpacity={0.7}
                    >
                      <View style={styles.flowChoiceIcon}>
                        <Icon name="file" size={24} color={theme.text} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.flowChoiceTitle, { color: theme.text }]}>Enter manually</Text>
                        <Text style={[styles.flowChoiceSub, { color: theme.text2 }]}>
                          Type the details yourself
                        </Text>
                      </View>
                    </TouchableOpacity>
                  </View>
                )
              )}

              {/* STEP 3: REVIEW / EDIT & CONFIRMATION FORM */}
              {addFlowStep === 'review' && !isScanning && (
                <View style={{ gap: 14 }}>
                  {scannedData && (
                    <View
                      style={[
                        styles.scanSuccessBanner,
                        scannedData.ocrSucceeded === false
                          ? { backgroundColor: 'rgba(245,158,11,0.12)', borderColor: '#f59e0b' }
                          : { backgroundColor: 'rgba(0,229,153,0.12)', borderColor: '#00e599' },
                      ]}
                    >
                      <Icon
                        name={scannedData.ocrSucceeded === false ? 'file' : 'check'}
                        size={16}
                        color={scannedData.ocrSucceeded === false ? '#f59e0b' : '#00e599'}
                      />
                      <Text style={[styles.scanSuccessText, { color: theme.text }]}>
                        {scannedData.ocrSucceeded === false
                          ? 'Receipt attached. Fill in the details below.'
                          : 'Details filled in. Check everything looks right.'}
                      </Text>
                    </View>
                  )}

                  {scannedData?.imageUri ? (
                    <View style={[styles.scannedImageThumbCard, { backgroundColor: theme.surface2, borderColor: theme.line }]}>
                      {scannedData.fileType === 'pdf' ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 14 }}>
                          <View style={{ width: 42, height: 42, borderRadius: 10, backgroundColor: 'rgba(239, 68, 68, 0.15)', justifyContent: 'center', alignItems: 'center' }}>
                            <Icon name="file" size={22} color="#ef4444" />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 14, fontWeight: '700', color: theme.text }} numberOfLines={1}>
                              {scannedData.fileName || 'Invoice_Document.pdf'}
                            </Text>
                            <Text style={{ fontSize: 12, color: '#00e599', marginTop: 2 }}>
                              PDF Document Scanned & Details Extracted
                            </Text>
                          </View>
                        </View>
                      ) : (
                        <>
                          <Image
                            source={{ uri: scannedData.imageUri }}
                            style={styles.scannedImageThumb}
                            resizeMode="contain"
                          />
                          <Text style={[styles.scannedImageThumbHint, { color: theme.text3 }]}>
                            Receipt Photo
                          </Text>
                        </>
                      )}
                    </View>
                  ) : null}

                  {/* Field: Name */}
                  <View>
                    <Text style={[styles.inputLabel, { color: theme.text2 }]}>
                      {addType === 'subscription' ? 'Name' : 'Item name'}
                    </Text>
                    <TextInput
                      style={[styles.formInput, { backgroundColor: theme.surface2, color: theme.text, borderColor: theme.line }]}
                      placeholder={addType === 'subscription' ? 'e.g. Netflix, Spotify, Gym' : 'e.g. MacBook Pro, Headphones'}
                      placeholderTextColor={theme.text3}
                      value={formName}
                      onChangeText={setFormName}
                    />
                  </View>

                  {/* Field: Brand (For Warranty) */}
                  {addType === 'warranty' && (
                    <View>
                      <Text style={[styles.inputLabel, { color: theme.text2 }]}>Brand</Text>
                      <TextInput
                        style={[styles.formInput, { backgroundColor: theme.surface2, color: theme.text, borderColor: theme.line }]}
                        placeholder="e.g. Apple, Sony, Samsung"
                        placeholderTextColor={theme.text3}
                        value={formBrand}
                        onChangeText={setFormBrand}
                      />
                    </View>
                  )}

                  {/* Field: Price / Amount */}
                  <View>
                    <Text style={[styles.inputLabel, { color: theme.text2 }]}>Price</Text>
                    <TextInput
                      style={[styles.formInput, { backgroundColor: theme.surface2, color: theme.text, borderColor: theme.line }]}
                      placeholder="0.00"
                      placeholderTextColor={theme.text3}
                      keyboardType="decimal-pad"
                      value={formAmount}
                      onChangeText={setFormAmount}
                    />
                  </View>

                  {/* Subscription Fields: Category & Cycle */}
                  {addType === 'subscription' && (
                    <>
                      <View>
                        <Text style={[styles.inputLabel, { color: theme.text2 }]}>Billing Cycle</Text>
                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                          {(['weekly', 'monthly', 'quarterly', 'yearly'] as const).map((c) => (
                            <TouchableOpacity
                              key={c}
                              style={[
                                styles.cyclePill,
                                formCycle === c
                                  ? { backgroundColor: theme.accent, borderColor: theme.accent }
                                  : { backgroundColor: theme.surface2, borderColor: theme.line },
                              ]}
                              onPress={() => setFormCycle(c)}
                            >
                              <Text
                                style={[
                                  styles.cyclePillText,
                                  { color: formCycle === c ? theme.accentText : theme.text2 },
                                ]}
                              >
                                {c}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>

                      <View>
                        <Text style={[styles.inputLabel, { color: theme.text2 }]}>Category</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                          {(['Work', 'Entertainment', 'Storage', 'Utilities', 'Fitness', 'Learning', 'Other'] as const).map((cat) => (
                            <TouchableOpacity
                              key={cat}
                              style={[
                                styles.cyclePill,
                                { flex: undefined, paddingHorizontal: 12 },
                                formCategory === cat
                                  ? { backgroundColor: theme.accent, borderColor: theme.accent }
                                  : { backgroundColor: theme.surface2, borderColor: theme.line },
                              ]}
                              onPress={() => setFormCategory(cat)}
                            >
                              <Text
                                style={[
                                  styles.cyclePillText,
                                  { color: formCategory === cat ? theme.accentText : theme.text2 },
                                ]}
                              >
                                {cat}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>

                      <DatePickerField
                        label="Next bill date"
                        value={formDate}
                        onChange={setFormDate}
                        theme={theme}
                        presets={[
                          { label: 'Today', isoDate: formatLocalIsoDate(new Date()) },
                          {
                            label: '+1 wk',
                            isoDate: advanceBillingDate(formatLocalIsoDate(new Date()), 'weekly', new Date()),
                          },
                          {
                            label: '+1 mo',
                            isoDate: advanceBillingDate(formatLocalIsoDate(new Date()), 'monthly', new Date()),
                          },
                          {
                            label: '+1 yr',
                            isoDate: advanceBillingDate(formatLocalIsoDate(new Date()), 'yearly', new Date()),
                          },
                        ]}
                      />

                      <View>
                        <Text style={[styles.inputLabel, { color: theme.text2 }]}>Remind me</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                          {([
                            { label: 'Same day', days: 0 },
                            { label: '1d before', days: 1 },
                            { label: '3d before', days: 3 },
                            { label: '5d before', days: 5 },
                            { label: '7d before', days: 7 },
                          ] as const).map((opt) => (
                            <TouchableOpacity
                              key={opt.days}
                              style={[
                                styles.cyclePill,
                                { flex: undefined, paddingHorizontal: 10 },
                                formReminderDays === opt.days
                                  ? { backgroundColor: theme.accent, borderColor: theme.accent }
                                  : { backgroundColor: theme.surface2, borderColor: theme.line },
                              ]}
                              onPress={() => setFormReminderDays(opt.days)}
                            >
                              <Text
                                style={[
                                  styles.cyclePillText,
                                  { color: formReminderDays === opt.days ? theme.accentText : theme.text2 },
                                ]}
                              >
                                {opt.label}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    </>
                  )}

                  {/* Warranty Fields: Serial & Expiry */}
                  {addType === 'warranty' && (
                    <>
                      <View>
                        <Text style={[styles.inputLabel, { color: theme.text2 }]}>Serial number (optional)</Text>
                        <TextInput
                          style={[styles.formInput, { backgroundColor: theme.surface2, color: theme.text, borderColor: theme.line }]}
                          placeholder="e.g. SN-89241940"
                          placeholderTextColor={theme.text3}
                          value={formSerial}
                          onChangeText={setFormSerial}
                        />
                      </View>

                      <DatePickerField
                        label="Purchase date"
                        value={formDate}
                        onChange={setFormDate}
                        theme={theme}
                        presets={(() => {
                          const today = new Date();
                          const monthAgo = new Date(today.getFullYear(), today.getMonth() - 1, today.getDate());
                          return [
                            { label: 'Today', isoDate: formatLocalIsoDate(today) },
                            { label: '1 mo ago', isoDate: formatLocalIsoDate(monthAgo) },
                          ];
                        })()}
                      />

                      <DatePickerField
                        label="Warranty ends"
                        value={formExpiryDate}
                        onChange={setFormExpiryDate}
                        theme={theme}
                        presets={(() => {
                          const base = parseLocalDate(formDate, 0, 0) || new Date();
                          const addMonths = (m: number) =>
                            formatLocalIsoDate(new Date(base.getFullYear(), base.getMonth() + m, base.getDate()));
                          return [
                            { label: '+6 mo', isoDate: addMonths(6) },
                            { label: '+1 yr', isoDate: addMonths(12) },
                            { label: '+2 yr', isoDate: addMonths(24) },
                            { label: '+3 yr', isoDate: addMonths(36) },
                          ];
                        })()}
                      />
                    </>
                  )}

                  {/* Reminder Alert Time (Shared for Subscriptions & Warranties) */}
                  <View>
                    <Text style={[styles.inputLabel, { color: theme.text2 }]}>
                      Reminder time
                    </Text>
                    <TextInput
                      style={[styles.formInput, { backgroundColor: theme.surface2, color: theme.text, borderColor: theme.line }]}
                      placeholder="09:00"
                      placeholderTextColor={theme.text3}
                      value={formReminderTime}
                      onChangeText={setFormReminderTime}
                    />
                    <View style={{ flexDirection: 'row', gap: 6, marginTop: 8 }}>
                      {(['08:00', '09:00', '12:00', '18:00'] as const).map((preset) => (
                        <TouchableOpacity
                          key={preset}
                          style={[
                            styles.cyclePill,
                            formReminderTime === preset
                              ? { backgroundColor: theme.accent, borderColor: theme.accent }
                              : { backgroundColor: theme.surface2, borderColor: theme.line },
                          ]}
                          onPress={() => setFormReminderTime(preset)}
                        >
                          <Text
                            style={[
                              styles.cyclePillText,
                              { color: formReminderTime === preset ? theme.accentText : theme.text2 },
                            ]}
                          >
                            {preset}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    {addType === 'warranty' && (
                      <Text style={{ fontSize: 12, color: theme.text3, marginTop: 6 }}>
                        We&apos;ll remind you 30, 7, and 1 day before it ends.
                      </Text>
                    )}
                  </View>

                  {/* Confirmation Button */}
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: theme.accent, marginTop: 10 }, isSavingRecord && { opacity: 0.75 }]}
                    onPress={handleConfirmAndSaveItem}
                    disabled={isSavingRecord}
                  >
                    {isSavingRecord ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <ActivityIndicator size="small" color={theme.accentText} />
                        <Text style={[styles.primaryBtnText, { color: theme.accentText }]}>
                          Saving...
                        </Text>
                      </View>
                    ) : (
                      <Text style={[styles.primaryBtnText, { color: theme.accentText }]}>
                        {editingItemId
                          ? 'Save changes'
                          : `Save ${addType === 'subscription' ? 'subscription' : 'warranty'}`}
                      </Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>
      </AppSheet>

      {/* ========================================================================= */}
      {/* MODAL 2: WARRANTY DETAILS SHEET (Clickable view, record & reminders)      */}
      {/* ========================================================================= */}
      <AppSheet
        visible={activeModal === 'warDetail' && selectedWarranty !== null}
        onClose={() => setActiveModal(null)}
        title={selectedWarranty?.itemName || 'Warranty'}
        subtitle={
          selectedWarranty?.brand && selectedWarranty.brand !== 'General'
            ? selectedWarranty.brand
            : 'Warranty'
        }
        theme={theme}
        maxHeight={Math.min(height * 0.88, 620)}
        bottomInset={insets.bottom}
        overlayDialog={dialog}
        onDismissDialog={closeDialog}
      >
            {selectedWarranty && (
                <ScrollView contentContainerStyle={{ padding: 20 }} {...noScrollProps}>
                  {/* Status Banner */}
                  <View style={[styles.warDetailStatusBox, { backgroundColor: theme.surface2, borderColor: theme.line }]}>
                    <Icon name="shield" size={24} color="#00e599" />
                    <View style={{ flex: 1, paddingLeft: 10 }}>
                      <Text style={[styles.warDetailStatusTitle, { color: theme.text }]}>
                        {calculateDaysUntil(selectedWarranty.expiryDate) >= 0 ? 'Covered' : 'Expired'}
                      </Text>
                      <Text style={[styles.warDetailStatusSub, { color: theme.text2 }]}>
                        {calculateDaysUntil(selectedWarranty.expiryDate) >= 0
                          ? `Ends ${formatHumanDate(selectedWarranty.expiryDate)} (${calculateDaysUntil(selectedWarranty.expiryDate)}d left)`
                          : `Ended ${formatHumanDate(selectedWarranty.expiryDate)}`}
                      </Text>
                    </View>
                  </View>

                  {/* Serial Number & Copy Button (only when present) */}
                  {selectedWarranty.serialNumber ? (
                    <View style={[styles.warDetailRow, { backgroundColor: theme.surface2, borderColor: theme.line, marginTop: 14 }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.warDetailLabel, { color: theme.text3 }]}>Serial number</Text>
                        <Text style={[styles.warDetailSerial, { color: theme.text }]}>{selectedWarranty.serialNumber}</Text>
                      </View>
                      <TouchableOpacity
                        style={[styles.copyChipBtn, { backgroundColor: theme.surface }]}
                        onPress={() => copySerial(selectedWarranty.serialNumber)}
                      >
                        <Icon name={copiedSerial === selectedWarranty.serialNumber ? 'check' : 'copy'} size={14} color="#00e599" />
                        <Text style={[styles.copyChipText, { color: theme.text }]}>
                          {copiedSerial === selectedWarranty.serialNumber ? 'Copied' : 'Copy'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}

                  {/* Details Grid */}
                  <View style={[styles.warGridBox, { backgroundColor: theme.surface2, borderColor: theme.line, marginTop: 12 }]}>
                    <View style={styles.warGridRow}>
                      <Text style={[styles.warGridLabel, { color: theme.text2 }]}>Brand</Text>
                      <Text style={[styles.warGridValue, { color: theme.text }]}>{selectedWarranty.brand || 'General'}</Text>
                    </View>
                    <View style={styles.warGridRow}>
                      <Text style={[styles.warGridLabel, { color: theme.text2 }]}>Purchased</Text>
                      <Text style={[styles.warGridValue, { color: theme.text }]}>{formatHumanDate(selectedWarranty.purchaseDate)}</Text>
                    </View>
                    <View style={styles.warGridRow}>
                      <Text style={[styles.warGridLabel, { color: theme.text2 }]}>Expires</Text>
                      <Text style={[styles.warGridValue, { color: theme.text }]}>{formatHumanDate(selectedWarranty.expiryDate)}</Text>
                    </View>
                    <View style={styles.warGridRow}>
                      <Text style={[styles.warGridLabel, { color: theme.text2 }]}>Price</Text>
                      <Text style={[styles.warGridValue, { color: '#00e599' }]}>
                        {selectedWarranty.price ? formatDisplayCurrency(selectedWarranty.price, (selectedWarranty as any).currency) : 'Not added'}
                      </Text>
                    </View>
                  </View>

                  {/* Receipt Preview (handles both Images & PDFs cleanly) */}
                  {selectedWarranty.receiptUrl ? (
                    <View style={[styles.receiptPreviewBox, { backgroundColor: theme.surface2, borderColor: theme.line, marginTop: 12 }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Icon name="file" size={16} color="#00e599" />
                          <Text style={[styles.warGridLabel, { color: theme.text, fontWeight: '700' }]}>Receipt</Text>
                        </View>
                        {(selectedWarranty.receiptUrl.startsWith('http://') || selectedWarranty.receiptUrl.startsWith('https://')) && (
                          <TouchableOpacity onPress={() => Linking.openURL(selectedWarranty.receiptUrl!).catch(() => {})}>
                            <Text style={{ fontSize: 12, fontWeight: '600', color: '#00e599' }}>Open</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                      {selectedWarranty.receiptUrl.toLowerCase().split('?')[0].endsWith('.pdf') ? (
                        <TouchableOpacity
                          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}
                          onPress={() => handleShareWarrantyClaim(selectedWarranty)}
                          activeOpacity={0.75}
                        >
                          <View style={{ width: 42, height: 42, borderRadius: 10, backgroundColor: 'rgba(239, 68, 68, 0.14)', justifyContent: 'center', alignItems: 'center' }}>
                            <Icon name="file" size={20} color="#ef4444" />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 14, fontWeight: '600', color: theme.text }}>PDF receipt attached</Text>
                            <Text style={{ fontSize: 12, color: theme.text2, marginTop: 2 }}>Tap to open or share</Text>
                          </View>
                          <Icon name="chevron" size={16} color={theme.text3} />
                        </TouchableOpacity>
                      ) : (
                        <Image
                          source={{ uri: selectedWarranty.receiptUrl }}
                          style={{ width: '100%', height: 160, borderRadius: 10 }}
                          resizeMode="cover"
                        />
                      )}
                    </View>
                  ) : null}

                  {/* Live Reminders Status */}
                  <View style={[styles.reminderNoticeBox, { backgroundColor: theme.surface2, borderColor: theme.line, marginTop: 12, flexDirection: 'column', alignItems: 'stretch', gap: 10 }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Icon name="bell" size={16} color={itemScheduledDates.length > 0 ? '#00e599' : theme.warning} />
                      <Text style={[styles.reminderNoticeText, { color: theme.text2 }]}>
                        {!notifPermission.granted
                          ? 'Turn on notifications to receive alerts.'
                          : itemScheduledDates.length > 0
                          ? `Next reminder: ${formatScheduledDateLabel(itemScheduledDates[0])}`
                          : 'No upcoming reminders set.'}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.miniActionBtn, { backgroundColor: 'rgba(0,229,153,0.14)', borderColor: '#00e599' }]}
                      onPress={async () => {
                        const perm = await notificationService.requestPermissions();
                        setNotifPermission(perm);
                        if (!perm.granted) {
                          handleRequestNotificationPermission();
                          return;
                        }
                        await notificationService.scheduleSnoozeReminder({
                          title: `🛡️ Warranty Reminder: ${selectedWarranty.itemName}`,
                          body: `Coverage ends ${formatHumanDate(selectedWarranty.expiryDate)}.`,
                          delayMinutes: 15,
                          itemId: selectedWarranty.id,
                          itemType: 'warranty',
                          milestoneKey: `war_${selectedWarranty.id}_manual_snooze`,
                          userId: authUser?.id,
                        });
                        await refreshAlarmStats();
                        showToast('Reminder set for 15 minutes');
                      }}
                    >
                      <Text style={[styles.miniActionBtnText, { color: '#00e599' }]}>Remind me in 15m</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Edit & Share Actions */}
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
                    <TouchableOpacity
                      style={[styles.secondaryBtn, { flex: 1, backgroundColor: theme.surface2, borderColor: theme.line }]}
                      onPress={() => handleOpenEditWarranty(selectedWarranty)}
                    >
                      <Icon name="file" size={15} color={theme.text} />
                      <Text style={[styles.secondaryBtnText, { color: theme.text, marginLeft: 6 }]}>Edit</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.secondaryBtn, { flex: 1, backgroundColor: 'rgba(0,229,153,0.12)', borderColor: '#00e599' }]}
                      onPress={() => handleShareWarrantyClaim(selectedWarranty)}
                    >
                      <Icon name="download" size={15} color="#00e599" />
                      <Text style={[styles.secondaryBtnText, { color: '#00e599', marginLeft: 6 }]}>Share</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Delete Option */}
                  <TouchableOpacity
                    style={[styles.deleteBtn, { marginTop: 12 }, isDeletingRecord && { opacity: 0.6 }]}
                    disabled={isDeletingRecord}
                    onPress={() => {
                      showDialog({
                        title: 'Delete warranty?',
                        message: 'Remove this warranty record and its saved receipt?',
                        tone: 'danger',
                        icon: 'trash',
                        actions: [
                          { label: 'Cancel', variant: 'secondary' },
                          {
                            label: 'Delete',
                            variant: 'danger',
                            onPress: () => handleDeleteWarranty(selectedWarranty.id),
                          },
                        ],
                      });
                    }}
                  >
                    {isDeletingRecord ? (
                      <ActivityIndicator size="small" color="#ef4444" />
                    ) : (
                      <>
                        <Icon name="trash" size={16} color="#ef4444" />
                        <Text style={[styles.deleteBtnText, { color: '#ef4444', marginLeft: 8 }]}>Delete warranty</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </ScrollView>
            )}
      </AppSheet>

      {/* ========================================================================= */}
      {/* MODAL 3: SUBSCRIPTION DETAIL SHEET                                        */}
      {/* ========================================================================= */}
      <AppSheet
        visible={activeModal === 'subDetail' && selectedSub !== null}
        onClose={() => setActiveModal(null)}
        title={selectedSub?.name || 'Subscription'}
        subtitle={
          selectedSub
            ? `${selectedSub.category} · Next bill ${formatHumanDate(selectedSub.nextBillingDate)}`
            : undefined
        }
        theme={theme}
        maxHeight={Math.min(height * 0.88, 620)}
        bottomInset={insets.bottom}
        overlayDialog={dialog}
        onDismissDialog={closeDialog}
      >
            {selectedSub && (
                <ScrollView contentContainerStyle={{ padding: 20 }} {...noScrollProps}>
                  <View style={{ flexDirection: 'row', gap: 12, marginTop: 4 }}>
                    <View style={[styles.detailCostBox, { backgroundColor: theme.surface2, borderColor: theme.line }]}>
                      <Text style={[styles.detailCostLabel, { color: theme.text2 }]}>Monthly</Text>
                      <Text style={[styles.detailCostValue, { color: theme.text }]}>
                        {displayAmount(
                          toMonthlyCost(selectedSub.amount, selectedSub.billingCycle),
                          selectedSub.currency
                        )}
                      </Text>
                    </View>

                    <View style={[styles.detailCostBox, { backgroundColor: theme.surface2, borderColor: theme.line }]}>
                      <Text style={[styles.detailCostLabel, { color: theme.text2 }]}>Yearly</Text>
                      <Text style={[styles.detailCostValue, { color: theme.text }]}>
                        {displayAmount(
                          toYearlyCost(selectedSub.amount, selectedSub.billingCycle),
                          selectedSub.currency
                        )}
                      </Text>
                    </View>
                  </View>

                  {/* Live Reminders Status for Subscription */}
                  <View style={[styles.reminderNoticeBox, { backgroundColor: theme.surface2, borderColor: theme.line, marginTop: 14, flexDirection: 'column', alignItems: 'stretch', gap: 10 }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Icon name="bell" size={16} color={itemScheduledDates.length > 0 ? '#00e599' : theme.text3} />
                      <Text style={[styles.reminderNoticeText, { color: theme.text2 }]}>
                        {!selectedSub.isActive
                          ? 'Paused — reminders muted.'
                          : !notifPermission.granted
                          ? 'Turn on notifications to receive billing alerts.'
                          : itemScheduledDates.length > 0
                          ? `Next reminder: ${formatScheduledDateLabel(itemScheduledDates[0])}`
                          : 'No upcoming reminders set.'}
                      </Text>
                    </View>
                    {selectedSub.isActive && (
                      <TouchableOpacity
                        style={[styles.miniActionBtn, { backgroundColor: 'rgba(0,229,153,0.14)', borderColor: '#00e599' }]}
                        onPress={async () => {
                          const perm = await notificationService.requestPermissions();
                          setNotifPermission(perm);
                          if (!perm.granted) {
                            handleRequestNotificationPermission();
                            return;
                          }
                          await notificationService.scheduleSnoozeReminder({
                            title: `💳 Billing Reminder: ${selectedSub.name}`,
                            body: `${formatDisplayCurrency(selectedSub.amount, selectedSub.currency)}/${selectedSub.billingCycle} due ${formatHumanDate(selectedSub.nextBillingDate)}.`,
                            delayMinutes: 15,
                            itemId: selectedSub.id,
                            itemType: 'subscription',
                            milestoneKey: `sub_${selectedSub.id}_manual_snooze`,
                            userId: authUser?.id,
                          });
                          await refreshAlarmStats();
                          showToast('Reminder set for 15 minutes');
                        }}
                      >
                        <Text style={[styles.miniActionBtnText, { color: '#00e599' }]}>Remind me in 15m</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  <View style={{ gap: 10, marginTop: 18 }}>
                    {selectedSub.isActive && (
                      <TouchableOpacity
                        style={[styles.primaryBtn, { backgroundColor: theme.accent, height: 44, borderRadius: 12 }]}
                        onPress={() => handleMarkSubscriptionPaid(selectedSub)}
                      >
                        <Text style={[styles.secondaryBtnText, { color: theme.accentText, fontWeight: '700' }]}>
                          Mark as paid
                        </Text>
                      </TouchableOpacity>
                    )}

                    <TouchableOpacity
                      style={[styles.secondaryBtn, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                      onPress={() => handleOpenEditSubscription(selectedSub)}
                    >
                      <Icon name="file" size={16} color={theme.text} />
                      <Text style={[styles.secondaryBtnText, { color: theme.text, marginLeft: 8 }]}>
                        Edit subscription
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.secondaryBtn,
                        { backgroundColor: selectedSub.isActive ? theme.surface2 : theme.accent, borderColor: theme.line },
                      ]}
                      onPress={() => handleTogglePause(selectedSub)}
                    >
                      <Icon name="pause" size={16} color={selectedSub.isActive ? theme.text : theme.accentText} />
                      <Text style={[styles.secondaryBtnText, { color: selectedSub.isActive ? theme.text : theme.accentText, marginLeft: 8 }]}>
                        {selectedSub.isActive ? 'Pause' : 'Resume'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.deleteBtn, { marginTop: 2 }, isDeletingRecord && { opacity: 0.6 }]}
                      disabled={isDeletingRecord}
                      onPress={() => {
                        showDialog({
                          title: 'Delete subscription?',
                          message: 'Remove this subscription and its scheduled reminders?',
                          tone: 'danger',
                          icon: 'trash',
                          actions: [
                            { label: 'Cancel', variant: 'secondary' },
                            {
                              label: 'Delete',
                              variant: 'danger',
                              onPress: () => handleDeleteSubscription(selectedSub.id),
                            },
                          ],
                        });
                      }}
                    >
                      {isDeletingRecord ? (
                        <ActivityIndicator size="small" color="#ef4444" />
                      ) : (
                        <>
                          <Icon name="trash" size={16} color="#ef4444" />
                          <Text style={[styles.deleteBtnText, { color: '#ef4444', marginLeft: 8 }]}>Delete subscription</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </ScrollView>
            )}
      </AppSheet>

      {/* ========================================================================= */}
      {/* MODAL 4: NOTIFICATIONS SHEET                                              */}
      {/* ========================================================================= */}
      <AppSheet
        visible={activeModal === 'notifications'}
        onClose={() => setActiveModal(null)}
        title="Notifications"
        subtitle={
          unreadCount > 0
            ? `${unreadCount} unread alert${unreadCount > 1 ? 's' : ''}`
            : 'All caught up'
        }
        theme={theme}
        maxHeight={Math.min(height * 0.88, 620)}
        bottomInset={insets.bottom}
        overlayDialog={dialog}
        onDismissDialog={closeDialog}
      >

            <ScrollView contentContainerStyle={{ padding: 20 }} {...noScrollProps}>
              <View style={[styles.reminderNoticeBox, { backgroundColor: theme.surface2, borderColor: theme.line, marginBottom: 12, justifyContent: 'space-between' }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: notifPermission.granted ? '#00e599' : '#ef4444' }}>
                    {notifPermission.granted
                      ? `Reminders Active · ${scheduledAlarmsCount} scheduled`
                      : 'Notifications Turned Off'}
                  </Text>
                  <Text style={{ fontSize: 11, color: theme.text2, marginTop: 2 }}>
                    {notifPermission.granted
                      ? 'Delivers screen banners and chime alerts before renewals and expirations.'
                      : 'Tap Enable to allow reminder banners and sound alerts.'}
                  </Text>
                </View>
                {!notifPermission.granted && (
                  <TouchableOpacity
                    style={[styles.miniActionBtn, { flex: undefined, paddingHorizontal: 10, backgroundColor: 'rgba(239,68,68,0.14)', borderColor: '#ef4444' }]}
                    onPress={handleRequestNotificationPermission}
                  >
                    <Text style={[styles.miniActionBtnText, { color: '#ef4444' }]}>Enable</Text>
                  </TouchableOpacity>
                )}
              </View>

              {unreadCount > 0 && (
                <View style={{ marginBottom: 14 }}>
                  <TouchableOpacity
                    style={[styles.secondaryBtn, { backgroundColor: theme.surface2, borderColor: theme.line, height: 38 }]}
                    onPress={handleMarkAllNotificationsRead}
                  >
                    <Text style={[styles.secondaryBtnText, { color: theme.text }]}>Mark all as read</Text>
                  </TouchableOpacity>
                </View>
              )}

              <View style={{ gap: 10 }}>
                {notifications.map((notif) => (
                  <TouchableOpacity
                    key={notif.id}
                    style={[
                      styles.notifCard,
                      {
                        backgroundColor: notif.isRead ? theme.surface2 : theme.soft,
                        borderColor: theme.line,
                      },
                    ]}
                    onPress={() => handleMarkNotificationRead(notif.id)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.notifHeaderRow}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        {!notif.isRead && <View style={styles.unreadDot} />}
                        <Text style={[styles.notifTitle, { color: theme.text }]} numberOfLines={1}>
                          {notif.title}
                        </Text>
                      </View>
                      <Text style={[styles.notifDate, { color: theme.text3 }]}>{notif.date}</Text>
                    </View>
                    <Text style={[styles.notifMessage, { color: theme.text2 }]}>{notif.message}</Text>
                  </TouchableOpacity>
                ))}

                {notifications.length === 0 && (
                  <View style={[styles.emptyContainer, { borderColor: theme.line }]}>
                    <Text style={[styles.noItemsText, { color: theme.text2 }]}>No notifications right now.</Text>
                  </View>
                )}
              </View>
            </ScrollView>
      </AppSheet>

      {/* ========================================================================= */}
      {/* MODAL 5: SETTINGS & ACCOUNT SHEET                                         */}
      {/* ========================================================================= */}
      <AppSheet
        visible={activeModal === 'settings'}
        onClose={() => setActiveModal(null)}
        title="Settings"
        subtitle={authUser?.email || 'Account'}
        theme={theme}
        maxHeight={Math.min(height * 0.9, 720)}
        bottomInset={insets.bottom}
        keyboardAvoiding
        overlayDialog={dialog}
        onDismissDialog={closeDialog}
      >

            <ScrollView contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled" {...noScrollProps}>
              {/* Account Card */}
              <View style={[styles.settingsGroup, { backgroundColor: theme.surface2, borderColor: theme.line }]}>
                <View style={styles.settingRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Icon name="lock" size={18} color={theme.text} />
                    <View>
                      <Text style={[styles.settingRowTitle, { color: theme.text }]}>
                        {authUser?.firstName} {authUser?.lastName}
                      </Text>
                      <Text style={[styles.settingRowSub, { color: theme.text2 }]}>
                        @{authUser?.username} · PIN protected
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Appearance toggle */}
                <TouchableOpacity
                  style={[styles.settingRow, { borderTopWidth: 1, borderTopColor: theme.line }]}
                  onPress={async () => {
                    const newDark = !dark;
                    setDark(newDark);
                    await storage.saveSettings({ theme: newDark ? 'dark' : 'light' });
                    showToast(`Switched to ${newDark ? 'Dark' : 'Light'} appearance`);
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Icon name={dark ? 'moon' : 'sun'} size={18} color={theme.text} />
                    <Text style={[styles.settingRowTitle, { color: theme.text }]}>Appearance</Text>
                  </View>
                  <Text style={[styles.settingRowDetail, { color: theme.text2 }]}>
                    {dark ? 'Dark' : 'Light'}
                  </Text>
                </TouchableOpacity>

                {/* Currency picker */}
                <View style={[styles.settingRow, { borderTopWidth: 1, borderTopColor: theme.line }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Icon name="card" size={18} color={theme.text} />
                    <Text style={[styles.settingRowTitle, { color: theme.text }]}>Currency</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(['USD', 'EUR', 'KES', 'GBP'] as const).map((c) => (
                      <TouchableOpacity
                        key={c}
                        style={[
                          styles.currencyTag,
                          settings.currency === c
                            ? { backgroundColor: theme.accent }
                            : { backgroundColor: theme.surface, borderColor: theme.line },
                        ]}
                        onPress={async () => {
                          const oldCurrency = settings.currency;
                          if (oldCurrency === c) return;

                          // Convert all subscriptions to the selected currency
                          const updatedSubs = subscriptions.map((sub) => {
                            const fromCurr = sub.currency || oldCurrency;
                            const convertedAmount = convertCurrency(sub.amount, fromCurr, c);
                            return {
                              ...sub,
                              amount: convertedAmount,
                              currency: c,
                            };
                          });

                          // Convert all warranties to the selected currency
                          const updatedWarranties = warranties.map((war) => {
                            if (typeof war.price === 'number') {
                              const fromCurr = (war as any).currency || oldCurrency;
                              const convertedPrice = convertCurrency(war.price, fromCurr, c);
                              return {
                                ...war,
                                price: convertedPrice,
                                currency: c,
                              };
                            }
                            return war;
                          });

                          await storage.saveSubscriptions(updatedSubs, authUser?.id);
                          await storage.saveWarranties(updatedWarranties, authUser?.id);
                          const updated = await storage.saveSettings({ currency: c });

                          setSubscriptions(updatedSubs);
                          setWarranties(updatedWarranties);
                          setSettings(updated);

                          if (authUser) {
                            for (const sub of updatedSubs) {
                              await syncService.enqueue(authUser.id, {
                                entityType: 'subscription',
                                action: 'update',
                                item: sub,
                              });
                            }
                            for (const war of updatedWarranties) {
                              await syncService.enqueue(authUser.id, {
                                entityType: 'warranty',
                                action: 'update',
                                item: war,
                              });
                            }
                            triggerSyncFlush(authUser).catch(() => {});
                          }

                          const rate = (EXCHANGE_RATES[c] / EXCHANGE_RATES[oldCurrency]).toFixed(2);
                          showToast(`Converted to ${c} (1 ${oldCurrency} ≈ ${rate} ${c})`);
                        }}
                      >
                        <Text
                          style={[
                            styles.currencyTagText,
                            { color: settings.currency === c ? theme.accentText : theme.text2 },
                          ]}
                        >
                          {c}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              </View>

              {/* Security & App Lock Settings Group */}
              <Text style={[styles.settingsSectionLabel, { color: theme.text3, marginTop: 18, marginBottom: 8 }]}>
                SECURITY
              </Text>
              <View style={[styles.settingsGroup, { backgroundColor: theme.surface2, borderColor: theme.line }]}>
                <TouchableOpacity
                  style={styles.settingRow}
                  onPress={async () => {
                    if (!biometricAvailable) {
                      showDialog({
                        title: 'Fingerprint Not Enrolled',
                        message: 'Add a fingerprint in your phone Security Settings to unlock SWT with biometrics.',
                        tone: 'info',
                        icon: 'fingerprint',
                        actions: [{ label: 'OK', variant: 'primary' }],
                      });
                      return;
                    }
                    const nextBio = settings.biometricsEnabled === false;
                    const updated = await storage.saveSettings({
                      biometricsEnabled: nextBio,
                      sessionLockConfigured: true,
                    });
                    setSettings(updated);
                    showToast(
                      nextBio
                        ? `${biometricLabel} unlock on`
                        : `${biometricLabel} unlock off`
                    );
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, paddingRight: 10 }}>
                    <Icon
                      name={hasFingerprintHardware ? 'fingerprint' : 'lock'}
                      size={18}
                      color={biometricAvailable && settings.biometricsEnabled !== false ? '#00e599' : theme.text3}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.settingRowTitle, { color: theme.text }]}>{biometricLabel} unlock</Text>
                      <Text style={[styles.settingRowSub, { color: theme.text2 }]}>
                        {!biometricAvailable
                          ? 'No fingerprint set up on this phone'
                          : 'Ask for fingerprint when reopening SWT'}
                      </Text>
                    </View>
                  </View>
                  <Text
                    style={[
                      styles.settingRowDetail,
                      {
                        color: !biometricAvailable
                          ? theme.text3
                          : settings.biometricsEnabled !== false
                          ? '#00e599'
                          : theme.text3,
                        fontWeight: '700',
                      },
                    ]}
                  >
                    {!biometricAvailable ? 'Unavailable' : settings.biometricsEnabled !== false ? 'On' : 'Off'}
                  </Text>
                </TouchableOpacity>

                <View style={[styles.settingRow, { borderTopWidth: 1, borderTopColor: theme.line, flexDirection: 'column', alignItems: 'stretch', gap: 10 }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={[styles.settingRowTitle, { color: theme.text }]}>App lock</Text>
                    <Text style={[styles.settingRowDetail, { color: theme.text2 }]}>
                      {formatAutoLockLabel(settings.autoLockMinutes)}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {AUTO_LOCK_OPTIONS.map((opt) => {
                      const active = settings.autoLockMinutes === opt.minutes;
                      return (
                        <TouchableOpacity
                          key={opt.minutes}
                          style={[
                            styles.currencyTag,
                            active
                              ? { backgroundColor: theme.accent, borderColor: theme.accent }
                              : { backgroundColor: theme.surface, borderColor: theme.line },
                          ]}
                          onPress={async () => {
                            const updated = await storage.saveSettings({
                              autoLockMinutes: opt.minutes,
                              sessionLockConfigured: true,
                            });
                            setSettings(updated);
                            await storage.saveLastActiveAt(Date.now());
                            showToast(
                              opt.minutes === 0
                                ? 'App lock turned off'
                                : `App lock: ${opt.label}`
                            );
                          }}
                        >
                          <Text
                            style={[
                              styles.currencyTagText,
                              { color: active ? theme.accentText : theme.text2 },
                            ]}
                          >
                            {opt.shortLabel}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>

              {/* Reminders & Alerts Settings Group */}
              <Text style={[styles.settingsSectionLabel, { color: theme.text3, marginTop: 18, marginBottom: 8 }]}>
                REMINDERS
              </Text>
              <View style={[styles.settingsGroup, { backgroundColor: theme.surface2, borderColor: theme.line }]}>
                <TouchableOpacity
                  style={styles.settingRow}
                  onPress={handleRequestNotificationPermission}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Icon name="bell" size={18} color={notifPermission.granted ? '#00e599' : '#ef4444'} />
                    <View>
                      <Text style={[styles.settingRowTitle, { color: theme.text }]}>Notifications</Text>
                      <Text style={[styles.settingRowSub, { color: theme.text2 }]}>
                        {scheduledAlarmsCount} reminder{scheduledAlarmsCount === 1 ? '' : 's'} set
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.settingRowDetail, { color: notifPermission.granted ? '#00e599' : '#ef4444', fontWeight: '700' }]}>
                    {notifPermission.granted ? 'On' : 'Enable'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.settingRow, { borderTopWidth: 1, borderTopColor: theme.line }]}
                  onPress={async () => {
                    const nextEnabled = settings.remindersEnabled === false;
                    const updated = await storage.saveSettings({ remindersEnabled: nextEnabled });
                    setSettings(updated);
                    const count = await notificationService.syncAllScheduledReminders(
                      subscriptions,
                      warranties,
                      updated,
                      authUser?.id
                    );
                    setScheduledAlarmsCount(count);
                    showToast(
                      nextEnabled
                        ? 'Reminders turned on'
                        : 'Reminders paused'
                    );
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Icon name="clock" size={18} color={theme.text} />
                    <Text style={[styles.settingRowTitle, { color: theme.text }]}>Reminder alerts</Text>
                  </View>
                  <Text style={[styles.settingRowDetail, { color: settings.remindersEnabled !== false ? '#00e599' : theme.text3, fontWeight: '700' }]}>
                    {settings.remindersEnabled !== false ? 'On' : 'Paused'}
                  </Text>
                </TouchableOpacity>

                <View style={[styles.settingRow, { borderTopWidth: 1, borderTopColor: theme.line, flexDirection: 'column', alignItems: 'stretch', gap: 10 }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={[styles.settingRowTitle, { color: theme.text }]}>Default alert time</Text>
                    <Text style={[styles.settingRowDetail, { color: theme.text2 }]}>{settings.reminderTime || '09:00'}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {(['08:00', '09:00', '12:00', '18:00', '20:00'] as const).map((t) => (
                      <TouchableOpacity
                        key={t}
                        style={[
                          styles.currencyTag,
                          (settings.reminderTime || '09:00') === t
                            ? { backgroundColor: theme.accent, borderColor: theme.accent }
                            : { backgroundColor: theme.surface, borderColor: theme.line },
                        ]}
                        onPress={async () => {
                          const updated = await storage.saveSettings({ reminderTime: t });
                          setSettings(updated);
                          const count = await notificationService.syncAllScheduledReminders(
                            subscriptions,
                            warranties,
                            updated,
                            authUser?.id
                          );
                          setScheduledAlarmsCount(count);
                          showToast(`Reminder time set to ${t}`);
                        }}
                      >
                        <Text
                          style={[
                            styles.currencyTagText,
                            { color: (settings.reminderTime || '09:00') === t ? theme.accentText : theme.text2 },
                          ]}
                        >
                          {t}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              </View>

              {/* Cloud Sync, Data Backup & Sign Out */}
              <Text style={[styles.settingsSectionLabel, { color: theme.text3, marginTop: 18, marginBottom: 8 }]}>
                DATA &amp; ACCOUNT
              </Text>
              <View style={[styles.settingsGroup, { backgroundColor: theme.surface2, borderColor: theme.line }]}>
                <TouchableOpacity
                  style={styles.settingRow}
                  onPress={async () => {
                    if (!authUser) return;
                    setCloudSyncStatus('syncing');
                    setCloudSyncNote('');
                    try {
                      const res = await syncService.syncAll(authUser);
                      setSubscriptions(res.subscriptions);
                      setWarranties(res.warranties);
                      setHasPendingSync(await syncService.hasPendingTasks(authUser.id));
                      if (res.isOnline) {
                        setCloudSyncStatus('synced');
                        setCloudSyncNote('');
                        showToast('Synced to cloud');
                      } else {
                        setCloudSyncStatus('device');
                        setCloudSyncNote(res.errorReason || '');
                        showToast(res.errorReason || 'Saved on this phone');
                      }
                    } catch {
                      setCloudSyncStatus('device');
                      showToast('Saved on this phone');
                    }
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, paddingRight: 10 }}>
                    <Icon name="refresh" size={18} color="#00e599" />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.settingRowTitle, { color: theme.text }]}>Cloud sync</Text>
                      <Text style={[styles.settingRowSub, { color: theme.text2 }]}>
                        {cloudSyncStatus === 'device' && cloudSyncNote
                          ? cloudSyncNote
                          : 'Sync subscriptions, warranties, and receipts'}
                      </Text>
                    </View>
                  </View>
                  <Text
                    style={[
                      styles.settingRowDetail,
                      { color: cloudSyncStatus === 'synced' ? '#00e599' : theme.text2, fontWeight: '700' },
                    ]}
                  >
                    {cloudSyncStatus === 'syncing'
                      ? 'Syncing...'
                      : cloudSyncStatus === 'synced'
                      ? 'Synced'
                      : cloudSyncStatus === 'device'
                      ? 'On phone'
                      : 'Sync now'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.settingRow, { borderTopWidth: 1, borderTopColor: theme.line }]}
                  onPress={handleExportBackup}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Icon name="download" size={18} color="#00e599" />
                    <View>
                      <Text style={[styles.settingRowTitle, { color: theme.text }]}>Back up data</Text>
                      <Text style={[styles.settingRowSub, { color: theme.text2 }]}>
                        Save a copy of your items
                      </Text>
                    </View>
                  </View>
                  <Icon name="chevron" size={16} color={theme.text3} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.settingRow, { borderTopWidth: 1, borderTopColor: theme.line }]}
                  onPress={() => {
                    showDialog({
                      title: 'Sign out?',
                      message: 'Signing out clears scheduled reminders on this phone.',
                      tone: 'danger',
                      icon: 'lock',
                      actions: [
                        { label: 'Cancel', variant: 'secondary' },
                        { label: 'Sign out', variant: 'danger', onPress: handleSignOut },
                      ],
                    });
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Icon name="arrowLeft" size={18} color="#ef4444" />
                    <Text style={[styles.settingRowTitle, { color: '#ef4444' }]}>Sign out</Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.settingRow, { borderTopWidth: 1, borderTopColor: theme.line }]}
                  onPress={() => {
                    setDeletePin('');
                    setDeleteConfirmText('');
                    setDeleteAccountError('');
                    setActiveModal(null);
                    setDeleteAccountModalVisible(true);
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                    <Icon name="trash" size={18} color="#ef4444" />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.settingRowTitle, { color: '#ef4444' }]}>Delete account</Text>
                      <Text style={[styles.settingRowSub, { color: theme.text2 }]}>
                        Permanently erase account and cloud data
                      </Text>
                    </View>
                  </View>
                  <Icon name="chevron" size={16} color={theme.text3} />
                </TouchableOpacity>
              </View>

              <Text style={[styles.privacyFooter, { color: theme.text3 }]}>
                Your items and receipts stay private to your account.
              </Text>
            </ScrollView>
      </AppSheet>

      {/* ========================================================================= */}
      {/* MODAL 6: ACTIVE REMINDER ALERT (Snooze / Cancel / Jump to Item)           */}
      {/* ========================================================================= */}
      <RNModal
        visible={activeReminderAlert !== null}
        animationType="fade"
        transparent
        statusBarTranslucent
        onRequestClose={() => setActiveReminderAlert(null)}
      >
        <View style={styles.alertDialogOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setActiveReminderAlert(null)}
          />
          <View style={[styles.alertDialogCard, { backgroundColor: theme.surface, borderColor: theme.line }]}>
            <TouchableOpacity
              style={[styles.dialogCloseCornerBtn, { backgroundColor: theme.surface2 }]}
              onPress={() => setActiveReminderAlert(null)}
              activeOpacity={0.7}
            >
              <Icon name="x" size={16} color={theme.text2} />
            </TouchableOpacity>
            <View style={styles.alertDialogIconWrap}>
              <Icon name="bell" size={26} color="#00e599" />
            </View>
            <Text style={[styles.alertDialogTitle, { color: theme.text }]}>
              {activeReminderAlert?.title || 'SWT Reminder'}
            </Text>
            <Text style={[styles.alertDialogBody, { color: theme.text2 }]}>
              {activeReminderAlert?.body}
            </Text>

            <View style={{ width: '100%', gap: 8, marginTop: 18 }}>
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: theme.accent }]}
                onPress={async () => {
                  if (!activeReminderAlert) return;
                  await notificationService.scheduleSnoozeReminder({
                    title: activeReminderAlert.title,
                    body: activeReminderAlert.body,
                    delayMinutes: 15,
                    itemId: activeReminderAlert.itemId,
                    itemType: activeReminderAlert.itemType,
                    milestoneKey: activeReminderAlert.milestoneKey,
                    userId: activeReminderAlert.userId || authUser?.id,
                  });
                  await notificationService.dismissAndCancelSnooze(activeReminderAlert.id);
                  await refreshAlarmStats();
                  setActiveReminderAlert(null);
                  showToast('Snoozed for 15 minutes');
                }}
              >
                <Text style={[styles.primaryBtnText, { color: theme.accentText }]}>Snooze 15 minutes</Text>
              </TouchableOpacity>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { flex: 1, backgroundColor: theme.surface2, borderColor: theme.line }]}
                  onPress={async () => {
                    if (!activeReminderAlert) return;
                    await notificationService.scheduleSnoozeReminder({
                      title: activeReminderAlert.title,
                      body: activeReminderAlert.body,
                      delayMinutes: 60,
                      itemId: activeReminderAlert.itemId,
                      itemType: activeReminderAlert.itemType,
                      milestoneKey: activeReminderAlert.milestoneKey,
                      userId: activeReminderAlert.userId || authUser?.id,
                    });
                    await notificationService.dismissAndCancelSnooze(activeReminderAlert.id);
                    await refreshAlarmStats();
                    setActiveReminderAlert(null);
                    showToast('Snoozed for 1 hour');
                  }}
                >
                  <Text style={[styles.secondaryBtnText, { color: theme.text }]}>Snooze 1 hr</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.secondaryBtn, { flex: 1, backgroundColor: theme.surface2, borderColor: theme.line }]}
                  onPress={async () => {
                    if (!activeReminderAlert) return;
                    const tomorrow = new Date();
                    tomorrow.setDate(tomorrow.getDate() + 1);
                    const { hour, minute } = parseReminderTime(settings.reminderTime || '09:00');
                    tomorrow.setHours(hour, minute, 0, 0);
                    const delayMinutes = Math.max(15, Math.round((tomorrow.getTime() - Date.now()) / 60000));
                    await notificationService.scheduleSnoozeReminder({
                      title: activeReminderAlert.title,
                      body: activeReminderAlert.body,
                      delayMinutes,
                      itemId: activeReminderAlert.itemId,
                      itemType: activeReminderAlert.itemType,
                      milestoneKey: activeReminderAlert.milestoneKey,
                      userId: activeReminderAlert.userId || authUser?.id,
                    });
                    await notificationService.dismissAndCancelSnooze(activeReminderAlert.id);
                    await refreshAlarmStats();
                    setActiveReminderAlert(null);
                    showToast(`Snoozed until tomorrow ${formatReminderTime(hour, minute)}`);
                  }}
                >
                  <Text style={[styles.secondaryBtnText, { color: theme.text }]}>Tomorrow</Text>
                </TouchableOpacity>
              </View>

              {activeReminderAlert?.itemId &&
                (activeReminderAlert.itemType === 'warranty' || activeReminderAlert.itemType === 'subscription') && (
                  <TouchableOpacity
                    style={[styles.secondaryBtn, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                    onPress={() => {
                      const targetId = activeReminderAlert.itemId;
                      const targetType = activeReminderAlert.itemType;
                      setActiveReminderAlert(null);
                      if (targetType === 'warranty') {
                        const found = warranties.find((w) => w.id === targetId);
                        if (found) {
                          setSelectedWarranty(found);
                          setActiveModal('warDetail');
                          return;
                        }
                        setActiveTab('Warranties');
                      } else {
                        const found = subscriptions.find((s) => s.id === targetId);
                        if (found) {
                          setSelectedSub(found);
                          setActiveModal('subDetail');
                          return;
                        }
                        setActiveTab('Subscriptions');
                      }
                    }}
                  >
                    <Text style={[styles.secondaryBtnText, { color: '#00e599' }]}>View Record</Text>
                  </TouchableOpacity>
                )}

              <TouchableOpacity
                style={[styles.secondaryBtn, { backgroundColor: 'rgba(239,68,68,0.10)', borderColor: 'rgba(239,68,68,0.4)' }]}
                onPress={async () => {
                  if (!activeReminderAlert) return;
                  await notificationService.dismissAndCancelSnooze(
                    activeReminderAlert.id,
                    activeReminderAlert.itemId,
                    activeReminderAlert.milestoneKey
                  );
                  await refreshAlarmStats();
                  setActiveReminderAlert(null);
                  showToast('Reminder cancelled');
                }}
              >
                <Text style={[styles.secondaryBtnText, { color: '#ef4444' }]}>Cancel Reminder</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </RNModal>

      {/* ========================================================================= */}
      {/* MODAL 7: PERMANENT ACCOUNT DELETION (GDPR / App Store / Play Data Erasure) */}
      {/* ========================================================================= */}
      <RNModal
        visible={deleteAccountModalVisible}
        animationType="fade"
        transparent
        statusBarTranslucent
        onRequestClose={() => {
          if (!isDeletingAccount) setDeleteAccountModalVisible(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.alertDialogOverlay}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => {
              if (!isDeletingAccount) setDeleteAccountModalVisible(false);
            }}
          />
          <View style={[styles.alertDialogCard, { backgroundColor: theme.surface, borderColor: theme.line }]}>
            <TouchableOpacity
              style={[styles.dialogCloseCornerBtn, { backgroundColor: theme.surface2 }]}
              onPress={() => {
                if (!isDeletingAccount) setDeleteAccountModalVisible(false);
              }}
              activeOpacity={0.7}
            >
              <Icon name="x" size={16} color={theme.text2} />
            </TouchableOpacity>

            <View style={[styles.alertDialogIconWrap, { backgroundColor: 'rgba(239,68,68,0.14)' }]}>
              <Icon name="trash" size={24} color="#ef4444" />
            </View>

            <Text style={[styles.alertDialogTitle, { color: theme.text }]}>
              Delete account permanently?
            </Text>
            <Text style={[styles.alertDialogBody, { color: theme.text2 }]}>
              This immediately and irreversibly erases your profile, all subscriptions, warranties, uploaded receipts, reminder schedules, and active sessions from this phone and our cloud servers.
            </Text>

            <TouchableOpacity
              style={[styles.secondaryBtn, { backgroundColor: theme.surface2, borderColor: theme.line, width: '100%', marginTop: 12 }]}
              onPress={handleExportBackup}
              disabled={isDeletingAccount}
            >
              <Text style={[styles.secondaryBtnText, { color: theme.text }]}>Export backup first</Text>
            </TouchableOpacity>

            {deleteAccountError ? (
              <View style={[styles.lockErrorBox, { marginTop: 12 }]}>
                <Text style={styles.lockErrorText}>{deleteAccountError}</Text>
              </View>
            ) : null}

            <TextInput
              style={[styles.formInput, { width: '100%', marginTop: 12, backgroundColor: theme.surface2, color: theme.text, borderColor: theme.line }]}
              placeholder="Enter 6-digit PIN"
              placeholderTextColor={theme.text3}
              keyboardType="number-pad"
              maxLength={6}
              secureTextEntry
              value={deletePin}
              editable={!isDeletingAccount}
              onChangeText={(t) => {
                setDeletePin(t.replace(/[^0-9]/g, ''));
                if (deleteAccountError) setDeleteAccountError('');
              }}
            />

            <TextInput
              style={[styles.formInput, { width: '100%', marginTop: 10, backgroundColor: theme.surface2, color: theme.text, borderColor: theme.line }]}
              placeholder="Type DELETE to confirm"
              placeholderTextColor={theme.text3}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={12}
              value={deleteConfirmText}
              editable={!isDeletingAccount}
              onChangeText={(t) => {
                setDeleteConfirmText(t);
                if (deleteAccountError) setDeleteAccountError('');
              }}
            />

            <View style={{ width: '100%', gap: 8, marginTop: 14 }}>
              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  { backgroundColor: '#ef4444' },
                  (deletePin.length !== 6 ||
                    deleteConfirmText.trim().toUpperCase() !== 'DELETE' ||
                    isDeletingAccount) && { opacity: 0.55 },
                ]}
                onPress={handleDeleteAccount}
                disabled={isDeletingAccount}
              >
                {isDeletingAccount ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                    <Text style={[styles.primaryBtnText, { color: '#FFFFFF' }]}>Deleting Account...</Text>
                  </View>
                ) : (
                  <Text style={[styles.primaryBtnText, { color: '#FFFFFF' }]}>Delete Account Permanently</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.secondaryBtn, { backgroundColor: theme.surface2, borderColor: theme.line }]}
                onPress={() => setDeleteAccountModalVisible(false)}
                disabled={isDeletingAccount}
              >
                <Text style={[styles.secondaryBtnText, { color: theme.text }]}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </RNModal>

      <AppDialogModal
        config={activeModal === null ? dialog : null}
        theme={theme}
        onDismiss={closeDialog}
      />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

// =========================================================================
// STYLES
// =========================================================================
const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  centerLoading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  loadingText: {
    marginTop: 10,
    fontSize: 13,
  },

  // NEUMORPHIC SCREENS (Exact reproduction of login.jpg and signup1.jpg)
  neumorphicRoot: {
    flex: 1,
  },
  neumorphicTopBar: {
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  neumorphicBackBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#EEF2F6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  neumorphicScroll: {
    paddingHorizontal: 26,
    flexGrow: 1,
    justifyContent: 'center',
  },
  neumorphicBrandContainer: {
    alignItems: 'center',
    marginBottom: 28,
  },
  neumorphicScriptLogo: {
    fontSize: 38,
    fontWeight: '800',
    letterSpacing: 2,
    color: '#151922',
  },
  neumorphicTagline: {
    fontSize: 13,
    color: '#697386',
    marginTop: 4,
  },
  neumorphicErrorBox: {
    backgroundColor: '#FEE2E2',
    borderColor: '#EF4444',
    borderWidth: 1,
    padding: 10,
    borderRadius: 14,
    marginBottom: 14,
  },
  neumorphicErrorText: {
    color: '#DC2626',
    fontSize: 12,
    textAlign: 'center',
    fontWeight: '600',
  },
  neumorphicInputContainer: {
    marginBottom: 14,
    position: 'relative',
  },
  neumorphicPillInput: {
    height: 54,
    borderRadius: 27,
    backgroundColor: '#F7F9FB',
    borderWidth: 1,
    borderColor: '#D9E1EA',
    paddingHorizontal: 20,
    fontSize: 14,
    color: '#151922',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
  },
  pinMatchBadge: {
    position: 'absolute',
    right: 18,
    top: 18,
  },
  pinMatchSuccess: {
    fontSize: 12,
    color: '#059669',
    fontWeight: '700',
  },
  pinMatchFail: {
    fontSize: 12,
    color: '#DC2626',
    fontWeight: '600',
  },
  neumorphicPrimaryBtn: {
    height: 54,
    borderRadius: 27,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#D4DCE6',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 4,
  },
  neumorphicPrimaryBtnText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#151922',
  },
  neumorphicForgotBtn: {
    alignItems: 'center',
    marginTop: 18,
  },
  neumorphicForgotText: {
    fontSize: 13,
    color: '#697386',
  },
  neumorphicDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 20,
    gap: 12,
  },
  neumorphicDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#D1D9E4',
  },
  neumorphicDividerText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#8E9AA8',
    textTransform: 'uppercase',
  },
  neumorphicAltBtn: {
    height: 50,
    borderRadius: 25,
    backgroundColor: '#F3F6F9',
    borderWidth: 1,
    borderColor: '#DCE3EB',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  neumorphicAltBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#151922',
  },
  neumorphicBottomNavRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 26,
  },
  neumorphicBottomNavText: {
    fontSize: 13,
    color: '#697386',
  },
  neumorphicBottomNavHighlight: {
    fontSize: 13,
    fontWeight: '800',
    color: '#151922',
  },

  // TOP BAR
  topbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingBottom: 16,
    zIndex: 10,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    fontSize: 13,
    fontWeight: '700',
  },
  topRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  unreadBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: '#ef4444',
    borderRadius: 8,
    minWidth: 16,
    height: 16,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  unreadBadgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '800',
  },

  // TOAST
  toastContainer: {
    position: 'absolute',
    top: 100,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    zIndex: 99,
    elevation: 8,
  },
  toastText: {
    fontSize: 12,
    fontWeight: '600',
  },

  // SCROLL CONTENT
  scrollContent: {
    paddingTop: 16,
  },

  // HERO CARDS
  heroCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 22,
  },
  heroLabel: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  heroAmount: {
    fontSize: 34,
    fontWeight: '800',
    marginTop: 6,
    letterSpacing: -0.5,
  },
  heroFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  heroSubText: {
    fontSize: 12,
  },
  assetHeroCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
  },
  assetAmount: {
    fontSize: 26,
    fontWeight: '800',
    marginTop: 4,
  },
  assetBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // QUICK ACTIONS
  quickAddRow: {
    flexDirection: 'row',
    gap: 12,
  },
  quickAddCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 4,
  },
  quickAddTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 6,
  },
  quickAddSub: {
    fontSize: 11,
  },

  // SECTION HEADERS
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  seeAllText: {
    fontSize: 13,
    fontWeight: '600',
  },

  // SUBSCRIPTION CARD
  subCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  subLogoCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  subLogoText: {
    fontSize: 16,
    fontWeight: '800',
  },
  subName: {
    fontSize: 14,
    fontWeight: '700',
  },
  subCycle: {
    fontSize: 12,
    marginTop: 2,
  },
  subAmount: {
    fontSize: 15,
    fontWeight: '700',
  },
  statusTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  statusTagText: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },

  // WARRANTY CARD
  warCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  warCardClickable: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  warCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  warIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
  },
  warTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  warBrand: {
    fontSize: 12,
    marginTop: 2,
  },
  warDaysText: {
    fontSize: 12,
    fontWeight: '700',
  },
  warCardMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 10,
  },
  warSerialText: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  warDetailsHint: {
    fontSize: 11,
    fontWeight: '700',
  },

  // PAGE HEADERS & SEARCH
  pageHeader: {
    marginBottom: 16,
  },
  pageTitle: {
    fontSize: 24,
    fontWeight: '800',
  },
  pageSubtitle: {
    fontSize: 13,
    marginTop: 2,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    height: 44,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    marginLeft: 8,
  },
  filterPillsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  filterPill: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '600',
  },

  // COMPARISONS SECTION (Subscriptions Tab)
  comparisonCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
  },
  comparisonTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  comparisonSub: {
    fontSize: 12,
    marginTop: 2,
  },
  miniStatBox: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
  },
  miniStatLabel: {
    fontSize: 10,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  miniStatValue: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 4,
  },
  miniStatSub: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  durationSplitRow: {
    borderTopWidth: 1,
    paddingTop: 10,
  },
  durationSplitText: {
    fontSize: 12,
  },
  shareHeader: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  shareName: {
    fontSize: 12,
    fontWeight: '600',
  },
  sharePct: {
    fontSize: 11,
  },
  shareBarTrack: {
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
  },
  shareBarFill: {
    height: '100%',
    borderRadius: 3,
  },

  // INSIGHTS TAB STYLES
  analyticMiniCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
  },
  metricLabel: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  analyticMiniValue: {
    fontSize: 20,
    fontWeight: '800',
    marginTop: 6,
  },
  metricSub: {
    fontSize: 12,
    marginTop: 2,
  },
  analyticsCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
  },
  comparisonStatBig: {
    fontSize: 18,
    fontWeight: '800',
    marginTop: 4,
  },
  catProgressRow: {
    marginBottom: 12,
  },
  catName: {
    fontSize: 14,
    fontWeight: '600',
  },
  catPct: {
    fontSize: 13,
  },
  catProgressBar: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  catProgressFill: {
    height: '100%',
    borderRadius: 3,
  },
  upcomingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  upcomingName: {
    fontSize: 14,
    fontWeight: '600',
  },
  upcomingDate: {
    fontSize: 12,
  },

  // EMPTY CONTAINER
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    padding: 24,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 12,
    textAlign: 'center',
    paddingHorizontal: 16,
  },
  noItemsText: {
    fontSize: 13,
    textAlign: 'center',
    padding: 20,
  },

  // BOTTOM NAV
  bottomNavContainer: {
    position: 'absolute',
    alignItems: 'center',
  },
  bottomNavBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '100%',
    height: 62,
    borderRadius: 31,
    borderWidth: 1,
    paddingHorizontal: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  navLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
  fabWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 8,
  },
  centerFab: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },

  // ADD FLOW CARDS
  flowChoiceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    gap: 14,
  },
  flowChoiceIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,229,153,0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  flowChoiceTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  flowChoiceSub: {
    fontSize: 12,
    marginTop: 2,
  },
  scanningIndicatorBox: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
    gap: 14,
  },
  scanningIndicatorText: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  scanningHudContainer: {
    padding: 24,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    gap: 10,
    marginVertical: 4,
  },
  scanningPulseRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(0, 229, 153, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 153, 0.3)',
    marginBottom: 4,
  },
  scanningHudTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  scanningHudStatus: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    minHeight: 20,
  },
  scanningStepsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 8,
    gap: 6,
  },
  scanningStepBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  scanningStepBadgeActive: {
    backgroundColor: 'rgba(0, 229, 153, 0.16)',
    borderColor: '#00e599',
  },
  scanningStepBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#8E9AA8',
  },
  scanningStepBadgeTextActive: {
    color: '#00e599',
    fontWeight: '700',
  },
  scanningStepDivider: {
    width: 14,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  scanningStepDividerActive: {
    backgroundColor: '#00e599',
  },
  scanningHudTip: {
    fontSize: 11,
    textAlign: 'center',
    lineHeight: 16,
    paddingHorizontal: 16,
    marginTop: 4,
  },
  scanSuccessBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  scanSuccessText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  formInput: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 14,
  },
  cyclePill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  cyclePillText: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'capitalize',
  },

  // WARRANTY DETAILS SHEET
  warDetailStatusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  warDetailStatusTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  warDetailStatusSub: {
    fontSize: 12,
    marginTop: 2,
  },
  warDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  warDetailLabel: {
    fontSize: 10,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  warDetailSerial: {
    fontSize: 14,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginTop: 2,
  },
  copyChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  copyChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  warGridBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  warGridRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  warGridLabel: {
    fontSize: 13,
  },
  warGridValue: {
    fontSize: 13,
    fontWeight: '600',
  },
  reminderNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  receiptPreviewBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  scannedImageThumbCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 8,
    alignItems: 'center',
    marginBottom: 4,
  },
  scannedImageThumb: {
    width: '100%',
    height: 140,
    borderRadius: 8,
  },
  scannedImageThumbHint: {
    fontSize: 11,
    marginTop: 6,
    fontWeight: '600',
  },
  reminderNoticeText: {
    fontSize: 12,
    flex: 1,
    lineHeight: 16,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EF4444',
    backgroundColor: 'rgba(239,68,68,0.08)',
  },
  deleteBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },

  // SUBSCRIPTION DETAILS
  detailCostBox: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
  },
  detailCostLabel: {
    fontSize: 11,
  },
  detailCostValue: {
    fontSize: 18,
    fontWeight: '800',
    marginTop: 4,
  },

  // COMMON BUTTONS
  primaryBtn: {
    height: 48,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  secondaryBtn: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },

  // NOTIFICATIONS MODAL
  notifCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  notifHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  unreadDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#00e599',
  },
  notifTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  notifDate: {
    fontSize: 11,
  },
  notifMessage: {
    fontSize: 12,
    lineHeight: 16,
  },

  // SETTINGS
  settingsGroup: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
  },
  settingRowTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  settingRowSub: {
    fontSize: 11,
    marginTop: 2,
  },
  settingRowDetail: {
    fontSize: 13,
  },
  currencyTag: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  currencyTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  privacyFooter: {
    fontSize: 11,
    textAlign: 'center',
    marginTop: 20,
    lineHeight: 16,
  },
  permWarningCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
    gap: 10,
  },
  permWarningTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  permWarningSub: {
    fontSize: 11,
    lineHeight: 15,
    marginTop: 2,
  },
  permWarningBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#ef4444',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  permWarningBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  miniActionBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniActionBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  settingsSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    paddingHorizontal: 4,
  },
  alertDialogOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.68)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  alertDialogCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 22,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    position: 'relative',
  },
  dialogCloseCornerBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#F3F6FA',
    justifyContent: 'center',
    alignItems: 'center',
  },
  alertDialogIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(0,229,153,0.14)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  alertDialogTitle: {
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
  },
  alertDialogBody: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 8,
  },
  lockScreenScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  lockHeaderWrap: {
    alignItems: 'center',
    marginBottom: 24,
  },
  lockShieldBadge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(0,229,153,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(0,229,153,0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  lockTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  lockSubtitle: {
    fontSize: 14,
    marginTop: 4,
    fontWeight: '600',
  },
  lockCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 22,
    borderWidth: 1,
    padding: 20,
    gap: 12,
    alignItems: 'center',
  },
  lockInfoBannerText: {
    fontSize: 12,
    flex: 1,
    lineHeight: 17,
  },
  lockDividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    gap: 10,
    marginVertical: 4,
  },
  lockDividerLine: {
    flex: 1,
    height: 1,
  },
  lockDividerText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  lockErrorBox: {
    width: '100%',
    backgroundColor: 'rgba(239,68,68,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.35)',
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  lockErrorText: {
    color: '#ef4444',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  lockPinInput: {
    width: '100%',
    textAlign: 'center',
    fontSize: 18,
    letterSpacing: 8,
    fontWeight: '700',
  },
  lockSignOutBtn: {
    marginTop: 22,
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  lockSignOutText: {
    fontSize: 12,
    fontWeight: '600',
  },
  homeStripRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  homeStripCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  homeStripLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  homeStripValue: {
    fontSize: 15,
    fontWeight: '800',
    marginTop: 2,
  },
});
