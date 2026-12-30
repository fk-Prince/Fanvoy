import { useNetworkState } from 'expo-network';

/** True only when the system reports no connection. Unknown counts as online. */
export function useIsOffline(): boolean {
  const { isConnected } = useNetworkState();
  return isConnected === false;
}
