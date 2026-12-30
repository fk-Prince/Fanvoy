import type { Money } from './models';

/** Currencies offered in the app. Digits come from ISO 4217. */
export const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'KRW', 'PHP', 'AUD', 'BRL', 'CAD', 'MXN', 'SGD', 'INR', 'KWD', 'ZAR', 'EGP'] as const;
const DIGITS: Record<string, number> = { JPY: 0, KRW: 0, KWD: 3 };

export const minorDigits = (currency: string): number => DIGITS[currency] ?? 2;

export function formatMoney(money: Money, locale: string): string {
  const digits = minorDigits(money.currency);
  return new Intl.NumberFormat(locale, {
    style: 'currency', currency: money.currency, minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(money.minor / 10 ** digits);
}

/** "1,200" or "1.200.000", and Indian "1,23,456": one kind of mark, and three digits at the end. */
const isGrouped = (text: string) => /^[1-9]\d{0,2}(?:([.,])\d{2,3}(?:\1\d{2,3})*)?$/.test(text) && /[.,]\d{3}$/.test(text);

/**
 * Reads what a person typed ("1,200.50", "1 200,50", "45000") into minor units.
 * Null when it is not a usable amount, or has more decimals than the currency allows.
 */
export function parseAmount(input: string, currency: string): number | null {
  const digits = minorDigits(currency);
  const text = input.replace(/[\s\u00A0\u202F']/g, '');
  if (!/^\d[\d.,]*$/.test(text)) return null;
  const marks = text.match(/[.,]/g) ?? [];
  let whole = text;
  let fraction = '';
  // One mark before exactly three digits means thousands, unless the currency has three decimals.
  if (marks.length > 0 && !(isGrouped(text) && (marks.length > 1 || digits !== 3))) {
    const last = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','));
    whole = text.slice(0, last);
    fraction = text.slice(last + 1);
    // "1,2,3" or "1,200.50.30" is a slip, not an amount. Guessing could turn it into a much larger one.
    if (marks.length > 1 && (!isGrouped(whole) || whole.includes(text.charAt(last)))) return null;
  }
  if (fraction.length > digits) return null;
  const minor = Number(whole.replace(/[.,]/g, '') + fraction.padEnd(digits, '0'));
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Fixed demo rates: units of the currency for one US dollar. Not live; label every conversion as an estimate. */
export const RATES = {
  asOf: '2026-12-01',
  perUsd: {
    USD: 1, EUR: 0.9, GBP: 0.78, JPY: 150, KRW: 1400, PHP: 58, AUD: 1.5, BRL: 5.5, CAD: 1.38, MXN: 18.5,
    SGD: 1.32, INR: 87, KWD: 0.307, ZAR: 18, EGP: 49,
  } as Record<string, number>,
};

/** Null when there is no rate for either currency. */
export function convert(money: Money, to: string): Money | null {
  if (money.currency === to) return money;
  const from = RATES.perUsd[money.currency];
  const target = RATES.perUsd[to];
  if (!from || !target) return null;
  const major = money.minor / 10 ** minorDigits(money.currency);
  return { minor: Math.round((major / from) * target * 10 ** minorDigits(to)), currency: to };
}
