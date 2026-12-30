import * as vue from 'vue';

/** First, because some files use these as soon as they are read. Not Comment and Text: the page has its own of that name. */
Object.assign(globalThis, Object.fromEntries(Object.entries(vue).filter(([name]) => /^[a-z]/.test(name))));
