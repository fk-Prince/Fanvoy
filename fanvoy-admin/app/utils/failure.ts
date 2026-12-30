import type { FieldError } from '#shared/types/admin-api';
import type { SiteError, SiteErrorCode } from '#shared/types/site';

/** Why a question to the server did not work. `offline`: not even this website answered. */
export class Failure extends Error {
  constructor(readonly code: SiteErrorCode | 'offline', readonly fields: Record<string, FieldError> = {}, readonly retryAfter?: number) {
    super(code);
  }

  /** For people: what happened and what to do. */
  get text(): string {
    if (this.code === 'offline') return texts.errors.offline;
    if (this.code === 'too_many_attempts' && this.retryAfter) return texts.errors.wait(this.retryAfter);
    return texts.errors.codes[this.code];
  }

  /** What is wrong with one field, or nothing. Passwords and reasons have words of their own. */
  field(name: string): string | undefined {
    const code = this.fields[name];
    if (!code) return undefined;
    const own: Record<string, Partial<Record<FieldError, string>>> = { note: texts.errors.note, password: texts.errors.password, newPassword: texts.errors.password, email: texts.errors.email };
    return own[name]?.[code] ?? texts.errors.fields[code];
  }
}

export async function failureFrom(answer: Response): Promise<Failure> {
  const body = (await answer.json().catch(() => null)) as Partial<SiteError> | null;
  const code = body?.error?.code;
  return new Failure(code && code in texts.errors.codes ? code : 'unknown', body?.error?.fields, body?.error?.retryAfter);
}
