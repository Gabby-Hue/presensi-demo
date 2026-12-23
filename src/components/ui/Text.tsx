// Text dan TextInput dengan huruf aplikasi. Layar memakai ini, bukan milik react-native langsung.
// Keduanya juga menerjemahkan teks ke bahasa yang dipilih (src/i18n).
import React from 'react';
import {
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
  TextInputProps,
  TextProps,
} from 'react-native';
import { colors, fontFamily } from '../../theme';
import { t, useLang } from '../../i18n';

/** Potongan teks yang bersebelahan digabung dulu supaya diterjemahkan sebagai satu kalimat. */
const translated = (children: React.ReactNode): React.ReactNode => {
  if (typeof children === 'string') return t(children);
  if (!Array.isArray(children)) return children;
  const out: React.ReactNode[] = [];
  let run = '';
  const flush = () => {
    if (run) out.push(t(run));
    run = '';
  };
  for (const c of children.flat(Infinity)) {
    if (typeof c === 'string' || typeof c === 'number') run += c;
    else if (c != null && typeof c !== 'boolean') {
      flush();
      out.push(c);
    }
  }
  flush();
  return React.Children.toArray(out);
};

export const Text = ({ style, children, accessibilityLabel, ...props }: TextProps & { ref?: React.Ref<RNText> }) => {
  const lang = useLang();
  return (
    <RNText {...props} accessibilityLabel={t(accessibilityLabel)} style={[styles.base, style]}>
      {lang === 'id' ? children : translated(children)}
    </RNText>
  );
};

export const TextInput = ({ style, placeholder, accessibilityLabel, ...props }: TextInputProps & { ref?: React.Ref<RNTextInput> }) => {
  useLang();
  return (
    <RNTextInput placeholderTextColor={colors.faint} {...props} placeholder={t(placeholder)} accessibilityLabel={t(accessibilityLabel)} style={[styles.base, style]} />
  );
};
/** Sebarkan di View bertepi yang membungkus TextInput tanpa tepi: garis fokus mengikuti kotaknya (public/index.html). */
export const fieldBox = { dataSet: { field: '' } } as object;
export type TextInput = RNTextInput;

const styles = StyleSheet.create({ base: { fontFamily } });
