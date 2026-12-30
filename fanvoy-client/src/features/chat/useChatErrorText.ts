import { useTranslation } from 'react-i18next';

import { useErrorText } from '@/hooks/useErrorText';
import { errorCode } from '@/lib/errors';

/** The usual text for `concert_closed` is about joining a group. In a chat it means that nobody can write anymore. */
export function useChatErrorText(): (error: unknown) => string {
  const { t } = useTranslation('chat');
  const errorText = useErrorText();
  return (error) => (errorCode(error) === 'concert_closed' ? t('message.cancelled') : errorText(error));
}
