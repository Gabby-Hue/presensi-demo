// Text dan TextInput dengan huruf aplikasi. Layar memakai ini, bukan milik react-native langsung.
import React from 'react';
import {
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
  TextInputProps,
  TextProps,
} from 'react-native';
import { fontFamily } from '../../theme';

export const Text = ({ style, ...props }: TextProps & { ref?: React.Ref<RNText> }) => (
  <RNText {...props} style={[styles.base, style]} />
);

export const TextInput = ({ style, ...props }: TextInputProps & { ref?: React.Ref<RNTextInput> }) => (
  <RNTextInput {...props} style={[styles.base, style]} />
);
/** Sebarkan di View bertepi yang membungkus TextInput tanpa tepi: garis fokus mengikuti kotaknya (public/index.html). */
export const fieldBox = { dataSet: { field: '' } } as object;
export type TextInput = RNTextInput;

const styles = StyleSheet.create({ base: { fontFamily } });
