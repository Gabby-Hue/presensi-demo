// Kolom persen kecil: menerima koma atau titik, paling banyak dua angka di belakang koma.
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text, TextInput, fieldBox } from './Text';
import { colors, fontSize, radius } from '../../theme';
import { percentText } from '../../utils/payroll';

export const PercentInput: React.FC<{ label: string; value: number; onChange: (n: number) => void }> = ({ label, value, onChange }) => {
  const [text, setText] = useState(percentText(value));
  return (
    <View style={styles.box} {...fieldBox}>
      <TextInput
        style={styles.input}
        value={text}
        keyboardType="decimal-pad"
        selectTextOnFocus
        maxLength={5}
        accessibilityLabel={label}
        onChangeText={(t) => {
          const next = t.replace('.', ',');
          const n = Number(next.replace(',', '.'));
          if (!/^\d{0,3}(,\d{0,2})?$/.test(next) || n > 100) return;
          setText(next);
          onChange(n || 0);
        }}
      />
      <Text style={styles.sign}>%</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', width: 84, height: 44, borderWidth: 1, borderColor: colors.muted, borderRadius: radius.md, backgroundColor: colors.surface },
  input: { flex: 1, minWidth: 0, alignSelf: 'stretch', paddingLeft: 4, textAlign: 'right', fontSize: fontSize.sm, color: colors.ink, fontVariant: ['tabular-nums'] },
  sign: { paddingLeft: 4, paddingRight: 8, fontSize: fontSize.sm, color: colors.muted },
});
