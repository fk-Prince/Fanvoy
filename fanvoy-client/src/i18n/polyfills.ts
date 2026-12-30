/**
 * Hermes does not document Intl.PluralRules, ListFormat or DisplayNames. Each polyfill below installs itself only
 * when the engine lacks the feature. Order matters: the later ones rely on Locale.
 * Add the matching locale-data imports when a language is added.
 */
import '@formatjs/intl-locale/polyfill.js';
import '@formatjs/intl-pluralrules/polyfill.js';
import '@formatjs/intl-pluralrules/locale-data/en.js';
import '@formatjs/intl-listformat/polyfill.js';
import '@formatjs/intl-listformat/locale-data/en.js';
import '@formatjs/intl-displaynames/polyfill.js';
import '@formatjs/intl-displaynames/locale-data/en.js';
