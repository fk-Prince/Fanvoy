import type { ComponentProps } from 'react';

import { Logo } from '@/components/Logo';

import { Appear } from './MotionList';

/** The supplied logo, fading and rising in as a whole. Never tilt, stretch, recolor or redraw it. */
export function LogoEntrance(props: ComponentProps<typeof Logo>) {
  return <Appear><Logo {...props} /></Appear>;
}
