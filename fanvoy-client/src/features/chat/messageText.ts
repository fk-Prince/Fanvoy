import type { TFunction } from 'i18next';

import type { Message } from '@/domain/models';

/** Length of a video as players show it: "0:42", "12:05" or "1:02:03". */
export function videoLength(durationMs: number): string {
  const total = Math.round(durationMs / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

/** What a message says in words, also when it is a photo or video: in previews, for screen readers and in questions about it. */
export function messageText(t: TFunction<'chat'>, { text, media }: Pick<Message, 'text' | 'media'>): string {
  if (!media) return text;
  if (media.kind === 'photo') return text ? t('media.photoWithText', { text }) : t('media.photo');
  return text ? t('media.videoWithText', { text }) : t('media.video');
}
