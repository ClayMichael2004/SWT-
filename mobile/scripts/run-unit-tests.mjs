import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(import.meta.dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'swt-unit-tests-'));

try {
  const tscBin = path.join(projectRoot, 'node_modules', 'typescript', 'bin', 'tsc');
  const inputs = [
    path.join(projectRoot, 'src/services/reminderScheduler.ts'),
    path.join(projectRoot, 'src/services/sessionLock.ts'),
    path.join(projectRoot, 'src/services/financeMath.ts'),
    path.join(projectRoot, 'src/services/scannerDateParser.ts'),
    path.join(projectRoot, 'src/utils/crypto.ts'),
  ];

  execFileSync(
    process.execPath,
    [
      tscBin,
      '--ignoreConfig',
      '--module',
      'commonjs',
      '--target',
      'es2020',
      '--esModuleInterop',
      '--skipLibCheck',
      '--rootDir',
      path.join(projectRoot, 'src'),
      '--outDir',
      outDir,
      ...inputs,
    ],
    { cwd: projectRoot, stdio: 'inherit' }
  );

  const reminderScheduler = require(path.join(outDir, 'services/reminderScheduler.js'));
  const sessionLock = require(path.join(outDir, 'services/sessionLock.js'));
  const financeMath = require(path.join(outDir, 'services/financeMath.js'));
  const scannerDateParser = require(path.join(outDir, 'services/scannerDateParser.js'));
  const cryptoMod = require(path.join(outDir, 'utils/crypto.js'));

  // 1. crypto.ts: SHA-256 vector, PBKDF2-HMAC-SHA256 PIN hashing, legacy fallback, sync secret entropy
  assert.equal(
    cryptoMod.sha256('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    'FIPS 180-4 SHA-256 test vector mismatch'
  );
  const hashedPin = cryptoMod.hashPin('246810', 'usr_42');
  assert.ok(hashedPin.startsWith('pbkdf2_v1$10000$'), 'PIN hash must use PBKDF2 v1');
  assert.equal(cryptoMod.isLegacyPinHash(hashedPin), false);
  assert.equal(cryptoMod.verifyPin('246810', 'usr_42', hashedPin), true);
  assert.equal(cryptoMod.verifyPin('000000', 'usr_42', hashedPin), false);
  // Legacy hash backward compatibility
  const legacyHash = cryptoMod.sha256('swt_pin_salt:usr_9:112233');
  assert.equal(cryptoMod.isLegacyPinHash(legacyHash), true);
  assert.equal(cryptoMod.verifyPin('112233', 'usr_9', legacyHash), true);
  assert.equal(cryptoMod.verifyPin('999999', 'usr_9', legacyHash), false);
  const s1 = cryptoMod.generateSecureSyncSecret();
  const s2 = cryptoMod.generateSecureSyncSecret();
  assert.ok(s1.length >= 64 && s1 !== s2, 'Sync secrets must be unique high-entropy strings');

  // 2. scannerDateParser.ts: US MM/DD/YYYY vs EU DD/MM/YYYY + 203x+ years + invalid date rejection
  assert.deepEqual(scannerDateParser.parseReceiptDates('Date: 05/28/2026 Total $42.00'), ['2026-05-28']);
  assert.deepEqual(scannerDateParser.parseReceiptDates('Date: 28/05/2026 Total KES 4200'), ['2026-05-28']);
  assert.deepEqual(scannerDateParser.parseReceiptDates('Valid until: Nov 14, 2032'), ['2032-11-14']);
  assert.deepEqual(scannerDateParser.parseReceiptDates('Purchase: 1999-12-31'), ['1999-12-31']);
  assert.deepEqual(scannerDateParser.parseReceiptDates('Impossible: 02/30/2026 and 99/99/2026'), []);
  // Ambiguous slash date respects currency/US cue
  assert.deepEqual(scannerDateParser.parseReceiptDates('Apple Store Cupertino, CA 95014\n04/07/2026 $19.99'), ['2026-04-07']);
  assert.deepEqual(scannerDateParser.parseReceiptDates('04/07/2026 KES 1999.00'), ['2026-07-04']);

  // 3. sessionLock.ts: Cold start locks immediately; warm resume obeys recent-tabs grace window
  const now = Date.UTC(2026, 11, 8, 12, 0, 0);
  const twoMinsAgo = now - 2 * 60 * 1000;
  const fiveMinsAgo = now - 5 * 60 * 1000;
  const twentyMinsAgo = now - 20 * 60 * 1000;
  const twoHoursAgo = now - 2 * 60 * 60 * 1000;

  // Cold start always locks for 15m and "When reopened" (-1), even if recently active
  assert.equal(
    sessionLock.shouldLockForInactivity({ lastActiveAt: twoMinsAgo, autoLockMinutes: 15, now, isColdStart: true }),
    true
  );
  assert.equal(
    sessionLock.shouldLockForInactivity({ lastActiveAt: twoMinsAgo, autoLockMinutes: -1, now, isColdStart: true }),
    true
  );
  // Warm resume from recent tabs stays unlocked for "When reopened" (-1)
  assert.equal(
    sessionLock.shouldLockForInactivity({ lastActiveAt: twoHoursAgo, autoLockMinutes: -1, now, isColdStart: false }),
    false
  );
  // Warm resume with 15m grace: unlocked at 5m, locked at 20m
  assert.equal(
    sessionLock.shouldLockForInactivity({ lastActiveAt: fiveMinsAgo, autoLockMinutes: 15, now, isColdStart: false }),
    false
  );
  assert.equal(
    sessionLock.shouldLockForInactivity({ lastActiveAt: twentyMinsAgo, autoLockMinutes: 15, now, isColdStart: false }),
    true
  );
  // "Off" (0) and suppressAutoLock always stay unlocked even on cold start
  assert.equal(
    sessionLock.shouldLockForInactivity({ lastActiveAt: twoHoursAgo, autoLockMinutes: 0, now, isColdStart: true }),
    false
  );
  assert.equal(
    sessionLock.shouldLockForInactivity({
      lastActiveAt: twoHoursAgo,
      autoLockMinutes: 15,
      now,
      isColdStart: true,
      suppressAutoLock: true,
    }),
    false
  );

  // 4. financeMath.ts: Accurate cycle normalization & budget share clamping
  assert.equal(financeMath.toMonthlyCost(120, 'yearly'), 10);
  assert.equal(financeMath.toMonthlyCost(30, 'quarterly'), 10);
  assert.equal(financeMath.toYearlyCost(10, 'monthly'), 120);
  assert.equal(financeMath.computeBudgetSharePct(50, 200), 25);
  assert.equal(financeMath.computeBudgetSharePct(500, 100), 100);
  assert.equal(financeMath.normalizeFlexibleDate('2026-12-08'), '2026-12-08');
  assert.equal(financeMath.normalizeFlexibleDate('2026-02-30'), null);

  // 5. reminderScheduler.ts: Schedules lead-day + due-day alarms cleanly & catches elapsed warranties
  const todayRef = new Date(2026, 11, 8, 8, 0, 0);
  const dueSub = {
    id: 'sub_1',
    name: 'Netflix',
    amount: 15.99,
    currency: 'USD',
    billingCycle: 'monthly',
    nextBillingDate: '2026-12-11',
    reminderDaysBefore: 3,
    isActive: true,
    category: 'Streaming',
  };
  const subPlans = reminderScheduler.buildSubscriptionReminders(dueSub, '09:00', undefined, todayRef);
  assert.ok(subPlans.length >= 2, 'Expected lead-day and due-day reminder candidates');
  assert.equal(reminderScheduler.formatLocalIsoDate(subPlans[0].triggerDate), '2026-12-08');

  const elapsedWar = {
    id: 'war_1',
    itemName: 'MacBook Pro',
    brand: 'Apple',
    serialNumber: 'SN123',
    purchaseDate: '2024-12-01',
    expiryDate: '2026-12-05',
    totalDurationDays: 734,
    daysRemaining: -3,
  };
  const warPlans = reminderScheduler.buildWarrantyReminders(elapsedWar, '09:00', todayRef);
  assert.ok(warPlans.some((p) => p.isElapsedAlert === true), 'Expected elapsed alert for expired warranty');

  console.log('ALL MOBILE UNIT TESTS PASSED (5 suites: crypto, scannerDateParser, sessionLock, financeMath, reminderScheduler)');
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
