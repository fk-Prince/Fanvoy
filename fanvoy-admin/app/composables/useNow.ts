/** The time now, once for the whole website. It moves every half minute, so that "2 minutes ago" stays true. */
const now = ref(Date.now());
let watchers = 0;
let timer: ReturnType<typeof setInterval> | undefined;

export function useNow() {
  onMounted(() => {
    now.value = Date.now();
    if (watchers++ === 0) timer = setInterval(() => (now.value = Date.now()), 30_000);
  });
  onUnmounted(() => {
    if (--watchers === 0) clearInterval(timer);
  });
  return readonly(now);
}
