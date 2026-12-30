/** Limits for concerts that fans add. */
export const FAN_CONCERTS = {
  /** Per person, in any 24 hours. */
  maximumPerDay: 3,
  /** Different people. From here on nobody can join until someone has checked the concert. */
  reportsUntilReview: 3,
  /** The end is not asked for, because fans rarely know it. */
  assumedHours: 3,
  furthestDays: 730,
  /** The same artist on the same date this close by is the same concert, however the city is spelled. */
  sameShowWithinKm: 50,
} as const;
