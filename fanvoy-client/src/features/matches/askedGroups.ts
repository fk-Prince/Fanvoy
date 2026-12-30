import { create } from 'zustand';

type Asked = { concertId: string; groupId: string };

/**
 * Groups the viewer asked, kept until they have seen the answer. An answered request is no longer in any list of
 * open requests, so this is how the app knows that an answer is news. It outlives the screen but not the app.
 */
export const useAskedGroups = create<{
  asked: Asked[];
  remember: (entry: Asked) => void;
  forget: (groupId: string) => void;
}>()((set) => ({
  asked: [],
  remember: (entry) => set((s) => (s.asked.some((a) => a.groupId === entry.groupId) ? s : { asked: [...s.asked, entry] })),
  forget: (groupId) => set((s) => ({ asked: s.asked.filter((a) => a.groupId !== groupId) })),
}));
