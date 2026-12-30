/** The currency's own name in the app's language, from Intl. */
export const currencyName = (code: string, language: string): string =>
  new Intl.DisplayNames([language, 'en'], { type: 'currency' }).of(code) ?? code;
