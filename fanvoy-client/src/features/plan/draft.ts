import { planInputSchema, type ConcertView, type Plan, type PlanInput, type Settings, type User } from '@/domain/models';
import { minorDigits, parseAmount } from '@/domain/money';
import { addDays, dateInZone, localToday } from '@/domain/time';
import { ageRangeProblem, OLDEST_AGES, widenToSteps, YOUNGEST_AGES } from '@/domain/ageLimits';

type Room = NonNullable<PlanInput['room']>;

/** The form while it is being filled in: typed text stays text, and unanswered questions stay null. */
export type Draft = {
  ticketStatus: PlanInput['ticketStatus'] | null;
  sectionKnown: boolean;
  ticketSection: string;
  originCity: string;
  originCountry: string | null;
  arrivalDate: string;
  departureDate: string;
  budget: string;
  currency: string;
  needs: PlanInput['needs'];
  roomType: Room['type'] | null;
  roomGender: Room['gender'] | null;
  ageMin: number;
  ageMax: number;
};

/** In the order they appear on screen, so the first error is the topmost one. */
export const FIELDS = [
  'ticketStatus', 'originCity', 'originCountry', 'arrivalDate', 'departureDate', 'needs', 'roomType', 'roomGender',
  'ticketSection', 'budget', 'ageMin', 'ageMax',
] as const;
export type Field = (typeof FIELDS)[number];
export type FieldProblem =
  | 'ticketStatus' | 'section' | 'sectionLong' | 'city' | 'country' | 'date' | 'departureBeforeArrival' | 'budgetWhole'
  | 'budgetDecimal' | 'needs' | 'roomType' | 'roomGender' | 'ageNarrow' | 'ageReversed';
export type FieldErrors = Partial<Record<Field, FieldProblem>>;

/** A night that ends after midnight still belongs to the day it started. The concert pages use the same rule. */
const LATE_NIGHT_MS = 6 * 60 * 60 * 1000;

/** First and last calendar day of the concert where it happens. */
export function concertDays({ kind, startsAt, endsAt, venue }: Pick<ConcertView, 'kind' | 'startsAt' | 'endsAt' | 'venue'>) {
  const first = dateInZone(startsAt, venue.timeZone);
  return { first, last: kind === 'festival' ? dateInZone(Date.parse(endsAt) - LATE_NIGHT_MS, venue.timeZone) : first };
}

export function startDraft({ concert, plan, profile, settings }: {
  concert: ConcertView; plan: Plan | null; profile: User; settings: Settings;
}): Draft {
  if (plan) {
    const ages = widenToSteps(plan.ageRange);
    return {
      ticketStatus: plan.ticketStatus,
      sectionKnown: !!plan.ticketSection,
      ticketSection: plan.ticketSection ?? '',
      originCity: plan.originCity,
      originCountry: plan.originCountry,
      arrivalDate: plan.arrivalDate,
      departureDate: plan.departureDate,
      budget: plan.budget ? amountText(plan.budget.minor, plan.budget.currency) : '',
      currency: plan.budget?.currency ?? settings.currency,
      needs: plan.needs,
      roomType: plan.room?.type ?? null,
      // Never asked for an own room, so its stored value is not this person's answer.
      roomGender: plan.room && plan.room.type !== 'own_room' ? plan.room.gender : null,
      ageMin: ages.min,
      ageMax: ages.max,
    };
  }
  const { first, last } = concertDays(concert);
  const dayBefore = addDays(first, -1);
  const today = localToday();
  return {
    ticketStatus: null,
    sectionKnown: false,
    ticketSection: '',
    originCity: profile.homeCity,
    originCountry: profile.homeCountry,
    arrivalDate: dayBefore < today && today <= first ? today : dayBefore,
    departureDate: addDays(last, 1),
    budget: '',
    currency: settings.currency,
    needs: ['company'],
    roomType: null,
    roomGender: null,
    ageMin: YOUNGEST_AGES[0]!,
    ageMax: OLDEST_AGES.at(-1)!,
  };
}

function amountText(minor: number, currency: string): string {
  const digits = minorDigits(currency);
  const text = (minor / 10 ** digits).toFixed(digits);
  return digits > 0 && Number(text) % 1 === 0 ? String(Number(text)) : text;
}

/** Arabic and Persian keyboards type their own digits and decimal mark. */
const westernDigits = (text: string) => text
  .replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) & 0xf))
  .replace(/\u066B/g, '.')
  .replace(/\u066C/g, ',');

/** Whole minor units, or null when the text is empty, unreadable or zero. */
export const budgetMinor = (draft: Pick<Draft, 'budget' | 'currency'>): number | null =>
  parseAmount(westernDigits(draft.budget), draft.currency) || null;

/** What the schema is asked to judge. Unreadable numbers become NaN so that it rejects them in the right place. */
function toCandidate(draft: Draft) {
  return {
    ticketStatus: draft.ticketStatus,
    ticketSection: draft.sectionKnown ? draft.ticketSection : null,
    originCity: draft.originCity,
    originCountry: draft.originCountry,
    arrivalDate: draft.arrivalDate,
    departureDate: draft.departureDate,
    budget: draft.budget.trim() ? { minor: budgetMinor(draft) ?? NaN, currency: draft.currency } : null,
    needs: draft.needs,
    room: draft.needs.includes('room')
      ? { type: draft.roomType, gender: draft.roomType === 'own_room' ? 'any' : draft.roomGender }
      : null,
    ageRange: { min: draft.ageMin, max: draft.ageMax },
  };
}

function explain(path: string, message: string, currency: string): [Field, FieldProblem] {
  switch (path) {
    case 'ticketStatus': return ['ticketStatus', 'ticketStatus'];
    case 'ticketSection': return ['ticketSection', 'sectionLong'];
    case 'originCity': return ['originCity', 'city'];
    case 'originCountry': return ['originCountry', 'country'];
    case 'arrivalDate': return ['arrivalDate', 'date'];
    case 'departureDate': return ['departureDate', message === 'departure_before_arrival' ? 'departureBeforeArrival' : 'date'];
    case 'room': case 'room.type': return ['roomType', 'roomType'];
    case 'room.gender': return ['roomGender', 'roomGender'];
    default:
      if (path.startsWith('budget')) return ['budget', minorDigits(currency) === 0 ? 'budgetWhole' : 'budgetDecimal'];
      return ['needs', 'needs'];
  }
}

export function checkDraft(draft: Draft): { input: PlanInput; errors: null } | { input: null; errors: FieldErrors } {
  const result = planInputSchema.safeParse(toCandidate(draft));
  const errors: FieldErrors = {};
  for (const issue of result.error?.issues ?? []) {
    if (issue.path[0] === 'ageRange') continue;
    const [field, problem] = explain(issue.path.join('.'), issue.message, draft.currency);
    errors[field] ??= problem;
  }
  if (draft.sectionKnown && !draft.ticketSection.trim()) errors.ticketSection = 'section';
  // The schema compares fields only when every answer has the right type. Say it now, not after the next attempt.
  if (draft.departureDate < draft.arrivalDate) errors.departureDate ??= 'departureBeforeArrival';
  const ages = ageRangeProblem({ min: draft.ageMin, max: draft.ageMax });
  if (ages) errors.ageMax = ages === 'reversed' ? 'ageReversed' : 'ageNarrow';
  return result.success && Object.keys(errors).length === 0 ? { input: result.data, errors: null } : { input: null, errors };
}
