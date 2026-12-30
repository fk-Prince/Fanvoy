import { type } from '@/theme';

const LARGEST = 54;
const SMALLEST = 18;

/** Chinese, Japanese and Korean: square letters that can wrap between any two. */
const SQUARE = /[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/;
/** The scripts Outfit covers, whose letters fit a tight line. Others need room above and below. */
const COMPACT = /^[\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F]*$/;

/** The size at which the longest word just fits on a line. */
function sizeByWord(name: string, width: number, fontScale: number) {
  const square = SQUARE.test(name);
  const longestWord = square ? 1 : Math.max(...name.split(/[\s-]+/).map((word) => word.length));
  return width / (longestWord * letterWidth(name) * fontScale);
}
/** Average width of an extra-bold letter, as a share of the type size. */
const letterWidth = (name: string) => (SQUARE.test(name) ? 1 : 0.64);

/** The title size for a name in a list row, smaller only when large text would split a long word. Never below body text. */
export function rowNameSize(name: string, width: number, fontScale: number) {
  const { fontSize, lineHeight } = type.title;
  const size = Math.max(type.body.fontSize, Math.min(fontSize, Math.floor(sizeByWord(name, width, fontScale))));
  return { fontSize: size, lineHeight: Math.round((size * lineHeight) / fontSize) };
}

/**
 * Type sizes for the top of a concert page, set like a poster: a short name fills the width,
 * a long one steps down until its longest word fits on a line. City and date never outgrow the name.
 */
export function headlineSizes(name: string, width: number, fontScale: number) {
  const length = name.length * letterWidth(name);
  const byLength = length <= 10 ? LARGEST : length <= 20 ? 44 : length <= 34 ? 36 : 32;
  const size = Math.round(Math.max(SMALLEST, Math.min(byLength, sizeByWord(name, width, fontScale))));
  const second = Math.min(26, size);
  return {
    name: { fontSize: size, lineHeight: Math.round(size * (COMPACT.test(name) ? 1.08 : 1.32)) },
    /** Room for any script, because city names come in all of them. */
    second: { fontSize: second, lineHeight: Math.round(second * 1.3) },
  };
}
