import type { Overview } from '#shared/types/admin-api';

/** The overview, for its page and for the numbers in the navigation. It loads again every minute while somebody looks. */
export const useOverview = () => useLoad<Overview>(() => '/overview');

export function useEveryMinute(run: () => void) {
  let timer: ReturnType<typeof setInterval> | undefined, last = Date.now();
  const again = () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < 55_000) return;
    last = Date.now();
    run();
  };
  onMounted(() => {
    timer = setInterval(again, 60_000);
    document.addEventListener('visibilitychange', again);
  });
  onUnmounted(() => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', again);
  });
}
