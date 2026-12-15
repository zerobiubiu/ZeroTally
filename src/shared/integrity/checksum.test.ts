import { describe, expect, it } from 'vitest';
import { CHECKSUM_ALGORITHM, computeJsonChecksum } from './checksum';

describe('shared/integrity/checksum 确定性指纹', () => {
  it('对象键顺序无关且忽略 undefined 字段，输出 16 位十六进制指纹', () => {
    expect(CHECKSUM_ALGORITHM).toBe('fnv1a-64-v1');
    const a = computeJsonChecksum({ b: 2, a: 1, c: undefined, nested: { y: true, x: 'ok' } });
    const b = computeJsonChecksum({ nested: { x: 'ok', y: true }, a: 1, b: 2 });
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).toBe(b);
  });

  it('包含自有 "__proto__" 键的对象指纹稳定且不会被原型 setter 吞掉', () => {
    const withProtoA = JSON.parse('{"__proto__":{"role":"admin"},"a":1}') as Record<string, unknown>;
    const withProtoAReordered = JSON.parse('{"a":1,"__proto__":{"role":"admin"}}') as Record<
      string,
      unknown
    >;
    const withProtoB = JSON.parse('{"__proto__":{"role":"user"},"a":1}') as Record<string, unknown>;
    const withoutProto = { a: 1 };

    const hashA = computeJsonChecksum(withProtoA);
    const hashAReordered = computeJsonChecksum(withProtoAReordered);
    const hashB = computeJsonChecksum(withProtoB);
    const hashPlain = computeJsonChecksum(withoutProto);

    expect(hashA).toBe(hashAReordered);
    expect(hashA).not.toBe(hashPlain);
    expect(hashA).not.toBe(hashB);
  });
});
