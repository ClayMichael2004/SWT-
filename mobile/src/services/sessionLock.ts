export const AUTO_LOCK_OPTIONS = [
  { label: 'When reopened', shortLabel: 'Reopen', minutes: -1 },
  { label: '15 min', shortLabel: '15m', minutes: 15 },
  { label: '1 hour', shortLabel: '1h', minutes: 60 },
  { label: 'Off', shortLabel: 'Off', minutes: 0 },
] as const;

export const DEFAULT_AUTO_LOCK_MINUTES = 15; // Locks on every cold start and after 15m in background tabs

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

  // Cold launch (app closed or swiped away from recents) always asks for Fingerprint / PIN
  if (isColdStart) return true;

  // Warm resume from recent tabs:
  // -1 ("When reopened") stays unlocked while alive in recent tabs
  if (autoLockMinutes === -1) return false;

  if (autoLockMinutes > 0) {
    if (lastActiveAt === null) return false;
    return now - lastActiveAt >= autoLockMinutes * 60 * 1000;
  }

  return false;
}

export function formatAutoLockLabel(minutes: number): string {
  const match = AUTO_LOCK_OPTIONS.find((opt) => opt.minutes === minutes);
  if (match) return match.label;
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.round(minutes / 60)}h`;
  return `${Math.round(minutes / 1440)}d`;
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
