import React from 'react';
import {
  StyleSheet,
  View,
} from 'react-native';
import { Text } from './Text';
import { colors, fontSize, spacing } from '../../theme';
import { PayAmounts, PayrollRow, payLines, rupiah } from '../../utils/payroll';

type Line = { label: string; amount: number };

const Group: React.FC<{ title: string; lines: Line[]; totalLabel: string; total: number }> = ({ title, lines, totalLabel, total }) => (
  <View style={styles.group}>
    <Text style={styles.title}>{title}</Text>
    {lines.map((l, i) => (
      <View key={i} style={styles.row}>
        <Text style={styles.label}>{l.label}</Text>
        <Text style={styles.value}>{rupiah(l.amount)}</Text>
      </View>
    ))}
    <View style={[styles.row, styles.total]}>
      <Text style={styles.totalText}>{totalLabel}</Text>
      <Text style={styles.totalText}>{rupiah(total)}</Text>
    </View>
  </View>
);

export const TakeHome: React.FC<{ total: number }> = ({ total }) => (
  <View style={styles.net}>
    <Text style={styles.netLabel}>Gaji diterima</Text>
    <Text style={[styles.netValue, total < 0 && { color: colors.dangerInk }]}>{rupiah(total)}</Text>
  </View>
);

/** Slip gaji final, dipakai admin dan karyawan. */
export const PayBreakdown: React.FC<{ pay: PayAmounts; attendance: PayrollRow; note?: string | null }> = ({ pay, attendance, note }) => {
  const p = payLines(pay, attendance);
  return (
    <View>
      <Group title="Pendapatan" lines={p.income} totalLabel="Total pendapatan" total={p.incomeTotal} />
      {p.cuts.length > 0 && <Group title="Potongan" lines={p.cuts} totalLabel="Total potongan" total={p.cutTotal} />}
      <TakeHome total={pay.total} />
      {note ? <Text style={styles.note}>Catatan: {note}</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  group: { marginTop: spacing.md },
  title: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink, marginBottom: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: 5 },
  label: { flex: 1, fontSize: fontSize.sm, color: colors.muted },
  value: { fontSize: fontSize.sm, fontWeight: '500', color: colors.ink, fontVariant: ['tabular-nums'] },
  total: { borderTopWidth: 1, borderTopColor: colors.border, marginTop: 4, paddingTop: 8 },
  totalText: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  net: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: spacing.md, marginTop: spacing.lg, paddingVertical: spacing.md, borderTopWidth: 2, borderBottomWidth: 1, borderTopColor: colors.ink, borderBottomColor: colors.border },
  netLabel: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  netValue: { fontSize: fontSize.xl, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  note: { fontSize: fontSize.xs, color: colors.muted, marginTop: 4 },
});
