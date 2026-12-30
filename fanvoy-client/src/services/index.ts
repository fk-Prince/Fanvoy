import { SERVER } from '@/config/server';

import { createApiServices } from './api';
import { sampleServices } from './sample';
import type { Services } from './types';

/** The only place that picks an implementation: the server when there is an address for one, or else the sample data. */
export const services: Services = SERVER ? createApiServices(SERVER) : sampleServices;

export * from './types';
