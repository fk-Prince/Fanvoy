import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import type { MessageMedia } from '@/domain/models';

import { MAXIMUM_VIDEO_BYTES } from './types';

/** Photos and videos on this phone, before they are sent. */

/** A smaller JPEG in a new file. Throws when the original is gone or is no picture. */
export async function smallerPhoto(uri: string, longestSide: number): Promise<File> {
  // Made smaller while it is read, so that a huge photo never has to fit in memory. This also leaves out where it was taken.
  const picture = await ImageManipulator.manipulate(uri, { maxWidth: longestSide, maxHeight: longestSide }).renderAsync();
  const small = await picture.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
  return new File(small.uri);
}

/** Copies made for this app only take up space once they are sent or given up. A file that is already gone is fine. */
function deleteFile(file: () => File) {
  try {
    file().delete();
  } catch {
    // The system empties this folder too.
  }
}
export const deleteAt = (uri: string) => deleteFile(() => new File(uri));
export const deleteAll = (files: readonly File[]) => files.forEach((file) => deleteFile(() => file));

/** The picker made copies for this app, never the person's own file. */
export function discard({ uri, posterUri }: MessageMedia) {
  deleteAt(uri);
  if (posterUri) deleteAt(posterUri);
}

/** A video that is gone counts as 0 bytes, so it is not too large. */
export const isVideoTooLarge = ({ kind, uri }: MessageMedia): boolean => kind === 'video' && new File(uri).size > MAXIMUM_VIDEO_BYTES;
