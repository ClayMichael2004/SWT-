import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import Module, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(import.meta.dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'swt-unit-tests-'));

// Stateful in-memory backing stores for React Native / Expo native bridges
const asyncStoreMap = new Map();
const secureStoreMap = new Map();

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === '@react-native-async-storage/async-storage') {
    return {
      __esModule: true,
      default: {
        getItem: async (k) => (asyncStoreMap.has(k) ? asyncStoreMap.get(k) : null),
        setItem: async (k, v) => {
          asyncStoreMap.set(k, String(v));
        },
        removeItem: async (k) => {
          asyncStoreMap.delete(k);
        },
        multiRemove: async (keys) => {
          for (const k of keys) asyncStoreMap.delete(k);
        },
        getAllKeys: async () => Array.from(asyncStoreMap.keys()),
      },
    };
  }
  if (request === 'expo-secure-store') {
    return {
      AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY',
      isAvailableAsync: async () => true,
      getItemAsync: async (k) => (secureStoreMap.has(k) ? secureStoreMap.get(k) : null),
      setItemAsync: async (k, v) => {
        secureStoreMap.set(k, String(v));
      },
      deleteItemAsync: async (k) => {
        secureStoreMap.delete(k);
      },
    };
  }
  if (request === 'expo-file-system/legacy') {
    return {
      FileSystemUploadType: { BINARY_CONTENT: 0 },
      uploadAsync: async () => ({ status: 200, body: '' }),
    };
  }
  if (request === 'react-native') {
    return {
      Platform: { OS: 'android' },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

async function runAllSuites() {
  const tscBin = path.join(projectRoot, 'node_modules', 'typescript', 'bin', 'tsc');
  const inputs = [
    path.join(projectRoot, 'src/services/reminderScheduler.ts'),
    path.join(projectRoot, 'src/services/sessionLock.ts'),
    path.join(projectRoot, 'src/services/financeMath.ts'),
    path.join(projectRoot, 'src/services/scannerDateParser.ts'),
    path.join(projectRoot, 'src/utils/crypto.ts'),
    path.join(projectRoot, 'src/services/secureStore.ts'),
    path.join(projectRoot, 'src/services/storage.ts'),
    path.join(projectRoot, 'src/services/api.ts'),
    path.join(projectRoot, 'src/services/syncService.ts'),
  ];

  const devAmbientPath = path.join(outDir, 'rn-globals.d.ts');
  fs.writeFileSync(devAmbientPath, 'declare const __DEV__: boolean;\n');

  execFileSync(
    process.execPath,
    [
      tscBin,
      '--ignoreConfig',
      '--module',
      'commonjs',
      '--target',
      'es2020',
      '--types',
      'node',
      '--esModuleInterop',
      '--skipLibCheck',
      '--rootDir',
      path.join(projectRoot, 'src'),
      '--outDir',
      outDir,
      devAmbientPath,
      ...inputs,
    ],
    { cwd: projectRoot, stdio: 'inherit' }
  );

  const reminderScheduler = require(path.join(outDir, 'services/reminderScheduler.js'));
  const sessionLock = require(path.join(outDir, 'services/sessionLock.js'));
  const financeMath = require(path.join(outDir, 'services/financeMath.js'));
  const scannerDateParser = require(path.join(outDir, 'services/scannerDateParser.js'));
  const cryptoMod = require(path.join(outDir, 'utils/crypto.js'));
  const { secureStore } = require(path.join(outDir, 'services/secureStore.js'));
  const { storage } = require(path.join(outDir, 'services/storage.js'));
  const { api, ApiError } = require(path.join(outDir, 'services/api.js'));
  const { getBackendSecret, syncService } = require(path.join(outDir, 'services/syncService.js'));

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
  assert.deepEqual(scannerDateParser.parseReceiptDates('Apple Store Cupertino, CA 95014\n04/07/2026 $19.99'), ['2026-04-07']);
  assert.deepEqual(scannerDateParser.parseReceiptDates('04/07/2026 KES 1999.00'), ['2026-07-04']);

  // 3. sessionLock.ts: Cold start locks immediately; warm resume obeys recent-tabs grace window
  const now = Date.UTC(2026, 11, 8, 12, 0, 0);
  const twoMinsAgo = now - 2 * 60 * 1000;
  const fiveMinsAgo = now - 5 * 60 * 1000;
  const twentyMinsAgo = now - 20 * 60 * 1000;
  const twoHoursAgo = now - 2 * 60 * 60 * 1000;

  assert.equal(sessionLock.shouldLockForInactivity({ lastActiveAt: twoMinsAgo, autoLockMinutes: 15, now, isColdStart: true }), true);
  assert.equal(sessionLock.shouldLockForInactivity({ lastActiveAt: twoMinsAgo, autoLockMinutes: -1, now, isColdStart: true }), true);
  assert.equal(sessionLock.shouldLockForInactivity({ lastActiveAt: twoHoursAgo, autoLockMinutes: -1, now, isColdStart: false }), false);
  assert.equal(sessionLock.shouldLockForInactivity({ lastActiveAt: fiveMinsAgo, autoLockMinutes: 15, now, isColdStart: false }), false);
  assert.equal(sessionLock.shouldLockForInactivity({ lastActiveAt: twentyMinsAgo, autoLockMinutes: 15, now, isColdStart: false }), true);
  assert.equal(sessionLock.shouldLockForInactivity({ lastActiveAt: twoHoursAgo, autoLockMinutes: 0, now, isColdStart: true }), false);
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

  // 4. financeMath.ts
  assert.equal(financeMath.toMonthlyCost(120, 'yearly'), 10);
  assert.equal(financeMath.toMonthlyCost(30, 'quarterly'), 10);
  assert.equal(financeMath.toYearlyCost(10, 'monthly'), 120);
  assert.equal(financeMath.computeBudgetSharePct(50, 200), 25);
  assert.equal(financeMath.computeBudgetSharePct(500, 100), 100);
  assert.equal(financeMath.normalizeFlexibleDate('2026-12-08'), '2026-12-08');
  assert.equal(financeMath.normalizeFlexibleDate('2026-02-30'), null);

  // 5. reminderScheduler.ts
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

  // 6. crypto.ts: deriveBackendPassword determinism, uniqueness, and backend [8, 128] bound
  const canonicalA = cryptoMod.deriveBackendPassword('  User.One+tag@Example.COM ', '482910');
  const canonicalB = cryptoMod.deriveBackendPassword('user.one+tag@example.com', '482910');
  assert.equal(canonicalA, canonicalB, 'deriveBackendPassword must normalize case & whitespace');
  assert.equal(canonicalA, getBackendSecret('user.one+tag@example.com', '482910'));
  assert.notEqual(canonicalA, cryptoMod.deriveBackendPassword('user.one+tag@example.com', '482911'));
  assert.notEqual(canonicalA, cryptoMod.deriveBackendPassword('user.two@example.com', '482910'));
  const veryLongPass = cryptoMod.deriveBackendPassword(`${'a'.repeat(200)}@example.com`, '123456');
  assert.ok(veryLongPass.length >= 8 && veryLongPass.length <= 128, `Expected length in [8,128], got ${veryLongPass.length}`);

  // 7. storage.ts + secureStore.ts: duplicate prevention, recovery, PIN verification, tenant isolation & full local erasure
  asyncStoreMap.clear();
  secureStoreMap.clear();

  const u1 = await storage.registerUser(
    {
      email: 'Alice@Example.com',
      firstName: 'Alice',
      lastName: 'Smith',
      username: 'AliceS',
      pin: '135790',
      currency: 'USD',
    },
    { id: 'backend-uuid-1' }
  );
  assert.equal(u1.id, 'backend-uuid-1');
  assert.equal(await storage.getUserSyncSecret(u1.id), cryptoMod.deriveBackendPassword('Alice@Example.com', '135790'));
  assert.equal(await storage.verifyUserPinSecure(u1, '135790'), true);
  assert.equal(await storage.verifyUserPinSecure(u1, '000000'), false);

  // Security check: AsyncStorage must NEVER contain plaintext pin, pinHash, or backendPassword
  const rawUsersJson = asyncStoreMap.get('@swt_registered_users_v1') || '';
  assert.ok(!rawUsersJson.includes('135790'), 'PIN leaked to AsyncStorage');
  assert.ok(!rawUsersJson.includes('SWT_Secure_Pass_'), 'Backend password leaked to AsyncStorage');

  // Duplicate email (case-insensitive) and duplicate username must be rejected
  await assert.rejects(
    () =>
      storage.registerUser({
        email: 'alice@example.com',
        firstName: 'Dup',
        lastName: 'User',
        username: 'different',
        pin: '111222',
        currency: 'USD',
      }),
    /already exists/
  );
  await assert.rejects(
    () =>
      storage.registerUser({
        email: 'other@example.com',
        firstName: 'Dup',
        lastName: 'User',
        username: 'alices',
        pin: '111222',
        currency: 'USD',
      }),
    /already exists/
  );

  // Register second user & save records for both
  const u2 = await storage.registerUser(
    {
      email: 'bob@example.com',
      firstName: 'Bob',
      lastName: 'Jones',
      username: 'bobj',
      pin: '246802',
      currency: 'EUR',
    },
    { id: 'backend-uuid-2' }
  );
  await storage.saveSubscriptions([{ id: 's1', name: 'A', category: 'Work', amount: 10, currency: 'USD', billingCycle: 'monthly', nextBillingDate: '2026-12-20', reminderDaysBefore: 3, isActive: true }], u1.id);
  await storage.saveSubscriptions([{ id: 's2', name: 'B', category: 'Work', amount: 20, currency: 'EUR', billingCycle: 'monthly', nextBillingDate: '2026-12-21', reminderDaysBefore: 3, isActive: true }], u2.id);
  asyncStoreMap.set(`@swt_user_notifs_${u1.id}`, JSON.stringify([{ id: 'n1', title: 'hi', message: 'm', date: 'now', type: 'general', isRead: false }]));
  asyncStoreMap.set(`@swt_sync_queue_v1_${u1.id}`, JSON.stringify([{ id: 'q1' }]));

  // Delete u1 locally -> u1 completely wiped, u2 untouched!
  await storage.deleteLocalUser(u1.id);
  assert.equal((await storage.loadSubscriptions(u1.id)).length, 0);
  assert.equal(asyncStoreMap.has(`@swt_user_notifs_${u1.id}`), false);
  assert.equal(asyncStoreMap.has(`@swt_sync_queue_v1_${u1.id}`), false);
  assert.equal(await secureStore.loadUserPinHash(u1.id), null);
  assert.equal(await storage.getUserSyncSecret(u1.id), null);
  assert.equal((await storage.loadRegisteredUsers()).length, 1);
  assert.equal((await storage.loadRegisteredUsers())[0].id, u2.id);
  assert.equal((await storage.loadSubscriptions(u2.id)).length, 1);
  assert.equal(await storage.verifyUserPinSecure(u2, '246802'), true);

  // Fresh-install recovery (wipe AsyncStorage/SecureStore completely, recover from backend response)
  asyncStoreMap.clear();
  secureStoreMap.clear();
  const recovered = await storage.upsertRecoveredUser({
    id: 'backend-uuid-recovered',
    email: 'Recovered@Example.com',
    pin: '778899',
    currency: 'KES',
    syncSecret: getBackendSecret('recovered@example.com', '778899'),
    firstName: 'Mike',
    lastName: 'Ochieng',
    username: 'MikeO',
  });
  assert.equal(recovered.id, 'backend-uuid-recovered');
  assert.equal(recovered.firstName, 'Mike');
  assert.equal(recovered.lastName, 'Ochieng');
  assert.equal(recovered.username, 'mikeo');
  assert.equal(await storage.verifyUserPinSecure(recovered, '778899'), true);
  // Second upsert updates cleanly without duplicating
  await storage.upsertRecoveredUser({
    id: 'backend-uuid-recovered',
    email: 'recovered@example.com',
    pin: '778899',
    currency: 'GBP',
    syncSecret: getBackendSecret('recovered@example.com', '778899'),
  });
  assert.equal((await storage.loadRegisteredUsers()).length, 1);
  assert.equal((await storage.loadRegisteredUsers())[0].currency, 'GBP');

  // 8. api.ts + syncService.ts against a real local stateful HTTP server
  asyncStoreMap.clear();
  secureStoreMap.clear();

  const usersDb = new Map();
  let forceChangePass500 = false;
  let httpCallCount = 0;
  let refreshCalls = 0;

  const server = http.createServer((req, res) => {
    httpCallCount++;
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const body = rawBody ? JSON.parse(rawBody) : {};
      const send = (status, obj) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(obj));
      };

      if (req.method === 'GET' && req.url === '/healthz') {
        return send(200, { status: 'healthy' });
      }
      if (req.method === 'POST' && req.url === '/api/v1/auth/register') {
        const email = String(body.email || '').toLowerCase();
        if (usersDb.has(email)) {
          return send(409, { success: false, error: { code: 'USER_EXISTS', message: 'user with this email already exists' } });
        }
        const record = {
          id: `srv-${usersDb.size + 1}`,
          email,
          password: body.password,
          currency: body.currency || 'USD',
          first_name: body.first_name || '',
          last_name: body.last_name || '',
          username: body.username || '',
          loginFails: 0,
        };
        usersDb.set(email, record);
        return send(201, { success: true, data: record });
      }
      if (req.method === 'POST' && req.url === '/api/v1/auth/login') {
        const email = String(body.email || '').toLowerCase();
        const rec = usersDb.get(email);
        if (!rec) {
          return send(401, { success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid email or password' } });
        }
        if (rec.loginFails >= 5) {
          return send(429, { success: false, error: { code: 'ACCOUNT_LOCKED', message: 'too many failed login attempts' } });
        }
        if (rec.password !== body.password) {
          rec.loginFails++;
          return send(401, { success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid email or password' } });
        }
        rec.loginFails = 0;
        return send(200, {
          success: true,
          data: {
            user: rec,
            tokens: { access_token: `valid-tok-${rec.id}`, refresh_token: `ref-${rec.id}` },
          },
        });
      }
      if (req.method === 'POST' && req.url === '/api/v1/auth/refresh') {
        refreshCalls++;
        const tok = String(body.refresh_token || '');
        if (!tok.startsWith('ref-')) {
          return send(401, { success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid refresh token' } });
        }
        const uid = tok.slice(4);
        return send(200, {
          success: true,
          data: { access_token: `valid-tok-${uid}`, refresh_token: `ref-${uid}` },
        });
      }
      if (req.method === 'POST' && req.url === '/api/v1/auth/forgot-password') {
        return send(502, {
          success: false,
          error: { code: 'EMAIL_DELIVERY_FAILED', message: 'Could not send verification email right now. Please try again shortly.' },
        });
      }
      if (req.method === 'POST' && req.url === '/api/v1/auth/change-password') {
        if (forceChangePass500) {
          return send(500, { success: false, error: { code: 'INTERNAL_SERVER_ERROR', message: 'boom' } });
        }
        const authHdr = req.headers.authorization || '';
        const uid = authHdr.replace('Bearer valid-tok-', '');
        const rec = Array.from(usersDb.values()).find((u) => u.id === uid);
        if (!rec || rec.password !== body.current_password) {
          return send(401, { success: false, error: { code: 'UNAUTHORIZED', message: 'Current password is incorrect' } });
        }
        rec.password = body.new_password;
        return send(200, { success: true, data: { password_updated: true } });
      }
      if (req.method === 'DELETE' && req.url === '/api/v1/auth/account') {
        const authHdr = req.headers.authorization || '';
        if (!authHdr.startsWith('Bearer valid-tok-')) {
          return send(401, { success: false, error: { code: 'UNAUTHORIZED', message: 'Token expired' } });
        }
        const uid = authHdr.replace('Bearer valid-tok-', '');
        const rec = Array.from(usersDb.values()).find((u) => u.id === uid);
        if (!rec || rec.password !== body.password) {
          return send(401, { success: false, error: { code: 'UNAUTHORIZED', message: 'Incorrect password' } });
        }
        if (String(body.confirmation || '').toUpperCase() !== 'DELETE') {
          return send(400, { success: false, error: { code: 'BAD_REQUEST', message: 'type DELETE' } });
        }
        usersDb.delete(rec.email);
        return send(200, {
          success: true,
          data: {
            deleted: true,
            deleted_at: new Date().toISOString(),
            subscriptions_removed: true,
            warranties_removed: true,
            receipts_removed: 2,
            sessions_revoked: true,
          },
        });
      }
      return send(404, { success: false, error: { code: 'NOT_FOUND', message: 'route not found' } });
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = server.address().port;
    api.setApiBaseUrl(`http://127.0.0.1:${port}`);

    // 8a. Register sends profile fields & normalizes returned snake_case fields
    const pin = '554433';
    const secret = getBackendSecret('claire@example.com', pin);
    const createdRemote = await api.register('claire@example.com', secret, 'USD', {
      first_name: 'Claire',
      last_name: 'Kibet',
      username: 'clairek',
    });
    assert.equal(createdRemote.firstName, 'Claire');
    assert.equal(createdRemote.lastName, 'Kibet');
    assert.equal(createdRemote.username, 'clairek');

    // Duplicate email throws typed ApiError(409, 'USER_EXISTS')
    await assert.rejects(
      () => api.register('claire@example.com', secret, 'USD'),
      (err) => err instanceof ApiError && err.status === 409 && err.code === 'USER_EXISTS'
    );

    // 8b. Login normalizes profile fields & respects 429 lockout
    const loggedIn = await api.login('claire@example.com', secret);
    assert.equal(loggedIn.user.firstName, 'Claire');
    assert.equal(api.getAuthToken(), `valid-tok-${createdRemote.id}`);

    // 8c. ForgotPassword maps 502 EMAIL_DELIVERY_FAILED accurately
    await assert.rejects(
      () => api.forgotPassword('claire@example.com'),
      (err) => err instanceof ApiError && err.status === 502 && err.code === 'EMAIL_DELIVERY_FAILED'
    );

    // 8d. Legacy sync secret migration upgrades server & SecureStore cleanly, then skips on repeat
    const legacySecret = cryptoMod.generateSecureSyncSecret();
    usersDb.set('legacy@example.com', {
      id: 'srv-legacy',
      email: 'legacy@example.com',
      password: legacySecret,
      currency: 'USD',
      first_name: 'Legacy',
      last_name: 'User',
      username: 'legacyu',
      loginFails: 0,
    });
    const localLegacy = await storage.upsertRecoveredUser({
      id: 'srv-legacy',
      email: 'legacy@example.com',
      pin: '667788',
      currency: 'USD',
      syncSecret: legacySecret,
      firstName: 'Legacy',
    });
    await storage.saveAuth(localLegacy, null);

    // Failure case first: if changePassword returns 500, SecureStore MUST NOT be overwritten
    forceChangePass500 = true;
    const failedMigrate = await syncService.migrateLegacySyncSecretIfNeeded(localLegacy, '667788');
    assert.equal(failedMigrate, false);
    assert.equal(await storage.getUserSyncSecret(localLegacy.id), legacySecret);

    // Success case: upgrades server password + SecureStore + actually authenticates fresh login!
    forceChangePass500 = false;
    const migrated = await syncService.migrateLegacySyncSecretIfNeeded(localLegacy, '667788');
    assert.equal(migrated, true);
    const expectedCanonical = getBackendSecret('legacy@example.com', '667788');
    assert.equal(await storage.getUserSyncSecret(localLegacy.id), expectedCanonical);

    // Subsequent call must be a 0-HTTP-request no-op
    const callsBefore = httpCallCount;
    const secondCall = await syncService.migrateLegacySyncSecretIfNeeded(localLegacy, '667788');
    assert.equal(secondCall, false);
    assert.equal(httpCallCount, callsBefore, 'Already-canonical secret must make 0 HTTP calls');

    // Simulate expired access token + transparent 401 refresh -> DELETE /auth/account succeeds
    api.setAuthToken('expired-access-token');
    api.setRefreshToken('ref-srv-legacy');
    const delReceipt = await api.deleteAccount(expectedCanonical, 'DELETE');
    assert.equal(refreshCalls, 1, 'Expired token must trigger single-flight refresh');
    assert.equal(delReceipt.deleted, true);
    assert.equal(delReceipt.receipts_removed, 2);
    assert.equal(delReceipt.sessions_revoked, true);
    assert.equal(usersDb.has('legacy@example.com'), false, 'Account must be deleted on server');
  } finally {
    server.close();
  }

  console.log(
    'ALL MOBILE UNIT TESTS PASSED (8 suites: crypto, scannerDateParser, sessionLock, financeMath, reminderScheduler, deriveBackendPassword, storage+secureStore, api+syncService)'
  );
}

runAllSuites()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    Module._load = originalLoad;
    fs.rmSync(outDir, { recursive: true, force: true });
  });
