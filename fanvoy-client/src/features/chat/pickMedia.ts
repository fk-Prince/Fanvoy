import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { createVideoPlayer, type VideoPlayer } from 'expo-video';

import type { MessageMedia } from '@/domain/models';
import { deleteAt, isVideoTooLarge } from '@/services/media';
import { MAXIMUM_VIDEO_BYTES } from '@/services/types';

/** At a time. Each becomes a message of its own, so more would bury the conversation. */
export const MAXIMUM_CHOSEN = 5;
/** Longest side of the still picture of a video. It is never shown larger than the chat. */
const STILL_SIDE = 1024;
/** A video that takes longer to open is sent without a still picture. */
const OPEN_TIMEOUT_MS = 10_000;
/** Only used for the shape, when neither the system nor the file tells the real size. */
const UNKNOWN_SIZE = { width: 1280, height: 960 };

export type Chosen = { media: MessageMedia[]; tooLarge: number; notOpened: number };

/** The system hands over only what was chosen, so no permission is asked for. Null when the person changed their mind. */
export async function pickMedia(room: number): Promise<Chosen | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'],
    allowsMultipleSelection: true,
    selectionLimit: room,
    orderedSelection: true,
    quality: 1,
    // Handing over the original video makes iOS ask for the whole library. This copy also plays on every phone and is smaller.
    videoExportPreset: ImagePicker.VideoExportPreset.H264_1280x720,
  });
  return result.canceled ? null : prepare(result.assets, room);
}

/** What was chosen while Android had stopped the app to free memory. Null when there is nothing. */
export async function recoverPicked(room: number): Promise<Chosen | null> {
  const result = await ImagePicker.getPendingResultAsync();
  if (!result) return null;
  if ('code' in result) throw new Error(result.message);
  return result.canceled ? null : prepare(result.assets, room);
}

/** One after another: a phone with little memory cannot open several videos at once. */
async function prepare(assets: readonly ImagePicker.ImagePickerAsset[], room: number): Promise<Chosen> {
  const chosen: Chosen = { media: [], tooLarge: 0, notOpened: 0 };
  // Not every system picker keeps to the limit.
  for (const asset of assets.slice(0, room)) {
    if (asset.type === 'video' && isTooLarge(asset)) {
      deleteAt(asset.uri);
      chosen.tooLarge += 1;
      continue;
    }
    const media = await (asset.type === 'video' ? video(asset) : asset.type === 'image' ? photo(asset) : null);
    if (media) chosen.media.push(media);
    else chosen.notOpened += 1;
  }
  return chosen;
}

type Asset = ImagePicker.ImagePickerAsset;
type Size = { width: number; height: number };

/** The system can answer 0 when it does not know. */
function known({ width, height }: Size): Size | null {
  const size = { width: Math.round(width), height: Math.round(height) };
  return size.width > 0 && size.height > 0 ? size : null;
}

function isTooLarge({ uri, fileSize }: Asset): boolean {
  if (fileSize) return fileSize > MAXIMUM_VIDEO_BYTES;
  try {
    return isVideoTooLarge({ kind: 'video', uri, posterUri: null, ...UNKNOWN_SIZE, durationMs: null });
  } catch {
    // Checked again while sending.
    return false;
  }
}

async function photo(asset: Asset): Promise<MessageMedia | null> {
  const size = known(asset) ?? await measure(asset.uri);
  return size && { kind: 'photo', uri: asset.uri, posterUri: null, ...size, durationMs: null };
}

/** Opening the photo tells its size. One that does not open cannot be sent either. */
async function measure(uri: string): Promise<Size | null> {
  try {
    return known(await ImageManipulator.manipulate(uri, { maxWidth: STILL_SIDE, maxHeight: STILL_SIDE }).renderAsync());
  } catch {
    return null;
  }
}

async function video(asset: Asset): Promise<MessageMedia> {
  const still = await stillOf(asset.uri, asset.duration ?? 0);
  const size = known(asset) ?? (still && known(still)) ?? UNKNOWN_SIZE;
  return {
    kind: 'video', uri: asset.uri, posterUri: still?.uri ?? null, ...size,
    durationMs: asset.duration ? Math.round(asset.duration) : null,
  };
}

/** A picture from the start of a video, saved as a file. Null when it cannot be made: the video can still be sent. */
async function stillOf(uri: string, durationMs: number): Promise<(Size & { uri: string }) | null> {
  let player: VideoPlayer | undefined;
  try {
    player = createVideoPlayer(uri);
    await untilReady(player);
    // The very first picture is often black.
    const [still] = await player.generateThumbnailsAsync(Math.min(1, durationMs / 2000), { maxWidth: STILL_SIDE, maxHeight: STILL_SIDE });
    if (!still) return null;
    try {
      const picture = await ImageManipulator.manipulate(still).renderAsync();
      const saved = await picture.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
      return { uri: saved.uri, width: still.width, height: still.height };
    } finally {
      still.release();
    }
  } catch {
    return null;
  } finally {
    // This kind of player is never released by itself.
    player?.release();
  }
}

/** iOS opens the video in the background, and gives no pictures before that is done. */
function untilReady(player: VideoPlayer): Promise<void> {
  return new Promise((resolve, reject) => {
    const check = (status: VideoPlayer['status']) => {
      if (status === 'readyToPlay') stop(resolve);
      if (status === 'error') stop(() => reject(new Error('The video cannot be opened.')));
    };
    const listener = player.addListener('statusChange', ({ status }) => check(status));
    const timer = setTimeout(() => stop(() => reject(new Error('The video takes too long to open.'))), OPEN_TIMEOUT_MS);
    const stop = (then: () => void) => {
      clearTimeout(timer);
      listener.remove();
      then();
    };
    check(player.status);
  });
}
