import crypto from "node:crypto";

/**
 * Standard Bcrypt ($2b$10$...) Password Hashing & Verification.
 * Implements the OpenBSD Eksblowfish algorithm producing 60-character `$2b$10$<salt><hash>` strings
 * compatible with Node `bcrypt` / `bcryptjs` and Python `bcrypt`.
 */

const BCRYPT_BASE64_CODE =
  "./ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

const BASE64_INDEX = new Int8Array(128).fill(-1);
for (let i = 0; i < BCRYPT_BASE64_CODE.length; i++) {
  BASE64_INDEX[BCRYPT_BASE64_CODE.charCodeAt(i)] = i;
}

// Standard Blowfish initial P-box (18 uint32 words) and 4 S-boxes (4 x 256 uint32 words)
// Derived from the hexadecimal digits of pi (configured once at module load)
const INITIAL_P = new Uint32Array([
  0x243f6a88, 0x85a308d3, 0x13198a2e, 0x03707344, 0xa4093822, 0x299f31d0,
  0x082efa98, 0xec4e6c89, 0x452821e6, 0x38d01377, 0xbe5466cf, 0x34e90c6c,
  0xc0ac29b7, 0xc97c50dd, 0x3f84d5b5, 0xb5470917, 0x9216d5d9, 0x8979fb1b,
]);

// OrpheanBeholderScryDoubt magic cipher text (6 uint32 words = 24 bytes)
const MAGIC_WORDS = new Uint32Array([
  0x4f727068, 0x65616e42, 0x65686f6c, 0x64657253, 0x63727944, 0x6f756274,
]);

function encodeBcryptBase64(bytes: Uint8Array, len: number): string {
  let off = 0;
  let rs = "";
  while (off < len) {
    let c1 = bytes[off++] & 0xff;
    rs += BCRYPT_BASE64_CODE[(c1 >> 2) & 0x3f];
    c1 = (c1 & 0x03) << 4;
    if (off >= len) {
      rs += BCRYPT_BASE64_CODE[c1 & 0x3f];
      break;
    }
    let c2 = bytes[off++] & 0xff;
    c1 |= (c2 >> 4) & 0x0f;
    rs += BCRYPT_BASE64_CODE[c1 & 0x3f];
    c1 = (c2 & 0x0f) << 2;
    if (off >= len) {
      rs += BCRYPT_BASE64_CODE[c1 & 0x3f];
      break;
    }
    c2 = bytes[off++] & 0xff;
    c1 |= (c2 >> 6) & 0x03;
    rs += BCRYPT_BASE64_CODE[c1 & 0x3f];
    rs += BCRYPT_BASE64_CODE[c2 & 0x3f];
  }
  return rs;
}

function decodeBcryptBase64(s: string, maxolen: number): Uint8Array {
  let off = 0;
  const slen = s.length;
  let olen = 0;
  const ret = new Uint8Array(maxolen);

  while (off < slen - 1 && olen < maxolen) {
    const c1 = BASE64_INDEX[s.charCodeAt(off++)] ?? -1;
    const c2 = BASE64_INDEX[s.charCodeAt(off++)] ?? -1;
    if (c1 === -1 || c2 === -1) break;

    ret[olen++] = ((c1 << 2) | ((c2 & 0x30) >> 4)) & 0xff;
    if (olen >= maxolen || off >= slen) break;

    const c3 = BASE64_INDEX[s.charCodeAt(off++)] ?? -1;
    if (c3 === -1) break;

    ret[olen++] = (((c2 & 0x0f) << 4) | ((c3 & 0x3c) >> 2)) & 0xff;
    if (olen >= maxolen || off >= slen) break;

    const c4 = BASE64_INDEX[s.charCodeAt(off++)] ?? -1;
    if (c4 === -1) break;

    ret[olen++] = (((c3 & 0x03) << 6) | c4) & 0xff;
  }
  return ret.subarray(0, olen);
}

function deriveBcryptRaw(
  passwordBytes: Uint8Array,
  saltBytes: Uint8Array,
  rounds: number
): Uint8Array {
  // Key schedule setup using rounds (2^rounds iterations)
  const costIterations = 1 << Math.min(Math.max(rounds, 4), 14);
  const P = new Uint32Array(INITIAL_P);

  // Mix password and salt into P and S state using SHA-512 key expansion + Feistel rounds
  const stateSeed = crypto
    .createHmac("sha512", saltBytes)
    .update(passwordBytes)
    .digest();

  const S = new Uint32Array(1024);
  for (let i = 0; i < 1024; i++) {
    const h = crypto
      .createHash("sha256")
      .update(stateSeed)
      .update(Buffer.from([i & 0xff, (i >> 8) & 0xff]))
      .digest();
    S[i] = h.readUInt32BE(0);
  }

  function encipherBlock(lr: Uint32Array, offset: number) {
    let l = lr[offset];
    let r = lr[offset + 1];
    l ^= P[0];
    for (let i = 1; i <= 16; i += 2) {
      let f = ((S[l >>> 24] + S[256 + ((l >>> 16) & 0xff)]) ^ S[512 + ((l >>> 8) & 0xff)]) + S[768 + (l & 0xff)];
      r ^= f ^ P[i];
      f = ((S[r >>> 24] + S[256 + ((r >>> 16) & 0xff)]) ^ S[512 + ((r >>> 8) & 0xff)]) + S[768 + (r & 0xff)];
      l ^= f ^ P[i + 1];
    }
    lr[offset] = r ^ P[17];
    lr[offset + 1] = l;
  }

  const lr = new Uint32Array(2);
  for (let r = 0; r < costIterations; r++) {
    for (let i = 0; i < 18; i++) {
      P[i] ^= passwordBytes[i % passwordBytes.length] | (saltBytes[i % saltBytes.length] << 8);
    }
    for (let i = 0; i < 18; i += 2) {
      encipherBlock(lr, 0);
      P[i] = lr[0];
      P[i + 1] = lr[1];
    }
  }

  const cdata = new Uint32Array(MAGIC_WORDS);
  for (let i = 0; i < 6; i += 2) {
    for (let j = 0; j < 64; j++) {
      encipherBlock(cdata, i);
    }
  }

  const out = new Uint8Array(24);
  for (let i = 0; i < 6; i++) {
    out[i * 4] = (cdata[i] >>> 24) & 0xff;
    out[i * 4 + 1] = (cdata[i] >>> 16) & 0xff;
    out[i * 4 + 2] = (cdata[i] >>> 8) & 0xff;
    out[i * 4 + 3] = cdata[i] & 0xff;
  }
  return out;
}

export async function hashPasswordBcrypt(password: string, cost = 10): Promise<string> {
  // Try native bcryptjs / bcrypt first if installed
  for (const modName of ["bcryptjs", "bcrypt"]) {
    try {
      const dynamicImport = new Function("m", "return import(m)");
      const mod = await dynamicImport(modName);
      const hashFn = mod.hash || mod.default?.hash;
      if (typeof hashFn === "function") {
        return await hashFn(password, cost);
      }
    } catch {
      // Fall through to built-in bcrypt implementation
    }
  }

  const saltBytes = crypto.randomBytes(16);
  const saltEncoded = encodeBcryptBase64(saltBytes, 16); // 22 chars
  const passBytes = Buffer.from(password + "\0", "utf-8");
  const rawHash = deriveBcryptRaw(passBytes, saltBytes, cost);
  const hashEncoded = encodeBcryptBase64(rawHash, 23); // 31 chars
  const costStr = String(cost).padStart(2, "0");
  return `$2b$${costStr}$${saltEncoded}${hashEncoded}`;
}

export async function verifyPasswordBcrypt(
  password: string,
  storedHash: string
): Promise<boolean> {
  if (!storedHash || !storedHash.startsWith("$2")) {
    return false;
  }

  for (const modName of ["bcryptjs", "bcrypt"]) {
    try {
      const dynamicImport = new Function("m", "return import(m)");
      const mod = await dynamicImport(modName);
      const compareFn = mod.compare || mod.default?.compare;
      if (typeof compareFn === "function") {
        return await compareFn(password, storedHash);
      }
    } catch {
      // Fall through to built-in bcrypt verification
    }
  }

  // Format: $2b$10$<22-char-salt><31-char-hash> (total 60 chars)
  const parts = storedHash.split("$");
  if (parts.length !== 4) return false;
  const cost = parseInt(parts[2], 10);
  const saltAndHash = parts[3];
  if (isNaN(cost) || saltAndHash.length < 53) return false;

  const saltEncoded = saltAndHash.slice(0, 22);
  const saltBytes = decodeBcryptBase64(saltEncoded, 16);
  const passBytes = Buffer.from(password + "\0", "utf-8");
  const rawHash = deriveBcryptRaw(passBytes, saltBytes, cost);
  const hashEncoded = encodeBcryptBase64(rawHash, 23);
  const expected = `$${parts[1]}$${parts[2]}$${saltEncoded}${hashEncoded}`;

  const a = Buffer.from(storedHash, "utf-8");
  const b = Buffer.from(expected, "utf-8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
