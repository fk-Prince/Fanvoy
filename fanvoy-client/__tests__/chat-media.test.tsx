import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';

import type { ChatPreview, MessageMedia } from '@/domain/models';
import { ChatsScreen } from '@/features/chat/ChatsScreen';
import { Composer } from '@/features/chat/Composer';
import { bubbleSize, MediaBubble } from '@/features/chat/MediaBubble';
import { MediaViewer } from '@/features/chat/MediaViewer';
import { messageText, videoLength } from '@/features/chat/messageText';
import { forgetEveryone, forgetPerson, mergeSaved, stopSending, useOutbox } from '@/features/chat/outbox';
import { useOutgoing } from '@/features/chat/useOutgoing';
import * as queries from '@/hooks/queries';
import i18n from '@/i18n';
import { ServiceError } from '@/services/types';

jest.mock('@/hooks/queries');
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(), getPendingResultAsync: jest.fn(async () => null), requestMediaLibraryPermissionsAsync: jest.fn(),
  VideoExportPreset: { H264_1280x720: 6 },
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 40, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }));

const hooks = jest.mocked(queries);
const launch = jest.mocked(ImagePicker.launchImageLibraryAsync);
const pending = jest.mocked(ImagePicker.getPendingResultAsync);
const asHook = (value: unknown) => value as never;
const send = jest.fn();
const refused = jest.fn();
const KEY = 'me:g1';
const at = '2027-03-01T10:00:00.000Z';

type Asset = ImagePicker.ImagePickerAsset;
const photoAsset = (name: string, more: Partial<Asset> = {}): Asset => ({ type: 'image', uri: `file:///${name}.jpg`, width: 1200, height: 800, ...more });
const videoAsset = (name: string, more: Partial<Asset> = {}): Asset =>
  ({ type: 'video', uri: `file:///${name}.mp4`, width: 720, height: 1280, duration: 42_000, fileSize: 9_000_000, ...more });
const picked = (...assets: Asset[]) => ({ canceled: false as const, assets });

const photo: MessageMedia = { kind: 'photo', uri: 'file:///a.jpg', posterUri: null, width: 1200, height: 800, durationMs: null };
const video: MessageMedia = { kind: 'video', uri: 'file:///v.mp4', posterUri: 'file:///v.jpg', width: 720, height: 1280, durationMs: 42_000 };

let outgoing: ReturnType<typeof useOutgoing>;
function Chat() {
  const now = useOutgoing(KEY, 'g1', refused);
  useEffect(() => { outgoing = now; });
  return <Composer draftKey={KEY} onSend={now.send} />;
}
const button = (name: string) => screen.getByRole('button', { name });
const unsent = () => useOutbox.getState().unsent[KEY] ?? [];
const attached = () => useOutbox.getState().attached[KEY] ?? [];
const pick = async (...assets: Asset[]) => {
  launch.mockResolvedValueOnce(picked(...assets));
  await fireEvent.press(button('Add photos or videos'));
  await waitFor(() => expect(useOutbox.getState().choosing).toBeNull());
};
/** A send that waits until the test answers it. */
function answers() {
  const waiting: { resolve: (message: { id: string }) => void; reject: (error: Error) => void }[] = [];
  send.mockImplementation(() => new Promise((resolve, reject) => { waiting.push({ resolve, reject }); }));
  return waiting;
}

beforeEach(() => {
  jest.clearAllMocks();
  send.mockReset().mockImplementation(async ({ clientId }: { clientId: string }) => ({ id: clientId }));
  mockDevice.players.length = 0;
  mockDevice.videoStatus = 'readyToPlay';
  forgetEveryone();
  hooks.useSendMessage.mockReturnValue(asHook({ mutateAsync: send }));
});

describe('choosing', () => {
  it('shows what was chosen above the field and sends it without any text', async () => {
    await render(<Chat />);
    expect(button('Send message')).toBeDisabled();
    await pick(photoAsset('a'), videoAsset('b'));

    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, selectionLimit: 5 }));
    expect(ImagePicker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Photo, 1 of 2')).toBeTruthy();
    expect(within(screen.getByLabelText('Video, 2 of 2')).getByText('0:42')).toBeTruthy();

    await fireEvent.press(button('Send message'));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls.map(([input]) => [input.text, input.media.uri])).toEqual([['', 'file:///a.jpg'], ['', 'file:///b.mp4']]);
    expect(screen.queryByLabelText('Photo, 1 of 2')).toBeNull();
    expect(button('Send message')).toBeDisabled();
  });

  it('sends the text with the first one only', async () => {
    await render(<Chat />);
    await pick(photoAsset('a'), photoAsset('b'));
    await fireEvent.changeText(screen.getByLabelText('Message'), ' Our seats ');
    await fireEvent.press(button('Send message'));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls.map(([input]) => input.text)).toEqual(['Our seats', '']);
    expect(new Set(unsent().map((item) => item.clientId)).size).toBe(2);
  });

  it('takes one out again, with a target that is large enough', async () => {
    await render(<Chat />);
    await pick(photoAsset('a'), photoAsset('b'));
    const remove = button('Remove photo 1 of 2');
    expect(StyleSheet.flatten(remove.props.style)).toMatchObject({ width: 48, height: 48 });
    await fireEvent.press(remove);
    expect(attached().map((m) => m.uri)).toEqual(['file:///b.jpg']);
  });

  it('stops at five, also when the system picker does not', async () => {
    await render(<Chat />);
    await pick(...['a', 'b', 'c'].map((name) => photoAsset(name)));
    launch.mockResolvedValueOnce(picked(...['d', 'e', 'f'].map((name) => photoAsset(name))));
    await fireEvent.press(button('Add photos or videos'));
    await waitFor(() => expect(attached()).toHaveLength(5));
    expect(launch).toHaveBeenLastCalledWith(expect.objectContaining({ selectionLimit: 2 }));
    expect(button('Add photos or videos')).toBeDisabled();
    expect(screen.getByText('You can send up to 5 photos and videos at a time.')).toBeTruthy();
  });

  it('leaves out a video that is too large, says so, and keeps the rest', async () => {
    await render(<Chat />);
    await pick(videoAsset('long', { fileSize: 50 * 1024 * 1024 + 1 }), photoAsset('a'), videoAsset('fits', { fileSize: 50 * 1024 * 1024 }));
    expect(attached().map((m) => m.uri)).toEqual(['file:///a.jpg', 'file:///fits.mp4']);
    expect(screen.getByText(/A video wasn’t added because it’s too large. Videos can be up to 50 MB/)).toBeTruthy();
  });

  it('says so when the picker fails, and can be opened again', async () => {
    launch.mockRejectedValueOnce(new Error('no'));
    await render(<Chat />);
    await fireEvent.press(button('Add photos or videos'));
    expect(await screen.findByText('Your photos and videos couldn’t be opened. Try again.')).toBeTruthy();
    await pick(photoAsset('a'));
    expect(screen.queryByText(/couldn’t be opened/)).toBeNull();
    expect(attached()).toHaveLength(1);
  });

  it('changes nothing when the person closes the picker', async () => {
    launch.mockResolvedValueOnce({ canceled: true, assets: null });
    await render(<Chat />);
    await fireEvent.changeText(screen.getByLabelText('Message'), 'Hi');
    await fireEvent.press(button('Add photos or videos'));
    await waitFor(() => expect(button('Send message')).toBeEnabled());
    expect(attached()).toEqual([]);
    expect(screen.getByLabelText('Message').props.value).toBe('Hi');
  });

  it('measures a photo whose size the system does not know, and names a file it cannot use', async () => {
    await render(<Chat />);
    await pick(photoAsset('a', { width: 0, height: 0 }), photoAsset('odd', { type: undefined }));
    expect(attached()).toEqual([expect.objectContaining({ width: 1024, height: 768 })]);
    expect(screen.getByText('One of the files you chose couldn’t be opened. Try another one.')).toBeTruthy();
  });

  it('gets back what was chosen while Android had stopped the app, only in the chat that asked', async () => {
    pending.mockResolvedValue(picked(photoAsset('a')));
    await act(async () => useOutbox.setState({ choosing: 'me:other' }));
    const view = await render(<Chat />);
    expect(pending).not.toHaveBeenCalled();
    await view.unmount();

    await act(async () => useOutbox.setState({ choosing: KEY }));
    await render(<Chat />);
    expect(await screen.findByLabelText('Photo, 1 of 1')).toBeTruthy();
    expect(pending).toHaveBeenCalledTimes(1);
    expect(useOutbox.getState().choosing).toBeNull();
    pending.mockResolvedValue(null);
  });
});

describe('the still picture of a video', () => {
  it('is saved as a file, and the player is let go', async () => {
    await render(<Chat />);
    await pick(videoAsset('b', { width: 0, height: 0 }));
    expect(attached()[0]).toEqual({
      kind: 'video', uri: 'file:///b.mp4', posterUri: 'file:///b.mp4.still.small.jpg', width: 720, height: 1280, durationMs: 42_000,
    });
    expect(mockDevice.players[0]?.released).toBe(true);
  });

  it('waits until the video is open', async () => {
    mockDevice.videoStatus = 'loading';
    launch.mockResolvedValueOnce(picked(videoAsset('b')));
    await render(<Chat />);
    await fireEvent.press(button('Add photos or videos'));
    await waitFor(() => expect(mockDevice.players).toHaveLength(1));
    const [player] = mockDevice.players;
    expect(player?.generateThumbnailsAsync).not.toHaveBeenCalled();
    expect(button('Add photos or videos')).toBeDisabled();
    await act(async () => player?.change('readyToPlay'));
    await waitFor(() => expect(attached()[0]?.posterUri).toBeTruthy());
  });

  it('is left out when it cannot be made, and the player is still let go', async () => {
    mockDevice.videoStatus = 'error';
    await render(<Chat />);
    await pick(videoAsset('b'));
    expect(attached()[0]).toMatchObject({ uri: 'file:///b.mp4', posterUri: null });
    expect(mockDevice.players[0]?.released).toBe(true);
  });
});

describe('sending', () => {
  it('sends one after another in order, and a failure does not stop the rest', async () => {
    const waiting = answers();
    await render(<Chat />);
    await act(async () => outgoing.send('Look', [photo, video, { ...photo, uri: 'file:///c.jpg' }]));
    expect(send).toHaveBeenCalledTimes(1);

    await act(async () => waiting[0]?.reject(new ServiceError('network')));
    expect(send).toHaveBeenCalledTimes(2);
    expect(unsent().map((item) => item.status)).toEqual(['failed', 'sending', 'sending']);

    await act(async () => waiting[1]?.resolve({ id: 's2' }));
    expect(send).toHaveBeenCalledTimes(3);
    await act(async () => waiting[2]?.resolve({ id: 's3' }));
    expect(unsent().map((item) => item.status)).toEqual(['failed', 'sent', 'sent']);
  });

  it('does not keep a text waiting for an upload', async () => {
    const waiting = answers();
    await render(<Chat />);
    await act(async () => outgoing.send('', [video]));
    await act(async () => outgoing.send('At gate B', []));
    expect(send).toHaveBeenLastCalledWith({ clientId: expect.any(String), text: 'At gate B' });
    await act(async () => waiting.forEach((one, index) => one.resolve({ id: `s${index}` })));
  });

  it('tries again with the same client id, text and media', async () => {
    send.mockRejectedValueOnce(new ServiceError('network'));
    await render(<Chat />);
    await act(async () => outgoing.send('Look', [video]));
    expect(unsent()[0]).toMatchObject({ status: 'failed', code: 'network', media: video });
    await act(async () => outgoing.retry(unsent()[0]!.clientId));
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    expect(unsent()[0]?.status).toBe('sent');
  });

  it('explains a photo that is not on the phone anymore', async () => {
    send.mockRejectedValueOnce(new ServiceError('invalid'));
    await render(<Chat />);
    await act(async () => outgoing.send('', [photo]));
    expect(unsent()[0]).toMatchObject({ status: 'failed', code: 'media_unreadable' });
    expect(i18n.t(`errors.${unsent()[0]!.code!}`)).toMatch(/can’t be opened/);
  });

  it.each([['a text', [], 20_000], ['a photo', [photo], 75_000], ['a video', [video], 330_000]])('gives %s its own time', async (_name, media, time) => {
    const waiting = answers();
    await render(<Chat />);
    jest.useFakeTimers();
    try {
      await act(async () => outgoing.send('Hi', media));
      await act(async () => { await jest.advanceTimersByTimeAsync(time - 1_000); });
      expect(unsent()[0]?.status).toBe('sending');
      await act(async () => { await jest.advanceTimersByTimeAsync(2_000); });
      expect(unsent()[0]).toMatchObject({ status: 'failed', code: 'network' });
      // A late answer still counts.
      await act(async () => waiting[0]?.resolve({ id: 's1' }));
      expect(unsent()[0]?.status).toBe('sent');
    } finally {
      jest.useRealTimers();
    }
  });

  it('sends nothing more after signing out', async () => {
    const waiting = answers();
    await render(<Chat />);
    await act(async () => outgoing.send('', [photo, video]));
    await act(async () => stopSending());
    await act(async () => waiting[0]?.resolve({ id: 's1' }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(unsent().map((item) => item.status)).toEqual(['sent', 'failed']);
  });
});

describe('what is kept on the phone', () => {
  it('still loads what was saved before there were photos', () => {
    const old = { unsent: { [KEY]: [{ clientId: 'x', text: 'Hi', createdAt: at, status: 'failed' }] }, drafts: { [KEY]: 'On my way' } };
    expect(mergeSaved(old, {})).toEqual({
      unsent: { [KEY]: [expect.objectContaining({ clientId: 'x', text: 'Hi', media: null, status: 'failed' })] },
      drafts: { [KEY]: 'On my way' }, attached: {}, choosing: null,
    });
  });

  it('keeps the media of an unsent message, and what was chosen but not sent', () => {
    const saved = {
      unsent: { [KEY]: [{ clientId: 'x', text: '', createdAt: at, status: 'sending', media: video }] }, drafts: {}, attached: { [KEY]: [photo] }, choosing: KEY,
    };
    const merged = mergeSaved(saved, {});
    expect(merged.unsent[KEY]?.[0]).toMatchObject({ media: video, status: 'failed' });
    expect(merged.attached[KEY]).toEqual([photo]);
    expect(merged.choosing).toBe(KEY);
  });

  it('forgets the photos of one person and leaves those of another', () => {
    useOutbox.setState({ attached: { [KEY]: [photo], 'you:g1': [video] }, choosing: KEY });
    forgetPerson('me');
    expect(useOutbox.getState()).toMatchObject({ attached: { 'you:g1': [video] }, choosing: null });
    expect(attached()).toEqual([]);
  });
});

describe('in words', () => {
  const t = i18n.getFixedT(null, 'chat');
  it.each([
    [{ text: 'Hi', media: null }, 'Hi'],
    [{ text: '', media: photo }, 'Photo'], [{ text: 'Our seats', media: photo }, 'Photo: Our seats'],
    [{ text: '', media: video }, 'Video'], [{ text: 'Encore', media: video }, 'Video: Encore'],
  ])('%#: %j', (message, words) => expect(messageText(t, message)).toBe(words));

  it('writes the length of a video like a player does', () => {
    expect([0, 42_000, 725_000, 3_723_000].map(videoLength)).toEqual(['0:00', '0:42', '12:05', '1:02:03']);
  });

  it('names a photo in the list of chats', async () => {
    const chat = (groupId: string, text: string, media: MessageMedia, isMine: boolean): ChatPreview => ({
      groupId, groupName: groupId, concertName: 'Show', unreadCount: 0, readOnly: false,
      lastMessage: {
        id: `m-${groupId}`, groupId, senderId: 'u1', text, media, sentAt: at, pinnedAt: null, status: 'sent', createdAt: at, updatedAt: at,
        sender: { id: 'u1', displayName: 'Aiko', photoUri: null }, isMine, reactions: [],
      },
    });
    const loaded = (data: unknown) => asHook({ data, error: null, isPending: false, refetch: jest.fn() });
    hooks.useSession.mockReturnValue(loaded({ userId: 'me', hasProfile: true }));
    hooks.useChats.mockReturnValue(loaded([chat('g1', '', photo, true), chat('g2', 'Encore', video, false)]));
    await render(<ChatsScreen />);
    expect(screen.getByText('You: Photo')).toBeTruthy();
    expect(screen.getByText('Aiko: Video: Encore')).toBeTruthy();
  });
});

describe('in the chat', () => {
  const open = jest.fn();

  it('takes its space before it is loaded, within limits', () => {
    const height = (size: ReturnType<typeof bubbleSize>) => size.width / size.aspectRatio;
    expect(bubbleSize(photo, 400)).toEqual({ width: 248, aspectRatio: 1.5 });
    for (const [width, tall] of [[4000, 300], [300, 4000], [1, 1], [720, 1280]] as const) {
      const size = bubbleSize({ width, height: tall }, 1000);
      expect(size.width).toBeLessThanOrEqual(280);
      expect(height(size)).toBeLessThanOrEqual(321);
      expect(Math.min(size.width, height(size))).toBeGreaterThanOrEqual(48);
    }
  });

  it('opens on a tap, and passes on a long press', async () => {
    const longPress = jest.fn();
    await render(<MediaBubble media={photo} onOpen={open} onLongPress={longPress} />);
    await fireEvent.press(button('Photo'));
    await fireEvent(button('Photo'), 'longPress');
    expect(open).toHaveBeenCalledTimes(1);
    expect(longPress).toHaveBeenCalledTimes(1);
  });

  it('shows the length of a video, and never a player', async () => {
    await render(<MediaBubble media={{ ...video, posterUri: null }} onOpen={open} />);
    expect(button('Video, 0:42')).toBeTruthy();
    expect(screen.getByText('0:42')).toBeTruthy();
    expect(screen.queryByTestId('media-picture')).toBeNull();
    expect(mockDevice.players).toHaveLength(0);
  });

  it('says so when a photo does not load, and a tap loads it again instead of opening it', async () => {
    await render(<MediaBubble media={photo} onOpen={open} />);
    await fireEvent(screen.getByTestId('media-picture'), 'error', { nativeEvent: { error: 'no' } });
    expect(screen.getByText('Photo didn’t load. Tap to try again.')).toBeTruthy();
    expect(screen.queryByTestId('media-picture')).toBeNull();
    await fireEvent.press(button('Photo didn’t load. Tap to try again.'));
    expect(screen.getByTestId('media-picture')).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
  });

  it('still opens a video whose still picture does not load', async () => {
    await render(<MediaBubble media={video} onOpen={open} />);
    await fireEvent(screen.getByTestId('media-picture'), 'error', { nativeEvent: { error: 'no' } });
    await fireEvent.press(button('Video, 0:42'));
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('the viewer', () => {
  const close = jest.fn();

  it('shows a whole photo, and says while it loads', async () => {
    await render(<MediaViewer media={photo} title="Aiko" onClose={close} />);
    expect(screen.getByText('Aiko')).toBeTruthy();
    expect(screen.getByTestId('viewer-photo').props.contentFit).toBe('contain');
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    await fireEvent(screen.getByTestId('viewer-photo'), 'load', { nativeEvent: {} });
    expect(screen.queryByLabelText('Loading')).toBeNull();
    await fireEvent.press(button('Close'));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes with the back button of Android', async () => {
    await render(<MediaViewer media={photo} title="Aiko" onClose={close} />);
    await fireEvent(screen.getByTestId('media-viewer'), 'requestClose');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('plays a video with the controls of the phone, and stops it when it closes', async () => {
    const view = await render(<MediaViewer media={video} title="Aiko" onClose={close} />);
    expect(screen.getByTestId('viewer-video').props).toMatchObject({ nativeControls: true, allowsPictureInPicture: false });
    expect(mockDevice.players[0]).toMatchObject({ uri: video.uri, playing: true });
    await view.unmount();
    expect(mockDevice.players[0]).toMatchObject({ released: true, playing: false });
  });

  it('says so when a video cannot be played, and tries again with the newest address', async () => {
    mockDevice.videoStatus = 'loading';
    const view = await render(<MediaViewer media={video} title="Aiko" onClose={close} />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    await view.rerender(<MediaViewer media={{ ...video, uri: 'https://x/new.mp4' }} title="Aiko" onClose={close} />);
    expect(mockDevice.players).toHaveLength(1);

    await act(async () => mockDevice.players[0]?.change('error'));
    expect(screen.getByText(/This video can’t be played right now/)).toBeTruthy();
    expect(mockDevice.players[0]?.released).toBe(true);
    await fireEvent.press(button('Try again'));
    expect(mockDevice.players[1]).toMatchObject({ uri: 'https://x/new.mp4', playing: true });
  });
});
