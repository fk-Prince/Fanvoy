import { useTranslation } from 'react-i18next';

import { APP } from '@/config/app';
import { passwordProblem } from '@/domain/password';

/** What is wrong with a password before it is sent, in words. The demo takes any, so that nobody types a real one there. */
export function usePasswordError(password: { value: string; isNew: boolean; isWeak?: boolean } | undefined): string | undefined {
  const { t } = useTranslation('common');
  if (!password) return undefined;
  if (password.value === '') return t('password.missing');
  if (!password.isNew || APP.isDemo) return undefined;
  if (password.isWeak) return t('errors.password_weak');
  const problem = passwordProblem(password.value);
  return problem ? t(`password.${problem}`) : undefined;
}
