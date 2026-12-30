/* Stand-ins for native modules, and shared steps, for tests that run the app's real routes. Import this first. */
import type { ReactElement } from 'react';

import type { User } from '@/domain/models';
import { addDays, dateInZone } from '@/domain/time';
import type { Services } from '@/services';

jest.mock('@expo-google-fonts/outfit', () => ({ useFonts: () => [true, null] }));
jest.mock('expo-router/native-tabs', () => {
  const { Tabs } = jest.requireActual<typeof import('expo-router')>('expo-router');
  const { Children, createElement } = jest.requireActual<typeof import('react')>('react');
  const Nothing = () => null;
  const Trigger = Object.assign(() => null, { Icon: Nothing, Label: Nothing, Badge: Nothing });
  // JavaScript tabs show only the screens declared in the layout, so each trigger becomes a screen.
  const NativeTabs = ({ children }: { children: ReactElement<{ name: string }>[] }) =>
    createElement(Tabs, { screenOptions: { headerShown: false } },
      Children.map(children, ({ props: { name } }) => createElement(Tabs.Screen, { name })));
  return { NativeTabs: Object.assign(NativeTabs, { Trigger }) };
});
jest.mock('@react-native-community/datetimepicker', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, default: (props: object) => createElement(View, { ...props, testID: 'date-picker' }), DateTimePickerAndroid: { open: jest.fn() } };
});
// Expo Router's test helper loads this file in place of Reanimated. The packaged one needs native code.
jest.mock('react-native-reanimated/mock', () => jest.requireActual<object>('../../src/components/motion/testing'));

// Registers the library's own clean-up while hooks are still allowed; a restarted app would do so inside a test.
jest.requireActual('expo-router/testing-library');
process.env.RNTL_SKIP_AUTO_CLEANUP = 'true';

/** Looked up each time, because a test that restarts the app gets new copies of every module. */
const testing = () => jest.requireActual<typeof import('expo-router/testing-library')>('expo-router/testing-library');
const native = () => jest.requireActual<typeof import('react-native')>('react-native');

export const press = async (name: string | RegExp) => {
  const { fireEvent, screen } = testing();
  await fireEvent.press(await screen.findByRole('button', { name }));
};

/** Presses something that opens a native dialog, then answers the dialog. */
export async function pressAndConfirm(name: string | RegExp, answer: string) {
  const alert = jest.spyOn(native().Alert, 'alert').mockImplementation(() => undefined);
  await press(name);
  await answerDialog(alert, answer);
}

/** Picks from a native menu. With `answer`, also answers the dialog that the choice opens. */
export async function pressAndChoose(name: string | RegExp, choice: string, answer?: string) {
  const { act } = testing();
  const { ActionSheetIOS, Alert } = native();
  const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation(() => undefined);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await press(name);
  const [{ options }, onChoice] = sheet.mock.lastCall!;
  expect(options).toContain(choice);
  await act(async () => onChoice(options.indexOf(choice)));
  if (answer) await answerDialog(alert, answer);
}

async function answerDialog(alert: jest.SpyInstance<void, Parameters<typeof import('react-native').Alert.alert>>, answer: string) {
  const { act, waitFor } = testing();
  await waitFor(() => expect(alert).toHaveBeenCalled());
  const buttons = alert.mock.lastCall?.[2] ?? [];
  expect(buttons.map((b) => b.text)).toContain(answer);
  alert.mockClear();
  await act(async () => buttons.find((b) => b.text === answer)?.onPress?.());
}

/** Signs in as someone with a profile and a plan for the concert, without going through the screens. */
export async function travelTo(services: Services, concertId: string, displayName = 'Robin 유나'): Promise<User> {
  await services.auth.signIn('google');
  const me = await services.profile.saveMine({
    displayName, birthDate: '1996-05-20', homeCity: 'Osaka', homeCountry: 'JP', languages: ['ja', 'en'], photoUri: null,
    bio: '', style: 'crowd', favoriteArtistIds: [], gender: null,
  });
  const { startsAt, endsAt, venue } = await services.concerts.get(concertId);
  await services.plans.save(concertId, {
    ticketStatus: 'have', ticketSection: null, originCity: 'Osaka', originCountry: 'JP',
    arrivalDate: addDays(dateInZone(startsAt, venue.timeZone), -1), departureDate: addDays(dateInZone(endsAt, venue.timeZone), 1),
    budget: null, needs: ['company'], room: null, ageRange: { min: 18, max: 99 },
  });
  return me;
}
