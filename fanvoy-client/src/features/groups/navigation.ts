import { router, useNavigation } from 'expo-router';

type GroupRoute = 'group/[id]/index' | 'group/[id]/chat';

/** Whether the screen right under this one is the given page of the same group. Ask when acting, not while rendering. */
export function useIsBelow(route: GroupRoute, groupId: string): () => boolean {
  const navigation = useNavigation();
  return () => {
    const state = navigation.getState();
    const below = state?.routes[state.index - 1];
    return below?.name === route && (below.params as { id?: string } | undefined)?.id === groupId;
  };
}

/** The group page and its chat link to each other: go back to the one already open instead of stacking copies. */
export function useOpenGroupRoute(route: GroupRoute, groupId: string): () => void {
  const isBelow = useIsBelow(route, groupId);
  return () => {
    if (isBelow()) router.back();
    else router.navigate({ pathname: route === 'group/[id]/chat' ? '/group/[id]/chat' : '/group/[id]', params: { id: groupId } });
  };
}
