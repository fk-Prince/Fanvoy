import { ageRangeProblem, OLDEST_AGES, widenToSteps, YOUNGEST_AGES } from '@/domain/ageLimits';
import { planInputSchema, planSchema } from '@/domain/models';
import { createSeed } from '@/services/sample/seed';

it('offers only ages that can be part of a wide enough range', () => {
  expect(YOUNGEST_AGES).toEqual([18, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90]);
  expect(OLDEST_AGES).toEqual([29, 34, 39, 44, 49, 54, 59, 64, 69, 74, 79, 84, 89, 94, 99]);
});

it.each([
  [18, 29, null], [25, 34, null], [90, 99, null], [18, 99, null],
  [25, 29, 'narrow'], [45, 34, 'reversed'], [20, 44, 'off_step'], [18, 45, 'off_step'], [16, 44, 'off_step'],
])('%i to %i: %s', (min, max, problem) => {
  expect(ageRangeProblem({ min, max })).toBe(problem);
});

it.each([
  [{ min: 20, max: 40 }, { min: 18, max: 44 }], [{ min: 25, max: 34 }, { min: 25, max: 34 }],
  [{ min: 18, max: 20 }, { min: 18, max: 29 }], [{ min: 97, max: 99 }, { min: 90, max: 99 }],
])('%j widens to %j, so that nobody drops out', (before, after) => {
  expect(widenToSteps(before)).toEqual(after);
});

it('a plan saved with other ages still loads, but cannot be saved like that again', () => {
  const [seeded] = createSeed('2026-12-27').plans;
  const old = { ...seeded!, ageRange: { min: 20, max: 23 } };
  expect(planSchema.safeParse(old).success).toBe(true);
  expect(planInputSchema.safeParse(old).success).toBe(false);
});

it('all sample plans follow the steps', () => {
  const ranges = createSeed('2026-12-27').plans.map((plan) => plan.ageRange);
  expect(ranges.filter((range) => ageRangeProblem(range))).toEqual([]);
});
