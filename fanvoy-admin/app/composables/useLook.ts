export type Look = 'system' | 'light' | 'dark';

/** Light, dark, or like the device. Kept in a cookie so that the page arrives in the right one. */
export function useLook() {
  const cookie = useCookie<Look | null>('fanvoy-admin-look', { maxAge: 365 * 24 * 60 * 60, sameSite: 'strict', path: '/' });
  return computed<Look>({
    get: () => (cookie.value === 'light' || cookie.value === 'dark' ? cookie.value : 'system'),
    set: (look) => { cookie.value = look === 'system' ? null : look; },
  });
}
