import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState } from 'react-native';

import { IconButton } from './IconButton';
import { TextField, type TextFieldProps } from './TextField';

type Props = Omit<TextFieldProps, 'end' | 'secureTextEntry' | 'autoComplete' | 'textContentType' | 'importantForAutofill' | 'maxLength'> & {
  /** Being chosen now, so a password manager offers to make and save one. Otherwise it fills in the saved one. */
  isNew?: boolean;
  /** Off where a real password has no business, as in the demo. */
  autofill?: boolean;
};

/** One field instead of two to compare: the button at its end shows what was typed. */
export function PasswordField({ isNew, autofill = true, ...field }: Props) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);

  // Covered again before the phone takes its picture for the list of open apps, and for whoever looks next.
  useEffect(() => {
    const watch = AppState.addEventListener('change', (state) => { if (state !== 'active') setShown(false); });
    return () => watch.remove();
  }, []);

  return (
    <TextField
      {...field}
      secureTextEntry={!shown}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      // Sets the content type on iOS too. Setting both is advised against.
      autoComplete={!autofill ? 'off' : isNew ? 'new-password' : 'current-password'}
      importantForAutofill={autofill ? 'yes' : 'no'}
      end={<IconButton icon={shown ? 'hide' : 'show'} label={t(shown ? 'password.hide' : 'password.show')} onPress={() => setShown(!shown)} />}
    />
  );
}
