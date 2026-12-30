import { Children, Fragment, type ReactNode } from 'react';
import { View } from 'react-native';

import { Divider, Notice, Text } from '@/components/ui';
import { useErrorText } from '@/hooks/useErrorText';
import { space } from '@/theme';

/** A titled list whose rows reach the screen edges, for screens with `padded={false}`. Empty children are skipped. */
export function RowGroup({ title, detail, first, children }: {
  title?: string; detail?: string; first?: boolean; children: ReactNode;
}) {
  const rows = Children.toArray(children);
  return (
    <View style={{ marginTop: first ? 0 : space.section }}>
      {title ? (
        <View style={{ paddingHorizontal: space.screen, marginBottom: space.sm, gap: space.sm }}>
          <Text variant="heading">{title}</Text>
          {detail ? <Text variant="small" color="textMuted">{detail}</Text> : null}
        </View>
      ) : null}
      {rows.map((row, index) => (
        <Fragment key={index}>
          {index > 0 ? <Divider /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

/** Content at the normal screen margin, inside a screen whose rows reach the edges. */
export function Padded({ children, top = 0 }: { children: ReactNode; top?: number }) {
  return <View style={{ paddingHorizontal: space.screen, marginTop: top, gap: space.md }}>{children}</View>;
}

/** A heading with one or more short paragraphs. */
export function Advice({ title, paragraphs }: { title: string; paragraphs: readonly string[] }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="heading">{title}</Text>
      {paragraphs.map((paragraph) => <Text key={paragraph}>{paragraph}</Text>)}
    </View>
  );
}

/** The reason a change failed, shown where it happened. */
export function ChangeError({ error }: { error: unknown }) {
  const errorText = useErrorText();
  return error ? <Notice tone="error" body={errorText(error)} /> : null;
}
