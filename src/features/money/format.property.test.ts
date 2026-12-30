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