declare module '@kayahr/text-encoding/no-encodings' {
  export class TextDecoder {
    constructor(label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean });
    readonly encoding: string;
    readonly fatal: boolean;
    decode(input?: Uint8Array, options?: { stream?: boolean }): string;
  }
  export class TextEncoder {
    constructor(label?: string);
    readonly encoding: string;
    encode(input?: string): Uint8Array;
  }
}

declare module '@kayahr/text-encoding/encodings/gbk';
declare module '@kayahr/text-encoding/encodings/gb18030';
