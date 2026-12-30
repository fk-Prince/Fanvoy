import { useTranslation } from 'react-i18next';

import { errorCode, retryAfter, waitIn } from '@/lib/errors';

/** Puts any error into words. With a time to wait, that says more than the reason. */
export function useErrorText(): (error: unknown) => string {
  const { t } = useTranslation('common');
  return (error) => {
    const seconds = retryAfter(error);
    if (seconds === null) return t(`errors.${errorCode(error)}`);
    const { unit, count } = waitIn(seconds);
    return t(`tryIn.${unit}`, { count });
  };
}
