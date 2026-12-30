import type { Settings } from '@/domain/models';
import { useSaveSettings, useSettings } from '@/hooks/queries';

/**
 * Settings with changes that show at once. While a save runs, the new values are on screen and the next change builds
 * on them, so two quick taps never undo each other. A failed save goes back to the stored values.
 */
export function useSettingsEditor() {
  const query = useSettings();
  const save = useSaveSettings();
  const settings = save.isPending ? save.variables : query.data;
  const change = (part: Partial<Settings>, onSaved?: () => void) => {
    if (settings) save.mutate({ ...settings, ...part }, { onSuccess: onSaved });
  };
  return { query, settings, change, error: save.error };
}
