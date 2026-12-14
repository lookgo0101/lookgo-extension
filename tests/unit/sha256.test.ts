import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256 } from '../../src/core/sha256';

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

describe('sha256', () => {
  it('empty input', () => {
    expect(hex(sha256(new Uint8Array()))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('"abc"', () => {
    expect(hex(sha256(new TextEncoder().encode('abc')))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('matches node:crypto for 200 random inputs of length 0-300', () => {
    for (let i = 0; i < 200; i++) {
      const len = Math.floor(Math.random() * 301);
      const data = new Uint8Array(randomBytes(len));
      const want = createHash('sha256').update(data).digest('hex');
      expect(hex(sha256(data)), `len=${len}`).toBe(want);
    }
  });

  it('matches node:crypto at padding boundaries', () => {
    for (const len of [55, 56, 57, 63, 64, 65, 119, 120, 128]) {
      const data = new Uint8Array(randomBytes(len));
      expect(hex(sha256(data)), `len=${len}`).toBe(createHash('sha256').update(data).digest('hex'));
    }
  });
});
