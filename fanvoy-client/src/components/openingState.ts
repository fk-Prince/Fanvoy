import { create } from 'zustand';

/** Lets the opening screen play again, for example while someone signs out. */
export const useOpeningState = create(() => ({ run: 0, isBusy: false }));

/** Covers the app with the opening screen, at least until `work` is done, and passes on its result or error. */
export async function behindOpening<T>(work: () => Promise<T>): Promise<T> {
  useOpeningState.setState(({ run }) => ({ run: run + 1, isBusy: true }));
  try {
    return await work();
  } finally {
    useOpeningState.setState({ isBusy: false });
  }
}
