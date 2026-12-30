import './globals';
import { config } from '@vue/test-utils';
import * as vue from 'vue';
import { afterEach, vi } from 'vitest';
import AppButton from '~/components/AppButton.vue';
import AppIcon from '~/components/AppIcon';
import DialogBox from '~/components/DialogBox.vue';
import LocalTime from '~/components/LocalTime.vue';
import NoticeBox from '~/components/NoticeBox.vue';
import StatusWord from '~/components/StatusWord.vue';
import { useNow } from '~/composables/useNow';
import { Failure } from '~/utils/failure';
import * as format from '~/utils/format';
import { texts } from '~/utils/texts';

/** What Nuxt imports by itself. */
export const said: string[] = [];
export const route = vue.reactive<{ path: string; query: Record<string, string> }>({ path: '/people', query: {} });
Object.assign(globalThis, format, { Failure, texts, useNow, useRoute: () => route, useToasts: () => ({ say: (text: string) => said.push(text) }) });

// Templates look for these on the component.
config.global.mocks = { texts, ...format };
config.global.components = { AppButton, AppIcon, DialogBox, LocalTime, NoticeBox, StatusWord };
config.global.stubs = { NuxtLink: { props: ['to'], template: '<a :href="typeof to === \'string\' ? to : to.path"><slot /></a>' } };

afterEach(() => { said.length = 0; route.query = {}; vi.useRealTimers(); });
