/**
 * Loads something for a page and loads it again when its address changes.
 *
 *   const people = useLoad<List<PersonItem>>(() => `/people${list.query}`);
 *   people.data, people.failure, people.isLoading, people.reload()
 *
 * It only runs in the browser: the page itself arrives at once, without anybody's data in it. While it loads again, the old
 * data stays. Two places that ask for the same address share one answer.
 */
export function useLoad<T>(address: () => string) {
  const { get } = useApi();
  const { data, error, status, refresh } = useAsyncData<T, Failure>(() => `load:${address()}`, () => get<T>(address()), { server: false, lazy: true, deep: false, dedupe: 'defer' });
  // Keeps showing the last page of a list while the next one comes.
  const shown = shallowRef<T | undefined>(data.value ?? undefined);
  watch(data, (value) => { if (value) shown.value = value; });
  const failure = computed(() => {
    const cause = error.value as unknown;
    if (!cause) return null;
    if (cause instanceof Failure) return cause;
    const inner = (cause as Error).cause;
    return inner instanceof Failure ? inner : new Failure('unknown');
  });
  return reactive({
    data: shown,
    failure,
    isLoading: computed(() => status.value === 'pending' || status.value === 'idle'),
    reload: () => refresh(),
  });
}
