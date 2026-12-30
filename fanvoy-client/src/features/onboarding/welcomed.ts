import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'fanvoy.welcomed.v1';

/** Whether someone already chose how to start on this device, by signing in or by browsing without an account. */
export async function wasWelcomed(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) !== null;
  } catch {
    // Storage is unreadable: opening on the concerts beats asking again at every start.
    return true;
  }
}

export const markWelcomed = (): Promise<void> => AsyncStorage.setItem(KEY, '1').catch(() => undefined);
export const forgetWelcome = (): Promise<void> => AsyncStorage.removeItem(KEY).catch(() => undefined);
