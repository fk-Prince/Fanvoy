import { z } from 'zod';

import { concertViewSchema, groupViewSchema, matchSuggestionSchema, planSchema, tripViewSchema } from '@/domain/models';

import type { ConcertService, GroupService, PlanService } from '../types';
import { nothing, type Request } from './client';

export const createConcerts = (request: Request): ConcertService => ({
  search: ({ query, place, from, to, kind }) => request(['concerts'], z.array(concertViewSchema), {
    query: { query: query.trim(), placeType: place?.type ?? null, placeValue: place?.value ?? null, from, to, kind }, signIn: 'optional',
  }),
  get: (concertId) => request(['concerts', concertId], concertViewSchema, { signIn: 'optional' }),
  places: () => request(['concerts', 'places'], z.object({ cities: z.array(z.string()), countries: z.array(z.string()) }), { signIn: 'none' }),
  add: (input) => request(['concerts'], z.object({ concert: concertViewSchema, isNew: z.boolean() }), { method: 'POST', body: input }),
  update: (concertId, input) => request(['concerts', concertId], concertViewSchema, { method: 'PUT', body: input }),
});

export const createPlans = (request: Request): PlanService => ({
  getMine: (concertId) => request(['concerts', concertId, 'plan'], planSchema.nullable()),
  save: (concertId, input) => request(['concerts', concertId, 'plan'], planSchema, { method: 'PUT', body: input }),
  withdraw: (concertId) => request(['concerts', concertId, 'plan'], nothing, { method: 'DELETE' }),
  listTrips: () => request(['trips'], z.array(tripViewSchema)),
});

export const createGroups = (request: Request): GroupService => ({
  suggestions: (concertId) => request(['concerts', concertId, 'suggestions'], z.array(matchSuggestionSchema)),
  get: (groupId) => request(['groups', groupId], groupViewSchema),
  create: (concertId, input) => request(['concerts', concertId, 'groups'], groupViewSchema, { method: 'POST', body: input }),
  update: (groupId, input) => request(['groups', groupId], groupViewSchema, { method: 'PUT', body: input }),
  requestToJoin: (groupId, note) => request(['groups', groupId, 'request'], groupViewSchema, { method: 'POST', body: { note } }),
  cancelRequest: (groupId) => request(['groups', groupId, 'request'], groupViewSchema.nullable(), { method: 'DELETE' }),
  respond: (groupId, membershipId, accept) =>
    request(['groups', groupId, 'requests', membershipId], groupViewSchema, { method: 'POST', body: { accept } }),
  leave: (groupId) => request(['groups', groupId, 'leave'], nothing, { method: 'POST' }),
  removeMember: (groupId, userId) => request(['groups', groupId, 'members', userId], groupViewSchema, { method: 'DELETE' }),
  passOrganizer: (groupId, userId) => request(['groups', groupId, 'organizer'], groupViewSchema, { method: 'POST', body: { userId } }),
});
