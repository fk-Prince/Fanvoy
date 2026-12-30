/** The group page and its chat over the app's real routes: going back and forth must not pile up copies. */
import './support/native-mocks';

import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { services } from '@/services';
import { FEATURED_CONCERT_ID } from '@/services/sample/seed/constants';

const press = async (name: string) => fireEvent.press(await screen.findByRole('button', { name }));

test('group page and chat return to each other', async () => {
  await services.auth.logIn({ email: 'sam@example.com', password: 'made up' });
  await services.profile.saveMine({
    displayName: 'Sam', birthDate: '1990-01-01', homeCity: 'Kyoto', homeCountry: 'JP', languages: ['en'],
    photoUri: null, bio: '', style: null, favoriteArtistIds: [], gender: null,
  });
  const concert = await services.concerts.get(FEATURED_CONCERT_ID);
  const day = concert.startsAt.slice(0, 10);
  await services.plans.save(concert.id, {
    ticketStatus: 'have', ticketSection: null, originCity: 'Kyoto', originCountry: 'JP', arrivalDate: day, departureDate: day,
    budget: null, needs: ['company'], room: null, ageRange: { min: 18, max: 99 },
  });
  const { id } = await services.groups.create(concert.id, { name: 'Test crew', maximumMembers: 6 });

  const app = await renderRouter('./src/app', { initialUrl: `/group/${id}` });
  const depth = () => app.getRouterState()?.routes[0]?.state?.routes.length;
  await screen.findByRole('button', { name: 'Open chat' });
  const start = depth();
  expect(start).toBeGreaterThan(0);

  await press('Open chat');
  await waitFor(() => expect(app.getPathname()).toBe(`/group/${id}/chat`));
  expect(depth()).toBe(start! + 1);
  await press('Group details');
  await waitFor(() => expect(app.getPathname()).toBe(`/group/${id}`));
  expect(depth()).toBe(start);
}, 60_000);
