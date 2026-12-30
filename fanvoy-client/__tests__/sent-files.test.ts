/** The picker makes a copy of every photo and video. With a server, those copies go once they are of no more use. */
import './support/server-env';

import type { MessageMedia } from '@/domain/models';
import {
  attach, dropStored, enqueue, forgetEveryone, forgetPerson, markFailed, mergeSaved, outboxKey, removeUnsent, useOutbox,
} from '@/features/chat/outbox';

const mockDeleted: string[] = [];
jest.mock('expo-file-system', () => ({
  File: class {
    uri: string;
    constructor(uri: string) { this.uri = uri; }
    delete() {
      mockDeleted.push(this.uri);
      if (this.uri.includes('gone')) throw new Error('No such file');
    }
  },
}));

const at = '2099-01-01T10:00:00.000Z';
const photo = (name: string): MessageMedia => ({ kind: 'photo', uri: `file:///cache/${name}.jpg`, posterUri: null, width: 4, height: 3, durationMs: null });
const video: MessageMedia = { kind: 'video', uri: 'file:///cache/v.mp4', posterUri: 'file:///cache/v.png', width: 4, height: 3, durationMs: 1000 };
const mine = outboxKey('me', 'g1');
const theirs = outboxKey('other', 'g1');
const add = (key: string, clientId: string, media: MessageMedia | null) => enqueue(key, [{ clientId, text: '', media, createdAt: at }]);

beforeEach(() => {
  useOutbox.setState({ unsent: {}, drafts: {}, attached: {}, choosing: null });
  mockDeleted.length = 0;
});

it('deletes a video and its still picture once the chat shows the message, and nothing before', () => {
  add(mine, 'c1', video);
  add(mine, 'c2', photo('failed'));
  markFailed(mine, 'c2', 'network');
  dropStored(mine, new Set(['unrelated']));
  expect(mockDeleted).toEqual([]);
  dropStored(mine, new Set(['c1']));
  expect(mockDeleted).toEqual(['file:///cache/v.mp4', 'file:///cache/v.png']);
});

it('deletes the file of a message that is given up, also when it is already gone', () => {
  add(mine, 'c1', photo('gone'));
  removeUnsent(mine, 'c1');
  expect(mockDeleted).toEqual(['file:///cache/gone.jpg']);
  expect(useOutbox.getState().unsent[mine]).toEqual([]);
});

it('deletes the files of one person only, sent or chosen', () => {
  add(mine, 'c1', photo('a'));
  attach(mine, [photo('b')]);
  add(theirs, 'c2', photo('c'));
  forgetPerson('me');
  expect(mockDeleted).toEqual(['file:///cache/a.jpg', 'file:///cache/b.jpg']);
  forgetEveryone();
  expect(mockDeleted.slice(2)).toEqual(['file:///cache/c.jpg']);
});

it('deletes after a restart what had been sent, and keeps what can be tried again', () => {
  const saved = (clientId: string, status: string) => ({ clientId, text: '', createdAt: at, status, media: photo(clientId) });
  const { unsent } = mergeSaved({ unsent: { [mine]: [saved('done', 'sent'), saved('waiting', 'sending')] }, drafts: {} }, {});
  expect(mockDeleted).toEqual(['file:///cache/done.jpg']);
  expect(unsent[mine]?.map((item) => item.clientId)).toEqual(['waiting']);
});
