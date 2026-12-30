import type { Me } from '#shared/types/admin-api';

/** Who is logged in. The page middleware fills it; nothing secret is in it. */
export const useAdmin = () => useState<Me | null>('admin', () => null);

async function ask<T>(address: string, method = 'GET', body?: object): Promise<T> {
  let answer: Response;
  try {
    answer = await fetch(address, method === 'GET' ? {} : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  } catch {
    throw new Failure('offline');
  }
  if (!answer.ok) throw await failureFrom(answer);
  return (answer.status === 204 ? undefined : await answer.json()) as T;
}

/**
 * Questions to the server. `get('/people')` is `GET /api/admin/v1/people` of docs/ADMIN-API.md. Only what is on the list in
 * server/utils/allow-list.ts passes. Everything that goes wrong is a `Failure`. When the session has ended, the login page opens.
 */
export function useApi() {
  const admin = useAdmin(), router = useRouter();
  async function inside<T>(path: string, method?: string, body?: object): Promise<T> {
    try {
      return await ask<T>(`/api/admin${path}`, method, body);
    } catch (error) {
      if (error instanceof Failure && error.code === 'not_signed_in' && admin.value) {
        admin.value = null;
        await router.push({ path: '/sign-in', query: { ended: '1', to: router.currentRoute.value.fullPath } });
      }
      throw error;
    }
  }
  return {
    get: <T>(path: string) => inside<T>(path),
    post: <T = void>(path: string, body: object) => inside<T>(path, 'POST', body),
    put: <T = void>(path: string, body: object) => inside<T>(path, 'PUT', body),
    remove: <T = void>(path: string, body: object = {}) => inside<T>(path, 'DELETE', body),
    /** The few addresses of this website itself, such as logging in. */
    own: <T = void>(path: string, method: 'POST' | 'DELETE', body: object = {}) => ask<T>(`/api${path}`, method, body),
  };
}
