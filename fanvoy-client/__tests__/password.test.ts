import { passwordProblem, utf8Length } from '@/domain/password';

describe('the length of a password', () => {
  it.each(['', 'abc', 'é', 'пароль', '한국어', '日本語', '😀', '👩‍👩‍👧', 'a\u0301', ' \t\n'])('is counted in UTF-8 bytes: %j', (text) => {
    expect(utf8Length(text)).toBe(Buffer.byteLength(text, 'utf8'));
  });

  it('survives half an emoji', () => {
    expect(utf8Length('\ud83d')).toBe(3);
  });

  it.each([
    ['1234567', 'short'], ['12345678', null], ['a'.repeat(72), null], ['a'.repeat(73), 'long'],
    // 8 and 9 bytes, 72 and 75 bytes.
    ['éééé', null], ['ééé1', 'short'], ['日本語', null], ['日'.repeat(24), null], ['日'.repeat(25), 'long'],
    // Spaces count, also at the ends.
    ['        ', null], [' abcdef ', null],
  ])('%j: %s', (password, problem) => {
    expect(passwordProblem(password)).toBe(problem);
  });
});
