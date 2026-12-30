import { z } from 'zod';

import { MINIMUM_AGE } from '@/config/matching';
import { artistSchema, profileInputSchema, publicUserSchema, userSchema } from '@/domain/models';
import { ageOn, localToday } from '@/domain/time';

import { deleteAll, smallerPhoto } from '../media';
import { ServiceError, type ProfileService } from '../types';
import { nothing, type Request } from './client';
import type { SessionStore } from './session';

/** A photo over a slow mobile connection takes longer than anything else. */
const UPLOAD_TIMEOUT_MS = 60_000;

/** The server keeps no more than this, and refuses a picture with very many pixels. */
const LONGEST_SIDE = 1024;
/** Fits every rule of the server. It refuses the birth date before it stores anything, so none of this is kept. */
const NOBODY = { displayName: '-', homeCity: '-', homeCountry: null, languages: [], bio: '', style: null, favoriteArtistIds: [], gender: null };

const photoSchema = z.object({ photoUri: z.string().min(1) });
/** The page asks for identity papers, so only a secure address is opened. */
const checkSchema = z.object({ url: z.url({ protocol: /^https$/ }) });

export function createProfile(request: Request, store: SessionStore): ProfileService {
  async function upload(uri: string): Promise<string> {
    const form = new FormData();
    const small = await smallerPhoto(uri, LONGEST_SIDE);
    form.append('photo', small);
    try {
      return (await request(['profile', 'photo'], photoSchema, { method: 'POST', body: form, timeout: UPLOAD_TIMEOUT_MS })).photoUri;
    } finally {
      deleteAll([small]);
    }
  }

  return {
    getMine: () => request(['profile'], userSchema.nullable()),

    async saveMine(input) {
      const parsed = profileInputSchema.safeParse(input);
      if (!parsed.success) throw new ServiceError('invalid');
      const { photoUri, ...fields } = parsed.data;
      // The server checks too. Checking here first means that the birth date of a person under 18 is never sent.
      if (ageOn(fields.birthDate, localToday()) < MINIMUM_AGE) throw new ServiceError('underage');

      const user = await request(['profile'], userSchema, { method: 'PUT', body: fields });
      const held = store.current();
      if (held && !held.session.hasProfile) await store.update(held.token, { session: { ...held.session, hasProfile: true } });

      try {
        if (photoUri === null) {
          if (user.photoUri !== null) await request(['profile', 'photo'], nothing, { method: 'DELETE' });
          return { ...user, photoUri: null };
        }
        // An address from the server is the photo that is already there.
        return /^https?:/i.test(photoUri) ? user : { ...user, photoUri: await upload(photoUri) };
      } catch (error) {
        const photoError = error instanceof ServiceError ? error : new ServiceError('unknown');
        if (photoError.code === 'underage') throw photoError;
        return { ...user, photoError };
      }
    },

    async refuseUnderage() {
      try {
        // Today stands in for the real birth date: the server only has to know that it was under 18.
        await request(['profile'], userSchema, { method: 'PUT', body: { ...NOBODY, birthDate: localToday() } });
      } catch (error) {
        return error instanceof ServiceError && error.code === 'underage';
      }
      return false;
    },

    getPublic: (userId) => request(['users', userId], publicUserSchema),
    listArtists: () => request(['artists'], z.array(artistSchema), { signIn: 'none' }),
    runDemoVerification: async () => { throw new ServiceError('method_unavailable'); },
    startVerification: async () => (await request(['profile', 'verification'], checkSchema, { method: 'POST' })).url,
  };
}
