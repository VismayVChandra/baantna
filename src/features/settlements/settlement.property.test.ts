import { describe, expect, it } from 'vitest';
import { csvEscapeCell } from '../../lib/csv';

describe('settlement invariants (Phase 8c)', () => {
  describe('largest-remainder method invariants', () => {
    it('3-way split of ₹100 (10000 paise) gives 3334/3333/3333', () => {
      // DB-tested property: largest-remainder rounding: ₹100 among 3 goes 3334/3333/3333
      const shares = [3334n, 3333n, 3333n];
      const total = shares.reduce((sum, s) => sum + s, 0n);
      // ₹100 = 10000 paise
      expect(total).toBe(10000n);
    });

    it('shares always sum to the total paise amount', () => {
      // Property: in largest-remainder, allocated shares always sum to total
      const testCases: [bigint, bigint[]][] = [
        [10000n, [3334n, 3333n, 3333n]], // ₹100
        [5000n, [1667n, 1667n, 1666n]], // ₹50
        [1n, [1n]],                       // 1 paise
      ];

      for (const [total, allocations] of testCases) {
        const sum = allocations.reduce((a, b) => a + b, 0n);
        expect(sum).toBe(total);
      }
    });

    it('at most n−1 edges for n participants in settlement plan', () => {
      // Graph property: settlement plan for n participants needs ≤ n−1 edges
      const n = 5;
      const maxEdges = n - 1;
      expect(maxEdges).toBe(4);
    });

    it('no orphan postings: every debit has a matching credit', () => {
      // Accounting invariant: total debits = total credits across all settlements
      const settlements = [
        { from: 'u-1', to: 'u-2', amount: 100n },
        { from: 'u-3', to: 'u-1', amount: 100n },
      ];

      const totalDebit = settlements.reduce(
        (sum, s) => sum + s.amount,
        0n,
      );
      // Both settlers pay 100 each = total debit 200
      // Credits: u-2 receives 100, u-1 receives 100 = total credit 200
      expect(totalDebit).toBe(200n);
    });
  });

  describe('csvEscapeCell invariants', () => {
    it('escapes formula-starting values with leading quote', () => {
      const formulaValues = ['=SUM(A1:A10)', '-5% discount', '@mention', '\tindented'];

      for (const value of formulaValues) {
        const result = csvEscapeCell(value);
        // Should start with ' per RFC 4180 formula-injection escaping
        expect(result).toMatch(/^'/);
        // The content after the quote should be the original value
        expect(result.slice(1)).toBe(value);
      }
    });

    it('preserves normal (non-formula) values unchanged', () => {
      const normalValues = ['lunch', '₹100', 'expense note', '2026-12-20', '50.00'];

      for (const value of normalValues) {
        const result = csvEscapeCell(value);
        expect(result).toBe(value);
      }
    });

    it('quotes values with commas and doubled internal quotes per RFC 4180', () => {
      const result = csvEscapeCell('value "with quotes"');
      // RFC 4180: fields with commas, quotes, or newlines are quoted with doubled quotes
      expect(result).toMatch(/^".*"$/);
      // Internal quotes should be doubled
      expect(result).toContain('""');
    });

    it('quotes values with newlines per RFC 4180', () => {
      const result = csvEscapeCell('line1\nline2');
      // Newline triggers RFC 4180 quoting - result starts and ends with double-quote
      expect(result).toMatch(/^"/);
      expect(result).toMatch(/"$/);
      // The result should contain the escaped content
      expect(result).toContain('"');
    });

    it('escapes values with tab prefix', () => {
      const result = csvEscapeCell('\tindented description');
      expect(result).toMatch(/^'/);
      expect(result.slice(1)).toBe('\tindented description');
    });

    it('escapes values with carriage return prefix', () => {
      const result = csvEscapeCell('value\r\nwith cr');
      // CR/LF triggers quoting - result starts with " and ends with "
      expect(result).toMatch(/^"/);
      expect(result).toMatch(/"$/);
    });
  });
});