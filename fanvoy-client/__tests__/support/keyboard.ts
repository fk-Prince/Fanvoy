import { act } from '@testing-library/react-native';
import { DeviceEventEmitter } from 'react-native';

/** Says that the phone's keyboard opened or closed, the way both iOS and Android do. */
async function tell(names: string[], height: number) {
  const place = { screenX: 0, screenY: 1334 - height, width: 750, height };
  await act(async () => {
    for (const name of names) DeviceEventEmitter.emit(name, { duration: 0, easing: 'keyboard', startCoordinates: place, endCoordinates: place });
  });
}

export const openKeyboard = () => tell(['keyboardWillShow', 'keyboardDidShow'], 300);
export const closeKeyboard = () => tell(['keyboardWillHide', 'keyboardDidHide'], 0);
