// Pure TypeScript FIPS 180-4 SHA-256, RFC 2104 HMAC-SHA256, and PBKDF2-HMAC-SHA256
// Zero external native crypto dependencies — works identically in Node, Metro, Web, and Hermes.

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INIT = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

const DEFAULT_PBKDF2_ITERATIONS = 10000;

function utf8ToBytes(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0xd800 || code >= 0xe000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      i++;
      const low = str.charCodeAt(i);
      code = 0x10000 + (((code & 0x3ff) << 10) | (low & 0x3ff));
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(bytes);
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    out += (b < 16 ? '0' : '') + b.toString(16);
  }
  return out;
}

export function sha256Bytes(data: Uint8Array): Uint8Array {
  const bitLen = data.length * 8;
  const paddedLen = (((data.length + 8) >> 6) + 1) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data, 0);
  padded[data.length] = 0x80;

  // Write big-endian 64-bit bit length
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  padded[paddedLen - 8] = (highBits >>> 24) & 0xff;
  padded[paddedLen - 7] = (highBits >>> 16) & 0xff;
  padded[paddedLen - 6] = (highBits >>> 8) & 0xff;
  padded[paddedLen - 5] = highBits & 0xff;
  padded[paddedLen - 4] = (lowBits >>> 24) & 0xff;
  padded[paddedLen - 3] = (lowBits >>> 16) & 0xff;
  padded[paddedLen - 2] = (lowBits >>> 8) & 0xff;
  padded[paddedLen - 1] = lowBits & 0xff;

  let h0 = SHA256_INIT[0];
  let h1 = SHA256_INIT[1];
  let h2 = SHA256_INIT[2];
  let h3 = SHA256_INIT[3];
  let h4 = SHA256_INIT[4];
  let h5 = SHA256_INIT[5];
  let h6 = SHA256_INIT[6];
  let h7 = SHA256_INIT[7];

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      const idx = offset + i * 4;
      w[i] =
        ((padded[idx] << 24) |
          (padded[idx + 1] << 16) |
          (padded[idx + 2] << 8) |
          padded[idx + 3]) >>>
        0;
    }

    for (let i = 16; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }

    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    h5 = (h5 + f) | 0;
    h6 = (h6 + g) | 0;
    h7 = (h7 + h) | 0;
  }

  const out = new Uint8Array(32);
  const words = [h0, h1, h2, h3, h4, h5, h6, h7];
  for (let i = 0; i < 8; i++) {
    const val = words[i] >>> 0;
    out[i * 4] = (val >>> 24) & 0xff;
    out[i * 4 + 1] = (val >>> 16) & 0xff;
    out[i * 4 + 2] = (val >>> 8) & 0xff;
    out[i * 4 + 3] = val & 0xff;
  }
  return out;
}

export function sha256(input: string): string {
  return bytesToHex(sha256Bytes(utf8ToBytes(input)));
}

export function hmacSha256Bytes(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64;
  let normKey = key;
  if (normKey.length > blockSize) {
    normKey = sha256Bytes(normKey);
  }
  const ipad = new Uint8Array(blockSize + message.length);
  const opad = new Uint8Array(blockSize + 32);
  for (let i = 0; i < blockSize; i++) {
    const kb = i < normKey.length ? normKey[i] : 0;
    ipad[i] = kb ^ 0x36;
    opad[i] = kb ^ 0x5c;
  }
  ipad.set(message, blockSize);
  const innerHash = sha256Bytes(ipad);
  opad.set(innerHash, blockSize);
  return sha256Bytes(opad);
}

export function pbkdf2Sha256(
  password: string,
  salt: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS
): string {
  const passBytes = utf8ToBytes(password);
  const saltBytes = utf8ToBytes(salt);

  // Single 32-byte block (INT_32_BE(1))
  const blockInput = new Uint8Array(saltBytes.length + 4);
  blockInput.set(saltBytes, 0);
  blockInput[saltBytes.length] = 0;
  blockInput[saltBytes.length + 1] = 0;
  blockInput[saltBytes.length + 2] = 0;
  blockInput[saltBytes.length + 3] = 1;

  let u = hmacSha256Bytes(passBytes, blockInput);
  const dk = new Uint8Array(u);

  for (let i = 1; i < iterations; i++) {
    u = hmacSha256Bytes(passBytes, u);
    for (let j = 0; j < 32; j++) {
      dk[j] ^= u[j];
    }
  }

  return bytesToHex(dk);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function hashPin(pin: string, salt: string): string {
  const derived = pbkdf2Sha256(pin, `swt_pin_salt_v1:${salt}`, DEFAULT_PBKDF2_ITERATIONS);
  return `pbkdf2_v1$${DEFAULT_PBKDF2_ITERATIONS}$${derived}`;
}

export function isLegacyPinHash(storedHash?: string): boolean {
  return Boolean(storedHash && !storedHash.startsWith('pbkdf2_v1$'));
}

// Constant-time PIN verification supporting PBKDF2-v1 and legacy single-round SHA-256 hashes
export function verifyPin(enteredPin: string, salt: string, storedHash: string): boolean {
  if (!storedHash) return false;
  if (storedHash.startsWith('pbkdf2_v1$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const iter = parseInt(parts[1], 10);
    if (!Number.isFinite(iter) || iter < 1000 || iter > 200000) {
      return false;
    }
    const derived = pbkdf2Sha256(enteredPin, `swt_pin_salt_v1:${salt}`, iter);
    return constantTimeEqual(derived, parts[2]);
  }
  // Legacy fallback for accounts created before PBKDF2 hardening
  const legacy = sha256(`swt_pin_salt:${salt}:${enteredPin}`);
  return constantTimeEqual(legacy, storedHash);
}

// Generates a 256-bit (64-hex-char) device-bound sync secret for backend authentication
export function generateSecureSyncSecret(): string {
  const bytes = new Uint8Array(32);
  const cryptoObj = typeof globalThis !== 'undefined' ? (globalThis as any).crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
    return `SwtSync_${bytesToHex(bytes)}!`;
  }
  // Fallback mixing high-res entropy through SHA-256
  const perfNow =
    typeof globalThis !== 'undefined' &&
    typeof (globalThis as any).performance?.now === 'function'
      ? (globalThis as any).performance.now()
      : '';
  const entropy = `${Date.now()}:${Math.random()}:${Math.random()}:${perfNow}`;
  return `SwtSync_${sha256(entropy)}!`;
}

// Canonical deterministic backend credential bound to normalized email + 6-digit PIN
// so users can sign back in after uninstalling/reinstalling on any device.
export function deriveBackendPassword(email: string, pin: string = '123456'): string {
  const cleanEmail = email.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const raw = `SWT_Secure_Pass_${cleanEmail}_${pin}!`;
  return raw.length > 128 ? raw.slice(0, 128) : raw;
}
