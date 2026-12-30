/**
 * Filters, search and page of a list, kept in the address: a link or the back button brings the same list again.
 *
 *   const list = useListAddress({ status: ['all', 'active', 'suspended'] });
 *   list.choice.status   the chosen one; the first is the usual one and is not written into the address
 *   list.q, list.page
 *   list.query           for the server: "?status=active&page=2", or ""
 *   list.to({ status: 'active' })   the address with a change; a new filter starts at page 1
 */
export function useListAddress<const C extends Record<string, readonly string[]>>(choices: C) {
  type Choice = { [K in keyof C]: C[K][number] };
  type Change = Partial<Choice> & { q?: string; page?: number };
  type Pairs = Record<string, string | number | undefined>;
  const route = useRoute();
  const text = (name: string) => { const value = route.query[name]; return (Array.isArray(value) ? value[0] : value) ?? ''; };

  const choice = computed(() => Object.fromEntries(Object.entries(choices).map(([name, all]) => [name, all.includes(text(name)) ? text(name) : all[0]])) as Choice);
  const q = computed(() => text('q').slice(0, 80));
  const page = computed(() => Math.max(1, Math.floor(Number(text('page'))) || 1));

  function pairs(change: Pairs): Record<string, string> {
    const next = { ...choice.value, q: q.value, page: 1, ...change } as Pairs;
    const kept: Record<string, string> = {};
    for (const [name, value] of Object.entries(next)) {
      const usual = name === 'q' ? '' : name === 'page' ? 1 : choices[name]?.[0];
      if (value !== undefined && value !== usual) kept[name] = String(value);
    }
    return kept;
  }
  const query = computed(() => {
    const words = new URLSearchParams(pairs({ page: page.value })).toString();
    return words ? `?${words}` : '';
  });
  return reactive({ choice, q, page, query, to: (change: Change) => ({ path: route.path, query: pairs(change as Pairs) }) });
}
