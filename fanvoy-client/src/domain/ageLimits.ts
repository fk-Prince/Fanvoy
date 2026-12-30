import { AGE_LIMITS } from '@/config/matching';

type AgeRange = { min: number; max: number };

const { steps, oldest, minimumAges } = AGE_LIMITS;
const ends = [...steps.slice(1).map((step) => step - 1), oldest];
const isWide = ({ min, max }: AgeRange) => max - min + 1 >= minimumAges;

/** What someone can choose. The values that could never be part of a wide enough range are left out. */
export const YOUNGEST_AGES: readonly number[] = steps.filter((min) => isWide({ min, max: oldest }));
export const OLDEST_AGES: readonly number[] = ends.filter((max) => isWide({ min: steps[0], max }));

/** Why a new plan cannot have this range, or null. */
export function ageRangeProblem(range: AgeRange): 'reversed' | 'narrow' | 'off_step' | null {
  if (range.max < range.min) return 'reversed';
  if (!isWide(range)) return 'narrow';
  return YOUNGEST_AGES.includes(range.min) && OLDEST_AGES.includes(range.max) ? null : 'off_step';
}

/** The nearest choices that leave nobody out. For plans saved when any age could be typed. */
export const widenToSteps = ({ min, max }: AgeRange): AgeRange => ({
  min: YOUNGEST_AGES.findLast((age) => age <= min) ?? steps[0],
  max: OLDEST_AGES.find((age) => age >= max) ?? oldest,
});
