export const AUTO_LOCK_OPTIONS = [
  { label: 'Every time', shortLabel: 'Always', minutes: -1 },
  { label: '24 hours', shortLabel: '24h', minutes: 1440 },
  { label: '7 days', shortLabel: '7d', minutes: 10080 },
  { label: '14 days', shortLabel: '14d', minutes: 20160 },
  { label: '30 days', shortLabel: '30d', minutes: 43200 },
  { label: 'Off', shortLabel: 'Off', minutes: 0 },
] as const;

export const DEFAULT_AUTO_LOCK_MINUTES = 10080; // 7 days
export const EVERY_TIME_GRACE_MS = 15_000; // 15 seconds

export interface ShouldLockParams {
  lastActiveAt: number | null;
  autoLockMinutes: number;
  now?: number;
  isColdStart?: boolean;
  suppressAutoLock?: boolean;
}

export function shouldLockForInactivity({
  lastActiveAt,
  autoLockMinutes,
  now = Date.now(),
  isColdStart = false,
  suppressAutoLock = false,
}: ShouldLockParams): boolean {
  if (suppressAutoLock) return false;
  if (autoLockMinutes === 0) return false;

  if (autoLockMinutes === -1) {
    if (isColdStart) return true;
    if (lastActiveAt === null) return true;
    return now - lastActiveAt >= EVERY_TIME_GRACE_MS;
  }

  if (autoLockMinutes > 0) {
    if (lastActiveAt === null) return false;
    return now - lastActiveAt >= autoLockMinutes * 60 * 1000;
  }

  return false;
}

export function formatAutoLockLabel(minutes: number): string {
  const match = AUTO_LOCK_OPTIONS.find((opt) => opt.minutes === minutes);
  if (match) return match.label;
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} hours`;
  return `${Math.round(minutes / 1440)} days`;
}

export function formatLastActiveAgo(
  lastActiveAt: number | null,
  now: number = Date.now()
): string {
  if (lastActiveAt === null) return 'Just now';
  const diffMs = Math.max(0, now - lastActiveAt);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
