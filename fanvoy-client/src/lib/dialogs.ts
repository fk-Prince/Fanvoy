import { ActionSheetIOS, Alert, Platform } from 'react-native';

import i18n from '@/i18n';

/** Native confirmation. Resolves to false when dismissed. */
export function confirm({ title, message, confirmLabel, destructive }: {
  title: string; message?: string; confirmLabel: string; destructive?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: i18n.t('actions.cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

export function notify(title: string, message?: string): void {
  Alert.alert(title, message);
}

export type MenuAction = { label: string; destructive?: boolean; onPress: () => void };

/** Action sheet on iOS, dialog on Android. Android dialogs hold three buttons, so pass at most two actions. */
export function showMenu(title: string, actions: readonly MenuAction[]): void {
  const cancel = i18n.t('actions.cancel');
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions({
      title,
      options: [...actions.map((a) => a.label), cancel],
      cancelButtonIndex: actions.length,
      destructiveButtonIndex: actions.flatMap((a, i) => (a.destructive ? [i] : [])),
    }, (index) => actions[index]?.onPress());
    return;
  }
  Alert.alert(title, undefined, [
    { text: cancel, style: 'cancel' },
    ...actions.slice(0, 2).map((a) => ({ text: a.label, onPress: a.onPress })),
  ], { cancelable: true });
}
