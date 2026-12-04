// Deretan angka ringkasan: kotak bergaris, dengan penanda warna bila angkanya punya warna di kalender.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { colors, fontSize, radius, spacing } from '../../theme';

export const Stats: React.FC<{ items: ReadonlyArray<{ label: string; value: string | number; color?: string }> }> = ({ items }) => (
  <View style={styles.grid}>
    {items.map((s) => (
      <View key={s.label} style={[styles.cell, items.length === 4 && styles.quarter]}>
        <View style={styles.top}>
          {s.color ? <View style={[styles.swatch, { backgroundColor: s.color }]} /> : null}
          <Text style={[styles.value, s.value === 0 && { color: colors.muted }]}>{s.value}</Text>
        </View>
        <Text style={styles.label}>{s.label}</Text>
      </View>
    ))}
  </View>
);

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  cell: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 92,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  quarter: { flexBasis: '22%', minWidth: 110 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 14, height: 14, borderRadius: 3 },
  value: { fontSize: fontSize.xl, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  label: { fontSize: fontSize.sm, color: colors.muted },
});
