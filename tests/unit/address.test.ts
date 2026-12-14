import { describe, expect, it } from 'vitest';
import {
  diffMask,
  extractAddresses,
  looksSimilar,
  parseAddress,
  shortAddress,
  type Address,
} from '../../src/core/address';

const TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const TRON2 = 'TNPeeaaFB7K9cmo4uQpcU32zGK8G1NYqeL';
const EVM = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const EVM_LOWER = '0xdac17f958d2ee523a2206206994597c13d831ec7';

describe('extractAddresses', () => {
  it('extracts a TRON address from text', () => {
    expect(extractAddresses(`转到 ${TRON} 谢谢`)).toEqual([{ chain: 'TRON', value: TRON }]);
  });

  it('rejects bad checksum', () => {
    expect(extractAddresses(TRON.slice(0, 33) + 'u')).toEqual([]);
  });

  it('lowercases EVM', () => {
    expect(extractAddresses(EVM)).toEqual([{ chain: 'EVM', value: EVM_LOWER }]);
  });

  it('ignores substrings of longer alphanumeric runs', () => {
    expect(extractAddresses('X' + TRON)).toEqual([]);
    expect(extractAddresses(EVM_LOWER + 'a')).toEqual([]);
  });

  it('dedupes and keeps order across chains', () => {
    expect(extractAddresses(`${TRON} ${TRON}`)).toEqual([{ chain: 'TRON', value: TRON }]);
    expect(extractAddresses(`${EVM}\n${TRON}\n${TRON2}`)).toEqual([
      { chain: 'EVM', value: EVM_LOWER },
      { chain: 'TRON', value: TRON },
      { chain: 'TRON', value: TRON2 },
    ]);
  });

  it('dedupes EVM addresses differing only by case', () => {
    expect(extractAddresses(`${EVM} ${EVM_LOWER}`)).toHaveLength(1);
  });

  it('empty and plain text', () => {
    expect(extractAddresses('')).toEqual([]);
    expect(extractAddresses('hello world 12345')).toEqual([]);
  });
});

describe('parseAddress', () => {
  it('accepts a trimmed single address', () => {
    expect(parseAddress(` ${TRON} `)).toEqual({ chain: 'TRON', value: TRON });
    expect(parseAddress('0x' + EVM.slice(2).toUpperCase())).toEqual({
      chain: 'EVM',
      value: EVM_LOWER,
    });
  });

  it('rejects surrounding text, two addresses, invalid', () => {
    expect(parseAddress(`a ${TRON}`)).toBeNull();
    expect(parseAddress(`${TRON} ${TRON}`)).toBeNull();
    expect(parseAddress('TXXX')).toBeNull();
  });
});

describe('looksSimilar', () => {
  const t = (v: string): Address => ({ chain: 'TRON', value: v });
  const e = (v: string): Address => ({ chain: 'EVM', value: v });
  const base = t('TAbcXXXXXXXXXXXXXXXXXXXXXXXXXXXwyz');
  const evmBase = e('0xabc' + '1'.repeat(31) + 'def456');

  it.each([
    ['TRON prefix3+suffix3', base, t('TAbcYYYYYYYYYYYYYYYYYYYYYYYYYYYwyz'), true],
    ['TRON suffix4 only', base, t('TZZZYYYYYYYYYYYYYYYYYYYYYYYYYYXwyz'), true],
    ['TRON suffix3 only', base, t('TZZZYYYYYYYYYYYYYYYYYYYYYYYYYYYYwyz'), false],
    ['TRON prefix3 only', base, t('TAbcYYYYYYYYYYYYYYYYYYYYYYYYYYYYYY'), false],
    ['equal', base, base, false],
    ['cross chain', base, e('0xabc0000000000000000000000000000000000wyz'), false],
    ['EVM suffix4 only (tightened)', evmBase, e('0xfff' + '2'.repeat(32) + 'f456'), false],
    ['EVM suffix6', evmBase, e('0xfff' + '2'.repeat(31) + 'def456'), true],
    ['EVM prefix3+suffix3', evmBase, e('0xabc' + '2'.repeat(31) + 'aaa456'), true],
  ] as const)('%s', (_n, a, b, want) => {
    expect(looksSimilar(a, b)).toBe(want);
  });
});

describe('diffMask', () => {
  it('marks differing positions', () => {
    expect(diffMask('abcd', 'abXd')).toEqual([false, false, true, false]);
  });
  it('unequal length: beyond shorter is all true, length of longer', () => {
    expect(diffMask('ab', 'abcd')).toEqual([false, false, true, true]);
    expect(diffMask('abcd', 'xb')).toEqual([true, false, true, true]);
  });
});

describe('shortAddress', () => {
  it('first 6 + … + last 4', () => {
    expect(shortAddress(TRON)).toBe('TR7NHq…Lj6t');
  });
});
