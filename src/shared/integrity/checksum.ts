/**
 * 确定性 64 位 FNV-1a 内容校验指纹（纯 JS 32 位双字实现，React Native 与 Node 测试环境输出 100% 一致，零平台依赖）。
 * 使用高/低两个无符号 32 位字复现 64 位乘法，避免逐字符创建 BigInt 造成的导出/导入热点；
 * 偏移基 0xcbf29ce484222325 与质数 0x100000001b3 的输出与旧 BigInt 实现逐位一致。
 * 用于为导出 JSON 附加完整性校验指纹，导入时可识别文件是否损坏或经过手动修改。
 */

export const CHECKSUM_ALGORITHM = 'fnv1a-64-v1' as const;

// 质数 0x100000001b3 = 高 32 位 0x100、低 32 位 0x1b3
const FNV_PRIME_HIGH = 0x100;
const FNV_PRIME_LOW = 0x1b3;

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    // 使用无原型对象 + defineProperty，避免键名为 "__proto__" 时触发原型 setter 丢键
    const sorted = Object.create(null) as Record<string, unknown>;
    for (const [k, v] of entries) {
      Object.defineProperty(sorted, k, {
        value: canonicalizeValue(v),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return sorted;
  }
  return value;
}

export function computeJsonChecksum(data: unknown): string {
  const canonical = JSON.stringify(canonicalizeValue(data));
  let high = 0xcbf29ce4;
  let low = 0x84222325;
  for (let i = 0; i < canonical.length; i += 1) {
    low = (low ^ canonical.charCodeAt(i)) >>> 0;
    // 低 32 位乘积不超过 2^32 * 0x1b3 < 2^53，可由 double 精确表示并拆出进位
    const productLow = low * FNV_PRIME_LOW;
    const carry = Math.floor(productLow / 0x100000000);
    const nextLow = productLow >>> 0;
    const nextHigh = (Math.imul(high, FNV_PRIME_LOW) + low * FNV_PRIME_HIGH + carry) >>> 0;
    low = nextLow;
    high = nextHigh;
  }
  return `${high.toString(16).padStart(8, '0')}${low.toString(16).padStart(8, '0')}`;
}
