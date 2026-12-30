/** Counted in bytes, the way the server counts and hashes them. An accented letter takes 2, most Asian scripts 3 and an emoji 4. */
export const PASSWORD_BYTES = { min: 8, max: 72 } as const;

/** The length in UTF-8. Written out, because not every JavaScript engine on a phone has `TextEncoder`. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/**
 * What the phone can say about a new password before the server judges it. Spaces count and nothing is cut off. Whether a
 * password is too common, or too much like the address, only the server says: `password_weak`.
 */
export function passwordProblem(password: string): 'short' | 'long' | null {
  const bytes = utf8Length(password);
  return bytes < PASSWORD_BYTES.min ? 'short' : bytes > PASSWORD_BYTES.max ? 'long' : null;
}
