import type { SiteError } from '#shared/types/site';

export function refuse(status: number, code: SiteError['error']['code']): Response {
  return Response.json({ error: { code } } satisfies SiteError, { status });
}
