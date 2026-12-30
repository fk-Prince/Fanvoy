import { ServiceError, type ErrorCode } from '@/services/types';

export const errorCode = (error: unknown): ErrorCode => (error instanceof ServiceError ? error.code : 'unknown');

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** A wait in the unit people would say it in. Rounded up, so that trying again after it really works. */
export function waitIn(seconds: number): { unit: 'seconds' | 'minutes' | 'hours' | 'days'; count: number } {
  if (seconds < 2 * MINUTE) return { unit: 'seconds', count: seconds };
  if (seconds <= 90 * MINUTE) return { unit: 'minutes', count: Math.ceil(seconds / MINUTE) };
  if (seconds <= 36 * HOUR) return { unit: 'hours', count: Math.ceil(seconds / HOUR) };
  return { unit: 'days', count: Math.ceil(seconds / DAY) };
}

/** How many seconds the server asks to wait, or null when it did not say. */
export const retryAfter = (error: unknown): number | null => (error instanceof ServiceError ? error.retryAfter ?? null : null);
