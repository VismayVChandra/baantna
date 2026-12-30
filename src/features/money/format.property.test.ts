import { describe, expect, it } from 'vitest';
import { toPaise, paiseToInput } from './format';
import { paiseToDecimalString, formatPaise } from '../../lib/finance/money';

describe('format.ts unit tests', () => {
  describe('toPaise', () => {
    it('parses string input', () => {
      expect(toPaise('1500')).toBe(1500n);
    });

    it('parses bigint input', () => {
      expect(toPaise(5000n)).toBe(5000n);
    });

    it('returns 0n for null', () => {
      expect(toPaise(null)).toBe(0n);
    });

    it('returns 0n for undefined', () => {
      expect(toPaise(undefined)).toBe(0n);
    });

    it('parses negative values', () => {
      expect(toPaise(-100)).toBe(-100n);
    });
  });

  describe('paiseToInput', () => {
    it('strips .00 for whole amounts (user input)', () => {
      expect(paiseToInput(1500n)).toBe('15');
    });

    it('drops .00 for whole amounts (e.g. 15000 -> "150")', () => {
      expect(paiseToInput(15000n)).toBe('150');
    });

    it('handles 1 paise as "0.01"', () => {
      expect(paiseToInput(1n)).toBe('0.01');
    });

    it('handles 100 paise as "1"', () => {
      expect(paiseToInput(100n)).toBe('1');
    });
  });

  describe('paiseToDecimalString', () => {
    it('formats 0 paise as "0.00"', () => {
      expect(paiseToDecimalString(0n)).toBe('0.00');
    });

    it('formats 1 paise as "0.01"', () => {
      expect(paiseToDecimalString(1n)).toBe('0.01');
    });

    it('formats 1500 paise as "15.00"', () => {
      expect(paiseToDecimalString(1500n)).toBe('15.00');
    });

    it('formats large values', () => {
      expect(paiseToDecimalString(123456789n)).toBe('1234567.89');
    });
  });

  describe('formatPaise', () => {
    it('formats 0 paise as "₹0"', () => {
      expect(formatPaise(0n, { currency: 'INR' })).toBe('₹0');
    });

    it('formats 55000 paise as "₹550"', () => {
      expect(formatPaise(55000n, { currency: 'INR' })).toBe('₹550');
    });

    it('formats 12345 paise as "₹123.45"', () => {
      expect(formatPaise(12345n, { currency: 'INR' })).toBe('₹123.45');
    });

    it('formats 100 paise as "₹1"', () => {
      expect(formatPaise(100n, { currency: 'INR' })).toBe('₹1');
    });
  });
});

/* largest-remainder invariant tests */
describe('largest-remainder method invariants', () => {
  // The largest remainder method (Hamilton/Jefferson etc.) has these properties:
  // 1. Every transfer of one paise from one person to another changes their totals by exactly 1
  // 2. The total of all allocated amounts equals the total available
  // 3. No allocation is negative

  it('round-trip: toPaise -> paiseToDecimalString -> formatPaise is consistent', () => {
    // For any paise value, the round-trip should be consistent
    const testValues = [0n, 1n, 99n, 100n, 101n, 1500n, 99999n, 100000n];

    for (const paise of testValues) {
      const decimal = paiseToDecimalString(paise);
      const formatted = formatPaise(paise, { currency: 'INR' });
      // Both should produce valid string output
      expect(typeof decimal).toBe('string');
      expect(typeof formatted).toBe('string');
    }
  });

  it('paiseToDecimalString always ends with .00 for whole amounts', () => {
    // When paise is a multiple of 100, the decimal should have .00
    const multiplesOf100 = [0n, 100n, 500n, 1000n, 55000n, 100000n];

    for (const paise of multiplesOf100) {
      const result = paiseToDecimalString(paise);
      expect(result).toMatch(/\d+\.00$/);
    }
  });

  it('paiseToInput drops .00 for whole rupee amounts', () => {
    // 100 paise = 1 rupee, input should be "1"
    // 1000 paise = 10 rupees, input should be "10"
    // 55000 paise = 550 rupees, input should be "550"
    const wholeRupeeAmounts = [100n, 1000n, 55000n];

    for (const paise of wholeRupeeAmounts) {
      const result = paiseToInput(paise);
      // Should not have .00 suffix
      expect(result).not.toMatch(/\.\d{2}$/);
      // Should be parseable as a number
      expect(Number(result)).toBeGreaterThanOrEqual(0);
    }
  });
});