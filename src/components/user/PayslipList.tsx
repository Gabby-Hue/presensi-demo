import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { UserProfile } from '../../types/attendance';
import { Payslip, PayrollService } from '../../services/payrollService';
import { printPayslip } from '../../services/exportService';
import { select } from '../../services/feedbackService';
import { colors, fontSize, radius } from '../../theme';
import { monthLabel, rupiah } from '../../utils/payroll';
import { PayBreakdown } from '../ui/PayBreakdown';

/** Slip gaji milik karyawan yang login (hanya yang sudah difinalkan admin). */
export const PayslipList: React.FC<{ user: UserProfile }> = ({ user }) => {
  const [slips, setSlips] = useState<Payslip[] | null>(null);
  const [error, setError] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    PayrollService.getMySlips(user.id).then(setSlips).catch(() => setError(true));
  }, [user.id]);

  if (error) return <Text style={styles.empty}>Slip gaji gagal dimuat. Periksa koneksi lalu buka lagi.</Text>;
  if (!slips) return <Text style={styles.empty}>Memuat slip gaji...</Text>;
  if (!slips.length) return <Text style={styles.empty}>Belum ada slip gaji. Slip muncul setelah admin memfinalkan gaji.</Text>;
  return (
    <View>
      {slips.map((s) => {
        const open = openId === s.id;
        return (
          <View key={s.id} style={styles.item}>
            <TouchableOpacity style={styles.head} onPress={() => { select(); setOpenId(open ? null : s.id); }}
              accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={'Slip gaji ' + monthLabel(s.month)}>
              <Text style={styles.month}>{monthLabel(s.month)}</Text>
              <Text style={styles.total}>{rupiah(s.total)}</Text>
              <Feather name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.muted} />
            </TouchableOpacity>
            {open && (
              <>
                <PayBreakdown pay={s} attendance={s.attendance} note={s.note} />
                <TouchableOpacity style={styles.btn} onPress={() => { select(); printPayslip(s, user.companyName); }} accessibilityRole="button">
                  <Feather name="download" size={14} color={colors.primary} />
                  <Text style={styles.btnText}>Unduh PDF</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  empty: { fontSize: fontSize.sm, color: colors.muted, marginTop: 8 },
  item: { borderBottomWidth: 1, borderBottomColor: colors.borderMuted, paddingVertical: 4 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  month: { flex: 1, fontSize: fontSize.sm, fontWeight: '600', color: colors.ink },
  total: { fontSize: fontSize.sm, fontWeight: '800', color: colors.ink, fontVariant: ['tabular-nums'] },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: colors.primaryBorder, borderRadius: radius.md, paddingVertical: 10, marginVertical: 10 },
  btnText: { color: colors.primary, fontWeight: '700', fontSize: fontSize.sm },
});
