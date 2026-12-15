/**
 * 纯 TypeScript 标准 SHA-256 / HMAC-SHA256 / PBKDF2-HMAC-SHA256 实现：
 * - 零三方依赖，兼容 Hermes、Node 与 Vitest 环境；
 * - 避免在应用锁 PIN 校验中跨原生桥接循环调用上万次 async digest，兼顾离线抗破解强度与手机端响应速度。
 */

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

function encodeUtf8(input: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        const cp = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        out.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
        i += 1;
        continue;
      }
      out.push(0xef, 0xbf, 0xbd);
    } else {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(out);
}

function sha256Compress(state: Uint32Array, block: Uint8Array, offset: number, w: Uint32Array): void {
  for (let i = 0; i < 16; i += 1) {
    const j = offset + i * 4;
    w[i] = ((block[j]! << 24) | (block[j + 1]! << 16) | (block[j + 2]! << 8) | block[j + 3]!) >>> 0;
  }
  for (let i = 16; i < 64; i += 1) {
    const w15 = w[i - 15]!;
    const w2 = w[i - 2]!;
    const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
    const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
    w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
  }

  let a = state[0]!;
  let b = state[1]!;
  let c = state[2]!;
  let d = state[3]!;
  let e = state[4]!;
  let f = state[5]!;
  let g = state[6]!;
  let h = state[7]!;

  for (let i = 0; i < 64; i += 1) {
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const ch = (e & f) ^ (~e & g);
    const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const temp2 = (S0 + maj) >>> 0;

    h = g;
    g = f;
    f = e;
    e = (d + temp1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (temp1 + temp2) >>> 0;
  }

  state[0] = (state[0]! + a) >>> 0;
  state[1] = (state[1]! + b) >>> 0;
  state[2] = (state[2]! + c) >>> 0;
  state[3] = (state[3]! + d) >>> 0;
  state[4] = (state[4]! + e) >>> 0;
  state[5] = (state[5]! + f) >>> 0;
  state[6] = (state[6]! + g) >>> 0;
  state[7] = (state[7]! + h) >>> 0;
}

export function sha256Bytes(data: Uint8Array): Uint8Array {
  const state = new Uint32Array(SHA256_INIT);
  const w = new Uint32Array(64);
  const totalLen = data.length;
  const paddedLen = Math.ceil((totalLen + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data, 0);
  padded[totalLen] = 0x80;
  const bitLenHi = Math.floor((totalLen * 8) / 0x100000000);
  const bitLenLo = (totalLen * 8) >>> 0;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    sha256Compress(state, padded, offset, w);
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) {
    outView.setUint32(i * 4, state[i]!, false);
  }
  return out;
}

/**
 * 预计算 HMAC-SHA256 内外两层初始状态，在 PBKDF2 迭代中复用，降低 50% 压缩次数。
 */
function createHmacSha256Runner(keyBytes: Uint8Array): (msg: Uint8Array, out: Uint8Array) => void {
  const blockKey = new Uint8Array(64);
  if (keyBytes.length > 64) {
    blockKey.set(sha256Bytes(keyBytes), 0);
  } else {
    blockKey.set(keyBytes, 0);
  }

  const iPad = new Uint8Array(64);
  const oPad = new Uint8Array(64);
  for (let i = 0; i < 64; i += 1) {
    iPad[i] = blockKey[i]! ^ 0x36;
    oPad[i] = blockKey[i]! ^ 0x5c;
  }

  const w = new Uint32Array(64);
  const innerInit = new Uint32Array(SHA256_INIT);
  sha256Compress(innerInit, iPad, 0, w);
  const outerInit = new Uint32Array(SHA256_INIT);
  sha256Compress(outerInit, oPad, 0, w);

  const innerState = new Uint32Array(8);
  const outerState = new Uint32Array(8);
  const outerBlock = new Uint8Array(64);
  outerBlock[32] = 0x80;
  // 外层总长 = 64(oPad) + 32(innerDigest) = 96 字节 = 768 bits
  outerBlock[62] = 0x03;
  outerBlock[63] = 0x00;

  return (msg: Uint8Array, out: Uint8Array) => {
    innerState.set(innerInit);
    const msgLen = msg.length;
    const paddedLen = Math.ceil((msgLen + 9) / 64) * 64;
    const padded = new Uint8Array(paddedLen);
    padded.set(msg, 0);
    padded[msgLen] = 0x80;
    const totalBytes = 64 + msgLen;
    const bitLenHi = Math.floor((totalBytes * 8) / 0x100000000);
    const bitLenLo = (totalBytes * 8) >>> 0;
    const view = new DataView(padded.buffer);
    view.setUint32(paddedLen - 8, bitLenHi, false);
    view.setUint32(paddedLen - 4, bitLenLo, false);

    for (let offset = 0; offset < paddedLen; offset += 64) {
      sha256Compress(innerState, padded, offset, w);
    }

    const outerBlockView = new DataView(outerBlock.buffer);
    for (let i = 0; i < 8; i += 1) {
      outerBlockView.setUint32(i * 4, innerState[i]!, false);
    }

    outerState.set(outerInit);
    sha256Compress(outerState, outerBlock, 0, w);
    const outView = new DataView(out.buffer);
    for (let i = 0; i < 8; i += 1) {
      outView.setUint32(i * 4, outerState[i]!, false);
    }
  };
}

/**
 * 标准 PBKDF2-HMAC-SHA256，派生 32 字节（64 位小写 hex）密钥。
 */
export function pbkdf2Sha256Hex(password: string, salt: string, iterations: number): string {
  const safeIterations = Math.max(1, Math.floor(iterations));
  const runHmac = createHmacSha256Runner(encodeUtf8(password));
  const saltBytes = encodeUtf8(salt);

  const firstInput = new Uint8Array(saltBytes.length + 4);
  firstInput.set(saltBytes, 0);
  firstInput[saltBytes.length + 3] = 1; // Block index = 1 (big-endian)

  const u = new Uint8Array(32);
  const dk = new Uint8Array(32);
  runHmac(firstInput, u);
  dk.set(u);

  for (let i = 1; i < safeIterations; i += 1) {
    runHmac(u, u);
    for (let j = 0; j < 32; j += 1) {
      dk[j] = dk[j]! ^ u[j]!;
    }
  }

  let hex = '';
  for (let i = 0; i < dk.length; i += 1) {
    hex += dk[i]!.toString(16).padStart(2, '0');
  }
  return hex;
}
