/** The Content-Security-Policy of a page: nothing from outside, and only scripts that this server wrote. */
export function pagePolicy(nonce: string, dev: boolean): string {
  return [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}'`,
    // The development server puts styles into the page by itself.
    `style-src 'self'${dev ? " 'unsafe-inline'" : ''}`,
    "img-src 'self'",
    "media-src 'self'",
    "font-src 'self'",
    `connect-src 'self'${dev ? ' ws:' : ''}`,
    "form-action 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** Gives the inline scripts that Nuxt writes the nonce of this answer. */
export const withNonce = (parts: string[], nonce: string) =>
  parts.map((part) => part.replace(/<(script|style)(?=[\s>])/g, `<$1 nonce="${nonce}"`));

/** For answers that are not pages. If a browser opens one by itself, nothing in it runs. */
export const dataPolicy = "default-src 'none'; sandbox; frame-ancestors 'none'";
