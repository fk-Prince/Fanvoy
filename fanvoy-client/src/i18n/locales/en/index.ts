import { chat } from './chat';
import { common } from './common';
import { concerts } from './concerts';
import { groups } from './groups';
import { matches } from './matches';
import { plan } from './plan';
import { profile } from './profile';
import { safety } from './safety';

export const en = { common, concerts, profile, plan, matches, groups, chat, safety } as const;
