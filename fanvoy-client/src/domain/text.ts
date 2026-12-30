/** Letters that Unicode does not split into a base letter and an accent. */
const LETTERS: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i', ß: 'ss', æ: 'ae', œ: 'oe' };

/** Lower case without accents, so "malmo" finds "Malmö" and "lodz" finds "Łódź". */
export const plain = (text: string) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[øłđðþıßæœ]/g, (letter) => LETTERS[letter] ?? letter);
