import type { RouteLocationRaw } from 'vue-router';

/** After the last thing on a page was decided, that page has nothing any more although the list goes on: then the last real page opens. */
export function useRealPage(list: () => { items: unknown[]; page: number; pages: number } | undefined, to: (page: number) => RouteLocationRaw) {
  watch(list, (now) => {
    if (now && !now.items.length && now.page > now.pages) void navigateTo(to(Math.max(1, now.pages)), { replace: true });
  }, { immediate: true });
}
