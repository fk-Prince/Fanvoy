/** Every number the matching rules use. Weights add up to 100. */
export const MATCHING = {
  weights: { travel: 25, budget: 20, section: 15, music: 15, style: 15, language: 10 },
  /** Share of the points given for a near miss or an unanswered question. */
  partial: 0.5,
  /** Budgets count as the step at or below them, times a power of ten: 330 to 469 are all 330. The server does the same. */
  budgetSteps: [10, 15, 22, 33, 47, 68],
  budgetFullWithin: 0.15,
  budgetZeroAt: 0.6,
  /** The ticket section counts once this many members have the viewer's section, in a group of at least so many. */
  sectionSharedBy: 2,
  sectionGroupFrom: 3,
  /** Shared artists or genres needed for full music points. */
  musicFullAt: 3,
  closeMatchMinimum: 40,
  /** A factor becomes a reason only at or above this share of its points. */
  reasonMinimumShare: 0.75,
  maximumReasons: 3,
} as const;

export const GROUP_RULES = {
  maximumMembers: 6,
  openFrom: 3,
  maximumOpenRequestsPerConcert: 3,
} as const;

export const MINIMUM_AGE = 18;

/**
 * The age limits a plan can have. A range starts at a step and ends just before one, or at the oldest age.
 * Changing them then never tells anyone's age more closely than one step. The server refuses anything else: change both.
 */
export const AGE_LIMITS = {
  steps: [18, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95],
  oldest: 99,
  /** A range covers at least this many ages, such as 18-29 or 25-34. */
  minimumAges: 10,
} as const;
