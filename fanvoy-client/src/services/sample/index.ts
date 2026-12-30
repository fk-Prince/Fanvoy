import { photonPlaces } from '../places';
import type { LiveService, Services } from '../types';
import { auth } from './auth';
import { chat } from './chat';
import { concerts } from './concerts';
import { subscribe } from './db';
import { demo } from './demo';
import { groups } from './groups';
import { plans } from './plans';
import { profile } from './profile';
import { safety } from './safety';

/** Every change happens on this phone, so there is nothing to wait for. */
const live: LiveService = { needsPolling: () => false, onChange: () => () => undefined };

export const sampleServices: Services = {
  auth, profile, concerts, plans, groups, chat, places: photonPlaces, safety, live, push: null, demo, subscribe,
};
