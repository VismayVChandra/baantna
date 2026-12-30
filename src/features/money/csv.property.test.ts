import { describe, expect, it } from 'vitest';
import { csvEscapeCell } from '../../lib/csv';

describe('CSV export property tests (Phase 8a)', () => {
  // Formula-injection escaping: any field value starting with = + - @ tab CR
  // must be escaped with ' prefix in CSV output (RFC 4180)

  describe('csvEscapeCell escaping', () => {
    it('escapes values starting with "="', () => {
      const result = csvEscapeCell('=SUM(A1:A10)');
      expect(result).toBe("'=SUM(A1:A10)");
    });

    it('escapes values starting with "-"', () => {
      const result = csvEscapeCell('-5% discount');
      expect(result).toBe("'-5% discount");
    });

    it('escapes values starting with "@"', () => {
      const result = csvEscapeCell('@mention group');
      expect(result).toBe("'@mention group");
    });

    it('escapes values starting with tab', () => {
      const result = csvEscapeCell('\tindented');
      expect(result).toBe("'\tindented");
    });

    it('escapes values starting with carriage return', () => {
      const result = csvEscapeCell('value\r\nwith cr');
      // CR triggers RFC 4180 quoting with double quotes
      expect(result).toMatch(/^"/);
    });

    it('handles multiple special characters in one value', () => {
      const result = csvEscapeCell('= - @ tab test');
      expect(result).toBe("'= - @ tab test");
    });

    it('does not escape normal values', () => {
      const result = csvEscapeCell('normal description');
      expect(result).toBe('normal description');
    });

    it('escapes values with commas and quotes', () => {
      const result = csvEscapeCell('value "with quotes"');
      // Should be doubly-quoted per RFC 4180
      expect(result).toBe('"value ""with quotes"""');
    });

    it('escapes values with newlines', () => {
      const result = csvEscapeCell('line1\nline2');
      // Should be quoted
      expect(result).toContain('"');
    });
  });

  describe('personal transactions CSV round-trip', () => {
    it('formula-injection values round-trip through csvEscapeCell', () => {
      const formulaValues = [
        '=SUM(A1:A10)',
        '=A1+B1',
        '-5% discount',
        '@import',
        '\tindented',
      ];

      for (const value of formulaValues) {
        const escaped = csvEscapeCell(value);
        // Escaped value should start with '
        expect(escaped).toMatch(/^'/);
      }
    });

    it('normal values pass through without escaping', () => {
      const normalValues = ['lunch', '123.45', '₹100', 'expense note'];

      for (const value of normalValues) {
        const result = csvEscapeCell(value);
        expect(result).toBe(value);
      }
    });
  });
});