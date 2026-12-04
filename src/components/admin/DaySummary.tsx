// Ringkasan kehadiran hari ini: satu kalimat dan satu batang pembagian.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/Text';
import { colors, fontSize, spacing } from '../../theme';

interface Share {
  present: number;
  leave: number;
  absent: number;
  off: number;
}

const PARTS: { key: keyof Share; label: string; color: string }[] = [
  { key: 'present', label: 'Hadir', color: colors.primary },
  { key: 'leave', label: 'Izin atau sakit', color: colors.izin },
  { key: 'absent', label: 'Belum absen', color: colors.pulang },
  { key: 'off', label: 'Libur', color: colors.faint },
];

export const ShareBar: React.FC<Share & { height?: number }> = ({ height = 8, ...share }) => (
  <View style={[styles.bar, { height, borderRadius: height / 2 }]}>
    {PARTS.map((p) => (share[p.key] > 0 ? <View key={p.key} style={{ flex: share[p.key], backgroundColor: p.color }} /> : null))}
  </View>
);

export const DaySummary: React.FC<Share & { total: number; percent: number }> = ({ total, percent, ...share }) => (
  <View style={styles.wrap}>
    <Text style={styles.sentence}>
      {total === 0 ? 'Belum ada karyawan terdaftar.' : `${share.present} dari ${total} karyawan sudah hadir (${percent}%).`}
    </Text>
    <ShareBar {...share} height={16} />
    <View style={styles.legend}>
      {PARTS.map((p) => (
        <View key={p.key} style={styles.item}>
          <View style={[styles.swatch, { backgroundColor: p.color }]} />
          <Text style={styles.label}>
            {p.label} <Text style={styles.value}>{share[p.key]}</Text>
          </Text>
        </View>
      ))}
    </View>
  </View>
);

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm, marginBottom: spacing.xl },
  sentence: { fontSize: fontSize.xl, lineHeight: 32, color: colors.ink },
  bar: { flexDirection: 'row', overflow: 'hidden', gap: 2, backgroundColor: colors.surfaceMuted },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.xl, rowGap: 6 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 12, height: 12, borderRadius: 3 },
  label: { fontSize: fontSize.sm, color: colors.ink },
  value: { fontWeight: '700', fontVariant: ['tabular-nums'] },
});
