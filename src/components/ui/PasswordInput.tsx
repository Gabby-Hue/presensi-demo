// Kolom kata sandi dengan ikon mata. Dipakai semua isian kata sandi.
import React, { useState } from 'react';
import { StyleSheet, TextInputProps, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { TextInput, fieldBox } from './Text';
import { colors, fontSize, radius, touch } from '../../theme';
import { t } from '../../i18n';

export const PasswordInput: React.FC<TextInputProps> = ({ style, ...props }) => {
  const [show, setShow] = useState(false);
  return (
    <View style={styles.box} {...fieldBox}>
      <TextInput {...props} style={[styles.input, style]} placeholderTextColor={colors.muted} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} />
      <TouchableOpacity
        style={styles.eye}
        onPress={() => setShow(!show)}
        accessibilityRole="button"
        accessibilityLabel={t(show ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi')}
      >
        <Feather name={show ? 'eye-off' : 'eye'} size={20} color={colors.muted} />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row', alignItems: 'center', minHeight: touch.inputMinHeight, borderWidth: 1, borderColor: colors.muted,
    borderRadius: radius.md, backgroundColor: colors.surface,
  },
  input: { flex: 1, minWidth: 0, minHeight: 48, paddingHorizontal: 14, fontSize: fontSize.sm, color: colors.ink },
  eye: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
