declare module '#app' {
  interface PageMeta {
    /** Can be opened without logging in. */
    isPublic?: boolean;
    /** Only for owners. The server checks this too. */
    isForOwners?: boolean;
  }
}

/** Decides who sees a page. It only keeps people from pages without use for them: the Fanvoy server decides about the data. */
export default defineNuxtRouteMiddleware((to) => {
  const admin = useAdmin();
  if (import.meta.server) admin.value = useRequestEvent()?.context.admin ?? null;

  if (to.meta.isPublic) return admin.value && to.path === '/sign-in' ? navigateTo('/') : undefined;
  if (!admin.value) return navigateTo({ path: '/sign-in', query: to.fullPath === '/' ? {} : { to: to.fullPath } });
  if (to.meta.isForOwners && admin.value.role !== 'owner') return abortNavigation(createError({ status: 403, message: 'not_allowed', fatal: true }));
});
