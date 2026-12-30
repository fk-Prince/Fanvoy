import { useState } from 'react';
import { RefreshControl, type RefreshControlProps } from 'react-native';

import { useColors } from '@/theme';

/** Refresh props that spin only for a pull, not for quiet background updates. */
export function usePullToRefresh(refetch: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = () => {
    setRefreshing(true);
    void refetch().finally(() => setRefreshing(false));
  };
  return { refreshing, onRefresh };
}

/** Lists and scroll views clone this element and pass extra props, so they are handed on. */
export function PullToRefresh(props: RefreshControlProps) {
  const colors = useColors();
  return <RefreshControl tintColor={colors.text} colors={[colors.text]} progressBackgroundColor={colors.surface} {...props} />;
}
