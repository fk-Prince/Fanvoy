import './polyfills';

import { getLocales } from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';

import { en } from './locales/en';

export const resources = { en } as const;
export type LanguageCode = keyof typeof resources;

export const deviceLanguage = (): LanguageCode => {
  const code = getLocales()[0]?.languageCode ?? 'en';
  return code in resources ? (code as LanguageCode) : 'en';
};

void i18n.use(initReactI18next).init({
  resources,
  lng: deviceLanguage(),
  fallbackLng: 'en',
  defaultNS: 'common',
  ns: Object.keys(en),
  interpolation: { escapeValue: false },
});

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    resources: typeof en;
  }
}

/** Locale for dates and numbers: the device's region, so formats feel local even while the words are English. */
export const useLocale = (): string => {
  useTranslation();
  return getLocales()[0]?.languageTag ?? 'en';
};

/**
 * Names of languages and countries come from Intl, not from translation files. The app's own language comes first,
 * because these names sit inside its sentences.
 */
export function displayName(kind: 'language' | 'region', code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([i18n.language, locale, 'en'], { type: kind }).of(code) ?? code;
  } catch {
    return code;
  }
}

export default i18n;
