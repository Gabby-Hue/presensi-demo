import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fontSize } from '../../theme';
import { PayAmounts, PayrollRow, payLines, rupiah } from '../../utils/payroll';

/** Rincian gaji, dipakai admin dan slip karyawan. */
export const PayBreakdown: React.FC<{ pay: PayAmounts; attendance: PayrollRow; note?: string | null }> = ({ pay, attendance, note }) => (
  <View style={{ marginTop: 8 }}>
    {payLines(pay, attendance).map((l) => (
      <View key={l.label} style={styles.row}>
        <Text style={styles.label}>{l.label}</Text>
        <Text style={[styles.value, l.amount < 0 && { color: colors.danger }]}>{rupiah(l.amount)}</Text>
      </View>
    ))}
    <View style={[styles.row, styles.total]}>
      <Text style={styles.totalText}>Gaji diterima</Text>
      <Text style={[styles.totalText, pay.total < 0 && { color: colors.danger }]}>{rupiah(pay.total)}</Text>
    </View>
    {note ? <Text style={styles.note}>Catatan: {note}</Text> : null}
  </View>
);

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 5 },
  label: { flex: 1, fontSize: fontSize.sm, color: colors.muted },
  value: { fontSize: fontSize.sm, fontWeight: '600', color: colors.ink, fontVariant: ['tabular-nums'] },
  total: { borderTopWidth: 1, borderTopColor: colors.border, marginTop: 4, paddingTop: 10 },
  totalText: { fontSize: fontSize.md, fontWeight: '800', color: colors.ink, fontVariant: ['tabular-nums'] },
  note: { fontSize: fontSize.xs, color: colors.muted, marginTop: 4 },
});
