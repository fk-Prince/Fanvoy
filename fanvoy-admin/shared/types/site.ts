import type { ErrorCode, FieldError } from './admin-api';

/** `server_away`: this website works, but the Fanvoy server behind it does not answer. */
export type SiteErrorCode = ErrorCode | 'server_away';

export interface SiteError {
  error: { code: SiteErrorCode; fields?: Record<string, FieldError>; retryAfter?: number };
}
