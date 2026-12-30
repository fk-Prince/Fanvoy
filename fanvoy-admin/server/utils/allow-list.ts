/** What the browser may ask of the admin API through this website. Anything else is "not found". */
interface Rule {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: RegExp;
  /** Names allowed in the query. */
  query?: string[];
}

const id = '[A-Za-z0-9_-]{1,100}';
const at = (path: string) => new RegExp(`^${path}$`);

const rules: Rule[] = [
  { method: 'GET', path: at('/me') },
  { method: 'PUT', path: at('/me/password') },

  { method: 'GET', path: at('/overview') },
  { method: 'GET', path: at('/health') },
  { method: 'GET', path: at('/log'), query: ['admin', 'action', 'page'] },

  { method: 'GET', path: at('/reports'), query: ['status', 'page'] },
  { method: 'GET', path: at(`/reports/(user|group|message|concert|app)/${id}`), query: ['page'] },
  { method: 'POST', path: at(`/reports/(user|group|message|concert|app)/${id}/(review|close|delete_message|suspend|suspend_deleted)`) },

  { method: 'GET', path: at('/concerts'), query: ['q', 'filter', 'page'] },
  { method: 'GET', path: at(`/concerts/${id}`) },
  { method: 'POST', path: at(`/concerts/${id}/(confirm|clear|remove|postpone|cancel)`) },

  { method: 'GET', path: at('/people'), query: ['q', 'status', 'page'] },
  { method: 'GET', path: at(`/people/${id}`) },
  { method: 'POST', path: at(`/people/${id}/(suspend|lift)`) },
  { method: 'GET', path: at('/suspended'), query: ['page', 'deleted'] },
  { method: 'POST', path: at(`/suspended/deleted/${id}/lift`) },

  { method: 'GET', path: at('/groups'), query: ['q', 'status', 'page'] },
  { method: 'GET', path: at(`/groups/${id}`) },

  { method: 'GET', path: at('/invitations'), query: ['page'] },
  { method: 'POST', path: at('/invitations') },
  { method: 'DELETE', path: at(`/invitations/${id}`) },
  { method: 'GET', path: at('/admins'), query: ['page'] },
  { method: 'POST', path: at(`/admins/${id}/(deactivate|activate)`) },
];

/** The address to ask, or null. `path` is taken as it was sent: a % in it never matches. */
export function allowed(method: string, path: string, query: URLSearchParams): string | null {
  const rule = rules.find((r) => r.method === method && r.path.test(path));
  if (!rule) return null;
  const kept = new URLSearchParams();
  for (const name of rule.query ?? []) {
    const value = query.get(name);
    if (value !== null) kept.set(name, value);
  }
  const text = kept.toString();
  return text ? `${path}?${text}` : path;
}
