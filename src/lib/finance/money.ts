/**
 * Money primitives for Baantna. All amounts are integer paise (bigint).
 * No floating point is ever used for a monetary calculation.
 */

/** ₹100 crore in paise. Matches the database cap. */
export const MAX_AMOUNT_PAISE = 100_000_000_000n;

export type ParseErrorCode = 'empty' | 'format' | 'too_large' | 'negative';

export type ParseResult =
  | { ok: true; paise: bigint }
  | { ok: false; code: ParseErrorCode; message: string };

/**
 * Parses a user-typed amount ("250", "249.5", "1,200.75", "₹400") into paise.
 * Accepts at most two decimal places. Rejects negatives, exponents and junk.
 */
export function parseAmountToPaise(raw: string): ParseResult {
  let s = raw.trim();
  if (!s) return { ok: false, code: 'empty', message: 'Enter an amount' };
  if (s.startsWith('-') || s.startsWith('−')) {
    return { ok: false, code: 'negative', message: 'Amount cannot be negative' };
  }
  // Strip grouping commas and a leading currency marker, but never internal spaces.
  s = s.replace(/,/g, '').replace(/^(?:₹|rs\.?|inr)\s*/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    return {
      ok: false,
      code: 'format',
      message: 'Enter an amount like 250 or 249.50 (up to 2 decimals)',
    };
  }
  const [wholeRaw, fracRaw = ''] = s.split('.');
  const whole = wholeRaw.replace(/^0+(?=\d)/, '');
  const frac = (fracRaw + '00').slice(0, 2);
  // Guard against absurd digit counts before constructing the bigint.
  if (whole.length > 13) {
    return { ok: false, code: 'too_large', message: 'That amount is too large' };
  }
  const paise = BigInt(whole) * 100n + BigInt(frac);
  if (paise > MAX_AMOUNT_PAISE) {
    return { ok: false, code: 'too_large', message: 'That amount is too large' };
  }
  return { ok: true, paise };
}

/** Paise -> plain decimal string without grouping or symbol, e.g. "1234.50". */
export function paiseToDecimalString(paise: bigint): string {
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole.toString()}.${frac}`;
}

export interface FormatPaiseOptions {
  currency?: string;
  locale?: string;
  /** Include ".00" when the amount is a whole rupee. Default false. */
  showZeroPaise?: boolean;
  /** "auto" (default): '-' for negatives. "always": '+' for positives. "never": no sign. */
  signDisplay?: 'auto' | 'always' | 'never';
}

/**
 * Formats paise using Intl.NumberFormat for grouping and currency symbol.
 * The major-unit integer is passed as a Number only for display grouping; it is
 * derived from the bigint and stays exact well beyond any realistic balance.
 */
export function formatPaise(paise: bigint, opts: FormatPaiseOptions = {}): string {
  const { currency = 'INR', locale = 'en-IN', showZeroPaise = false, signDisplay = 'auto' } = opts;
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const major = abs / 100n;
  const minor = abs % 100n;

  let formatted: string;
  try {
    formatted = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(Number(major));
  } catch {
    formatted = `${currency} ${major.toString()}`;
  }

  const fractionPart =
    minor === 0n && !showZeroPaise ? '' : `.${minor.toString().padStart(2, '0')}`;

  let sign = '';
  if (negative) sign = '-';
  else if (signDisplay === 'always' && paise > 0n) sign = '+';

  return `${sign}${formatted}${fractionPart}`;
}

/**
 * Round-half-up division for non-negative integers: floor((n + d/2) / d) expressed
 * exactly as floor((2n + d) / (2d)). Used for FX conversion to paise.
 */
export function roundHalfUpDiv(numerator: bigint, denominator: bigint): bigint {
  if (numerator < 0n || denominator <= 0n) {
    throw new RangeError('roundHalfUpDiv expects non-negative numerator and positive denominator');
  }
  return (2n * numerator + denominator) / (2n * denominator);
}

/** Parse an FX rate like "100.25" (up to 8 decimals) into a bigint scaled by 1e8. */
export function parseRateToScaled(rate: string, decimals = 8): bigint | null {
  const s = rate.trim();
  const pattern = new RegExp(`^\\d+(\\.\\d{1,${decimals}})?$`);
  if (!pattern.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const scale = 10n ** BigInt(decimals);
  return BigInt(whole) * scale + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals));
}

/**
 * Convert an amount in a foreign currency (in that currency's paise) to the ledger
 * currency's paise using rate = ledger-currency units per 1 foreign unit.
 * e.g. €40.00 (4000) at 1 EUR = ₹100.25 (scaled 100.25000000) -> 401000 paise = ₹4,010.00.
 */
export function convertFxToPaise(originalPaise: bigint, rateScaled: bigint, decimals = 8): bigint {
  if (originalPaise < 0n || rateScaled < 0n) {
    throw new RangeError('FX conversion expects non-negative values');
  }
  return roundHalfUpDiv(originalPaise * rateScaled, 10n ** BigInt(decimals));
}
