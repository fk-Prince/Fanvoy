import { File } from 'expo-file-system';
import { z } from 'zod';

import { chatPreviewSchema, meetingPointSchema, messageViewSchema, type MessageMedia } from '@/domain/models';

import { deleteAll, isVideoTooLarge, smallerPhoto } from '../media';
import { ServiceError, type ChatService } from '../types';
import { nothing, type Request } from './client';

/** The server keeps no more than this of a photo. */
const LONGEST_SIDE = 1600;
/** The still picture is only seen until the video plays. */
const POSTER_SIDE = 800;
/** Over a slow mobile connection. */
const UPLOAD_TIMEOUT_MS = { photo: 60_000, video: 5 * 60_000 };

/**
 * The server reads what kind of file it is from the file itself; the name and type that go along are only a hint.
 * `made` are the files that exist only for this request.
 */
async function mediaForm(clientId: string, text: string, media: MessageMedia): Promise<{ form: FormData; made: File[] }> {
  const form = new FormData();
  const made: File[] = [];
  const smaller = async (uri: string, side: number) => {
    const small = await smallerPhoto(uri, side);
    made.push(small);
    return small;
  };
  form.append('clientId', clientId);
  form.append('text', text);
  try {
    const file = new File(media.uri);
    // Found out here: while sending, a missing file looks the same as a lost connection, and trying again would never help.
    if (!file.exists) throw new ServiceError('invalid');
    if (isVideoTooLarge(media)) throw new ServiceError('media_too_large');
    form.append('media', media.kind === 'photo' ? await smaller(media.uri, LONGEST_SIDE) : file);
  } catch (error) {
    // An address or picture that this phone cannot read.
    throw error instanceof ServiceError ? error : new ServiceError('invalid');
  }
  if (media.kind === 'video' && media.posterUri) {
    // A video without its still picture is better than no video.
    const poster = await smaller(media.posterUri, POSTER_SIDE).catch(() => null);
    if (poster) form.append('poster', poster);
  }
  return { form, made };
}

export const createChat = (request: Request): ChatService => ({
  list: () => request(['chats'], z.array(chatPreviewSchema)),
  messages: (groupId) => request(['groups', groupId, 'messages'], z.array(messageViewSchema)),
  async send(groupId, { clientId, text, media }) {
    if (!media) return request(['groups', groupId, 'messages'], messageViewSchema, { method: 'POST', body: { clientId, text } });
    const { form: body, made } = await mediaForm(clientId, text, media);
    try {
      return await request(['groups', groupId, 'media'], messageViewSchema, { method: 'POST', body, timeout: UPLOAD_TIMEOUT_MS[media.kind] });
    } finally {
      deleteAll(made);
    }
  },
  react: (groupId, messageId, emoji) =>
    request(['groups', groupId, 'messages', messageId, 'reaction'], messageViewSchema, { method: 'PUT', body: { emoji } }),
  setPinned: (groupId, messageId, pinned) =>
    request(['groups', groupId, 'messages', messageId, 'pin'], messageViewSchema, { method: 'PUT', body: { pinned } }),
  pinned: (groupId) => request(['groups', groupId, 'pinned'], z.array(messageViewSchema)),
  markRead: (groupId) => request(['groups', groupId, 'read'], nothing, { method: 'POST' }),
  setMeetingPoint: (groupId, input) => request(['groups', groupId, 'meeting-point'], meetingPointSchema, { method: 'PUT', body: input }),
  clearMeetingPoint: (groupId) => request(['groups', groupId, 'meeting-point'], nothing, { method: 'DELETE' }),
});
