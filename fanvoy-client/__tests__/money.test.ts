import { convert, CURRENCIES, formatMoney, minorDigits, parseAmount, RATES } from '@/domain/money';

/** Intl uses several kinds of space; people see them all as a space. */
const spaces = (text: string) => text.replace(/\s/g, ' ');

describe('parseAmount', () => {
  it.each([
    ['1,200.50', 'USD', 120050],
    ['1.200,50', 'EUR', 120050],
    ['1 200,50', 'EUR', 120050],
    ['1\u202F200,50', 'EUR', 120050],
    ['45000', 'USD', 4500000],
    ['45000', 'JPY', 45000],
    ['1,000', 'USD', 100000],
    ['1.000', 'EUR', 100000],
    ['1,000', 'JPY', 1000],
    ['1,200,000', 'KRW', 1200000],
    ['1,23,456.50', 'INR', 12345650],
    ['12.5', 'USD', 1250],
    ['0.05', 'USD', 5],
    ['5.', 'USD', 500],
    ['0', 'USD', 0],
    ['12.345', 'KWD', 12345],
    ['12,3', 'KWD', 12300],
    ['1,200.125', 'KWD', 1200125],
  ])('reads %s %s', (text, currency, minor) => {
    expect(parseAmount(text, currency)).toBe(minor);
  });

  it.each([
    ['100.50', 'JPY'], ['1.5', 'JPY'], ['1,000.5', 'KRW'], ['1.2345', 'KWD'], ['1.999,999', 'USD'],
    ['', 'USD'], ['   ', 'USD'], ['abc', 'USD'], ['-5', 'USD'], ['$5', 'USD'], ['.', 'USD'], ['1e5', 'USD'],
    ['99999999999999999999', 'USD'],
  ])('refuses %p %s', (text, currency) => {
    expect(parseAmount(text, currency)).toBeNull();
  });

  it.each([
    ['1,2,3', 'USD'], ['1.2.3', 'USD'], ['1,,000', 'USD'], ['1,200.50.30', 'USD'], ['1,2.50', 'USD'],
  ])('refuses the malformed amount %s %s instead of guessing a larger one', (text, currency) => {
    expect(parseAmount(text, currency)).toBeNull();
  });

  it('does not take three decimals for thousands when the digits cannot be a thousands group', () => {
    expect(parseAmount('0.500', 'USD')).toBeNull();
    expect(parseAmount('1234.567', 'USD')).toBeNull();
  });
});

describe('formatMoney', () => {
  it('uses the number of decimals of each currency', () => {
    expect(formatMoney({ minor: 120050, currency: 'USD' }, 'en-US')).toBe('$1,200.50');
    expect(formatMoney({ minor: 45000, currency: 'JPY' }, 'en-US')).toBe('¥45,000');
    expect(spaces(formatMoney({ minor: 12345, currency: 'KWD' }, 'en-US'))).toBe('KWD 12.345');
  });

  it('follows the locale', () => {
    expect(spaces(formatMoney({ minor: 120050, currency: 'EUR' }, 'de-DE'))).toBe('1.200,50 €');
  });
});

describe('convert', () => {
  it('converts between a currency without decimals and one with two', () => {
    expect(convert({ minor: 15000, currency: 'JPY' }, 'USD')).toEqual({ minor: 10000, currency: 'USD' });
    expect(convert({ minor: 10000, currency: 'USD' }, 'JPY')).toEqual({ minor: 15000, currency: 'JPY' });
  });

  it('handles three decimals', () => {
    expect(convert({ minor: 10000, currency: 'USD' }, 'KWD')).toEqual({ minor: 30700, currency: 'KWD' });
  });

  it('always gives whole minor units', () => {
    expect(convert({ minor: 1, currency: 'JPY' }, 'USD')).toEqual({ minor: 1, currency: 'USD' });
  });

  it('leaves the same currency alone and has no answer without a rate', () => {
    expect(convert({ minor: 777, currency: 'CHF' }, 'CHF')).toEqual({ minor: 777, currency: 'CHF' });
    expect(convert({ minor: 777, currency: 'CHF' }, 'USD')).toBeNull();
    expect(convert({ minor: 777, currency: 'USD' }, 'CHF')).toBeNull();
  });

  it('has a rate for every currency the app offers', () => {
    for (const currency of CURRENCIES) expect(RATES.perUsd[currency]).toBeGreaterThan(0);
    expect(CURRENCIES.map(minorDigits).every((digits) => [0, 2, 3].includes(digits))).toBe(true);
  });
});
